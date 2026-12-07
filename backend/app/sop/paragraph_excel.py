"""문단 Excel(N16-R9) — As-is 문서의 줄을 한 줄씩 여덟 열로 내려받고, 같은 파일의 Group · Noise 칸만 되받아 묶음 열쇠와 잡음
표시를 한꺼번에 고친다(수백 줄을 화면에서 하나씩 옮기지 않고 Excel 거름 · 채우기로).

시트 짜기는 v1 `paragraph_excel.py`(태그 v1-final)의 다섯 열(Section No. · Text · Lang · Number note · Remark)을 옮기고 앞에
Line ID(잠금) · Group(지금 묶음 열쇠) · Noise(Y/N)를 더했다. Section No.는 `numbering.build_section_numbers`, 글 칸 쓰기는
`excel_export.write_text_cell`(시트 모델을 거쳐). 잡음 줄은 v1의 지운 줄처럼 회색 취소선이다.

되받은 파일은 openpyxl에 넘기기 전에 DOCX와 같은 ZIP 안전 검사(extract.docx_reader.open_safe_zip — 풀린 크기 · 항목 수 · 압축 비율)를
거치고, 읽는 양도 묶는다(시트 수 · 열 여덟 · 줄 수) — 풀면 수 GB가 되는 xlsx가 backend 메모리를 다 쓰지 못하게.

되받기는 글을 읽지 않는다 — 줄은 Line ID로 찾는다. 받은 뒤 그 문서를 손질했으면(파일 속성에 적어 둔 그 문서의 마지막 손질 id가
지금과 다르거나, 줄이 나뉘고 붙어 Line ID가 없거나 남으면) 받지 않고 다시 내려받게 한다(409 excel_lines_changed). 쓰기는 As-is
손질의 길(asis_edit.begin_edit · finish_edit)을 그대로 타서 문서마다 손질 기록 한 줄(op excel_import, 되돌리기 한 번)이 남는다.
"""

import asyncio
import json
import logging
import zipfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from io import BytesIO
from typing import Any

from openpyxl import load_workbook
from openpyxl.packaging.custom import StringProperty
from openpyxl.styles import Protection
from openpyxl.utils import get_column_letter
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.asis_edit import (
    READY_STATUS,
    clean_group_key,
    finish_edit,
    get_last_edit_id,
    load_asis_document,
    load_state,
    set_noise,
    sync_table_noise,
)
from app.sop.asis_groups import is_outside_flow, list_line_keys
from app.sop.constants import ASIS_SIDE, BULLET_SYMBOLS, GROUP_KEY_MAX, OUTSIDE_FLOW_PARTS
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.excel_export import build_export_file_name, clean_cell_text, make_workbook, save_workbook, split_cell_text
from app.sop.extract.docx_reader import open_safe_zip
from app.sop.extract.types import ExtractionRejected, ExtractLimits
from app.sop.ingest import MAX_COMPRESSION_RATIO, MAX_ZIP_ENTRIES
from app.sop.membership import lock_bundle
from app.sop.models import AsisGroup, AsisLine, Bundle, Document
from app.sop.numbering import NUMBER_TYPED, NUMBERED_KINDS, LevelRow, build_row_levels, build_section_numbers, get_content_start
from app.sop import sheet_model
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

PARAGRAPH_HEADERS = ("Line ID", "Group", "Noise", "Section No.", "Text", "Lang", "Number note", "Remark")
PARAGRAPH_WIDTHS = (9, 14, 7, 12, 90, 6, 18, 30)  # 글자 수 — 긴 글은 칸 안에서 접는다
ID_COLUMN, GROUP_COLUMN, NOISE_COLUMN = 1, 2, 3  # 되받기가 읽는 칸(1부터) — 머리 글로 다시 찾고, 못 찾으면 이 자리
_TEXT_COLUMN = PARAGRAPH_HEADERS.index("Text")
# 사람이 쓰지 않는 칸(사용자 결정 2026-12-07) — Line ID는 되받기 열쇠(잠금), Number note · Remark는 서버가 적는 정보라 되받기가 읽지 않는다.
# 파일에서는 숨긴 열(값은 그대로), 앱 안 미리보기에는 싣지 않는다
HIDDEN_HEADERS = ("Line ID", "Number note", "Remark")
PREVIEW_HEADERS = ("Group", "Section No.", "Text", "Lang")  # 배정 바닥 시트 As-is 문단 탭의 칸 — Noise도 가린다(잡음 줄은 줄째 뺀다)
_SHARED_HEADERS = ("Group", "Section No.", "Lang")  # 윗행과 같으면 미리보기가 병합된 듯 흐리게 그리는 칸(sheet_model.find_shared_cols) — Text는 견주지 않는다
NOISE_YES, NOISE_NO = "Y", "N"
_NOISE_WORDS = {"y": True, "yes": True, "true": True, "1": True, "n": False, "no": False, "false": False, "0": False}
EDIT_STAMP_PROP = "sopa.asis_edits"  # 파일 속성 이름 — 값은 {"<문서 id>": 그 문서의 마지막 손질 id(없으면 0)} JSON
FILE_NAME_TITLE = "Paragraphs"  # 파일 이름 = 묶음 코드 · Paragraphs · KST 시각
EVENT_DOWNLOAD = "asis.paragraph_excel"
MAX_EXCEL_BYTES = 20 * 1024 * 1024  # 되받는 파일 크기 상한 — 최악 문서(7,000줄)의 문단 Excel이 1MiB 안쪽이다
# 되받는 파일을 풀었을 때의 크기 상한(헤더 기준) — openpyxl은 공유 문자열을 통째로 메모리에 올린다. 최악 묶음의 문단 Excel은 수 MiB다
MAX_EXCEL_UNZIPPED_BYTES = 64 * 1024 * 1024
MAX_SHEET_ROWS = 200_000  # 되받을 때 시트마다 읽는 줄 수 상한 — 끝없이 긴 시트를 읽지 않는다
LINE_MARGIN = 100  # 묶음의 줄 수보다 이만큼 더 많은 Line ID가 나오면 읽기를 멈춘다(이 묶음의 파일이 아니다)
_UNSAFE_REASONS = ("unsafe_zip", "drm_protected")  # 같은 이름의 거절 코드로 알리는 까닭(그 밖에는 excel_unreadable)
FIGURE_MARKER = "[Figure]"
READ_FROM_TEXT_NOTE = "Read from text"  # 줄 글 앞 타자 번호를 번호로 읽었다(v1 문단 Excel의 번호 노트)
_LANG_LABELS = {"ko": "KO", "en": "EN"}  # 중립은 빈 칸
_NOISE_REMARKS = {"toc": "Noise — table of contents", "front": "Noise — front matter", "history": "Noise — revision history"}
HAND_NOISE_REMARK = "Noise — marked by hand"
_NUMBER_KINDS = {"cell": "cell_sentence"}  # v1 번호 칸 종류 이름(numbering.NUMBERED_KINDS)
_SHEET_NAME_LIMIT = 31  # Excel 시트 이름 최대 글자 수
_SHEET_NAME_FORBIDDEN = str.maketrans({char: "_" for char in "[]:*?/\\"})


@dataclass(frozen=True)
class ParagraphLine:
    """시트 한 줄이 될 As-is 줄 — group_key는 지금 묶음 열쇠(잡음 줄은 None)."""

    line_id: int
    kind: str
    lang: str
    text: str
    number: str | None
    number_hidden_len: int
    number_source: str | None
    is_noise: bool
    noise_kind: str | None
    group_key: str | None
    key_start: str | None = None
    key_pin: str | None = None
    edited: bool = False
    group_id: int | None = None  # 지금 묶음(asis_groups.id) — 미리보기 행 meta에만 싣는다


@dataclass(frozen=True)
class _SectionEntry:
    """섹션 번호 세기(numbering.SectionLine)의 줄 — v2에는 벗긴 표 덩이가 없어 blocks는 늘 비고 칸 번호도 없다."""

    lang: str
    number: str | None
    blocks: tuple[int, ...] = ()
    is_cell_number: bool = False


def is_exported_line(kind: str, part: str) -> bool:
    """문단 Excel에 싣는 줄인가 — 표 자리 줄(글 없음)과 머리말 · 꼬리말 · 각주 · 미주(묶음에 들 수 없는 줄)는 뺀다. 내려받기와
    되받기의 줄 대조가 같은 조건을 쓴다."""
    return kind != "table" and part not in OUTSIDE_FLOW_PARTS


def _format_section(section: str | None, number: str | None) -> str:
    """Section No. 칸 — 점 기호 줄은 물려받은 번호 뒤에 그 기호("5.1 •"), 번호가 없으면 기호만(v1)."""
    if number in BULLET_SYMBOLS:
        return f"{section} {number}" if section else str(number)
    return section or ""


def _build_remark(line: ParagraphLine) -> str:
    notes = []
    if line.is_noise:
        notes.append(_NOISE_REMARKS.get(line.noise_kind or "", HAND_NOISE_REMARK))
    if line.key_pin is not None:
        notes.append("Moved to group")
    elif line.key_start == "":
        notes.append("Not a group start")
    elif line.key_start is not None:
        notes.append("Group start")
    if line.edited:
        notes.append("Split or joined")
    return " / ".join(notes)


def _make_row(texts: Sequence[str], *, head: bool = False, line_id: int | None = None, indent: int = 0, struck: bool = False) -> SheetRow:
    cells = [SheetCell(text=clean_cell_text(text), head=head and bool(text)) for text in texts]
    if not head:
        cells[_TEXT_COLUMN] = cells[_TEXT_COLUMN].model_copy(update={"indent": indent, "faint": struck, "strike": struck})
        cells[ID_COLUMN - 1] = cells[ID_COLUMN - 1].model_copy(update={"numeric": bool(texts[ID_COLUMN - 1])})
    return SheetRow(kind="header" if head else "in_group", wrap=True, cells=cells, unit_id=line_id, deleted=struck)


def build_paragraph_sheet(
    lines: Sequence[ParagraphLine], name: str = "Sheet", *, columns: Sequence[str] = PARAGRAPH_HEADERS, skip_noise: bool = False
) -> Sheet:
    """문서 차례의 As-is 줄 → 문단 Excel 시트 모델(순수). 한 칸에 넘치는 글은 다음 줄 같은 열로 이어 쓴다 — 이어진 줄은 Line ID ·
    Group · Noise 칸이 비어 되받기가 건너뛴다. 잡음 줄은 번호 칸이 없어 번호까지 글이고 섹션 번호를 이어받지 않는다(v1).
    파일은 여덟 열 그대로, 앱 안 미리보기는 columns(PREVIEW_HEADERS)만 고르고 잡음 줄을 뺀다(skip_noise) — 줄 차례 · 들여쓰기 ·
    섹션 번호는 잡음 줄까지 센 파일과 같다. 행 meta(화면만)는 그 줄의 묶음과 윗행과 같은 칸(find_shared_cols, 시트 전체에서)."""
    picked = [PARAGRAPH_HEADERS.index(header) for header in columns]
    shared_columns = [at for at, column in enumerate(picked) if PARAGRAPH_HEADERS[column] in _SHARED_HEADERS]
    sections = build_section_numbers([
        _SectionEntry(lang=line.lang, number=None if line.is_noise else line.number) for line in lines
    ])
    levels = build_row_levels([
        LevelRow(
            label=(line.number or "") if not line.is_noise else "",
            has_cell=_NUMBER_KINDS.get(line.kind, line.kind) in NUMBERED_KINDS and not line.is_noise,
        )
        for line in lines
    ])
    rows = [_pick_cells(_make_row(PARAGRAPH_HEADERS, head=True), picked)]
    above: list[str] | None = None
    for line, section, level in zip(lines, sections, levels, strict=True):
        if skip_noise and line.is_noise:
            continue
        content = line.text if line.is_noise else line.text[get_content_start(line.text, line.number_hidden_len):]
        if line.kind == "figure":
            content = " ".join(part for part in (FIGURE_MARKER, content) if part)
        is_read_from_text = (
            not line.is_noise and line.number_source == NUMBER_TYPED and bool(line.number) and line.kind != "heading"
        )
        texts = [
            str(line.line_id), line.group_key or "", NOISE_YES if line.is_noise else NOISE_NO,
            "" if line.is_noise else _format_section(section, line.number), content,
            "" if line.is_noise else _LANG_LABELS.get(line.lang, ""),
            READ_FROM_TEXT_NOTE if is_read_from_text else "", _build_remark(line),
        ]
        chunks = split_cell_text(content)
        for part, chunk in enumerate(chunks):
            head = texts if part == 0 else ["", "", "", texts[3], "", texts[5], "", ""]
            row = _pick_cells(_make_row(
                [*head[:_TEXT_COLUMN], chunk, *head[_TEXT_COLUMN + 1:]], line_id=line.line_id, indent=level - 1,
                struck=line.is_noise,
            ), picked)
            shown = [cell.text for cell in row.cells]
            if line.group_id is not None:
                row = row.model_copy(update={"meta": RowMeta(
                    group_id=line.group_id, mapping_id=None, shared_cols=find_shared_cols(shown, above, shared_columns),
                )})
            rows.append(row)
            above = shown
    return Sheet(
        name=name, widths=[PARAGRAPH_WIDTHS[column] for column in picked], rows=rows, freeze="A2", filter_columns=len(picked),
        image_png=None, image_row=None, total_rows=len(rows), truncated=False,
    )


def _pick_cells(row: SheetRow, picked: Sequence[int]) -> SheetRow:
    if len(picked) == len(row.cells):
        return row
    return row.model_copy(update={"cells": [row.cells[column] for column in picked]})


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


def build_paragraph_file(sheets: Sequence[Sheet], stamp: Mapping[int, int]) -> bytes:
    """문단 Excel 시트들 → .xlsx 바이트. Line ID 열만 잠그고(다른 칸은 고치고 거르고 채울 수 있다) Group 칸은 글 서식으로 둔다 —
    "7.10"을 치면 숫자 7.1로 바뀌는 것을 막는다. 파일 속성에 문서마다의 마지막 손질 id를 적는다. 순수 계산이라 스레드에서 부른다."""
    workbook = make_workbook(WorkbookModel(file_name="", sheets=list(sheets) or [build_paragraph_sheet([])]))
    unlocked = Protection(locked=False)
    for sheet in workbook.worksheets:
        for row in sheet.iter_rows(min_row=2, min_col=GROUP_COLUMN, max_col=len(PARAGRAPH_HEADERS)):
            for cell in row:
                cell.protection = unlocked
                if cell.column == GROUP_COLUMN:
                    cell.number_format = "@"
        for header in HIDDEN_HEADERS:  # 숨긴 열 — 값 · Line ID 잠금은 그대로, 되받기는 머리 글로 열을 찾는다
            sheet.column_dimensions[get_column_letter(PARAGRAPH_HEADERS.index(header) + 1)].hidden = True
        sheet.protection.sheet = True
        # 잠근 시트에서도 거름 · 정렬 · 칸 서식은 열어 둔다(False = 막지 않음)
        sheet.protection.autoFilter = False
        sheet.protection.sort = False
        sheet.protection.formatCells = False
        sheet.protection.formatColumns = False
        sheet.protection.formatRows = False
    workbook.custom_doc_props.append(
        StringProperty(name=EDIT_STAMP_PROP, value=json.dumps({str(doc_id): edit_id for doc_id, edit_id in stamp.items()}))
    )
    return save_workbook(workbook)


# --- 내려받기 ---


async def _load_paragraph_lines(session: AsyncSession, document_id: int) -> list[ParagraphLine]:
    rows = await session.execute(
        select(
            AsisLine.id, AsisLine.kind, AsisLine.part, AsisLine.lang, AsisLine.text, AsisLine.number,
            AsisLine.number_hidden_len, AsisLine.number_source, AsisLine.is_noise, AsisLine.noise_kind, AsisLine.key_start,
            AsisLine.key_pin, AsisLine.edited_from, AsisGroup.key, AsisLine.group_id,
        )
        .outerjoin(AsisGroup, AsisGroup.id == AsisLine.group_id)
        .where(AsisLine.document_id == document_id)
        .order_by(AsisLine.order_index, AsisLine.id)
    )
    return [
        ParagraphLine(
            line_id=row.id, kind=row.kind, lang=row.lang, text=row.text, number=row.number,
            number_hidden_len=row.number_hidden_len, number_source=row.number_source, is_noise=row.is_noise,
            noise_kind=row.noise_kind, group_key=row.key, key_start=row.key_start, key_pin=row.key_pin,
            edited=bool(row.edited_from), group_id=row.group_id,
        )
        for row in rows if is_exported_line(row.kind, row.part)
    ]


async def create_paragraph_file(
    session: AsyncSession, bundle: Bundle, *, document_id: int | None, actor: str
) -> tuple[str, bytes]:
    """문단 Excel 파일 — (파일 이름, .xlsx 바이트). 문서 하나 또는 묶음의 읽은 As-is 문서 전부(문서마다 시트 하나, 시트 이름은 문서
    번호). 기록 한 줄을 더하고(revision은 그대로) 커밋은 부르는 쪽이 한다."""
    if document_id is not None:
        documents = [await load_asis_document(session, bundle, document_id)]
    else:
        documents = list(await session.scalars(
            select(Document)
            .where(Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
            .order_by(Document.id)
        ))
    sheets: list[Sheet] = []
    stamp: dict[int, int] = {}
    taken: set[str] = set()
    n_lines = 0
    for document in documents:
        lines = await _load_paragraph_lines(session, document.id)
        n_lines += len(lines)
        name = make_sheet_name(document.doc_no or document.title or f"Document {document.id}", taken)
        sheets.append(build_paragraph_sheet(lines, name))
        stamp[document.id] = await get_last_edit_id(session, document.id) or 0
    file_name = build_export_file_name(bundle.id, FILE_NAME_TITLE, now())
    data = await asyncio.to_thread(build_paragraph_file, sheets, stamp)
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_DOWNLOAD,
        payload={"documents": [document.id for document in documents], "lines": n_lines},
    )
    logger.info("paragraph excel: bundle=%d documents=%d lines=%d bytes=%d", bundle.id, len(documents), n_lines, len(data))
    return file_name, data


async def load_paragraph_preview(
    session: AsyncSession, bundle: Bundle, document_id: int, *, around_group_id: int | None = None
) -> PreviewSheetOut:
    """배정 바닥 시트 As-is 문단 탭(사용자 요청 2026-12-07) — 문서 하나의 문단 시트를 Export 미리보기와 같은 꼴로. 시트 짓기는 파일과 같은
    build_paragraph_sheet(칸은 PREVIEW_HEADERS, 잡음 줄 빼기), 앞 MAX_PREVIEW_ROWS행 또는 around_group_id 묶음 둘레의 창. 읽기만 — 기록 없음."""
    document = await load_asis_document(session, bundle, document_id)
    lines = await _load_paragraph_lines(session, document.id)
    sheet = build_paragraph_sheet(lines, document.doc_no or document.title or f"Document {document.id}", columns=PREVIEW_HEADERS, skip_noise=True)
    return build_preview_sheet(sheet, sheet_model.MAX_PREVIEW_ROWS, around_group_id)  # 부를 때 읽는다 - 시험이 상한을 줄여 창을 본다


# --- 되받기 ---


@dataclass(frozen=True)
class FileRow:
    line_id: int
    group: str  # 빈 글이면 "흐름을 따름"
    noise: bool | None  # 칸이 비었거나 알 수 없는 글이면 None(그대로 둔다)


@dataclass(frozen=True)
class ParsedFile:
    stamp: dict[int, int] | None  # 파일 속성의 문서 → 마지막 손질 id, 속성이 없으면 None(Line ID로만 대조한다)
    rows: list[FileRow]


class ExcelUnreadableError(Exception):
    """되받은 파일을 문단 Excel로 읽지 못했다 — reason은 화면 문구의 갈래."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def read_cell_text(value: object) -> str:
    """칸 값 → 글. 숫자로 바뀐 칸(7.2)도 글로 읽는다 — 정답표 씨앗 읽기(seed_sheet)도 쓴다."""
    if value is None:
        return ""
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else f"{value:.10g}"
    return str(value).strip()


def _read_line_id(value: object) -> int | None:
    text = read_cell_text(value)
    return int(text) if text.isascii() and text.isdigit() and len(text) <= 10 else None


def check_excel_zip(data: bytes) -> None:
    """되받은 파일을 풀어도 되는지 — DOCX 업로드와 같은 검사(항목 수 · 풀린 크기 · 압축 비율 · 경로)에 xlsx의 풀린 크기 상한을
    넣는다. 안 되면 ExcelUnreadableError(unsafe_zip · drm_protected · not_xlsx). 헤더만 읽는다(풀지 않는다)."""
    limits = ExtractLimits(
        max_unzipped_bytes=MAX_EXCEL_UNZIPPED_BYTES, max_zip_entries=MAX_ZIP_ENTRIES,
        max_compression_ratio=MAX_COMPRESSION_RATIO, max_chars=0,
    )
    try:
        open_safe_zip(data, limits).close()
    except ExtractionRejected as error:
        raise ExcelUnreadableError(error.code if error.code in _UNSAFE_REASONS else "not_xlsx") from error


def read_paragraph_file(data: bytes, *, max_sheets: int | None = None, max_lines: int | None = None) -> ParsedFile:
    """되받은 .xlsx에서 줄마다 (Line ID, Group, Noise)만 읽는다 — 글은 읽지 않는다. 같은 Line ID가 또 나오면 첫 줄만 쓴다.
    읽지 못하면 ExcelUnreadableError. 순수 계산이라 스레드에서 부른다.

    openpyxl에 넘기기 전에 ZIP 안전 검사를 한다(check_excel_zip). 읽는 양도 묶는다: 앞 max_sheets 시트만(내려받은 파일은 문서마다
    시트 하나), 앞 여덟 열만, Line ID가 max_lines를 넘으면 멈춘다(too_many_lines)."""
    check_excel_zip(data)
    try:
        workbook = load_workbook(BytesIO(data), read_only=True, data_only=True)
    except (zipfile.BadZipFile, KeyError, ValueError, OSError) as error:
        raise ExcelUnreadableError("not_xlsx") from error
    try:
        stamp: dict[int, int] | None = None
        for prop in workbook.custom_doc_props.props:
            if prop.name == EDIT_STAMP_PROP:
                try:
                    stamp = {int(doc_id): int(edit_id) for doc_id, edit_id in json.loads(prop.value).items()}
                except (TypeError, ValueError, AttributeError) as error:
                    raise ExcelUnreadableError("bad_stamp") from error
        rows: dict[int, FileRow] = {}
        for sheet in workbook.worksheets[:max_sheets]:
            columns = {"line id": ID_COLUMN, "group": GROUP_COLUMN, "noise": NOISE_COLUMN}
            rows_read = sheet.iter_rows(max_row=MAX_SHEET_ROWS, max_col=len(PARAGRAPH_HEADERS), values_only=True)
            for index, values in enumerate(rows_read):
                if index == 0:
                    found = {read_cell_text(value).lower(): column for column, value in enumerate(values, start=1)}
                    if not all(name in found for name in columns):
                        raise ExcelUnreadableError("no_columns")
                    columns = {name: found[name] for name in columns}
                    continue

                def cell(name: str, values: Sequence[object] = values, columns: Mapping[str, int] = columns) -> object:
                    return values[columns[name] - 1] if columns[name] - 1 < len(values) else None

                line_id = _read_line_id(cell("line id"))
                if line_id is None or line_id in rows:
                    continue
                group = " ".join(read_cell_text(cell("group")).split())
                if len(group) > GROUP_KEY_MAX:
                    raise ExcelUnreadableError("group_too_long")
                rows[line_id] = FileRow(
                    line_id=line_id, group=group, noise=_NOISE_WORDS.get(read_cell_text(cell("noise")).lower()),
                )
                if max_lines is not None and len(rows) > max_lines:
                    raise ExcelUnreadableError("too_many_lines")
        return ParsedFile(stamp=stamp, rows=list(rows.values()))
    finally:
        workbook.close()


async def import_paragraph_file(
    session: AsyncSession, bundle: Bundle, data: bytes, *, revision: int | None, apply: bool, actor: str
) -> dict[str, Any]:
    """문단 Excel 되받기 — apply가 거짓이면 써 본 뒤 무엇이 바뀌는지만 세어 돌려주고(부르는 쪽이 물린다), 참이면 쓴다.

    문서마다: 잡음 표시를 먼저 고치고, 고정(key_pin)을 뺀 흐름 열쇠와 Group 칸을 견주어 다르면 그 값으로 고정하고 같으면(또는 칸이
    비었으면) 고정을 푼다. 줄의 key_start · 글은 건드리지 않는다. 받은 뒤 손질한 문서가 하나라도 있으면 아무것도 쓰지 않는다.
    """
    if len(data) > MAX_EXCEL_BYTES:
        raise_rule(413, "too_large", max_bytes=MAX_EXCEL_BYTES)
    # 이 묶음에서 나올 수 있는 시트 · 줄 수만큼만 읽는다
    n_documents, n_lines = (await session.execute(
        select(func.count(func.distinct(Document.id)), func.count(AsisLine.id))
        .select_from(Document).outerjoin(AsisLine, AsisLine.document_id == Document.id)
        .where(Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
    )).one()
    try:
        parsed = await asyncio.to_thread(
            read_paragraph_file, data, max_sheets=max(n_documents, 1), max_lines=n_lines + LINE_MARGIN
        )
    except ExcelUnreadableError as error:
        if error.reason == "unsafe_zip":
            raise_rule(422, "unsafe_zip")
        if error.reason == "drm_protected":
            raise_rule(422, "drm_protected")
        raise_rule(422, "excel_unreadable", reason=error.reason)
    await lock_bundle(session, bundle)
    if revision is not None:
        check_revision("bundle", bundle.id, revision, bundle.revision)
    wanted = {row.line_id: row for row in parsed.rows}
    if not wanted:
        raise_rule(422, "excel_unreadable", reason="no_lines")
    owners = dict((await session.execute(
        select(AsisLine.id, AsisLine.document_id)
        .join(Document, Document.id == AsisLine.document_id)
        .where(
            AsisLine.id.in_(wanted), Document.bundle_id == bundle.id, Document.side == ASIS_SIDE,
            Document.status == READY_STATUS,
        )
    )).tuples().all())
    if len(owners) != len(wanted):
        # 이 묶음에 없는 Line ID — 내려받은 뒤 줄이 붙어 사라졌거나 다른 묶음의 파일이다
        raise_rule(409, "excel_lines_changed", missing=len(wanted) - len(owners))
    summaries = []
    for document_id in sorted(set(owners.values())):
        document = await load_asis_document(session, bundle, document_id)
        state = await load_state(session, bundle, document, actor)
        in_file = {line_id for line_id, owner in owners.items() if owner == document_id}
        exported = {line.id for line in state.lines if is_exported_line(line.kind, line.part)}
        last_edit_id = await get_last_edit_id(session, document_id) or 0
        is_stale = parsed.stamp is not None and parsed.stamp.get(document_id) != last_edit_id
        if is_stale or in_file != exported:
            raise_rule(409, "excel_lines_changed", document_id=document_id)
        ids = [line.id for line in state.lines]
        before = dict(zip(ids, list_line_keys(state.lines), strict=True))
        noisy = [
            line for line in state.lines
            if (row := wanted.get(line.id)) is not None and row.noise is not None and set_noise(state, line, row.noise)
        ]
        n_noise = len(noisy)
        sync_table_noise(state, {line.table_index for line in noisy})
        flow = dict(zip(ids, list_line_keys(state.lines, without_pins=True), strict=True))
        for line in state.lines:
            row = wanted.get(line.id)
            if row is None or is_outside_flow(line):
                continue
            pin = None if row.group in ("", flow[line.id]) else clean_group_key(row.group)
            if line.key_pin != pin:
                state.touch(line)
                line.key_pin = pin
        after = dict(zip(ids, list_line_keys(state.lines), strict=True))
        result = await finish_edit(state, "excel_import", confirm=apply, with_hidden=False)
        summaries.append({
            "document_id": document_id, "doc_no": document.doc_no, "title": document.title,
            "changed_lines": sum(1 for line_id in ids if before[line_id] != after[line_id]), "noise_lines": n_noise,
            "new_groups": len({key for key in after.values() if key is not None} - set(before.values())),
            "vanishing_groups": len({key for key in before.values() if key is not None} - set(after.values())),
            "vanishing_with_mappings": len(result["moved_mappings"]), "moved_mappings": result["moved_mappings"],
        })
    return {"applied": apply, "revision": bundle.revision, "documents": summaries}
