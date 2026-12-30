"""결과 Excel API — 합성 문단 다섯(같음 · 갈라짐 · 1:다 · 삭제 · 미배정)이 7행(N11-AC1), Step No. 꼴(AC3), 수식 막기(AC4),
남은 일이 있어도 받기(AC6), 파일 열어 보기(N11-T3), 골든(N11-T4 — `UPDATE_GOLDEN=1`이면 다시 뽑는다), 기계가 계산한 Change summary의
서식 있는 글과 행의 사람 Justification(사용자 결정 2026-12-06)."""

import json
import os
import pathlib
from io import BytesIO
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from openpyxl.cell import Cell
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.sop import export, ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Bundle, BundleEvent, Mapping
from app.sop.excel_export import ADDED_COLOR, DELETED_COLOR, save_workbook, write_rich_cell
from app.sop.sheet_model import R_COLUMN_WIDTHS, R_HEADERS, ChangeSegment
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import STYLES
from tests.sop_helpers import OUTSIDER, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
GOLDEN_PATH = pathlib.Path(__file__).parent / "golden" / "SYNTHETIC_v2_restructuring.json"
REASON = "Synthetic: per-instrument SOPs regrouped."
EXTRA = "Cleaning moved to Chapter 3."
SUMMARY = "Logbook step moved as is."
# 번호 묶음 다섯 — 7.4.1 같음(한 곳, 글도 WI 1.1의 줄과 같다 — N10), 7.4.2 갈라짐(둘째 줄만 다른 곳), 7.5 1:다, 7.6 삭제, 8.1 미배정
AC1_ASIS = build_docx(
    p("7.4.1 Look at the level indicator of Instrument X.")
    + p("7.4.2 Zero the balance after warm-up.") + p("Clean the pan with a soft brush.")
    + p("7.5 Record the result in the logbook.")
    + p("7.6 Set up the label printer.")
    + p("8.1 Report any deviation to the supervisor."),
    styles=STYLES,
)
FORMULA_ASIS = build_docx(p("=SUM(1) stays text in the file.") + p("1.1 A numbered line."), styles=STYLES)


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None) -> None:
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _read_result_rows(sheet: Worksheet) -> list[tuple[Cell, ...]]:
    """첫 시트의 결과표 — 문서 정보 아래의 머리 줄부터(머리 줄이 0)."""
    rows = list(sheet.iter_rows())
    return rows[next(at for at, row in enumerate(rows) if [cell.value for cell in row] == list(R_HEADERS)):]


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)},
        headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _list_paths(document: dict) -> dict[str, int]:
    """보이는 문단마다 윗 문단 label을 이은 경로 → id(처음 나온 것) — WI는 "Chapter 1/1.1", 조항 SOP는 "6/6.1/6.1.1"."""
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


class Ac1Bundle:
    """N11-AC1 합성 묶음 — As-is 하나(문단 다섯)와 To-be WI · SOP, 매핑을 저장해 둔다."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang="en", default_justification=REASON)["id"]
        self.asis = _upload(client, self.bundle_id, AC1_ASIS, "SYNTHETIC_SOP-QA-0101 export.docx", "asis")
        self.wi = _upload(client, self.bundle_id, build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")
        self.sop = _upload(client, self.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
        asis = self.read_side("asis")[0]
        self.paragraphs = {paragraph["label"]: paragraph for paragraph in asis["paragraphs"]}
        self.lines = asis["lines"]
        self.tobe = {document["id"]: _list_paths(document) for document in self.read_side("tobe")}
        assert sorted(self.paragraphs) == ["7.4.1", "7.4.2", "7.5", "7.6", "8.1"]

        def paragraph(label: str) -> dict:
            return {"kind": "paragraph", "id": self.paragraphs[label]["id"]}

        def target(document: dict, path: str) -> dict:
            return {"kind": "paragraph", "id": self.tobe[document["id"]][path]}

        split_tail = [line for line in self.lines if line["paragraph_id"] == self.paragraphs["7.4.2"]["id"]][1]["id"]
        saved = client.post(f"/api/bundles/{self.bundle_id}/mappings/save", headers=OWNER, json={
            "revision": get_bundle(client, self.bundle_id)["revision"],
            "ops": [
                {"op": "set", "sources": [paragraph("7.4.1")], "targets": [target(self.wi, "Chapter 1/1.1")]},
                {"op": "set", "sources": [paragraph("7.4.2")], "targets": [target(self.wi, "Chapter 1/1.2")]},
                {"op": "set", "sources": [{"kind": "line", "id": split_tail}], "targets": [target(self.wi, "Chapter 3")], "justification_extra": EXTRA},
                {"op": "set", "sources": [paragraph("7.5")], "targets": [target(self.wi, "Chapter 2/2.1"), target(self.sop, "6/6.1/6.1.1")]},
                {"op": "set", "sources": [paragraph("7.6")], "targets": [{"kind": "deleted"}]},
            ],
        })
        assert saved.status_code == 200, saved.text
        # Change summary는 사람이 넣은 글만 Excel에 간다 — 7.4.2 → 1.2는 비교에서(서식 조각), 7.5 → 2.1은 직접 쓴 글. 나머지 바뀐 행은 비워 둔다
        rows = client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER).json()["rows"]

        def row_id(label: str, path: str, document: dict) -> int:
            return next(
                row["id"] for row in rows
                if row["source_id"] == self.paragraphs[label]["id"] and row["target_paragraph_id"] == self.tobe[document["id"]][path]
            )

        entered = client.post(f"/api/bundles/{self.bundle_id}/mappings/save", headers=OWNER, json={
            "revision": get_bundle(client, self.bundle_id)["revision"],
            "ops": [
                {"op": "edit_row", "mapping_id": row_id("7.4.2", "Chapter 1/1.2", self.wi), "change_summary": {"source": "compare"}},
                {"op": "edit_row", "mapping_id": row_id("7.5", "Chapter 2/2.1", self.wi), "change_summary": {"source": "manual", "text": SUMMARY}},
            ],
        })
        assert entered.status_code == 200, entered.text
        # To-be마다 한 행 — 한 행에 모으기(처음 값)는 test_one_row_* 가 본다
        assert self.set_layout("each").status_code == 200

    def set_layout(self, row_layout: str, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.put(f"/api/bundles/{self.bundle_id}/export/layout", json={"row_layout": row_layout}, headers=headers)

    def read_side(self, side: str) -> list[dict]:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/paragraphs", params={"side": side}, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["documents"]

    def preview(self, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.get(f"/api/bundles/{self.bundle_id}/export/preview", headers=headers)

    def download(self, headers: dict[str, str] = OWNER, query: str = ""):  # noqa: ANN201 -- httpx 응답
        return self.client.get(f"/api/bundles/{self.bundle_id}/export.xlsx{query}", headers=headers)


@pytest.fixture
def ac1(client: TestClient) -> Ac1Bundle:
    return Ac1Bundle(client)


def _sheet(preview: dict, name: str) -> dict:
    return next(sheet for sheet in preview["sheets"] if sheet["name"] == name)


def test_five_paragraphs_export_seven_rows(ac1: Ac1Bundle) -> None:
    preview = ac1.preview().json()

    restructuring = _sheet(preview, "Restructuring")
    cells = [row["cells"] for row in restructuring["rows"]]
    assert restructuring["headers"] == list(R_HEADERS) and restructuring["total"] == 7 == len(cells)
    assert [row[2] for row in cells] == ["7.4.1", "7.4.2", "7.4.2", "7.5", "7.5", "7.6", "8.1"]
    same, deleted, unassigned = cells[0], cells[5], cells[6]
    assert same[3] == "Look at the level indicator of Instrument X." and same[7] == ""  # 같은 글 행의 Change summary는 빈칸(N10)
    # Change summary는 사람이 넣은 글만(사용자 결정 2026-12-11) — 비교에서 넣은 행(7.4.2 → 1.2)은 서식 조각이 딸리고 칸 글은 조각 글을 이은 것이다.
    # 직접 쓴 글(7.5 → 2.1)은 평문, 넣지 않은 바뀐 행(Chapter 3 · 6.1.1)은 기계가 채우지 않고 빈칸
    compared = restructuring["rows"][1]
    assert compared["cells"][7] == "".join(piece["text"] for piece in compared["segments"]["7"]) != ""
    assert {piece["kind"] for piece in compared["segments"]["7"]} & {"del", "add"}
    assert [row[7] for row in cells[2:5]] == ["", SUMMARY, ""] and "segments" not in restructuring["rows"][3]
    # 조각은 비교에서 넣은 행만 — 나머지 행과 다른 시트의 행은 키째 없다(응답이 부풀지 않게)
    assert [index for index, row in enumerate(restructuring["rows"]) if "segments" in row] == [1]
    assert not any("segments" in row for row in _sheet(preview, "Info")["rows"])
    assert (deleted[4], deleted[6], deleted[7]) == ("Deleted", "Deleted", "")
    assert unassigned[4:] == ["", "", "", "", ""]  # 미배정 행의 To-be 칸 · 사유는 빈칸
    assert cells[2][8] == EXTRA and cells[1][8] == ""  # 행의 사람 사유만 — 묶음 사유는 Info에만
    info = {row["cells"][0]: row["cells"][1] for row in _sheet(preview, "Info")["rows"]}
    assert info["Bundle note"] == REASON
    # Step No. 꼴(AC3) — WI 단계 · 단계 없는 Chapter · SOP 조항
    assert [row[6] for row in cells[:5]] == ["Chapter 1, 1.1", "Chapter 1, 1.2", "Chapter 3", "Chapter 2, 2.1", "6.1.1"]
    assert [row["meta"]["paragraph_id"] for row in restructuring["rows"]] == [ac1.paragraphs[row[2]]["id"] for row in cells]


def test_unresolved_items_link_to_the_assign_screen_and_do_not_block(ac1: Ac1Bundle) -> None:
    preview = ac1.preview().json()

    items = {item["key"]: item for item in preview["unresolved"]}
    unassigned_id = ac1.paragraphs["8.1"]["id"]
    unassigned = items["unassignedParagraphs"]
    assert {key: unassigned[key] for key in ("key", "count", "href", "notice")} == {
        "key": "unassignedParagraphs", "count": 1, "href": f"/bundles/{ac1.bundle_id}/assign?paragraph={unassigned_id}", "notice": False,
    }
    # 문단 단위 항목은 줄로 그릴 재료(번호 · 글)도 싣는다 — Export 남은 일 줄이 읽는다
    assert [(item["paragraph_id"], item["label"]) for item in unassigned["paragraphs"]] == [(unassigned_id, "8.1")]
    # 제목은 Assign 문단 행과 같은 대표 줄 글(번호를 뺀 글) — 문단 번호가 글 앞에 다시 붙지 않는다
    title = unassigned["paragraphs"][0]["title"]
    assert title != "" and not title.startswith("8.1") and unassigned["paragraphs_truncated"] is False
    assert items["failedDocuments"]["paragraphs"] == []  # 문서 항목은 문단이 없다
    assert items["partialParagraphs"]["count"] == 0 and items["partialParagraphs"]["href"] is None
    assert items["failedDocuments"]["count"] == 0 and items["trackedChanges"]["notice"] is True
    # 이름 없는 아이콘 종류(N06) — 합성 WI Key Symbol 셋, Go는 묶음 아이콘 판
    assert items["unnamedIcons"] == {
        "key": "unnamedIcons", "count": 3, "href": None, "notice": False, "paragraphs": [],
        "paragraphs_truncated": False,
    }
    # 사유 없는 바뀐 행 — 문단 · 줄 자신의 행이 있는 문단이 줄로 실린다(문서째 행은 수에만). 사유를 적은 7.4.2 둘째 줄 행은 빠진다
    no_justification = items["changedNoJustification"]
    assert [item["paragraph_id"] for item in no_justification["paragraphs"]] and len(no_justification["paragraphs"]) <= no_justification["count"]
    # 넣은 Change summary가 없는 바뀐 행 — 넣은 둘(7.4.2 → 1.2 · 7.5 → 2.1)은 빠지고 Chapter 3 · 6.1.1 두 행이 남는다
    assert items["changedNoSummary"]["count"] == 2 and list(items).index("changedNoSummary") < list(items).index("changedNoJustification")
    info = {row["cells"][0]: row["cells"][1] for row in _sheet(preview, "Info")["rows"]}
    assert info["Unnamed icons"] == "3"
    assert preview["remaining"] == sum(item["count"] for item in preview["unresolved"] if not item["notice"]) >= 1
    assert ac1.download().status_code == 200  # 남은 일이 있어도 받는다(AC6)


def test_the_file_puts_the_documents_above_the_result_table(ac1: Ac1Bundle) -> None:
    revision = get_bundle(ac1.client, ac1.bundle_id)["revision"]

    response = ac1.download(query="?app_version=1.7.29")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    disposition = response.headers["content-disposition"]
    assert disposition.startswith('attachment; filename="Restructuring_') and "filename*=UTF-8''Restructuring_" in disposition
    book = load_workbook(BytesIO(response.content))
    assert book.sheetnames == ["Restructuring", "Info"]
    sheet = book["Restructuring"]
    head, *body = _read_result_rows(sheet)
    at = head[0].row
    assert head[0].font.bold and len(body) == 7
    assert sheet.freeze_panes == f"A{at + 1}" and sheet.auto_filter.ref == f"A{at}:I{at + 7}" and sheet.print_title_rows == f"${at}:${at}"
    above = [[cell.value for cell in row] for row in sheet.iter_rows(max_row=at - 1)]
    assert [row[0] for row in above if row[0] in ("Documents", "Restructuring")] == ["Documents", "Restructuring"]
    assert ["SOP No.", "Ver.", "Title", None, "Doc No.", "Title", None, "Ver.", "Kind"] in above
    assert [row[0] for row in above].count("SOP-QA-0101") == 1 and {row[4] for row in above} >= {ac1.wi["doc_no"], ac1.sop["doc_no"]}
    assert [sheet.column_dimensions[letter].width for letter in "ABCDEFGHI"] == list(R_COLUMN_WIDTHS)
    assert body[5][4].value == "Deleted" and body[6][4].value is None
    info = {row[0].value: row[1].value for row in book["Info"].iter_rows(min_row=2)}
    assert info["App version"] == "1.7.29" and info["Exported by"] == "qa.member" and info["Paragraphs"] == "5"
    details = [[cell.value for cell in row] for row in book["Info"].iter_rows()]
    assert ["Doc No.", "Title", "Side", "Ver.", "Kind", "Template score", "Plants", "Instruments", "Warnings"] in details
    # 받기는 기록 한 줄을 남기고 revision은 그대로다(묶음을 바꾸지 않는다)
    assert get_bundle(ac1.client, ac1.bundle_id)["revision"] == revision

    async def _events(session: AsyncSession) -> list[tuple[str, dict]]:
        found = await session.execute(select(BundleEvent.kind, BundleEvent.payload).where(BundleEvent.bundle_id == ac1.bundle_id))
        return [(kind, payload) for kind, payload in found if kind == "export"]

    events = run_in_session(_events)
    assert len(events) == 1 and events[0][1]["rows"] == 7


def test_the_change_summary_is_rich_text_red_strike_and_green(ac1: Ac1Bundle) -> None:
    book = load_workbook(BytesIO(ac1.download().content), rich_text=True)
    rows = _read_result_rows(book["Restructuring"])

    assert rows[1][7].value is None  # 같은 글 행은 빈칸
    cell = rows[2][7].value  # 7.4.2 → 1.2(바뀜 · 비교에서 넣은 글)
    assert isinstance(cell, CellRichText)
    runs = [(run.text, run.font.color.rgb, bool(run.font.strike)) for run in cell if isinstance(run, TextBlock)]
    assert {(rgb, strike) for _, rgb, strike in runs} <= {(DELETED_COLOR, True), (ADDED_COLOR, False)} and runs
    preview = _sheet(ac1.preview().json(), "Restructuring")["rows"][1]["segments"]["7"]
    assert [(text, rgb == DELETED_COLOR) for text, rgb, _ in runs] == [
        (piece["text"], piece["kind"] == "del") for piece in preview if piece["kind"] != "same"
    ]  # 파일과 미리보기가 같은 조각
    assert rows[3][7].value is None and rows[4][7].value == SUMMARY  # 넣지 않은 바뀐 행은 빈칸, 직접 쓴 글은 평문
    assert rows[3][8].value == EXTRA and rows[2][8].value is None  # Justification은 행의 사람 사유만


def test_a_blank_only_run_keeps_its_line_break() -> None:
    # 공백 · 줄바꿈만 든 run도 xml:space="preserve" — openpyxl은 앞뒤 공백이 있는 글에만 붙여, 문단 사이 "\n"만 든 run을 Excel이 지운다
    workbook = Workbook()
    cell = workbook.active.cell(1, 1)
    segments = [ChangeSegment(kind="del", text="Old line."), ChangeSegment(kind="same", text="\n"), ChangeSegment(kind="add", text="New line.")]

    write_rich_cell(cell, segments)
    data = save_workbook(workbook)

    with ZipFile(BytesIO(data)) as archive:
        sheet_xml = archive.read("xl/worksheets/sheet1.xml").decode()
    assert '<t xml:space="preserve">\n</t>' in sheet_xml
    value = load_workbook(BytesIO(data), rich_text=True).active.cell(1, 1).value
    assert [run.text if isinstance(run, TextBlock) else run for run in value] == ["Old line.", "\n", "New line."]


def test_formula_like_text_stays_text(client: TestClient) -> None:
    bundle_id = create_bundle(client, output_lang="en")["id"]
    _upload(client, bundle_id, FORMULA_ASIS, "SYNTHETIC_SOP-QA-0102.docx", "asis")

    sheet = load_workbook(BytesIO(client.get(f"/api/bundles/{bundle_id}/export.xlsx", headers=OWNER).content))["Restructuring"]

    row = _read_result_rows(sheet)[1]
    assert (row[3].value, row[3].data_type) == ("=SUM(1) stays text in the file.", "s")
    assert row[2].value is None  # 번호 없는 첫 문단의 Step No.는 빈칸


def test_a_write_during_the_read_makes_the_export_read_once_more(ac1: Ac1Bundle, monkeypatch: pytest.MonkeyPatch) -> None:
    # 매핑을 읽은 뒤 문단을 읽기 전에 남의 저장이 커밋된다 — 잠금 없는 읽기라 섞인 장면이 나갔다. revision이 달라졌으면 한 번 다시 읽는다
    real_load_side, calls = export.load_side, []
    changed = "Changed while the export was reading."

    async def write_between(session: AsyncSession, bundle_id: int, side: str) -> object:
        calls.append(side)
        if len(calls) == 1:
            async with SessionLocal() as other:
                row = await other.scalar(select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.justification_extra == EXTRA))
                row.justification_extra = changed
                (await other.get(Bundle, bundle_id)).revision += 1
                await other.commit()
        return await real_load_side(session, bundle_id, side)

    monkeypatch.setattr(export, "load_side", write_between)

    preview = ac1.preview()

    assert preview.status_code == 200, preview.text
    cells = [row["cells"] for row in _sheet(preview.json(), "Restructuring")["rows"]]
    assert cells[2][8] == changed  # 처음 읽은 매핑 행(옛 사유)이 아니라 다시 읽은 것
    assert calls == ["asis", "tobe", "asis", "tobe"]
    assert len(ac1.preview().json()["sheets"]) == 3 and len(calls) == 6  # 사이에 쓰기가 없으면 한 번만 읽는다


def test_the_file_says_which_revision_and_layout_it_was_built_from(ac1: Ac1Bundle, monkeypatch: pytest.MonkeyPatch) -> None:
    def read_basis() -> tuple[str, str]:
        response = ac1.download()
        assert response.status_code == 200, response.text
        return response.headers["X-Bundle-Revision"], response.headers["X-Row-Layout"]

    shown = ac1.preview().json()
    assert read_basis() == (str(shown["revision"]), "each")
    ac1.set_layout("one")
    assert read_basis() == (str(shown["revision"]), "one")  # 행 묶기는 revision을 올리지 않는다

    real_load_snapshot = export.load_snapshot

    async def save_first(session: AsyncSession, bundle: Bundle) -> object:
        async with SessionLocal() as other:
            (await other.get(Bundle, bundle.id)).revision += 1
            await other.commit()
        return await real_load_snapshot(session, bundle)

    monkeypatch.setattr(export, "load_snapshot", save_first)  # 요청이 묶음을 읽은 뒤 남의 저장이 들어왔다 — 파일에 든 장면의 값이어야 한다
    assert read_basis() == (str(shown["revision"] + 1), "one")
    assert ac1.preview().json()["revision"] == shown["revision"] + 2


def test_preview_window_around_a_paragraph(ac1: Ac1Bundle, monkeypatch: pytest.MonkeyPatch) -> None:
    # 배정 화면 바닥 시트(D23): around_paragraph이면 시트마다 그 문단의 첫 행을 가운데로 한 창, 없으면 앞에서부터(Export 화면 그대로)
    monkeypatch.setattr("app.sop.sheet_model.MAX_PREVIEW_ROWS", 2)
    late = ac1.paragraphs["8.1"]["id"]
    url = f"/api/bundles/{ac1.bundle_id}/export/preview"

    plain = ac1.preview().json()
    around = ac1.client.get(f"{url}?around_paragraph={late}", headers=OWNER).json()
    missing = ac1.client.get(f"{url}?around_paragraph=999999", headers=OWNER).json()

    head_rows = _sheet(plain, "Restructuring")["rows"]
    window_rows = _sheet(around, "Restructuring")["rows"]
    assert [row["cells"][2] for row in head_rows] == ["7.4.1", "7.4.2"]
    assert len(window_rows) == 2 and window_rows[-1]["meta"]["paragraph_id"] == late
    assert _sheet(around, "Restructuring")["total"] == _sheet(plain, "Restructuring")["total"] == 7
    # 문단 정보가 없는 시트 · 찾지 못한 문단은 앞에서부터 - 인자 없는 응답과 같다
    assert _sheet(around, "Documents") == _sheet(plain, "Documents")
    assert missing["sheets"] == plain["sheets"]


def test_only_missing_leaves_the_rows_to_write_and_those_just_written(ac1: Ac1Bundle) -> None:
    plain = ac1.preview().json()
    rows = _sheet(plain, "Restructuring")["rows"]
    wanted = [row for row in rows if row["meta"]["missing_cols"]]
    done = next(row for row in rows if row["meta"]["card_id"] is not None and not row["meta"]["missing_cols"])
    url = f"/api/bundles/{ac1.bundle_id}/export/preview?only_missing=true"

    only = ac1.client.get(url, headers=OWNER).json()
    kept = ac1.client.get(f"{url}&keep_card={done['meta']['card_id']}", headers=OWNER).json()

    items = {item["key"]: item["count"] for item in plain["unresolved"]}
    missing = plain["missing"]
    # 남은 일 = 여기서 쓸 칸 + 문서째 보내 못 쓰는 행
    assert missing["change_summary"] + missing["locked_rows"] == items["changedNoSummary"] == 2
    assert missing["change_summary"] == sum(7 in row["meta"]["missing_cols"] for row in rows)
    assert [row["cells"] for row in _sheet(only, "Restructuring")["rows"]] == [row["cells"] for row in wanted] != []
    assert _sheet(only, "Restructuring")["total"] == len(wanted) and only["missing"] == missing
    assert only["sheets"][1:] == plain["sheets"][1:]
    assert _sheet(only, "Restructuring")["rows"][0]["meta"]["shared_cols"] == []
    assert len(_sheet(kept, "Restructuring")["rows"]) == len(wanted) + 1


def test_one_row_puts_every_target_of_a_part_together(ac1: Ac1Bundle) -> None:
    each = ac1.preview().json()
    revision = get_bundle(ac1.client, ac1.bundle_id)["revision"]

    assert ac1.set_layout("one").json() == {"row_layout": "one"}
    preview = ac1.preview().json()

    assert (each["row_layout"], preview["row_layout"], preview["revision"]) == ("each", "one", revision)  # 보는 꼴이라 revision은 그대로
    sheet, before = _sheet(preview, "Restructuring"), _sheet(each, "Restructuring")
    assert [row["cells"][2] for row in sheet["rows"]] == ["7.4.1", "7.4.2", "7.4.2", "7.5", "7.6", "8.1"] and sheet["total"] == 6
    assert sheet["divider_cols"] == [3, 4, 6]
    assert sheet["file_widths"] == list(R_COLUMN_WIDTHS) != sheet["widths"]  # 화면 비율과 파일의 폭은 따로다
    assert all("file_widths" not in other for other in preview["sheets"][1:])
    row, first, second = sheet["rows"][3], before["rows"][3]["meta"], before["rows"][4]["meta"]
    assert [[doc["doc_no"] for doc in group["docs"]] for group in row["meta"]["groups"]] == [["SOP-QA-0101"], ["WI-QA-0201"]]
    assert [[step["text"] for step in group["steps"]] for group in row["meta"]["groups"]] == [["6.1.1"], ["Chapter 2, 2.1"]]
    assert sorted(row["meta"]["card_ids"]) == sorted([first["card_id"], second["card_id"]])
    assert row["cells"][4].startswith("① SOP-QA-0101") and "\n② WI-QA-0201" in row["cells"][4]
    # 글이 한쪽에만 있으면 칸이 나뉜다 — Excel 칸은 쓴 글에 그 번호를, 화면은 쓴 글 그대로를 받는다. 빈 칸이 아니니 남은 일에서는 빠진다
    assert row["cells"][7] == f"{SUMMARY} (Chapter 2, 2.1)" and 7 not in row["meta"]["missing_cols"]
    assert row["meta"]["mixed_cols"] == [7] and [place["texts"] for place in row["meta"]["places"]] == [{"7": ""}, {"7": SUMMARY}]
    assert [place["card_id"] for place in row["meta"]["places"]] == [place["card_id"] for group in row["meta"]["groups"] for step in group["steps"] for place in step["places"]]
    assert preview["missing"]["change_summary"] == each["missing"]["change_summary"] - 1
    written = _read_result_rows(load_workbook(BytesIO(ac1.download().content))["Restructuring"])
    assert len(written) == 7 and written[4][4].value == row["cells"][4]
    assert written[4][7].value == row["cells"][7]  # 미리보기의 칸 글이 받는 파일의 글이다
    assert ac1.set_layout("each").status_code == 200 and _sheet(ac1.preview().json(), "Restructuring") == before  # 저장된 글은 그대로다


def test_the_row_layout_is_for_members_and_known_values(ac1: Ac1Bundle) -> None:
    assert ac1.set_layout("one", OUTSIDER).status_code == 404
    assert ac1.set_layout("merged").status_code == 422
    assert ac1.preview().json()["row_layout"] == "each"


def test_preview_window_refuses_a_bad_paragraph_and_outsiders(ac1: Ac1Bundle) -> None:
    url = f"/api/bundles/{ac1.bundle_id}/export/preview"
    paragraph = ac1.paragraphs["7.5"]["id"]

    assert ac1.client.get(f"{url}?around_paragraph=0", headers=OWNER).status_code == 422
    assert ac1.client.get(f"{url}?around_paragraph=x", headers=OWNER).status_code == 422
    assert ac1.client.get(f"{url}?around_paragraph={paragraph}", headers=OUTSIDER).status_code == 404


def test_export_opens_to_members_only(ac1: Ac1Bundle) -> None:
    assert ac1.preview(OUTSIDER).status_code == 404
    assert ac1.download(OUTSIDER).status_code == 404
    assert ac1.download(query="?app_version=bad%20value").status_code == 422


def test_golden_rows(ac1: Ac1Bundle) -> None:
    preview = ac1.preview().json()
    found = {
        name: [row["cells"] for row in _sheet(preview, name)["rows"]] for name in ("Restructuring", "Documents")
    }

    if os.environ.get("UPDATE_GOLDEN") == "1":
        GOLDEN_PATH.write_text(json.dumps(found, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    assert found == json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
