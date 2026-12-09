"""To-be 구조 고침의 판정(2026-12-06 명세) — 줄이 섹션 경계에 닿았나(`find_line_edges`), 보내면 섹션이 비나(`leaves_section_empty`),
합칠 곳(`map_merge_targets` — 앞 섹션 또는 윗섹션), 줄을 새 섹션 머리로 올리지 못하는 까닭(`map_promote_blocks` · `is_new_path_too_deep`),
섹션 안 묶음(G2): 줄에서 묶음을 열지 못하는 까닭(`map_group_start_blocks`), 묶음의 첫 줄(`find_group_first_lines`), 닫을 때 줄이 갈 곳
(`map_group_drop_targets`), 열쇠가 겹치나(`is_group_key_taken`), 사람이 연 묶음인가(`is_hand_group`), 줄 숨기기(C2): 숨겨도 그 마디에
출력 언어 줄이 남나(`count_node_lines` · `can_hide_lines`).
순수 계산이다(DB 없음). `/tobe` 읽기(can_demote · edge · can_promote)와 고침 검사(tobe_edit)가 이 함수들을 같이 쓴다 — 화면은 사본을 두지 않는다(G15).

받는 마디는 보이는 마디만이다(숨긴 마디는 tobe_live가 거른다). 줄의 섹션은 `tobe_tree.find_section_node` 하나로 정한다. 경계는 언어마다
따로 본다 — 두 언어 세트는 문서의 다른 자리(국문 반쪽 · 영문 반쪽)에 놓여, 한 언어의 줄 차례에서만 앞뒤 줄이 이웃이다.
"""

from collections import Counter
from collections.abc import Collection, Iterable, Mapping
from typing import Literal, NamedTuple, Protocol, TypeVar

from app.sop.tobe_tree import LEVEL_LINE, find_section_node

Edge = Literal["first", "last"]
EDGE_FIRST, EDGE_LAST = "first", "last"
MIN_KEPT_LINES = 1  # 경계 옮기기 뒤 섹션이 언어마다 남겨야 하는 줄 수 — 0이면 매핑이 걸린 채 빈 섹션이 생긴다(합치기는 demote로)
# 새 섹션 시작(promote)을 거절하는 까닭 — 거절 코드 tobe_promote_not_allowed의 reason과 같은 낱말(화면 문구 rule.tobe_promote_not_allowed.<까닭>)
PromoteBlock = Literal["section", "nested", "first_line", "too_deep"]
PATH_MAX = 200  # tobe_nodes.path 길이
NEW_PATH_SEGMENT = "edit:"  # 새 섹션의 경로 꼬리(`<부모 경로>/edit:<고침 id>`) — 읽은 경로와 겹치지 않는다(화면 · Excel은 경로를 보이지 않는다)
MAX_EDIT_ID = 2_147_483_647  # 경로 길이를 셀 때 고침 id의 가장 긴 값(int4 최댓값)
# 합칠 곳의 종류 — previous = 같은 부모의 바로 앞 같은 수준 섹션, parent = 첫 자식이 합치는 윗섹션(/tobe demote_into.kind와 같은 낱말)
MergeKind = Literal["previous", "parent"]
MERGE_PREVIOUS, MERGE_PARENT = "previous", "parent"
# 섹션 안 묶음 시작(start_group)을 거절하는 까닭 — 거절 코드 tobe_group_not_allowed의 reason과 같은 낱말(화면 rule.tobe_group_not_allowed.<까닭>).
# 묶음 닫기(drop_group)에 묶음이 아닌 마디를 주면 reason not_group
GroupBlock = Literal["section", "nested", "lang", "first_line", "too_deep"]


class StructNode(Protocol):
    @property
    def id(self) -> int: ...

    @property
    def parent_id(self) -> int | None: ...

    @property
    def is_section(self) -> bool: ...

    @property
    def level(self) -> str: ...

    @property
    def order_index(self) -> int: ...


class PathNode(StructNode, Protocol):
    @property
    def path(self) -> str: ...


class StructLine(Protocol):
    @property
    def id(self) -> int: ...

    @property
    def node_id(self) -> int: ...

    @property
    def lang(self) -> str: ...

    @property
    def order_index(self) -> int: ...


NodeT = TypeVar("NodeT", bound=StructNode)
PathNodeT = TypeVar("PathNodeT", bound=PathNode)
LineT = TypeVar("LineT", bound=StructLine)


def map_node_sections(nodes: Mapping[int, NodeT]) -> dict[int, int | None]:
    """마디 → 그 마디의 섹션 id(자기거나 가장 가까운 섹션 조상, 없으면 None — 단계가 있는 Chapter의 Key Point 줄 등)."""

    def get_parent(node: NodeT) -> NodeT | None:
        return nodes.get(node.parent_id) if node.parent_id is not None else None

    found: dict[int, int | None] = {}
    for node_id, node in nodes.items():
        section = find_section_node(node, get_parent)
        found[node_id] = section.id if section is not None else None
    return found


def list_lang_runs(lines: Iterable[LineT]) -> dict[str, list[LineT]]:
    """언어 → 그 언어 줄의 문서 차례 목록(tobe_lines.order_index, 같으면 id)."""
    runs: dict[str, list[LineT]] = {}
    for line in lines:
        runs.setdefault(line.lang, []).append(line)
    for run in runs.values():
        run.sort(key=lambda line: (line.order_index, line.id))
    return runs


def leaves_section_empty(n_section_lines: int, n_moving: int) -> bool:
    """그 언어에서 섹션의 줄 n_section_lines개 가운데 n_moving개를 다른 섹션으로 보내면 섹션이 비는가(MIN_KEPT_LINES보다 적게 남는가)."""
    return n_section_lines - n_moving < MIN_KEPT_LINES


def find_line_edges(nodes: Mapping[int, NodeT], lines: Iterable[LineT]) -> dict[int, Edge]:
    """경계에 닿은 줄 → first(앞 섹션으로 보낼 수 있다) · last(뒤 섹션으로). 닿지 않은 줄은 빠진다.

    같은 언어 줄 차례에서 바로 앞(뒤) 줄의 섹션이 이 줄의 섹션과 다르면 경계다. 섹션이 없는 줄(단계가 있는 Chapter의 Key Point)은
    옮기지 않고, 그런 줄 쪽으로도 옮기지 않는다 — 고침은 섹션 사이의 경계만 바꾼다. 그 언어에서 섹션의 마지막 남은 줄도 빠진다
    (leaves_section_empty — 섹션이 빈다). 그래서 한 줄이 앞뒤 경계에 함께 닿는 일은 없다(그런 줄은 언어에서 섹션의 하나뿐인 줄이다).
    """
    section_of = map_node_sections(nodes)
    edges: dict[int, Edge] = {}
    for run in list_lang_runs(line for line in lines if line.node_id in section_of).values():
        sections = [section_of[line.node_id] for line in run]
        counts = Counter(sections)
        for index, line in enumerate(run):
            own = sections[index]
            if own is None or leaves_section_empty(counts[own], 1):
                continue
            before = sections[index - 1] if index > 0 else None
            after = sections[index + 1] if index + 1 < len(run) else None
            if before is not None and before != own:
                edges[line.id] = EDGE_FIRST
            elif after is not None and after != own:
                edges[line.id] = EDGE_LAST
    return edges


class MergeTarget(NamedTuple):
    """섹션을 합칠 곳 — into_id 마디와 그 종류(previous · parent)."""

    into_id: int
    kind: MergeKind


def map_merge_targets(nodes: Mapping[int, NodeT]) -> dict[int, MergeTarget]:
    """섹션 마디 → 합칠 곳(demote). 합칠 곳이 없는 마디는 빠진다. `/tobe`의 demote_into와 demote 검사가 이 함수 하나를 쓴다.

    - 같은 부모의 바로 앞 형제가 같은 수준의 섹션이면 그 섹션(previous).
    - 앞 형제가 아예 없고(첫 자식) 윗마디가 섹션이면 윗섹션(parent) — 윗섹션의 제 줄은 첫 자식보다 문서에서 앞이라 줄 차례가 그대로다.
    - 앞 형제가 있는데 섹션이 아니거나(단계가 있는 Chapter) 수준이 다르면(부분 ↔ 조항) 합치지 않는다 — 건너뛰어 더 앞으로도,
      윗섹션으로도 가지 않는다. 윗마디가 섹션이 아니면(단계의 윗마디 Chapter) 첫 자식도 합칠 곳이 없다.
    """
    siblings: dict[int | None, list[NodeT]] = {}
    for node in nodes.values():
        siblings.setdefault(node.parent_id, []).append(node)
    found: dict[int, MergeTarget] = {}
    for parent_id, group in siblings.items():
        group.sort(key=lambda node: (node.order_index, node.id))
        first = group[0]
        parent = nodes.get(parent_id) if parent_id is not None else None
        if first.is_section and parent is not None and parent.is_section:
            found[first.id] = MergeTarget(parent.id, MERGE_PARENT)
        for previous, node in zip(group, group[1:], strict=False):
            if node.is_section and previous.is_section and previous.level == node.level:
                found[node.id] = MergeTarget(previous.id, MERGE_PREVIOUS)
    return found


def is_new_path_too_deep(parent_path: str | None) -> bool:
    """그 부모 아래 새 섹션의 경로(`<부모 경로>/edit:<고침 id>`)가 tobe_nodes.path 길이를 넘는가 — 고침 id는 가장 긴 값으로 셈한다."""
    prefix = f"{parent_path}/" if parent_path is not None else ""
    return len(f"{prefix}{NEW_PATH_SEGMENT}{MAX_EDIT_ID}") > PATH_MAX


def map_promote_blocks(nodes: Mapping[int, PathNodeT], lines: Iterable[LineT]) -> dict[int, PromoteBlock]:
    """줄 → 그 줄을 새 섹션 머리로 올리지 못하는 까닭(올릴 수 있는 줄은 빠진다). 받는 줄은 문서의 모든 줄이다(언어 줄 차례의 이웃을 본다).

    차례대로 본다: section(섹션이 없는 줄 — 단계가 있는 Chapter의 Key Point) → nested(섹션 자신의 줄도, 아랫마디가 없는 바로 아래 줄
    마디(WI A · B)의 줄도 아니다) → first_line(그 언어에서 섹션의 첫 줄 — 원래 섹션이 빈다) → too_deep(새 섹션의 경로가 너무 길다).
    번호 꼴(tobe_label_invalid)은 사람이 적는 번호에 달려 여기서 보지 않는다.
    """
    section_of = map_node_sections(nodes)
    has_children = {node.parent_id for node in nodes.values()}
    blocks: dict[int, PromoteBlock] = {}
    for run in list_lang_runs(lines).values():
        for index, line in enumerate(run):
            section_id = section_of.get(line.node_id)
            if section_id is None:
                blocks[line.id] = "section"
                continue
            holder = nodes[line.node_id]
            if holder.id != section_id and (holder.parent_id != section_id or holder.id in has_children):
                blocks[line.id] = "nested"
            elif index == 0 or section_of.get(run[index - 1].node_id) != section_id:
                blocks[line.id] = "first_line"
            else:
                parent_id = nodes[section_id].parent_id
                parent = nodes.get(parent_id) if parent_id is not None else None
                if is_new_path_too_deep(parent.path if parent is not None else None):
                    blocks[line.id] = "too_deep"
    return blocks


def is_hand_group(node: PathNode) -> bool:
    """사람이 연 묶음(start_group, G2)인가 — 줄 마디이고 경로 끝 마디가 `edit:<고침 id>`(새 섹션 경로와 같은 꼬리 — 읽은 경로와 겹치지 않는다).
    화면의 손질 꼬리표(▸ 열쇠)와 다시 읽기의 다시 놓기가 이 판정 하나를 쓴다."""
    return node.level == LEVEL_LINE and node.path.rsplit("/", 1)[-1].startswith(NEW_PATH_SEGMENT)


def is_open_group(node: StructNode, section_id: int, has_children: Collection[int | None]) -> bool:
    """섹션 바로 아래의, 아랫마디 없는 줄 마디(묶음)인가 — 그 줄에서 묶음을 열면 이 묶음이 둘로 나뉜다(묶음은 한 단계뿐)."""
    return node.level == LEVEL_LINE and node.parent_id == section_id and node.id not in has_children


def map_group_start_blocks(nodes: Mapping[int, PathNodeT], lines: Iterable[LineT], output_lang: str) -> dict[int, GroupBlock]:
    """줄 → 그 줄에서 섹션 안 묶음을 열지 못하는 까닭(열 수 있는 줄은 빠진다). `/lines`의 can_start_group과 start_group 검사가 같이 쓴다.

    차례대로 본다: section(섹션이 없는 줄) → nested(섹션 자신의 줄도, 섹션 바로 아래 아랫마디 없는 묶음의 줄도 아니다 — 묶음 안의 묶음은
    두지 않는다) → lang(묶음 출력 언어 줄이 아니다 — Excel이 한 언어라 시작은 그 언어 줄에만 둔다, 다른 언어 줄은 섹션 · 묶음에 남는다)
    → first_line(이미 묶음의 그 언어 첫 줄 — 그 자리는 Not a group start가 닫는다) → too_deep(새 묶음의 경로가 너무 길다). 섹션의 첫
    줄은 열 수 있다(섹션 자신의 줄이 없어져도 섹션 글은 아래 묶음으로 남는다). 열쇠가 겹치나는 사람이 적는 열쇠에 달려 여기서 보지 않는다.
    """
    section_of = map_node_sections(nodes)
    has_children = {node.parent_id for node in nodes.values()}
    firsts = find_group_first_lines(nodes, lines)
    blocks: dict[int, GroupBlock] = {}
    for line in lines:
        section_id = section_of.get(line.node_id)
        if section_id is None:
            blocks[line.id] = "section"
            continue
        holder = nodes[line.node_id]
        if holder.id != section_id and not is_open_group(holder, section_id, has_children):
            blocks[line.id] = "nested"
        elif line.lang != output_lang:
            blocks[line.id] = "lang"
        elif line.id in firsts:
            blocks[line.id] = "first_line"
        elif is_new_path_too_deep(nodes[section_id].path):
            blocks[line.id] = "too_deep"
    return blocks


def find_group_first_lines(nodes: Mapping[int, NodeT], lines: Iterable[LineT]) -> set[int]:
    """묶음(줄 마디)마다 언어마다 차례가 가장 앞인 줄 — 그 줄의 메뉴가 Not a group start(drop_group)다."""
    first: dict[tuple[int, str], LineT] = {}
    for line in lines:
        node = nodes.get(line.node_id)
        if node is None or node.level != LEVEL_LINE:
            continue
        key = (line.node_id, line.lang)
        current = first.get(key)
        if current is None or (line.order_index, line.id) < (current.order_index, current.id):
            first[key] = line
    return {line.id for line in first.values()}


def map_group_drop_targets(nodes: Mapping[int, NodeT], lines: Iterable[LineT], group_id: int) -> dict[str, int]:
    """묶음을 닫을 때 언어마다 그 줄이 갈 마디 — 그 언어 줄 차례에서 묶음 첫 줄 바로 앞 줄이 든 같은 단계의 앞 묶음(같은 윗마디 아래 줄
    마디 — 앞 줄이 그 아래 묶음(A-1)에 들었으면 거슬러 올라가 A), 그런 묶음이 없으면(앞 줄이 윗마디 자신 · 다른 섹션 · 같은 단계의 섹션)
    묶음의 윗마디(첫 묶음이면 섹션). 그 언어 줄이 없는 언어는 빠진다."""
    group = nodes[group_id]
    parent_id = group.parent_id
    targets: dict[str, int] = {}
    if parent_id is None:
        return targets
    for lang, run in list_lang_runs(lines).items():
        at = next((index for index, line in enumerate(run) if line.node_id == group_id), None)
        if at is None:
            continue
        sibling = nodes.get(run[at - 1].node_id) if at > 0 else None
        while sibling is not None and sibling.id != parent_id and sibling.parent_id != parent_id:
            sibling = nodes.get(sibling.parent_id) if sibling.parent_id is not None else None
        is_group = sibling is not None and sibling.parent_id == parent_id and sibling.level == LEVEL_LINE and sibling.id != group_id
        targets[lang] = sibling.id if is_group and sibling is not None else parent_id
    return targets


class KeyNode(StructNode, Protocol):
    @property
    def label(self) -> str: ...


def is_group_key_taken(nodes: Iterable[KeyNode], section_id: int, key: str) -> bool:
    """그 섹션 바로 아래에 같은 열쇠(라벨)의 묶음이 이미 있나 — 있으면 start_group은 422 group_key_taken. 읽기가 처음부터 겹쳐 놓은
    묶음(같은 글자 둘 — duplicate_path 경고)은 그대로 둔다(사람이 새로 여는 것만 막는다)."""
    return any(node.parent_id == section_id and node.level == LEVEL_LINE and node.label == key for node in nodes)


# --- 줄 숨기기 · 보이기(C2 — As-is와 같은 Hide line · Show line, 원칙 4: 언어는 숨김/보임만) ---


def count_node_lines(lines: Iterable[LineT], lang: str) -> Counter[int]:
    """마디마다 그 마디에 바로 든 그 언어 줄 수 — lines는 보이는 자리의 줄(제목 줄은 빼고 준다 — 섹션 행에 제목으로 보인다)."""
    return Counter(line.node_id for line in lines if line.lang == lang)


def can_hide_lines(output_counts: Mapping[int, int], hiding: Iterable[LineT], output_lang: str) -> bool:
    """줄들을 숨길 수 있나(다른 언어로 돌린다) — 숨길 출력 언어 줄이 하나 이상이고, 그 줄이 바로 든 마디마다 출력 언어 줄이 하나 이상
    남는다. 범위는 매핑 대상 마디 하나 — 섹션 안 묶음(줄 마디, G1)의 줄은 그 묶음에서, 섹션의 제 줄(묶음 밖)은 섹션에서 센다. As-is가
    번호 묶음(매핑 단위)마다 마지막 출력 언어 줄을 지키는 것과 같은 규칙이다 — 남지 않으면 그 대상의 글이 다른 언어 줄로 대신 보이거나
    (1차 D6) 비교 · 바뀌지 않음의 To-be 쪽이 빈다. output_counts는 count_node_lines(보이는 자리의 줄, output_lang)이고, hiding에 든 제목 줄도
    센다(세지 않은 줄을 빼므로 더 엄격할 뿐이다). /lines의 can_hide와 lang 고침 검사가 이 함수 하나를 쓴다."""
    taking = Counter(line.node_id for line in hiding if line.lang == output_lang)
    return bool(taking) and all(output_counts.get(node_id, 0) > count for node_id, count in taking.items())
