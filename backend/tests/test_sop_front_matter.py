"""본문 앞부분(front) · 개정 이력(history) — 저절로 지울 줄을 찾는 규칙(noise.find_noise_lines, 순수 함수)."""

import time
from dataclasses import replace
from collections.abc import Sequence

import pytest

from app.sop.noise import (
    NOISE_FRONT,
    NOISE_HISTORY,
    NOISE_KINDS,
    NOISE_TOC,
    NoiseLine,
    find_body_starts,
    find_noise_lines,
    find_second_half,
    is_history_heading,
)
from tests.docx_factory import (
    make_drawing_run,
)


KO, EN, BOTH, NEUTRAL = frozenset({"ko"}), frozenset({"en"}), frozenset({"ko", "en"}), frozenset()


# --- 판정 규칙(순수) ---


def _line(kind: str, text: str, langs: frozenset[str] = KO, **fields) -> NoiseLine:
    return NoiseLine(
        kind=kind, text=text, langs=langs, number=fields.get("number"), level=fields.get("level"),
        is_body=fields.get("is_body", True), is_flow=fields.get("is_flow", True), noise=fields.get("noise"),
    )


def _p(text: str, langs: frozenset[str] = KO, **fields) -> NoiseLine:
    return _line("sentence", text, langs, **fields)


def _h(text: str, langs: frozenset[str] = KO, *, level: int = 1, number: str | None = None, **fields) -> NoiseLine:
    return _line("heading", text, langs, level=level, number=number, **fields)


def _toc(text: str, langs: frozenset[str] = KO) -> NoiseLine:
    return _p(text, langs, noise=NOISE_TOC)


def _table(*cells: str, langs: frozenset[str] = KO) -> list[NoiseLine]:
    return [
        _line("table", "", langs, is_flow=False), *(_line("cell_sentence", cell, langs, is_flow=False) for cell in cells),
    ]


def _find(lines: list[NoiseLine], *, separate: bool = False) -> list[str | None]:
    found = find_noise_lines(lines, separate=separate)
    return [found.get(index) for index in range(len(lines))]


BODY = [_h("1. 목적", number="1."), _p("탱크 세척 방법을 정한다."), _h("2. 범위", number="2."), _p("합성 공정에 적용한다.")]
EN_BODY = [
    _h("1. Purpose", EN, number="1."), _p("This procedure defines how to clean the tank.", EN),
    _h("2. Scope", EN, number="2."), _p("It applies to the synthetic process.", EN),
]


def test_everything_before_chapter_one_is_front_and_contents_stay_contents() -> None:
    front = [
        _p("합성 표준 절차서"), *_table("문서 번호", "SOP-QC-0001", langs=BOTH), *_table("작성", "검토", "승인"),
        _h("Summary of Changes", EN), *_table("개정", "1. 처음 만듦"), _p("목차"),
    ]
    contents = [_toc("1. 목적 ........ 3"), _toc("2. 범위 ........ 3")]

    assert _find([*front, *contents, *BODY]) == [NOISE_FRONT] * len(front) + [None] * (len(contents) + len(BODY))


def test_each_half_of_a_separate_document_drops_its_own_front() -> None:
    korean = [_p("합성 표준 절차서"), *_table("승인", "홍보팀"), _toc("1. 목적 ........ 3")]
    tail = [_p("첨부 1 기록지"), *_table("항목", "온도")]
    english = [_p("Synthetic Standard Procedure", EN), *_table("Approved", langs=EN), _toc("1. Purpose ........ 3", EN)]
    lines = [*korean, *BODY, *tail, *english, *EN_BODY]

    assert _find(lines, separate=True) == [
        *[NOISE_FRONT] * 4, None, *[None] * (len(BODY) + len(tail)), *[NOISE_FRONT] * 3, None, *[None] * len(EN_BODY)
    ]
    assert find_body_starts(lines, separate=True) == [5, 5 + len(BODY) + len(tail) + len(english)]


def test_a_korean_attachment_table_is_not_taken_by_the_second_half() -> None:
    korean = [_p("합성 표준 절차서"), *_table("승인")]
    bilingual = _table("항목 Item", "온도", langs=BOTH)
    english = [_p("Synthetic Standard Procedure", EN), *_table("Approved", langs=EN)]

    found = _find([*korean, *BODY, *bilingual, *english, *EN_BODY], separate=True)

    assert found == [NOISE_FRONT] * 3 + [None] * (len(BODY) + len(bilingual)) + [NOISE_FRONT] * 3 + [None] * len(EN_BODY)


def test_a_leading_figure_of_the_second_run_is_left_alone() -> None:
    # 첫 반쪽 끝의 그림은 어느 쪽인지 알 수 없다 — 사이에 낀 그림은 앞부분이다
    figure = _line("figure", "", NEUTRAL, is_flow=False)
    korean = [_p("합성 표준 절차서"), figure, _p("합성 팀 발행")]
    english = [_p("Synthetic Standard Procedure", EN), figure, _p("Issued by the synthetic team", EN)]

    found = _find([*korean, *BODY, figure, *english, *EN_BODY], separate=True)

    assert found == [NOISE_FRONT] * 3 + [None] * (len(BODY) + 1) + [NOISE_FRONT] * 3 + [None] * len(EN_BODY)


def test_the_second_front_must_have_the_shape_of_the_first() -> None:
    # 첫 반쪽 끝에 이어진 영어 줄과 가를 수 없으면 표시하지 않는다 — 첫 반쪽의 앞부분과 같은 꼴만
    korean = [_p("합성 표준 절차서"), *_table("승인")]
    abbreviations = [_p("QA: Quality Assurance", EN), _p("HEPA: High Efficiency Particulate Air", EN)]
    record = _table("Item", "Value", langs=EN)
    english = [_p("Synthetic Standard Procedure", EN), *_table("Approved", langs=EN)]
    head = [NOISE_FRONT] * 3 + [None] * len(BODY)

    tail = [None] * len(EN_BODY)
    assert _find([*korean, *BODY, *abbreviations, *english, *EN_BODY], separate=True) == [*head, None, None, *[NOISE_FRONT] * 3, *tail]
    assert _find([*korean, *BODY, *record, *english, *EN_BODY], separate=True) == [*head, *[None] * 3, *[NOISE_FRONT] * 3, *tail]
    for run in (abbreviations, record, [*abbreviations, *record, *abbreviations], english[:1]):
        assert _find([*korean, *BODY, *run, *EN_BODY], separate=True) == [*head, *[None] * len(run), *tail]
    # 글뿐인 앞부분은 다른 글과 가를 수 없다
    assert _find([_p("합성 표준 절차서"), *BODY, abbreviations[0], *EN_BODY], separate=True) == [NOISE_FRONT, *[None] * (len(BODY) + 1), *tail]


def test_interleaved_documents_have_one_start() -> None:
    lines = [_p("합성 표준 절차서"), *BODY, _p("Synthetic note", EN), *EN_BODY]

    assert find_body_starts(lines, separate=False) == [1]
    assert _find(lines) == [NOISE_FRONT] + [None] * (len(lines) - 1)


def test_a_one_inside_a_table_is_not_a_start() -> None:
    cells = [_line("table", "", KO, is_flow=False), _line("cell_sentence", "1. 처음 만듦", KO, is_flow=False, number="1.")]

    assert _find([_p("표지"), *cells]) == [None] * 3
    assert _find([_p("표지"), *cells, *BODY]) == [NOISE_FRONT] * 3 + [None] * len(BODY)


def test_a_band_heading_is_a_start() -> None:
    body = [_h("1 목적", number="1"), _p("탱크 세척 방법을 정한다."), _h("2 범위", number="2")]

    assert _find([_p("표지"), *body]) == [NOISE_FRONT, None, None, None]


def test_header_and_footer_lines_are_never_marked() -> None:
    header = _p("합성 머리말", is_body=False)

    history = [_h("개정 이력", number="9."), *_table("개정", "내용")]

    assert _find([header, _p("표지"), *BODY, *history, header]) == [
        None, NOISE_FRONT, *[None] * len(BODY), *[NOISE_HISTORY] * 4, None
    ]


def test_history_before_chapter_one_is_front() -> None:
    assert _find([_h("Revision History", EN), _p("처음 만들었다."), *BODY]) == [NOISE_FRONT] * 2 + [None] * len(BODY)


def test_history_ends_at_a_heading_of_the_same_or_higher_level() -> None:
    history = [
        _h("9. Document Change History", EN, number="9."), _p("개정 내용을 적는다."), _h("9.1 개정 1", level=2, number="9.1"),
        *_table("Rev", "Change", langs=EN),
    ]
    after = [_h("10. 첨부", number="10."), _p("기록지를 붙인다.")]

    assert _find([*BODY, *history, *after]) == [None] * len(BODY) + [NOISE_HISTORY] * len(history) + [None] * 2
    nested = [_h("9. 기록", number="9."), _h("9.1 개정 이력", level=2, number="9.1"), _p("처음 만들었다."), *_table("개정"), *after]
    assert _find([*BODY, *nested]) == [None] * (len(BODY) + 1) + [NOISE_HISTORY] * 4 + [None] * 2


def test_history_is_its_heading_and_one_history_table() -> None:
    # 조금이라도 다른 꼴이면 표시하지 않는다 — 이력 표가 없거나, 다른 표이거나, 사이에 글이 많거나, 다른 절이 시작했거나
    heading, table, after = _h("2. 개정 이력", number="2."), _table("Rev", "Change", langs=EN), _p("기록지를 붙인다.")
    body = [_h("1. 목적", number="1."), _p("탱크 세척 방법을 정한다."), _p("탱크를 비운다."), _h("3. 첨부", number="3.")]
    marked = [NOISE_HISTORY] * 4

    assert _find([*body, heading, *table, after, *_table("항목")]) == [None] * 4 + marked + [None] * 3
    for between in (
        [_p("3. 절차", number="3.")], [_p("부록 A 기록지")], [_p("첨부 1")], [_p("제3장 절차")], [_h("절차")], [_p("가다."), _p("나다."), _p("다다.")],
        [_line("figure", "", NEUTRAL, is_flow=False)],
    ):
        assert _find([*body, heading, *between, *table]) == [None] * (4 + 1 + len(between) + 3)
    assert _find([*body, heading, *_table("항목", "값")]) == [None] * 8
    assert _find([*body, heading, after]) == [None] * 6
    # 이력 절 안의 하위 번호는 끝이 아니다
    assert _find([*body, heading, _p("2.1 처음 만들었다.", number="2.1"), *table]) == [None] * 4 + [NOISE_HISTORY] * 5
    # 한/영 따로 문서에서 다른 언어의 글이 나오면 다른 반쪽이다
    other = [heading, _p("Synthetic Standard Procedure", EN), *_table("Date", langs=EN)]
    assert _find([*body, *other], separate=True) == [None] * 8


def test_no_chapter_one_marks_nothing() -> None:
    lines = [_p("합성 안내문"), *_table("작성"), _h("2. 범위", number="2."), _h("개정 이력"), _p("처음 만들었다.")]

    assert _find(lines) == [None] * len(lines)
    assert find_body_starts(lines, separate=False) == []


def test_a_list_one_inside_a_body_that_starts_elsewhere_marks_nothing() -> None:
    # 5장에서 시작하는 문서의 단계 "1." — 앞의 장을 앞부분으로 지우지 않는다(Review Focus 4)
    numbered = [_h("5. 절차", number="5."), _p("탱크를 비운다."), _p("1. 전원을 켠다.", number="1.")]
    clauses = [_p("5.1 탱크를 비운다.", number="5.1"), _p("1. 전원을 켠다.", number="1.")]
    # 번호 없는 장 제목 아래의 단계도 본문 시작이 아니다
    unnumbered = [_h("목적"), _p("탱크 세척 방법을 정한다."), _h("절차"), _p("1. 전원을 켠다.", number="1.")]
    deeper = [_h("절차"), _h("1. 준비", level=2, number="1."), _p("탱크를 비운다.")]

    for lines in (numbered, clauses, unnumbered, deeper):
        assert _find(lines) == [None] * len(lines)
        assert find_body_starts(lines, separate=False) == []


def test_front_titles_and_dates_do_not_hide_chapter_one() -> None:
    front = [_h("승인"), _p("2026.01.02 작성", number="2026.01.02"), _p("01 개정", number="01"), _h("개정 이력")]

    assert _find([*front, *BODY]) == [NOISE_FRONT] * 4 + [None] * len(BODY)
    # 장 번호를 글로만 쓴 문서 — 제목이 없으면 번호 문단이 본문 시작이다
    typed = [_p("1. 목적", number="1."), _p("글이다."), _p("2. 범위", number="2.")]
    assert _find([_p("표지"), *typed]) == [NOISE_FRONT, None, None, None]
    # 단계 목록("1." 바로 뒤 "2.", 마침표로 끝난 글, 앞에 문장)은 장이 아니다
    assert _find([_p("표지"), _p("1. 전원 켜기", number="1."), _p("2. 압력 확인", number="2.")]) == [None] * 3
    assert _find([_p("표지"), _p("1. 전원을 켠다.", number="1."), _p("글이다."), _p("2. 범위", number="2.")]) == [None] * 4
    assert _find([_p("표지"), _p("탱크를 비운다."), *typed]) == [None] * 5
    # 마침표 없이 끝난 한글 문장과 긴 글도 문장이다
    assert _find([_p("표지"), _p("1. 전원을 켠다", number="1."), _p("글"), _p("2. 압력을 확인한다", number="2.")]) == [None] * 4
    for text in ("탱크를 비운다", "물을 채울 것", "긴 글 " * 40):
        assert _find([_p("표지"), _p(text), *typed]) == [None] * 5


def test_more_front_than_body_marks_nothing() -> None:
    front = [_p(f"표지 글 {n}") for n in "가나다라마"]

    assert _find([*front, *BODY]) == [None] * 9
    assert _find([*front[:4], *BODY]) == [NOISE_FRONT] * 4 + [None] * 4
    # 문장은 둘까지 — 개정 요약 아래의 문장은 세지 않는다
    prose = [_p(f"합성 안내 {n}이다.") for n in "가나다"]
    assert _find([*prose, *BODY]) == [None] * 7
    assert _find([*prose[:2], *BODY]) == [NOISE_FRONT] * 2 + [None] * 4
    assert _find([_h("Summary of Changes", EN), *prose, *BODY]) == [NOISE_FRONT] * 4 + [None] * 4


@pytest.mark.parametrize(
    "text",
    ["Summary of Change", "SUMMARY OF CHANGES", "Revision History", "Document Change History", "개정 이력", "변경이력",
     "9. Document Change History", "변경 이력 (Revision History)", "개정 이력 / Revision History:"],
)
def test_history_headings(text: str) -> None:
    assert is_history_heading(text)


@pytest.mark.parametrize(
    "text",
    ["변경 관리", "Change Control", "개정 이력 관리 절차", "Revision", "", "개정 이력 " * 60, "6. 변경 관리 (변경 이력)", "변경 이력 / 승인 기록"],
)
def test_other_headings_are_not_history(text: str) -> None:
    assert not is_history_heading(text)


def test_noise_kinds_fit_the_column() -> None:
    assert NOISE_KINDS == (NOISE_TOC, NOISE_FRONT, NOISE_HISTORY) == ("toc", "front", "history")
    assert max(map(len, NOISE_KINDS)) <= 8


# --- 올린 문서 (통합) ---

PICTURE, SECOND_PICTURE = (f"<w:p>{make_drawing_run(name)}</w:p>" for name in ("image1.png", "image2.png"))
TITLE, EN_TITLE = "합성 표준 절차서", "Synthetic Standard Procedure"
PURPOSE, SCOPE = "탱크 세척 방법을 정한다.", "합성 공정에 적용한다."


# --- 큰 문서 · 이상한 번호 ---


@pytest.mark.parametrize("number", ["²", "２", "²²", "①", "٣"])
def test_odd_digit_numbers_are_not_chapters(number: str) -> None:
    # "²".isdigit()은 참이지만 int()가 던진다 — 올리기가 계속 실패하지 않게
    lines = [_p("표지"), _h("1. 목적", number="1."), _p("글"), _h("다음", number=f"{number}.")]

    assert find_body_starts(lines, separate=False) == []
    typed = [_p("표지"), _p("1. 목적", number="1."), _p("글"), _p("다음", number=f"{number}.")]
    assert find_body_starts(typed, separate=False) == []


def _build_big_lines(size: int) -> list[NoiseLine]:
    """최악 꼴 — 이력 제목과 표, 1장 제목이 되풀이되고 표마다 칸이 묶인다(한/영 반쪽)."""
    lines = [_p("합성 표준 절차서"), *_table("승인"), *BODY]
    while len(lines) < size:
        half = EN if len(lines) > size // 2 else KO
        lines += [_h("1. 목적", half, number="1."), _h("개정 이력", half)]
        at = len(lines)
        lines.append(_line("table", "", half, is_flow=False))
        lines += [replace(_line("cell_sentence", "개정", half, is_flow=False), group=at) for _ in range(3)]
        lines += [_p("글이다.", half), _p("2.1 글", half, number="2.1")]
    return lines


class _CountedLines(list):
    """읽은 줄 수를 센다 — 자리로 읽기는 1, 자르기는 그 길이, 훑기는 줄마다 1. 벽시계 없이 일의 양을 잰다(부하에서 흔들리지 않게)."""

    reads = 0

    def __getitem__(self, key):  # type: ignore[override]
        found = super().__getitem__(key)
        self.reads += len(found) if isinstance(key, slice) else 1
        return found

    def __iter__(self):  # type: ignore[override]
        for line in super().__iter__():
            self.reads += 1
            yield line


def _judge(lines: Sequence[NoiseLine]) -> None:
    find_noise_lines(lines, separate=True)
    find_second_half(lines, find_body_starts(lines, separate=True))


def test_judging_a_big_document_stays_linear() -> None:
    # 줄을 네 배로 늘려도 읽는 줄이 네 배쯤이다 — 표나 제목마다 문서 전체를 훑으면 열여섯 배가 된다
    def count_reads(size: int) -> int:
        lines = _CountedLines(_build_big_lines(size))
        _judge(lines)
        return lines.reads

    small, big = count_reads(12_500), count_reads(50_000)

    assert big < 8 * small, (small, big)
    # 줄 수와 상관없이 오래 걸리지 않는다 — 다른 일에 나눠 쓴 시간을 빼려고 이 프로세스의 CPU 시간으로 잰다
    began = time.process_time()
    _judge(_build_big_lines(50_000))
    assert time.process_time() - began < 5
