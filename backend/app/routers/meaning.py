"""뜻으로 찾기 API — 이 묶음에서 쓸 수 있는지(GET)와 찾기(POST). 찾는 글이 SOP 원문일 수 있어 주소가 아니라 본문으로 받는다(접근 로그).
찾기는 읽기라 `bundle.view`도 쓴다."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.meaning import MeaningSearchIn, MeaningSearchOut, MeaningStatusOut, load_meaning_status, search_by_meaning
from app.sop.membership import BundleContext, require_bundle_role

router = APIRouter(prefix="/api/bundles", tags=["meaning"])

# 구성원과 `bundle.view`(구성원이 아니어도 읽기만, 사용자 결정 2026-12-14) — 읽기만 하는 경로다
_require_reader = require_bundle_role(OWNER_ROLE, EDITOR_ROLE, view=True)


@router.get("/{bundle_id}/meaning", response_model=MeaningStatusOut)
async def get_meaning_status(
    ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> MeaningStatusOut:
    return await load_meaning_status(session, ctx.bundle.id, ctx.login_id)


@router.post("/{bundle_id}/meaning-search", response_model=MeaningSearchOut)
async def post_meaning_search(
    body: MeaningSearchIn, ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> MeaningSearchOut:
    return await search_by_meaning(session, ctx.bundle.id, body.text, ctx.login_id)
