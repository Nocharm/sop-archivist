"""바뀌지 않음 서비스 — 매핑 행마다 견줄 줄을 모아(`CompareInputs.collect_compare_lines`) 판정하고(`unchanged_rules.judge_unchanged`,
G15), 한 행의 비교 보기(build_row_compare)를 낸다. 읽기만 한다 — 판정은 저장하지 않고 읽을 때 계산한다(G9).

As-is 쪽은 그 매핑의 As-is 대상(문서 · 문단 · 줄) 아래 내용 줄(`paragraphs.is_content_line` — 숨은 줄 · 그림 · 캡션 · 표 자리 줄 제외) 가운데
물려받기(`mapping_rules.resolve_targets`) 결과에 이 매핑의 대상 문단이 든 줄이다 — 갈라진 문단이면 이 대상으로 간 줄만 든다. To-be 쪽은
대상 문단 하나의 보이는 내용 줄이다(아래 문단까지 읽지 않는다 — 한 문단 모델 §7, 대표 줄 제목도 줄이라 따로 싣지 않는다). 글 속 아이콘은
이름째(없으면 MD5로) 견준다(N6-R8, 견줄 글은 `icon_rules.build_compare_text`). 원문 글은 로그에 남기지 않는다.
"""

from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from collections.abc import Mapping as MappingOf
from dataclasses import dataclass

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.change_summary import ChangeParagraph, build_change_paragraphs, join_change_paragraphs, shorten_segments
from app.sop.constants import ASIS_SIDE, SOURCE_DOCUMENT, SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE, TARGET_PARAGRAPH
from app.sop.icon_dictionary import load_icon_names
from app.sop.mapping_rules import MappingRow, SourceKey, SourceRef, index_rows, resolve_targets
from app.sop.models import DocLine, DocParagraph, Document, Mapping
from app.sop.paragraph_store import load_line_paragraphs
from app.sop.paragraphs import is_content_line, is_object_kind
from app.sop.row_groups import RowCard
from app.sop.sheet_model import ChangeSegment
from app.sop.unchanged_rules import (
    STATE_CHANGED,
    CompareLine,
    Judgement,
    TobeIndex,
    is_changed_without_justification,
    judge_unchanged,
    make_stored_compare_line,
    read_effective_state,
)

READY_STATUS = "ready"
JUDGED_KINDS = (TARGET_PARAGRAPH, TARGET_LINE)  # 글을 견주는 대상 — Deleted는 견줄 To-be 글이 없어 판정하지 않는다
LOAD_CHUNK = 500  # To-be 줄을 문단 id로 읽는 묶음 크기 — SQL 변수 수를 묶는다


class UnchangedOut(BaseModel):
    """매핑 행 하나의 바뀌지 않음 상태 — state는 실효 상태(사람이 뒤집은 값 > 기계 판정, empty는 same), matched/total은 기계 판정의 수."""

    state: str  # same | changed
    matched: int
    total: int
    override: str | None  # 사람이 뒤집은 값 — changed | unchanged | None
    # 바뀐 행인데 사람 Justification이 비었다(unchanged_rules.is_changed_without_justification — 거름 "사유 없음" · 칩 "No justification")
    no_justification: bool = False


@dataclass(frozen=True)
class UnchangedState:
    judgement: Judgement
    effective: str

    def to_out(self, override: str | None, justification: str) -> UnchangedOut:
        return UnchangedOut(
            state=self.effective, matched=self.judgement.matched, total=self.judgement.total, override=override,
            no_justification=is_changed_without_justification(self.effective, justification),
        )


class CompareLineOut(BaseModel):
    """비교 판의 한 줄 = 맺은 문단 하나 — segments는 글 전부, short는 바뀐 곳 둘레만 남긴 것(같은 줄은 빈 목록)."""

    kind: str  # same | changed | added | removed
    segments: list[ChangeSegment]
    short: list[ChangeSegment]


class CompareCountsOut(BaseModel):
    changed: int = 0
    added: int = 0
    removed: int = 0
    same: int = 0


class CompareOut(BaseModel):
    """To-be 하나(카드)의 비교 보기(N10-R5, 사용자 결정 2026-12-11로 한 줄씩). Deleted는 견주지 않아 상태가 null이고 목록이 비어 있다."""

    card_id: int
    state: str | None
    override: str | None
    counts: CompareCountsOut
    lines: list[CompareLineOut]
    summary: list[ChangeSegment]  # 이 To-be 하나에만 넣을 때의 조각(어느 곳에도 없는 줄 + 여기의 바뀐 줄) — 넣을 것이 없으면 빈 목록
    elsewhere: int  # 여기에는 없지만 같은 행의 다른 To-be에 있는 As-is 줄 수 — 줄로는 싣지 않는다


class RowCompareOut(BaseModel):
    """한 행(카드 하나 이상)의 비교 보기 — 계산은 compare_row 하나라 [Enter as Change summary]로 넣는 글과 같은 줄이다. 그 묶음의 글이라 싣는다.
    missing은 To-be가 여럿일 때 어느 곳에도 없는 As-is 줄(하나뿐이면 그 비교에 빠짐으로 든다)."""

    missing: list[CompareLineOut]
    summary: list[ChangeSegment]  # 바뀐 To-be 모두에 넣을 글 하나의 조각
    places: list[CompareOut]


@dataclass(frozen=True)
class _Place:
    document_id: int
    label: str
    label_kind: str


@dataclass(frozen=True)
class _AsisRef:
    line: CompareLine
    paragraph_id: int
    document_id: int


class CompareInputs:
    """묶음 하나에서 한 번 읽은 견줄 재료 — 매핑 행마다 견줄 줄을 모은다(collect_compare_lines)."""

    def __init__(
        self, rows: Sequence[MappingRow], asis_by_doc: dict[int, list[_AsisRef]], places: dict[int, _Place],
        paragraph_lines: dict[int, list[CompareLine]], line_paragraph: MappingOf[int, int] | None = None,
    ) -> None:
        self._by_source = index_rows(rows)
        self._line_paragraph = line_paragraph or {}
        self._asis_by_doc = asis_by_doc
        self._asis_by_paragraph: dict[int, list[_AsisRef]] = {}
        self._asis_by_line: dict[int, _AsisRef] = {}
        for refs in asis_by_doc.values():
            for ref in refs:
                self._asis_by_paragraph.setdefault(ref.paragraph_id, []).append(ref)
                if ref.line.id is not None:
                    self._asis_by_line[ref.line.id] = ref
        self._places = places
        self._paragraph_lines = paragraph_lines
        self._resolved: dict[int, tuple[frozenset[int], frozenset[int]]] = {}
        # 견줄 To-be 줄마다 한 번(대상 문단 · 줄 묶음) — 같은 곳으로 간 행이 많아도 다시 짜지 않는다
        self._index_cache: dict[tuple[int, tuple[int, ...]], TobeIndex] = {}
        # 줄 대상 묶음은 (As-is 대상, To-be 문단)마다 한 번 — 대상 하나가 줄 수천으로 가도 행마다 형제를 다시 훑지 않는다
        self._group_cache: dict[tuple[str, int, int], tuple[int, ...]] = {}

    def _list_source_refs(self, source_kind: str, source_id: int) -> list[_AsisRef]:
        if source_kind == SOURCE_DOCUMENT:
            return self._asis_by_doc.get(source_id, [])
        if source_kind == SOURCE_PARAGRAPH:
            return self._asis_by_paragraph.get(source_id, [])
        ref = self._asis_by_line.get(source_id)
        return [] if ref is None else [ref]

    def _read_targets(self, ref: _AsisRef) -> tuple[frozenset[int], frozenset[int]]:
        """그 줄이 물려받아 가는 (To-be 문단 대상들, To-be 줄 대상들)(resolve_targets) — 줄마다 한 번 푼다."""
        line_id = ref.line.id or 0
        found = self._resolved.get(line_id)
        if found is None:
            targets = resolve_targets(SourceRef(line_id=line_id, paragraph_id=ref.paragraph_id, document_id=ref.document_id), self._by_source)
            found = self._resolved[line_id] = (
                frozenset(t.paragraph_id for t in targets if t.kind == TARGET_PARAGRAPH and t.paragraph_id is not None),
                frozenset(t.line_id for t in targets if t.kind == TARGET_LINE and t.line_id is not None),
            )
        return found

    def read_target_paragraph(self, row: MappingRow) -> int | None:
        """견줄 To-be 문단 — 문단 대상은 그 문단, 줄 대상은 그 줄의 지금 문단(없는 줄이면 None), Deleted는 None."""
        if row.target_kind == TARGET_PARAGRAPH:
            return row.target_paragraph_id
        if row.target_kind == TARGET_LINE and row.target_line_id is not None:
            return self._line_paragraph.get(row.target_line_id)
        return None

    def _list_line_group(self, row: MappingRow, paragraph_id: int) -> tuple[int, ...]:
        """줄 대상 행의 견줄 줄 묶음 — 같은 As-is 대상이 같은 To-be 문단으로 보낸 줄 전부(Excel 행 묶음과 같다, 설계 §5.6)."""
        key = (row.source_kind, row.source_id, paragraph_id)
        found = self._group_cache.get(key)
        if found is None:
            siblings = self._by_source.get((row.source_kind, row.source_id), ())
            found = self._group_cache[key] = tuple(sorted({
                item.target_line_id for item in siblings
                if item.target_kind == TARGET_LINE and item.target_line_id is not None and self._line_paragraph.get(item.target_line_id) == paragraph_id
            }))
        return found

    def _is_sent_to_group(self, ref: _AsisRef, paragraph_id: int, group: frozenset[int]) -> bool:
        """그 As-is 줄이 그 To-be 문단에서 가는 줄이 꼭 그 묶음인가 — Excel은 같은 곳으로 가는 줄끼리 한 행이라, 겹치기만 하는 줄(제 행으로
        다른 줄 묶음에 간 줄)을 넣으면 판정이 Excel 행과 다른 줄을 견준다."""
        lines = self._read_targets(ref)[1]
        return bool(lines & group) and frozenset(line for line in lines if self._line_paragraph.get(line) == paragraph_id) == group

    def list_target_lines(self, paragraph_id: int) -> list[CompareLine]:
        """대상 To-be 문단의 견줄 줄(보이는 내용 줄, 문서 차례) — 판정과 Change summary(change_summary.build_change_segments)가 쓴다."""
        return self._paragraph_lines.get(paragraph_id, [])

    def collect_compare_lines(self, row: MappingRow) -> tuple[list[CompareLine], list[CompareLine]]:
        """견줄 줄(N10-R1) — (As-is 줄, To-be 줄). 줄 대상은 그 묶음(_list_line_group)으로 간 As-is 줄과 묶음의 보이는 줄만(설계 §5.6).
        대상이 글이 아닌 행(Deleted) · 없는 줄은 두 쪽 모두 빈 목록."""
        paragraph_id = self.read_target_paragraph(row)
        if paragraph_id is None:
            return [], []
        refs = self._list_source_refs(row.source_kind, row.source_id)
        if row.target_kind == TARGET_LINE:
            group = frozenset(self._list_line_group(row, paragraph_id))
            asis = [ref.line for ref in refs if self._is_sent_to_group(ref, paragraph_id, group)]
            return asis, [line for line in self.list_target_lines(paragraph_id) if line.id in group]
        asis = [ref.line for ref in refs if paragraph_id in self._read_targets(ref)[0]]
        return asis, self.list_target_lines(paragraph_id)

    def collect_card_lines(self, card: RowCard) -> tuple[list[CompareLine], list[CompareLine]]:
        """카드(Excel 행)의 (As-is 줄, To-be 줄) — 비교 판 · 넣는 글 · 글 해시 · AI 재료가 함께 쓴다. 대상이 글이 아니면(Deleted) 빈 목록."""
        if card.target.kind not in JUDGED_KINDS or card.target.paragraph_id is None:
            return [], []
        asis = [self._asis_by_line[line_id].line for line_id in card.line_ids if line_id in self._asis_by_line]
        tobe = self.list_target_lines(card.target.paragraph_id)
        if card.target.kind == TARGET_LINE:
            tobe = [line for line in tobe if line.id in card.target.line_ids]
        return asis, tobe

    def judge(self, row: MappingRow) -> Judgement:
        asis, tobe = self.collect_compare_lines(row)
        paragraph_id = self.read_target_paragraph(row)
        if paragraph_id is None:
            return judge_unchanged(asis, tobe)
        key = (paragraph_id, self._list_line_group(row, paragraph_id) if row.target_kind == TARGET_LINE else ())
        index = self._index_cache.get(key)
        if index is None:
            index = self._index_cache[key] = TobeIndex(tobe)
        return judge_unchanged(asis, index)



async def _find_source_documents(session: AsyncSession, keys: Collection[SourceKey]) -> set[int]:
    """그 As-is 대상들이 든 문서."""
    found = {source_id for kind, source_id in keys if kind == SOURCE_DOCUMENT}
    paragraphs = [source_id for kind, source_id in keys if kind == SOURCE_PARAGRAPH]
    lines = [source_id for kind, source_id in keys if kind == SOURCE_LINE]
    if paragraphs:
        found.update(await session.scalars(select(DocParagraph.document_id).where(DocParagraph.id.in_(paragraphs)).distinct()))
    if lines:
        found.update(await session.scalars(select(DocLine.document_id).where(DocLine.id.in_(lines)).distinct()))
    return found


async def _load_asis(
    session: AsyncSession, bundle_id: int, document_ids: Collection[int] | None, names: MappingOf[str, str]
) -> dict[int, list[_AsisRef]]:
    """문서마다 보이는 내용 줄(문서 차례) — 숨은 줄은 이미 hidden이라 내용 줄 판정(is_content_line)만 건다. 문단의 보이는 첫 줄(대표 줄,
    paragraphs.pick_head_line)은 To-be와 같은 함수(make_stored_compare_line)로 번호를 뗀 제목을 견준다."""
    if document_ids is not None and not document_ids:
        return {}
    query = (
        select(
            DocLine.id, DocLine.document_id, DocLine.paragraph_id, DocLine.kind, DocLine.lang, DocLine.text, DocLine.hidden,
            DocLine.number_hidden_len, DocLine.icon_tokens, DocParagraph.label, DocParagraph.label_kind,
        )
        .join(Document, Document.id == DocLine.document_id)
        .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
        .where(Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == READY_STATUS, DocLine.hidden.is_(False))
        .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    )
    if document_ids is not None:
        query = query.where(DocLine.document_id.in_(list(document_ids)))
    by_doc: dict[int, list[_AsisRef]] = {}
    seen: set[int] = set()
    for row in await session.execute(query):
        is_head = row.paragraph_id not in seen  # 숨은 줄을 거른 문서 차례라 문단의 첫 행이 대표 줄이다
        seen.add(row.paragraph_id)
        if is_content_line(row, object_paragraph=is_object_kind(row.label_kind)):
            by_doc.setdefault(row.document_id, []).append(_AsisRef(
                line=make_stored_compare_line(row, title_of=(row.label, row.label_kind) if is_head else None, names=names),
                paragraph_id=row.paragraph_id, document_id=row.document_id,
            ))
    return by_doc


async def _load_tobe(
    session: AsyncSession, paragraph_ids: Collection[int], names: MappingOf[str, str]
) -> tuple[dict[int, _Place], dict[int, list[CompareLine]]]:
    """대상 To-be 문단의 자리와 견줄 줄(문서 차례) — 그 문단의 보이는 내용 줄만 읽는다. 대표 줄은 As-is와 같은 함수로 번호를 뗀 제목을 견준다."""
    places: dict[int, _Place] = {}
    lines: dict[int, list[CompareLine]] = {}
    seen: set[int] = set()
    wanted = sorted(paragraph_ids)
    for start in range(0, len(wanted), LOAD_CHUNK):
        chunk = wanted[start:start + LOAD_CHUNK]
        for row in await session.execute(
            select(DocParagraph.id, DocParagraph.document_id, DocParagraph.label, DocParagraph.label_kind).where(DocParagraph.id.in_(chunk))
        ):
            places[row.id] = _Place(document_id=row.document_id, label=row.label, label_kind=row.label_kind)
        for row in await session.execute(
            select(
                DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.lang, DocLine.text, DocLine.hidden, DocLine.number_hidden_len,
                DocLine.icon_tokens,
            )
            .where(DocLine.paragraph_id.in_(chunk), DocLine.hidden.is_(False))
            .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
        ):
            is_head = row.paragraph_id not in seen  # 숨은 줄을 거른 문서 차례라 문단의 첫 행이 대표 줄이다
            seen.add(row.paragraph_id)
            if is_content_line(row, object_paragraph=is_object_kind(places[row.paragraph_id].label_kind)):
                place = places[row.paragraph_id]
                lines.setdefault(row.paragraph_id, []).append(make_stored_compare_line(
                    row, title_of=(place.label, place.label_kind) if is_head else None, paragraph_id=row.paragraph_id, names=names,
                ))
    return places, lines


async def load_compare_inputs(
    session: AsyncSession, bundle_id: int, rows: Sequence[MappingRow], judged: Iterable[MappingRow]
) -> CompareInputs:
    """judged 행들을 견줄 재료 — rows는 묶음의 매핑 행 전부(물려받기를 풀려면 모두 있어야 한다)."""
    judged = [
        row for row in judged
        if row.target_kind == TARGET_PARAGRAPH and row.target_paragraph_id is not None or row.target_kind == TARGET_LINE and row.target_line_id is not None
    ]
    keys = {(row.source_kind, row.source_id) for row in judged}
    names = await load_icon_names(session, bundle_id) if judged else {}  # 견줄 글의 아이콘 이름(N6-R8)
    asis = await _load_asis(session, bundle_id, await _find_source_documents(session, keys), names) if keys else {}
    # 줄 대상의 지금 문단 — 묶음(같은 As-is 대상의 같은 문단 줄)을 맞추려 판정하지 않는 행의 줄까지
    line_paragraph = await load_line_paragraphs(
        session, [row.target_line_id for row in rows if row.target_kind == TARGET_LINE and row.target_line_id is not None],
    ) if any(row.target_kind == TARGET_LINE for row in judged) else {}
    paragraph_ids = {row.target_paragraph_id for row in judged if row.target_kind == TARGET_PARAGRAPH and row.target_paragraph_id is not None}
    paragraph_ids |= {line_paragraph[row.target_line_id] for row in judged if row.target_line_id is not None and row.target_line_id in line_paragraph}
    places, lines = await _load_tobe(session, paragraph_ids, names)
    return CompareInputs(rows, asis, places, lines, line_paragraph)


async def judge_rows(
    session: AsyncSession, bundle_id: int, rows: Sequence[MappingRow], judged: Sequence[Mapping]
) -> dict[int, UnchangedState | None]:
    """매핑 행마다 바뀌지 않음 상태 — 대상이 마디가 아닌 행(Deleted)은 None(판정하지 않는다)."""
    return judge_with_inputs(await load_compare_inputs(session, bundle_id, rows, judged), judged)


def judge_with_inputs(inputs: CompareInputs, judged: Sequence[Mapping]) -> dict[int, UnchangedState | None]:
    """이미 읽은 재료로 판정 — 결과 Excel이 같은 재료로 Change summary까지 지을 때(export.load_snapshot)."""
    states: dict[int, UnchangedState | None] = {}
    for row in judged:
        if row.target_kind not in JUDGED_KINDS or inputs.read_target_paragraph(row) is None:
            states[row.id] = None
            continue
        judgement = inputs.judge(row)
        states[row.id] = UnchangedState(judgement=judgement, effective=read_effective_state(row, judgement))
    return states


@dataclass(frozen=True)
class RowCompare:
    """한 행에 모인 카드들의 비교 — As-is 줄 하나가 한 곳에만 가도 다른 곳에서는 "빠짐"이 된다. 그래서 어느 곳에도 없는 줄(missing)만 빠진 것으로 보고,
    곳마다의 줄(places)에서는 뺀다. 카드가 하나면 missing 없이 그 비교 그대로다."""

    missing: tuple[ChangeParagraph, ...]
    places: MappingOf[int, tuple[ChangeParagraph, ...]]
    elsewhere: MappingOf[int, int]

    def list_changes(self, card_ids: Iterable[int]) -> list[ChangeParagraph]:
        """그 카드들에 함께 넣을 Change summary의 줄 — 어느 곳에도 없는 줄, 그다음 곳마다의 줄. 같은 줄은 한 번만."""
        listed = [*self.missing, *(paragraph for card_id in card_ids for paragraph in self.places[card_id])]
        first: dict[tuple[tuple[str, str], ...], ChangeParagraph] = {}
        for item in listed:
            first.setdefault(tuple((piece.kind, piece.text) for piece in item.segments), item)
        return list(first.values())


def compare_row(inputs: CompareInputs, cards: Sequence[RowCard], *, output_lang: str) -> RowCompare:
    """cards는 한 행에 모이는 카드 전부(row_groups.list_row_siblings — 덮는 As-is 줄이 같아 줄 자리도 같다)."""
    found = {
        card.id: build_change_paragraphs(*inputs.collect_card_lines(card), output_lang=output_lang) if card.target.kind in JUDGED_KINDS else []
        for card in cards
    }
    if len(found) == 1:
        return RowCompare(missing=(), places={card_id: tuple(items) for card_id, items in found.items()}, elsewhere=dict.fromkeys(found, 0))
    gone = {card_id: {item.asis_index: item for item in items if item.asis_index is not None} for card_id, items in found.items()}
    nowhere = set.intersection(*(set(items) for items in gone.values()))
    first = next(iter(gone.values()))
    return RowCompare(
        missing=tuple(first[at] for at in sorted(nowhere)),
        places={card_id: tuple(item for item in items if item.asis_index is None) for card_id, items in found.items()},
        elsewhere={card_id: len(items) - len(nowhere) for card_id, items in gone.items()},
    )


def _to_line_out(paragraph: ChangeParagraph) -> CompareLineOut:
    return CompareLineOut(
        kind=paragraph.kind, segments=list(paragraph.segments),
        short=[] if paragraph.kind == "same" else shorten_segments(paragraph.segments),
    )


def build_row_compare(
    inputs: CompareInputs, cards: Sequence[RowCard], states: MappingOf[int, tuple[str | None, str | None]], *, output_lang: str,
) -> RowCompareOut:
    """한 행의 비교 보기 — states는 카드마다 (실효 상태, 사람이 뒤집은 값)."""
    row = compare_row(inputs, cards, output_lang=output_lang)

    def read_summary(ids: Sequence[int]) -> list[ChangeSegment]:
        """넣을 글 — 바뀐 카드가 하나도 없으면 판정하는 카드 전부의 것(창에서 "바뀜"으로 돌려놓고 바로 넣을 수 있게, 사용자 결정 2026-12-30)."""
        judged = [card_id for card_id in ids if states[card_id][0] is not None]
        written = [card_id for card_id in judged if states[card_id][0] == STATE_CHANGED] or judged
        return join_change_paragraphs(row.list_changes(written)) if written else []

    return RowCompareOut(
        missing=[_to_line_out(item) for item in row.missing], summary=read_summary([card.id for card in cards]),
        places=[
            CompareOut(
                card_id=card.id, state=states[card.id][0], override=states[card.id][1], elsewhere=row.elsewhere[card.id],
                summary=read_summary([card.id]),
                counts=CompareCountsOut(**Counter(item.kind for item in row.places[card.id])), lines=[_to_line_out(item) for item in row.places[card.id]],
            )
            for card in cards
        ],
    )
