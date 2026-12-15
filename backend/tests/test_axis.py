"""공장 · 기기 값(N07) — 맞추기(T1), To-be 자동 읽기(T2 · AC1 · AC4), As-is 제목 짐작과 고치기(AC2), 거름(T3 · AC5), 관리 API(T4)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.axis import (
    AxisRead,
    TableCell,
    compute_asis_axis,
    compute_tobe_axis,
    filter_candidates_by_axis,
    filter_candidates_with_flag,
    match_axis,
    normalize_axis_text,
)
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AxisValue, Document
from scripts import synthetic_tobe
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import build_docx, p, tbl
from tests.sop_helpers import EDITOR, OUTSIDER, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PLAIN_DOCX = build_docx(p("1. Purpose") + p("Weigh the sample."))


class Value:
    """맞추기 · 읽기 시험용 값 — `AxisValue` 행과 같은 칸."""

    def __init__(self, id: int, name: str, aliases: tuple[str, ...] = ()) -> None:
        self.id, self.name, self.aliases = id, name, list(aliases)


class Doc:
    def __init__(self, id: int, plants: list[int], instruments: list[int]) -> None:
        self.id, self.axis_plants, self.axis_instruments = id, plants, instruments


@pytest.fixture(autouse=True)
def setup(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")
    add_grant("user", "qa.lead", permission="reference.manage")
    _clear_values()
    yield
    _clear_values()


def _clear_values() -> None:
    async def _go(session: AsyncSession) -> None:
        await session.execute(delete(AxisValue))
        await session.commit()

    run_in_session(_go)


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


# --- N7-T1 맞추기 ---


def test_normalizing_folds_case_and_separators() -> None:
    assert normalize_axis_text("  Plant__A - Line.1 ") == "plant a line 1"


def test_match_uses_word_boundaries_so_plant_1_is_not_plant_10() -> None:
    # N7-AC3
    values = [Value(1, "Plant 1"), Value(2, "Plant 10")]

    assert match_axis("Building Plant 10", values) == [2]
    assert match_axis("plant-1", values) == [1]
    assert match_axis("Plant 100", values) == []
    assert match_axis("Plant 1 and Plant 10", values) == [1, 2]  # 맞는 것이 여럿이면 모두


def test_match_finds_aliases_inside_punctuation_and_ignores_empty_names() -> None:
    values = [Value(1, "Plant A", ("PA", "P-A")), Value(2, "Plant B"), Value(3, " ")]

    assert match_axis("Balance check (PA)", values) == [1]
    assert match_axis("Shop A", values) == []  # `P-A` → `p a`는 낱말 가운데에서는 맞지 않는다
    assert match_axis("site p_a", values) == [1]
    assert match_axis("", values) == []


# --- N7-T2 To-be 읽기 ---

PLANTS = [Value(1, "Plant A", ("PA",)), Value(2, "Plant B")]
INSTRUMENTS = [Value(10, "Instrument X"), Value(11, "Instrument Y")]


def _cells(*rows: tuple[int, ...] | tuple, table: int = 1) -> list[TableCell]:
    return [TableCell(table, row, col, text) for row, texts in enumerate(rows) for col, text in enumerate(texts)]


def test_a_wi_building_cell_gives_the_plant_from_the_template() -> None:
    cells = _cells(("Governing SOP", "SOP-QA-0101"), ("Applicability", "Site", "Site 1"), ("", "Building", "Plant A"))

    assert compute_tobe_axis(cells, "SYNTHETIC wi", PLANTS, INSTRUMENTS) == AxisRead([1], [], "template", None)


def test_the_value_right_of_building_skips_merged_empty_cells() -> None:
    cells = [TableCell(1, 0, 1, "Building"), TableCell(1, 0, 2, ""), TableCell(1, 0, 3, "Plant B")]

    assert compute_tobe_axis(cells, "", PLANTS, INSTRUMENTS).plants == [2]


def test_a_sop_scope_table_and_equipment_table_give_plants_and_instruments() -> None:
    scope = _cells(("Site", "Building", "Functional Unit", "Product"), ("Site 1", "Plant A", "QA Laboratory", "N/A"))
    equipment = _cells(("Manufacturer", "Model Name"), ("Maker X", "Instrument X"), table=2)

    read = compute_tobe_axis(scope + equipment, "", PLANTS, INSTRUMENTS)

    assert (read.plants, read.instruments, read.source, read.raw) == ([1], [10], "template", None)


def test_the_title_alone_and_both_sources() -> None:
    cells = _cells(("", "Building", "Plant A"))

    assert compute_tobe_axis([], "Balance (PA)", PLANTS, INSTRUMENTS) == AxisRead([1], [], "title", None)
    assert compute_tobe_axis(cells, "Balance Plant B", PLANTS, INSTRUMENTS) == AxisRead([1, 2], [], "both", None)


def test_a_building_value_not_in_the_list_is_kept_raw_and_placeholders_are_not() -> None:
    unlisted = _cells(("", "Building", "Plant Z"))
    placeholder = _cells(("", "Building", "N/A"))

    assert compute_tobe_axis(unlisted, "", PLANTS, INSTRUMENTS) == AxisRead([], [], None, "Plant Z")
    assert compute_tobe_axis(placeholder, "", PLANTS, INSTRUMENTS) == AxisRead()
    long_value = _cells(("", "Building", "Z" * 300))
    assert len(compute_tobe_axis(long_value, "", PLANTS, INSTRUMENTS).raw or "") == 100  # 날값 상한


def test_an_unlisted_model_is_kept_raw() -> None:
    equipment = _cells(("Manufacturer", "Model Name"), ("Maker X", "Gadget 9"))

    assert compute_tobe_axis(equipment, "", PLANTS, INSTRUMENTS).raw == "Gadget 9"


@pytest.mark.parametrize("header", ["Manufacturer/Model", "Manufacturer / Model", "Manufacturer/ Model Name", "Manufacturer /Model Name"])
@pytest.mark.parametrize("value", ["Maker X\nInstrument X", "Maker X / Instrument X", "Maker X/Instrument X", "Instrument X"])
def test_a_combined_manufacturer_model_header_reads_the_instrument(header: str, value: str) -> None:
    equipment = _cells(("Equipment", header), ("Balance", value))

    read = compute_tobe_axis(equipment, "", PLANTS, INSTRUMENTS)

    assert (read.instruments, read.source) == ([10], "template")


def test_an_unlisted_combined_value_keeps_the_model_part_raw() -> None:
    equipment = _cells(("Manufacturer/Model",), ("Maker X\nGadget 9",), ("N/A",))

    assert compute_tobe_axis(equipment, "", PLANTS, INSTRUMENTS).raw == "Gadget 9"


def test_other_tables_with_a_building_word_elsewhere_are_not_read() -> None:
    cells = _cells(("Term", "Definition"), ("Building", ""), ("Tare", "Plant A"))

    assert compute_tobe_axis(cells, "", PLANTS, INSTRUMENTS).plants == []


def test_the_asis_guess_comes_from_the_title_only() -> None:
    assert compute_asis_axis("Balance (PA)", PLANTS, INSTRUMENTS) == AxisRead([1], [], "title", None)
    assert compute_asis_axis("Balance", PLANTS, INSTRUMENTS) == AxisRead()


# --- N7-T3 거름 ---


def test_the_filter_passes_common_empty_and_overlapping_documents() -> None:
    # 공장과 기기에 각각 적용한다 — As-is가 비었거나 To-be가 비었거나 겹치면 통과
    tobe = [Doc(1, [1], []), Doc(2, [2], []), Doc(3, [], []), Doc(4, [1], [10]), Doc(5, [1], [11])]

    assert filter_candidates_by_axis(Doc(0, [1], []), tobe) == {1, 3, 4, 5}
    assert filter_candidates_by_axis(Doc(0, [], []), tobe) == {1, 2, 3, 4, 5}  # As-is 공통은 거르지 않는다
    assert filter_candidates_by_axis(Doc(0, [1], [10]), tobe) == {1, 3, 4}  # 기기도 따로 거른다
    assert filter_candidates_by_axis(Doc(0, [1, 2], []), tobe) == {1, 2, 3, 4, 5}


def test_an_empty_result_lifts_the_filter_and_says_so() -> None:
    # N7-AC5: 남는 것이 없으면 전부를 내고 relaxed를 붙인다
    tobe = [Doc(1, [2], []), Doc(2, [2], [11])]

    lifted = filter_candidates_with_flag(Doc(0, [1], []), tobe)
    kept = filter_candidates_with_flag(Doc(0, [2], []), tobe)

    assert (lifted.doc_ids, lifted.relaxed) == ({1, 2}, True)
    assert (kept.doc_ids, kept.relaxed) == ({1, 2}, False)
    assert filter_candidates_with_flag(Doc(0, [1], []), []) == filter_candidates_with_flag(Doc(0, [], []), [])


# --- 관리 API (N7-T4) ---


def _add(client: TestClient, kind: str, name: str, aliases: list[str] | None = None, headers: dict = EDITOR):
    return client.post("/api/admin/axis-values", json={"kind": kind, "name": name, "aliases": aliases or []}, headers=headers)


def test_only_reference_managers_use_the_admin_routes(client: TestClient) -> None:
    created = _add(client, "plant", "Plant A", ["PA"])
    value_id = created.json()["id"]

    forbidden = [
        client.get("/api/admin/axis-values", headers=OWNER),
        _add(client, "plant", "Plant X", headers=OWNER),
        client.patch(f"/api/admin/axis-values/{value_id}", json={"active": False}, headers=OWNER),
        client.delete(f"/api/admin/axis-values/{value_id}", headers=OWNER),
    ]

    assert created.status_code == 201
    assert [response.status_code for response in forbidden] == [403] * 4
    assert client.get("/api/axis-values", headers=OUTSIDER).status_code == 200  # 고르는 목록은 로그인한 계정이면 읽는다


def test_values_are_added_fixed_switched_off_and_deleted_when_unused(client: TestClient) -> None:
    value = _add(client, "plant", " Plant A ", ["PA", "pa", "P-A"]).json()
    twin = _add(client, "plant", "plant a")
    other_kind = _add(client, "instrument", "Plant A")

    assert (value["name"], value["aliases"], value["active"], value["used_by"]) == ("Plant A", ["PA", "P-A"], True, 0)
    assert (twin.status_code, twin.json()["detail"]["code"]) == (409, "axis_value_exists")
    assert other_kind.status_code == 201  # 종류가 다르면 같은 이름도 받는다
    url = f"/api/admin/axis-values/{value['id']}"
    fixed = client.patch(url, json={"name": "Plant AA", "aliases": []}, headers=EDITOR).json()
    off = client.patch(url, json={"active": False}, headers=EDITOR).json()
    assert (fixed["name"], fixed["aliases"], off["active"]) == ("Plant AA", [], False)
    assert client.patch(url, json={}, headers=EDITOR).status_code == 422
    assert client.patch("/api/admin/axis-values/999999", json={"active": True}, headers=EDITOR).status_code == 404
    listed = client.get("/api/axis-values", headers=OWNER).json()["values"]
    assert [(row["kind"], row["name"], row["active"]) for row in listed] == [
        ("plant", "Plant AA", False), ("instrument", "Plant A", True),
    ]

    assert client.delete(url, headers=EDITOR).status_code == 204
    assert client.delete(url, headers=EDITOR).status_code == 404


@pytest.mark.usefixtures("inline_extract")
def test_a_used_value_cannot_be_deleted(client: TestClient) -> None:
    # N7-T4: 쓰인 값 지우기는 rule.axis_value_in_use
    bundle = create_bundle(client)
    value = _add(client, "plant", "Plant A").json()
    uploaded = _upload(client, bundle["id"], PLAIN_DOCX, "SYNTHETIC_a.docx", "asis")["document"]
    _patch(client, uploaded["id"], bundle["id"], {"axis_plants": [value["id"]]})

    refused = client.delete(f"/api/admin/axis-values/{value['id']}", headers=EDITOR)

    assert (refused.status_code, refused.json()["detail"]) == (409, {"code": "axis_value_in_use", "documents": 1})
    admin_row = client.get("/api/admin/axis-values", headers=EDITOR).json()["values"][0]
    assert admin_row["used_by"] == 1
    client.delete(f"/api/documents/{uploaded['id']}?revision={get_bundle(client, bundle['id'])['revision']}", headers=OWNER)
    assert client.delete(f"/api/admin/axis-values/{value['id']}", headers=EDITOR).status_code == 204


# --- 문서 줄 · 업로드 · 고치기 (AC1 · AC2 · AC4) ---


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER
    )
    assert response.status_code == 201, response.text
    return response.json()


def _patch(client: TestClient, document_id: int, bundle_id: int, change: dict) -> dict:
    revision = get_bundle(client, bundle_id)["revision"]
    response = client.patch(f"/api/documents/{document_id}", json={"revision": revision, **change}, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()["document"]


def _names(axis: dict, key: str) -> list[str]:
    return [item["name"] for item in axis[key]]


@pytest.mark.usefixtures("inline_extract")
def test_a_wi_with_a_plant_building_gets_the_plant_chip_from_the_template(client: TestClient) -> None:
    # N7-AC1
    _add(client, "plant", "Plant A", ["PA"])
    _add(client, "plant", "Plant B")
    bundle = create_bundle(client)

    wi_a = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME, "tobe")["document"]
    wi_b = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi_b(), synthetic_tobe.TOBE_WI_B_FILE_NAME, "tobe")["document"]

    assert (_names(wi_a["axis"], "plants"), wi_a["axis"]["source"], wi_a["axis"]["needs_review"], wi_a["axis"]["plant_undecided"]) == (["Plant A"], "template", False, False)
    assert (_names(wi_b["axis"], "plants"), wi_b["axis"]["source"]) == (["Plant B"], "template")


@pytest.mark.usefixtures("inline_extract")
def test_a_sop_gets_plant_and_instrument_from_its_tables(client: TestClient) -> None:
    _add(client, "plant", "Plant A")
    _add(client, "instrument", "Instrument X")
    bundle = create_bundle(client)

    sop = _upload(client, bundle["id"], synthetic_tobe.build_tobe_sop(), synthetic_tobe.TOBE_SOP_FILE_NAME, "tobe")["document"]

    assert (_names(sop["axis"], "plants"), _names(sop["axis"], "instruments"), sop["axis"]["source"]) == (
        ["Plant A"], ["Instrument X"], "template",
    )


@pytest.mark.usefixtures("inline_extract")
def test_an_unlisted_building_shows_raw_and_adding_it_matches_it_next_time(client: TestClient) -> None:
    # N7-AC4: 목록에 없는 값은 날값으로 보이고, 관리자가 더하면 사람이 고치지 않은 문서가 다시 읽혀 맞는다
    _add(client, "plant", "Plant B")
    bundle = create_bundle(client)
    wi = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME, "tobe")["document"]
    assert (wi["axis"]["plants"], wi["axis"]["source"], wi["axis"]["raw"]) == ([], None, "Plant A")

    _add(client, "plant", "Plant A")

    again = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"][0]
    assert (_names(again["axis"], "plants"), again["axis"]["source"], again["axis"]["raw"]) == (["Plant A"], "template", None)


@pytest.mark.usefixtures("inline_extract")
def test_a_human_saved_tobe_axis_is_not_overwritten_by_a_list_change(client: TestClient) -> None:
    plant_a = _add(client, "plant", "Plant A").json()
    plant_b = _add(client, "plant", "Plant B").json()
    bundle = create_bundle(client)
    wi = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME, "tobe")["document"]

    saved = _patch(client, wi["id"], bundle["id"], {"axis_plants": [plant_b["id"]]})
    _add(client, "plant", "Plant C")

    assert plant_a["id"] != plant_b["id"]
    assert (_names(saved["axis"], "plants"), saved["axis"]["source"]) == (["Plant B"], "human")
    after = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"][0]
    assert (_names(after["axis"], "plants"), after["axis"]["source"]) == (["Plant B"], "human")


@pytest.mark.usefixtures("inline_extract")
def test_an_asis_title_guess_is_preselected_with_a_review_mark_until_saved(client: TestClient) -> None:
    # N7-AC2
    plant_a = _add(client, "plant", "Plant A", ["PA", "P-A"]).json()
    bundle = create_bundle(client)

    asis = _upload(client, bundle["id"], PLAIN_DOCX, "SYNTHETIC_SOP-QA-0103 Balance check (PA) v1.0.docx", "asis")["document"]
    plain = _upload(client, bundle["id"], build_docx(p("x")), "SYNTHETIC_SOP-QA-0104 Cleaning v1.0.docx", "asis")["document"]

    assert (_names(asis["axis"], "plants"), asis["axis"]["source"], asis["axis"]["needs_review"]) == (["Plant A"], "title", True)
    assert (plain["axis"]["plants"], plain["axis"]["source"], plain["axis"]["needs_review"]) == ([], None, False)
    assert (asis["axis"]["plant_undecided"], plain["axis"]["plant_undecided"]) == (False, True)  # Excel 남은 일과 같은 판정(is_plant_undecided)
    saved = _patch(client, asis["id"], bundle["id"], {"axis_plants": [plant_a["id"]]})
    assert (saved["axis"]["source"], saved["axis"]["needs_review"]) == ("human", False)


@pytest.mark.usefixtures("inline_extract")
def test_saving_common_marks_the_choice_as_human_and_refuses_unknown_values(client: TestClient) -> None:
    plant = _add(client, "plant", "Plant A").json()
    instrument = _add(client, "instrument", "Instrument X").json()
    bundle = create_bundle(client)
    asis = _upload(client, bundle["id"], PLAIN_DOCX, "SYNTHETIC_a.docx", "asis")["document"]

    common = _patch(client, asis["id"], bundle["id"], {"axis_plants": []})
    revision = get_bundle(client, bundle["id"])["revision"]
    url = f"/api/documents/{asis['id']}"
    wrong_kind = client.patch(url, json={"revision": revision, "axis_plants": [instrument["id"]]}, headers=OWNER)
    unknown = client.patch(url, json={"revision": revision, "axis_instruments": [999999]}, headers=OWNER)
    stale = client.patch(url, json={"revision": revision - 1, "axis_plants": [plant["id"]]}, headers=OWNER)
    switched_off = _add(client, "plant", "Plant Z").json()
    client.patch(f"/api/admin/axis-values/{switched_off['id']}", json={"active": False}, headers=EDITOR)
    off_pick = client.patch(url, json={"revision": revision, "axis_plants": [switched_off["id"]]}, headers=OWNER)

    assert (common["axis"]["plants"], common["axis"]["source"]) == ([], "human")
    assert (wrong_kind.status_code, wrong_kind.json()["detail"]["code"]) == (422, "axis_value_unknown")
    assert (unknown.status_code, unknown.json()["detail"]["code"]) == (422, "axis_value_unknown")
    assert (stale.status_code, stale.json()["detail"]["code"]) == (409, "revision_conflict")
    assert (off_pick.status_code, off_pick.json()["detail"]["code"]) == (422, "axis_value_unknown")  # 꺼진 값은 새로 고를 수 없다


@pytest.mark.usefixtures("inline_extract")
def test_axis_edits_need_a_writer_and_the_event_names_fields_only(client: TestClient) -> None:
    plant = _add(client, "plant", "Plant A").json()
    bundle = create_bundle(client)
    asis = _upload(client, bundle["id"], PLAIN_DOCX, "SYNTHETIC_a.docx", "asis")["document"]
    revision = get_bundle(client, bundle["id"])["revision"]

    outsider = client.patch(
        f"/api/documents/{asis['id']}", json={"revision": revision, "axis_plants": [plant["id"]]}, headers=OUTSIDER
    )
    empty = client.patch(f"/api/documents/{asis['id']}", json={"revision": revision}, headers=OWNER)
    _patch(client, asis["id"], bundle["id"], {"axis_plants": [plant["id"], plant["id"]]})

    assert outsider.status_code == 404 and empty.status_code == 422

    async def _event(session: AsyncSession) -> dict:
        from app.sop.models import BundleEvent

        rows = await session.scalars(select(BundleEvent).where(BundleEvent.kind == "document.update"))
        return next(iter(rows)).payload

    assert run_in_session(_event) == {"document_id": asis["id"], "fields": ["axis_plants", "axis_source"]}

    async def _stored(session: AsyncSession) -> list[int]:
        return (await session.get(Document, asis["id"])).axis_plants

    assert run_in_session(_stored) == [plant["id"]]  # 같은 값을 두 번 보내도 한 번만


@pytest.mark.usefixtures("inline_extract")
def test_mappings_report_the_asis_documents_without_a_plant(client: TestClient) -> None:
    # N7-R4: 공장을 정하지 않은 As-is 수 — 사람이 저장했거나 공장이 있으면 빠진다. 막지 않는다
    plant = _add(client, "plant", "Plant A", ["PA"]).json()
    bundle = create_bundle(client)
    first = _upload(client, bundle["id"], PLAIN_DOCX, "SYNTHETIC_a.docx", "asis")["document"]
    _upload(client, bundle["id"], build_docx(p("x")), "SYNTHETIC_b (PA).docx", "asis")
    _upload(client, bundle["id"], build_docx(p("y")), "SYNTHETIC_c.docx", "asis")

    def undecided() -> int:
        return client.get(f"/api/bundles/{bundle['id']}/mappings", headers=OWNER).json()["axis_undecided_asis"]

    assert undecided() == 2  # (PA)는 제목에서 공장이 골라져 있다
    _patch(client, first["id"], bundle["id"], {"axis_plants": []})  # 공통으로 저장
    assert undecided() == 1
    assert plant["id"]


# --- 결과 Excel (N11 연결) ---


@pytest.mark.usefixtures("inline_extract")
def test_excel_lists_plants_and_flags_asis_documents_without_a_plant(client: TestClient) -> None:
    # Documents 시트의 Plants · Instruments 칸과 남은 일 "공장을 정하지 않은 As-is" — 막지 않고, 사람이 저장하면 줄어든다
    from io import BytesIO

    from openpyxl import load_workbook

    plant_a = _add(client, "plant", "Plant A", ["PA"]).json()
    _add(client, "instrument", "Instrument X")
    bundle = create_bundle(client, output_lang="en")
    _upload(client, bundle["id"], synthetic_tobe.build_tobe_sop(), synthetic_tobe.TOBE_SOP_FILE_NAME, "tobe")
    tagged = _upload(client, bundle["id"], PLAIN_DOCX, "SYNTHETIC_SOP-QA-0103 Balance check (PA) v1.0.docx", "asis")["document"]
    _upload(client, bundle["id"], build_docx(p("x")), "SYNTHETIC_SOP-QA-0104 Cleaning v1.0.docx", "asis")

    def preview_item() -> dict:
        preview = client.get(f"/api/bundles/{bundle['id']}/export/preview", headers=OWNER).json()
        return next(item for item in preview["unresolved"] if item["key"] == "undecidedPlants")

    assert (preview_item()["count"], preview_item()["notice"]) == (1, False)  # (PA)는 제목에서 골라졌고 둘째만 정하지 않았다
    _patch(client, tagged["id"], bundle["id"], {"axis_plants": [plant_a["id"]]})
    sheet = load_workbook(BytesIO(client.get(f"/api/bundles/{bundle['id']}/export.xlsx", headers=OWNER).content))["Documents"]
    rows = {(row[0].value, row[1].value): (row[7].value, row[8].value) for row in sheet.iter_rows(min_row=2)}

    assert rows[("To-be", "SOP-QA-0101")] == ("Plant A", "Instrument X")
    assert rows[("As-is", "SOP-QA-0103")] == ("Plant A", None)
    assert rows[("As-is", "SOP-QA-0104")] == (None, None)
    assert client.get(f"/api/bundles/{bundle['id']}/export.xlsx", headers=OWNER).status_code == 200


# --- 검토 반영 ---


def test_names_and_aliases_that_fold_to_the_same_text_are_refused(client: TestClient) -> None:
    first = _add(client, "plant", "Plant A", ["PA"]).json()

    same_name = _add(client, "plant", "Plant-A")
    alias_vs_name = _add(client, "plant", "Site 9", ["plant_a"])
    alias_vs_alias = _add(client, "plant", "Site 9", ["pA"])
    other_kind = _add(client, "instrument", "Plant-A")
    clash_on_edit = _add(client, "plant", "Plant B").json()
    edited = client.patch(f"/api/admin/axis-values/{clash_on_edit['id']}", json={"aliases": ["pa"]}, headers=EDITOR)

    assert [r.status_code for r in (same_name, alias_vs_name, alias_vs_alias)] == [409] * 3
    assert same_name.json()["detail"] == {"code": "axis_value_exists", "value_id": first["id"]}
    assert other_kind.status_code == 201
    assert (edited.status_code, edited.json()["detail"]["code"]) == (409, "axis_value_exists")


def test_a_unique_violation_from_a_concurrent_create_is_a_409(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.sop import axis

    _add(client, "plant", "Plant A")

    async def skip_check(*_: object, **__: object) -> None:
        return None

    monkeypatch.setattr(axis, "_ensure_names_free", skip_check)  # 검사를 지나친 동시 요청처럼

    response = _add(client, "plant", "Plant A")

    assert (response.status_code, response.json()["detail"]["code"]) == (409, "axis_value_exists")


def test_the_cell_prefilter_is_a_superset_of_the_python_judgment() -> None:
    # 구분 글자가 다른 `Model-Name` 칸도 읽힌다 — SQL 거름은 글조각만 보고 판정은 `_read_tables` 하나
    equipment = _cells(("Manufacturer", "Model-Name"), ("Maker X", "Instrument X"))
    dotted = _cells(("Manufacturer", "Model.Name"), ("Maker X", "Instrument X"), table=2)

    assert compute_tobe_axis(equipment, "", PLANTS, INSTRUMENTS).instruments == [10]
    assert compute_tobe_axis(dotted, "", PLANTS, INSTRUMENTS).instruments == [10]


@pytest.mark.usefixtures("inline_extract")
def test_a_model_name_with_a_separator_is_loaded_from_the_database_too(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.sop.axis import load_table_cells

    bundle = create_bundle(client)
    docx = build_docx(p("x") + tbl([["Manufacturer", "Model-Name"], ["Maker X", "Instrument X"]]))
    document = _upload(client, bundle["id"], docx, "SYNTHETIC_t.docx", "tobe")["document"]

    cells = run_in_session(lambda session: load_table_cells(session, document["id"]))

    assert {cell.text for cell in cells} >= {"Model-Name", "Instrument X"}


@pytest.mark.usefixtures("inline_extract")
def test_a_list_refresh_never_overwrites_a_document_a_person_saved_meanwhile(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy import update

    from app.db import SessionLocal
    from app.sop import axis

    _add(client, "plant", "Plant B")
    bundle = create_bundle(client)
    wi = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME, "tobe")["document"]
    real_read = axis.read_tobe_axis

    async def read_then_a_person_saves(session: AsyncSession, document: Document, values: object = None) -> AxisRead:
        read = await real_read(session, document, values)
        async with SessionLocal() as other:  # 읽은 뒤 쓰기 전에 사람이 저장한다
            await other.execute(update(Document).where(Document.id == document.id).values(axis_plants=[], axis_source="human"))
            await other.commit()
        return read

    monkeypatch.setattr(axis, "read_tobe_axis", read_then_a_person_saves)

    changed = run_in_session(axis.refresh_tobe_axes)  # Plant A를 목록에 더한 것처럼 값이 바뀌어 읽힌 결과가 다르다
    after = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"][0]

    assert wi["axis"]["raw"] == "Plant A"
    assert changed == 0 or after["axis"]["source"] == "human"
    assert (after["axis"]["source"], after["axis"]["plants"]) == ("human", [])
