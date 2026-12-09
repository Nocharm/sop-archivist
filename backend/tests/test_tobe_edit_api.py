"""To-be 구조 고침 API(2026-12-06 명세) — 경계 옮기기 · 새 섹션 시작 · 섹션 합치기(앞 섹션 · 윗섹션) · 번호 제목 고치기와 되돌리기, 합칠 때 매핑
옮기기(confirm), 판 어긋남, 숨긴 마디로 저장 거절, Excel Step No., 추천 색인 다시 짓기, 줄 차례 불변식. 합성 To-be(scripts.synthetic_tobe)로."""

from collections.abc import Iterator
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest, recommend
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import BundleEvent, TobeEdit, TobeLine, TobeNode
from app.sop.tobe_structure import MergeTarget, is_new_path_too_deep, map_merge_targets, map_promote_blocks
from app.sop.tobe_tree import parse_node_label, read_head_label
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.golden.asis_cases import CASES
from tests.sop_helpers import EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.fixture(autouse=True)
def fresh_cache() -> Iterator[None]:
    recommend.clear_index_cache()  # sqlite가 id를 다시 쓰면 지난 시험의 색인을 집을 수 있다
    yield
    recommend.clear_index_cache()


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> int:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]["id"]


class Desk:
    """합성 묶음 하나 — As-is 하나(묶음 (front) · 7.4 · 7.4.1 · 7.4.2 · 7.5)와 To-be SOP(영문 세트가 앞, 국문 세트가 뒤) · WI."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bundle_id = create_bundle(client)["id"]
        _upload(client, self.bundle_id, CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")
        self.sop = _upload(client, self.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
        self.wi = _upload(client, self.bundle_id, build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")
        asis = client.get(f"/api/bundles/{self.bundle_id}/asis", headers=OWNER).json()["documents"][0]
        self.groups = {group["key"]: group["id"] for group in asis["groups"]}

    @property
    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def tree(self, document_id: int) -> dict:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=OWNER)
        assert response.status_code == 200, response.text
        return next(document for document in response.json()["documents"] if document["id"] == document_id)

    def nodes(self, document_id: int) -> dict[str, dict]:
        return {node["path"]: node for node in self.tree(document_id)["nodes"]}

    def node_id(self, document_id: int, path: str) -> int:
        return self.nodes(document_id)[path]["id"]

    def lines(self, node_id: int) -> list[dict]:
        """두 언어 줄 모두(숨은 줄 포함) — 고침 시험은 언어마다의 경계를 본다."""
        response = self.client.get(f"/api/tobe-nodes/{node_id}/lines", headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["lines"]

    def last_edit_id(self, document_id: int) -> int | None:
        last = self.tree(document_id)["last_edit"]
        return last["id"] if last is not None else None

    def post_edit(self, document_id: int, headers: dict[str, str] = OWNER, **body: object):  # noqa: ANN201 -- httpx 응답
        payload = {"revision": self.revision, "document_id": document_id, "base_edit_id": self.last_edit_id(document_id), **body}
        return self.client.post(f"/api/bundles/{self.bundle_id}/tobe/edits", json=payload, headers=headers)

    def edit(self, document_id: int, **body: object) -> dict:
        response = self.post_edit(document_id, **body)
        assert response.status_code == 200, response.text
        return response.json()

    def post_undo(self, document_id: int, headers: dict[str, str] = OWNER, **body: object):  # noqa: ANN201 -- httpx 응답
        payload = {"revision": self.revision, "document_id": document_id, "base_edit_id": self.last_edit_id(document_id), **body}
        return self.client.post(f"/api/bundles/{self.bundle_id}/tobe/undo", json=payload, headers=headers)

    def undo(self, document_id: int, **body: object) -> dict:
        response = self.post_undo(document_id, **body)
        assert response.status_code == 200, response.text
        return response.json()

    def save(self, key: str, *node_ids: int):  # noqa: ANN201 -- httpx 응답
        body = {
            "revision": self.revision,
            "ops": [{
                "op": "set", "sources": [{"kind": "group", "id": self.groups[key]}],
                "targets": [{"kind": "node", "node_id": node_id} for node_id in node_ids],
            }],
        }
        return self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=OWNER)

    def targets(self, key: str) -> list[int]:
        out = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER).json()
        group = next(item for item in out["groups"] if item["id"] == self.groups[key])
        return sorted(target["node_id"] for target in group["targets"])

    def step_no(self, key: str) -> list[str]:
        preview = self.client.get(f"/api/bundles/{self.bundle_id}/export/preview", headers=OWNER).json()
        sheet = next(sheet for sheet in preview["sheets"] if sheet["name"] == "Restructuring")
        return [row["cells"][6] for row in sheet["rows"] if row["cells"][2] == key]


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _line_orders(document_id: int) -> dict[int, int]:
    """문서 줄의 (id → order_index) — 고침은 이 값을 바꾸지 않는다(명세 §1 불변식)."""

    async def _load(session: AsyncSession) -> dict[int, int]:
        rows = await session.execute(
            select(TobeLine.id, TobeLine.order_index).join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id == document_id)
        )
        return dict(rows.tuples().all())

    return run_in_session(_load)


def _snapshot(document_id: int) -> list[tuple]:
    """마디(숨김 포함) · 줄의 구조 값 — 되돌린 뒤 고치기 전과 같은지 견준다."""

    async def _load(session: AsyncSession) -> list[tuple]:
        nodes = await session.execute(
            select(
                TobeNode.id, TobeNode.parent_id, TobeNode.path, TobeNode.label, TobeNode.number_parts, TobeNode.title_ko,
                TobeNode.title_en, TobeNode.order_index, TobeNode.retired_edit_id,
            ).where(TobeNode.document_id == document_id).order_by(TobeNode.id)
        )
        lines = await session.execute(
            select(TobeLine.id, TobeLine.node_id, TobeLine.kind, TobeLine.order_index)
            .join(TobeNode, TobeNode.id == TobeLine.node_id).where(TobeNode.document_id == document_id).order_by(TobeLine.id)
        )
        return [*(tuple(row) for row in nodes), *(tuple(row) for row in lines)]

    return run_in_session(_load)


def _events(bundle_id: int) -> list[tuple[str, dict]]:
    async def _load(session: AsyncSession) -> list[tuple[str, dict]]:
        rows = await session.execute(
            select(BundleEvent.kind, BundleEvent.payload).where(BundleEvent.bundle_id == bundle_id).order_by(BundleEvent.id)
        )
        return [(kind, payload) for kind, payload in rows if kind.startswith("tobe.")]

    return run_in_session(_load)


def _edit_payloads(document_id: int) -> list[dict]:
    async def _load(session: AsyncSession) -> list[dict]:
        return list(await session.scalars(select(TobeEdit.payload).where(TobeEdit.document_id == document_id)))

    return run_in_session(_load)


def _texts(lines: list[dict], lang: str) -> list[str]:
    return [line["text"] for line in lines if line["lang"] == lang]


# --- 읽기: 판정은 서버가 보낸다 ---


def test_the_tree_carries_can_demote_edges_and_no_edit_yet(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)

    assert desk.tree(desk.sop)["last_edit"] is None
    # 같은 부모의 바로 앞 형제가 같은 수준 섹션이면 그 섹션, 앞 형제가 없는 첫 아랫조항은 윗섹션 — 맨 앞 조항 · 조항 뒤의 부록은 합칠 곳이 없다
    def into(path: str) -> tuple[str, str] | None:
        found = nodes[path]["demote_into"]
        assert nodes[path]["can_demote"] is (found is not None)
        return (next(p for p, n in nodes.items() if n["id"] == found["node_id"]), found["kind"]) if found else None

    assert {path: into(path) for path in ("1", "2", "6.1", "6.1.1", "6.2", "part:app1")} == {
        "1": None, "2": ("1", "previous"), "6.1": ("6", "parent"), "6.1.1": ("6.1", "parent"), "6.2": ("6.1", "previous"),
        "part:app1": None,
    }
    # WI: 단계의 윗마디는 섹션이 아닌 Chapter라 첫 단계도 합칠 곳이 없다
    assert desk.nodes(desk.wi)["ch1/1.1"]["demote_into"] is None
    assert all(node["edited"] is None for node in nodes.values())
    # 줄마다 경계: 언어 줄 차례에서 앞(뒤) 줄의 섹션이 다르면 — 문서 맨 앞 줄은 앞 섹션이 없고, 그 언어에서 섹션의 마지막 남은 줄은
    # 보내지 못한다(섹션이 비지 않게 — 언어마다 한 줄뿐인 조항 1 · 6.1은 경계가 없다)
    first, second = desk.lines(nodes["1"]["id"]), desk.lines(nodes["2"]["id"])
    assert [line["edge"] for line in first] == [None, None]
    assert [line["edge"] for line in second if line["lang"] == "ko"] == ["first", *[None] * 12, "last"]
    assert {line["edge"] for line in desk.lines(nodes["6.1"]["id"])} == {None}
    # WI: 단계가 있는 Chapter의 Key Point 줄(섹션 없음)은 옮기지 않고, 그 쪽으로도 옮기지 않는다
    wi = desk.nodes(desk.wi)
    assert {line["edge"] for line in desk.lines(wi["ch1/1.1"]["id"])} == {None, "last"}
    assert [line["edge"] for line in desk.lines(wi["ch1"]["id"])] == [None, None]


def test_the_lines_carry_can_promote_from_the_promote_check(desk: Desk) -> None:
    sop, wi = desk.nodes(desk.sop), desk.nodes(desk.wi)
    # 그 언어에서 섹션의 첫 줄은 새 섹션을 열지 못하고(원래 섹션이 빈다), 그 뒤 줄은 연다
    second = [line for line in desk.lines(sop["2"]["id"]) if line["lang"] == "ko"]
    assert (second[0]["can_promote"], second[0]["promote_reason"]) == (False, "first_line")
    assert {(line["can_promote"], line["promote_reason"]) for line in second[1:]} == {(True, None)}
    # 아랫마디가 있는 줄 마디(WI A — 아래에 A-1)의 줄은 nested, 단계가 있는 Chapter의 Key Point 줄(섹션 없음)은 section
    nested = [line for line in desk.lines(wi["ch1/1.1/A"]["id"]) if line["node_id"] == wi["ch1/1.1/A"]["id"] and not line["hidden"]]
    assert nested and {(line["can_promote"], line["promote_reason"]) for line in nested} == {(False, "nested")}
    assert {(line["can_promote"], line["promote_reason"]) for line in desk.lines(wi["ch1"]["id"])} == {(False, "section")}

    # 막힌 줄을 보내면 promote 검사가 같은 까닭으로 거절한다 — 화면은 이 값만 읽는다
    refused = [
        desk.post_edit(desk.sop, op="promote", line_ids=[second[0]["id"]], label="2.9"),
        desk.post_edit(desk.wi, op="promote", line_ids=[nested[0]["id"]], label="1.3"),
    ]
    assert [r.json()["detail"]["reason"] for r in refused] == ["first_line", "nested"]


@dataclass(frozen=True)
class _Node:
    id: int
    parent_id: int | None
    is_section: bool
    level: str
    order_index: int
    path: str


@dataclass(frozen=True)
class _Line:
    id: int
    node_id: int
    lang: str
    order_index: int


def test_merge_targets_take_the_previous_same_level_section_or_the_parent_section_for_a_first_child() -> None:
    nodes = {
        1: _Node(1, None, True, "clause", 0, "6"),
        2: _Node(2, 1, True, "clause", 1, "6.1"),  # 첫 자식 + 윗마디가 섹션 → 윗섹션
        4: _Node(4, 2, True, "clause", 2, "6.1.1"),  # 첫 자식 → 윗섹션 6.1
        3: _Node(3, 1, True, "clause", 3, "6.2"),  # 앞 형제가 같은 수준 섹션 → 앞 섹션
        5: _Node(5, None, False, "chapter", 4, "ch1"),
        6: _Node(6, 5, True, "step", 5, "ch1/1.1"),  # 윗마디가 Chapter(섹션 아님) → 없음
        10: _Node(10, None, True, "clause", 6, "7"),  # 앞 형제가 Chapter(섹션 아님) → 없음(건너뛰지 않는다)
        11: _Node(11, 10, False, "line", 7, "7/A"),
        12: _Node(12, 10, True, "clause", 8, "7.1"),  # 앞 형제가 섹션 아님 → 없음(윗섹션으로도 가지 않는다)
        13: _Node(13, None, True, "part", 9, "part:app1"),  # 앞 형제가 다른 수준 → 없음
    }

    assert map_merge_targets(nodes) == {
        2: MergeTarget(1, "parent"), 4: MergeTarget(2, "parent"), 3: MergeTarget(2, "previous"),
    }


def test_promote_blocks_read_too_deep_from_the_parent_path() -> None:
    deep = "x" * 190  # 부모 경로 190자 + "/edit:" + 고침 id 10자리 = 206자 > tobe_nodes.path 200자
    nodes = {1: _Node(1, None, False, "chapter", 0, deep), 2: _Node(2, 1, True, "step", 1, f"{deep}/s")}
    lines = [_Line(10, 2, "en", 0), _Line(11, 2, "en", 1)]

    assert map_promote_blocks(nodes, lines) == {10: "first_line", 11: "too_deep"}
    assert (is_new_path_too_deep(None), is_new_path_too_deep(deep)) == (False, True)


# --- ① 경계 옮기기 ---


def test_moving_edge_lines_to_the_previous_section_and_undoing_it(desk: Desk) -> None:
    orders = _line_orders(desk.sop)
    before = _snapshot(desk.sop)
    nodes = desk.nodes(desk.sop)
    head = [line for line in desk.lines(nodes["2"]["id"]) if line["edge"] == "first"]  # 영문 · 국문 첫 줄
    revision = desk.revision

    out = desk.edit(desk.sop, op="move_lines", line_ids=[line["id"] for line in head], direction="prev")

    assert out["applied"] is True and out["changed"] is True and out["revision"] == revision + 1
    assert _texts(desk.lines(nodes["1"]["id"]), "ko") == ["이 절차는 Instrument X로 시료의 무게를 재는 방법을 정한다.", "In Scope: Plant A 시험실의 무게 재기."]
    after = {node["path"]: node for node in out["document"]["nodes"]}
    assert (after["1"]["n_lines"], after["2"]["n_lines"]) == (2, 13)
    assert after["1"]["edited"]["op"] == "move_lines" and after["2"]["edited"]["actor"] == "qa.member"
    assert after["3"]["edited"] is None and out["document"]["last_edit"]["op"] == "move_lines"
    assert _line_orders(desk.sop) == orders
    assert _events(desk.bundle_id)[-1][0] == "tobe.edit"

    undone = desk.undo(desk.sop)

    assert undone["applied"] is True and undone["revision"] == revision + 2
    assert _snapshot(desk.sop) == before and desk.tree(desk.sop)["last_edit"] is None
    assert [kind for kind, _ in _events(desk.bundle_id)] == ["tobe.edit", "tobe.undo"]


def test_moving_last_lines_to_the_next_section(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    tail = [line["id"] for line in desk.lines(nodes["2"]["id"]) if line["edge"] == "last"]  # 조항 2의 국문 · 영문 끝 줄

    desk.edit(desk.sop, op="move_lines", line_ids=tail, direction="next")

    after = desk.nodes(desk.sop)
    assert (after["2"]["n_lines"], after["3"]["n_lines"]) == (nodes["2"]["n_lines"] - 1, nodes["3"]["n_lines"] + 1)


def test_moving_lines_keeps_a_line_of_each_language_in_the_section(desk: Desk) -> None:
    # 섹션의 줄을 그 언어에서 모두 보내면 매핑이 걸린 채 빈 섹션이 남는다 — 거절한다(합치기는 앞 섹션에 합치기로)
    nodes = desk.nodes(desk.sop)
    only = [line["id"] for line in desk.lines(nodes["1"]["id"])]  # 조항 1의 줄은 언어마다 하나
    every_ko = [line["id"] for line in desk.lines(nodes["2"]["id"]) if line["lang"] == "ko"]
    revision = desk.revision

    alone = desk.post_edit(desk.sop, op="move_lines", line_ids=only, direction="next")
    whole = desk.post_edit(desk.sop, op="move_lines", line_ids=every_ko, direction="prev")

    assert [(r.status_code, r.json()["detail"]["code"], r.json()["detail"]["reason"]) for r in (alone, whole)] == [
        (422, "tobe_line_not_at_edge", "empty_section"),
    ] * 2
    assert desk.revision == revision


def test_only_edge_lines_move(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    ko = [line for line in desk.lines(nodes["2"]["id"]) if line["lang"] == "ko"]
    revision = desk.revision

    middle = desk.post_edit(desk.sop, op="move_lines", line_ids=[ko[3]["id"]], direction="prev")
    wrong_way = desk.post_edit(desk.sop, op="move_lines", line_ids=[ko[0]["id"]], direction="next")
    gap = desk.post_edit(desk.sop, op="move_lines", line_ids=[ko[0]["id"], ko[2]["id"]], direction="prev")
    two_sections = desk.post_edit(
        desk.sop, op="move_lines", line_ids=[ko[0]["id"], desk.lines(nodes["3"]["id"])[0]["id"]], direction="prev"
    )
    missing = desk.post_edit(desk.sop, op="move_lines", line_ids=[999_999], direction="prev")

    assert [r.status_code for r in (middle, wrong_way, gap, two_sections)] == [422] * 4
    assert [r.json()["detail"]["reason"] for r in (middle, wrong_way, gap, two_sections)] == [
        "edge", "edge", "not_contiguous", "section",
    ]
    assert middle.json()["detail"]["code"] == "tobe_line_not_at_edge"
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "tobe_line_not_found")
    assert desk.revision == revision


# --- ② 새 섹션 시작 ---


def test_promote_starts_a_section_at_that_line_and_undo_removes_it(desk: Desk) -> None:
    orders = _line_orders(desk.sop)
    before = _snapshot(desk.sop)
    nodes = desk.nodes(desk.sop)
    lines = desk.lines(nodes["2"]["id"])
    pivots = [line for line in lines if line["text"].startswith("Out of Scope")]  # 국문 · 영문 하나씩
    assert desk.save("7.4.1", nodes["2"]["id"]).status_code == 200

    out = desk.edit(desk.sop, op="promote", line_ids=[line["id"] for line in pivots], label="2.9")

    paths = [node["path"] for node in out["document"]["nodes"]]
    new = out["document"]["nodes"][paths.index("2") + 1]  # 나무 차례로 원래 섹션 바로 다음
    assert new["path"].startswith("edit:") and (new["label"], new["level"], new["is_section"]) == ("2.9", "clause", True)
    # 머리 줄은 제목으로 옮겨 가 줄 수 · 펼친 글에서 빠진다(원칙 1, 1차 T2 — 저장은 heading 줄 그대로, 되돌리기가 되살린다)
    assert (new["parent_id"], new["title"], new["n_lines"]) == (None, "Out of Scope: 수분 측정기.", 12)
    moved = desk.lines(new["id"])
    assert not {line["id"] for line in moved} & {pivot["id"] for pivot in pivots}
    assert not any(line["text"].startswith("Out of Scope") for line in moved)
    assert _texts(desk.lines(nodes["2"]["id"]), "ko") == ["In Scope: Plant A 시험실의 무게 재기."]
    assert desk.targets("7.4.1") == [nodes["2"]["id"]]  # 매핑은 원래 섹션(앞쪽 절반)에 남는다
    assert _line_orders(desk.sop) == orders

    desk.undo(desk.sop)

    assert _snapshot(desk.sop) == before and desk.targets("7.4.1") == [nodes["2"]["id"]]


def test_promote_takes_the_later_subsections_along(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    pivot = [line for line in desk.lines(nodes["6"]["id"]) if line["lang"] == "ko"][-1]  # 조항 6의 국문 끝 줄(아랫조항 앞)
    assert desk.save("7.4.2", nodes["6.1"]["id"]).status_code == 200

    out = desk.edit(desk.sop, op="promote", line_ids=[pivot["id"]], label="6.5")

    tree = out["document"]["nodes"]
    paths = [node["path"] for node in tree]
    new = tree[paths.index("6") + 1]
    by_path = {node["path"]: node for node in tree}
    assert paths[paths.index("6"):paths.index("7")] == ["6", new["path"], "6.1", "6.1.1", "6.2"]
    assert (by_path["6.1"]["parent_id"], by_path["6.2"]["parent_id"], by_path["6.1.1"]["parent_id"]) == (
        new["id"], new["id"], by_path["6.1"]["id"],
    )
    assert desk.step_no("7.4.2") == ["6.1"]  # 옮겨 간 아랫조항의 번호는 그대로


def test_promote_in_a_wi_line_box_makes_a_step_after_the_kept_lines(desk: Desk) -> None:
    nodes = desk.nodes(desk.wi)
    pivot = next(line for line in desk.lines(nodes["ch1/1.1/B"]["id"]) if line["lang"] == "ko")

    out = desk.edit(desk.wi, op="promote", line_ids=[pivot["id"]], label="1.3")

    paths = [node["path"] for node in out["document"]["nodes"]]
    assert paths[2:7] == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/A/A-1", "ch1/1.1/B"] and paths[8] == "ch1/1.2"
    new = out["document"]["nodes"][7]  # 남는 아랫마디(A · B) 다음, 다음 단계 앞
    assert new["path"] == f"ch1/edit:{out['document']['last_edit']['id']}"
    # 그 단계의 줄은 머리 줄 하나뿐이라 제목으로만 보인다(1차 T2)
    assert (new["label"], new["level"], new["parent_id"], new["n_lines"], new["title"]) == ("1.3", "step", nodes["ch1"]["id"], 0, pivot["text"])


def test_promote_at_the_first_line_of_a_wi_group_takes_the_group_and_its_mapping_along(desk: Desk) -> None:
    # G1: 줄 마디 B가 대상인데 B의 첫 줄(언어마다)에서 새 섹션을 열면 B는 id째 새 섹션 아래로 간다 — 빈 B에 매핑이 남지 않는다
    nodes = desk.nodes(desk.wi)
    group = nodes["ch1/1.1/B"]["id"]
    before = _snapshot(desk.wi)
    own = [line for line in desk.lines(group) if line["node_id"] == group]
    pivots = [next(line for line in own if line["lang"] == lang) for lang in dict.fromkeys(line["lang"] for line in own)]
    assert desk.save("7.4.1", group).status_code == 200

    out = desk.edit(desk.wi, op="promote", line_ids=[pivot["id"] for pivot in pivots], label="1.3")

    by_id = {node["id"]: node for node in out["document"]["nodes"]}
    new = next(node for node in out["document"]["nodes"] if node["label"] == "1.3")
    assert by_id[group]["parent_id"] == new["id"] and by_id[group]["path"] == "ch1/1.1/B"
    assert desk.targets("7.4.1") == [group] and desk.step_no("7.4.1") == ["B (Chapter 1, 1.3)"]

    desk.undo(desk.wi)

    assert _snapshot(desk.wi) == before and desk.targets("7.4.1") == [group]
    assert desk.nodes(desk.wi)["ch1/1.1/B"]["parent_id"] == nodes["ch1/1.1"]["id"]


def test_promote_refuses_a_first_line_a_nested_line_and_a_missing_number(desk: Desk) -> None:
    sop, wi = desk.nodes(desk.sop), desk.nodes(desk.wi)
    first = [line for line in desk.lines(sop["2"]["id"]) if line["lang"] == "ko"][0]
    second = [line for line in desk.lines(sop["2"]["id"]) if line["lang"] == "ko"][1]
    nested = next(line for line in desk.lines(wi["ch1/1.1/A"]["id"]) if line["node_id"] == wi["ch1/1.1/A"]["id"] and not line["hidden"])

    first_line = desk.post_edit(desk.sop, op="promote", line_ids=[first["id"]], label="2.9")
    nested_box = desk.post_edit(desk.wi, op="promote", line_ids=[nested["id"]], label="1.3")
    no_number = desk.post_edit(desk.sop, op="promote", line_ids=[second["id"]])
    bad_number = desk.post_edit(desk.sop, op="promote", line_ids=[second["id"]], label="Chapter 2")

    assert [r.json()["detail"].get("reason") for r in (first_line, nested_box)] == ["first_line", "nested"]
    assert {r.json()["detail"]["code"] for r in (first_line, nested_box)} == {"tobe_promote_not_allowed"}
    assert [(r.status_code, r.json()["detail"]["code"], r.json()["detail"]["reason"]) for r in (no_number, bad_number)] == [
        (422, "tobe_label_invalid", "missing"), (422, "tobe_label_invalid", "shape"),
    ]


def test_undoing_a_promote_asks_before_moving_mappings_back(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    pivot = next(line for line in desk.lines(nodes["2"]["id"]) if line["text"].startswith("Out of Scope: 수분"))
    out = desk.edit(desk.sop, op="promote", line_ids=[pivot["id"]], label="2.9")
    new_id = next(node["id"] for node in out["document"]["nodes"] if node["label"] == "2.9")
    assert desk.save("7.4.1", new_id).status_code == 200
    assert desk.save("7.4.2", new_id, nodes["2"]["id"]).status_code == 200
    revision = desk.revision

    asked = desk.undo(desk.sop)

    assert asked["applied"] is False and asked["document"] is None and desk.revision == revision
    assert sorted((item["mode"], item["to_node_id"]) for item in asked["moved_mappings"]) == [
        ("moved", nodes["2"]["id"]), ("same", nodes["2"]["id"]),
    ]
    assert desk.targets("7.4.1") == [new_id]  # 물렸다

    desk.undo(desk.sop, confirm=True)

    assert "2.9" not in {node["label"] for node in desk.nodes(desk.sop).values()}
    assert desk.targets("7.4.1") == [nodes["2"]["id"]] and desk.targets("7.4.2") == [nodes["2"]["id"]]


# --- ③ 앞 섹션에 합치기 ---


def test_demote_moves_mappings_only_with_confirm_and_undo_brings_them_back(desk: Desk) -> None:
    orders = _line_orders(desk.sop)
    before = _snapshot(desk.sop)
    nodes = desk.nodes(desk.sop)
    first, second = nodes["6.1"]["id"], nodes["6.2"]["id"]
    assert desk.save("7.4.1", second).status_code == 200
    assert desk.save("7.4.2", first, second).status_code == 200  # 두 섹션 모두에 보낸 묶음 — 합치면 하나로
    revision = desk.revision

    asked = desk.edit(desk.sop, op="demote", node_id=second)

    assert asked["applied"] is False and asked["document"] is None and desk.revision == revision
    assert sorted((item["source_id"], item["mode"]) for item in asked["moved_mappings"]) == sorted([
        (desk.groups["7.4.1"], "moved"), (desk.groups["7.4.2"], "same"),
    ])
    assert "6.2" in desk.nodes(desk.sop) and _snapshot(desk.sop) == before  # 써 본 것을 물렸다

    out = desk.edit(desk.sop, op="demote", node_id=second, confirm=True)

    after = {node["path"]: node for node in out["document"]["nodes"]}
    assert "6.2" not in after and after["6.1"]["edited"]["op"] == "demote" and after["6.1"]["n_lines"] == 2
    assert desk.targets("7.4.1") == [first] and desk.targets("7.4.2") == [first]
    assert _line_orders(desk.sop) == orders
    assert desk.client.get(f"/api/tobe-nodes/{second}/lines", headers=OWNER).status_code == 404
    refused = desk.save("7.4", second)
    assert (refused.status_code, refused.json()["detail"]["code"]) == (422, "target_node_merged")

    desk.undo(desk.sop)

    assert _snapshot(desk.sop) == before
    assert desk.targets("7.4.1") == [second] and desk.targets("7.4.2") == sorted([first, second])


def test_demote_needs_a_same_level_section_right_before(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)

    no_sibling = desk.post_edit(desk.sop, op="demote", node_id=nodes["1"]["id"])
    first_child = desk.post_edit(desk.wi, op="demote", node_id=desk.nodes(desk.wi)["ch1/1.1"]["id"])  # 윗마디가 Chapter
    other_level = desk.post_edit(desk.sop, op="demote", node_id=nodes["part:app1"]["id"])
    unknown = desk.post_edit(desk.sop, op="demote", node_id=desk.nodes(desk.wi)["ch3"]["id"])  # 다른 문서의 마디

    assert [(r.status_code, r.json()["detail"]["code"]) for r in (no_sibling, other_level)] == [
        (422, "tobe_no_previous_section"),
    ] * 2
    assert (first_child.status_code, first_child.json()["detail"]["code"]) == (422, "tobe_no_previous_section")
    assert (unknown.status_code, unknown.json()["detail"]["code"]) == (404, "tobe_node_not_found")


def test_a_first_subsection_merges_into_its_parent_and_undo_brings_it_back(desk: Desk) -> None:
    orders = _line_orders(desk.sop)
    before = _snapshot(desk.sop)
    nodes = desk.nodes(desk.sop)
    six, first, child = nodes["6"]["id"], nodes["6.1"]["id"], nodes["6.1.1"]["id"]
    own_lines = [line["id"] for line in desk.lines(first)]
    assert desk.save("7.4.1", first).status_code == 200

    asked = desk.edit(desk.sop, op="demote", node_id=first)

    assert asked["applied"] is False and [(item["to_node_id"], item["mode"]) for item in asked["moved_mappings"]] == [(six, "moved")]

    out = desk.edit(desk.sop, op="demote", node_id=first, confirm=True)

    after = {node["path"]: node for node in out["document"]["nodes"]}
    assert "6.1" not in after and after["6"]["edited"]["op"] == "demote"
    assert after["6.1.1"]["parent_id"] == six  # 직계 자식은 윗섹션으로
    assert set(own_lines) <= {line["id"] for line in desk.lines(six)}  # 줄도 윗섹션 글 끝에(줄 차례는 그대로)
    assert desk.targets("7.4.1") == [six] and _line_orders(desk.sop) == orders
    [payload] = _edit_payloads(desk.sop)
    assert (payload["node_id"], payload["into_node_id"]) == (first, six)  # 앞 섹션 합치기와 같은 기록 꼴(다시 읽기 DemoteRestore)
    assert child in {node["id"] for node in out["document"]["nodes"]}

    desk.undo(desk.sop)

    assert _snapshot(desk.sop) == before and desk.targets("7.4.1") == [first]


def test_undo_stops_when_moved_mappings_changed(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    assert desk.save("7.4.1", nodes["6.2"]["id"]).status_code == 200
    desk.edit(desk.sop, op="demote", node_id=nodes["6.2"]["id"], confirm=True)
    assert desk.save("7.4.1", nodes["5"]["id"]).status_code == 200  # 옮겨 온 행을 사람이 바꿨다

    response = desk.post_undo(desk.sop)

    assert response.status_code == 409
    assert (response.json()["detail"]["code"], response.json()["detail"]["reason"]) == ("undo_conflict", "tobe_mappings")


@pytest.mark.parametrize("change", ["deleted", "clear"])
def test_undo_stops_when_a_merged_twin_source_changed(desk: Desk, change: str) -> None:
    # 두 섹션 모두에 보낸 묶음은 합칠 때 뒤 섹션 행을 지운다(same). 그 뒤 그 묶음을 Deleted로 저장하거나 비웠으면, 되돌리기가 지운 행을
    # 되살리면 Deleted 행과 마디 행이 함께 남거나 사람이 비운 묶음이 다시 채워진다 — 충돌로 멈춘다
    nodes = desk.nodes(desk.sop)
    first, second = nodes["6.1"]["id"], nodes["6.2"]["id"]
    group = desk.groups["7.4.2"]
    assert desk.save("7.4.2", first, second).status_code == 200
    desk.edit(desk.sop, op="demote", node_id=second, confirm=True)
    sources = [{"kind": "group", "id": group}]
    op = {"op": "set", "sources": sources, "targets": [{"kind": "deleted"}]} if change == "deleted" else {"op": "clear", "sources": sources}
    saved = desk.client.post(
        f"/api/bundles/{desk.bundle_id}/mappings/save", json={"revision": desk.revision, "ops": [op]}, headers=OWNER
    )
    assert saved.status_code == 200, saved.text

    def rows() -> list[tuple]:
        out = desk.client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OWNER).json()
        return sorted((row["target_kind"], row["target_node_id"] or 0) for row in out["rows"] if row["source_id"] == group)

    kept = rows()
    response = desk.post_undo(desk.sop)

    assert (response.status_code, response.json()["detail"]["code"], response.json()["detail"]["reason"]) == (
        409, "undo_conflict", "tobe_mappings",
    )
    assert rows() == kept and "6.2" not in desk.nodes(desk.sop)


# --- ④ 번호 · 제목 고치기 ---


def test_relabel_changes_the_label_title_and_excel_step_no(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    target = nodes["6.2"]["id"]
    assert desk.save("7.4.1", target).status_code == 200
    assert desk.step_no("7.4.1") == ["6.2"]

    out = desk.edit(desk.sop, op="relabel", node_id=target, label="6.3.", title_ko=" 절차   셋 ")

    node = next(node for node in out["document"]["nodes"] if node["id"] == target)
    assert (node["path"], node["label"], node["title"]) == ("6.2", "6.3", "절차 셋")  # 경로는 문서 안 열쇠라 그대로
    assert desk.step_no("7.4.1") == ["6.3"]
    same = desk.edit(desk.sop, op="relabel", node_id=target, label="6.3")
    assert same["changed"] is False and desk.tree(desk.sop)["last_edit"]["id"] == out["document"]["last_edit"]["id"]
    bad = desk.post_edit(desk.sop, op="relabel", node_id=target, label="Chapter 6")
    line_box = desk.post_edit(desk.wi, op="relabel", node_id=desk.nodes(desk.wi)["ch3/A"]["id"], label="B")
    assert [(r.status_code, r.json()["detail"]["code"]) for r in (bad, line_box)] == [(422, "tobe_label_invalid")] * 2

    desk.undo(desk.sop)

    assert desk.step_no("7.4.1") == ["6.2"]


def test_excel_follows_a_merge_into_the_previous_section(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    assert desk.save("7.4.1", nodes["6.2"]["id"]).status_code == 200

    desk.edit(desk.sop, op="demote", node_id=nodes["6.2"]["id"], confirm=True)

    assert desk.step_no("7.4.1") == ["6.1"]


# --- 판 · 권한 · 기록 ---


def test_stale_versions_conflict_and_undo_is_own_edits_only(client: TestClient, desk: Desk) -> None:
    add_member(client, desk.bundle_id, "qa.lead")
    nodes = desk.nodes(desk.sop)
    relabel = {"op": "relabel", "node_id": nodes["3"]["id"], "title_ko": "정의"}
    desk.edit(desk.sop, **relabel)
    url = f"/api/bundles/{desk.bundle_id}/tobe/edits"

    stale_doc = client.post(url, json={**relabel, "revision": desk.revision, "document_id": desk.sop, "base_edit_id": None}, headers=OWNER)
    stale_bundle = client.post(
        url, json={**relabel, "revision": desk.revision - 1, "document_id": desk.sop, "base_edit_id": desk.last_edit_id(desk.sop)},
        headers=OWNER,
    )
    others = desk.post_undo(desk.sop, headers=EDITOR)
    outsider = desk.post_edit(desk.sop, headers=OUTSIDER, **relabel)
    asis_doc = client.post(url, json={**relabel, "revision": desk.revision, "document_id": 999_999}, headers=OWNER)

    assert stale_doc.status_code == 409 and stale_doc.json()["detail"]["conflicts"][0]["entity"] == "tobe_document"
    assert stale_bundle.status_code == 409 and stale_bundle.json()["detail"]["conflicts"][0]["entity"] == "bundle"
    assert (others.status_code, others.json()["detail"]["reason"]) == (409, "tobe_other_editor")
    assert outsider.status_code == 404 and asis_doc.status_code == 404
    desk.undo(desk.sop)
    nothing = desk.post_undo(desk.sop)
    assert (nothing.status_code, nothing.json()["detail"]["code"]) == (422, "nothing_to_undo")


def test_edit_log_carries_ids_not_source_text(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    pivot = next(line for line in desk.lines(nodes["2"]["id"]) if line["text"].startswith("Out of Scope: 수분"))
    desk.edit(desk.sop, op="promote", line_ids=[pivot["id"]], label="2.9")

    [payload] = _edit_payloads(desk.sop)
    [(_, event)] = _events(desk.bundle_id)

    assert "수분" not in repr(payload) and "수분" not in repr(event)
    assert set(event) == {"document_id", "edit_id", "op", "lines", "nodes", "mappings_moved"} and event["op"] == "promote"


def test_moving_the_document_to_asis_drops_its_edit_log(desk: Desk) -> None:
    desk.edit(desk.wi, op="relabel", node_id=desk.nodes(desk.wi)["ch3"]["id"], title_ko="정리하기")

    response = desk.client.post(
        f"/api/documents/{desk.wi}/side-answer", json={"revision": desk.revision, "answer": "move"}, headers=OWNER
    )

    assert response.status_code == 200, response.text
    assert _edit_payloads(desk.wi) == []  # 지운 마디를 가리키는 기록이 남지 않는다


# --- 추천 색인 ---


def test_the_recommend_index_is_built_again_after_an_edit_and_its_undo(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    builds: list[int] = []
    real = recommend._build_index

    def spy(*args: object) -> object:
        builds.append(1)
        return real(*args)  # type: ignore[arg-type]

    monkeypatch.setattr(recommend, "_build_index", spy)
    url = f"/api/bundles/{desk.bundle_id}/recommendations"
    ask = {"group_ids": [desk.groups["7.4.1"]]}

    def recommend_once() -> None:
        assert desk.client.post(url, json=ask, headers=OWNER).status_code == 200

    recommend_once()
    recommend_once()
    assert len(builds) == 1
    desk.edit(desk.sop, op="relabel", node_id=desk.nodes(desk.sop)["3"]["id"], title_ko="정의")
    recommend_once()
    desk.undo(desk.sop)
    recommend_once()

    assert len(builds) == 3


def test_undoing_an_older_edit_drops_its_section_from_the_index(desk: Desk) -> None:
    # 묶음의 마지막 고침이 다른 문서의 것이어도(되돌린 고침이 마지막이 아니어도) 색인을 다시 지어 지운 새 섹션이 남지 않는다
    nodes = desk.nodes(desk.sop)
    pivot = next(line for line in desk.lines(nodes["2"]["id"]) if line["text"].startswith("Out of Scope: 수분"))
    out = desk.edit(desk.sop, op="promote", line_ids=[pivot["id"]], label="2.9")
    new_id = next(node["id"] for node in out["document"]["nodes"] if node["label"] == "2.9")
    url = f"/api/bundles/{desk.bundle_id}/recommendations"

    def indexed() -> set[int]:
        assert desk.client.post(url, json={"group_ids": [desk.groups["7.4.1"]]}, headers=OWNER).status_code == 200
        return {node_id for key, cached in recommend._INDEX_CACHE.items() if key[0] == desk.bundle_id for node_id in cached.text_hashes}

    assert new_id in indexed()
    desk.edit(desk.wi, op="relabel", node_id=desk.nodes(desk.wi)["ch3"]["id"], title_ko="정리하기")
    assert new_id in indexed()

    desk.undo(desk.sop)

    assert new_id not in indexed()


# --- 번호 읽기(순수) ---


@pytest.mark.parametrize(
    ("level", "text", "expected"),
    [
        ("chapter", "Chapter 3", ("Chapter 3", (3,))),
        ("chapter", "3.", ("Chapter 3", (3,))),
        ("step", "2.2", ("2.2", (2, 2))),
        ("step", "2", None),
        ("clause", "6.1.3.", ("6.1.3", (6, 1, 3))),
        ("clause", "six", None),
        ("part", "Appendix 2", ("Appendix 2", (2,))),
        ("part", "Glossary", ("Glossary", ())),
        ("line", "B", None),
    ],
)
def test_parse_node_label(level: str, text: str, expected: tuple | None) -> None:
    assert parse_node_label(level, text) == expected


def test_read_head_label_needs_a_blank_after_the_number() -> None:
    assert read_head_label("clause", "6.1.3 Check the label") == ("6.1.3", (6, 1, 3), "Check the label")
    assert read_head_label("step", "2.2 Weigh") == ("2.2", (2, 2), "Weigh")
    assert read_head_label("clause", "6.1.3절에 따라 잰다") is None
    assert read_head_label("clause", "Weigh it") is None
