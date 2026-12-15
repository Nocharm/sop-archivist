"""AI 모델 주기 점검 — 채팅 모델마다 아주 짧은 채팅 한 번으로 살아 있는지 보고, 연속으로 실패한 모델은 끄고 되살아난 모델은 켠다(사용자 결정 2026-12-16).

판정(연속 몇 번 · 누가 끈 모델을 켤 수 있나)과 켜짐 쓰기는 app.ai_models 한 곳이고, 여기는 호출 · 연속 수 세기 · 루프만 한다. 연속 수와 마지막
점검 결과는 메모리에 둔다(단일 워커 — 재시작하면 0부터 다시 센다). 점검 호출은 사용량 표(ai_usage_events)에 남기지 않는다 — 사용 현황의 호출 수 ·
토큰과 모델 상태 점이 사람이 쓴 호출만 세게. 쉬는 모델만 점검한다 — 지금 호출에 답하는 중이거나 방금(점검 간격 안에) 답한 모델에는 호출을 끼워 넣지 않는다. /models가 아니라 채팅으로 본다(목록은 답하고 채팅은 죽은 서버가 있다).
"""

import asyncio
import logging
import time
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select

from app.ai_client import AiReply, call_ai, list_model_entries
from app.ai_models import (
    CAUSE_RECOVERED,
    EMBED_FEATURE_PREFIX,
    ModelCheck,
    ModelState,
    decide_health_move,
    load_model_states,
    note_model_switch,
    set_model_state,
)
from app.ai_usage import call_ai_recorded, is_model_busy
from app.clock import now
from app.db import SessionLocal
from app.models import AiUsageEvent
from app.settings import settings
from app.sop.ai.llm import get_failure_code

logger = logging.getLogger(__name__)

# ping 요청 — 직원 정보 없이 고정 문구만 보낸다. 사고는 최소(low)로, 응답 상한 256이면 사고 토큰 포함해도 충분하다
AI_PING_FEATURE = "ping"  # 관리자가 누른 연결 테스트의 사용량 행 기능 이름(주기 점검은 행을 남기지 않는다)
AI_PING_SYSTEM_PROMPT = 'Reply with the JSON object {"ok": true}.'
AI_PING_USER_MESSAGE = "ping"
AI_PING_MAX_TOKENS = 256
AI_HEALTH_TIMEOUT_SECONDS = 20.0  # 주기 점검 한 번의 상한(초) — 짧은 채팅이라 산 모델은 몇 초 안에 답한다. 늘리면 한 바퀴가 길어진다
AI_HEALTH_STARTUP_DELAY_SECONDS = 15.0  # 기동 뒤 첫 점검까지(초) — 배포 직후 기동 부하와 겹치지 않게


@dataclass
class _Memo:
    """모델 하나의 연속 수와 마지막 점검."""

    fail_streak: int = 0
    ok_streak: int = 0
    last: ModelCheck | None = None


_memos: dict[str, _Memo] = {}


def read_checks() -> dict[str, ModelCheck]:
    """모델마다 마지막 점검 결과 — 관리 > AI가 보인다."""
    return {selector: memo.last for selector, memo in _memos.items() if memo.last is not None}


def forget_streaks(selector: str | None = None) -> None:
    """연속 수를 0으로 — 관리자가 켜거나 끈 모델은 처음부터 다시 센다(방금 켠 모델이 옛 실패 수로 곧바로 꺼지지 않게). None이면 전부(시험)."""
    if selector is None:
        _memos.clear()
    elif selector in _memos:
        _memos[selector].fail_streak = _memos[selector].ok_streak = 0


def note_check(selector: str, *, is_ok: bool, latency_ms: int | None = None, code: str = "") -> _Memo:
    """점검 한 번의 결과를 적는다 — 성공은 실패 연속을, 실패는 성공 연속을 끊는다."""
    memo = _memos.setdefault(selector, _Memo())
    memo.fail_streak = 0 if is_ok else memo.fail_streak + 1
    memo.ok_streak = memo.ok_streak + 1 if is_ok else 0
    memo.last = ModelCheck(checked_at=now(), is_ok=is_ok, latency_ms=latency_ms, code=code)
    return memo


async def send_ping(model: str | None, *, login_id: str | None = None, timeout_seconds: float | None = None) -> tuple[str, int]:
    """고정 문구 한 번 — (답 글, 걸린 ms). 세션을 받지 않는다. 실패는 예외 그대로.

    login_id가 있으면 관리자가 누른 테스트 — 사용량 한 행이 남는다(걸린 시간에 그 커밋 수 ms가 든다). 없으면 주기 점검 — 행을 남기지 않고 자리도 따로 쓴다.
    """
    messages = [{"role": "system", "content": AI_PING_SYSTEM_PROMPT}, {"role": "user", "content": AI_PING_USER_MESSAGE}]
    started = time.perf_counter()
    reply: AiReply
    if login_id is None:
        reply = await call_ai(messages, model, reasoning="low", max_tokens=AI_PING_MAX_TOKENS, timeout_seconds=timeout_seconds, is_probe=True)
    else:
        reply = await call_ai_recorded(
            login_id=login_id, feature=AI_PING_FEATURE, messages=messages, model=model, reasoning="low", max_tokens=AI_PING_MAX_TOKENS,
            timeout_seconds=timeout_seconds,
        )
    return reply.content, round((time.perf_counter() - started) * 1000)


async def _load_recently_answered(selectors: list[str], seconds: int) -> set[str]:
    """방금(점검 간격 안에) 사람의 호출에 답한 모델 — 점검을 건너뛰고 성공으로 친다(바쁜 모델에 점검을 얹지 않는다)."""
    since = now() - timedelta(seconds=seconds)  # 시각 견주기는 DB에서(sqlite는 시간대 없는 값을 돌려준다)
    async with SessionLocal() as session:
        return set(await session.scalars(
            select(AiUsageEvent.model)
            .where(
                AiUsageEvent.model.in_(selectors), AiUsageEvent.ok.is_(True), AiUsageEvent.occurred_at >= since,
                ~AiUsageEvent.feature.startswith(EMBED_FEATURE_PREFIX),
            )
            .distinct()
        ))


async def check_model(selector: str) -> _Memo:
    """모델 하나를 지금 점검해 결과를 적는다 — 상한 AI_HEALTH_TIMEOUT_SECONDS. 어떤 실패든 그 모델의 실패다(고정 문구라 요청 탓이 아니다)."""
    try:
        _, latency_ms = await send_ping(selector, timeout_seconds=AI_HEALTH_TIMEOUT_SECONDS)
    except Exception as exc:  # noqa: BLE001 -- HTTP · 시간 초과 · 깨진 본문 모두 "답하지 않는다"
        code = get_failure_code(exc)
        logger.info("AI health check failed: code=%s error=%s", code, type(exc).__name__)
        return note_check(selector, is_ok=False, code=code)
    return note_check(selector, is_ok=True, latency_ms=latency_ms)


async def _check_and_move(selector: str, answered: set[str]) -> bool:
    """모델 하나를 점검하고 판정대로 끄거나 켠다 — 바뀌었으면 True. 켜짐은 부르기 직전에 다시 읽는다(앞 모델을 기다리는 사이 관리자가 껐으면
    부르지 않는다)."""
    async with SessionLocal() as session:
        state = (await load_model_states(session)).get(selector, ModelState())
    if state.off_by == "admin":
        return False
    if is_model_busy(selector):
        # 지금 사람의 호출에 답하는 중이다 — 점검을 끼워 넣지 않는다(쉬는 모델만 점검한다, 사용자 결정 2026-12-16). 그 호출의 성패는 다음 바퀴가 본다
        return False
    memo = note_check(selector, is_ok=True) if state.is_enabled and selector in answered else await check_model(selector)
    move = decide_health_move(
        state=state, fail_streak=memo.fail_streak, ok_streak=memo.ok_streak,
        fail_threshold=settings.ai_health_fail_threshold, ok_threshold=settings.ai_health_ok_threshold,
    )
    if move is None:
        return False
    cause = CAUSE_RECOVERED if move == "on" else (memo.last.code if memo.last is not None else "")
    is_changed = False
    async with SessionLocal() as session:
        # 쓰기 직전에 행을 다시 읽는다(set_model_state) — 점검하는 사이 관리자가 바꿨으면 관리자 쪽이 이긴다
        if await set_model_state(session, selector, is_enabled=move == "on", login_id=None, cause=cause):
            await session.commit()
            note_model_switch(selector, is_enabled=move == "on")
            is_changed = True
            logger.warning("AI model switched %s by the health check: cause=%s", move, cause)
    forget_streaks(selector)
    return is_changed


async def run_health_pass() -> int:
    """모든 채팅 모델을 한 바퀴 점검하고 판정대로 끄거나 켠다 — 바뀐 모델 수를 돌려준다.

    관리자가 끈 모델은 부르지 않는다. 호출 동안 DB 연결을 잡지 않는다(읽기 · 쓰기마다 짧은 세션). 모델 하나의 실패(DB 끊김 등)가 나머지
    모델의 점검을 막지 않는다.
    """
    selectors = [entry.selector for entry in await list_model_entries()]
    if not selectors:
        return 0
    answered = await _load_recently_answered(selectors, settings.ai_health_interval_seconds)
    changed = 0
    for selector in selectors:
        try:
            changed += await _check_and_move(selector, answered)
        except Exception as exc:  # noqa: BLE001 -- 이 모델만 다음 주기로 미룬다. 메시지에 주소가 실릴 수 있어 클래스 이름만
            logger.error("AI health check could not finish for a model: error=%s", type(exc).__name__)
    return changed


async def run_ai_health_loop() -> None:
    """lifespan 백그라운드 루프 — AI_HEALTH_INTERVAL_SECONDS마다 한 바퀴. 한 바퀴의 실패가 루프를 죽이지 않는다(취소만 그대로 올라간다)."""
    await asyncio.sleep(AI_HEALTH_STARTUP_DELAY_SECONDS)
    while True:
        try:
            await run_health_pass()
        except Exception:  # noqa: BLE001 -- 설정 오류 · DB 끊김이 있어도 다음 주기에 다시 본다
            logger.exception("AI health check pass failed - trying again at the next interval")
        await asyncio.sleep(max(1, settings.ai_health_interval_seconds))
