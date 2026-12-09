"""바뀌지 않음 API — 매핑 읽기의 상태(N10-R4), 비교 보기(N10-R5), 뒤집기, 기계가 계산한 Change summary와 사유 없음(사용자 결정 2026-12-06),
Excel(R8) — 수용 기준 AC1 · AC2 · AC4 · AC5.

합성 As-is(S_AC1)의 번호 묶음 7.4.1은 줄 셋이다. To-be WI 둘을 코드로 짓는다 — WI-QA-0201의 1.1은 그 세 줄을 같은 글로 담고 줄이 하나 더 있다,
WI-QA-0202의 1.1은 그 가운데 한 줄의 낱말 하나가 다르다.
"""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from scripts.synthetic_tobe import TOBE_WI_SPEC, WiChapter, WiLine, WiStep, build_wi
from tests.access_helpers import add_grant
from tests.golden.asis_cases import CASES
from tests.sop_helpers import OUTSIDER, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
FIRST, SECOND, THIRD = "합성 노즐을 점검한다.", "점검 결과를 기록지에 적는다.", "합성 노즐 마개를 연다."
CHANGED_SECOND = "점검 결과를 기록지에 남긴다."
EXTRA_LINE = "합성 덮개를 닫아 둔다."


def _build_wi(doc_no: str, second: str) -> bytes:
    step = WiStep(
        "합성 노즐 점검", "Synthetic nozzle check", FIRST, "Check the synthetic nozzle.",
        (WiLine("A", second, "Write the result."), WiLine("B", f"7.4.1.1 {THIRD}", "Open the cap."), WiLine("C", EXTRA_LINE, "Close the cover.")),
    )
    chapter = WiChapter(
        number=1, title_ko="합성 세척 준비", title_en="Synthetic cleaning preparation", key_point_ko="합성 핵심이다.",
        key_point_en="Synthetic key point.", steps=(step,),
    )
    other = WiChapter(
        number=2, title_ko="합성 마무리", title_en="Synthetic finish", key_point_ko="합성 마무리 핵심.", key_point_en="Finish.",
        lines=(WiLine("A", "합성 다른 줄이다.", "Another line."),),
    )
    return build_wi(replace(TOBE_WI_SPEC, doc_no=doc_no, chapters=(chapter, other), has_icons=False))


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None) -> None:
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


class Desk:
    """합성 묶음 하나(출력 언어 ko) — As-is S_AC1과 WI 둘(같은 글 · 낱말 하나 다름)."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, default_justification="합성 사유.")["id"]
        _upload(client, self.bundle_id, CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")
        same = _upload(client, self.bundle_id, _build_wi("WI-QA-0201", SECOND), "SYNTHETIC_WI-QA-0201.docx", "tobe")
        changed = _upload(client, self.bundle_id, _build_wi("WI-QA-0202", CHANGED_SECOND), "SYNTHETIC_WI-QA-0202.docx", "tobe")
        asis = client.get(f"/api/bundles/{self.bundle_id}/asis", headers=OWNER).json()["documents"][0]
        self.groups = {group["key"]: group for group in asis["groups"]}
        tobe = {document["id"]: document for document in client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=OWNER).json()["documents"]}
        self.same_nodes = {node["path"]: node["id"] for node in tobe[same["id"]]["nodes"]}
        self.changed_nodes = {node["path"]: node["id"] for node in tobe[changed["id"]]["nodes"]}

    def save(self, *ops: dict) -> dict:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/mappings/save", headers=OWNER,
            json={"revision": get_bundle(self.client, self.bundle_id)["revision"], "ops": list(ops)},
        )
        assert response.status_code == 200, response.text
        return response.json()

    def send(self, source: dict, node_id: int) -> dict:
        out = self.save({"op": "set", "sources": [source], "targets": [{"kind": "node", "node_id": node_id}]})
        return out["rows_changed"][0]

    def group(self, key: str) -> dict:
        return {"kind": "group", "id": self.groups[key]["id"]}

    def rows(self) -> dict[int, dict]:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER)
        assert response.status_code == 200, response.text
        return {row["id"]: row for row in response.json()["rows"]}

    def compare(self, mapping_id: int, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.get(f"/api/bundles/{self.bundle_id}/mappings/{mapping_id}/compare", headers=headers)

    def first_row(self, key: str) -> dict:
        """Restructuring 미리보기에서 그 번호 묶음의 첫 행."""
        preview = self.client.get(f"/api/bundles/{self.bundle_id}/export/preview", headers=OWNER).json()
        rows = next(sheet for sheet in preview["sheets"] if sheet["name"] == "Restructuring")["rows"]
        return next(row for row in rows if row["cells"][2] == key)

    def summary_of(self, key: str) -> str:
        """Restructuring 시트에서 그 번호 묶음 첫 행의 Change summary 칸."""
        return self.first_row(key)["cells"][7]

    def unresolved(self) -> dict[str, dict]:
        preview = self.client.get(f"/api/bundles/{self.bundle_id}/export/preview", headers=OWNER).json()
        return {item["key"]: item for item in preview["unresolved"]}


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def test_the_group_lines_are_the_three_of_the_case(desk: Desk) -> None:
    assert [line["text"] for line in desk.groups["7.4.1"]["lines"]] == [f"7.4.1 {FIRST}", SECOND, f"7.4.1.1 {THIRD}"]


def test_ac1_same_text_even_with_one_more_tobe_line(desk: Desk) -> None:
    row = desk.send(desk.group("7.4.1"), desk.same_nodes["ch1/1.1"])

    assert row["unchanged"] == {"state": "same", "matched": 3, "total": 3, "override": None, "no_justification": False}
    assert desk.rows()[row["id"]]["unchanged"] == row["unchanged"]


def test_ac2_one_changed_word_is_changed_two_of_three_and_compare_pairs_it_in_order(desk: Desk) -> None:
    row = desk.send(desk.group("7.4.1"), desk.changed_nodes["ch1/1.1"])

    assert row["unchanged"] == {"state": "changed", "matched": 2, "total": 3, "override": None, "no_justification": True}
    compare = desk.compare(row["id"]).json()
    assert (compare["state"], compare["machine_state"], compare["override"]) == ("changed", "changed", None)
    assert [line["text"] for line in compare["asis"]] == [f"7.4.1 {FIRST}", SECOND, f"7.4.1.1 {THIRD}"]
    pairs = [
        (compare["asis"][pair["asis_index"]]["text"] if pair["asis_index"] is not None else None,
         compare["tobe"][pair["tobe_index"]]["text"] if pair["tobe_index"] is not None else None, pair["basis"])
        for pair in compare["pairs"]
    ]
    assert (SECOND, CHANGED_SECOND, "order") in pairs
    assert (f"7.4.1 {FIRST}", FIRST, "same") in pairs and (f"7.4.1.1 {THIRD}", f"7.4.1.1 {THIRD}", "same") in pairs
    # To-be 쪽은 1.1 아래 전부 — 단계 제목과 더 있는 줄도 싣고, 짝 없는 줄은 none
    assert (None, EXTRA_LINE, "none") in pairs and (None, "합성 노즐 점검", "none") in pairs
    labels = {line["text"]: line["node_label"] for line in compare["tobe"]}
    assert (labels[FIRST], labels[CHANGED_SECOND], labels[EXTRA_LINE]) == ("1.1", "A", "C")
    assert all(pair["tobe_line_id"] is None for pair in compare["pairs"] if pair["tobe_index"] is not None and compare["tobe"][pair["tobe_index"]]["text"] == "합성 노즐 점검")


def test_a_chapter_target_reads_the_whole_chapter(desk: Desk) -> None:
    row = desk.send(desk.group("7.4.1"), desk.same_nodes["ch1"])

    assert row["unchanged"]["state"] == "same"
    other = desk.send(desk.group("7.4.2"), desk.same_nodes["ch2"])
    assert (other["unchanged"]["state"], other["unchanged"]["matched"]) == ("changed", 0)


def test_a_group_target_compares_only_the_lines_of_that_group(desk: Desk) -> None:
    # G1: 묶음(줄 마디 A)으로 보낸 줄은 그 묶음의 줄과만 견준다 — 같은 단계의 설명 줄 · 다른 묶음의 줄은 To-be 쪽에 없다
    second = desk.groups["7.4.1"]["lines"][1]["id"]

    row = desk.send({"kind": "line", "id": second}, desk.same_nodes["ch1/1.1/A"])

    assert row["unchanged"] == {"state": "same", "matched": 1, "total": 1, "override": None, "no_justification": False}
    compare = desk.compare(row["id"]).json()
    assert {line["node_label"] for line in compare["tobe"]} == {"A"}
    assert FIRST not in {line["text"] for line in compare["tobe"]} and EXTRA_LINE not in {line["text"] for line in compare["tobe"]}


def test_two_groups_of_one_section_are_one_excel_row(desk: Desk) -> None:
    # G1 · Q07-3: 같은 섹션의 묶음 둘로 간 번호 묶음은 한 행 — Step No.는 열쇠를 이어 `A, B (Chapter 1, 1.1)`
    desk.save({"op": "set", "sources": [desk.group("7.4.1")], "targets": [
        {"kind": "node", "node_id": desk.same_nodes["ch1/1.1/A"]}, {"kind": "node", "node_id": desk.same_nodes["ch1/1.1/B"]},
    ]})

    preview = desk.client.get(f"/api/bundles/{desk.bundle_id}/export/preview", headers=OWNER).json()
    rows = [row for row in next(sheet for sheet in preview["sheets"] if sheet["name"] == "Restructuring")["rows"] if row["cells"][2] == "7.4.1"]
    assert [(row["cells"][4], row["cells"][6]) for row in rows] == [("WI-QA-0201", "A, B (Chapter 1, 1.1)")]


def test_the_human_flips_the_judgement_and_back(desk: Desk) -> None:
    row = desk.send(desk.group("7.4.1"), desk.changed_nodes["ch1/1.1"])

    flipped = desk.save({"op": "edit", "mapping_id": row["id"], "unchanged_override": "unchanged"})["rows_changed"][0]
    assert flipped["unchanged"] == {"state": "same", "matched": 2, "total": 3, "override": "unchanged", "no_justification": False}
    back = desk.save({"op": "edit", "mapping_id": row["id"], "unchanged_override": None})["rows_changed"][0]
    assert back["unchanged"] == {"state": "changed", "matched": 2, "total": 3, "override": None, "no_justification": True}


def test_ac4_an_old_screen_summary_is_ignored_and_a_same_row_stays_blank(desk: Desk) -> None:
    # 사용자 결정 2026-12-06: Change summary는 기계가 계산한다 — 옛 화면이 보낸 사람 요약은 받아도 쓰지 않는다(422가 아니라 바뀐 것 없음)
    row = desk.send(desk.group("7.4.1"), desk.same_nodes["ch1/1.1"])
    assert desk.summary_of("7.4.1") == ""  # 같은 글 행의 Change summary는 빈칸

    out = desk.save({"op": "edit", "mapping_id": row["id"], "change_summary": "합성 요약을 고쳤다."})

    assert (out["changed"], out["rows_changed"]) == (False, [])
    assert desk.rows()[row["id"]]["change_summary"] == "" and desk.rows()[row["id"]]["unchanged"]["state"] == "same"
    assert desk.summary_of("7.4.1") == ""


def test_a_changed_row_shows_the_computed_change_and_asks_for_a_justification(desk: Desk) -> None:
    row = desk.send(desk.group("7.4.1"), desk.changed_nodes["ch1/1.1"])
    found = desk.first_row("7.4.1")
    segments = found["segments"]["7"]
    assert found["cells"][7] == "".join(piece["text"] for piece in segments)  # 칸 글 = 조각 글을 이은 것
    assert {"kind": "del", "text": "적는다"} in segments and {"kind": "add", "text": "남긴다"} in segments
    # 맺은 To-be 줄(A · B) 뒤의 줄은 이 행의 글이 아니라 싣지 않는다(검토 지적 — 범위 밖 To-be 줄, N10 "To-be에 더 있는 줄은 따지지 않는다")
    assert not any(EXTRA_LINE in piece["text"] for piece in segments)
    assert found["cells"][8] == ""  # 묶음 사유("합성 사유.")는 행에 넣지 않는다 — Info에만
    item = desk.unresolved()["changedNoJustification"]
    assert (item["count"], item["href"]) == (1, f"/bundles/{desk.bundle_id}/assign?group={desk.groups['7.4.1']['id']}")

    edited = desk.save({"op": "edit", "mapping_id": row["id"], "justification_extra": "합성 표현을 다듬었다."})["rows_changed"][0]

    assert (edited["unchanged"]["state"], edited["unchanged"]["no_justification"]) == ("changed", False)
    assert desk.first_row("7.4.1")["cells"][8] == "합성 표현을 다듬었다."
    assert desk.unresolved()["changedNoJustification"]["count"] == 0


def test_ac5_a_split_group_compares_only_the_lines_that_went_there(desk: Desk) -> None:
    row = desk.send(desk.group("7.4.1"), desk.changed_nodes["ch1/1.1"])
    second = desk.groups["7.4.1"]["lines"][1]["id"]

    out = desk.save({"op": "set", "sources": [{"kind": "line", "id": second}], "targets": [{"kind": "node", "node_id": desk.same_nodes["ch1/1.1"]}]})

    # 바뀐 줄이 다른 곳으로 갔다 — 묶음 행은 남은 두 줄만 견줘 같음이 되고, 쓰기 응답이 그 행도 다시 계산해 싣는다
    assert out["unchanged"][str(row["id"])] == {"state": "same", "matched": 2, "total": 2, "override": None, "no_justification": False}
    line_row = out["rows_changed"][0]
    assert line_row["unchanged"] == {"state": "same", "matched": 1, "total": 1, "override": None, "no_justification": False}
    assert [line["line_id"] for line in desk.compare(row["id"]).json()["asis"]] == [
        desk.groups["7.4.1"]["lines"][0]["id"], desk.groups["7.4.1"]["lines"][2]["id"],
    ]


def test_deleted_and_na_rows_are_not_judged(desk: Desk) -> None:
    out = desk.save({"op": "set", "sources": [desk.group("7.4.2")], "targets": [{"kind": "deleted"}]})
    row = out["rows_changed"][0]

    assert row["unchanged"] is None and out["unchanged"][str(row["id"])] is None
    compare = desk.compare(row["id"]).json()
    assert (compare["state"], compare["asis"], compare["pairs"]) == (None, [], [])


def test_compare_is_for_members_and_known_rows_only(desk: Desk) -> None:
    row = desk.send(desk.group("7.4.1"), desk.same_nodes["ch1/1.1"])

    assert desk.compare(row["id"], OUTSIDER).status_code == 404
    missing = desk.compare(row["id"] + 1000)
    assert missing.status_code == 404 and missing.json()["detail"]["code"] == "mapping_not_found"


def test_a_document_row_counts_in_excel_but_the_go_link_skips_it(desk: Desk) -> None:
    # 문서째 행은 Excel에 나가 수에는 들지만, 배정 화면에서 고칠 칸이 없어 Go는 묶음 · 줄 자신의 행만 가리킨다
    document_id = desk.client.get(f"/api/bundles/{desk.bundle_id}/asis", headers=OWNER).json()["documents"][0]["id"]
    desk.send({"kind": "document", "id": document_id}, desk.changed_nodes["ch2"])

    item = desk.unresolved()["changedNoJustification"]
    assert item["count"] >= 1 and item["href"] is None

    desk.send(desk.group("7.4.1"), desk.changed_nodes["ch1/1.1"])
    assert desk.unresolved()["changedNoJustification"]["href"] == f"/bundles/{desk.bundle_id}/assign?group={desk.groups['7.4.1']['id']}"


def test_a_summary_with_no_override_no_longer_reads_changed(desk: Desk) -> None:
    # 사용자 결정 2026-12-06: 사람 요약 글은 실효 상태를 바꾸지 않는다(전에는 글을 쓰면 바뀜) — 같은 글 행은 같음, Excel 칸은 빈칸
    row = desk.send(desk.group("7.4.1"), desk.same_nodes["ch1/1.1"])

    out = desk.save({"op": "edit", "mapping_id": row["id"], "change_summary": "합성 요약.", "unchanged_override": None})

    assert out["unchanged"][str(row["id"])]["state"] == "same" and desk.rows()[row["id"]]["unchanged_override"] is None
    assert desk.summary_of("7.4.1") == ""

