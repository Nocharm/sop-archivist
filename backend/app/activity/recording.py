"""Recording switches in app_settings — load, save with history, the in-process cache the middleware reads, and off-since."""

from dataclasses import dataclass
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.activity.rules import FEATURES, GROUPS, RecordingSetting, is_switchable
from app.clock import now
from app.db import SessionLocal
from app.models import AppSetting

RECORDING_KEY = "activity.recording"
HISTORY_MAX = 200  # 바뀐 이력 줄 수 — 넘으면 오래된 것부터 버린다(그보다 앞의 "꺼진 기간"은 첫 남은 줄부터로 보인다)


@dataclass(frozen=True)
class RecordingChange:
    at: datetime
    by: str
    setting: RecordingSetting


@dataclass(frozen=True)
class RecordingState:
    setting: RecordingSetting
    history: list[RecordingChange]  # 최신이 끝


# 단일 워커라 프로세스 메모리 한 칸 — 미들웨어가 요청마다 DB를 읽지 않게. 기동 때 warm, 저장 때 교체
_cached = RecordingSetting()


def get_cached_recording() -> RecordingSetting:
    return _cached


def _to_setting(raw: dict) -> RecordingSetting:
    # 늘 남기는 기능(rules.ALWAYS_RECORDED)을 끈 옛 저장값은 읽을 때 버린다 — 화면이 그 이름을 되보내 저장이 422가 되지 않게
    return RecordingSetting(
        disabled_groups=frozenset(raw.get("disabled_groups", [])),
        disabled_features=frozenset(key for key in raw.get("disabled_features", []) if is_switchable(key)),
    )


def _to_json(setting: RecordingSetting) -> dict:
    return {"disabled_groups": sorted(setting.disabled_groups), "disabled_features": sorted(setting.disabled_features)}


def _to_state(value: dict | None) -> RecordingState:
    if not value:
        return RecordingState(RecordingSetting(), [])
    history = [
        RecordingChange(at=datetime.fromisoformat(item["at"]), by=item["by"], setting=_to_setting(item))
        for item in value.get("history", [])
    ]
    return RecordingState(_to_setting(value), history)


async def load_recording(session: AsyncSession) -> RecordingState:
    row = await session.get(AppSetting, RECORDING_KEY)
    return _to_state(row.value if row is not None else None)


def _check_keys(setting: RecordingSetting) -> None:
    unknown_groups = sorted(setting.disabled_groups - set(GROUPS))
    # 늘 남기는 기능은 끌 수 있는 기능이 아니다 — 모르는 이름과 같이 거절한다
    unknown_features = sorted(setting.disabled_features - {feature.key for feature in FEATURES.values() if is_switchable(feature.key)})
    if unknown_groups or unknown_features:
        raise HTTPException(
            status_code=422, detail={"unknown_groups": unknown_groups, "unknown_features": unknown_features}
        )


async def save_recording(session: AsyncSession, setting: RecordingSetting, login_id: str) -> RecordingState:
    """설정을 바꾸고 이력에 한 줄 — 커밋 뒤에 캐시를 바꿔 다음 요청부터 바로 적용된다."""
    global _cached  # noqa: PLW0603 — 단일 워커 프로세스의 설정 캐시 한 칸
    _check_keys(setting)
    state = await load_recording(session)
    history = [*state.history, RecordingChange(at=now(), by=login_id, setting=setting)][-HISTORY_MAX:]
    value = {
        **_to_json(setting),
        "history": [{"at": change.at.isoformat(), "by": change.by, **_to_json(change.setting)} for change in history],
    }
    row = await session.get(AppSetting, RECORDING_KEY)
    if row is None:
        session.add(AppSetting(key=RECORDING_KEY, value=value))
    else:
        row.value = value
        row.updated_at = now()
    await session.commit()
    _cached = setting
    return RecordingState(setting, history)


async def warm_recording_cache() -> None:
    global _cached  # noqa: PLW0603 — 단일 워커 프로세스의 설정 캐시 한 칸
    async with SessionLocal() as session:
        _cached = (await load_recording(session)).setting


def _list_off_keys(setting: RecordingSetting) -> set[str]:
    return {f"group:{key}" for key in setting.disabled_groups} | {f"feature:{key}" for key in setting.disabled_features}


def read_off_since(state: RecordingState) -> dict[str, datetime]:
    """지금 꺼진 항목마다 끊김 없이 꺼져 온 첫 시각 — 이력을 뒤에서부터 걸어 켜진 줄을 만나면 멈춘다."""
    since: dict[str, datetime] = {}
    for key in _list_off_keys(state.setting):
        first: datetime | None = None
        for change in reversed(state.history):
            if key not in _list_off_keys(change.setting):
                break
            first = change.at
        if first is not None:
            since[key] = first
    return since
