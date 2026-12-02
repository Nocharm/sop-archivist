"""표 · 그림 이름(F10) — 문서의 캡션 번호("Table 5." → Table 5, "표 5." → 표 5, "Figure 3."), 캡션이 없으면 "번호 없는 표 n".

읽을 때 세는 순수 함수다(저장하지 않는다, Alembic 없음). 서버가 세어 응답(문서 보기 ViewTable.label)과 결과물에 싣고, 화면은 받은 이름을
그대로 쓴다 — 화면 사본은 없다. 한/영 짝 표(사람이 정한 table_counterparts)는 한 이름 "Table 5 / 표 5"를 함께 쓴다.
같은 이름이 한 문서에 둘 이상이면 duplicate_index로 차례를 알린다 — 화면만 "Table 5 (2)"와 점을 붙이고 Excel은 text 그대로다.
이름을 고치는 칸은 없다(F10-R5) — 틀리면 문서를 고쳐 다시 올린다.
캡션 번호 이름은 문서 글이라 그대로 쓰고, 번호 없는 이름은 앱 라벨이라 결과물은 format_label_text(결과물 언어), 화면은 i18n으로
unnumbered_index에서 다시 쓴다 — text의 번호 없는 이름은 한글 기본값이다.
"""

import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import BaseModel

from app.sop.captions import CAPTION_KIND
from app.sop.groups import TABLE_UNIT_KINDS
from app.sop.output_labels import LABELS, OutputLabels
from app.sop.renumber import FIGURE_CAPTION_RE, TABLE_CAPTION_RE, find_caption_number
from app.sop.segment import trim_blank_range
from app.sop.snapshot import BundleSnapshot, UnitInfo

LabelKind = Literal["table", "figure"]

# 캡션 머리의 복합 번호 꼬리("Table 3-1." · "표 3.2") — 다시 매길 번호는 아니지만(renumber.read_caption_number) 문서가 쓴 이름이다
_COMPOUND_TAIL_RE = re.compile(r"(?:[.\-–]\d+)+")
# 번호 바로 앞의 한글 종류 낱말("표 5" · "<그림 3>") — 아니면 영어 이름(Table · Figure · Fig)
_KOREAN_WORD_RE = re.compile(r"(?:표|그림)\s*[.\-]?\s*$")
_NAME_WORDS: dict[tuple[LabelKind, str], str] = {
    ("table", "ko"): "표", ("table", "en"): "Table", ("figure", "ko"): "그림", ("figure", "en"): "Figure",
}
_TEXT_LABELS = LABELS["ko"]  # TableLabel.text의 번호 없는 이름(기본값) — 결과물 · 화면은 제 언어로 다시 쓴다
PAIR_SEPARATOR = " / "  # 짝 표 · 두 언어 캡션의 이름 사이 — 영어 이름이 앞(Table 5 / 표 5)
PLACE_SEPARATOR = " · "


@dataclass(frozen=True)
class TableInfo:
    """이름을 셀 표 · 그림 하나 — snapshot.TableInfo와 다르다. 한 문서 안의 것을 문서 차례로 받는다.

    id는 표면 원문 표 id, 그림이면 부르는 쪽이 정한 id(그림 단위 id 등) — 한 번 부를 때 겹치면 안 된다. captions는 그 묶음에 달린
    캡션 단위 글(원문 차례).
    """

    id: int
    kind: LabelKind = "table"
    captions: tuple[str, ...] = ()


@dataclass(frozen=True)
class TableLabel:
    """표 · 그림 이름 — text는 "Table 5" · "표 5" · "Table 5 / 표 5"(짝) · "번호 없는 표 3".

    number는 첫 이름의 문서 번호("5" · "3-1"), 캡션 번호가 없으면 None. duplicate_index는 0이면 문서에 같은 이름이 없고, 1부터면 같은
    이름 가운데 차례다 — 화면이 둘째부터 " (2)"를 붙이고 겹친 것 모두에 점을 단다. Excel은 text만 쓴다.
    unnumbered_index는 캡션 번호가 없을 때만 그 종류의 캡션 없는 것 가운데 차례(1부터) — 결과물은 format_label_text로, 화면은 i18n으로
    제 언어의 "Unnumbered table n" · "번호 없는 표 n"을 짓는다(text는 한글 기본값).
    """

    kind: LabelKind
    number: str | None
    text: str
    duplicate_index: int
    unnumbered_index: int | None = None


@dataclass(frozen=True)
class _Name:
    lang: str  # 이름 낱말의 언어(ko | en)
    number: str

    def format(self, kind: LabelKind) -> str:
        return f"{_NAME_WORDS[(kind, self.lang)]} {self.number}"


def read_caption_name(text: str, kind: LabelKind) -> _Name | None:
    """캡션 글 → 이름(언어, 번호). 번호는 renumber.find_caption_number가 읽고, 머리의 복합 번호("Table 3-1.")는 문서가 쓴 그대로 둔다.

    그 종류의 번호가 없으면(다른 종류 머리 · 번호 없는 캡션) None.
    """
    token = find_caption_number(text, kind)
    if token is not None:
        number, start = str(token.number), token.start
    else:
        head = (TABLE_CAPTION_RE if kind == "table" else FIGURE_CAPTION_RE).match(text)
        tail = _COMPOUND_TAIL_RE.match(text, head.end(1)) if head is not None else None
        if head is None or tail is None:
            return None
        number, start = head.group(1) + tail.group(0), head.start(1)
    return _Name("ko" if _KOREAN_WORD_RE.search(text[:start]) else "en", number)


def _read_names(members: Sequence[TableInfo]) -> list[_Name]:
    """묶음(짝이면 영어 표 먼저)의 캡션 이름들 — 같은 이름은 한 번, 영어 이름이 앞(안정 정렬)."""
    names: list[_Name] = []
    for member in members:
        for caption in member.captions:
            name = read_caption_name(caption, member.kind)
            if name is not None and name not in names:
                names.append(name)
    return sorted(names, key=lambda name: name.lang != "en")


def _pair_tables(tables: Sequence[TableInfo], counterparts: Mapping[int, int]) -> dict[int, int]:
    """영어 표 id → 짝 한글 표 id(table_counterparts) 가운데 둘 다 이번 표들에 있고 같은 종류인 것 — 양쪽 방향으로. 한 표는 한 짝만."""
    by_id = {table.id: table for table in tables}
    partner: dict[int, int] = {}
    for english, korean in counterparts.items():
        if english == korean or english in partner or korean in partner:
            continue
        if english in by_id and korean in by_id and by_id[english].kind == by_id[korean].kind:
            partner[english], partner[korean] = korean, english
    return partner


def build_table_labels(tables: Sequence[TableInfo], counterparts: Mapping[int, int]) -> dict[int, TableLabel]:
    """한 문서의 표 · 그림(문서 차례) → id마다 이름. counterparts는 영어 표 id → 짝 한글 표 id(사람이 정한 짝).

    짝은 한 이름을 함께 쓰고 번호 없는 차례도 하나로 센다. 같은 이름(종류 · 글)이 둘 이상이면 문서 차례로 duplicate_index 1, 2, …
    """
    if len({table.id for table in tables}) != len(tables):
        raise ValueError("table label ids must be unique within one call")
    by_id = {table.id: table for table in tables}
    partner = _pair_tables(tables, counterparts)
    english_first = set(counterparts)  # 짝의 영어 쪽 — 이름이 앞에 온다
    groups: list[tuple[LabelKind, str | None, int | None, str, tuple[int, ...]]] = []  # (종류, 번호, 번호 없는 차례, 이름, 구성원 id)
    unnumbered: Counter[LabelKind] = Counter()
    done: set[int] = set()
    for table in tables:
        if table.id in done:
            continue
        members = [table] if table.id not in partner else sorted(
            (table, by_id[partner[table.id]]), key=lambda member: member.id not in english_first
        )
        done.update(member.id for member in members)
        names = _read_names(members)
        if names:
            groups.append((table.kind, names[0].number, None, PAIR_SEPARATOR.join(name.format(table.kind) for name in names),
                           tuple(member.id for member in members)))
            continue
        unnumbered[table.kind] += 1
        n = unnumbered[table.kind]
        groups.append((table.kind, None, n, _format_unnumbered(table.kind, n, _TEXT_LABELS), tuple(member.id for member in members)))
    totals = Counter((kind, text) for kind, _, _, text, _ in groups)
    seen: Counter[tuple[LabelKind, str]] = Counter()
    labels: dict[int, TableLabel] = {}
    for kind, number, unnumbered_index, text, members in groups:
        seen[(kind, text)] += 1
        duplicate_index = seen[(kind, text)] if totals[(kind, text)] > 1 else 0
        label = TableLabel(kind=kind, number=number, text=text, duplicate_index=duplicate_index, unnumbered_index=unnumbered_index)
        labels.update(dict.fromkeys(members, label))
    return labels


def _format_unnumbered(kind: LabelKind, n: int, labels: OutputLabels) -> str:
    return (labels.unnumbered_table_template if kind == "table" else labels.unnumbered_figure_template).format(n=n)


def format_label_text(label: TableLabel, labels: OutputLabels) -> str:
    """결과물에 쓸 이름 — 캡션 번호 이름은 문서 글(text) 그대로, 번호 없는 이름은 결과물 언어(labels = LABELS[lang])로."""
    if label.unnumbered_index is None:
        return label.text
    return _format_unnumbered(label.kind, label.unnumbered_index, labels)


def read_row_head(row_first_cell_text: str) -> str:
    """칸 자리 이름의 행 이름 — 그 행 첫 칸의 글(앞뒤 빈 글자를 뺀다), 비면 빈 글(부르는 쪽이 제 언어의 "행 n"을 쓴다)."""
    trimmed = trim_blank_range(row_first_cell_text, 0, len(row_first_cell_text))
    return "" if trimmed is None else row_first_cell_text[trimmed[0]:trimmed[1]]


def pick_row_heads(blocks: Iterable[tuple[int, int, int, int, str]]) -> dict[tuple[int, int], str]:
    """(표, 행) → 그 행 첫 칸의 글 — 행을 덮는 칸(세로 병합은 위 행의 칸이 덮는다) 가운데 가장 왼쪽 칸이다.

    blocks는 칸마다 (표, 행, 열, 덮는 행 수, 글) — 추천 후보(cell_places)는 칸 블록 글을, 결과물(outputs)은 스냅숏의 칸 단위 글을 넘긴다.
    """
    first: dict[tuple[int, int], tuple[int, str]] = {}
    for table_id, row_index, col_index, row_span, text in blocks:
        for row in range(row_index, row_index + max(row_span, 1)):
            known = first.get((table_id, row))
            if known is None or col_index < known[0]:
                first[(table_id, row)] = (col_index, text)
    return {key: read_row_head(text) for key, (_, text) in first.items()}


def format_cell_place(label: TableLabel, row_first_cell_text: str, row_index: int, labels: OutputLabels = _TEXT_LABELS) -> str:
    """표 칸 자리 이름 "Table 2 · C-3" — 그 행 첫 칸의 글(read_row_head), 첫 칸이 비면 "Table 2 · 행 3"(row_index는 0부터).

    번호 없는 표 이름과 "행 n"은 앱 라벨이라 labels(LABELS[결과물 언어])의 말로 쓴다 — 기본은 한글(format_label_text와 같은 방식).
    화면은 서버가 실은 이름 재료(CellPlaceOut, cell_places.load_cell_places)로 i18n을 써서 같은 꼴을 짓는다.
    """
    row = read_row_head(row_first_cell_text) or labels.row_place_template.format(n=row_index + 1)
    return f"{format_label_text(label, labels)}{PLACE_SEPARATOR}{row}"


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


def to_label_out(label: TableLabel) -> TableLabelOut:
    """응답에 싣는 표 이름 — 문서 보기 · 칸 자리(cell_places)가 같은 꼴."""
    return TableLabelOut(
        kind=label.kind, number=label.number, text=label.text, duplicate_index=label.duplicate_index,
        unnumbered_index=label.unnumbered_index,
    )


class _LabelUnitShape(Protocol):
    """ORM Unit 행과 snapshot.UnitInfo가 함께 갖는 칸 — 캡션 글 · 묶음 · 칸 줄 언어를 읽는다."""

    @property
    def id(self) -> int: ...
    @property
    def kind(self) -> str: ...
    @property
    def text(self) -> str: ...
    @property
    def group_unit_id(self) -> int | None: ...
    @property
    def table_id(self) -> int | None: ...


def collect_table_infos(table_ids: Sequence[int], units: Iterable[_LabelUnitShape]) -> list[TableInfo]:
    """한 문서의 원문 표 id(표 순번 차례)와 그 문서의 활성 단위(원문 차례) → 이름 재료.

    캡션은 표 단위(TABLE_UNIT_KINDS)에 묶인 캡션 단위다. 캡션이 묶음 없이 문단으로만 남은 옛 추출은 캡션 없는 표로 센다(깨지지 않는다).
    """
    units = list(units)
    table_of_unit = {unit.id: unit.table_id for unit in units if unit.kind in TABLE_UNIT_KINDS and unit.table_id is not None}
    captions: dict[int, list[str]] = {}
    for unit in units:
        if unit.kind == CAPTION_KIND and unit.group_unit_id in table_of_unit:
            captions.setdefault(table_of_unit[unit.group_unit_id], []).append(unit.text)
    return [TableInfo(id=table_id, kind="table", captions=tuple(captions.get(table_id, ()))) for table_id in table_ids]


class _FigureUnitShape(Protocol):
    """그림 이름을 셀 ORM Unit 행의 칸 — 그림 단위 · 그 캡션 단위 · 캡션을 같이 쓰는 그림의 첫 그림."""

    @property
    def id(self) -> int: ...
    @property
    def kind(self) -> str: ...
    @property
    def text(self) -> str: ...
    @property
    def group_unit_id(self) -> int | None: ...
    @property
    def caption_figure_id(self) -> int | None: ...


def build_figure_labels(units: Iterable[_FigureUnitShape]) -> dict[int, TableLabel]:
    """한 문서의 활성 단위(원문 차례) → 그림 단위 id마다 이름. 캡션은 그림에 묶인 캡션 단위, 첫 그림의 캡션을 같이 쓰는 그림(F7 ⑥
    caption_figure_id)은 첫 그림의 이름을 함께 쓰고 번호 없는 차례에 따로 세지 않는다. 묶음 없이 문단으로만 남은 캡션은 세지 않는다."""
    units = list(units)
    figure_ids = {unit.id for unit in units if unit.kind == "figure"}
    captions: dict[int, list[str]] = {}
    for unit in units:
        if unit.kind == CAPTION_KIND and unit.group_unit_id in figure_ids:
            captions.setdefault(unit.group_unit_id, []).append(unit.text)
    figures = [unit for unit in units if unit.kind == "figure"]
    heads = [
        TableInfo(id=unit.id, kind="figure", captions=tuple(captions.get(unit.id, ())))
        for unit in figures if unit.caption_figure_id not in figure_ids
    ]
    head_labels = build_table_labels(heads, {})
    # 첫 그림이 이 문서의 활성 그림이 아니면 제 캡션으로 센 머리다(head_labels에 제 id), 아니면 첫 그림의 이름(caption_figure_id는 늘 머리를 가리킨다)
    return {unit.id: head_labels[unit.id] if unit.id in head_labels else head_labels[unit.caption_figure_id] for unit in figures}


def build_snapshot_table_labels(snap: BundleSnapshot) -> dict[int, TableLabel]:
    """결과물 스냅숏의 원문 표 id → 이름 — 문서마다(옛 · 새 문서 모두) 표 순번 차례로 센다. 캡션 글은 스냅숏 단위 글이라
    글 없이 읽은 스냅숏(include_text=False)에서는 캡션이 비어 번호 없는 이름이 된다 — 이름을 쓰는 결과물은 글을 읽은 스냅숏을 쓴다."""
    tables_by_doc: dict[int, list[int]] = defaultdict(list)
    for table in sorted(snap.tables.values(), key=lambda table: (table.document_id, table.table_index)):
        tables_by_doc[table.document_id].append(table.id)
    units_by_doc: dict[int, list[UnitInfo]] = defaultdict(list)
    for unit in sorted(snap.units.values(), key=lambda unit: unit.order_key):
        units_by_doc[unit.document_id].append(unit)
    labels: dict[int, TableLabel] = {}
    for document_id, table_ids in tables_by_doc.items():
        labels.update(build_table_labels(collect_table_infos(table_ids, units_by_doc[document_id]), snap.table_counterparts))
    return labels
