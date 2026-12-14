"""Recording switches — who may change them, that they apply at once, the off-since band and unknown keys."""

import asyncio
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.activity import recording
from app.db import SessionLocal
from app.models import AppSetting
from app.settings import settings
from tests.sop_helpers import create_bundle
from tests.test_activity_middleware import read_activity_rows

URL = "/api/admin/usage/recording"
SYSTEM_VIEW_ONLY = {"X-Dev-User": "ops.member"}  # Operations 역할 → system.view, permission.manage 없음
MANAGE_ONLY = {"X-Dev-User": "qa.lead"}  # permission.manage만
ADMIN = {"X-Dev-User": "dev.admin"}  # 시스템 관리자(아래 픽스처)

pytestmark = pytest.mark.usefixtures("enforce", "demo_access", "clean_activity", "fresh_recording")


def _reset_recording() -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            await session.execute(delete(AppSetting).where(AppSetting.key == recording.RECORDING_KEY))
            await session.commit()
        await recording.warm_recording_cache()

    asyncio.run(_run())


@pytest.fixture
def fresh_recording(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """설정 행을 비우고 캐시를 전부 켜짐으로 — 꺼 둔 채로 끝나면 다른 시험의 기록이 사라진다."""
    monkeypatch.setattr(settings, "app_sysadmins", "dev.admin")
    _reset_recording()
    yield
    _reset_recording()


def put_recording(client: TestClient, *, groups: list[str] | None = None, features: list[str] | None = None):  # noqa: ANN201 — httpx 응답
    return client.put(URL, json={"disabled_groups": groups or [], "disabled_features": features or []}, headers=ADMIN)


def test_put_recording_needs_permission_manage(client: TestClient) -> None:
    body = {"disabled_groups": ["read"], "disabled_features": []}

    assert client.put(URL, json=body, headers=SYSTEM_VIEW_ONLY).status_code == 403
    assert client.put(URL, json=body, headers=MANAGE_ONLY).status_code == 403
    assert client.get(URL, headers=SYSTEM_VIEW_ONLY).status_code == 200


def test_recording_starts_all_on_and_lists_features(client: TestClient) -> None:
    body = client.get(URL, headers=SYSTEM_VIEW_ONLY).json()

    assert body["disabled_groups"] == [] and body["disabled_features"] == [] and body["history"] == []
    groups = {item["key"]: item["group"] for item in body["features"]}
    assert groups["mapping.save"] == "write" and groups["suggest"] == "read"


@pytest.mark.usefixtures("clean_bundles")
def test_turning_reads_off_stops_read_rows_at_once(client: TestClient) -> None:
    bundle_id = create_bundle(client, headers=ADMIN)["id"]

    assert put_recording(client, groups=["read"]).status_code == 200
    assert client.get(f"/api/bundles/{bundle_id}/paragraphs?side=asis", headers=ADMIN).status_code == 200

    features = [row.feature for row in read_activity_rows()]
    assert features[-1] == "admin.usage_recording" and "assign.view" not in features


def test_off_since_clears_when_turned_back_on(client: TestClient) -> None:
    first = put_recording(client, features=["original.view"]).json()
    assert list(first["off_since"]) == ["feature:original.view"]

    put_recording(client, features=[])

    body = client.get(URL, headers=ADMIN).json()
    assert body["off_since"] == {} and len(body["history"]) == 2
    assert body["history"][0]["by"] == "dev.admin" and body["history"][0]["disabled_features"] == ["original.view"]


def test_off_since_keeps_the_first_time_of_an_unbroken_off_run(client: TestClient) -> None:
    first = put_recording(client, groups=["read"]).json()

    second = put_recording(client, groups=["read"], features=["original.view"]).json()

    assert second["off_since"]["group:read"] == first["off_since"]["group:read"]
    assert second["off_since"]["feature:original.view"] == second["history"][-1]["at"]


def test_backup_download_is_not_a_switch(client: TestClient) -> None:
    """늘 남기는 기능은 기록 설정 화면의 스위치 목록에 없고, 끄는 저장은 모르는 이름처럼 422."""
    body = client.get(URL, headers=ADMIN).json()

    assert "admin.backup_download" not in {item["key"] for item in body["features"]}
    assert put_recording(client, features=["admin.backup_download"]).status_code == 422


def test_unknown_feature_key_is_rejected(client: TestClient) -> None:
    assert put_recording(client, features=["no.such"]).status_code == 422
    assert put_recording(client, groups=["everything"]).status_code == 422
