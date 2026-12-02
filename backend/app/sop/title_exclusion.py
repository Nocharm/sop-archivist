"""As-is 1수준 제목 찾기 — 제외(제목)(v1.6.50 F8-R3 · 사용자 결정 D11)의 재료. 저장하지 않고 읽을 때 계산한다(판단 행 불변).

사람이 정하지 않은 Old 문서의 1수준 제목은 제외(제목)으로 보이고 진행 수 · 검토 조건에서 빠진다(`status.is_title_excluded`). 이으면 그 결정이 이긴다.
1수준은 지금 단위 기준이다 — 사람이 제목 ↔ 문장을 바꿨으면(편집 set_heading) 바뀐 뒤의 제목만 본다. 단계는 제목 스타일의 단계(자리 블록의
`heading_level`), 벗긴 띠 표의 제목 줄은 띠 표 번호의 단계다(units · editing이 잡음 줄을 가를 때와 같은 읽기). 단계가 하나도 없는 문서는 1수준이
없어 판정하지 않는다. 2수준 이하 · 단계 없는 조항 번호 줄은 지금처럼 할 일이다. 새 묶음 · 옛 묶음, 쪼개기 규칙을 가르지 않는다(D11).

1수준 제목의 판정은 `find_top_heading_ids` 하나다 — 문서 보기 · 단위 목록 · 스냅숏(`load_top_heading_ids`)과 진행 숫자가 함께 쓴다.
블록 표를 단위마다 조인하지 않는다: 묶음 목록이 여러 묶음의 진행 숫자를 한 번에 읽으므로, 제목 단위를 먼저 고르고 그 추출의 1수준 블록만 따로 읽는다.
"""

from collections.abc import Collection, Sequence
from typing import Any

from sqlalchemy import ColumnElement, Row, case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import TRAILING_PARTS
from app.sop.groups import select_in_chunks
from app.sop.models import SourceBlock, SourceTable, Unit
from app.sop.segment import read_band_level
from app.sop.status import EXCLUDED_STATUS
from app.sop.units import UNIT_ACTIVE

HEADING_KIND = "heading"
TOP_LEVEL = 1
# 판정에 쓰는 제목 단위의 칸 — find_top_heading_ids에 넘기는 줄의 모양(다른 칸이 더 있어도 된다)
TITLE_COLUMNS = (Unit.id, Unit.extraction_id, Unit.pos_seq, Unit.table_id)
# 1수준 제목이 될 수 있는 단위 — 활성 · 묶이지 않은 제목. 저절로 삭제된 줄(잡음 표시)은 판단 줄이 아니라 들지 않는다
TITLE_CONDITIONS: tuple[ColumnElement[bool], ...] = (
    Unit.kind == HEADING_KIND, Unit.status == UNIT_ACTIVE, Unit.group_unit_id.is_(None), Unit.noise_kind.is_(None),
)


def is_top_level(level: int | None, part: str) -> bool:
    """본문 흐름(머리말 · 꼬리말 · 각주 밖)의 1수준인가."""
    return level == TOP_LEVEL and part not in TRAILING_PARTS


async def find_top_heading_ids(
    session: AsyncSession, rows: Sequence[Row[Any]], extraction_ids: Collection[int] | None = None
) -> frozenset[int]:
    """제목 단위 줄(TITLE_COLUMNS) 가운데 1수준 제목의 id — 질의는 많아야 둘(제목 스타일 블록 · 띠 표), 줄이 없으면 없다.

    제목 스타일 줄은 자리 블록(`pos_seq`)의 단계, 벗긴 띠 표의 제목 줄(표를 가리키는 제목 단위)은 그 표 신호의 단계다. 추출마다 1수준 블록만
    읽으므로 제목 단위 수 × 블록 수로 커지지 않는다.
    extraction_ids를 주면 제목 줄이 있든 없든 그 추출들의 1수준 블록을 읽는다 — 문서 보기의 질의 수가 문서 내용(제목이 있나)에 따라
    달라지지 않게(`load_top_heading_ids`). 띠 표 질의는 벗긴 띠 표 제목이 있을 때만 하나 는다.
    """
    styled = [row for row in rows if row.table_id is None]
    band = [row for row in rows if row.table_id is not None]
    top_blocks = {
        (extraction_id, seq)
        for extraction_id, seq, part in await select_in_chunks(
            session,
            lambda chunk: select(SourceBlock.extraction_id, SourceBlock.seq, SourceBlock.part).where(
                SourceBlock.extraction_id.in_(chunk), SourceBlock.heading_level == TOP_LEVEL
            ),
            {row.extraction_id for row in styled} if extraction_ids is None else extraction_ids,
        )
        if is_top_level(TOP_LEVEL, part)
    }
    top_tables = {
        table_id
        for table_id, signals, part in await select_in_chunks(
            session,
            lambda chunk: select(SourceTable.id, SourceTable.signals, SourceTable.part).where(SourceTable.id.in_(chunk)),
            {row.table_id for row in band},
        )
        if is_top_level(read_band_level(signals), part)
    }
    return frozenset(
        row.id for row in rows
        if (row.table_id in top_tables if row.table_id is not None else (row.extraction_id, row.pos_seq) in top_blocks)
    )


async def load_top_heading_ids(session: AsyncSession, extraction_ids: Collection[int]) -> frozenset[int]:
    """그 추출들의 활성 1수준 제목 단위 id — Old 문서의 최신 추출을 넘긴다(New 문서에는 판단이 없어 읽는 쪽이 쓰지 않는다)."""
    rows = await select_in_chunks(
        session,
        lambda chunk: select(*TITLE_COLUMNS).where(Unit.extraction_id.in_(chunk), *TITLE_CONDITIONS),
        extraction_ids,
    )
    return await find_top_heading_ids(session, rows, extraction_ids)


def exclude_status(
    status: ColumnElement[str], unit_id: ColumnElement[int], excluded: Collection[int]
) -> ColumnElement[str]:
    """줄 상태 SQL에 제외(제목)을 얹는다 — `status.get_cover_status`의 SQL 사본(`hidden_sections.reopen_status`와 같은 꼴). 없으면 그대로.

    excluded는 사람이 정하지 않은(저장 상태 미배정) 1수준 제목 단위다 — 다시 할 일이 된 줄은 저장 상태가 확정이라 들지 않는다.
    """
    if not excluded:
        return status
    return case((unit_id.in_(sorted(excluded)), EXCLUDED_STATUS), else_=status)
