"""Batch 넓히기(사용자 결정 2026-12-15)의 낱말 셈 — 비슷함 갈래의 적중률(As-is 낱말 조각 가운데 To-be 문단에 든 비율)과 다시 볼 것(check — 빠지거나
더한 낱말에 부정어가 있거나 숫자가 다름). 셈만 하는 순수 모듈이고, 무엇이 후보인지는 exact_match.match_batch_paragraphs 하나가 정한다(G15).

낱말은 견줄 글(CompareLine.key — normalize_identity)을 casefold해 나눈다(대소문자를 보지 않는다). 한국어 낱말은 글자 2-gram으로 센다 — 조사 · 어미가
붙어 낱말째로는 거의 맞지 않는다(찾기의 Similar와 같은 생각, frontend lib/tree-search.ts).
"""

import math
import re
from collections.abc import Iterable, Sequence
from functools import lru_cache

from app.sop.unchanged_rules import CompareLine

_WORD = re.compile(r"\w+(?:'\w+)*")  # 낱말 — normalize_identity가 따옴표 꼴을 ' 하나로 모은 뒤라 don't는 한 낱말
_HANGUL = re.compile("[가-힣]")
# 부정어(d2) — 반대 뜻은 임베딩이 거의 못 가른다("Do not open" ≈ "Open"). 영어는 낱말째, 한국어는 낱말 안의 조각
NEGATION_WORDS = frozenset({"not", "no", "never", "none", "nor", "neither", "cannot", "without", "안", "못"})
NEGATION_KO_PARTS = ("않", "없", "금지", "불가", "못하")
HOME_LINE_SHARE = 0.5  # To-be 줄이 As-is 줄의 낱말을 이 비율 이상 품으면 그 줄의 짝(더한 낱말을 셀 줄) — 낮추면 먼 줄의 낱말까지 "더함"으로 센다


@lru_cache(maxsize=100_000)  # 줄 수천인 묶음 — 같은 글을 훑을 때마다 다시 나누지 않는다
def read_words(key: str) -> frozenset[str]:
    """견줄 글의 낱말(casefold)."""
    return frozenset(_WORD.findall(key.casefold()))


@lru_cache(maxsize=100_000)
def read_grams(key: str) -> frozenset[str]:
    """적중률을 세는 조각 — 한국어 낱말은 글자 2-gram(한 글자면 그 글자), 다른 낱말은 낱말째."""
    grams: set[str] = set()
    for word in read_words(key):
        if len(word) > 1 and _HANGUL.search(word):
            grams.update(word[at:at + 2] for at in range(len(word) - 1))
        else:
            grams.add(word)
    return frozenset(grams)


def gather_grams(lines: Iterable[CompareLine]) -> frozenset[str]:
    found: set[str] = set()
    for line in lines:
        found |= read_grams(line.key)
    return frozenset(found)


def count_needed(n_grams: int, hit: int) -> int:
    """적중률 hit(%)을 넘으려면 To-be 문단에 들어야 하는 조각 수 — 0이면 셀 것이 없다."""
    return math.ceil(n_grams * hit / 100 - 1e-9)


def to_percent(shared: int, n_grams: int) -> int:
    """적중률(%, 내림) — 화면 · 정렬에 쓴다. 판정은 조각 수(count_needed)로 한다."""
    return shared * 100 // n_grams if n_grams else 0


def is_negation(word: str) -> bool:
    if word in NEGATION_WORDS or word.endswith("n't"):
        return True
    return bool(_HANGUL.search(word)) and any(part in word for part in NEGATION_KO_PARTS)


def needs_check(asis: Sequence[CompareLine], tobe: Sequence[CompareLine]) -> bool:
    """다시 볼 것(d2) — As-is 낱말 가운데 To-be 문단에 없는 것(빠짐)이나, As-is 줄의 짝 To-be 줄에만 있는 것(더함)에 부정어가 있거나,
    As-is와 짝 줄의 숫자가 다르다. 짝 줄은 As-is 줄 하나의 낱말을 반 넘게 품은 To-be 줄 — 문단에 함께 있는 먼 줄의 낱말은 세지 않는다."""
    asis_words = frozenset().union(*(read_words(line.key) for line in asis))
    tobe_words = [read_words(line.key) for line in tobe]
    home: set[str] = set()
    for line in asis:
        words = read_words(line.key)
        if not words:
            continue
        least = max(1, math.ceil(len(words) * HOME_LINE_SHARE))
        for found in tobe_words:
            if len(words & found) >= least:
                home |= found
    missing = asis_words - frozenset().union(*tobe_words)
    added = home - asis_words
    if any(is_negation(word) for word in missing | added):
        return True
    return {word for word in asis_words if word.isdigit()} != {word for word in home if word.isdigit()}
