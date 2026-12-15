"""설명서 채팅 API — 질문에 맞는 설명서 절을 고르고 사내 모델의 짧은 답과 절 링크를 돌려준다(api-contract.md 7.8). 질문 · 답은 저장하지 않는다."""

import logging
from typing import Annotated, Literal, Self

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import CallPlan
from app.auth import get_current_user
from app.db import get_session
from app.manual_chat import (
    MANUAL_CHAT_FEATURE,
    MAX_QUESTION_CHARS,
    MAX_SITUATION_CHARS,
    MAX_SITUATION_LABEL_CHARS,
    MAX_SITUATION_LINE_CHARS,
    MAX_SITUATION_LINES,
    SITUATION_SECTIONS,
    ask_manual,
    list_picked_sections,
    pick_pieces,
)
from app.settings import settings
from app.sop.ai.llm import resolve_call_plan
from app.sop.ai.runner import AiCallFailed
from app.sop.membership import ensure_active_account
from app.sop.schemas import NO_NUL, AiModelSelector

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/manual", tags=["manual"])


# 한 줄 글만 — 줄바꿈 · 제어 문자는 받지 않는다(화면이 빈칸으로 바꿔 보낸다)
_ONE_LINE = r"^[^\x00-\x1f\x7f]+$"


class SituationLineIn(BaseModel):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_SITUATION_LABEL_CHARS, pattern=_ONE_LINE)]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_SITUATION_LINE_CHARS, pattern=_ONE_LINE)]


class SituationIn(BaseModel):
    """지금 화면의 상황 — 화면이 사람에게 보인 글 줄 그대로와, 절 고르기에 쓰는 부호. 데이터로만 싣고 저장 · 로그하지 않는다."""

    lines: Annotated[list[SituationLineIn], Field(min_length=1, max_length=MAX_SITUATION_LINES)]
    codes: Annotated[list[str], Field(max_length=len(SITUATION_SECTIONS))] = []

    @field_validator("codes")
    @classmethod
    def _check_codes(cls, codes: list[str]) -> list[str]:
        if any(code not in SITUATION_SECTIONS for code in codes):
            raise ValueError("unknown situation code")
        return list(dict.fromkeys(codes))

    @model_validator(mode="after")
    def _check_total(self) -> Self:
        if sum(len(line.label) + len(line.text) for line in self.lines) > MAX_SITUATION_CHARS:
            raise ValueError(f"situation is longer than {MAX_SITUATION_CHARS} characters")
        return self


class ManualAskIn(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUESTION_CHARS), NO_NUL]
    # 지금 화면의 설명서 절(getManualHref의 #id) — 질문과 함께 하나 더 싣는다. 모르는 id는 그냥 빠진다
    screen: Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")] | None = None
    situation: SituationIn | None = None  # 사람이 "지금 화면 함께 보내기"를 끄면 없다
    model: AiModelSelector | None = None  # 사람이 고른 모델 — 없으면 기능의 모델(관리자 지정 · 기본)


class ManualSectionOut(BaseModel):
    id: str  # /manual#id
    title: str


class ManualAnswerOut(BaseModel):
    # ok: 답이 있다 · off: AI 꺼짐(절 링크만) · failed: 호출 실패나 읽을 수 없는 답(절 링크만, failure에 코드) · no_match: 맞는 절이 없어 묻지 않았다
    ai: Literal["ok", "off", "failed", "no_match"]
    answer: str | None
    model: str | None  # 실제로 답한 모델(선택자) — 실패했으면 마지막으로 불러 본 모델
    switched_from: str | None = None  # 먼저 불렀지만 답하지 못해(또는 고른 모델이 꺼져 있어) model이 대신 답했다 — 넘기지 않았으면 null
    failure: str | None = None  # timeout · server_error · connection · client_error · config · no_model · bad_reply
    tried: list[str] = []  # 실패했을 때 차례로 불러 본 모델(모두 답하지 않았다)
    sections: list[ManualSectionOut]  # 실은 절 — 질문에 맞는 차례, 지금 화면의 절은 끝에
    cited: list[str] = []  # sections 가운데 답이 기댄 절 id(모델이 말한 차례) — 비면 화면은 sections를 "관련 절"로 보인다


@router.post("/ask", response_model=ManualAnswerOut)
async def post_manual_ask(
    body: ManualAskIn,
    login_id: str = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> ManualAnswerOut:
    """설명서는 모든 사람의 것이라 권한은 로그인만. 고른 모델이 꺼졌으면 거절하지 않고 차례의 다음 모델이 답한다(switched_from에 남는다)."""
    await ensure_active_account(session, login_id)
    plan: CallPlan | None = None
    failure: str | None = None
    if settings.ai_enabled:
        try:
            plan = await resolve_call_plan(session, MANUAL_CHAT_FEATURE, body.model)
        except AiCallFailed as exc:  # 켜진 모델 없음(no_model) · 설정 오류(config)
            failure = exc.code
    await session.close()  # 아래 임베딩 · AI 호출 동안 연결을 잡지 않는다

    try:
        pieces = await pick_pieces(body.question, body.screen, login_id, body.situation.codes if body.situation else ())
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
    if failure is not None or plan is None:
        return ManualAnswerOut(ai="failed", answer=None, model=None, failure=failure or "config", sections=links)
    try:
        situation = [(line.label, line.text) for line in body.situation.lines] if body.situation else []
        reply = await ask_manual(body.question, pieces, login_id=login_id, plan=plan, situation=situation)
    except AiCallFailed as exc:
        tried = list(exc.tried)
        return ManualAnswerOut(ai="failed", answer=None, model=tried[-1] if tried else plan.models[0], failure=exc.code, sections=links, tried=tried)
    return ManualAnswerOut(
        ai="ok", answer=reply.answer, model=reply.model, switched_from=reply.switched_from or None, sections=links, cited=reply.cited,
    )
