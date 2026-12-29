"""묶음 API — 내 묶음 목록 · 만들기 · 개요 · 고치기 · 삭제 · 구성원. 묶음 경로는 구성원이거나 `bundle.admin` · `bundle.view`(읽기만)일 때만 열린다(아니면 404)."""

from typing import Annotated, Literal, Self

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.auth import get_current_user
from app.db import get_session
from app.sop.bundle_reset import (
    BundleResetCounts, BundleResetIn, BundleResetResult, BundleResetUndoIn, count_reset, reset_bundle, undo_reset,
)
from app.sop.bundles import (
    BundleListItem,
    BundleOut,
    MemberOut,
    build_bundle_out,
    create_bundle,
    list_visible_bundles,
    load_members,
    put_member,
    remove_member,
    update_bundle,
)
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.errors import check_revision
from app.sop.membership import BundleContext, ensure_active_account, lock_bundle, require_bundle_role
from app.sop.schemas import NO_NUL

router = APIRouter(prefix="/api/bundles", tags=["bundles"])

_require_bundle_create = require_permission("bundle.create")
_require_reader = require_bundle_role(OWNER_ROLE, EDITOR_ROLE, admin=True, view=True)
_require_owner = require_bundle_role(OWNER_ROLE)
_require_owner_or_admin = require_bundle_role(OWNER_ROLE, admin=True)

MAX_JUSTIFICATION_CHARS = 2000

BundleTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200), NO_NUL]
Justification = Annotated[str, StringConstraints(max_length=MAX_JUSTIFICATION_CHARS), NO_NUL]
LoginId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100), NO_NUL]
LoginIdPath = Annotated[str, StringConstraints(min_length=1, max_length=100)]
Revision = Annotated[int, Field(ge=1)]


class BundleCreateIn(BaseModel):
    title: BundleTitle
    # 기본값이 없다 — 만드는 사람이 일부러 고른다
    output_lang: Literal["ko", "en"]
    default_justification: Justification = ""


class BundleUpdateIn(BaseModel):
    # 모르는 칸은 422 — 출력 언어(output_lang)는 만든 뒤 바꾸지 못한다
    model_config = ConfigDict(extra="forbid")

    revision: Revision
    title: BundleTitle | None = None
    default_justification: Justification | None = None

    @model_validator(mode="after")
    def check_something_to_change(self) -> Self:
        if self.title is None and self.default_justification is None:
            raise ValueError("title or default_justification is required")
        return self


class MemberIn(BaseModel):
    revision: Revision
    login_id: LoginId
    role: Literal["owner", "editor"]


@router.get("", response_model=list[BundleListItem])
async def list_bundles(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> list[BundleListItem]:
    await ensure_active_account(session, login_id)
    return await list_visible_bundles(session, login_id)


@router.post("", response_model=BundleOut, status_code=201)
async def post_bundle(
    body: BundleCreateIn,
    login_id: str = Depends(_require_bundle_create),
    session: AsyncSession = Depends(get_session),
) -> BundleOut:
    # 퇴직자·디렉터리에 없는 사람이 만들면 처음부터 접근 못 하는 owner만 있는 묶음이 생긴다
    await ensure_active_account(session, login_id)
    bundle = await create_bundle(
        session, title=body.title, output_lang=body.output_lang, default_justification=body.default_justification,
        actor=login_id,
    )
    await session.commit()
    return await build_bundle_out(session, bundle, login_id)


@router.get("/{bundle_id}", response_model=BundleOut)
async def get_bundle(
    ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> BundleOut:
    return await build_bundle_out(session, ctx.bundle, ctx.login_id)


@router.patch("/{bundle_id}", response_model=BundleOut)
async def patch_bundle(
    body: BundleUpdateIn,
    ctx: BundleContext = Depends(_require_owner),
    session: AsyncSession = Depends(get_session),
) -> BundleOut:
    await update_bundle(
        session, ctx.bundle, revision=body.revision, title=body.title,
        default_justification=body.default_justification, actor=ctx.login_id,
    )
    await session.commit()
    return await build_bundle_out(session, ctx.bundle, ctx.login_id)


@router.delete("/{bundle_id}", status_code=204)
async def delete_bundle(
    revision: Revision = Query(),
    ctx: BundleContext = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_session),
) -> Response:
    bundle = ctx.bundle
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    await session.delete(bundle)  # 묶음 아래 표는 DB의 ON DELETE CASCADE가 지운다
    await session.commit()
    return Response(status_code=204)


# 초기화의 권한은 묶음 지우기와 같다(사용자 결정 2026-12-29) — 응답은 수뿐이라 내용을 못 읽는 `bundle.admin`에게도 연다
@router.get("/{bundle_id}/reset", response_model=BundleResetCounts)
async def get_bundle_reset(
    ctx: BundleContext = Depends(_require_owner_or_admin), session: AsyncSession = Depends(get_session)
) -> BundleResetCounts:
    return await count_reset(session, ctx.bundle)


@router.post("/{bundle_id}/reset", response_model=BundleResetResult)
async def post_bundle_reset(
    body: BundleResetIn,
    ctx: BundleContext = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_session),
) -> BundleResetResult:
    out = await reset_bundle(session, ctx.bundle, revision=body.revision, level=body.level, actor=ctx.login_id)
    await session.commit()
    return out


@router.post("/{bundle_id}/reset/undo", response_model=BundleResetResult)
async def post_bundle_reset_undo(
    body: BundleResetUndoIn,
    ctx: BundleContext = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_session),
) -> BundleResetResult:
    out = await undo_reset(session, ctx.bundle, revision=body.revision, actor=ctx.login_id)
    await session.commit()
    return out


@router.get("/{bundle_id}/members", response_model=list[MemberOut])
async def list_members(
    ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> list[MemberOut]:
    return await load_members(session, ctx.bundle.id)


@router.post("/{bundle_id}/members", response_model=BundleOut)
async def post_member(
    body: MemberIn,
    ctx: BundleContext = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_session),
) -> BundleOut:
    await put_member(
        session, ctx.bundle, revision=body.revision, login_id=body.login_id, role=body.role, actor=ctx.login_id
    )
    await session.commit()
    return await build_bundle_out(session, ctx.bundle, ctx.login_id)


@router.delete("/{bundle_id}/members/{member_login_id}", response_model=BundleOut)
async def delete_member(
    member_login_id: LoginIdPath,
    revision: Revision = Query(),
    ctx: BundleContext = Depends(_require_owner_or_admin),
    session: AsyncSession = Depends(get_session),
) -> BundleOut:
    await remove_member(session, ctx.bundle, revision=revision, login_id=member_login_id, actor=ctx.login_id)
    await session.commit()
    return await build_bundle_out(session, ctx.bundle, ctx.login_id)
