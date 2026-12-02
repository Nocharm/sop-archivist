"""하위 따라 잇기 계획(F18, 공용 계약 C6) — 바로 아래 한 단계 찾기, 짝 짓기 차례(번호 → 같은 글 → 비슷 → 차례), 읽기 경로."""

from collections.abc import Sequence
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.children_plan import (
    ChildLine,
    ChildNew,
    ChildOld,
    ChildPair,
    ChildPairOut,
    find_children,
    pair_children,
)
from app.sop.models import TargetSentence
from app.sop.numbering import get_number_tail
from tests.access_helpers import run_in_session
from tests.ai_fixtures import MatchBundle, make_match_bundle
from tests.docx_factory import p, tbl
from tests.sop_helpers import AUTHOR, OUTSIDER, find_unit, get_view, save_group
from tests.test_hidden_sections import _post as hide_section

pytestmark = pytest.mark.usefixtures("clean_sop")

SESSION = "children-plan-test"


# --- 바로 아래 한 단계(순수) ---


def _line(
    unit_id: int, number: str | None = None, *, kind: str = "sentence", level: int | None = None, lang: str = "ko", from_heading: bool = False
) -> ChildLine:
    return ChildLine(id=unit_id, kind=kind, lang=lang, number=number, level=level, from_heading=from_heading)


def test_children_are_the_lines_one_level_below() -> None:
    # 7 › 7.1 › 7.1.1 · 7.1.2 › (7.1.2.1) / 7.2 › 7.2.1 / 8
    lines = [
        _line(1, "7.", kind="heading", level=1), _line(2, "7.1"), _line(3, "7.1.1"), _line(4, "7.1.2"), _line(5, "7.1.2.1"),
        _line(6, "7.2"), _line(7, "7.2.1"), _line(8, "8.", kind="heading", level=1), _line(9, "8.1"),
    ]

    assert find_children(lines, 2) == (3, 4)  # 손자(7.1.2.1)와 옆 절(7.2.1)은 아니다
    assert find_children(lines, 1) == (2, 6)
    assert find_children(lines, 4) == (5,)
    assert find_children(lines, 9) == ()


def test_lines_without_a_number_belong_to_the_nearest_numbered_line_above() -> None:
    # 제목 아래 번호 없는 문장 · 글머리 줄은 그 제목의 하위다 — 하위 제목이 열리면 그 뒤 줄은 그 하위 제목의 것
    lines = [
        _line(1, "5.", kind="heading", level=1), _line(2), _line(3, "•"), _line(4, "5-003"),
        _line(5, None, kind="heading", level=2), _line(6), _line(7, "6.", kind="heading", level=1),
    ]

    assert find_children(lines, 1) == (2, 3, 4, 5)
    assert find_children(lines, 5) == (6,)
    assert find_children(lines, 2) == ()  # 번호도 없고 제목도 아닌 줄은 하위를 열지 않는다


def test_a_skipped_level_is_still_a_child() -> None:
    # 7.1이 없는 문서 — 7.1.1 · 7.1.2는 7 바로 아래에 열린 절이다. 그 아래 7.1.2.1은 손자
    lines = [_line(1, "7"), _line(2, "7.1.1"), _line(3, "7.1.2"), _line(4, "7.1.2.1"), _line(5, "7.2")]

    assert find_children(lines, 1) == (2, 3, 5)


def test_the_twin_of_the_parent_in_the_other_language_does_not_close_its_section() -> None:
    # 한 · 영이 번갈아 나오는 문서 — 영어 "7.1"은 한글 "7.1"의 쌍둥이라 구역을 닫지 않고, 그 아래 줄은 언어와 상관없이 하위다
    # (짝의 두 쪽이 같은 하위를 낸다). 다음 번호는 어느 언어든 구역을 끝낸다
    lines = [
        _line(1, "7.1", lang="ko"), _line(2, "7.1", lang="en"), _line(3, None, lang="neutral"), _line(4, "7.1.1", lang="ko"),
        _line(5, "7.1.1", lang="en"), _line(6, "7.2", lang="ko"), _line(7, "7.2", lang="en"),
    ]

    assert find_children(lines, 1) == (3, 4, 5)
    assert find_children(lines, 2) == (3, 4, 5)


def test_a_section_written_once_in_the_other_language_still_ends_the_section() -> None:
    # "7.2 HPLC"처럼 한글 없이 한 번만 적힌 번호 줄은 영어로 읽힌다 — 건너뛰면 한글 7.1의 하위가 다음 절(7.2.1)까지 샌다
    lines = [
        _line(1, "7.1", lang="ko"), _line(2, "7.1", lang="en"), _line(3, "7.1.1", lang="ko"), _line(4, "7.1.1", lang="en"),
        _line(5, "7.2", lang="en"), _line(6, "7.2.1", lang="ko"), _line(7, "7.2.1", lang="en"), _line(8, "7.3", lang="ko"),
    ]

    assert find_children(lines, 1) == (3, 4)
    assert find_children(lines, 5) == (6, 7)


def test_a_line_read_as_another_language_is_still_a_child() -> None:
    # 한글 문서의 영어로 읽힌 제목("7.1 Calibration")이 부모여도, 한글 부모 아래 영어로 읽힌 줄이어도 하위는 그대로다
    as_parent = [
        _line(1, "7.1", kind="heading", level=2, lang="en"), _line(2, "7.1.1"), _line(3, "7.1.2"),
        _line(4, "7.2", kind="heading", level=2), _line(5), _line(6, lang="en"), _line(7, "8", kind="heading", level=1),
    ]
    as_child = [_line(1, "7.1", kind="heading", level=2), _line(2, "7.1.1", lang="en"), _line(3, "7.1.2"), _line(4, "7.2", kind="heading", level=2)]

    assert find_children(as_parent, 1) == (2, 3)
    assert find_children(as_child, 1) == (2, 3)


def test_a_pair_mate_without_a_number_does_not_close_the_section() -> None:
    # 번호 없는 제목의 한/영 짝("운전" · "Operation")은 번호로 쌍둥이를 알 수 없다 — 짝 상대를 받아 건너뛴다
    lines = [_line(1, kind="heading", level=2), _line(2, kind="heading", level=2, lang="en"), _line(3), _line(4, lang="en"), _line(5, kind="heading", level=2)]

    assert find_children(lines, 1) == ()
    assert find_children(lines, 1, mate_ids=[2]) == (3, 4)


def test_a_list_numbered_again_from_one_stays_inside_the_section() -> None:
    # 제목 "7.1" · "7." 아래 다시 1부터 매긴 본문 목록은 구역을 끝내지 않는다 — 번호 마디 수를 제목 단계와 견주지 않는다
    under_clause = [_line(1, "7.1", kind="heading", level=2), _line(2, "1."), _line(3, "2."), _line(4, "7.2", kind="heading", level=2)]
    under_chapter = [_line(1, "7.", kind="heading", level=1), *(_line(1 + n, f"{n}.") for n in range(1, 10)), _line(11, "8.", kind="heading", level=1)]
    under_sentence = [_line(1, "7.1"), _line(2, "1."), _line(3), _line(4, "2."), _line(5, "7.2")]

    assert find_children(under_clause, 1) == (2, 3)
    # 목록이 길어 "8."에 닿아도 본문 문단은 제목을 닫지 않는다 — 제목 "8."이 닫는다
    assert find_children(under_chapter, 1) == tuple(range(2, 11))
    # 번호 문단 아래에서도 같다 — 목록 항목 아래 줄은 그 항목의 것이고, 다음 번호 문단(7.2)이 끝낸다
    assert find_children(under_sentence, 1) == (2, 4)


def test_headings_without_numbers_nest_by_their_levels() -> None:
    # 번호 없는 제목은 제목 단계로만 끝난다 — 그 아래 번호 문단 "1." "2."는 하위다
    styled = [
        _line(1, kind="heading", level=1), _line(2, kind="heading", level=2), _line(3, "1."), _line(4, "2."),
        _line(5, kind="heading", level=1),
    ]
    leaf = [_line(1, kind="heading"), _line(2), _line(3, "1."), _line(4)]

    assert find_children(styled, 1) == (2,)
    assert find_children(styled, 2) == (3, 4)
    assert find_children(leaf, 1) == (2, 3)


def test_a_heading_clause_turned_into_a_sentence_still_ends_the_section() -> None:
    # 제목 스타일의 긴 조항은 문장이 된다(from_heading) — 제목 "7.1" 뒤의 "7.2 …" 문장이 구역을 끝낸다. 번호 없는 본문 줄은 아니다
    lines = [_line(1, "7.1", kind="heading", level=2), _line(2, "7.1.1"), _line(3), _line(4, "7.2", level=2, from_heading=True), _line(5, "7.2.1")]

    assert find_children(lines, 1) == (2,)
    assert find_children(lines, 4) == (5,)


def test_an_unknown_parent_has_no_children() -> None:
    assert find_children([_line(1, "7.1"), _line(2, "7.1.1")], 99) == ()


@pytest.mark.parametrize(
    ("number", "tail"),
    [("7.1.3", "3"), ("7.1.3.", "3"), ("5-003", "003"), ("a)", "a"), ("A-1-2", "2"), ("3)", "3"), ("•", None), (None, None), ("", None)],
)
def test_number_tail(number: str | None, tail: str | None) -> None:
    assert get_number_tail(number) == tail


# --- 짝 짓기(순수) ---


def _old(unit_id: int, text: str, number: str | None = None, *, lang: str = "ko", linked: int | None = None) -> ChildOld:
    return ChildOld(unit_id=unit_id, lang=lang, text=text, number=number, number_len=len(number or ""), linked_target_id=linked)


def _new(target_id: int, text: str, number: str | None = None, *, lang: str = "ko", is_cell: bool = False) -> ChildNew:
    return ChildNew(target_id=target_id, lang=lang, text=text, number=number, number_len=len(number or ""), is_cell=is_cell)


def _no_similar(old: ChildOld, news: Sequence[ChildNew]) -> list[tuple[int, float]]:
    return []


def _rows(pairs: Sequence[ChildPair]) -> list[tuple[int | None, int | None, str | None, bool, bool]]:
    return [(pair.old_unit_id, pair.target_id, pair.basis, pair.checked, pair.already_linked) for pair in pairs]


def test_pairs_go_by_number_then_same_text_then_similar_then_order() -> None:
    olds = [
        _old(1, "5.1 합성 장비를 준비한다.", "5.1"), _old(2, "• 합성 뚜껑을 닫는다"), _old(3, "합성 프로그램을 고른다."),
        _old(4, "합성 원심분리를 시작한다."),
    ]
    news = [
        _new(14, "합성 시작 단추를 누른다."), _new(13, "합성 운전 프로그램을 선택한다."), _new(12, "합성 뚜껑을 닫는다."),
        _new(11, "2.1 합성 로터와 장비를 준비한다.", "2.1"),
    ]

    def similar(old: ChildOld, candidates: Sequence[ChildNew]) -> list[tuple[int, float]]:
        return [(13, 0.7)] if old.unit_id == 3 and any(new.target_id == 13 for new in candidates) else []

    pairs = pair_children(olds, news, similar)

    assert _rows(pairs) == [
        (1, 11, "number", True, False),  # 번호 끝이 같다(5.1 ↔ 2.1)
        (2, 12, "identical", True, False),  # 글머리 · 끝 마침표만 다르다
        (3, 13, "similar", True, False),  # 하한 이상
        (4, 14, "order", False, False),  # 남은 것은 차례대로 — 꺼 둔다
    ]


def test_similar_pairs_take_the_closest_first() -> None:
    # 앞 줄이 뒤 줄의 더 가까운 짝을 먼저 가져가지 않는다
    olds = [_old(1, "합성 가 문장"), _old(2, "합성 나 문장")]
    news = [_new(11, "합성 다 문장"), _new(12, "합성 라 문장")]
    scores = {1: [(11, 0.6), (12, 0.5)], 2: [(11, 0.9)]}

    pairs = pair_children(olds, news, lambda old, candidates: scores[old.unit_id])

    assert _rows(pairs) == [(1, 12, "similar", True, False), (2, 11, "similar", True, False)]


def test_far_apart_counts_keep_only_the_pairs_with_a_reason() -> None:
    # 3 ↔ 10 — 번호 · 같은 글로 맺은 짝만 세우고 차례 짝은 만들지 않는다. 남은 줄은 짝 없이 실려 화면이 두 수를 센다(F18-R9)
    olds = [_old(1, "7.1.1 합성 가", "7.1.1"), _old(2, "합성 뚜껑을 닫는다."), _old(3, "합성 다른 문장이다.")]
    news = [_new(10 + n, f"7.1.{n} 합성 새 문장 {n}", f"7.1.{n}") for n in range(1, 10)] + [_new(20, "합성 뚜껑을 닫는다")]

    pairs = pair_children(olds, news, _no_similar)

    assert _rows(pairs)[:3] == [(1, 11, "number", True, False), (2, 20, "identical", True, False), (3, None, None, False, False)]
    assert [pair.target_id for pair in pairs[3:]] == [12, 13, 14, 15, 16, 17, 18, 19]
    assert all(pair.old_unit_id is None and pair.basis is None and not pair.checked for pair in pairs[3:])
    assert len([pair for pair in pairs if pair.old_unit_id is not None]) == 3
    assert len([pair for pair in pairs if pair.target_id is not None]) == 10


def test_a_small_difference_still_pairs_in_order() -> None:
    olds = [_old(1, "합성 가 문장"), _old(2, "합성 나 문장")]
    news = [_new(11, "합성 다 문장"), _new(12, "합성 라 문장"), _new(13, "합성 마 문장")]

    assert _rows(pair_children(olds, news, _no_similar)) == [
        (1, 11, "order", False, False), (2, 12, "order", False, False), (None, 13, None, False, False),
    ]


def test_an_already_linked_child_is_listed_but_left_alone() -> None:
    olds = [_old(1, "7.1.1 합성 가", "7.1.1", linked=99), _old(2, "7.1.2 합성 나", "7.1.2")]
    news = [_new(11, "7.1.1 합성 가", "7.1.1"), _new(12, "7.1.2 합성 나", "7.1.2")]

    pairs = pair_children(olds, news, _no_similar)

    # 이미 이은 줄은 제 이음을 적고 짝 짓기에 들지 않는다 — New 7.1.1은 남는다
    assert _rows(pairs) == [(1, 99, None, False, True), (2, 12, "number", True, False), (None, 11, None, False, False)]


def test_weak_same_text_is_not_a_reason() -> None:
    # 너무 짧은 글 · 제외 문구는 같은 글 근거가 아니다(D6) — 차례 짝으로 남아 꺼진다
    olds = [_old(1, "N/A"), _old(2, "합성 해당 사항 없음")]
    news = [_new(11, "N/A"), _new(12, "합성 해당 사항 없음")]

    pairs = pair_children(olds, news, _no_similar, stop_phrases=frozenset({"합성 해당 사항 없음"}))

    assert _rows(pairs) == [(1, 11, "order", False, False), (2, 12, "order", False, False)]


def test_a_pair_that_goes_to_a_table_cell_starts_unchecked() -> None:
    # New 표 칸으로 가는 짝은 근거가 있어도 꺼 둔다(같은 글 판의 D5와 같다) — 칸 하나만 이으면 표를 반만 정한다
    olds = [_old(1, "합성 압력을 잰다."), _old(2, "합성 온도를 잰다.")]
    news = [_new(11, "합성 압력을 잰다", is_cell=True), _new(12, "합성 온도를 잰다")]

    assert _rows(pair_children(olds, news, _no_similar)) == [(1, 11, "identical", False, False), (2, 12, "identical", True, False)]


def test_far_apart_is_counted_within_a_language() -> None:
    # 한글 2 ↔ 2는 차례 짝을 세우고, 영어 1 ↔ 5는 세우지 않는다 — 합쳐 세면(3 ↔ 7) 둘 다 흐려진다
    olds = [_old(1, "합성 가 문장"), _old(2, "합성 나 문장"), _old(3, "Synthetic a", lang="en")]
    news = [_new(11, "합성 다 문장"), _new(12, "합성 라 문장"), *(_new(20 + n, f"Synthetic line {n}", lang="en") for n in range(5))]

    pairs = pair_children(olds, news, _no_similar)

    assert _rows(pairs)[:3] == [(1, 11, "order", False, False), (2, 12, "order", False, False), (3, None, None, False, False)]


def test_languages_do_not_mix() -> None:
    olds = [_old(1, "7.1.1 합성 가", "7.1.1", lang="ko"), _old(2, "7.1.1 Synthetic a", "7.1.1", lang="en")]
    news = [_new(11, "7.1.1 Synthetic a", "7.1.1", lang="en"), _new(12, "7.1.1 합성 가", "7.1.1", lang="ko")]

    assert _rows(pair_children(olds, news, _no_similar)) == [(1, 12, "number", True, False), (2, 11, "number", True, False)]


def test_the_response_row_carries_no_score() -> None:
    assert set(ChildPairOut.model_fields) == {"old_unit_id", "target_id", "basis", "checked", "already_linked"}


# --- 읽기 경로 ---

OLD_BODY = (
    p("7. 합성 운전", "Heading1")
    + p("7.1 합성 운전을 준비한다.")
    + p("7.1.1 합성 로터를 장착한다.")
    + p("7.1.2 합성 뚜껑을 닫는다.")
    + p("7.1.2.1 합성 잠금 소리를 듣는다.")
    + p("7.1.3 합성 운전 프로그램을 고른다.")
    + p("7.1.4 원심분리 개시")
    + p("7.2 합성 운전을 마친다.")
    + p("7.2.1 합성 전원을 끈다.")
)
NEW_BODY = (
    p("2. 합성 운전 절차", "Heading1")
    + p("2.1 합성 운전을 준비한다.")
    + p("2.1.1 합성 로터를 본체에 장착한다.")
    + p("2.1.5 합성 뚜껑을 닫는다")
    + p("2.1.6 합성 운전 프로그램을 선택한다.")
    + p("2.1.7 단추를 길게 누름")
    + p("2.1.7.1 합성 표시등을 본다.")
    + p("2.2 합성 운전을 마친다.")
    + p("2.2.1 합성 전원을 끈다.")
)


def _plan(client: TestClient, bundle_id: int, body: dict[str, int], headers: dict[str, str] = AUTHOR) -> Any:
    return client.post(f"/api/bundles/{bundle_id}/match/children-plan", json=body, headers=headers)


def _load_targets(bundle_id: int) -> dict[str, dict[str, Any]]:
    """묶음의 글 있는 새 문장 — 글 → {id, revision}."""

    async def _load(session: AsyncSession) -> dict[str, dict[str, Any]]:
        rows = await session.execute(
            select(TargetSentence.id, TargetSentence.confirmed_text, TargetSentence.revision).where(
                TargetSentence.bundle_id == bundle_id, TargetSentence.confirmed_text != ""
            )
        )
        return {text: {"id": target_id, "revision": revision} for target_id, text, revision in rows}

    return run_in_session(_load)


class _Fx:
    """옛 문서 · 새 문서 하나씩의 묶음과 글로 찾는 단위 · 새 문장."""

    def __init__(self, client: TestClient, old_body: str = OLD_BODY, new_body: str = NEW_BODY) -> None:
        self.client = client
        self.bundle: MatchBundle = make_match_bundle(client, old_body, new_body)
        self.old_view = get_view(client, self.bundle.id, self.bundle.old_document_id)
        self.new_view = get_view(client, self.bundle.id, self.bundle.new_document_id)
        self.targets = _load_targets(self.bundle.id)

    def old(self, text: str) -> dict:
        return find_unit(self.old_view, text)

    def target(self, text: str) -> dict[str, Any]:
        return self.targets[text]

    def plan(self, old_text: str, new_text: str) -> list[dict]:
        response = _plan(self.client, self.bundle.id, {"old_unit_id": self.old(old_text)["id"], "new_target_id": self.target(new_text)["id"]})
        assert response.status_code == 200, response.text
        return response.json()

    def row(self, old_text: str | None, new_text: str | None, basis: str | None, *, checked: bool, linked: bool = False) -> dict:
        return {
            "old_unit_id": None if old_text is None else self.old(old_text)["id"],
            "target_id": None if new_text is None else self.target(new_text)["id"],
            "basis": basis, "checked": checked, "already_linked": linked,
        }

    def link(self, pairs: Sequence[tuple[str, str]]) -> Any:
        """Old 글 ↔ New 글 짝들을 관계 묶음 저장 한 요청으로 잇는다(화면의 [n줄 잇기]와 같은 요청 꼴)."""
        return save_group(self.client, self.bundle.id, {
            "action": "confirm",
            "units": [{"unit_id": self.old(old_text)["id"], "revision": 1, "disposition": "assigned"} for old_text, _ in pairs],
            "targets": [
                {"key": f"t{index}", "id": self.target(new_text)["id"], "revision": self.target(new_text)["revision"], "source_unit_ids": [self.old(old_text)["id"]]}
                for index, (old_text, new_text) in enumerate(pairs)
            ],
            "undo": {"session": SESSION, "op": "link"},
        })


def test_the_plan_pairs_only_the_level_right_below(client: TestClient) -> None:
    """7.1 ↔ 2.1을 이은 뒤 — 바로 아래 한 단계(7.1.x ↔ 2.1.x)만, 근거 차례대로. 손자(7.1.2.1 · 2.1.7.1)와 옆 절(7.2.x)은 없다."""
    fx = _Fx(client)

    rows = fx.plan("7.1 합성 운전을 준비한다.", "2.1 합성 운전을 준비한다.")

    assert rows == [
        fx.row("7.1.1 합성 로터를 장착한다.", "2.1.1 합성 로터를 본체에 장착한다.", "number", checked=True),
        fx.row("7.1.2 합성 뚜껑을 닫는다.", "2.1.5 합성 뚜껑을 닫는다", "identical", checked=True),
        fx.row("7.1.3 합성 운전 프로그램을 고른다.", "2.1.6 합성 운전 프로그램을 선택한다.", "similar", checked=True),
        fx.row("7.1.4 원심분리 개시", "2.1.7 단추를 길게 누름", "order", checked=False),
    ]
    # 점수는 응답에 없다(AI 층 불변식 11 · G8)
    assert all(set(row) == {"old_unit_id", "target_id", "basis", "checked", "already_linked"} for row in rows)


def test_checked_lines_link_in_one_request_and_undo_once(client: TestClient) -> None:
    """[n줄 잇기] — 체크한 줄만 관계 묶음 저장 한 요청으로 잇고(C3), 되돌리기 한 번에 모두 풀린다. 이은 줄은 다음 계획에서 '이미 이음'."""
    fx = _Fx(client)
    parents = ("7.1 합성 운전을 준비한다.", "2.1 합성 운전을 준비한다.")
    before = fx.plan(*parents)
    checked = [
        ("7.1.1 합성 로터를 장착한다.", "2.1.1 합성 로터를 본체에 장착한다."),
        ("7.1.2 합성 뚜껑을 닫는다.", "2.1.5 합성 뚜껑을 닫는다"),
        ("7.1.3 합성 운전 프로그램을 고른다.", "2.1.6 합성 운전 프로그램을 선택한다."),
    ]

    saved = fx.link(checked)
    after = fx.plan(*parents)
    undone = client.post(f"/api/bundles/{fx.bundle.id}/decisions/undo", json={"session": SESSION}, headers=AUTHOR)

    assert saved.status_code == 200, saved.text
    assert after == [
        *(fx.row(old_text, new_text, None, checked=False, linked=True) for old_text, new_text in checked),
        fx.row("7.1.4 원심분리 개시", "2.1.7 단추를 길게 누름", "order", checked=False),
    ]
    assert undone.status_code == 200, undone.text
    assert fx.plan(*parents) == before


def test_linking_a_child_offers_its_own_children_next(client: TestClient) -> None:
    """하위 하나를 이으면 그 줄에 다시 걸린다(F18-R7) — 한 단계씩 내려간다."""
    fx = _Fx(client)

    rows = fx.plan("7.1.2 합성 뚜껑을 닫는다.", "2.1.7 단추를 길게 누름")

    # 번호 끝이 같다(…2.1 ↔ …7.1) — 부모 번호가 달라도 끝 마디로 견준다
    assert rows == [fx.row("7.1.2.1 합성 잠금 소리를 듣는다.", "2.1.7.1 합성 표시등을 본다.", "number", checked=True)]


def test_a_decided_child_is_skipped(client: TestClient) -> None:
    """이미 삭제로 정한 하위 줄은 계획에 들지 않는다(Review Focus 2) — 확정을 덮어쓰지 않는다."""
    fx = _Fx(client)
    deleted = fx.old("7.1.1 합성 로터를 장착한다.")
    response = save_group(client, fx.bundle.id, {
        "action": "confirm", "units": [{"unit_id": deleted["id"], "revision": 1, "disposition": "delete", "reason": "합성 사유"}], "targets": [],
    })
    assert response.status_code == 200, response.text

    rows = fx.plan("7.1 합성 운전을 준비한다.", "2.1 합성 운전을 준비한다.")

    assert deleted["id"] not in {row["old_unit_id"] for row in rows}
    assert fx.row("7.1.2 합성 뚜껑을 닫는다.", "2.1.5 합성 뚜껑을 닫는다", "identical", checked=True) in rows


def test_a_new_section_can_stand_in_for_the_new_line(client: TestClient) -> None:
    """이미 올린 New 문서의 제목은 이을 대상이 아니다 — 절(제목 단위)을 골라 그 아래 문장을 하위로 삼는다(F18-R2). 새로 올린 문서도 이 길은 같다."""
    fx = _Fx(client)
    heading = find_unit(fx.new_view, "2. 합성 운전 절차")

    response = _plan(client, fx.bundle.id, {"old_unit_id": fx.old("7. 합성 운전")["id"], "new_heading_unit_id": heading["id"]})

    assert response.status_code == 200, response.text
    assert response.json() == [
        fx.row("7.1 합성 운전을 준비한다.", "2.1 합성 운전을 준비한다.", "number", checked=True),
        fx.row("7.2 합성 운전을 마친다.", "2.2 합성 운전을 마친다.", "number", checked=True),
    ]


def test_a_new_sub_heading_is_a_child_line(client: TestClient) -> None:
    """새로 올린 New 문서는 제목도 새 문장이다(F8) — 이은 제목의 하위 제목이 번호로 짝지어지고, 문장처럼 한 요청으로 잇는다."""
    old_body = p("7. 합성 운전", "Heading1") + p("7.1 합성 운전 준비", "Heading2") + p("7.2 합성 운전 종료", "Heading2")
    new_body = p("2. 합성 운전 절차", "Heading1") + p("2.1 합성 운전 준비", "Heading2") + p("2.2 합성 운전 마무리", "Heading2")
    fx = _Fx(client, old_body, new_body)

    rows = fx.plan("7. 합성 운전", "2. 합성 운전 절차")

    assert rows == [
        fx.row("7.1 합성 운전 준비", "2.1 합성 운전 준비", "number", checked=True),
        fx.row("7.2 합성 운전 종료", "2.2 합성 운전 마무리", "number", checked=True),
    ]
    saved = save_group(client, fx.bundle.id, {
        "action": "confirm",
        "units": [{"unit_id": row["old_unit_id"], "revision": 1, "disposition": "assigned"} for row in rows],
        "targets": [
            {"key": f"t{index}", "id": row["target_id"], "revision": 1, "kind": "heading", "source_unit_ids": [row["old_unit_id"]]}
            for index, row in enumerate(rows)
        ],
    })
    assert saved.status_code == 200, saved.text
    assert {(target["kind"], target["status"]) for target in saved.json()["targets"]} == {("heading", "confirmed")}
    assert fx.plan("7. 합성 운전", "2. 합성 운전 절차") == []  # 열린 New 하위 줄이 남지 않았다


def test_hidden_sections_are_left_out_and_table_cells_are_in(client: TestClient) -> None:
    """숨긴 구역의 문장은 하위가 아니고(F9), New 표 칸 새 문장은 하위다(F5)."""
    old_body = p("3. 합성 점검", "Heading1") + p("합성 압력을 잰다.") + p("합성 온도를 잰다.") + p("합성 결과를 적는다.")
    new_body = (
        p("4. 합성 점검", "Heading1") + p("합성 결과를 적는다.") + tbl([["합성 항목", "합성 압력을 잰다"]])
        + p("4.1 합성 숨길 절", "Heading2") + p("합성 온도를 잰다.")
    )
    fx = _Fx(client, old_body, new_body)
    body = {"old_unit_id": fx.old("3. 합성 점검")["id"], "new_heading_unit_id": find_unit(fx.new_view, "4. 합성 점검")["id"]}
    cell = fx.target("합성 압력을 잰다")

    shown = _plan(client, fx.bundle.id, body).json()
    hidden = hide_section(client, fx.bundle, find_unit(fx.new_view, "4.1 합성 숨길 절")["id"], confirm=True)
    after = _plan(client, fx.bundle.id, body).json()

    assert hidden.status_code == 201, hidden.text
    # 표 칸으로 가는 짝은 근거(같은 글)가 있어도 꺼진 채 온다(D5)
    assert fx.row("합성 압력을 잰다.", "합성 압력을 잰다", "identical", checked=False) in shown and cell["id"] in {row["target_id"] for row in shown}
    assert fx.row("합성 결과를 적는다.", "합성 결과를 적는다.", "identical", checked=True) in shown
    # 하위 제목 아래 문장은 한 단계 더 아래라 처음부터 하위가 아니다. 새로 올린 문서는 하위 제목 자신이 New 하위 줄이고(F8),
    # 그 절을 숨기면 제목 새 문장도 숨어 그 줄만 계획에서 빠진다
    sub = fx.target("4.1 합성 숨길 절")["id"]
    assert fx.target("합성 온도를 잰다.")["id"] not in {row["target_id"] for row in shown}
    assert sub in {row["target_id"] for row in shown}
    assert after == [row for row in shown if row["target_id"] != sub]

    # 숨긴 절이 바로 그 New 절이면 그 아래 문장은 하위가 아니다
    inner = {"old_unit_id": fx.old("3. 합성 점검")["id"], "new_heading_unit_id": find_unit(fx.new_view, "4.1 합성 숨길 절")["id"]}
    assert [row["target_id"] for row in _plan(client, fx.bundle.id, inner).json() if row["target_id"] is not None] == []


def test_a_paired_parent_brings_the_children_of_both_languages(client: TestClient) -> None:
    """한 · 영이 번갈아 나오는 문서 — 한글 7.1만 보내도 짝 상대(영어 7.1)의 하위까지 낸다. 짝은 언어끼리 맺는다(화면이 짝째 한 줄로 묶는다, F1)."""
    old_body = (
        p("7.1 합성 운전을 준비한다.") + p("7.1 Prepare the synthetic run.")
        + p("7.1.1 합성 로터를 장착한다.") + p("7.1.1 Mount the synthetic rotor.")
        + p("7.2 합성 운전을 마친다.") + p("7.2 Finish the synthetic run.")
    )
    new_body = (
        p("2.1 합성 운전을 준비한다.") + p("2.1 Prepare the synthetic run.")
        + p("2.1.1 합성 로터를 본체에 장착한다.") + p("2.1.1 Mount the synthetic rotor on the body.")
        + p("2.2 합성 운전을 마친다.") + p("2.2 Finish the synthetic run.")
    )
    fx = _Fx(client, old_body, new_body)

    rows = fx.plan("7.1 합성 운전을 준비한다.", "2.1 합성 운전을 준비한다.")

    assert rows == [
        fx.row("7.1.1 합성 로터를 장착한다.", "2.1.1 합성 로터를 본체에 장착한다.", "number", checked=True),
        fx.row("7.1.1 Mount the synthetic rotor.", "2.1.1 Mount the synthetic rotor on the body.", "number", checked=True),
    ]


def test_a_number_column_of_a_new_table_is_not_a_number_reason(client: TestClient) -> None:
    """New 표의 숫자 칸("1" "2")은 그 표 안의 번호다 — Old 3.1 ↔ 칸 행 1을 번호 근거로 켜지 않는다. 칸으로 가는 짝은 모두 꺼진 채 온다."""
    old_body = p("3. 합성 점검", "Heading1") + p("3.1 합성 밸브를 연다.") + p("3.2 합성 밸브를 닫는다.")
    new_body = p("4. 합성 점검", "Heading1") + tbl([["1", "합성 점검 항목 가"], ["2", "합성 점검 항목 나"]])
    fx = _Fx(client, old_body, new_body)
    body = {"old_unit_id": fx.old("3. 합성 점검")["id"], "new_heading_unit_id": find_unit(fx.new_view, "4. 합성 점검")["id"]}

    rows = _plan(client, fx.bundle.id, body).json()

    paired = [row for row in rows if row["old_unit_id"] is not None and row["target_id"] is not None]
    assert {row["target_id"] for row in rows} >= {fx.target("합성 점검 항목 가")["id"], fx.target("합성 점검 항목 나")["id"]}
    assert paired and all(row["basis"] != "number" and not row["checked"] for row in paired), rows


def test_a_list_numbered_again_under_a_heading_is_planned(client: TestClient) -> None:
    """제목 "7." 아래 다시 1부터 매긴 목록도 하위다 — 번호 끝으로 맞춘다(구역이 곧바로 끝나 계획이 비지 않는다)."""
    old_body = p("7. 합성 운전", "Heading1") + p("1. 합성 로터를 장착한다.") + p("2. 합성 뚜껑을 닫는다.") + p("8. 합성 기록", "Heading1") + p("1. 합성 기록을 남긴다.")
    new_body = p("2. 합성 운전 절차", "Heading1") + p("1. 합성 로터를 본체에 장착한다.") + p("2. 합성 덮개를 닫는다.") + p("3. 합성 기록 절차", "Heading1") + p("1. 합성 일지를 쓴다.")
    fx = _Fx(client, old_body, new_body)
    body = {"old_unit_id": fx.old("7. 합성 운전")["id"], "new_heading_unit_id": find_unit(fx.new_view, "2. 합성 운전 절차")["id"]}

    rows = _plan(client, fx.bundle.id, body).json()

    assert rows == [
        fx.row("1. 합성 로터를 장착한다.", "1. 합성 로터를 본체에 장착한다.", "number", checked=True),
        fx.row("2. 합성 뚜껑을 닫는다.", "2. 합성 덮개를 닫는다.", "number", checked=True),
    ]


def test_the_request_names_exactly_one_new_side(client: TestClient) -> None:
    fx = _Fx(client)
    old_id = fx.old("7.1 합성 운전을 준비한다.")["id"]
    target_id = fx.target("2.1 합성 운전을 준비한다.")["id"]
    heading_id = find_unit(fx.new_view, "2. 합성 운전 절차")["id"]

    assert _plan(client, fx.bundle.id, {"old_unit_id": old_id}).status_code == 422
    assert _plan(client, fx.bundle.id, {"old_unit_id": old_id, "new_target_id": target_id, "new_heading_unit_id": heading_id}).status_code == 422
    missing = _plan(client, fx.bundle.id, {"old_unit_id": 999_999, "new_target_id": target_id})
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "unit_not_found")
    gone = _plan(client, fx.bundle.id, {"old_unit_id": old_id, "new_target_id": 999_999})
    assert (gone.status_code, gone.json()["detail"]["code"]) == (404, "target_not_found")
    # New 쪽 단위를 Old로 보내면 없는 단위다(다른 쪽 문서를 읽지 않는다)
    swapped = _plan(client, fx.bundle.id, {"old_unit_id": heading_id, "new_target_id": target_id})
    assert swapped.status_code == 404
    assert _plan(client, fx.bundle.id, {"old_unit_id": old_id, "new_target_id": target_id}, headers=OUTSIDER).status_code == 404
