"""문서 서비스 — 문서 줄 응답 짓기 · 목록 · 정보 고치기 · 지우기 · 다시 읽기 · 지우기 영향 · 그림 · 원본 파일 읽기, 문서 경로의 접근 판정.
커밋은 라우터가 한다.

쓰기(고치기 · 지우기)는 묶음 쓰기의 꼴을 따른다: 묶음 잠금 → revision 대조(409 revision_conflict) → 바꾸기 → revision + 1 →
`bundle_events` 한 줄(원문 글 없이 ID와 칸 이름만). 업로드는 `ingest.ingest_upload`.
"""

import asyncio
import zipfile
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from io import BytesIO
from typing import Annotated
from urllib.parse import quote

from fastapi import Depends, Path
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_session
from app.routers.admin import KstDatetime
from app.sop.axis import AxisOut, build_axis_out, load_axis_names, validate_document_axis
from app.sop.carry_rules import CarriedRow, Carry, DocumentLoss, match_structure, split_rows
from app.sop.constants import TOBE_SIDE
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.extract.docx_reader import WARNING_TRACKED_CHANGES_ACCEPTED
from app.sop.ingest import find_output_language_warning, parse_extract_result
from app.sop.mappings import (
    EVENT_DOCUMENT_DELETE,
    EVENT_DOCUMENT_REREAD,
    EVENT_DOCUMENT_SIDE_ANSWER,
    MAPPING_EVENT_SCHEMA,
    STRUCTURE_EVENTS,
    close_broken_undo,
    count_document_mappings,
    count_document_rechecks,
    delete_document_mappings,
    delete_mapping_rows,
    list_document_rows,
    refresh_reread_examples,
)
from app.sop.membership import ensure_active_account, ensure_known_roles, lock_bundle, resolve_bundle_role
from app.sop.models import Bundle, BundleEvent, DocImage, Document, DocumentFile, DocumentPrevious
from app.sop.paragraph_store import (
    count_structure, count_structure_edits, load_extract_result, load_stored_lines, rewrite_structure,
)
from app.sop.paragraphs import ParsedDocument
from app.sop.template_rules import is_old_format, should_ask_side
from app.sop.templates import refresh_template_refs, rescore_document

# 경로의 문서 ID 범위 — 정수 범위를 넘는 값이 DB까지 가서 500이 되지 않게(Postgres INTEGER 상한)
DocumentIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]
# 브라우저가 그대로 그리는 래스터 그림만 그 형식으로 낸다 — SVG 등은 스크립트를 담을 수 있어, EMF · WMF는 화면이 바꿔 그리므로
# 내려받기 형식(application/octet-stream)으로 낸다
AXIS_FIELDS = ("axis_plants", "axis_instruments")
SAFE_IMAGE_TYPES = frozenset({"image/png", "image/jpeg", "image/gif", "image/bmp", "image/tiff", "image/webp"})
IMAGE_FALLBACK_TYPE = "application/octet-stream"
READY_STATUS = "ready"
MIN_REREAD_EXTRACTOR = 11  # 추출기 11부터 블록 · 표 · 그림 · 신호가 같다(extract/types.py) — 그 전 추출은 파서 신호가 없어 다시 올려야 한다


class WarningOut(BaseModel):
    """문서 경고 칩 하나 — kind: tracked_changes_accepted(detail: insertions · deletions · moves · format_changes · total)
    | no_output_language_lines(detail: output_lang · shown_lang)."""

    kind: str
    detail: dict[str, object]


class TemplateScoreOut(BaseModel):
    """To-be 문서의 템플릿 점수(N05) — 참고일 뿐 막지 않는다. score는 구조 항목 통과 수 / 항목 수 × 100(other는 null),
    checks는 항목마다 통과, style_share는 템플릿 스타일 문단 비율(0~1), odd_icons는 템플릿 밖 아이콘 종류 수 — 둘은 활성 템플릿이 없으면 null."""

    score: int | None
    checks: dict[str, bool]
    style_share: float | None
    odd_icons: int | None
    old_format: bool  # 옛 꼴 점수(template_rules.is_old_format) — 화면의 Old format? 칩. 화면은 이 판정을 다시 하지 않는다


class PreviousFileOut(BaseModel):
    """고친 파일로 바꾸기 앞의 파일(document_previous) — 있으면 되돌릴 수 있다."""

    file_name: str
    replaced_at: KstDatetime
    replaced_by: str


class DocumentOut(BaseModel):
    """문서 줄(N2-R7). template은 읽은 To-be 문서의 템플릿 점수(N05, As-is · 읽지 못한 문서는 null), ask_side는 "To-be가 맞나요?"를
    물을 문서(N5-R6). axis는 읽은 문서의 공장 · 기기(N07, 읽지 못한 문서는 null). counts는 읽은 문서의 {lines, paragraphs}(두 쪽
    같다 — 한 문단 모델)."""

    id: int
    side: str
    kind: str
    doc_no: str
    version: str
    title: str
    file_name: str
    status: str
    reject_code: str | None
    warnings: list[WarningOut]
    lang_layout: str | None
    uploaded_by: str
    uploaded_at: KstDatetime
    kind_source: str = "guess"  # guess(업로드 때 짐작) · human(사람이 고침)
    template: TemplateScoreOut | None = None
    ask_side: bool = False
    axis: AxisOut | None = None
    counts: dict[str, object] | None = None
    previous: PreviousFileOut | None = None
    recheck: int = 0  # 이 문서의 파일을 바꾸며 돌아와 아직 다시 정하지 않은 As-is 문단 수


class ImpactOut(BaseModel):
    """문서를 지우거나 쪽을 바꾸면 함께 지워지는 것의 수 — 화면이 0이 아니면 하기 전에 묻는다. 다시 읽기는 RereadImpactOut."""

    mappings: int  # 그 문서를 가리키는 매핑(As-is면 그 문서 · 문단 · 줄에서 나간 행, To-be면 그 문서의 문단으로 간 행)
    edits: int  # 그 문서의 구조 조작 기록


class RereadImpactOut(BaseModel):
    """다시 읽기의 확인 창이 보이는 수 — 똑같이 나온 문단 · 줄의 매핑은 남는다(carry_rules)."""

    mappings_kept: int
    mappings_removed: int
    edits: int  # 풀리는 손질 — 조작 기록과, 기록이 먼저 지워지고 남은 손질(count_lost_edits)


class RereadResult(BaseModel):
    """다시 읽기가 남기고 지운 것의 수 — 문서 줄 · 새 revision은 라우터가 붙인다."""

    mappings_kept: int
    mappings_removed: int
    edits_removed: int


@dataclass(frozen=True)
class DocumentContext:
    document: Document
    bundle: Bundle
    login_id: str
    role: str | None  # None = 구성원이 아닌 `bundle.admin` · `bundle.view`가 연 것


def require_document_role(*roles: str, admin: bool = False, view: bool = False) -> Callable[..., Awaitable[DocumentContext]]:
    """경로 변수 document_id의 문서가 든 묶음에서 역할을 본다 — 순서는 계정 활성(403) → 문서 · 구성원(404 document_not_found)
    → 역할(403). 구성원이 아니면 있는 문서도 없는 문서와 같은 404다. admin · view는 require_bundle_role과 같다."""
    ensure_known_roles(roles)

    async def check_document_role(
        document_id: DocumentIdPath,
        login_id: str = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ) -> DocumentContext:
        await ensure_active_account(session, login_id)
        document = await session.get(Document, document_id)
        if document is None:
            raise_rule(404, "document_not_found")
        ctx = await resolve_bundle_role(
            session, document.bundle_id, login_id, roles, admin=admin, view=view, not_found_code="document_not_found"
        )
        return DocumentContext(document=document, bundle=ctx.bundle, login_id=login_id, role=ctx.role)

    return check_document_role


async def load_document_counts(session: AsyncSession, documents: Sequence[Document]) -> dict[int, dict[str, object]]:
    """문서 → counts 칸 — 읽은 문서는 {lines, paragraphs}(두 쪽 같다). 읽지 못한 문서는 빠진다(null)."""
    ready = [document.id for document in documents if document.status == READY_STATUS]
    return dict(await count_structure(session, ready))


def _build_template_out(document: Document) -> TemplateScoreOut | None:
    """점수는 To-be 문서에만 보인다(As-is도 계산은 해 둔다)."""
    stored = document.template_score
    if document.side != TOBE_SIDE or not isinstance(stored, dict):
        return None
    return TemplateScoreOut(
        score=stored.get("score"), checks=dict(stored.get("checks") or {}), style_share=stored.get("style_share"),
        odd_icons=stored.get("odd_icons"), old_format=is_old_format(stored.get("score")),
    )


def _read_score(document: Document) -> int | None:
    stored = document.template_score
    return stored.get("score") if isinstance(stored, dict) else None


def build_document_out(
    document: Document, counts: dict[str, object] | None = None, axis_names: dict[int, str] | None = None,
    previous: PreviousFileOut | None = None, recheck: int = 0,
) -> DocumentOut:
    return DocumentOut(
        id=document.id, side=document.side, kind=document.kind, doc_no=document.doc_no, version=document.version,
        title=document.title, file_name=document.file_name, status=document.status, reject_code=document.reject_code,
        warnings=[WarningOut(kind=item["kind"], detail=item.get("detail", {})) for item in document.warnings],
        lang_layout=document.lang_layout, uploaded_by=document.uploaded_by, uploaded_at=document.uploaded_at,
        counts=counts, axis=build_axis_out(document, axis_names or {}), kind_source=document.kind_source,
        template=_build_template_out(document),
        ask_side=should_ask_side(
            side=document.side, status=document.status, score=_read_score(document), side_asked=document.side_asked
        ),
        previous=previous, recheck=recheck,
    )


async def _load_previous(session: AsyncSession, document_ids: Sequence[int]) -> dict[int, PreviousFileOut]:
    return {
        row.document_id: PreviousFileOut(file_name=row.file_name, replaced_at=row.replaced_at, replaced_by=row.replaced_by)
        for row in await session.execute(
            select(DocumentPrevious.document_id, DocumentPrevious.file_name, DocumentPrevious.replaced_at, DocumentPrevious.replaced_by)
            .where(DocumentPrevious.document_id.in_(list(document_ids)))
        )
    }


async def load_document_out(session: AsyncSession, document: Document) -> DocumentOut:
    """문서 하나의 줄 — 쓰기 응답이 목록과 같은 counts · axis를 싣는다."""
    counts = (await load_document_counts(session, [document])).get(document.id)
    previous = (await _load_previous(session, [document.id])).get(document.id)
    recheck = (await count_document_rechecks(session, document.bundle_id)).get(document.id, 0)
    return build_document_out(document, counts, await load_axis_names(session), previous, recheck)


async def list_documents(session: AsyncSession, bundle_id: int) -> list[DocumentOut]:
    """묶음의 문서 — As-is 먼저, 그 안에서는 올린 차례. 활성 템플릿이 바뀌었으면 참고 값을 먼저 다시 매긴다(N5-R8, 커밋은 라우터)."""
    rows = list(await session.scalars(
        select(Document).where(Document.bundle_id == bundle_id).order_by(Document.side, Document.id)
    ))
    await refresh_template_refs(session, rows)
    counts = await load_document_counts(session, rows)
    names = await load_axis_names(session)
    previous = await _load_previous(session, [document.id for document in rows])
    rechecks = await count_document_rechecks(session, bundle_id)
    return [
        build_document_out(document, counts.get(document.id), names, previous.get(document.id), rechecks.get(document.id, 0))
        for document in rows
    ]


async def update_document(
    session: AsyncSession, ctx: DocumentContext, *, revision: int, changes: dict[str, object], actor: str
) -> None:
    """번호 · 판 · 제목 · 종류 · 공장 · 기기를 고친다. 기록에는 바뀐 칸의 이름만 남긴다(글은 담지 않는다).

    종류를 고치면 출처가 `human`이 되고 템플릿 점수를 그 종류로 다시 매긴다(N5-R5).

    공장 · 기기(`axis_plants` · `axis_instruments`)를 저장하면 출처가 `human`이 되고 날값은 비운다 — 자동 읽기가 다시 덮지 않는다(N7-R5).
    """
    bundle, document = ctx.bundle, ctx.document
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    axis_changes = {field: list(dict.fromkeys(value)) for field, value in changes.items() if field in AXIS_FIELDS}
    changes = {**changes, **axis_changes}
    if axis_changes:
        await validate_document_axis(
            session, document, plants=axis_changes.get("axis_plants"), instruments=axis_changes.get("axis_instruments")
        )
    changed = [field for field, value in changes.items() if getattr(document, field) != value]
    for field in changed:
        setattr(document, field, changes[field])
    if axis_changes:
        if document.axis_source != "human":
            changed.append("axis_source")  # 저장만으로 출처가 바뀐다("제목에서 찾음" 확인 표시가 사라진다)
        document.axis_source, document.axis_raw = "human", None
    if "kind" in changed:  # 사람이 고친 종류는 다시 짐작하지 않고, 점수는 그 종류의 항목으로 다시 매긴다(N5-R5)
        document.kind_source = "human"
        await rescore_document(session, document)
    bundle.revision += 1
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind="document.update",
        payload={"document_id": document.id, "fields": changed},
    )


async def count_document_impact(session: AsyncSession, document: Document) -> ImpactOut:
    """지우기 · 쪽 바꾸기로 함께 지워지는 매핑 수와 구조 조작 기록 수."""
    return ImpactOut(
        mappings=await count_document_mappings(session, document), edits=await count_structure_edits(session, document.id)
    )


async def delete_document(session: AsyncSession, ctx: DocumentContext, *, revision: int, actor: str) -> None:
    """문서와 그 추출 · 블록 · 표 · 그림 행 · 원본 · 줄 · 문단 · 표 읽기 · 조작 기록을 지운다(DB의 ON DELETE CASCADE). 그 문서를
    가리키는 매핑도 함께 지운다 — To-be 문단으로 간 매핑은 FK가 따라 지우지만 As-is 쪽 대상은 FK가 아니라 여기서 먼저 지운다.
    기록에는 지운 매핑 수를 남긴다(되돌리기는 하지 않는다). To-be 문서면 함께 지운 매핑의 As-is 대상(종류 · id)과 문서 이름도 싣는다 —
    읽을 때 그 뒤로 다시 보내지 않은 묶음에 Target removed 까닭을 계산한다(D25, mapping_rules.find_target_removal)."""
    bundle, document = ctx.bundle, ctx.document
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    impact = await count_document_impact(session, document)
    payload: dict[str, object] = {
        "document_id": document.id, "side": document.side, "mappings": impact.mappings, "schema": MAPPING_EVENT_SCHEMA,
    }
    removed = await delete_document_mappings(session, document, closed_by=EVENT_DOCUMENT_DELETE)
    if document.side == TOBE_SIDE and removed:
        payload["removed_sources"] = [list(key) for key in sorted(removed)]
        payload["document_name"] = document.doc_no or document.title or document.file_name
    await session.delete(document)
    bundle.revision += 1
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_DOCUMENT_DELETE, payload=payload)


def is_old_extractor(version: str) -> bool:
    try:
        return int(version) < MIN_REREAD_EXTRACTOR
    except ValueError:
        return True


def build_edits_left(counts: Mapping[int, int]) -> dict[str, object]:
    """조작 기록은 지우고 손질은 남기는 쓰기(파일 바꾸기 · 되돌리기 · 초기화 · 쪽 바꾸기)가 제 기록에 더하는 칸 — 문서 id → 남긴 손질 수. 없으면
    싣지 않는다. 다시 읽을 때 처음 읽은 것과 견줘 세면 그 사이 바뀐 읽기 규칙까지 손질로 세므로, 지우는 때에 세어 둔다."""
    left = {str(document_id): count for document_id, count in counts.items() if count}
    return {"edits_left": left} if left else {}


async def count_lost_edits(session: AsyncSession, document: Document) -> int:
    """다시 읽으면 풀릴 손질 수 — 지금 조작 기록 + 기록을 마지막으로 지운 쓰기가 남긴 손질(build_edits_left). 다시 읽은 뒤에는 남긴 것이 없다."""
    left = 0
    for payload in await session.scalars(
        select(BundleEvent.payload)
        .where(BundleEvent.bundle_id == document.bundle_id, BundleEvent.kind.in_((*STRUCTURE_EVENTS, EVENT_DOCUMENT_SIDE_ANSWER)))
        .order_by(BundleEvent.id.desc())
    ):
        if payload.get("answer") == "keep":  # 옛 꼴 물음에 그대로 둔다고 답한 것 — 아무것도 지우지 않았다
            continue
        if payload.get("document_id") == document.id or document.id in payload.get("documents", ()):
            left = payload.get("edits_left", {}).get(str(document.id), 0)
            break
    return await count_structure_edits(session, document.id) + left


@dataclass(frozen=True)
class RereadPlan:
    """다시 읽기의 결과를 쓰기 전에 셈한 것 — 확인 창의 수(count_reread_impact)와 쓰기(reread_document)가 같은 셈을 쓴다."""

    parsed: ParsedDocument
    carry: Carry
    kept: list[CarriedRow]
    lost: list[CarriedRow]
    old_paragraph_ids: set[int]
    loss: DocumentLoss
    edits: int


async def plan_reread(session: AsyncSession, bundle: Bundle, document: Document) -> RereadPlan:
    """저장된 추출을 지금 규칙으로 다시 파싱해 똑같이 나온 줄 · 문단과 남는 매핑을 가린다(carry_rules). 쓰지 않는다. 읽은 문서가 아니면 409
    document_not_ready, 옛 추출이면 409 reread_old_extraction."""
    if document.status != READY_STATUS:
        raise_rule(409, "document_not_ready")
    result, version = await load_extract_result(session, document.id)
    if is_old_extractor(version):
        raise_rule(409, "reread_old_extraction")
    stored = await load_stored_lines(session, document.id)
    rows = await list_document_rows(session, document)

    def compute() -> tuple[ParsedDocument, Carry]:
        parsed = parse_extract_result(result, document.lang_layout or "", bundle.output_lang)
        return parsed, match_structure(stored, parsed)

    parsed, carry = await asyncio.to_thread(compute)
    kept, lost = split_rows(rows, document.side, carry)
    old_paragraph_ids = {line.paragraph_id for line in stored}
    loss = DocumentLoss(
        keys=frozenset((row.source_kind, row.source_id) for row in lost),
        paragraph_ids=frozenset(old_paragraph_ids - carry.mappable_paragraphs),
        line_ids=frozenset({line.id for line in stored} - carry.mappable_lines),
    )
    return RereadPlan(
        parsed=parsed, carry=carry, kept=kept, lost=lost, old_paragraph_ids=old_paragraph_ids, loss=loss,
        edits=await count_lost_edits(session, document),
    )


async def count_reread_impact(session: AsyncSession, bundle: Bundle, document: Document) -> RereadImpactOut:
    """다시 읽으면 남는 매핑 · 지워지는 매핑 · 풀리는 손질 수 — 실제로 한 번 파싱해 센다(긴 문서는 몇 초 걸린다)."""
    plan = await plan_reread(session, bundle, document)
    return RereadImpactOut(mappings_kept=len(plan.kept), mappings_removed=len(plan.lost), edits=plan.edits)


async def reread_document(session: AsyncSession, ctx: DocumentContext, *, revision: int, actor: str) -> RereadResult:
    """저장된 추출로 다시 파싱한다(두 쪽 같다, 설계 §7) — 업로드와 같은 파서로 줄 · 문단 · 표 읽기를 새로 짓고 조작 기록을 지운다. 똑같이
    나온 줄 · 문단은 옛 id와 매핑을 지키고, 달라진 것의 매핑만 지운다(사용자 결정 2026-12-23, 화면은 count_reread_impact의 수로 먼저 묻는다).

    묶음 쓰기 꼴(K1): 잠금 → revision 대조 → 짓기 → revision + 1 → `document.reread` 한 줄. To-be 문서면 지운 매핑의
    As-is 대상을 문서 지우기와 같은 꼴(removed_sources)로 실어 Target removed(D25)가 보인다. 출력 언어 경고는 새 줄로 다시 본다."""
    bundle, document = ctx.bundle, ctx.document
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    plan = await plan_reread(session, bundle, document)
    await delete_mapping_rows(session, [row.id for row in plan.lost])
    await rewrite_structure(session, document.id, plan.parsed, plan.carry)
    await close_broken_undo(session, document, plan.loss, closed_by=EVENT_DOCUMENT_REREAD)
    await refresh_reread_examples(session, document, [*plan.kept, *plan.lost], plan.old_paragraph_ids)
    kept = [item for item in document.warnings if item.get("kind") == WARNING_TRACKED_CHANGES_ACCEPTED]
    language = find_output_language_warning(document.lang_layout, bundle.output_lang, plan.parsed)
    document.warnings = [*kept, *([language] if language is not None else [])]
    bundle.revision += 1
    payload: dict[str, object] = {
        "document_id": document.id, "side": document.side, "mappings": len(plan.lost), "mappings_kept": len(plan.kept), "edits": plan.edits,
        "schema": MAPPING_EVENT_SCHEMA,
    }
    if document.side == TOBE_SIDE and plan.lost:
        payload["removed_sources"] = [list(key) for key in sorted(plan.loss.keys)]
        payload["document_name"] = document.doc_no or document.title or document.file_name
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_DOCUMENT_REREAD, payload=payload)
    return RereadResult(mappings_kept=len(plan.kept), mappings_removed=len(plan.lost), edits_removed=plan.edits)


@dataclass(frozen=True)
class ImageFile:
    content: bytes
    media_type: str


async def find_image_md5(session: AsyncSession, document: Document, md5: str) -> DocImage:
    """문서 안 그 MD5의 그림 행 — 없으면 404 image_not_found."""
    image = await session.scalar(
        select(DocImage).where(DocImage.document_id == document.id, DocImage.md5 == md5).order_by(DocImage.id).limit(1)
    )
    if image is None:
        raise_rule(404, "image_not_found")
    return image


async def load_image_file(session: AsyncSession, document: Document, image: DocImage) -> ImageFile:
    """원본 docx에서 그 그림 파일의 바이트를 그대로 읽는다 — 그림 행은 ready 문서에만 있고 ready는 원본을 남긴다."""
    stored = await session.get(DocumentFile, document.id)
    if stored is None:
        raise_rule(404, "image_not_found")
    content = await asyncio.to_thread(_read_zip_entry, stored.content, image.image_part)
    if content is None:
        raise_rule(404, "image_not_found")
    media_type = image.content_type if image.content_type in SAFE_IMAGE_TYPES else IMAGE_FALLBACK_TYPE
    return ImageFile(content=content, media_type=media_type)


async def load_original_file(session: AsyncSession, document: Document) -> bytes:
    """올린 원본 파일의 바이트 그대로(원본 보기) — 받지 않았거나 읽지 못한 문서는 바이트를 남기지 않아 404 file_not_found."""
    stored = await session.get(DocumentFile, document.id)
    if stored is None:
        raise_rule(404, "file_not_found")
    return stored.content


def build_content_disposition(file_name: str) -> str:
    """RFC 6266 · 5987 — ASCII 이름(못 쓰는 글자 · 따옴표 · 줄바꿈은 _)과 UTF-8 이름(filename*)을 함께 싣는다."""
    fallback = "".join(char if " " <= char <= "~" and char not in '"\\' else "_" for char in file_name)
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(file_name, safe='')}"


def _read_zip_entry(content: bytes, name: str) -> bytes | None:
    """저장된 DOCX에서 항목 하나 — 업로드 때 안전 검사를 통과한 파일이지만 선언 크기까지만 푼다."""
    with zipfile.ZipFile(BytesIO(content)) as archive:
        try:
            info = archive.getinfo(name)
        except KeyError:
            return None
        with archive.open(info) as entry:
            return entry.read(info.file_size)
