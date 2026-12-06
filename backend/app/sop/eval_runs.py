"""추천 점검(N13-R8) — 확정 매핑이 있는 묶음(씨앗 포함)을 골라 섹션 추천이 얼마나 맞히는지 숫자로만 남긴다. 커밋은 라우터가 한다.

글자 겹침 칸은 recommend.evaluate_bundle을 바로 셈하고, AI 칸은 AI 보조 순위가 켜져 있을 때 rank_eval 작업으로 뒤에서 돈다(묶음마다
EVAL_MAX_GROUPS개 고정 표본, 상단 바에 진행이 보인다). 결과는 eval_runs에 숫자만 — 글 · 마디 id는 남기지 않는다. 채택률은 그 묶음 매핑의
origin 수(ai · recommended · human · seed)다.
"""

import random
from collections import Counter
from collections.abc import Collection, Sequence
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.routers.admin import KstDatetime
from app.sop.ai.jobs import enqueue_group_jobs
from app.sop.ai.rank_eval_job import EVAL_RUN_KEY
from app.sop.ai.runner import is_section_rank_on
from app.sop.constants import (
    AI_ACTIVE_STATUSES,
    AI_KIND_RANK_EVAL,
    AI_PRIORITY_EVAL,
    EVAL_KIND_AI,
    EVAL_KIND_TEXT,
    MAPPING_ORIGINS,
)
from app.sop.bundles import list_visible_bundle_ids
from app.sop.errors import raise_rule
from app.sop.models import AiJob, Bundle, EvalRun, Mapping, generate_request_id
from app.sop.recommend import evaluate_bundle, list_eval_groups

EVAL_MAX_GROUPS = 200  # 묶음 하나의 AI 칸 표본 수 — 사내 모델 호출 수를 막는다(작업 하나 10묶음 → 20번) [D]
EVAL_SAMPLE_SEED = 13  # 표본의 고정 seed — 같은 묶음은 같은 표본이라 지난 실행과 견줄 수 있다. 바꾸면 지난 숫자와 견줄 수 없다
MAX_EVAL_BUNDLES = 50  # 한 번에 고르는 묶음 수 상한 — 글자 겹침 칸은 요청 안에서 바로 센다
RUNS_PER_KIND = 2  # 응답에 싣는 종류마다의 실행 수 — 지금 것과 지난 것

Id = Annotated[int, Field(ge=1, le=2_147_483_647)]


class EvalRunIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    bundle_ids: Annotated[list[Id], Field(min_length=1, max_length=MAX_EVAL_BUNDLES)]


class EvalRunOut(BaseModel):
    id: int
    kind: str  # text | ai
    n: int
    top1: int
    top3: int
    doc1: int
    started_at: KstDatetime
    finished_at: KstDatetime | None
    run_by: str
    # done · running(AI 덩이가 아직 돈다) · incomplete(끝나지 못하고 도는 덩이도 없다 — 실패한 덩이가 있었다)
    state: Literal["done", "running", "incomplete"]


class OriginCountsOut(BaseModel):
    human: int = 0
    recommended: int = 0
    ai: int = 0
    seed: int = 0


class EvalBundleOut(BaseModel):
    id: int
    code: str
    title: str
    is_seed: bool
    n_mappings: int
    origins: OriginCountsOut
    text_runs: list[EvalRunOut]  # 최근 것부터 RUNS_PER_KIND개
    ai_runs: list[EvalRunOut]


class EvalListOut(BaseModel):
    ai_enabled: bool  # AI 보조 순위가 켜져 있나 — 꺼져 있으면 Run이 AI 칸을 돌리지 않는다
    bundles: list[EvalBundleOut]


def sample_eval_groups(group_ids: Collection[int], *, limit: int = EVAL_MAX_GROUPS, seed: int = EVAL_SAMPLE_SEED) -> list[int]:
    """AI 칸의 표본 — limit개 이하면 전부, 넘으면 고정 seed로 무작위 limit개(차례대로). 같은 입력이면 늘 같은 표본이다."""
    ordered = sorted(set(group_ids))
    if len(ordered) <= limit:
        return ordered
    return sorted(random.Random(seed).sample(ordered, limit))  # noqa: S311 -- 보안이 아니라 재현되는 표본


async def _load_active_runs(session: AsyncSession) -> set[int]:
    """아직 덩이가 대기 · 실행 중인 AI 점검 행 id — 점검 id는 작업 payload(JSON)라 읽은 뒤 가린다.
    AI 보조 순위가 꺼져 있으면 실행기가 돌지 않아 대기 덩이가 끝나지 않는다 — 돌고 있다고 하지 않는다(다시 켜면 이어 돈다)."""
    if not is_section_rank_on():
        return set()
    rows = await session.execute(
        select(AiJob.payload).where(AiJob.kind == AI_KIND_RANK_EVAL, AiJob.status.in_(AI_ACTIVE_STATUSES))
    )
    return {int(payload[EVAL_RUN_KEY]) for (payload,) in rows if payload and EVAL_RUN_KEY in payload}


def _build_run_out(run: EvalRun, active: Collection[int]) -> EvalRunOut:
    state: Literal["done", "running", "incomplete"] = (
        "done" if run.finished_at is not None else "running" if run.id in active else "incomplete"
    )
    return EvalRunOut(
        id=run.id, kind=run.kind, n=run.n, top1=run.top1, top3=run.top3, doc1=run.doc1, started_at=run.started_at,
        finished_at=run.finished_at, run_by=run.run_by, state=state,
    )


async def _count_origins(session: AsyncSession) -> dict[int, Counter[str]]:
    counts: dict[int, Counter[str]] = {}
    for bundle_id, origin, n in await session.execute(
        select(Mapping.bundle_id, Mapping.origin, func.count()).group_by(Mapping.bundle_id, Mapping.origin)
    ):
        counts.setdefault(bundle_id, Counter())[origin] = n
    return counts


async def _load_checkable_ids(session: AsyncSession, login_id: str) -> set[int]:
    """점검할 수 있는 묶음 — 씨앗 묶음 전부와 부른 사람이 여는 묶음(묶음 목록과 같은 규칙 bundles.list_visible_bundle_ids — 구성원이거나
    `bundle.admin`). `reference.manage`만으로 남의 묶음 제목 · 숫자를 보지 않게 한다. AI 칸의 예시는 그대로 모든 묶음에서 온다(U15, 모델에만)."""
    seeds = set(await session.scalars(select(Bundle.id).where(Bundle.is_seed.is_(True))))
    return seeds | await list_visible_bundle_ids(session, login_id)


async def list_eval_bundles(session: AsyncSession, *, login_id: str) -> EvalListOut:
    """확정 매핑이 있는 묶음 가운데 점검할 수 있는 것(_load_checkable_ids) — 채택률 재료(origin 수)와 종류마다 최근 실행. 최근에 고친 묶음부터."""
    allowed = await _load_checkable_ids(session, login_id)
    origins = {bundle_id: counts for bundle_id, counts in (await _count_origins(session)).items() if bundle_id in allowed}
    bundles: Sequence[Bundle] = list(await session.scalars(
        select(Bundle).where(Bundle.id.in_(list(origins))).order_by(Bundle.updated_at.desc(), Bundle.id.desc())
    )) if origins else []
    runs: dict[tuple[int, str], list[EvalRun]] = {}
    if bundles:
        for run in await session.scalars(
            select(EvalRun).where(EvalRun.bundle_id.in_([bundle.id for bundle in bundles])).order_by(EvalRun.id.desc())
        ):
            found = runs.setdefault((run.bundle_id, run.kind), [])
            if len(found) < RUNS_PER_KIND:
                found.append(run)
    active = await _load_active_runs(session)
    return EvalListOut(
        ai_enabled=is_section_rank_on(),
        bundles=[
            EvalBundleOut(
                id=bundle.id, code=bundle.code, title=bundle.title, is_seed=bundle.is_seed,
                n_mappings=sum(origins[bundle.id].values()),
                origins=OriginCountsOut(**{origin: origins[bundle.id][origin] for origin in MAPPING_ORIGINS}),
                text_runs=[_build_run_out(run, active) for run in runs.get((bundle.id, EVAL_KIND_TEXT), [])],
                ai_runs=[_build_run_out(run, active) for run in runs.get((bundle.id, EVAL_KIND_AI), [])],
            )
            for bundle in bundles
        ],
    )


async def run_eval(session: AsyncSession, body: EvalRunIn, *, actor: str) -> EvalListOut:
    """고른 묶음마다 글자 겹침 칸을 바로 세어 남기고, AI가 켜져 있으면 AI 칸을 rank_eval 작업으로 쌓는다 — 점검 순위(AI_PRIORITY_EVAL,
    사람의 섹션 순위 작업이 미리 돌리기까지 모두 먼저)이고, 점검 한 번은 묶음이 여럿이어도 요청(request_id) 하나다(상단 바 한 줄).
    확정 매핑이 없거나 점검할 수 없는(씨앗도 아니고 부른 사람이 열지 못하는) 묶음 id가 있으면 422
    eval_bundle_unavailable — 있는지 없는지를 가리지 않는다."""
    wanted = list(dict.fromkeys(body.bundle_ids))
    allowed = await _load_checkable_ids(session, actor)
    with_mappings = set(await session.scalars(select(Mapping.bundle_id).where(Mapping.bundle_id.in_(wanted)).distinct()))
    missing = [bundle_id for bundle_id in wanted if bundle_id not in with_mappings or bundle_id not in allowed]
    if missing:
        raise_rule(422, "eval_bundle_unavailable", bundle_ids=missing[:10])
    use_ai = is_section_rank_on()
    request_id = generate_request_id()
    for bundle_id in wanted:
        started = now()
        counts = await evaluate_bundle(session, bundle_id)
        session.add(EvalRun(bundle_id=bundle_id, kind=EVAL_KIND_TEXT, started_at=started, finished_at=now(), run_by=actor, **counts))
        if not use_ai:
            continue
        groups = sample_eval_groups(await list_eval_groups(session, bundle_id))
        run = EvalRun(bundle_id=bundle_id, kind=EVAL_KIND_AI, started_at=now(), finished_at=None if groups else now(), run_by=actor)
        session.add(run)
        await session.flush()
        if groups:
            enqueue_group_jobs(
                session, bundle_id=bundle_id, kind=AI_KIND_RANK_EVAL, requested_by=actor, first=[], rest=groups,
                payload={EVAL_RUN_KEY: run.id}, rest_priority=AI_PRIORITY_EVAL, request_id=request_id,
            )
    await session.flush()
    return await list_eval_bundles(session, login_id=actor)
