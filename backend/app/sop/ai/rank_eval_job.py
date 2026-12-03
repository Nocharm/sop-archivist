"""작업 종류 rank_eval(N13-R8) — 추천 점검의 AI 칸. 확정 매핑이 있는 묶음의 표본 번호 묶음(덩이 하나에 10개까지)을 섹션 순위
(section_rank)와 같은 프롬프트로 사내 모델에 묻고, 답을 글자 겹침 후보와 합쳐 맞음 수만 센다. load(세션) → compute(세션 없음, AI 호출)
→ apply(묶음 잠금, 점검 숫자만 쓴다).

예시는 그 묶음 것을 묶음째 뺀다(recommend.load_eval_rank_inputs — 자기 답 보기 금지). 매핑 · 제안 행에는 쓰지 않고 eval_runs의 숫자만
더한다(G9). 덩이마다 숫자를 더하고, 같은 점검의 다른 덩이가 모두 done이면 끝난 때를 채운다(실패한 덩이가 있으면 비워 둔다 — incomplete). 프롬프트 · 응답 원문은 로그에 남기지
않는다(G10).
"""

from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.ai.rank_rules import RankResult, build_rank_payload
from app.sop.ai.section_rank_job import ask_section_rank, collect_examples, load_prompt_groups
from app.sop.constants import AI_KIND_RANK_EVAL
from app.sop.models import AiJob, Bundle, EvalRun
from app.sop.recommend import evaluate_bundle, load_eval_rank_inputs

RANK_EVAL_FEATURE = "rank_eval"  # 사용량 표(ai_usage_events)의 기능 이름
EVAL_RUN_KEY = "eval_run_id"  # 작업 payload의 점검 행 id


@dataclass(frozen=True)
class EvalLoaded:
    """load가 읽은 것 — compute는 이것만 본다(세션 없음)."""

    login_id: str
    eval_run_id: int
    group_ids: tuple[int, ...]
    request: Mapping[int, tuple[int, ...]]
    payload: Mapping[str, object]


async def _can_finish(session: AsyncSession, job: AiJob, eval_run_id: int) -> bool:
    """이 덩이가 그 점검을 끝내는가 — 같은 점검의 다른 덩이가 모두 done일 때만(대기 · 실행 중이 남았으면 아직, failed · stale ·
    cancelled가 있으면 n이 표본보다 작으니 끝난 때를 비워 incomplete로 둔다). 점검 id는 payload(JSON)라 읽은 뒤 가린다."""
    rows = await session.execute(
        select(AiJob.status, AiJob.payload).where(
            AiJob.bundle_id == job.bundle_id, AiJob.kind == AI_KIND_RANK_EVAL, AiJob.id != job.id,
        )
    )
    return all(status == "done" for status, payload in rows if (payload or {}).get(EVAL_RUN_KEY) == eval_run_id)


class RankEvalHandler:
    """N13-R8 AI 칸의 세 단계."""

    async def load(self, session: AsyncSession, job: AiJob) -> EvalLoaded | None:
        """덩이의 번호 묶음 · 후보 위 8 · 예시(그 묶음 것은 묶음째 뺌)를 읽는다. 묶음이나 점검 행이 지워졌으면 None(stale)."""
        bundle = await session.get(Bundle, job.bundle_id)
        eval_run_id = int((job.payload or {}).get(EVAL_RUN_KEY, 0))
        if bundle is None or await session.get(EvalRun, eval_run_id) is None:
            return None
        inputs = await load_eval_rank_inputs(session, bundle, list(job.group_ids))
        todo = [item for item in inputs if item.score_text and item.text_found]
        groups = await load_prompt_groups(session, bundle, todo)
        return EvalLoaded(
            login_id=job.requested_by, eval_run_id=eval_run_id, group_ids=tuple(int(group_id) for group_id in job.group_ids),
            request={group.id: tuple(candidate.id for candidate in group.candidates) for group in groups},
            payload=build_rank_payload(collect_examples(todo), groups),
        )

    async def compute(self, job: AiJob, loaded: object) -> dict[int, RankResult]:
        if not isinstance(loaded, EvalLoaded):
            raise TypeError("rank_eval compute expects EvalLoaded")
        return await ask_section_rank(loaded.login_id, RANK_EVAL_FEATURE, loaded.payload, loaded.request)

    async def apply(self, session: AsyncSession, job: AiJob, loaded: object, computed: object) -> str:
        """덩이의 맞음 수를 점검 행에 더한다(evaluate_bundle — 글자 겹침 칸과 같은 셈에 AI 순위를 합침). 마지막 덩이면 끝난 때를 채운다."""
        if not isinstance(loaded, EvalLoaded) or not isinstance(computed, dict):
            raise TypeError("rank_eval apply expects EvalLoaded and a result dict")
        run = await session.get(EvalRun, loaded.eval_run_id)
        if run is None:
            return "stale"
        rankings = {group_id: result.ranking for group_id, result in computed.items()}
        counts = await evaluate_bundle(session, job.bundle_id, use_ai=True, group_ids=loaded.group_ids, ai_rankings=rankings)
        run.n += counts["n"]
        run.top1 += counts["top1"]
        run.top3 += counts["top3"]
        run.doc1 += counts["doc1"]
        if await _can_finish(session, job, run.id):
            run.finished_at = now()
        return "done"
