"""결과물 스냅숏 — 묶음 하나의 문서·블록·단위·판단·새 문서·새 문장을 DB 표마다 질의 한 번으로 읽은 불변 값(결과물 A·B·C·요약의 입력)과,
목록·개요에 싣는 줄 기준 진행 숫자(묶음 여럿을 질의 두 번으로), 결과물의 확정한 사람 이름.
"""

from collections import defaultdict
from collections.abc import Collection, Mapping
from dataclasses import dataclass, replace
from dataclasses import field as dataclass_field
from datetime import datetime
from typing import Any

from pydantic import BaseModel
from sqlalchemy import ColumnElement, Row, Select, and_, case, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, defer

from app.models import Employee
from app.sop.caption_ref_rules import REF_LINKED, match_covering_units
from app.sop.captions import CAPTION_KIND
from app.sop.detach import UNASSIGNED
from app.sop.errors import raise_rule
from app.sop.groups import IN_CHUNK_SIZE, build_unit_order_key, select_in_chunks
from app.sop.hidden_sections import (
    find_reopened_unit_ids,
    load_hidden_target_ids,
    load_hidden_targets,
    load_reopened_unit_ids,
    reopen_status,
)
from app.sop.models import (
    Bundle,
    CaptionRef,
    Document,
    Extraction,
    ExtractionWarning,
    SourceBlock,
    SourceTable,
    TableCounterpart,
    TargetDoc,
    TargetDocNaSlot,
    TargetSentence,
    TargetSource,
    Unit,
    UnitDecision,
    UnitPairMember,
    UnitRef,
    WiStep,
)
from app.sop.outline import DocOutline, load_doc_outlines
from app.sop.refs import REF_CONFIRMED, REF_LANG, normalize_ref_code
from app.sop.segment import read_table_place
from app.sop.status import EXCLUDED_STATUS, ROW_DISPOSITION_ORDER, ROW_STATUS_ORDER, UNTOUCHED_STATUS
from app.sop.title_exclusion import (
    TITLE_COLUMNS,
    TITLE_CONDITIONS,
    exclude_status,
    find_top_heading_ids,
    load_top_heading_ids,
)
from app.sop.units import UNIT_ACTIVE, compute_display_id

NEUTRAL = "neutral"  # 그림·표처럼 언어가 없는 단위·새 문장의 언어 — 다른 언어 새 문장으로 치지 않는다
# 한 언어만 남은 글을 세는 단위 종류·문서 언어 배치 — 그림·표는 언어가 없고, 한 언어 문서는 짝이 날 수 없다
SINGLE_LANGUAGE_KINDS = ("sentence", "heading")
FIGURE_KIND = "figure"  # 진행 숫자에서 따로 세는 줄(F3-R3)
TWO_LANGUAGE_LAYOUTS = ("ko_en_interleaved", "ko_en_separate")


# --- 스냅숏 ---


@dataclass(frozen=True)
class BundleInfo:
    id: int
    title: str
    status: str
    is_synthetic: bool
    created_by: str
    created_at: datetime


@dataclass(frozen=True)
class DocumentInfo:
    id: int
    side: str
    doc_code: str
    doc_version: str
    title: str
    file_name: str
    status: str  # ready | rejected | failed — 검토 요청이 거절·실패 문서가 남았는지 가린다
    order: int  # 문서 순서(0부터) — 옛 문서 먼저, 같은 쪽 안에서는 id 순
    language_layout: str  # ko_en_interleaved | ko_en_separate | ko_only | en_only


@dataclass(frozen=True)
class TableInfo:
    id: int
    table_index: int  # 추출 안 순번(0부터)
    n_rows: int
    n_cols: int
    parent_id: int | None = None  # 칸 안의 표면 바깥 표
    place: tuple[int, int] | None = None  # 안쪽 표가 놓인 바깥 칸 (행, 격자 열)(0부터, 신호 place — 옛 추출은 None)
    document_id: int = 0  # 그 표가 든 문서 — 표 이름(table_labels)을 문서마다 센다. 손으로 만든 시험 스냅숏은 0(한 문서)


@dataclass(frozen=True)
class BlockInfo:
    id: int
    part: str
    kind: str
    page: int | None
    page_basis: str
    section_label: str
    table_index: int | None  # 표 칸·칸 안 그림이면 그 표의 순번(0부터)
    table_id: int | None  # 그 표(결과물 A 위치의 안쪽 표 앞붙이가 바깥 표를 따라간다)
    row_index: int | None
    col_index: int | None
    has_image: bool  # 그림 이미지(figures/{block_id})를 받을 수 있는지 — New 칸이 그림을 그릴지 정한다
    row_span: int = 1  # 표 칸이 아래로 덮는 행 수 — 칸 자리 이름의 행 첫 칸(table_labels.pick_row_heads)이 세로 병합을 따라간다


@dataclass(frozen=True)
class UnitInfo:
    id: int
    document_id: int
    display_id: str
    kind: str
    lang: str
    text: str
    group_unit_id: int | None
    table_id: int | None
    row_index: int | None
    order_key: tuple[int, ...]
    # 자리 블록 — 첫 범위의 블록, 범위가 없는 표·캡션 없는 그림은 자리(pos_seq)의 블록(R18)
    block_id: int
    spans: tuple[tuple[int, int, int], ...] = ()  # (블록 id, 시작, 끝) — 표·그림 참조 자리를 덮는 단위를 찾는다
    # 문단 번호 열(units.number_*, numbering.py가 읽는다) — 결과물 A의 위치·원문 칸이 쓴다
    number_read: str | None = None
    number_source: str | None = None
    number_len: int = 0
    number_set: str | None = None
    noise_kind: str | None = None  # 잡음 표시(noise.py) — 저절로 삭제된 줄은 판단 줄이 아니라 결과물 A의 삭제 줄이다
    noise_reason: str = ""  # 그 줄에 적은 사유 — 빈 글이면 정한 문구(output_labels.noise_remarks)
    from_heading: bool = False  # 제목에서 바꾼 조항 문장(F8b) — 타자 번호가 처음부터 번호다(numbering)
    caption_figure_id: int | None = None  # 캡션을 같이 쓰는 그림의 첫 그림(F7 ⑥) — 그림 이름(table_labels.build_figure_labels)이 읽는다


@dataclass(frozen=True)
class CaptionRefInfo:
    """옛 문서 글 안의 표·그림 참조 하나(caption_refs 행) — 자리는 블록 좌표, 대상은 표 id 또는 그림 블록 id(둘 다 없으면 대상 없음)."""

    id: int
    block_id: int
    start: int
    end: int
    kind: str  # table | figure
    number: int | None  # 원문 번호 — 자리 참조("아래 표")는 None
    target_table_id: int | None
    target_block_id: int | None
    state: str  # linked | detached


@dataclass(frozen=True)
class DecisionInfo:
    unit_id: int
    disposition: str
    move_target_code: str
    reason: str
    status: str
    hold_reason: str
    confirmed_by: str | None
    confirmed_at: datetime | None


@dataclass(frozen=True)
class TargetInfo:
    id: int
    target_doc_id: int
    slot_key: str | None
    wi_step: int | None
    wi_part: str | None
    section_path: str
    order_index: int
    indent_level: int  # 사람이 정한 깊이 그대로 — 번호를 셀 때 outputs가 앞줄 깊이 + 1로 눌러 읽는다
    number_style: str  # 번호 | 생략 | 주석 — 칸 새 문장은 outputs가 표의 값으로 읽는다
    lang: str
    kind: str
    confirmed_text: str
    ai_text: str
    change_type: str | None
    origin: str
    new_unit_id: int | None
    translation_source_unit_id: int | None  # 은퇴한 단위면 스냅숏 단위에 없다 — 번역은 보류로 남는다
    parent_target_id: int | None
    cell_row: int | None
    cell_col: int | None
    grid: dict[str, int] | None
    status: str
    hold_reason: str
    warnings: tuple[dict[str, str], ...]
    confirmed_by: str | None
    confirmed_at: datetime | None
    source_unit_ids: tuple[int, ...]  # 출처 순서(seq)
    remark: str  # 사람이 적은 메모 — include_text=False면 빈 글


@dataclass(frozen=True)
class TargetDocInfo:
    id: int
    code: str
    title: str
    doc_type: str
    parent_id: int | None
    entrance: str
    is_equipment_sop: bool
    order_index: int
    manual_order: bool
    na_slots: dict[str, str]  # 칸 키 → N/A 사유
    steps: tuple[tuple[int, str], ...]  # (단계 번호, 제목) 번호 순
    outline: DocOutline  # 이 문서의 골격 사본 — SOP가 아니면 빈 골격
    # 참조로 찾은 상위 SOP id(SOP 번호 순) — 직접 상위가 없는 WI만 채운다(load_ref_parent_ids)
    ref_parent_ids: tuple[int, ...] = ()

    @property
    def effective_parent_ids(self) -> tuple[int, ...]:
        """실효 상위 — 직접 정한 상위가 이기고, 없으면 참조로 찾은 SOP 전부. 상위를 읽는 곳은 모두 이것(또는 첫째)을 본다."""
        return (self.parent_id,) if self.parent_id is not None else self.ref_parent_ids

    @property
    def effective_parent_id(self) -> int | None:
        """상위 하나만 받는 곳(결과물 C 머리 · AI 라벨 · 목록 순서)의 상위 — 직접 상위, 없으면 번호 순 첫 참조 SOP."""
        return next(iter(self.effective_parent_ids), None)


@dataclass(frozen=True)
class BundleSnapshot:
    """묶음 한 시점의 결과물 재료 — 단위는 각 문서 최신 추출의 활성 단위(옛·새 문서 모두), 판단은 그 단위의 것."""

    bundle: BundleInfo
    documents: dict[int, DocumentInfo]
    tables: dict[int, TableInfo]
    blocks: dict[int, BlockInfo]
    units: dict[int, UnitInfo]
    decisions: dict[int, DecisionInfo]
    pair_of: dict[int, int]  # 활성 단위 id → 짝 id — 짝이 없는 단위는 키가 없다(한 짝 = 한 줄)
    targets: dict[int, TargetInfo]
    target_docs: dict[int, TargetDocInfo]
    caption_refs: tuple[CaptionRefInfo, ...] = ()  # 옛·새 문서 최신 추출의 참조 전부(떼어 낸 것 포함), 블록·시작 순
    # 사람이 숨긴 New 구역의 새 문장(F9) — 기본으로는 targets에서 이미 빠져 있다(결과물 · 검토 조건이 보지 않는다, keep_hidden이면 남는다)
    hidden_target_ids: frozenset[int] = frozenset()
    # 사람이 정한 한/영 짝 표(table_counterparts) — 영어 표 id → 한글 표 id, "짝 없음"은 뺀다. 짝 표는 이름 하나를 함께 쓴다(F10)
    table_counterparts: Mapping[int, int] = dataclass_field(default_factory=dict)
    # Old 문서의 1수준 제목 단위(title_exclusion) — 그 가운데 사람이 정하지 않은 것은 제외(제목)으로 읽는다(F8-R3 · D11, get_cover_status)
    top_heading_ids: frozenset[int] = frozenset()


def select_latest_extractions(*conditions: ColumnElement[bool]) -> Select[Any]:
    """문서마다 가장 새 추출 id — 다시 추출하면 이전 추출은 읽기 전용으로 남으므로 결과물은 최신 추출만 본다(설계 §6.3).

    바깥 질의도 Document·Extraction을 조인하므로 자동 상관(correlate)을 끈다 — 켜 두면 문서 행마다의 하위 질의가 된다.
    """
    return (
        select(func.max(Extraction.id))
        .join(Document, Document.id == Extraction.document_id)
        .where(*conditions)
        .group_by(Extraction.document_id)
        .correlate(None)
    )


def _apply_hidden(
    targets: dict[int, TargetInfo], decisions: dict[int, DecisionInfo], units: dict[int, UnitInfo], hidden: frozenset[int]
) -> tuple[dict[int, TargetInfo], dict[int, DecisionInfo], frozenset[int]]:
    """숨긴 새 문장을 빼고, 그 문장에만 이어진 Old 줄의 판단을 미배정으로 읽는다(D10) — 저장된 행은 그대로다.

    결과물 · 검토 조건은 이 스냅숏만 보므로 숨긴 문장은 어디에도 나가지 않고 그 Old 줄은 한 번도 정하지 않은 줄과 같은 모양이 된다.
    판단 단위는 묶인 칸 문장 · 캡션이면 그 표 · 그림 단위다(`hidden_sections.load_reopened_unit_ids`와 같은 규칙).
    셋째 값은 그렇게 다시 할 일이 된 판단 단위 — 사람이 이은 줄이라 제외(제목)으로 읽지 않는다(load_bundle_snapshot).
    """
    links = [
        (units[unit_id].group_unit_id or unit_id, target.id)
        for target in targets.values()
        for unit_id in target.source_unit_ids
    ]
    decided = {
        unit_id for unit_id, decision in decisions.items()
        if decision.status == "confirmed" and decision.disposition == "assigned"
    }
    reopened = find_reopened_unit_ids(links, hidden_target_ids=hidden, decided_unit_ids=decided)
    kept = {target_id: target for target_id, target in targets.items() if target_id not in hidden}
    reread = {
        unit_id: replace(decision, disposition=UNASSIGNED, status=UNASSIGNED, confirmed_by=None, confirmed_at=None)
        if unit_id in reopened else decision
        for unit_id, decision in decisions.items()
    }
    return kept, reread, reopened


async def load_bundle_snapshot(
    session: AsyncSession, bundle_id: int, *, include_text: bool = True, keep_hidden: bool = False
) -> BundleSnapshot:
    """묶음의 결과물 재료를 읽는다 — DB 표마다 질의 한 번이라 질의 수는 단위·문장 수와 무관하다.

    사람이 숨긴 New 구역의 새 문장은 싣지 않고 그 문장에만 이어진 Old 줄은 미배정으로 읽는다(F9 · D10, `_apply_hidden`).
    keep_hidden=True는 저장된 그대로 읽는다 — 문서의 순서를 굳히는 길(freeze_order)처럼 모든 새 문장의 자리를 써야 할 때만.

    include_text=False면 단위 글자와 새 문장의 확정·AI 글자를 DB에서 읽지 않고 빈 글로 채운다(원문 전체를 싣지 않고 구조·상태만
    필요한 검토 요청 조건용). 그 필드는 미적재 열이라 같은 세션에서 읽으면 안 되므로, 글자가 필요한 결과물은 기본값을 쓴다.
    다만 이어진(linked) 참조가 있으면 참조 경고(outputs.build_renumbering)가 같은 판정을 내도록 캡션 단위 글과 참조 문장을
    출처로 둔 새 문장 글만 질의 두 번으로 더 읽는다 — 참조 수만큼이고 원문 전체가 아니다.

    표마다 따로 읽으므로 먼저 묶음 행에 공유 잠금(FOR SHARE)을 건다 — 쓰기는 모두 같은 행을 FOR UPDATE로 먼저 잠그므로
    Postgres READ COMMITTED에서도 질의들이 한 시점을 본다(sqlite는 잠금 구문이 없다). 잠금은 트랜잭션 끝까지 가므로 읽기 전용
    경로는 읽은 뒤 바로 트랜잭션을 끝낸다. 잠금이 없는 sqlite를 위해 뒤 질의는 첫 질의가 읽은 추출로만 거른다.
    """
    bundle_row = (
        await session.execute(
            select(Bundle.id, Bundle.title, Bundle.status, Bundle.is_synthetic, Bundle.created_by, Bundle.created_at)
            .where(Bundle.id == bundle_id)
            .with_for_update(read=True)
        )
    ).one_or_none()
    if bundle_row is None:  # 멤버 검사 뒤 묶음 삭제의 FOR UPDATE를 기다리다 깨어나면 행이 없다
        raise_rule(404, "bundle_not_found")
    documents, document_by_extraction = await _load_documents(session, bundle_id)
    extraction_ids = list(document_by_extraction)

    tables = {
        table_id: TableInfo(
            table_id, table_index, n_rows, n_cols, parent_id=parent_id,
            document_id=document_by_extraction[extraction_id].id,
        )
        for table_id, table_index, n_rows, n_cols, parent_id, extraction_id in await session.execute(
            select(
                SourceTable.id, SourceTable.table_index, SourceTable.n_rows, SourceTable.n_cols,
                SourceTable.parent_table_id, SourceTable.extraction_id,
            ).where(SourceTable.extraction_id.in_(extraction_ids))
        )
    }
    # 표가 없는 묶음은 짝 표도 없다 — 읽지 않는다(질의 하나를 아끼고, 표 없는 옛 스키마 자료를 head 코드로 읽는 이행 시험도 지난다)
    table_counterparts = dict(
        (
            await session.execute(
                select(TableCounterpart.table_id, TableCounterpart.source_table_id).where(
                    TableCounterpart.extraction_id.in_(extraction_ids), TableCounterpart.source_table_id.is_not(None)
                )
            )
        ).tuples().all()
    ) if tables else {}
    # 안쪽 표가 놓인 바깥 칸(신호 place) — 안쪽 표가 있을 때만 신호를 읽는다(결과물 A 위치의 앞붙이, F2)
    inner_ids = [table.id for table in tables.values() if table.parent_id is not None]
    if inner_ids:
        for table_id, signals in await select_in_chunks(
            session, lambda chunk: select(SourceTable.id, SourceTable.signals).where(SourceTable.id.in_(chunk)), inner_ids
        ):
            if (place := read_table_place(signals)) is not None:
                tables[table_id] = replace(tables[table_id], place=place[:2])
    block_rows = (
        await session.execute(
            select(
                SourceBlock.id, SourceBlock.extraction_id, SourceBlock.seq, SourceBlock.part, SourceBlock.kind,
                SourceBlock.page, SourceBlock.page_basis, SourceBlock.section_label, SourceBlock.table_id,
                SourceBlock.row_index, SourceBlock.col_index, SourceBlock.row_span,
                SourceBlock.image_part.is_not(None).label("has_image"),
            ).where(SourceBlock.extraction_id.in_(extraction_ids))
        )
    ).all()
    blocks = {
        row.id: BlockInfo(
            id=row.id, part=row.part, kind=row.kind, page=row.page, page_basis=row.page_basis,
            section_label=row.section_label,
            table_index=tables[row.table_id].table_index if row.table_id is not None else None,
            table_id=row.table_id, row_index=row.row_index, col_index=row.col_index, has_image=bool(row.has_image),
            row_span=row.row_span,
        )
        for row in block_rows
    }
    block_by_seq = {(row.extraction_id, row.seq): row.id for row in block_rows}

    unit_statement = select(Unit).where(Unit.extraction_id.in_(extraction_ids), Unit.status == UNIT_ACTIVE)
    if not include_text:
        unit_statement = unit_statement.options(defer(Unit.text))
    units: dict[int, UnitInfo] = {}
    for unit in await session.scalars(unit_statement):
        document = document_by_extraction[unit.extraction_id]
        units[unit.id] = UnitInfo(
            id=unit.id, document_id=document.id, display_id=compute_display_id(document, unit), kind=unit.kind,
            lang=unit.lang, text=unit.text if include_text else "", group_unit_id=unit.group_unit_id, table_id=unit.table_id,
            row_index=unit.row_index, order_key=build_unit_order_key(document, unit),
            block_id=unit.spans[0][0] if unit.spans else block_by_seq[(unit.extraction_id, unit.pos_seq)],
            spans=tuple((block_id, start, end) for block_id, start, end in unit.spans), noise_kind=unit.noise_kind,
            noise_reason=unit.noise_reason,
            number_read=unit.number_read, number_source=unit.number_source, number_len=unit.number_len,
            number_set=unit.number_set, from_heading=unit.from_heading, caption_figure_id=unit.caption_figure_id,
        )
    caption_refs = tuple(
        CaptionRefInfo(
            id=ref.id, block_id=ref.block_id, start=ref.start, end=ref.end, kind=ref.kind, number=ref.number,
            target_table_id=ref.target_table_id, target_block_id=ref.target_block_id, state=ref.state,
        )
        for ref in await session.scalars(
            select(CaptionRef)
            .where(CaptionRef.extraction_id.in_(extraction_ids))
            .order_by(CaptionRef.block_id, CaptionRef.start)
        )
    )
    referring_unit_ids: set[int] = set()
    if not include_text and any(ref.state == REF_LINKED for ref in caption_refs):
        units = await _fill_caption_texts(session, units)
        linked = [ref for ref in caption_refs if ref.state == REF_LINKED]
        referring_unit_ids = set(match_covering_units(linked, units.values()).values())

    decisions = {
        decision.unit_id: DecisionInfo(
            unit_id=decision.unit_id, disposition=decision.disposition, move_target_code=decision.move_target_code,
            reason=decision.reason, status=decision.status, hold_reason=decision.hold_reason,
            confirmed_by=decision.confirmed_by, confirmed_at=decision.confirmed_at,
        )
        for decision in await session.scalars(select(UnitDecision).where(UnitDecision.bundle_id == bundle_id))
        if decision.unit_id in units  # 은퇴한 단위의 판단은 이력이다
    }
    pair_of = {
        unit_id: pair_id
        for pair_id, unit_id in await session.execute(
            select(UnitPairMember.pair_id, UnitPairMember.unit_id)
            .join(Unit, Unit.id == UnitPairMember.unit_id)
            .where(Unit.extraction_id.in_(extraction_ids), Unit.status == UNIT_ACTIVE)
        )
    }
    old_document_ids = {document.id for document in documents if document.side == "old"}
    for unit in units.values():
        if unit.document_id in old_document_ids and unit.id not in decisions:
            # 옛 단위의 판단 행은 단위와 함께 생기므로, 없으면 단위를 읽은 뒤 문서가 지워진 것이다(잠금 없는 sqlite) — 미배정으로 읽는다
            decisions[unit.id] = DecisionInfo(
                unit_id=unit.id, disposition=UNASSIGNED, move_target_code="", reason="", status=UNASSIGNED,
                hold_reason="", confirmed_by=None, confirmed_at=None,
            )
    targets = await _load_targets(session, bundle_id, units.keys(), include_text, referring_unit_ids)
    hidden = await load_hidden_target_ids(session, bundle_id)
    reopened: frozenset[int] = frozenset()
    if hidden and not keep_hidden:
        targets, decisions, reopened = _apply_hidden(targets, decisions, units, hidden)
    # 다시 할 일이 된 제목은 위에서 판단이 미배정으로 읽혀도 사람이 이은 줄이다 — 제외(제목)의 재료에서 뺀다(get_cover_status와 같은 순서)
    top_heading_ids = await load_top_heading_ids(
        session, [extraction_id for extraction_id, document in document_by_extraction.items() if document.side == "old"]
    ) - reopened
    return BundleSnapshot(
        bundle=BundleInfo(**bundle_row._asdict()),
        documents={
            document.id: DocumentInfo(
                id=document.id, side=document.side, doc_code=document.doc_code, doc_version=document.doc_version,
                title=document.title, file_name=document.file_name, status=document.status, order=order,
                language_layout=document.language_layout,
            )
            for order, document in enumerate(documents)
        },
        tables=tables,
        blocks=blocks,
        units=units,
        decisions=decisions,
        pair_of=pair_of,
        targets=targets,
        target_docs=await load_target_docs(session, bundle_id),
        caption_refs=caption_refs,
        hidden_target_ids=hidden,
        table_counterparts=table_counterparts,
        top_heading_ids=top_heading_ids,
    )


async def _fill_caption_texts(session: AsyncSession, units: dict[int, UnitInfo]) -> dict[int, UnitInfo]:
    """글자 없이 읽은 단위 중 캡션 단위에만 글을 채운다 — 캡션 머리 번호로 참조를 판정한다(질의 한 번)."""
    caption_ids = [unit.id for unit in units.values() if unit.kind == CAPTION_KIND]
    if not caption_ids:
        return units
    texts = dict((await session.execute(select(Unit.id, Unit.text).where(Unit.id.in_(caption_ids)))).tuples().all())
    return {unit_id: replace(unit, text=texts.get(unit_id, "")) for unit_id, unit in units.items()}


def list_confirmer_ids(snap: BundleSnapshot) -> set[str]:
    """스냅숏의 판단·새 문장을 확정한 사람의 로그인 ID — 결과물이 이름을 붙일 대상이다."""
    login_ids = {decision.confirmed_by for decision in snap.decisions.values()}
    login_ids |= {target.confirmed_by for target in snap.targets.values()}
    return {login_id for login_id in login_ids if login_id}


async def load_people_names(session: AsyncSession, login_ids: Collection[str]) -> dict[str, str]:
    """로그인 ID → 표시 이름 — 활성 직원만, 이름이 비면 한글 이름, 둘 다 비면 뺀다(질의 한 번).

    결과물 A·Excel의 "확정한 사람"용이다. 디렉터리에 없거나 퇴직한 사람은 빠져 결과물이 ID만 적는다(제품 명세 §7.13 줄 규칙 (7)).
    AI 페이로드에는 쓰지 않는다 — 결과물에만 필요한 정보다.
    """
    if not login_ids:
        return {}
    rows = await session.execute(
        select(Employee.login_id, Employee.name, Employee.korean_name).where(
            Employee.login_id.in_(list(login_ids)), Employee.active.is_(True)
        )
    )
    return {login_id: name or korean_name for login_id, name, korean_name in rows if name or korean_name}


async def _load_documents(session: AsyncSession, bundle_id: int) -> tuple[list[Document], dict[int, Document]]:
    """묶음 문서(옛 문서 먼저, 같은 쪽 안에서는 id 순)와 문서마다 최신 추출 id → 문서 — 한 질의라 둘이 같은 시점이다.

    다시 추출하면 이전 추출은 읽기 전용으로 남으므로 결과물은 최신 추출만 본다(설계 §6.3). 추출이 없는 문서(거절·실패)는 목록에만 있다.
    """
    latest = select(func.max(Extraction.id)).where(Extraction.document_id == Document.id).scalar_subquery()
    rows = (await session.execute(select(Document, latest).where(Document.bundle_id == bundle_id))).tuples().all()
    documents = sorted(
        (document for document, _ in rows), key=lambda document: (0 if document.side == "old" else 1, document.id)
    )
    return documents, {extraction_id: document for document, extraction_id in rows if extraction_id is not None}


async def _load_targets(
    session: AsyncSession, bundle_id: int, unit_ids: Collection[int], include_text: bool,
    referring_unit_ids: Collection[int] = (),
) -> dict[int, TargetInfo]:
    """새 문장과 출처(출처 순서) — 출처는 스냅숏 단위만 남긴다.

    include_text=False여도 referring_unit_ids(참조 문장 단위)를 출처나 번역 출처로 둔 새 문장의 확정·AI 글은 읽는다(질의 한 번).

    질의마다 따로 읽으므로 그 사이에 커밋된 쪼개기 편집이 새 단위를 출처로 이을 수 있다. 그런 연결은 다음 조회에 보이고,
    이번 결과물은 읽은 단위만으로 계산한다(없는 단위를 가리켜 결과물 전체가 실패하지 않게).
    """
    sources: dict[int, list[int]] = defaultdict(list)
    for target_id, unit_id in await session.execute(
        select(TargetSource.target_id, TargetSource.unit_id)
        .join(TargetSentence, TargetSentence.id == TargetSource.target_id)
        .where(TargetSentence.bundle_id == bundle_id)
        .order_by(TargetSource.target_id, TargetSource.seq)
    ):
        if unit_id in unit_ids:
            sources[target_id].append(unit_id)
    target_statement = select(TargetSentence).where(TargetSentence.bundle_id == bundle_id)
    if not include_text:
        target_statement = target_statement.options(
            defer(TargetSentence.confirmed_text), defer(TargetSentence.ai_text), defer(TargetSentence.remark)
        )
    ref_texts: dict[int, tuple[str, str]] = {}
    if not include_text and referring_unit_ids:
        referring = sorted(referring_unit_ids)
        sourced = select(TargetSource.target_id).where(TargetSource.unit_id.in_(referring))
        ref_texts = {
            target_id: (confirmed, ai)
            for target_id, confirmed, ai in await session.execute(
                select(TargetSentence.id, TargetSentence.confirmed_text, TargetSentence.ai_text).where(
                    TargetSentence.bundle_id == bundle_id,
                    or_(TargetSentence.id.in_(sourced), TargetSentence.translation_source_unit_id.in_(referring)),
                )
            )
        }
    targets = {
        target.id: TargetInfo(
            id=target.id, target_doc_id=target.target_doc_id, slot_key=target.slot_key, wi_step=target.wi_step,
            wi_part=target.wi_part, section_path=target.section_path, order_index=target.order_index,
            indent_level=target.indent_level, number_style=target.number_style, lang=target.lang, kind=target.kind,
            confirmed_text=target.confirmed_text if include_text else "", ai_text=target.ai_text if include_text else "",
            change_type=target.change_type, origin=target.origin, new_unit_id=target.new_unit_id,
            translation_source_unit_id=target.translation_source_unit_id, parent_target_id=target.parent_target_id, cell_row=target.cell_row, cell_col=target.cell_col,
            grid=target.grid, status=target.status, hold_reason=target.hold_reason, warnings=tuple(target.warnings),
            confirmed_by=target.confirmed_by, confirmed_at=target.confirmed_at,
            source_unit_ids=tuple(sources.get(target.id, ())), remark=target.remark if include_text else "",
        )
        for target in await session.scalars(target_statement)
    }
    for target_id, (confirmed, ai) in ref_texts.items():
        if target_id in targets:
            targets[target_id] = replace(targets[target_id], confirmed_text=confirmed, ai_text=ai)
    return targets


async def load_target_docs(session: AsyncSession, bundle_id: int) -> dict[int, TargetDocInfo]:
    """묶음의 새 문서 전부와 칸 N/A·WI 단계·골격 사본 — 스냅숏이 쓰고 AI 후보 만들기도 직접 읽는다(질의 네 번)."""
    na_slots: dict[int, dict[str, str]] = defaultdict(dict)
    for doc_id, slot_key, reason in await session.execute(
        select(TargetDocNaSlot.target_doc_id, TargetDocNaSlot.slot_key, TargetDocNaSlot.reason)
        .join(TargetDoc, TargetDoc.id == TargetDocNaSlot.target_doc_id)
        .where(TargetDoc.bundle_id == bundle_id)
    ):
        na_slots[doc_id][slot_key] = reason
    steps: dict[int, list[tuple[int, str]]] = defaultdict(list)
    for doc_id, step_no, title in await session.execute(
        select(WiStep.target_doc_id, WiStep.step_no, WiStep.title)
        .join(TargetDoc, TargetDoc.id == WiStep.target_doc_id)
        .where(TargetDoc.bundle_id == bundle_id)
        .order_by(WiStep.target_doc_id, WiStep.step_no)
    ):
        steps[doc_id].append((step_no, title))
    docs = list(await session.scalars(select(TargetDoc).where(TargetDoc.bundle_id == bundle_id)))
    outlines = await load_doc_outlines(session, [doc.id for doc in docs])
    ref_parents = await load_ref_parent_ids(session, bundle_id, docs)
    return {
        doc.id: TargetDocInfo(
            id=doc.id, code=doc.code, title=doc.title, doc_type=doc.doc_type, parent_id=doc.parent_id,
            entrance=doc.entrance, is_equipment_sop=doc.is_equipment_sop, order_index=doc.order_index,
            manual_order=doc.manual_order, na_slots=dict(na_slots.get(doc.id, {})), steps=tuple(steps.get(doc.id, ())),
            outline=outlines[doc.id], ref_parent_ids=ref_parents.get(doc.id, ()),
        )
        for doc in docs
    }


async def load_ref_parent_ids(session: AsyncSession, bundle_id: int, docs: Collection[TargetDoc]) -> dict[int, tuple[int, ...]]:
    """참조로 찾은 상위 — 직접 상위가 없는 WI마다, 그 WI 번호를 확정 참조 줄로 든 New SOP 문서의 id(SOP 번호 순).

    저장하지 않고 읽을 때 센다(B13): 올린 SOP 파일의 활성 REF 단위 가운데 사람 · 쪼개기가 확정한 번호만 본다.
    번호는 normalize_ref_code로 견준다. docs는 그 묶음의 새 문서 전부다(질의 한 번 더).
    """
    wi_ids: dict[str, list[int]] = defaultdict(list)
    for doc in docs:
        if doc.doc_type == "wi" and doc.parent_id is None:
            wi_ids[normalize_ref_code(doc.code)].append(doc.id)
    sop_codes = {doc.id: doc.code for doc in docs if doc.doc_type == "sop"}
    if not wi_ids or not sop_codes:
        return {}
    in_bundle = Document.bundle_id == bundle_id
    rows = await session.execute(
        select(Document.target_doc_id, UnitRef.number)
        .select_from(Unit)
        .join(UnitRef, UnitRef.unit_id == Unit.id)
        .join(Extraction, Extraction.id == Unit.extraction_id)
        .join(Document, Document.id == Extraction.document_id)
        .where(
            in_bundle, Document.side == "new", Document.status == "ready", Document.target_doc_id.in_(sop_codes),
            Unit.status == UNIT_ACTIVE, Unit.lang == REF_LANG, UnitRef.state == REF_CONFIRMED, UnitRef.number != "",
            Unit.extraction_id.in_(select_latest_extractions(in_bundle)),
        )
    )
    parents: dict[int, set[int]] = defaultdict(set)
    for sop_id, number in rows:
        for wi_id in wi_ids.get(normalize_ref_code(number), ()):
            parents[wi_id].add(sop_id)
    return {wi_id: tuple(sorted(ids, key=lambda sop_id: (sop_codes[sop_id], sop_id))) for wi_id, ids in parents.items()}


# --- 진행 숫자 ---


class RowProgress(BaseModel):
    """줄(짝 하나·짝 없는 판단 단위 하나) 상태별 수 — 배정 화면의 줄과 같은 규칙. 묶인 칸 문장은 표 줄에 들어 세지 않는다.

    confirmed = assigned + deleted + moved(정한 줄의 처분). 그림 줄은 위 모두에서 빠지고 figures_*에만 든다 — 검토 조건은 그림까지 본다.
    제외(제목) 줄(사람이 정하지 않은 1수준 제목뿐인 줄, F8-R3 · D11)은 어느 칸에도 들지 않는다(total에서도 빠진다).
    single_language는 줄이 아니라 단위 수다 — 두 언어 문서에서 짝도 다른 언어 새 문장도 없는 글(문장·제목, 배정한 묶음의 캡션).
    """

    total: int = 0
    unassigned: int = 0
    confirmed: int = 0
    on_hold: int = 0
    assigned: int = 0
    deleted: int = 0
    moved: int = 0
    figures_total: int = 0
    figures_decided: int = 0
    single_language: int = 0


# 정한 줄의 처분 → RowProgress의 칸
_DECIDED_FIELDS = {"assigned": "assigned", "delete": "deleted", "move_external": "moved"}


def _select_old_units(bundle_ids: Collection[int], *columns: Any) -> Select[Any]:
    """묶음들의 옛 문서·활성·최신 추출 단위에 짝 구성원을 바깥 조인한 질의."""
    in_bundles = Document.bundle_id.in_(list(bundle_ids))
    return (
        select(*columns)
        .select_from(Unit)
        .join(Extraction, Extraction.id == Unit.extraction_id)
        .join(Document, Document.id == Extraction.document_id)
        .outerjoin(UnitPairMember, UnitPairMember.unit_id == Unit.id)
        .where(
            in_bundles, Document.side == "old", Unit.status == UNIT_ACTIVE,
            Unit.extraction_id.in_(select_latest_extractions(in_bundles)),
        )
    )


def select_judged_units(bundle_ids: Collection[int], *columns: Any) -> Select[Any]:
    """묶음들의 판단 단위(옛 문서·활성·최신 추출·묶이지 않은 단위, 판단 행 있음, 잡음 표시 없음)에 짝 구성원을 바깥 조인한 질의.

    잡음 표시(목차 줄)는 판단 줄이 아니라 남은 수·진행 숫자에서 빠진다(output_rows._list_judged_units와 같은 규칙).
    """
    return (
        _select_old_units(bundle_ids, *columns)
        .join(UnitDecision, UnitDecision.unit_id == Unit.id)
        .where(Unit.group_unit_id.is_(None), Unit.noise_kind.is_(None))
    )


# 줄 열쇠 — 짝이 있으면 짝 하나가 한 줄, 없으면 단위 하나가 한 줄. 단위 id에 음수를 붙여 짝 id와 겹치지 않게 한다
ROW_KEY = func.coalesce(UnitPairMember.pair_id, -Unit.id)


def _is_other_language(target_lang: ColumnElement[str]) -> ColumnElement[bool]:
    """새 문장이 단위와 다른 언어로 쓰였는지 — 그림·표 같은 neutral 새 문장은 다른 언어로 치지 않는다."""
    return and_(target_lang != Unit.lang, target_lang != NEUTRAL)


def _select_other_language_links() -> tuple[Select[Any], Select[Any]]:
    """(단위, 그 단위의 다른 언어 새 문장) 질의 둘 — 출처 연결과 번역 출처. load_bundle_progress의 두 exists와 같은 뜻이다."""
    is_other = _is_other_language(TargetSentence.lang)
    return (
        select(Unit.id, TargetSentence.id)
        .select_from(TargetSource)
        .join(TargetSentence, TargetSentence.id == TargetSource.target_id)
        .join(Unit, Unit.id == TargetSource.unit_id)
        .where(is_other),
        select(Unit.id, TargetSentence.id)
        .select_from(TargetSentence)
        .join(Unit, Unit.id == TargetSentence.translation_source_unit_id)
        .where(is_other),
    )


async def _load_hidden_language_unit_ids(session: AsyncSession, hidden: Collection[int]) -> frozenset[int]:
    """다른 언어 새 문장이 모두 숨긴 구역에 있는 단위 — 한 언어 숫자는 그 문장이 없는 것처럼 센다(D10).

    요약(`output_rows.count_single_language`)은 숨긴 문장이 빠진 스냅숏을 보므로 SQL 사본도 같은 값이어야 한다. 숨긴 문장에 닿은
    단위만 다시 읽어 목록이 짧다 — 숨긴 문장 id 전부를 질의 하나에 싣지 않는다.
    """
    if not hidden:
        return frozenset()
    statements = _select_other_language_links()
    touched: set[int] = set()
    for statement in statements:
        rows = await select_in_chunks(
            session, lambda chunk, statement=statement: statement.where(TargetSentence.id.in_(chunk)), hidden
        )
        touched.update(row[0] for row in rows)
    shown: set[int] = set()
    for statement in statements:
        rows = await select_in_chunks(
            session, lambda chunk, statement=statement: statement.where(Unit.id.in_(chunk)), touched
        )
        shown.update(unit_id for unit_id, target_id in rows if target_id not in hidden)
    return frozenset(touched - shown)


async def _load_excluded_units(session: AsyncSession, bundle_ids: Collection[int]) -> dict[int, set[int]]:
    """묶음 → 제외(제목)인 단위(F8-R3 · D11) — 사람이 정하지 않은(저장 상태 미배정) 1수준 제목. 없는 묶음은 열쇠가 없다.

    정하지 않은 제목 단위만 읽고(질의 한 번) 그 가운데 1수준을 가린다(`title_exclusion.find_top_heading_ids` — 질의 많아야 둘).
    다시 할 일이 된 제목(D10)은 저장 상태가 확정이라 들지 않는다.
    """
    rows = (
        await session.execute(
            select_judged_units(bundle_ids, Document.bundle_id, *TITLE_COLUMNS).where(
                *TITLE_CONDITIONS, UnitDecision.status == UNTOUCHED_STATUS
            )
        )
    ).all()
    top = await find_top_heading_ids(session, rows)
    excluded: dict[int, set[int]] = defaultdict(set)
    for row in rows:
        if row.id in top:
            excluded[row.bundle_id].add(row.id)
    return excluded


def _batch_by_excluded(
    bundle_ids: Collection[int], excluded: Mapping[int, Collection[int]], limit: int = IN_CHUNK_SIZE
) -> list[tuple[list[int], list[int]]]:
    """줄 진행 질의 하나에 실을 (묶음들, 그 묶음들의 제외(제목) 단위) — 제외 단위 id가 한 질의에 limit을 넘지 않게 묶음을 나눈다.

    보통은 한 덩이다. 제외 단위가 아주 많은 묶음 하나는 혼자 한 덩이가 된다(바인드 매개변수 한도 안쪽).
    """
    batches: list[tuple[list[int], list[int]]] = []
    for bundle_id in sorted(bundle_ids):
        unit_ids = sorted(excluded.get(bundle_id, ()))
        if batches and len(batches[-1][1]) + len(unit_ids) <= limit:
            batches[-1][0].append(bundle_id)
            batches[-1][1].extend(unit_ids)
        else:
            batches.append(([bundle_id], unit_ids))
    return batches


async def load_bundle_progress(session: AsyncSession, bundle_ids: Collection[int]) -> dict[int, RowProgress]:
    """묶음별 줄 진행 숫자 — 묶음 수와 무관하게 질의 서넛에 숨긴 구역 읽기 한 번(묶음 목록·개요·관리 목록이 함께 쓴다).

    숨긴 구역이 있으면 그 문장에 닿은 단위를 더 읽는다(다시 할 일 · 한 언어 숫자, D10) — 숨긴 것이 없는 묶음은 질의가 늘지 않는다.
    제외(제목)(F8-R3 · D11)은 정하지 않은 제목 단위를 한 번 읽고 그 가운데 1수준을 가려 줄 상태에 얹는다 — 정하지 않은 제목이 없으면
    질의 하나가 늘 뿐이다.
    """
    progress = {bundle_id: RowProgress() for bundle_id in bundle_ids}
    if not bundle_ids:
        return progress
    # 숨긴 New 문장에만 이어진 줄은 다시 할 일이다(D10) — 숨긴 구역이 없으면 질의 한 번이 더 들 뿐이다
    hidden = await load_hidden_targets(session, bundle_ids)
    reopened = await load_reopened_unit_ids(session, bundle_ids, hidden)
    excluded = await _load_excluded_units(session, bundle_ids)
    # 정한 줄의 처분은 구성 단위 가운데 앞선 것. 처분이 없는 단위(정하지 않은 줄의 단위, 정한 줄에 섞인 제외(제목) 단위)는 순번이 맨 뒤라
    # 줄의 처분을 정하지 않는다 — 짝의 한쪽이 제외(제목)이고 다른 쪽을 지웠으면 그 줄은 삭제다(프런트 progress-model pickRowDisposition과 같다)
    no_disposition = len(ROW_DISPOSITION_ORDER)
    disposition_rank = case(
        {name: rank for rank, name in enumerate(ROW_DISPOSITION_ORDER)}, value=UnitDecision.disposition,
        else_=no_disposition,
    )
    counted: list[Row[Any]] = []
    for batch_ids, batch_excluded in _batch_by_excluded(bundle_ids, excluded):
        # 줄의 상태는 구성 단위 중 가장 덜 끝난 것(pick_row_status와 같은 규칙) — 상태 순번의 최솟값으로 고른다.
        # 사람이 정하지 않은 1수준 제목은 제외(제목) — 순번이 맨 뒤라 줄의 단위가 모두 제외일 때만 줄이 제외다(get_cover_status와 같은 규칙)
        status_rank = case(
            {status: rank for rank, status in enumerate(ROW_STATUS_ORDER)},
            value=exclude_status(reopen_status(UnitDecision.status, Unit.id, reopened), Unit.id, batch_excluded),
        )
        row_ranks = (
            select_judged_units(
                batch_ids, Document.bundle_id, func.min(status_rank).label("rank"),
                func.min(disposition_rank).label("disposition"),
                func.max(case((Unit.kind == FIGURE_KIND, 1), else_=0)).label("is_figure"),
            )
            .group_by(Document.bundle_id, ROW_KEY)
            .subquery()
        )
        columns = (row_ranks.c.bundle_id, row_ranks.c.rank, row_ranks.c.disposition, row_ranks.c.is_figure)
        counted.extend((await session.execute(select(*columns, func.count()).group_by(*columns))).all())
    for bundle_id, rank, disposition, is_figure, count in counted:
        status = ROW_STATUS_ORDER[rank]
        if status == EXCLUDED_STATUS:  # 제외(제목) 줄은 진행 숫자에 들지 않는다
            continue
        is_decided = status == "confirmed"
        if is_figure:
            fields = ["figures_total", *(["figures_decided"] if is_decided else [])]
        else:
            # 처분이 하나도 없는 정한 줄은 배정으로 센다(전부터의 규칙)
            decided = ROW_DISPOSITION_ORDER[disposition if disposition < no_disposition else 0]
            fields = ["total", status, *([_DECIDED_FIELDS[decided]] if is_decided else [])]
        row_progress = progress[bundle_id]
        for field in fields:
            setattr(row_progress, field, getattr(row_progress, field) + count)

    has_other_language_target = or_(
        exists().where(TargetSentence.translation_source_unit_id == Unit.id, _is_other_language(TargetSentence.lang)),
        exists()
        .where(TargetSource.unit_id == Unit.id, TargetSentence.id == TargetSource.target_id)
        .where(_is_other_language(TargetSentence.lang)),
    )
    # 숨긴 구역의 새 문장은 다른 언어 새 문장으로 치지 않는다(D10) — 다른 언어 문장이 거기에만 있는 단위는 다시 한 언어다
    veiled = await _load_hidden_language_unit_ids(session, hidden)
    lacks_other_language = or_(~has_other_language_target, Unit.id.in_(sorted(veiled))) if veiled else ~has_other_language_target
    # 묶이지 않은 글 단위와, 판단이 배정인 묶음에 딸린 캡션(output_rows.count_single_language와 같은 규칙)
    group_decision = aliased(UnitDecision)
    # 숨긴 곳에만 이어진 묶음은 미배정으로 읽으므로(reopened) 그 캡션도 세지 않는다
    is_assigned_group = and_(group_decision.disposition == "assigned", Unit.group_unit_id.not_in(sorted(reopened)))
    is_counted_kind = or_(
        and_(Unit.group_unit_id.is_(None), Unit.kind.in_(SINGLE_LANGUAGE_KINDS)),
        and_(Unit.kind == CAPTION_KIND, is_assigned_group),
    )
    for bundle_id, count in await session.execute(
        _select_old_units(bundle_ids, Document.bundle_id, func.count())
        .outerjoin(group_decision, group_decision.unit_id == Unit.group_unit_id)
        .where(
            # 참조 줄(REF)은 한 줄뿐인 글이라 짝이 없어도 세지 않는다
            UnitPairMember.pair_id.is_(None), is_counted_kind, Unit.lang != REF_LANG, Unit.noise_kind.is_(None),
            Document.language_layout.in_(TWO_LANGUAGE_LAYOUTS), lacks_other_language,
        )
        .group_by(Document.bundle_id)
    ):
        progress[bundle_id].single_language = count
    return progress


async def count_unacked_missing_text(session: AsyncSession, bundle_id: int) -> int:
    """아직 닫지 않은 확인 필요 경고(추출 누락 의심) 수 — 문서마다 최신 추출의 것만 센다(이전 추출은 읽기 전용 이력)."""
    count = await session.scalar(
        select(func.count())
        .select_from(ExtractionWarning)
        .where(
            ExtractionWarning.extraction_id.in_(select_latest_extractions(Document.bundle_id == bundle_id)),
            ExtractionWarning.needs_ack.is_(True),
            ExtractionWarning.acked_at.is_(None),
        )
    )
    return count or 0
