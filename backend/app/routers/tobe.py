"""To-be 섹션 나무 API — 묶음의 To-be 나무, 섹션의 줄, 문서의 마디마다 원본 자리 읽기와 구조 고침 · 그 되돌리기(2026-12-06 명세).
구성원(owner · editor)만 연다 — 아니면 있는 묶음 · 마디 · 문서도 404다.

나무는 To-be 문서가 Ready가 될 때 만들어지고(업로드) 문서를 지우면 함께 지워진다. 그 뒤로는 구조 고침(tobe_edit)만 고친다.
"""

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.documents import DocumentContext, require_document_role
from app.sop.membership import BundleContext, require_bundle_role
from app.sop.tobe import (
    TobeLinesOut,
    TobeNodeContext,
    TobeOut,
    TobePlacesOut,
    TobeSearchLinesOut,
    list_bundle_tobe,
    list_bundle_tobe_lines,
    load_node_lines,
    load_tobe_places,
    require_tobe_node_role,
)
from app.sop.tobe_edit import TobeEditIn, TobeUndoIn, apply_edit, undo_edit

router = APIRouter(prefix="/api", tags=["tobe"])

# 원문 글이라 묶음을 고치지 않는 관리자(bundle.admin)에게는 열지 않는다 — 그림 내려받기와 같다
_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
_require_node_member = require_tobe_node_role(OWNER_ROLE, EDITOR_ROLE)
_require_document_member = require_document_role(OWNER_ROLE, EDITOR_ROLE)


@router.get("/bundles/{bundle_id}/tobe", response_model=TobeOut)
async def get_bundle_tobe(
    ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> TobeOut:
    return await list_bundle_tobe(session, ctx.bundle)


@router.get("/bundles/{bundle_id}/tobe/lines", response_model=TobeSearchLinesOut)
async def get_bundle_tobe_lines(
    ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> TobeSearchLinesOut:
    """To-be 찾기가 줄 글까지 보게 묶음의 마디마다 글을 한 번에 — 화면은 찾기를 시작할 때 받고 구조가 바뀌면 다시 받는다."""
    return await list_bundle_tobe_lines(session, ctx.bundle)


@router.post("/bundles/{bundle_id}/tobe/edits")
async def post_tobe_edit(
    body: TobeEditIn, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> JSONResponse:
    """구조 고침 하나 — 고친 문서의 나무(/tobe 꼴)와 옮겨진 매핑. 매핑이 옮겨지는데 확인이 없으면 `applied: false`(쓰지 않음)."""
    out = await apply_edit(session, ctx.bundle, body, actor=ctx.login_id)
    if out["applied"]:
        await session.commit()
    else:
        await session.rollback()  # 무엇이 옮겨지는지 보려고 써 본 것을 물린다
    return JSONResponse(out)


@router.post("/bundles/{bundle_id}/tobe/undo")
async def post_tobe_undo(
    body: TobeUndoIn, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> JSONResponse:
    """그 문서의 마지막 구조 고침(내 것)을 되돌린다 — 새 섹션에 보낸 매핑이 원래 섹션으로 옮겨지면 확인을 받는다."""
    out = await undo_edit(session, ctx.bundle, body, actor=ctx.login_id)
    if out["applied"]:
        await session.commit()
    else:
        await session.rollback()
    return JSONResponse(out)


@router.get("/tobe-nodes/{node_id}/lines", response_model=TobeLinesOut)
async def get_tobe_node_lines(
    all_langs: bool = Query(default=False),
    ctx: TobeNodeContext = Depends(_require_node_member),
    session: AsyncSession = Depends(get_session),
) -> TobeLinesOut:
    return await load_node_lines(session, ctx.node, ctx.bundle, all_langs=all_langs)


@router.get("/documents/{document_id}/tobe-places", response_model=TobePlacesOut)
async def get_tobe_places(
    ctx: DocumentContext = Depends(_require_document_member), session: AsyncSession = Depends(get_session)
) -> TobePlacesOut:
    """원본 보기의 To-be 판이 그 문서를 그리기 전에 한 번 받는다 — 마디마다 칠할 블록 자리(읽을 때 셈, 저장하지 않음)."""
    return await load_tobe_places(session, ctx.document, ctx.bundle)
