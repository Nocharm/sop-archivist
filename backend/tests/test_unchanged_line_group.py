"""바뀌지 않음의 줄 대상 묶음(줄 단위 매핑 설계 §5.6) — 견줄 As-is 줄은 그 묶음으로 간 줄만(Excel 행과 같은 줄)."""

from dataclasses import dataclass

from app.sop.mapping_rules import SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE
from app.sop.unchanged import CompareInputs, _AsisRef, _Place
from app.sop.unchanged_rules import CompareLine


@dataclass(frozen=True)
class Row:
    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_paragraph_id: int | None = None
    position: int = 0
    target_line_id: int | None = None


DOC, P, T = 1, 10, 20
A, A2, B = 101, 102, 103  # As-is 문단 P의 줄
L1, L2, L3 = 201, 202, 203  # To-be 문단 T의 줄
ASIS = {DOC: [_AsisRef(CompareLine(line_id, "en", text, paragraph_id=P), P, DOC) for line_id, text in ((A, "Wear gloves"), (A2, "Use mask"), (B, "Wash hands"))]}
TOBE = {T: [CompareLine(line_id, "en", text, paragraph_id=T) for line_id, text in ((L1, "Wear gloves"), (L2, "Use mask"), (L3, "Wash hands"))]}


def _inputs(rows: list[Row]) -> CompareInputs:
    return CompareInputs(rows, ASIS, {T: _Place(DOC, "1.1", "clause")}, TOBE, {L1: T, L2: T, L3: T})


def test_line_group_compares_only_the_lines_sent_to_that_group() -> None:
    # P → L1 · L2, 그 안의 줄 b는 제 행으로 L2 · L3 — b는 P의 묶음(L1 · L2)으로 가지 않으니 견주지 않는다(Excel 행 [a, a2]와 같다)
    rows = [
        Row(1, SOURCE_PARAGRAPH, P, TARGET_LINE, target_line_id=L1),
        Row(2, SOURCE_PARAGRAPH, P, TARGET_LINE, target_line_id=L2, position=1),
        Row(3, SOURCE_LINE, B, TARGET_LINE, target_line_id=L2),
        Row(4, SOURCE_LINE, B, TARGET_LINE, target_line_id=L3, position=1),
    ]
    inputs = _inputs(rows)

    asis, tobe = inputs.collect_compare_lines(rows[0])

    assert [line.id for line in asis] == [A, A2]
    assert [line.id for line in tobe] == [L1, L2]
    assert inputs.judge(rows[0]).state == "same"
    assert [line.id for line in inputs.collect_compare_lines(rows[2])[0]] == [B]
    assert inputs.judge(rows[2]).state == "same"  # b의 묶음은 L2 · L3 — "Wash hands"는 L3과 맺는다
