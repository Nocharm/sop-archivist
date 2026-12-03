"""정답표 읽기(N13-T1 · T2) — 합성 꼴 A~D의 머리 찾기와 띠 · 머리 위 줄 · 합계 줄 건너뛰기(N13-AC1), To-be 단계 글 문법
(01-evidence §3의 모든 꼴, 1:다, 삭제 · 범위 밖, 못 읽음)."""

import time
from io import BytesIO

import pytest
from openpyxl import load_workbook

from app.sop.seed_sheet import (
    MAX_CODE_CELL_CHARS,
    StepRef,
    detect_sheet_layout,
    list_layout_issues,
    pair_fragments,
    parse_tobe_step,
    read_answer_rows,
    split_numbered,
)
from scripts.synthetic_answer_sheets import ANSWER_LINES, EXPECTED_LAYOUTS, LAYOUTS, build_answer_sheet


def _read_rows(layout: str) -> list[tuple[object, ...]]:
    workbook = load_workbook(BytesIO(build_answer_sheet(layout)), read_only=True, data_only=True)
    try:
        return [tuple(values) for values in workbook.worksheets[0].iter_rows(values_only=True)]
    finally:
        workbook.close()


# --- N13-T1 머리 찾기 ---


@pytest.mark.parametrize("layout", LAYOUTS)
def test_each_synthetic_layout_finds_its_header_and_role_columns(layout: str) -> None:
    rows = _read_rows(layout)

    found = detect_sheet_layout(rows).to_json()

    assert found == EXPECTED_LAYOUTS[layout]


@pytest.mark.parametrize("layout", LAYOUTS)
def test_rows_skip_the_band_head_lines_and_the_total_line(layout: str) -> None:
    rows = _read_rows(layout)
    sheet_layout = detect_sheet_layout(rows)

    answers = read_answer_rows(rows, sheet_layout)

    assert list_layout_issues(sheet_layout) == []
    assert len(answers) == len(ANSWER_LINES)  # 머리 위 줄 · 띠 · 합계 줄 없이 자료 줄만
    assert [answer.doc_no for answer in answers] == [line.asis_doc for line in ANSWER_LINES]
    assert [answer.asis_step for answer in answers] == [line.step for line in ANSWER_LINES]
    assert answers[0].row_number == sheet_layout.data_start


def test_layout_d_takes_the_deepest_filled_level_number() -> None:
    rows = [
        ("As-is", None, None, None, None, None, None, None, None, "To-be"),
        ("문서번호", "문서 제목", "1수준 번호", "1수준 제목", "2수준 번호", "2수준 제목", "3수준 번호", "3수준 제목", "Description", "신규 매핑", "Step"),
        ("SOP-QA-0114", "t", "7", None, "7.2", None, "7.2.1", None, "deep", "WI-QA-0201", "1.1"),
        ("SOP-QA-0114", "t", "7", None, "7.3", None, None, None, "middle", "WI-QA-0201", "1.1"),
        ("SOP-QA-0114", "t", "8", None, None, None, None, None, "shallow", "WI-QA-0201", "1.1"),
    ]

    answers = read_answer_rows(rows, detect_sheet_layout(rows))

    assert [answer.asis_step for answer in answers] == ["7.2.1", "7.3", "8"]


def test_without_a_band_the_tobe_document_column_splits_the_sides() -> None:
    rows = [
        ("SOP No.", "Step No.", "Simple Description", "Doc No.", "Step No.", "Justification"),
        ("SOP-QA-0114 rev. 2", "7.1", "text", "WI-QA-0201", "Chapter 1 (1.1)", "why"),
        (None, "7.2", "merged document cell", "WI-QA-0201", "Chapter 1 (1.2)", ""),
        ("Sum", None, "2 rows", None, None, None),
    ]

    sheet_layout = detect_sheet_layout(rows)
    answers = read_answer_rows(rows, sheet_layout)

    assert sheet_layout.to_json()["columns"] == {
        "asis_doc": "A", "asis_step": "B", "asis_text": "C", "tobe_doc": "D", "tobe_step": "E", "justification": "F",
    }
    # 문서 번호 뒤의 글은 떼고, 병합한 문서 칸(빈 칸)은 앞 줄의 문서를 잇고, 합계 줄은 건너뛴다
    assert [(answer.doc_no, answer.asis_step) for answer in answers] == [("SOP-QA-0114", "7.1"), ("SOP-QA-0114", "7.2")]


def test_a_sheet_without_enough_names_has_no_header() -> None:
    rows = [("Title", "Synthetic"), ("SOP No.", "Doc No.", "something"), ("a", "b", "c")]

    sheet_layout = detect_sheet_layout(rows)

    assert sheet_layout.header_row is None
    assert list_layout_issues(sheet_layout) == ["no_header"]
    assert read_answer_rows(rows, sheet_layout) == []


def test_missing_required_roles_are_issues() -> None:
    rows = [("SOP No.", "Ver.", "Step No.", "Simple Description", "Comment")]

    assert list_layout_issues(detect_sheet_layout(rows)) == ["missing:tobe_doc", "missing:tobe_step"]


# --- N13-T2 To-be 단계 글 ---


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("B (Chapter 1, 1.1)", StepRef("line", chapter=1, step="1.1", labels=("B",))),
        ("B, C (Chapter 1, 1.1)", StepRef("line", chapter=1, step="1.1", labels=("B", "C"))),
        ("A (Chapter 2)", StepRef("line", chapter=2, labels=("A",))),
        ("D-7 (Ch. 3)", StepRef("line", chapter=3, labels=("D-7",))),
        ("Chapter 2 (2.1)", StepRef("step", chapter=2, step="2.1")),
        ("Chapter 2 - 2.1 - B", StepRef("line", chapter=2, step="2.1", labels=("B",))),
        ("Chapter 2, 2.1, B", StepRef("line", chapter=2, step="2.1", labels=("B",))),
        ("Chapter 2 – 2.1", StepRef("step", chapter=2, step="2.1")),
        ("Chapter 2 - C-5", StepRef("line", chapter=2, labels=("C-5",))),
        ("Chapter 2, C-5", StepRef("line", chapter=2, labels=("C-5",))),
        ("chapter  3", StepRef("chapter", chapter=3)),
        ("Appendix 1", StepRef("appendix", appendix=1)),
        ("Attachment 1", StepRef("appendix", appendix=1)),
        ("6.1.2", StepRef("clause", clause="6.1.2")),
        ("6.1.2.", StepRef("clause", clause="6.1.2")),
        ("1", StepRef("clause", clause="1")),
        # 실제 정답표에 쓰이는 꼴(합성 예)
        ("3.1.B", StepRef("line", chapter=3, step="3.1", labels=("B",))),
        ("3. Definitions", StepRef("clause", clause="3")),
        ("Deleted", StepRef("deleted")),
        ("delete", StepRef("deleted")),
        ("-", StepRef("deleted")),
        ("N/A", StepRef("na")),
        ("NA", StepRef("na")),
        ("", StepRef("na")),
        ("See the synthetic form list", StepRef("unparsed")),
        ("Chapter 2 - see below", StepRef("unparsed")),
    ],
)
def test_parse_tobe_step_reads_each_written_form(text: str, expected: StepRef) -> None:
    assert parse_tobe_step(text) == [expected]


def test_several_clauses_in_one_cell_are_each_read() -> None:
    assert parse_tobe_step("3.1, 4.2") == [StepRef("clause", clause="3.1"), StepRef("clause", clause="4.2")]
    assert parse_tobe_step("5.2 5.4") == [StepRef("clause", clause="5.2"), StepRef("clause", clause="5.4")]


def test_numbered_cells_split_outside_brackets_only() -> None:
    assert split_numbered("1) A (Chapter 2) 2) B (Chapter 2)") == ["A (Chapter 2)", "B (Chapter 2)"]
    assert split_numbered("1) WI-QA-0201 2) SOP-QA-0101") == ["WI-QA-0201", "SOP-QA-0101"]
    assert split_numbered("A (Chapter 2)") == ["A (Chapter 2)"]  # `1)`로 시작하지 않으면 나누지 않는다
    assert parse_tobe_step("1) Chapter 1, 1.2, B 2) 6.1") == [
        StepRef("line", chapter=1, step="1.2", labels=("B",)), StepRef("clause", clause="6.1"),
    ]


def test_one_to_many_pairs_in_order_or_onto_the_first_document() -> None:
    assert pair_fragments("1) WI-QA-0201 2) SOP-QA-0101", "1) Chapter 1 (1.2) 2) 6.1") == [
        ("WI-QA-0201", "Chapter 1 (1.2)"), ("SOP-QA-0101", "6.1"),
    ]
    assert pair_fragments("WI-QA-0201", "1) Chapter 1 (1.1) 2) Chapter 1 (1.2)") == [
        ("WI-QA-0201", "Chapter 1 (1.1)"), ("WI-QA-0201", "Chapter 1 (1.2)"),
    ]


# --- 긴 칸 (DoS) ---


def test_a_huge_numbered_cell_splits_in_linear_time() -> None:
    text = " ".join(f"{n}) A (Chapter 2)" for n in range(1, 15001))  # 약 250 KB
    started = time.perf_counter()

    fragments = split_numbered(text)

    assert len(fragments) == 15000 and fragments[-1] == "A (Chapter 2)"
    assert time.perf_counter() - started < 1.0


def test_long_code_cells_are_cut_and_flagged() -> None:
    long_step = "B (Chapter 1, 1.1) " * 11000  # 약 200 KB
    rows = [
        ("SOP No.", "Step No.", "Simple Description", "Doc No.", "Step No."),
        ("SOP-QA-0114", "7.1", "text", "WI-QA-0201", long_step),
        ("SOP-QA-0114", "7.2", "text", "WI-QA-0201", "Chapter 1 (1.2)"),
    ]

    answers = read_answer_rows(rows, detect_sheet_layout(rows))

    assert (answers[0].tobe_too_long, len(answers[0].tobe_step)) == (True, MAX_CODE_CELL_CHARS)
    assert (answers[1].tobe_too_long, answers[1].tobe_step) == (False, "Chapter 1 (1.2)")
