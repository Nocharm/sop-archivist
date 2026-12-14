"""앱 안 공지 — 게시 중 판정 · 사람마다 읽음 · 관리 목록(읽은 사람 수) · 쓰기와 docs/notices 초안 읽기(결정은 제품 명세 §2.3, 계약 docs/architecture/api-contract.md 7.5).

게시 중 판정은 read_notice_status(파이썬)와 is_live(SQL) 둘뿐이고 시험 하나가 둘을 맞춘다 — 화면은 서버가 보낸 status · is_read ·
auto_open_id를 그린다(G15).
"""

import re
from dataclasses import dataclass
from datetime import date, datetime, time
from pathlib import Path
from typing import Literal, cast

from sqlalchemy import ColumnElement, and_, func, or_, select, union
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import clock
from app.models import LoginRecord, Notice, NoticeRead
from app.settings import settings

NoticeStatus = Literal["scheduled", "live", "ended"]
Importance = Literal["important", "normal"]

# 초안 파일 이름 — 날짜로 시작해야 최신 먼저 줄 세우기가 이름 순서와 같다. 경로 구분자 · .. 은 꼴 밖이라 404
DRAFT_NAME_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}-[A-Za-z0-9._-]+\.md$")
_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
# 끝 날짜의 마지막 순간 — 그날 23:59:59 KST까지 게시 중
_DAY_END = time(23, 59, 59)


def _as_kst(value: datetime) -> datetime:
    # sqlite는 시간대 없이 KST 벽시계로 돌려준다
    return value.replace(tzinfo=clock.KST) if value.tzinfo is None else value.astimezone(clock.KST)


def read_notice_status(starts_at: datetime, ends_at: datetime | None, now: datetime) -> NoticeStatus:
    if now < _as_kst(starts_at):
        return "scheduled"
    if ends_at is not None and now > _as_kst(ends_at):
        return "ended"
    return "live"


def is_live(now: datetime) -> ColumnElement[bool]:
    """read_notice_status(...) == "live"의 SQL 꼴."""
    return and_(Notice.starts_at <= now, or_(Notice.ends_at.is_(None), Notice.ends_at >= now))


def to_period(start_date: date, end_date: date | None) -> tuple[datetime, datetime | None]:
    """관리 화면의 KST 날짜 → 게시 시작(00:00:00) · 끝(23:59:59, 없으면 None)."""
    starts_at = datetime.combine(start_date, time.min, tzinfo=clock.KST)
    ends_at = None if end_date is None else datetime.combine(end_date, _DAY_END, tzinfo=clock.KST)
    return starts_at, ends_at


@dataclass(frozen=True)
class FeedNotice:
    id: int
    title: str
    body_md: str
    importance: str
    starts_at: datetime
    ends_at: datetime | None
    is_read: bool


@dataclass(frozen=True)
class NoticeFeed:
    notices: list[FeedNotice]
    # 안 읽은 게시 중 중요 공지 가운데 가장 최근 것 — 화면은 첫 불러오기에서만 이 공지로 창을 연다
    auto_open_id: int | None


async def read_notice_feed(session: AsyncSession, login_id: str, now: datetime) -> NoticeFeed:
    read_ids = select(NoticeRead.notice_id).where(NoticeRead.login_id == login_id).scalar_subquery()
    rows = await session.execute(
        select(Notice, Notice.id.in_(read_ids))
        .where(is_live(now))
        .order_by(Notice.starts_at.desc(), Notice.id.desc())
    )
    notices = [
        FeedNotice(
            id=notice.id, title=notice.title, body_md=notice.body_md, importance=notice.importance,
            starts_at=_as_kst(notice.starts_at), ends_at=None if notice.ends_at is None else _as_kst(notice.ends_at),
            is_read=bool(is_read),
        )
        for notice, is_read in rows.all()
    ]
    auto_open = next((item.id for item in notices if item.importance == "important" and not item.is_read), None)
    return NoticeFeed(notices=notices, auto_open_id=auto_open)


async def mark_notice_read(session: AsyncSession, notice_id: int, login_id: str, now: datetime) -> bool:
    """게시 중이 아니거나 없는 공지면 False. 이미 읽었으면 줄을 그대로 두고 True."""
    live = await session.scalar(select(Notice.id).where(Notice.id == notice_id, is_live(now)))
    if live is None:
        return False
    if await session.get(NoticeRead, (notice_id, login_id)) is not None:
        return True
    # 같은 사람의 두 요청이 함께 와 둘 다 "아직 없음"을 볼 수 있다(창이 저절로 열린 직후 그 줄을 누름) — 늦은 쪽은 이미 있는 줄로 본다
    try:
        async with session.begin_nested():
            session.add(NoticeRead(notice_id=notice_id, login_id=login_id, read_at=now))
    except IntegrityError:
        pass
    await session.commit()
    return True


@dataclass(frozen=True)
class ManagedNotice:
    id: int
    title: str
    body_md: str
    importance: str
    status: NoticeStatus
    start_date: date
    end_date: date | None
    draft_file: str | None
    read_count: int
    # 게시 기간 안의 날짜(KST)에 들어온 사람 ∪ 읽은 사람 — login_records는 하루 한 줄이라 읽은 사람을 더해 늘 read_count 이하가 아니게 한다
    visitor_count: int
    updated_by: str
    updated_at: datetime


async def _count_visitors(session: AsyncSession, notice: Notice, now: datetime) -> int:
    starts_at = _as_kst(notice.starts_at)
    day_start = datetime.combine(starts_at.date(), time.min, tzinfo=clock.KST)
    until = now if notice.ends_at is None else min(now, _as_kst(notice.ends_at))
    people = union(
        select(LoginRecord.login_id).where(LoginRecord.occurred_at >= day_start, LoginRecord.occurred_at <= until),
        select(NoticeRead.login_id).where(NoticeRead.notice_id == notice.id),
    ).subquery()
    return await session.scalar(select(func.count()).select_from(people)) or 0


async def build_managed_notice(session: AsyncSession, notice: Notice, now: datetime) -> ManagedNotice:
    read_count = await session.scalar(
        select(func.count()).select_from(NoticeRead).where(NoticeRead.notice_id == notice.id)
    ) or 0
    starts_at = _as_kst(notice.starts_at)
    ends_at = None if notice.ends_at is None else _as_kst(notice.ends_at)
    return ManagedNotice(
        id=notice.id, title=notice.title, body_md=notice.body_md, importance=notice.importance,
        status=read_notice_status(starts_at, ends_at, now), start_date=starts_at.date(),
        end_date=None if ends_at is None else ends_at.date(), draft_file=notice.draft_file,
        read_count=read_count, visitor_count=await _count_visitors(session, notice, now),
        updated_by=notice.updated_by, updated_at=_as_kst(notice.updated_at),
    )


async def list_managed_notices(session: AsyncSession, now: datetime) -> list[ManagedNotice]:
    # 공지는 많아야 수십 개라 줄마다 두 번 세어도 가볍다
    notices = await session.scalars(select(Notice).order_by(Notice.starts_at.desc(), Notice.id.desc()))
    return [await build_managed_notice(session, notice, now) for notice in notices.all()]


@dataclass(frozen=True)
class NoticeInput:
    title: str
    body_md: str
    importance: Importance
    start_date: date
    end_date: date | None
    draft_file: str | None


async def create_notice(session: AsyncSession, data: NoticeInput, login_id: str) -> Notice:
    starts_at, ends_at = to_period(data.start_date, data.end_date)
    notice = Notice(
        title=data.title, body_md=data.body_md, importance=data.importance, starts_at=starts_at, ends_at=ends_at,
        draft_file=data.draft_file, created_by=login_id, updated_by=login_id,
    )
    session.add(notice)
    await session.commit()
    await session.refresh(notice)
    return notice


async def update_notice(session: AsyncSession, notice: Notice, data: NoticeInput, login_id: str) -> Notice:
    """data는 고친 뒤의 온전한 값 — 보낸 칸만 고치는 일은 라우터가 지금 값과 합쳐 만든다. 읽음은 그대로(다시 알리지 않는다)."""
    notice.starts_at, notice.ends_at = to_period(data.start_date, data.end_date)
    notice.title = data.title
    notice.body_md = data.body_md
    notice.importance = data.importance
    notice.draft_file = data.draft_file
    notice.updated_by = login_id
    await session.commit()
    await session.refresh(notice)
    return notice


def read_notice_input(notice: Notice) -> NoticeInput:
    """저장된 공지를 입력 꼴로 — 고치기에서 보내지 않은 칸의 지금 값."""
    starts_at = _as_kst(notice.starts_at)
    return NoticeInput(
        title=notice.title, body_md=notice.body_md, importance=cast(Importance, notice.importance),
        start_date=starts_at.date(), end_date=None if notice.ends_at is None else _as_kst(notice.ends_at).date(),
        draft_file=notice.draft_file,
    )


async def delete_notice(session: AsyncSession, notice: Notice) -> None:
    # 읽음 줄은 FK CASCADE로 함께 지워진다(sqlite는 연결마다 PRAGMA foreign_keys=ON)
    await session.delete(notice)
    await session.commit()


# ── 초안(docs/notices) ─────────────────────────────────────────────────────────


@dataclass(frozen=True)
class DraftItem:
    file: str
    title: str
    posted: bool


@dataclass(frozen=True)
class Draft:
    file: str
    title: str
    body_md: str


def resolve_notice_dir() -> Path | None:
    """compose는 APP_NOTICE_DIR=/notices(./docs/notices 읽기 전용), 비면 저장소의 docs/notices(로컬). 폴더가 아니면 None."""
    raw = settings.app_notice_dir.strip()
    folder = Path(raw) if raw else Path(__file__).resolve().parents[2] / "docs" / "notices"
    return folder if folder.is_dir() else None


def parse_draft(text: str) -> tuple[str, str]:
    """(제목, 본문) — 첫 '# ' 줄이 제목이고 본문에서 빠진다. <!-- --> 게시 메모도 뺀다."""
    lines = _COMMENT_RE.sub("", text.replace("\r", "")).split("\n")
    title = ""
    for index, line in enumerate(lines):
        if line.startswith("# "):
            title = line[2:].strip()
            del lines[index]
            break
    return title, "\n".join(lines).strip()


def _read_text(path: Path) -> str:
    # UTF-8이 아닌 초안(윈도 메모장 CP949 등) 하나가 목록 전체를 500으로 막지 않게 — 깨진 글자로 보여 사람이 알아챈다
    return path.read_text(encoding="utf-8", errors="replace")


def list_drafts(folder: Path | None, posted: set[str]) -> list[DraftItem]:
    if folder is None:
        return []
    names = sorted((path.name for path in folder.iterdir() if path.is_file() and DRAFT_NAME_RE.fullmatch(path.name)), reverse=True)
    return [DraftItem(file=name, title=parse_draft(_read_text(folder / name))[0], posted=name in posted) for name in names]


def read_draft(folder: Path | None, file: str) -> Draft | None:
    if folder is None or not DRAFT_NAME_RE.fullmatch(file):
        return None
    path = folder / file
    if not path.is_file():
        return None
    title, body = parse_draft(_read_text(path))
    return Draft(file=file, title=title, body_md=body)


async def read_posted_drafts(session: AsyncSession) -> set[str]:
    return set(await session.scalars(select(Notice.draft_file).where(Notice.draft_file.is_not(None))))

