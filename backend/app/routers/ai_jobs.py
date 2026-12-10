"""AI 작업 API — 상단 바 AI 작업 표시가 묻는 최근 요청(GET /api/ai/jobs/recent, N12-R10). 읽기만 한다.

내가 구성원인 묶음의 대기 · 실행 중과 하루 안에 끝난 작업을 요청(request_id)으로 묶어 낸다 — 묶음 번호 · 제목 · 종류 · 상태별 수 ·
실패 코드 수만 싣고, 원문 · 프롬프트 · 제안 내용은 싣지 않는다(G8 · G10). 퇴직 계정은 403(묶음 경로와 같다).
"""

from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.clock import now
from app.db import get_session
from app.routers.admin import KstDatetime
from app.sop.ai.jobs import RecentRequest, list_recent_requests
from app.sop.constants import AI_JOB_STATUSES
from app.sop.membership import ensure_active_account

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
        ahead=request.ahead,
    )


@router.get("/jobs/recent", response_model=RecentAiJobsOut)
async def get_recent_ai_jobs(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> RecentAiJobsOut:
    await ensure_active_account(session, login_id)
    requests = await list_recent_requests(session, login_id)
    return RecentAiJobsOut(server_time=now(), requests=[_build_request_out(request, login_id) for request in requests])
