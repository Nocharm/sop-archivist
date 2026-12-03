"""물려받기 판정 — resolve_targets(줄 > 묶음 > 문서, position 차례, 1:다)와 read_group_state(unassigned · assigned · split ·
partial · empty)의 표 시험(N9-T1)."""

from dataclasses import dataclass

import pytest

from app.sop.mapping_rules import SourceRef, Target, index_rows, read_group_state, resolve_targets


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
