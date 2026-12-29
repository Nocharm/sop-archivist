"""매핑 초기화(사용자 결정 2026-12-29) — 묶음의 매핑과 거기 쓴 글 · New 표시 · Recheck를 한꺼번에 비운다. 문서 · 문단 손질 · 구성원 · 설정은 그대로다.

저장 기록(mappings.save) 하나로 남긴다 — before는 지운 행 전부, after는 빈 목록이라 매핑 되돌리기(undo_mappings) 한 번에 글까지 돌아온다. Recheck는
행을 지우지 않고 그 대상을 sources에 실어 "그 뒤로 건드린 것"으로 끝낸다(rechecks.py) — 되돌리면 다시 살아난다. 커밋은 라우터가 한다.
"""

from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import MARK_KINDS
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.mapping_rules import SourceKey
from app.sop.mappings import (
    EVENT_SAVE,
    MAPPING_EVENT_SCHEMA,
    Revision,
    count_recheck_paragraphs,
    refresh_source_examples,
    snapshot_mapping,
)
from app.sop.membership import lock_bundle
from app.sop.models import Bundle, Mapping, MappingRecheck


class MappingResetIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision


class MappingResetCounts(BaseModel):
    """확인 창이 보이는 지울 수 — 원문도 쓴 글도 없다(구성원이 아닌 `bundle.admin`도 읽는다)."""

    revision: int
    mappings: int  # As-is 매핑 행(문서 · 문단 · 줄)
    change_summaries: int  # 글이 든 행(New 행까지)
    justifications: int
    new_marks: int  # New로 싣거나 뺀 To-be 문단
    rechecks: int  # 다시 확인할 As-is 문단


async def _load_all_rows(session: AsyncSession, bundle_id: int) -> list[Mapping]:
    return list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id == bundle_id).order_by(Mapping.source_kind, Mapping.source_id, Mapping.position, Mapping.id)
        .execution_options(populate_existing=True)
    ))


async def _build_counts(session: AsyncSession, bundle: Bundle, rows: list[Mapping]) -> MappingResetCounts:
    marks = {row.source_id for row in rows if row.source_kind in MARK_KINDS}
    return MappingResetCounts(
        revision=bundle.revision, mappings=sum(row.source_kind not in MARK_KINDS for row in rows),
        change_summaries=sum(row.change_summary != "" for row in rows), justifications=sum(row.justification_extra != "" for row in rows),
        new_marks=len(marks), rechecks=await count_recheck_paragraphs(session, bundle.id),
    )


async def count_reset(session: AsyncSession, bundle: Bundle) -> MappingResetCounts:
    return await _build_counts(session, bundle, await _load_all_rows(session, bundle.id))


async def reset_mappings(session: AsyncSession, bundle: Bundle, *, revision: int, actor: str) -> MappingResetCounts:
    """비우고 지운 수를 돌려준다. 확인 창을 본 뒤 누가 저장했으면 409 revision_conflict, 지울 것이 없으면 422 reset_nothing."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    rows = await _load_all_rows(session, bundle.id)
    counts = await _build_counts(session, bundle, rows)
    if not rows and counts.rechecks == 0:
        raise_rule(422, "reset_nothing")
    rechecks = await session.execute(
        select(MappingRecheck.source_kind, MappingRecheck.source_id).where(MappingRecheck.bundle_id == bundle.id).order_by(MappingRecheck.id)
    )
    # 이미 끝난 Recheck까지 — 문서째 매핑이 덮어 끝났던 것은 그 매핑이 없어지면 되살아난다
    keys: list[SourceKey] = list(dict.fromkeys([
        *((row.source_kind, row.source_id) for row in rows), *((kind, source_id) for kind, source_id in rechecks),
    ]))
    before = [snapshot_mapping(row) for row in rows]
    await session.execute(delete(Mapping).where(Mapping.bundle_id == bundle.id))
    bundle.revision += 1
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_SAVE,
        payload={
            "sources": [list(key) for key in keys], "before": before, "after": [], "undone": False, "schema": MAPPING_EVENT_SCHEMA,
            "reset": True,
        },
    )
    await session.flush()
    await refresh_source_examples(session, bundle.id, keys)
    return counts.model_copy(update={"revision": bundle.revision})
