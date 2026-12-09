"""정답표 씨앗(N13-R1 · R3 · R5 · R6) — 씨앗 묶음 목록 · 만들기 · 지우기, 정답표 미리보기 · 가져오기. 커밋은 라우터가 한다.

씨앗 묶음은 보통 묶음과 같은 꼴이다(bundles.create_bundle, is_seed) — 문서 화면 · 배정 화면이 그대로 열리고 예시(N12)와 점검이 같은 길을
탄다. 가져오기는 정답표 줄을 As-is 줄 · To-be 마디로 맞춰(import_answer_rows) 매핑 저장 길을 한 번 부른다(mappings.apply_mapping_ops —
origin = seed, 되돌리기 한 번, 예시 새로 고침이 같은 트랜잭션). 정답표 파일은 저장하지 않는다 — 미리보기와 가져오기는 화면이 고를 때 읽어 둔
같은 바이트를 두 번 보내고, 기록(seed_imports)에는 이름 · sha256 · 고른 열 · 줄 수만 남는다. 정답표 글은 로그에 남기지 않는다.
"""

import asyncio
import hashlib
import zipfile
from collections import Counter
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field
from io import BytesIO
from typing import Annotated, Literal

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string, get_column_letter
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.routers.admin import KstDatetime
from app.sop.asis_groups import build_group_key, is_content_line
from app.sop.bundles import create_bundle, load_bundle_counts
from app.sop.constants import (
    ASIS_SIDE,
    ORIGIN_SEED,
    SEED_LINE_LABEL_MAX,
    SOURCE_DOCUMENT,
    SOURCE_GROUP,
    SOURCE_LINE,
    TARGET_DELETED,
    TARGET_NA,
    TARGET_NODE,
    TOBE_SIDE,
)
from app.routers.bundles import MAX_JUSTIFICATION_CHARS  # 묶음 사유 상한(2,000자) — 묶음 사유(Info 시트)에는 글이 온전히 남는다
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.identity_text import normalize_identity
from app.sop.mapping_rules import SourceKey
from app.sop.mappings import (
    MAX_EXTRA_CHARS,
    MAX_SUMMARY_CHARS,
    MAX_TARGETS,
    SeedRowIn,
    SeedWriteOp,
    apply_mapping_ops,
    list_seed_clears,
)
from app.sop.membership import lock_bundle
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Mapping, MappingExample, SeedImport, TobeNode
from app.sop.tobe_live import select_live_nodes
from app.sop.numbering import get_content_start
from app.sop.paragraph_excel import MAX_EXCEL_BYTES, ExcelUnreadableError, check_excel_zip, read_cell_text
from app.sop.recommend import ParentView, find_answer_section
from app.sop.schemas import NO_NUL
from app.sop.section_rank import SectionEntry, SectionIndex, build_section_index, normalize_score_text, score_sections
from app.sop.seed_sheet import (
    HEAD_SCAN_ROWS,
    PREVIEW_ROWS,
    REQUIRED_ROLES,
    ROLES,
    STEP_DELETED,
    STEP_NA,
    STEP_UNPARSED,
    AnswerRow,
    SheetLayout,
    StepRef,
    detect_sheet_layout,
    extract_doc_no,
    is_deleted_word,
    is_na_word,
    list_layout_issues,
    pair_fragments,
    parse_step_fragment,
    read_answer_rows,
)
from app.sop.unchanged_rules import OVERRIDE_CHANGED

# 정답표 줄 ↔ As-is 줄의 글자 3-gram 코사인 하한(0~1) — 같은 글(normalize_identity)이 없을 때만 본다. 합성 정답표로 정한 값이라 실제
# 가져오기 결과(줄 못 찾음 수)를 보고 다시 정한다. 씨앗 가져오기에만 쓰고 사람이 보는 추천과는 무관하다. 내리면 엉뚱한 줄에 붙는다
SEED_MATCH_MIN = 0.5
MAX_SHEET_ROWS = 100_000  # 첫 시트에서 읽는 줄 수 상한 — 실사례 가장 큰 정답표가 약 7천 줄
MAX_SHEET_COLUMNS = 40  # 읽는 열 수 상한 — 네 꼴은 12열 안쪽
MAX_UNMATCHED_ROWS = 200  # 응답에 싣는 못 맞춘 줄 수(N13-R7 위 200개)
UNMATCHED_VALUE_CHARS = 80  # 못 맞춘 줄의 값 앞 글자 수 — 응답으로만 보이고 저장하지 않는다
MAX_IMPORT_HISTORY = 5  # 씨앗 목록에 싣는 가져오기 기록 수(최근 것부터)
READY_STATUS = "ready"
LEVEL_CHAPTER = "chapter"
LEVEL_LINE = "line"
REASON_DOC, REASON_ASIS, REASON_TOBE = "doc", "asis", "tobe"

ColumnLetter = Annotated[str, StringConstraints(pattern=r"^[A-Z]{1,2}$")]
SeedTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200), NO_NUL]


# --- 요청 · 응답 ---


class SeedCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: SeedTitle
    output_lang: Literal["ko", "en"]


class LayoutIn(BaseModel):
    """가져오기 때 사람이 확인한 열 — 미리보기가 준 layout을 고쳐 보낸다."""

    model_config = ConfigDict(extra="forbid")

    header_row: Annotated[int, Field(ge=1, le=HEAD_SCAN_ROWS)]
    columns: dict[Literal[ROLES], ColumnLetter]  # type: ignore[valid-type]  # 역할 이름은 seed_sheet.ROLES 하나
    step_more: Annotated[list[ColumnLetter], Field(max_length=2)] = []


class LayoutOut(BaseModel):
    header_row: int | None
    columns: dict[str, str]
    step_more: list[str]


class PreviewRowOut(BaseModel):
    row: int
    cells: dict[str, str]  # 열 글자 → 칸 글 — 화면이 고른 열로 역할 값을 보인다


class SheetPreviewOut(BaseModel):
    file_name: str
    sha256: str
    layout: LayoutOut
    headers: dict[str, str]  # 머리 줄의 열 글자 → 머리 글(역할 Select 보기)
    preview: list[PreviewRowOut]
    issues: list[str]
    required_roles: list[str]  # 열이 꼭 있어야 하는 역할(REQUIRED_ROLES) — 화면이 고른 열로 경고를 다시 셀 때 쓴다
    n_rows: int  # 지금 고른 열로 읽은 자료 줄 수


class SeedImportOut(BaseModel):
    id: int
    file_name: str
    sha256: str
    layout: dict[str, object]
    rows: int
    matched: int
    deleted: int
    na: int
    unmatched_doc: int
    unmatched_asis: int
    unmatched_tobe: int
    relaxed: int
    imported_by: str
    imported_at: KstDatetime


class UnmatchedRowOut(BaseModel):
    row: int
    reason: Literal["doc", "asis", "tobe"]
    value: str  # 그 칸 글 앞 UNMATCHED_VALUE_CHARS자 — 응답으로만


class SeedImportResultOut(BaseModel):
    record: SeedImportOut
    unmatched: list[UnmatchedRowOut]  # 위 MAX_UNMATCHED_ROWS개
    kept_human_groups: int  # 사람이 고쳐(사람 행 · 사람이 지움) 씨앗을 쓰지 않은 번호 묶음 수
    revision: int


class SeedBundleOut(BaseModel):
    id: int
    code: str
    title: str
    output_lang: str
    revision: int
    n_asis_docs: int
    n_tobe_docs: int
    n_examples: int
    n_mappings: int  # 지우기 확인 창이 보이는 수 — 묶음째 지우면 함께 지워진다
    imports: list[SeedImportOut]  # 최근 것부터 MAX_IMPORT_HISTORY개
    updated_at: KstDatetime


class SeedListOut(BaseModel):
    seeds: list[SeedBundleOut]


# --- 씨앗 묶음 (N13-R1) ---


def _build_import_out(record: SeedImport) -> SeedImportOut:
    return SeedImportOut(
        id=record.id, file_name=record.file_name, sha256=record.sha256, layout=record.layout, rows=record.rows,
        matched=record.matched, deleted=record.deleted, na=record.na, unmatched_doc=record.unmatched_doc,
        unmatched_asis=record.unmatched_asis, unmatched_tobe=record.unmatched_tobe, relaxed=record.relaxed,
        imported_by=record.imported_by, imported_at=record.imported_at,
    )


async def list_seed_bundles(session: AsyncSession) -> SeedListOut:
    """씨앗 묶음 전부(최근에 고친 것부터) — 문서 수 · 예시 수 · 최근 가져오기 기록."""
    bundles = list(await session.scalars(
        select(Bundle).where(Bundle.is_seed.is_(True)).order_by(Bundle.updated_at.desc(), Bundle.id.desc())
    ))
    ids = [bundle.id for bundle in bundles]
    counts = await load_bundle_counts(session, ids)
    examples = dict((await session.execute(
        select(MappingExample.bundle_id, func.count()).where(MappingExample.bundle_id.in_(ids)).group_by(MappingExample.bundle_id)
    )).tuples().all()) if ids else {}
    mappings = dict((await session.execute(
        select(Mapping.bundle_id, func.count()).where(Mapping.bundle_id.in_(ids)).group_by(Mapping.bundle_id)
    )).tuples().all()) if ids else {}
    imports: dict[int, list[SeedImport]] = {}
    if ids:
        for record in await session.scalars(
            select(SeedImport).where(SeedImport.bundle_id.in_(ids)).order_by(SeedImport.id.desc())
        ):
            found = imports.setdefault(record.bundle_id, [])
            if len(found) < MAX_IMPORT_HISTORY:
                found.append(record)
    return SeedListOut(seeds=[
        SeedBundleOut(
            id=bundle.id, code=bundle.code, title=bundle.title, output_lang=bundle.output_lang, revision=bundle.revision,
            n_asis_docs=counts[bundle.id].n_asis_docs, n_tobe_docs=counts[bundle.id].n_tobe_docs,
            n_examples=examples.get(bundle.id, 0), n_mappings=mappings.get(bundle.id, 0),
            imports=[_build_import_out(record) for record in imports.get(bundle.id, [])], updated_at=bundle.updated_at,
        )
        for bundle in bundles
    ])


async def create_seed_bundle(session: AsyncSession, body: SeedCreateIn, *, actor: str) -> Bundle:
    """씨앗 묶음을 만든다 — 보통 묶음과 같은 길(만든 사람이 owner), is_seed만 참."""
    return await create_bundle(
        session, title=body.title, output_lang=body.output_lang, default_justification="", actor=actor, is_seed=True
    )


async def get_seed_bundle(session: AsyncSession, bundle_id: int) -> Bundle:
    """씨앗 묶음 — 없거나 보통 묶음이면 404 seed_not_found(관리 화면은 씨앗만 다룬다)."""
    bundle = await session.get(Bundle, bundle_id)
    if bundle is None or not bundle.is_seed:
        raise_rule(404, "seed_not_found")
    return bundle


async def delete_seed_bundle(session: AsyncSession, bundle_id: int, *, revision: int) -> None:
    """씨앗 묶음을 묶음째 지운다 — 문서 · 매핑 · 예시 · 가져오기 기록 · 점검 숫자는 DB의 ON DELETE CASCADE가 지운다."""
    bundle = await get_seed_bundle(session, bundle_id)
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    await session.delete(bundle)


# --- 정답표 파일 읽기 ---


def read_sheet_rows(data: bytes) -> list[tuple[object, ...]]:
    """정답표 첫 시트의 값(1행부터) — openpyxl에 넘기기 전에 문단 Excel 되받기와 같은 ZIP 안전 검사(check_excel_zip — xlsx의 풀린
    크기 상한 · 항목 수 · 압축 비율 · 경로)를 거친다. 읽지 못하면 ExcelUnreadableError. 순수 계산이라 스레드에서 부른다."""
    check_excel_zip(data)
    try:
        workbook = load_workbook(BytesIO(data), read_only=True, data_only=True)
    except (zipfile.BadZipFile, KeyError, ValueError, OSError) as error:
        raise ExcelUnreadableError("not_xlsx") from error
    try:
        if not workbook.worksheets:
            raise ExcelUnreadableError("not_xlsx")
        sheet = workbook.worksheets[0]
        return [tuple(values) for values in sheet.iter_rows(max_row=MAX_SHEET_ROWS, max_col=MAX_SHEET_COLUMNS, values_only=True)]
    finally:
        workbook.close()


async def load_sheet_rows(data: bytes) -> list[tuple[object, ...]]:
    """크기 상한 → 안전 검사 → 읽기. 거절은 too_large · unsafe_zip · drm_protected(문단 Excel 되받기와 같은 코드) · seed_sheet_unreadable."""
    if len(data) > MAX_EXCEL_BYTES:
        raise_rule(413, "too_large", max_bytes=MAX_EXCEL_BYTES)
    try:
        return await asyncio.to_thread(read_sheet_rows, data)
    except ExcelUnreadableError as error:
        if error.reason in ("unsafe_zip", "drm_protected"):
            raise_rule(422, error.reason)
        raise_rule(422, "seed_sheet_unreadable", reason=error.reason)


def _build_preview(rows: Sequence[Sequence[object]], layout: SheetLayout) -> list[PreviewRowOut]:
    """머리 다음의 빈 줄이 아닌 첫 PREVIEW_ROWS줄 — 머리 글이 있는 열만."""
    if layout.header_row is None:
        return []
    found = []
    for row_number, values in enumerate(rows, start=1):
        if row_number <= layout.header_row:
            continue
        cells = {
            get_column_letter(column): read_cell_text(values[column - 1])
            for column in layout.headers
            if column - 1 < len(values) and read_cell_text(values[column - 1])
        }
        if cells:
            found.append(PreviewRowOut(row=row_number, cells=cells))
        if len(found) >= PREVIEW_ROWS:
            break
    return found


def _build_layout_out(layout: SheetLayout) -> LayoutOut:
    data = layout.to_json()
    return LayoutOut(header_row=layout.header_row, columns=data["columns"], step_more=data["step_more"])  # type: ignore[arg-type]


async def preview_sheet(data: bytes, file_name: str) -> SheetPreviewOut:
    """정답표 미리보기(N13-R3) — 찾은 머리 줄과 역할 열, 첫 자료 줄들, 사람이 볼 것(issues). 아무것도 쓰지 않는다."""
    rows = await load_sheet_rows(data)
    layout = detect_sheet_layout(rows)
    return SheetPreviewOut(
        file_name=file_name, sha256=hashlib.sha256(data).hexdigest(), layout=_build_layout_out(layout),
        headers={get_column_letter(column): text for column, text in layout.headers.items()},
        preview=_build_preview(rows, layout), issues=list_layout_issues(layout), required_roles=list(REQUIRED_ROLES), n_rows=len(read_answer_rows(rows, layout)),
    )


def build_layout(rows: Sequence[Sequence[object]], body: LayoutIn) -> SheetLayout:
    """사람이 확인한 열로 꼴을 다시 짓는다 — 머리 글은 그 줄에서 읽는다."""
    head = rows[body.header_row - 1] if body.header_row - 1 < len(rows) else ()
    return SheetLayout(
        header_row=body.header_row,
        columns={role: column_index_from_string(letter) for role, letter in body.columns.items()},
        step_more=tuple(column_index_from_string(letter) for letter in body.step_more),
        headers={column: read_cell_text(value) for column, value in enumerate(head, start=1) if read_cell_text(value)},
    )


# --- 맞추기 재료 ---


@dataclass(frozen=True)
class _Line:
    id: int
    group_id: int
    identity: str


@dataclass
class _AsisDoc:
    """As-is 문서 하나의 맞추기 재료 — 묶음에 든 내용 줄, 같은 글 찾기표, 열쇠 → 묶음, 글자 3-gram 색인(처음 쓸 때 짓는다)."""

    id: int
    lines: list[_Line]
    texts: list[str]
    by_identity: dict[str, list[_Line]] = field(default_factory=dict)
    group_by_key: dict[str, int] = field(default_factory=dict)
    index: SectionIndex | None = None


@dataclass(frozen=True)
class _Node:
    id: int
    document_id: int
    parent_id: int | None
    path: str
    level: str
    label: str
    is_section: bool


@dataclass
class _TobeDoc:
    id: int
    by_path: dict[str, _Node]
    nodes: list[_Node]


def _normalize_doc_no(text: str) -> str:
    return "".join(text.split()).upper()


async def _load_asis_docs(session: AsyncSession, bundle_id: int) -> dict[str, _AsisDoc]:
    """묶음의 읽은 As-is 문서 — 문서 번호(대문자, 빈 글자 뗌) → 재료. 같은 번호가 둘이면 먼저 올린 것."""
    docs: dict[str, _AsisDoc] = {}
    by_id: dict[int, _AsisDoc] = {}
    for row in await session.execute(
        select(Document.id, Document.doc_no)
        .where(Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(Document.id)
    ):
        key = _normalize_doc_no(row.doc_no)
        if key and key not in docs:
            docs[key] = by_id[row.id] = _AsisDoc(id=row.id, lines=[], texts=[])
    if not by_id:
        return docs
    for group in await session.execute(
        select(AsisGroup.id, AsisGroup.document_id, AsisGroup.key).where(AsisGroup.document_id.in_(list(by_id)))
    ):
        by_id[group.document_id].group_by_key.setdefault(group.key, group.id)
    for line in await session.execute(
        select(AsisLine.id, AsisLine.document_id, AsisLine.group_id, AsisLine.kind, AsisLine.text, AsisLine.is_noise,
               AsisLine.number_hidden_len)
        .where(AsisLine.document_id.in_(list(by_id)), AsisLine.group_id.is_not(None))
        .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
    ):
        if not is_content_line(line):
            continue
        doc = by_id[line.document_id]
        item = _Line(id=line.id, group_id=line.group_id, identity=normalize_identity(line.text, line.number_hidden_len))
        doc.lines.append(item)
        doc.texts.append(normalize_score_text(line.text[get_content_start(line.text, line.number_hidden_len):]))
        doc.by_identity.setdefault(item.identity, []).append(item)
    return docs


async def _load_tobe_docs(session: AsyncSession, bundle_id: int) -> tuple[dict[str, _TobeDoc], dict[int, ParentView]]:
    """묶음의 읽은 To-be 문서 — 문서 번호 → 마디들, 그리고 섹션 올리기(find_answer_section)가 읽는 마디 전부."""
    docs: dict[str, _TobeDoc] = {}
    by_id: dict[int, _TobeDoc] = {}
    for row in await session.execute(
        select(Document.id, Document.doc_no)
        .where(Document.bundle_id == bundle_id, Document.side == TOBE_SIDE, Document.status == READY_STATUS)
        .order_by(Document.id)
    ):
        key = _normalize_doc_no(row.doc_no)
        if key and key not in docs:
            docs[key] = by_id[row.id] = _TobeDoc(id=row.id, by_path={}, nodes=[])
    views: dict[int, ParentView] = {}
    if by_id:
        for row in await session.execute(
            select_live_nodes(TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.path, TobeNode.level,
                              TobeNode.label, TobeNode.is_section)
            .where(TobeNode.document_id.in_(list(by_id)))
            .order_by(TobeNode.document_id, TobeNode.order_index)
        ):
            node = _Node(*row)
            by_id[node.document_id].by_path[node.path] = node
            by_id[node.document_id].nodes.append(node)
            views[node.id] = ParentView(node.id, node.parent_id, node.level, node.is_section)
    return docs, views


# --- 줄 맞추기 (N13-R5) ---


def _pick_best(doc: _AsisDoc, text: str, scope: Collection[int] | None) -> _Line | None:
    """같은 글(normalize_identity)을 먼저, 없으면 글자 3-gram 코사인(section_rank 색인)이 가장 높은 줄(SEED_MATCH_MIN 이상).
    scope는 볼 줄 자리(None이면 문서 전체). 같은 점수는 문서 차례."""
    identity = normalize_identity(text)
    same = [line for line in doc.by_identity.get(identity, ()) if scope is None or line.group_id in scope]
    if same:
        return same[0]
    if doc.index is None:
        doc.index = build_section_index(
            [SectionEntry(node_id=line.id, document_id=line.group_id, text=body) for line, body in zip(doc.lines, doc.texts, strict=True)]
        )
    scores = score_sections(normalize_score_text(text), doc.index)
    best, best_score = None, SEED_MATCH_MIN
    for position, line in enumerate(doc.lines):
        if scope is not None and line.group_id not in scope:
            continue
        if scores[position] >= best_score and (best is None or scores[position] > best_score):
            best, best_score = line, float(scores[position])
    return best


def match_asis_source(doc: _AsisDoc, step: str, text: str) -> tuple[SourceKey, int] | None:
    """정답표 As-is 칸 → (매핑 대상, 번호 묶음 id). 단계 번호가 있으면 그 묶음(build_group_key) 줄을 먼저 보고, 없으면 문서 전체.
    글 칸이 비면 그 묶음 자체가 대상이다. 못 맞추면 None."""
    key = build_group_key(step) if step else None
    group_id = doc.group_by_key.get(key) if key is not None else None
    if not text.strip():
        return ((SOURCE_GROUP, group_id), group_id) if group_id is not None else None
    for scope in (({group_id},) if group_id is not None else ()) + (None,):
        line = _pick_best(doc, text, scope)
        if line is not None:
            return (SOURCE_LINE, line.id), line.group_id
    return None


# --- To-be 맞추기 (N13-R5) ---


@dataclass(frozen=True)
class TobeHit:
    """To-be 조각 하나의 결과 — kind는 node · deleted · na · unmatched. relaxed는 앞 마디로 올려 맞췄다."""

    kind: str
    node_id: int | None = None
    label: str = ""
    relaxed: bool = False


def _lift_clause(parts: list[str]) -> list[str]:
    return [".".join(parts[:size]) for size in range(len(parts), 0, -1)]


def _find_clause(doc: _TobeDoc, clause: str) -> tuple[_Node, bool] | None:
    """SOP 조항 경로(없으면 앞 마디로 올림 `6.1.2` → `6.1` → `6`). WI 문서면 같은 숫자를 단계 · Chapter 경로로도 본다(`1.3` →
    `ch1/1.3`, `1` → `ch1` — 실제 정답표는 WI 단계도 숫자만 적는다). 올렸으면 relaxed."""
    parts = clause.split(".")
    for depth, candidate in enumerate(_lift_clause(parts)):
        bits = candidate.split(".")
        paths = [candidate, f"ch{bits[0]}/{candidate}" if len(bits) == 2 else "", f"ch{bits[0]}" if len(bits) == 1 else ""]
        for path in paths:
            if path and path in doc.by_path:
                return doc.by_path[path], depth > 0
        if len(bits) > 2 and (step := doc.by_path.get(f"ch{bits[0]}/{bits[0]}.{bits[1]}")) is not None:
            return step, True
    return None


def _find_line_label(doc: _TobeDoc, chapter: _Node, label: str, views: dict[int, ParentView]) -> tuple[int, bool]:
    """Chapter 안 같은 라벨 마디의 섹션 — 찾은 마디들의 섹션이 하나면 그 섹션, 없거나 여럿이면 Chapter(relaxed)."""
    prefix = f"{chapter.path}/"
    found = {
        find_answer_section(node.id, views)
        for node in doc.nodes
        if node.path.startswith(prefix) and node.label.upper() == label.upper()
    }
    if len(found) == 1 and None not in found:
        return next(iter(found)), False  # type: ignore[return-value]
    return chapter.id, True


def _find_line_groups(doc: _TobeDoc, section_id: int, labels: Sequence[str], views: dict[int, ParentView]) -> dict[str, int]:
    """그 섹션 안에서 라벨(대문자)이 같은 To-be 묶음(줄 마디) — 라벨 → 마디 id. 섹션에 없는 라벨은 빠진다(묶음은 새로 만들지 않는다, Q07-4)."""
    wanted = {label.upper() for label in labels}
    found: dict[str, int] = {}
    for node in doc.nodes:
        key = node.label.upper()
        if node.level == LEVEL_LINE and key in wanted and key not in found and find_answer_section(node.id, views) == section_id:
            found[key] = node.id
    return found


def resolve_tobe_hits(docs: dict[str, _TobeDoc], views: dict[int, ParentView], doc_text: str, ref: StepRef) -> list[TobeHit]:
    """resolve_tobe의 목록판 — 줄 글자 참조(`B, C (Chapter 1, 1.2)`)는 그 섹션에 같은 라벨의 묶음이 있으면 묶음마다 대상 하나
    (`B, C` → 둘). 묶음이 없는 글자는 섹션 + 줄 글자 메모로 남긴다(지금까지와 같다)."""
    hit = resolve_tobe(docs, views, doc_text, ref)
    if not ref.labels or hit.kind != TARGET_NODE or hit.node_id is None:
        return [hit]
    doc_no = extract_doc_no(doc_text)
    doc = docs.get(doc_no) if doc_no is not None else None
    if doc is None:
        return [hit]
    groups = _find_line_groups(doc, hit.node_id, ref.labels, views)
    if not groups:
        return [hit]
    hits = [TobeHit(TARGET_NODE, node_id=groups[label.upper()], label=label[:SEED_LINE_LABEL_MAX]) for label in ref.labels if label.upper() in groups]
    missing = [label for label in ref.labels if label.upper() not in groups]
    if missing:
        hits.append(TobeHit(TARGET_NODE, node_id=hit.node_id, label=", ".join(missing)[:SEED_LINE_LABEL_MAX], relaxed=hit.relaxed))
    return hits


def resolve_tobe(docs: dict[str, _TobeDoc], views: dict[int, ParentView], doc_text: str, ref: StepRef) -> TobeHit:
    """To-be 문서 칸 조각과 단계 StepRef → 마디. 단계 `ch<n>/<n.m>`, Chapter `ch<n>`, 줄 글자는 그 Chapter 안 같은 라벨 마디의 섹션,
    SOP 조항은 그 경로(없으면 앞 마디로), 부록 `part:app<n>`. 줄 마디는 find_answer_section으로 섹션(없으면 Chapter)으로 올린다."""
    if ref.kind == STEP_DELETED or is_deleted_word(doc_text):
        return TobeHit(TARGET_DELETED)
    if ref.kind == STEP_NA or is_na_word(doc_text):
        return TobeHit(TARGET_NA)
    doc_no = extract_doc_no(doc_text)
    doc = docs.get(doc_no) if doc_no is not None else None
    if doc is None or ref.kind == STEP_UNPARSED:
        return TobeHit("unmatched")
    label = ref.label_text[:SEED_LINE_LABEL_MAX]
    node: _Node | None = None
    relaxed = False
    if ref.kind == "appendix":
        node = doc.by_path.get(f"part:app{ref.appendix}")
    elif ref.kind == "clause" and ref.clause is not None:
        found = _find_clause(doc, ref.clause)
        if found is not None:
            node, relaxed = found
    elif ref.chapter is not None:
        chapter = doc.by_path.get(f"ch{ref.chapter}")
        if ref.step is not None:
            node = doc.by_path.get(f"ch{ref.chapter}/{ref.step}")
            if node is None and chapter is not None:
                node, relaxed = chapter, True
            elif node is None and (found := _find_clause(doc, ref.step)) is not None:
                # Chapter가 없는 문서(SOP) — `3.1.B`의 `3.1`은 조항 번호다(숫자만 적힌 조항과 같은 길)
                node, relaxed = found
        elif ref.labels and chapter is not None:
            node_id, relaxed = _find_line_label(doc, chapter, ref.labels[0], views)
            return TobeHit(TARGET_NODE, node_id=node_id, label=label, relaxed=relaxed)
        else:
            node = chapter
    if node is None:
        return TobeHit("unmatched")
    node_id = node.id
    if node.level == LEVEL_LINE:
        node_id = find_answer_section(node.id, views) or node.id
    return TobeHit(TARGET_NODE, node_id=node_id, label=label, relaxed=relaxed)


# --- 가져오기 (N13-R5 · R6) ---


@dataclass
class _Answer:
    """맞춘 정답표 줄 하나 — 대상(줄 · 묶음)과 그 줄이 가는 곳들."""

    row: AnswerRow
    source: SourceKey
    group_id: int
    hits: list[TobeHit]


@dataclass
class ImportResult:
    """가져오기 한 번의 수(seed_imports 칸)와 못 맞춘 줄 · 사람 행 때문에 건너뛴 묶음 수."""

    counts: Counter[str] = field(default_factory=Counter)
    unmatched: list[UnmatchedRowOut] = field(default_factory=list)
    kept_human_groups: int = 0


def _note_unmatched(result: ImportResult, row: AnswerRow, reason: Literal["doc", "asis", "tobe"], value: str) -> None:
    result.counts[{"doc": "unmatched_doc", "asis": "unmatched_asis", "tobe": "unmatched_tobe"}[reason]] += 1
    if len(result.unmatched) < MAX_UNMATCHED_ROWS:
        result.unmatched.append(UnmatchedRowOut(row=row.row_number, reason=reason, value=value[:UNMATCHED_VALUE_CHARS]))


def _resolve_row_hits(
    row: AnswerRow, docs: dict[str, _TobeDoc], views: dict[int, ParentView]
) -> list[TobeHit]:
    return [
        hit
        for doc_text, step_text in pair_fragments(row.tobe_doc, row.tobe_step)
        for ref in parse_step_fragment(step_text)
        for hit in resolve_tobe_hits(docs, views, doc_text, ref)
    ]


def _merge_targets(hits: Sequence[TobeHit]) -> list[TobeHit]:
    """한 대상의 맞춘 곳들 — 같은 마디는 한 번(줄 글자는 잇는다), 마디가 있으면 Deleted · N/A는 뺀다(그 대상의 하나뿐인 행이다)."""
    nodes: dict[int, TobeHit] = {}
    others: list[TobeHit] = []
    for hit in hits:
        if hit.kind == TARGET_NODE and hit.node_id is not None:
            seen = nodes.get(hit.node_id)
            labels = [part for part in (seen.label if seen else "", hit.label) if part]
            nodes[hit.node_id] = TobeHit(TARGET_NODE, hit.node_id, ", ".join(dict.fromkeys(labels))[:SEED_LINE_LABEL_MAX])
        elif hit.kind in (TARGET_DELETED, TARGET_NA):
            others.append(hit)
    if nodes:
        return list(nodes.values())[:MAX_TARGETS]
    if any(hit.kind == TARGET_DELETED for hit in others):
        return [TobeHit(TARGET_DELETED)]
    return [TobeHit(TARGET_NA)] if others else []


def _join_texts(texts: Sequence[str], limit: int) -> str:
    return "\n".join(dict.fromkeys(text for text in texts if text))[:limit]


def _build_rows(answers: Sequence[_Answer]) -> tuple[SeedRowIn, ...]:
    """한 대상의 행들 — 대상마다 한 행, 글 칸은 그 대상에 든 정답표 줄들의 것을 잇는다. 요약이 있으면 뒤집은 값 changed(N10 규칙: 글을
    쓴 것은 바뀌었다는 뜻). 사유는 묶음 사유와 같아도 행에 그대로 둔다 — Excel Justification은 행의 사유만 싣는다(사용자 결정 2026-12-06)."""
    targets = _merge_targets([hit for answer in answers for hit in answer.hits])
    extras = [answer.row.justification for answer in answers]
    summary = _join_texts([answer.row.change for answer in answers], MAX_SUMMARY_CHARS)
    return tuple(
        SeedRowIn(
            target_kind=target.kind, target_node_id=target.node_id,
            justification_extra=_join_texts(extras, MAX_EXTRA_CHARS),
            change_summary=summary if target.kind == TARGET_NODE else "",
            seed_line_label=target.label,
            unchanged_override=OVERRIDE_CHANGED if summary and target.kind == TARGET_NODE else None,
        )
        for target in targets
    )


def _build_target_set(answers: Sequence[_Answer]) -> frozenset[tuple[str, int | None]]:
    return frozenset((hit.kind, hit.node_id) for hit in _merge_targets([hit for answer in answers for hit in answer.hits]))


def plan_seed_rows(answers: Sequence[_Answer]) -> dict[SourceKey, tuple[SeedRowIn, ...]]:
    """번호 묶음마다 줄여 쓰기(N13-R5) — 정답표에 나온 줄들(과 글 칸이 빈 묶음째 줄)의 대상 집합이 하나면 묶음 매핑 하나, 아니면 줄
    매핑(묶음째 줄이 있으면 묶음 매핑에 더해 다른 줄만 줄 매핑). 정답표에 나오지 않은 줄은 메우지 않는다(U12)."""
    by_group: dict[int, list[_Answer]] = {}
    for answer in answers:
        by_group.setdefault(answer.group_id, []).append(answer)
    planned: dict[SourceKey, tuple[SeedRowIn, ...]] = {}
    for group_id, found in by_group.items():
        whole = [answer for answer in found if answer.source[0] == SOURCE_GROUP]
        by_line: dict[SourceKey, list[_Answer]] = {}
        for answer in found:
            if answer.source[0] == SOURCE_LINE:
                by_line.setdefault(answer.source, []).append(answer)
        line_sets = {key: _build_target_set(items) for key, items in by_line.items()}
        if whole:
            group_set = _build_target_set(whole)
            planned[(SOURCE_GROUP, group_id)] = _build_rows(whole)
            for key, items in by_line.items():
                if line_sets[key] != group_set:
                    planned[key] = _build_rows(items)
        elif len(set(line_sets.values())) == 1:
            planned[(SOURCE_GROUP, group_id)] = _build_rows(found)
        else:
            for key, items in by_line.items():
                planned[key] = _build_rows(items)
    return {key: rows for key, rows in planned.items() if rows}


async def _load_seed_state(
    session: AsyncSession, bundle_id: int
) -> tuple[set[SourceKey], set[int], set[int]]:
    """지금 매핑에서 (씨앗 행이 있는 대상, 사람이 고친 번호 묶음, 사람이 고친 문서). 사람이 고침 = origin이 seed가 아닌 행이 있거나, 사람이
    지워(clear) 행 없이 남은 대상(B2 — mappings.list_seed_clears). 줄을 고쳤으면 그 줄의 번호 묶음이 사람이 고친 묶음이다."""
    rows = (await session.execute(
        select(Mapping.source_kind, Mapping.source_id, Mapping.origin).where(Mapping.bundle_id == bundle_id)
    )).all()
    seeded = {(row.source_kind, row.source_id) for row in rows if row.origin == ORIGIN_SEED}
    human = [(row.source_kind, row.source_id) for row in rows if row.origin != ORIGIN_SEED]
    human.extend(await list_seed_clears(session, bundle_id))
    groups = {source_id for kind, source_id in human if kind == SOURCE_GROUP}
    line_ids = [source_id for kind, source_id in human if kind == SOURCE_LINE]
    if line_ids:
        groups.update(await session.scalars(
            select(AsisLine.group_id).where(AsisLine.id.in_(line_ids), AsisLine.group_id.is_not(None)).distinct()
        ))
    documents = {source_id for kind, source_id in human if kind == SOURCE_DOCUMENT}
    return seeded, groups, documents


async def _find_group_documents(session: AsyncSession, group_ids: Collection[int]) -> dict[int, int]:
    if not group_ids:
        return {}
    return dict((await session.execute(
        select(AsisGroup.id, AsisGroup.document_id).where(AsisGroup.id.in_(list(group_ids)))
    )).tuples().all())


async def _find_seeded_groups(session: AsyncSession, keys: Collection[SourceKey]) -> dict[SourceKey, int]:
    """씨앗 행이 있는 대상 → 그 번호 묶음 — 사람 행이 닿은 묶음의 씨앗 행은 지우지 않는다."""
    found = {key: key[1] for key in keys if key[0] == SOURCE_GROUP}
    line_ids = [key[1] for key in keys if key[0] == SOURCE_LINE]
    if line_ids:
        for line_id, group_id in await session.execute(
            select(AsisLine.id, AsisLine.group_id).where(AsisLine.id.in_(line_ids), AsisLine.group_id.is_not(None))
        ):
            found[(SOURCE_LINE, line_id)] = group_id
    return found


def match_answer_rows(
    rows: Sequence[AnswerRow], asis_docs: dict[str, _AsisDoc], tobe_docs: dict[str, _TobeDoc], views: dict[int, ParentView]
) -> tuple[ImportResult, list[_Answer]]:
    """정답표 줄마다 As-is 문서 → 줄(또는 묶음) → To-be 마디를 맞춘다(세션 없음 — 스레드에서 부른다). 수와 못 맞춘 줄, 맞춘 줄을 낸다.
    To-be 칸이 너무 길어 잘린 줄(AnswerRow.tobe_too_long)은 To-be 못 찾음으로 센다."""
    result = ImportResult()
    answers: list[_Answer] = []
    for row in rows:
        result.counts["rows"] += 1
        doc = asis_docs.get(row.doc_no)
        if doc is None:
            _note_unmatched(result, row, REASON_DOC, row.doc_no)
            continue
        matched = match_asis_source(doc, row.asis_step, row.asis_text)
        if matched is None:
            _note_unmatched(result, row, REASON_ASIS, row.asis_text or row.asis_step)
            continue
        if row.tobe_too_long:
            _note_unmatched(result, row, REASON_TOBE, f"{row.tobe_doc} {row.tobe_step}".strip())
            continue
        hits = _resolve_row_hits(row, tobe_docs, views)
        if not hits or any(hit.kind == "unmatched" for hit in hits):
            _note_unmatched(result, row, REASON_TOBE, f"{row.tobe_doc} {row.tobe_step}".strip())
            hits = [hit for hit in hits if hit.kind != "unmatched"]
            if hits:
                answers.append(_Answer(row, matched[0], matched[1], hits))
            continue
        kinds = {hit.kind for hit in hits}
        if kinds == {TARGET_DELETED}:
            result.counts["deleted"] += 1
        elif kinds == {TARGET_NA}:
            result.counts["na"] += 1
        else:
            result.counts["matched"] += 1
            if any(hit.relaxed for hit in hits):
                result.counts["relaxed"] += 1
        answers.append(_Answer(row, matched[0], matched[1], hits))
    return result, answers


async def import_answer_rows(
    session: AsyncSession, bundle: Bundle, rows: Sequence[AnswerRow], *, revision: int, actor: str
) -> ImportResult:
    """정답표 줄 → 매핑(N13-R5). 줄마다 As-is 문서 → 줄(또는 묶음) → To-be 마디를 맞추고, 번호 묶음마다 줄여(plan_seed_rows) 매핑 저장
    길을 한 번 부른다(origin = seed). 다시 가져오면 씨앗 행만 먼저 지우고 쓴다 — 사람이 고친(사람 행이 있거나 사람이 지운) 번호 묶음 ·
    문서는 씨앗 행을 지우지도 쓰지도 않는다. 가장 많이 나온 사유는 묶음 사유가 빈 때만 묶음 사유로 둔다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    asis_docs = await _load_asis_docs(session, bundle.id)
    tobe_docs, views = await _load_tobe_docs(session, bundle.id)
    # 줄 맞추기는 순수 계산이라 통째로 스레드에서 돈다 — 큰 정답표(수천 줄)가 이벤트 루프를 붙잡지 않게
    result, answers = await asyncio.to_thread(match_answer_rows, rows, asis_docs, tobe_docs, views)

    justifications = Counter(answer.row.justification for answer in answers if answer.row.justification)
    default = bundle.default_justification or (justifications.most_common(1)[0][0][:MAX_JUSTIFICATION_CHARS] if justifications else "")
    seeded, human_groups, human_docs = await _load_seed_state(session, bundle.id)
    group_docs = await _find_group_documents(session, {answer.group_id for answer in answers})
    blocked = {group_id for group_id, document_id in group_docs.items() if group_id in human_groups or document_id in human_docs}
    result.kept_human_groups = len(blocked)
    planned = plan_seed_rows([answer for answer in answers if answer.group_id not in blocked])
    seeded_groups = await _find_seeded_groups(session, seeded)
    seeded_docs = await _find_group_documents(session, set(seeded_groups.values()))
    clear = tuple(
        key for key, group_id in seeded_groups.items()
        if group_id not in human_groups and seeded_docs.get(group_id) not in human_docs
    )
    if planned or clear:
        await apply_mapping_ops(session, bundle, revision, [SeedWriteOp(clear=clear, rows=planned)], actor=actor)
    if default != bundle.default_justification:
        # 저장 길이 묶음을 다시 읽은 뒤에 쓴다(lock_bundle의 refresh가 쓰지 않은 값을 버린다). 매핑이 그대로였으면 여기서 revision을 올린다
        bundle.default_justification = default
        if bundle.revision == revision:
            bundle.revision += 1
        record_event(
            session, bundle_id=bundle.id, actor=actor, kind="bundle.update", payload={"fields": ["default_justification"]}
        )
    return result


async def import_seed_sheet(
    session: AsyncSession, bundle: Bundle, rows: Sequence[tuple[object, ...]], *, file_name: str, sha256: str,
    layout_in: LayoutIn, revision: int, actor: str,
) -> SeedImportResultOut:
    """정답표 가져오기(N13-R3 · R5 · R6) — 파일은 세션 밖에서 읽어(load_sheet_rows) 값 줄로 받고, 사람이 확인한 열로 맞추고 쓴 뒤 기록 한 줄. 꼭 있어야 하는 역할이 빠졌으면 422."""
    layout = build_layout(rows, layout_in)
    missing = [role for role in REQUIRED_ROLES if role not in layout.columns]
    if missing:
        raise_rule(422, "seed_layout_incomplete", roles=missing)
    result = await import_answer_rows(session, bundle, read_answer_rows(rows, layout), revision=revision, actor=actor)
    counts = result.counts
    record = SeedImport(
        bundle_id=bundle.id, file_name=file_name, sha256=sha256, layout=layout.to_json(),
        rows=counts["rows"], matched=counts["matched"], deleted=counts["deleted"], na=counts["na"],
        unmatched_doc=counts["unmatched_doc"], unmatched_asis=counts["unmatched_asis"],
        unmatched_tobe=counts["unmatched_tobe"], relaxed=counts["relaxed"], imported_by=actor,
    )
    session.add(record)
    await session.flush()
    return SeedImportResultOut(
        record=_build_import_out(record), unmatched=result.unmatched, kept_human_groups=result.kept_human_groups,
        revision=bundle.revision,
    )
