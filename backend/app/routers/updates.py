"""관리 > Updates — CHANGELOG에서 읽은 업데이트 기록(system.view). 읽기 · 판정은 app/changelog.py."""

import asyncio
from datetime import date

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.access.deps import require_permission
from app.changelog import EntryKind, EntryStatus, read_update_log, resolve_changelog_root

router = APIRouter(prefix="/api/admin/updates", tags=["updates"], dependencies=[Depends(require_permission("system.view"))])


class BuildOut(BaseModel):
    version: str
    date: date
    title: str
    text: str


class UpdateEntryOut(BaseModel):
    kind: EntryKind
    status: EntryStatus
    version: str
    date: date
    deployed_on: date | None
    deployed_with: str | None
    summary: str
    topics: list[str]
    build_count: int
    builds: list[BuildOut]


class UpdateLogOut(BaseModel):
    """최신 먼저. production · tagged · dev는 운영 · 마지막 태그 · 마지막 개발 빌드의 번호(없으면 null)."""

    entries: list[UpdateEntryOut]
    production: str | None
    tagged: str | None
    dev: str | None


@router.get("", response_model=UpdateLogOut)
async def get_update_log() -> UpdateLogOut:
    # 파일 두 개(~150KB)를 읽어 나누는 일 — 이벤트 루프를 막지 않게 스레드에서
    log = await asyncio.to_thread(read_update_log, resolve_changelog_root())
    return UpdateLogOut.model_validate(log, from_attributes=True)
