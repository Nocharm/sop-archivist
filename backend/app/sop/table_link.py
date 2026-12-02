"""표째 잇기 판정(F4) — Old 표와 New 표의 격자 · 칸 글을 견줘 칸 ↔ 칸 이음, 변경 종류(그대로 · 고침), 바뀐 칸, 격자 차이를 정한다.

AI 짝 계획(ai.match_jobs._plan_table)과 사람의 저장(decisions._settle_table_types)이 이 판정을 함께 쓴다(backend 12.1 사본 규칙).
화면 사본은 frontend lib/table-link-model.ts planTableLink(사례 rule-cases.json table_link) — 규칙을 바꾸면 scripts.dump_rule_cases로 다시 뽑는다.
칸 글 비교는 같은 글 정규화(identity_text.normalize_identity) 하나다 — 번호 · 글머리 · 공백 · 따옴표와 대시 모양 · 끝 마침표만 다른 칸은 같은 칸이다.
번호 칸으로 간 번호("가." · "A." · "i."처럼 꼴로는 떼지 않는 자동 번호)는 양쪽 모두 그 글의 내용 시작 자리(content_start)로 뗀 글과도 견준다
(numbering.is_source_text가 원문 전체 글과 번호 뗀 글 둘 다와 견주는 것과 같은 뜻).
"""

from collections import Counter, defaultdict
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.groups import select_in_chunks
from app.sop.identity_text import normalize_identity
from app.sop.models import TargetSentence, Unit
from app.sop.numbering import get_content_start, get_hidden_len

CellKey = tuple[int, int, str, int]  # (행, 열, 언어, 그 칸의 같은 언어 문장 가운데 차례)


@dataclass(frozen=True)
class TableCell:
    """칸 문장 하나 — id는 Old면 칸 단위, New면 칸 새 문장. content_start는 번호 칸으로 간 번호 뒤 내용이 시작하는 자리(모르면 0)."""

    id: int
    row: int
    col: int
    lang: str
    text: str
    content_start: int = 0


@dataclass(frozen=True)
class TableSide:
    """표 하나의 격자와 칸 문장(캡션 제외) — 한 칸의 같은 언어 문장은 넘긴 순서(문서 순서)대로 차례를 받는다."""

    rows: int
    cols: int
    cells: Sequence[TableCell]


@dataclass(frozen=True)
class TableLinkPlan:
    """표째 잇기의 답.

    cell_links — (New 칸 id, Old 칸 id), 격자가 같을 때만 같은 (행, 열, 언어, 차례)끼리. changed_cells — 이은 칸 가운데 글이 다른 New 칸 id.
    grid_change — 격자가 다르면 ((Old 행, 열), (New 행, 열)), 같으면 None(화면에만 "격자가 다름(3x2 → 4x2)").
    change_type — 격자가 같고, Old 칸마다 New 칸이 있고, 이은 칸의 글이 모두 같으면 그대로, 아니면 고침. New에만 있는 칸 문장은 보지 않는다
    (저장 decisions._keeps_table_shape가 옛 칸마다 칸 새 문장을 요구할 뿐 새 칸 문장은 막지 않는 것과 같다 — 그 칸은 신규다).
    """

    change_type: Literal["as_is", "rewritten"]
    cell_links: tuple[tuple[int, int], ...]
    changed_cells: tuple[int, ...]
    grid_change: tuple[tuple[int, int], tuple[int, int]] | None


def number_cells(cells: Iterable[TableCell]) -> dict[CellKey, TableCell]:
    """칸 문장 → {칸 열쇠: 칸} — 한 칸의 같은 언어 문장은 넘긴 순서대로 차례를 받는다."""
    seen: Counter[tuple[int, int, str]] = Counter()
    numbered: dict[CellKey, TableCell] = {}
    for cell in cells:
        place = (cell.row, cell.col, cell.lang)
        numbered[(*place, seen[place])] = cell
        seen[place] += 1
    return numbered


def _read_variants(text: str, content_start: int) -> set[str]:
    """견줄 글 — 전체 글과 번호 칸 번호를 뗀 내용, 둘 다 같은 글 정규화를 거친다."""
    return {normalize_identity(text), normalize_identity(text[content_start:])}


def is_cell_text_same(old_text: str, new_text: str, old_start: int = 0, new_start: int = 0) -> bool:
    """두 칸 글이 같은 글인가 — 같은 글 정규화(C2) 뒤에 견주되 번호 칸 번호를 뗀 내용끼리 · 전체 글끼리 어느 쪽이든 같으면 같다.

    start는 그 글의 내용 시작 자리(번호 칸이 없으면 0) — 양쪽에 같은 자동 번호("가.")가 붙은 칸도, 번호만 다른 칸도 같은 글이다.
    """
    return not _read_variants(old_text, old_start).isdisjoint(_read_variants(new_text, new_start))


def read_unit_content_start(unit: Unit) -> int:
    """단위 글의 내용 시작 자리 — 번호 칸으로 간 번호 뒤(numbering.strip_number와 같은 자리)."""
    return get_content_start(unit.text, get_hidden_len(unit))


async def load_new_cell_starts(session: AsyncSession, targets: Collection[TargetSentence]) -> dict[int, int]:
    """이미 쓴 New 문서의 칸 새 문장 → 그 글의 내용 시작 자리 — 제 New 단위의 번호 열로 읽는다(match.list_identical_candidates와 같다).

    글이 New 단위 글과 다르면(옛 자료) 번호 열을 믿지 않고 0이다. 원문 조각이 없는 칸(칸 번역)도 0.
    """
    wanted: dict[int, list[TargetSentence]] = defaultdict(list)
    for target in targets:
        if target.new_unit_id is not None:
            wanted[target.new_unit_id].append(target)
    if not wanted:
        return {}
    units = await select_in_chunks(session, lambda chunk: select(Unit).where(Unit.id.in_(chunk)), sorted(wanted))
    return {
        target.id: read_unit_content_start(unit)
        for (unit,) in units
        for target in wanted[unit.id]
        if unit.text == target.confirmed_text
    }


def plan_table_link(old_table: TableSide, new_table: TableSide) -> TableLinkPlan:
    """Old 표를 New 표에 통째로 이을 때의 칸 이음과 변경 종류 — 격자가 다르면 표끼리만 잇고 고침이다."""
    old_grid, new_grid = (old_table.rows, old_table.cols), (new_table.rows, new_table.cols)
    if old_grid != new_grid:
        return TableLinkPlan("rewritten", (), (), (old_grid, new_grid))
    olds = number_cells(old_table.cells)
    news = number_cells(new_table.cells)
    shared = sorted(olds.keys() & news.keys())
    changed = tuple(
        news[key].id for key in shared
        if not is_cell_text_same(olds[key].text, news[key].text, olds[key].content_start, news[key].content_start)
    )
    is_as_is = olds.keys() <= news.keys() and not changed
    return TableLinkPlan(
        "as_is" if is_as_is else "rewritten", tuple((news[key].id, olds[key].id) for key in shared), changed, None
    )
