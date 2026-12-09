"""As-is 번호 묶음 판정 — 여는 번호 · 묶음 열쇠 · 보이는 언어. DB를 모르는 순수 함수이고, 이 판정은 여기에만 둔다(G15).

자동 묶기는 규칙 다섯뿐이다(인계 N3-R3, 사용자 결정 U19 "자동은 단순하게, 우회는 범용으로"):
1. 여는 번호(find_opener) 2. 문서 차례 한 줄기(언어 · 표 안팎 · 표 깊이를 가리지 않음) 3. 같은 열쇠는 한 묶음
4. 사람 손질(key_start · key_pin, N16)이 먼저 5. 차례 튐 ⚠는 표시만(find_order_breaks, N16).
특정 문서 꼴을 겨냥한 규칙(언어마다 줄기 · 표 행 번호 퍼뜨리기 · 다른 장 거르기 · 단위 꼴 거르기 · 부록 범위)은 두지 않는다 —
재 보니 득이 없거나 다른 문서를 망쳤다(인계 01-evidence §11.3).
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Protocol, TypeVar

from app.settings import settings
from app.sop.constants import FRONT_KEY, OUTSIDE_FLOW_PARTS
from app.sop.segment import NEUTRAL, has_visible_char

HEADING_KIND, CELL_KIND = "heading", "cell"
# 마디 둘 이상인 숫자 번호("7.4" · "7.4.1." · "7.4.1.2") — 글머리표(•) · 지역 목록 번호(1) a. 가. (1) ①) · 칸 라벨(A-1)은 아니다
_MULTI_PART_NUMBER = re.compile(r"\d+(?:\.\d+)+\.?")
# 제목 줄의 한 마디 숫자 번호("7" · "7.") — "1)"처럼 괄호가 붙은 것은 목록 번호라 열지 않는다
_ONE_PART_NUMBER = re.compile(r"\d+\.?")
# 내용 줄 — 그림 · 캡션 · 표 자리 줄은 Excel과 바뀌지 않음 판정에 쓰지 않는다(사용자 결정 U5)
CONTENT_KINDS = ("heading", "sentence", "cell")
# 보기에 싣지 않는 줄 — 데이터 표 자리 줄은 글이 없다(칸 줄과 캡션이 그 표를 따르는 데만 쓴다)
UNSHOWN_KINDS = ("table",)
# 언어를 바꿀 수 있는 줄(손질 op lang · 줄 숨기기) — 그림 · 표 자리 줄은 언어가 없다
LANG_KINDS = ("heading", "sentence", "cell", "caption")
OTHER_LANG = {"ko": "en", "en": "ko"}


def get_group_depth() -> int:
    """묶음 깊이 — Settings 기본값(비즈니스 상수, env 미노출)."""
    return settings.sop_group_depth


def build_group_key(number: str) -> str | None:
    """번호 → 묶음 열쇠: 앞 GROUP_DEPTH 마디, 끝 점은 뗀다("7.4.1.2" → "7.4.1", "7." → "7"). 숫자 번호가 아니면 None.

    정답표 단계 번호(N13)도 이 함수로 묶음을 찾는다 — 묶음 열쇠의 꼴은 여기 하나다(G15).
    """
    stripped = number.strip()
    if not (_MULTI_PART_NUMBER.fullmatch(stripped) or _ONE_PART_NUMBER.fullmatch(stripped)):
        return None
    return ".".join(stripped.rstrip(".").split(".")[: get_group_depth()])


class OpenerLine(Protocol):
    kind: str
    text: str
    number: str | None


def find_opener(line: OpenerLine) -> str | None:
    """줄이 여는 묶음 열쇠 — 없으면 None.

    - 번호 칸 값이 마디 둘 이상인 숫자 번호면 연다(출처 auto · typed · cell · pair를 가리지 않는다).
    - 제목 줄(띠 표 제목 포함)은 한 마디 숫자 번호("7" · "7.")도 연다.
    - 표 칸 글 전체가 마디 둘 이상인 숫자인 줄("7.2.1"만 든 칸)은 번호 칸이 비어도 연다 — v1은 "번호뿐인 단위는 글"로 두어
      이런 칸에 번호가 없다(인계 01-evidence §11.2, 규칙 F).
    - 글머리표 · 지역 목록 번호 · 짧은 칸 라벨("A-1")은 숫자 번호 꼴이 아니라 열지 않는다.
    """
    number = (line.number or "").strip()
    if _MULTI_PART_NUMBER.fullmatch(number) or (line.kind == HEADING_KIND and _ONE_PART_NUMBER.fullmatch(number)):
        return build_group_key(number)
    if not number and line.kind == CELL_KIND and _MULTI_PART_NUMBER.fullmatch(line.text.strip()):
        return build_group_key(line.text)
    return None


@dataclass(frozen=True)
class KeyLine:
    """묶음 열쇠 셈이 읽는 줄 하나(문서 차례) — key_start · key_pin은 사람 손질(N16-R1), 없으면 None."""

    opener: str | None
    outside: bool = False  # 잡음 줄 · 머리말 · 꼬리말 · 각주 · 미주 줄(is_outside_flow) — 묶음에 들지 않는다
    key_start: str | None = None  # "" = 여기서 묶음을 열지 않음, 글 = 이 열쇠로 묶음을 엶(다음 번호까지 이어받는다)
    key_pin: str | None = None  # 이 줄만 이 묶음에 — 뒤로 번지지 않는다


def derive_group_keys(lines: Sequence[KeyLine]) -> list[str | None]:
    """줄마다 묶음 열쇠 — 문서 차례 한 줄기로 센다. 흐름 밖 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주)은 None(묶음에 들지 않고 줄기도 바꾸지 않는다).

    흐름 열쇠: 줄의 key_start가 있으면 그것(""이면 앞 열쇠), 없으면 opener, 그것도 없으면 바로 앞 줄의 열쇠. 첫 여는 번호
    앞은 "(front)"다. 그다음 key_pin이 있는 줄만 그 값으로 바꾼다. 같은 열쇠는 문서 어디에서 나오든 한 묶음이다(#2 없음).
    """
    keys: list[str | None] = []
    flow = FRONT_KEY
    for line in lines:
        if line.outside:
            keys.append(None)
            continue
        opened = line.key_start if line.key_start is not None else line.opener
        if opened:
            flow = opened
        keys.append(line.key_pin or flow)
    return keys


def list_group_order(keys: Iterable[str | None]) -> list[str]:
    """묶음 차례 — 열쇠가 처음 나온 자리 순서."""
    return list(dict.fromkeys(key for key in keys if key is not None))


# --- 차례 튐 ⚠ (N16-R3) ---


@dataclass(frozen=True)
class Break:
    """차례가 튄 자리 하나 — 두 줄을 다 든다(문서 차례 목록 번호)."""

    prev_index: int  # 바로 앞에 같은 언어로 숫자 열쇠를 연 줄
    index: int  # 그보다 작은 새 숫자 열쇠를 연 줄(⚠가 붙는 줄)


class BreakLine(Protocol):
    lang: str


def read_key_value(key: str) -> tuple[int, ...] | None:
    """숫자 열쇠의 크기("7.2.1" → (7, 2, 1)) — 숫자 꼴이 아니면("(front)" · "Appendix 1") None."""
    parts = key.split(".")
    if not all(part.isascii() and part.isdigit() for part in parts):
        return None
    return tuple(int(part) for part in parts)


def find_order_breaks(lines: Sequence[BreakLine], keys: Sequence[str | None]) -> list[Break]:
    """차례 튐 — 흐름에서 새로 열린 숫자 열쇠가 언어와 상관없이 바로 앞에 열린 숫자 열쇠보다 작고 그 문서에서 처음 나온 열쇠인 자리.

    keys는 줄마다의 묶음 열쇠(derive_group_keys, 흐름 밖 줄은 None)다. 묶기는 바꾸지 않고 짚기만 한다 — 표지 표의 버전 칸 ·
    사양표의 값 칸 · 부록에서 다시 매긴 번호가 여기에 걸리고, 사람이 N16 도구로 바로잡는다. 이미 나온 열쇠가 다시 열리는 것(한/영
    반쪽의 둘째 반쪽)은 튐이 아니다. 사람이 열쇠를 정한 줄(key_start · key_pin)과 사람이 끈 줄(break_dismissed)은 짚지 않는다 —
    그 줄도 "앞에 열린 열쇠"로는 센다.
    """
    seen: set[str] = set()
    last: tuple[tuple[int, ...], int] | None = None  # (앞에 열린 숫자 열쇠의 크기, 그 줄) — 언어와 상관없이 하나(사용자 2026-12-04)
    breaks: list[Break] = []
    previous: str | None = None
    for index, (line, key) in enumerate(zip(lines, keys, strict=True)):
        if key is None or key == previous:
            continue
        previous = key
        value = read_key_value(key)
        if value is None:
            continue
        is_settled = (
            getattr(line, "key_start", None) is not None or getattr(line, "key_pin", None) is not None
            or bool(getattr(line, "break_dismissed", False))
        )
        if key not in seen and last is not None and value < last[0] and not is_settled:
            breaks.append(Break(prev_index=last[1], index=index))
        seen.add(key)
        last = (value, index)
    return breaks


class VisibleLine(Protocol):
    kind: str
    lang: str
    is_noise: bool


L = TypeVar("L", bound=VisibleLine)


def find_fallback_lang(langs: Iterable[str], output_lang: str) -> str | None:
    """출력 언어 줄이 하나도 없고 다른 언어 줄이 있으면 그 다른 언어 — 묶음 하나(N3-R5)와 문서 하나(N2-R8 경고)가 같은 조건을 쓴다."""
    present = set(langs)
    other = OTHER_LANG[output_lang]
    return other if output_lang not in present and other in present else None


def pick_visible_lines(lines: Sequence[L], output_lang: str) -> list[tuple[L, bool]]:
    """묶음 하나의 보이는 줄과 lang_fallback — 출력 언어 줄과 neutral 줄. 잡음 줄과 표 자리 줄은 늘 뺀다.

    묶음 안에 출력 언어 줄이 없고 다른 언어 줄만 있으면 그 묶음은 다른 언어 줄을 보이고 lang_fallback이 참이다. 문서에 출력 언어
    줄이 하나도 없으면 모든 묶음이 그렇다(N2-R8 경고와 같은 조건, find_fallback_lang).
    """
    kept = [line for line in lines if not line.is_noise and line.kind not in UNSHOWN_KINDS]
    fallback = find_fallback_lang((line.lang for line in kept), output_lang)
    shown = fallback or output_lang
    return [(line, fallback is not None and line.lang != NEUTRAL) for line in kept if line.lang in (shown, NEUTRAL)]


def read_hide_scope(visible: Sequence[tuple[L, bool]], output_lang: str) -> tuple[int, list[L]]:
    """묶음 하나에서 줄 숨기기(Hide line)가 세는 것 — (보이는 출력 언어 줄 수, 숨길 수 있는 보이는 줄). visible은 그 묶음의
    pick_visible_lines 결과다 — 다른 언어로 대신 보인 줄(lang_fallback)은 출력 언어 줄로 세지 않아 출력 언어 줄이 없는 묶음은 숨기기가
    꺼진다(1차 D6). 판정은 To-be와 같은 `line_hide.can_hide_lines`(단위 = 번호 묶음, 매핑 대상) — `/asis` 줄의 can_hide와 손질 lang 검사가
    이 함수 하나로 센다. 머리 글 줄(heading_line_id)도 묶음의 보이는 줄로 센다(그 글은 묶음 행에 보인다)."""
    count = sum(1 for line, fallback in visible if not fallback and line.lang == output_lang)
    return count, [line for line, _ in visible if line.kind in LANG_KINDS]


class ContentLine(Protocol):
    kind: str
    text: str
    is_noise: bool


def is_content_line(line: ContentLine) -> bool:
    """내용 줄인가 — 글이 있는 제목 · 문장 · 칸 줄. 그림 · 캡션 · 잡음 · 표 자리 줄은 아니다(n_content_lines · Excel)."""
    return not line.is_noise and line.kind in CONTENT_KINDS and has_visible_char(line.text)


class GroupLine(Protocol):
    """묶음 짜기가 읽는 줄 — 새 줄 초안(asis_lines.AsisLineDraft)과 저장된 줄(models.AsisLine)이 함께 맞춘다."""

    kind: str
    part: str
    lang: str
    text: str
    number: str | None
    is_noise: bool
    opener: str | None


@dataclass(frozen=True)
class GroupPlan:
    key: str
    order_index: int
    line_indices: list[int]  # 이 묶음에 든 줄(문서 차례 목록 번호)
    heading_index: int | None  # 묶음 첫 줄이 제목이거나 번호 줄이면 그 줄
    n_content_lines: int


class FlowLine(Protocol):
    part: str
    is_noise: bool


def is_outside_flow(line: FlowLine) -> bool:
    """묶음 줄기 밖의 줄인가 — 잡음 줄(목차 · 앞부분 · 개정 이력)과 머리말 · 꼬리말 · 각주 · 미주(OUTSIDE_FLOW_PARTS).
    보기에서도 기본으로 빠지고, 문서 경고(no_output_language_lines)의 언어도 이 줄은 세지 않는다."""
    return line.is_noise or line.part in OUTSIDE_FLOW_PARTS


def list_line_keys(lines: Sequence[GroupLine], *, without_pins: bool = False) -> list[str | None]:
    """줄마다 묶음 열쇠(흐름 밖 줄은 None) — 저장된 줄 · 새 줄 초안에서 derive_group_keys의 입력을 짓는 한 자리.

    사람 손질 열(key_start · key_pin)은 저장된 줄에만 있다 — 새 줄 초안에는 없어 None으로 읽는다. without_pins면 key_pin을 빼고 센
    흐름 열쇠다(문단 Excel 되받기가 Group 칸과 견준다).
    """
    return derive_group_keys([
        KeyLine(
            opener=line.opener, outside=is_outside_flow(line), key_start=getattr(line, "key_start", None),
            key_pin=None if without_pins else getattr(line, "key_pin", None),
        )
        for line in lines
    ])


def plan_groups(lines: Sequence[GroupLine], output_lang: str) -> list[GroupPlan]:
    """문서 차례 줄 → 묶음들(처음 나온 차례). 흐름 밖 줄(is_outside_flow)은 어느 묶음에도 들지 않는다."""
    keys = list_line_keys(lines)
    members: dict[str, list[int]] = {}
    for index, key in enumerate(keys):
        if key is not None:
            members.setdefault(key, []).append(index)
    plans = []
    for order_index, key in enumerate(list_group_order(keys)):
        indices = members[key]
        first = lines[indices[0]]
        visible = pick_visible_lines([lines[index] for index in indices], output_lang)
        plans.append(GroupPlan(
            key=key, order_index=order_index, line_indices=indices,
            heading_index=indices[0] if first.kind == HEADING_KIND or first.number else None,
            n_content_lines=sum(1 for line, _ in visible if is_content_line(line)),
        ))
    return plans
