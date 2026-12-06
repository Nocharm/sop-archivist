"""옛 꼴 물음의 답(N5-R6) — "To-be가 맞나요?"에 Keep(그대로, 다시 묻지 않음) 또는 Move(As-is로 옮김).

옮기기는 묶음 쓰기의 꼴을 따른다(K1): 묶음 잠금 → revision 대조 → 그 문서를 가리키는 매핑 · To-be 마디를 지우고 → 저장해 둔 추출(블록 ·
표 · 그림 행)에서 As-is 줄 · 번호 묶음을 업로드와 같은 함수(`asis_lines.build_asis_lines` · `asis.write_asis_build`)로 만든다 →
revision + 1 → `bundle_events` 한 줄. 원본을 다시 읽지 않는다. 커밋은 라우터가 한다.
"""

import asyncio

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.asis import load_asis_sources, write_asis_build
from app.sop.asis_lines import build_asis_lines
from app.sop.axis import apply_auto_axis
from app.sop.constants import ASIS_SIDE, TOBE_SIDE
from app.sop.documents import DocumentContext
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.extract.docx_reader import WARNING_TRACKED_CHANGES_ACCEPTED
from app.sop.ingest import find_output_language_warning, read_kind_from_file_name
from app.sop.mappings import count_document_mappings, delete_document_mappings
from app.sop.membership import lock_bundle
from app.sop.models import Document, TobeEdit, TobeNode
from app.sop.templates import rescore_document


async def _move_to_asis(session: AsyncSession, ctx: DocumentContext) -> int:
    """To-be 문서를 As-is로 — 매핑 · 마디를 지우고 As-is 줄 · 묶음을 만든다. 지운 매핑 수를 돌려준다."""
    bundle, document = ctx.bundle, ctx.document
    taken = await session.scalar(
        select(Document.id).where(
            Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, Document.sha256 == document.sha256
        )
    )
    if taken is not None:  # 같은 파일이 이미 As-is에 있다 — 같은 쪽에 같은 파일은 한 번만
        raise_rule(409, "duplicate_document", document_id=taken)
    mappings = await count_document_mappings(session, document)
    await delete_document_mappings(session, document)
    await session.execute(delete(TobeNode).where(TobeNode.document_id == document.id))  # 줄은 마디를 따라 지워진다
    # 구조 고침 기록은 지운 마디를 가리킨다 — 남기면 문서의 마지막 고침 id · 되돌리기가 없는 마디를 찾는다
    await session.execute(delete(TobeEdit).where(TobeEdit.document_id == document.id))
    blocks, tables, md5s = await load_asis_sources(session, document.id)
    build = await asyncio.to_thread(build_asis_lines, blocks, tables, document.lang_layout or "", md5s)
    await write_asis_build(session, document.id, build, bundle.output_lang)
    document.side = ASIS_SIDE
    # To-be 나무 경고는 떼고, 출력 언어 경고는 As-is 줄로 다시 본다(업로드와 같은 판정)
    warnings = [item for item in document.warnings if item.get("kind") == WARNING_TRACKED_CHANGES_ACCEPTED]
    language = find_output_language_warning(document.lang_layout, bundle.output_lang, build)
    document.warnings = [*warnings, *([language] if language is not None else [])]
    await apply_auto_axis(session, document)  # As-is는 제목에서 짐작한다(사람이 고른 값은 덮지 않는다)
    if document.kind_source == "guess":  # 짐작한 종류는 As-is 업로드처럼 파일 이름에서 다시 읽고, 점수도 그 종류로 매겨 둔다
        document.kind = read_kind_from_file_name(document.file_name)
        await rescore_document(session, document)
    return mappings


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
        payload["mappings"] = await _move_to_asis(session, ctx)
    document.side_asked = True
    bundle.revision += 1
    record_event(session, bundle_id=bundle.id, actor=actor, kind="document.side_answer", payload=payload)
