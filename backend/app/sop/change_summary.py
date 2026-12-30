"""줄 비교 계산(사용자 결정 2026-12-06 · 2026-12-11) — 행의 As-is 줄과 보낸 To-be 줄을 바뀌지 않음(N10)의 판정 · 줄 맞추기로 문단끼리
맺고(`unchanged_rules.judge_unchanged` · `align_with_judgement` — 견줄 글은 `normalize_identity`, 둘째 정규화 · 둘째 맞추기를 두지 않는다),
바뀐 문단 안은 낱말 차이로 [같음 · 빠짐 · 더함] 조각을 낸다. 이 계산은 여기 `build_change_paragraphs` 하나다(G15) — Compare 판의 줄과,
사람이 [Enter as Change summary]로 넣는 글(`build_change_segments`)이 같은 문단을 쓰고 화면은 계산하지 않는다. 순수 함수이고 저장하지
않는다(G9 — 사람이 누를 때만 mappings가 넣는다). 원문 글은 로그에 남기지 않는다.

실리는 To-be 줄은 그 행 As-is 줄과 맺은 줄(같은 글 · 경계 관대로 든 줄 · 내용어가 겹치는 차례 쌍)과 그 첫~끝 사이에 낀 짝 없는 줄뿐이다(검토
지적 2026-12-06 — 같은 섹션으로 간 다른 묶음의 글이 행마다 실리지 않게, N10 "To-be에 더 있는 줄은 따지지 않는다").

낱말은 글자 · 숫자 덩어리 하나(한국어는 어절 — 조사가 붙은 덩어리)와 문장부호 하나이고, 소수 · 범위(`0.5-0.78`)는 통째로 한 낱말이다. 한글 어절
하나가 다른 어절 하나로 바뀐 자리는 글자 차이로 한 번 더 나눈다(`저울을` → `저울의`가 어절째 바뀐 것처럼 보이지 않게).
"""

import hashlib
import json
import re
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Literal

from app.sop.excel_export import CELL_TEXT_LIMIT
from app.sop.icon_rules import insert_icon_marks
from app.sop.identity_text import fold_blanks
from app.sop.numbering import get_content_start
from app.sop.segment import NEUTRAL, is_blank_char, trim_blank_range
from app.sop.sheet_model import ChangeSegment, SegmentKind
from app.sop.unchanged_rules import (
    BASIS_CONTAINED,
    BASIS_SAME,
    MIN_CONTENT_RATIO,
    STATE_CHANGED,
    STATE_SAME,
    CompareLine,
    Judgement,
    Pair,
    TobeIndex,
    align_with_judgement,
    judge_unchanged,
)

KIND_SAME: SegmentKind = "same"
KIND_DEL: SegmentKind = "del"
KIND_ADD: SegmentKind = "add"
PARAGRAPH_BREAK = "\n"  # 문단 사이 — 같음 조각으로 넣는다
ELLIPSIS = "…"  # 줄인 자리 표지 — 같음 조각 안의 생략(CONTEXT_WORDS 밖)과 칸 글 상한에서 자른 뒤에 같은 글자를 쓴다(새 조각 갈래 없이 같음으로)
# 바뀐 곳 앞뒤로 남기는 같은 낱말 수(사용자 요청 2026-12-06 "앞뒤 2개 정도만, 나머지는 …") — 늘리면 맥락이 길어지고 칸이 다시 문서 전체에 가까워진다
CONTEXT_WORDS = 2
# 칸 글 상한(UTF-16 단위) — Excel 칸 하나의 한계에서 "…" 한 자리를 남긴다. 넘는 뒤쪽은 자른다(큰 섹션으로 보낸 행)
MAX_SUMMARY_UNITS = CELL_TEXT_LIMIT - len(ELLIPSIS)
# 두 문단의 낱말이 이만큼(SequenceMatcher.ratio, 0~1)도 겹치지 않으면 낱말 차이 대신 문단째 빠짐 + 더함 — 낮추면 남남인 두 문단이
# 같음 조각 몇 개로 잘게 섞이고, 높이면 낱말 몇 개만 고친 문단도 통째로 바뀐 것처럼 보인다
MIN_WORD_RATIO = 0.3
# 한글 어절 하나 ↔ 하나를 글자 차이로 나누는 하한(글자 ratio) — 어간이 같은 어절(`저울을` · `저울의` 0.67)만 나누고 남남인 어절은 통째로
MIN_CHAR_RATIO = 0.5
# 앞 갈래는 소수 · 천 단위 · 범위(0.5 · 1,000 · 0.5-0.78) — 숫자가 바뀌면 자릿수가 아니라 값째로 보인다
_NUMBER = r"\d+(?:[.,]\d+)*"
_TOKEN = re.compile(rf"{_NUMBER}(?:[-–~]{_NUMBER})+|\d+(?:[.,]\d+)+|\w+|[^\w\s]")
_HANGUL = re.compile("[가-힣]")
_LIST_NUMBER = re.compile(r"\d{1,2}([.)])\s+(?=\S)(?!\d+\.(?!\d))")  # 줄 앞의 차례 번호 — 날짜(`2026. 12. 31` · `26. 12. 31`)는 아니다
_LIST_MARK = re.compile(rf"^(?:{_LIST_NUMBER.pattern}|[-•·*]\s+(?=\S))")  # 차례 번호나 글머리


def get_display_text(line: CompareLine) -> str:
    """조각에 쓰는 줄 글 — 번호를 떼고(number_len), 글 속 아이콘 자리에 `[이름]`(없으면 `[icon]`), 앞뒤 빈 글자를 뺀다."""
    names = {str(token["md5"]): str(token["name"]) for token in line.icon_tokens if token.get("name")}
    text = insert_icon_marks(line.text, line.icon_tokens, names, start=get_content_start(line.text, line.number_len))
    kept = trim_blank_range(text, 0, len(text))
    return text[kept[0]:kept[1]] if kept is not None else ""


def _make(kind: SegmentKind, text: str) -> ChangeSegment:
    return ChangeSegment(kind=kind, text=text)


def _split_tokens(text: str) -> list[re.Match[str]]:
    return list(_TOKEN.finditer(text))


def _cut(text: str, tokens: Sequence[re.Match[str]], start: int, end: int) -> str:
    """낱말 [start, end)의 글 — 첫 낱말 앞(글 처음이면 0부터)에서 다음 낱말 앞까지라 낱말 뒤 빈칸이 함께 든다."""
    if start == end:
        return ""
    begin = 0 if start == 0 else tokens[start].start()
    finish = tokens[end].start() if end < len(tokens) else len(text)
    return text[begin:finish]


def _is_hangul_word(text: str) -> bool:
    return bool(_HANGUL.search(text))


def _diff_chars(old: str, new: str) -> list[ChangeSegment] | None:
    """한글 어절 하나 ↔ 하나의 글자 차이 — 어간이 달라 MIN_CHAR_RATIO보다 덜 겹치면 None(어절째 바꾼다). 뒤 빈칸은 새 글의 것."""
    old_core, new_core = old.rstrip(), new.rstrip()
    matcher = SequenceMatcher(None, old_core, new_core, autojunk=False)
    if matcher.ratio() < MIN_CHAR_RATIO:
        return None
    out: list[ChangeSegment] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            out.append(_make(KIND_SAME, new_core[j1:j2]))
            continue
        if i2 > i1:
            out.append(_make(KIND_DEL, old_core[i1:i2]))
        if j2 > j1:
            out.append(_make(KIND_ADD, new_core[j1:j2]))
    tail = new[len(new_core):]
    if tail:
        out.append(_make(KIND_SAME, tail))
    return out


def diff_words(old: str, new: str, *, contained: bool = False) -> list[ChangeSegment]:
    """맺은 두 문단의 낱말 차이 — 같은 낱말은 새 글(To-be)의 모습으로. 낱말이 MIN_WORD_RATIO보다 덜 겹치면 문단째 빠짐 + 줄바꿈 + 더함.
    contained(경계 관대로 맺은 줄 — As-is 글이 To-be 글 안에 통째로 든다)는 겹침이 적어도(긴 To-be 문단의 한 문장) 낱말 차이로 본다."""
    if not old or not new:
        return [_make(KIND_DEL, old)] if old else [_make(KIND_ADD, new)] if new else []
    old_tokens, new_tokens = _split_tokens(old), _split_tokens(new)
    matcher = SequenceMatcher(None, [m.group() for m in old_tokens], [m.group() for m in new_tokens], autojunk=False)
    if not contained and matcher.ratio() < MIN_WORD_RATIO:
        return [_make(KIND_DEL, old), _make(KIND_SAME, PARAGRAPH_BREAK), _make(KIND_ADD, new)]
    out: list[ChangeSegment] = []
    opcodes = matcher.get_opcodes()
    for at, (tag, i1, i2, j1, j2) in enumerate(opcodes):
        old_piece, new_piece = _cut(old, old_tokens, i1, i2), _cut(new, new_tokens, j1, j2)
        if tag == "equal":
            gap = old_piece[len(old_piece.rstrip()):]
            if at < len(opcodes) - 1 and gap and new_piece == new_piece.rstrip():
                new_piece += gap  # 새 글은 여기서 끝나도 뒤에 빠진 낱말이 온다 — 옛 글의 빈칸을 두어 낱말이 붙지 않게
            out.append(_make(KIND_SAME, new_piece))
            continue
        if tag == "replace" and i2 - i1 == 1 and j2 - j1 == 1 and _is_hangul_word(old_piece) and _is_hangul_word(new_piece):
            refined = _diff_chars(old_piece, new_piece)
            if refined is not None:
                out += refined
                continue
        if old_piece:
            out.append(_make(KIND_DEL, old_piece))
        if new_piece:
            out.append(_make(KIND_ADD, new_piece))
    return _merge(out)


def _merge(pieces: Sequence[ChangeSegment]) -> list[ChangeSegment]:
    """빈 조각을 빼고 이웃한 같은 갈래를 잇는다."""
    merged: list[ChangeSegment] = []
    for piece in pieces:
        if not piece.text:
            continue
        if merged and merged[-1].kind == piece.kind:
            merged[-1] = _make(piece.kind, merged[-1].text + piece.text)
        else:
            merged.append(piece)
    return merged


def _join_omitted(gap: str, *, before: bool, after: bool) -> str:
    """생략한 글 gap 자리에 놓을 글 — "…" 하나, 남긴 낱말과 빈 글자로 떨어져 있던 쪽(before · after)에만 빈칸 하나. 줄바꿈은 남기지 않는다."""
    lead = " " if before and gap and is_blank_char(gap[0]) else ""
    trail = " " if after and gap and is_blank_char(gap[-1]) else ""
    return lead + ELLIPSIS + trail


def _find_words(text: str) -> list[tuple[int, int]]:
    """빈 글자로 나뉜 덩어리(영어 낱말 · 한국어 어절, 붙은 문장부호 포함)의 [시작, 끝) — 맥락 낱말 수를 세는 단위. 낱말 차이의 토큰(_TOKEN)은
    문장부호 하나도 낱말이라 `Wear gloves.`의 마침표 하나를 "…"로 바꾸게 되어, 셀 때는 띄어 쓴 덩어리로 본다."""
    words: list[tuple[int, int]] = []
    start: int | None = None
    for at, char in enumerate(text):
        if is_blank_char(char):
            if start is not None:
                words.append((start, at))
                start = None
        elif start is None:
            start = at
    if start is not None:
        words.append((start, len(text)))
    return words


def _shorten_same(text: str, *, keep_head: bool, keep_tail: bool) -> str:
    """같음 조각 하나를 바뀐 곳 쪽의 낱말 CONTEXT_WORDS개씩만 남기고 가운데를 "…"로 — keep_head는 앞에 바뀐 곳이 있어 첫 낱말들을 남길 때,
    keep_tail은 뒤에 바뀐 곳이 있어 끝 낱말들을 남길 때. 남길 낱말이 다 들어가면(사이 조각은 2+2개 이하) 그대로. 남긴 낱말 앞뒤의 빈 글자
    (줄바꿈 포함)는 바뀐 곳에 붙은 맥락이라 그대로 둔다."""
    words = _find_words(text)
    head = CONTEXT_WORDS if keep_head else 0
    tail = CONTEXT_WORDS if keep_tail else 0
    if len(words) <= head + tail:
        return text
    start = words[head - 1][1] if head else 0
    end = words[len(words) - tail][0] if tail else len(text)
    return text[:start] + _join_omitted(text[start:end], before=bool(head), after=bool(tail)) + text[end:]


def shorten_segments(pieces: Sequence[ChangeSegment]) -> list[ChangeSegment]:
    """Change summary를 바뀐 곳 둘레로 줄인다(사용자 요청 2026-12-06) — 빠짐 · 더함은 그대로 다, 같음 조각은 바로 앞 · 뒤 바뀜 쪽의
    CONTEXT_WORDS 낱말만 남기고 나머지는 같음 조각 안의 "…" 하나(맨 앞 조각은 끝 낱말만, 맨 끝 조각은 첫 낱말만). 낱말은 띄어 쓴
    덩어리(_find_words)이고, 생략한 구간의 줄바꿈은 "…"에 묻힌다(문단 여럿을 건너뛰어도 "…" 한 번). 칸 글은 줄인 조각을 이은 글이다."""
    out: list[ChangeSegment] = []
    for at, piece in enumerate(pieces):
        if piece.kind != KIND_SAME:
            out.append(piece)
            continue
        changed_before = any(other.kind != KIND_SAME for other in pieces[:at])
        changed_after = any(other.kind != KIND_SAME for other in pieces[at + 1:])
        out.append(_make(KIND_SAME, _shorten_same(piece.text, keep_head=changed_before, keep_tail=changed_after)))
    return _merge(out)


def _count_units(text: str) -> int:
    """Excel처럼 UTF-16 단위로 센 길이."""
    return len(text) + sum(1 for char in text if ord(char) > 0xFFFF)


def _cap(pieces: Sequence[ChangeSegment]) -> list[ChangeSegment]:
    """칸 글 상한(MAX_SUMMARY_UNITS)을 넘는 뒤쪽을 자르고 같음 조각 "…"를 붙인다."""
    out: list[ChangeSegment] = []
    room = MAX_SUMMARY_UNITS
    for piece in pieces:
        size = _count_units(piece.text)
        if size <= room:
            out.append(piece)
            room -= size
            continue
        kept: list[str] = []
        used = 0
        for char in piece.text:
            width = 2 if ord(char) > 0xFFFF else 1
            if used + width > room:
                break
            kept.append(char)
            used += width
        if kept:
            out.append(_make(piece.kind, "".join(kept)))
        out.append(_make(KIND_SAME, ELLIPSIS))
        return _merge(out)
    return out


def cap_cell_text(text: str) -> str:
    """평문을 칸 글 상한에서 자른다 — 넘지 않으면 그대로."""
    return "".join(piece.text for piece in _cap([_make(KIND_SAME, text)])) if text else text


def _get_tobe_text(index: TobeIndex, at: int) -> str:
    """To-be 줄의 조각 글 — 같은 마디(TobeIndex)로 간 행이 많아도 줄마다 한 번만 짓는다."""
    found = index.shown.get(at)
    if found is None:
        found = index.shown[at] = get_display_text(index.lines[at])
    return found


def _find_partner_span(pairs: Sequence[Pair], judgement: Judgement) -> tuple[int, int] | None:
    """이 행의 As-is 줄과 맺은 To-be 줄들(같은 글 · 차례 쌍 · 경계 관대로 든 줄)의 첫 자리와 끝 자리 — 없으면 None."""
    found = [pair.tobe_index for pair in pairs if pair.asis_index is not None and pair.tobe_index is not None and pair.basis != BASIS_CONTAINED]
    found += [at for pair in pairs if pair.basis == BASIS_CONTAINED and pair.asis_index is not None for at in judgement.covers[pair.asis_index]]
    return (min(found), max(found)) if found else None


def _take_contained_run(pairs: Sequence[Pair], start: int, judgement: Judgement) -> int:
    """start부터 이어진 contained 쌍 가운데 든 To-be 줄이 겹치는 것까지의 끝(제외) — 한 To-be 문단으로 합쳐진 As-is 줄들을 한 번에 견준다."""
    covered = set(judgement.covers[pairs[start].asis_index or 0])
    end = start + 1
    while end < len(pairs) and pairs[end].basis == BASIS_CONTAINED and pairs[end].asis_index is not None:
        more = judgement.covers[pairs[end].asis_index or 0]
        if covered.isdisjoint(more):
            break
        covered.update(more)
        end += 1
    return end


ChangeKind = Literal["same", "changed", "added", "removed"]


@dataclass(frozen=True)
class ChangeParagraph:
    """맺은 문단 하나 — kind는 조각에서 읽은 갈래(빠짐만 removed · 더함만 added · 섞이면 changed)."""

    kind: ChangeKind
    segments: tuple[ChangeSegment, ...]
    asis_index: int | None = None  # 통째로 빠진 As-is 줄의 자리(견준 줄 목록에서) — 한 행의 다른 To-be에 있는 줄인지 가른다(unchanged.compare_row)


def _read_paragraph_kind(segments: Sequence[ChangeSegment]) -> ChangeKind:
    kinds = {piece.kind for piece in segments}
    if kinds == {KIND_DEL}:
        return "removed"
    if kinds == {KIND_ADD}:
        return "added"
    return "changed" if kinds & {KIND_DEL, KIND_ADD} else "same"


def build_change_paragraphs(
    asis_lines: Sequence[CompareLine], tobe: Sequence[CompareLine] | TobeIndex, *, output_lang: str | None = None,
) -> list[ChangeParagraph]:
    """맺은 문단들(보일 차례, 같은 문단도) — 이 계산은 이 함수 하나다(G15). As-is 줄(그 행이 덮는 보이는 내용 줄, 문서 차례)과 대상 줄을
    judge_unchanged · align_with_judgement로 맺는다. 줄이지 않은 조각을 낸다.

    - 맺기: 같은 글(닻)은 같음, 경계 관대로 맺은 줄(contained)은 낱말 차이보다 먼저 — 든 To-be 줄들과 견줘 문단만 나뉘었으면 같음, 차례 쌍은
      내용어가 MIN_CONTENT_RATIO 이상 겹칠 때만 맺어 낱말 차이, 짝 없는 As-is는 빠짐.
    - 더함: 짝 없는 To-be 줄은 이 행의 줄과 맺은 To-be 줄들의 첫~끝 사이에 낀 것만(_find_partner_span) — 그 밖은 같은 섹션으로 간 다른
      묶음 · 행의 글이라 싣지 않는다(N10 "To-be에 더 있는 줄은 따지지 않는다"). 맺은 줄이 하나도 없으면 As-is 줄 전부 빠짐.
    - output_lang: As-is 줄이 모두 neutral이면 이 언어의 To-be 줄과만 견준다(묶음 출력 언어 — 두 언어 제목이 함께 더함이 되지 않게).
    """
    index = tobe if isinstance(tobe, TobeIndex) else TobeIndex(tobe)
    judgement = judge_unchanged(asis_lines, index)
    pairs = align_with_judgement(
        asis_lines, index.lines, judgement, fallback_lang=output_lang or NEUTRAL, min_ratio=MIN_CONTENT_RATIO,
    )
    span = _find_partner_span(pairs, judgement)
    used: set[int] = set()
    found: list[ChangeParagraph] = []

    def add_paragraph(segments: Sequence[ChangeSegment], asis_index: int | None = None) -> None:
        merged = _merge(segments)
        if merged:
            found.append(ChangeParagraph(kind=_read_paragraph_kind(merged), segments=tuple(merged), asis_index=asis_index))

    def add_extra(at: int | None) -> None:
        """짝 없는 To-be 줄 — 맺은 줄들 사이에 끼었고 아직 쓰지 않았으면 더함."""
        if at is None or at in used or span is None or not span[0] <= at <= span[1]:
            return
        used.add(at)
        add_paragraph([_make(KIND_ADD, _get_tobe_text(index, at))])

    at = 0
    while at < len(pairs):
        pair = pairs[at]
        old = get_display_text(asis_lines[pair.asis_index]) if pair.asis_index is not None else ""
        if pair.basis == BASIS_CONTAINED and pair.asis_index is not None:
            end = _take_contained_run(pairs, at, judgement)
            run = pairs[at:end]
            covered = sorted({cover for item in run for cover in judgement.covers[item.asis_index or 0]} - used)
            used.update(covered)
            olds = " ".join(get_display_text(asis_lines[item.asis_index or 0]) for item in run)
            new = PARAGRAPH_BREAK.join(_get_tobe_text(index, cover) for cover in covered)
            add_paragraph(diff_words(olds, new, contained=True) if new else [_make(KIND_SAME, olds)])
            for item in run:
                add_extra(item.tobe_index)
            at = end
            continue
        if pair.tobe_index is not None and pair.tobe_index in used:
            if old:
                add_paragraph([_make(KIND_DEL, old)], pair.asis_index)
        elif pair.asis_index is None:
            add_extra(pair.tobe_index)
        elif pair.tobe_index is None:
            add_paragraph([_make(KIND_DEL, old)] if old else [], pair.asis_index)
        else:
            used.add(pair.tobe_index)
            new = _get_tobe_text(index, pair.tobe_index)
            add_paragraph([_make(KIND_SAME, new or old)] if pair.basis == BASIS_SAME and (new or old) else diff_words(old, new))
        at += 1
    return found


def join_change_paragraphs(paragraphs: Sequence[ChangeParagraph]) -> list[ChangeSegment]:
    """Change summary로 넣을 조각 — 바뀐 문단만, 문단마다 바뀐 곳 둘레로 줄여(shorten_segments) 줄바꿈으로 잇는다. 같은 문단은 싣지 않고 맥락을
    앞뒤 문단에서 끌어오지 않는다(사용자 결정 2026-12-11). 바뀐 문단이 없으면 빈 목록. 글은 MAX_SUMMARY_UNITS에서 자른다."""
    pieces: list[ChangeSegment] = []
    for paragraph in paragraphs:
        if paragraph.kind == KIND_SAME:
            continue
        if pieces:
            pieces.append(_make(KIND_SAME, PARAGRAPH_BREAK))
        pieces += shorten_segments(paragraph.segments)
    return _cap(_merge(pieces))


def build_change_segments(
    asis_lines: Sequence[CompareLine], tobe: Sequence[CompareLine] | TobeIndex, *, output_lang: str | None = None,
) -> list[ChangeSegment]:
    """두 쪽 줄에서 바로 — build_change_paragraphs를 join_change_paragraphs로 이은 조각."""
    return join_change_paragraphs(build_change_paragraphs(asis_lines, tobe, output_lang=output_lang))


def build_added_segments(lines: Sequence[CompareLine], *, output_lang: str) -> list[ChangeSegment]:
    """To-be에만 있는 글(실은 문단 · 새 줄)의 조각 — 모두 더함이고 줄 사이는 줄바꿈. 출력 언어와 neutral 줄만 싣고, 출력 언어 줄이 하나도 없으면 있는
    줄을 모두 싣는다. 글은 MAX_SUMMARY_UNITS에서 자른다."""
    if any(line.lang == output_lang for line in lines):
        lines = [line for line in lines if line.lang in (output_lang, NEUTRAL)]
    pieces: list[ChangeSegment] = []
    for text in filter(None, map(get_display_text, lines)):
        if pieces:
            pieces.append(_make(KIND_SAME, PARAGRAPH_BREAK))
        pieces.append(_make(KIND_ADD, text))
    return _cap(_merge(pieces))


def hash_compare_lines(asis_lines: Sequence[CompareLine], tobe_lines: Sequence[CompareLine]) -> str:
    """두 쪽 글의 해시 — 넣은 글이 그 뒤 원문이 바뀐 것인지(⚠) 견준다. 번호와 아이콘 이름은 빼고 글만 본다 — 앞 문단이 늘어 번호만 밀리거나
    아이콘에 이름을 붙였다고 ⚠가 뜨지 않게. 줄 경계와 빈칸도 보지 않는다 — 줄을 나누거나 붙인 것은 글이 바뀐 것이 아니다."""
    sides = [
        fold_blanks(" ".join(line.text[get_content_start(line.text, line.number_len):] for line in lines)).replace(" ", "")
        for lines in (asis_lines, tobe_lines)
    ]
    return hashlib.sha256(json.dumps(sides, ensure_ascii=False).encode()).hexdigest()


# --- 넣은 글의 조각 (mappings.change_summary_segments) ---


def dump_segments(segments: Iterable[ChangeSegment]) -> list[list[str]]:
    """DB에 담는 꼴 — [[갈래, 글], …]."""
    return [[piece.kind, piece.text] for piece in segments]


def read_segments(stored: Sequence[Sequence[str]] | None) -> tuple[ChangeSegment, ...]:
    """dump_segments의 거꾸로 — 없으면 빈 목록(평문)."""
    return tuple(ChangeSegment(kind=kind, text=text) for kind, text in stored or ())  # type: ignore[arg-type] -- 서버가 쓴 갈래 글


def join_shown_summaries(state: str | None, items: Iterable[tuple[str, Sequence[ChangeSegment]]]) -> tuple[str, list[ChangeSegment]]:
    """행의 상태에 맞는 Change summary — 바뀐 행은 넣은 글 전부. 글이 같은 행은 사람이 쓴 글만(사용자 결정 2026-12-29 — 채우기의 N/A 등),
    바뀌었을 때 비교에서 넣어 둔 글(조각이 남은 글)은 보이지 않는다. 판정하지 않는 행(Deleted · 미배정)은 빈칸. Excel 칸과 화면 카드가 함께 쓴다."""
    return join_summaries(list_shown_summaries(state, items))


def list_shown_summaries(state: str | None, items: Iterable[tuple[str, Sequence[ChangeSegment]]]) -> list[tuple[str, Sequence[ChangeSegment]]]:
    """join_shown_summaries가 이을 글들 — 한 행에 To-be가 여럿이면 To-be마다의 상태로 따로 고른 뒤 한꺼번에 잇는다(export_rows.RowSource)."""
    if state == STATE_CHANGED:
        return list(items)
    if state == STATE_SAME:
        return [(text, ()) for text, segments in items if not segments]
    return []


def _bare_line(line: str) -> str:
    """앞 번호 · 글머리를 뺀 글 — 두 To-be에서 번호만 다른 같은 줄을 알아본다."""
    return _LIST_MARK.sub("", line, count=1)


@dataclass
class _PlaceUnit:
    """To-be마다 다른 글에서 함께 견주는 한 덩이 — 보통 한 줄, 색 있는 비교 글은 통째로."""

    text: str
    segments: Sequence[ChangeSegment]
    places: set[int]
    labels: dict[str, None]


def _list_place_units(items: Sequence[tuple[str, Sequence[ChangeSegment], str]]) -> list[_PlaceUnit]:
    """글을 줄로 나눠 같은 줄끼리 모은다 — 모든 To-be에 있는 줄이 먼저, 저마다 To-be 차례 · 줄 차례다. 한 글 안에서 되풀이한 줄은 둘째는 둘째끼리
    견준다(소제목마다 같은 말을 쓴 글에서 줄을 잃지 않게)."""
    coloured = {text.strip(): segments for text, segments, _ in items if segments and text.strip()}
    found: dict[tuple[bool, str, int], _PlaceUnit] = {}
    for at, (text, _, label) in enumerate(items):
        kept = text.strip()
        is_whole = kept in coloured
        seen: Counter[str] = Counter()
        for line in [kept] if is_whole else filter(None, map(str.strip, kept.split(PARAGRAPH_BREAK))):
            bare = line if is_whole else _bare_line(line)
            unit = found.setdefault((is_whole, bare, seen[bare]), _PlaceUnit(line, coloured.get(kept, ()), set(), {}))
            seen[bare] += 1
            unit.places.add(at)
            if label:
                unit.labels[label] = None
    return sorted(found.values(), key=lambda unit: len(unit.places) < len(items))


def join_place_texts(items: Iterable[tuple[str, Sequence[ChangeSegment], str]]) -> tuple[str, list[ChangeSegment]]:
    """To-be마다 다른 글을 Excel 칸 하나로(사용자 결정 2026-12-31) — (글, 조각, To-be 이름)을 줄마다 견준다. 모든 To-be에 있는 줄은 맨 위에 한 번만
    괄호 없이, 나머지 줄은 그 줄이 든 To-be를 모두 ` (이름, 이름)`으로 붙인다(비어 있는 To-be가 있으면 모두가 아니다). 앞 번호는 빼고 견주고, 모든 줄이
    번호 글이면 1부터 다시 매긴다. 괄호는 색이 없고, 상한에서 자르는 것은 괄호까지 붙인 뒤다. 이 글은 Excel 칸의 것이다 — 카드와 저장하는 글은
    join_summaries · join_justifications를 쓴다(괄호가 사람의 글에 섞이지 않게)."""
    given = list(items)
    units = _list_place_units(given)
    marks = [None if unit.segments else _LIST_NUMBER.match(unit.text) for unit in units]
    is_numbered = None not in marks
    pieces: list[ChangeSegment] = []
    for at, (unit, mark) in enumerate(zip(units, marks, strict=True)):
        if at:
            pieces.append(_make(KIND_SAME, PARAGRAPH_BREAK))
        text = f"{at + 1}{mark[1]} {_bare_line(unit.text)}" if is_numbered and mark is not None else unit.text
        pieces += unit.segments or [_make(KIND_SAME, text)]
        if unit.labels and len(unit.places) < len(given):
            pieces.append(_make(KIND_SAME, f" ({', '.join(unit.labels)})"))
    capped = _cap(_merge(pieces))
    return "".join(piece.text for piece in capped), capped if any(unit.segments for unit in units) else []


def join_summaries(items: Iterable[tuple[str, Sequence[ChangeSegment]]]) -> tuple[str, list[ChangeSegment]]:
    """한 행을 덮는 매핑 행들의 넣은 글을 하나로 — 같은 글은 한 번만 줄바꿈으로 잇는다. 조각이 남은 글이 하나라도 있으면 조각 목록도(평문은 같음
    조각으로) 낸다, 없으면 빈 목록. 이은 글도 칸 글 상한에서 자른다(_cap) — 행마다는 상한 안이어도 여럿을 이으면 넘어 Excel을 못 쓰게 된다.
    Excel 칸과 화면 카드가 함께 쓴다."""
    distinct: dict[str, Sequence[ChangeSegment]] = {}
    for text, segments in items:
        kept = text.strip()
        if kept and (kept not in distinct or not distinct[kept]):
            distinct[kept] = segments
    text = PARAGRAPH_BREAK.join(distinct)
    if not any(distinct.values()):
        return cap_cell_text(text), []
    pieces: list[ChangeSegment] = []
    for at, (part, segments) in enumerate(distinct.items()):
        if at:
            pieces.append(_make(KIND_SAME, PARAGRAPH_BREAK))
        pieces += segments or [_make(KIND_SAME, part)]
    capped = _cap(_merge(pieces))
    return "".join(piece.text for piece in capped), capped
