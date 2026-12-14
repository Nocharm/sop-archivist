"""묶음 접근 판정 — 요청 사람이 이 묶음의 어떤 역할인지(구성원)를 정한다. 권한(require_permission)과 별개다."""

from collections.abc import Awaitable, Callable, Collection
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Path
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.resolve import get_effective_access
from app.auth import get_current_user
from app.db import get_session
from app.models import Employee
from app.sop.constants import MEMBER_ROLES
from app.sop.errors import raise_rule
from app.sop.models import Bundle, BundleMember

# 경로의 묶음 ID 범위 — 정수 범위를 넘는 값이 DB까지 가서 500이 되지 않게(Postgres INTEGER 상한)
BundleIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]
BUNDLE_ADMIN = "bundle.admin"  # 구성원이 아니어도 모든 묶음의 개요 · 문서 목록을 보고 구성원을 고치고 지우는 권한
# 구성원이 아니어도 모든 묶음의 내용(원본 · 문단 · 매핑 · 결과)을 읽기만 하는 권한(사용자 결정 2026-12-14) — 쓰기 · 추천(AI 작업을 쌓는다)은 열지 않는다
BUNDLE_VIEW = "bundle.view"


@dataclass(frozen=True)
class BundleContext:
    bundle: Bundle
    login_id: str
    role: str | None  # None = 구성원이 아닌 `bundle.admin` · `bundle.view`가 연 것


async def ensure_active_account(session: AsyncSession, login_id: str) -> None:
    """employees 행이 없거나 퇴직자면 403 — 퇴직자는 구성원이어도 묶음을 열지 못한다."""
    employee = await session.get(Employee, login_id)
    if employee is None or not employee.active:
        raise_rule(403, "inactive_account")


async def has_bundle_admin(session: AsyncSession, login_id: str) -> bool:
    """`bundle.admin`을 가졌는가 — 권한 판정은 access 한 곳(get_effective_access)을 부른다."""
    return BUNDLE_ADMIN in (await get_effective_access(session, login_id)).permissions


async def has_bundle_view(session: AsyncSession, login_id: str) -> bool:
    """`bundle.view`를 가졌는가 — 구성원이 아니어도 묶음의 내용을 읽는다(화면은 묶음 응답의 can_read로 안다)."""
    return BUNDLE_VIEW in (await get_effective_access(session, login_id)).permissions


def sees_every_bundle(permissions: Collection[str]) -> bool:
    """묶음 목록 · 사용 현황이 모든 묶음을 보이는가 — `bundle.admin`이나 `bundle.view`(묶음 목록의 규칙 하나)."""
    return BUNDLE_ADMIN in permissions or BUNDLE_VIEW in permissions


def require_bundle_role(*roles: str, admin: bool = False, view: bool = False) -> Callable[..., Awaitable[BundleContext]]:
    """경로 변수 bundle_id의 묶음에서 요청 사람의 역할이 roles 중 하나면 BundleContext를, 아니면 거절하는 의존성을 만든다.

    순서: 계정 활성(403) → 구성원(404) → 역할(403). 구성원이 아니면 있는 묶음도 없는 묶음과 같은 404다(있는지도 알리지 않는다).
    admin이면 `bundle.admin`을, view면 `bundle.view`를 가진 사람은 구성원이 아니거나 역할이 모자라도 지난다 — view는 읽기 경로에만 단다.
    모르는 역할은 만드는 시점에 ValueError — 오타가 전원 403으로 숨지 않게 한다.
    """
    ensure_known_roles(roles)

    async def check_bundle_role(
        bundle_id: BundleIdPath,
        login_id: str = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ) -> BundleContext:
        await ensure_active_account(session, login_id)
        return await resolve_bundle_role(session, bundle_id, login_id, roles, admin=admin, view=view)

    return check_bundle_role


def ensure_known_roles(roles: tuple[str, ...]) -> None:
    """모르는 역할은 의존성을 만드는 시점에 ValueError — 오타가 전원 403으로 숨지 않게."""
    if not roles or any(role not in MEMBER_ROLES for role in roles):
        raise ValueError(f"roles must be a non-empty subset of {MEMBER_ROLES}: {roles}")


async def resolve_bundle_role(
    session: AsyncSession, bundle_id: int, login_id: str, roles: tuple[str, ...], *, admin: bool = False, view: bool = False,
    not_found_code: str = "bundle_not_found",
) -> BundleContext:
    """활성 계정임을 안 뒤의 판정 — 구성원(404 not_found_code) → 역할(403). 묶음 아래 대상(문서 등)의 경로도 이 판정을 쓴다 —
    그때는 not_found_code를 그 대상의 코드로 주어, 구성원이 아니면 대상이 없는 것과 같은 404가 된다."""
    member = await session.get(BundleMember, (bundle_id, login_id))
    role = member.role if member is not None else None
    is_granted = False
    if (admin or view) and role not in roles:
        permissions = (await get_effective_access(session, login_id)).permissions
        is_granted = (admin and BUNDLE_ADMIN in permissions) or (view and BUNDLE_VIEW in permissions)
    bundle = await session.get(Bundle, bundle_id) if member is not None or is_granted else None
    if bundle is None:
        raise_rule(404, not_found_code)
    if role not in roles and not is_granted:
        raise_rule(403, "role_required", roles=list(roles))
    return BundleContext(bundle=bundle, login_id=login_id, role=role)


async def lock_bundle(session: AsyncSession, bundle: Bundle) -> None:
    """쓰기 직전에 묶음 행을 잠그고 최신으로 다시 읽는다.

    같은 revision을 든 두 요청이 둘 다 검사를 통과해 서로 덮어쓰는 걸 막는다.
    Postgres는 FOR UPDATE로 다른 쓰기를 기다리게 하고 sqlite는 잠금 구문 없이 다시 읽기만 한다.
    """
    await session.refresh(bundle, with_for_update=True)
