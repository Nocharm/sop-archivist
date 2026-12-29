"""바뀌지 않음 판정과 섹션 안 줄 맞추기 — DB를 모르는 순수 함수이고, "바뀌지 않음" 판정은 여기 `judge_unchanged` 하나다(G15).

견줄 글은 `identity_text.normalize_identity` 하나로 만든다(둘째 정규화를 두지 않는다). 바뀌지 않음 판정은 언어를 보지 않는다 — 두 쪽
모두 숨지 않은 줄끼리 견준다(사용자 결정 2026-12-15, 언어 정리는 숨김 · 보임으로 한다). 줄 맞추기(비교 보기 · Change summary)만 줄의 언어를
따른다. 판정은 읽을 때 계산하고 저장하지 않는다(G9) —
저장하는 것은 사람이 뒤집은 값(`unchanged_override`)뿐이다. Change summary는 기계가 읽을 때 계산한다(`change_summary.build_change_segments`,
사용자 결정 2026-12-06 — 사람이 쓰던 `mappings.change_summary`는 더 읽지 않는다).

줄 맞추기(`align_lines`)는 옛 `children_plan.pair_children`의 닻과 "언어끼리만 맺는다"를 옮긴 것이다 — 번호 끝 마디 단계는 쓰지 않는다
(섹션 안 줄 번호는 다시 매겨지는 일이 흔해 닻으로 믿기 어렵다).
"""

import re
from bisect import bisect_left, bisect_right, insort
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from functools import cached_property
from typing import Protocol

from app.sop.constants import PICK_CHANGE_SUMMARY, PICK_JUSTIFICATION
from app.sop.icon_rules import build_compare_text, name_tokens
from app.sop.identity_text import (
    fold_blanks,
    get_compare_number_len,
    is_identity_too_weak,
    normalize_identity,
    normalize_stop_phrase,
)
from app.sop.numbering import get_content_start
from app.sop.paragraphs import find_title_start, is_title_head
from app.sop.segment import NEUTRAL

STATE_SAME, STATE_CHANGED, STATE_EMPTY = "same", "changed", "empty"
OVERRIDE_CHANGED, OVERRIDE_UNCHANGED = "changed", "unchanged"  # constants.UNCHANGED_OVERRIDES
BASIS_SAME, BASIS_CONTAINED, BASIS_ORDER, BASIS_NONE = "same", "contained", "order", "none"
BASIS_WEAK = "weak"  # 약한 글이라 셈에서 뺀 As-is 줄(Judgement.bases에만)
# 경계 관대 맞추기의 하한(글자 수, 사용자 결정 12-03 [D]) — 이보다 짧은 정규화 글("Purpose")은 이은 To-be 글 어디에나 들어 있어 같음이 되기 쉽다
CONTAINED_MIN_CHARS = 15
# 셈에서 빼는 짧은 문구 — 옛 금지 문구 표는 걷었다. 이 셋은 어차피 약한 글(IDENTITY_MIN_CHARS 아래)이지만 뜻을 적어 둔다 [B]
WEAK_PHRASES = frozenset(normalize_stop_phrase(text) for text in ("Note", "N/A", "-"))
# 차례 쌍의 하한(내용어 Dice 계수 0~1, Change summary만 — 비교 보기의 차례 쌍은 하한 없이 그대로) — 기능어 · 문장부호를 뺀 낱말이 이만큼도
# 겹치지 않는 두 줄은 맺지 않는다(마디 제목 "Cleaning"과 첫 As-is 줄처럼 남남인 줄이 낱말 차이로 섞이지 않게). 높이면 낱말 몇 개를 고친
# 짧은 줄도 맺지 못해 빠짐 + 더함으로 갈라지고, 낮추면 남남인 줄이 맺힌다
MIN_CONTENT_RATIO = 0.3
# 차례 쌍을 찾을 때 커서(닻 · 앞서 맺은 줄)에서 볼 To-be 줄 수 — 고친 줄은 닻 곁에 있다. 행마다 큰 섹션(1,500줄) 전부를 견주지 않게 하는
# 상한이다(닻이 하나도 없는 구간의 첫 줄만 구간 전부를 본다). 늘리면 닻에서 먼 줄도 맺지만 행마다 견주는 수가 늘어난다
GAP_SEARCH_LINES = 64
# 내용어에서 빼는 기능어(영어 관사 · 전치사 · 접속사 · be 동사 · 대명사 — casefold 꼴). 한국어는 어절 끝 조사를 뗀다(_KO_PARTICLES)
FUNCTION_WORDS = frozenset(
    "a an the of to in on at for from by with and or nor but if then than as is are was were be been being it its this that these "
    "those there here into onto over under after before per via not no all any each every such which who whom whose what when where"
    .split()
)
_KO_PARTICLES = ("에서는", "으로", "에서", "에게", "까지", "부터", "은", "는", "이", "가", "을", "를", "의", "에", "로", "와", "과", "도", "만")
_WORD = re.compile(r"\w+")
_HANGUL_WORD = re.compile("[가-힣]")


def _strip_particle(word: str) -> str:
    """한국어 어절의 끝 조사를 뗀 어간(남는 글이 없으면 그대로) — 내용어를 견줄 때만 쓴다."""
    if _HANGUL_WORD.search(word):
        for particle in _KO_PARTICLES:
            if word.endswith(particle) and len(word) > len(particle):
                return word[: -len(particle)]
    return word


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
    paragraph_id: int | None = None
    compare: str | None = None  # 아이콘 토큰이 든 줄의 견줄 글(icon_rules.build_compare_text) — 없으면 text 그대로
    # 이름을 실은 아이콘 토큰 {at, md5, name} — 비교 보기가 견준 글과 같은 칩을 그리게(판정에는 compare만 쓴다)
    icon_tokens: tuple[Mapping[str, object], ...] = field(default=(), compare=False)
    # 문단의 제목이거나 번호 · 글자 표지뿐인 대표 줄(본문이 아니다) — 판정에는 쓰지 않고, 실은 To-be 글을 지을 때 뺀다(tobe_marks)
    is_heading: bool = field(default=False, compare=False)

    @property
    def compare_text(self) -> str:
        return self.text if self.compare is None else self.compare

    @cached_property
    def key(self) -> str:
        """견줄 글 — normalize_identity(build_compare_text(line, names), number_len)."""
        return normalize_identity(self.compare_text, self.number_len)

    @cached_property
    def content_words(self) -> frozenset[str]:
        """내용어 — 견줄 글(key)의 낱말을 casefold해 기능어(FUNCTION_WORDS)를 빼고 한국어 조사를 뗀 것. 차례 쌍의 하한(content_ratio)만 쓴다."""
        words = (_strip_particle(word.casefold()) for word in _WORD.findall(self.key))
        return frozenset(word for word in words if word not in FUNCTION_WORDS)

    @cached_property
    def closes_with_period(self) -> bool:
        """원문 끝에 마침표가 있었나 — 정규화가 뗀 끝 마침표를 이은 글에서만 되살린다."""
        return fold_blanks(self.compare_text).endswith(".") and self.key != "" and not self.key.endswith(".")


def make_compare_line(
    line_id: int | None, lang: str, text: str, number_len: int = 0, *, paragraph_id: int | None = None,
    icon_tokens: Sequence[Mapping[str, object]] = (), names: Mapping[str, str] | None = None, is_heading: bool = False,
) -> CompareLine:
    """줄 하나를 견줄 꼴로 — 아이콘 토큰은 이름째(없으면 MD5로) 글에 끼워 견준다(N6-R8). 번호 범위 앞 토큰은 번호 뒤에 둔다."""
    if not icon_tokens:
        return CompareLine(id=line_id, lang=lang, text=text, number_len=number_len, paragraph_id=paragraph_id, is_heading=is_heading)
    start = get_content_start(text, number_len)
    compare = build_compare_text(_TokenLine(text, icon_tokens), names or {}, start=start)
    return CompareLine(
        id=line_id, lang=lang, text=text, number_len=number_len, paragraph_id=paragraph_id, compare=compare,
        icon_tokens=tuple(name_tokens(icon_tokens, names or {})), is_heading=is_heading,
    )



class StoredLine(Protocol):
    """저장된 줄(models.DocLine 행 · export_rows.SnapLine)의 견줄 칸."""

    id: int
    lang: str
    text: str
    number_hidden_len: int
    icon_tokens: Sequence[Mapping[str, object]] | None


def make_stored_compare_line(
    line: StoredLine, *, title_of: tuple[str, str] | None = None, paragraph_id: int | None = None,
    names: Mapping[str, str] | None = None,
) -> CompareLine:
    """저장된 줄 하나의 견줄 꼴 — 바뀌지 않음 · Change summary · Batch가 두 쪽 모두 이 함수 하나로 짓는다(G15). 그 줄이 문단의 대표 줄이면
    title_of=(문단 label, label_kind)를 넘긴다: 제목인 대표 줄(paragraphs.is_title_head — 제목 문단이고 제목 꼴)은 번호를 뗀 제목
    (build_paragraph_title과 같은 자리, paragraphs.find_title_start)부터 견준다. 문장인 대표 줄은 보통 줄처럼 견준다 — "7.6 시약 준비"와 "Chapter 3. 시약 준비"는 재구성으로 번호만 바뀐 같은 제목이다. 번호뿐인
    줄은 남는 글이 없어 글 전체를 견준다(get_content_start). 원문 글은 그대로 두어 비교 보기 · Change summary가 줄을 그대로 보인다."""
    number_len = get_compare_number_len(line.text, line.number_hidden_len)
    is_heading = False
    if title_of is not None:
        label = title_of[0]
        is_heading = is_title_head(line, *title_of)
        if is_heading:
            number_len = find_title_start(line, label)
        else:  # WI 틀의 "A" 칸처럼 표지뿐인 줄 — 글은 다음 줄에 있다
            is_heading = label != "" and line.text.strip().rstrip(".:") == label
    return make_compare_line(
        line.id, line.lang, line.text, number_len, paragraph_id=paragraph_id, icon_tokens=line.icon_tokens or (), names=names,
        is_heading=is_heading,
    )


@dataclass(frozen=True)
class Judgement:
    state: str  # same | changed | empty
    matched: int
    total: int
    bases: tuple[str | None, ...]  # As-is 줄마다 same · contained · weak · None(못 맺음)
    partners: tuple[int | None, ...] = ()  # As-is 줄마다 같은 글로 맺은 To-be 줄의 자리(same일 때만) — 비교 보기가 판정과 같은 쌍을 보이게
    # As-is 줄마다 경계 관대 맞추기로 든 To-be 줄들의 자리(contained일 때만, 문서 차례) — Change summary가 그 줄들을 맺은 것으로 본다
    covers: tuple[tuple[int, ...], ...] = ()


def content_ratio(asis: CompareLine, tobe: CompareLine) -> float:
    """두 줄의 내용어 Dice 계수(0~1) — 차례 쌍의 하한(MIN_CONTENT_RATIO)을 견준다. 한쪽이라도 내용어가 없으면 0."""
    left, right = asis.content_words, tobe.content_words
    if not left or not right:
        return 0.0
    return 2 * len(left & right) / (len(left) + len(right))


def is_weak_line(line: CompareLine) -> bool:
    """셈에서 빼는 약한 As-is 줄 — 정규화 글이 너무 짧거나 글자가 없거나 WEAK_PHRASES다(identity_text.is_identity_too_weak)."""
    return is_identity_too_weak(line.key, WEAK_PHRASES)


def _pick_langs(asis_lines: Sequence[CompareLine], fallback: str = NEUTRAL) -> list[str]:
    """As-is 줄마다 견줄 언어 — 제 언어, neutral이면 바로 앞(없으면 뒤) 언어 줄의 언어. 모두 neutral이면 fallback(기본 neutral — 아무 언어와도
    견준다. Change summary는 묶음 출력 언어를 넘겨 그 언어 To-be 줄과만 견준다)."""
    langs: list[str] = []
    last: str | None = None
    for line in asis_lines:
        if line.lang != NEUTRAL:
            last = line.lang
        langs.append(line.lang if line.lang != NEUTRAL else (last or ""))
    first = next((lang for lang in langs if lang), fallback)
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
        self._starts: dict[str, tuple[list[int], list[tuple[int, int, int]]]] = {}
        self.shown: dict[int, str] = {}  # 줄 자리 → 조각에 쓰는 글(change_summary가 채운다 — 같은 마디로 간 행이 많아도 줄마다 한 번)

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

    def find_covering(self, lang: str, start: int, end: int) -> tuple[int, ...]:
        """이은 글(get_joined)의 [start, end)에 걸친 To-be 줄 자리들(문서 차례)."""
        found = self._starts.get(lang)
        if found is None:
            items = sorted((span[0], span[1], index) for index, span in self.get_joined(lang)[1].items())
            found = self._starts[lang] = ([item[0] for item in items], items)
        starts, items = found
        at = max(bisect_right(starts, start) - 1, 0)
        covered: list[int] = []
        while at < len(items) and items[at][0] < end:
            if items[at][1] > start:
                covered.append(items[at][2])
            at += 1
        return tuple(covered)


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


def judge_unchanged(
    asis_lines: Sequence[CompareLine], tobe: Sequence[CompareLine] | TobeIndex, *, min_chars: int = CONTAINED_MIN_CHARS,
) -> Judgement:
    """바뀌지 않음 판정(N10-R2) — 이 판정은 이 함수 하나다(G15). tobe는 줄 목록이나 미리 짠 TobeIndex(같은 마디로 간 행이 많을 때).

    약한 As-is 줄은 셈에서 뺀다. As-is 줄을 차례대로 보며 아직 쓰지 않은 To-be 줄 가운데 같은 글의 가장 앞 것과 맺는다(한 To-be
    줄은 한 번만). 언어는 보지 않는다 — 언어 정리는 숨김 · 보임으로 하고 두 쪽 모두 숨지 않은 줄만 넘어온다(사용자 결정 2026-12-15, 전에는 같은
    언어 줄끼리만 견줬다). 못 맺은 줄은 경계 관대 맞추기로 한 번 더 본다 — To-be 줄을 문서 차례로 이은 정규화 글 안에 그 줄의 정규화 글이 낱말
    경계로 통째로 들어 있으면 맺은 것으로 센다(문단을 나누거나 합쳐 경계만 달라진 글). CONTAINED_MIN_CHARS보다 짧은 글은 이 길을 쓰지
    않고, 이미 같은 글로 맺은 줄의 범위와 다른 줄이 차지한 범위에는 겹쳐 맺지 않는다. To-be에 더 있는 줄은 따지지 않는다(To-be 쪽의 새
    내용이지 이 As-is의 바뀜이 아니다). min_chars는 Batch의 글자 하한 조절만 바꾼다(사용자 결정 2026-12-15 — 카드 · Excel은 기본값 그대로).
    """
    index = tobe if isinstance(tobe, TobeIndex) else TobeIndex(tobe)
    used: set[int] = set()
    cursors: dict[str, int] = {}
    bases: list[str | None] = [None] * len(asis_lines)
    partners: list[int | None] = [None] * len(asis_lines)
    covers: list[tuple[int, ...]] = [()] * len(asis_lines)
    total = matched = 0
    for at, line in enumerate(asis_lines):
        if is_weak_line(line):
            bases[at] = BASIS_WEAK
            continue
        total += 1
        found = _take_same(index, used, cursors, line.key)
        if found is not None:
            used.add(found)
            bases[at], partners[at] = BASIS_SAME, found
            matched += 1
    taken: list[tuple[int, int]] | None = None
    for at, line in enumerate(asis_lines):
        if bases[at] is not None or len(line.key) < min_chars:
            continue
        text, spans = index.get_joined(NEUTRAL)
        if taken is None:
            taken = sorted(spans[used_at] for used_at in used if used_at in spans)
        hit = _find_contained(text, line.key, taken)
        if hit is None:
            continue
        insort(taken, hit)
        bases[at], covers[at] = BASIS_CONTAINED, index.find_covering(NEUTRAL, *hit)
        matched += 1
    state = STATE_EMPTY if total == 0 else STATE_SAME if matched == total else STATE_CHANGED
    return Judgement(state=state, matched=matched, total=total, bases=tuple(bases), partners=tuple(partners), covers=tuple(covers))


def _take_same(index: TobeIndex, used: set[int], cursors: dict[str, int], key: str) -> int | None:
    """아직 쓰지 않은 같은 글 To-be 줄 가운데 가장 앞 것 — 자리 목록을 앞에서부터 넘겨 간다(행마다 목록을 복사하지 않는다)."""
    positions = index.get_positions(NEUTRAL).get(key, ())
    cursor = cursors.get(key, 0)
    while cursor < len(positions) and positions[cursor] in used:
        cursor += 1
    cursors[key] = cursor
    return positions[cursor] if cursor < len(positions) else None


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
    """바뀐 행인데 사람 Justification이 빈 행인가(N10 남은 일 `changedNoJustification` · 거름 "Texts to write"의 반쪽 · 칩 "No justification") —
    이 판정은 이 함수 하나다(G15). effective_state는 실효 상태(판정하지 않은 Deleted 행은 None — 세지 않는다)."""
    return effective_state == STATE_CHANGED and not justification.strip()


def is_changed_without_summary(effective_state: str | None, summary: str) -> bool:
    """바뀐 행인데 사람이 넣은 Change summary가 없는가 — 카드 · 진행 띠 칩 · 남은 일이 함께 쓴다(is_changed_without_justification과 같은 꼴)."""
    return effective_state == STATE_CHANGED and not summary.strip()


def list_fill_fields(effective_state: str | None, summary: str, justification: str) -> tuple[str, ...]:
    """글이 같은 행에서 "바뀌지 않은 행 채우기"가 채울 빈 칸(change_summary · justification) — 미리보기의 표시와 채우기가 함께 쓴다(G15).
    바뀐 행 · Deleted · 미배정은 없다(사람이 쓴다)."""
    if effective_state != STATE_SAME:
        return ()
    return tuple(name for name, text in ((PICK_CHANGE_SUMMARY, summary), (PICK_JUSTIFICATION, justification)) if not text.strip())


# --- 줄 맞추기 ---


@dataclass(frozen=True)
class Pair:
    """맺은 쌍 하나 — 자리는 입력 목록의 차례(0부터), 한쪽이 None이면 짝 없음. basis: same(닻) · order(닻 사이 차례) · none."""

    asis_index: int | None
    tobe_index: int | None
    basis: str


def _find_anchors(asis: Sequence[int], tobe: Sequence[int], asis_lines: Sequence[CompareLine], target_lines: Sequence[CompareLine]) -> list[tuple[int, int]]:
    """같은 글 쌍 가운데 두 쪽 차례가 모두 늘어나는 가장 긴 줄(LIS) — 자리는 asis · tobe 목록 안의 차례.

    뒤에서부터 센다(As-is를 뒤에서, 같은 줄의 To-be 후보는 앞에서) — 길이가 같은 줄이 여럿이면 앞쪽 As-is 줄을 닻으로 잡는다.
    """
    wanted = {asis_lines[index].key for index in asis}  # As-is에 없는 글의 To-be 줄은 닻이 못 된다 — 큰 섹션에서 자리 목록을 짓지 않게
    positions: dict[str, list[int]] = {}
    for at, index in enumerate(tobe):
        key = target_lines[index].key
        if key and key in wanted:
            positions.setdefault(key, []).append(at)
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


def _pair_gap_by_content(
    gap_a: Sequence[int], gap_t: Sequence[int], asis_lines: Sequence[CompareLine], target_lines: Sequence[CompareLine], *,
    min_ratio: float, backward: bool, open_start: bool,
) -> list[Pair]:
    """닻 사이 구간의 차례 쌍(하한 있음) — As-is 줄마다 커서에서 GAP_SEARCH_LINES줄 안의 To-be 줄 가운데 내용어가 가장 많이 겹치는 줄(같으면 앞
    줄, min_ratio 이상)과 맺고 커서를 그 뒤로 옮긴다(두 쪽 차례가 함께 늘어난다). backward면 닻 쪽(구간 끝)에서부터 거꾸로 — 첫 닻 앞 구간.
    open_start면(닻이 없는 구간) 처음 맺기 전까지는 구간 전부를 본다. 쌍은 보일 차례로 — 맺은 쌍마다 그 앞의 짝 없는 As-is · To-be를 먼저."""
    order_a = list(reversed(gap_a)) if backward else list(gap_a)
    order_t = list(reversed(gap_t)) if backward else list(gap_t)
    matched: list[tuple[int, int]] = []
    cursor = 0
    for a_pos, a_index in enumerate(order_a):
        limit = len(order_t) if open_start and not matched else min(cursor + GAP_SEARCH_LINES, len(order_t))
        best, best_ratio = None, min_ratio
        for t_pos in range(cursor, limit):
            ratio = content_ratio(asis_lines[a_index], target_lines[order_t[t_pos]])
            if ratio > best_ratio or (best is None and ratio >= best_ratio):
                best, best_ratio = t_pos, ratio
        if best is not None:
            matched.append((a_pos, best))
            cursor = best + 1
    if backward:
        matched = [(len(order_a) - 1 - a_pos, len(order_t) - 1 - t_pos) for a_pos, t_pos in reversed(matched)]
    pairs: list[Pair] = []
    a_next = t_next = 0
    for a_pos, t_pos in [*matched, (len(gap_a), len(gap_t))]:
        pairs += [Pair(index, None, BASIS_NONE) for index in gap_a[a_next:a_pos]]
        pairs += [Pair(None, index, BASIS_NONE) for index in gap_t[t_next:t_pos]]
        if a_pos < len(gap_a):
            pairs.append(Pair(gap_a[a_pos], gap_t[t_pos], BASIS_ORDER))
        a_next, t_next = a_pos + 1, t_pos + 1
    return pairs


def _align_one_lang(
    asis: Sequence[int], tobe: Sequence[int], asis_lines: Sequence[CompareLine], target_lines: Sequence[CompareLine],
    min_ratio: float | None = None,
) -> list[Pair]:
    pairs: list[Pair] = []
    a_from = t_from = 0
    anchors = _find_anchors(asis, tobe, asis_lines, target_lines)
    for a_at, t_at in [*anchors, (len(asis), len(tobe))]:
        gap_a, gap_t = asis[a_from:a_at], tobe[t_from:t_at]
        if min_ratio is not None:
            pairs += _pair_gap_by_content(
                gap_a, gap_t, asis_lines, target_lines, min_ratio=min_ratio,
                backward=a_from == 0 and a_at < len(asis), open_start=not anchors,
            )
        else:
            shared = min(len(gap_a), len(gap_t))
            pairs += [Pair(gap_a[k], gap_t[k], BASIS_ORDER) for k in range(shared)]
            pairs += [Pair(index, None, BASIS_NONE) for index in gap_a[shared:]]
            pairs += [Pair(None, index, BASIS_NONE) for index in gap_t[shared:]]
        if a_at < len(asis):
            pairs.append(Pair(asis[a_at], tobe[t_at], BASIS_SAME))
        a_from, t_from = a_at + 1, t_at + 1
    return pairs


def align_lines(
    asis_lines: Sequence[CompareLine], target_lines: Sequence[CompareLine], *, fallback_lang: str = NEUTRAL,
    min_ratio: float | None = None,
) -> list[Pair]:
    """섹션 안 줄 맞추기(N10-R3) — 비교 보기와 2단계(N15) · Change summary가 쓴다. 언어끼리만 맺는다.

    ① 닻: 같은 글로 맺은 쌍 가운데 두 쪽 차례가 모두 늘어나는 가장 긴 줄(LIS). ② 차례: 닻 사이 구간에 남은 As-is 줄과 To-be 줄을 앞에서부터
    하나씩 맺고, 남는 쪽은 짝 없음. 쌍은 보일 차례다 — 언어마다(As-is에 처음 나온 차례), 구간마다 차례 쌍 · 남은 As-is · 남은 To-be · 닻.
    As-is에 없는 언어의 To-be 줄은 싣지 않는다. 비교 보기는 유사도 하한을 두지 않는다. min_ratio를 주면(Change summary) 차례 쌍은 내용어가
    min_ratio 이상 겹치는 줄끼리만 맺고 그 사이 줄은 짝 없음이다(_pair_gap_by_content). fallback_lang은 As-is 줄이 모두 neutral일 때 견줄
    언어(_pick_langs).
    """
    langs = _pick_langs(asis_lines, fallback_lang)
    pairs: list[Pair] = []
    for lang in dict.fromkeys(langs):
        asis = [index for index, line_lang in enumerate(langs) if line_lang == lang]
        tobe = [index for index, line in enumerate(target_lines) if lang == NEUTRAL or line.lang == lang]
        pairs += _align_one_lang(asis, tobe, asis_lines, target_lines, min_ratio)
    return pairs


def align_with_judgement(
    asis_lines: Sequence[CompareLine], target_lines: Sequence[CompareLine], judgement: Judgement, *, fallback_lang: str = NEUTRAL,
    min_ratio: float | None = None,
) -> list[Pair]:
    """비교 보기 · Change summary의 쌍 — align_lines에서 시작해 판정이 같은 글로 맺은 줄은 그 짝으로 고친다(차례가 엇갈린 같은 글 둘이 칩은
    Same text인데 한쪽이 짝 없음으로 보이지 않게). 경계 관대 맞추기로 맺은 As-is 줄은 basis가 contained다."""
    pairs = align_lines(asis_lines, target_lines, fallback_lang=fallback_lang, min_ratio=min_ratio)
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

