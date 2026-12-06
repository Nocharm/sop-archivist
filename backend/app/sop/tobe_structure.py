"""To-be 구조 고침의 판정(2026-12-06 명세) — 줄이 섹션 경계에 닿았나(`find_line_edges`), 보내면 섹션이 비나(`leaves_section_empty`),
합칠 앞 섹션(`find_previous_section`).
순수 계산이다(DB 없음). `/tobe` 읽기(can_demote · edge)와 고침 검사(tobe_edit)가 이 함수들을 같이 쓴다 — 화면은 사본을 두지 않는다(G15).

받는 마디는 보이는 마디만이다(숨긴 마디는 tobe_live가 거른다). 줄의 섹션은 `tobe_tree.find_section_node` 하나로 정한다. 경계는 언어마다
따로 본다 — 두 언어 세트는 문서의 다른 자리(국문 반쪽 · 영문 반쪽)에 놓여, 한 언어의 줄 차례에서만 앞뒤 줄이 이웃이다.
"""

from collections import Counter
from collections.abc import Iterable, Mapping
from typing import Literal, Protocol, TypeVar

from app.sop.tobe_tree import find_section_node

Edge = Literal["first", "last"]
EDGE_FIRST, EDGE_LAST = "first", "last"
MIN_KEPT_LINES = 1  # 경계 옮기기 뒤 섹션이 언어마다 남겨야 하는 줄 수 — 0이면 매핑이 걸린 채 빈 섹션이 생긴다(합치기는 demote로)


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


def map_previous_sections(nodes: Mapping[int, NodeT]) -> dict[int, int]:
    """섹션 마디 → 앞 섹션에 합칠 곳(같은 부모의 바로 앞 형제가 같은 수준의 섹션일 때만). 합칠 곳이 없는 마디는 빠진다.

    바로 앞 형제가 섹션이 아니거나(단계가 있는 Chapter) 수준이 다르면(부분 ↔ 조항) 합치지 않는다 — 건너뛰어 더 앞으로 가지 않는다.
    """
    siblings: dict[int | None, list[NodeT]] = {}
    for node in nodes.values():
        siblings.setdefault(node.parent_id, []).append(node)
    found: dict[int, int] = {}
    for group in siblings.values():
        group.sort(key=lambda node: (node.order_index, node.id))
        for previous, node in zip(group, group[1:], strict=False):
            if node.is_section and previous.is_section and previous.level == node.level:
                found[node.id] = previous.id
    return found


def find_previous_section(node: NodeT, nodes: Mapping[int, NodeT]) -> NodeT | None:
    """그 마디를 합칠 앞 섹션(map_previous_sections와 같은 규칙) — 없으면 None."""
    previous = map_previous_sections(nodes).get(node.id)
    return nodes[previous] if previous is not None else None
