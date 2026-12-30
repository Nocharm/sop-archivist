"""옛 꼴 물음의 답(N5-R6) — "To-be가 맞나요?"에 Keep(그대로, 다시 묻지 않음) 또는 Move(As-is로 옮김).

옮기기는 묶음 쓰기의 꼴을 따른다(K1): 묶음 잠금 → revision 대조 → 그 문서를 가리키는 매핑을 지우고 → 쪽(side)만 바꾼다 → revision + 1 →
`bundle_events` 한 줄. 두 쪽이 같은 파서 · 같은 표를 쓰므로 다시 파싱하지 않는다 — 줄 · 문단은 그대로이고 조작 기록은 지운다(설계 2026-12-10
한 문단 모델 §7). To-be 때의 조작을 As-is에서 되돌리면 그 기록의 매핑(To-be 대상)이 As-is 문단을 가리키게 되살아나서다. 화면은 지울
매핑 · 기록 수를 impact로 먼저 묻는다. 커밋은 라우터가 한다.
"""

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.axis import apply_auto_axis
from app.sop.constants import ASIS_SIDE, TOBE_SIDE
from app.sop.documents import DocumentContext, build_edits_left, count_lost_edits
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.ingest import read_kind_from_file_name
from app.sop.mappings import EVENT_DOCUMENT_SIDE_ANSWER, MAPPING_EVENT_SCHEMA, count_document_mappings, delete_document_mappings
from app.sop.membership import lock_bundle
from app.sop.models import Document, DocumentPrevious, MappingRecheck
from app.sop.paragraph_store import clear_structure_edits
from app.sop.templates import rescore_document


async def _move_to_asis(session: AsyncSession, ctx: DocumentContext) -> dict[str, object]:
    """To-be 문서를 As-is로 — 그 문서를 가리키는 매핑을 지우고 쪽만 바꾼다. 기록에 더할 칸을 돌려준다: 지운 매핑 수와, 지운 매핑의 As-is
    대상 · 문서 이름(문서 지우기와 같은 꼴 — 보낸 곳이 사라진 묶음에 Target removed가 보인다, D25)."""
    bundle, document = ctx.bundle, ctx.document
    taken = await session.scalar(
        select(Document.id).where(
            Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, Document.sha256 == document.sha256
        )
    )
    if taken is not None:  # 같은 파일이 이미 As-is에 있다 — 같은 쪽에 같은 파일은 한 번만
        raise_rule(409, "duplicate_document", document_id=taken)
    edits_left = await count_lost_edits(session, document)  # 줄 · 문단은 그대로라 지우는 기록만큼 손질이 남는다
    payload: dict[str, object] = {
        "mappings": await count_document_mappings(session, document), "edits": await clear_structure_edits(session, document.id),
        "schema": MAPPING_EVENT_SCHEMA, **build_edits_left({document.id: edits_left}),
    }
    removed = await delete_document_mappings(session, document, closed_by=EVENT_DOCUMENT_SIDE_ANSWER)
    if removed:
        payload["removed_sources"] = [list(key) for key in sorted(removed)]
        payload["document_name"] = document.doc_no or document.title or document.file_name
    # 이전 한 벌에는 To-be로 받은 매핑이 들어 있다 — 쪽을 바꾼 뒤 되돌리면 그 매핑이 되살아나 두 쪽이 뒤섞인다
    await session.execute(delete(DocumentPrevious).where(DocumentPrevious.document_id == document.id))
    await session.execute(delete(MappingRecheck).where(MappingRecheck.document_id == document.id))
    document.side = ASIS_SIDE
    await apply_auto_axis(session, document)  # As-is는 제목에서 짐작한다(사람이 고른 값은 덮지 않는다)
    if document.kind_source == "guess":  # 짐작한 종류는 As-is 업로드처럼 파일 이름에서 다시 읽고, 점수도 그 종류로 매겨 둔다
        document.kind = read_kind_from_file_name(document.file_name)
        await rescore_document(session, document)
    return payload


async def answer_side_question(
    session: AsyncSession, ctx: DocumentContext, *, revision: int, answer: str, actor: str
) -> None:
    """Keep이면 다시 묻지 않게 표시만, Move면 As-is로 옮긴다. 읽은 To-be 문서에만 — 아니면 409 document_not_tobe.

    이미 답한 문서에 Keep을 다시 보내면 바뀐 것이 없어 revision · 기록을 남기지 않는다.
    """
    bundle, document = ctx.bundle, ctx.document
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    if document.side != TOBE_SIDE or document.status != "ready":
        raise_rule(409, "document_not_tobe")
    if answer == "keep" and document.side_asked:
        return
    payload: dict[str, object] = {"document_id": document.id, "answer": answer}
    if answer == "move":
        payload.update(await _move_to_asis(session, ctx))
    document.side_asked = True
    bundle.revision += 1
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_DOCUMENT_SIDE_ANSWER, payload=payload)
