"""To-be 문단에 건 표시 — 새로 더함(added, 결과 Excel의 "-" 행)과 뺌(no_row, 행이 필요 없음). 매핑 표에 As-is 종류 둘로 산다(새로 더함 설계
§4 — 저장 · 되돌리기 · 두 칸의 길을 그대로 쓴다). 매핑을 읽는 곳은 is_asis_row()로 걸러 표시를 As-is 행으로 세지 않고, 표시가 필요한 곳만
load_marks로 읽는다.

남의 저장 뒤의 되돌리기나 문단 붙이기로 한 문단에 어긋난 표시가 함께 남을 수 있다(받은 문단의 문단째 표시, 문단째 둘). 쓰는 길마다 막지 않고 읽을 때
load_live_marks가 하나로 가른다 — 화면 · Excel · 남은 것은 모두 이것을 읽고, 힘없는 행은 다음에 그 문단을 정할 때 지워진다.

표시 행의 source_id는 표시할 때의 To-be 문단 id로 되돌리기의 열쇠일 뿐이다 — 줄 표시는 줄을 따라 다른 문단으로 갈 수 있어, 문단으로 묶을 때는
늘 지금 대상의 문단을 본다.
"""

from collections.abc import Collection, Iterable, Mapping as MappingOf, Sequence

from sqlalchemy import ColumnElement, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.change_summary import build_added_segments
from app.sop.constants import ASIS_SOURCE_KINDS, MARK_ADDED, MARK_KINDS, SUMMARY_COMPARE, TARGET_LINE, TARGET_PARAGRAPH
from app.sop.models import Bundle, Mapping
from app.sop.paragraph_store import LinePlace, load_line_paragraphs, load_line_places
from app.sop.row_cards import CardContext
from app.sop.row_groups import RowCard, RowTarget
from app.sop.sheet_model import ChangeSegment
from app.sop.unchanged import CompareInputs, UnchangedState, load_compare_inputs
from app.sop.unchanged_rules import STATE_CHANGED, judge_unchanged


def is_asis_row() -> ColumnElement[bool]:
    """As-is 대상의 행인가(표시가 아닌가) — mappings를 읽는 질의의 조건."""
    return Mapping.source_kind.in_(ASIS_SOURCE_KINDS)


async def load_marks(session: AsyncSession, bundle_id: int) -> list[Mapping]:
    """묶음의 표시 행(id 차례)."""
    return list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.source_kind.in_(MARK_KINDS)).order_by(Mapping.id)
        .execution_options(populate_existing=True)
    ))


def find_received(rows: Iterable[Mapping], line_paragraph: MappingOf[int, int]) -> set[int]:
    """As-is를 받은 To-be 문단 — 문단으로 왔거나 그 문단의 줄로 왔다."""
    received: set[int] = set()
    for row in rows:
        if row.target_kind == TARGET_PARAGRAPH and row.target_paragraph_id is not None:
            received.add(row.target_paragraph_id)
        elif row.target_line_id is not None and row.target_line_id in line_paragraph:
            received.add(line_paragraph[row.target_line_id])
    return received


def find_mark_paragraph(mark: Mapping, line_paragraph: MappingOf[int, int]) -> int | None:
    """표시가 지금 걸린 문단 — 줄 표시는 줄을 따라간다(source_id를 보지 않는다)."""
    if mark.target_line_id is not None:
        return line_paragraph.get(mark.target_line_id)
    return mark.target_paragraph_id


def pick_live_marks(marks: Iterable[Mapping], line_paragraph: MappingOf[int, int], received: Collection[int]) -> list[Mapping]:
    """문단마다 힘 있는 표시만(id 차례) — 받은 문단은 줄 표시만, 받지 않은 문단은 문단째가 있으면 나중에 건 문단째 하나, 없으면 줄 표시."""
    marks_of: dict[int, list[Mapping]] = {}
    for mark in marks:
        paragraph_id = find_mark_paragraph(mark, line_paragraph)
        if paragraph_id is not None:
            marks_of.setdefault(paragraph_id, []).append(mark)
    live: list[Mapping] = []
    for paragraph_id, found in marks_of.items():
        whole = [mark for mark in found if mark.target_paragraph_id is not None]
        if whole and paragraph_id not in received:
            live.append(max(whole, key=lambda mark: mark.id))
        else:
            live.extend(mark for mark in found if mark.target_paragraph_id is None)
    return sorted(live, key=lambda mark: mark.id)


async def load_live_marks(session: AsyncSession, bundle_id: int) -> list[Mapping]:
    """묶음의 힘 있는 표시 — 받은 문단을 알려고 As-is 행의 대상만 함께 읽는다."""
    marks = await load_marks(session, bundle_id)
    if not marks:
        return []
    rows = list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id, is_asis_row())))
    line_paragraph = await load_line_paragraphs(session, [row.target_line_id for row in (*rows, *marks) if row.target_line_id is not None])
    return pick_live_marks(marks, line_paragraph, find_received(rows, line_paragraph))


def build_mark_cards(marks: Iterable[Mapping], places: MappingOf[int, LinePlace]) -> list[RowCard]:
    """실은 것(added)의 카드 — 지금 문단마다 하나 = Excel 한 행(문단째 표시가 있으면 문단째, 없으면 새 줄들). 뺀 것은 카드가 없다."""
    rows_of: dict[int, list[Mapping]] = {}
    for mark in marks:
        if mark.source_kind != MARK_ADDED:
            continue
        place = places.get(mark.target_line_id) if mark.target_line_id is not None else None
        paragraph_id = mark.target_paragraph_id if place is None else place.paragraph_id
        if paragraph_id is not None:
            rows_of.setdefault(paragraph_id, []).append(mark)
    cards: list[RowCard] = []
    for paragraph_id, rows in rows_of.items():
        ids = tuple(sorted(row.id for row in rows))
        is_whole = any(row.target_paragraph_id is not None for row in rows)
        line_ids = () if is_whole else tuple(sorted(
            (row.target_line_id for row in rows if row.target_line_id is not None), key=lambda line_id: places[line_id].order,
        ))
        target = RowTarget(
            kind=TARGET_PARAGRAPH if is_whole else TARGET_LINE, paragraph_id=paragraph_id, line_ids=line_ids, mapping_id=ids[0],
        )
        cards.append(RowCard(id=ids[0], mapping_ids=ids, writable_ids=ids, line_ids=(), target=target))
    return cards


async def load_mark_cards(session: AsyncSession, bundle: Bundle) -> tuple[list[RowCard], CardContext]:
    """묶음의 실은 카드와 그 재료 — 견줄 As-is가 없어 늘 바뀐 것으로 본다(사유 · Change summary를 쓸 수 있고, 비면 빈 칸으로 센다)."""
    marks = await load_live_marks(session, bundle.id)
    places = await load_line_places(session, (mark.target_line_id for mark in marks if mark.target_line_id is not None))
    inputs = await load_compare_inputs(session, bundle.id, bundle.output_lang, marks, marks)
    state = UnchangedState(judgement=judge_unchanged([], []), effective=STATE_CHANGED)
    context = CardContext(
        rows_by_id={mark.id: mark for mark in marks}, places=places, inputs=inputs, states={mark.id: state for mark in marks},
        source_kinds={mark.id: mark.source_kind for mark in marks},
    )
    return build_mark_cards(marks, places), context


def build_mark_segments(inputs: CompareInputs, card: RowCard, *, output_lang: str) -> list[ChangeSegment]:
    """실은 카드의 To-be 글(Change summary로 저절로 들어가는 조각) — 제목 줄은 빼고, 제목뿐인 문단은 제목을 쓴다."""
    lines = inputs.collect_card_lines(card)[1]
    body = [line for line in lines if not line.is_heading]
    return build_added_segments(body or lines, output_lang=output_lang)


def has_written_summary(rows: Sequence[Mapping]) -> bool:
    """사람이 쓰거나 고르거나 비운 글인가 — 저절로 넣은 글(compare) 그대로일 때만 다시 짓는다."""
    return any(row.change_summary_source != SUMMARY_COMPARE for row in rows)
