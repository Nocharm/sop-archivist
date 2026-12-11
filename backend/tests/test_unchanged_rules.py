"""바뀌지 않음 판정 · 줄 맞추기 · 실효 상태(N10-T1 · T2 · T3의 순수 부분) — 글은 모두 합성이다."""

from dataclasses import dataclass

import pytest

from app.sop.change_summary import get_display_text
from app.sop.unchanged_rules import (
    BASIS_CONTAINED,
    BASIS_NONE,
    BASIS_ORDER,
    BASIS_SAME,
    BASIS_WEAK,
    CONTAINED_MIN_CHARS,
    CompareLine,
    Judgement,
    Pair,
    TobeIndex,
    align_lines,
    align_with_judgement,
    judge_unchanged,
    make_compare_line,
    make_stored_compare_line,
    is_changed_without_justification,
    read_effective_state,
)

ZERO = "Zero the balance after warm-up."
WAIT = "Wait until the display is stable."
CLEAN = "Clean the pan with a soft brush."
RECORD = "Record the zero value in the logbook."


def _lines(*texts: str, lang: str = "en", start: int = 1) -> list[CompareLine]:
    return [make_compare_line(start + at, lang, text) for at, text in enumerate(texts)]


def _judge(asis: list[CompareLine], tobe: list[CompareLine]) -> tuple[str, int, int]:
    judgement = judge_unchanged(asis, tobe)
    return judgement.state, judgement.matched, judgement.total


# --- N10-T1 judge_unchanged ---


@pytest.mark.parametrize(
    ("asis", "tobe", "expected"),
    [
        pytest.param([ZERO, WAIT, CLEAN], [ZERO, WAIT, CLEAN], ("same", 3, 3), id="same"),
        pytest.param([ZERO, WAIT, CLEAN], [ZERO, "Wait until the display is steady.", CLEAN], ("changed", 2, 3), id="changed"),
        pytest.param([ZERO, WAIT, CLEAN], [ZERO, WAIT, CLEAN, RECORD], ("same", 3, 3), id="more-tobe-lines"),
        pytest.param([ZERO, ZERO], [ZERO], ("changed", 1, 2), id="same-text-twice-one-tobe"),
        pytest.param([ZERO, ZERO], [ZERO, WAIT, ZERO], ("same", 2, 2), id="same-text-twice-two-tobe"),
        pytest.param(["Note", "-", "N/A", ZERO], [ZERO], ("same", 1, 1), id="weak-lines-are-not-counted"),
        pytest.param(["Note"], [WAIT], ("empty", 0, 0), id="only-weak-is-empty"),
        # AC3 - 끝 마침표 · 번호 · 따옴표 모양만 다르면 같다
        pytest.param(["7.4.1 Check the “label” on the balance."], ['Check the "label" on the balance'], ("same", 1, 1), id="period-number-quotes"),
        # 경계만 다름 - 한 문단 → 두 줄, 두 줄 → 한 문단
        pytest.param([f"{ZERO} {WAIT}"], [ZERO, WAIT], ("same", 1, 1), id="one-paragraph-into-two"),
        pytest.param([ZERO, WAIT], [f"{ZERO} {WAIT}"], ("same", 2, 2), id="two-lines-into-one"),
        # 15자 미만은 contained 길을 쓰지 않는다
        pytest.param(["Purpose"], ["Purpose and scope of the synthetic work"], ("changed", 0, 1), id="short-not-contained"),
        # 한 To-be 글자 범위를 두 As-is 줄이 겹쳐 쓰지 않는다
        pytest.param(["Close the main valve slowly", "Close the main valve slowly"], ["Close the main valve slowly and wait."], ("changed", 1, 2), id="no-overlap"),
        # 이미 같은 글로 맺은 To-be 줄은 이은 글에서 빠진다 - 그 줄을 건너 이어 붙지도 않는다
        pytest.param([ZERO, f"{ZERO} {WAIT}"], [ZERO, WAIT], ("changed", 1, 2), id="exact-match-is-used-up"),
        # 낱말 경계 - "log"는 "logbook" 안에서 맺히지 않는다(뒤 글자가 낱말이면 다음 자리를 찾는다)
        pytest.param(["Record the value in the log."], ["Record the value in the logbook immediately."], ("changed", 0, 1), id="no-hit-inside-a-word"),
        pytest.param(["Record the value in the log."], ["Record the value in the logbook first. Record the value in the log."], ("same", 1, 1), id="the-next-hit-on-a-word-edge"),
        pytest.param(["Record the value in the log."], ["Record the value in the log, then sign it."], ("same", 1, 1), id="punctuation-after-is-an-edge"),
        pytest.param(["value in the log here"], ["Revalue in the log here now."], ("changed", 0, 1), id="a-letter-before-is-not-an-edge"),
    ],
)
def test_judge_unchanged(asis: list[str], tobe: list[str], expected: tuple[str, int, int]) -> None:
    assert _judge(_lines(*asis), _lines(*tobe, start=100)) == expected


def test_contained_marks_its_basis_and_weak_lines_are_marked() -> None:
    judgement = judge_unchanged(_lines(f"{ZERO} {WAIT}", "Note", CLEAN), _lines(ZERO, WAIT, CLEAN, start=100))

    assert judgement.bases == (BASIS_CONTAINED, BASIS_WEAK, BASIS_SAME)


def test_the_contained_floor_is_fifteen_characters() -> None:
    fourteen = "Abcdefg hijklm"  # 정규화 글 14자
    fifteen = "Abcdefg hijklmn"
    assert len(fourteen) == CONTAINED_MIN_CHARS - 1 and len(fifteen) == CONTAINED_MIN_CHARS

    assert _judge(_lines(fourteen), _lines(f"{fourteen} and more", start=100))[0] == "changed"
    assert _judge(_lines(fifteen), _lines(f"{fifteen} and more", start=100))[0] == "same"


def test_one_index_serves_many_rows_without_leaking_their_state() -> None:
    index = TobeIndex(_lines(ZERO, WAIT, start=100))

    first = judge_unchanged(_lines(ZERO), index)
    second = judge_unchanged(_lines(ZERO, f"{ZERO} {WAIT}"), index)
    third = judge_unchanged(_lines(f"{ZERO} {WAIT}"), index)

    assert (first.state, first.partners) == ("same", (0,))
    assert (second.state, second.matched, second.total) == ("changed", 1, 2)
    assert (third.state, third.bases) == ("same", (BASIS_CONTAINED,))


def test_lines_are_compared_within_their_own_language() -> None:
    ko = "합성 노즐 마개를 천천히 연다."
    asis_ko = _lines(ko, lang="ko")

    assert _judge(asis_ko, _lines(ko, lang="en", start=100))[0] == "changed"
    assert _judge(asis_ko, _lines(ko, lang="ko", start=100))[0] == "same"
    # 대체 언어(출력 언어 줄이 없어 영어로 보인 As-is)는 영어 To-be와 견준다
    assert _judge(_lines(ZERO, lang="en"), [*_lines(ZERO, lang="ko", start=100), *_lines(ZERO, lang="en", start=200)])[0] == "same"


def test_a_neutral_line_follows_the_language_before_it() -> None:
    asis = [*_lines(ZERO, lang="en"), make_compare_line(2, "neutral", "0.0000 g ± 0.0001 g reading")]

    assert _judge(asis, _lines(ZERO, "0.0000 g ± 0.0001 g reading", lang="en", start=100)) == ("same", 2, 2)
    assert _judge(asis, [*_lines(ZERO, lang="en", start=100), *_lines("0.0000 g ± 0.0001 g reading", lang="ko", start=200)])[0] == "changed"


def test_a_line_about_another_tank_is_changed() -> None:
    # 줄 머리의 설비 번호는 단계 라벨이 아니다 — 탱크가 바뀐 줄이 "바뀌지 않음"이 되면 안 된다
    asis = _lines("TK-101 Open the synthetic drain valve.")

    assert _judge(asis, _lines("TK-102 Open the synthetic drain valve.", start=100)) == ("changed", 0, 1)
    assert _judge(asis, _lines("TK-101 Open the synthetic drain valve.", start=100)) == ("same", 1, 1)


def test_the_number_of_the_line_is_cut_before_comparing() -> None:
    asis = [make_compare_line(1, "en", "7.4.1Zero the balance after warm-up.", number_len=5)]

    assert _judge(asis, _lines(ZERO, start=100)) == ("same", 1, 1)


# --- N10-T2 align_lines ---


def _pairs(pairs: list[Pair]) -> list[tuple[int | None, int | None, str]]:
    return [(pair.asis_index, pair.tobe_index, pair.basis) for pair in pairs]


def test_align_anchors_the_longest_same_text_chain_and_fills_the_gaps_in_order() -> None:
    # a1=t1, a3=t3, a5=t5가 닻. a4는 t2와도 같은 글이지만 차례를 거슬러 닻에서 빠진다(그림 N10-3)
    t = ["T1 first synthetic line", "T2 second synthetic line", "T3 third synthetic line", "T4 fourth synthetic line", "T5 fifth synthetic line", "T6 sixth synthetic line"]
    asis = _lines(t[0], "A2 another synthetic line", t[2], t[1], t[4])

    assert _pairs(align_lines(asis, _lines(*t, start=100))) == [
        (0, 0, BASIS_SAME),
        (1, 1, BASIS_ORDER),
        (2, 2, BASIS_SAME),
        (3, 3, BASIS_ORDER),
        (4, 4, BASIS_SAME),
        (None, 5, BASIS_NONE),
    ]


def test_align_leaves_the_longer_side_of_a_gap_unpaired() -> None:
    asis = _lines(ZERO, "Changed one", "Changed two", CLEAN)
    tobe = _lines(ZERO, "Other one", CLEAN, RECORD, start=100)

    assert _pairs(align_lines(asis, tobe)) == [
        (0, 0, BASIS_SAME), (1, 1, BASIS_ORDER), (2, None, BASIS_NONE), (3, 2, BASIS_SAME), (None, 3, BASIS_NONE),
    ]


def test_align_pairs_only_within_a_language() -> None:
    asis = [*_lines("합성 첫 줄이다.", lang="ko"), *_lines(ZERO, lang="en", start=2)]
    tobe = [*_lines(ZERO, lang="en", start=100), *_lines("합성 다른 줄이다.", lang="ko", start=200)]

    assert _pairs(align_lines(asis, tobe)) == [(0, 1, BASIS_ORDER), (1, 0, BASIS_SAME)]


def test_compare_shows_swapped_same_lines_as_the_judgement_paired_them() -> None:
    # 같은 글 둘이 차례만 바뀌었다 - 판정은 2/2 같음, 비교 보기도 둘 다 same(한쪽이 짝 없음이 되지 않게)
    asis, tobe = _lines(ZERO, CLEAN), _lines(CLEAN, ZERO, start=100)
    judgement = judge_unchanged(asis, tobe)

    pairs = _pairs(align_with_judgement(asis, tobe, judgement))

    assert judgement.state == "same"
    assert sorted(pair for pair in pairs if pair[2] == BASIS_SAME) == [(0, 1, BASIS_SAME), (1, 0, BASIS_SAME)]
    assert all(pair[2] == BASIS_SAME for pair in pairs)


def test_compare_marks_a_contained_line() -> None:
    asis, tobe = _lines(f"{ZERO} {WAIT}"), _lines(ZERO, WAIT, start=100)

    pairs = _pairs(align_with_judgement(asis, tobe, judge_unchanged(asis, tobe)))

    assert pairs[0] == (0, 0, BASIS_CONTAINED)


def test_align_without_any_same_text_pairs_in_order() -> None:
    assert _pairs(align_lines(_lines("One a", "Two b"), _lines("Uno", start=100))) == [(0, 0, BASIS_ORDER), (1, None, BASIS_NONE)]


# --- N10-T3 실효 상태 ---


@dataclass(frozen=True)
class _Row:
    unchanged_override: str | None
    change_summary: str = ""


@pytest.mark.parametrize(
    ("override", "machine", "expected"),
    [
        (None, "same", "same"),
        (None, "changed", "changed"),
        (None, "empty", "same"),
        ("changed", "same", "changed"),
        ("unchanged", "changed", "same"),
    ],
)
def test_effective_state_follows_the_human_override(override: str | None, machine: str, expected: str) -> None:
    judgement = Judgement(state=machine, matched=0, total=0, bases=())

    assert read_effective_state(_Row(override), judgement) == expected


def test_an_old_human_summary_no_longer_changes_the_state() -> None:
    # 사용자 결정 2026-12-06: Change summary는 기계가 계산한다 - 옛 사람 요약 글은 실효 상태를 바꾸지 않는다(전에는 글을 쓰면 바뀜)
    same = Judgement(state="same", matched=1, total=1, bases=())

    assert read_effective_state(_Row(None, "Wording."), same) == "same"
    assert read_effective_state(_Row("changed", ""), same) == "changed"


@pytest.mark.parametrize(
    ("state", "justification", "expected"),
    [("changed", "", True), ("changed", "  ", True), ("changed", "Wording.", False), ("same", "", False), (None, "", False)],
)
def test_a_changed_row_without_a_justification_is_flagged(state: str | None, justification: str, expected: bool) -> None:
    # 남은 일 changedNoJustification · 거름 "사유 없음"의 판정 하나 - 판정하지 않은 Deleted · N/A 행(None)은 세지 않는다
    assert is_changed_without_justification(state, justification) is expected


# --- 아이콘 토큰을 이름째 견준다(N6-R8) ---

ICON_A, ICON_B = "a" * 32, "b" * 32
GLOVES = "Wear gloves when handling the reagent."


def _icon_line(line_id: int | None, md5: str, names: dict[str, str], *, number_len: int = 0, text: str = GLOVES) -> CompareLine:
    return make_compare_line(line_id, "en", text, number_len, icon_tokens=[{"at": 0, "md5": md5}], names=names)


def test_icons_with_the_same_name_compare_equal_even_across_pictures() -> None:
    names = {ICON_A: "Caution", ICON_B: "Caution"}

    assert _judge([_icon_line(1, ICON_A, names)], [_icon_line(None, ICON_B, names)])[0] == "same"


def test_icons_with_different_names_or_unnamed_pictures_make_the_line_changed() -> None:
    assert _judge([_icon_line(1, ICON_A, {ICON_A: "Caution"})], [_icon_line(None, ICON_B, {ICON_B: "Safety"})])[0] == "changed"
    assert _judge([_icon_line(1, ICON_A, {})], [_icon_line(None, ICON_B, {})])[0] == "changed"  # 이름 없는 토큰끼리는 MD5로
    assert _judge([_icon_line(1, ICON_A, {})], [_icon_line(None, ICON_A, {})])[0] == "same"
    assert _judge([_icon_line(1, ICON_A, {ICON_A: "Caution"})], _lines(GLOVES))[0] == "changed"  # ⚠ 장갑 착용 ≠ 장갑 착용


def test_an_icon_before_the_number_stays_after_the_number_range() -> None:
    asis = _icon_line(1, ICON_A, {ICON_A: "Caution"}, number_len=5, text="7.4.1 " + GLOVES)

    assert asis.key == f"[Caution] {GLOVES[:-1]}"
    assert asis.text == "7.4.1 " + GLOVES  # 비교 보기는 줄 글 그대로


@dataclass(frozen=True)
class _Stored:
    id: int
    lang: str
    text: str
    number_hidden_len: int = 0
    icon_tokens: tuple = ()


def test_a_head_line_compares_by_its_title_on_both_sides() -> None:
    # 대표 줄의 번호(조항 · Chapter · 단계)는 재구성으로 바뀐다 — 두 쪽이 같은 함수로 번호를 뗀 제목(build_paragraph_title)만 견준다
    clause = make_stored_compare_line(_Stored(1, "ko", "7.6 시약 준비"), title_of=("7.6", "clause"))
    chapter = make_stored_compare_line(_Stored(2, "ko", "Chapter 3. 시약 준비"), title_of=("Chapter 3", "chapter"))
    auto = make_stored_compare_line(_Stored(3, "ko", "4.1시약 준비", number_hidden_len=3), title_of=("4.1", "clause"))
    not_head = make_stored_compare_line(_Stored(4, "ko", "Chapter 3. 시약 준비"))
    content_head = make_stored_compare_line(_Stored(5, "ko", "1) 시약 준비"), title_of=("1", "front_number"))

    assert clause.key == chapter.key == auto.key == "시약 준비"
    assert not_head.key != chapter.key  # 대표 줄이 아니면 번호째 견준다
    assert content_head.key == "시약 준비"  # 내용 문단(글자 · 줄 앞 번호 · 번호 없음)의 대표 줄은 보통 줄처럼
    assert chapter.text == "Chapter 3. 시약 준비"  # 비교 보기 · Change summary는 원문 줄을 그대로 받는다


def test_a_leading_amount_read_as_a_number_is_compared_and_shown() -> None:
    # 번호 칸은 "0.1"을 조항 번호로 읽는다 — 저장된 번호는 그대로 두고 견줄 글 · 비교 보기에서만 값으로 남긴다
    old = make_stored_compare_line(_Stored(1, "ko", "0.1 N 합성 염산을 가한다.", number_hidden_len=3))
    same = make_stored_compare_line(_Stored(2, "ko", "0.1 N 합성 염산을 가한다.", number_hidden_len=3))
    other = make_stored_compare_line(_Stored(3, "ko", "0.5 N 합성 염산을 가한다.", number_hidden_len=3))

    assert judge_unchanged([old], [same]).state == "same"
    assert judge_unchanged([old], [other]).state == "changed"
    assert get_display_text(old) == "0.1 N 합성 염산을 가한다."
    # 제목의 번호는 재구성으로 바뀐다 — 0으로 시작해도 뗀다
    assert make_stored_compare_line(_Stored(4, "ko", "0.1 시약 준비", number_hidden_len=3), title_of=("0.1", "clause")).key == "시약 준비"


def test_a_sentence_head_line_compares_as_an_ordinary_line() -> None:
    # 문장인 대표 줄은 제목이 아니라 내용이다 — 번호 떼기는 보통 줄과 같다(normalize_identity가 타자 번호만 뗀다)
    sentence = make_stored_compare_line(_Stored(1, "ko", "Chapter 3. 합성 노즐을 점검한다."), title_of=("Chapter 3", "chapter"))
    plain = make_stored_compare_line(_Stored(2, "ko", "Chapter 3. 합성 노즐을 점검한다."))

    assert sentence.key == plain.key != "합성 노즐을 점검한다"


def test_a_head_line_icon_before_the_title_stays_with_the_title() -> None:
    icon = ({"at": 0, "md5": "a" * 32},)
    names = {"a" * 32: "Safety"}

    head = make_stored_compare_line(_Stored(1, "ko", "Chapter 3. 시약 준비", icon_tokens=icon), title_of=("Chapter 3", "chapter"), names=names)
    plain = make_stored_compare_line(_Stored(2, "ko", "시약 준비", icon_tokens=icon), names=names)

    assert head.key == plain.key
