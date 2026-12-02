"""New 문서 구역 숨기기(F9, 공용 계약 C4) — 숨긴 제목 아래 범위, 숨긴 새 문장 읽기, 숨기기 · 풀기와 되돌리기, 숨긴 곳에만 이어진 Old 줄(D10)."""

from collections.abc import Sequence
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.hidden_sections import (
    SectionRow,
    find_reopened_unit_ids,
    find_section_units,
    load_hidden_sections,
    load_hidden_target_ids,
)
from app.sop.target_placement import merge_hidden_order
from app.sop.models import AiJob, AiSuggestion, TargetHiddenSection, TargetSentence, TargetSource, Unit, UnitDecision
from tests.access_helpers import run_in_session
from tests.ai_fixtures import (
    MatchBundle,
    clean_ai_jobs,  # noqa: F401 -- 픽스처는 usefixtures가 이름으로 찾는다
    make_match_bundle,
)
from tests.docx_factory import TINY_PNG, make_drawing_run, p, tbl
from tests.fake_ai import FakeAi
from tests.sop_helpers import AUTHOR, REVIEWER, find_unit, get_view, save_group
from tests.test_sop_ai_translate import translate

pytestmark = pytest.mark.usefixtures("clean_sop")

SUMMARY = "1. 합성 개정 요약"
SUMMARY_LINE = "합성 요약 문장이다."
SUB = "1.1 합성 하위 절"
SUB_LINE = "합성 하위 문장이다."
# 둘째 행 첫 칸은 같은 글 후보 시험이 쓴다 — 정규화 뒤 4자 이하 글은 제안에서 빠지므로(F6 · D6) 그보다 길게
CELLS = [["합성 항목", "합성 값"], ["합성 압력을 잰다", "합성 결과"]]
BODY = "2. 합성 본문"
BODY_LINE = "합성 본문 문장이다."
OLD_ONLY = "합성 옛 문장 하나."
# Old의 두 문장은 New의 숨길 절 · 남는 절 문장과 글이 같다(같은 글자 확정으로 잇는다)
OLD_BODY = p(SUMMARY_LINE) + p(BODY_LINE) + p(OLD_ONLY)
SESSION = "hidden-sections-test"
NEW_BODY = (
    p(SUMMARY, "Heading1") + p(SUMMARY_LINE) + p(SUB, "Heading2") + p(SUB_LINE) + tbl(CELLS)
    + p(BODY, "Heading1") + p(BODY_LINE)
)


def _row(unit_id: int, kind: str = "sentence", level: int | None = None, part: str = "body") -> SectionRow:
    return SectionRow(id=unit_id, kind=kind, part=part, level=level, noise_kind=None)


def _hide(bundle: MatchBundle, heading_unit_id: int) -> int:
    """표에 바로 한 행을 넣는다 — 읽기만 보는 시험(쓰기 경로는 라우트 시험이 본다)."""

    async def _insert(session: AsyncSession) -> int:
        hidden_id = await session.scalar(
            insert(TargetHiddenSection)
            .values(document_id=bundle.new_document_id, heading_unit_id=heading_unit_id, created_by="qa.member", created_at=now())
            .returning(TargetHiddenSection.id)
        )
        await session.commit()
        assert hidden_id is not None
        return hidden_id

    return run_in_session(_insert)


def _load_target_units(bundle_id: int, target_ids: Sequence[int]) -> set[str]:
    """새 문장들이 온 New 단위의 글."""

    async def _load(session: AsyncSession) -> set[str]:
        rows = await session.execute(
            select(Unit.text).join(TargetSentence, TargetSentence.new_unit_id == Unit.id).where(
                TargetSentence.bundle_id == bundle_id, TargetSentence.id.in_(list(target_ids))
            )
        )
        return {text for (text,) in rows}

    return run_in_session(_load)


# --- 범위(순수) ---


def test_a_section_runs_to_the_next_heading_of_the_same_or_a_higher_level() -> None:
    rows = [
        _row(1, "heading", 1), _row(2), _row(3, "heading", 2), _row(4), _row(5, "table"), _row(6, "cell_sentence"),
        _row(7, "heading", 1), _row(8),
    ]

    found = find_section_units(rows, [1, 3])

    assert found == {1: (2, 3, 4, 5, 6), 3: (4, 5, 6)}


def test_a_section_stops_where_the_body_flow_ends() -> None:
    # 추출기는 본문 뒤에 머리말 · 꼬리말 · 각주를 낸다 — 마지막 절이 그것까지 삼키지 않는다
    rows = [_row(1, "heading", 1), _row(2), _row(3, part="header"), _row(4, part="footnote")]

    assert find_section_units(rows, [1]) == {1: (2,)}


def test_a_heading_without_a_level_ends_at_any_next_heading_when_the_document_has_levels() -> None:
    rows = [_row(1, "heading", 1), _row(2, "heading", None), _row(3), _row(4, "heading", 2), _row(5)]

    assert find_section_units(rows, [2]) == {2: (3,)}


def test_headings_are_all_level_one_when_the_document_has_no_levels() -> None:
    rows = [_row(1, "heading", None), _row(2), _row(3, "heading", None), _row(4)]

    assert find_section_units(rows, [1]) == {1: (2,)}


def test_a_row_that_is_no_longer_a_body_heading_is_ignored() -> None:
    # 제목이 편집으로 문장이 됐거나(은퇴 · 종류 바뀜) 머리말의 제목이면 그 숨김 행은 풀린 셈이다
    rows = [_row(1, "sentence"), _row(2), _row(3, "heading", 1, part="header"), _row(4, part="header")]

    assert find_section_units(rows, [1, 3, 99]) == {}


# --- 숨긴 곳에만 이어진 Old 줄(순수, D10) ---


def test_a_decided_unit_linked_only_to_hidden_targets_is_reopened() -> None:
    links = [(10, 100), (10, 101), (11, 100), (11, 200), (12, 200)]

    reopened = find_reopened_unit_ids(links, hidden_target_ids={100, 101}, decided_unit_ids={10, 11, 12, 13})

    # 10은 숨긴 곳에만, 11은 보이는 곳(200)에도, 12는 보이는 곳에만, 13은 이음이 없다(삭제 등)
    assert reopened == frozenset({10})


def test_an_undecided_unit_is_never_reopened() -> None:
    assert find_reopened_unit_ids([(10, 100)], hidden_target_ids={100}, decided_unit_ids=set()) == frozenset()


# --- 읽기 ---


def test_a_bundle_without_hidden_rows_reads_as_nothing_hidden(client: TestClient) -> None:
    # 옛 꼴(Review Focus 4): 숨김 행이 없는 묶음은 빈 집합이고 문서 보기도 빈 목록이다
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)

    hidden = run_in_session(lambda session: load_hidden_target_ids(session, bundle.id))

    assert hidden == frozenset()
    assert get_view(client, bundle.id, bundle.new_document_id)["hidden_sections"] == []
    assert get_view(client, bundle.id, bundle.old_document_id)["hidden_sections"] == []


def test_hidden_targets_are_the_sentences_and_table_cells_under_the_heading(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    view = get_view(client, bundle.id, bundle.new_document_id)
    hidden_id = _hide(bundle, find_unit(view, SUMMARY)["id"])

    hidden = run_in_session(lambda session: load_hidden_target_ids(session, bundle.id))
    sections = run_in_session(lambda session: load_hidden_sections(session, [bundle.new_document_id]))

    # 표 단위의 글은 비었다 — 표 새 문장도 숨긴 것에 든다. 새로 올린 문서는 제목도 새 문장이라(F8) 숨긴 제목과 그 아래 제목까지 든다
    assert _load_target_units(bundle.id, sorted(hidden)) - {""} == {SUMMARY, SUMMARY_LINE, SUB, SUB_LINE, *CELLS[0], *CELLS[1]}
    (section,) = sections
    assert (section.id, section.heading_unit_id, section.sentence_count) == (hidden_id, find_unit(view, SUMMARY)["id"], 6)
    assert find_unit(view, BODY_LINE)["id"] not in section.unit_ids and find_unit(view, SUB)["id"] in section.unit_ids


def test_a_lower_heading_hides_only_its_own_section(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    view = get_view(client, bundle.id, bundle.new_document_id)
    _hide(bundle, find_unit(view, SUB)["id"])

    hidden = run_in_session(lambda session: load_hidden_target_ids(session, bundle.id))

    assert _load_target_units(bundle.id, sorted(hidden)) - {""} == {SUB, SUB_LINE, *CELLS[0], *CELLS[1]}


def test_the_view_lists_hidden_sections_of_a_new_document(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    view = get_view(client, bundle.id, bundle.new_document_id)
    heading_id = find_unit(view, SUB)["id"]
    hidden_id = _hide(bundle, heading_id)

    (section,) = get_view(client, bundle.id, bundle.new_document_id)["hidden_sections"]

    assert section["id"] == hidden_id and section["heading_unit_id"] == heading_id and section["sentence_count"] == 5
    texts = {unit["id"]: unit["text"] for unit in view["units"]}
    assert {texts[unit_id] for unit_id in section["unit_ids"]} - {""} == {SUB_LINE, *CELLS[0], *CELLS[1]}


# --- 쓰기 ---


def _post(client: TestClient, bundle: MatchBundle, heading_unit_id: int, *, document_id: int | None = None, **body: object):
    doc_id = bundle.new_document_id if document_id is None else document_id
    return client.post(
        f"/api/bundles/{bundle.id}/documents/{doc_id}/hidden-sections",
        json={"heading_unit_id": heading_unit_id, **body}, headers=AUTHOR,
    )


def _delete(client: TestClient, bundle: MatchBundle, hidden_id: int, undo: dict | None = None):
    return client.request(
        "DELETE", f"/api/bundles/{bundle.id}/documents/{bundle.new_document_id}/hidden-sections/{hidden_id}",
        json=None if undo is None else {"undo": undo}, headers=AUTHOR,
    )


def _step(client: TestClient, bundle: MatchBundle, direction: str) -> dict:
    response = client.post(f"/api/bundles/{bundle.id}/decisions/{direction}", json={"session": SESSION}, headers=AUTHOR)
    assert response.status_code == 200, response.text
    return response.json()


def _confirm_identical(client: TestClient, bundle: MatchBundle) -> int:
    """글이 같은 Old · New 문장을 모두 이어 확정한다 — 이은 수."""
    candidates = client.get(f"/api/bundles/{bundle.id}/match/identical-candidates", headers=AUTHOR).json()
    items = [
        {key: item[key] for key in ("unit_id", "unit_revision", "target_id", "target_revision")} for item in candidates
    ]
    response = client.post(f"/api/bundles/{bundle.id}/match/bulk-confirm", json={"identical": items}, headers=AUTHOR)
    assert response.status_code == 200, response.text
    return len(items)


def _count_rows(bundle_id: int) -> dict[str, int]:
    """판단 · 새 문장 · 이음 행 수 — 숨기기가 지우는 행이 없는지 본다."""

    async def _count(session: AsyncSession) -> dict[str, int]:
        targets = select(TargetSentence.id).where(TargetSentence.bundle_id == bundle_id)
        return {
            "targets": len((await session.scalars(targets)).all()),
            "sources": len((await session.execute(select(TargetSource).where(TargetSource.target_id.in_(targets)))).all()),
            "decisions": len((await session.scalars(select(UnitDecision).where(UnitDecision.bundle_id == bundle_id))).all()),
        }

    return run_in_session(_count)


def _list_hidden(client: TestClient, bundle: MatchBundle) -> list[dict]:
    return get_view(client, bundle.id, bundle.new_document_id)["hidden_sections"]


def test_hiding_a_heading_adds_one_section_and_twice_is_the_same_row(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"]

    first = _post(client, bundle, heading_id)
    second = _post(client, bundle, heading_id)

    assert first.status_code == 201, first.text
    assert first.json()["heading_unit_id"] == heading_id and first.json()["sentence_count"] == 6
    assert first.json()["link_count"] == 0
    assert second.status_code == 201 and second.json()["id"] == first.json()["id"]
    assert [section["id"] for section in _list_hidden(client, bundle)] == [first.json()["id"]]


def test_only_a_body_heading_of_a_new_document_can_be_hidden(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    new_view = get_view(client, bundle.id, bundle.new_document_id)
    old_view = get_view(client, bundle.id, bundle.old_document_id)

    sentence = _post(client, bundle, find_unit(new_view, SUMMARY_LINE)["id"])
    other_doc = _post(client, bundle, find_unit(old_view, OLD_ONLY)["id"])
    old_side = _post(client, bundle, find_unit(old_view, OLD_ONLY)["id"], document_id=bundle.old_document_id)

    for response in (sentence, other_doc, old_side):
        assert response.status_code == 422 and response.json()["detail"]["code"] == "not_a_section_heading", response.text
    assert _list_hidden(client, bundle) == []


def test_a_reviewer_cannot_hide(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"]

    response = client.post(
        f"/api/bundles/{bundle.id}/documents/{bundle.new_document_id}/hidden-sections",
        json={"heading_unit_id": heading_id}, headers=REVIEWER,
    )

    assert response.status_code == 403


def test_a_section_with_links_asks_first_and_hiding_deletes_nothing(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    assert _confirm_identical(client, bundle) == 2
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"]
    before = _count_rows(bundle.id)

    asked = _post(client, bundle, heading_id)

    assert asked.status_code == 409 and asked.json()["detail"] == {"code": "hidden_section_has_links", "link_count": 1}
    assert _list_hidden(client, bundle) == []

    hidden = _post(client, bundle, heading_id, confirm=True)

    assert hidden.status_code == 201 and hidden.json()["link_count"] == 1
    assert _count_rows(bundle.id) == before


def test_unhiding_removes_the_row_and_an_unknown_id_is_not_found(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"]
    hidden_id = _post(client, bundle, heading_id).json()["id"]

    assert _delete(client, bundle, hidden_id).status_code == 204
    assert _list_hidden(client, bundle) == []
    missing = _delete(client, bundle, hidden_id)
    assert missing.status_code == 404 and missing.json()["detail"]["code"] == "hidden_section_not_found"


def test_hide_and_unhide_are_each_one_undo_step(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"]
    undo = {"session": SESSION}

    hidden_id = _post(client, bundle, heading_id, undo=undo).json()["id"]
    undone = _step(client, bundle, "undo")

    assert undone["op"] == "hide_section" and _list_hidden(client, bundle) == []

    redone = _step(client, bundle, "redo")

    # 다시 하면 같은 행이 돌아온다 — 화면이 든 id로 풀 수 있다
    assert redone["op"] == "hide_section" and [section["id"] for section in _list_hidden(client, bundle)] == [hidden_id]

    assert _delete(client, bundle, hidden_id, undo).status_code == 204
    assert _step(client, bundle, "undo")["op"] == "unhide_section"
    assert [section["id"] for section in _list_hidden(client, bundle)] == [hidden_id]


# --- 진행 수 · 결과물 (D10) ---


def _get_json(client: TestClient, bundle: MatchBundle, path: str) -> Any:
    response = client.get(f"/api/bundles/{bundle.id}{path}", headers=AUTHOR)
    assert response.status_code == 200, response.text
    return response.json()


def _read_counts(client: TestClient, bundle: MatchBundle) -> dict[str, dict[str, int]]:
    """줄 상태별 수의 사본 넷 — 진행 숫자(SQL), 단위 목록(커버 상태 SQL · 줄마다), Old 문서 보기, 검토 조건(스냅숏)."""
    progress = _get_json(client, bundle, "")["progress"]
    units = _get_json(client, bundle, "/units?limit=500")["items"]
    filtered = {
        status: _get_json(client, bundle, f"/units?limit=500&status={status}")["total"]
        for status in ("unassigned", "confirmed")
    }
    view = get_view(client, bundle.id, bundle.old_document_id)
    blockers = {item["code"]: item.get("count") for item in _get_json(client, bundle, "/review/readiness")["blockers"]}
    rows = len(units)
    return {
        "progress": {"unassigned": progress["unassigned"], "confirmed": progress["confirmed"]},
        "units": {status: sum(unit["status"] == status for unit in units) for status in ("unassigned", "confirmed")},
        "units_filter": filtered,
        "view": {status: sum(unit["status"] == status for unit in view["units"]) for status in ("unassigned", "confirmed")},
        "review": {
            "unassigned": blockers.get("units_unassigned", 0),
            "confirmed": rows - blockers.get("units_unassigned", 0) - blockers.get("units_on_hold", 0),
        },
    }


def _hide_summary(client: TestClient, bundle: MatchBundle) -> int:
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"]
    response = _post(client, bundle, heading_id, confirm=True)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_an_old_line_linked_only_to_a_hidden_section_is_to_do_again_in_every_count(client: TestClient) -> None:
    # 문장 줄 셋(짝 없음) — 둘을 같은 글로 이어 확정했다. 숨긴 절에만 이어진 한 줄이 다시 할 일이 되고, 풀면 돌아온다
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    _confirm_identical(client, bundle)
    done = {"unassigned": 1, "confirmed": 2}
    assert set(map(str, _read_counts(client, bundle).values())) == {str(done)}

    hidden_id = _hide_summary(client, bundle)

    reopened = {"unassigned": 2, "confirmed": 1}
    assert _read_counts(client, bundle) == dict.fromkeys(("progress", "units", "units_filter", "view", "review"), reopened)
    old_view = get_view(client, bundle.id, bundle.old_document_id)
    assert find_unit(old_view, SUMMARY_LINE)["status"] == "unassigned" and find_unit(old_view, BODY_LINE)["status"] == "confirmed"

    assert _delete(client, bundle, hidden_id).status_code == 204

    assert set(map(str, _read_counts(client, bundle).values())) == {str(done)}


def test_a_line_that_also_goes_to_a_visible_sentence_stays_decided() -> None:
    # 보이는 목적지가 하나라도 있으면 다시 열지 않는다(D10 "숨긴 New 문장에만")
    links = [(1, 100), (1, 200)]

    assert find_reopened_unit_ids(links, hidden_target_ids={100}, decided_unit_ids={1}) == frozenset()


def test_review_cannot_be_requested_while_a_line_points_only_at_a_hidden_section(client: TestClient) -> None:
    bundle = make_match_bundle(client, p(SUMMARY_LINE), NEW_BODY)
    _confirm_identical(client, bundle)
    assert "units_unassigned" not in {item["code"] for item in _get_json(client, bundle, "/review/readiness")["blockers"]}

    _hide_summary(client, bundle)

    blockers = {item["code"]: item.get("count") for item in _get_json(client, bundle, "/review/readiness")["blockers"]}
    assert blockers["units_unassigned"] == 1


def test_outputs_leave_out_hidden_sentences_and_show_the_old_line_as_unassigned(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    _confirm_identical(client, bundle)
    old_view = get_view(client, bundle.id, bundle.old_document_id)
    never = find_unit(old_view, OLD_ONLY)["id"]
    reopened = find_unit(old_view, SUMMARY_LINE)["id"]

    def read_a() -> dict[int, dict]:
        return {row["unit_id"]: row for row in _get_json(client, bundle, "/outputs/a") if row["row_kind"] == "unit"}

    def read_c_texts() -> set[str]:
        docs = _get_json(client, bundle, "/outputs/c")["docs"]
        return {item["text"] for doc in docs for section in doc["sections"] for item in section["items"]}

    shape = ("dest_kind", "dest_doc_code", "dest_location", "confirmed_text", "change_type", "status", "confirmed_by")
    assert read_a()[reopened]["status"] == "confirmed" and SUMMARY_LINE in read_c_texts()
    before_new = sum(row["row_kind"] == "new" for row in _get_json(client, bundle, "/outputs/a"))

    hidden_id = _hide_summary(client, bundle)

    rows = read_a()
    # 숨긴 곳에만 이어진 줄은 한 번도 정하지 않은 줄과 같은 모양이다
    assert [rows[reopened][key] for key in shape] == [rows[never][key] for key in shape]
    assert rows[reopened]["dest_kind"] == "" and rows[reopened]["status"] == "unassigned"
    texts = read_c_texts()
    assert SUMMARY_LINE not in texts and SUB_LINE not in texts and BODY_LINE in texts
    # 숨긴 절의 출처 없는 새 문장(하위 절 문장 · 표)은 신규 줄로도 나가지 않는다
    assert sum(row["row_kind"] == "new" for row in _get_json(client, bundle, "/outputs/a")) < before_new
    summary = _get_json(client, bundle, "/summary")
    assert summary["no_destination"] == 2

    assert _delete(client, bundle, hidden_id).status_code == 204

    assert read_a()[reopened]["status"] == "confirmed" and SUMMARY_LINE in read_c_texts()


def test_hidden_sentences_are_not_offered_as_candidates(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    old_view = get_view(client, bundle.id, bundle.old_document_id)
    summary_unit = find_unit(old_view, SUMMARY_LINE)["id"]

    def read_identical() -> set[str]:
        return {item["text"] for item in _get_json(client, bundle, "/match/identical-candidates")}

    def read_candidates() -> set[str]:
        return {item["text"] for item in _get_json(client, bundle, f"/units/{summary_unit}/new-candidates")}

    def read_written() -> dict[str, bool]:
        return {row["text"]: row["is_hidden"] for row in _get_json(client, bundle, "/written-sentences") if row["text"]}

    assert read_identical() == {SUMMARY_LINE, BODY_LINE} and SUMMARY_LINE in read_candidates()
    assert not any(read_written().values())

    _hide_summary(client, bundle)

    assert read_identical() == {BODY_LINE} and SUMMARY_LINE not in read_candidates()
    written = read_written()
    assert written[SUMMARY_LINE] and written[SUB_LINE] and not written[BODY_LINE]
    hidden_tables = [row for row in _get_json(client, bundle, "/written-sentences") if row["kind"] == "table"]
    assert [row["is_hidden"] for row in hidden_tables] == [True]


def test_hidden_table_cells_are_not_offered_as_candidates(client: TestClient) -> None:
    """New 표 칸 새 문장은 동일 · 비슷 후보지만(F5-R1) 숨긴 구역의 표 칸은 처음부터 빠진다(F5-R4)."""
    cell_text = CELLS[1][0]
    bundle = make_match_bundle(client, OLD_BODY + p(cell_text), NEW_BODY)
    old_unit = find_unit(get_view(client, bundle.id, bundle.old_document_id), cell_text)["id"]

    def read_offers() -> tuple[set[str], set[str]]:
        identical = {item["text"] for item in _get_json(client, bundle, "/match/identical-candidates")}
        similar = {item["text"] for item in _get_json(client, bundle, f"/units/{old_unit}/new-candidates")}
        return identical, similar

    before = read_offers()
    _hide_summary(client, bundle)
    after = read_offers()

    assert cell_text in before[0] and cell_text in before[1]
    assert cell_text not in after[0] and cell_text not in after[1]


def _add_match_suggestion(bundle: MatchBundle, unit_id: int, new_text: str) -> int:
    """Old 단위를 그 글의 New 문장에 잇자는 살아 있는 묶기 제안을 DB에 직접 둔다(AI는 판단을 쓰지 않는다)."""

    async def _add(session: AsyncSession) -> int:
        target_id = await session.scalar(
            select(TargetSentence.id).where(TargetSentence.bundle_id == bundle.id, TargetSentence.confirmed_text == new_text)
        )
        job = AiJob(bundle_id=bundle.id, kind="match", status="done", requested_by="qa.member")
        session.add(job)
        await session.flush()
        suggestion = AiSuggestion(
            job_id=job.id, bundle_id=bundle.id, kind="match", document_id=bundle.old_document_id, result="applied",
            content={"shape": "one_to_one", "change_type": "as_is", "unit_ids": [unit_id], "target_ids": [target_id]},
        )
        session.add(suggestion)
        await session.commit()
        return suggestion.id

    return run_in_session(_add)


def _read_results(suggestion_ids: Sequence[int]) -> list[str]:
    async def _read(session: AsyncSession) -> list[str]:
        rows = await session.execute(select(AiSuggestion.id, AiSuggestion.result).where(AiSuggestion.id.in_(list(suggestion_ids))))
        found = dict(rows.tuples().all())
        return [found[suggestion_id] for suggestion_id in suggestion_ids]

    return run_in_session(_read)


def _read_adoptions(suggestion_ids: Sequence[int]) -> list[tuple[str, str | None]]:
    async def _read(session: AsyncSession) -> list[tuple[str, str | None]]:
        rows = await session.execute(
            select(AiSuggestion.id, AiSuggestion.result, AiSuggestion.adoption).where(AiSuggestion.id.in_(list(suggestion_ids)))
        )
        found = {suggestion_id: (result, adoption) for suggestion_id, result, adoption in rows}
        return [found[suggestion_id] for suggestion_id in suggestion_ids]

    return run_in_session(_read)


@pytest.mark.usefixtures("clean_ai_jobs")
def test_suggestions_into_a_hidden_section_are_left_out_of_every_read_and_come_back_on_unhide(client: TestClient) -> None:
    # 숨긴 문장으로 잇자는 살아 있는 AI 제안은 밀지 않고 읽을 때 거른다(F9) — 목록 · 한꺼번에 받기 · 개요의 대기 수. 풀면 그대로 돌아온다
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    old_view = get_view(client, bundle.id, bundle.old_document_id)
    into_hidden = _add_match_suggestion(bundle, find_unit(old_view, SUMMARY_LINE)["id"], SUMMARY_LINE)
    into_visible = _add_match_suggestion(bundle, find_unit(old_view, BODY_LINE)["id"], BODY_LINE)
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"]

    def read() -> tuple[list[int], int, int, int]:
        page = _get_json(client, bundle, "/ai/suggestions?kind=match&result=applied")
        preview = _get_json(client, bundle, "/ai/accept-preview?kind=match")
        offered = len(preview["items"]) + sum(preview[key] for key in ("excluded_warnings", "excluded_changed", "excluded_manual"))
        return [item["id"] for item in page["items"]], page["total"], offered, _get_json(client, bundle, "")["tidy"]["ai_waiting"]

    before = read()
    hidden_id = _post(client, bundle, heading_id).json()["id"]
    hidden = read()
    accepted = client.post(
        f"/api/bundles/{bundle.id}/ai/accept", json={"kind": "match", "suggestion_ids": [into_hidden]}, headers=AUTHOR
    )

    assert before == ([into_hidden, into_visible], 2, 2, 2)
    assert hidden == ([into_visible], 1, 1, 1)
    # 받으려 해도 받지 않고, 제안 행은 그대로다
    assert accepted.status_code == 200 and accepted.json() == {"accepted": 0, "skipped": 1}, accepted.text
    assert _read_results([into_hidden, into_visible]) == ["applied", "applied"]

    assert _delete(client, bundle, hidden_id).status_code == 204

    assert read() == before


@pytest.mark.usefixtures("clean_ai_jobs")
def test_deciding_a_line_otherwise_drops_its_unseen_suggestion_without_counting_a_rejection(client: TestClient) -> None:
    # 보이는 제안을 두고 다르게 정하면 버린 것(채택률에 든다)이지만, 숨긴 구역으로의 제안은 본 적이 없어 밀려나기만 한다
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    old_view = get_view(client, bundle.id, bundle.old_document_id)
    unseen_unit, seen_unit = find_unit(old_view, SUMMARY_LINE), find_unit(old_view, BODY_LINE)
    unseen = _add_match_suggestion(bundle, unseen_unit["id"], SUMMARY_LINE)
    seen = _add_match_suggestion(bundle, seen_unit["id"], BODY_LINE)
    _post(client, bundle, find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"])

    for unit in (unseen_unit, seen_unit):
        response = save_group(client, bundle.id, {
            "action": "confirm", "targets": [],
            "units": [{"unit_id": unit["id"], "revision": 1, "disposition": "delete", "reason": "Synthetic: not needed"}],
        })
        assert response.status_code == 200, response.text

    assert _read_adoptions([unseen, seen]) == [("stale", None), ("applied", "rejected")]

# --- 숨긴 구역이 있는 문서의 순서 저장 ---


def _read_c_items(client: TestClient, bundle: MatchBundle) -> list[dict]:
    """결과물 C의 그 새 문서 최상위 줄(보이는 순서)."""
    docs = _get_json(client, bundle, "/outputs/c")["docs"]
    (doc,) = [doc for doc in docs if doc["target_doc_id"] == bundle.target_doc_id]
    return [item for section in doc["sections"] for item in section["items"]]


def _load_stored_order(bundle: MatchBundle) -> list[int]:
    """그 새 문서 최상위 줄의 저장된 차례(order_index) — 결과물 C는 절마다 다시 모아 보이므로 끼운 자리는 이것으로 본다."""

    async def _load(session: AsyncSession) -> list[int]:
        rows = await session.scalars(
            select(TargetSentence.id)
            .where(TargetSentence.target_doc_id == bundle.target_doc_id, TargetSentence.parent_target_id.is_(None))
            .order_by(TargetSentence.order_index, TargetSentence.id)
        )
        return list(rows)

    return run_in_session(_load)


def _put_order(client: TestClient, bundle: MatchBundle, target_ids: Sequence[int]):
    revision = _get_json(client, bundle, "")["revision"]
    return client.put(
        f"/api/bundles/{bundle.id}/targets/order",
        json={"revision": revision, "target_doc_id": bundle.target_doc_id, "items": [{"target_id": i} for i in target_ids]},
        headers=AUTHOR,
    )


def test_hidden_lines_follow_the_shown_line_they_stood_behind() -> None:
    # 지금 순서 1 [2 3] 4 [5] 6에서 2 · 3 · 5가 숨었다 — 보이는 줄을 6 4 1로 정하면 숨긴 줄은 앞에 있던 보이는 줄을 따라간다
    assert merge_hidden_order([1, 2, 3, 4, 5, 6], [6, 4, 1]) == [6, 4, 5, 1, 2, 3]
    # 앞에 보이는 줄이 없던 숨긴 줄은 맨 앞에 남는다
    assert merge_hidden_order([7, 1, 2], [2, 1]) == [7, 2, 1]
    assert merge_hidden_order([1, 2], [2, 1]) == [2, 1]


def test_the_order_of_a_document_with_a_hidden_section_saves_and_unhiding_returns_the_sentences_in_place(
    client: TestClient,
) -> None:
    # Order 화면은 결과물 C의 목록(숨긴 문장 없음)을 보낸다 — 한 번도 순서를 굳히지 않은 문서도 저장된다
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    before = [item["target_id"] for item in _read_c_items(client, bundle)]
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUB)["id"]
    hidden_id = _post(client, bundle, heading_id).json()["id"]
    shown = [item["target_id"] for item in _read_c_items(client, bundle)]
    hidden = [target_id for target_id in before if target_id not in shown]
    assert hidden and len(shown) >= 2

    saved = _put_order(client, bundle, shown)

    assert saved.status_code == 200, saved.text
    assert [item["target_id"] for item in saved.json()["items"]] == shown
    assert [item["target_id"] for item in _read_c_items(client, bundle)] == shown

    assert _delete(client, bundle, hidden_id).status_code == 204

    assert [item["target_id"] for item in _read_c_items(client, bundle)] == before


def test_reordering_keeps_a_hidden_sentence_behind_the_shown_one_it_followed(client: TestClient) -> None:
    # 이미 순서를 굳힌 문서 — 보이는 줄을 뒤집어도 숨긴 문장은 바로 앞에 있던 보이는 줄을 따라간다
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    before = [item["target_id"] for item in _read_c_items(client, bundle)]
    assert _put_order(client, bundle, before).status_code == 200
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUB)["id"]
    hidden_id = _post(client, bundle, heading_id).json()["id"]
    shown = [item["target_id"] for item in _read_c_items(client, bundle)]
    hidden = [target_id for target_id in before if target_id not in shown]
    anchor = before[before.index(hidden[0]) - 1]
    assert anchor in shown

    saved = _put_order(client, bundle, shown[::-1])

    assert saved.status_code == 200, saved.text
    assert _delete(client, bundle, hidden_id).status_code == 204
    expected = []
    for target_id in shown[::-1]:
        expected += [target_id, *hidden] if target_id == anchor else [target_id]
    assert _load_stored_order(bundle) == expected


def test_a_hidden_sentence_sent_in_the_order_is_unknown(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    before = [item["target_id"] for item in _read_c_items(client, bundle)]
    heading_id = find_unit(get_view(client, bundle.id, bundle.new_document_id), SUB)["id"]
    _post(client, bundle, heading_id)
    shown = [item["target_id"] for item in _read_c_items(client, bundle)]
    hidden = sorted(target_id for target_id in before if target_id not in shown)

    response = _put_order(client, bundle, before)

    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert detail["code"] == "order_mismatch" and detail["unknown_target_ids"] == hidden and detail["missing_target_ids"] == []


# --- 한 언어 숫자(진행 숫자 SQL ↔ 요약) ---

KO_PAIRED = "밸브를 켠다."
EN_PAIRED = "Turn on the valve."
KO_ALONE = "합성 기록을 보관한다."
EN_NEW = "Keep the synthetic records."
FIGURE = f"<w:p>{make_drawing_run('image1.png')}</w:p>"
KO_CAPTION = "그림 1 합성 장비 배치도"


def _read_single_language(client: TestClient, bundle: MatchBundle) -> tuple[int, int]:
    """한 언어 숫자의 사본 둘 — 진행 숫자(SQL)와 요약(스냅숏)."""
    return _get_json(client, bundle, "")["progress"]["single_language"], _get_json(client, bundle, "/summary")["single_language"]


def _link(bundle: MatchBundle, unit_id: int, *, new_unit_id: int, decide: bool = False) -> None:
    """Old 단위를 그 New 단위의 새 문장에 잇는다 — 사람 저장은 다른 언어 문장에 잇지 못해 DB에 바로 쓴다. decide면 배정으로 확정한다."""

    async def _write(session: AsyncSession) -> None:
        target_id = await session.scalar(
            select(TargetSentence.id).where(TargetSentence.bundle_id == bundle.id, TargetSentence.new_unit_id == new_unit_id)
        )
        assert target_id is not None
        session.add(TargetSource(target_id=target_id, unit_id=unit_id, seq=0))
        if decide:
            decision = await session.get(UnitDecision, unit_id)
            assert decision is not None
            decision.disposition, decision.status = "assigned", "confirmed"
        await session.commit()

    run_in_session(_write)


def test_single_language_counts_a_line_whose_other_language_sentence_is_hidden_in_both_copies(client: TestClient) -> None:
    # 한국어 줄이 New의 영어 문장에 이어져 한 언어가 아니었다 — 그 문장을 숨기면 미배정처럼 다시 한 언어이고(D10) 두 사본이 같다
    new_body = p(SUMMARY, "Heading1") + p(EN_NEW) + p(BODY, "Heading1") + p(BODY_LINE)
    bundle = make_match_bundle(client, p(KO_PAIRED) + p(EN_PAIRED) + p(KO_ALONE), new_body)
    old_view = get_view(client, bundle.id, bundle.old_document_id)
    assert old_view["document"]["language_layout"] == "ko_en_interleaved"
    alone = find_unit(old_view, KO_ALONE)
    assert alone["pair_id"] is None
    new_view = get_view(client, bundle.id, bundle.new_document_id)
    before = _read_single_language(client, bundle)
    _link(bundle, alone["id"], new_unit_id=find_unit(new_view, EN_NEW)["id"])
    linked = _read_single_language(client, bundle)

    hidden_id = _post(client, bundle, find_unit(new_view, SUMMARY)["id"], confirm=True).json()["id"]
    hidden = _read_single_language(client, bundle)
    assert _delete(client, bundle, hidden_id).status_code == 204

    assert before[0] == before[1] and before[0] >= 1
    assert linked == (before[0] - 1, before[0] - 1)
    assert hidden == before
    assert _read_single_language(client, bundle) == linked


def test_single_language_leaves_out_the_caption_of_a_figure_linked_only_to_a_hidden_section(client: TestClient) -> None:
    # 배정한 그림의 한 언어 캡션은 세지만, 그 그림이 숨긴 곳에만 이어졌으면 미배정처럼 세지 않는다 — 두 사본이 같다
    old_body = p(KO_PAIRED) + p(EN_PAIRED) + FIGURE + p(KO_CAPTION, "Caption")
    new_body = p(SUMMARY, "Heading1") + FIGURE + p(BODY, "Heading1") + p(BODY_LINE)
    bundle = make_match_bundle(client, old_body, new_body, media={"image1.png": TINY_PNG})
    old_view = get_view(client, bundle.id, bundle.old_document_id)
    new_view = get_view(client, bundle.id, bundle.new_document_id)
    figure = next(unit for unit in old_view["units"] if unit["kind"] == "figure")
    new_figure = next(unit for unit in new_view["units"] if unit["kind"] == "figure")
    before = _read_single_language(client, bundle)
    _link(bundle, figure["id"], new_unit_id=new_figure["id"], decide=True)
    assigned = _read_single_language(client, bundle)

    _post(client, bundle, find_unit(new_view, SUMMARY)["id"], confirm=True)

    assert assigned == (before[0] + 1, before[0] + 1)
    assert _read_single_language(client, bundle) == before



# --- 숨긴 문장의 번역 ---


@pytest.mark.usefixtures("clean_ai_jobs")
def test_the_translation_of_a_hidden_sentence_hides_with_it(client: TestClient, fake_ai: FakeAi) -> None:
    # 최상위 문장의 AI 번역은 부모가 없는 제 줄이다 — 출처 문장을 숨기면 결과물 · 요약 · 검토 조건 · 열린 번역 목록에서 함께 빠진다
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    _confirm_identical(client, bundle)
    unit_id = find_unit(get_view(client, bundle.id, bundle.old_document_id), SUMMARY_LINE)["id"]
    translation = translate(client, fake_ai, bundle.id, unit_id)
    assert (translation.origin, translation.parent_target_id, translation.status) == ("translation", None, "ai_suggested")

    def read() -> tuple[bool, int, bool, list[int]]:
        blockers = {item["code"] for item in _get_json(client, bundle, "/review/readiness")["blockers"]}
        return (
            translation.id in {item["target_id"] for item in _read_c_items(client, bundle)},
            _get_json(client, bundle, "/summary")["translated"],
            "targets_ai_suggested" in blockers,
            [row["id"] for row in _get_json(client, bundle, "/translations/open")],
        )

    before = read()
    hidden_id = _hide_summary(client, bundle)
    hidden = read()
    assert _delete(client, bundle, hidden_id).status_code == 204

    assert before == (True, 1, True, [translation.id])
    assert hidden == (False, 0, False, [])
    assert read() == before


# --- 화면이 숨긴 새 문장을 서버와 같게 셈하는 재료 ---


def test_written_rows_name_their_caption_sentences_so_the_screen_hides_them_too(client: TestClient) -> None:
    # 화면은 New 문장 목록으로 숨긴 새 문장을 셈한다(classify-model collectHiddenTargetIds) — 표 · 그림의 캡션 새 문장도 줄에 실려야 서버와 같다
    new_body = p(SUMMARY, "Heading1") + FIGURE + p(KO_CAPTION, "Caption") + p(BODY, "Heading1") + p(BODY_LINE)
    bundle = make_match_bundle(client, p(OLD_ONLY), new_body, media={"image1.png": TINY_PNG})
    _post(client, bundle, find_unit(get_view(client, bundle.id, bundle.new_document_id), SUMMARY)["id"])

    written = _get_json(client, bundle, "/written-sentences")
    hidden = run_in_session(lambda session: load_hidden_target_ids(session, bundle.id))

    (figure,) = [row for row in written if row["kind"] == "figure"]
    assert figure["is_hidden"] and len(figure["caption_target_ids"]) == 1
    assert all(row["caption_target_ids"] == [] for row in written if row["kind"] == "sentence")
    seen_by_screen = {
        target_id
        for row in written if row["is_hidden"]
        for target_id in (row["target_id"], *row["caption_target_ids"], *(cell["target_id"] for cell in (row["table"] or {"cells": []})["cells"]))
    }
    assert seen_by_screen == hidden
