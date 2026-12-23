"""문단 번호 — 줄의 번호 범위 읽기(추출 신호 → 번호 칸), 내용이 시작하는 자리, 번역 짝의 번호 물려받기.

DB를 모르는 순수 함수다. 번호는 범위로 표시할 뿐 글자를 지우지 않는다 — 줄의 글(text)은 번호를 품은 채다.
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.sop.segment import NUMBER_CELL, NUMBERS_SIGNAL, TYPED_NUMBER_RE, is_blank_char

NUMBER_AUTO, NUMBER_TYPED = "auto", "typed"  # docx_reader의 번호 출처와 같은 값(테스트가 같음을 지킨다)
# 번호 없는 바꾼 조항(F8b)이 앞 다른 언어 조항에서 물려받은 번호 — 범위가 없다(number_len 0, 글자는 그대로 내용)
NUMBER_PAIR = "pair"
MAX_NUMBER_CHARS = 40  # units.number_read·number_set 열 길이
NUMBERED_KINDS = ("sentence", "heading", "cell_sentence")  # 번호 칸이 있는 단위 — 캡션·그림·표는 없다
SECTION_KIND = "heading"  # 절을 여는 줄 — 제목 스타일이거나 조항 번호만 있는 줄(segment.build_unit_drafts)
# 자동 번호 뒤에 같은 번호를 타자로 또 친 범위("6.1 6.1") — 앞쪽이 읽은 값이다
_DOUBLED_RE = re.compile(r"(.+?)\s+(\S+)")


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
    """번호 물려받기(F8b)가 보는 단위 하나 — 문서 순서로 넘긴다. number는 번호 칸 값이다."""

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
    """막 만든 단위(사람이 고치기 전)의 번호 칸 값."""
    read = columns.get("number_read")
    return read if isinstance(read, str) else None


def _read_label(label: str) -> str:
    stripped = label.strip()
    doubled = _DOUBLED_RE.fullmatch(stripped)
    if doubled is not None and doubled.group(1).rstrip(".") == doubled.group(2).rstrip("."):
        return doubled.group(1)
    return stripped


def get_content_start(text: str, hidden_len: int) -> int:
    """내용이 시작하는 자리 — 번호 범위와 뒤따르는 빈 글자 뒤. 내용이 남지 않으면 0(글 전체가 내용)."""
    start = hidden_len
    while start < len(text) and is_blank_char(text[start]):
        start += 1
    return start if hidden_len and start < len(text) else 0
