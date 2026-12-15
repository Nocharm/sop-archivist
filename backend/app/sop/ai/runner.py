"""AI 작업 실행기 — 큐(ai_jobs)에서 꺼낸 작업을 load(짧은 세션) → compute(세션 없음) → apply(묶음 잠금) 세 단계로 돌린다.

AI 호출 동안 DB 연결을 잡지 않고, 늦게 온 결과는 묶음을 잠근 뒤 입력을 다시 보고서야 쓴다. 로그에는 작업 ID와 예외 클래스 이름만
남긴다(G10). 옛 v1 실행기(`git show v1-final:backend/app/sop/ai/runner.py`)를 옮겼다 — 단일 워커 전제(루트 CLAUDE.md)이고,
lifespan은 AI가 켜져 있으면(AI_ENABLED) run_ai_worker를 띄운다(끊긴 작업 회수는 늘 한다).
"""

import asyncio
import logging
from collections.abc import Mapping
from typing import Any, Protocol, TypeVar

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.db import SessionLocal
from app.settings import settings
from app.sop.ai.constants import AI_POLL_SECONDS, MAX_JOB_ATTEMPTS, TRIED_MODELS_KEY
from app.sop.models import AiJob, Bundle

logger = logging.getLogger(__name__)

JobT = TypeVar("JobT", contravariant=True)


class AiCallFailed(Exception):
    """AI 호출이 끝내 실패했다 — code는 작업 행과 상태 응답에 그대로 쓰는 정해진 실패 코드다. tried는 차례로 불러 본 모델(선택자)."""

    def __init__(self, code: str, tried: tuple[str, ...] = ()) -> None:
        super().__init__(code)
        self.code = code
        self.tried = tried


class JobHandler(Protocol[JobT]):
    """작업 종류 하나의 세 단계. load가 None이면 stale로 끝나고 compute는 세션 없이 돈다.

    apply는 묶음이 잠긴 세션에서 쓰고 최종 상태를 돌려준다. 커밋은 실행기가 해서 상태 전이와 한 트랜잭션이 된다.
    """

    async def load(self, session: AsyncSession, job: JobT) -> object | None: ...

    async def compute(self, job: JobT, loaded: object) -> object: ...

    async def apply(self, session: AsyncSession, job: JobT, loaded: object, computed: object) -> str: ...


def is_section_rank_on() -> bool:
    """AI 보조 순위가 도는가 — AI가 설정돼 있고 AI_SECTION_RANK_ENABLED가 참일 때만(N12-R9). 꺼져 있으면 작업을 쌓지 않는다."""
    return settings.ai_enabled and settings.ai_section_rank_enabled


def is_section_rank_lines_on() -> bool:
    """AI 보조 순위가 줄까지 고르는가(AI_SECTION_RANK_LINES_ENABLED, 사용자 결정 2026-12-15 줄 추천 Q6 B) — 순위가 돌 때만."""
    return is_section_rank_on() and settings.ai_section_rank_lines_enabled


async def claim_next_job() -> int | None:
    """대기 작업 하나를 running으로 꺼낸다 — 가장 높은 순위에서, 지금 도는 작업이 가장 적은 사람의 가장 오래된 작업(한 사람이 여럿 눌러도 다른 사람이
    기다리지 않게). 단일 워커라 꺼내는 쪽끼리는 겨루지 않고, 조건은 그사이 온 취소만 막는다."""
    async with SessionLocal() as session:
        top = select(func.min(AiJob.priority)).where(AiJob.status == "queued").scalar_subquery()
        oldest = (await session.execute(
            select(AiJob.requested_by, func.min(AiJob.id).label("id"))
            .where(AiJob.status == "queued", AiJob.priority == top)
            .group_by(AiJob.requested_by)
        )).all()
        running = dict((await session.execute(
            select(AiJob.requested_by, func.count()).where(AiJob.status == "running").group_by(AiJob.requested_by)
        )).all())
        job_id = min(((running.get(row.requested_by, 0), row.id) for row in oldest), default=(0, None))[1]
        if job_id is None:
            return None
        result = await session.execute(
            update(AiJob)
            .where(AiJob.id == job_id, AiJob.status == "queued")
            .values(status="running", attempts=AiJob.attempts + 1, started_at=now())
        )
        await session.commit()
    return job_id if result.rowcount else None


async def _finish_running_job(job_id: int, status: str, error: str = "", tried: tuple[str, ...] = ()) -> None:
    """아직 running인 작업만 끝낸다 — 그사이 묶음과 함께 지워졌으면 아무 일도 없다. tried(불러 본 모델)는 payload에 남겨 상단 바 목록이 보인다."""
    async with SessionLocal() as session:
        if tried:
            job = await session.get(AiJob, job_id)
            if job is not None and job.status == "running":
                job.payload = {**(job.payload or {}), TRIED_MODELS_KEY: list(tried)}  # JSON 칸은 새 값으로 바꿔야 쓰기로 잡힌다
        await session.execute(
            update(AiJob)
            .where(AiJob.id == job_id, AiJob.status == "running")
            .values(status=status, error=error, finished_at=now())
        )
        await session.commit()


async def _run_stages(job_id: int, handlers: Mapping[str, JobHandler[Any]]) -> None:
    """세 단계를 차례로 돈다. 세션은 단계마다 새로 열고, 예외는 부른 쪽이 받는다."""
    async with SessionLocal() as session:
        job = await session.get(AiJob, job_id)
        if job is None or job.status != "running":  # 꺼낸 직후 묶음이 지워졌다
            return
        handler = handlers.get(job.kind)
        if handler is None:  # 걷은 종류의 옛 작업 — 돌 핸들러가 없다
            await _finish_running_job(job_id, "failed", "unknown_kind")
            return
        loaded = await handler.load(session, job)
        await session.commit()
    if loaded is None:
        await _finish_running_job(job_id, "stale")
        return

    computed = await handler.compute(job, loaded)

    async with SessionLocal() as session:
        # 읽기와 잠금을 한 문장으로 — 그사이 묶음이 지워졌으면 None으로 받는다
        bundle = await session.get(Bundle, job.bundle_id, with_for_update=True)
        if bundle is None:
            return
        current = await session.get(AiJob, job_id)
        if current is None or current.status != "running":
            return
        current.status = await handler.apply(session, current, loaded, computed)
        current.finished_at = now()
        await session.commit()


async def _record_failure(job_id: int, code: str, tried: tuple[str, ...] = ()) -> None:
    try:
        await _finish_running_job(job_id, "failed", code, tried)
    except Exception as exc:  # noqa: BLE001 -- 기록도 못 하면 running으로 남아 재시작 때 회수된다. 워커 태스크로 새지 않게 여기서 끝낸다
        logger.error("AI job failure not recorded: job_id=%d error=%s", job_id, type(exc).__name__)


async def process_job(job_id: int) -> None:
    """작업 하나를 끝까지 돌린다 — 실패는 작업 행에 남기고 밖으로 내지 않는다. 취소(CancelledError)만 그대로 올라간다."""
    try:
        # 핸들러 모듈들이 이 모듈의 AiCallFailed · JobHandler를 쓰므로 맨 위에서 가져오면 순환 import다
        from app.sop.ai.handlers import HANDLERS

        await _run_stages(job_id, HANDLERS)
    except AiCallFailed as exc:
        await _record_failure(job_id, exc.code, exc.tried)
    except Exception as exc:  # noqa: BLE001 -- 어떤 예외든 그 작업의 실패로 끝낸다. 메시지 · 트레이스백에 원문이 실릴 수 있어 클래스 이름만 남긴다
        logger.error("AI job failed: job_id=%d error=%s", job_id, type(exc).__name__)
        await _record_failure(job_id, "internal")


async def run_ai_worker() -> None:
    """lifespan 백그라운드 루프 — 작업을 동시 상한까지 태스크로 띄운다. 종료 때 돌던 작업도 취소하고 재시작이 회수한다."""
    limit = max(1, settings.ai_max_concurrency)
    tasks: set[asyncio.Task[None]] = set()
    try:
        while True:
            job_id = None
            if len(tasks) < limit:
                try:
                    job_id = await claim_next_job()
                except Exception as exc:  # noqa: BLE001 -- DB가 잠깐 끊겨도 워커는 살아 다음 주기에 다시 꺼낸다
                    logger.error("AI worker could not claim a job: error=%s", type(exc).__name__)
            if job_id is not None:
                tasks.add(asyncio.create_task(process_job(job_id)))
            elif tasks:
                # 작업이 끝나면 주기를 기다리지 않고 바로 다음을 꺼낸다
                _, tasks = await asyncio.wait(tasks, timeout=AI_POLL_SECONDS, return_when=asyncio.FIRST_COMPLETED)
            else:
                await asyncio.sleep(AI_POLL_SECONDS)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def run_jobs_until_idle() -> None:
    """쌓인 작업을 하나씩 끝까지 돌린다 — 워커 없이 큐를 결정적으로 비우는 길(시험)."""
    while (job_id := await claim_next_job()) is not None:
        await process_job(job_id)


async def requeue_running_jobs() -> None:
    """프로세스가 끊겨 running으로 남은 작업을 회수한다 — 시도를 다 쓴 작업은 다시 꺼내지 않고 실패로 끝낸다. 기동 때 워커보다 먼저 부른다."""
    async with SessionLocal() as session:
        await session.execute(
            update(AiJob)
            .where(AiJob.status == "running", AiJob.attempts >= MAX_JOB_ATTEMPTS)
            .values(status="failed", error="interrupted", finished_at=now())
        )
        await session.execute(update(AiJob).where(AiJob.status == "running").values(status="queued", started_at=None))
        await session.commit()
