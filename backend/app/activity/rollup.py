"""Nightly rollup — days past ACTIVITY_KEEP_DAYS are folded into activity_daily (day · person · feature) and their raw rows deleted."""

import asyncio
import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.activity.rules import ERROR_STATUS
from app.batch_runs import JOB_ACTIVITY_ROLLUP, record_batch_run
from app.clock import KST
from app.clock import now as now_kst
from app.db import SessionLocal
from app.models import ActivityDaily, ActivityEvent
from app.settings import settings

logger = logging.getLogger(__name__)

# DB 백업(04:00 KST)과 겹치지 않게 그 앞에 — 지우는 작업이 덤프 중에 돌지 않는다
ROLLUP_HOUR_KST = 3
ROLLUP_MINUTE_KST = 30
NO_PERSON = ""  # activity_daily PK에 null을 둘 수 없어 사람 없음(인증 전 401 등)
NO_FEATURE = "other"  # 기능 표에 없는 라우트 — Usage 기능 그림의 "other"와 같은 이름


@dataclass(frozen=True)
class RollupResult:
    days: int
    folded_rows: int
    deleted_rows: int


def get_next_rollup_delay(now: datetime) -> float:
    """다음 03:30 KST까지 초 — 지금이 딱 03:30이면 내일 03:30(방금 돌았다)."""
    local = now.astimezone(KST)
    target = local.replace(hour=ROLLUP_HOUR_KST, minute=ROLLUP_MINUTE_KST, second=0, microsecond=0)
    if target <= local:
        target += timedelta(days=1)
    return (target - local).total_seconds()


def _start_of(day: date) -> datetime:
    return datetime.combine(day, datetime.min.time(), tzinfo=KST)


def _to_kst_date(value: datetime) -> date:
    # sqlite는 시간대 없이 KST 벽시계로, postgres는 UTC로 돌려준다
    return (value.replace(tzinfo=KST) if value.tzinfo is None else value.astimezone(KST)).date()


async def _fold_day(session: AsyncSession, day: date) -> tuple[int, int]:
    lo, hi = _start_of(day), _start_of(day + timedelta(days=1))
    in_day = (ActivityEvent.at >= lo, ActivityEvent.at < hi)
    groups = (
        await session.execute(
            select(
                ActivityEvent.login_id,
                ActivityEvent.feature,
                func.count(),
                func.sum(case((ActivityEvent.status >= ERROR_STATUS, 1), else_=0)),
                func.sum(case((ActivityEvent.duration_ms >= settings.activity_slow_ms, 1), else_=0)),
            )
            .where(*in_day)
            .group_by(ActivityEvent.login_id, ActivityEvent.feature)
        )
    ).all()
    folded = 0
    totals: dict[tuple[str, str], list[int]] = {}
    for login_id, feature, requests, errors, slow in groups:
        key = (login_id or NO_PERSON, feature or NO_FEATURE)
        total = totals.setdefault(key, [0, 0, 0])
        total[0] += int(requests)
        total[1] += int(errors or 0)
        total[2] += int(slow or 0)
        folded += int(requests)
    for (login_id, feature), (requests, errors, slow) in totals.items():
        # 같은 날 · 사람 · 기능이 이미 접혀 있으면 더한다(늦게 들어온 줄 · 다시 돌기)
        row = await session.get(ActivityDaily, (day, login_id, feature))
        if row is None:
            session.add(ActivityDaily(day=day, login_id=login_id, feature=feature, requests=requests, errors=errors, slow=slow))
        else:
            row.requests += requests
            row.errors += errors
            row.slow += slow
    deleted = (await session.execute(delete(ActivityEvent).where(*in_day))).rowcount or 0
    await session.commit()
    return folded, int(deleted)


async def rollup_old_days(session: AsyncSession, *, keep_days: int, today: date) -> RollupResult:
    """today - keep_days보다 앞의 날을 오래된 날부터 하루씩 한 트랜잭션으로 접는다 — 중간에 멈춰도 접힌 날은 맞다."""
    cutoff = _start_of(today - timedelta(days=keep_days))
    days = folded = deleted = 0
    while True:
        oldest = await session.scalar(select(func.min(ActivityEvent.at)).where(ActivityEvent.at < cutoff))
        if oldest is None:
            break
        day_folded, day_deleted = await _fold_day(session, _to_kst_date(oldest))
        days += 1
        folded += day_folded
        deleted += day_deleted
    return RollupResult(days=days, folded_rows=folded, deleted_rows=deleted)


async def run_activity_rollup_loop() -> None:
    """lifespan이 태스크로 띄우고 종료 때 취소한다 — 매일 03:30 KST에 한 번, 결과는 배치 작업 탭(batch_job_runs)에."""
    while True:
        await asyncio.sleep(get_next_rollup_delay(now_kst()))
        try:
            async with SessionLocal() as session:
                result = await rollup_old_days(session, keep_days=settings.activity_keep_days, today=now_kst().date())
                detail = f"days={result.days} folded={result.folded_rows} deleted={result.deleted_rows}"
                await record_batch_run(session, JOB_ACTIVITY_ROLLUP, "success", detail)
            logger.info("activity rollup: %s", detail)
        except Exception as exc:  # noqa: BLE001 — 하루 실패가 루프를 죽이면 다음 날도 돌지 않는다
            logger.error("activity rollup failed: %s", type(exc).__name__)
            try:
                async with SessionLocal() as session:
                    await record_batch_run(session, JOB_ACTIVITY_ROLLUP, "failure", type(exc).__name__)
            except Exception as record_exc:  # noqa: BLE001 — 기록마저 못 남겨도 다음 날 다시 돈다
                logger.error("activity rollup failure record failed: %s", type(record_exc).__name__)
