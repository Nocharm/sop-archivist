"""Usage summary — KPIs against the previous period, every day, deleted bundles, person filter, switched-off features."""

import asyncio
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.activity import recording
from app.activity.rules import RecordingSetting
from app.clock import KST, now
from app.db import SessionLocal
from app.models import ActivityEvent
from app.settings import settings
from tests.sop_helpers import create_bundle

URL = "/api/admin/usage/summary"
ADMIN = {"X-Dev-User": "dev.admin"}
SAVE = ("POST", "/api/bundles/{bundle_id}/mappings/save", "mapping.save")
FILE = ("GET", "/api/documents/{document_id}/file", "original.view")

pytestmark = pytest.mark.usefixtures("clean_activity", "clean_bundles")


def add_activity(
    day: date, login_id: str | None, call: tuple[str, str, str | None], *, status: int = 200, duration_ms: int = 10,
    bundle_id: int | None = None,
) -> None:
    method, route, feature = call

    async def _run() -> None:
        async with SessionLocal() as session:
            session.add(ActivityEvent(
                at=datetime.combine(day, datetime.min.time(), tzinfo=KST) + timedelta(hours=10),
                login_id=login_id, method=method, route=route, feature=feature, status=status,
                duration_ms=duration_ms, bundle_id=bundle_id, request_id="0" * 8,
            ))
            await session.commit()

    asyncio.run(_run())


def _kpis(body: dict) -> dict[str, tuple[int, int]]:
    return {kpi["key"]: (kpi["value"], kpi["previous"]) for kpi in body["kpis"]}


def test_summary_counts_kpis_and_previous_period(client: TestClient) -> None:
    today = now().date()
    for login_id in ("a.user", "a.user", "b.user"):
        add_activity(today, login_id, SAVE)
    add_activity(today - timedelta(days=8), "c.user", SAVE)
    add_activity(today, "a.user", SAVE, status=409)  # 거절된 저장은 세지 않는다
    add_activity(today, "b.user", FILE, status=503)
    add_activity(today, "b.user", FILE, duration_ms=5000)

    kpis = _kpis(client.get(URL, params={"days": 7}, headers=ADMIN).json())

    assert kpis["mapping_saves"] == (3, 1)
    assert kpis["active_users"] == (2, 1)
    assert kpis["errors"] == (1, 0) and kpis["slow"] == (1, 0)


def test_summary_daily_has_every_day(client: TestClient) -> None:
    today = now().date()
    add_activity(today - timedelta(days=2), "a.user", SAVE)

    daily = client.get(URL, params={"days": 7}, headers=ADMIN).json()["daily"]

    assert len(daily) == 7 and daily[-1]["day"] == today.isoformat()
    assert [day["active_users"] for day in daily] == [0, 0, 0, 0, 1, 0, 0]


def test_summary_keeps_deleted_bundle_rows(client: TestClient) -> None:
    live = create_bundle(client, headers=ADMIN)["id"]
    add_activity(now().date(), "a.user", SAVE, bundle_id=live)
    add_activity(now().date(), "a.user", SAVE, bundle_id=999_999)

    bundles = {row["bundle_id"]: row for row in client.get(URL, params={"days": 7}, headers=ADMIN).json()["bundles"]}

    assert bundles[999_999] == {
        "bundle_id": 999_999, "title": None, "is_deleted": True, "is_hidden": False, "people": 1, "writes": 1, "progress": None,
    }
    assert bundles[live]["is_deleted"] is False and bundles[live]["progress"] is not None


@pytest.mark.usefixtures("enforce", "demo_access")
def test_summary_hides_bundles_the_viewer_cannot_open(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_sysadmins", "dev.admin")
    bundle_id = create_bundle(client, headers=ADMIN)["id"]
    add_activity(now().date(), "a.user", SAVE, bundle_id=bundle_id)

    # ops.member: system.view만 — 구성원도 bundle.admin도 아니다. 수는 보이고 제목 · 진행은 보이지 않는다
    rows = client.get(URL, params={"days": 7}, headers={"X-Dev-User": "ops.member"}).json()["bundles"]

    assert rows == [
        {"bundle_id": bundle_id, "title": None, "is_deleted": False, "is_hidden": True, "people": 1, "writes": 1, "progress": None}
    ]


def test_people_carry_both_names(client: TestClient) -> None:
    # 표의 이름 · 부서를 화면 언어로 고르게 두 이름을 함께 준다(디자인 검토 2026-12-23)
    add_activity(now().date(), "qa.member", SAVE)

    person = client.get(URL, params={"days": 7, "login_id": "qa.member"}, headers=ADMIN).json()["people"][0]

    assert person["name"] == "QA Member" and person["korean_name"] == "품질담당" and person["korean_dept"] != ""


def test_summary_filters_by_person(client: TestClient) -> None:
    today = now().date()
    add_activity(today, "a.user", SAVE)
    add_activity(today, "b.user", SAVE)
    add_activity(today, "b.user", SAVE)

    body = client.get(URL, params={"days": 7, "login_id": "a.user"}, headers=ADMIN).json()

    assert [person["login_id"] for person in body["people"]] == ["a.user"]
    assert _kpis(body)["mapping_saves"] == (1, 0)
    assert body["people"][0]["last_14"][-1] == 1 and len(body["people"][0]["last_14"]) == 14


def test_summary_skips_rows_without_a_person(client: TestClient) -> None:
    add_activity(now().date(), None, ("GET", "/api/bundles", None), status=401)

    body = client.get(URL, params={"days": 7}, headers=ADMIN).json()

    assert body["people"] == [] and _kpis(body)["active_users"] == (0, 0)
    assert {"key": "other", "count": 1, "is_off": False} in body["features"]


def test_summary_marks_off_features(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    add_activity(now().date(), "a.user", FILE)
    monkeypatch.setattr(recording, "_cached", RecordingSetting(disabled_features=frozenset({"original.view"})))

    features = {row["key"]: row for row in client.get(URL, params={"days": 7}, headers=ADMIN).json()["features"]}

    assert features["original.view"]["is_off"] is True


def test_summary_lists_every_feature_of_a_switched_off_group(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 읽기 갈래를 통째로 끄면 그 기간에 안 쓴 읽기 기능도 "꺼짐" 0으로 남아야 한다 — 빠지면 "안 씀"으로 읽힌다
    monkeypatch.setattr(recording, "_cached", RecordingSetting(disabled_groups=frozenset({"read"})))

    features = {row["key"]: row for row in client.get(URL, params={"days": 7}, headers=ADMIN).json()["features"]}

    assert features["original.view"] == {"key": "original.view", "count": 0, "is_off": True}
    assert "mapping.save" not in features  # 쓰기 기능은 켜져 있고 안 썼으니 싣지 않는다


def test_summary_rejects_other_ranges(client: TestClient) -> None:
    assert client.get(URL, params={"days": 14}, headers=ADMIN).status_code == 422
