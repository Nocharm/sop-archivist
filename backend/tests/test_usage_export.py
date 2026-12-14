"""Usage CSV export — headers and BOM per kind, month-range checks, rolled + raw union, KST days, people sums, guards."""

import asyncio
import csv
import io
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.activity.export import CSV_BOM, guard_cell
from app.activity.rollup import rollup_old_days
from app.clock import KST, now
from app.db import SessionLocal
from app.models import AccessAuditEvent, ActivityDaily, ActivityEvent
from app.settings import settings
from tests.sop_helpers import create_bundle

URL = "/api/admin/usage/export"
ADMIN = {"X-Dev-User": "dev.admin"}  # 시스템 관리자(아래 픽스처) — permission.manage · bundle.admin까지
SYSTEM_VIEW_ONLY = {"X-Dev-User": "ops.member"}  # system.view, permission.manage 없음
MANAGE_ONLY = {"X-Dev-User": "qa.lead"}  # permission.manage만, system.view 없음
SAVE = ("POST", "/api/bundles/{bundle_id}/mappings/save", "mapping.save")
UPLOAD = ("POST", "/api/bundles/{bundle_id}/documents", "document.upload")
EXCEL = ("GET", "/api/bundles/{bundle_id}/export.xlsx", "export.download")
FILE = ("GET", "/api/documents/{document_id}/file", "original.view")
OTHER = ("GET", "/api/directory/search", None)
GRANT = ("POST", "/api/access/grants", "access.grant")

# 내보내기 요청 자신도 이번 달에 기록되므로, 줄을 통째로 견주는 시험은 지난달까지만 본다
pytestmark = pytest.mark.usefixtures("enforce", "demo_access", "clean_activity", "clean_bundles", "sysadmin")


@pytest.fixture
def sysadmin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_sysadmins", "dev.admin")


def kst(*parts: int) -> datetime:
    return datetime(*parts, tzinfo=KST)


def add_event(
    at: datetime, login_id: str | None, call: tuple[str, str, str | None], *, status: int = 200,
    duration_ms: int = 10, bundle_id: int | None = None, request_id: str = "req00001",
) -> None:
    method, route, feature = call

    async def _run() -> None:
        async with SessionLocal() as session:
            session.add(ActivityEvent(
                at=at, login_id=login_id, method=method, route=route, feature=feature, status=status,
                duration_ms=duration_ms, bundle_id=bundle_id, request_id=request_id,
            ))
            await session.commit()

    asyncio.run(_run())


def add_daily(day: date, login_id: str, feature: str, *, requests: int, errors: int = 0, slow: int = 0) -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            session.add(ActivityDaily(day=day, login_id=login_id, feature=feature, requests=requests, errors=errors, slow=slow))
            await session.commit()

    asyncio.run(_run())


def add_access_event(at: datetime) -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            session.add(AccessAuditEvent(occurred_at=at, actor="qa.lead", action="grant.add", detail={"subject_id": "x"}))
            await session.commit()

    asyncio.run(_run())


def run_rollup(*, keep_days: int, today: date) -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            await rollup_old_days(session, keep_days=keep_days, today=today)

    asyncio.run(_run())


def export(client: TestClient, kind: str, start: str, end: str, headers: dict[str, str] = ADMIN) -> list[list[str]]:
    response = client.get(URL, params={"kind": kind, "from": start, "to": end}, headers=headers)
    assert response.status_code == 200, response.text
    text = response.content.decode("utf-8")
    assert text.startswith(CSV_BOM)
    return list(csv.reader(io.StringIO(text[len(CSV_BOM):])))


def test_daily_has_bom_header_filename_and_names(client: TestClient) -> None:
    add_event(kst(2026, 11, 2, 10), "dev.admin", SAVE)
    add_event(kst(2026, 11, 2, 11), "dev.admin", SAVE, status=503)
    add_event(kst(2026, 11, 2, 12), "dev.admin", SAVE, duration_ms=5000)
    add_event(kst(2026, 11, 3, 9), "a.user", FILE)

    response = client.get(URL, params={"kind": "daily", "from": "2026-11", "to": "2026-11"}, headers=ADMIN)

    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    assert response.headers["content-disposition"] == 'attachment; filename="usage-daily-2026-11_2026-11.csv"'
    assert response.content.startswith(CSV_BOM.encode("utf-8"))
    rows = export(client, "daily", "2026-11", "2026-11")
    assert rows == [
        ["day", "login_id", "name", "department", "feature", "requests", "errors", "slow"],
        ["2026-11-02", "dev.admin", "Dev Admin", "IT Ops Team", "mapping.save", "3", "1", "1"],
        ["2026-11-03", "a.user", "", "", "original.view", "1", "0", "0"],
    ]


def test_daily_joins_rolled_and_raw_days_without_double_counting(client: TestClient) -> None:
    add_event(kst(2026, 10, 5, 10), "a.user", SAVE)
    add_event(kst(2026, 10, 5, 11), "a.user", SAVE, status=500)
    add_event(kst(2026, 10, 5, 12), None, OTHER)
    add_event(kst(2026, 11, 20, 10), "a.user", SAVE)
    before = export(client, "daily", "2026-10", "2026-11")

    run_rollup(keep_days=30, today=date(2026, 11, 25))  # 10-26 앞의 날(10-05)만 접힌다
    add_event(kst(2026, 10, 5, 13), "a.user", SAVE)  # 접은 뒤 늦게 들어온 같은 날 줄 — 다른 요청이라 더한다
    after = export(client, "daily", "2026-10", "2026-11")

    assert before[1:] == [
        ["2026-10-05", "", "", "", "other", "1", "0", "0"],
        ["2026-10-05", "a.user", "", "", "mapping.save", "2", "1", "0"],
        ["2026-11-20", "a.user", "", "", "mapping.save", "1", "0", "0"],
    ]
    assert after[1:] == [
        ["2026-10-05", "", "", "", "other", "1", "0", "0"],
        ["2026-10-05", "a.user", "", "", "mapping.save", "3", "1", "0"],
        ["2026-11-20", "a.user", "", "", "mapping.save", "1", "0", "0"],
    ]


def test_daily_uses_kst_days(client: TestClient) -> None:
    # 앱은 KST로 쓴다(clock.now) — UTC 11-30 15:30은 KST 12-01 00:30
    add_event(datetime(2026, 11, 30, 15, 30, tzinfo=UTC).astimezone(KST), "a.user", FILE)

    november = export(client, "daily", "2026-11", "2026-11")
    december = export(client, "daily", "2026-12", "2026-12")

    assert november[1:] == []
    assert ["2026-12-01", "a.user", "", "", "original.view", "1", "0", "0"] in december


def test_people_sums_raw_and_rolled_days_with_kpi_rules(client: TestClient) -> None:
    add_daily(date(2026, 10, 3), "dev.admin", "mapping.save", requests=5, errors=1)
    add_daily(date(2026, 10, 3), "", "other", requests=7)  # 사람 없음은 빠진다
    add_daily(date(2026, 10, 9), "qa.member", "assign.view", requests=2, slow=1)
    add_event(kst(2026, 11, 1, 9), "dev.admin", SAVE)
    add_event(kst(2026, 11, 1, 9, 5), "dev.admin", SAVE)
    add_event(kst(2026, 11, 1, 9, 10), "dev.admin", SAVE, status=409)  # 거절된 저장은 세지 않는다(KPI와 같다)
    add_event(kst(2026, 11, 1, 9, 20), "dev.admin", UPLOAD)
    add_event(kst(2026, 11, 1, 9, 30), "dev.admin", EXCEL)
    add_event(kst(2026, 11, 1, 10, 0, 7), "dev.admin", FILE, status=500)

    rows = export(client, "people", "2026-10", "2026-11")

    assert rows == [
        ["login_id", "name", "korean_name", "department", "active_days", "requests", "mapping_saves", "uploads",
         "excel_downloads", "errors", "slow", "last_active"],
        # 접힌 날의 저장은 5xx만 뺀 근사(5 - 1 = 4) + 원본 날 400 미만 2
        ["dev.admin", "Dev Admin", "개발관리자", "IT Ops Team", "2", "11", "6", "1", "1", "2", "0", "2026-11-01 10:00:07"],
        ["qa.member", "QA Member", "품질담당", "QA Team 1", "1", "2", "0", "0", "0", "0", "1", "2026-10-09"],
    ]


def test_requests_lists_raw_rows_in_time_order_only(client: TestClient) -> None:
    add_daily(date(2026, 10, 2), "a.user", "mapping.save", requests=4)  # 접힌 날은 원본 줄이 없다
    add_event(kst(2026, 10, 20, 8, 1, 2), "dev.admin", FILE, status=503, duration_ms=120, request_id="abcd1234")
    add_event(kst(2026, 10, 10, 8), None, OTHER, status=401)

    rows = export(client, "requests", "2026-10", "2026-10")

    assert rows == [
        ["at", "login_id", "name", "method", "route", "feature", "status", "duration_ms", "request_id"],
        ["2026-10-10 08:00:00", "", "", "GET", "/api/directory/search", "", "401", "10", "req00001"],
        ["2026-10-20 08:01:02", "dev.admin", "Dev Admin", "GET", FILE[1], "original.view", "503", "120", "abcd1234"],
    ]


def test_cells_that_look_like_formulas_get_an_apostrophe(client: TestClient) -> None:
    add_event(kst(2026, 10, 4, 8), "=cmd|' /C calc'!A0", ("GET", "+route", "@feature"))

    [_, row] = export(client, "requests", "2026-10", "2026-10")

    assert row[1:6] == ["'=cmd|' /C calc'!A0", "", "GET", "'+route", "'@feature"]
    assert guard_cell("-1") == "'-1" and guard_cell("\tx") == "'\tx" and guard_cell("\rx") == "'\rx"
    assert guard_cell(-1) == -1 and guard_cell("plain") == "plain"


def test_writes_follow_the_write_list_rules(client: TestClient) -> None:
    bundle = create_bundle(client, "SYNTHETIC export bundle", headers=ADMIN)  # dev.admin만 구성원
    add_event(kst(2026, 10, 6, 9), "dev.admin", SAVE, bundle_id=bundle["id"])
    add_event(kst(2026, 10, 6, 10), "dev.admin", SAVE, status=409)  # 거절된 쓰기는 목록처럼 빠진다
    add_event(kst(2026, 10, 6, 11), "dev.admin", FILE)  # 읽기도 빠진다
    add_access_event(kst(2026, 10, 7, 9))

    admin_rows = export(client, "writes", "2026-10", "2026-10")
    viewer_rows = export(client, "writes", "2026-10", "2026-10", headers=SYSTEM_VIEW_ONLY)

    header = ["at", "login_id", "name", "kind", "feature", "action", "bundle_id", "bundle_title", "status"]
    save_row = ["2026-10-06 09:00:00", "dev.admin", "Dev Admin", "activity", "mapping.save", "", str(bundle["id"])]
    assert admin_rows == [
        header,
        [*save_row, "SYNTHETIC export bundle", "200"],
        ["2026-10-07 09:00:00", "qa.lead", "QA Lead", "access", "access", "grant.add", "", "", ""],
    ]
    # permission.manage가 없으면 권한 줄이 없고, 구성원이 아닌 묶음은 제목을 비운다
    assert viewer_rows == [header, [*save_row, "", "200"]]


@pytest.mark.parametrize(
    "params",
    [
        {"kind": "daily", "from": "2026-13", "to": "2026-12"},
        {"kind": "daily", "from": "2026-1", "to": "2026-12"},
        {"kind": "daily", "from": "2026-11", "to": "2026-10"},
        {"kind": "daily", "from": "2024-11", "to": "2026-11"},  # 25달
        {"kind": "all", "from": "2026-10", "to": "2026-11"},
        {"kind": "daily", "from": "\uff12\uff10\uff12\uff16-12", "to": "2026-12"},  # 전각 숫자 — \d였으면 받아 파일 이름까지 갔다(500)
    ],
)
def test_bad_ranges_are_422(client: TestClient, params: dict[str, str]) -> None:
    assert client.get(URL, params=params, headers=ADMIN).status_code == 422


def test_future_month_is_422_and_24_months_pass(client: TestClient) -> None:
    this_month = now().date().replace(day=1)
    next_month = (this_month + timedelta(days=31)).strftime("%Y-%m")
    first_of_24 = date(this_month.year - 2 + (this_month.month == 12), this_month.month % 12 + 1, 1)

    future = client.get(URL, params={"kind": "daily", "from": next_month, "to": next_month}, headers=ADMIN)
    longest = client.get(
        URL, params={"kind": "daily", "from": first_of_24.strftime("%Y-%m"), "to": this_month.strftime("%Y-%m")},
        headers=ADMIN,
    )

    assert future.status_code == 422
    assert longest.status_code == 200


def test_export_needs_system_view(client: TestClient) -> None:
    response = client.get(URL, params={"kind": "daily", "from": "2026-10", "to": "2026-10"}, headers=MANAGE_ONLY)

    assert response.status_code == 403
    assert response.json() == {"detail": "missing permission: system.view"}


@pytest.mark.parametrize("kind", ["requests", "daily"])
def test_permission_change_rows_need_permission_manage(client: TestClient, kind: str) -> None:
    add_event(kst(2026, 10, 5, 9), "qa.lead", GRANT)
    add_event(kst(2026, 10, 5, 10), "qa.lead", FILE)
    add_daily(date(2026, 10, 1), "qa.lead", "access.grant", requests=2)

    seen_by_admin = export(client, kind, "2026-10", "2026-10")
    seen_by_viewer = export(client, kind, "2026-10", "2026-10", headers=SYSTEM_VIEW_ONLY)

    # system.view만으로는 권한 기록(누가 언제 권한을 바꿨나)이 새로 보이지 않는다 — 쓰기 목록과 같은 규칙
    assert any("access.grant" in row for row in seen_by_admin)
    assert not any("access.grant" in row for row in seen_by_viewer)
    assert any("original.view" in row for row in seen_by_viewer)
