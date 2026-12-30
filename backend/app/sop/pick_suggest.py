"""한글로 쓴 글에 맞는 등록된 영문 문구(사용자 결정 2026-12-29) — 두 칸은 영어로 내는 자리라, 한글로 쓰면 Pick list의 영문 문구를 뜻이 가까운 차례로 보인다.
맞는 문구가 없으면 사내 모델이 그 글을 영문으로 바꿔 준다. 둘 다 제안이고, 넣고 저장하는 것은 사람이다.
영문으로 바꿀 때는 이 묶음에서 같은 칸에 쓴 영문 · Pick list의 영문 · 보낼 To-be의 제목을 함께 보내 용어와 문장 꼴을 맞춘다(사용자 결정 2026-12-30).

문구 벡터는 만든 뒤 프로세스 메모리에 둔다(단일 워커, 문구 수백 개). 임베딩 서버가 없거나 답하지 않으면 추천만 비고 화면은 그대로 돈다.
사람이 쓴 글은 로그에 남기지 않는다.
"""

import asyncio
import logging
from collections import Counter, OrderedDict
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated

import numpy as np
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import CallPlan
from app.settings import settings
from app.sop.ai.llm import AiStr, build_messages, call_llm, list_tried, parse_reply
from app.sop.ai.runner import AiCallFailed
from app.sop.constants import NOT_APPLICABLE_TEXT, PICK_CHANGE_SUMMARY, SUMMARY_COMPARE
from app.sop.examples import load_paragraph_briefs
from app.sop.meaning import INDEX_BATCH, SEARCH_TIMEOUT_SECONDS, EmbedServerDown, EmbedTextsRejected, can_try_embedding, embed_texts
from app.sop.models import DocParagraph, Document, Mapping
from app.sop.paragraph_store import load_line_paragraphs
from app.sop.pick_lists import PickField, PickOut, detect_written_lang, load_pick_lists
from app.sop.schemas import NO_NUL, AiModelSelector

logger = logging.getLogger(__name__)

PICK_EMBED_FEATURE = "meaning_pick_list"  # 임베딩 사용량 행의 기능 이름 — 앞머리 meaning_라야 관리 AI의 임베딩 상태에 든다
TRANSLATE_FEATURE = "pick_translate"  # 채팅 사용량 행의 기능 이름 — 모델은 Change summary의 것을 쓴다(같은 창의 같은 일이라 따로 고르지 않는다)
TRANSLATE_PROMPT_FILE = Path(__file__).resolve().parent.parent / "prompt.pick_translate.md"
TASK_PICK_TRANSLATE = "pick_translate"  # data 구간의 task 이름표
TRANSLATE_TIMEOUT_SECONDS = 30.0  # 사람이 창 앞에서 기다리는 상한(초) — 모델을 넘겨 가며 모두 합쳐
SUGGEST_COUNT = 3  # 보이는 문구 수
EMBED_CHARS = 500  # 벡터를 만들 때 쓰는 글자 수(문구 · 쓴 글 모두 앞에서부터)
VECTOR_CACHE_MAX = 1000  # 기억하는 문구 벡터 수 — 두 칸의 목록(200개씩)과 고친 문구가 넉넉히 든다
WORDING_POOL = 60  # 뜻이 가까운 차례를 매길 이 묶음의 영문 수(많이 쓴 것부터) — 임베딩 한두 번에 든다
WORDING_USED = 6  # 모델에 보내는 이 묶음의 영문 수
WORDING_LISTED = 4  # 모델에 보내는 Pick list 문구 수
WORDING_TITLES = 12  # 모델에 보내는 To-be 제목 수(문서 · 섹션)
WORDING_CHARS = 300  # 참고 글 하나의 글자 수 — 늘리면 답이 그만큼 늦다
MAX_CARDS = 200  # 한 행에 모이는 카드 수 상한(제목을 찾을 매핑 id)
ENTERED_MAX = 1000  # 받는 글의 글자 수 상한 — 문구 하나의 상한(pick_lists.MAX_PICK_CHARS)과 같다

EnteredText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=ENTERED_MAX), NO_NUL]

_vectors: OrderedDict[tuple[str, str], np.ndarray] = OrderedDict()  # (모델, 문구) → 길이 1의 벡터


class PickSuggestIn(BaseModel):
    model_config = {"extra": "forbid"}

    field: PickField
    text: EnteredText


class PickSuggestOut(BaseModel):
    items: list[PickOut]  # 뜻이 가까운 차례
    can_translate: bool  # 사내 모델이 켜져 있어 영문으로 바꿀 수 있다


class PickTranslateIn(BaseModel):
    model_config = {"extra": "forbid"}

    field: PickField
    text: EnteredText
    mapping_ids: list[Annotated[int, Field(ge=1, le=2_147_483_647)]] = Field(default=[], max_length=MAX_CARDS)  # 글이 들어갈 카드 — 간 To-be의 제목을 찾는다
    model: AiModelSelector | None = None  # 사람이 고른 모델 — 없으면 Change summary의 모델


class WordingCounts(BaseModel):
    """함께 보낸 참고 글의 수 — 화면이 무엇을 참고했는지 한 줄로 보인다."""

    used: int
    listed: int
    titles: int


class PickTranslateOut(BaseModel):
    text: str | None
    wording: WordingCounts | None = None
    failure: str | None = None  # off · timeout · server_error · connection · client_error · config · no_model · bad_reply


class _TranslateReply(BaseModel):
    text: AiStr


@dataclass(frozen=True)
class Wording:
    """영문으로 바꿀 때 용어를 맞출 글 — 세션을 닫고도 쓰게 글로 모은 것."""

    used: tuple[str, ...]  # 이 묶음의 같은 칸에 쓴 영문 — 많이 쓴 차례
    listed: tuple[str, ...]  # Pick list의 영문
    titles: tuple[str, ...]  # 간 To-be의 섹션 · 문서 제목


def clear_pick_vectors() -> None:
    _vectors.clear()


async def _load_vectors(texts: list[str], login_id: str) -> np.ndarray:
    """문구 벡터 — 없는 것만 만들어 기억한다."""
    model = settings.embed_model
    missing = [text for text in dict.fromkeys(texts) if (model, text) not in _vectors]
    found = {text: _vectors[model, text] for text in texts if (model, text) in _vectors}
    for at in range(0, len(missing), INDEX_BATCH):
        batch = missing[at : at + INDEX_BATCH]
        made = await embed_texts(login_id, PICK_EMBED_FEATURE, [text[:EMBED_CHARS] for text in batch], SEARCH_TIMEOUT_SECONDS)
        found.update(zip(batch, made, strict=True))
    for text in found:
        _vectors[model, text] = found[text]
        _vectors.move_to_end((model, text))
    while len(_vectors) > VECTOR_CACHE_MAX:
        _vectors.popitem(last=False)
    return np.vstack([found[text] for text in texts])


async def _rank_texts(texts: list[str], entered: str, login_id: str) -> list[int]:
    """글들의 자리를 쓴 글과 뜻이 가까운 차례로 — 임베딩이 꺼졌거나 답하지 않으면 빈 목록."""
    if not texts or not can_try_embedding():
        return []
    try:
        vectors = await _load_vectors(texts, login_id)
        asked = await embed_texts(login_id, PICK_EMBED_FEATURE, [entered[:EMBED_CHARS]], SEARCH_TIMEOUT_SECONDS)
    except (EmbedServerDown, EmbedTextsRejected):
        return []
    except ValueError:  # 같은 이름으로 서버의 모델이 바뀌어 기억한 벡터와 길이가 다르다(vstack)
        clear_pick_vectors()
        return []
    if vectors.shape[1] != asked.shape[1]:
        clear_pick_vectors()
        return []
    return [int(at) for at in np.argsort(-(vectors @ asked[0]), kind="stable")]


async def rank_picks(picks: list[PickOut], entered: str, login_id: str) -> list[PickOut]:
    """영문 문구를 쓴 글과 뜻이 가까운 차례로 SUGGEST_COUNT개 — 임베딩이 꺼졌거나 답하지 않으면 빈 목록."""
    english = [pick for pick in picks if pick.lang == "en"]
    order = await _rank_texts([pick.text for pick in english], entered, login_id)
    return [english[at] for at in order[:SUGGEST_COUNT]]


async def _load_target_titles(session: AsyncSession, bundle_id: int, mapping_ids: list[int]) -> list[str]:
    """카드들이 간 To-be 섹션의 제목과 그 문서의 제목 — 영문이 든 것만(한글뿐인 제목은 영문 용어를 알려 주지 않는다)."""
    if not mapping_ids:
        return []
    rows = (await session.execute(
        select(Mapping.target_paragraph_id, Mapping.target_line_id).where(Mapping.bundle_id == bundle_id, Mapping.id.in_(mapping_ids))
    )).all()
    by_line = await load_line_paragraphs(session, [row.target_line_id for row in rows if row.target_line_id is not None])
    paragraph_ids = list(dict.fromkeys([row.target_paragraph_id for row in rows if row.target_paragraph_id is not None] + list(by_line.values())))
    briefs = await load_paragraph_briefs(session, paragraph_ids, 0)
    documents = (await session.scalars(
        select(Document.title).join(DocParagraph, DocParagraph.document_id == Document.id).where(DocParagraph.id.in_(paragraph_ids)).distinct()
    )).all()
    titles = [briefs[paragraph_id].title for paragraph_id in paragraph_ids if paragraph_id in briefs] + sorted(documents)
    return [title for title in _clean(titles) if any("a" <= letter <= "z" for letter in title.lower())]


def _clean(texts: Iterable[str]) -> list[str]:
    return list(dict.fromkeys(short for text in texts if (short := text.strip()[:WORDING_CHARS])))


async def load_wording(session: AsyncSession, bundle_id: int, body: PickTranslateIn) -> Wording:
    """용어를 맞출 글을 모은다 — 비교에서 그대로 넣은 Change summary는 사람의 말이 아니라 뺀다."""
    is_summary = body.field == PICK_CHANGE_SUMMARY
    column = Mapping.change_summary if is_summary else Mapping.justification_extra
    query = select(column).where(Mapping.bundle_id == bundle_id, column != "", column != NOT_APPLICABLE_TEXT).order_by(Mapping.id.desc())
    if is_summary:
        query = query.where(Mapping.change_summary_source != SUMMARY_COMPARE)
    counts = Counter(text for text in (await session.scalars(query)).all() if detect_written_lang(text, "ko") == "en")
    used = _clean(text for text, _ in counts.most_common(WORDING_POOL))
    listed = _clean(pick.text for pick in getattr(await load_pick_lists(session), body.field) if pick.lang == "en")
    titles = await _load_target_titles(session, bundle_id, body.mapping_ids)
    return Wording(used=tuple(used), listed=tuple(text for text in listed if text not in used), titles=tuple(titles[:WORDING_TITLES]))


async def pick_wording(wording: Wording, entered: str, login_id: str) -> Wording:
    """쓴 글과 뜻이 가까운 것만 남긴다 — 임베딩이 없으면 많이 쓴 차례 · 목록 차례 그대로 앞에서."""
    texts = [*wording.used, *wording.listed]
    order = await _rank_texts(texts, entered, login_id) or range(len(texts))
    used = [texts[at] for at in order if at < len(wording.used)]
    listed = [texts[at] for at in order if at >= len(wording.used)]
    return Wording(used=tuple(used[:WORDING_USED]), listed=tuple(listed[:WORDING_LISTED]), titles=wording.titles)


async def translate_entered(text: str, wording: Wording, *, login_id: str, plan: CallPlan) -> str:
    """쓴 글을 사내 모델이 영문 문구로 — 실패와 읽지 못한 답은 AiCallFailed로 올라간다."""
    data = {"task": TASK_PICK_TRANSLATE, "text": text, "used": list(wording.used), "listed": list(wording.listed), "titles": list(wording.titles)}
    prompt = await asyncio.to_thread(TRANSLATE_PROMPT_FILE.read_text, encoding="utf-8")
    reply = await call_llm(
        login_id=login_id, feature=TRANSLATE_FEATURE, messages=build_messages([prompt], data),
        reasoning="low", plan=plan, attempts=1, timeout_seconds=TRANSLATE_TIMEOUT_SECONDS, total_seconds=TRANSLATE_TIMEOUT_SECONDS,
    )
    parsed = parse_reply(reply.content, _TranslateReply)
    if parsed is None or not parsed.text.strip():
        raise AiCallFailed("bad_reply", list_tried(reply))
    return parsed.text.strip()
