"""/api/admin/backups* — 백업 목록 · 받기 · 지금 백업 요청. 권한 · 상태 판정 · 이름 거르기 · 요청 줄 계약을 본다."""

import errno
import os
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.backups import STALE_AFTER_SECONDS
from app.batch_runs import JOB_DB_BACKUP, record_batch_run
from app.models import BatchJobRun
from app.settings import settings
from tests.access_helpers import add_grant, run_in_session

pytestmark = pytest.mark.usefixtures("enforce", "clean_directory", "demo_access")

KEEPER = {"X-Dev-User": "ops.member"}  # 아래 픽스처가 backup.manage를 준다
PROD = {"X-Dev-User": "prod.member"}  # system.view만

BACKUPS = "/api/admin/backups"
RUN = "/api/admin/backups/run"
BATCH_RUNS = "/api/admin/batch-runs"

OLD_DUMP = "sop-archivist_20261210-040001.dump"
NEW_DUMP = "sop-archivist_20261211-040002.dump"


@pytest.fixture
def backup_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(settings, "app_backup_dir", str(tmp_path))
    add_grant("user", "ops.member", permission="backup.manage")
    return tmp_path


def _write_alive(folder: Path, age_seconds: float = 0) -> None:
    alive = folder / ".alive"
    alive.touch()
    stamp = time.time() - age_seconds
    os.utime(alive, (stamp, stamp))


def _write_dump(folder: Path, name: str, size: int) -> None:
    (folder / name).write_bytes(b"d" * size)


def _count_requests() -> int:
    async def _count(session: AsyncSession) -> int:
        return await session.scalar(
            select(func.count()).select_from(BatchJobRun).where(BatchJobRun.outcome == "requested")
        )

    return run_in_session(_count)


def test_state_off_without_setting(client: TestClient, backup_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_backup_dir", "")

    body = client.get(BACKUPS, headers=KEEPER).json()

    assert body == {"state": "off", "files": [], "pending": None, "failed": None}


def test_state_no_sidecar_without_alive(client: TestClient, backup_dir: Path) -> None:
    _write_dump(backup_dir, OLD_DUMP, 3)

    body = client.get(BACKUPS, headers=KEEPER).json()

    assert body["state"] == "no_sidecar"
    assert [item["name"] for item in body["files"]] == [OLD_DUMP]


def test_state_stale_when_alive_old(client: TestClient, backup_dir: Path) -> None:
    _write_alive(backup_dir, age_seconds=STALE_AFTER_SECONDS + 1)

    assert client.get(BACKUPS, headers=KEEPER).json()["state"] == "stale"


def test_state_ready_lists_only_dumps_newest_first(client: TestClient, backup_dir: Path) -> None:
    _write_alive(backup_dir)
    _write_dump(backup_dir, OLD_DUMP, 3)
    _write_dump(backup_dir, NEW_DUMP, 5)
    _write_dump(backup_dir, "pre-restore-20261211-000000.dump", 1)
    _write_dump(backup_dir, NEW_DUMP + ".tmp", 1)

    body = client.get(BACKUPS, headers=KEEPER).json()

    assert body["state"] == "ready"
    assert [(item["name"], item["size"]) for item in body["files"]] == [(NEW_DUMP, 5), (OLD_DUMP, 3)]
    assert body["files"][0]["modified_at"].endswith("+09:00")


def test_run_twice_keeps_one_request(client: TestClient, backup_dir: Path) -> None:
    _write_alive(backup_dir)

    first = client.post(RUN, headers=KEEPER)
    second = client.post(RUN, headers=KEEPER)

    assert first.status_code == 202 and second.status_code == 202
    assert _count_requests() == 1
    row = run_in_session(lambda session: session.get(BatchJobRun, (JOB_DB_BACKUP, "requested")))
    assert row is not None and row.detail == "ops.member"
    assert first.json()["requested_at"] == second.json()["requested_at"]
    pending = client.get(BACKUPS, headers=KEEPER).json()["pending"]
    assert pending["stage"] == "waiting" and pending["since"] == first.json()["requested_at"]
    assert 0 <= pending["age_seconds"] < 60


def test_running_request_is_pending_and_blocks_a_second(client: TestClient, backup_dir: Path) -> None:
    _write_alive(backup_dir)
    run_in_session(lambda session: record_batch_run(session, JOB_DB_BACKUP, "running", "ops.member"))

    response = client.post(RUN, headers=KEEPER)

    assert response.status_code == 202
    assert _count_requests() == 0  # 뜨는 중이면 줄을 더 쌓지 않는다
    assert client.get(BACKUPS, headers=KEEPER).json()["pending"]["stage"] == "running"


@pytest.mark.parametrize(("newer", "shown"), [("failure", True), ("success", False)])
def test_failed_only_when_latest_result_failed(client: TestClient, backup_dir: Path, newer: str, shown: bool) -> None:
    older = "success" if newer == "failure" else "failure"
    run_in_session(lambda session: record_batch_run(session, JOB_DB_BACKUP, older, "x"))
    time.sleep(0.01)
    run_in_session(lambda session: record_batch_run(session, JOB_DB_BACKUP, newer, "pg_dump or verify failed"))

    failed = client.get(BACKUPS, headers=KEEPER).json()["failed"]

    assert (failed is not None) == shown
    if shown:
        assert failed["detail"] == "pg_dump or verify failed"


def _refuse_inside(folder: Path, real: Callable[..., Any]) -> Callable[..., Any]:
    """`real`(Path.stat · Path.iterdir)을 감싸 folder와 그 안에서는 EACCES를 낸다 — 못 읽는 폴더를 권한 비트 없이 흉내 낸다."""

    def call(self: Path, *args: Any, **kwargs: Any) -> Any:
        if self == folder or folder in self.parents:
            raise PermissionError(errno.EACCES, "Permission denied", str(self))
        return real(self, *args, **kwargs)

    return call


def test_unreadable_folder_is_stale_not_500(client: TestClient, backup_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # chmod 000으로 만들지 않는다 — CI 컨테이너는 root라 권한 비트를 무시하고 읽어 버린다(사내 파이프라인에서 이 시험만 실패했다, 2026-12-14)
    _write_alive(backup_dir)
    _write_dump(backup_dir, NEW_DUMP, 1)
    monkeypatch.setattr(Path, "stat", _refuse_inside(backup_dir, Path.stat))
    monkeypatch.setattr(Path, "iterdir", _refuse_inside(backup_dir, Path.iterdir))

    response = client.get(BACKUPS, headers=KEEPER)
    download = client.get(f"{BACKUPS}/{NEW_DUMP}", headers=KEEPER)

    assert response.status_code == 200
    assert response.json()["state"] == "stale" and response.json()["files"] == []
    assert download.status_code == 404


@pytest.mark.parametrize("age", [None, STALE_AFTER_SECONDS + 1])
def test_run_refused_when_sidecar_missing_or_stale(client: TestClient, backup_dir: Path, age: int | None) -> None:
    if age is not None:
        _write_alive(backup_dir, age_seconds=age)

    response = client.post(RUN, headers=KEEPER)

    assert response.status_code == 409
    assert response.json() == {"detail": "backup_unavailable"}
    assert _count_requests() == 0


def test_download_returns_bytes(client: TestClient, backup_dir: Path) -> None:
    _write_dump(backup_dir, NEW_DUMP, 7)

    response = client.get(f"{BACKUPS}/{NEW_DUMP}", headers=KEEPER)

    assert response.status_code == 200
    assert response.content == b"d" * 7
    assert NEW_DUMP in response.headers["content-disposition"]


@pytest.mark.parametrize(
    "name",
    ["..%2F..%2Fetc%2Fpasswd", "pre-restore-20261211-000000.dump", NEW_DUMP + ".tmp", ".alive", "sop-archivist_20261299-000000.dump"],
)
def test_download_rejects_names_outside_pattern(client: TestClient, backup_dir: Path, name: str) -> None:
    for present in ("pre-restore-20261211-000000.dump", NEW_DUMP + ".tmp"):
        _write_dump(backup_dir, present, 1)
    _write_alive(backup_dir)

    response = client.get(f"{BACKUPS}/{name}", headers=KEEPER)

    assert response.status_code == 404


@pytest.mark.parametrize(("method", "path"), [("GET", BACKUPS), ("POST", RUN), ("GET", f"{BACKUPS}/{NEW_DUMP}")])
def test_backup_routes_need_backup_manage(client: TestClient, backup_dir: Path, method: str, path: str) -> None:
    _write_alive(backup_dir)
    _write_dump(backup_dir, NEW_DUMP, 1)

    response = client.request(method, path, headers=PROD)

    assert response.status_code == 403
    assert response.json() == {"detail": "missing permission: backup.manage"}


def test_batch_runs_hide_pending_rows(client: TestClient) -> None:
    run_in_session(lambda session: record_batch_run(session, JOB_DB_BACKUP, "success", "x.dump (1K)"))
    run_in_session(lambda session: record_batch_run(session, JOB_DB_BACKUP, "requested", "ops.member"))
    run_in_session(lambda session: record_batch_run(session, JOB_DB_BACKUP, "running", "qa.member"))

    runs = client.get(BATCH_RUNS, headers=PROD).json()

    assert [(run["job"], run["outcome"]) for run in runs] == [("db_backup", "success")]
