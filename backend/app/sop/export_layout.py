"""받는 결과 Excel의 짜임(사용자 결정 2026-12-30) — 첫 시트는 위에 문서 정보, 아래에 결과표. 문서의 나머지 값(템플릿 점수 · 경고 · 공장 · 기기)은 Info 끝에 붙는다.

순수 계산이고 결과표의 줄은 그대로 둔다(export_rows.py가 짓는다). 화면 미리보기는 시트 셋을 그대로 보이고, 이 짜임은 파일에만 쓴다.
"""

import math
import unicodedata
from collections.abc import Sequence
from itertools import zip_longest

from app.sop.constants import ASIS_SIDE, TOBE_SIDE
from app.sop.excel_export import clean_cell_text, format_kst
from app.sop.export_rows import D_HEADERS, I_COLUMN_WIDTHS, BundleSnapshot, ExportStamp, SnapDocument, get_doc_label, list_ready
from app.sop.sheet_model import R_COLUMN_WIDTHS, LeadCell, LeadRow, Sheet, make_row

MAX_OPEN_LINES = 8  # 문서 줄이 이보다 길면 접은 채로 연다 — 머리 줄까지 고정하므로 다 펴면 결과표를 굴릴 자리가 없다
_N_COLUMNS = len(R_COLUMN_WIDTHS)
_TITLE_SCALE = 1.5  # 제목 글자는 칸 폭의 단위(본문 글자)보다 이만큼 넓다
# 문서 칸의 자리(첫 열, 합치는 열 수) — 결과표의 As-is 네 열 · To-be 다섯 열 아래에 선다
_ASIS_PLACES = ((1, 1), (2, 1), (3, 2))
_TOBE_PLACES = ((5, 1), (6, 2), (8, 1), (9, 1))
_ASIS_LABELS = ("SOP No.", "Ver.", "Title")
_TOBE_LABELS = ("Doc No.", "Title", "Ver.", "Kind")
# Info의 문서 표 — D_HEADERS의 자리와 셋째 열부터의 폭(앞의 둘은 Item · Value 열을 함께 쓴다)
_DETAIL_COLUMNS = tuple(D_HEADERS.index(name) for name in ("Doc No.", "Title", "Side", "Ver.", "Kind", "Template score", "Plants", "Instruments", "Warnings"))
_DETAIL_WIDTHS = (10, 8, 8, 16, 24, 24, 40)


def _count_lines(text: str, width: float) -> int:
    """폭(본문 글자 수)에서 접히는 줄 수 — 한글 · 한자는 두 칸으로 센다."""
    size = sum(2 if unicodedata.east_asian_width(char) in "WF" else 1 for char in text)
    return max(math.ceil(size / max(width - 1, 1)), 1)


def _make_lead_row(kind: str, texts: Sequence[str], places: Sequence[tuple[int, int]], *, folds: bool = False, scale: float = 1) -> LeadRow:
    cells = [LeadCell(text=clean_cell_text(text), column=column, span=span) for text, (column, span) in zip(texts, places, strict=True)]
    lines = max(_count_lines(cell.text, sum(R_COLUMN_WIDTHS[cell.column - 1:cell.column - 1 + cell.span]) / scale) for cell in cells)
    return LeadRow(kind=kind, cells=cells, lines=lines, folds=folds)


def _get_title(document: SnapDocument) -> str:
    """제목 칸 — 번호 없는 문서는 결과표의 번호 칸에 서는 이름(파일 이름)을 여기에 적는다. 번호 칸은 좁아 여러 줄로 접힌다."""
    return document.title if document.doc_no else get_doc_label(document)


def _list_asis_texts(document: SnapDocument | None) -> tuple[str, ...]:
    return ("",) * len(_ASIS_PLACES) if document is None else (document.doc_no, document.version, _get_title(document))


def _list_tobe_texts(document: SnapDocument | None) -> tuple[str, ...]:
    return ("",) * len(_TOBE_PLACES) if document is None else (document.doc_no, _get_title(document), document.version, document.kind)


def build_lead(snapshot: BundleSnapshot, stamp: ExportStamp) -> tuple[list[LeadRow], bool]:
    """결과표 위의 줄과, 문서 줄을 접은 채로 열지."""
    asis, tobe = list_ready(snapshot, ASIS_SIDE), list_ready(snapshot, TOBE_SIDE)
    whole = ((1, _N_COLUMNS),)
    places = (*_ASIS_PLACES, *_TOBE_PLACES)
    documents = [
        _make_lead_row("document", (*_list_asis_texts(left), *_list_tobe_texts(right)), places, folds=True)
        for left, right in zip_longest(asis, tobe)
    ]
    note = f"{snapshot.code}   ·   Exported {format_kst(stamp.exported_at)} (KST)   ·   {stamp.exported_by}"
    rows = [
        _make_lead_row("title", (snapshot.title,), whole, scale=_TITLE_SCALE),
        _make_lead_row("note", (note,), whole),
        _make_lead_row("section", ("Documents",), whole),
        LeadRow(kind="band", cells=[
            LeadCell(text=f"As-is · {len(asis)}", column=1, span=4, tone="asis"), LeadCell(text=f"To-be · {len(tobe)}", column=5, span=5, tone="tobe"),
        ]),
        _make_lead_row("labels", (*_ASIS_LABELS, *_TOBE_LABELS), places, folds=True),
        *documents,
        LeadRow(kind="blank"),
        _make_lead_row("section", ("Restructuring",), whole),
    ]
    return rows, sum(row.lines for row in documents) > MAX_OPEN_LINES


def _add_document_details(info: Sheet, documents: Sheet) -> Sheet:
    """Info 아래에 문서마다의 나머지 값 — 머리 줄이 둘이라 고정하지 않는다."""
    head, *body = [[row.cells[column].text for column in _DETAIL_COLUMNS] for row in documents.rows]
    rows = [
        *info.rows, make_row("plain", [""]), make_row("plain", ["Documents"], bold=[1]), make_row("header", head),
        *(make_row("plain", texts).model_copy(update={"wrap": True}) for texts in body),
    ]
    return info.model_copy(update={"rows": rows, "widths": [*I_COLUMN_WIDTHS, *_DETAIL_WIDTHS], "freeze": None, "total_rows": len(rows)})


def build_file_sheets(sheets: Sequence[Sheet], snapshot: BundleSnapshot, stamp: ExportStamp) -> list[Sheet]:
    """미리보기의 시트 셋(Restructuring · Documents · Info) → 파일의 시트 둘."""
    result, documents, info = sheets
    lead, is_folded = build_lead(snapshot, stamp)
    footer = f"{snapshot.code}  {snapshot.title[:100]}"
    return [
        result.model_copy(update={"lead": lead, "is_lead_folded": is_folded, "print_footer": footer}),
        _add_document_details(info, documents).model_copy(update={"print_footer": footer}),
    ]
