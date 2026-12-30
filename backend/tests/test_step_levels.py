"""To-be Step No. 줄여 쓰기 — 고를 수 있는 단계의 표, 저장 · 되돌리기, 결과 표와 Excel이 같은 글(사용자 결정 2026-12-29 · 2026-12-30)."""

from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.sop.export_rows import StepParagraph, list_step_levels
from app.sop.step_levels import list_rule_levels
from tests.sop_helpers import OUTSIDER, OWNER
from tests.test_mappings_api import Desk, inline_extract, permissions  # noqa: F401 -- autouse 준비를 함께 쓴다

CH2, S21 = StepParagraph("Chapter 2", "chapter", 1), StepParagraph("2.1", "step", 2)
A, C612 = StepParagraph("A", "letter", 3), StepParagraph("6.1.2", "clause", 3)


@pytest.mark.parametrize(("markers", "paragraph", "preceding", "expected", "rules"), [
    ([], A, [CH2, S21], ["A (Chapter 2, 2.1)", "2.1", "Chapter 2"], (0, 1, 1, 2)),
    ([], StepParagraph("A-1", "letter", 4), [CH2, S21, A], ["A-1 (Chapter 2, 2.1)", "A (Chapter 2, 2.1)", "2.1", "Chapter 2"], (0, 2, 1, 3)),
    (["1)", "2)"], A, [CH2, S21], ["1), 2) (A, Chapter 2, 2.1)", "A (Chapter 2, 2.1)", "2.1", "Chapter 2"], (0, 2, 1, 3)),
    (["1)"], S21, [CH2], ["1) (Chapter 2, 2.1)", "2.1", "Chapter 2"], (0, 1, 1, 2)),
    ([""], S21, [CH2], ["Chapter 2, 2.1", "2.1", "Chapter 2"], (0, 1, 1, 2)),
    ([], C612, [], ["6.1.2", "6.1", "6"], (0, 0, 1, 2)),
    ([], StepParagraph("", "table", 4, name="Table 1"), [C612], ["Table 1 (6.1.2)", "6.1.2", "6.1", "6"], (0, 1, 1, 3)),
    ([], StepParagraph("", "none", 1, name="Sample prep"), [CH2, S21], ["Sample prep (Chapter 2, 2.1)", "2.1", "Chapter 2"], (0, 1, 1, 2)),
    ([], CH2, [], ["Chapter 2"], (0, 0, 0, 0)),
    ([], StepParagraph("Appendix A", "appendix", 1), [], ["Appendix A"], (0, 0, 0, 0)),
    ([], StepParagraph("", "none", 1, "Records"), [], ["Records"], (0, 0, 0, 0)),
])
def test_levels_drop_the_own_place_first_and_then_the_number(markers, paragraph, preceding, expected, rules) -> None:  # noqa: ANN001
    levels = list_step_levels(markers, paragraph, preceding)

    assert (list(levels), list_rule_levels(levels)) == (expected, rules)


def test_one_level_up_counts_from_the_level_picked_now() -> None:
    levels = ["A-1 (Chapter 2, 2.1)", "A (Chapter 2, 2.1)", "2.1", "Chapter 2"]

    assert [list_rule_levels(levels, level) for level in range(4)] == [(0, 2, 1, 3), (0, 2, 2, 3), (0, 2, 3, 3), (0, 2, 3, 3)]


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _send(desk: Desk, key: str, *paths: str) -> None:
    desk.save({"op": "set", "sources": [desk.source(key)], "targets": [desk.target(path) for path in paths], "origin": "human"})


def _preview(desk: Desk) -> dict:
    return desk.client.get(f"/api/bundles/{desk.bundle_id}/export/preview", headers=OWNER).json()


def _steps(desk: Desk) -> list[dict]:
    return [step for row in _preview(desk)["sheets"][0]["rows"] for group in row["meta"].get("groups", []) for step in group["steps"]]


def _texts(desk: Desk) -> list[str]:
    return [step["text"] for step in _steps(desk)]


def _excel_texts(desk: Desk) -> list[str]:
    data = desk.client.get(f"/api/bundles/{desk.bundle_id}/export.xlsx", headers=OWNER).content
    sheet = load_workbook(BytesIO(data)).worksheets[0]
    # 결과표는 문서 정보 아래에 있다 — 9열의 끝 칸이 Justification인 줄이 머리 줄
    head = next(row for row in sheet.iter_rows() if row[-1].value == "Justification")
    column = [cell.value for cell in head].index("Step No.", 4) + 1
    return [text for (text,) in sheet.iter_rows(min_row=head[0].row + 1, min_col=column, max_col=column, values_only=True) if text]


def _set_all(desk: Desk, rule: str, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/step-levels", json={"revision": desk.revision, "rule": rule}, headers=headers)


def test_a_picked_level_reads_the_same_in_the_table_and_the_excel_and_undoes(desk: Desk) -> None:
    _send(desk, "7.4.1", "Chapter 1/1.1")
    _send(desk, "7.5", "Chapter 2/2.1")
    (first, _) = _steps(desk)
    (place,) = first["places"]
    assert (place["levels"], place["level"]) == (["Chapter 1, 1.1", "1.1", "Chapter 1"], 0)

    desk.save({"op": "step_level", "mapping_ids": [place["card_id"]], "level": 1})

    assert _texts(desk) == _excel_texts(desk) == ["1.1", "Chapter 2, 2.1"]
    assert _steps(desk)[0]["places"][0]["level"] == 1
    assert desk.undo().status_code == 200
    assert _texts(desk) == ["Chapter 1, 1.1", "Chapter 2, 2.1"]


def test_steps_that_read_the_same_become_one(desk: Desk) -> None:
    _send(desk, "7.4.1", "Chapter 1/1.1", "Chapter 1")
    top = next(step for step in _steps(desk) if step["text"] == "Chapter 1, 1.1")["places"][0]

    desk.save({"op": "step_level", "mapping_ids": [top["card_id"]], "level": 2})

    (step,) = _steps(desk)
    assert (step["text"], len(step["places"]), len(step["paragraph_ids"])) == ("Chapter 1", 2, 2)


def test_a_level_stays_when_the_text_is_written_and_a_too_high_one_reads_as_the_last(desk: Desk) -> None:
    _send(desk, "7.4.1", "Chapter 1/1.1")
    card = _steps(desk)[0]["places"][0]["card_id"]
    desk.save({"op": "step_level", "mapping_ids": [card], "level": 20})

    desk.save({"op": "edit_row", "mapping_id": card, "justification_extra": "Moved."})

    assert _texts(desk) == ["Chapter 1"]


def test_the_whole_table_changes_by_one_rule_in_one_undo(desk: Desk) -> None:
    for key, path in (("7.4", "Chapter 1/1.1"), ("7.4.1", "Chapter 2/2.1"), ("7.5", "Chapter 1")):
        _send(desk, key, path)
    assert _preview(desk)["steps"] == {"total": 3, "changes": [0, 2, 2, 2]}

    assert _set_all(desk, "number").status_code == 200

    assert _texts(desk) == ["1.1", "2.1", "Chapter 1"]
    assert _preview(desk)["steps"] == {"total": 3, "changes": [2, 0, 2, 2]}  # 한 단계 위는 지금 표기(1.1)에서 센다 - Chapter 1
    assert desk.undo().status_code == 200
    assert _texts(desk) == ["Chapter 1, 1.1", "Chapter 2, 2.1", "Chapter 1"]


def test_levels_are_for_members_known_rules_and_rows_that_can_be_picked(desk: Desk) -> None:
    desk.save({"op": "set", "sources": [{"kind": "document", "id": desk.asis_doc}], "targets": [desk.target("Chapter 1/1.1")], "origin": "human"})
    place = _steps(desk)[0]["places"][0]

    assert place["card_id"] is None and place["levels"][0] == "Chapter 1, 1.1"  # 문서째 보낸 곳은 고를 수 없다
    refused = _set_all(desk, "number")
    assert (refused.status_code, refused.json()["detail"]["code"]) == (422, "row_not_editable")
    assert _set_all(desk, "number", OUTSIDER).status_code == 404
    assert _set_all(desk, "short").status_code == 422
