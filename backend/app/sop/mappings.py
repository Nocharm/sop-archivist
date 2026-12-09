"""매핑 서비스 — 묶음의 매핑 읽기(행 · 묶음 상태 · 진행 수), 저장(set · add · clear · edit), 되돌리기, 사유 목록, 묶음의 Justification
고유값 · 일괄 바꾸기, As-is 대상을 지울 때 그 매핑 지우기. 커밋은 라우터가 한다.

물려받기와 묶음 상태는 `mapping_rules`의 함수가 정하고(G15) 여기는 그 결과를 응답 꼴로 싣는다 — 화면은 이 값을 그릴 뿐 다시
풀지 않는다. 쓰기는 묶음 쓰기의 꼴을 따른다: 묶음 잠금 → revision 대조(409 revision_conflict) → 바꾸기 → revision + 1 →
`bundle_events` 한 줄(`mappings.save` — 건드린 As-is 대상의 행 앞뒤 값, 원문 글은 없다). 그 한 줄이 되돌리기 한 번이다.
"""

from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.routers.admin import KstDatetime
from app.sop.asis_groups import is_content_line, pick_visible_lines
from app.sop.constants import (
    ASIS_SIDE,
    ORIGIN_HUMAN,
    ORIGIN_SEED,
    SOURCE_DOCUMENT,
    SOURCE_GROUP,
    SOURCE_LINE,
    TARGET_NODE,
    TOBE_SIDE,
)
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.examples import refresh_examples
from app.sop.icon_dictionary import count_unnamed_icons
from app.sop.identity_text import fold_blanks
from app.sop.mapping_rules import (
    STATE_ASSIGNED,
    STATE_EMPTY,
    STATE_PARTIAL,
    STATE_SPLIT,
    STATE_UNASSIGNED,
    SourceKey,
    SourceRef,
    Target,
    TargetRemoval,
    find_target_removal,
    index_rows,
    read_group_state,
    resolve_targets,
)
from app.sop.membership import lock_bundle
from app.sop.axis import count_undecided_asis
from app.sop.models import (
    AsisGroup,
    AsisLine,
    Bundle,
    BundleEvent,
    Document,
    JustificationPhrase,
    Mapping,
    MappingExample,
    SeedClear,
    TobeNode,
)
from app.sop.schemas import NO_NUL
from app.sop.tobe_live import find_retired_nodes, select_live_nodes
from app.sop.unchanged import CompareOut, UnchangedOut, UnchangedState, build_compare, judge_rows

READY_STATUS = "ready"
EVENT_SAVE = "mappings.save"
EVENT_UNDO = "mappings.undo"
# 문서 지우기 기록(documents.delete_document가 남긴다) — To-be 문서면 함께 지운 매핑의 As-is 대상을 `removed_sources`에 싣는다(D25)
EVENT_DOCUMENT_DELETE = "document.delete"
# To-be 다시 읽기 기록(tobe_reread) — 옮길 곳이 없어 지운 매핑의 As-is 대상을 문서 지우기와 같은 꼴(removed_sources)로 싣는다(1차 B4)
EVENT_TOBE_REREAD = "document.tobe_reread"
MAX_IN_PARAMS = 1000  # 한 IN 질의에 늘어놓는 id 수 — 지운 기록의 줄 id가 많아도 질의 매개변수 상한(sqlite · postgres) 아래로 나눠 묻는다
LEVEL_LINE = "line"  # 1단계에서는 대상으로 받지 않는 마디 수준(2단계가 연다)
MAX_OPS = 10  # 한 저장의 op 수 — 화면은 누른 한 번에 op 하나를 보낸다(대상 수와 곱해도 질의 매개변수 상한 아래)
MAX_SOURCES = 2000  # op 하나의 As-is 대상 수 — 여러 개 고르기의 상한(최악 묶음의 번호 묶음 1,300개를 한 번에 고를 수 있게)
MAX_TARGETS = 20  # op 하나의 To-be 대상 수(1:다)
MAX_EXTRA_CHARS = 1000
MAX_SUMMARY_CHARS = 2000
MAX_PHRASES = 200  # 고르는 목록에 싣는 사유 수 — 최근에 쓴 것부터
MAX_UNDO_SCAN = 200  # 되돌릴 저장을 찾으려 훑는 내 저장 기록 수 — 이보다 오래된 것은 되돌리지 않는다

MappingId = Annotated[int, Field(ge=1, le=2_147_483_647)]
Revision = Annotated[int, Field(ge=1)]
ExtraText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_EXTRA_CHARS), NO_NUL]
SummaryText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_SUMMARY_CHARS), NO_NUL]
PhraseText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_EXTRA_CHARS), NO_NUL]


# --- 요청 ---


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게


class SourceIn(_StrictModel):
    kind: Literal["document", "group", "line"]
    id: MappingId


class TargetIn(_StrictModel):
    kind: Literal["node", "deleted", "na"]
    node_id: MappingId | None = None


Sources = Annotated[list[SourceIn], Field(min_length=1, max_length=MAX_SOURCES)]
Targets = Annotated[list[TargetIn], Field(min_length=1, max_length=MAX_TARGETS)]
Origin = Literal["human", "recommended", "ai", "seed"]


class SetOp(_StrictModel):
    """그 대상의 대상 목록을 이것으로 바꾼다 — 목록에 없는 행은 지우고, 이미 있던 대상의 행은 남긴다(사유 · 요약 보존)."""

    op: Literal["set"]
    sources: Sources
    targets: Targets
    justification_extra: ExtraText | None = None
    origin: Origin = "human"


class AddOp(_StrictModel):
    """대상을 더한다(1:다) — 이미 있는 대상은 그대로."""

    op: Literal["add"]
    sources: Sources
    targets: Targets
    justification_extra: ExtraText | None = None
    origin: Origin = "human"


class ClearOp(_StrictModel):
    """그 대상 자신의 행을 지운다 — 그러면 위(묶음 · 문서)에서 물려받는다."""

    op: Literal["clear"]
    sources: Sources


class EditOp(_StrictModel):
    """행 하나의 글 칸을 고친다 — 보낸 칸만. change_summary는 받아도 쓰지 않는다(사용자 결정 2026-12-06 — Change summary는 기계가 계산한다.
    옛 화면이 보내도 422가 되지 않게 칸만 남긴다)."""

    op: Literal["edit"]
    mapping_id: MappingId
    justification_extra: ExtraText | None = None
    change_summary: SummaryText | None = None
    unchanged_override: Literal["changed", "unchanged"] | None = None


class JustificationReplaceIn(_StrictModel):
    """Justification 일괄 바꾸기 — 그 묶음에서 사유가 from과 같은(앞뒤 공백만 무시) 행 전부를 to로. to가 빈 글이면 지운다."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    revision: Revision
    from_text: PhraseText = Field(alias="from")
    to: ExtraText


MappingOp = Annotated[SetOp | AddOp | ClearOp | EditOp, Field(discriminator="op")]


class MappingSaveIn(_StrictModel):
    revision: Revision
    ops: Annotated[list[MappingOp], Field(min_length=1, max_length=MAX_OPS)]


class MappingUndoIn(_StrictModel):
    revision: Revision


class PhraseUpdateIn(_StrictModel):
    text: PhraseText | None = None
    active: bool | None = None


@dataclass(frozen=True)
class SeedRowIn:
    """정답표 씨앗(N13)이 쓰는 행 하나 — 대상과 그 행의 글 칸(사유 덧붙임 · 요약 · 줄 글자 · 뒤집은 값)."""

    target_kind: str
    target_node_id: int | None
    justification_extra: str = ""
    change_summary: str = ""
    seed_line_label: str = ""
    unchanged_override: str | None = None


@dataclass(frozen=True)
class SeedWriteOp:
    """씨앗 가져오기 한 번의 쓰기(N13-R5) — 저장 길 안에서만 쓰는 op이고 API 입력(MappingOp)에는 없다.

    clear의 대상에서 origin = seed 행만 먼저 지우고(사람 행은 둔다), rows의 대상마다 그 행들을 더한다(origin = seed). 사람 행이 있는 대상은
    부르는 쪽(seeds.import_answer_rows)이 rows · clear에서 뺀다.
    """

    clear: tuple[SourceKey, ...]
    rows: dict[SourceKey, tuple[SeedRowIn, ...]]


# --- 응답 ---


class TargetOut(BaseModel):
    kind: str  # node | deleted | na
    node_id: int | None
    via: str  # 어느 대상의 행에서 왔나 — line | group | document
    mapping_id: int


class MappingRowOut(BaseModel):
    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_node_id: int | None
    position: int
    justification_extra: str  # 사람 Justification 전체(사용자 결정 2026-12-06 — 묶음 사유는 Excel Info에만)
    change_summary: str  # 옛 사람 요약 — 더 쓰지 않는다(Change summary는 결과 Excel이 계산한다)
    unchanged_override: str | None
    origin: str
    seed_line_label: str = ""  # 정답표 씨앗이 섹션으로 올리기 전의 줄 글자(N13) — 1단계 화면은 그리지 않는다(2단계 N15)
    updated_by: str
    updated_at: KstDatetime
    # 바뀌지 않음(N10-R4) — 읽을 때 계산한다. Deleted · N/A 행은 null
    unchanged: UnchangedOut | None = None


class TargetRemovedOut(BaseModel):
    """보낸 곳의 To-be 문서가 지워져 할 일로 돌아온 까닭(D25) — 어느 문서를 언제 누가 지웠나. 판정은 mapping_rules.find_target_removal."""

    document_name: str  # 지울 때의 문서 번호(없으면 제목 · 파일 이름) — 문서 행은 이미 없다
    at: KstDatetime
    actor: str  # 지운 사람의 로그인 ID


class GroupStateOut(BaseModel):
    """번호 묶음 하나의 풀이 — 화면은 이 값을 그린다(다시 풀지 않는다).

    targets는 묶음 머리의 대상(묶음 자신의 행, 없으면 문서의 행). line_targets는 그 묶음 안에 줄 자신의 행이 있을 때만 싣는
    내용 줄마다의 풀이다 — 없으면 모든 내용 줄이 targets와 같다. target_removed는 보낸 곳의 To-be 문서가 지워져 할 일로 돌아온
    묶음에만 있다(새로 보내면 사라진다).
    """

    id: int
    document_id: int
    state: str  # unassigned | assigned | split | partial | empty
    targets: list[TargetOut]
    line_targets: dict[int, list[TargetOut]] | None = None
    target_removed: TargetRemovedOut | None = None


class DocumentTargetsOut(BaseModel):
    id: int
    targets: list[TargetOut]  # 문서째 보낸 대상(문서 자신의 행)


class ProgressOut(BaseModel):
    """진행 수 — 내용 줄이 있는 묶음만 센다(empty는 빠진다)."""

    groups: int
    assigned: int
    split: int
    partial: int
    unassigned: int


class MappingsOut(BaseModel):
    revision: int
    rows: list[MappingRowOut]
    documents: list[DocumentTargetsOut]
    groups: list[GroupStateOut]
    progress: ProgressOut
    # 공장을 정하지 않은 As-is 문서 수(N7-R4) — 배정 화면 위쪽 알림. 막지 않는다
    axis_undecided_asis: int = 0
    # 이름 없는 아이콘 종류 수(N6-R5) — 배정 화면 위쪽 알림(판은 열 때 따로 읽는다). 막지 않는다
    unnamed_icons: int = 0


class MappingWriteOut(BaseModel):
    """저장 · 되돌리기의 응답 — 바뀐 행과, 그 쓰기가 닿은 문서 · 묶음의 새 풀이."""

    revision: int
    # 바뀐 것이 없으면 false — 그때는 revision도 그대로이고 기록(되돌리기 한 번)도 남지 않는다
    changed: bool
    rows_changed: list[MappingRowOut]
    rows_deleted: list[int]
    documents: list[DocumentTargetsOut]
    groups: list[GroupStateOut]
    # 그 쓰기가 닿은 문서 · 묶음의 행마다 다시 계산한 바뀌지 않음(바뀐 행이 아니어도 견줄 줄이 달라졌을 수 있다) — 열쇠는 매핑 id
    unchanged: dict[int, UnchangedOut | None] = Field(default_factory=dict)


class JustificationItemOut(BaseModel):
    """묶음에서 쓴 Justification 고유값 하나 — 같은 글은 앞뒤 공백만 무시하고 글자 그대로 견준다."""

    text: str
    rows: int  # 그 글을 가진 매핑 행 수
    groups: int  # 그 행들이 덮는 번호 묶음 수(묶음 행은 그 묶음, 줄 행은 그 줄의 묶음, 문서 행은 그 문서의 묶음 전부)


class JustificationListOut(BaseModel):
    items: list[JustificationItemOut]  # 글 차례(대소문자를 접은 차례, 같으면 글자 차례) — 정렬 · 거름은 화면이 한다
    revision: int


class PhraseOut(BaseModel):
    id: int
    text: str
    lang: str
    use_count: int


class PhraseListOut(BaseModel):
    phrases: list[PhraseOut]


class PhraseAdminOut(PhraseOut):
    last_used_at: KstDatetime
    created_by: str
    active: bool


class PhraseAdminListOut(BaseModel):
    phrases: list[PhraseAdminOut]


# --- 읽기: 행 · 풀이 · 진행 ---


def _build_row_out(row: Mapping, states: dict[int, UnchangedState | None] | None = None) -> MappingRowOut:
    state = (states or {}).get(row.id)
    return MappingRowOut(
        id=row.id, source_kind=row.source_kind, source_id=row.source_id, target_kind=row.target_kind,
        target_node_id=row.target_node_id, position=row.position, justification_extra=row.justification_extra,
        change_summary=row.change_summary, unchanged_override=row.unchanged_override, origin=row.origin,
        seed_line_label=row.seed_line_label, updated_by=row.updated_by, updated_at=row.updated_at,
        unchanged=state.to_out(row.unchanged_override, row.justification_extra) if state is not None else None,
    )


def _build_targets_out(targets: Iterable[Target]) -> list[TargetOut]:
    return [TargetOut(kind=t.kind, node_id=t.node_id, via=t.via, mapping_id=t.mapping_id) for t in targets]


async def _load_rows(session: AsyncSession, bundle_ids: Collection[int]) -> list[Mapping]:
    return list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id.in_(bundle_ids)).order_by(Mapping.id).execution_options(populate_existing=True)
    ))


@dataclass(frozen=True)
class _GroupView:
    id: int
    document_id: int
    bundle_id: int
    state: str
    targets: list[Target]
    line_targets: dict[int, list[Target]] | None


async def _load_group_views(
    session: AsyncSession, output_langs: dict[int, str], rows: Sequence[Mapping], *,
    group_ids: Collection[int] | None = None,
) -> list[_GroupView]:
    """묶음들의 번호 묶음마다 상태와 대상을 푼다(문서 · 묶음 차례). group_ids를 주면 그 묶음만.

    줄 자신의 행이 없는 묶음은 줄을 읽지 않는다 — 모든 내용 줄이 묶음 머리와 같게 풀리므로 머리 한 번으로 상태가 정해진다
    (최악 묶음 1,300개 · 7,000줄에서 줄을 다 읽지 않게). 줄 자신의 행이 있는 묶음만 내용 줄(출력 언어로 보이는 제목 · 문장 · 칸
    줄 — asis_groups.pick_visible_lines · is_content_line)을 읽어 줄마다 푼다.
    """
    if group_ids is not None and not group_ids:
        return []
    by_source = index_rows(rows)
    query = (
        select(AsisGroup.id, AsisGroup.document_id, AsisGroup.n_content_lines, Document.bundle_id)
        .join(Document, Document.id == AsisGroup.document_id)
        .where(Document.bundle_id.in_(list(output_langs)), Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(Document.bundle_id, AsisGroup.document_id, AsisGroup.order_index)
    )
    if group_ids is not None:
        query = query.where(AsisGroup.id.in_(list(group_ids)))
    groups = (await session.execute(query)).all()
    lined_groups: set[int] = set()
    if any(kind == SOURCE_LINE for kind, _ in by_source):
        # 줄 자신의 행이 있는 묶음 — 줄 id를 매개변수로 늘어놓지 않고 매핑 표와 이어 찾는다(줄 행이 수천 개여도 질의 하나)
        found = await session.scalars(
            select(AsisLine.group_id)
            .join(Mapping, and_(Mapping.source_kind == SOURCE_LINE, Mapping.source_id == AsisLine.id))
            .where(Mapping.bundle_id.in_(list(output_langs)), AsisLine.group_id.is_not(None))
            .distinct()
        )
        lined_groups = set(found) & {group.id for group in groups}
    lines_of: dict[int, list[Any]] = {}
    if lined_groups:
        lines = await session.execute(
            select(AsisLine.id, AsisLine.group_id, AsisLine.kind, AsisLine.lang, AsisLine.is_noise, AsisLine.text)
            .where(AsisLine.group_id.in_(lined_groups))
            .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
        )
        for line in lines:
            lines_of.setdefault(line.group_id, []).append(line)
    views = []
    for group in groups:
        head = resolve_targets(SourceRef(line_id=None, group_id=group.id, document_id=group.document_id), by_source)
        line_targets: dict[int, list[Target]] | None = None
        if group.id in lined_groups:
            visible = pick_visible_lines(lines_of.get(group.id, []), output_langs[group.bundle_id])
            line_targets = {
                line.id: resolve_targets(
                    SourceRef(line_id=line.id, group_id=group.id, document_id=group.document_id), by_source
                )
                for line, _ in visible
                if is_content_line(line)
            }
            state = read_group_state(list(line_targets.values()))
        else:
            # 줄 자신의 행이 없으면 내용 줄 n개가 모두 머리와 같게 풀린다 — 같은 목록 n개의 상태는 하나의 상태와 같다
            state = read_group_state([head] if group.n_content_lines > 0 else [])
        views.append(_GroupView(
            id=group.id, document_id=group.document_id, bundle_id=group.bundle_id, state=state, targets=head,
            line_targets=line_targets,
        ))
    return views


def _build_group_out(view: _GroupView, removal: TargetRemoval | None = None) -> GroupStateOut:
    return GroupStateOut(
        id=view.id, document_id=view.document_id, state=view.state, targets=_build_targets_out(view.targets),
        line_targets=(
            None if view.line_targets is None
            else {line_id: _build_targets_out(targets) for line_id, targets in view.line_targets.items()}
        ),
        target_removed=(
            None if removal is None
            else TargetRemovedOut(document_name=removal.document_name, at=removal.at, actor=removal.actor)
        ),
    )


async def _load_target_removals(session: AsyncSession, bundle_id: int) -> tuple[list[TargetRemoval], dict[SourceKey, int]]:
    """그 묶음에서 To-be 문서를 지우거나 다시 읽으며(1차 B4) 매핑을 함께 지운 기록(오래된 것부터)과, 첫 지우기 뒤 매핑 쓰기(저장 · 되돌리기)가 대상마다 남긴
    마지막 기록 id — 묶음의 기록만 읽는다(bundle_id 색인). 지우기 기록이 없으면 매핑 쓰기 기록은 읽지 않는다."""
    events = await session.execute(
        select(BundleEvent.id, BundleEvent.at, BundleEvent.actor, BundleEvent.payload)
        .where(BundleEvent.bundle_id == bundle_id, BundleEvent.kind.in_((EVENT_DOCUMENT_DELETE, EVENT_TOBE_REREAD)))
        .order_by(BundleEvent.id)
    )
    removals = [
        TargetRemoval(
            event_id=event_id, keys=frozenset((kind, source_id) for kind, source_id in payload["removed_sources"]),
            document_name=payload.get("document_name", ""), at=at, actor=actor,
        )
        for event_id, at, actor, payload in events
        if payload.get("removed_sources")
    ]
    touched: dict[SourceKey, int] = {}
    if not removals:
        return removals, touched
    writes = await session.execute(
        select(BundleEvent.id, BundleEvent.payload)
        .where(
            BundleEvent.bundle_id == bundle_id, BundleEvent.kind.in_((EVENT_SAVE, EVENT_UNDO)),
            BundleEvent.id > removals[0].event_id,
        )
        .order_by(BundleEvent.id)
    )
    for event_id, payload in writes:
        for kind, source_id in payload.get("sources", ()):
            touched[(kind, source_id)] = event_id
    return removals, touched


async def _find_target_removals(
    session: AsyncSession, bundle_id: int, views: Sequence[_GroupView], rows: Sequence[Mapping]
) -> dict[int, TargetRemoval]:
    """묶음마다 Target removed 까닭(D25) — 판정은 find_target_removal 하나. 묶음에 닿는 대상은 그 묶음 · 그 문서 · 지운 기록에 있는 그 안 줄."""
    if not views:
        return {}
    removals, touched = await _load_target_removals(session, bundle_id)
    if not removals:
        return {}
    by_source = index_rows(rows)
    line_ids = sorted({
        source_id for removal in removals for kind, source_id in removal.keys
        if kind == SOURCE_LINE and not by_source.get((kind, source_id)) and touched.get((kind, source_id), 0) < removal.event_id
    })
    lines_of: dict[int, list[int]] = {}
    for start in range(0, len(line_ids), MAX_IN_PARAMS):
        found = await session.execute(
            select(AsisLine.id, AsisLine.group_id)
            .where(AsisLine.id.in_(line_ids[start:start + MAX_IN_PARAMS]), AsisLine.group_id.is_not(None))
        )
        for line_id, group_id in found:
            lines_of.setdefault(group_id, []).append(line_id)
    marks: dict[int, TargetRemoval] = {}
    for view in views:
        keys = [
            (SOURCE_GROUP, view.id), (SOURCE_DOCUMENT, view.document_id),
            *((SOURCE_LINE, line_id) for line_id in lines_of.get(view.id, ())),
        ]
        removal = find_target_removal(keys, view.state, removals, touched, by_source)
        if removal is not None:
            marks[view.id] = removal
    return marks


def _count_progress(views: Iterable[_GroupView]) -> ProgressOut:
    counts = {STATE_ASSIGNED: 0, STATE_SPLIT: 0, STATE_PARTIAL: 0, STATE_UNASSIGNED: 0}
    for view in views:
        if view.state != STATE_EMPTY:
            counts[view.state] += 1
    return ProgressOut(
        groups=sum(counts.values()), assigned=counts[STATE_ASSIGNED], split=counts[STATE_SPLIT],
        partial=counts[STATE_PARTIAL], unassigned=counts[STATE_UNASSIGNED],
    )


async def count_progress(session: AsyncSession, bundle_ids: Collection[int]) -> dict[int, ProgressOut]:
    """묶음마다 진행 수 — 목록과 개요가 쓴다. 번호 묶음이 없는 묶음은 0이다."""
    if not bundle_ids:
        return {}
    langs = dict((await session.execute(select(Bundle.id, Bundle.output_lang).where(Bundle.id.in_(bundle_ids)))).all())
    views = await _load_group_views(session, langs, await _load_rows(session, list(langs)))
    by_bundle: dict[int, list[_GroupView]] = {bundle_id: [] for bundle_id in bundle_ids}
    for view in views:
        by_bundle[view.bundle_id].append(view)
    return {bundle_id: _count_progress(found) for bundle_id, found in by_bundle.items()}


async def _load_document_targets(
    session: AsyncSession, bundle_id: int, rows: Sequence[Mapping], *, document_ids: Collection[int] | None = None
) -> list[DocumentTargetsOut]:
    """As-is 문서마다 문서째 보낸 대상 — 문서 머리를 같은 판정(resolve_targets)으로 푼다."""
    if document_ids is not None and not document_ids:
        return []
    query = (
        select(Document.id)
        .where(Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(Document.id)
    )
    if document_ids is not None:
        query = query.where(Document.id.in_(list(document_ids)))
    by_source = index_rows(rows)
    return [
        DocumentTargetsOut(
            id=document_id,
            targets=_build_targets_out(
                resolve_targets(SourceRef(line_id=None, group_id=None, document_id=document_id), by_source)
            ),
        )
        for document_id in await session.scalars(query)
    ]


async def load_bundle_mappings(session: AsyncSession, bundle: Bundle) -> MappingsOut:
    """묶음의 매핑 전부(N9-R6) — 행, 문서 · 묶음마다의 풀이, 진행 수."""
    rows = await _load_rows(session, [bundle.id])
    views = await _load_group_views(session, {bundle.id: bundle.output_lang}, rows)
    states = await judge_rows(session, bundle.id, bundle.output_lang, rows, rows)
    removals = await _find_target_removals(session, bundle.id, views, rows)
    return MappingsOut(
        revision=bundle.revision, rows=[_build_row_out(row, states) for row in rows],
        documents=await _load_document_targets(session, bundle.id, rows),
        groups=[_build_group_out(view, removals.get(view.id)) for view in views], progress=_count_progress(views),
        axis_undecided_asis=await count_undecided_asis(session, bundle.id),
        unnamed_icons=await count_unnamed_icons(session, bundle),
    )


async def load_mapping_compare(session: AsyncSession, bundle: Bundle, mapping_id: int) -> CompareOut:
    """매핑 행 하나의 비교 보기(N10-R5) — 이 묶음의 행이 아니면 404 mapping_not_found."""
    rows = await _load_rows(session, [bundle.id])
    row = next((item for item in rows if item.id == mapping_id), None)
    if row is None:
        raise_rule(404, "mapping_not_found", mapping_ids=[mapping_id])
    return await build_compare(session, bundle.id, bundle.output_lang, rows, row)


# --- 쓰기: 저장 ---


def _snapshot(row: Mapping) -> dict[str, Any]:
    """기록에 남기는 행의 값 — 되돌리기가 이 값으로 행을 되살린다. 원문 글은 없다(사유 · 요약은 사람이 쓴 글)."""
    return {
        "id": row.id, "source_kind": row.source_kind, "source_id": row.source_id, "target_kind": row.target_kind,
        "target_node_id": row.target_node_id, "position": row.position, "justification_extra": row.justification_extra,
        "change_summary": row.change_summary, "unchanged_override": row.unchanged_override, "origin": row.origin,
        "seed_line_label": row.seed_line_label, "created_by": row.created_by, "created_at": row.created_at.isoformat(),
    }


_COMPARED = (
    "id", "source_kind", "source_id", "target_kind", "target_node_id", "position", "justification_extra",
    "change_summary", "unchanged_override", "origin", "seed_line_label",
)
_COMPARED_DEFAULTS = {"seed_line_label": ""}  # N13 전에 남은 기록에는 없는 칸


def _pick_compared(snapshot: dict[str, Any]) -> tuple[Any, ...]:
    return tuple(snapshot.get(field, _COMPARED_DEFAULTS.get(field)) for field in _COMPARED)


def _list_keys(sources: Iterable[SourceIn]) -> list[SourceKey]:
    return list(dict.fromkeys((source.kind, source.id) for source in sources))


async def _find_missing_sources(
    session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]
) -> tuple[str, list[int]] | None:
    """이 묶음의 읽은 As-is 문서 것이 아닌 대상 — 처음 찾은 종류와 그 id들, 모두 있으면 None."""
    tables = {SOURCE_DOCUMENT: Document.id, SOURCE_GROUP: AsisGroup.id, SOURCE_LINE: AsisLine.id}
    for kind, id_column in tables.items():
        wanted = {source_id for source_kind, source_id in keys if source_kind == kind}
        if not wanted:
            continue
        query = select(id_column).where(
            id_column.in_(wanted), Document.bundle_id == bundle_id, Document.side == ASIS_SIDE,
            Document.status == READY_STATUS,
        )
        if kind != SOURCE_DOCUMENT:
            owner = AsisGroup.document_id if kind == SOURCE_GROUP else AsisLine.document_id
            query = query.join(Document, Document.id == owner)
        missing = wanted - set(await session.scalars(query))
        if missing:
            return kind, sorted(missing)
    return None


async def _check_sources(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> None:
    """As-is 대상이 모두 이 묶음 것인지 — 아니면 422 source_not_in_bundle."""
    missing = await _find_missing_sources(session, bundle_id, keys)
    if missing is not None:
        raise_rule(422, "source_not_in_bundle", kind=missing[0], ids=missing[1][:10])


def _check_target_shape(targets: Sequence[TargetIn]) -> None:
    """대상 목록의 꼴 — node는 마디가 있어야 하고(입력 오류 422), Deleted · N/A는 그 하나만이어야 한다(delete_with_target)."""
    for target in targets:
        if (target.kind == TARGET_NODE) != (target.node_id is not None):
            raise_rule(422, "target_node_required", kind=target.kind)
    if len(targets) > 1 and any(target.kind != TARGET_NODE for target in targets):
        raise_rule(422, "delete_with_target")


async def _check_target_nodes(session: AsyncSession, bundle_id: int, node_ids: Collection[int]) -> None:
    """대상 마디가 이 묶음 To-be 문서의 마디인지(422 target_node_not_in_bundle), 앞 섹션에 합쳐 숨긴 마디가 아닌지(422
    target_node_merged), 줄 마디가 아닌지(422 line_target_not_open)."""
    if not node_ids:
        return
    found = dict((await session.execute(
        select_live_nodes(TobeNode.id, TobeNode.level)
        .join(Document, Document.id == TobeNode.document_id)
        .where(TobeNode.id.in_(node_ids), Document.bundle_id == bundle_id, Document.side == TOBE_SIDE)
    )).all())
    missing = sorted(set(node_ids) - set(found))
    merged = sorted(await find_retired_nodes(session, bundle_id, missing))
    if merged:
        # 앞 섹션에 합쳐 숨긴 마디(To-be 구조 고침) — 화면이 낡은 나무를 들고 있다. 다시 읽으면 앞 섹션이 보인다
        raise_rule(422, "target_node_merged", node_ids=merged[:10])
    if missing:
        raise_rule(422, "target_node_not_in_bundle", node_ids=missing[:10])
    closed = sorted(node_id for node_id, level in found.items() if level == LEVEL_LINE)
    if closed:
        raise_rule(422, "line_target_not_open", node_ids=closed[:10])


def _dedupe_targets(targets: Sequence[TargetIn]) -> list[tuple[str, int | None]]:
    return list(dict.fromkeys((target.kind, target.node_id) for target in targets))


class _Writer:
    """저장 한 번의 일꾼 — 건드린 As-is 대상의 행을 들고 op를 차례로 적용한다. 지우기는 바로 flush한다(같은 대상을 지우고 다시
    넣을 때 유일 제약에 걸리지 않게). 더한 행도 op마다 flush한다(save_mappings) — 같은 요청의 다음 op가 그 행을 지울 수 있다."""

    def __init__(self, session: AsyncSession, bundle_id: int, actor: str, rows: dict[SourceKey, list[Mapping]]) -> None:
        self.session = session
        self.bundle_id = bundle_id
        self.actor = actor
        self.rows = rows

    async def _drop(self, key: SourceKey, doomed: Sequence[Mapping]) -> None:
        if not doomed:
            return
        for row in doomed:
            await self.session.delete(row)
        self.rows[key] = [row for row in self.rows.get(key, []) if row not in doomed]
        await self.session.flush()

    def _add(self, key: SourceKey, target: tuple[str, int | None], position: int, extra: str, origin: str) -> None:
        row = Mapping(
            bundle_id=self.bundle_id, source_kind=key[0], source_id=key[1], target_kind=target[0],
            target_node_id=target[1], position=position, justification_extra=extra, change_summary="",
            unchanged_override=None, origin=origin, created_by=self.actor, updated_by=self.actor,
        )
        self.session.add(row)
        self.rows.setdefault(key, []).append(row)

    def _touch(self, row: Mapping) -> None:
        row.updated_by = self.actor
        row.updated_at = now()

    async def set_targets(self, op: SetOp) -> None:
        wanted = _dedupe_targets(op.targets)
        for key in _list_keys(op.sources):
            existing = self.rows.get(key, [])
            await self._drop(key, [row for row in existing if (row.target_kind, row.target_node_id) not in wanted])
            kept = {(row.target_kind, row.target_node_id): row for row in self.rows.get(key, [])}
            for position, target in enumerate(wanted):
                row = kept.get(target)
                if row is None:
                    self._add(key, target, position, op.justification_extra or "", op.origin)
                    continue
                changed = row.position != position or row.origin != op.origin
                row.position = position
                # 남는 행도 사람이 이번에 무엇을 눌러 골랐는지를 따른다(추천을 받아들인 수를 origin으로 센다)
                row.origin = op.origin
                if op.justification_extra is not None and row.justification_extra != op.justification_extra:
                    row.justification_extra = op.justification_extra
                    changed = True
                if changed:
                    self._touch(row)

    def add_targets(self, op: AddOp) -> None:
        wanted = _dedupe_targets(op.targets)
        for key in _list_keys(op.sources):
            existing = self.rows.get(key, [])
            has = {(row.target_kind, row.target_node_id) for row in existing}
            fresh = [target for target in wanted if target not in has]
            # Deleted · N/A는 그 대상의 하나뿐인 행이다 — 이미 Deleted인 대상에 마디를 더하거나, 마디가 있는 대상에 Deleted를 더하지 못한다
            is_lonely = any(kind != TARGET_NODE for kind, _ in has | set(fresh))
            if fresh and is_lonely and len(has | set(fresh)) > 1:
                raise_rule(422, "delete_with_target")
            start = max((row.position for row in existing), default=-1) + 1
            for offset, target in enumerate(fresh):
                self._add(key, target, start + offset, op.justification_extra or "", op.origin)

    async def clear(self, op: ClearOp) -> list[SourceKey]:
        """그 대상들의 행을 지우고, 행이 있어 실제로 지운 대상을 돌려준다(씨앗 묶음의 "사람이 지움" 표시 — _mark_seed_clears)."""
        dropped: list[SourceKey] = []
        for key in _list_keys(op.sources):
            if self.rows.get(key):
                dropped.append(key)
            await self._drop(key, list(self.rows.get(key, [])))
        return dropped

    async def write_seed(self, op: SeedWriteOp) -> None:
        for key in op.clear:
            await self._drop(key, [row for row in self.rows.get(key, []) if row.origin == ORIGIN_SEED])
        for key, wanted in op.rows.items():
            start = max((row.position for row in self.rows.get(key, [])), default=-1) + 1
            for offset, item in enumerate(wanted):
                self._add(key, (item.target_kind, item.target_node_id), start + offset, item.justification_extra, ORIGIN_SEED)
                row = self.rows[key][-1]
                row.change_summary = item.change_summary
                row.seed_line_label = item.seed_line_label
                row.unchanged_override = item.unchanged_override

    def edit(self, op: EditOp, row: Mapping) -> None:
        # change_summary는 받아도 쓰지 않는다(EditOp) — 사유와 뒤집은 값만
        changes = op.model_dump(include=op.model_fields_set & {"justification_extra", "unchanged_override"})
        # 글 칸의 null은 "보내지 않음"과 같다(비우려면 빈 글) — 뒤집은 값의 null만 "판정으로 되돌림"이다
        changes = {
            field: value for field, value in changes.items() if value is not None or field == "unchanged_override"
        }
        if any(getattr(row, field) != value for field, value in changes.items()):
            for field, value in changes.items():
                setattr(row, field, value)
            if row.origin == ORIGIN_SEED:
                # 사람이 고친 씨앗 행은 사람 행이다 — 다시 가져오기(N13)가 씨앗 행만 지우므로 고친 글이 사라지지 않게
                row.origin = ORIGIN_HUMAN
            self._touch(row)


async def _load_source_rows(
    session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]
) -> dict[SourceKey, list[Mapping]]:
    """그 As-is 대상들의 행(position 차례) — 행이 없는 대상도 빈 목록으로 싣는다."""
    found: list[Mapping] = []
    for kind in (SOURCE_DOCUMENT, SOURCE_GROUP, SOURCE_LINE):
        ids = [source_id for source_kind, source_id in keys if source_kind == kind]
        if ids:
            found.extend(await session.scalars(
                select(Mapping)
                .where(Mapping.bundle_id == bundle_id, Mapping.source_kind == kind, Mapping.source_id.in_(ids))
                .execution_options(populate_existing=True)
            ))
    return {key: [] for key in keys} | index_rows(found)


async def _find_affected(
    session: AsyncSession, keys: Collection[SourceKey]
) -> tuple[set[int], set[int]]:
    """그 As-is 대상에 쓰면 풀이가 달라질 수 있는 (문서, 번호 묶음) — 문서는 그 문서의 묶음 전부, 줄은 그 줄의 묶음."""
    document_ids = {source_id for kind, source_id in keys if kind == SOURCE_DOCUMENT}
    group_ids = {source_id for kind, source_id in keys if kind == SOURCE_GROUP}
    line_ids = [source_id for kind, source_id in keys if kind == SOURCE_LINE]
    if line_ids:
        group_ids.update(await session.scalars(
            select(AsisLine.group_id).where(AsisLine.id.in_(line_ids), AsisLine.group_id.is_not(None)).distinct()
        ))
    if document_ids:
        group_ids.update(await session.scalars(select(AsisGroup.id).where(AsisGroup.document_id.in_(document_ids))))
    return document_ids, group_ids


async def list_affected_groups(session: AsyncSession, keys: Collection[SourceKey]) -> set[int]:
    """그 As-is 대상에 닿는 번호 묶음(_find_affected의 묶음 쪽) — To-be 구조 고침이 예시를 새로 고칠 묶음을 고른다."""
    return (await _find_affected(session, keys))[1]


async def _build_write_out(
    session: AsyncSession, bundle: Bundle, keys: Collection[SourceKey], before: Sequence[dict[str, Any]],
    after_rows: Sequence[Mapping],
) -> MappingWriteOut:
    before_by_id = {snapshot["id"]: snapshot for snapshot in before}
    after_ids = {row.id for row in after_rows}
    changed = [
        row for row in after_rows
        if row.id not in before_by_id or _pick_compared(before_by_id[row.id]) != _pick_compared(_snapshot(row))
    ]
    document_ids, group_ids = await _find_affected(session, keys)
    rows = await _load_rows(session, [bundle.id])
    views = await _load_group_views(session, {bundle.id: bundle.output_lang}, rows, group_ids=group_ids)
    deleted = sorted(set(before_by_id) - after_ids)
    judged = await _list_rows_in_scope(session, rows, document_ids, group_ids)
    states = await judge_rows(session, bundle.id, bundle.output_lang, rows, judged)
    removals = await _find_target_removals(session, bundle.id, views, rows)
    return MappingWriteOut(
        revision=bundle.revision, changed=bool(changed or deleted),
        rows_changed=[_build_row_out(row, states) for row in changed], rows_deleted=deleted,
        documents=await _load_document_targets(session, bundle.id, rows, document_ids=document_ids),
        groups=[_build_group_out(view, removals.get(view.id)) for view in views],
        unchanged={
            row.id: state.to_out(row.unchanged_override, row.justification_extra) if (state := states.get(row.id)) is not None else None
            for row in judged
        },
    )


async def _list_rows_in_scope(
    session: AsyncSession, rows: Sequence[Mapping], document_ids: Collection[int], group_ids: Collection[int]
) -> list[Mapping]:
    """쓰기가 닿은 문서 · 묶음에 걸친 행 — 그 묶음 · 그 안 줄 · 그 묶음의 문서가 As-is 대상인 행. 이 행들의 견줄 줄이 달라졌을 수 있다."""
    documents = set(document_ids)
    if group_ids:
        documents.update(await session.scalars(select(AsisGroup.document_id).where(AsisGroup.id.in_(list(group_ids))).distinct()))
    line_ids = [row.source_id for row in rows if row.source_kind == SOURCE_LINE]
    lines_in = set()
    if line_ids and group_ids:
        lines_in = set(await session.scalars(
            select(AsisLine.id).where(AsisLine.id.in_(line_ids), AsisLine.group_id.in_(list(group_ids)))
        ))
    return [
        row for row in rows
        if (row.source_kind == SOURCE_DOCUMENT and row.source_id in documents)
        or (row.source_kind == SOURCE_GROUP and row.source_id in group_ids)
        or (row.source_kind == SOURCE_LINE and row.source_id in lines_in)
    ]


def _sort_rows(rows: dict[SourceKey, list[Mapping]]) -> list[Mapping]:
    return [row for key in rows for row in sorted(rows[key], key=lambda row: (row.position, row.id))]


async def save_mappings(session: AsyncSession, bundle: Bundle, body: MappingSaveIn, *, actor: str) -> MappingWriteOut:
    """매핑 저장(N9-R4) — 한 요청이 한 트랜잭션이고 되돌리기 한 번이다."""
    return await apply_mapping_ops(session, bundle, body.revision, body.ops, actor=actor)


SaveOp = SetOp | AddOp | ClearOp | EditOp | SeedWriteOp


def _list_op_keys(op: SaveOp) -> list[SourceKey]:
    if isinstance(op, SeedWriteOp):
        return list(dict.fromkeys([*op.clear, *op.rows]))
    if isinstance(op, EditOp):
        return []
    return _list_keys(op.sources)


async def apply_mapping_ops(
    session: AsyncSession, bundle: Bundle, revision: int, ops: Sequence[SaveOp], *, actor: str
) -> MappingWriteOut:
    """저장 길 하나(N9-R4) — 화면의 저장(save_mappings)과 정답표 씨앗 가져오기(N13, SeedWriteOp)가 함께 탄다. 묶음 잠금 → revision 대조 →
    op 적용 → revision + 1 → 기록 한 줄(되돌리기 한 번) → 바뀐 번호 묶음의 예시 새로 고침(같은 트랜잭션)."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    edits = [op for op in ops if isinstance(op, EditOp)]
    edited: dict[int, Mapping] = {}
    if edits:
        found = await session.scalars(
            select(Mapping)
            .where(Mapping.bundle_id == bundle.id, Mapping.id.in_({op.mapping_id for op in edits}))
            .execution_options(populate_existing=True)
        )
        edited = {row.id: row for row in found}
        missing = sorted({op.mapping_id for op in edits} - set(edited))
        if missing:
            raise_rule(404, "mapping_not_found", mapping_ids=missing[:10])
    keys = list(dict.fromkeys(key for op in ops for key in _list_op_keys(op)))
    await _check_sources(session, bundle.id, keys)
    node_ids: set[int] = set()
    for op in ops:
        if isinstance(op, SetOp | AddOp):
            _check_target_shape(op.targets)
            node_ids.update(target.node_id for target in op.targets if target.node_id is not None)
        elif isinstance(op, SeedWriteOp):
            node_ids.update(item.target_node_id for rows in op.rows.values() for item in rows if item.target_node_id is not None)
    await _check_target_nodes(session, bundle.id, node_ids)

    all_keys = list(dict.fromkeys([*keys, *((row.source_kind, row.source_id) for row in edited.values())]))
    rows = await _load_source_rows(session, bundle.id, all_keys)
    before = [_snapshot(row) for row in _sort_rows(rows)]
    writer = _Writer(session, bundle.id, actor, rows)
    cleared: list[SourceKey] = []
    for op in ops:
        if isinstance(op, SetOp):
            await writer.set_targets(op)
        elif isinstance(op, AddOp):
            writer.add_targets(op)
        elif isinstance(op, ClearOp):
            cleared.extend(await writer.clear(op))
        elif isinstance(op, SeedWriteOp):
            await writer.write_seed(op)
        else:
            # 같은 요청의 앞 op가 그 행을 지웠으면 고칠 것이 없다
            row = edited[op.mapping_id]
            if row in rows.get((row.source_kind, row.source_id), []):
                writer.edit(op, row)
        # op마다 DB에 쓴다 — 같은 대상을 건드리는 다음 op가 방금 더한 행을 지우려면 그 행이 이미 저장돼 있어야 한다
        await session.flush()
    after_rows = _sort_rows(rows)
    after = [_snapshot(row) for row in after_rows]
    if [_pick_compared(snapshot) for snapshot in before] == [_pick_compared(snapshot) for snapshot in after]:
        # 바뀐 것이 없다(같은 대상을 또 보냄) — revision도 기록도 그대로 둔다. 빈 저장이 되돌리기 한 번을 먹지 않게
        return await _build_write_out(session, bundle, all_keys, before, after_rows)
    # 씨앗의 사유는 전사 사유 목록에 올리지 않는다 — 정답표 글이 모든 묶음의 고르는 목록에 퍼지지 않게(묶음 사유 · 행 덧붙임에만 남는다)
    for text in dict.fromkeys(
        op.justification_extra for op in ops if isinstance(op, SetOp | AddOp | EditOp) and op.justification_extra
    ):
        await note_phrase(session, text, lang=bundle.output_lang, actor=actor)
    bundle.revision += 1
    marked = await _mark_seed_clears(session, bundle, cleared, actor=actor)
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_SAVE,
        payload={
            "sources": [list(key) for key in all_keys], "before": before, "after": after, "undone": False,
            "seed_clears": [list(key) for key in marked],
        },
    )
    await session.flush()
    await _refresh_touched_examples(session, bundle.id, all_keys)
    return await _build_write_out(session, bundle, all_keys, before, after_rows)


async def _mark_seed_clears(
    session: AsyncSession, bundle: Bundle, keys: Sequence[SourceKey], *, actor: str
) -> list[SourceKey]:
    """씨앗 묶음에서 사람이 지운 대상에 "사람이 고침" 표시를 남긴다(B2) — 지우면 행이 남지 않아 다시 가져오기가 씨앗 답을 되살리므로.
    새로 단 표시만 돌려준다(저장 기록에 담아 되돌리기가 그것만 걷는다). 보통 묶음은 정답표를 가져오지 않으니 남기지 않는다."""
    wanted = list(dict.fromkeys(keys))
    if not bundle.is_seed or not wanted:
        return []
    have = set(await list_seed_clears(session, bundle.id))
    fresh = [key for key in wanted if key not in have]
    session.add_all(
        SeedClear(bundle_id=bundle.id, source_kind=kind, source_id=source_id, cleared_by=actor) for kind, source_id in fresh
    )
    return fresh


async def list_seed_clears(session: AsyncSession, bundle_id: int) -> list[SourceKey]:
    """그 묶음에서 사람이 지운 As-is 대상(B2) — 다시 가져오기(seeds.import_answer_rows)가 사람 행이 있는 대상처럼 건너뛴다."""
    return [
        (kind, source_id)
        for kind, source_id in await session.execute(
            select(SeedClear.source_kind, SeedClear.source_id).where(SeedClear.bundle_id == bundle_id)
        )
    ]


async def _unmark_seed_clears(session: AsyncSession, bundle_id: int, keys: Sequence[Sequence[Any]]) -> None:
    """되돌린 저장이 단 표시를 걷는다 — 지우기를 되돌리면 그 대상은 다시 씨앗 답을 받는다."""
    for kind, source_id in keys:
        await session.execute(delete(SeedClear).where(
            SeedClear.bundle_id == bundle_id, SeedClear.source_kind == kind, SeedClear.source_id == source_id
        ))


async def _refresh_touched_examples(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> None:
    """쓰기가 닿은 번호 묶음의 예시를 같은 트랜잭션에서 새로 고친다(N12-R1) — 문서째 쓰기는 그 문서의 묶음 전부."""
    _, group_ids = await _find_affected(session, keys)
    await refresh_examples(session, bundle_id, group_ids)


# --- Justification 고유값 · 일괄 바꾸기 (사용자 결정 2026-12-06) ---


def normalize_justification(text: str) -> str:
    """같은 Justification인가를 가르는 꼴 — 앞뒤 공백만 뗀다(글자 그대로 견준다, 가운데 빈 글자 · 대소문자는 다른 글)."""
    return text.strip()


async def _map_line_groups(session: AsyncSession, line_ids: Sequence[int]) -> dict[int, int]:
    """줄 id → 번호 묶음 id(묶음에 들지 않은 줄은 빠진다) — 줄이 많아도 IN 매개변수 상한 아래로 나눠 묻는다."""
    found: dict[int, int] = {}
    for start in range(0, len(line_ids), MAX_IN_PARAMS):
        rows = await session.execute(
            select(AsisLine.id, AsisLine.group_id)
            .where(AsisLine.id.in_(line_ids[start:start + MAX_IN_PARAMS]), AsisLine.group_id.is_not(None))
        )
        found.update({line_id: group_id for line_id, group_id in rows})
    return found


async def list_justifications(session: AsyncSession, bundle: Bundle) -> JustificationListOut:
    """묶음 행들의 Justification 고유값(빈 글 제외) — 글마다 행 수와 덮는 번호 묶음 수. 같은 글 판정은 normalize_justification 하나."""
    rows = [row for row in await _load_rows(session, [bundle.id]) if normalize_justification(row.justification_extra)]
    line_groups = await _map_line_groups(session, sorted({row.source_id for row in rows if row.source_kind == SOURCE_LINE}))
    document_ids = sorted({row.source_id for row in rows if row.source_kind == SOURCE_DOCUMENT})
    document_groups: dict[int, set[int]] = {}
    if document_ids:
        for group_id, document_id in await session.execute(
            select(AsisGroup.id, AsisGroup.document_id).where(AsisGroup.document_id.in_(document_ids))
        ):
            document_groups.setdefault(document_id, set()).add(group_id)
    counts: dict[str, int] = {}
    covered: dict[str, set[int]] = {}
    for row in rows:
        text = normalize_justification(row.justification_extra)
        counts[text] = counts.get(text, 0) + 1
        groups = covered.setdefault(text, set())
        if row.source_kind == SOURCE_GROUP:
            groups.add(row.source_id)
        elif row.source_kind == SOURCE_LINE and row.source_id in line_groups:
            groups.add(line_groups[row.source_id])
        elif row.source_kind == SOURCE_DOCUMENT:
            groups.update(document_groups.get(row.source_id, ()))
    return JustificationListOut(
        items=[
            JustificationItemOut(text=text, rows=counts[text], groups=len(covered[text]))
            for text in sorted(counts, key=lambda text: (text.casefold(), text))
        ],
        revision=bundle.revision,
    )


async def replace_justification(
    session: AsyncSession, bundle: Bundle, body: JustificationReplaceIn, *, actor: str
) -> MappingWriteOut:
    """사유가 from과 같은 행 전부를 to로(빈 글이면 지우기) — 매핑 저장 길(apply_mapping_ops) 한 번이라 revision 하나 · 되돌리기 한 번이다.
    그런 행이 없으면 404 justification_not_found(목록이 낡았다 — 다시 읽으면 된다). from과 to가 같으면 바뀐 것이 없는 저장이다."""
    check_revision("bundle", bundle.id, body.revision, bundle.revision)  # 낡은 목록이면 409가 먼저(잠금 뒤 저장 길이 한 번 더 본다)
    wanted = normalize_justification(body.from_text)
    rows = [row for row in await _load_rows(session, [bundle.id]) if normalize_justification(row.justification_extra) == wanted]
    if not rows:
        raise_rule(404, "justification_not_found")
    ops = [EditOp(op="edit", mapping_id=row.id, justification_extra=body.to) for row in rows]
    return await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)


# --- 쓰기: 되돌리기 ---


async def _find_last_save(session: AsyncSession, bundle_id: int, actor: str) -> BundleEvent | None:
    """부른 사람의 아직 되돌리지 않은 마지막 저장 — JSON 칸을 DB마다 다르게 묻지 않으려 최근 것부터 읽어 고른다."""
    events = await session.scalars(
        select(BundleEvent)
        .where(BundleEvent.bundle_id == bundle_id, BundleEvent.actor == actor, BundleEvent.kind == EVENT_SAVE)
        .order_by(BundleEvent.id.desc())
        .limit(MAX_UNDO_SCAN)
        .execution_options(populate_existing=True)
    )
    return next((event for event in events if not event.payload.get("undone")), None)


async def _has_lost_references(session: AsyncSession, bundle_id: int, snapshots: Sequence[dict[str, Any]]) -> bool:
    """되살릴 행이 가리키는 As-is 대상이나 To-be 마디가 그 사이 지워졌는가(문서를 지움)."""
    keys = {(snapshot["source_kind"], snapshot["source_id"]) for snapshot in snapshots}
    if await _find_missing_sources(session, bundle_id, keys) is not None:
        return True
    node_ids = {snapshot["target_node_id"] for snapshot in snapshots if snapshot["target_node_id"] is not None}
    if node_ids:
        alive = await session.scalar(select_live_nodes(func.count(TobeNode.id)).where(TobeNode.id.in_(node_ids)))
        return alive != len(node_ids)
    return False


async def undo_mappings(session: AsyncSession, bundle: Bundle, *, revision: int, actor: str) -> MappingWriteOut:
    """부른 사람의 마지막 저장을 되돌린다(N9-R5) — 그 저장이 건드린 As-is 대상의 행을 저장 앞의 값으로 되살린다.

    그 대상의 지금 행이 그 저장이 남긴 값과 다르면(다른 사람이 그 뒤에 고쳤다) 409 undo_conflict. 되돌린 저장에는 표시를 남겨
    두 번 되돌리지 않는다 — 다음 되돌리기는 그 앞의 저장으로 간다. 다시 하기는 없다.
    """
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    event = await _find_last_save(session, bundle.id, actor)
    if event is None:
        raise_rule(422, "nothing_to_undo")
    payload = event.payload
    keys: list[SourceKey] = [(kind, source_id) for kind, source_id in payload["sources"]]
    rows = await _load_source_rows(session, bundle.id, keys)
    current = [_snapshot(row) for row in _sort_rows(rows)]
    if sorted(map(_pick_compared, current)) != sorted(map(_pick_compared, payload["after"])):
        raise_rule(409, "undo_conflict", event_id=event.id)
    before: list[dict[str, Any]] = payload["before"]
    if await _has_lost_references(session, bundle.id, before):
        raise_rule(409, "undo_conflict", event_id=event.id)
    for found in rows.values():
        for row in found:
            await session.delete(row)
    await session.flush()
    restored = [
        Mapping(
            id=snapshot["id"], bundle_id=bundle.id, source_kind=snapshot["source_kind"], source_id=snapshot["source_id"],
            target_kind=snapshot["target_kind"], target_node_id=snapshot["target_node_id"], position=snapshot["position"],
            justification_extra=snapshot["justification_extra"], change_summary=snapshot["change_summary"],
            unchanged_override=snapshot["unchanged_override"], origin=snapshot["origin"],
            seed_line_label=snapshot.get("seed_line_label", ""),
            created_by=snapshot["created_by"], created_at=datetime.fromisoformat(snapshot["created_at"]),
            updated_by=actor,
        )
        for snapshot in before
    ]
    session.add_all(restored)
    await _unmark_seed_clears(session, bundle.id, payload.get("seed_clears", []))
    event.payload = {**payload, "undone": True}
    bundle.revision += 1
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_UNDO,
        payload={"event_id": event.id, "sources": payload["sources"], "rows": len(before)},
    )
    await session.flush()
    await _refresh_touched_examples(session, bundle.id, keys)
    return await _build_write_out(session, bundle, keys, current, restored)


# --- As-is 대상을 지울 때 ---


def _build_source_filter(model: type[Mapping] | type[SeedClear], document_id: int) -> Any:
    """As-is 대상이 그 문서 · 그 문서의 묶음 · 줄인 행(매핑과 사람이 지움 표시가 같은 꼴의 대상 칸을 가진다)."""
    return or_(
        and_(model.source_kind == SOURCE_DOCUMENT, model.source_id == document_id),
        and_(
            model.source_kind == SOURCE_GROUP,
            model.source_id.in_(select(AsisGroup.id).where(AsisGroup.document_id == document_id)),
        ),
        and_(
            model.source_kind == SOURCE_LINE,
            model.source_id.in_(select(AsisLine.id).where(AsisLine.document_id == document_id)),
        ),
    )


def _build_document_filter(document_id: int) -> Any:
    """그 문서를 가리키는 매핑 — As-is 쪽(문서 · 그 문서의 묶음 · 줄)과 To-be 쪽(그 문서의 마디)."""
    return or_(
        _build_source_filter(Mapping, document_id),
        Mapping.target_node_id.in_(select_live_nodes(TobeNode.id).where(TobeNode.document_id == document_id)),
    )


async def count_document_mappings(session: AsyncSession, document: Document) -> int:
    """문서를 지우면 함께 지워지는 매핑 수(N2-R10)."""
    return await session.scalar(
        select(func.count()).select_from(Mapping)
        .where(Mapping.bundle_id == document.bundle_id, _build_document_filter(document.id))
    ) or 0


async def delete_document_mappings(session: AsyncSession, document: Document) -> set[SourceKey]:
    """문서를 지우기 전에 그 문서를 가리키는 매핑과 사람이 지움 표시(SeedClear)를 지운다 — As-is 쪽 대상은 FK가 아니라 DB가 따라 지우지 않는다.

    지운 행이 닿던 번호 묶음의 예시도 새로 고친다(To-be 문서를 지우면 그 마디로 간 묶음, As-is 문서면 그 문서의 묶음).
    지운 행의 As-is 대상을 돌려준다 — To-be 문서면 지우기 기록이 Target removed 까닭(D25)의 재료로 싣는다.
    """
    keys = {
        (row.source_kind, row.source_id)
        for row in await session.execute(
            select(Mapping.source_kind, Mapping.source_id)
            .where(Mapping.bundle_id == document.bundle_id, _build_document_filter(document.id))
        )
    }
    await session.execute(
        delete(Mapping).where(Mapping.bundle_id == document.bundle_id, _build_document_filter(document.id))
    )
    await session.execute(
        delete(SeedClear).where(SeedClear.bundle_id == document.bundle_id, _build_source_filter(SeedClear, document.id))
    )
    if keys:
        await session.flush()
        await _refresh_touched_examples(session, document.bundle_id, keys)
    return keys


async def delete_source_mappings(session: AsyncSession, kind: str, source_ids: Collection[int]) -> None:
    """지워지는 As-is 묶음 · 줄을 가리키는 매핑과 사람이 지움 표시(SeedClear)를 지운다 — 줄을 손질해 묶음이 사라질 때(asis.rebuild_groups) 부른다.

    지워지는 묶음의 예시도 걷는다(줄을 손질해 남는 묶음의 예시는 손질하는 쪽이 refresh_examples로 새로 고친다).
    """
    if source_ids:
        await session.execute(delete(Mapping).where(Mapping.source_kind == kind, Mapping.source_id.in_(source_ids)))
        await session.execute(delete(SeedClear).where(SeedClear.source_kind == kind, SeedClear.source_id.in_(source_ids)))
        if kind == SOURCE_GROUP:
            await session.execute(delete(MappingExample).where(MappingExample.group_id.in_(source_ids)))


# --- 사유 목록 ---


async def note_phrase(session: AsyncSession, text: str, *, lang: str, actor: str) -> None:
    """덧붙인 사유를 목록에 적는다(N9-R2) — 새 글이면 행을 만들고, 있던 글(빈 글자를 접어 같은 글)이면 쓰인 수를 늘린다."""
    folded = fold_blanks(text)
    if not folded:
        return
    phrase = await session.scalar(select(JustificationPhrase).where(JustificationPhrase.text == folded))
    if phrase is None:
        try:
            # 다른 묶음의 저장이 같은 글을 막 넣었으면 유일 제약에 걸린다 — 그 저장만 물리고 있던 행을 쓴다
            async with session.begin_nested():
                session.add(JustificationPhrase(text=folded, lang=lang, created_by=actor))
            return
        except IntegrityError:
            phrase = await session.scalar(select(JustificationPhrase).where(JustificationPhrase.text == folded))
            if phrase is None:
                raise
    phrase.use_count += 1
    phrase.last_used_at = now()


def _build_phrase_admin_out(phrase: JustificationPhrase) -> PhraseAdminOut:
    return PhraseAdminOut(
        id=phrase.id, text=phrase.text, lang=phrase.lang, use_count=phrase.use_count, last_used_at=phrase.last_used_at,
        created_by=phrase.created_by, active=phrase.active,
    )


async def list_phrases(session: AsyncSession) -> PhraseListOut:
    """고르는 목록 — 켜진 사유를 최근에 쓴 것부터(전사 공용)."""
    phrases = await session.scalars(
        select(JustificationPhrase)
        .where(JustificationPhrase.active.is_(True))
        .order_by(JustificationPhrase.last_used_at.desc(), JustificationPhrase.id.desc())
        .limit(MAX_PHRASES)
    )
    return PhraseListOut(phrases=[
        PhraseOut(id=phrase.id, text=phrase.text, lang=phrase.lang, use_count=phrase.use_count) for phrase in phrases
    ])


async def list_admin_phrases(session: AsyncSession) -> PhraseAdminListOut:
    """관리 화면의 목록 — 꺼진 것까지, 최근에 쓴 것부터."""
    phrases = await session.scalars(
        select(JustificationPhrase).order_by(JustificationPhrase.last_used_at.desc(), JustificationPhrase.id.desc())
    )
    return PhraseAdminListOut(phrases=[_build_phrase_admin_out(phrase) for phrase in phrases])


async def update_phrase(session: AsyncSession, phrase_id: int, body: PhraseUpdateIn) -> PhraseAdminOut:
    """사유 글을 고치거나 끄고 켠다 — 이미 저장된 매핑의 사유 글은 바뀌지 않는다(목록만)."""
    phrase = await session.get(JustificationPhrase, phrase_id)
    if phrase is None:
        raise_rule(404, "phrase_not_found")
    if body.text is not None:
        folded = fold_blanks(body.text)
        if not folded:
            raise_rule(422, "phrase_empty")
        taken = await session.scalar(
            select(JustificationPhrase.id).where(JustificationPhrase.text == folded, JustificationPhrase.id != phrase_id)
        )
        if taken is not None:
            raise_rule(409, "phrase_exists", phrase_id=taken)
        phrase.text = folded
    if body.active is not None:
        phrase.active = body.active
    await session.flush()
    return _build_phrase_admin_out(phrase)


# --- 행 스냅숏 (As-is 손질 N16이 매핑 이동을 기록하고 되돌린다) ---


def snapshot_mapping(row: Mapping) -> dict[str, Any]:
    """기록에 남기는 행의 값 — 저장 기록(mappings.save)과 같은 꼴이라 두 되돌리기가 같은 값을 견준다."""
    return _snapshot(row)


async def list_source_snapshots(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> list[dict[str, Any]]:
    """그 As-is 대상들의 지금 행 스냅숏 — To-be 합치기가 고친 직후 그 대상들의 모습을 남기고, 되돌리기가 그사이 바뀌었는지 견준다."""
    return [_snapshot(row) for row in _sort_rows(await _load_source_rows(session, bundle_id, keys))]


def is_same_mapping(left: dict[str, Any], right: dict[str, Any]) -> bool:
    """두 스냅숏이 같은 행 값인가 — 되돌리기 전에 그 행이 그사이 바뀌지 않았는지 본다."""
    return _pick_compared(left) == _pick_compared(right)


def restore_mapping(bundle_id: int, snapshot: dict[str, Any], *, actor: str, source_id: int | None = None) -> Mapping:
    """스냅숏의 행을 제 id로 되살린다(세션에 더하는 것은 부르는 쪽). source_id를 주면 그 대상으로 — 다시 생긴 묶음의 id가 달라졌을 때."""
    return Mapping(
        id=snapshot["id"], bundle_id=bundle_id, source_kind=snapshot["source_kind"],
        source_id=snapshot["source_id"] if source_id is None else source_id, target_kind=snapshot["target_kind"],
        target_node_id=snapshot["target_node_id"], position=snapshot["position"],
        justification_extra=snapshot["justification_extra"], change_summary=snapshot["change_summary"],
        unchanged_override=snapshot["unchanged_override"], origin=snapshot["origin"],
        seed_line_label=snapshot.get("seed_line_label", ""), created_by=snapshot["created_by"],
        created_at=datetime.fromisoformat(snapshot["created_at"]), updated_by=actor,
    )
