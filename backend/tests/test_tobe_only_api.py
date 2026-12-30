"""To-be에만 있는 내용 훑기(GET /bundles/{id}/to-be-only) — 남은 것 · 실은 카드 · 뺀 것과 그 차례."""

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from tests.access_helpers import add_grant
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import STYLES, h
from tests.sop_helpers import OUTSIDER, OWNER, create_bundle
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


def _build_long_step(*lines: str) -> bytes:
    return build_docx(h("1. Purpose") + p("Purpose line one.") + h("2. Pump") + "".join(p(line) for line in lines), styles=STYLES)


def test_remaining_in_order_with_the_first_body_line(client: TestClient) -> None:
    desk = MarkDesk(client, tobe=_build_long_step("Alpha step text.", "Beta step text.", "Gamma step text."))
    second = desk.desk.upload(build_docx(h("7. Records"), styles=STYLES), "tobe", name="SYNTHETIC_SOP-QA-2002 To be.docx")

    found = desk.get("/to-be-only")

    assert found["revision"] == desk.desk.revision
    assert (found["undecided_asis"], found["scanned"]) == (desk.get("/mappings")["progress"]["unassigned"], 3)
    assert [(item["document_id"], item["label"], item["title"], item["kind"]) for item in found["remaining"]] == [
        (desk.tobe, "1", "Purpose", "paragraph"), (desk.tobe, "2", "Pump", "paragraph"), (second, "7", "Records", "paragraph"),
    ]
    pump = found["remaining"][1]
    # 제목은 따로 보이니 첫 본문 줄 하나와 나머지 수
    assert ([line["text"] for line in pump["lines"]], pump["n_more"], pump["n_new"]) == (["Alpha step text."], 2, 0)
    assert (found["remaining"][2]["lines"], found["remaining"][2]["n_more"]) == ([], 0)
    assert found["added"] == [] and found["dropped"] == []


def test_new_lines_show_two_and_count_the_rest(client: TestClient) -> None:
    extra = ["Wear gloves at all times.", "Keep the door closed.", "Label each flask clearly.", "Discard broken glass.", "Call the supervisor when unsure."]
    desk = MarkDesk(client, tobe=_build_long_step("Alpha step text.", "Beta step text.", "Gamma step text.", *extra))
    desk.send("2", "2")

    (item,) = [item for item in desk.get("/to-be-only")["remaining"] if item["label"] == "2"]

    assert item["kind"] == "lines" and [line["text"] for line in item["lines"]] == extra[:2]
    assert [line["id"] for line in item["lines"]] == [desk.line("Wear"), desk.line("Keep")]
    assert (item["n_more"], item["n_new"], len(item["new_line_ids"])) == (3, 5, 5)
    assert item["new_line_ids"][:2] == [line["id"] for line in item["lines"]]


def test_decided_cards_and_dropped(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2", "1")  # 보낸 차례와 상관없이 To-be 차례로
    desk.mark("no_row", "3")

    found = desk.get("/to-be-only")

    assert found["remaining"] == []
    assert [(item["label"], item["n_lines"], item["text"]) for item in found["added"]] == [("1", 0, "Purpose line one."), ("2", 2, "Beta step text.")]
    card = found["added"][1]["card"]
    assert card["change_summary"]["text"] == "Beta step text.\nGamma step text."
    assert card["change_summary"]["segments"][0] == {"kind": "add", "text": "Beta step text."}
    assert (card["editable"], card["no_justification"], card["no_change_summary"], card["state"]) == (True, True, False, "changed")
    assert not card["change_summary"]["stale"]

    (dropped,) = found["dropped"]
    assert (dropped["label"], dropped["n_lines"]) == ("3", 0)
    desk.save({"op": "remove", "mapping_ids": dropped["mapping_ids"]})
    after = desk.get("/to-be-only")
    assert [item["label"] for item in after["remaining"]] == ["3"] and after["dropped"] == []


def test_dropped_lines_next_to_added_ones(client: TestClient) -> None:
    """같은 문단의 새 줄을 나눠 정할 수 있다 — 실은 카드와 뺀 것에 저마다 나온다."""
    desk = MarkDesk(client)
    desk.send_line("1", "Alpha")
    desk.mark("added", "2")
    gamma = next(row["id"] for row in desk.mark_rows() if row["target_line_id"] == desk.line("Gamma"))
    desk.save({"op": "remove", "mapping_ids": [gamma]})
    desk.mark("no_row", "2")

    found = desk.get("/to-be-only")

    assert [(item["label"], item["n_lines"]) for item in found["added"]] == [("2", 1)]
    assert [(item["label"], item["n_lines"]) for item in found["dropped"]] == [("2", 1)]


def test_members_only_and_empty_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]
    url = f"/api/bundles/{bundle_id}/to-be-only"

    assert client.get(url, headers=OUTSIDER).status_code == client.get(f"/api/bundles/{bundle_id}/mappings", headers=OUTSIDER).status_code
    assert client.get(url, headers=OWNER).json() == {
        "revision": 1, "undecided_asis": 0, "scanned": 0, "remaining": [], "added": [], "dropped": [],
    }


# --- Excel (설계 §9) ---


def _export(desk: MarkDesk) -> tuple[list[dict], dict[str, dict], dict[str, str]]:
    """(Restructuring 행, 남은 일 항목, Info)."""
    preview = desk.get("/export/preview")
    sheets = {sheet["name"]: sheet for sheet in preview["sheets"]}
    return sheets["Restructuring"]["rows"], {item["key"]: item for item in preview["unresolved"]}, dict(row["cells"] for row in sheets["Info"]["rows"])


def test_export_puts_the_added_row_after_its_neighbour(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send("1", "1")
    desk.send_line("2", "Alpha")
    desk.mark("added", "2")
    url = f"/bundles/{desk.bundle_id}/assign?tab=new"

    rows, items, info = _export(desk)

    added = next(row for row in rows if row["meta"]["paragraph_id"] is None)
    at = rows.index(added)
    assert rows[at - 1]["meta"]["paragraph_id"] == desk.paragraph("2", "asis") and at < len(rows) - 1
    assert added["cells"][:4] == ["-"] * 4 and added["cells"][6] == "2"  # 새 줄의 행도 문단 번호다
    assert added["cells"][7] == "Beta step text.\nGamma step text." and added["segments"]["7"][0] == {"kind": "add", "text": "Beta step text."}
    assert added["meta"]["tobe_paragraph_id"] == desk.paragraph("2")
    assert info["To-be only rows"] == "1"
    assert (items["tobeOnly"]["count"], items["tobeOnly"]["href"], items["tobeOnly"]["notice"]) == (1, url, False)  # 문단 3이 남았다
    # 사유가 빈 실은 행 — 수에는 들고 As-is 문단 목록에는 들지 않는다
    blank = items["changedNoJustification"]
    assert blank["count"] == len(blank["paragraphs"]) + 1
    assert str(blank["count"]) == info["Changed rows without justification"]

    desk.mark("no_row", "3")
    desk.edit_mark(desk.mark_rows()[0]["id"], justification_extra="New step.", change_summary={"source": "manual", "text": ""})
    rows, items, _ = _export(desk)
    assert sum(1 for row in rows if row["meta"]["paragraph_id"] is None) == 1  # 뺀 것은 행이 없다
    assert items["tobeOnly"]["count"] == 0 and items["changedNoJustification"]["count"] == blank["count"] - 1


def test_only_added_rows_miss_a_reason_goes_to_the_new_tab(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.mark("added", "1", "2", "3")

    rows, items, _ = _export(desk)

    assert [row["meta"]["tobe_paragraph_id"] for row in rows[-3:]] == [desk.paragraph(label) for label in ("1", "2", "3")]
    assert items["changedNoJustification"]["count"] == 3
    assert items["changedNoJustification"]["href"] == f"/bundles/{desk.bundle_id}/assign?tab=decided"  # 고칠 행은 정한 것에 있다
    assert items["changedNoJustification"]["paragraphs"] == [] and items["changedNoSummary"]["count"] == 0
    assert desk.client.get(f"/api/bundles/{desk.bundle_id}/export.xlsx", headers=OWNER).status_code == 200
