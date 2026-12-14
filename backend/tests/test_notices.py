"""/api/notices · /api/admin/notices — 게시 중 판정 · 저절로 열기 · 읽음 · 권한 · 기간 · 읽은 사람 수 · 초안 읽기."""

from collections.abc import Iterator
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import clock
from app.models import LoginRecord, Notice, NoticeRead
from app.notices import is_live, read_notice_status, to_period
from app.settings import settings
from tests.access_helpers import add_grant, run_in_session

pytestmark = pytest.mark.usefixtures("enforce", "clean_directory", "demo_access")

WRITER = {"X-Dev-User": "ops.member"}  # 아래 픽스처가 notice.manage를 준다
READER = {"X-Dev-User": "prod.member"}  # system.view만
OTHER = {"X-Dev-User": "qa.member"}

FEED = "/api/notices"
ADMIN = "/api/admin/notices"
DRAFTS = "/api/admin/notices/drafts"


@pytest.fixture(autouse=True)
def clean_notices(client: TestClient, clean_directory: None, demo_access: None) -> Iterator[None]:
    # 부여는 demo_access가 권한 표를 다시 깐 뒤에 더한다
    async def _clear(session: AsyncSession) -> None:
        await session.execute(delete(NoticeRead))
        await session.execute(delete(Notice))
        await session.execute(delete(LoginRecord))
        await session.commit()

    run_in_session(_clear)
    add_grant("user", "ops.member", permission="notice.manage")
    yield
    run_in_session(_clear)


def _add_notice(title: str, *, importance: str = "normal", starts: timedelta = timedelta(days=-1),
                ends: timedelta | None = None, draft_file: str | None = None) -> int:
    moment = clock.now()

    async def _add(session: AsyncSession) -> int:
        notice = Notice(
            title=title, body_md="본문", importance=importance, starts_at=moment + starts,
            ends_at=None if ends is None else moment + ends, draft_file=draft_file,
            created_by="test", updated_by="test",
        )
        session.add(notice)
        await session.commit()
        return notice.id

    return run_in_session(_add)


def _count_reads(notice_id: int) -> int:
    async def _count(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(NoticeRead).where(NoticeRead.notice_id == notice_id))

    return run_in_session(_count)


def _add_visit(login_id: str, at: datetime) -> None:
    async def _add(session: AsyncSession) -> None:
        session.add(LoginRecord(login_id=login_id, occurred_at=at))
        await session.commit()

    run_in_session(_add)


def _live_ids(at: datetime) -> list[int]:
    async def _read(session: AsyncSession) -> list[int]:
        return list(await session.scalars(select(Notice.id).where(is_live(at)).order_by(Notice.id)))

    return run_in_session(_read)


def test_live_window_edges() -> None:
    day = date(2026, 12, 20)
    starts_at, ends_at = to_period(day, day)
    open_ended_start, open_end = to_period(day, None)

    assert starts_at == datetime(2026, 12, 20, 0, 0, 0, tzinfo=clock.KST)
    assert ends_at == datetime(2026, 12, 20, 23, 59, 59, tzinfo=clock.KST)
    assert open_end is None
    assert read_notice_status(starts_at, ends_at, starts_at - timedelta(seconds=1)) == "scheduled"
    assert read_notice_status(starts_at, ends_at, starts_at) == "live"
    assert read_notice_status(starts_at, ends_at, ends_at) == "live"
    assert read_notice_status(starts_at, ends_at, ends_at + timedelta(seconds=1)) == "ended"
    assert read_notice_status(open_ended_start, None, starts_at + timedelta(days=3650)) == "live"


def test_sql_live_matches_status() -> None:
    moment = clock.now()
    live = _add_notice("live", starts=timedelta(hours=-1), ends=timedelta(hours=1))
    _add_notice("scheduled", starts=timedelta(hours=1))
    _add_notice("ended", starts=timedelta(days=-2), ends=timedelta(seconds=-1))
    open_ended = _add_notice("open", starts=timedelta(days=-400))

    assert _live_ids(moment) == [live, open_ended]


def test_feed_lists_live_newest_first_with_read_flag(client: TestClient) -> None:
    older = _add_notice("older", starts=timedelta(days=-3))
    newer = _add_notice("newer", starts=timedelta(days=-1))
    _add_notice("scheduled", starts=timedelta(days=1))
    _add_notice("ended", starts=timedelta(days=-5), ends=timedelta(days=-4))
    client.post(f"{FEED}/{older}/read", headers=READER)

    body = client.get(FEED, headers=READER).json()

    assert [(item["id"], item["is_read"]) for item in body["notices"]] == [(newer, False), (older, True)]
    assert body["notices"][0]["body_md"] == "본문"


def test_auto_open_skips_read_and_normal(client: TestClient) -> None:
    old_important = _add_notice("old important", importance="important", starts=timedelta(days=-3))
    new_important = _add_notice("new important", importance="important", starts=timedelta(days=-2))
    _add_notice("normal", starts=timedelta(days=-1))
    client.post(f"{FEED}/{new_important}/read", headers=READER)

    assert client.get(FEED, headers=READER).json()["auto_open_id"] == old_important
    assert client.get(FEED, headers=OTHER).json()["auto_open_id"] == new_important
    client.post(f"{FEED}/{old_important}/read", headers=READER)
    assert client.get(FEED, headers=READER).json()["auto_open_id"] is None


def test_read_twice_keeps_one_row(client: TestClient) -> None:
    notice_id = _add_notice("once")

    first = client.post(f"{FEED}/{notice_id}/read", headers=READER)
    second = client.post(f"{FEED}/{notice_id}/read", headers=READER)

    assert (first.status_code, second.status_code) == (204, 204)
    assert _count_reads(notice_id) == 1


def test_read_rejects_ended_or_missing(client: TestClient) -> None:
    ended = _add_notice("ended", starts=timedelta(days=-5), ends=timedelta(days=-4))
    scheduled = _add_notice("scheduled", starts=timedelta(days=1))

    assert client.post(f"{FEED}/{ended}/read", headers=READER).status_code == 404
    assert client.post(f"{FEED}/{scheduled}/read", headers=READER).status_code == 404
    assert client.post(f"{FEED}/999999/read", headers=READER).status_code == 404


def test_delete_removes_reads(client: TestClient) -> None:
    notice_id = _add_notice("gone")
    client.post(f"{FEED}/{notice_id}/read", headers=READER)

    response = client.delete(f"{ADMIN}/{notice_id}", headers=WRITER)

    assert response.status_code == 204
    assert _count_reads(notice_id) == 0
    assert client.delete(f"{ADMIN}/{notice_id}", headers=WRITER).status_code == 404


def test_admin_routes_need_notice_manage(client: TestClient) -> None:
    notice_id = _add_notice("guarded")
    payload = {"title": "t", "body_md": "", "importance": "normal", "start_date": "2026-12-20", "end_date": None, "draft_file": None}

    refused = [
        client.get(ADMIN, headers=READER), client.post(ADMIN, json=payload, headers=READER),
        client.patch(f"{ADMIN}/{notice_id}", json={"title": "x"}, headers=READER),
        client.delete(f"{ADMIN}/{notice_id}", headers=READER),
        client.get(DRAFTS, headers=READER), client.get(f"{DRAFTS}/2026-12-20-x.md", headers=READER),
    ]

    assert [response.status_code for response in refused] == [403] * 6
    assert client.get(FEED, headers=READER).status_code == 200
    assert client.get(ADMIN, headers=WRITER).status_code == 200


def test_create_and_patch_period(client: TestClient) -> None:
    payload = {"title": "  업데이트 안내  ", "body_md": "# 본문", "importance": "important",
               "start_date": "2026-12-20", "end_date": "2026-12-24", "draft_file": "2026-12-20-v2.5.0.md"}

    created = client.post(ADMIN, json=payload, headers=WRITER)

    assert created.status_code == 201
    body = created.json()
    assert (body["title"], body["start_date"], body["end_date"], body["draft_file"]) == (
        "업데이트 안내", "2026-12-20", "2026-12-24", "2026-12-20-v2.5.0.md",
    )
    patched = client.patch(f"{ADMIN}/{body['id']}", json={"end_date": "2026-12-19"}, headers=WRITER)
    assert patched.status_code == 422
    assert patched.json()["detail"] == "end_before_start"
    open_ended = client.patch(f"{ADMIN}/{body['id']}", json={"end_date": None}, headers=WRITER)
    assert open_ended.json()["end_date"] is None
    assert client.post(ADMIN, json={**payload, "title": "x" * 201}, headers=WRITER).status_code == 422
    assert client.post(ADMIN, json={**payload, "title": "   "}, headers=WRITER).status_code == 422
    assert client.post(ADMIN, json={**payload, "body_md": "x" * 20001}, headers=WRITER).status_code == 422


@pytest.mark.parametrize("field", ["title", "body_md", "draft_file"])
def test_nul_in_text_is_422(client: TestClient, field: str) -> None:
    # Postgres text는 NUL을 담지 못한다 — 경계에서 막지 않으면 서버에서만 500(sqlite는 받아 준다)
    payload = {"title": "공지", "body_md": "본문", "start_date": "2026-12-20", field: "a\x00b"}
    notice_id = _add_notice("공지")

    created = client.post(ADMIN, json=payload, headers=WRITER)
    patched = client.patch(f"{ADMIN}/{notice_id}", json={field: "a\x00b"}, headers=WRITER)

    assert created.status_code == 422
    assert patched.status_code == 422


@pytest.mark.parametrize("field", ["title", "body_md", "importance", "start_date"])
def test_patch_rejects_null_for_required_fields(client: TestClient, field: str) -> None:
    notice_id = _add_notice("공지")

    response = client.patch(f"{ADMIN}/{notice_id}", headers=WRITER, json={field: None})

    assert response.status_code == 422


def test_read_survives_a_row_written_between_check_and_insert(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 두 요청이 함께 와 둘 다 "아직 없음"을 본 경우 — 먼저 끝난 쪽의 줄이 이미 있다
    notice_id = _add_notice("공지")

    async def _add_read(session: AsyncSession) -> None:
        session.add(NoticeRead(notice_id=notice_id, login_id="qa.member", read_at=clock.now()))
        await session.commit()

    run_in_session(_add_read)
    real_get = AsyncSession.get

    async def _get_missing(self: AsyncSession, entity: object, ident: object, **kwargs: object) -> object:
        return None if entity is NoticeRead else await real_get(self, entity, ident, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(AsyncSession, "get", _get_missing)

    response = client.post(f"{FEED}/{notice_id}/read", headers=OTHER)

    assert (response.status_code, _count_reads(notice_id)) == (204, 1)


def test_visitor_count_counts_visits_and_readers(client: TestClient) -> None:
    notice_id = _add_notice("counted", starts=timedelta(days=-2))
    start_day = (clock.now() - timedelta(days=2)).replace(hour=12, minute=0, second=0, microsecond=0)
    _add_visit("early.bird", start_day - timedelta(days=1))
    _add_visit("prod.member", start_day + timedelta(hours=1))
    _add_visit("qa.member", start_day + timedelta(days=1))
    client.post(f"{FEED}/{notice_id}/read", headers={"X-Dev-User": "ops.member"})

    rows = client.get(ADMIN, headers=WRITER).json()
    row = next(item for item in rows if item["id"] == notice_id)

    assert (row["status"], row["read_count"], row["visitor_count"]) == ("live", 1, 3)


def test_drafts_list_and_read(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_notice_dir", str(tmp_path))
    (tmp_path / "2026-12-20-v2.5.0.md").write_text("# 업데이트 안내\n<!-- memo\nline -->\n\n본문\n", encoding="utf-8")
    (tmp_path / "2026-12-11-intro.md").write_text("# 소개\n\n안녕하세요\n", encoding="utf-8")
    (tmp_path / "README.md").write_text("# readme", encoding="utf-8")
    _add_notice("posted", draft_file="2026-12-11-intro.md")

    listed = client.get(DRAFTS, headers=WRITER).json()
    draft = client.get(f"{DRAFTS}/2026-12-20-v2.5.0.md", headers=WRITER).json()

    assert listed == [
        {"file": "2026-12-20-v2.5.0.md", "title": "업데이트 안내", "posted": False},
        {"file": "2026-12-11-intro.md", "title": "소개", "posted": True},
    ]
    assert draft == {"file": "2026-12-20-v2.5.0.md", "title": "업데이트 안내", "body_md": "본문"}


def test_draft_names_outside_pattern_are_404(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_notice_dir", str(tmp_path))
    (tmp_path / "README.md").write_text("# readme", encoding="utf-8")
    (tmp_path / "2026-12-20-x.txt").write_text("# x", encoding="utf-8")

    for name in ("..%2F..%2Fetc%2Fpasswd", "README.md", "2026-12-20-x.txt", "2026-12-21-missing.md"):
        assert client.get(f"{DRAFTS}/{name}", headers=WRITER).status_code == 404, name


def test_draft_not_in_utf8_keeps_the_list(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # 윈도 메모장이 CP949로 저장한 초안 하나가 목록 전체를 막지 않는다
    (tmp_path / "2026-12-20-good.md").write_text("# 좋음\n\n본문", encoding="utf-8")
    (tmp_path / "2026-12-21-cp949.md").write_bytes("# 깨짐\n\n본문".encode("cp949"))
    monkeypatch.setattr(settings, "app_notice_dir", str(tmp_path))

    listing = client.get(DRAFTS, headers=WRITER)
    draft = client.get(f"{DRAFTS}/2026-12-21-cp949.md", headers=WRITER)

    assert (listing.status_code, [item["file"] for item in listing.json()]) == (200, ["2026-12-21-cp949.md", "2026-12-20-good.md"])
    assert draft.status_code == 200


def test_drafts_empty_without_folder(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "app_notice_dir", str(tmp_path / "nowhere"))

    response = client.get(DRAFTS, headers=WRITER)

    assert (response.status_code, response.json()) == (200, [])
