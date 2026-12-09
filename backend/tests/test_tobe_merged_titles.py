"""합친 섹션의 제목 글(1차 C4, 설계 메모 docs/superpowers/specs/2026-12-10-tobe-merged-title-design.md) — 숨긴 마디의 제목이 읽을 때
받는 섹션 글의 그 마디가 있던 자리에 줄처럼 든다. 자리 규칙 표(순수), 사슬 · 되돌리기, 쓰는 곳 다섯(바뀌지 않음 · 추천 점수 글 · Batch 같은 글 ·
화면 줄 · 예시). 합성 To-be(scripts.synthetic_tobe)로."""

from collections.abc import Iterator, Sequence
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import exact_match, ingest, recommend
from app.sop.examples import load_node_briefs
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Mapping, TobeLine, TobeNode
from app.sop.section_rank import build_section_score_text, normalize_score_text
from app.sop.tobe_tree import (
    KIND_HEADING,
    KIND_SENTENCE,
    MERGED_TITLE_END,
    MergedTitle,
    RetiredTitleNode,
    TitleAnchorLine,
    build_section_text,
    merge_title_lines,
    place_merged_titles,
)
from app.sop.unchanged import load_compare_inputs
from app.sop.unchanged_rules import judge_unchanged, make_compare_line
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, build_tobe_sop
from tests.access_helpers import add_grant, run_in_session
from tests.golden.asis_cases import CASES
from tests.sop_helpers import OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


# --- 자리 규칙 표(순수) ---


@dataclass
class _Line:
    id: int
    node: str
    lang: str
    order_index: int
    kind: str = KIND_SENTENCE
    text: str = ""


def _run_merges(
    order: Sequence[str], lines: Sequence[tuple[str, str, int]], merges: Sequence[tuple[str, str]], *,
    titles: dict[str, tuple[str, str]] | None = None, heading: dict[int, str] | None = None,
    moves: Sequence[tuple[int, str]] = (),
) -> tuple[dict[str, list[_Line]], dict[int, list[MergedTitle]], dict[str, int]]:
    """마디 이름(나무 차례) · 줄 (마디, 언어, 차례) · 합치기 (숨길 마디, 받을 마디)를 차례로 적용한다 — tobe_edit의 demote처럼 줄을 옮기고
    기록(옮긴 줄 id)을 남긴 뒤 place_merged_titles를 부른다. 제목은 기본 (T<이름>, T<이름>), heading은 그 차례의 줄을 제목 줄로.
    moves는 합친 뒤의 (줄 차례, 새 마디) — 새 섹션 시작 · 경계 옮기기처럼 줄이 다른 산 마디로 간 것."""
    ids = {name: index + 1 for index, name in enumerate(order)}
    holder = {
        order_index: _Line(order_index, node, lang, order_index, *((KIND_HEADING, heading[order_index]) if heading and order_index in heading else ()))
        for node, lang, order_index in lines
    }
    retired: list[RetiredTitleNode] = []
    for name, into in merges:
        moved = [line for line in holder.values() if line.node == name]
        for line in moved:
            line.node = into
        title_ko, title_en = (titles or {}).get(name, (f"T{name}", f"T{name}"))
        retired.append(RetiredTitleNode(
            id=ids[name], level="clause", order_index=ids[name], title_ko=title_ko, title_en=title_en, into_node_id=ids[into],
            moved_line_ids=tuple(line.id for line in moved),
        ))
    for order_index, node in moves:
        holder[order_index].node = node
    anchors = [
        TitleAnchorLine(
            id=line.id, node_id=ids[line.node], node_order=ids[line.node], lang=line.lang, kind=line.kind, order_index=line.order_index,
            text=line.text,
        )
        for line in holder.values()
    ]
    by_node: dict[str, list[_Line]] = {}
    for line in holder.values():
        by_node.setdefault(line.node, []).append(line)
    return by_node, place_merged_titles(retired, anchors), ids


def _read_section(by_node: dict[str, list[_Line]], placed: dict[int, list[MergedTitle]], ids: dict[str, int], name: str, lang: str) -> list:
    own = sorted((line for line in by_node.get(name, []) if lang is None or line.lang == lang), key=lambda line: line.order_index)
    items = merge_title_lines(own, placed.get(ids[name], []), lang)
    return [item.text if isinstance(item, MergedTitle) else item.order_index for item in items]


@pytest.mark.parametrize(
    ("order", "lines", "merges", "into", "expected"),
    [
        # 앞 섹션에 합침 — 옮긴 첫 줄 바로 앞
        (["S1", "S2"], [("S1", "ko", 10), ("S1", "ko", 11), ("S2", "ko", 20), ("S2", "ko", 21)], [("S2", "S1")], "S1",
         [10, 11, "TS2", 20, 21]),
        # 윗섹션에 합침(첫 자식)
        (["P", "C"], [("P", "ko", 10), ("C", "ko", 20), ("C", "ko", 21)], [("C", "P")], "P", [10, "TC", 20, 21]),
        # 제목뿐인 섹션 — 다음 마디의 첫 줄 앞(받는 섹션 밖이라 끝)
        (["S1", "S2", "S3"], [("S1", "ko", 10), ("S1", "ko", 11), ("S3", "ko", 30)], [("S2", "S1")], "S1", [10, 11, "TS2"]),
        # 제목뿐인 섹션 둘을 잇달아 — 같은 자리, 나무 차례
        (["S1", "S2", "S3", "S4"], [("S1", "ko", 10), ("S4", "ko", 40)], [("S2", "S1"), ("S3", "S1")], "S1", [10, "TS2", "TS3"]),
        # 줄 있는 섹션 둘을 잇달아
        (["S1", "S2", "S3"], [("S1", "ko", 10), ("S2", "ko", 20), ("S3", "ko", 30)], [("S2", "S1"), ("S3", "S1")], "S1",
         [10, "TS2", 20, "TS3", 30]),
        # 제목뿐인 섹션 뒤의 섹션도 합침 — 집 차례로 그 섹션 글 앞에 남는다
        (["S1", "S2", "S3", "S4"], [("S1", "ko", 10), ("S3", "ko", 30), ("S4", "ko", 40)], [("S2", "S1"), ("S3", "S1")], "S1",
         [10, "TS2", "TS3", 30]),
        # 사슬 — S3을 S2에, 다시 S2를 S1에
        (["S1", "S2", "S3"], [("S1", "ko", 10), ("S2", "ko", 20), ("S3", "ko", 30)], [("S3", "S2"), ("S2", "S1")], "S1",
         [10, "TS2", 20, "TS3", 30]),
        # 뒤에 줄 가진 마디가 없다 — 맨 끝
        (["S1", "S2"], [("S1", "ko", 10)], [("S2", "S1")], "S1", [10, "TS2"]),
    ],
)
def test_merged_title_position_table(order: list[str], lines: list, merges: list, into: str, expected: list) -> None:
    by_node, placed, ids = _run_merges(order, lines, merges, titles={name: (f"T{name}", "") for name in order})

    assert _read_section(by_node, placed, ids, into, "ko") == expected


def test_the_title_follows_its_first_moved_line_into_another_live_section() -> None:
    # S2를 S1에 합친 뒤 S2의 첫 줄(20)부터 새 섹션 N을 열면 제목은 N의 20 앞 — S1 끝에 남지 않는다
    by_node, placed, ids = _run_merges(
        ["S1", "S2", "N"], [("S1", "ko", 10), ("S2", "ko", 20), ("S2", "ko", 21)], [("S2", "S1")],
        titles={"S2": ("TS2", "")}, moves=[(20, "N"), (21, "N")],
    )

    assert _read_section(by_node, placed, ids, "S1", "ko") == [10]
    assert _read_section(by_node, placed, ids, "N", "ko") == ["TS2", 20, 21]


def test_each_language_title_stands_before_its_own_language_lines() -> None:
    by_node, placed, ids = _run_merges(
        ["S1", "S2"], [("S1", "ko", 10), ("S2", "ko", 20), ("S1", "en", 110), ("S2", "en", 120)], [("S2", "S1")],
        titles={"S2": ("절차 2", "Procedure 2")},
    )

    assert _read_section(by_node, placed, ids, "S1", "ko") == [10, "절차 2", 20]
    assert _read_section(by_node, placed, ids, "S1", "en") == [110, "Procedure 2", 120]
    assert _read_section(by_node, placed, ids, "S1", None) == [10, "절차 2", 20, 110, "Procedure 2", 120]


def test_a_blank_title_and_a_title_line_already_shown_add_no_line() -> None:
    # S2의 ko 첫 줄은 제목을 낸 줄(T2 — 새 섹션 시작의 머리 줄) — 합치면 보통 줄로 보이니 제목 줄을 또 넣지 않는다. en 제목은 비었다
    by_node, placed, ids = _run_merges(
        ["S1", "S2"], [("S1", "ko", 10), ("S2", "ko", 20), ("S2", "ko", 21), ("S1", "en", 110), ("S2", "en", 120)], [("S2", "S1")],
        titles={"S2": ("절차 2", "  ")}, heading={20: "절차 2"},
    )

    assert _read_section(by_node, placed, ids, "S1", "ko") == [10, 20, 21]
    assert _read_section(by_node, placed, ids, "S1", "en") == [110, 120]


def test_a_title_without_a_live_end_is_left_out() -> None:
    retired = [
        RetiredTitleNode(id=2, level="clause", order_index=2, title_ko="A", title_en="", into_node_id=3, moved_line_ids=()),
        RetiredTitleNode(id=3, level="clause", order_index=3, title_ko="B", title_en="", into_node_id=2, moved_line_ids=()),
    ]

    assert place_merged_titles(retired, []) == {}


def test_end_position_sorts_after_every_line() -> None:
    title = MergedTitle(merged_from=9, node_id=1, lang="ko", text="T", order_index=MERGED_TITLE_END, node_order=9)

    found = merge_title_lines([_Line(1, "S1", "ko", 2_000_000)], [title], "ko")

    assert found[-1] is title


def test_build_section_text_takes_merged_titles_of_every_node_in_the_section() -> None:
    @dataclass(frozen=True)
    class Node:
        id: int
        is_section: bool
        children: tuple = ()

    item = Node(2, False)
    section = Node(1, True, (item,))
    lines = {1: [_Line(10, "S", "ko", 10)], 2: [_Line(30, "A", "ko", 30)]}
    titles = {
        1: [MergedTitle(7, 1, "ko", "합친 1", 20, 7)],
        2: [MergedTitle(8, 2, "ko", "합친 2", 30, 8), MergedTitle(8, 2, "en", "Merged 2", 130, 8)],
    }

    found = build_section_text(section, "ko", lambda node: node.children, lambda node: lines.get(node.id, ()), merged_titles=titles)

    assert [getattr(item, "text", "") or item.order_index for item in found] == [10, "합친 1", "합친 2", 30]
    plain = build_section_text(section, "ko", lambda node: node.children, lambda node: lines.get(node.id, ()))
    assert [line.order_index for line in plain] == [10, 30]


def test_the_section_score_text_carries_merged_titles() -> None:
    @dataclass(frozen=True)
    class Node:
        id: int
        is_section: bool
        title_ko: str
        title_en: str

    @dataclass(frozen=True)
    class Line:
        lang: str
        order_index: int
        text: str

    node = Node(1, True, "절차 1", "Procedure 1")
    titles = {1: [MergedTitle(2, 1, "ko", "시료 확인", 20, 2)]}

    text = build_section_score_text(node, "ko", lambda _: (), lambda _: [Line("ko", 10, "저울을 준비한다.")], merged_titles=titles)

    assert normalize_score_text("시료 확인") in text


def test_a_merged_output_language_title_keeps_the_other_language_fallback() -> None:
    # 출력 언어 en, 섹션의 저장된 줄은 ko뿐 — en 합친 제목 하나가 ko 줄로 대신 보이기를 막지 않는다(언어는 저장된 줄로 고른다)
    @dataclass(frozen=True)
    class Node:
        id: int
        is_section: bool
        title_ko: str
        title_en: str

    @dataclass(frozen=True)
    class Line:
        lang: str
        order_index: int
        text: str

    node = Node(1, True, "절차 1", "Procedure 1")
    titles = {1: [MergedTitle(2, 1, "en", "Procedure 2", MERGED_TITLE_END, 2), MergedTitle(2, 1, "ko", "절차 2", 20, 2)]}

    text = build_section_score_text(
        node, "en", lambda _: (), lambda _: [Line("ko", 10, "저울을 준비한다."), Line("ko", 20, "무게를 잰다.")], merged_titles=titles,
    )

    assert "저울을 준비한다 절차 2 무게를 잰다" in text and "procedure 2" not in text


# --- API: 합성 SOP(6.1 · 6.1.1 · 6.2 · 6 · 7 제목뿐) ---


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.fixture(autouse=True)
def fresh_cache() -> Iterator[None]:
    recommend.clear_index_cache()
    yield
    recommend.clear_index_cache()


class Desk:
    """합성 묶음 하나 — As-is 하나와 To-be SOP 하나(출력 언어 en — 영문 세트가 보이는 줄)."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang="en")["id"]
        for data, name, side in (
            (CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis"), (build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe"),
        ):
            response = client.post(
                f"/api/bundles/{self.bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER,
            )
            assert response.status_code == 201, response.text
            if side == "tobe":
                self.sop = response.json()["document"]["id"]
        asis = client.get(f"/api/bundles/{self.bundle_id}/asis", headers=OWNER).json()["documents"][0]
        self.groups = {group["key"]: group["id"] for group in asis["groups"]}

    def tree(self) -> dict:
        documents = self.client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=OWNER).json()["documents"]
        return next(document for document in documents if document["id"] == self.sop)

    def node_id(self, path: str) -> int:
        return next(node["id"] for node in self.tree()["nodes"] if node["path"] == path)

    def lines(self, node_id: int) -> list[dict]:
        response = self.client.get(f"/api/tobe-nodes/{node_id}/lines", headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["lines"]

    def _post(self, url: str, **body: object) -> dict:
        last = self.tree()["last_edit"]
        payload = {
            "revision": get_bundle(self.client, self.bundle_id)["revision"], "document_id": self.sop,
            "base_edit_id": last["id"] if last is not None else None, **body,
        }
        response = self.client.post(f"/api/bundles/{self.bundle_id}/tobe/{url}", json=payload, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()

    def demote(self, path: str) -> None:
        assert self._post("edits", op="demote", node_id=self.node_id(path), confirm=True)["applied"] is True

    def undo(self) -> None:
        assert self._post("undo", confirm=True)["applied"] is True

    def save(self, key: str, node_id: int) -> None:
        body = {
            "revision": get_bundle(self.client, self.bundle_id)["revision"],
            "ops": [{"op": "set", "sources": [{"kind": "group", "id": self.groups[key]}], "targets": [{"kind": "node", "node_id": node_id}]}],
        }
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=OWNER)
        assert response.status_code == 200, response.text


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _shown(lines: list[dict]) -> list[str]:
    return [f"[{line['kind']}] {line['text']}" if line["kind"] == "merged_title" else line["text"] for line in lines if not line["hidden"] and line["text"]]


def test_the_section_lines_carry_the_merged_title_before_its_lines_and_undo_takes_it_away(desk: Desk) -> None:
    first, second = desk.node_id("6.1"), desk.node_id("6.2")
    before = desk.lines(first)

    desk.demote("6.2")

    lines = desk.lines(first)
    assert _shown(lines) == ["Prepare the balance before weighing.", "[merged_title] Procedure 2", "Weigh the sample and record the value."]
    titles = [line for line in lines if line["kind"] == "merged_title"]
    assert [(line["lang"], line["text"], line["hidden"]) for line in titles] == [("en", "Procedure 2", False), ("ko", "절차 2", True)]
    assert all(
        line["id"] is None and line["merged_from"] == second and line["node_id"] == first and line["edge"] is None
        and line["can_promote"] is False and line["place"] is None and line["icon_tokens"] == []
        for line in titles
    )
    assert all(line["merged_from"] is None for line in lines if line["kind"] != "merged_title")

    desk.undo()

    assert desk.lines(first) == before


def test_a_chain_and_a_title_only_section_land_in_the_live_section(desk: Desk) -> None:
    six = desk.node_id("6")
    desk.demote("6.2")  # 6.2 → 6.1
    desk.demote("6.1")  # 6.1 → 6(첫 자식, 윗섹션) — 6.2의 제목도 사슬을 따라 6으로
    desk.demote("7")  # 제목뿐인 7 → 6, 뒤에 그 언어 줄을 가진 마디가 6 밖이라 끝

    assert _shown(desk.lines(six)) == [
        "Flow chart", "The flow chart shows the whole procedure.", "[merged_title] Procedure 1",
        "Prepare the balance before weighing.", "[merged_title] Procedure 2", "Weigh the sample and record the value.",
        "[merged_title] Document Relationships",
    ]


def _mapping_rows(bundle_id: int) -> list[Mapping]:
    async def _load(session: AsyncSession) -> list[Mapping]:
        return list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id)))

    return run_in_session(_load)


def test_unchanged_compares_the_merged_title_as_a_tobe_line(desk: Desk) -> None:
    first = desk.node_id("6.1")
    desk.save("7.4.1", first)
    asis = [make_compare_line(1, "en", "Procedure 2")]

    def judge() -> tuple[str, list[str]]:
        rows = _mapping_rows(desk.bundle_id)

        async def _load(session: AsyncSession) -> tuple[str, list[str]]:
            inputs = await load_compare_inputs(session, desk.bundle_id, "en", rows, rows)
            tobe = inputs.list_tobe_lines(first)
            return judge_unchanged(asis, tobe).state, [line.text for line in tobe if line.id is None]

        return run_in_session(_load)

    state, _ = judge()
    assert state != "same"

    desk.demote("6.2")

    state, titles = judge()
    assert state == "same" and "Procedure 2" in titles


def test_the_recommend_score_text_carries_the_merged_title(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    first = desk.node_id("6.1")
    texts: dict[int, str] = {}
    real = recommend.build_section_score_text

    def spy(node: object, *args: object, **kwargs: object) -> str:
        text = real(node, *args, **kwargs)  # type: ignore[arg-type]
        texts[node.id] = text  # type: ignore[attr-defined]
        return text

    monkeypatch.setattr(recommend, "build_section_score_text", spy)
    desk.demote("6.2")

    assert desk.client.post(
        f"/api/bundles/{desk.bundle_id}/recommendations", json={"group_ids": [desk.groups["7.4.1"]]}, headers=OWNER,
    ).status_code == 200
    assert normalize_score_text("Procedure 2") in texts[first]


def test_batch_section_text_and_example_head_carry_the_merged_title(desk: Desk) -> None:
    first = desk.node_id("6.1")
    desk.demote("6.2")

    async def _load(session: AsyncSession) -> tuple[list[str], str]:
        sections, _ = await exact_match._load_section_texts(session, desk.bundle_id, {})
        briefs = await load_node_briefs(session, [first], "en", 300)
        return [section.text for section in sections if section.node_id == first and section.lang == "en"], briefs[first].head

    batch, head = run_in_session(_load)

    assert make_compare_line(None, "en", "Procedure 2").key in batch[0]
    assert head == "Prepare the balance before weighing. Procedure 2 Weigh the sample and record the value."


def test_a_title_follows_its_line_into_a_new_section_and_undo_brings_it_back(desk: Desk) -> None:
    # 첫 아랫섹션 6.1.1을 윗섹션 6.1에 합친 뒤, 6.1.1의 첫 줄(옮긴 첫 줄)부터 새 섹션을 연다 — 제목은 그 줄을 따라 새 섹션으로
    first = desk.node_id("6.1")
    desk.demote("6.1.1")
    merged = desk.lines(first)
    assert _shown(merged) == ["Prepare the balance before weighing.", "[merged_title] Leveling", "Center the level bubble."]
    pivots = [line for line in merged if line["text"] in ("Center the level bubble.", "수평 기포를 가운데에 맞춘다.")]

    desk._post("edits", op="promote", line_ids=[line["id"] for line in pivots], label="6.9")

    new = next(node["id"] for node in desk.tree()["nodes"] if node["label"] == "6.9")
    assert _shown(desk.lines(first)) == ["Prepare the balance before weighing."]
    assert _shown(desk.lines(new)) == ["[merged_title] Leveling"]  # 머리 줄은 새 섹션의 제목(T2)이라 줄로 나오지 않는다

    desk.undo()

    assert desk.lines(first) == merged

    desk.undo()

    assert not [line for line in desk.lines(first) if line["kind"] == "merged_title"]


def _drop_english_lines(document_id: int) -> None:
    """한국어 세트뿐인 To-be 문서로 — 합성 SOP의 영문 줄을 지운다(시험 준비)."""

    async def _drop(session: AsyncSession) -> None:
        node_ids = select(TobeNode.id).where(TobeNode.document_id == document_id)
        await session.execute(delete(TobeLine).where(TobeLine.lang == "en", TobeLine.node_id.in_(node_ids)))
        await session.commit()

    run_in_session(_drop)


def test_an_english_merged_title_keeps_korean_only_lines_shown(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    _drop_english_lines(desk.sop)
    first = desk.node_id("6.1")
    texts: dict[int, str] = {}
    real = recommend.build_section_score_text

    def spy(node: object, *args: object, **kwargs: object) -> str:
        text = real(node, *args, **kwargs)  # type: ignore[arg-type]
        texts[node.id] = text  # type: ignore[attr-defined]
        return text

    monkeypatch.setattr(recommend, "build_section_score_text", spy)

    desk.demote("6.2")  # 6.2의 en 제목 "Procedure 2"는 en 줄이 없어 6.1 끝에 든다 — 그래도 ko 줄이 보이는 언어다

    lines = desk.lines(first)
    assert _shown(lines) == ["무게를 재기 전에 저울을 준비한다.", "[merged_title] 절차 2", "시료의 무게를 재고 값을 기록한다."]
    assert [line["hidden"] for line in lines if line["kind"] == "merged_title" and line["lang"] == "en"] == [True]
    assert desk.client.post(
        f"/api/bundles/{desk.bundle_id}/recommendations", json={"group_ids": [desk.groups["7.4.1"]]}, headers=OWNER,
    ).status_code == 200
    assert normalize_score_text("무게를 재기 전에 저울을 준비한다.") in texts[first]
