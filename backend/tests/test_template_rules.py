"""템플릿 점수 규칙 — 항목 판정(N5-T1) · 점수와 참고 값 · 종류 짐작(N5-T3) · 합성 템플릿과 합성 To-be(N5-AC1 · AC3)."""

from dataclasses import replace

import pytest

from app.sop.extract.types import ExtractLimits
from app.sop.extract.worker import run_extraction
from app.sop.template_rules import (
    SOP_CHECKS,
    WI_CHECKS,
    ActiveTemplate,
    build_profile_styles,
    check_template,
    guess_doc_kind,
    is_old_format,
    score_template,
    should_ask_side,
)
from scripts import synthetic_tobe

LIMITS = ExtractLimits(max_unzipped_bytes=50_000_000, max_zip_entries=2000, max_compression_ratio=200, max_chars=2_000_000)


def cell(text: str, *, has_num: bool = False) -> dict:
    return {"text": text, "has_num": has_num, "styles": []}


def table(*rows: tuple[str, ...]) -> list[list[dict]]:
    return [[cell(text) for text in row] for row in rows]


def facts(*, tables: list | None = None, paras: list | None = None, styles: list | None = None, small: list | None = None) -> dict:
    return {"styles": styles or [], "paras": paras or [], "tables": tables or [], "small_images": small or []}


def title(text: str, *, style: str = "", has_num: bool = True, in_table: bool = False) -> list:
    return [style, text, has_num, in_table]


SUMMARY = table(("Summary of Changes for Current Version",), ("Section No.", "Description of Change"))


def chapter(number: int, *, steps: bool = True, lines: bool = True) -> list[list[dict]]:
    rows = [[cell(f"Chapter {number}. Title")], [cell("Key Point")], [cell("Some text")]]
    if steps:
        rows.append([cell("Do this", has_num=True)])
    if lines:
        rows.append([cell("A"), cell("content")])
    return rows


def extract_facts(data: bytes) -> dict:
    outcome = run_extraction(data, "docx", LIMITS)
    assert outcome.result is not None and outcome.result.template_facts is not None, outcome.code
    return outcome.result.template_facts


# --- N5-T1 항목마다 통과 · 실패 ---


def test_summary_table_must_be_in_the_first_three_tables() -> None:
    late = facts(tables=[table(("x",)), table(("y",)), table(("z",)), SUMMARY])
    early = facts(tables=[table(("x",)), SUMMARY])
    missing_section = facts(tables=[table(("summary of changes",))])

    assert check_template(early, "WI")["summary_table"] and check_template(early, "SOP")["summary_table"]
    assert not check_template(late, "WI")["summary_table"]
    assert not check_template(missing_section, "SOP")["summary_table"]


@pytest.mark.parametrize(("key", "passing", "failing"), [
    ("doc_info_table", table(("Governing SOP", "x"), ("Applicability", "Site"), ("Key Symbol", "")), table(("Governing SOP", "Applicability"),)),
    ("toc_table", table(("language", "CHAPTER", "Description"),), table(("Language", "Description"),)),
    ("relationships_table", table(("Associated Documents", "Form"),), table(("Reference Documents", "x"),)),
])
def test_wi_label_tables(key: str, passing: list, failing: list) -> None:
    assert check_template(facts(tables=[passing]), "WI")[key] is True
    assert check_template(facts(tables=[failing]), "WI")[key] is False


def test_chapter_tables_need_80_percent_with_a_step_and_a_line() -> None:
    typed_step = [[cell("Chapter 1.")], [cell("1.1 Weigh")], [cell("A-1"), cell("x")]]
    four_of_five = [chapter(n) for n in (1, 2, 3, 4)] + [chapter(5, steps=False)]
    three_of_five = [chapter(n) for n in (1, 2, 3)] + [chapter(4, steps=False), chapter(5, lines=False)]
    step_in_head_only = [[cell("Chapter 1.", has_num=True)], [cell("A")]]  # 번호는 둘째 행부터 본다

    assert check_template(facts(tables=[typed_step]), "WI")["chapter_tables"]
    assert check_template(facts(tables=four_of_five), "WI")["chapter_tables"]
    assert not check_template(facts(tables=three_of_five), "WI")["chapter_tables"]
    assert not check_template(facts(tables=[step_in_head_only]), "WI")["chapter_tables"]
    assert not check_template(facts(tables=[table(("Instruction",))]), "WI")["chapter_tables"]  # Chapter 표가 없다


def test_two_sets_needs_every_chapter_number_twice() -> None:
    both = [chapter(1), chapter(2), chapter(1), chapter(2)]
    one_missing = [chapter(1), chapter(2), chapter(1)]

    assert check_template(facts(tables=both), "WI")["two_sets"]
    assert not check_template(facts(tables=one_missing), "WI")["two_sets"]
    assert not check_template(facts(tables=[]), "WI")["two_sets"]


SECTIONS = [
    "Purpose", "Scope", "Definitions", "Responsibilities", "General Requirements", "Procedures", "Document Relationships",
    "Attachments", "Appendices",
]


def test_required_sections_found_in_order_from_title_paragraphs() -> None:
    numbered = [title(name) for name in SECTIONS]
    typed = [title(f"{n}. {name}.", has_num=False, style="Heading 1") for n, name in enumerate(SECTIONS, start=1)]
    by_template_style = [title(name, style="SYN_Text 1_Eng", has_num=False) for name in SECTIONS]
    eight = [title(name) for name in SECTIONS if name != "Attachments"]
    seven = [title(name) for name in SECTIONS if name not in ("Attachments", "Scope")]
    swapped = [title(name) for name in ["Scope", "Purpose", *SECTIONS[2:]]]
    in_table = [title(name, in_table=True) for name in SECTIONS]

    assert check_template(facts(paras=numbered), "SOP")["required_sections"]
    assert check_template(facts(paras=typed), "SOP")["required_sections"]
    assert check_template(facts(paras=by_template_style), "SOP", sop_styles=["syn_text 1_eng"])["required_sections"]
    assert not check_template(facts(paras=by_template_style), "SOP")["required_sections"]  # 템플릿이 없으면 그 스타일은 제목이 아니다
    assert check_template(facts(paras=eight), "SOP")["required_sections"]
    assert not check_template(facts(paras=seven), "SOP")["required_sections"]
    assert not check_template(facts(paras=swapped), "SOP")["required_sections"]
    assert not check_template(facts(paras=in_table), "SOP")["required_sections"]


def test_sop_tables_and_two_sets() -> None:
    scope = table(("Site", "Building", "Functional Unit", "Product"))
    terms, roles = table(("Term", "Definition"),), table(("Role", "Responsibility"),)
    two = [title("1. Purpose"), title("목적")]

    assert check_template(facts(tables=[scope]), "SOP")["scope_table"]
    assert not check_template(facts(tables=[table(("Site", "Building"),)]), "SOP")["scope_table"]
    assert check_template(facts(tables=[terms, roles]), "SOP")["definition_tables"]
    assert not check_template(facts(tables=[terms]), "SOP")["definition_tables"]
    assert check_template(facts(paras=two), "SOP")["two_sets"]
    assert not check_template(facts(paras=two[:1]), "SOP")["two_sets"]


def test_other_kind_has_no_items_and_no_score() -> None:
    assert check_template(facts(tables=[SUMMARY]), "other") == {}
    assert score_template(facts(tables=[SUMMARY]), "other", [])["score"] is None


# --- 점수 · 참고 값 (N5-R4 · AC4) ---


def test_score_counts_passing_items_and_refs_need_a_template() -> None:
    sample = facts(
        tables=[SUMMARY], paras=[["SYN_A", "x", False, False], ["Normal", "y", False, False], ["SYN_A", "", False, False]],
        small=["m1", "m2"],
    )
    wi = ActiveTemplate(id=7, kind="WI", profile_styles=frozenset({"SYN_A"}), small_images=frozenset({"m1"}))
    general = ActiveTemplate(id=9, kind="general", profile_styles=frozenset({"Normal"}), small_images=frozenset({"m2"}))

    bare = score_template(sample, "SOP", [])
    scored = score_template(sample, "WI", [wi, general])

    assert (bare["score"], bare["style_share"], bare["odd_icons"], bare["basis"]) == (20, None, None, [])
    assert set(bare["checks"]) == set(SOP_CHECKS)
    assert (scored["score"], scored["style_share"], scored["odd_icons"], scored["basis"]) == (17, 0.5, 1, [7])
    assert set(scored["checks"]) == set(WI_CHECKS)
    # 아이콘 사전(N06)에 있는 종류는 템플릿 밖이어도 세지 않고, 사전의 지문이 남아 사전이 바뀌면 다시 매긴다
    named = score_template(sample, "WI", [wi, general], frozenset({"m2"}))
    assert (named["odd_icons"], scored["icon_basis"]) == (0, "") and len(named["icon_basis"]) == 16


def test_old_format_and_the_side_question() -> None:
    assert is_old_format(49) and not is_old_format(50) and not is_old_format(None)
    assert should_ask_side(side="tobe", status="ready", score=33, side_asked=False)
    assert not should_ask_side(side="tobe", status="ready", score=33, side_asked=True)
    assert not should_ask_side(side="asis", status="ready", score=0, side_asked=False)
    assert not should_ask_side(side="tobe", status="ready", score=83, side_asked=False)


# --- N5-T3 종류 짐작 ---


def test_guess_from_the_file_name_first_then_by_scores() -> None:
    sop_like = facts(tables=[SUMMARY, table(("Site", "Building", "Functional Unit"),)])
    wi_like = facts(tables=[SUMMARY, table(("Language", "Chapter"),), table(("Associated Documents",),)])
    summary_only = facts(tables=[SUMMARY])

    assert guess_doc_kind("SYNTHETIC_tobe_WI-QA-0201.docx", None) == "WI"
    assert guess_doc_kind("WI-12345 Balance.docx", sop_like) == "WI"
    assert guess_doc_kind("Balance Work Instruction.docx", sop_like) == "WI"
    assert guess_doc_kind("SWI-12.docx", sop_like) == "SOP"  # 글자 뒤의 WI-는 WI 번호가 아니다
    assert guess_doc_kind("SOP-QA-0101.docx", sop_like) == "SOP"
    assert guess_doc_kind("doc.docx", wi_like) == "WI"
    assert guess_doc_kind("doc.docx", summary_only) == "SOP"  # SOP 20 ≥ WI 17
    assert guess_doc_kind("doc.docx", facts()) == "other"
    assert guess_doc_kind("doc.docx", None) == "other"


# --- 합성 템플릿 · 합성 To-be (N5-AC1 · AC3 · N5-R9) ---


@pytest.mark.parametrize("kind", ["SOP", "WI"])
def test_synthetic_templates_check_themselves_at_100(kind: str) -> None:
    template_facts = extract_facts(synthetic_tobe.TEMPLATE_BUILDERS[kind]())
    profile = build_profile_styles(template_facts)
    own = ActiveTemplate(id=1, kind=kind, profile_styles=frozenset(profile), small_images=frozenset(template_facts["small_images"]))

    scored = score_template(template_facts, kind, [own])

    assert scored["score"] == 100, scored["checks"]
    assert not set(synthetic_tobe.TEMPLATE_UNUSED_STYLES) & set(profile)  # 쓰지 않는 잡음 스타일은 빠진다
    assert set(synthetic_tobe.TEMPLATE_UNUSED_STYLES) <= set(template_facts["styles"])
    assert scored["style_share"] is not None and scored["odd_icons"] == 0
    if kind == "WI":
        assert len(template_facts["small_images"]) == 3  # Key Symbol 칸의 합성 아이콘 셋


def test_synthetic_tobe_documents_score_100_against_the_synthetic_templates() -> None:
    active = []
    for n, kind in enumerate(("SOP", "WI"), start=1):
        template_facts = extract_facts(synthetic_tobe.TEMPLATE_BUILDERS[kind]())
        active.append(ActiveTemplate(
            id=n, kind=kind, profile_styles=frozenset(build_profile_styles(template_facts)),
            small_images=frozenset(template_facts["small_images"]),
        ))

    wi = score_template(extract_facts(synthetic_tobe.build_tobe_wi()), "WI", active)
    sop = score_template(extract_facts(synthetic_tobe.build_tobe_sop()), "SOP", active)
    bare_wi = score_template(extract_facts(synthetic_tobe.build_tobe_wi()), "WI", [])

    assert (wi["score"], sop["score"], bare_wi["score"]) == (100, 100, 100), (wi["checks"], sop["checks"])
    assert wi["odd_icons"] == 0  # 합성 To-be의 아이콘은 합성 템플릿의 것과 같은 그림이다


def test_a_wi_with_two_of_five_chapters_lines_only_scores_83() -> None:
    # N5-AC3: Chapter 다섯 가운데 둘이 단계 없이 줄만(번호 목록 행도 없이) — 세트 둘이라 Chapter 표 열 개 중 넷, 6/10 = 60% < 80%
    lines_only = replace(synthetic_tobe.TOBE_WI_SPEC.chapters[2], list_note_ko="", list_note_en="")
    with_steps = synthetic_tobe.TOBE_WI_SPEC.chapters[0]
    chapters = tuple(
        replace(lines_only if n in (4, 5) else with_steps, number=n, has_head_title=True) for n in range(1, 6)
    )
    data = synthetic_tobe.build_wi(replace(synthetic_tobe.TOBE_WI_SPEC, chapters=chapters))

    scored = score_template(extract_facts(data), "WI", [])

    assert scored["checks"]["chapter_tables"] is False
    assert scored["score"] == 83
    assert not is_old_format(scored["score"])  # 창은 열리지 않는다


def test_the_old_format_document_scores_20_as_sop_or_33_as_wi() -> None:
    # N5-AC2의 점수 — 변경 요약 표와 타자 번호 제목뿐
    sop_facts = extract_facts(synthetic_tobe.build_old_format())
    wi_facts = extract_facts(synthetic_tobe.build_old_format("WI-QA-0299", with_contents_table=True))

    assert guess_doc_kind(synthetic_tobe.OLD_FORMAT_FILE_NAME, sop_facts) == "SOP"
    assert score_template(sop_facts, "SOP", [])["score"] == 20
    assert guess_doc_kind("SYNTHETIC_tobe_WI-QA-0299 old.docx", wi_facts) == "WI"
    assert score_template(wi_facts, "WI", [])["score"] == 33
