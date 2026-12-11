"""같은 글 정규화 — 번호 · 글머리 · 공백 · 따옴표와 대시 모양 · 끝 마침표만 다른 두 글을 같은 글로 본다.

"바뀌지 않음" 판정과 추천이 이 함수 하나를 쓴다(둘째 정규화를 만들지 않는다). 화면 사본은
frontend lib/identity-text.ts normalizeIdentity(사례 rule-cases.json identity_text) — 규칙을 바꾸면 scripts.dump_rule_cases로 다시 뽑는다.
대소문자는 접지 않는다(글의 일부다). 언어가 다른 글은 견주지 않는다 — 열쇠는 get_identity_key.
"""

import re

from app.sop.numbering import get_content_start
from app.sop.segment import INVISIBLE_CHARS, TYPED_NUMBER_RE, is_blank_char

IDENTITY_MIN_CHARS = 5  # 정규화한 글의 보이는 글자 수 하한 — 이보다 짧으면("없음" · "N/A" · "기록한다") 같은 글 제안을 하지 않는다(사용자 결정 D6)
# 따옴표 · 대시의 모양 — 굽은 것과 곧은 것, 길이가 다른 줄표를 한 글자로 본다(Word 자동 고침이 문서마다 다르게 바꾼다)
_SHAPES = str.maketrans({
    "‘": "'", "’": "'", "‚": "'", "‛": "'",
    "“": '"', "”": '"', "„": '"', "‟": '"',
    "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-", "−": "-",
})
_BULLETS = "•·■▪◦●○□◆※*"  # 글머리 기호 — 뒤에 띄어쓰기가 없어도 뗀다. 줄표(-)는 띄어쓰기가 뒤따를 때만("-5 °C"는 부호다)
# 견줄 때만 떼는 앞머리 — 번호 칸 정규식(segment.TYPED_NUMBER_RE, "1.1" · "1.")이 읽지 않는 타자 꼴 "C-1" · "a)" · "(1)" · "가)" · "①".
# 번호 칸 · 쪼개기는 이 꼴을 번호로 읽지 않는다(TYPED_NUMBER_RE를 넓히지 않는다 — 넓히면 올린 문서의 번호 칸과 문장 경계가 바뀐다).
# 대문자 머리만 받는다("pH-7 buffer"의 pH는 낱말), 글자 + 점("A. Smith")은 받지 않는다. 단계 라벨은 글자 하나 + 두 자리까지("C-1" · "C-1-2") —
# 글자 둘 이상이나 세 자리("TK-101" · "V-730")는 설비 번호라 글의 일부다(넓히면 탱크가 다른 문장이 같은 글이 되어 Batch로 나간다).
# "P-1" 같은 짧은 설비 번호는 꼴로 단계 라벨과 가를 수 없어 라벨로 본다
_LEAD_LABEL_RE = re.compile(
    r"[A-Z]-[0-9]{1,2}(?:[.\-][0-9]{1,2})*\.?(?= |$)"
    r"|\(?(?:[0-9]{1,3}|[A-Za-z]|[가나다라마바사아자차카타파하])\)"
    r"|[①-⑳]"
)
# 0으로 시작하는 소수("0.1 N 염산")는 값이다 — 조항 번호와 꼴이 같아 번호 칸도 번호로 읽지만, 견줄 때만 글로 둔다(문단 나누기 · 조작은
# 읽은 번호 그대로). "2.5 mL"는 조항 "2.5"와 꼴로 가를 수 없어 번호로 본다
_ZERO_DECIMAL_RE = re.compile(r"0\.[0-9]+")


def fold_blanks(text: str) -> str:
    """앞뒤 빈 글자를 떼고 겹친 빈 글자를 띄어쓰기 하나로 — 보이지 않는 글자(폭 없는 공백)는 틈이 아니라 없는 글자다."""
    out: list[str] = []
    has_gap = False
    for ch in text:
        if ch in INVISIBLE_CHARS:
            continue
        if is_blank_char(ch):
            has_gap = True
            continue
        if has_gap and out:
            out.append(" ")
        has_gap = False
        out.append(ch)
    return "".join(out)


def _drop_lead(text: str) -> str | None:
    """글 앞의 글머리 기호나 번호 하나를 뗀 나머지 — 없으면 None."""
    head = text[:1]
    if (head and head in _BULLETS) or (head == "-" and text[1:2] in ("", " ")):
        return text[1:].lstrip(" ")
    label = TYPED_NUMBER_RE.match(text) or _LEAD_LABEL_RE.match(text)
    if label is None or _ZERO_DECIMAL_RE.fullmatch(label.group()):
        return None
    return text[label.end():].lstrip(" ")


def get_compare_number_len(text: str, number_len: int) -> int:
    """보통 줄을 견줄 때 뗄 번호 범위 — 번호 칸에 든 것이 0으로 시작하는 소수면 0(글의 일부), 아니면 number_len 그대로."""
    return 0 if _ZERO_DECIMAL_RE.fullmatch(text[:number_len].strip()) else number_len


def _drop_closing_period(text: str) -> str:
    return text[:-1].rstrip(" ") if text.endswith(".") and len(text) > 1 else text


def normalize_wording(text: str) -> str:
    """가벼운 정규화 — 글머리 기호, 앞뒤와 겹친 빈 글자, 따옴표 · 대시 모양, 끝 마침표 하나만 뗀다. 앞 번호 · 라벨은 글의 일부로 둔다.

    normalize_identity로는 같지만 이 글이 다르면 앞머리(번호 · "C-1" 같은 라벨)만 다른 것이다 — 번호를 다시 매긴 같은 문장일 수도,
    "P-1"처럼 짧은 설비 번호가 다른 문장일 수도 있다.
    """
    body = fold_blanks(text.translate(_SHAPES))
    while body[:1] and (body[:1] in _BULLETS or (body[:1] == "-" and body[1:2] == " ")) and body[1:].lstrip(" "):
        body = body[1:].lstrip(" ")
    return _drop_closing_period(body)


def normalize_identity(text: str, number_len: int = 0) -> str:
    """견줄 글 — 앞 번호 · 글머리 기호, 앞뒤와 겹친 빈 글자, 따옴표 · 대시 모양, 끝 마침표 하나를 뗀다.

    number_len은 단위 글 앞에서 번호 칸으로 간 글자 수(numbering.get_hidden_len)다 — numbering.strip_number와 같은 뜻으로 그 범위를 먼저 뗀다.
    번호 칸이 읽지 않은 타자 번호("1.1" · "C-1" · "a)" · "①")와 글머리 기호는 꼴로 뗀다. 떼면 아무것도 남지 않는 번호 · 기호는
    글 그 자체라 그대로 둔다("5.1"과 "5.2"만 든 두 칸이 같은 빈 글이 되지 않게).
    """
    body = fold_blanks(text[get_content_start(text, number_len):].translate(_SHAPES))
    while rest := _drop_lead(body):
        body = rest
    return _drop_closing_period(body)


def get_identity_key(lang: str, text: str, number_len: int = 0) -> tuple[str, str]:
    """같은 글을 가르는 열쇠 — 언어끼리만 견준다(한글 문서의 "GMP"와 영어 문서의 "GMP"는 다른 글이다)."""
    return lang, normalize_identity(text, number_len)


def normalize_stop_phrase(text: str) -> str:
    """제외 문구를 저장 · 견주는 꼴 — 정규화한 글의 대소문자를 접는다("N/A" = "n/a")."""
    return normalize_identity(text).casefold()


def is_identity_too_weak(normalized: str, stop_phrases: frozenset[str]) -> bool:
    """정규화한 글이 같은 글 제안을 하기에 너무 약한가 — 보이는 글자가 IDENTITY_MIN_CHARS보다 적거나, 글자 없이
    숫자 · 기호뿐이거나, 호출부가 넘긴 제외 문구다(저장 꼴은 normalize_stop_phrase). 손으로 고르기는 막지 않는다(제안만 하지 않는다)."""
    visible = [ch for ch in normalized if not is_blank_char(ch)]
    if len(visible) < IDENTITY_MIN_CHARS or not any(ch.isalpha() for ch in visible):
        return True
    return normalized.casefold() in stop_phrases
