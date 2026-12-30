"""받는 결과 Excel의 짜임 — 문서 줄 짝짓기, 긴 제목의 줄 높이, 접기, 인쇄 설정."""

from dataclasses import replace
from datetime import datetime
from io import BytesIO

from openpyxl import load_workbook
from openpyxl.worksheet.worksheet import Worksheet

from app.clock import KST
from app.sop.excel_export import build_workbook
from app.sop.export_layout import build_file_sheets
from app.sop.export_rows import BundleSnapshot, ExportStamp, SnapDocument, build_documents_sheet
from app.sop.sheet_model import R_COLUMN_WIDTHS, R_HEADERS, WorkbookModel, make_row, make_sheet

STAMP = ExportStamp(exported_by="qa.member", exported_at=datetime(2026, 12, 30, 8, 31, tzinfo=KST), app_version="2.7.0")


def _document(at: int, side: str, title: str = "SYNTHETIC title") -> SnapDocument:
    return SnapDocument(id=at, side=side, status="ready", kind="SOP", doc_no=f"SOP-QA-{at:04d}", version="1.0", title=title, file_name="x.docx")


def _write(*documents: SnapDocument, title: str = "SYNTHETIC R&D") -> Worksheet:
    snapshot = BundleSnapshot(
        bundle_id=4, code="BND-0004", title=title, output_lang="en", default_justification="", documents=documents, mappings=(),
    )
    result = make_sheet("Restructuring", R_COLUMN_WIDTHS, [make_row("header", R_HEADERS), make_row("plain", ["a"] * 9)], freeze="A2", filter_columns=9)
    info = make_sheet("Info", (30, 70), [make_row("header", ("Item", "Value"))], freeze="A2")
    sheets = build_file_sheets([result, build_documents_sheet(snapshot), info], snapshot, STAMP)
    return load_workbook(BytesIO(build_workbook(WorkbookModel(file_name="x.xlsx", sheets=sheets))))["Restructuring"]


def test_documents_stand_side_by_side_above_the_table() -> None:
    long = "SYNTHETIC very long title " * 8
    sheet = _write(_document(1, "asis", long), _document(2, "asis"), _document(3, "tobe"))

    rows = [[cell.value for cell in row] for row in sheet.iter_rows()]
    assert rows[0][0] == "SYNTHETIC R&D" and rows[1][0].startswith("BND-0004") and "2026-12-30" in rows[1][0]
    assert (rows[3][0], rows[3][4]) == ("As-is · 2", "To-be · 1")
    assert rows[5] == ["SOP-QA-0001", "1.0", long, None, "SOP-QA-0003", "SYNTHETIC title", None, "1.0", "SOP"]
    assert rows[6][0] == "SOP-QA-0002" and rows[6][4] is None
    assert rows[9] == list(R_HEADERS)
    assert sheet.row_dimensions[6].height > sheet.row_dimensions[7].height  # 합친 칸은 Excel이 높이를 맞추지 않는다
    assert sheet.row_dimensions[6].outlineLevel == 1 and not sheet.row_dimensions[6].hidden
    assert (sheet.freeze_panes, sheet.auto_filter.ref) == ("A11", "A10:I11")


def test_a_document_without_a_number_shows_its_file_name_in_the_wide_cell() -> None:
    sheet = _write(replace(_document(1, "asis"), doc_no="", file_name="SYNTHETIC_asis_daily check.docx"))

    assert (sheet["A6"].value, sheet["C6"].value) == (None, "SYNTHETIC_asis_daily check")


def test_many_documents_open_folded() -> None:
    sheet = _write(*(_document(at, "asis") for at in range(1, 10)))

    assert all(sheet.row_dimensions[row].hidden for row in range(5, 15))  # 이름표와 문서 아홉
    assert not sheet.row_dimensions[4].hidden and sheet.row_dimensions[4].collapsed


def test_the_file_is_ready_to_print() -> None:
    sheet = _write(_document(1, "asis"))

    assert (sheet.page_setup.orientation, sheet.page_setup.fitToWidth, sheet.page_setup.fitToHeight) == ("landscape", 1, 0)
    assert sheet.sheet_properties.pageSetUpPr.fitToPage and sheet.print_title_rows == "$9:$9"
    assert sheet.oddFooter.left.text == "BND-0004  SYNTHETIC R&&D" and sheet.oddFooter.right.text == "&P / &N"
