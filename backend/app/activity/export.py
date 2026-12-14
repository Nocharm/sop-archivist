"""Usage CSV export — daily, people, request and write rows over a KST month range, streamed in DB batches."""

import csv
import io
import re
from collections.abc import AsyncIterator, Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal

from sqlalchemy import DateTime, Select, Subquery, case, cast, distinct, func, null, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.activity.lists import (
    ACCESS_FEATURE,
    build_access_write_query,
    build_activity_write_query,
    can_see_access_rows,
)
from app.activity.rollup import NO_FEATURE, NO_PERSON
from app.activity.rules import ERROR_STATUS
from app.activity.summary import (
    EXCEL_FEATURE,
    OK_BELOW,
    SAVE_FEATURE,
    UPLOAD_FEATURE,
    list_openable_bundles,
    make_kst_day_column,
)
from app.clock import KST
from app.db import SessionLocal, engine
from app.models import AccessAuditEvent, ActivityDaily, ActivityEvent, Employee
from app.settings import settings
from app.sop.models import Bundle

ExportKind = Literal["daily", "people", "requests", "writes"]
Cells = tuple[Any, ...]

MONTH_PATTERN = r"^[0-9]{4}-(0[1-9]|1[0-2])$"  # YYYY-MM, ASCII 숫자만(\d는 전각 숫자도 받아 Content-Disposition까지 간다) — 라우터 질의 검사와 parse_month가 같은 꼴
MAX_MONTHS = 24  # 한 번에 받는 달 수 상한 — 넘으면 422(원본 줄은 ACTIVITY_KEEP_DAYS만 남아 더 길게 받아도 접힌 합계뿐)
BATCH_ROWS = 1000  # DB에서 한 번에 당겨 오는 줄 수 — 키우면 메모리, 줄이면 왕복이 는다
CSV_BOM = "\ufeff"  # Excel이 UTF-8로 읽게(없으면 한글 이름이 깨진다)
# 이 글자로 시작하는 칸은 Excel이 수식으로 읽는다 — 앞에 '를 붙여 글로 둔다(CSV injection)
FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")
# 권한 변경 활동 줄(access.*) — 날별 · 요청 CSV는 permission.manage가 있을 때만 싣는다(쓰기 목록과 같은 규칙 — lists.can_see_access_rows).
# 사람별 합계는 요청 수에 섞여 누가 언제 무엇을 했는지 드러나지 않아 그대로 센다.
ACCESS_ACTIVITY_PREFIX = "access."

HEADERS: dict[ExportKind, tuple[str, ...]] = {
    "daily": ("day", "login_id", "name", "department", "feature", "requests", "errors", "slow"),
    "people": (
        "login_id", "name", "korean_name", "department", "active_days", "requests", "mapping_saves", "uploads",
        "excel_downloads", "errors", "slow", "last_active",
    ),
    "requests": ("at", "login_id", "name", "method", "route", "feature", "status", "duration_ms", "request_id"),
    "writes": ("at", "login_id", "name", "kind", "feature", "action", "bundle_id", "bundle_title", "status"),
}

_A = ActivityEvent
_D = ActivityDaily


@dataclass(frozen=True)
class MonthRange:
    """[first, end) — first는 첫 달 1일, end는 마지막 달의 다음 달 1일(KST 날짜)."""

    first: date
    end: date

    @property
    def lo(self) -> datetime:
        return datetime.combine(self.first, datetime.min.time(), tzinfo=KST)

    @property
    def hi(self) -> datetime:
        return datetime.combine(self.end, datetime.min.time(), tzinfo=KST)


def parse_month(text: str) -> date:
    if not re.fullmatch(MONTH_PATTERN, text):
        raise ValueError(f"month must be YYYY-MM: {text!r}")
    year, month = text.split("-")
    return date(int(year), int(month), 1)


def _get_next_month(day: date) -> date:
    return date(day.year + day.month // 12, day.month % 12 + 1, 1)


def build_month_range(from_text: str, to_text: str, today: date) -> MonthRange:
    """질의의 두 달을 범위로 — 꼴 · 앞뒤 · 24달 · 이번 달(KST) 뒤를 검사하고 어기면 ValueError(라우터가 422로)."""
    first, last = parse_month(from_text), parse_month(to_text)
    if first > last:
        raise ValueError(f"from {from_text} is after to {to_text}")
    months = (last.year - first.year) * 12 + last.month - first.month + 1
    if months > MAX_MONTHS:
        raise ValueError(f"range is {months} months; at most {MAX_MONTHS}")
    if last > today.replace(day=1):
        raise ValueError(f"to {to_text} is after the current month")
    return MonthRange(first=first, end=_get_next_month(last))


def make_filename(kind: ExportKind, from_text: str, to_text: str) -> str:
    return f"usage-{kind}-{from_text}_{to_text}.csv"


def guard_cell(value: object) -> object:
    """글 칸만 막는다 — 숫자 칸(음수 포함)은 수식이 아니라 그대로 둔다."""
    if isinstance(value, str) and value.startswith(FORMULA_STARTS):
        return "'" + value
    return value


def _to_kst(value: datetime | str) -> datetime:
    # sqlite는 KST 벽시계를 시간대 없이(집계 결과는 글로) 돌려주고, postgres는 UTC로 돌려준다
    moment = datetime.fromisoformat(value) if isinstance(value, str) else value
    return moment.replace(tzinfo=KST) if moment.tzinfo is None else moment.astimezone(KST)


def format_kst(value: datetime | str | None) -> str:
    return "" if value is None else _to_kst(value).strftime("%Y-%m-%d %H:%M:%S")


def _to_date(value: object) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def _format_lines(rows: Iterable[Iterable[object]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    for row in rows:
        writer.writerow(["" if cell is None else guard_cell(cell) for cell in row])
    return buffer.getvalue()


def _sum_when(condition: Any, value: Any = 1) -> Any:
    return func.coalesce(func.sum(case((condition, value), else_=0)), 0)


def _build_combined_daily(span: MonthRange, *, hide_access: bool = False) -> Subquery:
    """(날, 사람, 기능) 합계 — 접힌 날(activity_daily)과 아직 원본인 날(activity_events)을 한 문장의 UNION ALL로.

    겹쳐 세지 않는 까닭: 하루 접기(rollup._fold_day)는 그날 원본을 더하는 것과 지우는 것을 한 트랜잭션에서 하므로
    한 문장이 보는 한 시점에서 요청 한 건은 접힌 합계와 남은 원본 중 한쪽에만 있다. 같은 날에 두 쪽이 다 있어도
    (접은 뒤 늦게 들어온 줄 · 다시 돌기) 서로 다른 요청이라 한쪽을 고르지 않고 더한다.
    두 표를 문장 둘로 읽으면 그 사이에 접힌 날을 두 번 세거나 빠뜨리니 꼭 한 문장으로 읽는다.
    """
    day = make_kst_day_column(engine.dialect.name)
    login_id = func.coalesce(_A.login_id, NO_PERSON)
    feature = func.coalesce(_A.feature, NO_FEATURE)
    # 접힌 쪽을 앞에 둔다 — UNION 칸의 형(날짜 · 시각)은 첫 SELECT를 따른다
    rolled = select(
        _D.day.label("day"),
        _D.login_id.label("login_id"),
        _D.feature.label("feature"),
        _D.requests.label("requests"),
        _D.errors.label("errors"),
        _D.slow.label("slow"),
        # 접힌 합계에는 400 미만 수가 없다 — 5xx만 빼고 4xx(거절된 저장 등)는 성공으로 센다(근사, api-contract 7.3)
        (_D.requests - _D.errors).label("ok"),
        cast(null(), DateTime(timezone=True)).label("last_at"),
    ).where(_D.day >= span.first, _D.day < span.end)
    if hide_access:
        rolled = rolled.where(~_D.feature.startswith(ACCESS_ACTIVITY_PREFIX))
    raw = (
        select(
            day,
            login_id,
            feature,
            func.count(),
            _sum_when(_A.status >= ERROR_STATUS),
            _sum_when(_A.duration_ms >= settings.activity_slow_ms),
            _sum_when(_A.status < OK_BELOW),
            func.max(_A.at),
        )
        .where(_A.at >= span.lo, _A.at < span.hi)
        .group_by(day, login_id, feature)
    )
    if hide_access:
        raw = raw.where(~feature.startswith(ACCESS_ACTIVITY_PREFIX))
    return union_all(rolled, raw).subquery("combined")


def _build_daily_query(span: MonthRange, *, hide_access: bool) -> Select:
    c = _build_combined_daily(span, hide_access=hide_access).c
    return (
        select(
            c.day, c.login_id, Employee.name, Employee.department, c.feature,
            func.sum(c.requests), func.sum(c.errors), func.sum(c.slow),
        )
        .outerjoin(Employee, Employee.login_id == c.login_id)
        .group_by(c.day, c.login_id, c.feature, Employee.name, Employee.department)
        .order_by(c.day, c.login_id, c.feature)
    )


def _build_people_query(span: MonthRange) -> Select:
    c = _build_combined_daily(span).c
    active_days = func.count(distinct(case((c.requests > 0, c.day))))
    return (
        select(
            c.login_id, Employee.name, Employee.korean_name, Employee.department, active_days,
            func.sum(c.requests),
            # KPI와 같은 기능 키 · 같은 성공 기준(summary.SAVE_FEATURE 등) — 원본 날은 400 미만 수, 접힌 날은 위 근사
            _sum_when(c.feature == SAVE_FEATURE, c.ok),
            _sum_when(c.feature == UPLOAD_FEATURE, c.ok),
            _sum_when(c.feature == EXCEL_FEATURE, c.ok),
            func.sum(c.errors), func.sum(c.slow), func.max(c.last_at), func.max(c.day),
        )
        .outerjoin(Employee, Employee.login_id == c.login_id)
        .where(c.login_id != NO_PERSON)
        .group_by(c.login_id, Employee.name, Employee.korean_name, Employee.department)
        .order_by(active_days.desc(), c.login_id)
    )


def _build_requests_query(span: MonthRange, *, hide_access: bool) -> Select:
    query = (
        select(
            _A.at, _A.login_id, Employee.name, _A.method, _A.route, _A.feature, _A.status, _A.duration_ms,
            _A.request_id,
        )
        .outerjoin(Employee, Employee.login_id == _A.login_id)
        .where(_A.at >= span.lo, _A.at < span.hi)
        .order_by(_A.at, _A.id)
    )
    if hide_access:
        # 기능 없는(NULL) 줄도 남게 coalesce 뒤에 견준다
        query = query.where(~func.coalesce(_A.feature, NO_FEATURE).startswith(ACCESS_ACTIVITY_PREFIX))
    return query


async def _stream_rows(session: AsyncSession, query: Select) -> AsyncIterator[Any]:
    """서버 쪽 커서로 BATCH_ROWS씩 — 큰 달도 메모리에 한 묶음만 둔다."""
    result = await session.stream(query.execution_options(yield_per=BATCH_ROWS))
    async for partition in result.partitions():
        yield partition


def _format_daily(row: Cells) -> Cells:
    day, login_id, name, department, feature, requests, errors, slow = row
    return _to_date(day).isoformat(), login_id, name or "", department or "", feature, int(requests), int(errors), int(slow)


def _format_person(row: Cells) -> Cells:
    login_id, name, korean_name, department, active_days, requests, saves, uploads, excel, errors, slow, last_at, last_day = row
    # 원본이 남은 날이 있으면 마지막 요청 시각, 모두 접힌 날이면 시각이 없어 날만
    last_active = format_kst(last_at) if last_at is not None else _to_date(last_day).isoformat()
    return (
        login_id, name or "", korean_name or "", department or "", int(active_days), int(requests), int(saves),
        int(uploads), int(excel), int(errors), int(slow), last_active,
    )


def _format_request(row: Cells) -> Cells:
    at, login_id, name, method, route, feature, status, duration_ms, request_id = row
    return format_kst(at), login_id or "", name or "", method, route, feature or "", status, duration_ms, request_id


async def _stream_formatted(query: Select, format_row: Callable[[Cells], Cells]) -> AsyncIterator[str]:
    async with SessionLocal() as session:
        async for partition in _stream_rows(session, query):
            yield _format_lines(format_row(tuple(row)) for row in partition)


@dataclass(frozen=True)
class _WriteLine:
    sort_key: tuple[datetime, str, int]  # (시각, 종류, id) 오름차순 — 목록(list_writes)의 내림차순을 뒤집은 것
    cells: Cells


async def _stream_activity_writes(span: MonthRange, viewer: str) -> AsyncIterator[_WriteLine]:
    query = build_activity_write_query(login_id=None, bundle_id=None, feature=None)
    if query is None:
        return
    async with SessionLocal() as session:
        # 묶음은 수십 개라 보는 사람이 열 수 있는 묶음을 한 번에 — 목록과 같은 규칙(list_openable_bundles)
        bundle_ids = list((await session.scalars(select(Bundle.id))).all())
        openable = await list_openable_bundles(session, viewer, bundle_ids)
        query = (
            query.add_columns(Employee.name, Bundle.title)
            .outerjoin(Employee, Employee.login_id == _A.login_id)
            .outerjoin(Bundle, Bundle.id == _A.bundle_id)
            .where(_A.at >= span.lo, _A.at < span.hi)
            .order_by(_A.at, _A.id)
        )
        async for partition in _stream_rows(session, query):
            for event, name, title in partition:
                at = _to_kst(event.at)
                title_cell = title if event.bundle_id in openable else None
                yield _WriteLine(
                    (at, "activity", event.id),
                    (format_kst(at), event.login_id or "", name or "", "activity", event.feature or "", None,
                     event.bundle_id, title_cell, event.status),
                )


async def _stream_access_writes(span: MonthRange, viewer: str) -> AsyncIterator[_WriteLine]:
    async with SessionLocal() as session:
        query = build_access_write_query(
            can_see_access=await can_see_access_rows(session, viewer), login_id=None, bundle_id=None, feature=None
        )
        if query is None:
            return
        query = (
            query.add_columns(Employee.name)
            .outerjoin(Employee, Employee.login_id == AccessAuditEvent.actor)
            .where(AccessAuditEvent.occurred_at >= span.lo, AccessAuditEvent.occurred_at < span.hi)
            .order_by(AccessAuditEvent.occurred_at, AccessAuditEvent.id)
        )
        async for partition in _stream_rows(session, query):
            for audit, name in partition:
                at = _to_kst(audit.occurred_at)
                yield _WriteLine(
                    (at, "access", audit.id),
                    (format_kst(at), audit.actor, name or "", "access", ACCESS_FEATURE, audit.action, None, None, None),
                )


async def _merge_writes(first: AsyncIterator[_WriteLine], second: AsyncIterator[_WriteLine]) -> AsyncIterator[_WriteLine]:
    """시각순인 두 흐름을 시각순 하나로 — 둘 다 메모리에 모으지 않는다(두 표는 세션도 따로)."""
    left, right = await anext(first, None), await anext(second, None)
    while left is not None or right is not None:
        if left is not None and (right is None or left.sort_key <= right.sort_key):
            yield left
            left = await anext(first, None)
        elif right is not None:
            yield right
            right = await anext(second, None)


async def _stream_writes(span: MonthRange, viewer: str) -> AsyncIterator[str]:
    batch: list[Cells] = []
    async for line in _merge_writes(_stream_activity_writes(span, viewer), _stream_access_writes(span, viewer)):
        batch.append(line.cells)
        if len(batch) >= BATCH_ROWS:
            yield _format_lines(batch)
            batch = []
    if batch:
        yield _format_lines(batch)


async def _can_see_access(viewer: str) -> bool:
    async with SessionLocal() as session:
        return await can_see_access_rows(session, viewer)


async def stream_usage_csv(kind: ExportKind, span: MonthRange, viewer: str) -> AsyncIterator[str]:
    """BOM + 머리 줄 + 줄들 — 응답이 흐르는 동안 읽으므로 요청 세션이 아니라 자기 세션으로 읽는다."""
    yield CSV_BOM + _format_lines([HEADERS[kind]])
    if kind == "daily":
        lines = _stream_formatted(_build_daily_query(span, hide_access=not await _can_see_access(viewer)), _format_daily)
    elif kind == "people":
        lines = _stream_formatted(_build_people_query(span), _format_person)
    elif kind == "requests":
        lines = _stream_formatted(_build_requests_query(span, hide_access=not await _can_see_access(viewer)), _format_request)
    else:
        lines = _stream_writes(span, viewer)
    async for chunk in lines:
        yield chunk
