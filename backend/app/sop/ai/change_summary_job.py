"""작업 종류 change_summary — 카드(Excel 행) 하나의 Change summary 글 여섯(세 스타일 × en · ko)과 사유 제안을 한 번에 묻는다. load(세션) →
compute(세션 없음) → apply(제안 행만 쓴다). 매핑에는 쓰지 않는다(G9) — 사람이 눌러야 들어간다. 프롬프트 · 응답 원문은 로그에 남기지 않는다(G10).
"""

from collections.abc import Mapping
from dataclasses import dataclass, field

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import CallPlan
from app.sop.ai.constants import AI_JOB_TOTAL_SECONDS
from app.sop.ai.llm import build_messages, call_llm, ensure_llm_enabled, list_tried, note_job_answer, resolve_job_plan
from app.sop.ai.runner import AiCallFailed
from app.sop.ai.summary_rules import SummaryResult, build_prompts, build_summary_payload, parse_summary_reply
from app.sop.change_summary_ai import ENTERED_KEY, SummaryQuestion, find_question
from app.sop.models import AiJob, Bundle, ChangeSummarySuggestion

CHANGE_SUMMARY_FEATURE = "change_summary"  # 사용량 표(ai_usage_events)의 기능 이름


@dataclass(frozen=True)
class SummaryLoaded:
    login_id: str
    question: SummaryQuestion
    plan: CallPlan  # 부를 모델의 차례(app.ai_models)
    entered: Mapping[str, str] = field(default_factory=dict)  # 청할 때 이 행에 이미 쓰여 있던 글(저장 전 글도)


@dataclass(frozen=True)
class SummaryAnswer:
    """compute의 답 — 제안과 실제로 답한 모델(넘겼으면 넘긴 모델도)."""

    result: SummaryResult
    model: str
    switched_from: str = ""


def _drop_entered(job: AiJob) -> None:
    """다 쓴 글을 작업 행에서 지운다 — 저장하지 않은 글이 작업 기록 · 백업에 남지 않게(어느 칸을 참고했는지는 남는다). 실패한 작업은 Retry가
    베끼므로 둔다."""
    if ENTERED_KEY in job.payload:
        job.payload = {key: value for key, value in job.payload.items() if key != ENTERED_KEY}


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
            _drop_entered(job)
            return None
        plan = await resolve_job_plan(session, job, CHANGE_SUMMARY_FEATURE)
        return SummaryLoaded(login_id=job.requested_by, question=question, plan=plan, entered=job.payload.get(ENTERED_KEY) or {})

    async def compute(self, job: AiJob, loaded: object) -> SummaryAnswer:
        if not isinstance(loaded, SummaryLoaded):
            raise TypeError("change_summary compute expects SummaryLoaded")
        question = loaded.question
        ensure_llm_enabled()
        payload = build_summary_payload(
            asis=question.asis, section=question.section, tobe=question.tobe, candidates=question.candidates, examples=question.examples,
            entered=loaded.entered,
        )
        reply = await call_llm(
            login_id=loaded.login_id, feature=CHANGE_SUMMARY_FEATURE,
            messages=build_messages(build_prompts(is_added=question.is_added, is_same=question.is_same, entered=loaded.entered), payload),
            reasoning="low", plan=loaded.plan, total_seconds=AI_JOB_TOTAL_SECONDS,
        )
        result = parse_summary_reply(reply.content, question.candidates, [question.asis, question.tobe, question.section])
        if result is None:
            raise AiCallFailed("invalid_reply", list_tried(reply))
        return SummaryAnswer(result=result, model=reply.model, switched_from=reply.switched_from)

    async def apply(self, session: AsyncSession, job: AiJob, loaded: object, computed: object) -> str:
        """제안 한 행(같은 물음의 앞 제안은 지운다) — 그사이 글이 바뀌었으면 쓰지 않는다."""
        if not isinstance(loaded, SummaryLoaded) or not isinstance(computed, SummaryAnswer):
            raise TypeError("change_summary apply expects SummaryLoaded and SummaryAnswer")
        _drop_entered(job)
        if await self._load_question(session, job) is None:
            return "stale"
        note_job_answer(job, computed.model, computed.switched_from)
        result = computed.result
        input_hash = loaded.question.input_hash
        await session.execute(delete(ChangeSummarySuggestion).where(
            ChangeSummarySuggestion.bundle_id == job.bundle_id, ChangeSummarySuggestion.input_hash == input_hash,
        ))
        session.add(ChangeSummarySuggestion(
            bundle_id=job.bundle_id, input_hash=input_hash, job_id=job.id, texts=result.texts, kinds=result.kinds,
            justification_pick=result.justification, number_flags=result.number_flags, examples=list(loaded.question.examples),
            match=result.match, model=computed.model, switched_from=computed.switched_from,
        ))
        return "done"
