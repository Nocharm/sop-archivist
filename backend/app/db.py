"""Async database engine, session factory, and Alembic migration runner."""

import asyncio
from collections.abc import AsyncGenerator
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import event, inspect, pool, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import app.sop.models  # noqa: F401  (SOP 표를 Base.metadata에 등록)
from app.models import Base
from app.settings import settings

__all__ = ["Base", "OldSchemaError", "SessionLocal", "engine", "get_session", "read_schema_state", "run_migrations"]

# v1(문장 잇기 앱)에만 있던 표 — v2 리비전 번호가 옛 번호와 겹치게 되어도 옛 DB를 가려낸다
V1_MARKER_TABLE = "unit_decisions"


class OldSchemaError(RuntimeError):
    """DB가 v1 스키마다 — v2는 옛 자료를 옮기지 않으므로 비운 뒤에만 올린다(docs/deploy/v2-reset.md)."""

    def __init__(self, revision: str) -> None:
        super().__init__(f"old v1 schema found (revision {revision}); wipe the database first — docs/deploy/v2-reset.md")
        self.revision = revision

# alembic.ini는 패키지 위치 기준으로 찾는다 — 프로세스 cwd(컨테이너·서비스 매니저마다 다름)에 기대지 않는다.
_ALEMBIC_INI = Path(__file__).resolve().parent.parent / "alembic.ini"

# hide_parameters: DB 오류 메시지에 바인딩 값([parameters: …])을 싣지 않는다 — 값이 SOP 원문일 수 있고 500의 트레이스백은 로그에 남는다
engine = create_async_engine(settings.database_url, hide_parameters=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)

if engine.dialect.name == "sqlite":

    @event.listens_for(engine.sync_engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection: object, _record: object) -> None:
        # sqlite는 연결마다 FK를 꺼 둔다 — 운영(PG)과 달리 cascade·참조 무결성이 조용히 빠진다.
        cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def _read_schema_state(connection: Connection) -> tuple[str | None, bool]:
    inspector = inspect(connection)
    if not inspector.has_table("alembic_version"):
        return None, False
    revision = connection.execute(text("SELECT version_num FROM alembic_version")).scalar()
    return revision, inspector.has_table(V1_MARKER_TABLE)


async def read_schema_state(database_url: str) -> tuple[str | None, bool]:
    """(지금 Alembic 리비전, v1 표가 있는지) — 빈 DB면 (None, False). 일회성 엔진으로 읽는다(앱 풀과 섞지 않는다)."""
    connectable = create_async_engine(database_url, poolclass=pool.NullPool, hide_parameters=True)
    try:
        async with connectable.connect() as connection:
            return await connection.run_sync(_read_schema_state)
    finally:
        await connectable.dispose()


def _ensure_v2_schema(config: Config, database_url: str) -> None:
    """옛 v1 DB면 OldSchemaError — 리비전이 v2 목록에 없거나 v1에만 있던 표가 남아 있다. 빈 DB와 v2 DB는 지난다."""
    revision, has_v1_table = asyncio.run(read_schema_state(database_url))
    known = {script.revision for script in ScriptDirectory.from_config(config).walk_revisions()}
    if revision is not None and (revision not in known or has_v1_table):
        raise OldSchemaError(revision)


def run_migrations(database_url: str | None = None) -> None:
    """DB를 Alembic head까지 올린다. 비우면 settings.database_url. 옛 v1 DB면 아무것도 바꾸지 않고 OldSchemaError.

    동기 함수다 — env.py와 스키마 확인이 asyncio.run을 쓰므로 실행 중인 이벤트 루프 안에서 직접 부르면 실패한다.
    lifespan에서는 asyncio.to_thread로 부른다.
    """
    config = Config(str(_ALEMBIC_INI))
    if database_url:
        # configparser 보간: URL의 % (인코딩된 비밀번호 등)는 %%로 이스케이프해야 한다.
        config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    # env.py의 fileConfig가 앱 로깅(uvicorn·루트 핸들러)을 덮어쓰지 않게 한다. CLI 실행은 그대로 적용.
    config.attributes["configure_logger"] = False
    _ensure_v2_schema(config, database_url or settings.database_url)
    command.upgrade(config, "head")


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    async with SessionLocal() as session:
        yield session
