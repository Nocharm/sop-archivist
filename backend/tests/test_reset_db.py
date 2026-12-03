"""scripts.reset_db — 거부 판정(직원 데이터가 든 postgres, 운영 의심은 지우지 않는다), 임시 sqlite 자식 프로세스로 다시 만들기."""

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory

from scripts.reset_db import should_refuse_reset

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _run_reset(database_path: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "scripts.reset_db"],
        cwd=BACKEND_DIR, env={**os.environ, "DATABASE_URL": f"sqlite+aiosqlite:///{database_path}"},
        capture_output=True, text=True, encoding="utf-8", timeout=120, check=False,
    )


def _get_script_head() -> str | None:
    """지금 코드의 Alembic head — 모듈이 리비전을 더할 때마다 시험을 고치지 않게 리비전 폴더에서 읽는다."""
    return ScriptDirectory.from_config(Config(str(BACKEND_DIR / "alembic.ini"))).get_current_head()


def _list_tables(database_path: Path) -> set[str]:
    with sqlite3.connect(database_path) as connection:
        return {name for name, in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}


def test_reset_refuses_postgres_with_hr_rows() -> None:
    assert should_refuse_reset(is_postgres=True, hr_rows=3) is True
    assert should_refuse_reset(is_postgres=False, hr_rows=3) is False  # 로컬 sqlite는 데모 리셋이 본래 용도
    assert should_refuse_reset(is_postgres=True, hr_rows=0) is False  # 새로 만든 빈 postgres


def test_reset_builds_the_schema_and_seeds_the_demo_directory(tmp_path: Path) -> None:
    database_path = tmp_path / "reset.db"

    first = _run_reset(database_path)
    second = _run_reset(database_path)  # 이미 v2인 DB는 base로 내렸다 다시 올린다

    assert first.returncode == 0, first.stderr
    assert second.returncode == 0, second.stderr
    with sqlite3.connect(database_path) as connection:
        employees = connection.execute("SELECT count(*) FROM employees").fetchone()[0]
        grants = connection.execute("SELECT count(*) FROM access_grants").fetchone()[0]
        revision = connection.execute("SELECT version_num FROM alembic_version").fetchone()[0]
    assert (employees, grants, revision) == (5, 3, _get_script_head())


def test_reset_wipes_an_old_v1_database(tmp_path: Path) -> None:
    # 옛 backend/dev.db — 리비전 파일이 없어 내릴 수 없으니 표를 모두 지우고 기준선부터 다시 만든다
    database_path = tmp_path / "v1.db"
    with sqlite3.connect(database_path) as connection:
        connection.execute("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)")
        connection.execute("INSERT INTO alembic_version (version_num) VALUES ('0043')")
        connection.execute("CREATE TABLE unit_decisions (id INTEGER PRIMARY KEY)")
        connection.execute("CREATE TABLE employees (login_id VARCHAR(100) PRIMARY KEY, source VARCHAR(10))")

    result = _run_reset(database_path)

    assert result.returncode == 0, result.stderr
    assert "dropped the old v1 tables (revision 0043)" in result.stdout
    tables = _list_tables(database_path)
    assert "unit_decisions" not in tables and {"bundles", "bundle_members", "employees"} <= tables
