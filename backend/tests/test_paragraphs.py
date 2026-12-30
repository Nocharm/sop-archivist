"""문단 파서(app.sop.paragraphs) — 줄은 v1 줄과 같고, 문단 시작 · 숨김 처음 값이 두 쪽 같은 규칙으로 나온다."""

import inspect
from dataclasses import asdict, dataclass, replace

import pytest

from app.sop.asis_lines import build_asis_lines
from app.sop.constants import LINE_NUMBER_MAX
from app.sop.paragraphs import (
    DEFAULT_RULES, HeadContext, KeptTitle, ParsedDocument, build_head_context, find_kept_titles, parse_document, read_line_front_number,
    read_paragraph_head,
)
from scripts.synthetic_tobe import WiChapter, WiLine, WiSpec, WiStep, build_wi
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import CASES as GOLDEN_CASES
from tests.golden.asis_cases import STYLES, h
from tests.paragraph_cases import (
    KO_EN_ALTERNATING, NO_OUTPUT_LANGUAGE, PARAGRAPH_CASES, TOC_HISTORY, load_case_input, parse_bytes, parse_input, read_case_input,
)


def _parse_body(body: str, output_lang: str = "ko", rules=DEFAULT_RULES) -> ParsedDocument:
    return parse_bytes(build_docx(body, styles=STYLES), output_lang, rules)


def _lines_of(doc: ParsedDocument, label: str) -> list[str]:
    index = next(paragraph.order_index for paragraph in doc.paragraphs if paragraph.label == label)
    return [line.text for line in doc.lines if line.paragraph_index == index]


def _line(doc: ParsedDocument, text: str):
    return next(line for line in doc.lines if line.text == text)


@pytest.mark.parametrize("key", sorted(GOLDEN_CASES))
def test_lines_match_v1_golden(key: str) -> None:
    # 줄은 build_asis_lines 그대로다 — 그 줄이 v1 골든(tests/golden/asis_v1.json)과 같은지는 test_asis_lines가 본다
    case = read_case_input(GOLDEN_CASES[key](), "ko")
    expected = build_asis_lines(case.result.blocks, case.result.tables, case.layout, case.image_md5s).lines
    parsed = parse_input(case).lines
    assert [(line.order_index, line.text, line.kind, line.lang) for line in parsed] == [
        (index, line.text, line.kind, line.lang) for index, line in enumerate(expected)
    ]


@pytest.mark.parametrize("name", sorted(PARAGRAPH_CASES))
def test_paragraph_is_contiguous_and_nonempty(name: str) -> None:
    doc = parse_input(load_case_input(name))
    indexes = [line.paragraph_index for line in doc.lines]
    assert indexes[0] == 0
    assert all(later - earlier in (0, 1) for earlier, later in zip(indexes, indexes[1:], strict=False))
    assert sorted(set(indexes)) == list(range(len(doc.paragraphs)))
    assert [paragraph.order_index for paragraph in doc.paragraphs] == list(range(len(doc.paragraphs)))


@pytest.mark.parametrize("name", ["tobe_wi", "tobe_sop", "asis_interleaved", "ko_en_halves"])
def test_same_input_same_output(name: str) -> None:
    case = PARAGRAPH_CASES[name]
    first, second = parse_bytes(case.build(), case.output_lang), parse_bytes(case.build(), case.output_lang)
    assert asdict(first) == asdict(second)
    assert "side" not in inspect.signature(parse_document).parameters


def test_clause_opens_by_number_depth() -> None:
    # max_depth 3일 때 네 마디 번호는 열지 않고 6.1.2 안의 줄이다(기본값은 채점이 고른다 — 여기서는 규칙 하나만 본다)
    doc = _parse_body(h("6 절차") + h("6.1 준비", 2) + h("6.1.2 점검", 3) + h("6.1.2.1 세부", 3), rules=replace(DEFAULT_RULES, max_depth=3))
    assert [paragraph.label for paragraph in doc.paragraphs] == ["6", "6.1", "6.1.2"]
    assert [paragraph.level for paragraph in doc.paragraphs] == [1, 2, 3]
    assert _lines_of(doc, "6.1.2") == ["6.1.2 점검", "6.1.2.1 세부"]


def test_clause_opens_down_to_eight_parts() -> None:
    # 기본값은 8마디까지 연다(화면 단계의 끝) — 아홉 마디는 앞 문단의 줄이다
    deep = ["6.1.2.1", "6.1.2.1.1", "6.1.2.1.1.1", "6.1.2.1.1.1.1", "6.1.2.1.1.1.1.1"]
    doc = _parse_body(h("6 절차") + h("6.1 준비", 2) + h("6.1.2 점검", 3) + "".join(h(f"{label} 세부", 3) for label in deep) + h("6.1.2.1.1.1.1.1.1 끝", 3))
    assert [paragraph.label for paragraph in doc.paragraphs] == ["6", "6.1", "6.1.2", *deep]
    assert [paragraph.level for paragraph in doc.paragraphs] == [1, 2, 3, 4, 5, 6, 7, 8]
    assert _lines_of(doc, deep[-1]) == ["6.1.2.1.1.1.1.1 세부", "6.1.2.1.1.1.1.1.1 끝"]


def test_fake_front_number_does_not_open() -> None:
    doc = _parse_body(p("합성 절차서") + p("6.5.1 합성 장비 사용 기록") + h("1 목적") + p("목적을 정한다.") + h("2 범위") + p("범위를 정한다."))
    front = doc.paragraphs[0]
    assert (front.label, front.label_kind) == ("", "none")
    assert [paragraph.label for paragraph in doc.paragraphs] == ["", "1", "2"]
    assert all(line.hidden for line in doc.lines if line.paragraph_index == 0)


def test_a_long_bare_auto_number_is_cut_to_the_number_column() -> None:
    # 글 없는 자동 번호는 60자까지 신호에 실린다 — 다음 줄의 번호 칸(doc_lines.number)에 그대로 쓰면 postgres가 업로드 · 다시 읽기를 거절한다
    case = read_case_input(build_docx(p("본문 글"), styles=STYLES), "ko")
    first, long_label = case.result.blocks[0], "Appendix " + "1." * 25
    blocks = (replace(first, signals={**first.signals, "labels_before": [[long_label, ""]]}), *case.result.blocks[1:])
    doc = parse_input(replace(case, result=replace(case.result, blocks=blocks)))
    line = _line(doc, "본문 글")
    assert line.number == long_label[:LINE_NUMBER_MAX] and line.number_source == "auto"
    assert all(len(row.number or "") <= LINE_NUMBER_MAX for row in doc.lines)


def _build_wi_one_chapter(*, blank_number_ko: bool = False) -> bytes:
    return build_wi(WiSpec(
        doc_no="WI-QA-0901", version="1.0", title_ko="합성 점검", title_en="Synthetic check", governing_sop="SOP-QA-0901",
        building="Plant A", has_icons=False,
        chapters=(WiChapter(
            number=1, title_ko="준비", title_en="Preparation", key_point_ko="장갑을 낀다.", key_point_en="Wear gloves.",
            steps=(WiStep(
                "수평 확인", "Check the level", "수평계를 본다.", "Look at the level.",
                (WiLine("A", "기포를 맞춘다.", "Center the bubble."), WiLine("B", "문을 닫는다.", "Close the door.")),
                blank_number_ko=blank_number_ko,
            ),),
        ),),
    ))


def test_wi_frame_rows_open_letters() -> None:
    doc = parse_bytes(_build_wi_one_chapter(), "ko")
    frame = [paragraph for paragraph in doc.paragraphs if paragraph.label_kind in ("chapter", "step", "letter")][:4]
    assert [paragraph.label for paragraph in frame] == ["Chapter 1", "1.1", "A", "B"]
    assert [paragraph.label_kind for paragraph in frame] == ["chapter", "step", "letter", "letter"]
    assert [paragraph.level for paragraph in frame] == [1, 2, 3, 3]


def test_blank_list_number_before_a_step_cell_keeps_the_step_and_its_letters_paired() -> None:
    # 실제 WI(2026-12-10): 국문 단계 칸 첫머리의 글 없는 자동 번호 문단이 행 첫 칸을 "1. 1.1. …"로 만들어 국문 1.1이 열리지 않았고,
    # 그 아래 A · B의 경로가 영문과 달라 영어 묶음에서 국문 글자 줄이 숨지 않았다
    doc = parse_bytes(_build_wi_one_chapter(blank_number_ko=True), "en")
    steps = [paragraph for paragraph in doc.paragraphs if paragraph.label_kind == "step"]
    assert [paragraph.label for paragraph in steps] == ["1.1", "1.1"]
    for text in ("기포를 맞춘다.", "문을 닫는다."):
        assert _line(doc, text).hidden, text
    assert not _line(doc, "Center the bubble.").hidden


def test_wi_front_tables_are_visible_paragraphs() -> None:
    doc = parse_bytes(_build_wi_one_chapter(), "ko")
    info = next(paragraph for paragraph in doc.paragraphs if paragraph.label == "Document Information")
    assert info.label_kind == "title"
    assert not _line(doc, "Governing SOP | SOP-QA-0901").hidden
    assert _line(doc, "Governing SOP | SOP-QA-0901").paragraph_index == info.order_index
    for title in ("Document Information", "Process Flow", "Document Relationships"):
        paragraph = next(paragraph for paragraph in doc.paragraphs if paragraph.label == title)
        assert paragraph.label_kind == "title"
        assert any(not line.hidden for line in doc.lines if line.paragraph_index == paragraph.order_index), title


def test_toc_and_history_start_hidden() -> None:
    doc = _parse_body(TOC_HISTORY)
    assert all(line.hidden for line in doc.lines if line.text.startswith(("목차", "1. 목적 ....", "2. 절차 ....")))
    history = _lines_of(doc, "3")
    assert history[0] == "3. 개정 이력"
    assert all(line.hidden for line in doc.lines if line.text in history)
    assert not _line(doc, "탱크 세척 방법을 정한다.").hidden


def test_other_language_lines_start_hidden() -> None:
    doc = _parse_body(KO_EN_ALTERNATING)
    assert [paragraph.label for paragraph in doc.paragraphs] == ["1", "2", "2.1", "2.1.1", "2.2"]
    assert _lines_of(doc, "2.1") == ["2.1 준비", "2.1 Preparation"]
    assert _line(doc, "2.1 Preparation").hidden and _line(doc, "Wait until the unit warms up.").hidden
    assert not _line(doc, "2.1 준비").hidden and not _line(doc, "장비가 데워질 때까지 기다린다.").hidden


def test_no_output_language_lines_start_visible() -> None:
    doc = _parse_body(NO_OUTPUT_LANGUAGE, "ko")
    assert [paragraph.label for paragraph in doc.paragraphs] == ["1", "2", "2.1", "2.2"]
    assert not any(line.hidden for line in doc.lines)


def test_line_front_numbers_open_one_level_down() -> None:
    doc = _parse_body(h("6 절차") + h("6.1 준비", 2) + h("6.1.2 점검", 3) + p("1. 수평을 본다.") + p("2. 라벨을 확인한다."))
    numbered = [paragraph for paragraph in doc.paragraphs if paragraph.label_kind == "front_number"]
    assert [paragraph.label for paragraph in numbered] == ["1", "2"]
    assert [paragraph.level for paragraph in numbered] == [4, 4]


def test_read_paragraph_head_none_for_body_text() -> None:
    doc = _parse_body(h("1 목적") + p("합성 장비의 사용 방법을 정한다."))
    context = HeadContext(open_label="1", open_kind="clause", open_level=1, in_front=False, first_body_number=(1,), frame_row=None)
    assert read_paragraph_head(_line(doc, "합성 장비의 사용 방법을 정한다."), context) is None
    assert read_paragraph_head(_line(doc, "1 목적"), replace(context, open_label="", open_kind="none")) is not None


def test_twin_heading_without_number_hides_other_language() -> None:
    # "1 Purpose"는 손 번호 꼴이 아니라 number가 비어도, 같은 label을 다른 언어로 다시 적은 "1 목적"이 짝이다
    doc = _parse_body(h("1 Purpose") + h("1 목적") + p("목적을 정한다."))
    assert [paragraph.label for paragraph in doc.paragraphs] == ["1"]
    assert _line(doc, "1 Purpose").hidden
    assert not _line(doc, "1 목적").hidden


def test_unnumbered_title_twin_below_hides_the_other_language_opener() -> None:
    # 번호 없이 한/영을 번갈아 적은 제목(사용자 12-10) — "1 Purpose" 바로 아래 "목적"이 제목이 되고 영어 여는 줄은 숨는다. 본문 문장은 제목 짝이 아니다
    doc = _parse_body(
        h("1 Purpose") + p("목적") + p("This SOP defines the synthetic flow.") + p("이 SOP는 합성 흐름을 정한다.")
        + h("2 Scope") + p("이 절차는 장비 A에 적용한다.")
    )
    assert [paragraph.label for paragraph in doc.paragraphs] == ["1", "2"]
    assert _line(doc, "1 Purpose").hidden and not _line(doc, "목적").hidden
    assert not _line(doc, "2 Scope").hidden  # 다음 줄이 본문 문장 — 영어 제목이 그대로 제목


def test_numbered_sentence_with_translation_below_shows_only_the_translation() -> None:
    # 하위 문단이 번호 붙은 영어 문장이고 바로 아래 줄이 그 한글 번역(사용자 12-10) — 번역이 문단 제목, 영어 문장은 숨는다
    doc = _parse_body(
        h("1 Purpose") + p("목적") + h("1.1 The manager approves the record.", 2) + p("부서장이 기록을 승인한다.")
        + h("1.2 Scope", 2) + p("범위 안의 장비를 다룬다.") + p("It covers the units in scope.")
    )
    assert [paragraph.label for paragraph in doc.paragraphs] == ["1", "1.1", "1.2"]
    assert _line(doc, "1.1 The manager approves the record.").hidden and not _line(doc, "부서장이 기록을 승인한다.").hidden
    assert _line(doc, "1.2 Scope").hidden  # 문단에 영어 줄이 더 있다 — 두 언어 문단


def test_body_number_is_not_a_twin_heading() -> None:
    # 다시 매긴 줄 앞 목록의 "2."는 제목 "2. Procedure"의 번역이 아니다 — 유일한 제목은 보인다
    doc = _parse_body(h("2. Procedure") + p("1. 화면을 켠다.") + p("2. 화면을 본다.") + p("1. 전원을 끈다.") + p("2. 덮개를 닫는다."))
    assert [paragraph.label for paragraph in doc.paragraphs] == ["2"]
    assert not _line(doc, "2. Procedure").hidden


def test_build_head_context_reads_line_front_number() -> None:
    doc = _parse_body(h("6 절차") + h("6.1 준비", 2) + h("6.1.2 점검", 3) + p("1. 수평을 본다."))
    at = _line(doc, "1. 수평을 본다.").order_index
    head = read_paragraph_head(doc.lines[at], build_head_context(doc.lines, doc.paragraphs, at))
    assert head is not None
    assert (head.label, head.label_kind, head.level) == ("1", "front_number", 4)


@pytest.mark.parametrize("name", sorted(PARAGRAPH_CASES))
def test_build_head_context_matches_parse(name: str) -> None:
    # 파싱이 연 문단마다 그 여는 줄을 build_head_context로 다시 읽으면 같은 머리다(조작이 대표 줄을 다시 읽는 길과 파싱이 한 계산)
    doc = parse_input(load_case_input(name))
    for paragraph in doc.paragraphs:
        members = [line for line in doc.lines if line.paragraph_index == paragraph.order_index and line.kind != "table"]
        if not paragraph.label_kind or paragraph.label_kind == "none" or not members:
            continue
        opener = members[0]
        head = read_paragraph_head(opener, build_head_context(doc.lines, doc.paragraphs, opener.order_index))
        assert head is not None, opener.text
        assert (head.label, head.label_kind, head.level) == (paragraph.label, paragraph.label_kind, paragraph.level), opener.text


def test_toc_line_never_opens() -> None:
    doc = _parse_body(h("6 절차") + p("6.1 점검 ..... 5", "TOC1") + p("점검을 한다."))
    line = _line(doc, "6.1 점검 ..... 5")
    context = build_head_context(doc.lines, doc.paragraphs, line.order_index)
    assert line.noise_kind == "toc"
    assert read_paragraph_head(line, context) is None
    assert read_paragraph_head(replace(line, noise_kind=None), context) is not None  # 목차 까닭만 빼면 여는 줄이다


@pytest.mark.parametrize(
    ("text", "auto_label", "expected"),
    [
        ("1. 합성 단계", None, "1"), ("1.1. 합성 단계", None, "1.1"), ("1.1 합성 단계", None, "1.1"), ("① 합성 단계", None, "①"),
        ("1) 합성 단계", None, None),  # 괄호 번호는 목록 번호라 받지 않는다
        ("0.5 mL를 넣는다", None, None),  # 앞 마디가 0
        ("2024.01.15 합성", None, None),  # 앞 마디가 네 자리 — 날짜
        ("1.2.3.4 합성", None, None),  # 네 마디 이상
        ("합성 단계", "2.", "2"),  # 글에 번호가 없을 때만 자동 번호 칸을 본다
        ("1. 합성", "2.", "1"),
    ],
)
def test_read_line_front_number_takes_only_list_shaped_numbers(text: str, auto_label: str | None, expected: str | None) -> None:
    assert read_line_front_number(text, auto_label) == expected


def test_content_line_in_object() -> None:
    # 보통 문단: 제목 · 문장 · 칸 줄만. 오브젝트 문단(표 · 그림): 캡션(글 있음)과 그림 · 표 자리 줄(글 없어도)도 — 숨은 줄은 어디서나 아니다
    from types import SimpleNamespace

    from app.sop.paragraphs import is_content_line

    def line(kind: str, text: str = "", hidden: bool = False) -> SimpleNamespace:
        return SimpleNamespace(kind=kind, text=text, hidden=hidden)

    cases = [
        (line("sentence", "Body."), True, True), (line("caption", "Figure 1 Rotor"), False, True), (line("figure"), False, True),
        (line("table"), False, True), (line("caption", "  "), False, False), (line("figure", hidden=True), False, False),
        (line("cell", "x", hidden=True), False, False), (line("cell", "x"), True, True),
    ]
    for item, plain, inside in cases:
        assert (is_content_line(item, object_paragraph=False), is_content_line(item, object_paragraph=True)) == (plain, inside), item


@dataclass(frozen=True)
class _KeptParagraph:
    id: int
    level: int
    label: str


@dataclass(frozen=True)
class _KeptLine:
    paragraph_id: int
    lang: str
    hidden: bool = False
    is_head: bool = False


_KEPT_PARAGRAPHS = [_KeptParagraph(1, 1, "5"), _KeptParagraph(2, 2, "5.1"), _KeptParagraph(3, 2, ""), _KeptParagraph(4, 1, "6")]


def test_kept_titles_follow_the_lines_shown_now() -> None:
    # 판정은 저장된 처음 숨김이 아니라 지금 보이는 줄로 — 사람이 아래 영어 줄을 숨기면 표시가 빠지고, 번호 없는 아래 문단은 번호 목록에서만 빠진다
    lines = [_KeptLine(1, "ko"), _KeptLine(2, "ko", hidden=True), _KeptLine(2, "en"), _KeptLine(3, "en"), _KeptLine(4, "ko")]

    assert find_kept_titles(_KEPT_PARAGRAPHS, lines, "en") == {1: KeptTitle(labels=("5.1",), has_more=False)}
    hidden_below = [replace(line, hidden=True) if line.lang == "en" else line for line in lines]
    assert find_kept_titles(_KEPT_PARAGRAPHS, hidden_below, "en") == {}


def test_kept_titles_include_a_title_over_its_own_body() -> None:
    # 제목 아래 번호 없는 영어 본문은 같은 문단에 든다("2 용액 조제 (C grade)" + 영어 문장) — 그 한국어 제목도 아래 영어 때문에 남은 것이다(사용자 보고
    # 2026-12-14: 아래 번호 문단에 영어가 있으면 뜨고 같은 문단에 있으면 안 떴다). 다른 언어 줄이 제목 말고도 보이면(두 언어 문단) 짚지 않는다
    doc = _parse_body(h("2 용액 조제 (C grade)") + p("Prepare the solution with C grade water.") + h("2.1 Mixing", 2) + p("Mix it."), "en")
    paragraphs = [_KeptParagraph(item.order_index, item.level, item.label) for item in doc.paragraphs]
    head: dict[int, int] = {}
    for line in doc.lines:
        head.setdefault(line.paragraph_index, line.order_index)
    lines = [_KeptLine(line.paragraph_index, line.lang, line.hidden, head[line.paragraph_index] == line.order_index) for line in doc.lines]
    assert [(line.text, line.hidden) for line in doc.lines][:2] == [("2 용액 조제 (C grade)", False), ("Prepare the solution with C grade water.", False)]
    assert find_kept_titles(paragraphs, lines, "en") == {0: KeptTitle(labels=(), has_more=False)}

    bilingual = [_KeptLine(1, "ko", is_head=True), _KeptLine(1, "en"), _KeptLine(1, "ko")]
    assert find_kept_titles([_KeptParagraph(1, 1, "2")], bilingual, "en") == {}


def test_kept_titles_skip_neutral_titles_and_korean_bundles() -> None:
    # 숫자 · 기호뿐인 제목(neutral)은 다른 언어 제목이 아니고, 한국어 묶음은 짚지 않는다(사용자 결정 2026-12-14)
    lines = [_KeptLine(1, "neutral"), _KeptLine(2, "en"), _KeptLine(4, "en")]
    assert find_kept_titles(_KEPT_PARAGRAPHS, lines, "en") == {}

    mirrored = [_KeptLine(1, "en"), _KeptLine(2, "ko"), _KeptLine(4, "ko")]
    assert find_kept_titles(_KEPT_PARAGRAPHS, mirrored, "ko") == {}
