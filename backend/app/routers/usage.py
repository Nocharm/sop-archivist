"""Usage admin API — recording switches, the summary, the error/slow and write lists and the person card (system.view)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from fastapi.responses import StreamingResponse
from pydantic import AfterValidator, BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.activity.export import MONTH_PATTERN, ExportKind, build_month_range, make_filename, stream_usage_csv
from app.activity.recording import RecordingState, load_recording, read_off_since, save_recording
from app.activity.rules import FEATURES, RecordingSetting, is_switchable
from app.activity.person_card import UsagePersonCardOut, load_person_card
from app.activity.lists import RequestRowOut, WriteRowOut, list_requests, list_writes
from app.activity.summary import UsageSummaryOut, build_summary
from app.clock import now
from app.db import get_session
from app.models import Employee
from app.routers.admin import KstDatetime

_require_system_view = require_permission("system.view")
# 기록을 끄면 추적이 멈춘다 — 보기만 하는 system.view로는 끌 수 없게(사용자 결정 2026-12-11 — 제품 명세 §2.3 사용 현황 U2)
_require_permission_manage = require_permission("permission.manage")

router = APIRouter(prefix="/api/admin/usage", tags=["usage"])

LIST_LIMIT_DEFAULT = 50
LIST_LIMIT_MAX = 200  # 한 번에 받는 목록 줄 상한 — 넘으면 422
SUMMARY_DAYS = (7, 30, 90)  # 화면의 기간 단추 — 그 밖은 422(질의 문자열은 Literal[int]로 바뀌지 않아 검사기로)


def _check_days(value: int) -> int:
    if value not in SUMMARY_DAYS:
        raise ValueError(f"days must be one of {SUMMARY_DAYS}")
    return value


class FeatureOut(BaseModel):
    key: str
    group: Literal["write", "read"]


class RecordingChangeOut(BaseModel):
    at: KstDatetime
    by: str
    name: str
    korean_name: str
    disabled_groups: list[str]
    disabled_features: list[str]


class RecordingOut(BaseModel):
    features: list[FeatureOut]
    disabled_groups: list[str]
    disabled_features: list[str]
    off_since: dict[str, KstDatetime]
    history: list[RecordingChangeOut]


class RecordingIn(BaseModel):
    disabled_groups: list[str]
    disabled_features: list[str]


def _list_features() -> list[FeatureOut]:
    """기록 설정 화면이 스위치로 그릴 기능 — 늘 남기는 기능(rules.ALWAYS_RECORDED)은 끌 수 없어 싣지 않는다."""
    seen: dict[str, FeatureOut] = {}
    for feature in FEATURES.values():
        if not is_switchable(feature.key):
            continue
        seen.setdefault(feature.key, FeatureOut(key=feature.key, group="write" if feature.is_write else "read"))
    return list(seen.values())


async def _build_recording_out(session: AsyncSession, state: RecordingState) -> RecordingOut:
    login_ids = {change.by for change in state.history}
    names: dict[str, tuple[str, str]] = {}
    if login_ids:
        rows = await session.execute(select(Employee.login_id, Employee.name, Employee.korean_name).where(Employee.login_id.in_(login_ids)))
        names = {login_id: (name, korean_name) for login_id, name, korean_name in rows.all()}
    return RecordingOut(
        features=_list_features(),
        disabled_groups=sorted(state.setting.disabled_groups),
        disabled_features=sorted(state.setting.disabled_features),
        off_since=read_off_since(state),
        history=[
            RecordingChangeOut(
                at=change.at,
                by=change.by,
                name=names.get(change.by, ("", ""))[0],
                korean_name=names.get(change.by, ("", ""))[1],
                disabled_groups=sorted(change.setting.disabled_groups),
                disabled_features=sorted(change.setting.disabled_features),
            )
            for change in state.history
        ],
    )


@router.get("/recording", response_model=RecordingOut, dependencies=[Depends(_require_system_view)])
async def get_recording(session: AsyncSession = Depends(get_session)) -> RecordingOut:
    return await _build_recording_out(session, await load_recording(session))


@router.put("/recording", response_model=RecordingOut, dependencies=[Depends(_require_system_view)])
async def put_recording(
    body: RecordingIn,
    login_id: str = Depends(_require_permission_manage),
    session: AsyncSession = Depends(get_session),
) -> RecordingOut:
    setting = RecordingSetting(
        disabled_groups=frozenset(body.disabled_groups), disabled_features=frozenset(body.disabled_features)
    )
    state = await save_recording(session, setting, login_id)
    return await _build_recording_out(session, state)


@router.get("/summary", response_model=UsageSummaryOut)
async def get_summary(
    days: Annotated[int, Query(), AfterValidator(_check_days)] = 7,
    bundle_id: int | None = Query(None),
    login_id: str | None = Query(None, max_length=100),
    viewer: str = Depends(_require_system_view),
    session: AsyncSession = Depends(get_session),
) -> UsageSummaryOut:
    return await build_summary(
        session, days=days, bundle_id=bundle_id, login_id=login_id, today=now().date(), viewer=viewer
    )


@router.get("/requests", response_model=list[RequestRowOut], dependencies=[Depends(_require_system_view)])
async def get_requests(
    kind: Literal["error", "slow"],
    before: int | None = Query(None, ge=1),
    limit: int = Query(LIST_LIMIT_DEFAULT, ge=1, le=LIST_LIMIT_MAX),
    session: AsyncSession = Depends(get_session),
) -> list[RequestRowOut]:
    return await list_requests(session, kind=kind, before=before, limit=limit)


@router.get("/writes", response_model=list[WriteRowOut])
async def get_writes(
    login_id: str | None = Query(None, max_length=100),
    bundle_id: int | None = Query(None),
    feature: str | None = Query(None, max_length=50),
    before: str | None = Query(None, max_length=80),
    limit: int = Query(LIST_LIMIT_DEFAULT, ge=1, le=LIST_LIMIT_MAX),
    viewer: str = Depends(_require_system_view),
    session: AsyncSession = Depends(get_session),
) -> list[WriteRowOut]:
    # 권한 변경 줄은 permission.manage가 있을 때만 섞는다 — system.view만으로 권한 기록이 새로 보이지 않게(제품 명세 §2.3 사용 현황 U6)
    return await list_writes(
        session, viewer=viewer, login_id=login_id, bundle_id=bundle_id, feature=feature, before=before, limit=limit
    )

@router.get("/export")
async def get_export(
    kind: ExportKind,
    from_month: str = Query(alias="from", pattern=MONTH_PATTERN),
    to_month: str = Query(alias="to", pattern=MONTH_PATTERN),
    viewer: str = Depends(_require_system_view),
) -> StreamingResponse:
    # 달 범위 검사는 경계에서 — 응답이 흐르기 시작한 뒤에는 상태 코드를 바꿀 수 없다
    try:
        span = build_month_range(from_month, to_month, now().date())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    filename = make_filename(kind, from_month, to_month)
    return StreamingResponse(
        stream_usage_csv(kind, span, viewer),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

@router.get("/people/{login_id}", response_model=UsagePersonCardOut, dependencies=[Depends(_require_system_view)])
async def get_person_card(
    login_id: str = Path(max_length=100),
    session: AsyncSession = Depends(get_session),
) -> UsagePersonCardOut:
    return await load_person_card(session, login_id)
