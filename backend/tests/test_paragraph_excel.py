"""문단 Excel(N16-R9 · T6 · AC6) — 시트 짜기(여덟 열 · 섹션 번호 · 잡음 줄 · Line ID 잠금 · 파일 속성), 내려받기, Group · Noise 칸
되받기의 미리 보기 · 쓰기 · 되돌리기 · 거절, 그리고 남은 일 목록의 묶음 차례 튐 수."""

import json
import zipfile
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest, paragraph_excel
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AsisEdit, BundleEvent
from app.sop.paragraph_excel import (
    EDIT_STAMP_PROP,
    PARAGRAPH_HEADERS,
    PREVIEW_HEADERS,
    ExcelUnreadableError,
    ParagraphLine,
    build_paragraph_file,
    build_paragraph_sheet,
    make_sheet_name,
    read_paragraph_file,
)
from scripts.synthetic_tobe import TOBE_WI_FILE_NAME, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import OUTSIDER, OWNER
from tests.test_asis_edit_api import Desk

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
        "kind": "sentence", "lang": "en", "number": None, "number_hidden_len": 0, "number_source": None,
        "is_noise": False, "noise_kind": None, "group_key": "7",
    }
    return ParagraphLine(line_id=line_id, text=text, **{**base, **values})  # type: ignore[arg-type]


# --- 시트 짜기 (순수) ---


def test_sheet_has_eight_columns_with_section_numbers_and_struck_noise_lines() -> None:
    sheet = build_paragraph_sheet([
        _line(1, "Old contents ..... 3", is_noise=True, noise_kind="toc", group_key=None),
        _line(2, "7. Procedure", kind="heading", number="7.", number_hidden_len=2, number_source="auto"),
        _line(3, "• Wipe the synthetic nozzle.", number="•", number_hidden_len=1, number_source="auto"),
        _line(4, "7.1 Weigh the powder.", number="7.1", number_hidden_len=3, number_source="typed", group_key="7.1"),
        _line(5, "절차를 따른다.", lang="ko", group_key="7.1", key_pin="7.1"),
        _line(6, "", kind="figure", lang="neutral", group_key="7.1"),
    ], "SOP-QA-0101")

    rows = [[cell.text for cell in row.cells] for row in sheet.rows]
    assert rows[0] == list(PARAGRAPH_HEADERS) == [
        "Line ID", "Group", "Noise", "Section No.", "Text", "Lang", "Number note", "Remark",
    ]
    assert rows[1:] == [
        ["1", "", "Y", "", "Old contents ..... 3", "", "", "Noise — table of contents"],  # 잡음 줄은 번호까지 글, 섹션 번호 없음
        ["2", "7", "N", "7.", "Procedure", "EN", "", ""],
        ["3", "7", "N", "7. •", "Wipe the synthetic nozzle.", "EN", "", ""],  # 점 기호 줄은 물려받은 번호 뒤에 기호
        ["4", "7.1", "N", "7.1", "Weigh the powder.", "EN", "Read from text", ""],
        ["5", "7.1", "N", "7.1", "절차를 따른다.", "KO", "", "Moved to group"],
        ["6", "7.1", "N", "7.1", "[Figure]", "", "", ""],
    ]
    noise_text = sheet.rows[1].cells[4]
    assert (noise_text.strike, noise_text.faint, sheet.rows[2].cells[4].strike) == (True, True, False)
    assert (sheet.freeze, sheet.filter_columns) == ("A2", 8)


def test_the_preview_sheet_keeps_four_columns_drops_noise_lines_and_marks_groups_and_repeats() -> None:
    sheet = build_paragraph_sheet([
        _line(1, "Old contents ..... 3", is_noise=True, noise_kind="toc", group_key=None),
        _line(2, "7. Procedure", kind="heading", number="7.", number_hidden_len=2, number_source="auto", group_id=20),
        _line(3, "• Wipe the synthetic nozzle.", number="•", number_hidden_len=1, number_source="auto", group_id=20),
        _line(4, "7.1 Weigh the powder.", number="7.1", number_hidden_len=3, number_source="typed", group_key="7.1", group_id=21),
        _line(5, "Weigh twice.", group_key="7.1", group_id=21),
    ], "SOP-QA-0101", columns=PREVIEW_HEADERS, skip_noise=True)

    rows = [[cell.text for cell in row.cells] for row in sheet.rows]
    assert rows == [
        ["Group", "Section No.", "Text", "Lang"],
        ["7", "7.", "Procedure", "EN"],  # 잡음 줄은 줄째 빠지고 Line ID · Noise · Number note · Remark 칸이 없다
        ["7", "7. •", "Wipe the synthetic nozzle.", "EN"],
        ["7.1", "7.1", "Weigh the powder.", "EN"],
        ["7.1", "7.1", "Weigh twice.", "EN"],
    ]
    assert [(row.meta.group_id, row.meta.shared_cols) for row in sheet.rows[1:]] == [
        (20, []), (20, [0, 3]), (21, [3]), (21, [0, 1, 3]),  # 윗행과 같은 Group · Section No. · Lang(Text는 견주지 않는다)
    ]
    assert [row.cells[2].indent for row in sheet.rows[1:]] == [0, 1, 1, 1]  # 들여쓰기는 파일과 같다(7.1은 7. 아래)
    assert (len(sheet.widths), sheet.filter_columns) == (4, 4)


def test_the_file_hides_line_id_number_note_and_remark_and_still_reads_back() -> None:
    data = build_paragraph_file([build_paragraph_sheet([_line(11, "Weigh."), _line(12, "Wipe.", group_key="8")], "Doc")], {})

    sheet = load_workbook(BytesIO(data))["Doc"]

    hidden = {letter for letter, dimension in sheet.column_dimensions.items() if dimension.hidden}
    assert hidden == {"A", "G", "H"}  # Line ID · Number note · Remark - Group · Noise · Section No. · Text · Lang은 보인다
    assert sheet["A2"].value == 11 and sheet["A2"].protection.locked  # 값과 잠금은 그대로
    assert [(row.line_id, row.group) for row in read_paragraph_file(data).rows] == [(11, "7"), (12, "8")]


def test_file_locks_the_line_id_column_only_and_carries_the_edit_stamp() -> None:
    data = build_paragraph_file([build_paragraph_sheet([_line(11, "=SUM(A1)"), _line(12, "7.10 text")], "Doc")], {3: 9})

    book = load_workbook(BytesIO(data))
    sheet = book["Doc"]
    assert sheet.protection.sheet is True and sheet.protection.autoFilter is False
    assert (sheet["A2"].protection.locked, sheet["B2"].protection.locked, sheet["E2"].protection.locked) == (True, False, False)
    assert sheet["B2"].number_format == "@"  # Group 칸은 글 — "7.10"이 숫자 7.1로 바뀌지 않는다
    assert (sheet["E2"].value, sheet["E2"].data_type) == ("=SUM(A1)", "s")  # 글은 수식이 되지 않는다
    stamp = next(prop.value for prop in book.custom_doc_props.props if prop.name == EDIT_STAMP_PROP)
    assert json.loads(stamp) == {"3": 9}
    parsed = read_paragraph_file(data)
    assert parsed.stamp == {3: 9} and [(row.line_id, row.group, row.noise) for row in parsed.rows] == [
        (11, "7", False), (12, "7", False),
    ]


def test_reading_takes_group_and_noise_by_header_and_tolerates_numbers_and_blanks() -> None:
    book = Workbook()
    sheet = book.active
    sheet.append(["Noise", "Text", "Group", "Line ID"])  # 열 차례를 바꿔도 머리 글로 찾는다
    sheet.append(["y", "x", 7.2, 5])
    sheet.append([None, "x", "  Appendix   1 ", "6"])
    sheet.append(["maybe", "x", None, 7.0])
    sheet.append(["N", "continued", "9", None])  # Line ID가 없는 줄(이어 쓴 줄)은 건너뛴다
    sheet.append(["N", "dup", "9", 5])  # 같은 Line ID는 첫 줄만
    buffer = BytesIO()
    book.save(buffer)

    parsed = read_paragraph_file(buffer.getvalue())

    assert parsed.stamp is None
    assert [(row.line_id, row.group, row.noise) for row in parsed.rows] == [
        (5, "7.2", True), (6, "Appendix 1", None), (7, "", None),
    ]


def test_unreadable_files_say_why() -> None:
    book = Workbook()
    book.active.append(["Group", "Text"])
    buffer = BytesIO()
    book.save(buffer)

    with pytest.raises(ExcelUnreadableError) as not_xlsx:
        read_paragraph_file(b"SYNTHETIC not a workbook")
    with pytest.raises(ExcelUnreadableError) as no_columns:
        read_paragraph_file(buffer.getvalue())

    assert (not_xlsx.value.reason, no_columns.value.reason) == ("not_xlsx", "no_columns")


def _add_entry(data: bytes, name: str, content: bytes) -> bytes:
    """xlsx(zip)에 항목 하나를 더한 사본."""
    buffer = BytesIO()
    with zipfile.ZipFile(BytesIO(data)) as source, zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            target.writestr(info, source.read(info.filename))
        target.writestr(name, content)
    return buffer.getvalue()


def test_a_zip_bomb_is_refused_before_openpyxl_opens_it(monkeypatch: pytest.MonkeyPatch) -> None:
    good = build_paragraph_file([build_paragraph_sheet([_line(11, "Synthetic text")], "Doc")], {3: 0})
    # 2MiB가 수 KB로 눌린 항목(압축 비율 200배 초과)과, 풀린 크기 합이 상한을 넘는 파일
    bomb = _add_entry(good, "xl/media/SYNTHETIC_padding.bin", b"\0" * (2 * 1024 * 1024))
    opened: list[int] = []
    monkeypatch.setattr(paragraph_excel, "load_workbook", lambda *args, **kwargs: opened.append(1))

    with pytest.raises(ExcelUnreadableError) as ratio:
        read_paragraph_file(bomb)
    monkeypatch.setattr(paragraph_excel, "MAX_EXCEL_UNZIPPED_BYTES", 1024)
    with pytest.raises(ExcelUnreadableError) as total:
        read_paragraph_file(good)  # 보통 파일도 풀린 크기가 상한(여기서는 1KiB)을 넘으면 받지 않는다

    assert (ratio.value.reason, total.value.reason, opened) == ("unsafe_zip", "unsafe_zip", [])
    assert len(bomb) < 100_000


def test_reading_stops_at_the_sheet_and_line_caps() -> None:
    sheets = [build_paragraph_sheet([_line(number, "x") for number in range(start, start + 3)], name)
              for start, name in ((1, "First"), (11, "Second"))]
    data = build_paragraph_file(sheets, {1: 0, 2: 0})

    assert [row.line_id for row in read_paragraph_file(data).rows] == [1, 2, 3, 11, 12, 13]
    assert [row.line_id for row in read_paragraph_file(data, max_sheets=1).rows] == [1, 2, 3]  # 뒤 시트는 읽지 않는다
    with pytest.raises(ExcelUnreadableError) as too_many:
        read_paragraph_file(data, max_lines=4)
    assert too_many.value.reason == "too_many_lines"


def test_sheet_names_are_cleaned_cut_and_made_unique() -> None:
    taken: set[str] = set()

    names = [make_sheet_name(name, taken) for name in ("SOP-QA-0101", "sop-qa-0101", "A/B:C", "", "x" * 40)]

    assert names == ["SOP-QA-0101", "sop-qa-0101 (2)", "A_B_C", "Sheet", "x" * 31]


# --- 내려받기 · 되받기 (API) ---


class Excel:
    def __init__(self, desk: Desk) -> None:
        self.desk = desk
        self.url = f"/api/bundles/{desk.bundle_id}/asis/paragraph-excel"

    def download(self, *, document: bool = True, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        query = f"?document_id={self.desk.doc}" if document else ""
        return self.desk.client.get(self.url + query, headers=headers)

    def book(self) -> Workbook:
        response = self.download()
        assert response.status_code == 200, response.text
        return load_workbook(BytesIO(response.content))

    def send(self, book: Workbook | bytes, *, apply: bool, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        if isinstance(book, bytes):
            data = book
        else:
            buffer = BytesIO()
            book.save(buffer)
            data = buffer.getvalue()
        files = {"file": ("SYNTHETIC_paragraphs.xlsx", data, XLSX_TYPE)}
        if apply:
            return self.desk.client.post(self.url + "/apply", files=files, data={"revision": str(self.desk.revision)}, headers=headers)
        return self.desk.client.post(self.url + "/preview", files=files, headers=headers)


def _rows(book: Workbook) -> list[tuple]:
    return list(book.worksheets[0].iter_rows(min_row=2, values_only=True))


def test_download_has_every_line_of_the_document_with_its_group(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    excel = Excel(desk)

    response = excel.download()

    assert response.status_code == 200 and response.headers["content-type"] == XLSX_TYPE
    assert response.headers["content-disposition"].startswith('attachment; filename="BND-')
    assert "_Paragraphs_" in response.headers["content-disposition"]
    book = load_workbook(BytesIO(response.content))
    assert book.sheetnames == ["SOP-QA-0101"]
    rows = _rows(book)
    assert [(row[1], row[2], row[3], row[4]) for row in rows] == [
        ("(front)", "N", None, "Document No."), ("(front)", "N", None, "Version"), ("(front)", "N", None, "SOP-QA-0101"),
        ("15.0", "N", None, "15.0"), ("1", "N", "1.", "Purpose"),
        ("1", "N", "1.", "This procedure defines the synthetic cleaning."), ("1.1", "N", "1.1", "Scope"),
        ("1.1", "N", "1.1", "It applies to the synthetic line in Plant A."),
    ]
    assert all(isinstance(row[0], int) for row in rows)
    stamp = next(prop.value for prop in book.custom_doc_props.props if prop.name == EDIT_STAMP_PROP)
    assert json.loads(stamp) == {str(desk.doc): 0}

    async def _events(session: AsyncSession) -> list[tuple[str, dict]]:
        rows = await session.execute(
            select(BundleEvent.kind, BundleEvent.payload).where(BundleEvent.bundle_id == desk.bundle_id)
            .order_by(BundleEvent.id.desc()).limit(1)
        )
        return [tuple(row) for row in rows]

    assert _events and run_in_session(_events) == [("asis.paragraph_excel", {"documents": [desk.doc], "lines": 8})]


def test_download_of_the_bundle_has_a_sheet_per_asis_document_and_is_for_members(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    desk._upload(build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")  # To-be 문서는 싣지 않는다
    other = Desk(client, "E_SPEC")
    excel = Excel(desk)

    everything = excel.download(document=False)
    outsider = excel.download(headers=OUTSIDER)
    foreign = client.get(excel.url + f"?document_id={other.doc}", headers=OWNER)

    assert load_workbook(BytesIO(everything.content)).sheetnames == ["SOP-QA-0101"]
    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")
    assert (foreign.status_code, foreign.json()["detail"]["code"]) == (404, "document_not_found")


def test_the_paragraph_sheet_reads_one_document_for_members_without_an_event(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    url = f"/api/bundles/{desk.bundle_id}/asis/paragraph-sheet?document_id={desk.doc}"

    async def _count_events(session: AsyncSession) -> int:
        return len(list(await session.scalars(select(BundleEvent.id).where(BundleEvent.bundle_id == desk.bundle_id))))

    before = run_in_session(_count_events)
    response = client.get(url, headers=OWNER)
    outsider = client.get(url, headers=OUTSIDER)

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["name"], body["headers"], body["total"]) == ("SOP-QA-0101", ["Group", "Section No.", "Text", "Lang"], 8)
    assert [row["cells"][2] for row in body["rows"]] == [  # 파일과 같은 줄 차례
        "Document No.", "Version", "SOP-QA-0101", "15.0", "Purpose", "This procedure defines the synthetic cleaning.", "Scope",
        "It applies to the synthetic line in Plant A.",
    ]
    assert all(row["meta"]["group_id"] > 0 for row in body["rows"])
    assert body["rows"][1]["meta"]["shared_cols"] == [0, 1, 3]  # 둘째 (front) 줄 - Group · 빈 Section No. · Lang이 윗행과 같다
    assert run_in_session(_count_events) == before  # 기록을 남기지 않는 읽기
    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")


def test_ac6_twenty_group_cells_come_back_as_keys_with_a_preview_that_counts_them(client: TestClient) -> None:
    # 글머리표 줄 스물이 묶음 4에 든 문서 — 사람이 4.1~4.4를 Excel에서 채운다(RC-A1 꼴)
    desk = Desk(client, "E_TWENTY", with_tobe=True)
    desk.save_mapping({"kind": "group", "id": desk.group_id("5.1")}, "ch2/2.1")
    excel = Excel(desk)
    book = excel.book()
    sheet = book.worksheets[0]
    bullets = [row for row in sheet.iter_rows(min_row=2) if str(row[4].value).startswith("Synthetic duty")]
    assert len(bullets) == 20
    for index, row in enumerate(bullets):
        row[1].value = f"4.{index // 5 + 1}"  # Group 칸 20줄
    last = next(row for row in sheet.iter_rows(min_row=2) if row[4].value == "Synthetic step.")
    last[1].value = "5"  # 5.1 묶음을 없앤다(매핑이 있다)
    start = desk.groups()
    revision = desk.revision

    preview = excel.send(book, apply=False)

    assert preview.status_code == 200, preview.text
    summary = preview.json()["documents"][0]
    assert preview.json()["applied"] is False
    assert {key: summary[key] for key in ("changed_lines", "noise_lines", "new_groups", "vanishing_groups", "vanishing_with_mappings")} == {
        "changed_lines": 21, "noise_lines": 0, "new_groups": 4, "vanishing_groups": 1, "vanishing_with_mappings": 1,
    }
    assert summary["moved_mappings"][0]["from_key"] == "5.1" and summary["moved_mappings"][0]["to_key"] == "5"
    assert (desk.groups(), desk.revision, desk.read()["last_edit_id"]) == (start, revision, None)  # 미리 보기는 쓰지 않는다

    applied = excel.send(book, apply=True)

    assert applied.status_code == 200, applied.text
    groups = desk.groups()
    assert list(groups) == ["4", "4.1", "4.2", "4.3", "4.4", "5"]
    assert [len(groups[key]) for key in ("4", "4.1", "4.2", "4.3", "4.4", "5")] == [1, 5, 5, 5, 5, 2]
    assert desk.mappings() == [("group", desk.group_id("5"), desk.nodes["ch2/2.1"])]

    async def _edits(session: AsyncSession) -> list[str]:
        return list(await session.scalars(select(AsisEdit.op).where(AsisEdit.document_id == desk.doc)))

    assert run_in_session(_edits) == ["excel_import"]  # 되돌리기 한 번
    assert desk.undo().status_code == 200
    assert desk.groups() == start and desk.mappings() == [("group", desk.group_id("5.1"), desk.nodes["ch2/2.1"])]


def test_ac6_a_file_from_before_a_split_is_refused(client: TestClient) -> None:
    desk = Desk(client, "E_SPLIT", output_lang="ko")
    excel = Excel(desk)
    book = excel.book()
    desk.edit("split", line_ids=[desk.line("1.3.1 합성")], at=len("1.3.1 합성 "))

    preview = excel.send(book, apply=False)
    applied = excel.send(book, apply=True)

    for response in (preview, applied):
        assert (response.status_code, response.json()["detail"]["code"]) == (409, "excel_lines_changed")
    # 손질을 되돌리면(줄과 마지막 손질 id가 내려받을 때로 돌아가면) 같은 파일을 다시 받는다
    assert desk.undo().status_code == 200
    assert excel.send(book, apply=False).status_code == 200


def test_a_file_without_the_stamp_is_checked_by_line_ids_and_other_refusals(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    excel = Excel(desk)
    book = excel.book()
    plain = Workbook()  # 파일 속성을 잃은 사본 — Line ID로만 대조한다
    for row in book.worksheets[0].iter_rows(values_only=True):
        plain.active.append(row)
    missing = Workbook()
    for row in list(book.worksheets[0].iter_rows(values_only=True))[:-1]:  # 줄 하나를 지운 파일
        missing.active.append(row)
    foreign = Workbook()
    foreign.active.append(["Line ID", "Group", "Noise"])
    foreign.active.append([999_999, "7", "N"])

    assert excel.send(plain, apply=False).status_code == 200
    gone = excel.send(missing, apply=False)
    other = excel.send(foreign, apply=False)
    junk = excel.send(b"SYNTHETIC not a workbook", apply=False)
    outsider = excel.send(book, apply=False, headers=OUTSIDER)
    stale = desk.client.post(
        excel.url + "/apply", files={"file": ("SYNTHETIC_p.xlsx", _save(book), XLSX_TYPE)}, data={"revision": "1"},
        headers=OWNER,
    )

    assert (gone.status_code, gone.json()["detail"]["code"]) == (409, "excel_lines_changed")
    assert (other.status_code, other.json()["detail"]["code"]) == (409, "excel_lines_changed")
    assert (junk.status_code, junk.json()["detail"]["code"], junk.json()["detail"]["reason"]) == (422, "excel_unreadable", "not_xlsx")
    # 풀면 부푸는 파일은 DOCX 업로드와 같은 까닭으로 거절한다(읽기 전에) — 보통 파일은 그대로 받는다
    bomb = excel.send(_add_entry(_save(book), "xl/media/SYNTHETIC_padding.bin", b"\0" * (2 * 1024 * 1024)), apply=True)
    assert (bomb.status_code, bomb.json()["detail"]["code"]) == (422, "unsafe_zip")
    assert excel.send(book, apply=True).status_code == 200
    # 이 묶음의 줄 수보다 훨씬 많은 Line ID가 든 파일은 읽다가 멈춘다
    flood = Workbook()
    flood.active.append(["Line ID", "Group", "Noise"])
    for number in range(1, 400):
        flood.active.append([number, "7", "N"])
    many = excel.send(flood, apply=False)
    assert (many.status_code, many.json()["detail"]["code"], many.json()["detail"]["reason"]) == (422, "excel_unreadable", "too_many_lines")
    assert outsider.status_code == 404
    assert (stale.status_code, stale.json()["detail"]["code"]) == (409, "revision_conflict")


def _save(book: Workbook) -> bytes:
    buffer = BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def test_noise_cells_come_back_and_an_unchanged_file_changes_nothing(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    excel = Excel(desk)
    book = excel.book()
    revision = desk.revision

    unchanged = excel.send(book, apply=True)

    assert unchanged.status_code == 200 and unchanged.json()["documents"][0]["changed_lines"] == 0
    assert (desk.revision, desk.read()["last_edit_id"]) == (revision, None)

    for row in book.worksheets[0].iter_rows(min_row=2, max_row=5):
        row[2].value = "Y"  # 표지 표 네 줄을 잡음으로
    applied = excel.send(book, apply=True)

    assert applied.status_code == 200 and applied.json()["documents"][0]["noise_lines"] == 4
    assert list(desk.groups()) == ["1", "1.1"] and desk.breaks() == []
    again = excel.book()
    assert [(row[1], row[2], row[7]) for row in _rows(again)[:4]] == [(None, "Y", "Noise — marked by hand")] * 4
    # 잡음을 걷고 Group을 적으면 그 열쇠로 든다
    for row in again.worksheets[0].iter_rows(min_row=2, max_row=5):
        row[1].value, row[2].value = "Cover", "n"
    assert excel.send(again, apply=True).status_code == 200
    assert desk.groups()["Cover"] == ["Document No.", "Version", "SOP-QA-0101", "15.0"]


# --- 남은 일 목록의 묶음 차례 튐 ---


def test_export_lists_order_breaks_per_bundle_until_they_are_fixed_or_dismissed(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")

    def read_item() -> dict:
        preview = client.get(f"/api/bundles/{desk.bundle_id}/export/preview", headers=OWNER).json()
        return next(item for item in preview["unresolved"] if item["key"] == "orderBreaks")

    item = read_item()
    assert {key: item[key] for key in ("key", "count", "href", "notice")} == {
        "key": "orderBreaks", "count": 1, "href": f"/bundles/{desk.bundle_id}/assign?group={desk.group_id('1')}",
        "notice": False,
    }
    # 응답에 묶음 목록이 더해졌다 — 묶음 하나, 잘리지 않음
    assert [group["group_id"] for group in item["groups"]] == [desk.group_id("1")] and item["groups_truncated"] is False
    desk.edit("dismiss", line_ids=[desk.line("1. Purpose")], value=True)
    assert read_item()["count"] == 0 and read_item()["href"] is None
    desk.edit("dismiss", line_ids=[desk.line("1. Purpose")], value=False)
    desk.edit("key_start", line_ids=[desk.line("15.0")], value="")
    assert read_item()["count"] == 0
