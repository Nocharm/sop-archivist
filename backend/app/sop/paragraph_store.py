"""두 쪽 같은 문단 표 읽고 쓰기 — 파서 결과(paragraphs.ParsedDocument)를 doc_lines · doc_paragraphs · line_tables에 쓰고, 다시 읽기로 바꿔
쓰고, 한 쪽의 문단 · 줄을 화면 꼴로 읽고, 저장된 줄에서 ParsedDocument를 되살린다(설계 2026-12-10 한 문단 모델 §4.1). 커밋은 부르는 쪽이 한다.

대표 줄 · 제목 · 문단 숨김 · 번호 튐은 저장하지 않고 읽을 때 셈한다 — 판정은 paragraphs.py의 pick_head_line · build_paragraph_title ·
find_label_breaks 하나씩이다(G15). 문단 판정의 곁 칸까지 줄에 그대로 담아, 조작(스텝 4)이 load_parsed_document로 되살린 줄에
paragraphs.build_head_context · read_paragraph_head를 그대로 부른다.
"""

from collections.abc import Collection, Iterable, Sequence
from collections.abc import Mapping as MappingOf
from dataclasses import asdict, dataclass, field, fields
from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.asis_spans import find_sentence_cuts, to_spans
from app.sop.carry_rules import Carry, StoredLine
from app.sop.errors import raise_rule
from app.sop.extract.types import ExtractedBlock, ExtractedImage, ExtractedTable, ExtractResult
from app.sop.icon_dictionary import load_icon_names
from app.sop.icon_rules import name_tokens
from app.sop.models import (
    Block, Bundle, DocImage, DocLine, DocParagraph, DocTable, Document, Extraction, LineTable, StructureEdit,
)
from app.sop.paragraphs import (
    CONTENT_KINDS, HeadLine, KeptTitle, ParsedDocument, ParsedLine, ParsedParagraph, ParsedTable, build_paragraph_title,
    find_kept_titles, find_label_breaks, is_content_line, is_object_kind, pick_row_head_line, read_line_marker,
)
from app.sop.numbering import NUMBER_AUTO
from app.sop.segment import build_unit_text

READY_STATUS = "ready"
DELETE_CHUNK = 500  # 지울 id를 한 문장에 싣는 수 — sqlite · postgres의 매개변수 상한 아래
# ParsedLine의 칸 가운데 doc_lines에 같은 이름으로 담는 것 — paragraph_index만 문단 id(paragraph_id)로 바뀐다
PARSED_LINE_FIELDS = tuple(item.name for item in fields(ParsedLine) if item.name != "paragraph_index")
_LINE_COLUMNS = tuple(getattr(DocLine, name) for name in PARSED_LINE_FIELDS)


# --- 쓰기 ---


async def write_parsed(session: AsyncSession, document_id: int, parsed: ParsedDocument) -> None:
    """파서 결과를 그 문서의 문단 · 줄 · 표 행으로 — 문서에 구조 행이 없어야 한다(업로드. 다시 읽기는 rewrite_structure).
    묶음 INSERT 몇 번으로 쓴다(10만 줄 문서도 객체 단위 flush 없이)."""
    paragraph_ids = await _insert_paragraphs(session, document_id, parsed.paragraphs)
    await _insert_lines(session, document_id, parsed.lines, paragraph_ids)
    await _insert_tables(session, document_id, parsed.tables)


def _build_paragraph_values(paragraph: ParsedParagraph) -> dict[str, Any]:
    return {
        "order_index": paragraph.order_index, "level": paragraph.level, "label": paragraph.label, "label_kind": paragraph.label_kind,
    }


def _build_line_values(line: ParsedLine, paragraph_ids: Sequence[int]) -> dict[str, Any]:
    return {"paragraph_id": paragraph_ids[line.paragraph_index], **{name: getattr(line, name) for name in PARSED_LINE_FIELDS}}


async def _insert_paragraphs(session: AsyncSession, document_id: int, paragraphs: Sequence[ParsedParagraph]) -> list[int]:
    """문단 행을 넣고 그 차례대로 새 id를 돌려준다."""
    if not paragraphs:
        return []
    return list(await session.scalars(
        insert(DocParagraph).returning(DocParagraph.id, sort_by_parameter_order=True),
        [{"document_id": document_id, **_build_paragraph_values(paragraph)} for paragraph in paragraphs],
    ))


async def _insert_lines(session: AsyncSession, document_id: int, lines: Sequence[ParsedLine], paragraph_ids: Sequence[int]) -> None:
    if lines:
        await session.execute(insert(DocLine), [
            {"document_id": document_id, **_build_line_values(line, paragraph_ids)} for line in lines
        ])


async def _insert_tables(session: AsyncSession, document_id: int, tables: Sequence[ParsedTable]) -> None:
    if tables:
        await session.execute(insert(LineTable), [
            {"document_id": document_id, "table_index": table.table_index, "parent_index": table.parent_index,
             "depth": table.depth, "n_rows": table.n_rows, "n_cols": table.n_cols, "read_as": table.read_as,
             "read_as_auto": table.read_as, "is_frame": table.is_frame}
            for table in tables
        ])


async def load_stored_lines(session: AsyncSession, document_id: int) -> list[StoredLine]:
    """그 문서의 저장된 줄(문서 차례) — 다시 읽기가 새 줄과 견주는 재료."""
    return [
        StoredLine(
            id=row.id, paragraph_id=row.paragraph_id, object_paragraph=is_object_kind(row.label_kind), kind=row.kind, text=row.text,
            hidden=row.hidden, block_seq=row.block_seq, xml_path=row.xml_path, row_index=row.row_index, col_index=row.col_index,
            spans=row.spans,
        )
        for row in await session.execute(
            select(DocLine.id, DocLine.paragraph_id, DocParagraph.label_kind, DocLine.kind, DocLine.text, DocLine.hidden,
                   DocLine.block_seq, DocLine.xml_path, DocLine.row_index, DocLine.col_index, DocLine.spans)
            .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
            .where(DocLine.document_id == document_id).order_by(DocLine.order_index, DocLine.id)
        )
    ]


@dataclass(frozen=True)
class KeptEdits:
    """새 구조로 옮긴 손질 가운데 줄 · 문단 글에 드러나지 않는 것(고친 파일로 바꾸기) — 다시 읽기는 손질을 지우므로 비어 있다."""

    names: MappingOf[int, str] = field(default_factory=dict)  # 남는 문단 id → 이름
    edited_from: MappingOf[int, list[int]] = field(default_factory=dict)  # 남는 줄 id → 원래 줄 id
    read_as: MappingOf[int, str] = field(default_factory=dict)  # 새 표 순번 → 사람이 고른 읽는 방식


NO_KEPT_EDITS = KeptEdits()


async def rewrite_structure(
    session: AsyncSession, document_id: int, parsed: ParsedDocument, carry: Carry, edits_kept: KeptEdits = NO_KEPT_EDITS
) -> int:
    """다시 읽기 — 그 문서의 줄 · 문단 · 표 읽기를 파서 결과로 바꾸고 조작 기록을 지운다. 지운 조작 기록 수를 돌려준다.

    똑같이 나온 줄 · 문단(carry)은 행을 지우지 않고 제자리에서 고쳐 옛 id를 지킨다 — 매핑 · 되돌리기 기록 · AI 제안이 그 id를 가리킨다.
    나머지는 지우고 새 id로 넣는다(지운 id는 다시 쓰지 않는다). 남지 않는 매핑은 부르는 쪽이 먼저 지운다(mappings.delete_mapping_rows).
    줄이 문단을 NO ACTION FK로 가리키므로 새 문단 → 남은 줄 옮기기 → 빈 문단 지우기 차례다."""
    edits = await clear_structure_edits(session, document_id)
    await session.execute(delete(LineTable).where(LineTable.document_id == document_id))
    kept_lines, kept_paragraphs = set(carry.line_ids.values()), set(carry.paragraph_ids.values())
    old_lines = await session.scalars(select(DocLine.id).where(DocLine.document_id == document_id))
    await _delete_ids(session, DocLine, [line_id for line_id in old_lines if line_id not in kept_lines])
    old_paragraphs = list(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document_id)))

    fresh = [index for index in range(len(parsed.paragraphs)) if index not in carry.paragraph_ids]
    made = await _insert_paragraphs(session, document_id, [parsed.paragraphs[index] for index in fresh])
    id_of = {**carry.paragraph_ids, **dict(zip(fresh, made, strict=True))}
    paragraph_ids = [id_of[index] for index in range(len(parsed.paragraphs))]
    if carry.paragraph_ids:
        await session.execute(update(DocParagraph), [
            {"id": paragraph_id, "name": edits_kept.names.get(paragraph_id, ""), **_build_paragraph_values(parsed.paragraphs[index])}
            for index, paragraph_id in carry.paragraph_ids.items()
        ])
    if carry.line_ids:
        await session.execute(update(DocLine), [
            {"id": line_id, "edited_from": edits_kept.edited_from.get(line_id), **_build_line_values(parsed.lines[index], paragraph_ids)}
            for index, line_id in carry.line_ids.items()
        ])
    await _delete_ids(session, DocParagraph, [paragraph_id for paragraph_id in old_paragraphs if paragraph_id not in kept_paragraphs])
    await _insert_lines(
        session, document_id, [line for index, line in enumerate(parsed.lines) if index not in carry.line_ids], paragraph_ids,
    )
    await _insert_tables(session, document_id, parsed.tables)
    for table_index, read_as in edits_kept.read_as.items():
        await session.execute(
            update(LineTable).where(LineTable.document_id == document_id, LineTable.table_index == table_index).values(read_as=read_as)
        )
    return edits


_PARAGRAPH_FIELDS = ("order_index", "level", "label", "label_kind", "name")
_TABLE_FIELDS = ("table_index", "parent_index", "depth", "n_rows", "n_cols", "read_as", "read_as_auto", "is_frame")


async def dump_structure(session: AsyncSession, document_id: int) -> dict[str, list[dict[str, Any]]]:
    """그 문서의 문단 · 줄 · 표 읽기를 id까지 그대로 — 고친 파일로 바꾸기 전의 한 벌(document_previous)에 담는다."""
    async def read(model: Any, names: Sequence[str]) -> list[dict[str, Any]]:  # noqa: ANN401 -- 모델
        rows = await session.execute(
            select(*(getattr(model, name) for name in names)).where(model.document_id == document_id).order_by(model.id)
        )
        return [dict(row._mapping) for row in rows]

    return {
        "paragraphs": await read(DocParagraph, ("id", *_PARAGRAPH_FIELDS)),
        "lines": await read(DocLine, ("id", "paragraph_id", "edited_from", *PARSED_LINE_FIELDS)),
        "tables": await read(LineTable, _TABLE_FIELDS),
    }


async def restore_structure(session: AsyncSession, document_id: int, state: MappingOf[str, list[dict[str, Any]]]) -> int:
    """dump_structure의 한 벌로 되돌린다 — 지금도 있는 줄 · 문단은 제자리에서 고치고 없는 것은 제 id로 다시 넣는다. 지운 조작 기록 수를
    돌려준다. 사라질 문단을 가리키는 매핑은 부르는 쪽이 먼저 지운다."""
    edits = await clear_structure_edits(session, document_id)
    await session.execute(delete(LineTable).where(LineTable.document_id == document_id))
    lines_now = set(await session.scalars(select(DocLine.id).where(DocLine.document_id == document_id)))
    paragraphs_now = set(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document_id)))
    wanted_lines, wanted_paragraphs = {row["id"] for row in state["lines"]}, {row["id"] for row in state["paragraphs"]}
    await _delete_ids(session, DocLine, sorted(lines_now - wanted_lines))
    for model, now_ids, rows in ((DocParagraph, paragraphs_now, state["paragraphs"]), (DocLine, lines_now, state["lines"])):
        kept = [row for row in rows if row["id"] in now_ids]
        gone = [{"document_id": document_id, **row} for row in rows if row["id"] not in now_ids]
        if kept:
            await session.execute(update(model), kept)
        if gone:
            await session.execute(insert(model), gone)
    await _delete_ids(session, DocParagraph, sorted(paragraphs_now - wanted_paragraphs))
    if state["tables"]:
        await session.execute(insert(LineTable), [{"document_id": document_id, **row} for row in state["tables"]])
    return edits


async def _delete_ids(session: AsyncSession, model: type[DocLine] | type[DocParagraph], ids: Sequence[int]) -> None:
    for start in range(0, len(ids), DELETE_CHUNK):
        await session.execute(delete(model).where(model.id.in_(ids[start:start + DELETE_CHUNK])))


async def clear_structure_edits(session: AsyncSession, document_id: int) -> int:
    """그 문서의 조작 기록(되돌리기 단위)을 지우고 지운 수를 돌려준다 — 다시 읽기와 쪽 바꾸기(side_question)가 부른다."""
    edits = await count_structure_edits(session, document_id)
    await session.execute(delete(StructureEdit).where(StructureEdit.document_id == document_id))
    return edits


async def count_structure_edits(session: AsyncSession, document_id: int) -> int:
    return await session.scalar(
        select(func.count()).select_from(StructureEdit).where(StructureEdit.document_id == document_id)
    ) or 0


async def count_structure(session: AsyncSession, document_ids: Collection[int]) -> dict[int, dict[str, int]]:
    """문서마다 {lines, paragraphs} — 문서 줄의 counts 칸. 구조 행이 없는 문서는 0으로 싣는다."""
    if not document_ids:
        return {}
    wanted = list(document_ids)
    lines = dict((await session.execute(
        select(DocLine.document_id, func.count()).where(DocLine.document_id.in_(wanted)).group_by(DocLine.document_id)
    )).all())
    paragraphs = dict((await session.execute(
        select(DocParagraph.document_id, func.count())
        .where(DocParagraph.document_id.in_(wanted)).group_by(DocParagraph.document_id)
    )).all())
    return {document_id: {"lines": lines.get(document_id, 0), "paragraphs": paragraphs.get(document_id, 0)} for document_id in wanted}


# --- 저장된 추출 (다시 읽기의 재료) ---


async def load_extract_result(session: AsyncSession, document_id: int) -> tuple[ExtractResult, str]:
    """마지막 추출을 업로드가 받은 `ExtractResult`로 되살린다(블록의 모든 칸 · 표 · 그림 파일) — 추출기 버전과 함께. 추출기 경고는
    파서가 읽지 않아 비운다. 추출이 없으면 409 document_not_ready(Ready 문서는 늘 추출이 있다)."""
    extraction = (await session.execute(
        select(Extraction.id, Extraction.extractor_version)
        .where(Extraction.document_id == document_id).order_by(Extraction.id.desc()).limit(1)
    )).first()
    if extraction is None:
        raise_rule(409, "document_not_ready")
    extraction_id, version = extraction
    table_rows = list(await session.execute(
        select(DocTable.id, DocTable.table_index, DocTable.parent_table_id, DocTable.part, DocTable.xml_path,
               DocTable.n_rows, DocTable.n_cols, DocTable.signals)
        .where(DocTable.extraction_id == extraction_id)
    ))
    index_of = {row.id: row.table_index for row in table_rows}
    tables = tuple(sorted(
        (
            ExtractedTable(
                index=row.table_index, parent_index=index_of.get(row.parent_table_id) if row.parent_table_id else None,
                part=row.part, xml_path=row.xml_path, n_rows=row.n_rows, n_cols=row.n_cols, signals=row.signals or {},
            )
            for row in table_rows
        ),
        key=lambda table: table.index,
    ))
    blocks = tuple(
        ExtractedBlock(
            seq=row.seq, part=row.part, kind=row.kind, text=row.text, xml_path=row.xml_path, page=row.page,
            page_basis=row.page_basis, section_label=row.section_label, heading_level=row.heading_level,
            table_index=index_of.get(row.table_id) if row.table_id is not None else None, row_index=row.row_index,
            col_index=row.col_index, grid_span=row.grid_span, row_span=row.row_span, image_part=row.image_part,
            flags=tuple(row.flags or ()), signals=row.signals or {},
        )
        for row in await session.execute(
            select(Block.seq, Block.part, Block.kind, Block.text, Block.xml_path, Block.page, Block.page_basis,
                   Block.section_label, Block.heading_level, Block.table_id, Block.row_index, Block.col_index,
                   Block.grid_span, Block.row_span, Block.image_part, Block.flags, Block.signals)
            .where(Block.extraction_id == extraction_id).order_by(Block.seq)
        )
    )
    images: dict[str, ExtractedImage] = {}
    for part, md5, content_type in await session.execute(
        select(DocImage.image_part, DocImage.md5, DocImage.content_type)
        .where(DocImage.document_id == document_id).order_by(DocImage.id)
    ):
        images.setdefault(part, ExtractedImage(part=part, md5=md5, content_type=content_type))
    return ExtractResult(blocks=blocks, tables=tables, warnings=(), images=tuple(images.values())), version


# --- 되살리기 (조작이 문단 판정을 다시 부른다) ---


@dataclass(frozen=True)
class StoredParse:
    """DB에서 되살린 파서 결과 — 줄 · 문단은 차례대로이고, line_ids · paragraph_ids가 같은 자리의 행 id다(paragraph_index = 자리)."""

    parsed: ParsedDocument
    line_ids: list[int]
    paragraph_ids: list[int]


def to_parsed_line(row: Any, paragraph_index: int) -> ParsedLine:  # noqa: ANN401 -- DocLine 행 · 조회 행
    """저장된 줄 → ParsedLine — 곁 칸까지 같은 이름이라 문단 판정(build_head_context · read_paragraph_head)이 파싱 때와 같은 사정을 본다."""
    return ParsedLine(paragraph_index=paragraph_index, **{name: getattr(row, name) for name in PARSED_LINE_FIELDS})


async def load_parsed_document(session: AsyncSession, document_id: int) -> StoredParse:
    """그 문서의 줄 · 문단 · 표를 파서 결과 꼴로 — 곁 칸까지 저장한 값 그대로라 build_head_context가 파싱 때와 같은 사정을 본다."""
    paragraph_rows = list(await session.execute(
        select(DocParagraph.id, DocParagraph.order_index, DocParagraph.level, DocParagraph.label, DocParagraph.label_kind)
        .where(DocParagraph.document_id == document_id).order_by(DocParagraph.order_index, DocParagraph.id)
    ))
    position = {row.id: index for index, row in enumerate(paragraph_rows)}
    line_rows = list(await session.execute(
        select(DocLine.id, DocLine.paragraph_id, *_LINE_COLUMNS)
        .where(DocLine.document_id == document_id).order_by(DocLine.order_index, DocLine.id)
    ))
    table_rows = await session.scalars(
        select(LineTable).where(LineTable.document_id == document_id).order_by(LineTable.table_index)
    )
    parsed = ParsedDocument(
        lines=[to_parsed_line(row, position[row.paragraph_id]) for row in line_rows],
        paragraphs=[
            ParsedParagraph(order_index=index, level=row.level, label=row.label, label_kind=row.label_kind)
            for index, row in enumerate(paragraph_rows)
        ],
        tables=[
            ParsedTable(table_index=row.table_index, parent_index=row.parent_index, depth=row.depth, n_rows=row.n_rows,
                        n_cols=row.n_cols, read_as=row.read_as, is_frame=row.is_frame)
            for row in table_rows
        ],
    )
    return StoredParse(parsed=parsed, line_ids=[row.id for row in line_rows], paragraph_ids=[row.id for row in paragraph_rows])


# --- 읽기 (화면 꼴) ---


@dataclass(frozen=True)
class LineView:
    id: int
    paragraph_id: int
    order_index: int
    part: str
    kind: str
    lang: str
    text: str
    number: str | None
    number_hidden_len: int
    hidden: bool
    is_head: bool  # 문단의 대표 줄 — 화면은 문단 행에 그리고 펼친 줄에서 뺀다(원칙 1)
    is_ref: bool
    block_seq: int
    xml_path: str
    table_index: int | None
    row_index: int | None
    col_index: int | None
    icon_tokens: list[dict[str, Any]]
    edited: bool  # 나누거나 붙인 줄
    noise_kind: str | None = None  # toc | front | history — 줄 손질 판정만 읽는다(응답에 싣지 않는다)
    is_content: bool = False  # 배정 대상 내용 줄(paragraphs.is_content_line — 그 줄 문단이 오브젝트인지까지 본 값)
    marker: str = ""  # 줄 머리 표지 "1)"(paragraphs.read_line_marker) — 칩 · Excel 줄 Step No.가 같은 값을 쓴다


@dataclass(frozen=True)
class ParagraphView:
    id: int
    document_id: int
    order_index: int
    level: int
    label: str
    label_kind: str
    title: str  # 대표 줄 글에서 번호를 뺀 것(paragraphs.build_paragraph_title)
    head_line_id: int | None
    hidden: bool  # 줄이 모두 숨었다 — 화면 · 진행 수 · Excel · 추천 · Batch에서 빠진다
    order_break: bool  # 번호 튐 ⚠(paragraphs.find_label_breaks)
    n_lines: int  # 보이는 줄 수(대표 줄 포함)
    n_hidden: int  # 숨은 줄 수
    order_break_from: str = ""  # 번호 튐이면 바로 앞에 나온 번호(⚠ 툴팁 "2.2 → 1.4"), 아니면 ""
    name: str = ""  # 오브젝트(표 · 그림)의 이름 "Table 1" — 그 밖의 문단은 ""


@dataclass(frozen=True)
class DocumentParagraphs:
    document_id: int
    side: str
    paragraphs: list[ParagraphView]
    lines: list[LineView]


_VIEW_COLUMNS = (
    DocLine.id, DocLine.document_id, DocLine.paragraph_id, DocLine.order_index, DocLine.part, DocLine.kind, DocLine.lang,
    DocLine.text, DocLine.number, DocLine.number_hidden_len, DocLine.hidden, DocLine.is_ref, DocLine.block_seq,
    DocLine.xml_path, DocLine.table_index, DocLine.row_index, DocLine.col_index, DocLine.icon_tokens, DocLine.edited_from,
    DocLine.noise_kind, DocLine.number_source,
)


def read_row_title(label: str, label_kind: str, name: str, head: HeadLine | None) -> str:
    """문단 행 글 — 보통 문단은 대표 줄 글에서 번호를 뺀 것, 오브젝트는 대표 줄인 캡션(pick_row_head_line — 보이는 것 먼저), 없으면 이름."""
    if is_object_kind(label_kind):
        return head.text if head is not None else name
    return build_paragraph_title(head, label) if head is not None else ""


def build_document_view(document_id: int, side: str, paragraph_rows: Sequence[Any], line_rows: Sequence[Any]) -> DocumentParagraphs:
    """한 문서의 문단 · 줄 행(차례대로) → 화면 꼴. 대표 줄 · 제목 · 숨김 · 번호 튐을 여기서 셈한다(저장하지 않는다)."""
    members: dict[int, list[Any]] = {row.id: [] for row in paragraph_rows}
    for line in line_rows:
        members[line.paragraph_id].append(line)
    breaks = find_label_breaks(paragraph_rows)
    kind_of = {row.id: row.label_kind for row in paragraph_rows}
    heads: dict[int, int | None] = {}
    paragraphs = []
    for index, row in enumerate(paragraph_rows):
        lines = members[row.id]
        head = pick_row_head_line(row.label_kind, lines)
        heads[row.id] = head.id if head is not None else None
        paragraphs.append(ParagraphView(
            id=row.id, document_id=document_id, order_index=row.order_index, level=row.level, label=row.label,
            label_kind=row.label_kind, title=read_row_title(row.label, row.label_kind, row.name, head),
            head_line_id=heads[row.id], hidden=all(line.hidden for line in lines), order_break=index in breaks,
            n_lines=sum(1 for line in lines if not line.hidden), n_hidden=sum(1 for line in lines if line.hidden),
            order_break_from=breaks.get(index, ""), name=row.name,
        ))
    views = [
        LineView(
            id=line.id, paragraph_id=line.paragraph_id, order_index=line.order_index, part=line.part, kind=line.kind,
            lang=line.lang, text=line.text, number=line.number, number_hidden_len=line.number_hidden_len, hidden=line.hidden,
            is_head=heads.get(line.paragraph_id) == line.id, is_ref=line.is_ref, block_seq=line.block_seq,
            xml_path=line.xml_path, table_index=line.table_index, row_index=line.row_index, col_index=line.col_index,
            icon_tokens=list(line.icon_tokens or ()), edited=bool(line.edited_from), noise_kind=line.noise_kind,
            is_content=is_content_line(line, object_paragraph=is_object_kind(kind_of[line.paragraph_id])),
            marker=read_line_marker(line.text, line.number if line.number_source == NUMBER_AUTO else None),
        )
        for line in line_rows
    ]
    return DocumentParagraphs(document_id=document_id, side=side, paragraphs=paragraphs, lines=views)


LINE_PARAGRAPH_CHUNK = 1000  # 한 IN 질의에 늘어놓는 줄 id 수 — 질의 매개변수 상한(sqlite · postgres) 아래로 나눠 묻는다


@dataclass(frozen=True)
class LinePlace:
    """To-be 줄의 지금 자리 — 문단과 문서 안 차례(줄 묶음을 문서 차례로 놓는다, row_groups.LinePlace)."""

    paragraph_id: int
    order: int


async def load_line_places(session: AsyncSession, line_ids: Iterable[int]) -> dict[int, LinePlace]:
    """To-be 줄 → 그 줄의 지금 자리 — 줄 대상 매핑 행에는 문단이 없어(줄 단위 매핑 설계 §5.2) 읽는 쪽이 이것으로 채운다. 없는 줄은 빠진다."""
    wanted = sorted(set(line_ids))
    found: dict[int, LinePlace] = {}
    for start in range(0, len(wanted), LINE_PARAGRAPH_CHUNK):
        found.update(
            (row.id, LinePlace(paragraph_id=row.paragraph_id, order=row.order_index))
            for row in await session.execute(
                select(DocLine.id, DocLine.paragraph_id, DocLine.order_index).where(DocLine.id.in_(wanted[start:start + LINE_PARAGRAPH_CHUNK]))
            )
        )
    return found


async def load_line_paragraphs(session: AsyncSession, line_ids: Iterable[int]) -> dict[int, int]:
    """To-be 줄 → 그 줄의 지금 문단(load_line_places의 문단만)."""
    return {line_id: place.paragraph_id for line_id, place in (await load_line_places(session, line_ids)).items()}


async def load_side(
    session: AsyncSession, bundle_id: int, side: str, document_ids: Collection[int] | None = None,
) -> list[DocumentParagraphs]:
    """한 쪽의 읽은 문서마다 문단 · 줄 전부(올린 차례) — 두 쪽 같은 꼴이다. document_ids를 주면 그 문서들만."""
    query = (
        select(Document.id, Document.side)
        .where(Document.bundle_id == bundle_id, Document.side == side, Document.status == READY_STATUS)
        .order_by(Document.id)
    )
    if document_ids is not None:
        query = query.where(Document.id.in_(list(document_ids)))
    documents = list(await session.execute(query))
    document_ids = [row.id for row in documents]
    if not document_ids:
        return []
    for _ in range(READ_TRIES):
        paragraphs, lines = await _read_side_rows(session, document_ids)
        if all(has_line_parents(paragraphs[document_id], lines[document_id]) for document_id in document_ids):
            return [build_document_view(row.id, row.side, paragraphs[row.id], lines[row.id]) for row in documents]
    raise RuntimeError(f"paragraph rows kept changing while reading bundle {bundle_id} side {side}")


READ_TRIES = 3  # 문단 · 줄을 따로 읽는 사이 다른 쓰기가 커밋되면 둘이 어긋난다 — 그때만 다시 읽는다(쓰기는 묶음 잠금 아래 하나씩이라 셋이면 넉넉하다)


def has_line_parents(paragraph_rows: Sequence[Any], line_rows: Sequence[Any]) -> bool:
    """줄마다 그 문단이 함께 읽혔는가 — 아니면 두 읽기 사이에 문단 조작이 커밋된 것이다(새 문단의 줄만 보임 → 다시 읽는다)."""
    known = {row.id for row in paragraph_rows}
    return all(line.paragraph_id in known for line in line_rows)


async def _read_side_rows(session: AsyncSession, document_ids: Sequence[int]) -> tuple[dict[int, list[Any]], dict[int, list[Any]]]:
    """문서들의 문단 행 · 줄 행(문서마다 차례대로) — 두 번의 SELECT라 서로 어긋날 수 있다(load_side가 has_line_parents로 본다)."""
    paragraphs: dict[int, list[Any]] = {document_id: [] for document_id in document_ids}
    for row in await session.execute(
        select(DocParagraph.id, DocParagraph.document_id, DocParagraph.order_index, DocParagraph.level, DocParagraph.label,
               DocParagraph.label_kind, DocParagraph.name)
        .where(DocParagraph.document_id.in_(list(document_ids))).order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
    ):
        paragraphs[row.document_id].append(row)
    lines: dict[int, list[Any]] = {document_id: [] for document_id in document_ids}
    for row in await session.execute(
        select(*_VIEW_COLUMNS)
        .where(DocLine.document_id.in_(list(document_ids))).order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    ):
        lines[row.document_id].append(row)
    return paragraphs, lines


# --- 읽기 API (GET /bundles/{id}/paragraphs · 줄의 문장 자리) ---


class RowCellOut(BaseModel):
    col: int  # 격자 열(원문 칸의 col_index) — 두 언어 표의 행 줄은 제 언어 칸과 언어 없는 칸만 품어 열이 빌 수 있다
    text: str


class LineObjectOut(BaseModel):
    """이 줄의 New paragraph here가 오브젝트 만들기가 될 때 — 판정은 paragraph_edit.find_object_range(쓰기와 같은 함수)."""

    kind: str  # table | figure
    can_make: bool
    refusal: str | None = None  # 못 만드는 사유(rule.object_not_allowed.<사유>)
    # 내용 줄이 아니어도 고를 수 있다(줄 단위 매핑 설계 L-objline, paragraph_edit.can_pick_line — 숨은 줄은 아니다). 줄마다 칸을 따로 두지 않는
    # 까닭: 최악 문서(8천 줄) 응답이 5MiB 예산을 넘는다(test_paragraphs_scale). 화면의 고를 수 있는 줄 = is_content 또는 이 값
    can_pick: bool = False


class LineOut(BaseModel):
    id: int
    paragraph_id: int
    order_index: int
    part: str  # body | header | footer | footnote | endnote | textbox
    kind: str  # heading | sentence | cell | figure | caption | table
    lang: str  # ko | en | neutral
    text: str
    number: str | None
    number_hidden_len: int  # 글 앞에서 번호가 차지한 글자 수 — 화면은 번호를 따로 그린다
    hidden: bool
    is_head: bool  # 문단의 대표 줄 — 문단 행에 그리고 펼친 줄에서 뺀다
    is_ref: bool
    block_seq: int
    xml_path: str  # 원본 보기의 칠할 자리
    table_index: int | None
    row_index: int | None
    col_index: int | None
    icon_tokens: list[dict[str, Any]]  # {at, md5, name|null} — 이름은 서버가 고른다(묶음 > 사전 — icon_dictionary.load_icon_names)
    edited: bool  # 나누거나 붙인 줄
    cells: list[RowCellOut] | None = None  # 행 줄(Rows로 읽은 표의 한 행)만 — 칸마다 글. 화면은 " | "를 자르지 않고 이 값으로 격자에 그린다
    # 줄 메뉴(그 줄 하나로 보내는 조작)를 켤지 — 판정은 서버 한 곳(paragraph_edit.fill_menu_verdicts), 화면은 셈하지 않는다
    can_start: bool = False
    can_attach_up: bool = False
    can_send_down: bool = False
    can_split: bool = False  # 나누기… — 글 줄이고 목차 · 이력 · 행 줄이 아니다(paragraph_edit.read_line_edit_refusal)
    can_join: bool = False  # 다음 줄과 붙이기 — 같은 문단 안에 붙일 이웃이 있다(paragraph_edit.read_join_refusal)
    # 배정 대상 내용 줄인가 — 서버 판정 하나(paragraphs.is_content_line, 오브젝트 문단이면 캡션 · 자리 줄도). 화면은 사본을 두지 않는다(G15)
    is_content: bool = False
    marker: str = ""  # 줄 머리 표지 "1)" · "(a)" · "①"(paragraphs.read_line_marker), 없으면 "" — 화면 칩 · 받은 표시가 이것만 쓴다(G15)
    # 표 · 그림 오브젝트 시작점(상자 표의 표 자리 줄 · 상자 밖 그림 · 그 캡션)만 — 아니면 null(그때 New paragraph here는 can_start). 칸 셋을 줄마다
    # 펼쳐 싣지 않는 까닭: 최악 문서(8천 줄) 응답이 5MiB 예산을 넘는다(test_paragraphs_scale)
    object: LineObjectOut | None = None
    noise_kind: str | None = Field(default=None, exclude=True)  # 판정 재료 — 응답에는 없다


class ParagraphCountsOut(BaseModel):
    lines: int  # 보이는 줄 수(대표 줄 포함)
    hidden_lines: int


class KeptByBelowOut(BaseModel):
    """아래 문단 때문에 남은 다른 언어 제목 — 판정은 paragraphs.find_kept_titles 하나, 화면은 줄 끝 표시 · 툴팁만 그린다."""

    labels: list[str]  # 출력 언어 줄이 보이는 아래 문단 번호(앞에서 셋, 번호 없는 문단은 뺀다)
    more: bool  # 셋보다 많다 — 툴팁 끝 "…"


class ParagraphOut(BaseModel):
    id: int
    order_index: int
    level: int
    label: str
    label_kind: str  # clause | chapter | step | letter | front_number | appendix | title | none | table | figure(오브젝트)
    name: str = ""  # 오브젝트의 이름("Table 1") — 그 밖의 문단은 ""
    title: str  # 대표 줄 글에서 번호를 뺀 것
    head_line_id: int | None
    hidden: bool  # 줄이 모두 숨었다 — 진행 수 · Excel · 추천 · Batch에서 빠진다
    order_break: bool  # 번호 튐 ⚠
    order_break_from: str = ""  # 번호 튐이면 바로 앞에 나온 번호(⚠ 툴팁 "2.2 → 1.4"), 아니면 ""
    kept_by_below: KeptByBelowOut | None = None  # 아래 문단 때문에 남은 제목(영어 묶음의 한국어 제목만 — find_kept_titles), 아니면 null
    counts: ParagraphCountsOut
    # 문단 행 메뉴(대표 줄로 보내는 조작)를 켤지 — 판정은 서버 한 곳(paragraph_edit.fill_menu_verdicts), 화면은 셈하지 않는다
    can_attach_up: bool = False
    can_send_down: bool = False
    can_start: bool = False
    can_release: bool = False  # Back into the paragraph — 오브젝트 문단만
    can_rename: bool = False  # Rename… — 오브젝트 문단만
    can_name: bool = False  # 번호 자리에서 이름 넣기(L-name) — 오브젝트 · 번호 없는 문단(paragraph_edit.can_name_paragraph)


class TableOut(BaseModel):
    """표 하나를 읽는 방식(line_tables) — 화면의 Read table as… 항목과 표 줄 짚기(원본의 그 표로)가 읽는다."""

    index: int  # 추출 안 표 순번 — 줄의 table_index
    parent_index: int | None
    n_rows: int
    n_cols: int
    read_as: str  # paragraphs | rows | heading
    read_as_auto: str  # 처음 자동 값 — 고를 수 있는 방식의 기준(띠 표면 heading ↔ paragraphs, 아니면 paragraphs ↔ rows)
    is_frame: bool  # WI 틀 표 — 표 읽기 메뉴가 없다
    xml_path: str  # 원본의 그 표 자리(마지막 추출의 doc_tables) — 모르면 ""
    head_line_id: int | None = None  # 표의 손잡이 줄(find_table_head_lines) — Read table as… · 표 짚기가 이 줄에 선다. 보이는 줄이 없으면 None
    # 이 표의 줄이 그려질 상자 표(자기 · 바깥 표의 index) — 뼈대 표(문단을 넘거나 여는 표 · WI 틀)의 줄이면 None, 화면은 보통 줄로 그린다.
    # 문단에 따라 바뀌어 paragraph_edit.fill_menu_verdicts가 줄 object와 같은 재료(ObjectContext)로 채운다(grid도)
    box_index: int | None = None
    grid: bool = False  # 칸 격자로 그릴 수 있나(is_grid_table) — 아니면 화면은 상자 안에 줄 목록으로 그린다
    has_merged: bool = Field(default=False, exclude=True)  # 병합 칸이 있다 — grid의 재료, 응답에는 없다


class SideDocumentOut(BaseModel):
    id: int
    side: str
    doc_no: str
    title: str
    paragraphs: list[ParagraphOut]
    lines: list[LineOut]  # 문서의 줄 전부(숨은 줄 포함, 문서 차례) — 찾기는 화면이 한다
    tables: list[TableOut] = []  # 문서의 표(표 순번 차례)


class ParagraphsOut(BaseModel):
    revision: int
    documents: list[SideDocumentOut]  # 그 쪽의 읽은 문서, 올린 차례


def _build_paragraph_out(view: ParagraphView, kept: KeptTitle | None) -> ParagraphOut:
    return ParagraphOut(
        id=view.id, order_index=view.order_index, level=view.level, label=view.label, label_kind=view.label_kind, name=view.name,
        title=view.title, head_line_id=view.head_line_id, hidden=view.hidden, order_break=view.order_break,
        order_break_from=view.order_break_from, counts=ParagraphCountsOut(lines=view.n_lines, hidden_lines=view.n_hidden),
        kept_by_below=None if kept is None else KeptByBelowOut(labels=list(kept.labels), more=kept.has_more),
    )


def _select_latest_extractions(document_ids: Sequence[int]) -> Any:  # noqa: ANN401 -- SQLAlchemy subquery
    return (
        select(Extraction.document_id, func.max(Extraction.id).label("extraction_id"))
        .where(Extraction.document_id.in_(document_ids)).group_by(Extraction.document_id).subquery()
    )


async def load_side_tables(session: AsyncSession, document_ids: Sequence[int]) -> dict[int, list[TableOut]]:
    """문서마다 표 읽기 값 · 원본 자리 · 병합 칸 — 자리 · 병합 칸은 문서의 마지막 추출의 doc_tables · blocks(같은 table_index)."""
    if not document_ids:
        return {}
    latest = _select_latest_extractions(document_ids)
    merged: set[tuple[int, int]] = {
        (row.document_id, row.table_index)
        for row in await session.execute(
            select(latest.c.document_id, DocTable.table_index).distinct()
            .join(latest, DocTable.extraction_id == latest.c.extraction_id)
            .join(Block, Block.table_id == DocTable.id)
            .where((Block.grid_span > 1) | (Block.row_span > 1))
        )
    }
    paths: dict[tuple[int, int], str] = {
        (row.document_id, row.table_index): row.xml_path
        for row in await session.execute(
            select(latest.c.document_id, DocTable.table_index, DocTable.xml_path)
            .join(latest, DocTable.extraction_id == latest.c.extraction_id)
        )
    }
    tables: dict[int, list[TableOut]] = {}
    for row in await session.scalars(
        select(LineTable).where(LineTable.document_id.in_(document_ids)).order_by(LineTable.document_id, LineTable.table_index)
    ):
        tables.setdefault(row.document_id, []).append(TableOut(
            index=row.table_index, parent_index=row.parent_index, n_rows=row.n_rows, n_cols=row.n_cols, read_as=row.read_as,
            read_as_auto=row.read_as_auto, is_frame=row.is_frame, xml_path=paths.get((row.document_id, row.table_index), ""),
            has_merged=(row.document_id, row.table_index) in merged,
        ))
    return tables


def is_grid_table(table: TableOut, tables: Sequence[TableOut]) -> bool:
    """표를 칸 격자로 그릴 수 있나 — 자기가 상자 표(box_index) · 안쪽 표 없음 · 띠 표(heading 읽기) 아님 · 병합 칸 없음.
    아니면 화면은 상자 안에 줄 목록으로 그린다(설계 2026-12-10 표 · 그림 오브젝트 T-range). 화면은 이 값만 읽는다(G15)."""
    return (
        table.box_index == table.index and table.read_as != "heading" and not table.has_merged
        and not any(other.parent_index == table.index for other in tables)
    )


def is_row_line(line: LineView) -> bool:
    """Rows로 읽은 표의 행 줄 — 칸 줄을 한 행으로 이은 줄(asis_lines._join_row: kind cell, 행은 있고 열은 없다)."""
    return line.kind == "cell" and line.table_index is not None and line.row_index is not None and line.col_index is None


def build_row_cells(spans: Sequence[Sequence[int]], blocks: dict[int, tuple[int | None, str]]) -> list[RowCellOut]:
    """행 줄의 범위 → 칸마다 글. 범위는 칸 차례로 이어져 있어 같은 열의 범위를 띄어쓰기 하나로 잇는다(줄 글 짓기 segment.build_unit_text와
    같은 이음). 모르는 블록(추출이 바뀐 낡은 범위)은 건너뛴다."""
    cells: list[RowCellOut] = []
    for seq, start, end in to_spans(spans):
        found = blocks.get(seq)
        if found is None or found[0] is None:
            continue
        col, text = found[0], found[1][start:end]
        if cells and cells[-1].col == col:
            cells[-1] = RowCellOut(col=col, text=f"{cells[-1].text} {text}")
        else:
            cells.append(RowCellOut(col=col, text=text))
    return cells


async def load_row_cells(session: AsyncSession, views: Sequence[DocumentParagraphs]) -> dict[int, list[RowCellOut]]:
    """행 줄마다 칸 글(줄 id → 칸 목록) — 범위가 가리키는 마지막 추출의 칸 블록 글을 열로 나눈다. 행 줄이 없으면 묻지 않는다."""
    row_ids = {line.id: view.document_id for view in views for line in view.lines if is_row_line(line)}
    if not row_ids:
        return {}
    spans_of = {
        row.id: row.spans or [] for row in await session.execute(select(DocLine.id, DocLine.spans).where(DocLine.id.in_(row_ids)))
    }
    latest = _select_latest_extractions(sorted(set(row_ids.values())))
    seqs = {span[0] for spans in spans_of.values() for span in spans}
    blocks: dict[tuple[int, int], tuple[int | None, str]] = {
        (row.document_id, row.seq): (row.col_index, row.text)
        for row in await session.execute(
            select(latest.c.document_id, Block.seq, Block.col_index, Block.text)
            .join(latest, Block.extraction_id == latest.c.extraction_id).where(Block.seq.in_(seqs))
        )
    }
    return {
        line_id: build_row_cells(
            spans_of.get(line_id, []),
            {seq: value for (document_id, seq), value in blocks.items() if document_id == row_ids[line_id]},
        )
        for line_id in row_ids
    }


def find_table_head_lines(lines: Sequence[LineView]) -> dict[int, int]:
    """표마다 손잡이 줄 — 문서 차례로 그 표의 첫 보이는 줄. 표 자리 줄(kind table, 글 없음)은 숨어 있어 건너뛴다(숨은 줄은 손잡이가 아니다).
    화면은 이 값만 읽는다(G15 — 표 첫 줄을 화면이 세지 않는다)."""
    heads: dict[int, int] = {}
    for line in lines:
        if line.table_index is not None and not line.hidden and line.table_index not in heads:
            heads[line.table_index] = line.id
    return heads


def _attach_table_heads(tables: list[TableOut], lines: Sequence[LineView]) -> list[TableOut]:
    heads = find_table_head_lines(lines)
    return [table.model_copy(update={"head_line_id": heads.get(table.index)}) for table in tables]


async def load_bundle_paragraphs(session: AsyncSession, bundle: Bundle, side: str) -> ParagraphsOut:
    """한 쪽의 읽은 문서마다 문단 · 줄 전부 — As-is · To-be 같은 꼴(한 문단 모델 §7)."""
    views = await load_side(session, bundle.id, side)
    documents = {
        row.id: row
        for row in await session.execute(
            select(Document.id, Document.doc_no, Document.title).where(Document.id.in_([view.document_id for view in views]))
        )
    } if views else {}
    tables_of = await load_side_tables(session, [view.document_id for view in views])
    cells_of = await load_row_cells(session, views)
    # 아이콘 이름은 읽을 때마다 붙인다 — 아이콘 판에서 이름을 바꾸면 다음 읽기가 새 이름을 싣는다(저장된 줄은 날 토큰 그대로)
    has_tokens = any(line.icon_tokens for view in views for line in view.lines)
    names = await load_icon_names(session, bundle.id) if has_tokens else {}
    kept_of = {view.document_id: find_kept_titles(view.paragraphs, view.lines, bundle.output_lang) for view in views}
    return ParagraphsOut(
        revision=bundle.revision,
        documents=[
            SideDocumentOut(
                id=view.document_id, side=view.side, doc_no=documents[view.document_id].doc_no,
                title=documents[view.document_id].title, paragraphs=[_build_paragraph_out(item, kept_of[view.document_id].get(item.id)) for item in view.paragraphs],
                lines=[
                    LineOut(**{
                        **asdict(line), "icon_tokens": name_tokens(line.icon_tokens, names), "cells": cells_of.get(line.id),
                    })
                    for line in view.lines
                ],
                tables=_attach_table_heads(tables_of.get(view.document_id, []), view.lines),
            )
            for view in views
        ],
    )


async def load_sentence_cuts(session: AsyncSession, bundle: Bundle, line_id: int) -> list[int]:
    """문장마다 나누기의 자리 — 나누기 창을 열 때만 읽는다(줄 목록에 늘 싣지 않는다). 나눌 수 없는 줄(그림 · 표 자리 · 목차 · 이력 ·
    1장 앞 줄 · 행 줄)은 빈 목록. 이 묶음의 읽은 문서 줄이 아니면 404 line_not_found(두 쪽 같다)."""
    line = (await session.execute(
        select(DocLine.kind, DocLine.text, DocLine.spans, DocLine.noise_kind, DocLine.document_id)
        .join(Document, Document.id == DocLine.document_id)
        .where(DocLine.id == line_id, Document.bundle_id == bundle.id, Document.status == READY_STATUS)
    )).first()
    if line is None:
        raise_rule(404, "line_not_found", line_ids=[line_id])
    if line.kind not in CONTENT_KINDS or line.noise_kind is not None:
        return []
    spans = to_spans(line.spans)
    extraction_id = await session.scalar(
        select(Extraction.id).where(Extraction.document_id == line.document_id).order_by(Extraction.id.desc()).limit(1)
    )
    texts = dict((await session.execute(
        select(Block.seq, Block.text).where(Block.extraction_id == extraction_id, Block.seq.in_({span[0] for span in spans}))
    )).tuples().all())
    if build_unit_text(spans, texts) != line.text:
        return []  # 행 줄(Rows 표) — 블록 범위로 자를 수 없다
    return find_sentence_cuts(spans, texts)


# --- 불변식 점검 ---


async def find_broken_paragraphs(session: AsyncSession, document_ids: Collection[int] | None = None) -> list[int]:
    """문단 불변식(§4.1)을 어긴 문서 — 줄 차례로 문단이 한 번 바뀌면 되돌아오지 않고(이어진 구간), 문단 차례와 줄 차례가 같으며, 빈
    문단이 없다. test_invariants와 조작 시험이 부른다."""
    line_query = select(DocLine.document_id, DocLine.paragraph_id).order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    paragraph_query = select(DocParagraph.document_id, DocParagraph.id).order_by(
        DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id
    )
    if document_ids is not None:
        line_query = line_query.where(DocLine.document_id.in_(list(document_ids)))
        paragraph_query = paragraph_query.where(DocParagraph.document_id.in_(list(document_ids)))
    runs: dict[int, list[int]] = {}
    for document_id, paragraph_id in await session.execute(line_query):
        run = runs.setdefault(document_id, [])
        if not run or run[-1] != paragraph_id:
            run.append(paragraph_id)
    ordered: dict[int, list[int]] = {}
    for document_id, paragraph_id in await session.execute(paragraph_query):
        ordered.setdefault(document_id, []).append(paragraph_id)
    # 줄 차례로 본 문단 구간이 문단 차례 그대로면 — 되돌아온 문단(구간 둘)도, 빈 문단(구간 없음)도, 차례 어긋남도 없다
    return sorted(
        document_id for document_id in set(runs) | set(ordered) if runs.get(document_id, []) != ordered.get(document_id, [])
    )
