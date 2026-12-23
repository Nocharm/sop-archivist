"""문단 추천 서비스 — 묶음의 To-be 후보 문단 색인을 프로세스 메모리에 두고(load_section_index), 화면이 보이는 As-is 문단 100개씩
후보 셋을 낸다(N8-R3 · R6). 후보 = 보이는 To-be 문단 전부(줄이 모두 숨은 문단은 빠진다). 매핑에는 쓰지 않는다 — 사람이 후보를 누르면 매핑
저장 길로 간다(N8-R8).

AI 보조 순위(N12)가 켜져 있으면(ai.runner.is_section_rank_on) 문단마다 입력 해시가 맞는 AI 제안(ai_suggestions)을 글자 겹침 후보와
합치고(ai.rank_rules.merge_ai_candidates), 맞는 제안이 없는 미배정 문단은 AI 작업으로 쌓는다(N12-R6) — 이 요청이 쓰는 것은 작업
행뿐이다. 작업이 읽는 입력(load_rank_inputs)과 추천이 견주는 해시가 같은 함수에서 나온다.

후보마다 근거 줄(reason_line_ids, 사용자 결정 2026-12-15 줄 추천 Q1 · Q5)을 싣는다 — 그 To-be 문단 본문 가운데 As-is 본문과 가장 많이 겹친 줄
(묶음)이고, 고르기는 section_rank.pick_reason_lines 하나다. 화면은 카드 둘째 줄 · Tree · Preview에 그 줄을 그린다. 긴 문단이면(can_send_lines,
Q3 B — 판정은 section_rank.can_send_reason_lines 하나) 카드 밑 줄 칸이 그 근거 줄로 보낸다(Q4 A — 저장은 줄 대상 매핑 그대로). 표 · 그림 문단은 내지 않는다.

사람이 문단 안에서 줄을 골랐으면(line_pick, 사용자 결정 2026-12-14) 그 줄 글로만 낸 항목 하나를 더한다 — 글자 겹침 후보도, AI 순위도 그
줄로 묻고 제안은 (문단, 줄 열쇠) 한 행이다(make_line_key). 고른 줄이 그 문단의 내용 줄 전부면 문단 전체와 같은 열쇠 · 같은 제안이다.

Batch가 찾은 곳(exact_match.find_batch_hints — 같은 판정, 사용자 요청 2026-12-16)은 글자 겹침 후보 맨 앞에 서고 AI에도 알린다. 글이 똑같은 곳이
하나뿐이면(is_sure) AI 순위와 상관없이 1번이다.

순위의 계산은 section_rank(순수)가 하고 여기는 읽기와 거름만 한다. 색인 짓기와 순위는 세션 없이 스레드에서 돈다(CPU 일 —
이벤트 루프를 오래 막지 않게). 단일 워커라 공유 캐시가 필요 없다(루트 CLAUDE.md). 점수는 응답과 로그에 싣지 않는다(G8).
"""

import asyncio
import hashlib
import weakref
from collections import OrderedDict
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field, replace
from datetime import timedelta
from typing import TYPE_CHECKING, Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import has_usable_model, pick_usable_model
from app.clock import now
from app.sop.ai.constants import AI_FAILED_RETRY_SECONDS
from app.sop.ai.jobs import (
    PARAGRAPHS_PER_JOB,
    cancel_queued_line_jobs,
    demote_other_focus_jobs,
    enqueue_paragraph_jobs,
    load_paragraph_job_state,
    promote_jobs,
)
from app.sop.ai.rank_rules import compute_basis_hash, compute_input_hash, hash_section_text, merge_ai_candidates, pick_ai_reason_lines
from app.sop.ai.runner import is_section_rank_lines_on, is_section_rank_on
from app.sop.axis import filter_candidates_with_flag
from app.sop.constants import AI_KIND_SECTION_RANK, ASIS_SIDE, SOURCE_LINE, TOBE_SIDE
from app.sop.examples import Example, find_examples, load_example_index_checked, wait_for_rebuild
from app.sop.mapping_rules import MappingRow, SourceKey, SourceRef, index_rows, resolve_targets
from app.sop.mappings import EVENT_DOCUMENT_REREAD
from app.sop.models import AiSuggestion, Bundle, BundleEvent, DocLine, DocParagraph, Document, Extraction, Mapping, StructureEdit
from app.sop.paragraph_store import load_line_paragraphs
from app.sop.paragraphs import is_content_line, is_object_kind, read_shown_lang
from app.sop.schemas import AiModelSelector
from app.sop.section_rank import (
    AI_CANDIDATE_LIMIT,
    AI_CANDIDATE_MAX,
    ASIS_TEXT_MAX_CHARS,
    RECOMMEND_LIMIT,
    TOBE_TEXT_MAX_CHARS,
    PrevParagraph,
    SectionEntry,
    SectionIndex,
    SectionTree,
    BASIS_TEXT,
    build_line_score_texts,
    build_paragraph_score_text,
    build_section_index,
    build_section_tree,
    can_send_ai_lines,
    can_send_reason_lines,
    find_prev_target,
    has_long_body,
    order_small_first,
    pick_reason_lines,
    rank_sections,
)
from app.sop.tobe_marks import is_asis_row

if TYPE_CHECKING:
    from app.sop.exact_match import BatchHint

READY_STATUS = "ready"
MAX_PARAGRAPHS = 100  # 한 요청의 As-is 문단 수 — 화면은 보이는 문단만 이만큼씩 묻는다(N8-R6)
MAX_TOBE_FILTER = 200  # 사람이 고른 To-be 문서 수의 상한(최악 묶음은 40)
MAX_PICKED_LINES = 2000  # 한 줄 고름의 줄 수 상한 — 문단 하나의 줄 수(최악 문서 문단은 수백 줄)보다 넉넉히
# 색인을 남기는 수(묶음 · 쪽마다 하나) — 가장 오래 쓰지 않은 것부터 버린다. As-is 쪽은 New 탭의 맞는 As-is가 써서, 두 쪽을 다 쓰는 묶음이
# 둘이면 서로 밀어내고 그때마다 다시 짓는다(최악 약 0.4초). 최악 묶음 색인 하나가 상주 약 81MB(짓는 동안 최고 약 282MB)라
# 셋이면 약 250MB다 — backend 한도 2G 안에서 파싱 자식(최악 약 660MiB) 둘 곁에 남는 몫. 늘리면 메모리 한도를 먼저 본다
INDEX_CACHE_SIZE = 3

Id = Annotated[int, Field(ge=1, le=2_147_483_647)]
Basis = Literal["text", "prev", "ai"]
AiState = Literal["off", "pending", "ready", "failed"]


# --- 요청 · 응답 ---


class LinePickIn(BaseModel):
    """문단 안에서 고른 줄 — 그 문단의 줄이 아닌 id는 버린다(남는 것이 없으면 항목이 없다)."""

    model_config = ConfigDict(extra="forbid")

    paragraph_id: Id
    line_ids: Annotated[list[Id], Field(min_length=1, max_length=MAX_PICKED_LINES)]


class RecommendIn(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게

    paragraph_ids: Annotated[list[Id], Field(max_length=MAX_PARAGRAPHS)]
    tobe_doc_ids: Annotated[list[Id], Field(max_length=MAX_TOBE_FILTER)] = []
    # 사람이 고른 문단 — AI 작업을 쌓을 때 이 문단이 든 덩이를 앞 순위로 둔다(N12-R6). 후보 셋에는 영향이 없다
    focus_paragraph_id: Id | None = None
    # 사람이 고른 AI 순위 모델 — 이번에 쌓는 작업에만 싣는다(맞는 제안이 이미 있는 문단은 다시 묻지 않는다 — 입력 해시에 모델은 없다)
    model: AiModelSelector | None = None
    # 이미 보낸 문단에서 사람이 Get suggestions를 눌렀다(사용자 요청 2026-12-16) — 보낸 문단은 저절로 묻지 않지만 이 문단은 AI에 묻는다(고른 줄도)
    asked_paragraph_id: Id | None = None
    # 사람이 문단 안에서 고른 줄(사용자 결정 2026-12-14) — 그 줄 글로만 후보 · AI 순위를 낸 항목 하나를 더한다(line_ids가 찬 항목). AI 작업은 사람 순위
    line_pick: LinePickIn | None = None


class CandidateOut(BaseModel):
    """후보 하나(To-be 문단) — 근거 꼬리표만 싣고 점수 · 순위 숫자는 싣지 않는다(N8-AC4). 차례가 순위다."""

    paragraph_id: int
    basis: list[Basis]
    # 근거 줄(사용자 결정 2026-12-15 줄 추천 Q1 · Q5) — 그 To-be 문단 본문에서 As-is 본문과 가장 많이 겹친 줄과 붙은 비슷한 줄(문서 차례). 제목만
    # 맞았거나 본문이 겹치지 않으면 빈 목록(화면은 첫 줄을 그대로 보인다). 점수는 싣지 않는다
    reason_line_ids: list[int] = []
    # 근거 줄로 보낼 수 있나(사용자 결정 2026-12-15 줄 추천 Q3 B) — 글 문단의 긴 본문(section_rank.can_send_reason_lines)일 때만 참. 화면은 카드 밑에 줄 칸을 낸다
    can_send_lines: bool = False
    # 근거 줄을 AI가 골랐나(줄까지 고르기, 재점검 2026-12-15) — 거짓이면 서버의 글자 겹침 줄이다. 화면은 줄 꼬리표의 설명에 쓴다
    reason_by_ai: bool = False


class RecommendItemOut(BaseModel):
    paragraph_id: int  # As-is 문단
    # 고른 줄로 낸 항목이면 그 줄(요청 line_pick 가운데 그 문단의 줄, 문서 차례) — 문단 전체로 낸 항목은 빈 목록
    line_ids: list[int] = []
    candidates: list[CandidateOut]
    deleted_hint: bool = False  # AI가 이 문단은 삭제될 듯하다고 했다(N12-R7) — 화면은 Deleted? 칩만 보이고 사람이 눌러야 삭제된다
    # 이 문단의 AI 순위 작업이 대기 · 실행 중(이번 요청이 쌓은 것 포함) — 화면은 답이 올 때까지 글 추천 대신 기다림을 보인다(사용자 요청 2026-12-05 P4).
    # ai.state는 요청한 덩이 전체의 것이라 문단 하나가 기다리는지는 이 칸이 말한다
    ai_pending: bool = False
    # 합친 AI 순위가 받아 둔 옛 답이다(사용자 결정 2026-12-19) — 앞 문단을 보내 입력이 달라졌지만 답이 선 바탕은 그대로라 새 답을 기다리게 하지
    # 않고 보인다(새 답은 뒤에서 다시 묻는다, ai_pending은 거짓). 화면은 이 문단을 보는 동안 새 답으로 바꿔 그리지 않는다
    ai_stale: bool = False
    ai_model: str = ""  # 합친 AI 순위 · Deleted?를 낸 모델 선택자 — AI가 보탠 것이 없거나 0027 앞 제안이면 빈 값
    ai_switched_from: str = ""  # 먼저 불렀지만 답하지 못해 ai_model이 대신 답했다 — 넘기지 않았으면 빈 값


class AiStateOut(BaseModel):
    """AI 보조 순위의 상태(N12-R6) — off(꺼짐) · pending(요청한 문단의 작업이 대기 · 실행 중) · ready(맞는 제안이 있거나 물을 것이 없음)
    · failed(마지막 작업이 실패). pending이면 화면은 상단 바 AI 작업 알림을 받아 다시 묻는다."""

    state: AiState


class RecommendationsOut(BaseModel):
    items: list[RecommendItemOut]
    axis_relaxed: bool  # 공장 · 기기 거름에 남는 후보가 없어 거름을 풀었다(N07)
    ai: AiStateOut


# --- 축 거름 (N07) ---


@dataclass(frozen=True)
class AxisDoc:
    """축 거름이 읽는 문서 칸(axis.AxisHolder) — 공장 · 기기 값 id 목록."""

    id: int
    axis_plants: list[int]
    axis_instruments: list[int]


def filter_docs_by_axis(asis_doc: AxisDoc, tobe_docs: Sequence[AxisDoc]) -> tuple[set[int], bool]:
    """As-is 문서 하나에 맞는 To-be 문서와 거름을 풀었는지 — 판정은 axis.filter_candidates_with_flag 하나(G15, N7-R6).

    남는 문서가 없으면 모두를 내고 relaxed가 참이다(응답의 axis_relaxed). 순위(recommend_sections)가 이 자리를 지난다.
    """
    found = filter_candidates_with_flag(asis_doc, tobe_docs)
    return set(found.doc_ids), found.relaxed


def pick_allowed_docs(asis_doc: AxisDoc, tobe_docs: Sequence[AxisDoc], chosen: Collection[int]) -> tuple[set[int], bool]:
    """후보 문서 = 축 거름 ∩ 사람이 고른 문서 — 사람이 고르지 않았으면 축 거름 그대로. 교집합이 비면 사람이 고른 것이 이긴다(N8-AC3).

    사람이 고른 문서에 섹션이 없으면 후보도 없다 — 거름을 버리고 다른 문서를 추천하지 않는다(나무도 그 문서만 보인다).
    """
    axis_docs, relaxed = filter_docs_by_axis(asis_doc, tobe_docs)
    if not chosen:
        return axis_docs, relaxed
    both = axis_docs & set(chosen)
    return (both or set(chosen)), relaxed


async def _load_axis_docs(session: AsyncSession, bundle_id: int) -> tuple[dict[int, AxisDoc], list[AxisDoc]]:
    """묶음의 읽은 문서들의 공장 · 기기 값 — (As-is 문서 id → 값, To-be 문서들(올린 차례))."""
    asis: dict[int, AxisDoc] = {}
    tobe: list[AxisDoc] = []
    for row in await session.execute(
        select(Document.id, Document.side, Document.axis_plants, Document.axis_instruments)
        .where(Document.bundle_id == bundle_id, Document.status == READY_STATUS)
        .order_by(Document.id)
    ):
        doc = AxisDoc(row.id, list(row.axis_plants or ()), list(row.axis_instruments or ()))
        if row.side == ASIS_SIDE:
            asis[row.id] = doc
        elif row.side == TOBE_SIDE:
            tobe.append(doc)
    return asis, tobe


# --- 색인 캐시 (N8-R3) ---


@dataclass(frozen=True)
class _CachedIndex:
    side_hash: str
    index: SectionIndex
    text_hashes: dict[int, str]  # 문단 id → 점수 글의 해시(AI 입력 해시, N12-R3)


_INDEX_CACHE: OrderedDict[tuple[int, str], _CachedIndex] = OrderedDict()
_BUILD_LOCKS: dict[tuple[int, str], asyncio.Lock] = {}


def clear_index_cache() -> None:
    """캐시를 비운다 — 시험이 묶음을 지우고 다시 만들 때(묶음 id가 다시 쓰일 수 있다)."""
    _INDEX_CACHE.clear()
    from app.sop.exact_match import clear_hint_cache

    clear_hint_cache()


async def _read_side_hash(session: AsyncSession, bundle_id: int, side: str) -> tuple[str, list[int]]:
    """묶음 한 쪽의 읽은 문서 id(올린 차례)와 그 문서들 · 추출 id 목록, 그 문서들의 구조 조작(structure_edits) id 목록 전부, 줄 id 최댓값의
    해시 — 문서가 더해지거나 지워지거나, 문단을 조작하거나 되돌리거나, 다시 읽으면 바뀐다. 조작은 마지막 id가 아니라 목록 전부를 본다 — 되돌리기는
    문서마다라 묶음의 마지막이 아닌 조작(다른 문서의 조작이 뒤에 있다)도 지워지고, 그때 마지막 id는 그대로다(조작 id는 다시 쓰지 않는다 —
    sqlite_autoincrement). 줄 id 최댓값은 줄을 넣는 쓰기(업로드)가 해시를 바꾸게 한다. 다시 읽기는 똑같이 나온 줄의 id를 지켜
    줄 id가 그대로일 수 있으므로 마지막 다시 읽기 기록의 id를 함께 본다(어느 쪽을 다시 읽었든 — 한 번 더 짓는 것뿐이다)."""
    is_bundle_side = (Document.bundle_id == bundle_id) & (Document.side == side) & (Document.status == READY_STATUS)
    pairs = (await session.execute(
        select(Document.id, Extraction.id)
        .join(Extraction, Extraction.document_id == Document.id, isouter=True)
        .where(is_bundle_side)
        .order_by(Document.id, Extraction.id)
    )).all()
    edit_ids = list(await session.scalars(
        select(StructureEdit.id).join(Document, Document.id == StructureEdit.document_id).where(is_bundle_side).order_by(StructureEdit.id)
    ))
    max_line_id = await session.scalar(
        select(func.max(DocLine.id)).join(Document, Document.id == DocLine.document_id).where(is_bundle_side)
    )
    last_reread = await session.scalar(
        select(func.max(BundleEvent.id)).where(BundleEvent.bundle_id == bundle_id, BundleEvent.kind == EVENT_DOCUMENT_REREAD)
    )
    digest = hashlib.sha256(
        repr([*(tuple(pair) for pair in pairs), ("edits", edit_ids), ("lines", max_line_id), ("reread", last_reread)]).encode()
    ).hexdigest()
    return digest, list(dict.fromkeys(pair[0] for pair in pairs))


@dataclass(frozen=True)
class _ParagraphRow:
    id: int
    document_id: int
    label_kind: str
    level: int


@dataclass(frozen=True)
class _LineRow:
    kind: str
    text: str
    hidden: bool
    number_hidden_len: int


def _build_index(
    paragraphs: Sequence[_ParagraphRow], lines_of: dict[int, list[_LineRow]], max_chars: int, *, with_tree: bool
) -> tuple[SectionIndex, dict[int, str]]:
    """후보 문단 글 → 색인과 글 해시(스레드에서). 후보는 보이는 줄이 있는 문단(lines_of에는 보이는 줄만 든다), 넣는 차례는 문서 차례(올린
    차례) → 문단 차례다."""
    entries = [
        SectionEntry(
            id=paragraph.id, document_id=paragraph.document_id,
            text=build_paragraph_score_text(
                lines_of[paragraph.id], object_paragraph=is_object_kind(paragraph.label_kind), max_chars=max_chars,
            ),
        )
        for paragraph in paragraphs
        if paragraph.id in lines_of
    ]
    if not with_tree:  # As-is 색인(asis_rank)은 작은 단위 먼저를 쓰지 않는다 — 결정은 To-be 추천의 것이다
        return build_section_index(entries), {entry.id: hash_section_text(entry.text) for entry in entries}
    tree = build_section_tree([(paragraph.id, paragraph.document_id, paragraph.level) for paragraph in paragraphs], {entry.id for entry in entries})
    return build_section_index(entries, tree), {entry.id: hash_section_text(entry.text) for entry in entries}


async def load_section_index(session: AsyncSession, bundle_id: int) -> SectionIndex:
    """묶음의 후보 색인 — 열쇠 (묶음, To-be 해시)로 캐시한다. To-be 문서가 더해지거나 지워지거나 문단이 바뀌면 다음 요청이 다시 짓는다."""
    return await load_side_index(session, bundle_id, TOBE_SIDE)


async def load_side_index(session: AsyncSession, bundle_id: int, side: str) -> SectionIndex:
    """한 쪽 문단의 색인 — As-is 쪽은 남은 To-be에 맞는 As-is를 찾을 때(asis_rank) 쓴다."""
    return (await _load_cached_index(session, bundle_id, side)).index


async def _load_cached_index(session: AsyncSession, bundle_id: int, side: str) -> _CachedIndex:
    key = (bundle_id, side)
    lock = _BUILD_LOCKS.setdefault(key, asyncio.Lock())
    async with lock:  # 화면이 요청 둘을 잇달아 보내도 첫 짓기를 두 번 하지 않는다
        side_hash, document_ids = await _read_side_hash(session, bundle_id, side)
        cached = _INDEX_CACHE.get(key)
        if cached is not None and cached.side_hash == side_hash:
            _INDEX_CACHE.move_to_end(key)
            return cached
        paragraphs: list[_ParagraphRow] = []
        lines_of: dict[int, list[_LineRow]] = {}
        if document_ids:
            paragraphs = [
                _ParagraphRow(*row)
                for row in await session.execute(
                    select(DocParagraph.id, DocParagraph.document_id, DocParagraph.label_kind, DocParagraph.level)
                    .where(DocParagraph.document_id.in_(document_ids))
                    .order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
                )
            ]
            for row in await session.execute(
                select(DocLine.paragraph_id, DocLine.kind, DocLine.text, DocLine.hidden, DocLine.number_hidden_len)
                .where(DocLine.document_id.in_(document_ids), DocLine.hidden.is_(False))
                .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
            ):
                lines_of.setdefault(row.paragraph_id, []).append(_LineRow(row.kind, row.text, row.hidden, row.number_hidden_len))
        index, text_hashes = await asyncio.to_thread(
            _build_index, paragraphs, lines_of, ASIS_TEXT_MAX_CHARS if side == ASIS_SIDE else TOBE_TEXT_MAX_CHARS, with_tree=side == TOBE_SIDE,
        )
        built = _INDEX_CACHE[key] = _CachedIndex(side_hash, index, text_hashes)
        _INDEX_CACHE.move_to_end(key)
        while len(_INDEX_CACHE) > INDEX_CACHE_SIZE:
            _INDEX_CACHE.popitem(last=False)
        return built


# --- 추천 (N8-R6) ---


@dataclass(frozen=True)
class _MappingRow:
    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_paragraph_id: int | None
    target_line_id: int | None
    position: int


async def _load_mapping_rows(session: AsyncSession, bundle_id: int) -> tuple[dict[SourceKey, list[MappingRow]], dict[int, int]]:
    """(출처마다 행, 줄 대상의 To-be 줄 → 지금 문단) — 앞 문단의 대상이 줄이면 그 문단을 앞 대상으로 본다(find_prev_target)."""
    rows = [_MappingRow(*row) for row in await session.execute(
        select(
            Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_paragraph_id,
            Mapping.target_line_id, Mapping.position,
        ).where(Mapping.bundle_id == bundle_id, is_asis_row())
    )]
    line_paragraph = await load_line_paragraphs(session, [row.target_line_id for row in rows if row.target_line_id is not None])
    return index_rows(rows), line_paragraph


async def _load_paragraphs(
    session: AsyncSession, bundle_id: int, paragraph_ids: Collection[int]
) -> tuple[list[Any], dict[int, list[PrevParagraph]], set[int]]:
    """고른 As-is 문단(읽은 As-is 문서 것만, 문서 차례 → 문단 차례)과, 그 문단들의 문서마다 문단 차례 목록(앞 문단 찾기), 그 문서들에서 바로
    아래에 보이는 하위 문단이 있는 문단(제목 — 근거 줄의 질문 글 _build_reason_query가 본다)."""
    base = (
        select(DocParagraph.id, DocParagraph.document_id, DocParagraph.label_kind, DocParagraph.level)
        .join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
    )
    picked = (await session.execute(
        base.where(DocParagraph.id.in_(list(paragraph_ids))).order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
    )).all()
    document_ids = list(dict.fromkeys(row.document_id for row in picked))
    by_document: dict[int, list[PrevParagraph]] = {}
    parents: set[int] = set()
    if document_ids:
        counts: dict[int, int] = {}
        for row in await session.execute(
            select(DocLine.paragraph_id, DocLine.kind, DocLine.text, DocLine.hidden, DocParagraph.label_kind)
            .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
            .where(DocLine.document_id.in_(document_ids), DocLine.hidden.is_(False))
        ):
            if is_content_line(row, object_paragraph=is_object_kind(row.label_kind)):
                counts[row.paragraph_id] = counts.get(row.paragraph_id, 0) + 1
        before = None  # 바로 앞의 보이는 문단 — 숨은 문단은 하위로 치지 않는다
        for row in await session.execute(
            base.where(DocParagraph.document_id.in_(document_ids)).order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
        ):
            by_document.setdefault(row.document_id, []).append(PrevParagraph(row.id, row.document_id, counts.get(row.id, 0)))
            if not counts.get(row.id):
                continue
            if before is not None and before.document_id == row.document_id and row.level > before.level:
                parents.add(before.id)
            before = row
    return picked, by_document, parents


async def _load_paragraph_lines(session: AsyncSession, paragraph_ids: Collection[int]) -> dict[int, list[Any]]:
    """그 문단들의 줄 전부(숨은 줄 포함, 문서 차례) — 점수 글 · 프롬프트 글은 보이는 내용 줄만 쓰고, 미배정 판정은 줄 자신의 행을 본다."""
    lines_of: dict[int, list[Any]] = {}
    if not paragraph_ids:
        return lines_of
    for line in await session.execute(
        select(
            DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.lang, DocLine.text, DocLine.hidden, DocLine.number_hidden_len,
            DocParagraph.label_kind,  # 내용 줄 판정의 문단 맥락(오브젝트 문단은 캡션 · 자리 줄도 내용)
        )
        .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
        .where(DocLine.paragraph_id.in_(list(paragraph_ids)))
        .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    ):
        lines_of.setdefault(line.paragraph_id, []).append(line)
    return lines_of


@dataclass(frozen=True)
class RankSubject:
    """추천 · AI 순위의 대상 하나 — As-is 문단 전체(line_ids 없음) 또는 그 안에서 고른 줄들."""

    paragraph_id: int
    line_ids: tuple[int, ...] | None = None


WHOLE_PARAGRAPH = ""  # 문단 전체의 줄 열쇠(ai_suggestions.line_key · 작업 payload의 line_key)


def make_line_key(line_ids: Collection[int]) -> str:
    """고른 줄 묶음의 열쇠 — 줄 id를 작은 차례로 이은 글의 sha256(고른 차례와 상관없이 같은 줄이면 같은 열쇠, 길이는 늘 64)."""
    return hashlib.sha256(",".join(str(line_id) for line_id in sorted(line_ids)).encode()).hexdigest()


@dataclass(frozen=True)
class _ParagraphJob:
    paragraph_id: int
    text: str
    allowed: set[int]
    prev_target: int | None
    # 고른 줄(문서 차례) — 문단 전체면 None. 고른 줄이 문단의 내용 줄을 모두 덮으면 문단 전체로 읽되(line_key 빈 값) 응답에는 고른 줄을 돌려준다
    picked_line_ids: tuple[int, ...] | None = None
    line_key: str = WHOLE_PARAGRAPH
    has_children: bool = False  # 보이는 하위 문단이 있다 — 한 줄뿐이면 제목이다(근거 줄을 찾지 않는다)


def _read_job_lines(job: _ParagraphJob, lines: Sequence[Any]) -> list[Any]:
    """작업이 읽는 줄 — 문단 전체면 그 문단 줄 전부, 고른 줄 묶음이면 그 줄만(문서 차례)."""
    if job.line_key == WHOLE_PARAGRAPH:
        return list(lines)
    picked = set(job.picked_line_ids or ())
    return [line for line in lines if line.id in picked]


def _rank_jobs(jobs: Sequence[_ParagraphJob], index: SectionIndex, limit: int) -> list[list[tuple[int, tuple[str, ...]]]]:
    return [rank_sections(job.text, index, job.allowed, job.prev_target, limit=limit) for job in jobs]


@dataclass(frozen=True)
class _Ranked:
    """As-is 문단들의 글자 겹침 순위 한 번 — 추천과 AI 입력(load_rank_inputs)이 함께 쓴다."""

    jobs: list[_ParagraphJob]
    found: list[list[tuple[int, tuple[str, ...]]]]  # 문단마다 (To-be 문단 id, 근거) — limit개까지, 차례가 순위
    relaxed: bool
    document_of: dict[int, int]
    lines_of: dict[int, list[Any]]
    rows_by_source: dict[SourceKey, list[MappingRow]]
    cached: _CachedIndex
    hints: list["BatchHint | None"]  # 대상마다 Batch가 찾은 곳(jobs와 같은 차례)


def _put_hint_first(
    found: list[tuple[int, tuple[str, ...]]], hint: "BatchHint | None", allowed: set[int], index: SectionIndex, limit: int,
) -> list[tuple[int, tuple[str, ...]]]:
    """Batch가 찾은 곳(문서 거름 안, RECOMMEND_LIMIT개까지)을 글자 겹침 후보 앞에 — 나머지는 원래 차례, 모두 limit개까지. 여러 곳으로 갈라졌으면
    그 가운데서도 작은 단위가 먼저다(order_small_first, 사용자 결정 2026-12-15)."""
    if hint is None:
        return found
    first = [
        target for target in hint.targets
        if (position := index.position_of.get(target)) is not None and int(index.document_ids[position]) in allowed
    ][:RECOMMEND_LIMIT]
    first = order_small_first(first, first, index.tree.ancestors_of)
    basis_of = dict(found)
    return [
        *((target, basis_of.get(target, (BASIS_TEXT,))) for target in first),
        *(item for item in found if item[0] not in first),
    ][:limit]


def _keep_sure_first(found: list[tuple[int, tuple[str, ...]]], item: "RankInput") -> list[tuple[int, tuple[str, ...]]]:
    """글이 똑같은 곳이 하나뿐이면(is_sure) AI가 낸 차례와 상관없이 그곳이 1번이다."""
    if item.sure_target is None:
        return found
    basis = dict(found).get(item.sure_target, (BASIS_TEXT,))
    return [(item.sure_target, basis), *(entry for entry in found if entry[0] != item.sure_target)][:RECOMMEND_LIMIT]


def _plan_line_pick(subject: RankSubject, lines: Sequence[Any], object_paragraph: bool) -> tuple[tuple[int, ...], str] | None:
    """고른 줄 가운데 그 문단의 줄(문서 차례)과 줄 열쇠 — 그 문단의 줄이 하나도 없으면 None. 내용 줄을 모두 덮으면 문단 전체 열쇠다."""
    wanted = set(subject.line_ids or ())
    picked = tuple(line.id for line in lines if line.id in wanted)
    if not picked:
        return None
    content = {line.id for line in lines if is_content_line(line, object_paragraph=object_paragraph)}
    return picked, (WHOLE_PARAGRAPH if content <= set(picked) else make_line_key(picked))


async def _rank_paragraphs(
    session: AsyncSession, bundle: Bundle, subjects: Sequence[RankSubject], tobe_doc_ids: Collection[int], limit: int
) -> _Ranked:
    """대상마다 글자 겹침 순위 — 문단 전체 대상은 문서 차례 → 문단 차례로, 고른 줄 대상은 그 뒤에(요청 차례). 이 묶음의 읽힌 As-is
    문단이 아닌 대상과 그 문단의 줄을 하나도 고르지 않은 대상은 빠진다."""
    cached = await _load_cached_index(session, bundle.id, TOBE_SIDE)
    picked, by_document, parents = await _load_paragraphs(session, bundle.id, {subject.paragraph_id for subject in subjects})
    lines_of = await _load_paragraph_lines(session, [paragraph.id for paragraph in picked])
    rows_by_source, line_paragraph = await _load_mapping_rows(session, bundle.id)
    asis_axis, tobe_axis = await _load_axis_docs(session, bundle.id)
    # 이 묶음의 읽은 To-be 문서만 거름으로 — 후보 문단이 없는 문서를 골랐으면 그대로 두어 후보가 없다
    chosen = set(tobe_doc_ids) & {doc.id for doc in tobe_axis}
    relaxed_any = False
    whole = {subject.paragraph_id for subject in subjects if subject.line_ids is None}
    paragraph_of = {paragraph.id: paragraph for paragraph in picked}
    planned: list[tuple[Any, tuple[int, ...] | None, str]] = [(paragraph, None, WHOLE_PARAGRAPH) for paragraph in picked if paragraph.id in whole]
    for subject in subjects:
        paragraph = paragraph_of.get(subject.paragraph_id)
        if subject.line_ids is None or paragraph is None:
            continue
        plan = _plan_line_pick(subject, lines_of.get(paragraph.id, []), is_object_kind(paragraph.label_kind))
        if plan is not None:
            planned.append((paragraph, *plan))
    jobs = []
    for paragraph, picked_line_ids, line_key in planned:
        allowed, relaxed = pick_allowed_docs(asis_axis[paragraph.document_id], tobe_axis, chosen)
        relaxed_any = relaxed_any or relaxed
        job = _ParagraphJob(
            paragraph_id=paragraph.id, text="", allowed=allowed,
            prev_target=find_prev_target(paragraph.id, by_document.get(paragraph.document_id, []), rows_by_source, line_paragraph),
            picked_line_ids=picked_line_ids, line_key=line_key, has_children=paragraph.id in parents,
        )
        lines = _read_job_lines(job, lines_of.get(paragraph.id, []))
        jobs.append(replace(job, text=build_paragraph_score_text(lines, object_paragraph=is_object_kind(paragraph.label_kind))))
    from app.sop.exact_match import find_batch_hints  # exact_match가 이 모듈을 들인다(근거 줄) — 고리를 피해 부를 때 들인다

    found = await asyncio.to_thread(_rank_jobs, jobs, cached.index, limit)
    hints = await find_batch_hints(
        session, bundle, [(job.paragraph_id, None if job.line_key == WHOLE_PARAGRAPH else job.picked_line_ids) for job in jobs], cached.side_hash,
    )
    return _Ranked(
        jobs=jobs, hints=hints,
        found=[_put_hint_first(items, hint, job.allowed, cached.index, limit) for job, items, hint in zip(jobs, found, hints, strict=True)], relaxed=relaxed_any, document_of={paragraph.id: paragraph.document_id for paragraph in picked},
        lines_of=lines_of, rows_by_source=rows_by_source, cached=cached,
    )


# --- 근거 줄 (사용자 결정 2026-12-15 줄 추천 Q1 · Q5) ---


@dataclass(frozen=True)
class _ReasonLines:
    """후보 To-be 문단 하나의 근거 줄 재료 — 내용 줄의 (줄 id, 견줄 글)(첫 줄이 대표 줄)과 표 · 그림 문단인가(줄 보내기를 내지 않는다)."""

    lines: list[tuple[int, str]]
    is_object: bool


@dataclass(frozen=True)
class _Reason:
    line_ids: tuple[int, ...] = ()
    can_send_lines: bool = False
    by_ai: bool = False


async def _load_visible_rows(session: AsyncSession, paragraph_ids: Collection[int]) -> dict[int, list[Any]]:
    """문단마다 보이는 줄(문서 차례) — 근거 줄과 AI에 싣는 후보 줄이 같은 줄 목록을 읽는다."""
    rows_of: dict[int, list[Any]] = {}
    if not paragraph_ids:
        return {}
    for row in await session.execute(
        select(DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.text, DocLine.hidden, DocLine.number_hidden_len, DocParagraph.label_kind)
        .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
        .where(DocLine.paragraph_id.in_(list(paragraph_ids)), DocLine.hidden.is_(False))
        .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    ):
        rows_of.setdefault(row.paragraph_id, []).append(row)
    return rows_of


async def _load_reason_lines(session: AsyncSession, paragraph_ids: Collection[int]) -> dict[int, _ReasonLines]:
    """후보 To-be 문단마다 내용 줄의 (줄 id, 견줄 글) — 보이는 줄만, 첫 줄이 대표 줄(pick_reason_lines가 대표 줄은 근거로 내지 않는다)."""
    rows_of = await _load_visible_rows(session, paragraph_ids)
    return {
        paragraph_id: _ReasonLines(
            build_line_score_texts(rows, object_paragraph=is_object_kind(rows[0].label_kind), skip_head=False), is_object_kind(rows[0].label_kind),
        )
        for paragraph_id, rows in rows_of.items()
    }


async def load_line_choices(session: AsyncSession, paragraph_ids: Collection[int]) -> dict[int, tuple[tuple[int, str], ...]]:
    """AI 줄까지 고르기(사용자 결정 2026-12-15 줄 추천 Q6 B)에 싣는 후보 줄 — 긴 글 문단(section_rank.has_long_body, 표 · 그림 문단 뺌)마다
    본문 줄의 (줄 id, 줄 글). 근거 줄과 같은 줄 목록(보이는 내용 줄에서 대표 줄을 뺀 것)이라 AI가 고른 줄이 근거 줄 · 줄 칸을 그대로 대신한다."""
    rows_of = await _load_visible_rows(session, paragraph_ids)
    choices = {}
    for paragraph_id, rows in rows_of.items():
        if is_object_kind(rows[0].label_kind):
            continue
        body = [line_id for line_id, _ in build_line_score_texts(rows, object_paragraph=False, skip_head=False)[1:]]
        if not has_long_body(len(body)):
            continue
        text_of = {row.id: row.text for row in rows}
        choices[paragraph_id] = tuple((line_id, text_of[line_id]) for line_id in body)
    return choices


def _build_reason_query(job: _ParagraphJob, lines: Sequence[Any]) -> str:
    """근거 줄을 고를 As-is 글 — 문단 전체면 본문 줄(대표 줄 뺌), 고른 줄이면 그 줄 전부. 한 줄뿐인 문단은 하위 문단이 없으면 그 줄이 곧
    내용이라 그 줄로 찾고(번호 조항 한 줄 — Batch의 견줄 글과 같다, 사용자 보고 2026-12-16), 하위 문단이 있으면 제목이라 빈 글이다(근거 없음, Q1)."""
    picked = _read_job_lines(job, lines)
    if not picked:
        return ""
    texts = build_line_score_texts(picked, object_paragraph=is_object_kind(picked[0].label_kind), skip_head=False)
    if job.line_key == WHOLE_PARAGRAPH and (len(texts) > 1 or job.has_children):
        texts = texts[1:]
    return " ".join(text for _, text in texts if text)


def _build_lines_query(lines: Sequence[Any], line_ids: Collection[int]) -> str:
    """그 As-is 줄들의 견줄 글."""
    picked = [line for line in lines if line.id in line_ids]
    texts = build_line_score_texts(picked, object_paragraph=bool(picked) and is_object_kind(picked[0].label_kind), skip_head=False)
    return " ".join(text for _, text in texts if text)


def _pick_reason(
    query: str, source: _ReasonLines | None, index: SectionIndex, cache: dict[int, dict[str, float]], ai_picked: Collection[int] | None = None,
) -> _Reason:
    """근거 줄 · 줄 칸 — AI가 이 후보의 줄을 골랐으면(ai_picked, 줄까지 고르기) 지금도 본문 줄인 그 줄이 서버 근거 줄을 대신한다(줄 칸은
    can_send_ai_lines). 남은 줄이 없으면 서버 근거 줄. ai_picked가 빈 것이면 AI가 줄을 보고 "맞는 줄 없음 · 대부분"이라 답한 것 — 서버 근거
    줄은 보이되 줄 칸은 끈다(재점검 2026-12-15). None은 AI가 이 후보의 줄을 답하지 않은 것. As-is 본문이 없으면(제목뿐인 문단) 근거 줄이 없다(Q1)."""
    if source is None or not query:
        return _Reason()
    if ai_picked:
        ai_ids = pick_ai_reason_lines(ai_picked, [line_id for line_id, _ in source.lines[1:]])
        if ai_ids:
            return _Reason(ai_ids, not source.is_object and can_send_ai_lines(len(source.lines) - 1, len(ai_ids)), by_ai=True)
    line_ids = pick_reason_lines(query, source.lines, index, cache)
    if ai_picked is not None and not ai_picked:
        return _Reason(line_ids, False)
    # 본문 줄 = 보이는 내용 줄에서 대표 줄(첫 줄)을 뺀 수 — 근거 줄과 같은 줄 목록에서 센다
    can_send = not source.is_object and can_send_reason_lines(len(source.lines) - 1, len(line_ids))
    return _Reason(line_ids, can_send)


def _pick_reasons(
    jobs: Sequence[_ParagraphJob], founds: Sequence[Sequence[int]], lines_of: dict[int, list[Any]],
    reason_lines: dict[int, _ReasonLines], index: SectionIndex, ai_lines: Sequence[dict[int, tuple[int, ...]]], hints: Sequence["BatchHint | None"],
) -> list[dict[int, _Reason]]:
    """대상마다 후보 → 근거 줄 · 줄 보내기(스레드에서 — 줄 벡터는 요청 안에서 한 번만 짓는다). ai_lines는 대상마다 AI가 고른 줄(없으면 빈 것).
    Batch가 글이 같은 To-be 줄로 좁힌 후보는 그 줄이 근거 줄이고, Batch가 찾은 후보는 그리로 가는 As-is 줄만으로 근거 줄을 찾는다(여러 곳으로
    갈라진 문단은 문단 글 전체로 견주면 한 줄의 겹침이 하한에 못 미친다)."""
    cache: dict[int, dict[str, float]] = {}
    out = []
    for at, (job, found) in enumerate(zip(jobs, founds, strict=True)):
        lines = lines_of.get(job.paragraph_id, [])
        query = _build_reason_query(job, lines)
        picked = ai_lines[at] if at < len(ai_lines) else {}
        hint = hints[at]
        reasons = {}
        for paragraph_id in found:
            exact = hint.tobe_lines.get(paragraph_id) if hint is not None else None
            if exact:
                reasons[paragraph_id] = _Reason(exact, True)
                continue
            going = hint.asis_lines.get(paragraph_id) if hint is not None and query else None
            reasons[paragraph_id] = _pick_reason(
                _build_lines_query(lines, going) if going else query, reason_lines.get(paragraph_id), index, cache, picked.get(paragraph_id),
            )
        out.append(reasons)
    return out


async def _find_reasons(
    session: AsyncSession, ranked: _Ranked, founds: Sequence[Sequence[int]], ai_lines: Sequence[dict[int, tuple[int, ...]]] = (),
) -> list[dict[int, _Reason]]:
    """화면에 낼 후보(founds — 대상마다 To-be 문단 id)의 근거 줄. ai_lines(대상마다 후보 → AI가 고른 줄)가 있으면 그 줄이 먼저다."""
    reason_lines = await _load_reason_lines(session, {paragraph_id for found in founds for paragraph_id in found})
    return await asyncio.to_thread(_pick_reasons, ranked.jobs, founds, ranked.lines_of, reason_lines, ranked.cached.index, ai_lines, ranked.hints)


def read_line_picks(stored: dict[str, list[int]] | None) -> dict[int, tuple[int, ...]]:
    """제안 행의 line_picks(JSON — 열쇠는 글자) → 후보 To-be 문단 id → 줄 id. 줄을 묻지 않은 행(None)은 빈 것."""
    if not stored:
        return {}
    return {int(paragraph_id): tuple(line_ids) for paragraph_id, line_ids in stored.items()}


def _build_candidates(found: Sequence[tuple[int, tuple[str, ...]]], reasons: dict[int, _Reason]) -> list[CandidateOut]:
    out = []
    for paragraph_id, basis in found:
        reason = reasons.get(paragraph_id, _Reason())
        out.append(CandidateOut(
            paragraph_id=paragraph_id, basis=list(basis), reason_line_ids=list(reason.line_ids), can_send_lines=reason.can_send_lines,
            reason_by_ai=reason.by_ai,
        ))
    return out


REASON_QUERY_CHUNK = 500  # 한 번에 읽는 As-is 문단 수(IN 목록) — sqlite 변수 상한 아래로


async def pick_batch_reason_lines(session: AsyncSession, bundle_id: int, asks: Sequence[tuple[int, Sequence[int], int]]) -> list[tuple[int, ...]]:
    """Batch Similar 목록의 근거 줄(사용자 결정 2026-12-15 줄 추천 Q8 A) — (As-is 문단, 견준 As-is 줄 id들, To-be 문단)마다 추천 카드와 같은
    pick_reason_lines(같은 색인 · 같은 To-be 줄 목록). 질문 글은 그 As-is 줄들이다(Batch가 견준 본문 줄 — 제목 줄 뺌). 보이기만 한다 —
    Similar는 문단째로 보낸다."""
    if not asks:
        return []
    paragraph_ids = sorted({paragraph_id for paragraph_id, _, _ in asks})
    lines_of: dict[int, list[Any]] = {}
    for at in range(0, len(paragraph_ids), REASON_QUERY_CHUNK):
        lines_of.update(await _load_paragraph_lines(session, paragraph_ids[at:at + REASON_QUERY_CHUNK]))
    reason_lines = await _load_reason_lines(session, {target for _, _, target in asks})
    index = await load_section_index(session, bundle_id)

    def compute() -> list[tuple[int, ...]]:
        cache: dict[int, dict[str, float]] = {}
        out = []
        for paragraph_id, line_ids, target in asks:
            wanted = set(line_ids)
            picked = [line for line in lines_of.get(paragraph_id, []) if line.id in wanted and not line.hidden]
            texts = build_line_score_texts(picked, object_paragraph=bool(picked) and is_object_kind(picked[0].label_kind), skip_head=False)
            out.append(_pick_reason(" ".join(text for _, text in texts if text), reason_lines.get(target), index, cache).line_ids)
        return out

    return await asyncio.to_thread(compute)


# --- AI 보조 순위의 입력 (N12-R3) ---


@dataclass(frozen=True)
class RankInput:
    """As-is 문단 하나를 AI에 묻는 재료 — 후보는 글자 겹침 위 AI_CANDIDATE_LIMIT개 + 그 가운데 제목 문단의 자식(ai_candidates), 예시는 비슷한
    확정 매핑(자기 답 뺌), 해시는 셋을 함께."""

    paragraph_id: int
    document_id: int
    lang: str
    score_text: str
    prompt_text: str  # 프롬프트에 싣는 문단 글 — 보이는 내용 줄을 이은 것
    text_found: list[tuple[int, tuple[str, ...]]]
    examples: list[Example]
    input_hash: str
    is_unassigned: bool  # 문단 머리에도 그 안 줄에도 사람이 확정한 대상이 없다 — 보낸 문단(배정 · Split · Partial)은 저절로 묻지 않는다
    line_key: str = WHOLE_PARAGRAPH  # 고른 줄 묶음의 열쇠(make_line_key) — 문단 전체면 빈 값
    picked_line_ids: tuple[int, ...] | None = None  # 고른 줄(문서 차례) — 문단 전체 대상이면 None
    # AI에 싣는 후보 (To-be 문단 id, level, 자식 수) — 글자 겹침 후보에 그 가운데 제목 문단의 자식을 더한 것(AI_CANDIDATE_MAX개까지,
    # 사용자 결정 2026-12-15: 작은 단위도 AI가 볼 수 있게). 해시 · 프롬프트 · 응답 읽기의 후보가 이것이다
    ai_candidates: tuple[tuple[int, int, int], ...] = ()
    match_of: dict[int, str] = field(default_factory=dict)  # 후보 To-be 문단 → Batch가 찾은 갈래(same · similar) — 프롬프트에 싣는다
    sure_target: int | None = None  # 글이 똑같은 곳이 하나뿐인 후보 — 늘 1번(_keep_sure_first)
    is_asked: bool = False  # 보낸 문단이지만 사람이 Get suggestions로 청했다(asked_paragraph_id)
    allowed_docs: tuple[int, ...] = ()  # 이 문단이 고를 수 있는 To-be 문서(공장 · 기기 · 사람이 고른 거름을 지난 것, id 차례) — 받아 둔 답의 바탕
    # To-be 문단 id → 점수 글 해시(색인의 것 그대로 — 색인에 없는 문단은 없다). 받아 둔 답이 가리킨 문단이 그대로인지 본다
    text_hashes: dict[int, str] = field(default_factory=dict, repr=False, compare=False)

    def compute_basis(self, ranking: Sequence[int]) -> str:
        """이 입력에서 그 순위(답이 가리킨 To-be 문단들)가 선 바탕의 해시 — 색인에 없는 문단은 빈 해시라 받아 둘 때의 값과 맞지 않는다."""
        return compute_basis_hash(self.score_text, self.allowed_docs, [(target, self.text_hashes.get(target, "")) for target in ranking])

    @property
    def key(self) -> tuple[int, str]:
        """제안 · 작업 상태의 열쇠 — (As-is 문단, 줄 열쇠)."""
        return self.paragraph_id, self.line_key

    @property
    def should_ask(self) -> bool:
        """AI에 물을 문단 — 미배정이거나 사람이 청했고, 내용 글과 글자 겹침 후보가 있다(후보가 없으면 고를 것이 없다)."""
        return (self.is_unassigned or self.is_asked) and bool(self.score_text) and bool(self.text_found)


def _is_unassigned(paragraph_id: int, document_id: int, lines: Sequence[Any], rows_by_source: dict[SourceKey, list[MappingRow]]) -> bool:
    """문단 머리(문단 · 문서 행)에도 그 안 줄 자신의 행에도 확정이 없다 — 화면이 보낸 것으로 치는 Split · Partial도 빼려고 줄까지 본다."""
    if resolve_targets(SourceRef(line_id=None, paragraph_id=paragraph_id, document_id=document_id), rows_by_source):
        return False
    return not any(rows_by_source.get((SOURCE_LINE, line.id)) for line in lines)


def _are_lines_unassigned(paragraph_id: int, document_id: int, lines: Sequence[Any], rows_by_source: dict[SourceKey, list[MappingRow]]) -> bool:
    """고른 줄 어느 것도 (자기 행 · 물려받은 문단 · 문서 행으로) 대상이 없다 — 이미 보낸 줄을 고른 것이면 AI에 묻지 않는다(문단과 같은 규칙)."""
    return not any(
        resolve_targets(SourceRef(line_id=line.id, paragraph_id=paragraph_id, document_id=document_id), rows_by_source) for line in lines
    )


async def _build_rank_inputs(
    session: AsyncSession, bundle: Bundle, ranked: _Ranked, *, wait_for_examples: bool, asked_paragraph_id: int | None = None,
) -> list[RankInput]:
    """문단마다 AI 입력 — 예시는 그 문단 자신의 확정을 빼고 찾는다."""
    return (await _build_rank_inputs_checked(
        session, bundle, ranked, wait_for_examples=wait_for_examples, asked_paragraph_id=asked_paragraph_id,
    ))[0]


async def _build_rank_inputs_checked(
    session: AsyncSession, bundle: Bundle, ranked: _Ranked, *, wait_for_examples: bool, asked_paragraph_id: int | None = None,
) -> tuple[list[RankInput], bool]:
    """_build_rank_inputs와 같고, 낡은 예시 색인으로 지은 입력(해시가 믿을 수 없다)인지를 함께 돌려준다."""
    index, examples_stale = await load_example_index_checked(session, wait=wait_for_examples)
    line_mode = is_section_rank_lines_on()
    inputs = []
    for job, found, hint in zip(ranked.jobs, ranked.found, ranked.hints, strict=True):
        found_ids = {paragraph_id for paragraph_id, _ in found}
        hinted = [target for target in hint.targets if target in found_ids] if hint is not None else []
        lines = _read_job_lines(job, ranked.lines_of.get(job.paragraph_id, []))
        content = [line for line in lines if is_content_line(line, object_paragraph=is_object_kind(line.label_kind))]
        lang = read_shown_lang(content, bundle.output_lang)
        examples = find_examples(index, job.text, lang, exclude_paragraph_id=job.paragraph_id)
        ai_ids = _list_ai_candidates([paragraph_id for paragraph_id, _ in found], ranked.cached.index.tree)
        candidates = [(paragraph_id, ranked.cached.text_hashes.get(paragraph_id, "")) for paragraph_id in ai_ids]
        document_id = ranked.document_of[job.paragraph_id]
        inputs.append(RankInput(
            paragraph_id=job.paragraph_id, document_id=document_id, lang=lang, score_text=job.text,
            prompt_text=" ".join(line.text for line in content),
            text_found=found, examples=examples,
            input_hash=compute_input_hash(job.text, candidates, [example.content for example in examples], line_mode=line_mode),
            is_unassigned=(
                _is_unassigned(job.paragraph_id, document_id, lines, ranked.rows_by_source) if job.line_key == WHOLE_PARAGRAPH
                else _are_lines_unassigned(job.paragraph_id, document_id, content, ranked.rows_by_source)
            ),
            line_key=job.line_key, picked_line_ids=job.picked_line_ids,
            ai_candidates=_describe_candidates(ai_ids, ranked.cached.index.tree), is_asked=job.paragraph_id == asked_paragraph_id,
            match_of={target: hint.kind for target in hinted} if hint is not None else {},
            sure_target=hinted[0] if hint is not None and hint.is_sure and hinted else None,
            allowed_docs=tuple(sorted(job.allowed)), text_hashes=ranked.cached.text_hashes,
        ))
    return inputs, examples_stale


def _describe_candidates(paragraph_ids: Sequence[int], tree: SectionTree) -> tuple[tuple[int, int, int], ...]:
    """(To-be 문단 id, level, 바로 아래 문단 수) — AI 프롬프트의 후보 칸."""
    return tuple((paragraph_id, tree.level_of.get(paragraph_id, 0), len(tree.children_of.get(paragraph_id, ()))) for paragraph_id in paragraph_ids)


def _list_ai_candidates(text_ids: Sequence[int], tree: SectionTree) -> list[int]:
    """AI 후보 — 글자 겹침 후보 차례 그대로, 그 뒤에 그 가운데 제목 문단의 바로 아래 문단(색인에 든 것, 문서 차례)을 AI_CANDIDATE_MAX개까지.
    자식은 제목 문단과 같은 문서라 문서 거름을 따로 보지 않는다."""
    picked = list(dict.fromkeys(text_ids))
    for paragraph_id in list(picked):
        for child in tree.children_of.get(paragraph_id, ()):
            if len(picked) >= AI_CANDIDATE_MAX:
                return picked
            if child not in picked:
                picked.append(child)
    return picked


async def load_rank_inputs(
    session: AsyncSession, bundle: Bundle, paragraph_ids: Collection[int], tobe_doc_ids: Collection[int],
    *, line_ids: Collection[int] | None = None, asked_paragraph_id: int | None = None,
) -> list[RankInput]:
    """AI 작업(section_rank)이 읽는 입력 — 추천 요청이 해시를 견줄 때와 같은 길이다(같은 대상 · 같은 거름이면 같은 해시). line_ids가 있으면
    문단마다 그 가운데 그 문단의 줄만 대상이다(고른 줄 작업 — 문단은 하나다).
    작업은 뒤에서 도니 예시 색인이 낡았으면 다시 지을 때까지 기다린다(추천 요청은 기다리지 않는다)."""
    picked = None if line_ids is None else tuple(line_ids)
    subjects = [RankSubject(paragraph_id, picked) for paragraph_id in paragraph_ids]
    ranked = await _rank_paragraphs(session, bundle, subjects, tobe_doc_ids, AI_CANDIDATE_LIMIT)
    return await _build_rank_inputs(session, bundle, ranked, wait_for_examples=True, asked_paragraph_id=asked_paragraph_id)


# --- 추천 (N8-R6 · N12-R6 · R7) ---


async def _load_suggestions(session: AsyncSession, keys: Collection[tuple[int, str]]) -> dict[tuple[int, str], AiSuggestion]:
    """(As-is 문단, 줄 열쇠)마다 제안 — 그 문단들의 행을 읽어 열쇠로 가린다."""
    wanted = set(keys)
    if not wanted:
        return {}
    found = await session.scalars(select(AiSuggestion).where(AiSuggestion.paragraph_id.in_({paragraph_id for paragraph_id, _ in wanted})))
    return {key: suggestion for suggestion in found if (key := (suggestion.paragraph_id, suggestion.line_key)) in wanted}


_SCHEDULE_LOCKS: "weakref.WeakValueDictionary[int, asyncio.Lock]" = weakref.WeakValueDictionary()


def _get_schedule_lock(bundle_id: int) -> asyncio.Lock:
    """묶음(Bundle)마다 하나인 작업 쌓기 잠금 — 쓰는 요청이 없으면 약한 참조라 사라진다."""
    lock = _SCHEDULE_LOCKS.get(bundle_id)
    if lock is None:
        lock = _SCHEDULE_LOCKS[bundle_id] = asyncio.Lock()
    return lock


async def _schedule_ai(
    session: AsyncSession, bundle: Bundle, inputs: Sequence[RankInput], ready: Collection[tuple[int, str]], *,
    login_id: str, focus_paragraph_id: int | None, tobe_doc_ids: Collection[int], model: str | None, asked_paragraph_id: int | None = None,
    stale: Collection[tuple[int, str]] = (),
) -> tuple[AiState, frozenset[tuple[int, str]]]:
    """맞는 제안이 없는 미배정 대상(글자 겹침 후보가 있는 것)을 작업으로 쌓고 응답의 ai.state와 AI 순위를 기다리는 대상(이번에 쌓았거나
    대기 · 실행 중 — 최근에 실패한 대상은 기다리지 않는다)을 정한다(N12-R6 · P4). 대상의 열쇠는 (As-is 문단, 줄 열쇠)다.

    대기 · 실행 중인 대상은 다시 쌓지 않고, 마지막 작업이 실패한 대상은 AI_FAILED_RETRY_SECONDS가 지나야 다시 쌓는다. 문단 전체 대상은 사람이
    고른 문단(focus)이 든 덩이를 사람 순위로, 나머지는 미리 돌리기 순위로 쌓고, 이미 미리 돌리기로 줄 선 focus는 순위를 올린다 — 그 사람이
    앞서 고른 문단 때문에 사람 순위에 선 다른 대기 작업은 미리 돌리기로 내린다(사람 순위는 지금 보는 문단 하나). 고른 줄
    대상은 그 줄만 든 작업 하나를 사람 순위로 쌓는다(payload의 line_ids · line_key — 사람이 줄을 고를 때만 생긴다).

    stale은 받아 둔 옛 답을 보이는 대상이다 — 새 답을 받으려 쌓되 늘 미리 돌리기 순위이고(기다리는 사람이 없다), 기다리는 대상 · 실패에
    세지 않는다.
    """
    wanted = list({item.key: item for item in inputs if item.key not in ready and item.should_ask}.values())
    if not wanted:
        return "ready", frozenset()
    failed_since = now() - timedelta(seconds=AI_FAILED_RETRY_SECONDS)
    base_payload: dict[str, object] = {
        "tobe_doc_ids": sorted(tobe_doc_ids), **({"model": model} if model else {}),
        # 작업이 입력을 다시 읽을 때도 청한 문단을 건너뛰지 않게(section_rank_job.load)
        **({"asked_paragraph_id": asked_paragraph_id} if asked_paragraph_id is not None else {}),
    }
    # 읽기(대기 · 실행 중인 작업)부터 커밋까지 묶음마다 하나씩 — 같은 묶음의 요청 둘이 "작업 없음"을 함께 읽고 둘 다 쌓지 않게(단일 워커라 프로세스 안 잠금이면 된다)
    async with _get_schedule_lock(bundle.id):
        waiting: set[tuple[int, str]] = set()
        any_failed = False
        whole = [item for item in wanted if item.line_key == WHOLE_PARAGRAPH]
        if whole:
            job_state = await load_paragraph_job_state(
                session, bundle.id, AI_KIND_SECTION_RANK, [item.paragraph_id for item in whole], failed_since=failed_since,
            )
            any_failed = any(item.paragraph_id in job_state.recently_failed and item.key not in stale for item in whole)
            to_queue = [item.paragraph_id for item in whole if item.paragraph_id not in job_state.active and item.paragraph_id not in job_state.recently_failed]
            # 내용 줄을 모두 고른 줄 고름은 문단 전체 열쇠라 여기로 온다 — 사람이 고른 것이니 focus가 없으면 그 문단이 focus다(사람 순위)
            focus = focus_paragraph_id if focus_paragraph_id is not None else next(
                (item.paragraph_id for item in whole if item.picked_line_ids is not None), None,
            )
            if focus is not None:
                await demote_other_focus_jobs(session, bundle.id, AI_KIND_SECTION_RANK, login_id, focus_paragraph_id=focus)
            # 옛 답을 보이는 focus는 앞세우지 않는다 — 그 문단의 새 답을 기다리는 사람이 없다
            urgent = focus if focus is not None and (focus, WHOLE_PARAGRAPH) not in stale else None
            if urgent is not None and urgent in job_state.queued_background:
                await promote_jobs(session, [job_state.queued_background[urgent]])
            if to_queue:
                at = to_queue.index(urgent) if urgent in to_queue else None
                first = to_queue[at:at + PARAGRAPHS_PER_JOB] if at is not None else []
                rest = [paragraph_id for paragraph_id in to_queue if paragraph_id not in first]
                enqueue_paragraph_jobs(
                    session, bundle_id=bundle.id, kind=AI_KIND_SECTION_RANK, requested_by=login_id, first=first, rest=rest, payload=base_payload,
                )
            waiting |= {(paragraph_id, WHOLE_PARAGRAPH) for paragraph_id in to_queue}
            waiting |= {item.key for item in whole if item.paragraph_id in job_state.active}
        for item in wanted:
            if item.line_key == WHOLE_PARAGRAPH:
                continue
            line_state = await load_paragraph_job_state(
                session, bundle.id, AI_KIND_SECTION_RANK, [item.paragraph_id], failed_since=failed_since, line_key=item.line_key,
            )
            is_quiet = item.key in stale
            if item.paragraph_id in line_state.recently_failed:
                any_failed = any_failed or not is_quiet
                continue
            if item.paragraph_id not in line_state.active:
                await cancel_queued_line_jobs(session, bundle.id, AI_KIND_SECTION_RANK, login_id, keep_line_key=item.line_key)
                enqueue_paragraph_jobs(
                    session, bundle_id=bundle.id, kind=AI_KIND_SECTION_RANK, requested_by=login_id,
                    first=[] if is_quiet else [item.paragraph_id], rest=[item.paragraph_id] if is_quiet else [],
                    payload={**base_payload, "line_ids": list(item.picked_line_ids or ()), "line_key": item.line_key},
                )
            waiting.add(item.key)
        waiting -= set(stale)
        await session.commit()  # 잠금 안에서 커밋해야 다음 요청이 쌓인 작업을 본다(쓴 것은 작업 행뿐 — 라우터의 커밋은 빈 커밋이 된다)
        if waiting:
            return "pending", frozenset(waiting)
        return ("failed" if any_failed else "ready"), frozenset()


def _is_stale_answer_usable(item: RankInput, suggestion: AiSuggestion | None) -> bool:
    """입력 해시가 달라진 받아 둔 답을 새 답이 올 때까지 보일까(사용자 결정 2026-12-19) — 답이 선 바탕(As-is 글 · To-be 문서 거름 · 답이 가리킨
    To-be 문단의 글)이 그대로일 때만. 사람이 Get suggestions로 청한 문단은 지금 답을 청한 것이라 옛 답으로 답하지 않는다. 0033 앞 제안은
    바탕을 적어 두지 않아 쓰지 않는다."""
    if suggestion is None or not suggestion.basis_hash or item.is_asked:
        return False
    return suggestion.basis_hash == item.compute_basis(suggestion.ranking)


def _list_subjects(body: RecommendIn) -> list[RankSubject]:
    """요청의 대상 — 문단 전체 대상들과, 있으면 고른 줄 대상 하나."""
    subjects = [RankSubject(paragraph_id) for paragraph_id in body.paragraph_ids]
    if body.line_pick is not None:
        subjects.append(RankSubject(body.line_pick.paragraph_id, tuple(body.line_pick.line_ids)))
    return subjects


async def recommend_sections(session: AsyncSession, bundle: Bundle, body: RecommendIn, *, login_id: str) -> RecommendationsOut:
    """As-is 문단마다 후보 셋 — 이 묶음의 읽힌 As-is 문서 것이 아닌 문단 id는 응답에서 빠진다(조작 · 다시 읽기로 지워진 문단을 화면이 아직 들고 있을 수 있다).

    사람이 고른 To-be 문서(tobe_doc_ids) 가운데 이 묶음 것만 거름으로 쓴다 — 비면 거르지 않는다. AI가 켜져 있으면 맞는 제안을 합치고
    없는 문단은 작업으로 쌓는다(쓰기는 작업 행뿐 — 쌓을 때는 묶음 잠금 안에서 커밋한다). AI가 꺼지거나 실패해도 글자 겹침 후보는 그대로다(G16).
    """
    subjects = _list_subjects(body)
    # 켜진 모델이 하나도 없으면(모두 꺼짐) AI가 꺼진 것과 같다 — 글자 겹침 후보만 내고 작업을 쌓지 않는다(쌓으면 no_model 실패만 쌓인다)
    if not is_section_rank_on() or not await has_usable_model(session, AI_KIND_SECTION_RANK):
        ranked = await _rank_paragraphs(session, bundle, subjects, body.tobe_doc_ids, RECOMMEND_LIMIT)
        reasons = await _find_reasons(session, ranked, [[paragraph_id for paragraph_id, _ in found] for found in ranked.found])
        return RecommendationsOut(
            items=[
                RecommendItemOut(
                    paragraph_id=job.paragraph_id, line_ids=list(job.picked_line_ids or ()), candidates=_build_candidates(found, reason),
                )
                for job, found, reason in zip(ranked.jobs, ranked.found, reasons, strict=True)
            ],
            axis_relaxed=ranked.relaxed,
            ai=AiStateOut(state="off"),
        )
    # 꺼졌거나 모르는 모델은 지정 모델로 — 추천은 저절로 묻는 읽기라 탭에 기억한 낡은 선택이 글자 후보까지 막으면 안 된다(작업 종류 이름 = 기능 이름)
    requested_model = await pick_usable_model(session, AI_KIND_SECTION_RANK, body.model)
    ranked = await _rank_paragraphs(session, bundle, subjects, body.tobe_doc_ids, AI_CANDIDATE_LIMIT)
    # 예시 색인이 저장으로 낡았으면 지난 색인으로 답하고 뒤에서 다시 짓는다 — 추천은 예시 짓기를 기다리지 않는다(G16)
    inputs, examples_stale = await _build_rank_inputs_checked(
        session, bundle, ranked, wait_for_examples=False, asked_paragraph_id=body.asked_paragraph_id,
    )
    if examples_stale and any(item.should_ask for item in inputs):
        # 낡은 색인으로 낸 해시는 작업이 새 색인으로 낼 해시와 달라 맞는 제안도 안 맞아 보인다 — 저장 직후 화면은 곧바로 다시 묻고 타이머가
        # 없으니 여기서 다시 지을 때까지(약 1초) 기다려 새 해시로 쌓는다. 묶음 잠금 밖이고, 지금 요청의 세션은 짓기에 쓰이지 않는다.
        # 다시 짓기가 실패했으면 색인이 그대로 낡아, 낡은 해시로라도 쌓는다(멈추지 않는다)
        await wait_for_rebuild()
        inputs, examples_stale = await _build_rank_inputs_checked(
            session, bundle, ranked, wait_for_examples=False, asked_paragraph_id=body.asked_paragraph_id,
        )
    suggestions = await _load_suggestions(session, [item.key for item in inputs])
    merged = []
    ai_lines: list[dict[int, tuple[int, ...]]] = []  # 대상마다 AI가 고른 줄(줄까지 고르기 — 맞는 제안의 line_picks)
    ready: set[tuple[int, str]] = set()
    stale: set[tuple[int, str]] = set()  # 받아 둔 옛 답을 보이는 대상 — 새 답은 뒤에서 다시 묻는다
    line_mode = is_section_rank_lines_on()
    for item in inputs:
        suggestion = suggestions.get(item.key)
        matched = suggestion is not None and suggestion.input_hash == item.input_hash
        if matched:
            ready.add(item.key)
        elif _is_stale_answer_usable(item, suggestion):
            stale.add(item.key)
        usable = matched or item.key in stale
        found = _keep_sure_first(merge_ai_candidates(item.text_found, suggestion.ranking if usable else ()), item)
        # AI가 순위나 Deleted?를 보탰을 때만 모델 이름 — 빈 답이면 화면에 AI 꼬리표가 없으니 이름도 없다
        deleted_hint = usable and suggestion.deleted_likely and item.sure_target is None  # 똑같은 글이 있으면 삭제가 아니다
        has_ai_part = usable and (bool(suggestion.ranking) or deleted_hint)
        answered = (suggestion.model, suggestion.switched_from) if has_ai_part else ("", "")
        merged.append((item, found, deleted_hint, answered))
        # 옛 답의 줄 고름은 줄까지 고르기가 켜져 있을 때만 — 끈 뒤에 켜 둔 때의 답이 줄을 가리키지 않게
        ai_lines.append(read_line_picks(suggestion.line_picks) if matched or (usable and line_mode) else {})
    # 근거 줄은 작업을 쌓기 전에 — _schedule_ai가 잠금 안에서 커밋하면 세션을 다시 열어야 한다(읽기 하나를 덜 한다)
    reasons = await _find_reasons(session, ranked, [[paragraph_id for paragraph_id, _ in found] for _, found, _, _ in merged], ai_lines)
    state, waiting = await _schedule_ai(
        session, bundle, inputs, ready, login_id=login_id, focus_paragraph_id=body.focus_paragraph_id, tobe_doc_ids=body.tobe_doc_ids,
        model=requested_model, asked_paragraph_id=body.asked_paragraph_id, stale=stale,
    )
    items = [
        RecommendItemOut(
            paragraph_id=item.paragraph_id, line_ids=list(item.picked_line_ids or ()), candidates=_build_candidates(found, reason),
            deleted_hint=deleted_hint,
            ai_pending=item.key in waiting, ai_stale=item.key in stale,
            ai_model=ai_model, ai_switched_from=ai_switched_from,
        )
        for (item, found, deleted_hint, (ai_model, ai_switched_from)), reason in zip(merged, reasons, strict=True)
    ]
    return RecommendationsOut(items=items, axis_relaxed=ranked.relaxed, ai=AiStateOut(state=state))
