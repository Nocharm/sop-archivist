"""AI 작업 큐의 DB 쪽 — 쌓기 · 순위 올리기 · 묶음의 작업 상태 읽기 · 상단 바 최근 요청. 실행은 runner가 하고, 커밋은 부른 쪽이 한다.

옛 v1 `app/sop/ai/jobs.py`(`git show v1-final:…`)의 꼴을 v2 대상(번호 묶음 id 목록)에 맞췄다. 로그를 남기지 않는다.
"""

from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.constants import AI_ACTIVE_STATUSES, AI_KIND_RANK_EVAL, AI_PRIORITY_BACKGROUND, AI_PRIORITY_USER
from app.sop.models import AiJob, Bundle, BundleMember, generate_request_id

GROUPS_PER_JOB = 10  # 작업 하나의 번호 묶음 수(N12-R6) — 늘리면 프롬프트가 그만큼 길어진다
RECENT_HOURS = 24  # 상단 바 목록이 보이는 끝난 작업의 범위(시간)
MAX_RECENT_REQUESTS = 50  # 상단 바 목록의 요청 수 상한(최신 차례)


def iter_group_chunks(group_ids: Sequence[int], size: int = GROUPS_PER_JOB) -> Iterable[list[int]]:
    for start in range(0, len(group_ids), size):
        yield list(group_ids[start:start + size])


def enqueue_group_jobs(
    session: AsyncSession,
    *,
    bundle_id: int,
    kind: str,
    requested_by: str,
    first: Sequence[int],
    rest: Sequence[int],
    payload: dict[str, object],
    rest_priority: int = AI_PRIORITY_BACKGROUND,
    request_id: str | None = None,
) -> list[AiJob]:
    """번호 묶음을 GROUPS_PER_JOB개씩 작업으로 쌓는다 — 한 요청은 한 request_id(여러 묶음에 걸친 요청은 부른 쪽이 같은 값을 넘긴다).
    first(사람이 고른 묶음이 든 덩이)는 사람 순위, rest는 rest_priority(기본 미리 돌리기, 추천 점검은 AI_PRIORITY_EVAL)다.
    행만 더한다(id는 flush 뒤)."""
    request_id = request_id or generate_request_id()
    jobs = [
        AiJob(
            bundle_id=bundle_id, kind=kind, status="queued", group_ids=chunk, payload=payload, requested_by=requested_by,
            request_id=request_id, priority=priority, background=priority != AI_PRIORITY_USER,
        )
        for ids, priority in ((first, AI_PRIORITY_USER), (rest, rest_priority))
        for chunk in iter_group_chunks(ids)
    ]
    session.add_all(jobs)
    return jobs


@dataclass
class GroupJobState:
    """묶음들의 작업 상태 — active는 대기 · 실행 중인 작업에 든 묶음, recently_failed는 마지막으로 끝난 작업이 failed_since 뒤에
    실패한 묶음, queued_background는 묶음 → 그것이 든 대기 중 미리 돌리기 작업 id."""

    active: set[int] = field(default_factory=set)
    recently_failed: set[int] = field(default_factory=set)
    queued_background: dict[int, int] = field(default_factory=dict)


async def load_group_job_state(
    session: AsyncSession, bundle_id: int, kind: str, group_ids: Collection[int], *, failed_since: datetime
) -> GroupJobState:
    """그 묶음들의 작업 상태 — group_ids는 JSON 칸이라 읽은 뒤 가린다(대기 · 실행 중과 하루 안에 끝난 작업만 읽는다).
    시각 견주기는 DB에서 한다(sqlite는 시간대 없는 값을 돌려준다)."""
    wanted = set(group_ids)
    state = GroupJobState()
    if not wanted:
        return state
    since = now() - timedelta(hours=RECENT_HOURS)
    rows = (await session.execute(
        select(AiJob.id, AiJob.status, AiJob.group_ids, AiJob.priority, (AiJob.finished_at >= failed_since).label("is_recent"))
        .where(
            AiJob.bundle_id == bundle_id, AiJob.kind == kind,
            or_(AiJob.status.in_(AI_ACTIVE_STATUSES), AiJob.finished_at >= since),
        )
        .order_by(AiJob.id)
    )).all()
    last_finished: dict[int, bool] = {}  # 묶음 → 마지막으로 끝난 작업이 최근에 실패했나
    for row in rows:
        mine = wanted.intersection(row.group_ids or ())
        if row.status in AI_ACTIVE_STATUSES:
            state.active |= mine
            if row.status == "queued" and row.priority > AI_PRIORITY_USER:
                for group_id in mine:
                    state.queued_background.setdefault(group_id, row.id)
        else:
            for group_id in mine:
                last_finished[group_id] = row.status == "failed" and bool(row.is_recent)  # id 차례라 마지막 것이 남는다
    state.recently_failed = {group_id for group_id, failed in last_finished.items() if failed and group_id not in state.active}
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
    groups: int = 0
    created_at: datetime | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None


async def list_recent_requests(session: AsyncSession, login_id: str) -> list[RecentRequest]:
    """내가 구성원인 묶음의 대기 · 실행 중과 하루 안에 끝난 작업(과 내가 요청한 추천 점검 작업)을 요청(request_id)으로 묶는다 — 최신 요청부터.

    먼저 최신 요청 MAX_RECENT_REQUESTS개를 고르고, 그 요청들의 작업을 DB에서 (요청, 묶음, 상태, 실패 코드)로 세어 읽는다 — 작업 행 수로
    자르지 않으니 큰 점검(1,000작업)이 먼저 쌓인 사람의 요청을 목록 밖으로 밀지 않고, 수도 잘리지 않는다(수정안 B4).
    요청이 끝난 때(finished_at)는 그 요청의 작업이 모두 끝났을 때 마지막 작업이 끝난 때다(돌고 있으면 None).
    """
    since = now() - timedelta(hours=RECENT_HOURS)
    is_member = (BundleMember.bundle_id == AiJob.bundle_id) & (BundleMember.login_id == login_id)
    visible = (
        or_(AiJob.status.in_(AI_ACTIVE_STATUSES), AiJob.finished_at >= since),
        # 추천 점검(N13)은 관리자가 구성원이 아닌 묶음에도 돌린다 — 내가 요청한 점검 작업은 구성원이 아니어도 보인다
        or_(BundleMember.login_id.is_not(None), (AiJob.kind == AI_KIND_RANK_EVAL) & (AiJob.requested_by == login_id)),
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
            *keys, func.count().label("jobs"), func.sum(func.json_array_length(AiJob.group_ids)).label("groups"),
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
        request.groups += int(row.groups or 0)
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
    return found
