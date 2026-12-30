"""To-be Step No.의 줄여 쓰기 단계 — 결과 표 · Excel에서 `A (Chapter 2, 2.1)`을 `2.1` · `Chapter 2`로 고르는 선택지(사용자 결정 2026-12-29 · 2026-12-30).

첫 단계가 전체 글(export_rows.format_step_no · format_line_step_no)이고 뒤로 갈수록 윗 단계다: 제 자리(줄 표지 · 글자 · 표 이름)를 하나씩 떼고,
번호만, 그다음 번호를 한 마디씩. 고른 단계(mappings.step_level)는 이 목록의 자리다 — 문단이 바뀌어 목록이 짧아지면 마지막 단계로 읽는다. 순수 계산이다.
"""

import re
from collections.abc import Sequence

# 여럿을 한꺼번에 바꾸는 규칙 — 차례가 화면(StepPlace.rules)과의 약속이다
STEP_RULES = ("full", "number", "up", "top")
MAX_STEP_LEVEL = 20  # 저장이 받는 가장 큰 자리 — 단계 수는 글자 · 번호 마디 수라 이보다 훨씬 적다

_NUMBER = re.compile(r"[0-9]+(?:\.[0-9]+)*")
_CHAPTER_STEP = re.compile(r"(Chapter [0-9]+), ([0-9]+(?:\.[0-9]+)+)")  # export_rows.list_step_parts의 단계 문단 꼴
_SUB_LETTER = re.compile(r"([A-Z])-[0-9]+")


def join_step_parts(parts: Sequence[str]) -> str:
    """첫 마디가 이 문단의 자리, 나머지가 괄호 안."""
    return parts[0] if len(parts) == 1 else f"{parts[0]} ({', '.join(parts[1:])})"


def _list_number_levels(holder: str) -> list[str]:
    """번호 문단의 윗 단계 — `Chapter 2, 2.1`은 `2.1` · `Chapter 2`, `6.1.2`는 `6.1.2` · `6.1` · `6`. 번호가 아니면 그대로 하나."""
    found = _CHAPTER_STEP.fullmatch(holder)
    label = found[2] if found is not None else holder
    if _NUMBER.fullmatch(label) is None:
        return [holder]
    numbers = label.split(".")
    shortest = 2 if found is not None else 1
    levels = [".".join(numbers[:size]) for size in range(len(numbers), shortest - 1, -1)]
    return [*levels, found[1]] if found is not None else levels


def build_step_levels(full: str, parts: Sequence[str], *, has_markers: bool = False) -> tuple[str, ...]:
    """고를 수 있는 글 — 첫째가 전체(full). parts는 그 문단의 마디(export_rows.list_step_parts), has_markers면 full 앞에 줄 표지가 더 붙어 있다."""
    shown = [part for part in parts if part]
    if not shown:
        return (full,)
    own, holder = shown[:-1], shown[-1]
    levels = [full]
    if has_markers and own:
        levels.append(join_step_parts(shown))
    if own and (sub := _SUB_LETTER.fullmatch(own[0])) is not None:
        levels.append(join_step_parts([sub[1], *shown[1:]]))
    levels += [join_step_parts(shown[at:]) for at in range(1, len(own))]
    levels += _list_number_levels(holder)
    return tuple(dict.fromkeys(level for level in levels if level)) or (full,)


def clamp_level(level: int, levels: Sequence[str]) -> int:
    return min(level, len(levels) - 1)


def list_rule_levels(levels: Sequence[str], level: int = 0) -> tuple[int, ...]:
    """규칙(STEP_RULES)마다 이 Step No.가 설 단계 — 번호가 없는 것은 "번호만"이어도 전체 그대로고, "한 단계 위"는 지금 단계(level)에서 센다."""
    number = next((at for at, text in enumerate(levels) if _NUMBER.fullmatch(text) is not None), 0)
    return 0, number, min(level + 1, len(levels) - 1), len(levels) - 1
