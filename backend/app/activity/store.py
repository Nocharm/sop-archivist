"""Writes one activity row in its own short session — a failure logs one line and never reaches the request."""

import logging
from dataclasses import asdict, dataclass

from app.activity.rules import RecordingSetting
from app.db import SessionLocal
from app.models import ActivityEvent

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ActivityRow:
    """ActivityEvent 한 줄 — 칸 이름이 모델과 같다(at은 모델 기본값 KST)."""

    login_id: str | None
    method: str
    route: str
    feature: str | None
    status: int
    duration_ms: int
    bundle_id: int | None
    request_id: str


async def write_activity(row: ActivityRow) -> None:
    try:
        async with SessionLocal() as session:
            session.add(ActivityEvent(**asdict(row)))
            await session.commit()
    except Exception as exc:  # noqa: BLE001 — 기록 실패(DB 잠김 등)가 이미 나간 응답이나 요청을 깨면 안 된다
        # 예외 메시지에는 SQL 매개변수가 실릴 수 있어 클래스 이름만
        logger.warning("activity record failed: %s", type(exc).__name__)


def get_cached_recording() -> RecordingSetting:
    """Task 4가 app_settings에서 읽은 설정으로 바꾸기 전까지의 자리 — 전부 켜짐."""
    return RecordingSetting()
