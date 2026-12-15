"""AI 호출 계량 — call_ai를 감싸 호출 1건당 AiUsageEvent 1행(질문·답변 원문 없이)을 남긴다."""

import logging
import time
from collections import Counter

from app.ai_client import AiReasoning, AiReply, EmbedReply, call_ai, call_embeddings, get_default_selector
from app.db import SessionLocal
from app.models import AiUsageEvent
from app.settings import settings

logger = logging.getLogger(__name__)

# 지금 답을 기다리는 호출 수(모델 선택자마다, 메모리 — 단일 워커). 주기 점검이 쓰는 중인 모델에 호출을 끼워 넣지 않으려고 본다
_in_flight: Counter[str] = Counter()


def is_model_busy(selector: str) -> bool:
    """이 모델로 나간 호출이 아직 답을 기다리는가 — 주기 점검(app.ai_health)은 그런 모델을 건너뛴다(사용자 결정 2026-12-16)."""
    return _in_flight[selector] > 0


async def record_ai_usage(
    *,
    login_id: str,
    feature: str,
    model: str,
    prompt_tokens: int | None,
    completion_tokens: int | None,
    ok: bool,
    latency_ms: int | None = None,
) -> None:
    """사용량 한 행을 자기 짧은 세션으로 남기고 커밋한다.

    호출자의 세션과 따로 열고 닫는다 — 느린 AI 호출 동안 요청 세션(DB 연결)을 붙들지 않게 하려는 분리이고,
    호출자의 미커밋 변경은 이 커밋에 딸려 가지 않는다. 행에는 누가·무슨 기능·요청 모델 선택자·토큰만 담는다.
    """
    async with SessionLocal() as session:
        session.add(
            AiUsageEvent(
                login_id=login_id,
                feature=feature,
                model=model,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                ok=ok,
                latency_ms=latency_ms,
            )
        )
        await session.commit()


async def call_ai_recorded(
    *,
    login_id: str,
    feature: str,
    messages: list[dict],
    model: str | None = None,
    reasoning: AiReasoning | None = None,
    max_tokens: int | None = None,
    timeout_seconds: float | None = None,
    wait_seconds: float | None = None,
) -> AiReply:
    """call_ai 호출 결과를 사용량 행으로 남긴다. AI 호출이 실패하면 ok=False 행을 남긴 뒤 예외를 다시 던진다.

    DB 세션을 받지 않는다 — 호출 동안 연결을 잡지 않고, 기록은 `record_ai_usage`가 호출 뒤에 따로 연다.
    프롬프트와 답변은 저장하지 않는다.
    """
    selector = model or _read_default_selector()  # 행에는 푼 선택자 — 모델 상태가 이 칸으로 센다
    started = time.perf_counter()
    _in_flight[selector] += 1
    try:
        reply = await call_ai(
            messages, model, reasoning=reasoning, max_tokens=max_tokens, timeout_seconds=timeout_seconds, wait_seconds=wait_seconds
        )
    except Exception:
        await _record_failure(login_id=login_id, feature=feature, model=selector)
        raise
    finally:
        _in_flight[selector] -= 1
    # 성공 쪽 기록 실패는 삼키지 않는다 — DB가 죽었는데 계량이 조용히 빠지면 안 된다
    await record_ai_usage(
        login_id=login_id,
        feature=feature,
        model=selector,
        prompt_tokens=reply.prompt_tokens,
        completion_tokens=reply.completion_tokens,
        ok=True,
        latency_ms=round((time.perf_counter() - started) * 1000),
    )
    return reply


def _read_default_selector() -> str:
    """설정이 깨졌으면 빈 값 — 호출이 같은 ValueError로 실패하고 그 실패 행이 남는다."""
    try:
        return get_default_selector()
    except ValueError:
        return ""


async def call_embeddings_recorded(
    *, login_id: str, feature: str, texts: list[str], timeout_seconds: float | None = None, is_background: bool = False
) -> EmbedReply:
    """call_embeddings 호출 결과를 사용량 행으로 남긴다 — 채팅의 call_ai_recorded와 같은 약속(세션 없음 · 원문 없음 · 실패도 한 행)."""
    try:
        reply = await call_embeddings(texts, timeout_seconds=timeout_seconds, is_background=is_background)
    except Exception:
        await _record_failure(login_id=login_id, feature=feature, model=settings.embed_model)
        raise
    await record_ai_usage(
        login_id=login_id, feature=feature, model=settings.embed_model,
        prompt_tokens=reply.prompt_tokens, completion_tokens=None, ok=True,
    )
    return reply


async def _record_failure(*, login_id: str, feature: str, model: str | None) -> None:
    """실패 행을 남긴다. 기록이 실패해도 원래 AI 오류를 가리지 않도록 로그만 남긴다.

    로그에는 예외 클래스 이름만 쓴다 — 메시지·트레이스백에는 값이 실릴 수 있다.
    """
    try:
        await record_ai_usage(
            login_id=login_id,
            feature=feature,
            model=model or "",
            prompt_tokens=None,
            completion_tokens=None,
            ok=False,
        )
    except Exception as exc:  # noqa: BLE001 -- 계량 실패가 원래 오류(502 등)를 바꾸지 않는다
        logger.warning("AI usage event insert failed (failure path): %s", type(exc).__name__)
