"""뜻으로 찾기(2026-12-11) — 묶음의 줄 글을 사내 임베딩 서버(EMBED_*)로 벡터로 바꿔 두고(line_vectors), 찾는 글과 뜻이 가까운 줄을 낸다.

화면의 Exact · In order · Similar(브라우저가 글자로 찾는다) 뒤에 더해지는 찾기라, 서버가 없거나 답하지 않으면 이 기능만 꺼진다(G16). 상태는
넷이다: off(설정 없음) · down(답하지 않음) · indexing(벡터를 만드는 중 — 만든 만큼은 찾는다) · ready.

벡터는 물을 때 만든다: 배정 화면이 상태를 물으면 벡터가 없는 글을 뒤에서 채운다. 글의 해시로 찾으니 문단 · 줄 조작 길에 아무것도 걸지 않아도
바뀐 글만 다시 센다. 단일 워커라 도는 작업 · 서버 상태 · 행렬은 프로세스 메모리에 둔다. 판정은 meaning_rules 한 곳이고 점수는 내지 않는다.
원문 글 · 찾는 글은 로그에 남기지 않는다.
"""

import asyncio
import hashlib
import logging
import time
from collections import OrderedDict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Annotated, Literal

import httpx2
import numpy as np
from pydantic import BaseModel, StringConstraints
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_usage import call_embeddings_recorded
from app.db import SessionLocal
from app.settings import settings
from app.sop.meaning_rules import (
    LEVEL_STRICTNESS,
    MeaningLevel,
    build_meaning_text,
    find_close_rows,
    normalize_vectors,
    pack_vector,
    read_spread_level,
    unpack_vectors,
)
from app.sop.models import DocLine, Document, LineVector
from app.sop.schemas import NO_NUL

logger = logging.getLogger(__name__)

SEARCH_FEATURE = "meaning_search"  # 사용량 행의 기능 이름 — 찾는 글 하나
INDEX_FEATURE = "meaning_index"  # 줄 글 벡터 만들기
CHECK_FEATURE = "meaning_check"  # 서버가 답하는지 보기
CHECK_TEXT = "connection check"
INDEX_BATCH = 32  # 한 번에 보내는 글 수 — 키우면 빨리 끝나지만 받는 수를 32로 막는 서버가 있어 요청마다 거절된 뒤 나눠 보내게 된다
REJECT_STATUS = frozenset({400, 413, 422})  # 서버는 살아 있고 보낸 글(수 · 길이)을 받지 않은 것 — 나눠 보낸다
SEARCH_TIMEOUT_SECONDS = 8.0  # 사람이 기다리는 호출(찾기 · 확인)의 상한(초) — 넘으면 답하지 않는 서버로 본다
RETRY_SECONDS = 30.0  # 답하지 않은 서버를 다시 부르기까지(초) — 짧으면 죽은 서버를 찾을 때마다 기다린다
FRESH_SECONDS = 60.0  # 마지막으로 답한 뒤 이 안이면 확인 호출 없이 되는 것으로 본다(초)
MATRIX_CACHE_MAX = 4  # 행렬을 기억하는 묶음 수 — 5,000줄 · 1,024차원이면 하나에 20MB
SEARCH_TEXT_MAX = 500  # 찾는 글의 글자 수 상한

MeaningState = Literal["off", "down", "indexing", "ready"]


class MeaningStatusOut(BaseModel):
    state: MeaningState
    indexed: int  # 벡터가 있는 글 수(같은 글은 하나)
    total: int


class MeaningSearchIn(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=SEARCH_TEXT_MAX), NO_NUL]


class MeaningHitOut(BaseModel):
    line_id: int
    level: MeaningLevel  # 걸리는 가장 좁은 수준 — 넓은 수준은 좁은 수준의 줄을 품는다


class MeaningSearchOut(MeaningStatusOut):
    hits: list[MeaningHitOut]


@dataclass
class EmbedHealth:
    """임베딩 서버가 마지막으로 어땠는지(monotonic 초) — 한 번 실패하면 다시 답할 때까지 down이다."""

    ok_at: float | None = None
    failed_at: float | None = None

    @property
    def is_down(self) -> bool:
        return self.failed_at is not None

    @property
    def can_try(self) -> bool:
        return self.failed_at is None or time.monotonic() - self.failed_at >= RETRY_SECONDS

    @property
    def is_fresh(self) -> bool:
        return self.ok_at is not None and time.monotonic() - self.ok_at < FRESH_SECONDS

    def mark(self, *, ok: bool) -> None:
        if ok:
            self.ok_at, self.failed_at = time.monotonic(), None
        else:
            self.failed_at = time.monotonic()


@dataclass(frozen=True)
class _Matrix:
    signature: tuple[int, int]  # (행 수, 가장 큰 id) — 벡터가 더해지거나 지워지면 바뀐다
    hashes: tuple[str, ...]
    rows: np.ndarray


@dataclass
class _Memory:
    health: EmbedHealth = field(default_factory=EmbedHealth)
    tasks: dict[int, asyncio.Task[None]] = field(default_factory=dict)
    matrices: OrderedDict[tuple[int, str], _Matrix] = field(default_factory=OrderedDict)
    rejected: set[tuple[str, str]] = field(default_factory=set)  # (모델, 글 해시) — 서버가 하나로도 받지 않은 글(너무 긴 줄). 다시 뜨면 한 번 더 보내 본다


_memory = _Memory()


class EmbedServerDown(Exception):
    """임베딩 서버가 답하지 않았거나 답을 읽을 수 없다 — 원래 오류는 주소가 실릴 수 있어 싣지 않는다."""


class EmbedTextsRejected(Exception):
    """서버는 답했지만 보낸 글을 받지 않았다(한 번에 너무 많거나 너무 길다) — 서버 상태는 그대로 둔다."""


def can_try_embedding() -> bool:
    """임베딩 서버에 지금 물어도 되나 — 실패한 뒤 RETRY_SECONDS 동안은 묻지 않는다(설명서 채팅처럼 답을 기다리는 호출이 매번 시간 초과를 겪지 않게)."""
    return is_meaning_on() and _memory.health.can_try


def is_meaning_on() -> bool:
    """임베딩 서버가 설정돼 있나 — 답하는지는 따로 본다(EmbedHealth)."""
    return settings.embed_enabled and bool(settings.embed_base_url.strip()) and bool(settings.embed_model.strip())


async def embed_texts(login_id: str, feature: str, texts: list[str], timeout_seconds: float | None = None) -> np.ndarray:
    """글 → 길이 1의 벡터. 성공 · 실패를 서버 상태에 남긴다. DB 오류(사용량 행)는 서버 탓이 아니라 그대로 올린다."""
    try:
        reply = await call_embeddings_recorded(
            login_id=login_id, feature=feature, texts=texts, timeout_seconds=timeout_seconds, is_background=feature == INDEX_FEATURE
        )
        vectors = normalize_vectors(reply.vectors)
    except SQLAlchemyError:
        raise
    except Exception as exc:  # noqa: BLE001 -- HTTP · 시간 초과 · 깨진 응답 모두 "답하지 않는 서버"다. 메시지에는 주소가 실려 클래스 이름만 남긴다
        if isinstance(exc, httpx2.HTTPStatusError) and exc.response.status_code in REJECT_STATUS:
            logger.info("embedding texts rejected: feature=%s n_texts=%d status=%d", feature, len(texts), exc.response.status_code)
            raise EmbedTextsRejected from exc
        _memory.health.mark(ok=False)
        logger.warning("embedding call failed: feature=%s n_texts=%d error=%s", feature, len(texts), type(exc).__name__)
        raise EmbedServerDown from exc
    _memory.health.mark(ok=True)
    return vectors


async def check_embed_server(login_id: str) -> None:
    """고정 글 하나를 보내 본다 — 안 되면 EmbedServerDown. 이 짧은 글도 받지 않으면 설정(모델 이름)이 틀린 것이라 답하지 않는 것과 같다."""
    try:
        await embed_texts(login_id, CHECK_FEATURE, [CHECK_TEXT], SEARCH_TIMEOUT_SECONDS)
    except EmbedTextsRejected as exc:
        _memory.health.mark(ok=False)
        raise EmbedServerDown from exc


# --- 줄 글 ---


@lru_cache(maxsize=50_000)  # 줄 수천인 묶음 몇 벌 — 찾을 때마다 같은 글을 다시 고르지 않는다
def _read_text(text: str, number_len: int) -> tuple[str, str]:
    body = build_meaning_text(text, number_len)
    return ("", "") if body == "" else (hashlib.sha256(body.encode("utf-8")).hexdigest(), body)


@dataclass(frozen=True)
class _BundleTexts:
    texts: dict[str, str]  # 해시 → 글
    lines: dict[str, list[int]]  # 해시 → 그 글의 줄(문서 · 줄 차례)

    @property
    def wanted(self) -> set[str]:
        """벡터가 있어야 할 글 — 서버가 받지 않은 글은 뺀다(세면 영영 다 읽지 못한다)."""
        return {key for key in self.texts if (settings.embed_model, key) not in _memory.rejected}


async def _load_texts(session: AsyncSession, bundle_id: int) -> _BundleTexts:
    rows = (await session.execute(
        select(DocLine.id, DocLine.text, DocLine.number_hidden_len)
        .join(Document, Document.id == DocLine.document_id)
        .where(Document.bundle_id == bundle_id)
        .order_by(DocLine.document_id, DocLine.order_index)
    )).all()

    def read() -> _BundleTexts:
        texts: dict[str, str] = {}
        lines: dict[str, list[int]] = {}
        for line_id, text, number_len in rows:
            key, body = _read_text(text, number_len)
            if key != "":
                texts[key] = body
                lines.setdefault(key, []).append(line_id)
        return _BundleTexts(texts, lines)

    return await asyncio.to_thread(read)


async def _load_stored(session: AsyncSession, bundle_id: int) -> set[str]:
    return set(await session.scalars(
        select(LineVector.text_hash).where(LineVector.bundle_id == bundle_id, LineVector.model == settings.embed_model)
    ))


# --- 벡터 만들기 ---


async def _embed_split(login_id: str, texts: dict[str, str]) -> dict[str, np.ndarray]:
    """글 묶음의 벡터(해시 → 벡터) — 서버가 받지 않으면 반으로 나눠 다시 보내고, 하나로도 안 받는 글은 적어 두고 건너뛴다."""
    try:
        vectors = await embed_texts(login_id, INDEX_FEATURE, list(texts.values()))
        return dict(zip(texts, vectors, strict=True))
    except EmbedTextsRejected:
        pass
    keys = list(texts)
    if len(keys) == 1:
        await check_embed_server(login_id)  # 짧은 글도 안 받으면 글이 아니라 설정 탓이다 — 모든 글을 하나씩 보내지 않고 여기서 멈춘다
        _memory.rejected.add((settings.embed_model, keys[0]))
        return {}
    middle = len(keys) // 2
    first = await _embed_split(login_id, {key: texts[key] for key in keys[:middle]})
    return first | await _embed_split(login_id, {key: texts[key] for key in keys[middle:]})


async def _index_bundle(bundle_id: int, login_id: str) -> None:
    """벡터가 없는 글을 채우고, 묶음에 없는 글 · 다른 모델의 벡터를 지운다. AI 호출 동안 세션을 잡지 않는다."""
    model = settings.embed_model
    async with SessionLocal() as session:
        bundle = await _load_texts(session, bundle_id)
        stored = await _load_stored(session, bundle_id)
    wanted = bundle.wanted
    missing = [key for key in bundle.texts if key in wanted and key not in stored]
    for at in range(0, len(missing), INDEX_BATCH):
        keys = missing[at : at + INDEX_BATCH]
        vectors = await _embed_split(login_id, {key: bundle.texts[key] for key in keys})
        async with SessionLocal() as session:
            session.add_all([
                LineVector(bundle_id=bundle_id, model=model, text_hash=key, vector=pack_vector(vector))
                for key, vector in vectors.items()
            ])
            await session.commit()
    await _remove_unused(bundle_id, model)


async def _remove_unused(bundle_id: int, model: str) -> None:
    """묶음에 이제 없는 글(지운 문서 · 고친 줄)과 다른 모델의 벡터를 지운다 — 원문에서 나온 값이라 글보다 오래 남기지 않는다."""
    async with SessionLocal() as session:
        texts = (await _load_texts(session, bundle_id)).texts
        rows = (await session.execute(
            select(LineVector.id, LineVector.model, LineVector.text_hash).where(LineVector.bundle_id == bundle_id)
        )).all()
        unused = [row.id for row in rows if row.model != model or row.text_hash not in texts]
        for at in range(0, len(unused), 500):  # sqlite의 바인딩 수 상한 아래로
            await session.execute(delete(LineVector).where(LineVector.id.in_(unused[at : at + 500])))
        await session.commit()


async def _run_index(bundle_id: int, login_id: str) -> None:
    try:
        await _index_bundle(bundle_id, login_id)
    except EmbedServerDown:
        pass  # 서버 상태와 로그는 embed_texts가 남겼다 — 다음 물음이 RETRY_SECONDS 뒤에 다시 시작한다
    except IntegrityError:
        logger.info("meaning index stopped: bundle_id=%d is gone", bundle_id)
    except Exception as exc:  # noqa: BLE001 -- 뒤에서 도는 일이라 밖으로 새지 않게 — 다음 물음이 다시 시작한다. 메시지에 원문이 실릴 수 있다
        logger.error("meaning index failed: bundle_id=%d error=%s", bundle_id, type(exc).__name__)


def _start_index(bundle_id: int, login_id: str) -> None:
    """그 묶음의 작업이 없으면 하나 띄운다 — 답하지 않은 서버는 RETRY_SECONDS가 지나야 다시 부른다."""
    running = _memory.tasks.get(bundle_id)
    if (running is not None and not running.done()) or not _memory.health.can_try:
        return
    _memory.tasks[bundle_id] = asyncio.create_task(_run_index(bundle_id, login_id))


async def stop_indexing() -> None:
    """도는 작업을 끊는다(종료 때) — 만든 벡터는 남고 다음 물음이 이어서 만든다."""
    tasks = [task for task in _memory.tasks.values() if not task.done()]
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    _memory.tasks.clear()


# --- 상태 · 찾기 ---


def _read_state(n_indexed: int, n_total: int) -> MeaningState:
    if _memory.health.is_down:
        return "down"
    return "ready" if n_indexed >= n_total else "indexing"


async def load_meaning_status(session: AsyncSession, bundle_id: int, login_id: str) -> MeaningStatusOut:
    """이 묶음에서 뜻으로 찾을 수 있나 — 벡터가 모자라면 뒤에서 만들기 시작하고, 다 있으면 서버가 답하는지 본다."""
    if not is_meaning_on():
        return MeaningStatusOut(state="off", indexed=0, total=0)
    bundle = await _load_texts(session, bundle_id)
    stored = await _load_stored(session, bundle_id)
    await session.close()  # 아래의 확인 호출 동안 연결을 잡지 않는다
    wanted = bundle.wanted
    n_indexed = len(wanted & stored)
    if n_indexed < len(wanted) or len(stored) > n_indexed:
        _start_index(bundle_id, login_id)
    elif not _memory.health.is_fresh and _memory.health.can_try:
        try:
            await check_embed_server(login_id)
        except EmbedServerDown:
            pass  # 상태가 down으로 나간다
    return MeaningStatusOut(state=_read_state(n_indexed, len(wanted)), indexed=n_indexed, total=len(wanted))


async def _load_matrix(session: AsyncSession, bundle_id: int) -> _Matrix | None:
    """묶음의 벡터 행렬 — 벡터가 그대로면 기억한 것을 쓴다. 하나도 없으면 None."""
    model = settings.embed_model
    where = (LineVector.bundle_id == bundle_id, LineVector.model == model)
    count, last = (await session.execute(select(func.count(), func.max(LineVector.id)).where(*where))).one()
    key = (bundle_id, model)
    if count == 0:
        _memory.matrices.pop(key, None)
        return None
    known = _memory.matrices.get(key)
    if known is None or known.signature != (count, last):
        rows = (await session.execute(select(LineVector.text_hash, LineVector.vector).where(*where).order_by(LineVector.id))).all()
        blobs = [row.vector for row in rows]
        known = _Matrix((count, last), tuple(row.text_hash for row in rows), await asyncio.to_thread(unpack_vectors, blobs))
        _memory.matrices[key] = known
    _memory.matrices.move_to_end(key)
    while len(_memory.matrices) > MATRIX_CACHE_MAX:
        _memory.matrices.popitem(last=False)
    return known


def _rank_paragraphs(matrix: _Matrix, queries: Sequence[str], targets: Iterable[tuple[int, str]]) -> list[int] | None:
    """묻는 글마다 문단의 가장 가까운 줄을 찾아 평균낸 차례 — queries · targets는 글 해시. 어느 쪽이든 벡터가 하나도 없으면 None."""
    row_of = {key: at for at, key in enumerate(matrix.hashes)}
    asked = [row_of[key] for key in queries if key in row_of]
    pairs = sorted((paragraph_id, row_of[key]) for paragraph_id, key in targets if key in row_of)
    if not asked or not pairs:
        return None
    ids, starts = np.unique(np.asarray([paragraph_id for paragraph_id, _ in pairs]), return_index=True)
    closeness = matrix.rows[asked] @ matrix.rows[[at for _, at in pairs]].T
    scores = np.maximum.reduceat(closeness, starts, axis=1).mean(axis=0)
    return [int(ids[at]) for at in np.argsort(-scores, kind="stable")]


async def rank_by_stored_vectors(
    session: AsyncSession, bundle_id: int, queries: Sequence[tuple[str, int]], targets: Sequence[tuple[int, str, int]],
) -> list[int] | None:
    """묻는 줄들(글, 번호 길이)과 뜻이 가까운 문단 id(targets — 문단 id, 글, 번호 길이) — 벡터가 있는 문단 전부를 가까운 차례로. 저장된
    벡터만 쓰고 서버를 부르지 않는다. 설정이 없거나 벡터가 모자라면 None이다(부르는 쪽은 글자만 쓴다)."""
    if not is_meaning_on():
        return None
    try:
        matrix = await _load_matrix(session, bundle_id)
    except ValueError:  # 모델이 바뀌어 길이가 섞였다 — 지우고 다시 만드는 것은 뜻으로 찾기가 한다
        return None
    if matrix is None:
        return None

    def rank() -> list[int] | None:
        asked = [_read_text(text, number_len)[0] for text, number_len in queries]
        return _rank_paragraphs(matrix, asked, ((paragraph_id, _read_text(text, number_len)[0]) for paragraph_id, text, number_len in targets))

    return await asyncio.to_thread(rank)


@dataclass(frozen=True)
class ParagraphCloseness:
    """To-be 문단마다 As-is 줄 묶음과의 뜻 가까움 — Batch 비슷함 갈래의 뜻 거름(사용자 결정 2026-12-15). 저장된 벡터만 쓰고 서버를 부르지
    않는다. 가까움은 문단 추천(_rank_paragraphs)과 같은 셈(묻는 줄마다 문단의 가장 가까운 줄, 그 평균)이고, 가르기는 모든 To-be 문단의 가까움
    가운데 얼마나 튀는지(read_spread_level)다."""

    rows: np.ndarray  # 묶음 벡터 행렬
    row_of: dict[str, int]  # 글 해시 → 행
    tobe_rows: np.ndarray  # To-be 줄 벡터(문단 id 차례)
    starts: np.ndarray  # 문단마다 tobe_rows의 첫 자리
    at_of: dict[int, int]  # To-be 문단 id → 문단 자리

    def is_close(self, queries: Sequence[tuple[str, int]], target_id: int, level: MeaningLevel) -> bool:
        """묻는 줄들(글, 번호 길이)이 그 To-be 문단과 level 이상으로 가까운가 — 벡터가 없어 잴 수 없으면 거르지 않는다(참)."""
        asked = [self.row_of[key] for key in (_read_text(text, number_len)[0] for text, number_len in queries) if key in self.row_of]
        at = self.at_of.get(target_id)
        if not asked or at is None:
            return True
        closeness = self.rows[asked] @ self.tobe_rows.T
        scores = np.maximum.reduceat(closeness, self.starts, axis=1).mean(axis=0)
        found = read_spread_level(scores, at)
        return found is not None and LEVEL_STRICTNESS[found] >= LEVEL_STRICTNESS[level]


async def load_paragraph_closeness(
    session: AsyncSession, bundle_id: int, targets: Sequence[tuple[int, str, int]],
) -> ParagraphCloseness | None:
    """To-be 문단들(문단 id, 글, 번호 길이)의 뜻 가까움 재료 — 설정이 없거나 벡터가 없으면 None(부르는 쪽은 뜻으로 거르지 않는다)."""
    if not is_meaning_on():
        return None
    try:
        matrix = await _load_matrix(session, bundle_id)
    except ValueError:  # 모델이 바뀌어 길이가 섞였다 — 지우고 다시 만드는 것은 뜻으로 찾기가 한다
        return None
    if matrix is None:
        return None

    def build() -> ParagraphCloseness | None:
        row_of = {key: at for at, key in enumerate(matrix.hashes)}
        pairs = sorted(
            (paragraph_id, row_of[key]) for paragraph_id, text, number_len in targets
            if (key := _read_text(text, number_len)[0]) in row_of
        )
        if not pairs:
            return None
        ids, starts = np.unique(np.asarray([paragraph_id for paragraph_id, _ in pairs]), return_index=True)
        return ParagraphCloseness(
            rows=matrix.rows, row_of=row_of, tobe_rows=matrix.rows[[at for _, at in pairs]], starts=starts,
            at_of={int(paragraph_id): at for at, paragraph_id in enumerate(ids)},
        )

    return await asyncio.to_thread(build)


async def _clear_vectors(bundle_id: int) -> None:
    async with SessionLocal() as session:
        await session.execute(delete(LineVector).where(LineVector.bundle_id == bundle_id))
        await session.commit()


async def search_by_meaning(session: AsyncSession, bundle_id: int, text: str, login_id: str) -> MeaningSearchOut:
    """찾는 글과 뜻이 가까운 줄(숨은 줄도 — 화면이 보이는 줄만 쓴다), 가까운 글부터. 서버가 답하지 않으면 state가 down이고 hits가 빈다."""
    if not is_meaning_on():
        return MeaningSearchOut(state="off", indexed=0, total=0, hits=[])
    bundle = await _load_texts(session, bundle_id)
    try:
        matrix = await _load_matrix(session, bundle_id)
    except ValueError:  # 길이가 섞였다 — 같은 이름으로 서버의 모델이 바뀐 것이라 처음부터 다시 만든다
        matrix = None
        await session.close()
        await _clear_vectors(bundle_id)
    await session.close()  # 아래의 임베딩 호출 동안 연결을 잡지 않는다
    wanted = bundle.wanted
    n_indexed = 0 if matrix is None else len(wanted & set(matrix.hashes))
    if n_indexed < len(wanted):
        _start_index(bundle_id, login_id)
    hits: list[MeaningHitOut] = []
    if matrix is not None and _memory.health.can_try:
        try:
            query = (await embed_texts(login_id, SEARCH_FEATURE, [text], SEARCH_TIMEOUT_SECONDS))[0]
        except (EmbedServerDown, EmbedTextsRejected):
            query = None  # 답하지 않으면 상태가 down으로 나가고, 찾는 글만 받지 않았으면 걸린 줄이 없다
        if query is not None and len(query) != matrix.rows.shape[1]:
            await _clear_vectors(bundle_id)
            n_indexed = 0
            _start_index(bundle_id, login_id)
        elif query is not None:
            hits = [
                MeaningHitOut(line_id=line_id, level=level)
                for row, level in await asyncio.to_thread(find_close_rows, matrix.rows, query)
                for line_id in bundle.lines.get(matrix.hashes[row], ())
            ]
    return MeaningSearchOut(state=_read_state(n_indexed, len(wanted)), indexed=n_indexed, total=len(wanted), hits=hits)
