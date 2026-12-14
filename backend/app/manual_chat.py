"""설명서 채팅 — 사용 설명서(frontend/public/manual/user-manual.md)에서 질문에 맞는 절만 골라 사내 모델에 싣고 답을 받는다(사용자 결정 2026-12-14).

절은 `##` · `###` 제목의 `{#id}` 하나에서 다음 그런 제목까지다. 고르기는 임베딩이 켜져 있으면 뜻으로(절 벡터는 설명서가 바뀔 때까지 메모리에),
꺼졌거나 실패하면 글자 3-gram TF-IDF(배정 추천과 같은 section_rank 색인)로 하고, 지금 화면의 절을 하나 더 싣는다. 질문 · 답은 어디에도
남기지 않는다 — AI 호출마다 사용량 한 행(call_ai_recorded)과 API 기록 한 줄(경로만)뿐이다. AI가 꺼져 있으면 고른 절의 링크만 돌려준다.
"""

import asyncio
import logging
import re
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Annotated

import numpy as np
from pydantic import BaseModel, StringConstraints

from app.settings import settings
from app.sop.ai.llm import AiStr, build_messages, call_llm, parse_reply
from app.sop.meaning import INDEX_BATCH, SEARCH_TIMEOUT_SECONDS, EmbedServerDown, EmbedTextsRejected, can_try_embedding, embed_texts
from app.sop.section_rank import SectionEntry, SectionIndex, build_section_index, normalize_score_text, score_sections

logger = logging.getLogger(__name__)

MANUAL_CHAT_FEATURE = "manual_chat"  # 모델 고르기 · 사용량 표의 기능 이름(AI_MODEL_FEATURES)
MANUAL_EMBED_FEATURE = "manual_chat_embed"  # 임베딩 사용량 행의 기능 이름
MANUAL_FILE = "user-manual.md"
PICKED_SECTIONS = 5  # 질문에 맞춰 싣는 절 수(지금 화면의 절은 따로 하나 더) — 늘리면 프롬프트가 길어진다
SECTION_MAX_CHARS = 4000  # 절 하나에서 싣는 글자 수 — 긴 절(Assign 등)은 앞부분만
SECTION_EMBED_CHARS = 800  # 절 벡터에 쓰는 앞부분 글자 수 — 입력 토큰 상한이 짧은 임베딩 모델(512 토큰 등)도 받게. 늘리면 뜻 고르기가 절 뒷부분까지 보지만 거절될 수 있다
MAX_QUESTION_CHARS = 500  # 질문 상한(API 경계)
_HEADING = re.compile(r"^(#{2,3})\s+(.+?)\s*\{#([a-z0-9][a-z0-9-]*)\}\s*$")
_IMAGE_LINE = re.compile(r"^\s*!\[[^\]]*\]\([^)]*\)\s*$")

MANUAL_CHAT_PROMPT_FILE = Path(__file__).resolve().parent / "prompt.manual_chat.md"
TASK_MANUAL_CHAT = "manual_chat"  # data 구간의 task 이름표


@dataclass(frozen=True)
class ManualSection:
    id: str
    title: str
    text: str  # 제목 줄 + 본문(그림 줄은 뺀다)


@dataclass(frozen=True)
class _Manual:
    stamp: tuple[str, float]  # (경로, 고친 시각) — 바뀌면 다시 읽는다
    sections: tuple[ManualSection, ...]
    index: SectionIndex
    vectors: np.ndarray | None = None  # 절 벡터(임베딩, 처음 쓸 때 채운다)
    vector_model: str = ""
    rejected_model: str = ""  # 이 설명서의 절을 받지 않은 임베딩 모델 — 같은 모델이면 질문마다 다시 보내지 않고 글자로 고른다


_cache: dict[str, _Manual] = {}


def resolve_manual_path() -> Path:
    """compose는 APP_MANUAL_DIR=/manual(저장소 frontend/public/manual을 읽기 전용), 비면 저장소의 그 폴더(로컬)."""
    raw = settings.app_manual_dir.strip()
    base = Path(raw) if raw else Path(__file__).resolve().parents[2] / "frontend" / "public" / "manual"
    return base / MANUAL_FILE


def split_manual(markdown: str) -> list[ManualSection]:
    """`{#id}`가 달린 `##` · `###` 제목마다 한 절 — 첫 그런 제목 앞의 글(머리말)은 버린다."""
    sections: list[ManualSection] = []
    current: tuple[str, str, list[str]] | None = None
    for line in markdown.splitlines():
        heading = _HEADING.match(line)
        if heading is not None:
            if current is not None:
                sections.append(ManualSection(current[0], current[1], "\n".join(current[2]).strip()))
            title = heading.group(2).strip()
            current = (heading.group(3), title, [title])
            continue
        if current is not None and not _IMAGE_LINE.match(line):
            current[2].append(line)
    if current is not None:
        sections.append(ManualSection(current[0], current[1], "\n".join(current[2]).strip()))
    return sections


def _load_manual() -> _Manual:
    path = resolve_manual_path()
    stamp = (str(path), path.stat().st_mtime)
    cached = _cache.get("manual")
    if cached is not None and cached.stamp == stamp:
        return cached
    sections = tuple(split_manual(path.read_text(encoding="utf-8")))
    index = build_section_index([SectionEntry(id=at, document_id=0, text=normalize_score_text(section.text)) for at, section in enumerate(sections)])
    manual = _Manual(stamp=stamp, sections=sections, index=index)
    _cache["manual"] = manual
    return manual


def clear_manual_cache() -> None:
    _cache.clear()


def _rank_by_text(manual: _Manual, question: str) -> list[int]:
    scores = score_sections(normalize_score_text(question), manual.index)
    return [int(at) for at in np.argsort(-scores, kind="stable") if scores[at] > 0]


async def _embed_sections(manual: _Manual, login_id: str) -> np.ndarray:
    """절 벡터 — 절마다 제목과 본문 앞 SECTION_EMBED_CHARS자, INDEX_BATCH개씩 보낸다."""
    texts = [section.text[:SECTION_EMBED_CHARS] for section in manual.sections]
    parts = [await embed_texts(login_id, MANUAL_EMBED_FEATURE, texts[at : at + INDEX_BATCH]) for at in range(0, len(texts), INDEX_BATCH)]
    return np.vstack(parts)


async def _rank_by_meaning(manual: _Manual, question: str, login_id: str) -> list[int] | None:
    """뜻으로 고른 차례 — 임베딩이 꺼졌거나 막 실패했거나 지금 실패하면 None(글자로 고른다). 절 벡터는 설명서 · 모델이 같은 동안 한 번만 만든다."""
    model = settings.embed_model
    if not can_try_embedding() or not manual.sections or manual.rejected_model == model:
        return None
    if manual.vectors is None or manual.vector_model != model:
        try:
            vectors = await _embed_sections(manual, login_id)
        except EmbedTextsRejected:
            logger.info("manual chat: the embedding server rejected the manual sections, ranking by text")
            _cache["manual"] = replace(manual, rejected_model=model)
            return None
        except EmbedServerDown:
            return None
        manual = replace(manual, vectors=vectors, vector_model=model)
        _cache["manual"] = manual
    try:
        asked = await embed_texts(login_id, MANUAL_EMBED_FEATURE, [question], SEARCH_TIMEOUT_SECONDS)
    except (EmbedServerDown, EmbedTextsRejected):
        return None
    assert manual.vectors is not None
    if manual.vectors.shape[1] != asked.shape[1]:  # 같은 이름으로 서버의 모델이 바뀌었다 — 다음 질문에서 다시 만든다
        clear_manual_cache()
        return None
    return [int(at) for at in np.argsort(-(manual.vectors @ asked[0]), kind="stable")]


async def pick_sections(question: str, screen: str | None, login_id: str) -> list[ManualSection]:
    """질문에 맞는 절 PICKED_SECTIONS개(뜻 → 없으면 글자 차례) + 지금 화면의 절(없으면 빼고, 이미 들었으면 그대로)."""
    manual = _load_manual()
    order = await _rank_by_meaning(manual, question, login_id)
    if order is None:
        order = _rank_by_text(manual, question)
    picked = [manual.sections[at] for at in order[:PICKED_SECTIONS]]
    screen_section = next((section for section in manual.sections if section.id == screen), None)
    if screen_section is not None and screen_section not in picked:
        picked.append(screen_section)
    return picked


class ManualReply(BaseModel):
    answer: AiStr
    used: list[Annotated[str, StringConstraints(max_length=64)]] = []  # 답이 기댄 절 id — 실은 절 밖의 id는 부른 쪽이 버린다


@dataclass(frozen=True)
class ManualAnswer:
    answer: str
    cited: list[str]  # 실은 절 가운데 답이 기댄 것(모델이 말한 차례)


async def ask_manual(question: str, sections: list[ManualSection], *, login_id: str, model: str) -> ManualAnswer | None:
    """고른 절만 데이터로 실어 한 번 묻는다(세션 없이) — 응답을 읽지 못하면 None, 호출 실패는 AiCallFailed로 올라간다."""
    prompt = await asyncio.to_thread(MANUAL_CHAT_PROMPT_FILE.read_text, encoding="utf-8")
    payload = {
        "task": TASK_MANUAL_CHAT,
        "question": question,
        "sections": [{"id": section.id, "title": section.title, "text": section.text[:SECTION_MAX_CHARS]} for section in sections],
    }
    reply = await call_llm(login_id=login_id, feature=MANUAL_CHAT_FEATURE, messages=build_messages([prompt], payload), reasoning="low", model=model)
    parsed = parse_reply(reply.content, ManualReply)
    if parsed is None or not parsed.answer:
        return None
    sent = {section.id for section in sections}
    cited = list(dict.fromkeys(section_id for section_id in parsed.used if section_id in sent))
    return ManualAnswer(answer=parsed.answer, cited=cited)
