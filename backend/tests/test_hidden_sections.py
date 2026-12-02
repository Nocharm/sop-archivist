"""New 문서 구역 숨기기(F9, 공용 계약 C4) — 숨긴 제목 아래 범위, 숨긴 새 문장 읽기, 숨기기 · 풀기와 되돌리기, 숨긴 곳에만 이어진 Old 줄(D10)."""

from collections.abc import Sequence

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
from app.sop.models import TargetHiddenSection, TargetSentence, TargetSource, Unit, UnitDecision
from tests.access_helpers import run_in_session
from tests.ai_fixtures import MatchBundle, make_match_bundle
from tests.docx_factory import p, tbl
from tests.sop_helpers import AUTHOR, REVIEWER, find_unit, get_view

pytestmark = pytest.mark.usefixtures("clean_sop")

SUMMARY = "1. 합성 개정 요약"
SUMMARY_LINE = "합성 요약 문장이다."
SUB = "1.1 합성 하위 절"
SUB_LINE = "합성 하위 문장이다."
CELLS = [["합성 항목", "합성 값"], ["합성 압력", "합성 결과"]]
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

    # 표 단위의 글은 비었다 — 표 새 문장도 숨긴 것에 든다
    assert _load_target_units(bundle.id, sorted(hidden)) - {""} == {SUMMARY_LINE, SUB_LINE, *CELLS[0], *CELLS[1]}
    (section,) = sections
    assert (section.id, section.heading_unit_id, section.sentence_count) == (hidden_id, find_unit(view, SUMMARY)["id"], 6)
    assert find_unit(view, BODY_LINE)["id"] not in section.unit_ids and find_unit(view, SUB)["id"] in section.unit_ids


def test_a_lower_heading_hides_only_its_own_section(client: TestClient) -> None:
    bundle = make_match_bundle(client, OLD_BODY, NEW_BODY)
    view = get_view(client, bundle.id, bundle.new_document_id)
    _hide(bundle, find_unit(view, SUB)["id"])

    hidden = run_in_session(lambda session: load_hidden_target_ids(session, bundle.id))

    assert _load_target_units(bundle.id, sorted(hidden)) - {""} == {SUB_LINE, *CELLS[0], *CELLS[1]}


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
