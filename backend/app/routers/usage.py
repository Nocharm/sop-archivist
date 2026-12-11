"""Usage admin API — recording switches now; the summary and log lists join in later steps (system.view)."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.activity.recording import RecordingState, load_recording, read_off_since, save_recording
from app.activity.rules import FEATURES, RecordingSetting
from app.db import get_session
from app.models import Employee
from app.routers.admin import KstDatetime

_require_system_view = require_permission("system.view")
# 기록을 끄면 추적이 멈춘다 — 보기만 하는 system.view로는 끌 수 없게(설계 D1)
_require_permission_manage = require_permission("permission.manage")

router = APIRouter(prefix="/api/admin/usage", tags=["usage"])


class FeatureOut(BaseModel):
    key: str
    group: Literal["write", "read"]


class RecordingChangeOut(BaseModel):
    at: KstDatetime
    by: str
    name: str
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
    seen: dict[str, FeatureOut] = {}
    for feature in FEATURES.values():
        seen.setdefault(feature.key, FeatureOut(key=feature.key, group="write" if feature.is_write else "read"))
    return list(seen.values())


async def _build_recording_out(session: AsyncSession, state: RecordingState) -> RecordingOut:
    login_ids = {change.by for change in state.history}
    names: dict[str, str] = {}
    if login_ids:
        rows = await session.execute(select(Employee.login_id, Employee.name).where(Employee.login_id.in_(login_ids)))
        names = {login_id: name for login_id, name in rows.all()}
    return RecordingOut(
        features=_list_features(),
        disabled_groups=sorted(state.setting.disabled_groups),
        disabled_features=sorted(state.setting.disabled_features),
        off_since=read_off_since(state),
        history=[
            RecordingChangeOut(
                at=change.at,
                by=change.by,
                name=names.get(change.by, ""),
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
