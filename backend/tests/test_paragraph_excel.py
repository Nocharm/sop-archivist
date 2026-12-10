"""문단 Excel(N16-R9 · 한 문단 모델 §7) — 시트 짜기(다섯 열 · Section No. · 숨은 줄 · 들여쓰기), 두 쪽 같은 내려받기와 앱 안 문단 시트, 되받기 길이 없어졌음."""

from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import BundleEvent
from app.sop.paragraph_excel import (
    PARAGRAPH_HEADERS,
    PREVIEW_HEADERS,
    ParagraphLine,
    build_paragraph_file,
    build_paragraph_sheet,
    make_sheet_name,
)
from scripts.synthetic_tobe import TOBE_WI_FILE_NAME, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.golden.asis_cases import CASES
from tests.sop_helpers import OUTSIDER, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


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


def _line(line_id: int, text: str, **values: object) -> ParagraphLine:
    base: dict[str, object] = {
        "paragraph_id": 20, "paragraph_no": 1, "label": "7", "level": 1, "kind": "sentence", "lang": "en", "number": None,
        "number_hidden_len": 0, "hidden": False,
    }
    return ParagraphLine(line_id=line_id, text=text, **{**base, **values})  # type: ignore[arg-type]


# --- 시트 짜기 (순수) ---


def test_sheet_has_five_columns_with_section_numbers_and_struck_hidden_lines() -> None:
    sheet = build_paragraph_sheet([
        _line(1, "Old contents ..... 3", hidden=True, paragraph_no=1, label=""),
        _line(2, "7. Procedure", kind="heading", number="7.", number_hidden_len=3, paragraph_no=2),
        _line(3, "• Wipe the synthetic nozzle.", number="•", number_hidden_len=2, paragraph_no=2),
        _line(4, "7.1 Weigh the powder.", number="7.1", number_hidden_len=4, paragraph_no=3, paragraph_id=21, label="7.1", level=2),
        _line(5, "절차를 따른다.", lang="ko", paragraph_no=3, paragraph_id=21, label="7.1", level=2),
        _line(6, "", kind="figure", lang="neutral", paragraph_no=3, paragraph_id=21, label="7.1", level=2),
    ], "SOP-QA-0101")

    rows = [[cell.text for cell in row.cells] for row in sheet.rows]
    assert rows[0] == list(PARAGRAPH_HEADERS) == ["Paragraph", "Section No.", "Text", "Lang", "Hidden"]
    assert rows[1:] == [
        ["1", "", "Old contents ..... 3", "EN", "Y"],  # 숨은 줄도 파일에는 싣는다(번호 없는 문단)
        ["2", "7", "Procedure", "EN", "N"],
        ["2", "7 •", "Wipe the synthetic nozzle.", "EN", "N"],  # 점 기호 줄은 문단 번호 뒤에 기호
        ["3", "7.1", "Weigh the powder.", "EN", "N"],
        ["3", "7.1", "절차를 따른다.", "KO", "N"],
        ["3", "7.1", "[Figure]", "", "N"],
    ]
    hidden_text = sheet.rows[1].cells[2]
    assert (hidden_text.strike, hidden_text.faint, sheet.rows[2].cells[2].strike) == (True, True, False)
    assert [row.cells[2].indent for row in sheet.rows[1:]] == [0, 0, 0, 1, 1, 1]  # 들여쓰기는 문단 level - 1
    assert (sheet.freeze, sheet.filter_columns) == ("A2", 5)


def test_the_preview_sheet_keeps_four_columns_drops_hidden_lines_and_marks_paragraphs_and_repeats() -> None:
    sheet = build_paragraph_sheet([
        _line(1, "Old contents ..... 3", hidden=True, paragraph_no=1, paragraph_id=19, label=""),
        _line(2, "7. Procedure", kind="heading", number="7.", number_hidden_len=3, paragraph_no=2),
        _line(3, "• Wipe the synthetic nozzle.", number="•", number_hidden_len=2, paragraph_no=2),
        _line(4, "7.1 Weigh the powder.", number="7.1", number_hidden_len=4, paragraph_no=3, paragraph_id=21, label="7.1", level=2),
        _line(5, "Weigh twice.", paragraph_no=3, paragraph_id=21, label="7.1", level=2),
    ], "SOP-QA-0101", columns=PREVIEW_HEADERS, skip_hidden=True)

    rows = [[cell.text for cell in row.cells] for row in sheet.rows]
    assert rows == [
        ["Paragraph", "Section No.", "Text", "Lang"],
        ["2", "7", "Procedure", "EN"],  # 숨은 줄은 줄째 빠지고 Hidden 칸이 없다
        ["2", "7 •", "Wipe the synthetic nozzle.", "EN"],
        ["3", "7.1", "Weigh the powder.", "EN"],
        ["3", "7.1", "Weigh twice.", "EN"],
    ]
    assert [(row.meta.paragraph_id, row.meta.shared_cols) for row in sheet.rows[1:]] == [
        (20, []), (20, [0, 3]), (21, [3]), (21, [0, 1, 3]),  # 윗행과 같은 Paragraph · Section No. · Lang(Text는 견주지 않는다)
    ]
    assert (len(sheet.widths), sheet.filter_columns) == (4, 4)


def test_the_file_is_a_plain_sheet_with_the_hidden_column() -> None:
    data = build_paragraph_file([build_paragraph_sheet([_line(11, "Weigh."), _line(12, "Wipe.", hidden=True)], "Doc")])

    sheet = load_workbook(BytesIO(data))["Doc"]

    assert [cell.value for cell in sheet[1]] == list(PARAGRAPH_HEADERS)
    assert [sheet.cell(row, 5).value for row in (2, 3)] == ["N", "Y"]
    assert not any(dimension.hidden for dimension in sheet.column_dimensions.values())  # 되받지 않으니 숨긴 열 · 잠금이 없다
    assert not sheet.protection.sheet


def test_sheet_names_are_cleaned_cut_and_made_unique() -> None:
    taken: set[str] = set()

    names = [make_sheet_name(name, taken) for name in ("SOP-QA-0101", "sop-qa-0101", "A/B:C", "", "x" * 40)]

    assert names == ["SOP-QA-0101", "sop-qa-0101 (2)", "A_B_C", "Sheet", "x" * 31]


# --- 내려받기 · 문단 시트 (API) ---


class Desk:
    """합성 묶음 하나(출력 언어 ko) — 같은 S_AC1 docx를 As-is와 To-be에 하나씩, To-be에는 합성 WI도 하나."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bundle_id = create_bundle(client)["id"]
        self.asis = self.upload(CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")
        self.twin = self.upload(CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "tobe")
        self.wi = self.upload(build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")

    def upload(self, data: bytes, name: str, side: str) -> int:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201, response.text
        return response.json()["document"]["id"]

    def excel(self, side: str, document_id: int | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        query = f"&document_id={document_id}" if document_id is not None else ""
        return self.client.get(f"/api/bundles/{self.bundle_id}/paragraph-excel?side={side}{query}", headers=headers)

    def sheet(self, side: str, document_id: int, query: str = "", headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.get(
            f"/api/bundles/{self.bundle_id}/paragraph-sheet?side={side}&document_id={document_id}{query}", headers=headers,
        )


def _rows(data: bytes, sheet: int = 0) -> list[tuple]:
    return list(load_workbook(BytesIO(data)).worksheets[sheet].iter_rows(min_row=2, values_only=True))


def test_download_has_every_line_of_the_document_with_its_paragraph(client: TestClient) -> None:
    desk = Desk(client)

    response = desk.excel("asis", desk.asis)

    assert response.status_code == 200 and response.headers["content-type"] == XLSX_TYPE
    assert response.headers["content-disposition"].startswith('attachment; filename="BND-')
    assert "_Paragraphs_" in response.headers["content-disposition"]
    book = load_workbook(BytesIO(response.content))
    assert book.sheetnames == ["SOP-QA-0101"]
    rows = _rows(response.content)
    # 표 자리 줄(글 없음)은 빼고 줄 여덟 — (front) 문단 · 7.4 · 7.4.1 · 7.4.1.1 · 7.4.2 · 7.5
    assert [(row[0], row[1], row[4]) for row in rows] == [
        ("1", None, "N"), ("2", "7.4", "N"), ("3", "7.4.1", "N"), ("3", "7.4.1", "N"), ("4", "7.4.1.1", "N"), ("5", "7.4.2", "N"),
        ("5", "7.4.2", "N"), ("6", "7.5", "N"),
    ]
    assert [row[2] for row in rows][:3] == ["합성 앞 안내 글이다.", "합성 세척 준비", "합성 노즐을 점검한다."]


def test_the_same_docx_gives_the_same_sheet_on_both_sides(client: TestClient) -> None:
    desk = Desk(client)

    asis = desk.excel("asis", desk.asis)
    tobe = desk.excel("tobe", desk.twin)

    assert asis.status_code == tobe.status_code == 200
    assert _rows(asis.content) == _rows(tobe.content)  # 같은 docx는 어느 쪽에 올려도 줄 · 문단 · 숨김이 같다(§2 실패로 볼 것 1)
    left, right = desk.sheet("asis", desk.asis).json(), desk.sheet("tobe", desk.twin).json()
    assert [row["cells"] for row in left["rows"]] == [row["cells"] for row in right["rows"]]
    assert left["headers"] == right["headers"] == list(PREVIEW_HEADERS)


def test_download_of_a_side_has_a_sheet_per_document_and_is_for_members(client: TestClient) -> None:
    desk = Desk(client)
    other = Desk(client)

    everything = desk.excel("tobe")
    outsider = desk.excel("asis", desk.asis, OUTSIDER)
    foreign = desk.excel("asis", other.asis)
    wrong_side = desk.excel("tobe", desk.asis)  # As-is 문서를 To-be 쪽으로 달라고 하면 없는 문서다

    assert len(load_workbook(BytesIO(everything.content)).sheetnames) == 2  # To-be 문서 둘 — As-is 문서는 싣지 않는다
    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")
    assert (foreign.status_code, foreign.json()["detail"]["code"]) == (404, "document_not_found")
    assert (wrong_side.status_code, wrong_side.json()["detail"]["code"]) == (404, "document_not_found")
    assert desk.excel("both").status_code == 422


def test_download_leaves_one_event_and_the_revision(client: TestClient) -> None:
    desk = Desk(client)
    revision = get_bundle(client, desk.bundle_id)["revision"]

    assert desk.excel("tobe", desk.wi).status_code == 200

    async def _events(session: AsyncSession) -> list[tuple[str, dict]]:
        found = await session.execute(
            select(BundleEvent.kind, BundleEvent.payload).where(BundleEvent.bundle_id == desk.bundle_id).order_by(BundleEvent.id.desc()).limit(1)
        )
        return [(kind, payload) for kind, payload in found]

    kind, payload = run_in_session(_events)[0]
    assert (kind, payload["side"], payload["documents"]) == ("paragraph_excel", "tobe", [desk.wi]) and payload["lines"] > 0
    assert get_bundle(client, desk.bundle_id)["revision"] == revision  # 묶음을 바꾸지 않는다


def test_the_paragraph_sheet_reads_one_document_for_members_without_an_event(client: TestClient) -> None:
    desk = Desk(client)

    async def _count_events(session: AsyncSession) -> int:
        return len(list(await session.scalars(select(BundleEvent.id).where(BundleEvent.bundle_id == desk.bundle_id))))

    before = run_in_session(_count_events)
    response = desk.sheet("asis", desk.asis)
    outsider = desk.sheet("asis", desk.asis, headers=OUTSIDER)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["name"], body["headers"], body["total"]) == ("SOP-QA-0101", list(PREVIEW_HEADERS), 8)
    assert [row["cells"][2] for row in body["rows"]][:3] == ["합성 앞 안내 글이다.", "합성 세척 준비", "합성 노즐을 점검한다."]
    assert all(row["meta"]["paragraph_id"] > 0 for row in body["rows"])
    assert body["rows"][3]["meta"]["shared_cols"] == [0, 1, 3]  # 7.4.1의 둘째 줄 — Paragraph · Section No. · Lang이 윗행과 같다
    assert run_in_session(_count_events) == before  # 기록을 남기지 않는 읽기
    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")


def test_the_paragraph_sheet_window_follows_the_paragraph_and_drops_hidden_lines(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    desk = Desk(client)
    monkeypatch.setattr("app.sop.sheet_model.MAX_PREVIEW_ROWS", 3)
    paragraphs = client.get(f"/api/bundles/{desk.bundle_id}/paragraphs", params={"side": "asis"}, headers=OWNER).json()["documents"][0]["paragraphs"]
    last = paragraphs[-1]["id"]

    plain = desk.sheet("asis", desk.asis).json()
    around = desk.sheet("asis", desk.asis, f"&around_paragraph_id={last}").json()
    wi = desk.sheet("tobe", desk.wi).json()

    assert plain["total"] == around["total"] and len(plain["rows"]) == len(around["rows"]) == 3
    assert around["rows"][-1]["meta"]["paragraph_id"] == last and plain["rows"] != around["rows"]
    assert "Table of Contents" not in {row["cells"][2] for row in wi["rows"]}  # WI의 숨은 줄(목차 표)은 문단 탭에 없다
    assert desk.sheet("asis", desk.asis, "&around_paragraph_id=0").status_code == 422


def test_the_import_routes_are_gone(client: TestClient) -> None:
    desk = Desk(client)
    files = {"file": ("SYNTHETIC_paragraphs.xlsx", b"x", XLSX_TYPE)}

    for suffix in ("preview", "apply"):
        response = client.post(f"/api/bundles/{desk.bundle_id}/asis/paragraph-excel/{suffix}", files=files, headers=OWNER)
        assert response.status_code in (404, 405)
    assert client.get(f"/api/bundles/{desk.bundle_id}/asis/paragraph-excel", headers=OWNER).status_code == 404
