"""As-is 손질(N16) — 묶음 우회 도구(열쇠 시작 · 시작 아님 · 옮기기 · 되돌려 놓기 · ⚠ 끄기), 줄 다듬기(나누기 · 붙이기 · 언어 · 잡음),
표 읽는 방식 바꾸기와 그 되돌리기. 커밋(확인이 필요해 쓰지 않았으면 롤백)은 라우터가 한다.

- 판정은 여기에 없다: 묶음 열쇠 · 차례 튐은 `asis_groups`, 줄 세우기는 `asis_lines.build_asis_lines`, 범위 계산은 `asis_spans`,
  번호 열은 `numbering.build_number_columns`. 여기는 줄의 사람 손질 값을 쓰고 같은 트랜잭션에서 `asis.rebuild_groups`를 부른다.
- 쓰기는 묶음 쓰기의 꼴(K1): 묶음 잠금 → 문서의 마지막 손질 id 대조 → revision 대조(둘 다 409 revision_conflict) → 바꾸기 →
  revision + 1 → `bundle_events` 한 줄(`asis.edit` · `asis.undo`) + `asis_edits` 한 줄. `asis_edits` 한 줄이 되돌리기 한 번이고,
  되돌리기는 그 문서의 마지막 줄을 거꾸로 적용한 뒤 그 줄을 지운다(문서마다 쌓이고 끝없이 거슬러 간다).
- 기록(payload)에는 줄 id와 바꾸기 전 값, 매핑 이동만 담는다. 원문 글은 담지 않는다 — 되살릴 줄의 글은 범위(spans)로 블록에서 다시 읽는다.
- 열쇠가 사라지는 묶음의 매핑은 그 묶음 첫 줄이 새로 든 묶음으로 옮긴다(N16-R4). 받는 묶음에 이미 매핑이 있으면 옮겨 온 줄에 줄 단위
  매핑으로 남긴다. 이런 이동이 있거나 물어야 할 것(붙이는 두 줄의 매핑이 다름 · 표 안 줄 매핑이 서로 다름)이 있으면 confirm 없이는
  쓰지 않고 무엇이 옮겨지는지만 돌려준다.
"""

import asyncio
from collections.abc import Awaitable, Callable, Collection, Iterable, Mapping as MappingType, Sequence
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app.clock import now
from app.sop.asis import GroupRebuild, load_asis_sources, load_bundle_asis, rebuild_groups
from app.sop.examples import refresh_document_examples
from app.sop.asis_groups import (
    LANG_KINDS,
    OTHER_LANG,
    find_fallback_lang,
    find_opener,
    is_content_line,
    is_outside_flow,
    list_line_keys,
    pick_visible_lines,
    read_hide_scope,
)
from app.sop.asis_lines import READ_HEADING, READ_PARAGRAPHS, READ_ROWS, AsisLineDraft, build_asis_lines
from app.sop.asis_spans import (
    Span,
    cut_spans,
    find_sentence_cuts,
    join_close_spans,
    locate_text_offset,
    place_tokens,
    to_spans,
)
from app.sop.constants import (
    ASIS_SIDE,
    GROUP_KEY_MAX,
    LINE_LANGS,
    SOURCE_GROUP,
    SOURCE_LINE,
    TABLE_READ_AS,
)
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.icon_rules import can_host_icon
from app.sop.line_hide import can_hide_lines
from app.sop.mappings import is_same_mapping, restore_mapping, snapshot_mapping
from app.sop.membership import lock_bundle
from app.sop.models import (
    AsisEdit,
    AsisGroup,
    AsisLine,
    AsisTable,
    Block,
    Bundle,
    Document,
    Extraction,
    Mapping,
)
from app.sop.numbering import NUMBER_PAIR, build_number_columns
from app.sop.schemas import NO_NUL
from app.sop.segment import build_unit_text, detect_language
from app.sop.tobe_live import split_unlisted_nodes

READY_STATUS = "ready"
EVENT_EDIT = "asis.edit"
EVENT_UNDO = "asis.undo"
WARNING_NO_OUTPUT_LANGUAGE_LINES = "no_output_language_lines"  # 문서 경고(ingest와 같은 값 — 언어를 고치면 다시 본다)
TEXT_KINDS = ("heading", "sentence", "cell")  # 나누고 붙일 수 있는 줄
# 번호 열 읽기(numbering.build_number_columns)가 아는 v1 종류 이름 — 새 표의 cell은 v1의 cell_sentence다
_NUMBER_KIND = {"cell": "cell_sentence"}
MAX_LINES = 20_000  # 한 손질이 받는 줄 id 수 — 최악 문서(7,000줄)를 통째로 고를 수 있게
MAX_GROUPS = 5_000
MAX_CUTS = 1_000  # 나누기 한 번이 받는 자리 수 — 문장마다 나누기(C5)가 긴 표 칸 하나를 문장 수만큼 자르는 데 넉넉하다
# 줄 스냅숏에 담는 칸 — 글(text)과 묶음(group_id)은 담지 않는다(글은 범위로 다시 읽고 묶음은 다시 셈한다)
_LINE_FIELDS = (
    "order_index", "part", "kind", "lang", "number", "number_hidden_len", "number_source", "is_noise", "noise_kind",
    "is_ref", "block_seq", "xml_path", "table_index", "row_index", "col_index", "icon_tokens", "spans", "opener",
    "key_start", "key_pin", "break_dismissed", "edited_from",
)

DbId = Annotated[int, Field(ge=1, le=2_147_483_647)]
Revision = Annotated[int, Field(ge=1)]
ValueText = Annotated[str, StringConstraints(max_length=GROUP_KEY_MAX), NO_NUL]
EditOp = Literal["key_start", "key_pin", "reset", "split", "join", "lang", "noise", "read_as", "dismiss"]


# --- 요청 ---


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게


class AsisEditIn(_StrictModel):
    """손질 하나 — 대상은 줄(line_ids, span이면 그 줄들의 처음부터 끝까지 **그 줄들이 든 묶음 안의** 줄 전부) · 묶음(group_ids, 그
    묶음의 모든 줄) · 표(table_index, 그 표와 안쪽 표의 모든 줄)를 더한 것이다. 화면에 보이지 않는 다른 언어 줄도 범위 · 묶음 · 표에는
    함께 든다. 범위는 다른 묶음의 줄로 번지지 않는다 — 같은 열쇠가 문서의 떨어진 곳에 다시 나와 한 묶음의 줄 사이에 다른 묶음의 줄이
    끼어 있어도 그 줄은 건드리지 않는다. 언어 바꾸기는 범위를 받지 않는다(고른 줄만 — 사이의 숨은 번역 줄까지 바뀌면 안 된다)."""

    revision: Revision
    document_id: DbId
    base_edit_id: DbId | None = None  # 화면이 읽은 그 문서의 마지막 손질 id(없으면 null)
    op: EditOp
    line_ids: Annotated[list[DbId], Field(max_length=MAX_LINES)] = []
    group_ids: Annotated[list[DbId], Field(max_length=MAX_GROUPS)] = []
    table_index: Annotated[int, Field(ge=0, le=1_000_000)] | None = None
    span: bool = False
    # key_start · key_pin은 열쇠 글(key_start의 ""는 "여기서 묶음을 열지 않음"), lang은 ko · en · neutral, noise · dismiss는 참거짓,
    # read_as는 paragraphs · rows · heading
    value: ValueText | bool | None = None
    at: Annotated[int, Field(ge=1, le=10_000_000)] | None = None  # split: 줄 글 안에서 뒤 조각이 시작하는 자리
    # split: 뒤 조각들이 시작하는 자리 여럿(오름차순 · 중복 없음, at과 함께 쓰지 않는다) — 문장마다 나누기(C5), 손질 한 번 · 되돌리기 한 번
    cuts: Annotated[list[Annotated[int, Field(ge=1, le=10_000_000)]], Field(min_length=1, max_length=MAX_CUTS)] | None = None
    keep: Literal["front", "back"] | None = None  # join: 두 줄의 매핑이 다를 때 남길 쪽
    confirm: bool = False  # 매핑이 옮겨지거나 지워지는 손질을 확인하고 보낸다

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        if not self.line_ids and not self.group_ids and self.table_index is None:
            raise ValueError("line_ids, group_ids or table_index is required")
        if self.op in ("key_start", "key_pin") and not isinstance(self.value, str):
            raise ValueError("value must be the group key text")
        if self.op == "lang" and (not isinstance(self.value, str) or self.value not in LINE_LANGS):
            raise ValueError(f"value must be one of {LINE_LANGS}")
        if self.op == "lang" and self.span:
            raise ValueError("lang takes the picked line ids, not a span")
        if self.op in ("noise", "dismiss") and not isinstance(self.value, bool):
            raise ValueError("value must be true or false")
        if self.op == "read_as" and (
            self.table_index is None or not isinstance(self.value, str) or self.value not in TABLE_READ_AS
        ):
            raise ValueError(f"table_index and a value of {TABLE_READ_AS} are required")
        is_one_line_op = not self.group_ids and self.table_index is None and not self.span
        if self.op == "split" and not (is_one_line_op and len(self.line_ids) == 1 and (self.at is None) != (self.cuts is None)):
            raise ValueError("split takes one line id and either at or cuts")
        if self.cuts is not None and self.op != "split":
            raise ValueError("cuts is only for split")
        if self.cuts is not None and any(later <= earlier for earlier, later in zip(self.cuts, self.cuts[1:], strict=False)):
            raise ValueError("cuts must be ascending without repeats")
        if self.op == "join" and not (is_one_line_op and len(self.line_ids) in (1, 2)):
            raise ValueError("join takes the front line id (and optionally the next line id)")
        return self


class AsisUndoIn(_StrictModel):
    revision: Revision
    document_id: DbId
    base_edit_id: DbId | None = None


# --- 손질 한 번의 상태 ---


@dataclass(frozen=True)
class _BlockRow:
    text: str
    signals: MappingType[str, object] | None
    xml_path: str
    row_index: int | None
    col_index: int | None


def _snapshot_line(line: AsisLine) -> dict[str, Any]:
    """줄의 값(글 · 묶음 빼고) — 되돌리기가 이 값으로 줄을 되돌리거나 되살린다. JSON 칸은 사본을 뜬다."""
    values = {name: getattr(line, name) for name in _LINE_FIELDS}
    for name in ("icon_tokens", "spans", "edited_from"):
        if values[name] is not None:
            values[name] = [dict(item) if isinstance(item, dict) else list(item) if isinstance(item, list) else item
                            for item in values[name]]
    return {"id": line.id, **values}


class _Ledger:
    """손질 한 번이 건드린 매핑 행 — 손대기 전 값과 손댄 뒤 값을 모아 기록에 싣는다(되돌리기가 그대로 되살린다)."""

    def __init__(self, session: AsyncSession, bundle_id: int, actor: str) -> None:
        self.session = session
        self.bundle_id = bundle_id
        self.actor = actor
        self.before: dict[int, dict[str, Any]] = {}  # 이 손질 전에 있던 행의 처음 값
        self.touched: dict[int, Mapping] = {}  # 손댄 뒤에도 남은 옛 행
        self.created: list[Mapping] = []

    def _note(self, row: Mapping) -> None:
        self.before.setdefault(row.id, snapshot_mapping(row))
        self.touched[row.id] = row

    def move(self, row: Mapping, kind: str, source_id: int) -> None:
        if not any(row is made for made in self.created):
            self._note(row)
        row.source_kind, row.source_id = kind, source_id
        row.updated_by, row.updated_at = self.actor, now()

    async def delete(self, rows: Iterable[Mapping]) -> None:
        for row in rows:
            if any(row is made for made in self.created):
                self.created = [made for made in self.created if made is not row]
            else:
                self._note(row)
                self.touched.pop(row.id, None)
            await self.session.delete(row)
        await self.session.flush()

    def add(self, like: Mapping, kind: str, source_id: int) -> None:
        """like와 같은 대상 · 사유 · 요약의 새 행 — 나눈 조각이 원래 줄의 매핑을 물려받고, 옮겨 온 줄에 묶음의 매핑을 남긴다."""
        row = Mapping(
            bundle_id=self.bundle_id, source_kind=kind, source_id=source_id, target_kind=like.target_kind,
            target_node_id=like.target_node_id, position=like.position, justification_extra=like.justification_extra,
            change_summary=like.change_summary, unchanged_override=like.unchanged_override, origin=like.origin,
            created_by=self.actor, updated_by=self.actor,
        )
        self.session.add(row)
        self.created.append(row)

    async def collect(
        self, old_keys: MappingType[int, str], new_keys: MappingType[int, str]
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """(손대기 전 행들, 손댄 뒤 행들) — 값이 그대로인 행은 뺀다. 묶음 행에는 그때의 묶음 열쇠(source_key)를 함께 적는다 —
        되돌린 뒤 다시 생긴 묶음의 id가 달라도 열쇠로 찾는다."""
        await self.session.flush()

        def with_key(snapshot: dict[str, Any], keys: MappingType[int, str]) -> dict[str, Any]:
            if snapshot["source_kind"] == SOURCE_GROUP:
                return {**snapshot, "source_key": keys.get(snapshot["source_id"])}
            return snapshot

        after_rows = {row_id: snapshot_mapping(row) for row_id, row in self.touched.items()}
        same = {row_id for row_id, snapshot in after_rows.items() if is_same_mapping(snapshot, self.before[row_id])}
        before = [with_key(snapshot, old_keys) for row_id, snapshot in self.before.items() if row_id not in same]
        after = [with_key(snapshot, new_keys) for row_id, snapshot in after_rows.items() if row_id not in same]
        after += [with_key(snapshot_mapping(row), new_keys) for row in self.created]
        return before, after


@dataclass
class _State:
    session: AsyncSession
    bundle: Bundle
    document: Document
    actor: str
    lines: list[AsisLine]  # 문서 차례 — 손질이 더하고 빼며 차례를 지킨다
    groups: dict[int, str]  # 손질 전 묶음 id → 열쇠
    old_group_of: dict[int, int | None]  # 손질 전 줄 id → 묶음 id
    tables: dict[int, AsisTable]
    ledger: _Ledger
    before: dict[int, dict[str, Any]] = field(default_factory=dict)  # 손댄 줄의 손질 전 값
    removed: list[dict[str, Any]] = field(default_factory=list)  # 지운 줄의 값
    added: list[AsisLine] = field(default_factory=list)
    successor: dict[int, AsisLine] = field(default_factory=dict)  # 지운 줄 id → 그 글을 이어받은 줄
    shift: dict[str, int] | None = None  # 뒤 줄들의 차례를 민 것 {after, delta}
    tables_changed: list[dict[str, Any]] = field(default_factory=list)
    question: dict[str, Any] | None = None  # 확인 없이는 쓰지 않는 까닭(붙이는 두 줄 · 표 안 줄의 매핑이 다름)
    blocks: dict[int, _BlockRow] = field(default_factory=dict)

    @property
    def by_id(self) -> dict[int, AsisLine]:
        return {line.id: line for line in self.lines}

    def touch(self, line: AsisLine) -> None:
        """줄을 고치기 전에 부른다 — 처음 값을 남긴다. 이 손질이 더한 줄은 남기지 않는다(되돌리면 그 줄은 지워진다)."""
        if not any(line is made for made in self.added):
            self.before.setdefault(line.id, _snapshot_line(line))

    def remove(self, line: AsisLine, *, row_line: bool = False) -> None:
        snapshot = self.before.pop(line.id, None) or _snapshot_line(line)
        self.removed.append({**snapshot, "row_line": True} if row_line else snapshot)
        self.lines = [item for item in self.lines if item is not line]

    def list_changed(self) -> list[dict[str, Any]]:
        """정말 바뀐 줄의 손질 전 값 — 손만 대고 같은 값을 쓴 줄은 뺀다."""
        current = self.by_id
        return [
            snapshot for line_id, snapshot in self.before.items()
            if line_id in current and snapshot != _snapshot_line(current[line_id])
        ]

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


async def get_last_edit_id(session: AsyncSession, document_id: int) -> int | None:
    """그 문서의 마지막 손질 id — 다음 손질의 base_edit_id이고 문단 Excel이 파일에 적어 대조하는 값이다."""
    return await session.scalar(select(func.max(AsisEdit.id)).where(AsisEdit.document_id == document_id))


async def load_asis_document(session: AsyncSession, bundle: Bundle, document_id: int) -> Document:
    """이 묶음의 읽은 As-is 문서 — 아니면 404 document_not_found."""
    document = await session.get(Document, document_id)
    if (
        document is None or document.bundle_id != bundle.id or document.side != ASIS_SIDE
        or document.status != READY_STATUS
    ):
        raise_rule(404, "document_not_found")
    return document


async def load_state(session: AsyncSession, bundle: Bundle, document: Document, actor: str) -> _State:
    lines = list(await session.scalars(
        select(AsisLine).where(AsisLine.document_id == document.id).order_by(AsisLine.order_index, AsisLine.id)
        .execution_options(populate_existing=True)
    ))
    groups = dict((await session.execute(
        select(AsisGroup.id, AsisGroup.key).where(AsisGroup.document_id == document.id)
    )).tuples().all())
    tables = {
        table.table_index: table
        for table in await session.scalars(
            select(AsisTable).where(AsisTable.document_id == document.id).execution_options(populate_existing=True)
        )
    }
    return _State(
        session=session, bundle=bundle, document=document, actor=actor, lines=lines, groups=groups,
        old_group_of={line.id: line.group_id for line in lines}, tables=tables,
        ledger=_Ledger(session, bundle.id, actor),
    )


async def begin_edit(
    session: AsyncSession, bundle: Bundle, *, revision: int, document_id: int, base_edit_id: int | None, actor: str,
    only_own_last: bool = False,
) -> _State:
    """손질의 앞머리(K1) — 묶음 잠금 → 문서 확인 → (되돌리기면 마지막 손질이 내 것인지) → 그 문서의 마지막 손질 id 대조 →
    revision 대조 → 줄 · 묶음 · 표 읽기.

    문서의 판을 revision보다 먼저 본다: 다른 사람이 그 문서를 손질했으면 409의 대상이 `asis_document`라 화면이 한 번에 "다시
    보내지 말고 다시 읽어 보일 것"을 안다(revision만 어긋났으면 다시 읽고 같은 판으로 이어 보낸다 — B3). 되돌리기(only_own_last)는
    마지막 손질의 주인을 판보다 먼저 본다 — 화면이 낡았든 아니든 남의 손질이면 같은 사유(undo_conflict other_editor)를 받는다.
    """
    await lock_bundle(session, bundle)
    document = await load_asis_document(session, bundle, document_id)
    last = await session.execute(
        select(AsisEdit.id, AsisEdit.actor).where(AsisEdit.document_id == document.id).order_by(AsisEdit.id.desc()).limit(1)
    )
    last_id, last_actor = last.first() or (None, None)
    if only_own_last and last_id is not None and last_actor != actor:
        # 되돌리기는 내 손질만 — 남의 손질을 내 Ctrl+Z가 지우지 않게(B3). 그 사람이 되돌리거나 내가 다시 손질한다
        raise_rule(409, "undo_conflict", edit_id=last_id, reason="other_editor")
    check_revision("asis_document", document.id, base_edit_id or 0, last_id or 0)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    return await load_state(session, bundle, document, actor)


# --- 대상 고르기 ---


def _list_table_family(tables: MappingType[int, AsisTable], table_index: int) -> set[int]:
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


def pick_lines(state: _State, body: AsisEditIn) -> list[AsisLine]:
    """손질 대상 줄(문서 차례) — 줄 · 범위 · 묶음 · 표를 더한 것. 이 문서 것이 아니면 404 asis_line_not_found.

    범위(span)는 준 줄들의 처음부터 끝까지 가운데 **그 줄들과 같은 묶음에 든 줄**만이다 — 화면은 한 묶음 안에서 이어 고른 줄의 두 끝을
    보내는데, 그 묶음의 줄 사이에 문서 차례로는 다른 묶음의 줄이 끼어 있을 수 있다(같은 열쇠가 부록에서 다시 나옴 · 옮겨 모은 줄)."""
    by_id = state.by_id
    picked: set[int] = set()
    missing = sorted(set(body.line_ids) - set(by_id))
    if missing:
        raise_rule(404, "asis_line_not_found", line_ids=missing[:10])
    if body.line_ids and body.span:
        ends = [by_id[line_id] for line_id in body.line_ids]
        low, high = min(line.order_index for line in ends), max(line.order_index for line in ends)
        groups = {line.group_id for line in ends}
        picked.update(
            line.id for line in state.lines if low <= line.order_index <= high and line.group_id in groups
        )
    else:
        picked.update(body.line_ids)
    lost_groups = sorted(set(body.group_ids) - set(state.groups))
    if lost_groups:
        raise_rule(404, "asis_line_not_found", group_ids=lost_groups[:10])
    if body.group_ids:
        wanted = set(body.group_ids)
        picked.update(line.id for line in state.lines if line.group_id in wanted)
    if body.table_index is not None:
        if body.table_index not in state.tables:
            raise_rule(404, "asis_line_not_found", table_index=body.table_index)
        family = _list_table_family(state.tables, body.table_index)
        picked.update(line.id for line in state.lines if line.table_index in family)
    return [line for line in state.lines if line.id in picked]


def clean_group_key(value: str) -> str:
    """사람이 적은 묶음 열쇠 — 앞뒤 빈 글자를 떼고 사이 빈 글자는 하나로. 비면 422 group_key_empty."""
    key = " ".join(value.split())
    if not key:
        raise_rule(422, "group_key_empty")
    return key


# --- 묶음 우회 도구 · 언어 · 잡음 (줄의 값만 바꾼다) ---


async def _apply_key_start(state: _State, body: AsisEditIn) -> None:
    picked = pick_lines(state, body)
    value = str(body.value)
    if value == "":
        # Not a group start — 고른 것 가운데 묶음을 여는 줄에만 쓴다(표를 고르면 그 표 안 번호 줄 전부)
        for line in picked:
            if (line.opener is not None or line.key_start) and line.key_start != "":
                state.touch(line)
                line.key_start = ""
        return
    key = clean_group_key(value)
    if picked:
        line = picked[0]  # Start group here는 한 줄에 쓴다 — 여럿을 골랐으면 그 첫 줄
        state.touch(line)
        line.key_start, line.key_pin = key, None  # 고정(pin)이 남으면 시작이 듣지 않는다


async def _apply_key_pin(state: _State, body: AsisEditIn) -> None:
    key = clean_group_key(str(body.value))
    for line in pick_lines(state, body):
        if line.key_pin != key:
            state.touch(line)
            line.key_pin = key


async def _apply_reset(state: _State, body: AsisEditIn) -> None:
    for line in pick_lines(state, body):
        if line.key_start is not None or line.key_pin is not None:
            state.touch(line)
            line.key_start = line.key_pin = None


async def _apply_dismiss(state: _State, body: AsisEditIn) -> None:
    for line in pick_lines(state, body):
        if line.break_dismissed != body.value:
            state.touch(line)
            line.break_dismissed = bool(body.value)


async def _apply_lang(state: _State, body: AsisEditIn) -> None:
    """고른 줄(글 줄 · 캡션)의 언어를 value로 — 화면의 Hide line(다른 언어로) · Show line(출력 언어로), To-be 구조 고침 lang과 같은 뜻.
    숨기면(value가 출력 언어의 다른 언어) 그 줄이 든 번호 묶음(매핑 단위)마다 보이는 출력 언어 줄이 하나 이상 남아야 한다 — 아니면 422
    asis_line_hide_last(line_hide.can_hide_lines — /asis 줄의 can_hide · To-be lang 검사와 같은 함수). 남지 않으면 서버가 그 묶음을 다른
    언어로 대신 보여(1차 D6) 숨긴 줄이 다시 선다 — 묶음째 빼려면 N/A. 지금 숨어 있는 줄(잡음 · 다른 언어)만 바꾸는 것은 막지 않는다."""
    output_lang = state.bundle.output_lang
    changing = [line for line in pick_lines(state, body) if line.kind in LANG_KINDS and line.lang != body.value]
    if body.value == OTHER_LANG[output_lang]:
        _check_hide(state, changing, output_lang)
    for line in changing:
        state.touch(line)
        line.lang = str(body.value)


def _check_hide(state: _State, changing: Sequence[AsisLine], output_lang: str) -> None:
    group_ids = {line.group_id for line in changing if line.group_id is not None}
    members: dict[int, list[AsisLine]] = {}
    for line in state.lines:
        if line.group_id in group_ids:
            members.setdefault(line.group_id, []).append(line)
    counts: dict[int, int] = {}
    shown: set[int] = set()
    for group_id, lines in members.items():
        counts[group_id], hideable = read_hide_scope(pick_visible_lines(lines, output_lang), output_lang)
        shown.update(line.id for line in hideable)
    hiding = [line for line in changing if line.id in shown]
    if hiding and not can_hide_lines(counts, [(line.group_id, line.lang) for line in hiding], output_lang):
        raise_rule(422, "asis_line_hide_last", line_ids=[line.id for line in hiding][:10])


def set_noise(state: _State, line: AsisLine, is_noise: bool) -> bool:
    """줄의 잡음 표시를 쓴다 — 바뀌었으면 참. 사람이 붙인 잡음은 종류가 없다(noise_kind는 자동 판정의 까닭 — 걷으면 함께 비운다)."""
    if line.is_noise == is_noise:
        return False
    state.touch(line)
    line.is_noise, line.noise_kind = is_noise, None
    return True


def sync_table_noise(state: _State, tables: Collection[int | None]) -> None:
    """표 자리 줄(글 없는 줄 — 화면에 보이지 않는다)의 잡음은 그 표의 칸 줄을 따른다: 칸 줄이 모두 잡음이면 잡음, 하나라도 아니면
    아니다. 칸 줄을 모두 잡음으로 돌렸는데 자리 줄만 남아 빈 묶음이 생기지 않게 한다(v1도 표시는 표와 칸이 함께 갖는다)."""
    for index in {index for index in tables if index is not None}:
        own = [line for line in state.lines if line.table_index == index]
        cells = [line for line in own if line.kind != "table"]
        if not cells:
            continue
        is_noise = all(line.is_noise for line in cells)
        for line in own:
            if line.kind == "table":
                set_noise(state, line, is_noise)


async def _apply_noise(state: _State, body: AsisEditIn) -> None:
    changed = [line for line in pick_lines(state, body) if set_noise(state, line, bool(body.value))]
    sync_table_noise(state, {line.table_index for line in changed})


# --- 나누기 · 붙이기 (v1 editing._plan_split · _build_draft · _build_merged_draft의 규칙) ---


def _sort_spans(spans: Iterable[Span]) -> list[Span]:
    return sorted(spans, key=lambda span: (span[0], span[1]))


def _ensure_editable(state: _State, lines: Sequence[AsisLine]) -> None:
    """나누고 붙일 수 있는 줄인가 — 글 줄(제목 · 문장 · 칸)이고 잡음이 아니며, 글이 범위 글 그대로다. 행 줄(Rows 표)은 칸 글을
    " | "로 이은 줄이라 범위로 자를 수 없다 — 표를 Paragraphs로 바꾼 뒤에 나눈다. 아니면 422 line_not_editable."""
    for line in lines:
        if line.kind not in TEXT_KINDS or line.is_noise:
            raise_rule(422, "line_not_editable", line_ids=[line.id], reason="kind")
        if build_unit_text(line.spans, state.texts) != line.text:
            raise_rule(422, "line_not_editable", line_ids=[line.id], reason="row_line")


def _read_number(state: _State, like: AsisLine, kind: str, spans: Sequence[Span]) -> dict[str, object]:
    """새 범위의 번호 열 — 처음 줄 만들기와 같은 계산이라 번호는 앞 조각에 남고 붙인 줄은 앞 줄의 번호를 갖는다. 번역 조항이
    물려받은 번호(pair)는 범위가 없어 다시 읽히지 않는다 — 같은 자리에서 시작하는 문장 조각이 그대로 갖는다(v1 _build_draft)."""
    signals = {seq: block.signals for seq, block in state.blocks.items()}
    number = build_number_columns(_NUMBER_KIND.get(kind, kind), spans, signals, state.texts, reads_line_starts=True)
    starts_same = bool(like.spans) and tuple(like.spans[0][:2]) == tuple(spans[0][:2])
    if starts_same and like.number_source == NUMBER_PAIR and number["number_read"] is None and kind == "sentence":
        number = {"number_read": like.number, "number_source": NUMBER_PAIR, "number_len": 0}
    return number


def _write_piece(state: _State, line: AsisLine, like: AsisLine, spans: list[Span], *, kind: str, lang: str | None,
                 tokens: Sequence[MappingType[str, object]], old_spans: Sequence[Span]) -> None:
    """줄에 새 범위를 쓴다 — 글 · 번호 열 · 언어 · 여는 번호 · 글 속 그림 자리를 범위에서 다시 읽는다. 자리 칸은 첫 범위의 블록."""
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
    line.opener = find_opener(line)


def _can_host(line: AsisLine) -> bool:
    """이 줄이 아이콘 토큰을 품는가 — 줄 만들기와 같은 판정(icon_rules.can_host_icon, asis_lines._can_host)."""
    return can_host_icon(line.kind, line.text, opens_group=line.opener is not None, is_noise=line.is_noise)


def _rehost_icons(state: _State, lines: Sequence[AsisLine]) -> None:
    """나누거나 붙인 줄이 아이콘을 품지 못하는 줄(제목 · 묶음을 여는 줄)이 됐으면 그 토큰을 줄 만들기와 같은 규칙으로 옮긴다 —
    같은 부분의 뒤 글 줄 앞, 뒤 글 줄이 없으면 앞 글 줄 끝(asis_lines._fold_icon_figures). 옮길 줄이 없으면 그대로 둔다(토큰을
    잃지 않게). As-is · To-be가 같은 자리에 아이콘을 두어야 바뀌지 않음 판정이 흔들리지 않는다."""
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
        state.touch(host)
        state.touch(line)
        if host is after:
            host.icon_tokens = [*({"at": 0, "md5": md5} for md5 in md5s), *host.icon_tokens]
        else:
            host.icon_tokens = [*host.icon_tokens, *({"at": len(host.text), "md5": md5} for md5 in md5s)]
        line.icon_tokens = []


def _list_origin(*lines: AsisLine) -> list[int]:
    """나누거나 붙인 줄의 원래 줄 id들 — 이미 손질한 줄이면 그 줄의 원래 줄을 이어 적는다."""
    return list(dict.fromkeys(origin for line in lines for origin in (line.edited_from or [line.id])))


async def _load_line_rows(state: _State, line_ids: Collection[int]) -> dict[int, list[Mapping]]:
    """줄 자신의 매핑 행(position 차례)."""
    found: dict[int, list[Mapping]] = {line_id: [] for line_id in line_ids}
    if not line_ids:
        return found
    rows = await state.session.scalars(
        select(Mapping)
        .where(Mapping.bundle_id == state.bundle.id, Mapping.source_kind == SOURCE_LINE, Mapping.source_id.in_(line_ids))
        .order_by(Mapping.position, Mapping.id).execution_options(populate_existing=True)
    )
    for row in rows:
        found[row.source_id].append(row)
    return found


def _list_targets(rows: Iterable[Mapping]) -> list[dict[str, object]]:
    return [{"kind": row.target_kind, "node_id": row.target_node_id} for row in rows]


def _read_target_set(rows: Iterable[Mapping]) -> frozenset[tuple[str, int | None]]:
    return frozenset((row.target_kind, row.target_node_id) for row in rows)


async def _shift_tail(state: _State, after: int, delta: int) -> None:
    """order_index가 after보다 큰 줄들을 delta만큼 민다 — 줄마다 UPDATE를 내지 않게 한 문장으로 쓰고 읽어 둔 줄의 값만 맞춘다."""
    if delta == 0:
        return
    await state.session.flush()
    await state.session.execute(
        update(AsisLine).where(AsisLine.document_id == state.document.id, AsisLine.order_index > after)
        .values(order_index=AsisLine.order_index + delta).execution_options(synchronize_session=False)
    )
    for line in state.lines:
        if line.order_index > after:
            set_committed_value(line, "order_index", line.order_index + delta)


def _cut_pieces(state: _State, line: AsisLine, spans: Sequence[Span], cuts: Sequence[int]) -> list[list[Span]]:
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


async def _apply_split(state: _State, body: AsisEditIn) -> None:
    """한 자리(at) 또는 여러 자리(cuts)에서 나눈다 — 자리가 여럿이어도 손질 한 번(되돌리기 한 번)이다. 번호는 첫 조각에 남는다."""
    line = pick_lines(state, body)[0]
    spans = to_spans(line.spans)
    await state.load_blocks({span[0] for span in spans})
    _ensure_editable(state, [line])
    pieces = _cut_pieces(state, line, spans, body.cuts or [body.at or 0])
    tokens = list(line.icon_tokens or ())
    origin = _list_origin(line)
    backs: list[AsisLine] = []
    for offset, piece in enumerate(pieces[1:], start=1):
        back = AsisLine(
            document_id=line.document_id, order_index=line.order_index + offset, part=line.part, kind=line.kind,
            lang=line.lang, text="", is_noise=False, noise_kind=None, is_ref=line.is_ref, block_seq=line.block_seq,
            xml_path=line.xml_path, table_index=line.table_index, row_index=line.row_index, col_index=line.col_index,
            icon_tokens=[], spans=[],
            # 뒤 조각은 앞 조각의 열쇠를 이어받는다 — 고정(pin)은 함께 갖고, 시작(start)은 앞 조각에만 남는다
            key_start=None, key_pin=line.key_pin, break_dismissed=False, edited_from=origin,
        )
        # 원래 줄을 고치기 전에 쓴다 — 번호 열 읽기(_read_number)가 원래 줄의 범위를 견준다
        _write_piece(state, back, line, piece, kind=line.kind, lang=None, tokens=tokens, old_spans=spans)
        backs.append(back)
    await _shift_tail(state, line.order_index, len(backs))
    state.shift = {"after": line.order_index, "delta": len(backs)}
    state.touch(line)
    _write_piece(state, line, line, pieces[0], kind=line.kind, lang=None, tokens=tokens, old_spans=spans)
    line.edited_from = origin
    state.session.add_all(backs)
    await state.session.flush()
    state.added.extend(backs)
    at = state.lines.index(line) + 1
    state.lines[at:at] = backs
    _rehost_icons(state, [line, *backs])
    # 나눈 조각은 모두 원래 줄의 매핑을 물려받는다 — 앞 조각은 제 id의 행 그대로, 뒤 조각들은 같은 행을 새로
    for row in (await _load_line_rows(state, [line.id]))[line.id]:
        for back in backs:
            state.ledger.add(row, SOURCE_LINE, back.id)


async def load_sentence_cuts(session: AsyncSession, bundle: Bundle, line_id: int) -> list[int]:
    """문장마다 나누기(C5)의 자리 — 나누기 창을 열 때만 읽는다(줄 목록에 늘 싣지 않는다). 나눌 수 없는 줄(그림 · 행 줄 · 잡음)은 빈 목록.
    이 묶음의 읽은 As-is 문서 줄이 아니면 404(asis_line_not_found · document_not_found)."""
    line = await session.get(AsisLine, line_id)
    if line is None:
        raise_rule(404, "asis_line_not_found", line_ids=[line_id])
    document = await load_asis_document(session, bundle, line.document_id)
    if line.kind not in TEXT_KINDS or line.is_noise:
        return []
    spans = to_spans(line.spans)
    extraction_id = await session.scalar(
        select(Extraction.id).where(Extraction.document_id == document.id).order_by(Extraction.id.desc()).limit(1)
    )
    texts = dict((await session.execute(
        select(Block.seq, Block.text).where(Block.extraction_id == extraction_id, Block.seq.in_({span[0] for span in spans}))
    )).tuples().all())
    if build_unit_text(spans, texts) != line.text:
        return []  # 행 줄(Rows 표) — 범위로 자를 수 없다(_ensure_editable과 같은 판정)
    return find_sentence_cuts(spans, texts)


def _find_next(state: _State, front: AsisLine) -> AsisLine | None:
    """붙일 수 있는 이웃 — 문서 차례로 바로 다음의 같은 언어 글 줄. 사이에는 다른 언어(ko ↔ en)의 글 줄과 표 자리 줄만 올 수 있다
    (한·영 번갈아 문서의 번역 줄을 건너뛴다). 그림 · 캡션 · 잡음이나 언어 없는 줄이 끼면 이웃이 아니다."""
    at = state.lines.index(front)
    for line in state.lines[at + 1:]:
        if line.kind == "table":
            continue
        if line.kind not in TEXT_KINDS or line.is_noise:
            return None
        if line.lang == front.lang:
            return line
        if "neutral" in (line.lang, front.lang):
            return None
    return None


def _decide_merged_kind(lines: Sequence[AsisLine]) -> str:
    """붙인 줄의 종류 — 칸 줄끼리면 칸, 아니면 하나라도 문장이면 문장, 모두 제목이면 제목(v1 _decide_merged_kind)."""
    kinds = {line.kind for line in lines}
    if "cell" in kinds:
        return "cell"
    return "sentence" if "sentence" in kinds else "heading"


async def _apply_join(state: _State, body: AsisEditIn) -> None:
    picked = pick_lines(state, body)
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
    rows = await _load_line_rows(state, [front.id, back.id])
    front_rows, back_rows = rows[front.id], rows[back.id]
    if _read_target_set(front_rows) != _read_target_set(back_rows):
        # 두 줄의 매핑이 다르다 — 어느 쪽을 남길지 사람이 정한다
        if body.keep is None:
            state.question = {"kind": "join", "front": _list_targets(front_rows), "back": _list_targets(back_rows)}
        if body.keep == "back":
            await state.ledger.delete(front_rows)
            for row in back_rows:
                state.ledger.move(row, SOURCE_LINE, front.id)
            back_rows = []
    await state.ledger.delete(back_rows)
    front_spans, back_spans = to_spans(front.spans), to_spans(back.spans)
    merged = join_close_spans(_sort_spans([*front_spans, *back_spans]), state.texts)
    tokens = [*place_tokens(front.icon_tokens or (), front_spans, merged), *place_tokens(back.icon_tokens or (), back_spans, merged)]
    origin = _list_origin(front, back)
    kind = _decide_merged_kind([front, back])
    state.touch(front)
    state.remove(back)
    state.successor[back.id] = front
    await state.session.delete(back)
    _write_piece(state, front, front, merged, kind=kind, lang=front.lang, tokens=tokens, old_spans=merged)
    front.edited_from = origin
    _rehost_icons(state, [front])


# --- 표 읽는 방식 (N16-R8) ---


def _read_sort_key(line: AsisLine) -> tuple[int, int, int]:
    """원문 자리 — 첫 블록, 그 안 시작 자리(범위 없는 표 자리 줄은 그 칸의 글 앞), 같은 자리면 표 자리 줄이 먼저."""
    return (line.block_seq, line.spans[0][1] if line.spans else -1, 0 if line.kind == "table" else 1)


def _merge_by_place(kept: Sequence[AsisLine], fresh: Sequence[AsisLine]) -> list[AsisLine]:
    """남는 줄(안쪽 표 줄)과 새 줄을 원문 자리 차례로 합친다 — 두 목록 안의 차례는 그대로 지킨다."""
    merged: list[AsisLine] = []
    at = 0
    for line in fresh:
        while at < len(kept) and _read_sort_key(kept[at]) <= _read_sort_key(line):
            merged.append(kept[at])
            at += 1
        merged.append(line)
    return [*merged, *kept[at:]]


def _make_line(document_id: int, draft: AsisLineDraft) -> AsisLine:
    return AsisLine(
        document_id=document_id, order_index=0, part=draft.part, kind=draft.kind, lang=draft.lang, text=draft.text,
        number=draft.number, number_hidden_len=draft.number_hidden_len, number_source=draft.number_source,
        is_noise=draft.is_noise, noise_kind=draft.noise_kind, is_ref=draft.is_ref, block_seq=draft.block_seq,
        xml_path=draft.xml_path, table_index=draft.table_index, row_index=draft.row_index, col_index=draft.col_index,
        icon_tokens=draft.icon_tokens, spans=draft.spans, opener=draft.opener,
    )


async def build_fresh_lines(state: _State, read_as: MappingType[int, str]) -> list[AsisLineDraft]:
    """저장된 추출에서 문서의 줄을 다시 세운다 — 업로드와 같은 함수에 표마다 고른 읽는 방식을 넣는다."""
    blocks, tables, md5s = await load_asis_sources(state.session, state.document.id)
    build = await asyncio.to_thread(
        build_asis_lines, blocks, tables, state.document.lang_layout or "", md5s, read_as=dict(read_as)
    )
    return build.lines


def _is_row_line(line: AsisLine) -> bool:
    return line.kind == "cell" and line.row_index is not None and line.col_index is None


async def _apply_read_as(state: _State, body: AsisEditIn) -> None:
    table = state.tables.get(body.table_index if body.table_index is not None else -1)
    if table is None:
        raise_rule(404, "asis_line_not_found", table_index=body.table_index)
    mode = str(body.value)
    # 띠 표는 제목 줄 ↔ 칸 줄(v1 set_layout_table), 그 밖의 표는 칸 줄 ↔ 행 줄만 오간다
    allowed = (READ_HEADING, READ_PARAGRAPHS) if table.read_as_auto == READ_HEADING else (READ_PARAGRAPHS, READ_ROWS)
    if mode not in allowed:
        raise_rule(422, "table_read_not_allowed", table_index=table.table_index, value=mode)
    if mode == table.read_as:
        return
    index = table.table_index
    was_rows = table.read_as == READ_ROWS
    read_as = {item.table_index: item.read_as for item in state.tables.values()} | {index: mode}
    rebuilt = await build_fresh_lines(state, read_as)
    fresh = [draft for draft in rebuilt if draft.table_index == index]
    old = [line for line in state.lines if line.table_index == index]
    family = _list_table_family(state.tables, index)
    region = [line for line in state.lines if line.table_index in family]
    if not region or not fresh:
        # 줄이 없는 표(빈 표)는 값만 바꾼다
        state.tables_changed.append({"table_index": index, "before": table.read_as, "after": mode})
        table.read_as = mode
        return
    low, high = region[0].order_index, region[-1].order_index
    kept = [line for line in state.lines if low <= line.order_index <= high and line.table_index != index]
    made = [_make_line(state.document.id, draft) for draft in fresh]
    # 사람이 정한 묶음 열쇠 · 끈 ⚠는 같은 글에서 시작하는 새 줄이 이어받는다(읽는 방식만 바꿨는데 "시작 아님"이 풀리지 않게)
    marked = {
        (span[0], span[1]): line for line in old for span in line.spans
        if line.key_start is not None or line.key_pin is not None or line.break_dismissed
    }
    starts = {(span[0], span[1]): line for line in made for span in line.spans}
    for line in made:
        source = next((marked[(span[0], span[1])] for span in line.spans if (span[0], span[1]) in marked), None)
        if source is not None:
            line.key_start, line.key_pin, line.break_dismissed = source.key_start, source.key_pin, source.break_dismissed
    rows = await _load_line_rows(state, [line.id for line in old])
    carry = _plan_table_mappings(old, rows)
    for line in old:
        state.remove(line, row_line=was_rows and _is_row_line(line))
        start = (line.spans[0][0], line.spans[0][1]) if line.spans else None
        state.successor[line.id] = starts.get(start, made[0]) if start is not None else made[0]
        await state.session.delete(line)
    ordered = _merge_by_place(kept, made)
    await _shift_tail(state, high, len(ordered) - (high - low + 1))
    state.shift = {"after": high, "delta": len(ordered) - (high - low + 1)}
    for offset, line in enumerate(ordered):
        if line.order_index != low + offset:
            if line.id is not None:
                state.touch(line)
            line.order_index = low + offset
    state.session.add_all(made)
    await state.session.flush()
    state.added.extend(made)
    state.lines = sorted([*state.lines, *made], key=lambda line: (line.order_index, line.id))
    state.tables_changed.append({"table_index": index, "before": table.read_as, "after": mode})
    table.read_as = mode
    if table.read_as_auto == READ_HEADING:
        # 띠 표만 — 제목 줄 ↔ 칸 줄에서 아이콘을 품는 줄이 표 밖 줄과 바뀐다(칸 줄 ↔ 행 줄은 품는 줄이 그대로다)
        _refresh_icon_tokens(state, rebuilt, skip=made)
    if carry is None:
        return
    if carry.template is None:
        state.question = {"kind": "table", "lines": carry.n_mapped}
    else:
        for line in made:
            if is_content_line(line) and line.lang in carry.langs:
                for row in carry.template:
                    state.ledger.add(row, SOURCE_LINE, line.id)
    await state.ledger.delete(carry.rows)


def _refresh_icon_tokens(state: _State, rebuilt: Sequence[AsisLineDraft], *, skip: Collection[AsisLine]) -> None:
    """표를 다르게 읽으면 그 표의 아이콘을 품는 줄이 표 밖의 줄과 바뀔 수 있다(띠 표의 제목 줄은 품지 못해 뒤 글 줄로 보내고, 칸 줄은
    제가 품는다 — icon_rules.can_host_icon). 표 밖 줄의 토큰도 같은 다시 세운 줄에서 받아, 같은 아이콘이 두 줄에 남거나 사라지지 않게
    한다. 범위가 그대로인 줄만 고친다(사람이 나누거나 붙인 줄은 그대로)."""
    tokens_of = {tuple(tuple(span) for span in draft.spans): draft.icon_tokens for draft in rebuilt if draft.spans}
    made = {id(line) for line in skip}
    for line in state.lines:
        if id(line) in made or not line.spans:
            continue
        tokens = tokens_of.get(tuple(tuple(span) for span in line.spans))
        if tokens is not None and tokens != line.icon_tokens:
            state.touch(line)
            line.icon_tokens = [dict(token) for token in tokens]


@dataclass(frozen=True)
class _TableCarry:
    langs: set[str]  # 매핑이 있던 줄의 언어 — 새 줄도 이 언어의 내용 줄에만 붙인다
    template: list[Mapping] | None  # 표 안 줄이 모두 같은 대상이면 그 행들, 서로 다르면 None(묻고 지운다)
    rows: list[Mapping]  # 옛 줄의 행 전부(새 줄에 붙인 뒤 지운다)
    n_mapped: int


def _plan_table_mappings(old: Sequence[AsisLine], rows: MappingType[int, list[Mapping]]) -> _TableCarry | None:
    """표 안 줄의 매핑을 표 단위로 모은다 — 매핑이 있던 줄과 같은 언어의 내용 줄이 모두 같은 대상이면 새 내용 줄마다 그 매핑을
    다시 붙이고, 서로 다르면 물은 뒤에 지운다(그 줄들은 묶음 · 문서의 매핑을 물려받는다). 줄 매핑이 없으면 None."""
    mapped = [line for line in old if rows[line.id]]
    if not mapped:
        return None
    langs = {line.lang for line in mapped}
    scope = [line for line in old if is_content_line(line) and line.lang in langs]
    target_sets = {_read_target_set(rows[line.id]) for line in [*scope, *mapped]}
    return _TableCarry(
        langs=langs, template=list(rows[mapped[0].id]) if len(target_sets) == 1 else None,
        rows=[row for line in mapped for row in rows[line.id]], n_mapped=len(mapped),
    )


_APPLY: dict[str, Callable[[_State, AsisEditIn], Awaitable[None]]] = {
    "key_start": _apply_key_start, "key_pin": _apply_key_pin, "reset": _apply_reset, "dismiss": _apply_dismiss,
    "lang": _apply_lang, "noise": _apply_noise, "split": _apply_split, "join": _apply_join, "read_as": _apply_read_as,
}


# --- 묶음 다시 맞추기 · 매핑 옮기기 · 기록 ---


async def _move_group_mappings(state: _State, rebuilt: GroupRebuild) -> list[dict[str, Any]]:
    """열쇠가 사라진 묶음의 매핑을 그 묶음 첫 줄이 새로 든 묶음으로 옮긴다(N16-R4) — 무엇을 어디로 옮겼는지 돌려준다.

    받는 묶음에 매핑이 없으면 그대로 옮기고(moved), 같은 대상이 이미 있으면 버리고(same), 다른 매핑이 있으면 옮겨 온 내용 줄에 줄
    단위 매핑으로 남긴다(lines). 첫 줄이 어느 묶음에도 들지 않게 됐으면(잡음) 매핑은 지운다(dropped).
    """
    if not rebuilt.removed:
        return []
    session, bundle_id = state.session, state.bundle.id
    group_rows: dict[int, list[Mapping]] = {}
    for row in await session.scalars(
        select(Mapping)
        .where(Mapping.bundle_id == bundle_id, Mapping.source_kind == SOURCE_GROUP, Mapping.source_id.in_(rebuilt.removed))
        .order_by(Mapping.position, Mapping.id).execution_options(populate_existing=True)
    ):
        group_rows.setdefault(row.source_id, []).append(row)
    if not group_rows:
        return []
    current = state.by_id
    key_of = dict(zip((line.id for line in state.lines), list_line_keys(state.lines), strict=True))
    members: dict[int, list[AsisLine]] = {}  # 사라진 묶음 → 그 줄들이 지금 있는 자리(지운 줄은 이어받은 줄)
    for line_id, group_id in state.old_group_of.items():
        if group_id in group_rows:
            line = current.get(line_id) or state.successor.get(line_id)
            if line is not None and line not in members.setdefault(group_id, []):
                members[group_id].append(line)
    moved: list[dict[str, Any]] = []
    for group_id, rows in group_rows.items():
        lines = sorted(members.get(group_id, []), key=lambda line: line.order_index)
        to_key = next((key_of[line.id] for line in lines if key_of.get(line.id) is not None), None)
        item: dict[str, Any] = {
            "from_key": rebuilt.removed[group_id], "to_key": to_key, "targets": _list_targets(rows), "lines": 0,
        }
        if to_key is None:
            item["mode"] = "dropped"
            await state.ledger.delete(rows)
            moved.append(item)
            continue
        to_id = rebuilt.id_of[to_key]
        there = list(await session.scalars(
            select(Mapping).where(
                Mapping.bundle_id == bundle_id, Mapping.source_kind == SOURCE_GROUP, Mapping.source_id == to_id
            )
        ))
        if not there:
            item["mode"] = "moved"
            for row in rows:
                state.ledger.move(row, SOURCE_GROUP, to_id)
            await session.flush()
        elif _read_target_set(there) == _read_target_set(rows):
            item["mode"] = "same"
            await state.ledger.delete(rows)
        else:
            came = [line for line in lines if key_of.get(line.id) == to_key and is_content_line(line)]
            own = await _load_line_rows(state, [line.id for line in came])
            bare = [line for line in came if not own[line.id]]
            for line in bare:
                for row in rows:
                    state.ledger.add(row, SOURCE_LINE, line.id)
            item["mode"], item["lines"] = "lines", len(bare)
            await state.ledger.delete(rows)
        moved.append(item)
    return moved


def _refresh_language_warning(state: _State) -> list[Any] | None:
    """문서 경고(출력 언어 줄 없음)를 줄의 지금 언어로 다시 본다 — 바뀌었으면 고치고 전 값을 돌려준다(되돌리기 재료)."""
    document = state.document
    shown = find_fallback_lang(
        (line.lang for line in state.lines if not is_outside_flow(line)), state.bundle.output_lang
    )
    warnings = [item for item in document.warnings if item.get("kind") != WARNING_NO_OUTPUT_LANGUAGE_LINES]
    if shown is not None:
        warnings.append({
            "kind": WARNING_NO_OUTPUT_LANGUAGE_LINES,
            "detail": {"output_lang": state.bundle.output_lang, "shown_lang": shown},
        })
    if warnings == list(document.warnings):
        return None
    before = list(document.warnings)
    document.warnings = warnings
    return before


async def load_document_out(state: _State, *, with_hidden: bool) -> dict[str, Any] | None:
    """바뀐 문서를 /asis와 같은 꼴로(N3-R6) — 화면이 그 문서의 묶음을 통째로 갈아 끼운다."""
    out = await load_bundle_asis(state.session, state.bundle, with_hidden=with_hidden, document_ids=[state.document.id])
    return out["documents"][0] if out["documents"] else None


async def finish_edit(state: _State, op: str, *, confirm: bool, with_hidden: bool) -> dict[str, Any]:
    """줄을 고친 뒤의 뒷일 — 묶음을 다시 맞추고, 사라진 묶음의 매핑을 옮기고, 기록 한 줄을 남긴다.

    바뀐 것이 없으면 revision도 기록도 그대로다(되돌리기 한 번을 먹지 않는다). 매핑이 옮겨지거나 물을 것이 있는데 confirm이 없으면
    `applied: false`와 무엇이 옮겨지는지만 돌려준다 — 그때는 부르는 쪽이 이 트랜잭션을 물린다.
    """
    session, bundle, document = state.session, state.bundle, state.document
    await session.flush()
    changed = state.list_changed()
    is_changed = bool(changed or state.removed or state.added or state.tables_changed)
    moved: list[dict[str, Any]] = []
    rebuilt = GroupRebuild()
    warnings_before = None
    if is_changed:
        rebuilt = await rebuild_groups(session, document.id, drop_mappings=False)
        moved = await _move_group_mappings(state, rebuilt)
        warnings_before = _refresh_language_warning(state)
    new_keys = {group_id: key for key, group_id in rebuilt.id_of.items()}
    mappings_before, mappings_after = await state.ledger.collect(state.groups, new_keys)
    if not is_changed and not mappings_before and not mappings_after:
        return {
            "applied": True, "changed": False, "revision": bundle.revision, "moved_mappings": [], "question": None,
            "document": await load_document_out(state, with_hidden=with_hidden),
        }
    # 붙이는 두 줄의 매핑이 다르면 어느 쪽을 남길지(keep)를 받아야 한다 — confirm만으로는 쓰지 않는다
    must_ask = state.question is not None and (state.question["kind"] == "join" or not confirm)
    if must_ask or (moved and not confirm):
        return {
            "applied": False, "changed": True, "revision": bundle.revision, "moved_mappings": moved,
            "question": state.question, "document": None,
        }
    edit = AsisEdit(document_id=document.id, actor=state.actor, op=op, payload={
        "lines": {"before": changed, "removed": state.removed, "added": [line.id for line in state.added]},
        "shift": state.shift, "tables": state.tables_changed,
        "groups_removed": [{"id": group_id, "key": key} for group_id, key in rebuilt.removed.items()],
        "mappings": {"before": mappings_before, "after": mappings_after}, "moved_mappings": moved,
        "warnings_before": warnings_before,
    })
    session.add(edit)
    bundle.revision += 1
    await session.flush()
    record_event(
        session, bundle_id=bundle.id, actor=state.actor, kind=EVENT_EDIT,
        payload={
            "document_id": document.id, "edit_id": edit.id, "op": op,
            "lines": len(changed) + len(state.removed) + len(state.added), "mappings_moved": len(moved),
        },
    )
    await session.flush()
    # 묶음 글 · 매핑이 바뀌었을 수 있다 — AI 순위의 예시를 같은 트랜잭션에서 맞춘다(N12-R1)
    await refresh_document_examples(session, bundle.id, document.id, rebuilt.removed)
    return {
        "applied": True, "changed": True, "revision": bundle.revision, "moved_mappings": moved, "question": None,
        "document": await load_document_out(state, with_hidden=with_hidden),
    }


async def apply_edit(
    session: AsyncSession, bundle: Bundle, body: AsisEditIn, *, actor: str, with_hidden: bool = False
) -> dict[str, Any]:
    """As-is 손질 하나(N16-R2 · R5~R8) — 응답은 바뀐 문서의 묶음 전체와 옮겨진 매핑이다."""
    state = await begin_edit(
        session, bundle, revision=body.revision, document_id=body.document_id, base_edit_id=body.base_edit_id, actor=actor
    )
    await _APPLY[body.op](state, body)
    return await finish_edit(state, body.op, confirm=body.confirm, with_hidden=with_hidden)


# --- 되돌리기 ---


async def _restore_lines(state: _State, snapshots: Sequence[dict[str, Any]], read_as: MappingType[int, str]) -> dict[int, int]:
    """지웠던 줄을 되살린다 — 글은 범위로 블록에서 다시 읽고(행 줄은 그 표를 행으로 다시 세워 같은 범위의 줄에서), id는 제 id로
    (그사이 다른 줄이 그 id를 받았으면 새 id — sqlite만 지운 id를 다시 쓴다). 달라진 id의 옛 → 새 표를 돌려준다."""
    if not snapshots:
        return {}
    session = state.session
    await state.load_blocks({span[0] for snapshot in snapshots for span in snapshot["spans"]})
    row_texts: dict[tuple[tuple[int, ...], ...], str] = {}
    if any(snapshot.get("row_line") for snapshot in snapshots):
        row_texts = {
            tuple(tuple(span) for span in draft.spans): draft.text for draft in await build_fresh_lines(state, read_as)
        }
    ids = [snapshot["id"] for snapshot in snapshots]
    taken = set(await session.scalars(select(AsisLine.id).where(AsisLine.id.in_(ids))))
    made: list[tuple[int, AsisLine]] = []
    for snapshot in snapshots:
        spans = snapshot["spans"]
        text = build_unit_text(spans, state.texts)
        if snapshot.get("row_line"):
            text = row_texts.get(tuple(tuple(span) for span in spans), text)
        line = AsisLine(
            id=None if snapshot["id"] in taken else snapshot["id"], document_id=state.document.id, text=text,
            **{name: snapshot[name] for name in _LINE_FIELDS},
        )
        session.add(line)
        made.append((snapshot["id"], line))
    await session.flush()
    state.lines.extend(line for _, line in made)
    return {old_id: line.id for old_id, line in made if line.id != old_id}


async def _count_stray_mappings(
    session: AsyncSession, bundle_id: int, kind: str, source_ids: Collection[int], known: Collection[int]
) -> int:
    """그 대상을 가리키는 매핑 가운데 이 손질이 남긴 것이 아닌 행의 수."""
    if not source_ids:
        return 0
    query = select(func.count()).select_from(Mapping).where(
        Mapping.bundle_id == bundle_id, Mapping.source_kind == kind, Mapping.source_id.in_(source_ids)
    )
    if known:
        query = query.where(Mapping.id.not_in(known))
    return await session.scalar(query) or 0


async def _find_lost_nodes(session: AsyncSession, edit_id: int, snapshots: Sequence[dict[str, Any]]) -> set[int]:
    """기록의 매핑 행이 가리키던 To-be 마디 가운데 지금은 없는 것 — 손질 뒤에 To-be 문서를 지웠거나 As-is로 옮겼다. 그 행은 마디와
    함께 사라졌고(FK CASCADE) 되살릴 수도 없다(mappings.undo_mappings의 잃은 참조 판정과 같은 까닭).

    앞 섹션에 합쳐 숨긴 마디는 잃은 것이 아니다 — 그 마디의 매핑은 합치기가 앞 섹션으로 옮겨 두었다. 기록 대상(숨긴 마디)과 지금
    대상(앞 섹션)이 달라 매핑 되돌리기처럼 409 undo_conflict(reason tobe_merged)로 멈춘다 — 합치기를 먼저 되돌리면 된다."""
    node_ids = {snapshot["target_node_id"] for snapshot in snapshots if snapshot["target_node_id"] is not None}
    gone, merged = await split_unlisted_nodes(session, node_ids)
    if merged:
        raise_rule(409, "undo_conflict", edit_id=edit_id, reason="tobe_merged", node_ids=sorted(merged)[:10])
    return gone


async def undo_edit(
    session: AsyncSession, bundle: Bundle, body: AsisUndoIn, *, actor: str, with_hidden: bool = False
) -> dict[str, Any]:
    """그 문서의 마지막 손질을 되돌린다(N16-R10) — 줄 · 표 · 묶음 · 옮겨진 매핑까지 그 손질 앞의 모습으로, 그리고 그 기록을 지운다.
    그 손질이 다른 사람의 것이면 409 undo_conflict(reason other_editor) — 되돌리기는 내 손질만이다(판 · revision 대조보다 먼저).

    그 손질이 남긴 매핑 행이 그사이 바뀌었거나, 되돌리면 사라질 줄 · 묶음에 그 뒤에 준 매핑이 있으면 409 undo_conflict — 매핑을
    먼저 되돌리거나 걷은 뒤에 되돌린다. 되돌릴 손질이 없으면 422 nothing_to_undo. 그사이 대상 To-be 마디가 지워진 매핑은 충돌로
    치지 않고 되살리지도 않는다 — 줄 · 표 · 묶음은 그대로 되돌린다(마디 하나가 사라졌다고 그 문서의 되돌리기가 막히지 않게). 대상 마디가
    앞 섹션에 합쳐졌으면(숨김) 409 undo_conflict(reason tobe_merged) — 합치기를 먼저 되돌린다.
    """
    state = await begin_edit(
        session, bundle, revision=body.revision, document_id=body.document_id, base_edit_id=body.base_edit_id, actor=actor,
        only_own_last=True,
    )
    document = state.document
    edit = await session.scalar(
        select(AsisEdit).where(AsisEdit.document_id == document.id).order_by(AsisEdit.id.desc()).limit(1)
        .execution_options(populate_existing=True)
    )
    if edit is None:
        raise_rule(422, "nothing_to_undo")
    payload = edit.payload
    after: list[dict[str, Any]] = payload["mappings"]["after"]
    after_ids = [snapshot["id"] for snapshot in after]
    lost_nodes = await _find_lost_nodes(session, edit.id, [*after, *payload["mappings"]["before"]])
    left = {
        row.id: row
        for row in await session.scalars(
            select(Mapping).where(Mapping.bundle_id == bundle.id, Mapping.id.in_(after_ids))
            .execution_options(populate_existing=True)
        )
    } if after_ids else {}
    # 그 손질이 남긴 행이 그사이 바뀌었으면 멈춘다 — 대상 마디가 지워져(To-be 문서를 지움 · As-is로 옮김) 함께 사라진 행은 바뀐 것이 아니다
    if any(
        snapshot["target_node_id"] not in lost_nodes
        and (snapshot["id"] not in left or not is_same_mapping(snapshot_mapping(left[snapshot["id"]]), snapshot))
        for snapshot in after
    ):
        raise_rule(409, "undo_conflict", edit_id=edit.id, reason="mappings")
    added_ids: list[int] = payload["lines"]["added"]
    if await _count_stray_mappings(session, bundle.id, SOURCE_LINE, added_ids, after_ids):
        raise_rule(409, "undo_conflict", edit_id=edit.id, reason="mappings")

    # 줄 — 더한 줄을 지우고, 밀었던 차례를 되밀고, 지운 줄을 되살리고, 고친 줄을 전 값으로
    by_id = state.by_id
    for line_id in added_ids:
        line = by_id.get(line_id)
        if line is not None:
            await session.delete(line)
    state.lines = [line for line in state.lines if line.id not in set(added_ids)]
    await session.flush()
    shift = payload.get("shift")
    if shift:
        await _shift_tail(state, shift["after"] + shift["delta"], -shift["delta"])
    for change in payload.get("tables", []):
        state.tables[change["table_index"]].read_as = change["before"]
    read_as = {table.table_index: table.read_as for table in state.tables.values()}
    line_ids = await _restore_lines(state, payload["lines"]["removed"], read_as)
    before_lines: list[dict[str, Any]] = payload["lines"]["before"]
    await state.load_blocks({span[0] for snapshot in before_lines for span in snapshot["spans"]})
    by_id = state.by_id
    for snapshot in before_lines:
        line = by_id[snapshot["id"]]
        if [list(span) for span in line.spans] != snapshot["spans"]:
            line.text = build_unit_text(snapshot["spans"], state.texts)
        for name in _LINE_FIELDS:
            setattr(line, name, snapshot[name])
    state.lines.sort(key=lambda line: (line.order_index, line.id))
    await session.flush()

    # 묶음 — 되돌리면 사라질 묶음에 그 뒤에 준 매핑이 있으면 멈춘다. 사라졌던 묶음은 제 id로 되살린 뒤 다시 맞춘다
    wanted = {key for key in list_line_keys(state.lines) if key is not None}
    stale = [group_id for group_id, key in state.groups.items() if key not in wanted]
    if await _count_stray_mappings(session, bundle.id, SOURCE_GROUP, stale, after_ids):
        raise_rule(409, "undo_conflict", edit_id=edit.id, reason="mappings")
    lost = [item for item in payload.get("groups_removed", []) if item["key"] in wanted and item["key"] not in state.groups.values()]
    if lost:
        taken = set(await session.scalars(select(AsisGroup.id).where(AsisGroup.id.in_([item["id"] for item in lost]))))
        session.add_all(
            AsisGroup(id=item["id"], document_id=document.id, key=item["key"], order_index=0, n_content_lines=0)
            for item in lost if item["id"] not in taken
        )
        await session.flush()
    rebuilt = await rebuild_groups(session, document.id, drop_mappings=False)

    # 매핑 — 그 손질이 남긴 행을 지우고 손대기 전 행을 되살린다
    for row in left.values():
        await session.delete(row)
    await session.flush()
    for snapshot in payload["mappings"]["before"]:
        if snapshot["target_node_id"] in lost_nodes:
            continue  # 그 마디가 그사이 지워졌다 — 되살릴 곳이 없다(마디를 지우면 그 매핑도 지워지는 것과 같은 결과)
        source_id = snapshot["source_id"]
        if snapshot["source_kind"] == SOURCE_GROUP:
            source_id = rebuilt.id_of.get(snapshot.get("source_key"), source_id)
        elif snapshot["source_kind"] == SOURCE_LINE:
            source_id = line_ids.get(source_id, source_id)
        session.add(restore_mapping(bundle.id, snapshot, actor=actor, source_id=source_id))
    if payload.get("warnings_before") is not None:
        document.warnings = payload["warnings_before"]
    await session.delete(edit)
    bundle.revision += 1
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_UNDO,
        payload={"document_id": document.id, "edit_id": edit.id, "op": edit.op},
    )
    await session.flush()
    await refresh_document_examples(session, bundle.id, document.id, rebuilt.removed)
    return {
        "applied": True, "changed": True, "revision": bundle.revision, "moved_mappings": [], "question": None,
        "document": await load_document_out(state, with_hidden=with_hidden),
    }
