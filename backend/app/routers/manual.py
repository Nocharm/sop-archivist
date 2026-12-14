"""설명서 채팅 API — 질문에 맞는 설명서 절을 고르고 사내 모델의 짧은 답과 절 링크를 돌려준다(api-contract.md 7.8). 질문 · 답은 저장하지 않는다."""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, StringConstraints
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import ensure_requested_model
from app.auth import get_current_user
from app.db import get_session
from app.manual_chat import MANUAL_CHAT_FEATURE, MAX_QUESTION_CHARS, ask_manual, list_picked_sections, pick_pieces
from app.settings import settings
from app.sop.ai.llm import resolve_call_model
from app.sop.ai.runner import AiCallFailed
from app.sop.membership import ensure_active_account
from app.sop.schemas import NO_NUL, AiModelSelector

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/manual", tags=["manual"])


class ManualAskIn(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUESTION_CHARS), NO_NUL]
    # 지금 화면의 설명서 절(getManualHref의 #id) — 질문과 함께 하나 더 싣는다. 모르는 id는 그냥 빠진다
    screen: Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")] | None = None
    model: AiModelSelector | None = None  # 사람이 고른 모델 — 없으면 기능의 모델(관리자 지정 · 기본)


class ManualSectionOut(BaseModel):
    id: str  # /manual#id
    title: str


class ManualAnswerOut(BaseModel):
    # ok: 답이 있다 · off: AI 꺼짐(절 링크만) · failed: 호출 실패나 읽을 수 없는 답(절 링크만, failure에 코드) · no_match: 맞는 절이 없어 묻지 않았다
    ai: Literal["ok", "off", "failed", "no_match"]
    answer: str | None
    model: str | None  # 답한 모델(선택자)
    failure: str | None = None  # timeout · server_error · connection · client_error · config · bad_reply
    sections: list[ManualSectionOut]  # 실은 절 — 질문에 맞는 차례, 지금 화면의 절은 끝에
    cited: list[str] = []  # sections 가운데 답이 기댄 절 id(모델이 말한 차례) — 비면 화면은 sections를 "관련 절"로 보인다


@router.post("/ask", response_model=ManualAnswerOut)
async def post_manual_ask(
    body: ManualAskIn,
    login_id: str = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> ManualAnswerOut:
    """설명서는 모든 사람의 것이라 권한은 로그인만. 고른 모델이 꺼졌으면 rule.ai_model_unavailable(422)."""
    await ensure_active_account(session, login_id)
    call_model: str | None = None
    failure: str | None = None
    if settings.ai_enabled:
        await ensure_requested_model(session, MANUAL_CHAT_FEATURE, body.model)
        try:
            call_model = await resolve_call_model(session, MANUAL_CHAT_FEATURE, body.model)
        except AiCallFailed as exc:
            failure = exc.code
    await session.close()  # 아래 임베딩 · AI 호출 동안 연결을 잡지 않는다

    try:
        pieces = await pick_pieces(body.question, body.screen, login_id)
    except FileNotFoundError as exc:
        logger.error("manual chat: user manual not found (APP_MANUAL_DIR)")
        raise HTTPException(status_code=503, detail="user manual not found") from exc
    sections = list_picked_sections(pieces)
    links = [ManualSectionOut(id=section.id, title=section.title) for section in sections]
    # 맞는 절이 없으면 AI가 꺼졌어도 no_match — off · failed 문구는 "이 절이 도움이 될 수 있습니다:"로 끝나 링크 없이 비었다(v2.5.x 검토 N2)
    if not sections:
        return ManualAnswerOut(ai="no_match", answer=None, model=None, sections=[])
    if not settings.ai_enabled:
        return ManualAnswerOut(ai="off", answer=None, model=None, sections=links)
    if failure is not None or call_model is None:
        return ManualAnswerOut(ai="failed", answer=None, model=None, failure=failure or "config", sections=links)
    try:
        reply = await ask_manual(body.question, pieces, login_id=login_id, model=call_model)
    except AiCallFailed as exc:
        return ManualAnswerOut(ai="failed", answer=None, model=call_model, failure=exc.code, sections=links)
    if reply is None:
        return ManualAnswerOut(ai="failed", answer=None, model=call_model, failure="bad_reply", sections=links)
    return ManualAnswerOut(ai="ok", answer=reply.answer, model=call_model, sections=links, cited=reply.cited)
