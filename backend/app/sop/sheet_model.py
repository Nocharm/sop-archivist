"""Excel 시트 모델 — 시트마다 열 머리·폭과 줄마다 칸 글·줄 종류·흐림·기울임을 한 번 지어 xlsx와 미리보기 JSON이 함께 쓴다 (제품 명세 §7.14 시트 모델).

계산은 app/sop/outputs.py가 끝냈고 여기서는 그 결과를 칸 글로 옮긴다. 시스템 표시 값은 영어 한 벌이다(Excel·미리보기는 늘 en).
32,767자 나누기도 여기서 해 미리보기와 파일이 같은 줄이 된다. xlsx 쓰기는 excel_export.build_workbook.
첫 시트 Restructuring은 T/F 첨부 양식의 9열이고(F11), 사람이 문서에서 확인할 수 없는 시스템 값(Unit ID · 파싱 자리 · 상태 · 확정한 사람 …)은
같은 줄을 같은 자리에 싣는 Tracking 시트로 갔다. 미리보기 전용 값(fit_widths·bands·column_keys, 줄의 unit_id·meta·toc·noise, 칸의 tone)은
화면만 읽고 xlsx에는 쓰지 않는다.
"""

import base64
import math
from collections.abc import Collection, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from dataclasses import field as dataclass_field
from typing import Literal

from pydantic import BaseModel

from app.equis.view import EquisOut
from app.sop.captions import join_caption_texts
from app.sop.constants import BULLET_SYMBOLS, NUMBER_BULLET, NUMBER_NOTE
from app.sop.excel_export import ExportMeta, build_export_file_name, clean_cell_text, format_kst, split_cell_text
from app.sop.flow_image import draw_flow_png
from app.sop.output_labels import FIGURE_MARKER, LABELS
from app.sop.outputs import (
    HEADING_EXCLUDED,
    STATUS_DELETED,
    ARow,
    CItem,
    DestStep,
    FlowNode,
    LocationOut,
    build_output_a,
    build_output_b,
    build_output_c,
    build_summary,
    get_bullet_depths,
    get_step_lang_rank,
)
from app.sop.snapshot import BundleSnapshot
from app.sop.status import EXCLUDED_STATUS, ROW_STATUS_ORDER, pick_row_status

RowKind = Literal["status", "header", "group_start", "in_group", "doc", "section", "plain"]
CellTone = Literal["ok", "ai", "del", "un"]  # 상태 칩 색 — 확정·AI 제안·삭제(흐림)·미배정
BandTone = Literal["asis", "tobe", "decision", "tracking"]

SHEET_RESTRUCTURING, SHEET_TRACKING, SHEET_FLOW, SHEET_NEW_DOCS, SHEET_INFO, SHEET_DOCUMENTS = (
    "Restructuring", "Tracking", "B Flow", "C New documents", "Info", "Documents",
)
# 통합 문서의 시트 차례 — 시트를 찾을 때는 자리(index)가 아니라 위 이름 상수로
SHEET_NAMES = (SHEET_RESTRUCTURING, SHEET_TRACKING, SHEET_FLOW, SHEET_NEW_DOCS, SHEET_INFO, SHEET_DOCUMENTS)
SHOW_C_SHEET = False  # 새 문서를 만드는 쪽을 숨긴 동안 C 시트를 뺀다(쪼개기 먼저 설계 §14). 짓는 코드는 남기고 시험이 켠다
# Restructuring — T/F 첨부 양식의 9열(F11-R1): As-is 넷 · To-be 다섯. 두 "Step No."는 띠(R_BANDS)가 가른다(띠는 화면만 — 파일은 머리 한 줄)
R_HEADERS = (
    "SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification",
)
R_COLUMN_WIDTHS = (14, 8, 16, 60, 16, 30, 20, 26, 40)
# 미리보기 전용 — 아래 셋(R_PREVIEW_WIDTHS·R_BANDS·R_COLUMN_KEYS)과 T_COLUMN_KEYS는 시트 보기 화면만 읽는다.
# xlsx(excel_export)는 쓰지 않아 파일 모양은 그대로다(제품 명세 §7.14 시트 모델).
# 폭에 맞춘 한 장의 열 비율 — 글 칸(Simple Description · Justification)에 폭을 몰아 준다
R_PREVIEW_WIDTHS = (64, 34, 76, 330, 72, 120, 92, 110, 170)
# 머리 위 열 무리 띠 — (라벨, 열 수, 색 갈래). 열 수의 합은 R_HEADERS 길이와 같다
R_BANDS = (("As-is", 4, "asis"), ("To-be", 5, "tobe"))
# 열의 뜻(R_HEADERS 순서) — 화면이 머리 글을 읽지 않고 확정 전 값·접힌 줄·상태 칩을 놓을 열을 찾는다
R_COLUMN_KEYS = (
    "sop_no", "version", "step_no", "description", "doc_no", "title", "to_step_no", "change", "justification",
)
R_STEP_COLUMN = 3  # As-is Step No.(1부터) — 이어진 줄의 이어짐 표시가 들어가는 칸
R_DESCRIPTION_COLUMN = 4  # Simple Description — 확정 삭제 줄에 취소선을 긋는 칸
# 묶음 안에서 바로 윗줄과 같으면 흐리게 쓰는 칸(제품 명세 §7.13 줄 규칙 (5)) — As-is 넷 · Doc No. · Title · Justification.
# 한 줄이 여러 곳으로 가면 As-is가 행마다 되풀이되고 둘째 행부터 흐리다. To-be Step No. · Change summary는 행마다 제 값이다
R_SHARED_COLUMNS = (1, 2, 3, 4, 5, 6, 9)
# Tracking — 첫 시트와 같은 줄을 같은 자리에 싣는 시스템 열(F11-R8). Row는 의미 묶음 번호
T_HEADERS = (
    "Row", "Unit ID", "Location", "AI suggestion", "Status", "Confirmed by", "Confirmed at", "Group ID", "Checks",
)
T_COLUMN_WIDTHS = (8, 16, 30, 40, 14, 24, 18, 14, 40)
T_COLUMN_KEYS = (
    "row", "unit_id", "location", "ai_suggestion", "status", "confirmed_by", "confirmed_at", "group_id", "checks",
)
T_ROW_COLUMN = 1
T_UNIT_COLUMN = 2  # Unit ID — 이어진 줄의 이어짐 표시가 들어가는 칸
T_AI_COLUMN = 4  # 보낸 새 문장이 주석 줄이면 기울여 쓰는 칸
T_STATUS_COLUMN = 5  # Status — 칩 색(tone)을 싣는 칸
T_SHARED_COLUMNS = (1, 2, 3, 8)  # Row · Unit ID · Location · Group ID
# 두 시트의 칸 글을 한 줄로 이은 것(R 9칸 뒤 T 9칸, 1부터)에서 — 이어진 줄의 이어짐 표시 칸, 이어진 줄에도 되풀이하는 칸
_CONTINUED_COLUMNS = (R_STEP_COLUMN, len(R_HEADERS) + T_UNIT_COLUMN)
_REPEATED_COLUMNS = (1, 2, 5, 6, 9, len(R_HEADERS) + T_ROW_COLUMN, len(R_HEADERS) + 8)
WHOLE_TABLE_NOTE = "whole table"  # 표째로 이은 표의 Change summary 덧말(F4-R5)
CHANGED_CELLS_NOTE = "cells changed: {n}"  # 그 표가 '수정'일 때 글이 바뀐 칸 수
CHANGE_JOINER = " · "  # 한 행에 든 변경 종류가 여럿일 때(짝의 두 언어가 서로 다르게 바뀜)
C_HEADERS = (
    "Document", "Slot", "No.", "Item", "Table cell", "Cell position", "Unit ID", "AI-suggested sentence", "Change type",
    "Status", "Old units", "Differs from standard", "Moved to", "Reason",
)
# 결과물 C — 문서·칸·항목·표 칸이 들여쓰기 열이고 나머지는 항목의 세부다(0부터). 번호 열은 칸·항목의 섹션 번호(outputs가 센 값)
# 표준과 다름(C_DEVIATION)은 칸 줄에만 — 표준과 다른 SOP 절(사용자 항목·이름을 바꾼 표준 항목)의 사유
(
    C_DOC, C_SECTION, C_NUMBER, C_ITEM, C_CELL, C_POSITION, C_ID, C_AI, C_CHANGE, C_STATUS, C_SOURCE, C_DEVIATION, C_MOVE,
    C_REASON,
) = range(14)
C_COLUMN_WIDTHS = (34, 30, 12, 50, 40, 12, 14, 40, 14, 10, 30, 30, 18, 30)
B_COLUMN_WIDTHS = (34, 12)  # 이름·건수, 그 뒤로 보낸 곳마다 B_DEST_WIDTH
B_DEST_WIDTH = 18
INFO_COLUMN_WIDTHS = (24, 60)
# 문서 목록 시트 — 묶음의 옛 문서와 새 문서, 그리고 그 번호의 EQUIS 값(꺼져 있거나 묻지 않는 번호면 EQUIS 칸은 빈다)
DOC_HEADERS = (
    "Side", "Doc no.", "Title", "Uploaded ver.", "EQUIS", "Current no.", "Current ver.", "Effective date", "Owning dept.",
    "EQUIS link",
)
DOC_COLUMN_WIDTHS = (8, 20, 50, 14, 30, 20, 20, 14, 26, 50)
# EQUIS 판정 이유의 시트 글 — 화면의 상태 글자와 같이 영어다
_EQUIS_REASONS = {
    "old_number": "Old number", "retired": "Retired", "version_mismatch": "Not the current version",
    "newer_authorized": "Newer version authorized", "no_current": "No current version",
}
# 시트마다 미리보기 줄 상한(제품 명세 §7.14 시트 모델) — 파일에는 전체를 싣는다. 2026-11-13 극단 시드 W1(A 1,558줄·C 2,304줄)에서 잰 값:
# 500이면 응답 3.6MB(그중 B 흐름도 PNG 1.6MB는 상한과 무관)·서버 0.8초·창을 눌러 시트가 보일 때까지 1.9초.
# 상한이 없으면 약 8.3MB, 300이면 2.9MB — 500줄이면 모양 확인에 넉넉하고 크기도 받을 만해 그대로 둔다
MAX_PREVIEW_ROWS = 500

STATUS_LINE = "Status: {status}"
BUNDLE_STATUSES = {"in_progress": "In progress", "in_review": "Awaiting review", "done": "Review complete"}
SUMMARY_NAMES = (
    "Old rows", "Assigned", "No destination", "Duplicate assignments", "Deleted", "Moved", "New", "Translated",
    "Confirmed rate", "Single language",
)
# 저절로 삭제된 줄 수(요약 칸 → 이름) — 그런 줄이 있는 묶음에만 싣는다
NOISE_SUMMARY_NAMES = {
    "toc_deleted": "Contents · auto-deleted", "front_deleted": "Front matter · auto-deleted",
    "history_deleted": "Change history · auto-deleted",
}
UNWRAPPED_SUMMARY_NAME = "Lines from unwrapped tables"  # 풀린 표에서 온 줄 수(summary.unwrapped_rows) — 그런 줄이 있을 때만 싣는다
INFO_NAMES = (
    "Bundle title", "Status", "Created by", "Created at (KST)", "Exported by", "Exported at (KST)", "Guideline version",
    "Synthetic data",
)
_LABELS = LABELS["en"]
PLACE_JOINER = " · "  # 위치 칸 조각 사이(outputs._format_place와 같다)
_MARKERS = {"table": "[Table]", "figure": FIGURE_MARKER}  # 확정한 캡션 글이 없는 표·그림 줄에만
_CAPTION_POSITION = "Caption"  # 캡션 줄의 Cell position 칸 — 칸 줄의 "R 1 C 1" 자리
_NO_WRAP_KINDS = ("status", "plain")  # 상태 줄·제목·이름 칸은 옆 칸으로 넘쳐 보이게 접지 않는다
# 상태 코드 → 칩 색. 보류(on_hold)는 명세가 색을 정하지 않아 칩 없이 글로 남고, "del"은 Status가 Deleted로 적히는 줄(저절로 삭제된 줄)
_STATUS_TONES: dict[str, CellTone] = {"confirmed": "ok", "ai_suggested": "ai", "unassigned": "un", "deleted": "del"}
SETTLED_STATUSES = ("confirmed", STATUS_DELETED)  # 끝난 줄 — 그 밖(AI 제안 · 보류 · 미배정)의 보낸 곳은 확정 전이다


class SheetCell(BaseModel):
    """칸 하나 — 미리보기와 xlsx가 이 값만 보고 그린다(모양을 다시 판정하지 않는다)."""

    text: str = ""  # 보이는 글 그대로 — XML에 못 쓰는 문자는 이미 U+FFFD(clean_cell_text), 32,767자 이하
    head: bool = False  # 머리 칸(글이 있는 머리 줄 칸): 바탕 #2B2F36·흰 굵은 글자·아래 thick #202124. 머리 줄의 빈 채움 칸은 False
    faint: bool = False  # 같은 묶음에서 바로 윗줄과 같은 함께 쓰는 칸 — 흐린 글자 #9AA0A6
    italic: bool = False  # 주석 줄의 글 칸
    bold: bool = False
    numeric: bool = False  # 글이 정수인 칸(Row·건수) — xlsx에는 숫자로 쓴다
    indent: int = 0  # 칸 안 들여쓰기 단계(C 시트 글머리 기호 줄의 Item 칸 · 문단 Excel Text 칸) — xlsx 맞춤 indent, 미리보기는 단계만큼 안쪽 여백
    strike: bool = False  # 취소선(문단 Excel의 지운 줄 Text 칸, 흐림과 함께)
    tone: CellTone | None = None  # 미리보기 전용 — 색 칩으로 그리는 칸(A의 Status)의 색. 화면이 글자를 보고 색을 정하지 않는다


class RowMeta(BaseModel):
    """줄의 화면 정보(공용 계약 C7) — Restructuring 미리보기 줄에만 싣고 파일에는 쓰지 않는다. 첫 시트에 열이 없는 시스템 값을
    화면이 칸 글을 읽지 않고 표시한다: 상태 칩 · 같은 관계 묶음 칠하기 · 확정 전 점선."""

    status: str  # 줄 상태 코드 — unassigned | ai_suggested | on_hold | confirmed | deleted(저절로 삭제), 여러 단위가 든 줄은 가장 덜 끝난 것
    group_id: str | None  # 관계 묶음(Tracking의 Group ID와 같다)
    is_draft: bool  # 보낸 곳이 있는데 아직 확정 전(AI 제안 · 보류) — 화면이 To-be 칸을 점선 글로 그린다


class SheetRow(BaseModel):
    """줄 하나 — 위 테두리는 kind로 정한다: group_start는 medium #5F6368, in_group은 thin #9AA0A6, 그 밖은 없음."""

    kind: RowKind
    wrap: bool  # 칸 글을 칸 폭 안에서 접는다(위 맞춤). False(상태 줄·plain 줄)면 접지 않아 옆 빈 칸으로 넘쳐 보인다
    cells: list[SheetCell]  # 늘 시트 열 수(widths)만큼 — 빈 칸도 싣는다
    # 아래는 미리보기 전용(Restructuring · Tracking의 자료 줄에만) — 화면이 칸 글을 읽지 않고 고른 줄·같은 무리·저절로 삭제된 줄을 맞춘다
    unit_id: int | None = None  # 이 줄의 옛 단위(이어진 줄 · 같은 단위의 둘째 To-be 행도 같은 값), 옛 문장 없는 신규 줄은 None
    meta: RowMeta | None = None  # Restructuring 자료 줄의 화면 정보(C7)
    toc: bool = False  # 저절로 삭제된 줄(ARow.noise_kind) — 화면이 연달아 오는 줄을 한 줄로 접는다
    noise: str | None = None  # 그 종류(noise.NOISE_KINDS) — 접기는 종류가 바뀌면 끊는다
    # 지운 줄(문단 Excel 미리보기 전용 — 화면은 숨기고 고른 동안만 보인다)
    deleted: bool = False
    # 한 줄에 든 옛 단위 전부 — 문단 Excel의 이어진 줄, Restructuring의 짝(두 언어 한 행) · 표와 그 캡션. unit_id는 그 첫 단위, 한 단위 줄은 빈 목록
    unit_ids: list[int] = []


class SheetBand(BaseModel):
    """머리 위 열 무리 띠 한 칸 — 미리보기 전용."""

    label: str
    span: int  # 덮는 열 수
    tone: BandTone


class Sheet(BaseModel):
    name: str
    widths: list[int]
    rows: list[SheetRow]
    freeze: str | None  # "A3"(A·C — 1행 상태 줄·2행 머리를 고정), 그 밖 None
    filter_columns: int  # 2행 머리에 자동 필터를 거는 열 수 — Restructuring · Tracking은 9, 나머지 0
    image_png: str | None  # B 흐름도 PNG base64(파일과 같은 draw_flow_png), 그 밖 None
    image_row: int | None  # 그림을 놓는 줄(1부터)
    total_rows: int  # 자르기 전 줄 수
    truncated: bool  # 미리보기가 줄을 잘랐다 — 파일에는 전체가 있다
    # 실린 첫 자료 줄 앞에서 뺀 줄 수(머리 줄 다음부터 센다) — Assign 미리보기의 가운데 창만 0보다 크다.
    # 아래로 더 있는 줄 수는 total_rows - offset - len(rows)
    offset: int = 0
    # 아래 셋은 미리보기 전용 — xlsx는 widths만 쓴다
    fit_widths: list[int] | None = None  # 폭에 맞춘 한 장의 열 비율(Restructuring). None이면 화면이 widths를 비율로 쓴다
    bands: list[SheetBand] = []  # Restructuring의 As-is · To-be
    column_keys: list[str] | None = None  # 열의 뜻(R_COLUMN_KEYS · T_COLUMN_KEYS) — 그 밖의 시트는 None


class WorkbookModel(BaseModel):
    file_name: str
    sheets: list[Sheet]


# --- 줄 짓기 ---


def _make_row(
    kind: RowKind,
    texts: Sequence[str],
    *,
    bold: Collection[int] = (),
    italic: Collection[int] = (),
    numeric: Collection[int] = (),
    indents: Mapping[int, int] | None = None,
) -> SheetRow:
    """칸 글 목록으로 한 줄 — 글은 여기서 한 번 clean_cell_text를 거친다. 모양 집합은 1부터 센 열 번호다.

    머리 모양은 글이 있는 머리 줄 칸에만(B의 두 칸짜리 Item·Value 머리가 뒤 열까지 칠하지 않게), 상태·plain 줄은 접지 않는다.
    indents는 열 번호(1부터) → 들여쓰기 단계다.
    """
    cells = []
    for column, raw in enumerate(texts, start=1):
        text = clean_cell_text(raw)
        cells.append(
            SheetCell(
                text=text, head=kind == "header" and bool(text), bold=column in bold, italic=column in italic,
                numeric=column in numeric and bool(text), indent=(indents or {}).get(column, 0) if text else 0,
            )
        )
    return SheetRow(kind=kind, wrap=kind not in _NO_WRAP_KINDS, cells=cells)


def _pad(texts: Sequence[str], width: int) -> list[str]:
    return [*texts, *[""] * (width - len(texts))]


def _split_line(texts: Sequence[str], id_columns: Collection[int], repeated: Collection[int] = ()) -> list[list[str]]:
    """한 줄의 칸 글을 칸 한계로 나눈 줄들 — 넘는 글은 다음 줄들에 잇고, 이어진 줄의 id_columns 칸은 이어짐 표시다.

    이어진 줄에서 repeated 칸(한 조각인 함께 쓰는 칸)은 되풀이하고 나머지 칸은 빈다 — 이어진 줄도 묶음 값을 지녀 흐림·거르기가 끊기지 않는다.
    """
    pieces = [split_cell_text(text) for text in texts]
    height = max(len(chunks) for chunks in pieces)
    lines = [[chunks[0] for chunks in pieces]]
    for offset in range(1, height):
        line = []
        for column, chunks in enumerate(pieces, start=1):
            if column in id_columns:
                line.append(_LABELS.continued)
            elif offset < len(chunks):
                line.append(chunks[offset])
            else:
                line.append(chunks[0] if column in repeated and len(chunks) == 1 else "")
        lines.append(line)
    return lines


def _build_status_row(snap: BundleSnapshot, width: int) -> SheetRow:
    status = BUNDLE_STATUSES.get(snap.bundle.status, snap.bundle.status)
    return _make_row("status", _pad([STATUS_LINE.format(status=status)], width), bold=(1,))


def _make_sheet(
    name: str,
    widths: Sequence[int],
    rows: list[SheetRow],
    *,
    freeze: str | None = None,
    filter_columns: int = 0,
    image_png: str | None = None,
    image_row: int | None = None,
    fit_widths: Sequence[int] | None = None,
    bands: Sequence[SheetBand] = (),
    column_keys: Sequence[str] | None = None,
) -> Sheet:
    return Sheet(
        name=name, widths=list(widths), rows=rows, freeze=freeze, filter_columns=filter_columns, image_png=image_png,
        image_row=image_row, total_rows=len(rows), truncated=False,
        fit_widths=list(fit_widths) if fit_widths is not None else None, bands=list(bands),
        column_keys=list(column_keys) if column_keys is not None else None,
    )


# --- Restructuring(첨부 9열) · Tracking ---


def _format_location(location: LocationOut) -> str:
    """Tracking의 Location 칸 — 파싱 자리("§5 · Paragraph · p. 3"). 화면 lib/output-location.ts가 같은 글을 짓는다."""
    pieces = [f"§{location.section}"] if location.section else []
    if location.place:
        pieces.append(location.place)
    if location.page is not None:
        pieces.append(f"~p. {location.page}" if location.page_basis == "estimated" else f"p. {location.page}")
    return PLACE_JOINER.join(pieces)


def _format_warnings(warnings: Iterable[Mapping[str, str]]) -> str:
    return "; ".join(
        f"{warning.get('kind', '')}: {warning.get('source', '')} → {warning.get('target', '')}" for warning in warnings
    )


@dataclass(frozen=True)
class LineState:
    """한 줄(옛 줄 하나가 보낸 곳 하나)의 상태가 시트에서 바뀌는 값."""

    change: str  # Change summary 칸의 글
    strike: bool  # Simple Description에 취소선을 긋는가
    is_draft: bool  # 보낸 곳이 있는데 아직 확정 전인가 — 화면만 읽는다(RowMeta.is_draft)


def read_line_state(row: ARow, step: DestStep | None) -> LineState:
    """줄의 상태(처분 · 변경 종류 · 줄 상태) → Change summary 글 · 취소선 · 확정 전 표시.

    상태가 칸 글과 모양으로 바뀌는 곳은 여기 하나다 — 새 상태는 여기에 가지 하나를 더한다.
    삭제는 확정한 줄(과 저절로 삭제된 줄)만 긋는다 — 삭제를 보류한 줄은 아직 아니다.
    제외(제목)(F8-R4 — 사람이 정하지 않은 Old 1수준 제목)은 지운 줄이 아니라 긋지 않고, 보낸 곳 없이 Change summary에 제 이름만 적는다.
    """
    is_settled = row.status in SETTLED_STATUSES
    if step is not None:
        return LineState(_format_step_change(step), False, not is_settled)
    if row.dest_kind == "delete":
        return LineState(_LABELS.change_types["deleted"], is_settled, not is_settled)
    if row.dest_kind == "move_external":
        return LineState(_LABELS.dest_kinds["move_external"], False, not is_settled)
    if row.status == EXCLUDED_STATUS:
        return LineState(_LABELS.change_types[HEADING_EXCLUDED], False, False)
    return LineState("", False, False)  # 미배정, 또는 번역 줄만 있는 보낸 곳(그 번역 줄이 제 행을 낸다)


def _format_step_change(step: DestStep) -> str:
    """보낸 새 문장 하나의 Change summary — 변경 종류, 표째로 이은 표는 그 사실과 '수정'일 때 바뀐 칸 수(F4-R5)."""
    change = _LABELS.change_types.get(step.change_type, step.change_type)
    if not step.is_whole_table:
        return change
    notes = [WHOLE_TABLE_NOTE, *([CHANGED_CELLS_NOTE.format(n=step.changed_cells)] if step.changed_cells else [])]
    return f"{change} ({PLACE_JOINER.join(notes)})"


def _join_unique(texts: Iterable[str], joiner: str = "\n") -> str:
    """비지 않은 글을 겹치지 않게 처음 나온 순서로 잇는다."""
    return joiner.join(dict.fromkeys(text for text in texts if text))


@dataclass
class _Entry:
    """To-be 한 행 — 한 As-is 덩이가 보낸 (새 문서, Step No.) 하나. 짝의 두 언어가 같은 자리로 가면 한 행이다."""

    row: ARow  # 보낸 곳(종류 · 문서 번호 · 제목)을 읽는 줄
    step_no: str
    sources: list[tuple[ARow, DestStep | None]] = dataclass_field(default_factory=list)  # 이 행에 든 (결과물 A 줄, 그 줄의 새 문장)


@dataclass
class _Item:
    """As-is 한 덩이 — 짝 하나(두 언어 한 행), 표 · 그림 하나(캡션 포함), 표에 묶인 칸 하나, 또는 옛 문장 없는 신규 · 고아 번역."""

    units: list[ARow] = dataclass_field(default_factory=list)  # 단위마다 첫 줄(원문 순) — As-is 칸과 Tracking의 Unit ID · Location
    folded_ids: list[int] = dataclass_field(default_factory=list)  # 이 행에 접혀 든 캡션 단위
    entries: dict[tuple[str, str, str, str], _Entry] = dataclass_field(default_factory=dict)  # (종류, 문서 번호, 제목, Step No.)
    idle: list[ARow] = dataclass_field(default_factory=list)  # 보낸 곳이 없는 단위 줄(미배정) — 상태를 덩이의 첫 행에 싣는다

    def add(self, row: ARow) -> None:
        """결과물 A 줄 하나를 덩이에 — 보낸 새 문장마다, 또는 삭제 · 이동이면 한 번 To-be 행에 넣는다."""
        if row.dest_steps:
            for step in row.dest_steps:
                self._enter(row, step)
        elif row.dest_kind in DISPOSED_KINDS:
            self._enter(row, None)
        elif row.row_kind in UNIT_ROW_KINDS:
            self.idle.append(row)

    def _enter(self, row: ARow, step: DestStep | None) -> None:
        step_no = step.step_no if step is not None else ""
        # 번호를 아직 안 적은 새 문서 둘이 한 행으로 합쳐지지 않게 제목까지 본다
        key = (row.dest_kind, row.dest_doc_code, row.dest_doc_title, step_no)
        entry = self.entries.setdefault(key, _Entry(row, step_no))
        entry.sources.append((row, step))


UNIT_ROW_KINDS = ("unit", "table", "cell")  # 옛 단위 하나가 제 줄인 결과물 A 줄 — 번역 · 신규 줄은 새 문장의 줄이다
DISPOSED_KINDS = ("delete", "move_external")  # 새 문장 없이 끝난 보낸 곳


def _fold_group(group: Sequence[ARow]) -> list[_Item]:
    """의미 묶음(결과물 A의 줄들) → As-is 덩이들(F11-R3 · R4).

    묶음의 판단 단위(짝이면 두 언어)는 한 덩이다 — 캡션 줄은 제 표 · 그림 덩이에 접히고(글은 그 줄의 description에 이미 있다), 표에 묶인
    칸 줄은 칸마다 제 덩이, 번역 · 신규 줄은 바로 앞 덩이의 To-be 행이다. 옛 문장 없는 묶음(신규 · 고아 번역)은 As-is가 빈 한 덩이다.
    """
    items: list[_Item] = []
    head: _Item | None = None
    current: _Item | None = None
    cell_id: int | None = None
    for row in group:
        if row.row_kind == "caption" and head is not None and row.unit_id is not None:
            head.folded_ids.append(row.unit_id)
            current = head
            continue
        if row.row_kind in ("unit", "table", "caption"):
            if head is None:
                head = _Item()
                items.append(head)
            current = head
        elif row.row_kind == "cell" and (current is None or current is head or cell_id != row.unit_id):
            current = _Item()
            items.append(current)
            cell_id = row.unit_id
        elif current is None:
            current = _Item()
            items.append(current)
        if row.row_kind in (*UNIT_ROW_KINDS, "caption") and all(unit.unit_id != row.unit_id for unit in current.units):
            current.units.append(row)
        current.add(row)
    return items


def _pick_status(statuses: Collection[str]) -> str:
    """행의 상태(RowMeta.status) — 든 줄 중 가장 덜 끝난 것. 저절로 삭제된 줄뿐이면 deleted."""
    judged = [status for status in statuses if status in ROW_STATUS_ORDER]
    return pick_row_status(judged) if judged else next(iter(statuses), STATUS_DELETED)


@dataclass(frozen=True)
class _Line:
    """Restructuring과 Tracking이 같은 자리에 싣는 한 줄 — 두 시트의 칸 글을 함께 지어 32,767자를 넘는 글도 같은 줄에서 나뉜다."""

    starts: bool  # 의미 묶음의 첫 줄
    texts: list[str]  # R_HEADERS 9칸 뒤에 T_HEADERS 9칸
    strike: bool
    is_note: bool  # 보낸 새 문장이 주석 줄 — AI suggestion 칸을 기울인다
    unit_id: int | None
    unit_ids: list[int]
    noise_kind: str | None
    meta: "RowMeta"


def _build_item_lines(item: _Item, starts: bool) -> list[_Line]:
    """As-is 덩이 하나 → To-be 행마다 한 줄(F11 [B] — 한 줄이 여러 곳으로 가면 같은 Row 번호로 To-be 행 여럿). 보낸 곳이 없으면 To-be가 빈 한 줄.

    행의 As-is 칸(과 Tracking의 Unit ID · Location)은 그 행으로 간 단위의 것만 싣는다 — 짝의 두 언어가 같은 자리로 가면 한 행에 둘 다,
    서로 다른 곳으로 가면(한쪽만 삭제 · 한쪽만 미배정) 행마다 제 언어다. 그래서 취소선도 삭제된 쪽 글에만 그어진다.
    """
    units = sorted(item.units, key=lambda unit: get_step_lang_rank(unit.lang))  # 안정 정렬 — 같은 언어는 원문 순
    first = units[0] if units else next(iter(item.entries.values())).row
    unit_ids = list(dict.fromkeys([*(unit.unit_id for unit in item.units if unit.unit_id is not None), *item.folded_ids]))
    entries = [_Entry(entry.row, entry.step_no, list(entry.sources)) for entry in item.entries.values()]
    # 보낸 곳이 없는 단위 줄 — 그 단위가 든 To-be 행(그 단위의 번역 줄)이 있으면 그 행이 상태를 함께 싣고, 없으면 To-be가 빈 제 행이다
    loose: list[ARow] = []
    for row in item.idle:
        home = next((entry for entry in entries if any(source.unit_id == row.unit_id for source, _ in entry.sources)), None)
        if home is None:
            loose.append(row)
        else:
            home.sources.append((row, None))
    if loose or not entries:
        blank = loose or units
        entries.append(_Entry(blank[0] if blank else first, "", [(unit, None) for unit in blank]))
    lines: list[_Line] = []
    for index, entry in enumerate(entries):
        sources = entry.sources
        rows = list({id(row): row for row, _ in sources}.values())
        sent = {row.unit_id for row in rows}
        own = [unit for unit in units if unit.unit_id in sent] or units  # 신규 · 캡션 번역 줄은 제 단위가 없다 — 덩이 전체
        states = [read_line_state(row, step) for row, step in sources]
        steps = [step for _, step in sources if step is not None]
        dest = entry.row
        is_move = dest.dest_kind == "move_external"
        statuses = list(dict.fromkeys(row.status for row in rows))
        texts = [
            _join_unique(unit.old_doc_code for unit in own) or first.old_doc_code,
            _join_unique(unit.old_doc_version for unit in own) or first.old_doc_version,
            _join_unique(unit.step_no for unit in own) or first.step_no,
            _join_unique(unit.description for unit in own),
            dest.dest_doc_code if steps or is_move else "",
            dest.dest_doc_title if steps else "",
            entry.step_no,
            _join_unique((state.change for state in states), CHANGE_JOINER),
            dest.remark,
            str(dest.row_no),
            _join_unique(unit.display_id for unit in own) or first.display_id,
            _join_unique(_format_location(unit.location) for unit in own) or _format_location(first.location),
            _join_unique(step.ai_text for step in steps),
            _join_unique(_LABELS.statuses.get(status, status) for status in statuses),
            _join_unique(row.confirmed_by or "" for row in rows),
            _join_unique(format_kst(row.confirmed_at) for row in rows if row.confirmed_at is not None),
            _join_unique(row.group_id or "" for row in rows),
            _join_unique(
                (_format_warnings(step.warnings if step is not None else row.warnings) for row, step in sources), "; "
            ),
        ]
        lines.append(_Line(
            starts=starts and index == 0, texts=texts,
            strike=bool(states) and all(state.strike for state in states),
            is_note=bool(steps) and all(row.dest_is_note for row in rows),
            # 고른 줄 칠하기 · 가운데 맞추기는 덩이 전체 — 짝의 어느 쪽을 골라도 그 짝의 행이 모두 칠해진다
            unit_id=unit_ids[0] if unit_ids else first.unit_id, unit_ids=unit_ids if len(unit_ids) > 1 else [],
            noise_kind=first.noise_kind,
            meta=RowMeta(
                status=_pick_status(statuses), group_id=next((row.group_id for row in rows if row.group_id), None),
                is_draft=any(state.is_draft for state in states),
            ),
        ))
    return lines


def _keep_document_groups(snap: BundleSnapshot, a_rows: list[ARow], document_id: int) -> list[ARow]:
    """그 옛 문서의 단위가 든 묶음만 — 묶음째 남겨 흐림·Row 번호가 파일과 같다. 고아 번역·입구 2 신규 묶음은 옛 문서가 없어 빠진다."""
    kept: list[ARow] = []
    group: list[ARow] = []
    for a_row in [*a_rows, None]:
        if a_row is None or a_row.is_group_start:
            # 출처가 은퇴한 번역 줄은 단위 id만 남고 스냅숏에 없다(outputs._build_target_row) — 옛 문서를 알 수 없으니 빠진다
            if any(
                (unit := snap.units.get(row.unit_id)) is not None and unit.document_id == document_id
                for row in group if row.unit_id is not None
            ):
                kept.extend(group)
            group = []
        if a_row is not None:
            group.append(a_row)
    return kept


def _list_a_lines(snap: BundleSnapshot, people: Mapping[str, str], document_id: int | None = None) -> list[_Line]:
    """결과물 A(의미 묶음) → 두 시트가 함께 쓰는 줄. document_id를 주면 그 옛 문서의 묶음만(Assign 미리보기)."""
    a_rows = build_output_a(snap, "en", people, document_id=document_id)
    if document_id is not None:  # 짓지 않은 묶음 밖에 남는 고아 번역 · 신규 묶음을 거른다
        a_rows = _keep_document_groups(snap, a_rows, document_id)
    lines: list[_Line] = []
    group: list[ARow] = []
    for a_row in [*a_rows, None]:
        if (a_row is None or a_row.is_group_start) and group:
            for index, item in enumerate(_fold_group(group)):
                lines += _build_item_lines(item, index == 0)
            group = []
        if a_row is not None:
            group.append(a_row)
    return lines


def _build_a_rows(snap: BundleSnapshot, lines: Sequence[_Line], sheet: Literal["restructuring", "tracking"]) -> list[SheetRow]:
    """줄 → 한 시트의 자료 줄(넘는 글은 이어진 줄). 묶음 첫 줄 말고는 함께 쓰는 칸이 바로 윗줄과 같으면 흐리게(제품 명세 §7.14 되풀이 + 흐림, O6).

    두 시트는 같은 줄을 같은 자리에 싣는다 — 이어진 줄도 두 시트의 칸 글을 함께 나눠 줄 수가 같다. 흐림은 보이는 글(clean_cell_text를 거친
    칸 글)끼리 견준다. 줄의 단위 · 화면 정보(meta) · Status 칸의 칩 색은 미리보기만 읽는다.
    """
    is_first = sheet == "restructuring"
    width = len(R_HEADERS)
    columns = slice(0, width) if is_first else slice(width, width + len(T_HEADERS))
    shared = R_SHARED_COLUMNS if is_first else T_SHARED_COLUMNS
    rows: list[SheetRow] = []
    above: SheetRow | None = None
    for line in lines:
        for offset, texts in enumerate(_split_line(line.texts, _CONTINUED_COLUMNS, _REPEATED_COLUMNS)):
            starts = line.starts and offset == 0
            row = _make_row(
                "group_start" if starts else "in_group", texts[columns],
                italic=() if is_first or not line.is_note else (T_AI_COLUMN,), numeric=() if is_first else (T_ROW_COLUMN,),
            )
            row.unit_id, row.unit_ids = line.unit_id, list(line.unit_ids)
            row.toc, row.noise = line.noise_kind is not None, line.noise_kind
            if is_first:
                row.meta = line.meta
                row.cells[R_DESCRIPTION_COLUMN - 1].strike = line.strike
            else:
                status_cell = row.cells[T_STATUS_COLUMN - 1]
                if status_cell.text:  # 이어진 줄의 빈 Status 칸에는 칩이 없다
                    status_cell.tone = _STATUS_TONES.get(line.meta.status) if "\n" not in status_cell.text else None
            if not starts and above is not None:
                for column in shared:
                    cell = row.cells[column - 1]
                    cell.faint = cell.text == above.cells[column - 1].text
            rows.append(row)
            above = row
    return rows


def _build_a_sheet(snap: BundleSnapshot, lines: Sequence[_Line]) -> Sheet:
    """첫 시트 Restructuring — T/F 첨부 양식의 9열(F11-R1). 열 무리 띠 · 폭 비율 · 열의 뜻은 화면만 읽는다."""
    rows = [_build_status_row(snap, len(R_HEADERS)), _make_row("header", R_HEADERS), *_build_a_rows(snap, lines, "restructuring")]
    bands = [SheetBand(label=label, span=span, tone=tone) for label, span, tone in R_BANDS]
    return _make_sheet(
        SHEET_RESTRUCTURING, R_COLUMN_WIDTHS, rows, freeze="A3", filter_columns=len(R_HEADERS), fit_widths=R_PREVIEW_WIDTHS,
        bands=bands, column_keys=R_COLUMN_KEYS,
    )


def _build_tracking_sheet(snap: BundleSnapshot, lines: Sequence[_Line]) -> Sheet:
    """Tracking — 첫 시트와 같은 줄을 같은 자리에(같은 Excel 행) 싣는 시스템 열(F11-R8). Row는 의미 묶음 번호라 한 줄이 여러 곳으로 가면 같은 값이다."""
    rows = [_build_status_row(snap, len(T_HEADERS)), _make_row("header", T_HEADERS), *_build_a_rows(snap, lines, "tracking")]
    return _make_sheet(
        SHEET_TRACKING, T_COLUMN_WIDTHS, rows, freeze="A3", filter_columns=len(T_HEADERS), column_keys=T_COLUMN_KEYS,
    )


# --- B Flow ---


def format_rate(rate: float) -> str:
    """확정률 글 — "28%"(반올림은 floor(rate*100 + 0.5), 줄이 0이면 rate가 0이라 "0%")."""
    return f"{math.floor(rate * 100 + 0.5)}%"


def _describe_node(node: FlowNode) -> str:
    return f"{node.label} {node.title}" if node.title else node.label


def _build_b_sheet(snap: BundleSnapshot) -> Sheet:
    """요약 숫자 표, 옛 문서 × 보낸 곳 건수 표(줄로 센다), 그 아래 흐름도 그림."""
    graph, summary = build_output_b(snap, "en"), build_summary(snap)
    old_nodes = [node for node in graph.nodes if node.kind == "old"]
    dest_nodes = [node for node in graph.nodes if node.kind != "old"]
    widths = (*B_COLUMN_WIDTHS, *[B_DEST_WIDTH] * len(dest_nodes))
    width = len(widths)
    rows = [
        _build_status_row(snap, width),
        _make_row("plain", _pad(["Summary"], width), bold=(1,)),
        _make_row("header", _pad(["Item", "Value"], width)),
    ]
    values = (
        summary.old_rows, summary.assigned, summary.no_destination, summary.duplicate, summary.deleted, summary.moved,
        summary.new, summary.translated, format_rate(summary.confirmed_rate), summary.single_language,
    )
    for name, value in zip(SUMMARY_NAMES, values, strict=True):
        rows.append(_make_row("plain", _pad([name, str(value)], width), numeric=() if isinstance(value, str) else (2,)))
    # 저절로 삭제된 줄 · 풀린 표의 줄이 있을 때만 — 없는 묶음의 파일은 그대로다
    for field, name in NOISE_SUMMARY_NAMES.items():
        if count := getattr(summary, field):
            rows.append(_make_row("plain", _pad([name, str(count)], width), numeric=(2,)))
    if summary.unwrapped_rows:
        rows.append(_make_row("plain", _pad([UNWRAPPED_SUMMARY_NAME, str(summary.unwrapped_rows)], width), numeric=(2,)))

    rows.append(_make_row("plain", _pad([], width)))
    rows.append(_make_row("plain", _pad(["Old documents × destinations (count)"], width), bold=(1,)))
    rows.append(_make_row("header", ["Old document", "Rows", *[_describe_node(node) for node in dest_nodes]]))
    counts = {(edge.source, edge.target): edge.count for edge in graph.edges}
    count_columns = range(2, width + 1)
    for old in old_nodes:
        texts = [_describe_node(old), str(old.count), *[str(counts.get((old.id, dest.id), 0)) for dest in dest_nodes]]
        rows.append(_make_row("plain", texts, numeric=count_columns))
    total = ["Total", str(sum(old.count for old in old_nodes)), *[str(dest.count) for dest in dest_nodes]]
    rows.append(_make_row("plain", total, bold=range(1, width + 1), numeric=count_columns))

    image = base64.b64encode(draw_flow_png(graph, "en")).decode("ascii")
    return _make_sheet(SHEET_FLOW, widths, rows, image_png=image, image_row=len(rows) + 2)


# --- C New documents ---


def _make_c_texts(values: Mapping[int, str]) -> list[str]:
    return [values.get(column, "") for column in range(len(C_HEADERS))]


def _list_c_item_lines(
    item: CItem, depth: int, bullet_depth: int | None = None,
) -> Iterator[tuple[list[str], tuple[int, ...], dict[int, int]]]:
    """새 문장 한 줄과, 표·그림 새 문장이면 그 자식들(한 단계 더 들여쓴 열) — (칸 글, 기울일 열(1부터), 칸 들여쓰기(열 → 단계)). 주석 줄은 항목·AI 글을 기울인다.

    bullet_depth는 글머리 기호 줄(최상위)의 눌러 읽은 깊이(outputs.get_bullet_depths) — No. 칸에 그 단계의 기호를 적고 Item 칸을 그 단계만큼 들인다.

    표·그림 줄의 항목 칸은 [Table]·[Figure] 대신 확정한 캡션 글(AI 글은 쓰지 않는다 — 캡션 줄의 AI 칸에 있다)이다. 자식은 캡션 줄이
    칸 줄 앞에 오고(서버 순서), 칸 줄처럼 자기 확정 글·AI 글·변경 종류·상태·출처를 싣는다.
    """
    confirmed_caption = join_caption_texts(
        (child.lang, child.text) for child in item.children if child.cell_row is None or child.cell_col is None
    )
    values = {
        C_ITEM + depth: item.text or confirmed_caption or _MARKERS.get(item.kind, ""),
        C_AI: item.ai_text,
        C_CHANGE: _LABELS.change_types.get(item.change_type or "", ""),
        C_STATUS: _LABELS.statuses.get(item.status, item.status),
        C_SOURCE: item.source_note,
    }
    if depth == 0 and item.number is not None:  # 표 칸은 표의 번호라 표 줄에만 적는다
        values[C_NUMBER] = item.number
    elif depth == 0 and item.number_style == NUMBER_BULLET:
        values[C_NUMBER] = BULLET_SYMBOLS[bullet_depth or 0]
    if item.cell_row is not None and item.cell_col is not None:
        values[C_POSITION] = f"R {item.cell_row + 1} C {item.cell_col + 1}"
    elif depth > 0:  # 표·그림 아래 칸 좌표 없는 자식 = 캡션 줄
        values[C_POSITION] = _CAPTION_POSITION
    italic = (C_ITEM + depth + 1, C_AI + 1) if item.number_style == NUMBER_NOTE else ()
    indents = {C_ITEM + depth + 1: bullet_depth} if bullet_depth else {}
    yield _make_c_texts(values), italic, indents
    for child in item.children:
        yield from _list_c_item_lines(child, depth + 1)


def _append_c_lines(
    rows: list[SheetRow], texts: list[str], starts: bool, italic: Collection[int] = (), indents: Mapping[int, int] | None = None,
) -> None:
    """C 한 줄과 그 이어진 줄들 — 이어진 줄은 같은 묶음(in_group)이다."""
    for offset, line in enumerate(_split_line(texts, (C_ID + 1,))):
        rows.append(_make_row("group_start" if starts and offset == 0 else "in_group", line, italic=italic, indents=indents))


def _format_old_ref(doc_code: str, section: str) -> str:
    return f"{doc_code} §{section}" if section else doc_code


def _build_c_sheet(snap: BundleSnapshot) -> Sheet:
    """새 문서(doc) → 칸(section, Old units 칸에 칸 제목 출처) → 항목(같은 의미 묶음이 이어지면 in_group), 끝에 삭제·다른 문서로 이동."""
    result = build_output_c(snap, "en")
    width = len(C_HEADERS)
    rows = [_build_status_row(snap, width), _make_row("header", C_HEADERS)]
    for doc in result.docs:
        title = f" · {doc.title}" if doc.title else ""
        parent = f" ({doc.parent_code})" if doc.parent_code else ""
        heading = f"{doc.doc_type.upper()} {doc.code}{title}{parent}"
        rows.append(_make_row("doc", _make_c_texts({C_DOC: heading}), bold=(C_DOC + 1,)))
        for section in doc.sections:
            values = {C_SECTION: section.label, C_SOURCE: section.heading_note, C_DEVIATION: section.deviation_reason or ""}
            if section.number is not None and section.shows_number:  # 부록은 라벨("Appendix 1. 이름")에 번호가 들어 있다
                values[C_NUMBER] = section.number
            if section.na_reason is not None:
                values |= {C_STATUS: "N/A", C_REASON: section.na_reason}
            rows.append(_make_row("section", _make_c_texts(values), bold=(C_SECTION + 1,)))
            for auto in section.auto_items:  # 자동 목록 절(7.2 Work Instructions) — 앱이 채운 자식 WI, 배정한 줄이 아니다
                text = f"{auto.code} · {auto.title}" if auto.title else auto.code
                _append_c_lines(rows, _make_c_texts({C_ITEM: text}), True)
            previous_key: str | None = None
            bullet_depths = get_bullet_depths(section.items)
            for index, item in enumerate(section.items):
                # 칸의 첫 항목·묶음 키가 없는 항목(고아 번역)·키가 바뀐 항목이 새 묶음을 연다 — 표 칸은 표 묶음 안이다
                starts = index == 0 or item.meaning_key is None or item.meaning_key != previous_key
                for depth_index, (texts, italic, indents) in enumerate(_list_c_item_lines(item, 0, bullet_depths[index])):
                    _append_c_lines(rows, texts, starts and depth_index == 0, italic, indents)
                previous_key = item.meaning_key
    tails = (
        (_LABELS.dest_kinds["delete"], [(entry, "") for entry in result.deleted]),
        (_LABELS.dest_kinds["move_external"], [(entry, entry.move_target_code) for entry in result.moved]),
    )
    for label, entries in tails:
        if not entries:
            continue
        rows.append(_make_row("doc", _make_c_texts({C_DOC: label}), bold=(C_DOC + 1,)))
        for entry, move_target_code in entries:
            values = {
                C_ITEM: entry.source_text, C_ID: entry.display_id, C_MOVE: move_target_code, C_REASON: entry.reason,
                C_SOURCE: _format_old_ref(entry.doc_code, entry.section),
            }
            _append_c_lines(rows, _make_c_texts(values), True)
    return _make_sheet(SHEET_NEW_DOCS, C_COLUMN_WIDTHS, rows, freeze="A3")


# --- Info ---


def _build_info_sheet(snap: BundleSnapshot, meta: ExportMeta) -> Sheet:
    bundle = snap.bundle
    values = (
        bundle.title,
        BUNDLE_STATUSES.get(bundle.status, bundle.status),
        bundle.created_by,
        format_kst(bundle.created_at),
        meta.exported_by,
        format_kst(meta.exported_at),
        meta.guideline_version,
        "Yes" if bundle.is_synthetic else "No",
    )
    rows = [_make_row("plain", [name, value], bold=(1,)) for name, value in zip(INFO_NAMES, values, strict=True)]
    return _make_sheet(SHEET_INFO, INFO_COLUMN_WIDTHS, rows)


# --- Documents ---


def build_equis_key(side: Literal["old", "new"], row_id: int) -> str:
    """문서 목록 시트가 EQUIS 값을 찾는 열쇠 — 옛 문서는 문서 id, 새 문서는 To-Be 줄 id."""
    return f"{side}:{row_id}"


def _describe_equis(equis: EquisOut | None) -> str:
    """EQUIS 칸의 한 줄 — 화면의 표시와 같은 뜻을 글로만 적는다."""
    if equis is None:
        return ""
    if equis.state == "pending":
        return "Looking up"
    if equis.state == "not_found":
        return "Not in EQUIS"
    if equis.verdict is None:
        return "Lookup failed"
    if equis.verdict == "attention":
        return "Check: " + ", ".join(_EQUIS_REASONS.get(reason, reason) for reason in equis.reasons)
    return "Current" if equis.verdict == "ok" else "In EQUIS"


def _list_equis_texts(equis: EquisOut | None) -> list[str]:
    """EQUIS 여섯 칸 — 표시·지금 번호·지금 판·시행일·소유 부서·링크. 받은 값이 없으면 표시만 채운다."""
    label = _describe_equis(equis)
    if equis is None or equis.verdict is None:
        return [label, "", "", "", "", ""]
    current = equis.current
    version = f"{current.version} {current.status}".strip() if current else ""
    return [
        label, equis.number, version, current.effective_date if current else "", equis.owning_department,
        equis.doc_url or "",
    ]


def _build_documents_sheet(snap: BundleSnapshot, equis: Mapping[str, EquisOut]) -> Sheet:
    """묶음의 문서 목록 — 옛 문서(올린 순서)와 새 문서(To-Be 순서). 새 문서는 올린 판이 없다."""
    rows = [_build_status_row(snap, len(DOC_HEADERS)), _make_row("header", DOC_HEADERS)]
    old_docs = sorted((doc for doc in snap.documents.values() if doc.side == "old"), key=lambda doc: doc.order)
    for doc in old_docs:
        texts = ["Old", doc.doc_code, doc.title, doc.doc_version, *_list_equis_texts(equis.get(build_equis_key("old", doc.id)))]
        rows.append(_make_row("plain", texts))
    for target in sorted(snap.target_docs.values(), key=lambda item: (item.order_index, item.id)):
        texts = ["New", target.code, target.title, "", *_list_equis_texts(equis.get(build_equis_key("new", target.id)))]
        rows.append(_make_row("plain", texts))
    return _make_sheet(SHEET_DOCUMENTS, DOC_COLUMN_WIDTHS, rows, freeze="A3")


# --- 통합 문서 ---


def get_sheet_names() -> tuple[str, ...]:
    """통합 문서에 싣는 시트 이름 — C를 숨긴 동안 다섯."""
    return SHEET_NAMES if SHOW_C_SHEET else tuple(name for name in SHEET_NAMES if name != SHEET_NEW_DOCS)


def build_workbook_model(
    snap: BundleSnapshot, meta: ExportMeta, people: Mapping[str, str], equis: Mapping[str, EquisOut] | None = None
) -> WorkbookModel:
    """Excel 시트(`get_sheet_names`)의 모델과 파일 이름 — 순수 계산이라 이벤트 루프 밖 스레드에서 부른다. people(로그인 ID → 이름)은 Confirmed by용,
    equis(`build_equis_key` → 그 문서의 EQUIS 값)는 문서 목록 시트용이다."""
    lines = _list_a_lines(snap, people)
    sheets = [_build_a_sheet(snap, lines), _build_tracking_sheet(snap, lines), _build_b_sheet(snap)]
    if SHOW_C_SHEET:
        sheets.append(_build_c_sheet(snap))
    sheets += [_build_info_sheet(snap, meta), _build_documents_sheet(snap, equis or {})]
    file_name = build_export_file_name(snap.bundle.id, snap.bundle.title, meta.exported_at)
    return WorkbookModel(file_name=file_name, sheets=sheets)


def limit_preview(model: WorkbookModel, max_rows: int = MAX_PREVIEW_ROWS) -> WorkbookModel:
    """미리보기용 — 시트마다 앞 max_rows줄만 싣고 truncated를 켠다. total_rows는 파일의 줄 수 그대로다."""
    sheets = [
        sheet.model_copy(update={"rows": sheet.rows[:max_rows], "truncated": True}) if len(sheet.rows) > max_rows else sheet
        for sheet in model.sheets
    ]
    return model.model_copy(update={"sheets": sheets})


A_HEAD_ROWS = 2  # Restructuring의 상태 줄 + 머리 줄 — 창을 잘라도 늘 싣는다(freeze "A3")


def build_a_preview(
    snap: BundleSnapshot, people: Mapping[str, str], document_id: int, around_unit_id: int | None,
    max_rows: int = MAX_PREVIEW_ROWS,
) -> Sheet:
    """Assign Space 미리보기 — 옛 문서 하나의 Restructuring 시트(받을 파일과 같은 줄 · 같은 9열)를 max_rows줄(머리 줄 포함)까지, 고른 단위의
    첫 줄을 가운데로 한 창으로 싣는다.

    긴 문서에서 고른 줄이 앞 max_rows줄 밖이어도 보이게 한다. 고른 단위가 없거나 시트에 없으면 처음부터다. 뺀 위쪽 줄 수는 offset.
    """
    sheet = _build_a_sheet(snap, _list_a_lines(snap, people, document_id))
    return limit_window(sheet, A_HEAD_ROWS, around_unit_id, max_rows)


def limit_window(sheet: Sheet, head_rows: int, around_unit_id: int | None, max_rows: int = MAX_PREVIEW_ROWS) -> Sheet:
    """Assign Space 미리보기의 창 — 머리 줄 head_rows개는 늘 싣고, 자료 줄은 around_unit_id의 첫 줄을 가운데로 max_rows줄까지.

    Restructuring 미리보기와 문단 Excel 미리보기가 같은 계약(truncated · offset)을 쓴다 — 화면의 다시 받기 규칙이 하나다.
    """
    body = sheet.rows[head_rows:]
    room = max_rows - head_rows
    if len(body) <= room:
        return sheet
    centre = next(
        (index for index, row in enumerate(body) if around_unit_id in (row.unit_id, *row.unit_ids)), 0
    ) if around_unit_id is not None else 0
    start = min(max(centre - room // 2, 0), len(body) - room)
    rows = [*sheet.rows[:head_rows], *body[start:start + room]]
    return sheet.model_copy(update={"rows": rows, "truncated": True, "offset": start})
