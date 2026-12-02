"""Assign 되돌리기 스냅숏 엔진 — 묶음의 판단 상태 표를 덤프·비교·되쓴다 (설계: 2026-11-13-assign-undo §5.2·§5.3, docs/architecture/decisions.md)."""

import time
from collections import defaultdict
from collections.abc import Awaitable, Callable, Collection
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Annotated, Literal, TypeVar

from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import ColumnElement, DateTime, Select, Table, and_, delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.constants import SLOT_HEADING
from app.sop.detach import ORIGIN_TRANSLATION, UNASSIGNED, load_source_target_ids
from app.sop.errors import raise_rule
from app.sop.events import record_event
from app.sop.groups import select_in_chunks
from app.sop.membership import lock_bundle
from app.sop.models import (
    AiSuggestion,
    Bundle,
    BundleEvent,
    DecisionStep,
    Document,
    TargetDoc,
    TargetDocNaSlot,
    TargetHiddenSection,
    TargetSentence,
    TargetSource,
    TargetTextHistory,
    Unit,
    UnitDecision,
    UnitEdit,
    UnitPair,
    UnitPairMember,
    WiStep,
)
from app.sop.outline import DocOutline, load_doc_outlines
from app.sop.pair_settle import has_diverging_fates, load_decided_fates
from app.sop.schemas import NO_NUL
from app.sop.tobe import MAX_DB_INT, is_within_slot
from app.sop.units import UNIT_ACTIVE

# 표 이름 → 행 키 문자열 → 열 값(JSON에 담을 수 있는 값, 시각은 ISO 문자열)
Snapshot = dict[str, dict[str, dict]]

# 어긋남 비교와 되쓰기에서 빼는 열 — revision은 되쓸 때 "지금 값 + 1"로 따로 정하고 updated_at은 DB가 채운다
_UNCOMPARED_COLUMNS = frozenset({"revision", "updated_at"})
# 행에 unit_id가 없어 어느 줄인지 못 대는 어긋남의 표시(호출하는 쪽이 걸러 낸다)
UNKNOWN_UNIT_ID = -1


@dataclass(frozen=True)
class _TableSpec:
    """추적하는 판단 상태 표 하나 — 묶음 거르기·행 키·찍는 열·고치기만 하는지."""

    table: Table
    key_columns: tuple[str, ...]
    scope: Callable[[Select, int], Select]
    columns: tuple[str, ...] | None = None  # None이면 모든 열
    is_update_only: bool = False

    @property
    def name(self) -> str:
        return self.table.name

    def get_column_names(self) -> tuple[str, ...]:
        return self.columns or tuple(column.name for column in self.table.columns)


_DECISIONS = UnitDecision.__table__
_TARGETS = TargetSentence.__table__
_SOURCES = TargetSource.__table__
_PAIRS = UnitPair.__table__
_MEMBERS = UnitPairMember.__table__
_SUGGESTIONS = AiSuggestion.__table__
_DOCUMENTS = Document.__table__
_HIDDEN = TargetHiddenSection.__table__

# 덤프·비교 순서. 되쓰기 순서는 write_state가 FK에 맞춰 따로 정한다.
TRACKED_TABLES: tuple[_TableSpec, ...] = (
    _TableSpec(_DECISIONS, ("unit_id",), lambda query, bundle_id: query.where(_DECISIONS.c.bundle_id == bundle_id)),
    _TableSpec(_TARGETS, ("id",), lambda query, bundle_id: query.where(_TARGETS.c.bundle_id == bundle_id)),
    _TableSpec(
        _SOURCES,
        ("target_id", "unit_id"),
        lambda query, bundle_id: query.join(_TARGETS, _TARGETS.c.id == _SOURCES.c.target_id).where(
            _TARGETS.c.bundle_id == bundle_id
        ),
    ),
    _TableSpec(
        _PAIRS,
        ("id",),
        lambda query, bundle_id: query.join(_DOCUMENTS, _DOCUMENTS.c.id == _PAIRS.c.document_id).where(
            _DOCUMENTS.c.bundle_id == bundle_id
        ),
    ),
    _TableSpec(
        _MEMBERS,
        ("pair_id", "unit_id"),
        lambda query, bundle_id: query.join(_PAIRS, _PAIRS.c.id == _MEMBERS.c.pair_id)
        .join(_DOCUMENTS, _DOCUMENTS.c.id == _PAIRS.c.document_id)
        .where(_DOCUMENTS.c.bundle_id == bundle_id),
    ),
    _TableSpec(
        _SUGGESTIONS,
        ("id",),
        lambda query, bundle_id: query.where(_SUGGESTIONS.c.bundle_id == bundle_id),
        columns=("id", "result", "adoption", "adopted_by", "adopted_at"),
        is_update_only=True,
    ),
    # 사람이 숨긴 New 구역(F9) — 숨기기 · 풀기가 한 행을 넣고 지운다. 이 표가 없던 때의 단계는 이 이름의 키가 없다(빈 것으로 읽는다)
    _TableSpec(
        _HIDDEN,
        ("id",),
        lambda query, bundle_id: query.join(_DOCUMENTS, _DOCUMENTS.c.id == _HIDDEN.c.document_id).where(
            _DOCUMENTS.c.bundle_id == bundle_id
        ),
    ),
)
_SPECS = {spec.name: spec for spec in TRACKED_TABLES}


def _format_key(row: dict, key_columns: tuple[str, ...]) -> str:
    return ",".join(str(row[name]) for name in key_columns)


def _to_json_value(value: object) -> object:
    return value.isoformat() if isinstance(value, datetime) else value


def _from_json_value(table: Table, name: str, value: object) -> object:
    if isinstance(value, str) and isinstance(table.c[name].type, DateTime):
        return datetime.fromisoformat(value)
    return value


async def dump_bundle_state(session: AsyncSession, bundle_id: int) -> Snapshot:
    """묶음의 판단 상태 표를 전부 읽어 스냅숏으로 — 표마다 질의 한 번."""
    state: Snapshot = {}
    for spec in TRACKED_TABLES:
        names = spec.get_column_names()
        query = spec.scope(select(*(spec.table.c[name] for name in names)), bundle_id)
        rows = (await session.execute(query)).mappings().all()
        state[spec.name] = {
            _format_key(row, spec.key_columns): {name: _to_json_value(row[name]) for name in names} for row in rows
        }
    return state


def diff_states(before: Snapshot, after: Snapshot) -> tuple[Snapshot, Snapshot]:
    """바뀐 행(값이 다르거나 한쪽에만 있는 행)만 남긴 (before, after) — 한쪽에 없는 행은 그쪽에 싣지 않는다."""
    before_diff: Snapshot = {}
    after_diff: Snapshot = {}
    for name in _SPECS:
        old_rows, new_rows = before.get(name, {}), after.get(name, {})
        changed = {key for key in old_rows.keys() | new_rows.keys() if old_rows.get(key) != new_rows.get(key)}
        before_diff[name] = {key: old_rows[key] for key in changed if key in old_rows}
        after_diff[name] = {key: new_rows[key] for key in changed if key in new_rows}
    return before_diff, after_diff


def _strip_uncompared(row: dict) -> dict:
    return {name: value for name, value in row.items() if name not in _UNCOMPARED_COLUMNS}


def find_mismatches(expected: Snapshot, current: Snapshot, *, other: Snapshot | None = None) -> list[int]:
    """기대한 행이 지금과 다른 줄의 unit_id들(revision·updated_at은 보지 않는다).

    expected의 행은 지금도 같은 값으로 있어야 하고, other(단계의 반대쪽)에만 있는 행은 지금 없어야 한다.
    unit_id가 없는 행의 어긋남은 UNKNOWN_UNIT_ID 하나로만 알린다.
    """
    unit_ids: set[int] = set()
    for name in _SPECS:
        expected_rows, current_rows = expected.get(name, {}), current.get(name, {})
        for key, row in expected_rows.items():
            now = current_rows.get(key)
            if now is None or _strip_uncompared(now) != _strip_uncompared(row):
                unit_ids.add(row.get("unit_id", UNKNOWN_UNIT_ID))
        for key, row in (other or {}).get(name, {}).items():
            if key not in expected_rows and key in current_rows:
                unit_ids.add(row.get("unit_id", UNKNOWN_UNIT_ID))
    return sorted(unit_ids)


def _build_key_condition(spec: _TableSpec, row: dict) -> ColumnElement[bool]:
    return and_(*(spec.table.c[name] == row[name] for name in spec.key_columns))


def _build_values(spec: _TableSpec, row: dict) -> dict:
    return {
        name: _from_json_value(spec.table, name, value)
        for name, value in row.items()
        if name not in _UNCOMPARED_COLUMNS
    }


def _has_revision(spec: _TableSpec) -> bool:
    return "revision" in spec.table.c and "revision" in spec.get_column_names()


async def write_state(
    session: AsyncSession, bundle_id: int, target: Snapshot, current: Snapshot, *, other: Snapshot | None = None
) -> None:
    """지금 상태(current, dump_bundle_state)를 target에 맞춘다 — 지우기(자식 먼저) → 넣기(부모 먼저, 같은 id) → 고치기.

    other(단계의 반대쪽)에만 있는 행은 지운다. 고치는 행의 revision은 지금 값 + 1, 다시 넣는 행은 target 값 + 1.
    bundle_id는 덤프와 같은 묶음임을 호출 쪽에 드러내려고 받는다(쓰기는 행 키로 한다).
    """
    other = other or {}

    def _list_deletes(name: str) -> list[dict]:
        if _SPECS[name].is_update_only:
            return []
        wanted, now = target.get(name, {}), current.get(name, {})
        return [now[key] for key in other.get(name, {}) if key not in wanted and key in now]

    def _list_inserts(name: str) -> list[dict]:
        if _SPECS[name].is_update_only:
            return []
        now = current.get(name, {})
        return [row for key, row in target.get(name, {}).items() if key not in now]

    # 지우기 — 출처·짝 멤버 → 새 문장(칸 문장 먼저) → 짝. 숨김 행은 다른 표가 가리키지 않아 차례와 무관하다
    for name in ("target_hidden_sections", "target_sources", "unit_pair_members", "target_sentences", "unit_pairs"):
        spec = _SPECS[name]
        rows = _list_deletes(name)
        if name == "target_sentences":
            rows.sort(key=lambda row: row["parent_target_id"] is None)
        for row in rows:
            await session.execute(delete(spec.table).where(_build_key_condition(spec, row)))

    # 넣기 — 짝 → 새 문장(부모 먼저) → 짝 멤버·출처
    for name in (
        "unit_decisions", "unit_pairs", "target_sentences", "unit_pair_members", "target_sources", "target_hidden_sections",
    ):
        spec = _SPECS[name]
        rows = _list_inserts(name)
        if name == "target_sentences":
            rows = _order_parents_first(rows)
        for row in rows:
            values = _build_values(spec, row)
            if _has_revision(spec):
                values["revision"] = row["revision"] + 1
            await session.execute(insert(spec.table).values(**values))

    # 고치기 — 양쪽에 다 있는데 값이 다른 행
    for spec in TRACKED_TABLES:
        now_rows = current.get(spec.name, {})
        for key, row in target.get(spec.name, {}).items():
            now = now_rows.get(key)
            if now is None or _strip_uncompared(now) == _strip_uncompared(row):
                continue
            values = _build_values(spec, row)
            if _has_revision(spec):
                values["revision"] = now["revision"] + 1
            await session.execute(update(spec.table).where(_build_key_condition(spec, row)).values(**values))
    await session.flush()


def _order_parents_first(rows: list[dict]) -> list[dict]:
    """다시 넣을 새 문장을 부모가 먼저 오게 — 부모가 같은 무리에 없으면 이미 DB에 있다."""
    pending = {row["id"]: row for row in rows}
    ordered: list[dict] = []
    while pending:
        ready = [row for row in pending.values() if row["parent_target_id"] not in pending]
        for row in ready:
            ordered.append(pending.pop(row["id"]))
    return ordered


# ── 저장마다 단계 기록 (설계 §5.1·§5.4·§4.4) ─────────────────────────────────

# 세션 하나에 남기는 단계 수 — 넘치면 가장 오래된 단계부터 버린다
MAX_STEPS_PER_SESSION = 100
# 기록할 때 이보다 오래된 단계는 지운다
STEP_TTL = timedelta(hours=24)
STEP_APPLIED = "applied"
STEP_UNDONE = "undone"

T = TypeVar("T")

# 화면이 이름을 주는 관계 묶음 저장의 동작 — save_group 하나가 모두 맡아 서버만으로는 가를 수 없다
# split_new · merge_new — 빈 템플릿 용지의 나누기 · 합치기(스텝 8), Old 원문 편집의 cut · merge와 다른 판단 저장 단계. drop_translation — 남은 번역 지우기
SaveOp = Literal["confirm", "hold", "link", "unlink", "mark_new", "link_source", "split_new", "merge_new", "drop_translation"]
_StepToken = Annotated[str, StringConstraints(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")]
_StepId = Annotated[int, Field(ge=1, le=MAX_DB_INT)]


class UndoMetaIn(BaseModel):
    """판단 저장 요청에 실리는 되돌리기 기록 정보 — 없으면 그 저장은 기록하지 않는다."""

    session: _StepToken  # Assign 화면을 열 때마다 화면이 만드는 id
    op: SaveOp | None = None
    focus_unit_id: _StepId | None = None
    focus_target_id: _StepId | None = None
    step_key: _StepToken | None = None  # 여러 요청으로 나뉜 한 동작을 한 단계로 합치는 키
    scope_label: Annotated[str, StringConstraints(max_length=200), NO_NUL] | None = None


def _merge_diffs(old_before: Snapshot, old_after: Snapshot, new_before: Snapshot, new_after: Snapshot) -> tuple[
    Snapshot, Snapshot
]:
    """한 단계에 이어 붙인 두 diff를 하나로 — before는 처음 값, after는 나중 값, 그대로 돌아온 행은 뺀다.

    새 diff의 before에만 있는 행은 앞 단계가 건드리지 않은 행이라 그 값이 처음 값이다. 앞 단계가 만든 행(after에만 있던 것)은
    처음에 없었으므로 before에 넣지 않는다 — 그 행을 이번에 지웠으면 양쪽 모두에서 사라진다.
    """
    before: Snapshot = {}
    after: Snapshot = {}
    for name in _SPECS:
        old_b, old_a = old_before.get(name, {}), old_after.get(name, {})
        new_b, new_a = new_before.get(name, {}), new_after.get(name, {})
        merged_before = dict(old_b)
        for key, row in new_b.items():
            if key not in old_b and key not in old_a:
                merged_before[key] = row
        merged_after = {key: row for key, row in old_a.items() if key not in new_b or key in new_a}
        merged_after.update(new_a)
        unchanged = {key for key in merged_before.keys() & merged_after.keys() if merged_before[key] == merged_after[key]}
        before[name] = {key: row for key, row in merged_before.items() if key not in unchanged}
        after[name] = {key: row for key, row in merged_after.items() if key not in unchanged}
    return before, after


def _list_decision_unit_ids(after: Snapshot) -> list[int]:
    return sorted(int(key) for key in after.get("unit_decisions", {}))


async def _prune_steps(session: AsyncSession, bundle_id: int, actor: str, session_key: str) -> None:
    """새 단계를 남기기 전 정리 — 그 세션의 되돌린 단계(선형), 같은 사람의 다른 세션 단계, 24시간 지난 단계."""
    mine = and_(DecisionStep.bundle_id == bundle_id, DecisionStep.actor == actor)
    await session.execute(
        delete(DecisionStep).where(
            mine, DecisionStep.session_key == session_key, DecisionStep.state == STEP_UNDONE
        )
    )
    await session.execute(delete(DecisionStep).where(mine, DecisionStep.session_key != session_key))
    await session.execute(
        delete(DecisionStep).where(DecisionStep.bundle_id == bundle_id, DecisionStep.created_at < now() - STEP_TTL)
    )


async def _cap_steps(session: AsyncSession, bundle_id: int, actor: str, session_key: str) -> None:
    """세션 단계가 상한을 넘으면 seq가 작은 것부터 버린다."""
    in_session = and_(
        DecisionStep.bundle_id == bundle_id, DecisionStep.actor == actor, DecisionStep.session_key == session_key
    )
    seqs = (await session.scalars(select(DecisionStep.seq).where(in_session).order_by(DecisionStep.seq.desc()))).all()
    if len(seqs) > MAX_STEPS_PER_SESSION:
        await session.execute(delete(DecisionStep).where(in_session, DecisionStep.seq <= seqs[MAX_STEPS_PER_SESSION]))


async def _load_last_step(session: AsyncSession, bundle_id: int, actor: str, session_key: str) -> DecisionStep | None:
    return await session.scalar(
        select(DecisionStep)
        .where(DecisionStep.bundle_id == bundle_id, DecisionStep.actor == actor, DecisionStep.session_key == session_key)
        .order_by(DecisionStep.seq.desc())
        .limit(1)
    )


async def _get_next_seq(session: AsyncSession, bundle_id: int, actor: str, session_key: str) -> int:
    latest = await session.scalar(
        select(func.max(DecisionStep.seq)).where(
            DecisionStep.bundle_id == bundle_id, DecisionStep.actor == actor, DecisionStep.session_key == session_key
        )
    )
    return (latest or 0) + 1


async def record_snapshot_step(
    session: AsyncSession,
    bundle: Bundle,
    actor: str,
    meta: UndoMetaIn | None,
    op: str,
    run: Callable[[], Awaitable[T]],
    timings: dict[str, float] | None = None,
) -> T:
    """판단 저장 하나(run)를 감싸 전후 바뀐 행을 한 단계로 남긴다 — meta가 없으면 run만. 커밋은 호출부가 한다.

    같은 세션의 맨 끝 단계가 아직 applied이고 step_key가 같으면 그 단계에 이어 붙인다. 바뀐 것이 없으면 남기지 않는다.
    timings를 주면 `dump_ms`(덤프 둘)와 `run_ms`(run + flush)를 밀리초로 채운다 — 측정 로그용(meta가 없으면 dump_ms는 0).
    """
    timings = timings if timings is not None else {}
    timings["dump_ms"] = 0.0
    if meta is None:
        started = time.perf_counter()
        result = await run()
        timings["run_ms"] = (time.perf_counter() - started) * 1000
        return result
    # 덤프와 저장 사이에 다른 쓰기가 끼지 않게 먼저 잠근다(저장 함수가 다시 잠가도 같은 트랜잭션이다)
    await lock_bundle(session, bundle)
    started = time.perf_counter()
    before_state = await dump_bundle_state(session, bundle.id)
    dumped = time.perf_counter()
    result = await run()
    await session.flush()
    ran = time.perf_counter()
    after_state = await dump_bundle_state(session, bundle.id)
    finished = time.perf_counter()
    timings["dump_ms"] = ((dumped - started) + (finished - ran)) * 1000
    timings["run_ms"] = (ran - dumped) * 1000
    before, after = diff_states(before_state, after_state)
    if not any(before.values()) and not any(after.values()):
        return result

    await _prune_steps(session, bundle.id, actor, meta.session)
    last = await _load_last_step(session, bundle.id, actor, meta.session)
    focus = {"unit_id": meta.focus_unit_id, "target_id": meta.focus_target_id}
    if (
        last is not None
        and meta.step_key is not None
        and last.step_key == meta.step_key
        and last.state == STEP_APPLIED
        and last.kind == "snapshot"
    ):
        last.before, last.after = _merge_diffs(last.before, last.after, before, after)
        last.focus = focus
        last.unit_ids = [meta.focus_unit_id] if meta.focus_unit_id else _list_decision_unit_ids(last.after)
    else:
        session.add(
            DecisionStep(
                bundle_id=bundle.id, actor=actor, session_key=meta.session,
                seq=await _get_next_seq(session, bundle.id, actor, meta.session), op=op, kind="snapshot",
                state=STEP_APPLIED, step_key=meta.step_key, focus=focus,
                unit_ids=[meta.focus_unit_id] if meta.focus_unit_id else _list_decision_unit_ids(after),
                scope_label=meta.scope_label, before=before, after=after,
            )
        )
        await session.flush()
        await _cap_steps(session, bundle.id, actor, meta.session)
    await session.flush()
    return result


async def record_unit_edit_step(
    session: AsyncSession, bundle: Bundle, actor: str, meta: UndoMetaIn, document_id: int, before_state: Snapshot,
    closed_suggestion_ids: Collection[int] = (),
) -> None:
    """Assign 안의 단위 편집(자르기·합치기·언어 바꾸기)을 한 단계로 — 그 문서의 방금 만든 Split 편집 기록을 가리키고(설계 §4.4),
    편집이 함께 바꾼 판단 상태(떼어 낸 배정 · 풀린 짝 · 지운 새 문장)를 before_state(편집 전 덤프)와 견준 diff로 찍는다 — 되돌리면 그것도 되살린다(B6).

    단계 이름은 편집 종류를 따르되 split은 Assign에서 부르는 이름 cut이다.
    """
    edit = await session.scalar(
        select(UnitEdit)
        .where(UnitEdit.document_id == document_id, UnitEdit.state == "applied")  # editing.EDIT_APPLIED — editing이 이 모듈을 거쳐 들여와 직접 못 쓴다
        .order_by(UnitEdit.seq.desc())
        .limit(1)
    )
    if edit is None:
        return
    await session.flush()
    before, after = diff_states(before_state, await dump_bundle_state(session, bundle.id))
    # 이 편집이 거둔 분류·묶기 제안(stale)만 단계에서 뺀다 - 되돌려도 은퇴한 줄의 제안이 되살아나지 않는다(E3-R2).
    # 떼어 내기가 stale로 만든 번역 제안 같은 다른 변경은 그대로 실어 되돌리면 돌아온다
    for closed in closed_suggestion_ids:
        before["ai_suggestions"].pop(str(closed), None)
        after["ai_suggestions"].pop(str(closed), None)
    # 편집이 만든 단위의 빈 판단 행은 편집 기록의 몫이다(되돌리면 단위와 함께 은퇴해 남고 다시 하면 그대로 돌아온다) - 찍으면 그 뒤 그 조각을
    # 판단했을 때 confirm_required 대신 undo_conflict가 된다
    for unit_id in edit.created_unit_ids:
        if str(unit_id) not in before.get("unit_decisions", {}):
            after.get("unit_decisions", {}).pop(str(unit_id), None)
    await _prune_steps(session, bundle.id, actor, meta.session)
    session.add(
        DecisionStep(
            bundle_id=bundle.id, actor=actor, session_key=meta.session,
            seq=await _get_next_seq(session, bundle.id, actor, meta.session),
            op="cut" if edit.op == "split" else edit.op, kind="unit_edit", before=before, after=after,
            state=STEP_APPLIED, step_key=meta.step_key,
            focus={"unit_id": meta.focus_unit_id, "target_id": meta.focus_target_id},
            unit_ids=[meta.focus_unit_id] if meta.focus_unit_id else list(edit.retired_unit_ids) or [int(unit_id) for unit_id in edit.lang_changes],
            scope_label=meta.scope_label, document_id=document_id, unit_edit_id=edit.id,
        )
    )
    await session.flush()
    await _cap_steps(session, bundle.id, actor, meta.session)


# ── 되돌리기·다시 하기 (설계 §5.3·§5.5) ─────────────────────────────────────


class DecisionStepIn(BaseModel):
    session: _StepToken


class DecisionStepResult(BaseModel):
    op: str
    unit_ids: list[int]
    focus_unit_id: int | None
    focus_target_id: int | None
    scope_label: str | None
    can_undo: bool
    can_redo: bool
    # 판단 상태(배정 · 새 문장 · 짝)도 되썼나 - 판단 단계는 늘, 편집 단계는 그 편집이 판단을 바꿨을 때만(화면이 다시 받을 범위를 고른다)
    restored_decisions: bool


async def undo_step(session: AsyncSession, bundle: Bundle, actor: str, session_key: str) -> DecisionStepResult:
    """그 세션의 마지막 applied 단계를 되돌린다 — 잠금·작업 중 검사·커밋은 호출부가 한다."""
    return await _move_step(session, bundle, actor, session_key, backwards=True)


async def redo_step(session: AsyncSession, bundle: Bundle, actor: str, session_key: str) -> DecisionStepResult:
    """그 세션의 첫 undone 단계를 다시 한다 — 잠금·작업 중 검사·커밋은 호출부가 한다."""
    return await _move_step(session, bundle, actor, session_key, backwards=False)


async def _move_step(
    session: AsyncSession, bundle: Bundle, actor: str, session_key: str, *, backwards: bool
) -> DecisionStepResult:
    mine = and_(DecisionStep.bundle_id == bundle.id, DecisionStep.actor == actor, DecisionStep.session_key == session_key)
    if backwards:
        query = select(DecisionStep).where(mine, DecisionStep.state == STEP_APPLIED).order_by(DecisionStep.seq.desc())
    else:
        query = select(DecisionStep).where(mine, DecisionStep.state == STEP_UNDONE).order_by(DecisionStep.seq)
    step = await session.scalar(query.limit(1))
    if step is None:
        raise_rule(409, "nothing_to_undo" if backwards else "nothing_to_redo")

    if step.kind == "unit_edit":
        await _move_unit_edit(session, step, actor, backwards=backwards)
    else:
        await _move_snapshot(session, bundle.id, step, actor, backwards=backwards)
    step.state = STEP_UNDONE if backwards else STEP_APPLIED
    # 단계 id는 다음 움직임이 되쓸 쪽이 언제부터 참이었는지 찾는 데 쓴다(_load_restore_since)
    record_event(
        session, bundle_id=bundle.id, actor=actor, action="decision.undo" if backwards else "decision.redo",
        target_type="unit", target_ids=list(step.unit_ids), reason=step.op, detail={"step_id": step.id},
    )
    await session.flush()

    states = set((await session.scalars(select(DecisionStep.state).where(mine))).all())
    return DecisionStepResult(
        op=step.op, unit_ids=list(step.unit_ids), focus_unit_id=(step.focus or {}).get("unit_id"),
        focus_target_id=(step.focus or {}).get("target_id"), scope_label=step.scope_label,
        can_undo=STEP_APPLIED in states, can_redo=STEP_UNDONE in states,
        restored_decisions=step.kind != "unit_edit" or any(step.before.values()) or any(step.after.values()),
    )


async def _move_snapshot(
    session: AsyncSession, bundle_id: int, step: DecisionStep, actor: str, *, backwards: bool
) -> None:
    """단계의 한쪽(expected)이 지금과 같을 때만 반대쪽(restore)으로 되쓴다 — 하나라도 어긋나면 아무것도 바꾸지 않고 409."""
    expected, restore = (step.after, step.before) if backwards else (step.before, step.after)
    current = await dump_bundle_state(session, bundle_id)
    _ensure_unchanged(expected, restore, current)
    await _restore_state(session, bundle_id, step, expected, restore, current, seen=current, actor=actor, backwards=backwards)


def _ensure_unchanged(expected: Snapshot, restore: Snapshot, current: Snapshot) -> None:
    """단계의 한쪽(expected)이 지금과 같은지 — 그 뒤 누가 그 줄을 바꿨으면 409 undo_conflict."""
    mismatched = find_mismatches(expected, current, other=restore)
    if mismatched:
        raise_rule(409, "undo_conflict", unit_ids=[unit_id for unit_id in mismatched if unit_id != UNKNOWN_UNIT_ID])


async def _restore_state(
    session: AsyncSession, bundle_id: int, step: DecisionStep, expected: Snapshot, restore: Snapshot, current: Snapshot,
    *, seen: Snapshot, actor: str, backwards: bool, retired: Collection[int] = (),
) -> None:
    """지금(current) 상태를 restore로 되쓴다 — 되쓸 수 없는 경우(아래 검사)는 아무것도 바꾸지 않고 409.

    seen은 움직이기 전에 expected와 견준 덤프다 — 단계의 expected 쪽을 실제 모습으로 다시 찍는 데 쓴다(편집 단계는 그 사이 편집이 끼어 current와 다르다).
    retired는 같은 단계의 편집이 방금 은퇴시킨 단위 — 그 단위의 (미배정으로 뗀) 판단 행은 편집 기록의 일부라 되써도 된다.
    """
    # 은퇴한 Unit을 가리키는 행을 되살리면 판단이 없는 Unit에 걸린다(사라진 Unit이면 FK 위반)
    inactive = sorted(set(await _find_inactive_units(session, restore)) - set(retired))
    if inactive:
        raise_rule(409, "undo_conflict", unit_ids=inactive)
    # 그 뒤 저절로 삭제된 줄(여기부터 본문 등)이 된 Unit에 판단 · 새 문장 · 짝을 되살리면 배정 줄이 아닌 줄에 판단이 남는다 — 먼저 삭제 취소
    noise = await _find_noise_units(session, restore)
    if noise:
        raise_rule(409, "undo_conflict", unit_ids=noise)
    # 지울 새 문장·짝에 그 뒤 남이 붙인 행(출처·칸 문장·짝 멤버)이 있으면 같이 사라지므로 거절한다
    dependents = _find_unrecorded_dependents(expected, restore, current)
    if dependents is not None:
        raise_rule(409, "undo_conflict", unit_ids=dependents)
    # 되살릴 짝 멤버의 Unit이 그 뒤 다른 짝에 들어갔으면(Unit 하나는 짝 하나에만) 되쓰지 않는다
    repaired = _find_repaired_units(expected, restore, current)
    if repaired:
        raise_rule(409, "undo_conflict", unit_ids=repaired)
    # 되살릴 새 문장의 자리가 그 뒤 To-Be에서 사라졌으면(문서 삭제·칸 N/A·WI 단계 삭제) 되쓰지 않는다
    misplaced = await _find_misplaced_targets(session, bundle_id, restore)
    if misplaced is not None:
        raise_rule(409, "undo_conflict", unit_ids=misplaced)
    # 다시 넣을 새 문장의 문서를 그 뒤 결과물 C에서 순서 바꿨으면 옛 순번으로 돌아와 칸 맨 앞에 끼어드니 되쓰지 않는다
    reordered = await _find_reordered_targets(session, step, restore, current)
    if reordered is not None:
        raise_rule(409, "undo_conflict", unit_ids=reordered)
    # 글·자리를 되쓸 새 문장을 그 뒤 단계 밖에서 번역했으면 이제 없는 글의 번역이 남으므로 쓸지 않고 거절한다
    retranslated = await _find_unrecorded_translations(session, expected, restore, current)
    if retranslated is not None:
        raise_rule(409, "undo_conflict", unit_ids=retranslated)

    pair_document_ids = _collect_pair_documents(expected, restore, current)
    try:
        # 위 검사가 못 본 제약 위반도 500이 아니라 409로 — 그 단계가 남아 매번 500이면 더 앞 단계도 못 되돌린다
        async with session.begin_nested():
            _record_text_history(session, restore, current, actor)
            await write_state(session, bundle_id, restore, current, other=expected)
            # 짝의 운명은 단계 밖 짝 상대·짝 행에도 달려 행 비교로는 못 본다 — 되쓴 결과에서 재고, 갈리면 savepoint째 물린다
            split = await _find_split_pairs(session, _collect_restored_units(expected, restore))
            if split:
                raise_rule(409, "undo_conflict", unit_ids=split)
    except IntegrityError:
        raise_rule(409, "undo_conflict", unit_ids=list(step.unit_ids))
    if pair_document_ids:
        # 짝 모양이 바뀐 문서는 revision을 올린다(pairs._record와 같다) — 옛 짝 모양을 든 화면의 저장이 409가 되게
        await session.execute(
            update(Document).where(Document.id.in_(pair_document_ids)).values(revision=Document.revision + 1)
        )

    # 단계의 두 쪽을 실제 모습(지금 revision)으로 바꿔 둔다 — 다음에 같은 행을 다시 넣을 때 revision이 뒤로 가지 않게
    fresh = await dump_bundle_state(session, bundle_id)
    new_expected, new_restore = _pick_rows(seen, expected), _pick_rows(fresh, restore)
    if backwards:
        step.after, step.before = new_expected, new_restore
    else:
        step.before, step.after = new_expected, new_restore


async def _move_unit_edit(session: AsyncSession, step: DecisionStep, actor: str, *, backwards: bool) -> None:
    """편집 단계 — 가리키는 Split 편집이 그 문서의 마지막 applied(undo)·첫 undone(redo)일 때만 Split 되돌리기를 부르고,
    단계가 찍은 판단 상태(배정 · 짝 · 새 문장)도 스냅숏처럼 되쓴다(B6).

    찍은 상태가 지금과 다르면(그 뒤 누가 바꿨다) 편집도 움직이지 않고 409 undo_conflict. 찍은 판단의 단위는 확인 없이 떼고 되쓰며,
    그 밖에 판단이 걸린 단위(그 뒤 판단한 조각)가 있으면 confirm 없이 불러 Split의 409 confirm_required가 그대로 올라간다(설계 §4.4).
    """
    # editing이 이 모듈(UndoMetaIn)을 들여와 위에서 들이면 순환한다
    from app.sop.editing import EDIT_APPLIED, EDIT_UNDONE, leave_pairs, redo_edit, undo_edit

    document = await session.get(Document, step.document_id) if step.document_id is not None else None
    if document is None or step.unit_edit_id is None:
        raise_rule(409, "undo_conflict", unit_ids=list(step.unit_ids))
    if backwards:
        query = select(UnitEdit.id).where(UnitEdit.document_id == document.id, UnitEdit.state == EDIT_APPLIED)
        query = query.order_by(UnitEdit.seq.desc())
    else:
        query = select(UnitEdit.id).where(UnitEdit.document_id == document.id, UnitEdit.state == EDIT_UNDONE)
        query = query.order_by(UnitEdit.seq)
    if await session.scalar(query.limit(1)) != step.unit_edit_id:
        raise_rule(409, "undo_conflict", unit_ids=list(step.unit_ids))
    expected, restore = (step.after, step.before) if backwards else (step.before, step.after)
    # B6 전 단계와 판단을 건드리지 않은 편집은 찍은 것이 없다 - 편집만 움직인다
    has_state = any(expected.values()) or any(restore.values())
    seen = await dump_bundle_state(session, document.bundle_id) if has_state else {}
    if has_state:
        _ensure_unchanged(expected, restore, seen)
    settled = {int(key) for key in expected.get("unit_decisions", {})} | _list_settled_new_units(expected, seen)
    move = undo_edit if backwards else redo_edit
    # 찍은 상태가 있으면 짝은 스냅숏이 되쓴다 - 기록 재생이 짝을 다시 세우면(제목 ↔ 문장 · 표 표시) 새 짝 id가 되쓸 짝과 부딪친다
    result = await move(
        session, document, confirm=False, actor=actor, settled=settled, keeps_pairs=has_state,
        restoring_unit_ids=_list_new_units(restore),
    )
    if has_state:
        await session.flush()
        current = await dump_bundle_state(session, document.bundle_id)
        await _restore_state(
            session, document.bundle_id, step, expected, restore, current, seen=seen, actor=actor, backwards=backwards,
            retired=result.retired_unit_ids,
        )
        # 단계 밖에서 은퇴한 단위로 맺은 짝(그 뒤 남이 맺은 짝)은 되쓰기가 모른다 - 기록 재생이 하던 대로 뺀다
        await leave_pairs(session, result.retired_unit_ids)


def _list_new_units(state: Snapshot) -> set[int]:
    """찍은 새 문장이 붙은 New 문서 단위들(입구 1 새 문장은 없다)."""
    rows = state.get("target_sentences", {}).values()
    return {row["new_unit_id"] for row in rows if row["new_unit_id"] is not None}


def _list_settled_new_units(expected: Snapshot, seen: Snapshot) -> set[int]:
    """확인 없이 떼어도 되는 New 단위 — 찍은 새 문장의 단위에서, 찍지 않은 새 문장에 이음 · 판단이 걸린 단위를 뺀 것.

    단위 하나에 새 문장이 둘인 자료가 있다(쪼개기 먼저 설계 §4-1의 결함이 남긴 중복) — 그 둘째 행에 남이 이은 것은 되쓰기가 모른다.
    """
    recorded = expected.get("target_sentences", {})
    sourced = {row["target_id"] for row in seen.get("target_sources", {}).values()}
    others = {
        row["new_unit_id"]
        for key, row in seen.get("target_sentences", {}).items()
        if key not in recorded and (row["status"] != UNASSIGNED or row["id"] in sourced)
    }
    return _list_new_units(expected) - others


async def _find_inactive_units(session: AsyncSession, restore: Snapshot) -> list[int]:
    """되쓸 쪽 판단·출처·짝 멤버가 가리키는 Unit 중 지금 활성이 아닌(또는 없는) 것."""
    unit_ids = {int(key) for key in restore.get("unit_decisions", {})}
    for name in ("target_sources", "unit_pair_members"):
        unit_ids.update(row["unit_id"] for row in restore.get(name, {}).values())
    if not unit_ids:
        return []
    active = set(
        (await session.scalars(select(Unit.id).where(Unit.id.in_(unit_ids), Unit.status == UNIT_ACTIVE))).all()
    )
    return sorted(unit_ids - active)


async def _find_noise_units(session: AsyncSession, restore: Snapshot) -> list[int]:
    """되쓸 쪽이 판단(미배정이 아닌 것) · 출처 · 짝 · 새 문장을 거는 Unit 중 지금 잡음 표시(noise_kind)가 붙은 것."""
    unit_ids = {
        int(key) for key, row in restore.get("unit_decisions", {}).items()
        if row["status"] != UNASSIGNED or row["disposition"] != UNASSIGNED
    }
    for name in ("target_sources", "unit_pair_members"):
        unit_ids.update(row["unit_id"] for row in restore.get(name, {}).values())
    unit_ids |= _list_new_units(restore)
    if not unit_ids:
        return []
    rows = await select_in_chunks(
        session, lambda chunk: select(Unit.id).where(Unit.id.in_(chunk), Unit.noise_kind.is_not(None)), unit_ids
    )
    return sorted(row[0] for row in rows)


def _find_unrecorded_dependents(expected: Snapshot, restore: Snapshot, current: Snapshot) -> list[int] | None:
    """지울 새 문장·짝(expected에만 있는 행)에 딸린 지금 행 중 단계에 없는 것의 unit_id — cascade로 말없이 사라질 남의 일.

    없으면 None. 있는데 unit_id를 못 대면(출처 없는 칸 문장) 빈 목록이다.
    """
    gone_targets = {int(key) for key in expected.get("target_sentences", {}) if key not in restore.get("target_sentences", {})}
    gone_pairs = {int(key) for key in expected.get("unit_pairs", {}) if key not in restore.get("unit_pairs", {})}
    unit_ids: set[int] = set()
    for key, row in current.get("target_sources", {}).items():
        if row["target_id"] in gone_targets and key not in expected.get("target_sources", {}):
            unit_ids.add(row["unit_id"])
    for key, row in current.get("unit_pair_members", {}).items():
        if row["pair_id"] in gone_pairs and key not in expected.get("unit_pair_members", {}):
            unit_ids.add(row["unit_id"])
    for key, row in current.get("target_sentences", {}).items():
        if row["parent_target_id"] in gone_targets and key not in expected.get("target_sentences", {}):
            unit_ids.update(_list_source_units(current, int(key)) or [UNKNOWN_UNIT_ID])
    return sorted(unit_ids - {UNKNOWN_UNIT_ID}) if unit_ids else None


def _find_repaired_units(expected: Snapshot, restore: Snapshot, current: Snapshot) -> list[int]:
    """다시 넣을 짝 멤버의 unit_id 중 되쓰기 뒤에도 남는 다른 짝 멤버 행이 이미 가진 것."""
    now_members = current.get("unit_pair_members", {})
    restore_members = restore.get("unit_pair_members", {})
    deleted = {key for key in expected.get("unit_pair_members", {}) if key not in restore_members}
    taken = {row["unit_id"] for key, row in now_members.items() if key not in deleted}
    return sorted(
        {row["unit_id"] for key, row in restore_members.items() if key not in now_members and row["unit_id"] in taken}
    )


async def _find_misplaced_targets(session: AsyncSession, bundle_id: int, restore: Snapshot) -> list[int] | None:
    """되쓸 새 문장 중 자리가 지금 To-Be에 없는 것의 출처 unit_id들 — 모두 제자리면 None.

    문서가 있어야 하고, SOP 칸은 그 문서의 골격에 남아 있고(뺀 절차·부록·범주의 키는 없다) N/A가 아니어야 하며(상위 칸 N/A는
    하위 칸도 덮는다), WI 단계는 선언되어 있어야 한다. 문서 종류가 바뀌어 칸·단계가 맞지 않는 경우도 걸린다.
    되살릴 칸 제목의 글이 지금 칸 이름과 다르면(그 뒤 항목의 이름·순서를 바꿨다) 옛 이름이 결과물에 나가니 그것도 되쓰지 않는다.
    """
    rows = restore.get("target_sentences", {})
    if not rows:
        return None
    docs = {doc.id: doc for doc in await session.scalars(select(TargetDoc).where(TargetDoc.bundle_id == bundle_id))}
    outlines = await load_doc_outlines(session, [doc.id for doc in docs.values() if doc.doc_type == "sop"])
    na_slots: dict[int, list[str]] = {}
    for doc_id, slot_key in await session.execute(
        select(TargetDocNaSlot.target_doc_id, TargetDocNaSlot.slot_key).where(TargetDocNaSlot.target_doc_id.in_(docs))
    ):
        na_slots.setdefault(doc_id, []).append(slot_key)
    steps = set(
        (await session.execute(select(WiStep.target_doc_id, WiStep.step_no).where(WiStep.target_doc_id.in_(docs)))).all()
    )
    misplaced: list[int] = []
    for key, row in rows.items():
        doc = docs.get(row["target_doc_id"])
        slot_key, wi_step = row["slot_key"], row["wi_step"]
        is_placed = doc is not None and (
            (slot_key is None or _is_slot_open(row, outlines.get(doc.id), na_slots.get(doc.id, ())))
            and (wi_step is None or (doc.doc_type == "wi" and (doc.id, wi_step) in steps))
        )
        if not is_placed:
            misplaced.append(int(key))
    if not misplaced:
        return None
    return sorted({unit_id for target_id in misplaced for unit_id in _list_source_units(restore, target_id)})


def _is_slot_open(row: dict, outline: DocOutline | None, na_slots: Collection[str]) -> bool:
    """되쓸 새 문장의 SOP 칸이 지금도 줄을 받는 자리인가 — outline은 그 문서의 골격(SOP가 아니면 None)."""
    slot_key = row["slot_key"]
    if outline is None or outline.find(slot_key) is None:
        return False
    if any(is_within_slot(slot_key, na_slot) for na_slot in na_slots):
        return False
    return row["kind"] != SLOT_HEADING or row["confirmed_text"] == outline.get_label(slot_key)


def _list_source_units(state: Snapshot, target_id: int) -> list[int]:
    return [row["unit_id"] for row in state.get("target_sources", {}).values() if row["target_id"] == target_id]


# 결과물 C 순서 바꾸기의 작업 기록(routers/sop_outputs) — 그 문서의 맨 위 새 문장 전부에 순번을 다시 매긴다
_REORDER_ACTION = "targets.reorder"
_STEP_MOVE_ACTIONS = ("decision.undo", "decision.redo")


async def _load_restore_since(session: AsyncSession, step: DecisionStep) -> datetime:
    """되쓸 쪽이 마지막으로 참이던 때 — 단계가 마지막으로 움직인 때(그 단계 id를 실은 undo·redo 기록), 움직인 적 없으면 남긴 때.

    DecisionStep은 남긴 때(created_at)만 있고 undo·redo 때 시각을 고치지 않아 움직임은 작업 기록에서 찾는다.
    """
    moves = await session.scalars(
        select(BundleEvent)
        .where(
            BundleEvent.bundle_id == step.bundle_id, BundleEvent.actor == step.actor,
            BundleEvent.action.in_(_STEP_MOVE_ACTIONS), BundleEvent.occurred_at >= step.created_at,
        )
        .order_by(BundleEvent.id.desc())
    )
    return next((event.occurred_at for event in moves if event.detail.get("step_id") == step.id), step.created_at)


async def _find_reordered_targets(
    session: AsyncSession, step: DecisionStep, restore: Snapshot, current: Snapshot
) -> list[int] | None:
    """다시 넣을 새 문장(restore에만 있고 지금 없는 행)의 문서를 그 뒤 결과물 C에서 순서 바꿨으면 그 새 문장의 출처 unit_id들 — 없으면 None.

    순서 바꾸기는 단계 밖 행(같은 문서의 다른 새 문장)의 순번을 다시 매겨 행 비교로는 안 보인다. 지금 있는 행의 순번이 바뀐 것은
    find_mismatches가 본다.
    """
    now_rows = current.get("target_sentences", {})
    recreated = {key: row for key, row in restore.get("target_sentences", {}).items() if key not in now_rows}
    if not recreated:
        return None
    # undo가 되쓸 before는 남기거나 마지막 redo 때까지, redo가 되쓸 after는 마지막 undo 때까지 참이었다 — 그 뒤의 순서 바꾸기만 본다
    since = await _load_restore_since(session, step)
    reordered_doc_ids = {
        doc_id
        for target_ids in await session.scalars(
            select(BundleEvent.target_ids).where(
                BundleEvent.bundle_id == step.bundle_id, BundleEvent.action == _REORDER_ACTION,
                BundleEvent.occurred_at > since,
            )
        )
        for doc_id in target_ids
    }
    hit = [int(key) for key, row in recreated.items() if row["target_doc_id"] in reordered_doc_ids]
    if not hit:
        return None
    return sorted({unit_id for target_id in hit for unit_id in _list_source_units(restore, target_id)})


def _collect_restored_units(expected: Snapshot, restore: Snapshot) -> set[int]:
    """되쓰기가 판단·짝 멤버·출처를 바꾸는 Unit — 운명이 바뀔 수 있는 짝은 이 Unit이 든 짝뿐이다."""
    unit_ids: set[int] = set()
    for side in (expected, restore):
        unit_ids.update(int(key) for key in side.get("unit_decisions", {}))
        for name in ("unit_pair_members", "target_sources"):
            unit_ids.update(row["unit_id"] for row in side.get(name, {}).values())
    return unit_ids


async def _find_split_pairs(session: AsyncSession, unit_ids: Collection[int]) -> list[int]:
    """unit_ids가 든 짝 중 지금 운명이 둘 이상으로 갈린 짝의 멤버 unit_id — 판정은 settle_pairs와 같은 pair_settle 한 벌이다."""
    pair_ids = {
        row[0] for row in await select_in_chunks(
            session, lambda chunk: select(UnitPairMember.pair_id).where(UnitPairMember.unit_id.in_(chunk)), unit_ids
        )
    }
    members: dict[int, list[int]] = defaultdict(list)
    for pair_id, unit_id in await select_in_chunks(
        session,
        lambda chunk: select(UnitPairMember.pair_id, UnitPairMember.unit_id).where(UnitPairMember.pair_id.in_(chunk)),
        pair_ids,
    ):
        members[pair_id].append(unit_id)
    fates = await load_decided_fates(session, [unit_id for group in members.values() for unit_id in group])
    return sorted({unit_id for group in members.values() if has_diverging_fates(fates, group) for unit_id in group})


# 번역이 옮긴 출처 새 문장의 자리 — decisions._Place와 같은 열이다(절 경로는 저장이 바꾸지 않고 sweep_translations가 따라 옮기기만 한다)
_TRANSLATED_PLACE_COLUMNS = ("target_doc_id", "slot_key", "wi_step", "wi_part", "cell_row", "cell_col", "parent_target_id")


def _read_translated_shape(row: dict) -> tuple:
    """번역이 옮긴 출처의 모습 — 글(확정 글, 없으면 AI 글)과 자리. decisions._is_source_changed와 같은 기준이다."""
    return (row["confirmed_text"] or row["ai_text"], *(row[name] for name in _TRANSLATED_PLACE_COLUMNS))


def _find_reshaped_targets(expected: Snapshot, restore: Snapshot) -> set[int]:
    """되쓰기가 글·자리·출처 단위를 바꾸거나 지우는 새 문장 id — sweep_translations가 번역을 다시 보게 하는 경우와 같다."""
    old_rows, new_rows = expected.get("target_sentences", {}), restore.get("target_sentences", {})
    reshaped = {
        int(key) for key, row in old_rows.items()
        if key not in new_rows or _read_translated_shape(row) != _read_translated_shape(new_rows[key])
    }
    old_links, new_links = expected.get("target_sources", {}), restore.get("target_sources", {})
    reshaped.update(row["target_id"] for key, row in old_links.items() if key not in new_links)
    reshaped.update(row["target_id"] for key, row in new_links.items() if key not in old_links)
    return reshaped


async def _find_unrecorded_translations(
    session: AsyncSession, expected: Snapshot, restore: Snapshot, current: Snapshot
) -> list[int] | None:
    """되쓰기가 글·자리를 바꾸거나 지우는 새 문장에 단계에 없는 번역이 지금 있으면 그 새 문장의 출처 unit_id들 — 없으면 None.

    단계를 남긴 저장은 그 새 문장의 번역을 그때 모두 쓸었으니(sweep_translations — 지우거나 보류해 단계에 든다) 단계에 없는 번역은
    그 뒤에 지금 글을 옮긴 것이다. 되쓰면 이제 없는 글의 번역이 남는다(확정이면 옛 글의 번역이 확정인 채 나간다).
    """
    reshaped = _find_reshaped_targets(expected, restore)
    if not reshaped:
        return None
    recorded = expected.get("target_sentences", {}).keys() | restore.get("target_sentences", {}).keys()
    others = [
        int(key) for key, row in current.get("target_sentences", {}).items()
        if row["origin"] == ORIGIN_TRANSLATION and key not in recorded
    ]
    stale = {source_id for source_id in (await load_source_target_ids(session, others)).values() if source_id in reshaped}
    if not stale:
        return None
    return sorted({
        row["unit_id"] for state in (current, restore) for row in state.get("target_sources", {}).values()
        if row["target_id"] in stale
    })


def _collect_pair_documents(expected: Snapshot, restore: Snapshot, current: Snapshot) -> list[int]:
    """단계가 건드린 짝(짝 행이나 멤버 행)이 속한 문서들."""
    pair_ids: set[int] = set()
    for side in (expected, restore):
        pair_ids.update(int(key) for key in side.get("unit_pairs", {}))
        pair_ids.update(row["pair_id"] for row in side.get("unit_pair_members", {}).values())
    document_of: dict[int, int] = {}
    for side in (current, expected, restore):
        document_of.update({int(key): row["document_id"] for key, row in side.get("unit_pairs", {}).items()})
    return sorted({document_of[pair_id] for pair_id in pair_ids if pair_id in document_of})


def _record_text_history(session: AsyncSession, restore: Snapshot, current: Snapshot, actor: str) -> None:
    """되쓰기로 확정 글이 바뀌는 새 문장은 바뀌기 직전 글을 남긴다(보통 저장과 같다)."""
    now_rows = current.get("target_sentences", {})
    for key, row in restore.get("target_sentences", {}).items():
        now_row = now_rows.get(key)
        if now_row is not None and now_row["confirmed_text"] and now_row["confirmed_text"] != row["confirmed_text"]:
            session.add(TargetTextHistory(target_id=int(key), previous_text=now_row["confirmed_text"], changed_by=actor))


def _pick_rows(state: Snapshot, keys_from: Snapshot) -> Snapshot:
    """keys_from에 있는 행 키만 state에서 골라낸다(지금 없는 행은 뺀다)."""
    return {
        name: {key: state.get(name, {})[key] for key in rows if key in state.get(name, {})}
        for name, rows in keys_from.items()
    }
