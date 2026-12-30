"""결과 Excel 서비스 — 묶음을 한 번 읽어(load_snapshot) 시트를 짓고(export_rows), 미리보기(남은 일 목록 + 시트마다 500행)와
.xlsx 파일을 낸다(N11-R6 · R7 · R8). 받기는 `bundle_events`에 `export` 한 줄을 남긴다(revision은 그대로 — 묶음을 바꾸지 않는다).

남은 일 목록은 항목 하나가 함수 하나다(UNRESOLVED_CHECKS) — 모듈이 들어오면 그 모듈이 제 항목 함수를 더한다(바뀐 행인데 사유 없음
N10 · 이름 없는 아이콘 N06 · 번호 튐 N16 · 공장을 정하지 않은 As-is N07 · 옛 꼴로 둔 To-be N05). 어느 항목도 받기를 막지 않는다.
원문 글은 로그에 남기지 않는다.
"""

import asyncio
import logging
from collections.abc import Callable, Collection, Iterable, Sequence
from dataclasses import dataclass, replace
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.axis import is_plant_undecided, load_axis_names
from app.sop.change_summary import cap_cell_text, read_segments
from app.sop.constants import ASIS_SIDE, SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE, TOBE_SIDE
from app.sop.events import record_event
from app.sop.excel_export import build_result_file_name, build_workbook
from app.sop.export_layout import build_file_sheets
from app.sop.icon_dictionary import count_unnamed_icons, load_icon_names
from app.sop.export_rows import (
    BundleSnapshot,
    ExportStamp,
    ResolvedParagraph,
    RowSource,
    SnapDocument,
    SnapLine,
    SnapMapping,
    SnapMark,
    SnapParagraph,
    SnapTargetLine,
    build_documents_sheet,
    build_info_sheet,
    build_restructuring_rows,
    build_restructuring_sheet,
    count_export,
    list_missing_fields,
    list_row_sources,
    resolve_paragraphs,
)
from app.sop.mapping_rules import STATE_EMPTY, STATE_PARTIAL, STATE_UNASSIGNED
from app.sop.template_rules import is_old_format
from app.sop.models import Bundle, Document, Mapping
from app.sop.paragraph_store import load_side
from app.sop import sheet_model
from app.sop.sheet_model import R_COLUMN_KEYS, PreviewSheetOut, Sheet, SheetRow, TargetStep, WorkbookModel, build_preview_sheet
from app.sop.step_levels import STEP_RULES
from app.sop.tobe_coverage import list_remaining
from app.sop.tobe_marks import is_asis_row, load_mark_cards
from app.sop.unchanged import judge_rows

logger = logging.getLogger(__name__)

READY_STATUS = "ready"
FAILED_STATUSES = ("rejected", "failed")
EVENT_EXPORT = "export"
WARNING_TRACKED = "tracked_changes_accepted"
RowLayout = Literal["one", "each"]  # constants.ROW_LAYOUTS


# --- 한 번 읽기 ---


async def _load_marks(session: AsyncSession, bundle: Bundle) -> tuple[SnapMark, ...]:
    """Excel에 실은 To-be 문단 — 칸 글은 New 탭의 카드와 같은 값(row_cards.CardContext.build_out)."""
    cards, context = await load_mark_cards(session, bundle)
    marks = []
    for card in cards:
        if card.target.paragraph_id is None:
            continue
        out = context.build_out(card)
        summary = out.change_summary
        marks.append(SnapMark(
            mapping_id=card.id, paragraph_id=card.target.paragraph_id, justification=cap_cell_text(out.justification),
            change_summary=summary.text if summary is not None else "",
            change_summary_segments=tuple(summary.segments or ()) if summary is not None else (),
            step_level=context.rows_by_id[card.id].step_level,
        ))
    return tuple(marks)


async def _read_revision(session: AsyncSession, bundle_id: int) -> int | None:
    """DB의 지금 revision — 세션이 들고 있는 Bundle 객체(요청 처음의 값)를 거치지 않고 칸만 읽는다."""
    return await session.scalar(select(Bundle.revision).where(Bundle.id == bundle_id))


async def load_snapshot(session: AsyncSession, bundle: Bundle) -> BundleSnapshot:
    """한 장면의 스냅숏 — 읽기는 잠금 없이 문장 열 개 남짓이라, 그 사이에 남의 쓰기(문단 조작 · 다시 읽기 · 저장)가 커밋되면 매핑과
    문단이 서로 다른 때의 것이 된다(사라진 대상이 조용히 빈칸으로 나간다). 묶음의 쓰기는 모두 revision을 올리니 앞뒤 값이 다르면 한 번
    다시 읽는다 — 받기를 묶음 잠금 뒤에 세우지 않으려고 잠그지 않는다. 다시 읽는 동안 또 바뀌면 그 읽기를 그대로 쓴다."""
    before = await _read_revision(session, bundle.id)
    snapshot = await _read_snapshot(session, bundle)
    if await _read_revision(session, bundle.id) == before:
        return replace(snapshot, revision=before or bundle.revision)  # bundle 객체의 값은 요청 처음의 것이라 그 사이의 저장만큼 뒤질 수 있다
    logger.info("export: bundle=%d changed while reading, reading once more", bundle.id)
    session.expire_all()  # 이미 읽은 행 객체(매핑 등)는 같은 문장을 다시 돌려도 옛 값을 쥐고 있다
    await session.refresh(bundle)  # 부르는 쪽이 이 객체를 계속 읽는다 — 만료된 채 두면 async 세션에서 읽을 수 없다
    return replace(await _read_snapshot(session, bundle), revision=bundle.revision)


async def _read_snapshot(session: AsyncSession, bundle: Bundle) -> BundleSnapshot:
    """묶음의 문서 · 두 쪽의 문단과 줄 · 매핑 · 아이콘 이름을 한 번에(값 목록 이름 하나 포함) — 행 짓기는 이 값만 본다(N11-R1).
    문단 · 줄은 두 쪽 같은 읽기(paragraph_store.load_side)로 읽어 대표 줄 제목 · 번호 튐 판정을 화면과 나눠 쓴다(G15)."""
    documents = list(await session.execute(
        select(
            Document.id, Document.side, Document.status, Document.kind, Document.doc_no, Document.version, Document.title,
            Document.file_name, Document.warnings, Document.axis_plants, Document.axis_instruments, Document.axis_source,
            Document.template_score,
        ).where(Document.bundle_id == bundle.id).order_by(Document.id)
    ))
    axis_names = await load_axis_names(session)
    rows = list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle.id, is_asis_row()).order_by(Mapping.id)))
    wanted_lines = {row.target_line_id for row in rows if row.target_kind == TARGET_LINE and row.target_line_id is not None}
    paragraphs_of: dict[int, tuple[SnapParagraph, ...]] = {}
    line_places: dict[int, SnapTargetLine] = {}
    for view in [*await load_side(session, bundle.id, ASIS_SIDE), *await load_side(session, bundle.id, TOBE_SIDE)]:
        if view.side == TOBE_SIDE and wanted_lines:  # 줄 대상의 자리 — 행 묶음 · Step No. 표지(설계 §5.6)
            line_places.update(
                (line.id, SnapTargetLine(paragraph_id=line.paragraph_id, marker=line.marker, order=line.order_index))
                for line in view.lines if line.id in wanted_lines
            )
        lines_of: dict[int, list[SnapLine]] = {}
        if view.side == ASIS_SIDE:  # To-be 줄은 견줄 줄(target_lines)로만 쓴다 — 두 번 싣지 않는다
            for line in view.lines:
                lines_of.setdefault(line.paragraph_id, []).append(SnapLine(
                    id=line.id, kind=line.kind, lang=line.lang, text=line.text, number_hidden_len=line.number_hidden_len,
                    hidden=line.hidden, icon_tokens=tuple(line.icon_tokens), table_index=line.table_index,
                ))
        paragraphs_of[view.document_id] = tuple(
            SnapParagraph(
                id=item.id, label=item.label, label_kind=item.label_kind, level=item.level, title=item.title,
                order_break=item.order_break, lines=tuple(lines_of.get(item.id, ())), name=item.name,
            )
            for item in view.paragraphs
        )
    states = await judge_rows(session, bundle.id, rows, rows)  # 바뀌지 않음(N10-R8)
    icon_names = await load_icon_names(session, bundle.id)  # Simple Description의 `[이름]`(N06)
    mappings = tuple(
        SnapMapping(
            id=row.id, source_kind=row.source_kind, source_id=row.source_id, target_kind=row.target_kind,
            target_paragraph_id=row.target_paragraph_id, target_line_id=row.target_line_id, position=row.position,
            justification_extra=row.justification_extra, change_summary=row.change_summary,
            change_summary_segments=read_segments(row.change_summary_segments),
            unchanged_state=state.effective if (state := states.get(row.id)) is not None else None, step_level=row.step_level,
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
                paragraphs=paragraphs_of.get(row.id, ()),
            )
            for row in documents
        ),
        mappings=mappings, icon_names=icon_names,
        unnamed_icons=await count_unnamed_icons(session, bundle, icon_names),
        tobe_line_places=line_places, marks=await _load_marks(session, bundle), row_layout=bundle.row_layout,
        remaining_tobe=len(await list_remaining(session, bundle)),
    )


# --- 남은 일 목록 (항목 하나 = 함수 하나) ---


MAX_UNRESOLVED_PARAGRAPHS = 200  # 항목마다 줄로 보낼 문단 수 상한 — 수천 문단이어도 응답이 부풀지 않는다(수는 count가 전부 센다). 올리면 Export 목록이 길어진다
TITLE_MAX_CHARS = 160  # 문단 제목을 자르는 길이 — 화면은 두 줄까지만 보인다


class UnresolvedParagraph(BaseModel):
    """남은 일 항목에 든 As-is 문단 하나 — Export 남은 일 줄(번호 · 글 · Assign →)이 그린다. Excel 차례."""

    paragraph_id: int
    position: int  # Excel 차례(0부터) — 여러 항목에 든 문단을 화면이 한 줄로 합쳐 이 차례로 놓는다
    label: str  # 문단 번호 글("7.4.1" · 번호 없는 문단은 빈 글)
    doc_no: str  # As-is 문서 번호(없으면 빈 글)
    title: str  # Assign As-is 문단 행과 같은 제목(paragraph_store.ParagraphView.title — 번호를 뺀 대표 줄 글, 없으면 빈 글)


class UnresolvedItem(BaseModel):
    """남은 일 한 항목 — count가 0이면 화면이 ✓로 접는다. notice는 알림만(남은 일 수에 넣지 않는다)."""

    key: str  # 화면 문구 열쇠 export.unresolved.<key>
    count: int
    href: str | None  # 그 자리로 가는 앱 안 주소(Go), 갈 곳이 없으면 None
    notice: bool = False
    paragraphs: list[UnresolvedParagraph] = []  # 문단 단위 항목만(미배정 · 일부 · 번호 튐 · 사유 없음) — 앞 MAX_UNRESOLVED_PARAGRAPHS개, Excel 차례
    paragraphs_truncated: bool = False  # 문단이 더 있는데 상한에서 잘랐다 — 화면은 이 값만 보고 "나머지는 Assign에서"를 알린다


@dataclass(frozen=True)
class UnresolvedContext:
    bundle_id: int
    snapshot: BundleSnapshot
    resolved: Sequence[ResolvedParagraph]


def _documents_href(ctx: UnresolvedContext) -> str:
    return f"/bundles/{ctx.bundle_id}"


def _describe_paragraphs(ctx: UnresolvedContext, paragraph_ids: Sequence[int]) -> tuple[list[UnresolvedParagraph], bool]:
    """문단 id들을 Excel 차례(ctx.resolved)로 줄 재료로 — 앞 MAX_UNRESOLVED_PARAGRAPHS개와 잘렸는지. 제목은 화면 문단 행과 같은 값."""
    wanted = set(paragraph_ids)
    described = []
    for position, item in enumerate(ctx.resolved):
        if item.paragraph.id not in wanted:
            continue
        if len(described) >= MAX_UNRESOLVED_PARAGRAPHS:
            return described, True
        described.append(
            UnresolvedParagraph(
                paragraph_id=item.paragraph.id, position=position, label=item.paragraph.label, doc_no=item.document.doc_no,
                title=item.paragraph.title[:TITLE_MAX_CHARS],
            ),
        )
    return described, False


def _build_paragraph_item(ctx: UnresolvedContext, key: str, found: Sequence[int], href: str | None) -> UnresolvedItem:
    paragraphs, is_truncated = _describe_paragraphs(ctx, found)
    return UnresolvedItem(key=key, count=len(found), href=href, paragraphs=paragraphs, paragraphs_truncated=is_truncated)


def _count_paragraphs(ctx: UnresolvedContext, key: str, state: str) -> UnresolvedItem:
    """그 상태의 As-is 문단 수 — Go는 Excel 차례로 첫 문단을 배정 화면에서 연다."""
    found = [item.paragraph.id for item in ctx.resolved if item.state == state]
    href = f"/bundles/{ctx.bundle_id}/assign?paragraph={found[0]}" if found else None
    return _build_paragraph_item(ctx, key, found, href)


def check_unassigned_paragraphs(ctx: UnresolvedContext) -> UnresolvedItem:
    return _count_paragraphs(ctx, "unassignedParagraphs", STATE_UNASSIGNED)


def check_partial_paragraphs(ctx: UnresolvedContext) -> UnresolvedItem:
    return _count_paragraphs(ctx, "partialParagraphs", STATE_PARTIAL)


def check_order_breaks(ctx: UnresolvedContext) -> UnresolvedItem:
    """번호가 튄 As-is 문단(⚠, 판정 `paragraphs.find_label_breaks` 하나 — 짚기만 하고 고치지 않는다). 보이는 내용 줄이 있는 문단만 센다
    (숨은 문단은 Excel에 없다). Go는 첫 자리의 문단을 배정 화면에서 연다. 막지 않는다."""
    found = [item.paragraph.id for item in ctx.resolved if item.paragraph.order_break and item.state != STATE_EMPTY]
    href = f"/bundles/{ctx.bundle_id}/assign?paragraph={found[0]}" if found else None
    return _build_paragraph_item(ctx, "orderBreaks", found, href)


def _count_warned(ctx: UnresolvedContext, kind: str, side: str | None) -> int:
    return sum(
        1 for document in ctx.snapshot.documents
        if document.status == READY_STATUS and (side is None or document.side == side)
        and any(warning.get("kind") == kind for warning in document.warnings)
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


def _new_tab_href(ctx: UnresolvedContext, *, decided: bool = False) -> str:
    """배정 화면 New 탭의 남은 것 — decided면 정한 것(실은 행의 글을 고치는 자리)."""
    return f"/bundles/{ctx.bundle_id}/assign?tab={'decided' if decided else 'new'}"


def check_tobe_only(ctx: UnresolvedContext) -> UnresolvedItem:
    """싣지도 빼지도 않은 To-be에만 있는 문단 · 새 줄(새로 더함) — 막지 않는다. Go는 배정 화면의 New 탭."""
    return UnresolvedItem(key="tobeOnly", count=ctx.snapshot.remaining_tobe, href=_new_tab_href(ctx))


def _build_changed_row_item(ctx: UnresolvedContext, key: str, is_missing: Callable[[RowSource | SnapMark], bool]) -> UnresolvedItem:
    """바뀐 행의 빈 칸 하나 — 칸과 같은 기준(RowSource)으로 센다. 막지 않는다. 수는 Excel 행 전부(행 묶기를 따른다, 문서째 행만 덮는 행도 나간다), 문단 줄 · Go는
    배정 화면에서 쓸 수 있는 행 — 문단 · 줄 자신의 매핑 행이 덮는 행 — 의 문단이다(문서째 행만 덮으면 문단을 골라도 물려받은 칩만 보여 고칠 칸이
    없다). 실은 To-be 행은 수에 들고 As-is 문단 줄은 없다 — 그런 행만 남았으면 Go가 New 탭의 정한 것이다. 갈 행이 없으면 Go가 없다."""
    missing = [source for source in list_row_sources(ctx.snapshot, ctx.resolved) if is_missing(source)]
    editable = [
        source.resolved.paragraph.id
        for source in missing
        if any(item.source_kind in (SOURCE_PARAGRAPH, SOURCE_LINE) for item in source.covering)
    ]
    paragraph_ids = list(dict.fromkeys(editable))
    n_marks = sum(1 for mark in ctx.snapshot.marks if is_missing(mark))
    href = f"/bundles/{ctx.bundle_id}/assign?paragraph={paragraph_ids[0]}" if paragraph_ids else _new_tab_href(ctx, decided=True) if n_marks else None
    paragraphs, is_truncated = _describe_paragraphs(ctx, paragraph_ids)
    return UnresolvedItem(key=key, count=len(missing) + n_marks, href=href, paragraphs=paragraphs, paragraphs_truncated=is_truncated)


def check_changed_without_summary(ctx: UnresolvedContext) -> UnresolvedItem:
    """바뀐 행인데 Change summary를 넣지 않은 자료 행(사용자 결정 2026-12-11 — 칸은 빈 채 나간다, 판정 RowSource.lacks_change_summary)."""
    return _build_changed_row_item(ctx, "changedNoSummary", lambda source: source.lacks_change_summary)


def check_changed_without_justification(ctx: UnresolvedContext) -> UnresolvedItem:
    """바뀐 행인데 Justification 칸이 빈 자료 행(N10, 사용자 결정 2026-12-06 — 판정 RowSource.lacks_justification)."""
    return _build_changed_row_item(ctx, "changedNoJustification", lambda source: source.lacks_justification)


def check_old_format_tobe(ctx: UnresolvedContext) -> UnresolvedItem:
    """옛 꼴 점수인데 To-be로 둔 문서(N05) — 막지 않는다. 판정은 `template_rules.is_old_format` 하나."""
    count = sum(
        1 for document in ctx.snapshot.documents
        if document.side == TOBE_SIDE and document.status == READY_STATUS and is_old_format(document.template_score)
    )
    return UnresolvedItem(key="oldFormatTobe", count=count, href=_documents_href(ctx))


def check_unnamed_icons(ctx: UnresolvedContext) -> UnresolvedItem:
    """이름 없는 아이콘 종류(N06) — 막지 않는다. Go는 묶음 아이콘 판."""
    return UnresolvedItem(key="unnamedIcons", count=ctx.snapshot.unnamed_icons, href=None)  # 화면이 아이콘 이름 창을 연다(페이지 없음)


def check_tracked_changes(ctx: UnresolvedContext) -> UnresolvedItem:
    """변경 추적을 수락한 모습으로 읽은 문서 — 알림만."""
    return UnresolvedItem(
        key="trackedChanges", count=_count_warned(ctx, WARNING_TRACKED, None), href=_documents_href(ctx), notice=True,
    )


UNRESOLVED_CHECKS: tuple[Callable[[UnresolvedContext], UnresolvedItem], ...] = (
    check_unassigned_paragraphs,
    check_partial_paragraphs,
    check_tobe_only,
    check_order_breaks,
    check_failed_documents,
    check_undecided_plants,
    check_changed_without_summary,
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


class FillableOut(BaseModel):
    """"바뀌지 않은 행 채우기"가 채울 자료 행 수 — 미리보기에 안 실린 행까지. rows는 두 칸 가운데 하나라도 빈 행."""

    rows: int
    change_summary: int
    justification: int


def _count_fillable(rows: Sequence[SheetRow]) -> FillableOut:
    """두 칸의 빈 칸 수 — 행의 meta.fill_cols를 센다(판정은 unchanged_rules.list_fill_fields)."""
    cols = [row.meta.fill_cols for row in rows if row.meta is not None and row.meta.fill_cols]
    return FillableOut(
        rows=len(cols), change_summary=sum(R_COLUMN_KEYS.index("change") in item for item in cols),
        justification=sum(R_COLUMN_KEYS.index("justification") in item for item in cols),
    )


class MissingOut(BaseModel):
    """표에서 바로 쓸 빈 칸 수(meta.missing_cols) — 미리보기에 안 실린 행까지. locked_rows는 문서째 보내 여기서 못 쓰는 행(남은 일에는 든다)."""

    change_summary: int
    justification: int
    locked_rows: int


class StepCountsOut(BaseModel):
    """표 전체의 To-be Step No. 필 수와 규칙(step_levels.STEP_RULES 차례)마다 글이 바뀔 필 수 — 미리보기에 안 실린 행까지. 긴 묶음의 머리 단추가 쓴다."""

    total: int
    changes: list[int]


def _list_steps(rows: Iterable[SheetRow]) -> list[TargetStep]:
    return [step for row in rows if row.meta is not None for group in row.meta.groups for step in group.steps if step.text]


def _count_steps(rows: Sequence[SheetRow]) -> StepCountsOut:
    steps = _list_steps(rows)
    return StepCountsOut(total=len(steps), changes=[
        sum(any(place.card_id is not None and place.levels[place.rules[at]] != step.text for place in step.places) for step in steps)
        for at in range(len(STEP_RULES))
    ])


def _count_missing(rows: Sequence[SheetRow], sources: Iterable[RowSource]) -> MissingOut:
    cols = [row.meta.missing_cols for row in rows if row.meta is not None and row.meta.missing_cols]
    return MissingOut(
        change_summary=sum(R_COLUMN_KEYS.index("change") in item for item in cols),
        justification=sum(R_COLUMN_KEYS.index("justification") in item for item in cols),
        locked_rows=sum(1 for source in sources if source.card_id is None and list_missing_fields(source)),
    )


def _keep_missing_rows(sheet: Sheet, keep_cards: Collection[int]) -> Sheet:
    """쓸 칸이 빈 행만(머리 줄은 그대로) — keep_cards는 화면이 방금 쓴 행이라 채워졌어도 남긴다. 윗행이 빠진 행은 병합된 듯 흐리지 않는다."""
    rows, is_above_kept = [sheet.rows[0]], False
    for row in sheet.rows[1:]:
        meta = row.meta
        if meta is None or not (meta.missing_cols or meta.card_id in keep_cards):
            is_above_kept = False
            continue
        rows.append(row if is_above_kept else row.model_copy(update={"meta": meta.model_copy(update={"shared_cols": []})}))
        is_above_kept = True
    return sheet.model_copy(update={"rows": rows})


@dataclass(frozen=True)
class BuiltExport:
    sheets: list[Sheet]
    resolved: list[ResolvedParagraph]
    snapshot: BundleSnapshot
    n_rows: int
    fillable: FillableOut
    missing: MissingOut
    steps: StepCountsOut


def build_export(snapshot: BundleSnapshot, stamp: ExportStamp) -> BuiltExport:
    resolved = resolve_paragraphs(snapshot)
    rows = build_restructuring_rows(snapshot, resolved)
    sheets = [
        build_restructuring_sheet(rows), build_documents_sheet(snapshot),
        build_info_sheet(snapshot, count_export(resolved, rows), stamp),
    ]
    return BuiltExport(
        sheets=sheets, resolved=resolved, snapshot=snapshot, n_rows=len(rows), fillable=_count_fillable(rows),
        missing=_count_missing(rows, list_row_sources(snapshot, resolved)), steps=_count_steps(rows),
    )


class ExportPreviewOut(BaseModel):
    revision: int  # 두 칸 고치기 · 바뀌지 않은 행 채우기가 싣는 묶음 revision
    row_layout: RowLayout  # 첫 시트의 행 묶기 — Excel도 같다
    fillable: FillableOut
    missing: MissingOut
    steps: StepCountsOut
    file_name: str
    remaining: int
    unresolved: list[UnresolvedItem]
    sheets: list[PreviewSheetOut]


def _make_stamp(actor: str, app_version: str) -> ExportStamp:
    return ExportStamp(exported_by=actor, exported_at=now(), app_version=app_version)


async def load_export_preview(
    session: AsyncSession, bundle: Bundle, *, actor: str, app_version: str, around_paragraph_id: int | None = None,
    only_missing: bool = False, keep_cards: Collection[int] = (),
) -> ExportPreviewOut:
    """남은 일 목록과 시트 셋의 미리보기(N11-R7 · R8) — 시트마다 앞 MAX_PREVIEW_ROWS행, total은 파일의 행 수.
    around_paragraph_id(배정 화면 바닥 시트, D23)면 시트마다 그 문단의 첫 행을 가운데로 한 창 — 긴 문서의 뒤쪽 문서도 행이 실린다.
    only_missing이면 첫 시트는 쓸 칸이 빈 행만(표의 "빈 칸만" — 500행을 넘는 묶음) 싣고 total도 그 수다."""
    max_rows = sheet_model.MAX_PREVIEW_ROWS  # 부를 때 읽는다 - 시험이 상한을 줄여 창을 본다
    stamp = _make_stamp(actor, app_version)
    built = build_export(await load_snapshot(session, bundle), stamp)
    unresolved = list_unresolved(UnresolvedContext(bundle_id=bundle.id, snapshot=built.snapshot, resolved=built.resolved))
    first, *others = built.sheets
    sheets = [_keep_missing_rows(first, frozenset(keep_cards)) if only_missing else first, *others]
    return ExportPreviewOut(
        revision=built.snapshot.revision, row_layout=built.snapshot.row_layout, fillable=built.fillable, missing=built.missing, steps=built.steps,
        file_name=build_result_file_name(bundle.title, stamp.exported_at), remaining=count_remaining(unresolved),
        unresolved=unresolved, sheets=[build_preview_sheet(sheet, max_rows, around_paragraph_id) for sheet in sheets],
    )


class ExportLayoutIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    row_layout: RowLayout


def set_row_layout(bundle: Bundle, row_layout: str, *, actor: str) -> None:
    """결과 표 · Excel의 행 묶기 — 매핑과 글을 바꾸지 않아 revision도 기록도 그대로다. 묶음의 값이라 구성원 모두에게 같다."""
    bundle.row_layout = row_layout
    logger.info("export: bundle=%d row_layout=%s by=%s", bundle.id, row_layout, actor)


async def find_fillable_cards(session: AsyncSession, bundle: Bundle) -> dict[int, tuple[str, ...]]:
    """"바뀌지 않은 행 채우기"가 채울 카드마다 빈 칸 — 미리보기의 fill_cols · FillableOut과 같은 행이다(To-be를 한 행에 모으면 그 행이 덮는 카드 모두)."""
    snapshot = await load_snapshot(session, bundle)
    return {
        card_id: source.fill_fields
        for source in list_row_sources(snapshot, resolve_paragraphs(snapshot)) if source.fill_fields
        for card_id in source.card_ids
    }


async def list_rule_cards(session: AsyncSession, bundle: Bundle, rule: str) -> dict[int, int]:
    """규칙 하나로 바꿀 때 카드마다 설 Step No. 단계 — 결과 표의 행 전부(500행 밖 · 실은 To-be까지). 문서째 보낸 곳은 고를 수 없어 뺀다."""
    at = STEP_RULES.index(rule)
    places = (place for step in _list_steps(build_restructuring_rows(await load_snapshot(session, bundle))) for place in step.places)
    return {place.card_id: place.rules[at] for place in places if place.card_id is not None}


@dataclass(frozen=True)
class ExportFile:
    file_name: str
    data: bytes
    revision: int  # 파일을 지은 장면의 것 — 화면이 보이는 표와 견준다
    row_layout: str


async def create_export_file(session: AsyncSession, bundle: Bundle, *, actor: str, app_version: str) -> ExportFile:
    """결과 Excel(N11-R6). 기록 한 줄을 더하고 커밋은 부르는 쪽이 한다."""
    stamp = _make_stamp(actor, app_version)
    built = build_export(await load_snapshot(session, bundle), stamp)
    file_name = build_result_file_name(bundle.title, stamp.exported_at)
    sheets = build_file_sheets(built.sheets, built.snapshot, stamp)
    # 파일 쓰기는 CPU 일이라 이벤트 루프 밖에서(최악 묶음 수천 행)
    data = await asyncio.to_thread(build_workbook, WorkbookModel(file_name=file_name, sheets=sheets))
    payload: dict[str, Any] = {"rows": built.n_rows, "file_name": file_name}
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_EXPORT, payload=payload)
    logger.info("export: bundle=%d rows=%d bytes=%d", bundle.id, built.n_rows, len(data))
    return ExportFile(file_name=file_name, data=data, revision=built.snapshot.revision, row_layout=built.snapshot.row_layout)
