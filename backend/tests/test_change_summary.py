"""Change summary 계산(사용자 결정 2026-12-06) — 같음은 빈 목록, 바뀐 문단 안은 낱말 차이, 빠진 문단은 빨강 · 더한 문단은 초록, 한글 어절은
글자 차이, 같음 조각은 바뀐 곳 앞뒤 두 낱말만(나머지는 "…"), 칸 글 상한에서 자르기, 줄 맞추기 · 정규화는 바뀌지 않음(N10)의 것."""

from app.sop import change_summary
from app.sop.change_summary import (
    ELLIPSIS, build_change_paragraphs, build_change_segments, diff_words, dump_segments, join_place_texts, join_summaries, read_segments, shorten_segments, build_added_segments,
)
from app.sop.constants import TARGET_PARAGRAPH
from app.sop.excel_export import CELL_TEXT_LIMIT
from app.sop.segment import NEUTRAL
from app.sop.sheet_model import ChangeSegment
from app.sop.row_groups import RowCard, RowTarget
from app.sop.unchanged import compare_row
from app.sop.unchanged_rules import CompareLine, make_compare_line


def _asis(*texts: str, number_len: int = 0) -> list[CompareLine]:
    return [make_compare_line(index + 1, "en", text, number_len if index == 0 else 0) for index, text in enumerate(texts)]


def _tobe(*texts: str, lang: str = "en") -> list[CompareLine]:
    return [make_compare_line(None, lang, text, paragraph_id=100) for text in texts]


def _pieces(segments) -> list[tuple[str, str]]:  # noqa: ANN001 -- ChangeSegment 목록
    return [(piece.kind, piece.text) for piece in segments]


def test_same_text_is_an_empty_list_even_with_numbers_and_spacing() -> None:
    asis = _asis("7.4.1 Wipe the chamber with a dry cloth.", "Record the result.", number_len=6)

    assert build_change_segments(asis, _tobe("Wipe  the chamber with a dry cloth", "Record the result.")) == []


def test_one_changed_word_shows_two_words_either_side_with_the_word_marked() -> None:
    segments = build_change_segments(_asis("7.4.1 Wipe the chamber with a dry cloth.", number_len=6), _tobe("Wipe the bench with a dry cloth."))

    # 번호는 떼고, 빠진 낱말은 del, 더한 낱말은 add, 같은 낱말은 바뀐 곳 앞뒤 두 개만(사용자 요청 2026-12-06 — 나머지는 "…")
    assert _pieces(segments) == [("same", "Wipe the "), ("del", "chamber "), ("add", "bench "), ("same", "with a …")]


def test_a_missing_paragraph_is_deleted_and_target_lines_past_the_partners_are_left_out() -> None:
    asis = _asis("Check the level indicator.", "Report any deviation to the supervisor.")
    tobe = _tobe("Check the level indicator.", "Keep the record for five years.", "Close the cover after use.")

    segments = build_change_segments(asis, tobe)

    # 둘째 As-is 문단은 내용어가 겹치는 To-be 줄이 없어 빠짐. 맺은 To-be 줄(첫 줄) 뒤의 줄은 이 행의 글이 아니라 싣지 않는다(N10 — To-be에
    # 더 있는 줄은 따지지 않는다)
    assert _pieces(segments) == [("del", "Report any deviation to the supervisor.")]


def test_only_a_deleted_paragraph() -> None:
    segments = build_change_segments(_asis("Check the level indicator.", "Report any deviation."), _tobe("Check the level indicator."))

    assert _pieces(segments) == [("del", "Report any deviation.")]


def test_an_added_paragraph_between_the_partners_is_added() -> None:
    asis = _asis("Check the level indicator.", "Record the zero value in the logbook.")
    tobe = _tobe("Check the level indicator.", "Then zero the balance.", "Record the zero value in the logbook.")

    # 같은 글로 맺은 두 줄 사이에 낀 To-be 줄만 더함
    assert _pieces(build_change_segments(asis, tobe)) == [("add", "Then zero the balance.")]


def test_only_the_target_lines_between_the_first_and_last_partner_show() -> None:
    # 한 섹션에 여러 묶음이 간 경우 — 이 행의 줄과 맺은 To-be 줄(둘째 · 넷째)과 그 사이에 낀 줄만, 섹션 제목 · 앞뒤 다른 묶음의 글은 싣지 않는다
    asis = _asis("Wipe the chamber with a dry cloth.", "Record the result in the logbook.")
    tobe = [
        make_compare_line(None, "en", "Cleaning", paragraph_id=100),
        *_tobe("Switch off the balance before cleaning.", "Wipe the bench with a dry cloth.", "Let it dry for five minutes."),
        *_tobe("Record the result in the logbook.", "Calibrate the balance every month.", "Keep the certificate on file."),
    ]

    assert _pieces(build_change_segments(asis, tobe)) == [
        ("same", "Wipe the "), ("del", "chamber "), ("add", "bench "), ("same", "with a …\n"), ("add", "Let it dry for five minutes."),
    ]


def test_with_no_tobe_partner_every_asis_line_is_deleted() -> None:
    asis = _asis("Report any deviation to the supervisor.", "Close the cover after use.")
    tobe = _tobe("Calibrate the balance every month.", "Keep the certificate on file.")

    assert _pieces(build_change_segments(asis, tobe)) == [
        ("del", "Report any deviation to the supervisor."), ("same", "\n"), ("del", "Close the cover after use."),
    ]


def test_a_paragraph_only_split_in_two_is_the_same() -> None:
    # 경계 관대 맞추기로 맺은 줄(N10 contained)은 낱말 차이보다 먼저 본다 — 문단만 나뉘었으면 같음, 조각은 To-be의 문단 모양
    whole = _asis("Wipe the chamber with a dry cloth. Record the result in the logbook.")
    split = _tobe("Wipe the chamber with a dry cloth.", "Record the result in the logbook.")
    assert build_change_segments(whole, split) == []

    asis = [*whole, *_asis("Report any deviation to the supervisor.")]
    tobe = [*split, *_tobe("Report any deviation to the QA manager.")]
    assert _pieces(build_change_segments(asis, tobe)) == [
        ("same", "… to the "), ("del", "supervisor"),
        ("add", "QA manager"), ("same", "."),
    ]


def test_a_contained_line_shows_what_the_tobe_paragraph_added_around_it() -> None:
    asis = _asis("Wipe the chamber with a dry cloth.", "Report any deviation to the supervisor.")
    tobe = _tobe("Switch it off. Wipe the chamber with a dry cloth.", "Report any deviation to the QA manager.")

    # 든 To-be 문단이 앞에 더한 문장은 더함, As-is 문장은 같음(낱말 차이보다 먼저 contained를 본다 — 겹침이 적어도 문단째 바뀌지 않는다)
    assert _pieces(build_change_segments(asis, tobe))[:2] == [
        ("add", "Switch it off. "), ("same", "Wipe the …\n… to the "),
    ]


def test_a_section_title_is_not_paired_with_an_unrelated_first_line() -> None:
    # 마디 제목(To-be 줄 id None)은 N10 판정에서 제목 줄인 As-is가 견줄 곳이라 싣지만, 내용어가 겹치지 않는 차례 쌍은 맺지 않는다
    asis = _asis("Wipe the chamber with a dry cloth.")
    tobe = [make_compare_line(None, "en", "Cleaning of equipment", paragraph_id=100), *_tobe("Wipe the bench with a dry cloth.")]

    assert _pieces(build_change_segments(asis, tobe)) == [
        ("same", "Wipe the "), ("del", "chamber "), ("add", "bench "), ("same", "with a …"),
    ]


def test_an_order_pair_sharing_only_function_words_is_not_paired() -> None:
    # 기능어(the · to · of)와 마침표만 겹치는 두 문단은 맺지 않는다 — As-is는 빠짐, 맺은 줄이 없으니 To-be 글은 싣지 않는다
    segments = build_change_segments(_asis("Report the result to the supervisor."), _tobe("Close the cover of the box."))

    assert _pieces(segments) == [("del", "Report the result to the supervisor.")]


def test_a_line_kept_in_another_place_of_the_row_is_not_missing() -> None:
    """As-is 하나가 두 곳으로 나뉘어 갔다 — 한 곳에라도 있는 줄은 빠진 것이 아니고, 어느 곳에도 없는 줄만 앞에 한 번 선다."""
    asis = [
        make_compare_line(1, "en", "Wear nitrile gloves before opening."), make_compare_line(2, "en", "Rinse the vessel with purified water."),
        make_compare_line(3, "en", "Sign the logbook page after cleaning."),
    ]
    tobe = {10: _tobe("Wear nitrile gloves before opening."), 11: _tobe("Rinse the vessel with purified water twice.")}
    cards = [
        RowCard(id=at, mapping_ids=(at,), writable_ids=(at,), line_ids=(1, 2, 3), target=RowTarget(TARGET_PARAGRAPH, at, (), at)) for at in tobe
    ]

    class Inputs:
        def collect_card_lines(self, card: RowCard) -> tuple[list[CompareLine], list[CompareLine]]:
            return asis, tobe[card.id]

    row = compare_row(Inputs(), cards, output_lang="en")

    assert ["".join(piece.text for piece in item.segments) for item in row.missing] == ["Sign the logbook page after cleaning."]
    assert {card_id: [item.kind for item in items] for card_id, items in row.places.items()} == {10: ["same"], 11: ["changed"]}
    assert row.elsewhere == {10: 1, 11: 1}
    assert [item.kind for item in row.list_changes([10, 11]) if item.kind != "same"] == ["removed", "changed"]
    alone = compare_row(Inputs(), cards[:1], output_lang="en")
    assert alone.missing == () and [item.kind for item in alone.places[10]] == ["same", "removed", "removed"]


def test_neutral_asis_lines_compare_with_the_output_language_only() -> None:
    # As-is 줄이 모두 neutral(글자 없는 줄)이면 묶음 출력 언어의 To-be 줄과만 견준다 — 다른 언어 제목 · 줄이 더함으로 섞이지 않게
    asis = [make_compare_line(1, NEUTRAL, "10 mL / 25 °C / 30 min"), make_compare_line(2, NEUTRAL, "50 mL / 40 °C / 15 min")]
    tobe = [
        make_compare_line(None, "en", "Conditions", paragraph_id=100), make_compare_line(None, "ko", "조건", paragraph_id=100),
        *_tobe("10 mL / 25 °C / 30 min"), *_tobe("10 mL / 25 °C / 30 min 조건", lang="ko"), *_tobe("55 mL / 40 °C / 15 min"),
    ]

    shown = "".join(piece.text for piece in build_change_segments(asis, tobe, output_lang="en"))

    assert "조건" not in shown and "Conditions" not in shown and "55" in shown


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
    capped = build_change_segments(_asis("Short.", "Done here now."), _tobe("Short.", "A very long added paragraph.", "Done here now."))
    assert _pieces(capped) == [("add", "A very long "), ("same", ELLIPSIS)]


def _shorten(*pieces: tuple[str, str]) -> list[tuple[str, str]]:
    return _pieces(shorten_segments([ChangeSegment(kind=kind, text=text) for kind, text in pieces]))  # type: ignore[arg-type] -- 시험의 갈래 글


def test_the_leading_same_keeps_its_last_two_words() -> None:
    assert _shorten(("same", "Weigh the sample on the analytical balance "), ("del", "twice"), ("same", ".")) == [
        ("same", "… analytical balance "), ("del", "twice"), ("same", "."),
    ]


def test_the_trailing_same_keeps_its_first_two_words() -> None:
    assert _shorten(("add", "Then "), ("same", "record the weight in the logbook.")) == [("add", "Then "), ("same", "record the …")]


def test_a_long_same_between_two_changes_keeps_two_words_on_each_side() -> None:
    assert _shorten(("del", "Wipe"), ("same", " the chamber with a dry cloth and "), ("add", "dry")) == [
        ("del", "Wipe"), ("same", " the chamber … cloth and "), ("add", "dry"),
    ]


def test_a_short_same_between_two_changes_stays_whole() -> None:
    # 2 + 2 낱말 이하면 줄이지 않는다
    pieces = (("del", "Wipe"), ("add", "Clean"), ("same", " the chamber with a "), ("del", "brush"), ("add", "cloth"))

    assert _shorten(*pieces) == list(pieces)


def test_korean_words_are_counted_by_eojeol() -> None:
    pieces = (("same", "작업자는 저울의 수평을 확인하고 결과를 일지에 "), ("del", "적는다"), ("add", "남긴다"), ("same", "."))

    assert _shorten(*pieces) == [("same", "… 결과를 일지에 "), ("del", "적는다"), ("add", "남긴다"), ("same", ".")]


def test_skipped_paragraphs_fold_into_one_mark_and_kept_line_breaks_stay() -> None:
    # 생략한 구간의 줄바꿈(문단 셋)은 "…" 하나에 묻히고, 남긴 맥락 안의 줄바꿈은 그대로
    pieces = (("del", "Old."), ("same", "\nCheck the level.\nZero the balance.\nWipe the pan.\nRecord the "), ("add", "weight"))

    assert _shorten(*pieces) == [("del", "Old."), ("same", "\nCheck the … Record the "), ("add", "weight")]


def test_a_change_at_the_very_start_or_everything_changed_keeps_the_changes_whole() -> None:
    assert _shorten(("del", "Old first words "), ("same", "stay as they were in the text.")) == [
        ("del", "Old first words "), ("same", "stay as …"),
    ]
    # 빠짐 · 더함만이면 줄일 같음 조각이 없다 — 바뀐 글은 다 싣는다
    everything = (("del", "Report any deviation to the supervisor."), ("same", "\n"), ("add", "Close the cover after use."))
    assert _shorten(*everything) == list(everything)


def test_the_shortened_cell_text_comes_from_build_change_segments_with_english_and_korean() -> None:
    english = build_change_segments(_asis("Record the result in the logbook and sign it."), _tobe("Record the result in the logbook and date it."))
    korean = build_change_segments(
        [make_compare_line(1, "ko", "작업자는 저울의 수평을 확인하고 결과를 일지에 적는다.")],
        [make_compare_line(None, "ko", "작업자는 저울의 수평을 확인하고 결과를 일지에 남긴다.", paragraph_id=100)],
    )

    assert "".join(piece.text for piece in english) == "… logbook and sign date it."
    assert "".join(piece.text for piece in korean) == "… 결과를 일지에 적는다남긴다."


def test_a_changed_number_shows_as_a_whole_value() -> None:
    # 사용자 결정 2026-12-11 — 범위 · 소수는 자릿수가 아니라 값째로
    assert _pieces(diff_words("Keep the pressure at 0.5-0.78 bar.", "Keep the pressure at 0.68-0.79 bar.")) == [
        ("same", "Keep the pressure at "), ("del", "0.5-0.78 "), ("add", "0.68-0.79 "), ("same", "bar."),
    ]
    assert ("del", "0.5") in _pieces(diff_words("압력을 0.5에서 시작한다.", "압력을 0.68에서 시작한다."))


def test_each_matched_paragraph_says_how_it_changed() -> None:
    asis = _asis("Check the level indicator.", "Wipe the chamber with a dry cloth.", "Report any deviation to the supervisor.", "Close the cover.")
    tobe = _tobe("Check the level indicator.", "Wipe the bench with a dry cloth.", "Then zero the balance twice.", "Close the cover.")

    found = build_change_paragraphs(asis, tobe)

    assert sorted(item.kind for item in found) == ["added", "changed", "removed", "same", "same"]
    # 줄이지 않은 글이다 — 줄이기는 넣는 글과 판의 짧은 줄이 한다
    changed = next(item for item in found if item.kind == "changed")
    assert "".join(piece.text for piece in changed.segments if piece.kind != "del") == "Wipe the bench with a dry cloth."


def test_joined_summaries_keep_formatting_only_where_it_was_entered() -> None:
    compared = read_segments(dump_segments([ChangeSegment(kind="del", text="old"), ChangeSegment(kind="add", text="new")]))

    assert join_summaries([("Same text.", ()), ("Same text.", ()), (" ", ())]) == ("Same text.", [])
    text, segments = join_summaries([("oldnew", compared), ("Typed by hand.", ()), ("oldnew", compared)])
    assert text == "oldnew\nTyped by hand." == "".join(piece.text for piece in segments)
    assert _pieces(segments) == [("del", "old"), ("add", "new"), ("same", "\nTyped by hand.")]


def test_joined_summaries_never_pass_the_excel_cell_limit() -> None:
    """행마다는 상한 안이어도 이으면 넘는다 — 넘긴 채 두면 그 묶음의 Excel을 아예 못 만든다."""
    long = [(letter * 20_000, ()) for letter in "ab"]
    text, segments = join_summaries(long)
    assert len(text) == CELL_TEXT_LIMIT and text.endswith(ELLIPSIS) and segments == []

    text, segments = join_summaries([("x" * 20_000, [ChangeSegment(kind="add", text="x" * 20_000)]), *long])
    assert len(text) == CELL_TEXT_LIMIT and text == "".join(piece.text for piece in segments)


def test_split_texts_carry_the_name_of_each_place() -> None:
    compared = [ChangeSegment(kind="del", text="old"), ChangeSegment(kind="add", text="new")]

    assert join_place_texts([("Moved.", (), "6.1"), ("Own.", (), "6.2"), ("Moved. ", (), "2.1 (A)"), ("", (), "7")]) == ("Moved. (6.1, 2.1 (A))\nOwn. (6.2)", [])
    assert join_place_texts([("One.", (), "Intro"), ("One.", (), "Intro"), ("Two.", (), "")]) == ("One. (Intro)\nTwo.", [])  # 같은 이름은 한 번, 모르면 없이
    text, segments = join_place_texts([("oldnew", (), "6.1"), ("oldnew", compared, "6.2"), ("", (), "6.3")])  # 같은 글이면 색이 남은 쪽
    assert text == "oldnew (6.1, 6.2)" and _pieces(segments) == [("del", "old"), ("add", "new"), ("same", " (6.1, 6.2)")]
    assert join_place_texts([]) == ("", [])


def test_a_line_every_place_has_is_written_once_on_top_without_names() -> None:
    def join(*texts: str) -> str:
        return join_place_texts([(text, (), f"6.{at}") for at, text in enumerate(texts, start=1)])[0]

    assert join("Own.\nNew form.", "New form. \n\nOther.") == "New form.\nOwn. (6.1)\nOther. (6.2)"
    assert join("New form.\nA", "New form.\nB", "New form.\nA") == "New form.\nA (6.1, 6.3)\nB (6.2)"
    assert join("New form.\nA", "New form.", "") == "New form. (6.1, 6.2)\nA (6.1)"  # 비어 있는 곳이 있으면 모두가 아니다
    assert join("Moved to a new form.", "Moved to a new page.") == "Moved to a new form. (6.1)\nMoved to a new page. (6.2)"  # 줄 안의 낱말은 견주지 않는다
    assert join("A\nB", "B\nA") == "A\nB"  # 차례만 다르면 모두 공통이다


def test_numbers_are_left_out_of_the_comparison_and_counted_again() -> None:
    def join(*texts: str) -> str:
        return join_place_texts([(text, (), f"6.{at}") for at, text in enumerate(texts, start=1)])[0]

    assert join("1. A\n2. B", "1. C\n2. A") == "1. A\n2. B (6.1)\n3. C (6.2)"
    assert join("1) A\n2) B", "1) A") == "1) A\n2) B (6.1)"
    assert join("- A\n- B", "A") == "- A\n- B (6.1)"  # 글머리는 그대로 둔다
    assert join("1. A", "B") == "1. A (6.1)\nB (6.2)"  # 번호가 없는 줄이 섞이면 다시 매기지 않는다
    assert join("1.5 mL", "2.5 mL") == "1.5 mL (6.1)\n2.5 mL (6.2)"
    assert join("Moved to step 5. Check", "Moved to step 6. Check") == "Moved to step 5. Check (6.1)\nMoved to step 6. Check (6.2)"  # 줄 앞의 번호만 뺀다
    assert join("2026. 12. 31 A", "2025. 12. 31 A") == "2026. 12. 31 A (6.1)\n2025. 12. 31 A (6.2)"  # 날짜는 번호가 아니다
    assert join("26. 12. 31 A", "26. 12. 31 B") == "26. 12. 31 A (6.1)\n26. 12. 31 B (6.2)"
    assert join("1. 3.5 mL", "2. 3.5 mL\n1. B") == "1. 3.5 mL\n2. B (6.2)"


def test_a_line_repeated_in_one_text_is_kept() -> None:
    texts = [("Form A:\nUpdated.\nForm B:\nUpdated.", (), "6.1"), ("Form A:\nUpdated.", (), "6.2")]

    assert join_place_texts(texts)[0] == "Form A:\nUpdated.\nForm B: (6.1)\nUpdated. (6.1)"


def test_a_compared_text_is_not_cut_into_lines() -> None:
    compared = [ChangeSegment(kind="del", text="old\n"), ChangeSegment(kind="add", text="new")]
    text, segments = join_place_texts([("Same.\nnew", (), "6.1"), ("old\nnew", compared, "6.2"), ("old\nnew", (), "6.3"), ("Same.", (), "6.4")])

    assert text == "Same. (6.1, 6.4)\nnew (6.1)\nold\nnew (6.2, 6.3)"
    assert _pieces(segments) == [("same", "Same. (6.1, 6.4)\nnew (6.1)\n"), ("del", "old\n"), ("add", "new"), ("same", " (6.2, 6.3)")]


def test_split_texts_are_cut_after_the_names_are_added() -> None:
    long = "x" * CELL_TEXT_LIMIT
    plain, _ = join_place_texts([(long[:-3], (), "6.1"), ("Short.", (), "6.2")])
    text, segments = join_place_texts([(long[:-3], [ChangeSegment(kind="add", text=long[:-3])], "6.1"), ("Short.", (), "6.2")])

    assert len(plain) == len(text) == CELL_TEXT_LIMIT and plain.endswith(ELLIPSIS) and text == "".join(piece.text for piece in segments)


def test_build_added_segments() -> None:
    # 실은 To-be 글(새로 더함 설계 §8) — 출력 언어와 neutral 줄만, 모두 더함이고 줄 사이는 줄바꿈
    lines = [
        make_compare_line(1, "ko", "1.1. 펌프를 닦는다.", 5), make_compare_line(2, "en", "Clean the pump."), make_compare_line(3, NEUTRAL, "N/A"),
    ]

    assert _pieces(build_added_segments(lines, output_lang="ko")) == [("add", "펌프를 닦는다."), ("same", "\n"), ("add", "N/A")]
    # 출력 언어 줄이 하나도 없으면 있는 글을 쓴다
    assert _pieces(build_added_segments(lines[1:], output_lang="ko")) == [("add", "Clean the pump."), ("same", "\n"), ("add", "N/A")]
    assert build_added_segments([], output_lang="ko") == []


def test_added_segments_stop_at_the_cell_limit(monkeypatch) -> None:  # noqa: ANN001 -- pytest monkeypatch
    monkeypatch.setattr(change_summary, "MAX_SUMMARY_UNITS", 10)

    segments = build_added_segments([make_compare_line(1, "en", "Clean the pump every week.")], output_lang="en")

    assert _pieces(segments) == [("add", "Clean the "), ("same", "…")]
