"""문서 API — 업로드(파일 하나에 요청 하나) · 목록 · 정보 고치기 · 다시 읽기 · 지우기 영향 · 지우기 · 그림 · 원본 파일 내려받기.

묶음 아래의 문서는 그 묶음의 구성원(쓰기는 owner · editor)만 연다 — 아니면 있는 문서도 404다.
"""

from typing import Annotated, Any, Literal, Self

from fastapi import APIRouter, Depends, File, Form, Header, Path, Query, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.document_replace import (
    ReplacePreviewOut,
    ReplaceResult,
    RevertImpactOut,
    RevertResult,
    SameNumberOut,
    count_revert_impact,
    find_same_numbers,
    preview_replacement,
    replace_document,
    revert_document,
)
from app.sop.documents import (
    DocumentContext,
    DocumentOut,
    ImpactOut,
    RereadImpactOut,
    RereadResult,
    build_content_disposition,
    count_document_impact,
    count_reread_impact,
    delete_document,
    find_image_md5,
    list_documents,
    load_document_out,
    load_image_file,
    load_original_file,
    reread_document,
    require_document_role,
    update_document,
)
from app.sop.drawings import DrawingOut, list_drawings, render_drawing
from app.sop.ingest import get_max_file_bytes, ingest_upload
from app.sop.membership import BundleContext, require_bundle_role
from app.sop.models import Bundle, Document
from app.sop.paragraph_store import count_structure_edits
from app.sop.schemas import NO_NUL
from app.sop.side_question import answer_side_question

router = APIRouter(prefix="/api", tags=["documents"])

_require_bundle_reader = require_bundle_role(OWNER_ROLE, EDITOR_ROLE, admin=True, view=True)
_require_bundle_writer = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
_require_writer = require_document_role(OWNER_ROLE, EDITOR_ROLE)
# 그림 · 원본 파일은 구성원과 `bundle.view`만(N2-R6) — 원문이라 묶음을 고치지 않는 관리자(`bundle.admin`)에게는 열지 않는다
_require_content_reader = require_document_role(OWNER_ROLE, EDITOR_ROLE, view=True)

Revision = Annotated[int, Field(ge=1)]
DocNo = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100), NO_NUL]
Version = Annotated[str, StringConstraints(strip_whitespace=True, max_length=50), NO_NUL]
Title = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500), NO_NUL]
AxisIds = Annotated[list[Annotated[int, Field(ge=1, le=2_147_483_647)]], Field(max_length=50)]
Md5Path = Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]
DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"  # 받는 파일은 docx뿐이다(D8)


class DocumentWriteOut(BaseModel):
    """문서 쓰기의 응답 — 바뀐 문서와 묶음의 새 revision(화면이 다음 쓰기에 싣는다)."""

    document: DocumentOut
    bundle_revision: int


class DocumentListOut(BaseModel):
    documents: list[DocumentOut]
    bundle_revision: int
    # 업로드 상한(바이트, Settings SOP_MAX_FILE_MB) — 화면이 넘는 파일을 읽거나 보내지 않고 그 줄에서 거절한다
    max_file_bytes: int


class BundleRevisionOut(BaseModel):
    bundle_revision: int


class DocumentUpdateIn(BaseModel):
    # 모르는 칸은 422 — 쪽(side)은 바꾸지 못한다(지우고 다시 올린다)
    model_config = ConfigDict(extra="forbid")

    revision: Revision
    doc_no: DocNo | None = None
    version: Version | None = None
    title: Title | None = None
    kind: Literal["SOP", "WI", "other"] | None = None
    # 공장 · 기기(N07) — 값 목록의 id. 빈 목록은 "공통"(거르지 않음). 저장하면 출처가 human이 된다
    axis_plants: AxisIds | None = None
    axis_instruments: AxisIds | None = None

    @model_validator(mode="after")
    def check_something_to_change(self) -> Self:
        if all(
            value is None
            for value in (self.doc_no, self.version, self.title, self.kind, self.axis_plants, self.axis_instruments)
        ):
            raise ValueError("doc_no, version, title, kind, axis_plants or axis_instruments is required")
        return self


@router.get("/bundles/{bundle_id}/documents", response_model=DocumentListOut)
async def get_documents(
    ctx: BundleContext = Depends(_require_bundle_reader), session: AsyncSession = Depends(get_session)
) -> DocumentListOut:
    documents = await list_documents(session, ctx.bundle.id)
    await session.commit()  # 활성 템플릿이 바뀌어 다시 매긴 참고 값(N5-R8)을 남긴다 — 바뀐 것이 없으면 빈 커밋
    return DocumentListOut(documents=documents, bundle_revision=ctx.bundle.revision, max_file_bytes=get_max_file_bytes())


@router.post("/bundles/{bundle_id}/documents", response_model=DocumentWriteOut, status_code=201)
async def upload_document(
    file: UploadFile = File(),
    side: Literal["asis", "tobe"] = Form(),
    ctx: BundleContext = Depends(_require_bundle_writer),
    session: AsyncSession = Depends(get_session),
) -> DocumentWriteOut:
    # 상한보다 1바이트 더 읽어 넘었는지만 안다 — 큰 파일을 통째로 메모리에 올리지 않는다
    data = await file.read(get_max_file_bytes() + 1)
    uploaded = await ingest_upload(
        session, bundle=ctx.bundle, side=side, file_name=file.filename or "", data=data, actor=ctx.login_id
    )
    return DocumentWriteOut(
        document=await load_document_out(session, uploaded.document), bundle_revision=uploaded.bundle_revision
    )


@router.patch("/documents/{document_id}", response_model=DocumentWriteOut)
async def patch_document(
    body: DocumentUpdateIn,
    ctx: DocumentContext = Depends(_require_writer),
    session: AsyncSession = Depends(get_session),
) -> DocumentWriteOut:
    changes = body.model_dump(exclude={"revision"}, exclude_none=True)
    await update_document(session, ctx, revision=body.revision, changes=changes, actor=ctx.login_id)
    await session.commit()
    return DocumentWriteOut(document=await load_document_out(session, ctx.document), bundle_revision=ctx.bundle.revision)


class SideAnswerIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision
    answer: Literal["keep", "move"]  # keep = To-be로 둔다(창을 닫아도 keep), move = As-is로 옮긴다


@router.post("/documents/{document_id}/side-answer", response_model=DocumentWriteOut)
async def post_side_answer(
    body: SideAnswerIn,
    ctx: DocumentContext = Depends(_require_writer),
    session: AsyncSession = Depends(get_session),
) -> DocumentWriteOut:
    """옛 꼴 물음의 답(N5-R6) — 바뀐 문서(옮겼으면 As-is 줄의 counts)와 새 revision."""
    await answer_side_question(session, ctx, revision=body.revision, answer=body.answer, actor=ctx.login_id)
    await session.commit()
    return DocumentWriteOut(document=await load_document_out(session, ctx.document), bundle_revision=ctx.bundle.revision)


class ReplaceOut(ReplaceResult):
    bundle_revision: int
    document: DocumentOut


@router.post("/documents/{document_id}/replace-preview", response_model=ReplacePreviewOut)
async def post_replace_preview(
    file: UploadFile = File(),
    ctx: DocumentContext = Depends(_require_writer),
    session: AsyncSession = Depends(get_session),
) -> ReplacePreviewOut:
    """고친 파일로 바꾸면 무엇이 남고 돌아오는지 — 새 파일을 읽어 셈만 하고 저장하지 않는다."""
    data = await file.read(get_max_file_bytes() + 1)
    return await preview_replacement(session, ctx, file_name=file.filename or "", data=data)


@router.post("/documents/{document_id}/replace", response_model=ReplaceOut)
async def post_replace(
    file: UploadFile = File(),
    revision: Revision = Form(),
    ctx: DocumentContext = Depends(_require_writer),
    session: AsyncSession = Depends(get_session),
) -> ReplaceOut:
    """같은 문서에 고친 파일을 넣는다 — 글이 같은 문단의 매핑 · 글 · 손질은 그대로, 바뀐 문단은 다시 확인할 것으로 돌아온다."""
    data = await file.read(get_max_file_bytes() + 1)
    document_id = ctx.document.id
    result = await replace_document(session, ctx, revision=revision, file_name=file.filename or "", data=data, actor=ctx.login_id)
    await session.commit()
    return ReplaceOut(**result.model_dump(), **await _read_written(session, document_id))


class RevertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision


class RevertOut(RevertResult):
    bundle_revision: int
    document: DocumentOut


@router.get("/documents/{document_id}/revert-impact", response_model=RevertImpactOut)
async def get_revert_impact(
    ctx: DocumentContext = Depends(_require_writer), session: AsyncSession = Depends(get_session)
) -> RevertImpactOut:
    return await count_revert_impact(session, ctx.document, await count_structure_edits(session, ctx.document.id))


@router.post("/documents/{document_id}/revert", response_model=RevertOut)
async def post_revert(
    body: RevertIn,
    ctx: DocumentContext = Depends(_require_writer),
    session: AsyncSession = Depends(get_session),
) -> RevertOut:
    """바꾸기 바로 앞의 파일 · 구조 · 매핑으로 — 바꾼 뒤에 이 문서로 한 일은 없어진다."""
    document_id = ctx.document.id
    result = await revert_document(session, ctx, revision=body.revision, actor=ctx.login_id)
    await session.commit()
    return RevertOut(**result.model_dump(), **await _read_written(session, document_id))


async def _read_written(session: AsyncSession, document_id: int) -> dict[str, Any]:
    """쓴 뒤의 문서 줄과 묶음 revision."""
    document = await session.get_one(Document, document_id)
    bundle = await session.get_one(Bundle, document.bundle_id)
    return {"document": await load_document_out(session, document), "bundle_revision": bundle.revision}


class SameNumberIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    side: Literal["asis", "tobe"]
    file_names: Annotated[list[Annotated[str, StringConstraints(max_length=1000), NO_NUL]], Field(min_length=1, max_length=200)]


@router.post("/bundles/{bundle_id}/documents/same-number", response_model=list[SameNumberOut])
async def post_same_number(
    body: SameNumberIn,
    ctx: BundleContext = Depends(_require_bundle_writer),
    session: AsyncSession = Depends(get_session),
) -> list[SameNumberOut]:
    """올리려는 파일 이름마다 이미 있는 같은 번호의 문서 — 읽기만 한다(파일 이름이 주소에 남지 않게 POST다)."""
    return await find_same_numbers(session, ctx.bundle.id, body.side, body.file_names)


class RereadIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision


class RereadOut(RereadResult):
    bundle_revision: int
    document: DocumentOut  # 다시 읽은 문서 줄 — 화면이 그 줄을 갈아 끼운다


@router.post("/documents/{document_id}/reread", response_model=RereadOut)
async def post_reread(
    body: RereadIn,
    ctx: DocumentContext = Depends(_require_writer),
    session: AsyncSession = Depends(get_session),
) -> RereadOut:
    """저장된 추출로 다시 파싱한다(두 쪽 같다) — 줄 · 문단을 새로 짓고 똑같이 나온 것의 매핑은 남긴다. 남고 지워질
    수는 reread-impact가 먼저 낸다."""
    result = await reread_document(session, ctx, revision=body.revision, actor=ctx.login_id)
    await session.commit()
    document = await load_document_out(session, ctx.document)
    return RereadOut(**result.model_dump(), bundle_revision=ctx.bundle.revision, document=document)


@router.get("/documents/{document_id}/impact", response_model=ImpactOut)
async def get_document_impact(
    ctx: DocumentContext = Depends(_require_writer), session: AsyncSession = Depends(get_session)
) -> ImpactOut:
    return await count_document_impact(session, ctx.document)


@router.get("/documents/{document_id}/reread-impact", response_model=RereadImpactOut)
async def get_reread_impact(
    ctx: DocumentContext = Depends(_require_writer), session: AsyncSession = Depends(get_session)
) -> RereadImpactOut:
    """다시 읽으면 남는 매핑과 지워지는 것의 수 — 쓰지 않고 한 번 파싱해 센다."""
    return await count_reread_impact(session, ctx.bundle, ctx.document)


@router.delete("/documents/{document_id}", response_model=BundleRevisionOut)
async def remove_document(
    revision: Revision = Query(),
    ctx: DocumentContext = Depends(_require_writer),
    session: AsyncSession = Depends(get_session),
) -> BundleRevisionOut:
    await delete_document(session, ctx, revision=revision, actor=ctx.login_id)
    await session.commit()
    return BundleRevisionOut(bundle_revision=ctx.bundle.revision)


@router.get("/documents/{document_id}/images/{md5}")
async def get_document_image(
    md5: Md5Path,
    ctx: DocumentContext = Depends(_require_content_reader),
    session: AsyncSession = Depends(get_session),
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    image = await find_image_md5(session, ctx.document, md5)
    # 같은 MD5는 같은 바이트다 — 화면이 그림을 다시 그릴 때마다 받지 않게
    headers = {"ETag": f'"{md5}"', "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"}
    if _matches_etag(if_none_match, headers["ETag"]):
        return Response(status_code=304, headers=headers)
    loaded = await load_image_file(session, ctx.document, image)
    return Response(content=loaded.content, media_type=loaded.media_type, headers=headers)


@router.get("/documents/{document_id}/file")
async def get_document_file(
    ctx: DocumentContext = Depends(_require_content_reader), session: AsyncSession = Depends(get_session)
) -> Response:
    """올린 원본 파일 그대로(원본 보기가 화면에서 종이 모양으로 그린다) — 원문이라 캐시에 남기지 않는다."""
    content = await load_original_file(session, ctx.document)
    headers = {
        "Content-Disposition": build_content_disposition(ctx.document.file_name),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    }
    return Response(content=content, media_type=DOCX_MEDIA_TYPE, headers=headers)


@router.get("/documents/{document_id}/drawings")
async def list_document_drawings(
    ctx: DocumentContext = Depends(_require_content_reader), session: AsyncSession = Depends(get_session)
) -> list[DrawingOut]:
    """Preview가 도형 흐름도 자리를 찾는 목록 — 그림 블록 seq(key) · 문단 자리 · 그 문단 안 차례 · 크기."""
    return await list_drawings(session, ctx.document)


@router.get("/documents/{document_id}/drawings/{key}.png")
async def get_document_drawing(
    key: Annotated[int, Path(ge=0)],
    ctx: DocumentContext = Depends(_require_content_reader),
    session: AsyncSession = Depends(get_session),
) -> Response:
    """도형 흐름도를 간이 PNG로 그려 보낸다 — 저장 · 캐시 없이 그릴 때마다, 원문이라 브라우저에도 남기지 않는다."""
    content = await render_drawing(session, ctx.document, key)
    headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
    return Response(content=content, media_type="image/png", headers=headers)


def _matches_etag(if_none_match: str | None, etag: str) -> bool:
    """If-None-Match가 etag와 맞는지 — `*` · 쉼표 목록 · 약한 접두(W/)를 받는다."""
    if if_none_match is None:
        return False
    candidates = [part.strip().removeprefix("W/") for part in if_none_match.split(",")]
    return "*" in candidates or etag in candidates
