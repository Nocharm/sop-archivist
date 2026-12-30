"""매핑 API — 묶음의 매핑 읽기 · 저장 · 되돌리기, To-be에만 있는 내용 훑기, 글자까지 같은 묶음 한꺼번에 보내기(Batch), 묶음의 Justification 고유값 · 일괄 바꾸기,
두 칸의 Pick list(고르는 목록 · 관리).

매핑은 구성원(owner · editor)이 읽고 쓰고, `bundle.view`는 읽기(GET)만 한다 — 아니면 있는 묶음도 404다(원문과 함께 보는 값이라 `bundle.admin`에게 열지 않는다).
Pick list는 전사 공용이라 로그인한 활성 계정이면 읽고, 고치고 끄는 것은 `reference.manage`다.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.ai_models import has_usable_model
from app.auth import get_current_user
from app.db import get_session
from app.settings import settings
from app.sop.ai.change_summary_job import CHANGE_SUMMARY_FEATURE
from app.sop.ai.llm import resolve_call_plan
from app.sop.ai.runner import AiCallFailed
from app.sop.asis_rank import AsisCandidatesOut, load_asis_candidates
from app.sop.change_summary_ai import SummaryStateOut, load_summary_state, request_summary
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.exact_match import (
    HIT_DEFAULT,
    HIT_HIGH,
    HIT_LOW,
    MIN_CHARS_HIGH,
    MIN_CHARS_LOW,
    BatchParams,
    ExactMatchesOut,
    ExactSendIn,
    ExactSendOut,
    MeaningChoice,
    load_exact_matches,
    send_exact_matches,
)
from app.sop.export import find_fillable_cards, list_rule_cards
from app.sop.unchanged_rules import CONTAINED_MIN_CHARS
from app.sop.mappings import (
    ExtraText,
    FillUnchangedIn,
    JustificationListOut,
    JustificationReplaceIn,
    MappingSaveIn,
    MappingsOut,
    MappingUndoIn,
    MappingWriteOut,
    StepLevelsIn,
    SummaryText,
    fill_unchanged,
    list_justifications,
    load_bundle_mappings,
    load_mapping_compare,
    replace_justification,
    save_mappings,
    set_step_levels,
    undo_mappings,
)
from app.sop.membership import BundleContext, ensure_active_account, require_bundle_role
from app.sop.unchanged import RowCompareOut
from app.sop.pick_lists import (
    PickAdminListOut,
    PickAdminOut,
    PickCreateIn,
    PickListsOut,
    PickUpdateIn,
    create_pick,
    list_admin_picks,
    load_pick_lists,
    update_pick,
)
from app.sop.pick_suggest import (
    PickSuggestIn,
    PickSuggestOut,
    PickTranslateIn,
    PickTranslateOut,
    WordingCounts,
    load_wording,
    pick_wording,
    rank_picks,
    translate_entered,
)
from app.sop.schemas import AiModelSelector
from app.sop.tobe_only import ToBeOnlyOut, load_to_be_only

router = APIRouter(prefix="/api", tags=["mappings"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
# 읽기(GET)는 구성원과 `bundle.view`(구성원이 아니어도 읽기만, 사용자 결정 2026-12-14) — 쓰기는 구성원만
_require_reader = require_bundle_role(OWNER_ROLE, EDITOR_ROLE, view=True)
_require_reference_manage = require_permission("reference.manage")
PickIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]
MappingIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]


@router.get("/bundles/{bundle_id}/mappings", response_model=MappingsOut)
async def get_bundle_mappings(
    ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> MappingsOut:
    return await load_bundle_mappings(session, ctx.bundle)


@router.get("/bundles/{bundle_id}/mappings/{mapping_id}/compare", response_model=RowCompareOut)
async def get_mapping_compare(
    mapping_id: MappingIdPath,
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> RowCompareOut:
    """그 매핑 행이 든 행의 비교 보기(N10-R5) — 어느 To-be에도 없는 줄, 그다음 To-be마다 맺은 문단 한 줄씩과 갈래별 수."""
    return await load_mapping_compare(session, ctx.bundle, mapping_id)


class EnteredTextsIn(BaseModel):
    """이 행에 이미 쓰여 있는 글 — 창의 두 칸 그대로(저장 전 글도)."""

    model_config = {"extra": "forbid"}

    change_summary: SummaryText = ""
    justification: ExtraText = ""


class SummaryRequestIn(BaseModel):
    model_config = {"extra": "forbid"}

    force: bool = False  # 다시 만들기 — 같은 글이어도 새로 묻는다
    model: AiModelSelector | None = None  # 사람이 고른 모델 — 없으면 관리자 지정 · 기본 모델(쌓을 때만 쓴다, 같은 물음의 제안이 있으면 그것)
    entered: EnteredTextsIn | None = None  # 참고할 글 — 새로 쌓을 때만 쓴다


@router.get("/bundles/{bundle_id}/mappings/{mapping_id}/change-summary", response_model=SummaryStateOut)
async def get_change_summary_state(
    mapping_id: MappingIdPath,
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> SummaryStateOut:
    """그 Excel 행의 AI 제안 상태 — 읽기만 한다(AI를 부르지 않는다)."""
    return await load_summary_state(session, ctx.bundle, mapping_id)


@router.post("/bundles/{bundle_id}/mappings/{mapping_id}/change-summary/suggest", response_model=SummaryStateOut)
async def post_change_summary_suggest(
    mapping_id: MappingIdPath,
    body: SummaryRequestIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> SummaryStateOut:
    """AI 제안을 만들어 달라고 한다 — 작업 행만 쌓는다. revision은 오르지 않는다(묶음 자료가 바뀌지 않는다)."""
    out = await request_summary(
        session, ctx.bundle, mapping_id, force=body.force, actor=ctx.login_id, model=body.model,
        entered=body.entered.model_dump() if body.entered is not None else None,
    )
    await session.commit()
    return out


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
    out = await undo_mappings(session, ctx.bundle, revision=body.revision, actor=ctx.login_id, event_id=body.event_id)
    await session.commit()
    return out


@router.get("/bundles/{bundle_id}/to-be-only", response_model=ToBeOnlyOut)
async def get_to_be_only(
    ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> ToBeOnlyOut:
    """New 탭 — To-be에만 있는 내용 가운데 남은 것 · Excel에 실을 것 · 뺀 것(사용자 결정 2026-12-11). 읽기만 한다."""
    return await load_to_be_only(session, ctx.bundle)


@router.get("/bundles/{bundle_id}/to-be-only/{paragraph_id}/asis", response_model=AsisCandidatesOut)
async def get_asis_candidates(
    paragraph_id: int, ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
) -> AsisCandidatesOut:
    """New 탭의 남은 것 하나에 맞는 As-is 다섯 — 읽기만 한다. 임베딩 서버를 부르지 않는다(저장된 벡터만)."""
    return await load_asis_candidates(session, ctx.bundle, paragraph_id)


@router.get("/bundles/{bundle_id}/exact-matches", response_model=ExactMatchesOut)
async def get_exact_matches(
    hit: Annotated[int, Query(ge=HIT_LOW, le=HIT_HIGH)] = HIT_DEFAULT,
    min_chars: Annotated[int, Query(ge=MIN_CHARS_LOW, le=MIN_CHARS_HIGH)] = CONTAINED_MIN_CHARS,
    meaning: MeaningChoice = "normal",
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> ExactMatchesOut:
    """Batch 탭(사용자 결정 2026-12-06, 넓힘 2026-12-15) — 보내지 않은 문단 가운데 Same text · Similar인 것, 조절값 셋(낱말 적중률 · 글자 하한 · 뜻)."""
    return await load_exact_matches(session, ctx.bundle, BatchParams(hit=hit, min_chars=min_chars, meaning=meaning))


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
    ctx: BundleContext = Depends(_require_reader), session: AsyncSession = Depends(get_session)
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


@router.post("/bundles/{bundle_id}/mappings/fill-unchanged", response_model=MappingWriteOut)
async def post_bundle_fill_unchanged(
    body: FillUnchangedIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> MappingWriteOut:
    """글이 같은 행의 빈 Change summary · Justification을 한꺼번에 — 이미 쓴 칸은 그대로, 되돌리기 한 번."""
    out = await fill_unchanged(session, ctx.bundle, body, await find_fillable_cards(session, ctx.bundle), actor=ctx.login_id)
    await session.commit()
    return out


@router.post("/bundles/{bundle_id}/mappings/step-levels", response_model=MappingWriteOut)
async def post_bundle_step_levels(
    body: StepLevelsIn,
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> MappingWriteOut:
    """묶음의 To-be Step No. 전부를 규칙 하나(전체 · 번호만 · 한 단계 위 · 맨 위)로 줄여 쓴다 — 보낸 곳과 글은 그대로, 되돌리기 한 번."""
    out = await set_step_levels(session, ctx.bundle, body, await list_rule_cards(session, ctx.bundle, body.rule), actor=ctx.login_id)
    await session.commit()
    return out


@router.get("/pick-lists", response_model=PickListsOut)
async def get_pick_lists(
    login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> PickListsOut:
    """두 칸의 고르는 목록 — 관리자가 넣은 켜진 문구."""
    await ensure_active_account(session, login_id)
    return await load_pick_lists(session)


@router.post("/pick-lists/suggest", response_model=PickSuggestOut)
async def post_pick_suggest(
    body: PickSuggestIn, login_id: str = Depends(get_current_user), session: AsyncSession = Depends(get_session)
) -> PickSuggestOut:
    """한글로 쓴 글에 맞는 영문 문구 — 뜻이 가까운 차례. 임베딩이 꺼졌으면 빈 목록이다. 쓴 글은 저장하지 않는다."""
    await ensure_active_account(session, login_id)
    picks = getattr(await load_pick_lists(session), body.field)
    can_translate = settings.ai_enabled and await has_usable_model(session, CHANGE_SUMMARY_FEATURE)
    await session.close()  # 임베딩 호출 동안 연결을 잡지 않는다
    return PickSuggestOut(items=await rank_picks(picks, body.text, login_id), can_translate=can_translate)


@router.post("/bundles/{bundle_id}/pick-lists/translate", response_model=PickTranslateOut)
async def post_pick_translate(
    body: PickTranslateIn, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> PickTranslateOut:
    """쓴 글을 사내 모델이 영문으로 — 이 묶음의 용어에 맞춘다. 제안이라 저장하지 않는다. 실패는 failure 코드로 알린다."""
    if not settings.ai_enabled:
        return PickTranslateOut(text=None, failure="off")
    try:
        plan = await resolve_call_plan(session, CHANGE_SUMMARY_FEATURE, body.model)
        found = await load_wording(session, ctx.bundle.id, body)
        await session.close()  # AI 호출 동안 연결을 잡지 않는다
        wording = await pick_wording(found, body.text, ctx.login_id)
        text = await translate_entered(body.text, wording, login_id=ctx.login_id, plan=plan)
        return PickTranslateOut(text=text, wording=WordingCounts(used=len(wording.used), listed=len(wording.listed), titles=len(wording.titles)))
    except AiCallFailed as exc:
        return PickTranslateOut(text=None, failure=exc.code)


@router.get("/admin/pick-lists", response_model=PickAdminListOut)
async def get_admin_pick_lists(
    _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> PickAdminListOut:
    return await list_admin_picks(session)


@router.post("/admin/pick-lists", response_model=PickAdminOut, status_code=201)
async def post_admin_pick(
    body: PickCreateIn,
    login_id: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> PickAdminOut:
    out = await create_pick(session, body, actor=login_id)
    await session.commit()
    return out


@router.patch("/admin/pick-lists/{pick_id}", response_model=PickAdminOut)
async def patch_admin_pick(
    pick_id: PickIdPath,
    body: PickUpdateIn,
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> PickAdminOut:
    out = await update_pick(session, pick_id, body)
    await session.commit()
    return out
