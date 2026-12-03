"""바뀌지 않음 판정과 섹션 안 줄 맞추기 — DB를 모르는 순수 함수이고, "바뀌지 않음" 판정은 여기 `judge_unchanged` 하나다(G15).

견줄 글은 `identity_text.normalize_identity` 하나로 만든다(둘째 정규화를 두지 않는다). 언어는 As-is 줄마다 그 줄의 언어로 견주고(대체 언어로
보인 As-is는 같은 언어 To-be와), 글자만 neutral인 As-is 줄은 그 묶음의 첫 언어 줄을 따른다. 판정은 읽을 때 계산하고 저장하지 않는다(G9) —
저장하는 것은 사람이 뒤집은 값(`unchanged_override`)과 사람이 쓴 글(`change_summary`)뿐이다.

줄 맞추기(`align_lines`)는 옛 `children_plan.pair_children`의 닻과 "언어끼리만 맺는다"를 옮긴 것이다 — 번호 끝 마디 단계는 쓰지 않는다
(섹션 안 줄 번호는 다시 매겨지는 일이 흔해 닻으로 믿기 어렵다).
"""

from bisect import bisect_left
from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass
from functools import cached_property
from typing import Protocol

from app.sop.identity_text import fold_blanks, is_identity_too_weak, normalize_identity, normalize_stop_phrase
from app.sop.segment import NEUTRAL

STATE_SAME, STATE_CHANGED, STATE_EMPTY = "same", "changed", "empty"
OVERRIDE_CHANGED, OVERRIDE_UNCHANGED = "changed", "unchanged"  # constants.UNCHANGED_OVERRIDES
BASIS_SAME, BASIS_CONTAINED, BASIS_ORDER, BASIS_NONE = "same", "contained", "order", "none"
BASIS_WEAK = "weak"  # 약한 글이라 셈에서 뺀 As-is 줄(Judgement.bases에만)
# 경계 관대 맞추기의 하한(글자 수, 사용자 결정 12-03 [D]) — 이보다 짧은 정규화 글("Purpose")은 이은 To-be 글 어디에나 들어 있어 같음이 되기 쉽다
CONTAINED_MIN_CHARS = 15
# 셈에서 빼는 짧은 문구 — 옛 금지 문구 표는 걷었다. 이 셋은 어차피 약한 글(IDENTITY_MIN_CHARS 아래)이지만 뜻을 적어 둔다 [B]
WEAK_PHRASES = frozenset(normalize_stop_phrase(text) for text in ("Note", "N/A", "-"))
_USED = "\x00"  # 이은 To-be 글에서 이미 쓴 자리 — 저장 글에는 NUL이 없어(segment.has_unstorable_char) 어느 정규화 글과도 맞지 않는다


def build_compare_text(text: str) -> str:
    """견줄 글 — 지금은 줄 글 그대로. 아이콘 모듈(N06, N6-R8)이 글 속 그림 자리에 아이콘 이름 토큰을 끼우게 이 자리를 바꾼다."""
    return text


@dataclass(frozen=True)
class CompareLine:
    """견줄 줄 하나 — As-is는 줄 id, To-be는 줄 id(마디 제목이면 None)와 마디. key는 견줄 정규화 글이고 처음 읽을 때 한 번 만든다
    (최악 묶음에서 견주지 않는 언어 · 마디의 줄까지 정규화하지 않게)."""

    id: int | None
    lang: str
    text: str
    number_len: int = 0
    node_id: int | None = None

    @cached_property
    def key(self) -> str:
        """견줄 글 — normalize_identity(build_compare_text(text), number_len)."""
        return normalize_identity(build_compare_text(self.text), self.number_len)

    @cached_property
    def closes_with_period(self) -> bool:
        """원문 끝에 마침표가 있었나 — 정규화가 뗀 끝 마침표를 이은 글에서만 되살린다."""
        return fold_blanks(build_compare_text(self.text)).endswith(".") and self.key != "" and not self.key.endswith(".")


def make_compare_line(
    line_id: int | None, lang: str, text: str, number_len: int = 0, *, node_id: int | None = None
) -> CompareLine:
    """줄 하나를 견줄 꼴로."""
    return CompareLine(id=line_id, lang=lang, text=text, number_len=number_len, node_id=node_id)


@dataclass(frozen=True)
class Judgement:
    state: str  # same | changed | empty
    matched: int
    total: int
    bases: tuple[str | None, ...]  # As-is 줄마다 same · contained · weak · None(못 맺음)


def is_weak_line(line: CompareLine) -> bool:
    """셈에서 빼는 약한 As-is 줄 — 정규화 글이 너무 짧거나 글자가 없거나 WEAK_PHRASES다(identity_text.is_identity_too_weak)."""
    return is_identity_too_weak(line.key, WEAK_PHRASES)


def _pick_langs(asis_lines: Sequence[CompareLine]) -> list[str]:
    """As-is 줄마다 견줄 언어 — 제 언어, neutral이면 바로 앞(없으면 뒤) 언어 줄의 언어. 모두 neutral이면 neutral(아무 언어와도 견준다)."""
    langs: list[str] = []
    last: str | None = None
    for line in asis_lines:
        if line.lang != NEUTRAL:
            last = line.lang
        langs.append(line.lang if line.lang != NEUTRAL else (last or ""))
    first = next((lang for lang in langs if lang), NEUTRAL)
    return [lang or first for lang in langs]


def _join_free_text(tobe_lines: Sequence[CompareLine], used: Sequence[bool], lang: str) -> str:
    """그 언어 To-be 줄을 문서 차례로 이은 정규화 글 — 이미 맺은 줄은 _USED 한 칸으로 끊는다(그 줄을 건너 이어 붙지 않게)."""
    pieces = [
        _USED if used[index] else line.key + ("." if line.closes_with_period else "")
        for index, line in enumerate(tobe_lines)
        if lang == NEUTRAL or line.lang == lang
    ]
    return " ".join(pieces)


def judge_unchanged(asis_lines: Sequence[CompareLine], tobe_lines: Sequence[CompareLine]) -> Judgement:
    """바뀌지 않음 판정(N10-R2) — 이 판정은 이 함수 하나다(G15).

    약한 As-is 줄은 셈에서 뺀다. As-is 줄을 차례대로 보며 아직 쓰지 않은 같은 언어 To-be 줄 가운데 같은 글의 가장 앞 것과 맺는다(한 To-be
    줄은 한 번만). 못 맺은 줄은 경계 관대 맞추기로 한 번 더 본다 — 남은 To-be 줄을 문서 차례로 이은 정규화 글 안에 그 줄의 정규화 글이
    통째로 들어 있으면 맺은 것으로 센다(문단을 나누거나 합쳐 경계만 달라진 글). CONTAINED_MIN_CHARS보다 짧은 글은 이 길을 쓰지 않고,
    한 글자 범위를 두 줄이 겹쳐 쓰지 않는다. To-be에 더 있는 줄은 따지지 않는다(To-be 쪽의 새 내용이지 이 As-is의 바뀜이 아니다).
    """
    langs = _pick_langs(asis_lines)
    wanted = set(langs)
    queues: dict[str, dict[str, deque[int]]] = {}  # 글 → 언어 → 그 글인 To-be 줄(문서 차례) — As-is에 없는 언어의 줄은 보지 않는다
    for index, line in enumerate(tobe_lines):
        if (NEUTRAL in wanted or line.lang in wanted) and line.key:
            queues.setdefault(line.key, {}).setdefault(line.lang, deque()).append(index)
    used = [False] * len(tobe_lines)
    bases: list[str | None] = [None] * len(asis_lines)
    total = matched = 0
    for at, line in enumerate(asis_lines):
        if is_weak_line(line):
            bases[at] = BASIS_WEAK
            continue
        total += 1
        found = _take_same(queues, used, langs[at], line.key)
        if found is not None:
            used[found] = True
            bases[at] = BASIS_SAME
            matched += 1
    joined: dict[str, str] = {}
    for at, line in enumerate(asis_lines):
        if bases[at] is not None or len(line.key) < CONTAINED_MIN_CHARS:
            continue
        lang = langs[at]
        text = joined.get(lang)
        if text is None:
            text = joined[lang] = _join_free_text(tobe_lines, used, lang)
        start = text.find(line.key)
        if start < 0:
            continue
        joined[lang] = text[:start] + _USED * len(line.key) + text[start + len(line.key):]
        bases[at] = BASIS_CONTAINED
        matched += 1
    state = STATE_EMPTY if total == 0 else STATE_SAME if matched == total else STATE_CHANGED
    return Judgement(state=state, matched=matched, total=total, bases=tuple(bases))


def _take_same(queues: dict[str, dict[str, deque[int]]], used: Sequence[bool], lang: str, key: str) -> int | None:
    """아직 쓰지 않은 같은 글 To-be 줄 가운데 가장 앞 것(neutral이면 언어를 가리지 않는다)."""
    by_lang = queues.get(key, {})
    candidates = list(by_lang.values()) if lang == NEUTRAL else [by_lang[lang]] if lang in by_lang else []
    best: deque[int] | None = None
    for queue in candidates:
        while queue and used[queue[0]]:
            queue.popleft()
        if queue and (best is None or queue[0] < best[0]):
            best = queue
    return best.popleft() if best is not None else None


class OverrideRow(Protocol):
    @property
    def unchanged_override(self) -> str | None: ...


def read_effective_state(row: OverrideRow, judgement: Judgement) -> str:
    """실효 상태 — 사람이 뒤집은 값이 있으면 그것, 없으면 기계 판정(empty는 same으로 본다 [D]). same | changed."""
    if row.unchanged_override == OVERRIDE_CHANGED:
        return STATE_CHANGED
    if row.unchanged_override == OVERRIDE_UNCHANGED:
        return STATE_SAME
    return STATE_CHANGED if judgement.state == STATE_CHANGED else STATE_SAME


# --- 줄 맞추기 ---


@dataclass(frozen=True)
class Pair:
    """맺은 쌍 하나 — 자리는 입력 목록의 차례(0부터), 한쪽이 None이면 짝 없음. basis: same(닻) · order(닻 사이 차례) · none."""

    asis_index: int | None
    tobe_index: int | None
    basis: str


def _find_anchors(asis: Sequence[int], tobe: Sequence[int], asis_lines: Sequence[CompareLine], tobe_lines: Sequence[CompareLine]) -> list[tuple[int, int]]:
    """같은 글 쌍 가운데 두 쪽 차례가 모두 늘어나는 가장 긴 줄(LIS) — 자리는 asis · tobe 목록 안의 차례.

    뒤에서부터 센다(As-is를 뒤에서, 같은 줄의 To-be 후보는 앞에서) — 길이가 같은 줄이 여럿이면 앞쪽 As-is 줄을 닻으로 잡는다.
    """
    positions: dict[str, list[int]] = {}
    for at, index in enumerate(tobe):
        if tobe_lines[index].key:
            positions.setdefault(tobe_lines[index].key, []).append(at)
    tails: list[int] = []  # 길이 k+1 줄의 끝 값(-To-be 자리) 가운데 가장 작은 것
    tail_nodes: list[int] = []
    nodes: list[tuple[int, int, int]] = []  # (As-is 자리, To-be 자리, 앞 마디)
    for a_at in range(len(asis) - 1, -1, -1):
        for t_at in positions.get(asis_lines[asis[a_at]].key, ()):
            value = -t_at
            slot = bisect_left(tails, value)
            nodes.append((a_at, t_at, tail_nodes[slot - 1] if slot > 0 else -1))
            if slot == len(tails):
                tails.append(value)
                tail_nodes.append(len(nodes) - 1)
            else:
                tails[slot] = value
                tail_nodes[slot] = len(nodes) - 1
    anchors: list[tuple[int, int]] = []
    cursor = tail_nodes[-1] if tail_nodes else -1
    while cursor >= 0:
        a_at, t_at, cursor = nodes[cursor]
        anchors.append((a_at, t_at))
    return anchors  # 마지막에 넣은 마디부터 거슬러 오르면 As-is 차례가 늘어난다


def _align_one_lang(asis: Sequence[int], tobe: Sequence[int], asis_lines: Sequence[CompareLine], tobe_lines: Sequence[CompareLine]) -> list[Pair]:
    pairs: list[Pair] = []
    a_from = t_from = 0
    for a_at, t_at in [*_find_anchors(asis, tobe, asis_lines, tobe_lines), (len(asis), len(tobe))]:
        gap_a, gap_t = asis[a_from:a_at], tobe[t_from:t_at]
        shared = min(len(gap_a), len(gap_t))
        pairs += [Pair(gap_a[k], gap_t[k], BASIS_ORDER) for k in range(shared)]
        pairs += [Pair(index, None, BASIS_NONE) for index in gap_a[shared:]]
        pairs += [Pair(None, index, BASIS_NONE) for index in gap_t[shared:]]
        if a_at < len(asis):
            pairs.append(Pair(asis[a_at], tobe[t_at], BASIS_SAME))
        a_from, t_from = a_at + 1, t_at + 1
    return pairs


def align_lines(asis_lines: Sequence[CompareLine], tobe_lines: Sequence[CompareLine]) -> list[Pair]:
    """섹션 안 줄 맞추기(N10-R3) — 비교 보기와 2단계(N15)가 쓴다. 언어끼리만 맺는다.

    ① 닻: 같은 글로 맺은 쌍 가운데 두 쪽 차례가 모두 늘어나는 가장 긴 줄(LIS). ② 차례: 닻 사이 구간에 남은 As-is 줄과 To-be 줄을 앞에서부터
    하나씩 맺고, 남는 쪽은 짝 없음. 유사도 하한은 두지 않는다. 쌍은 보일 차례다 — 언어마다(As-is에 처음 나온 차례), 구간마다 차례 쌍 ·
    남은 As-is · 남은 To-be · 닻. As-is에 없는 언어의 To-be 줄은 싣지 않는다.
    """
    langs = _pick_langs(asis_lines)
    pairs: list[Pair] = []
    for lang in dict.fromkeys(langs):
        asis = [index for index, line_lang in enumerate(langs) if line_lang == lang]
        tobe = [index for index, line in enumerate(tobe_lines) if lang == NEUTRAL or line.lang == lang]
        pairs += _align_one_lang(asis, tobe, asis_lines, tobe_lines)
    return pairs
