"""To-be 섹션 나무 읽기(순수) — WI 행 규칙(N4-T1) · 세트 언어(T2) · 조항 판정(T3) · 섹션 찾기와 섹션 글(T4) · 라벨 꼴(R9)."""

import random
from dataclasses import replace

import pytest

from app.sop import tobe_tree
from app.sop.constants import TOBE_LEVELS, TOBE_LINE_KINDS
from app.sop.doc_meta import detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.segment import RULE_PARAGRAPH
from app.sop.tobe_tree import (
    CLAUSE_READER,
    WI_READER,
    LineDraft,
    NodeDraft,
    TreeDraft,
    build_section_text,
    build_tobe_tree,
    find_section_node,
    format_node_label,
    is_title_line,
    list_subtree_nodes,
    pick_tree_reader,
)
from scripts import synthetic_tobe
from tests.docx_factory import (
    TINY_PNG,
    build_docx,
    make_abstract,
    make_drawing_run,
    make_grid_table,
    make_levels,
    make_row,
    make_style,
    numbered,
    p,
    tbl,
)
from tests.test_sop_docx_reader import LIMITS

# 합성 WI 번호: 수준 0 `Chapter %1.`, 수준 1 `%1.%2` — 국문(목록 1) · 영문(목록 2) 세트가 따로 센다
WI_LISTS = "".join(
    make_abstract(abstract, make_levels([("decimal", "Chapter %1.", None, 1), ("decimal", "%1.%2", None, 1)]), [abstract])
    for abstract in (1, 2)
)
WI_STYLES = make_style("StepKor", "SYN_Process Step [Kor]") + make_style("StepEng", "SYN_Process Step [Eng]")
KO, EN = 1, 2


def _chapter(title: str, rows: list[str], *, num: int = KO) -> str:
    """Chapter 표 하나 — 머리 행은 자동 번호 `Chapter <n>.`, rows는 make_row로 만든 행들."""
    head = make_row([numbered(title, num)], spans=[2])
    return make_grid_table(2, head + "".join(rows))


def _step(name: str, *, num: int = KO, style: str | None = None) -> str:
    return make_row([numbered(name, num, level=1, style=style)], spans=[2])


def _wide(text: str) -> str:
    return make_row([text], spans=[2])


def _tree(body: str, *, layout: str | None = "ko_en_separate", **parts: str) -> TreeDraft:
    parts.setdefault("numbering", WI_LISTS)
    parts.setdefault("styles", WI_STYLES)
    return build_tobe_tree(read_docx(build_docx(body, **parts), LIMITS), layout)


def _paths(tree: TreeDraft) -> list[str]:
    return [node.path for node in tree.nodes]


def _node(tree: TreeDraft, path: str) -> NodeDraft:
    return next(node for node in tree.nodes if node.path == path)


def _lines(tree: TreeDraft, path: str) -> list[tuple[str, str, str]]:
    return [(line.lang, line.kind, line.text) for line in tree.lines if line.path == path]


def test_level_and_kind_names_match_the_table_checks() -> None:
    levels = (
        tobe_tree.LEVEL_CHAPTER, tobe_tree.LEVEL_STEP, tobe_tree.LEVEL_LINE, tobe_tree.LEVEL_CLAUSE, tobe_tree.LEVEL_PART,
    )
    kinds = (
        tobe_tree.KIND_SENTENCE, tobe_tree.KIND_CELL, tobe_tree.KIND_HEADING, tobe_tree.KIND_FIGURE,
        tobe_tree.KIND_CAPTION, tobe_tree.KIND_KEY_POINT,
    )

    assert (levels, kinds) == (TOBE_LEVELS, TOBE_LINE_KINDS)


# --- 읽기 길 (N4-R1) ---


def test_a_chapter_table_picks_the_wi_reader_and_anything_else_the_clause_reader() -> None:
    wi = read_docx(build_docx(p("문서 제목") + tbl([["Chapter 1. 준비"], ["내용"]])), LIMITS)
    lower = read_docx(build_docx(tbl([["chapter 2"], ["내용"]])), LIMITS)
    sop = read_docx(build_docx(p("1. 목적") + tbl([["단계", "Chapter 1"], ["1", "내용"]])), LIMITS)
    nested = read_docx(build_docx(make_grid_table(1, make_row([tbl([["Chapter 1."]])]))), LIMITS)

    assert [pick_tree_reader(result) for result in (wi, lower, sop, nested)] == [
        WI_READER, WI_READER, CLAUSE_READER, CLAUSE_READER,
    ]


# --- WI 행 규칙 (N4-T1) ---


def test_wi_rows_become_steps_line_nodes_and_lines() -> None:
    body = _chapter("준비", [
        _wide("Key Point"),
        _wide("보호구를 착용한다."),
        _step("저울 수평"),
        _wide("수평계를 본다."),
        make_row(["A", "수평 나사를 돌린다."]),
        make_row(["A-1", "기포가 가운데에 오게 한다."]),
        make_row(["B", "문을 닫는다."]),
        _wide("단계 끝의 설명이다."),
        _step("영점"),
        make_row(["A", "영점 단추를 누른다."]),
    ])

    tree = _tree(body)

    assert tree.reader == WI_READER
    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/A/A-1", "ch1/1.1/B", "ch1/1.2", "ch1/1.2/A"]
    assert [(node.level, node.label, node.number_parts, node.is_section) for node in tree.nodes] == [
        ("chapter", "Chapter 1", (1,), False), ("step", "1.1", (1, 1), True), ("line", "A", ("A",), False),
        ("line", "A-1", ("A", 1), False), ("line", "B", ("B",), False), ("step", "1.2", (1, 2), True),
        ("line", "A", ("A",), False),
    ]
    assert [(node.path, node.parent_path) for node in tree.nodes[:4]] == [
        ("ch1", None), ("ch1/1.1", "ch1"), ("ch1/1.1/A", "ch1/1.1"), ("ch1/1.1/A/A-1", "ch1/1.1/A"),
    ]
    assert (_node(tree, "ch1").title_ko, _node(tree, "ch1/1.1").title_ko) == ("준비", "저울 수평")
    # 줄 마디는 제목을 두지 않는다 — 행 글은 그 마디의 줄로 한 번만 든다(원칙 1, 1차 T2)
    assert (_node(tree, "ch1/1.1/A").title_ko, _node(tree, "ch1/1.1/A").title_en) == ("", "")
    # Key Point 행과 첫 단계 전까지의 행은 Chapter의 줄이다(라벨 칸 "Key Point"는 줄이 아니다)
    assert _lines(tree, "ch1") == [("ko", "key_point", "보호구를 착용한다.")]
    # 줄 마디의 글은 그 마디의 줄이고, 단계의 줄에는 들지 않는다. 줄 마디 뒤의 다른 행은 그 단계의 줄이다
    assert _lines(tree, "ch1/1.1") == [("ko", "cell", "수평계를 본다."), ("ko", "cell", "단계 끝의 설명이다.")]
    assert _lines(tree, "ch1/1.1/A") == [("ko", "cell", "수평 나사를 돌린다.")]
    assert _lines(tree, "ch1/1.1/A/A-1") == [("ko", "cell", "기포가 가운데에 오게 한다.")]
    assert [line.order_index for line in tree.lines] == list(range(len(tree.lines)))
    assert tree.warnings == ()


def test_wi_chapter_without_steps_is_the_section_and_holds_the_line_nodes() -> None:
    body = _chapter("세척", [_wide("Key Point"), _wide("마른 천만 쓴다."), make_row(["A", "작업대를 닦는다."]), make_row(["B", "천을 버린다."])])

    tree = _tree(body)

    assert [(node.path, node.is_section) for node in tree.nodes] == [("ch1", True), ("ch1/A", False), ("ch1/B", False)]
    assert _lines(tree, "ch1") == [("ko", "key_point", "마른 천만 쓴다.")]


def test_wi_step_number_is_kept_as_written_even_when_it_disagrees_with_the_chapter() -> None:
    # 번호의 앞 마디가 Chapter 번호와 달라도 적힌 번호를 그대로 쓴다. 타자로 친 번호와 번호만 든 칸도 단계다
    body = _chapter("준비", [_wide("2.1 다른 장의 번호"), make_row(["A", "가"]), _wide("2.2."), make_row(["A", "나"])])

    tree = _tree(body)

    assert _paths(tree) == ["ch1", "ch1/2.1", "ch1/2.1/A", "ch1/2.2", "ch1/2.2/A"]
    assert (_node(tree, "ch1/2.1").title_ko, _node(tree, "ch1/2.1").number_parts) == ("다른 장의 번호", (2, 1))
    assert _node(tree, "ch1/2.2").title_ko == ""
    # 마디는 그대로 두고 알리기만 한다 — 타자로 친 번호의 앞 마디가 Chapter 번호와 다르면 본문 글의 숫자일 수 있다
    assert tree.warnings == ({"kind": "suspicious_section_number", "detail": {"count": 2, "paths": ["ch1/2.1", "ch1/2.2"]}},)


def test_wi_suspicious_step_numbers_are_typed_ones_that_disagree_with_the_chapter() -> None:
    # 설명 행이 "2.5 mL를 …"로 시작하면 단계 2.5가 된다(적힌 번호를 고치지 않는다) — 경고에는 경로만 싣는다.
    # 자동 번호 단계와, Chapter 번호와 맞는 타자 번호는 경고가 아니다. 두 세트의 같은 마디는 한 번만 센다
    rows = [_step("저울"), _wide("2.5 mL를 넣는다."), _wide("1.2 타자로 친 단계")]
    english = [_step("Balance", num=EN), _wide("2.5 mL is added."), _wide("1.2 Typed step")]

    tree = _tree(_two_sets(rows, english))

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/2.5", "ch1/1.2"]
    assert tree.warnings == ({"kind": "suspicious_section_number", "detail": {"count": 1, "paths": ["ch1/2.5"]}},)


def test_wi_key_point_after_a_step_goes_back_to_the_chapter() -> None:
    # 단계 뒤에 다시 나온 Key Point 행과 그 아래 행은 다음 단계 · 줄 마디 전까지 Chapter의 줄이다(그 단계의 줄이 아니다)
    body = _chapter("준비", [
        _step("저울"), _wide("단계의 글."), _wide("Key Point"), _wide("단계 뒤의 핵심."), _step("영점"), _wide("둘째 단계의 글."),
    ])

    tree = _tree(body)

    assert _lines(tree, "ch1") == [("ko", "key_point", "단계 뒤의 핵심.")]
    assert _lines(tree, "ch1/1.1") == [("ko", "cell", "단계의 글.")]
    assert _lines(tree, "ch1/1.2") == [("ko", "cell", "둘째 단계의 글.")]


def test_wi_header_row_keeps_the_other_cell_when_the_title_is_in_the_first() -> None:
    # 머리 칸에 제목이 있으면 같은 행의 다음 칸은 제목이 아니라 Chapter의 줄이다. 머리 칸에 제목이 없으면 다음 칸이 제목이다
    titled = make_grid_table(2, make_row(["Chapter 1. 준비", "담당: QA"]) + make_row(["A", "가"]))
    untitled = make_grid_table(2, make_row(["Chapter 2.", "측정"]) + make_row(["A", "나"]))

    tree = _tree(titled + untitled)

    assert (_node(tree, "ch1").title_ko, _lines(tree, "ch1")) == ("준비", [("ko", "cell", "담당: QA")])
    assert (_node(tree, "ch2").title_ko, _lines(tree, "ch2")) == ("측정", [])


def test_wi_reads_labels_that_are_only_an_auto_number() -> None:
    # 글 없이 자동 번호뿐인 Chapter 머리 칸 · 단계 칸 · 부록 제목 — 추출기는 번호를 글에 붙이지 않고 신호로만 남긴다
    appendix_list = make_abstract(5, make_levels([("decimal", "Appendix %1.", None, 1)]), [5])
    toc = tbl([["Language", "Chapter", "Description"], ["국문", "1", "목차의 제목"]])
    chapter = make_grid_table(2, (
        make_row([numbered("", KO)], spans=[2])  # 자동 번호 `Chapter 1.`뿐
        + make_row([numbered("", KO, level=1, style="StepKor")], spans=[2])  # 자동 번호 `1.1`뿐
        + make_row(["A", "첫 단계의 줄"])
        + make_row([numbered("", KO, level=1) + p("칸 안 다음 문단이 이름")], spans=[2])
        + make_row(["A", "둘째 단계의 줄"])
    ))
    body = toc + chapter + numbered("", 5, style="AppT") + p("부록의 글.") + numbered("", 5, style="AppT") + tbl([["둘째 부록의 표"]])

    tree = _tree(body, numbering=WI_LISTS + appendix_list, styles=WI_STYLES + make_style("AppT", "SYN_Appendix title_Kor"))

    assert tree.reader == WI_READER
    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.2", "ch1/1.2/A", "part:app1", "part:app2"]
    assert (_node(tree, "ch1").title_ko, _node(tree, "ch1/1.1").title_ko, _node(tree, "ch1/1.2").title_ko) == (
        "목차의 제목", "", "칸 안 다음 문단이 이름",
    )
    assert _lines(tree, "ch1/1.1/A") == [("ko", "cell", "첫 단계의 줄")]
    assert _lines(tree, "part:app1") == [("ko", "sentence", "부록의 글.")]
    assert _lines(tree, "part:app2") == [("ko", "cell", "둘째 부록의 표")]
    assert tree.warnings == ()  # 자동 번호는 의심 번호가 아니다


def test_wi_one_part_numbers_and_sub_lines_without_their_letter() -> None:
    # 한 마디 번호(번호 목록)는 단계가 아니라 단계 안의 묶음이다(G3). 앞에 A가 없는 A-1은 단계 바로 아래에 든다
    listed = make_row([numbered("목록 문단이다", 3)], spans=[2])
    body = _chapter("준비", [_step("저울"), listed, make_row(["B-1", "앞에 B가 없다."])])

    tree = _tree(body, numbering=WI_LISTS + make_abstract(3, make_levels([("decimal", "%1.", None, 1)]), [3]))

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/1", "ch1/1.1/B-1"]
    assert _lines(tree, "ch1/1.1/1") == [("ko", "cell", "1. 목록 문단이다")]


def test_wi_same_path_twice_in_one_language_gets_a_suffix_and_a_warning() -> None:
    first = _chapter("준비", [_step("저울"), make_row(["A", "첫째"])])
    again = make_grid_table(2, make_row(["Chapter 1. 준비 다시"], spans=[2]) + _wide("1.1 저울 다시") + make_row(["A", "둘째"]))

    tree = _tree(first + again)

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1#2", "ch1#2/1.1", "ch1#2/1.1/A"]
    assert _lines(tree, "ch1#2/1.1/A") == [("ko", "cell", "둘째")]
    assert tree.warnings == ({"kind": "duplicate_path", "detail": {"count": 1, "paths": ["ch1#2"]}},)
    assert [format_node_label(node) for node in tree.nodes if node.level == "chapter"] == ["Chapter 1", "Chapter 1 #2"]


def test_wi_step_name_paragraphs_inner_tables_and_merged_letters() -> None:
    step_cell = numbered("저울 수평", KO, level=1) + p("이름 아래 문단은 단계의 줄이다.")
    merged = (
        '<w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>' + p("A") + "</w:tc><w:tc>" + p("첫 행") + "</w:tc></w:tr>"
        '<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr>' + p("") + "</w:tc><w:tc>" + p("둘째 행") + "</w:tc></w:tr>"
    )
    inner = make_row(["B", p("표가 든 칸") + tbl([["항목", "값"], ["온도", "20"]])])
    body = _chapter("준비", [make_row([step_cell], spans=[2]), merged, inner])

    tree = _tree(body)

    assert _lines(tree, "ch1/1.1") == [("ko", "cell", "이름 아래 문단은 단계의 줄이다.")]
    assert _lines(tree, "ch1/1.1/A") == [("ko", "cell", "첫 행"), ("ko", "cell", "둘째 행")]
    assert [text for _, _, text in _lines(tree, "ch1/1.1/B")] == ["표가 든 칸", "항목", "값", "온도", "20"]


def test_wi_parts_outside_the_body_and_the_tables_that_make_no_node() -> None:
    summary = tbl([["Summary of Changes for Current Version", ""], ["Section No.", "Description of Change"]])
    docinfo = tbl([["Document Information"]]) + tbl([["Governing SOP", "SOP-QA-0101"], ["Applicability", "Plant A"]])
    toc = tbl([["Table of Contents"]]) + tbl([
        ["Language", "Chapter", "Description"], ["국문", "1", "목차의 국문 제목"], ["English", "1", "Title from the contents"],
    ])
    flow = tbl([["Process Flow"], ["흐름 설명"]])
    instruction = tbl([["Instruction"]])
    relations = tbl([["Document Relationships"]]) + tbl([["Associated Documents", "Governing SOP"], ["Reference Documents", "없음"]])
    body = (
        p("문서 제목") + summary + docinfo + toc + flow + instruction
        + make_grid_table(2, make_row(["Chapter 1."], spans=[2]) + make_row(["A", "가"]))  # 제목 없이 타자로 친 머리 칸
        + p("Appendix 1. 점검표") + p("부록의 문단이다.") + tbl([["부록 표의 칸"]]) + relations
    )

    tree = _tree(body)

    assert _paths(tree) == ["part:docinfo", "part:flow", "ch1", "ch1/A", "part:app1", "part:rel"]
    assert all(node.is_section for node in tree.nodes if node.level == "part")
    assert [(node.label, node.title_ko, node.title_en) for node in tree.nodes if node.level == "part"] == [
        ("Document Information", "Document Information", "Document Information"),
        ("Process Flow", "Process Flow", "Process Flow"),
        ("Appendix 1", "점검표", "Appendix 1"),
        ("Document Relationships", "Document Relationships", "Document Relationships"),
    ]
    # 문서 정보 · 관계 문서의 줄은 칸 글이고 머리 칸(1행 표)은 줄이 아니다. 흐름도의 머리 칸도 줄이 아니다
    assert [text for _, _, text in _lines(tree, "part:docinfo")] == ["Governing SOP", "SOP-QA-0101", "Applicability", "Plant A"]
    assert [text for _, _, text in _lines(tree, "part:flow")] == ["흐름 설명"]
    assert _lines(tree, "part:app1") == [("ko", "sentence", "부록의 문단이다."), ("ko", "cell", "부록 표의 칸")]
    assert [text for _, _, text in _lines(tree, "part:rel")][:2] == ["Associated Documents", "Governing SOP"]
    # 제목이 빈 Chapter는 목차 표의 그 언어 · 그 Chapter 행으로 채운다. 문서 제목 · 변경 요약 · 목차 · Instruction은 어디에도 없다
    assert _node(tree, "ch1").title_ko == "목차의 국문 제목"
    assert not any("문서 제목" in line.text or "Section No." in line.text or line.text == "Instruction" for line in tree.lines)


def test_wi_figures_become_tokens_of_their_line_or_figure_lines() -> None:
    icon = f"<w:p>{make_drawing_run('a.png', cx=288000, cy=288000)}<w:r><w:t>: 주의</w:t></w:r></w:p>"
    picture = f"<w:p>{make_drawing_run('a.png')}</w:p>"
    body = tbl([["Process Flow"]]).replace("</w:tbl>", "") + make_row([picture]) + "</w:tbl>" + _chapter("준비", [make_row(["A", icon])])

    result = read_docx(build_docx(body, numbering=WI_LISTS, media={"a.png": TINY_PNG}), LIMITS)
    tree = build_tobe_tree(result, "ko_only")

    md5 = result.images[0].md5
    flow, line = [line for line in tree.lines if line.path == "part:flow"], [line for line in tree.lines if line.path == "ch1/A"]
    assert [(item.kind, item.text, item.icon_tokens) for item in flow] == [("figure", "", ({"at": 0, "md5": md5},))]
    assert [(item.kind, item.text, item.icon_tokens) for item in line] == [("cell", ": 주의", ({"at": 0, "md5": md5},))]


def test_icon_alone_in_a_paragraph_is_a_token_of_the_next_text_line() -> None:
    # N6-R1: 그림만 든 문단의 아이콘은 줄이 아니라 뒤 글 줄 앞 토큰이다(As-is와 같은 can_host_icon 규칙 — 절 끝이면 다음 절의 첫 글 줄),
    # 문서 끝까지 뒤 글 줄이 없으면 마지막 글 줄 끝이다
    alone = f"<w:p>{make_drawing_run('a.png', cx=288000, cy=288000)}</w:p>"
    big = f"<w:p>{make_drawing_run('a.png')}</w:p>"
    body = p("1. 목적", "Heading1") + alone + p("장갑을 낀다.") + alone + big + p("2. 범위", "Heading1") + p("보안경을 쓴다.") + alone

    result = read_docx(build_docx(body, numbering=SOP_LISTS, styles=SOP_STYLES, media={"a.png": TINY_PNG}), LIMITS)
    tree = build_tobe_tree(result, "ko_only")

    md5 = result.images[0].md5
    assert [(line.path, line.kind, line.text, line.icon_tokens) for line in tree.lines] == [
        ("1", "sentence", "장갑을 낀다.", ({"at": 0, "md5": md5},)),
        ("1", "figure", "", ({"at": 0, "md5": md5},)),  # 큰 그림은 그대로 그림 줄
        ("2", "sentence", "보안경을 쓴다.", ({"at": 0, "md5": md5}, {"at": len("보안경을 쓴다."), "md5": md5})),
    ]


# --- 세트 언어 (N4-T2) ---


def _two_sets(ko_rows: list[str], en_rows: list[str]) -> str:
    return _chapter("준비", ko_rows) + _chapter("Preparation", en_rows, num=EN)


def test_set_language_follows_the_step_style_tail() -> None:
    # 국문 세트의 글이 모두 영어여도 단계 칸 스타일 꼬리([Kor] · [Eng])가 세트 언어다
    body = _two_sets(
        [_step("Balance", style="StepKor"), make_row(["A", "pH 7.0 buffer"])],
        [_step("Balance", num=EN, style="StepEng"), make_row(["A", "Use the pH 7.0 buffer."])],
    )

    tree = _tree(body)

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A"]
    assert _lines(tree, "ch1/1.1/A") == [("ko", "cell", "pH 7.0 buffer"), ("en", "cell", "Use the pH 7.0 buffer.")]
    assert (_node(tree, "ch1").title_ko, _node(tree, "ch1").title_en) == ("준비", "Preparation")


def test_set_language_is_the_majority_of_the_table_text_without_styles() -> None:
    body = _two_sets(
        [_step("저울 준비"), make_row(["A", "수평을 맞춘다."]), make_row(["B", "Instrument X"])],
        [_step("Balance", num=EN), make_row(["A", "Level the balance."])],
    )

    tree = _tree(body)

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/B"]
    assert [lang for lang, _, _ in _lines(tree, "ch1/1.1/A")] == ["ko", "en"]
    assert _lines(tree, "ch1/1.1/B") == [("ko", "cell", "Instrument X")]  # 국문 세트의 영어 낱말 줄도 ko다
    assert (_node(tree, "ch1/1.1").title_ko, _node(tree, "ch1/1.1").title_en) == ("저울 준비", "Balance")
    assert (_node(tree, "ch1/1.1/B").title_ko, _node(tree, "ch1/1.1/B").title_en) == ("", "")  # 줄 마디 제목은 비운다(1차 T2)


@pytest.mark.parametrize(("layout", "lang"), [("ko_en_separate", "ko"), ("en_only", "en"), ("ko_only", "ko"), (None, "ko")])
def test_set_language_of_a_neutral_table_is_the_first_language_of_the_layout(layout: str | None, lang: str) -> None:
    body = make_grid_table(2, make_row(["Chapter 1."], spans=[2]) + make_row(["A", "7.0"]) + make_row(["B", "20 ± 2"]))

    tree = _tree(body, layout=layout)

    assert _lines(tree, "ch1/A") == [(lang, "cell", "7.0")]


def test_parts_follow_the_language_of_the_chapter_tables_around_them() -> None:
    # 흐름도는 뒤 Chapter 표, 부록은 앞 Chapter 표의 언어다 — 두 세트의 같은 부분은 한 마디다
    flow_ko, flow_en = tbl([["Process Flow"], ["흐름"]]), tbl([["Process Flow"], ["Flow"]])
    body = (
        flow_ko + _chapter("준비", [make_row(["A", "가나다"])]) + p("Appendix 1. 점검표") + p("확인한다.")
        + flow_en + _chapter("Preparation", [make_row(["A", "Alpha"])], num=EN) + p("Appendix 1. Checklist") + p("Check it.")
    )

    tree = _tree(body)

    assert _paths(tree) == ["part:flow", "ch1", "ch1/A", "part:app1"]
    assert _lines(tree, "part:flow") == [("ko", "cell", "흐름"), ("en", "cell", "Flow")]
    assert _lines(tree, "part:app1") == [("ko", "sentence", "확인한다."), ("en", "sentence", "Check it.")]
    assert (_node(tree, "part:app1").title_ko, _node(tree, "part:app1").title_en) == ("점검표", "Checklist")


@pytest.mark.parametrize(
    ("values", "lang"),
    [
        (["SOP-QA-0101", "Plant A", "None"], "en"),
        (["품질 관리 주관 문서", "공장 가", "없음"], "ko"),  # 칸 이름(Governing SOP …)은 영어여도 글은 한국어가 많다
        (["SOP-QA-0101", "Plant A", "없음"], "en"),  # 영어 넷 · 한국어 둘 — 줄마다가 아니라 부분 전체가 다수 쪽
    ],
)
def test_wi_one_copy_parts_take_the_language_of_their_own_text(values: list[str], lang: str) -> None:
    # 두 반쪽이 함께 쓰는 한 벌짜리 부분(문서 정보 · 관계 문서)은 이웃 Chapter 표가 아니라 제 글의 다수결이다(1차 B2) — 한글 반쪽이
    # 앞인 실사례 WI는 영어뿐인 문서 정보가 뒤 Chapter 표(한글)를 따라 ko였다. 줄마다가 아니라 부분 하나에 한 언어
    docinfo = tbl([["Document Information"]]) + tbl([["Governing SOP", values[0]], ["Applicability", values[1]], [values[2], values[2]]])
    relations = tbl([["Document Relationships"]]) + tbl([["Associated Documents", values[0]], ["Reference Documents", values[1]], [values[2], values[2]]])
    body = docinfo + _two_sets([make_row(["A", "가나다"])], [make_row(["A", "Alpha"])]) + p("") + relations

    tree = _tree(body)

    assert _paths(tree) == ["part:docinfo", "ch1", "ch1/A", "part:rel"]
    assert {line_lang for line_lang, _, _ in _lines(tree, "part:docinfo")} == {lang}
    assert {line_lang for line_lang, _, _ in _lines(tree, "part:rel")} == {lang}
    assert tree.warnings == ()


def test_a_node_only_in_the_second_set_sits_after_its_sibling_of_that_set() -> None:
    body = _two_sets(
        [_step("하나"), _step("셋")],
        [_step("One", num=EN), make_row(["A", "Only in English."]), _step("Three", num=EN)],
    ) + _chapter("Extra", [make_row(["A", "English only chapter."])], num=EN)

    tree = _tree(body)

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.2", "ch2", "ch2/A"]
    assert [node.order_index for node in tree.nodes] == list(range(6))
    assert (_node(tree, "ch2").title_ko, _node(tree, "ch2").title_en) == ("", "Extra")


# 두 반쪽은 서로 다른 언어다(수정안 B1) — 같은 언어로 읽히면 국문 섹션이 영문 섹션과 합쳐지지 못해 `#2`와 경고가 생긴다


def _read_synthetic(data: bytes) -> TreeDraft:
    """업로드와 같은 길 — 문서 전체의 언어 배치를 잰 뒤 나무를 만든다."""
    result = read_docx(data, LIMITS)
    layout = detect_language_layout(
        result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
    )
    return build_tobe_tree(result, layout)


_PLANT_ROWS = tuple(("Site 1", f"Plant {name}", "QA Laboratory", "Instrument X") for name in "ABC")
ENGLISH_HEAVY_SOP = synthetic_tobe.SopSpec(
    doc_no="SOP-QA-0105", version="1.0", title_ko="저울 사용", title_en="Balance use",
    sections=(
        synthetic_tobe.SopSection(1, "Purpose", "Purpose", ("This procedure describes how to weigh a sample.", "It is used daily."), ("이 절차는 시료의 무게를 재는 방법을 정한다.", "매일 쓴다.")),
        synthetic_tobe.SopSection(
            1, "Scope", "Scope", ("In Scope: weighing in the plants below.",), ("In Scope: 아래 공장의 무게 재기.",),
            (synthetic_tobe.SopTable(("Site", "Building", "Functional Unit", "Product"), _PLANT_ROWS, _PLANT_ROWS),),
        ),
        synthetic_tobe.SopSection(1, "Procedures", "Procedures", ("Follow the steps below.", "Record every value."), ("아래 절차를 따른다.", "값을 모두 기록한다.")),
        synthetic_tobe.SopSection(2, "Procedure 1", "절차 1", ("Prepare the balance.", "Clean the pan."), ("저울을 준비한다.", "저울판을 닦는다.")),
        synthetic_tobe.SopSection(3, "Leveling", "수평 맞추기", ("Center the level bubble.",), ("수평 기포를 가운데에 맞춘다.",)),
    ),
)


def test_sop_korean_half_full_of_english_table_cells_is_still_the_korean_set() -> None:
    # 국문 반쪽의 적용 범위 표(Site · Building · Functional Unit · Product)와 공장 이름이 영어라 줄 다수결은 두 반쪽 모두 en이다
    # (영문 반쪽 영 26 : 한 0, 국문 반쪽 한 10 : 영 16 — 38% 대 0%) — 한국어 줄 비율이 큰 반쪽이 ko다
    tree = _read_synthetic(synthetic_tobe.build_sop(ENGLISH_HEAVY_SOP))

    assert _paths(tree) == ["1", "2", "3", "3.1", "3.1.1", "part:app1", "part:app1/1", "part:app1/2"]
    assert tree.warnings == ()
    assert (_node(tree, "3.1").title_en, _node(tree, "3.1").title_ko) == ("Procedure 1", "절차 1")
    assert _lines(tree, "1") == [
        ("en", "sentence", "This procedure describes how to weigh a sample."), ("en", "sentence", "It is used daily."),
        ("ko", "sentence", "이 절차는 시료의 무게를 재는 방법을 정한다."), ("ko", "sentence", "매일 쓴다."),
    ]
    scope_langs = [lang for lang, kind, text in _lines(tree, "2") if text == "Plant A"]
    assert scope_langs == ["en", "ko"]  # 국문 반쪽의 영어 칸도 국문 세트의 줄이다
    assert {lang for lang, _, text in _lines(tree, "part:app1/1") + _lines(tree, "part:app1/2") if "확인" in text} == {"ko"}


def test_wi_english_half_with_korean_step_styles_follows_its_text() -> None:
    # 국문 표를 복사해 만든 영문 Chapter 표 — 단계 칸에도 [Kor] 스타일이 붙어 있다. WI 세트 언어는 글이 먼저다
    spec = replace(synthetic_tobe.TOBE_WI_SPEC, step_style_lang="ko")

    tree = _read_synthetic(synthetic_tobe.build_wi(spec))

    assert not any("#" in path for path in _paths(tree))
    assert tree.warnings == ()
    assert (_node(tree, "ch1/1.1").title_ko, _node(tree, "ch1/1.1").title_en) == ("저울 수평 확인", "Check the balance level")
    assert _lines(tree, "ch1/1.1/B") == [("ko", "cell", "바람막이 문을 닫는다."), ("en", "cell", "Close the draft shield doors.")]
    assert _lines(tree, "part:app1")[0] == ("ko", "sentence", "점검 결과를 아래 표에 적는다.")


def test_wi_korean_half_full_of_english_cells_is_still_the_korean_set() -> None:
    # 두 반쪽이 글로 같은 언어(en)가 되면 한국어 줄 비율이 큰 반쪽이 ko다 — 스타일 꼬리가 없어도
    english = [make_row([letter, text]) for letter, text in zip("ABCD", ("Instrument X", "Maker X", "Model 7", "pH 7.0 buffer"), strict=True)]
    body = _two_sets([_step("저울 준비"), *english], [_step("Balance", num=EN), *english])

    tree = _tree(body)

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/B", "ch1/1.1/C", "ch1/1.1/D"]
    assert tree.warnings == ()
    assert (_node(tree, "ch1/1.1").title_ko, _node(tree, "ch1/1.1").title_en) == ("저울 준비", "Balance")
    assert _lines(tree, "ch1/1.1/A") == [("ko", "cell", "Instrument X"), ("en", "cell", "Instrument X")]


def test_wi_same_chapter_twice_in_a_korean_only_document_stays_a_warning() -> None:
    # 한글만 있는 WI에 같은 Chapter 번호 표가 오기로 두 번 — 둘 다 한국어 위주라 비율 차이가 문턱 아래다. 짝으로 읽혀도 한쪽을
    # 조용히 en으로 가르지 않고 `#2`와 경고로 남긴다(수정안 B8 "경고가 맞는 것")
    first = _chapter("준비", [_step("저울", style="StepKor"), make_row(["A", "수평을 맞춘다."]), make_row(["B", "Instrument X"])])
    again = make_grid_table(2, make_row(["Chapter 1. 준비"], spans=[2]) + make_row(["A", "영점을 맞춘다."]))

    tree = _tree(first + again)  # 두 언어 배치로 잰 문서여도(배치가 한 언어면 짝을 아예 만들지 않는다)

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/B", "ch1#2", "ch1#2/A"]
    assert {line.lang for line in tree.lines} == {"ko"}
    assert tree.warnings == ({"kind": "duplicate_path", "detail": {"count": 1, "paths": ["ch1#2"]}},)


def _merged_label(label: str, first: str, second: str) -> str:
    """세로 병합 라벨 칸 행 둘 — 시작 행과 이어짐 행(이어짐 행의 라벨 칸은 비어 있다)."""
    return (
        '<w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>' + p(label) + "</w:tc><w:tc>" + p(first) + "</w:tc></w:tr>"
        '<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr>' + p("") + "</w:tc><w:tc>" + p(second) + "</w:tc></w:tr>"
    )


def _repeated_label_rows(lang: str) -> list[str]:
    """단계 A 행 다음에 라벨 A 그림 행들(하나는 세로 병합), 다시 A, 그 뒤 A-1 · A-2 · A-3 · A-3(하위 단계도 같은 꼴)."""
    t = {"ko": ("연결한다", "그림 하나", "그림 둘", "그림 셋", "하위"), "en": ("Connect", "Figure one", "Figure two", "Figure three", "Sub")}[lang]
    return [
        make_row(["A", t[0]]),
        _merged_label("A", t[1], t[2]),
        make_row(["A", t[3]]),
        make_row(["A-1", f"{t[4]} 1"]),
        make_row(["A-2", f"{t[4]} 2"]),
        make_row(["A-3", f"{t[4]} 3"]),
        make_row(["A-3", f"{t[4]} 3 again"]),
    ]


def test_wi_label_repeated_in_the_next_row_continues_the_same_node_in_both_language_sets() -> None:
    body = _two_sets(
        [_step("저울"), *_repeated_label_rows("ko")],
        [_step("Balance", num=EN), *_repeated_label_rows("en")],
    )

    tree = _tree(body)

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/A/A-1", "ch1/1.1/A/A-2", "ch1/1.1/A/A-3"]
    assert tree.warnings == ()
    assert _lines(tree, "ch1/1.1/A") == [
        ("ko", "cell", "연결한다"), ("ko", "cell", "그림 하나"), ("ko", "cell", "그림 둘"), ("ko", "cell", "그림 셋"),
        ("en", "cell", "Connect"), ("en", "cell", "Figure one"), ("en", "cell", "Figure two"), ("en", "cell", "Figure three"),
    ]
    assert [(line.lang, line.text) for line in tree.lines if line.path == "ch1/1.1/A/A-3"] == [
        ("ko", "하위 3"), ("ko", "하위 3 again"), ("en", "Sub 3"), ("en", "Sub 3 again"),
    ]
    assert {node.path: node.parent_path for node in tree.nodes if node.level == "line"} == {
        "ch1/1.1/A": "ch1/1.1", "ch1/1.1/A/A-1": "ch1/1.1/A", "ch1/1.1/A/A-2": "ch1/1.1/A", "ch1/1.1/A/A-3": "ch1/1.1/A",
    }


def test_wi_label_with_another_label_in_between_still_opens_a_second_node() -> None:
    # A → B → A는 작성자 오기일 수 있어 지금처럼 `#2`와 경고로 사람이 본다
    rows = [make_row(["A", "첫째"]), make_row(["B", "둘째"]), make_row(["A", "셋째"])]

    tree = _tree(_chapter("준비", [_step("저울"), *rows]), layout="ko_only")

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/B", "ch1/1.1/A#2"]
    assert tree.warnings == ({"kind": "duplicate_path", "detail": {"count": 1, "paths": ["ch1/1.1/A#2"]}},)


def test_wi_two_empty_chapter_tables_with_the_same_number_stay_as_before() -> None:
    # 빈 Chapter 표 두 번(머리 칸 `Chapter 3.`뿐) — 글도 꼬리도 없어 둘 다 문서 첫 언어, 둘째는 `#2`(지금 동작 그대로)
    empty = make_grid_table(2, make_row(["Chapter 3."], spans=[2]))
    body = _chapter("준비", [make_row(["A", "수평을 맞춘다."])]) + empty + empty

    tree = _tree(body, layout="ko_only")

    assert _paths(tree) == ["ch1", "ch1/A", "ch3", "ch3#2"]
    assert tree.warnings == ({"kind": "duplicate_path", "detail": {"count": 1, "paths": ["ch3#2"]}},)


@pytest.mark.parametrize(
    ("layout", "lang", "title"), [("ko_only", "ko", "Chapter 3. 마무리"), ("en_only", "en", "Chapter 3. Finish")],
)
def test_one_language_wi_never_pairs_a_repeated_chapter_with_an_empty_one(layout: str, lang: str, title: str) -> None:
    # 한 언어 문서에 같은 Chapter 번호가 오기로 두 번이고 둘째 표에는 글이 없다(머리 칸과 그림 줄뿐) — 반쪽 짝이 아니다. 빈 표를
    # 반대 언어로 미루면 경고가 사라지고 그림 줄이 그 언어 Excel에서 빠진다. 지금까지처럼 문서 언어 · `#2` · 경고
    picture = f"<w:p>{make_drawing_run('a.png')}</w:p>"
    body = (
        make_grid_table(2, make_row([title], spans=[2]) + make_row(["A", "정리한다." if lang == "ko" else "Clean up."]))
        + make_grid_table(2, make_row(["Chapter 3."], spans=[2]) + make_row(["B", picture]))
    )

    tree = _tree(body, layout=layout, media={"a.png": TINY_PNG})

    assert _paths(tree) == ["ch3", "ch3/A", "ch3#2", "ch3#2/B"]
    assert [(line.path, line.lang, line.kind) for line in tree.lines] == [("ch3/A", lang, "cell"), ("ch3#2/B", lang, "figure")]
    assert tree.warnings == ({"kind": "duplicate_path", "detail": {"count": 1, "paths": ["ch3#2"]}},)


def test_two_language_wi_still_merges_an_empty_english_chapter_into_the_korean_one() -> None:
    # 두 언어 문서에서 영문 Chapter 표가 머리 칸뿐이면 국문 Chapter의 짝(반대 언어)이라 한 마디다 — `#2` · 경고 없음
    tree = _tree(_chapter("준비", [_step("저울"), make_row(["A", "수평을 맞춘다."])]) + make_grid_table(2, make_row([numbered("", EN)], spans=[2])))

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A"]
    assert tree.warnings == ()


@pytest.mark.parametrize(
    ("first", "second", "expected"),
    [
        ((["en"] * 3, ["ko"]), (["en"] * 3, ["en"]), ("ko", "en")),  # 같은 언어에 비율 차이가 문턱 아래 — 짝 없는 차례(꼬리 먼저)
        ((["en"] * 3, ["en"]), (["en"] * 3, ["en"]), ("en", "en")),  # 꼬리로도 못 가르면 그대로(`#2` · 경고가 남는다)
        ((["en"] * 3, ["ko"]), (["en"] * 3, []), ("ko", "en")),  # 한쪽에만 꼬리 — 그쪽은 꼬리, 다른 쪽은 글
        (([None], []), (["ko", "en", "en"], []), ("ko", "en")),  # 한쪽이 글로도 꼬리로도 못 정하면 다른 쪽의 반대
        (([None], ["en"]), (["ko"], ["ko"]), ("en", "ko")),  # 글로 못 정한 쪽은 꼬리로
        (([None], []), ([None], []), ("ko", "ko")),  # 둘 다 못 정하면 문서 첫 언어
        ((["ko"] * 4, []), (["ko"] * 2 + ["en"], []), ("ko", "ko")),  # 둘 다 ko면 비율 차이(100% · 67%)와 상관없이 그대로
        ((["en"] * 8 + ["ko"] * 2, []), (["en"] * 10, []), ("ko", "en")),  # 둘 다 en, 비율 차이 20%p(문턱) — 큰 쪽이 ko
        ((["en"] * 9 + ["ko"], []), (["en"] * 10, []), ("en", "en")),  # 둘 다 en, 차이 10%p — 문턱 아래라 그대로
    ],
)
def test_set_language_of_two_halves_falls_back_in_order(
    first: tuple[list[str | None], list[str]], second: tuple[list[str | None], list[str]], expected: tuple[str, str],
) -> None:
    votes = {0: tobe_tree._SetVotes(*first), 1: tobe_tree._SetVotes(*second)}

    langs = tobe_tree._pick_set_langs(votes, [(0, 1)], "ko")

    assert (langs[0], langs[1]) == expected


def test_set_language_without_a_pair_keeps_the_style_tail_first() -> None:
    # 한 언어 문서 · 짝 없는 Chapter 표는 지금까지처럼 스타일 꼬리가 먼저다
    votes = {0: tobe_tree._SetVotes(["en", "en"], ["ko"]), 1: tobe_tree._SetVotes(["en"], [])}

    assert tobe_tree._pick_set_langs(votes, [], "ko") == {0: "ko", 1: "en"}


# --- 조항 판정 (N4-T3) ---

SOP_STYLES = (
    make_style("T1E", "SYN_Text 1_Eng", num_id=1) + make_style("T2E", "SYN_Text 2_Eng", num_id=1, level=1)
    + make_style("T3E", "SYN_Text 3_Eng", num_id=1, level=2)
    + make_style("T1K", "SYN_Text 1_Kor", num_id=2) + make_style("T2K", "SYN_Text 2_Kor", num_id=2, level=1)
    + make_style("AppT", "SYN_Appendix title_Eng") + make_style("App1", "SYN_Appendix 1_Eng", num_id=3)
    + make_style("Heading1", "heading 1", outline=0)
)
SOP_LISTS = (
    make_abstract(1, make_levels([("decimal", "%1.", "T1E", 1), ("decimal", "%1.%2.", "T2E", 1), ("decimal", "%1.%2.%3.", "T3E", 1)]), [1])
    + make_abstract(2, make_levels([("decimal", "%1.", "T1K", 1), ("decimal", "%1.%2.", "T2K", 1), ("decimal", "%1.%2.%3.", None, 1)]), [2])
    + make_abstract(3, make_levels([("decimal", "%1.", "App1", 1)]), [3])
    + make_abstract(4, make_levels([("decimal", "%1.", None, 1)]), [4])
)


def _sop(body: str, layout: str | None = "ko_en_separate") -> TreeDraft:
    return _tree(body, layout=layout, numbering=SOP_LISTS, styles=SOP_STYLES)


def test_clause_paragraphs_come_from_template_styles_and_nest_by_number() -> None:
    body = (
        p("문서 제목") + p("Purpose", "T1E") + p("This procedure describes weighing.") + p("Procedures", "T1E")
        + p("Procedure 1", "T2E") + p("Weigh the sample.") + p("Detail", "T3E") + tbl([["Term", "Definition"]])
        + p("Procedure 2", "T2E")
    )

    tree = _sop(body)

    assert tree.reader == CLAUSE_READER
    assert [(node.path, node.parent_path, node.level, node.label, node.is_section) for node in tree.nodes] == [
        ("1", None, "clause", "1", True), ("2", None, "clause", "2", True), ("2.1", "2", "clause", "2.1", True),
        ("2.1.1", "2.1", "clause", "2.1.1", True), ("2.2", "2", "clause", "2.2", True),
    ]
    assert [(node.title_en, node.number_parts) for node in tree.nodes[:3]] == [
        ("Purpose", (1,)), ("Procedures", (2,)), ("Procedure 1", (2, 1)),
    ]
    assert _lines(tree, "1") == [("en", "sentence", "This procedure describes weighing.")]
    assert _lines(tree, "2.1.1") == [("en", "cell", "Term"), ("en", "cell", "Definition")]
    assert not any("문서 제목" in line.text for line in tree.lines)  # 첫 조항 앞의 글은 어느 마디에도 들지 않는다


def test_clause_needs_a_heading_signal_and_number_lists_open_groups() -> None:
    body = (
        p("1. 목적", "Heading1")  # (a) 개요 수준 · 제목 스타일
        + numbered("번호 목록의 첫 문단이다", 4)  # 한 마디 번호, 제목 스타일 아님 → 줄
        + p("2. 스타일 없는 한 마디 번호") + p("1.1 범위")  # (c) 두 마디 이상이고 제목답다
        + p("1.2 이 문단은 번호로 시작하지만 문장이 둘이다. 그래서 제목답지 않다.")
        + p("소제목", "Heading1")  # 번호 없는 제목은 줄(heading)
    )

    tree = _sop(body, "ko_only")

    # 조항이 되지 않은 번호 줄은 그 조항 안의 묶음을 연다(G3) — 다음 번호 · 다음 조항까지가 그 묶음이다
    assert _paths(tree) == ["1", "1/1", "1/2", "1.1", "1.1/1.2"]
    assert _lines(tree, "1/1") == [("ko", "sentence", "1. 번호 목록의 첫 문단이다")]
    assert _lines(tree, "1/2") == [("ko", "sentence", "2. 스타일 없는 한 마디 번호")]
    assert _lines(tree, "1.1/1.2") == [
        ("ko", "sentence", "1.2 이 문단은 번호로 시작하지만 문장이 둘이다. 그래서 제목답지 않다."), ("ko", "heading", "소제목"),
    ]


def test_two_sets_merge_by_path_and_take_the_language_of_their_body_lines() -> None:
    # 영문 세트 다음 국문 세트 — 국문 세트도 절 제목은 영어라 세트 언어는 본문 줄의 다수결이다
    body = (
        p("Purpose", "T1E") + p("This procedure describes weighing.") + p("Scope", "T1E") + p("Procedure 1", "T2E")
        + p("It applies to Plant A.") + p("Appendix 1.", "AppT") + p("Checklist for the balance.")
        + p("Purpose", "T1K") + p("이 절차는 무게 재기를 설명한다.") + p("Scope", "T1K") + p("Procedure 1", "T2K")
        + p("Plant A에 적용한다.") + p("Extra", "T1K") + p("국문 세트에만 있는 절이다.") + p("Appendix 1.", "AppT") + p("저울 점검표.")
    )

    tree = _sop(body)

    assert _paths(tree) == ["1", "2", "2.1", "3", "part:app1"]
    assert all(node.is_section for node in tree.nodes)
    assert [(node.title_en, node.title_ko) for node in tree.nodes] == [
        ("Purpose", "Purpose"), ("Scope", "Scope"), ("Procedure 1", "Procedure 1"), ("", "Extra"), ("Appendix 1", "Appendix 1"),
    ]
    assert _lines(tree, "1") == [("en", "sentence", "This procedure describes weighing."), ("ko", "sentence", "이 절차는 무게 재기를 설명한다.")]
    assert _lines(tree, "part:app1") == [("en", "sentence", "Checklist for the balance."), ("ko", "sentence", "저울 점검표.")]
    assert tree.warnings == ()


def test_a_title_line_is_the_heading_line_whose_text_became_the_title() -> None:
    # 새 섹션 시작은 머리 줄을 heading으로 바꾸고 그 글(번호 뒤)을 제목으로 옮긴다 — 그 줄은 제목과 같은 글이라 줄로 다시 보이지 않는다(1차 T2)
    assert is_title_line("clause", "heading", "6.2. Out of Scope: 수분 측정기.", "Out of Scope: 수분 측정기.")
    assert is_title_line("step", "heading", "  Weigh   the sample. ", "Weigh the sample.")
    assert not is_title_line("clause", "sentence", "Out of Scope.", "Out of Scope.")  # 읽기가 낸 보통 줄은 아니다
    assert not is_title_line("clause", "heading", "Out of Scope.", "In Scope.")  # 글이 다른 소제목 줄
    assert not is_title_line("clause", "heading", "Out of Scope.", "")


def test_deep_auto_numbered_paragraphs_are_clauses_in_both_halves() -> None:
    # SOP-00052 꼴(1차 B1) — 깊은 번호 문단의 스타일에 언어 꼬리가 없어(SYN_Text 3) 제목다움만 남으면, 같은 문장이 영어로는 60자를
    # 넘어 줄 · 한국어로는 60자 안이라 섹션이 됐다. Word 자동 번호 두 마디 이상은 그 자체가 조항이다. 한글 세트의 줄이 영어 표 칸뿐이어도
    # 본문 문단이 연 조항 제목(한국어 문장)이 세트 언어 표에 들어 두 세트가 ko · en으로 갈린다
    t3 = make_style("T3", "SYN_Text 3")
    body = (
        p("Procedures", "T1E") + p("Procedure 1", "T2E")
        + numbered("Before operation, verify that the required consumables and auxiliary equipment are ready and clean.", 1, 2, "T3")
        + tbl([["Tube welder", "Tube sealer"]])
        + numbered("Items requiring cleaning and sterilization shall have their expiration verified before use.", 1, 2, "T3")
        + p("Refer to SOP-00046 for the filters.")
        + p("Procedures", "T1K") + p("Procedure 1", "T2K")
        + numbered("작업 전에 필요한 소모품과 보조 장비가 깨끗한지 확인한다.", 2, 2, "T3") + tbl([["Tube welder", "Tube sealer"]])
        + numbered("세척 및 멸균이 필요한 물품은 유효기간을 확인한다.", 2, 2, "T3") + p("Refer to SOP-00046 for the filters.")
    )

    tree = _tree(body, layout="ko_en_separate", numbering=SOP_LISTS, styles=SOP_STYLES + t3)

    assert _paths(tree) == ["1", "1.1", "1.1.1", "1.1.2"]
    assert all(_node(tree, path).title_en and _node(tree, path).title_ko for path in ("1.1.1", "1.1.2"))
    assert _node(tree, "1.1.2").title_ko == "세척 및 멸균이 필요한 물품은 유효기간을 확인한다."
    assert _lines(tree, "1.1.1") == [("en", "cell", "Tube welder"), ("en", "cell", "Tube sealer"), ("ko", "cell", "Tube welder"), ("ko", "cell", "Tube sealer")]
    assert tree.warnings == ()


def test_appendix_body_numbers_do_not_open_clauses_or_a_new_set() -> None:
    # 부록 본문은 번호를 1부터 다시 매긴다 — 부록 스타일 문단과, 부록 안에서 제목다움만으로 걸리는 번호는 조항이 아니다
    body = (
        p("Purpose", "T1E") + p("Body text.") + p("Appendix 1. Form", "AppT") + p("First item", "App1") + p("1.1 Typed sub item")
        + p("Appendix 2 is described in the next paragraph and it is not a title because it has two sentences. See it.")
    )

    tree = _sop(body, "en_only")

    assert _paths(tree) == ["1", "part:app1", "part:app1/1", "part:app1/1.1"]
    assert _node(tree, "part:app1").title_en == "Form"
    assert [text for _, _, text in _lines(tree, "part:app1/1") + _lines(tree, "part:app1/1.1")][:2] == ["1. First item", "1.1 Typed sub item"]


def test_appendix_titles_come_from_the_style_when_the_document_has_one() -> None:
    # 부록 제목 스타일이 있는 문서는 그 스타일 문단만 부록이다 — 본문의 "Appendix 1 …" 줄(부록 목록)은 그 절의 줄로 남는다
    styled = (
        p("Appendices", "T1E") + p("Appendix 1 Daily checks") + p("Appendix 1 lists the daily checks.") + p("Appendix 1.", "AppT")
        + p("Check the level.")
    )
    plain = p("1. Appendices", "Heading1") + p("Appendix 1 lists the daily checks.") + p("Appendix 2을 따른다") + p("Appendix 1: Daily checks") + p("Check the level.")

    with_style, without_style = _sop(styled, "en_only"), _sop(plain, "en_only")

    assert _paths(with_style) == ["1", "part:app1"] == _paths(without_style)
    assert [text for _, _, text in _lines(with_style, "1")] == ["Appendix 1 Daily checks", "Appendix 1 lists the daily checks."]
    assert [text for _, _, text in _lines(without_style, "1")] == ["Appendix 1 lists the daily checks.", "Appendix 2을 따른다"]
    assert (_node(with_style, "part:app1").title_en, _node(without_style, "part:app1").title_en) == ("Appendix 1", "Daily checks")
    assert with_style.warnings == without_style.warnings == ()


def test_clause_reader_reads_an_appendix_title_that_is_only_an_auto_number() -> None:
    appendix_list = make_abstract(5, make_levels([("decimal", "Appendix %1.", None, 1)]), [5])
    body = p("Purpose", "T1E") + p("Body text.") + numbered("", 5, style="AppT") + p("Checklist text.")
    plain = p("1. 목적", "Heading1") + p("본문.") + numbered("", 5) + p("부록의 글.")  # 부록 제목 스타일이 없는 문서 — 번호 글자로 읽는다

    styled, unstyled = (
        _tree(text, layout="ko_en_separate", numbering=SOP_LISTS + appendix_list, styles=SOP_STYLES) for text in (body, plain)
    )

    assert _paths(styled) == ["1", "part:app1"] == _paths(unstyled)
    assert [text for _, _, text in _lines(styled, "part:app1")] == ["Checklist text."]
    assert [text for _, _, text in _lines(unstyled, "part:app1")] == ["부록의 글."]
    assert (_node(styled, "part:app1").title_en, _node(styled, "1").title_en) == ("Appendix 1", "Purpose")


def test_clauses_opened_only_by_their_shape_are_flagged_when_the_number_is_unlikely() -> None:
    # 제목다움만으로 열린 조항(스타일 · 개요 수준 없음)의 앞 마디가 0이거나 윗조항이 없으면 문장 앞의 숫자일 수 있다 — 마디는 그대로
    # 두고 경로만 알린다. 윗조항이 있는 것(1.1)과 제목 스타일로 열린 것(4.1)은 알리지 않는다
    body = (
        p("1. 목적", "Heading1") + p("1.1 범위") + p("0.5 M NaOH") + p("용액을 넣는다.") + p("3.2 mL 시료")
        + p("4.1 스타일 있는 제목", "Heading1")
    )

    tree = _sop(body, "ko_only")

    assert _paths(tree) == ["1", "1.1", "0.5", "3.2", "4.1"]
    assert tree.warnings == ({"kind": "suspicious_section_number", "detail": {"count": 2, "paths": ["0.5", "3.2"]}},)


def test_a_document_without_clauses_is_one_node_with_a_warning() -> None:
    summary = tbl([["Summary of Changes for Current Version"], ["Section No."]])
    body = p("저울 사용 안내") + summary + p("저울을 켠다.") + tbl([["항목", "값"]]) + p("Turn on the balance.")

    tree = _sop(body, "ko_en_interleaved")

    assert [(node.path, node.level, node.label, node.is_section) for node in tree.nodes] == [("part:doc", "part", "Document", True)]
    assert [text for _, _, text in _lines(tree, "part:doc")] == ["저울 사용 안내", "저울을 켠다.", "항목", "값", "Turn on the balance."]
    assert {lang for lang, _, _ in _lines(tree, "part:doc")} == {"ko"}
    assert tree.warnings == ({"kind": "no_sections", "detail": {}},)


def test_old_format_headings_read_as_clauses_with_twin_titles_and_no_toc() -> None:
    # 옛 꼴: 타자 번호 제목이 한/영으로 번갈아 나온다 — 같은 번호가 바로 이어 다른 언어로 나오면 같은 조항의 다른 언어 제목이다
    toc = p("1. 목적\t3", "TOC1") + p("2. 절차\t4", "TOC1")
    body = (
        toc + p("1. 목적", "Heading1") + p("1. Purpose", "Heading1") + p("무게를 잰다.") + p("Weigh the sample.")
        + p("2. 절차", "Heading1") + p("2.1 준비") + p("저울을 켠다.")
        + p("3. 기록", "Heading1") + p("값을 적는다.") + p("3. Records", "Heading1") + p("Write the value.") + p("끝.")
    )

    tree = _tree(body, layout="ko_en_interleaved", styles=SOP_STYLES + make_style("TOC1", "toc 1"), numbering=SOP_LISTS)

    assert _paths(tree) == ["1", "2", "2.1", "3"]
    assert (_node(tree, "1").title_ko, _node(tree, "1").title_en) == ("목적", "Purpose")
    assert (_node(tree, "2").title_ko, _node(tree, "2").title_en) == ("절차", "")
    # 한글 제목 · 한글 글 · 영어 제목 · 영어 글 차례여도 한 조항이다(새 세트가 아니다)
    assert (_node(tree, "3").title_ko, _node(tree, "3").title_en) == ("기록", "Records")
    assert [text for _, _, text in _lines(tree, "3")] == ["값을 적는다.", "Write the value.", "끝."]
    assert tree.warnings == ()


def test_same_clause_twice_in_one_set_gets_a_suffix() -> None:
    body = p("1. 목적", "Heading1") + p("가.") + p("2. 범위", "Heading1") + p("나.") + p("2. 범위", "Heading1") + p("다.")

    tree = _sop(body, "ko_only")

    assert _paths(tree) == ["1", "2", "2#2"]
    assert tree.warnings == ({"kind": "duplicate_path", "detail": {"count": 1, "paths": ["2#2"]}},)


# --- 섹션 찾기 · 섹션 글 · 라벨 (N4-T4 · R9) ---


def _index(tree: TreeDraft) -> tuple[dict[str, NodeDraft], dict[str | None, list[NodeDraft]], dict[str, list[LineDraft]]]:
    by_path = {node.path: node for node in tree.nodes}
    children: dict[str | None, list[NodeDraft]] = {}
    lines: dict[str, list[LineDraft]] = {}
    for node in tree.nodes:
        children.setdefault(node.parent_path, []).append(node)
    for line in tree.lines:
        lines.setdefault(line.path, []).append(line)
    return by_path, children, lines


WI_FOR_SECTIONS = _two_sets(
    [_wide("Key Point"), _wide("핵심이다."), _step("저울"), _wide("단계 글."), make_row(["A", "가"]), make_row(["A-1", "가-1"]), make_row(["B", "나"]), _step("영점"), make_row(["A", "다"])],
    [_step("Balance", num=EN), make_row(["A", "Alpha"]), _step("Zero", num=EN)],
) + _chapter("세척", [make_row(["A", "닦는다."]), make_row(["B", "버린다."])])


def test_find_section_node_is_the_nearest_section_at_or_above() -> None:
    by_path, _, _ = _index(_tree(WI_FOR_SECTIONS))

    def find(path: str) -> str | None:
        found = find_section_node(by_path[path], lambda node: by_path.get(node.parent_path or ""))
        return found.path if found is not None else None

    assert [find(path) for path in ("ch1/1.1/A/A-1", "ch1/1.1/A", "ch1/1.1", "ch2/B", "ch2", "ch1")] == [
        "ch1/1.1", "ch1/1.1", "ch1/1.1", "ch2", "ch2", None,
    ]


def test_build_section_text_gathers_the_lines_below_but_not_other_sections() -> None:
    by_path, children, lines = _index(_tree(WI_FOR_SECTIONS))

    def text(path: str, lang: str | None) -> list[str]:
        found = build_section_text(
            by_path[path], lang, lambda node: children.get(node.path, ()), lambda node: lines.get(node.path, ()),
        )
        return [line.text for line in found]

    assert text("ch1/1.1", "ko") == ["단계 글.", "가", "가-1", "나"]
    assert text("ch1/1.1", "en") == ["Alpha"]
    assert text("ch1/1.1", None) == ["단계 글.", "가", "가-1", "나", "Alpha"]
    assert text("ch1", "ko") == ["핵심이다."]  # 단계는 다른 섹션이라 Chapter 글에 들지 않는다
    assert text("ch2", "ko") == ["닦는다.", "버린다."]
    assert text("ch1/1.1/A", "ko") == ["가", "가-1"]


def test_build_section_text_of_a_clause_leaves_out_its_sub_clauses() -> None:
    body = p("1. 절차", "Heading1") + p("절차의 글.") + p("1.1 준비") + p("준비의 글.") + p("1.1.1 저울") + p("저울의 글.")
    by_path, children, lines = _index(_sop(body, "ko_only"))

    found = build_section_text(
        by_path["1"], "ko", lambda node: children.get(node.path, ()), lambda node: lines.get(node.path, ()),
    )

    assert [line.text for line in found] == ["절차의 글."]


def test_list_subtree_nodes_reaches_the_sections_below_in_tree_order() -> None:
    by_path, children, _ = _index(_tree(WI_FOR_SECTIONS))

    def paths(path: str) -> list[str]:
        return [node.path for node in list_subtree_nodes(by_path[path], lambda node: children.get(node.path, ()))]

    assert paths("ch1") == ["ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/A/A-1", "ch1/1.1/B", "ch1/1.2", "ch1/1.2/A"]
    assert paths("ch1/1.1/A") == ["ch1/1.1/A", "ch1/1.1/A/A-1"]


def test_format_node_label_by_level() -> None:
    wi = _tree(WI_FOR_SECTIONS + tbl([["Process Flow"], ["흐름"]]))
    sop = _sop(p("1. 절차", "Heading1") + p("1.1 준비") + p("1.1.1 저울"), "ko_only")

    labels = {node.path: format_node_label(node) for node in (*wi.nodes, *sop.nodes)}

    assert [labels[path] for path in ("ch2", "ch1/1.1", "ch1/1.1/B", "ch1/1.1/A/A-1", "1.1.1", "part:flow")] == [
        "Chapter 2", "1.1", "B", "A-1", "1.1.1", "Process Flow",
    ]
    assert all(labels[node.path] == node.label for node in (*wi.nodes, *sop.nodes))


# --- 어떤 꼴이 와도 나무의 불변식이 선다 ---

_FRAGMENTS = (
    lambda r: p(r.choice(["1. 목적", "2. Scope", "1.1 준비", "6.1.2 Detail", "Appendix 1. 점검표", "Appendix 2", "본문 문장이다.", "Plain text."]), r.choice([None, "Heading1", "T1E", "T2K", "AppT", "App1"])),
    lambda r: numbered(r.choice(["목록", "Item", "절차"]), r.choice([1, 2, 3, 4]), level=r.choice([0, 1])),
    lambda r: tbl([[r.choice(["Chapter 1. 준비", "Chapter 2.", "chapter 3", "Process Flow", "Instruction", "Document Information", "Key Point", "A", "1.1 단계"])], [r.choice(["가", "B", "A-1", "2.1", "Key Point", ""])]]),
    lambda r: make_grid_table(2, "".join(
        make_row([r.choice(["A", "A-1", "B-2", "Key Point", "1.1 이름", "2.3.", "", "Chapter 1.", "설명"]), r.choice(["내용", "Content", "7.0", tbl([["안쪽", "표"]])])])
        for _ in range(r.randint(1, 5))
    )),
    lambda r: tbl([["Language", "Chapter", "Description"], [r.choice(["국문", "English", ""]), r.choice(["1", "N/A", "x"]), "제목"]]),
    lambda r: tbl([["Governing SOP", "SOP-QA-0101"], ["Applicability", "Plant A"]]),
    lambda r: tbl([["Associated Documents", "Form"]]),
    lambda r: tbl([["Summary of Changes for Current Version"], ["Section No."]]),
    lambda r: f"<w:p>{make_drawing_run('a.png')}<w:r><w:t>그림 옆 글</w:t></w:r></w:p>",
    lambda r: make_grid_table(2, '<w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>' + p("A") + "</w:tc><w:tc>" + p("가") + "</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr>" + p("") + "</w:tc><w:tc>" + p("나") + "</w:tc></w:tr>"),
)


def test_any_mix_of_shapes_builds_a_well_formed_tree() -> None:
    rng = random.Random(20261204)  # 씨앗을 정한 난수 — 같은 문서 300개를 늘 만든다
    for round_index in range(300):
        body = "".join(rng.choice(_FRAGMENTS)(rng) for _ in range(rng.randint(1, 14)))
        layout = rng.choice(["ko_en_separate", "en_only", None])

        result = read_docx(build_docx(body or p("x"), numbering=SOP_LISTS, styles=SOP_STYLES, media={"a.png": TINY_PNG}), LIMITS)
        tree = build_tobe_tree(result, layout)

        paths = [node.path for node in tree.nodes]
        assert len(set(paths)) == len(paths), (round_index, paths)
        assert [node.order_index for node in tree.nodes] == list(range(len(paths)))
        for index, node in enumerate(tree.nodes):
            assert node.parent_path is None or node.parent_path in paths[:index], (round_index, node.path)
            assert node.level in TOBE_LEVELS and len(node.path) <= 200 and len(node.label) <= 60
        assert all(line.path in paths and line.lang in ("ko", "en") and line.kind in TOBE_LINE_KINDS for line in tree.lines)
        assert [line.order_index for line in tree.lines] == sorted({line.order_index for line in tree.lines})
        assert tree.nodes  # 조항이 없으면 part:doc 하나라도 있다
