"""postgres에서만 보이는 것 — `TEST_POSTGRES_URL`을 줄 때만 돈다(docs/qa/verification-commands.md). 나머지 시험도 그 값으로 postgres에서 돈다."""

import asyncio

import httpx2
import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy.engine import Connection

import app.db as app_db
from app.main import app
from tests.sop_helpers import OWNER
from tests.test_mappings_api import Desk, _set, desk, inline_extract, permissions  # noqa: F401 -- 같은 책상 · 고정물을 쓴다

pytestmark = pytest.mark.postgres_only


@pytest.mark.usefixtures("client")
def test_models_match_the_migrated_postgres_schema() -> None:
    # sqlite 쪽 대조(test_migrations)는 글자 칸 길이 · 시간대 · postgresql_where를 postgres의 눈으로 보지 못한다
    def compare(connection: Connection) -> list:
        return compare_metadata(MigrationContext.configure(connection, opts={"compare_type": True}), app_db.Base.metadata)

    async def _run() -> list:
        async with app_db.engine.connect() as connection:
            return await connection.run_sync(compare)

    assert asyncio.run(_run()) == []


def test_only_one_of_the_saves_on_the_same_revision_wins(client: TestClient, desk: Desk) -> None:  # noqa: F811
    # 잠금(FOR UPDATE)은 sqlite에서 아무것도 하지 않는다 — 여기서만 두 쓰기가 실제로 부딪친다
    revision = desk.revision
    keys, targets = ["7.4", "7.4.1", "7.4.2", "7.5"], ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 3"]

    async def _run() -> list[int]:
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://test") as http:
            responses = await asyncio.gather(*[
                http.post(
                    f"/api/bundles/{desk.bundle_id}/mappings/save", headers=OWNER,
                    json={"revision": revision, "ops": [_set([desk.source(key)], [desk.target(target)])]},
                )
                for key, target in zip(keys, targets, strict=True)
            ])
        return sorted(response.status_code for response in responses)

    assert asyncio.run(_run()) == [200, 409, 409, 409]
    assert desk.revision == revision + 1
    assert len(desk.read()["rows"]) == 1
