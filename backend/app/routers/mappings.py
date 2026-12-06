"""매핑 API — 묶음의 매핑 읽기 · 저장 · 되돌리기, 글자까지 같은 묶음 한꺼번에 보내기(Batch), 묶음의 Justification 고유값 · 일괄 바꾸기,
쓴 사유의 목록(고르는 목록 · 관리).

매핑은 구성원(owner · editor)만 읽고 쓴다 — 아니면 있는 묶음도 404다(원문과 함께 보는 값이라 `bundle.admin`에게 열지 않는다).
사유 목록은 전사 공용이라 로그인한 활성 계정이면 읽고, 고치고 끄는 것은 `reference.manage`다.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.auth import get_current_user
from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.exact_match import ExactMatchesOut, ExactSendIn, ExactSendOut, load_exact_matches, send_exact_matches
from app.sop.mappings import (
    CompareOut,
    JustificationListOut,
    JustificationReplaceIn,
    MappingSaveIn,
    MappingsOut,
    MappingUndoIn,
    MappingWriteOut,
    PhraseAdminListOut,
    PhraseAdminOut,
    PhraseListOut,
    PhraseUpdateIn,
    list_admin_phrases,
    list_justifications,
    list_phrases,
    load_bundle_mappings,
    load_mapping_compare,
    replace_justification,
    save_mappings,
    undo_mappings,
    update_phrase,
)
from app.sop.membership import BundleContext, ensure_active_account, require_bundle_role

router = APIRouter(prefix="/api", tags=["mappings"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
_require_reference_manage = require_permission("reference.manage")
PhraseIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]
MappingIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]


@router.get("/bundles/{bundle_id}/mappings", response_model=MappingsOut)
async def get_bundle_mappings(
    ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> MappingsOut:
    return await load_bundle_mappings(session, ctx.bundle)


@router.get("/bundles/{bundle_id}/mappings/{mapping_id}/compare", response_model=CompareOut)
async def get_mapping_compare(
    mapping_id: MappingIdPath,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> CompareOut:
    """매핑 행 하나의 비교 보기(N10-R5) — 두 단의 줄과 맺은 쌍, 바뀌지 않음 상태."""
    return await load_mapping_compare(session, ctx.bundle, mapping_id)


@router.post("/bundles/{bundle_id}/mappings/save", response_model=MappingWriteOut)
async def post_mappings_save(
    body: MappingSaveIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> MappingWriteOut:
    out = await save_mappings(session, ctx.bundle, body, actor=ctx.login_id)
    await session.commit()
    return out


@router.post("/bundles/{bundle_id}/mappings/undo", response_model=MappingWriteOut)
async def post_mappings_undo(
    body: MappingUndoIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> MappingWriteOut:
    out = await undo_mappings(session, ctx.bundle, revision=body.revision, actor=ctx.login_id)
    await session.commit()
    return out


@router.get("/bundles/{bundle_id}/exact-matches", response_model=ExactMatchesOut)
async def get_exact_matches(
    ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> ExactMatchesOut:
    """Batch 탭(사용자 결정 2026-12-06) — 보내지 않은 묶음 가운데 To-be 섹션 하나와 글자까지 같은 것."""
    return await load_exact_matches(session, ctx.bundle)


@router.post("/bundles/{bundle_id}/exact-matches/send", response_model=ExactSendOut)
async def post_exact_matches_send(
    body: ExactSendIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> ExactSendOut:
    """고른 Batch 후보를 한 번의 저장으로 보낸다 — 되돌리기 한 번."""
    out = await send_exact_matches(session, ctx.bundle, body, actor=ctx.login_id)
    await session.commit()
    return out


@router.get("/bundles/{bundle_id}/justifications", response_model=JustificationListOut)
async def get_bundle_justifications(
    ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> JustificationListOut:
    """이 묶음 행들의 Justification 고유값 — 값 · 행 수 · 묶음 수(사용자 결정 2026-12-06, Batch 탭 "사유" 갈래)."""
    return await list_justifications(session, ctx.bundle)


@router.post("/bundles/{bundle_id}/justifications/replace", response_model=MappingWriteOut)
async def post_bundle_justifications_replace(
    body: JustificationReplaceIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> MappingWriteOut:
    """그 글과 똑같은 행 전부의 Justification을 새 글로(빈 글이면 지우기) — 한 번의 저장, 되돌리기 한 번."""
    out = await replace_justification(session, ctx.bundle, body, actor=ctx.login_id)
    await session.commit()
    return out


@router.get("/justification-phrases", response_model=PhraseListOut)
async def get_justification_phrases(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> PhraseListOut:
    await ensure_active_account(session, login_id)
    return await list_phrases(session)


@router.get("/admin/justification-phrases", response_model=PhraseAdminListOut)
async def get_admin_justification_phrases(
    _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> PhraseAdminListOut:
    return await list_admin_phrases(session)


@router.patch("/admin/justification-phrases/{phrase_id}", response_model=PhraseAdminOut)
async def patch_admin_justification_phrase(
    phrase_id: PhraseIdPath,
    body: PhraseUpdateIn,
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> PhraseAdminOut:
    out = await update_phrase(session, phrase_id, body)
    await session.commit()
    return out
