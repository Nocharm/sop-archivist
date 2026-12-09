"""섹션 추천 서비스 — 묶음의 섹션 색인을 프로세스 메모리에 두고(load_section_index), 화면이 보이는 묶음 100개씩 후보 셋을 낸다
(N8-R3 · R6). 점검 함수 evaluate_bundle(N8-R9)도 여기 있다. 매핑에는 쓰지 않는다 — 사람이 후보를 누르면 매핑 저장 길로 간다(N8-R8).

AI 보조 순위(N12)가 켜져 있으면(ai.runner.is_section_rank_on) 묶음마다 입력 해시가 맞는 AI 제안(ai_suggestions)을 글자 겹침 후보와
합치고(ai.rank_rules.merge_ai_candidates), 맞는 제안이 없는 미배정 묶음은 AI 작업으로 쌓는다(N12-R6) — 이 요청이 쓰는 것은 작업
행뿐이다. 작업이 읽는 입력(load_rank_inputs)과 추천이 견주는 해시가 같은 함수에서 나온다.

순위의 계산은 section_rank(순수)가 하고 여기는 읽기와 거름만 한다. 색인 짓기와 순위는 세션 없이 스레드에서 돈다(CPU 일 —
이벤트 루프를 오래 막지 않게). 단일 워커라 공유 캐시가 필요 없다(루트 CLAUDE.md). 점수는 응답과 로그에 싣지 않는다(G8).
"""

import asyncio
import hashlib
import weakref
from collections import OrderedDict
from collections.abc import Collection, Sequence
from collections.abc import Mapping as ReadMapping
from dataclasses import dataclass, replace
from datetime import timedelta
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.ai.constants import AI_FAILED_RETRY_SECONDS
from app.sop.ai.jobs import GROUPS_PER_JOB, enqueue_group_jobs, load_group_job_state, promote_jobs
from app.sop.ai.rank_rules import compute_input_hash, hash_section_text, merge_ai_candidates
from app.sop.ai.runner import is_section_rank_on
from app.sop.asis_groups import is_content_line, pick_visible_lines
from app.sop.axis import filter_candidates_with_flag
from app.sop.constants import AI_KIND_SECTION_RANK, ASIS_SIDE, SOURCE_LINE, TARGET_NODE, TOBE_SIDE
from app.sop.examples import Example, find_examples, load_example_index_checked, pick_group_lang, wait_for_rebuild
from app.sop.mapping_rules import MappingRow, SourceKey, SourceRef, index_rows, resolve_targets
from app.sop.models import (
    AiSuggestion,
    AsisGroup,
    AsisLine,
    Bundle,
    Document,
    Extraction,
    Mapping,
    TobeEdit,
    TobeLine,
    TobeNode,
)
from app.sop.tobe_live import select_live_nodes, select_merged_titles
from app.sop.section_rank import (
    AI_CANDIDATE_LIMIT,
    RECOMMEND_LIMIT,
    PrevGroup,
    SectionEntry,
    SectionIndex,
    build_group_score_text,
    build_section_index,
    build_section_score_text,
    find_prev_target,
    rank_sections,
)
from app.sop.tobe_tree import MergedTitle, find_section_node

READY_STATUS = "ready"
LEVEL_CHAPTER = "chapter"
MAX_GROUPS = 100  # 한 요청의 묶음 수 — 화면은 보이는 묶음만 이만큼씩 묻는다(N8-R6)
MAX_TOBE_FILTER = 200  # 사람이 고른 To-be 문서 수의 상한(최악 묶음은 40)
# 색인을 남기는 (묶음, 언어) 수 — 가장 오래 쓰지 않은 것부터 버린다. 최악 묶음 색인 하나가 상주 약 81MB(짓는 동안 최고 약 282MB)라
# 셋이면 약 250MB다 — backend 한도 2G 안에서 파싱 자식(최악 약 660MiB) 둘 곁에 남는 몫. 늘리면 메모리 한도를 먼저 본다
INDEX_CACHE_BUNDLES = 3

Id = Annotated[int, Field(ge=1, le=2_147_483_647)]
Basis = Literal["text", "prev", "ai"]
AiState = Literal["off", "pending", "ready", "failed"]


# --- 요청 · 응답 ---


class RecommendIn(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게

    group_ids: Annotated[list[Id], Field(max_length=MAX_GROUPS)]
    tobe_doc_ids: Annotated[list[Id], Field(max_length=MAX_TOBE_FILTER)] = []
    # 사람이 고른 묶음 — AI 작업을 쌓을 때 이 묶음이 든 덩이를 앞 순위로 둔다(N12-R6). 후보 셋에는 영향이 없다
    focus_group_id: Id | None = None


class CandidateOut(BaseModel):
    """후보 하나 — 근거 꼬리표만 싣고 점수 · 순위 숫자는 싣지 않는다(N8-AC4). 차례가 순위다."""

    node_id: int
    basis: list[Basis]


class RecommendItemOut(BaseModel):
    group_id: int
    candidates: list[CandidateOut]
    deleted_hint: bool = False  # AI가 이 묶음은 삭제될 듯하다고 했다(N12-R7) — 화면은 Deleted? 칩만 보이고 사람이 눌러야 삭제된다
    # 이 묶음의 AI 순위 작업이 대기 · 실행 중(이번 요청이 쌓은 것 포함) — 화면은 답이 올 때까지 글 추천 대신 기다림을 보인다(사용자 요청 2026-12-05 P4).
    # ai.state는 요청한 덩이 전체의 것이라 묶음 하나가 기다리는지는 이 칸이 말한다
    ai_pending: bool = False


class AiStateOut(BaseModel):
    """AI 보조 순위의 상태(N12-R6) — off(꺼짐) · pending(요청한 묶음의 작업이 대기 · 실행 중) · ready(맞는 제안이 있거나 물을 것이 없음)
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

    남는 문서가 없으면 모두를 내고 relaxed가 참이다(응답의 axis_relaxed). 순위(recommend_sections)와 점검(evaluate_bundle)이 모두 이 자리를 지난다.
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
    tobe_hash: str
    index: SectionIndex
    text_hashes: dict[int, str]  # 마디 id → 섹션 점수 글의 해시(AI 입력 해시, N12-R3)


_INDEX_CACHE: OrderedDict[tuple[int, str], _CachedIndex] = OrderedDict()
_BUILD_LOCKS: dict[tuple[int, str], asyncio.Lock] = {}


def clear_index_cache() -> None:
    """캐시를 비운다 — 시험이 묶음을 지우고 다시 만들 때(묶음 id가 다시 쓰일 수 있다)."""
    _INDEX_CACHE.clear()


async def _read_tobe_hash(session: AsyncSession, bundle_id: int) -> tuple[str, list[int]]:
    """묶음의 읽은 To-be 문서 id(올린 차례)와 그 문서들 · 추출 id 목록, 그 문서들의 구조 고침 id 목록 전부의 해시 — 문서가 더해지거나
    지워지거나, 구조를 고치거나 되돌리거나, 다시 읽으면 바뀐다. 고침은 마지막 id가 아니라 목록 전부를 본다 — 되돌리기는 문서마다라 묶음의 마지막이
    아닌 고침(다른 문서의 고침이 뒤에 있다)도 지워지고, 그때 마지막 id는 그대로다(고침 id는 다시 쓰지 않는다 — sqlite_autoincrement)."""
    is_bundle_tobe = (Document.bundle_id == bundle_id) & (Document.side == TOBE_SIDE) & (Document.status == READY_STATUS)
    pairs = (await session.execute(
        select(Document.id, Extraction.id)
        .join(Extraction, Extraction.document_id == Document.id, isouter=True)
        .where(is_bundle_tobe)
        .order_by(Document.id, Extraction.id)
    )).all()
    edit_ids = list(await session.scalars(
        select(TobeEdit.id).join(Document, Document.id == TobeEdit.document_id).where(is_bundle_tobe).order_by(TobeEdit.id)
    ))
    # 줄 id 최댓값 — 줄을 넣는 쓰기는 업로드와 다시 읽기(1차 B4)뿐이라, 고침이 없던 문서를 다시 읽어도 해시가 바뀐다
    max_line_id = await session.scalar(
        select(func.max(TobeLine.id)).join(TobeNode, TobeNode.id == TobeLine.node_id)
        .join(Document, Document.id == TobeNode.document_id).where(is_bundle_tobe)
    )
    digest = hashlib.sha256(
        repr([*(tuple(pair) for pair in pairs), ("edits", edit_ids), ("lines", max_line_id)]).encode()
    ).hexdigest()
    return digest, list(dict.fromkeys(pair[0] for pair in pairs))


@dataclass(frozen=True)
class _NodeRow:
    id: int
    document_id: int
    parent_id: int | None
    level: str
    is_section: bool
    title_ko: str
    title_en: str


@dataclass(frozen=True)
class _LineRow:
    lang: str
    order_index: int
    text: str


def _build_index(
    nodes: Sequence[_NodeRow], lines_of: dict[int, list[_LineRow]], lang: str,
    merged: ReadMapping[int, Sequence[MergedTitle]] | None = None,
) -> tuple[SectionIndex, dict[int, str]]:
    """섹션 글 → 색인과 섹션 글 해시(스레드에서). 후보는 is_section 마디, 넣는 차례는 문서 차례(올린 차례) → 마디 차례다. merged는 합친
    섹션의 제목(tobe_live.select_merged_titles, 1차 C4) — 받는 섹션의 점수 글에 든다."""
    children: dict[int, list[_NodeRow]] = {}
    for node in nodes:
        if node.parent_id is not None:
            children.setdefault(node.parent_id, []).append(node)
    entries = [
        SectionEntry(
            node_id=node.id, document_id=node.document_id,
            text=build_section_score_text(
                node, lang, lambda item: children.get(item.id, ()), lambda item: lines_of.get(item.id, ()), merged_titles=merged
            ),
        )
        for node in nodes
        if node.is_section
    ]
    return build_section_index(entries), {entry.node_id: hash_section_text(entry.text) for entry in entries}


async def _load_nodes_in_order(session: AsyncSession, document_ids: Sequence[int]) -> list[_NodeRow]:
    """마디를 문서 차례(올린 차례 = id 차례) → 나무 차례(order_index)로."""
    rows = await session.execute(
        select_live_nodes(
            TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.level, TobeNode.is_section, TobeNode.title_ko,
            TobeNode.title_en,
        )
        .where(TobeNode.document_id.in_(document_ids))
        .order_by(TobeNode.document_id, TobeNode.order_index)
    )
    return [_NodeRow(*row) for row in rows]


async def load_section_index(session: AsyncSession, bundle_id: int, lang: str) -> SectionIndex:
    """묶음의 섹션 색인 — 열쇠 (묶음, 언어, To-be 해시)로 캐시한다. To-be 문서가 더해지거나 지워지면 다음 요청이 다시 짓는다."""
    return (await _load_cached_index(session, bundle_id, lang)).index


async def _load_cached_index(session: AsyncSession, bundle_id: int, lang: str) -> _CachedIndex:
    key = (bundle_id, lang)
    lock = _BUILD_LOCKS.setdefault(key, asyncio.Lock())
    async with lock:  # 화면이 요청 둘을 잇달아 보내도 첫 짓기를 두 번 하지 않는다
        tobe_hash, document_ids = await _read_tobe_hash(session, bundle_id)
        cached = _INDEX_CACHE.get(key)
        if cached is not None and cached.tobe_hash == tobe_hash:
            _INDEX_CACHE.move_to_end(key)
            return cached
        nodes = await _load_nodes_in_order(session, document_ids) if document_ids else []
        lines_of: dict[int, list[_LineRow]] = {}
        if nodes:
            for row in await session.execute(
                select(TobeLine.node_id, TobeLine.lang, TobeLine.order_index, TobeLine.text)
                .join(TobeNode, TobeNode.id == TobeLine.node_id)
                .where(TobeNode.document_id.in_(document_ids))
            ):
                lines_of.setdefault(row.node_id, []).append(_LineRow(row.lang, row.order_index, row.text))
        # 합친 섹션의 제목(1차 C4) — 해시가 고침 id 목록을 품어 합치기 · 되돌리기 뒤에 다시 짓는다
        merged = await select_merged_titles(session, document_ids) if nodes else {}
        index, text_hashes = await asyncio.to_thread(_build_index, nodes, lines_of, lang, merged)
        built = _INDEX_CACHE[key] = _CachedIndex(tobe_hash, index, text_hashes)
        _INDEX_CACHE.move_to_end(key)
        while len(_INDEX_CACHE) > INDEX_CACHE_BUNDLES:
            _INDEX_CACHE.popitem(last=False)
        return built


# --- 추천 (N8-R6) ---


@dataclass(frozen=True)
class _MappingRow:
    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_node_id: int | None
    position: int


async def _load_mapping_rows(session: AsyncSession, bundle_id: int) -> dict[SourceKey, list[MappingRow]]:
    rows = await session.execute(
        select(
            Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_node_id, Mapping.position
        ).where(Mapping.bundle_id == bundle_id)
    )
    return index_rows(_MappingRow(*row) for row in rows)


async def _load_groups(
    session: AsyncSession, bundle_id: int, group_ids: Collection[int] | None
) -> tuple[list[Any], dict[int, list[PrevGroup]]]:
    """고른 묶음(없으면 모든 묶음)과, 그 묶음들의 문서마다 묶음 차례 목록(앞 묶음 찾기)."""
    base = (
        select(AsisGroup.id, AsisGroup.document_id, AsisGroup.n_content_lines)
        .join(Document, Document.id == AsisGroup.document_id)
        .where(Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
    )
    picked_query = base if group_ids is None else base.where(AsisGroup.id.in_(list(group_ids)))
    picked = (await session.execute(picked_query.order_by(AsisGroup.document_id, AsisGroup.order_index))).all()
    document_ids = list(dict.fromkeys(group.document_id for group in picked))
    by_document: dict[int, list[PrevGroup]] = {}
    if document_ids:
        for row in await session.execute(
            base.where(AsisGroup.document_id.in_(document_ids)).order_by(AsisGroup.document_id, AsisGroup.order_index)
        ):
            by_document.setdefault(row.document_id, []).append(PrevGroup(row.id, row.document_id, row.n_content_lines))
    return picked, by_document


async def _load_group_lines(session: AsyncSession, group_ids: Collection[int]) -> dict[int, list[Any]]:
    lines_of: dict[int, list[Any]] = {}
    if not group_ids:
        return lines_of
    for line in await session.execute(
        select(AsisLine.id, AsisLine.group_id, AsisLine.kind, AsisLine.lang, AsisLine.text, AsisLine.is_noise, AsisLine.number_hidden_len)
        .where(AsisLine.group_id.in_(list(group_ids)))
        .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
    ):
        lines_of.setdefault(line.group_id, []).append(line)
    return lines_of


@dataclass(frozen=True)
class _GroupJob:
    group_id: int
    text: str
    allowed: set[int]
    prev_target: int | None


def _rank_jobs(jobs: Sequence[_GroupJob], index: SectionIndex, limit: int) -> list[list[tuple[int, tuple[str, ...]]]]:
    return [rank_sections(job.text, index, job.allowed, job.prev_target, limit=limit) for job in jobs]


@dataclass(frozen=True)
class _Ranked:
    """묶음들의 글자 겹침 순위 한 번 — 추천과 AI 입력(load_rank_inputs)이 함께 쓴다."""

    jobs: list[_GroupJob]
    found: list[list[tuple[int, tuple[str, ...]]]]  # 묶음마다 (마디 id, 근거) — limit개까지, 차례가 순위
    relaxed: bool
    document_of: dict[int, int]
    lines_of: dict[int, list[Any]]
    rows_by_source: dict[SourceKey, list[MappingRow]]
    cached: _CachedIndex


async def _lift_prev_targets(
    session: AsyncSession, bundle_id: int, jobs: list[_GroupJob], index: SectionIndex
) -> list[_GroupJob]:
    """앞 묶음이 To-be 묶음(줄 마디 WI B, G1)으로 갔으면 그 섹션으로 올린다(find_answer_section — 점검과 같은 올리기) — 색인 후보는
    섹션뿐이라 줄 마디 id 그대로면 앞 묶음 가산 · 근거가 사라진다. 색인에 없는 대상이 있을 때만 마디를 읽는다."""
    if all(job.prev_target is None or job.prev_target in index.position_of for job in jobs):
        return jobs
    nodes = await _load_parent_views(session, bundle_id)
    return [
        job if job.prev_target is None or job.prev_target in index.position_of
        else replace(job, prev_target=find_answer_section(job.prev_target, nodes))
        for job in jobs
    ]


async def _rank_groups(
    session: AsyncSession, bundle: Bundle, group_ids: Collection[int], tobe_doc_ids: Collection[int], limit: int
) -> _Ranked:
    cached = await _load_cached_index(session, bundle.id, bundle.output_lang)
    picked, by_document = await _load_groups(session, bundle.id, set(group_ids))
    lines_of = await _load_group_lines(session, [group.id for group in picked])
    rows_by_source = await _load_mapping_rows(session, bundle.id)
    asis_axis, tobe_axis = await _load_axis_docs(session, bundle.id)
    # 이 묶음의 읽은 To-be 문서만 거름으로 — 섹션이 없는 문서를 골랐으면 그대로 두어 후보가 없다
    chosen = set(tobe_doc_ids) & {doc.id for doc in tobe_axis}
    relaxed_any = False
    jobs = []
    for group in picked:
        allowed, relaxed = pick_allowed_docs(asis_axis[group.document_id], tobe_axis, chosen)
        relaxed_any = relaxed_any or relaxed
        jobs.append(_GroupJob(
            group_id=group.id,
            text=build_group_score_text(lines_of.get(group.id, []), bundle.output_lang),
            allowed=allowed,
            prev_target=find_prev_target(group.id, by_document.get(group.document_id, []), rows_by_source),
        ))
    jobs = await _lift_prev_targets(session, bundle.id, jobs, cached.index)
    found = await asyncio.to_thread(_rank_jobs, jobs, cached.index, limit)
    return _Ranked(
        jobs=jobs, found=found, relaxed=relaxed_any, document_of={group.id: group.document_id for group in picked},
        lines_of=lines_of, rows_by_source=rows_by_source, cached=cached,
    )


# --- AI 보조 순위의 입력 (N12-R3) ---


@dataclass(frozen=True)
class RankInput:
    """묶음 하나를 AI에 묻는 재료 — 후보는 글자 겹침 위 AI_CANDIDATE_LIMIT개, 예시는 비슷한 확정 매핑(자기 답 뺌), 해시는 셋을 함께."""

    group_id: int
    document_id: int
    lang: str
    score_text: str
    prompt_text: str  # 프롬프트에 싣는 묶음 글 — 보이는 내용 줄을 번호째 이은 것
    text_found: list[tuple[int, tuple[str, ...]]]
    examples: list[Example]
    input_hash: str
    is_unassigned: bool  # 묶음 머리에도 그 안 줄에도 사람이 확정한 대상이 없다 — 보낸 묶음(배정 · Split · Partial)은 AI에 묻지 않는다

    @property
    def should_ask(self) -> bool:
        """AI에 물을 묶음 — 미배정이고, 내용 글과 글자 겹침 후보가 있다(후보가 없으면 고를 것이 없다)."""
        return self.is_unassigned and bool(self.score_text) and bool(self.text_found)


def _is_unassigned(group_id: int, document_id: int, lines: Sequence[Any], rows_by_source: dict[SourceKey, list[MappingRow]]) -> bool:
    """묶음 머리(묶음 · 문서 행)에도 그 안 줄 자신의 행에도 확정이 없다 — 화면이 보낸 것으로 치는 Split · Partial도 빼려고 줄까지 본다."""
    if resolve_targets(SourceRef(line_id=None, group_id=group_id, document_id=document_id), rows_by_source):
        return False
    return not any(rows_by_source.get((SOURCE_LINE, line.id)) for line in lines)


async def _build_rank_inputs(
    session: AsyncSession, bundle: Bundle, ranked: _Ranked, *, wait_for_examples: bool, exclude_bundle: bool = False
) -> list[RankInput]:
    """묶음마다 AI 입력 — 예시는 그 묶음 자신의 확정을 빼고 찾는다. exclude_bundle이면 묶음째 뺀다(N13 점검 — 자기 답 보기 금지)."""
    return (await _build_rank_inputs_checked(session, bundle, ranked, wait_for_examples=wait_for_examples, exclude_bundle=exclude_bundle))[0]


async def _build_rank_inputs_checked(
    session: AsyncSession, bundle: Bundle, ranked: _Ranked, *, wait_for_examples: bool, exclude_bundle: bool = False
) -> tuple[list[RankInput], bool]:
    """_build_rank_inputs와 같고, 낡은 예시 색인으로 지은 입력(해시가 믿을 수 없다)인지를 함께 돌려준다."""
    index, examples_stale = await load_example_index_checked(session, wait=wait_for_examples)
    inputs = []
    for job, found in zip(ranked.jobs, ranked.found, strict=True):
        lines = ranked.lines_of.get(job.group_id, [])
        lang = pick_group_lang(lines, bundle.output_lang)
        examples = (
            find_examples(index, job.text, lang, exclude_bundle_id=bundle.id)
            if exclude_bundle
            else find_examples(index, job.text, lang, exclude_group_id=job.group_id)
        )
        candidates = [(node_id, ranked.cached.text_hashes.get(node_id, "")) for node_id, _ in found]
        document_id = ranked.document_of[job.group_id]
        inputs.append(RankInput(
            group_id=job.group_id, document_id=document_id, lang=lang, score_text=job.text,
            prompt_text=" ".join(line.text for line, _ in pick_visible_lines(lines, bundle.output_lang) if is_content_line(line)),
            text_found=found, examples=examples,
            input_hash=compute_input_hash(job.text, candidates, [example.content for example in examples]),
            is_unassigned=_is_unassigned(job.group_id, document_id, lines, ranked.rows_by_source),
        ))
    return inputs, examples_stale


async def load_rank_inputs(
    session: AsyncSession, bundle: Bundle, group_ids: Collection[int], tobe_doc_ids: Collection[int]
) -> list[RankInput]:
    """AI 작업(section_rank)이 읽는 입력 — 추천 요청이 해시를 견줄 때와 같은 길이다(같은 묶음 · 같은 거름이면 같은 해시).
    작업은 뒤에서 도니 예시 색인이 낡았으면 다시 지을 때까지 기다린다(추천 요청은 기다리지 않는다)."""
    ranked = await _rank_groups(session, bundle, group_ids, tobe_doc_ids, AI_CANDIDATE_LIMIT)
    return await _build_rank_inputs(session, bundle, ranked, wait_for_examples=True)


# --- 추천 (N8-R6 · N12-R6 · R7) ---


async def _load_suggestions(session: AsyncSession, group_ids: Collection[int]) -> dict[int, AiSuggestion]:
    if not group_ids:
        return {}
    found = await session.scalars(select(AiSuggestion).where(AiSuggestion.group_id.in_(list(group_ids))))
    return {suggestion.group_id: suggestion for suggestion in found}


_SCHEDULE_LOCKS: "weakref.WeakValueDictionary[int, asyncio.Lock]" = weakref.WeakValueDictionary()


def _get_schedule_lock(bundle_id: int) -> asyncio.Lock:
    """묶음(Bundle)마다 하나인 작업 쌓기 잠금 — 쓰는 요청이 없으면 약한 참조라 사라진다."""
    lock = _SCHEDULE_LOCKS.get(bundle_id)
    if lock is None:
        lock = _SCHEDULE_LOCKS[bundle_id] = asyncio.Lock()
    return lock


async def _schedule_ai(
    session: AsyncSession, bundle: Bundle, inputs: Sequence[RankInput], ready: Collection[int], *,
    login_id: str, focus_group_id: int | None, tobe_doc_ids: Collection[int],
) -> tuple[AiState, frozenset[int]]:
    """맞는 제안이 없는 미배정 묶음(글자 겹침 후보가 있는 것)을 작업으로 쌓고 응답의 ai.state와 AI 순위를 기다리는 묶음(이번에 쌓았거나
    대기 · 실행 중 — 최근에 실패한 묶음은 기다리지 않는다)을 정한다(N12-R6 · P4).

    대기 · 실행 중인 묶음은 다시 쌓지 않고, 마지막 작업이 실패한 묶음은 AI_FAILED_RETRY_SECONDS가 지나야 다시 쌓는다. 사람이 고른
    묶음(focus)이 든 덩이를 사람 순위로, 나머지는 미리 돌리기 순위로 쌓고, 이미 미리 돌리기로 줄 선 focus는 순위를 올린다.
    """
    wanted = [item for item in inputs if item.group_id not in ready and item.should_ask]
    if not wanted:
        return "ready", frozenset()
    # 읽기(대기 · 실행 중인 작업)부터 커밋까지 묶음마다 하나씩 — 같은 묶음의 요청 둘이 "작업 없음"을 함께 읽고 둘 다 쌓지 않게(단일 워커라 프로세스 안 잠금이면 된다)
    async with _get_schedule_lock(bundle.id):
        job_state = await load_group_job_state(
            session, bundle.id, AI_KIND_SECTION_RANK, [item.group_id for item in wanted],
            failed_since=now() - timedelta(seconds=AI_FAILED_RETRY_SECONDS),
        )
        failed = job_state.recently_failed
        to_queue = [item.group_id for item in wanted if item.group_id not in job_state.active and item.group_id not in failed]
        if focus_group_id is not None and focus_group_id in job_state.queued_background:
            await promote_jobs(session, [job_state.queued_background[focus_group_id]])
        if to_queue:
            at = to_queue.index(focus_group_id) if focus_group_id in to_queue else None
            first = to_queue[at:at + GROUPS_PER_JOB] if at is not None else []
            rest = [group_id for group_id in to_queue if group_id not in first]
            enqueue_group_jobs(
                session, bundle_id=bundle.id, kind=AI_KIND_SECTION_RANK, requested_by=login_id, first=first, rest=rest,
                payload={"tobe_doc_ids": sorted(tobe_doc_ids)},
            )
        await session.commit()  # 잠금 안에서 커밋해야 다음 요청이 쌓인 작업을 본다(쓴 것은 작업 행뿐 — 라우터의 커밋은 빈 커밋이 된다)
        waiting = frozenset(to_queue) | frozenset(item.group_id for item in wanted if item.group_id in job_state.active)
        if waiting:
            return "pending", waiting
        return ("failed" if failed else "ready"), frozenset()


async def recommend_sections(session: AsyncSession, bundle: Bundle, body: RecommendIn, *, login_id: str) -> RecommendationsOut:
    """묶음마다 후보 셋 — 이 묶음의 읽힌 As-is 문서 것이 아닌 묶음 id는 응답에서 빠진다(손질로 지워진 묶음을 화면이 아직 들고 있을 수 있다).

    사람이 고른 To-be 문서(tobe_doc_ids) 가운데 이 묶음 것만 거름으로 쓴다 — 비면 거르지 않는다. AI가 켜져 있으면 맞는 제안을 합치고
    없는 묶음은 작업으로 쌓는다(쓰기는 작업 행뿐 — 쌓을 때는 묶음 잠금 안에서 커밋한다). AI가 꺼지거나 실패해도 글자 겹침 후보는 그대로다(G16).
    """
    if not is_section_rank_on():
        ranked = await _rank_groups(session, bundle, body.group_ids, body.tobe_doc_ids, RECOMMEND_LIMIT)
        return RecommendationsOut(
            items=[
                RecommendItemOut(
                    group_id=job.group_id,
                    candidates=[CandidateOut(node_id=node_id, basis=list(basis)) for node_id, basis in found],
                )
                for job, found in zip(ranked.jobs, ranked.found, strict=True)
            ],
            axis_relaxed=ranked.relaxed,
            ai=AiStateOut(state="off"),
        )
    ranked = await _rank_groups(session, bundle, body.group_ids, body.tobe_doc_ids, AI_CANDIDATE_LIMIT)
    # 예시 색인이 저장으로 낡았으면 지난 색인으로 답하고 뒤에서 다시 짓는다 — 추천은 예시 짓기를 기다리지 않는다(G16)
    inputs, examples_stale = await _build_rank_inputs_checked(session, bundle, ranked, wait_for_examples=False)
    if examples_stale and any(item.should_ask for item in inputs):
        # 낡은 색인으로 낸 해시는 작업이 새 색인으로 낼 해시와 달라 맞는 제안도 안 맞아 보인다 — 저장 직후 화면은 곧바로 다시 묻고 타이머가
        # 없으니 여기서 다시 지을 때까지(약 1초) 기다려 새 해시로 쌓는다. 묶음 잠금 밖이고, 지금 요청의 세션은 짓기에 쓰이지 않는다.
        # 다시 짓기가 실패했으면 색인이 그대로 낡아, 낡은 해시로라도 쌓는다(멈추지 않는다)
        await wait_for_rebuild()
        inputs, examples_stale = await _build_rank_inputs_checked(session, bundle, ranked, wait_for_examples=False)
    suggestions = await _load_suggestions(session, [item.group_id for item in inputs])
    merged = []
    ready: set[int] = set()
    for item in inputs:
        suggestion = suggestions.get(item.group_id)
        matched = suggestion is not None and suggestion.input_hash == item.input_hash
        if matched:
            ready.add(item.group_id)
        found = merge_ai_candidates(item.text_found, suggestion.ranking if matched else ())
        merged.append((item.group_id, found, bool(matched and suggestion.deleted_likely)))
    state, waiting = await _schedule_ai(
        session, bundle, inputs, ready, login_id=login_id, focus_group_id=body.focus_group_id, tobe_doc_ids=body.tobe_doc_ids,
    )
    items = [
        RecommendItemOut(
            group_id=group_id,
            candidates=[CandidateOut(node_id=node_id, basis=list(basis)) for node_id, basis in found],
            deleted_hint=deleted_hint,
            ai_pending=group_id in waiting,
        )
        for group_id, found, deleted_hint in merged
    ]
    return RecommendationsOut(items=items, axis_relaxed=ranked.relaxed, ai=AiStateOut(state=state))


# --- 점검 (N8-R9) ---


@dataclass(frozen=True)
class ParentView:
    id: int
    parent_id: int | None
    level: str
    is_section: bool


def find_answer_section(node_id: int, nodes: dict[int, ParentView]) -> int | None:
    """정답 마디의 섹션 — find_section_node(줄 마디면 위 섹션). 위에 섹션이 없으면(단계가 있는 Chapter의 Key Point 줄) Chapter로 올린다.
    점검(evaluate_bundle)과 씨앗 가져오기(seeds — 정답표 줄 글자를 섹션으로 올림)가 함께 쓴다(G15)."""
    node = nodes.get(node_id)
    if node is None:
        return None

    def get_parent(item: ParentView) -> ParentView | None:
        return nodes.get(item.parent_id) if item.parent_id is not None else None

    section = find_section_node(node, get_parent)
    if section is not None:
        return section.id
    current: ParentView | None = node
    while current is not None and current.level != LEVEL_CHAPTER:
        current = get_parent(current)
    return current.id if current is not None else node.id


async def _load_node_views(session: AsyncSession, bundle_id: int) -> tuple[dict[int, ParentView], dict[int, int]]:
    """그 묶음의 산 To-be 마디 — (마디 → ParentView, 마디 → To-be 문서). 섹션 올리기(find_answer_section)의 재료."""
    node_rows = (await session.execute(
        select_live_nodes(TobeNode.id, TobeNode.parent_id, TobeNode.level, TobeNode.is_section, TobeNode.document_id)
        .join(Document, Document.id == TobeNode.document_id)
        .where(Document.bundle_id == bundle_id)
    )).all()
    nodes = {row.id: ParentView(row.id, row.parent_id, row.level, row.is_section) for row in node_rows}
    return nodes, {row.id: row.document_id for row in node_rows}


async def _load_parent_views(session: AsyncSession, bundle_id: int) -> dict[int, ParentView]:
    return (await _load_node_views(session, bundle_id))[0]


async def _load_eval_answers(session: AsyncSession, bundle: Bundle) -> tuple[dict[int, set[int]], dict[int, int]]:
    """점검의 정답 — (번호 묶음 → 정답 섹션 id들, 마디 → To-be 문서). 정답은 묶음 머리의 확정 대상(묶음 · 문서 행) 가운데 마디인 것을
    섹션으로 올린 것(find_answer_section)이다. 내용 줄이 없는 묶음과 Deleted · N/A뿐인 묶음은 없다."""
    picked, _ = await _load_groups(session, bundle.id, None)
    rows_by_source = await _load_mapping_rows(session, bundle.id)
    nodes, doc_of = await _load_node_views(session, bundle.id)
    answers: dict[int, set[int]] = {}
    for group in picked:
        if group.n_content_lines == 0:
            continue
        targets = resolve_targets(SourceRef(line_id=None, group_id=group.id, document_id=group.document_id), rows_by_source)
        sections = {
            found
            for target in targets
            if target.kind == TARGET_NODE and target.node_id is not None
            and (found := find_answer_section(target.node_id, nodes)) is not None
        }
        if sections:
            answers[group.id] = sections
    return answers, doc_of


async def list_eval_groups(session: AsyncSession, bundle_id: int) -> list[int]:
    """점검이 세는 번호 묶음(정답이 있는 묶음) id — 차례대로."""
    bundle = await session.get(Bundle, bundle_id)
    if bundle is None:
        raise ValueError(f"bundle {bundle_id} not found")
    answers, _ = await _load_eval_answers(session, bundle)
    return sorted(answers)


async def load_eval_rank_inputs(session: AsyncSession, bundle: Bundle, group_ids: Collection[int]) -> list[RankInput]:
    """추천 점검의 AI 칸(N13 rank_eval)이 읽는 입력 — 점검의 글자 겹침과 같은 후보 길(사람의 문서 거름 없음, 앞 묶음 가산은 지금 확정)에
    후보 위 AI_CANDIDATE_LIMIT개, 예시는 그 묶음 것을 묶음째 뺀다(exclude_bundle_id). 작업은 뒤에서 도니 예시 색인을 기다린다."""
    ranked = await _rank_groups(session, bundle, group_ids, (), AI_CANDIDATE_LIMIT)
    return await _build_rank_inputs(session, bundle, ranked, wait_for_examples=True, exclude_bundle=True)


async def evaluate_bundle(
    session: AsyncSession,
    bundle_id: int,
    *,
    use_ai: bool = False,
    group_ids: Collection[int] | None = None,
    ai_rankings: ReadMapping[int, Sequence[int]] | None = None,
) -> dict[str, int]:
    """확정 매핑이 있는 묶음을 다시 돌려 맞음 수를 센다 — {top1, top3, doc1, n}. 계산만 하고 쓰지 않는다(숫자는 N13 eval_runs가 쓴다).

    정답은 _load_eval_answers. 앞 묶음 가산은 정답의 앞 묶음 확정을 쓴다(사람이 차례로 확정했다고 친다 — 지금 DB의 매핑 그대로). 사람의
    문서 거름은 없다. group_ids를 주면 그 묶음만 센다(AI 칸의 표본 · 작업 덩이). use_ai면 ai_rankings(묶음 → AI가 낸 마디 id 순위,
    rank_eval 작업이 사내 모델에 물어 받은 것)를 글자 겹침 후보 위 AI_CANDIDATE_LIMIT개와 합쳐(merge_ai_candidates — 화면 추천과 같은
    합치기) 센다. AI 호출은 여기서 하지 않는다 — 호출 동안 DB 연결을 잡지 않게 작업(ai.rank_eval_job)이 한다.
    """
    if use_ai and ai_rankings is None:
        raise ValueError("use_ai needs ai_rankings from a rank_eval job")
    bundle = await session.get(Bundle, bundle_id)
    if bundle is None:
        raise ValueError(f"bundle {bundle_id} not found")
    answers, doc_of = await _load_eval_answers(session, bundle)
    wanted = set(answers) if group_ids is None else set(answers) & set(group_ids)
    if not wanted:
        return {"top1": 0, "top3": 0, "doc1": 0, "n": 0}
    ranked = await _rank_groups(session, bundle, wanted, (), AI_CANDIDATE_LIMIT if use_ai else RECOMMEND_LIMIT)
    top1 = top3 = doc1 = 0
    for job, found in zip(ranked.jobs, ranked.found, strict=True):
        if use_ai and ai_rankings is not None:
            found = merge_ai_candidates(found, ai_rankings.get(job.group_id, ()))
        sections = answers[job.group_id]
        ids = [node_id for node_id, _ in found[:RECOMMEND_LIMIT]]
        if ids and ids[0] in sections:
            top1 += 1
        if any(node_id in sections for node_id in ids):
            top3 += 1
        if ids and doc_of.get(ids[0]) in {doc_of.get(section) for section in sections}:
            doc1 += 1
    return {"top1": top1, "top3": top3, "doc1": doc1, "n": len(ranked.jobs)}
