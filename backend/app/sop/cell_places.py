"""New 표 칸 새 문장의 자리 이름 재료(F5-R2) — 추천 후보(동일 · 비슷)가 칸을 가리킬 때 "Table 2 · C-3"을 짓게 싣는다.

이름은 표 이름(table_labels.build_table_labels, 문서 보기 ViewTable.label과 같은 셈) · 그 행 첫 칸의 글(table_labels.read_row_head) ·
행 차례다. 글로 굳히지 않고 재료로 싣는 까닭: 번호 없는 표 이름과 "행 n"은 앱 라벨이라 화면이 제 언어(i18n)로 짓는다 — 결과물은
같은 재료를 table_labels.format_cell_place(결과물 언어)로 짓는다. 질의는 칸 · 표 단위 · 원문 표 · 이름 재료 단위 · 짝 표 · 칸 블록, 여섯 번이다.
"""

from collections import defaultdict
from collections.abc import Collection
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.captions import CAPTION_KIND
from app.sop.groups import TABLE_UNIT_KINDS, select_in_chunks
from app.sop.models import SourceBlock, SourceTable, TableCounterpart, TargetSentence, Unit
from app.sop.table_labels import TableLabel, build_table_labels, collect_table_infos, read_row_head
from app.sop.units import UNIT_ACTIVE

_CELL_BLOCK = "table_cell"


class TableLabelOut(BaseModel):
    """표 이름(table_labels.TableLabel) — 화면은 unwrap-model.formatLabelName으로 문서 보기의 표 이름과 같게 쓴다."""

    kind: Literal["table", "figure"]
    number: str | None
    text: str
    duplicate_index: int
    unnumbered_index: int | None


class CellPlaceOut(BaseModel):
    """칸 자리 이름 재료 — 화면이 "{표 이름} · {row_head}", row_head가 비면 "{표 이름} · Row {row + 1}"로 짓는다."""

    label: TableLabelOut
    row_head: str  # 그 행 첫 칸의 글(앞뒤 빈 글자를 뺀 것), 비었으면 ""
    row: int  # 칸의 행(0부터, 칸 새 문장의 cell_row)


def _to_out(label: TableLabel) -> TableLabelOut:
    return TableLabelOut(
        kind=label.kind, number=label.number, text=label.text, duplicate_index=label.duplicate_index,
        unnumbered_index=label.unnumbered_index,
    )


def _pick_row_heads(blocks: Collection[tuple[int, int, int, int, str]]) -> dict[tuple[int, int], str]:
    """(표, 행) → 그 행 첫 칸의 글 — 행을 덮는 칸(세로 병합은 위 행의 칸이 덮는다) 가운데 가장 왼쪽 칸이다."""
    first: dict[tuple[int, int], tuple[int, str]] = {}
    for table_id, row_index, col_index, row_span, text in blocks:
        for row in range(row_index, row_index + max(row_span, 1)):
            known = first.get((table_id, row))
            if known is None or col_index < known[0]:
                first[(table_id, row)] = (col_index, text)
    return {key: read_row_head(text) for key, (_, text) in first.items()}


async def load_cell_places(session: AsyncSession, target_ids: Collection[int]) -> dict[int, CellPlaceOut]:
    """새 문장 id → 칸 자리 재료. 칸 새 문장(부모 표가 있고 칸 좌표가 있는 것)만 — 문장 · 캡션 · 원문 단위 없는 표의 칸은 빠진다."""
    cells = [
        row for row in await select_in_chunks(
            session,
            lambda chunk: select(TargetSentence.id, TargetSentence.parent_target_id, TargetSentence.cell_row).where(
                TargetSentence.id.in_(chunk), TargetSentence.parent_target_id.is_not(None), TargetSentence.cell_row.is_not(None)
            ),
            target_ids,
        )
    ]
    if not cells:
        return {}
    tables = {
        target_id: (table_id, extraction_id)
        for target_id, table_id, extraction_id in await select_in_chunks(
            session,
            lambda chunk: select(TargetSentence.id, Unit.table_id, Unit.extraction_id)
            .join(Unit, Unit.id == TargetSentence.new_unit_id)
            .where(TargetSentence.id.in_(chunk), Unit.table_id.is_not(None)),
            {row.parent_target_id for row in cells},
        )
    }
    extraction_ids = {extraction_id for _, extraction_id in tables.values()}
    table_order: dict[int, list[int]] = defaultdict(list)  # 추출 → 원문 표 id(표 순번 차례)
    for table_id, extraction_id in await select_in_chunks(
        session,
        lambda chunk: select(SourceTable.id, SourceTable.extraction_id)
        .where(SourceTable.extraction_id.in_(chunk))
        .order_by(SourceTable.extraction_id, SourceTable.table_index),
        extraction_ids,
    ):
        table_order[extraction_id].append(table_id)
    # 이름 재료는 표 단위와 캡션 단위뿐이다(collect_table_infos) — 문서 보기와 같은 원문 차례로 읽는다
    units: dict[int, list[Unit]] = defaultdict(list)
    for (unit,) in await select_in_chunks(
        session,
        lambda chunk: select(Unit)
        .where(
            Unit.extraction_id.in_(chunk), Unit.status == UNIT_ACTIVE,
            or_(Unit.kind.in_(TABLE_UNIT_KINDS), Unit.kind == CAPTION_KIND),
        )
        .order_by(Unit.pos_seq, Unit.pos_start, Unit.id),
        extraction_ids,
    ):
        units[unit.extraction_id].append(unit)
    counterparts = dict(
        (table_id, source_id)
        for table_id, source_id in await select_in_chunks(
            session,
            lambda chunk: select(TableCounterpart.table_id, TableCounterpart.source_table_id).where(
                TableCounterpart.extraction_id.in_(chunk), TableCounterpart.source_table_id.is_not(None)
            ),
            extraction_ids,
        )
    )
    labels: dict[int, TableLabel] = {}
    for extraction_id, table_ids in table_order.items():
        labels.update(build_table_labels(collect_table_infos(table_ids, units[extraction_id]), counterparts))
    blocks = await select_in_chunks(
        session,
        lambda chunk: select(
            SourceBlock.table_id, SourceBlock.row_index, SourceBlock.col_index, SourceBlock.row_span, SourceBlock.text
        ).where(SourceBlock.table_id.in_(chunk), SourceBlock.kind == _CELL_BLOCK),
        {table_id for table_id, _ in tables.values()},
    )
    heads = _pick_row_heads([tuple(row) for row in blocks if row.row_index is not None and row.col_index is not None])
    places: dict[int, CellPlaceOut] = {}
    for row in cells:
        table = tables.get(row.parent_target_id)
        if table is None or table[0] not in labels:
            continue
        places[row.id] = CellPlaceOut(
            label=_to_out(labels[table[0]]), row_head=heads.get((table[0], row.cell_row), ""), row=row.cell_row,
        )
    return places
