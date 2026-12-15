"""AI 모델 주기 점검의 루프(app.ai_health) — 한 바퀴가 실패해도 루프가 살아 있고, AI가 꺼져 있으면 띄우지 않는다.
판정 · 켜짐 쓰기는 test_ai_models.py, 한 바퀴의 흐름(연속 실패로 꺼짐 · 되살아나 켜짐)은 test_ai_admin_models.py가 본다."""

import asyncio

import pytest

from app import ai_health, main
from app.settings import settings


def test_a_failing_pass_does_not_kill_the_loop(monkeypatch: pytest.MonkeyPatch) -> None:
    # 설정 오류 · DB 끊김으로 한 바퀴가 터져도 다음 주기에 다시 본다 — 루프가 조용히 죽으면 죽은 모델이 영영 켜져 있다
    passes: list[int] = []

    async def failing_then_fine() -> int:
        passes.append(len(passes))
        if len(passes) == 1:
            raise ValueError("AI_ENDPOINTS invalid JSON")
        if len(passes) == 3:
            raise asyncio.CancelledError  # 시험을 끝낸다 — 취소는 그대로 올라간다
        return 0

    async def no_sleep(_: float) -> None:
        return None

    monkeypatch.setattr(ai_health, "run_health_pass", failing_then_fine)
    monkeypatch.setattr(ai_health.asyncio, "sleep", no_sleep)

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(ai_health.run_ai_health_loop())

    assert passes == [0, 1, 2]


@pytest.mark.parametrize(("ai_enabled", "interval", "is_started"), [(True, 300, True), (False, 300, False), (True, 0, False)])
def test_the_loop_starts_only_with_ai_on_and_an_interval(
    monkeypatch: pytest.MonkeyPatch, ai_enabled: bool, interval: int, is_started: bool
) -> None:
    started: list[str] = []

    async def record_start() -> None:
        started.append("health")
        await asyncio.Event().wait()

    async def idle() -> None:
        await asyncio.Event().wait()

    async def nothing() -> None:
        return None

    monkeypatch.setattr(settings, "ai_enabled", ai_enabled)
    monkeypatch.setattr(settings, "ai_health_interval_seconds", interval)
    monkeypatch.setattr(main, "run_ai_health_loop", record_start)
    monkeypatch.setattr(main, "run_ai_worker", idle)
    monkeypatch.setattr(main, "run_activity_rollup_loop", idle)
    monkeypatch.setattr(main, "requeue_running_jobs", nothing)

    async def run_lifespan() -> None:
        async with main.lifespan(main.app):
            await asyncio.sleep(0)

    asyncio.run(run_lifespan())

    assert started == (["health"] if is_started else [])
