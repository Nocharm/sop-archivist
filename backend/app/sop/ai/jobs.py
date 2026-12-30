"""AI 작업 큐의 DB 쪽 — 쌓기 · 순위 올리기 · 묶음의 작업 상태 읽기 · 상단 바 최근 요청. 실행은 runner가 하고, 커밋은 부른 쪽이 한다.

옛 v1 `app/sop/ai/jobs.py`(`git show v1-final:…`)의 꼴을 v3 대상(As-is 문단 id 목록)에 맞췄다. 로그를 남기지 않는다.
"""

from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import case, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import ModelUnavailable, has_usable_model, resolve_feature_model
from app.clock import now
from app.settings import settings
from app.sop.ai.constants import (
    AI_CLIENT_ERROR_WAITS,
    AI_FAILED_RETRY_SECONDS,
    AI_FALLOVER_CODES,
    CALLED_MODEL_KEY,
    SWITCHED_FROM_KEY,
    TRIED_MODELS_KEY,
)
from app.sop.ai.runner import is_section_rank_on
from app.sop.constants import (
    AI_ACTIVE_STATUSES,
    AI_KIND_CHANGE_SUMMARY,
    AI_KIND_SECTION_RANK,
    AI_PRIORITY_BACKGROUND,
    AI_PRIORITY_USER,
)
from app.sop.errors import raise_rule
from app.sop.models import AiJob, Bundle, BundleMember, generate_request_id

PARAGRAPHS_PER_JOB = 10  # 작업 하나의 As-is 문단 수(N12-R6) — 늘리면 프롬프트가 그만큼 길어진다
RECENT_HOURS = 24  # 상단 바 목록이 보이는 끝난 작업의 범위(시간)
MAX_RECENT_REQUESTS = 50  # 상단 바 목록의 요청 수 상한(최신 차례)
# 다시 해 볼 만한 실패 — 모델 · 서버 쪽 사정(켜진 모델을 차례로 다 불러 본 뒤다). client_error · invalid_reply · config · no_model은 같은 요청이
# 같은 결과를 받으니 넣지 않는다
RETRYABLE_ERRORS = AI_FALLOVER_CODES
RUN_NOTE_KEYS = frozenset({CALLED_MODEL_KEY, SWITCHED_FROM_KEY, TRIED_MODELS_KEY})  # 돌 때 적은 payload 열쇠 — 새 작업으로 베낄 때 뺀다


def iter_paragraph_chunks(paragraph_ids: Sequence[int], size: int = PARAGRAPHS_PER_JOB) -> Iterable[list[int]]:
    for start in range(0, len(paragraph_ids), size):
        yield list(paragraph_ids[start:start + size])


def enqueue_paragraph_jobs(
    session: AsyncSession,
    *,
    bundle_id: int,
    kind: str,
    requested_by: str,
    first: Sequence[int],
    rest: Sequence[int],
    payload: dict[str, object],
    request_id: str | None = None,
) -> list[AiJob]:
    """As-is 문단을 PARAGRAPHS_PER_JOB개씩 작업으로 쌓는다 — 한 요청은 한 request_id(여러 문단에 걸친 요청은 부른 쪽이 같은 값을 넘긴다).
    first(사람이 고른 문단이 든 덩이)는 사람 순위, rest는 미리 돌리기다.
    행만 더한다(id는 flush 뒤)."""
    request_id = request_id or generate_request_id()
    jobs = [
        AiJob(
            bundle_id=bundle_id, kind=kind, status="queued", paragraph_ids=chunk, payload=payload, requested_by=requested_by,
            request_id=request_id, priority=priority, background=priority != AI_PRIORITY_USER,
        )
        for ids, priority in ((first, AI_PRIORITY_USER), (rest, AI_PRIORITY_BACKGROUND))
        for chunk in iter_paragraph_chunks(ids)
    ]
    session.add_all(jobs)
    return jobs


@dataclass
class ParagraphJobState:
    """문단들의 작업 상태 — active는 대기 · 실행 중인 작업에 든 문단, recently_failed는 마지막으로 끝난 작업이 실패했고 아직
    기다릴 때인 문단(AI_FAILED_RETRY_SECONDS, 거절이 이어지면 AI_CLIENT_ERROR_WAITS), queued_background는 문단 → 그것이 든 대기 중 미리 돌리기 작업 id."""

    active: set[int] = field(default_factory=set)
    recently_failed: set[int] = field(default_factory=set)
    queued_background: dict[int, int] = field(default_factory=dict)


async def load_paragraph_job_state(
    session: AsyncSession, bundle_id: int, kind: str, paragraph_ids: Collection[int], *, line_key: str = "",
) -> ParagraphJobState:
    """그 문단들의 작업 상태 — paragraph_ids는 JSON 칸이라 읽은 뒤 가린다(대기 · 실행 중과 하루 안에 끝난 작업만 읽는다).
    line_key가 같은 작업만 본다 — 빈 값은 문단 전체 작업, 아니면 그 문단에서 고른 줄 묶음의 작업(payload의 line_key, 사용자 결정 2026-12-14).
    시각 견주기는 DB에서 한다(sqlite는 시간대 없는 값을 돌려준다)."""
    wanted = set(paragraph_ids)
    state = ParagraphJobState()
    if not wanted:
        return state
    asked_at = now()
    since = asked_at - timedelta(hours=RECENT_HOURS)
    waits = sorted({AI_FAILED_RETRY_SECONDS, *AI_CLIENT_ERROR_WAITS})
    rows = (await session.execute(
        select(
            AiJob.id, AiJob.status, AiJob.error, AiJob.paragraph_ids, AiJob.priority, AiJob.payload,
            *((AiJob.finished_at >= asked_at - timedelta(seconds=wait)).label(f"within_{wait}") for wait in waits),
        )
        .where(
            AiJob.bundle_id == bundle_id, AiJob.kind == kind,
            or_(AiJob.status.in_(AI_ACTIVE_STATUSES), AiJob.finished_at >= since),
        )
        .order_by(AiJob.id)
    )).all()
    last_finished: dict[int, bool] = {}  # 문단 → 마지막으로 끝난 작업이 실패했고 아직 기다릴 때인가
    refusals: dict[int, int] = {}  # 문단 → 이어진 거절(client_error) 수 — 다른 끝(답 · 다른 실패)이 끼면 0부터
    for row in rows:
        if (row.payload or {}).get("line_key", "") != line_key:
            continue
        mine = wanted.intersection(row.paragraph_ids or ())
        if row.status in AI_ACTIVE_STATUSES:
            state.active |= mine
            if row.status == "queued" and row.priority > AI_PRIORITY_USER:
                for paragraph_id in mine:
                    state.queued_background.setdefault(paragraph_id, row.id)
        else:
            for paragraph_id in mine:
                if row.status in ("done", "failed"):
                    refusals[paragraph_id] = refusals.get(paragraph_id, 0) + 1 if row.error == "client_error" else 0
                streak = refusals.get(paragraph_id, 0)
                wait = AI_CLIENT_ERROR_WAITS[min(streak, len(AI_CLIENT_ERROR_WAITS)) - 1] if streak else AI_FAILED_RETRY_SECONDS
                last_finished[paragraph_id] = row.status == "failed" and bool(getattr(row, f"within_{wait}"))  # id 차례라 마지막 것이 남는다
    state.recently_failed = {paragraph_id for paragraph_id, failed in last_finished.items() if failed and paragraph_id not in state.active}
    return state


async def cancel_queued_line_jobs(session: AsyncSession, bundle_id: int, kind: str, requested_by: str, *, keep_line_key: str) -> int:
    """그 사람이 이 묶음에 쌓아 둔, 아직 돌지 않은 고른 줄 작업(payload의 line_key)을 거둔다 — keep_line_key의 것은 남긴다. 줄 고름은 지금
    고른 것만 쓸모가 있어, 고름을 옮길 때마다 AI 작업이 쌓이지 않게 한 사람 · 한 묶음에 대기 하나로 둔다(거둔 줄은 다시 고르면 다시 쌓인다).
    다시 하기(retry_of — 사람이 AI 작업 목록에서 청했다)는 그대로 — 새 줄 고름이 말없이 거두면 Retry가 사라진다(v2.5.x 검토 L2)."""
    rows = (await session.execute(
        select(AiJob.id, AiJob.payload).where(
            AiJob.bundle_id == bundle_id, AiJob.kind == kind, AiJob.status == "queued", AiJob.requested_by == requested_by,
        )
    )).all()
    ids = [
        row.id for row in rows
        if (row.payload or {}).get("line_key", "") not in ("", keep_line_key) and "retry_of" not in (row.payload or {})
    ]
    if ids:
        await session.execute(update(AiJob).where(AiJob.id.in_(ids), AiJob.status == "queued").values(status="cancelled", finished_at=now()))
    return len(ids)


async def demote_other_focus_jobs(session: AsyncSession, bundle_id: int, kind: str, requested_by: str, *, focus_paragraph_id: int) -> int:
    """그 사람이 이 묶음에 사람 순위로 쌓아 둔 문단 전체 대기 작업 가운데 지금 고른 문단이 없는 것을 미리 돌리기 순위로 내린다 — 사람 순위는
    지금 보는 문단의 것 하나만(사용자 결정 2026-12-14). 문단을 훑으며 지나갈 때마다 올린 작업이 지금 보는 문단 앞을 막지 않게 한다(내린 작업은
    거두지 않고 미리 돌리기로 돈다). 고른 줄 작업(line_key — cancel_queued_line_jobs가 맡는다)과 다시 하기(retry_of — 사람이 청했다)는 그대로."""
    rows = (await session.execute(
        select(AiJob.id, AiJob.paragraph_ids, AiJob.payload).where(
            AiJob.bundle_id == bundle_id, AiJob.kind == kind, AiJob.status == "queued", AiJob.requested_by == requested_by,
            AiJob.priority == AI_PRIORITY_USER,
        )
    )).all()
    ids = [
        row.id for row in rows
        if focus_paragraph_id not in (row.paragraph_ids or ())
        and not (row.payload or {}).get("line_key") and "retry_of" not in (row.payload or {})
    ]
    if ids:
        await session.execute(
            update(AiJob)
            .where(AiJob.id.in_(ids), AiJob.status == "queued")
            .values(priority=AI_PRIORITY_BACKGROUND)
            .execution_options(synchronize_session=False)
        )
    return len(ids)


async def promote_jobs(session: AsyncSession, job_ids: Collection[int]) -> int:
    """대기 중인 미리 돌리기 작업을 사람 순위로 올린다 — 사람이 그 묶음을 골랐다. 그사이 꺼내 간 작업은 그대로 둔다."""
    if not job_ids:
        return 0
    result = await session.execute(
        update(AiJob)
        .where(AiJob.id.in_(list(job_ids)), AiJob.status == "queued")
        .values(priority=AI_PRIORITY_USER)
        .execution_options(synchronize_session=False)
    )
    return result.rowcount


# --- 앞에 선 작업 수 ---


@dataclass(frozen=True)
class QueuedJob:
    """대기 작업 하나 — 차례를 세는 데 쓰는 칸만."""

    id: int
    priority: int
    requested_by: str
    request_id: str


async def load_queued_jobs(session: AsyncSession) -> list[QueuedJob]:
    """대기 작업 전부(모든 묶음) — 차례는 묶음을 가리지 않는다. 밖으로는 수만 나간다."""
    rows = await session.execute(
        select(AiJob.id, AiJob.priority, AiJob.requested_by, AiJob.request_id).where(AiJob.status == "queued").order_by(AiJob.priority, AiJob.id)
    )
    return [QueuedJob(*row) for row in rows]


def count_ahead(queued: Sequence[QueuedJob], job: QueuedJob) -> int:
    """그 작업보다 먼저 꺼내질 대기 작업 수 — 실행기(claim_next_job)가 사람마다 번갈아 꺼내는 규칙에 맞춘 어림(그사이 새로 들어올 작업은 모른다):
    앞선 순위의 작업 + 같은 순위에서 그 사람의 앞 작업 k + 다른 사람마다 k + 1개까지."""
    before = sum(other.priority < job.priority for other in queued)
    same = [other for other in queued if other.priority == job.priority]
    mine = sum(other.requested_by == job.requested_by and other.id < job.id for other in same)
    others = Counter(other.requested_by for other in same if other.requested_by != job.requested_by)
    return before + mine + sum(min(count, mine + 1) for count in others.values())


async def count_job_ahead(session: AsyncSession, job: AiJob) -> int:
    return count_ahead(await load_queued_jobs(session), QueuedJob(job.id, job.priority, job.requested_by, job.request_id))


# --- 상단 바 최근 요청 ---


@dataclass
class RecentRequest:
    """요청 한 번의 작업들 — bundle_*는 대표 묶음(그 요청이 처음 쌓은 묶음), bundle_ids는 든 묶음 전부(추천 점검은 여럿일 수 있다)."""

    request_id: str
    bundle_id: int
    bundle_code: str
    bundle_title: str
    kind: str
    requested_by: str
    background: bool
    bundle_ids: set[int] = field(default_factory=set)
    counts: Counter[str] = field(default_factory=Counter)
    errors: Counter[str] = field(default_factory=Counter)
    paragraphs: int = 0
    created_at: datetime | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    ahead: int | None = None  # 그 요청의 첫 대기 작업보다 먼저 나갈 작업 수 — 대기 중인 것이 없으면 None
    model: str = ""  # 그 요청이 부른 모델 — 실제로 답한(실패했으면 처음 부른) 모델(payload.called_model) > 사람의 선택(payload.model) > 기능의 지금 모델(옛 행)
    switched_from: str = ""  # 답하지 못해(또는 꺼져 있어) 넘긴 모델 — 넘기지 않았으면 빈 값
    tried_models: list[str] = field(default_factory=list)  # 실패한 요청이 차례로 불러 본 모델(마지막 작업의 것)
    is_retryable: bool = False  # 다시 하기를 보일까 — read_retry_refusal이 None(retry_request와 같은 판정)


async def list_recent_requests(session: AsyncSession, login_id: str) -> list[RecentRequest]:
    """내가 구성원인 묶음의 대기 · 실행 중과 하루 안에 끝난 작업을 요청(request_id)으로 묶는다 — 최신 요청부터.

    먼저 최신 요청 MAX_RECENT_REQUESTS개를 고르고, 그 요청들의 작업을 DB에서 (요청, 묶음, 상태, 실패 코드)로 세어 읽는다 — 작업 행 수로
    자르지 않으니 큰 점검(1,000작업)이 먼저 쌓인 사람의 요청을 목록 밖으로 밀지 않고, 수도 잘리지 않는다(수정안 B4).
    요청이 끝난 때(finished_at)는 그 요청의 작업이 모두 끝났을 때 마지막 작업이 끝난 때다(돌고 있으면 None).
    """
    since = now() - timedelta(hours=RECENT_HOURS)
    is_member = (BundleMember.bundle_id == AiJob.bundle_id) & (BundleMember.login_id == login_id)
    visible = (
        or_(AiJob.status.in_(AI_ACTIVE_STATUSES), AiJob.finished_at >= since),
        BundleMember.login_id.is_not(None),
    )
    last_id = func.max(AiJob.id)
    latest = (await session.execute(
        select(AiJob.request_id)
        .outerjoin(BundleMember, is_member)
        .where(*visible)
        .group_by(AiJob.request_id)
        .order_by(last_id.desc())
        .limit(MAX_RECENT_REQUESTS)
    )).scalars().all()
    if not latest:
        return []
    keys = (AiJob.request_id, AiJob.bundle_id, Bundle.code, Bundle.title, AiJob.kind, AiJob.status, AiJob.error, AiJob.requested_by, AiJob.background)
    rows = (await session.execute(
        select(
            *keys, func.count().label("jobs"), func.sum(func.json_array_length(AiJob.paragraph_ids)).label("paragraphs"),
            func.min(AiJob.created_at).label("created_at"), func.min(AiJob.started_at).label("started_at"),
            func.max(AiJob.finished_at).label("finished_at"),
        )
        .join(Bundle, Bundle.id == AiJob.bundle_id)
        .outerjoin(BundleMember, is_member)
        .where(*visible, AiJob.request_id.in_(latest))
        .group_by(*keys)
        .order_by(func.min(AiJob.id))  # 요청마다 처음 쌓은 묶음이 먼저 와서 대표 묶음이 된다
    )).all()
    requests: dict[str, RecentRequest | None] = dict.fromkeys(latest)  # 최신 차례 자리를 먼저 잡는다
    for row in rows:
        request = requests[row.request_id]
        if request is None:
            request = requests[row.request_id] = RecentRequest(
                request_id=row.request_id, bundle_id=row.bundle_id, bundle_code=row.code, bundle_title=row.title,
                kind=row.kind, requested_by=row.requested_by, background=row.background,
            )
        request.bundle_ids.add(row.bundle_id)
        request.counts[row.status] += row.jobs
        if row.status == "failed" and row.error:
            request.errors[row.error] += row.jobs
        request.paragraphs += int(row.paragraphs or 0)
        request.background = request.background and row.background
        request.created_at = min(filter(None, (request.created_at, row.created_at)), default=None)
        if row.started_at is not None:
            request.started_at = min(filter(None, (request.started_at, row.started_at)), default=None)
        if row.finished_at is not None:
            request.finished_at = max(filter(None, (request.finished_at, row.finished_at)), default=None)
    found = [request for request in requests.values() if request is not None]
    for request in found:
        if any(request.counts[status] for status in AI_ACTIVE_STATUSES):
            request.finished_at = None
    await _fill_models(session, found)
    facts = await load_retry_facts(session, [request.request_id for request in found], login_id=login_id)
    for request in found:
        request.is_retryable = read_retry_refusal(facts.get(request.request_id), login_id) is None
    if any(request.counts["queued"] for request in found):
        queued = await load_queued_jobs(session)
        first = {job.request_id: job for job in reversed(queued)}  # 요청마다 먼저 나갈 작업이 남는다
        for request in found:
            if request.request_id in first:
                request.ahead = count_ahead(queued, first[request.request_id])
    return found


async def _fill_models(session: AsyncSession, found: Sequence[RecentRequest]) -> None:
    """요청마다 부른 모델 — 그 요청의 마지막 작업 한 행에서 함께 읽는다: 실제로 답한(실패했으면 처음 부른) 모델(payload.called_model), 아직 돌지
    않았으면 사람의 선택(payload.model), 넘긴 모델(payload.switched_from). 불러 본 모델(payload.tried_models)은 마지막 실패 작업의 것.
    모델이 든 작업이 없으면(옛 행 · 대기 중인 지정 모델 작업) 기능의 지금 모델, 켜진 모델이 없거나 설정이 깨졌으면 빈 값.
    답한 모델과 넘긴 모델을 다른 작업에서 읽지 않는다 — 작업마다 다른 모델이 답했을 때 "A → A"가 되지 않게."""
    picked = func.coalesce(AiJob.payload[CALLED_MODEL_KEY].as_string(), AiJob.payload["model"].as_string())
    last_rows = (await session.execute(
        select(AiJob.request_id, func.max(AiJob.id), func.max(case((AiJob.status == "failed", AiJob.id))))
        .where(AiJob.request_id.in_([request.request_id for request in found]), picked.is_not(None))
        .group_by(AiJob.request_id)
    )).all()
    job_ids = [job_id for _, last_id, failed_id in last_rows for job_id in (last_id, failed_id) if job_id is not None]
    payloads: dict[int, dict] = {}
    if job_ids:
        payloads = {job_id: payload or {} for job_id, payload in await session.execute(select(AiJob.id, AiJob.payload).where(AiJob.id.in_(job_ids)))}
    by_request = {request_id: (payloads.get(last_id, {}), payloads.get(failed_id, {}) if failed_id is not None else {}) for request_id, last_id, failed_id in last_rows}
    defaults: dict[str, str] = {}
    for request in found:
        if request.request_id in by_request:
            last, failed = by_request[request.request_id]
            request.model = str(last.get(CALLED_MODEL_KEY) or last.get("model") or "")
            request.switched_from = str(last.get(SWITCHED_FROM_KEY) or "")
            request.tried_models = [str(item) for item in failed.get(TRIED_MODELS_KEY) or ()]
            continue
        if request.kind not in defaults:
            try:
                defaults[request.kind] = await resolve_feature_model(session, request.kind)
            except (ModelUnavailable, ValueError):  # 켜진 모델 없음 · AI_ENDPOINTS 설정 오류
                defaults[request.kind] = ""
        request.model = defaults[request.kind]


# --- 다시 하기 ---


@dataclass
class RetryFacts:
    """다시 하기 판정의 재료 — 요청 하나의 작업 전부(시간 범위 · 구성원 거름 없이)에서 읽는다(load_retry_facts)."""

    kind: str = ""
    requesters: set[str] = field(default_factory=set)
    is_member_everywhere: bool = True  # 그 요청이 든 묶음 모두의 구성원이다(하나라도 빠졌으면 없는 것과 같은 404)
    has_active: bool = False  # 대기 · 실행 중인 작업이 있다
    has_retryable_failure: bool = False  # 다른 모델로 해 볼 만한 실패(RETRYABLE_ERRORS)가 있다
    is_retried: bool = False  # 이 요청을 다시 한 요청이 있다(새 작업의 payload.retry_of)
    is_asked_again: bool = False  # 같은 물음이 다른 요청으로 대기 · 실행 중이다(change_summary — 카드에서 다시 물었다)
    has_model: bool = True  # 그 기능이 부를 켜진 모델이 있다(없으면 쌓아도 no_model로 실패한다)


def is_kind_on(kind: str) -> bool:
    """그 종류의 작업을 지금 쌓을 수 있나 — 처음 요청과 같은 문: 추천(section_rank)은 is_section_rank_on, Change summary는 AI_ENABLED."""
    return is_section_rank_on() if kind == AI_KIND_SECTION_RANK else settings.ai_enabled


def read_retry_refusal(facts: RetryFacts | None, login_id: str) -> tuple[int, str] | None:
    """다시 하기를 거절할 까닭(상태 코드, rule 코드) — None이면 다시 할 수 있다. 목록의 retryable과 POST retry가 이 함수 하나를 부른다."""
    if facts is None or not facts.is_member_everywhere:
        return 404, "ai_request_not_found"
    if facts.requesters != {login_id}:
        return 403, "ai_retry_not_yours"
    if not is_kind_on(facts.kind):
        return 503, "ai_off"  # 쌓아도 돌리지 않는다(워커가 없거나 추천 AI가 꺼졌다)
    if not facts.has_model:
        return 503, "ai_no_model"  # 켜진 모델이 하나도 없다 — AI가 꺼진 것처럼 돈다
    if facts.has_active or facts.is_retried or facts.is_asked_again or not facts.has_retryable_failure:
        return 409, "ai_retry_nothing"
    return None


async def load_retry_facts(session: AsyncSession, request_ids: Sequence[str], *, login_id: str) -> dict[str, RetryFacts]:
    """요청마다 다시 하기 재료 — (요청, 종류, 요청한 사람, 상태, 실패 코드, 구성원 여부)로 묶어 세어 읽는다(작업 행 수만큼 읽지 않는다)."""
    if not request_ids:
        return {}
    member = BundleMember.login_id
    rows = (await session.execute(
        select(AiJob.request_id, AiJob.kind, AiJob.requested_by, AiJob.status, AiJob.error, member)
        .outerjoin(BundleMember, (BundleMember.bundle_id == AiJob.bundle_id) & (BundleMember.login_id == login_id))
        .where(AiJob.request_id.in_(list(request_ids)))
        .group_by(AiJob.request_id, AiJob.kind, AiJob.requested_by, AiJob.status, AiJob.error, member)
    )).all()
    facts: dict[str, RetryFacts] = {}
    for row in rows:
        item = facts.setdefault(row.request_id, RetryFacts(kind=row.kind))
        item.requesters.add(row.requested_by)
        item.is_member_everywhere = item.is_member_everywhere and row.login_id is not None
        item.has_active = item.has_active or row.status in AI_ACTIVE_STATUSES
        item.has_retryable_failure = item.has_retryable_failure or (row.status == "failed" and row.error in RETRYABLE_ERRORS)
    first_id = await session.scalar(select(func.min(AiJob.id)).where(AiJob.request_id.in_(list(facts))))
    for request_id in await _load_retried(session, list(facts), after_id=first_id or 0):
        facts[request_id].is_retried = True
    for request_id in await _load_asked_again(session, [request_id for request_id, item in facts.items() if item.kind == AI_KIND_CHANGE_SUMMARY]):
        facts[request_id].is_asked_again = True
    usable = {kind: await has_usable_model(session, kind) for kind in {item.kind for item in facts.values()}}  # 작업 종류 이름 = 기능 이름
    for item in facts.values():
        item.has_model = usable[item.kind]
    return facts


async def _load_retried(session: AsyncSession, request_ids: Sequence[str], *, after_id: int) -> set[str]:
    """이미 다시 한 요청 — 새 작업이 payload.retry_of로 가리킨다.

    다시 한 작업은 늘 원래 작업보다 뒤에 쌓이니 after_id(그 요청들의 가장 앞 작업 id) 뒤만 읽는다 — JSON 값에는 색인이 없어,
    범위가 없으면 3초마다 묻는 상단 바 목록이 쌓이기만 하는 작업 표 전체를 훑는다.
    """
    retry_of = AiJob.payload["retry_of"].as_string()
    return set(await session.scalars(select(retry_of).where(AiJob.id > after_id, retry_of.in_(request_ids)).distinct()))


async def _load_asked_again(session: AsyncSession, request_ids: Sequence[str]) -> set[str]:
    """Change summary 요청 가운데 같은 물음(묶음 · input_hash)이 대기 · 실행 중인 것 — 실패한 뒤 카드에서 다시 물었으면 다시 하기가 두 번째로 묻지 않게.

    도는 작업은 큐에 든 것뿐이라 적다 — 먼저 그것을 읽고, 실패한 요청의 물음과 맞춘다.
    """
    if not request_ids:
        return set()
    input_hash = AiJob.payload["input_hash"].as_string()
    active = set((await session.execute(
        select(AiJob.bundle_id, input_hash).where(AiJob.kind == AI_KIND_CHANGE_SUMMARY, AiJob.status.in_(AI_ACTIVE_STATUSES))
    )).tuples())
    if not active:
        return set()
    asked = await session.execute(
        select(AiJob.request_id, AiJob.bundle_id, input_hash).where(AiJob.request_id.in_(list(request_ids)), AiJob.status == "failed")
    )
    return {request_id for request_id, bundle_id, question in asked if (bundle_id, question) in active}


async def retry_request(session: AsyncSession, request_id: str, *, login_id: str, model: str | None = None) -> str:
    """실패한 요청의 다시 해 볼 만한 작업(RETRYABLE_ERRORS)을 새 요청 하나에 쌓는다 — 새 request_id를 돌려준다. model을 주면 그 모델부터,
    안 주면 처음 요청의 차례 그대로 부른다(답하지 않으면 어느 쪽이든 다음 모델로 넘어간다).

    거절은 read_retry_refusal(목록의 retryable과 같은 판정): 구성원이 아닌 묶음이 든 요청은 없는 것과 같은 404, 남의 요청 403, 그 종류의
    AI가 꺼졌으면 503 ai_off, 켜진 모델이 하나도 없으면 503 ai_no_model, 도는 작업이 있거나 · 이미 다시 했거나 · 같은 물음이 다시 쌓였거나 · 다시 할 실패가 없으면 409. 꺼졌거나 env가
    모르는 모델은 거절하지 않는다 — 돌 때 건너뛴다. 작업마다 문단 · 묶음 · 내용(payload)은 그대로 두고 model만 바꾼다(실행 때 적은 called_model ·
    switched_from · tried_models는 베끼지 않는다) —
    사람 순위로 쌓아 미리 돌리기보다 먼저 나간다. section_rank의 "최근 실패한 문단은 다시 쌓지 않음"은 추천이 저절로 쌓을 때의 거름이라
    여기는 거치지 않는다. 커밋은 부른 쪽이 한다.
    """
    # 그 요청의 작업을 잠근다 — Postgres에서 두 탭이 같은 실패를 동시에 다시 하면 둘째는 첫째가 커밋할 때까지 기다렸다가 retry_of를 보고 409.
    # sqlite에서 FOR UPDATE는 아무것도 하지 않는다(문장에 쓰이지도 않는다) — 이 막기는 Postgres(서버)를 위한 것이다
    jobs = list(await session.scalars(select(AiJob).where(AiJob.request_id == request_id).order_by(AiJob.id).with_for_update()))
    refusal = read_retry_refusal((await load_retry_facts(session, [request_id], login_id=login_id)).get(request_id), login_id)
    if refusal is not None:
        raise_rule(*refusal)
    new_id = generate_request_id()
    session.add_all(
        AiJob(
            bundle_id=job.bundle_id, kind=job.kind, status="queued", paragraph_ids=list(job.paragraph_ids),
            payload={
                **{key: value for key, value in job.payload.items() if key not in RUN_NOTE_KEYS}, **({"model": model} if model else {}),
                "retry_of": request_id,
            },
            requested_by=login_id, request_id=new_id, priority=AI_PRIORITY_USER, background=False,
        )
        for job in jobs
        if job.status == "failed" and job.error in RETRYABLE_ERRORS
    )
    return new_id
