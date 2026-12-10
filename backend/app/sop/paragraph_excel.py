"""문단 Excel — 한 문서(또는 한 쪽의 읽은 문서 전부)의 줄을 문단 차례대로 내려받고, 같은 시트를 앱 안 바닥 시트 문단 탭이 읽기만 한다. As-is ·
To-be 두 쪽이 같은 함수 · 같은 열이다(한 문단 모델 §7). 되받기는 없다 — 문단은 앱 안 문단 조작으로만 고친다(§10).

열: Paragraph(문서 안 문단 차례) · Section No.(문단 label, 번호 없는 문단은 빈칸) · Text(번호를 뗀 줄 글, 들여쓰기는 문단 level) · Lang · Hidden(Y/N).
숨은 줄은 회색 취소선이다. 문단 제목 · 대표 줄 · 숨김 판정은 paragraph_store가 읽을 때 셈한 값을 그대로 쓴다(G15). 파일 이름은 묶음 코드 · Paragraphs ·
KST 시각, 시트 이름은 문서 번호다. 파일 내려받기는 `bundle_events`에 한 줄을 남긴다(revision은 그대로).
"""

import asyncio
import logging
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.constants import BULLET_SYMBOLS, OUTSIDE_FLOW_PARTS
from app.sop.errors import raise_rule
from app.sop.events import record_event
from app.sop.excel_export import build_export_file_name, clean_cell_text, make_workbook, save_workbook, split_cell_text
from app.sop.models import Bundle, Document
from app.sop.numbering import get_content_start
from app.sop import sheet_model
from app.sop.paragraph_store import DocumentParagraphs, load_side
from app.sop.sheet_model import (
    PreviewSheetOut,
    RowMeta,
    Sheet,
    SheetCell,
    SheetRow,
    WorkbookModel,
    build_preview_sheet,
    find_shared_cols,
)

logger = logging.getLogger(__name__)

PARAGRAPH_HEADERS = ("Paragraph", "Section No.", "Text", "Lang", "Hidden")
PARAGRAPH_WIDTHS = (10, 14, 90, 6, 8)  # 글자 수 — 긴 글은 칸 안에서 접는다
_TEXT_COLUMN = PARAGRAPH_HEADERS.index("Text")
PREVIEW_HEADERS = ("Paragraph", "Section No.", "Text", "Lang")  # 배정 바닥 시트 문단 탭의 칸 — 숨은 줄은 줄째 뺀다(Hidden 칸도 뺀다)
_SHARED_HEADERS = ("Paragraph", "Section No.", "Lang")  # 윗행과 같으면 미리보기가 병합된 듯 흐리게 그리는 칸(sheet_model.find_shared_cols) — Text는 견주지 않는다
HIDDEN_YES, HIDDEN_NO = "Y", "N"
FILE_NAME_TITLE = "Paragraphs"  # 파일 이름 = 묶음 코드 · Paragraphs · KST 시각
EVENT_DOWNLOAD = "paragraph_excel"
FIGURE_MARKER = "[Figure]"
_LANG_LABELS = {"ko": "KO", "en": "EN"}  # 중립은 빈 칸
_SHEET_NAME_LIMIT = 31  # Excel 시트 이름 최대 글자 수
_SHEET_NAME_FORBIDDEN = str.maketrans({char: "_" for char in "[]:*?/\\"})


@dataclass(frozen=True)
class ParagraphLine:
    """시트 한 줄이 될 줄 — 문단의 차례 · 번호 · 들여쓰기 단계를 함께 든다."""

    line_id: int
    paragraph_id: int
    paragraph_no: int  # 문서 안 문단 차례(1부터)
    label: str
    level: int
    kind: str
    lang: str
    text: str
    number: str | None
    number_hidden_len: int
    hidden: bool


def is_exported_line(kind: str, part: str) -> bool:
    """문단 Excel에 싣는 줄인가 — 표 자리 줄(글 없음)과 머리말 · 꼬리말 · 각주 · 미주는 뺀다."""
    return kind != "table" and part not in OUTSIDE_FLOW_PARTS


def _format_section(label: str, number: str | None) -> str:
    """Section No. 칸 — 문단 label, 점 기호 줄은 label 뒤에 그 기호("5.1 •")."""
    if number in BULLET_SYMBOLS:
        return f"{label} {number}" if label else str(number)
    return label


def list_paragraph_lines(view: DocumentParagraphs) -> list[ParagraphLine]:
    """한 문서의 줄을 문단 차례로(줄은 문서 차례 그대로) — 표 자리 줄 · 문서 흐름 밖 줄은 뺀다. 문단 label · level은 문단 행의 값이다."""
    paragraphs = {item.id: (at + 1, item) for at, item in enumerate(view.paragraphs)}
    return [
        ParagraphLine(
            line_id=line.id, paragraph_id=line.paragraph_id, paragraph_no=paragraphs[line.paragraph_id][0],
            label=paragraphs[line.paragraph_id][1].label, level=paragraphs[line.paragraph_id][1].level, kind=line.kind,
            lang=line.lang, text=line.text, number=line.number, number_hidden_len=line.number_hidden_len, hidden=line.hidden,
        )
        for line in view.lines if is_exported_line(line.kind, line.part)
    ]


def _make_row(texts: Sequence[str], *, head: bool = False, line_id: int | None = None, indent: int = 0, struck: bool = False) -> SheetRow:
    cells = [SheetCell(text=clean_cell_text(text), head=head and bool(text)) for text in texts]
    if not head:
        cells[_TEXT_COLUMN] = cells[_TEXT_COLUMN].model_copy(update={"indent": indent, "faint": struck, "strike": struck})
    return SheetRow(kind="header" if head else "in_group", wrap=True, cells=cells, unit_id=line_id, deleted=struck)


def _pick_cells(row: SheetRow, picked: Sequence[int]) -> SheetRow:
    if len(picked) == len(row.cells):
        return row
    return row.model_copy(update={"cells": [row.cells[column] for column in picked]})


def build_paragraph_sheet(
    lines: Sequence[ParagraphLine], name: str = "Sheet", *, columns: Sequence[str] = PARAGRAPH_HEADERS, skip_hidden: bool = False
) -> Sheet:
    """문서 차례의 줄 → 문단 Excel 시트 모델(순수). 한 칸에 넘치는 글은 다음 줄 같은 열로 이어 쓴다. 파일은 다섯 열 그대로, 앱 안 미리보기는
    columns(PREVIEW_HEADERS)만 고르고 숨은 줄을 뺀다(skip_hidden). 행 meta(화면만)는 그 줄의 문단과 윗행과 같은 칸(find_shared_cols, 시트 전체에서)."""
    picked = [PARAGRAPH_HEADERS.index(header) for header in columns]
    shared_columns = [at for at, column in enumerate(picked) if PARAGRAPH_HEADERS[column] in _SHARED_HEADERS]
    rows = [_pick_cells(_make_row(PARAGRAPH_HEADERS, head=True), picked)]
    above: list[str] | None = None
    for line in lines:
        if skip_hidden and line.hidden:
            continue
        content = line.text[get_content_start(line.text, line.number_hidden_len):]
        if line.kind == "figure":
            content = " ".join(part for part in (FIGURE_MARKER, content) if part)
        texts = [
            str(line.paragraph_no), _format_section(line.label, line.number), content, _LANG_LABELS.get(line.lang, ""),
            HIDDEN_YES if line.hidden else HIDDEN_NO,
        ]
        for part, chunk in enumerate(split_cell_text(content)):
            head = texts if part == 0 else ["", "", "", texts[3], ""]
            row = _pick_cells(_make_row(
                [*head[:_TEXT_COLUMN], chunk, *head[_TEXT_COLUMN + 1:]], line_id=line.line_id, indent=line.level - 1, struck=line.hidden,
            ), picked)
            shown = [cell.text for cell in row.cells]
            row = row.model_copy(update={"meta": RowMeta(
                paragraph_id=line.paragraph_id, mapping_id=None, shared_cols=find_shared_cols(shown, above, shared_columns),
            )})
            rows.append(row)
            above = shown
    return Sheet(
        name=name, widths=[PARAGRAPH_WIDTHS[column] for column in picked], rows=rows, freeze="A2", filter_columns=len(picked),
        image_png=None, image_row=None, total_rows=len(rows), truncated=False,
    )


def make_sheet_name(name: str, taken: set[str]) -> str:
    """시트 이름 — 못 쓰는 글자는 `_`, 31자까지, 겹치면 ` (2)`… 를 붙인다. 고른 이름을 taken에 더한다(v1)."""
    base = (name.translate(_SHEET_NAME_FORBIDDEN).strip() or "Sheet")[:_SHEET_NAME_LIMIT]
    candidate, number = base, 2
    while candidate.lower() in taken:
        suffix = f" ({number})"
        candidate = base[: _SHEET_NAME_LIMIT - len(suffix)] + suffix
        number += 1
    taken.add(candidate.lower())
    return candidate


def build_paragraph_file(sheets: Sequence[Sheet]) -> bytes:
    """문단 Excel 시트들 → .xlsx 바이트(되받지 않으니 잠금 · 숨긴 열이 없다). 순수 계산이라 스레드에서 부른다."""
    return save_workbook(make_workbook(WorkbookModel(file_name="", sheets=list(sheets) or [build_paragraph_sheet([])])))


# --- 읽기 ---


async def _load_views(session: AsyncSession, bundle: Bundle, side: str, document_id: int | None) -> list[DocumentParagraphs]:
    """그 쪽의 읽은 문서(올린 차례) — document_id가 있으면 그 문서 하나, 이 묶음 그 쪽의 읽은 문서가 아니면 404 document_not_found."""
    views = await load_side(session, bundle.id, side)
    if document_id is None:
        return views
    found = [view for view in views if view.document_id == document_id]
    if not found:
        raise_rule(404, "document_not_found")
    return found


async def create_paragraph_file(
    session: AsyncSession, bundle: Bundle, *, side: str, document_id: int | None, actor: str
) -> tuple[str, bytes]:
    """문단 Excel 파일 — (파일 이름, .xlsx 바이트). 문서 하나 또는 그 쪽의 읽은 문서 전부(문서마다 시트 하나, 시트 이름은 문서 번호). 기록 한
    줄을 더하고(revision은 그대로) 커밋은 부르는 쪽이 한다."""
    views = await _load_views(session, bundle, side, document_id)
    names = {
        row.id: row.doc_no or row.title or f"Document {row.id}"
        for row in await session.execute(select(Document.id, Document.doc_no, Document.title).where(Document.id.in_([v.document_id for v in views])))
    } if views else {}
    sheets: list[Sheet] = []
    taken: set[str] = set()
    n_lines = 0
    for view in views:
        lines = list_paragraph_lines(view)
        n_lines += len(lines)
        sheets.append(build_paragraph_sheet(lines, make_sheet_name(names[view.document_id], taken)))
    file_name = build_export_file_name(bundle.id, FILE_NAME_TITLE, now())
    data = await asyncio.to_thread(build_paragraph_file, sheets)
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_DOWNLOAD,
        payload={"side": side, "documents": [view.document_id for view in views], "lines": n_lines},
    )
    logger.info("paragraph excel: bundle=%d side=%s documents=%d lines=%d bytes=%d", bundle.id, side, len(views), n_lines, len(data))
    return file_name, data


async def load_paragraph_preview(
    session: AsyncSession, bundle: Bundle, side: str, document_id: int, *, around_paragraph_id: int | None = None
) -> PreviewSheetOut:
    """배정 바닥 시트 문단 탭 — 문서 하나의 문단 시트를 Export 미리보기와 같은 꼴로(두 쪽 같다). 시트 짓기는 파일과 같은 build_paragraph_sheet(칸은
    PREVIEW_HEADERS, 숨은 줄 빼기), 앞 MAX_PREVIEW_ROWS행 또는 around_paragraph_id 문단 둘레의 창. 읽기만 — 기록 없음."""
    (view,) = await _load_views(session, bundle, side, document_id)
    document = await session.get(Document, view.document_id)
    name = (document.doc_no or document.title) if document is not None else ""
    sheet = build_paragraph_sheet(list_paragraph_lines(view), name or f"Document {view.document_id}", columns=PREVIEW_HEADERS, skip_hidden=True)
    return build_preview_sheet(sheet, sheet_model.MAX_PREVIEW_ROWS, around_paragraph_id)  # 부를 때 읽는다 - 시험이 상한을 줄여 창을 본다
