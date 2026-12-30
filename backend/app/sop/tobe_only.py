"""To-be에만 있는 내용 훑기(GET /bundles/{id}/to-be-only) — New 탭의 남은 것 · Excel에 실을 카드 · 뺀 것을 To-be 차례로 짓는다. 무엇이 남았는지는
tobe_coverage, 실은 카드는 tobe_marks가 정하고 여기는 응답 꼴만 만든다(설계 2026-12-11-tobe-only-rows §6).
"""

from typing import Literal

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import MARK_NO_ROW
from app.sop.mappings import count_progress
from app.sop.models import Bundle, Mapping
from app.sop.row_cards import RowCardOut
from app.sop.tobe_coverage import (
    RemainingItem,
    TobeLine,
    TobeParagraph,
    find_mark_paragraph,
    list_paragraph_coverage,
    load_shown_paragraphs,
    pick_remaining,
)
from app.sop.tobe_marks import load_mark_cards

MAX_NEW_LINES = 2  # 남은 것 칸 하나에 보일 새 줄 수 — 올리면 칸이 길어져 한 화면에 드는 문단이 준다


class ToBeOnlyLineOut(BaseModel):
    id: int
    text: str


class _ParagraphOut(BaseModel):
    paragraph_id: int
    document_id: int
    label: str
    title: str


class RemainingOut(_ParagraphOut):
    """남은 것 한 칸 — 문단째(paragraph)면 첫 본문 줄 하나, 받은 문단이면 새 줄(lines) 앞의 둘."""

    kind: Literal["paragraph", "lines"]
    lines: list[ToBeOnlyLineOut]
    n_more: int  # 보이지 않은 나머지 줄 수
    n_new: int  # lines일 때 새 줄 수, paragraph면 0
    new_line_ids: list[int]  # lines일 때 새 줄 전부(문서 차례), paragraph면 빈 목록 — To-be Tree의 Unassigned 거름이 펼친 줄에서 짚는다


class AddedOut(_ParagraphOut):
    """Excel에 실을 행 하나 — card는 보낸 곳 카드와 같은 꼴(As-is 줄만 없다)."""

    n_lines: int  # 실은 새 줄 수, 문단째면 0
    text: str  # 첫 줄(문단째면 첫 본문 줄)
    card: RowCardOut


class DroppedOut(_ParagraphOut):
    n_lines: int  # 뺀 새 줄 수, 문단째면 0
    mapping_ids: list[int]  # 되돌리기(op remove)에 보낼 행


class ToBeOnlyOut(BaseModel):
    revision: int
    undecided_asis: int  # 아직 정하지 않은 As-is 문단(미배정 · 일부) — 0이 아니면 화면이 훑기 전에 먼저 정하라고 알린다
    scanned: int  # 훑은 To-be 문단 수
    remaining: list[RemainingOut]
    added: list[AddedOut]
    dropped: list[DroppedOut]


def _describe(paragraph: TobeParagraph) -> dict[str, int | str]:
    return {"paragraph_id": paragraph.id, "document_id": paragraph.document_id, "label": paragraph.label, "title": paragraph.title}


def _build_lines(lines: tuple[TobeLine, ...] | list[TobeLine]) -> list[ToBeOnlyLineOut]:
    return [ToBeOnlyLineOut(id=line.id, text=line.text) for line in lines]


def _build_remaining(item: RemainingItem) -> RemainingOut:
    paragraph = item.paragraph
    if item.kind == "lines":
        by_id = {line.id: line for line in paragraph.lines}
        shown = [by_id[line_id] for line_id in item.line_ids[:MAX_NEW_LINES]]
        n_new = len(item.line_ids)
        return RemainingOut(
            **_describe(paragraph), kind="lines", lines=_build_lines(shown), n_more=n_new - len(shown), n_new=n_new, new_line_ids=list(item.line_ids),
        )
    body = paragraph.lines_below_head
    return RemainingOut(**_describe(paragraph), kind="paragraph", lines=_build_lines(body[:1]), n_more=max(len(body) - 1, 0), n_new=0, new_line_ids=[])


async def load_to_be_only(session: AsyncSession, bundle: Bundle) -> ToBeOnlyOut:
    """묶음 전체를 훑는다 — 받은 문단마다 온 As-is를 모두 맺어 새 줄을 찾으므로 최악 묶음에서 0.5초쯤 걸린다(저장마다 부르지
    않는다 — 화면은 New 탭과 To-be Unassigned 거름이 켜졌을 때, 그리고 손을 멈춘 뒤에만 부른다)."""
    shown = await load_shown_paragraphs(session, bundle.id)
    by_id = {paragraph.id: paragraph for paragraph in shown}
    coverage = await list_paragraph_coverage(session, bundle, shown=shown)
    cards, context = await load_mark_cards(session, bundle)
    order = {paragraph.id: at for at, paragraph in enumerate(shown)}

    added: list[AddedOut] = []
    for card in cards:
        paragraph = by_id.get(card.target.paragraph_id or 0)
        if paragraph is None:
            continue
        line_ids = card.target.line_ids
        lines = [line for line in paragraph.lines if line.id in line_ids] if line_ids else paragraph.lines_below_head
        added.append(AddedOut(**_describe(paragraph), n_lines=len(line_ids), text=lines[0].text if lines else "", card=context.build_out(card)))

    line_paragraph = {line_id: place.paragraph_id for line_id, place in context.places.items()}
    dropped_rows: dict[int, list[Mapping]] = {}
    for row in context.rows_by_id.values():
        paragraph_id = find_mark_paragraph(row, line_paragraph)
        if row.source_kind == MARK_NO_ROW and paragraph_id in by_id:
            dropped_rows.setdefault(paragraph_id, []).append(row)
    dropped = [
        DroppedOut(
            **_describe(by_id[paragraph_id]), n_lines=sum(1 for row in rows if row.target_line_id is not None),
            mapping_ids=sorted(row.id for row in rows),
        )
        for paragraph_id, rows in dropped_rows.items()
    ]
    progress = (await count_progress(session, [bundle.id]))[bundle.id]
    return ToBeOnlyOut(
        revision=bundle.revision, undecided_asis=progress.unassigned + progress.partial, scanned=len(coverage),
        remaining=[_build_remaining(item) for item in pick_remaining(coverage)],
        added=sorted(added, key=lambda item: order[item.paragraph_id]), dropped=sorted(dropped, key=lambda item: order[item.paragraph_id]),
    )
