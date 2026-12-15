"""규칙 채점 틀(scripts.score_paragraphs) — 조작 수 세기와 조합 고르기."""

from dataclasses import replace

from app.sop.paragraphs import DEFAULT_RULES
from app.sop.paragraphs import ParsedDocument, ParsedLine, ParsedParagraph
from scripts.score_paragraphs import build_grid, count_fix_ops, pick_best_rules, read_hidden, read_starts
from tests.paragraph_cases import load_case_input, parse_input


def _answer_of(name: str) -> dict[str, object]:
    parsed = parse_input(load_case_input(name))
    return {"case": name, "starts": read_starts(parsed), "hidden": read_hidden(parsed)}


def test_count_fix_ops_zero_on_answer() -> None:
    parsed = parse_input(load_case_input("ko_en_alternating"))
    assert count_fix_ops(parsed, _answer_of("ko_en_alternating")) == 0


def test_count_fix_ops_counts_each_kind() -> None:
    parsed = parse_input(load_case_input("ko_en_alternating"))
    answer = _answer_of("ko_en_alternating")
    starts, hidden = list(answer["starts"]), list(answer["hidden"])
    # 시작 하나 빠짐(파서가 더 연 시작) + 정답에만 있는 시작 하나 + 숨김이 다른 줄 하나
    answer = {**answer, "starts": [*starts[1:], "장비가 데워질 때까지 기다린다."], "hidden": hidden[1:]}
    assert count_fix_ops(parsed, answer) == 3


def test_pick_best_rules_prefers_fewer_ops() -> None:
    cases = [(load_case_input("line_front_numbers"), _answer_of("line_front_numbers"))]
    worse = replace(DEFAULT_RULES, line_front_numbers=False)
    best, total = pick_best_rules(cases, [worse, DEFAULT_RULES])
    assert (best, total) == (DEFAULT_RULES, 0)


def test_build_grid_keeps_base_first() -> None:
    grid = build_grid(DEFAULT_RULES)
    assert grid[0] == DEFAULT_RULES
    assert {rules.max_depth for rules in grid} == {3, 4, 5, 8}
    assert {rules.auto_number_min_parts for rules in grid} == {1, 2}


def _build_doc(texts: list[str], paragraph_indexes: list[int]) -> ParsedDocument:
    lines = [
        ParsedLine(
            order_index=index, part="body", kind="sentence", lang="en", text=text, number=None, number_hidden_len=0, number_source=None,
            hidden=False, paragraph_index=paragraph, block_seq=index, xml_path="", table_index=None, row_index=None, col_index=None,
            icon_tokens=[], spans=[], is_ref=False,
        )
        for index, (text, paragraph) in enumerate(zip(texts, paragraph_indexes, strict=True))
    ]
    paragraphs = [ParsedParagraph(order_index=index, level=1, label="", label_kind="none") for index in sorted(set(paragraph_indexes))]
    return ParsedDocument(lines=lines, paragraphs=paragraphs, tables=[])


def test_count_fix_ops_sees_swapped_same_text_starts() -> None:
    # 같은 글 "A"가 여럿이면 몇 번째 "A"에서 시작하는지가 다르다 — 앞 "A"를 놓치고 뒤 "A"를 더 연 것은 조작 둘이다
    parsed = _build_doc(["Chapter 1", "A", "wipe", "A", "check"], [0, 0, 0, 1, 1])
    assert read_starts(parsed) == ["Chapter 1", "A#1"]
    assert count_fix_ops(parsed, {"case": "synthetic", "starts": ["Chapter 1", "A"], "hidden": []}) == 2
    assert count_fix_ops(parsed, {"case": "synthetic", "starts": ["Chapter 1", "A#1"], "hidden": []}) == 0
