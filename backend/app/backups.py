"""DB 백업 목록 · 받기 · 지금 백업 요청 — db-backup 사이드카가 쓰는 폴더를 읽기만 하고, 요청은 batch_job_runs 줄로 남긴다.

사이드카(scripts/db-backup.sh)와 계약: 덤프 이름 꼴(PREFIX), 바퀴마다 갱신하는 .alive, ('db_backup', 'requested') 줄.
backend는 폴더를 읽기 전용으로 붙인다(compose) — 덤프를 지우거나 고치는 길을 두지 않는다. 설계: docs/superpowers/specs/2026-12-12-backup-admin-design.md
"""

import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app import clock
from app.batch_runs import JOB_DB_BACKUP, record_batch_run
from app.models import BatchJobRun

# 목록 · 받기에 내보내는 이름 — 사이드카 PREFIX와 같다. pre-restore-* · *.tmp · .alive는 밖. 경로 구분자가 못 들어가 받기가 폴더를 벗어나지 않는다
BACKUP_NAME_RE = re.compile(r"^sop-archivist_\d{8}-\d{6}\.dump$")
# 사이드카가 5초마다 .alive를 갱신한다 — 이만큼(초) 그대로면 멈춘 것으로 본다. 덤프 실패 뒤 60초 쉬는 동안도 이보다 짧다
STALE_AFTER_SECONDS = 120
ALIVE_FILE = ".alive"
REQUESTED = "requested"  # batch_job_runs.outcome — 사이드카가 지우며 집는다

BackupState = Literal["off", "no_sidecar", "stale", "ready"]


@dataclass(frozen=True)
class BackupFile:
    name: str
    size: int
    modified_at: datetime


def read_backup_state(backup_dir: str, now_ts: float) -> BackupState:
    """설정이 없으면 off, 사이드카 표지가 없으면 no_sidecar(개발 스택 · 로컬), 오래됐으면 stale, 아니면 ready."""
    if not backup_dir:
        return "off"
    alive = Path(backup_dir) / ALIVE_FILE
    try:
        age = now_ts - alive.stat().st_mtime
    except FileNotFoundError:
        return "no_sidecar"
    return "stale" if age > STALE_AFTER_SECONDS else "ready"


def list_backup_files(backup_dir: str) -> list[BackupFile]:
    """정해진 이름 꼴의 덤프만, 최신 먼저(이름이 시각이라 이름 차례)."""
    if not backup_dir:
        return []
    folder = Path(backup_dir)
    if not folder.is_dir():
        return []
    files = []
    for path in folder.iterdir():
        if not BACKUP_NAME_RE.match(path.name) or not path.is_file():
            continue
        stat = path.stat()
        files.append(BackupFile(path.name, stat.st_size, datetime.fromtimestamp(stat.st_mtime, tz=clock.KST)))
    return sorted(files, key=lambda item: item.name, reverse=True)


def find_backup_file(backup_dir: str, name: str) -> Path | None:
    if not backup_dir or not BACKUP_NAME_RE.match(name):
        return None
    path = Path(backup_dir) / name
    return path if path.is_file() else None


async def request_backup(session: AsyncSession, login_id: str) -> datetime:
    """('db_backup', 'requested') 한 줄 — 이미 있으면 시각 · 요청자만 새로(두 번 눌러도 덤프 하나)."""
    await record_batch_run(session, JOB_DB_BACKUP, REQUESTED, login_id)
    row = await session.get(BatchJobRun, (JOB_DB_BACKUP, REQUESTED))
    assert row is not None  # 방금 썼다
    return row.ran_at


async def read_pending_request(session: AsyncSession) -> datetime | None:
    row = await session.get(BatchJobRun, (JOB_DB_BACKUP, REQUESTED))
    return None if row is None else row.ran_at
