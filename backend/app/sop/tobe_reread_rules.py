"""To-be 다시 읽기의 계획(1차 B4) — 저장된 마디 · 줄 · 매핑과 새 나무 초안을 견줘 무엇을 고쳐 쓰고 넣고 지우는지, 매핑을 어디로 옮기는지,
미리 보기 행 · 숫자를 한 번에 셈한다(순수 — DB를 모른다). 미리 보기와 쓰기가 이 한 함수의 값을 쓴다(설계 메모 2026-12-10).

규칙: 같은 경로의 옛 마디는 id를 지켜 고쳐 쓴다(숨긴 마디도 되살아난다). 새 초안에 없는 옛 마디의 매핑은 그 마디 첫 줄(바로 아래 줄
가운데 차례가 가장 앞)이 새 나무에서 든 섹션으로 옮기고 — 옛 줄 ↔ 새 줄은 (block_seq, lang)과 그 열쇠 안 차례 — 그 섹션에 같은 As-is
대상이 이미 있으면 합치고(옮기는 행을 지움), 줄이 없거나 섹션 밖이면 지운다.

사람이 연 묶음(start_group, G2 — `tobe_structure.is_hand_group`)은 새 초안에 다시 놓는다(`_place_hand_groups`): 그 묶음 첫 줄을 같은 열쇠로
새 초안에서 찾아, 그 줄이 같은 섹션에서 묶음을 열 수 있는 줄(`tobe_structure.map_group_start_blocks` — 고침 검사와 같은 판정)이고 열쇠가
겹치지 않으면 같은 경로로 연다 — 경로가 같으니 id와 매핑이 그대로다. 못 놓으면 그 묶음만 빠지고 매핑은 그 섹션으로 간다. 닫은 묶음
(drop_group)은 합치기처럼 되살아나고 옮겼던 매핑도 돌아온다(DemoteRestore).
"""

import json
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Literal

from app.sop.tobe_structure import is_group_key_taken, is_hand_group, map_group_start_blocks
from app.sop.tobe_tree import LEVEL_LINE, LineDraft, NodeDraft, TreeDraft, find_section_node, format_node_label, pick_node_title

MAX_REREAD_ROWS = 200  # 미리 보기 응답에 싣는 행 — 넘는 수는 more_rows로만(창은 처음 8행과 "더 보기")

ChangeKind = Literal["added", "removed", "changed"]
MoveMode = Literal["moved", "same"]


@dataclass(frozen=True)
class OldNode:
    id: int
    path: str
    parent_id: int | None
    level: str
    label: str
    number_parts: tuple[int | str, ...]
    title_ko: str
    title_en: str
    order_index: int
    is_section: bool
    retired: bool


@dataclass(frozen=True)
class OldLine:
    node_id: int
    lang: str
    kind: str
    text: str
    order_index: int
    block_seq: int
    icon_tokens: tuple[Mapping[str, object], ...]


@dataclass(frozen=True)
class MappingRef:
    """마디로 보낸 매핑 행 하나 — position은 그 As-is 대상 안 차례."""

    id: int
    source_kind: str
    source_id: int
    target_node_id: int
    position: int


@dataclass(frozen=True)
class DemoteRestore:
    """지워지는 합치기(demote) · 묶음 닫기(drop_group) 고침이 옮긴 매핑 하나 — 다시 읽기가 숨긴 마디를 되살리니 그 매핑도 제 마디로
    돌린다(되돌리기와 같은 뜻)."""

    edit_id: int
    source_kind: str
    source_id: int
    from_node_id: int  # 합쳐(닫아) 숨겼던 마디(되살아난다)
    into_node_id: int  # 매핑을 받아 간 앞 섹션(앞 묶음)


@dataclass(frozen=True)
class MappingMove:
    mapping_id: int
    source_kind: str
    source_id: int
    from_node_id: int
    to_path: str
    mode: MoveMode  # moved = 그 섹션으로 옮김, same = 그 섹션에 같은 대상이 있어 합침(행을 지움)


@dataclass(frozen=True)
class RowSide:
    path: str
    label: str
    title: str
    mappings: int
    moved: int  # before면 옮겨 나가는 수(합침 포함), after면 옮겨 오는 수


@dataclass(frozen=True)
class PreviewRow:
    change: ChangeKind
    before: RowSide | None
    after: RowSide | None


@dataclass(frozen=True)
class RereadCounts:
    sections_before: int
    sections_after: int
    mappings_kept: int
    mappings_moved: int
    mappings_merged: int
    mappings_removed: int
    edits_removed: int


@dataclass(frozen=True)
class RereadPlan:
    draft: TreeDraft  # 쓸 나무 — 받은 초안에 사람이 연 묶음을 다시 놓은 것(쓰기는 이 값을 쓴다)
    changed: bool
    kept: dict[str, int]  # 경로 → 지키는 옛 마디 id
    removed_node_ids: tuple[int, ...]
    moves: tuple[MappingMove, ...]
    removed_mappings: tuple[MappingRef, ...]
    counts: RereadCounts
    rows: tuple[PreviewRow, ...]
    more_rows: int


def _normalize(value: object) -> object:
    """JSON 칸은 저장하면 튜플이 목록이 된다 — 견주기 전에 한 꼴로."""
    return json.loads(json.dumps(value, sort_keys=True, ensure_ascii=False))


def _rank_lines(lines: Iterable[tuple[int, str, int, object]]) -> dict[tuple[int, str, int], object]:
    """(block_seq, lang, 그 열쇠 안 차례) → 값. lines는 (block_seq, lang, order_index, 값)."""
    grouped: dict[tuple[int, str], list[tuple[int, object]]] = defaultdict(list)
    for block_seq, lang, order, value in lines:
        grouped[(block_seq, lang)].append((order, value))
    ranked: dict[tuple[int, str, int], object] = {}
    for (block_seq, lang), items in grouped.items():
        for rank, (_, value) in enumerate(sorted(items, key=lambda item: item[0])):
            ranked[(block_seq, lang, rank)] = value
    return ranked


def _is_same_tree(
    old_nodes: Sequence[OldNode], old_lines: Sequence[OldLine], draft: TreeDraft,
    old_warnings: Sequence[Mapping[str, object]],
) -> bool:
    if any(node.retired for node in old_nodes):
        return False
    path_of = {node.id: node.path for node in old_nodes}
    old = sorted(
        (node.path, path_of.get(node.parent_id) if node.parent_id is not None else None, node.level, node.label,
         _normalize(list(node.number_parts)), node.title_ko, node.title_en, node.order_index, node.is_section)
        for node in old_nodes
    )
    new = sorted(
        (node.path, node.parent_path, node.level, node.label, _normalize(list(node.number_parts)), node.title_ko,
         node.title_en, node.order_index, node.is_section)
        for node in draft.nodes
    )
    if old != new:
        return False
    old_line_rows = sorted(
        (path_of[line.node_id], line.lang, line.kind, line.text, line.order_index, line.block_seq,
         json.dumps(_normalize([dict(token) for token in line.icon_tokens]), sort_keys=True))
        for line in old_lines
    )
    new_line_rows = sorted(
        (line.path, line.lang, line.kind, line.text, line.order_index, line.block_seq,
         json.dumps(_normalize([dict(token) for token in line.icon_tokens]), sort_keys=True))
        for line in draft.lines
    )
    if old_line_rows != new_line_rows:
        return False
    return _normalize([dict(item) for item in old_warnings]) == _normalize([dict(item) for item in draft.warnings])


def _find_new_sections(draft: TreeDraft) -> dict[str, str | None]:
    """초안 마디 경로 → 그 섹션 경로(find_section_node, 위에 섹션이 없으면 None)."""
    by_path = {node.path: node for node in draft.nodes}

    def get_parent(node: NodeDraft) -> NodeDraft | None:
        return by_path.get(node.parent_path) if node.parent_path is not None else None

    found: dict[str, str | None] = {}
    for node in draft.nodes:
        section = find_section_node(node, get_parent)
        found[node.path] = section.path if section is not None else None
    return found


def _plan_restores(
    old_nodes: Sequence[OldNode], mappings: Sequence[MappingRef], kept: Mapping[str, int], restores: Sequence[DemoteRestore],
) -> list[MappingMove]:
    """지워지는 합치기 고침이 앞 섹션으로 옮긴 매핑을 되살아나는 마디로 돌린다 — 늦은 고침부터(되돌리기 차례). 그 대상의 행이 아직 앞
    섹션에 있고 되살아나는 마디에는 없을 때만(그 뒤 사람이 옮기거나 지웠으면 그대로 둔다). 두 마디 모두 새 나무에 남아야 한다."""
    path_of = {node.id: node.path for node in old_nodes}
    kept_ids = set(kept.values())
    row_on: dict[tuple[str, int, int], MappingRef] = {
        (row.source_kind, row.source_id, row.target_node_id): row for row in mappings
    }
    moves: list[MappingMove] = []
    for restore in sorted(restores, key=lambda item: item.edit_id, reverse=True):
        if restore.from_node_id not in kept_ids or restore.into_node_id not in kept_ids:
            continue
        row = row_on.get((restore.source_kind, restore.source_id, restore.into_node_id))
        if row is None or (restore.source_kind, restore.source_id, restore.from_node_id) in row_on:
            continue
        moves.append(MappingMove(row.id, row.source_kind, row.source_id, restore.into_node_id,
                                 path_of[restore.from_node_id], "moved"))
        del row_on[(restore.source_kind, restore.source_id, restore.into_node_id)]
        row_on[(restore.source_kind, restore.source_id, restore.from_node_id)] = row
    return moves


@dataclass(frozen=True)
class _DraftRef:
    """초안 마디를 판정 함수(tobe_structure)가 읽는 꼴로 — id는 초안 안 자리."""

    id: int
    parent_id: int | None
    is_section: bool
    level: str
    order_index: int
    path: str
    label: str


@dataclass(frozen=True)
class _DraftLineRef:
    id: int  # draft.lines 안 자리
    node_id: int
    lang: str
    order_index: int


def _place_one(nodes: list[NodeDraft], lines: list[LineDraft], hand: OldNode, pivot_at: int, section_path: str,
               output_lang: str) -> bool:
    """사람이 연 묶음 하나를 초안에 다시 연다(그 줄부터 같은 마디의 이어진 같은 언어 줄) — 못 열면 False(초안은 그대로)."""
    index_of = {node.path: at for at, node in enumerate(nodes)}
    pivot = lines[pivot_at]
    if hand.path in index_of or section_path not in index_of or pivot.path not in index_of:
        return False
    refs = {
        at: _DraftRef(at, index_of.get(node.parent_path) if node.parent_path is not None else None, node.is_section, node.level,
                      node.order_index, node.path, node.label)
        for at, node in enumerate(nodes)
    }
    line_refs = [_DraftLineRef(at, index_of[line.path], line.lang, line.order_index) for at, line in enumerate(lines)]
    section_id = index_of[section_path]
    holder_id = index_of[pivot.path]
    # 고침 검사와 같은 판정 — 줄이 든 마디는 그 섹션(첫 줄이 새 나무에서 든 섹션) 자신이거나 그 바로 아래 묶음이어야 한다
    if map_group_start_blocks(refs, line_refs, output_lang).get(pivot_at) is not None:
        return False
    if holder_id != section_id and (refs[holder_id].level != LEVEL_LINE or refs[holder_id].parent_id != section_id):
        return False
    if is_group_key_taken(refs.values(), section_id, hand.label):
        return False
    run = sorted((ref for ref in line_refs if ref.lang == pivot.lang), key=lambda ref: (ref.order_index, ref.id))
    start = next(at for at, ref in enumerate(run) if ref.id == pivot_at)
    moving: list[int] = []
    for ref in run[start:]:
        if ref.node_id != holder_id:
            break
        moving.append(ref.id)
    # 나무 차례 — tobe_edit._apply_start_group과 같은 규칙(그 줄 뒤에서 시작하는 첫 아랫마디 자리, 없으면 섹션 아래 맨 끝 다음)
    children: dict[int | None, list[int]] = defaultdict(list)
    for ref in refs.values():
        children[ref.parent_id].append(ref.id)

    def list_subtree(root: int) -> list[int]:
        found, stack = [], [root]
        while stack:
            current = stack.pop()
            found.append(current)
            stack.extend(children.get(current, ()))
        return found

    later_nodes = {ref.node_id for ref in line_refs if ref.lang == pivot.lang and ref.order_index > pivot.order_index}
    later = [
        child for child in children.get(section_id, ())
        if child != holder_id and not later_nodes.isdisjoint(list_subtree(child))
    ]
    if later:
        insert_at = min(refs[child].order_index for child in later)
    else:
        insert_at = max(refs[at].order_index for at in list_subtree(section_id)) + 1
    for at, node in enumerate(nodes):
        if node.order_index >= insert_at:
            nodes[at] = replace(node, order_index=node.order_index + 1)
    nodes.append(NodeDraft(hand.path, section_path, LEVEL_LINE, hand.label, hand.number_parts, "", "", insert_at, False))
    for at in moving:
        lines[at] = replace(lines[at], path=hand.path)
    return True


def _find_read_group_started_at(nodes: Sequence[NodeDraft], lines: Sequence[LineDraft], at: int, section_path: str) -> str | None:
    """초안의 줄 at이 그 섹션 바로 아래 읽은 묶음(사람이 연 묶음이 아닌 줄 마디)의 그 언어 첫 줄이면 그 묶음 경로, 아니면 None."""
    line = lines[at]
    node = next((node for node in nodes if node.path == line.path), None)
    if node is None or node.level != LEVEL_LINE or node.parent_path != section_path or is_hand_group(node):
        return None
    first = min(
        (other for other in lines if other.path == node.path and other.lang == line.lang), key=lambda other: other.order_index
    )
    return node.path if first.order_index == line.order_index else None


def _place_hand_groups(
    old_nodes: Sequence[OldNode], old_lines: Sequence[OldLine], draft: TreeDraft, output_lang: str,
) -> tuple[TreeDraft, dict[int, str]]:
    """사람이 연 묶음(숨기지 않은 것)을 새 초안에 다시 놓는다 — (놓은 초안, 못 놓은 묶음 id → 매핑을 받을 그 섹션 경로). 묶음 첫 줄(출력
    언어 줄 가운데 차례가 가장 앞)을 (block_seq, lang, 그 열쇠 안 차례)로 새 줄과 짝짓고, 새 줄의 차례대로 놓는다(먼저 연 묶음을 나중
    묶음이 나눈 모습이 그대로 나온다). 섹션이 새 초안에 없으면 매핑은 _plan_moves의 보통 길(첫 줄이 든 새 섹션)을 탄다."""
    by_id = {node.id: node for node in old_nodes}
    hands = [node for node in old_nodes if not node.retired and is_hand_group(node) and node.parent_id in by_id]
    if not hands:
        return draft, {}
    old_rank = _rank_lines((line.block_seq, line.lang, line.order_index, at) for at, line in enumerate(old_lines))
    rank_of = {at: key for key, at in old_rank.items()}
    new_at = _rank_lines((line.block_seq, line.lang, line.order_index, at) for at, line in enumerate(draft.lines))
    nodes, lines = list(draft.nodes), list(draft.lines)
    starts: list[tuple[OldNode, int | None]] = []
    for hand in hands:
        own = [at for at, line in enumerate(old_lines) if line.node_id == hand.id]
        shown = [at for at in own if old_lines[at].lang == output_lang] or own
        first = min(shown, key=lambda at: old_lines[at].order_index) if shown else None
        found = new_at.get(rank_of[first]) if first is not None else None
        starts.append((hand, found if isinstance(found, int) else None))
    draft_paths = {node.path for node in nodes}
    # 섹션은 첫 줄이 새 나무에서 든 섹션 — 지금 윗마디가 아니다(그 섹션을 합쳐 묶음이 앞 섹션 아래로 갔어도 다시 읽기는 합치기를 지워 섹션을
    # 되살린다). 첫 줄을 못 찾으면 묶음을 열었던 섹션(경로 앞부분)
    sections = _find_new_sections(draft)
    fallback: dict[int, str] = {}
    for hand, at in sorted(starts, key=lambda item: (item[1] is None, lines[item[1]].order_index if item[1] is not None else 0)):
        section_path = sections.get(draft.lines[at].path) if at is not None else hand.path.rsplit("/", 1)[0]
        if section_path is None:
            continue  # 첫 줄이 새 나무에서 섹션 밖 — 매핑은 _plan_moves의 보통 길
        if at is None or not _place_one(nodes, lines, hand, at, section_path, output_lang):
            # 그 줄이 이제 읽기가 연 묶음(줄 앞 번호 · WI 글자 — G3)의 첫 줄이면 매핑은 그 묶음으로 — 사람이 연 자리와 같은 묶음이다
            group_path = _find_read_group_started_at(nodes, lines, at, section_path) if at is not None else None
            if group_path is not None:
                fallback[hand.id] = group_path
            elif section_path in draft_paths:
                fallback[hand.id] = section_path
    nodes.sort(key=lambda node: node.order_index)
    return replace(draft, nodes=tuple(nodes), lines=tuple(lines)), fallback


def _plan_moves(
    old_nodes: Sequence[OldNode], old_lines: Sequence[OldLine], mappings: Sequence[MappingRef], draft: TreeDraft,
    kept: Mapping[str, int], fallback: Mapping[int, str],
) -> tuple[list[MappingMove], list[MappingRef]]:
    """사라지는 마디의 매핑을 옮길 곳 — (옮김 · 합침, 지움). fallback은 다시 놓지 못한 사람 묶음 → 그 섹션 경로(첫 줄을 따라가지 않는다)."""
    removed = {node.id: node for node in old_nodes if node.path not in kept}
    rows_of: dict[int, list[MappingRef]] = defaultdict(list)
    for row in mappings:
        rows_of[row.target_node_id].append(row)
    if not any(rows_of.get(node_id) for node_id in removed):
        return [], []
    new_line_at = _rank_lines((line.block_seq, line.lang, line.order_index, line.path) for line in draft.lines)
    # 새 규칙이 그 블록을 다른 언어로 읽었으면(B2 — WI 문서 정보 줄) 같은 블록의 첫 새 줄로
    first_new_of_block: dict[int, str] = {}
    for line in sorted(draft.lines, key=lambda item: item.order_index):
        first_new_of_block.setdefault(line.block_seq, line.path)
    old_rank = _rank_lines((line.block_seq, line.lang, line.order_index, at) for at, line in enumerate(old_lines))
    rank_of_line = {at: key for key, at in old_rank.items()}
    first_line: dict[int, int] = {}  # 마디 id → old_lines 안 자리
    for at, line in enumerate(old_lines):
        current = first_line.get(line.node_id)
        if current is None or line.order_index < old_lines[current].order_index:
            first_line[line.node_id] = at
    # 제 줄이 없는 마디(머리 칸뿐인 WI Chapter 등)는 자손 가운데 첫 줄로 — 자손이 옮겨 간 곳을 따라간다
    children: dict[int, list[int]] = defaultdict(list)
    for node in old_nodes:
        if node.parent_id is not None:
            children[node.parent_id].append(node.id)

    def find_subtree_first_line(node_id: int) -> int | None:
        best: int | None = None
        stack = list(children.get(node_id, ()))
        while stack:
            child = stack.pop()
            at = first_line.get(child)
            if at is not None and (best is None or old_lines[at].order_index < old_lines[best].order_index):
                best = at
            stack.extend(children.get(child, ()))
        return best
    sections = _find_new_sections(draft)
    # 옮길 곳에 이미 있는 As-is 대상 — 남는 마디의 행(경로로)과, 앞서 옮긴 행
    there: dict[str, set[tuple[str, int]]] = defaultdict(set)
    path_of = {node.id: node.path for node in old_nodes}
    for row in mappings:
        path = path_of.get(row.target_node_id)
        if path is not None and path in kept:
            there[path].add((row.source_kind, row.source_id))
    moves: list[MappingMove] = []
    dropped: list[MappingRef] = []
    for node in sorted(removed.values(), key=lambda item: item.order_index):
        rows = sorted(rows_of.get(node.id, ()), key=lambda row: (row.source_kind, row.source_id, row.position, row.id))
        if not rows:
            continue
        at = first_line.get(node.id)
        if at is None:
            at = find_subtree_first_line(node.id)
        to_path: str | None = fallback.get(node.id)
        if to_path is None and at is not None:
            block_seq, lang, rank = rank_of_line[at]
            new_path = (
                new_line_at.get((block_seq, lang, rank)) or new_line_at.get((block_seq, lang, 0))
                or first_new_of_block.get(block_seq)
            )
            to_path = sections.get(str(new_path)) if new_path is not None else None  # 섹션 밖이면 None — 지운다
        if to_path is None:
            dropped.extend(rows)
            continue
        for row in rows:
            key = (row.source_kind, row.source_id)
            mode: MoveMode = "same" if key in there[to_path] else "moved"
            there[to_path].add(key)
            moves.append(MappingMove(row.id, row.source_kind, row.source_id, node.id, to_path, mode))
    return moves, dropped


def _build_rows(
    old_nodes: Sequence[OldNode], draft: TreeDraft, kept: Mapping[str, int], mappings: Sequence[MappingRef],
    moves: Sequence[MappingMove], output_lang: str,
) -> list[PreviewRow]:
    """바뀌는 마디만, 새 나무 차례 — 사라지는 마디는 옛 나무에서 바로 앞의 남는 마디 행 뒤."""
    by_id = {node.id: node for node in old_nodes}
    path_of = {node.id: node.path for node in old_nodes}
    count_of: dict[int, int] = defaultdict(int)
    for row in mappings:
        count_of[row.target_node_id] += 1
    moved_in: dict[str, int] = defaultdict(int)
    moved_out: dict[int, int] = defaultdict(int)
    for move in moves:
        moved_out[move.from_node_id] += 1
        if move.mode == "moved":
            moved_in[move.to_path] += 1

    def before_side(node: OldNode) -> RowSide:
        return RowSide(node.path, format_node_label(node), pick_node_title(node, node.title_ko, node.title_en, output_lang),
                       count_of[node.id], moved_out[node.id])

    def after_side(node: NodeDraft) -> RowSide:
        kept_rows = count_of[kept[node.path]] if node.path in kept else 0
        return RowSide(node.path, format_node_label(node), pick_node_title(node, node.title_ko, node.title_en, output_lang),
                       kept_rows + moved_in[node.path], moved_in[node.path])

    placed: list[tuple[tuple[int, int, int], PreviewRow]] = []
    new_order = {node.path: node.order_index for node in draft.nodes}
    for node in draft.nodes:
        old_id = kept.get(node.path)
        if old_id is None:
            placed.append(((node.order_index, 0, 0), PreviewRow("added", None, after_side(node))))
            continue
        old = by_id[old_id]
        if old.retired:
            placed.append(((node.order_index, 0, 0), PreviewRow("added", None, after_side(node))))
            continue
        old_parent = path_of.get(old.parent_id) if old.parent_id is not None else None
        if (old.level, old.label, old.title_ko, old.title_en, old.is_section, old_parent) != (
            node.level, node.label, node.title_ko, node.title_en, node.is_section, node.parent_path
        ):
            placed.append(((node.order_index, 0, 0), PreviewRow("changed", before_side(old), after_side(node))))
    anchor = -1
    for node in sorted(old_nodes, key=lambda item: item.order_index):
        if node.path in kept:
            anchor = new_order[node.path]
        elif not node.retired:
            placed.append(((anchor, 1, node.order_index), PreviewRow("removed", before_side(node), None)))
    return [row for _, row in sorted(placed, key=lambda item: item[0])]


def plan_reread(
    old_nodes: Sequence[OldNode], old_lines: Sequence[OldLine], mappings: Sequence[MappingRef], draft: TreeDraft, *,
    output_lang: str, old_warnings: Sequence[Mapping[str, object]], edits: int, restores: Sequence[DemoteRestore] = (),
) -> RereadPlan:
    """다시 읽기 계획 하나 — 미리 보기(apply false)와 쓰기가 같은 값을 쓴다. old_warnings는 문서의 나무 경고만, restores는 지워지는
    합치기 · 묶음 닫기 고침이 옮긴 매핑(기록의 moved_mappings 가운데 moved). 사람이 연 묶음은 초안에 다시 놓고 그 초안을 plan.draft로 낸다."""
    draft, fallback = _place_hand_groups(old_nodes, old_lines, draft, output_lang)
    draft_paths = {node.path for node in draft.nodes}
    kept = {node.path: node.id for node in old_nodes if node.path in draft_paths}
    removed_ids = tuple(node.id for node in old_nodes if node.path not in draft_paths)
    moves, dropped = _plan_moves(old_nodes, old_lines, mappings, draft, kept, fallback)
    moves = [*_plan_restores(old_nodes, mappings, kept, restores), *moves]
    moved_ids = {move.mapping_id for move in moves} | {row.id for row in dropped}
    counts = RereadCounts(
        sections_before=sum(1 for node in old_nodes if node.is_section and not node.retired),
        sections_after=sum(1 for node in draft.nodes if node.is_section),
        mappings_kept=sum(1 for row in mappings if row.id not in moved_ids),
        mappings_moved=sum(1 for move in moves if move.mode == "moved"),
        mappings_merged=sum(1 for move in moves if move.mode == "same"),
        mappings_removed=len(dropped),
        edits_removed=edits,
    )
    changed = edits > 0 or not _is_same_tree(old_nodes, old_lines, draft, old_warnings)
    rows = _build_rows(old_nodes, draft, kept, mappings, moves, output_lang) if changed else []
    return RereadPlan(
        draft=draft, changed=changed, kept=kept, removed_node_ids=removed_ids, moves=tuple(moves), removed_mappings=tuple(dropped),
        counts=counts, rows=tuple(rows[:MAX_REREAD_ROWS]), more_rows=max(0, len(rows) - MAX_REREAD_ROWS),
    )
