"""문단 번호 — 추출 신호에서 읽은 번호 범위와 번호 칸 계산(numbering, 순수 함수)."""



from app.sop.extract import docx_reader
from app.sop.numbering import (
    NUMBER_AUTO,
    NUMBER_TYPED,
    NumberRange,
    get_content_start,
    read_number_range,
)
from app.sop.segment import NUMBER_CELL, NUMBERS_SIGNAL, BlockView, TableView, build_unit_drafts


# --- 순수 계산 ---


def test_signal_names_match_the_extractor() -> None:
    assert (NUMBERS_SIGNAL, NUMBER_CELL) == (docx_reader.SIGNAL_NUMBERS, docx_reader.NUMBER_CELL)
    assert (NUMBER_AUTO, NUMBER_TYPED) == (docx_reader.NUMBER_AUTO, docx_reader.NUMBER_TYPED)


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
