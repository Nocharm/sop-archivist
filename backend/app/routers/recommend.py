"""섹션 추천 API — 묶음 100개씩 To-be 섹션 후보 셋(N8-R6). 매핑에는 쓰지 않는다(쓰기는 매핑 저장 길) — AI 보조 순위(N12)가
켜져 있으면 맞는 제안이 없는 묶음의 AI 작업 행만 쌓아 커밋한다.

구성원(owner · editor)만 — 아니면 있는 묶음도 404다(원문에서 나온 순위라 `bundle.admin`에게 열지 않고, 묻는 것이 AI 작업을 쌓으니 읽기만 하는
`bundle.view`에게도 열지 않는다 — 사용자 결정 2026-12-14).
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
    found = await recommend_sections(session, ctx.bundle, body, login_id=ctx.login_id)
    await session.commit()  # 작업 행은 _schedule_ai가 잠금 안에서 이미 커밋했다(N12-R6) — 여기는 빈 커밋
    return found
