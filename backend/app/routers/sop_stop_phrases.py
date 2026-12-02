"""같은 글 제외 문구 관리 API(guideline.manage) — 같은 글 제안에서 뺄 문구를 보고, 더하고, 뺀다(F6, 사용자 결정 D6).

문구는 저장 꼴(정규화한 글의 대소문자를 접은 것)로 담아 같은 문구가 두 번 들지 않는다. 목록은 묶음과 무관한 전역 값이고,
같은 글 후보(match.list_identical_candidates)가 읽을 때마다 본다 — 더하거나 빼면 다음 읽기부터 따른다.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.db import get_session
from app.routers.admin import KstDatetime
from app.sop.errors import raise_rule
from app.sop.identity_text import normalize_stop_phrase
from app.sop.models import IdentityStopPhrase
from app.sop.schemas import NO_NUL
from app.sop.tobe import MAX_DB_INT

router = APIRouter(prefix="/api/admin/identity-stop-phrases", tags=["sop-stop-phrases"])

# 각 엔드포인트의 첫 의존성으로 건다 — 경로 변수가 아무 값이어도 권한 없는 사람은 403이 먼저 난다(test_admin_ops가 전 라우트로 확인).
# 새 권한을 두지 않고 AI 지침과 같은 권한을 쓴다(설계 §3 F6 — 같은 사람이 제안의 기준을 고친다)
_require_guideline_manage = require_permission("guideline.manage")

MAX_PHRASE_CHARS = 200  # identity_stop_phrases.phrase 열 길이 — 넣은 글과 저장 꼴 둘 다 이 안이어야 한다(대소문자 접기는 글을 늘릴 수 있다: ß → ss)
PhraseIdPath = Annotated[int, Path(ge=1, le=MAX_DB_INT)]
# 공백만인 문구는 막고 앞뒤 공백은 걷는다. NO_NUL은 StringConstraints 뒤에 둔다 — 앞에 두면 길이를 공백을 걷기 전에 잰다
PhraseText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_PHRASE_CHARS), NO_NUL]


class StopPhraseCreateIn(BaseModel):
    phrase: PhraseText


class StopPhraseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    phrase: str  # 저장 꼴 — 넣은 글이 아니라 정규화한 글
    created_by: str
    created_at: KstDatetime


@router.get("", response_model=list[StopPhraseOut])
async def list_stop_phrases(
    _login_id: str = Depends(_require_guideline_manage),
    session: AsyncSession = Depends(get_session),
) -> list[IdentityStopPhrase]:
    return list(await session.scalars(select(IdentityStopPhrase).order_by(IdentityStopPhrase.id)))


@router.post("", response_model=StopPhraseOut, status_code=201)
async def create_stop_phrase(
    body: StopPhraseCreateIn,
    login_id: str = Depends(_require_guideline_manage),
    session: AsyncSession = Depends(get_session),
) -> IdentityStopPhrase:
    phrase = normalize_stop_phrase(body.phrase)
    if not phrase:  # 보이지 않는 글자뿐인 문구
        raise_rule(422, "stop_phrase_empty")
    if len(phrase) > MAX_PHRASE_CHARS:  # sqlite는 열 길이를 보지 않지만 Postgres는 저장에서 500이 된다
        raise_rule(422, "stop_phrase_too_long", max_chars=MAX_PHRASE_CHARS)
    if await session.scalar(select(IdentityStopPhrase.id).where(IdentityStopPhrase.phrase == phrase)) is not None:
        raise_rule(409, "stop_phrase_exists", phrase=phrase)
    row = IdentityStopPhrase(phrase=phrase, created_by=login_id)
    session.add(row)
    try:
        await session.commit()
    except IntegrityError:
        # 두 사람이 같은 문구를 함께 넣었다 — 유일 제약이 둘째를 막는다
        await session.rollback()
        raise_rule(409, "stop_phrase_exists", phrase=phrase)
    return row


@router.delete("/{phrase_id}", status_code=204)
async def delete_stop_phrase(
    phrase_id: PhraseIdPath,
    _login_id: str = Depends(_require_guideline_manage),
    session: AsyncSession = Depends(get_session),
) -> Response:
    row = await session.get(IdentityStopPhrase, phrase_id)
    if row is None:
        raise_rule(404, "stop_phrase_not_found")
    await session.delete(row)
    await session.commit()
    return Response(status_code=204)
