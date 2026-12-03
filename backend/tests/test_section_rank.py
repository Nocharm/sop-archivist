"""섹션 추천 순위의 순수 함수 — 점수 글(N8-R1), n-gram과 IDF(N8-T1), rank_sections의 거름 · 앞 묶음 가산 · 같은 점수 차례 · 점수 0
빼기(N8-T2), find_prev_target의 내용 없는 묶음 · 삭제 · 1:다(N8-T3)."""

import math
from dataclasses import dataclass, field

import pytest

from app.sop.mapping_rules import index_rows
from app.sop.section_rank import (
    BASIS_PREV,
    BASIS_TEXT,
    COMMON_GRAM_MIN_SECTIONS,
    GROUP_TEXT_MAX_CHARS,
    SECTION_TEXT_MAX_CHARS,
    PrevGroup,
    SectionEntry,
    build_group_score_text,
    build_section_index,
    build_section_score_text,
    compute_idf,
    count_grams,
    find_prev_target,
    normalize_score_text,
    rank_sections,
    score_sections,
)

# --- 점수 글 ---


@dataclass(frozen=True)
class Line:
    text: str
    kind: str = "sentence"
    lang: str = "en"
    is_noise: bool = False
    number_hidden_len: int = 0


def test_group_text_doubles_the_title_and_strips_numbers() -> None:
    lines = [
        Line("7.1 Preparation", kind="heading", number_hidden_len=3),
        Line("7.1 준비", kind="heading", lang="ko", number_hidden_len=3),
        Line("Switch off Instrument X."),
        Line("", kind="figure"),
        Line("Figure 1 Unit", kind="caption"),
        Line("Table of contents", is_noise=True),
    ]

    assert build_group_score_text(lines, "en") == "preparation preparation switch off instrument x"
    # 그 언어 줄이 없으면 다른 언어 줄(pick_visible_lines)
    assert build_group_score_text(lines[1:2], "en") == "준비 준비"
    assert build_group_score_text([Line("", kind="figure")], "en") == ""


def test_group_text_is_cut() -> None:
    lines = [Line("Title"), *(Line(f"Body line {index} " + "x" * 50) for index in range(100))]

    assert len(build_group_score_text(lines, "en")) == GROUP_TEXT_MAX_CHARS


@dataclass
class Node:
    title_ko: str
    title_en: str
    is_section: bool = True
    children: list["Node"] = field(default_factory=list)
    lines: list["SectionLine"] = field(default_factory=list)


@dataclass(frozen=True)
class SectionLine:
    lang: str
    order_index: int
    text: str


def _section_text(node: Node, lang: str) -> str:
    return build_section_score_text(node, lang, lambda item: item.children, lambda item: item.lines)


def test_section_text_doubles_the_title_and_takes_the_lines_below() -> None:
    line_node = Node("", "", is_section=False, lines=[SectionLine("en", 3, "Press the zero key."), SectionLine("ko", 2, "영점 단추를 누른다.")])
    other = Node("다른 섹션", "Other section", lines=[SectionLine("en", 9, "Not this one.")])
    section = Node("영점 맞추기", "Zero the balance", children=[line_node, other], lines=[SectionLine("en", 1, "Wait until it is stable.")])

    assert _section_text(section, "en") == "zero the balance zero the balance wait until it is stable press the zero key"
    assert _section_text(section, "ko") == "영점 맞추기 영점 맞추기 영점 단추를 누른다"


def test_section_text_falls_back_to_the_other_language() -> None:
    section = Node("", "Cleanup", lines=[SectionLine("en", 1, "Use dry wipes only.")])

    assert _section_text(section, "ko") == "cleanup cleanup use dry wipes only"
    long = Node("", "T", lines=[SectionLine("en", index, "y" * 100) for index in range(50)])
    assert len(_section_text(long, "en")) == SECTION_TEXT_MAX_CHARS


# --- N8-T1 n-gram · IDF ---


def test_normalize_folds_case_and_blanks() -> None:
    assert normalize_score_text("  • Zero   the “Balance”. ") == 'zero the "balance"'


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("", {}),
        ("ab", {"ab": 1}),
        ("abc", {"abc": 1}),
        ("a bab", {"a b": 1, " ba": 1, "bab": 1}),
        ("aaaa", {"aaa": 2}),
    ],
)
def test_count_grams(text: str, expected: dict[str, int]) -> None:
    assert dict(count_grams(text)) == expected


def test_idf_and_weights_by_hand() -> None:
    # 섹션 둘: "abcd"(abc · bcd), "abce"(abc · bce) — abc는 둘 다(df 2), 나머지는 하나(df 1)
    index = build_section_index([SectionEntry(11, 1, "abcd"), SectionEntry(12, 1, "abce")])
    rare = math.log(3 / 2) + 1

    assert compute_idf(2, 2) == pytest.approx(1.0)
    assert float(index.idf[index.vocab["abc"]]) == pytest.approx(1.0)
    assert float(index.idf[index.vocab["bcd"]]) == pytest.approx(rare)
    norm = math.sqrt(1 + rare * rare)
    start, end = index.indptr[index.vocab["bcd"]], index.indptr[index.vocab["bcd"] + 1]
    assert list(index.posting_positions[start:end]) == [0]
    assert float(index.posting_weights[start]) == pytest.approx(rare / norm)

    scores = score_sections("abcd", index)
    # 같은 글은 1, 다른 섹션과는 abc 하나만 겹친다: (1 · 1) / (|q| · |B|)
    assert scores[0] == pytest.approx(1.0)
    assert scores[1] == pytest.approx(1 / (norm * norm))


def test_common_grams_leave_the_index_only_in_a_large_bundle() -> None:
    small = build_section_index([SectionEntry(index, 1, f"common {index:03d}") for index in range(10)])
    large = build_section_index([SectionEntry(index, 1, f"common {index:03d}") for index in range(COMMON_GRAM_MIN_SECTIONS)])

    def postings(index, gram: str) -> int:  # noqa: ANN001 — 시험 안 짧은 도우미
        gram_id = index.vocab[gram]
        return int(index.indptr[gram_id + 1] - index.indptr[gram_id])

    assert postings(small, "com") == 10
    assert postings(large, "com") == 0  # 모든 섹션에 든 조각 — 0.3N을 넘는다
    assert postings(large, "049") == 1


# --- N8-T2 rank_sections ---


def _index(*entries: tuple[int, int, str]) -> object:
    return build_section_index([SectionEntry(node_id, document_id, text) for node_id, document_id, text in entries])


def test_rank_orders_by_score_and_drops_zero() -> None:
    index = _index((1, 10, "zero the balance"), (2, 10, "weigh the sample"), (3, 10, "qqqq xxxx"))

    ranked = rank_sections("zero the balance", index, None, None)

    assert [node_id for node_id, _ in ranked] == [1, 2]  # 3은 글이 겹치지 않는다
    assert ranked[0] == (1, (BASIS_TEXT,))


def test_rank_breaks_ties_by_document_then_node_order() -> None:
    index = _index((5, 20, "rinse the vessel"), (4, 30, "rinse the vessel"), (6, 20, "rinse the vessel"))

    assert [node_id for node_id, _ in rank_sections("rinse the vessel", index, None, None)] == [5, 4, 6]


def test_rank_keeps_allowed_documents_only() -> None:
    index = _index((1, 10, "zero the balance"), (2, 20, "zero the balance now"))

    assert [node_id for node_id, _ in rank_sections("zero the balance", index, {20}, None)] == [2]
    assert rank_sections("zero the balance", index, set(), None) == []


def test_rank_adds_the_previous_target() -> None:
    index = _index((1, 10, "record the value"), (2, 10, "record the values"))
    query = "record the value"

    plain = rank_sections(query, index, None, None)
    with_prev = rank_sections(query, index, None, 2)

    assert [node_id for node_id, _ in plain] == [1, 2]
    assert with_prev[0] == (2, (BASIS_TEXT, BASIS_PREV))
    assert with_prev[1] == (1, (BASIS_TEXT,))
    # 거름 밖이거나 색인에 없는 앞 대상은 가산하지 않는다
    assert rank_sections(query, index, {10}, 99) == plain
    other = _index((1, 10, "record the value"), (2, 20, "record the values"))
    assert rank_sections(query, other, {10}, 2) == [(1, (BASIS_TEXT,))]


def test_rank_without_overlap_adds_nothing_for_the_previous_target() -> None:
    index = _index((1, 10, "zero the balance"))

    assert rank_sections("qqqq", index, None, 1) == []


def test_rank_limit() -> None:
    index = _index(*((node_id, 10, f"clean the valve {node_id}") for node_id in range(1, 11)))

    assert len(rank_sections("clean the valve", index, None, None)) == 3
    assert len(rank_sections("clean the valve", index, None, None, limit=8)) == 8


# --- N8-T3 find_prev_target ---


@dataclass(frozen=True)
class Row:
    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_node_id: int | None = None
    position: int = 0


DOC = 1
GROUPS = [PrevGroup(10, DOC, 2), PrevGroup(11, DOC, 0), PrevGroup(12, DOC, 3), PrevGroup(13, DOC, 1)]


@pytest.mark.parametrize(
    ("rows", "group_id", "expected"),
    [
        ([], 13, None),
        ([Row(1, "group", 10, "node", 501)], 10, None),  # 첫 묶음 — 앞이 없다
        ([Row(1, "group", 10, "node", 501)], 12, 501),  # 11은 내용 줄이 없어 건너뛴다
        ([Row(1, "group", 10, "node", 501), Row(2, "group", 11, "node", 502)], 12, 501),  # 내용 없는 묶음의 행은 보지 않는다
        ([Row(1, "group", 10, "node", 501)], 13, 501),  # 12는 미배정 — 더 앞의 확정을 쓴다
        ([Row(1, "group", 10, "node", 501), Row(2, "group", 12, "deleted")], 13, None),  # 가장 가까운 확정이 Deleted
        ([Row(1, "group", 12, "na")], 13, None),
        ([Row(1, "group", 12, "node", 501), Row(2, "group", 12, "node", 502, position=1)], 13, 502),  # 1:다 — 마지막
        ([Row(1, "group", 12, "node", 502, position=1), Row(2, "group", 12, "node", 501)], 13, 502),
        ([Row(1, "document", DOC, "node", 509)], 13, 509),  # 문서째 보낸 것을 물려받는다
        ([Row(1, "line", 777, "node", 501)], 13, None),  # 줄 자신의 행만 — 묶음 머리는 미배정
    ],
)
def test_find_prev_target(rows: list[Row], group_id: int, expected: int | None) -> None:
    assert find_prev_target(group_id, GROUPS, index_rows(rows)) == expected


def test_find_prev_target_of_an_unknown_group() -> None:
    assert find_prev_target(99, GROUPS, {}) is None
