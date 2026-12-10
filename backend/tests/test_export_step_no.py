"""To-be Step No. 꼴 — format_step_no의 표 시험(N11-T2 · N11-AC3 · 한 문단 모델 §7). 이 꼴은 이 함수 하나에서만 정한다(G15)."""

import pytest

from app.sop.export_rows import StepParagraph, format_line_step_no, format_step_no


def sp(label: str, kind: str, level: int, title: str = "", name: str = "") -> StepParagraph:
    return StepParagraph(label=label, label_kind=kind, level=level, title=title, name=name)


CH2, S21, B, B1 = sp("Chapter 2", "chapter", 1), sp("2.1", "step", 2), sp("B", "letter", 3), sp("B-1", "letter", 4)
CH3, B_OF_3 = sp("Chapter 3", "chapter", 1), sp("B", "letter", 2)  # 단계 없는 Chapter 아래 글자는 Chapter 바로 아래다
C612, C632, ONE = sp("6.1.2", "clause", 3), sp("6.3.2", "clause", 3), sp("1", "front_number", 4)
APP, DOCINFO = sp("Appendix 1", "appendix", 1), sp("Document Information", "title", 1)


@pytest.mark.parametrize(
    ("paragraph", "preceding", "expected"),
    [
        (S21, [CH2], "Chapter 2, 2.1"),  # WI 단계
        (CH3, [CH2, S21], "Chapter 3"),  # 단계 없는 Chapter
        (CH2, [], "Chapter 2"),  # 단계가 있는 Chapter 자체
        (C612, [], "6.1.2"),  # SOP 조항
        (B, [CH2, S21], "B (Chapter 2, 2.1)"),  # 글자
        (B1, [CH2, S21, B], "B-1 (Chapter 2, 2.1)"),  # 글자 아래 글자도 가까운 번호 문단(단계)을 괄호에
        (B_OF_3, [CH2, S21, CH3], "B (Chapter 3)"),
        (ONE, [C612], "1 (6.1.2)"),  # 줄 앞 번호
        (APP, [C612], "Appendix 1"),  # 부록 · 부분 제목은 label 그대로
        (DOCINFO, [], "Document Information"),
    ],
)
def test_step_no_follows_the_answer_sheet_forms(paragraph: StepParagraph, preceding: list[StepParagraph], expected: str) -> None:
    assert format_step_no(paragraph, preceding) == expected


def test_step_no_letter_under_step() -> None:
    assert format_step_no(B, [CH2, S21]) == "B (Chapter 2, 2.1)"


def test_step_no_front_number() -> None:
    assert format_step_no(ONE, [C612]) == "1 (6.1.2)"


def test_step_no_unnumbered_uses_above() -> None:
    none_p = sp("", "none", 3)

    assert format_step_no(none_p, [C632]) == "6.3.2"
    # 가까운 윗 번호 문단이 글자 문단이면 그 문단의 Step No.(괄호까지)
    assert format_step_no(none_p, [CH2, S21, B]) == "B (Chapter 2, 2.1)"
    # 번호 없는 문단이 줄지어 있어도 가장 가까운 윗 번호 문단까지 올라간다
    assert format_step_no(none_p, [C632, sp("", "none", 3), sp("", "none", 3)]) == "6.3.2"


def test_step_no_unnumbered_first_uses_title() -> None:
    assert format_step_no(sp("", "none", 1, "폐기 기록"), []) == "폐기 기록"
    # 위에 번호 없는 문단뿐이면 대표 줄 제목
    assert format_step_no(sp("", "none", 1, "폐기 기록"), [sp("", "none", 1, "표지")]) == "폐기 기록"


def test_step_no_ignores_a_letter_of_the_same_depth_when_looking_for_the_holder() -> None:
    # 글자 B 다음의 글자 C는 B가 아니라 단계 아래다
    assert format_step_no(sp("C", "letter", 3), [CH2, S21, B]) == "C (Chapter 2, 2.1)"


def test_step_no_never_has_a_duplicate_tail() -> None:
    # 같은 경로가 두 번 나온 문단도 문서에 적힌 번호 그대로(#2 꼬리는 화면 라벨만)
    assert format_step_no(sp("4.2", "step", 2), [sp("Chapter 4", "chapter", 1)]) == "Chapter 4, 4.2"



C611 = sp("6.1.1", "clause", 3)
TABLE_1, FIGURE_3 = sp("", "table", 4, name="Table 1"), sp("", "figure", 3, name="Figure 3")


@pytest.mark.parametrize(
    ("paragraph", "preceding", "expected"),
    [
        (TABLE_1, [C611], "Table 1 (6.1.1)"),  # As-is 조항 아래 표 오브젝트
        (FIGURE_3, [CH2, S21], "Figure 3 (Chapter 2, 2.1)"),  # To-be 단계 아래 그림
        (sp("", "table", 4, name="Table 1"), [CH2, S21, B], "Table 1 (Chapter 2, 2.1)"),  # 원래 문단이 글자 B여도 괄호는 겹치지 않는다
        (sp("", "table", 1, name="Table 1"), [], "Table 1"),  # 위 번호 없음
        (sp("", "none", 3), [C611, TABLE_1], "6.1.1"),  # 오브젝트 뒤 번호 없는 문단은 오브젝트를 건너뛴다
        (sp("B", "letter", 5), [C611, TABLE_1], "B (6.1.1)"),  # 글자의 윗 문단도 오브젝트가 아니다
        # 저장된 level은 만든 뒤 낡을 수 있다(원래 문단 "6"이 5.2.1.1에 합쳐짐) — 원래 문단은 level이 아니라 바로 앞 문단이다
        (sp("", "figure", 2, name="Figure 1"), [sp("5", "clause", 1), sp("5.2.1.1", "clause", 4)], "Figure 1 (5.2.1.1)"),
        (sp("", "table", 2, name="Table 2"), [CH2, S21, sp("B", "letter", 3), TABLE_1], "Table 2 (Chapter 2, 2.1)"),  # 글자 B 뒤 둘째 오브젝트
        (sp("", "table", 3, name="Table 3"), [C611, sp("", "none", 3)], "Table 3 (6.1.1)"),  # 번호 없는 원래 문단은 그 위 번호 문단
    ],
)
def test_step_no_of_objects(paragraph: StepParagraph, preceding: list[StepParagraph], expected: str) -> None:
    assert format_step_no(paragraph, preceding) == expected


# --- 줄 대상의 Step No.(줄 단위 매핑 설계 §5.2 L-step) — 번호 있는 줄의 표지 + 쉼표 꼴 괄호, 표지가 없으면 문단의 Step No. ---

CH1, S12, A_OF_12 = sp("Chapter 1", "chapter", 1), sp("1.2", "step", 2), sp("A", "letter", 3)
C611, TABLE1 = sp("6.1.1", "clause", 3), sp("", "table", 4, name="Table 1")


def test_step_no_named_numberless() -> None:
    # 이름 넣은 번호 없는 문단(L-name) — 이름 + 윗 번호 문단을 괄호에, 위에 번호가 없으면 이름만. 이름 없는 문단은 그대로
    named = sp("", "none", 3, "sample prep line", name="Sample prep")

    assert format_step_no(named, [CH2, S21]) == "Sample prep (Chapter 2, 2.1)"
    assert format_step_no(named, []) == "Sample prep"
    assert format_step_no(sp("", "none", 3), [CH2, S21]) == "Chapter 2, 2.1"
    # 이름 문단 아래 번호 없는 문단은 이름 문단이 아니라 윗 번호 문단을 읽는다
    assert format_step_no(sp("", "none", 3), [CH2, S21, named]) == "Chapter 2, 2.1"


def test_line_step_no_in_named() -> None:
    assert format_line_step_no(["1)"], sp("", "none", 3, name="Sample prep"), [CH2, S21]) == "1) (Sample prep, Chapter 2, 2.1)"


@pytest.mark.parametrize(
    ("markers", "paragraph", "preceding", "expected"),
    [
        (["1)"], S21, [CH2], "1) (Chapter 2, 2.1)"),  # b 줄 하나
        (["1)", "2)"], S21, [CH2], "1), 2) (Chapter 2, 2.1)"),  # c 줄 둘
        ([], S21, [CH2], "Chapter 2, 2.1"),  # d 표지 없음 — 문단의 Step No.
        (["2)", ""], S21, [CH2], "2) (Chapter 2, 2.1)"),  # e 번호 없는 줄은 표지를 내지 않는다
        ([""], A_OF_12, [CH1, S12], "A (Chapter 1, 1.2)"),  # f 글자 문단 안 번호 없는 줄
        (["1)"], B, [CH2, S21], "1) (B, Chapter 2, 2.1)"),  # 글자 문단 안 — 괄호는 쉼표로 편다
        (["1)"], TABLE1, [C611], "1) (Table 1, 6.1.1)"),  # 오브젝트 안
        (["1)"], sp("", "none", 3), [CH2, S21], "1) (Chapter 2, 2.1)"),  # 번호 없는 문단(이름 없음) — 위 번호 문단
        (["1)"], sp("", "none", 1, "폐기 기록"), [], "1) (폐기 기록)"),  # 위 번호 문단이 없으면 제목
        (["1)"], sp("", "none", 1), [], "1)"),  # 제목도 없으면 표지만
    ],
)
def test_line_step_no_cases(markers: list[str], paragraph: StepParagraph, preceding: list[StepParagraph], expected: str) -> None:
    assert format_line_step_no(markers, paragraph, preceding) == expected
