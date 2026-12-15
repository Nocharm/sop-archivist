"""FastAPI app entrypoint — routes are mounted under /api (nginx pass-through)."""

import asyncio
import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.activity.middleware import ActivityMiddleware
from app.activity.recording import warm_recording_cache
from app.activity.rollup import run_activity_rollup_loop
from app.ai_health import run_ai_health_loop
from app.db import OldSchemaError, SessionLocal, engine, run_migrations
from app.dev_users import seed_dev_directory
from app.hr.scheduler import run_hr_sync_loop
from app.routers import access as access_router
from app.routers import ai_jobs as ai_jobs_router
from app.routers import admin as admin_router
from app.routers import auth as auth_router
from app.routers import axis as axis_router
from app.routers import bundles as bundles_router
from app.routers import directory as directory_router
from app.routers import documents as documents_router
from app.routers import export as export_router
from app.routers import icons as icons_router
from app.routers import manual as manual_router
from app.routers import mappings as mappings_router
from app.routers import meaning as meaning_router
from app.routers import paragraphs as paragraphs_router
from app.routers import me as me_router
from app.routers import notices as notices_router
from app.routers import updates as updates_router
from app.routers import recommend as recommend_router
from app.routers import templates as templates_router
from app.routers import usage as usage_router
from app.settings import settings
from app.sop.ai.runner import requeue_running_jobs, run_ai_worker
from app.sop.meaning import stop_indexing
from app.timing_log import configure_timing_log

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    configure_timing_log()
    # Alembic env.py가 asyncio.run을 쓰므로 실행 중인 루프를 막지 않게 스레드에서 돌린다.
    try:
        await asyncio.to_thread(run_migrations)
    except OldSchemaError as exc:
        # 옛 v1 DB에는 손대지 않고 멈춘다 — 사람이 비운 뒤에 다시 올린다
        logger.error("%s", exc)
        raise
    # 기록 켜고 끄기 설정을 메모리로 — 미들웨어가 요청마다 DB를 읽지 않는다
    await warm_recording_cache()
    if settings.feedback_url.strip() and not settings.resolved_feedback_url():
        logger.warning("FEEDBACK_URL ignored: it must start with http:// or https://")
    # dev 모드만 가짜 부서·사용자를 시드한다 — 실 인증(keycloak)은 HR 동기화로 채운 실제 디렉터리를 쓴다.
    if settings.resolved_auth_mode() == "dev":
        async with SessionLocal() as session:
            await seed_dev_directory(session)
    # 끊긴 AI 작업은 AI가 꺼져 있어도 회수한다 — 꺼낼 워커가 다시 떴을 때 running으로 남아 있으면 영영 돌지 않는다
    await requeue_running_jobs()
    hr_task: asyncio.Task[None] | None = None
    if settings.hr_enabled and settings.hr_sync_interval_hours > 0:
        hr_task = asyncio.create_task(run_hr_sync_loop())
    # AI 작업 실행기 — AI가 켜져 있을 때만. 섹션 순위(AI_SECTION_RANK_ENABLED)가 꺼져 있어도 Change summary 요청을 돌린다
    ai_task = asyncio.create_task(run_ai_worker()) if settings.ai_enabled else None
    # 채팅 모델 주기 점검(자동 끄기 · 켜기) — AI가 켜져 있고 간격이 0보다 클 때만
    health_task = asyncio.create_task(run_ai_health_loop()) if settings.ai_enabled and settings.ai_health_interval_seconds > 0 else None
    # 오래된 활동 기록 접기 — 매일 04:30 KST(ACTIVITY_KEEP_DAYS보다 앞의 날)
    rollup_task = asyncio.create_task(run_activity_rollup_loop())
    yield
    await stop_indexing()
    for task in (hr_task, ai_task, health_task, rollup_task):
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task  # 취소가 끝나길 기다려 종료 때 "Task was destroyed" 경고를 막는다
    await engine.dispose()


app = FastAPI(title="SOP Archivist", lifespan=lifespan)
# 요청마다 X-Request-Id와 기록 한 줄 — Starlette이 ServerErrorMiddleware 안쪽에 둬 처리되지 않은 예외도 여기서 500으로 답한다
app.add_middleware(ActivityMiddleware)


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """422 본문에는 type·loc·msg만 싣는다 — 기본 핸들러의 input·ctx는 요청 원문을 응답과 로그로 되돌리고, 짝 없는 서로게이트가 있으면 응답 인코딩에서 500이 된다."""
    detail = [{"type": error["type"], "loc": list(error["loc"]), "msg": error["msg"]} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": detail})


app.include_router(auth_router.router)
app.include_router(directory_router.router)
app.include_router(me_router.router)
app.include_router(access_router.router)
app.include_router(admin_router.router)
app.include_router(bundles_router.router)
app.include_router(documents_router.router)
app.include_router(paragraphs_router.router)
app.include_router(mappings_router.router)
app.include_router(recommend_router.router)
app.include_router(meaning_router.router)
app.include_router(export_router.router)
app.include_router(axis_router.router)
app.include_router(templates_router.router)
app.include_router(icons_router.router)
app.include_router(ai_jobs_router.router)
app.include_router(manual_router.router)
app.include_router(usage_router.router)
app.include_router(notices_router.router)
app.include_router(notices_router.admin_router)
app.include_router(updates_router.router)


@app.get("/api/health")
async def check_health() -> dict[str, str]:
    return {"status": "ok"}
