"""보낸 곳 카드의 응답 꼴 — Excel 행 하나에 하나인 Change summary · Justification을 서버가 계산해 보낸다(설계 2026-12-10 두 칸 §3). 어느 줄과 매핑
행이 한 카드인지는 row_groups.build_row_cards가 정하고, 여기는 그 카드의 글 · 바뀌지 않음 · ⚠를 채운다. 화면은 이 값을 그리기만 한다(G15).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from pydantic import BaseModel

from app.routers.admin import KstDatetime
from app.sop.change_summary import hash_compare_lines, join_shown_summaries, read_segments
from app.sop.mapping_rules import Target
from app.sop.models import Mapping as MappingModel
from app.sop.paragraph_store import LinePlace
from app.sop.row_groups import RowCard, build_row_cards, join_justifications, list_row_siblings
from app.sop.sheet_model import ChangeSegment
from app.sop.unchanged import CompareInputs, UnchangedState, judge_with_inputs
from app.sop.unchanged_rules import STATE_CHANGED, STATE_SAME, is_changed_without_justification, is_changed_without_summary


class RowSummaryOut(BaseModel):
    """넣은 Change summary — segments는 비교에서 넣고 고치지 않은 글의 서식(없으면 평문). stale은 넣은 뒤 As-is · To-be 글이 바뀌었다(⚠)."""

    text: str
    segments: list[ChangeSegment] | None
    source: str
    style: str
    lang: str
    stale: bool
    by: str
    at: KstDatetime | None


class RowCardOut(BaseModel):
    id: int  # 카드를 부르는 매핑 행(edit_row · compare · AI 요청의 mapping_id) — 문서째 매핑뿐이면 그 문서의 행
    row_id: int  # 한 행에 모이는 카드끼리 같은 값(그 첫 카드의 id) — 화면이 카드 하나로 합쳐 그린다. 행 묶기(row_layout)와 상관없다
    mapping_ids: list[int]
    line_ids: list[int]  # As-is 내용 줄 — 고른 줄이 든 카드를 화면이 고른다. 내용 줄 없는 문단은 빈 목록
    target_kind: str  # paragraph | line | deleted
    target_paragraph_id: int | None
    target_line_ids: list[int]
    editable: bool  # 문서째 매핑뿐인 카드는 고치지 못한다(문서 전체가 바뀐다)
    state: str | None  # same | changed — 판정하지 않는 카드(Deleted)는 null
    matched: int
    total: int
    override: str | None
    justification: str
    no_justification: bool
    change_summary: RowSummaryOut | None
    no_change_summary: bool


@dataclass(frozen=True)
class CardContext:
    """카드를 지을 재료 — 묶음의 매핑 행 · 줄 자리 · 견줄 줄 · 행마다의 판정."""

    rows_by_id: Mapping[int, MappingModel]
    places: Mapping[int, LinePlace]
    inputs: CompareInputs
    states: Mapping[int, UnchangedState | None]
    source_kinds: Mapping[int, str] = field(default_factory=dict)

    def build_cards(self, resolved: Sequence[tuple[int, Sequence[Target]]], head: Sequence[Target]) -> list[RowCard]:
        return build_row_cards(resolved, self.places, self.source_kinds, head=head)

    def read_state(self, card: RowCard) -> str | None:
        """카드의 실효 상태 — 덮는 행 하나라도 바뀜이면 changed(Excel 행 RowSource.state와 같은 셈)."""
        states = [state.effective for state in self._list_states(card)]
        return None if not states else STATE_CHANGED if STATE_CHANGED in states else STATE_SAME

    def read_override(self, card: RowCard) -> str | None:
        return next((row.unchanged_override for row in self.list_rows(card) if row.unchanged_override is not None), None)

    def read_hash(self, card: RowCard) -> str:
        return hash_compare_lines(*self.inputs.collect_card_lines(card))

    def list_rows(self, card: RowCard) -> list[MappingModel]:
        return [self.rows_by_id[mapping_id] for mapping_id in card.mapping_ids if mapping_id in self.rows_by_id]

    def _list_states(self, card: RowCard) -> list[UnchangedState]:
        return [state for mapping_id in card.mapping_ids if (state := self.states.get(mapping_id)) is not None]

    def build_outs(self, cards: Sequence[RowCard]) -> list[RowCardOut]:
        """한 As-is 문단의 카드들 — 한 행에 모이는 것끼리 같은 row_id."""
        return [self.build_out(card, row_id=list_row_siblings(card, cards)[0].id) for card in cards]

    def build_out(self, card: RowCard, *, row_id: int | None = None) -> RowCardOut:
        rows, states, state = self.list_rows(card), self._list_states(card), self.read_state(card)
        justification = join_justifications((row.source_kind, row.justification_extra) for row in rows)
        text, segments = join_shown_summaries(state, ((row.change_summary, read_segments(row.change_summary_segments)) for row in rows))
        return RowCardOut(
            id=card.id, row_id=card.id if row_id is None else row_id, mapping_ids=list(card.mapping_ids), line_ids=list(card.line_ids), target_kind=card.target.kind,
            target_paragraph_id=card.target.paragraph_id, target_line_ids=list(card.target.line_ids), editable=card.is_editable,
            state=state, matched=sum(item.judgement.matched for item in states), total=sum(item.judgement.total for item in states),
            override=self.read_override(card), justification=justification,
            no_justification=is_changed_without_justification(state, justification),
            change_summary=self._build_summary(card, rows, text, segments) if text else None,
            no_change_summary=is_changed_without_summary(state, text),
        )

    def _build_summary(self, card: RowCard, rows: Sequence[MappingModel], text: str, segments: list[ChangeSegment]) -> RowSummaryOut:
        """출처 · 누가 · 언제는 마지막에 넣은 행의 것 — 카드가 다시 묶여 글이 여럿이면 글은 모두, 꼬리표는 하나."""
        written = [row for row in rows if row.change_summary]
        latest = max(written, key=lambda row: row.change_summary_at.isoformat() if row.change_summary_at is not None else "")
        hashes = {row.change_summary_hash for row in written if row.change_summary_hash}
        return RowSummaryOut(
            text=text, segments=segments or None, source=latest.change_summary_source, style=latest.change_summary_style,
            lang=latest.change_summary_lang, by=latest.change_summary_by, at=latest.change_summary_at,
            stale=bool(hashes) and hashes != {self.read_hash(card)},
        )


def make_card_context(
    rows: Iterable[MappingModel], places: Mapping[int, LinePlace], inputs: CompareInputs, judged: Sequence[MappingModel],
) -> CardContext:
    by_id = {row.id: row for row in rows}
    return CardContext(
        rows_by_id=by_id, places=places, inputs=inputs, states=judge_with_inputs(inputs, judged),
        source_kinds={row.id: row.source_kind for row in by_id.values()},
    )
