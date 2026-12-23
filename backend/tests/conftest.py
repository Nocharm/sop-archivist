"""Test fixtures — fresh DB per session (sqlite, or postgres with TEST_POSTGRES_URL), app client with lifespan (migrations)."""

import asyncio
import os
import pathlib
from collections.abc import Iterator

from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

# app.settings import 전에 테스트 DB로 고정 — 개발용 dev.db를 건드리지 않는다.
# cwd와 무관하게 backend/ 아래 같은 파일을 쓰고(.gitignore의 test_*.db), 세션마다 새로 시작한다.
# pytest-xdist 작업자(gw0, gw1 …)는 저마다 파일을 따로 써서 서로의 정리·시드를 밟지 않는다.
_WORKER = os.environ.get("PYTEST_XDIST_WORKER", "")
_TEST_DB = pathlib.Path(__file__).resolve().parent.parent / (f"test_sopa_{_WORKER}.db" if _WORKER else "test_sopa.db")
# TEST_POSTGRES_URL을 주면 운영과 같은 postgres에서 돈다(postgresql+asyncpg://…/postgres — 빈 시험 서버만, 작업자마다 DB를 지우고 새로 만든다).
# sqlite가 못 잡는 것(길이 상한 · FOR UPDATE · 부분 유일 색인 · 시간대)을 본다 — docs/qa/verification-commands.md
_POSTGRES_URL = os.environ.get("TEST_POSTGRES_URL", "")
IS_POSTGRES = bool(_POSTGRES_URL)
_TEST_DB.unlink(missing_ok=True)


async def _recreate_postgres_db(name: str) -> None:
    admin = create_async_engine(_POSTGRES_URL, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        async with admin.connect() as connection:
            await connection.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
            await connection.execute(text(f'CREATE DATABASE "{name}"'))
    finally:
        await admin.dispose()


if IS_POSTGRES:
    _db_name = f"test_sopa_{_WORKER or 'main'}"  # 이 이름의 DB만 지운다
    asyncio.run(_recreate_postgres_db(_db_name))
    os.environ["DATABASE_URL"] = make_url(_POSTGRES_URL).set(database=_db_name).render_as_string(hide_password=False)
else:
    os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEST_DB}"

# backend/.env(로컬 개발값)가 테스트에 새지 않도록 baseline 고정. 환경 변수가 .env보다 우선한다.
# 권한 강제가 필요한 테스트는 enforce 픽스처가 런타임에 settings를 켠다.
os.environ["AUTH_MODE"] = "dev"
os.environ["DEV_USER"] = "dev.admin"
os.environ["DEV_ENFORCE_PERMISSIONS"] = "false"
os.environ["APP_SYSADMINS"] = ""
os.environ["AI_ENABLED"] = "false"
os.environ["EMBED_ENABLED"] = "false"
os.environ["N8N_HR_URL"] = ""
os.environ["N8N_HR_TOKEN"] = ""

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import delete  # noqa: E402

import app.db as app_db  # noqa: E402

if IS_POSTGRES:
    # asyncpg 연결은 만든 이벤트 루프에 묶인다 — 시험은 asyncio.run마다 루프가 새로라 풀에 둔 연결을 다시 못 쓴다. engine을 가져가는
    # 모듈(app.main · app.activity.export)을 들이기 전에 바꾼다
    app_db.engine = create_async_engine(os.environ["DATABASE_URL"], hide_parameters=True, poolclass=NullPool)
    app_db.SessionLocal.configure(bind=app_db.engine)

from app.ai_client import forget_known_model_entries  # noqa: E402
from app.ai_health import forget_streaks  # noqa: E402
from app.ai_models import forget_model_switches  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.dev_users import seed_demo_access, seed_dev_directory  # noqa: E402
from app.main import app  # noqa: E402
from app.models import (  # noqa: E402
    AccessAuditEvent,
    AccessGrant,
    ActivityDaily,
    ActivityEvent,
    AiFeatureModel,
    AiModelEvent,
    AiModelSetting,
    AiUsageEvent,
    BatchJobRun,
    Department,
    Employee,
    HrSyncRun,
    Role,
    RolePermission,
)
from app.settings import settings  # noqa: E402
from app.sop.models import AxisValue, Bundle, IconKind, JustificationPhrase, Template  # noqa: E402
from tests.fake_ai import FakeAi, install_fake_ai  # noqa: E402


def pytest_configure(config: pytest.Config) -> None:
    # 규모 시험(최악 합성 묶음) — 한 번에 수 초가 든다. `-m "not slow"`로 뺄 수 있다
    config.addinivalue_line("markers", "slow: scale test on the worst synthetic bundle (takes seconds)")
    config.addinivalue_line("markers", "sqlite_only: checks something only the sqlite setup has (skipped with TEST_POSTGRES_URL)")
    config.addinivalue_line("markers", "postgres_only: checks something sqlite cannot show (runs only with TEST_POSTGRES_URL)")


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    skipped, reason = ("sqlite_only", "sqlite only") if IS_POSTGRES else ("postgres_only", "needs TEST_POSTGRES_URL")
    for item in items:
        if item.get_closest_marker(skipped):
            item.add_marker(pytest.mark.skip(reason=reason))


@pytest.fixture(scope="session")
def client() -> Iterator[TestClient]:
    # context manager 진입 시 lifespan 실행 → 마이그레이션 적용 + dev 디렉터리 시드
    with TestClient(app) as test_client:
        yield test_client


def _reset_directory() -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            for model in (Employee, Department, HrSyncRun, BatchJobRun):
                await session.execute(delete(model))
            await session.commit()
            await seed_dev_directory(session)

    asyncio.run(_run())


@pytest.fixture
def clean_directory(client: TestClient) -> Iterator[None]:
    """직원·부서·HR 이력을 dev 시드 직후 상태로 되돌린다.

    세션이 DB 하나를 공유하므로 직원/부서를 바꾸는 테스트는 앞뒤로 이 픽스처를 써서 실행 순서에 기대지 않게 한다.
    """
    _reset_directory()
    yield
    _reset_directory()


def _reset_access(*, seed: bool) -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            # 부여가 역할을 RESTRICT로 붙잡으므로 부여부터 지운다(role_permissions는 역할 삭제에 CASCADE)
            for model in (AccessGrant, RolePermission, Role, AccessAuditEvent):
                await session.execute(delete(model))
            await session.commit()
            if seed:
                await seed_demo_access(session)

    asyncio.run(_run())


@pytest.fixture
def demo_access(client: TestClient) -> Iterator[None]:
    """권한 표를 공용 데모 상태(역할 2·부여 3, 기록 없음)로 두고, 끝나면 비운다.

    lifespan은 권한을 시드하지 않으므로 비운 상태가 이 픽스처를 안 쓰는 테스트가 보는 처음 상태다.
    역할·부여를 바꾸는 테스트도 이 픽스처 덕에 실행 순서에 기대지 않는다.
    """
    _reset_access(seed=True)
    yield
    _reset_access(seed=False)


def _reset_ai_usage() -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            await session.execute(delete(AiUsageEvent))
            await session.commit()

    asyncio.run(_run())


def _reset_ai_models() -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            await session.execute(delete(AiModelSetting))
            await session.execute(delete(AiModelEvent))
            await session.execute(delete(AiFeatureModel))
            await session.execute(delete(AiUsageEvent))
            await session.commit()

    asyncio.run(_run())
    forget_streaks()  # 주기 점검의 연속 수 · 마지막 결과(메모리)도 — 남으면 다른 시험의 모델이 한 번 실패로 꺼진다
    forget_model_switches()  # 방금 꺼진 모델 기억도 — 남으면 다른 시험의 호출이 그 모델을 건너뛴다


@pytest.fixture(autouse=True)
def fresh_known_models() -> None:
    """앞 시험이 /models로 받아 둔 모델 목록(메모리)을 잊고 시작한다 — 같은 env 값을 쓰는 시험끼리 "전에 받은 목록"이 새지 않게."""
    forget_known_model_entries()


@pytest.fixture
def clean_ai_models(client: TestClient) -> Iterator[None]:
    """모델 켜짐 · 기능 지정 · 사용량을 비운 채로 시작하고 끝낸다 — 남으면 다른 시험의 기능이 다른 모델로 돈다."""
    _reset_ai_models()
    yield
    _reset_ai_models()


@pytest.fixture
def clean_ai_usage(client: TestClient) -> Iterator[None]:
    """AI 사용량 기록을 비운 채로 시작하고 끝낸다 — 세션이 DB 하나를 공유해 다른 테스트의 호출 기록이 집계에 새지 않게."""
    _reset_ai_usage()
    yield
    _reset_ai_usage()


def _reset_activity() -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            await session.execute(delete(ActivityEvent))
            await session.execute(delete(ActivityDaily))
            await session.commit()

    asyncio.run(_run())


@pytest.fixture
def clean_activity(client: TestClient) -> Iterator[None]:
    """요청 기록을 비운 채로 시작하고 끝낸다 — 모든 요청이 한 줄을 남기므로 다른 시험의 줄이 새지 않게."""
    _reset_activity()
    yield
    _reset_activity()


def _reset_bundles() -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            await session.execute(delete(Bundle))  # 묶음 아래 표는 CASCADE로 지워진다
            await session.execute(delete(JustificationPhrase))  # 사유 목록도 묶음 밖이라 시험 사이에 새지 않게
            await session.execute(delete(AxisValue))  # 공장 · 기기 값 목록(N07)은 묶음 밖이라 따로 비운다
            await session.execute(delete(Template))  # 공식 템플릿(N05)도 묶음 밖 — 남으면 다른 시험의 참고 값이 바뀐다
            await session.execute(delete(IconKind))  # 아이콘 사전(N06)도 묶음 밖 — 남으면 다른 시험의 토큰 이름이 바뀐다
            await session.commit()

    asyncio.run(_run())


@pytest.fixture
def clean_bundles(client: TestClient) -> Iterator[None]:
    """묶음을 비운 채로 시작하고 끝낸다 — 세션이 DB 하나를 공유해 다른 테스트의 묶음이 목록에 새지 않게."""
    _reset_bundles()
    yield
    _reset_bundles()


@pytest.fixture
def fake_ai(monkeypatch: pytest.MonkeyPatch) -> FakeAi:
    """AI를 켜고 가짜 전송을 깐다 — 시험은 `fake_ai.chat`으로 응답을, `fake_ai.on_chat`으로 호출 중 끼어들기를 정한다.

    시험 인자로 쓰는 픽스처라 모듈에서 import하면 F811이 나서 여기에 둔다.
    """
    return install_fake_ai(monkeypatch, chat=lambda data: "{}")


@pytest.fixture
def enforce(monkeypatch: pytest.MonkeyPatch) -> None:
    """dev 모드에서도 실제 권한 판정을 켠다 — 테스트가 끝나면 원래 값으로 복원."""
    monkeypatch.setattr(settings, "dev_enforce_permissions", True)
