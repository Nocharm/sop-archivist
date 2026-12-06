"""결과 Excel 서비스 — 묶음을 한 번 읽어(load_snapshot) 시트를 짓고(export_rows), 미리보기(남은 일 목록 + 시트마다 500행)와
.xlsx 파일을 낸다(N11-R6 · R7 · R8). 받기는 `bundle_events`에 `export` 한 줄을 남긴다(revision은 그대로 — 묶음을 바꾸지 않는다).

남은 일 목록은 항목 하나가 함수 하나다(UNRESOLVED_CHECKS) — 모듈이 들어오면 그 모듈이 제 항목 함수를 더한다(바뀐 행인데 사유 없음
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
from app.sop.asis import build_heading_text
from app.sop.asis_groups import find_order_breaks, pick_visible_lines
from app.sop.axis import is_plant_undecided, load_axis_names
from app.sop.constants import ASIS_SIDE, SOURCE_GROUP, SOURCE_LINE, TARGET_NODE, TOBE_SIDE
from app.sop.events import record_event
from app.sop.excel_export import build_export_file_name, build_workbook
from app.sop.icon_dictionary import count_unnamed_icons, load_icon_names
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
    count_changed_rows,
    count_export,
    resolve_groups,
)
from app.sop.mapping_rules import STATE_PARTIAL, STATE_UNASSIGNED
from app.sop.template_rules import is_old_format
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Mapping, TobeNode
from app.sop.tobe_live import select_live_nodes
from app.sop import sheet_model
from app.sop.sheet_model import ChangeSegment, RowMeta, Sheet, SheetBand, WorkbookModel, limit_window
from app.sop.unchanged import judge_with_inputs, load_compare_inputs
from app.sop.unchanged_rules import is_changed_without_justification

logger = logging.getLogger(__name__)

READY_STATUS = "ready"
FAILED_STATUSES = ("rejected", "failed")
EVENT_EXPORT = "export"
FILE_NAME_TITLE = "Restructuring"  # 파일 이름 = 묶음 코드 · Restructuring · KST 시각(build_export_file_name)
WARNING_TRACKED = "tracked_changes_accepted"
WARNING_SECTION_NUMBER = "suspicious_section_number"


# --- 한 번 읽기 ---


async def load_snapshot(session: AsyncSession, bundle: Bundle) -> BundleSnapshot:
    """묶음의 문서 · As-is 묶음과 줄 · To-be 마디 · 매핑 · 아이콘 이름을 한 번에(값 목록 이름 하나 포함) — 행 짓기는 이 값만 본다(N11-R1)."""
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
            select_live_nodes(
                TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.level, TobeNode.label, TobeNode.number_parts,
            )
            .where(TobeNode.document_id.in_(tobe_ids))
        ):
            nodes[node.id] = SnapNode(
                id=node.id, document_id=node.document_id, parent_id=node.parent_id, level=node.level, label=node.label,
                number_parts=tuple(node.number_parts or ()),
            )
    rows = list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle.id).order_by(Mapping.id)))
    # 바뀌지 않음(N10-R8)과 Change summary가 같은 견줄 재료를 쓴다 — 대상 마디마다 To-be 줄을 한 번 읽는다
    inputs = await load_compare_inputs(session, bundle.id, bundle.output_lang, rows, rows)
    states = judge_with_inputs(inputs, rows)
    target_nodes = {row.target_node_id for row in rows if row.target_kind == TARGET_NODE and row.target_node_id is not None}
    icon_names = await load_icon_names(session, bundle.id, bundle.output_lang)  # Simple Description의 `[이름]`(N06)
    mappings = tuple(
        SnapMapping(
            id=row.id, source_kind=row.source_kind, source_id=row.source_id, target_kind=row.target_kind,
            target_node_id=row.target_node_id, position=row.position, justification_extra=row.justification_extra,
            unchanged_state=state.effective if (state := states.get(row.id)) is not None else None,
        )
        for row in rows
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
        nodes=nodes, mappings=mappings, icon_names=icon_names,
        unnamed_icons=await count_unnamed_icons(session, bundle, icon_names),
        tobe_lines={node_id: tuple(inputs.list_tobe_lines(node_id)) for node_id in target_nodes},
    )


# --- 남은 일 목록 (항목 하나 = 함수 하나) ---


MAX_UNRESOLVED_GROUPS = 200  # 항목마다 줄로 보낼 묶음 수 상한 — 수천 묶음이어도 응답이 부풀지 않는다(수는 count가 전부 센다). 올리면 Export 목록이 길어진다
TITLE_MAX_CHARS = 160  # 묶음 첫 줄 글을 자르는 길이 — 화면은 두 줄까지만 보인다


class UnresolvedGroup(BaseModel):
    """남은 일 항목에 든 번호 묶음 하나 — Export 남은 일 줄(번호 · 글 · Assign →)이 그린다. Excel 차례."""

    group_id: int
    position: int  # Excel 차례(0부터) — 여러 항목에 든 묶음을 화면이 한 줄로 합쳐 이 차례로 놓는다
    key: str  # 묶음 열쇠("7.4.1" · "(front)")
    doc_no: str  # As-is 문서 번호(없으면 빈 글)
    title: str  # Assign As-is Tree 줄과 같은 제목(asis.build_heading_text — 번호를 뺀 머리 글, 없으면 빈 글)


class UnresolvedItem(BaseModel):
    """남은 일 한 항목 — count가 0이면 화면이 ✓로 접는다. notice는 알림만(남은 일 수에 넣지 않는다)."""

    key: str  # 화면 문구 열쇠 export.unresolved.<key>
    count: int
    href: str | None  # 그 자리로 가는 앱 안 주소(Go), 갈 곳이 없으면 None
    notice: bool = False
    groups: list[UnresolvedGroup] = []  # 묶음 단위 항목만(미배정 · 일부 · 번호 튐 · 사유 없음) — 앞 MAX_UNRESOLVED_GROUPS개, Excel 차례
    groups_truncated: bool = False  # 묶음이 더 있는데 상한에서 잘랐다 — 화면은 이 값만 보고 "나머지는 Assign에서"를 알린다


@dataclass(frozen=True)
class UnresolvedContext:
    bundle_id: int
    snapshot: BundleSnapshot
    resolved: Sequence[ResolvedGroup]


def _documents_href(ctx: UnresolvedContext) -> str:
    return f"/bundles/{ctx.bundle_id}"


def _describe_groups(ctx: UnresolvedContext, group_ids: Sequence[int]) -> tuple[list[UnresolvedGroup], bool]:
    """묶음 id들을 Excel 차례(ctx.resolved)로 줄 재료로 — 앞 MAX_UNRESOLVED_GROUPS개와 잘렸는지. 제목은 Assign As-is Tree 줄과 같은 함수."""
    wanted = set(group_ids)
    described = []
    for position, item in enumerate(ctx.resolved):
        if item.group.id not in wanted:
            continue
        if len(described) >= MAX_UNRESOLVED_GROUPS:
            return described, True
        visible = pick_visible_lines(item.group.lines, ctx.snapshot.output_lang)
        described.append(
            UnresolvedGroup(
                group_id=item.group.id, position=position, key=item.group.key, doc_no=item.document.doc_no,
                title=build_heading_text(line for line, _ in visible)[:TITLE_MAX_CHARS],
            ),
        )
    return described, False


def _build_group_item(ctx: UnresolvedContext, key: str, found: Sequence[int], href: str | None) -> UnresolvedItem:
    groups, is_truncated = _describe_groups(ctx, found)
    return UnresolvedItem(key=key, count=len(found), href=href, groups=groups, groups_truncated=is_truncated)


def _count_groups(ctx: UnresolvedContext, key: str, state: str) -> UnresolvedItem:
    """그 상태의 묶음 수 — Go는 Excel 차례로 첫 묶음을 배정 화면에서 연다."""
    found = [item.group.id for item in ctx.resolved if item.state == state]
    href = f"/bundles/{ctx.bundle_id}/assign?group={found[0]}" if found else None
    return _build_group_item(ctx, key, found, href)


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
    return _build_group_item(ctx, "orderBreaks", found, href)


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


def _find_source_group(ctx: UnresolvedContext, source_kind: str, source_id: int) -> int | None:
    """매핑 행의 As-is 대상이 든 번호 묶음 — 묶음은 그 묶음, 줄은 그 줄의 묶음."""
    for item in ctx.resolved:
        if (
            (source_kind == SOURCE_GROUP and item.group.id == source_id)
            or (source_kind == SOURCE_LINE and any(line.id == source_id for line in item.group.lines))
        ):
            return item.group.id
    return None


def _list_justification_groups(ctx: UnresolvedContext) -> list[int]:
    """사유 없는 바뀐 행이 묶음 · 줄 자신에게 있는 묶음 id — 배정 화면에서 사유를 쓸 수 있는 것만(문서째 행은 수에만 든다)."""
    line_group = {line.id: item.group.id for item in ctx.resolved for line in item.group.lines}
    found = []
    for row in ctx.snapshot.mappings:
        if not is_changed_without_justification(row.unchanged_state, row.justification_extra):
            continue
        if row.source_kind == SOURCE_GROUP:
            found.append(row.source_id)
        elif row.source_kind == SOURCE_LINE and row.source_id in line_group:
            found.append(line_group[row.source_id])
    return found


def check_changed_without_justification(ctx: UnresolvedContext) -> UnresolvedItem:
    """바뀐 행인데 사람 Justification이 빈 매핑 행(N10, 사용자 결정 2026-12-06 — 판정 `unchanged_rules.is_changed_without_justification`).
    막지 않는다. 수는 모든 행(문서째 행도 Excel에 나간다), Go는 배정 화면에서 고칠 수 있는 첫 행 — 묶음 · 줄 자신의 행 — 의 묶음이다(문서째
    행은 묶음을 골라도 물려받은 칩만 보여 고칠 칸이 없다). 그런 행이 없으면 Go가 없다."""
    count = count_changed_rows(ctx.snapshot.mappings)[1]
    first = next(
        (
            row for row in ctx.snapshot.mappings
            if is_changed_without_justification(row.unchanged_state, row.justification_extra)
            and row.source_kind in (SOURCE_GROUP, SOURCE_LINE)
        ),
        None,
    )
    group_id = _find_source_group(ctx, first.source_kind, first.source_id) if first is not None else None
    href = f"/bundles/{ctx.bundle_id}/assign?group={group_id}" if group_id is not None else None
    groups, is_truncated = _describe_groups(ctx, _list_justification_groups(ctx))
    return UnresolvedItem(key="changedNoJustification", count=count, href=href, groups=groups, groups_truncated=is_truncated)


def check_old_format_tobe(ctx: UnresolvedContext) -> UnresolvedItem:
    """옛 꼴 점수인데 To-be로 둔 문서(N05) — 막지 않는다. 판정은 `template_rules.is_old_format` 하나."""
    count = sum(
        1 for document in ctx.snapshot.documents
        if document.side == TOBE_SIDE and document.status == READY_STATUS and is_old_format(document.template_score)
    )
    return UnresolvedItem(key="oldFormatTobe", count=count, href=_documents_href(ctx))


def check_unnamed_icons(ctx: UnresolvedContext) -> UnresolvedItem:
    """이름 없는 아이콘 종류(N06) — 막지 않는다. Go는 묶음 아이콘 판."""
    return UnresolvedItem(key="unnamedIcons", count=ctx.snapshot.unnamed_icons, href=f"/bundles/{ctx.bundle_id}/icons")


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
    check_changed_without_justification,
    check_old_format_tobe,
    check_unnamed_icons,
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
    # 서식 있는 칸(Change summary) — 칸 자리(cells 0부터) → 조각. 그 칸의 cells 글은 조각 글을 이은 것과 같다. 화면은 같은 색으로 그린다
    segments: dict[int, list[ChangeSegment]] = {}


class PreviewSheetOut(BaseModel):
    name: str
    headers: list[str]
    rows: list[PreviewRowOut]  # 머리 줄 없이 앞 MAX_PREVIEW_ROWS행(around_group이면 그 묶음 첫 행을 가운데로 한 창)
    total: int  # 파일의 자료 행 수
    widths: list[int]  # 열 비율(미리보기 폭)
    bands: list[SheetBand]  # 머리 위 띠(Restructuring의 As-is · To-be) — 화면만
    column_keys: list[str] | None


class ExportPreviewOut(BaseModel):
    file_name: str
    remaining: int
    unresolved: list[UnresolvedItem]
    sheets: list[PreviewSheetOut]


def _build_preview_sheet(sheet: Sheet, max_rows: int, around_group_id: int | None) -> PreviewSheetOut:
    header, body = sheet.rows[0], sheet.rows[1:]
    if around_group_id is not None:
        # 머리 줄 하나 + 자료 max_rows행 — 그 묶음의 첫 행을 가운데로(없으면 앞에서부터, 묶음이 meta에 없는 시트도 앞에서부터)
        body = limit_window(sheet, head_rows=1, around_unit_id=None, max_rows=max_rows + 1, around_group_id=around_group_id).rows[1:]
    return PreviewSheetOut(
        name=sheet.name, headers=[cell.text for cell in header.cells],
        rows=[
            PreviewRowOut(
                cells=[cell.text for cell in row.cells], meta=row.meta,
                segments={index: cell.segments for index, cell in enumerate(row.cells) if cell.segments},
            )
            for row in body[:max_rows]
        ],
        total=len(sheet.rows) - 1, widths=list(sheet.fit_widths or sheet.widths), bands=sheet.bands, column_keys=sheet.column_keys,
    )


def _make_stamp(actor: str, app_version: str) -> ExportStamp:
    return ExportStamp(exported_by=actor, exported_at=now(), app_version=app_version)


async def load_export_preview(
    session: AsyncSession, bundle: Bundle, *, actor: str, app_version: str, around_group_id: int | None = None
) -> ExportPreviewOut:
    """남은 일 목록과 시트 셋의 미리보기(N11-R7 · R8) — 시트마다 앞 MAX_PREVIEW_ROWS행, total은 파일의 행 수.
    around_group_id(배정 화면 바닥 시트, D23)면 시트마다 그 묶음의 첫 행을 가운데로 한 창 — 긴 묶음의 뒤쪽 문서도 행이 실린다."""
    max_rows = sheet_model.MAX_PREVIEW_ROWS  # 부를 때 읽는다 - 시험이 상한을 줄여 창을 본다
    stamp = _make_stamp(actor, app_version)
    built = build_export(await load_snapshot(session, bundle), stamp)
    unresolved = list_unresolved(UnresolvedContext(bundle_id=bundle.id, snapshot=built.snapshot, resolved=built.resolved))
    return ExportPreviewOut(
        file_name=build_export_file_name(bundle.id, FILE_NAME_TITLE, stamp.exported_at), remaining=count_remaining(unresolved),
        unresolved=unresolved, sheets=[_build_preview_sheet(sheet, max_rows, around_group_id) for sheet in built.sheets],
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
