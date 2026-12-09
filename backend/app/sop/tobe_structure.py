"""To-be 구조 고침의 판정(2026-12-06 명세) — 줄이 섹션 경계에 닿았나(`find_line_edges`), 보내면 섹션이 비나(`leaves_section_empty`),
합칠 곳(`map_merge_targets` — 앞 섹션 또는 윗섹션), 줄을 새 섹션 머리로 올리지 못하는 까닭(`map_promote_blocks` · `is_new_path_too_deep`).
순수 계산이다(DB 없음). `/tobe` 읽기(can_demote · edge · can_promote)와 고침 검사(tobe_edit)가 이 함수들을 같이 쓴다 — 화면은 사본을 두지 않는다(G15).

받는 마디는 보이는 마디만이다(숨긴 마디는 tobe_live가 거른다). 줄의 섹션은 `tobe_tree.find_section_node` 하나로 정한다. 경계는 언어마다
따로 본다 — 두 언어 세트는 문서의 다른 자리(국문 반쪽 · 영문 반쪽)에 놓여, 한 언어의 줄 차례에서만 앞뒤 줄이 이웃이다.
"""

from collections import Counter
from collections.abc import Iterable, Mapping
from typing import Literal, NamedTuple, Protocol, TypeVar

from app.sop.tobe_tree import find_section_node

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
