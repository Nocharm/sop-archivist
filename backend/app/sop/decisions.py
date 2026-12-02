"""사람의 판단 — 관계 묶음 저장(닫힘·위치·언어·글자·변경 종류·중복 배정 검사), 일괄 처분, 배정 지우기, 단위 목록 (스펙 §6.7–6.9, §7.7)."""

from collections import Counter, defaultdict
from collections.abc import Collection, Hashable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Annotated, Any, Literal, NamedTuple, NoReturn, Self

from pydantic import BaseModel, Field, StringConstraints, model_validator
from sqlalchemy import Select, delete, func, insert, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased
from sqlalchemy.orm.util import AliasedClass

from app.clock import now
from app.sop.ai.adoption import judge_unused_suggestions, record_group_adoption, record_unit_adoption, reject_suggestions
from app.sop.ai.apply import OFFERED_KINDS
from app.sop.captions import CAPTION_KIND
from app.sop.checks import check_sentence
from app.sop.constants import HEADING_TARGET, SLOT_HEADING, TEXT_TARGET_KINDS
from app.sop.decision_steps import UndoMetaIn
from app.sop.detach import (
    CONFIRMED,
    ON_HOLD,
    ORIGIN_NEW_DOC,
    ORIGIN_TRANSLATION,
    DetachReport,
    apply_slot_heading_status,
    detach_units,
    find_cell_bystanders,
    is_unassigned,
    list_bystander_units,
    load_source_target_ids,
    reset_target,
    sweep_translations,
)
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.groups import (
    BUNDLE_UNIT_KINDS,
    TABLE_UNIT_KINDS,
    DecisionOut,
    GroupOut,
    build_group_out,
    collect_component,
    select_in_chunks,
)
from app.sop.hidden_sections import load_reopened_unit_ids, reopen_status
from app.sop.membership import ensure_editable, lock_bundle
from app.sop.models import (
    AiJob,
    AiSuggestion,
    Bundle,
    Document,
    Extraction,
    SourceBlock,
    SourceTable,
    TargetDoc,
    TargetDocNaSlot,
    TargetSentence,
    TargetSource,
    TargetTextHistory,
    Unit,
    UnitDecision,
    WiStep,
)
from app.sop.numbering import get_content_start, get_hidden_len, is_source_text, strip_number
from app.sop.outline import DocOutline, load_doc_outlines
from app.sop.pair_link import count_change_sources, load_pair_of, pick_change_source
from app.sop.pair_settle import settle_pairs
from app.sop.refs import REF_LANG
from app.sop.schemas import NO_NUL, NoNulStr
from app.sop.segment import detect_language, has_visible_char
from app.sop.status import get_cover_status, split_excluded
from app.sop.title_exclusion import load_top_heading_ids
from app.sop.table_link import is_cell_text_same, load_new_cell_starts, read_unit_content_start
from app.sop.target_placement import (
    Arranged,
    NewTarget,
    Spot,
    arrange_new_targets,
    freeze_order,
    get_default_style,
    insert_after,
    open_gap,
    restyle_moved,
)
from app.sop.tobe import MAX_DB_INT, is_within_slot
from app.sop.units import UNIT_ACTIVE, compute_display_id

DbId = Annotated[int, Field(ge=1, le=MAX_DB_INT)]
CellIndex = Annotated[int, Field(ge=0, le=MAX_DB_INT)]
DEFAULT_UNITS_PAGE = 200
MAX_UNITS_PAGE = 1000
MAX_BULK_UNITS = 2000  # 머리말·구조 제목 정리를 한 번에(R4)
ORIGIN_UNITS = "units"
NEUTRAL = "neutral"
# 문장 새 문장의 출처가 될 수 있는 단위 — 그림은 그림 새 문장, 표는 표 새 문장으로만 간다(R28)
SENTENCE_SOURCE_KINDS = ("sentence", "heading", "cell_sentence")
# 칸 제목에 이을 수 있는 글 단위(제품 명세 §7.13 칸 제목) — 칸 문장은 표의 처분을 따른다
SLOT_HEADING_SOURCE_KINDS = ("heading", "sentence")


# --- 요청·응답 ---


class UnitDecisionIn(BaseModel):
    unit_id: DbId
    revision: DbId
    # unassigned는 보낼 곳 없는 보류 — action이 hold일 때만 된다(_check_dispositions)
    disposition: Literal["assigned", "delete", "move_external", "unassigned"]
    move_target_code: NoNulStr = Field("", max_length=100)
    reason: NoNulStr = Field("", max_length=2000)


class GridIn(BaseModel):
    rows: int = Field(ge=1, le=500)
    cols: int = Field(ge=1, le=100)


class PositionIn(BaseModel):
    """새 문장이 칸 안에서 놓일 자리 — 그 새 문장 바로 뒤, None이면 칸의 맨 앞(끌어다 놓기 설계 §8)."""

    after_target_id: DbId | None  # 기본값 없음 — 키를 빼면 형식 오류다


class TargetIn(BaseModel):
    """새 문장 하나의 저장 뒤 모습. 기존 새 문장에서 비운(None) 문서·글자·언어·격자·칸 자리는 지금 값을 둔다.

    자리(칸 키·WI 단계·부분)는 None도 뜻이 있는 값(WI의 칸 없음, 단계 없음)이라 보낸 그대로 쓴다.
    칸 제목(slot_heading)은 글·언어를 비워 보낸다 — 서버가 칸 이름·출처 언어로 채운다(제품 명세 §7.13 칸 제목).
    변경 종류는 받지 않는다 — 서버가 구조·글·표 모양으로 정한다(_decide_change_type). 옛 화면이 보낸 change_type은 무시된다.
    """

    key: str = Field(min_length=1, max_length=40)  # 요청 안 식별자 — 칸 새 문장이 parent_key로 표 새 문장을 가리킨다
    id: DbId | None = None
    revision: DbId | None = None
    target_doc_id: DbId | None = None  # 새로 만들 때 필수
    slot_key: str | None = Field(None, max_length=100)
    wi_step: DbId | None = None
    wi_part: Literal["instruction", "why"] | None = None
    # heading은 이미 있는 입구 2 제목 새 문장(새로 올린 New 문서의 제목, F8)을 가리킬 때만 — 새로 만들 수는 없다(_plan_target).
    # 이미 있는 제목 새 문장을 가리키며 이 칸을 비우면(기본값) 제목으로 읽는다
    kind: Literal["sentence", "heading", "table", "figure", "slot_heading"] = "sentence"
    lang: Literal["ko", "en", "ref", "neutral"] | None = None
    text: Annotated[str, StringConstraints(max_length=20000), NO_NUL] | None = None
    # 사람이 적는 메모 — None이면 지금 값을 둔다(출처 없는 새 문장에도 적을 수 있다)
    remark: Annotated[str, StringConstraints(max_length=2000), NO_NUL] | None = None
    source_unit_ids: list[DbId] = Field(max_length=200)
    parent_key: str | None = Field(None, max_length=40)
    cell_row: CellIndex | None = None
    cell_col: CellIndex | None = None
    grid: GridIn | None = None
    # 문장 사이에 놓은 자리 — 없으면 지금처럼(끝에 붙이거나 결과물 정렬 키). 칸이 바뀌는 최상위 문장만 받는다(_check_positions)
    position: PositionIn | None = None

    @model_validator(mode="after")
    def check_id_with_revision(self) -> Self:
        if (self.id is None) != (self.revision is None):
            raise ValueError("an existing target needs both id and revision")
        return self


class GroupSaveIn(BaseModel):
    action: Literal["confirm", "hold"]
    hold_reason: NoNulStr = Field("", max_length=2000)
    units: list[UnitDecisionIn] = Field(max_length=500)
    targets: list[TargetIn] = Field(max_length=2000)
    removed_target_ids: list[DbId] = Field(default_factory=list, max_length=2000)
    # 지울 새 문장 → 화면이 본 revision(선택). 단위를 싣지 않는 저장(번역만 지우기)은 단위 revision이 막지 못해 이것으로 견준다
    removed_revisions: dict[DbId, DbId] = Field(default_factory=dict, max_length=2000)
    # 짝의 한쪽만 이을 때 남는 쪽을 따로 줄로 — 그 단위가 든 짝을 이 저장 안에서 푼다(pair_settle). 판단은 바꾸지 않는다
    release_unit_ids: list[DbId] = Field(default_factory=list, max_length=500)
    # 사람이 받은 AI 제안(Assign의 Use) — 그 제안이 덮는 판단·입구 2 새 문장에 이어 두면 채택 기록이 그대로·고침·버림을 정한다
    # (설계 2026-11-19-ai-suggest-only D2). AI는 판단을 쓰지 않으니 제안과 판단을 잇는 것은 이 저장뿐이다
    suggestion_id: DbId | None = None
    undo: UndoMetaIn | None = None


class BulkUnitIn(BaseModel):
    unit_id: DbId
    revision: DbId


class BulkDecisionIn(BaseModel):
    action: Literal["delete", "move_external", "clear"]  # clear는 reason · move_target_code를 읽지 않는다(clear_units)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000), NO_NUL] = ""  # 선택 — 비면 결과물이 처분 이름으로 적는다
    move_target_code: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100), NO_NUL] = ""
    units: list[BulkUnitIn] = Field(min_length=1, max_length=MAX_BULK_UNITS)
    undo: UndoMetaIn | None = None

    @model_validator(mode="after")
    def check_move_target(self) -> Self:
        if self.action == "move_external" and not self.move_target_code:
            raise ValueError("move_target_code is required to move units to another document")
        return self


class ClearIn(BaseModel):
    unit_id: DbId
    revision: DbId
    undo: UndoMetaIn | None = None


class ResetIn(BaseModel):
    revision: DbId  # 묶음 revision
    document_id: DbId | None = None  # 없으면 묶음 전체
    dry_run: bool = False  # true면 건수만 계산하고 아무것도 바꾸지 않는다
    undo: UndoMetaIn | None = None


class ResetOut(BaseModel):
    """초기화가 (dry_run이면 하게 될) 바꾼 건수 — 확인 창이 이 건수를 그대로 보인다."""

    dry_run: bool
    unassigned_units: int  # 미배정으로 돌아간 단위
    deleted_targets: int  # 지운 새 문장
    held_units: int  # 같은 관계 묶음이라 보류로 간 단위(다른 문서 것 포함)
    held_targets: int  # 보류로 간 새 문장


class UnitDecisionRowOut(BaseModel):
    unit_id: int
    decision: DecisionOut


class UnitRowOut(BaseModel):
    unit_id: int
    document_id: int
    display_id: str
    kind: str
    lang: str
    text: str
    # text에서 내용이 시작하는 자리 — 문단 번호가 번호 칸으로 갔으면 그 뒤, 아니면 0(문서 보기의 number.content_start와 같은 값)
    content_start: int
    table_id: int | None
    row_index: int | None
    group_unit_id: int | None
    # 한/영 짝 — /documents/{id}/view의 units[].pair_id와 같은 뜻(제안·확정 짝 모두), 짝이 없으면 None
    pair_id: int | None
    # 커버 상태 — 묶인 칸 문장은 그룹 단위의 상태(get_cover_status). 제외(제목)도 여기서는 unassigned다(아래 title_excluded)
    status: str
    # 제외(제목) — 사람이 정하지 않은 1수준 제목(F8-R3 · D11, status.is_title_excluded). 화면이 이 값으로 표시와 진행 수를 가른다.
    # status를 네 값 그대로 두는 것은 화면의 "미배정이면 …" 판정(고르기 · 잇기 · 지우기)이 그대로 돌게 하려는 것이다(status.split_excluded)
    title_excluded: bool = False
    # 단위 자신의 판단 행 — 묶인 칸 문장의 판단 행은 늘 미배정이다(처분은 그룹 단위가 담는다)
    decision: DecisionOut
    target_ids: list[int]
    # 그 새 문장들이 있는 New 문서(target_docs) — 겹치지 않게 id 순. Assign 문서 대시보드가 받는 New 문서를 센다
    target_doc_ids: list[int] = []
    # 표·그림 단위의 새 문장 아래 캡션 새 문장이 있다 — 써 넣은 캡션(출처 없음)도 센다. 화면의 "캡션 필요"·남은 수가 쓴다
    has_caption_target: bool = False
    # 캡션 하나를 같이 쓰는 그림 묶음의 첫 그림(F7 ⑥) — 그 그림의 캡션이 이 그림의 캡션이다. 화면의 "캡션 필요"·남은 수가 쓴다
    caption_figure_id: int | None = None


class UnitsPageOut(BaseModel):
    total: int
    items: list[UnitRowOut]


# --- 검사에 쓰는 지금 모습 ---


_SlotKey = tuple[int, str, str]  # (새 문서, 칸 키, 언어) — 칸 제목이 하나뿐인 범위


@dataclass
class _State:
    units: dict[int, Unit]  # 보낸 단위와 그 칸 문장(U*)
    decisions: dict[int, UnitDecision]  # 보낸 단위의 판단
    cells: dict[int, list[int]]  # 표 단위 → 묶인 활성 칸 문장
    captions: dict[int, list[int]]  # 표·그림 단위 → 묶인 활성 캡션
    group_of: dict[int, int]  # 묶인 칸 문장·캡션 → 표·그림 단위
    existing: dict[int, TargetSentence]  # 보낸 기존 새 문장과 지울 새 문장
    removed: set[int]  # 지울 새 문장
    sources: dict[int, set[int]]  # 기존 새 문장 → 지금 출처 단위
    translation_sources: dict[int, TargetSentence]  # 번역 → 그 출처 새 문장(지금 값). 출처가 이미 없어진 번역은 빠진다
    translation_texts: dict[int, str]  # 번역 출처 단위 → 글자 — 번역의 문장 검사가 읽는다. 은퇴한 단위도 든다
    member_unit_ids: set[int]  # 보낸 단위와 묶인 칸 문장·캡션 전부(은퇴한 것 포함) — 닫힘 검사의 경계
    # U*와 기존 새 문장에서 출발한 지금의 연결 요소(collect_component — 묶음 읽기·떼어 내기와 같은 그래프)
    component_units: set[int]
    component_targets: set[int]
    docs: dict[int, TargetDoc]
    outlines: dict[int, DocOutline]  # 새 문서 → 골격 사본(SOP가 아니면 빈 골격)
    na_slots: dict[int, list[str]]
    steps: dict[int, set[int]]
    table_shapes: dict[int, tuple[int, int]]  # 원문 표 id → (행 수, 열 수)
    cell_positions: dict[int, tuple[int, int]]  # 칸 문장 → 블록의 (행, 열)
    pair_of: dict[int, int]  # 보낸 단위(와 칸 문장) → 한/영 짝 id — 짝 없는 단위는 키가 없다. 새로 놓이는 짝의 기본값이 본다
    slot_headings: dict[_SlotKey, TargetSentence]  # 이 묶음의 칸 제목 전부 — (새 문서, 칸 키, 언어)마다 하나
    slot_heading_sources: dict[int, list[int]]  # 칸 제목 → 지금 출처 단위(seq 순)
    slot_heading_decisions: dict[int, UnitDecision]  # 칸 제목 출처 단위 → 판단 — 칸 제목 상태를 다시 정할 때 다른 문서 출처도 본다
    anchors: dict[int, TargetSentence]  # 보낸 position.after_target_id가 가리키는 이 묶음의 새 문장 — 없는 id는 빠진다
    # 보낸 그림 중 첫 그림의 캡션을 같이 쓰는 그림(F7 ⑥) — 첫 그림에 활성 캡션 단위가 있으면 제 캡션 새 문장 없이 확정된다
    shared_captioned: set[int] = field(default_factory=set)
    # 이미 쓴 New 표의 칸 새 문장 → 그 글의 내용 시작 자리(번호 칸 번호 뒤) — 표째 잇기의 칸 글 비교가 읽는다(F4-R3, table_link.load_new_cell_starts)
    new_cell_starts: dict[int, int] = field(default_factory=dict)


class _Place(NamedTuple):
    """새 문장의 자리 — 번역이 출처를 따르는 범위다. 절 경로는 저장이 바꾸지 않아 여기 없고 sweep_translations가 옮긴다."""

    doc_id: int
    slot_key: str | None
    wi_step: int | None
    wi_part: str | None
    cell_row: int | None
    cell_col: int | None
    parent_id: int | None


@dataclass
class _Plan:
    """새 문장 하나의 저장 뒤 모습 — 검사가 채우고 쓰기가 그대로 옮긴다."""

    item: TargetIn
    row: TargetSentence | None
    doc: TargetDoc
    origin: str
    sources: list[int]
    lang: str
    text: str
    grid: dict[str, int] | None
    cell_row: int | None
    cell_col: int | None
    parent: "_Plan | None" = None
    is_cell: bool = False  # 표·그림 새 문장 아래 자식(칸·캡션) — 순서·번호에 들지 않고 부모를 따른다
    is_caption: bool = False  # 칸 좌표 없는 자식 문장(captions.is_caption_target과 같은 꼴)
    change_type: str | None = None
    # 칸 제목만 — 저장 뒤 출처 전부(다른 문서 출처 포함, seq 순). None이면 sources다(_resolve_slot_headings)
    link_sources: list[int] | None = None
    # 칸 제목만 — 보낸 행이 아닌 기존 칸 제목에 출처만 더한다. 글·표시는 그대로, 상태는 출처 판단에서 다시 정한다
    is_attach: bool = False


def _reject(reason: str, **context: object) -> NoReturn:
    """관계 묶음 저장 거절 — 422 invalid_group{reason, 문맥(keys·unit_ids·target_ids)}."""
    raise_rule(422, "invalid_group", reason=reason, **context)


def _find_duplicates(values: Iterable[Hashable]) -> list[Any]:
    return sorted(value for value, count in Counter(values).items() if count > 1)


async def _load_old_units(
    session: AsyncSession, bundle_id: int, unit_ids: Collection[int]
) -> dict[int, tuple[Unit, UnitDecision]]:
    """이 묶음 옛 문서의 활성 단위와 그 판단 — 아닌 id는 빠진다."""
    rows = await select_in_chunks(
        session,
        lambda chunk: select(Unit, UnitDecision)
        .join(UnitDecision, UnitDecision.unit_id == Unit.id)
        .join(Extraction, Extraction.id == Unit.extraction_id)
        .join(Document, Document.id == Extraction.document_id)
        .where(Unit.id.in_(chunk), Document.bundle_id == bundle_id, Document.side == "old", Unit.status == UNIT_ACTIVE),
        unit_ids,
    )
    return {unit.id: (unit, decision) for unit, decision in rows}


async def _load_decision_units(
    session: AsyncSession, bundle_id: int, unit_ids: Collection[int]
) -> dict[int, tuple[Unit, UnitDecision]]:
    """일괄 처분·배정 지우기의 단위 — 없으면 404, 묶인 칸 문장이면 422(처분은 그룹 단위가 담는다), 목차 줄이면 422 noise_unit."""
    loaded = await _load_old_units(session, bundle_id, unit_ids)
    missing = sorted(set(unit_ids) - set(loaded))
    if missing:
        raise_rule(404, "unit_not_found", unit_ids=missing)
    bound = sorted(unit_id for unit_id, (unit, _) in loaded.items() if unit.group_unit_id is not None)
    if bound:
        raise_rule(422, "bound_cell_sentence", unit_ids=bound)
    noise = sorted(unit_id for unit_id, (unit, _) in loaded.items() if unit.noise_kind is not None)
    if noise:
        raise_rule(422, "noise_unit", unit_ids=noise)
    return loaded


async def _load_state(session: AsyncSession, bundle_id: int, payload: GroupSaveIn) -> _State:
    """검사 1(보낸 단위·새 문장이 이 묶음 것인가)을 하며 검사에 쓸 지금 모습을 읽는다 — 질의 수는 단위 수와 무관하다."""
    sent_ids = [item.unit_id for item in payload.units]
    loaded = await _load_old_units(session, bundle_id, sent_ids)
    missing = sorted(set(sent_ids) - set(loaded))
    if missing:
        _reject("unknown_unit", unit_ids=missing)
    bound = sorted(unit_id for unit_id, (unit, _) in loaded.items() if unit.group_unit_id is not None)
    if bound:
        _reject("bound_cell_sentence", unit_ids=bound)
    # 잡음 표시 줄(목차)은 판단하지 않는다 — 먼저 목차 아님(편집 clear_noise)으로 보통 줄로 돌린다
    noise = sorted(unit_id for unit_id, (unit, _) in loaded.items() if unit.noise_kind is not None)
    if noise:
        _reject("noise_unit", unit_ids=noise)
    unknown_released = sorted(
        set(payload.release_unit_ids) - set(await _load_old_units(session, bundle_id, payload.release_unit_ids))
    )
    if unknown_released:
        _reject("unknown_unit", unit_ids=unknown_released)
    units = {unit_id: unit for unit_id, (unit, _) in loaded.items()}
    decisions = {unit_id: decision for unit_id, (_, decision) in loaded.items()}

    bundle_unit_ids = [unit_id for unit_id, unit in units.items() if unit.kind in BUNDLE_UNIT_KINDS]
    member_rows = await select_in_chunks(
        session, lambda chunk: select(Unit).where(Unit.group_unit_id.in_(chunk)), bundle_unit_ids
    )
    member_unit_ids = set(units) | {member.id for (member,) in member_rows}
    cells: dict[int, list[int]] = defaultdict(list)
    captions: dict[int, list[int]] = defaultdict(list)
    group_of: dict[int, int] = {}
    for (member,) in sorted(member_rows, key=lambda row: (row[0].pos_seq, row[0].pos_start, row[0].id)):
        if member.status != UNIT_ACTIVE:  # 은퇴한 묶인 단위는 출처가 될 수 없다(연결은 떼어 내기가 이미 뗐다)
            continue
        (captions if member.kind == CAPTION_KIND else cells)[member.group_unit_id].append(member.id)
        group_of[member.id] = member.group_unit_id
        units[member.id] = member

    existing_ids = [item.id for item in payload.targets if item.id is not None] + payload.removed_target_ids
    existing = {
        row[0].id: row[0]
        for row in await select_in_chunks(
            session,
            lambda chunk: select(TargetSentence).where(
                TargetSentence.id.in_(chunk), TargetSentence.bundle_id == bundle_id
            ),
            existing_ids,
        )
    }
    unknown = sorted(set(existing_ids) - set(existing))
    if unknown:
        _reject("unknown_target", target_ids=unknown)
    component_units, component_targets = await collect_component(session, unit_ids=units, target_ids=existing)
    sources: dict[int, set[int]] = defaultdict(set)
    for target_id, unit_id in await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.target_id, TargetSource.unit_id).where(TargetSource.target_id.in_(chunk)),
        existing,
    ):
        sources[target_id].add(unit_id)
    translation_unit_ids = {row.translation_source_unit_id for row in existing.values()} - {None}
    translation_rows = await select_in_chunks(
        session, lambda chunk: select(Unit.id, Unit.text).where(Unit.id.in_(chunk)), translation_unit_ids
    )
    source_ids = await load_source_target_ids(
        session, [row.id for row in existing.values() if row.origin == ORIGIN_TRANSLATION]
    )
    source_rows = await select_in_chunks(
        session, lambda chunk: select(TargetSentence).where(TargetSentence.id.in_(chunk)), set(source_ids.values())
    )
    source_by_id = {row[0].id: row[0] for row in source_rows}

    docs ={doc.id: doc for doc in await session.scalars(select(TargetDoc).where(TargetDoc.bundle_id == bundle_id))}
    na_slots: dict[int, list[str]] = defaultdict(list)
    for doc_id, slot_key in await session.execute(
        select(TargetDocNaSlot.target_doc_id, TargetDocNaSlot.slot_key)
        .join(TargetDoc, TargetDoc.id == TargetDocNaSlot.target_doc_id)
        .where(TargetDoc.bundle_id == bundle_id)
    ):
        na_slots[doc_id].append(slot_key)
    steps: dict[int, set[int]] = defaultdict(set)
    for doc_id, step_no in await session.execute(
        select(WiStep.target_doc_id, WiStep.step_no)
        .join(TargetDoc, TargetDoc.id == WiStep.target_doc_id)
        .where(TargetDoc.bundle_id == bundle_id)
    ):
        steps[doc_id].add(step_no)
    slot_headings: dict[_SlotKey, TargetSentence] = {}
    slot_heading_sources: dict[int, list[int]] = defaultdict(list)
    slot_heading_decisions: dict[int, UnitDecision] = {}
    for row, unit_id, decision in await session.execute(
        select(TargetSentence, TargetSource.unit_id, UnitDecision)
        .outerjoin(TargetSource, TargetSource.target_id == TargetSentence.id)
        .outerjoin(UnitDecision, UnitDecision.unit_id == TargetSource.unit_id)
        .where(TargetSentence.bundle_id == bundle_id, TargetSentence.kind == SLOT_HEADING)
        .order_by(TargetSentence.id, TargetSource.seq)
    ):
        slot_headings[(row.target_doc_id, row.slot_key, row.lang)] = row
        if unit_id is not None:
            slot_heading_sources[row.id].append(unit_id)
            slot_heading_decisions[unit_id] = decision
    anchor_ids = {
        item.position.after_target_id for item in payload.targets if item.position is not None
    } - {None}
    anchors = {
        row[0].id: row[0]
        for row in await select_in_chunks(
            session,
            lambda chunk: select(TargetSentence).where(
                TargetSentence.id.in_(chunk), TargetSentence.bundle_id == bundle_id
            ),
            anchor_ids,
        )
    }
    return _State(
        units=units, decisions=decisions, cells=cells, captions=captions, group_of=group_of, existing=existing,
        removed=set(payload.removed_target_ids), sources=sources,
        translation_sources={
            target_id: source_by_id[source_id] for target_id, source_id in source_ids.items() if source_id in source_by_id
        },
        translation_texts={unit_id: text for unit_id, text in translation_rows},
        member_unit_ids=member_unit_ids, component_units=component_units, component_targets=component_targets,
        docs=docs, outlines=await load_doc_outlines(session, docs), na_slots=na_slots, steps=steps,
        table_shapes=await load_table_shapes(session, [units[unit_id] for unit_id in bundle_unit_ids if units[unit_id].kind in TABLE_UNIT_KINDS]),
        cell_positions=await load_cell_positions(session, [units[cell_id] for ids in cells.values() for cell_id in ids]),
        pair_of=await load_pair_of(session, units),
        slot_headings=slot_headings, slot_heading_sources=slot_heading_sources,
        slot_heading_decisions=slot_heading_decisions, anchors=anchors,
        shared_captioned=await _find_shared_captioned(session, units.values()),
        new_cell_starts=await load_new_cell_starts(
            session, [row for row in existing.values() if row.origin == ORIGIN_NEW_DOC and row.parent_target_id is not None]
        ),
    )


async def _find_shared_captioned(session: AsyncSession, units: Iterable[Unit]) -> set[int]:
    """첫 그림의 캡션을 같이 쓰는 그림 가운데 그 첫 그림에 활성 캡션 단위가 있는 것(F7 ⑥) — 프런트 caption-model의 같은 판단과 같다."""
    heads = {unit.id: unit.caption_figure_id for unit in units if unit.caption_figure_id is not None}
    if not heads:
        return set()
    captioned = set(
        await session.scalars(
            select(Unit.group_unit_id).where(
                Unit.group_unit_id.in_(set(heads.values())), Unit.status == UNIT_ACTIVE, Unit.kind == CAPTION_KIND
            )
        )
    )
    return {unit_id for unit_id, head in heads.items() if head in captioned}


async def load_table_shapes(session: AsyncSession, table_units: list[Unit]) -> dict[int, tuple[int, int]]:
    table_ids = {unit.table_id for unit in table_units if unit.table_id is not None}
    if not table_ids:
        return {}
    rows = await session.execute(
        select(SourceTable.id, SourceTable.n_rows, SourceTable.n_cols).where(SourceTable.id.in_(table_ids))
    )
    return {table_id: (n_rows, n_cols) for table_id, n_rows, n_cols in rows}


async def load_cell_positions(session: AsyncSession, cell_units: list[Unit]) -> dict[int, tuple[int, int]]:
    """칸 문장 → 그 칸 블록의 (행, 열). 칸 문장은 칸 블록 하나 안의 범위다."""
    cells_by_block: dict[int, list[int]] = defaultdict(list)
    for cell in cell_units:
        cells_by_block[cell.spans[0][0]].append(cell.id)
    rows = await select_in_chunks(
        session,
        lambda chunk: select(SourceBlock.id, SourceBlock.row_index, SourceBlock.col_index).where(
            SourceBlock.id.in_(chunk)
        ),
        cells_by_block,
    )
    return {
        cell_id: (row_index, col_index)
        for block_id, row_index, col_index in rows
        for cell_id in cells_by_block[block_id]
    }


# --- 검사 ---


def _check_request_shape(payload: GroupSaveIn) -> None:
    if not (payload.units or payload.targets or payload.removed_target_ids):
        _reject("empty")
    duplicate_units = _find_duplicates(item.unit_id for item in payload.units)
    if duplicate_units:
        _reject("duplicate_unit", unit_ids=duplicate_units)
    duplicate_keys = _find_duplicates(item.key for item in payload.targets)
    if duplicate_keys:
        _reject("duplicate_key", keys=duplicate_keys)
    duplicate_targets = _find_duplicates(
        [item.id for item in payload.targets if item.id is not None] + payload.removed_target_ids
    )
    if duplicate_targets:
        _reject("duplicate_target", target_ids=duplicate_targets)
    repeated = [item.key for item in payload.targets if _find_duplicates(item.source_unit_ids)]
    if repeated:
        _reject("duplicate_source", keys=repeated)


def _check_revisions(payload: GroupSaveIn, state: _State) -> None:
    """낡은 단위 판단·새 문장을 모두 모아 409 하나로 — 하나라도 낡으면 묶음의 어느 행도 바꾸지 않는다."""
    conflicts = [
        {"entity": "unit", "id": item.unit_id, "current_revision": state.decisions[item.unit_id].revision}
        for item in payload.units
        if item.revision != state.decisions[item.unit_id].revision
    ]
    conflicts += [
        {"entity": "target", "id": item.id, "current_revision": state.existing[item.id].revision}
        for item in payload.targets
        if item.id is not None and item.revision != state.existing[item.id].revision
    ]
    conflicts += [
        {"entity": "target", "id": target_id, "current_revision": state.existing[target_id].revision}
        for target_id in payload.removed_target_ids
        if payload.removed_revisions.get(target_id, state.existing[target_id].revision) != state.existing[target_id].revision
    ]
    if conflicts:
        raise_rule(409, "revision_conflict", conflicts=conflicts)


def _check_closure(payload: GroupSaveIn, state: _State) -> None:
    """닫힘 — 지금의 연결 요소(출처 연결과 표·칸 연결)에 든 새 문장은 모두 보냈고 단위는 모두 보낸 단위(와 칸 문장)이며,
    저장 뒤 출처도 보낸 단위 안이다.

    묶음 읽기·떼어 내기와 같은 그래프(collect_component)로 보므로 합침이나 표·칸을 반만 확정하거나 다른 단위의 새 문장을
    몰래 바꾸는 저장이 생기지 않는다(스펙 §6.8).
    """
    listed = {item.id for item in payload.targets if item.id is not None} | set(payload.removed_target_ids)
    outside_targets = state.component_targets - listed
    outside_units = state.component_units - state.member_unit_ids
    foreign_keys = [item.key for item in payload.targets if set(item.source_unit_ids) - state.units.keys()]
    if outside_targets or outside_units or foreign_keys:
        _reject(
            "not_closed", target_ids=sorted(outside_targets), unit_ids=sorted(outside_units), keys=foreign_keys
        )


def _check_dispositions(payload: GroupSaveIn, state: _State) -> None:
    """배정이면 그 단위(표는 칸 문장 포함)를 출처로 갖는 새 문장이 있고, 삭제·이동이면 없으며 사유가 있다.

    보낼 곳 없는 보류(unassigned)는 보류 저장에서만, 새 문장 없이 된다. 사유는 hold_reason이 맡는다.
    """
    sourced = {unit_id for item in payload.targets for unit_id in item.source_unit_ids}
    for item in payload.units:
        unit_ids = [item.unit_id]
        has_targets = bool({item.unit_id, *state.cells.get(item.unit_id, ())} & sourced)
        if item.disposition == "unassigned":
            if payload.action != "hold":
                _reject("hold_required", unit_ids=unit_ids)
            if has_targets:
                _reject("disposed_with_targets", unit_ids=unit_ids)
            continue
        if item.disposition == "assigned":
            if not has_targets:
                _reject("assigned_without_targets", unit_ids=unit_ids)
            continue
        if has_targets:
            _reject("disposed_with_targets", unit_ids=unit_ids)
        # 삭제·이동의 Remark는 선택이다 — 비면 결과물이 "삭제"·"이동"으로 적는다(요청서 4번, 사용자 결정 2026-11-19)
        if item.disposition == "move_external" and not item.move_target_code.strip():
            _reject("move_target_code_required", unit_ids=unit_ids)


def _check_location(item: TargetIn, doc: TargetDoc, state: _State) -> None:
    """SOP는 줄을 받는 종류의 N/A가 아닌 칸(상위 칸 N/A는 하위 칸도 덮는다, R8), WI는 부분과 선언된 단계(또는 단계 없음). 칸 제목은 SOP에만 있다.

    묶음 제목(group)과 자동 목록(auto_list) 항목에는 줄도 칸 제목도 놓지 못한다(slot_not_assignable).
    """
    keys = [item.key]
    if item.kind == SLOT_HEADING and doc.doc_type != "sop":
        _reject("slot_heading_not_allowed", keys=keys)
    if doc.doc_type == "sop":
        if item.wi_step is not None or item.wi_part is not None:
            _reject("invalid_location", keys=keys)
        if item.slot_key is None or state.outlines[doc.id].find(item.slot_key) is None:
            _reject("unknown_slot", keys=keys)
        if not state.outlines[doc.id].is_assignable(item.slot_key):
            _reject("slot_not_assignable", keys=keys)
        if any(is_within_slot(item.slot_key, na_slot) for na_slot in state.na_slots.get(doc.id, ())):
            _reject("na_slot", keys=keys)
        return
    if item.slot_key is not None:
        _reject("invalid_location", keys=keys)
    if item.wi_part is None:
        _reject("wi_part_required", keys=keys)
    if item.wi_step is not None and item.wi_step not in state.steps.get(doc.id, ()):
        _reject("unknown_wi_step", keys=keys)


def _check_locked(item: TargetIn, row: TargetSentence) -> None:
    """입구 2 새 문장은 새 문서 원문 그대로다 — 출처와 변경 종류만 바꾸고 자리·글자·언어·격자·칸 자리를 바꾸면 422."""
    is_changed = (
        (item.target_doc_id is not None and item.target_doc_id != row.target_doc_id)
        or (item.slot_key, item.wi_step, item.wi_part) != (row.slot_key, row.wi_step, row.wi_part)
        or (item.text is not None and item.text != row.confirmed_text)
        or (item.lang is not None and item.lang != row.lang)
        or (item.grid is not None and item.grid.model_dump() != row.grid)
        or (item.cell_row is not None and item.cell_row != row.cell_row)
        or (item.cell_col is not None and item.cell_col != row.cell_col)
    )
    if is_changed:
        _reject("match_target_locked", keys=[item.key])


def _read_place(row: TargetSentence) -> _Place:
    return _Place(row.target_doc_id, row.slot_key, row.wi_step, row.wi_part, row.cell_row, row.cell_col, row.parent_target_id)


def _get_saved_place(plan: _Plan) -> _Place:
    """기존 새 문장의 저장 뒤 자리 — 입구 2 새 문장은 자리가 잠겨 있어 지금 자리다."""
    if plan.origin == ORIGIN_NEW_DOC:
        return _read_place(plan.row)
    item = plan.item
    parent_id = plan.parent.row.id if plan.parent is not None and plan.parent.row is not None else None
    return _Place(plan.doc.id, item.slot_key, item.wi_step, item.wi_part, plan.cell_row, plan.cell_col, parent_id)


def _is_sent_at(item: TargetIn, place: _Place) -> bool:
    """보낸 자리가 place인가 — 비운 칸은 어느 자리와도 맞는다. 칸 키·단계·부분은 함께 비우거나 함께 맞아야 한다."""
    return (
        item.target_doc_id in (None, place.doc_id)
        and (item.slot_key, item.wi_step, item.wi_part) in ((None, None, None), place[1:4])
        and item.cell_row in (None, place.cell_row)
        and item.cell_col in (None, place.cell_col)
    )


def _settle_translation_place(plan: _Plan, by_row_id: dict[int, _Plan], state: _State) -> None:
    """번역의 저장 뒤 자리를 정한다 — 출처가 있으면 출처의 저장 뒤 자리다(스펙 §7.9). 사람은 글만 고치고, 행에 쓰는 것은 sweep_translations다.

    보내는 자리는 비었거나 지금 자리이거나 출처의 저장 뒤 자리여야 한다. 표를 옮기는 저장이 칸 번역을 묶음째 되보내면 셋 다 나온다.
    칸 부모 검사가 끝자리를 보도록 _link_cell_target보다 먼저 돈다.
    """
    row = plan.row
    places = [_read_place(row)]
    source = state.translation_sources.get(row.id)
    if source is not None:
        source_plan = by_row_id.get(source.id)
        places.append(_get_saved_place(source_plan) if source_plan is not None else _read_place(source))
    if plan.item.source_unit_ids or not any(_is_sent_at(plan.item, place) for place in places):
        _reject("translation_locked", keys=[plan.item.key])
    plan.doc, plan.cell_row, plan.cell_col = state.docs[places[-1].doc_id], places[-1].cell_row, places[-1].cell_col


def _check_source_kinds(item: TargetIn, state: _State, *, is_caption: bool, origin: str) -> None:
    """문장은 문장·제목·칸 문장에서, 칸 제목은 제목·문장에서, 표는 표 단위 하나에서, 그림은 그림 단위 하나에서 온다(R28).

    캡션 새 문장은 캡션 단위 하나에서 오거나 출처 없이 써 넣는다. 캡션 단위는 캡션 새 문장의 출처로만 된다(표·그림 명세 §3.2).
    입구 2 캡션은 새 문서가 캡션으로 읽은 글이라 옛 쪽에서 캡션으로 읽히지 않은 보통 문장 하나도 출처가 된다(§3.3).
    """
    kinds = [state.units[unit_id].kind for unit_id in item.source_unit_ids]
    if is_caption or CAPTION_KIND in kinds:
        caption_sources = (CAPTION_KIND, "sentence") if origin == ORIGIN_NEW_DOC else (CAPTION_KIND,)
        if not is_caption or len(kinds) > 1 or any(kind not in caption_sources for kind in kinds):
            raise_rule(422, "invalid_caption_target", keys=[item.key])
        return
    text_kinds = {
        "sentence": SENTENCE_SOURCE_KINDS, HEADING_TARGET: SENTENCE_SOURCE_KINDS, SLOT_HEADING: SLOT_HEADING_SOURCE_KINDS,
    }.get(item.kind)
    if text_kinds is not None:
        if any(kind not in text_kinds for kind in kinds):
            _reject("kind_mismatch", keys=[item.key])
        return
    allowed = TABLE_UNIT_KINDS if item.kind == "table" else ("figure",)
    if len(kinds) > 1 or any(kind not in allowed for kind in kinds):
        _reject(f"invalid_{item.kind}_target", keys=[item.key])


def _resolve_lang(item: TargetIn, row: TargetSentence | None, state: _State, text: str) -> str:
    """새 문장의 언어 — 출처와 달라도 거절하지 않는다(다르면 변경 종류가 번역이 된다, 제품 명세 §6.7). 표·그림은 중립.

    입구 2·번역 새 문장은 행의 언어로 잠겨 있어 보낸 값을 따르지 않는다. 그 밖에는 보낸 값, 비웠으면 기존 새 문장의 지금 값
    (TargetIn의 "비운 칸은 지금 값" — 출처 언어로 되돌리면 사람이 쓴 번역이 조용히 출처 언어가 된다), 새 새 문장은 출처가 한
    언어면 그 언어, 섞였으면 글자로 판정한다. 글자만 보지 않는 것은 영어 문장에 한글 낱말 하나만 있어도 KO로 판정되기 때문이다.
    문장의 중립은 보내지 않은 것으로 본다 — 중립 문장은 번역이 될 수 없고 결과물의 두 언어 판에 모두 나간다.
    칸 제목은 출처의 언어다 — 한글 제목은 한글 칸 제목에, 영어 제목은 영어 칸 제목에 붙으므로 출처 언어가 하나여야 한다.
    """
    if item.kind == SLOT_HEADING:
        langs = {state.units[unit_id].lang for unit_id in item.source_unit_ids}
        if len(langs) != 1:
            _reject("slot_heading_mixed_langs", keys=[item.key])
        return langs.pop()
    if item.kind not in TEXT_TARGET_KINDS:
        return NEUTRAL
    if row is not None and row.origin in (ORIGIN_NEW_DOC, ORIGIN_TRANSLATION):
        return row.lang
    if item.lang not in (None, NEUTRAL):
        return item.lang
    if row is not None and row.lang != NEUTRAL:
        return row.lang
    if not item.source_unit_ids:  # 써 넣은 캡션 — 출처 언어가 없어 글자로 판정한다
        return detect_language(text) or NEUTRAL
    langs = {state.units[unit_id].lang for unit_id in item.source_unit_ids}
    if len(langs) == 1:
        return langs.pop()
    return detect_language(text) or state.units[item.source_unit_ids[0]].lang


def _resolve_text(item: TargetIn, row: TargetSentence | None, doc: TargetDoc, state: _State) -> str:
    """확정 글자 — 비운 새 새 문장에 출처가 하나면 원문 그대로(그대로 보내기, 스펙 §7.7). 표·그림은 글자가 없다.

    비운 기존 새 문장은 지금 글을 두고, 아직 확정 글이 없는 AI 새 문장이면 제안 글로 확정한다.
    칸 제목은 그 문서 골격의 칸 이름이고 사람이 고치지 않는다 — 비우거나 칸 이름 그대로 보내야 한다(칸 키는 _check_location이 먼저 봤다).
    """
    keys = [item.key]
    if item.kind == SLOT_HEADING:
        label = state.outlines[doc.id].get_label(item.slot_key)
        if item.text and item.text != label:
            _reject("slot_heading_text_locked", keys=keys)
        return label
    if item.kind not in TEXT_TARGET_KINDS:
        if item.text:
            _reject(f"invalid_{item.kind}_target", keys=keys)
        return row.confirmed_text if row is not None else ""
    if item.text is not None:
        text = item.text
    elif row is not None:
        text = row.confirmed_text or row.ai_text
    elif len(item.source_unit_ids) == 1:
        # 글 없이 보낸 새 문장은 원문의 내용이다 — 문단 번호는 번호 칸의 것이라 따라가지 않는다(F5)
        unit = state.units[item.source_unit_ids[0]]
        text = strip_number(unit.text, unit)
    else:
        _reject("empty_text", keys=keys)
    if not has_visible_char(text):
        _reject("empty_text", keys=keys)
    return text


def _resolve_grid(item: TargetIn, row: TargetSentence | None) -> dict[str, int] | None:
    if item.kind != "table":
        if item.grid is not None:
            _reject("unexpected_grid", keys=[item.key])
        return None
    grid = item.grid.model_dump() if item.grid is not None else (row.grid if row is not None else None)
    if grid is None:
        _reject("invalid_table_target", keys=[item.key])
    return grid


def _plan_target(item: TargetIn, state: _State) -> _Plan:
    """검사 5–8(위치·언어·종류·글자) — 새 문장은 assign 문서에만 만들고, 입구 2 새 문장은 출처·변경 종류만, 번역 새 문장은 글만 바뀐다."""
    keys = [item.key]
    row = state.existing[item.id] if item.id is not None else None
    origin = row.origin if row is not None else ORIGIN_UNITS
    if row is not None and row.kind == HEADING_TARGET and "kind" not in item.model_fields_set:
        # 종류를 싣지 않고 가리킨 제목 새 문장은 그 새 문장 그대로다 — 제목은 문장처럼 잇고(F8-R2) 신규로 표시하므로, 문장 새 문장을
        # id · 출처만 실어 보내던 요청(신규 표시 · 여러 줄 잇기 · 하위 따라 잇기 · 낡은 화면)이 제목에도 그대로 된다. 종류를 실었으면 맞아야 한다
        item.kind = HEADING_TARGET
    if row is not None and item.kind != row.kind:
        _reject("match_target_locked" if origin == ORIGIN_NEW_DOC else "kind_locked", keys=keys)
    if row is None and item.kind == HEADING_TARGET:  # 제목 새 문장은 새로 올린 New 문서의 제목에서만 생긴다(match._plan_targets)
        _reject("kind_locked", keys=keys)
    doc_id = item.target_doc_id if item.target_doc_id is not None else (row.target_doc_id if row is not None else None)
    if doc_id is None:
        _reject("target_doc_required", keys=keys)
    doc = state.docs.get(doc_id)
    if doc is None:
        _reject("unknown_target_doc", keys=keys)
    cell_row = item.cell_row if item.cell_row is not None else (row.cell_row if row is not None else None)
    cell_col = item.cell_col if item.cell_col is not None else (row.cell_col if row is not None else None)
    has_parent = item.parent_key is not None or (row is not None and row.parent_target_id is not None)
    is_caption = item.kind == "sentence" and has_parent and cell_row is None and cell_col is None
    if row is not None and origin == ORIGIN_NEW_DOC:
        _check_locked(item, row)
    elif origin != ORIGIN_TRANSLATION:  # 번역의 자리는 출처를 봐야 해서 모든 계획이 선 뒤에 본다(_settle_translation_place)
        if doc.entrance == "match":
            _reject("match_doc_new_target", keys=keys)
        if not item.source_unit_ids and not is_caption:  # 캡션은 출처 없이 써 넣을 수 있다(표·그림 명세 §3.4)
            _reject("sources_required", keys=keys)
        _check_location(item, doc, state)
    _check_source_kinds(item, state, is_caption=is_caption, origin=origin)
    text = _resolve_text(item, row, doc, state)
    return _Plan(
        item=item, row=row, doc=doc, origin=origin, sources=list(item.source_unit_ids),
        lang=_resolve_lang(item, row, state, text), text=text, grid=_resolve_grid(item, row),
        cell_row=cell_row, cell_col=cell_col, is_caption=is_caption,
    )


def _reject_child(plan: _Plan) -> NoReturn:
    """칸 새 문장은 관계 묶음 거절(invalid_cell_target), 캡션 새 문장은 따로 된 규칙 코드다 — 화면이 까닭 문구를 따로 보인다."""
    if plan.is_caption:
        raise_rule(422, "invalid_caption_target", keys=[plan.item.key])
    _reject("invalid_cell_target", keys=[plan.item.key])


def _link_cell_target(plan: _Plan, by_key: dict[str, _Plan], state: _State) -> None:
    """검사 7 — 칸 새 문장은 같은 요청의 표 새 문장 아래, 같은 새 문서·자리, 격자 안, 출처는 그 표 단위에 묶인 칸 문장 하나.

    캡션 새 문장은 표·그림 새 문장 아래, 같은 새 문서·자리, 칸 좌표 없이, 출처는 그 묶음 단위에 묶인 캡션 단위 하나이거나
    없다(써 넣은 캡션, 표·그림 명세 §3.4). 칸 새 문장처럼 순서·번호에 들지 않고 부모를 따른다.
    기존 칸 새 문장의 부모는 바뀌지 않는다. 입구 2 칸 새 문장은 구조가 새 문서 그대로라 parent_key를 비워도 된다.
    칸 번역도 자리가 정해져 있어 비워도 되지만, 함께 지워질 표 아래에는 남을 수 없다(부모를 지우면 DB CASCADE로 같이 사라진다).
    """
    item, row = plan.item, plan.row
    current_parent = row.parent_target_id if row is not None else None
    if item.parent_key is None:
        is_kept = plan.origin == ORIGIN_NEW_DOC or (
            plan.origin == ORIGIN_TRANSLATION and current_parent not in state.removed
        )
        if current_parent is not None and not is_kept:
            _reject_child(plan)
        plan.is_cell = current_parent is not None
        if not plan.is_cell and (plan.cell_row is not None or plan.cell_col is not None):
            _reject_child(plan)
        return
    parent = by_key.get(item.parent_key)
    parent_kinds = ("table", "figure") if plan.is_caption else ("table",)
    if parent is None or parent.item.kind not in parent_kinds or item.kind != "sentence" or parent.doc.id != plan.doc.id:
        _reject_child(plan)
    if row is not None and (parent.row is None or parent.row.id != current_parent):
        _reject_child(plan)
    if not plan.is_caption:
        if plan.cell_row is None or plan.cell_col is None or parent.grid is None:
            _reject_child(plan)
        if plan.cell_row >= parent.grid["rows"] or plan.cell_col >= parent.grid["cols"]:
            _reject_child(plan)
    if plan.origin not in (ORIGIN_NEW_DOC, ORIGIN_TRANSLATION):
        location = (item.slot_key, item.wi_step, item.wi_part)
        parent_location = (parent.item.slot_key, parent.item.wi_step, parent.item.wi_part)
        bundle_unit_id = parent.sources[0] if parent.sources else None
        # 캡션은 출처가 없어도 된다(써 넣은 캡션) — 출처 수는 _check_source_kinds가 하나 이하로 봤다
        is_sourced = len(plan.sources) == 1 or (plan.is_caption and not plan.sources)
        if location != parent_location or not is_sourced or any(
            state.group_of.get(unit_id) != bundle_unit_id for unit_id in plan.sources
        ):
            _reject_child(plan)
    plan.parent, plan.is_cell = parent, True


def _decide_change_type(plan: _Plan, spread: Counter[tuple[int, int]], state: _State) -> str:
    """검사 9 — 구조에서 나오는 종류(번역 기원·칸 제목·신규·표·그림·합침·언어가 다름·나눔)가 먼저, 그다음 글자 비교(그대로·고침).

    종류는 사람이 고르지 않고 서버가 정한다(설계 2026-11-20-change-type-two D2). 언어가 다르면 번역이다(제품 명세 §6.7).
    나눔은 출처와 같은 언어의 새 문장만 센다(spread). 칸 제목은 출처가 둘 이상이어도(다른 문서의 같은 제목) 합침이 아니라
    heading이다(제품 명세 §7.13 칸 제목). 표는 여기서 그대로로 두고 칸 새 문장까지 본 뒤 _settle_table_types가 모양으로 정한다.
    """
    if plan.origin == ORIGIN_TRANSLATION:
        return "translated"
    if plan.item.kind == SLOT_HEADING:
        return "heading"
    if not plan.sources:
        return "new"
    if plan.item.kind in ("table", "figure"):
        return "as_is"
    # 같은 짝의 출처는 하나다 — 짝 KO+EN을 한 New에 이으면 같은 언어 출처와 견주고 다른 언어는 번역 이음이다(F1-R3)
    lang_of = {unit_id: state.units[unit_id].lang for unit_id in plan.sources}
    if count_change_sources(plan.sources, state.pair_of, lang_of) >= 2:
        return "merged"
    source_id = pick_change_source(plan.sources, plan.lang, lang_of)
    source_lang = state.units[source_id].lang
    # 참조 줄(REF)은 언어가 아니다 — 영어로 적힌 새 문서의 문장에 이어도 번역이 아니다
    if plan.lang != source_lang and not {NEUTRAL, REF_LANG} & {plan.lang, source_lang}:
        return "translated"
    if not plan.is_cell and spread[(source_id, plan.doc.id)] >= 2:
        return "split"
    source = state.units[source_id]
    # 번호를 뺀 내용과 같아도 그대로다 — 글자가 하나라도 다르면 결과물이 원문과 다른 글을 그대로라고 적지 않게 고침이다
    if is_source_text(plan.text, source):
        return "as_is"
    return "rewritten"


def _find_parent_plan(plan: _Plan, by_row_id: dict[int, _Plan]) -> _Plan | None:
    """칸 새 문장의 표 새 문장 — 입구 2 칸 새 문장은 parent_key 없이 지금 부모로 묶이므로 행의 부모도 본다."""
    if plan.parent is None and plan.row is not None and plan.row.parent_target_id is not None:
        return by_row_id.get(plan.row.parent_target_id)
    return plan.parent


def _keeps_table_shape(table: _Plan, children: Sequence[_Plan], state: _State) -> bool:
    """원문 표 모양을 지키는가(R27) — 격자가 원문과 같고, 칸 새 문장은 원래 칸 자리에 있고, 묶인 활성 칸 문장마다 칸 새 문장이 정확히 하나다.

    캡션은 칸 자리가 없어 모양과 무관하다. 입구 2 칸 새 문장이 칸 아닌 문장과 짝지어졌으면 자리를 견줄 칸이 없다.
    """
    unit = state.units[table.sources[0]]
    n_rows, n_cols = state.table_shapes[unit.table_id]
    if table.grid != {"rows": n_rows, "cols": n_cols}:
        return False
    counts: Counter[int] = Counter()  # 칸 문장 → 그것을 출처로 둔 칸 새 문장 수
    for child in children:
        counts.update(child.sources)
        if child.is_caption or len(child.sources) != 1 or state.group_of.get(child.sources[0]) != unit.id:
            continue
        if (child.cell_row, child.cell_col) != state.cell_positions[child.sources[0]]:
            return False
    return all(counts[cell_id] == 1 for cell_id in state.cells.get(unit.id, ()))


def _has_changed_cell(table: _Plan, children: Sequence[_Plan], state: _State) -> bool:
    """원문 칸에 이은 칸 새 문장 가운데 글이 다른 것이 있나(F4-R3) — 같은 글 정규화로 견준다(table_link.is_cell_text_same, AI 계획과 같은 판정).

    번호 · 글머리 · 공백 · 따옴표와 대시 모양 · 끝 마침표만 다른 칸, 양쪽에 같은 자동 번호가 붙은 칸은 표를 고침으로 만들지 않는다
    (번호 칸 번호는 원문 칸은 제 번호 열로, 이미 쓴 New 칸은 제 New 단위의 번호 열로 뗀 내용과도 견준다).
    표 새 문장의 원문 표 출처는 하나다(R28 — _check_source_kinds가 둘째를 422 invalid_table_target으로 막는다).
    """
    unit_id = table.sources[0]
    for child in children:
        if child.is_caption or len(child.sources) != 1 or state.group_of.get(child.sources[0]) != unit_id:
            continue
        source = state.units[child.sources[0]]
        # 이미 쓴 New 칸의 번호 열은 글이 보낸 그대로일 때만 믿는다(입구 2 글은 잠겨 있어 늘 같다)
        new_start = state.new_cell_starts.get(child.row.id, 0) if child.row is not None and child.text == child.row.confirmed_text else 0
        if not is_cell_text_same(source.text, child.text, read_unit_content_start(source), new_start):
            return True
    return False


def _settle_table_types(plans: list[_Plan], by_row_id: dict[int, _Plan], state: _State) -> None:
    """표 새 문장의 종류 — 원문 표 모양을 지키고 이은 칸 글이 같으면 그대로, 칸을 빼거나 옮기거나 격자를 바꿨거나 칸 글이 다르면 고침이다
    (설계 2026-11-20-change-type-two D2, F4-R3 — AI 계획 table_link.plan_table_link와 같은 판정).

    사유는 선택이다(판단 단위의 Remark). 칸 새 문장의 종류는 제 글로 정한다(_decide_change_type).
    """
    children: dict[str, list[_Plan]] = defaultdict(list)  # 표 새 문장 key → 그 칸·캡션 새 문장
    for plan in plans:
        parent = _find_parent_plan(plan, by_row_id)
        if parent is not None:
            children[parent.item.key].append(plan)
    for plan in plans:
        if plan.item.kind == "table" and plan.change_type == "as_is" and (
            not _keeps_table_shape(plan, children[plan.item.key], state)
            or _has_changed_cell(plan, children[plan.item.key], state)
        ):
            plan.change_type = "rewritten"


def _check_duplicates(payload: GroupSaveIn, plans: list[_Plan], state: _State) -> None:
    """검사 10 — 한 단위(칸 새 문장은 부모 표로 접어)의 새 문장이 서로 다른 새 문서 둘 이상이면 사유가 있어야 한다(스펙 §6.9)."""
    docs_by_unit: dict[int, set[int]] = defaultdict(set)
    for plan in plans:
        for unit_id in plan.sources:
            docs_by_unit[state.group_of.get(unit_id, unit_id)].add(plan.doc.id)
    offenders = sorted(
        item.unit_id for item in payload.units if len(docs_by_unit[item.unit_id]) >= 2 and not item.reason.strip()
    )
    if offenders:
        _reject("duplicate_without_reason", unit_ids=offenders)


def _check_captions(payload: GroupSaveIn, plans: list[_Plan], state: _State) -> None:
    """확정은 배정한 단위를 출처로 둔 표·그림 새 문장마다 캡션 새 문장이 하나 이상 있어야 한다(표·그림 명세 §3.4).

    캡션은 자동으로 묶인 것·붙인 것·써 넣은 것 모두 센다. 보류는 캡션 없이 둘 수 있고, 삭제·이동은 새 문장이 없어 걸리지 않는다.
    입구 2 표·그림은 새 문서 원문 그대로라(캡션을 써 넣을 수 없다, match_doc_new_target) 보지 않는다.
    캡션 있는 첫 그림의 캡션을 같이 쓰는 그림(F7 ⑥ — state.shared_captioned)은 제 캡션 새 문장 없이 확정된다.
    """
    if payload.action != "confirm":
        return
    assigned = {item.unit_id for item in payload.units if item.disposition == "assigned"}
    by_row_id = {plan.row.id: plan for plan in plans if plan.row is not None}
    captioned = {id(_find_parent_plan(plan, by_row_id)) for plan in plans if plan.is_caption}
    missing = [
        plan.item.key for plan in plans
        if plan.item.kind in ("table", "figure") and plan.origin == ORIGIN_UNITS
        and assigned & set(plan.sources) and id(plan) not in captioned
        and not set(plan.sources) <= state.shared_captioned
    ]
    if missing:
        raise_rule(422, "caption_required", keys=missing)


def _check_positions(plans: Iterable[_Plan], by_row_id: dict[int, _Plan], state: _State) -> None:
    """검사 12 — 문장 사이 자리(position)는 칸·문서가 바뀌는 최상위 문장(옛 단위에서 온 것)만 받고, 가리킨 새 문장은 저장 뒤에도
    같은 문서·칸·step·part에 있어야 한다(끌어다 놓기 설계 §8).

    가리킨 문장이 이 저장으로 지워지거나 그 문장도 자리를 받으면 기댈 자리가 없다 — 화면이 다시 놓게 한다.
    """
    for plan in plans:
        position = plan.item.position
        if position is None:
            continue
        keys = [plan.item.key]
        if plan.is_cell or plan.item.kind == SLOT_HEADING or plan.origin != ORIGIN_UNITS:
            _reject("position_not_allowed", keys=keys)
        spot = _get_spot(plan)
        row = plan.row
        if row is not None and spot == (row.target_doc_id, row.slot_key, row.wi_step, row.wi_part):
            _reject("position_same_place", keys=keys)
        anchor_id = position.after_target_id
        if anchor_id is None:  # 칸의 맨 앞
            continue
        anchor = state.anchors.get(anchor_id)
        anchor_plan = by_row_id.get(anchor_id)
        if (
            anchor is None or anchor_id in state.removed or anchor.parent_target_id is not None
            or anchor.kind == SLOT_HEADING or (anchor_plan is not None and anchor_plan.item.position is not None)
        ):
            _reject("unknown_position_target", keys=keys, target_ids=[anchor_id])
        if anchor_plan is not None:
            anchor_spot = _get_spot(anchor_plan)
        else:
            anchor_spot = (anchor.target_doc_id, anchor.slot_key, anchor.wi_step, anchor.wi_part)
        if anchor_spot != spot:
            _reject("position_target_elsewhere", keys=keys, target_ids=[anchor_id])


SlotRelease = tuple[TargetSentence, list[int]]  # 이 저장의 출처를 떼어 낼 칸 제목과 남는 출처(seq 순, 비면 행을 지운다)


def _resolve_slot_headings(plans: list[_Plan], state: _State) -> tuple[list[_Plan], list[SlotRelease]]:
    """칸 제목 계획을 (새 문서, 칸, 언어)마다 한 행으로 모은다 — 그 자리에 칸 제목이 있으면 그 행에, 없으면 새 행 하나에(제품 명세 §7.13 칸 제목).

    칸 제목은 출처마다 따로 이어진 끝 노드라(groups._find_neighbors) 이 저장이 다루는 것은 보낸 단위(member_unit_ids)의 연결뿐이고
    행의 다른 출처(다른 옛 문서의 같은 제목)는 그대로 둔다. 그래서 id로 보낸 행도 자리가 바뀌면 옮기지 않고 이 저장의 출처만 떼어
    새 자리의 칸 제목에 잇는다. 보낸 행이 아닌 기존 칸 제목에는 출처만 더한다(is_attach — 글·표시는 그대로, 내 판단 2026-11-13).
    상태는 어느 경우든 쓰기 끝에서 출처 판단으로 다시 정한다(detach.apply_slot_heading_status).
    """
    members = state.member_unit_ids
    merged: dict[_SlotKey, _Plan] = {}
    resolved: list[_Plan] = []
    listed = {target_id: state.existing[target_id] for target_id in state.removed}
    for plan in plans:
        if plan.item.kind != SLOT_HEADING:
            resolved.append(plan)
            continue
        if plan.row is not None:
            listed[plan.row.id] = plan.row
        lead = merged.setdefault((plan.doc.id, plan.item.slot_key, plan.lang), plan)
        if lead is plan:
            resolved.append(plan)
        else:  # 같은 요청에 같은 자리 칸 제목이 둘이면 하나로
            lead.sources += [unit_id for unit_id in plan.sources if unit_id not in lead.sources]
    destinations: set[int] = set()
    for key, plan in merged.items():
        plan.row = state.slot_headings.get(key)
        if plan.row is None:
            continue
        destinations.add(plan.row.id)
        current = state.slot_heading_sources.get(plan.row.id, [])
        plan.link_sources = [unit_id for unit_id in current if unit_id not in members or unit_id in plan.sources]
        plan.link_sources += [unit_id for unit_id in plan.sources if unit_id not in current]
        plan.is_attach = plan.row.id not in listed
    releases = [
        (row, [unit_id for unit_id in state.slot_heading_sources.get(row.id, []) if unit_id not in members])
        for row in listed.values()
        if row.kind == SLOT_HEADING and row.id not in destinations
    ]
    return resolved, releases


# --- 쓰기 ---


def _set_human_status(
    item: UnitDecision | TargetSentence, action: str, hold_reason: str, actor: str, stamp: datetime
) -> None:
    """사람의 확정·보류 — 보류는 확정한 사람·시각을 비운다(지금은 확정 상태가 아니다)."""
    if action == "confirm":
        item.status, item.hold_reason, item.confirmed_by, item.confirmed_at = CONFIRMED, "", actor, stamp
    else:
        item.status, item.hold_reason, item.confirmed_by, item.confirmed_at = ON_HOLD, hold_reason, None, None


async def _load_next_orders(session: AsyncSession, plans: list[_Plan]) -> dict[int, int]:
    """순서를 사람이 정한(manual_order) 새 문서에 새로 들어오는 새 문장의 다음 순서 — 그 문서 최댓값 + 1부터."""
    doc_ids = {
        plan.doc.id for plan in plans
        if plan.doc.manual_order and not plan.is_cell and (plan.row is None or plan.row.target_doc_id != plan.doc.id)
    }
    if not doc_ids:
        return {}
    rows = await session.execute(
        select(TargetSentence.target_doc_id, func.max(TargetSentence.order_index))
        .where(TargetSentence.target_doc_id.in_(doc_ids))
        .group_by(TargetSentence.target_doc_id)
    )
    current = dict(rows.tuples().all())
    return {doc_id: current.get(doc_id, -1) + 1 for doc_id in doc_ids}


def _is_text_changed(plan: _Plan) -> bool:
    """이 저장이 지금 글을 바꾸는가 — AI 글을 그대로 확정하는 것은 바뀐 것이 아니다. 쓰기 전에 견준다."""
    return plan.text != (plan.row.confirmed_text or plan.row.ai_text)


def _is_source_changed(plan: _Plan, state: _State) -> bool:
    """이 저장이 기존 새 문장의 글·자리·출처 단위를 바꾸는가 — 번역은 그것을 옮긴 것이라 다시 봐야 한다. 쓰기 전에 견준다."""
    if plan.row is None or plan.origin == ORIGIN_TRANSLATION:
        return False
    return (
        _is_text_changed(plan)
        or _get_saved_place(plan) != _read_place(plan.row)
        or set(plan.sources) != state.sources[plan.row.id]
    )


def _is_echoed(plan: _Plan, changed: set[int], state: _State) -> bool:
    """출처가 바뀌었는데 글을 고치지 않은 번역인가 — 표 저장은 닫힘 때문에 칸 번역을 늘 담으므로 되보냄은 사람이 본 것이 아니다."""
    if plan.origin != ORIGIN_TRANSLATION or _is_text_changed(plan):
        return False
    source = state.translation_sources.get(plan.row.id)
    return source is not None and source.id in changed


def _check_against_sources(plan: _Plan, state: _State, check_texts: list[str]) -> list[dict[str, str]]:
    """문장 검사 — 새 문장은 원문에서 문단 번호를 뺀 내용이어도 되고 번호를 품어도 된다. 번호 칸으로 간 번호("6.2")가 새 문장에
    없다고 숫자 불일치를 내지 않게, 번호를 뺀 내용과 견준 결과가 더 깨끗하면 그것을 쓴다."""
    warnings = check_sentence(check_texts, plan.text)
    if not warnings or plan.origin == ORIGIN_TRANSLATION:
        return warnings
    contents = [strip_number(state.units[unit_id].text, state.units[unit_id]) for unit_id in plan.sources]
    if contents == check_texts:
        return warnings
    stripped = check_sentence(contents, plan.text)
    return stripped if len(stripped) < len(warnings) else warnings


def _list_check_texts(plan: _Plan, state: _State) -> list[str]:
    """문장 검사의 원문 — 번역은 출처 연결이 없어 번역 출처 단위의 글과 언어를 넘어 비교한다(스펙 §7.12)."""
    if plan.origin == ORIGIN_TRANSLATION:
        return [state.translation_texts[plan.row.translation_source_unit_id]]
    return [state.units[unit_id].text for unit_id in plan.sources]


def _apply_plan(
    session: AsyncSession,
    plan: _Plan,
    state: _State,
    next_orders: dict[int, int],
    *,
    bundle_id: int,
    action: str,
    hold_reason: str,
    actor: str,
    stamp: datetime,
) -> TargetSentence:
    target = plan.row
    if target is None:
        target = TargetSentence(bundle_id=bundle_id, origin=ORIGIN_UNITS, section_path="", ai_text="", revision=0)
        session.add(target)
    elif target.confirmed_text and plan.text != target.confirmed_text:  # 첫 확정의 AI 새 문장은 이전 확정 글이 없다
        session.add(TargetTextHistory(target_id=target.id, previous_text=target.confirmed_text, changed_by=actor))
    if plan.origin == ORIGIN_TRANSLATION:
        target.confirmed_text = plan.text
    elif plan.origin != ORIGIN_NEW_DOC:
        if target.target_doc_id != plan.doc.id:
            # 순서를 사람이 정한 문서면 끝에, 아니면 결과물이 출처 위치로 정렬하므로 0. 새로 만드는 새 문장은 _place_new_targets가,
            # 문장 사이 자리를 받은 문장은 _insert_positioned가 놓는다
            is_appended = (
                plan.doc.manual_order and not plan.is_cell and plan.row is not None and plan.item.position is None
            )
            target.order_index = next_orders[plan.doc.id] if is_appended else 0
            if is_appended:
                next_orders[plan.doc.id] += 1
        place = (plan.doc.id, plan.item.slot_key, plan.item.wi_step, plan.item.wi_part)
        if place != (target.target_doc_id, target.slot_key, target.wi_step, target.wi_part):
            target.indent_level = 0  # 깊이는 그 칸 앞뒤 줄에 기댄 값이라 다른 칸으로 가면 맨 바깥에서 다시 시작한다
            # 기존 줄을 다른 절로 옮기면 번호 ↔ 글머리 기호만 도착한 절의 기본으로 바꾼다. 새 줄은 _place_new_targets가 정하고,
            # 표 칸·캡션은 표의 표시를 따르며 칸 제목은 표시가 없다
            if plan.row is not None and not plan.is_cell and plan.item.kind != SLOT_HEADING:
                target.number_style = restyle_moved(
                    target.number_style, state.outlines[plan.doc.id], plan.item.slot_key
                )
        target.target_doc_id = plan.doc.id
        target.slot_key, target.wi_step, target.wi_part = plan.item.slot_key, plan.item.wi_step, plan.item.wi_part
        target.kind, target.lang, target.confirmed_text, target.grid = plan.item.kind, plan.lang, plan.text, plan.grid
        target.cell_row, target.cell_col = (plan.cell_row, plan.cell_col) if plan.is_cell else (None, None)
        target.parent_target_id = plan.parent.row.id if plan.parent is not None and plan.parent.row else None
    target.change_type = plan.change_type
    if plan.item.remark is not None:
        target.remark = plan.item.remark.strip()
    check_texts = _list_check_texts(plan, state)
    # 참조 줄(REF)은 번호를 지금 번호로 바꿔 쓰는 글이라 숫자 불일치 검사를 하지 않는다
    is_checked = plan.item.kind in TEXT_TARGET_KINDS and plan.lang != REF_LANG and bool(check_texts)
    target.warnings = _check_against_sources(plan, state, check_texts) if is_checked else []
    _set_human_status(target, action, hold_reason, actor, stamp)
    target.revision += 1
    plan.row = target
    return target


def _get_spot(plan: _Plan) -> Spot:
    """저장 뒤 새 문서·칸 키·WI 단계·부분 — 새로 놓이는 짝·번역의 기본값이 "같은 칸"으로 보는 범위(제품 명세 §7.13 섹션 번호)."""
    place = _get_saved_place(plan)
    return (place.doc_id, place.slot_key, place.wi_step, place.wi_part)


def _find_placed_sources(plans: list[_Plan]) -> dict[tuple[Spot, int], list[_Plan]]:
    """(자리, 첫 출처 단위) → 저장 뒤 그 자리에 있는 번역 아닌 기존 새 문장 — 나중에 들어오는 번역이 그 바로 뒤로 간다(제품 명세 §7.13 섹션 번호).

    번역의 출처 단위는 보낸 단위라 그 단위의 기존 새 문장은 닫힘 검사로 모두 이 저장에 들어 있다(지울 것은 빠진다). 출처는
    결과물 C의 정렬 키(outputs._get_base_unit_id)처럼 첫 출처로 본다.
    """
    placed: dict[tuple[Spot, int], list[_Plan]] = defaultdict(list)
    for plan in plans:
        if (
            plan.row is not None and not plan.is_cell and plan.sources
            and plan.change_type not in ("translated", "heading")  # 칸 제목은 칸 항목이 아니다
        ):
            placed[(_get_spot(plan), plan.sources[0])].append(plan)
    return placed


def _build_new_target(plan: _Plan, placed: dict[tuple[Spot, int], list[_Plan]], state: _State) -> NewTarget:
    source_unit_id = plan.sources[0]  # 새 새 문장은 출처가 있어야 저장된다(sources_required)
    spot = _get_spot(plan)
    return NewTarget(
        key=plan.item.key, place=spot, meaning=state.pair_of.get(source_unit_id, -source_unit_id), lang=plan.lang,
        source_unit_id=source_unit_id, is_translation=plan.change_type == "translated",
        source_placed=(spot, source_unit_id) in placed,
        default_style=get_default_style(state.outlines[plan.doc.id], spot[1]),
    )


async def _place_new_targets(
    session: AsyncSession,
    arranged: list[Arranged],
    new_plans: dict[str, _Plan],
    placed: dict[tuple[Spot, int], list[_Plan]],
    next_orders: dict[int, int],
) -> None:
    """새로 만든 새 문장에 기본 표시를 쓰고, 순서를 사람이 정한 문서면 받은 순서대로 끝에 붙이거나 나중 번역을 기존 출처 바로 뒤에 끼운다.

    끼우면 출처 뒤 새 문장이 한 칸씩 밀려 그 문서의 최댓값도 하나 늘므로 다음 끝자리도 하나 민다. 한 출처 뒤에 번역이 둘 오면 앞
    번역 뒤에 잇는다. 기존 새 문장을 다른 칸으로 옮기는 저장은 여기 오지 않는다 — 그쪽은 _apply_plan이 번호 ↔ 글머리 기호만 도착한 절의
    기본으로 바꾸고 생략·주석은 그대로 둔다(제품 명세 §7.13 섹션 번호, O10).
    """
    for item in arranged:
        new_plans[item.key].row.number_style = item.number_style
    anchors: dict[tuple[Spot, int], TargetSentence] = {}
    for item in arranged:
        plan = new_plans[item.key]
        # 순서는 결과물의 정렬 키가 정한다. 문장 사이 자리를 받은 문장은 끝 붙이기가 끝난 뒤 _insert_positioned가 놓는다
        if not plan.doc.manual_order or plan.item.position is not None:
            continue
        if item.after_existing_source:
            key = (_get_spot(plan), plan.sources[0])
            anchor = anchors.get(key) or max((source.row for source in placed[key]), key=lambda row: row.order_index)
            plan.row.order_index = await insert_after(session, anchor)
            anchors[key] = plan.row
        else:
            plan.row.order_index = next_orders[plan.doc.id]
        next_orders[plan.doc.id] += 1


def _list_positioned(plans: Iterable[_Plan]) -> list[_Plan]:
    return [plan for plan in plans if plan.item.position is not None]


async def _insert_positioned(
    session: AsyncSession, plans: list[_Plan], placed: dict[tuple[Spot, int], list[_Plan]], state: _State
) -> None:
    """문장 사이 자리를 받은 문장을 그 자리에 끼운다 — 그 문서의 끝 붙이기가 모두 끝난 뒤라 받지 않은 문장은 끝에 남는다.

    문서는 이미 굳었다(freeze_positioned_docs). 같은 자리·같은 앞 문장을 받은 문장들은 arrange_new_targets 순서(짝은 영어 먼저)로
    잇는다 — 화면은 원문 순서로 보내지만 번호 표시 기본값은 영어를 첫 줄로 본다(끌어다 놓기 계획의 판단 3). 칸 안 순서만 뜻이
    있으므로 앞 문장 뒤(맨 앞이면 그 칸의 첫 문장 자리)부터 민다.
    """
    if not plans:
        return
    await session.flush()  # 새로 만든 행의 id — 맨 앞 자리를 셀 때 아직 끼우지 않은 행을 뺀다
    by_key = {plan.item.key: plan for plan in plans}
    groups: dict[tuple[Spot, int | None], list[TargetSentence]] = defaultdict(list)
    for item in arrange_new_targets([_build_new_target(plan, placed, state) for plan in plans]):
        plan = by_key[item.key]
        groups[(_get_spot(plan), plan.item.position.after_target_id)].append(plan.row)
    pending = {plan.row.id for plan in plans}
    for (spot, anchor_id), rows in groups.items():
        doc_id, slot_key, wi_step, wi_part = spot
        tops = (TargetSentence.target_doc_id == doc_id, TargetSentence.parent_target_id.is_(None))
        if anchor_id is not None:
            # 앞 묶음이 밀었을 수 있어 DB에서 다시 읽는다
            at = await session.scalar(select(TargetSentence.order_index).where(TargetSentence.id == anchor_id)) + 1
        else:
            at = await session.scalar(
                select(func.min(TargetSentence.order_index)).where(
                    *tops, TargetSentence.kind != SLOT_HEADING, TargetSentence.slot_key == slot_key,
                    TargetSentence.wi_step == wi_step, TargetSentence.wi_part == wi_part,
                    TargetSentence.id.not_in(pending),
                )
            )
            if at is None:  # 빈 칸
                last = await session.scalar(select(func.max(TargetSentence.order_index)).where(*tops))
                at = 0 if last is None else last + 1
        await open_gap(session, doc_id, at, len(rows))
        for index, row in enumerate(rows):
            row.order_index = at + index
        pending -= {row.id for row in rows}


async def _follow_positioned_sources(session: AsyncSession, bundle_id: int, plans: list[_Plan]) -> None:
    """자리를 받아 옮긴 문장의 남은 AI 번역을 그 문장 바로 뒤로 — 떼어 내기는 번역의 칸만 출처에 맞추고 순번은 그대로 둔다.

    sweep_translations 뒤에 부른다(지운 번역은 이미 없다). 번역이 여럿이면 앞 번역 뒤에 잇는다.
    """
    if not plans:
        return
    rows = {plan.row.id: plan.row for plan in plans}
    unit_ids = {unit_id for plan in plans for unit_id in plan.sources}
    candidates = sorted(
        (
            row[0]
            for row in await select_in_chunks(
                session,
                lambda chunk: select(TargetSentence).where(
                    TargetSentence.bundle_id == bundle_id, TargetSentence.origin == ORIGIN_TRANSLATION,
                    TargetSentence.translation_source_unit_id.in_(chunk),
                ),
                unit_ids,
            )
        ),
        key=lambda row: (row.order_index, row.id),
    )
    source_of = await load_source_target_ids(session, [row.id for row in candidates])
    anchors = dict(rows)
    for translation in candidates:
        source_id = source_of.get(translation.id)
        if source_id in rows:
            translation.order_index = await insert_after(session, anchors[source_id])
            anchors[source_id] = translation


def _find_bystanders(payload: GroupSaveIn, plans: list[_Plan], changed: set[int], state: _State) -> tuple[set[int], set[int]]:
    """칸 하나를 잇거나 끊는 저장의 구경꾼 — (쓰지 않을 새 문장 id, 판단을 쓰지 않을 단위 id), detach.find_cell_bystanders.

    입구 2 표는 표 전체가 한 관계 묶음이라 칸 하나의 저장에도 표·형제 칸·그 출처가 닫힘 때문에 실린다. 그것들을 쓰면 출처 없는 칸이
    신규로, AI 번역·AI 판단이 사람 확정으로 바뀐다. 판단은 처분·사유·이동 코드가 그대로이고 출처로 둔 새 문장이 모두 구경꾼일 때만 뺀다.
    changed는 글·자리·출처가 바뀐 새 문장과 글을 고친 번역이다.
    """
    targets = find_cell_bystanders(
        (plan.row for plan in plans if plan.row is not None), changed,
        {target_id: source.id for target_id, source in state.translation_sources.items()},
    )
    idle = list_bystander_units(state.sources, targets)
    units = {
        item.unit_id for item in payload.units
        if item.unit_id in idle
        and (item.disposition, item.move_target_code.strip(), item.reason.strip()) == (
            (decision := state.decisions[item.unit_id]).disposition, decision.move_target_code, decision.reason,
        )
    }
    return targets, units


async def _write_group(
    session: AsyncSession,
    bundle_id: int,
    payload: GroupSaveIn,
    plans: list[_Plan],
    releases: list[SlotRelease],
    state: _State,
    actor: str,
) -> list[int]:
    """검사를 모두 통과한 묶음을 쓴다 — 지울 새 문장, 새 문장(표 먼저, 칸은 부모 id를 안 뒤), 출처, 판단, 글·자리가 바뀐 새 문장의 번역, 기록. 쓴 새 문장 id를 돌려준다.

    칸 제목 행은 지울 목록에 있어도 _resolve_slot_headings가 정한 대로 남는 출처가 없을 때만 지운다(releases).
    """
    stamp = now()
    hold_reason = payload.hold_reason.strip() if payload.action == "hold" else ""
    changed = state.removed | {plan.row.id for plan in plans if _is_source_changed(plan, state)}
    echoed = {plan.row.id for plan in plans if _is_echoed(plan, changed, state)}
    edited = {plan.row.id for plan in plans if plan.origin == ORIGIN_TRANSLATION and _is_text_changed(plan)}
    idle_targets, idle_units = _find_bystanders(payload, plans, changed | edited, state)
    # 되보낸 번역은 쓰지 않는다 — 쓰면 AI 번역이 확정이 되고 채택이 남는다. 정리는 아래 sweep_translations가 한다.
    # 칸 하나의 저장에 닫힘으로 실린 표·형제 칸(구경꾼)도 쓰지 않는다
    plans = [plan for plan in plans if plan.row is None or plan.row.id not in echoed | idle_targets]
    decided_units = [item for item in payload.units if item.unit_id not in idle_units]
    removed = [state.existing[target_id] for target_id in payload.removed_target_ids]
    # 지운 번역과 판단 없는 입구 2 제안(신규)은 사람이 버린 제안이다 — 지우면 제안을 가리키는 칸이 사라지므로 먼저 남긴다.
    # 판단이 가리키는 짝 제안은 지운 새 문장이 있어도 뒤의 채택 기록이 정한다
    await reject_suggestions(
        session,
        {target.suggestion_id for target in removed if target.origin != ORIGIN_UNITS}
        - {decision.suggestion_id for decision in state.decisions.values()} - {None},
        actor,
    )
    removed = [target for target in removed if target.kind != SLOT_HEADING] + [row for row, kept in releases if not kept]
    if removed:
        await session.execute(delete(TargetSource).where(TargetSource.target_id.in_([t.id for t in removed])))
    dropped = [target for target in removed if target.origin != ORIGIN_NEW_DOC]
    for target in removed:
        if target.origin == ORIGIN_NEW_DOC:  # 입구 2 새 문장은 새 문서 원문이라 지우지 않고 미배정으로
            reset_target(target)
    if dropped:
        await session.execute(
            delete(TargetSentence)
            .where(TargetSentence.id.in_([target.id for target in dropped]))
            .execution_options(synchronize_session=False)
        )
        for target in dropped:
            session.expunge(target)

    next_orders = await _load_next_orders(session, plans)
    placed = _find_placed_sources(plans)
    positioned = _list_positioned(plans)
    # 칸 제목은 번호를 세지 않고 칸 항목도 아니라 기본 표시·순서(O10)를 받지 않는다
    new_plans = {
        plan.item.key: plan for plan in plans if plan.row is None and not plan.is_cell and plan.item.kind != SLOT_HEADING
    }
    arranged = arrange_new_targets([_build_new_target(plan, placed, state) for plan in new_plans.values()])
    # 출처 연결을 다시 쓸 기존 행 — 쓰기 전에 모은다(새로 만드는 행은 지울 연결이 없다)
    rewritten = [plan.row.id for plan in plans if plan.row is not None] + [row.id for row, kept in releases if kept]
    written: list[TargetSentence] = []
    for is_cell in (False, True):
        for plan in plans:
            if plan.is_cell != is_cell:
                continue
            if plan.is_attach:  # 다른 문서가 이은 칸 제목에 출처만 더한다
                written.append(plan.row)
                continue
            written.append(_apply_plan(
                session, plan, state, next_orders, bundle_id=bundle_id, action=payload.action,
                hold_reason=hold_reason, actor=actor, stamp=stamp,
            ))
        if not is_cell:
            await _place_new_targets(session, arranged, new_plans, placed, next_orders)
            await _insert_positioned(session, positioned, placed, state)
        await session.flush()  # 칸 새 문장이 부모 id를, 출처 연결이 새 문장 id를 알아야 한다

    if rewritten:
        await session.execute(delete(TargetSource).where(TargetSource.target_id.in_(rewritten)))
    links = [
        {"target_id": plan.row.id, "unit_id": unit_id, "seq": seq}
        for plan in plans if plan.row is not None
        for seq, unit_id in enumerate(plan.sources if plan.link_sources is None else plan.link_sources)
    ]
    links += [
        {"target_id": row.id, "unit_id": unit_id, "seq": seq} for row, kept in releases for seq, unit_id in enumerate(kept)
    ]
    if links:
        await session.execute(insert(TargetSource), links)

    for item in decided_units:
        decision = state.decisions[item.unit_id]
        decision.disposition = item.disposition
        decision.move_target_code = item.move_target_code.strip() if item.disposition == "move_external" else ""
        decision.reason = item.reason.strip()
        _set_human_status(decision, payload.action, hold_reason, actor, stamp)
        decision.revision += 1
    # 칸 제목의 상태는 출처 판단에서 나온다 — 판단을 쓴 뒤에, 출처를 더하거나 뗀 칸 제목마다 다시 정한다(제품 명세 §7.13 칸 제목)
    decided = {**state.slot_heading_decisions, **state.decisions}
    touched_headings = [
        (plan.row, plan.sources if plan.link_sources is None else plan.link_sources)
        for plan in plans if plan.item.kind == SLOT_HEADING
    ] + [(row, kept) for row, kept in releases if kept]
    for row, unit_ids in touched_headings:
        apply_slot_heading_status(row, [decided[unit_id] for unit_id in unit_ids], preferred=state.member_unit_ids)
    if payload.suggestion_id is not None:
        _link_suggestion(await _load_used_suggestion(session, bundle_id, payload.suggestion_id), payload, plans, state)
    await record_group_adoption(
        session, plans=plans, payload=payload.model_copy(update={"units": decided_units}), decisions=state.decisions,
        actor=actor, stamp=stamp,
    )
    if payload.action == "confirm":
        await judge_unused_suggestions(
            session, bundle_id, plans=plans, dispositions={item.unit_id: item.disposition for item in decided_units},
            target_ids=[plan.row.id for plan in plans if plan.row is not None and plan.origin == ORIGIN_NEW_DOC],
            actor=actor, stamp=stamp,
        )
    swept = await sweep_translations(session, bundle_id, changed, exempt=edited)
    await _follow_positioned_sources(session, bundle_id, positioned)
    unit_ids = [item.unit_id for item in payload.units]
    record_event(
        session, bundle_id=bundle_id, actor=actor, action=f"group.{payload.action}",
        target_type="unit" if unit_ids else "target",
        target_ids=unit_ids or [*(target.id for target in written), *payload.removed_target_ids], reason=hold_reason,
    )
    await session.flush()
    return [*(target.id for target in written), *(echoed - swept), *idle_targets]


async def _load_used_suggestion(session: AsyncSession, bundle_id: int, suggestion_id: int) -> AiSuggestion:
    """저장이 받은 제안 — 이 묶음의 적용된 분류·묶기 제안이어야 한다. 밀린(stale) 제안도 사람이 보고 받은 것이라 받고, 무효 제안은 받을 내용이 없다."""
    suggestion = await session.get(AiSuggestion, suggestion_id)
    if (
        suggestion is None or suggestion.bundle_id != bundle_id or suggestion.kind not in OFFERED_KINDS
        or suggestion.result not in ("applied", "stale")
    ):
        raise_rule(404, "suggestion_not_found", suggestion_id=suggestion_id)
    return suggestion


def _link_suggestion(suggestion: AiSuggestion, payload: GroupSaveIn, plans: list[_Plan], state: _State) -> None:
    """받은 제안이 덮는 판단과 입구 2 새 문장에 제안 id를 잇는다 — 채택 기록(record_group_adoption)과 뒤의 지우기가 이것을 읽는다.

    보류 저장도 잇는다 — 나중의 확정이 채택을 정하고, 보류한 채 지우면 버림이다. 제안 밖의 단위·새 문장은 잇지 않는다.
    """
    unit_ids = set(suggestion.content.get("unit_ids", ()))
    target_ids = set(suggestion.content.get("target_ids", ()))
    for item in payload.units:
        if item.unit_id in unit_ids:
            state.decisions[item.unit_id].suggestion_id = suggestion.id
    for plan in plans:
        if plan.row is not None and plan.origin == ORIGIN_NEW_DOC and plan.row.id in target_ids:
            plan.row.suggestion_id = suggestion.id


# --- 진입점 ---


@dataclass
class CheckedGroup:
    """검사를 모두 통과한 저장 — 쓰기가 그대로 옮긴다."""

    payload: GroupSaveIn
    plans: list[_Plan]
    releases: list[SlotRelease]
    state: _State


async def check_group(session: AsyncSession, bundle: Bundle, payload: GroupSaveIn) -> CheckedGroup:
    """관계 묶음(한 요청에 여럿 가능)을 잠그고 검사 1–12 순서로 모두 확인한다 — 쓰지 않는다. 쓰기는 save_group이 한다.

    검사가 쓰기 전에 모두 끝나므로 거절된 요청은 아무것도 바꾸지 않는다(낡은 revision 하나도 전체 409).
    """
    await lock_bundle(session, bundle)
    ensure_editable(bundle)
    _check_request_shape(payload)
    state = await _load_state(session, bundle.id, payload)
    _check_revisions(payload, state)
    _check_closure(payload, state)
    _check_dispositions(payload, state)
    plans = [_plan_target(item, state) for item in payload.targets]
    by_key = {plan.item.key: plan for plan in plans}
    by_row_id = {plan.row.id: plan for plan in plans if plan.row is not None}
    for plan in plans:
        if plan.origin == ORIGIN_TRANSLATION:
            _settle_translation_place(plan, by_row_id, state)
    for plan in plans:
        _link_cell_target(plan, by_key, state)
    plans, releases = _resolve_slot_headings(plans, state)
    # 나눔은 한 단위가 같은 새 문서에 자기와 같은 언어의 새 문장 둘 이상을 낼 때다 — 다른 언어 문장은 번역이다(제품 명세 §6.7)
    spread = Counter(
        (unit_id, plan.doc.id)
        for plan in plans if plan.item.kind in TEXT_TARGET_KINDS and not plan.is_cell
        for unit_id in plan.sources if state.units[unit_id].lang == plan.lang
    )
    for plan in plans:
        plan.change_type = _decide_change_type(plan, spread, state)
    _settle_table_types(plans, by_row_id, state)
    _check_duplicates(payload, plans, state)
    _check_captions(payload, plans, state)
    # 모은 칸 제목에 섞여 쓰기에서 빠지는 칸 제목 항목도 자리를 실었으면 거절한다 — 그래서 모으기 전 계획 전부를 본다
    _check_positions(by_key.values(), by_row_id, state)
    if payload.action == "hold" and not payload.hold_reason.strip():
        _reject("hold_reason_required")
    return CheckedGroup(payload=payload, plans=plans, releases=releases, state=state)


async def freeze_positioned_docs(session: AsyncSession, bundle: Bundle, checked: CheckedGroup, actor: str) -> None:
    """문장 사이 자리를 받은 문서 가운데 순서를 사람이 정한 적 없는 문서의 지금 순서를 굳힌다 — 없으면 아무것도 하지 않는다.

    라우터가 되돌리기 단계(record_snapshot_step) 밖에서 부른다: 단계 안에서 굳히면 되돌릴 때 순번만 굳히기 전으로 돌아가고
    manual_order는 남아 문서가 만든 순서로 뒤섞인다(끌어다 놓기 계획 §12 열린 것 — 되돌리면 새 문장만 사라지고 굳힌 순서는 남는다).
    """
    docs = {plan.doc.id: plan.doc for plan in _list_positioned(checked.plans) if not plan.doc.manual_order}
    for doc in docs.values():
        await freeze_order(session, bundle.id, doc, actor)
    # 되돌리기 단계의 앞 모습(dump_bundle_state)은 Core select라 자동 flush에 기대지 않고 굳힌 순번을 여기서 DB에 쓴다
    await session.flush()


async def save_group(session: AsyncSession, bundle: Bundle, checked: CheckedGroup, actor: str) -> GroupOut:
    """check_group을 통과한 묶음을 한 트랜잭션으로 쓴다. 커밋은 호출부가 한다.

    문장 사이 자리를 받은 저장은 순서를 바꾼 것이라 묶음 revision을 올린다 — 낡은 Order 화면의 순서 저장이 409가 되게.
    """
    payload = checked.payload
    target_ids = await _write_group(
        session, bundle.id, payload, checked.plans, checked.releases, checked.state, actor
    )
    if _list_positioned(checked.plans):
        bundle.revision += 1
    unit_ids = [item.unit_id for item in payload.units]
    settled = await settle_pairs(session, bundle.id, unit_ids, actor, release=payload.release_unit_ids)
    out = await build_group_out(session, unit_ids=unit_ids, target_ids=target_ids)
    out.pairs_confirmed, out.pairs_dissolved = settled.confirmed_pair_ids, settled.dissolved_pair_ids
    return out


async def _find_units_with_targets(session: AsyncSession, unit_ids: Collection[int]) -> list[int]:
    """새 문장의 출처인 단위 — 표 단위는 칸 문장이 출처여도 센다."""
    wanted = set(unit_ids)
    rows = await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.unit_id, Unit.group_unit_id)
        .join(Unit, Unit.id == TargetSource.unit_id)
        .where(or_(TargetSource.unit_id.in_(chunk), Unit.group_unit_id.in_(chunk))),
        unit_ids,
    )
    return sorted({unit_id if unit_id in wanted else group_unit_id for unit_id, group_unit_id in rows})


async def dispose_units(
    session: AsyncSession, bundle: Bundle, payload: BulkDecisionIn, actor: str
) -> list[UnitDecisionRowOut]:
    """여러 단위를 같은 삭제·이동 사유로 확정한다 — 단위마다 따로 저장한 것과 같고, 사람의 새 문장이 달린 단위가 섞이면 409.

    사람이 제안을 받아(Use) 보류해 둔 단위는 지나며 채택을 남긴다(같은 처분이면 그대로, 아니면 버림).
    """
    await lock_bundle(session, bundle)
    ensure_editable(bundle)
    unit_ids = [item.unit_id for item in payload.units]
    duplicates = _find_duplicates(unit_ids)
    if duplicates:
        raise_rule(422, "duplicate_units", unit_ids=duplicates)
    loaded = await _load_decision_units(session, bundle.id, unit_ids)
    conflicts = [
        {"entity": "unit", "id": item.unit_id, "current_revision": loaded[item.unit_id][1].revision}
        for item in payload.units
        if item.revision != loaded[item.unit_id][1].revision
    ]
    if conflicts:
        raise_rule(409, "revision_conflict", conflicts=conflicts)
    decisions = {unit_id: loaded[unit_id][1] for unit_id in unit_ids}
    with_targets = await _find_units_with_targets(session, unit_ids)
    if with_targets:
        raise_rule(409, "unit_has_targets", unit_ids=with_targets)
    stamp = now()
    await record_unit_adoption(
        session, plans=(), dispositions=dict.fromkeys(unit_ids, payload.action), decisions=decisions,
        actor=actor, stamp=stamp,
    )
    await judge_unused_suggestions(
        session, bundle.id, plans=(), dispositions=dict.fromkeys(unit_ids, payload.action), actor=actor, stamp=stamp
    )
    for decision in decisions.values():
        decision.disposition, decision.reason = payload.action, payload.reason
        decision.move_target_code = payload.move_target_code if payload.action == "move_external" else ""
        _set_human_status(decision, "confirm", "", actor, stamp)
        decision.revision += 1
    record_event(
        session, bundle_id=bundle.id, actor=actor, action="decision.bulk", target_type="unit", target_ids=unit_ids,
        reason=payload.reason,
    )
    await settle_pairs(session, bundle.id, unit_ids, actor)
    await session.flush()
    return [UnitDecisionRowOut(unit_id=unit_id, decision=DecisionOut.model_validate(loaded[unit_id][1])) for unit_id in unit_ids]


async def clear_unit(session: AsyncSession, bundle: Bundle, payload: ClearIn, actor: str) -> DetachReport:
    """배정 지우기 — 단위 하나를 떼어 내 미배정으로 돌리고 같은 관계 묶음의 나머지는 보류로 둔다(detach_units)."""
    await lock_bundle(session, bundle)
    ensure_editable(bundle)
    loaded = await _load_decision_units(session, bundle.id, [payload.unit_id])
    decision = loaded[payload.unit_id][1]
    check_revision("unit", payload.unit_id, payload.revision, decision.revision)
    if decision.suggestion_id is not None:  # 떼어 내기가 이 칸을 비우므로 먼저 남긴다
        await reject_suggestions(session, [decision.suggestion_id], actor)
    report = await detach_units(session, bundle_id=bundle.id, unit_ids=[payload.unit_id], cause="cleared", actor=actor)
    if report.reset_unit_ids or report.deleted_target_ids or report.held_unit_ids or report.held_target_ids:
        record_event(
            session, bundle_id=bundle.id, actor=actor, action="decision.clear", target_type="unit",
            target_ids=[payload.unit_id],
        )
    await session.flush()
    return report


async def clear_units(
    session: AsyncSession, bundle: Bundle, payload: BulkDecisionIn, actor: str
) -> list[UnitDecisionRowOut]:
    """여러 단위의 배정 지우기를 요청 하나·떼어 내기 한 번으로 — 한 줄이라도 낡았으면 아무것도 바꾸지 않는다(clear_unit을 줄마다 부르면 N번 덤프하고 가운데서 실패하면 반만 취소된다)."""
    await lock_bundle(session, bundle)
    ensure_editable(bundle)
    unit_ids = [item.unit_id for item in payload.units]
    duplicates = _find_duplicates(unit_ids)
    if duplicates:
        raise_rule(422, "duplicate_units", unit_ids=duplicates)
    loaded = await _load_decision_units(session, bundle.id, unit_ids)
    conflicts = [
        {"entity": "unit", "id": item.unit_id, "current_revision": loaded[item.unit_id][1].revision}
        for item in payload.units
        if item.revision != loaded[item.unit_id][1].revision
    ]
    if conflicts:
        raise_rule(409, "revision_conflict", conflicts=conflicts)
    suggestion_ids = sorted({row.suggestion_id for _, row in loaded.values() if row.suggestion_id is not None})
    if suggestion_ids:  # 떼어 내기가 칸을 비우므로 먼저 남긴다
        await reject_suggestions(session, suggestion_ids, actor)
    report = await detach_units(session, bundle_id=bundle.id, unit_ids=unit_ids, cause="cleared", actor=actor)
    if report.reset_unit_ids or report.deleted_target_ids or report.held_unit_ids or report.held_target_ids:
        record_event(
            session, bundle_id=bundle.id, actor=actor, action="decision.clear", target_type="unit", target_ids=unit_ids,
        )
    await session.flush()
    for _, decision in loaded.values():  # detach가 판단을 바꿨으니 지금 모습으로
        await session.refresh(decision)
    # 같은 관계 묶음에서 보류로 바뀐 형제도 싣는다 - revision이 올랐으니 화면이 낡은 값으로 이어 저장해 409가 나지 않게
    siblings = [unit_id for unit_id in report.held_unit_ids if unit_id not in loaded]
    held = (
        list(await session.scalars(
            select(UnitDecision).where(UnitDecision.unit_id.in_(siblings)).execution_options(populate_existing=True)
        ))
        if siblings else []
    )
    return [
        *(UnitDecisionRowOut(unit_id=unit_id, decision=DecisionOut.model_validate(loaded[unit_id][1])) for unit_id in unit_ids),
        *(UnitDecisionRowOut(unit_id=row.unit_id, decision=DecisionOut.model_validate(row)) for row in held),
    ]


async def reset_assignments(session: AsyncSession, bundle: Bundle, payload: ResetIn, actor: str) -> ResetOut:
    """배정 초기화 — 문서(또는 묶음 전체)의 배정된 단위를 detach_units 한 번으로 미배정으로 돌린다.

    dry_run은 같은 길을 끝까지 돌린 뒤 롤백해 건수를 얻는다 — 미리 보기와 실제 건수가 어긋날 수 없다. 커밋은 호출부가 하되
    dry_run이면 이 함수가 이미 되돌렸다. 다른 문서와 묶인 문장은 detach_units 규칙대로 보류로 간다.
    """
    await lock_bundle(session, bundle)
    ensure_editable(bundle)
    check_revision("bundle", bundle.id, payload.revision, bundle.revision)
    if payload.document_id is not None:
        document = await session.get(Document, payload.document_id)
        if document is None or document.bundle_id != bundle.id or document.side != "old":
            raise_rule(404, "document_not_found")
    active_jobs = await session.scalar(
        select(func.count()).select_from(AiJob).where(AiJob.bundle_id == bundle.id, AiJob.status.in_(("queued", "running")))
    )
    if active_jobs:
        raise_rule(409, "ai_job_active", jobs=active_jobs)
    statement = (
        select(UnitDecision)
        .join(Unit, Unit.id == UnitDecision.unit_id)
        .join(Extraction, Extraction.id == Unit.extraction_id)
        .join(Document, Document.id == Extraction.document_id)
        .where(
            Document.bundle_id == bundle.id, Document.side == "old", Unit.status == UNIT_ACTIVE,
            Unit.group_unit_id.is_(None),
        )
    )
    if payload.document_id is not None:
        statement = statement.where(Document.id == payload.document_id)
    decisions = [row for row in (await session.scalars(statement)).all() if not is_unassigned(row)]
    suggestion_ids = sorted({row.suggestion_id for row in decisions if row.suggestion_id is not None})
    if suggestion_ids:  # 떼어 내기가 칸을 비우므로 먼저 남긴다
        await reject_suggestions(session, suggestion_ids, actor)
    report = DetachReport(reset_unit_ids=[], deleted_target_ids=[], held_unit_ids=[], held_target_ids=[])
    if decisions:
        report = await detach_units(
            session, bundle_id=bundle.id, unit_ids=[row.unit_id for row in decisions], cause="cleared", actor=actor
        )
    out = ResetOut(
        dry_run=payload.dry_run, unassigned_units=len(report.reset_unit_ids), deleted_targets=len(report.deleted_target_ids),
        held_units=len(report.held_unit_ids), held_targets=len(report.held_target_ids),
    )
    if payload.dry_run:
        await session.rollback()
        return out
    if decisions:
        record_event(
            session, bundle_id=bundle.id, actor=actor, action="decision.reset",
            target_type="bundle" if payload.document_id is None else "document",
            target_ids=[bundle.id if payload.document_id is None else payload.document_id],
            detail=out.model_dump(exclude={"dry_run"}),
        )
    await session.flush()
    return out


def _join_unit_decisions(statement: Select[Any], group_decision: AliasedClass[UnitDecision]) -> Select[Any]:
    """단위 → 문서·자기 판단, 그리고 묶인 칸 문장이면 그룹 단위의 판단(바깥 조인)."""
    return (
        statement.join(Extraction, Extraction.id == Unit.extraction_id)
        .join(Document, Document.id == Extraction.document_id)
        .join(UnitDecision, UnitDecision.unit_id == Unit.id)
        .outerjoin(group_decision, group_decision.unit_id == Unit.group_unit_id)
    )


async def list_units(
    session: AsyncSession,
    bundle_id: int,
    *,
    lang: str | None,
    status: str | None,
    document_id: int | None,
    target_doc_id: int | None,
    limit: int,
    offset: int,
) -> UnitsPageOut:
    """옛 문서 활성 단위(판단 가능 단위 전부) — 판단·새 문장 id·짝·커버 상태. 정렬 키 순이고 질의는 넷(개수·쪽·새 문장·짝)이다."""
    group_decision = aliased(UnitDecision)
    # 숨긴 New 문장에만 이어진 줄은 다시 할 일로 읽는다(D10)
    reopened = await load_reopened_unit_ids(session, [bundle_id])
    # 상태로 거르려면 SQL이 커버 상태를 알아야 한다 — get_cover_status와 같은 규칙(그룹 단위 판단이 먼저).
    # 제외(제목)은 응답의 status처럼 미배정으로 거른다(따로 싣는 title_excluded가 가른다)
    cover_status = reopen_status(
        func.coalesce(group_decision.status, UnitDecision.status), func.coalesce(Unit.group_unit_id, Unit.id), reopened
    )
    conditions = [Document.bundle_id == bundle_id, Document.side == "old", Unit.status == UNIT_ACTIVE]
    if lang is not None:
        conditions.append(Unit.lang == lang)
    if status is not None:
        conditions.append(cover_status == status)
    if document_id is not None:
        conditions.append(Document.id == document_id)
    if target_doc_id is not None:
        conditions.append(
            Unit.id.in_(
                select(TargetSource.unit_id)
                .join(TargetSentence, TargetSentence.id == TargetSource.target_id)
                .where(TargetSentence.target_doc_id == target_doc_id)
            )
        )
    total = await session.scalar(
        _join_unit_decisions(select(func.count()).select_from(Unit), group_decision).where(*conditions)
    )
    rows = (
        await session.execute(
            _join_unit_decisions(select(Unit, Document, UnitDecision, group_decision), group_decision)
            .where(*conditions)
            .order_by(Document.id, Unit.pos_seq, Unit.pos_start, Unit.id)
            .limit(limit)
            .offset(offset)
        )
    ).all()
    target_ids: dict[int, list[int]] = defaultdict(list)
    target_doc_ids: dict[int, set[int]] = defaultdict(set)
    if rows:
        links = await session.execute(
            select(TargetSource.unit_id, TargetSource.target_id, TargetSentence.target_doc_id)
            .join(TargetSentence, TargetSentence.id == TargetSource.target_id)
            .where(TargetSource.unit_id.in_([unit.id for unit, *_ in rows]))
            .order_by(TargetSource.target_id)
        )
        for unit_id, target_id, target_doc_id in links:
            target_ids[unit_id].append(target_id)
            target_doc_ids[unit_id].add(target_doc_id)
    pair_ids = await load_pair_of(session, [unit.id for unit, *_ in rows])
    captioned = await find_captioned_units(session, [unit.id for unit, *_ in rows])
    # 1수준 제목(제외(제목)의 재료) — 이 쪽의 제목 단위가 든 추출만 읽는다
    top_headings = await load_top_heading_ids(
        session, {unit.extraction_id for unit, *_ in rows if unit.kind == "heading"}
    )
    items = []
    for unit, document, decision, group in rows:
        decisions = {unit.id: decision} if group is None else {unit.id: decision, group.unit_id: group}
        status, title_excluded = split_excluded(get_cover_status(unit, decisions, reopened, top_headings))
        items.append(
            UnitRowOut(
                unit_id=unit.id, document_id=document.id, display_id=compute_display_id(document, unit),
                kind=unit.kind, lang=unit.lang, text=unit.text,
                content_start=get_content_start(unit.text, get_hidden_len(unit)), table_id=unit.table_id,
                row_index=unit.row_index,
                group_unit_id=unit.group_unit_id, pair_id=pair_ids.get(unit.id),
                status=status, title_excluded=title_excluded,
                decision=DecisionOut.model_validate(decision), target_ids=target_ids.get(unit.id, []),
                target_doc_ids=sorted(target_doc_ids.get(unit.id, ())),
                has_caption_target=unit.id in captioned,
                caption_figure_id=unit.caption_figure_id,
            )
        )
    return UnitsPageOut(total=total or 0, items=items)


async def find_captioned_units(session: AsyncSession, unit_ids: list[int]) -> set[int]:
    """출처 새 문장 아래 캡션 새 문장(captions.is_caption_target과 같은 꼴)이 있는 단위 — 써 넣은 캡션은 캡션 단위가 없어 화면이 이것으로 안다."""
    caption = aliased(TargetSentence)
    rows = await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.unit_id)
        .join(caption, caption.parent_target_id == TargetSource.target_id)
        .where(
            TargetSource.unit_id.in_(chunk), caption.kind == "sentence",
            caption.cell_row.is_(None), caption.cell_col.is_(None),
        )
        .distinct(),
        unit_ids,
    )
    return {unit_id for (unit_id,) in rows}
