"""작업 종류 change_summary — 카드(Excel 행) 하나의 Change summary 글 여섯(세 스타일 × en · ko)과 사유 제안을 한 번에 묻는다. load(세션) →
compute(세션 없음) → apply(제안 행만 쓴다). 매핑에는 쓰지 않는다(G9) — 사람이 눌러야 들어간다. 프롬프트 · 응답 원문은 로그에 남기지 않는다(G10).
"""

from dataclasses import dataclass

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.ai.llm import build_messages, call_llm, ensure_llm_enabled, resolve_call_model
from app.sop.ai.runner import AiCallFailed
from app.sop.ai.summary_rules import ADDED_PROMPTS, PROMPTS, SummaryResult, build_summary_payload, parse_summary_reply
from app.sop.change_summary_ai import SummaryQuestion, find_question
from app.sop.models import AiJob, Bundle, ChangeSummarySuggestion

CHANGE_SUMMARY_FEATURE = "change_summary"  # 사용량 표(ai_usage_events)의 기능 이름


@dataclass(frozen=True)
class SummaryLoaded:
    login_id: str
    question: SummaryQuestion
    model: str  # 부를 모델 선택자(app.ai_models)


class ChangeSummaryHandler:
    async def _load_question(self, session: AsyncSession, job: AiJob) -> SummaryQuestion | None:
        """지금의 물음 — 요청한 때와 글이 달라졌으면 None."""
        bundle = await session.get(Bundle, job.bundle_id)
        if bundle is None:
            return None
        question = await find_question(session, bundle, int(job.payload["mapping_id"]))
        return question if question is not None and question.input_hash == job.payload["input_hash"] else None

    async def load(self, session: AsyncSession, job: AiJob) -> SummaryLoaded | None:
        question = await self._load_question(session, job)
        if question is None:
            return None
        model = await resolve_call_model(session, CHANGE_SUMMARY_FEATURE, (job.payload or {}).get("model"))
        return SummaryLoaded(login_id=job.requested_by, question=question, model=model)

    async def compute(self, job: AiJob, loaded: object) -> SummaryResult:
        if not isinstance(loaded, SummaryLoaded):
            raise TypeError("change_summary compute expects SummaryLoaded")
        question = loaded.question
        ensure_llm_enabled()
        payload = build_summary_payload(
            asis=question.asis, section=question.section, tobe=question.tobe, candidates=question.candidates, examples=question.examples,
        )
        reply = await call_llm(
            login_id=loaded.login_id, feature=CHANGE_SUMMARY_FEATURE, messages=build_messages(ADDED_PROMPTS if question.is_added else PROMPTS, payload),
            reasoning="low", model=loaded.model,
        )
        result = parse_summary_reply(reply.content, question.candidates, [question.asis, question.tobe, question.section])
        if result is None:
            raise AiCallFailed("invalid_reply")
        return result

    async def apply(self, session: AsyncSession, job: AiJob, loaded: object, computed: object) -> str:
        """제안 한 행(같은 물음의 앞 제안은 지운다) — 그사이 글이 바뀌었으면 쓰지 않는다."""
        if not isinstance(loaded, SummaryLoaded) or not isinstance(computed, SummaryResult):
            raise TypeError("change_summary apply expects SummaryLoaded and SummaryResult")
        if await self._load_question(session, job) is None:
            return "stale"
        input_hash = loaded.question.input_hash
        await session.execute(delete(ChangeSummarySuggestion).where(
            ChangeSummarySuggestion.bundle_id == job.bundle_id, ChangeSummarySuggestion.input_hash == input_hash,
        ))
        session.add(ChangeSummarySuggestion(
            bundle_id=job.bundle_id, input_hash=input_hash, job_id=job.id, texts=computed.texts, kinds=computed.kinds,
            justification_pick=computed.justification, number_flags=computed.number_flags, examples=list(loaded.question.examples),
            model=loaded.model,
        ))
        return "done"
