"""공장 · 기기 값(축, N07) — 값 목록 · 이름 맞추기 · To-be 표 자동 읽기 · As-is 제목 짐작 · 추천 후보 거름 · 목록 관리.

판정은 한 곳에 둔다(G15): 맞추기 `match_axis`, To-be 읽기 `compute_tobe_axis`(순수) · `read_tobe_axis`(표 칸을 읽어 부른다), 거름
`filter_candidates_by_axis`(N08이 부른다). 화면은 서버가 보낸 값을 그린다. **날값(`axis_raw`)과 표 · 제목 글은 로그에 남기지 않는다**(G10).
커밋은 라우터가 한다.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Annotated, Literal, Protocol

from pydantic import BaseModel, StringConstraints
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.routers.admin import KstDatetime
from app.sop.constants import ASIS_SIDE, AXIS_RAW_MAX, INSTRUMENT_KIND, PLANT_KIND, TOBE_SIDE
from app.sop.errors import raise_rule
from app.sop.models import AxisValue, Block, DocTable, Document, Extraction
from app.sop.schemas import NO_NUL

MAX_ALIASES = 20  # 값 하나의 별칭 수 상한 — 맞추기가 별칭마다 정규식 한 번이다
AXIS_NAME_MAX = 200
AXIS_ALIAS_MAX = 100
# 표 칸이 이 글이면 값이 없는 것이다(정규화한 꼴) — 목록에 없음으로 보이지 않는다
_EMPTY_CELLS = frozenset({"", "n/a", "na", "n a", "none", "-", "–", "해당 없음", "해당없음"})
_FOLD_RE = re.compile(r"[\s\-_.]+")
_BUILDING, _FUNCTIONAL_UNIT, _MANUFACTURER, _MODEL_NAME = "building", "functional unit", "manufacturer", "model name"
# 표를 읽기 전에 DB에서 거를 글조각 — 이 조각이 든 칸의 표만 읽는다(큰 To-be 문서의 칸을 모두 끌어오지 않게). 판정은 아니고 상위 집합이다:
# 구분 글자(`-` `_` `.` 공백)가 낱말 안에 없는 낱말만 쓰고, 실제 칸 판정은 `_read_tables`(normalize_axis_text) 하나가 한다
# WI 장비 표의 합친 머리 칸 — `Manufacturer/Model`, `Manufacturer / Model`, `Manufacturer/ Model Name` (정규화한 글에 맞춘다)
_COMBINED_HEADER_RE = re.compile(r"manufacturer ?/ ?model( name)?")
_KEY_CELL_FRAGMENTS = (_BUILDING, _MANUFACTURER, "model")


class NamedValue(Protocol):
    """맞추기가 보는 값 — `AxisValue` 행이거나 같은 칸을 가진 것."""

    id: int
    name: str
    aliases: list[str]


def normalize_axis_text(text: str) -> str:
    """소문자로 바꾸고 공백 · `-` · `_` · `.`를 하나의 공백으로 접고 앞뒤 공백을 뗀다(N7-R2)."""
    return _FOLD_RE.sub(" ", text.lower()).strip()


def match_axis(raw_text: str, values: Iterable[NamedValue]) -> list[int]:
    """이름이나 별칭이 정규화한 글 안에 낱말 경계로 들어 있는 값의 id — 맞는 것이 여럿이면 모두, 목록 차례로(N7-R2).

    낱말 경계는 `\\w`가 아닌 글자 — `Plant 1`은 `Plant 10`과 맞지 않고 `(PA)`의 `PA`는 맞는다.
    """
    text = normalize_axis_text(raw_text)
    if not text:
        return []
    matched: list[int] = []
    for value in values:
        for name in (value.name, *value.aliases):
            folded = normalize_axis_text(name)
            if folded and re.search(rf"(?<!\w){re.escape(folded)}(?!\w)", text):
                matched.append(value.id)
                break
    return matched


@dataclass(frozen=True)
class TableCell:
    """추출 블록의 표 칸 하나 — `blocks.table_id · row_index · col_index · text`."""

    table_id: int
    row: int
    col: int
    text: str


@dataclass(frozen=True)
class AxisRead:
    """자동 읽기의 결과 — 공장 · 기기 id, 출처(template · title · both, 못 읽었으면 None), 목록에 없는 표 값(날값, 없으면 None)."""

    plants: list[int] = field(default_factory=list)
    instruments: list[int] = field(default_factory=list)
    source: str | None = None
    raw: str | None = None


@dataclass(frozen=True)
class _TableTexts:
    plants: list[str]
    instruments: list[tuple[str, str]]  # (Manufacturer 칸, Model Name 칸) 한 행씩


def _is_empty_cell(text: str) -> bool:
    return normalize_axis_text(text) in _EMPTY_CELLS or text.strip().lower() in _EMPTY_CELLS


def _split_maker_model(text: str) -> tuple[str, str]:
    """합친 칸 값을 (제조사, 모델)로 — 줄바꿈이 있으면 첫 줄이 제조사 · 나머지가 모델, 없으면 `/`로 한 번, 그것도 없으면 값 전체가 모델(기기 이름 후보).

    실제 값 모양은 사용자가 회사 PC에서 확인한다 — 어느 꼴이든 맞추기는 `제조사 모델` 이은 글로 보고 날값은 모델 쪽이라 따로 칸일 때와 같다.
    """
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if len(lines) > 1:
        return lines[0], " ".join(lines[1:])
    one = lines[0] if lines else ""
    if "/" in one and not _is_empty_cell(one):  # `N/A`는 자리표시이지 나눌 값이 아니다
        maker, _, model = one.partition("/")
        return maker.strip(), model.strip()
    return "", one


def _read_tables(cells: Sequence[TableCell]) -> _TableTexts:
    """표 칸에서 Building · Manufacturer · Model Name 값을 읽는다 — 표 안의 자리로 찾고 표 순번에 기대지 않는다.

    * WI 문서 정보 표: `Building` 칸이 든 행에서 그 오른쪽의 첫 값 칸(합쳐진 칸은 앞 칸이 비어 있어도 된다).
    * SOP 범위 표: 머리 행에 `Building`과 `Functional Unit`이 함께 있으면 그 열의 아래 행들.
    * `Manufacturer` · `Model Name`이 함께 있는 머리 행 아래의 행들(Equipment information 표). 한 칸으로 합친 머리(`Manufacturer/Model`)도 머리이고
      그 열의 값은 `_split_maker_model`로 나눈다(실제 WI 모양).
    """
    by_table: dict[int, dict[int, list[TableCell]]] = {}
    for cell in cells:
        by_table.setdefault(cell.table_id, {}).setdefault(cell.row, []).append(cell)
    plants: list[str] = []
    instruments: list[tuple[str, str]] = []
    for rows in by_table.values():
        ordered = {row: sorted(row_cells, key=lambda item: item.col) for row, row_cells in sorted(rows.items())}
        # (행, Building 열, Manufacturer 열, Model Name 열, 합친 열), 없으면 -1
        headers: list[tuple[int, int, int, int, int]] = []
        for row, row_cells in ordered.items():
            names = {normalize_axis_text(cell.text): cell.col for cell in row_cells}
            if _BUILDING in names and _FUNCTIONAL_UNIT in names:
                headers.append((row, names[_BUILDING], -1, -1, -1))
            elif _MANUFACTURER in names and _MODEL_NAME in names:
                headers.append((row, -1, names[_MANUFACTURER], names[_MODEL_NAME], -1))
            elif combined := [col for text, col in names.items() if _COMBINED_HEADER_RE.fullmatch(text)]:
                headers.append((row, -1, -1, -1, combined[0]))
            elif _BUILDING in names:
                right = [cell for cell in row_cells if cell.col > names[_BUILDING] and not _is_empty_cell(cell.text)]
                if right:
                    plants.append(right[0].text.strip())
        for header_row, building_col, maker_col, model_col, combined_col in headers:
            for row, row_cells in ordered.items():
                if row <= header_row:
                    continue
                by_col = {cell.col: cell.text.strip() for cell in row_cells}
                if building_col >= 0 and not _is_empty_cell(by_col.get(building_col, "")):
                    plants.append(by_col[building_col])
                if combined_col >= 0:
                    maker, model = _split_maker_model(by_col.get(combined_col, ""))
                    if not (_is_empty_cell(maker) and _is_empty_cell(model)):
                        instruments.append((maker, model))
                elif model_col >= 0:
                    maker, model = by_col.get(maker_col, ""), by_col.get(model_col, "")
                    if not (_is_empty_cell(maker) and _is_empty_cell(model)):
                        instruments.append((maker, model))
    return _TableTexts(plants=plants, instruments=instruments)


def _build_raw(candidates: Iterable[str]) -> str | None:
    """목록에 없는 표 값을 `; `로 이어 상한까지 — 같은 글은 한 번만."""
    seen: list[str] = []
    for candidate in candidates:
        folded = " ".join(candidate.split())
        if folded and folded not in seen:
            seen.append(folded)
    return "; ".join(seen)[:AXIS_RAW_MAX] or None


def compute_tobe_axis(
    cells: Sequence[TableCell], title_text: str, plants: Sequence[NamedValue], instruments: Sequence[NamedValue]
) -> AxisRead:
    """To-be 문서의 공장 · 기기 — 표에서 읽은 것과 제목(제목 · 파일 이름 이은 글)에서 맞춘 것을 합친다(N7-R3). 순수 함수다.

    표 값이 있는데 목록에 맞는 것이 없으면 그 글을 날값(`raw`)으로 둔다 — 공장은 Building 값, 기기는 Model Name 값이다.
    """
    tables = _read_tables(cells)
    table_plants: set[int] = set()
    unlisted: list[str] = []
    for text in tables.plants:
        found = match_axis(text, plants)
        table_plants.update(found)
        if not found:
            unlisted.append(text)
    table_instruments: set[int] = set()
    for maker, model in tables.instruments:
        found = match_axis(f"{maker} {model}", instruments)
        table_instruments.update(found)
        if not found and not _is_empty_cell(model):
            unlisted.append(model)
    title_plants = set(match_axis(title_text, plants))
    title_instruments = set(match_axis(title_text, instruments))
    from_table = bool(table_plants or table_instruments)
    from_title = bool(title_plants or title_instruments)
    source: str | None = None
    if from_table and from_title:
        source = "both"
    elif from_table:
        source = "template"
    elif from_title:
        source = "title"
    return AxisRead(
        plants=[value.id for value in plants if value.id in table_plants | title_plants],
        instruments=[value.id for value in instruments if value.id in table_instruments | title_instruments],
        source=source,
        raw=_build_raw(unlisted),
    )


def compute_asis_axis(title_text: str, plants: Sequence[NamedValue], instruments: Sequence[NamedValue]) -> AxisRead:
    """As-is 문서의 짐작 — 제목에서만 맞춘다(N7-R4). 찾았으면 출처 `title`(사람이 저장하기 전까지 "확인" 표시가 붙는다)."""
    return compute_tobe_axis([], title_text, plants, instruments)


# --- 거름 (N7-R6) ---


class AxisHolder(Protocol):
    """거름이 보는 문서 — `Document` 행이거나 같은 칸을 가진 것."""

    id: int
    axis_plants: list[int]
    axis_instruments: list[int]


@dataclass(frozen=True)
class AxisFilter:
    doc_ids: set[int]
    # 남는 To-be 문서가 없어 거름을 쓰지 않고 전부 통과시켰다 — 추천 응답의 `axis_relaxed`
    relaxed: bool


def _passes(asis_ids: Sequence[int], tobe_ids: Sequence[int]) -> bool:
    """한 종류의 통과 — 한쪽이 비어("공통") 있거나 둘이 겹치면 통과."""
    return not asis_ids or not tobe_ids or bool(set(asis_ids) & set(tobe_ids))


def filter_candidates_with_flag(asis_doc: AxisHolder, tobe_docs: Sequence[AxisHolder]) -> AxisFilter:
    """공장과 기기에 각각 거른 To-be 문서 id와 거름을 풀었는지. 남는 것이 없으면 전부 통과시키고 `relaxed`를 켠다(N7-R6)."""
    kept = {
        doc.id
        for doc in tobe_docs
        if _passes(asis_doc.axis_plants, doc.axis_plants) and _passes(asis_doc.axis_instruments, doc.axis_instruments)
    }
    if kept or not tobe_docs:
        return AxisFilter(doc_ids=kept, relaxed=False)
    return AxisFilter(doc_ids={doc.id for doc in tobe_docs}, relaxed=True)


def filter_candidates_by_axis(asis_doc: AxisHolder, tobe_docs: Sequence[AxisHolder]) -> set[int]:
    """추천 후보로 남는 To-be 문서 id(N08이 부른다). 풀었는지는 `filter_candidates_with_flag`가 함께 알린다."""
    return filter_candidates_with_flag(asis_doc, tobe_docs).doc_ids


# --- 읽기 · 자동 채우기 ---


async def load_axis_values(session: AsyncSession, *, active_only: bool = False) -> list[AxisValue]:
    query = select(AxisValue).order_by(AxisValue.id)
    if active_only:
        query = query.where(AxisValue.active.is_(True))
    return list(await session.scalars(query))


def _split_by_kind(values: Sequence[AxisValue]) -> tuple[list[AxisValue], list[AxisValue]]:
    return (
        [value for value in values if value.kind == PLANT_KIND],
        [value for value in values if value.kind == INSTRUMENT_KIND],
    )


def _build_title_text(document: Document) -> str:
    return f"{document.title} {document.file_name}"


async def load_table_cells(session: AsyncSession, document_id: int) -> list[TableCell]:
    """To-be 문서의 읽을 표 칸 — 마지막 추출에서 Building · Manufacturer · Model Name 칸이 든 표의 칸만(본문 표 · 머리말 표 모두)."""
    extraction_id = await session.scalar(
        select(Extraction.id).where(Extraction.document_id == document_id).order_by(Extraction.id.desc()).limit(1)
    )
    if extraction_id is None:
        return []
    key_tables = (
        select(Block.table_id)
        .where(
            Block.extraction_id == extraction_id, Block.kind == "table_cell", Block.table_id.is_not(None),
            or_(*(func.lower(Block.text).like(f"%{fragment}%") for fragment in _KEY_CELL_FRAGMENTS)),
        )
        .distinct()
    )
    rows = await session.execute(
        select(Block.table_id, Block.row_index, Block.col_index, Block.text)
        .join(DocTable, DocTable.id == Block.table_id)
        .where(Block.extraction_id == extraction_id, Block.table_id.in_(key_tables))
        .order_by(Block.seq)
    )
    return [
        TableCell(table_id=table_id, row=row or 0, col=col or 0, text=text)
        for table_id, row, col, text in rows
        if table_id is not None
    ]


async def read_tobe_axis(session: AsyncSession, document: Document, values: Sequence[AxisValue] | None = None) -> AxisRead:
    """To-be 문서의 공장 · 기기를 표와 제목에서 읽는다(N7-R3) — 켜진 값만 맞춘다. 문서는 바꾸지 않는다."""
    active = values if values is not None else await load_axis_values(session, active_only=True)
    plants, instruments = _split_by_kind([value for value in active if value.active])
    cells = await load_table_cells(session, document.id)
    return compute_tobe_axis(cells, _build_title_text(document), plants, instruments)


def apply_axis_read(document: Document, read: AxisRead) -> bool:
    """읽은 것을 문서에 쓴다 — 사람이 저장한 문서(human)는 덮지 않는다. 바뀌었으면 True."""
    if document.axis_source == "human":
        return False
    before = (list(document.axis_plants), list(document.axis_instruments), document.axis_source, document.axis_raw)
    after = (list(read.plants), list(read.instruments), read.source, read.raw)
    if before == after:
        return False
    document.axis_plants, document.axis_instruments, document.axis_source, document.axis_raw = after
    return True


async def apply_auto_axis(session: AsyncSession, document: Document) -> None:
    """올린 직후의 자동 채우기 — To-be는 표 + 제목, As-is는 제목만(고르기는 사람이 한다). 읽은 문서(ready)만."""
    if document.status != "ready":
        return
    if document.side == TOBE_SIDE:
        apply_axis_read(document, await read_tobe_axis(session, document))
    elif document.side == ASIS_SIDE:
        plants, instruments = _split_by_kind(await load_axis_values(session, active_only=True))
        apply_axis_read(document, compute_asis_axis(_build_title_text(document), plants, instruments))


async def refresh_tobe_axes(session: AsyncSession) -> int:
    """목록이 바뀐 뒤 사람이 고치지 않은 To-be 문서의 공장 · 기기를 다시 읽는다(N7-R3). 바뀐 문서 수.

    묶음을 잠그지 않으므로 쓰기는 `axis_source`가 human이 아닐 때만 먹는 조건부 UPDATE다 — 그 사이 사람이 저장한 문서는 건드리지 못한다.
    """
    values = await load_axis_values(session, active_only=True)
    documents = list(await session.scalars(
        select(Document).where(
            Document.side == TOBE_SIDE, Document.status == "ready",
            (Document.axis_source.is_(None)) | (Document.axis_source != "human"),
        )
    ))
    changed = 0
    for document in documents:
        read = await read_tobe_axis(session, document, values)
        if (list(document.axis_plants), list(document.axis_instruments), document.axis_source, document.axis_raw) == (
            list(read.plants), list(read.instruments), read.source, read.raw,
        ):
            continue
        result = await session.execute(
            update(Document)
            .where(Document.id == document.id, (Document.axis_source.is_(None)) | (Document.axis_source != "human"))
            .values(axis_plants=list(read.plants), axis_instruments=list(read.instruments), axis_source=read.source, axis_raw=read.raw)
            .execution_options(synchronize_session=False)
        )
        if result.rowcount:
            changed += 1
        await session.refresh(document)
    return changed


def is_plant_undecided(axis_source: str | None, plant_ids: Sequence[object]) -> bool:
    """공장을 정하지 않은 As-is인가 — 사람이 저장하지 않았고 공장이 비어 있다. 배정 화면 알림과 Excel 남은 일이 이 판정 하나를 쓴다(G15)."""
    return axis_source != "human" and not plant_ids


async def count_undecided_asis(session: AsyncSession, bundle_id: int) -> int:
    """공장을 정하지 않은 As-is 문서 수 — 읽은 As-is 가운데 사람이 저장하지 않았고 공장이 비어 있는 것(N7-R4, 배정 화면 알림)."""
    rows = await session.execute(
        select(Document.axis_source, Document.axis_plants).where(
            Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == "ready"
        )
    )
    return sum(1 for source, plants in rows if is_plant_undecided(source, plants))


# --- 응답 꼴 ---


class AxisItemOut(BaseModel):
    id: int
    name: str


class AxisOut(BaseModel):
    """문서 줄의 `axis` 칸(N2-R7) — 칩에 보이는 공장 · 기기와 출처. needs_review는 As-is의 제목 짐작이 아직 확인 전인 것(N7-R4)."""

    plants: list[AxisItemOut]
    instruments: list[AxisItemOut]
    source: str | None
    raw: str | None
    needs_review: bool
    plant_undecided: bool  # 공장을 정하지 않은 As-is(is_plant_undecided) — To-be는 늘 거짓


def build_axis_out(document: Document, names: dict[int, str]) -> AxisOut | None:
    """읽은 문서의 축 칸 — 읽지 못한 문서(rejected · failed)는 None. 이름을 모르는 id(지워진 값)는 뺀다."""
    if document.status != "ready":
        return None

    def items(ids: Sequence[int]) -> list[AxisItemOut]:
        return [AxisItemOut(id=value_id, name=names[value_id]) for value_id in ids if value_id in names]

    return AxisOut(
        plants=items(document.axis_plants), instruments=items(document.axis_instruments), source=document.axis_source,
        raw=document.axis_raw, needs_review=document.side == ASIS_SIDE and document.axis_source == "title",
        plant_undecided=document.side == ASIS_SIDE and is_plant_undecided(document.axis_source, document.axis_plants),
    )


async def load_axis_names(session: AsyncSession) -> dict[int, str]:
    return {value.id: value.name for value in await load_axis_values(session)}


async def validate_document_axis(
    session: AsyncSession, document: Document, *, plants: list[int] | None, instruments: list[int] | None
) -> None:
    """고른 id가 모두 목록에 있고 종류가 맞는지 — 아니면 422 axis_value_unknown. 꺼진 값은 이미 그 문서에 있던 것만 받는다."""
    values = {value.id: value for value in await load_axis_values(session)}
    for ids, kind, kept in (
        (plants, PLANT_KIND, document.axis_plants), (instruments, INSTRUMENT_KIND, document.axis_instruments),
    ):
        for value_id in ids or []:
            value = values.get(value_id)
            if value is None or value.kind != kind or (not value.active and value_id not in kept):
                raise_rule(422, "axis_value_unknown", value_id=value_id)


# --- 목록 관리 (N7-R1) ---

AxisName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=AXIS_NAME_MAX), NO_NUL]
AxisAlias = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=AXIS_ALIAS_MAX), NO_NUL]


class AxisValueOut(BaseModel):
    id: int
    kind: Literal["plant", "instrument"]
    name: str
    aliases: list[str]
    active: bool


class AxisValueListOut(BaseModel):
    values: list[AxisValueOut]


class AxisValueAdminOut(AxisValueOut):
    created_by: str
    created_at: KstDatetime
    # 이 값을 고른 문서 수 — 0일 때만 지울 수 있다
    used_by: int


class AxisValueAdminListOut(BaseModel):
    values: list[AxisValueAdminOut]


def _build_value_out(value: AxisValue) -> AxisValueOut:
    return AxisValueOut(id=value.id, kind=value.kind, name=value.name, aliases=list(value.aliases), active=value.active)


def _dedupe_aliases(aliases: Sequence[str]) -> list[str]:
    seen: list[str] = []
    for alias in aliases:
        if alias.casefold() not in (item.casefold() for item in seen):
            seen.append(alias)
    return seen[:MAX_ALIASES]


async def count_axis_usage(session: AsyncSession) -> dict[int, int]:
    """값 id → 그 값을 고른 문서 수(공장 · 기기 모두). 고른 값이 없는 문서는 읽지 않는다."""
    rows = await session.execute(select(Document.axis_plants, Document.axis_instruments))
    used: dict[int, int] = {}
    for plants, instruments in rows:
        for value_id in {*plants, *instruments}:
            used[value_id] = used.get(value_id, 0) + 1
    return used


async def list_axis_values(session: AsyncSession) -> AxisValueListOut:
    """고르는 목록 — 꺼진 값까지 싣고(이미 고른 문서의 칩 이름) 화면이 `active`로 고르는 칸에서 거른다."""
    return AxisValueListOut(values=[_build_value_out(value) for value in await load_axis_values(session)])


async def list_admin_axis_values(session: AsyncSession) -> AxisValueAdminListOut:
    usage = await count_axis_usage(session)
    return AxisValueAdminListOut(values=[
        AxisValueAdminOut(
            **_build_value_out(value).model_dump(), created_by=value.created_by, created_at=value.created_at,
            used_by=usage.get(value.id, 0),
        )
        for value in await load_axis_values(session)
    ])


def _fold_names(name: str, aliases: Iterable[str]) -> set[str]:
    return {folded for folded in (normalize_axis_text(item) for item in (name, *aliases)) if folded}


async def _ensure_names_free(
    session: AsyncSession, kind: str, name: str, aliases: Sequence[str], *, except_id: int | None = None
) -> None:
    """같은 종류의 다른 값과 이름 · 별칭이 맞추기 정규화(`normalize_axis_text`)로 같아지면 409 axis_value_exists — `Plant-A`와 `Plant A`는 같다."""
    mine = _fold_names(name, aliases)
    others = await session.scalars(select(AxisValue).where(AxisValue.kind == kind, AxisValue.id != (except_id or 0)))
    for other in others:
        if mine & _fold_names(other.name, other.aliases):
            raise_rule(409, "axis_value_exists", value_id=other.id)


async def _flush_value(session: AsyncSession) -> None:
    """같은 이름이 동시에 들어와 DB 유일 제약에 걸리면 500이 아니라 같은 409로."""
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise_rule(409, "axis_value_exists")


async def create_axis_value(
    session: AsyncSession, *, kind: str, name: str, aliases: Sequence[str], actor: str
) -> AxisValueAdminOut:
    kept = _dedupe_aliases(aliases)
    await _ensure_names_free(session, kind, name, kept)
    value = AxisValue(kind=kind, name=name, aliases=kept, created_by=actor)
    session.add(value)
    await _flush_value(session)
    await refresh_tobe_axes(session)
    return (await _find_admin_out(session, value.id))


async def update_axis_value(
    session: AsyncSession, value_id: int, *, name: str | None, aliases: Sequence[str] | None, active: bool | None
) -> AxisValueAdminOut:
    value = await session.get(AxisValue, value_id)
    if value is None:
        raise_rule(404, "axis_value_not_found")
    new_name = name if name is not None else value.name
    new_aliases = _dedupe_aliases(aliases) if aliases is not None else list(value.aliases)
    if name is not None or aliases is not None:
        await _ensure_names_free(session, value.kind, new_name, new_aliases, except_id=value_id)
    value.name, value.aliases = new_name, new_aliases
    if active is not None:
        value.active = active
    await _flush_value(session)
    await refresh_tobe_axes(session)
    return await _find_admin_out(session, value_id)


async def delete_axis_value(session: AsyncSession, value_id: int) -> None:
    """쓰인 곳이 없을 때만 지운다 — 고른 문서가 있으면 409 axis_value_in_use(끄기를 안내한다)."""
    value = await session.get(AxisValue, value_id)
    if value is None:
        raise_rule(404, "axis_value_not_found")
    used = (await count_axis_usage(session)).get(value_id, 0)
    if used:
        raise_rule(409, "axis_value_in_use", documents=used)
    await session.delete(value)


async def _find_admin_out(session: AsyncSession, value_id: int) -> AxisValueAdminOut:
    listed = await list_admin_axis_values(session)
    return next(value for value in listed.values if value.id == value_id)
