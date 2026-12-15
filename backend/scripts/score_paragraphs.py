"""문단 규칙 채점 틀 — 정답(tests/paragraph_answers/*.json)과 파서 결과를 견주어 사람이 고칠 조작 수를 세고, 규칙 조합 중 가장 적은 것을 고른다.

정답 한 건: {"case": 사례 이름(tests/paragraph_cases.PARAGRAPH_CASES), "starts": 문단 첫 글 줄, "hidden": 숨긴 줄}. 줄은 앞 30자로 적고,
문서에서 같은 앞글이 두 번째부터면 "#n"(0부터 센 몇 번째)을 붙인다 — "A#2"는 문서의 세 번째 "A" 줄이다(같은 글이 많은 WI 글자 행).
조작 수 = 빠진 시작 + 남는 시작 + 숨김이 다른 줄. 글 없는 줄(표 자리 · 그림)은 보지 않는다.

  python -m scripts.score_paragraphs   # 사례마다 지금 기본값 · 고른 조합의 조작 수와 합계
"""

import json
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import fields, replace
from pathlib import Path

from app.sop.paragraphs import DEFAULT_RULES, ParagraphRules, ParsedDocument
from app.sop.segment import has_visible_char
from tests.paragraph_cases import CaseInput, load_case_input, parse_input

ANSWER_DIR = Path(__file__).resolve().parent.parent / "tests" / "paragraph_answers"
PREFIX_CHARS = 30  # 정답의 줄 앞글 길이 — 늘리면 정답 파일을 다시 써야 한다
MAX_DEPTHS = (3, 4, 5, 8)  # 8 = 기본값(화면 단계 끝) — 6 · 7은 8과 같은 점수라 빼 채점 시간을 아낀다
AUTO_NUMBER_MIN_PARTS = (1, 2)

Case = tuple[CaseInput, Mapping[str, object]]


def normalize_prefix(text: str) -> str:
    return " ".join(text.split())[:PREFIX_CHARS].rstrip()  # 자른 끝의 빈칸을 다시 지워 두 번 불러도 같다


def read_line_keys(parsed: ParsedDocument) -> list[str | None]:
    """줄마다 정답에 적는 열쇠 — 앞글, 같은 앞글의 두 번째부터는 "앞글#n". 글 없는 줄은 None."""
    seen: Counter[str] = Counter()
    keys: list[str | None] = []
    for line in parsed.lines:
        if not has_visible_char(line.text):
            keys.append(None)
            continue
        prefix = normalize_prefix(line.text)
        keys.append(prefix if seen[prefix] == 0 else f"{prefix}#{seen[prefix]}")
        seen[prefix] += 1
    return keys


def read_starts(parsed: ParsedDocument) -> list[str]:
    """문단마다 첫 글 줄의 열쇠 — 글 줄이 없는 문단(그림만)은 뺀다."""
    firsts: dict[int, str] = {}
    for line, key in zip(parsed.lines, read_line_keys(parsed), strict=True):
        if key is not None and line.paragraph_index not in firsts:
            firsts[line.paragraph_index] = key
    return [firsts[index] for index in sorted(firsts)]


def read_hidden(parsed: ParsedDocument) -> list[str]:
    return [key for line, key in zip(parsed.lines, read_line_keys(parsed), strict=True) if key is not None and line.hidden]


def count_fix_ops(parsed: ParsedDocument, answer: Mapping[str, object]) -> int:
    """정답에 이르려고 사람이 할 조작 수 — 시작 넣기 · 빼기 하나씩, 숨김 바꾸기 줄 하나씩. 열쇠가 줄 하나를 가리키니 자리가 바뀐 같은 글도 센다."""
    starts, want_starts = set(read_starts(parsed)), set(answer["starts"])
    hidden, want_hidden = set(read_hidden(parsed)), set(answer["hidden"])
    return len(starts ^ want_starts) + len(hidden ^ want_hidden)


def score_rules(cases: Sequence[Case], rules: ParagraphRules) -> int:
    return sum(count_fix_ops(parse_input(case, rules), answer) for case, answer in cases)


def pick_best_rules(cases: Sequence[Case], grid: Iterable[ParagraphRules]) -> tuple[ParagraphRules, int]:
    """조작 합계가 가장 적은 조합 — 같으면 grid에서 앞선 것(기본값을 맨 앞에 두면 동점에 기본값이 남는다)."""
    best: tuple[ParagraphRules, int] | None = None
    for rules in grid:
        total = score_rules(cases, rules)
        if best is None or total < best[1]:
            best = (rules, total)
    if best is None:
        raise ValueError("empty rule grid")
    return best


def build_grid(base: ParagraphRules) -> list[ParagraphRules]:
    """base 둘레의 조합 — max_depth 3/4/5/8 × auto_number_min_parts 1/2마다 그대로 하나와 켜고 끄는 스위치를 하나씩 뒤집은 것.
    스위치 15개의 모든 조합(3만여 × 6)은 너무 많아, 고른 조합 둘레에서 다시 돌려(main) 더 나아지지 않을 때까지 한 칸씩 간다."""
    switches = [field.name for field in fields(ParagraphRules) if isinstance(getattr(base, field.name), bool)]
    grid: list[ParagraphRules] = [base]
    # base의 값을 앞에 두어 합계가 같으면 base 값이 남는다(pick_best_rules는 동점에 앞선 것을 고른다)
    for depth in sorted(MAX_DEPTHS, key=lambda value: value != base.max_depth):
        for min_parts in sorted(AUTO_NUMBER_MIN_PARTS, key=lambda value: value != base.auto_number_min_parts):
            numbered = replace(base, max_depth=depth, auto_number_min_parts=min_parts)
            grid.append(numbered)
            grid.extend(replace(numbered, **{name: not getattr(numbered, name)}) for name in switches)
    return grid


def load_answers(directory: Path = ANSWER_DIR) -> list[dict[str, object]]:
    return [json.loads(path.read_text(encoding="utf-8")) for path in sorted(directory.glob("*.json"))]


def load_cases(answers: Sequence[Mapping[str, object]]) -> list[Case]:
    return [(load_case_input(str(answer["case"])), answer) for answer in answers]


def format_changes(rules: ParagraphRules) -> str:
    changed = [f"{field.name}={getattr(rules, field.name)}" for field in fields(ParagraphRules)
               if getattr(rules, field.name) != getattr(DEFAULT_RULES, field.name)]
    return ", ".join(changed) or "(DEFAULT_RULES 그대로)"


def main() -> None:
    cases = load_cases(load_answers())
    best, total = DEFAULT_RULES, score_rules(cases, DEFAULT_RULES)
    while True:
        rules, score = pick_best_rules(cases, build_grid(best))
        if score >= total:
            break
        best, total = rules, score
    print(f"{'case':<28} {'default':>7} {'best':>5}")
    before_total = 0
    for case, answer in cases:
        before = count_fix_ops(parse_input(case, DEFAULT_RULES), answer)
        after = count_fix_ops(parse_input(case, best), answer)
        before_total += before
        print(f"{answer['case']!s:<28} {before:>7} {after:>5}")
    print(f"{'TOTAL':<28} {before_total:>7} {total:>5}")
    print(f"best rules: {format_changes(best)}")


if __name__ == "__main__":
    main()
