"""섹션 추천 순위 — 글자 3-gram TF-IDF 코사인으로 As-is 묶음마다 To-be 섹션 후보를 고른다(N08). DB를 모르는 순수 함수다.

- 점수 글은 build_group_score_text · build_section_score_text 두 함수만 짓는다(G15) — 묶음 쪽은 보이는 언어의 내용 줄
  (asis_groups.pick_visible_lines · is_content_line)에서 번호를 떼고(numbering.get_content_start), 섹션 쪽은
  tobe_tree.build_section_text의 줄을 쓴다. 글 속 아이콘은 자리(icon_tokens)만 있고 글에 글자가 없어 떼어 견준 것과 같다(N10과 다르다).
- 묶음 색인(build_section_index)은 역색인(gram → 섹션 · 가중치)을 numpy 배열(CSR 꼴)로 둔다 — scipy 없이, 묶음 하나의 순위가
  배열 몇 번의 계산으로 끝나게.
- 앞 묶음(find_prev_target)은 사람이 확정한 매핑만 본다 — 풀이는 mapping_rules.resolve_targets 하나다(G15).
- 점수는 이 모듈 밖으로 나가지 않는다 — rank_sections는 (마디 id, 근거 꼬리표)만 낸다(G8 · N8-AC4). 임계값은 없고 순위만 낸다.
"""

import math
from collections import Counter
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol, TypeVar

import numpy as np

from app.sop.asis_groups import is_content_line, pick_visible_lines
from app.sop.constants import TARGET_NODE
from app.sop.identity_text import normalize_wording
from app.sop.mapping_rules import MappingRow, SourceKey, SourceRef, resolve_targets
from app.sop.numbering import get_content_start
from app.sop.tobe_tree import MergedTitle, build_section_text, pick_text_lang

NGRAM = 3  # 글자 n-gram 길이(공백 포함) — 실사례에서 미리 잰 값(01-evidence §2)이 3이다
GROUP_TEXT_MAX_CHARS = 2000  # 묶음 점수 글 길이 — 넘으면 자른다
SECTION_TEXT_MAX_CHARS = 3000  # 섹션 점수 글 길이 — 넘으면 자른다
TITLE_REPEAT = 2  # 제목을 몇 번 넣나 — 제목이 본문 한 줄보다 무겁게
# df(g) > 0.3N인 gram은 색인에서 뺀다 [B] — 흔한 조각이라 순위에 거의 영향이 없고, 긴 목록을 더하는 시간이 크다.
# 섹션이 COMMON_GRAM_MIN_SECTIONS보다 적으면 빼지 않는다 — 작은 묶음에서는 둘 · 셋에만 든 조각도 가르는 힘이 있고, 시간도 들지 않는다
COMMON_GRAM_RATIO = 0.3
COMMON_GRAM_MIN_SECTIONS = 50
PREV_BONUS = 0.3  # 앞 묶음이 간 섹션에 더하는 몫(이 묶음 최고점에 곱한다) [D]
RECOMMEND_LIMIT = 3  # 화면에 보이는 추천 수(숫자 글쇠 1 · 2 · 3)
AI_CANDIDATE_LIMIT = 8  # AI 순위(N12)에 넘기는 후보 수
BASIS_TEXT, BASIS_PREV, BASIS_AI = "text", "prev", "ai"
BASES = (BASIS_TEXT, BASIS_PREV, BASIS_AI)


# --- 점수 글 (N8-R1) ---


class ScoreLine(Protocol):
    """묶음 점수 글이 읽는 As-is 줄 칸 — ORM 행(models.AsisLine)과 시험의 가짜 줄이 함께 맞춘다."""

    kind: str
    lang: str
    text: str
    is_noise: bool
    number_hidden_len: int


class ScoreNode(Protocol):
    @property
    def is_section(self) -> bool: ...

    @property
    def title_ko(self) -> str: ...

    @property
    def title_en(self) -> str: ...


class ScoreSectionLine(Protocol):
    @property
    def lang(self) -> str: ...

    @property
    def order_index(self) -> int: ...

    @property
    def text(self) -> str: ...


NodeT = TypeVar("NodeT", bound=ScoreNode)
LineT = TypeVar("LineT", bound=ScoreSectionLine)


def normalize_score_text(text: str) -> str:
    """견줄 꼴 — 같은 글 정규화(identity_text.normalize_wording, 빈 글자도 하나로 접는다) 뒤 소문자."""
    return normalize_wording(text).lower()


def _join_score_text(title: str, body: Iterable[str], max_chars: int) -> str:
    pieces = [normalize_score_text(title)] * TITLE_REPEAT + [normalize_score_text(text) for text in body]
    return " ".join(piece for piece in pieces if piece)[:max_chars]


def build_group_score_text(lines: Sequence[ScoreLine], lang: str) -> str:
    """묶음 점수 글 — 제목(보이는 첫 내용 줄, 번호 뗌)을 두 번, 그다음 나머지 내용 줄(번호 뗌), GROUP_TEXT_MAX_CHARS에서 자른다.

    lines는 그 묶음의 줄 전부(문서 차례)다. 보이는 언어는 pick_visible_lines가 정한다(출력 언어 줄이 없으면 다른 언어 줄).
    그림 · 캡션 · 잡음 · 표 자리 줄은 is_content_line이 뺀다. 제목 줄을 본문에 한 번 더 넣지 않는다(두 번만 센다).
    """
    content = [line for line, _ in pick_visible_lines(lines, lang) if is_content_line(line)]
    texts = [line.text[get_content_start(line.text, line.number_hidden_len):] for line in content]
    if not texts:
        return ""
    return _join_score_text(texts[0], texts[1:], GROUP_TEXT_MAX_CHARS)


def build_section_score_text(
    node: NodeT,
    lang: str,
    get_children: Callable[[NodeT], Iterable[NodeT]],
    get_lines: Callable[[NodeT], Iterable[LineT]],
    *,
    merged_titles: Mapping[int, Sequence[MergedTitle]] | None = None,
) -> str:
    """섹션 점수 글 — 섹션 제목을 두 번, 그다음 섹션 글(tobe_tree.build_section_text — 합친 섹션의 제목 줄까지, 1차 C4)의 줄,
    SECTION_TEXT_MAX_CHARS에서 자른다.

    그 언어의 제목 · 줄이 없으면 다른 언어의 것을 쓴다(한 언어만 있는 To-be 문서).
    """
    title = (node.title_ko if lang == "ko" else node.title_en) or (node.title_en if lang == "ko" else node.title_ko)
    # 언어는 저장된 줄로만 고른다(합친 제목 하나가 다른 언어 대신 보이기를 막지 않게 — pick_text_lang), 제목은 고른 언어의 것만 더한다
    shown = pick_text_lang(build_section_text(node, None, get_children, get_lines), lang)
    lines = build_section_text(node, shown, get_children, get_lines, merged_titles=merged_titles)
    return _join_score_text(title, (line.text for line in lines), SECTION_TEXT_MAX_CHARS)


# --- n-gram (N8-R2) ---


def count_grams(text: str) -> Counter[str]:
    """글자 3-gram 수 — text는 normalize_score_text를 거친 글이다(공백은 하나로 접혀 gram에 든다). 3자보다 짧으면 글 하나가 gram이다."""
    if len(text) < NGRAM:
        return Counter([text]) if text else Counter()
    # 세 글자씩 어긋난 zip을 잇는 꼴이 C에서 돈다 — 자르기 생성식보다 빠르다(섹션 1,500개 × 3,000자에서 색인 시간의 큰 몫)
    return Counter(map("".join, zip(text, text[1:], text[2:], strict=False)))


def compute_idf(n_sections: int, df: int) -> float:
    """idf(g) = ln((N + 1) / (df(g) + 1)) + 1 — 모든 섹션에 든 gram도 0이 되지 않는다(매끄럽게 한 꼴)."""
    return math.log((n_sections + 1) / (df + 1)) + 1


# --- 묶음 색인 (N8-R3) ---


@dataclass(frozen=True)
class SectionEntry:
    """색인에 넣을 섹션 하나 — 넣는 차례가 같은 점수의 차례(To-be 문서 차례, 그다음 마디 차례)다."""

    node_id: int
    document_id: int
    text: str  # build_section_score_text의 글


@dataclass(frozen=True)
class SectionIndex:
    """묶음 하나의 섹션 색인 — 자리(position)는 SectionEntry를 넣은 차례다.

    역색인은 CSR 꼴이다: gram id g의 목록은 posting_positions[indptr[g]:indptr[g + 1]](섹션 자리)와 같은 자리의 posting_weights
    (L2로 정규화한 tf × idf). 흔한 gram(COMMON_GRAM_RATIO)은 목록이 비어 있다 — 정규화는 뺀 gram까지 넣어 한 값이다.
    """

    node_ids: tuple[int, ...]
    document_ids: np.ndarray  # 자리 → To-be 문서 id
    position_of: Mapping[int, int]  # 마디 id → 자리
    vocab: Mapping[str, int]
    idf: np.ndarray  # gram id → idf
    indptr: np.ndarray
    posting_positions: np.ndarray
    posting_weights: np.ndarray

    @property
    def n_sections(self) -> int:
        return len(self.node_ids)


def build_section_index(entries: Sequence[SectionEntry]) -> SectionIndex:
    """섹션 글 → 색인. 섹션마다 gram을 세고 gram마다 df · idf를 낸 뒤 섹션 벡터(tf × idf)를 L2로 정규화해 gram별 목록으로 엎는다."""
    n = len(entries)
    vocab: dict[str, int] = {}
    id_parts: list[np.ndarray] = [np.zeros(0, dtype=np.int64)]
    tf_parts: list[np.ndarray] = [np.zeros(0, dtype=np.float64)]
    sizes: list[int] = []
    for entry in entries:
        counts = count_grams(entry.text)
        id_parts.append(np.fromiter((vocab.setdefault(gram, len(vocab)) for gram in counts), dtype=np.int64, count=len(counts)))
        tf_parts.append(np.fromiter(counts.values(), dtype=np.float64, count=len(counts)))
        sizes.append(len(counts))
    grams = np.concatenate(id_parts)
    sections = np.repeat(np.arange(n, dtype=np.int64), sizes)
    df = np.bincount(grams, minlength=len(vocab))
    idf = np.log((n + 1) / (df + 1)) + 1
    weights = np.concatenate(tf_parts) * idf[grams]
    norms = np.sqrt(np.bincount(sections, weights=weights * weights, minlength=n))
    weights = weights / np.where(norms == 0, 1.0, norms)[sections]
    if n >= COMMON_GRAM_MIN_SECTIONS:
        keep = df[grams] <= COMMON_GRAM_RATIO * n
        grams, sections, weights = grams[keep], sections[keep], weights[keep]
    # 한 gram 목록 안의 섹션 차례는 뜻이 없다(섹션마다 한 번씩만 든다) — 안정 정렬을 하지 않아 시간을 반 넘게 줄인다
    order = np.argsort(grams.astype(np.int32), kind="quicksort")
    indptr = np.zeros(len(vocab) + 1, dtype=np.int64)
    np.cumsum(np.bincount(grams, minlength=len(vocab)), out=indptr[1:])
    return SectionIndex(
        node_ids=tuple(entry.node_id for entry in entries),
        document_ids=np.asarray([entry.document_id for entry in entries], dtype=np.int64),
        position_of={entry.node_id: position for position, entry in enumerate(entries)},
        vocab=vocab,
        idf=idf,
        indptr=indptr,
        posting_positions=sections[order],
        posting_weights=weights[order],
    )


def score_sections(group_text: str, index: SectionIndex) -> np.ndarray:
    """묶음 글과 섹션마다의 코사인 — 묶음 벡터(tf × idf, L2 정규화)와 역색인의 내적. 길이 index.n_sections, 겹치는 gram이 없으면 0."""
    scores = np.zeros(index.n_sections, dtype=np.float64)
    counts = count_grams(group_text)
    if not counts or index.n_sections == 0:
        return scores
    unknown_idf = compute_idf(index.n_sections, 0)  # 어느 섹션에도 없는 gram — 내적에는 없고 정규화에만 든다
    norm_sq = 0.0
    hit_ids: list[int] = []
    hit_weights: list[float] = []
    for gram, tf in counts.items():
        gram_id = index.vocab.get(gram)
        weight = tf * (unknown_idf if gram_id is None else float(index.idf[gram_id]))
        norm_sq += weight * weight
        if gram_id is not None:
            hit_ids.append(gram_id)
            hit_weights.append(weight)
    if not hit_ids:
        return scores
    ids = np.asarray(hit_ids, dtype=np.int64)
    starts, ends = index.indptr[ids], index.indptr[ids + 1]
    lengths = ends - starts
    total = int(lengths.sum())
    if total == 0:
        return scores
    # 목록 여럿을 한 배열로 — 목록마다의 시작에서 0, 1, 2 …를 더한 자리
    offsets = np.repeat(starts - (np.cumsum(lengths) - lengths), lengths) + np.arange(total)
    contributions = index.posting_weights[offsets] * np.repeat(np.asarray(hit_weights) / math.sqrt(norm_sq), lengths)
    return np.bincount(index.posting_positions[offsets], weights=contributions, minlength=index.n_sections)


# --- 순위 (N8-R4) ---


def rank_sections(
    group_text: str,
    index: SectionIndex,
    allowed_docs: Collection[int] | None,
    prev_target: int | None,
    *,
    limit: int = RECOMMEND_LIMIT,
) -> list[tuple[int, tuple[str, ...]]]:
    """묶음 하나의 후보 — (마디 id, 근거 꼬리표) 위 limit개. 점수는 내지 않는다.

    allowed_docs 밖의 섹션은 뺀다(None이면 거르지 않는다 — 축 거름 ∩ 사람의 문서 거름은 호출부가 정한다). prev_target이 남은 후보에
    있으면 그 섹션에 PREV_BONUS × 이 묶음 최고점을 더하고 `prev`를 단다. 점수 내림차순, 같으면 색인 자리(문서 차례 → 마디 차례).
    점수가 0인 후보(글이 전혀 겹치지 않고 가산도 없음)는 내지 않는다.
    """
    text_scores = score_sections(group_text, index)
    if allowed_docs is not None:
        text_scores = np.where(np.isin(index.document_ids, np.fromiter(allowed_docs, dtype=np.int64)), text_scores, 0.0)
    scores = text_scores.copy()
    prev_position = index.position_of.get(prev_target) if prev_target is not None else None
    has_prev = False
    if prev_position is not None and (allowed_docs is None or int(index.document_ids[prev_position]) in allowed_docs):
        top = float(text_scores.max()) if len(text_scores) else 0.0
        if top > 0:
            scores[prev_position] += PREV_BONUS * top
            has_prev = True
    found = np.flatnonzero(scores > 0)
    # lexsort는 마지막 열쇠가 첫째다 — 점수 내림차순, 같으면 자리 오름차순
    ordered = found[np.lexsort((found, -scores[found]))][:limit]
    out = []
    for position in ordered:
        basis = []
        if text_scores[position] > 0:
            basis.append(BASIS_TEXT)
        if has_prev and position == prev_position:
            basis.append(BASIS_PREV)
        out.append((index.node_ids[int(position)], tuple(basis)))
    return out


# --- 앞 묶음 (N8-R5) ---


@dataclass(frozen=True)
class PrevGroup:
    """앞 묶음 찾기가 읽는 묶음 — 같은 문서의 묶음 차례(order_index) 목록에 든다."""

    id: int
    document_id: int
    n_content_lines: int


def find_prev_target(
    group_id: int, document_groups: Sequence[PrevGroup], rows_by_source: Mapping[SourceKey, Sequence[MappingRow]]
) -> int | None:
    """이 묶음 앞의 가장 가까운 묶음 가운데 내용 줄이 있고 사람이 확정한 대상(묶음 머리의 풀이 — 묶음 · 문서 행)이 있는 것의 대상 마디.

    풀이(mapping_rules.resolve_targets)가 하나면 그 대상, 여럿이면 마지막(position 차례). 그 대상이 Deleted · N/A면 None이다
    (더 앞으로 가지 않는다). 줄 자신의 행만 있는 묶음은 머리가 미배정이라 건너뛴다. document_groups는 그 문서의 묶음 차례다.
    섹션이 아닌 마디(Chapter 등)가 나오면 그대로 내고, 후보에 없으니 rank_sections가 가산하지 않는다. To-be 묶음(줄 마디, G1)은
    부르는 쪽(recommend._lift_prev_targets)이 그 섹션으로 올린다.
    """
    position = next((index for index, group in enumerate(document_groups) if group.id == group_id), None)
    if position is None:
        return None
    for group in reversed(document_groups[:position]):
        if group.n_content_lines == 0:
            continue
        targets = resolve_targets(SourceRef(line_id=None, group_id=group.id, document_id=group.document_id), rows_by_source)
        if not targets:
            continue
        last = targets[-1]
        return last.node_id if last.kind == TARGET_NODE else None
    return None
