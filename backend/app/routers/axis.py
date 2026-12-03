"""공장 · 기기 값 API(N07) — 고르는 목록(로그인한 활성 계정)과 관리(`reference.manage`: 더하기 · 고치기 · 끄기 · 지우기).

목록이 바뀌면 사람이 고치지 않은 To-be 문서의 공장 · 기기를 같은 트랜잭션에서 다시 읽는다(`axis.refresh_tobe_axes`).
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.auth import get_current_user
from app.db import get_session
from app.sop.axis import (
    MAX_ALIASES,
    AxisAlias,
    AxisName,
    AxisValueAdminListOut,
    AxisValueAdminOut,
    AxisValueListOut,
    create_axis_value,
    delete_axis_value,
    list_admin_axis_values,
    list_axis_values,
    update_axis_value,
)
from app.sop.membership import ensure_active_account

router = APIRouter(prefix="/api", tags=["axis"])

_require_reference_manage = require_permission("reference.manage")
AxisValueIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]
Aliases = Annotated[list[AxisAlias], Field(max_length=MAX_ALIASES)]


class AxisValueCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["plant", "instrument"]
    name: AxisName
    aliases: Aliases = []


class AxisValueUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: AxisName | None = None
    aliases: Aliases | None = None
    active: bool | None = None

    @model_validator(mode="after")
    def check_something_to_change(self) -> "AxisValueUpdateIn":
        if self.name is None and self.aliases is None and self.active is None:
            raise ValueError("name, aliases or active is required")
        return self


@router.get("/axis-values", response_model=AxisValueListOut)
async def get_axis_values(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> AxisValueListOut:
    await ensure_active_account(session, login_id)
    return await list_axis_values(session)


@router.get("/admin/axis-values", response_model=AxisValueAdminListOut)
async def get_admin_axis_values(
    _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> AxisValueAdminListOut:
    return await list_admin_axis_values(session)


@router.post("/admin/axis-values", response_model=AxisValueAdminOut, status_code=201)
async def post_admin_axis_value(
    body: AxisValueCreateIn,
    login_id: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> AxisValueAdminOut:
    out = await create_axis_value(session, kind=body.kind, name=body.name, aliases=body.aliases, actor=login_id)
    await session.commit()
    return out


@router.patch("/admin/axis-values/{value_id}", response_model=AxisValueAdminOut)
async def patch_admin_axis_value(
    value_id: AxisValueIdPath,
    body: AxisValueUpdateIn,
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> AxisValueAdminOut:
    out = await update_axis_value(session, value_id, name=body.name, aliases=body.aliases, active=body.active)
    await session.commit()
    return out


@router.delete("/admin/axis-values/{value_id}", status_code=204)
async def remove_admin_axis_value(
    value_id: AxisValueIdPath,
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> Response:
    await delete_axis_value(session, value_id)
    await session.commit()
    return Response(status_code=204)
