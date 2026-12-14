"""문단 API — 묶음 한 쪽(As-is · To-be)의 문단과 줄 전부, 줄의 문장마다 나누기 자리, 문단 조작 · 줄 손질(§6), 문단 Excel 내려받기와 앱 안
문단 시트(한 문단 모델 §7). 두 쪽 같은 꼴이다. 원문 글이라 묶음 구성원(owner · editor)만 연다 — 읽기(GET)는 `bundle.view`도, 아니면 있는 묶음 · 줄도 404다."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.membership import BundleContext, require_bundle_role
from app.sop.object_send import (
    ObjectGateIn, ObjectGatesOut, ObjectSendIn, ObjectSendOut, ObjectUndoIn, apply_object_send, load_object_gates, undo_object_send,
)
from app.sop.paragraph_edit import (
    EditRequest, EditResult, ObjectPreviewOut, UndoRequest, apply_edit, fill_menu_verdicts, load_object_preview, undo_edit,
)
from app.sop.paragraph_excel import create_paragraph_file, load_paragraph_preview
from app.sop.paragraph_store import ParagraphsOut, load_bundle_paragraphs, load_sentence_cuts
from app.sop.sheet_model import PreviewSheetOut

router = APIRouter(prefix="/api/bundles", tags=["paragraphs"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
# 읽기(GET)는 구성원과 `bundle.view`(구성원이 아니어도 읽기만, 사용자 결정 2026-12-14) — 쓰기는 구성원만
_require_reader = require_bundle_role(OWNER_ROLE, EDITOR_ROLE, view=True)
Side = Annotated[Literal["asis", "tobe"], Query()]
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
DocumentIdQuery = Annotated[int, Query(ge=1, le=2_147_483_647)]
LineIdQuery = Annotated[int, Query(ge=1, le=2_147_483_647)]


@router.get("/{bundle_id}/paragraphs", response_model=ParagraphsOut)
async def get_bundle_paragraphs(
    side: Side, ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> ParagraphsOut:
    out = await load_bundle_paragraphs(session, ctx.bundle, side)
    fill_menu_verdicts(out)
    return out


@router.get("/{bundle_id}/paragraphs/object-preview", response_model=ObjectPreviewOut)
async def get_object_preview(
    line_id: LineIdQuery, ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> ObjectPreviewOut:
    """표 · 그림 오브젝트 이름 창을 열 때 — 이름 미리 채움 · 범위 줄 수 · 물려받지 않게 되는 줄 수. 못 만들면 422 object_not_allowed."""
    return await load_object_preview(session, ctx.bundle, line_id)


@router.post("/{bundle_id}/paragraph-edits", response_model=EditResult)
async def post_paragraph_edit(
    body: EditRequest, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> EditResult:
    """문단 조작 넷 · 줄 손질 하나(두 쪽 같다). 매핑이 지워지는데 confirm이 없으면 쓰지 않고(applied false) 지울 수만 돌려준다."""
    result = await apply_edit(session, ctx.bundle.id, ctx.login_id, body)
    if result.applied:
        await session.commit()
    else:
        await session.rollback()
    return result


@router.post("/{bundle_id}/paragraph-edits/undo", response_model=EditResult)
async def post_paragraph_undo(
    body: UndoRequest, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> EditResult:
    """그 문서의 부른 사람의 마지막 조작 하나를 되돌린다 — 줄 · 문단 · 매핑을 제 id로."""
    result = await undo_edit(session, ctx.bundle.id, ctx.login_id, body)
    await session.commit()
    return result


@router.post("/{bundle_id}/object-gate", response_model=ObjectGatesOut)
async def post_object_gate(
    body: ObjectGateIn, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> ObjectGatesOut:
    """보낼 때 고른 줄이 표 · 그림 게이트인가(두 쪽) — 쓰지 않는다. 게이트면 이름 창 값, 올릴 수 없는 표면 사유."""
    return await load_object_gates(session, ctx.bundle, body)


@router.post("/{bundle_id}/object-sends", response_model=ObjectSendOut)
async def post_object_send(
    body: ObjectSendIn, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> ObjectSendOut:
    """게이트 보내기 — 오브젝트 만들기(쪽마다) + 매핑 저장을 한 트랜잭션 · 되돌리기 한 번으로."""
    out = await apply_object_send(session, ctx.bundle, body, actor=ctx.login_id)
    await session.commit()
    return out


@router.post("/{bundle_id}/object-sends/undo", response_model=ObjectSendOut)
async def post_object_send_undo(
    body: ObjectUndoIn, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> ObjectSendOut:
    """부른 사람의 마지막 게이트 보내기를 거꾸로 — 매핑과 오브젝트를 함께."""
    out = await undo_object_send(session, ctx.bundle, body, actor=ctx.login_id)
    await session.commit()
    return out


class SentenceCutsOut(BaseModel):
    cuts: list[int]  # 줄 글 안에서 둘째 문장부터의 시작 자리(오름차순) — 문장이 하나뿐이거나 나눌 수 없는 줄이면 빈 목록


@router.get("/{bundle_id}/lines/{line_id}/sentence-cuts", response_model=SentenceCutsOut)
async def get_sentence_cuts(
    line_id: Annotated[int, Path(ge=1, le=2_147_483_647)],
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> SentenceCutsOut:
    """문장마다 나누기의 자리 — 나누기 창을 열 때만 읽는다(두 쪽 같다)."""
    return SentenceCutsOut(cuts=await load_sentence_cuts(session, ctx.bundle, line_id))


@router.get("/{bundle_id}/paragraph-excel")
async def get_paragraph_excel(
    side: Side,
    document_id: DocumentIdQuery | None = None,
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> Response:
    """문단 Excel — 문서 하나(document_id) 또는 그 쪽의 읽은 문서 전부(문서마다 시트 하나). 두 쪽 같다."""
    file_name, data = await create_paragraph_file(session, ctx.bundle, side=side, document_id=document_id, actor=ctx.login_id)
    await session.commit()
    # 파일 이름은 묶음 코드 · Paragraphs · 시각뿐이라 ASCII다(build_export_file_name)
    return Response(content=data, media_type=XLSX_TYPE, headers={"Content-Disposition": f'attachment; filename="{file_name}"'})


@router.get("/{bundle_id}/paragraph-sheet", response_model=PreviewSheetOut)
async def get_paragraph_sheet(
    side: Side,
    document_id: DocumentIdQuery,
    around_paragraph_id: Annotated[int | None, Query(ge=1, le=2_147_483_647)] = None,
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> PreviewSheetOut:
    """배정 바닥 시트 문단 탭 — 문서 하나의 문단 시트(Export 미리보기 꼴, 칸 Paragraph · Section No. · Text · Lang, 숨은 줄 없음). 읽기만."""
    return await load_paragraph_preview(session, ctx.bundle, side, document_id, around_paragraph_id=around_paragraph_id)
