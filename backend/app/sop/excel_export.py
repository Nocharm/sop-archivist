"""Excel 내보내기 — 시트 모델(app/sop/sheet_model.py)을 Graphite 테마의 수식 없는 통합 문서 하나로 쓴다 (제품 명세 §7.14 시트 모델·Graphite 테마).

칸 글·줄 종류·흐림·기울임은 시트 모델이 정했고 여기서는 칸에 옮겨 쓰고 모양만 입힌다. 글 칸은 모두 write_text_cell 하나로 써서
XML에 못 쓰는 문자는 바꾸고 =·+·-·@로 시작하는 글도 수식이 되지 않게 한다(DB 원문은 바꾸지 않는다).
"""

import base64
import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
from typing import TYPE_CHECKING

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.drawing.image import Image as SheetImage
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.page import PageMargins
from openpyxl.worksheet.properties import PageSetupProperties
from openpyxl.worksheet.worksheet import Worksheet
from openpyxl.xml.constants import XML_NS

from app.clock import KST
from app.sop.bundle_code import format_bundle_code

if TYPE_CHECKING:  # sheet_model이 이 모듈의 칸 쓰기·파일 이름을 불러 쓰므로 타입만 가져온다
    from collections.abc import Sequence

    from app.sop.sheet_model import ChangeSegment, LeadRow, Sheet, SheetCell, WorkbookModel

CELL_TEXT_LIMIT = 32767  # Excel 칸 하나의 글자 수 한계(UTF-16 단위)
MAX_FILE_NAME_TITLE_CHARS = 150
REPLACEMENT_CHAR = "\N{REPLACEMENT CHARACTER}"
# openpyxl이 못 쓰는 제어 문자에 XML 1.0이 금지하는 비문자 두 개를 더한다
_UNWRITABLE_RE = re.compile(f"{ILLEGAL_CHARACTERS_RE.pattern}|[￾￿]")
_FORMULA_LEADS = ("=", "+", "-", "@")
_FILE_NAME_FORBIDDEN_RE = re.compile(r'[\\/:*?"<>|]')
_WRAP_TOP = Alignment(wrap_text=True, vertical="top")

# Graphite 테마(제품 명세 §7.14 Graphite 테마, O7) — 머리 줄만 바탕이 있고, 묶음은 줄 위 테두리 굵기로 가른다. 그 밖의 바탕색·줄무늬는 없다(칸 한계 경고 바탕 하나만).
# 색은 ARGB 8자리로 적는다 — 6자리면 openpyxl이 투명(00)을 붙여 쓴다
FAINT_COLOR = "FF9AA0A6"  # 흐린 글자 — 묶음 안 테두리와 같은 회색
_HEADER_FILL = PatternFill("solid", fgColor="FF2B2F36")
_HEADER_FONT = Font(bold=True, color="FFFFFFFF")
_HEADER_BORDER = Border(bottom=Side("thick", color="FF202124"))
# 칸 한계에서 잘린 칸(SheetCell.over_limit)만의 경고 바탕 — 머리 줄 밖의 유일한 바탕색(사용자 결정 2026-12-15)
OVER_LIMIT_COLOR = "FFFCE8B2"
_OVER_LIMIT_FILL = PatternFill("solid", fgColor=OVER_LIMIT_COLOR)
# Change summary 조각(사용자 결정 2026-12-06) — 빠진 글은 빨강 취소선, 더한 글은 초록. 같은 글은 칸의 기본 글꼴
DELETED_COLOR = "FFD93025"
ADDED_COLOR = "FF188038"
_SEGMENT_FONTS = {
    "del": InlineFont(color=DELETED_COLOR, strike=True),
    "add": InlineFont(color=ADDED_COLOR),
}
_ROW_TOPS = {"group_start": Side("medium", color="FF5F6368"), "in_group": Side("thin", color=FAINT_COLOR)}
_DIVIDER_SIDE = Side("medium", color="FF5F6368")  # 열 사이 세로선(Sheet.divider_columns) — 묶음 머리 테두리와 같은 굵기 · 색
# (줄 종류, 세로선이 있는 열인가)마다 테두리 하나 — 칸마다 새로 만들지 않는다
_ROW_BORDERS = {
    (kind, has_divider): Border(top=top, left=_DIVIDER_SIDE if has_divider else None)
    for kind, top in _ROW_TOPS.items() for has_divider in (False, True)
}
_HEADER_BORDERS = {False: _HEADER_BORDER, True: Border(bottom=_HEADER_BORDER.bottom, left=_DIVIDER_SIDE)}
# 결과표 위의 문서 정보(Sheet.lead, 사용자 결정 2026-12-30) — 줄 종류마다 글꼴 · 한 줄 높이(pt), 띠는 화면의 As-is · To-be 띠처럼 옅은 바탕
_LEAD_FONTS = {
    "title": Font(bold=True, size=16), "note": Font(color="FF5F6368"), "section": Font(bold=True, size=13), "band": Font(bold=True),
    "labels": Font(bold=True, color="FF5F6368"), "document": Font(), "blank": Font(),
}
_LEAD_HEIGHTS = {"title": 24, "note": 16, "section": 22, "band": 18, "labels": 16, "document": 15, "blank": 10}
_LEAD_FILLS = {"asis": PatternFill("solid", fgColor="FFECEFF3"), "tobe": PatternFill("solid", fgColor="FFDBE6F2")}
_LEAD_BOTTOMS = {"band": _DIVIDER_SIDE, "labels": Side("thin", color=FAINT_COLOR), "document": Side("hair", color=FAINT_COLOR)}
_PAPER_A4 = 9


class _PreservedRichText(CellRichText):
    """서식 있는 글 — 공백 · 줄바꿈만 든 run에도 xml:space="preserve"를 붙인다. openpyxl(whitespace)은 앞뒤 공백이 있는 글자 run에만 붙여, 문단
    사이 "\n"만 든 같음 조각을 Excel이 지워 두 문단이 붙는다."""

    def to_tree(self):  # noqa: ANN201 -- openpyxl Element(lxml · ElementTree 가운데 설치된 것)
        tree = super().to_tree()
        for text in tree.iter("t"):
            if text.text and not text.text.strip():
                text.set(f"{{{XML_NS}}}space", "preserve")
        return tree


@dataclass(frozen=True)
class ExportMeta:
    """내보내기 때 정해지는 값 — 누가 언제 어떤 지침 버전으로 내보냈는가."""

    exported_by: str
    exported_at: datetime
    guideline_version: str


# --- 칸 쓰기 ---


def clean_cell_text(value: str) -> str:
    """XML에 못 쓰는 문자를 대체 문자로 바꾼다(같은 길이) — 시트 모델이 칸을 지을 때 써 미리보기와 파일이 같은 글을 보인다."""
    return _UNWRITABLE_RE.sub(REPLACEMENT_CHAR, value)


def write_text_cell(cell: Cell, value: str) -> None:
    """글 칸 하나를 쓴다 — 못 쓰는 문자는 대체 문자로 바꾸고 문자열 칸으로 고정한다(=로 시작해도 수식이 되지 않는다).

    시트 모델의 글은 이미 clean_cell_text를 거쳤지만 모델 밖에서 부르는 길을 위해 여기서도 지킨다.
    openpyxl은 32,767자를 넘는 글을 말없이 자르므로 호출부가 split_cell_text로 나눈 글만 넣는다.
    """
    text = clean_cell_text(value)
    if len(text) > CELL_TEXT_LIMIT:
        raise ValueError(f"cell text longer than {CELL_TEXT_LIMIT}: {len(text)}")
    cell.value = text
    cell.data_type = "s"  # 값이 =로 시작하면 openpyxl은 수식(f)으로, #N/A 같은 글은 오류(e)로 읽는다
    if text.startswith(_FORMULA_LEADS):
        cell.quotePrefix = True  # 사람이 칸을 고쳐 다시 넣어도 수식으로 바뀌지 않게 한다


def write_rich_cell(cell: Cell, segments: "Sequence[ChangeSegment]") -> None:
    """서식 있는 글 칸 하나(Change summary) — 조각마다 글꼴(_SEGMENT_FONTS), 같음은 기본 글꼴. 글은 write_text_cell과 같은 규칙(못 쓰는 문자는
    대체 문자, 32,767자 넘으면 오류 — 조각은 change_summary가 상한에서 잘라 온다, =로 시작해도 글)."""
    texts = [clean_cell_text(segment.text) for segment in segments]
    joined = "".join(texts)
    if len(joined) > CELL_TEXT_LIMIT:
        raise ValueError(f"cell text longer than {CELL_TEXT_LIMIT}: {len(joined)}")
    font_of = {segment.kind: _SEGMENT_FONTS.get(segment.kind) for segment in segments}
    cell.value = _PreservedRichText(
        *(
            TextBlock(font_of[segment.kind], text) if font_of[segment.kind] is not None else text
            for segment, text in zip(segments, texts, strict=True)
            if text
        )
    )
    if joined.startswith(_FORMULA_LEADS):
        cell.quotePrefix = True


def split_cell_text(text: str, limit: int = CELL_TEXT_LIMIT) -> list[str]:
    """한 칸에 들어가는 길이로 나눈다 — 길이는 Excel처럼 UTF-16 단위로 세고(한 글자가 두 칸인 글자도 쌍을 가르지 않는다), 빈 글은 [""]."""
    if len(text) * 2 <= limit:  # 어떤 글자도 UTF-16 두 칸을 넘지 않는다
        return [text]
    chunks: list[str] = []
    start, width = 0, 0
    for index, char in enumerate(text):
        size = 2 if ord(char) > 0xFFFF else 1
        if width + size > limit:
            chunks.append(text[start:index])
            start, width = index, 0
        width += size
    chunks.append(text[start:])
    return chunks


def _to_kst(value: datetime) -> datetime:
    """시간대 없는 값은 DB가 돌려준 KST로 본다."""
    return value.replace(tzinfo=KST) if value.tzinfo is None else value.astimezone(KST)


def format_kst(value: datetime) -> str:
    """시트에 적는 시각 — KST "2026-11-13 09:05"."""
    return _to_kst(value).strftime("%Y-%m-%d %H:%M")


def _clean_file_title(title: str) -> str:
    """파일 이름에 넣는 제목 — NFC로 맞추고 못 쓰는 글자 · 제어 문자는 `_`, 150자까지."""
    normalized = unicodedata.normalize("NFC", title)
    cleaned = "".join("_" if unicodedata.category(char) == "Cc" else char for char in normalized)
    return _FILE_NAME_FORBIDDEN_RE.sub("_", cleaned).strip()[:MAX_FILE_NAME_TITLE_CHARS].strip()


def build_result_file_name(title: str, at: datetime) -> str:
    """결과 Excel `Restructuring_<KST yyyymmdd-HHmm>_<묶음 제목>.xlsx`(사용자 결정 2026-12-30) — 미리보기와 받기가 이 한 곳에서 짓는다."""
    parts = ["Restructuring", f"{_to_kst(at):%Y%m%d-%H%M}", _clean_file_title(title)]
    return "_".join(part for part in parts if part) + ".xlsx"


def build_export_file_name(bundle_id: int, title: str, at: datetime) -> str:
    """`BND-0004_<묶음 제목>_<KST yyyymmdd-HHmm>.xlsx`, 제목이 비면 `BND-0004_<KST yyyymmdd-HHmm>.xlsx`."""
    parts = [format_bundle_code(bundle_id), _clean_file_title(title), f"{_to_kst(at):%Y%m%d-%H%M}"]
    return "_".join(part for part in parts if part) + ".xlsx"


# --- 시트 모델 → xlsx ---


# 굵게·기울임·흐림·취소선 조합마다 글꼴 하나 — 칸마다 새로 만들지 않는다
_FONTS = {
    (bold, italic, faint, strike): Font(bold=bold, italic=italic, strike=strike, color=FAINT_COLOR if faint else None)
    for bold in (False, True)
    for italic in (False, True)
    for faint in (False, True)
    for strike in (False, True)
}


def _get_font(cell: "SheetCell") -> Font | None:
    """칸 모양의 글꼴 — 모양이 없으면 None(기본 글꼴)."""
    key = (cell.bold, cell.italic, cell.faint, cell.strike)
    return _FONTS[key] if any(key) else None


def _count_frozen_rows(freeze: str | None) -> int:
    """freeze "A2" → 1(위 한 줄이 붙박이), None → 0."""
    found = re.search(r"\d+", freeze or "")
    return int(found.group()) - 1 if found is not None else 0


def _write_lead(sheet: Worksheet, lead: "Sequence[LeadRow]", *, is_folded: bool) -> None:
    """결과표 위의 줄(문서 정보) — 띠 · 이름표 · 문서 줄은 열 전체에 아래 선을 긋고, 접는 줄은 바로 위 띠의 +/−가 여닫는다."""
    sheet.sheet_properties.outlinePr.summaryBelow = False
    for row_no, row in enumerate(lead, start=1):
        dimension = sheet.row_dimensions[row_no]
        dimension.height = _LEAD_HEIGHTS[row.kind] * row.lines
        if row.folds:
            dimension.outlineLevel, dimension.hidden = 1, is_folded
        elif is_folded and row_no < len(lead) and lead[row_no].folds:
            dimension.collapsed = True
        for item in row.cells:
            cell = sheet.cell(row_no, item.column)
            if item.text:
                write_text_cell(cell, item.text)
            cell.font = _LEAD_FONTS[row.kind]
            cell.alignment = Alignment(wrap_text=True, vertical="center" if row.kind in ("title", "section", "band") else "top")
            for column in range(item.column, item.column + item.span):
                part = sheet.cell(row_no, column)
                part.border = Border(bottom=_LEAD_BOTTOMS.get(row.kind))
                if item.tone in _LEAD_FILLS:
                    part.fill = _LEAD_FILLS[item.tone]
            if item.span > 1:
                sheet.merge_cells(start_row=row_no, start_column=item.column, end_row=row_no, end_column=item.column + item.span - 1)


def _set_print(sheet: Worksheet, footer: str, header_row: int | None) -> None:
    """바로 인쇄해도 읽히게 — A4 가로, 모든 열이 한 쪽 폭에, 쪽마다 표 머리 줄, 바닥글에 묶음과 쪽 번호."""
    sheet.page_setup.orientation, sheet.page_setup.paperSize = "landscape", _PAPER_A4
    sheet.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    sheet.page_setup.fitToWidth, sheet.page_setup.fitToHeight = 1, 0  # 0 = 쪽 수는 길이대로
    sheet.page_margins = PageMargins(left=0.4, right=0.4, top=0.5, bottom=0.6, header=0.3, footer=0.3)
    sheet.print_options.horizontalCentered = True
    if header_row is not None:
        sheet.print_title_rows = f"{header_row}:{header_row}"
    sheet.oddFooter.left.text = clean_cell_text(footer).replace("&", "&&")  # &는 바닥글 명령 글자다
    sheet.oddFooter.right.text = "&P / &N"


def _write_sheet(sheet: Worksheet, model: "Sheet") -> None:
    """줄마다 칸 글과 모양을 모델 그대로 — 머리 모양은 칸의 head, 접기는 줄의 wrap, 묶음 줄은 줄 종류대로 열 전체에 위 테두리."""
    dividers = frozenset(model.divider_columns)
    n_lead = len(model.lead)
    if model.lead:
        _write_lead(sheet, model.lead, is_folded=model.is_lead_folded)
    for row_no, row in enumerate(model.rows, start=n_lead + 1):
        for column, cell_model in enumerate(row.cells, start=1):
            border = _ROW_BORDERS.get((row.kind, column in dividers))
            if not cell_model.text and border is None:
                continue
            cell = sheet.cell(row_no, column)
            if border is not None:
                cell.border = border
            if not cell_model.text:
                continue
            if cell_model.numeric:
                cell.value = int(cell_model.text)
            elif cell_model.segments:
                write_rich_cell(cell, cell_model.segments)
            else:
                write_text_cell(cell, cell_model.text)
            if row.wrap:
                cell.alignment = Alignment(wrap_text=True, vertical="top", indent=cell_model.indent) if cell_model.indent else _WRAP_TOP
            if cell_model.head:
                cell.font, cell.fill, cell.border = _HEADER_FONT, _HEADER_FILL, _HEADER_BORDERS[column in dividers]
            elif (font := _get_font(cell_model)) is not None:
                cell.font = font
            if cell_model.over_limit:
                cell.fill = _OVER_LIMIT_FILL
    for column, width in enumerate(model.widths, start=1):
        sheet.column_dimensions[get_column_letter(column)].width = width
    n_frozen = _count_frozen_rows(model.freeze)
    if n_frozen:
        sheet.freeze_panes = f"A{n_lead + n_frozen + 1}"
    # 머리 줄은 고정한 줄의 마지막 줄이다 — freeze "A2"면 1행, 머리 위에 줄이 하나 더 있는 "A3"이면 2행
    header_row = n_lead + max(n_frozen, 1)
    if model.print_footer is not None:
        _set_print(sheet, model.print_footer, header_row if n_frozen else None)
    if model.filter_columns:
        last_row = max(n_lead + len(model.rows), header_row + 1)
        sheet.auto_filter.ref = f"A{header_row}:{get_column_letter(model.filter_columns)}{last_row}"
    if model.image_png is not None and model.image_row is not None:
        sheet.add_image(SheetImage(BytesIO(base64.b64decode(model.image_png))), f"A{model.image_row}")


def make_workbook(model: "WorkbookModel") -> Workbook:
    """시트 모델을 통합 문서로 — 파일로 쓰기 전에 손볼 것(칸 잠금 · 파일 속성)이 있는 쪽(문단 Excel)이 받아 쓴다."""
    workbook = Workbook()
    workbook.remove(workbook.active)
    for sheet in model.sheets:
        _write_sheet(workbook.create_sheet(sheet.name), sheet)
    return workbook


def save_workbook(workbook: Workbook) -> bytes:
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def build_workbook(model: "WorkbookModel") -> bytes:
    """시트 모델을 .xlsx 바이트로 — 순수 계산이라 이벤트 루프 밖 스레드에서 부른다."""
    return save_workbook(make_workbook(model))
