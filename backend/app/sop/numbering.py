"""문단 번호 — 단위의 번호 범위 읽기(추출 신호 → 번호 칸), 번호 칸의 값과 내용 경계, "뒤 번호 따라 고치기" 계산.

DB를 모르는 순수 함수다. 번호는 범위로 표시할 뿐 글자를 지우지 않는다(커버리지 그대로) — 단위 글(text)은 번호를 품은 채이고,
번호를 뺀 글("내용")은 여기서만 만든다. 프런트 `lib/number-model.ts`가 값·내용 경계와 따라 고치기의 사본이다(함께 고친다).
"""

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol

from app.sop.constants import BULLET_SYMBOLS
from app.sop.segment import NUMBER_CELL, NUMBERS_SIGNAL, TYPED_NUMBER_RE, flatten_line_breaks, is_blank_char

NUMBER_AUTO, NUMBER_TYPED = "auto", "typed"  # docx_reader의 번호 출처와 같은 값(테스트가 같음을 지킨다)
# 번호 없는 바꾼 조항(F8b)이 앞 다른 언어 조항에서 물려받은 번호 — 범위가 없다(number_len 0, 글자는 그대로 내용)
NUMBER_PAIR = "pair"
MAX_NUMBER_CHARS = 40  # units.number_read·number_set 열 길이
NUMBERED_KINDS = ("sentence", "heading", "cell_sentence")  # 번호 칸이 있는 단위 — 캡션·그림·표는 없다
FIRST_SIGNAL_VERSION = 5  # extract.types.EXTRACTOR_VERSION — 블록 신호(numbers)가 생긴 추출기
SECTION_KIND = "heading"  # 절을 여는 줄 — 제목 스타일이거나 조항 번호만 있는 줄(segment.build_unit_drafts)
NO_NUMBER = ""  # number_set의 "번호 없음" — 번호 범위를 글로 되돌린다(NULL은 사람이 고치지 않음)
# 번호 마디를 가르는 글자와 끝에 붙는 글자 — "6.1.1." "A-1-2" "3)"
_PART_SEPARATOR_RE = re.compile(r"[.\-]")
_NUMBER_TAIL = ".)"
# 자동 번호 뒤에 같은 번호를 타자로 또 친 범위("6.1 6.1") — 앞쪽이 읽은 값이다
_DOUBLED_RE = re.compile(r"(.+?)\s+(\S+)")


class NumberedUnit(Protocol):
    """번호 열 넷과 단위 종류 — Unit 행과 스냅숏 값이 함께 쓴다."""

    kind: str
    number_read: str | None
    number_source: str | None
    number_len: int
    number_set: str | None
    from_heading: bool  # 제목 줄을 문장으로 바꾼 단위(F8b)


@dataclass(frozen=True)
class NumberRange:
    """단위 글 앞의 번호 범위 — read는 읽은 번호, length는 단위 글에서 번호가 차지한 앞 글자 수."""

    read: str
    source: str
    length: int


def read_number_range(
    spans: Sequence[Sequence[int]],
    signals: Mapping[int, Mapping[str, object] | None],
    texts: Mapping[int, str],
    *,
    reads_line_starts: bool = False,
) -> NumberRange | None:
    """단위 범위의 첫 조각에 걸린 번호 신호 → 번호 범위. 번호 뒤에 내용이 남을 때만 번호다(번호뿐인 단위는 글로 둔다).

    - 같은 블록 안: 번호 신호가 첫 조각의 머리에서 시작하고 조각이 그 뒤로 이어진다.
    - 첫 조각 전체가 번호이고 뒤에 다른 조각이 있다 — 그 조각 전체가 번호 범위다(번호 칸 + 내용 칸, "6.1."만 든 문단 + 다음 문단).
    - reads_line_starts(DOCX)면 신호가 없는 줄바꿈 뒤 줄머리의 타자 번호도 읽는다 — 추출기는 문단 머리만 보아
      Shift+Enter 뒤 줄("세척 준비↵7.1 세척 노즐을 점검한다.")에는 신호가 없다. PDF의 줄바꿈은 접힌 줄이라 읽지 않는다.
    """
    if not spans:
        return None
    block_id, start, end = spans[0]
    text = texts[block_id]
    numbers = list((signals.get(block_id) or {}).get(NUMBERS_SIGNAL) or ())
    if reads_line_starts and start > 0 and text[start - 1] == "\n":
        typed = TYPED_NUMBER_RE.match(text, start)
        if typed is not None:
            numbers.append((start, typed.end(), NUMBER_TYPED))
    for number_start, number_end, source in numbers:
        if not number_start <= start < number_end or any(not is_blank_char(ch) for ch in text[number_start:start]):
            continue
        if number_end < end:
            label = text[start:number_end]
        elif len(spans) > 1 and (number_end == end or source == NUMBER_CELL):
            label = text[start:end]
        else:
            return None
        read = _read_label(label)
        if not read or len(read) > MAX_NUMBER_CHARS:
            return None
        return NumberRange(read=read, source=source, length=len(label))
    return None


def build_number_columns(
    kind: str,
    spans: Sequence[Sequence[int]],
    signals: Mapping[int, Mapping[str, object] | None],
    texts: Mapping[int, str],
    *,
    reads_line_starts: bool,
) -> dict[str, object]:
    """새 단위의 번호 열(읽은 값·출처·길이) — 처음 쪼개기와 쪼개기 편집이 같은 계산을 쓴다. 문장·제목·칸 문장만 번호를 갖는다.

    reads_line_starts는 줄바꿈에서 단위를 나누는 문서(DOCX)인가다(read_number_range).
    """
    found = (
        read_number_range(spans, signals, texts, reads_line_starts=reads_line_starts)
        if kind in NUMBERED_KINDS else None
    )
    if found is None:
        return {"number_read": None, "number_source": None, "number_len": 0}
    return {"number_read": found.read, "number_source": found.source, "number_len": found.length}


@dataclass(frozen=True)
class ClauseLine:
    """번호 물려받기(F8b)가 보는 단위 하나 — 문서 순서로 넘긴다. number는 번호 칸 값(get_number)이다."""

    pos_seq: int
    lang: str
    kind: str
    from_heading: bool
    number: str | None


def find_inherited_numbers(lines: Sequence[ClauseLine]) -> dict[int, str]:
    """목록 위치 → 물려받을 번호. 번호 없는 바꾼 조항(from_heading)의 첫 단위가, 바로 앞 블록의 첫 단위가 다른 언어(한·영)의
    번호 있는 조항(제목이거나 바꾼 조항)이면 그 번호를 받는다 — "5.2.1 Close … Confirm …" 다음의 한글 번역 첫 문장이 5.2.1이다.
    조항의 둘째 문장부터는 받지 않는다(그 영어 짝도 번호가 없다)."""
    inherited: dict[int, str] = {}
    first_of_block: dict[int, int] = {}
    for index, line in enumerate(lines):
        if line.pos_seq in first_of_block:
            continue
        first_of_block[line.pos_seq] = index
        source_index = first_of_block.get(line.pos_seq - 1)
        if source_index is None or not line.from_heading or line.number:
            continue
        source = lines[source_index]
        is_clause = source.kind == SECTION_KIND or source.from_heading
        if is_clause and source.number and {source.lang, line.lang} == {"ko", "en"}:
            inherited[index] = source.number
    return inherited


def read_draft_number(columns: Mapping[str, object]) -> str | None:
    """막 만든 단위(사람이 고치기 전)의 번호 칸 값 — get_number와 같은 규칙을 번호 열 값으로."""
    read = columns.get("number_read")
    return read if isinstance(read, str) else None


def _read_label(label: str) -> str:
    stripped = label.strip()
    doubled = _DOUBLED_RE.fullmatch(stripped)
    if doubled is not None and doubled.group(1).rstrip(".") == doubled.group(2).rstrip("."):
        return doubled.group(1)
    return stripped


def get_number(unit: NumberedUnit) -> str | None:
    """번호 칸의 값 — 사람이 고친 값이 먼저이고, 없으면 읽은 값이다. 본문 줄의 타자 번호도 처음부터 번호다(사용자 결정 2026-11-20,
    11-18의 "↤ 번호로를 누르기 전에는 글"을 거둠 — 이미 올린 묶음도 저장된 열로 읽을 때 셈해 곧바로 번호 칸이 된다)."""
    if unit.number_set is not None:
        return unit.number_set or None
    return unit.number_read


def is_read_from_text(unit: NumberedUnit) -> bool:
    """본문 줄의 번호를 글 앞 타자 번호에서 저절로 읽었는가(사람이 고치지 않음) — 번호 칸 툴팁·문단 Excel 번호 노트가 알린다.
    제목 줄(과 제목에서 바꾼 조항)의 타자 번호는 전부터 번호였으니 알리지 않는다."""
    return (
        unit.number_source == NUMBER_TYPED and unit.number_set is None and bool(unit.number_read)
        and unit.kind != SECTION_KIND and not unit.from_heading
    )


def get_hidden_len(unit: NumberedUnit) -> int:
    """단위 글 앞에서 번호 칸으로 간 글자 수 — "번호 없음"이면 0."""
    if unit.number_set == NO_NUMBER or not unit.number_len:
        return 0
    return unit.number_len


def get_content_start(text: str, hidden_len: int) -> int:
    """내용이 시작하는 자리 — 번호 범위와 뒤따르는 빈 글자 뒤. 내용이 남지 않으면 0(글 전체가 내용)."""
    start = hidden_len
    while start < len(text) and is_blank_char(text[start]):
        start += 1
    return start if hidden_len and start < len(text) else 0


def strip_number(text: str, unit: NumberedUnit) -> str:
    """번호 범위를 뺀 글("내용") — New 초안·결과물 A 원문 칸이 쓴다. AI 입력 글은 번호를 품은 text 그대로다."""
    return text[get_content_start(text, get_hidden_len(unit)):]


def is_source_text(text: str, unit: NumberedUnit) -> bool:
    """새 문장 글이 원문 단위 글(번호를 뺀 내용 포함)과 같은가 — 변경 종류 "그대로"의 글자 비교(사람 저장·AI 제안이 함께 쓴다).

    줄바꿈과 띄어쓰기는 같은 글로 본다 — 단위 글의 줄바꿈을 띄어쓰기로 바꾸기(Alembic 0035) 전에 원문을 그대로 옮겨 확정한 글이
    다시 저장될 때 고침이 되지 않게.
    """
    return flatten_line_breaks(text) in (unit.text, strip_number(unit.text, unit))


def normalize_number(number: str) -> str:
    """견줄 때의 번호 — 앞뒤 빈 글자와 끝 점을 뗀다("6.1." = "6.1"). 절 이름(section_label)도 이 꼴이다."""
    return number.strip().rstrip(".")


def get_number_note(unit: NumberedUnit) -> str | None:
    """번호 노트 — 사람이 읽은 값과 다르게 고친 번호면 원문(읽은) 번호. 번호 없음 · 점 기호로 바꾼 것도 다르게 고친 것이다.

    번호 칸 툴팁 · 노트 줄과 결과물(A 위치 칸 · 문단 Excel 번호 노트 열)이 이 함수 하나를 본다.
    """
    if unit.number_set is None or not unit.number_read:
        return None
    if normalize_number(unit.number_set) == normalize_number(unit.number_read):
        return None
    return unit.number_read


class SectionLine(Protocol):
    """섹션 번호를 세는 줄 하나 — number는 번호 칸 값(get_number), 없으면 None. blocks는 줄이 든 벗긴 표 덩이의 사슬(바깥 → 안쪽,
    맨 끝이 unwrap_order.find_line_table), is_cell_number는 그 덩이의 숫자만 든 칸에서 읽은 번호(사람이 고치지 않음) — 그 덩이 안에서만
    (안쪽 덩이 포함) 섹션 번호다."""

    @property
    def lang(self) -> str: ...
    @property
    def number(self) -> str | None: ...
    @property
    def blocks(self) -> tuple[int, ...]: ...
    @property
    def is_cell_number(self) -> bool: ...


_LIST_LANGS = ("ko", "en")  # 제 언어 목록이 있는 언어 — 중립 · REF 줄은 언어와 상관없이 앞 번호를 받는다


def build_section_numbers(lines: Sequence[SectionLine]) -> list[str | None]:
    """줄(문서 순서)마다 섹션 번호 — 문단 Excel의 Section No. 열(시안 2 D4).

    숫자 · 직접 번호가 있는 줄은 그 값, 점 기호 · 번호 없는 줄은 앞의 가장 가까운 숫자 · 직접 번호다. 한 · 영 줄은 같은 언어 목록의
    앞 번호가 먼저이고, 그 언어 번호가 아직 없으면(한 언어에만 번호가 있는 문서) 어느 언어든 앞 번호. 앞에 번호가 없으면 None.
    벗긴 표의 번호 칸 번호("1" "2" 칸)는 그 덩이 안에서만 쓴다 — 덩이를 나오면 덩이 앞(과 덩이 안 보통 번호)의 번호로 돌아간다(B9,
    표 뒤 문단이 칸 번호 "3"을 물려받지 않게). 바깥 칸 안에서 벗긴 안쪽 표의 줄은 바깥 칸 번호를 이어받는다. 사람이 고친 번호 · 글 앞
    타자 번호는 보통 번호처럼 이어진다.
    """
    current = _SectionState()
    kept: list[_SectionState] = []  # 열린 덩이마다 그 덩이를 나올 때 돌아갈 번호(그 덩이와 안쪽 덩이의 칸 번호를 뺌)
    chain: tuple[int, ...] = ()
    numbers: list[str | None] = []
    for line in lines:
        shared = 0
        while shared < min(len(chain), len(line.blocks)) and chain[shared] == line.blocks[shared]:
            shared += 1
        while len(kept) > shared:
            current = kept.pop()
        kept += [current.copy() for _ in line.blocks[shared:]]
        chain = line.blocks
        if line.number and line.number not in BULLET_SYMBOLS:
            current.set(line.lang, line.number)
            # 칸 번호는 열린 덩이(제 덩이와 그 바깥) 어디를 나와도 버린다 — 나중에 여는 안쪽 덩이만 지금 값을 복사해 이어받는다
            if not line.is_cell_number:
                for state in kept:
                    state.set(line.lang, line.number)
            numbers.append(line.number)
            continue
        numbers.append(current.get(line.lang))
    return numbers


class _SectionState:
    """섹션 번호 세기의 지금 값 — 언어마다 앞 번호와 어느 언어든 앞 번호."""

    def __init__(self, last_of: dict[str, str] | None = None, last: str | None = None) -> None:
        self.last_of = last_of or {}
        self.last = last

    def copy(self) -> "_SectionState":
        return _SectionState(dict(self.last_of), self.last)

    def set(self, lang: str, number: str) -> None:
        self.last_of[lang] = self.last = number

    def get(self, lang: str) -> str | None:
        return self.last_of.get(lang, self.last) if lang in _LIST_LANGS else self.last


_NUMERIC_LABEL_RE = re.compile(r"^\d+(\.\d+)*\.?$")
MAX_ROW_LEVEL = 8  # 화면 단계의 끝 — 프런트 strip-pill-model MAX_LEVEL(깊이별 번호 칸 폭 표의 길이)과 같다


@dataclass(frozen=True)
class LevelRow:
    """들여쓰기 단계를 세는 용지 줄 하나 — label은 번호 칸 값(없으면 ""), shift는 units.indent_shift, has_cell은 번호 칸이 있는 줄
    (표 · 그림 · 목차 줄은 없다), pair_top은 짝 카드 둘째 줄부터 그 카드 첫 줄의 index."""

    label: str
    shift: int = 0
    has_cell: bool = True
    pair_top: int | None = None


def get_section_level(label: str) -> int:
    """숫자 번호의 마디 수("5" → 1, "5.2." → 2) — 숫자 번호가 아니면 0. 프런트 strip-pill-model getSectionLevel."""
    return len(label.rstrip(".").split(".")) if _NUMERIC_LABEL_RE.match(label) else 0


def build_row_levels(rows: Sequence[LevelRow]) -> list[int]:
    """줄마다 화면 단계(1–MAX_ROW_LEVEL) — 용지 번호 칸 폭의 셈(프런트 strip-pill-model getRowLevels의 사본, rule-cases가 대조).

    숫자 번호는 마디 수(차이를 더하지 않는다), 점 기호는 앞의 가장 가까운 숫자 번호 깊이 + 1 + 기호 순번에 차이를 더하고, 직접 번호 ·
    번호 없는 줄은 앞의 가장 가까운 숫자 번호 · 점 기호 줄의 화면 단계에 차이를 더한다. 번호 칸이 없는 줄은 직전 줄 단계, 짝 카드의
    둘째 줄부터는 첫 줄 단계다. 문단 Excel Text 칸의 들여쓰기(B9, 7-d)가 이 값을 쓴다.
    """
    levels: list[int] = []
    numeric = 0
    anchor: int | None = None
    previous: int | None = None
    for row in rows:
        depth = get_section_level(row.label)
        is_bullet = depth == 0 and row.label in BULLET_SYMBOLS
        if depth > 0:
            numeric = depth
        if row.pair_top is not None:
            level = levels[row.pair_top]
        elif depth > 0:
            level = _clamp_level(depth)
        elif is_bullet:
            level = _clamp_level(numeric + 1 + BULLET_SYMBOLS.index(row.label) + row.shift)
        elif not row.has_cell:
            level = previous or 1
        else:
            level = _clamp_level((anchor or 1) + row.shift)
        levels.append(level)
        if row.pair_top is None and (depth > 0 or is_bullet):
            anchor = level
        previous = level
    return levels


def _clamp_level(level: int) -> int:
    return min(max(level, 1), MAX_ROW_LEVEL)


def is_continued_number(unit_id: int, number_set: str | None, continued: Mapping[int, str]) -> bool:
    """벗긴 표의 숫자 칸 번호가 저절로 이어 매긴 그대로인가("1" → "5.1") — continued는 적용 중인 이어 매기기 기록이 단위마다 쓴 값
    (editing.load_continued_numbers). 지금 값이 그 값과 같을 때만 참이라 사람이 다시 고친 번호 · 이 기능 전에 사람이 고친 번호는 거짓이다.
    문단 Excel 번호 노트가 원래 번호("Original 1")를 적고 칸 번호처럼 표 안에만 두며, 한글 표처럼 하기는 손댄 표로 치지 않는다."""
    return number_set is not None and continued.get(unit_id) == number_set


def is_number_fixed(unit: NumberedUnit) -> bool:
    """사람이 읽은 값과 다르게 고친 번호인가 — 결과물 A 위치 칸이 읽은 값을 함께 적는다."""
    return get_number_note(unit) is not None


def has_number_ranges(extractor_version: str) -> bool:
    """추출이 번호 범위 신호를 남겼는가 — 추출기 5부터다. 그 전 추출의 단위는 번호 범위가 없어 번호가 글에 남은 채 보인다."""
    return extractor_version.isdigit() and int(extractor_version) >= FIRST_SIGNAL_VERSION


def _split_parts(number: str) -> list[str] | None:
    """번호의 마디들("6.1.1." → 6·1·1, "A-1" → A·1) — 마디가 비면("..", 빈 글) None."""
    body = number.strip().rstrip(_NUMBER_TAIL)
    parts = _PART_SEPARATOR_RE.split(body)
    return parts if body and all(parts) else None


def get_number_tail(number: str | None) -> str | None:
    """번호의 끝 마디("7.1.3." → "3", "5-003" → "003", "a)" → "a") — 하위 따라 잇기(children_plan)가 다시 매긴 번호끼리 견준다
    (Old 5.2 ↔ New 2.2). 번호가 없거나 점 기호거나 마디가 비면 None. 대소문자는 접는다."""
    if not number or number in BULLET_SYMBOLS:
        return None
    parts = _split_parts(number)
    return parts[-1].casefold() if parts else None


def _replace_part(number: str, index: int, value: str) -> str:
    """번호의 index번째 마디만 바꾼다 — 사이 글자("." "-")와 끝 글자는 그 줄이 쓰던 그대로다."""
    stripped = number.strip()
    body = stripped.rstrip(_NUMBER_TAIL)
    tokens = re.split(r"([.\-])", body)
    tokens[index * 2] = value
    return "".join(tokens) + stripped[len(body):]


def _read_count(part: str) -> int | None:
    """셀 수 있는 마디의 순번 — 숫자는 그 값, 대문자 한 글자는 A=1 …. 그 밖(로마 숫자·가나다)은 따라 고치지 않는다."""
    if part.isascii() and part.isdigit():
        return int(part)
    if len(part) == 1 and "A" <= part <= "Z":
        return ord(part) - ord("A") + 1
    return None


def _format_count(count: int, like: str) -> str | None:
    if like.isdigit():
        return str(count)
    return chr(ord("A") + count - 1) if 1 <= count <= 26 else None


@dataclass
class _List:
    """다시 셀 목록 하나 — 부모 마디들 아래 같은 수준의 줄들. count는 마지막으로 매긴 순번."""

    parent: list[str]
    count: int
    last_old: int | None = None  # 마지막으로 본 형제의 옛 순번 — 줄어들면 다른 목록이 시작된 것이라 닫는다
    renamed: tuple[str, str] | None = None  # 마지막 형제의 (옛 마디, 새 마디) — 그 아래 줄의 앞머리를 따라 고친다
    is_open: bool = True

    @property
    def depth(self) -> int:
        return len(self.parent) + 1


def plan_follow(numbers: Sequence[str | None], index: int, new: str) -> dict[int, str]:
    """index번째 줄의 번호를 new로 고칠 때 뒤따라 고칠 줄 → 새 번호(§11-11). numbers는 같은 목록 후보의 지금 번호(문서 순서).

    - 같은 목록 = 같은 수준 · 같은 부모 아래, 고친 줄 뒤의 줄. 고친 값 다음부터 차례로 센다.
    - 고친 줄이 수준이나 부모를 바꾸면(6.2 → 6.1.1) 옛 목록은 빠진 자리부터 당겨 세고(6.3 → 6.2), 새 부모 아래 뒤 줄도 차례로 센다.
    - 다시 센 줄 아래의 줄(6.3.1)은 앞머리만 따라간다(6.2.1).
    - 목록 밖 번호(다른 부모·윗수준)가 나오거나 순번이 줄어들면 그 목록은 거기서 끝난다.
    고친 줄 자신과 번호가 그대로인 줄은 결과에 없다. 셀 수 없는 번호 꼴이면 빈 결과다.
    """
    new_parts = _split_parts(new)
    if new_parts is None or _read_count(new_parts[-1]) is None:
        return {}
    old_parts = _split_parts(numbers[index] or "")
    old_count = _read_count(old_parts[-1]) if old_parts is not None else None
    is_same_list = old_parts is not None and old_parts[:-1] == new_parts[:-1]
    lists = [
        _List(
            parent=new_parts[:-1], count=_read_count(new_parts[-1]) or 0, last_old=old_count if is_same_list else None,
            # 같은 목록 안에서 고친 줄은 그 아래 줄(6.2.1)도 데려간다
            renamed=(old_parts[-1], new_parts[-1]) if old_parts is not None and is_same_list else None,
        )
    ]
    if old_parts is not None and old_count is not None and not is_same_list:
        # 옛 목록은 고친 줄이 빠진 자리부터 다시 센다
        lists.append(_List(parent=old_parts[:-1], count=old_count - 1, last_old=old_count))
    changes: dict[int, str] = {}
    for position in range(index + 1, len(numbers)):
        number = numbers[position]
        parts = _split_parts(number) if number else None
        if number is None or parts is None:
            continue
        for group in lists:
            if not group.is_open:
                continue
            if parts[: group.depth - 1] != group.parent or len(parts) < group.depth:
                group.is_open = False  # 이 부모 아래가 아닌 번호 — 목록이 끝났다
                continue
            if len(parts) > group.depth:
                if group.renamed is not None and parts[group.depth - 1] == group.renamed[0]:
                    number = _replace_part(number, group.depth - 1, group.renamed[1])
                continue
            seen = _read_count(parts[-1])
            if seen is None or (group.last_old is not None and seen < group.last_old):
                group.is_open = False
                continue
            value = _format_count(group.count + 1, parts[-1])
            if value is None:
                group.is_open = False
                continue
            group.count, group.last_old, group.renamed = group.count + 1, seen, (parts[-1], value)
            number = _replace_part(number, group.depth - 1, value)
        if number != numbers[position]:
            changes[position] = number
        if not any(group.is_open for group in lists):
            break
    return changes


def plan_pull(numbers: Sequence[str | None], kept: int, absorbed: Sequence[str]) -> dict[int, str]:
    """합쳐 사라진 번호 뒤를 당긴다(11-23 명세 D1-R6) — numbers는 같은 목록 후보(사라진 줄은 뺌, 문서 순서), kept는 남은 줄, absorbed는
    사라진 줄의 번호. 사라진 번호 가운데 남은 줄과 같은 수준 · 같은 부모인 것이 없으면 빈 결과. 남은 줄 바로 뒤에 이어진 사라진 줄의 아래
    줄(5.3.1)은 남은 줄 아래로(5.2.1), 나머지는 plan_follow(numbers, kept, numbers[kept])가 차례로 당긴다. 바뀌는 줄만 돌려준다."""
    kept_parts = _split_parts(numbers[kept] or "")
    if kept_parts is None:
        return {}
    gone = [
        normalize_number(number) for number in absorbed
        if (parts := _split_parts(number)) is not None and len(parts) == len(kept_parts) and parts[:-1] == kept_parts[:-1]
    ]
    if not gone:
        return {}
    head = normalize_number(numbers[kept] or "")
    moved = list(numbers)
    for position in range(kept + 1, len(numbers)):
        number = numbers[position]
        if number is None:
            continue
        prefix = next((old for old in gone if normalize_number(number).startswith(old + ".")), None)
        if prefix is None:
            break
        moved[position] = head + number.strip()[len(prefix):]
    changes = {position: number for position, number in enumerate(moved) if number != numbers[position]}
    changes.update(plan_follow(moved, kept, moved[kept] or ""))
    return {position: number for position, number in sorted(changes.items()) if number != numbers[position]}


@dataclass(frozen=True)
class FlowLine:
    """번호 흐름의 줄 하나(원문 차례) — 벗긴 표 번호 잇기(plan_continue)가 본다. number는 번호 칸 값(get_number), table_id는 벗긴 표
    덩이 안이면 그 표(unwrap_order.find_line_table), 표 밖(띠 표 제목 줄 포함)이면 None. is_cell은 사람이 고치지 않은 숫자 칸 번호이고
    그 칸이 행에서 글이 있는 첫 칸인가(값 칸 "농도 | 5 | %"의 5는 아니다)."""

    number: str | None
    lang: str
    kind: str
    table_id: int | None = None
    is_cell: bool = False


def find_parent_number(lines: Sequence[FlowLine], index: int) -> str | None:
    """index번째 줄의 위 번호(11-23 명세 D1-R2) — 앞의 같은 언어 · 표 밖 숫자 번호 줄 가운데 마지막 줄. 그 줄이 제목이거나 한 마디면
    그 번호, 본문 번호(5.1)의 부모 번호(5)가 앞에 있으면 부모, 아니면 그 번호(5가 없는 문서의 5.2). "1)" · 점 기호 · 직접 번호는
    숫자 번호가 아니라 건너뛴다. 없으면 None. 끝 점은 뗀다. 프런트 continue-number-model findParentNumber가 사본이다."""
    lang = lines[index].lang
    outside = [
        (normalize_number(line.number), line.kind) for line in lines[:index]
        if line.number and line.lang == lang and line.table_id is None and get_section_level(line.number) > 0
    ]
    if not outside:
        return None
    last, kind = outside[-1]
    head = last.rpartition(".")[0]
    if kind == SECTION_KIND or not head:
        return last
    return head if any(number == head for number, _ in outside) else last


def _count_children(lines: Iterable[FlowLine], lang: str, parent: str) -> int:
    """lines 가운데 같은 언어의 parent.k 꼴 번호의 가장 큰 k — 없으면 0."""
    prefix = parent + "."
    counts = [
        int(rest) for line in lines
        if line.number and line.lang == lang
        for rest in [normalize_number(line.number).removeprefix(prefix)]
        if normalize_number(line.number).startswith(prefix) and rest.isascii() and rest.isdigit()
    ]
    return max(counts, default=0)


def plan_continue(lines: Sequence[FlowLine], table_id: int) -> dict[int, str]:
    """벗긴 표(table_id)의 숫자 칸 번호를 위 번호 아래로 잇는다(11-23 명세 D1-R1~R4) — 자리 → 새 번호, 바뀌는 줄만.

    표의 줄을 원문 차례로 보며 is_cell이고 숫자 번호인 줄만 — 한 마디("1")면 위 번호(find_parent_number) 아래 다음 순번(5.1), 여러
    마디("1.1")면 앞머리가 직전 한 마디 줄의 옛 번호일 때 그 줄의 새 번호로 앞머리만 바꾸고(5.1.1), 이미 "위 번호."로 시작하면 그대로.
    순번은 표 앞의 같은 언어 줄(표 안팎 모두 — 같은 제목 아래 앞 표 5.1–5.3 · 본문 5.1) 가운데 가장 큰 자식 순번 다음부터다(D1-R3).
    언어마다 따로 센다(한/영 번갈아 · 따로 문서 모두 제 언어 줄의 번호를 본다). 끝 점은 칸이 읽은 번호를 따른다. 위 번호가 없으면 그대로.
    프런트 continue-number-model planContinue가 사본이다(rule-cases.json).
    """
    first = next((index for index, line in enumerate(lines) if line.table_id == table_id), None)
    if first is None:
        return {}
    counts: dict[tuple[str, str], int] = {}
    last_single: dict[str, tuple[str, str]] = {}  # 언어 → 직전 한 마디 칸의 (옛 번호, 새 번호)
    changes: dict[int, str] = {}
    for index in range(first, len(lines)):
        line = lines[index]
        if line.table_id != table_id or not line.is_cell or not line.number or get_section_level(line.number) == 0:
            continue
        parent = find_parent_number(lines, index)
        if parent is None:
            continue
        number = line.number.strip()
        body = normalize_number(number)
        if body.startswith(parent + "."):
            continue
        head, _, rest = body.partition(".")
        if not rest:
            key = (line.lang, parent)
            if key not in counts:
                counts[key] = _count_children(lines[:first], line.lang, parent)
            counts[key] += 1
            new = f"{parent}.{counts[key]}"
            last_single[line.lang] = (head, new)
            changed = new + number[len(body):]
        else:
            single = last_single.get(line.lang)
            if single is None or single[0] != head:
                continue
            changed = single[1] + number[len(head):]
        if changed != line.number:
            changes[index] = changed
    return changes
