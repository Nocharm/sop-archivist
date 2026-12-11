"""Usage log lists — error/slow requests with a cursor, write rows merged with permission changes for permission.manage only."""

import asyncio
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.clock import KST, now
from app.db import SessionLocal
from app.models import AccessAuditEvent, ActivityEvent
from app.settings import settings

REQUESTS = "/api/admin/usage/requests"
WRITES = "/api/admin/usage/writes"
SYSTEM_VIEW_ONLY = {"X-Dev-User": "ops.member"}  # system.view, permission.manage 없음
ADMIN = {"X-Dev-User": "dev.admin"}  # 시스템 관리자(아래 픽스처)
SAVE = ("POST", "/api/bundles/{bundle_id}/mappings/save", "mapping.save")
PARAGRAPHS = ("GET", "/api/bundles/{bundle_id}/paragraphs", "assign.view")
GRANT = ("POST", "/api/access/grants", "access.grant")

pytestmark = pytest.mark.usefixtures("enforce", "demo_access", "clean_activity", "sysadmin")


@pytest.fixture
def sysadmin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_sysadmins", "dev.admin")


def _at(minutes_ago: int) -> datetime:
    return now().replace(microsecond=0) - timedelta(minutes=minutes_ago)


def add_activity(at: datetime, call: tuple[str, str, str | None], *, status: int = 200, duration_ms: int = 10) -> int:
    method, route, feature = call

    async def _run() -> int:
        async with SessionLocal() as session:
            row = ActivityEvent(
                at=at, login_id="a.user", method=method, route=route, feature=feature, status=status,
                duration_ms=duration_ms, bundle_id=None, request_id="abcd1234",
            )
            session.add(row)
            await session.commit()
            return row.id

    return asyncio.run(_run())


def add_access_event(at: datetime) -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            session.add(AccessAuditEvent(occurred_at=at.astimezone(KST), actor="qa.lead", action="grant.add", detail={"subject_id": "x"}))
            await session.commit()

    asyncio.run(_run())


def writes(client: TestClient, headers: dict[str, str], **params: object) -> list[dict]:
    response = client.get(WRITES, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_requests_lists_errors_newest_first_with_cursor(client: TestClient) -> None:
    old = add_activity(_at(30), PARAGRAPHS, status=500)
    new = add_activity(_at(10), PARAGRAPHS, status=503)
    add_activity(_at(5), PARAGRAPHS, status=200)

    first = client.get(REQUESTS, params={"kind": "error", "limit": 1}, headers=SYSTEM_VIEW_ONLY).json()
    second = client.get(REQUESTS, params={"kind": "error", "limit": 1, "before": first[-1]["id"]}, headers=SYSTEM_VIEW_ONLY).json()

    assert [row["id"] for row in first] == [new] and [row["id"] for row in second] == [old]
    assert first[0]["request_id"] == "abcd1234" and first[0]["route"] == PARAGRAPHS[1]


def test_slow_means_at_least_the_threshold(client: TestClient) -> None:
    at_threshold = add_activity(_at(3), PARAGRAPHS, duration_ms=5000)
    add_activity(_at(2), PARAGRAPHS, duration_ms=4999)

    rows = client.get(REQUESTS, params={"kind": "slow"}, headers=SYSTEM_VIEW_ONLY).json()

    assert [row["id"] for row in rows] == [at_threshold]


def test_requests_rejects_unknown_kind_and_big_limits(client: TestClient) -> None:
    assert client.get(REQUESTS, params={"kind": "all"}, headers=SYSTEM_VIEW_ONLY).status_code == 422
    assert client.get(REQUESTS, params={"kind": "error", "limit": 201}, headers=SYSTEM_VIEW_ONLY).status_code == 422


def test_writes_merge_access_rows_only_for_permission_manage(client: TestClient) -> None:
    add_activity(_at(4), SAVE)
    add_access_event(_at(3))

    assert {row["kind"] for row in writes(client, SYSTEM_VIEW_ONLY)} == {"activity"}
    assert {row["kind"] for row in writes(client, ADMIN)} == {"activity", "access"}
    assert {row["kind"] for row in writes(client, ADMIN, bundle_id=1)} == set()


def test_writes_skip_access_feature_activity_rows_and_reads(client: TestClient) -> None:
    add_activity(_at(4), GRANT)
    add_activity(_at(3), PARAGRAPHS)
    add_activity(_at(2), SAVE, status=409)

    assert writes(client, ADMIN) == []


def test_writes_cursor_does_not_skip_rows_with_the_same_time(client: TestClient) -> None:
    same = _at(1)
    for _ in range(3):
        add_activity(same, SAVE)
    add_access_event(same)

    seen: list[str] = []
    before: str | None = None
    for _ in range(4):
        page = writes(client, ADMIN, limit=1, **({"before": before} if before else {}))
        assert len(page) == 1
        seen.append(page[0]["key"])
        before = page[0]["key"]

    assert len(set(seen)) == 4 and writes(client, ADMIN, limit=1, before=before) == []


def test_old_audit_route_is_gone(client: TestClient) -> None:
    assert client.get("/api/access/audit", headers=ADMIN).status_code in (404, 405)
