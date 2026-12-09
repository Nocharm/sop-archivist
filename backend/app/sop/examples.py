"""매핑 예시(N12-R1 · R2) — 확정 매핑을 AI 순위의 본보기(few-shot) 글로 남기고(refresh_examples), 비슷한 예시를 찾는다
(find_examples). 예시는 사내 모델에만 가고 화면 · 로그에는 나가지 않는다(D5 · G10).

- 새로 고침은 매핑을 바꾸는 쓰기(저장 · 되돌리기 · 대상 지우기)와 같은 트랜잭션에서 바뀐 번호 묶음만 지우고 다시 쓴다. 묶음 상태는
  mapping_rules.read_group_state 하나로 정한다(G15): assigned면 대상마다 한 행(묶음 글 전체), split이면 대상마다 그 대상으로 간
  줄로 만든 글 한 행, unassigned · partial · empty는 행이 없다. 매핑에는 사람의 저장만 있으니(G9) 예시도 사람이 확정한 것뿐이다.
- 묶음 쪽 글은 섹션 추천의 묶음 점수 글(section_rank.build_group_score_text), To-be 쪽 라벨은 Excel Step No.
  (export_rows.format_step_no)를 쓴다 — 둘째 구현을 두지 않는다.
- 찾기는 섹션 추천과 같은 글자 3-gram TF-IDF 코사인(section_rank.build_section_index · score_sections)이다. 색인은 프로세스 메모리에
  두고(단일 워커) 열쇠 (max(id), 행 수)가 바뀌면 다시 짓는다 — 추천 요청은 지난 색인으로 답하고 뒤에서 짓는다. 점수는 이 모듈 밖으로
  나가지 않는다.
"""

import asyncio
import logging
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.sop.asis_groups import OTHER_LANG, is_content_line, pick_visible_lines
from app.sop.constants import ASIS_SIDE, EXAMPLE_SOURCE_BUNDLE, EXAMPLE_SOURCE_SEED, TARGET_NODE
from app.sop.export_rows import format_step_no
from app.sop.mapping_rules import (
    STATE_ASSIGNED,
    STATE_SPLIT,
    SourceRef,
    Target,
    index_rows,
    read_group_state,
    resolve_targets,
)
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Mapping, MappingExample, TobeLine, TobeNode
from app.sop.tobe_live import select_live_nodes, select_merged_titles
from app.sop.section_rank import SectionEntry, SectionIndex, build_group_score_text, build_section_index, score_sections
from app.sop.tobe_tree import build_section_text, list_section_nodes, pick_text_lang

logger = logging.getLogger(__name__)

READY_STATUS = "ready"
EXAMPLE_TEXT_MAX = 1000  # 예시 묶음 글(asis_text) 상한(자)
EXAMPLE_HEAD_MAX = 300  # 예시 To-be 섹션 첫 줄들(tobe_head) 상한(자)
EXAMPLE_K = 4  # 묶음 하나에 붙이는 예시 수 — 늘리면 프롬프트가 묶음마다 그만큼 길어진다
_CHUNK = 500  # IN 목록 한 번의 id 수 — sqlite 매개변수 상한(999) 아래


def _iter_chunks(ids: Sequence[int]) -> Iterable[list[int]]:
    for start in range(0, len(ids), _CHUNK):
        yield list(ids[start:start + _CHUNK])


def pick_group_lang(lines: Sequence[Any], output_lang: str) -> str:
    """묶음이 보이는 언어 — 출력 언어 줄이 없어 다른 언어 줄을 보이면(pick_visible_lines의 lang_fallback) 그 언어."""
    return OTHER_LANG[output_lang] if any(fallback for _, fallback in pick_visible_lines(lines, output_lang)) else output_lang


# --- To-be 마디 요약 (예시 · AI 후보가 함께 쓴다) ---


@dataclass(frozen=True)
class NodeBrief:
    """To-be 마디 하나를 글로 — 문서 종류 · 문서 번호 · Step No. 꼴 라벨 · 제목 · 섹션 글의 첫 줄들(head_chars 상한)."""

    node_id: int
    doc_kind: str
    doc_no: str
    label: str
    title: str
    head: str


@dataclass(frozen=True)
class _TreeNode:
    id: int
    document_id: int
    parent_id: int | None
    level: str
    number_parts: list[Any]
    label: str
    is_section: bool
    title_ko: str
    title_en: str


@dataclass(frozen=True)
class _TreeLine:
    lang: str
    order_index: int
    text: str


async def load_node_briefs(session: AsyncSession, node_ids: Collection[int], lang: str, head_chars: int) -> dict[int, NodeBrief]:
    """마디들의 요약 — 라벨은 export_rows.format_step_no, 첫 줄들은 tobe_tree.build_section_text(그 언어가 없으면 다른 언어)."""
    wanted = sorted(set(node_ids))
    if not wanted:
        return {}
    doc_rows = (await session.execute(
        select_live_nodes(TobeNode.document_id, Document.kind, Document.doc_no)
        .join(Document, Document.id == TobeNode.document_id)
        .where(TobeNode.id.in_(wanted))
        .distinct()
    )).all()
    docs = {row.document_id: (row.kind, row.doc_no) for row in doc_rows}
    if not docs:
        return {}
    nodes = {
        row.id: _TreeNode(*row)
        for row in await session.execute(
            select_live_nodes(
                TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.level, TobeNode.number_parts, TobeNode.label,
                TobeNode.is_section, TobeNode.title_ko, TobeNode.title_en,
            )
            .where(TobeNode.document_id.in_(list(docs)))
            .order_by(TobeNode.document_id, TobeNode.order_index)
        )
    }
    children: dict[int, list[_TreeNode]] = {}
    for node in nodes.values():
        if node.parent_id is not None:
            children.setdefault(node.parent_id, []).append(node)

    def get_children(node: _TreeNode) -> list[_TreeNode]:
        return children.get(node.id, [])

    def get_parent(node: _TreeNode) -> _TreeNode | None:
        return nodes.get(node.parent_id) if node.parent_id is not None else None

    targets = [nodes[node_id] for node_id in wanted if node_id in nodes]
    spans = {node.id: list_section_nodes(node, get_children) for node in targets}
    span_ids = sorted({member.id for members in spans.values() for member in members})
    lines_of: dict[int, list[_TreeLine]] = {}
    for chunk in _iter_chunks(span_ids):
        for row in await session.execute(
            select(TobeLine.node_id, TobeLine.lang, TobeLine.order_index, TobeLine.text).where(TobeLine.node_id.in_(chunk))
        ):
            lines_of.setdefault(row.node_id, []).append(_TreeLine(row.lang, row.order_index, row.text))

    def get_lines(node: _TreeNode) -> list[_TreeLine]:
        return lines_of.get(node.id, [])

    merged = await select_merged_titles(session, list(docs))  # 합친 섹션의 제목도 첫 줄들에 든다(1차 C4)
    briefs = {}
    for node in targets:
        # 언어는 저장된 줄로만 고르고(pick_text_lang — 합친 제목은 보지 않는다) 그 언어의 제목을 더한다
        shown = pick_text_lang(build_section_text(node, None, get_children, get_lines), lang)
        lines = build_section_text(node, shown, get_children, get_lines, merged_titles=merged)
        title = (node.title_ko if lang == "ko" else node.title_en) or (node.title_en if lang == "ko" else node.title_ko)
        kind, doc_no = docs[node.document_id]
        briefs[node.id] = NodeBrief(
            node_id=node.id, doc_kind=kind, doc_no=doc_no, label=format_step_no(node, get_parent), title=title,
            head=" ".join(line.text for line in lines)[:head_chars],
        )
    return briefs


# --- 새로 고침 (N12-R1) ---


@dataclass(frozen=True)
class _ExamplePlan:
    group_id: int
    lang: str
    text: str
    target: Target


def _plan_group_examples(group_id: int, document_id: int, lines: Sequence[Any], by_source: Any, output_lang: str) -> list[_ExamplePlan]:
    """묶음 하나의 예시 — assigned면 대상마다 묶음 글 전체, split이면 대상마다 그 대상으로 간 줄의 글. 그 밖의 상태는 없다."""
    content = [line for line, _ in pick_visible_lines(lines, output_lang) if is_content_line(line)]
    if not content:
        return []
    per_line = [resolve_targets(SourceRef(line_id=line.id, group_id=group_id, document_id=document_id), by_source) for line in content]
    state = read_group_state(per_line)
    lang = pick_group_lang(lines, output_lang)
    if state == STATE_ASSIGNED:
        text = build_group_score_text(lines, output_lang)[:EXAMPLE_TEXT_MAX]  # 섹션 추천이 견주는 글과 같다
        return [_ExamplePlan(group_id, lang, text, target) for target in per_line[0]] if text else []
    if state != STATE_SPLIT:
        return []
    plans: list[_ExamplePlan] = []
    seen: set[tuple[str, int | None]] = set()
    for targets in per_line:
        for target in targets:
            key = (target.kind, target.node_id)
            if key in seen:
                continue
            seen.add(key)
            went = [line for line, found in zip(content, per_line, strict=True) if any((t.kind, t.node_id) == key for t in found)]
            text = build_group_score_text(went, output_lang)[:EXAMPLE_TEXT_MAX]
            if text:
                plans.append(_ExamplePlan(group_id, lang, text, target))
    return plans


def _read_example_key(row: MappingExample) -> tuple[object, ...]:
    """예시 행의 내용 — 같은 내용이면 행(과 id)을 그대로 둔다."""
    return (
        row.group_id, row.source, row.lang, row.asis_text, row.target_kind, row.tobe_kind, row.tobe_label, row.tobe_title,
        row.tobe_head,
    )


async def _plan_rows(session: AsyncSession, bundle_id: int, ids: Sequence[int]) -> list[MappingExample]:
    """그 묶음들의 지금 매핑으로 지을 예시 행(아직 세션에 넣지 않는다). 지금 없는 묶음 · 묶음 밖 묶음은 행이 없다."""
    bundle = (await session.execute(select(Bundle.output_lang, Bundle.is_seed).where(Bundle.id == bundle_id))).one_or_none()
    if bundle is None:
        return []
    groups = []
    for chunk in _iter_chunks(ids):
        groups.extend((await session.execute(
            select(AsisGroup.id, AsisGroup.document_id)
            .join(Document, Document.id == AsisGroup.document_id)
            .where(
                AsisGroup.id.in_(chunk), Document.bundle_id == bundle_id, Document.side == ASIS_SIDE,
                Document.status == READY_STATUS,
            )
        )).all())
    if not groups:
        return []
    by_source = index_rows((await session.execute(
        select(Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_node_id, Mapping.position)
        .where(Mapping.bundle_id == bundle_id)
    )).all())
    lines_of: dict[int, list[Any]] = {}
    for chunk in _iter_chunks([group.id for group in groups]):
        for line in await session.execute(
            select(AsisLine.id, AsisLine.group_id, AsisLine.kind, AsisLine.lang, AsisLine.text, AsisLine.is_noise, AsisLine.number_hidden_len)
            .where(AsisLine.group_id.in_(chunk))
            .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
        ):
            lines_of.setdefault(line.group_id, []).append(line)
    plans = [
        plan
        for group in groups
        for plan in _plan_group_examples(group.id, group.document_id, lines_of.get(group.id, []), by_source, bundle.output_lang)
    ]
    briefs = await load_node_briefs(
        session, {plan.target.node_id for plan in plans if plan.target.node_id is not None}, bundle.output_lang, EXAMPLE_HEAD_MAX
    )
    source = EXAMPLE_SOURCE_SEED if bundle.is_seed else EXAMPLE_SOURCE_BUNDLE
    rows = []
    for plan in plans:
        brief = briefs.get(plan.target.node_id) if plan.target.kind == TARGET_NODE and plan.target.node_id is not None else None
        if plan.target.kind == TARGET_NODE and brief is None:
            continue  # 마디가 그 사이 지워졌다(문서를 지움) — 매핑도 함께 지워지니 예시를 남기지 않는다
        rows.append(MappingExample(
            source=source, bundle_id=bundle_id, group_id=plan.group_id, lang=plan.lang, asis_text=plan.text,
            target_kind=plan.target.kind, tobe_kind=brief.doc_kind if brief else None, tobe_label=brief.label[:100] if brief else "",
            tobe_title=brief.title[:500] if brief else "", tobe_head=brief.head if brief else "",
        ))
    return rows


async def refresh_examples(session: AsyncSession, bundle_id: int, group_ids: Collection[int]) -> int:
    """그 번호 묶음들의 예시를 지금 매핑에 맞춘다 — 내용이 그대로인 행은 두고(id도 그대로), 달라진 행만 지우고 더한다. 맞춘 뒤 그
    묶음들의 예시 행 수를 돌려준다. 커밋은 부른 쪽이 한다(그 쓰기와 같은 트랜잭션).

    매핑을 바꾸는 서비스(mappings 저장 · 되돌리기 · As-is 대상 지우기, N16 줄 손질, N13 씨앗 가져오기)가 바뀐 묶음 id로 부른다.
    지금 없는 묶음 id(지워진 묶음)는 예시만 걷힌다. 행을 두는 까닭: 예시 id가 그대로면 색인을 다시 짓지 않고, 그 예시를 본
    AI 제안의 입력 해시도 그대로다(해시는 예시 내용으로 견주지만 색인 열쇠는 id다).
    """
    ids = sorted(set(group_ids))
    if not ids:
        return 0
    existing: dict[tuple[object, ...], list[MappingExample]] = {}
    for chunk in _iter_chunks(ids):
        for row in await session.scalars(
            select(MappingExample).where(MappingExample.bundle_id == bundle_id, MappingExample.group_id.in_(chunk))
        ):
            existing.setdefault(_read_example_key(row), []).append(row)
    planned = await _plan_rows(session, bundle_id, ids)
    fresh = []
    for row in planned:
        same = existing.get(_read_example_key(row))
        if same:
            same.pop()
        else:
            fresh.append(row)
    stale = [row.id for rows in existing.values() for row in rows]
    for chunk in _iter_chunks(stale):
        await session.execute(delete(MappingExample).where(MappingExample.id.in_(chunk)))
    session.add_all(fresh)
    await session.flush()
    return len(planned)


async def refresh_document_examples(
    session: AsyncSession, bundle_id: int, document_id: int, removed_group_ids: Collection[int] = ()
) -> int:
    """As-is 문서 하나를 손질한 뒤(N16 — 나누기 · 붙이기 · 열쇠 · 잡음 · 표 읽기 · 문단 Excel · 되돌리기) 그 문서의 묶음 전부와 사라진 묶음의
    예시를 새로 고친다 — 남은 묶음 · 새 묶음도 글이 바뀌었을 수 있다. 손질과 같은 트랜잭션에서 부른다."""
    group_ids = set(await session.scalars(select(AsisGroup.id).where(AsisGroup.document_id == document_id)))
    return await refresh_examples(session, bundle_id, group_ids | set(removed_group_ids))


async def rebuild_bundle_examples(session: AsyncSession, bundle_id: int) -> int:
    """묶음 하나의 예시를 모두 다시 쓴다 — N12보다 먼저 쌓인 매핑을 위한 한 번 돌리기(scripts/rebuild_examples.py)."""
    await session.execute(delete(MappingExample).where(MappingExample.bundle_id == bundle_id))
    group_ids = list(await session.scalars(
        select(AsisGroup.id).join(Document, Document.id == AsisGroup.document_id).where(Document.bundle_id == bundle_id)
    ))
    return await refresh_examples(session, bundle_id, group_ids)


# --- 찾기 (N12-R2) ---


@dataclass(frozen=True)
class Example:
    """프롬프트에 싣는 예시 하나 — 화면 · 로그에는 나가지 않는다."""

    id: int
    bundle_id: int
    group_id: int
    lang: str
    asis_text: str
    target_kind: str
    tobe_kind: str | None
    tobe_label: str
    tobe_title: str

    @property
    def content(self) -> tuple[str, str, str, str, str]:
        """프롬프트에 실리는 내용 — AI 입력 해시가 id 대신 이것으로 견준다(같은 확정을 새 id로 다시 써도 같은 질문이다)."""
        return (self.asis_text, self.target_kind, self.tobe_kind or "", self.tobe_label, self.tobe_title)


@dataclass(frozen=True)
class ExampleIndex:
    """예시 전부의 색인 — 자리는 examples의 차례(id 차례). key는 (max(id), 행 수)."""

    key: tuple[int, int]
    examples: tuple[Example, ...]
    sections: SectionIndex
    langs: np.ndarray
    group_ids: np.ndarray
    bundle_ids: np.ndarray


def build_example_index(key: tuple[int, int], examples: Sequence[Example]) -> ExampleIndex:
    """예시 글 → 색인(스레드에서) — 섹션 색인과 같은 꼴이라 자리 id에 예시 id를 넣는다."""
    sections = build_section_index([SectionEntry(node_id=example.id, document_id=0, text=example.asis_text) for example in examples])
    return ExampleIndex(
        key=key, examples=tuple(examples), sections=sections,
        langs=np.asarray([example.lang for example in examples], dtype=object),
        group_ids=np.asarray([example.group_id for example in examples], dtype=np.int64),
        bundle_ids=np.asarray([example.bundle_id for example in examples], dtype=np.int64),
    )


_INDEX: ExampleIndex | None = None
_REBUILD: asyncio.Task[None] | None = None
_BUILD_SEQ = 0  # 짓기를 시작한 차례 — 늦게 끝난 옛 짓기가 더 새 색인을 덮지 못하게 한다
_PUBLISHED_SEQ = 0  # 지금 _INDEX를 지은 짓기의 차례


def clear_example_index() -> None:
    """캐시를 비운다 — 시험이 묶음을 지우고 다시 만들 때(sqlite가 id를 다시 쓰면 열쇠가 같아질 수 있다)."""
    global _INDEX, _PUBLISHED_SEQ
    _INDEX = None
    _PUBLISHED_SEQ = _BUILD_SEQ  # 비우기 전에 시작한 짓기가 뒤늦게 옛 색인을 되살리지 않게 한다


async def _read_index_key(session: AsyncSession) -> tuple[int, int]:
    max_id, count = (await session.execute(select(func.max(MappingExample.id), func.count(MappingExample.id)))).one()
    return int(max_id or 0), int(count or 0)


async def _build_index_now(session: AsyncSession, key: tuple[int, int]) -> ExampleIndex:
    global _INDEX, _BUILD_SEQ, _PUBLISHED_SEQ
    _BUILD_SEQ += 1
    seq = _BUILD_SEQ  # 예시를 읽기 전에 차례를 받는다 — 나중에 시작한 짓기는 더 새 행을 읽는다
    examples = [
        Example(*row)
        for row in await session.execute(
            select(
                MappingExample.id, MappingExample.bundle_id, MappingExample.group_id, MappingExample.lang,
                MappingExample.asis_text, MappingExample.target_kind, MappingExample.tobe_kind, MappingExample.tobe_label,
                MappingExample.tobe_title,
            ).order_by(MappingExample.id)
        )
    ]
    built = await asyncio.to_thread(build_example_index, key, examples)
    if seq > _PUBLISHED_SEQ:  # 더 새 짓기가 먼저 끝났으면 이 색인은 낡았다 — 호출한 쪽에는 주되 캐시는 두지 않는다
        _INDEX = built
        _PUBLISHED_SEQ = seq
    return built


async def _rebuild_in_background() -> None:
    """뒤에서 색인을 다시 짓는다 — 자기 짧은 세션으로. 실패하면 지난 색인을 그대로 쓰고 다음 요청이 다시 띄운다."""
    try:
        async with SessionLocal() as session:
            key = await _read_index_key(session)
            if _INDEX is None or _INDEX.key != key:
                await _build_index_now(session, key)
    except Exception as exc:  # noqa: BLE001 -- 뒤 작업이라 올릴 곳이 없다. 메시지에 글이 실릴 수 있어 클래스 이름만 남긴다
        logger.error("example index rebuild failed: error=%s", type(exc).__name__)


def _schedule_rebuild() -> None:
    global _REBUILD
    if _REBUILD is None or _REBUILD.done():
        _REBUILD = asyncio.create_task(_rebuild_in_background())


async def wait_for_rebuild() -> None:
    """뒤에서 짓는 색인을 기다린다 — 시험이 결정적으로 보려고."""
    if _REBUILD is not None:
        await _REBUILD


async def load_example_index_checked(session: AsyncSession, *, wait: bool = False) -> tuple[ExampleIndex, bool]:
    """예시 색인과 그것이 낡았는지 — 열쇠 (max(id), 행 수)가 같으면 캐시를 쓴다.

    열쇠가 바뀌었으면(저장이 예시를 바꿈): wait이면 지금 다시 짓고(AI 작업 — 뒤에서 도니 기다려도 된다), 아니면 지난 색인을 그대로
    돌려주고(낡음 = 참) 뒤에서 다시 짓는다(추천 요청 — 화면이 예시 짓기를 기다리지 않게, 행 5천 개면 약 1초다). 지은 색인이 아직 없으면 지금 짓는다.
    """
    key = await _read_index_key(session)
    current = _INDEX
    if current is not None and current.key == key:
        return current, False
    if wait or current is None:
        return await _build_index_now(session, key), False
    _schedule_rebuild()
    return current, True


async def load_example_index(session: AsyncSession, *, wait: bool = False) -> ExampleIndex:
    return (await load_example_index_checked(session, wait=wait))[0]


def find_examples(
    index: ExampleIndex,
    query_text: str,
    lang: str,
    *,
    k: int = EXAMPLE_K,
    exclude_group_id: int | None = None,
    exclude_bundle_id: int | None = None,
) -> list[Example]:
    """묶음 점수 글에 가장 가까운 예시 위 k개 — 같은 언어를 먼저, 모자라면 다른 언어로 채운다. 겹치는 글자가 없는(0점) 예시는 내지 않는다.

    자기 답 보기 금지: exclude_group_id(그 묶음 자신의 확정)는 뺀다. exclude_bundle_id는 묶음째 뺀다(N13 점검).
    같은 점수는 id 차례(먼저 쓴 예시)다.
    """
    if k <= 0 or not index.examples or not query_text:
        return []
    scores = score_sections(query_text, index.sections)
    keep = scores > 0
    if exclude_group_id is not None:
        keep &= index.group_ids != exclude_group_id
    if exclude_bundle_id is not None:
        keep &= index.bundle_ids != exclude_bundle_id
    same = keep & (index.langs == lang)
    picked: list[int] = []
    for mask in (same, keep & ~same):
        found = np.flatnonzero(mask)
        ordered = found[np.lexsort((found, -scores[found]))]  # 점수 내림차순, 같으면 자리(id) 차례
        picked.extend(int(position) for position in ordered[: k - len(picked)])
        if len(picked) >= k:
            break
    return [index.examples[position] for position in picked]
