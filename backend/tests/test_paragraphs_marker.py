"""줄 머리 표지(paragraphs.read_line_marker) — Excel 줄 Step No. · 칩이 쓰는 `1)` 같은 표지의 꼴(줄 단위 매핑 설계 §5.2)."""

import pytest

from app.sop.paragraphs import read_line_marker


@pytest.mark.parametrize(("text", "auto_label", "expected"), [
    ("1) Place the sample.", None, "1)"),
    ("(1) Place the sample.", None, "(1)"),
    ("1. Place the sample.", None, "1."),
    ("12) Twelfth step.", None, "12)"),
    ("a) Check the seal.", None, "a)"),
    ("(a) Check the seal.", None, "(a)"),
    ("a. Check the seal.", None, "a."),
    ("B. Confirm the zero.", None, "B."),
    ("가. 시료를 놓는다.", None, "가."),
    ("가) 시료를 놓는다.", None, "가)"),
    ("(가) 시료를 놓는다.", None, "(가)"),
    ("① Place the sample.", None, "①"),
    ("①Place the sample.", None, "①"),
    ("  2) Leading blanks.", None, "2)"),
    ("Place the sample.", "2)", "2)"),
    ("", "3.", "3."),
])
def test_read_line_marker_forms(text: str, auto_label: str | None, expected: str) -> None:
    assert read_line_marker(text, auto_label) == expected


@pytest.mark.parametrize("text", [
    "• Bullet item.",
    "- Dash item.",
    "2.5 mL of the buffer.",
    "2024.01.15 record.",
    "1.1 Paragraph number.",
    "Place the sample.",
    "e.g. something.",
    "한다. 두 글자 앞은 표지가 아니다.",
    "1234) Too many digits.",
    "",
])
def test_read_line_marker_refuses_other_heads(text: str) -> None:
    assert read_line_marker(text) == ""


def test_text_marker_wins_over_auto_label() -> None:
    assert read_line_marker("(2) Typed.", "1)") == "(2)"
    assert read_line_marker("Typed.", "•") == ""  # 자동 글머리표는 표지가 아니다
