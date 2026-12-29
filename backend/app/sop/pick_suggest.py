"""한글로 쓴 글에 맞는 등록된 영문 문구(사용자 결정 2026-12-29) — 두 칸은 영어로 내는 자리라, 한글로 쓰면 Pick list의 영문 문구를 뜻이 가까운 차례로 보인다.
맞는 문구가 없으면 사내 모델이 그 글을 영문으로 바꿔 준다. 둘 다 제안이고, 넣고 저장하는 것은 사람이다.

문구 벡터는 만든 뒤 프로세스 메모리에 둔다(단일 워커, 문구 수백 개). 임베딩 서버가 없거나 답하지 않으면 추천만 비고 화면은 그대로 돈다.
사람이 쓴 글은 로그에 남기지 않는다.
"""

import asyncio
import logging
from collections import OrderedDict
from pathlib import Path
from typing import Annotated

import numpy as np
from pydantic import BaseModel, StringConstraints

from app.ai_models import CallPlan
from app.settings import settings
from app.sop.ai.llm import AiStr, build_messages, call_llm, list_tried, parse_reply
from app.sop.ai.runner import AiCallFailed
from app.sop.meaning import INDEX_BATCH, SEARCH_TIMEOUT_SECONDS, EmbedServerDown, EmbedTextsRejected, can_try_embedding, embed_texts
from app.sop.pick_lists import PickField, PickOut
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

    text: EnteredText
    model: AiModelSelector | None = None  # 사람이 고른 모델 — 없으면 Change summary의 모델


class PickTranslateOut(BaseModel):
    text: str | None
    failure: str | None = None  # off · timeout · server_error · connection · client_error · config · no_model · bad_reply


class _TranslateReply(BaseModel):
    text: AiStr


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


async def rank_picks(picks: list[PickOut], entered: str, login_id: str) -> list[PickOut]:
    """영문 문구를 쓴 글과 뜻이 가까운 차례로 SUGGEST_COUNT개 — 임베딩이 꺼졌거나 답하지 않으면 빈 목록."""
    english = [pick for pick in picks if pick.lang == "en"]
    if not english or not can_try_embedding():
        return []
    try:
        vectors = await _load_vectors([pick.text for pick in english], login_id)
        asked = await embed_texts(login_id, PICK_EMBED_FEATURE, [entered[:EMBED_CHARS]], SEARCH_TIMEOUT_SECONDS)
    except (EmbedServerDown, EmbedTextsRejected):
        return []
    except ValueError:  # 같은 이름으로 서버의 모델이 바뀌어 기억한 벡터와 길이가 다르다(vstack)
        clear_pick_vectors()
        return []
    if vectors.shape[1] != asked.shape[1]:
        clear_pick_vectors()
        return []
    order = np.argsort(-(vectors @ asked[0]), kind="stable")
    return [english[int(at)] for at in order[:SUGGEST_COUNT]]


async def translate_entered(text: str, *, login_id: str, plan: CallPlan) -> str:
    """쓴 글을 사내 모델이 영문 문구로 — 실패와 읽지 못한 답은 AiCallFailed로 올라간다."""
    prompt = await asyncio.to_thread(TRANSLATE_PROMPT_FILE.read_text, encoding="utf-8")
    reply = await call_llm(
        login_id=login_id, feature=TRANSLATE_FEATURE, messages=build_messages([prompt], {"task": TASK_PICK_TRANSLATE, "text": text}),
        reasoning="low", plan=plan, attempts=1, timeout_seconds=TRANSLATE_TIMEOUT_SECONDS, total_seconds=TRANSLATE_TIMEOUT_SECONDS,
    )
    parsed = parse_reply(reply.content, _TranslateReply)
    if parsed is None or not parsed.text.strip():
        raise AiCallFailed("bad_reply", list_tried(reply))
    return parsed.text.strip()
