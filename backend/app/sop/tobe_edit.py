"""To-be 구조 고침(2026-12-06 명세 §4) — 경계 옮기기(move_lines) · 새 섹션 시작(promote) · 섹션 합치기(demote — 앞 섹션 또는 윗섹션) · 번호 제목
고치기(relabel) · 섹션 안 묶음 시작(start_group) · 묶음 닫기(drop_group, G2) · 줄 숨기기 · 보이기(lang, C2 — As-is와 같은 Hide line · Show line)와
그 되돌리기. 커밋(확인이 필요해 쓰지 않았으면 롤백)은 라우터가 한다.

- 불변식: 문서 안 줄 차례(tobe_lines.order_index)는 바뀌지 않는다 — 고침은 줄의 마디(node_id), 마디의 부모 · 나무 차례 · 라벨 · 제목 ·
  숨김만 바꾼다. 그래서 경계 옮기기는 경계에 닿은 연속 줄만, 새 섹션은 그 줄부터 섹션 끝까지, 합치기는 바로 앞 형제 섹션, 앞 형제가 없는 첫 자식이면 윗섹션으로만 간다.
- 판정은 여기에 없다: 경계 · 합칠 곳은 `tobe_structure`, 줄의 섹션은 `tobe_tree.find_section_node`, 번호 꼴은
  `tobe_tree.parse_node_label` · `read_head_label`. `/tobe` 읽기(demote_into · edge)도 같은 함수를 쓴다(G15).
- 쓰기는 묶음 쓰기의 꼴(K1): 묶음 잠금 → 문서의 마지막 고침 id 대조(409 revision_conflict, entity tobe_document) → revision 대조 →
  바꾸기 → revision + 1 → `bundle_events` 한 줄(tobe.edit · tobe.undo) + `tobe_edits` 한 줄. 되돌리기는 문서마다 마지막 줄부터,
  내 고침만이다(As-is 손질과 같다).
- 기록(payload)에는 줄 · 마디 id와 바꾸기 전 값, 옮긴 매핑 행만 — 원문 글은 담지 않는다(새 섹션의 제목은 마디 행에만 있고 되돌리면
  행째 지운다).
- 합치기는 합쳐지는 섹션의 매핑을 앞 섹션으로 옮긴다(사용자 결정 2026-12-06 Q1) — 같은 As-is 대상이 앞 섹션에도 보내져 있으면
  하나로(앞 섹션 것을 남긴다). 매핑이 옮겨지면 confirm 없이는 쓰지 않는다. 새 섹션을 되돌릴 때 그 섹션에 보낸 매핑도 같은 규칙으로
  원래 섹션에 돌아간다(역시 confirm).
- 묶음 시작은 그 줄부터 다음 묶음 시작(또는 섹션 끝)까지를 새 줄 마디(경로 `<섹션 경로>/edit:<고침 id>`, 라벨 · 번호 마디는 열쇠)로 옮긴다 —
  매핑은 그대로(섹션 · 나뉜 묶음에 남는다). 묶음 닫기는 줄을 앞 묶음(없으면 섹션)으로 보내고 마디를 합치기처럼 숨기며, 그 묶음에 보낸
  매핑을 같은 곳으로 옮긴다(confirm). 되돌리기는 각각 새 섹션 · 합치기의 되돌리기와 같은 길이다.
"""

from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app.clock import now
from app.sop.asis_edit import clean_group_key
from app.sop.constants import TOBE_SIDE
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.examples import refresh_examples
from app.sop.line_hide import can_hide_lines
from app.sop.mapping_rules import SourceKey
from app.sop.mappings import (
    is_same_mapping,
    list_affected_groups,
    list_source_snapshots,
    restore_mapping,
    snapshot_mapping,
)
from app.sop.membership import lock_bundle
from app.sop.models import Bundle, Document, Mapping, TobeEdit, TobeLine, TobeNode
from app.sop.schemas import NO_NUL
from app.sop.tobe import list_bundle_tobe, load_title_line_ids
from app.sop.tobe_structure import (
    NEW_PATH_SEGMENT,
    count_node_lines,
    is_group_key_taken,
    is_new_path_too_deep,
    leaves_section_empty,
    list_lang_runs,
    map_group_drop_targets,
    map_group_start_blocks,
    map_merge_targets,
    map_node_sections,
    map_promote_blocks,
)
from app.sop.tobe_tree import (
    KIND_HEADING,
    LABEL_MAX_CHARS,
    LEVEL_LINE,
    TITLE_MAX_CHARS,
    parse_node_label,
    read_head_label,
    read_line_title,
)

READY_STATUS = "ready"
EVENT_EDIT = "tobe.edit"
EVENT_UNDO = "tobe.undo"
MAX_MOVE_LINES = 2_000  # 경계 옮기기 한 번이 받는 줄 수 — 섹션 하나의 줄을 통째로 옮길 수 있게

DbId = Annotated[int, Field(ge=1, le=2_147_483_647)]
Revision = Annotated[int, Field(ge=1)]
LabelText = Annotated[str, StringConstraints(max_length=LABEL_MAX_CHARS), NO_NUL]
TitleText = Annotated[str, StringConstraints(max_length=TITLE_MAX_CHARS), NO_NUL]
TobeEditOp = Literal["move_lines", "promote", "demote", "relabel", "start_group", "drop_group", "lang"]
# 사람이 적는 묶음 열쇠 — 마디 라벨 칸 길이(LABEL_MAX_CHARS). 손질(빈 글자 접기 · 비면 group_key_empty)은 As-is와 같은 clean_group_key
GroupKeyText = Annotated[str, StringConstraints(max_length=LABEL_MAX_CHARS), NO_NUL]


# --- 요청 ---


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게


class TobeEditIn(_StrictModel):
    """구조 고침 하나. move_lines는 line_ids(경계에 닿은 연속 줄 — 언어마다) + direction, promote는 line_ids(새 섹션 머리가 될 줄 —
    언어마다 하나, 첫 줄의 언어가 아랫마디를 가른다) + label(없으면 첫 줄 머리 번호를 읽는다), demote는 node_id(합쳐질 섹션 — 합칠 곳은 서버가 정한다),
    relabel은 node_id + label · title_ko · title_en 가운데 하나 이상, start_group은 line_ids(묶음 출력 언어 줄 하나) + key, drop_group은
    node_id(닫을 묶음 — 줄이 갈 곳은 서버가 정한다), lang은 line_ids(고른 줄 그대로 — 범위가 아니다) + value(보이기는 출력 언어, 숨기기는
    다른 언어 — As-is 손질의 lang과 같은 꼴)."""

    revision: Revision
    document_id: DbId
    base_edit_id: DbId | None = None  # 화면이 읽은 그 문서의 마지막 고침 id(/tobe의 last_edit.id, 없으면 null)
    op: TobeEditOp
    line_ids: Annotated[list[DbId], Field(max_length=MAX_MOVE_LINES)] = []
    direction: Literal["prev", "next"] | None = None
    node_id: DbId | None = None
    label: LabelText | None = None
    title_ko: TitleText | None = None
    title_en: TitleText | None = None
    key: GroupKeyText | None = None  # start_group의 묶음 열쇠 — Excel Step No. 앞 글자(`4 (Appendix 4)`)
    value: Literal["ko", "en"] | None = None  # lang의 바꿀 언어(OUTPUT_LANGS)
    confirm: bool = False  # 매핑이 옮겨지는 고침을 확인하고 보낸다

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        if self.op == "move_lines" and (not self.line_ids or self.direction is None):
            raise ValueError("move_lines takes line_ids and direction")
        if self.op == "promote" and not 1 <= len(self.line_ids) <= 2:
            raise ValueError("promote takes one line id per language (one or two)")
        if self.op == "start_group" and (len(self.line_ids) != 1 or self.key is None):
            raise ValueError("start_group takes one line id and key")
        if self.op == "lang" and (not self.line_ids or self.value is None):
            raise ValueError("lang takes line_ids and value")
        if self.op in ("demote", "relabel", "drop_group") and self.node_id is None:
            raise ValueError(f"{self.op} takes node_id")
        if self.op == "relabel" and self.label is None and self.title_ko is None and self.title_en is None:
            raise ValueError("relabel takes label, title_ko or title_en")
        return self


class TobeUndoIn(_StrictModel):
    revision: Revision
    document_id: DbId
    base_edit_id: DbId | None = None
    confirm: bool = False  # 되돌리면 새 섹션에 보낸 매핑이 원래 섹션으로 옮겨질 때


# --- 고침 한 번의 상태 ---


@dataclass
class _State:
    session: AsyncSession
    bundle: Bundle
    document: Document
    actor: str
    nodes: dict[int, TobeNode]  # 숨긴 마디까지(되돌리기 재료)
    lines: dict[int, TobeLine]
    payload: dict[str, Any] = field(default_factory=dict)
    touched: set[int] = field(default_factory=set)  # 건드린 마디 — 화면의 "고침" 표시(payload.nodes)
    moved: list[dict[str, Any]] = field(default_factory=list)  # 옮긴 매핑(확인 창 · 기록)
    mappings_before: list[dict[str, Any]] = field(default_factory=list)  # 이 고침이 건드린 매핑 행의 처음 값
    moved_rows: list[Mapping] = field(default_factory=list)  # 옮겨 남은 행(기록의 after)
    after_edit: list[Callable[[int], None]] = field(default_factory=list)  # 고침 id를 받은 뒤 할 일(새 경로 · 숨김 표시)
    changed: bool = True

    def live_nodes(self) -> dict[int, TobeNode]:
        return {node_id: node for node_id, node in self.nodes.items() if node.retired_edit_id is None}


async def get_last_edit(session: AsyncSession, document_id: int) -> tuple[int | None, str | None]:
    """그 문서의 마지막 구조 고침 (id, 한 사람) — 없으면 (None, None)."""
    row = (await session.execute(
        select(TobeEdit.id, TobeEdit.actor).where(TobeEdit.document_id == document_id).order_by(TobeEdit.id.desc()).limit(1)
    )).first()
    return (row.id, row.actor) if row is not None else (None, None)


async def begin_edit(
    session: AsyncSession, bundle: Bundle, *, revision: int, document_id: int, base_edit_id: int | None, actor: str,
    only_own_last: bool = False,
) -> _State:
    """고침의 앞머리(K1) — 묶음 잠금 → 이 묶음의 읽은 To-be 문서인지(404 document_not_found) → (되돌리기면 마지막 고침이 내 것인지)
    → 그 문서의 마지막 고침 id 대조 → revision 대조 → 마디(숨긴 것까지) · 줄 읽기. 문서의 판을 revision보다 먼저 본다 — 다른 사람이
    그 문서를 고쳤으면 화면이 "다시 읽어 보일 것"을 안다(asis_edit.begin_edit와 같은 차례)."""
    await lock_bundle(session, bundle)
    document = await session.get(Document, document_id)
    if (
        document is None or document.bundle_id != bundle.id or document.side != TOBE_SIDE
        or document.status != READY_STATUS
    ):
        raise_rule(404, "document_not_found")
    last_id, last_actor = await get_last_edit(session, document.id)
    if only_own_last and last_id is not None and last_actor != actor:
        raise_rule(409, "undo_conflict", edit_id=last_id, reason="tobe_other_editor")
    check_revision("tobe_document", document.id, base_edit_id or 0, last_id or 0)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    nodes = {
        node.id: node
        for node in await session.scalars(
            select(TobeNode).where(TobeNode.document_id == document.id).execution_options(populate_existing=True)
        )
    }
    lines = {
        line.id: line
        for line in await session.scalars(
            select(TobeLine).join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id == document.id).execution_options(populate_existing=True)
        )
    }
    return _State(session=session, bundle=bundle, document=document, actor=actor, nodes=nodes, lines=lines)


def _pick_lines(state: _State, line_ids: Sequence[int]) -> list[TobeLine]:
    """이 문서의 줄(준 차례) — 아니면 404 tobe_line_not_found."""
    missing = sorted(set(line_ids) - set(state.lines))
    if missing:
        raise_rule(404, "tobe_line_not_found", line_ids=missing[:10])
    return [state.lines[line_id] for line_id in dict.fromkeys(line_ids)]


def _pick_live_node(state: _State, node_id: int | None) -> TobeNode:
    """이 문서의 보이는 마디 — 아니면 404 tobe_node_not_found."""
    node = state.nodes.get(node_id) if node_id is not None else None
    if node is None or node.retired_edit_id is not None:
        raise_rule(404, "tobe_node_not_found", node_id=node_id)
    return node


def _flatten(text: str) -> str:
    return " ".join(text.split())


# --- 경계 옮기기 ---


def _apply_move_lines(state: _State, body: TobeEditIn) -> None:
    """경계에 닿은 연속 줄을 앞(뒤) 섹션으로 — 줄은 언어 줄 차례에서 바로 앞(뒤) 줄의 마디로 간다(마디 안 줄이 이어진 채로).
    고른 줄은 모두 한 섹션 것이고, 언어마다 이어져 있고, 그 끝이 섹션 경계에 닿아야 하고, 보낸 뒤 섹션에 그 언어 줄이 남아야 한다
    (tobe_structure.leaves_section_empty — 매핑이 걸린 빈 섹션을 만들지 않는다) — 아니면 422 tobe_line_not_at_edge."""
    picked = _pick_lines(state, body.line_ids)
    section_of = map_node_sections(state.live_nodes())
    sections = {section_of.get(line.node_id) for line in picked}
    if len(sections) != 1 or None in sections:
        raise_rule(422, "tobe_line_not_at_edge", line_ids=body.line_ids[:10], reason="section")
    own = sections.pop()
    picked_ids = {line.id for line in picked}
    moves: list[tuple[TobeLine, int]] = []
    for run in list_lang_runs(state.lines.values()).values():
        at = [index for index, line in enumerate(run) if line.id in picked_ids]
        if not at:
            continue
        low, high = at[0], at[-1]
        if at != list(range(low, high + 1)):
            raise_rule(422, "tobe_line_not_at_edge", line_ids=body.line_ids[:10], reason="not_contiguous")
        neighbor_at = low - 1 if body.direction == "prev" else high + 1
        neighbor = run[neighbor_at] if 0 <= neighbor_at < len(run) else None
        target = section_of.get(neighbor.node_id) if neighbor is not None else None
        if neighbor is None or target is None or target == own:
            raise_rule(422, "tobe_line_not_at_edge", line_ids=body.line_ids[:10], reason="edge")
        if leaves_section_empty(sum(1 for line in run if section_of.get(line.node_id) == own), high - low + 1):
            raise_rule(422, "tobe_line_not_at_edge", line_ids=body.line_ids[:10], reason="empty_section")
        state.touched.update({own, target})
        moves.extend((line, neighbor.node_id) for line in run[low:high + 1])
    state.payload["lines"] = [{"id": line.id, "node_id": line.node_id} for line, _ in moves]
    for line, node_id in moves:
        line.node_id = node_id


# --- 새 섹션 시작 ---


def _list_subtree(nodes: Collection[TobeNode], root_id: int) -> list[TobeNode]:
    """그 마디와 아래 마디 전부(받은 마디 안에서)."""
    children: dict[int | None, list[TobeNode]] = {}
    for node in nodes:
        children.setdefault(node.parent_id, []).append(node)
    found: list[TobeNode] = []
    stack = [node for node in nodes if node.id == root_id]
    while stack:
        node = stack.pop()
        found.append(node)
        stack.extend(children.get(node.id, ()))
    return found


async def _shift_nodes(state: _State, at_or_after: int, delta: int) -> None:
    """그 문서에서 나무 차례가 at_or_after 이상인 마디를 delta만큼 민다 — 한 문장으로 쓰고 읽어 둔 마디의 값만 맞춘다."""
    await state.session.flush()
    await state.session.execute(
        update(TobeNode).where(TobeNode.document_id == state.document.id, TobeNode.order_index >= at_or_after)
        .values(order_index=TobeNode.order_index + delta).execution_options(synchronize_session=False)
    )
    for node in state.nodes.values():
        if node.order_index >= at_or_after:
            set_committed_value(node, "order_index", node.order_index + delta)


def _read_promote_label(section: TobeNode, body: TobeEditIn, primary: TobeLine) -> tuple[str, tuple[int | str, ...]]:
    """새 섹션의 (라벨, 번호 마디) — 사람이 준 번호, 없으면 머리 줄 앞 번호. 둘 다 없거나 꼴이 틀리면 422 tobe_label_invalid."""
    if body.label is not None:
        parsed = parse_node_label(section.level, body.label)
    else:
        head = read_head_label(section.level, primary.text)
        parsed = head[:2] if head is not None else None
    if parsed is None:
        raise_rule(422, "tobe_label_invalid", level=section.level, reason="missing" if body.label is None else "shape")
    return parsed


async def _apply_promote(state: _State, body: TobeEditIn) -> None:
    """줄 하나(언어마다)를 새 섹션 머리로 — 그 줄부터 섹션 끝까지가 새 섹션이다. 새 마디는 그 섹션과 같은 부모 · 같은 수준이고 나무
    차례는 그 섹션의 남는 아랫마디 다음이다. 매핑은 원래 섹션에 남는다(새 섹션은 매핑이 없다). 머리 줄이 든 줄 마디(WI B)의 줄을
    모든 언어에서 다 옮기면 그 마디는 id째 새 섹션 아래로 가고 그 매핑도 따라간다(G1).

    머리 줄은 섹션 자신의 줄이거나, 아랫마디가 없는 바로 아래 줄 마디(WI A · B)의 줄이어야 한다(reason nested). 섹션의 그 언어 첫
    줄은 머리로 올리지 않는다(reason first_line — 원래 섹션이 빈다). 새 섹션으로 가는 것: 머리 줄과 같은 마디 · 같은 언어의 뒤 줄들,
    첫 줄의 언어로 셈해 머리 줄 뒤에서 시작하는 아랫마디 전부(그 아래 줄은 마디를 따라간다)."""
    picked = _pick_lines(state, body.line_ids)
    if len({line.lang for line in picked}) != len(picked):
        raise_rule(422, "tobe_promote_not_allowed", line_ids=body.line_ids, reason="lang")
    live = state.live_nodes()
    section_of = map_node_sections(live)
    sections = {section_of.get(line.node_id) for line in picked}
    if len(sections) != 1 or None in sections:
        raise_rule(422, "tobe_promote_not_allowed", line_ids=body.line_ids, reason="section")
    section = live[sections.pop()]
    # 줄마다의 까닭은 /lines의 can_promote와 같은 함수(tobe_structure.map_promote_blocks) — too_deep은 번호를 읽은 뒤에 본다
    blocks = map_promote_blocks(live, state.lines.values())
    for line in picked:
        block = blocks.get(line.id)
        if block in ("nested", "first_line"):
            raise_rule(422, "tobe_promote_not_allowed", line_ids=[line.id], reason=block)
    primary = picked[0]
    label, parts = _read_promote_label(section, body, primary)
    titles = {"ko": "", "en": ""}
    for line in picked:
        titles[line.lang] = read_line_title(section.level, line.text)  # 제목 줄 판정(is_title_line)과 같은 함수

    # 머리 줄 뒤에서 시작하는 아랫마디(첫 줄의 언어로 셈한다 — 그 언어 줄이 없는 마디는 앞 형제를 따른다)
    children = sorted((node for node in live.values() if node.parent_id == section.id), key=lambda node: node.order_index)
    to_new = [
        line for pivot in picked for line in state.lines.values()
        if line.node_id == pivot.node_id and line.lang == pivot.lang and line.order_index >= pivot.order_index
    ]
    # 머리 줄이 든 줄 마디(WI B)의 줄을 모든 언어에서 다 옮기면 마디째 새 섹션 아래로 간다(G1 — B로 보낸 매핑이 빈 마디에 남지 않게,
    # id를 지켜 매핑 · 되돌리기가 그대로). 머리 줄만 새 섹션 자신의 줄이 되고(제목 줄) 나머지 줄은 B에 남는다. 일부만 옮기면 줄만 옮긴다
    moving_ids = {line.id for line in to_new}
    whole_groups = [
        live[node_id] for node_id in dict.fromkeys(line.node_id for line in picked)
        if node_id != section.id and all(line.id in moving_ids for line in state.lines.values() if line.node_id == node_id)
    ]
    picked_ids = {line.id for line in picked}
    whole_ids = {group.id for group in whole_groups}
    to_new = [line for line in to_new if line.node_id not in whole_ids or line.id in picked_ids]
    moving, moved_children = False, list(whole_groups)
    for child in children:
        if child.id == primary.node_id or child.id in whole_ids:
            continue
        subtree = {node.id for node in _list_subtree(live.values(), child.id)}
        starts = [line.order_index for line in state.lines.values() if line.node_id in subtree and line.lang == primary.lang]
        if starts and min(starts) > primary.order_index:
            moving = True
        if moving:
            moved_children.append(child)

    # 나무 차례 — 옮겨 갈 아랫마디가 있으면 그 첫 마디 자리, 없으면 그 섹션 아래(숨긴 마디까지) 맨 끝 다음
    if moved_children:
        insert_at = min(child.order_index for child in moved_children)
    else:
        insert_at = max(node.order_index for node in _list_subtree(list(state.nodes.values()), section.id)) + 1
    await _shift_nodes(state, insert_at, 1)
    parent = state.nodes.get(section.parent_id) if section.parent_id is not None else None
    prefix = f"{parent.path}/" if parent is not None else ""
    if is_new_path_too_deep(parent.path if parent is not None else None):
        raise_rule(422, "tobe_promote_not_allowed", line_ids=body.line_ids, reason="too_deep")
    node = TobeNode(
        document_id=state.document.id, parent_id=section.parent_id, path=f"{prefix}{NEW_PATH_SEGMENT}new", level=section.level,
        label=label, number_parts=list(parts), title_ko=titles["ko"], title_en=titles["en"], order_index=insert_at,
        is_section=True,
    )
    state.session.add(node)
    await state.session.flush()
    state.nodes[node.id] = node
    state.payload.update({
        "node_id": node.id, "from_node_id": section.id, "insert_at": insert_at,
        "lines": [{"id": line.id, "node_id": line.node_id} for line in to_new],
        "children": [{"id": child.id, "parent_id": child.parent_id} for child in moved_children],
        "kinds": [{"id": line.id, "kind": line.kind} for line in picked],
    })
    for line in to_new:
        line.node_id = node.id
    for child in moved_children:
        child.parent_id = node.id
    for line in picked:
        line.kind = KIND_HEADING

    def set_path(edit_id: int) -> None:
        node.path = f"{prefix}{NEW_PATH_SEGMENT}{edit_id}"

    state.after_edit.append(set_path)
    state.touched.update({section.id, node.id})


# --- 앞 섹션에 합치기 ---


async def _move_node_mappings(state: _State, from_id: int, to_id: int) -> list[dict[str, Any]]:
    """from 마디로 보낸 매핑을 to 마디로 — 같은 As-is 대상이 to에도 보내져 있으면 from 행을 지운다(to 것을 남긴다). 무엇을 어디로
    옮겼는지 돌려준다(mode moved · same)."""
    session, bundle_id = state.session, state.bundle.id
    rows = list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.target_node_id == from_id)
        .order_by(Mapping.id).execution_options(populate_existing=True)
    ))
    if not rows:
        return []
    there: set[SourceKey] = set((await session.execute(
        select(Mapping.source_kind, Mapping.source_id).where(Mapping.bundle_id == bundle_id, Mapping.target_node_id == to_id)
    )).tuples().all())
    moved: list[dict[str, Any]] = []
    for row in rows:
        key = (row.source_kind, row.source_id)
        state.mappings_before.append(snapshot_mapping(row))
        item = {"source_kind": row.source_kind, "source_id": row.source_id, "from_node_id": from_id, "to_node_id": to_id}
        if key in there:
            moved.append({**item, "mode": "same"})
            await session.delete(row)
            continue
        row.target_node_id = to_id
        row.updated_by, row.updated_at = state.actor, now()
        state.moved_rows.append(row)
        there.add(key)
        moved.append({**item, "mode": "moved"})
    await session.flush()
    return moved


async def _apply_demote(state: _State, body: TobeEditIn) -> None:
    """잘못 잡힌 섹션을 줄로 내려 합칠 곳(tobe_structure.map_merge_targets — 바로 앞 형제 섹션, 첫 자식이면 윗섹션)에 합친다 — 줄과
    아랫마디는 그 섹션으로, 마디는 지우지 않고 숨긴다(retired_edit_id), 매핑은 그 섹션으로 옮긴다(Q1). 기록 꼴은 두 경우가 같다(되돌리기 ·
    다시 읽기의 DemoteRestore가 into_node_id · moved_mappings만 읽는다). 합칠 곳이 없으면 422 tobe_no_previous_section."""
    live = state.live_nodes()
    node = _pick_live_node(state, body.node_id)
    target = map_merge_targets(live).get(node.id)
    if target is None:
        raise_rule(422, "tobe_no_previous_section", node_id=node.id)
    into_id = target.into_id
    lines = [line for line in state.lines.values() if line.node_id == node.id]
    children = [child for child in state.nodes.values() if child.parent_id == node.id]
    state.payload.update({
        "node_id": node.id, "into_node_id": into_id,
        "lines": [{"id": line.id, "node_id": node.id} for line in lines],
        "children": [{"id": child.id, "parent_id": node.id} for child in children],
    })
    for line in lines:
        line.node_id = into_id
    for child in children:
        child.parent_id = into_id
    state.moved = await _move_node_mappings(state, node.id, into_id)

    def retire(edit_id: int) -> None:
        node.retired_edit_id = edit_id

    state.after_edit.append(retire)
    state.touched.add(into_id)


# --- 섹션 안 묶음 (G2) ---


async def _apply_start_group(state: _State, body: TobeEditIn) -> None:
    """그 줄부터 다음 묶음 시작(또는 섹션 끝)까지를 새 묶음으로 — 같은 언어 줄 차례에서 그 줄과 같은 마디(섹션 자신 또는 나뉘는 묶음)의
    이어진 줄만 간다(다른 언어 줄은 그대로). 새 마디는 섹션 바로 아래 줄 마디이고 나무 차례는 그 줄 뒤에서 시작하는 첫 아랫마디 자리(없으면
    섹션 아래 맨 끝 다음)다. 못 여는 줄은 422 tobe_group_not_allowed(`/lines` can_start_group과 같은 tobe_structure.map_group_start_blocks),
    같은 섹션에 같은 열쇠의 묶음이 있으면 422 group_key_taken. 매핑은 옮기지 않는다."""
    pivot = _pick_lines(state, body.line_ids)[0]
    live = state.live_nodes()
    block = map_group_start_blocks(live, state.lines.values(), state.bundle.output_lang).get(pivot.id)
    if block is not None:
        raise_rule(422, "tobe_group_not_allowed", line_ids=[pivot.id], reason=block)
    key = clean_group_key(body.key or "")
    section = live[map_node_sections(live)[pivot.node_id] or pivot.node_id]
    if is_group_key_taken(live.values(), section.id, key):
        raise_rule(422, "group_key_taken", key=key)
    holder_id = pivot.node_id
    run = list_lang_runs(state.lines.values())[pivot.lang]
    moving: list[TobeLine] = []
    for line in run[run.index(pivot):]:
        if line.node_id != holder_id:
            break
        moving.append(line)
    # 나무 차례 — 그 줄 뒤에서 시작하는 첫 아랫마디(그 언어 줄로 셈한다) 자리, 없으면 섹션 아래(숨긴 마디까지) 맨 끝 다음
    later_nodes = {
        line.node_id for line in state.lines.values() if line.lang == pivot.lang and line.order_index > pivot.order_index
    }
    later = [
        child for child in live.values() if child.parent_id == section.id and child.id != holder_id
        and not later_nodes.isdisjoint(node.id for node in _list_subtree(live.values(), child.id))
    ]
    if later:
        insert_at = min(child.order_index for child in later)
    else:
        insert_at = max(node.order_index for node in _list_subtree(list(state.nodes.values()), section.id)) + 1
    await _shift_nodes(state, insert_at, 1)
    node = TobeNode(
        document_id=state.document.id, parent_id=section.id, path=f"{section.path}/{NEW_PATH_SEGMENT}new", level=LEVEL_LINE,
        label=key, number_parts=[key], title_ko="", title_en="", order_index=insert_at, is_section=False,
    )
    state.session.add(node)
    await state.session.flush()
    state.nodes[node.id] = node
    state.payload.update({
        "node_id": node.id, "from_node_id": holder_id, "insert_at": insert_at,
        "lines": [{"id": line.id, "node_id": line.node_id} for line in moving],
    })
    for line in moving:
        line.node_id = node.id

    def set_path(edit_id: int) -> None:
        node.path = f"{section.path}/{NEW_PATH_SEGMENT}{edit_id}"

    state.after_edit.append(set_path)
    state.touched.update({section.id, holder_id, node.id})


async def _apply_drop_group(state: _State, body: TobeEditIn) -> None:
    """묶음을 닫는다(Not a group start) — 줄은 언어마다 앞 묶음(없으면 섹션)으로(tobe_structure.map_group_drop_targets), 아랫마디와 매핑은
    출력 언어 쪽이 간 곳으로(그 언어 줄이 없으면 윗마디), 마디는 지우지 않고 숨긴다(합치기와 같은 기록 꼴 — 되돌리기 · 다시 읽기가 같은 길).
    묶음(섹션 안 줄 마디)이 아니면 422 tobe_group_not_allowed(reason not_group)."""
    live = state.live_nodes()
    node = _pick_live_node(state, body.node_id)
    if node.level != LEVEL_LINE or map_node_sections(live).get(node.id) is None or node.parent_id is None:
        raise_rule(422, "tobe_group_not_allowed", node_id=node.id, reason="not_group")
    targets = map_group_drop_targets(live, state.lines.values(), node.id)
    into_id = targets.get(state.bundle.output_lang, node.parent_id)
    lines = [line for line in state.lines.values() if line.node_id == node.id]
    children = [child for child in state.nodes.values() if child.parent_id == node.id]
    state.payload.update({
        "node_id": node.id, "into_node_id": into_id,
        "lines": [{"id": line.id, "node_id": node.id} for line in lines],
        "children": [{"id": child.id, "parent_id": node.id} for child in children],
    })
    for line in lines:
        line.node_id = targets.get(line.lang, node.parent_id)
    for child in children:
        child.parent_id = into_id
    state.moved = await _move_node_mappings(state, node.id, into_id)

    def retire(edit_id: int) -> None:
        node.retired_edit_id = edit_id

    state.after_edit.append(retire)
    state.touched.update({into_id, *targets.values()})


# --- 줄 숨기기 · 보이기 ---


async def _apply_lang(state: _State, body: TobeEditIn) -> None:
    """고른 줄의 언어를 value로 — 보이기는 출력 언어로, 숨기기는 다른 언어로(원칙 4: 언어는 숨김/보임만, As-is 손질 lang과 같은 뜻). 줄
    차례 · 마디 · 매핑 · 제목은 그대로다. 줄은 보이는 마디에 있어야 하고(아니면 404 tobe_line_not_found), 숨기면 그 줄이 바로 든 마디(섹션 ·
    섹션 안 묶음 — 매핑 대상)에 출력 언어 줄이 하나도 남지 않으면 422 tobe_line_hide_last(line_hide.can_hide_lines — /lines의 can_hide · As-is lang 검사와
    같은 함수, 고른 제목 줄도 숨길 줄로 센다). 바뀔 줄이 없으면 changed false."""
    picked = _pick_lines(state, body.line_ids)
    live = state.live_nodes()
    retired = [line.id for line in picked if line.node_id not in live]
    if retired:
        raise_rule(404, "tobe_line_not_found", line_ids=retired[:10])
    value = str(body.value)
    changing = [line for line in picked if line.lang != value]
    if not changing:
        state.changed = False
        return
    if value != state.bundle.output_lang:
        titles = await load_title_line_ids(state.session, [state.document.id])
        shown = [line for line in state.lines.values() if line.node_id in live and line.id not in titles]
        counts = count_node_lines(shown, state.bundle.output_lang)
        if not can_hide_lines(counts, [(line.node_id, line.lang) for line in changing], state.bundle.output_lang):
            raise_rule(422, "tobe_line_hide_last", line_ids=[line.id for line in changing][:10])
    state.payload.update({"value": value, "lines": [{"id": line.id, "lang": line.lang} for line in changing]})
    for line in changing:
        line.lang = value
    # 고침 표시는 그 섹션 행에(섹션이 없으면 그 마디), 예시 새로 고침은 줄이 든 마디(묶음으로 보낸 매핑)와 그 섹션에
    sections = map_node_sections(live)
    state.touched.update({sections.get(line.node_id) or line.node_id for line in changing} | {line.node_id for line in changing})


# --- 번호 · 제목 고치기 ---


def _read_titles(node: TobeNode) -> dict[str, Any]:
    return {"label": node.label, "number_parts": list(node.number_parts or ()), "title_ko": node.title_ko, "title_en": node.title_en}


def _apply_relabel(state: _State, body: TobeEditIn) -> None:
    """마디의 번호(label · number_parts)와 제목을 고친다 — 경로는 그대로(문서 안 열쇠). 줄 마디(A · B)는 부모 섹션을 따라 움직여
    따로 고치지 않는다(422 tobe_label_invalid reason line). 번호 꼴이 그 수준에 맞지 않으면 422 tobe_label_invalid."""
    node = _pick_live_node(state, body.node_id)
    if node.level == LEVEL_LINE:
        raise_rule(422, "tobe_label_invalid", level=node.level, reason="line")
    before = _read_titles(node)
    if body.label is not None:
        parsed = parse_node_label(node.level, body.label)
        if parsed is None:
            raise_rule(422, "tobe_label_invalid", level=node.level, reason="shape")
        node.label, node.number_parts = parsed[0], list(parsed[1])
    if body.title_ko is not None:
        node.title_ko = _flatten(body.title_ko)
    if body.title_en is not None:
        node.title_en = _flatten(body.title_en)
    state.changed = _read_titles(node) != before
    state.payload.update({"node_id": node.id, "before": before})
    state.touched.add(node.id)


# --- 뒷일 · 기록 ---


async def _refresh_node_examples(state: _State, node_ids: Collection[int], snapshots: Sequence[dict[str, Any]]) -> None:
    """고친 마디로 보낸 매핑의 번호 묶음 예시를 새로 고친다(N12-R1) — 예시는 대상 섹션의 라벨 · 제목 · 첫 줄을 담는다."""
    keys: set[SourceKey] = {(snapshot["source_kind"], snapshot["source_id"]) for snapshot in snapshots}
    if node_ids:
        keys.update((await state.session.execute(
            select(Mapping.source_kind, Mapping.source_id)
            .where(Mapping.bundle_id == state.bundle.id, Mapping.target_node_id.in_(list(node_ids)))
        )).tuples().all())
    if keys:
        await refresh_examples(state.session, state.bundle.id, await list_affected_groups(state.session, keys))


async def _load_document_out(state: _State) -> dict[str, Any] | None:
    """고친 문서를 /tobe와 같은 꼴로 — 화면이 그 문서의 나무를 통째로 갈아 끼운다(last_edit.id가 다음 base_edit_id)."""
    out = await list_bundle_tobe(state.session, state.bundle, [state.document.id])
    return out.documents[0].model_dump(mode="json") if out.documents else None


def _list_source_keys(snapshots: Sequence[dict[str, Any]]) -> list[SourceKey]:
    return list(dict.fromkeys((snapshot["source_kind"], snapshot["source_id"]) for snapshot in snapshots))


def _count_changes(payload: dict[str, Any]) -> tuple[int, int]:
    return len(payload.get("lines", ())), len(payload.get("children", ()))


async def finish_edit(state: _State, op: str, *, confirm: bool) -> dict[str, Any]:
    """고친 뒤의 뒷일 — 기록 한 줄, revision + 1, 묶음 기록, 예시 새로 고침. 바뀐 것이 없으면 revision도 기록도 그대로다. 매핑이
    옮겨지는데 confirm이 없으면 `applied: false`와 옮겨질 매핑만 돌려준다 — 그때는 부르는 쪽이 이 트랜잭션을 물린다."""
    session, bundle = state.session, state.bundle
    await session.flush()
    if not state.changed:
        return {"applied": True, "changed": False, "revision": bundle.revision, "moved_mappings": [],
                "document": await _load_document_out(state)}
    if state.moved and not confirm:
        return {"applied": False, "changed": True, "revision": bundle.revision, "moved_mappings": state.moved, "document": None}
    sources = _list_source_keys(state.mappings_before)
    edit = TobeEdit(document_id=state.document.id, actor=state.actor, op=op, payload={
        **state.payload, "nodes": sorted(state.touched),
        "mappings": {
            "before": state.mappings_before, "after": [snapshot_mapping(row) for row in state.moved_rows],
            # 옮긴 매핑의 As-is 대상마다 고친 직후의 행 전부 — 되돌리기가 그 대상이 그사이 바뀌었는지(Deleted 저장 · 비움 · 다른 대상) 본다
            "sources": [list(key) for key in sources],
            "sources_after": await list_source_snapshots(state.session, state.bundle.id, sources) if sources else [],
        },
        "moved_mappings": state.moved,
    })
    session.add(edit)
    await session.flush()
    for step in state.after_edit:
        step(edit.id)
    bundle.revision += 1
    n_lines, n_nodes = _count_changes(state.payload)
    record_event(
        session, bundle_id=bundle.id, actor=state.actor, kind=EVENT_EDIT,
        payload={
            "document_id": state.document.id, "edit_id": edit.id, "op": op, "lines": n_lines, "nodes": n_nodes,
            "mappings_moved": len(state.moved),
        },
    )
    await session.flush()
    await _refresh_node_examples(state, state.touched, state.mappings_before)
    return {"applied": True, "changed": True, "revision": bundle.revision, "moved_mappings": state.moved,
            "document": await _load_document_out(state)}


async def apply_edit(session: AsyncSession, bundle: Bundle, body: TobeEditIn, *, actor: str) -> dict[str, Any]:
    """To-be 구조 고침 하나 — 응답은 고친 문서의 나무(/tobe 꼴)와 옮겨진 매핑이다."""
    state = await begin_edit(
        session, bundle, revision=body.revision, document_id=body.document_id, base_edit_id=body.base_edit_id, actor=actor
    )
    if body.op == "move_lines":
        _apply_move_lines(state, body)
    elif body.op == "promote":
        await _apply_promote(state, body)
    elif body.op == "demote":
        await _apply_demote(state, body)
    elif body.op == "start_group":
        await _apply_start_group(state, body)
    elif body.op == "drop_group":
        await _apply_drop_group(state, body)
    elif body.op == "lang":
        await _apply_lang(state, body)
    else:
        _apply_relabel(state, body)
    return await finish_edit(state, body.op, confirm=body.confirm)


# --- 되돌리기 ---


def _restore_places(state: _State, payload: dict[str, Any]) -> None:
    """줄의 마디와 마디의 부모를 고침 앞 값으로."""
    for item in payload.get("lines", ()):
        state.lines[item["id"]].node_id = item["node_id"]
    for item in payload.get("children", ()):
        state.nodes[item["id"]].parent_id = item["parent_id"]


def _is_same_rows(recorded: Sequence[dict[str, Any]], current: Sequence[dict[str, Any]]) -> bool:
    """두 행 스냅숏 묶음이 같은 행 · 같은 값인가(id로 짝짓는다)."""
    by_id = {snapshot["id"]: snapshot for snapshot in current}
    return len(by_id) == len(recorded) and all(
        snapshot["id"] in by_id and is_same_mapping(by_id[snapshot["id"]], snapshot) for snapshot in recorded
    )


async def _restore_mappings(state: _State, edit: TobeEdit) -> None:
    """합치기가 옮긴 매핑을 되살린다 — 옮긴 매핑의 As-is 대상마다 지금 행이 고친 직후와 다르면 409 undo_conflict(reason tobe_mappings).

    옮겨 남은 행만 보지 않고 대상의 행 전부를 본다: 앞 섹션에도 보내져 지운 행(same)은 남은 행이 없어, 그 대상을 그사이 Deleted로
    저장하거나 비웠어도 옮겨 남은 행 대조로는 모른다 — 그대로 되살리면 Deleted 행과 마디 행이 함께 남거나 비운 대상이 다시 채워진다."""
    session, bundle = state.session, state.bundle
    mappings: dict[str, Any] = edit.payload["mappings"]
    before: list[dict[str, Any]] = mappings["before"]
    keys: list[SourceKey] = [(kind, source_id) for kind, source_id in mappings["sources"]]
    current = await list_source_snapshots(session, bundle.id, keys) if keys else []
    if not _is_same_rows(mappings["sources_after"], current):
        raise_rule(409, "undo_conflict", edit_id=edit.id, reason="tobe_mappings")
    ids = [snapshot["id"] for snapshot in mappings["after"]]  # 옮겨 남은 행 — 지우고 고치기 전 값으로 되살린다
    left = list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id == bundle.id, Mapping.id.in_(ids)).execution_options(populate_existing=True)
    )) if ids else []
    for row in left:
        await session.delete(row)
    await session.flush()
    for snapshot in before:
        session.add(restore_mapping(bundle.id, snapshot, actor=state.actor))
    await session.flush()


async def undo_edit(session: AsyncSession, bundle: Bundle, body: TobeUndoIn, *, actor: str) -> dict[str, Any]:
    """그 문서의 마지막 구조 고침을 되돌린다 — 줄 · 마디 · 옮긴 매핑까지 그 고침 앞의 모습으로, 그리고 그 기록을 지운다.

    남의 고침이면 409 undo_conflict(reason tobe_other_editor — 판 · revision 대조보다 먼저), 되돌릴 고침이 없으면 422 nothing_to_undo.
    합치기가 옮긴 매핑이 그사이 바뀌었으면 409 undo_conflict(reason tobe_mappings). 새 섹션을 되돌리면 그 섹션은 지운다 — 그 섹션에
    보낸 매핑이 있으면 원래 섹션으로 옮기고, 그때는 confirm 없이는 쓰지 않는다(`applied: false`)."""
    state = await begin_edit(
        session, bundle, revision=body.revision, document_id=body.document_id, base_edit_id=body.base_edit_id, actor=actor,
        only_own_last=True,
    )
    edit = await session.scalar(
        select(TobeEdit).where(TobeEdit.document_id == state.document.id).order_by(TobeEdit.id.desc()).limit(1)
        .execution_options(populate_existing=True)
    )
    if edit is None:
        raise_rule(422, "nothing_to_undo")
    payload = edit.payload
    if edit.op == "move_lines":
        _restore_places(state, payload)
    elif edit.op == "lang":  # 매핑을 건드리지 않았으니 줄 언어만 앞 값으로
        for item in payload.get("lines", ()):
            line = state.lines.get(item["id"])
            if line is not None:
                line.lang = item["lang"]
    elif edit.op == "relabel":
        node = state.nodes[payload["node_id"]]
        before = payload["before"]
        node.label, node.number_parts = before["label"], list(before["number_parts"])
        node.title_ko, node.title_en = before["title_ko"], before["title_en"]
    elif edit.op in ("demote", "drop_group"):  # 묶음 닫기는 합치기와 같은 기록 꼴이다
        await _restore_mappings(state, edit)
        _restore_places(state, payload)
        state.nodes[payload["node_id"]].retired_edit_id = None
    else:  # promote · start_group — 새 마디를 지우고 그 마디에 보낸 매핑은 줄이 온 마디로(confirm)
        new_id, from_id = payload["node_id"], payload["from_node_id"]
        state.moved = await _move_node_mappings(state, new_id, from_id)
        if state.moved and not body.confirm:
            return {"applied": False, "changed": True, "revision": bundle.revision, "moved_mappings": state.moved,
                    "document": None}
        _restore_places(state, payload)
        for item in payload.get("kinds", ()):
            state.lines[item["id"]].kind = item["kind"]
        await session.flush()
        await session.delete(state.nodes.pop(new_id))
        await session.flush()
        await _shift_nodes(state, payload["insert_at"] + 1, -1)
    touched = {node_id for node_id in payload.get("nodes", ()) if node_id in state.nodes}
    await session.delete(edit)
    bundle.revision += 1
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_UNDO,
        payload={
            "document_id": state.document.id, "edit_id": edit.id, "op": edit.op, "mappings_moved": len(state.moved),
        },
    )
    await session.flush()
    await _refresh_node_examples(
        state, touched | {item["to_node_id"] for item in state.moved}, [*payload["mappings"]["before"], *state.mappings_before]
    )
    return {"applied": True, "changed": True, "revision": bundle.revision, "moved_mappings": state.moved,
            "document": await _load_document_out(state)}
