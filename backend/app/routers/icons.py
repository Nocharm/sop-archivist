"""아이콘 API(N06) — 묶음 아이콘 판(구성원: 읽기 · 이름 쓰기)과 사전 관리(`reference.manage`, `/api/admin/*`는 엔드포인트마다 권한 의존성).

묶음 판은 원문 자리(문서 번호 · 묶음 열쇠)를 보이므로 구성원만 연다(`bundle.admin`도 아니면 404). 관리 화면은 구성원이 아니어도 후보
그림만은 본다(N6-R6 [D]) — 그림 바이트뿐이고 문서 글은 싣지 않는다.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.db import get_session
from app.sop.constants import EDITOR_ROLE, ICON_NAME_MAX, OWNER_ROLE
from app.sop.icons import (
    BundleIconsOut,
    IconAdminOut,
    IconDictionaryOut,
    add_dictionary_icon,
    delete_dictionary_icon,
    dismiss_icon_candidate,
    load_admin_icon_image,
    load_bundle_icons,
    load_icon_admin,
    put_bundle_icon_name,
    restore_icon_candidate,
    update_dictionary_icon,
)
from app.sop.membership import BundleContext, require_bundle_role
from app.sop.schemas import NO_NUL

router = APIRouter(prefix="/api", tags=["icons"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
_require_reference_manage = require_permission("reference.manage")
Md5Path = Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")]
IconName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=ICON_NAME_MAX), NO_NUL]
Revision = Annotated[int, Field(ge=1)]
_IMAGE_HEADERS = {"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"}


class BundleIconNameIn(BaseModel):
    """그 묶음에서 붙인 이름 — 출력 언어 하나만 적어도 된다. 둘 다 비면 묶음 이름을 지운다(사전 이름이 다시 보인다)."""

    model_config = ConfigDict(extra="forbid")

    revision: Revision
    name_ko: IconName = ""
    name_en: IconName = ""


class IconDictionaryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    md5: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]
    name_ko: IconName = ""
    name_en: IconName = ""


class IconDictionaryUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name_ko: IconName | None = None
    name_en: IconName | None = None

    @model_validator(mode="after")
    def check_something_to_change(self) -> "IconDictionaryUpdateIn":
        if self.name_ko is None and self.name_en is None:
            raise ValueError("name_ko or name_en is required")
        return self


# --- 묶음 아이콘 판 ---


@router.get("/bundles/{bundle_id}/icons", response_model=BundleIconsOut)
async def get_bundle_icons(
    ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> BundleIconsOut:
    return await load_bundle_icons(session, ctx.bundle)


@router.put("/bundles/{bundle_id}/icons/{md5}", response_model=BundleIconsOut)
async def put_bundle_icon(
    md5: Md5Path,
    body: BundleIconNameIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> BundleIconsOut:
    await put_bundle_icon_name(
        session, ctx.bundle, md5, revision=body.revision, name_ko=body.name_ko, name_en=body.name_en, actor=ctx.login_id,
    )
    await session.commit()
    return await load_bundle_icons(session, ctx.bundle)


# --- 사전 관리 ---


@router.get("/admin/icons", response_model=IconAdminOut)
async def get_admin_icons(
    _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> IconAdminOut:
    return await load_icon_admin(session)


@router.post("/admin/icons", response_model=IconDictionaryOut, status_code=201)
async def post_admin_icon(
    body: IconDictionaryIn,
    login_id: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> IconDictionaryOut:
    out = await add_dictionary_icon(session, body.md5, name_ko=body.name_ko, name_en=body.name_en, actor=login_id)
    await session.commit()
    return out


@router.patch("/admin/icons/{md5}", response_model=IconDictionaryOut)
async def patch_admin_icon(
    md5: Md5Path,
    body: IconDictionaryUpdateIn,
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> IconDictionaryOut:
    out = await update_dictionary_icon(session, md5, name_ko=body.name_ko, name_en=body.name_en)
    await session.commit()
    return out


@router.delete("/admin/icons/{md5}", status_code=204)
async def remove_admin_icon(
    md5: Md5Path, _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> Response:
    await delete_dictionary_icon(session, md5)
    await session.commit()
    return Response(status_code=204)


@router.post("/admin/icons/{md5}/dismiss", status_code=204)
async def dismiss_admin_icon(
    md5: Md5Path, login_id: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> Response:
    await dismiss_icon_candidate(session, md5, actor=login_id)
    await session.commit()
    return Response(status_code=204)


@router.post("/admin/icons/{md5}/restore", status_code=204)
async def restore_admin_icon(
    md5: Md5Path, _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> Response:
    await restore_icon_candidate(session, md5)
    await session.commit()
    return Response(status_code=204)


@router.get("/admin/icons/{md5}/image")
async def get_admin_icon_image(
    md5: Md5Path, _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> Response:
    image = await load_admin_icon_image(session, md5)
    return Response(content=image.content, media_type=image.media_type, headers=_IMAGE_HEADERS)
