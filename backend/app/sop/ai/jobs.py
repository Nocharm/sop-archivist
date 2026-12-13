"""AI 작업 큐의 DB 쪽 — 쌓기 · 순위 올리기 · 묶음의 작업 상태 읽기 · 상단 바 최근 요청. 실행은 runner가 하고, 커밋은 부른 쪽이 한다.

옛 v1 `app/sop/ai/jobs.py`(`git show v1-final:…`)의 꼴을 v3 대상(As-is 문단 id 목록)에 맞췄다. 로그를 남기지 않는다.
"""

from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import ModelUnavailable, ensure_requested_model, resolve_feature_model
from app.clock import now
from app.sop.constants import AI_ACTIVE_STATUSES, AI_PRIORITY_BACKGROUND, AI_PRIORITY_USER
from app.sop.errors import raise_rule
from app.sop.models import AiJob, Bundle, BundleMember, generate_request_id

PARAGRAPHS_PER_JOB = 10  # 작업 하나의 As-is 문단 수(N12-R6) — 늘리면 프롬프트가 그만큼 길어진다
RECENT_HOURS = 24  # 상단 바 목록이 보이는 끝난 작업의 범위(시간)
MAX_RECENT_REQUESTS = 50  # 상단 바 목록의 요청 수 상한(최신 차례)
# 다른 모델로 다시 해 볼 만한 실패 — 모델 · 서버 쪽 사정. client_error · invalid_reply · config는 같은 요청이 같은 결과를 받으니 넣지 않는다
RETRYABLE_ERRORS = frozenset({"timeout", "server_error", "connection"})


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
    """문단들의 작업 상태 — active는 대기 · 실행 중인 작업에 든 문단, recently_failed는 마지막으로 끝난 작업이 failed_since 뒤에
    실패한 문단, queued_background는 문단 → 그것이 든 대기 중 미리 돌리기 작업 id."""

    active: set[int] = field(default_factory=set)
    recently_failed: set[int] = field(default_factory=set)
    queued_background: dict[int, int] = field(default_factory=dict)


async def load_paragraph_job_state(
    session: AsyncSession, bundle_id: int, kind: str, paragraph_ids: Collection[int], *, failed_since: datetime
) -> ParagraphJobState:
    """그 문단들의 작업 상태 — paragraph_ids는 JSON 칸이라 읽은 뒤 가린다(대기 · 실행 중과 하루 안에 끝난 작업만 읽는다).
    시각 견주기는 DB에서 한다(sqlite는 시간대 없는 값을 돌려준다)."""
    wanted = set(paragraph_ids)
    state = ParagraphJobState()
    if not wanted:
        return state
    since = now() - timedelta(hours=RECENT_HOURS)
    rows = (await session.execute(
        select(AiJob.id, AiJob.status, AiJob.paragraph_ids, AiJob.priority, (AiJob.finished_at >= failed_since).label("is_recent"))
        .where(
            AiJob.bundle_id == bundle_id, AiJob.kind == kind,
            or_(AiJob.status.in_(AI_ACTIVE_STATUSES), AiJob.finished_at >= since),
        )
        .order_by(AiJob.id)
    )).all()
    last_finished: dict[int, bool] = {}  # 문단 → 마지막으로 끝난 작업이 최근에 실패했나
    for row in rows:
        mine = wanted.intersection(row.paragraph_ids or ())
        if row.status in AI_ACTIVE_STATUSES:
            state.active |= mine
            if row.status == "queued" and row.priority > AI_PRIORITY_USER:
                for paragraph_id in mine:
                    state.queued_background.setdefault(paragraph_id, row.id)
        else:
            for paragraph_id in mine:
                last_finished[paragraph_id] = row.status == "failed" and bool(row.is_recent)  # id 차례라 마지막 것이 남는다
    state.recently_failed = {paragraph_id for paragraph_id, failed in last_finished.items() if failed and paragraph_id not in state.active}
    return state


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
    model: str = ""  # 그 요청이 부른 모델 — 작업에 실린 사람의 선택, 없으면 기능의 모델(지금 판정)
    retried: bool = False  # 이 요청을 다시 한 요청이 있다(새 작업의 payload.retry_of) — 두 번 쌓지 않게

    def is_retryable(self, login_id: str) -> bool:
        """다시 하기를 보일까 — 내 요청이고, 도는 작업이 없고, 다른 모델로 해 볼 만한 실패가 있다(retry_request와 같은 판정)."""
        return (
            self.requested_by == login_id
            and not self.retried
            and not any(self.counts[status] for status in AI_ACTIVE_STATUSES)
            and any(error in RETRYABLE_ERRORS for error in self.errors)
        )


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
    if any(request.counts["queued"] for request in found):
        queued = await load_queued_jobs(session)
        first = {job.request_id: job for job in reversed(queued)}  # 요청마다 먼저 나갈 작업이 남는다
        for request in found:
            if request.request_id in first:
                request.ahead = count_ahead(queued, first[request.request_id])
    return found


async def _fill_models(session: AsyncSession, found: Sequence[RecentRequest]) -> None:
    """요청마다 부른 모델 — 작업에 실린 선택(payload.model), 없으면 기능의 지금 모델. 설정이 깨졌으면 빈 값."""
    picked = AiJob.payload["model"].as_string()
    rows = (await session.execute(
        select(AiJob.request_id, picked).where(AiJob.request_id.in_([request.request_id for request in found]), picked.is_not(None)).distinct()
    )).all()
    by_request = {request_id: model for request_id, model in rows}
    request_ids = [request.request_id for request in found]
    first_id = await session.scalar(select(func.min(AiJob.id)).where(AiJob.request_id.in_(request_ids)))
    retried = await _load_retried(session, request_ids, after_id=first_id or 0)
    defaults: dict[str, str] = {}
    for request in found:
        request.retried = request.request_id in retried
        if request.request_id in by_request:
            request.model = by_request[request.request_id]
            continue
        if request.kind not in defaults:
            try:
                defaults[request.kind] = await resolve_feature_model(session, request.kind, None)
            except (ModelUnavailable, ValueError):  # ValueError: AI_ENDPOINTS 설정 오류
                defaults[request.kind] = ""
        request.model = defaults[request.kind]


# --- 다시 하기 ---


async def _load_retried(session: AsyncSession, request_ids: Sequence[str], *, after_id: int) -> set[str]:
    """이미 다시 한 요청 — 새 작업이 payload.retry_of로 가리킨다.

    다시 한 작업은 늘 원래 작업보다 뒤에 쌓이니 after_id(그 요청들의 가장 앞 작업 id) 뒤만 읽는다 — JSON 값에는 색인이 없어,
    범위가 없으면 3초마다 묻는 상단 바 목록이 쌓이기만 하는 작업 표 전체를 훑는다.
    """
    retry_of = AiJob.payload["retry_of"].as_string()
    return set(await session.scalars(select(retry_of).where(AiJob.id > after_id, retry_of.in_(request_ids)).distinct()))


async def retry_request(session: AsyncSession, request_id: str, *, login_id: str, model: str) -> str:
    """실패한 요청의 다시 해 볼 만한 작업(RETRYABLE_ERRORS)을 사람이 고른 모델로 새 요청 하나에 쌓는다 — 새 request_id를 돌려준다.

    구성원이 아닌 묶음의 요청은 없는 것과 같은 404, 남의 요청 403, 도는 작업이 있거나 다시 할 실패가 없으면 409, 모델이 꺼졌거나
    env가 모르면 422. 작업마다 문단 · 묶음 · 내용(payload)은 그대로 두고 model만 바꾼다 — 사람 순위로 쌓아 미리 돌리기보다 먼저 나간다.
    section_rank의 "최근 실패한 문단은 다시 쌓지 않음"은 추천이 저절로 쌓을 때의 거름이라 여기는 거치지 않는다. 커밋은 부른 쪽이 한다.
    """
    # 그 요청의 작업을 잠근다 — 두 탭이 같은 실패를 동시에 다시 하면 둘째는 첫째가 커밋할 때까지 기다렸다가 retry_of를 보고 409(Postgres. sqlite는 쓰기가 하나씩)
    jobs = list(await session.scalars(select(AiJob).where(AiJob.request_id == request_id).order_by(AiJob.id).with_for_update()))
    bundle_ids = {job.bundle_id for job in jobs}
    members = set(await session.scalars(
        select(BundleMember.bundle_id).where(BundleMember.login_id == login_id, BundleMember.bundle_id.in_(bundle_ids))
    ))
    if not jobs or members != bundle_ids:
        raise_rule(404, "ai_request_not_found")
    if jobs[0].requested_by != login_id:
        raise_rule(403, "ai_retry_not_yours")
    failed = [job for job in jobs if job.status == "failed" and job.error in RETRYABLE_ERRORS]
    if not failed or any(job.status in AI_ACTIVE_STATUSES for job in jobs) or await _load_retried(session, [request_id], after_id=jobs[0].id):
        raise_rule(409, "ai_retry_nothing")
    await ensure_requested_model(session, jobs[0].kind, model)  # 작업 종류 이름 = 기능 이름
    new_id = generate_request_id()
    session.add_all(
        AiJob(
            bundle_id=job.bundle_id, kind=job.kind, status="queued", paragraph_ids=list(job.paragraph_ids), payload={**job.payload, "model": model, "retry_of": request_id},
            requested_by=login_id, request_id=new_id, priority=AI_PRIORITY_USER, background=False,
        )
        for job in failed
    )
    return new_id
