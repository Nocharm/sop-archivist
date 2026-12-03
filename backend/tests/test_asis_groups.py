"""As-is 번호 묶음 — 여는 번호 · 묶음 열쇠 · 보이는 언어 표 시험(N3-T1 · T3 · T4 · T6)과 합성 문서 묶기(N3-AC1 · AC6~AC10). DB 없이 돈다."""

from dataclasses import dataclass

import pytest

from app.settings import settings
from app.sop.asis_groups import (
    KeyLine,
    build_group_key,
    derive_group_keys,
    find_fallback_lang,
    find_opener,
    is_content_line,
    pick_visible_lines,
    plan_groups,
)
from app.sop.asis_lines import AsisLineDraft, build_asis_lines
from app.sop.constants import FRONT_KEY
from app.sop.doc_meta import detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.ingest import build_limits
from app.sop.segment import RULE_PARAGRAPH
from tests.golden.asis_cases import CASES


@dataclass
class Line:
    kind: str = "sentence"
    text: str = ""
    number: str | None = None
    lang: str = "ko"
    is_noise: bool = False
    opener: str | None = None
    part: str = "body"


def _build(key: str) -> list[AsisLineDraft]:
    result = read_docx(CASES[key](), build_limits())
    layout = detect_language_layout(
        result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
    )
    return build_asis_lines(result.blocks, result.tables, layout, {}).lines


def _group_texts(lines: list[AsisLineDraft], output_lang: str = "ko") -> dict[str, list[str]]:
    """열쇠 → 묶음 줄 글(표 자리 줄 · 잡음 줄 빼고, 모든 언어) — 묶음 차례대로."""
    return {
        plan.key: [lines[index].text for index in plan.line_indices if lines[index].kind != "table"]
        for plan in plan_groups(lines, output_lang)
    }


# --- N3-T1 여는 번호 ---


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        (Line(number="7.4"), "7.4"),
        (Line(number="7.4.1."), "7.4.1"),
        (Line(number="7.4.1.2"), "7.4.1"),  # 앞 세 마디
        (Line(kind="heading", number="7"), "7"),  # 제목의 한 마디 번호
        (Line(kind="heading", number="7."), "7"),
        (Line(number="7."), None),  # 제목이 아닌 줄의 한 마디 번호는 목록 번호일 수 있다
        (Line(number="7.4.a"), None),  # 숫자 아닌 마디
        (Line(number="(1)"), None),
        (Line(number="1)"), None),
        (Line(kind="heading", number="1)"), None),  # 제목 스타일 목록 줄도 지역 목록 번호
        (Line(number="•"), None),
        (Line(number="①"), None),
        (Line(number="가."), None),
        (Line(kind="cell", number="A-1", text="A-1 합성 줄"), None),  # 짧은 칸 라벨
        (Line(kind="cell", text="7.2.1"), "7.2.1"),  # 번호만 든 칸 — v1은 번호 칸이 비었다
        (Line(kind="cell", text=" 7.2.1. "), "7.2.1"),
        (Line(kind="cell", text="7"), None),  # 한 마디 칸 글은 열지 않는다
        (Line(kind="sentence", text="7.2.1"), None),  # 칸이 아닌 번호뿐인 글은 v1대로
        (Line(kind="heading", number="7.2", text="7.2 합성 띠 제목"), "7.2"),  # 띠 표 제목(번호 출처 cell)
    ],
)
def test_find_opener(line: Line, expected: str | None) -> None:
    assert find_opener(line) == expected


def test_group_key_follows_the_group_depth(monkeypatch: pytest.MonkeyPatch) -> None:
    assert build_group_key("7.4.1.2.") == "7.4.1"
    assert build_group_key("A-1") is None
    monkeypatch.setattr(settings, "sop_group_depth", 2)
    assert build_group_key("7.4.1.2") == "7.4"


# --- N3-T1 · T4 묶음 열쇠 ---


def test_keys_flow_through_unnumbered_lines_and_start_at_front() -> None:
    keys = derive_group_keys([
        KeyLine(None), KeyLine("7.4"), KeyLine(None), KeyLine("7.4.1"), KeyLine(None, outside=True), KeyLine(None),
    ])

    assert keys == [FRONT_KEY, "7.4", "7.4", "7.4.1", None, "7.4.1"]


def test_the_same_key_later_in_the_document_is_one_group_in_first_place() -> None:
    lines = [
        Line(kind="heading", number="7.1", text="7.1 합성 준비"), Line(text="합성 준비 글"),
        Line(kind="heading", number="7.2", text="7.2 합성 세척"),
        Line(kind="heading", number="7.1", text="7.1 Synthetic preparation", lang="en"),
        Line(text="Synthetic preparation text", lang="en"),
    ]
    for line in lines:
        line.opener = find_opener(line)

    plans = plan_groups(lines, "ko")

    assert [(plan.key, plan.line_indices) for plan in plans] == [("7.1", [0, 1, 3, 4]), ("7.2", [2])]
    assert [plan.heading_index for plan in plans] == [0, 2]


def test_human_start_and_pin_come_first() -> None:
    keys = derive_group_keys([
        KeyLine("7.1"), KeyLine("7.2", key_start=""), KeyLine(None, key_start="Appendix 1"), KeyLine(None),
        KeyLine("7.3", key_pin="7.1"), KeyLine(None),
    ])

    # "" = 열지 않음(앞 열쇠), 글 = 엶, pin은 그 줄만
    assert keys == ["7.1", "7.1", "Appendix 1", "Appendix 1", "7.1", "7.3"]


# --- N3-T3 보이는 언어 ---


def test_visible_lines_pick_the_output_language_and_neutral() -> None:
    group = [Line(lang="ko", text="가"), Line(lang="en", text="A"), Line(kind="figure", lang="neutral")]

    assert [(line.lang, fallback) for line, fallback in pick_visible_lines(group, "ko")] == [
        ("ko", False), ("neutral", False),
    ]


def test_a_group_with_only_the_other_language_falls_back() -> None:
    group = [Line(lang="en", text="A"), Line(kind="figure", lang="neutral"), Line(lang="en", text="B", is_noise=True)]

    picked = pick_visible_lines(group, "ko")

    assert [(line.text, fallback) for line, fallback in picked] == [("A", True), ("", False)]
    assert find_fallback_lang(["en", "neutral"], "ko") == "en"
    assert find_fallback_lang(["neutral"], "ko") is None
    assert find_fallback_lang(["ko", "en"], "en") is None


def test_content_lines_leave_out_figures_captions_tables_noise_and_blanks() -> None:
    lines = [
        Line(kind="heading", text="7.1 합성"), Line(text="합성 글"), Line(kind="cell", text="합성 칸"),
        Line(kind="figure"), Line(kind="caption", text="그림 1"), Line(kind="table"),
        Line(text="합성 잡음", is_noise=True), Line(text="  "),
    ]

    assert [is_content_line(line) for line in lines] == [True, True, True, False, False, False, False, False]


# --- 합성 문서 묶기 (N3-AC1 · AC6~AC10, N3-T6) ---


def test_ac1_five_groups_from_numbers_unnumbered_text_and_a_table() -> None:
    groups = _group_texts(_build("S_AC1"))

    assert groups == {
        FRONT_KEY: ["합성 앞 안내 글이다."],
        "7.4": ["7.4 합성 세척 준비"],
        "7.4.1": ["7.4.1 합성 노즐을 점검한다.", "점검 결과를 기록지에 적는다.", "7.4.1.1 합성 노즐 마개를 연다."],
        "7.4.2": ["7.4.2 합성 밸브를 닫는다.", "합성 밸브 A | 합성 밸브 B"],
        "7.5": ["7.5 합성 마무리"],
    }


def test_ac6_separate_halves_share_groups_without_a_second_copy() -> None:
    lines = _build("S_SEPARATE")

    groups = _group_texts(lines)

    assert list(groups) == [FRONT_KEY, "7.1", "7.2", "7.3", "7.4"]
    assert groups["7.1"] == ["7.1 합성 준비", "합성 장비를 준비한다.", "7.1 Synthetic preparation", "Prepare the synthetic unit."]
    # 영어 반쪽 머리의 번호 없는 글은 앞 열쇠 7.3을 따른다(잡음으로 잡히지 않았다)
    assert "Synthetic procedure for cleaning" in groups["7.3"]


def test_ac6_ko_shows_korean_with_one_english_fallback_and_en_shows_english() -> None:
    lines = _build("S_SEPARATE")

    def show(output_lang: str) -> dict[str, list[tuple[str, bool]]]:
        return {
            plan.key: [
                (line.lang, fallback)
                for line, fallback in pick_visible_lines([lines[index] for index in plan.line_indices], output_lang)
            ]
            for plan in plan_groups(lines, output_lang)
        }

    korean, english = show("ko"), show("en")
    assert {lang for key in ("7.1", "7.2", "7.3") for lang, _ in korean[key]} == {"ko"}
    assert korean["7.4"] == [("en", True), ("en", True)]
    assert {(lang, fallback) for key in ("7.1", "7.2", "7.3", "7.4") for lang, fallback in english[key]} == {("en", False)}


def test_ac7_number_only_cell_opens_the_row_and_its_inner_tables() -> None:
    groups = _group_texts(_build("S_STEP_TABLE"))

    assert groups["7.2.1"][:2] == ["7.2.1", "합성 노즐을 세척한다."]
    # 바깥 칸의 안쪽 표(깊이 2)와 그 안의 표(깊이 3, 짧은 값 표라 행 줄 — 언어마다 하나) 줄까지 7.2.1이다
    assert {"합성 안쪽 항목", "합성 깊이3 값", "Synthetic depth three"} <= set(groups["7.2.1"])
    assert "• 합성 밸브를 연다." in groups["7.2.2"]
    assert list(groups) == ["7", "7.2", "7.2.1", "7.2.2", "7.3"]


def test_ac8_english_cells_beside_a_merged_korean_number_take_its_key() -> None:
    groups = _group_texts(_build("S_MERGED"))

    assert groups["7.1.1"] == [
        "7.1.1 합성 장비 상태 확인", "SOP-QA-0101 Synthetic inspection", "SOP-QA-0102 Synthetic corrosion control",
        "WI-QA-0201 Synthetic logbook", "WI-QA-0202 Synthetic equipment use", "Check the synthetic gauge.",
    ]
    assert groups["7.1.2"] == ["7.1.2 합성 기록 확인", "Check the synthetic record."]


def test_ac9_local_list_numbers_stay_in_the_clause_group() -> None:
    groups = _group_texts(_build("S_INTERLEAVED"))

    assert "1" not in groups
    assert [text for text in groups["7.4.3"] if text.startswith(("1)", "2)", "3)"))] == ["1) 보안경", "2) 장갑", "3) 안전화"]


def test_t6_unnumbered_english_paragraphs_follow_the_korean_key() -> None:
    groups = _group_texts(_build("S_INTERLEAVED"))

    assert groups["7.1"] == ["7.1. 합성 장비 세척 절차를 정한다.", "This procedure defines the synthetic cleaning."]
    assert groups["7"] == ["7. 절차", "Procedure"]


def test_ac10_bullets_in_tables_follow_the_open_key() -> None:
    groups = _group_texts(_build("S_INTERLEAVED"))

    assert "• 합성 노즐을 닦는다." in groups["7.3"] and "• Wipe the synthetic nozzle." in groups["7.3"]


def test_header_footer_and_note_lines_stay_out_of_groups() -> None:
    # 추출기는 머리말 · 꼬리말 · 각주 · 미주를 본문 뒤에 읽는다 — 끝 묶음에 붙거나 그 안 "3.0" 칸이 묶음을 열지 않는다.
    # 각주 글은 그래서 어느 묶음(· Excel)에도 들지 않는다
    lines = [
        Line(kind="heading", number="7.1", text="7.1 합성"), Line(text="합성 글"),
        Line(kind="cell", text="3.0", part="header"), Line(text="CONFIDENTIAL", part="footer"),
        Line(text="합성 각주 글", part="footnote"), Line(text="합성 미주 글", part="endnote"),
        Line(text="합성 글상자 글", part="textbox"),
    ]
    for line in lines:
        line.opener = find_opener(line)

    plans = plan_groups(lines, "ko")

    assert [(plan.key, plan.line_indices) for plan in plans] == [("7.1", [0, 1, 6])]


def test_noise_lines_join_no_group() -> None:
    lines = _build("S_BAND_NOISE")

    groups = _group_texts(lines)

    grouped = {text for texts in groups.values() for text in texts}
    assert not any(line.text in grouped for line in lines if line.is_noise)
    assert list(groups) == ["1", "7", "7.1", "7.1.1"]


def test_ac4_figures_and_captions_are_lines_but_not_content() -> None:
    lines = _build("S_INTERLEAVED")

    plan = next(plan for plan in plan_groups(lines, "ko") if plan.key == "7.4.3")
    members = [lines[index] for index in plan.line_indices]

    assert {"figure", "caption"} <= {line.kind for line in members}
    assert plan.n_content_lines == sum(1 for line in members if line.lang == "ko" and line.kind in ("sentence", "heading"))
