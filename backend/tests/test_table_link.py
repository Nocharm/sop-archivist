"""표째 잇기(F4) — 판정(table_link.plan_table_link)과 사람의 저장이 같은 답을 내는가, 표째로 이은 뒤 진행 수 · 결과물 A에 칸 줄이 없는가."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop.models import TargetSentence
from app.sop.table_link import TableCell, TableSide, is_cell_text_same, plan_table_link
from tests.ai_fixtures import MatchBundle, make_match_bundle, read_decision, read_links, read_rows
from tests.docx_factory import make_grid_table, make_list, make_row, numbered, p, tbl
from tests.sop_helpers import AUTHOR, WRITTEN_CAPTION, find_unit, get_view, save_group

pytestmark = pytest.mark.usefixtures("clean_sop", "legacy_split_rule")

CELLS = [["합성 항목", "합성 값"], ["합성 압력", "합성 결과"]]
LOOSE = "합성 결과."  # 끝 마침표만 다르다 — 같은 글
REWRITTEN = "합성 결과 범위"
ELSEWHERE = "합성 표 밖의 문장을 적는다."


def side(rows: int, cols: int, *cells: tuple[int, int, int, str]) -> TableSide:
    return TableSide(rows, cols, [TableCell(cell_id, row, col, "ko", text) for cell_id, row, col, text in cells])


OLD_2X2 = side(2, 2, (1, 0, 0, "합성 항목"), (2, 0, 1, "합성 값"), (3, 1, 0, "합성 압력"), (4, 1, 1, "합성 결과"))


# --- 판정 ---


def test_same_grid_and_same_cell_text_is_as_is_with_every_cell_linked() -> None:
    new = side(2, 2, (11, 0, 0, "합성 항목"), (12, 0, 1, "합성 값"), (13, 1, 0, "합성 압력"), (14, 1, 1, LOOSE))

    plan = plan_table_link(OLD_2X2, new)

    assert plan.change_type == "as_is"
    assert plan.cell_links == ((11, 1), (12, 2), (13, 3), (14, 4))
    assert (plan.changed_cells, plan.grid_change) == ((), None)


def test_one_cell_with_other_text_is_rewritten_and_names_that_cell() -> None:
    new = side(2, 2, (11, 0, 0, "합성 항목"), (12, 0, 1, "합성 값"), (13, 1, 0, "합성 압력"), (14, 1, 1, REWRITTEN))

    plan = plan_table_link(OLD_2X2, new)

    assert (plan.change_type, plan.changed_cells) == ("rewritten", (14,))
    assert len(plan.cell_links) == 4  # 바뀐 칸도 칸끼리 잇는다


def test_other_grid_is_rewritten_with_the_grid_change_and_no_cell_links() -> None:
    new = side(3, 2, (11, 0, 0, "합성 항목"))

    plan = plan_table_link(OLD_2X2, new)

    assert (plan.change_type, plan.cell_links, plan.changed_cells) == ("rewritten", (), ())
    assert plan.grid_change == ((2, 2), (3, 2))


def test_an_old_cell_without_a_new_cell_is_rewritten_but_an_extra_new_cell_is_not() -> None:
    fewer = side(2, 2, (11, 0, 0, "합성 항목"), (12, 0, 1, "합성 값"), (13, 1, 0, "합성 압력"))
    more = side(2, 2, (11, 0, 0, "합성 항목"), (12, 0, 1, "합성 값"), (13, 1, 0, "합성 압력"), (14, 1, 1, "합성 결과"), (15, 1, 1, "덧붙인 칸 문장"))

    assert plan_table_link(OLD_2X2, fewer).change_type == "rewritten"
    assert plan_table_link(OLD_2X2, more).change_type == "as_is"  # 새 칸 문장은 신규일 뿐 표 모양은 지킨다


def test_cell_text_is_compared_after_the_same_text_normalization() -> None:
    assert is_cell_text_same("1.1 합성 항목을 적는다.", "합성 항목을 적는다")
    assert is_cell_text_same("“합성” 값 – 10", '"합성" 값 - 10')
    assert not is_cell_text_same("합성 값 10", "합성 값 20")


def test_an_automatic_number_in_the_number_cell_is_compared_both_with_and_without_it() -> None:
    """꼴로는 떼지 않는 자동 번호("가." · "A." · "i.")도 번호 칸 자리(content_start)로 뗀 내용과 견준다 — 원문 그대로 옮긴 칸이 다름이 되지 않게."""
    assert is_cell_text_same("가. 합성 항목", "가. 합성 항목", 3)  # 원문 그대로 놓은 칸 — New 글은 번호를 품은 원문 글
    assert is_cell_text_same("가. 합성 항목", "합성 항목", 3)
    assert is_cell_text_same("가. 합성 항목", "나. 합성 항목", 3, 3)  # 번호만 다르다
    assert not is_cell_text_same("가. 합성 항목", "나. 합성 항목", 3)  # New 쪽 번호 열을 모르면 다른 글
    assert not is_cell_text_same("가. 합성 항목", "가. 합성 값", 3, 3)


# --- 사람의 저장 ---


def read_tables(client: TestClient, bundle: MatchBundle) -> tuple[int, list[dict], TargetSentence, list[TargetSentence]]:
    """Old 표 단위와 그 칸 단위(문서 순서), New 표 새 문장과 그 칸 새 문장(행 · 열 순)."""
    view = get_view(client, bundle.id, bundle.old_document_id)
    (table_unit,) = [unit["id"] for unit in view["units"] if unit["kind"] == "table"]
    old_cells = [unit for unit in view["units"] if unit["group_unit_id"] == table_unit and unit["kind"] == "cell_sentence"]
    rows = read_rows(TargetSentence)
    (new_table,) = [row for row in rows if row.kind == "table" and row.parent_target_id is None]
    new_cells = sorted((row for row in rows if row.parent_target_id == new_table.id), key=lambda row: (row.cell_row, row.cell_col))
    return table_unit, old_cells, new_table, new_cells


def build_whole_table_body(table_unit: int, new_table: TargetSentence, cell_sources: dict[int, list[int]]) -> dict[str, Any]:
    """화면의 표째 잇기와 같은 요청 — Old 표 단위 하나를 New 표에, 칸 단위를 칸 새 문장에(F4-R2)."""
    rows = read_rows(TargetSentence)
    (table,) = [row for row in rows if row.id == new_table.id]  # 앞 저장이 올린 revision으로
    cells = [row for row in rows if row.parent_target_id == new_table.id]
    return {
        "action": "confirm",
        "units": [{"unit_id": table_unit, "revision": read_decision(table_unit).revision, "disposition": "assigned"}],
        "targets": [
            {"key": f"t{table.id}", "id": table.id, "revision": table.revision, "kind": "table", "source_unit_ids": [table_unit]},
            *(
                {"key": f"t{cell.id}", "id": cell.id, "revision": cell.revision, "kind": "sentence", "source_unit_ids": cell_sources.get(cell.id, [])}
                for cell in cells
            ),
        ],
    }


def link_whole_table(client: TestClient, bundle: MatchBundle) -> tuple[int, list[dict], TargetSentence]:
    """칸 자리끼리(같은 격자 2x2, 칸마다 한 문장) 이어 확정한다."""
    table_unit, old_cells, new_table, new_cells = read_tables(client, bundle)
    sources = {cell.id: [old["id"]] for cell, old in zip(new_cells, old_cells, strict=True)}
    response = save_group(client, bundle.id, build_whole_table_body(table_unit, new_table, sources))
    assert response.status_code == 200, response.text
    return table_unit, old_cells, new_table


def read_type(target_id: int) -> str | None:
    (row,) = [row for row in read_rows(TargetSentence) if row.id == target_id]
    return row.change_type


@pytest.mark.parametrize(("new_cell", "expected"), [("합성 결과", "as_is"), (LOOSE, "as_is"), (REWRITTEN, "rewritten")])
def test_saving_a_whole_table_settles_the_same_type_as_the_plan(client: TestClient, new_cell: str, expected: str) -> None:
    bundle = make_match_bundle(client, tbl(CELLS), tbl([CELLS[0], [CELLS[1][0], new_cell]]))

    _, _, new_table = link_whole_table(client, bundle)

    assert read_type(new_table.id) == expected


def read_json(client: TestClient, bundle: MatchBundle, path: str) -> Any:
    response = client.get(f"/api/bundles/{bundle.id}{path}", headers=AUTHOR)
    assert response.status_code == 200, response.text
    return response.json()


def read_a_units(client: TestClient, bundle: MatchBundle) -> list[int]:
    return [row["unit_id"] for row in read_json(client, bundle, "/outputs/a") if row["row_kind"] in ("unit", "table", "cell")]


def test_a_cell_linked_outside_the_table_keeps_its_row_until_the_ask_removes_that_link(client: TestClient) -> None:
    """칸 단위로 표 밖에 이은 칸은 표째로 이어도 제 줄이 남는다(그 자리가 보여야 한다) — 화면은 묻고 그 이음을 지운 요청을 보낸다(F4-R7)."""
    bundle = make_match_bundle(client, tbl(CELLS), tbl(CELLS) + p(ELSEWHERE))
    table_unit, old_cells, new_table, new_cells = read_tables(client, bundle)
    first = old_cells[0]["id"]
    (elsewhere,) = [row for row in read_rows(TargetSentence) if row.confirmed_text == ELSEWHERE]
    sources = {cell.id: [old["id"]] for cell, old in zip(new_cells, old_cells, strict=True)}
    body = build_whole_table_body(table_unit, new_table, sources)
    kept = {"key": f"t{elsewhere.id}", "id": elsewhere.id, "revision": elsewhere.revision, "kind": "sentence", "source_unit_ids": [first]}

    assert save_group(client, bundle.id, {**body, "targets": [*body["targets"], kept]}).status_code == 200
    assert (elsewhere.id, first) in read_links()
    assert read_a_units(client, bundle).count(first) == 1

    stripped = build_whole_table_body(table_unit, new_table, sources)
    stripped["removed_target_ids"] = [elsewhere.id]
    assert save_group(client, bundle.id, stripped).status_code == 200
    assert (elsewhere.id, first) not in read_links()
    assert read_type(new_table.id) == "as_is"
    assert read_a_units(client, bundle) == [table_unit]


def test_old_cells_end_with_the_whole_table_in_progress_and_outputs(client: TestClient) -> None:
    """표째로 이으면 Old 칸은 따로 잇지 않아도 표와 함께 끝나고(F4-R4), 결과물 A에는 표 한 줄만 있다(F4-R5)."""
    bundle = make_match_bundle(client, p(ELSEWHERE) + tbl(CELLS), tbl(CELLS))

    def read(path: str) -> Any:
        return read_json(client, bundle, path)

    before = read("")["progress"]
    table_unit, old_cells, _ = link_whole_table(client, bundle)

    progress = read("")["progress"]
    assert (progress["total"], progress["confirmed"], progress["unassigned"]) == (before["total"], 1, before["total"] - 1)
    rows = read("/outputs/a")
    unit_rows = [row["unit_id"] for row in rows if row["row_kind"] in ("unit", "table", "cell")]
    assert table_unit in unit_rows and not {cell["id"] for cell in old_cells} & set(unit_rows)
    assert not [row for row in rows if row["row_kind"] == "new"]  # 이은 칸 새 문장은 신규 줄로도 나가지 않는다
    assert find_unit(get_view(client, bundle.id, bundle.old_document_id), ELSEWHERE)["id"] in unit_rows


@pytest.mark.parametrize(("new_cell", "change_type", "changed"), [("합성 결과", "as_is", 0), (LOOSE, "as_is", 0), (REWRITTEN, "rewritten", 1)])
def test_output_a_counts_the_changed_cells_of_a_whole_table(client: TestClient, new_cell: str, change_type: str, changed: int) -> None:
    """결과물 A의 표 줄이 표째로 이었음과 바뀐 칸 수를 싣는다(F4-R5 — Excel Change summary) — 저장과 같은 판정(plan_table_link)이다."""
    bundle = make_match_bundle(client, tbl(CELLS), tbl([CELLS[0], ["합성 압력", new_cell]]))
    table_unit, _, _ = link_whole_table(client, bundle)

    (row,) = [row for row in read_json(client, bundle, "/outputs/a") if row["unit_id"] == table_unit]

    (step,) = row["dest_steps"]
    assert (step["is_whole_table"], step["change_type"], step["changed_cells"]) == (True, change_type, changed)
    assert step["step_no"] == row["step_no"] == "Unnumbered table 1"  # 양쪽 다 캡션 없는 첫 표 — 이름은 결과물 언어(기본 en)


# --- 자동 번호 칸 · 짝 표 ---

GANADA = make_list(0, [("ganada", "%1.")], [1])


def numbered_table(rows: list[list[str]]) -> str:
    """칸마다 자동 번호("가." · "나." …)가 걸린 표 — 번호는 문서 글에 없고 번호 칸으로 간다."""
    return make_grid_table(len(rows[0]), "".join(make_row([numbered(text, 1) for text in row]) for row in rows))


def test_placing_a_table_with_numbered_cells_as_it_is_stays_as_is(client: TestClient) -> None:
    """평소 놓기(새 SOP에 Old 표를 그대로)도 칸 글 비교를 지난다 — 화면은 칸 글로 번호를 품은 원문 글을 보내고(buildGroupSave), 그대로면 그대로다."""
    bundle = make_match_bundle(client, numbered_table(CELLS), p(ELSEWHERE), has_assign=True, numbering=GANADA)
    view = get_view(client, bundle.id, bundle.old_document_id)
    table = next(unit for unit in view["units"] if unit["kind"] == "table")
    cells = [unit for unit in view["units"] if unit["group_unit_id"] == table["id"] and unit["kind"] == "cell_sentence"]
    assert cells and all(cell["number"] and cell["number"]["content_start"] > 0 for cell in cells), cells  # 번호가 번호 칸에 있다
    blocks = {block["id"]: block for block in view["blocks"]}
    place = {"target_doc_id": bundle.sop_id, "slot_key": "purpose"}
    body = {
        "action": "confirm",
        "units": [{"unit_id": table["id"], "revision": read_decision(table["id"]).revision, "disposition": "assigned"}],
        "targets": [
            {"key": "t", **place, "kind": "table", "lang": "neutral", "grid": {"rows": 2, "cols": 2}, "source_unit_ids": [table["id"]]},
            *(
                {
                    "key": f"c{cell['id']}", **place, "kind": "sentence", "lang": cell["lang"], "text": cell["text"], "parent_key": "t",
                    "source_unit_ids": [cell["id"]], "cell_row": blocks[cell["block_id"]]["row_index"], "cell_col": blocks[cell["block_id"]]["col_index"],
                }
                for cell in cells
            ),
            {"key": "cap", **place, "kind": "sentence", "lang": "en", "text": WRITTEN_CAPTION, "parent_key": "t", "source_unit_ids": []},
        ],
    }

    response = save_group(client, bundle.id, body)

    assert response.status_code == 200, response.text
    (placed,) = [target for target in response.json()["targets"] if target["kind"] == "table"]
    assert placed["change_type"] == "as_is"


def test_a_whole_table_link_with_the_same_numbered_cells_is_as_is(client: TestClient) -> None:
    """이미 쓴 New 표 칸의 번호는 제 New 단위의 번호 열로 뗀다 — 양쪽에 같은 자동 번호가 붙은 같은 표는 변경 없음이다."""
    bundle = make_match_bundle(client, numbered_table(CELLS), numbered_table(CELLS), numbering=GANADA)

    _, _, new_table = link_whole_table(client, bundle)

    assert read_type(new_table.id) == "as_is"


def test_a_new_table_takes_one_old_table_only(client: TestClient) -> None:
    """표 새 문장의 원문 표 출처는 하나다(R28) — 그래서 저장의 표 종류 판정(_keeps_table_shape · _has_changed_cell)은 첫 출처만 본다."""
    english = [["Item", "Value"], ["Pressure", "Result"]]
    bundle = make_match_bundle(client, tbl(CELLS) + tbl(english), tbl(CELLS))
    view = get_view(client, bundle.id, bundle.old_document_id)
    tables = [unit["id"] for unit in view["units"] if unit["kind"] == "table"]
    (new_table,) = [row for row in read_rows(TargetSentence) if row.kind == "table" and row.parent_target_id is None]
    body = build_whole_table_body(tables[0], new_table, {})
    body["units"].append({"unit_id": tables[1], "revision": read_decision(tables[1]).revision, "disposition": "assigned"})
    body["targets"][0]["source_unit_ids"] = tables

    response = save_group(client, bundle.id, body)

    assert response.status_code == 422, response.text
    assert response.json()["detail"]["reason"] == "invalid_table_target"


def test_a_table_never_has_a_pair_so_the_whole_table_link_carries_one_old_table(client: TestClient) -> None:
    """F4-R6 "Old 표 짝은 둘 다 같은 New 표에"는 일어나지 않는다 — 표 단위는 언어 중립이라 저절로 짝지어지지 않고(units._find_code_pairs ·
    ai.pairing은 글 단위만), 사람이 맺으려 해도 422다(pairs.create_pair TEXT_KINDS). 그래서 표째 잇기는 늘 Old 표 하나를 싣는다(R28과 맞다)."""
    english = [["Item", "Value"], ["Pressure", "Result"]]
    bundle = make_match_bundle(client, p("합성 장비를 점검한다.") + tbl(CELLS) + p("Inspect the synthetic unit.") + tbl(english), tbl(CELLS))
    view = get_view(client, bundle.id, bundle.old_document_id)
    tables = [unit for unit in view["units"] if unit["kind"] == "table"]
    assert len(tables) == 2 and all(table["pair_id"] is None and table["lang"] == "neutral" for table in tables), tables

    response = client.post(
        f"/api/bundles/{bundle.id}/documents/{bundle.old_document_id}/pairs",
        json={"revision": view["document"]["revision"], "unit_ids": [table["id"] for table in tables]}, headers=AUTHOR,
    )

    assert response.status_code == 422, response.text
    assert response.json()["detail"]["code"] == "invalid_unit_kind"
