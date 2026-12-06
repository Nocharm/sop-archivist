"""Change summary 계산(사용자 결정 2026-12-06) — 행의 As-is 줄과 보낸 To-be 섹션 줄을 바뀌지 않음(N10)의 판정 · 줄 맞추기로 문단끼리
맺고(`unchanged_rules.judge_unchanged` · `align_with_judgement` — 견줄 글은 `normalize_identity`, 둘째 정규화 · 둘째 맞추기를 두지 않는다),
바뀐 문단 안은 낱말 차이로 [같음 · 빠짐 · 더함] 조각을 낸다. 이 계산은 여기 `build_change_segments` 하나다(G15) — Excel 칸(서식 있는 글)과
미리보기가 같은 조각을 쓰고 화면은 계산하지 않는다. 순수 함수이고 저장하지 않는다(G9). 원문 글은 로그에 남기지 않는다.

낱말은 글자 · 숫자 덩어리 하나(한국어는 어절 — 조사가 붙은 덩어리)와 문장부호 하나다. 한글 어절 하나가 다른 어절 하나로 바뀐 자리는 글자
차이로 한 번 더 나눈다(`저울을` → `저울의`가 어절째 바뀐 것처럼 보이지 않게).
"""

import re
from collections.abc import Sequence
from difflib import SequenceMatcher

from app.sop.excel_export import CELL_TEXT_LIMIT
from app.sop.icon_rules import insert_icon_marks
from app.sop.numbering import get_content_start
from app.sop.segment import trim_blank_range
from app.sop.sheet_model import ChangeSegment, SegmentKind
from app.sop.unchanged_rules import (
    BASIS_CONTAINED,
    BASIS_SAME,
    CompareLine,
    Pair,
    TobeIndex,
    align_with_judgement,
    judge_unchanged,
)

KIND_SAME: SegmentKind = "same"
KIND_DEL: SegmentKind = "del"
KIND_ADD: SegmentKind = "add"
PARAGRAPH_BREAK = "\n"  # 문단 사이 — 같음 조각으로 넣는다
ELLIPSIS = "…"
# 칸 글 상한(UTF-16 단위) — Excel 칸 하나의 한계에서 "…" 한 자리를 남긴다. 넘는 뒤쪽은 자른다(큰 섹션으로 보낸 행)
MAX_SUMMARY_UNITS = CELL_TEXT_LIMIT - len(ELLIPSIS)
# 두 문단의 낱말이 이만큼(SequenceMatcher.ratio, 0~1)도 겹치지 않으면 낱말 차이 대신 문단째 빠짐 + 더함 — 낮추면 남남인 두 문단이
# 같음 조각 몇 개로 잘게 섞이고, 높이면 낱말 몇 개만 고친 문단도 통째로 바뀐 것처럼 보인다
MIN_WORD_RATIO = 0.3
# 한글 어절 하나 ↔ 하나를 글자 차이로 나누는 하한(글자 ratio) — 어간이 같은 어절(`저울을` · `저울의` 0.67)만 나누고 남남인 어절은 통째로
MIN_CHAR_RATIO = 0.5
_TOKEN = re.compile(r"\w+|[^\w\s]")
_HANGUL = re.compile("[가-힣]")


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


def diff_words(old: str, new: str) -> list[ChangeSegment]:
    """맺은 두 문단의 낱말 차이 — 같은 낱말은 새 글(To-be)의 모습으로. 낱말이 MIN_WORD_RATIO보다 덜 겹치면 문단째 빠짐 + 줄바꿈 + 더함."""
    if not old or not new:
        return [_make(KIND_DEL, old)] if old else [_make(KIND_ADD, new)] if new else []
    old_tokens, new_tokens = _split_tokens(old), _split_tokens(new)
    matcher = SequenceMatcher(None, [m.group() for m in old_tokens], [m.group() for m in new_tokens], autojunk=False)
    if matcher.ratio() < MIN_WORD_RATIO:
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


def _diff_pair(pair: Pair, asis_lines: Sequence[CompareLine], tobe_lines: Sequence[CompareLine]) -> list[ChangeSegment]:
    """맺은 쌍 하나의 조각 — 같은 글(닻)은 같음, 차례 · 경계 관대로 맺은 쌍은 낱말 차이, 짝 없는 As-is는 빠짐(경계 관대로 맺은 줄은 To-be에
    글이 들어 있어 같음), 짝 없는 To-be는 더함."""
    old = get_display_text(asis_lines[pair.asis_index]) if pair.asis_index is not None else ""
    new = get_display_text(tobe_lines[pair.tobe_index]) if pair.tobe_index is not None else ""
    if pair.basis == BASIS_SAME:
        return [_make(KIND_SAME, new or old)] if new or old else []
    if old and new:
        return diff_words(old, new)
    if old:
        return [_make(KIND_SAME if pair.basis == BASIS_CONTAINED else KIND_DEL, old)]
    return [_make(KIND_ADD, new)] if new else []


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


def build_change_segments(asis_lines: Sequence[CompareLine], tobe: Sequence[CompareLine] | TobeIndex) -> list[ChangeSegment]:
    """Change summary 조각 — 이 계산은 이 함수 하나다(G15). As-is 줄(그 행이 덮는 보이는 내용 줄, 문서 차례)과 대상 섹션 줄(마디와 그 아래
    전부 — unchanged.CompareInputs.list_tobe_lines)을 judge_unchanged · align_with_judgement로 맺어, 쌍의 보일 차례대로 문단 조각을 줄바꿈으로
    잇는다. 빠짐 · 더함이 하나도 없으면(같음) 빈 목록. 글은 MAX_SUMMARY_UNITS에서 자른다.

    "바뀌지 않음"의 실효 상태(사람이 뒤집은 값)는 부르는 쪽이 본다 — 같음인 행은 이 함수를 부르지 않고 빈칸이다(U4).
    """
    index = tobe if isinstance(tobe, TobeIndex) else TobeIndex(tobe)
    tobe_lines = index.lines
    judgement = judge_unchanged(asis_lines, index)
    pieces: list[ChangeSegment] = []
    for pair in align_with_judgement(asis_lines, tobe_lines, judgement):
        paragraph = _diff_pair(pair, asis_lines, tobe_lines)
        if not paragraph:
            continue
        if pieces:
            pieces.append(_make(KIND_SAME, PARAGRAPH_BREAK))
        pieces += paragraph
    merged = _merge(pieces)
    if all(piece.kind == KIND_SAME for piece in merged):
        return []
    return _cap(merged)
