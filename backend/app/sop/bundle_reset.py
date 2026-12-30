"""Bundle 초기화(사용자 결정 2026-12-29) — 어디까지 되돌릴지 단계로 고른다. 매핑(쓴 글 · New · Recheck까지) → 문단 손질까지 → 숨김까지(처음 읽은 모습).
따로 고르게 하지 않는 까닭: 매핑은 문단에 걸려 있어 문단만 되돌리면 매핑이 일부만 남는다. 문서 · 구성원 · 설정은 어느 단계에서도 그대로다.

매핑은 저장 기록(mappings.save) 하나로 비운다 — 문단이 그대로면 매핑 되돌리기(undo_mappings) 한 번에 돌아온다. 문단까지 바꾼 단계는 그 길로 되돌릴 수
없어 기록을 닫아 둔다. 초기화 바로 앞의 한 벌(매핑 · 바뀐 문서의 구조)은 묶음마다 하나 bundle_reset_states에 두고 undo_reset이 되살린다. Recheck는
행을 지우지 않고 그 대상을 sources에 실어 "그 뒤로 건드린 것"으로 끝낸다(rechecks.py) — 되돌리면 다시 살아난다. 원문 글은 기록 · 로그에 남기지
않는다. 커밋은 라우터가 한다.
"""

import asyncio
import gzip
import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.routers.admin import KstDatetime
from app.sop.carry_rules import StoredLine, match_structure
from app.sop.constants import (
    MARK_KINDS, SOURCE_DOCUMENT, SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE, TARGET_PARAGRAPH,
)
from app.sop.documents import READY_STATUS, build_edits_left, count_lost_edits, is_old_extractor
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.extract.types import ExtractResult
from app.sop.ingest import parse_extract_result
from app.sop.mapping_rules import SourceKey
from app.sop.mappings import (
    EVENT_BUNDLE_RESET, EVENT_BUNDLE_RESET_UNDO, EVENT_DOCUMENT_REPLACE, EVENT_DOCUMENT_REVERT, EVENT_DOCUMENT_SIDE_ANSWER,
    EVENT_OBJECT_SEND, EVENT_SAVE, MAPPING_EVENT_SCHEMA, Revision, count_recheck_paragraphs, is_same_mapping, refresh_reread_examples,
    refresh_source_examples, restore_mapping, snapshot_mapping,
)
from app.sop.membership import lock_bundle
from app.sop.models import Bundle, BundleEvent, BundleResetState, DocLine, DocParagraph, Document, Mapping, MappingRecheck, StructureEdit
from app.sop.paragraph_store import (
    count_structure_edits, dump_structure, load_extract_result, load_stored_lines, restore_structure, rewrite_structure,
)
from app.sop.reset_rules import DocumentReset, plan_document_reset

ResetLevel = Literal["mappings", "edits", "all"]
LEVEL_MAPPINGS: ResetLevel = "mappings"
LEVEL_ALL: ResetLevel = "all"
_ID_CHUNK = 500


class BundleResetIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision
    level: ResetLevel


class BundleResetUndoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision


class ResetPreviousOut(BaseModel):
    """되돌릴 수 있는 마지막 초기화와, 되돌리면 잃는 것 — 초기화한 뒤에 한 일."""

    level: ResetLevel
    reset_at: KstDatetime
    reset_by: str
    mappings_removed: int
    edits_removed: int
    mappings_missing: int  # 그 사이 지우거나 바꾼 문서 때문에 돌아오지 못하는 매핑


class BundleResetCounts(BaseModel):
    """확인 창이 보이는 수 — 원문도 쓴 글도 없다(구성원이 아닌 `bundle.admin`도 읽는다)."""

    revision: int
    mappings: int  # As-is 매핑 행(문서 · 문단 · 줄)
    change_summaries: int  # 글이 든 행(New 행까지)
    justifications: int
    new_marks: int  # New로 싣거나 뺀 To-be 문단
    rechecks: int  # 다시 확인할 As-is 문단
    edits: int  # 처음 읽은 것과 다른 문단
    hidden_lines: int  # 숨김이 처음과 다른 줄
    documents_kept: int  # 손질했지만 옛 방식으로 읽어 처음으로 돌리지 못하는 문서
    previous: ResetPreviousOut | None


class BundleResetResult(BaseModel):
    revision: int


# --- 셈하기 ---


async def _load_all_rows(session: AsyncSession, bundle_id: int) -> list[Mapping]:
    return list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id == bundle_id).order_by(Mapping.source_kind, Mapping.source_id, Mapping.position, Mapping.id)
        .execution_options(populate_existing=True)
    ))


@dataclass(frozen=True)
class _DocumentDraft:
    document: Document
    stored: list[StoredLine]
    plan: DocumentReset


async def _find_touched(session: AsyncSession, bundle_id: int) -> set[int]:
    """사람이 구조를 손댔을 수 있는 문서 — 조작 기록이 있거나, 기록이 지워지고 손질만 남는 일(파일 바꾸기 · 되돌리기 · 쪽 바꾸기 · 앞 초기화)이 있었던 것. 손대지 않은
    문서는 다시 파싱하지 않는다(읽는 규칙이 그 사이 바뀐 것을 사람의 손질로 세지 않게)."""
    found = set(await session.scalars(
        select(StructureEdit.document_id).join(Document, Document.id == StructureEdit.document_id).where(Document.bundle_id == bundle_id)
    ))
    kinds = (EVENT_DOCUMENT_REPLACE, EVENT_DOCUMENT_REVERT, EVENT_DOCUMENT_SIDE_ANSWER, EVENT_BUNDLE_RESET, EVENT_BUNDLE_RESET_UNDO)
    for payload in await session.scalars(
        select(BundleEvent.payload).where(BundleEvent.bundle_id == bundle_id, BundleEvent.kind.in_(kinds))
    ):
        found.update(payload.get("documents", ()))
        if payload.get("document_id") is not None:
            found.add(payload["document_id"])
    return found


async def _find_taken_titles(session: AsyncSession, document_id: int) -> set[int]:
    """제목 대체가 숨긴 제목 줄 — 숨기기와 같은 op(hide)로 적히지만 그 기록은 나눈 문단도 지운다(paragraph_edit._apply_take_title)."""
    return {
        record["id"] for payload in await session.scalars(
            select(StructureEdit.payload).where(StructureEdit.document_id == document_id, StructureEdit.op == "hide")
        ) if payload["paragraphs"]["removed"] for record in payload["lines"]["before"] if record.get("hidden") is False
    }


async def _draft_documents(session: AsyncSession, bundle: Bundle) -> tuple[list[_DocumentDraft], int]:
    """손댄 문서마다 처음 읽은 모습과의 차이, 그리고 옛 추출이라 다시 읽지 못하는 문서 수."""
    touched = await _find_touched(session, bundle.id)
    documents = list(await session.scalars(
        select(Document).where(Document.bundle_id == bundle.id, Document.status == READY_STATUS).order_by(Document.id)
    ))
    drafts: list[_DocumentDraft] = []
    kept = 0
    for document in (item for item in documents if item.id in touched):
        result, version = await load_extract_result(session, document.id)
        if is_old_extractor(version):
            kept += 1
            continue
        stored = await load_stored_lines(session, document.id)
        named = set(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document.id, DocParagraph.name != "")))
        plan = await asyncio.to_thread(
            _plan_document, result, document.lang_layout or "", bundle.output_lang, stored, named, await _find_taken_titles(session, document.id),
        )
        if plan.edited or plan.hidden:
            drafts.append(_DocumentDraft(document=document, stored=stored, plan=plan))
    return drafts, kept


def _plan_document(
    result: ExtractResult, layout: str, output_lang: str, stored: list[StoredLine], named: set[int], titles: set[int]
) -> DocumentReset:
    return plan_document_reset(stored, named, parse_extract_result(result, layout, output_lang), titles)


async def count_reset(session: AsyncSession, bundle: Bundle) -> BundleResetCounts:
    rows = await _load_all_rows(session, bundle.id)
    drafts, kept = await _draft_documents(session, bundle)
    undo = await _plan_undo(session, bundle.id)
    return BundleResetCounts(
        revision=bundle.revision, mappings=sum(row.source_kind not in MARK_KINDS for row in rows),
        change_summaries=sum(row.change_summary != "" for row in rows), justifications=sum(row.justification_extra != "" for row in rows),
        new_marks=len({row.source_id for row in rows if row.source_kind in MARK_KINDS}),
        rechecks=await count_recheck_paragraphs(session, bundle.id),
        edits=sum(draft.plan.edited for draft in drafts), hidden_lines=sum(draft.plan.hidden for draft in drafts), documents_kept=kept,
        previous=None if undo is None else ResetPreviousOut(
            level=undo.kept.level, reset_at=undo.kept.reset_at, reset_by=undo.kept.reset_by, mappings_removed=undo.mappings_removed,
            edits_removed=undo.edits_removed, mappings_missing=undo.mappings_missing,
        ),
    )


# --- 초기화 ---


async def reset_bundle(session: AsyncSession, bundle: Bundle, *, revision: int, level: ResetLevel, actor: str) -> BundleResetResult:
    """그 단계까지 비운다. 확인 창을 본 뒤 누가 저장했으면 409 revision_conflict, 그 단계에 되돌릴 것이 없으면 422 reset_nothing."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    rows = await _load_all_rows(session, bundle.id)
    drafts = [] if level == LEVEL_MAPPINGS else (await _draft_documents(session, bundle))[0]
    if level != LEVEL_ALL:
        drafts = [draft for draft in drafts if draft.plan.edited]
    if not rows and not drafts and await count_recheck_paragraphs(session, bundle.id) == 0:
        raise_rule(422, "reset_nothing")
    rechecks = await session.execute(
        select(MappingRecheck.source_kind, MappingRecheck.source_id).where(MappingRecheck.bundle_id == bundle.id).order_by(MappingRecheck.id)
    )
    # 이미 끝난 Recheck까지 — 문서째 매핑이 덮어 끝났던 것은 그 매핑이 없어지면 되살아난다
    keys: list[SourceKey] = list(dict.fromkeys([
        *((row.source_kind, row.source_id) for row in rows), *((kind, source_id) for kind, source_id in rechecks),
    ]))
    before = [snapshot_mapping(row) for row in rows]
    edits = {draft.document.id: await count_lost_edits(session, draft.document) for draft in drafts}
    state = {
        "sides": {str(document_id): side for document_id, side in await session.execute(
            select(Document.id, Document.side).where(Document.bundle_id == bundle.id)
        )},
        "structures": {
            str(draft.document.id): {
                "sha256": draft.document.sha256, "structure": await dump_structure(session, draft.document.id), "edits": edits[draft.document.id],
            }
            for draft in drafts
        },
        "mappings": before,
    }
    await session.execute(delete(Mapping).where(Mapping.bundle_id == bundle.id))
    bundle.revision += 1
    if drafts:
        await _close_saves(session, bundle.id, closed_by=EVENT_BUNDLE_RESET)
    event = record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_SAVE,
        payload={
            "sources": [list(key) for key in keys], "before": [] if drafts else before, "after": [], "undone": bool(drafts),
            "schema": MAPPING_EVENT_SCHEMA, "reset": True, **({"closed_by": EVENT_BUNDLE_RESET} if drafts else {}),
        },
    )
    await session.flush()
    for draft in drafts:
        parsed = draft.plan.fresh if level == LEVEL_ALL else draft.plan.with_hidden
        await rewrite_structure(session, draft.document.id, parsed, match_structure(draft.stored, parsed))
    if drafts:
        # 문단까지인 단계는 사람의 숨김을 남긴다. 손질 없던 문서의 숨김 차이는 읽기 규칙이 바뀐 것이라 세지 않는다
        left = {} if level == LEVEL_ALL else {draft.document.id: draft.plan.hidden for draft in drafts if edits[draft.document.id]}
        record_event(
            session, bundle_id=bundle.id, actor=actor, kind=EVENT_BUNDLE_RESET,
            payload={
                "level": level, "documents": [draft.document.id for draft in drafts], "mappings": len(rows), "schema": MAPPING_EVENT_SCHEMA,
                **build_edits_left(left),
            },
        )
    await _keep_state(session, bundle.id, state, level=level, event_id=event.id, actor=actor)
    await session.flush()
    for draft in drafts:
        await refresh_reread_examples(session, draft.document, [], {line.paragraph_id for line in draft.stored})
    await refresh_source_examples(session, bundle.id, keys)
    return BundleResetResult(revision=bundle.revision)


async def _close_saves(session: AsyncSession, bundle_id: int, *, closed_by: str | None, after: int = 0) -> None:
    """아직 되돌리지 않은 저장 · 표 그림 보내기를 되돌리기 차례에서 뺀다(모든 사람의 것) — 남겨 두면 늘 409인 기록이 맨 앞을 막는다. closed_by가 없으면
    없던 일로 본다(초기화 앞으로 돌아가며 사라진 저장)."""
    for event in await session.scalars(
        select(BundleEvent).where(
            BundleEvent.bundle_id == bundle_id, BundleEvent.kind.in_((EVENT_SAVE, EVENT_OBJECT_SEND)), BundleEvent.id > after
        ).execution_options(populate_existing=True)
    ):
        if not event.payload.get("undone"):
            event.payload = {**event.payload, "undone": True, **({} if closed_by is None else {"closed_by": closed_by})}


async def _keep_state(session: AsyncSession, bundle_id: int, state: dict[str, Any], *, level: ResetLevel, event_id: int, actor: str) -> None:
    packed = await asyncio.to_thread(lambda: gzip.compress(json.dumps(state, ensure_ascii=False).encode("utf-8")))
    await session.execute(delete(BundleResetState).where(BundleResetState.bundle_id == bundle_id))
    await session.execute(insert(BundleResetState).values(
        bundle_id=bundle_id, level=level, event_id=event_id, state=packed, reset_by=actor, reset_at=now(),
    ))


# --- 되돌리기 ---


@dataclass(frozen=True)
class _UndoPlan:
    kept: Any  # bundle_reset_states 행
    structures: dict[int, dict[str, Any]]  # 되돌릴 문서 → 구조
    edits_left: dict[int, int]  # 되돌릴 문서 → 초기화 앞의 손질 수 — 구조만 돌아오고 조작 기록은 없다
    current: list[Mapping]
    restored: list[dict[str, Any]]
    mappings_removed: int
    mappings_missing: int
    edits_removed: int


async def _plan_undo(session: AsyncSession, bundle_id: int) -> _UndoPlan | None:
    kept = (await session.execute(
        select(BundleResetState.level, BundleResetState.event_id, BundleResetState.state, BundleResetState.reset_by, BundleResetState.reset_at)
        .where(BundleResetState.bundle_id == bundle_id)
    )).first()
    if kept is None:
        return None
    state = await asyncio.to_thread(lambda: json.loads(gzip.decompress(kept.state)))
    # 그 사이 지웠거나 쪽을 바꾼 문서로는 매핑을 되살리지 않고, 파일을 바꾼 문서의 구조는 지금 것을 둔다
    documents = {
        document_id: sha256 for document_id, side, sha256 in await session.execute(
            select(Document.id, Document.side, Document.sha256).where(Document.bundle_id == bundle_id)
        ) if state["sides"].get(str(document_id)) == side
    }
    structures = {
        int(document_id): item["structure"] for document_id, item in state["structures"].items()
        if documents.get(int(document_id)) == item["sha256"]
    }
    is_open = await _find_open_ends(session, state["mappings"], structures, set(documents))
    restored = [row for row in state["mappings"] if is_open(row)]
    snapshots = {row["id"]: row for row in restored}
    current = await _load_all_rows(session, bundle_id)
    return _UndoPlan(
        kept=kept, structures=structures, current=current, restored=restored,
        edits_left={document_id: state["structures"][str(document_id)].get("edits", 0) for document_id in structures},
        mappings_removed=sum(
            row.id not in snapshots or not is_same_mapping(snapshot_mapping(row), snapshots[row.id]) for row in current
        ),
        mappings_missing=len(state["mappings"]) - len(restored),
        edits_removed=sum([await count_structure_edits(session, document_id) for document_id in structures]),
    )


async def _find_open_ends(
    session: AsyncSession, rows: Sequence[dict[str, Any]], structures: dict[int, dict[str, Any]], documents: set[int]
) -> Callable[[dict[str, Any]], bool]:
    """되살릴 행의 두 끝이 있는지 — 되돌릴 문서 쪽은 되살아나므로 그 구조로, 나머지는 지금 보이는 줄로 본다."""
    paragraphs = {row["target_paragraph_id"] for row in rows} | {row["source_id"] for row in rows if row["source_kind"] == SOURCE_PARAGRAPH}
    lines = {row.get("target_line_id") for row in rows} | {row["source_id"] for row in rows if row["source_kind"] == SOURCE_LINE}
    open_paragraphs = {row["id"] for item in structures.values() for row in item["paragraphs"]}
    open_lines = {row["id"] for item in structures.values() for row in item["lines"]}
    others = documents - set(structures)
    for wanted, column, found in ((paragraphs, DocLine.paragraph_id, open_paragraphs), (lines, DocLine.id, open_lines)):
        ids = sorted({item for item in wanted if item is not None} - found)
        for start in range(0, len(ids), _ID_CHUNK):
            found.update(await session.scalars(
                select(column).where(column.in_(ids[start:start + _ID_CHUNK]), DocLine.hidden.is_(False), DocLine.document_id.in_(others))
            ))

    def is_open(row: dict[str, Any]) -> bool:
        kind, source_id = row["source_kind"], row["source_id"]
        if kind == SOURCE_DOCUMENT and source_id not in documents or kind == SOURCE_PARAGRAPH and source_id not in open_paragraphs:
            return False
        if kind == SOURCE_LINE and source_id not in open_lines:
            return False
        if row["target_kind"] == TARGET_PARAGRAPH:
            return row["target_paragraph_id"] in open_paragraphs
        return row["target_kind"] != TARGET_LINE or row["target_line_id"] in open_lines

    return is_open


async def undo_reset(session: AsyncSession, bundle: Bundle, *, revision: int, actor: str) -> BundleResetResult:
    """마지막 초기화 바로 앞으로 — 매핑 · 글 · New · Recheck와 그때 바꾼 문서의 문단 · 숨김. 초기화한 뒤에 한 매핑과 그 문서들의 손질은 없어진다(화면이 먼저
    수를 보인다). 되돌릴 초기화가 없으면 409 no_previous_reset. 문단 손질의 되돌리기 기록은 되살리지 않는다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    plan = await _plan_undo(session, bundle.id)
    if plan is None:
        raise_rule(409, "no_previous_reset")
    keys = {(row.source_kind, row.source_id) for row in plan.current} | {(row["source_kind"], row["source_id"]) for row in plan.restored}
    for row in plan.current:
        session.expunge(row)  # 지운 행의 id로 다시 넣는다 — 세션이 옛 객체를 쥐고 있지 않게
    await session.execute(delete(Mapping).where(Mapping.bundle_id == bundle.id))
    touched: dict[int, set[int]] = {}
    for document_id, structure in plan.structures.items():
        now_ids = await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document_id))
        touched[document_id] = set(now_ids) | {row["id"] for row in structure["paragraphs"]}
        await restore_structure(session, document_id, structure)
    session.add_all([restore_mapping(bundle.id, row, actor=actor) for row in plan.restored])
    await session.flush()
    await _close_saves(session, bundle.id, closed_by=None, after=plan.kept.event_id)
    reset_event = await session.get(BundleEvent, plan.kept.event_id)
    if reset_event is not None:
        reset_event.payload = {**{key: value for key, value in reset_event.payload.items() if key != "closed_by"}, "undone": True}
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_BUNDLE_RESET_UNDO,
        payload={
            "level": plan.kept.level, "documents": sorted(plan.structures), "mappings": plan.mappings_removed,
            "mappings_restored": len(plan.restored), "schema": MAPPING_EVENT_SCHEMA, **build_edits_left(plan.edits_left),
        },
    )
    await session.execute(delete(BundleResetState).where(BundleResetState.bundle_id == bundle.id))
    bundle.revision += 1
    await session.flush()
    for document_id, paragraph_ids in touched.items():
        document = await session.get(Document, document_id)
        if document is not None:
            await refresh_reread_examples(session, document, [], paragraph_ids)
    await refresh_source_examples(session, bundle.id, keys)
    return BundleResetResult(revision=bundle.revision)
