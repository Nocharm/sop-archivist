"""매핑 API — 저장(set · add · clear · edit, 검사 거절, revision — N9-T2), 되돌리기(N9-T3), 사유 목록(N9-T4), 읽기와 진행 수,
물려받은 풀이(AC2 · AC3 · AC5 · AC7), 문서를 지우면 그 매핑도(N2-R10), Justification 고유값 · 일괄 바꾸기(사용자 결정 2026-12-06)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.asis import rebuild_groups
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AsisLine, BundleEvent, JustificationPhrase, Mapping, SeedClear
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.golden.asis_cases import CASES
from tests.sop_helpers import ADMIN, EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")

    async def _clear_phrases(session: AsyncSession) -> None:
        for phrase in await session.scalars(select(JustificationPhrase)):
            await session.delete(phrase)
        await session.commit()

    run_in_session(_clear_phrases)


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)},
        headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


class Desk:
    """합성 묶음 하나 — As-is 문서 하나(묶음 (front) · 7.4 · 7.4.1 · 7.4.2 · 7.5)와 To-be WI 하나."""

    def __init__(self, client: TestClient, bundle_id: int | None = None) -> None:
        self.client = client
        self.bundle_id = bundle_id or create_bundle(client)["id"]
        self.asis_doc = _upload(client, self.bundle_id, CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")["id"]
        self.tobe_doc = _upload(client, self.bundle_id, build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")["id"]
        asis = client.get(f"/api/bundles/{self.bundle_id}/asis", headers=OWNER).json()["documents"][0]
        self.groups = {group["key"]: group["id"] for group in asis["groups"]}
        self.lines = {group["key"]: [line["id"] for line in group["lines"]] for group in asis["groups"]}
        tobe = client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=OWNER).json()["documents"][0]
        self.nodes = {node["path"]: node["id"] for node in tobe["nodes"]}

    @property
    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def group(self, key: str) -> dict:
        return {"kind": "group", "id": self.groups[key]}

    def node(self, path: str) -> dict:
        return {"kind": "node", "node_id": self.nodes[path]}

    def post(self, ops: list[dict], *, revision: int | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        body = {"revision": revision if revision is not None else self.revision, "ops": ops}
        return self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=headers)

    def save(self, *ops: dict, headers: dict[str, str] = OWNER) -> dict:
        response = self.post(list(ops), headers=headers)
        assert response.status_code == 200, response.text
        return response.json()

    def undo(self, headers: dict[str, str] = OWNER, revision: int | None = None):  # noqa: ANN201 -- httpx 응답
        body = {"revision": revision if revision is not None else self.revision}
        return self.client.post(f"/api/bundles/{self.bundle_id}/mappings/undo", json=body, headers=headers)

    def read(self, headers: dict[str, str] = OWNER) -> dict:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=headers)
        assert response.status_code == 200, response.text
        return response.json()

    def states(self) -> dict[str, str]:
        by_id = {group["id"]: group["state"] for group in self.read()["groups"]}
        return {key: by_id[group_id] for key, group_id in self.groups.items()}

    def targets(self, key: str) -> list[tuple[str, int | None, str]]:
        group = next(item for item in self.read()["groups"] if item["id"] == self.groups[key])
        return [(target["kind"], target["node_id"], target["via"]) for target in group["targets"]]


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _set(sources: list[dict], targets: list[dict], **extra: object) -> dict:
    return {"op": "set", "sources": sources, "targets": targets, **extra}


def _count(model: type, *where: object) -> int:
    async def _run(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(model).where(*where)) or 0

    return run_in_session(_run)


# --- 읽기 ---


def test_a_fresh_bundle_reads_unassigned_groups_and_progress(desk: Desk) -> None:
    out = desk.read()

    assert out["rows"] == [] and out["revision"] == desk.revision
    assert out["documents"] == [{"id": desk.asis_doc, "targets": []}]
    assert [group["state"] for group in out["groups"]] == ["unassigned"] * 5
    assert all(group["targets"] == [] and group["line_targets"] is None for group in out["groups"])
    assert out["progress"] == {"groups": 5, "assigned": 0, "split": 0, "partial": 0, "unassigned": 5}


def test_mappings_open_to_members_only(client: TestClient, desk: Desk) -> None:
    add_member(client, desk.bundle_id, "qa.lead")
    url = f"/api/bundles/{desk.bundle_id}/mappings"

    assert client.get(url, headers=EDITOR).status_code == 200
    # 구성원이 아니면 묶음이 없는 것과 같다 — 원문과 함께 보는 값이라 bundle.admin에게도 열지 않는다
    assert client.get(url, headers=OUTSIDER).status_code == 404
    assert client.get(url, headers=ADMIN).status_code == 404
    assert desk.post([_set([desk.group("7.4")], [desk.node("ch3")])], headers=OUTSIDER).status_code == 404
    assert desk.undo(headers=ADMIN).status_code == 404


# --- 저장 ---


def test_set_replaces_the_targets_of_a_group_and_bumps_the_revision(desk: Desk) -> None:
    before = desk.revision

    out = desk.save(_set([desk.group("7.4.1")], [desk.node("ch2/2.1")]))

    assert out["revision"] == before + 1 == desk.revision
    assert [(row["source_kind"], row["source_id"], row["target_node_id"], row["position"], row["origin"]) for row in out["rows_changed"]] == [
        ("group", desk.groups["7.4.1"], desk.nodes["ch2/2.1"], 0, "human"),
    ]
    assert out["rows_deleted"] == [] and out["documents"] == []
    assert [(group["id"], group["state"]) for group in out["groups"]] == [(desk.groups["7.4.1"], "assigned")]
    assert out["groups"][0]["targets"] == [
        {"kind": "node", "node_id": desk.nodes["ch2/2.1"], "via": "group", "mapping_id": out["rows_changed"][0]["id"]},
    ]

    again = desk.save(_set([desk.group("7.4.1")], [desk.node("ch3")], origin="recommended"))

    assert again["rows_deleted"] == [out["rows_changed"][0]["id"]]
    assert [(row["target_node_id"], row["origin"]) for row in again["rows_changed"]] == [(desk.nodes["ch3"], "recommended")]
    assert desk.targets("7.4.1") == [("node", desk.nodes["ch3"], "group")]
    assert _count(Mapping, Mapping.bundle_id == desk.bundle_id) == 1


def test_set_keeps_the_row_of_a_target_that_stays(desk: Desk) -> None:
    # 1:다에서 대상 하나를 뺄 때 — 남는 대상의 행(사유 · 요약)은 그대로다
    first = desk.save(_set([desk.group("7.4")], [desk.node("ch1/1.1"), desk.node("ch3")]))
    kept = next(row for row in first["rows_changed"] if row["target_node_id"] == desk.nodes["ch3"])
    desk.save({"op": "edit", "mapping_id": kept["id"], "justification_extra": "Moved to cleanup."})

    out = desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))

    assert len(out["rows_deleted"]) == 1
    rows = desk.read()["rows"]
    assert [(row["id"], row["position"], row["justification_extra"]) for row in rows] == [(kept["id"], 0, "Moved to cleanup.")]


def test_add_appends_a_second_target_and_ignores_one_already_there(desk: Desk) -> None:
    # N9-AC5: 또 보내기(1:다)
    desk.save(_set([desk.group("7.5")], [desk.node("ch2/2.1")]))

    out = desk.save({"op": "add", "sources": [desk.group("7.5")], "targets": [desk.node("ch3"), desk.node("ch2/2.1")]})

    assert [(row["target_node_id"], row["position"]) for row in out["rows_changed"]] == [(desk.nodes["ch3"], 1)]
    assert desk.targets("7.5") == [("node", desk.nodes["ch2/2.1"], "group"), ("node", desk.nodes["ch3"], "group")]
    assert desk.states()["7.5"] == "assigned"


def test_clear_removes_own_rows_so_the_group_inherits_again(desk: Desk) -> None:
    # N9-AC2: 문서째 보내면 모든 묶음이 물려받고, 한 묶음을 따로 보내면 그 묶음만 자기 대상이다
    whole = desk.save(_set([{"kind": "document", "id": desk.asis_doc}], [desk.node("ch1")]))

    assert whole["documents"] == [
        {"id": desk.asis_doc, "targets": [
            {"kind": "node", "node_id": desk.nodes["ch1"], "via": "document", "mapping_id": whole["rows_changed"][0]["id"]},
        ]},
    ]
    assert {group["state"] for group in whole["groups"]} == {"assigned"} and len(whole["groups"]) == 5
    assert all(group["targets"][0]["via"] == "document" for group in whole["groups"])

    desk.save(_set([desk.group("7.4.2")], [desk.node("ch2/2.1")]))

    assert desk.targets("7.4.2") == [("node", desk.nodes["ch2/2.1"], "group")]
    assert desk.targets("7.4.1") == [("node", desk.nodes["ch1"], "document")]

    desk.save({"op": "clear", "sources": [desk.group("7.4.2")]})

    assert desk.targets("7.4.2") == [("node", desk.nodes["ch1"], "document")]
    # "사람이 지움" 표시(B2)는 정답표를 가져오는 씨앗 묶음에서만 남는다
    assert run_in_session(lambda session: session.scalar(select(func.count()).select_from(SeedClear))) == 0
    assert desk.read()["progress"]["assigned"] == 5


def test_a_line_of_its_own_splits_the_group(desk: Desk) -> None:
    # N9-AC3: 묶음 안 줄 하나를 다른 곳으로 보내면 Split, 진행 띠의 갈라짐 수가 는다
    desk.save(_set([desk.group("7.4.1")], [desk.node("ch1/1.2")]))
    first, second, third = desk.lines["7.4.1"]

    out = desk.save(_set([{"kind": "line", "id": third}], [desk.node("ch3")]))

    group = out["groups"][0]
    assert (group["id"], group["state"]) == (desk.groups["7.4.1"], "split")
    assert [(target["node_id"], target["via"]) for target in group["targets"]] == [(desk.nodes["ch1/1.2"], "group")]
    assert {int(line_id): [(t["node_id"], t["via"]) for t in targets] for line_id, targets in group["line_targets"].items()} == {
        first: [(desk.nodes["ch1/1.2"], "group")], second: [(desk.nodes["ch1/1.2"], "group")],
        third: [(desk.nodes["ch3"], "line")],
    }
    assert desk.read()["progress"] == {"groups": 5, "assigned": 0, "split": 1, "partial": 0, "unassigned": 4}


def test_a_line_sent_from_an_unassigned_group_makes_it_partial(desk: Desk) -> None:
    desk.save(_set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [{"kind": "deleted"}]))

    assert desk.states()["7.4.1"] == "partial"
    assert desk.read()["progress"]["partial"] == 1


def test_several_sources_go_in_one_save_and_one_undo(desk: Desk) -> None:
    # N9-AC4: 여러 묶음을 골라 Deleted — 한 요청, 되돌리기도 한 번
    keys = ["(front)", "7.4", "7.4.1", "7.4.2", "7.5"]

    out = desk.save(_set([desk.group(key) for key in keys], [{"kind": "deleted"}]))

    assert len(out["rows_changed"]) == 5 and {row["target_kind"] for row in out["rows_changed"]} == {"deleted"}
    assert set(desk.states().values()) == {"assigned"}

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert len(undone.json()["rows_deleted"]) == 5 and undone.json()["rows_changed"] == []
    assert {group["state"] for group in undone.json()["groups"]} == {"unassigned"}
    assert desk.read()["rows"] == []


def test_edit_changes_only_the_sent_fields(desk: Desk) -> None:
    row = desk.save(_set([desk.group("7.4")], [desk.node("ch3")], justification_extra="First."))["rows_changed"][0]

    out = desk.save({"op": "edit", "mapping_id": row["id"], "change_summary": "Wording only.", "unchanged_override": "changed"})

    edited = out["rows_changed"][0]
    # change_summary는 받아도 쓰지 않는다(사용자 결정 2026-12-06 — Change summary는 기계가 계산한다)
    assert (edited["justification_extra"], edited["change_summary"], edited["unchanged_override"]) == (
        "First.", "", "changed",
    )
    assert [(group["id"], group["state"]) for group in out["groups"]] == [(desk.groups["7.4"], "assigned")]  # 풀이는 그대로

    cleared = desk.save({"op": "edit", "mapping_id": row["id"], "unchanged_override": None, "justification_extra": ""})

    assert (cleared["rows_changed"][0]["unchanged_override"], cleared["rows_changed"][0]["justification_extra"]) == (None, "")
    assert cleared["rows_changed"][0]["change_summary"] == ""


def test_save_records_one_event_without_source_text(desk: Desk) -> None:
    desk.save(_set([desk.group("7.4.1")], [desk.node("ch3")]))

    async def _load(session: AsyncSession) -> dict:
        event = await session.scalar(
            select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "mappings.save")
        )
        assert event is not None
        return event.payload

    payload = run_in_session(_load)
    assert payload["sources"] == [["group", desk.groups["7.4.1"]]] and payload["before"] == []
    assert [(row["target_kind"], row["target_node_id"]) for row in payload["after"]] == [("node", desk.nodes["ch3"])]
    assert "합성" not in str(payload)  # 원문 글은 기록에 없다


@pytest.mark.parametrize(
    ("build", "code"),
    [
        (lambda desk: _set([desk.group("7.4")], [{"kind": "node", "node_id": 999_999}]), "target_node_not_in_bundle"),
        (lambda desk: _set([{"kind": "group", "id": 999_999}], [desk.node("ch3")]), "source_not_in_bundle"),
        (lambda desk: _set([{"kind": "document", "id": desk.tobe_doc}], [desk.node("ch3")]), "source_not_in_bundle"),
        (lambda desk: _set([desk.group("7.4")], [{"kind": "deleted"}, desk.node("ch3")]), "delete_with_target"),
        (lambda desk: _set([desk.group("7.4")], [{"kind": "na"}, {"kind": "deleted"}]), "delete_with_target"),
        (lambda desk: _set([desk.group("7.4")], [{"kind": "node"}]), "target_node_required"),
        (lambda desk: _set([desk.group("7.4")], [{"kind": "na", "node_id": desk.nodes["ch3"]}]), "target_node_required"),
    ],
)
def test_save_rejects_a_bad_target_or_source(desk: Desk, build, code: str) -> None:  # noqa: ANN001 -- 표의 람다
    before = desk.revision

    response = desk.post([build(desk)])

    assert (response.status_code, response.json()["detail"]["code"]) == (422, code), response.text
    assert desk.revision == before and desk.read()["rows"] == []


def test_a_group_line_node_is_a_target_and_one_undo_takes_it_back(desk: Desk) -> None:
    # G1: To-be 묶음(줄 마디 A)도 섹션처럼 대상이다 — 전에는 422 line_target_not_open(N9-AC7)
    out = desk.save(_set([desk.group("7.4")], [desk.node("ch1/1.1/A"), desk.node("ch1/1.1/B")]))

    assert [(row["target_kind"], row["target_node_id"]) for row in out["rows_changed"]] == [
        ("node", desk.nodes["ch1/1.1/A"]), ("node", desk.nodes["ch1/1.1/B"]),
    ]
    assert desk.targets("7.4") == [("node", desk.nodes["ch1/1.1/A"], "group"), ("node", desk.nodes["ch1/1.1/B"], "group")]

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.read()["rows"] == [] and desk.states()["7.4"] == "unassigned"


def test_a_node_of_another_bundle_is_not_a_target(client: TestClient, desk: Desk) -> None:
    other = Desk(client)

    response = desk.post([_set([desk.group("7.4")], [other.node("ch3")])])

    assert (response.status_code, response.json()["detail"]["code"]) == (422, "target_node_not_in_bundle")
    assert desk.post([_set([other.group("7.4")], [desk.node("ch3")])]).json()["detail"]["code"] == "source_not_in_bundle"


def test_add_cannot_mix_deleted_with_a_node(desk: Desk) -> None:
    desk.save(_set([desk.group("7.4")], [{"kind": "deleted"}]))

    mixed = desk.post([{"op": "add", "sources": [desk.group("7.4")], "targets": [desk.node("ch3")]}])
    desk.save(_set([desk.group("7.5")], [desk.node("ch3")]))
    reverse = desk.post([{"op": "add", "sources": [desk.group("7.5")], "targets": [{"kind": "na"}]}])

    assert [(r.status_code, r.json()["detail"]["code"]) for r in (mixed, reverse)] == [(422, "delete_with_target")] * 2
    # 같은 Deleted를 또 더하는 것은 "이미 있으면 그대로"다
    assert desk.save({"op": "add", "sources": [desk.group("7.4")], "targets": [{"kind": "deleted"}]})["rows_changed"] == []


@pytest.mark.parametrize(
    ("build", "left"),
    [
        (lambda desk: [_set([desk.group("7.4")], [desk.node("ch3")]), _set([desk.group("7.4")], [desk.node("ch2/2.1")])], ["ch2/2.1"]),
        (lambda desk: [_set([desk.group("7.4")], [desk.node("ch3")]), {"op": "clear", "sources": [desk.group("7.4")]}], []),
        (
            lambda desk: [
                {"op": "add", "sources": [desk.group("7.4")], "targets": [desk.node("ch3")]},
                _set([desk.group("7.4")], [desk.node("ch1/1.1")]),
            ],
            ["ch1/1.1"],
        ),
    ],
)
def test_two_ops_on_the_same_source_in_one_request(desk: Desk, build, left: list[str]) -> None:  # noqa: ANN001 -- 표의 람다
    # 앞 op가 더한 행을 뒤 op가 지운다 — 한 요청 안에서도 차례대로 적용된다
    before = desk.revision

    out = desk.save(*build(desk))

    assert [row["target_node_id"] for row in desk.read()["rows"]] == [desk.nodes[path] for path in left]
    assert (out["changed"], desk.revision) == (bool(left), before + (1 if left else 0))


def test_sending_the_same_target_again_changes_nothing_and_costs_no_undo(desk: Desk) -> None:
    # 같은 묶음에 D를 두 번 — 둘째는 바뀐 것이 없다: revision도 기록도 그대로라 Ctrl+Z 한 번이 첫 저장을 되돌린다
    first = desk.save(_set([desk.group("7.4")], [{"kind": "deleted"}]))
    revision = desk.revision

    again = desk.save(_set([desk.group("7.4")], [{"kind": "deleted"}]))

    assert (first["changed"], again["changed"], again["revision"], desk.revision) == (True, False, revision, revision)
    assert (again["rows_changed"], again["rows_deleted"]) == ([], [])
    assert [group["state"] for group in again["groups"]] == ["assigned"]  # 풀이는 그대로 싣는다
    assert _count(BundleEvent, BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "mappings.save") == 1
    assert desk.undo().status_code == 200
    assert desk.states()["7.4"] == "unassigned"


def test_a_kept_target_takes_the_origin_of_the_latest_pick(desk: Desk) -> None:
    # 이미 보낸 대상을 추천으로 다시 고르면 origin이 따라간다 — 그것만 바뀌어도 저장 한 번이다
    row = desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))["rows_changed"][0]

    out = desk.save(_set([desk.group("7.4")], [desk.node("ch3")], origin="recommended"))

    assert out["changed"] is True
    assert [(item["id"], item["origin"]) for item in out["rows_changed"]] == [(row["id"], "recommended")]


def test_save_with_a_stale_revision_is_a_conflict(client: TestClient, desk: Desk) -> None:
    # N9-AC8 서버 쪽: 늦게 보낸 쪽은 409를 받고, 다시 읽은 revision으로 보내면 들어간다
    add_member(client, desk.bundle_id, "qa.lead")
    seen = desk.revision
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]), headers=EDITOR)

    late = desk.post([_set([desk.group("7.5")], [desk.node("ch3")])], revision=seen)

    assert late.status_code == 409
    assert late.json()["detail"] == {
        "code": "revision_conflict", "conflicts": [{"entity": "bundle", "id": desk.bundle_id, "current_revision": seen + 1}],
    }
    assert desk.post([_set([desk.group("7.5")], [desk.node("ch3")])], revision=desk.read()["revision"]).status_code == 200
    assert desk.states()["7.4"] == desk.states()["7.5"] == "assigned"


def test_edit_of_an_unknown_mapping_is_not_found(desk: Desk) -> None:
    response = desk.post([{"op": "edit", "mapping_id": 999_999, "change_summary": "x"}])

    assert (response.status_code, response.json()["detail"]["code"]) == (404, "mapping_not_found")


@pytest.mark.parametrize(
    "body",
    [
        {"revision": 1, "ops": []},
        {"revision": 1, "ops": [{"op": "move", "sources": [{"kind": "group", "id": 1}]}]},
        {"revision": 1, "ops": [{"op": "clear", "sources": []}]},
        {"revision": 1, "ops": [{"op": "set", "sources": [{"kind": "block", "id": 1}], "targets": [{"kind": "na"}]}]},
        {"revision": 1, "ops": [{"op": "edit", "mapping_id": 1, "justification_extra": "x" * 1001}]},
        {"revision": 1, "ops": [{"op": "edit", "mapping_id": 1, "unchanged_override": "same"}]},
        {"revision": 1, "ops": [{"op": "set", "sources": [{"kind": "group", "id": 1}], "targets": [{"kind": "na"}], "origin": "robot"}]},
    ],
)
def test_save_validates_the_request_shape(desk: Desk, body: dict) -> None:
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json=body, headers=OWNER)

    assert response.status_code == 422


# --- 되돌리기 ---


def test_undo_restores_my_last_save_one_at_a_time(desk: Desk) -> None:
    # N9-AC1 서버 쪽: 보낸 것을 되돌리면 미배정으로 돌아간다. 다음 되돌리기는 그 앞의 저장으로 간다
    first = desk.save(_set([desk.group("7.4")], [desk.node("ch1/1.1")], justification_extra="Kept."))
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    restored = undone.json()["rows_changed"]
    # 되살린 행은 그 저장 앞의 값 그대로다(id · 사유)
    assert [(row["id"], row["target_node_id"], row["justification_extra"]) for row in restored] == [
        (first["rows_changed"][0]["id"], desk.nodes["ch1/1.1"], "Kept."),
    ]
    assert desk.targets("7.4") == [("node", desk.nodes["ch1/1.1"], "group")]

    assert desk.undo().status_code == 200
    assert desk.states()["7.4"] == "unassigned"
    nothing = desk.undo()
    assert (nothing.status_code, nothing.json()["detail"]["code"]) == (422, "nothing_to_undo")


def test_undo_is_refused_after_someone_else_changed_the_same_source(client: TestClient, desk: Desk) -> None:
    add_member(client, desk.bundle_id, "qa.lead")
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))
    desk.save(_set([desk.group("7.4")], [desk.node("ch2/2.1")]), headers=EDITOR)
    before = desk.revision

    refused = desk.undo()

    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "undo_conflict")
    assert desk.revision == before and desk.targets("7.4") == [("node", desk.nodes["ch2/2.1"], "group")]
    # 그 사람이 자기 저장을 되돌리면 내 저장이 남긴 값으로 돌아오고, 그러면 내 것도 되돌릴 수 있다
    assert desk.undo(headers=EDITOR).status_code == 200
    assert desk.undo().status_code == 200
    assert desk.states()["7.4"] == "unassigned"


def test_undo_touches_only_my_saves_and_another_source_does_not_block_it(client: TestClient, desk: Desk) -> None:
    add_member(client, desk.bundle_id, "qa.lead")
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))
    desk.save(_set([desk.group("7.5")], [desk.node("ch3")]), headers=EDITOR)

    assert desk.undo().status_code == 200  # 다른 사람은 다른 묶음을 고쳤다

    assert desk.states()["7.4"] == "unassigned" and desk.states()["7.5"] == "assigned"
    assert desk.undo().json()["detail"]["code"] == "nothing_to_undo"  # 남의 저장은 내 되돌리기가 아니다


def test_undo_checks_the_revision_and_is_refused_once_the_target_document_is_gone(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))
    desk.save({"op": "clear", "sources": [desk.group("7.4")]})

    assert desk.undo(revision=1).status_code == 409

    response = client.delete(f"/api/documents/{desk.tobe_doc}?revision={desk.revision}", headers=OWNER)
    assert response.status_code == 200, response.text
    gone = desk.undo()  # 되살릴 행의 마디가 지워졌다

    assert (gone.status_code, gone.json()["detail"]["code"]) == (409, "undo_conflict")


# --- 사유 목록 ---


def _phrases(client: TestClient, headers: dict[str, str] = OWNER) -> list[dict]:
    response = client.get("/api/justification-phrases", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["phrases"]


def test_a_new_justification_joins_the_list_and_the_same_text_counts_up(client: TestClient, desk: Desk) -> None:
    # N9-T4 · AC6: 새 글은 행이 되고, 빈 글자만 다른 같은 글은 쓰인 수가 는다. 다른 묶음에서도 목록 맨 위에 보인다
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")], justification_extra="Moved to  the WI."))
    desk.save(_set([desk.group("7.5")], [desk.node("ch3")], justification_extra="Split by task."))
    row = desk.read()["rows"][0]
    desk.save({"op": "edit", "mapping_id": row["id"], "justification_extra": "Moved to the WI. "})

    phrases = _phrases(client, OUTSIDER)

    assert [(phrase["text"], phrase["use_count"], phrase["lang"]) for phrase in phrases] == [
        ("Moved to the WI.", 2, "ko"), ("Split by task.", 1, "ko"),
    ]
    # 매핑의 사유는 쓴 그대로(앞뒤 빈 글자만 뗀다)
    assert desk.read()["rows"][0]["justification_extra"] == "Moved to the WI."


def test_one_save_counts_a_phrase_once_however_many_sources(desk: Desk) -> None:
    desk.save(_set([desk.group("7.4"), desk.group("7.5")], [desk.node("ch3")], justification_extra="Same reason."))

    assert [(phrase["text"], phrase["use_count"]) for phrase in _phrases(desk.client)] == [("Same reason.", 1)]


def test_reference_managers_edit_and_switch_off_phrases(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")], justification_extra="Typo reasn."))
    desk.save(_set([desk.group("7.5")], [desk.node("ch3")], justification_extra="Other."))
    add_grant("user", "qa.lead", permission="reference.manage")
    listed = client.get("/api/admin/justification-phrases", headers=EDITOR).json()["phrases"]
    typo = next(phrase for phrase in listed if phrase["text"] == "Typo reasn.")
    url = f"/api/admin/justification-phrases/{typo['id']}"

    assert client.get("/api/admin/justification-phrases", headers=OWNER).status_code == 403
    assert client.patch(url, json={"active": False}, headers=OWNER).status_code == 403
    fixed = client.patch(url, json={"text": " Typo  reason. "}, headers=EDITOR)
    taken = client.patch(url, json={"text": "Other."}, headers=EDITOR)
    off = client.patch(url, json={"active": False}, headers=EDITOR)

    assert (fixed.status_code, fixed.json()["text"], fixed.json()["created_by"]) == (200, "Typo reason.", "qa.member")
    assert (taken.status_code, taken.json()["detail"]["code"]) == (409, "phrase_exists")
    assert (off.status_code, off.json()["active"]) == (200, False)
    assert [phrase["text"] for phrase in _phrases(client)] == ["Other."]  # 꺼진 것은 고르는 목록에서 빠진다
    assert client.patch("/api/admin/justification-phrases/999999", json={"active": True}, headers=EDITOR).status_code == 404
    # 이미 저장된 매핑의 사유는 그대로다
    assert {row["justification_extra"] for row in desk.read()["rows"]} == {"Typo reasn.", "Other."}


# --- 문서 · 묶음을 지울 때 ---


def test_deleting_a_document_counts_and_removes_its_mappings(client: TestClient, desk: Desk) -> None:
    # N2-R10: As-is 문서는 그 문서 · 묶음 · 줄에서 나간 매핑, To-be 문서는 그 문서의 마디로 간 매핑
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    tobe = client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"]
    clause = next(node["id"] for node in tobe[1]["nodes"] if node["path"] == "6.1")
    desk.save(
        _set([{"kind": "document", "id": desk.asis_doc}], [desk.node("ch1")]),
        _set([desk.group("7.4")], [desk.node("ch3"), {"kind": "node", "node_id": clause}]),
        _set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [{"kind": "deleted"}]),
    )

    def impact(document_id: int) -> int:
        return client.get(f"/api/documents/{document_id}/impact", headers=OWNER).json()["mappings"]

    assert (impact(desk.asis_doc), impact(desk.tobe_doc), impact(sop["id"])) == (4, 2, 1)

    assert client.delete(f"/api/documents/{sop['id']}?revision={desk.revision}", headers=OWNER).status_code == 200
    assert _count(Mapping, Mapping.bundle_id == desk.bundle_id) == 3
    assert client.delete(f"/api/documents/{desk.asis_doc}?revision={desk.revision}", headers=OWNER).status_code == 200
    assert _count(Mapping, Mapping.bundle_id == desk.bundle_id) == 0


def test_a_group_that_disappears_takes_its_mappings_with_it(desk: Desk) -> None:
    # 줄을 손질해 묶음이 없어지면(N16) 그 묶음의 매핑도 지운다 — 묶음 id는 FK가 아니다
    desk.save(_set([desk.group("7.5")], [desk.node("ch3")]), _set([desk.group("7.4")], [desk.node("ch3")]))

    async def _merge_away(session: AsyncSession) -> None:
        for line in await session.scalars(select(AsisLine).where(AsisLine.group_id == desk.groups["7.5"])):
            line.opener = None
        await session.flush()
        await rebuild_groups(session, desk.asis_doc)
        await session.commit()

    run_in_session(_merge_away)

    assert [row["source_id"] for row in desk.read()["rows"]] == [desk.groups["7.4"]]


# --- To-be 문서를 지워 보낸 곳이 사라진 묶음(Target removed, U10 · D25) ---


def _delete_document(client: TestClient, desk: Desk, document_id: int) -> None:
    response = client.delete(f"/api/documents/{document_id}?revision={desk.revision}", headers=OWNER)
    assert response.status_code == 200, response.text


def _removed(desk: Desk, headers: dict[str, str] = OWNER) -> dict[str, dict | None]:
    by_id = {group["id"]: group["target_removed"] for group in desk.read(headers)["groups"]}
    return {key: by_id[group_id] for key, group_id in desk.groups.items()}


def _tobe_name(client: TestClient, desk: Desk, document_id: int) -> str:
    documents = client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"]
    found = next(document for document in documents if document["id"] == document_id)
    return found["doc_no"] or found["title"]


def test_deleting_a_tobe_document_marks_the_groups_that_lost_their_target(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    tobe = client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"]
    clause = next(node["id"] for node in tobe[1]["nodes"] if node["path"] == "6.1")
    desk.save(
        _set([desk.group("7.4")], [desk.node("ch3")]),
        _set([desk.group("7.5")], [desk.node("ch3"), {"kind": "node", "node_id": clause}]),  # 다른 문서의 곳이 남는다
    )
    name = _tobe_name(client, desk, desk.tobe_doc)

    _delete_document(client, desk, desk.tobe_doc)
    marks = _removed(desk)

    assert marks["7.4"] is not None
    assert (marks["7.4"]["document_name"], marks["7.4"]["actor"]) == (name, "qa.member")
    assert marks["7.4"]["at"]
    # 보낸 곳이 남은 묶음 · 처음부터 보내지 않은 묶음에는 까닭이 없다
    assert marks["7.5"] is None and marks["(front)"] is None and marks["7.4.1"] is None
    assert desk.states()["7.4"] == "unassigned"
    # 기록에는 함께 지운 매핑의 As-is 대상(ID)과 문서 이름만 — 원문 글은 없다
    event = run_in_session(lambda session: session.scalar(
        select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "document.delete")
    ))
    assert sorted(map(tuple, event.payload["removed_sources"])) == [("group", desk.groups["7.4"]), ("group", desk.groups["7.5"])]
    assert event.payload["document_name"] == name
    # 구성원이 아니면 묶음이 없는 것과 같다(그대로)
    assert client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OUTSIDER).status_code == 404
    assert sop["side"] == "tobe"


def test_sending_the_group_again_clears_the_mark(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))
    _delete_document(client, desk, desk.tobe_doc)
    tobe = client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"]
    clause = next(node["id"] for node in tobe[0]["nodes"] if node["path"] == "6.1")
    assert tobe[0]["id"] == sop["id"]

    write = desk.save(_set([desk.group("7.4")], [{"kind": "node", "node_id": clause}]))

    # 저장 응답의 풀이도 같은 판정이다 — 화면은 다시 읽기 전에 칩을 내린다
    assert [group["target_removed"] for group in write["groups"] if group["id"] == desk.groups["7.4"]] == [None]
    assert _removed(desk)["7.4"] is None
    # 지운 뒤 그 대상을 사람이 한 번 건드렸으면 옛 까닭은 끝났다 — 다시 비워도(Clear) 몇 달 전 까닭이 다시 뜨지 않는다
    desk.save({"op": "clear", "sources": [desk.group("7.4")]})
    assert desk.states()["7.4"] == "unassigned" and _removed(desk)["7.4"] is None


def test_a_document_wide_target_sent_again_then_cleared_marks_no_other_group(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    asis_doc = {"kind": "document", "id": desk.asis_doc}
    desk.save(_set([asis_doc], [desk.node("ch1")]), _set([desk.group("7.4")], [desk.node("ch3")]))
    _delete_document(client, desk, desk.tobe_doc)
    tobe = client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"]
    clause = next(node["id"] for node in tobe[0]["nodes"] if node["path"] == "6.1")
    assert tobe[0]["id"] == sop["id"] and all(mark is not None for mark in _removed(desk).values())

    desk.save(_set([asis_doc], [{"kind": "node", "node_id": clause}]))
    desk.save({"op": "clear", "sources": [asis_doc]})
    marks = _removed(desk)

    # 건드린 열쇠(문서째)만 끝난다 — 문서째로 물려받던 묶음들에는 옛 까닭이 붙지 않고, 손대지 않은 7.4 자신의 행은 그대로 까닭이다
    assert set(desk.states().values()) == {"unassigned"}
    assert marks["7.4"] is not None
    assert all(mark is None for key, mark in marks.items() if key != "7.4")


def test_a_save_on_another_group_after_the_delete_leaves_the_mark(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))
    _delete_document(client, desk, desk.tobe_doc)
    clause = next(
        node["id"] for node in client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"][0]["nodes"]
        if node["path"] == "6.1"
    )

    desk.save(_set([desk.group("7.5")], [{"kind": "node", "node_id": clause}]))

    # 지우기만 있고 그 대상은 손댄 적이 없다 — 다른 묶음의 저장은 까닭을 끝내지 않는다
    assert _removed(desk)["7.4"] is not None and sop["side"] == "tobe"


def test_a_document_wide_or_line_target_lost_marks_the_groups_still_to_do(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    tobe = client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"]
    clause = next(node["id"] for node in tobe[1]["nodes"] if node["path"] == "6.1")
    desk.save(
        _set([{"kind": "document", "id": desk.asis_doc}], [desk.node("ch1")]),
        _set([desk.group("7.5")], [{"kind": "node", "node_id": clause}]),
        # 줄만 보낸 묶음(나머지 줄은 문서째 행을 물려받는다)
        _set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [desk.node("ch3")]),
    )

    _delete_document(client, desk, desk.tobe_doc)
    marks, states = _removed(desk), desk.states()

    # 문서째 행이 사라져 할 일로 돌아간 묶음에는 까닭, 제 곳이 남은 7.5에는 없다
    assert states["7.4"] == "unassigned" and marks["7.4"] is not None
    assert states["7.5"] == "assigned" and marks["7.5"] is None
    assert marks["7.4.1"] is not None  # 줄의 곳과 물려받던 곳이 함께 사라졌다
    assert sop["side"] == "tobe"


def test_deleting_an_asis_document_leaves_no_mark(client: TestClient, desk: Desk) -> None:
    other = _upload(client, desk.bundle_id, CASES["S_INTERLEAVED"](), "SYNTHETIC_SOP-QA-0102 interleaved.docx", "asis")
    desk.save(_set([{"kind": "document", "id": desk.asis_doc}], [desk.node("ch1")]))

    _delete_document(client, desk, desk.asis_doc)

    groups = desk.read()["groups"]
    assert groups and all(group["document_id"] == other["id"] and group["target_removed"] is None for group in groups)
    event = run_in_session(lambda session: session.scalar(
        select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "document.delete")
    ))
    assert "removed_sources" not in event.payload


def test_a_mark_does_not_leak_into_another_bundle(client: TestClient, desk: Desk) -> None:
    other = Desk(client)
    desk.save(_set([desk.group("7.4")], [desk.node("ch3")]))
    other.save(_set([other.group("7.4")], [other.node("ch3")]))

    _delete_document(client, desk, desk.tobe_doc)

    assert _removed(desk)["7.4"] is not None
    assert all(mark is None for mark in _removed(other).values())
    assert other.states()["7.4"] == "assigned"


def test_bundle_list_and_overview_carry_the_progress(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.group("7.4"), desk.group("7.5")], [desk.node("ch3")]))
    desk.save(_set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [{"kind": "na"}]))

    listed = client.get("/api/bundles", headers=OWNER).json()

    assert get_bundle(client, desk.bundle_id)["progress"] == {"groups": 5, "assigned": 2}
    assert [item["progress"] for item in listed if item["id"] == desk.bundle_id] == [{"groups": 5, "assigned": 2}]


# --- Justification 고유값 · 일괄 바꾸기 (사용자 결정 2026-12-06) ---


def _list_justifications(desk: Desk, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    return desk.client.get(f"/api/bundles/{desk.bundle_id}/justifications", headers=headers)


def _replace_justification(desk: Desk, old: str, new: str, *, revision: int | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    body = {"revision": revision if revision is not None else desk.revision, "from": old, "to": new}
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/justifications/replace", json=body, headers=headers)


def _seed_justifications(desk: Desk) -> None:
    """7.4 · 7.5 묶음 행은 "Reworded."(7.5는 DB에 앞뒤 공백까지), 7.4.1 첫 줄 행은 "Moved."."""
    desk.save(
        _set([desk.group("7.4"), desk.group("7.5")], [desk.node("ch3")], justification_extra="Reworded."),
        _set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [desk.node("ch3")], justification_extra="Moved."),
    )

    async def _pad(session: AsyncSession) -> None:
        row = await session.scalar(select(Mapping).where(Mapping.source_kind == "group", Mapping.source_id == desk.groups["7.5"]))
        row.justification_extra = "  Reworded. "
        await session.commit()

    run_in_session(_pad)


def test_justifications_list_distinct_texts_with_rows_and_groups(desk: Desk) -> None:
    _seed_justifications(desk)

    response = _list_justifications(desk)

    assert response.status_code == 200, response.text
    # 앞뒤 공백만 무시하고 같은 글 — 글 차례(대소문자를 접어서), 빈 사유는 싣지 않는다
    assert response.json() == {
        "items": [{"text": "Moved.", "rows": 1, "groups": 1}, {"text": "Reworded.", "rows": 2, "groups": 2}],
        "revision": desk.revision,
    }
    assert _list_justifications(desk, OUTSIDER).status_code == 404  # 매핑 읽기와 같게 구성원만


def test_replace_rewrites_every_row_with_that_text_in_one_save_and_one_undo(desk: Desk) -> None:
    _seed_justifications(desk)
    before = desk.revision

    response = _replace_justification(desk, " Reworded. ", "Wording aligned.")

    assert response.status_code == 200, response.text
    out = response.json()
    assert (out["changed"], out["revision"]) == (True, before + 1)
    assert sorted(row["source_id"] for row in out["rows_changed"]) == sorted([desk.groups["7.4"], desk.groups["7.5"]])
    assert {row["justification_extra"] for row in out["rows_changed"]} == {"Wording aligned."}
    assert [item["text"] for item in _list_justifications(desk).json()["items"]] == ["Moved.", "Wording aligned."]
    phrases = desk.client.get("/api/justification-phrases", headers=OWNER).json()["phrases"]
    assert "Wording aligned." in {phrase["text"] for phrase in phrases}  # 쓴 글은 사유 목록에 오른다

    undone = desk.undo()  # Ctrl+Z 한 번이 두 행을 함께 되돌린다
    assert undone.status_code == 200, undone.text
    assert [item["text"] for item in _list_justifications(desk).json()["items"]] == ["Moved.", "Reworded."]

    cleared = _replace_justification(desk, "Reworded.", "")  # 빈 글로 바꾸기 = 지우기
    assert cleared.status_code == 200, cleared.text
    assert [item["text"] for item in _list_justifications(desk).json()["items"]] == ["Moved."]


def test_replace_rejects_an_unknown_text_a_stale_list_and_outsiders(desk: Desk) -> None:
    _seed_justifications(desk)

    missing = _replace_justification(desk, "Never written.", "x")
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "justification_not_found")
    stale = _replace_justification(desk, "Moved.", "x", revision=desk.revision - 1)
    assert (stale.status_code, stale.json()["detail"]["code"]) == (409, "revision_conflict")
    assert _replace_justification(desk, "Moved.", "x", headers=OUTSIDER).status_code == 404
    assert _replace_justification(desk, "   ", "x").status_code == 422  # 바꿀 글은 비울 수 없다
    assert _replace_justification(desk, "Moved.", "x" * 1001).status_code == 422  # 사유 상한 1,000자
