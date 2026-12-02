"""입구 2 — 새 문서 단위에서 새 문장 만들기(절 경로·표·그림), 같은 글 후보(1:1 · 1:다 · 다:1), 같은 글자 짝·신규 한 번에 확정 (스펙 §6.7, §7.7)."""

from collections import Counter, defaultdict
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal, Self

from pydantic import BaseModel, Field, model_validator
from sqlalchemy import Row, case, func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.clock import now
from app.sop.ai.adoption import adopt_suggestions
from app.sop.ai.apply import close_unused_suggestions, find_covering, load_live_suggestions
from app.sop.captions import CAPTION_KIND
from app.sop.cell_places import load_cell_places
from app.sop.checks import check_sentence
from app.sop.constants import HEADING_TARGET, REPEATED_PARTS, TEXT_TARGET_KINDS, TRAILING_PARTS
from app.sop.decision_steps import UndoMetaIn
from app.sop.decisions import NEUTRAL, SENTENCE_SOURCE_KINDS, DbId
from app.sop.detach import (
    CONFIRMED,
    ORIGIN_NEW_DOC,
    UNASSIGNED,
    DetachReport,
    detach_units,
    is_unassigned,
    sweep_translations,
)
from app.sop.errors import raise_rule
from app.sop.events import record_event
from app.sop.groups import TABLE_UNIT_KINDS, GroupOut, build_group_out, select_in_chunks
from app.sop.hidden_sections import load_hidden_target_ids
from app.sop.identity_text import (
    get_identity_key,
    is_identity_too_weak,
    load_identity_stop_phrases,
    normalize_wording,
)
from app.sop.membership import ensure_editable, lock_bundle
from app.sop.models import (
    Bundle,
    Document,
    Extraction,
    SourceBlock,
    SourceTable,
    TargetDoc,
    TargetSentence,
    TargetSource,
    Unit,
    UnitDecision,
)
from app.sop.numbering import get_hidden_len
from app.sop.pair_settle import settle_pairs
from app.sop.segment import RULE_HEADING_TARGET, RULE_PARAGRAPH, read_heading_level
from app.sop.table_labels import CellPlaceOut
from app.sop.units import UNIT_ACTIVE, get_latest_extraction_id

SECTION_SEPARATOR = " › "
MAX_BULK_MATCH = 1000  # 한 번에 확정 요청의 같은 글자 짝 + 신규 항목 합계 상한
NEW_SHAPE = "new"  # 묶기 제안의 신규 모양 — 짝 없는 입구 2 새 문장(ai/match_jobs의 계획이 쓴다)
_MATCH_KIND = "match"


# --- 요청·응답 ---


# 같은 글 묶음의 모양 — 1:1, 한 Old가 New 여러 곳(1:다), Old 여럿이 New 한 곳(다:1). 양쪽 모두 여럿(다:다)은 후보가 아니다(F6-R2)
IdenticalShape = Literal["one_to_one", "one_to_many", "many_to_one"]


class IdenticalCandidate(BaseModel):
    """같은 글 후보의 짝 하나(Old 단위 ↔ New 문장) — 1:다 · 다:1 묶음은 짝마다 한 줄이고 shape가 같다(1:다는 unit_id가, 다:1은 target_id가 같다)."""

    unit_id: int
    target_id: int
    lang: str
    text: str  # New 문장의 글 — Old 글과는 번호 · 글머리 · 공백 모양이 다를 수 있다(identity_text.normalize_identity로 같은 글)
    # 한 번에 확정 요청에 그대로 싣는 revision — 화면이 후보마다 묶음을 다시 부르지 않아도 된다
    unit_revision: int
    target_revision: int
    # New 표 칸 새 문장이면 그 표 새 문장(F5) — 칸만 한 번에 확정하면 표를 반만 정하게 되어 모아 확정은 이 줄을 기본으로 담지 않는다(D5)
    parent_target_id: int | None = None
    place: CellPlaceOut | None = None  # 칸이면 자리 이름 재료("Table 2 · C-3"), 문장이면 null
    shape: IdenticalShape = "one_to_one"
    # 앞머리(번호 · "T-101" 같은 라벨)를 떼야만 같은 묶음 — 1:다 · 다:1, 그리고 글자가 같은 형제들이 먼저 짝을 맺고 남은 1:1.
    # 번호만 다시 매긴 같은 문장일 수도, 설비 번호가 다른 문장일 수도 있어 모아 확정 판이 기본으로 담지 않는다(사람이 일부러 켠다).
    # 글자가 같은 되풀이와 홀로 선 1:1은 false
    loose: bool = False


class IdenticalItemIn(BaseModel):
    unit_id: DbId
    unit_revision: DbId
    target_id: DbId
    target_revision: DbId


class NewItemIn(BaseModel):
    target_id: DbId
    revision: DbId


class BulkMatchIn(BaseModel):
    identical: list[IdenticalItemIn] = Field(default_factory=list, max_length=MAX_BULK_MATCH)
    new: list[NewItemIn] = Field(default_factory=list, max_length=MAX_BULK_MATCH)
    undo: UndoMetaIn | None = None

    @model_validator(mode="after")
    def check_size(self) -> Self:
        if not 1 <= len(self.identical) + len(self.new) <= MAX_BULK_MATCH:
            raise ValueError(f"send 1 to {MAX_BULK_MATCH} items in identical and new together")
        return self


# --- 새 문서 단위 → 새 문장 ---


@dataclass(frozen=True)
class _Want:
    """단위 하나가 가져야 할 입구 2 새 문장의 모습 — 부모 id는 표 새 문장이 생긴 뒤에 정한다."""

    unit_id: int
    rank: int  # 새 문장을 갖는 단위 사이의 문서 순서
    kind: str
    lang: str
    text: str
    grid: dict[str, int] | None
    section_path: str
    group_unit_id: int | None  # 묶인 칸 문장·캡션이면 그 표·그림 단위(그 단위도 새 문장을 가질 때만)
    cell_row: int | None
    cell_col: int | None


def _build_want(row: Row[Any], rank: int, path: str, targeted: set[int]) -> _Want:
    """표·그림은 언어 중립에 글자 없음, 묶인 칸 문장은 칸 자리를, 캡션은 칸 좌표 없이 부모만 갖는다(captions.is_caption_target).

    그룹 단위가 새 문장을 갖지 않으면 보통 문장이다. 제목 단위(규칙 3부터, _plan_targets)는 제목 새 문장 — 글 · 언어는 문장처럼 원문 그대로다.
    """
    kind, lang, text, grid = "sentence", row.lang, row.text, None
    group_unit_id = cell_row = cell_col = None
    if row.kind == "heading":
        kind = HEADING_TARGET
    elif row.kind in TABLE_UNIT_KINDS:
        # 관계 묶음 저장의 "그대로" 표 모양(R27)과 같다
        kind, lang, text, grid = "table", NEUTRAL, "", {"rows": row.n_rows, "cols": row.n_cols}
    elif row.kind == "figure":
        kind, lang, text = "figure", NEUTRAL, ""
    elif row.group_unit_id in targeted:
        group_unit_id = row.group_unit_id
        if row.kind != CAPTION_KIND:
            cell_row, cell_col = row.block_row_index, row.block_col_index
    return _Want(row.id, rank, kind, lang, text, grid, path, group_unit_id, cell_row, cell_col)


def _read_heading_level(row: Row[Any]) -> int | None:
    """제목 단위의 단계 — 제목 스타일의 단계, 없으면 띠 표 번호의 단계(규칙 2의 문서만 band_signals가 있다)."""
    return read_heading_level(row.heading_level, row.band_signals)


def _is_heading_targeted(row: Row[Any]) -> bool:
    """제목 단위가 새 문장을 갖는가 — 규칙 3 이상으로 올린 문서만(F8-R1). 이미 올린 문서(규칙 1 · 2)는 편집 뒤에도 갖지 않는다."""
    return row.kind == "heading" and row.split_rule >= RULE_HEADING_TARGET


def _plan_targets(rows: Sequence[Row[Any]]) -> list[_Want]:
    """정렬 키 순 활성 단위 → 새 문장을 가져야 할 단위와 그 모습(머리말·꼬리말은 새 문장이 없고, 제목은 규칙 3 이상의 문서만 갖는다).

    제목 새 문장의 절 경로는 그 제목까지다("1. 준비 › 1.1 장비"의 제목 "1.1 장비"는 그 경로) — 결과물 C의 절 칸에서 제목이 그 절의 첫 줄로
    제자리에 선다. 경로에 들지 않는 제목(단계 있는 문서의 단계 없는 조항 번호 줄 · 본문 흐름 밖)은 문장처럼 지금 경로다.

    절 경로는 본문 흐름(본문과 그 안의 글 상자)의 제목을 단계로 쌓아 " › "로 이은 것이다. 추출기는 본문 → 머리말·꼬리말 →
    각주·미주 순으로 블록을 내므로 본문 뒤 부분이 처음 나오면 흐름이 끝나고, 각주·미주는 마지막 본문 절을 물려받지 않고 빈
    경로다. 띠 표 제목은 번호의 단계다. 제목 단계가 하나도 없는 문서는 조항 번호만 있는 제목을 1단계로 보고, 단계가 있는 문서의 단계 없는 조항 번호 줄은
    경로에 넣지 않는다(스타일 제목이 이미 절을 정한다).
    """
    in_flow = []
    has_ended = False
    for row in rows:
        has_ended = has_ended or row.part in TRAILING_PARTS
        in_flow.append(not has_ended)
    has_levels = any(
        is_body and row.kind == "heading" and _read_heading_level(row) is not None
        for row, is_body in zip(rows, in_flow, strict=True)
    )
    targeted = {
        row.id for row in rows if row.part not in REPEATED_PARTS and (row.kind != "heading" or _is_heading_targeted(row))
    }
    # 묶음 단위가 새 문장을 갖지 않는 캡션은 만들지 않는다 — 최상위 캡션 새 문장은 어디에도 없다(캡션은 늘 묶음의 자식)
    targeted -= {row.id for row in rows if row.kind == CAPTION_KIND and row.group_unit_id not in targeted}
    stack: list[tuple[int, str]] = []
    wants: list[_Want] = []
    for row, is_body in zip(rows, in_flow, strict=True):
        if row.kind == "heading" and is_body:
            level = _read_heading_level(row)
            if level is not None or not has_levels:
                level = level if level is not None else 1
                while stack and stack[-1][0] >= level:
                    stack.pop()
                stack.append((level, row.text))
        if row.id in targeted:
            path = SECTION_SEPARATOR.join(text for _, text in stack) if is_body else ""
            wants.append(_build_want(row, len(wants), path, targeted))
    return wants


async def _load_wants(session: AsyncSession, document: Document) -> list[_Want]:
    """문서의 지금 활성 단위로 새 문장 계획을 세운다 — 질의 한 번(과 최신 추출 찾기)."""
    extraction_id = await get_latest_extraction_id(session, document.id)
    if extraction_id is None:
        return []
    rows = (
        await session.execute(
            select(
                Unit.id, Unit.kind, Unit.text, Unit.lang, Unit.group_unit_id,
                SourceBlock.part, SourceBlock.heading_level, SourceBlock.row_index.label("block_row_index"),
                SourceBlock.col_index.label("block_col_index"), SourceTable.n_rows, SourceTable.n_cols,
                Extraction.split_rule,
                # 띠 표 단계는 New의 띠 표가 제목 줄로 올라오는 규칙 2부터 본다 — 이미 올린 New(규칙 1)의 절 경로를 바꾸지 않는다
                case(
                    ((Unit.kind == "heading") & (Extraction.split_rule >= RULE_PARAGRAPH), SourceTable.signals)
                ).label("band_signals"),
            )
            # 단위 자리(pos_seq)의 블록이 부분·제목 단계·칸 자리를 준다(표 단위는 첫 칸, 칸 문장은 자기 칸)
            .join(SourceBlock, (SourceBlock.extraction_id == Unit.extraction_id) & (SourceBlock.seq == Unit.pos_seq))
            .join(Extraction, Extraction.id == Unit.extraction_id)
            .outerjoin(SourceTable, SourceTable.id == Unit.table_id)
            # 잡음 표시 단위(목차 줄)는 새 문장을 만들지 않는다(설계 2c) — 목차 줄은 문장 단위라 절 경로(제목)에도 닿지 않는다
            .where(Unit.extraction_id == extraction_id, Unit.status == UNIT_ACTIVE, Unit.noise_kind.is_(None))
            .order_by(Unit.pos_seq, Unit.pos_start, Unit.id)
        )
    ).all()
    return _plan_targets(rows)


async def _load_doc_targets(session: AsyncSession, document: Document) -> list[TargetSentence]:
    return list(
        await session.scalars(
            select(TargetSentence).where(
                TargetSentence.target_doc_id == document.target_doc_id, TargetSentence.origin == ORIGIN_NEW_DOC
            )
        )
    )


async def _is_manual_order(session: AsyncSession, document: Document) -> bool:
    return (await session.get_one(TargetDoc, document.target_doc_id)).manual_order


def _decide_new_orders(missing: list[_Want], targets: list[TargetSentence], is_manual: bool) -> dict[int, int]:
    """새로 만들 새 문장의 order_index — 순서를 사람이 정한(manual_order) 문서면 지금 최댓값 + 1부터 단위 순서대로, 아니면 단위 순서."""
    if not is_manual:
        return {want.unit_id: want.rank for want in missing}
    start = max((target.order_index for target in targets), default=-1) + 1
    return {want.unit_id: start + offset for offset, want in enumerate(missing)}


async def _insert_targets(
    session: AsyncSession, document: Document, missing: list[_Want], ids_by_unit: dict[int, int], orders: dict[int, int]
) -> list[int]:
    """미배정 새 문장을 묶음 INSERT로 쓴다 — 표 새 문장을 먼저 써야 칸 새 문장이 부모 id를 안다. ids_by_unit에 만든 것을 더한다."""
    created: list[tuple[int, int]] = []  # (order_index, 새 문장 id)
    for is_cell in (False, True):
        batch = [want for want in missing if (want.group_unit_id is not None) == is_cell]
        if not batch:
            continue
        rows = [
            {
                "bundle_id": document.bundle_id, "target_doc_id": document.target_doc_id, "origin": ORIGIN_NEW_DOC,
                "new_unit_id": want.unit_id, "status": UNASSIGNED, "order_index": orders[want.unit_id],
                "section_path": want.section_path, "kind": want.kind, "lang": want.lang, "confirmed_text": want.text,
                "grid": want.grid, "cell_row": want.cell_row, "cell_col": want.cell_col,
                "parent_target_id": ids_by_unit[want.group_unit_id] if want.group_unit_id is not None else None,
            }
            for want in batch
        ]
        target_ids = await session.scalars(
            insert(TargetSentence).returning(TargetSentence.id, sort_by_parameter_order=True), rows
        )
        for want, target_id in zip(batch, target_ids, strict=True):
            ids_by_unit[want.unit_id] = target_id
            created.append((orders[want.unit_id], target_id))
    return [target_id for _, target_id in sorted(created)]


async def create_new_doc_targets(
    session: AsyncSession, document: Document, unit_ids: Collection[int] | None = None
) -> list[int]:
    """새 문서(입구 2)의 단위 중 새 문장이 없는 것마다 미배정 새 문장을 만든다 — 확정 글자는 원문 그대로. 커밋은 호출부가 한다.

    unit_ids를 주면 그 단위들(과 묶인 칸 문장의 표 단위)만 만들고, 절 경로·순서는 문서 전체의 지금 단위로 계산한다.
    이미 있는 새 문장은 고치지 않는다(편집 뒤 전체 맞추기는 sync_new_doc_targets). 만든 새 문장 id를 순서대로 돌려준다.
    """
    if unit_ids is not None and not unit_ids:
        return []
    wants = await _load_wants(session, document)
    targets = await _load_doc_targets(session, document)
    ids_by_unit = {target.new_unit_id: target.id for target in targets}
    selected = None if unit_ids is None else set(unit_ids)
    if selected is not None:
        # 칸 새 문장은 부모가 있어야 하므로 표 새 문장이 없으면 함께 만든다
        selected |= {
            want.group_unit_id for want in wants if want.unit_id in selected and want.group_unit_id is not None
        }
    missing = [
        want for want in wants if want.unit_id not in ids_by_unit and (selected is None or want.unit_id in selected)
    ]
    if not missing:
        return []
    orders = _decide_new_orders(missing, targets, await _is_manual_order(session, document))
    return await _insert_targets(session, document, missing, ids_by_unit, orders)


def _refresh_targets(
    targets: list[TargetSentence], wants: dict[int, _Want], ids_by_unit: dict[int, int], is_manual: bool
) -> list[int]:
    """남은 새 문장의 자리를 지금 단위에 맞추고 자리가 바뀐 새 문장을 돌려준다.

    절 경로·언어·칸 부모와 좌표가 바뀌면 revision을 올린다(낡은 화면이 덮어쓰지 않게). 순서는 사람이 정한 문서가 아니면 단위
    순서로 다시 매기고, 순서만 바뀐 것은 revision을 올리지 않는다(편집마다 문서의 모든 새 문장이 409가 되지 않게).
    """
    moved: list[int] = []
    for target in targets:
        want = wants[target.new_unit_id]
        parent_id = ids_by_unit[want.group_unit_id] if want.group_unit_id is not None else None
        placement = (want.section_path, want.lang, parent_id, want.cell_row, want.cell_col)
        if placement != (target.section_path, target.lang, target.parent_target_id, target.cell_row, target.cell_col):
            target.section_path, target.lang, target.parent_target_id, target.cell_row, target.cell_col = placement
            target.revision += 1
            moved.append(target.id)
        if not is_manual and target.order_index != want.rank:
            target.order_index = want.rank
    return moved


async def sync_new_doc_targets(
    session: AsyncSession,
    document: Document,
    *,
    created_unit_ids: Collection[int],
    retired_unit_ids: Collection[int],
    actor: str,
    restoring_unit_ids: Collection[int] = (),
) -> DetachReport:
    """쪼개기 편집 뒤 새 문서 하나의 새 문장 전체를 지금 단위에 맞춘다. 커밋은 호출부가 한다(묶음 잠금은 호출부가 쥔다).

    1) 단위가 은퇴했거나 새 문장을 갖지 않게 된 새 문장은 떼어 내며 지우고(detach_units, 표가 지워지면 칸도 함께)
    2) 새 문장이 없는 단위마다 만들고(표 먼저 — 칸이 다시 묶이면 부모가 있어야 한다) 3) 남은 새 문장의 절 경로·언어·칸 부모와
    좌표·순서를 고치고 자리가 바뀐 새 문장의 번역을 다시 보게 한다. 제목 편집·언어 바꾸기·표 묶음 바꾸기는 단위를 제자리에서 바꾸므로
    만든·은퇴한 단위만 보면 낡는다.
    created_unit_ids는 전체를 다시 맞추므로 참고만 한다. 질의 수는 단위 수와 무관하다(수정은 바뀐 칸 묶음별 executemany).
    restoring_unit_ids의 새 문장은 만들지도 고치지도 않는다 — Assign 되돌리기 단계가 곧 옛 id로 되쓴다(decision_steps._move_unit_edit).
    여기서 만들면 단위 하나에 새 문장이 둘이 되고, 아직 되쓰지 않은 표의 칸은 부모를 찾지 못한다.
    """
    wants = {want.unit_id: want for want in await _load_wants(session, document)}
    current = await session.scalars(
        select(TargetSentence.new_unit_id).where(
            TargetSentence.target_doc_id == document.target_doc_id, TargetSentence.origin == ORIGIN_NEW_DOC
        )
    )
    stale = {unit_id for unit_id in current if unit_id not in wants} | set(retired_unit_ids)
    report = await detach_units(session, bundle_id=document.bundle_id, unit_ids=stale, cause="retired", actor=actor)
    targets = await _load_doc_targets(session, document)
    ids_by_unit = {target.new_unit_id: target.id for target in targets}
    restoring = set(restoring_unit_ids)
    missing = [want for want in wants.values() if want.unit_id not in ids_by_unit and want.unit_id not in restoring]
    is_manual = await _is_manual_order(session, document)
    await _insert_targets(session, document, missing, ids_by_unit, _decide_new_orders(missing, targets, is_manual))
    kept = [target for target in targets if target.new_unit_id not in restoring]
    await sweep_translations(session, document.bundle_id, _refresh_targets(kept, wants, ids_by_unit, is_manual))
    await session.flush()
    return report


# --- 같은 글자 후보 ---


def _read_identical_shape(old_count: int, new_count: int) -> IdenticalShape | None:
    """같은 글이 양쪽에 몇 번씩 있나 → 묶음의 모양. 한쪽에 없거나 양쪽 모두 여럿이면(다:다 — 어느 것끼리인지는 사람이 본다) None."""
    if old_count == 1 and new_count == 1:
        return "one_to_one"
    if old_count == 1 and new_count > 1:
        return "one_to_many"
    if old_count > 1 and new_count == 1:
        return "many_to_one"
    return None


def _group_rows(rows: Sequence[Any], read_key: Callable[[Any], tuple[str, str]]) -> dict[tuple[str, str], list[Any]]:
    """열쇠 → 그 열쇠의 줄(받은 차례)."""
    groups: dict[tuple[str, str], list[Any]] = defaultdict(list)
    for row in rows:
        groups[read_key(row)].append(row)
    return groups


def _read_group(old: Row[Any], new: Row[Any], shape: IdenticalShape) -> tuple[str, int]:
    """짝이 든 묶음의 이름 — 1:1 · 1:다는 그 Old 단위, 다:1은 그 New 문장이 묶음 하나다."""
    return ("new", new.id) if shape == "many_to_one" else ("old", old.id)


async def list_identical_candidates(session: AsyncSession, bundle_id: int) -> list[IdenticalCandidate]:
    """옛 미배정·새 문장 없는 단위와 출처 없는 미배정 입구 2 문장 · 제목 새 문장 중 같은 글(F6 · F8) — 옛 단위 순, 짝마다 한 줄.

    두 번에 맺는다. ① (언어, 글자)가 양쪽에 하나씩인 것은 그 둘이 1:1이다(전부터의 규칙) — 앞머리만 다른 문장이 서로 섞이지 않게 먼저 뺀다.
    ② 남은 것은 (언어, identity_text.normalize_identity)로 묶는다 — 번호 · 글머리 · 공백 · 따옴표와 대시 모양 · 끝 마침표만 다르면 같은 글이고,
    1:1 · 1:다 · 다:1 묶음이 후보다(다:다는 뺀다, F6-R2). 앞머리(번호 · 라벨)를 떼야만 같은 1:다 · 다:1 묶음과, ①이 형제를 빼고 남긴 1:1은
    loose로 알린다(판이 기본으로 담지 않는다).
    너무 약한 글(짧은 글 · 숫자와 기호뿐 · 관리자 제외 문구)은 제안하지 않는다(D6).
    New 표 칸 새 문장은 후보다(F5-R1, 사용자 결정 D5 — 카드에서 하나씩 잇거나, 모아 확정에 사람이 일부러 담는다). 묶인 Old 칸
    문장과 캡션 새 문장은 같은 글의 수를 세지만 후보로 내지 않는다 — 그것이 든 묶음은 통째로 빠진다(표 ↔ 표는 표째 잇기(F4) 몫이다).
    질의는 세 번(과 칸 후보가 있을 때 자리 이름 재료)이다.
    """
    group_decision = aliased(UnitDecision)
    old_rows = (
        await session.execute(
            select(
                Unit.id, Unit.lang, Unit.text, Unit.group_unit_id, Unit.number_set, Unit.number_len, UnitDecision.revision
            )
            .join(Extraction, Extraction.id == Unit.extraction_id)
            .join(Document, Document.id == Extraction.document_id)
            .join(UnitDecision, UnitDecision.unit_id == Unit.id)
            .outerjoin(group_decision, group_decision.unit_id == Unit.group_unit_id)
            .where(
                Document.bundle_id == bundle_id, Document.side == "old", Unit.status == UNIT_ACTIVE,
                Unit.kind.in_(SENTENCE_SOURCE_KINDS), Unit.noise_kind.is_(None),
                # 묶인 칸 문장은 그룹 단위의 판단을 따른다(get_cover_status와 같은 규칙). 저장 상태를 읽으므로 제외(제목)으로 보이는
                # 1수준 제목(F8-R3)도 후보다 — 사람이 이으면 그 결정이 이긴다
                func.coalesce(group_decision.status, UnitDecision.status) == UNASSIGNED,
                func.coalesce(group_decision.disposition, UnitDecision.disposition) == UNASSIGNED,
                ~select(TargetSource.unit_id).where(TargetSource.unit_id == Unit.id).exists(),
            )
            .order_by(Document.id, Unit.pos_seq, Unit.pos_start, Unit.id)
        )
    ).all()
    new_unit = aliased(Unit)
    new_rows = (
        await session.execute(
            select(
                TargetSentence.id, TargetSentence.lang, TargetSentence.confirmed_text, TargetSentence.parent_target_id,
                TargetSentence.cell_row, TargetSentence.revision,
                # 새 문장의 글은 제 New 단위의 글이다 — 번호 칸으로 간 번호는 그 단위의 번호 열로 뗀다. 글이 달라졌으면(옛 자료) 번호 열을 믿지 않는다
                case((new_unit.text == TargetSentence.confirmed_text, new_unit.number_set)).label("number_set"),
                case((new_unit.text == TargetSentence.confirmed_text, new_unit.number_len), else_=0).label("number_len"),
            )
            .outerjoin(new_unit, new_unit.id == TargetSentence.new_unit_id)
            .where(
                TargetSentence.bundle_id == bundle_id, TargetSentence.origin == ORIGIN_NEW_DOC,
                TargetSentence.kind.in_(TEXT_TARGET_KINDS), TargetSentence.status == UNASSIGNED,
                ~select(TargetSource.target_id).where(TargetSource.target_id == TargetSentence.id).exists(),
            )
            .order_by(TargetSentence.id)
        )
    ).all()
    # 숨긴 구역의 문장은 같은 글의 수에도 들지 않는다(F9-R3) — 보이는 문장 하나와만 같으면 1:1 후보다
    hidden = await load_hidden_target_ids(session, bundle_id)
    stop_phrases = await load_identity_stop_phrases(session)
    olds = list(enumerate(old_rows))
    news = [row for row in new_rows if row.id not in hidden]
    pairs: list[tuple[int, Row[Any], Row[Any], IdenticalShape, bool]] = []
    # ① 글자가 똑같은 것이 양쪽에 하나씩이면 그 둘이 먼저 1:1이다 — 앞머리만 다른 문장("6.1.3 …" · "6.2.3 …", "T-101 …" · "T-102 …")이
    #    정규화 열쇠 하나로 섞여 제 짝을 잃거나 남의 짝에 묶이지 않게. 맺은 것은 아래 묶음에 다시 들지 않는다
    exact_olds = _group_rows(olds, lambda item: (item[1].lang, item[1].text))
    exact_news = _group_rows(news, lambda row: (row.lang, row.confirmed_text))
    paired_olds: set[int] = set()
    paired_news: set[int] = set()
    paired_keys: set[tuple[str, str]] = set()  # ①이 짝을 맺은 정규화 열쇠 — 그 열쇠의 남은 것은 제 짝을 잃은 형제다
    for key, old_matches in exact_olds.items():
        new_matches = exact_news.get(key, [])
        if len(old_matches) == 1 and len(new_matches) == 1:
            (index, old), new = old_matches[0], new_matches[0]
            paired_olds.add(old.id)
            paired_news.add(new.id)
            paired_keys.add(get_identity_key(old.lang, old.text, get_hidden_len(old)))
            paired_keys.add(get_identity_key(new.lang, new.confirmed_text, get_hidden_len(new)))
            pairs.append((index, old, new, "one_to_one", False))
    # ② 남은 것은 정규화한 글로 묶는다 — 1:1 · 1:다 · 다:1
    loose_olds = _group_rows(
        [item for item in olds if item[1].id not in paired_olds],
        lambda item: get_identity_key(item[1].lang, item[1].text, get_hidden_len(item[1])),
    )
    loose_news = _group_rows(
        [row for row in news if row.id not in paired_news],
        lambda row: get_identity_key(row.lang, row.confirmed_text, get_hidden_len(row)),
    )
    for key, old_matches in loose_olds.items():
        new_matches = loose_news.get(key, [])
        shape = _read_identical_shape(len(old_matches), len(new_matches))
        if shape is None:
            continue
        wordings = {normalize_wording(old.text) for _, old in old_matches} | {
            normalize_wording(new.confirmed_text) for new in new_matches
        }
        # 앞머리만 다른 묶음 — 1:다 · 다:1은 늘, 1:1은 ①이 같은 열쇠의 형제를 빼고 남긴 것일 때만("T-101" · "T-102"가 제 짝을 찾고 남은
        # "T-103 …" ↔ "T-104 …"는 다른 문장이기 쉽다). 홀로 선 1:1(번호만 다시 매긴 문장)은 지금처럼 담는다
        is_loose = len(wordings) > 1 and (shape != "one_to_one" or key in paired_keys)
        pairs.extend((index, old, new, shape, is_loose) for index, old in old_matches for new in new_matches)
    # 너무 약한 글은 제안하지 않는다. 칸 새 문장은 칸 좌표가 있는 것만 — 캡션 새 문장(부모만 있고 좌표 없음)은 표 · 그림의 이름이고,
    # 묶인 Old 칸 문장과 함께 수는 세되(위에서 짝과 묶음에 들었다) 후보로 내지 않는다 — 그것이 든 묶음은 통째로 빠진다
    dropped = {
        _read_group(old, new, shape) for _, old, new, shape, _ in pairs
        if old.group_unit_id is not None or (new.parent_target_id is not None and new.cell_row is None)
    }
    pairs = [
        pair for pair in pairs
        if _read_group(pair[1], pair[2], pair[3]) not in dropped
        and not is_identity_too_weak(get_identity_key(pair[1].lang, pair[1].text, get_hidden_len(pair[1]))[1], stop_phrases)
    ]
    pairs.sort(key=lambda pair: (pair[0], pair[2].id))
    places = await load_cell_places(session, [new.id for _, _, new, _, _ in pairs if new.parent_target_id is not None])
    return [
        IdenticalCandidate(
            unit_id=old.id, target_id=new.id, lang=new.lang, text=new.confirmed_text,
            unit_revision=old.revision, target_revision=new.revision,
            parent_target_id=new.parent_target_id, place=places.get(new.id), shape=shape, loose=is_loose,
        )
        for _, old, new, shape, is_loose in pairs
    ]


# --- 한 번에 확정 ---


@dataclass
class _BulkState:
    units: dict[int, tuple[Unit, UnitDecision]]  # 요청한 단위 중 이 묶음 옛 문서의 활성 단위와 그 판단
    targets: dict[int, TargetSentence]  # 요청한 새 문장 중 이 묶음 것
    sourced_unit_ids: set[int]  # 요청한 단위 중 어느 새 문장의 출처인 것
    sourced_target_ids: set[int]  # 요청한 새 문장 중 출처가 있는 것
    children: dict[int, set[int]]  # 신규로 요청한 표·그림 새 문장 → 그 칸·캡션 새 문장


def _find_duplicates(values: list[int]) -> list[int]:
    return sorted(value for value, count in Counter(values).items() if count > 1)


async def _load_bulk_state(
    session: AsyncSession, bundle_id: int, payload: BulkMatchIn, unit_ids: list[int], target_ids: list[int]
) -> _BulkState:
    """검사에 쓸 지금 모습 — 질의 수는 항목 수와 무관하다(긴 IN 목록은 select_in_chunks가 나눈다)."""
    units = {
        unit.id: (unit, decision)
        for unit, decision in await select_in_chunks(
            session,
            lambda chunk: select(Unit, UnitDecision)
            .join(UnitDecision, UnitDecision.unit_id == Unit.id)
            .join(Extraction, Extraction.id == Unit.extraction_id)
            .join(Document, Document.id == Extraction.document_id)
            .where(Unit.id.in_(chunk), Document.bundle_id == bundle_id, Document.side == "old", Unit.status == UNIT_ACTIVE),
            unit_ids,
        )
    }
    targets = {
        row[0].id: row[0]
        for row in await select_in_chunks(
            session,
            lambda chunk: select(TargetSentence).where(TargetSentence.id.in_(chunk), TargetSentence.bundle_id == bundle_id),
            target_ids,
        )
    }
    sourced_units = await select_in_chunks(
        session, lambda chunk: select(TargetSource.unit_id).where(TargetSource.unit_id.in_(chunk)), unit_ids
    )
    sourced_targets = await select_in_chunks(
        session, lambda chunk: select(TargetSource.target_id).where(TargetSource.target_id.in_(chunk)), target_ids
    )
    bundles = [
        item.target_id for item in payload.new
        if item.target_id in targets and targets[item.target_id].kind in ("table", "figure")
    ]
    children: dict[int, set[int]] = defaultdict(set)
    for child_id, parent_id in await select_in_chunks(
        session,
        lambda chunk: select(TargetSentence.id, TargetSentence.parent_target_id).where(
            TargetSentence.parent_target_id.in_(chunk)
        ),
        bundles,
    ):
        children[parent_id].add(child_id)
    return _BulkState(
        units=units, targets=targets, sourced_unit_ids={row[0] for row in sourced_units},
        sourced_target_ids={row[0] for row in sourced_targets}, children=children,
    )


def _check_bulk_revisions(payload: BulkMatchIn, state: _BulkState) -> None:
    """낡은 단위 판단·새 문장을 모두 모아 409 하나로 — 없는 id는 다음 검사(422)가 맡는다."""
    conflicts = [
        {"entity": "unit", "id": item.unit_id, "current_revision": state.units[item.unit_id][1].revision}
        for item in payload.identical
        if item.unit_id in state.units and item.unit_revision != state.units[item.unit_id][1].revision
    ]
    revisions = [(item.target_id, item.target_revision) for item in payload.identical]
    revisions += [(item.target_id, item.revision) for item in payload.new]
    conflicts += [
        {"entity": "target", "id": target_id, "current_revision": state.targets[target_id].revision}
        for target_id, revision in revisions
        if target_id in state.targets and revision != state.targets[target_id].revision
    ]
    if conflicts:
        raise_rule(409, "revision_conflict", conflicts=conflicts)


def _is_identical_pair(item: IdenticalItemIn, state: _BulkState, new_ids: Collection[int]) -> bool:
    """옛 단위는 미배정·새 문장 없음, 새 문장은 출처 없는 미배정 입구 2 문장, (언어, 글자)가 정확히 같다.

    Old 칸 문장은 표와 한 관계 묶음이라 1:1로 확정하지 않는다. New 칸 새 문장(F5)은 그 표 새 문장이 같은 요청의 신규(new_ids)에
    있을 때만 받는다 — 표와 칸이 한 묶음이라(닫힘) 칸 하나만 확정하면 표를 반만 정하게 된다. 나머지 칸은 신규 검사가 함께 담게 한다.
    """
    loaded, target = state.units.get(item.unit_id), state.targets.get(item.target_id)
    if loaded is None or target is None:
        return False
    unit, decision = loaded
    is_free_unit = (
        unit.kind in SENTENCE_SOURCE_KINDS and unit.group_unit_id is None and is_unassigned(decision)
        and unit.id not in state.sourced_unit_ids
    )
    is_closed = target.parent_target_id is None or (target.cell_row is not None and target.parent_target_id in new_ids)
    is_free_target = (
        target.origin == ORIGIN_NEW_DOC and target.kind in TEXT_TARGET_KINDS and is_closed
        and target.status == UNASSIGNED and target.id not in state.sourced_target_ids
    )
    return is_free_unit and is_free_target and (unit.lang, unit.text) == (target.lang, target.confirmed_text)


def _check_bulk_items(payload: BulkMatchIn, state: _BulkState) -> None:
    """같은 글자 짝은 422 not_identical, 신규는 출처 없는 입구 2 새 문장이 아니거나 표·칸을 반만 담으면 422 not_new — 첫 항목.

    표의 칸은 신규 또는 같은 글자 짝(F5 — 칸 새 문장)으로 담겨야 표가 닫힌다.
    """
    new_ids = {item.target_id for item in payload.new}
    for item in payload.identical:
        if not _is_identical_pair(item, state, new_ids):
            raise_rule(422, "not_identical", unit_id=item.unit_id, target_id=item.target_id)
    listed = new_ids | {item.target_id for item in payload.identical}
    for item in payload.new:
        target = state.targets.get(item.target_id)
        # 표·그림과 그 칸·캡션은 한 관계 묶음이라 함께 담아야 한다(관계 묶음 저장의 닫힘과 같은 이유)
        is_new = (
            target is not None and target.origin == ORIGIN_NEW_DOC and target.id not in state.sourced_target_ids
            and (target.parent_target_id is None or target.parent_target_id in listed)
            and state.children[target.id] <= listed
        )
        if not is_new:
            raise_rule(422, "not_new", target_id=item.target_id)


def _confirm(item: UnitDecision | TargetSentence, actor: str, stamp: datetime) -> None:
    item.status, item.hold_reason, item.confirmed_by, item.confirmed_at = CONFIRMED, "", actor, stamp
    item.revision += 1


async def _write_bulk(session: AsyncSession, bundle_id: int, payload: BulkMatchIn, state: _BulkState, actor: str) -> None:
    """같은 글자 짝은 출처 연결·그대로·양쪽 확정, 신규는 신규 확정(AI 제안이었으면 그대로 채택). 글자가 같아도 쓰기 길은 관계 묶음 저장처럼 문장 검사를 거친다."""
    stamp = now()
    links = []
    for item in payload.identical:
        unit, decision = state.units[item.unit_id]
        target = state.targets[item.target_id]
        links.append({"target_id": target.id, "unit_id": unit.id, "seq": 0})
        target.change_type = "as_is"
        target.warnings = check_sentence([unit.text], target.confirmed_text)
        _confirm(target, actor, stamp)
        decision.disposition, decision.move_target_code, decision.reason = "assigned", "", ""
        _confirm(decision, actor, stamp)
    for item in payload.new:
        target = state.targets[item.target_id]
        target.change_type, target.warnings = "new", []
        _confirm(target, actor, stamp)
    if links:
        await session.execute(insert(TargetSource), links)
    await _link_new_suggestions(session, bundle_id, payload, state)
    suggestion_ids = {state.targets[item.target_id].suggestion_id for item in payload.new}
    await adopt_suggestions(session, suggestion_ids - {None}, actor, stamp)


async def _link_new_suggestions(session: AsyncSession, bundle_id: int, payload: BulkMatchIn, state: _BulkState) -> None:
    """신규로 확정하는 새 문장을 덮는 살아 있는 신규 제안에 잇는다 — 신규 확정은 제안과 같은 결정이라 받은 것으로 센다(설계 §5 3-5).

    제안의 새 문장(표·그림은 칸·캡션까지)이 모두 이번에 신규로 확정될 때만 잇는다. 사람이 Use로 이미 이어 둔 새 문장은 그대로 둔다.
    """
    listed = {item.target_id for item in payload.new}
    if not listed:
        return
    live = await load_live_suggestions(session, bundle_id, (_MATCH_KIND,))
    for suggestion in find_covering(live, target_ids=listed):
        target_ids = suggestion.content.get("target_ids", ())
        if suggestion.content.get("shape") != NEW_SHAPE or not set(target_ids) <= listed:
            continue
        for target_id in target_ids:
            target = state.targets[target_id]
            if target.suggestion_id is None:
                target.suggestion_id = suggestion.id


async def confirm_in_bulk(session: AsyncSession, bundle: Bundle, payload: BulkMatchIn, actor: str) -> GroupOut:
    """같은 글자 1:1 짝(그대로)과 출처 없는 입구 2 새 문장(신규)을 한 트랜잭션으로 확정한다. 커밋은 호출부가 한다.

    항목마다 서버가 다시 확인하고 하나라도 어긋나면 아무것도 쓰지 않는다. 같은 글자 짝은 미배정만 받는다. 신규는 코드가 확인할 수 있어
    살아 있는 신규 제안이 덮는 새 문장이면 그 제안을 그대로 받은 것으로 남긴다 — AI 제안 일괄 수락(accept_suggestions)의 신규도 이 길이다.
    """
    await lock_bundle(session, bundle)
    ensure_editable(bundle)
    unit_ids = [item.unit_id for item in payload.identical]
    target_ids = [item.target_id for item in payload.identical] + [item.target_id for item in payload.new]
    # 한 단위·새 문장은 요청에 한 번만 — 겹치면 1:1 짝이 아니다
    repeated_units, repeated_targets = _find_duplicates(unit_ids), _find_duplicates(target_ids)
    if repeated_units or repeated_targets:
        raise_rule(422, "duplicate_items", unit_ids=repeated_units, target_ids=repeated_targets)
    state = await _load_bulk_state(session, bundle.id, payload, unit_ids, target_ids)
    _check_bulk_revisions(payload, state)
    _check_bulk_items(payload, state)
    await _write_bulk(session, bundle.id, payload, state, actor)
    await close_unused_suggestions(session, bundle.id, unit_ids=unit_ids, target_ids=target_ids)
    await settle_pairs(session, bundle.id, unit_ids, actor)
    record_event(
        session, bundle_id=bundle.id, actor=actor, action="match.bulk_confirm", target_type="target",
        target_ids=target_ids,
    )
    await session.flush()
    return await build_group_out(session, unit_ids=unit_ids, target_ids=target_ids)
