"""Change summary 계산(사용자 결정 2026-12-06) — 같음은 빈 목록, 바뀐 문단 안은 낱말 차이, 빠진 문단은 빨강 · 더한 문단은 초록, 한글 어절은
글자 차이, 칸 글 상한에서 자르기, 줄 맞추기 · 정규화는 바뀌지 않음(N10)의 것."""

from app.sop import change_summary
from app.sop.change_summary import ELLIPSIS, build_change_segments, diff_words
from app.sop.unchanged_rules import CompareLine, make_compare_line


def _asis(*texts: str, number_len: int = 0) -> list[CompareLine]:
    return [make_compare_line(index + 1, "en", text, number_len if index == 0 else 0) for index, text in enumerate(texts)]


def _tobe(*texts: str, lang: str = "en") -> list[CompareLine]:
    return [make_compare_line(None, lang, text, node_id=100) for text in texts]


def _pieces(segments) -> list[tuple[str, str]]:  # noqa: ANN001 -- ChangeSegment 목록
    return [(piece.kind, piece.text) for piece in segments]


def test_same_text_is_an_empty_list_even_with_numbers_and_spacing() -> None:
    asis = _asis("7.4.1 Wipe the chamber with a dry cloth.", "Record the result.", number_len=6)

    assert build_change_segments(asis, _tobe("Wipe  the chamber with a dry cloth", "Record the result.")) == []


def test_one_changed_word_shows_the_whole_paragraph_with_the_word_marked() -> None:
    segments = build_change_segments(_asis("7.4.1 Wipe the chamber with a dry cloth.", number_len=6), _tobe("Wipe the bench with a dry cloth."))

    # 번호는 떼고, 같은 낱말은 그대로, 빠진 낱말은 del, 더한 낱말은 add
    assert _pieces(segments) == [("same", "Wipe the "), ("del", "chamber "), ("add", "bench "), ("same", "with a dry cloth.")]


def test_a_missing_paragraph_is_deleted_and_an_extra_tobe_paragraph_is_added() -> None:
    asis = _asis("Check the level indicator.", "Report any deviation to the supervisor.")
    tobe = _tobe("Check the level indicator.", "Keep the record for five years.", "Close the cover after use.")

    segments = build_change_segments(asis, tobe)

    # 둘째 As-is 문단은 차례로 맺은 To-be 문단과 낱말이 거의 겹치지 않아 문단째 빠짐 + 더함, 남은 To-be 문단은 더함 — 문단 사이는 줄바꿈
    assert _pieces(segments) == [
        ("same", "Check the level indicator.\n"), ("del", "Report any deviation to the supervisor."), ("same", "\n"),
        ("add", "Keep the record for five years."), ("same", "\n"), ("add", "Close the cover after use."),
    ]


def test_only_a_deleted_paragraph() -> None:
    segments = build_change_segments(_asis("Check the level indicator.", "Report any deviation."), _tobe("Check the level indicator."))

    assert _pieces(segments) == [("same", "Check the level indicator.\n"), ("del", "Report any deviation.")]


def test_only_an_added_paragraph() -> None:
    segments = build_change_segments(_asis("Check the level indicator."), _tobe("Check the level indicator.", "Then zero the balance."))

    assert _pieces(segments) == [("same", "Check the level indicator.\n"), ("add", "Then zero the balance.")]


def test_a_korean_word_with_the_same_stem_is_split_by_letters() -> None:
    assert _pieces(diff_words("저울을 확인한다.", "저울의 확인한다.")) == [("same", "저울"), ("del", "을"), ("add", "의"), ("same", " 확인한다.")]
    # 어간이 다른 어절은 어절째
    assert _pieces(diff_words("결과를 적는다.", "결과를 남긴다.")) == [("same", "결과를 "), ("del", "적는다"), ("add", "남긴다"), ("same", ".")]


def test_a_word_left_off_the_end_keeps_its_space() -> None:
    assert _pieces(diff_words("Zero the balance after warm-up.", "Zero the balance")) == [("same", "Zero the balance "), ("del", "after warm-up.")]


def test_lines_only_compare_within_their_language() -> None:
    # 한국어 As-is 묶음은 한국어 To-be 줄과만 맺는다 — 영어 줄은 싣지 않는다(N10 줄 맞추기 그대로)
    asis = [make_compare_line(1, "ko", "저울을 확인한다.")]
    tobe = [*_tobe("Check the balance.", lang="en"), *_tobe("저울의 확인한다.", lang="ko")]

    assert "".join(piece.text for piece in build_change_segments(asis, tobe)) == "저울을의 확인한다."


def test_icons_show_by_name_and_the_cell_text_is_capped(monkeypatch) -> None:  # noqa: ANN001 -- pytest monkeypatch
    names = {"a" * 32: "Caution"}
    asis = [make_compare_line(1, "en", "Wear gloves.", icon_tokens=[{"at": 0, "md5": "a" * 32}], names=names)]
    assert _pieces(build_change_segments(asis, _tobe("Wear gloves."))) == [("del", "[Caution]"), ("same", "Wear gloves.")]

    monkeypatch.setattr(change_summary, "MAX_SUMMARY_UNITS", 12)
    capped = build_change_segments(_asis("Short."), _tobe("Short.", "A very long added paragraph."))
    assert _pieces(capped) == [("same", "Short.\n"), ("add", "A ver"), ("same", ELLIPSIS)]
