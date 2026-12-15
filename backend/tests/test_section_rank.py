"""문단 추천 순위의 순수 함수 — 점수 글(N8-R1), n-gram과 IDF(N8-T1), rank_sections의 거름 · 앞 문단 가산 · 같은 점수 차례 · 점수 0
빼기(N8-T2), find_prev_target의 내용 없는 문단 · 삭제 · 1:다(N8-T3)."""

import math
from dataclasses import dataclass

import pytest

from app.sop.mapping_rules import index_rows
from app.sop.section_rank import (
    BASIS_PREV,
    BASIS_TEXT,
    COMMON_GRAM_MIN_SECTIONS,
    ASIS_TEXT_MAX_CHARS,
    TOBE_TEXT_MAX_CHARS,
    AI_CANDIDATE_MAX,
    PrevParagraph,
    SectionEntry,
    REASON_MIN_SCORE,
    REASON_NEIGHBOR_RATIO,
    build_line_score_texts,
    build_paragraph_score_text,
    build_section_index,
    can_send_reason_lines,
    build_section_tree,
    order_small_first,
    compute_idf,
    count_grams,
    find_prev_target,
    normalize_score_text,
    pick_reason_lines,
    rank_sections,
    score_sections,
)

# --- 점수 글 ---


@dataclass(frozen=True)
class Line:
    text: str
    kind: str = "sentence"
    hidden: bool = False
    number_hidden_len: int = 0


def test_paragraph_text_doubles_the_head_line_and_strips_numbers() -> None:
    lines = [
        Line("7.1 Preparation", kind="heading", number_hidden_len=3),
        Line("7.1 준비", kind="heading", hidden=True, number_hidden_len=3),
        Line("Switch off Instrument X."),
        Line("", kind="figure"),
        Line("Figure 1 Unit", kind="caption"),
        Line("", kind="table"),
    ]

    assert build_paragraph_score_text(lines, object_paragraph=False) == "preparation preparation switch off instrument x"
    # 숨은 줄(다른 언어 · 사람이 숨긴 줄)은 글에 들지 않는다 — 대표 줄은 보이는 첫 내용 줄
    assert build_paragraph_score_text(lines[1:2], object_paragraph=False) == ""
    assert build_paragraph_score_text([Line("", kind="figure")], object_paragraph=False) == ""


def test_paragraph_text_is_cut() -> None:
    lines = [Line("Title"), *(Line(f"Body line {index} " + "x" * 50) for index in range(100))]

    assert len(build_paragraph_score_text(lines, object_paragraph=False)) == ASIS_TEXT_MAX_CHARS
    assert len(build_paragraph_score_text(lines, max_chars=TOBE_TEXT_MAX_CHARS, object_paragraph=False)) == TOBE_TEXT_MAX_CHARS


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
    return build_section_index([SectionEntry(paragraph_id, document_id, text) for paragraph_id, document_id, text in entries])


def test_rank_orders_by_score_and_drops_zero() -> None:
    index = _index((1, 10, "zero the balance"), (2, 10, "weigh the sample"), (3, 10, "qqqq xxxx"))

    ranked = rank_sections("zero the balance", index, None, None)

    assert [paragraph_id for paragraph_id, _ in ranked] == [1, 2]  # 3은 글이 겹치지 않는다
    assert ranked[0] == (1, (BASIS_TEXT,))


def test_rank_breaks_ties_by_document_then_paragraph_order() -> None:
    index = _index((5, 20, "rinse the vessel"), (4, 30, "rinse the vessel"), (6, 20, "rinse the vessel"))

    assert [paragraph_id for paragraph_id, _ in rank_sections("rinse the vessel", index, None, None)] == [5, 4, 6]


def test_rank_keeps_allowed_documents_only() -> None:
    index = _index((1, 10, "zero the balance"), (2, 20, "zero the balance now"))

    assert [paragraph_id for paragraph_id, _ in rank_sections("zero the balance", index, {20}, None)] == [2]
    assert rank_sections("zero the balance", index, set(), None) == []


def test_rank_adds_the_previous_target() -> None:
    index = _index((1, 10, "record the value"), (2, 10, "record the values"))
    query = "record the value"

    plain = rank_sections(query, index, None, None)
    with_prev = rank_sections(query, index, None, 2)

    assert [paragraph_id for paragraph_id, _ in plain] == [1, 2]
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
    index = _index(*((paragraph_id, 10, f"clean the valve {paragraph_id}") for paragraph_id in range(1, 11)))

    assert len(rank_sections("clean the valve", index, None, None)) == 3
    assert len(rank_sections("clean the valve", index, None, None, limit=8)) == 8


# --- N8-T3 find_prev_target ---


@dataclass(frozen=True)
class Row:
    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_paragraph_id: int | None = None
    position: int = 0
    target_line_id: int | None = None


DOC = 1
PARAGRAPHS = [PrevParagraph(10, DOC, 2), PrevParagraph(11, DOC, 0), PrevParagraph(12, DOC, 3), PrevParagraph(13, DOC, 1)]


@pytest.mark.parametrize(
    ("rows", "paragraph_id", "expected"),
    [
        ([], 13, None),
        ([Row(1, "paragraph", 10, "paragraph", 501)], 10, None),  # 첫 문단 — 앞이 없다
        ([Row(1, "paragraph", 10, "paragraph", 501)], 12, 501),  # 11은 내용 줄이 없어 건너뛴다
        ([Row(1, "paragraph", 10, "paragraph", 501), Row(2, "paragraph", 11, "paragraph", 502)], 12, 501),  # 내용 없는 문단의 행은 보지 않는다
        ([Row(1, "paragraph", 10, "paragraph", 501)], 13, 501),  # 12는 미배정 — 더 앞의 확정을 쓴다
        ([Row(1, "paragraph", 10, "paragraph", 501), Row(2, "paragraph", 12, "deleted")], 13, None),  # 가장 가까운 확정이 Deleted
        ([Row(1, "paragraph", 12, "paragraph", 501), Row(2, "paragraph", 12, "paragraph", 502, position=1)], 13, 502),  # 1:다 — 마지막
        ([Row(1, "paragraph", 12, "paragraph", 502, position=1), Row(2, "paragraph", 12, "paragraph", 501)], 13, 502),
        ([Row(1, "document", DOC, "paragraph", 509)], 13, 509),  # 문서째 보낸 것을 물려받는다
        ([Row(1, "line", 777, "paragraph", 501)], 13, None),  # 줄 자신의 행만 — 문단 머리는 미배정
    ],
)
def test_find_prev_target(rows: list[Row], paragraph_id: int, expected: int | None) -> None:
    assert find_prev_target(paragraph_id, PARAGRAPHS, index_rows(rows)) == expected


def test_find_prev_target_reads_a_line_target_as_its_paragraph() -> None:
    # 줄 단위 매핑(설계 §5.6) — 앞 문단이 To-be 줄로 갔으면 그 줄의 지금 문단이 앞 대상이다
    rows = [Row(1, "paragraph", 12, "line", target_line_id=8001)]

    assert find_prev_target(13, PARAGRAPHS, index_rows(rows), {8001: 502}) == 502
    assert find_prev_target(13, PARAGRAPHS, index_rows(rows), {}) is None  # 줄이 없으면(지워짐) 앞 대상도 없다


def test_find_prev_target_of_an_unknown_paragraph() -> None:
    assert find_prev_target(99, PARAGRAPHS, {}) is None


# --- 작은 단위 먼저 (사용자 결정 2026-12-15) ---


def test_the_tree_follows_levels_within_each_document() -> None:
    rows = [(1, 10, 1), (2, 10, 2), (3, 10, 3), (4, 10, 3), (5, 10, 2), (6, 20, 2), (7, 20, 3)]

    tree = build_section_tree(rows, indexed={2, 3, 4, 5, 7})

    assert tree.ancestors_of[3] == (1, 2) and tree.ancestors_of[5] == (1,) and tree.ancestors_of[6] == ()  # 문서가 바뀌면 새로
    assert tree.children_of[2] == (3, 4) and tree.children_of[1] == (2, 5) and tree.children_of[6] == (7,)
    assert tree.level_of[4] == 3


def test_close_children_come_before_their_heading_and_far_ones_stay() -> None:
    ancestors = {2: (1,), 3: (1,), 9: ()}

    assert order_small_first([1, 2, 3, 9], {1, 2, 3, 9}, ancestors) == [2, 3, 1, 9]
    assert order_small_first([1, 9, 2], {1, 9}, ancestors) == [1, 9, 2]  # 먼 자손은 제목을 앞지르지 않는다
    assert order_small_first([1, 9, 2], {1, 2}, ancestors) == [2, 9, 1]  # 가까운 후보끼리 제 자리 안에서만 바뀐다
    assert order_small_first([9, 1], {9, 1}, ancestors) == [9, 1]  # 남남끼리는 그대로


def test_a_stranger_does_not_take_the_place_a_heading_gives_up() -> None:
    # 1위 제목(70)의 자리는 그 자손(71)이 받는다 — 사이의 남남(13)이 1위로 올라서지 않는다(2026-12-15 재점검에서 찾은 것)
    assert order_small_first([70, 13, 71], {70, 13, 71}, {71: (69, 70), 70: (69,), 13: ()}) == [71, 70, 13]
    assert order_small_first([110, 133, 111], {110, 133, 111}, {111: (110,), 110: (), 133: (132,)}) == [111, 110, 133]
    # 겹친 덩이: 손주까지 제목 자리에서 깊은 것부터, 남남은 덩이 뒤 제 차례
    assert order_small_first([1, 9, 2, 3], {1, 9, 2, 3}, {2: (1,), 3: (1, 2), 9: ()}) == [3, 2, 1, 9]


def test_rank_sections_puts_the_child_with_the_text_before_the_step_heading() -> None:
    heading = "check the balance level check the balance level"
    child = "turn the leveling feet until the bubble is centered"
    entries = [SectionEntry(1, 1, heading), SectionEntry(2, 1, child), SectionEntry(3, 1, "write the value on the sheet")]
    tree = build_section_tree([(1, 1, 2), (2, 1, 3), (3, 1, 2)], indexed={1, 2, 3})
    query = f"{heading} {child}"

    plain = rank_sections(query, build_section_index(entries), None, None)
    small_first = rank_sections(query, build_section_index(entries, tree), None, None)

    assert [paragraph_id for paragraph_id, _ in plain][:2] == [1, 2]  # 나무가 없으면 점수 차례 — 제목이 1위
    assert [paragraph_id for paragraph_id, _ in small_first][:2] == [2, 1]


def test_a_child_far_below_the_heading_score_stays_behind() -> None:
    heading = "check the balance level check the balance level"
    entries = [SectionEntry(1, 1, heading), SectionEntry(2, 1, "close the draft shield doors")]
    index = build_section_index(entries, build_section_tree([(1, 1, 2), (2, 1, 3)], indexed={1, 2}))
    query = f"{heading} the doors"
    scores = score_sections(query, index)
    assert scores[1] < 0.6 * scores[0]  # 전제: 자식은 띠 밖

    assert [paragraph_id for paragraph_id, _ in rank_sections(query, index, None, None)] == [1, 2]


def test_ai_candidates_add_the_children_of_heading_candidates_up_to_the_cap() -> None:
    from app.sop.recommend import _list_ai_candidates

    tree = build_section_tree([(1, 10, 1), (2, 10, 2), (3, 10, 2), (4, 10, 1)], indexed={1, 2, 3, 4})
    assert _list_ai_candidates([4, 1], tree) == [4, 1, 2, 3]

    rows = [(100, 10, 1), *((child, 10, 2) for child in range(101, 121))]
    many = build_section_tree(rows, indexed={paragraph_id for paragraph_id, _, _ in rows})
    picked = _list_ai_candidates([100, 1, 2, 3], many)
    assert picked[:4] == [100, 1, 2, 3] and len(picked) == AI_CANDIDATE_MAX



# --- 근거 줄 (사용자 결정 2026-12-15 줄 추천 Q1 · Q5) ---


@dataclass(frozen=True)
class IdLine:
    id: int
    text: str
    kind: str = "sentence"
    hidden: bool = False
    number_hidden_len: int = 0


REASON_INDEX = build_section_index([
    SectionEntry(1, 1, normalize_score_text("decontamination wipe the case with ethanol let it dry remove the scrapped unit from the list")),
    SectionEntry(2, 1, normalize_score_text("scrapping keep the scrap request for three years")),
])


def _lines(*texts: str) -> list[tuple[int, str]]:
    """대표 줄(제목) 하나 뒤에 본문 줄들 — 본문 줄 id는 11부터."""
    return [(10 + at, normalize_score_text(text)) for at, text in enumerate(("Decontamination", *texts))]


def test_the_reason_is_the_body_line_sharing_the_most_text() -> None:
    lines = _lines("Wipe the case with ethanol.", "Let it dry for 30 minutes.", "Remove the scrapped unit number from the equipment list.")

    assert pick_reason_lines(normalize_score_text("Remove the scrapped unit number from the equipment list."), lines, REASON_INDEX) == (13,)


def test_close_neighbours_join_the_reason_but_far_lines_do_not() -> None:
    lines = _lines("Wipe the case with ethanol.", "Remove the scrapped unit number.", "Remove the scrapped unit label.", "Let it dry.", "Remove the scrapped unit plate.")
    query = normalize_score_text("Remove the scrapped unit number. Remove the scrapped unit label.")

    found = pick_reason_lines(query, lines, REASON_INDEX)

    assert found == (12, 13)  # 붙은 이웃만 — 15도 비슷하지만 14가 끊는다
    assert REASON_NEIGHBOR_RATIO == 0.5 and REASON_MIN_SCORE == 0.4


def test_no_reason_when_the_head_line_matches_best() -> None:
    # 글자 행 · 단계는 대표 줄이 곧 내용이다 — 카드가 제목으로 이미 보이니 근거 줄을 따로 내지 않는다
    lines = [(1, normalize_score_text("Write the value on the sheet.")), (2, normalize_score_text("Wipe the case."))]

    assert pick_reason_lines(normalize_score_text("Write the value on the sheet."), lines, REASON_INDEX) == ()


def test_a_weak_overlap_is_no_reason() -> None:
    # "the unit"만 겹친 줄은 근거가 아니다 — 화면은 첫 줄을 그대로 보인다
    lines = _lines("Wipe the case with ethanol.", "Remove the scrapped unit number from the equipment list.")

    assert pick_reason_lines(normalize_score_text("Calibrate the unit weekly."), lines, REASON_INDEX) == ()


@pytest.mark.parametrize(
    ("body_lines", "reason_lines", "expected"),
    [
        (4, 1, True), (4, 2, True), (8, 4, True),  # 본문 4줄 이상 · 근거 줄이 반 이하
        (4, 3, False), (8, 5, False),  # 본문 대부분이 맞았다 — 문단째 보낸다
        (3, 1, False), (1, 1, False),  # 짧은 문단
        (8, 0, False),  # 근거 줄이 없다
    ],
)
def test_lines_are_offered_only_in_a_long_section(body_lines: int, reason_lines: int, expected: bool) -> None:
    # 사용자 결정 2026-12-15 줄 추천 Q3 B — 짧은 문단까지 줄을 권하면 Excel 행 · Step No.가 잘게 갈라진다
    assert can_send_reason_lines(body_lines, reason_lines) is expected


def test_no_reason_without_shared_text_or_body() -> None:
    assert pick_reason_lines(normalize_score_text("zzzz qqqq"), _lines("Wipe the case."), REASON_INDEX) == ()
    assert pick_reason_lines("", _lines("Wipe the case."), REASON_INDEX) == ()
    assert pick_reason_lines(normalize_score_text("Wipe the case."), [], REASON_INDEX) == ()


def test_line_score_texts_drop_the_head_hidden_lines_and_numbers() -> None:
    lines = [IdLine(1, "6.1 Decontamination", kind="heading", number_hidden_len=3), IdLine(2, "1) Wipe the case.", number_hidden_len=2),
             IdLine(3, "Hidden line.", hidden=True), IdLine(4, "Let it dry.")]

    assert build_line_score_texts(lines, object_paragraph=False, skip_head=True) == [(2, normalize_score_text("Wipe the case.")), (4, normalize_score_text("Let it dry."))]
    assert build_line_score_texts(lines, object_paragraph=False, skip_head=False)[0] == (1, normalize_score_text("Decontamination"))
