"""New 문서 구역 숨기기(F9, 공용 계약 C4) — 사람이 숨긴 제목 아래의 단위 · 새 문장을 읽을 때 셈하고, 숨긴 곳에만 이어진 Old 줄을 다시 할 일로 가른다(D10).

숨김은 표시 한 행(`target_hidden_sections`)뿐이다 — 새 문장 · 이음은 지우지 않고 범위도 저장하지 않는다. 숨긴 구역을 빼야 하는 읽기
(추천 후보 · 같은 글 · AI 계획 · 결과물 · 진행 수)는 모두 `load_hidden_target_ids`를 부르고, 범위 규칙을 다시 쓰지 않는다.
저절로 숨긴 줄(잡음 표시)은 새 문장이 없어 여기 들지 않는다. 숨긴 문장으로 잇자는 AI 제안도 행은 그대로 두고 읽을 때 거른다
(`load_unseen_suggestion_ids`).
"""

from collections import defaultdict
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel
from sqlalchemy import ColumnElement, case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.ai.apply import OFFERED_KINDS, find_covering, load_live_suggestions
from app.sop.constants import TRAILING_PARTS
from app.sop.detach import CONFIRMED, ORIGIN_NEW_DOC, ORIGIN_TRANSLATION, TRANSLATED_TARGET_ID
from app.sop.errors import raise_rule
from app.sop.events import record_event
from app.sop.groups import select_in_chunks
from app.sop.models import (
    AiSuggestion,
    Document,
    Extraction,
    SourceBlock,
    SourceTable,
    TargetHiddenSection,
    TargetSentence,
    TargetSource,
    Unit,
    UnitDecision,
)
from app.sop.segment import RULE_PARAGRAPH, read_heading_level
from app.sop.status import REOPENED_STATUS
from app.sop.units import UNIT_ACTIVE

HEADING_KIND = "heading"
# 단계가 있는 문서의 단계 없는 제목(조항 번호만 있는 줄) — 가장 낮은 수준이라 다음 어떤 제목에서도 끝난다
LEAF_LEVEL = 99
# "n문장"에 세는 단위 — 글이 있는 줄(문장 · 표 칸 문장 · 캡션). 표 · 그림 자체와 하위 제목은 세지 않는다
SENTENCE_KINDS = ("sentence", "cell_sentence", "caption")
ASSIGNED = "assigned"


@dataclass(frozen=True)
class SectionRow:
    """문서의 활성 단위 한 줄(정렬 키 순) — 구역의 끝을 정하는 데 필요한 것만."""

    id: int
    kind: str
    part: str
    level: int | None  # 제목 단위의 단계(segment.read_heading_level), 제목이 아니거나 단계가 없으면 None
    noise_kind: str | None


@dataclass(frozen=True)
class HiddenSection:
    id: int
    document_id: int
    heading_unit_id: int
    unit_ids: tuple[int, ...]  # 제목 아래 숨긴 단위(제목 자신은 빼고), 문서 순
    sentence_count: int


class HiddenSectionOut(BaseModel):
    """문서 보기의 숨긴 구역 하나 — 화면은 제목과 unit_ids를 `HIDDEN · 제목 · n문장` 한 줄로 접는다(범위 규칙의 사본을 두지 않는다)."""

    id: int
    heading_unit_id: int
    sentence_count: int
    unit_ids: list[int]


class HiddenSectionResult(HiddenSectionOut):
    # 숨긴 문장에 걸린 이음 수 — 지우지 않고 그대로 둔다(그 Old 줄은 다시 할 일이 된다, D10)
    link_count: int


# --- 범위(순수) ---


def find_section_units(rows: Sequence[SectionRow], heading_ids: Collection[int]) -> dict[int, tuple[int, ...]]:
    """정렬 키 순 활성 단위에서 제목마다 그 아래 단위(다음 같은 · 높은 수준 제목 전까지, 표 · 칸 문장 포함) — 제목 자신은 뺀다.

    본문 흐름의 제목만 구역을 연다: 흐름은 본문 뒤 부분(머리말 · 꼬리말 · 각주)이 처음 나오면 끝나고(`match._plan_targets`의 절 경로와
    같은 규칙), 구역도 거기서 끝난다. 단계는 제목 스타일 · 띠 표 번호의 단계이고, 단계가 하나도 없는 문서는 모든 제목이 1단계, 단계가 있는
    문서의 단계 없는 제목은 가장 낮은 수준이다. 본문 제목이 아닌 id(문장으로 바뀐 제목 · 은퇴한 단위 · 잡음 표시가 붙은 제목)는 결과에 없다.
    """
    wanted = set(heading_ids)
    flow_end = next((index for index, row in enumerate(rows) if row.part in TRAILING_PARTS), len(rows))
    flow = rows[:flow_end]
    has_levels = any(row.kind == HEADING_KIND and row.level is not None for row in flow)

    def read_level(row: SectionRow) -> int:
        if row.level is not None:
            return row.level
        return LEAF_LEVEL if has_levels else 1

    found: dict[int, tuple[int, ...]] = {}
    for index, row in enumerate(flow):
        if row.id not in wanted or row.kind != HEADING_KIND or row.noise_kind is not None:
            continue
        level = read_level(row)
        below = []
        for other in flow[index + 1:]:
            if other.kind == HEADING_KIND and read_level(other) <= level:
                break
            below.append(other.id)
        found[row.id] = tuple(below)
    return found


def find_reopened_unit_ids(
    links: Iterable[tuple[int, int]], *, hidden_target_ids: Collection[int], decided_unit_ids: Collection[int]
) -> frozenset[int]:
    """숨긴 새 문장에**만** 이어진 판단 단위(D10) — 보이는 목적지가 없어 다시 할 일로 센다(미배정처럼). 이음은 그대로다.

    links는 (판단 단위, 이은 새 문장) — 판단 단위는 묶인 칸 문장 · 캡션이면 그 표 · 그림 단위다(`status.get_cover_status`와 같은 규칙).
    decided_unit_ids(배정으로 확정한 판단 단위) 밖은 다시 열 것이 없다: 보류 · 미배정은 이미 할 일이고 삭제 · 이동은 이음이 없다.
    """
    targets_of: dict[int, set[int]] = defaultdict(set)
    for unit_id, target_id in links:
        targets_of[unit_id].add(target_id)
    hidden = hidden_target_ids if isinstance(hidden_target_ids, (set, frozenset)) else set(hidden_target_ids)
    return frozenset(
        unit_id for unit_id, target_ids in targets_of.items() if unit_id in decided_unit_ids and target_ids <= hidden
    )


def reopen_status(
    status: ColumnElement[str], decision_unit: ColumnElement[int], reopened: Collection[int]
) -> ColumnElement[str]:
    """커버 상태 SQL에 D10을 얹는다 — 다시 할 일이 된 판단 단위는 미배정(`status.get_cover_status`의 SQL 사본). 없으면 그대로.

    decision_unit은 그 줄의 판단 단위 식(묶인 칸 문장이면 표 단위). 다시 열린 단위는 숨긴 문장에 이은 줄뿐이라 목록이 짧다.
    """
    if not reopened:
        return status
    return case((decision_unit.in_(sorted(reopened)), REOPENED_STATUS), else_=status)


# --- 읽기 ---


async def _load_section_rows(session: AsyncSession, document_ids: Collection[int]) -> dict[int, list[SectionRow]]:
    """문서마다 최신 추출의 활성 단위(정렬 키 순) — 질의 한 번. 띠 표 단계는 규칙 2부터 읽는다(`match._load_wants`와 같다)."""
    latest = (
        select(func.max(Extraction.id))
        .where(Extraction.document_id.in_(list(document_ids)))
        .group_by(Extraction.document_id)
    )
    rows = await session.execute(
        select(
            Extraction.document_id, Unit.id, Unit.kind, Unit.noise_kind, SourceBlock.part, SourceBlock.heading_level,
            case(
                ((Unit.kind == HEADING_KIND) & (Extraction.split_rule >= RULE_PARAGRAPH), SourceTable.signals)
            ).label("band_signals"),
        )
        .join(SourceBlock, (SourceBlock.extraction_id == Unit.extraction_id) & (SourceBlock.seq == Unit.pos_seq))
        .join(Extraction, Extraction.id == Unit.extraction_id)
        .outerjoin(SourceTable, SourceTable.id == Unit.table_id)
        .where(Unit.extraction_id.in_(latest), Unit.status == UNIT_ACTIVE)
        .order_by(Extraction.document_id, Unit.pos_seq, Unit.pos_start, Unit.id)
    )
    by_document: dict[int, list[SectionRow]] = defaultdict(list)
    for row in rows:
        level = read_heading_level(row.heading_level, row.band_signals) if row.kind == HEADING_KIND else None
        by_document[row.document_id].append(SectionRow(row.id, row.kind, row.part, level, row.noise_kind))
    return by_document


async def _build_sections(session: AsyncSession, marks: Sequence[Any]) -> list[HiddenSection]:
    """숨김 행(id, document_id, heading_unit_id) → 지금 단위로 셈한 구역. 제목이 더는 본문 제목이 아닌 행은 뺀다(숨김이 풀린 셈)."""
    if not marks:
        return []
    rows_by_document = await _load_section_rows(session, {mark.document_id for mark in marks})
    sections = []
    for document_id, rows in rows_by_document.items():
        own = [mark for mark in marks if mark.document_id == document_id]
        found = find_section_units(rows, [mark.heading_unit_id for mark in own])
        countable = {row.id for row in rows if row.kind in SENTENCE_KINDS and row.noise_kind is None}
        for mark in own:
            unit_ids = found.get(mark.heading_unit_id)
            if unit_ids is not None:
                count = sum(1 for unit_id in unit_ids if unit_id in countable)
                sections.append(HiddenSection(mark.id, document_id, mark.heading_unit_id, unit_ids, count))
    return sorted(sections, key=lambda section: section.id)


_MARK_COLUMNS = (TargetHiddenSection.id, TargetHiddenSection.document_id, TargetHiddenSection.heading_unit_id)


async def load_hidden_sections(session: AsyncSession, document_ids: Collection[int]) -> list[HiddenSection]:
    """문서들의 숨긴 구역(행 id 순) — 숨김 행이 없으면 질의 한 번으로 빈 목록이다."""
    if not document_ids:
        return []
    marks = (
        await session.execute(select(*_MARK_COLUMNS).where(TargetHiddenSection.document_id.in_(list(document_ids))))
    ).all()
    return await _build_sections(session, marks)


async def _load_bundle_sections(session: AsyncSession, bundle_ids: Collection[int]) -> list[HiddenSection]:
    if not bundle_ids:
        return []
    marks = (
        await session.execute(
            select(*_MARK_COLUMNS)
            .join(Document, Document.id == TargetHiddenSection.document_id)
            .where(Document.bundle_id.in_(list(bundle_ids)))
        )
    ).all()
    return await _build_sections(session, marks)


async def _load_target_ids(
    session: AsyncSession, bundle_ids: Collection[int], unit_ids: Collection[int]
) -> frozenset[int]:
    """그 New 단위들의 입구 2 새 문장과 거기 딸린 새 문장 — 아래 새 문장(칸 번역 · 써 넣은 캡션)과 그 문장을 옮긴 번역.

    표가 숨으면 딸린 것도 함께 숨는다. 최상위 문장의 번역은 부모 없는 제 줄이라(출처는 제안 기록 `detach.TRANSLATED_TARGET_ID`)
    따로 찾는다 — 빠뜨리면 숨긴 문장의 번역이 결과물에 남고, 확정하지 않은 번역이 보이지 않는 채 검토 요청을 막는다.
    """
    found = {
        row[0]
        for row in await select_in_chunks(
            session,
            lambda chunk: select(TargetSentence.id).where(
                TargetSentence.new_unit_id.in_(chunk), TargetSentence.origin == ORIGIN_NEW_DOC
            ),
            unit_ids,
        )
    }
    # 번역 출처는 JSON 식이라 색인이 없다 — 묶음의 번역 줄로 먼저 좁힌다
    translations = (
        select(TargetSentence.id)
        .join(AiSuggestion, AiSuggestion.id == TargetSentence.suggestion_id)
        .where(TargetSentence.bundle_id.in_(list(bundle_ids)), TargetSentence.origin == ORIGIN_TRANSLATION)
    )
    frontier = set(found)
    while frontier:
        children = await select_in_chunks(
            session, lambda chunk: select(TargetSentence.id).where(TargetSentence.parent_target_id.in_(chunk)), frontier
        )
        translated = await select_in_chunks(
            session, lambda chunk: translations.where(TRANSLATED_TARGET_ID.in_(chunk)), frontier
        )
        frontier = {row[0] for row in (*children, *translated)} - found
        found |= frontier
    return frozenset(found)


async def load_hidden_targets(session: AsyncSession, bundle_ids: Collection[int]) -> frozenset[int]:
    """묶음들의 손으로 숨긴 새 문장 id — 묶음 여럿을 한 번에 읽는 진행 숫자용(새 문장 id는 묶음을 넘어 겹치지 않는다).

    숨긴 제목 자신의 새 문장(새로 올린 문서의 제목, F8)도 든다 — 화면이 제목까지 한 줄로 접으니 그 제목만 후보 · 결과물에 남지 않게.
    """
    sections = await _load_bundle_sections(session, bundle_ids)
    unit_ids = {unit_id for section in sections for unit_id in (section.heading_unit_id, *section.unit_ids)}
    return await _load_target_ids(session, bundle_ids, unit_ids) if unit_ids else frozenset()


async def load_hidden_target_ids(session: AsyncSession, bundle_id: int) -> frozenset[int]:
    """손으로 숨긴 제목과 그 아래(같은 수준 이하) 문장의 새 문장 id — 숨김 행이 없는 묶음은 질의 한 번으로 빈 집합이다(공용 계약 C4)."""
    return await load_hidden_targets(session, [bundle_id])


async def load_unseen_suggestion_ids(session: AsyncSession, bundle_id: int) -> frozenset[int]:
    """숨긴 새 문장으로 잇자는 살아 있는 분류 · 묶기 제안 — 숨긴 동안 사람이 볼 수 없는 제안이다(F9-R3 "읽을 때 거른다").

    숨기기는 제안 행을 바꾸지 않는다(풀면 그대로 돌아온다). 사람에게 내는 읽기(제안 목록 · 한꺼번에 받기 · 개요의 대기 수)가 이것을 빼고,
    받지 않고 다르게 정한 줄의 정리(`adoption.judge_unused_suggestions`)는 이것을 버림으로 세지 않는다. AI 쪽(분류 · 계획)은 거르지 않는다 —
    그 줄에 살아 있는 제안이 하나라는 것은 그대로여야 하고, Match를 다시 누르면 계획이 보이는 문장만으로 다시 써 이 제안을 밀어낸다.
    숨긴 것이 없는 묶음은 질의 한 번이다.
    """
    hidden = await load_hidden_target_ids(session, bundle_id)
    if not hidden:
        return frozenset()
    live = await load_live_suggestions(session, bundle_id, OFFERED_KINDS)
    return frozenset(suggestion.id for suggestion in find_covering(live, target_ids=hidden))


async def load_seen_suggestions(
    session: AsyncSession, bundle_id: int, kinds: Collection[str], *, document_id: int | None = None
) -> list[AiSuggestion]:
    """사람에게 낼 살아 있는 제안 — `ai.apply.load_live_suggestions`에서 숨긴 새 문장으로 잇자는 것을 뺀다."""
    live = await load_live_suggestions(session, bundle_id, kinds, document_id=document_id)
    if not live:
        return live
    unseen = await load_unseen_suggestion_ids(session, bundle_id)
    return [suggestion for suggestion in live if suggestion.id not in unseen]


async def load_reopened_unit_ids(
    session: AsyncSession, bundle_ids: Collection[int], hidden_target_ids: Collection[int] | None = None
) -> frozenset[int]:
    """숨긴 새 문장에만 이어져 다시 할 일이 된 판단 단위(D10) — 진행 숫자 · 단위 목록 · 문서 보기가 함께 쓴다.

    hidden_target_ids를 이미 읽었으면 넘긴다(다시 읽지 않는다). 숨긴 것이 없으면 질의를 더 하지 않는다.
    """
    hidden = await load_hidden_targets(session, bundle_ids) if hidden_target_ids is None else frozenset(hidden_target_ids)
    if not hidden:
        return frozenset()
    # 판단 단위 — 묶인 칸 문장 · 캡션의 이음은 그 표 · 그림 단위의 것으로 센다
    decision_unit = func.coalesce(Unit.group_unit_id, Unit.id)
    touched = {
        row[0]
        for row in await select_in_chunks(
            session,
            lambda chunk: select(decision_unit)
            .select_from(TargetSource)
            .join(Unit, Unit.id == TargetSource.unit_id)
            .where(TargetSource.target_id.in_(chunk))
            .distinct(),
            hidden,
        )
    }
    if not touched:
        return frozenset()
    links = await select_in_chunks(
        session,
        lambda chunk: select(decision_unit, TargetSource.target_id)
        .select_from(TargetSource)
        .join(Unit, Unit.id == TargetSource.unit_id)
        .where(decision_unit.in_(chunk)),
        touched,
    )
    decided = await select_in_chunks(
        session,
        lambda chunk: select(UnitDecision.unit_id).where(
            UnitDecision.unit_id.in_(chunk), UnitDecision.status == CONFIRMED, UnitDecision.disposition == ASSIGNED
        ),
        touched,
    )
    return find_reopened_unit_ids(
        ((unit_id, target_id) for unit_id, target_id in links), hidden_target_ids=hidden,
        decided_unit_ids={row[0] for row in decided},
    )


# --- 쓰기 ---


def _to_result(section: HiddenSection, link_count: int) -> HiddenSectionResult:
    return HiddenSectionResult(
        id=section.id, heading_unit_id=section.heading_unit_id, sentence_count=section.sentence_count,
        unit_ids=list(section.unit_ids), link_count=link_count,
    )


async def _count_links(session: AsyncSession, target_ids: Collection[int]) -> int:
    """그 새 문장들에 걸린 이음(출처 연결) 수."""
    counts = await select_in_chunks(
        session,
        lambda chunk: select(func.count()).select_from(TargetSource).where(TargetSource.target_id.in_(chunk)),
        target_ids,
    )
    return sum(row[0] for row in counts)


async def hide_section(
    session: AsyncSession, document: Document, heading_unit_id: int, *, confirm: bool, actor: str
) -> HiddenSectionResult:
    """New 문서의 본문 제목 하나와 그 아래를 숨긴다 — 표시 한 행만 쓰고 새 문장 · 이음은 그대로 둔다. 잠금 · 커밋은 호출부가 한다.

    본문 제목이 아니면 422 not_a_section_heading. 숨길 문장에 이음이 있으면 confirm 없이는 409 hidden_section_has_links{link_count}로
    화면이 먼저 묻는다(F9-R4). 이미 숨긴 제목이면 그 행을 그대로 돌려준다(두 번 눌러도 한 행). 숨긴 문장으로 잇자는 살아 있는 AI 제안은
    건드리지 않는다 — 읽는 쪽이 거르고(`load_unseen_suggestion_ids`) 풀면 그대로 돌아온다.
    """
    rows = (await _load_section_rows(session, [document.id])).get(document.id, []) if document.side == "new" else []
    found = find_section_units(rows, [heading_unit_id])
    if heading_unit_id not in found:
        raise_rule(422, "not_a_section_heading", unit_id=heading_unit_id)
    # 제목 자신의 새 문장(새로 올린 문서의 제목, F8)에 걸린 이음도 함께 센다 — 숨기면 그 Old 줄도 다시 할 일이 된다
    target_ids = await _load_target_ids(session, [document.bundle_id], [heading_unit_id, *found[heading_unit_id]])
    link_count = await _count_links(session, target_ids)
    existing = await session.scalar(
        select(TargetHiddenSection.id).where(
            TargetHiddenSection.document_id == document.id, TargetHiddenSection.heading_unit_id == heading_unit_id
        )
    )
    if existing is None:
        if link_count > 0 and not confirm:
            raise_rule(409, "hidden_section_has_links", link_count=link_count)
        mark = TargetHiddenSection(
            document_id=document.id, heading_unit_id=heading_unit_id, created_by=actor, created_at=now()
        )
        session.add(mark)
        await session.flush()
        existing = mark.id
        record_event(
            session, bundle_id=document.bundle_id, actor=actor, action="section.hide", target_type="unit",
            target_ids=[heading_unit_id], detail={"document_id": document.id, "link_count": link_count},
        )
    countable = {row.id for row in rows if row.kind in SENTENCE_KINDS and row.noise_kind is None}
    unit_ids = found[heading_unit_id]
    count = sum(1 for unit_id in unit_ids if unit_id in countable)
    return _to_result(HiddenSection(existing, document.id, heading_unit_id, unit_ids, count), link_count)


async def unhide_section(session: AsyncSession, document: Document, hidden_id: int, *, actor: str) -> None:
    """숨김 한 행을 지운다 — 그 구역의 문장 · 이음이 그대로 돌아온다. 그 문서의 행이 아니면 404. 잠금 · 커밋은 호출부가 한다."""
    heading_unit_id = await session.scalar(
        select(TargetHiddenSection.heading_unit_id).where(
            TargetHiddenSection.id == hidden_id, TargetHiddenSection.document_id == document.id
        )
    )
    if heading_unit_id is None:
        raise_rule(404, "hidden_section_not_found", hidden_id=hidden_id)
    await session.execute(delete(TargetHiddenSection).where(TargetHiddenSection.id == hidden_id))
    record_event(
        session, bundle_id=document.bundle_id, actor=actor, action="section.unhide", target_type="unit",
        target_ids=[heading_unit_id], detail={"document_id": document.id},
    )
