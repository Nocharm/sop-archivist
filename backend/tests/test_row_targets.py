"""To-be 세 칸(row_targets.py) — Step No.가 같은 문서끼리의 묶음, Excel 칸 글의 번호 표시와 세 칸의 줄 맞춤(사용자 결정 2026-12-30)."""

import pytest

from app.sop.row_targets import TargetPlace, format_target_cells, group_targets, label_places


def place(doc: str, step: str, *, at: int = 0, paragraph_id: int = 0, title: str | None = None) -> TargetPlace:
    """문서 차례는 번호 글의 첫 글자(A, B, …)다."""
    return TargetPlace(
        order=(ord(doc[0]), at), document_id=ord(doc[0]), doc_no=doc, title=title if title is not None else f"Title {doc}", step_no=step,
        paragraph_id=paragraph_id,
    )


def read(*places: TargetPlace) -> list[tuple[list[str], list[str]]]:
    return [([doc.doc_no for doc in group.docs], [step.text for step in group.steps]) for group in group_targets(places)]


@pytest.mark.parametrize(("places", "expected"), [
    ([place("A", "1")], [(["A"], ["1"])]),
    ([place("C", "1"), place("A", "1"), place("B", "1")], [(["A", "B", "C"], ["1"])]),  # 보낸 차례가 아니라 문서 차례
    ([place("A", "1"), place("D", "2"), place("B", "1")], [(["A", "B"], ["1"]), (["D"], ["2"])]),
    ([place("A", "2", at=5), place("A", "1", at=3)], [(["A"], ["1", "2"])]),  # 문단 차례
    ([place("A", "1"), place("A", "2", at=1), place("B", "1")], [(["A"], ["1", "2"]), (["B"], ["1"])]),  # 번호가 하나라도 다르면 다른 묶음
    ([place("A", "1"), place("A", "1", at=1)], [(["A"], ["1"])]),  # 같은 번호는 한 번
    ([], []),
])
def test_documents_with_the_same_steps_are_one_group(places: list[TargetPlace], expected: list) -> None:
    assert read(*places) == expected


def test_a_step_keeps_every_paragraph_it_stands_for() -> None:
    group = group_targets([place("A", "1", paragraph_id=11), place("B", "1", paragraph_id=21), place("A", "1", at=1, paragraph_id=12)])[0]

    assert group.steps[0].paragraph_ids == [11, 12, 21]


def test_one_group_has_no_marks() -> None:
    assert format_target_cells([]) == ("", "", "")
    assert format_target_cells(group_targets([place("A", "Chapter 2, 2.1")])) == ("A", "Title A", "Chapter 2, 2.1")
    groups = group_targets([place("A", "Chapter 2, 2.1"), place("B", "Chapter 2, 2.1"), place("A", "Chapter 2, 2.3", at=1), place("B", "Chapter 2, 2.3", at=1)])
    assert format_target_cells(groups) == ("A,\nB", "Title A,\nTitle B", "Chapter 2, 2.1, Chapter 2, 2.3")


def test_groups_start_on_the_same_line_in_all_three_cells() -> None:
    long_title = "Operation and maintenance of the synthetic balance and its printer"
    groups = group_targets([
        place("A", "1", title=long_title), place("B", "1", title="저울 운영"), place("C", "Chapter 2, 2.1"), place("C", "Chapter 2, 2.10", at=1),
        place("C", "Chapter 2, 2.11", at=2), place("D", "3"),
    ])

    docs, titles, steps = (text.split("\n") for text in format_target_cells(groups))

    for mark in "①②③":
        assert len({next(at for at, line in enumerate(lines) if line.startswith(mark)) for lines in (docs, titles, steps)}) == 1
    assert docs[:2] == ["① A,", "\N{IDEOGRAPHIC SPACE} B"] and docs[-1] == "③ D"
    assert len(titles) > 5 and all(len(line) <= 32 for line in titles)  # 긴 제목은 미리 접는다 — Excel이 다시 접으면 묶음이 어긋난다
    assert "② Chapter 2, 2.1, Chapter 2," not in "\n".join(steps)  # Step No. 하나가 두 줄로 갈라지지 않는다


def spot(doc: str, *levels: str, level: int = 0) -> TargetPlace:
    return TargetPlace(order=(ord(doc[0]), 0), document_id=ord(doc[0]), doc_no=doc, title="", step_no=levels[level], paragraph_id=0, levels=levels, level=level)


@pytest.mark.parametrize(("places", "expected"), [
    ([spot("A", "6.1"), spot("B", "Chapter 2, 2.1")], ["6.1", "Chapter 2, 2.1"]),
    ([spot("A", "a (Chapter 2, 2.1)", "Chapter 2, 2.1", level=1), spot("B", "6.1")], ["Chapter 2, 2.1", "6.1"]),  # 줄여 쓴 단계도 보이는 그대로
    # 한 문서 안에서 줄인 글이 같아지면 그곳들만 원래 번호
    ([spot("A", "a (2.1)", "2.1", level=1), spot("A", "b (2.1)", "2.1", level=1), spot("A", "3.1")], ["a (2.1)", "b (2.1)", "3.1"]),
    ([spot("A", "6.1", "6", level=1), spot("A", "6.1.1", "6.1", "6", level=1), spot("A", "6.2", "6", level=1)], ["6.1", "6.1.1", "6.2"]),  # 되돌린 번호가 줄여 쓴 다른 곳과 또 같다
    # 번호가 같은 다른 문서가 있으면 그 행 모두 문서 번호, 여러 곳인 문서는 번호까지
    ([spot("A", "6.1"), spot("B", "6.1"), spot("C", "7.1")], ["A", "B", "C"]),
    ([spot("A", "6.1"), spot("A", "6.2"), spot("B", "6.1")], ["A 6.1", "A 6.2", "B"]),
    ([spot("A", "a (2.1)", "2.1", level=1), spot("A", "b (2.1)", "2.1", level=1), spot("B", "2.1")], ["A a (2.1)", "A b (2.1)", "B"]),
    ([spot("A", "a (2.1)", "2.1", level=1), spot("A", "b (2.1)", "2.1", level=1), spot("B", "a (2.1)")], ["A a (2.1)", "A b (2.1)", "B"]),  # 되돌린 원래 번호가 다른 문서와 같다
    ([spot("A", "Intro"), spot("A", "Intro")], ["Intro", "Intro"]),  # 원래 번호로도 갈리지 않는다
    ([spot("A", ""), spot("B", "6.1")], ["A", "6.1"]),
    ([], []),
])
def test_names_after_split_texts(places: list[TargetPlace], expected: list[str]) -> None:
    assert label_places(places) == expected


def test_more_groups_than_circled_numbers() -> None:
    places = [TargetPlace(order=(at, 0), document_id=at, doc_no=f"D{at}", title="", step_no=str(at), paragraph_id=at) for at in range(22)]

    docs = format_target_cells(group_targets(places))[0].split("\n")

    assert docs[19].startswith("⑳ ") and docs[20].startswith("(21) ")
