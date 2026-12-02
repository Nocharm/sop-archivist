"""제외(제목)(v1.6.50 F8-R3 · R4 · R5, 사용자 결정 D11) — 사람이 정하지 않은 Old 1수준 제목은 읽을 때 제외로 보인다(저장 행 불변).

진행 숫자(SQL) · 검토 조건 · 단위 목록 · 문서 보기 · 결과물 A/Excel이 같은 값을 내는지와, 이으면 이음이 이기는지, 2수준 이하 · 단계 없는 문서 ·
제목 → 문장으로 바꾼 줄은 그대로인지 본다.
"""

from collections import Counter
from functools import partial

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import UnitDecision
from app.sop.output_rows import build_meaning_rows, list_counted_rows
from app.sop.outputs import build_review_facts
from app.sop.sheet_model import R_COLUMN_KEYS, T_COLUMN_KEYS
from app.sop.snapshot import _batch_by_excluded, load_bundle_snapshot
from app.sop.status import EXCLUDED_STATUS, ROW_STATUS_ORDER, get_cover_status, is_title_excluded, pick_row_status, split_excluded
from app.sop.title_exclusion import is_top_level
from tests.access_helpers import run_in_session
from tests.docx_factory import build_docx, make_band_table, p
from tests.sop_helpers import (
    AUTHOR,
    assign_as_is,
    create_bundle,
    find_unit,
    get_bundle,
    get_group_by_unit,
    get_view,
    put_tobe,
    save_group,
    set_members,
    upload,
)

pytestmark = pytest.mark.usefixtures("clean_sop")

TOBE_DOCS = [{"code": "SOP-NEW", "title": "Synthetic SOP", "doc_type": "sop", "parent_code": None}]
TOP, SUB, LINE = "1. 합성 목적", "1.1 합성 범위", "합성 장비를 켠다."
BAND_TOP, BAND_SUB, BAND_LINE = "5 절차", "5.1 준비", "합성 탱크를 비운다."
# 제목 스타일 1 · 2수준과 띠 표 1 · 2수준(번호 "5" · "5.1")이 섞인 Old 문서
BODY = (
    p(TOP, "Heading1") + p(SUB, "Heading2") + p(LINE)
    + make_band_table("5", "절차") + make_band_table("5.1", "준비") + p(BAND_LINE)
)


def _setup(client: TestClient, body: str = BODY, name: str = "SYNTHETIC_OLD-1_Titles.docx") -> tuple[int, int, int]:
    """To-Be(SOP 하나)와 Old 문서 하나 — (묶음, SOP, 문서)."""
    bundle_id = create_bundle(client, is_synthetic=True)["id"]
    assert set_members(client, bundle_id, [("qa.member", "author"), ("qa.lead", "reviewer")]).status_code == 200
    response = put_tobe(client, bundle_id, TOBE_DOCS)
    assert response.status_code == 200, response.text
    uploaded = upload(client, bundle_id, build_docx(body), name)
    assert uploaded.status_code == 201 and uploaded.json()["status"] == "ready", uploaded.text
    return bundle_id, response.json()["docs"][0]["id"], uploaded.json()["id"]


def _list_units(client: TestClient, bundle_id: int) -> list[dict]:
    response = client.get(f"/api/bundles/{bundle_id}/units", params={"limit": 1000}, headers=AUTHOR)
    assert response.status_code == 200, response.text
    return response.json()["items"]


def _excluded_texts(units: list[dict]) -> set[str]:
    return {unit["text"] for unit in units if unit["title_excluded"]}


def _load_snapshot(bundle_id: int):  # noqa: ANN202 -- BundleSnapshot
    return run_in_session(partial(load_bundle_snapshot, bundle_id=bundle_id))


def _load_stored(bundle_id: int) -> Counter[tuple[str, str]]:
    async def _load(session: AsyncSession) -> Counter[tuple[str, str]]:
        rows = await session.execute(
            select(UnitDecision.status, UnitDecision.disposition).where(UnitDecision.bundle_id == bundle_id)
        )
        return Counter((status, disposition) for status, disposition in rows)

    return run_in_session(_load)


def _get_a_rows(client: TestClient, bundle_id: int) -> list[dict]:
    response = client.get(f"/api/bundles/{bundle_id}/outputs/a", headers=AUTHOR)
    assert response.status_code == 200, response.text
    return response.json()


# ── 규칙(순수) ───────────────────────────────────────────────────────────────


def test_excluded_is_the_last_row_status() -> None:
    """제외(제목)은 순서의 맨 뒤 — 줄의 단위가 모두 제외일 때만 줄이 제외이고, 남은 쪽이 있으면 그 상태다."""
    assert ROW_STATUS_ORDER[-1] == EXCLUDED_STATUS == "excluded"
    assert pick_row_status([EXCLUDED_STATUS, EXCLUDED_STATUS]) == EXCLUDED_STATUS
    assert pick_row_status([EXCLUDED_STATUS, "confirmed"]) == "confirmed"
    assert pick_row_status([EXCLUDED_STATUS, "unassigned"]) == "unassigned"
    assert pick_row_status([EXCLUDED_STATUS, "on_hold"]) == "on_hold"


@pytest.mark.parametrize(
    ("is_top", "stored", "expected"),
    [(True, "unassigned", True), (False, "unassigned", False), (True, "confirmed", False), (True, "on_hold", False),
     (True, "ai_suggested", False)],
)
def test_only_an_untouched_top_heading_is_excluded(is_top: bool, stored: str, expected: bool) -> None:
    assert is_title_excluded(is_top, stored) is expected


def test_cover_status_reads_excluded_and_the_response_keeps_four_values() -> None:
    from types import SimpleNamespace

    heading, reopened_heading = SimpleNamespace(id=1, group_unit_id=None), SimpleNamespace(id=2, group_unit_id=None)
    decisions = {1: SimpleNamespace(status="unassigned"), 2: SimpleNamespace(status="confirmed")}

    assert get_cover_status(heading, decisions) == "unassigned"  # 재료를 주지 않으면 저장 상태 그대로
    assert get_cover_status(heading, decisions, top_headings={1, 2}) == EXCLUDED_STATUS
    # 숨긴 곳에만 이어져 다시 할 일이 된 제목은 사람이 이은 줄이라 제외가 아니다(D10이 먼저)
    assert get_cover_status(reopened_heading, decisions, reopened={2}, top_headings={1, 2}) == "unassigned"
    assert split_excluded(EXCLUDED_STATUS) == ("unassigned", True)
    assert split_excluded("confirmed") == ("confirmed", False)


def test_top_level_is_level_one_in_the_body_flow() -> None:
    assert [is_top_level(level, "body") for level in (1, 2, None)] == [True, False, False]
    # 글 상자는 본문 흐름이고, 머리말 · 꼬리말 · 각주의 제목은 절을 열지 않는다
    assert [is_top_level(1, part) for part in ("textbox", "header", "footer", "footnote", "endnote")] == [
        True, False, False, False, False,
    ]


def test_progress_batches_keep_the_excluded_ids_of_one_query_bounded() -> None:
    """진행 숫자는 묶음 여럿을 한 번에 읽는다 — 제외(제목) 단위 id가 한 질의의 한도를 넘으면 묶음을 나눠 센다(보통은 한 덩이)."""
    excluded = {1: {10, 11}, 2: {20}, 4: {40, 41, 42}}

    assert _batch_by_excluded([3, 1, 2, 4], excluded) == [([1, 2, 3, 4], [10, 11, 20, 40, 41, 42])]
    assert _batch_by_excluded([1, 2, 3, 4], excluded, limit=3) == [([1, 2, 3], [10, 11, 20]), ([4], [40, 41, 42])]
    # 한도보다 많은 묶음 하나는 혼자 한 덩이다
    assert _batch_by_excluded([1, 4], excluded, limit=1) == [([1], [10, 11]), ([4], [40, 41, 42])]
    assert _batch_by_excluded([], excluded) == []


# ── 읽는 곳마다 같은 값 ──────────────────────────────────────────────────────


def test_untouched_top_headings_are_excluded_everywhere(client: TestClient) -> None:
    """제목 스타일 1수준과 띠 표 1수준만 제외(제목) — 단위 목록 · 문서 보기 · 진행 숫자 · 검토 조건 · 결과물이 같은 줄을 뺀다(저장 행 불변)."""
    bundle_id, _, doc_id = _setup(client)

    units = _list_units(client, bundle_id)
    view = get_view(client, bundle_id, doc_id)
    progress = get_bundle(client, bundle_id)["progress"]
    snap = _load_snapshot(bundle_id)

    assert _excluded_texts(units) == _excluded_texts(view["units"]) == {TOP, BAND_TOP}
    # status는 네 값 그대로다 — 제외도 응답에서는 unassigned
    assert {unit["status"] for unit in units} == {unit["status"] for unit in view["units"]} == {"unassigned"}
    # 줄 여섯 가운데 둘이 제외 — 진행 숫자에는 넷만
    assert (progress["total"], progress["unassigned"], progress["confirmed"]) == (4, 4, 0)
    rows = build_meaning_rows(snap)
    assert Counter(row.status for row in rows) == {"unassigned": 4, EXCLUDED_STATUS: 2}
    assert len(list_counted_rows(snap)) == progress["total"]
    facts = build_review_facts(snap)
    assert (facts.row_status_counts["unassigned"], facts.row_status_counts[EXCLUDED_STATUS]) == (4, 2)
    summary = client.get(f"/api/bundles/{bundle_id}/summary", headers=AUTHOR).json()
    assert (summary["old_rows"], summary["no_destination"]) == (4, 4)
    graph = client.get(f"/api/bundles/{bundle_id}/outputs/b", headers=AUTHOR).json()
    assert [(edge["target"], edge["count"]) for edge in graph["edges"]] == [("unassigned", 4)]
    # 저장된 판단은 한 줄도 바뀌지 않았다
    assert _load_stored(bundle_id) == {("unassigned", "unassigned"): 6}
    # 묶음 목록(여러 묶음을 한 번에 읽는 진행 숫자)도 같은 값이고, 제목이 없는 묶음과 섞여도 제 묶음만 뺀다
    other, _, _ = _setup(client, p(LINE), "SYNTHETIC_OLD-2_Titles.docx")
    listed = {row["id"]: row["progress"]["total"] for row in client.get("/api/bundles", headers=AUTHOR).json()}
    assert (listed[bundle_id], listed[other]) == (4, 1)


def test_excluded_rows_do_not_block_the_review_request(client: TestClient) -> None:
    """나머지를 다 정하면 제외(제목) 줄이 남아 있어도 미배정 줄 0 — 검토 요청 조건이 그 줄로 막히지 않는다."""
    bundle_id, sop_id, doc_id = _setup(client)
    view = get_view(client, bundle_id, doc_id)
    for text in (SUB, LINE, BAND_SUB, BAND_LINE):
        assign_as_is(client, bundle_id, find_unit(view, text), sop_id, slot_key="responsibilities")

    progress = get_bundle(client, bundle_id)["progress"]
    readiness = client.get(f"/api/bundles/{bundle_id}/review/readiness", headers=AUTHOR)

    assert (progress["total"], progress["confirmed"], progress["unassigned"]) == (4, 4, 0)
    assert readiness.status_code == 200, readiness.text
    assert not [issue for issue in readiness.json()["blockers"] if issue["code"].startswith("units_")]


def test_a_linked_top_heading_is_decided_and_counts_again(client: TestClient) -> None:
    """이으면 그 결정이 이긴다(F8-R3) — 확정한 1수준 제목은 제외가 아니고 진행 숫자에 든다. 지우기 · 보류도 사람의 결정이다."""
    bundle_id, sop_id, doc_id = _setup(client)
    view = get_view(client, bundle_id, doc_id)

    assign_as_is(client, bundle_id, find_unit(view, TOP), sop_id, slot_key="responsibilities")
    band = find_unit(view, BAND_TOP)
    held = save_group(client, bundle_id, {
        "action": "hold", "hold_reason": "Synthetic: not sure", "targets": [],
        "units": [{
            "unit_id": band["id"], "disposition": "unassigned",
            "revision": get_group_by_unit(client, bundle_id, band["id"])["units"][0]["decision"]["revision"],
        }],
    })
    assert held.status_code == 200, held.text

    units = {unit["text"]: unit for unit in _list_units(client, bundle_id)}
    progress = get_bundle(client, bundle_id)["progress"]
    assert _excluded_texts(list(units.values())) == set()
    assert (units[TOP]["status"], units[BAND_TOP]["status"]) == ("confirmed", "on_hold")
    assert (progress["total"], progress["confirmed"], progress["on_hold"], progress["unassigned"]) == (6, 1, 1, 4)
    assert Counter(row.status for row in build_meaning_rows(_load_snapshot(bundle_id))) == {
        "unassigned": 4, "confirmed": 1, "on_hold": 1,
    }

    # 되돌려 다시 미배정이 되면 다시 제외(제목)이다
    cleared = client.post(
        f"/api/bundles/{bundle_id}/decisions/clear",
        json={"unit_id": units[TOP]["unit_id"], "revision": units[TOP]["decision"]["revision"]}, headers=AUTHOR,
    )
    assert cleared.status_code == 200, cleared.text
    assert _excluded_texts(_list_units(client, bundle_id)) == {TOP}


def test_a_heading_turned_into_sentences_is_not_excluded(client: TestClient) -> None:
    """사람이 제목을 문장으로 바꾸면(편집 set_heading) 바뀐 뒤의 단위로 본다 — 문장이 된 1수준 제목은 할 일이다."""
    bundle_id, _, doc_id = _setup(client)
    view = get_view(client, bundle_id, doc_id)

    response = client.post(
        f"/api/bundles/{bundle_id}/documents/{doc_id}/edits",
        json={
            "revision": view["document"]["revision"],
            "op": {"type": "set_heading", "unit_ids": [find_unit(view, TOP)["id"]], "heading": False},
        },
        headers=AUTHOR,
    )

    assert response.status_code == 200, response.text
    assert _excluded_texts(_list_units(client, bundle_id)) == {BAND_TOP}
    assert get_bundle(client, bundle_id)["progress"]["total"] == 5


def test_a_document_without_levels_excludes_nothing(client: TestClient) -> None:
    """단계가 하나도 없는 문서(조항 번호만 있는 제목)는 판정하지 않는다."""
    bundle_id, _, doc_id = _setup(client, p("1.") + p(LINE) + p("2.") + p(BAND_LINE))
    view = get_view(client, bundle_id, doc_id)
    assert find_unit(view, "1.")["kind"] == "heading"

    assert _excluded_texts(_list_units(client, bundle_id)) == set()
    assert get_bundle(client, bundle_id)["progress"]["total"] == 4


@pytest.mark.usefixtures("legacy_split_rule")
def test_documents_of_an_old_rule_are_judged_the_same(client: TestClient) -> None:
    """이미 올린 문서(규칙 1)에도 같다(D11) — 새 묶음 · 옛 묶음을 가르는 조건이 없다."""
    bundle_id, _, _ = _setup(client, p(TOP, "Heading1") + p(SUB, "Heading2") + p(LINE))

    assert _excluded_texts(_list_units(client, bundle_id)) == {TOP}
    assert get_bundle(client, bundle_id)["progress"]["total"] == 2


def test_a_pair_of_top_headings_is_one_excluded_row(client: TestClient) -> None:
    """한/영 1수준 제목 짝은 둘 다 정하지 않았으면 한 줄이 통째로 제외이고, 한쪽을 이으면 그 줄은 이은 쪽의 상태다."""
    ko, en = "1. 합성 목적", "1. Synthetic purpose"
    bundle_id, sop_id, doc_id = _setup(client, p(ko, "Heading1") + p(en, "Heading1") + p(LINE))
    view = get_view(client, bundle_id, doc_id)
    units = [find_unit(view, ko), find_unit(view, en)]
    paired = client.post(
        f"/api/bundles/{bundle_id}/documents/{doc_id}/pairs",
        json={"revision": view["document"]["revision"], "unit_ids": [unit["id"] for unit in units]}, headers=AUTHOR,
    )
    assert paired.status_code in (200, 201), paired.text

    before = get_bundle(client, bundle_id)["progress"]
    assert (before["total"], before["unassigned"]) == (1, 1)
    assert Counter(row.status for row in build_meaning_rows(_load_snapshot(bundle_id))) == {"unassigned": 1, EXCLUDED_STATUS: 1}

    assign_as_is(client, bundle_id, units[0], sop_id, slot_key="responsibilities")

    after = get_bundle(client, bundle_id)["progress"]
    statuses = Counter(row.status for row in build_meaning_rows(_load_snapshot(bundle_id)))
    # 짝의 남은 쪽은 여전히 제외(제목)이라 줄은 이은 쪽의 상태(확정)다
    assert (after["total"], after["confirmed"], after["unassigned"]) == (2, 1, 1)
    assert statuses == {"unassigned": 1, "confirmed": 1}
    assert _excluded_texts(_list_units(client, bundle_id)) == {en}


def test_a_row_takes_the_disposition_of_its_decided_side(client: TestClient) -> None:
    """짝의 한쪽이 제외(제목)이고 다른 쪽을 지웠으면 그 줄은 삭제로 센다 — 진행 숫자 · 요약 · 흐름도가 같다."""
    ko, en = "1. 합성 목적", "1. Synthetic purpose"
    bundle_id, _, doc_id = _setup(client, p(ko, "Heading1") + p(en, "Heading1") + p(LINE))
    view = get_view(client, bundle_id, doc_id)
    units = [find_unit(view, ko), find_unit(view, en)]
    paired = client.post(
        f"/api/bundles/{bundle_id}/documents/{doc_id}/pairs",
        json={"revision": view["document"]["revision"], "unit_ids": [unit["id"] for unit in units]}, headers=AUTHOR,
    )
    assert paired.status_code in (200, 201), paired.text
    deleted = client.post(
        f"/api/bundles/{bundle_id}/decisions/bulk",
        json={"action": "delete", "reason": "Synthetic: obsolete", "units": [{"unit_id": units[0]["id"], "revision": 1}]},
        headers=AUTHOR,
    )
    assert deleted.status_code == 200, deleted.text

    progress = get_bundle(client, bundle_id)["progress"]
    summary = client.get(f"/api/bundles/{bundle_id}/summary", headers=AUTHOR).json()
    graph = client.get(f"/api/bundles/{bundle_id}/outputs/b", headers=AUTHOR).json()

    # 짝은 그대로다 — 한 줄에 지운 한글 제목과 제외(제목)인 영어 제목이 함께 있고, 그 줄은 지운 쪽을 따라 삭제 한 줄이다
    assert [pair["unit_ids"] for pair in get_view(client, bundle_id, doc_id)["pairs"]] == [[unit["id"] for unit in units]]
    assert Counter(row.status for row in build_meaning_rows(_load_snapshot(bundle_id))) == {"confirmed": 1, "unassigned": 1}
    assert (progress["total"], progress["deleted"], progress["assigned"], progress["unassigned"]) == (2, 1, 0, 1)
    assert (summary["old_rows"], summary["deleted"], summary["no_destination"]) == (2, 1, 1)
    assert sorted((edge["target"], edge["count"]) for edge in graph["edges"]) == [("delete", 1), ("unassigned", 1)]


def test_a_heading_reopened_by_a_hidden_section_is_to_do_not_excluded(client: TestClient) -> None:
    """숨긴 New 구역에만 이어진 1수준 제목(D10)은 사람이 이은 줄이라 제외가 아니라 다시 할 일이다 — 읽는 곳마다 같다."""
    bundle_id, _, doc_id = _setup(client)
    uploaded = upload(
        client, bundle_id, build_docx(p("1. 합성 새 절", "Heading1") + p("합성 새 문장이다.")), "SYNTHETIC_SOP-N_Titles.docx",
        side="new", doc_type="sop",
    )
    assert uploaded.status_code == 201 and uploaded.json()["status"] == "ready", uploaded.text
    new_view = get_view(client, bundle_id, uploaded.json()["id"])
    top = find_unit(get_view(client, bundle_id, doc_id), TOP)
    written = client.get(f"/api/bundles/{bundle_id}/written-sentences", headers=AUTHOR).json()
    (line,) = [row for row in written if row["text"] == "합성 새 문장이다."]
    saved = save_group(client, bundle_id, {
        "action": "confirm", "units": [{"unit_id": top["id"], "revision": 1, "disposition": "assigned"}],
        "targets": [{"key": "t", "id": line["target_id"], "revision": line["revision"], "source_unit_ids": [top["id"]]}],
    })
    assert saved.status_code == 200, saved.text
    assert get_bundle(client, bundle_id)["progress"]["confirmed"] == 1

    hidden = client.post(
        f"/api/bundles/{bundle_id}/documents/{uploaded.json()['id']}/hidden-sections",
        json={"heading_unit_id": find_unit(new_view, "1. 합성 새 절")["id"], "confirm": True}, headers=AUTHOR,
    )

    assert hidden.status_code == 201, hidden.text
    row = next(unit for unit in _list_units(client, bundle_id) if unit["unit_id"] == top["id"])
    progress = get_bundle(client, bundle_id)["progress"]
    snap = _load_snapshot(bundle_id)
    assert (row["status"], row["title_excluded"]) == ("unassigned", False)
    # 줄 여섯 가운데 띠 표 1수준 제목 하나만 제외 — 다시 할 일이 된 제목은 미배정 줄로 센다
    assert (progress["total"], progress["unassigned"], progress["confirmed"]) == (5, 5, 0)
    assert Counter(meaning.status for meaning in build_meaning_rows(snap)) == {"unassigned": 5, EXCLUDED_STATUS: 1}


# ── 결과물 A · Excel(F8-R4) ──────────────────────────────────────────────────


def test_output_a_and_excel_write_excluded_without_a_strike(client: TestClient) -> None:
    """제외(제목) 줄은 상태 · 변경 종류가 '제외(제목)'이고 보낸 곳이 비며, 삭제 줄과 달리 취소선이 없다 —
    Restructuring의 Change summary와 Tracking의 Status에 같은 행으로 나간다(F11의 두 시트, sheet_model.read_line_state)."""
    bundle_id, _, doc_id = _setup(client)
    view = get_view(client, bundle_id, doc_id)
    deleted = find_unit(view, LINE)
    response = client.post(
        f"/api/bundles/{bundle_id}/decisions/bulk",
        json={"action": "delete", "reason": "Synthetic: obsolete", "units": [{"unit_id": deleted["id"], "revision": 1}]},
        headers=AUTHOR,
    )
    assert response.status_code == 200, response.text

    rows = {row["display_id"]: row for row in _get_a_rows(client, bundle_id)}
    ko_rows = client.get(f"/api/bundles/{bundle_id}/outputs/a", params={"lang": "ko"}, headers=AUTHOR).json()
    preview = client.get(f"/api/bundles/{bundle_id}/export/preview", headers=AUTHOR)
    assert preview.status_code == 200, preview.text

    top, sub = rows[find_unit(view, TOP)["display_id"]], rows[find_unit(view, SUB)["display_id"]]
    assert (top["status"], top["change_type"], top["dest_kind"], top["confirmed_text"]) == ("excluded", "heading_excluded", "", "")
    assert (sub["status"], sub["change_type"]) == ("unassigned", "")
    assert {row["status"] for row in ko_rows} == {row["status"] for row in rows.values()}  # 코드 값은 언어와 무관하다
    restructuring, tracking = preview.json()["sheets"][:2]
    column = {key: R_COLUMN_KEYS.index(key) for key in ("description", "doc_no", "to_step_no", "change")}
    row_at = {row["unit_id"]: index for index, row in enumerate(restructuring["rows"]) if row["unit_id"] is not None}
    excluded, struck = restructuring["rows"][row_at[find_unit(view, TOP)["id"]]], restructuring["rows"][row_at[deleted["id"]]]
    cells = excluded["cells"]
    assert (cells[column["change"]]["text"], cells[column["doc_no"]]["text"], cells[column["to_step_no"]]["text"]) == (
        "Excluded (heading)", "", "",
    )
    assert (cells[column["description"]]["strike"], struck["cells"][column["description"]]["strike"]) == (False, True)
    # 화면 정보(칩)는 제 상태 코드이고 확정 전 점선이 아니다. Tracking의 같은 행 Status도 같은 글
    assert (excluded["meta"]["status"], excluded["meta"]["is_draft"]) == ("excluded", False)
    status_cell = tracking["rows"][row_at[find_unit(view, TOP)["id"]]]["cells"][T_COLUMN_KEYS.index("status")]
    assert (status_cell["text"], status_cell["tone"]) == ("Excluded (heading)", None)
