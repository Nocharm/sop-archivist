"""문단 API — 묶음 한 쪽(As-is · To-be)의 문단과 줄 전부, 줄의 문장마다 나누기 자리(한 문단 모델 §7). 두 쪽 같은 꼴이다.
원문 글이라 묶음 구성원(owner · editor)만 연다 — 아니면 있는 묶음 · 줄도 404다."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.membership import BundleContext, require_bundle_role
from app.sop.paragraph_store import ParagraphsOut, load_bundle_paragraphs, load_sentence_cuts

router = APIRouter(prefix="/api/bundles", tags=["paragraphs"])

_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
Side = Annotated[Literal["asis", "tobe"], Query()]


@router.get("/{bundle_id}/paragraphs", response_model=ParagraphsOut)
async def get_bundle_paragraphs(
    side: Side, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> ParagraphsOut:
    return await load_bundle_paragraphs(session, ctx.bundle, side)


class SentenceCutsOut(BaseModel):
    cuts: list[int]  # 줄 글 안에서 둘째 문장부터의 시작 자리(오름차순) — 문장이 하나뿐이거나 나눌 수 없는 줄이면 빈 목록


@router.get("/{bundle_id}/lines/{line_id}/sentence-cuts", response_model=SentenceCutsOut)
async def get_sentence_cuts(
    line_id: Annotated[int, Path(ge=1, le=2_147_483_647)],
    ctx: BundleContext = Depends(_require_member),
    session: AsyncSession = Depends(get_session),
) -> SentenceCutsOut:
    """문장마다 나누기의 자리 — 나누기 창을 열 때만 읽는다(두 쪽 같다)."""
    return SentenceCutsOut(cuts=await load_sentence_cuts(session, ctx.bundle, line_id))
