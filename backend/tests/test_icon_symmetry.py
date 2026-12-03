"""같은 문서를 As-is와 To-be로 올리면 아이콘 자리가 같아 바뀌지 않음이 Same이다(N6-R1 · R8, 두 쪽이 같은 `can_host_icon`을 쓴다).

To-be에서 제목은 줄이 아니라 마디 제목이다 — As-is 제목 줄 · 묶음을 여는 줄이 아이콘을 품으면 두 쪽의 견줄 글이 갈라진다. DB 없이 돈다.
"""

import pytest

from app.sop.asis_groups import plan_groups
from app.sop.asis_lines import build_asis_lines
from app.sop.doc_meta import detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.ingest import build_limits
from app.sop.segment import RULE_PARAGRAPH
from app.sop.tobe_tree import build_tobe_tree
from app.sop.unchanged_rules import CompareLine, judge_unchanged, make_compare_line
from tests.docx_factory import TINY_PNG, build_docx, make_drawing_run, p
from tests.test_tobe_tree import SOP_LISTS, SOP_STYLES

ALONE = f"<w:p>{make_drawing_run('a.png', cx=288000, cy=288000)}</w:p>"  # 0.8cm 아이콘만 든 문단


def _judge_both_sides(body: str, key: str) -> tuple[str, int, int]:
    result = read_docx(build_docx(body, numbering=SOP_LISTS, styles=SOP_STYLES, media={"a.png": TINY_PNG}), build_limits())
    layout = detect_language_layout(result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True)
    md5s = {image.part: image.md5 for image in result.images}
    figures = {block.seq: md5s[block.image_part] for block in result.blocks if block.image_part in md5s}
    asis = build_asis_lines(result.blocks, result.tables, layout, figures).lines
    plan = next(plan for plan in plan_groups(asis, "ko") if plan.key == key)
    asis_lines = [
        make_compare_line(index, asis[index].lang, asis[index].text, asis[index].number_hidden_len, icon_tokens=asis[index].icon_tokens)
        for index in plan.line_indices
    ]
    tree = build_tobe_tree(result, "ko_only")
    node = next(node for node in tree.nodes if node.path == key)
    tobe_lines: list[CompareLine] = [make_compare_line(None, "ko", node.title_ko)]
    tobe_lines += [make_compare_line(None, line.lang, line.text, icon_tokens=line.icon_tokens) for line in tree.lines if line.path == key]
    judgement = judge_unchanged(asis_lines, tobe_lines)
    return judgement.state, judgement.matched, judgement.total


@pytest.mark.parametrize(
    ("body", "key"),
    [
        (p("1. 목적", "Heading1") + ALONE + p("장갑을 낀다.") + p("2. 범위", "Heading1") + p("보안경을 쓴다."), "1"),  # 제목 바로 뒤 아이콘
        (p("1. 목적", "Heading1") + p("1.1 범위") + ALONE + p("보안경을 쓴다.") + p("2. 책임", "Heading1") + p("담당자가 한다."), "1.1"),  # 번호 조항 뒤
        (p("1. 목적", "Heading1") + p("장갑을 낀다.") + ALONE + p("2. 범위", "Heading1") + p("보안경을 쓴다."), "2"),  # 절 끝 아이콘은 다음 글 줄로
    ],
)
def test_same_document_on_both_sides_reads_same_text(body: str, key: str) -> None:
    state, matched, total = _judge_both_sides(body, key)

    assert (state, matched) == ("same", total) and total >= 1
