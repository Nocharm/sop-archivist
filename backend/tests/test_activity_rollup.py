"""Nightly rollup — waits until 04:30 KST, folds only days past keep_days into daily totals, adds to existing totals."""

import asyncio
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.activity.rollup import RollupResult, get_next_rollup_delay, rollup_old_days
from app.clock import KST
from app.db import SessionLocal
from app.models import ActivityDaily, ActivityEvent
from app.sop.models import Bundle
from tests.sop_helpers import create_bundle

TODAY = date(2026, 12, 11)
SAVE = ("POST", "/api/bundles/{bundle_id}/mappings/save", "mapping.save")

pytestmark = pytest.mark.usefixtures("clean_activity")


def kst(*parts: int) -> datetime:
    return datetime(*parts, tzinfo=KST)


def add_activity(day: date, *, login_id: str | None = "a.user", feature: str | None = "mapping.save", status: int = 200, duration_ms: int = 10) -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            session.add(ActivityEvent(
                at=datetime.combine(day, datetime.min.time(), tzinfo=KST) + timedelta(hours=9),
                login_id=login_id, method="POST", route=SAVE[1], feature=feature, status=status,
                duration_ms=duration_ms, bundle_id=None, request_id="0" * 8,
            ))
            await session.commit()

    asyncio.run(_run())


def run_rollup() -> RollupResult:
    async def _run() -> RollupResult:
        async with SessionLocal() as session:
            return await rollup_old_days(session, keep_days=180, today=TODAY)

    return asyncio.run(_run())


def read_daily() -> list[ActivityDaily]:
    async def _run() -> list[ActivityDaily]:
        async with SessionLocal() as session:
            return list((await session.scalars(select(ActivityDaily).order_by(ActivityDaily.login_id))).all())

    return asyncio.run(_run())


def count(model: type) -> int:
    async def _run() -> int:
        async with SessionLocal() as session:
            return int(await session.scalar(select(func.count()).select_from(model)) or 0)

    return asyncio.run(_run())


def test_next_delay_waits_until_0330_kst() -> None:
    assert get_next_rollup_delay(kst(2026, 12, 11, 4, 0)) == 30 * 60
    assert get_next_rollup_delay(kst(2026, 12, 11, 4, 30)) == 24 * 3600
    assert get_next_rollup_delay(kst(2026, 12, 11, 23, 30)) == 5 * 3600


def test_rollup_folds_only_days_older_than_keep(client: TestClient) -> None:
    old = TODAY - timedelta(days=181)
    add_activity(old)
    add_activity(old, status=500)
    add_activity(old, duration_ms=6000)
    add_activity(TODAY - timedelta(days=180))

    result = run_rollup()

    assert result == RollupResult(days=1, folded_rows=3, deleted_rows=3)
    [row] = read_daily()
    assert (row.day, row.login_id, row.feature) == (old, "a.user", "mapping.save")
    assert (row.requests, row.errors, row.slow) == (3, 1, 1)
    assert count(ActivityEvent) == 1


def test_rollup_uses_sentinels_for_missing_person_and_feature(client: TestClient) -> None:
    add_activity(TODAY - timedelta(days=200), login_id=None, feature=None, status=401)

    run_rollup()

    [row] = read_daily()
    assert (row.login_id, row.feature, row.requests) == ("", "other", 1)


def test_rollup_adds_to_an_existing_daily_row(client: TestClient) -> None:
    old = TODAY - timedelta(days=190)
    add_activity(old)
    run_rollup()
    add_activity(old)  # 늦게 들어온 같은 날 줄(시계 · 이관)

    second = run_rollup()

    assert second == RollupResult(days=1, folded_rows=1, deleted_rows=1)
    [row] = read_daily()
    assert row.requests == 2


@pytest.mark.usefixtures("clean_bundles")
def test_rollup_touches_only_log_tables(client: TestClient) -> None:
    create_bundle(client, headers={"X-Dev-User": "dev.admin"})
    add_activity(TODAY - timedelta(days=300))
    bundles = count(Bundle)

    run_rollup()

    assert count(Bundle) == bundles == 1
