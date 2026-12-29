"""문단 조작 넷 · 줄 손질 — As-is · To-be 같은 한 길(설계 2026-12-10 한 문단 모델 §6). 메뉴를 켤지(can_*)와 쓰기 거절이 판정 하나
(EditLayout.read_refusal)를 부르고, 화면은 읽기 API가 실은 그 값을 그린다(G15). 커밋 · 롤백은 라우터가 한다.

- 문단 조작(new_paragraph · attach_up · send_down)은 줄의 paragraph_id만 바꾼다. 문단은 줄이 남는 한 제 id · 매핑을 지키고, 새 문단은
  매핑이 없고, 줄이 0개가 된 문단은 그 쓰기에서 지운다 — 그 문단이 As-is 대상인 행과 To-be 대상인 행도 함께(확인 없이는 쓰지 않는다).
  줄 단위 매핑은 줄을 따라간다. 매핑을 옮겨 주지 않는다.
- 문단을 여는 줄(첫 줄, 표 자리 줄은 건너뜀)이 바뀐 문단만 label · label_kind · level을 paragraphs.read_paragraph_head(줄,
  build_head_context(...))로 다시 읽는다 — 파싱이 label을 읽은 그 줄이라 둘째 문단 열기 판정이 없다(번호뿐인 칸 · WI 글자 칸처럼 숨은
  여는 줄도 파싱과 같게 읽는다). 숨기기 · 보이기는 대표 줄(보이는 첫 줄)만 바꾸고 label은 그대로다.
- 줄 손질(split_line · join_next · read_table)은 옛 As-is 손질(git 이력의 asis_edit.py)의 범위 규칙을 옮겼다. 붙이기는 한 문단 안에서만,
  표 읽기는 WI 틀 표에 없다. 다시 세운 표 줄은 같은 블록을 품던 옛 줄의 문단에 든다.
- 쓰기 꼴(K1): 묶음 잠금 → revision 대조(409 revision_conflict) → 바꾸기 → structure_edits 한 줄(줄 · 문단 id와 앞 값, 지운 매핑
  스냅숏 — 원문 글 없음) → revision + 1 → bundle_events 한 줄 → 예시 새로 고침. 기록 한 줄이 되돌리기 한 번이다.
"""

import asyncio
import copy
import re
from collections.abc import Collection, Iterable, Mapping as MappingType, Sequence
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal, Protocol, Self, get_args

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app.sop.asis_lines import READ_HEADING, READ_PARAGRAPHS, READ_ROWS, find_opener
from app.sop.asis_spans import Span, cut_spans, join_close_spans, locate_text_offset, place_tokens, to_spans
from app.sop.constants import (
    ASIS_SIDE, MARK_KINDS, OBJECT_NAME_MAX, SOURCE_DOCUMENT, SOURCE_LINE, SOURCE_PARAGRAPH, STRUCTURE_EDIT_OPS, TOBE_SIDE,
)
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.examples import refresh_document_examples, refresh_examples
from app.sop.icon_rules import can_host_icon
from app.sop.ingest import parse_extract_result
from app.sop.mapping_rules import SourceRef, index_rows, resolve_targets
from app.sop.mappings import (
    MAX_IN_PARAMS, copy_written_fields, is_same_mapping, list_affected_paragraphs, list_source_snapshots, restore_mapping, snapshot_mapping,
)
from app.sop.membership import lock_bundle
from app.sop.models import Block, Bundle, DocLine, DocParagraph, Document, Extraction, LineTable, Mapping, StructureEdit
from app.sop.numbering import NUMBER_PAIR, build_number_columns
from app.sop.paragraph_store import (
    PARSED_LINE_FIELDS, READ_TRIES, LineObjectOut, ParagraphsOut, has_line_parents, is_grid_table, load_extract_result, load_side,
    load_side_tables, to_parsed_line,
)
from app.sop.paragraphs import (
    CONTENT_KINDS, KIND_NONE, ParsedLine, ParsedParagraph, build_head_context, is_content_line, is_object_caption, is_object_kind,
    pick_head_line, read_paragraph_head,
)
from app.sop.schemas import NO_NUL
from app.sop.segment import build_unit_text, detect_language, has_visible_char

EditOp = Literal[
    "new_paragraph", "attach_up", "send_down", "hide", "show", "split_line", "join_next", "read_table", "make_object", "release_object", "rename",
]
EDIT_OPS: tuple[str, ...] = get_args(EditOp)
if EDIT_OPS != STRUCTURE_EDIT_OPS:  # structure_edits.op CHECK와 같은 값이어야 한다 — 하나를 더하면 다른 쪽과 CHECK 리비전도
    raise ValueError(f"EditOp {EDIT_OPS} must equal STRUCTURE_EDIT_OPS {STRUCTURE_EDIT_OPS}")
OP_NEW, OP_ATTACH, OP_SEND, OP_HIDE, OP_SHOW, OP_SPLIT, OP_JOIN, OP_READ_TABLE, OP_MAKE_OBJECT, OP_RELEASE_OBJECT, OP_RENAME = EDIT_OPS
PARAGRAPH_OPS = (OP_NEW, OP_ATTACH, OP_SEND)  # 한 문단 안의 줄만 받는 조작 — 여러 문단에 걸친 범위는 숨기기 · 보이기만
EVENT_EDIT = "paragraph.edit"
EVENT_UNDO = "paragraph.undo"
READY_STATUS = "ready"
MAX_LINES = 20_000  # 한 조작이 받는 줄 id 수 — 최악 문서(7,000줄)의 문단을 통째로 숨길 수 있게
_RECENT_NAMES = 2  # 이름 창의 최근 이름 칩 수(G-recent)
_RECENT_SCAN = 40  # 최근 이름을 고를 때 읽는 오브젝트 수 — 같은 이름이 잇달아도 둘을 찾을 만큼
MAX_CUTS = 1_000  # 나누기 한 번이 받는 자리 수 — 문장마다 나누기가 긴 표 칸 하나를 문장 수만큼 자르는 데 넉넉하다
_TABLE_KIND = "table"  # 표 자리 줄(글 없음) — 문단을 여는 줄을 찾을 때 건너뛴다
_NUMBER_KIND = {"cell": "cell_sentence"}  # 번호 열 읽기(numbering.build_number_columns)가 아는 v1 종류 이름
# 줄 기록 칸 — 글(text)과 틀 표 행 첫 칸 글(frame_row)은 원문이라 담지 않는다(글은 범위로 블록에서, frame_row는 같은 행 줄에서 다시 읽는다)
_LINE_SNAPSHOT_FIELDS = tuple(name for name in DocLine.__table__.columns.keys() if name not in ("id", "document_id", "text", "frame_row"))
_PARAGRAPH_SNAPSHOT_FIELDS = ("order_index", "level", "label", "label_kind", "name")
_JSON_FIELDS = ("icon_tokens", "spans", "edited_from")

DbId = Annotated[int, Field(ge=1, le=2_147_483_647)]
Revision = Annotated[int, Field(ge=1)]
TextOffset = Annotated[int, Field(ge=1, le=10_000_000)]
# 문단 이름 — 오브젝트 이름("Table 1")과 번호 없는 문단 이름("Sample prep", L-name). 앞뒤 빈칸은 떼고 80자까지, 빈 이름은 번호 없는
# 문단의 이름 지우기(오브젝트 만들기 · 오브젝트 이름은 비울 수 없다 — 검사는 check_shape · _apply_rename)
ParagraphName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=OBJECT_NAME_MAX), NO_NUL]
NAMED_OPS = ("make_object", "rename")  # payload.name을 받는 조작


# --- 요청 · 응답 ---


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게


class EditPayload(_StrictModel):
    """조작마다의 값 — split_line은 at(한 자리) 또는 cuts(여러 자리, 오름차순), read_table은 table_index와 read_as."""

    at: TextOffset | None = None  # 줄 글 안에서 뒤 조각이 시작하는 자리
    cuts: Annotated[list[TextOffset], Field(min_length=1, max_length=MAX_CUTS)] | None = None
    table_index: Annotated[int, Field(ge=0, le=1_000_000)] | None = None
    read_as: Literal["paragraphs", "rows", "heading"] | None = None
    name: ParagraphName | None = None  # make_object · rename — 오브젝트 · 번호 없는 문단 이름, 앞뒤 빈칸은 떼고 80자까지
    each: bool = False  # new_paragraph — 고른 줄마다 새 문단 하나씩(없으면 고른 첫 줄에서 하나)


class EditRequest(_StrictModel):
    """조작 하나 — line_ids는 고른 줄(Shift 범위면 그 줄 전부). 문단 행 메뉴는 대표 줄 하나로 같은 op를 보낸다(별도 op 없음)."""

    op: EditOp
    document_id: DbId
    line_ids: Annotated[list[DbId], Field(max_length=MAX_LINES)] = []
    base_revision: Revision
    confirm: bool = False  # 매핑이 지워지는 조작을 확인하고 보낸다 — 없으면 쓰지 않고 지울 수만 돌려준다
    payload: EditPayload = Field(default_factory=EditPayload)

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        payload = self.payload
        if self.op == OP_READ_TABLE:
            if payload.table_index is None or payload.read_as is None:
                raise ValueError("read_table takes payload.table_index and payload.read_as")
        elif not self.line_ids:
            raise ValueError("line_ids is required")
        elif payload.table_index is not None or payload.read_as is not None:
            raise ValueError("table_index and read_as are only for read_table")
        if self.op == OP_SPLIT:
            if len(self.line_ids) != 1 or (payload.at is None) == (payload.cuts is None):
                raise ValueError("split_line takes one line id and either payload.at or payload.cuts")
            cuts = payload.cuts or []
            if any(later <= earlier for earlier, later in zip(cuts, cuts[1:], strict=False)):
                raise ValueError("cuts must be ascending without repeats")
        elif payload.at is not None or payload.cuts is not None:
            raise ValueError("at and cuts are only for split_line")
        if payload.each and self.op != OP_NEW:
            raise ValueError("each is only for new_paragraph")
        if (self.op in NAMED_OPS) != (payload.name is not None):
            raise ValueError("make_object and rename take payload.name; other ops do not")
        if self.op == OP_MAKE_OBJECT and not payload.name:
            raise ValueError("make_object takes a non-empty payload.name")
        if self.op == OP_MAKE_OBJECT and len(self.line_ids) != 1:
            raise ValueError("make_object takes one line id (the table, figure or caption line)")
        if self.op == OP_JOIN and len(self.line_ids) not in (1, 2):
            raise ValueError("join_next takes the front line id (and optionally the next line id)")
        return self


class EditResult(BaseModel):
    applied: bool  # false면 매핑이 지워지는 조작이라 쓰지 않았다 — 확인 창에 mappings_removed를 보이고 confirm을 실어 다시 보낸다
    revision: int
    edit_id: int | None  # 쓴 기록의 id — 바뀐 것이 없거나 쓰지 않았으면 null
    mappings_removed: int  # 함께 지워지는(지워진) 매핑 행 수 — 지워지는 문단이 As-is 대상인 행 + To-be 대상인 행 + 사라지는 줄의 행
    edits: int = 1  # 이 요청이 남긴 기록 수(되돌리기 횟수) — 쓰지 않았으면 0, 제목 바로 아래의 새 문단은 2(나누기 → 제목 대체, _is_below_title)
    mappings_following: int = 0  # 없어지는 To-be 문단의 줄로 보낸 행 가운데 줄을 따라 남는 수(확인 창 "줄로 간 n개는 따라감", 설계 §5.4)


# --- 판정 (메뉴 켜짐과 쓰기 거절이 같은 함수) ---


class LineRef(Protocol):
    """판정이 읽는 줄의 칸 — 저장된 줄(models.DocLine) · 읽기 응답의 줄이 함께 맞춘다."""

    id: int
    paragraph_id: int
    kind: str
    text: str
    hidden: bool
    number_hidden_len: int


class ParagraphRef(Protocol):
    id: int


@dataclass(frozen=True)
class EditLayout:
    """한 문서의 문단 차례 · 문단마다 줄 · 대표 줄 — 한 번 짓고 줄마다 판정을 O(1)로 읽는다(읽기 API가 2만 줄에 부른다)."""

    order: dict[int, int]  # 문단 id → 문서 안 차례
    heads: dict[int, int | None]  # 문단 id → 대표 줄 id(paragraphs.pick_head_line)
    paragraph_of: dict[int, int]  # 줄 id → 문단 id
    position: dict[int, int]  # 줄 id → 문단 안 자리(0부터)
    ordered: tuple[int, ...] = ()  # 문서 차례의 문단 id
    objects: frozenset[int] = frozenset()  # 오브젝트 문단 id — 안에서도, 이웃에서 넘겨서도 문단 조작을 받지 않는다

    def read_refusal(self, op: str, line_ids: Sequence[int]) -> str | None:
        """그 줄들에 op를 할 수 없는 까닭(거절 코드) — 할 수 있으면 None. 숨기기 · 보이기 · 줄 손질은 여기서 막지 않는다."""
        if op not in PARAGRAPH_OPS:
            return None
        paragraphs = {self.paragraph_of[line_id] for line_id in line_ids if line_id in self.paragraph_of}
        if len(paragraphs) != 1:
            return "paragraph_edit_span"
        (paragraph_id,) = paragraphs
        if paragraph_id in self.objects:
            return "object_paragraph"
        if op == OP_NEW:
            # 대표 줄(보이는 첫 줄)과 그 앞에서는 열 수 없다 — 앞 문단에 숨은 줄만 남아 그 문단의 id · 매핑 · label이 숨은 문단에 묶이고
            # 내용은 매핑 없는 새 문단으로 간다(숨은 번호뿐인 칸 · 표 자리 줄 뒤, 숨긴 제목 뒤). 첫 줄도 앞 문단이 비어 같은 거절이다
            first = min((line_id for line_id in line_ids if line_id in self.position), key=self.position.__getitem__)
            head = self.heads[paragraph_id]
            return "paragraph_edit_head" if self.position[first] <= (self.position[head] if head is not None else 0) else None
        order = self.order[paragraph_id]
        if op == OP_ATTACH:
            if order == 0:
                return "paragraph_edit_first"
            return "object_paragraph" if self.ordered[order - 1] in self.objects else None  # 오브젝트 끝에 붙이지 않는다
        if order == len(self.order) - 1:
            return "paragraph_edit_last"
        return "object_paragraph" if self.ordered[order + 1] in self.objects else None  # 오브젝트 머리로 보내지 않는다


def build_edit_layout(
    lines: Sequence[LineRef], paragraph_ids: Sequence[int] | None = None, objects: Collection[int] = (),
) -> EditLayout:
    """문서 차례 줄 → 판정 재료. paragraph_ids가 없으면 줄 차례에서 문단 차례를 읽는다(문단은 비지 않는 이어진 구간이라 같다)."""
    members: dict[int, list[LineRef]] = {}
    for line in lines:
        members.setdefault(line.paragraph_id, []).append(line)
    ordered = list(paragraph_ids) if paragraph_ids is not None else list(members)
    heads: dict[int, int | None] = {}
    position: dict[int, int] = {}
    for paragraph_id, own in members.items():
        head = pick_head_line(own)
        heads[paragraph_id] = head.id if head is not None else None
        position.update((line.id, index) for index, line in enumerate(own))
    return EditLayout(
        order={paragraph_id: index for index, paragraph_id in enumerate(ordered)}, heads=heads,
        paragraph_of={line.id: line.paragraph_id for line in lines}, position=position, ordered=tuple(ordered), objects=frozenset(objects),
    )


def can_start_paragraph(lines: Sequence[LineRef], line_ids: Sequence[int]) -> bool:
    """여기서 새 문단 — 고른 줄이 한 문단 안이고 첫 줄이 그 문단의 첫 줄 · 대표 줄이 아니다."""
    return build_edit_layout(lines).read_refusal(OP_NEW, line_ids) is None


def can_attach_up(paragraphs: Sequence[ParagraphRef], lines: Sequence[LineRef], line_ids: Sequence[int]) -> bool:
    """위 문단에 붙이기 — 고른 줄이 한 문단 안이고 그 문단이 문서 첫 문단이 아니다."""
    return build_edit_layout(lines, [paragraph.id for paragraph in paragraphs]).read_refusal(OP_ATTACH, line_ids) is None


def can_send_down(paragraphs: Sequence[ParagraphRef], lines: Sequence[LineRef], line_ids: Sequence[int]) -> bool:
    """다음 문단으로 보내기 — 고른 줄이 한 문단 안이고 그 문단이 문서 끝 문단이 아니다."""
    return build_edit_layout(lines, [paragraph.id for paragraph in paragraphs]).read_refusal(OP_SEND, line_ids) is None


class JoinLineRef(LineRef, Protocol):
    """붙이기 · 나누기 판정이 더 읽는 칸 — 저장된 줄 · 읽기 응답의 줄이 함께 맞춘다."""

    lang: str
    noise_kind: str | None
    table_index: int | None
    row_index: int | None
    col_index: int | None


def _is_row_line(line: JoinLineRef) -> bool:
    return line.kind == "cell" and line.row_index is not None and line.col_index is None


def read_line_edit_refusal(line: JoinLineRef) -> str | None:
    """나누고 붙일 수 있는 줄의 꼴인가 — 글 줄(제목 · 문장 · 칸)이고 목차 · 이력 · 1장 앞 줄이 아니며 행 줄(Rows 표 — 칸 글을 이은 줄)이
    아니다. 메뉴(can_split · can_join)와 쓰기(_ensure_editable)가 함께 부른다 — 쓰기는 글이 범위 글 그대로인지도 본다."""
    if line.kind not in CONTENT_KINDS or line.noise_kind is not None:
        return "kind"
    return "row_line" if _is_row_line(line) else None


def find_join_partner(lines: Sequence[JoinLineRef], at: int) -> JoinLineRef | None:
    """붙일 수 있는 이웃 — 문서 차례로 바로 다음의 같은 언어 글 줄. 사이에는 다른 언어(ko ↔ en)의 글 줄과 표 자리 줄만 올 수 있다
    (한·영 번갈아 문서의 번역 줄을 건너뛴다). 그림 · 캡션 · 목차 · 이력 줄이나 언어 없는 줄이 끼면 이웃이 아니다."""
    front = lines[at]
    for line in lines[at + 1:]:
        if line.kind == _TABLE_KIND:
            continue
        if line.kind not in CONTENT_KINDS or line.noise_kind is not None:
            return None
        if line.lang == front.lang:
            return line
        if "neutral" in (line.lang, front.lang):
            return None
    return None


def read_join_refusal(lines: Sequence[JoinLineRef], at: int) -> str | None:
    """다음 줄과 붙이기를 할 수 없는 까닭(거절 코드) — 메뉴 can_join과 쓰기(_apply_join)가 같은 이웃 · 같은 규칙을 본다."""
    front = lines[at]
    back = find_join_partner(lines, at)
    if back is None:
        return "join_not_adjacent"
    if read_line_edit_refusal(front) is not None or read_line_edit_refusal(back) is not None:
        return "line_not_editable"
    is_cell_pair = "cell" in (front.kind, back.kind)
    same_cell = (
        front.kind == back.kind and front.col_index is not None
        and (front.table_index, front.row_index, front.col_index) == (back.table_index, back.row_index, back.col_index)
    )
    if (is_cell_pair and not same_cell) or front.paragraph_id != back.paragraph_id:
        return "join_not_adjacent"
    return None


def fill_menu_verdicts(out: ParagraphsOut) -> None:
    """읽기 응답(GET /bundles/{id}/paragraphs)에 메뉴 판정을 싣는다 — 줄은 그 줄 하나로, 문단 행은 문단의 줄 전부로(§6.1 — 행 메뉴가
    보내는 범위와 같다: 위에 붙이기는 끝 줄까지 = 문단 통째로 위, 다음으로 보내기는 첫 줄부터 = 문단 통째로 아래). 화면은 셈하지 않는다."""
    for document in out.documents:
        objects = frozenset(paragraph.id for paragraph in document.paragraphs if is_object_kind(paragraph.label_kind))
        layout = build_edit_layout(document.lines, [paragraph.id for paragraph in document.paragraphs], objects)
        tables = {table.index: _TableKey(table.index, table.parent_index, table.is_frame) for table in document.tables}
        context = build_object_context(document.lines, tables, document.paragraphs)
        for table in document.tables:
            table.box_index = context.boxes[table.index]
            table.grid = is_grid_table(table, document.tables)
        members: dict[int, list[int]] = {}
        for at, line in enumerate(document.lines):
            line.can_start, line.can_attach_up, line.can_send_down = _read_verdicts(layout, [line.id])
            inside = line.paragraph_id in objects  # 오브젝트 안 줄은 나누고 붙이지 않는다(_ensure_editable과 같은 거절)
            line.can_split = not inside and read_line_edit_refusal(line) is None and has_visible_char(line.text)
            line.can_join = not inside and read_join_refusal(document.lines, at) is None
            if (kind := read_line_object_kind(context, line)) is not None:
                found = find_object_range(document.lines, tables, document.paragraphs, line.id, context)
                line.object = LineObjectOut(
                    kind=kind, can_make=isinstance(found, ObjectRange), refusal=found if isinstance(found, str) else None,
                    can_pick=can_pick_line(line, is_content=line.is_content, object_kind=kind),
                )
            members.setdefault(line.paragraph_id, []).append(line.id)
        for paragraph in document.paragraphs:
            if paragraph.id in members:
                paragraph.can_start, paragraph.can_attach_up, paragraph.can_send_down = _read_verdicts(layout, members[paragraph.id])
            paragraph.can_release = paragraph.can_rename = paragraph.id in objects
            paragraph.can_name = can_name_paragraph(paragraph.label_kind)


@dataclass(frozen=True)
class _TableKey:
    """읽기 응답의 표(TableOut.index)를 범위 고르기의 꼴로."""

    table_index: int
    parent_index: int | None
    is_frame: bool


def _read_verdicts(layout: EditLayout, line_ids: Sequence[int]) -> tuple[bool, bool, bool]:
    """(새 문단, 위에 붙이기, 다음으로 보내기)를 켤지."""
    return (
        layout.read_refusal(OP_NEW, line_ids) is None, layout.read_refusal(OP_ATTACH, line_ids) is None,
        layout.read_refusal(OP_SEND, line_ids) is None,
    )



# --- 표 · 그림 오브젝트 범위 (설계 2026-12-10 §5.2 · 2026-12-11 뼈대 표 — 상자 · 메뉴 · 미리보기 · 쓰기가 같은 재료 · 같은 함수) ---

_FIGURE_KIND = "figure"
OBJECT_TABLE, OBJECT_FIGURE = "table", "figure"  # paragraphs.KIND_TABLE · KIND_FIGURE와 같은 값(오브젝트 문단의 label_kind)
# 캡션 머리의 이름 — "Table 1." · "Fig. 3" · "표 2" · "그림 4". 낱말은 캡션의 언어 그대로(Fig. → Figure)
_OBJECT_NAME_RE = re.compile(r"^\s*(table|figure|fig\.?|표|그림)\s*(\d{1,4})(?!\d)", re.IGNORECASE)
_OBJECT_NAME_WORDS = {"table": "Table", "figure": "Figure", "fig": "Figure", "fig.": "Figure", "표": "표", "그림": "그림"}
# 이름 접두어 — (종류, 접두어 언어) → 낱말. 접두어 언어는 read_prefix_lang(그 쪽 문서 언어)
_OBJECT_PREFIXES = {("table", "en"): "Table", ("figure", "en"): "Figure", ("table", "ko"): "표", ("figure", "ko"): "그림"}
_LAYOUT_LANGS = {"ko_only": "ko", "en_only": "en"}  # 한 언어 문서의 언어 — 두 언어 배치(ko_en_*)는 묶음 출력 언어를 쓴다


class TableRef(Protocol):
    table_index: int
    parent_index: int | None
    is_frame: bool


class ObjectParagraphRef(Protocol):
    id: int
    label_kind: str


@dataclass(frozen=True)
class ObjectRange:
    """오브젝트가 될 줄 — 문서 차례의 줄 id(표 가족 · 그림 줄 + 붙은 캡션, 사이 숨은 줄 포함), 지금 든 문단(H), 그 가운데 캡션 줄."""

    kind: str  # OBJECT_TABLE | OBJECT_FIGURE
    line_ids: tuple[int, ...]
    host_id: int
    caption_ids: tuple[int, ...]


def _list_table_chain(tables: MappingType[int, TableRef], table_index: int) -> tuple[int, ...]:
    """그 표와 그것을 품은 표들 — 안쪽부터 바깥쪽 차례."""
    chain = [table_index]
    while (parent := tables[chain[-1]].parent_index) is not None and parent in tables and parent not in chain:
        chain.append(parent)
    return tuple(chain)


@dataclass(frozen=True)
class ObjectContext:
    """한 문서의 상자 · 범위 고르기 재료 — 한 번 짓고 줄마다 O(1)로 읽는다(읽기 응답이 줄마다 부른다). 저장하지 않는다 — 문단 조작 뒤
    다음 읽기에서 저절로 따라 바뀐다."""

    lines: Sequence[JoinLineRef]
    position: dict[int, int]  # 줄 id → 문서 차례 자리
    boxes: dict[int, int | None]  # 표 번호 → 그 표의 줄이 그려질 상자 표 번호(자기 · 바깥 표), 뼈대뿐이면 None
    box_span: dict[int, tuple[int, int]]  # 상자 표 번호 → 그 가족 줄(안쪽 표 포함)의 첫 · 끝 자리
    paragraph_span: dict[int, tuple[int, int]]  # 문단 id → 첫 · 끝 자리(문단은 이어진 구간)
    kinds: dict[int, str]  # 문단 id → label_kind

    def find_box(self, line: JoinLineRef) -> int | None:
        """그 줄이 든 상자 표 — 표 밖 줄 · 뼈대 표의 줄이면 None."""
        return self.boxes.get(line.table_index) if line.table_index is not None else None


def build_object_context(
    lines: Sequence[JoinLineRef], tables: MappingType[int, TableRef], paragraphs: Sequence[ObjectParagraphRef],
) -> ObjectContext:
    """뼈대 표(docs/architecture/backend.md 5.6 "상자 · 뼈대 표")를 매기고 표마다 상자를 고른다. 표의 가족 줄(안쪽 표 · 표 자리 줄 · 숨은 줄 포함)이 ① WI 틀 표이거나
    ② 문단 둘 이상에 있거나 ③ 어떤 문단의 여는 줄을 품으면 뼈대 — 상자 없이 안이 지나간다. 상자는 바깥부터 뼈대를 벗기고 남은 첫 표라,
    늘 한 문단 안이고 여는 줄을 품지 않는다. 오브젝트 문단은 ③을 보지 않는다(통째로 빠진 표는 제 문단을 열어도 내용이다) — ②는 본다:
    그림만 빠져나간 표는 문단을 넘는 표다."""
    kinds = {paragraph.id: paragraph.label_kind for paragraph in paragraphs}
    chains = {table_index: _list_table_chain(tables, table_index) for table_index in tables}
    paragraph_span: dict[int, tuple[int, int]] = {}
    openings: dict[int, int] = {}  # 문단 id → 여는 줄 자리(표 자리 줄이 아닌 첫 줄 — _read_opening과 같은 정의)
    family_span: dict[int, tuple[int, int]] = {}
    hosts: dict[int, int] = {}  # 표 번호 → 가족 줄이 처음 나온 문단
    skeletons = {table_index for table_index, table in tables.items() if table.is_frame}
    for index, line in enumerate(lines):
        paragraph_span[line.paragraph_id] = (paragraph_span.get(line.paragraph_id, (index, index))[0], index)
        if line.kind != _TABLE_KIND:
            openings.setdefault(line.paragraph_id, index)
        for table_index in chains.get(line.table_index, ()) if line.table_index is not None else ():
            family_span[table_index] = (family_span.get(table_index, (index, index))[0], index)
            if hosts.setdefault(table_index, line.paragraph_id) != line.paragraph_id:
                skeletons.add(table_index)
    for paragraph_id, (first, _) in paragraph_span.items():
        opening = lines[openings.get(paragraph_id, first)]
        if opening.table_index is not None and not is_object_kind(kinds.get(paragraph_id, "")):
            skeletons.update(chains.get(opening.table_index, ()))
    boxes = {
        table_index: next((item for item in reversed(chain) if item not in skeletons), None) for table_index, chain in chains.items()
    }
    return ObjectContext(
        lines=lines, position={line.id: index for index, line in enumerate(lines)}, boxes=boxes,
        box_span={table_index: span for table_index, span in family_span.items() if boxes[table_index] == table_index},
        paragraph_span=paragraph_span, kinds=kinds,
    )


def _read_object_start(context: ObjectContext, line: JoinLineRef) -> str | None:
    """이 줄이 그 자체로 오브젝트의 몸인가 — 상자 표의 표 자리 줄(상자 머리 ⋯) · 상자 밖 그림(표 밖이든 뼈대 표 안이든)."""
    box = context.find_box(line)
    if line.kind == _TABLE_KIND and box is not None and box == line.table_index:
        return OBJECT_TABLE
    return OBJECT_FIGURE if line.kind == _FIGURE_KIND and box is None else None


def _read_cell_key(line: JoinLineRef) -> tuple[int, int | None, int | None, int | None]:
    return line.paragraph_id, line.table_index, line.row_index, line.col_index


def _is_caption_line(context: ObjectContext, line: JoinLineRef) -> bool:
    """캡션일 수 있는 줄 — 표 밖 캡션, 뼈대 표 칸 안의 "Figure …" 줄. 상자 안 캡션은 표의 몸이다."""
    return context.find_box(line) is None and is_object_caption(OBJECT_FIGURE, line)


def _can_pass_hidden_line(context: ObjectContext, line: JoinLineRef) -> bool:
    """캡션과 몸 사이에서 건너뛰어도 되는 숨은 줄인가 — 캡션이거나 글이 없을 때만. 숨은 본문(다른 언어의 단계 글)을 지나면 그 줄까지
    오브젝트에 딸려 나간다. 캡션 → 몸(_guess_caption_target)과 몸 → 캡션(_collect_captions)이 이 함수 하나를 쓴다."""
    return line.hidden and (_is_caption_line(context, line) or not has_visible_char(line.text))


def _is_caption_of(line: JoinLineRef, body: JoinLineRef, kind: str) -> bool:
    """이 줄이 그 몸의 캡션인가(자리는 부르는 쪽이 본다) — 표 밖 캡션은 다른 종류를 이름하지 않을 때, 칸 안 캡션은 같은 칸 그림의 것만."""
    if not is_object_caption(kind, line) or _read_caption_word(line) not in (None, kind):
        return False
    return line.table_index is None or _read_cell_key(line) == _read_cell_key(body)


def _read_caption_word(line: JoinLineRef) -> str | None:
    """캡션 머리 낱말이 가리키는 오브젝트 종류 — "Table 1" · "표 1"은 표, "Figure 2" · "Fig. 2" · "그림 2"는 그림, 없으면 None."""
    found = _OBJECT_NAME_RE.match(line.text)
    if found is None:
        return None
    return OBJECT_TABLE if _OBJECT_NAME_WORDS[found.group(1).lower()] in ("Table", "표") else OBJECT_FIGURE


def _guess_caption_target(context: ObjectContext, at: int) -> tuple[int, str] | None:
    """캡션이 가리키는 몸 (자리, 종류) — 앞 · 뒤로 캡션 · 건너뛸 수 있는 숨은 줄(_can_pass_hidden_line)을 지난 첫 줄이 상자 표의 줄이나 상자 밖 그림이면 그것. 칸 안
    캡션은 같은 칸의 그림만. 캡션 낱말("Table" · "Figure")과 종류가 맞는 쪽을 먼저, 낱말이 없으면 앞쪽을 먼저 본다(그림 캡션은 뒤에, 표
    캡션은 앞에 오는 일이 많아 낱말이 가른다). 원문 블록의 caption_of 표시는 읽지 않는다 — 메뉴 판정(읽기 응답)과 쓰기가 같은 재료로
    같은 답을 내게."""
    lines, caption = context.lines, context.lines[at]
    word = _read_caption_word(caption)
    found: list[tuple[int, str]] = []
    for step in (-1, 1):
        index = at + step
        while 0 <= index < len(lines) and (
            _is_caption_line(context, lines[index]) or _can_pass_hidden_line(context, lines[index])
        ):
            index += step
        if not 0 <= index < len(lines):
            continue
        kind = OBJECT_TABLE if context.find_box(lines[index]) is not None else _read_object_start(context, lines[index])
        if kind is not None and (caption.table_index is None or _is_caption_of(caption, lines[index], kind)):
            found.append((index, kind))
    matching = [target for target in found if target[1] == word]
    if matching:
        return matching[0]
    return found[0] if found and word is None else None


def _collect_captions(context: ObjectContext, first: int, last: int, kind: str) -> tuple[int, int]:
    """몸 앞 · 뒤에 이어진 캡션까지 넓힌 [first, last] — 숨은 줄은 캡션이거나 글이 없을 때만 건너뛰고(_can_pass_hidden_line) 캡션에 닿을
    때만 범위에 든다. 문단 경계 · 글 있는 다른 줄(숨었어도) · 다른 종류를 이름하는 캡션(표 옆의 "Figure 1")에서 멈춘다."""
    lines = context.lines
    body = lines[first]
    bounds = [first, last]
    for side, step in ((0, -1), (1, 1)):
        index = bounds[side] + step
        while 0 <= index < len(lines) and lines[index].paragraph_id == body.paragraph_id:
            line = lines[index]
            if _is_caption_of(line, body, kind):
                bounds[side] = index
            elif not _can_pass_hidden_line(context, line) or (line.table_index is None and is_object_caption(kind, line)):
                break
            index += step
    return bounds[0], bounds[1]


def read_line_object_kind(context: ObjectContext, line: JoinLineRef) -> str | None:
    """이 줄에서 New paragraph here를 누르면 무엇이 되나 — table · figure, 오브젝트 시작점(상자 표의 표 자리 줄 · 상자 밖 그림 · 그 캡션)이
    아니면 None(그 줄은 보통 나누기). 읽기 API의 줄 object와 고를 수 있는 줄(can_pick)이 같은 판정이다."""
    body = _find_object_body(context, context.position[line.id])
    return body[1] if body is not None else None


def _find_object_body(context: ObjectContext, at: int) -> tuple[int, str] | None:
    """그 줄에서 시작하는 오브젝트의 몸 (자리, 종류) — 캡션 줄이면 그 캡션이 가리키는 몸."""
    line = context.lines[at]
    if _is_caption_line(context, line):
        return _guess_caption_target(context, at)
    kind = _read_object_start(context, line)
    return None if kind is None else (at, kind)


def can_pick_line(line: JoinLineRef, *, is_content: bool, object_kind: str | None) -> bool:
    """고를 수 있는 줄인가(줄 단위 매핑 설계 L-objline) — 숨지 않은 내용 줄이거나 오브젝트 시작 줄. 읽기 API의 can_pick과 쓰기 때의 줄 대상
    검사(mappings._check_target_lines)가 이 함수를 쓴다. 진행 수 · 상태는 여전히 내용 줄만 센다(is_content_line)."""
    return not line.hidden and (is_content or object_kind is not None)


async def find_object_start_lines(session: AsyncSession, bundle_id: int, side: str, line_ids: Collection[int]) -> set[int]:
    """그 줄들 가운데 오브젝트 시작 줄 — 내용 줄이 아닌 줄을 대상으로 보낼 때만 부른다(그 줄이 든 문서만 읽는다)."""
    wanted = set(line_ids)
    document_ids = set(await session.scalars(select(DocLine.document_id).where(DocLine.id.in_(list(wanted))).distinct()))
    views = await load_side(session, bundle_id, side, document_ids) if document_ids else []
    tables_of = await load_side_tables(session, [view.document_id for view in views])
    found: set[int] = set()
    for view in views:
        tables = {table.index: _TableKey(table.index, table.parent_index, table.is_frame) for table in tables_of.get(view.document_id, [])}
        context = build_object_context(view.lines, tables, view.paragraphs)
        found.update(line.id for line in view.lines if line.id in wanted and read_line_object_kind(context, line) is not None)
    return found


def find_object_range(
    lines: Sequence[JoinLineRef], tables: MappingType[int, TableRef], paragraphs: Sequence[ObjectParagraphRef], line_id: int,
    context: ObjectContext | None = None,
) -> ObjectRange | str:
    """그 줄에서 New paragraph here를 누르면 오브젝트가 될 범위, 아니면 거절 사유 — not_object_start(상자 안의 줄 · 뼈대 표의 칸 · 행 · 글 줄 —
    그 줄은 보통 나누기) · already_object · whole_paragraph · includes_opening. 상자 표는 늘 한 문단 안이고 여는 줄을 품지 않는다
    (build_object_context). 캡션 줄은 그 캡션의 몸(_guess_caption_target)에서 시작한다. 메뉴(fill_menu_verdicts) · 미리보기 · 쓰기가 이
    함수 하나를 부른다."""
    context = context or build_object_context(lines, tables, paragraphs)
    body = _find_object_body(context, context.position[line_id])
    if body is None:
        return "not_object_start"
    at, kind = body
    box = context.find_box(lines[at])
    first, last = context.box_span[box] if box is not None else (at, at)
    host_id = lines[at].paragraph_id
    if is_object_kind(context.kinds[host_id]):
        return "already_object"
    first, last = _collect_captions(context, first, last, kind)
    span_first, span_last = context.paragraph_span[host_id]
    if first == span_first and last == span_last:
        return "whole_paragraph"
    opening = next((index for index in range(span_first, span_last + 1) if lines[index].kind != _TABLE_KIND), span_first)
    if first <= opening <= last:
        return "includes_opening"
    picked = lines[first:last + 1]
    return ObjectRange(
        kind=kind, line_ids=tuple(line.id for line in picked), host_id=host_id,
        caption_ids=tuple(line.id for line in picked if is_object_caption(kind, line)),
    )


@dataclass(frozen=True)
class ObjectPick:
    """보낼 때 고른 줄이 표 · 그림 게이트일 때 — 몸의 종류 · 범위 고르기를 시작할 줄 · find_object_range의 답(범위 또는 거절 사유)."""

    kind: str  # OBJECT_TABLE | OBJECT_FIGURE
    start_line_id: int
    found: ObjectRange | str


PICK_SILENT_REFUSALS = ("not_object_start", "already_object")  # 게이트가 아닌 것으로 본다 — 알림 없이 지금처럼 줄로 보낸다


def _is_pickable(context: ObjectContext, line: JoinLineRef) -> bool:
    """화면이 고를 수 있는 줄(읽기 API의 is_content 또는 object.can_pick)과 같은 판정 — 표 머리 고르기가 품는 줄."""
    is_content = is_content_line(line, object_paragraph=is_object_kind(context.kinds[line.paragraph_id]))  # type: ignore[arg-type]
    return can_pick_line(line, is_content=is_content, object_kind=read_line_object_kind(context, line))


def read_object_pick(context: ObjectContext, picked_ids: Collection[int]) -> ObjectPick | None:
    """보낼 때 고른 줄(한 쪽)이 표 · 그림 게이트인가(게이트 설계 §4.1) — 표는 그 상자 표 가족의 줄 가운데 고를 수 있는 줄을 모두
    품을 때(상자 머리 고르기 = 표 전체), 그림은 그 그림 줄을 품을 때, 그 밖의 고른 줄은 그 몸에 붙은 캡션뿐일 때만. 게이트면 몸의 시작
    줄로 find_object_range(메뉴 · 쓰기와 같은 함수)를 불러 범위나 거절 사유를 싣는다. 표 행 일부 · 캡션만 · 이미 오브젝트 안이면 None —
    지금처럼 줄로 보낸다. 읽기(POST /object-gate)와 쓰기(POST /object-sends)가 이 함수 하나를 부른다."""
    lines = context.lines
    wanted = set(picked_ids)
    at = sorted(context.position[line_id] for line_id in wanted if line_id in context.position)
    if not at or len(at) != len(wanted) or len({lines[index].paragraph_id for index in at}) != 1:
        return None
    boxes = {box for index in at if (box := context.find_box(lines[index])) is not None}
    figures = [index for index in at if _read_object_start(context, lines[index]) == OBJECT_FIGURE]
    if len(boxes) == 1 and not figures:
        (box,) = boxes
        first, last = context.box_span[box]
        family = [line for line in lines[first:last + 1] if context.find_box(line) == box]
        required = {line.id for line in family if _is_pickable(context, line)}
        body = {line.id for line in family}
        slots = [line for line in family if _read_object_start(context, line) == OBJECT_TABLE]
        if not slots or not required <= wanted:
            return None
        kind, start = OBJECT_TABLE, slots[0].id
    elif len(figures) == 1 and not boxes:
        kind, start = OBJECT_FIGURE, lines[figures[0]].id
        body = {start}
    else:
        return None
    if any(not _is_caption_line(context, lines[index]) for index in at if lines[index].id not in body):
        return None
    found = find_object_range(lines, {}, [], start, context)
    if isinstance(found, str):
        return None if found in PICK_SILENT_REFUSALS else ObjectPick(kind=kind, start_line_id=start, found=found)
    if not wanted <= set(found.line_ids):
        return None  # 범위 밖 캡션(다른 오브젝트의 캡션)을 함께 골랐다
    return ObjectPick(kind=kind, start_line_id=start, found=found)


def read_prefix_lang(lang_layout: str | None, output_lang: str) -> str:
    """오브젝트 이름 접두어의 언어 — 그 쪽 문서 언어(한 언어 문서), 두 언어 문서 · 모름은 묶음 출력 언어(게이트 설계 G-prefix)."""
    return _LAYOUT_LANGS.get(lang_layout or "", output_lang)


def suggest_object_name(captions: Sequence[JoinLineRef], kind: str, prefix_lang: str) -> str:
    """이름 미리 채움 — 접두어는 prefix_lang의 낱말(표 · 그림 · Table · Figure), 번호는 캡션 머리 번호("Table 1" · "Fig. 3" · "그림 4" —
    접두어 언어 캡션부터, 없으면 다른 언어 캡션). 번호가 없으면 접두어만(게이트 설계 G-number). Shift+N 이름 창과 게이트가 이 함수 하나."""
    prefix = _OBJECT_PREFIXES[(kind, prefix_lang)]
    for line in sorted(captions, key=lambda line: line.lang != prefix_lang):
        found = _OBJECT_NAME_RE.match(line.text)
        if found is not None:
            return f"{prefix} {int(found.group(2))}"
    return prefix


# --- 조작 한 번의 상태 ---


@dataclass(frozen=True)
class _BlockRow:
    text: str
    signals: MappingType[str, object] | None
    xml_path: str
    row_index: int | None
    col_index: int | None


def _copy_json(value: Any) -> Any:  # noqa: ANN401 -- JSON 칸(목록 · 사전)
    return copy.deepcopy(value)


def snapshot_line(line: DocLine) -> dict[str, Any]:
    """줄의 값(글 빼고) — 되돌리기가 이 값으로 줄을 되돌리거나 되살린다. frame_row는 있는지만(틀 표 행 첫 칸 글은 원문이다)."""
    values = {name: getattr(line, name) for name in _LINE_SNAPSHOT_FIELDS}
    for name in _JSON_FIELDS:
        values[name] = _copy_json(values[name])
    return {"id": line.id, **values, "frame_row": line.frame_row if not line.frame_row else True}


def snapshot_paragraph(paragraph: DocParagraph) -> dict[str, Any]:
    return {"id": paragraph.id, **{name: getattr(paragraph, name) for name in _PARAGRAPH_SNAPSHOT_FIELDS}}


def _diff(before: dict[str, Any], after: dict[str, Any]) -> dict[str, Any] | None:
    """바뀐 칸의 앞 값만 — 기록을 줄인다(문단을 옮긴 줄 천 개는 id와 paragraph_id뿐)."""
    changed = {name: value for name, value in before.items() if name != "id" and after.get(name) != value}
    return {"id": before["id"], **changed} if changed else None


def _read_opening(lines: Sequence[DocLine]) -> DocLine:
    """문단을 여는 줄 — 첫 줄, 표 자리 줄이면 건너뛴다(파싱도 표 첫 행이 연 문단을 그 표 자리 줄부터 시작한다)."""
    return next((line for line in lines if line.kind != _TABLE_KIND), lines[0])


def _read_opening_key(line: DocLine) -> tuple[int, tuple[tuple[int, ...], ...]]:
    return line.id, tuple(tuple(span) for span in line.spans)


@dataclass
class _State:
    session: AsyncSession
    bundle: Bundle
    document: Document
    actor: str
    lines: list[DocLine]  # 문서 차례 — 조작이 더하고 빼며 차례를 지킨다
    paragraphs: list[DocParagraph]  # 문서 차례
    tables: dict[int, LineTable]
    openings: dict[int, tuple[int, tuple[tuple[int, ...], ...]]]  # 조작 전 문단마다 여는 줄(id, 범위)
    blocks: dict[int, _BlockRow] = field(default_factory=dict)
    line_before: dict[int, dict[str, Any]] = field(default_factory=dict)  # 손댄 줄의 조작 전 값
    line_removed: list[dict[str, Any]] = field(default_factory=list)
    line_added: list[DocLine] = field(default_factory=list)
    shift: dict[str, int] | None = None  # 뒤 줄들의 차례를 민 것 {after, delta}
    paragraph_before: dict[int, dict[str, Any]] = field(default_factory=dict)
    paragraph_removed: list[dict[str, Any]] = field(default_factory=list)
    paragraph_added: list[DocParagraph] = field(default_factory=list)
    dropped: list[DocParagraph] = field(default_factory=list)  # 이 쓰기에서 지울 문단(줄을 옮긴 뒤 지운다 — 줄의 FK가 NO ACTION)
    reread: set[int] = field(default_factory=set)  # 여는 줄과 상관없이 label을 다시 읽을 문단(새 문단)
    tables_changed: list[dict[str, Any]] = field(default_factory=list)
    mappings_removed: list[dict[str, Any]] = field(default_factory=list)
    mappings_added: list[Mapping] = field(default_factory=list)

    @property
    def by_id(self) -> dict[int, DocLine]:
        return {line.id: line for line in self.lines}

    def members(self, paragraph_id: int) -> list[DocLine]:
        return [line for line in self.lines if line.paragraph_id == paragraph_id]

    def find_paragraph(self, paragraph_id: int) -> DocParagraph:
        return next(paragraph for paragraph in self.paragraphs if paragraph.id == paragraph_id)

    def touch_line(self, line: DocLine) -> None:
        """줄을 고치기 전에 부른다 — 처음 값을 남긴다. 이 조작이 더한 줄은 남기지 않는다(되돌리면 지워진다)."""
        if not any(line is made for made in self.line_added):
            self.line_before.setdefault(line.id, snapshot_line(line))

    def touch_paragraph(self, paragraph: DocParagraph) -> None:
        if not any(paragraph is made for made in self.paragraph_added):
            self.paragraph_before.setdefault(paragraph.id, snapshot_paragraph(paragraph))

    def move_line(self, line: DocLine, paragraph_id: int) -> None:
        if line.paragraph_id != paragraph_id:
            self.touch_line(line)
            line.paragraph_id = paragraph_id

    async def remove_line(self, line: DocLine, *, row_line: bool = False) -> None:
        snapshot = self.line_before.pop(line.id, None) or snapshot_line(line)
        self.line_removed.append({**snapshot, "row_line": True} if row_line else snapshot)
        self.lines = [item for item in self.lines if item is not line]
        await self.session.delete(line)

    async def remove_mappings(self, rows: Iterable[Mapping]) -> None:
        for row in rows:
            if any(row is made for made in self.mappings_added):
                self.mappings_added = [made for made in self.mappings_added if made is not row]
            else:
                self.mappings_removed.append(snapshot_mapping(row))
            await self.session.delete(row)

    async def load_blocks(self, seqs: Collection[int]) -> None:
        missing = set(seqs) - set(self.blocks)
        if not missing:
            return
        extraction_id = await self.session.scalar(
            select(Extraction.id).where(Extraction.document_id == self.document.id).order_by(Extraction.id.desc()).limit(1)
        )
        rows = await self.session.execute(
            select(Block.seq, Block.text, Block.signals, Block.xml_path, Block.row_index, Block.col_index)
            .where(Block.extraction_id == extraction_id, Block.seq.in_(missing))
        )
        for row in rows:
            self.blocks[row.seq] = _BlockRow(row.text, row.signals, row.xml_path, row.row_index, row.col_index)

    @property
    def texts(self) -> dict[int, str]:
        return {seq: block.text for seq, block in self.blocks.items()}


async def load_edit_document(session: AsyncSession, bundle: Bundle, document_id: int) -> Document:
    """이 묶음의 읽은 문서(두 쪽) — 아니면 404 document_not_found."""
    document = await session.get(Document, document_id)
    if document is None or document.bundle_id != bundle.id or document.status != READY_STATUS:
        raise_rule(404, "document_not_found")
    return document


async def load_state(session: AsyncSession, bundle: Bundle, document: Document, actor: str) -> _State:
    # 잠금 없는 읽기(object-preview · object-gate)는 줄 · 문단 두 읽기 사이에 남의 조작이 커밋될 수 있다 — 어긋나면 다시 읽는다(load_side와 같은 판정)
    for _ in range(READ_TRIES):
        lines = list(await session.scalars(
            select(DocLine).where(DocLine.document_id == document.id).order_by(DocLine.order_index, DocLine.id)
            .execution_options(populate_existing=True)
        ))
        paragraphs = list(await session.scalars(
            select(DocParagraph).where(DocParagraph.document_id == document.id).order_by(DocParagraph.order_index, DocParagraph.id)
            .execution_options(populate_existing=True)
        ))
        if has_line_parents(paragraphs, lines):
            break
    else:
        raise RuntimeError(f"paragraph rows kept changing while reading document {document.id}")
    tables = {
        table.table_index: table
        for table in await session.scalars(
            select(LineTable).where(LineTable.document_id == document.id).execution_options(populate_existing=True)
        )
    }
    members: dict[int, list[DocLine]] = {}
    for line in lines:
        members.setdefault(line.paragraph_id, []).append(line)
    openings = {paragraph_id: _read_opening_key(_read_opening(own)) for paragraph_id, own in members.items()}
    return _State(
        session=session, bundle=bundle, document=document, actor=actor, lines=lines, paragraphs=paragraphs, tables=tables,
        openings=openings,
    )


def pick_lines(state: _State, line_ids: Sequence[int]) -> list[DocLine]:
    """고른 줄(문서 차례) — 이 문서 줄이 아니면 404 line_not_found."""
    wanted = set(line_ids)
    missing = sorted(wanted - {line.id for line in state.lines})
    if missing:
        raise_rule(404, "line_not_found", line_ids=missing[:10])
    return [line for line in state.lines if line.id in wanted]


async def _load_line_rows(state: _State, line_ids: Collection[int]) -> dict[int, list[Mapping]]:
    """줄 자신의 매핑 행(position 차례) — 그 줄이 As-is 대상인 행."""
    found: dict[int, list[Mapping]] = {line_id: [] for line_id in line_ids}
    if not line_ids:
        return found
    rows = await state.session.scalars(
        select(Mapping)
        .where(Mapping.bundle_id == state.bundle.id, Mapping.source_kind == SOURCE_LINE, Mapping.source_id.in_(list(line_ids)))
        .order_by(Mapping.position, Mapping.id).execution_options(populate_existing=True)
    )
    for row in rows:
        found[row.source_id].append(row)
    return found


async def _load_line_targets(state: _State, line_ids: Collection[int]) -> dict[int, list[Mapping]]:
    """그 줄로 보낸 매핑 행(줄 대상, id 차례) — 그 줄이 To-be 대상인 행."""
    found: dict[int, list[Mapping]] = {line_id: [] for line_id in line_ids}
    if not line_ids:
        return found
    rows = await state.session.scalars(
        select(Mapping).where(Mapping.bundle_id == state.bundle.id, Mapping.target_line_id.in_(list(line_ids)))
        .order_by(Mapping.id).execution_options(populate_existing=True)
    )
    for row in rows:
        if row.target_line_id is not None:
            found[row.target_line_id].append(row)
    return found


async def _remove_line_mappings(state: _State, line_ids: Collection[int]) -> None:
    """줄이 사라지거나 숨을 때 — 그 줄이 As-is 대상인 행과 그 줄로 보낸 행을 함께 지운다(확인 수에 든다, 줄 단위 매핑 설계 §5.4)."""
    sources, targets = await _load_line_rows(state, line_ids), await _load_line_targets(state, line_ids)
    await state.remove_mappings([row for line_id in line_ids for row in (*sources[line_id], *targets[line_id])])
    await state.session.flush()  # 줄을 지우기 전에 — 줄의 FK CASCADE가 먼저 지우면 ORM의 행 DELETE가 빈손이 되어 경고를 남긴다


async def _shift_tail(state: _State, after: int, delta: int) -> None:
    """order_index가 after보다 큰 줄들을 delta만큼 민다 — 줄마다 UPDATE를 내지 않게 한 문장으로 쓰고 읽어 둔 줄의 값만 맞춘다.
    한 조작에 한 번이고, 되돌리기가 거꾸로 민다(기록 shift)."""
    state.shift = {"after": after, "delta": delta}
    if delta == 0:
        return
    await state.session.flush()
    await state.session.execute(
        update(DocLine).where(DocLine.document_id == state.document.id, DocLine.order_index > after)
        .values(order_index=DocLine.order_index + delta).execution_options(synchronize_session=False)
    )
    for line in state.lines:
        if line.order_index > after:
            set_committed_value(line, "order_index", line.order_index + delta)


# --- 문단 조작 넷 ---


def _list_objects(state: _State) -> set[int]:
    return {paragraph.id for paragraph in state.paragraphs if is_object_kind(paragraph.label_kind)}


def _check_paragraph_op(state: _State, op: str, picked: Sequence[DocLine]) -> None:
    layout = build_edit_layout(state.lines, [paragraph.id for paragraph in state.paragraphs], _list_objects(state))
    refusal = layout.read_refusal(op, [line.id for line in picked])
    if refusal is not None:
        raise_rule(422, refusal, line_ids=[line.id for line in picked][:10])


async def _drop_paragraph(state: _State, paragraph: DocParagraph) -> None:
    """줄이 0개가 된 문단 — 그 문단이 As-is 대상인 매핑과 To-be 대상인 매핑을 함께 지운다(확인 수에 든다, Review Focus 3)."""
    state.paragraph_removed.append(state.paragraph_before.pop(paragraph.id, None) or snapshot_paragraph(paragraph))
    state.paragraphs = [item for item in state.paragraphs if item is not paragraph]
    state.dropped.append(paragraph)
    rows = await state.session.scalars(
        select(Mapping).where(
            Mapping.bundle_id == state.bundle.id,
            or_(
                and_(Mapping.source_kind == SOURCE_PARAGRAPH, Mapping.source_id == paragraph.id),
                Mapping.target_paragraph_id == paragraph.id,
            ),
        ).order_by(Mapping.id).execution_options(populate_existing=True)
    )
    await state.remove_mappings(list(rows))


async def _apply_new_paragraph(state: _State, request: EditRequest) -> None:
    """고른 첫 줄부터 문단 끝까지를 바로 뒤 새 문단으로 — 새 문단은 매핑이 없고 label은 그 첫 줄에서 읽는다. payload.each면 고른 줄마다
    하나씩 열고, 고르지 않은 사이의 줄은 바로 위 새 문단에 든다(사용자 결정 2026-12-29 — 문단은 문서 차례로 이어진 줄이다)."""
    picked = pick_lines(state, request.line_ids)
    _check_paragraph_op(state, OP_NEW, picked)
    paragraph = state.find_paragraph(picked[0].paragraph_id)
    members = state.members(paragraph.id)
    starts = [members.index(line) for line in (picked if request.payload.each else picked[:1])]
    place = state.paragraphs.index(paragraph) + 1
    for start, end in zip(starts, [*starts[1:], len(members)], strict=True):
        made = DocParagraph(
            document_id=state.document.id, order_index=paragraph.order_index + 1, level=paragraph.level, label="", label_kind=KIND_NONE,
        )
        state.session.add(made)
        await state.session.flush()
        state.paragraph_added.append(made)
        state.paragraphs.insert(place, made)
        place += 1
        state.reread.add(made.id)
        for line in members[start:end]:
            state.move_line(line, made.id)


def _is_below_title(state: _State, line_ids: Sequence[int]) -> bool:
    """새 문단을 여는 줄이 번호 붙은 문단의 제목(보이는 첫 줄) 바로 아래 보이는 줄인가 — 그러면 나눈 뒤 그 줄이 제목을 대체한다
    (사용자 결정 2026-12-10: 두 언어를 번갈아 쓴 문서에서 "6.2 <영어>" 아래 한글 번역 줄로 새 문단을 열면 번역이 6.2의 제목이 된다.
    Ctrl+Z 한 번이면 나누기만 남는다). 사이에 숨은 줄은 건너뛴다. 나눈 새 문단이 제 번호를 읽으면 대체하지 않는다(apply_edit, 2026-12-15)."""
    wanted = set(line_ids)
    first = next((line for line in state.lines if line.id in wanted), None)
    if first is None or not state.find_paragraph(first.paragraph_id).label:
        return False
    own = state.members(first.paragraph_id)
    head = pick_head_line(own)
    if head is None or head.hidden:  # 앞에 숨은 줄(숨은 번역 짝 제목 · 번호뿐인 칸)이 있어도 보이는 첫 줄이 제목이다
        return False
    at, head_at = own.index(first), own.index(head)
    return at > head_at and all(line.hidden for line in own[head_at + 1:at])


async def _apply_take_title(state: _State, request: EditRequest) -> None:
    """제목 대체(둘째 기록) — 방금 나눈 새 문단의 줄을 앞 문단으로 되돌리고 새 문단을 지운 뒤, 앞 문단에 남은 보이는 줄(제목)을 숨긴다.
    여는 줄은 그대로라 label은 그대로이고, 대표 줄(보이는 첫 줄)이 고른 줄이 된다."""
    first = pick_lines(state, request.line_ids)[0]
    made = state.find_paragraph(first.paragraph_id)
    above = state.paragraphs[state.paragraphs.index(made) - 1]
    titles = [line for line in state.members(above.id) if not line.hidden]
    for line in titles:
        state.touch_line(line)
        line.hidden = True
    await _remove_line_mappings(state, [line.id for line in titles])  # 숨긴 제목 줄의 행 — 숨기기와 같다(문단은 고른 줄이 남아 보인다)
    for line in state.members(made.id):
        state.move_line(line, above.id)
    await _drop_paragraph(state, made)


async def _apply_attach_up(state: _State, request: EditRequest) -> None:
    """문단 첫 줄부터 고른 끝 줄까지를 앞 문단 끝으로 — 남은 줄이 없으면 문단을 지운다(= 위로 합침)."""
    picked = pick_lines(state, request.line_ids)
    _check_paragraph_op(state, OP_ATTACH, picked)
    paragraph = state.find_paragraph(picked[0].paragraph_id)
    members = state.members(paragraph.id)
    end = max(members.index(line) for line in picked)
    above = state.paragraphs[state.paragraphs.index(paragraph) - 1]
    for line in members[:end + 1]:
        state.move_line(line, above.id)
    if end == len(members) - 1:
        await _drop_paragraph(state, paragraph)


async def _apply_send_down(state: _State, request: EditRequest) -> None:
    """고른 첫 줄부터 문단 끝까지를 다음 문단 머리로 — 다음 문단의 대표가 바뀌어 label을 다시 읽는다. 첫 줄부터면 문단을 지운다(= 아래로 합침)."""
    picked = pick_lines(state, request.line_ids)
    _check_paragraph_op(state, OP_SEND, picked)
    paragraph = state.find_paragraph(picked[0].paragraph_id)
    members = state.members(paragraph.id)
    start = min(members.index(line) for line in picked)
    below = state.paragraphs[state.paragraphs.index(paragraph) + 1]
    for line in members[start:]:
        state.move_line(line, below.id)
    if start == 0:
        await _drop_paragraph(state, paragraph)


async def _apply_visibility(state: _State, request: EditRequest) -> None:
    """고른 줄만 숨기거나 보인다 — 까닭 없음, 마지막 줄 지키기 없음(다 숨으면 문단이 숨는다). label은 그대로다.

    숨기면 매핑을 두 쪽 다 지운다(사용자 결정 2026-12-10, 줄 단위 매핑 설계 L-hide): 숨긴 줄의 행(As-is 대상 · 그 줄로 보낸 행)과,
    보이는 줄이 0개가 된 문단의 행(As-is 대상 · 그 문단으로 보낸 행). 문서째 보낸 행은 그대로다. 보여도 돌아오지 않는다 — 되돌리기만.
    """
    hidden = request.op == OP_HIDE
    changed = [line for line in pick_lines(state, request.line_ids) if line.hidden != hidden]
    for line in changed:
        state.touch_line(line)
        line.hidden = hidden
    if not hidden or not changed:
        return
    await _remove_line_mappings(state, [line.id for line in changed])
    emptied = {
        line.paragraph_id for line in changed if all(member.hidden for member in state.members(line.paragraph_id))
    }
    if emptied:
        rows = await state.session.scalars(
            select(Mapping).where(
                Mapping.bundle_id == state.bundle.id,
                or_(
                    and_(Mapping.source_kind == SOURCE_PARAGRAPH, Mapping.source_id.in_(sorted(emptied))),
                    Mapping.target_paragraph_id.in_(sorted(emptied)),
                ),
            ).order_by(Mapping.id).execution_options(populate_existing=True)
        )
        await state.remove_mappings(list(rows))



# --- 표 · 그림 오브젝트 (설계 2026-12-10 §5.3 · §5.4) ---


def _apply_line_order(state: _State, ordered: Sequence[DocLine]) -> None:
    """줄을 새 차례로 — 줄 수는 그대로라 지금 차례 값들을 새 차례에 다시 나눠 준다(바뀐 줄만 기록, 문서 밖 줄은 그대로)."""
    values = sorted(line.order_index for line in state.lines)
    for line, value in zip(ordered, values, strict=True):
        if line.order_index != value:
            state.touch_line(line)
            line.order_index = value
    state.lines = list(ordered)


def _check_object_range(state: _State, line: DocLine) -> ObjectRange:
    found = find_object_range(state.lines, state.tables, state.paragraphs, line.id)
    if isinstance(found, str):
        raise_rule(422, "object_not_allowed", reason=found, line_ids=[line.id])
    return found


async def _apply_make_object(state: _State, request: EditRequest) -> None:
    """표 · 그림과 붙은 캡션을 원래 문단(H) 바로 뒤의 따로 선 문단(오브젝트)으로 — 줄 차례를 옮겨 문단 이어짐을 지킨다. H 뒤에 이미
    H의 오브젝트가 이어 있으면 그것들 사이에서 원문 자리 차례. 매핑은 지우지 않는다(줄 매핑은 줄을 따라가고 H의 매핑은 그대로)."""
    found = _check_object_range(state, pick_lines(state, request.line_ids)[0])
    host = state.find_paragraph(found.host_id)
    wanted = set(found.line_ids)
    moving = [line for line in state.lines if line.id in wanted]
    start = _read_sort_key(moving[0])
    at = state.paragraphs.index(host) + 1
    while (
        at < len(state.paragraphs) and is_object_kind(state.paragraphs[at].label_kind)
        and _read_sort_key(state.members(state.paragraphs[at].id)[0]) < start
    ):
        at += 1
    anchor = [line for line in state.members(state.paragraphs[at - 1].id) if line.id not in wanted][-1]
    ordered = [line for line in state.lines if line.id not in wanted]
    place = ordered.index(anchor) + 1
    ordered[place:place] = moving
    _apply_line_order(state, ordered)
    made = DocParagraph(
        document_id=state.document.id, order_index=host.order_index + 1, level=host.level + 1, label="", label_kind=found.kind,
        name=str(request.payload.name),
    )
    state.session.add(made)
    await state.session.flush()
    state.paragraph_added.append(made)
    state.paragraphs.insert(at, made)
    for line in moving:
        state.move_line(line, made.id)


def _pick_object(state: _State, line_ids: Sequence[int]) -> DocParagraph:
    """고른 줄이 든 오브젝트 문단 — 오브젝트 밖 줄이 섞이면 422 object_not_allowed(not_object)."""
    picked = pick_lines(state, line_ids)
    paragraph = state.find_paragraph(picked[0].paragraph_id)
    if not is_object_kind(paragraph.label_kind) or any(line.paragraph_id != paragraph.id for line in picked):
        raise_rule(422, "object_not_allowed", reason="not_object", line_ids=[line.id for line in picked][:10])
    return paragraph


async def _apply_release_object(state: _State, request: EditRequest) -> None:
    """Back into the paragraph — 오브젝트 줄을 지금의 원래 문단(H)으로 되돌린다. H는 저장하지 않고 원문 자리로 찾는다: 오브젝트 아닌 줄
    가운데 원문 자리가 오브젝트 첫 줄 바로 앞인 줄의 문단(없으면 첫 보통 문단). H가 그사이 합쳐지거나 나뉘었어도 그때의 문단이다. 줄은
    H 안 원문 자리 차례로 끼운다. 오브젝트가 As-is 대상 · To-be 대상인 매핑은 지운다(확인)."""
    made = _pick_object(state, request.line_ids)
    own = state.members(made.id)
    start = _read_sort_key(own[0])
    objects = _list_objects(state)
    rest = [line for line in state.lines if line.paragraph_id not in objects]
    before = [line for line in rest if _read_sort_key(line) < start]
    host_id = max(before, key=_read_sort_key).paragraph_id if before else rest[0].paragraph_id
    host_lines = state.members(host_id)
    after = next((line for line in host_lines if _read_sort_key(line) > start), None)
    ordered = [line for line in state.lines if line.paragraph_id != made.id]
    place = ordered.index(after) if after is not None else ordered.index(host_lines[-1]) + 1
    ordered[place:place] = own
    _apply_line_order(state, ordered)
    for line in own:
        state.move_line(line, host_id)
    await _drop_paragraph(state, made)


async def _apply_rename(state: _State, request: EditRequest) -> None:
    """이름 — 오브젝트(Rename…)와 번호 없는 문단(번호 자리 · F2, L-name). 판정은 can_name_paragraph(읽기 API의 can_name과 같다).
    번호 없는 문단의 빈 이름은 지우기, 오브젝트는 비울 수 없다. 같은 이름이면 바뀐 것이 없다(기록 없음). 거절은 422 paragraph_name_refused
    (numbered · object_empty · several_paragraphs)."""
    picked = pick_lines(state, request.line_ids)
    paragraph = state.find_paragraph(picked[0].paragraph_id)
    if any(line.paragraph_id != paragraph.id for line in picked):
        raise_rule(422, "paragraph_name_refused", reason="several_paragraphs", line_ids=[line.id for line in picked][:10])
    if not can_name_paragraph(paragraph.label_kind):
        raise_rule(422, "paragraph_name_refused", reason="numbered", line_ids=[picked[0].id])
    name = str(request.payload.name)
    if not name and is_object_kind(paragraph.label_kind):
        raise_rule(422, "paragraph_name_refused", reason="object_empty", line_ids=[picked[0].id])
    if paragraph.name != name:
        state.touch_paragraph(paragraph)
        paragraph.name = name


def can_name_paragraph(label_kind: str) -> bool:
    """이름을 넣을 수 있는 문단인가 — 오브젝트와 번호 없는 문단(L-name). 번호 문단의 자리는 문서의 번호다."""
    return is_object_kind(label_kind) or label_kind == KIND_NONE


# --- 줄 손질: 나누기 · 붙이기 (옛 asis_edit · v1 editing의 규칙) ---


def _ensure_editable(state: _State, lines: Sequence[DocLine]) -> None:
    """나누고 붙일 수 있는 줄인가 — 글 줄(제목 · 문장 · 칸)이고 목차 · 이력 · 1장 앞 줄이 아니며, 글이 범위 글 그대로다. 행 줄(Rows 표)은
    칸 글을 " | "로 이은 줄이라 범위로 자를 수 없다 — 표를 Paragraphs로 읽은 뒤에 나눈다. 아니면 422 line_not_editable. 오브젝트 안 줄은
    422 object_paragraph(오브젝트는 표 · 그림 한 덩이다 — 풀고 고친다)."""
    objects = _list_objects(state)
    for line in lines:
        if line.paragraph_id in objects:
            raise_rule(422, "object_paragraph", line_ids=[line.id])
    for line in lines:
        if read_line_edit_refusal(line) == "kind":
            raise_rule(422, "line_not_editable", line_ids=[line.id], reason="kind")
        if build_unit_text(line.spans, state.texts) != line.text:
            raise_rule(422, "line_not_editable", line_ids=[line.id], reason="row_line")


def _read_number(state: _State, like: DocLine, kind: str, spans: Sequence[Span]) -> dict[str, object]:
    """새 범위의 번호 열 — 처음 줄 만들기와 같은 계산이라 번호는 앞 조각에 남고 붙인 줄은 앞 줄의 번호를 갖는다. 번역 조항이
    물려받은 번호(pair)는 범위가 없어 다시 읽히지 않는다 — 같은 자리에서 시작하는 문장 조각이 그대로 갖는다(v1 _build_draft)."""
    signals = {seq: block.signals for seq, block in state.blocks.items()}
    number = build_number_columns(_NUMBER_KIND.get(kind, kind), spans, signals, state.texts, reads_line_starts=True)
    starts_same = bool(like.spans) and tuple(like.spans[0][:2]) == tuple(spans[0][:2])
    if starts_same and like.number_source == NUMBER_PAIR and number["number_read"] is None and kind == "sentence":
        number = {"number_read": like.number, "number_source": NUMBER_PAIR, "number_len": 0}
    return number


def _write_piece(
    state: _State, line: DocLine, like: DocLine, spans: list[Span], *, kind: str, lang: str | None,
    tokens: Sequence[MappingType[str, object]], old_spans: Sequence[Span],
) -> None:
    """줄에 새 범위를 쓴다 — 글 · 번호 열 · 언어 · 글 속 그림 자리를 범위에서 다시 읽는다. 자리 칸은 첫 범위의 블록."""
    first = state.blocks[spans[0][0]]
    text = build_unit_text(spans, state.texts)
    number = _read_number(state, like, kind, spans)
    line.kind = kind
    line.spans = [list(span) for span in spans]
    line.text = text
    line.number = str(number["number_read"]) if number["number_read"] is not None else None
    line.number_hidden_len = int(str(number["number_len"]))
    line.number_source = str(number["number_source"]) if number["number_source"] is not None else None
    line.lang = lang or detect_language(text) or like.lang
    line.block_seq, line.xml_path = spans[0][0], first.xml_path
    if kind == "cell":  # 칸 줄의 행 · 열은 첫 범위 칸의 것(v1 R33)
        line.row_index, line.col_index = first.row_index, first.col_index
    line.icon_tokens = place_tokens(tokens, old_spans, spans)


def _can_host(line: DocLine) -> bool:
    """이 줄이 아이콘 토큰을 품는가 — 줄 만들기와 같은 판정(icon_rules.can_host_icon · asis_lines.find_opener)."""
    return can_host_icon(line.kind, line.text, opens_group=find_opener(line) is not None, is_noise=line.noise_kind is not None)


def _rehost_icons(state: _State, lines: Sequence[DocLine]) -> None:
    """나누거나 붙인 줄이 아이콘을 품지 못하는 줄(제목 · 번호를 여는 줄)이 됐으면 그 토큰을 줄 만들기와 같은 규칙으로 옮긴다 — 같은
    부분의 뒤 글 줄 앞, 뒤 글 줄이 없으면 앞 글 줄 끝. 옮길 줄이 없으면 그대로 둔다(토큰을 잃지 않게). 두 쪽이 같은 자리에 아이콘을
    두어야 바뀌지 않음 판정이 흔들리지 않는다."""
    for line in lines:
        if not line.icon_tokens or _can_host(line):
            continue
        at = next(index for index, item in enumerate(state.lines) if item is line)
        md5s = [str(token["md5"]) for token in sorted(line.icon_tokens, key=lambda token: int(str(token["at"])))]
        after = next((item for item in state.lines[at + 1:] if item.part == line.part and _can_host(item)), None)
        before = next((item for item in reversed(state.lines[:at]) if item.part == line.part and _can_host(item)), None)
        host = after or before
        if host is None:
            continue
        state.touch_line(host)
        state.touch_line(line)
        if host is after:
            host.icon_tokens = [*({"at": 0, "md5": md5} for md5 in md5s), *host.icon_tokens]
        else:
            host.icon_tokens = [*host.icon_tokens, *({"at": len(host.text), "md5": md5} for md5 in md5s)]
        line.icon_tokens = []


def _list_origin(*lines: DocLine) -> list[int]:
    """나누거나 붙인 줄의 원래 줄 id들 — 이미 손질한 줄이면 그 줄의 원래 줄을 이어 적는다."""
    return list(dict.fromkeys(origin for line in lines for origin in (line.edited_from or [line.id])))


def _cut_pieces(state: _State, line: DocLine, spans: Sequence[Span], cuts: Sequence[int]) -> list[list[Span]]:
    """줄의 범위를 자리들(오름차순)에서 잘라 조각 범위 목록(앞 조각부터)으로 — 뒤 자리부터 자른다: 앞 조각의 범위는 앞부분이 그대로라
    앞 자리 값이 바뀌지 않는다. 한 자리라도 글 끝이거나 빈 조각을 남기면 전부 거절한다(422 split_at_edge)."""
    pieces: list[list[Span]] = []
    rest = list(spans)
    for at in reversed(cuts):
        located = locate_text_offset(rest, at) if 0 < at < len(line.text) else None
        if located is None:
            raise_rule(422, "split_at_edge", line_id=line.id, at=at)
        left, right = cut_spans(rest, *located, state.texts)
        if not left or not right:
            raise_rule(422, "split_at_edge", line_id=line.id, at=at)
        pieces.append(right)
        rest = left
    pieces.append(rest)
    return pieces[::-1]


async def _apply_split(state: _State, request: EditRequest) -> None:
    """한 자리(at) 또는 여러 자리(cuts)에서 나눈다 — 조각은 같은 문단에 남고 조작 한 번(되돌리기 한 번)이다. 번호는 첫 조각에 남고,
    뒤 조각들은 원래 줄의 줄 매핑을 물려받는다(새 행 — 되돌리면 지운다)."""
    line = pick_lines(state, request.line_ids)[0]
    spans = to_spans(line.spans)
    await state.load_blocks({span[0] for span in spans})
    _ensure_editable(state, [line])
    pieces = _cut_pieces(state, line, spans, request.payload.cuts or [request.payload.at or 0])
    tokens = list(line.icon_tokens or ())
    origin = _list_origin(line)
    backs: list[DocLine] = []
    for offset, piece in enumerate(pieces[1:], start=1):
        back = DocLine(
            document_id=line.document_id, paragraph_id=line.paragraph_id, order_index=line.order_index + offset, part=line.part,
            kind=line.kind, lang=line.lang, text="", hidden=line.hidden, is_ref=line.is_ref, block_seq=line.block_seq,
            xml_path=line.xml_path, table_index=line.table_index, row_index=line.row_index, col_index=line.col_index,
            icon_tokens=[], spans=[], edited_from=origin, style=line.style, heading_level=line.heading_level,
            frame_row=line.frame_row, wi_part=None, noise_kind=None, before_body=line.before_body,
            in_restarted_list=line.in_restarted_list,
        )
        # 원래 줄을 고치기 전에 쓴다 — 번호 열 읽기(_read_number)가 원래 줄의 범위를 견준다
        _write_piece(state, back, line, piece, kind=line.kind, lang=None, tokens=tokens, old_spans=spans)
        backs.append(back)
    await _shift_tail(state, line.order_index, len(backs))
    state.touch_line(line)
    _write_piece(state, line, line, pieces[0], kind=line.kind, lang=None, tokens=tokens, old_spans=spans)
    line.edited_from = origin
    state.session.add_all(backs)
    await state.session.flush()
    state.line_added.extend(backs)
    at = state.lines.index(line) + 1
    state.lines[at:at] = backs
    _rehost_icons(state, [line, *backs])
    for row in (await _load_line_rows(state, [line.id]))[line.id]:
        for back in backs:
            made = Mapping(
                bundle_id=state.bundle.id, source_kind=SOURCE_LINE, source_id=back.id, target_kind=row.target_kind,
                target_paragraph_id=row.target_paragraph_id, target_line_id=row.target_line_id, position=row.position,
                origin=row.origin, created_by=state.actor, updated_by=state.actor, **copy_written_fields(row),
            )
            state.session.add(made)
            state.mappings_added.append(made)
    # 그 줄로 보낸 행도 조각마다 — 조각 모두 같은 As-is 대상으로 간다(확인 없음, 사용자 결정 2026-12-10). 차례는 원래 행 바로 뒤
    for row in (await _load_line_targets(state, [line.id]))[line.id]:
        for back in backs:
            made = Mapping(
                bundle_id=state.bundle.id, source_kind=row.source_kind, source_id=row.source_id, target_kind=row.target_kind,
                target_line_id=back.id, position=row.position, origin=row.origin, created_by=state.actor, updated_by=state.actor,
                **copy_written_fields(row),
            )
            state.session.add(made)
            state.mappings_added.append(made)


def _find_next(state: _State, front: DocLine) -> DocLine | None:
    """붙일 수 있는 이웃(find_join_partner) — 메뉴 can_join과 같은 함수."""
    partner = find_join_partner(state.lines, state.lines.index(front))
    return partner if isinstance(partner, DocLine) else None


def _decide_merged_kind(lines: Sequence[DocLine]) -> str:
    """붙인 줄의 종류 — 칸 줄끼리면 칸, 아니면 하나라도 문장이면 문장, 모두 제목이면 제목(v1 _decide_merged_kind)."""
    kinds = {line.kind for line in lines}
    if "cell" in kinds:
        return "cell"
    return "sentence" if "sentence" in kinds else "heading"


async def _apply_join(state: _State, request: EditRequest) -> None:
    """줄을 다음 같은 언어 줄과 붙인다 — 한 문단 안에서만(다른 문단의 줄은 먼저 붙이기 · 보내기로). 뒤 줄이 사라지므로 그 줄의 매핑은
    지워진다(확인 수에 든다)."""
    picked = pick_lines(state, request.line_ids)
    front = picked[0]
    back = picked[1] if len(picked) > 1 else _find_next(state, front)
    if back is None:
        raise_rule(422, "join_not_adjacent", line_ids=[front.id])
    await state.load_blocks({span[0] for line in (front, back) for span in line.spans})
    _ensure_editable(state, [front, back])
    if front.lang != back.lang:
        raise_rule(422, "join_language_differs", line_ids=[front.id, back.id])
    is_cell_pair = "cell" in (front.kind, back.kind)
    same_cell = (
        front.kind == back.kind and front.col_index is not None
        and (front.table_index, front.row_index, front.col_index) == (back.table_index, back.row_index, back.col_index)
    )
    if _find_next(state, front) is not back or (is_cell_pair and not same_cell):
        raise_rule(422, "join_not_adjacent", line_ids=[front.id, back.id])
    if front.paragraph_id != back.paragraph_id:
        raise_rule(422, "join_not_adjacent", line_ids=[front.id, back.id], reason="paragraph")
    await _remove_line_mappings(state, [back.id])
    front_spans, back_spans = to_spans(front.spans), to_spans(back.spans)
    merged = join_close_spans(sorted([*front_spans, *back_spans], key=lambda span: (span[0], span[1])), state.texts)
    tokens = [*place_tokens(front.icon_tokens or (), front_spans, merged), *place_tokens(back.icon_tokens or (), back_spans, merged)]
    origin = _list_origin(front, back)
    kind = _decide_merged_kind([front, back])
    state.touch_line(front)
    back_order = back.order_index
    await state.remove_line(back)
    await _shift_tail(state, back_order, -1)
    _write_piece(state, front, front, merged, kind=kind, lang=front.lang, tokens=tokens, old_spans=merged)
    front.edited_from = origin
    _rehost_icons(state, [front])


# --- 줄 손질: 표 읽기 (N16-R8) ---


def _list_table_family(tables: MappingType[int, TableRef], table_index: int) -> set[int]:
    """그 표와 그 안의 표들(깊이 끝까지)."""
    family = {table_index}
    grew = True
    while grew:
        grew = False
        for table in tables.values():
            if table.parent_index in family and table.table_index not in family:
                family.add(table.table_index)
                grew = True
    return family


def _read_sort_key(line: DocLine) -> tuple[int, int, int]:
    """원문 자리 — 첫 블록, 그 안 시작 자리(범위 없는 표 자리 줄은 그 칸의 글 앞), 같은 자리면 표 자리 줄이 먼저."""
    return (line.block_seq, line.spans[0][1] if line.spans else -1, 0 if line.kind == _TABLE_KIND else 1)


def _merge_by_place(kept: Sequence[DocLine], fresh: Sequence[DocLine]) -> list[DocLine]:
    """남는 줄(안쪽 표 줄)과 새 줄을 원문 자리 차례로 합친다 — 두 목록 안의 차례는 그대로 지킨다."""
    merged: list[DocLine] = []
    at = 0
    for line in fresh:
        while at < len(kept) and _read_sort_key(kept[at]) <= _read_sort_key(line):
            merged.append(kept[at])
            at += 1
        merged.append(line)
    return [*merged, *kept[at:]]


async def parse_with_tables(state: _State, read_as: MappingType[int, str]) -> list[ParsedLine]:
    """저장된 추출을 표마다 고른 읽는 방식으로 다시 파싱한 줄 — 업로드 · 다시 읽기와 같은 파서(ingest.parse_extract_result)다."""
    result, _ = await load_extract_result(state.session, state.document.id)
    parsed = await asyncio.to_thread(
        parse_extract_result, result, state.document.lang_layout or "", state.bundle.output_lang, read_as=dict(read_as)
    )
    return parsed.lines


def _make_line(document_id: int, parsed: ParsedLine, paragraph_id: int) -> DocLine:
    return DocLine(document_id=document_id, paragraph_id=paragraph_id, **{name: getattr(parsed, name) for name in PARSED_LINE_FIELDS})


async def _apply_read_table(state: _State, request: EditRequest) -> None:
    """표 하나를 다르게 읽는다 — 그 표의 줄을 다시 세우고(안쪽 표 줄은 남긴다), 새 줄은 같은 블록을 품던 옛 줄의 문단에 든다. 사라지는
    옛 줄의 줄 매핑은 지워지고(확인), 줄이 0개가 된 문단은 지운다. WI 틀 표는 표 읽기가 없다(422 table_read_not_allowed)."""
    index, mode = request.payload.table_index, str(request.payload.read_as)
    table = state.tables.get(index if index is not None else -1)
    if table is None:
        raise_rule(404, "line_not_found", table_index=index)
    if table.is_frame:
        raise_rule(422, "table_read_not_allowed", table_index=table.table_index, value=mode, reason="frame")
    # 띠 표는 제목 줄 ↔ 칸 줄(v1 set_layout_table), 그 밖의 표는 칸 줄 ↔ 행 줄만 오간다
    allowed = (READ_HEADING, READ_PARAGRAPHS) if table.read_as_auto == READ_HEADING else (READ_PARAGRAPHS, READ_ROWS)
    if mode not in allowed:
        raise_rule(422, "table_read_not_allowed", table_index=table.table_index, value=mode)
    if mode == table.read_as:
        return
    was_rows = table.read_as == READ_ROWS
    read_as = {item.table_index: item.read_as for item in state.tables.values()} | {table.table_index: mode}
    rebuilt = await parse_with_tables(state, read_as)
    fresh = [line for line in rebuilt if line.table_index == table.table_index]
    old = [line for line in state.lines if line.table_index == table.table_index]
    family = _list_table_family(state.tables, table.table_index)
    region = [line for line in state.lines if line.table_index in family]
    state.tables_changed.append({"table_index": table.table_index, "before": table.read_as, "after": mode})
    table.read_as = mode
    if not region or not fresh:
        return  # 줄이 없는 표(빈 표)는 값만 바꾼다
    low, high = region[0].order_index, region[-1].order_index
    first_at = state.lines.index(region[0])
    fallback = state.lines[first_at - 1].paragraph_id if first_at > 0 else state.paragraphs[0].id  # 구간 바로 앞 줄의 문단
    kept = [line for line in state.lines if low <= line.order_index <= high and line.table_index != table.table_index]
    paragraph_of_block: dict[int, int] = {}
    for line in old:
        for span in line.spans:
            paragraph_of_block.setdefault(span[0], line.paragraph_id)
    placeholder = next((line.paragraph_id for line in old if line.kind == _TABLE_KIND), old[0].paragraph_id)
    made = [
        _make_line(
            state.document.id, parsed,
            placeholder if parsed.kind == _TABLE_KIND
            else next((paragraph_of_block[span[0]] for span in parsed.spans if span[0] in paragraph_of_block), 0),
        )
        for parsed in fresh
    ]
    await _remove_line_mappings(state, [line.id for line in old])
    for line in old:
        await state.remove_line(line, row_line=was_rows and _is_row_line(line))
    ordered = _merge_by_place(kept, made)
    _keep_paragraph_order(state, ordered, fallback=fallback)
    await _shift_tail(state, high, len(ordered) - (high - low + 1))
    for offset, line in enumerate(ordered):
        if line.order_index != low + offset:
            if line.id is not None:
                state.touch_line(line)
            line.order_index = low + offset
    state.session.add_all(made)
    await state.session.flush()
    state.line_added.extend(made)
    state.lines = sorted([*state.lines, *made], key=lambda line: (line.order_index, line.id))
    if table.read_as_auto == READ_HEADING:
        # 띠 표만 — 제목 줄 ↔ 칸 줄에서 아이콘을 품는 줄이 표 밖 줄과 바뀐다(칸 줄 ↔ 행 줄은 품는 줄이 그대로다)
        _refresh_icon_tokens(state, rebuilt, skip=made)
    used = {line.paragraph_id for line in state.lines}
    for paragraph in [item for item in state.paragraphs if item.id not in used]:
        await _drop_paragraph(state, paragraph)


def _keep_paragraph_order(state: _State, ordered: Sequence[DocLine], *, fallback: int) -> None:
    """다시 세운 구간의 줄이 문단 차례를 되돌아가지 않게 한다(문단은 이어진 구간) — 문단을 못 찾은 새 줄(0)은 앞 줄의 문단, 앞 줄보다
    앞선 문단을 가리키면 앞 줄의 문단을 따른다."""
    position = {paragraph.id: index for index, paragraph in enumerate(state.paragraphs)}
    running = fallback
    for line in ordered:
        paragraph_id = line.paragraph_id or running
        if position[paragraph_id] < position[running]:
            paragraph_id = running
        if line.id is not None:
            state.move_line(line, paragraph_id)
        else:
            line.paragraph_id = paragraph_id
        running = paragraph_id


def _refresh_icon_tokens(state: _State, rebuilt: Sequence[ParsedLine], *, skip: Collection[DocLine]) -> None:
    """표를 다르게 읽으면 그 표의 아이콘을 품는 줄이 표 밖의 줄과 바뀔 수 있다(띠 표의 제목 줄은 품지 못해 뒤 글 줄로 보내고, 칸 줄은
    제가 품는다 — icon_rules.can_host_icon). 표 밖 줄의 토큰도 같은 다시 세운 줄에서 받아, 같은 아이콘이 두 줄에 남거나 사라지지 않게
    한다. 범위가 그대로인 줄만 고친다(사람이 나누거나 붙인 줄은 그대로)."""
    tokens_of = {tuple(tuple(span) for span in parsed.spans): parsed.icon_tokens for parsed in rebuilt if parsed.spans}
    made = {id(line) for line in skip}
    for line in state.lines:
        if id(line) in made or not line.spans:
            continue
        tokens = tokens_of.get(tuple(tuple(span) for span in line.spans))
        if tokens is not None and tokens != line.icon_tokens:
            state.touch_line(line)
            line.icon_tokens = [dict(token) for token in tokens]


# --- label 다시 읽기 · 기록 ---


def _relabel(state: _State) -> None:
    """여는 줄이 바뀐 문단(새 문단 · 머리를 잃거나 얻은 문단 · 여는 줄을 나누거나 붙인 문단 · 다시 세운 표 줄이 연 문단)의 label ·
    label_kind · level을 파싱과 같은 판정으로 다시 읽는다 — 번호가 없으면 빈 label · none · 지금 level(새 문단은 앞 문단의 level)."""
    members: dict[int, list[int]] = {}
    for at, line in enumerate(state.lines):
        members.setdefault(line.paragraph_id, []).append(at)
    stale = []
    for index, paragraph in enumerate(state.paragraphs):
        if is_object_kind(paragraph.label_kind):
            continue  # 오브젝트는 label이 없고 종류 · 이름을 사람이 정했다 — 여는 줄(캡션 · 표 첫 칸)에서 다시 읽지 않는다
        at = next((at for at in members[paragraph.id] if state.lines[at].kind != _TABLE_KIND), members[paragraph.id][0])
        if paragraph.id in state.reread or state.openings.get(paragraph.id) != _read_opening_key(state.lines[at]):
            stale.append((index, at))
    if not stale:
        return
    # 판정 재료는 오브젝트가 없던 꼴로 — 오브젝트 줄은 바로 앞 보통 문단의 줄로 친다(파싱 때 그 문단 안에 있던 줄이다). 오브젝트를 열린
    # 문단으로 보면 그 뒤 줄 앞 번호 문단이 윗 섹션을 잃는다(build_head_context의 열린 문단 · 섹션 종류)
    normal = [paragraph for paragraph in state.paragraphs if not is_object_kind(paragraph.label_kind)]
    position = {paragraph.id: index for index, paragraph in enumerate(normal)}
    parsed_lines = []
    running = 0
    for line in state.lines:
        running = position.get(line.paragraph_id, running)
        parsed_lines.append(to_parsed_line(line, running))
    parsed_paragraphs = [
        ParsedParagraph(order_index=index, level=paragraph.level, label=paragraph.label, label_kind=paragraph.label_kind)
        for index, paragraph in enumerate(normal)
    ]
    for index, at in stale:
        paragraph = state.paragraphs[index]
        head = read_paragraph_head(parsed_lines[at], build_head_context(parsed_lines, parsed_paragraphs, at))
        label, kind, level = (head.label, head.label_kind, head.level) if head is not None else ("", KIND_NONE, paragraph.level)
        if (paragraph.label, paragraph.label_kind, paragraph.level) != (label, kind, level):
            state.touch_paragraph(paragraph)
            paragraph.label, paragraph.label_kind, paragraph.level = label, kind, level
            at_normal = position[paragraph.id]
            parsed_paragraphs[at_normal] = ParsedParagraph(order_index=at_normal, level=level, label=label, label_kind=kind)


def _list_removed_sources(snapshots: Iterable[MappingType[str, Any]]) -> list[tuple[str, int]]:
    return sorted({(snapshot["source_kind"], snapshot["source_id"]) for snapshot in snapshots})


def _build_payload(state: _State) -> dict[str, Any] | None:
    """기록 — 줄 · 문단은 바뀐 칸의 앞 값, 지운 것은 값 전부, 더한 것은 id, 매핑은 지운 행 스냅숏과 더한 행 스냅숏. 바뀐 것이 없으면 None."""
    current_lines = state.by_id
    lines_before = [
        diff for line_id, snapshot in state.line_before.items()
        if line_id in current_lines and (diff := _diff(snapshot, snapshot_line(current_lines[line_id]))) is not None
    ]
    current_paragraphs = {paragraph.id: paragraph for paragraph in state.paragraphs}
    paragraphs_before = [
        diff for paragraph_id, snapshot in state.paragraph_before.items()
        if paragraph_id in current_paragraphs
        and (diff := _diff(snapshot, snapshot_paragraph(current_paragraphs[paragraph_id]))) is not None
    ]
    shift = state.shift if state.shift and state.shift["delta"] else None
    if not (
        lines_before or state.line_removed or state.line_added or shift or paragraphs_before or state.paragraph_removed
        or state.paragraph_added or state.tables_changed or state.mappings_removed or state.mappings_added
    ):
        return None
    return {
        "lines": {"before": lines_before, "removed": state.line_removed, "added": [line.id for line in state.line_added]},
        "shift": shift,
        "paragraphs": {
            "before": paragraphs_before, "removed": state.paragraph_removed, "added": [paragraph.id for paragraph in state.paragraph_added],
        },
        "tables": state.tables_changed,
        "mappings": {"removed": state.mappings_removed, "added": [snapshot_mapping(row) for row in state.mappings_added]},
    }


def list_touched_paragraphs(payload: MappingType[str, Any], lines: Iterable[DocLine]) -> set[int]:
    """기록이 닿은 문단 — 줄이 들고 나거나 줄 값이 바뀐 문단(앞 · 뒤), label이 바뀌거나 생기거나 지워진 문단."""
    line_records = payload["lines"]
    changed = {record["id"] for record in line_records["before"]} | set(line_records["added"])
    touched = {record["paragraph_id"] for record in [*line_records["before"], *line_records["removed"]] if "paragraph_id" in record}
    touched.update(line.paragraph_id for line in lines if line.id in changed)
    paragraph_records = payload["paragraphs"]
    touched.update(record["id"] for record in [*paragraph_records["before"], *paragraph_records["removed"]])
    touched.update(paragraph_records["added"])
    return touched


async def refresh_edit_examples(state: _State, touched: Collection[int], snapshots: Iterable[dict[str, Any]]) -> None:
    """조작 · 되돌리기 뒤 AI 순위 예시를 같은 트랜잭션에서 맞춘다(N12-R1) — As-is 문서면 그 문서의 문단 전부와 사라진 문단, To-be
    문서면 닿은 문단(touched)으로 간 매핑의 As-is 문단(예시에 To-be 라벨 · 첫 줄이 든다), 어느 쪽이든 지우거나 되살린 매핑의 As-is 문단."""
    session, bundle_id, document = state.session, state.bundle.id, state.document
    if document.side == ASIS_SIDE:
        await refresh_document_examples(session, bundle_id, document.id, touched)
    keys = {(snapshot["source_kind"], snapshot["source_id"]) for snapshot in snapshots}
    targets = sorted(touched) if document.side != ASIS_SIDE else []
    for start in range(0, len(targets), MAX_IN_PARAMS):
        keys.update(
            (kind, source_id)
            for kind, source_id in await session.execute(
                select(Mapping.source_kind, Mapping.source_id).where(
                    Mapping.bundle_id == bundle_id,
                    or_(
                        Mapping.target_paragraph_id.in_(targets[start:start + MAX_IN_PARAMS]),
                        Mapping.target_line_id.in_(
                            select(DocLine.id).where(DocLine.paragraph_id.in_(targets[start:start + MAX_IN_PARAMS]))
                        ),
                    ),
                )
            )
        )
    if keys:
        await refresh_examples(session, bundle_id, await list_affected_paragraphs(session, keys))


async def _finish(state: _State, op: str, *, confirm: bool) -> EditResult:
    """문단 차례를 다시 세고 비운 문단을 지운 뒤 label을 다시 읽고 기록한다. 매핑이 지워지는데 confirm이 없으면 쓰지 않고 지울 수만
    돌려준다 — 그때는 부르는 쪽이 이 트랜잭션을 물린다."""
    session, bundle = state.session, state.bundle
    await session.flush()
    for index, paragraph in enumerate(state.paragraphs):
        if paragraph.order_index != index:
            state.touch_paragraph(paragraph)
            paragraph.order_index = index
    await session.flush()
    for paragraph in state.dropped:
        await session.delete(paragraph)
    await session.flush()
    _relabel(state)
    await session.flush()
    payload = _build_payload(state)
    if payload is None:
        return EditResult(applied=True, revision=bundle.revision, edit_id=None, mappings_removed=0, edits=0)  # 바뀐 것 없음 — 되돌릴 기록도 없다
    removed = len(state.mappings_removed)
    following = await _count_following(state)
    if removed and not confirm:
        return EditResult(
            applied=False, revision=bundle.revision, edit_id=None, mappings_removed=removed, mappings_following=following, edits=0,
        )
    # 행을 잃은 As-is 대상마다 조작 직후 남은 행 — 되돌리기가 그사이 다시 저장됐는지 견준다(mappings.undo_mappings와 같은 판정)
    payload["mappings"]["sources_after"] = await list_source_snapshots(session, bundle.id, _list_removed_sources(state.mappings_removed))
    edit = StructureEdit(document_id=state.document.id, actor=state.actor, op=op, payload=payload)
    session.add(edit)
    bundle.revision += 1
    await session.flush()
    record_event(
        session, bundle_id=bundle.id, actor=state.actor, kind=EVENT_EDIT,
        payload={
            "document_id": state.document.id, "edit_id": edit.id, "op": op,
            "lines": len(payload["lines"]["before"]) + len(state.line_removed) + len(state.line_added),
            "paragraphs": len(payload["paragraphs"]["before"]) + len(state.paragraph_removed) + len(state.paragraph_added),
            "mappings_removed": removed,
        },
    )
    await session.flush()
    await refresh_edit_examples(
        state, list_touched_paragraphs(payload, state.lines), [*state.mappings_removed, *payload["mappings"]["added"]],
    )
    return EditResult(
        applied=True, revision=bundle.revision, edit_id=edit.id, mappings_removed=removed, mappings_following=following,
    )


async def _count_following(state: _State) -> int:
    """없어진 문단에 있던 줄 가운데 남은 줄로 보낸 행 수 — 그 행은 줄을 따라 옆 문단으로 간다(지워지지 않는다)."""
    dropped = {paragraph.id for paragraph in state.dropped}
    if not dropped:
        return 0
    alive = {line.id for line in state.lines}
    moved = [line_id for line_id, before in state.line_before.items() if before.get("paragraph_id") in dropped and line_id in alive]
    if not moved:
        return 0
    return sum(len(rows) for rows in (await _load_line_targets(state, moved)).values())


_APPLY = {
    OP_NEW: _apply_new_paragraph, OP_ATTACH: _apply_attach_up, OP_SEND: _apply_send_down, OP_HIDE: _apply_visibility,
    OP_SHOW: _apply_visibility, OP_SPLIT: _apply_split, OP_JOIN: _apply_join, OP_READ_TABLE: _apply_read_table,
    OP_MAKE_OBJECT: _apply_make_object, OP_RELEASE_OBJECT: _apply_release_object, OP_RENAME: _apply_rename,
}


async def apply_edit(session: AsyncSession, bundle_id: int, actor: str, request: EditRequest) -> EditResult:
    """조작 하나(§6.1 · §6.2) — 묶음 잠금 → 문서 확인 → revision 대조 → 조작 → 기록. 응답 뒤 화면은 문단 · 매핑을 다시 읽는다."""
    bundle = await session.get(Bundle, bundle_id)
    if bundle is None:
        raise_rule(404, "bundle_not_found")
    await lock_bundle(session, bundle)
    document = await load_edit_document(session, bundle, request.document_id)
    check_revision("bundle", bundle.id, request.base_revision, bundle.revision)
    state = await load_state(session, bundle, document, actor)
    # 줄마다 여는 일괄은 제목을 대체하지 않는다 — 제목 바로 아래 줄도 제 문단이 되고 기록은 하나다(사용자 결정 2026-12-29)
    takes_title = request.op == OP_NEW and not request.payload.each and _is_below_title(state, request.line_ids)
    await _APPLY[request.op](state, request)
    result = await _finish(state, request.op, confirm=request.confirm)
    if not takes_title or result.edit_id is None:
        return result
    if any(paragraph.label for paragraph in state.paragraph_added):
        return result  # 새 문단이 제 번호를 읽었다(하위 · 같은 수준 조항) — 위 제목을 대신하지 않고 나누기만(사용자 결정 2026-12-15)
    # 둘째 기록 — 나누기는 그대로 남아 되돌리기 한 번이 이것만 푼다. 숨긴 제목 줄의 매핑은 지운다(숨기기와 같다 — 응답 mappings_removed)
    state = await load_state(session, bundle, document, actor)
    await _apply_take_title(state, request)
    second = await _finish(state, OP_HIDE, confirm=True)
    if second.edit_id is None:
        return result  # 제목 대체가 바꾼 것이 없다 — 기록은 나누기 하나(되돌리기 차례가 쓰지 않은 칸을 세지 않게)
    return second.model_copy(update={"edits": 2})



# --- 오브젝트 미리보기 (이름 창을 열 때 한 번) ---


class ObjectPreviewOut(BaseModel):
    kind: str  # table | figure
    name: str  # 이름 미리 채움(suggest_object_name) — 접두어는 그 쪽 문서 언어, 번호는 캡션 번호(없으면 접두어만)
    recent: list[str] = []  # 이 묶음의 같은 종류 오브젝트 이름 최근 둘(새것부터, 미리 채운 이름 빼고) — 누르면 이름 칸을 채운다
    n_lines: int  # 오브젝트가 될 줄 수(사이 숨은 줄 포함)
    n_captions: int
    host_label: str  # 원래 문단(H)의 label — "6.1.1이 보낸 곳을 더는 물려받지 않습니다"의 번호
    n_uninherited: int  # H의 문단 매핑을 물려받던 범위 안 내용 줄 가운데 오브젝트가 되면 잃는 수(문서째 보낸 곳은 잃지 않는다)


async def load_edit_line_document(session: AsyncSession, bundle: Bundle, line_id: int, side: str | None = None) -> Document:
    """그 줄이 든 이 묶음의 읽은 문서(side를 주면 그 쪽만) — 아니면 404 line_not_found."""
    document_id = await session.scalar(select(DocLine.document_id).where(DocLine.id == line_id))
    document = await session.get(Document, document_id) if document_id is not None else None
    if document is None or document.bundle_id != bundle.id or document.status != READY_STATUS or side not in (None, document.side):
        raise_rule(404, "line_not_found", line_ids=[line_id])
    return document


async def list_recent_object_names(session: AsyncSession, bundle_id: int, kind: str, *, skip: str) -> list[str]:
    """이 묶음(두 쪽)의 같은 종류 오브젝트 이름 최근 둘 — 새것(문단 id 큰 것)부터 겹치지 않게, skip(미리 채운 이름)은 뺀다(G-recent)."""
    names = await session.scalars(
        select(DocParagraph.name).join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id == bundle_id, DocParagraph.label_kind == kind, DocParagraph.name != "")
        .order_by(DocParagraph.id.desc()).limit(_RECENT_SCAN)
    )
    return [name for name in dict.fromkeys(names) if name != skip][:_RECENT_NAMES]


async def build_object_preview(
    session: AsyncSession, bundle: Bundle, document: Document, state: "_State", found: ObjectRange,
) -> ObjectPreviewOut:
    """이름 창의 값 — 이름 미리 채움 · 최근 둘 · 범위 수 · 물려받지 않게 되는 줄 수. Shift+N 미리보기와 게이트(object_send)가 같이 쓴다."""
    by_id = state.by_id
    host = state.find_paragraph(found.host_id)
    lost = 0
    if document.side == ASIS_SIDE:
        rows = await session.scalars(
            select(Mapping).where(
                Mapping.bundle_id == bundle.id,
                or_(
                    and_(Mapping.source_kind == SOURCE_LINE, Mapping.source_id.in_(found.line_ids)),
                    and_(Mapping.source_kind == SOURCE_PARAGRAPH, Mapping.source_id == host.id),
                    and_(Mapping.source_kind == SOURCE_DOCUMENT, Mapping.source_id == document.id),
                ),
            )
        )
        by_source = index_rows(rows)
        for line in (by_id[item] for item in found.line_ids):
            # 지금(H 안, 보통 문단)의 내용 줄 가운데 H에서 물려받던 줄 — 오브젝트가 되면 캡션 · 자리 줄도 내용이지만 지금은 물려받지 않는다
            shown = is_content_line(line, object_paragraph=False)
            targets = resolve_targets(SourceRef(line.id, host.id, document.id), by_source) if shown else []
            lost += bool(targets) and targets[0].via == SOURCE_PARAGRAPH
    name = suggest_object_name(
        [by_id[item] for item in found.caption_ids], found.kind, read_prefix_lang(document.lang_layout, bundle.output_lang),
    )
    return ObjectPreviewOut(
        kind=found.kind, name=name, recent=await list_recent_object_names(session, bundle.id, found.kind, skip=name),
        n_lines=len(found.line_ids), n_captions=len(found.caption_ids), host_label=host.label, n_uninherited=lost,
    )


async def load_object_preview(session: AsyncSession, bundle: Bundle, line_id: int) -> ObjectPreviewOut:
    """그 줄에서 오브젝트를 만들면 — 쓰기와 같은 범위 고르기(find_object_range). 못 만들면 422 object_not_allowed(사유)."""
    document = await load_edit_line_document(session, bundle, line_id)
    state = await load_state(session, bundle, document, actor="")
    found = find_object_range(state.lines, state.tables, state.paragraphs, line_id)
    if isinstance(found, str):
        raise_rule(422, "object_not_allowed", reason=found, line_ids=[line_id])
    return await build_object_preview(session, bundle, document, state, found)


# --- 되돌리기 (§6.3) ---


class UndoRequest(_StrictModel):
    document_id: DbId
    base_revision: Revision


async def _check_rehidden_mappings(state: _State, payload: MappingType[str, Any]) -> None:
    """되돌리기가 다시 숨길 줄(보이기를 되돌림)에 그 뒤 매핑이 생겼으면 409 — 숨은 줄 · 숨은 문단에는 매핑이 없어야 한다(숨기기가 지운다).
    다시 숨는 줄의 두 쪽 행과, 그 줄들로 보이는 줄이 0이 될 문단의 두 쪽 행을 본다."""
    by_id = state.by_id
    rehidden = {
        record["id"] for record in payload["lines"]["before"]
        if record.get("hidden") and (line := by_id.get(record["id"])) is not None and not line.hidden
    }
    if not rehidden:
        return
    emptied = sorted({
        by_id[line_id].paragraph_id for line_id in rehidden
        if all(member.hidden or member.id in rehidden for member in state.members(by_id[line_id].paragraph_id))
    })
    ids = sorted(rehidden)
    conditions = [
        or_(
            and_(Mapping.source_kind == SOURCE_LINE, Mapping.source_id.in_(ids[start:start + MAX_IN_PARAMS])),
            Mapping.target_line_id.in_(ids[start:start + MAX_IN_PARAMS]),
        )
        for start in range(0, len(ids), MAX_IN_PARAMS)
    ]
    if emptied:
        conditions.append(or_(
            and_(Mapping.source_kind == SOURCE_PARAGRAPH, Mapping.source_id.in_(emptied)), Mapping.target_paragraph_id.in_(emptied),
        ))
    for condition in conditions:
        if await state.session.scalar(select(Mapping.id).where(Mapping.bundle_id == state.bundle.id, condition).limit(1)) is not None:
            raise_rule(409, "undo_conflict", reason="mappings")


async def _check_undo_mappings(state: _State, payload: MappingType[str, Any]) -> None:
    """조작 뒤에 그 조작이 만든 것에 매핑이 생겼거나 물려준 매핑이 바뀌었으면 되돌리지 않는다(409 undo_conflict, reason mappings) —
    되돌리면 사람이 저장한 행이 말없이 사라진다. 다시 보내도 같으므로 화면은 알리기만 한다."""
    session, bundle_id = state.session, state.bundle.id
    added = {snapshot["id"]: snapshot for snapshot in payload["mappings"]["added"]}
    ids = sorted(added)
    current: dict[int, Mapping] = {}
    for start in range(0, len(ids), MAX_IN_PARAMS):
        current.update(
            (row.id, row) for row in await session.scalars(select(Mapping).where(Mapping.id.in_(ids[start:start + MAX_IN_PARAMS])))
        )
    if any(mapping_id not in current or not is_same_mapping(snapshot_mapping(current[mapping_id]), snapshot)
           for mapping_id, snapshot in added.items()):
        raise_rule(409, "undo_conflict", reason="mappings")
    # 행을 잃은 As-is 대상이 그 뒤 다시 저장됐으면 되살린 행과 겹친다(To-be 대상 + Deleted처럼 저장으로는 못 만드는 꼴)
    sources = _list_removed_sources(payload["mappings"]["removed"])
    if sources and not _is_same_rows(await list_source_snapshots(session, bundle_id, sources), payload["mappings"]["sources_after"]):
        raise_rule(409, "undo_conflict", reason="mappings")
    await _check_rehidden_mappings(state, payload)
    line_ids, paragraph_ids = list(payload["lines"]["added"]), list(payload["paragraphs"]["added"])
    conditions = [
        or_(
            and_(Mapping.source_kind == SOURCE_LINE, Mapping.source_id.in_(line_ids[start:start + MAX_IN_PARAMS])),
            Mapping.target_line_id.in_(line_ids[start:start + MAX_IN_PARAMS]),
        )
        for start in range(0, len(line_ids), MAX_IN_PARAMS)
    ]
    if paragraph_ids:
        conditions += [
            and_(Mapping.source_kind == SOURCE_PARAGRAPH, Mapping.source_id.in_(paragraph_ids)), Mapping.target_paragraph_id.in_(paragraph_ids),
        ]
    for condition in conditions:
        stray = await session.scalars(select(Mapping.id).where(Mapping.bundle_id == bundle_id, condition))
        if any(mapping_id not in added for mapping_id in stray):
            raise_rule(409, "undo_conflict", reason="mappings")


def _is_same_rows(current: Sequence[dict[str, Any]], recorded: Sequence[dict[str, Any]]) -> bool:
    """행 id가 같고 id마다 값이 같은가 — 지우고 다시 만든 행(새 id)도 다르다."""
    by_id = {snapshot["id"]: snapshot for snapshot in recorded}
    return len(current) == len(recorded) and all(
        snapshot["id"] in by_id and is_same_mapping(snapshot, by_id[snapshot["id"]]) for snapshot in current
    )


def _read_parsed_key(line: Any) -> tuple[Any, ...]:  # noqa: ANN401 -- DocLine · ParsedLine
    return (line.kind, line.lang, line.table_index, line.row_index, line.col_index, tuple(tuple(span) for span in line.spans))


class _Reparse:
    """되살리는 줄의 글 · 틀 표 행 글 — 원문이라 기록에 없어 저장된 추출을 지금 표 읽기로 다시 파싱해 같은 줄에서 읽는다(필요할 때 한 번)."""

    def __init__(self, state: _State) -> None:
        self.state = state
        self.found: dict[tuple[Any, ...], list[ParsedLine]] | None = None

    async def find(self, line: DocLine) -> ParsedLine | None:
        if self.found is None:
            read_as = {table.table_index: table.read_as for table in self.state.tables.values()}
            self.found = {}
            for parsed in await parse_with_tables(self.state, read_as):
                self.found.setdefault(_read_parsed_key(parsed), []).append(parsed)
        candidates = self.found.get(_read_parsed_key(line)) or []
        return candidates.pop(0) if candidates else None


async def _restore_frame_row(state: _State, line: DocLine, value: Any, reparse: _Reparse) -> None:  # noqa: ANN401 -- 기록 값
    """기록의 frame_row(빈 값은 그대로, 있던 글은 True 표시) — 같은 틀 표 행의 다른 줄, 없으면 다시 파싱한 같은 줄에서 읽는다."""
    if value is not True:
        line.frame_row = value
        return
    same_row = next(
        (other.frame_row for other in state.lines
         if other is not line and other.frame_row and (other.table_index, other.row_index) == (line.table_index, line.row_index)),
        None,
    )
    if same_row is None:
        parsed = await reparse.find(line)
        same_row = parsed.frame_row if parsed is not None else None
    line.frame_row = same_row


async def _reverse_edit(state: _State, payload: MappingType[str, Any]) -> int:
    """기록을 거꾸로 — 더한 매핑 · 줄 지우기 → 뒤 줄 밀기 거꾸로 → 지운 문단 · 표 읽기 · 줄 앞 값 · 지운 줄 · 문단 앞 값 → 더한 문단
    지우기 → 지운 매핑 되살리기(대상이 사라졌으면 건너뜀). 줄 · 문단 · 매핑은 제 id다. 지운 더한 매핑 수를 돌려준다."""
    session, document = state.session, state.document
    lines_record, paragraphs_record, mappings_record = payload["lines"], payload["paragraphs"], payload["mappings"]
    added_mappings = [snapshot["id"] for snapshot in mappings_record["added"]]
    for start in range(0, len(added_mappings), MAX_IN_PARAMS):
        for row in await session.scalars(select(Mapping).where(Mapping.id.in_(added_mappings[start:start + MAX_IN_PARAMS]))):
            await session.delete(row)
    await session.flush()  # 더한 줄을 지우기 전에 — 줄 대상 행은 줄의 FK CASCADE와 겹친다(_remove_line_mappings와 같은 까닭)
    added_lines = set(lines_record["added"])
    for line in [line for line in state.lines if line.id in added_lines]:
        await session.delete(line)
    state.lines = [line for line in state.lines if line.id not in added_lines]
    await session.flush()
    shift = payload["shift"]
    if shift:
        await _shift_tail(state, shift["after"] + shift["delta"], -shift["delta"])
    for snapshot in paragraphs_record["removed"]:
        # 0018 전에 쌓인 기록의 스냅숏에는 name이 없다 — 빈 이름(오브젝트가 아니던 문단)으로
        session.add(DocParagraph(
            id=snapshot["id"], document_id=document.id, **{name: snapshot.get(name, "") for name in _PARAGRAPH_SNAPSHOT_FIELDS},
        ))
    await session.flush()
    for change in payload["tables"]:
        state.tables[change["table_index"]].read_as = change["before"]
    reparse = _Reparse(state)
    by_id = state.by_id
    respanned: list[DocLine] = []
    for record in lines_record["before"]:
        line = by_id.get(record["id"])
        if line is None:  # 기록 뒤에 줄이 사라졌다 — 마지막 조작만 되돌리므로 다시 읽기 · 지우기 말고는 없다
            raise_rule(409, "undo_conflict", line_ids=[record["id"]])
        for name, value in record.items():
            if name not in ("id", "frame_row"):
                setattr(line, name, _copy_json(value))
        if "frame_row" in record:
            await _restore_frame_row(state, line, record["frame_row"], reparse)
        if "spans" in record:
            respanned.append(line)
    revived: list[tuple[DocLine, dict[str, Any]]] = []
    for snapshot in lines_record["removed"]:
        values = {name: _copy_json(snapshot[name]) for name in _LINE_SNAPSHOT_FIELDS}
        revived.append((DocLine(id=snapshot["id"], document_id=document.id, text="", frame_row=None, **values), snapshot))
    state.lines = sorted([*state.lines, *(line for line, _ in revived)], key=lambda line: (line.order_index, line.id))
    await state.load_blocks({span[0] for line in [*respanned, *(line for line, _ in revived)] for span in line.spans})
    for line in respanned:
        line.text = build_unit_text(line.spans, state.texts)  # 나누거나 붙인 줄은 범위 글 그대로다(_ensure_editable)
    for line, snapshot in revived:
        if snapshot.get("row_line") or not line.spans:
            parsed = await reparse.find(line)  # 행 줄(칸을 이은 글) · 표 자리 줄은 다시 파싱한 같은 줄의 글
            line.text = parsed.text if parsed is not None else build_unit_text(line.spans, state.texts)
        else:
            line.text = build_unit_text(line.spans, state.texts)
        await _restore_frame_row(state, line, snapshot["frame_row"], reparse)
    session.add_all(line for line, _ in revived)
    paragraphs = {paragraph.id: paragraph for paragraph in state.paragraphs}
    for record in paragraphs_record["before"]:
        for name, value in record.items():
            if name != "id":
                setattr(paragraphs[record["id"]], name, value)
    await session.flush()
    for paragraph_id in paragraphs_record["added"]:
        if paragraph_id in paragraphs:
            await session.delete(paragraphs[paragraph_id])
    await session.flush()
    await _restore_removed_mappings(state, mappings_record["removed"])
    return len(added_mappings)


async def _restore_removed_mappings(state: _State, snapshots: Sequence[dict[str, Any]]) -> None:
    """조작이 지운 매핑을 제 id로 — 그사이 To-be 문단(문서째 지우기 · 다시 읽기)이나 As-is 대상이 사라졌으면 그 행만 건너뛴다."""
    if not snapshots:
        return
    session = state.session
    paragraph_ids = {snapshot["target_paragraph_id"] for snapshot in snapshots if snapshot["target_paragraph_id"] is not None}
    paragraph_ids |= {snapshot["source_id"] for snapshot in snapshots if snapshot["source_kind"] == SOURCE_PARAGRAPH}
    line_ids = {snapshot["source_id"] for snapshot in snapshots if snapshot["source_kind"] == SOURCE_LINE}
    document_ids = {snapshot["source_id"] for snapshot in snapshots if snapshot["source_kind"] == SOURCE_DOCUMENT}
    # 쪽까지 본다 — 대상은 To-be 문단, 원천은 As-is 문단 · 줄 · 문서여야 한다(쪽 바꾸기가 기록을 지우지만 한 번 더 막는다)
    paragraph_sides = dict((await session.execute(
        select(DocParagraph.id, Document.side).join(Document, Document.id == DocParagraph.document_id)
        .where(DocParagraph.id.in_(paragraph_ids))
    )).all())
    alive_paragraphs = {paragraph_id for paragraph_id, side in paragraph_sides.items() if side == ASIS_SIDE}
    alive_targets = {paragraph_id for paragraph_id, side in paragraph_sides.items() if side == TOBE_SIDE}
    alive_lines = set(await session.scalars(
        select(DocLine.id).join(Document, Document.id == DocLine.document_id).where(DocLine.id.in_(line_ids), Document.side == ASIS_SIDE)
    ))
    alive_documents = set(await session.scalars(select(Document.id).where(Document.id.in_(document_ids), Document.side == ASIS_SIDE)))
    target_lines = {snapshot["target_line_id"] for snapshot in snapshots if snapshot.get("target_line_id") is not None}
    alive_target_lines = set(await session.scalars(
        select(DocLine.id).join(Document, Document.id == DocLine.document_id).where(DocLine.id.in_(target_lines), Document.side == TOBE_SIDE)
    )) if target_lines else set()
    # 표시(MARK_KINDS)의 source_id는 열쇠로 쓰는 To-be 문단이라 보지 않는다 — 줄이 옮겨 간 뒤 그 문단이 없어져도 표시는 줄을 따라 산다
    alive = {SOURCE_PARAGRAPH: alive_paragraphs, SOURCE_LINE: alive_lines, SOURCE_DOCUMENT: alive_documents}
    for snapshot in snapshots:
        target = snapshot["target_paragraph_id"]
        if target is not None and target not in alive_targets:
            continue
        target_line = snapshot.get("target_line_id")
        if target_line is not None and target_line not in alive_target_lines:
            continue
        if snapshot["source_kind"] not in MARK_KINDS and snapshot["source_id"] not in alive[snapshot["source_kind"]]:
            continue
        session.add(restore_mapping(state.bundle.id, snapshot, actor=state.actor))
    await session.flush()


async def undo_edit(session: AsyncSession, bundle_id: int, actor: str, request: UndoRequest) -> EditResult:
    """그 문서의 마지막 조작 하나를 되돌린다(§6.3) — 묶음 잠금 → 마지막 조작 · 부른 사람 확인 → revision 대조 → 거꾸로 → 기록 지우기.
    부른 사람의 조작이 아니면 409 undo_conflict(other_editor) — 남의 조작은 되돌리지 않는다(revision보다 먼저 본다: 다시 읽어도 같다)."""
    bundle = await session.get(Bundle, bundle_id)
    if bundle is None:
        raise_rule(404, "bundle_not_found")
    await lock_bundle(session, bundle)
    document = await load_edit_document(session, bundle, request.document_id)
    edit = await session.scalar(
        select(StructureEdit).where(StructureEdit.document_id == document.id).order_by(StructureEdit.id.desc()).limit(1)
    )
    if edit is None:
        raise_rule(409, "nothing_to_undo", document_id=document.id)
    if edit.actor != actor:
        raise_rule(409, "undo_conflict", reason="other_editor", edit_id=edit.id)
    check_revision("bundle", bundle.id, request.base_revision, bundle.revision)
    payload = edit.payload
    state = await load_state(session, bundle, document, actor)
    await _check_undo_mappings(state, payload)
    changed = {record["id"] for record in payload["lines"]["before"]}
    touched = {line.paragraph_id for line in state.lines if line.id in changed}  # 조작 뒤 그 줄들이 있던 문단
    removed = await _reverse_edit(state, payload)
    touched |= list_touched_paragraphs(payload, state.lines)
    await session.delete(edit)
    bundle.revision += 1
    await session.flush()
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_UNDO,
        payload={"document_id": document.id, "edit_id": edit.id, "op": edit.op, "mappings_removed": removed},
    )
    await session.flush()
    await refresh_edit_examples(state, touched, [*payload["mappings"]["removed"], *payload["mappings"]["added"]])
    return EditResult(applied=True, revision=bundle.revision, edit_id=None, mappings_removed=removed)
