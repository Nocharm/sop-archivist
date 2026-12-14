"""공지 API — 보기(/api/notices, 로그인한 누구나)와 관리(/api/admin/notices, notice.manage). 판정 · 쓰기는 app/notices.py."""

import asyncio
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.auth import get_current_user
from app.clock import now
from app.db import get_session
from app.models import Notice
from app.notices import (
    NoticeInput,
    NoticeStatus,
    build_managed_notice,
    create_notice,
    delete_notice,
    list_drafts,
    list_managed_notices,
    mark_notice_read,
    read_draft,
    read_notice_feed,
    read_notice_input,
    read_posted_drafts,
    resolve_notice_dir,
    update_notice,
)
from app.routers.admin import KstDatetime
from app.sop.schemas import NO_NUL

_require_notice_manage = require_permission("notice.manage")

router = APIRouter(prefix="/api/notices", tags=["notices"], dependencies=[Depends(get_current_user)])
admin_router = APIRouter(prefix="/api/admin/notices", tags=["notices"])

TITLE_MAX = 200
BODY_MAX = 20_000


def _strip_title(value: str) -> str:
    # 앞뒤 공백을 뗀 뒤에 길이를 잰다 — 공백만인 제목은 빈 제목
    stripped = value.strip()
    if not stripped:
        raise ValueError("title is empty")
    if len(stripped) > TITLE_MAX:
        raise ValueError(f"title is longer than {TITLE_MAX}")
    return stripped


# DB까지 가는 글자 칸은 NO_NUL(다른 입력 칸과 같다 — Postgres text가 NUL을 담지 못해 500이 된다)
Title = Annotated[str, AfterValidator(_strip_title), NO_NUL]
Body = Annotated[str, Field(max_length=BODY_MAX), NO_NUL]
DraftFile = Annotated[str, Field(max_length=200), NO_NUL]
Importance = Literal["important", "normal"]


class FeedNoticeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    body_md: str
    importance: Importance
    starts_at: KstDatetime
    ends_at: KstDatetime | None
    is_read: bool


class NoticeFeedOut(BaseModel):
    """게시 중인 공지(최신 먼저)와 저절로 열 공지 — 저절로 열기 판정은 서버 하나."""

    model_config = ConfigDict(from_attributes=True)

    notices: list[FeedNoticeOut]
    auto_open_id: int | None


class ManagedNoticeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    body_md: str
    importance: Importance
    status: NoticeStatus
    start_date: date
    end_date: date | None
    draft_file: str | None
    read_count: int
    visitor_count: int
    updated_by: str
    updated_at: KstDatetime


class NoticeIn(BaseModel):
    title: Title
    body_md: Body = ""
    importance: Importance = "normal"
    start_date: date
    end_date: date | None = None
    draft_file: DraftFile | None = None


class NoticePatch(BaseModel):
    """보낸 칸만 고친다 — end_date: null은 끝 없음으로 바꾸기."""

    title: Title | None = None
    body_md: Body | None = None
    importance: Importance | None = None
    start_date: date | None = None
    end_date: date | None = None
    draft_file: DraftFile | None = None

    @model_validator(mode="after")
    def _reject_null_required(self) -> "NoticePatch":
        # 보내지 않은 칸은 그대로 두지만, null로 보낸 필수 칸은 경계에서 막는다(그대로 두면 DB NOT NULL에서 500)
        nulled = [name for name in ("title", "body_md", "importance", "start_date") if name in self.model_fields_set and getattr(self, name) is None]
        if nulled:
            raise ValueError(f"{', '.join(nulled)} cannot be null")
        return self


class DraftItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    file: str
    title: str
    posted: bool


class DraftOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    file: str
    title: str
    body_md: str


def _check_period(data: NoticeInput) -> None:
    if data.end_date is not None and data.end_date < data.start_date:
        raise HTTPException(status_code=422, detail="end_before_start")


async def _get_notice(session: AsyncSession, notice_id: int) -> Notice:
    notice = await session.get(Notice, notice_id)
    if notice is None:
        raise HTTPException(status_code=404, detail=f"notice {notice_id} not found")
    return notice


@router.get("", response_model=NoticeFeedOut)
async def get_notice_feed(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> NoticeFeedOut:
    return NoticeFeedOut.model_validate(await read_notice_feed(session, login_id, now()))


@router.post("/{notice_id}/read", status_code=204)
async def post_notice_read(
    notice_id: int, login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> Response:
    if not await mark_notice_read(session, notice_id, login_id, now()):
        raise HTTPException(status_code=404, detail="notice not live")
    return Response(status_code=204)


# 초안 라우트를 /{notice_id}보다 먼저 둔다 — 경로가 겹치지 않게 순서로도 막는다
@admin_router.get("/drafts", response_model=list[DraftItemOut], dependencies=[Depends(_require_notice_manage)])
async def get_notice_drafts(session: AsyncSession = Depends(get_session)) -> list[DraftItemOut]:
    posted = await read_posted_drafts(session)
    items = await asyncio.to_thread(lambda: list_drafts(resolve_notice_dir(), posted))
    return [DraftItemOut.model_validate(item) for item in items]


@admin_router.get("/drafts/{file}", response_model=DraftOut, dependencies=[Depends(_require_notice_manage)])
async def get_notice_draft(file: str) -> DraftOut:
    draft = await asyncio.to_thread(lambda: read_draft(resolve_notice_dir(), file))
    if draft is None:
        raise HTTPException(status_code=404, detail="notice draft not found")
    return DraftOut.model_validate(draft)


@admin_router.get("", response_model=list[ManagedNoticeOut], dependencies=[Depends(_require_notice_manage)])
async def get_managed_notices(session: AsyncSession = Depends(get_session)) -> list[ManagedNoticeOut]:
    return [ManagedNoticeOut.model_validate(item) for item in await list_managed_notices(session, now())]


@admin_router.post("", status_code=201, response_model=ManagedNoticeOut)
async def post_notice(
    payload: NoticeIn, login_id: str = Depends(_require_notice_manage), session: AsyncSession = Depends(get_session)
) -> ManagedNoticeOut:
    data = NoticeInput(**payload.model_dump())
    _check_period(data)
    notice = await create_notice(session, data, login_id)
    return ManagedNoticeOut.model_validate(await build_managed_notice(session, notice, now()))


@admin_router.patch("/{notice_id}", response_model=ManagedNoticeOut)
async def patch_notice(
    notice_id: int,
    payload: NoticePatch,
    login_id: str = Depends(_require_notice_manage),
    session: AsyncSession = Depends(get_session),
) -> ManagedNoticeOut:
    notice = await _get_notice(session, notice_id)
    data = NoticeInput(**{**read_notice_input(notice).__dict__, **payload.model_dump(exclude_unset=True)})
    _check_period(data)
    notice = await update_notice(session, notice, data, login_id)
    return ManagedNoticeOut.model_validate(await build_managed_notice(session, notice, now()))


@admin_router.delete("/{notice_id}", status_code=204, dependencies=[Depends(_require_notice_manage)])
async def remove_notice(notice_id: int, session: AsyncSession = Depends(get_session)) -> Response:
    await delete_notice(session, await _get_notice(session, notice_id))
    return Response(status_code=204)
