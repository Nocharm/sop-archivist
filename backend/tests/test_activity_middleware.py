"""Request activity middleware — one row per API request after the response, request id header, no text from the request."""

import asyncio
import logging

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from app import auth
from app.activity import store
from app.db import SessionLocal
from app.models import ActivityEvent
from app.routers import bundles as bundles_router
from app.settings import settings
from tests.sop_helpers import OWNER, create_bundle


def read_activity_rows() -> list[ActivityEvent]:
    async def _run() -> list[ActivityEvent]:
        async with SessionLocal() as session:
            return list((await session.scalars(select(ActivityEvent).order_by(ActivityEvent.id))).all())

    return asyncio.run(_run())


@pytest.mark.usefixtures("clean_bundles", "clean_activity")
def test_request_writes_one_row_with_route_template(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]

    response = client.get(f"/api/bundles/{bundle_id}/paragraphs?side=asis", headers=OWNER)

    row = read_activity_rows()[-1]
    assert row.route == "/api/bundles/{bundle_id}/paragraphs"
    assert row.bundle_id == bundle_id and row.feature == "assign.view"
    assert row.login_id == "qa.member" and row.method == "GET" and row.status == response.status_code
    assert row.request_id == response.headers["X-Request-Id"] and len(row.request_id) == 8
    assert "side=" not in row.route


@pytest.mark.usefixtures("clean_activity")
def test_excluded_route_writes_nothing_but_still_has_request_id(client: TestClient) -> None:
    response = client.get("/api/me", headers=OWNER)

    assert "X-Request-Id" in response.headers
    assert read_activity_rows() == []


@pytest.mark.usefixtures("clean_activity")
def test_unmatched_path_is_recorded_without_its_text(client: TestClient) -> None:
    client.get("/api/no-such/secret-looking-path", headers=OWNER)

    row = read_activity_rows()[-1]
    assert row.route == "<unmatched>" and row.status == 404


@pytest.mark.usefixtures("clean_activity")
def test_unauthenticated_request_has_no_login_id(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "auth_mode", "keycloak")
    monkeypatch.setattr(auth, "_jwk_client", lambda: None)

    client.get("/api/bundles")

    row = read_activity_rows()[-1]
    assert row.login_id is None and row.status == 401


@pytest.mark.usefixtures("clean_bundles", "clean_activity")
def test_file_response_passes_through_and_records_once(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]

    response = client.get(f"/api/bundles/{bundle_id}/export.xlsx", headers=OWNER)

    assert response.status_code == 200 and response.content.startswith(b"PK")
    rows = [row for row in read_activity_rows() if row.feature == "export.download"]
    assert len(rows) == 1 and rows[0].request_id == response.headers["X-Request-Id"]


class _FailingSession:
    def add(self, _row: object) -> None:
        pass

    async def commit(self) -> None:
        raise OperationalError("INSERT INTO activity_events", {}, Exception("database is locked"))

    async def __aenter__(self) -> "_FailingSession":
        return self

    async def __aexit__(self, *_exc: object) -> None:
        return None


@pytest.mark.usefixtures("clean_activity")
def test_record_failure_does_not_touch_the_response(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(store, "SessionLocal", _FailingSession)

    with caplog.at_level(logging.WARNING, logger="app.activity.store"):
        response = client.get("/api/bundles?secret=SYNTHETIC_source_text", headers=OWNER)

    assert response.status_code == 200
    records = [record for record in caplog.records if record.name == "app.activity.store"]
    assert [record.getMessage() for record in records] == ["activity record failed: OperationalError"]


@pytest.mark.usefixtures("clean_activity")
def test_unhandled_error_returns_500_with_request_id(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    async def _explode(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("boom")

    monkeypatch.setattr(bundles_router, "list_visible_bundles", _explode)

    with caplog.at_level(logging.ERROR, logger="app.activity.middleware"):
        response = client.get("/api/bundles", headers=OWNER)

    assert response.status_code == 500 and response.json() == {"detail": "internal error"}
    request_id = response.headers["X-Request-Id"]
    row = read_activity_rows()[-1]
    assert row.status == 500 and row.request_id == request_id and row.route == "/api/bundles"
    assert any(request_id in record.getMessage() for record in caplog.records if record.levelno == logging.ERROR)
