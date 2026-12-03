"""As-is 읽기 API — 묶음의 As-is 문서 전부의 번호 묶음과 줄(N3-R6). 원문 글이라 묶음 구성원만 연다(아니면 404)."""

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.asis import load_bundle_asis
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.membership import BundleContext, require_bundle_role

router = APIRouter(prefix="/api/bundles", tags=["asis"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)


@router.get("/{bundle_id}/asis")
async def get_bundle_asis(
    with_hidden: bool = Query(False, description="다른 언어 줄과 잡음 줄도 싣는다"),
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> JSONResponse:
    # 7,000줄 · 1,300묶음 응답을 모델 검증 없이 바로 낸다(N3-AC5 500ms) — 꼴은 api-contract.md §As-is
    return JSONResponse(await load_bundle_asis(session, ctx.bundle, with_hidden=with_hidden))
