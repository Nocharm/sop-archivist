"""Excel 쓰기 부품 — 수식이 되지 않는 글 칸, 32,767자 나누기, 파일 이름, 시트 모델 → xlsx, 미리보기 창."""

from datetime import datetime
from io import BytesIO

from openpyxl import Workbook, load_workbook

from app.clock import KST
from app.sop.excel_export import CELL_TEXT_LIMIT, OVER_LIMIT_COLOR, build_export_file_name, build_result_file_name, build_workbook, split_cell_text, write_text_cell
from app.sop.sheet_model import (
    R_BANDS,
    R_COLUMN_KEYS,
    R_COLUMN_WIDTHS,
    R_DIVIDER_COLUMNS,
    R_HEADERS,
    R_PREVIEW_WIDTHS,
    SHEET_RESTRUCTURING,
    RowMeta,
    WorkbookModel,
    build_preview_sheet,
    limit_preview,
    limit_window,
    make_row,
    make_sheet,
)


def _save(workbook: Workbook) -> BytesIO:
    buffer = BytesIO()
    workbook.save(buffer)
    buffer.seek(0)
    return buffer


def _build_sheet(body_rows: int):
    rows = [make_row("header", R_HEADERS)]
    for index in range(body_rows):
        row = make_row("group_start", [f"SOP-QA-01{index:02d}", "1", "7.1", f"line {index}", "", "", "", "", ""])
        rows.append(row.model_copy(update={"unit_id": index}))
    return make_sheet(SHEET_RESTRUCTURING, R_COLUMN_WIDTHS, rows, freeze="A2", filter_columns=len(R_HEADERS))


def test_write_text_cell_never_makes_formulas() -> None:
    sheet = Workbook().active
    for row, text in enumerate(["=1+1", "+1", "-1", "@SUM(A1)", "a\x00b\x07c￾d"], start=1):
        write_text_cell(sheet.cell(row, 1), text)
    reloaded = load_workbook(_save(sheet.parent)).active
    assert [(c.data_type, c.value) for c in reloaded["A"]] == [
        ("s", "=1+1"), ("s", "+1"), ("s", "-1"), ("s", "@SUM(A1)"), ("s", "a�b�c�d"),
    ]


def test_split_cell_text_limits() -> None:
    assert split_cell_text("") == [""]
    assert split_cell_text("abc") == ["abc"]
    assert split_cell_text("abcdef", limit=4) == ["abcd", "ef"]
    # 한 글자가 UTF-16 두 칸을 차지하는 글자는 쌍을 가르지 않고 칸 한계를 넘지 않는다
    chunks = split_cell_text("\U0001f600" * 5, limit=5)
    assert chunks == ["\U0001f600" * 2, "\U0001f600" * 2, "\U0001f600"]
    assert "".join(split_cell_text("가" * 70_000)) == "가" * 70_000


def test_export_file_name_has_code_title_and_kst_time() -> None:
    at = datetime(2026, 12, 3, 9, 5, tzinfo=KST)

    assert build_export_file_name(4, "SYNTHETIC: a/b", at) == "BND-0004_SYNTHETIC_ a_b_20261203-0905.xlsx"
    assert build_export_file_name(4, "  ", at) == "BND-0004_20261203-0905.xlsx"


def test_result_file_name_ends_with_the_bundle_title() -> None:
    at = datetime(2026, 12, 3, 9, 5, tzinfo=KST)

    assert build_result_file_name("정량 시험: a/b", at) == "Restructuring_20261203-0905_정량 시험_ a_b.xlsx"
    assert build_result_file_name("  ", at) == "Restructuring_20261203-0905.xlsx"


def test_restructuring_columns_line_up() -> None:
    # 머리 · 폭 · 미리보기 폭 · 열의 뜻이 같은 9열을 가리키고, 띠의 열 수 합도 같다
    assert len(R_HEADERS) == len(R_COLUMN_WIDTHS) == len(R_PREVIEW_WIDTHS) == len(R_COLUMN_KEYS) == 9
    assert sum(span for _, span, _ in R_BANDS) == len(R_HEADERS)


def test_workbook_writes_the_model_as_it_is() -> None:
    sheet = _build_sheet(2)

    data = build_workbook(WorkbookModel(file_name="SYNTHETIC.xlsx", sheets=[sheet]))

    written = load_workbook(BytesIO(data))[SHEET_RESTRUCTURING]
    assert [cell.value for cell in written[1]] == list(R_HEADERS)
    assert written.cell(1, 1).font.bold and written.freeze_panes == "A2"
    assert written.auto_filter.ref == "A1:I3"  # 머리 줄(1행)에 건다
    assert written.cell(2, 4).value == "line 0"
    assert written.column_dimensions["D"].width == R_COLUMN_WIDTHS[3]


def test_divider_columns_draw_a_left_line_on_every_row() -> None:
    row = make_row("group_start", ["SOP-QA-0101", "1", "7.1", "Text.", "", "", "", "", ""])
    sheet = make_sheet(SHEET_RESTRUCTURING, R_COLUMN_WIDTHS, [make_row("header", R_HEADERS), row], divider_columns=R_DIVIDER_COLUMNS)

    written = load_workbook(BytesIO(build_workbook(WorkbookModel(file_name="SYNTHETIC.xlsx", sheets=[sheet]))))[SHEET_RESTRUCTURING]

    for at in (1, 2):
        assert [cell.column for cell in written[at] if cell.border.left is not None and cell.border.left.style == "medium"] == [4, 5, 7]
    assert written.cell(1, 4).border.bottom.style == "thick" and written.cell(2, 5).border.top.style == "medium"  # 가로선은 그대로
    assert build_preview_sheet(sheet, max_rows=10, around_paragraph_id=None).divider_cols == [3, 4, 6]


def test_make_row_marks_only_header_cells_with_text() -> None:
    row = make_row("header", ["Item", ""])

    assert [cell.head for cell in row.cells] == [True, False]
    assert not make_row("plain", ["x"]).wrap and make_row("in_group", ["x"]).wrap


def test_a_cell_longer_than_excel_holds_is_cut_at_the_limit_and_marked() -> None:
    # 줄임표 없이 한계 앞까지 싣고 칸에 표시 — xlsx는 경고 바탕, 미리보기는 칸 자리(사용자 결정 2026-12-15). 한계 안의 긴 글은 그대로
    long = "가" * (CELL_TEXT_LIMIT + 10)
    row = make_row("group_start", ["SOP-QA-0101", "1", "7.1", long, "", "", "", "", "a" * 5000])
    plain = make_row("group_start", ["SOP-QA-0101", "1", "7.2", "Short.", "", "", "", "", ""])
    sheet = make_sheet(SHEET_RESTRUCTURING, R_COLUMN_WIDTHS, [make_row("header", R_HEADERS), row, plain])

    data = build_workbook(WorkbookModel(file_name="SYNTHETIC.xlsx", sheets=[sheet]))
    preview = build_preview_sheet(sheet, max_rows=10, around_paragraph_id=None)

    assert row.cells[3].text == "가" * CELL_TEXT_LIMIT and row.cells[3].over_limit
    assert row.cells[8].text == "a" * 5000 and not row.cells[8].over_limit
    written = load_workbook(BytesIO(data))[SHEET_RESTRUCTURING]
    assert written.cell(2, 4).value == "가" * CELL_TEXT_LIMIT
    assert written.cell(2, 4).fill.fgColor.rgb == OVER_LIMIT_COLOR and written.cell(2, 9).fill.fill_type is None
    assert preview.rows[0].over_limit == [3]
    assert "over_limit" not in preview.rows[1].model_dump()  # 잘린 칸이 없는 행은 응답에서 키째 뺀다


def test_preview_limits_keep_the_total() -> None:
    sheet = _build_sheet(10)

    cut = limit_preview(WorkbookModel(file_name="SYNTHETIC.xlsx", sheets=[sheet]), max_rows=4).sheets[0]
    window = limit_window(sheet, head_rows=1, around_unit_id=8, max_rows=5)

    assert (len(cut.rows), cut.truncated, cut.total_rows) == (4, True, 11)
    # 머리 줄은 늘 싣고, 고른 줄을 가운데로 한 창은 끝을 넘지 않는다
    assert window.rows[0].kind == "header" and window.truncated
    assert [row.unit_id for row in window.rows[1:]] == [6, 7, 8, 9] and window.offset == 6


def test_preview_window_centres_on_a_paragraph_of_the_restructuring_rows() -> None:
    sheet = _build_sheet(10)
    rows = [sheet.rows[0], *(row.model_copy(update={"meta": RowMeta(paragraph_id=100 + index // 2, mapping_id=None)}) for index, row in enumerate(sheet.rows[1:]))]
    grouped = sheet.model_copy(update={"rows": rows})

    window = limit_window(grouped, head_rows=1, around_unit_id=None, max_rows=5, around_paragraph_id=102)
    head = limit_window(grouped, head_rows=1, around_unit_id=None, max_rows=5, around_paragraph_id=999)

    # 102의 첫 행(자료 4번째)을 가운데로 넷, 없는 묶음이면 앞에서부터
    assert [row.meta.paragraph_id for row in window.rows[1:]] == [101, 101, 102, 102]
    assert [row.meta.paragraph_id for row in head.rows[1:]] == [100, 100, 101, 101]
