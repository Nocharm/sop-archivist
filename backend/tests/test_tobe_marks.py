"""새로 더함 · 뺌 표시(mappings의 added · no_row) — As-is 행을 읽는 곳에 새지 않고, 싣기 · 빼기 · As-is를 보내면 지우기 · 되돌리기가 매핑
저장 길 그대로 돈다(새로 더함 설계 §4 · §8)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest, mappings
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from tests.access_helpers import add_grant
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import STYLES, h
from tests.sop_helpers import EDITOR, OWNER, add_member
from tests.tobe_only_helpers import MarkDesk


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


# --- 새지 않기 (Task 1.1) ---


def test_marks_are_not_asis_rows(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send("1", "1")
    asked = {"paragraph_ids": [desk.paragraph("2", "asis"), desk.paragraph("3", "asis")]}

    def read() -> dict[str, object]:
        mappings = desk.get("/mappings")
        ranked = client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=asked, headers=OWNER)
        assert ranked.status_code == 200, ranked.text
        return {
            **{name: mappings[name] for name in ("rows", "progress", "documents", "paragraphs")},
            "recommendations": ranked.json(), "exact": desk.get("/exact-matches"),
            "excel_rows": [sheet["total"] for sheet in desk.get("/export/preview")["sheets"]],
        }

    before = read()
    desk.insert_mark("added", desk.paragraph("2"))
    desk.insert_mark("no_row", desk.paragraph("3"))

    after = read()
    # 실은 표시(added)만 첫 시트에 한 행 - 뺀 표시(no_row)는 어디에도 없다. 나머지 읽기는 표시를 모른다
    first, *others = before.pop("excel_rows")
    assert after.pop("excel_rows") == [first + 1, *others]
    assert after == before


# --- 싣기 · 빼기 (Task 1.3) ---

BODY = "Alpha step text.\nBeta step text.\nGamma step text."


def _code(response: Any) -> tuple[int, str]:  # noqa: ANN401 -- httpx 응답
    return response.status_code, response.json()["detail"]["code"]


def test_mark_added_fills_the_text(client: TestClient) -> None:
    desk = MarkDesk(client, tobe=build_docx(
        h("1. Purpose") + p("Purpose line one.") + h("2. Pump") + p("Alpha step text.") + p("Beta step text.") + p("Gamma step text.")
        + h("3. Title alone"), styles=STYLES,
    ))

    saved = desk.mark("added", "2", "3")

    assert saved["changed"] and desk.marks() == [("added", desk.paragraph("2"), None), ("added", desk.paragraph("3"), None)]
    whole, title_only = desk.mark_rows()
    assert (whole["change_summary"], whole["change_summary_source"]) == (BODY, "compare")  # 제목은 빼고 본문만
    assert whole["change_summary_segments"][0] == ["add", "Alpha step text."] and whole["change_summary_by"] == "qa.member"
    assert title_only["change_summary"] == "Title alone"  # 제목뿐이면 제목을(번호는 떼고)
    # 매핑 행 목록에는 섞이지 않는다
    assert saved["rows_changed"] == [] and desk.get("/mappings")["rows"] == []


def test_mark_added_takes_every_new_line(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")

    desk.mark("added", "2")

    assert desk.marks() == [("added", None, desk.line("Beta")), ("added", None, desk.line("Gamma"))]
    assert [row["change_summary"] for row in desk.mark_rows()] == ["Beta step text.\nGamma step text."] * 2
    assert "2" not in desk.remaining()


@pytest.mark.parametrize("edited", [False, True])
def test_mark_again_adds_later_lines(client: TestClient, edited: bool) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    beta = desk.line("Beta")
    desk.mark("added", "2")
    if edited:
        desk.edit_mark(desk.mark_rows()[0]["id"], change_summary={"source": "manual", "text": "Two new checks."}, justification_extra="New.")
    # 새 줄이 하나 더 — Beta를 나눈 뒤 조각의 표시만 지운다
    desk.desk.edit("split_line", [beta], doc=desk.tobe, at=len("Beta "))
    piece = next(row["id"] for row in desk.mark_rows() if row["target_line_id"] == desk.line("step text."))
    desk.save({"op": "remove", "mapping_ids": [piece]})
    assert desk.remaining()["2"] == ("lines", ["step text."])

    desk.mark("added", "2")

    rows = desk.mark_rows()
    assert len(rows) == 3 and {row["target_line_id"] for row in rows} == {beta, desk.line("step text."), desk.line("Gamma")}
    texts = {(row["change_summary"], row["change_summary_source"], row["justification_extra"]) for row in rows}
    assert texts == {("Two new checks.", "edited", "New.") if edited else ("Beta\nstep text.\nGamma step text.", "compare", "")}


def test_mark_switches_and_removes(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.mark("added", "2")
    desk.edit_mark(desk.mark_rows()[0]["id"], justification_extra="New step.")

    desk.mark("no_row", "2")
    assert desk.marks() == [("no_row", desk.paragraph("2"), None)]

    desk.mark("added", "2")
    (row,) = desk.mark_rows()
    assert (row["source_kind"], row["justification_extra"], row["change_summary"]) == ("added", "New step.", BODY)

    again = desk.mark("added", "2")  # 이미 실은 문단을 또 실어도 바뀌지 않는다 — 되돌리기 한 번을 먹지 않게
    assert not again["changed"]

    desk.save({"op": "remove", "mapping_ids": [row["id"]]})
    assert desk.marks() == [] and "2" in desk.remaining()


def test_line_marks_turn_into_one_once_the_asis_is_gone(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2")
    desk.edit_mark(desk.mark_rows()[0]["id"], justification_extra="New lines.")
    desk.clear("1")

    desk.mark("added", "2")

    (row,) = desk.mark_rows()
    assert (row["target_paragraph_id"], row["change_summary"], row["justification_extra"]) == (desk.paragraph("2"), BODY, "New lines.")


def test_mark_refusals(client: TestClient) -> None:
    desk = MarkDesk(client)
    other = MarkDesk(client)
    desk.send("1", "1")

    def refuse(paragraph_id: int) -> tuple[int, str]:
        return _code(desk.post({"op": "mark", "mark": "added", "paragraph_ids": [desk.paragraph("2"), paragraph_id]}))

    assert refuse(desk.paragraph("2", "asis")) == (422, "mark_not_tobe")
    assert refuse(other.paragraph("2")) == (422, "mark_not_tobe")
    assert refuse(desk.paragraph("1")) == (422, "mark_nothing")  # 받았고 새 줄이 없다
    assert desk.marks() == []  # 하나라도 안 되면 아무것도 쓰지 않는다


def test_edit_row_on_a_mark(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.mark("added", "2")
    desk.mark("no_row", "3")
    added, dropped = (row["id"] for row in desk.mark_rows())

    desk.edit_mark(added, justification_extra="New step.", change_summary={"source": "picklist", "text": "Added."})
    (row, _) = desk.mark_rows()
    assert (row["justification_extra"], row["change_summary"], row["change_summary_source"]) == ("New step.", "Added.", "picklist")

    desk.edit_mark(added, change_summary={"source": "compare"})
    assert desk.mark_rows()[0]["change_summary"] == BODY

    url = f"/api/bundles/{desk.bundle_id}/mappings"
    assert _code(client.get(f"{url}/{added}/compare", headers=OWNER)) == (422, "row_not_editable")  # 견줄 As-is가 없다
    assert _code(desk.post({"op": "edit_row", "mapping_id": dropped, "justification_extra": "x"})) == (422, "row_not_editable")
    assert _code(desk.post({"op": "edit_row", "mapping_id": added, "unchanged_override": "unchanged"})) == (422, "row_not_editable")


# --- As-is를 보내면 지우기 · 되돌리기 (Task 1.4) ---


def _send_paragraph(desk: MarkDesk) -> dict:
    return desk.send("1", "2")


def _send_line(desk: MarkDesk) -> dict:
    return desk.send_line("1", "Beta", op="add")


def _send_exact(desk: MarkDesk) -> dict:
    body = {"revision": desk.desk.revision, "items": [{"paragraph_id": desk.paragraph("2", "asis"), "target_paragraph_id": desk.paragraph("2")}]}
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/exact-matches/send", json=body, headers=OWNER)
    assert response.status_code == 200 and response.json()["sent"] == 1, response.text
    return response.json()


@pytest.mark.parametrize("send", [_send_paragraph, _send_line, _send_exact])
def test_sending_asis_clears_the_marks_and_one_undo_returns_them(client: TestClient, send: Any) -> None:  # noqa: ANN401 -- 보내는 함수
    # Review Focus 2
    desk = MarkDesk(client)
    desk.mark("added", "2", "3")
    desk.edit_mark(desk.mark_rows()[0]["id"], justification_extra="New step.", change_summary={"source": "manual", "text": "Written by hand."})
    before, sent_before = desk.mark_rows(), desk.get("/mappings")["rows"]

    sent = send(desk)

    assert sent["marks_removed"] == 1 and desk.marks() == [("added", desk.paragraph("3"), None)]

    undone = desk.undo()
    assert undone.status_code == 200, undone.text
    assert desk.mark_rows() == before and desk.get("/mappings")["rows"] == sent_before


def test_dropped_marks_clear_without_counting(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.mark("no_row", "2")

    assert desk.send("1", "2")["marks_removed"] == 0
    assert desk.marks() == []


def test_sending_the_same_again_keeps_the_marks(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2")
    before = desk.mark_rows()

    again = desk.send_line("1", "Alpha")

    assert not again["changed"] and desk.mark_rows() == before


def test_undo_is_not_blocked_by_another_persons_mark(client: TestClient) -> None:
    desk = MarkDesk(client)
    add_member(client, desk.bundle_id, "qa.lead")
    desk.mark("added", "1")
    desk.mark("added", "2", headers=EDITOR)

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.marks() == [("added", desk.paragraph("2"), None)]


def test_undo_mark_after_the_source_paragraph_is_gone(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2")
    # 표시가 있는 줄을 새 문단으로 — 처음 문단은 위에 붙여 없앤다
    beta = desk.line("Beta")
    first = desk.paragraph("2")
    desk.desk.edit("new_paragraph", [beta], doc=desk.tobe)
    desk.edit_mark(desk.mark_rows()[0]["id"], justification_extra="Moved along.")
    desk.desk.edit("attach_up", desk.desk.lines_of(first, desk.tobe), doc=desk.tobe, confirm=True)
    assert first not in {item["id"] for item in desk.desk.read(desk.tobe)["paragraphs"]}

    undone = desk.undo()
    assert undone.status_code == 200, undone.text
    assert {row["justification_extra"] for row in desk.mark_rows()} == {""} and len(desk.mark_rows()) == 2

    # 대상 줄이 사라졌으면 되살리지 못한다
    desk.save({"op": "remove", "mapping_ids": [row["id"] for row in desk.mark_rows()]})
    desk.desk.edit("hide", [beta], doc=desk.tobe, confirm=True)
    assert _code(desk.undo()) == (409, "undo_conflict")


def test_justification_lists_include_marks(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send("1", "1")
    desk.save({"op": "edit_row", "mapping_id": desk.get("/mappings")["rows"][0]["id"], "justification_extra": "Same reason."})
    desk.mark("added", "2")
    desk.edit_mark(desk.mark_rows()[0]["id"], justification_extra="Same reason.")

    assert desk.get("/justifications")["items"] == [{"text": "Same reason.", "rows": 2, "paragraphs": 2}]

    body = {"revision": desk.desk.revision, "from": "Same reason.", "to": "Better reason."}
    response = client.post(f"/api/bundles/{desk.bundle_id}/justifications/replace", json=body, headers=OWNER)
    assert response.status_code == 200, response.text
    assert desk.mark_rows()[0]["justification_extra"] == "Better reason."


# --- 문단 조작과 되돌리기 (Task 1.5, Review Focus 3) ---


def _undo_edit(desk: MarkDesk) -> None:
    response = desk.desk.undo(doc=desk.tobe)
    assert response.status_code == 200, response.text


def test_attaching_a_marked_paragraph_removes_the_mark_and_undo_returns_it(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.mark("added", "2")
    desk.edit_mark(desk.mark_rows()[0]["id"], justification_extra="New step.")
    before = desk.mark_rows()
    lines = desk.desk.lines_of(desk.paragraph("2"), desk.tobe)

    asked = desk.desk.edit("attach_up", lines, doc=desk.tobe)
    assert (asked["applied"], asked["mappings_removed"]) == (False, 1)  # 쓴 글이 지워지니 묻는다
    desk.desk.edit("attach_up", lines, doc=desk.tobe, confirm=True)
    assert desk.marks() == []

    _undo_edit(desk)
    assert desk.mark_rows() == before


def test_line_marks_follow_the_line_to_its_new_paragraph(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2")
    first, beta = desk.paragraph("2"), desk.line("Beta")
    before = desk.mark_rows()

    desk.desk.edit("new_paragraph", [beta], doc=desk.tobe)
    assert desk.mark_rows() == before
    # 처음 문단을 위에 붙여 없애도 옮겨 간 줄의 표시는 산다 — 확인을 물을 것도 없다
    gone = desk.desk.edit("attach_up", desk.desk.lines_of(first, desk.tobe), doc=desk.tobe)
    assert gone["applied"] and first not in {item["id"] for item in desk.desk.read(desk.tobe)["paragraphs"]}
    assert desk.mark_rows() == before
    desk.get("/mappings")  # 열쇠의 문단이 없어도 읽는다

    _undo_edit(desk)
    _undo_edit(desk)
    assert desk.mark_rows() == before


def test_hiding_a_marked_line_removes_its_mark_and_undo_returns_it(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2")
    before = desk.mark_rows()

    desk.desk.edit("hide", [desk.line("Beta")], doc=desk.tobe, confirm=True)
    assert desk.marks() == [("added", None, desk.line("Gamma"))]

    _undo_edit(desk)
    assert desk.mark_rows() == before


def test_undo_returns_a_line_mark_whose_source_paragraph_went_earlier(client: TestClient) -> None:
    """표시의 source_id는 열쇠일 뿐이다 — 그 문단이 이미 없어도 지운 표시는 되돌아온다."""
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2")
    first, beta = desk.paragraph("2"), desk.line("Beta")
    desk.desk.edit("new_paragraph", [beta], doc=desk.tobe)
    desk.desk.edit("attach_up", desk.desk.lines_of(first, desk.tobe), doc=desk.tobe, confirm=True)
    before = desk.mark_rows()

    desk.desk.edit("hide", [beta], doc=desk.tobe, confirm=True)
    assert len(desk.marks()) == len(before) - 1

    _undo_edit(desk)
    assert desk.mark_rows() == before


# --- 스텝 1 검토에서 나온 것 (2026-12-11) ---


def test_arrival_is_not_read_from_object_addresses(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 지운 행의 메모리 주소를 새 행이 다시 쓰면(여럿을 한 번에 보낼 때 가끔) 새로 온 As-is가 있던 행으로 보여 표시가 남았다
    monkeypatch.setattr(mappings, "id", lambda _row: 0, raising=False)
    desk = MarkDesk(client)
    desk.mark("added", "2")

    saved = desk.send("1", "2")

    assert saved["marks_removed"] == 1 and desk.marks() == []


def _mark_names(desk: MarkDesk) -> dict[int, str]:
    return {item["paragraph_id"]: item["mark"] for item in desk.get("/mappings")["coverage"]["marks"]}


def test_undo_that_brings_the_asis_back_outranks_a_later_whole_mark(client: TestClient) -> None:
    desk = MarkDesk(client)
    add_member(client, desk.bundle_id, "qa.lead")
    desk.send("1", "2")
    desk.clear("1")
    desk.mark("added", "2", headers=EDITOR)

    assert desk.undo().status_code == 200

    # 받은 문단이다 - 문단째 표시는 힘이 없고, 맺지 않은 줄이 새 줄로 나온다
    assert _mark_names(desk) == {} and desk.remaining()["2"] == ("lines", BODY.split("\n"))
    found = desk.get("/to-be-only")
    assert found["added"] == [] and found["dropped"] == []
    desk.mark("added", "2")
    assert {line_id for _, _, line_id in desk.marks()} == {desk.line(start) for start in ("Alpha", "Beta", "Gamma")}


def test_the_later_of_two_whole_marks_wins(client: TestClient) -> None:
    desk = MarkDesk(client)
    add_member(client, desk.bundle_id, "qa.lead")
    desk.mark("added", "2")
    desk.save({"op": "remove", "mapping_ids": [desk.mark_rows()[0]["id"]]})
    desk.mark("no_row", "2", headers=EDITOR)

    assert desk.undo().status_code == 200

    assert _mark_names(desk) == {desk.paragraph("2"): "no_row"}
    found = desk.get("/to-be-only")
    assert found["added"] == [] and [item["label"] for item in found["dropped"]] == ["2"]


def test_a_whole_mark_outranks_line_marks_once_the_asis_is_gone(client: TestClient) -> None:
    desk = MarkDesk(client)
    add_member(client, desk.bundle_id, "qa.lead")
    desk.mark("added", "2")
    desk.send_line("1", "Alpha")
    desk.mark("no_row", "2", headers=EDITOR)

    assert desk.undo().status_code == 200

    found = desk.get("/to-be-only")
    assert [(item["label"], item["n_lines"]) for item in found["added"]] == [("2", 0)] and found["dropped"] == []
    desk.mark("no_row", "2")  # 다시 정하면 힘없는 행까지 정리한다
    assert desk.marks() == [("no_row", desk.paragraph("2"), None)]


def _join_two_marked_paragraphs(client: TestClient) -> MarkDesk:
    """받은 문단 1 · 2에 저마다 실은 새 줄이 있고(2의 글은 사람이 썼다) 2를 1에 붙였다."""
    desk = MarkDesk(client, tobe=build_docx(
        h("1. Pump") + p("Alpha step text.") + p("One new line.") + h("2. Motor") + p("Beta step text.") + p("Two new line."), styles=STYLES,
    ))
    desk.send_line("1", "Alpha")
    desk.send_line("3", "Beta")
    desk.mark("added", "1")
    desk.mark("added", "2")
    desk.edit_mark(desk.mark_rows()[1]["id"], justification_extra="By hand.", change_summary={"source": "manual", "text": "Written."})
    desk.desk.edit("attach_up", desk.desk.lines_of(desk.paragraph("2"), desk.tobe), doc=desk.tobe, confirm=True)
    return desk


def test_marking_again_keeps_every_written_text(client: TestClient) -> None:
    desk = _join_two_marked_paragraphs(client)
    assert desk.remaining()["1"] == ("lines", ["2. Motor"])

    desk.mark("added", "1")

    rows = desk.mark_rows()
    assert len(rows) == 3 and [row["change_summary"] for row in rows] == ["One new line.", "Written.", "Written."]
    assert [row["justification_extra"] for row in rows] == ["", "By hand.", "By hand."]


def test_a_whole_mark_takes_the_written_text_of_its_lines(client: TestClient) -> None:
    desk = _join_two_marked_paragraphs(client)
    desk.clear("1")
    desk.clear("3")

    desk.mark("added", "1")

    [row] = desk.mark_rows()
    assert (row["change_summary"], row["justification_extra"]) == ("Written.", "By hand.")


def test_mark_comes_alone(client: TestClient) -> None:
    desk = MarkDesk(client)
    mark = {"op": "mark", "mark": "added", "paragraph_ids": [desk.paragraph("2")]}

    assert desk.post(mark, mark).status_code == 422
    assert desk.marks() == []
