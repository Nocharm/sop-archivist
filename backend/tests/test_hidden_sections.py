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
from app.sop.models import TargetHiddenSection, TargetSentence, Unit
from tests.access_helpers import run_in_session
from tests.ai_fixtures import MatchBundle, make_match_bundle
from tests.docx_factory import p, tbl
from tests.sop_helpers import find_unit, get_view

pytestmark = pytest.mark.usefixtures("clean_sop")

OLD_BODY = p("합성 옛 문장 하나.") + p("합성 옛 문장 둘.")
SUMMARY = "1. 합성 개정 요약"
SUMMARY_LINE = "합성 요약 문장이다."
SUB = "1.1 합성 하위 절"
SUB_LINE = "합성 하위 문장이다."
CELLS = [["합성 항목", "합성 값"], ["합성 압력", "합성 결과"]]
BODY = "2. 합성 본문"
BODY_LINE = "합성 본문 문장이다."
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
