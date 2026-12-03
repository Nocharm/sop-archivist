"""FastAPI app entrypoint — routes are mounted under /api (nginx pass-through)."""

import asyncio
import logging
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.db import OldSchemaError, SessionLocal, engine, run_migrations
from app.dev_users import seed_dev_directory
from app.hr.scheduler import run_hr_sync_loop
from app.routers import access as access_router
from app.routers import admin as admin_router
from app.routers import asis as asis_router
from app.routers import auth as auth_router
from app.routers import axis as axis_router
from app.routers import bundles as bundles_router
from app.routers import directory as directory_router
from app.routers import documents as documents_router
from app.routers import export as export_router
from app.routers import icons as icons_router
from app.routers import mappings as mappings_router
from app.routers import me as me_router
from app.routers import recommend as recommend_router
from app.routers import templates as templates_router
from app.routers import tobe as tobe_router
from app.settings import settings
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
    # dev 모드만 가짜 부서·사용자를 시드한다 — 실 인증(keycloak)은 HR 동기화로 채운 실제 디렉터리를 쓴다.
    if settings.resolved_auth_mode() == "dev":
        async with SessionLocal() as session:
            await seed_dev_directory(session)
    hr_task: asyncio.Task[None] | None = None
    if settings.hr_enabled and settings.hr_sync_interval_hours > 0:
        hr_task = asyncio.create_task(run_hr_sync_loop())
    # AI 작업 실행기는 작업 표(ai_jobs)를 만드는 모듈이 표와 함께 띄운다 — 지금은 등록된 작업 종류가 없다(app/sop/ai/handlers.py)
    yield
    if hr_task is not None:
        hr_task.cancel()
        with suppress(asyncio.CancelledError):
            await hr_task  # 취소가 끝나길 기다려 종료 때 "Task was destroyed" 경고를 막는다
    await engine.dispose()


app = FastAPI(title="SOP Archivist", lifespan=lifespan)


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
app.include_router(asis_router.router)
app.include_router(tobe_router.router)
app.include_router(mappings_router.router)
app.include_router(recommend_router.router)
app.include_router(export_router.router)
app.include_router(axis_router.router)
app.include_router(templates_router.router)
app.include_router(icons_router.router)


@app.get("/api/health")
async def check_health() -> dict[str, str]:
    return {"status": "ok"}
