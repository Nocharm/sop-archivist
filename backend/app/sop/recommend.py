"""섹션 추천 서비스 — 묶음의 섹션 색인을 프로세스 메모리에 두고(load_section_index), 화면이 보이는 묶음 100개씩 후보 셋을 낸다
(N8-R3 · R6). 점검 함수 evaluate_bundle(N8-R9)도 여기 있다. 쓰기는 하지 않는다 — 사람이 후보를 누르면 매핑 저장 길로 간다(N8-R8).

순위의 계산은 section_rank(순수)가 하고 여기는 읽기와 거름만 한다. 색인 짓기와 순위는 세션 없이 스레드에서 돈다(CPU 일 —
이벤트 루프를 오래 막지 않게). 단일 워커라 공유 캐시가 필요 없다(루트 CLAUDE.md). 점수는 응답과 로그에 싣지 않는다(G8).
"""

import asyncio
import hashlib
from collections import OrderedDict
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.axis import filter_candidates_with_flag
from app.sop.constants import ASIS_SIDE, TARGET_NODE, TOBE_SIDE
from app.sop.mapping_rules import MappingRow, SourceKey, SourceRef, index_rows, resolve_targets
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Extraction, Mapping, TobeLine, TobeNode
from app.sop.section_rank import (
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
from app.sop.tobe_tree import find_section_node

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


class CandidateOut(BaseModel):
    """후보 하나 — 근거 꼬리표만 싣고 점수 · 순위 숫자는 싣지 않는다(N8-AC4). 차례가 순위다."""

    node_id: int
    basis: list[Basis]


class RecommendItemOut(BaseModel):
    group_id: int
    candidates: list[CandidateOut]


class AiStateOut(BaseModel):
    state: AiState  # AI 보조 순위(N12)가 채운다 — 그 전에는 늘 off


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


_INDEX_CACHE: OrderedDict[tuple[int, str], _CachedIndex] = OrderedDict()
_BUILD_LOCKS: dict[tuple[int, str], asyncio.Lock] = {}


def clear_index_cache() -> None:
    """캐시를 비운다 — 시험이 묶음을 지우고 다시 만들 때(묶음 id가 다시 쓰일 수 있다)."""
    _INDEX_CACHE.clear()


async def _read_tobe_hash(session: AsyncSession, bundle_id: int) -> tuple[str, list[int]]:
    """묶음의 읽은 To-be 문서 id(올린 차례)와 그 문서들 · 추출 id 목록의 해시 — 문서가 더해지거나 지워지면 바뀐다."""
    pairs = (await session.execute(
        select(Document.id, Extraction.id)
        .join(Extraction, Extraction.document_id == Document.id, isouter=True)
        .where(Document.bundle_id == bundle_id, Document.side == TOBE_SIDE, Document.status == READY_STATUS)
        .order_by(Document.id, Extraction.id)
    )).all()
    digest = hashlib.sha256(repr([tuple(pair) for pair in pairs]).encode()).hexdigest()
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


def _build_index(nodes: Sequence[_NodeRow], lines_of: dict[int, list[_LineRow]], lang: str) -> SectionIndex:
    """섹션 글 → 색인(스레드에서). 후보는 is_section 마디, 넣는 차례는 문서 차례(올린 차례) → 마디 차례다."""
    children: dict[int, list[_NodeRow]] = {}
    for node in nodes:
        if node.parent_id is not None:
            children.setdefault(node.parent_id, []).append(node)
    entries = [
        SectionEntry(
            node_id=node.id, document_id=node.document_id,
            text=build_section_score_text(
                node, lang, lambda item: children.get(item.id, ()), lambda item: lines_of.get(item.id, ())
            ),
        )
        for node in nodes
        if node.is_section
    ]
    return build_section_index(entries)


async def _load_nodes_in_order(session: AsyncSession, document_ids: Sequence[int]) -> list[_NodeRow]:
    """마디를 문서 차례(올린 차례 = id 차례) → 나무 차례(order_index)로."""
    rows = await session.execute(
        select(
            TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.level, TobeNode.is_section, TobeNode.title_ko,
            TobeNode.title_en,
        )
        .where(TobeNode.document_id.in_(document_ids))
        .order_by(TobeNode.document_id, TobeNode.order_index)
    )
    return [_NodeRow(*row) for row in rows]


async def load_section_index(session: AsyncSession, bundle_id: int, lang: str) -> SectionIndex:
    """묶음의 섹션 색인 — 열쇠 (묶음, 언어, To-be 해시)로 캐시한다. To-be 문서가 더해지거나 지워지면 다음 요청이 다시 짓는다."""
    key = (bundle_id, lang)
    lock = _BUILD_LOCKS.setdefault(key, asyncio.Lock())
    async with lock:  # 화면이 요청 둘을 잇달아 보내도 첫 짓기를 두 번 하지 않는다
        tobe_hash, document_ids = await _read_tobe_hash(session, bundle_id)
        cached = _INDEX_CACHE.get(key)
        if cached is not None and cached.tobe_hash == tobe_hash:
            _INDEX_CACHE.move_to_end(key)
            return cached.index
        nodes = await _load_nodes_in_order(session, document_ids) if document_ids else []
        lines_of: dict[int, list[_LineRow]] = {}
        if nodes:
            for row in await session.execute(
                select(TobeLine.node_id, TobeLine.lang, TobeLine.order_index, TobeLine.text)
                .join(TobeNode, TobeNode.id == TobeLine.node_id)
                .where(TobeNode.document_id.in_(document_ids))
            ):
                lines_of.setdefault(row.node_id, []).append(_LineRow(row.lang, row.order_index, row.text))
        index = await asyncio.to_thread(_build_index, nodes, lines_of, lang)
        _INDEX_CACHE[key] = _CachedIndex(tobe_hash, index)
        _INDEX_CACHE.move_to_end(key)
        while len(_INDEX_CACHE) > INDEX_CACHE_BUNDLES:
            _INDEX_CACHE.popitem(last=False)
        return index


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
        select(AsisLine.group_id, AsisLine.kind, AsisLine.lang, AsisLine.text, AsisLine.is_noise, AsisLine.number_hidden_len)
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


async def recommend_sections(session: AsyncSession, bundle: Bundle, body: RecommendIn) -> RecommendationsOut:
    """묶음마다 후보 셋 — 이 묶음의 읽힌 As-is 문서 것이 아닌 묶음 id는 응답에서 빠진다(손질로 지워진 묶음을 화면이 아직 들고 있을 수 있다).

    사람이 고른 To-be 문서(tobe_doc_ids) 가운데 이 묶음 것만 거름으로 쓴다 — 비면 거르지 않는다.
    """
    index = await load_section_index(session, bundle.id, bundle.output_lang)
    picked, by_document = await _load_groups(session, bundle.id, set(body.group_ids))
    lines_of = await _load_group_lines(session, [group.id for group in picked])
    rows_by_source = await _load_mapping_rows(session, bundle.id)
    asis_axis, tobe_axis = await _load_axis_docs(session, bundle.id)
    # 이 묶음의 읽은 To-be 문서만 거름으로 — 섹션이 없는 문서를 골랐으면 그대로 두어 후보가 없다
    chosen = set(body.tobe_doc_ids) & {doc.id for doc in tobe_axis}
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
    ranked = await asyncio.to_thread(_rank_jobs, jobs, index, RECOMMEND_LIMIT)
    return RecommendationsOut(
        items=[
            RecommendItemOut(
                group_id=job.group_id,
                candidates=[CandidateOut(node_id=node_id, basis=list(basis)) for node_id, basis in found],
            )
            for job, found in zip(jobs, ranked, strict=True)
        ],
        axis_relaxed=relaxed_any,
        ai=AiStateOut(state="off"),
    )


# --- 점검 (N8-R9) ---


@dataclass(frozen=True)
class _ParentView:
    id: int
    parent_id: int | None
    level: str
    is_section: bool


def _find_answer_section(node_id: int, nodes: dict[int, _ParentView]) -> int | None:
    """정답 마디의 섹션 — find_section_node(줄 마디면 위 섹션). 위에 섹션이 없으면(단계가 있는 Chapter의 Key Point 줄) Chapter로 올린다."""
    node = nodes.get(node_id)
    if node is None:
        return None

    def get_parent(item: _ParentView) -> _ParentView | None:
        return nodes.get(item.parent_id) if item.parent_id is not None else None

    section = find_section_node(node, get_parent)
    if section is not None:
        return section.id
    current: _ParentView | None = node
    while current is not None and current.level != LEVEL_CHAPTER:
        current = get_parent(current)
    return current.id if current is not None else node.id


async def evaluate_bundle(session: AsyncSession, bundle_id: int, *, use_ai: bool = False) -> dict[str, int]:
    """확정 매핑이 있는 묶음을 다시 돌려 맞음 수를 센다 — {top1, top3, doc1, n}. 계산만 하고 쓰지 않는다(N13이 쓴다).

    정답은 묶음 머리의 확정 대상(묶음 · 문서 행) 가운데 마디인 것을 섹션으로 올린 것이다. Deleted · N/A뿐인 묶음은 세지 않는다.
    앞 묶음 가산은 정답의 앞 묶음 확정을 쓴다(사람이 차례로 확정했다고 친다 — 지금 DB의 매핑 그대로). 사람의 문서 거름은 없다.
    use_ai는 AI 보조 순위(N12)가 얹히면 쓴다 — 그 전에는 거절한다.
    """
    if use_ai:
        raise ValueError("AI rank is not available yet (N12)")
    bundle = await session.get(Bundle, bundle_id)
    if bundle is None:
        raise ValueError(f"bundle {bundle_id} not found")
    lang = bundle.output_lang
    index = await load_section_index(session, bundle_id, lang)
    picked, by_document = await _load_groups(session, bundle_id, None)
    rows_by_source = await _load_mapping_rows(session, bundle_id)
    answers_of: dict[int, set[int]] = {}
    for group in picked:
        if group.n_content_lines == 0:
            continue
        targets = resolve_targets(SourceRef(line_id=None, group_id=group.id, document_id=group.document_id), rows_by_source)
        node_ids = [target.node_id for target in targets if target.kind == TARGET_NODE and target.node_id is not None]
        if node_ids:
            answers_of[group.id] = set(node_ids)
    node_rows = (await session.execute(
        select(TobeNode.id, TobeNode.parent_id, TobeNode.level, TobeNode.is_section, TobeNode.document_id)
        .join(Document, Document.id == TobeNode.document_id)
        .where(Document.bundle_id == bundle_id)
    )).all()
    nodes = {row.id: _ParentView(row.id, row.parent_id, row.level, row.is_section) for row in node_rows}
    doc_of = {row.id: row.document_id for row in node_rows}
    lines_of = await _load_group_lines(session, list(answers_of))
    asis_axis, tobe_axis = await _load_axis_docs(session, bundle_id)
    jobs, expected = [], []
    for group in picked:
        if group.id not in answers_of:
            continue
        sections = {found for node_id in answers_of[group.id] if (found := _find_answer_section(node_id, nodes)) is not None}
        allowed, _ = pick_allowed_docs(asis_axis[group.document_id], tobe_axis, ())
        jobs.append(_GroupJob(
            group_id=group.id,
            text=build_group_score_text(lines_of.get(group.id, []), lang),
            allowed=allowed,
            prev_target=find_prev_target(group.id, by_document.get(group.document_id, []), rows_by_source),
        ))
        expected.append(sections)
    ranked = await asyncio.to_thread(_rank_jobs, jobs, index, RECOMMEND_LIMIT)
    top1 = top3 = doc1 = 0
    for sections, found in zip(expected, ranked, strict=True):
        ids = [node_id for node_id, _ in found]
        if ids and ids[0] in sections:
            top1 += 1
        if any(node_id in sections for node_id in ids):
            top3 += 1
        if ids and doc_of.get(ids[0]) in {doc_of.get(section) for section in sections}:
            doc1 += 1
    return {"top1": top1, "top3": top3, "doc1": doc1, "n": len(jobs)}

