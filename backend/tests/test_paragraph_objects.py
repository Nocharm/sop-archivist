"""표 · 그림 오브젝트(설계 2026-12-10 §5.2 ~ §5.5) — 범위 고르기 · 이름 미리 채움(순수), 만들기 · 풀기 · 이름 · 이웃 거절 · 되돌리기(API)."""

from dataclasses import dataclass

import pytest

from app.sop.paragraph_edit import ObjectRange, find_object_range, suggest_object_name


@dataclass
class _Line:
    id: int
    paragraph_id: int
    kind: str
    text: str = ""
    table_index: int | None = None
    row_index: int | None = None
    col_index: int | None = None
    hidden: bool = False
    lang: str = "en"
    noise_kind: str | None = None
    number_hidden_len: int = 0


@dataclass
class _Table:
    table_index: int
    parent_index: int | None = None
    is_frame: bool = False


@dataclass
class _Paragraph:
    id: int
    label_kind: str


# 문단 1(6.1.1): 제목 · 글 · 캡션 en · 숨은 캡션 ko · 표 0(안쪽 표 1) · 표 뒤 글 · 그림 · 숨은 글 · 캡션 · 끝 글. 문단 2: 행 줄 하나뿐인 표 2
LINES = [
    _Line(1, 1, "heading", "6.1.1 Setup"),
    _Line(2, 1, "sentence", "Intro."),
    _Line(3, 1, "caption", "Table 1. Login fields"),
    _Line(4, 1, "caption", "표 1. 로그인 칸", hidden=True, lang="ko"),
    _Line(5, 1, "table", table_index=0),
    _Line(6, 1, "cell", "Item", table_index=0, row_index=0, col_index=0),
    _Line(7, 1, "cell", "Value", table_index=0, row_index=0, col_index=1),
    _Line(8, 1, "table", table_index=1),
    _Line(9, 1, "cell", "Inner", table_index=1, row_index=0, col_index=0),
    _Line(10, 1, "figure", table_index=0, row_index=1, col_index=0),
    _Line(11, 1, "sentence", "After table."),
    _Line(12, 1, "figure"),
    _Line(13, 1, "sentence", "Hidden note.", hidden=True),
    _Line(14, 1, "caption", "Figure 2 Rotor"),
    _Line(15, 1, "sentence", "Tail."),
    _Line(16, 2, "heading", "6.1.2 Next"),
    _Line(17, 2, "table", table_index=2),
    _Line(18, 2, "cell", "A | B", table_index=2, row_index=0),
    _Line(19, 2, "sentence", "End."),
]
TABLES = {0: _Table(0), 1: _Table(1, parent_index=0), 2: _Table(2)}
PARAGRAPHS = [_Paragraph(1, "clause"), _Paragraph(2, "clause")]
TABLE_RANGE = ObjectRange(kind="table", line_ids=(3, 4, 5, 6, 7, 8, 9, 10), host_id=1, caption_ids=(3, 4))
FIGURE_RANGE = ObjectRange(kind="figure", line_ids=(12, 13, 14), host_id=1, caption_ids=(14,))


@pytest.mark.parametrize(
    ("line_id", "caption_of", "expected"),
    [
        (5, {}, TABLE_RANGE),  # 표 자리 줄 — 표 가족 전부 + 앞 캡션 두 언어(숨은 줄도 범위에)
        (8, {}, TABLE_RANGE),  # 안쪽 표 자리 줄 — 바깥 표로 올라간다
        (6, {}, "not_object_start"),  # 표 칸 줄
        (18, {}, "not_object_start"),  # 행 줄
        (10, {}, "not_object_start"),  # 표 안 그림
        (2, {}, "not_object_start"),  # 글 줄
        (12, {}, FIGURE_RANGE),  # 표 밖 그림 — 뒤 캡션, 사이 숨은 줄은 범위에, 캡션 아닌 보이는 줄에서 멈춤
        (14, {14: 12}, FIGURE_RANGE),  # 캡션 줄 — 가리키는 그림에서
        (14, {}, FIGURE_RANGE),  # 캡션 줄, 표시 없음 — 바로 앞 그림으로 짐작
        (3, {}, TABLE_RANGE),  # 캡션 줄, 표시 없음 — 앞은 글이라 바로 뒤 표로
        (3, {3: 5}, TABLE_RANGE),
        (17, {}, ObjectRange(kind="table", line_ids=(17, 18), host_id=2, caption_ids=())),
    ],
)
def test_object_range_picks_the_table_or_figure_with_its_captions(
    line_id: int, caption_of: dict[int, int], expected: ObjectRange | str
) -> None:
    assert find_object_range(LINES, TABLES, PARAGRAPHS, line_id, caption_of) == expected


def _step_table(*, frame: bool = False, object_kind: str | None = None) -> tuple[list[_Line], dict[int, _Table], list[_Paragraph]]:
    lines = [
        _Line(1, 1, "heading", "7.2 Cleaning"),
        _Line(2, 1, "table", table_index=0),
        _Line(3, 1, "cell", "Clean the nozzle.", table_index=0, row_index=0, col_index=1),
        _Line(4, 2, "cell", "7.2.1 Open the valve.", table_index=0, row_index=1, col_index=1),
    ]
    paragraphs = [_Paragraph(1, object_kind or "clause"), _Paragraph(2, "step")]
    return lines, {0: _Table(0, is_frame=frame)}, paragraphs


def test_object_range_refusals() -> None:
    lines, tables, paragraphs = _step_table()
    assert find_object_range(lines, tables, paragraphs, 2, {}) == "spans_paragraphs"  # 행이 단계 문단을 연다
    lines, tables, paragraphs = _step_table(frame=True)
    assert find_object_range(lines, tables, paragraphs, 2, {}) == "frame_table"
    only = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "table", table_index=0), _Line(3, 2, "cell", "x", table_index=0, row_index=0, col_index=0)]
    paragraphs = [_Paragraph(1, "clause"), _Paragraph(2, "none")]
    assert find_object_range(only, {0: _Table(0)}, paragraphs, 2, {}) == "whole_paragraph"  # 문단이 표뿐
    opening = [*only, _Line(4, 2, "sentence", "After.")]
    assert find_object_range(opening, {0: _Table(0)}, paragraphs, 2, {}) == "includes_opening"  # 표 첫 칸이 문단을 연다
    inside = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "caption", "Table 1"), _Line(3, 2, "table", table_index=0),
              _Line(4, 2, "cell", "x", table_index=0, row_index=0, col_index=0)]
    assert find_object_range(inside, {0: _Table(0)}, [_Paragraph(1, "clause"), _Paragraph(2, "table")], 3, {}) == "already_object"


@pytest.mark.parametrize(
    ("captions", "output_lang", "expected"),
    [
        ([("Table 1. Login fields", "en")], "en", "Table 1"),
        ([("Fig. 3 Rotor", "en")], "en", "Figure 3"),
        ([("FIGURE 12: Flow", "en")], "en", "Figure 12"),
        ([("Table 2. Reagents", "en"), ("표 2 시약", "ko")], "ko", "표 2"),
        ([("그림 4 구성", "ko")], "ko", "그림 4"),
        ([("Table 5 Limits", "en")], "ko", "Table 5"),  # 출력 언어 캡션이 없으면 다른 언어 캡션의 규칙
        ([("Login fields", "en")], "en", ""),  # 번호 없음 — 사람이 적는다
        ([], "en", ""),
    ],
)
def test_object_name_from_the_caption(captions: list[tuple[str, str]], output_lang: str, expected: str) -> None:
    lines = [_Line(index + 1, 1, "caption", text, lang=lang) for index, (text, lang) in enumerate(captions)]
    assert suggest_object_name(lines, output_lang) == expected
