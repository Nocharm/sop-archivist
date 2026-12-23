"""Usage summary — KPIs against the previous period, daily active people, features, people and bundles, all by SQL GROUP BY."""

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import ColumnElement, and_, case, distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.resolve import get_effective_access
from app.activity.recording import get_cached_recording
from app.activity.rules import ERROR_STATUS, FEATURES, is_feature_off, list_write_feature_keys
from app.clock import KST
from app.models import ActivityEvent, Employee
from app.routers.admin import KstDatetime
from app.settings import settings
from app.sop.mappings import ProgressOut, count_progress
from app.sop.membership import sees_every_bundle
from app.sop.models import Bundle, BundleMember

KpiKey = Literal["active_users", "mapping_saves", "uploads", "exports", "errors", "slow"]
LAST_DAYS = 14  # 사람 표의 작은 막대 칸 수(오늘까지)
OTHER_FEATURE = "other"  # 기능 표에 없는 라우트 — activity_daily의 기능 없음과 같은 이름
# KPI 매핑 저장 · 문서 올림 · Excel 받기의 기능 키 — 사람 표 saves와 CSV 사람 줄도 같은 키 · 같은 성공 기준(OK_BELOW)으로 센다
SAVE_FEATURE = "mapping.save"
UPLOAD_FEATURE = "document.upload"
EXCEL_FEATURE = "export.download"
OK_BELOW = 400  # 이 상태 미만만 성공 — 거절된 저장(409 등)은 세지 않는다


class UsageKpiOut(BaseModel):
    key: KpiKey
    value: int
    previous: int  # 바로 앞 같은 길이 기간


class UsageDayOut(BaseModel):
    day: date
    active_users: int


class UsageFeatureOut(BaseModel):
    key: str
    count: int
    is_off: bool


class UsagePersonOut(BaseModel):
    login_id: str
    name: str
    korean_name: str
    department: str
    korean_dept: str
    active_days: int
    saves: int
    last_14: list[int]  # 오늘까지 14칸, 그날 요청 수
    last_at: KstDatetime | None


class UsageBundleOut(BaseModel):
    bundle_id: int
    title: str | None  # 지운 묶음 · 보는 사람이 못 여는 묶음은 None
    is_deleted: bool
    # 보는 사람이 구성원도 bundle.admin · bundle.view도 아닌 묶음 — 수만 보이고 제목 · 진행은 싣지 않는다(묶음은 구성원에게만 열린다)
    is_hidden: bool
    people: int
    writes: int
    progress: ProgressOut | None


class UsageSummaryOut(BaseModel):
    days: int
    kpis: list[UsageKpiOut]
    daily: list[UsageDayOut]
    features: list[UsageFeatureOut]
    people: list[UsagePersonOut]
    bundles: list[UsageBundleOut]


_A = ActivityEvent
_OK = _A.status < OK_BELOW


def _start_of(day: date) -> datetime:
    return datetime.combine(day, datetime.min.time(), tzinfo=KST)


def make_kst_day_column(dialect: str) -> ColumnElement:
    # sqlite는 KST 벽시계를 시간대 없이 담고, postgres는 timestamptz라 KST로 옮긴 뒤 날짜를 뗀다
    if dialect == "postgresql":
        return func.date(func.timezone("Asia/Seoul", _A.at))
    return func.date(_A.at)


def _to_date(value: object) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def _count_when(condition: ColumnElement) -> ColumnElement:
    return func.coalesce(func.sum(case((condition, 1), else_=0)), 0)


async def _count_kpis(session: AsyncSession, scope: ColumnElement, lo: datetime, hi: datetime) -> dict[str, int]:
    row = (
        await session.execute(
            select(
                func.count(distinct(_A.login_id)),
                _count_when(and_(_A.feature == SAVE_FEATURE, _OK)),
                _count_when(and_(_A.feature == UPLOAD_FEATURE, _OK)),
                _count_when(and_(_A.feature == EXCEL_FEATURE, _OK)),
                _count_when(_A.status >= ERROR_STATUS),
                _count_when(_A.duration_ms >= settings.activity_slow_ms),
            ).where(scope, _A.at >= lo, _A.at < hi)
        )
    ).one()
    keys = ("active_users", "mapping_saves", "uploads", "exports", "errors", "slow")
    return {key: int(value or 0) for key, value in zip(keys, row, strict=True)}


def _is_feature_off(key: str) -> bool:
    setting = get_cached_recording()
    feature = next((feature for feature in FEATURES.values() if feature.key == key), None)
    if feature is None:  # 표에서 빠진 옛 기능 이름 — 끈 목록에 남아 있으면 꺼짐
        return key in setting.disabled_features
    return is_feature_off(feature, setting)


async def _list_features(session: AsyncSession, scope: ColumnElement, lo: datetime, hi: datetime) -> list[UsageFeatureOut]:
    rows = await session.execute(
        select(_A.feature, func.count()).where(scope, _A.at >= lo, _A.at < hi).group_by(_A.feature)
    )
    counts = {feature or OTHER_FEATURE: int(count) for feature, count in rows.all()}
    # 꺼진 기능은 0이어도 싣는다 — 화면이 "꺼짐"으로 그려 0을 "안 씀"으로 읽지 않게
    setting = get_cached_recording()
    for key in setting.disabled_features:
        counts.setdefault(key, 0)
    # 갈래를 통째로 끈 경우도 같다 — 그 갈래의 기능을 모두 싣는다(늘 남기는 기능은 꺼지지 않으니 빼고)
    for feature in FEATURES.values():
        if is_feature_off(feature, setting):
            counts.setdefault(feature.key, 0)
    out = [UsageFeatureOut(key=key, count=count, is_off=_is_feature_off(key)) for key, count in counts.items()]
    return sorted(out, key=lambda item: (-item.count, item.key))


async def _list_people(
    session: AsyncSession, scope: ColumnElement, lo: datetime, hi: datetime, days_by_person: dict[str, dict[date, int]],
    start: date, today: date,
) -> list[UsagePersonOut]:
    rows = await session.execute(
        select(_A.login_id, _count_when(and_(_A.feature == SAVE_FEATURE, _OK)), func.max(_A.at))
        .where(scope, _A.login_id.is_not(None), _A.at >= lo, _A.at < hi)
        .group_by(_A.login_id)
    )
    found = rows.all()
    login_ids = [login_id for login_id, *_ in found]
    employees: dict[str, tuple[str, str, str, str]] = {}
    if login_ids:
        employee_rows = await session.execute(
            select(Employee.login_id, Employee.name, Employee.korean_name, Employee.department, Employee.korean_dept).where(
                Employee.login_id.in_(login_ids)
            )
        )
        employees = {login_id: tuple(names) for login_id, *names in employee_rows.all()}
    last_days = [today - timedelta(days=offset) for offset in range(LAST_DAYS - 1, -1, -1)]
    people = []
    for login_id, saves, last_at in found:
        per_day = days_by_person.get(login_id, {})
        name, korean_name, department, korean_dept = employees.get(login_id, ("", "", "", ""))
        people.append(
            UsagePersonOut(
                login_id=login_id,
                name=name,
                korean_name=korean_name,
                department=department,
                korean_dept=korean_dept,
                active_days=sum(1 for day in per_day if start <= day <= today),
                saves=int(saves or 0),
                last_14=[per_day.get(day, 0) for day in last_days],
                last_at=last_at,
            )
        )
    return sorted(people, key=lambda person: (-person.active_days, -person.saves, person.login_id))


async def list_openable_bundles(session: AsyncSession, viewer: str, bundle_ids: list[int]) -> set[int]:
    """보는 사람이 열 수 있는 묶음 — 묶음 목록과 같은 규칙(구성원, bundle.admin · bundle.view면 전부 — sees_every_bundle)."""
    if sees_every_bundle((await get_effective_access(session, viewer)).permissions):
        return set(bundle_ids)
    rows = await session.scalars(
        select(BundleMember.bundle_id).where(BundleMember.login_id == viewer, BundleMember.bundle_id.in_(bundle_ids))
    )
    return set(rows.all())


async def _list_bundles(
    session: AsyncSession, scope: ColumnElement, lo: datetime, hi: datetime, viewer: str
) -> list[UsageBundleOut]:
    write_features = list_write_feature_keys()
    rows = await session.execute(
        select(_A.bundle_id, func.count(distinct(_A.login_id)), _count_when(and_(_A.feature.in_(write_features), _OK)))
        .where(scope, _A.bundle_id.is_not(None), _A.at >= lo, _A.at < hi)
        .group_by(_A.bundle_id)
    )
    found = rows.all()
    bundle_ids = [bundle_id for bundle_id, *_ in found]
    titles: dict[int, str] = {}
    if bundle_ids:
        titles = dict((await session.execute(select(Bundle.id, Bundle.title).where(Bundle.id.in_(bundle_ids)))).all())
    openable = await list_openable_bundles(session, viewer, list(titles))
    progress = await count_progress(session, sorted(openable))
    out = [
        UsageBundleOut(
            bundle_id=bundle_id,
            title=titles.get(bundle_id) if bundle_id in openable else None,
            is_deleted=bundle_id not in titles,
            is_hidden=bundle_id in titles and bundle_id not in openable,
            people=int(people),
            writes=int(writes or 0),
            progress=progress.get(bundle_id),
        )
        for bundle_id, people, writes in found
    ]
    return sorted(out, key=lambda row: (-row.writes, -row.people, row.bundle_id))


async def build_summary(
    session: AsyncSession, *, days: int, bundle_id: int | None, login_id: str | None, today: date, viewer: str
) -> UsageSummaryOut:
    start = today - timedelta(days=days - 1)
    lo, hi = _start_of(start), _start_of(today + timedelta(days=1))
    previous_lo = _start_of(start - timedelta(days=days))
    conditions = []
    if bundle_id is not None:
        conditions.append(_A.bundle_id == bundle_id)
    if login_id is not None:
        conditions.append(_A.login_id == login_id)
    scope = and_(True, *conditions)

    current, previous = await _count_kpis(session, scope, lo, hi), await _count_kpis(session, scope, previous_lo, lo)
    kpis = [UsageKpiOut(key=key, value=value, previous=previous[key]) for key, value in current.items()]

    # (사람, 날) 짝 — 날마다 활동 사용자 · 사람 표의 활동 날 수 · 14칸 막대가 함께 쓴다(사람 × 날이라 작다)
    dialect = session.bind.dialect.name
    day_column = make_kst_day_column(dialect)
    window_lo = _start_of(min(start, today - timedelta(days=LAST_DAYS - 1)))
    pair_rows = await session.execute(
        select(_A.login_id, day_column, func.count())
        .where(scope, _A.login_id.is_not(None), _A.at >= window_lo, _A.at < hi)
        .group_by(_A.login_id, day_column)
    )
    days_by_person: dict[str, dict[date, int]] = defaultdict(dict)
    people_by_day: dict[date, int] = defaultdict(int)
    for person, raw_day, count in pair_rows.all():
        day = _to_date(raw_day)
        days_by_person[person][day] = int(count)
        if start <= day <= today:
            people_by_day[day] += 1
    daily = [
        UsageDayOut(day=start + timedelta(days=offset), active_users=people_by_day.get(start + timedelta(days=offset), 0))
        for offset in range(days)
    ]

    return UsageSummaryOut(
        days=days,
        kpis=kpis,
        daily=daily,
        features=await _list_features(session, scope, lo, hi),
        people=await _list_people(session, scope, lo, hi, days_by_person, start, today),
        bundles=await _list_bundles(session, scope, lo, hi, viewer),
    )
