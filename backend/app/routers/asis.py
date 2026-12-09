"""As-is API — 묶음의 As-is 문서 전부의 번호 묶음과 줄(N3-R6), As-is 손질과 그 되돌리기(N16), 문단 Excel 받기 · 되받기(N16-R9).
원문 글이라 묶음 구성원만 연다(아니면 404)."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Path, Query, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.asis import load_bundle_asis
from app.sop.asis_edit import AsisEditIn, AsisUndoIn, apply_edit, load_sentence_cuts, undo_edit
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.membership import BundleContext, require_bundle_role
from app.sop.paragraph_excel import MAX_EXCEL_BYTES, create_paragraph_file, import_paragraph_file, load_paragraph_preview
from app.sop.sheet_model import PreviewSheetOut

router = APIRouter(prefix="/api/bundles", tags=["asis"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
WithHidden = Annotated[bool, Query(description="다른 언어 줄과 잡음 줄도 싣는다")]
DocumentIdQuery = Annotated[int, Query(ge=1, le=2_147_483_647)]


@router.get("/{bundle_id}/asis")
async def get_bundle_asis(
    with_hidden: WithHidden = False,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> JSONResponse:
    # 7,000줄 · 1,300묶음 응답을 모델 검증 없이 바로 낸다(N3-AC5 500ms) — 꼴은 api-contract.md §As-is
    return JSONResponse(await load_bundle_asis(session, ctx.bundle, with_hidden=with_hidden))


class SentenceCutsOut(BaseModel):
    cuts: list[int]  # 줄 글 안에서 둘째 문장부터의 시작 자리(오름차순) — 문장이 하나뿐이거나 나눌 수 없는 줄이면 빈 목록


@router.get("/{bundle_id}/asis/lines/{line_id}/sentence-cuts", response_model=SentenceCutsOut)
async def get_sentence_cuts(
    line_id: Annotated[int, Path(ge=1, le=2_147_483_647)],
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> SentenceCutsOut:
    """문장마다 나누기(C5)의 자리 — 나누기 창을 열 때만 읽는다. 보낼 때는 손질 split의 `cuts`."""
    return SentenceCutsOut(cuts=await load_sentence_cuts(session, ctx.bundle, line_id))


@router.post("/{bundle_id}/asis/edits")
async def post_asis_edit(
    body: AsisEditIn,
    with_hidden: WithHidden = False,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> JSONResponse:
    """As-is 손질 하나 — 바뀐 문서의 묶음 전체(/asis 꼴)와 옮겨진 매핑. 확인이 필요해 쓰지 않았으면 `applied: false`."""
    out = await apply_edit(session, ctx.bundle, body, actor=ctx.login_id, with_hidden=with_hidden)
    if out["applied"]:
        await session.commit()
    else:
        await session.rollback()  # 무엇이 옮겨지는지 보려고 써 본 것을 물린다
    return JSONResponse(out)


@router.post("/{bundle_id}/asis/undo")
async def post_asis_undo(
    body: AsisUndoIn,
    with_hidden: WithHidden = False,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> JSONResponse:
    out = await undo_edit(session, ctx.bundle, body, actor=ctx.login_id, with_hidden=with_hidden)
    await session.commit()
    return JSONResponse(out)


@router.get("/{bundle_id}/asis/paragraph-excel")
async def get_paragraph_excel(
    document_id: DocumentIdQuery | None = None,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> Response:
    """문단 Excel — 문서 하나(document_id) 또는 묶음의 As-is 전부(문서마다 시트 하나)."""
    file_name, data = await create_paragraph_file(session, ctx.bundle, document_id=document_id, actor=ctx.login_id)
    await session.commit()
    # 파일 이름은 묶음 코드 · Paragraphs · 시각뿐이라 ASCII다(build_export_file_name)
    return Response(content=data, media_type=XLSX_TYPE, headers={"Content-Disposition": f'attachment; filename="{file_name}"'})


@router.get("/{bundle_id}/asis/paragraph-sheet", response_model=PreviewSheetOut)
async def get_paragraph_sheet(
    document_id: DocumentIdQuery,
    around_group_id: Annotated[int | None, Query(ge=1, le=2_147_483_647)] = None,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> PreviewSheetOut:
    """배정 바닥 시트 As-is 문단 탭 — 문서 하나의 문단 시트(Export 미리보기 꼴, 칸 Group · Section No. · Text · Lang, 잡음 줄 없음). 읽기만."""
    return await load_paragraph_preview(session, ctx.bundle, document_id, around_group_id=around_group_id)


@router.post("/{bundle_id}/asis/paragraph-excel/preview")
async def post_paragraph_excel_preview(
    file: UploadFile = File(),
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> JSONResponse:
    """되받기 미리 보기 — Group · Noise 칸을 읽어 무엇이 바뀔지만 센다(쓰지 않는다)."""
    data = await file.read(MAX_EXCEL_BYTES + 1)
    out = await import_paragraph_file(session, ctx.bundle, data, revision=None, apply=False, actor=ctx.login_id)
    await session.rollback()
    return JSONResponse(out)


@router.post("/{bundle_id}/asis/paragraph-excel/apply")
async def post_paragraph_excel_apply(
    file: UploadFile = File(),
    revision: int = Form(ge=1),
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> JSONResponse:
    """되받기 — 바뀐 줄의 묶음 열쇠(key_pin)와 잡음 표시를 쓴다. 문서마다 손질 기록 한 줄(되돌리기 한 번)."""
    data = await file.read(MAX_EXCEL_BYTES + 1)
    out = await import_paragraph_file(session, ctx.bundle, data, revision=revision, apply=True, actor=ctx.login_id)
    await session.commit()
    return JSONResponse(out)
