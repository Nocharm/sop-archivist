"""매핑 예시(N12-R1 · R2) — 확정 매핑을 AI 순위의 본보기(few-shot) 글로 남기고(refresh_examples), 비슷한 예시를 찾는다
(find_examples). 예시는 사내 모델에만 가고 화면 · 로그에는 나가지 않는다(D5 · G10).

- 새로 고침은 매핑을 바꾸는 쓰기(저장 · 되돌리기 · 대상 지우기)와 같은 트랜잭션에서 바뀐 As-is 문단만 지우고 다시 쓴다. 문단 상태는
  mapping_rules.read_paragraph_state 하나로 정한다(G15): assigned면 대상마다 한 행(문단 글 전체), split이면 대상마다 그 대상으로 간
  줄로 만든 글 한 행, unassigned · partial · empty는 행이 없다. 매핑에는 사람의 저장만 있으니(G9) 예시도 사람이 확정한 것뿐이다.
- As-is 쪽 글은 문단 추천의 점수 글(section_rank.build_paragraph_score_text), To-be 쪽 라벨은 Excel Step No.
  (export_rows.format_step_no)를 쓴다 — 둘째 구현을 두지 않는다.
- 찾기는 문단 추천과 같은 글자 3-gram TF-IDF 코사인(section_rank.build_section_index · score_sections)이다. 색인은 프로세스 메모리에
  두고(단일 워커) 열쇠 (max(id), 행 수)가 바뀌면 다시 짓는다 — 추천 요청은 지난 색인으로 답하고 뒤에서 짓는다. 점수는 이 모듈 밖으로
  나가지 않는다.
"""

import asyncio
import logging
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass, replace
from typing import Any

import numpy as np
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.sop.constants import ASIS_SIDE, EXAMPLE_SOURCE_BUNDLE, TARGET_LINE, TARGET_PARAGRAPH
from app.sop.export_rows import StepParagraph, format_step_no
from app.sop.mapping_rules import (
    STATE_ASSIGNED,
    STATE_SPLIT,
    SourceRef,
    Target,
    index_rows,
    read_paragraph_state,
    resolve_targets,
)
from app.sop.models import Bundle, DocLine, DocParagraph, Document, Mapping, MappingExample
from app.sop.paragraph_store import load_line_paragraphs
from app.sop.paragraphs import build_paragraph_title, is_content_line, is_object_kind, pick_head_line, read_shown_lang
from app.sop.section_rank import SectionEntry, SectionIndex, build_paragraph_score_text, build_section_index, score_sections
from app.sop.tobe_marks import is_asis_row

logger = logging.getLogger(__name__)

READY_STATUS = "ready"
EXAMPLE_TEXT_MAX = 1000  # 예시 As-is 문단 글(asis_text) 상한(자)
EXAMPLE_HEAD_MAX = 300  # 예시 To-be 문단 첫 줄들(tobe_head) 상한(자)
EXAMPLE_K = 4  # 문단 하나에 붙이는 예시 수 — 늘리면 프롬프트가 문단마다 그만큼 길어진다
_CHUNK = 500  # IN 목록 한 번의 id 수 — sqlite 매개변수 상한(999) 아래


def _iter_chunks(ids: Sequence[int]) -> Iterable[list[int]]:
    for start in range(0, len(ids), _CHUNK):
        yield list(ids[start:start + _CHUNK])


# --- To-be 문단 요약 (예시 · AI 후보가 함께 쓴다) ---


@dataclass(frozen=True)
class ParagraphBrief:
    """To-be 문단 하나를 글로 — 문서 종류 · 문서 번호 · Step No. 꼴 라벨 · 제목(대표 줄 글에서 번호를 뺀 것) · 대표 줄 뒤 보이는 줄들(head_chars 상한)."""

    paragraph_id: int
    doc_kind: str
    doc_no: str
    label: str
    title: str
    head: str


async def load_paragraph_briefs(session: AsyncSession, paragraph_ids: Collection[int], head_chars: int) -> dict[int, ParagraphBrief]:
    """문단들의 요약 — 라벨은 export_rows.format_step_no(같은 문서의 앞 문단들로), 제목은 paragraphs.build_paragraph_title, 첫 줄들은 대표
    줄을 뺀 보이는 내용 줄. 지워진 문단은 결과에 없다."""
    wanted = sorted(set(paragraph_ids))
    if not wanted:
        return {}
    found = {}
    for chunk in _iter_chunks(wanted):
        for row in await session.execute(
            select(DocParagraph.id, DocParagraph.document_id, DocParagraph.label, DocParagraph.label_kind, Document.kind, Document.doc_no)
            .join(Document, Document.id == DocParagraph.document_id)
            .where(DocParagraph.id.in_(chunk))
        ):
            found[row.id] = row
    if not found:
        return {}
    steps: dict[int, list[StepParagraph]] = {}
    places: dict[int, int] = {}
    for row in await session.execute(
        select(
            DocParagraph.id, DocParagraph.document_id, DocParagraph.label, DocParagraph.label_kind, DocParagraph.level, DocParagraph.name,
        )
        .where(DocParagraph.document_id.in_({row.document_id for row in found.values()}))
        .order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
    ):
        document_steps = steps.setdefault(row.document_id, [])
        places[row.id] = len(document_steps)
        document_steps.append(StepParagraph(label=row.label, label_kind=row.label_kind, level=row.level, name=row.name))
    lines_of: dict[int, list[Any]] = {}
    for chunk in _iter_chunks(list(found)):
        for line in await session.execute(
            select(DocLine.paragraph_id, DocLine.kind, DocLine.text, DocLine.hidden, DocLine.number_hidden_len)
            .where(DocLine.paragraph_id.in_(chunk))
            .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
        ):
            lines_of.setdefault(line.paragraph_id, []).append(line)
    briefs = {}
    for paragraph_id, row in found.items():
        lines = lines_of.get(paragraph_id, [])
        head_line = pick_head_line(lines)
        title = build_paragraph_title(head_line, row.label) if head_line is not None else ""
        document_steps = steps[row.document_id]
        at = places[paragraph_id]
        label = format_step_no(replace(document_steps[at], title=title), document_steps[:at])
        briefs[paragraph_id] = ParagraphBrief(
            paragraph_id=paragraph_id, doc_kind=row.kind, doc_no=row.doc_no, label=label, title=title,
            head=" ".join(
                line.text for line in lines
                if line is not head_line and line.text and is_content_line(line, object_paragraph=is_object_kind(row.label_kind))
            )[:head_chars],
        )
    return briefs


# --- 새로 고침 (N12-R1) ---


@dataclass(frozen=True)
class _ExamplePlan:
    paragraph_id: int
    lang: str
    text: str
    target: Target


def _as_paragraph_target(target: Target) -> Target:
    """줄 대상을 그 줄의 문단 대상으로 — 예시는 문단 단위다(줄 단위 매핑 설계 L-others). 같은 문단의 줄들은 한 대상이 된다."""
    if target.kind != TARGET_LINE:
        return target
    return Target(kind=TARGET_PARAGRAPH, paragraph_id=target.paragraph_id, via=target.via, mapping_id=target.mapping_id)


def _dedupe_paragraph_targets(targets: Sequence[Target]) -> list[Target]:
    """문단 대상으로 바꾼 뒤 (종류, 문단)이 같은 것은 처음 하나만 — 같은 문단의 줄 둘 · 문단째와 그 안 줄은 예시 하나다."""
    seen: dict[tuple[str, int | None], Target] = {}
    for target in map(_as_paragraph_target, targets):
        seen.setdefault((target.kind, target.paragraph_id), target)
    return list(seen.values())


def _plan_paragraph_examples(
    paragraph_id: int, document_id: int, lines: Sequence[Any], by_source: Any, output_lang: str, *, object_paragraph: bool,
    line_paragraph: dict[int, int] | None = None,
) -> list[_ExamplePlan]:
    """As-is 문단 하나의 예시 — assigned면 대상마다 문단 글 전체, split이면 대상마다 그 대상으로 간 줄의 글. 그 밖의 상태는 없다."""
    content = [line for line in lines if is_content_line(line, object_paragraph=object_paragraph)]
    if not content:
        return []
    per_line = [
        _dedupe_paragraph_targets(
            resolve_targets(SourceRef(line_id=line.id, paragraph_id=paragraph_id, document_id=document_id), by_source, line_paragraph)
        )
        for line in content
    ]
    state = read_paragraph_state(per_line)
    lang = read_shown_lang(content, output_lang)
    if state == STATE_ASSIGNED:
        text = build_paragraph_score_text(content, object_paragraph=object_paragraph)[:EXAMPLE_TEXT_MAX]  # 문단 추천이 견주는 글과 같다
        return [_ExamplePlan(paragraph_id, lang, text, target) for target in per_line[0]] if text else []
    if state != STATE_SPLIT:
        return []
    plans: list[_ExamplePlan] = []
    seen: set[tuple[str, int | None]] = set()
    for targets in per_line:
        for target in targets:
            key = (target.kind, target.paragraph_id)
            if key in seen:
                continue
            seen.add(key)
            went = [line for line, found in zip(content, per_line, strict=True) if any((t.kind, t.paragraph_id) == key for t in found)]
            text = build_paragraph_score_text(went, object_paragraph=object_paragraph)[:EXAMPLE_TEXT_MAX]
            if text:
                plans.append(_ExamplePlan(paragraph_id, lang, text, target))
    return plans


def _read_example_key(row: MappingExample) -> tuple[object, ...]:
    """예시 행의 내용 — 같은 내용이면 행(과 id)을 그대로 둔다."""
    return (
        row.paragraph_id, row.source, row.lang, row.asis_text, row.target_kind, row.tobe_kind, row.tobe_label, row.tobe_title,
        row.tobe_head,
    )


async def _plan_rows(session: AsyncSession, bundle_id: int, ids: Sequence[int]) -> list[MappingExample]:
    """그 As-is 문단들의 지금 매핑으로 지을 예시 행(아직 세션에 넣지 않는다). 지금 없는 문단 · 묶음 밖 문단은 행이 없다."""
    output_lang = await session.scalar(select(Bundle.output_lang).where(Bundle.id == bundle_id))
    if output_lang is None:
        return []
    paragraphs = []
    for chunk in _iter_chunks(ids):
        paragraphs.extend((await session.execute(
            select(DocParagraph.id, DocParagraph.document_id, DocParagraph.label_kind)
            .join(Document, Document.id == DocParagraph.document_id)
            .where(
                DocParagraph.id.in_(chunk), Document.bundle_id == bundle_id, Document.side == ASIS_SIDE,
                Document.status == READY_STATUS,
            )
        )).all())
    if not paragraphs:
        return []
    mapping_rows = (await session.execute(
        select(
            Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_paragraph_id,
            Mapping.target_line_id, Mapping.position,
        ).where(Mapping.bundle_id == bundle_id, is_asis_row())
    )).all()
    by_source = index_rows(mapping_rows)
    line_paragraph = await load_line_paragraphs(session, (row.target_line_id for row in mapping_rows if row.target_line_id is not None))
    lines_of: dict[int, list[Any]] = {}
    for chunk in _iter_chunks([paragraph.id for paragraph in paragraphs]):
        for line in await session.execute(
            select(DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.lang, DocLine.text, DocLine.hidden, DocLine.number_hidden_len)
            .where(DocLine.paragraph_id.in_(chunk))
            .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
        ):
            lines_of.setdefault(line.paragraph_id, []).append(line)
    plans = [
        plan
        for paragraph in paragraphs
        for plan in _plan_paragraph_examples(
            paragraph.id, paragraph.document_id, lines_of.get(paragraph.id, []), by_source, output_lang,
            object_paragraph=is_object_kind(paragraph.label_kind), line_paragraph=line_paragraph,
        )
    ]
    briefs = await load_paragraph_briefs(
        session, {plan.target.paragraph_id for plan in plans if plan.target.paragraph_id is not None}, EXAMPLE_HEAD_MAX
    )
    rows = []
    for plan in plans:
        is_paragraph = plan.target.kind == TARGET_PARAGRAPH and plan.target.paragraph_id is not None
        brief = briefs.get(plan.target.paragraph_id) if is_paragraph else None
        if plan.target.kind == TARGET_PARAGRAPH and brief is None:
            continue  # To-be 문단이 그 사이 지워졌다(문서를 지움) — 매핑도 함께 지워지니 예시를 남기지 않는다
        rows.append(MappingExample(
            source=EXAMPLE_SOURCE_BUNDLE, bundle_id=bundle_id, paragraph_id=plan.paragraph_id, lang=plan.lang, asis_text=plan.text,
            target_kind=plan.target.kind, tobe_kind=brief.doc_kind if brief else None, tobe_label=brief.label[:100] if brief else "",
            tobe_title=brief.title[:500] if brief else "", tobe_head=brief.head if brief else "",
        ))
    return rows


async def refresh_examples(session: AsyncSession, bundle_id: int, paragraph_ids: Collection[int]) -> int:
    """그 As-is 문단들의 예시를 지금 매핑에 맞춘다 — 내용이 그대로인 행은 두고(id도 그대로), 달라진 행만 지우고 더한다. 맞춘 뒤 그
    문단들의 예시 행 수를 돌려준다. 커밋은 부른 쪽이 한다(그 쓰기와 같은 트랜잭션).

    매핑을 바꾸는 서비스(mappings 저장 · 되돌리기 · 대상 지우기 · 문단 조작)가 바뀐 As-is 문단 id로 부른다.
    지금 없는 문단 id(지워진 문단)는 예시만 걷힌다. 행을 두는 까닭: 예시 id가 그대로면 색인을 다시 짓지 않고, 그 예시를 본
    AI 제안의 입력 해시도 그대로다(해시는 예시 내용으로 견주지만 색인 열쇠는 id다).
    """
    ids = sorted(set(paragraph_ids))
    if not ids:
        return 0
    existing: dict[tuple[object, ...], list[MappingExample]] = {}
    for chunk in _iter_chunks(ids):
        for row in await session.scalars(
            select(MappingExample).where(MappingExample.bundle_id == bundle_id, MappingExample.paragraph_id.in_(chunk))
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
    session: AsyncSession, bundle_id: int, document_id: int, removed_paragraph_ids: Collection[int] = ()
) -> int:
    """As-is 문서 하나를 조작한 뒤(문단 조작 · 줄 손질 · 되돌리기) 그 문서의 문단 전부와 사라진 문단의 예시를 새로 고친다 — 남은 문단 ·
    새 문단도 글이 바뀌었을 수 있다. 조작과 같은 트랜잭션에서 부른다."""
    paragraph_ids = set(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document_id)))
    return await refresh_examples(session, bundle_id, paragraph_ids | set(removed_paragraph_ids))


async def rebuild_bundle_examples(session: AsyncSession, bundle_id: int) -> int:
    """묶음 하나의 예시를 모두 다시 쓴다 — 예시가 없던 때 쌓인 매핑을 위한 한 번 돌리기(scripts/rebuild_examples.py)."""
    await session.execute(delete(MappingExample).where(MappingExample.bundle_id == bundle_id))
    paragraph_ids = list(await session.scalars(
        select(DocParagraph.id).join(Document, Document.id == DocParagraph.document_id).where(Document.bundle_id == bundle_id)
    ))
    return await refresh_examples(session, bundle_id, paragraph_ids)


# --- 찾기 (N12-R2) ---


@dataclass(frozen=True)
class Example:
    """프롬프트에 싣는 예시 하나 — 화면 · 로그에는 나가지 않는다."""

    id: int
    bundle_id: int
    paragraph_id: int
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
    paragraph_ids: np.ndarray
    bundle_ids: np.ndarray


def build_example_index(key: tuple[int, int], examples: Sequence[Example]) -> ExampleIndex:
    """예시 글 → 색인(스레드에서) — 섹션 색인과 같은 꼴이라 자리 id에 예시 id를 넣는다."""
    sections = build_section_index([SectionEntry(id=example.id, document_id=0, text=example.asis_text) for example in examples])
    return ExampleIndex(
        key=key, examples=tuple(examples), sections=sections,
        langs=np.asarray([example.lang for example in examples], dtype=object),
        paragraph_ids=np.asarray([example.paragraph_id for example in examples], dtype=np.int64),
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
                MappingExample.id, MappingExample.bundle_id, MappingExample.paragraph_id, MappingExample.lang,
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
    exclude_paragraph_id: int | None = None,
) -> list[Example]:
    """As-is 문단 점수 글에 가장 가까운 예시 위 k개 — 같은 언어를 먼저, 모자라면 다른 언어로 채운다. 겹치는 글자가 없는(0점) 예시는 내지 않는다.

    자기 답 보기 금지: exclude_paragraph_id(그 문단 자신의 확정)는 뺀다.
    같은 점수는 id 차례(먼저 쓴 예시)다.
    """
    if k <= 0 or not index.examples or not query_text:
        return []
    scores = score_sections(query_text, index.sections)
    keep = scores > 0
    if exclude_paragraph_id is not None:
        keep &= index.paragraph_ids != exclude_paragraph_id
    same = keep & (index.langs == lang)
    picked: list[int] = []
    for mask in (same, keep & ~same):
        found = np.flatnonzero(mask)
        ordered = found[np.lexsort((found, -scores[found]))]  # 점수 내림차순, 같으면 자리(id) 차례
        picked.extend(int(position) for position in ordered[: k - len(picked)])
        if len(picked) >= k:
            break
    return [index.examples[position] for position in picked]
