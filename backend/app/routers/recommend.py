"""섹션 추천 API — 묶음 100개씩 To-be 섹션 후보 셋(N8-R6). 읽기만 한다(쓰기는 매핑 저장 길).

구성원(owner · editor)만 — 아니면 있는 묶음도 404다(원문에서 나온 순위라 `bundle.admin`에게 열지 않는다, 매핑 읽기와 같다).
"""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.membership import BundleContext, require_bundle_role
from app.sop.recommend import RecommendationsOut, RecommendIn, recommend_sections

router = APIRouter(prefix="/api", tags=["recommend"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)


@router.post("/bundles/{bundle_id}/recommendations", response_model=RecommendationsOut)
async def post_recommendations(
    body: RecommendIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> RecommendationsOut:
    return await recommend_sections(session, ctx.bundle, body)
