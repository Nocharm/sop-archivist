"""문단 번호 — 추출 신호에서 읽은 번호 범위와 번호 칸 계산(numbering, 순수 함수)."""

from dataclasses import dataclass
from types import SimpleNamespace

import pytest

from app.sop.extract import docx_reader
from app.sop.numbering import (
    NUMBER_AUTO,
    NUMBER_TYPED,
    NumberRange,
    get_content_start,
    get_number_note,
    is_number_fixed,
    is_read_from_text,
    is_source_text,
    plan_follow,
    read_number_range,
)
from app.sop.segment import NUMBER_CELL, NUMBERS_SIGNAL, BlockView, TableView, build_unit_drafts


# P-NUM1 꼴 — 셋째 줄의 "1.2"는 1.1.1을 잘못 읽은 번호이고 그 뒤 번호가 하나씩 밀렸다
TOP, CHECK, MISREAD, CHANGE = "1 합성 절차", "1.1 합성 필터 점검", "1.2 합성 필터 확인", "1.3 합성 필터 교체"
STEP, TYPED, UNREAD, PLAIN = "1.3.1 합성 필터를 교체한다.", "2.1 합성 타자 번호 줄이다.", "합성 못 읽은 줄이다.", "합성 보통 문장이다."


# --- 순수 계산 ---


def test_signal_names_match_the_extractor() -> None:
    assert (NUMBERS_SIGNAL, NUMBER_CELL) == (docx_reader.SIGNAL_NUMBERS, docx_reader.NUMBER_CELL)
    assert (NUMBER_AUTO, NUMBER_TYPED) == (docx_reader.NUMBER_AUTO, docx_reader.NUMBER_TYPED)


@pytest.mark.parametrize(
    ("numbers", "index", "new", "expected"),
    [
        # 수준이 바뀐 줄은 새 부모로 가고 옛 목록은 당긴다 — 다시 센 줄 아래의 줄은 앞머리만 따라간다
        (["6.1", "6.2", "6.3", "6.3.1", "6.4", "7"], 1, "6.1.1", {2: "6.2", 3: "6.2.1", 4: "6.3"}),
        # 새 부모 아래의 뒤 줄도 차례로 센다
        (["6.1", "6.2", "6.1.1", "6.3"], 1, "6.1.1", {2: "6.1.2", 3: "6.2"}),
        # 같은 수준이면 그 값부터 차례로 — 끝 점은 줄마다 쓰던 그대로, 순번이 줄어든 곳에서 목록이 끝난다
        (["1.", "2.", "2.", "3.", "1."], 2, "3.", {3: "4."}),
        (["6.1", "6.2", "6.2.1", "6.3"], 1, "6.5", {2: "6.5.1", 3: "6.6"}),
        (["A", "B", "C", "A-1"], 0, "B", {1: "C", 2: "D"}),
        # 번호가 없던 줄에 써 넣으면 뒤 줄이 밀린다 — 번호 없는 줄은 건너뛴다
        ([None, "6.1", None, "6.2", "7"], 0, "6.1", {1: "6.2", 3: "6.3"}),
        # 셀 수 없는 꼴은 따라 고치지 않는다
        (["가.", "나."], 0, "다.", {}),
    ],
)
def test_plan_follow(numbers: list[str | None], index: int, new: str, expected: dict[int, str]) -> None:
    assert plan_follow(numbers, index, new) == expected


@dataclass(frozen=True)
class _Numbered:
    """get_number_note가 보는 번호 열만 든 단위."""

    number_read: str | None
    number_set: str | None
    kind: str = "sentence"
    number_source: str | None = NUMBER_AUTO
    number_len: int = 0
    from_heading: bool = False


@pytest.mark.parametrize(
    ("read", "number_set", "note"),
    [
        ("3.", None, None),  # 고치지 않았다
        ("3.", "3", None),  # 끝 점만 다르면 같은 번호다
        ("3.", "4.", "3."),
        ("3.", "", "3."),  # 번호 없음으로 바꾼 것도 다르게 고친 것이다
        ("3.", "•", "3."),  # 점 기호로 바꾼 것도
        (None, "4.", None),  # 읽은 번호가 없던 줄에 써 넣은 번호는 노트가 없다
    ],
)
def test_number_note_keeps_the_source_number_of_a_changed_number(
    read: str | None, number_set: str | None, note: str | None
) -> None:
    unit = _Numbered(number_read=read, number_set=number_set)

    assert get_number_note(unit) == note
    assert is_number_fixed(unit) is (note is not None)


def test_number_range_reads_the_leading_signal() -> None:
    texts = {1: "6.1 6.1 합성 목적", 2: "7", 3: "합성 제목", 4: "3.", 5: "가\n2.1 합성 줄"}
    signals = {
        1: {NUMBERS_SIGNAL: [[0, 7, "auto"]]}, 2: {NUMBERS_SIGNAL: [[0, 1, "cell"]]},
        4: {NUMBERS_SIGNAL: [[0, 2, "typed"]]}, 5: {NUMBERS_SIGNAL: [[2, 5, "typed"]]},
    }

    assert read_number_range([(1, 0, 13)], signals, texts) == NumberRange("6.1", "auto", 7)  # 타자로 또 친 번호까지 한 번호
    assert read_number_range([(2, 0, 1), (3, 0, 5)], signals, texts) == NumberRange("7", "cell", 1)  # 번호 칸 블록 전체
    assert read_number_range([(2, 0, 1)], signals, texts) is None  # 번호뿐인 단위는 글이다
    assert read_number_range([(4, 0, 2)], signals, texts) is None
    assert read_number_range([(5, 2, 10)], signals, texts) == NumberRange("2.1", "typed", 3)  # 칸 안 둘째 문단
    assert read_number_range([(5, 0, 1)], signals, texts) is None
    assert read_number_range([(3, 0, 5)], {}, texts) is None  # 신호가 없는 옛 추출
    assert get_content_start("6.1 6.1 합성 목적", 7) == 8 and get_content_start("7", 1) == 0


def test_number_range_takes_a_whole_first_span_and_typed_numbers_after_a_line_break() -> None:
    # 항목 6-b — "6.1."만 든 박스를 다음 줄과 합치면 그 번호, Shift+Enter 뒤 줄머리의 타자 번호도 번호(DOCX만)
    texts = {1: "6.1.", 2: "합성 다음 줄", 3: "세척 준비\n7.1 세척 노즐을 점검한다.", 4: "가\n3개월마다 본다.", 5: "합성\n7.2"}
    signals = {1: {NUMBERS_SIGNAL: [[0, 4, "typed"]]}}
    after_break = [(3, 6, len(texts[3]))]

    assert read_number_range([(1, 0, 4), (2, 0, 7)], signals, texts) == NumberRange("6.1.", "typed", 4)
    assert read_number_range([(1, 0, 4)], signals, texts) is None  # 번호뿐인 박스는 그대로 글
    assert read_number_range(after_break, signals, texts, reads_line_starts=True) == NumberRange("7.1", "typed", 3)
    assert read_number_range(after_break, signals, texts) is None  # PDF의 줄바꿈은 접힌 줄이다
    assert read_number_range([(3, 0, 5)], signals, texts, reads_line_starts=True) is None  # 문단 머리는 추출기 신호만
    assert read_number_range([(4, 2, 11)], signals, texts, reads_line_starts=True) is None  # 점 없는 숫자는 글
    assert read_number_range([(5, 3, 6)], signals, texts, reads_line_starts=True) is None  # 번호뿐


def test_number_cell_joins_the_first_line_of_its_row_in_a_layout_table() -> None:
    def cell(block_id: int, row: int, text: str, *, number: bool = False) -> BlockView:
        signals = {NUMBERS_SIGNAL: [[0, len(text), NUMBER_CELL]]} if number else None
        return BlockView(block_id, block_id, "table_cell", "body", text, None, (), 9, row, signals)

    blocks = [
        cell(1, 0, "7", number=True), cell(2, 0, ""), cell(3, 0, "합성 띠 제목"),
        cell(4, 1, "A", number=True), cell(5, 1, "합성 첫 줄이다. 합성 둘째 줄이다."),
        cell(6, 2, "B", number=True),  # 붙을 줄이 없으면 제 줄
    ]

    layout = build_unit_drafts(blocks, [TableView(9, True)], "ko_only")
    data = build_unit_drafts(blocks, [TableView(9, False)], "ko_only")

    assert [draft.spans for draft in layout] == [
        [(1, 0, 1), (3, 0, 7)], [(4, 0, 1), (5, 0, 9)], [(5, 10, 20)], [(6, 0, 1)],
    ]
    assert [(draft.pos_seq, draft.row_index) for draft in layout] == [(1, 0), (4, 1), (5, 1), (6, 2)]
    # 데이터 표의 칸은 표에 묶인 채 칸마다 제 줄이다
    assert [draft.spans for draft in data if draft.kind == "cell_sentence"] == [
        [(1, 0, 1)], [(3, 0, 7)], [(4, 0, 1)], [(5, 0, 9)], [(5, 10, 20)], [(6, 0, 1)],
    ]


# --- 첫머리 번호 저절로 · 줄바꿈 없는 박스 (항목 6) ---


def test_read_from_text_marks_only_untouched_typed_numbers_on_body_lines() -> None:
    typed = {"number_read": "2.1", "number_source": NUMBER_TYPED}

    assert is_read_from_text(_Numbered(number_set=None, **typed)) is True
    assert is_read_from_text(_Numbered(number_set="2.1", **typed)) is False  # 사람이 정한 번호
    assert is_read_from_text(_Numbered(number_set="", **typed)) is False  # 없음으로 되돌림
    assert is_read_from_text(_Numbered(number_set=None, kind="heading", **typed)) is False  # 제목 줄은 전부터 번호
    assert is_read_from_text(_Numbered(number_read="2.1", number_set=None)) is False  # 자동 번호


def test_source_text_treats_a_line_break_as_the_space_it_became() -> None:
    # 줄바꿈을 띄어쓰기로 바꾸기(0035) 전에 원문 그대로 확정한 새 문장은 다시 저장해도 그대로다
    unit = SimpleNamespace(
        text="7 세척 노즐을 점검한다.", kind="sentence", number_read="7", number_source=NUMBER_CELL, number_len=1,
        number_set=None, from_heading=False,
    )

    assert is_source_text("7\n세척 노즐을 점검한다.", unit) and is_source_text("세척 노즐을 점검한다.", unit)
    assert not is_source_text("7 세척 노즐을 점검했다.", unit)
