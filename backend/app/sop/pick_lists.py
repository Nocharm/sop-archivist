"""Pick list — 두 칸(Justification · Change summary)이 고르는 전사 공용 문구. 관리자가 넣은 것만 목록에 나오고, 사람이 저장하며 쓴 새 글은 후보로
모였다가 관리자가 올리면 목록에 든다(사용자 결정 2026-12-11 — 다른 묶음에서 쓴 글이 저절로 모두의 목록에 섞이지 않게).

표는 models.JustificationPhrase 하나(field로 나눈다). 고치거나 꺼도 이미 저장된 매핑의 글은 바뀌지 않는다(목록만). 커밋은 부른 쪽이 한다.
"""

import re
from typing import Annotated, Literal

from pydantic import BaseModel, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.routers.admin import KstDatetime
from app.sop.constants import NOT_APPLICABLE_TEXT, PICK_FIELDS
from app.sop.errors import raise_rule
from app.sop.identity_text import fold_blanks
from app.sop.models import JustificationPhrase
from app.sop.schemas import NO_NUL

MAX_PICK_CHARS = 1000  # 문구 하나의 글자 상한(칸 폭) — 더 긴 Change summary는 후보로 모으지 않는다
MAX_PICKS = 200  # 고르는 목록에 싣는 문구 수(칸마다) — 최근에 쓴 것부터

PickField = Literal["justification", "change_summary"]
PickText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_PICK_CHARS), NO_NUL]


class PickCreateIn(BaseModel):
    model_config = {"extra": "forbid"}

    field: PickField
    text: PickText
    lang: Literal["ko", "en"]


class PickUpdateIn(BaseModel):
    model_config = {"extra": "forbid"}

    text: PickText | None = None
    active: bool | None = None
    listed: bool | None = None


class PickOut(BaseModel):
    id: int
    text: str
    lang: str
    use_count: int


class PickListsOut(BaseModel):
    justification: list[PickOut]
    change_summary: list[PickOut]


class PickAdminOut(PickOut):
    field: PickField
    last_used_at: KstDatetime
    created_by: str
    active: bool
    listed: bool


class PickAdminListOut(BaseModel):
    items: list[PickAdminOut]


_QUOTED = re.compile(r"\([^()]*\)|\[[^\[\]]*\]|\"[^\"]*\"|“[^”]*”|‘[^’]*’|'[^']*'|「[^」]*」")
_HANGUL = re.compile("[가-힣]")
_LATIN = re.compile("[A-Za-z]")


def detect_written_lang(text: str, fallback: str) -> str:
    """글이 어느 말로 쓰였나(ko · en) — 따옴표 · 괄호 안을 뺀 틀 글로 본다. 영어 문장이 한글 용어를 인용한 사유가 ko로 넘어가지 않게
    (실사례 ko 묶음의 영어 사유 절반이 그 꼴이다). 틀 글에 글자가 없으면 fallback(묶음 출력 언어)."""
    frame = _QUOTED.sub(" ", text)
    if _HANGUL.search(frame):
        return "ko"
    return "en" if _LATIN.search(frame) else fallback


async def _find_pick(session: AsyncSession, field: str, folded: str) -> JustificationPhrase | None:
    return await session.scalar(
        select(JustificationPhrase).where(JustificationPhrase.field == field, JustificationPhrase.text == folded)
    )


async def note_pick(session: AsyncSession, field: str, text: str, *, output_lang: str, actor: str, may_add: bool = True) -> None:
    """저장한 글을 적는다 — 있던 문구면 쓰인 수를 늘리고, 새 글이면 후보(listed=false)로 더한다(may_add일 때만). 빈 글 · 너무 긴 글은 적지 않는다."""
    folded = fold_blanks(text)
    if not folded or folded == NOT_APPLICABLE_TEXT or len(folded) > MAX_PICK_CHARS:
        return
    pick = await _find_pick(session, field, folded)
    if pick is None:
        if not may_add:
            return
        try:
            # 다른 묶음의 저장이 같은 글을 막 넣었으면 유일 제약에 걸린다 — 그 저장만 물리고 있던 행을 쓴다
            async with session.begin_nested():
                session.add(JustificationPhrase(
                    field=field, text=folded, lang=detect_written_lang(folded, output_lang), created_by=actor, listed=False,
                ))
            return
        except IntegrityError:
            pick = await _find_pick(session, field, folded)
            if pick is None:
                raise
    pick.use_count += 1
    pick.last_used_at = now()


def _build_admin_out(pick: JustificationPhrase) -> PickAdminOut:
    return PickAdminOut(
        id=pick.id, field=pick.field, text=pick.text, lang=pick.lang, use_count=pick.use_count, last_used_at=pick.last_used_at,  # type: ignore[arg-type] -- field는 DB CHECK가 본다
        created_by=pick.created_by, active=pick.active, listed=pick.listed,
    )


async def list_picks(session: AsyncSession, field: str, limit: int = MAX_PICKS) -> list[JustificationPhrase]:
    """한 칸의 고르는 목록 — 목록에 든 켜진 문구를 최근에 쓴 것부터."""
    return list(await session.scalars(
        select(JustificationPhrase)
        .where(JustificationPhrase.field == field, JustificationPhrase.active.is_(True), JustificationPhrase.listed.is_(True))
        .order_by(JustificationPhrase.last_used_at.desc(), JustificationPhrase.id.desc())
        .limit(limit)
    ))


async def load_pick_lists(session: AsyncSession) -> PickListsOut:
    """두 칸의 고르는 목록."""
    found = {
        field: [PickOut(id=pick.id, text=pick.text, lang=pick.lang, use_count=pick.use_count) for pick in await list_picks(session, field)]
        for field in PICK_FIELDS
    }
    return PickListsOut(**found)


async def list_admin_picks(session: AsyncSession) -> PickAdminListOut:
    """관리 화면의 목록 — 두 칸, 꺼진 것 · 후보까지, 최근에 쓴 것부터."""
    picks = await session.scalars(
        select(JustificationPhrase).order_by(JustificationPhrase.last_used_at.desc(), JustificationPhrase.id.desc())
    )
    return PickAdminListOut(items=[_build_admin_out(pick) for pick in picks])


def _fold_or_refuse(text: str) -> str:
    folded = fold_blanks(text)
    if not folded:
        raise_rule(422, "phrase_empty")
    return folded


async def create_pick(session: AsyncSession, body: PickCreateIn, *, actor: str) -> PickAdminOut:
    """관리자가 문구를 넣는다 — 이미 후보로 모였거나 꺼 둔 같은 글이면 그 행을 목록에 올린다(다시 치게 하지 않는다). 이미 목록에 있으면 409."""
    folded = _fold_or_refuse(body.text)
    pick = await _find_pick(session, body.field, folded)
    if pick is not None:
        if pick.listed and pick.active:
            raise_rule(409, "phrase_exists", phrase_id=pick.id)
        pick.listed = pick.active = True
        pick.lang = body.lang
    else:
        pick = JustificationPhrase(field=body.field, text=folded, lang=body.lang, created_by=actor, use_count=0, listed=True)
        session.add(pick)
    await session.flush()
    return _build_admin_out(pick)


async def update_pick(session: AsyncSession, pick_id: int, body: PickUpdateIn) -> PickAdminOut:
    """문구를 고치거나 끄고 켜거나 후보를 목록에 올린다 — 이미 저장된 매핑의 글은 바뀌지 않는다."""
    pick = await session.get(JustificationPhrase, pick_id)
    if pick is None:
        raise_rule(404, "phrase_not_found")
    if body.text is not None:
        folded = _fold_or_refuse(body.text)
        taken = await _find_pick(session, pick.field, folded)
        if taken is not None and taken.id != pick_id:
            raise_rule(409, "phrase_exists", phrase_id=taken.id)
        pick.text = folded
    if body.active is not None:
        pick.active = body.active
    if body.listed is not None:
        pick.listed = body.listed
    await session.flush()
    return _build_admin_out(pick)

