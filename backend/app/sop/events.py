"""묶음 쓰기 기록 — 사람이 한 쓰기를 ID로 가리키는 추가 전용 한 줄(되돌리기 재료, 원문 글은 담지 않는다)."""

from collections.abc import Mapping

from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import BundleEvent


def record_event(
    session: AsyncSession, *, bundle_id: int, actor: str, kind: str, payload: Mapping[str, object] | None = None
) -> BundleEvent:
    """행만 추가한다 — 커밋은 호출부가 해서 변경과 기록이 한 트랜잭션으로 묶이게 한다. id는 flush 뒤에 생긴다."""
    event = BundleEvent(bundle_id=bundle_id, actor=actor, kind=kind, payload=dict(payload or {}))
    session.add(event)
    return event
