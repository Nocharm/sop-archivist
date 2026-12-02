"""Excel 내보내기와 미리보기 — 시트·머리·요약, 함께 쓰는 칸의 되풀이·흐림, Graphite 테두리, 제어 문자·수식 글, 긴 글 이어짐,
흐름도 그림, 파일 이름, 미리보기와 파일의 같은 칸 글, 작업 기록, 실패 응답.

합성 옛 문서 하나(To-Be는 SOP 하나)로 묶음을 만들고, 내보낸 파일을 openpyxl로 다시 읽어 칸을 단언한다.
"""

import json
import re
import zipfile
from datetime import UTC, datetime
from io import BytesIO
from math import floor
from types import SimpleNamespace
from typing import NamedTuple
from urllib.parse import quote, unquote

import httpx2
import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import Cell
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import KST
from app.sop import sheet_model
from app.sop.excel_export import (
    CELL_TEXT_LIMIT,
    build_export_file_name,
    split_cell_text,
    write_text_cell,
)
from app.sop.flow_image import KIND_COLORS, MAX_COLUMN_NODES, _limit_nodes, draw_flow_png
from app.sop.models import Bundle, BundleEvent, SourceBlock, TargetSentence, Unit
from app.sop.output_labels import STEP_NOTE_TEMPLATE
from app.sop.outputs import ARow, DestStep, FlowGraph, FlowNode, LocationOut, build_output_a
from app.sop.snapshot import BundleSnapshot, load_bundle_snapshot
from app.sop.sheet_model import (
    R_COLUMN_KEYS,
    R_HEADERS,
    R_PREVIEW_WIDTHS,
    SHEET_RESTRUCTURING,
    SHEET_TRACKING,
    T_COLUMN_KEYS,
    T_HEADERS,
    format_rate,
    get_sheet_names,
)
from app.timing_log import TIMING_LOGGER, TimingFormatter
from tests.access_helpers import run_in_session, update_row
from tests.ai_fixtures import make_match_bundle, read_rows
from tests.docx_factory import build_docx, p, tbl
from tests.sop_helpers import (
    AUTHOR,
    OUTSIDER,
    REVIEWER,
    assign_as_is,
    create_bundle,
    find_unit,
    get_group_by_unit,
    get_view,
    put_tobe,
    save_group,
    set_members,
    upload,
)
from tests.test_sop_outputs import (
    DUPLICATE,
    DUPLICATE_REASON,
    FIGURE_CAPTION,
    FIGURE_CAPTION_OUT,
    MERGE_1,
    MERGE_2,
    MERGED,
    RECORDS_EN,
    SPLIT_SOURCE,
    TABLE_CAPTION,
    TABLE_CAPTION_EN_OUT,
    TABLE_CAPTION_OUT,
    WRITTEN_CAPTION_OUT,
    _add_en_table_caption,
    _get_output,
    _items_in,
    _order_body,
    _put_order,
    _setup_captions,
)
from tests.test_sop_outputs import _setup as _setup_outputs_bundle
from tests.test_table_link import link_whole_table

pytestmark = pytest.mark.usefixtures("clean_sop", "legacy_split_rule")

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
OLD_NAME = "SYNTHETIC_OLD-1_Excel.docx"
TOBE_DOCS = [{"code": "SOP-NEW", "title": "Synthetic SOP", "doc_type": "sop", "parent_code": None}]
FAINT = "FF9AA0A6"

KEEP = "합성 장비를 켠다."
DROP = "합성 메모는 지운다."
OPEN = "합성 시료를 넣는다."
DROP_REASON = "Synthetic: obsolete note"
HOLD_DROP = "합성 삭제 보류 메모."
PAIR_KO = "합성 결과를 적는다."
PAIR_EN = "Record the synthetic result."
PAIR_REASON = "Synthetic: one meaning in two languages"


class Fixture(NamedTuple):
    bundle_id: int
    sop_id: int
    doc_id: int
    view: dict


def _setup(
    client: TestClient,
    paragraphs: list[str],
    *,
    title: str = "Excel Bundle",
    assign: bool = True,
    body_xml: str | None = None,
    na_slots: list[dict] | None = None,
) -> Fixture:
    """To-Be(SOP 하나) + 합성 옛 문서 하나 — assign이면 문단마다 SOP '책임' 칸으로 원문 그대로 확정한다.

    body_xml을 주면 문단 대신 그 본문(표 포함)을 올린다.
    """
    bundle_id = create_bundle(client, title=title, is_synthetic=True)["id"]
    assert set_members(client, bundle_id, [("qa.member", "author"), ("qa.lead", "reviewer")]).status_code == 200
    response = put_tobe(client, bundle_id, TOBE_DOCS, na_slots=na_slots or [])
    assert response.status_code == 200, response.text
    sop_id = response.json()["docs"][0]["id"]
    body = build_docx(body_xml if body_xml is not None else "".join(p(text) for text in paragraphs))
    uploaded = upload(client, bundle_id, body, OLD_NAME)
    assert uploaded.status_code == 201 and uploaded.json()["status"] == "ready", uploaded.text
    doc_id = uploaded.json()["id"]
    view = get_view(client, bundle_id, doc_id)
    if assign:
        for unit in view["units"]:
            assign_as_is(client, bundle_id, unit, sop_id, slot_key="responsibilities")
    return Fixture(bundle_id, sop_id, doc_id, view)


def _setup_pair(client: TestClient, ko: str, en: str, reason: str = PAIR_REASON) -> tuple[Fixture, list[dict]]:
    """한 문단·영 문단을 사람이 짝으로 잇고 둘 다 SOP '책임' 칸에 원문 그대로 reason과 함께 확정한 묶음 — Restructuring에서 한 행이다."""
    fx = _setup(client, [ko, en], assign=False)
    units = [find_unit(fx.view, ko), find_unit(fx.view, en)]
    paired = client.post(
        f"/api/bundles/{fx.bundle_id}/documents/{fx.doc_id}/pairs",
        json={"revision": fx.view["document"]["revision"], "unit_ids": [unit["id"] for unit in units]}, headers=AUTHOR,
    )
    assert paired.status_code == 201, paired.text
    for unit in units:
        group = get_group_by_unit(client, fx.bundle_id, unit["id"])
        entry = next(member for member in group["units"] if member["unit_id"] == unit["id"])
        saved = save_group(client, fx.bundle_id, {
            "action": "confirm",
            "units": [{
                "unit_id": unit["id"], "revision": entry["decision"]["revision"], "disposition": "assigned",
                "reason": reason,
            }],
            "targets": [{
                "key": "t", "target_doc_id": fx.sop_id, "slot_key": "responsibilities", "source_unit_ids": [unit["id"]],
            }],
        })
        assert saved.status_code == 200, saved.text
    return fx, units


def _export(client: TestClient, bundle_id: int, headers: dict[str, str] = AUTHOR) -> httpx2.Response:
    response = client.get(f"/api/bundles/{bundle_id}/export.xlsx", headers=headers)
    assert response.status_code == 200, response.text
    return response


def _load(client: TestClient, bundle_id: int) -> Workbook:
    return load_workbook(BytesIO(_export(client, bundle_id).content))


def _get_preview(client: TestClient, bundle_id: int, headers: dict[str, str] = AUTHOR) -> dict:
    response = client.get(f"/api/bundles/{bundle_id}/export/preview", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _load_events(bundle_id: int, action: str) -> list[tuple[str, str, list, str]]:
    async def _load(session: AsyncSession) -> list[tuple[str, str, list, str]]:
        rows = await session.execute(
            select(BundleEvent.actor, BundleEvent.target_type, BundleEvent.target_ids, BundleEvent.reason)
            .where(BundleEvent.bundle_id == bundle_id, BundleEvent.action == action)
            .order_by(BundleEvent.id)
        )
        return [tuple(row) for row in rows]

    return run_in_session(_load)


def _inject_text(unit_id: int, block_id: int, old: str, new: str) -> None:
    """DB의 단위·블록 글자에서 old를 new로 바꾼다 — 추출기는 XML에 못 쓰는 제어 문자를 만들지 못해 직접 심는다."""

    async def _update(session: AsyncSession) -> None:
        unit, block = await session.get(Unit, unit_id), await session.get(SourceBlock, block_id)
        assert unit is not None and block is not None
        unit.text, block.text = unit.text.replace(old, new), block.text.replace(old, new)
        await session.commit()

    run_in_session(_update)


def _load_unit_text(unit_id: int) -> str:
    async def _load(session: AsyncSession) -> str:
        unit = await session.get(Unit, unit_id)
        assert unit is not None
        return unit.text

    return run_in_session(_load)


def _find_column(sheet: Worksheet, header: str, header_row: int = 2) -> int:
    return next(cell.column for cell in sheet[header_row] if cell.value == header)


def _find_file_rows(sheet: Worksheet, tracking: Worksheet, display_id: str) -> list[tuple[Cell, ...]]:
    """sheet(Restructuring 또는 Tracking)에서 그 단위의 줄들 — Tracking의 Unit ID 칸으로 찾는다(두 시트는 같은 줄이 같은 행이다)."""
    column = T_COLUMN_KEYS.index("unit_id")
    return [
        sheet[row[0].row] for row in tracking.iter_rows(min_row=3) if display_id in str(row[column].value or "").split("\n")
    ]


def _is_faint(cell: Cell) -> bool:
    return cell.font.color is not None and cell.font.color.rgb == FAINT


def _read_text(value: object) -> str:
    """xlsx 칸 값을 미리보기 칸 글로 — 빈 칸은 "", 숫자 칸은 그 숫자 글."""
    if value is None:
        return ""
    return value if isinstance(value, str) else str(value)


def _bulk(client: TestClient, bundle_id: int, action: str, unit: dict, reason: str, **fields: str) -> None:
    body = {"action": action, "reason": reason, "units": [{"unit_id": unit["id"], "revision": 1}], **fields}
    response = client.post(f"/api/bundles/{bundle_id}/decisions/bulk", json=body, headers=AUTHOR)
    assert response.status_code == 200, response.text


# ── 시트·머리·요약 ───────────────────────────────────────────────────────────


def test_workbook_sheets_and_headers(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    fx = _setup(client, [KEEP, DROP, OPEN, "Synthetic English line."], title="QC Bundle", assign=False)
    keep, drop = find_unit(fx.view, KEEP), find_unit(fx.view, DROP)
    assign_as_is(client, fx.bundle_id, keep, fx.sop_id, slot_key="responsibilities")
    _bulk(client, fx.bundle_id, "delete", drop, DROP_REASON)

    wb = _load(client, fx.bundle_id)
    assert wb.sheetnames == ["Restructuring", "Tracking", "B Flow", "Info", "Documents"]
    sheet_a, tracking = wb["Restructuring"], wb["Tracking"]
    assert sheet_a["A1"].value == tracking["A1"].value == "Status: In progress"
    assert [cell.value for cell in sheet_a[2]] == list(R_HEADERS)
    assert [cell.value for cell in tracking[2]] == list(T_HEADERS)
    assert sheet_a.freeze_panes == "A3" and sheet_a.auto_filter.ref.startswith("A2:I")
    assert tracking.freeze_panes == "A3" and tracking.auto_filter.ref.startswith("A2:I")
    lines = _read_lines(client, fx.bundle_id)
    ((kept, kept_tracking),) = _find_lines(lines, keep["display_id"])
    assert (kept_tracking["row"], kept["sop_no"], kept["description"]) == (1, "OLD-1", KEEP)
    assert (kept["doc_no"], kept["title"], kept["to_step_no"]) == ("SOP-NEW", "Synthetic SOP", "4")
    assert (kept["change"], kept_tracking["status"]) == ("=", "Confirmed")
    ((dropped, dropped_tracking),) = _find_lines(lines, drop["display_id"])
    assert (dropped["doc_no"], dropped["change"], dropped["justification"]) == (None, "Deleted", DROP_REASON)
    assert dropped_tracking["status"] == "Confirmed"
    assert len(lines) == 4  # 결과물 A가 한 벌이라 영어 문장도 같은 시트에 있다

    summary = client.get(f"/api/bundles/{fx.bundle_id}/summary", headers=AUTHOR).json()
    sheet_b = wb["B Flow"]
    assert sheet_b["A1"].value == "Status: In progress"
    labels = {row[0].value: row[1].value for row in sheet_b.iter_rows(min_row=3, max_row=14) if row[0].value}
    names = (
        "Old rows", "Assigned", "No destination", "Duplicate assignments", "Deleted", "Moved", "New", "Translated",
        "Single language",
    )
    keys = (
        "old_rows", "assigned", "no_destination", "duplicate", "deleted", "moved", "new", "translated", "single_language",
    )
    assert [labels[name] for name in names] == [summary[key] for key in keys]
    assert labels["Confirmed rate"] == format_rate(summary["confirmed_rate"])
    header_row = next(row for row in sheet_b.iter_rows() if row[0].value == "Old document")
    assert [cell.value for cell in header_row[:2]] == ["Old document", "Rows"]
    body = sheet_b.iter_rows(min_row=header_row[0].row + 1)
    flow = next(row for row in body if str(row[0].value).startswith("OLD-1"))
    counts = {header.value: cell.value for header, cell in zip(header_row[2:], flow[2:], strict=False) if header.value}
    # 흐름은 한 벌의 줄로 센다 — 영어 문장도 미배정 줄 하나
    assert flow[1].value == 4
    assert counts == {"SOP-NEW Synthetic SOP": 1, "Deleted": 1, "Unassigned": 2}

    with monkeypatch.context() as shown:  # C 시트는 숨겨 두었다 — 내용은 켜고 그대로 본다
        shown.setattr(sheet_model, "SHOW_C_SHEET", True)
        sheet_c = _load(client, fx.bundle_id)["C New documents"]
    assert sheet_c["A1"].value == "Status: In progress"
    assert sheet_c.freeze_panes == "A3"
    assert [cell.value for cell in sheet_c[3]][:2] == ["SOP SOP-NEW · Synthetic SOP", None]

    info = {row[0].value: row[1].value for row in wb["Info"].iter_rows()}
    assert info["Synthetic data"] == "Yes"
    assert (info["Bundle title"], info["Status"], info["Exported by"], info["Created by"], info["Guideline version"]) == (
        "QC Bundle", "In progress", "qa.member", "qa.member", "rules v1",
    )
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}", info["Exported at (KST)"])


def test_tracking_checks_column_lists_kind_source_and_target(client: TestClient) -> None:
    source, changed = "합성 시료를 3 mL 넣는다.", "합성 시료를 5 mL 넣는다."
    fx = _setup(client, [source], assign=False)
    unit = find_unit(fx.view, source)
    group = {"key": "t", "target_doc_id": fx.sop_id, "slot_key": "responsibilities", "source_unit_ids": [unit["id"]]}
    body = {
        "action": "confirm", "units": [{"unit_id": unit["id"], "revision": 1, "disposition": "assigned"}],
        "targets": [{**group, "text": changed, "change_type": "rewritten"}],
    }
    saved = save_group(client, fx.bundle_id, body)
    assert saved.status_code == 200, saved.text

    api_rows = client.get(f"/api/bundles/{fx.bundle_id}/outputs/a", headers=AUTHOR).json()
    warnings = api_rows[0]["warnings"]
    assert warnings  # 숫자가 바뀌어 경고가 붙는다
    sheet = _load(client, fx.bundle_id)["Tracking"]  # 점검 결과는 시스템 열이라 Tracking 시트에
    assert sheet.cell(3, _find_column(sheet, "Checks")).value == "; ".join(
        f"{w['kind']}: {w['source']} → {w['target']}" for w in warnings
    )


@pytest.mark.usefixtures("c_sheet_on")
def test_sheet_c_indents_docs_slots_items_and_tails(client: TestClient) -> None:
    na_reason, moved_reason = "Synthetic: covered elsewhere", "Synthetic: owned by another SOP"
    body_xml = p(KEEP) + tbl([["항목", "값"], ["합성 값", "합성 결과"]]) + p(DROP)
    fx = _setup(
        client, [], body_xml=body_xml, assign=False,
        na_slots=[{"code": "SOP-NEW", "slot_key": "scope", "reason": na_reason}],
    )
    table = next(unit for unit in fx.view["units"] if unit["kind"] == "table")
    # 번호를 세는 절(첫 절차 6.1)에 둔다 — 1–5장의 줄은 글머리 기호가 기본이라 번호가 없다
    assign_as_is(client, fx.bundle_id, table, fx.sop_id, slot_key="procedures.p1")
    assign_as_is(client, fx.bundle_id, find_unit(fx.view, KEEP), fx.sop_id, slot_key="responsibilities")
    dropped = find_unit(fx.view, DROP)
    _bulk(client, fx.bundle_id, "move_external", dropped, moved_reason, move_target_code="SOP-OTHER-1")

    workbook = _load(client, fx.bundle_id)
    sheet = workbook["C New documents"]
    rows = [[cell.value for cell in row] for row in sheet.iter_rows(min_row=3)]
    doc, doc_col, slot_col, number_col, item_col, cell_col = "SOP SOP-NEW · Synthetic SOP", 0, 1, 2, 3, 4
    assert rows[0][doc_col] == doc
    scope = next(row for row in rows if row[slot_col] == "Scope")
    assert (scope[number_col], scope[9], scope[13]) == ("2", "N/A", na_reason)

    responsibilities = rows.index(next(row for row in rows if row[slot_col] == "Responsibilities"))
    assert rows[responsibilities][number_col] == "4"
    keep_row = rows[responsibilities + 1]
    assert (keep_row[number_col], keep_row[item_col], keep_row[10]) == ("•", KEEP, "← OLD-1")  # 4장의 줄은 글머리 기호

    # 표 줄은 [Table] 대신 확정한 캡션 글(확정하며 써 넣은 캡션), 그 아래 캡션 줄이 칸 줄보다 먼저
    table_row = rows.index(next(row for row in rows if row[item_col] == WRITTEN_CAPTION_OUT))
    assert rows[table_row][number_col] == "6.1.1"
    assert (rows[table_row + 1][cell_col], rows[table_row + 1][5]) == (WRITTEN_CAPTION_OUT, "Caption")
    cells = rows[table_row + 2 : table_row + 6]
    assert [(row[cell_col], row[5]) for row in cells] == [
        ("항목", "R 1 C 1"), ("값", "R 1 C 2"), ("합성 값", "R 2 C 1"), ("합성 결과", "R 2 C 2"),
    ]
    assert all(row[item_col] is None for row in cells)  # 칸 문장은 항목보다 한 단계 더 들여쓴 열에 있다
    assert all(row[number_col] is None for row in cells)  # 표 칸은 표의 번호라 표 줄에만 적는다

    tail = rows.index(next(row for row in rows if row[doc_col] == "Moved to another document"))
    assert rows[tail + 1][item_col] == DROP
    moved_row = rows[tail + 1]
    assert (moved_row[6], moved_row[12], moved_row[13]) == (dropped["display_id"], "SOP-OTHER-1", moved_reason)

    # Restructuring의 To-be Step No.는 결과물 A 응답의 dest_number와 같은 값이다(앱에서 엮는 문서)
    (keep_a,) = _find_file_rows(workbook["Restructuring"], workbook["Tracking"], find_unit(fx.view, KEEP)["display_id"])
    assert keep_a[R_COLUMN_KEYS.index("to_step_no")].value == "4"  # 글머리 기호 줄의 번호는 그 절의 번호


@pytest.mark.usefixtures("c_sheet_on")
def test_sheet_c_writes_the_bullet_level_symbol_and_indents_the_item_cell(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)
    sop = _get_output(client, fx.bundle_id, "outputs/c")["docs"][0]
    _, second = (item["target_id"] for item in _items_in(sop, "general_requirements.work"))
    # 9는 저장은 되지만 읽을 때 앞 글머리 기호 줄 + 1(= 1)로 눌러 읽는다
    body = _order_body(client, fx, 0, fx.sop_id, {second: {"indent_level": 9}})
    assert _put_order(client, fx.bundle_id, body).status_code == 200

    sheet = _load(client, fx.bundle_id)["C New documents"]
    number_col, item_col = 3, 4
    lines = {
        row[item_col - 1].value: (row[number_col - 1].value, row[item_col - 1].alignment.indent)
        for row in sheet.iter_rows(min_row=3)
        if row[item_col - 1].value in (MERGED, RECORDS_EN)
    }
    assert lines == {MERGED: ("•", 0), RECORDS_EN: ("○", 1)}
    # 미리보기도 같은 단계를 싣는다
    c_rows = next(s for s in _get_preview(client, fx.bundle_id)["sheets"] if s["name"] == "C New documents")["rows"]
    assert {r["cells"][item_col - 1]["text"]: r["cells"][item_col - 1]["indent"] for r in c_rows if r["cells"][item_col - 1]["text"] in (MERGED, RECORDS_EN)} == {MERGED: 0, RECORDS_EN: 1}


@pytest.mark.usefixtures("c_sheet_on")
def test_sheet_c_lists_child_wis_under_the_work_instructions_section(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)  # SOP-NEW 아래 WI-01이 있고, 7장은 N/A다
    slot_col, number_col, item_col = 1, 2, 3

    def read_section() -> tuple[list[list[object]], int]:
        rows = [[cell.value for cell in row] for row in _load(client, fx.bundle_id)["C New documents"].iter_rows(min_row=3)]
        return rows, rows.index(next(row for row in rows if row[slot_col] == "Document Relationships › Work Instructions"))

    # 7장의 N/A가 7.2를 덮는 동안에는 WI 줄이 없다 — 다음 줄이 곧 7.3 절이다
    rows, section = read_section()
    assert (rows[section][number_col], rows[section + 1][item_col], rows[section + 1][number_col]) == ("7.2", None, "7.3")

    sop_id = next(doc["id"] for doc in client.get(f"/api/bundles/{fx.bundle_id}/tobe", headers=AUTHOR).json()["docs"] if doc["doc_type"] == "sop")
    restored = client.delete(f"/api/bundles/{fx.bundle_id}/tobe/docs/{sop_id}/na/document_relationships", headers=AUTHOR)
    assert restored.status_code == 200, restored.text

    # N/A를 되돌리면 자동 목록 절(7.2)이 앱이 채운 자식 WI를 항목 칸에 싣는다(번호·출처 없이)
    rows, section = read_section()
    assert (rows[section][number_col], rows[section + 1][item_col], rows[section + 1][number_col]) == (
        "7.2", "WI-01 · Synthetic WI", None,
    )


@pytest.mark.usefixtures("c_sheet_on")
def test_excel_c_writes_caption_text_not_marker(client: TestClient) -> None:
    fx = _setup_captions(client)
    sop = client.get(f"/api/bundles/{fx.bundle_id}/outputs/c", headers=AUTHOR).json()["docs"][0]
    table_id = next(item for s in sop["sections"] for item in s["items"] if item["kind"] == "table")["target_id"]
    _add_en_table_caption(fx, table_id)  # 영어 캡션은 AI 글만 — 표 줄 항목 칸에는 들지 않는다

    rows = [[cell.value for cell in row] for row in _load(client, fx.bundle_id)["C New documents"].iter_rows(min_row=3)]

    item_col, cell_col, position_col, ai_col, status_col = 3, 4, 5, 7, 9
    assert not [row for row in rows if row[item_col] in ("[Table]", "[Figure]")]
    table_row = rows.index(next(row for row in rows if row[item_col] == TABLE_CAPTION_OUT))
    # 캡션 줄은 칸 줄처럼 제 확정 글·AI 글·상태를 싣고 칸 줄 앞에 온다
    captions = rows[table_row + 1 : table_row + 3]
    assert [(row[cell_col], row[position_col], row[ai_col], row[status_col]) for row in captions] == [
        (TABLE_CAPTION_OUT, "Caption", None, "Confirmed"), (None, "Caption", TABLE_CAPTION_EN_OUT, "AI suggested"),
    ]
    assert [row[cell_col] for row in rows[table_row + 3 : table_row + 12]] == [
        "항목", "값", "단위", "온도", "25", "℃", "압력", "1", "bar",
    ]
    figure_row = table_row + 12
    assert rows[figure_row][item_col] == FIGURE_CAPTION_OUT
    assert (rows[figure_row + 1][cell_col], rows[figure_row + 1][position_col]) == (FIGURE_CAPTION_OUT, "Caption")


@pytest.mark.usefixtures("c_sheet_on")
def test_excel_c_uses_renumbered_caption(client: TestClient) -> None:
    """원문 표 3·그림 2가 새 문서의 첫 표·첫 그림 — C는 다시 매긴 캡션, A의 옛 문서 칸은 원문 번호 그대로."""
    fx = _setup_captions(client)

    workbook = _load(client, fx.bundle_id)

    rows = [[cell.value for cell in row] for row in workbook["C New documents"].iter_rows(min_row=3)]
    item_col, cell_col, position_col = 3, 4, 5
    table_row = rows.index(next(row for row in rows if row[item_col] == "표 1. 운전 조건"))
    assert (rows[table_row + 1][cell_col], rows[table_row + 1][position_col]) == ("표 1. 운전 조건", "Caption")
    assert any(row[item_col] == "그림 1. 로터 장착 위치" for row in rows)
    assert not any(TABLE_CAPTION in (row[item_col], row[cell_col]) for row in rows)
    sheet_a = workbook["Restructuring"]
    texts = {_read_text(cell.value) for row in sheet_a.iter_rows(min_row=3) for cell in row if cell.value}
    assert TABLE_CAPTION in texts and "표 1. 운전 조건" not in texts  # 첫 시트에는 새 문장 글 칸이 없다 — 옛 캡션만 원문 번호 그대로


# ── 함께 쓰는 칸·테두리·확정률 ───────────────────────────────────────────────


def test_shared_cells_repeat_and_fade_from_the_second_line(client: TestClient) -> None:
    # 중복 배정 묶음 — 한 옛 줄이 새 문서 둘로 가 To-be 행이 둘이다. 둘째 행은 As-is와 Justification을 되풀이하되 흐리게,
    # 보낸 새 문서가 달라 Doc No. · Title · To-be Step No. · Change summary는 제 값 그대로다
    outputs = _setup_outputs_bundle(client)
    duplicate_id = find_unit(outputs.old1, DUPLICATE)["display_id"]
    workbook = _load(client, outputs.bundle_id)
    first, second = _find_file_rows(workbook["Restructuring"], workbook["Tracking"], duplicate_id)
    column = {key: index for index, key in enumerate(R_COLUMN_KEYS)}

    assert [line[column["doc_no"]].value for line in (first, second)] == ["SOP-NEW", "WI-01"]
    for key in ("sop_no", "step_no", "description", "justification"):
        assert first[column[key]].value == second[column[key]].value and first[column[key]].value not in (None, ""), key
    assert second[column["justification"]].value == DUPLICATE_REASON
    assert {key: _is_faint(second[index]) for key, index in column.items() if second[index].value} == {
        "sop_no": True, "step_no": True, "description": True, "doc_no": False, "title": False, "to_step_no": False,
        "change": False, "justification": True,
    }
    assert not any(_is_faint(cell) for cell in first)
    # Tracking도 같은 줄 — Row · Unit ID · Location · Group ID는 되풀이라 흐리고 Status는 줄마다 제 값이다
    first, second = _find_file_rows(workbook["Tracking"], workbook["Tracking"], duplicate_id)
    column = {key: index for index, key in enumerate(T_COLUMN_KEYS)}
    assert first[column["row"]].value == second[column["row"]].value
    assert {key: _is_faint(second[column[key]]) for key in ("row", "unit_id", "location", "status", "group_id")} == {
        "row": True, "unit_id": True, "location": True, "status": False, "group_id": True,
    }


def test_graphite_borders(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)
    workbook = _load(client, fx.bundle_id)
    duplicate_id = find_unit(fx.old1, DUPLICATE)["display_id"]

    for name in ("Restructuring", "Tracking"):
        sheet = workbook[name]
        for cell in sheet[2]:
            assert (cell.fill.fill_type, cell.fill.fgColor.rgb) == ("solid", "FF2B2F36")
            assert (cell.font.b, cell.font.color.rgb) == (True, "FFFFFFFF")
            assert (cell.border.bottom.style, cell.border.bottom.color.rgb) == ("thick", "FF202124")
        first, second = _find_file_rows(sheet, workbook["Tracking"], duplicate_id)  # 묶음의 첫 줄과 그 안의 둘째 줄
        assert {(cell.border.top.style, cell.border.top.color.rgb) for cell in first} == {("medium", "FF5F6368")}, name
        assert {(cell.border.top.style, cell.border.top.color.rgb) for cell in second} == {("thin", "FF9AA0A6")}, name
        assert {cell.fill.fill_type for cell in (*first, *second)} == {None}  # 묶음 줄에는 바탕색이 없다


def test_confirmed_rate_is_percent_text(client: TestClient) -> None:
    fx = _setup(client, [KEEP, DROP, OPEN], assign=False)
    assign_as_is(client, fx.bundle_id, find_unit(fx.view, KEEP), fx.sop_id, slot_key="responsibilities")
    rate = client.get(f"/api/bundles/{fx.bundle_id}/summary", headers=AUTHOR).json()["confirmed_rate"]

    sheet_b = _load(client, fx.bundle_id)["B Flow"]
    (row,) = [row for row in sheet_b.iter_rows() if row[0].value == "Confirmed rate"]

    assert (row[1].value, row[1].data_type) == (f"{floor(rate * 100 + 0.5)}%", "s")
    assert row[1].value == "33%"
    assert [format_rate(value) for value in (0.0, 0.28, 2 / 7, 1.0)] == ["0%", "28%", "29%", "100%"]


def test_workbook_hides_the_c_sheet_by_default(client: TestClient) -> None:
    fx = _setup(client, [KEEP])

    names = _load(client, fx.bundle_id).sheetnames

    assert "C New documents" not in names
    assert [sheet["name"] for sheet in _get_preview(client, fx.bundle_id)["sheets"]] == names


# ── 미리보기 ─────────────────────────────────────────────────────────────────


def test_preview_matches_the_file(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)  # 나눔·합침·중복 배정·표·그림·입구 2·번역 줄이 모두 있는 묶음
    preview = _get_preview(client, fx.bundle_id)
    wb = _load(client, fx.bundle_id)

    assert [sheet["name"] for sheet in preview["sheets"]] == list(get_sheet_names()) == wb.sheetnames
    for sheet in preview["sheets"]:
        ws = wb[sheet["name"]]
        texts = [[cell["text"] for cell in row["cells"]] for row in sheet["rows"]]
        file_texts = [[_read_text(cell.value) for cell in row] for row in ws.iter_rows(max_col=len(sheet["widths"]))]
        assert texts == file_texts[: len(sheet["rows"])], sheet["name"]
        assert not sheet["truncated"] and sheet["total_rows"] == len(sheet["rows"])
        # 흐림·기울임·머리 모양·접기도 모델 값 그대로 쓴다 — 쓰는 쪽이 따로 판정하지 않는다
        for row_no, row in enumerate(sheet["rows"], start=1):
            for col_no, cell in enumerate(row["cells"], start=1):
                written = ws.cell(row_no, col_no)
                assert (written.fill.fill_type == "solid") == cell["head"], (sheet["name"], row_no, col_no)
                if cell["text"]:
                    assert (_is_faint(written), bool(written.font.i)) == (cell["faint"], cell["italic"])
                    assert bool(written.alignment.wrap_text) == row["wrap"], (sheet["name"], row_no, col_no)
                    assert (written.alignment.indent or 0) == cell["indent"], (sheet["name"], row_no, col_no)
    (b,) = [sheet for sheet in preview["sheets"] if sheet["name"] == "B Flow"]
    assert b["image_png"] and b["image_row"] == len(b["rows"]) + 2
    # B의 두 칸짜리 Item·Value 머리는 뒤 채움 칸에 머리 모양이 없고, 상태·plain 줄은 접지 않는다
    (item_value,) = [row for row in b["rows"] if row["cells"][0]["text"] == "Item"]
    assert len(b["widths"]) > 2
    assert [cell["head"] for cell in item_value["cells"]] == [True, True] + [False] * (len(b["widths"]) - 2)
    assert wb["B Flow"].cell(b["rows"].index(item_value) + 1, 3).fill.fill_type is None
    assert {row["kind"]: row["wrap"] for row in b["rows"]} == {"status": False, "header": True, "plain": False}
    assert not wb["B Flow"]["A1"].alignment.wrap_text
    assert {sheet["name"]: sheet["filter_columns"] for sheet in preview["sheets"]} == {
        "Restructuring": 9, "Tracking": 9, "B Flow": 0, "Info": 0, "Documents": 0,
    }


def test_continued_rows_stay_in_their_group(client: TestClient) -> None:
    long_ko = "가" * 40_000
    fx, (ko, en) = _setup_pair(client, long_ko, PAIR_EN)
    preview = _get_preview(client, fx.bundle_id)
    a, tracking = preview["sheets"][:2]
    step_col, description_col = R_COLUMN_KEYS.index("step_no"), R_COLUMN_KEYS.index("description")
    unit_id_col, row_col = T_COLUMN_KEYS.index("unit_id"), T_COLUMN_KEYS.index("row")

    # 짝은 한 행(영어 위 한글) — 글이 칸 한계를 넘어 이어진 줄 하나가 붙는다. 두 시트가 같은 자리에서 나뉜다
    assert [row["kind"] for row in a["rows"][2:]] == [row["kind"] for row in tracking["rows"][2:]] == ["group_start", "in_group"]
    group, tracked = a["rows"][2:], tracking["rows"][2:]
    assert [row["cells"][unit_id_col]["text"] for row in tracked] == [f"{en['display_id']}\n{ko['display_id']}", "(continued)"]
    assert [row["cells"][step_col]["text"] for row in group] == ["", "(continued)"]
    # 이어짐 줄도 함께 쓰는 칸을 되풀이해 흐림 판정이 끊기지 않는다
    assert [row["cells"][row_col]["faint"] for row in tracked] == [False, True]
    assert [row["cells"][0]["faint"] for row in group] == [False, True]
    assert "".join(row["cells"][description_col]["text"] for row in group) == f"{PAIR_EN}\n{long_ko}"

    workbook = _load(client, fx.bundle_id)
    assert workbook["Restructuring"].max_row == workbook["Tracking"].max_row == len(a["rows"])
    continued = workbook["Tracking"][4]  # 미리보기 줄 index는 0부터, 시트 줄은 1부터
    assert continued[unit_id_col].value == "(continued)"
    assert {cell.border.top.style for cell in continued} == {"thin"}


def test_preview_caps_rows_per_sheet(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    fx = _setup(client, [KEEP, DROP, OPEN])
    monkeypatch.setattr(sheet_model, "MAX_PREVIEW_ROWS", 3)

    a = _get_preview(client, fx.bundle_id)["sheets"][0]

    assert (len(a["rows"]), a["truncated"], a["total_rows"] > 3) == (3, True, True)
    assert _load(client, fx.bundle_id)["Restructuring"].max_row == a["total_rows"]  # 파일에는 전체


@pytest.mark.usefixtures("c_sheet_on")
def test_preview_of_an_empty_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client, is_synthetic=True)["id"]

    preview = _get_preview(client, bundle_id)

    sheets = {sheet["name"]: sheet for sheet in preview["sheets"]}
    assert list(sheets) == list(get_sheet_names())
    assert [row["kind"] for row in sheets["Restructuring"]["rows"]] == ["status", "header"]
    assert [row["kind"] for row in sheets["Tracking"]["rows"]] == ["status", "header"]
    assert [row["kind"] for row in sheets["C New documents"]["rows"]] == ["status", "header"]
    summary = {row["cells"][0]["text"]: row["cells"][1]["text"] for row in sheets["B Flow"]["rows"]}
    assert (summary["Old rows"], summary["Confirmed rate"]) == ("0", "0%")
    assert preview["file_name"].startswith(f"BND-{bundle_id:04d}_")
    assert _load(client, bundle_id).sheetnames == list(get_sheet_names())


@pytest.mark.usefixtures("c_sheet_on")
def test_preview_a_carries_fit_widths_bands_and_column_keys(client: TestClient) -> None:
    fx = _setup(client, [KEEP])

    a, tracking, *others = _get_preview(client, fx.bundle_id)["sheets"]

    assert a["fit_widths"] == list(R_PREVIEW_WIDTHS) and len(a["fit_widths"]) == len(R_HEADERS) == len(a["widths"])
    assert a["bands"] == [{"label": "As-is", "span": 4, "tone": "asis"}, {"label": "To-be", "span": 5, "tone": "tobe"}]
    assert sum(band["span"] for band in a["bands"]) == len(R_HEADERS)
    assert a["column_keys"] == list(R_COLUMN_KEYS) and len(a["column_keys"]) == len(R_HEADERS)
    # 띠가 가르는 자리와 열의 뜻이 머리 글과 맞는다 — 두 "Step No."는 As-is 쪽이 step_no, To-be 쪽이 to_step_no
    keys = list(zip(a["column_keys"], R_HEADERS, strict=True))
    assert (keys[2], keys[3], keys[4], keys[6]) == (
        ("step_no", "Step No."), ("description", "Simple Description"), ("doc_no", "Doc No."), ("to_step_no", "Step No."),
    )
    # Tracking은 열의 뜻만 싣고(접힌 줄 · 칩 자리), 다른 시트는 widths를 비율로 쓴다
    assert (tracking["fit_widths"], tracking["bands"], tracking["column_keys"]) == (None, [], list(T_COLUMN_KEYS))
    assert dict(zip(T_COLUMN_KEYS, T_HEADERS, strict=True))["status"] == "Status"
    assert [(sheet["fit_widths"], sheet["bands"], sheet["column_keys"]) for sheet in others] == [(None, [], None)] * 4


def test_preview_a_rows_carry_unit_meta_tone_and_toc(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)  # 확정·미배정·보류 줄과 중복 배정·합침 묶음이 있다
    a, tracking = _get_preview(client, fx.bundle_id)["sheets"][:2]
    column = {key: index for index, key in enumerate(T_COLUMN_KEYS)}
    frozen, data = a["rows"][:2], a["rows"][2:]
    tracked = tracking["rows"][2:]

    # 상태 줄·머리 줄에는 싣지 않는다
    assert [(row["unit_id"], row["meta"], row["toc"]) for row in frozen] == [(None, None, False)] * 2
    # 화면 정보(meta)는 Restructuring 자료 줄마다 — 첫 시트에 열이 없는 상태 · 관계 묶음이 Tracking의 그 줄과 같다
    assert all(set(row["meta"]) == {"status", "group_id", "is_draft"} for row in data)
    assert {row["meta"]["status"] for row in data} == {"confirmed", "unassigned", "on_hold"}
    labels = {"confirmed": "Confirmed", "unassigned": "Unassigned", "on_hold": "On hold"}
    assert [labels[row["meta"]["status"]] for row in data] == [row["cells"][column["status"]]["text"] for row in tracked]
    assert [row["meta"]["group_id"] for row in data] == [row["cells"][column["group_id"]]["text"] or None for row in tracked]
    assert all(row["meta"] is None for row in tracked)
    # 보류한 그림 줄은 보낸 곳이 있는데 확정 전이다 — 확정 · 미배정 줄은 아니다
    assert {(row["meta"]["status"], row["meta"]["is_draft"]) for row in data} == {
        ("confirmed", False), ("unassigned", False), ("on_hold", True),
    }
    # 칩 색은 Tracking의 Status 칸에만, 상태마다 한 값 — 보류는 칩이 없다
    tones = {(row["cells"][column["status"]]["text"], row["cells"][column["status"]]["tone"]) for row in tracked}
    assert tones == {("Confirmed", "ok"), ("Unassigned", "un"), ("On hold", None)}
    assert not any(cell["tone"] for row in a["rows"] for cell in row["cells"])
    assert not any(
        cell["tone"] for row in tracking["rows"] for index, cell in enumerate(row["cells"]) if index != column["status"]
    )
    # 줄의 단위는 Tracking Unit ID 칸의 그 단위 — 두 시트의 같은 줄이 같은 단위를 싣는다
    ids = {unit["display_id"]: unit["id"] for unit in fx.old1["units"]}
    with_unit = [(row, track) for row, track in zip(data, tracked, strict=True) if track["cells"][column["unit_id"]]["text"] in ids]
    assert with_unit and all(row["unit_id"] == track["unit_id"] == ids[track["cells"][column["unit_id"]]["text"]] for row, track in with_unit)
    duplicate = [row for row in data if row["unit_id"] == find_unit(fx.old1, DUPLICATE)["id"]]
    assert len(duplicate) == 2 and len({row["meta"]["group_id"] for row in duplicate}) == 1 and duplicate[0]["meta"]["group_id"]
    assert not any(row["toc"] for row in a["rows"])  # 목차가 없는 묶음 — 목차 줄은 test_sop_toc가 본다


def _setup_strike(client: TestClient) -> tuple[Fixture, int]:
    """배정 · 확정 삭제(이어진 줄이 되는 긴 글) · 보류 · 미배정 줄 하나씩 — 취소선은 확정 삭제 줄의 Simple Description 칸만."""
    long_drop = "가" * 40_000
    fx = _setup(client, [KEEP, long_drop, HOLD_DROP, OPEN, "Synthetic English line."], assign=False)
    assign_as_is(client, fx.bundle_id, find_unit(fx.view, KEEP), fx.sop_id, slot_key="responsibilities")
    _bulk(client, fx.bundle_id, "delete", find_unit(fx.view, long_drop), DROP_REASON)
    held = find_unit(fx.view, HOLD_DROP)
    body = {
        "action": "hold", "hold_reason": "Synthetic: not sure", "targets": [],
        "units": [{"unit_id": held["id"], "revision": get_group_by_unit(client, fx.bundle_id, held["id"])["units"][0]["decision"]["revision"], "disposition": "delete", "reason": DROP_REASON}],
    }
    assert save_group(client, fx.bundle_id, body).status_code == 200  # 삭제를 보류한 줄 — On hold
    assign_as_is(client, fx.bundle_id, find_unit(fx.view, OPEN), fx.sop_id, slot_key="responsibilities", hold_reason="Synthetic: hold")
    return fx, R_COLUMN_KEYS.index("description")


def test_deleted_rows_strike_the_description(client: TestClient) -> None:
    fx, col = _setup_strike(client)

    a_rows = _get_preview(client, fx.bundle_id)["sheets"][0]["rows"][2:]

    # 배정 · 확정 삭제(이어진 줄 둘) · 삭제 보류 · 배정 보류 · 미배정
    assert [row["cells"][col]["strike"] for row in a_rows] == [False, True, True, False, False, False]
    sheet = _load(client, fx.bundle_id)["Restructuring"]
    assert [bool(sheet.cell(index, col + 1).font.strike) for index in range(3, 9)] == [False, True, True, False, False, False]


def test_other_columns_and_sheets_are_not_struck(client: TestClient) -> None:
    fx, col = _setup_strike(client)

    preview = _get_preview(client, fx.bundle_id)
    struck = [
        (sheet["name"], index, column)
        for sheet in preview["sheets"]
        for index, row in enumerate(sheet["rows"])
        for column, cell in enumerate(row["cells"])
        if cell["strike"]
    ]

    assert {(name, column) for name, _, column in struck} == {("Restructuring", col)}


def test_preview_only_fields_follow_continued_rows_and_stay_out_of_the_file(client: TestClient) -> None:
    long_text = "가" * 40_000
    fx = _setup(client, [long_text])
    unit = find_unit(fx.view, long_text)

    a, tracking = _get_preview(client, fx.bundle_id)["sheets"][:2]
    first, continued = a["rows"][2:4]
    status_col = T_COLUMN_KEYS.index("status")

    assert (first["unit_id"], continued["unit_id"]) == (unit["id"], unit["id"])
    assert first["meta"] == continued["meta"] == {"status": "confirmed", "group_id": None, "is_draft": False}
    # 이어진 줄의 빈 Status 칸에는 칩이 없다
    assert [(row["cells"][status_col]["text"], row["cells"][status_col]["tone"]) for row in tracking["rows"][2:4]] == [
        ("Confirmed", "ok"), ("", None),
    ]
    # 파일은 칸 글과 모양뿐 — 폭은 Excel 폭, 2행이 머리(띠 줄 없음), 화면 정보(meta)의 값은 첫 시트 어디에도 없다
    workbook = _load(client, fx.bundle_id)
    sheet = workbook["Restructuring"]
    widths = [sheet.column_dimensions[get_column_letter(index)].width for index in range(1, len(R_HEADERS) + 1)]
    assert widths == a["widths"] != a["fit_widths"]
    assert [cell.value for cell in sheet[2]] == list(R_HEADERS)
    assert sheet.max_row == len(a["rows"]) and sheet.max_column == len(R_HEADERS)
    values = {cell.value for row in sheet.iter_rows(min_row=3) for cell in row}
    assert not values & {"Confirmed", "confirmed"}
    assert workbook["Tracking"].cell(3, status_col + 1).value == "Confirmed"


# ── Assign Space 미리보기(옛 문서 하나의 A) ──────────────────────────────────


def _get_a_preview(
    client: TestClient, bundle_id: int, doc_id: int, around: int | None = None, headers: dict[str, str] = AUTHOR
) -> httpx2.Response:
    query = f"doc_id={doc_id}" + (f"&around_unit_id={around}" if around is not None else "")
    return client.get(f"/api/bundles/{bundle_id}/export/preview/a?{query}", headers=headers)


def test_assign_preview_lists_only_that_old_documents_groups(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)  # OLD-1·OLD-2, 합침 묶음 하나가 두 문서에 걸친다
    full = _get_preview(client, fx.bundle_id)["sheets"][0]

    response = _get_a_preview(client, fx.bundle_id, fx.old1["document"]["id"])

    assert response.status_code == 200, response.text
    sheet = response.json()
    assert (sheet["name"], sheet["offset"], sheet["truncated"]) == ("Restructuring", 0, False)
    assert sheet["rows"][:2] == full["rows"][:2] and sheet["column_keys"] == full["column_keys"]
    old1_ids = {unit["id"] for unit in fx.old1["units"]}
    ids = {row["unit_id"] for row in sheet["rows"] if row["unit_id"] is not None}
    full_ids = {row["unit_id"] for row in full["rows"] if row["unit_id"] is not None}
    assert old1_ids & full_ids == ids
    assert full_ids - old1_ids  # 파일에는 OLD-2의 줄이 있는데 빠졌다
    # 줄은 파일과 같은 값·차례다(묶음째 남겨 흐림이 그대로) — 같은 9열, 같은 칸 글 · 화면 정보
    data = iter(full["rows"])
    assert all(row in data for row in sheet["rows"])
    assert sheet["total_rows"] == len(sheet["rows"])
    assert _load_events(fx.bundle_id, "export") == []  # 미리보기는 기록을 남기지 않는다


def test_assign_preview_builds_only_that_document_with_the_same_rows(client: TestClient) -> None:
    """한 문서만 지어도 묶음 전체를 지어 거른 줄과 같다 — Row 번호 · 흐림 · 번역 줄까지(F12-R4)."""
    fx = _setup_outputs_bundle(client)  # OLD-1·OLD-2, 합침 묶음 하나가 두 문서에 걸친다

    async def _load(session: AsyncSession) -> BundleSnapshot:
        return await load_bundle_snapshot(session, fx.bundle_id)

    snap = run_in_session(_load)
    full = build_output_a(snap, "en", {})
    for document_id in (fx.old1["document"]["id"], fx.old2["document"]["id"]):
        expected = sheet_model._keep_document_groups(snap, full, document_id)

        built = build_output_a(snap, "en", {}, document_id=document_id)

        assert expected and sheet_model._keep_document_groups(snap, built, document_id) == expected
        assert len(built) < len(full)  # 다른 문서의 묶음은 짓지 않는다


def test_assign_preview_logs_load_build_and_send_times(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    fx = _setup_outputs_bundle(client)
    doc_id = fx.old1["document"]["id"]

    with caplog.at_level("INFO", logger=TIMING_LOGGER):
        response = _get_a_preview(client, fx.bundle_id, doc_id)

    assert response.status_code == 200, response.text
    (record,) = [r for r in caplog.records if r.message == "space preview timed"]
    assert record.bundle_id == fx.bundle_id and record.document_id == doc_id
    assert record.row_count == len(response.json()["rows"])
    for key in ("load_ms", "build_ms", "serialize_ms"):
        assert 0 <= getattr(record, key) <= record.total_ms
    shown = json.loads(TimingFormatter().format(record))
    assert {"load_ms", "build_ms", "serialize_ms", "document_id", "row_count"} <= shown.keys()
    assert MERGED not in str(record.__dict__)  # 원문은 싣지 않는다


def test_tracking_location_is_the_parsing_place() -> None:
    def place(section: str, text: str, page: int | None, basis: str = "exact") -> LocationOut:
        return LocationOut(section=section, place=text, page=page, page_basis=basis)

    assert sheet_model._format_location(place("1", "Paragraph", 2)) == "§1 · Paragraph · p. 2"
    assert sheet_model._format_location(place("2", "Table 1 · R 1 C 2", 4, "estimated")) == "§2 · Table 1 · R 1 C 2 · ~p. 4"
    assert sheet_model._format_location(place("", "Header · Paragraph", None)) == "Header · Paragraph"
    assert sheet_model._format_location(place("", "", None)) == ""


def test_assign_preview_is_the_same_nine_columns_without_the_parsing_place(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)
    doc_id = fx.old1["document"]["id"]

    file_a, tracking = _get_preview(client, fx.bundle_id)["sheets"][:2]
    assign_a = _get_a_preview(client, fx.bundle_id, doc_id).json()
    location = T_COLUMN_KEYS.index("location")

    # 파싱 자리("Paragraph" · 쪽)는 받는 파일의 Tracking 시트에만 있다 — Space 미리보기는 첫 시트(같은 9열)라 그 값이 없다(F11-R7 · R11)
    assert any("Paragraph" in row["cells"][location]["text"] for row in tracking["rows"][2:])
    assert (assign_a["column_keys"], assign_a["widths"], assign_a["bands"]) == (file_a["column_keys"], file_a["widths"], file_a["bands"])
    assert assign_a["rows"][1] == file_a["rows"][1] and len(assign_a["rows"][1]["cells"]) == 9
    assert not any("Paragraph" in cell["text"] for row in assign_a["rows"][2:] for cell in row["cells"])


def test_assign_preview_windows_long_documents_around_the_picked_unit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    texts = [f"합성 문장 {index}번을 적는다." for index in range(1, 11)]
    fx = _setup(client, texts)
    picked = find_unit(fx.view, texts[7])["id"]
    monkeypatch.setattr(sheet_model, "MAX_PREVIEW_ROWS", 6)  # 머리 둘 + 자료 넷

    sheet = _get_a_preview(client, fx.bundle_id, fx.doc_id, picked).json()

    data_ids = [row["unit_id"] for row in sheet["rows"][2:]]
    assert [row["kind"] for row in sheet["rows"][:2]] == ["status", "header"]
    assert (len(sheet["rows"]), sheet["truncated"], sheet["total_rows"]) == (6, True, 12)
    assert picked in data_ids
    assert data_ids == [find_unit(fx.view, text)["id"] for text in texts[5:9]]  # 고른 줄(8번째)이 가운데
    assert sheet["offset"] == 5 and sheet["total_rows"] - sheet["offset"] - len(sheet["rows"]) == 1
    # 끝 가까이를 고르면 창은 끝에 붙고, 고른 단위가 없으면 처음부터다
    last = _get_a_preview(client, fx.bundle_id, fx.doc_id, find_unit(fx.view, texts[9])["id"]).json()
    assert last["offset"] == 6
    assert _get_a_preview(client, fx.bundle_id, fx.doc_id).json()["offset"] == 0


def test_assign_preview_refuses_outsiders_and_other_documents(client: TestClient) -> None:
    fx = _setup(client, [KEEP])

    outsider = _get_a_preview(client, fx.bundle_id, fx.doc_id, headers=OUTSIDER)
    unknown = _get_a_preview(client, fx.bundle_id, fx.doc_id + 1000)

    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")
    assert (unknown.status_code, unknown.json()["detail"]["code"]) == (404, "document_not_found")
    assert _get_a_preview(client, fx.bundle_id, fx.doc_id, headers=REVIEWER).status_code == 200


# ── 제어 문자·수식 글 ────────────────────────────────────────────────────────


def test_export_survives_control_chars_and_formula_text(client: TestClient) -> None:
    fx = _setup(client, ["=SUM(A1)#끝"], assign=False)
    (unit,) = fx.view["units"]
    _inject_text(unit["id"], unit["block_id"], "#", "\x0b")  # 원문 그대로 확정할 글에 제어 문자를 심는다
    assert _load_unit_text(unit["id"]) == "=SUM(A1)\x0b끝"
    fresh = next(u for u in get_view(client, fx.bundle_id, fx.doc_id)["units"] if u["id"] == unit["id"])
    assign_as_is(client, fx.bundle_id, fresh, fx.sop_id, slot_key="responsibilities")

    response = _export(client, fx.bundle_id)
    workbook = load_workbook(BytesIO(response.content))

    expected = "=SUM(A1)\N{REPLACEMENT CHARACTER}끝"
    sheet_a = workbook["Restructuring"]
    hits = [cell for row in sheet_a.iter_rows(min_row=3) for cell in row if cell.value == expected]
    assert len(hits) == 1  # Simple Description 칸 — 첫 시트에 새 문장 글 칸은 없다
    assert {cell.data_type for cell in hits} == {"s"}
    assert all(cell.quotePrefix for cell in hits)
    assert not [cell for sheet in workbook for row in sheet.iter_rows() for cell in row if cell.data_type == "f"]
    with zipfile.ZipFile(BytesIO(response.content)) as archive:
        assert not any(b"<f>" in archive.read(name) for name in archive.namelist() if name.startswith("xl/worksheets/"))
    assert _load_unit_text(unit["id"]) == "=SUM(A1)\x0b끝"  # DB 원문은 그대로

    # 미리보기도 파일과 같은 글 — 제어 문자는 모델에서 이미 대체 문자다
    preview_a = _get_preview(client, fx.bundle_id)["sheets"][0]
    preview_hits = [
        (row_no, col_no) for row_no, row in enumerate(preview_a["rows"], start=1)
        for col_no, cell in enumerate(row["cells"], start=1) if cell["text"] == expected
    ]
    assert preview_hits == [(cell.row, cell.column) for cell in hits]
    assert not any("\x0b" in cell["text"] for row in preview_a["rows"] for cell in row["cells"])


def test_write_text_cell_never_makes_formulas() -> None:
    sheet = Workbook().active
    for row, text in enumerate(["=1+1", "+1", "-1", "@SUM(A1)", "a\x00b\x07c￾d"], start=1):
        write_text_cell(sheet.cell(row, 1), text)
    reloaded = load_workbook(_save(sheet.parent)).active
    assert [(c.data_type, c.value) for c in reloaded["A"]] == [
        ("s", "=1+1"), ("s", "+1"), ("s", "-1"), ("s", "@SUM(A1)"), ("s", "a�b�c�d"),
    ]


def _save(workbook: Workbook) -> BytesIO:
    buffer = BytesIO()
    workbook.save(buffer)
    buffer.seek(0)
    return buffer


# ── 긴 글 ────────────────────────────────────────────────────────────────────


def test_long_text_continues_on_next_row(client: TestClient) -> None:
    long_text = "가" * 70_000
    fx = _setup(client, [long_text, KEEP])
    long_unit = find_unit(fx.view, long_text)

    workbook = _load(client, fx.bundle_id)
    sheet, tracking = workbook["Restructuring"], workbook["Tracking"]
    source_col, step_col = R_COLUMN_KEYS.index("description") + 1, R_COLUMN_KEYS.index("step_no") + 1
    id_col, status_col = _find_column(tracking, "Unit ID"), _find_column(tracking, "Status")
    first = next(row[0].row for row in tracking.iter_rows(min_row=3) if row[id_col - 1].value == long_unit["display_id"])
    block = [[cell.value for cell in sheet[first + offset]] for offset in range(4)]
    tracked = [[cell.value for cell in tracking[first + offset]] for offset in range(4)]

    # 두 시트가 같은 자리에서 이어진다 — Tracking은 Unit ID에, 첫 시트는 Step No.에 이어짐 표시
    assert [row[id_col - 1] for row in tracked[:3]] == [long_unit["display_id"], "(continued)", "(continued)"]
    assert tracked[3][id_col - 1] not in (long_unit["display_id"], "(continued)")  # 다음 단위 줄
    assert [row[step_col - 1] for row in block] == [None, "(continued)", "(continued)", None]
    chunks = [row[source_col - 1] for row in block[:3]]
    assert [len(chunk) for chunk in chunks] == [CELL_TEXT_LIMIT, CELL_TEXT_LIMIT, 70_000 - 2 * CELL_TEXT_LIMIT]
    assert "".join(chunks) == long_text
    assert tracked[0][status_col - 1] == "Confirmed" and tracked[1][status_col - 1] is None  # 이어짐 줄은 글만 잇는다


def test_split_cell_text_limits() -> None:
    assert split_cell_text("") == [""]
    assert split_cell_text("abc") == ["abc"]
    assert split_cell_text("abcdef", limit=4) == ["abcd", "ef"]
    # 한 글자가 UTF-16 두 칸을 차지하는 글자는 쌍을 가르지 않고 칸 한계를 넘지 않는다
    chunks = split_cell_text("\U0001f600" * 5, limit=5)
    assert chunks == ["\U0001f600" * 2, "\U0001f600" * 2, "\U0001f600"]
    assert "".join(split_cell_text("가" * 70_000)) == "가" * 70_000


# ── 흐름도 그림 ──────────────────────────────────────────────────────────────


def test_flow_image_embedded(client: TestClient) -> None:
    fx = _setup(client, [KEEP, DROP], assign=False)
    assign_as_is(client, fx.bundle_id, find_unit(fx.view, KEEP), fx.sop_id, slot_key="responsibilities")
    response = _export(client, fx.bundle_id)

    sheet = load_workbook(BytesIO(response.content))["B Flow"]
    assert len(sheet._images) == 1
    with zipfile.ZipFile(BytesIO(response.content)) as archive:
        media = [name for name in archive.namelist() if name.startswith("xl/media/")]
        assert len(media) == 1
        assert archive.read(media[0]).startswith(PNG_SIGNATURE)


def _build_graph(old_label: str, count: int = 3) -> FlowGraph:
    return FlowGraph(
        nodes=[
            FlowNode(id="old:1", kind="old", label=old_label, title="제목", count=count),
            FlowNode(id="target:1", kind="sop", label="SOP-NEW", title="Synthetic SOP", count=count),
            FlowNode(id="unassigned", kind="unassigned", label="미배정", title="", count=1),
        ],
        edges=[
            {"source": "old:1", "target": "target:1", "count": count},
            {"source": "old:1", "target": "unassigned", "count": 1},
        ],
    )


def test_flow_image_uses_the_bundled_hangul_font() -> None:
    first, second = draw_flow_png(_build_graph("가나다"), "ko"), draw_flow_png(_build_graph("라마바"), "ko")
    assert first.startswith(PNG_SIGNATURE) and second.startswith(PNG_SIGNATURE)
    assert first != second  # 글꼴에 글리프가 없으면 두 한글이 같은 빈 상자로 그려져 같아진다


def test_flow_image_caps_the_drawn_nodes() -> None:
    nodes = [FlowNode(id=f"old:{n}", kind="old", label=f"OLD-{n}", title="", count=n + 1) for n in range(100)]
    nodes += [FlowNode(id=f"target:{n}", kind="wi", label=f"WI-{n}", title="", count=n + 1) for n in range(100)]
    edges = [{"source": f"old:{n}", "target": f"target:{n}", "count": n + 1} for n in range(100)]
    with Image.open(BytesIO(draw_flow_png(FlowGraph(nodes=nodes, edges=edges), "en"))) as image:
        width, height = image.size
    assert width == 1100 and height < 2400  # 열마다 30개까지만 그려 문서가 많아도 그림(메모리)이 커지지 않는다


def _count_color_pixels(png: bytes, color: tuple[int, int, int]) -> int:
    with Image.open(BytesIO(png)) as image:
        rgb = image.convert("RGB")
        colors = rgb.getcolors(maxcolors=rgb.width * rgb.height) or []
    return sum(count for count, pixel in colors if pixel == color)


def test_flow_image_always_draws_unassigned_delete_and_move_nodes() -> None:
    # 보낸 곳 문서가 상한보다 많아도 건수가 작은 미배정·삭제·이동 노드는 빠지지 않는다(스펙 §7.13 B)
    tail = [
        FlowNode(id="delete", kind="delete", label="삭제", title="", count=1),
        FlowNode(id="move_external", kind="move_external", label="이동", title="", count=1),
        FlowNode(id="unassigned", kind="unassigned", label="미배정", title="", count=1),
    ]
    docs = [FlowNode(id=f"target:{n}", kind="wi", label=f"WI-{n}", title="", count=10 + n) for n in range(40)]
    old = [FlowNode(id="old:1", kind="old", label="OLD-1", title="", count=50)]
    edges = [{"source": "old:1", "target": node.id, "count": node.count} for node in [*docs, *tail]]

    kept, omitted = _limit_nodes([*docs, *tail])
    assert {node.id for node in tail} <= {node.id for node in kept}
    assert (len(kept), omitted) == (MAX_COLUMN_NODES + 3, 40 - MAX_COLUMN_NODES)  # 상한은 문서 노드에만 걸린다

    png = draw_flow_png(FlowGraph(nodes=[*old, *docs, *tail], edges=edges), "ko")
    without = draw_flow_png(FlowGraph(nodes=[*old, *docs], edges=edges[:-3]), "ko")
    assert _count_color_pixels(png, KIND_COLORS["unassigned"]) > 0  # 빨간 굵은 테두리
    assert _count_color_pixels(without, KIND_COLORS["unassigned"]) == 0


def test_flow_image_handles_empty_graph() -> None:
    assert draw_flow_png(FlowGraph(nodes=[], edges=[]), "en").startswith(PNG_SIGNATURE)


# ── 파일 이름 ────────────────────────────────────────────────────────────────


def test_export_file_name(client: TestClient) -> None:
    at = datetime(2026, 11, 13, 9, 5, tzinfo=KST)
    name = build_export_file_name(4, 'a/b:c*?"<>| 제목', at)
    assert name == "BND-0004_a_b_c______ 제목_20261113-0905.xlsx"
    assert build_export_file_name(4, "", at) == "BND-0004_20261113-0905.xlsx"
    assert build_export_file_name(4, "   ", at) == "BND-0004_20261113-0905.xlsx"
    assert build_export_file_name(4, "a\x07b", at) == "BND-0004_a_b_20261113-0905.xlsx"  # 제어 문자도 _
    assert build_export_file_name(12345, "가" * 400, at) == f"BND-12345_{'가' * 150}_20261113-0905.xlsx"
    assert build_export_file_name(4, "한", at) == "BND-0004_한_20261113-0905.xlsx"  # NFD → NFC
    assert build_export_file_name(4, "", datetime(2026, 11, 13, 0, 5, tzinfo=UTC)) == "BND-0004_20261113-0905.xlsx"

    fx = _setup(client, [KEEP], title="QC/원심분리기:1")
    response = _export(client, fx.bundle_id)
    assert response.headers["content-type"] == XLSX_TYPE
    disposition = response.headers["content-disposition"]
    assert "filename*=UTF-8''" in disposition
    code = f"BND-{fx.bundle_id:04d}"
    assert re.fullmatch(rf"{code}_QC_원심분리기_1_\d{{8}}-\d{{4}}\.xlsx", unquote(disposition.split("filename*=UTF-8''")[1]))
    assert disposition.split("filename*=UTF-8''")[1].startswith(quote(f"{code}_QC_원심분리기_1_", safe=""))
    assert re.search(r'filename="[\x20-\x7e]+"', disposition)  # ASCII 대체 이름


def test_file_name_is_the_same_in_preview_and_download(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    title = "=cmd|" + "한글"  # =로 시작하고 못 쓰는 글자, NFD 한글 "한글"
    fx = _setup(client, [KEEP], title=title)
    # 두 요청이 분(minute) 경계를 넘으면 이름이 달라지므로 시계를 멈춘다
    monkeypatch.setattr("app.routers.sop_outputs.now", lambda: datetime(2026, 11, 13, 9, 5, tzinfo=KST))

    preview = _get_preview(client, fx.bundle_id)
    disposition = _export(client, fx.bundle_id).headers["content-disposition"]

    assert unquote(disposition.split("filename*=UTF-8''")[1]) == preview["file_name"]
    assert preview["file_name"] == f"BND-{fx.bundle_id:04d}_=cmd_한글_20261113-0905.xlsx"


# ── 작업 기록·상태·실패 ──────────────────────────────────────────────────────


def test_export_records_event_and_works_in_review(client: TestClient) -> None:
    fx = _setup(client, [KEEP])
    update_row(Bundle, fx.bundle_id, status="in_review")

    as_author = _load(client, fx.bundle_id)
    assert as_author["Restructuring"]["A1"].value == "Status: Awaiting review"
    _export(client, fx.bundle_id, headers=REVIEWER)
    assert _get_preview(client, fx.bundle_id, headers=REVIEWER)["sheets"][0]["rows"][0]["cells"][0]["text"] == (
        "Status: Awaiting review"
    )

    # 미리보기는 기록을 남기지 않는다
    assert _load_events(fx.bundle_id, "export") == [
        ("qa.member", "bundle", [fx.bundle_id], ""),
        ("qa.lead", "bundle", [fx.bundle_id], ""),
    ]
    update_row(Bundle, fx.bundle_id, status="done")
    assert {row[0].value: row[1].value for row in _load(client, fx.bundle_id)["Info"].iter_rows()}["Status"] == (
        "Review complete"
    )

    for path in ("export.xlsx", "export/preview"):
        outsider = client.get(f"/api/bundles/{fx.bundle_id}/{path}", headers=OUTSIDER)
        assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found"), path


def test_export_failure_is_reported_apart_from_save_failure(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fx = _setup(client, [KEEP])

    def _fail(*_args: object, **_kwargs: object) -> bytes:
        raise RuntimeError("secret sentence")

    monkeypatch.setattr("app.routers.sop_outputs.build_workbook", _fail)
    response = client.get(f"/api/bundles/{fx.bundle_id}/export.xlsx", headers=AUTHOR)

    assert response.status_code == 500
    assert response.json() == {"detail": {"code": "export_failed"}}  # 원문·예외 메시지가 응답에 새지 않는다
    assert _load_events(fx.bundle_id, "export") == []


@pytest.mark.usefixtures("c_sheet_on")
def test_c_sheet_has_deviation_reason_column(client: TestClient) -> None:
    bundle_id = create_bundle(client, is_synthetic=True)["id"]
    saved = put_tobe(client, bundle_id, [{"code": "SOP-D", "title": "Synthetic SOP", "doc_type": "sop", "parent_code": None}])
    sop_id = saved.json()["docs"][0]["id"]
    renamed = client.patch(
        f"/api/bundles/{bundle_id}/tobe/docs/{sop_id}/outline/definitions",
        json={"title_en": "Terms", "reason": "Synthetic: house style"}, headers=AUTHOR,
    )
    assert renamed.status_code == 200, renamed.text

    sheet = _load(client, bundle_id)["C New documents"]

    rows = [[cell.value for cell in row] for row in sheet.iter_rows(min_row=2)]
    # 표준과 다름 사유는 칸 제목 출처(Old units) 옆 칸, 칸 줄에만
    assert rows[0][10:12] == ["Old units", "Differs from standard"]
    terms = next(row for row in rows if row[1] == "Terms")
    assert terms[11] == "Synthetic: house style"
    assert next(row for row in rows if row[1] == "Scope")[11] is None


# ── Restructuring(첨부 9열) · Tracking(F11) ──────────────────────────────────


def _read_lines(client: TestClient, bundle_id: int) -> list[tuple[dict[str, object], dict[str, object]]]:
    """두 시트의 자료 줄을 같은 자리끼리 — (Restructuring 칸, Tracking 칸), 열쇠는 열의 뜻(R_COLUMN_KEYS · T_COLUMN_KEYS)."""
    workbook = _load(client, bundle_id)
    first, tracking = (
        [dict(zip(keys, (cell.value for cell in row), strict=True)) for row in workbook[name].iter_rows(min_row=3, max_col=len(keys))]
        for name, keys in ((SHEET_RESTRUCTURING, R_COLUMN_KEYS), (SHEET_TRACKING, T_COLUMN_KEYS))
    )
    assert len(first) == len(tracking)
    return list(zip(first, tracking, strict=True))


def _find_lines(lines: list[tuple[dict[str, object], dict[str, object]]], display_id: str) -> list[tuple[dict[str, object], dict[str, object]]]:
    """Tracking의 Unit ID 칸에 그 단위가 든 줄들."""
    return [line for line in lines if display_id in str(line[1]["unit_id"] or "").split("\n")]


def test_the_first_sheet_is_the_nine_attachment_columns(client: TestClient) -> None:
    fx = _setup(client, [KEEP])

    workbook = _load(client, fx.bundle_id)

    assert workbook.sheetnames == ["Restructuring", "Tracking", "B Flow", "Info", "Documents"]
    sheet = workbook["Restructuring"]
    assert [cell.value for cell in sheet[2]] == [
        "SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification",
    ]
    assert sheet["A1"].value == "Status: In progress"
    assert (sheet.freeze_panes, sheet.auto_filter.ref, sheet.max_column) == ("A3", "A2:I3", 9)
    ((line, _),) = _read_lines(client, fx.bundle_id)
    assert line == {
        "sop_no": "OLD-1", "version": None, "step_no": None, "description": KEEP, "doc_no": "SOP-NEW", "title": "Synthetic SOP",
        "to_step_no": "4", "change": "=", "justification": None,
    }


def test_step_no_is_the_number_cell_or_the_nearest_number_above(client: TestClient) -> None:
    numbered_line, note, bullet_free = "7.8 합성 장비를 켠다.", "합성 메모는 지운다.", "C-1 합성 시료를 넣는다."
    fx = _setup(client, [OPEN, numbered_line, note, bullet_free], assign=False)

    lines = [line for line, _ in _read_lines(client, fx.bundle_id)]

    # 번호 칸으로 간 번호는 Step No.에, 글에는 내용만. 번호 없는 문단은 가장 가까운 위 번호(STEP_NOTE_TEMPLATE), 위에 번호가 없으면 빈다
    assert [(line["step_no"], line["description"]) for line in lines[:3]] == [
        (None, OPEN), ("7.8", "합성 장비를 켠다."), ("Note of 7.8", note),
    ]
    assert lines[3]["description"] == bullet_free and lines[3]["step_no"] == "Note of 7.8"  # 번호 칸이 읽지 않는 꼴은 글 그대로
    assert STEP_NOTE_TEMPLATE.format(number="7.8") == "Note of 7.8"


def test_a_pair_is_one_row_with_english_over_korean(client: TestClient) -> None:
    fx, (ko, en) = _setup_pair(client, PAIR_KO, PAIR_EN)

    ((line, tracking),) = _read_lines(client, fx.bundle_id)

    assert line["description"] == f"{PAIR_EN}\n{PAIR_KO}"
    assert (line["doc_no"], line["change"], line["justification"]) == ("SOP-NEW", "=", PAIR_REASON)  # Justification = Remark
    assert tracking["unit_id"] == f"{en['display_id']}\n{ko['display_id']}"
    assert (tracking["row"], tracking["status"], tracking["confirmed_by"]) == (1, "Confirmed", "QA Member (qa.member)")


def test_a_pair_shares_the_number_of_its_numbered_half(client: TestClient) -> None:
    # 한글 줄에만 번호가 있는 한/영 짝(영어 줄은 번호 없는 문단) — 한 행의 Step No.는 그 번호 하나다("Note of 7.8"을 덧붙이지 않는다)
    fx, _ = _setup_pair(client, "7.8 합성 결과를 적는다.", PAIR_EN)

    ((line, _),) = _read_lines(client, fx.bundle_id)

    assert (line["step_no"], line["description"]) == ("7.8", f"{PAIR_EN}\n합성 결과를 적는다.")


def test_a_table_is_one_row_with_its_caption_once(client: TestClient) -> None:
    fx = _setup_captions(client)
    table, figure = (next(unit for unit in fx.view["units"] if unit["kind"] == kind) for kind in ("table", "figure"))

    lines = _read_lines(client, fx.bundle_id)

    ((table_line, _),) = _find_lines(lines, table["display_id"])
    assert (table_line["step_no"], table_line["description"]) == ("표 3", TABLE_CAPTION)
    ((figure_line, _),) = _find_lines(lines, figure["display_id"])
    assert (figure_line["step_no"], figure_line["description"]) == ("그림 2", FIGURE_CAPTION)
    # 캡션 줄이 따로 없다 — 캡션 글은 표 · 그림 줄에만 한 번
    descriptions = [line["description"] for line, _ in lines]
    assert descriptions.count(TABLE_CAPTION) == 1 and descriptions.count(FIGURE_CAPTION) == 1
    # 입구 1에 놓은 표는 칸마다 새 문장이라 칸 줄이 남는다 — 자리는 "표 이름 · 행 첫 칸 글"(R C 좌표가 아니다)
    cells = [line for line, _ in lines if str(line["step_no"]).startswith("표 3 · ")]
    assert [(line["step_no"], line["description"]) for line in cells][:4] == [
        ("표 3 · 항목", "항목"), ("표 3 · 항목", "값"), ("표 3 · 항목", "단위"), ("표 3 · 온도", "온도"),
    ]


def test_a_two_language_caption_goes_english_over_korean(client: TestClient) -> None:
    english = "Table 3. Operating conditions"
    fx = _setup(client, [], body_xml=tbl([["항목", "값"]]) + p(TABLE_CAPTION, "Caption") + p(english), assign=False)
    table = next(unit for unit in fx.view["units"] if unit["kind"] == "table")
    attached = client.post(
        f"/api/bundles/{fx.bundle_id}/documents/{fx.doc_id}/edits", headers=AUTHOR,
        json={
            "revision": fx.view["document"]["revision"], "confirm": False,
            "op": {"type": "attach_caption", "unit_id": find_unit(fx.view, english)["id"], "bundle_unit_id": table["id"]},
        },
    )
    assert attached.status_code == 200, attached.text  # 한글 캡션 뒤에 영어 캡션을 붙였다 — 시트는 문서 순서와 무관하게 영 · 한 순

    ((line, _),) = _find_lines(_read_lines(client, fx.bundle_id), table["display_id"])

    assert line["description"] == f"{english}\n{TABLE_CAPTION}"
    assert line["step_no"] == "Table 3 / 표 3"


_PARSING_TAGS = re.compile(r"\[\d+\s*[×x]\s*\d+\]|\bR \d+ C \d+\b|Paragraph|\bp\. ?\d+|\d+행 \d+열")


def test_the_first_sheet_has_no_parsing_tags(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)  # 나눔·합침·중복 배정·표·그림·입구 2·번역 줄이 모두 있는 묶음
    display_ids = {unit["display_id"] for view in (fx.old1, fx.old2) for unit in view["units"]}

    lines = _read_lines(client, fx.bundle_id)

    texts = [str(value) for line, _ in lines for value in line.values() if value is not None]
    assert texts and not [text for text in texts if _PARSING_TAGS.search(text)]
    assert not [text for text in texts if set(text.split("\n")) & display_ids]  # Unit ID는 Tracking 시트에만
    assert {text for _, tracking in lines for text in str(tracking["unit_id"] or "").split("\n")} >= {
        find_unit(fx.old1, DUPLICATE)["display_id"], find_unit(fx.old2, MERGE_2)["display_id"],
    }
    assert any("Paragraph" in str(tracking["location"]) for _, tracking in lines)  # 파싱 자리는 Tracking의 Location에


def test_one_old_line_sent_to_many_places_repeats_the_row_number(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)

    lines = _read_lines(client, fx.bundle_id)

    # 중복 배정(새 문서 둘)과 나눔(한 문서의 두 단계) — To-be 행이 여럿이고 Row 번호가 같다
    duplicate = _find_lines(lines, find_unit(fx.old1, DUPLICATE)["display_id"])
    assert [(line["doc_no"], line["to_step_no"]) for line, _ in duplicate] == [("SOP-NEW", "4"), ("WI-01", "1.2")]
    assert len({tracking["row"] for _, tracking in duplicate}) == 1
    assert {line["description"] for line, _ in duplicate} == {DUPLICATE}
    assert {line["justification"] for line, _ in duplicate} == {DUPLICATE_REASON}
    split = _find_lines(lines, find_unit(fx.old1, SPLIT_SOURCE)["display_id"])
    assert [(line["doc_no"], line["to_step_no"], line["change"]) for line, _ in split] == [
        ("WI-01", "1.1", "Split"), ("WI-01", "2.1", "Split"),
    ]
    assert len({tracking["row"] for _, tracking in split}) == 1


def test_deleted_rows_strike_the_description_and_keep_the_reason(client: TestClient) -> None:
    fx = _setup(client, [KEEP, DROP, HOLD_DROP, OPEN], assign=False)
    assign_as_is(client, fx.bundle_id, find_unit(fx.view, KEEP), fx.sop_id, slot_key="responsibilities")
    _bulk(client, fx.bundle_id, "delete", find_unit(fx.view, DROP), DROP_REASON)
    held = find_unit(fx.view, HOLD_DROP)
    body = {
        "action": "hold", "hold_reason": "Synthetic: not sure", "targets": [],
        "units": [{"unit_id": held["id"], "revision": 1, "disposition": "delete", "reason": DROP_REASON}],
    }
    assert save_group(client, fx.bundle_id, body).status_code == 200  # 삭제를 보류한 줄 — 아직 취소선이 아니다

    sheet = _load(client, fx.bundle_id)["Restructuring"]
    column = R_COLUMN_KEYS.index("description") + 1

    assert [bool(sheet.cell(index, column).font.strike) for index in range(3, 7)] == [False, True, False, False]
    lines = [line for line, _ in _read_lines(client, fx.bundle_id)]
    assert [(line["change"], line["justification"]) for line in lines] == [
        ("=", None), ("Deleted", DROP_REASON), ("Deleted", DROP_REASON), (None, None),
    ]
    struck = [
        (sheet_out["name"], column_no)
        for sheet_out in _get_preview(client, fx.bundle_id)["sheets"]
        for row in sheet_out["rows"]
        for column_no, cell in enumerate(row["cells"], start=1)
        if cell["strike"]
    ]
    assert set(struck) == {("Restructuring", column)}  # 다른 칸 · 다른 시트에는 긋지 않는다


@pytest.mark.parametrize(
    ("new_cell", "change"),
    [("합성 결과", "= (whole table)"), ("합성 결과 범위", "Modified (whole table · cells changed: 1)")],
)
def test_a_whole_table_link_is_one_row_with_the_changed_cell_count(client: TestClient, new_cell: str, change: str) -> None:
    cells = [["합성 항목", "합성 값"], ["합성 압력", "합성 결과"]]
    bundle = make_match_bundle(client, tbl(cells), tbl([cells[0], ["합성 압력", new_cell]]))
    table_unit, old_cells, _ = link_whole_table(client, bundle)

    lines = _read_lines(client, bundle.id)

    ((line, tracking),) = lines  # 표 한 행 — 칸 행이 없다(F4-R5)
    assert (line["step_no"], line["description"]) == ("Unnumbered table 1", "[Table]")
    assert (line["to_step_no"], line["change"]) == ("Unnumbered table 1", change)
    assert tracking["status"] == "Confirmed"


def test_a_sentence_sent_into_a_new_table_cell_names_the_row(client: TestClient) -> None:
    moved = "합성 점검 결과를 기록지에 적는다."
    bundle = make_match_bundle(client, p(moved), p("Table 2. Synthetic steps", "Caption") + tbl([["C-1", "합성 준비"], ["C-3", moved]]))
    unit = find_unit(get_view(client, bundle.id, bundle.old_document_id), moved)
    targets = read_rows(TargetSentence)  # 표 새 문장과 그 칸 · 캡션 새 문장이 한 묶음이라 함께 싣는다
    (table,) = [row for row in targets if row.kind == "table"]
    saved = save_group(client, bundle.id, {
        "action": "confirm", "units": [{"unit_id": unit["id"], "revision": 1, "disposition": "assigned"}],
        "targets": [
            {
                "key": f"t{row.id}", "id": row.id, "revision": row.revision, "kind": row.kind,
                "source_unit_ids": [unit["id"]] if row.confirmed_text == moved else [],
            }
            for row in targets if row.id == table.id or row.parent_target_id == table.id
        ],
    })
    assert saved.status_code == 200, saved.text

    lines = _find_lines(_read_lines(client, bundle.id), unit["display_id"])

    assert [(line["to_step_no"], line["change"]) for line, _ in lines] == [("Table 2 · C-3", "=")]  # F5-R2 꼴 — R C 좌표가 아니다


def test_tracking_sheet_lines_up_with_the_first_sheet(client: TestClient) -> None:
    fx = _setup_outputs_bundle(client)

    workbook = _load(client, fx.bundle_id)
    first, tracking = workbook["Restructuring"], workbook["Tracking"]

    assert [cell.value for cell in tracking[2]] == [
        "Row", "Unit ID", "Location", "AI suggestion", "Status", "Confirmed by", "Confirmed at", "Group ID", "Checks",
    ]
    assert (tracking["A1"].value, tracking.freeze_panes, tracking.max_row) == ("Status: In progress", "A3", first.max_row)
    lines = _read_lines(client, fx.bundle_id)
    rows = [row for _, row in lines]
    assert [row["row"] for row in rows] == sorted(row["row"] for row in rows) and rows[0]["row"] == 1
    # 결과물 A 응답과 같은 값 — 단위 줄의 위치 · 상태 · 확정한 사람 · 관계 묶음
    api_rows = {row["display_id"]: row for row in _get_output(client, fx.bundle_id, "outputs/a", "en") if row["row_kind"] in ("unit", "table")}
    merged = find_unit(fx.old1, MERGE_1)
    ((_, merge_row),) = _find_lines(lines, merged["display_id"])
    api = api_rows[merged["display_id"]]
    assert (merge_row["location"], merge_row["status"], merge_row["group_id"]) == (
        f"§{api['location']['section']} · Paragraph · ~p. {api['location']['page']}", "Confirmed", api["group_id"],
    )
    assert merge_row["confirmed_by"] == "QA Member (qa.member)" and re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}", merge_row["confirmed_at"])
    assert {row["status"] for row in rows} == {"Confirmed", "Unassigned", "On hold"}


# ── 줄 접기(순수 함수) — API로는 만들기 어려운 묶음 모양 ─────────────────────


def _a_row(kind: str, unit_id: int | None, lang: str, *, dest_kind: str = "", code: str = "", steps: tuple[DestStep, ...] = (), status: str = "confirmed", start: bool = False) -> ARow:
    """손으로 지은 결과물 A 줄 — 글은 "text <단위>", 표시 ID는 "U<단위>"."""
    return ARow(
        row_no=1, is_group_start=start, row_kind=kind, old_doc_code="OLD-1", old_doc_version="1.0",
        location=LocationOut(section="5", place="Paragraph", page=1, page_basis="exact"), unit_id=unit_id,
        display_id=f"U{unit_id}" if kind != "translation" else "", source_text="", dest_kind=dest_kind, dest_doc_code=code,
        dest_doc_title="", dest_location="", dest_number="", dest_is_note=False, confirmed_text="", ai_text="", change_type="",
        remark="", status=status, confirmed_by=None, confirmed_at=None, group_id=None, warnings=[], lang=lang, step_no="7.8",
        description=f"text {unit_id}" if kind != "translation" else "", dest_steps=list(steps),
    )


def _fold_lines(group: list[ARow]) -> list[sheet_model._Line]:
    return [line for index, item in enumerate(sheet_model._fold_group(group)) for line in sheet_model._build_item_lines(item, index == 0)]


def test_each_row_of_a_pair_sent_apart_carries_only_its_own_half() -> None:
    # 짝의 영어 줄은 확정 삭제, 한글 줄은 새 문서로 — 삭제 행에는 영어 글만(취소선), 이은 행에는 한글 글만. 서로의 글을 되풀이하지 않는다
    step = DestStep(step_no="3.1", change_type="as_is")
    deleted, linked = _fold_lines([
        _a_row("unit", 1, "en", dest_kind="delete", start=True), _a_row("unit", 2, "ko", dest_kind="sop", code="NEW-1", steps=(step,)),
    ])
    description, change, unit_id = R_COLUMN_KEYS.index("description"), R_COLUMN_KEYS.index("change"), len(R_COLUMN_KEYS) + T_COLUMN_KEYS.index("unit_id")

    assert (deleted.texts[description], deleted.texts[change], deleted.texts[unit_id], deleted.strike) == ("text 1", "Deleted", "U1", True)
    assert (linked.texts[description], linked.texts[change], linked.texts[unit_id], linked.strike) == ("text 2", "=", "U2", False)
    # 같은 자리로 간 짝은 지금처럼 한 행에 두 언어
    (together,) = _fold_lines([
        _a_row("unit", 2, "ko", dest_kind="sop", code="NEW-1", steps=(step,), start=True), _a_row("unit", 1, "en", dest_kind="sop", code="NEW-1", steps=(step,)),
    ])
    assert (together.texts[description], together.texts[unit_id]) == ("text 1\ntext 2", "U1\nU2")
    # 한쪽만 아직 미배정이면 그 줄은 To-be가 빈 제 행 — 삭제 행의 취소선이 풀리지도, 미배정 글에 그어지지도 않는다
    struck, idle = _fold_lines([_a_row("unit", 1, "en", dest_kind="delete", start=True), _a_row("unit", 2, "ko", status="unassigned")])
    assert [(line.texts[description], line.strike, line.meta.status) for line in (struck, idle)] == [
        ("text 1", True, "confirmed"), ("text 2", False, "unassigned"),
    ]
    # 고른 줄 칠하기는 덩이 전체 — 어느 행이든 짝의 두 단위를 싣는다
    assert {(line.unit_id, tuple(line.unit_ids)) for line in (deleted, linked, struck, idle)} == {(1, (1, 2))}


def test_assign_preview_survives_a_translation_whose_source_unit_retired() -> None:
    # 출처 단위가 쪼개기 편집으로 은퇴한 번역 줄은 단위 id만 남는다(스냅숏에 없다) — 문서로 거를 때 죽지 않고 그 묶음을 뺀다
    snap = SimpleNamespace(units={1: SimpleNamespace(document_id=7)})
    kept_row = _a_row("unit", 1, "ko", start=True)
    orphan = _a_row("translation", 99, "en", dest_kind="sop", code="NEW-1", steps=(DestStep(step_no="4", change_type="translated"),), start=True)

    assert sheet_model._keep_document_groups(snap, [kept_row, orphan], 7) == [kept_row]
    assert sheet_model._keep_document_groups(snap, [orphan], 7) == []
