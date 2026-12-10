"""바뀌지 않음 API — 매핑 읽기의 상태(N10-R4), 비교 보기(N10-R5), 뒤집기, 기계가 계산한 Change summary와 사유 없음(사용자 결정 2026-12-06),
Excel(R8) — 수용 기준 AC1 · AC2 · AC4 · AC5.

합성 As-is(S_AC1)의 문단 7.4.1은 줄 둘이고 7.4.1.1은 줄 하나다. To-be WI 둘을 코드로 짓는다 — WI-QA-0201의 단계 1.1(제목 줄 + 첫 줄)과 글자 문단
A · B · C는 그 줄들을 같은 글로 담고, WI-QA-0202의 A는 낱말 하나가 다르다. 대상 문단은 제 보이는 줄만 견준다(아래 문단은 읽지 않는다).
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


def _list_paths(document: dict) -> dict[str, int]:
    """보이는 문단마다 윗 문단 label을 이은 경로 → id(처음 나온 것) — WI는 "Chapter 1/1.1/A"."""
    paths: dict[str, int] = {}
    stack: list[tuple[int, str]] = []
    for paragraph in document["paragraphs"]:
        if paragraph["hidden"]:
            continue
        while stack and stack[-1][0] >= paragraph["level"]:
            stack.pop()
        stack.append((paragraph["level"], paragraph["label"]))
        paths.setdefault("/".join(label for _, label in stack), paragraph["id"])
    return paths


class Desk:
    """합성 묶음 하나(출력 언어 ko) — As-is S_AC1과 WI 둘(같은 글 · 낱말 하나 다름)."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, default_justification="합성 사유.")["id"]
        _upload(client, self.bundle_id, CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")
        same = _upload(client, self.bundle_id, _build_wi("WI-QA-0201", SECOND), "SYNTHETIC_WI-QA-0201.docx", "tobe")
        changed = _upload(client, self.bundle_id, _build_wi("WI-QA-0202", CHANGED_SECOND), "SYNTHETIC_WI-QA-0202.docx", "tobe")
        asis = self.read_side("asis")[0]
        self.paragraphs = {paragraph["label"]: paragraph for paragraph in asis["paragraphs"] if paragraph["label"]}
        self.asis_lines = {
            label: [line for line in asis["lines"] if line["paragraph_id"] == paragraph["id"] and not line["hidden"] and line["kind"] != "table"]
            for label, paragraph in self.paragraphs.items()
        }
        tobe = {document["id"]: document for document in self.read_side("tobe")}
        self.same_paragraphs = _list_paths(tobe[same["id"]])
        self.changed_paragraphs = _list_paths(tobe[changed["id"]])
        self.asis_document = asis["id"]

    def read_side(self, side: str) -> list[dict]:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/paragraphs", params={"side": side}, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["documents"]

    def save(self, *ops: dict) -> dict:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/mappings/save", headers=OWNER,
            json={"revision": get_bundle(self.client, self.bundle_id)["revision"], "ops": list(ops)},
        )
        assert response.status_code == 200, response.text
        return response.json()

    def send(self, source: dict, paragraph_id: int) -> dict:
        out = self.save({"op": "set", "sources": [source], "targets": [{"kind": "paragraph", "id": paragraph_id}]})
        return out["rows_changed"][0]

    def tobe_line(self, paragraph_id: int, text: str) -> int:
        """To-be 문단 안에서 그 글의 줄 id."""
        lines = [line for document in self.read_side("tobe") for line in document["lines"]]
        return next(line["id"] for line in lines if line["paragraph_id"] == paragraph_id and line["text"] == text)

    def paragraph(self, label: str) -> dict:
        return {"kind": "paragraph", "id": self.paragraphs[label]["id"]}

    def line(self, label: str, at: int) -> dict:
        return {"kind": "line", "id": self.asis_lines[label][at]["id"]}

    def rows(self) -> dict[int, dict]:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER)
        assert response.status_code == 200, response.text
        return {row["id"]: row for row in response.json()["rows"]}

    def compare(self, mapping_id: int, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.get(f"/api/bundles/{self.bundle_id}/mappings/{mapping_id}/compare", headers=headers)

    def restructuring_rows(self, key: str) -> list[dict]:
        """Restructuring 미리보기에서 그 As-is 문단의 행들(Excel 차례)."""
        preview = self.client.get(f"/api/bundles/{self.bundle_id}/export/preview", headers=OWNER).json()
        rows = next(sheet for sheet in preview["sheets"] if sheet["name"] == "Restructuring")["rows"]
        return [row for row in rows if row["cells"][2] == key]

    def first_row(self, key: str) -> dict:
        """그 As-is 문단의 첫 행 가운데 To-be 대상이 있는 것 — 문단의 줄 일부만 보냈으면 미배정 구간은 건너뛴다."""
        return next(row for row in self.restructuring_rows(key) if row["cells"][4] != "")

    def summary_of(self, key: str) -> str:
        """Restructuring 시트에서 그 As-is 문단 첫 대상 행의 Change summary 칸."""
        return self.first_row(key)["cells"][7]

    def unresolved(self) -> dict[str, dict]:
        preview = self.client.get(f"/api/bundles/{self.bundle_id}/export/preview", headers=OWNER).json()
        return {item["key"]: item for item in preview["unresolved"]}


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def test_the_paragraph_lines_are_the_case(desk: Desk) -> None:
    assert [line["text"] for line in desk.asis_lines["7.4.1"]] == [f"7.4.1 {FIRST}", SECOND]
    assert [line["text"] for line in desk.asis_lines["7.4.1.1"]] == [f"7.4.1.1 {THIRD}"]


def test_ac1_same_text_even_with_one_more_tobe_line(desk: Desk) -> None:
    # 대상 단계 1.1에는 제목 줄이 하나 더 있다 — 더 있는 To-be 줄은 따지지 않는다
    row = desk.send(desk.line("7.4.1", 0), desk.same_paragraphs["Chapter 1/1.1"])

    assert row["unchanged"] == {"state": "same", "matched": 1, "total": 1, "override": None, "no_justification": False}
    assert desk.rows()[row["id"]]["unchanged"] == row["unchanged"]
    assert desk.send(desk.paragraph("7.4.1.1"), desk.same_paragraphs["Chapter 1/1.1/B"])["unchanged"]["state"] == "same"


def test_ac2_one_changed_word_is_changed_and_compare_pairs_it_in_order(desk: Desk) -> None:
    row = desk.send(desk.line("7.4.1", 1), desk.changed_paragraphs["Chapter 1/1.1/A"])

    assert row["unchanged"] == {"state": "changed", "matched": 0, "total": 1, "override": None, "no_justification": True}
    compare = desk.compare(row["id"]).json()
    assert (compare["state"], compare["machine_state"], compare["override"]) == ("changed", "changed", None)
    assert [line["text"] for line in compare["asis"]] == [SECOND]
    assert [(compare["asis"][pair["asis_index"]]["text"], compare["tobe"][pair["tobe_index"]]["text"], pair["basis"]) for pair in compare["pairs"]] == [
        (SECOND, CHANGED_SECOND, "order"),
    ]
    assert {line["paragraph_label"] for line in compare["tobe"]} == {"A"}


def test_a_paragraph_target_compares_its_own_visible_lines_with_the_title_line(desk: Desk) -> None:
    # 문단 7.4.1(줄 둘)을 같은 WI의 단계 1.1(제목 줄 + 첫 줄)로 — 첫 줄은 같고 둘째 줄(글자 문단 A의 글)은 이 문단에 없다
    row = desk.send(desk.paragraph("7.4.1"), desk.changed_paragraphs["Chapter 1/1.1"])

    assert (row["unchanged"]["state"], row["unchanged"]["matched"], row["unchanged"]["total"]) == ("changed", 1, 2)
    compare = desk.compare(row["id"]).json()
    pairs = [
        (compare["asis"][pair["asis_index"]]["text"] if pair["asis_index"] is not None else None,
         compare["tobe"][pair["tobe_index"]]["text"] if pair["tobe_index"] is not None else None, pair["basis"])
        for pair in compare["pairs"]
    ]
    assert (f"7.4.1 {FIRST}", FIRST, "same") in pairs
    assert any(tobe == "1.1. 합성 노즐 점검" and asis is None and basis == "none" for asis, tobe, basis in pairs)  # 제목 줄도 이 문단의 줄이다
    assert {line["paragraph_label"] for line in compare["tobe"]} == {"1.1"}  # 아래 글자 문단의 줄은 싣지 않는다


def test_a_target_paragraph_never_reads_the_paragraphs_below_it(desk: Desk) -> None:
    # Chapter 1 문단은 제 줄(제목 · Key Point)만 — 아래 단계의 같은 글은 견주지 않는다(옛 "섹션 아래 전부"가 아니다)
    row = desk.send(desk.line("7.4.1", 0), desk.same_paragraphs["Chapter 1"])

    assert (row["unchanged"]["state"], row["unchanged"]["matched"]) == ("changed", 0)
    assert desk.send(desk.line("7.4.1", 0), desk.same_paragraphs["Chapter 1/1.1"])["unchanged"]["state"] == "same"


def test_a_letter_paragraph_target_compares_only_its_own_line(desk: Desk) -> None:
    row = desk.send(desk.line("7.4.1", 1), desk.same_paragraphs["Chapter 1/1.1/A"])

    assert row["unchanged"] == {"state": "same", "matched": 1, "total": 1, "override": None, "no_justification": False}
    compare = desk.compare(row["id"]).json()
    assert {line["paragraph_label"] for line in compare["tobe"]} == {"A"}
    assert FIRST not in {line["text"] for line in compare["tobe"]} and EXTRA_LINE not in {line["text"] for line in compare["tobe"]}


def test_two_paragraphs_of_one_chapter_are_two_excel_rows(desk: Desk) -> None:
    # 같은 단계의 글자 문단 둘로 간 문단은 두 행 — 옛 G1 · Q07-3의 "열쇠를 이어 한 행"은 없다
    desk.save({"op": "set", "sources": [desk.paragraph("7.4.1")], "targets": [
        {"kind": "paragraph", "id": desk.same_paragraphs["Chapter 1/1.1/A"]}, {"kind": "paragraph", "id": desk.same_paragraphs["Chapter 1/1.1/B"]},
    ]})

    rows = desk.restructuring_rows("7.4.1")
    assert [(row["cells"][4], row["cells"][6]) for row in rows] == [("WI-QA-0201", "A (Chapter 1, 1.1)"), ("WI-QA-0201", "B (Chapter 1, 1.1)")]


def test_the_human_flips_the_judgement_and_back(desk: Desk) -> None:
    row = desk.send(desk.paragraph("7.4.1"), desk.changed_paragraphs["Chapter 1/1.1"])

    flipped = desk.save({"op": "edit", "mapping_id": row["id"], "unchanged_override": "unchanged"})["rows_changed"][0]
    assert flipped["unchanged"] == {"state": "same", "matched": 1, "total": 2, "override": "unchanged", "no_justification": False}
    back = desk.save({"op": "edit", "mapping_id": row["id"], "unchanged_override": None})["rows_changed"][0]
    assert back["unchanged"] == {"state": "changed", "matched": 1, "total": 2, "override": None, "no_justification": True}


def test_ac4_an_old_screen_summary_is_ignored_and_a_same_row_stays_blank(desk: Desk) -> None:
    # 사용자 결정 2026-12-06: Change summary는 기계가 계산한다 — 옛 화면이 보낸 사람 요약은 받아도 쓰지 않는다(422가 아니라 바뀐 것 없음)
    row = desk.send(desk.line("7.4.1", 0), desk.same_paragraphs["Chapter 1/1.1"])
    assert desk.summary_of("7.4.1") == ""  # 같은 글 행의 Change summary는 빈칸

    out = desk.save({"op": "edit", "mapping_id": row["id"], "change_summary": "합성 요약을 고쳤다."})

    assert (out["changed"], out["rows_changed"]) == (False, [])
    assert "change_summary" not in desk.rows()[row["id"]] and desk.rows()[row["id"]]["unchanged"]["state"] == "same"
    assert desk.summary_of("7.4.1") == ""


def test_a_changed_row_shows_the_computed_change_and_asks_for_a_justification(desk: Desk) -> None:
    row = desk.send(desk.line("7.4.1", 1), desk.changed_paragraphs["Chapter 1/1.1/A"])
    found = desk.first_row("7.4.1")
    segments = found["segments"]["7"]
    assert found["cells"][7] == "".join(piece["text"] for piece in segments)  # 칸 글 = 조각 글을 이은 것
    assert {"kind": "del", "text": "적는다"} in segments and {"kind": "add", "text": "남긴다"} in segments
    assert found["cells"][8] == ""  # 묶음 사유("합성 사유.")는 행에 넣지 않는다 — Info에만
    item = desk.unresolved()["changedNoJustification"]
    assert (item["count"], item["href"]) == (1, f"/bundles/{desk.bundle_id}/assign?paragraph={desk.paragraphs['7.4.1']['id']}")

    edited = desk.save({"op": "edit", "mapping_id": row["id"], "justification_extra": "합성 표현을 다듬었다."})["rows_changed"][0]

    assert (edited["unchanged"]["state"], edited["unchanged"]["no_justification"]) == ("changed", False)
    assert desk.first_row("7.4.1")["cells"][8] == "합성 표현을 다듬었다."
    assert desk.unresolved()["changedNoJustification"]["count"] == 0


def test_ac5_a_split_paragraph_compares_only_the_lines_that_went_there(desk: Desk) -> None:
    row = desk.send(desk.paragraph("7.4.1"), desk.same_paragraphs["Chapter 1/1.1"])
    assert row["unchanged"]["state"] == "changed"  # 둘째 줄은 글자 문단 A의 글이라 1.1에 없다
    second = desk.asis_lines["7.4.1"][1]["id"]

    out = desk.save({"op": "set", "sources": [{"kind": "line", "id": second}], "targets": [{"kind": "paragraph", "id": desk.same_paragraphs["Chapter 1/1.1/A"]}]})

    # 둘째 줄이 제 글자 문단으로 갔다 — 문단 행은 남은 첫 줄만 견줘 같음이 되고, 쓰기 응답이 그 행도 다시 계산해 싣는다
    assert out["unchanged"][str(row["id"])] == {"state": "same", "matched": 1, "total": 1, "override": None, "no_justification": False}
    line_row = out["rows_changed"][0]
    assert line_row["unchanged"] == {"state": "same", "matched": 1, "total": 1, "override": None, "no_justification": False}
    assert [line["line_id"] for line in desk.compare(row["id"]).json()["asis"]] == [desk.asis_lines["7.4.1"][0]["id"]]


def test_deleted_and_na_rows_are_not_judged(desk: Desk) -> None:
    out = desk.save({"op": "set", "sources": [desk.paragraph("7.4.2")], "targets": [{"kind": "deleted"}]})
    row = out["rows_changed"][0]

    assert row["unchanged"] is None and out["unchanged"][str(row["id"])] is None
    compare = desk.compare(row["id"]).json()
    assert (compare["state"], compare["asis"], compare["pairs"]) == (None, [], [])


def test_compare_is_for_members_and_known_rows_only(desk: Desk) -> None:
    row = desk.send(desk.line("7.4.1", 0), desk.same_paragraphs["Chapter 1/1.1"])

    assert desk.compare(row["id"], OUTSIDER).status_code == 404
    missing = desk.compare(row["id"] + 1000)
    assert missing.status_code == 404 and missing.json()["detail"]["code"] == "mapping_not_found"


def test_a_document_row_counts_in_excel_but_the_go_link_skips_it(desk: Desk) -> None:
    # 문서째 행은 Excel에 나가 수에는 들지만, 배정 화면에서 고칠 칸이 없어 Go는 문단 · 줄 자신의 행만 가리킨다
    desk.send({"kind": "document", "id": desk.asis_document}, desk.changed_paragraphs["Chapter 2"])

    item = desk.unresolved()["changedNoJustification"]
    assert item["count"] >= 1 and item["href"] is None

    desk.send(desk.line("7.4.1", 1), desk.changed_paragraphs["Chapter 1/1.1/A"])
    assert desk.unresolved()["changedNoJustification"]["href"] == f"/bundles/{desk.bundle_id}/assign?paragraph={desk.paragraphs['7.4.1']['id']}"


def test_a_summary_with_no_override_no_longer_reads_changed(desk: Desk) -> None:
    # 사용자 결정 2026-12-06: 사람 요약 글은 실효 상태를 바꾸지 않는다(전에는 글을 쓰면 바뀜) — 같은 글 행은 같음, Excel 칸은 빈칸
    row = desk.send(desk.line("7.4.1", 0), desk.same_paragraphs["Chapter 1/1.1"])

    out = desk.save({"op": "edit", "mapping_id": row["id"], "change_summary": "합성 요약.", "unchanged_override": None})

    assert out["unchanged"][str(row["id"])]["state"] == "same" and desk.rows()[row["id"]]["unchanged_override"] is None
    assert desk.summary_of("7.4.1") == ""


def test_unchanged_line_target_compares_lines(desk: Desk) -> None:
    # 줄 단위 매핑(설계 §5.6) — 줄 대상은 고른 To-be 줄만 견준다: 단계 1.1의 첫 줄(FIRST)만 받으면 제목 줄은 견주지 않는다
    step = desk.same_paragraphs["Chapter 1/1.1"]
    first_line = desk.tobe_line(step, FIRST)
    same = desk.save({"op": "set", "sources": [desk.line("7.4.1", 0)], "targets": [{"kind": "line", "id": first_line}]})["rows_changed"][0]
    other = desk.save({"op": "set", "sources": [desk.line("7.4.1", 1)], "targets": [{"kind": "line", "id": first_line}]})["rows_changed"][0]

    assert same["unchanged"] == {"state": "same", "matched": 1, "total": 1, "override": None, "no_justification": False}
    assert (other["unchanged"]["state"], other["unchanged"]["matched"]) == ("changed", 0)
    compare = desk.compare(same["id"]).json()
    assert [line["text"] for line in compare["tobe"]] == [FIRST]  # 제목 줄 · 아래 글자 문단은 싣지 않는다
    assert [line["line_id"] for line in compare["tobe"]] == [first_line]
    # Excel — 두 As-is 줄이 같은 To-be 줄로 갔으니 한 구간 · 한 행이고, 덮는 행 하나가 바뀜이라 행도 바뀜(조각이 나온다). 번호 없는 줄은
    # 표지가 없어 Step No.는 문단의 것
    rows = desk.restructuring_rows("7.4.1")
    assert [(row["cells"][4], row["cells"][6]) for row in rows] == [("WI-QA-0201", "Chapter 1, 1.1")]
    assert rows[0]["cells"][7] != ""
