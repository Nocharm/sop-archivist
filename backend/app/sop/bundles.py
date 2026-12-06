"""묶음 서비스 — 목록 · 개요 응답 짓기, 만들기, 고치기, 구성원 더하기 · 빼기. 커밋은 라우터가 한다.

쓰기는 모두 묶음을 잠그고(`membership.lock_bundle`) 읽은 `revision`을 대조한 뒤(`errors.check_revision`) `revision`을 하나 올리고
`bundle_events` 한 줄을 남긴다. 문서 수와 진행 수는 `load_bundle_counts`가 센다.
"""

from collections.abc import Collection
from dataclasses import dataclass, replace
from uuid import uuid4

from pydantic import BaseModel
from sqlalchemy import Select, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.resolve import get_effective_access
from app.models import Employee
from app.routers.admin import KstDatetime
from app.sop.bundle_code import format_bundle_code
from app.sop.constants import ASIS_SIDE, OWNER_ROLE
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.mappings import count_progress
from app.sop.membership import BUNDLE_ADMIN, has_bundle_admin, lock_bundle
from app.sop.models import Bundle, BundleMember, Document, Mapping

REFERENCE_MANAGE = "reference.manage"  # 씨앗 묶음(is_seed)을 목록에서 보는 권한
MAX_MEMBERS = 200  # 묶음 하나의 구성원 수 상한 — 개요 응답이 끝없이 커지지 않게


class ProgressOut(BaseModel):
    """배정 진행 — As-is 번호 묶음 수와 그 가운데 To-be가 정해진 수."""

    groups: int
    assigned: int


class MemberOut(BaseModel):
    login_id: str
    role: str
    name: str
    korean_name: str
    # employees 행이 없거나 퇴직자면 false — 화면이 "접근 못 하는 구성원"을 표시한다
    active: bool


class MemberNameOut(BaseModel):
    """카드가 멤버를 이름으로 보이는 데 쓰는 줄인 꼴 — 이름이 비면 화면이 login_id로 돌아선다."""

    login_id: str
    name: str
    korean_name: str


class BundleListItem(BaseModel):
    id: int
    code: str
    title: str
    output_lang: str
    # 구성원이 아닌 `bundle.admin`이 보는 묶음이면 None
    my_role: str | None
    n_asis_docs: int
    n_tobe_docs: int
    progress: ProgressOut
    updated_at: KstDatetime
    member_names: list[MemberNameOut]  # owner 먼저, 그 안에서는 login_id 순 — Bundle 카드의 멤버 줄


class BundleOut(BundleListItem):
    default_justification: str
    members: list[MemberOut]
    revision: int
    can_manage_members: bool  # owner이거나 `bundle.admin` — 화면은 이 값으로 구성원 고치기를 연다(사용자 결정 2026-12-04)
    can_delete: bool  # 삭제 라우트(owner · `bundle.admin`)와 같은 판정 — 화면은 이 값으로 묶음 지우기를 연다
    n_documents: int  # 지울 때 함께 사라지는 문서 수(읽히지 않은 행까지) — 확인 창이 알린다
    n_mappings: int  # 지울 때 함께 사라지는 매핑 행 수


@dataclass(frozen=True)
class BundleCounts:
    n_asis_docs: int = 0
    n_tobe_docs: int = 0
    groups: int = 0
    assigned: int = 0


async def load_bundle_counts(session: AsyncSession, bundle_ids: Collection[int]) -> dict[int, BundleCounts]:
    """묶음별 문서 수와 배정 진행 — 목록과 개요가 함께 쓴다. 묶음 여럿을 질의 하나씩으로 센다.

    문서 수는 읽힌(ready) 문서만 — 받지 않았거나 추출에 실패한 행은 까닭을 보이려고 남긴 것이라 세지 않는다.
    진행은 내용 줄이 있는 번호 묶음 수와 그 가운데 배정이 끝난(상태 assigned) 수 — 판정은 mappings.count_progress가 한다.
    """
    counts = {bundle_id: BundleCounts() for bundle_id in bundle_ids}
    if not counts:
        return counts
    rows = await session.execute(
        select(Document.bundle_id, Document.side, func.count())
        .where(Document.bundle_id.in_(list(counts)), Document.status == "ready")
        .group_by(Document.bundle_id, Document.side)
    )
    for bundle_id, side, n in rows:
        current = counts[bundle_id]
        counts[bundle_id] = replace(current, **{"n_asis_docs" if side == ASIS_SIDE else "n_tobe_docs": n})
    for bundle_id, progress in (await count_progress(session, list(counts))).items():
        counts[bundle_id] = replace(counts[bundle_id], groups=progress.groups, assigned=progress.assigned)
    return counts


async def load_member_names(session: AsyncSession, bundle_ids: Collection[int]) -> dict[int, list[MemberNameOut]]:
    """묶음별 구성원 이름 — 목록이 질의 하나로 읽는다. 순서는 load_members와 같다(owner 먼저, login_id 순)."""
    names: dict[int, list[MemberNameOut]] = {bundle_id: [] for bundle_id in bundle_ids}
    if not names:
        return names
    rows = await session.execute(
        select(BundleMember.bundle_id, BundleMember.login_id, Employee.name, Employee.korean_name)
        .outerjoin(Employee, Employee.login_id == BundleMember.login_id)
        .where(BundleMember.bundle_id.in_(list(names)))
        .order_by(BundleMember.bundle_id, BundleMember.role.desc(), BundleMember.login_id)
    )
    for bundle_id, login_id, name, korean_name in rows:
        names[bundle_id].append(MemberNameOut(login_id=login_id, name=name or "", korean_name=korean_name or ""))
    return names


def _build_list_item(
    bundle: Bundle, my_role: str | None, counts: BundleCounts, member_names: list[MemberNameOut]
) -> BundleListItem:
    return BundleListItem(
        id=bundle.id, code=bundle.code, title=bundle.title, output_lang=bundle.output_lang, my_role=my_role,
        n_asis_docs=counts.n_asis_docs, n_tobe_docs=counts.n_tobe_docs,
        progress=ProgressOut(groups=counts.groups, assigned=counts.assigned), updated_at=bundle.updated_at,
        member_names=member_names,
    )


def _build_visible_query(login_id: str, permissions: Collection[str]) -> Select[tuple[Bundle, str | None]]:
    """묶음 목록의 규칙 하나 — 내가 구성원인 묶음(`bundle.admin`이면 전부), 씨앗 묶음은 `reference.manage`에게만. 최근에 고친 것부터."""
    query = (
        select(Bundle, BundleMember.role)
        .outerjoin(BundleMember, and_(BundleMember.bundle_id == Bundle.id, BundleMember.login_id == login_id))
        .order_by(Bundle.updated_at.desc(), Bundle.id.desc())
    )
    if BUNDLE_ADMIN not in permissions:
        query = query.where(BundleMember.login_id.is_not(None))
    if REFERENCE_MANAGE not in permissions:
        query = query.where(Bundle.is_seed.is_(False))
    return query


async def list_visible_bundles(session: AsyncSession, login_id: str) -> list[BundleListItem]:
    """내가 구성원인 묶음(`bundle.admin`이면 전부), 최근에 고친 것부터. 씨앗 묶음은 `reference.manage`에게만 싣는다."""
    permissions = (await get_effective_access(session, login_id)).permissions
    rows = (await session.execute(_build_visible_query(login_id, permissions))).all()
    counts = await load_bundle_counts(session, [bundle.id for bundle, _ in rows])
    member_names = await load_member_names(session, [bundle.id for bundle, _ in rows])
    return [_build_list_item(bundle, my_role, counts[bundle.id], member_names[bundle.id]) for bundle, my_role in rows]


async def list_visible_bundle_ids(session: AsyncSession, login_id: str) -> set[int]:
    """묶음 목록과 같은 규칙의 묶음 id — 묶음 목록 밖에서 "이 사람이 여는 묶음"을 거를 때(N13 추천 점검)."""
    permissions = (await get_effective_access(session, login_id)).permissions
    return {bundle.id for bundle, _ in (await session.execute(_build_visible_query(login_id, permissions))).all()}


async def load_members(session: AsyncSession, bundle_id: int) -> list[MemberOut]:
    """구성원(이름 · 활성 포함) — owner가 앞에 오고 그 안에서는 loginId 순이다."""
    rows = await session.execute(
        select(BundleMember, Employee)
        .outerjoin(Employee, Employee.login_id == BundleMember.login_id)
        .where(BundleMember.bundle_id == bundle_id)
        # 역할 이름이 가나다순으로 editor < owner라 거꾸로 세워야 owner가 앞에 온다
        .order_by(BundleMember.role.desc(), BundleMember.login_id)
    )
    return [
        MemberOut(
            login_id=member.login_id,
            role=member.role,
            name=employee.name if employee else "",
            korean_name=employee.korean_name if employee else "",
            active=employee is not None and employee.active,
        )
        for member, employee in rows
    ]


async def build_bundle_out(session: AsyncSession, bundle: Bundle, login_id: str) -> BundleOut:
    members = await load_members(session, bundle.id)
    my_role = next((member.role for member in members if member.login_id == login_id), None)
    counts = (await load_bundle_counts(session, [bundle.id]))[bundle.id]
    is_manager = my_role == OWNER_ROLE or await has_bundle_admin(session, login_id)
    n_documents = await session.scalar(select(func.count()).select_from(Document).where(Document.bundle_id == bundle.id)) or 0
    n_mappings = await session.scalar(select(func.count()).select_from(Mapping).where(Mapping.bundle_id == bundle.id)) or 0
    return BundleOut(
        **_build_list_item(
            bundle, my_role, counts, [MemberNameOut(login_id=m.login_id, name=m.name, korean_name=m.korean_name) for m in members]
        ).model_dump(),
        default_justification=bundle.default_justification, members=members, revision=bundle.revision,
        can_manage_members=is_manager, can_delete=is_manager, n_documents=n_documents, n_mappings=n_mappings,
    )


async def create_bundle(
    session: AsyncSession, *, title: str, output_lang: str, default_justification: str, actor: str, is_seed: bool = False
) -> Bundle:
    """묶음을 만들고 만든 사람을 owner로 넣는다. 정답표 씨앗 묶음(N13)도 이 길로 만든다(is_seed — 목록에서 `reference.manage`에게만 보인다)."""
    # 코드는 id에서 만든다 — id가 정해질 때까지 유일 제약에 걸리지 않는 임시 값을 둔다
    bundle = Bundle(
        code=f"~{uuid4().hex[:19]}", title=title, output_lang=output_lang, default_justification=default_justification,
        is_seed=is_seed, created_by=actor,
    )
    session.add(bundle)
    await session.flush()
    bundle.code = format_bundle_code(bundle.id)
    # 코드를 바로 DB에 쓴다 — 쓰지 않은 채 같은 세션이 묶음을 다시 읽으면(lock_bundle의 refresh) 임시 값으로 되돌아간다
    await session.flush()
    session.add(BundleMember(bundle_id=bundle.id, login_id=actor, role=OWNER_ROLE, added_by=actor))
    payload: dict[str, object] = {"output_lang": output_lang} | ({"is_seed": True} if is_seed else {})
    record_event(session, bundle_id=bundle.id, actor=actor, kind="bundle.create", payload=payload)
    return bundle


async def update_bundle(
    session: AsyncSession, bundle: Bundle, *, revision: int, title: str | None, default_justification: str | None,
    actor: str,
) -> None:
    """제목 · 묶음 사유를 고친다(값이 같으면 revision · 기록 그대로). 기록에는 바뀐 칸의 이름만 남긴다(글은 담지 않는다)."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    changed: list[str] = []
    if title is not None and title != bundle.title:
        bundle.title = title
        changed.append("title")
    if default_justification is not None and default_justification != bundle.default_justification:
        bundle.default_justification = default_justification
        changed.append("default_justification")
    if not changed:  # 바뀐 것이 없다 — revision을 올리면 다른 화면의 쓰기가 까닭 없이 409를 만난다
        return
    bundle.revision += 1
    record_event(session, bundle_id=bundle.id, actor=actor, kind="bundle.update", payload={"fields": changed})


async def _has_other_active_owner(session: AsyncSession, bundle_id: int, login_id: str) -> bool:
    """login_id 말고도 묶음을 열 수 있는 owner가 있는가 — 퇴직했거나 직원 목록에 없는 owner는 세지 않는다(묶음을 열지 못한다)."""
    other = await session.scalar(
        select(BundleMember.login_id)
        .join(Employee, Employee.login_id == BundleMember.login_id)
        .where(
            BundleMember.bundle_id == bundle_id,
            BundleMember.role == OWNER_ROLE,
            BundleMember.login_id != login_id,
            Employee.active.is_(True),
        )
        .limit(1)
    )
    return other is not None


async def put_member(
    session: AsyncSession, bundle: Bundle, *, revision: int, login_id: str, role: str, actor: str
) -> None:
    """구성원을 더하거나, 이미 있으면 역할을 바꾼다. 묶음을 열 수 있는 마지막 owner를 editor로 내리지는 못한다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    member = await session.get(BundleMember, (bundle.id, login_id))
    if member is None:
        employee = await session.get(Employee, login_id)
        if employee is None or not employee.active:
            raise_rule(422, "unknown_member", login_ids=[login_id])
        total = await session.scalar(
            select(func.count()).select_from(BundleMember).where(BundleMember.bundle_id == bundle.id)
        ) or 0
        if total >= MAX_MEMBERS:
            raise_rule(422, "too_many_members", limit=MAX_MEMBERS)
        session.add(BundleMember(bundle_id=bundle.id, login_id=login_id, role=role, added_by=actor))
        payload: dict[str, object] = {"login_id": login_id, "role": role}
        kind = "member.add"
    else:
        if member.role == role:
            return
        if member.role == OWNER_ROLE and not await _has_other_active_owner(session, bundle.id, login_id):
            raise_rule(409, "last_owner")
        payload = {"login_id": login_id, "from": member.role, "to": role}
        kind = "member.role"
        member.role = role
    bundle.revision += 1
    record_event(session, bundle_id=bundle.id, actor=actor, kind=kind, payload=payload)


async def remove_member(session: AsyncSession, bundle: Bundle, *, revision: int, login_id: str, actor: str) -> None:
    """구성원을 뺀다. 묶음을 열 수 있는 owner(활성 직원)가 0명이 되는 삭제는 거절한다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    member = await session.get(BundleMember, (bundle.id, login_id))
    if member is None:
        raise_rule(404, "member_not_found")
    if member.role == OWNER_ROLE and not await _has_other_active_owner(session, bundle.id, login_id):
        raise_rule(409, "last_owner")
    payload = {"login_id": login_id, "role": member.role}
    await session.delete(member)
    bundle.revision += 1
    record_event(session, bundle_id=bundle.id, actor=actor, kind="member.remove", payload=payload)
