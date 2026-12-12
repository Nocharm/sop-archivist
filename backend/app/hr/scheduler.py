"""내장 HR 동기화 스케줄러 — 매일 05:30 KST에 전체 동기화 한 번, 기동 때 하루를 넘겨 밀렸으면 한 번 따라잡는 lifespan 백그라운드 루프."""

import asyncio
import logging
from datetime import datetime, timedelta

from sqlalchemy import func, select

from app.clock import KST, get_seconds_until_kst
from app.clock import now as now_kst
from app.db import SessionLocal
from app.hr import service as hr_service
from app.models import HrSyncRun

logger = logging.getLogger(__name__)

# 고정 시각 — 같은 서버의 bpm 밤 작업(03:30 · 04:00)과 이 앱의 접기(04:30) · 백업(05:00) 뒤로 30분씩 비켜 선다.
# bpm도 같은 n8n HR 웹훅을 부르고 n8n에 다른 작업도 몰린다(사용자 결정 2026-12-12). 마지막 회차에서 24시간을 잇던
# 옛 방식은 처음 돈 시각(배포 뒤 낮 시간)에 묶여 bpm과 겹칠 수 있었다.
HR_SYNC_HOUR_KST = 5
HR_SYNC_MINUTE_KST = 30
# 마지막 회차가 하루보다 오래됐으면(서버가 05:30에 꺼져 있었음) 기동 뒤 이만큼(초) 기다려 한 번 따라잡는다 — 배포 직후 기동 부하와 겹치지 않게
HR_SYNC_STARTUP_GRACE_SECONDS = 300
HR_SYNC_CATCH_UP_AFTER = timedelta(hours=24)


def get_first_hr_sync_delay(last_ran_at: datetime | None, now: datetime) -> float:
    """첫 자동 동기화까지 기다릴 초 — 하루를 넘겨 밀렸으면 잠깐 뒤 따라잡고, 아니면 다음 05:30 KST.

    회차 기록이 없으면(첫 설치) 다음 05:30 — 첫 실동기화는 드라이런을 거친 수동 절차로 한다(그때는 스케줄러가 꺼져 있다).
    """
    until_next = get_seconds_until_kst(now, HR_SYNC_HOUR_KST, HR_SYNC_MINUTE_KST)
    if last_ran_at is None:
        return until_next
    if last_ran_at.tzinfo is None:  # sqlite는 시간대 없이 KST 벽시계로 돌려준다
        last_ran_at = last_ran_at.replace(tzinfo=KST)
    if now - last_ran_at > HR_SYNC_CATCH_UP_AFTER:
        return min(HR_SYNC_STARTUP_GRACE_SECONDS, until_next)
    return until_next


async def run_hr_sync_loop() -> None:
    """내장 HR 동기화 스케줄러 — 매일 05:30 KST. lifespan이 태스크로 띄우고 종료 때 취소한다."""
    try:
        async with SessionLocal() as session:
            last_ran_at = await session.scalar(select(func.max(HrSyncRun.ran_at)))
        delay = get_first_hr_sync_delay(last_ran_at, now_kst())
    except Exception:  # noqa: BLE001 -- 기록을 못 읽어도 스케줄러는 다음 05:30에 돈다
        logger.exception("HR sync scheduler could not read the last run - waiting for the next daily run")
        delay = get_seconds_until_kst(now_kst(), HR_SYNC_HOUR_KST, HR_SYNC_MINUTE_KST)
    logger.info("HR sync scheduler: first run in %d s", int(delay))
    while True:
        await asyncio.sleep(delay)
        try:
            async with SessionLocal() as session:
                summary = await hr_service.run_full_sync(session)
                logger.info("scheduled HR sync: %s", summary)
        except hr_service.SyncTooSoon:
            logger.info("scheduled HR sync skipped: another sync ran recently or is running")  # 다음 날로
        except Exception:  # noqa: BLE001 -- 한 번 실패가 프로세스를 죽이면 안 됨
            logger.exception("scheduled HR sync failed - retrying at the next daily run")
        delay = get_seconds_until_kst(now_kst(), HR_SYNC_HOUR_KST, HR_SYNC_MINUTE_KST)
