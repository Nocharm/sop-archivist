"""To-be Step No. 꼴 — format_step_no의 표 시험(N11-T2 · N11-AC3)과 한 행에 묶인 대상들의 꼴 format_step_nos(G1 · Q07-3). 이 꼴은 이
함수들에서만 정한다(G15)."""

from dataclasses import dataclass

import pytest

from app.sop.export_rows import format_step_no, format_step_nos


@dataclass(frozen=True)
class Node:
    id: int
    parent_id: int | None
    path: str
    level: str
    label: str
    number_parts: tuple[int | str, ...]


WI_NODES = {
    node.id: node
    for node in (
        Node(1, None, "ch2", "chapter", "Chapter 2", (2,)),
        Node(2, 1, "ch2/2.1", "step", "2.1", (2, 1)),
        Node(3, 2, "ch2/2.1/B", "line", "B", ("B",)),
        Node(4, 3, "ch2/2.1/B/B-1", "line", "B-1", ("B", 1)),
        Node(5, None, "ch3", "chapter", "Chapter 3", (3,)),
        Node(6, 5, "ch3/B", "line", "B", ("B",)),
        Node(7, 1, "ch2/A", "line", "A", ("A",)),  # 단계가 있는 Chapter에서 단계 앞의 줄
        Node(8, None, "part:app1", "part", "Appendix 1", (1,)),
        Node(9, None, "part:docinfo", "part", "Document Information", ()),
        Node(10, None, "part:flow", "part", "Process Flow", ()),
        Node(11, None, "part:rel", "part", "Document Relationships", ()),
        Node(12, None, "part:doc", "part", "Document", ()),
        Node(13, None, "6.1.2", "clause", "6.1.2", (6, 1, 2)),
        Node(14, None, "6", "clause", "6", (6,)),
        Node(15, None, "ch4/4.2#2", "step", "4.2", (4, 2)),
    )
}


def _parent(node: Node) -> Node | None:
    return WI_NODES.get(node.parent_id) if node.parent_id is not None else None


@pytest.mark.parametrize(
    ("node_id", "expected"),
    [
        (2, "Chapter 2, 2.1"),  # WI 단계
        (5, "Chapter 3"),  # 단계 없는 Chapter
        (1, "Chapter 2"),  # 단계가 있는 Chapter 자체(1단계는 줄 마디만 막는다)
        (13, "6.1.2"),  # SOP 조항
        (14, "6"),
        (3, "B (Chapter 2, 2.1)"),  # 줄 마디(2단계)
        (4, "B-1 (Chapter 2, 2.1)"),
        (6, "B (Chapter 3)"),
        (7, "A (Chapter 2)"),
        (8, "Appendix 1"),  # 부분은 라벨 그대로
        (9, "Document Information"),
        (10, "Process Flow"),
        (11, "Document Relationships"),
        (12, "Document"),
        (15, "Chapter 4, 4.2"),  # 같은 경로가 두 번 나온 마디도 문서에 적힌 번호 그대로(#2 꼬리는 화면 라벨만)
    ],
)
def test_step_no_follows_the_answer_sheet_forms(node_id: int, expected: str) -> None:
    assert format_step_no(WI_NODES[node_id], _parent) == expected


@pytest.mark.parametrize(
    ("node_ids", "expected"),
    [
        ((3,), "B (Chapter 2, 2.1)"),  # 대상 하나면 format_step_no 그대로
        ((3, 4), "B, B-1 (Chapter 2, 2.1)"),  # 같은 섹션의 묶음 둘 — 열쇠를 처음 나온 차례로 잇는다
        ((4, 3, 4), "B-1, B (Chapter 2, 2.1)"),  # 겹치는 열쇠는 한 번
        ((2, 3), "B (Chapter 2, 2.1)"),  # 섹션 자신이 섞이면 열쇠만 — 섹션 몫은 따로 쓰지 않는다
        ((6, 5), "B (Chapter 3)"),
        ((5,), "Chapter 3"),
    ],
)
def test_one_row_joins_the_group_keys_of_one_section(node_ids: tuple[int, ...], expected: str) -> None:
    assert format_step_nos([WI_NODES[node_id] for node_id in node_ids], _parent) == expected
