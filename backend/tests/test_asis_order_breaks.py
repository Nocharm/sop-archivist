"""묶음 열쇠의 사람 손질(N16-T1)과 차례 튐 ⚠(N16-T2) — derive_group_keys에 key_start · key_pin을 넣은 표 시험, find_order_breaks의
실사례 꼴(표지 버전 칸 · 사양표 값 칸 · 부록 번호 다시 매기기) · 언어별 비교 · 이미 나온 열쇠 · 사람이 정한 줄 · Dismiss. DB 없이 돈다."""

from dataclasses import dataclass

import pytest

from app.sop.asis_groups import Break, KeyLine, derive_group_keys, find_order_breaks, list_line_keys, read_key_value
from app.sop.asis_lines import AsisLineDraft, build_asis_lines
from app.sop.constants import FRONT_KEY
from app.sop.doc_meta import detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.ingest import build_limits
from app.sop.segment import RULE_PARAGRAPH
from tests.asis_edit_cases import CASES


@dataclass
class Line:
    lang: str = "en"
    key_start: str | None = None
    key_pin: str | None = None
    break_dismissed: bool = False


def _build(key: str) -> list[AsisLineDraft]:
    result = read_docx(CASES[key](), build_limits())
    layout = detect_language_layout(
        result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
    )
    return build_asis_lines(result.blocks, result.tables, layout, {}).lines


def _breaks(key: str) -> tuple[list[AsisLineDraft], list[tuple[str, str]]]:
    lines = _build(key)
    found = find_order_breaks(lines, list_line_keys(lines))
    return lines, [(lines[item.prev_index].text, lines[item.index].text) for item in found]


# --- N16-T1 사람 손질이 든 묶음 열쇠 ---


@pytest.mark.parametrize(
    ("lines", "expected"),
    [
        # pin은 그 줄만 — 뒤로 번지지 않는다(그 줄의 여는 번호는 흐름에 그대로 남는다)
        ([KeyLine("7.1"), KeyLine(None, key_pin="9"), KeyLine(None)], ["7.1", "9", "7.1"]),
        ([KeyLine("7.1"), KeyLine("7.3", key_pin="7.1"), KeyLine(None)], ["7.1", "7.1", "7.3"]),
        # pin이 있으면 그 줄의 key_start도 보지 않는다
        ([KeyLine("7.1"), KeyLine(None, key_start="8", key_pin="7.1")], ["7.1", "7.1"]),
        # start는 다음 번호를 만날 때까지 번진다
        ([KeyLine("4"), KeyLine(None), KeyLine(None, key_start="4.3"), KeyLine(None), KeyLine("5")], ["4", "4", "4.3", "4.3", "5"]),
        # 숫자 꼴이 아닌 열쇠
        ([KeyLine("3.5"), KeyLine(None, key_start="Appendix 1"), KeyLine(None)], ["3.5", "Appendix 1", "Appendix 1"]),
        # 빈 start = 여기서 열지 않음 — 앞 열쇠를 이어받고, 첫 줄이면 (front)
        ([KeyLine("6.1"), KeyLine("7.2", key_start=""), KeyLine(None)], ["6.1", "6.1", "6.1"]),
        ([KeyLine("15.0", key_start=""), KeyLine("1")], [FRONT_KEY, "1"]),
        # 흐름 밖 줄(잡음)은 사람 손질이 있어도 묶음에 들지 않는다
        ([KeyLine("7.1"), KeyLine(None, outside=True, key_pin="9"), KeyLine(None)], ["7.1", None, "7.1"]),
    ],
)
def test_human_keys_come_before_the_automatic_opener(lines: list[KeyLine], expected: list[str | None]) -> None:
    assert derive_group_keys(lines) == expected


def test_key_values_read_numeric_keys_only() -> None:
    assert read_key_value("7.2.1") == (7, 2, 1)
    assert read_key_value("15.0") == (15, 0)
    assert read_key_value(FRONT_KEY) is None
    assert read_key_value("Appendix 1") is None
    assert read_key_value("²") is None  # isdigit이 참이어도 ASCII 숫자가 아니면 숫자 열쇠가 아니다


# --- N16-T2 차례 튐 ---


def test_ac1_shape_a_cover_version_cell_breaks_before_chapter_one() -> None:
    _, breaks = _breaks("E_COVER")

    assert breaks == [("15.0", "1. Purpose")]


def test_ac2_shape_a_spec_value_cell_breaks_before_the_next_clause() -> None:
    _, breaks = _breaks("E_SPEC")

    assert breaks == [("7.2 kg", "6.2 Overview")]


def test_ac3_shape_an_appendix_that_restarts_at_one_breaks_once() -> None:
    _, breaks = _breaks("E_APPENDIX")

    # 다시 매긴 번호의 첫 줄만 짚는다 — 그 뒤 "2"는 앞 열쇠 "1"보다 크다
    assert breaks == [("3.5 Record the synthetic result.", "1. Scan")]


def test_a_key_seen_before_is_not_a_break() -> None:
    # 본문에 이미 "1" · "2"가 있으면 부록의 "1"은 처음 나온 열쇠가 아니다 — 묶음은 섞이지만 ⚠는 없다(한/영 반쪽 문서의 둘째 반쪽과 같은 꼴)
    _, breaks = _breaks("E_APPENDIX_MIXED")

    assert breaks == []


def test_breaks_compare_keys_of_the_same_language_only() -> None:
    lines = [Line("ko"), Line("en"), Line("ko"), Line("en")]

    # 한글 7.2 뒤 영어 1.1 — 영어로는 처음 연 열쇠라 견줄 앞 열쇠가 없다. 그 뒤 한글 6.1은 한글 7.2보다 작다
    assert find_order_breaks(lines, ["7.2", "1.1", "6.1", "1.2"]) == [Break(prev_index=0, index=2)]


def test_non_numeric_and_outside_lines_are_skipped() -> None:
    lines = [Line(), Line(), Line(), Line(), Line()]

    assert find_order_breaks(lines, [FRONT_KEY, "7.1", None, "Appendix 1", "1"]) == [Break(prev_index=1, index=4)]


def test_lines_with_a_human_key_or_a_dismissed_break_are_not_flagged() -> None:
    keys = ["7.2", "6.1", "7.3"]

    assert find_order_breaks([Line(), Line(), Line()], keys) == [Break(prev_index=0, index=1)]
    assert find_order_breaks([Line(), Line(key_start="6.1"), Line()], keys) == []
    assert find_order_breaks([Line(), Line(key_pin="6.1"), Line()], keys) == []
    assert find_order_breaks([Line(), Line(break_dismissed=True), Line()], keys) == []


def test_a_dismissed_line_still_counts_as_the_key_opened_before() -> None:
    lines = [Line(), Line(break_dismissed=True), Line()]

    # 끈 줄(6.1)도 앞에 열린 열쇠다 — 그 뒤 5.9는 6.1보다 작아 새로 짚인다
    assert find_order_breaks(lines, ["7.2", "6.1", "5.9"]) == [Break(prev_index=1, index=2)]


def test_ac4_shape_bullets_follow_the_parent_key_without_a_break() -> None:
    lines, breaks = _breaks("E_BULLETS")

    keys = list_line_keys(lines)
    assert breaks == []
    assert keys[:6] == ["4"] * 6


def test_the_edit_demo_document_has_the_two_breaks_the_smoke_fixes() -> None:
    # 배정 화면 스모크가 제 묶음에 올리는 합성 문서(scripts/synthetic_asis.EDIT_DEMO_DOCUMENT) — 표지 버전 칸과 사양표 값 칸이 ⚠ 둘을 낸다
    from scripts.synthetic_asis import EDIT_DEMO_DOCUMENT

    result = read_docx(EDIT_DEMO_DOCUMENT.build(), build_limits())
    layout = detect_language_layout(
        result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
    )
    lines = build_asis_lines(result.blocks, result.tables, layout, {}).lines
    keys = list_line_keys(lines)

    found = [(lines[item.prev_index].text, lines[item.index].text) for item in find_order_breaks(lines, keys)]
    assert found == [("15.0", "1. Purpose"), ("7.2 kg", "6.2 Overview")]
    assert list(dict.fromkeys(key for key in keys if key)) == ["(front)", "15.0", "1", "4.1", "6.1", "7.2", "6.2"]
    assert keys.count("4.1") == 6  # 제목 + 글머리표 줄 다섯


def test_any_language_comparison_catches_a_cover_version_cell_in_a_korean_document() -> None:
    # 표지 표의 판 번호 15.0이 영어 칸 이름 옆이라 en으로 읽히고, 본문 1은 한글 — 같은 언어끼리는 견주지 않아 ⚠ 없음, 언어 상관없이 보면 ⚠
    lines = [Line("en"), Line("ko"), Line("ko")]
    keys = ["15.0", "1", "2"]

    assert find_order_breaks(lines, keys) == []
    assert find_order_breaks(lines, keys, by_lang=False) == [Break(prev_index=0, index=1)]


def test_bilingual_halves_and_interleaved_documents_read_the_same_under_both_rules() -> None:
    # 한글을 다 쓰고 영어를 다 쓰는 문서 — 영어 반쪽의 번호는 이미 나온 열쇠라 어느 쪽도 ⚠가 아니다
    halves = [Line("ko"), Line("ko"), Line("ko"), Line("en"), Line("en"), Line("en"), Line("en")]
    halves_keys = ["1", "2", "3", "1", "2", "3", "4"]
    # 문단마다 한 · 영이 번갈아 나오는 문서 — 같은 번호가 짝으로 나와 어느 쪽도 ⚠가 아니다
    mixed = [Line("ko"), Line("en"), Line("ko"), Line("en")]
    mixed_keys = ["7.1", "7.1", "7.2", "7.2"]

    for lines, keys in ((halves, halves_keys), (mixed, mixed_keys)):
        assert find_order_breaks(lines, keys) == []
        assert find_order_breaks(lines, keys, by_lang=False) == []
