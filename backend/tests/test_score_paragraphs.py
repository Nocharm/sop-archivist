"""규칙 채점 틀(scripts.score_paragraphs) — 조작 수 세기와 조합 고르기."""

from dataclasses import replace

from app.sop.paragraphs import DEFAULT_RULES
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
    assert {rules.max_depth for rules in grid} == {3, 4, 5}
    assert {rules.auto_number_min_parts for rules in grid} == {1, 2}
