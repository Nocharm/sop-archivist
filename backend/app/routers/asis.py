"""As-is API — 묶음의 As-is 문서 전부의 번호 묶음과 줄(N3-R6), As-is 손질과 그 되돌리기(N16). 문단 Excel은 routers/paragraphs.py(두 쪽 같다).
원문 글이라 묶음 구성원만 연다(아니면 404)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.asis import load_bundle_asis
from app.sop.asis_edit import AsisEditIn, AsisUndoIn, apply_edit, undo_edit
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.membership import BundleContext, require_bundle_role

router = APIRouter(prefix="/api/bundles", tags=["asis"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
WithHidden = Annotated[bool, Query(description="다른 언어 줄과 잡음 줄도 싣는다")]


@router.get("/{bundle_id}/asis")
async def get_bundle_asis(
    with_hidden: WithHidden = False,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> JSONResponse:
    # 7,000줄 · 1,300묶음 응답을 모델 검증 없이 바로 낸다(N3-AC5 500ms) — 꼴은 api-contract.md §As-is
    return JSONResponse(await load_bundle_asis(session, ctx.bundle, with_hidden=with_hidden))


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
