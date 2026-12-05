"""물려받기 판정 — resolve_targets(줄 > 묶음 > 문서, position 차례, 1:다)와 read_group_state(unassigned · assigned · split ·
partial · empty)의 표 시험(N9-T1), 보낸 곳이 지워진 까닭 find_target_removal(D25)."""

from dataclasses import dataclass
from datetime import datetime

import pytest

from app.sop.mapping_rules import (
    SourceRef,
    Target,
    TargetRemoval,
    find_target_removal,
    index_rows,
    read_group_state,
    resolve_targets,
)


@dataclass(frozen=True)
class Row:
    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_node_id: int | None = None
    position: int = 0


DOC, GROUP, LINE = 1, 10, 100
LINE_REF = SourceRef(line_id=LINE, group_id=GROUP, document_id=DOC)
DOC_ROW = Row(1, "document", DOC, "node", 501)
GROUP_ROW = Row(2, "group", GROUP, "node", 502)
LINE_ROW = Row(3, "line", LINE, "node", 503)


@pytest.mark.parametrize(
    ("rows", "expected"),
    [
        ([], []),
        ([DOC_ROW], [Target("node", 501, "document", 1)]),
        ([DOC_ROW, GROUP_ROW], [Target("node", 502, "group", 2)]),
        ([DOC_ROW, GROUP_ROW, LINE_ROW], [Target("node", 503, "line", 3)]),
        ([DOC_ROW, LINE_ROW], [Target("node", 503, "line", 3)]),
        # 다른 묶음 · 다른 줄의 행은 물려받지 않는다
        ([Row(4, "group", 11, "node", 504), Row(5, "line", 101, "node", 505)], []),
        ([Row(6, "group", GROUP, "deleted")], [Target("deleted", None, "group", 6)]),
        ([Row(7, "line", LINE, "na"), GROUP_ROW], [Target("na", None, "line", 7)]),
    ],
)
def test_the_most_specific_source_wins(rows: list[Row], expected: list[Target]) -> None:
    assert resolve_targets(LINE_REF, index_rows(rows)) == expected


def test_several_targets_come_in_position_order() -> None:
    rows = [Row(9, "group", GROUP, "node", 602, position=1), Row(8, "group", GROUP, "node", 601, position=0)]

    resolved = resolve_targets(LINE_REF, index_rows(rows))

    assert [(target.node_id, target.mapping_id) for target in resolved] == [(601, 8), (602, 9)]


def test_a_level_without_an_id_is_skipped() -> None:
    # 묶음 머리(줄 없음)와 묶음에 들지 않은 줄(묶음 없음)도 같은 함수로 푼다
    rows = index_rows([DOC_ROW, GROUP_ROW, LINE_ROW])

    assert resolve_targets(SourceRef(line_id=None, group_id=GROUP, document_id=DOC), rows)[0].via == "group"
    assert resolve_targets(SourceRef(line_id=None, group_id=None, document_id=DOC), rows)[0].via == "document"
    assert resolve_targets(SourceRef(line_id=LINE, group_id=None, document_id=DOC), rows)[0].via == "line"


A = [Target("node", 1, "group", 1)]
A_FROM_LINE = [Target("node", 1, "line", 9)]
B = [Target("node", 2, "line", 2)]
A_AND_B = [Target("node", 1, "group", 1), Target("node", 2, "group", 3)]
B_AND_A = [Target("node", 2, "group", 3), Target("node", 1, "group", 1)]
DELETED = [Target("deleted", None, "document", 4)]


@pytest.mark.parametrize(
    ("resolved", "expected"),
    [
        ([], "empty"),  # 내용 줄이 없는 묶음(그림만)
        ([[], [], []], "unassigned"),
        ([A, A, A], "assigned"),
        ([A, A_FROM_LINE], "assigned"),  # 어디서 물려받았든 같은 대상이면 같다
        ([A_AND_B, B_AND_A], "assigned"),  # 같은 대상 집합(차례는 가리지 않는다)
        ([DELETED], "assigned"),
        ([A, B], "split"),
        ([A, A_AND_B], "split"),
        ([A, DELETED], "split"),
        ([A, []], "partial"),
        ([A, B, []], "partial"),  # 빈 줄이 하나라도 있으면 갈라졌어도 partial
    ],
)
def test_group_state_comes_from_its_content_lines(resolved: list[list[Target]], expected: str) -> None:
    assert read_group_state(resolved) == expected



# --- 보낸 곳이 지워진 까닭(D25) ---

OLD = TargetRemoval(event_id=10, keys=frozenset({("group", GROUP)}), document_name="WI-1", at=datetime(2026, 12, 1), actor="a")
NEW = TargetRemoval(event_id=20, keys=frozenset({("document", DOC)}), document_name="WI-2", at=datetime(2026, 12, 2), actor="b")
KEYS = [("group", GROUP), ("document", DOC), ("line", LINE)]


@pytest.mark.parametrize(
    ("state", "rows", "removals", "touched", "expected"),
    [
        ("unassigned", [], [OLD], {}, OLD),
        ("partial", [], [OLD], {}, OLD),
        ("unassigned", [], [OLD, NEW], {}, NEW),  # 가장 나중의 지우기
        ("unassigned", [], [], {}, None),
        # 그 묶음에 닿지 않는 대상의 지우기
        ("unassigned", [], [TargetRemoval(30, frozenset({("group", 11)}), "WI-3", datetime(2026, 12, 3), "c")], {}, None),
        # 할 일이 아니면(다른 곳을 물려받거나 새로 보냈다) 까닭이 없다
        ("assigned", [], [OLD], {}, None),
        ("split", [], [OLD], {}, None),
        ("empty", [], [OLD], {}, None),
        # 잃은 대상에 제 행이 다시 생겼으면 그 지우기는 끝났다 — 앞의 다른 지우기가 남으면 그것
        ("partial", [GROUP_ROW], [OLD], {}, None),
        ("partial", [DOC_ROW], [OLD, NEW], {}, OLD),
        # 지운 뒤 그 대상을 건드린 쓰기(보내고 비움)가 있으면 끝났다 — 지우기 앞의 쓰기 · 다른 대상의 쓰기는 상관없다
        ("unassigned", [], [OLD], {("group", GROUP): 11}, None),
        ("unassigned", [], [OLD], {("group", GROUP): 9}, OLD),
        ("unassigned", [], [OLD], {("group", 11): 12}, OLD),
        # 열쇠 단위 — 문서째 열쇠를 건드려도 묶음 열쇠가 잃은 앞의 까닭은 남는다
        ("unassigned", [], [OLD, NEW], {("document", DOC): 21}, OLD),
    ],
)
def test_target_removal_marks_a_group_still_to_do(
    state: str, rows: list[Row], removals: list[TargetRemoval], touched: dict, expected: TargetRemoval | None
) -> None:
    assert find_target_removal(KEYS, state, removals, touched, index_rows(rows)) == expected
