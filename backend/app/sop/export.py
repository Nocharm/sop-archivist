"""결과 Excel 서비스 — 묶음을 한 번 읽어(load_snapshot) 시트를 짓고(export_rows), 미리보기(남은 일 목록 + 시트마다 500행)와
.xlsx 파일을 낸다(N11-R6 · R7 · R8). 받기는 `bundle_events`에 `export` 한 줄을 남긴다(revision은 그대로 — 묶음을 바꾸지 않는다).

남은 일 목록은 항목 하나가 함수 하나다(UNRESOLVED_CHECKS) — 모듈이 들어오면 그 모듈이 제 항목 함수를 더한다(바뀐 행인데 요약 없음
N10 · 이름 없는 아이콘 N06 · 묶음 차례 튐 N16 · 공장을 정하지 않은 As-is N07 · 옛 꼴로 둔 To-be N05). 어느 항목도 받기를 막지 않는다.
원문 글은 로그에 남기지 않는다.
"""

import asyncio
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.asis_groups import find_order_breaks
from app.sop.axis import is_plant_undecided, load_axis_names
from app.sop.constants import ASIS_SIDE, TOBE_SIDE
from app.sop.events import record_event
from app.sop.excel_export import build_export_file_name, build_workbook
from app.sop.export_rows import (
    BundleSnapshot,
    ExportStamp,
    ResolvedGroup,
    SnapDocument,
    SnapGroup,
    SnapLine,
    SnapMapping,
    SnapNode,
    build_documents_sheet,
    build_info_sheet,
    build_restructuring_rows,
    build_restructuring_sheet,
    count_export,
    resolve_groups,
)
from app.sop.mapping_rules import STATE_PARTIAL, STATE_UNASSIGNED
from app.sop.template_rules import is_old_format
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Mapping, TobeNode
from app.sop.sheet_model import MAX_PREVIEW_ROWS, RowMeta, Sheet, SheetBand, WorkbookModel

logger = logging.getLogger(__name__)

READY_STATUS = "ready"
FAILED_STATUSES = ("rejected", "failed")
EVENT_EXPORT = "export"
FILE_NAME_TITLE = "Restructuring"  # 파일 이름 = 묶음 코드 · Restructuring · KST 시각(build_export_file_name)
WARNING_TRACKED = "tracked_changes_accepted"
WARNING_SECTION_NUMBER = "suspicious_section_number"


# --- 한 번 읽기 ---


async def load_snapshot(session: AsyncSession, bundle: Bundle) -> BundleSnapshot:
    """묶음의 문서 · As-is 묶음과 줄 · To-be 마디 · 매핑을 질의 여섯 번으로(값 목록 이름 하나 포함) — 행 짓기는 이 값만 본다(N11-R1)."""
    documents = list(await session.execute(
        select(
            Document.id, Document.side, Document.status, Document.kind, Document.doc_no, Document.version, Document.title,
            Document.file_name, Document.warnings, Document.axis_plants, Document.axis_instruments, Document.axis_source,
            Document.template_score,
        ).where(Document.bundle_id == bundle.id).order_by(Document.id)
    ))
    axis_names = await load_axis_names(session)
    asis_ids = [row.id for row in documents if row.side == ASIS_SIDE and row.status == READY_STATUS]
    tobe_ids = [row.id for row in documents if row.side == TOBE_SIDE and row.status == READY_STATUS]
    lines_of: dict[int, list[SnapLine]] = {}
    groups_of: dict[int, list[tuple[int, str]]] = {}
    breaks_of: dict[int, tuple[int, ...]] = {}
    if asis_ids:
        key_of: dict[int, str] = {}
        for group in await session.execute(
            select(AsisGroup.id, AsisGroup.document_id, AsisGroup.key)
            .where(AsisGroup.document_id.in_(asis_ids))
            .order_by(AsisGroup.document_id, AsisGroup.order_index)
        ):
            groups_of.setdefault(group.document_id, []).append((group.id, group.key))
            key_of[group.id] = group.key
        flow: dict[int, list[Any]] = {}  # 문서마다 묶음에 든 줄(문서 차례) — 차례 튐을 센다
        for line in await session.execute(
            select(
                AsisLine.id, AsisLine.document_id, AsisLine.group_id, AsisLine.kind, AsisLine.lang, AsisLine.text,
                AsisLine.number_hidden_len, AsisLine.is_noise, AsisLine.icon_tokens, AsisLine.key_start, AsisLine.key_pin,
                AsisLine.break_dismissed,
            )
            .where(AsisLine.document_id.in_(asis_ids), AsisLine.group_id.is_not(None))
            .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
        ):
            lines_of.setdefault(line.group_id, []).append(SnapLine(
                id=line.id, kind=line.kind, lang=line.lang, text=line.text, number_hidden_len=line.number_hidden_len,
                is_noise=line.is_noise, icon_tokens=tuple(line.icon_tokens or ()),
            ))
            flow.setdefault(line.document_id, []).append(line)
        for document_id, doc_lines in flow.items():
            found = find_order_breaks(doc_lines, [key_of[line.group_id] for line in doc_lines])
            breaks_of[document_id] = tuple(doc_lines[item.index].group_id for item in found)
    nodes: dict[int, SnapNode] = {}
    if tobe_ids:
        for node in await session.execute(
            select(TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.level, TobeNode.label, TobeNode.number_parts)
            .where(TobeNode.document_id.in_(tobe_ids))
        ):
            nodes[node.id] = SnapNode(
                id=node.id, document_id=node.document_id, parent_id=node.parent_id, level=node.level, label=node.label,
                number_parts=tuple(node.number_parts or ()),
            )
    mappings = tuple(
        SnapMapping(
            id=row.id, source_kind=row.source_kind, source_id=row.source_id, target_kind=row.target_kind,
            target_node_id=row.target_node_id, position=row.position, justification_extra=row.justification_extra,
            change_summary=row.change_summary,
        )
        for row in await session.execute(
            select(
                Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_node_id,
                Mapping.position, Mapping.justification_extra, Mapping.change_summary,
            ).where(Mapping.bundle_id == bundle.id).order_by(Mapping.id)
        )
    )
    return BundleSnapshot(
        bundle_id=bundle.id, code=bundle.code, title=bundle.title, output_lang=bundle.output_lang,
        default_justification=bundle.default_justification,
        documents=tuple(
            SnapDocument(
                id=row.id, side=row.side, status=row.status, kind=row.kind, doc_no=row.doc_no, version=row.version,
                title=row.title, file_name=row.file_name, warnings=tuple(row.warnings or ()),
                plant_names=tuple(axis_names[value_id] for value_id in row.axis_plants if value_id in axis_names),
                instrument_names=tuple(axis_names[value_id] for value_id in row.axis_instruments if value_id in axis_names),
                axis_source=row.axis_source,
                template_score=row.template_score.get("score") if isinstance(row.template_score, dict) else None,
                order_break_groups=breaks_of.get(row.id, ()),
                groups=tuple(
                    SnapGroup(id=group_id, key=key, lines=tuple(lines_of.get(group_id, ())))
                    for group_id, key in groups_of.get(row.id, ())
                ),
            )
            for row in documents
        ),
        nodes=nodes, mappings=mappings,
    )


# --- 남은 일 목록 (항목 하나 = 함수 하나) ---


class UnresolvedItem(BaseModel):
    """남은 일 한 항목 — count가 0이면 화면이 ✓로 접는다. notice는 알림만(남은 일 수에 넣지 않는다)."""

    key: str  # 화면 문구 열쇠 export.unresolved.<key>
    count: int
    href: str | None  # 그 자리로 가는 앱 안 주소(Go), 갈 곳이 없으면 None
    notice: bool = False


@dataclass(frozen=True)
class UnresolvedContext:
    bundle_id: int
    snapshot: BundleSnapshot
    resolved: Sequence[ResolvedGroup]


def _documents_href(ctx: UnresolvedContext) -> str:
    return f"/bundles/{ctx.bundle_id}"


def _count_groups(ctx: UnresolvedContext, key: str, state: str) -> UnresolvedItem:
    """그 상태의 묶음 수 — Go는 Excel 차례로 첫 묶음을 배정 화면에서 연다."""
    found = [item.group.id for item in ctx.resolved if item.state == state]
    href = f"/bundles/{ctx.bundle_id}/assign?group={found[0]}" if found else None
    return UnresolvedItem(key=key, count=len(found), href=href)


def check_unassigned_groups(ctx: UnresolvedContext) -> UnresolvedItem:
    return _count_groups(ctx, "unassignedGroups", STATE_UNASSIGNED)


def check_partial_groups(ctx: UnresolvedContext) -> UnresolvedItem:
    return _count_groups(ctx, "partialGroups", STATE_PARTIAL)


def check_order_breaks(ctx: UnresolvedContext) -> UnresolvedItem:
    """묶음 차례가 튄 자리(N16-R3 ⚠) — 사람이 끈 것(Dismiss)은 빠진다. 판정은 `asis_groups.find_order_breaks` 하나, Go는 첫 자리의
    묶음을 배정 화면에서 연다. 막지 않는다."""
    found = [
        group_id for document in ctx.snapshot.documents
        if document.side == ASIS_SIDE and document.status == READY_STATUS
        for group_id in document.order_break_groups
    ]
    href = f"/bundles/{ctx.bundle_id}/assign?group={found[0]}" if found else None
    return UnresolvedItem(key="orderBreaks", count=len(found), href=href)


def _count_warned(ctx: UnresolvedContext, kind: str, side: str | None) -> int:
    return sum(
        1 for document in ctx.snapshot.documents
        if document.status == READY_STATUS and (side is None or document.side == side)
        and any(warning.get("kind") == kind for warning in document.warnings)
    )


def check_section_numbers(ctx: UnresolvedContext) -> UnresolvedItem:
    """본문 글의 숫자가 마디를 열었을 수 있는 To-be 문서(N04 suspicious_section_number)."""
    return UnresolvedItem(
        key="sectionNumbers", count=_count_warned(ctx, WARNING_SECTION_NUMBER, TOBE_SIDE), href=_documents_href(ctx),
    )


def check_failed_documents(ctx: UnresolvedContext) -> UnresolvedItem:
    count = sum(1 for document in ctx.snapshot.documents if document.status in FAILED_STATUSES)
    return UnresolvedItem(key="failedDocuments", count=count, href=_documents_href(ctx))


def check_undecided_plants(ctx: UnresolvedContext) -> UnresolvedItem:
    """공장을 정하지 않은 As-is 문서(N07) — 추천을 공장으로 거르지 못한다. 막지 않는다. 판정은 `axis.is_plant_undecided` 하나."""
    count = sum(
        1 for document in ctx.snapshot.documents
        if document.side == ASIS_SIDE and document.status == READY_STATUS
        and is_plant_undecided(document.axis_source, document.plant_names)
    )
    return UnresolvedItem(key="undecidedPlants", count=count, href=_documents_href(ctx))


def check_old_format_tobe(ctx: UnresolvedContext) -> UnresolvedItem:
    """옛 꼴 점수인데 To-be로 둔 문서(N05) — 막지 않는다. 판정은 `template_rules.is_old_format` 하나."""
    count = sum(
        1 for document in ctx.snapshot.documents
        if document.side == TOBE_SIDE and document.status == READY_STATUS and is_old_format(document.template_score)
    )
    return UnresolvedItem(key="oldFormatTobe", count=count, href=_documents_href(ctx))


def check_tracked_changes(ctx: UnresolvedContext) -> UnresolvedItem:
    """변경 추적을 수락한 모습으로 읽은 문서 — 알림만."""
    return UnresolvedItem(
        key="trackedChanges", count=_count_warned(ctx, WARNING_TRACKED, None), href=_documents_href(ctx), notice=True,
    )


UNRESOLVED_CHECKS: tuple[Callable[[UnresolvedContext], UnresolvedItem], ...] = (
    check_unassigned_groups,
    check_partial_groups,
    check_order_breaks,
    check_section_numbers,
    check_failed_documents,
    check_undecided_plants,
    check_old_format_tobe,
    check_tracked_changes,
)


def list_unresolved(ctx: UnresolvedContext) -> list[UnresolvedItem]:
    return [check(ctx) for check in UNRESOLVED_CHECKS]


def count_remaining(items: Sequence[UnresolvedItem]) -> int:
    """남은 일 수 — 알림 항목은 넣지 않는다(Download Excel 옆의 "남은 일 n개")."""
    return sum(item.count for item in items if not item.notice)


# --- 시트 짓기 · 미리보기 · 파일 ---


@dataclass(frozen=True)
class BuiltExport:
    sheets: list[Sheet]
    resolved: list[ResolvedGroup]
    snapshot: BundleSnapshot
    n_rows: int


def build_export(snapshot: BundleSnapshot, stamp: ExportStamp) -> BuiltExport:
    resolved = resolve_groups(snapshot)
    rows = build_restructuring_rows(snapshot)
    sheets = [
        build_restructuring_sheet(rows), build_documents_sheet(snapshot),
        build_info_sheet(snapshot, count_export(resolved, rows), stamp),
    ]
    return BuiltExport(sheets=sheets, resolved=resolved, snapshot=snapshot, n_rows=len(rows))


class PreviewRowOut(BaseModel):
    cells: list[str]
    meta: RowMeta | None  # Restructuring 자료 행만 — 화면만 읽는다


class PreviewSheetOut(BaseModel):
    name: str
    headers: list[str]
    rows: list[PreviewRowOut]  # 머리 줄 없이 앞 MAX_PREVIEW_ROWS행
    total: int  # 파일의 자료 행 수
    widths: list[int]  # 열 비율(미리보기 폭)
    bands: list[SheetBand]  # 머리 위 띠(Restructuring의 As-is · To-be) — 화면만
    column_keys: list[str] | None


class ExportPreviewOut(BaseModel):
    file_name: str
    remaining: int
    unresolved: list[UnresolvedItem]
    sheets: list[PreviewSheetOut]


def _build_preview_sheet(sheet: Sheet, max_rows: int) -> PreviewSheetOut:
    header, body = sheet.rows[0], sheet.rows[1:]
    return PreviewSheetOut(
        name=sheet.name, headers=[cell.text for cell in header.cells],
        rows=[PreviewRowOut(cells=[cell.text for cell in row.cells], meta=row.meta) for row in body[:max_rows]],
        total=len(body), widths=list(sheet.fit_widths or sheet.widths), bands=sheet.bands, column_keys=sheet.column_keys,
    )


def _make_stamp(actor: str, app_version: str) -> ExportStamp:
    return ExportStamp(exported_by=actor, exported_at=now(), app_version=app_version)


async def load_export_preview(
    session: AsyncSession, bundle: Bundle, *, actor: str, app_version: str, max_rows: int = MAX_PREVIEW_ROWS
) -> ExportPreviewOut:
    """남은 일 목록과 시트 셋의 미리보기(N11-R7 · R8) — 시트마다 앞 max_rows행, total은 파일의 행 수."""
    stamp = _make_stamp(actor, app_version)
    built = build_export(await load_snapshot(session, bundle), stamp)
    unresolved = list_unresolved(UnresolvedContext(bundle_id=bundle.id, snapshot=built.snapshot, resolved=built.resolved))
    return ExportPreviewOut(
        file_name=build_export_file_name(bundle.id, FILE_NAME_TITLE, stamp.exported_at), remaining=count_remaining(unresolved),
        unresolved=unresolved, sheets=[_build_preview_sheet(sheet, max_rows) for sheet in built.sheets],
    )


async def create_export_file(session: AsyncSession, bundle: Bundle, *, actor: str, app_version: str) -> tuple[str, bytes]:
    """결과 Excel(N11-R6) — (파일 이름, .xlsx 바이트). 기록 한 줄을 더하고 커밋은 부르는 쪽이 한다."""
    stamp = _make_stamp(actor, app_version)
    built = build_export(await load_snapshot(session, bundle), stamp)
    file_name = build_export_file_name(bundle.id, FILE_NAME_TITLE, stamp.exported_at)
    # 파일 쓰기는 CPU 일이라 이벤트 루프 밖에서(최악 묶음 수천 행)
    data = await asyncio.to_thread(build_workbook, WorkbookModel(file_name=file_name, sheets=built.sheets))
    payload: dict[str, Any] = {"rows": built.n_rows, "file_name": file_name}
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_EXPORT, payload=payload)
    logger.info("export: bundle=%d rows=%d bytes=%d", bundle.id, built.n_rows, len(data))
    return file_name, data
