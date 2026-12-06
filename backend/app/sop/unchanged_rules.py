"""바뀌지 않음 판정과 섹션 안 줄 맞추기 — DB를 모르는 순수 함수이고, "바뀌지 않음" 판정은 여기 `judge_unchanged` 하나다(G15).

견줄 글은 `identity_text.normalize_identity` 하나로 만든다(둘째 정규화를 두지 않는다). 언어는 As-is 줄마다 그 줄의 언어로 견주고(대체 언어로
보인 As-is는 같은 언어 To-be와), 글자만 neutral인 As-is 줄은 그 묶음의 첫 언어 줄을 따른다. 판정은 읽을 때 계산하고 저장하지 않는다(G9) —
저장하는 것은 사람이 뒤집은 값(`unchanged_override`)뿐이다. Change summary는 기계가 읽을 때 계산한다(`change_summary.build_change_segments`,
사용자 결정 2026-12-06 — 사람이 쓰던 `mappings.change_summary`는 더 읽지 않는다).

줄 맞추기(`align_lines`)는 옛 `children_plan.pair_children`의 닻과 "언어끼리만 맺는다"를 옮긴 것이다 — 번호 끝 마디 단계는 쓰지 않는다
(섹션 안 줄 번호는 다시 매겨지는 일이 흔해 닻으로 믿기 어렵다).
"""

from bisect import bisect_left, insort
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from functools import cached_property
from typing import Protocol

from app.sop.icon_rules import build_compare_text, name_tokens
from app.sop.identity_text import fold_blanks, is_identity_too_weak, normalize_identity, normalize_stop_phrase
from app.sop.numbering import get_content_start
from app.sop.segment import NEUTRAL

STATE_SAME, STATE_CHANGED, STATE_EMPTY = "same", "changed", "empty"
OVERRIDE_CHANGED, OVERRIDE_UNCHANGED = "changed", "unchanged"  # constants.UNCHANGED_OVERRIDES
BASIS_SAME, BASIS_CONTAINED, BASIS_ORDER, BASIS_NONE = "same", "contained", "order", "none"
BASIS_WEAK = "weak"  # 약한 글이라 셈에서 뺀 As-is 줄(Judgement.bases에만)
# 경계 관대 맞추기의 하한(글자 수, 사용자 결정 12-03 [D]) — 이보다 짧은 정규화 글("Purpose")은 이은 To-be 글 어디에나 들어 있어 같음이 되기 쉽다
CONTAINED_MIN_CHARS = 15
# 셈에서 빼는 짧은 문구 — 옛 금지 문구 표는 걷었다. 이 셋은 어차피 약한 글(IDENTITY_MIN_CHARS 아래)이지만 뜻을 적어 둔다 [B]
WEAK_PHRASES = frozenset(normalize_stop_phrase(text) for text in ("Note", "N/A", "-"))


@dataclass(frozen=True)
class _TokenLine:
    text: str
    icon_tokens: Sequence[Mapping[str, object]]


@dataclass(frozen=True)
class CompareLine:
    """견줄 줄 하나 — As-is는 줄 id, To-be는 줄 id(마디 제목이면 None)와 마디. key는 견줄 정규화 글이고 처음 읽을 때 한 번 만든다
    (최악 묶음에서 견주지 않는 언어 · 마디의 줄까지 정규화하지 않게)."""

    id: int | None
    lang: str
    text: str
    number_len: int = 0
    node_id: int | None = None
    compare: str | None = None  # 아이콘 토큰이 든 줄의 견줄 글(icon_rules.build_compare_text) — 없으면 text 그대로
    # 이름을 실은 아이콘 토큰 {at, md5, name} — 비교 보기가 견준 글과 같은 칩을 그리게(판정에는 compare만 쓴다)
    icon_tokens: tuple[Mapping[str, object], ...] = field(default=(), compare=False)

    @property
    def compare_text(self) -> str:
        return self.text if self.compare is None else self.compare

    @cached_property
    def key(self) -> str:
        """견줄 글 — normalize_identity(build_compare_text(line, names), number_len)."""
        return normalize_identity(self.compare_text, self.number_len)

    @cached_property
    def closes_with_period(self) -> bool:
        """원문 끝에 마침표가 있었나 — 정규화가 뗀 끝 마침표를 이은 글에서만 되살린다."""
        return fold_blanks(self.compare_text).endswith(".") and self.key != "" and not self.key.endswith(".")


def make_compare_line(
    line_id: int | None, lang: str, text: str, number_len: int = 0, *, node_id: int | None = None,
    icon_tokens: Sequence[Mapping[str, object]] = (), names: Mapping[str, str] | None = None,
) -> CompareLine:
    """줄 하나를 견줄 꼴로 — 아이콘 토큰은 이름째(없으면 MD5로) 글에 끼워 견준다(N6-R8). 번호 범위 앞 토큰은 번호 뒤에 둔다."""
    if not icon_tokens:
        return CompareLine(id=line_id, lang=lang, text=text, number_len=number_len, node_id=node_id)
    start = get_content_start(text, number_len)
    compare = build_compare_text(_TokenLine(text, icon_tokens), names or {}, start=start)
    return CompareLine(
        id=line_id, lang=lang, text=text, number_len=number_len, node_id=node_id, compare=compare,
        icon_tokens=tuple(name_tokens(icon_tokens, names or {})),
    )


@dataclass(frozen=True)
class Judgement:
    state: str  # same | changed | empty
    matched: int
    total: int
    bases: tuple[str | None, ...]  # As-is 줄마다 same · contained · weak · None(못 맺음)
    partners: tuple[int | None, ...] = ()  # As-is 줄마다 같은 글로 맺은 To-be 줄의 자리(same일 때만) — 비교 보기가 판정과 같은 쌍을 보이게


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


class TobeIndex:
    """한 대상 마디의 To-be 줄을 견줄 꼴로 한 번 짜 둔 것 — 언어마다 글 → 자리(문서 차례)와 이은 정규화 글 · 줄마다의 글자 범위.

    같은 마디로 간 매핑 행이 많아도(최악 묶음 1,300행이 한 Chapter로) 행마다 다시 짜지 않는다 — 행마다 바뀌는 것(쓴 줄 · 차지한 범위)은
    judge_unchanged 안에서 따로 든다. 처음 묻는 언어만 짠다.
    """

    def __init__(self, lines: Sequence[CompareLine]) -> None:
        self.lines = lines
        self._positions: dict[str, dict[str, tuple[int, ...]]] = {}
        self._joined: dict[str, tuple[str, dict[int, tuple[int, int]]]] = {}

    def _pick(self, lang: str) -> list[int]:
        return [index for index, line in enumerate(self.lines) if lang == NEUTRAL or line.lang == lang]

    def get_positions(self, lang: str) -> dict[str, tuple[int, ...]]:
        found = self._positions.get(lang)
        if found is None:
            gathered: dict[str, list[int]] = {}
            for index in self._pick(lang):
                if self.lines[index].key:
                    gathered.setdefault(self.lines[index].key, []).append(index)
            found = self._positions[lang] = {key: tuple(indexes) for key, indexes in gathered.items()}
        return found

    def get_joined(self, lang: str) -> tuple[str, dict[int, tuple[int, int]]]:
        """그 언어 줄을 문서 차례로 빈칸 하나로 이은 정규화 글과 줄마다의 범위 — 정규화가 뗀 끝 마침표는 되살린다(나뉜 문단의 이음매)."""
        found = self._joined.get(lang)
        if found is None:
            pieces: list[str] = []
            spans: dict[int, tuple[int, int]] = {}
            cursor = 0
            for index in self._pick(lang):
                line = self.lines[index]
                if not line.key:
                    continue
                piece = line.key + ("." if line.closes_with_period else "")
                if pieces:
                    cursor += 1
                spans[index] = (cursor, cursor + len(piece))
                pieces.append(piece)
                cursor += len(piece)
            found = self._joined[lang] = (" ".join(pieces), spans)
        return found


def _is_word_edge(text: str, start: int, end: int) -> bool:
    """이은 글 안의 자리가 낱말 경계인가 — 앞은 글 처음이나 빈칸, 뒤는 글 끝이나 빈칸 · 문장부호("log"가 "logbook" 안에서 맺히지 않게)."""
    return (start == 0 or text[start - 1] == " ") and (end == len(text) or not text[end].isalnum())


def _overlaps(claimed: list[tuple[int, int]], start: int, end: int) -> bool:
    """차지한 범위(시작 차례로 겹치지 않음)와 겹치는가."""
    at = bisect_left(claimed, (start, start))
    return (at > 0 and claimed[at - 1][1] > start) or (at < len(claimed) and claimed[at][0] < end)


def _find_contained(text: str, key: str, claimed: list[tuple[int, int]]) -> tuple[int, int] | None:
    """이은 글에서 key가 낱말 경계로 통째로 든 첫 자리 가운데 아직 차지하지 않은 것."""
    start = text.find(key)
    while start >= 0:
        end = start + len(key)
        if _is_word_edge(text, start, end) and not _overlaps(claimed, start, end):
            return start, end
        start = text.find(key, start + 1)
    return None


def judge_unchanged(asis_lines: Sequence[CompareLine], tobe: Sequence[CompareLine] | TobeIndex) -> Judgement:
    """바뀌지 않음 판정(N10-R2) — 이 판정은 이 함수 하나다(G15). tobe는 줄 목록이나 미리 짠 TobeIndex(같은 마디로 간 행이 많을 때).

    약한 As-is 줄은 셈에서 뺀다. As-is 줄을 차례대로 보며 아직 쓰지 않은 같은 언어 To-be 줄 가운데 같은 글의 가장 앞 것과 맺는다(한 To-be
    줄은 한 번만). 못 맺은 줄은 경계 관대 맞추기로 한 번 더 본다 — To-be 줄을 문서 차례로 이은 정규화 글 안에 그 줄의 정규화 글이 낱말
    경계로 통째로 들어 있으면 맺은 것으로 센다(문단을 나누거나 합쳐 경계만 달라진 글). CONTAINED_MIN_CHARS보다 짧은 글은 이 길을 쓰지
    않고, 이미 같은 글로 맺은 줄의 범위와 다른 줄이 차지한 범위에는 겹쳐 맺지 않는다. To-be에 더 있는 줄은 따지지 않는다(To-be 쪽의 새
    내용이지 이 As-is의 바뀜이 아니다).
    """
    index = tobe if isinstance(tobe, TobeIndex) else TobeIndex(tobe)
    langs = _pick_langs(asis_lines)
    used: set[int] = set()
    cursors: dict[tuple[str, str], int] = {}
    bases: list[str | None] = [None] * len(asis_lines)
    partners: list[int | None] = [None] * len(asis_lines)
    all_langs = tuple(dict.fromkeys(line.lang for line in index.lines))
    total = matched = 0
    for at, line in enumerate(asis_lines):
        if is_weak_line(line):
            bases[at] = BASIS_WEAK
            continue
        total += 1
        found = _take_same(index, used, cursors, all_langs if langs[at] == NEUTRAL else (langs[at],), line.key)
        if found is not None:
            used.add(found)
            bases[at], partners[at] = BASIS_SAME, found
            matched += 1
    claimed: dict[str, list[tuple[int, int]]] = {}
    for at, line in enumerate(asis_lines):
        if bases[at] is not None or len(line.key) < CONTAINED_MIN_CHARS:
            continue
        text, spans = index.get_joined(langs[at])
        taken = claimed.get(langs[at])
        if taken is None:
            taken = claimed[langs[at]] = sorted(spans[used_at] for used_at in used if used_at in spans)
        hit = _find_contained(text, line.key, taken)
        if hit is None:
            continue
        insort(taken, hit)
        bases[at] = BASIS_CONTAINED
        matched += 1
    state = STATE_EMPTY if total == 0 else STATE_SAME if matched == total else STATE_CHANGED
    return Judgement(state=state, matched=matched, total=total, bases=tuple(bases), partners=tuple(partners))


def _take_same(
    index: TobeIndex, used: set[int], cursors: dict[tuple[str, str], int], langs: Sequence[str], key: str
) -> int | None:
    """아직 쓰지 않은 같은 글 To-be 줄 가운데 가장 앞 것 — 언어마다 자리 목록을 앞에서부터 넘겨 간다(행마다 목록을 복사하지 않는다)."""
    best: int | None = None
    for lang in langs:
        positions = index.get_positions(lang).get(key, ())
        cursor = cursors.get((lang, key), 0)
        while cursor < len(positions) and positions[cursor] in used:
            cursor += 1
        cursors[(lang, key)] = cursor
        if cursor < len(positions) and (best is None or positions[cursor] < best):
            best = positions[cursor]
    return best


class OverrideRow(Protocol):
    @property
    def unchanged_override(self) -> str | None: ...


def read_effective_state(row: OverrideRow, judgement: Judgement) -> str:
    """실효 상태 — 사람이 뒤집은 값이 있으면 그것, 없으면 기계 판정(empty는 same으로 본다 [D]). same | changed.
    옛 사람 Change summary 글은 보지 않는다(사용자 결정 2026-12-06 — Change summary는 기계가 계산한다)."""
    if row.unchanged_override == OVERRIDE_CHANGED:
        return STATE_CHANGED
    if row.unchanged_override == OVERRIDE_UNCHANGED:
        return STATE_SAME
    return STATE_CHANGED if judgement.state == STATE_CHANGED else STATE_SAME


def is_changed_without_justification(effective_state: str | None, justification: str) -> bool:
    """바뀐 행인데 사람 Justification이 빈 행인가(N10 남은 일 `changedNoJustification` · 거름 "사유 없음" · 칩 "No justification") —
    이 판정은 이 함수 하나다(G15). effective_state는 실효 상태(판정하지 않은 Deleted · N/A 행은 None — 세지 않는다)."""
    return effective_state == STATE_CHANGED and not justification.strip()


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


def align_with_judgement(asis_lines: Sequence[CompareLine], tobe_lines: Sequence[CompareLine], judgement: Judgement) -> list[Pair]:
    """비교 보기의 쌍 — align_lines에서 시작해 판정이 같은 글로 맺은 줄은 그 짝으로 고친다(차례가 엇갈린 같은 글 둘이 칩은 Same text인데
    한쪽이 짝 없음으로 보이지 않게). 경계 관대 맞추기로 맺은 As-is 줄은 basis가 contained다."""
    pairs = align_lines(asis_lines, tobe_lines)
    aligned = {(pair.asis_index, pair.tobe_index) for pair in pairs if pair.basis == BASIS_SAME}
    moved = {
        at: partner
        for at, partner in enumerate(judgement.partners)
        if partner is not None and (at, partner) not in aligned
    }
    moved_tobe = set(moved.values())
    out: list[Pair] = []
    for pair in pairs:
        if pair.asis_index is not None and pair.asis_index in moved:
            out.append(Pair(pair.asis_index, moved[pair.asis_index], BASIS_SAME))
            if pair.tobe_index is not None and pair.tobe_index not in moved_tobe:
                out.append(Pair(None, pair.tobe_index, BASIS_NONE))
        elif pair.tobe_index is not None and pair.tobe_index in moved_tobe:
            if pair.asis_index is not None:
                out.append(Pair(pair.asis_index, None, BASIS_NONE))
        elif pair.asis_index is not None and judgement.bases[pair.asis_index] == BASIS_CONTAINED and pair.basis != BASIS_SAME:
            out.append(Pair(pair.asis_index, pair.tobe_index, BASIS_CONTAINED))
        else:
            out.append(pair)
    return out

