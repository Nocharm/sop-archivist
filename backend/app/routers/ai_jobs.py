"""AI 작업 API — 상단 바 AI 작업 표시가 묻는 최근 요청(GET /api/ai/jobs/recent, N12-R10). 읽기만 한다.

내가 구성원인 묶음의 대기 · 실행 중과 하루 안에 끝난 작업을 요청(request_id)으로 묶어 낸다 — 묶음 번호 · 제목 · 종류 · 상태별 수 ·
실패 코드 수만 싣고, 원문 · 프롬프트 · 제안 내용은 싣지 않는다(G8 · G10). 퇴직 계정은 403(묶음 경로와 같다).
"""

import logging
from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.grant_ai import GRANT_AI_FEATURE
from app.ai_models import load_model_catalog
from app.auth import get_current_user
from app.clock import now
from app.db import get_session
from app.routers.admin import KstDatetime
from app.settings import settings
from app.sop.ai.jobs import RecentRequest, list_recent_requests, retry_request
from app.sop.constants import AI_JOB_STATUSES
from app.sop.membership import ensure_active_account
from app.sop.schemas import AiModelSelector

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/ai", tags=["ai"])


class AiJobCountsOut(BaseModel):
    queued: int = 0
    running: int = 0
    done: int = 0
    failed: int = 0
    stale: int = 0
    cancelled: int = 0


class RecentAiRequestOut(BaseModel):
    request_id: str
    bundle_id: int
    bundle_code: str
    bundle_title: str
    kind: str
    bundles: int  # 든 묶음 수 — 추천 점검 한 번은 여러 묶음이 한 요청이다(bundle_*는 처음 쌓은 묶음)
    total: int  # 작업 수
    paragraphs: int  # 대상 As-is 문단 수
    jobs: AiJobCountsOut
    error_counts: dict[str, int]
    background: bool  # 모든 작업이 미리 돌리기(사람이 고른 묶음이 들지 않음)
    requested_by_me: bool
    created_at: KstDatetime
    started_at: KstDatetime | None
    finished_at: KstDatetime | None  # 돌고 있으면 None
    ahead: int | None  # 먼저 나갈 대기 작업 수 — 대기 중인 작업이 없으면 null
    model: str  # 부른 모델 선택자 — 실제로 답한(실패했으면 처음 부른) 모델, 아직 돌지 않았으면 사람의 선택, 둘 다 없으면(옛 행) 기능의 지금 모델(없으면 빈 값)
    switched_from: str  # 답하지 못해(또는 꺼져 있어) 넘긴 모델 — 넘기지 않았으면 빈 값
    tried_models: list[str]  # 실패한 요청이 차례로 불러 본 모델 — 모두 답하지 않았다(없으면 빈 목록)
    retryable: bool  # POST retry가 받을 요청인가 — 같은 판정(jobs.read_retry_refusal): 내 요청, 그 종류의 AI가 켜짐, 도는 작업 · 다시 쌓인 같은 물음 없이 다시 해 볼 만한 실패가 있다


class RecentAiJobsOut(BaseModel):
    server_time: KstDatetime
    requests: list[RecentAiRequestOut]


def _build_request_out(request: RecentRequest, login_id: str) -> RecentAiRequestOut:
    created: datetime = request.created_at or now()
    return RecentAiRequestOut(
        request_id=request.request_id, bundle_id=request.bundle_id, bundle_code=request.bundle_code,
        bundle_title=request.bundle_title, kind=request.kind, bundles=len(request.bundle_ids), total=sum(request.counts.values()), paragraphs=request.paragraphs,
        jobs=AiJobCountsOut(**{status: request.counts[status] for status in AI_JOB_STATUSES}),
        error_counts=dict(request.errors), background=request.background, requested_by_me=request.requested_by == login_id,
        created_at=created, started_at=request.started_at, finished_at=request.finished_at,
        ahead=request.ahead, model=request.model, switched_from=request.switched_from, tried_models=request.tried_models,
        retryable=request.is_retryable,
    )


@router.get("/jobs/recent", response_model=RecentAiJobsOut)
async def get_recent_ai_jobs(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> RecentAiJobsOut:
    await ensure_active_account(session, login_id)
    requests = await list_recent_requests(session, login_id)
    return RecentAiJobsOut(server_time=now(), requests=[_build_request_out(request, login_id) for request in requests])


# --- 다시 하기(POST /api/ai/jobs/{request_id}/retry, api-contract.md 7.1) ---


class RetryIn(BaseModel):
    model: AiModelSelector | None = None  # 먼저 부를 모델 — 없으면 처음 요청의 차례 그대로(답하지 않으면 어느 쪽이든 다음 모델로 넘어간다)


class RetryOut(BaseModel):
    request_id: str  # 새로 쌓은 요청


@router.post("/jobs/{request_id}/retry", response_model=RetryOut)
async def retry_ai_request(
    request_id: str, body: RetryIn, login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> RetryOut:
    """실패한 내 요청을 다시 쌓는다 — 작업만 쌓고 커밋한다(돌리기는 runner). 거절 사유는 retry_request."""
    await ensure_active_account(session, login_id)
    new_id = await retry_request(session, request_id[:64], login_id=login_id, model=body.model)
    await session.commit()
    return RetryOut(request_id=new_id)


# --- 사람이 고를 모델(GET /api/ai/models, api-contract.md 7.7) ---


class UserAiModelOut(BaseModel):
    selector: str  # 서버가 여럿이면 "서버::모델", 하나면 모델 이름 — 요청의 model에 그대로 싣는다
    endpoint: str
    model: str
    display_name: str | None  # 관리자가 준 보일 이름 — 없으면 화면은 "서버 / 모델". 요청에는 selector만 싣는다
    dot: str  # 마지막 호출 성공 ok · 실패 down · 기록 없음 none


class UserAiModelsOut(BaseModel):
    enabled: bool
    models: list[UserAiModelOut]  # 켜진 모델만 — enabled인데 비어 있으면 모두 꺼진 것(화면은 "지금 쓸 수 있는 AI 없음")
    features: dict[str, str]  # 기능 → 지금 부르는 모델(지정 · 기본, 꺼져 있으면 차례의 다음 모델 — 켜진 모델이 없으면 빈 값). 사람이 고르지 않는 grant_ai는 없다


@router.get("/models", response_model=UserAiModelsOut)
async def get_user_ai_models(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> UserAiModelsOut:
    """보내기 전에 고를 모델 — 이름과 상태 점만 싣고 주소 · 토큰은 없다. AI가 꺼졌거나 설정이 깨졌으면 빈 목록(고를 것이 없다)."""
    await ensure_active_account(session, login_id)
    if not settings.ai_enabled:
        return UserAiModelsOut(enabled=False, models=[], features={})
    try:
        catalog = await load_model_catalog(session)
    except ValueError:  # AI_ENDPOINTS 설정 오류 — 관리 화면이 알린다, 사람에게는 고를 것이 없을 뿐
        logger.warning("AI model list unavailable: AI_ENDPOINTS config error")
        return UserAiModelsOut(enabled=False, models=[], features={})
    return UserAiModelsOut(
        enabled=True,
        models=[
            UserAiModelOut(selector=item.selector, endpoint=item.endpoint, model=item.model, display_name=item.display_name, dot=item.status.dot)
            for item in catalog.models
            if item.is_enabled
        ],
        features={feature.feature: feature.effective for feature in catalog.features if feature.feature != GRANT_AI_FEATURE},
    )
