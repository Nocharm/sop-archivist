"""To-be에서 아직 정하지 않은 것 — 어느 문단을 세는지, As-is를 받았는지, 받은 문단에 새로 생긴 줄이 있는지(새로 더함 설계 §5). 이 판정은 이
모듈 하나다(G15) — 배정 화면의 "받음 m / n" · New 탭의 남은 것 · 싣기(mark op) · Export의 남은 일이 함께 쓴다. 저장하지 않고 읽을 때 계산한다.

받음은 문단마다 따로다 — 윗문단이 받아도 아래 문단은 받은 것이 아니다. 새 줄은 그 문단으로 온 카드를 모두 합쳐서 본다: 온 As-is 가운데 하나와라도
맺은 줄은 새것이 아니다(사용자 결정 2026-12-11).
"""

from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from functools import cached_property
from itertools import groupby
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.change_summary import MIN_CONTENT_RATIO
from app.sop.constants import MARK_ADDED, MARK_NO_ROW, TARGET_LINE, TARGET_PARAGRAPH, TOBE_SIDE
from app.sop.models import Bundle, DocLine, DocParagraph, Document
from app.sop.models import Mapping as MappingModel
from app.sop.paragraph_store import load_line_paragraphs, read_row_title
from app.sop.paragraphs import KIND_TITLE, is_content_line, is_object_kind, is_title_head, pick_row_head_line
from app.sop.row_groups import RowCard
from app.sop.tobe_marks import load_marks
from app.sop.unchanged import CompareInputs
from app.sop.unchanged_rules import TobeIndex, align_with_judgement, judge_unchanged

READY_STATUS = "ready"
# 저절로 빼는 WI 앞부분(사용자 결정 2026-12-09) — 문서마다 새로 쓰는 표 · 그림이라 As-is에서 온 곳을 묻지 않는다
_SKIPPED_TITLES = ("Document Information", "Process Flow")
_SKIPPED_TABLE_HEAD = "governing sop"  # Document Information 표의 줄에서 따로 연 문단


@dataclass(frozen=True)
class TobeLine:
    """보이는 줄 하나 — 판정에 드는 칸만."""

    id: int
    kind: str
    text: str
    number_hidden_len: int
    hidden: bool = False


@dataclass(frozen=True)
class TobeParagraph:
    """보이는 줄이 있는 To-be 문단 하나(보이는 줄만 든다)."""

    id: int
    document_id: int
    order: int
    level: int
    label: str
    label_kind: str
    name: str
    lines: tuple[TobeLine, ...]

    @cached_property
    def head(self) -> TobeLine | None:
        """제목 줄(문단 행에 그리는 줄)."""
        return pick_row_head_line(self.label_kind, self.lines)

    @cached_property
    def title(self) -> str:
        """화면 문단 행과 같은 제목."""
        return read_row_title(self.label, self.label_kind, self.name, self.head)

    @cached_property
    def line_ids(self) -> tuple[int, ...]:
        """내용 줄(문서 차례, 제목 줄도)."""
        is_object = is_object_kind(self.label_kind)
        return tuple(line.id for line in self.lines if is_content_line(line, object_paragraph=is_object))

    @property
    def lines_below_head(self) -> tuple[TobeLine, ...]:
        """제목 아래의 내용 줄 — 화면이 제목을 따로 그리니 그 줄은 다시 보이지 않는다."""
        wanted = set(self.line_ids)
        head_id = self.head.id if self.head is not None else None
        return tuple(line for line in self.lines if line.id in wanted and line.id != head_id)

    @property
    def body_line_ids(self) -> tuple[int, ...]:
        """제목을 뺀 내용 줄 — 번호 문장이나 글자 단계처럼 대표 줄이 제목이 아니면 그 줄도 본문이다. 제목뿐이면 빈 목록."""
        head = self.head
        if head is None or not is_title_head(head, self.label, self.label_kind):
            return self.line_ids
        return tuple(line_id for line_id in self.line_ids if line_id != head.id)


@dataclass(frozen=True)
class ParagraphCoverage:
    """세는 문단 하나의 지금 — 남은 것 목록과 싣기 · 빼기(mark op)가 같은 값을 본다."""

    paragraph: TobeParagraph
    is_received: bool
    new_lines: tuple[int, ...]  # 받은 문단의 새 줄 가운데 표시하지 않은 것(문서 차례)
    marks: tuple[MappingModel, ...]  # 지금 이 문단에 걸린 표시(문단째 · 줄, id 차례)

    @property
    def is_marked_whole(self) -> bool:
        return any(mark.target_paragraph_id is not None for mark in self.marks)


@dataclass(frozen=True)
class RemainingItem:
    """남은 것 하나 — paragraph는 받지 않은 문단(line_ids는 내용 줄 전부), lines는 받은 문단의 표시하지 않은 새 줄."""

    paragraph: TobeParagraph
    kind: Literal["paragraph", "lines"]
    line_ids: tuple[int, ...]


class CoverageDocumentOut(BaseModel):
    document_id: int
    received: int
    total: int


class CoverageMarkOut(BaseModel):
    paragraph_id: int
    mark: Literal["added", "no_row"]  # 줄 표시가 섞인 문단은 added


class CoverageOut(BaseModel):
    """배정 화면의 To-be 쪽 — 문서 머리 "받음 m / n"과 문단 꼬리표. 새 줄은 세지 않는다(묶음 전체를 맺어야 해 훑을 때만 본다)."""

    documents: list[CoverageDocumentOut]
    marks: list[CoverageMarkOut]


def _is_skipped(paragraph: TobeParagraph) -> bool:
    if paragraph.label_kind == KIND_TITLE and paragraph.label in _SKIPPED_TITLES:
        return True
    return paragraph.head is not None and paragraph.head.text.lstrip().casefold().startswith(_SKIPPED_TABLE_HEAD)


def list_counted(shown: Sequence[TobeParagraph]) -> list[TobeParagraph]:
    """보이는 문단(문서 · 문단 차례)에서 세는 문단 — 내용 줄이 없는 문단, WI 앞부분, 제목만 있고 아래 문단이 있는 문단을 뺀다."""
    counted: list[TobeParagraph] = []
    for at, paragraph in enumerate(shown):
        if not paragraph.line_ids or _is_skipped(paragraph):
            continue
        below = shown[at + 1] if at + 1 < len(shown) else None
        has_below = below is not None and below.document_id == paragraph.document_id and below.level > paragraph.level
        if has_below and len(paragraph.line_ids) == 1 and not paragraph.body_line_ids:
            continue
        counted.append(paragraph)
    return counted


async def load_shown_paragraphs(session: AsyncSession, bundle_id: int) -> list[TobeParagraph]:
    """읽은 To-be 문서의 보이는 줄을 문단으로 묶은 것(문서 · 문단 차례) — 저장마다 도는 길이라 화면 읽기(load_side)를 쓰지 않고 판정에 드는 칸만
    읽는다(최악 묶음 0.56초 → 0.1초 아래, test_tobe_coverage_scale). 문단과 줄을 한 질의로 읽어 둘이 어긋나지 않는다."""
    shown: list[TobeParagraph] = []
    rows = await session.execute(
        select(
            DocParagraph.id, DocParagraph.document_id, DocParagraph.order_index, DocParagraph.level, DocParagraph.label,
            DocParagraph.label_kind, DocParagraph.name, DocLine.id, DocLine.kind, DocLine.text, DocLine.number_hidden_len,
        )
        .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
        .join(Document, Document.id == DocLine.document_id)
        .where(
            Document.bundle_id == bundle_id, Document.side == TOBE_SIDE, Document.status == READY_STATUS, DocLine.hidden.is_(False),
        )
        .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    )
    for head, members in groupby(rows.tuples(), key=lambda row: row[:7]):
        shown.append(TobeParagraph(*head, lines=tuple(TobeLine(*row[7:]) for row in members)))
    return shown


def find_received(rows: Iterable[MappingModel], line_paragraph: Mapping[int, int]) -> set[int]:
    """As-is를 받은 To-be 문단 — 문단으로 왔거나 그 문단의 줄로 왔다."""
    received: set[int] = set()
    for row in rows:
        if row.target_kind == TARGET_PARAGRAPH and row.target_paragraph_id is not None:
            received.add(row.target_paragraph_id)
        elif row.target_line_id is not None and row.target_line_id in line_paragraph:
            received.add(line_paragraph[row.target_line_id])
    return received


def find_new_lines(
    inputs: CompareInputs, cards: Iterable[RowCard], *, head_lines: Mapping[int, int], output_lang: str
) -> dict[int, tuple[int, ...]]:
    """받은 문단마다 어느 카드와도 맺지 않은 줄(문서 차례) — 새 줄이 없는 문단은 싣지 않는다. head_lines는 문단의 제목 줄(세지 않는다).

    Compare의 "더함"과 다르다 — 그쪽은 카드 하나가 맺은 줄들 사이에 낀 것만이고, 여기는 온 카드를 모두 합친 나머지라 끝에 붙은 줄도 든다.
    """
    indexes: dict[int, TobeIndex] = {}
    covered: dict[int, set[int]] = {}
    for card in cards:
        paragraph_id = card.target.paragraph_id
        if paragraph_id is None:
            continue
        index = indexes.get(paragraph_id)
        if index is None:
            index = indexes[paragraph_id] = TobeIndex(inputs.list_target_lines(paragraph_id))
        found = covered.setdefault(paragraph_id, set())
        if card.target.kind == TARGET_LINE:
            found.update(card.target.line_ids)  # 사람이 그 줄로 바로 보냈다
            continue
        asis, _ = inputs.collect_card_lines(card)
        judgement = judge_unchanged(asis, index)
        pairs = align_with_judgement(asis, index.lines, judgement, fallback_lang=output_lang, min_ratio=MIN_CONTENT_RATIO)
        met = {pair.tobe_index for pair in pairs if pair.asis_index is not None and pair.tobe_index is not None}
        met.update(at for covers in judgement.covers for at in covers)
        found.update(line_id for at in met if (line_id := index.lines[at].id) is not None)
    new_lines = {
        paragraph_id: tuple(
            line.id for line in index.lines
            if line.id is not None and line.id not in covered[paragraph_id] and line.id != head_lines.get(paragraph_id)
        )
        for paragraph_id, index in indexes.items()
    }
    return {paragraph_id: lines for paragraph_id, lines in new_lines.items() if lines}


def find_mark_paragraph(mark: MappingModel, line_paragraph: Mapping[int, int]) -> int | None:
    """표시가 지금 걸린 문단 — 줄 표시는 줄을 따라간다(source_id를 보지 않는다)."""
    if mark.target_line_id is not None:
        return line_paragraph.get(mark.target_line_id)
    return mark.target_paragraph_id


async def _load_line_paragraphs(session: AsyncSession, rows: Iterable[MappingModel]) -> dict[int, int]:
    return await load_line_paragraphs(session, [row.target_line_id for row in rows if row.target_line_id is not None])


async def load_coverage(session: AsyncSession, bundle_id: int, rows: Sequence[MappingModel]) -> CoverageOut:
    """매핑 읽기 · 쓰기마다 싣는 To-be 쪽 — rows는 묶음의 As-is 매핑 행. 줄을 맺지 않는다."""
    marks = await load_marks(session, bundle_id)
    line_paragraph = await _load_line_paragraphs(session, [*rows, *marks])
    received = find_received(rows, line_paragraph)
    documents: dict[int, CoverageDocumentOut] = {}
    for paragraph in list_counted(await load_shown_paragraphs(session, bundle_id)):
        document = documents.setdefault(
            paragraph.document_id, CoverageDocumentOut(document_id=paragraph.document_id, received=0, total=0)
        )
        document.total += 1
        document.received += paragraph.id in received
    kinds: dict[int, str] = {}
    for mark in marks:
        paragraph_id = find_mark_paragraph(mark, line_paragraph)
        if paragraph_id is not None and kinds.get(paragraph_id) != MARK_ADDED:
            kinds[paragraph_id] = mark.source_kind
    return CoverageOut(
        documents=list(documents.values()),
        marks=[CoverageMarkOut(paragraph_id=paragraph_id, mark=MARK_ADDED if kind == MARK_ADDED else MARK_NO_ROW) for paragraph_id, kind in sorted(kinds.items())],
    )


async def list_paragraph_coverage(
    session: AsyncSession, bundle: Bundle, paragraph_ids: Collection[int] | None = None, *, shown: Sequence[TobeParagraph] | None = None,
) -> list[ParagraphCoverage]:
    """세는 문단마다 받음 · 새 줄 · 표시(To-be 차례) — paragraph_ids를 주면 그 문단만 본다(맺기도 그 문단의 카드만). shown은 이미 읽은 문단."""
    from app.sop.mappings import load_row_cards  # noqa: PLC0415 -- mappings가 load_coverage를 들여와 위에 두면 고리

    counted = [
        paragraph for paragraph in list_counted(shown if shown is not None else await load_shown_paragraphs(session, bundle.id))
        if paragraph_ids is None or paragraph.id in paragraph_ids
    ]
    if not counted:
        return []
    rows, cards, inputs = await load_row_cards(session, bundle)
    marks = await load_marks(session, bundle.id)
    line_paragraph = await _load_line_paragraphs(session, [*rows, *marks])
    received = find_received(rows, line_paragraph)
    wanted = {paragraph.id for paragraph in counted}
    new_lines = find_new_lines(
        inputs, [card for card in cards if card.target.paragraph_id in wanted],
        head_lines={paragraph.id: paragraph.head.id for paragraph in counted if paragraph.head is not None}, output_lang=bundle.output_lang,
    )
    marks_of: dict[int, list[MappingModel]] = {}
    for mark in marks:
        paragraph_id = find_mark_paragraph(mark, line_paragraph)
        if paragraph_id is not None:
            marks_of.setdefault(paragraph_id, []).append(mark)
    marked_lines = {mark.target_line_id for mark in marks if mark.target_line_id is not None}
    return [
        ParagraphCoverage(
            paragraph=paragraph, is_received=paragraph.id in received, marks=tuple(marks_of.get(paragraph.id, ())),
            new_lines=tuple(line_id for line_id in new_lines.get(paragraph.id, ()) if line_id not in marked_lines),
        )
        for paragraph in counted
    ]


def pick_remaining(found: Iterable[ParagraphCoverage]) -> list[RemainingItem]:
    """남은 것 — 문단째 표시가 있으면 정한 것이다. 받지 않은 문단에 줄 표시만 있으면 남은 것이다(받았던 As-is를 그 뒤에 뺐다 — 실으면 문단째로
    바뀐다)."""
    remaining: list[RemainingItem] = []
    for item in found:
        if item.is_marked_whole:
            continue
        if not item.is_received:
            remaining.append(RemainingItem(paragraph=item.paragraph, kind="paragraph", line_ids=item.paragraph.line_ids))
        elif item.new_lines:
            remaining.append(RemainingItem(paragraph=item.paragraph, kind="lines", line_ids=item.new_lines))
    return remaining


async def list_remaining(session: AsyncSession, bundle: Bundle) -> list[RemainingItem]:
    """남은 것 전부(To-be 차례) — 훑기와 Export."""
    return pick_remaining(await list_paragraph_coverage(session, bundle))
