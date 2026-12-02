"""Assign 화면의 읽기 — 이미 쓴 문서(입구 2)의 문장 목록과, Old Unit 하나에 가까운 New 문장 후보.

후보는 사람이 고를 거리를 좁히는 눈금이지 정답 확률이 아니다. LLM·임베딩 API를 부르지 않고 임베딩 캐시만 읽으며,
캐시에 없으면 글자 2-gram으로 떨어진다.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

import numpy as np
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import clock
from app.equis import service as equis_service
from app.equis.view import EquisOut, build_equis_out
from app.sop.ai.constants import CANDIDATE_MIN_EMBED, CANDIDATE_MIN_TEXT, CANDIDATE_LIMIT
from app.sop.ai.embeddings import load_cached_vectors
from app.sop.ai.similarity import build_text_bigrams, compare_bigrams
from app.sop.captions import is_caption_target, join_caption_texts
from app.sop.constants import TEXT_TARGET_KINDS
from app.sop.cell_places import load_cell_places
from app.sop.table_labels import CellPlaceOut
from app.sop.errors import raise_rule
from app.sop.groups import select_in_chunks
from app.sop.hidden_sections import load_hidden_target_ids
from app.sop.models import (
    EquisLookup,
    Extraction,
    Document,
    SourceBlock,
    TargetDoc,
    TargetSentence,
    TargetSource,
    Unit,
    UnitPairMember,
    UnitRef,
)
from app.sop.outputs import BundleCellOut, BundleFigureOut, BundleTableOut, build_bundle_table
from app.sop.segment import has_visible_char
from app.sop.refs import REF_LANG, check_ref_text, find_leading_number, load_proposing_extractions, read_ref_state

Basis = Literal["embedding", "text"]


class WrittenRefOut(BaseModel):
    """참조 줄인 새 문서 문장이 가리키는 문서 — 번호는 서버가 읽는다(출처 참조 줄의 번호, 없으면 이 문장의 글)."""

    number: str
    # 그 번호의 EQUIS 표시(참조 카드와 같은 모양, 새 문서 쪽 판정) — 기능이 꺼져 있으면 null. 처음 보는 번호는 pending으로
    # 나가고 목록을 읽은 요청이 조회를 건다(refreshing이 꺼질 때까지 화면이 다시 읽는다)
    equis: EquisOut | None = None


class WrittenSentenceOut(BaseModel):
    target_id: int
    target_doc_id: int
    doc_code: str
    section_path: str
    order_index: int
    lang: str
    kind: str
    text: str
    status: str
    change_type: str | None
    remark: str
    source_unit_ids: list[int]
    # 같은 New 문서의 한/영 짝 상대가 만든 문장 — Old 짝 조각에 함께 붙이는 데 쓴다
    partner_target_id: int | None
    revision: int
    # 이 문장이 온 새 문서 원문의 Unit — 화면이 이 문장을 원문 다듬기(자르기·합치기·짝)의 대상으로 고른다. 원문 없이 만든 문장은 null
    new_unit_id: int | None = None
    # 참조 줄이면 가리키는 문서 — 출처가 참조 줄인 문장과, 출처 없이 이 문서에만 있는 참조 줄 둘 다. 아니면 null
    ref: WrittenRefOut | None = None
    # 참조 줄인데 이 문장의 번호나 이름이 EQUIS와 다르다 — 작은 주의. 참조 줄이 아니거나 견줄 값이 없으면 null
    # (EQUIS가 모르는 번호·폐기한 문서는 여기 싣지 않는다 — ref.equis의 state·retired로 보인다)
    ref_issue: Literal["number", "title"] | None = None
    # 사람이 숨긴 구역의 문장(F9) — 화면은 이 줄(표면 칸까지)을 후보 · 잇기 · 끌어 놓기에서 빼고, 이 줄에만 이어진 Old 줄을 다시 할 일로 센다
    is_hidden: bool = False
    table: BundleTableOut | None = None  # 표 줄이면 칸 새 문장 격자
    figure: BundleFigureOut | None = None  # 그림 줄이고 이 문장이 온 그림에 이미지가 있으면 그 블록
    caption: str | None = None  # 표·그림 줄의 캡션 글(outputs._pick_caption_text와 같은 규칙), 없으면 None
    # 표·그림 줄의 캡션 새 문장 id — 화면이 숨긴 줄의 새 문장을 서버(hidden_sections.load_hidden_target_ids)와 같게 셈한다(줄 · 칸 · 캡션)
    caption_target_ids: list[int] = []


class NewCandidateOut(BaseModel):
    target_id: int
    target_doc_id: int
    doc_code: str
    section_path: str  # 칸 새 문장이면 그 칸이 든 표 줄의 절
    text: str
    basis: Basis
    # New 표 칸 새 문장이면 그 칸의 자리 이름 재료("Table 2 · C-3", F5-R2) — 문장이면 null
    place: CellPlaceOut | None = None


@dataclass(frozen=True)
class _Ref:
    """참조 줄인 문장 하나의 번호와, EQUIS에 맞춘 글을 만들 때 바탕이 되는 원문(출처 참조 줄의 글 또는 이 문장의 글)."""

    number: str
    source_text: str


@dataclass(frozen=True)
class WrittenRow:
    """후보 순위에 쓰는 New 문장 한 줄 — 순수 함수가 받는 불변 값."""

    target_id: int
    lang: str
    kind: str
    text: str


def rank_new_candidates(
    unit_text: str,
    unit_vector: np.ndarray | None,
    rows: list[WrittenRow],
    vectors: dict[str, np.ndarray],
    limit: int = CANDIDATE_LIMIT,
) -> list[tuple[int, float, Basis]]:
    """(target_id, 점수, 근거)를 점수 내림차순으로. 두 쪽 벡터가 다 있으면 코사인, 아니면 글자 2-gram, 기준 미만은 뺀다."""
    unit_grams = build_text_bigrams(unit_text)
    scored: list[tuple[int, float, Basis]] = []
    for row in rows:
        row_vector = vectors.get(row.text)
        if unit_vector is not None and row_vector is not None:
            score = float(np.dot(unit_vector, row_vector))  # 캐시 벡터는 단위 정규화돼 있다
            if score >= CANDIDATE_MIN_EMBED:
                scored.append((row.target_id, score, "embedding"))
            continue
        score = compare_bigrams(unit_grams, build_text_bigrams(row.text))
        if score >= CANDIDATE_MIN_TEXT:
            scored.append((row.target_id, score, "text"))
    scored.sort(key=lambda item: (-item[1], item[0]))
    return scored[:limit]


async def list_written_sentences(session: AsyncSession, bundle_id: int) -> list[WrittenSentenceOut]:
    """입구 2 문서의 최상위 new_doc 문장 — 문서 순서 → 문장 순서. 질의는 셋(문장·출처·짝)이다."""
    rows = (
        await session.execute(
            select(TargetSentence, TargetDoc.code)
            .join(TargetDoc, TargetDoc.id == TargetSentence.target_doc_id)
            .where(
                TargetDoc.bundle_id == bundle_id,
                TargetDoc.entrance == "match",
                TargetSentence.origin == "new_doc",
                TargetSentence.parent_target_id.is_(None),
            )
            .order_by(TargetDoc.order_index, TargetDoc.id, TargetSentence.order_index, TargetSentence.id)
        )
    ).all()
    target_ids = [target.id for target, _ in rows]
    sources: dict[int, list[int]] = defaultdict(list)
    source_rows = await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.target_id, TargetSource.unit_id)
        .where(TargetSource.target_id.in_(chunk))
        .order_by(TargetSource.target_id, TargetSource.seq),
        target_ids,
    )
    for target_id, unit_id in source_rows:
        sources[target_id].append(unit_id)
    partners = await _find_partner_targets(session, {target.new_unit_id: target.id for target, _ in rows if target.new_unit_id})
    refs = await _find_refs(session, [target for target, _ in rows], sources)
    lookups = await equis_service.load_lookups(session, [ref.number for ref in refs.values()])
    tables, captions, caption_ids = await _load_bundle_children(session, [target for target, _ in rows if target.kind in ("table", "figure")])
    figures = await _find_figure_blocks(session, {
        target.id: [target.new_unit_id] if target.new_unit_id else sources.get(target.id, [])
        for target, _ in rows if target.kind == "figure"
    })
    hidden = await load_hidden_target_ids(session, bundle_id)
    now = clock.now()
    return [
        WrittenSentenceOut(
            target_id=target.id,
            target_doc_id=target.target_doc_id,
            doc_code=code,
            section_path=target.section_path,
            order_index=target.order_index,
            lang=target.lang,
            kind=target.kind,
            text=target.confirmed_text,
            status=target.status,
            change_type=target.change_type,
            remark=target.remark,
            source_unit_ids=sources.get(target.id, []),
            partner_target_id=partners.get(target.id),
            revision=target.revision,
            new_unit_id=target.new_unit_id,
            ref=None if ref is None else WrittenRefOut(
                number=ref.number, equis=build_equis_out(ref.number, "new", "", lookups, now)
            ),
            ref_issue=None if ref is None else _check_ref(target.confirmed_text, ref, lookups.get(ref.number), now),
            is_hidden=target.id in hidden,
            table=tables.get(target.id),
            figure=figures.get(target.id),
            caption=captions.get(target.id),
            caption_target_ids=caption_ids.get(target.id, []),
        )
        for target, code in rows
        for ref in [refs.get(target.id)]
    ]


async def _load_bundle_children(
    session: AsyncSession, bundle_targets: Sequence[TargetSentence]
) -> tuple[dict[int, BundleTableOut], dict[int, str], dict[int, list[int]]]:
    """표·그림 새 문장의 자식 — (표 새 문장 id → 칸 새 문장 격자, 표·그림 새 문장 id → 캡션 글, 표·그림 새 문장 id → 캡션 새 문장 id).

    질의는 표·그림이 있을 때만 칸 한 번 · 칸 출처 한 번이다.

    캡션 새 문장은 칸이 아니라 격자에 넣지 않고 캡션 글로 잇는다(outputs._pick_caption_text와 같은 규칙).
    """
    if not bundle_targets:
        return {}, {}, {}
    cells: dict[int, list[BundleCellOut]] = defaultdict(list)
    caption_ids: dict[int, list[int]] = defaultdict(list)
    captions: dict[int, list[tuple[str, str]]] = defaultdict(list)
    cell_rows = await select_in_chunks(
        session,
        lambda chunk: select(
            TargetSentence.id, TargetSentence.parent_target_id, TargetSentence.cell_row, TargetSentence.cell_col, TargetSentence.lang,
            TargetSentence.confirmed_text, TargetSentence.ai_text, TargetSentence.status, TargetSentence.kind,
            TargetSentence.revision, TargetSentence.new_unit_id, TargetSentence.change_type,
        )
        .outerjoin(Unit, Unit.id == TargetSentence.new_unit_id)
        .where(TargetSentence.parent_target_id.in_(chunk))
        # 새 문장 id가 아니라 Unit 순 — 편집이 다시 만든 새 문장은 id가 뒤로 밀린다. 덩이는 부모 id로 나누므로 한 부모의 자식은 한 덩이에 다 있다.
        # 단위 없는 번역 행은 맨 뒤 — NULL 정렬 자리가 sqlite(맨 앞) · postgres(맨 뒤)에서 달라 첫 키로 못박는다
        .order_by(Unit.id.is_(None), Unit.pos_seq, Unit.pos_start, Unit.id, TargetSentence.id),
        [target.id for target in bundle_targets],
    )
    cell_sources: dict[int, list[int]] = defaultdict(list)
    for target_id, unit_id in await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.target_id, TargetSource.unit_id)
        .where(TargetSource.target_id.in_(chunk))
        .order_by(TargetSource.target_id, TargetSource.seq),
        [row.id for row in cell_rows if not is_caption_target(row)],
    ):
        cell_sources[target_id].append(unit_id)
    for row in cell_rows:
        text = row.confirmed_text or row.ai_text
        if is_caption_target(row):
            captions[row.parent_target_id].append((row.lang, text))
            caption_ids[row.parent_target_id].append(row.id)
            continue
        cells[row.parent_target_id].append(BundleCellOut(
            target_id=row.id, row=row.cell_row or 0, col=row.cell_col or 0, lang=row.lang, text=text, status=row.status,
            source_unit_ids=cell_sources.get(row.id, []), revision=row.revision,
            new_unit_id=row.new_unit_id, change_type=row.change_type,
        ))
    # 칸 자리 이름 재료(F5-R2) — 카드 · 띠 · 고른 곳이 AI 제안이 가리킨 칸까지 같은 이름으로 적는다
    places = await load_cell_places(session, [cell.target_id for items in cells.values() for cell in items])
    for items in cells.values():
        for cell in items:
            cell.place = places.get(cell.target_id)
    tables = {target.id: build_bundle_table(target.grid, cells[target.id]) for target in bundle_targets if target.kind == "table"}
    joined = {target_id: join_caption_texts(texts) for target_id, texts in captions.items()}
    return tables, {target_id: text for target_id, text in joined.items() if text is not None}, caption_ids


async def _find_figure_blocks(session: AsyncSession, units_by_target: dict[int, list[int]]) -> dict[int, BundleFigureOut]:
    """그림 새 문장마다 보일 이미지(새 문장 id → 블록) — 단위 중 첫 그림 블록이고 이미지가 있는 것(outputs._find_figure_block).

    단위의 블록은 스냅숏과 같다: 첫 범위의 블록, 범위가 없으면(캡션 없는 그림) 자리(pos_seq)의 블록.
    """
    unit_ids = {unit_id for ids in units_by_target.values() for unit_id in ids}
    if not unit_ids:
        return {}
    units = {
        row.id: row
        for row in await select_in_chunks(
            session,
            lambda chunk: select(Unit.id, Unit.spans, Unit.extraction_id, Unit.pos_seq, Extraction.document_id)
            .join(Extraction, Extraction.id == Unit.extraction_id)
            .where(Unit.id.in_(chunk)),
            unit_ids,
        )
    }
    figure_rows = await select_in_chunks(
        session,
        lambda chunk: select(SourceBlock.id, SourceBlock.extraction_id, SourceBlock.seq).where(
            SourceBlock.extraction_id.in_(chunk), SourceBlock.kind == "figure", SourceBlock.image_part.is_not(None)
        ),
        {unit.extraction_id for unit in units.values()},
    )
    figure_ids = {row.id for row in figure_rows}
    figure_by_seq = {(row.extraction_id, row.seq): row.id for row in figure_rows}
    found: dict[int, BundleFigureOut] = {}
    for target_id, ids in units_by_target.items():
        for unit in (units[unit_id] for unit_id in ids if unit_id in units):
            block_id = unit.spans[0][0] if unit.spans else figure_by_seq.get((unit.extraction_id, unit.pos_seq))
            if block_id in figure_ids:
                found[target_id] = BundleFigureOut(document_id=unit.document_id, block_id=block_id)
                break
    return found


async def _find_refs(
    session: AsyncSession, targets: Sequence[TargetSentence], sources: dict[int, list[int]]
) -> dict[int, _Ref]:
    """참조 줄인 문장과 그 번호(새 문장 id → 번호·견줄 원문).

    출처가 참조 줄(REF)이면 그 줄의 번호와 글이다(여럿이면 첫 참조 줄). 출처에 참조 줄이 없으면 이 문장의 단위를 옛 문서와 같은
    규칙으로 본다(`read_ref_state`) — 사람이 REF로 표시했거나, 글이 문서 번호로 시작하고 "참조 아님" 표시가 없다. 새 문서 쪽에는
    확인 절차가 없어 제안도 참조 줄로 친다(설계 2026-11-15 REF 문단 §7).
    """
    source_rows = await select_in_chunks(
        session,
        lambda chunk: select(Unit.id, Unit.text, UnitRef.number)
        .join(UnitRef, UnitRef.unit_id == Unit.id)
        .where(Unit.id.in_(chunk), Unit.lang == REF_LANG),
        {unit_id for ids in sources.values() for unit_id in ids},
    )
    source_refs = {unit_id: _Ref(number, text) for unit_id, text, number in source_rows if number}
    refs: dict[int, _Ref] = {}
    own_units: dict[int, int] = {}
    for target in targets:
        linked = next((source_refs[unit_id] for unit_id in sources.get(target.id, []) if unit_id in source_refs), None)
        if linked is not None:
            refs[target.id] = linked
        elif target.new_unit_id is not None and (target.lang == REF_LANG or find_leading_number(target.confirmed_text)):
            own_units[target.new_unit_id] = target.id
    own_rows = await select_in_chunks(
        session,
        lambda chunk: select(Unit, UnitRef).outerjoin(UnitRef, UnitRef.unit_id == Unit.id).where(Unit.id.in_(chunk)),
        list(own_units),
    )
    proposing = await load_proposing_extractions(session, {unit.extraction_id for unit, _ in own_rows})
    for unit, mark in own_rows:
        state = read_ref_state(unit, mark, propose=unit.extraction_id in proposing)
        if state is not None and state.number:
            refs[own_units[unit.id]] = _Ref(state.number, unit.text)
    return refs


def _check_ref(
    text: str, ref: _Ref, lookup: EquisLookup | None, now: datetime
) -> Literal["number", "title"] | None:
    """참조 줄인 문장의 번호·이름이 EQUIS와 다른지 — 받아 둔 조회 결과로만 본다. EQUIS가 그 번호를 모르거나 폐기했으면 견주지 않는다."""
    facts = equis_service.read_facts(lookup)
    if lookup is None or facts is None or facts.retired or equis_service.read_state(lookup, now) != "found":
        return None
    return check_ref_text(text, ref.source_text, ref.number, facts.number, facts.name)


async def _find_partner_targets(session: AsyncSession, target_of_unit: dict[int, int]) -> dict[int, int]:
    """New 단위의 한/영 짝 → 그 상대가 만든 문장. 짝 한쪽이 여럿이면(1:N 짝) 상대를 하나로 정할 수 없어 뺀다."""
    if not target_of_unit:
        return {}
    pair_rows = await select_in_chunks(
        session,
        lambda chunk: select(UnitPairMember.pair_id, UnitPairMember.unit_id).where(
            UnitPairMember.pair_id.in_(select(UnitPairMember.pair_id).where(UnitPairMember.unit_id.in_(chunk)))
        ),
        list(target_of_unit),
    )
    members: dict[int, set[int]] = defaultdict(set)
    for pair_id, unit_id in pair_rows:
        members[pair_id].add(unit_id)
    partners: dict[int, int] = {}
    for unit_ids in members.values():
        targets = [target_of_unit[unit_id] for unit_id in unit_ids if unit_id in target_of_unit]
        if len(unit_ids) == 2 and len(targets) == 2:
            first, second = targets
            partners[first] = second
            partners[second] = first
    return partners


async def list_new_candidates(session: AsyncSession, bundle_id: int, unit_id: int) -> list[NewCandidateOut]:
    """Old 단위 하나와 같은 언어의 이미 쓴 문서 문장 · 제목(F8)과 표 칸 새 문장(F5) 중 가까운 것 — 출처가 있는 문장도 낸다(합침이 될 수 있다).

    점수 기준 · 하한(CANDIDATE_MIN_EMBED · CANDIDATE_MIN_TEXT)은 문장과 같다 — 합성 자료로 잡은 값이라 실제 자료로 다시 정한다.
    """
    unit = (
        await session.execute(
            select(Unit.id, Unit.lang, Unit.text)
            .join(Extraction, Extraction.id == Unit.extraction_id)
            .join(Document, Document.id == Extraction.document_id)
            .where(Unit.id == unit_id, Document.bundle_id == bundle_id, Document.side == "old")
        )
    ).one_or_none()
    if unit is None:
        raise_rule(404, "unit_not_found")
    by_id: dict[int, tuple[WrittenSentenceOut, str]] = {}  # 후보 새 문장 id → (그 줄 · 견줄 글)
    places: dict[int, CellPlaceOut | None] = {}  # 칸 후보의 자리 이름 재료 — 목록이 이미 실었다
    for row in await list_written_sentences(session, bundle_id):
        # 숨긴 구역의 문장은 후보가 아니다(F9-R3) — 숨긴 표의 칸도 함께 빠진다
        if row.is_hidden:
            continue
        if row.kind in TEXT_TARGET_KINDS and row.lang == unit.lang:  # 문장과, 새로 올린 문서의 제목(F8)
            by_id[row.target_id] = (row, row.text)
        # New 표 칸 새 문장도 후보다(F5-R1) — 화면 New 목록(list_written_sentences)은 그대로 두고 여기서만 편다
        for cell in row.table.cells if row.table is not None else ():
            if cell.lang == unit.lang and has_visible_char(cell.text):
                by_id[cell.target_id] = (row, cell.text)
                places[cell.target_id] = cell.place
    rows = [WrittenRow(target_id=target_id, lang=unit.lang, kind="sentence", text=text) for target_id, (_, text) in by_id.items()]
    vectors = await load_cached_vectors([unit.text, *(row.text for row in rows)])
    ranked = rank_new_candidates(unit.text, vectors.get(unit.text), rows, vectors)
    return [
        NewCandidateOut(
            target_id=target_id,
            target_doc_id=owner.target_doc_id,
            doc_code=owner.doc_code,
            section_path=owner.section_path,
            text=text,
            basis=basis,
            place=places.get(target_id),
        )
        for target_id, _, basis in ranked
        for owner, text in [by_id[target_id]]
    ]
