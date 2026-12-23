"""Usage log lists — error/slow requests and write rows merged with permission changes, newest first with a cursor."""

from datetime import datetime
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy import ColumnElement, Select, and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.resolve import get_effective_access
from app.activity.rules import ERROR_STATUS, list_write_feature_keys
from app.activity.summary import list_openable_bundles
from app.models import AccessAuditEvent, ActivityEvent, Employee
from app.routers.admin import KstDatetime
from app.settings import settings
from app.sop.models import Bundle

ACCESS_FEATURE = "access"  # 쓰기 기록 거름에서 권한 변경 줄을 고르는 값
PERMISSION_MANAGE = "permission.manage"
WriteKind = Literal["activity", "access"]


NO_NAMES = {"name": "", "korean_name": ""}


class RequestRowOut(BaseModel):
    id: int
    at: KstDatetime
    method: str
    route: str
    feature: str | None
    status: int
    duration_ms: int
    login_id: str | None
    name: str
    korean_name: str
    request_id: str


class WriteRowOut(BaseModel):
    key: str  # 이어 받기 커서 — "<at ISO>~<kind>~<id>"
    at: KstDatetime
    kind: WriteKind
    login_id: str
    name: str
    korean_name: str
    feature: str | None
    route: str | None
    bundle_id: int | None
    bundle_title: str | None  # 지운 묶음 · 보는 사람이 못 여는 묶음은 None
    status: int | None
    action: str | None
    detail: dict[str, Any] | None


async def _load_names(session: AsyncSession, login_ids: set[str]) -> dict[str, dict[str, str]]:
    """login_id → {name, korean_name} — 어느 쪽을 보일지는 화면 언어가 정한다. 명부에 없으면 결과에 없다(NO_NAMES)."""
    if not login_ids:
        return {}
    rows = await session.execute(select(Employee.login_id, Employee.name, Employee.korean_name).where(Employee.login_id.in_(login_ids)))
    return {login_id: {"name": name, "korean_name": korean_name} for login_id, name, korean_name in rows.all()}


async def list_requests(
    session: AsyncSession, *, kind: Literal["error", "slow"], before: int | None, limit: int
) -> list[RequestRowOut]:
    condition = ActivityEvent.status >= ERROR_STATUS if kind == "error" else ActivityEvent.duration_ms >= settings.activity_slow_ms
    query = select(ActivityEvent).where(condition)
    if before is not None:
        anchor = await session.get(ActivityEvent, before)
        if anchor is None:
            raise HTTPException(status_code=404, detail="request row not found")
        # 시각이 같은 줄도 건너뛰지 않게 정렬과 같은 (시각, id)로 끊는다
        query = query.where(
            or_(ActivityEvent.at < anchor.at, and_(ActivityEvent.at == anchor.at, ActivityEvent.id < anchor.id))
        )
    rows = (await session.scalars(query.order_by(ActivityEvent.at.desc(), ActivityEvent.id.desc()).limit(limit))).all()
    names = await _load_names(session, {row.login_id for row in rows if row.login_id})
    return [
        RequestRowOut(
            id=row.id, at=row.at, method=row.method, route=row.route, feature=row.feature, status=row.status,
            duration_ms=row.duration_ms, login_id=row.login_id, **names.get(row.login_id or "", NO_NAMES),
            request_id=row.request_id,
        )
        for row in rows
    ]


def _parse_cursor(before: str) -> tuple[datetime, WriteKind, int]:
    try:
        at_text, kind, id_text = before.split("~")
        if kind not in ("activity", "access"):
            raise ValueError(kind)
        return datetime.fromisoformat(at_text), kind, int(id_text)  # type: ignore[return-value]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="invalid cursor") from exc


def _before(at_column: ColumnElement, id_column: ColumnElement, kind: WriteKind, cursor: tuple[datetime, WriteKind, int]) -> ColumnElement:
    """정렬 (시각, 종류, id) 내림차순에서 커서보다 뒤 — 종류는 표마다 하나라 시각이 같을 때의 비교만 달라진다."""
    at, cursor_kind, cursor_id = cursor
    if kind < cursor_kind:
        return at_column <= at
    if kind > cursor_kind:
        return at_column < at
    return or_(at_column < at, and_(at_column == at, id_column < cursor_id))


def _make_key(at: datetime, kind: WriteKind, row_id: int) -> str:
    return f"{at.isoformat()}~{kind}~{row_id}"


def build_activity_write_query(*, login_id: str | None, bundle_id: int | None, feature: str | None) -> Select | None:
    """쓰기 기록의 활동 줄 질의(정렬 · 범위 없이) — 목록과 CSV가 같은 거름을 쓴다. 고른 기능이 쓰기가 아니면 None."""
    # 권한 변경은 권한 기록 줄이 더 자세하다 — 같은 일의 활동 줄(access.*)은 빼고 한 번만 보인다
    write_keys = [key for key in list_write_feature_keys() if not key.startswith("access.")]
    if feature not in (None, "") and feature not in write_keys:
        return None
    query = select(ActivityEvent).where(
        ActivityEvent.feature.in_([feature] if feature else write_keys), ActivityEvent.status < 400
    )
    if login_id:
        query = query.where(ActivityEvent.login_id == login_id)
    if bundle_id is not None:
        query = query.where(ActivityEvent.bundle_id == bundle_id)
    return query


async def can_see_access_rows(session: AsyncSession, viewer: str) -> bool:
    """권한 변경 줄은 permission.manage가 있을 때만 — system.view만으로 권한 기록이 새로 보이지 않게(제품 명세 §2.3 사용 현황 U6)."""
    return PERMISSION_MANAGE in (await get_effective_access(session, viewer)).permissions


def build_access_write_query(
    *, can_see_access: bool, login_id: str | None, bundle_id: int | None, feature: str | None
) -> Select | None:
    """쓰기 기록의 권한 줄 질의(정렬 · 범위 없이) — 못 보는 사람 · 묶음 거름 · 다른 기능 거름이면 None."""
    if not can_see_access or bundle_id is not None or feature not in (None, "", ACCESS_FEATURE):
        return None
    query = select(AccessAuditEvent)
    if login_id:
        query = query.where(AccessAuditEvent.actor == login_id)
    return query


async def list_writes(
    session: AsyncSession, *, viewer: str, login_id: str | None, bundle_id: int | None, feature: str | None,
    before: str | None, limit: int,
) -> list[WriteRowOut]:
    cursor = _parse_cursor(before) if before else None
    rows: list[tuple[tuple[datetime, str, int], WriteRowOut]] = []

    query = build_activity_write_query(login_id=login_id, bundle_id=bundle_id, feature=feature)
    if query is not None:
        if cursor is not None:
            query = query.where(_before(ActivityEvent.at, ActivityEvent.id, "activity", cursor))
        events = (await session.scalars(query.order_by(ActivityEvent.at.desc(), ActivityEvent.id.desc()).limit(limit))).all()
        bundle_ids = sorted({event.bundle_id for event in events if event.bundle_id is not None})
        titles: dict[int, str] = {}
        if bundle_ids:
            titles = dict((await session.execute(select(Bundle.id, Bundle.title).where(Bundle.id.in_(bundle_ids)))).all())
        openable = await list_openable_bundles(session, viewer, sorted(titles))
        for event in events:
            # at은 모델(KstDatetime)이 KST로 맞춘다 — 두 표의 시각을 같은 기준으로 견주려고 out.at으로 줄 세운다
            out = WriteRowOut(
                key="", at=event.at, kind="activity", login_id=event.login_id or "", **NO_NAMES, feature=event.feature,
                route=event.route, bundle_id=event.bundle_id,
                bundle_title=titles.get(event.bundle_id) if event.bundle_id in openable else None,
                status=event.status, action=None, detail=None,
            )
            rows.append(((out.at, "activity", event.id), out))

    query = build_access_write_query(
        can_see_access=await can_see_access_rows(session, viewer), login_id=login_id, bundle_id=bundle_id,
        feature=feature,
    )
    if query is not None:
        if cursor is not None:
            query = query.where(_before(AccessAuditEvent.occurred_at, AccessAuditEvent.id, "access", cursor))
        audits = (
            await session.scalars(
                query.order_by(AccessAuditEvent.occurred_at.desc(), AccessAuditEvent.id.desc()).limit(limit)
            )
        ).all()
        for audit in audits:
            out = WriteRowOut(
                key="", at=audit.occurred_at, kind="access", login_id=audit.actor, **NO_NAMES, feature=ACCESS_FEATURE,
                route=None, bundle_id=None, bundle_title=None, status=None, action=audit.action, detail=audit.detail,
            )
            rows.append(((out.at, "access", audit.id), out))

    rows.sort(key=lambda item: item[0], reverse=True)
    picked = rows[:limit]
    names = await _load_names(session, {out.login_id for _, out in picked if out.login_id})
    return [
        out.model_copy(update={"key": _make_key(at, kind, row_id), **names.get(out.login_id, NO_NAMES)})  # type: ignore[arg-type]
        for (at, kind, row_id), out in picked
    ]
