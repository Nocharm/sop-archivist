"""표 · 그림 게이트(설계 docs/superpowers/specs/2026-12-10-table-figure-gate-design.md) — 보낼 때 고른 표 · 그림을 오브젝트로 올려 바로
매핑한다. 게이트 판정은 paragraph_edit.read_object_pick 하나(읽기 · 쓰기가 같이 부른다), 오브젝트 만들기는 문단 조작 길(apply_edit —
structure_edits 한 줄씩), 매핑은 저장 길(apply_mapping_ops — mappings.save 한 줄) 그대로다. 이 모듈은 둘을 한 트랜잭션에 엮고
bundle_events objects.send 한 줄로 묶어 되돌리기 한 번(undo_object_send)이 모두 거꾸로 하게 한다. 커밋 · 롤백은 라우터가 한다."""

from collections.abc import Sequence
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import ASIS_SIDE, SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE, TARGET_PARAGRAPH, TOBE_SIDE
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.mappings import (
    EVENT_OBJECT_SEND, EVENT_SAVE, MAX_OPS, MAX_UNDO_SCAN, AddOp, ClearOp, SetOp, SourceIn, TargetIn, apply_mapping_ops, find_last_save, undo_mappings,
)
from app.sop.membership import lock_bundle
from app.sop.models import Bundle, BundleEvent, DocLine, Document, Mapping, StructureEdit
from app.sop.paragraph_edit import (
    MAX_LINES, OP_MAKE_OBJECT, DbId, EditPayload, EditRequest, ObjectPick, ObjectRange, ParagraphName, Revision, UndoRequest, apply_edit,
    build_object_context, build_object_preview, load_edit_line_document, load_state, read_object_pick, undo_edit,
)

EVENT_OBJECT_UNDO = "objects.undo"
OBJECT_SEND_SCHEMA = 1  # objects.send 기록 꼴 — {edits: [{document_id, edit_id}], save_event_id, undone}
GateLineIds = Annotated[list[DbId], Field(max_length=MAX_LINES)]
Side = Literal["asis", "tobe"]


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게


# --- 읽기: 게이트가 열릴지 (POST /bundles/{id}/object-gate) ---


class ObjectGateIn(_StrictModel):
    """보낼 때 두 쪽에서 고른 줄 — 줄을 고르지 않은 쪽은 빈 목록(그 쪽은 null)."""

    asis_line_ids: GateLineIds = []
    tobe_line_ids: GateLineIds = []


class ObjectGateOut(BaseModel):
    """한 쪽의 게이트 — object면 이름 창 값(미리 채움 · 최근 둘 · 수), refused면 사유만(화면은 줄로 보내고 알림 한 줄)."""

    state: Literal["object", "refused"]
    kind: str  # table | figure
    start_line_id: int
    refusal: str | None = None  # refused일 때 find_object_range의 사유(rule.object_not_allowed.<사유>)
    name: str = ""
    recent: list[str] = []
    n_lines: int = 0
    n_captions: int = 0
    host_label: str = ""
    n_uninherited: int = 0


class ObjectGatesOut(BaseModel):
    asis: ObjectGateOut | None
    tobe: ObjectGateOut | None


async def _read_pick(session: AsyncSession, bundle: Bundle, side: str, line_ids: Sequence[int]) -> tuple[Document, Any, ObjectPick | None]:
    """한 쪽의 고른 줄 → (문서, 조작 상태, 게이트). 고른 줄은 그 쪽의 한 문서 줄이어야 한다(아니면 게이트 아님 · 남의 줄은 404)."""
    document = await load_edit_line_document(session, bundle, line_ids[0], side)
    state = await load_state(session, bundle, document, actor="")
    context = build_object_context(state.lines, state.tables, state.paragraphs)
    missing = sorted(set(line_ids) - set(context.position))
    if missing:
        other = await session.scalar(select(DocLine.document_id).where(DocLine.id == missing[0]))
        if other is None:
            raise_rule(404, "line_not_found", line_ids=missing[:10])
        await load_edit_line_document(session, bundle, missing[0], side)  # 같은 쪽 다른 문서면 게이트 아님, 남의 줄이면 404
        return document, state, None
    return document, state, read_object_pick(context, line_ids)


async def _read_gate(session: AsyncSession, bundle: Bundle, side: str, line_ids: Sequence[int]) -> ObjectGateOut | None:
    if not line_ids:
        return None
    document, state, pick = await _read_pick(session, bundle, side, line_ids)
    if pick is None:
        return None
    if isinstance(pick.found, str):
        return ObjectGateOut(state="refused", kind=pick.kind, start_line_id=pick.start_line_id, refusal=pick.found)
    preview = await build_object_preview(session, bundle, document, state, pick.found)
    return ObjectGateOut(state="object", start_line_id=pick.start_line_id, **preview.model_dump())


async def load_object_gates(session: AsyncSession, bundle: Bundle, body: ObjectGateIn) -> ObjectGatesOut:
    """보낼 때 두 쪽의 게이트(설계 §4.3) — 쓰지 않는다. 화면은 고른 줄에 표 줄 · line.object 표시 줄이 있을 때만 묻는다."""
    return ObjectGatesOut(
        asis=await _read_gate(session, bundle, ASIS_SIDE, body.asis_line_ids),
        tobe=await _read_gate(session, bundle, TOBE_SIDE, body.tobe_line_ids),
    )


# --- 쓰기: 오브젝트 + 매핑 (POST /bundles/{id}/object-sends) ---

SendOp = Annotated[SetOp | AddOp, Field(discriminator="op")]


class GateObjectIn(_StrictModel):
    side: Side
    line_ids: Annotated[list[DbId], Field(min_length=1, max_length=MAX_LINES)]  # 그 쪽에서 고른 줄 그대로 — 서버가 게이트를 다시 판정한다
    name: ParagraphName


class ObjectSendIn(_StrictModel):
    revision: Revision
    objects: Annotated[list[GateObjectIn], Field(min_length=1, max_length=2)]
    ops: Annotated[list[SendOp], Field(min_length=1, max_length=MAX_OPS)]  # 지금 보내기와 같은 꼴(고른 줄 그대로) — 서버가 오브젝트 줄을 바꾼다

    @model_validator(mode="after")
    def check_shape(self) -> "ObjectSendIn":
        if len({item.side for item in self.objects}) != len(self.objects):
            raise ValueError("objects take one item per side")
        if any(not item.name for item in self.objects):
            raise ValueError("an object takes a non-empty name")
        return self


class MadeObjectOut(BaseModel):
    side: str
    document_id: int
    paragraph_id: int | None  # 만든 오브젝트 문단 — 되돌리기 응답에서는 null(사라졌다)


class ObjectSendOut(BaseModel):
    """오브젝트 보내기 · 되돌리기의 응답 — 화면은 objects의 쪽(들) 문단과 매핑을 다시 읽는다."""

    revision: int
    objects: list[MadeObjectOut]
    marks_removed: int = 0  # 이 보내기가 푼 "새로 더함" 행 — 화면이 알린다(MappingWriteOut과 같은 뜻)


def _swap_sources(sources: Sequence[SourceIn], lines: dict[int, int]) -> list[SourceIn]:
    """오브젝트 범위 줄인 출발을 그 오브젝트 문단 하나로(겹치면 하나)."""
    out: list[SourceIn] = []
    for source in sources:
        swapped = SourceIn(kind=SOURCE_PARAGRAPH, id=lines[source.id]) if source.kind == SOURCE_LINE and source.id in lines else source
        if swapped not in out:
            out.append(swapped)
    return out


def _swap_targets(targets: Sequence[TargetIn], lines: dict[int, int]) -> list[TargetIn]:
    out: list[TargetIn] = []
    for target in targets:
        is_object_line = target.kind == TARGET_LINE and target.id in lines
        swapped = TargetIn(kind=TARGET_PARAGRAPH, id=lines[target.id]) if is_object_line else target  # type: ignore[index]
        if swapped not in out:
            out.append(swapped)
    return out


async def _list_line_rows_to_clear(
    session: AsyncSession, bundle_id: int, ops: Sequence[SetOp | AddOp], object_lines: dict[int, int]
) -> list[ClearOp]:
    """set(· Deleted)이 As-is 오브젝트로 간 보내기면 그 범위 줄 자신의 행도 지운다 — 남기면 물려받기(줄 > 문단)가 줄 행을 먼저 읽어 그 줄만
    옛 대상에 남는다(v2.3.50까지는 줄 단위 set이 그 줄을 바꿨다). add는 1:다로 더하기만 하니 줄 행을 그대로 둔다."""
    if not any(isinstance(op, SetOp) and any(s.kind == SOURCE_LINE and s.id in object_lines for s in op.sources) for op in ops):
        return []
    line_ids = await session.scalars(
        select(Mapping.source_id).where(
            Mapping.bundle_id == bundle_id, Mapping.source_kind == SOURCE_LINE, Mapping.source_id.in_(list(object_lines))
        ).distinct()
    )
    sources = [SourceIn(kind=SOURCE_LINE, id=line_id) for line_id in sorted(line_ids)]
    return [ClearOp(op="clear", sources=sources)] if sources else []


async def _make_object(session: AsyncSession, bundle: Bundle, actor: str, item: GateObjectIn) -> tuple[MadeObjectOut, ObjectRange, int]:
    """그 쪽 게이트를 다시 판정하고 문단 조작 길로 오브젝트를 만든다 — (만든 것, 범위, 조작 기록 id). 게이트가 아니면 422."""
    document, _state, pick = await _read_pick(session, bundle, item.side, item.line_ids)
    if pick is None or isinstance(pick.found, str):
        raise_rule(422, "object_not_allowed", reason=pick.found if pick is not None else "not_object_pick", line_ids=item.line_ids[:10])
    request = EditRequest(
        op=OP_MAKE_OBJECT, document_id=document.id, line_ids=[pick.start_line_id], base_revision=bundle.revision,
        payload=EditPayload(name=item.name),
    )
    result = await apply_edit(session, bundle.id, actor, request)
    if result.edit_id is None:
        raise RuntimeError(f"make_object wrote no edit (document {document.id})")  # 매핑을 지우지 않는 조작이라 늘 쓴다
    paragraph_id = await session.scalar(select(DocLine.paragraph_id).where(DocLine.id == pick.start_line_id))
    return MadeObjectOut(side=item.side, document_id=document.id, paragraph_id=paragraph_id), pick.found, result.edit_id


async def apply_object_send(session: AsyncSession, bundle: Bundle, body: ObjectSendIn, *, actor: str) -> ObjectSendOut:
    """게이트 보내기(설계 §4.4) — 묶음 잠금 → revision 대조 → 쪽마다 오브젝트 만들기 → 보내기의 오브젝트 줄을 오브젝트 문단으로 바꿔 저장 →
    objects.send 한 줄. 어느 단계든 거절이면 라우터가 트랜잭션을 물려 아무것도 바뀌지 않는다(G-undo "취소면 아무것도 안 바뀜")."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    made: list[MadeObjectOut] = []
    edits: list[dict[str, int]] = []
    swaps: dict[str, dict[int, int]] = {ASIS_SIDE: {}, TOBE_SIDE: {}}
    for item in body.objects:
        out, found, edit_id = await _make_object(session, bundle, actor, item)
        made.append(out)
        edits.append({"document_id": out.document_id, "edit_id": edit_id})
        swaps[item.side].update(dict.fromkeys(found.line_ids, int(out.paragraph_id)))  # type: ignore[arg-type]
    clears = await _list_line_rows_to_clear(session, bundle.id, body.ops, swaps[ASIS_SIDE])
    ops = [
        *(
            op.model_copy(update={"sources": _swap_sources(op.sources, swaps[ASIS_SIDE]), "targets": _swap_targets(op.targets, swaps[TOBE_SIDE])})
            for op in body.ops
        ),
        *clears,  # 같은 저장 — 되돌리기 한 번이 줄 행까지 되살린다
    ]
    last_event = await session.scalar(select(BundleEvent.id).where(BundleEvent.bundle_id == bundle.id).order_by(BundleEvent.id.desc()).limit(1))
    saved = await apply_mapping_ops(session, bundle, bundle.revision, ops, actor=actor)
    save_event_id = await session.scalar(
        select(BundleEvent.id)
        .where(BundleEvent.bundle_id == bundle.id, BundleEvent.kind == EVENT_SAVE, BundleEvent.id > (last_event or 0))
        .order_by(BundleEvent.id.desc()).limit(1)
    )
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_OBJECT_SEND,
        payload={"edits": edits, "save_event_id": save_event_id, "undone": False, "schema": OBJECT_SEND_SCHEMA},
    )
    await session.flush()
    return ObjectSendOut(revision=bundle.revision, objects=made, marks_removed=saved.marks_removed)


# --- 되돌리기 (POST /bundles/{id}/object-sends/undo) ---


class ObjectUndoIn(_StrictModel):
    revision: Revision


async def _find_last_object_send(session: AsyncSession, bundle_id: int, actor: str) -> BundleEvent | None:
    events = await session.scalars(
        select(BundleEvent)
        .where(BundleEvent.bundle_id == bundle_id, BundleEvent.actor == actor, BundleEvent.kind == EVENT_OBJECT_SEND)
        .order_by(BundleEvent.id.desc()).limit(MAX_UNDO_SCAN)
        .execution_options(populate_existing=True)
    )
    return next((event for event in events if not event.payload.get("undone")), None)


async def undo_object_send(session: AsyncSession, bundle: Bundle, body: ObjectUndoIn, *, actor: str) -> ObjectSendOut:
    """부른 사람의 마지막 게이트 보내기를 거꾸로(설계 §4.5) — 매핑 저장을 되돌리고 오브젝트 만들기를 뒤에서부터 되돌린다. 그 저장이 내 마지막
    저장이 아니거나 그 조작이 그 문서의 마지막 조작이 아니면 409 undo_conflict(later_edits, 남의 조작이 뒤에 있으면 other_editor) — 먼저 다 보고 하나라도 어긋나면 아무것도 하지 않는다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    event = await _find_last_object_send(session, bundle.id, actor)
    if event is None:
        raise_rule(409, "nothing_to_undo")
    payload: dict[str, Any] = event.payload
    save_event_id = payload["save_event_id"]
    if save_event_id is not None:
        last_save = await find_last_save(session, bundle.id, actor)
        if last_save is None or last_save.id != save_event_id:
            raise_rule(409, "undo_conflict", reason="later_edits", event_id=event.id)
    for item in payload["edits"]:
        last_edit = (await session.execute(
            select(StructureEdit.id, StructureEdit.actor)
            .where(StructureEdit.document_id == item["document_id"]).order_by(StructureEdit.id.desc()).limit(1)
        )).first()
        if last_edit is not None and last_edit.id != item["edit_id"] and last_edit.actor != actor:
            raise_rule(409, "undo_conflict", reason="other_editor", event_id=event.id)  # 남이 그 문서를 뒤에 고쳤다(undo_edit과 같은 사유)
        if last_edit is None or last_edit.id != item["edit_id"]:
            raise_rule(409, "undo_conflict", reason="later_edits", event_id=event.id)
    if save_event_id is not None:
        await undo_mappings(session, bundle, revision=bundle.revision, actor=actor, inside_object_send=True)
    for item in reversed(payload["edits"]):
        await undo_edit(session, bundle.id, actor, UndoRequest(document_id=item["document_id"], base_revision=bundle.revision))
    event.payload = {**payload, "undone": True}
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_OBJECT_UNDO, payload={"event_id": event.id})
    await session.flush()
    sides = dict(
        (await session.execute(select(Document.id, Document.side).where(Document.id.in_([item["document_id"] for item in payload["edits"]])))).all()
    )
    return ObjectSendOut(
        revision=bundle.revision,
        objects=[MadeObjectOut(side=sides[item["document_id"]], document_id=item["document_id"], paragraph_id=None) for item in payload["edits"]],
    )
