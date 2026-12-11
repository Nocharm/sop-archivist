"""Same-text normalization (F6-R1, shared contract C2): what counts as the same sentence and which texts are too weak to offer."""

import pytest

from app.sop.identity_text import (
    IDENTITY_MIN_CHARS,
    get_identity_key,
    is_identity_too_weak,
    normalize_identity,
    normalize_stop_phrase,
    normalize_wording,
)

STOP_PHRASES = frozenset({"n/a", "해당 없음", "not applicable", "없음"})


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("1.1 Record the log.", "Record the log"),
        ("7.1.3 Record the log.", "Record the log"),
        ("• 기록한다.", "기록한다"),
        ("- 기록한다", "기록한다"),
        ("· 기록한다", "기록한다"),
        ("■ 기록한다", "기록한다"),
        ("C-1 Check", "Check"),
        ("C-12 Check", "D-3 Check"),
        ("C-1-2 Check", "Check"),
        ("a) Check", "Check"),
        ("① Check", "Check"),
        ("①Check", "Check"),
        ("(1) Check", "Check"),
        ("Record   the\tlog", "Record the log"),
        ("  Record the log  ", "Record the log"),
        ("Record　the log", "Record the log"),  # ideographic space
        ("Record the log", "Record the log"),  # no-break space
        ("Rec​ord the log", "Record the log"),  # zero-width space is not a gap
        ("“Ready” is shown", '"Ready" is shown'),
        ("the operator’s log", "the operator's log"),
        ("2–8 °C", "2-8 °C"),  # en dash
        ("2—8 °C", "2-8 °C"),  # em dash
        ("• 1.1 Record the log.", "Record the log"),
    ],
)
def test_texts_that_differ_only_in_shape_normalize_the_same(left: str, right: str) -> None:
    assert normalize_identity(left) == normalize_identity(right)


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("Record the log", "Record the logs"),
        ("Record the log", "record the log"),  # letter case is part of the sentence
        ("Record the log..", "Record the log"),  # only one closing period is dropped
        ("-5 °C or lower", "5 °C or lower"),  # a dash before a digit is a sign, not a bullet
        ("3 times a day", "times a day"),  # a number without a dot is not a clause number
        ("a. Check", "Check"),  # "A. Smith" style initials stay
        ("pH-7 buffer", "buffer"),  # lower-case heads are words, not labels
        ("TK-101 탱크의 밸브를 연다", "TK-102 탱크의 밸브를 연다"),  # an equipment number names another tank, not another step
        ("V-730 밸브를 연다", "V-731 밸브를 연다"),
        ("0.1 N 염산을 가한다", "0.5 N 염산을 가한다"),  # a decimal below one is an amount, not a clause number
        ("- TK\N{NON-BREAKING HYPHEN}101 Open the valve", "TK-102 Open the valve"),
    ],
)
def test_real_differences_survive_normalization(left: str, right: str) -> None:
    assert normalize_identity(left) != normalize_identity(right)


def test_number_len_drops_the_number_column_like_strip_number() -> None:
    # Arrange — "가-3" is not a typed-number shape; only the unit's number column knows it is a number
    text = "가-3 세척 노즐을 점검한다."

    # Act · Assert
    assert normalize_identity(text, 3) == "세척 노즐을 점검한다"
    assert normalize_identity(text) == "가-3 세척 노즐을 점검한다"


def test_number_len_covering_the_whole_text_keeps_the_text() -> None:
    assert normalize_identity("6.1.", 4) == "6.1"


@pytest.mark.parametrize("text", ["1.2", "①", "-", "a)", "C-1"])
def test_a_text_that_is_only_a_label_keeps_it(text: str) -> None:
    """A lone label is the content — two cells "5.1" and "5.2" must not normalize to the same empty text."""
    assert normalize_identity(text) != ""


def test_normalizing_twice_changes_nothing() -> None:
    once = normalize_identity("• 1.1  “Record” the log.")

    assert normalize_identity(once) == once


def test_language_is_part_of_the_key() -> None:
    assert get_identity_key("en", "GMP") != get_identity_key("ko", "GMP")
    assert get_identity_key("en", "1.1 Record the log.") == get_identity_key("en", "Record the log")
    assert get_identity_key("ko", "가-3 점검한다", 3) == get_identity_key("ko", "점검한다")


@pytest.mark.parametrize("text", ["N/A", "-", "1.2", "해당 없음", "Not applicable.", "없음", "기록한다", "12.5 %", "• n/a"])
def test_weak_texts_are_not_offered(text: str) -> None:
    assert is_identity_too_weak(normalize_identity(text), STOP_PHRASES)


@pytest.mark.parametrize("text", ["기록지에 적는다", "Record the log.", "기록한다 지금", "QA 승인 완료"])
def test_real_sentences_are_offered(text: str) -> None:
    assert not is_identity_too_weak(normalize_identity(text), STOP_PHRASES)


def test_the_floor_counts_visible_characters() -> None:
    assert IDENTITY_MIN_CHARS == 5
    assert is_identity_too_weak("가 나 다 라", frozenset())  # four visible characters
    assert not is_identity_too_weak("가 나 다 라 마", frozenset())


def test_a_listed_phrase_is_weak_in_any_letter_case() -> None:
    assert is_identity_too_weak(normalize_identity("NOT APPLICABLE"), STOP_PHRASES)
    assert not is_identity_too_weak(normalize_identity("NOT APPLICABLE"), frozenset())


def test_stop_phrases_are_stored_normalized_and_case_folded() -> None:
    assert normalize_stop_phrase("  • Not  Applicable. ") == "not applicable"
    assert normalize_stop_phrase("해당 없음.") == "해당 없음"


@pytest.mark.parametrize(
    ("left", "right"),
    [("\u2022 기록한다.", "기록한다"), ("- Record   the log", "Record the log."), ("\u201cReady\u201d is shown", '"Ready" is shown')],
)
def test_wording_ignores_bullets_blanks_shapes_and_the_closing_period(left: str, right: str) -> None:
    assert normalize_wording(left) == normalize_wording(right)


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("C-1 합성 탱크의 밸브를 연다.", "D-2 합성 탱크의 밸브를 연다."),
        ("6.1.3 합성 기록서에 기록한다.", "6.2.3 합성 기록서에 기록한다."),
        ("2.1 N 합성 염산을 가한다.", "2.5 N 합성 염산을 가한다."),
        ("a) Check", "b) Check"),
        ("\u2460 Check", "Check"),
    ],
)
def test_wording_keeps_leading_numbers_and_labels(left: str, right: str) -> None:
    """These pairs are the same text for normalize_identity — only the head differs, which may be a different sentence."""
    assert normalize_identity(left) == normalize_identity(right)
    assert normalize_wording(left) != normalize_wording(right)


def test_wording_keeps_a_lone_bullet() -> None:
    assert normalize_wording("-") == "-"
    assert normalize_wording("\u2022") == "\u2022"
