"""문단 추천 순위 — 글자 3-gram TF-IDF 코사인으로 As-is 문단마다 To-be 문단 후보를 고른다(N08). DB를 모르는 순수 함수다.

- 점수 글은 build_paragraph_score_text 하나만 짓는다(G15) — As-is 문단 · To-be 후보 문단 모두 보이는 내용 줄(paragraphs.is_content_line)에서
  번호를 떼고(numbering.get_content_start) 대표 줄(보이는 첫 내용 줄)을 두 번 넣는다(한 문단 모델 §7). 글 속 아이콘은 자리(icon_tokens)만 있고
  글에 글자가 없어 떼어 견준 것과 같다(N10과 다르다).
- 문단 색인(build_section_index)은 역색인(gram → 문단 · 가중치)을 numpy 배열(CSR 꼴)로 둔다 — scipy 없이, 문단 하나의 순위가
  배열 몇 번의 계산으로 끝나게.
- 앞 문단(find_prev_target)은 사람이 확정한 매핑만 본다 — 풀이는 mapping_rules.resolve_targets 하나다(G15).
- 점수는 이 모듈 밖으로 나가지 않는다 — rank_sections는 (문단 id, 근거 꼬리표)만 낸다(G8 · N8-AC4). 임계값은 없고 순위만 낸다.
- 작은 단위 먼저(order_small_first, 사용자 결정 2026-12-15): 점수가 가까운 후보끼리는 자식 문단을 그 제목 문단보다 앞에 둔다 — 나무는 SectionTree.
- 근거 줄(pick_reason_lines, 사용자 결정 2026-12-15 줄 추천 Q1 · Q5): 후보 문단 안에서 As-is 본문과 가장 많이 겹친 본문 줄과, 그 줄에 붙은 겹침이 비슷한
  이웃 줄 — 카드 둘째 줄 · Tree · Preview가 짚는 줄이다. 같은 색인의 idf로 견주고, 점수는 밖으로 내지 않는다(줄 id만).
- 줄 보내기(can_send_reason_lines, 사용자 결정 2026-12-15 줄 추천 Q3 B): 근거 줄로 보내기를 내놓는 "긴 문단" 판정 하나 — 카드 밑 줄 칸이 읽는다.
  AI가 고른 줄은 can_send_ai_lines(반 규칙 없음, 재점검).
"""

import math
from collections import Counter
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol

import numpy as np

from app.sop.constants import TARGET_LINE, TARGET_PARAGRAPH
from app.sop.identity_text import normalize_wording
from app.sop.mapping_rules import MappingRow, SourceKey, SourceRef, resolve_targets
from app.sop.numbering import get_content_start
from app.sop.paragraphs import is_content_line

NGRAM = 3  # 글자 n-gram 길이(공백 포함) — 실사례에서 미리 잰 값(01-evidence §2)이 3이다
ASIS_TEXT_MAX_CHARS = 2000  # As-is 문단 점수 글 길이 — 넘으면 자른다
TOBE_TEXT_MAX_CHARS = 3000  # To-be 후보 문단 점수 글 길이 — 넘으면 자른다
TITLE_REPEAT = 2  # 제목을 몇 번 넣나 — 제목이 본문 한 줄보다 무겁게
# df(g) > 0.3N인 gram은 색인에서 뺀다 [B] — 흔한 조각이라 순위에 거의 영향이 없고, 긴 목록을 더하는 시간이 크다.
# 문단이 COMMON_GRAM_MIN_SECTIONS보다 적으면 빼지 않는다 — 작은 묶음에서는 둘 · 셋에만 든 조각도 가르는 힘이 있고, 시간도 들지 않는다
COMMON_GRAM_RATIO = 0.3
COMMON_GRAM_MIN_SECTIONS = 50
PREV_BONUS = 0.3  # 앞 문단이 간 문단에 더하는 몫(이 문단 최고점에 곱한다) [D]
RECOMMEND_LIMIT = 3  # 화면에 보이는 추천 수(숫자 글쇠 1 · 2 · 3)
AI_CANDIDATE_LIMIT = 8  # AI 순위(N12)에 넘기는 글자 겹침 후보 수
AI_CANDIDATE_MAX = 12  # 그 후보 가운데 제목 문단의 자식을 더한 AI 후보의 끝 수 — 늘리면 프롬프트가 길어진다
# 작은 단위 먼저(사용자 결정 2026-12-15): 1위 점수의 이 몫 안에 든 후보끼리는 자손 문단을 조상 제목보다 앞에 둔다. 낮추면 점수가 먼 작은
# 문단도 제목을 앞지르고(엉뚱한 1위), 높이면 제목 문단이 1위로 남는 일이 는다(데모 묶음: 0.6 → 큰 제목 1위 22 → 14, 0.8 → 17)
SMALL_FIRST_BAND = 0.6
SMALL_FIRST_WINDOW = 12  # 작은 단위 먼저를 따질 글자 겹침 위 몇 개 — 그 안의 자손만 앞으로 온다
# 근거 줄 묶음(사용자 결정 2026-12-15 줄 추천 Q5): 가장 겹친 줄에 붙은 이웃 줄은 겹침이 그 줄의 이 몫 이상이면 한 묶음이다(떨어진 줄은 넣지 않는다).
# 낮추면 묶음이 길어져 상관없는 이웃 줄까지 짚고, 높이면 여러 줄로 옮긴 글도 한 줄만 짚는다
REASON_NEIGHBOR_RATIO = 0.5
# 근거 줄의 하한(코사인, 같은 색인의 idf) — 이보다 덜 겹친 줄은 근거로 내지 않는다("until the"만 겹친 줄을 근거라 짚지 않게). 시연 묶음(합성) 40쌍에서
# 맞은 줄은 0.45 이상, 틀린 줄은 0.32 이하라 그 사이에 둔다 — 실사례로 다시 잰다. 낮추면 엉뚱한 근거 줄이 늘고, 높이면 첫 줄로 돌아가는 카드가 는다
REASON_MIN_SCORE = 0.4
# 줄 보내기를 내놓는 긴 문단(사용자 결정 2026-12-15 줄 추천 Q3 B) — 보이는 본문 줄(대표 줄 뺌)이 이만큼 이상이고 근거 줄이 그 몫 이하일 때만.
# 짧은 문단까지 줄을 권하면 Excel 행 · Step No.가 잘게 갈라진다. 시연 묶음(합성) 24건 가운데 4건 — 실사례로 다시 잰다.
# 본문 줄 수를 낮추거나 몫을 높이면 줄 칸이 잦아지고(짧은 문단도 줄로 갈라짐), 반대면 긴 문단에서도 문단째로만 보낸다
LINE_SEND_MIN_BODY = 4
LINE_SEND_MAX_SHARE = 0.5
BASIS_TEXT, BASIS_PREV, BASIS_AI = "text", "prev", "ai"
BASES = (BASIS_TEXT, BASIS_PREV, BASIS_AI)


# --- 점수 글 (N8-R1) ---


class ScoreLine(Protocol):
    """점수 글이 읽는 줄 칸 — ORM 행(models.DocLine)과 시험의 가짜 줄이 함께 맞춘다."""

    kind: str
    text: str
    hidden: bool
    number_hidden_len: int


def normalize_score_text(text: str) -> str:
    """견줄 꼴 — 같은 글 정규화(identity_text.normalize_wording, 빈 글자도 하나로 접는다) 뒤 소문자."""
    return normalize_wording(text).lower()


def _join_score_text(title: str, body: Iterable[str], max_chars: int) -> str:
    pieces = [normalize_score_text(title)] * TITLE_REPEAT + [normalize_score_text(text) for text in body]
    return " ".join(piece for piece in pieces if piece)[:max_chars]


def build_paragraph_score_text(lines: Sequence[ScoreLine], *, object_paragraph: bool, max_chars: int = ASIS_TEXT_MAX_CHARS) -> str:
    """문단 점수 글 — 대표 줄(보이는 첫 내용 줄, 번호 뗌)을 두 번, 그다음 나머지 보이는 내용 줄(번호 뗌), max_chars에서 자른다.

    lines는 그 문단의 줄(문서 차례)이다. 숨은 줄 · 그림 · 캡션 · 표 자리 줄은 is_content_line이 뺀다(보이는 언어는 숨김이 이미 정했다) —
    오브젝트 문단(object_paragraph)이면 캡션도 든다(그림 · 표 자리 줄은 글이 없어 점수 글에 보태지 않는다).
    As-is 문단과 To-be 후보 문단이 같은 함수를 쓴다(To-be는 max_chars=TOBE_TEXT_MAX_CHARS). 대표 줄을 본문에 한 번 더 넣지 않는다(두 번만 센다).
    """
    texts = [
        line.text[get_content_start(line.text, line.number_hidden_len):]
        for line in lines if is_content_line(line, object_paragraph=object_paragraph) and line.text
    ]
    if not texts:
        return ""
    return _join_score_text(texts[0], texts[1:], max_chars)


class ReasonLine(ScoreLine, Protocol):
    """근거 줄이 읽는 줄 — 점수 글 칸에 줄 id."""

    id: int


def build_line_score_texts(lines: Sequence[ReasonLine], *, object_paragraph: bool, skip_head: bool) -> list[tuple[int, str]]:
    """줄마다 (줄 id, 견줄 글) — 점수 글과 같은 줄(보이는 내용 줄, 번호 뗌, normalize_score_text). skip_head면 대표 줄(보이는 첫 내용 줄)을 뺀
    본문 줄만 — As-is 질문 글은 본문으로 묻는다(제목뿐인 문단은 근거가 없어 화면이 첫 줄을 그대로 보인다, 사용자 결정 2026-12-15 Q1)."""
    texts = [
        (line.id, normalize_score_text(line.text[get_content_start(line.text, line.number_hidden_len):]))
        for line in lines if is_content_line(line, object_paragraph=object_paragraph) and line.text
    ]
    return texts[1:] if skip_head else texts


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


# --- 문단 색인 (N8-R3) ---


@dataclass(frozen=True)
class SectionEntry:
    """색인에 넣을 글 하나(To-be 후보 문단 · 예시) — 넣는 차례가 같은 점수의 차례(To-be 문서 차례, 그다음 문단 차례)다."""

    id: int
    document_id: int
    text: str  # build_paragraph_score_text의 글


@dataclass(frozen=True)
class SectionTree:
    """To-be 문단의 위아래(문서 안 level 차례) — 작은 단위 먼저와 AI 후보 보강이 읽는다. 다른 색인(예시 · 설명서)은 빈 나무다."""

    ancestors_of: Mapping[int, tuple[int, ...]]  # 문단 → 윗 문단들(먼 것부터)
    children_of: Mapping[int, tuple[int, ...]]  # 문단 → 바로 아래 문단들(문서 차례, 색인에 든 것만)
    level_of: Mapping[int, int]


EMPTY_TREE = SectionTree(ancestors_of={}, children_of={}, level_of={})


def build_section_tree(rows: Sequence[tuple[int, int, int]], indexed: Collection[int]) -> SectionTree:
    """(문단 id, 문서 id, level) 문서 → 문단 차례 → 나무. 윗 문단은 같은 문서에서 앞에 있는 level이 더 낮은 가장 가까운 문단(화면 Tree와 같은
    level 쌓기)이다. 숨은 문단도 윗 문단이 될 수 있다(자식은 색인에 든 문단만)."""
    ancestors_of: dict[int, tuple[int, ...]] = {}
    children: dict[int, list[int]] = {}
    stack: list[tuple[int, int]] = []
    document_id = None
    for paragraph_id, row_document_id, level in rows:
        if row_document_id != document_id:
            stack, document_id = [], row_document_id
        while stack and stack[-1][1] >= level:
            stack.pop()
        ancestors_of[paragraph_id] = tuple(item for item, _ in stack)
        if stack and paragraph_id in indexed:
            children.setdefault(stack[-1][0], []).append(paragraph_id)
        stack.append((paragraph_id, level))
    return SectionTree(
        ancestors_of=ancestors_of, children_of={key: tuple(value) for key, value in children.items()},
        level_of={paragraph_id: level for paragraph_id, _, level in rows},
    )


def order_small_first(ids: Sequence[int], close: Collection[int], ancestors_of: Mapping[int, tuple[int, ...]]) -> list[int]:
    """작은 단위 먼저 — close에 든 후보끼리, 자손이 함께 있는 후보(조상 제목)를 그 자손들 뒤로 보낸다. close 밖 후보는 제자리, close 후보는
    자기들이 있던 자리 안에서만 차례를 바꾼다. 한 제목과 그 자손은 한 덩이로 그 덩이에서 가장 앞선 자리부터 서고(자손이 제목의 자리를
    받는다), 덩이끼리 · 남남끼리는 원래 차례다 — 남남 후보가 제목을 밀어낸 자리로 끼어들지 않는다."""
    slots = [at for at, paragraph_id in enumerate(ids) if paragraph_id in close]
    members = [ids[at] for at in slots]
    member_set = set(members)
    # 덩이 = close 안에서 가장 위의 조상(없으면 자기). 나무의 조상 목록은 위에서 아래 차례다
    root_of = {item: next((up for up in ancestors_of.get(item, ()) if up in member_set), item) for item in members}
    blocks: dict[int, list[int]] = {}
    for item in members:
        blocks.setdefault(root_of[item], []).append(item)
    ordered: list[int] = []
    for pending in blocks.values():
        while pending:
            # 나무라 덩이 안에 자손이 없는 후보가 늘 하나는 있다
            pick = next(item for item in pending if not any(item in ancestors_of.get(other, ()) for other in pending if other != item))
            ordered.append(pick)
            pending.remove(pick)
    out = list(ids)
    for at, paragraph_id in zip(slots, ordered, strict=True):
        out[at] = paragraph_id
    return out


@dataclass(frozen=True)
class SectionIndex:
    """문단 하나의 후보 색인 — 자리(position)는 SectionEntry를 넣은 차례다.

    역색인은 CSR 꼴이다: gram id g의 목록은 posting_positions[indptr[g]:indptr[g + 1]](글 자리)와 같은 자리의 posting_weights
    (L2로 정규화한 tf × idf). 흔한 gram(COMMON_GRAM_RATIO)은 목록이 비어 있다 — 정규화는 뺀 gram까지 넣어 한 값이다.
    """

    ids: tuple[int, ...]
    document_ids: np.ndarray  # 자리 → To-be 문서 id
    position_of: Mapping[int, int]  # 글 id(문단 · 예시) → 자리
    vocab: Mapping[str, int]
    idf: np.ndarray  # gram id → idf
    indptr: np.ndarray
    posting_positions: np.ndarray
    posting_weights: np.ndarray
    tree: SectionTree = EMPTY_TREE

    @property
    def n_sections(self) -> int:
        return len(self.ids)


def build_section_index(entries: Sequence[SectionEntry], tree: SectionTree = EMPTY_TREE) -> SectionIndex:
    """문단 글 → 색인. 글마다 gram을 세고 gram마다 df · idf를 낸 뒤 섹션 벡터(tf × idf)를 L2로 정규화해 gram별 목록으로 엎는다."""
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
        ids=tuple(entry.id for entry in entries),
        document_ids=np.asarray([entry.document_id for entry in entries], dtype=np.int64),
        position_of={entry.id: position for position, entry in enumerate(entries)},
        vocab=vocab,
        idf=idf,
        indptr=indptr,
        posting_positions=sections[order],
        posting_weights=weights[order],
        tree=tree,
    )


def score_sections(query_text: str, index: SectionIndex) -> np.ndarray:
    """질문 글과 색인 글마다의 코사인 — 질문 벡터(tf × idf, L2 정규화)와 역색인의 내적. 길이 index.n_sections, 겹치는 gram이 없으면 0."""
    scores = np.zeros(index.n_sections, dtype=np.float64)
    counts = count_grams(query_text)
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


def _weigh_grams(text: str, index: SectionIndex) -> dict[str, float]:
    """글 하나의 벡터(tf × idf, L2 정규화) — 색인에 없는 gram은 그 색인에서 df 0인 idf."""
    unknown_idf = compute_idf(index.n_sections, 0)
    weights = {
        gram: tf * (unknown_idf if (gram_id := index.vocab.get(gram)) is None else float(index.idf[gram_id]))
        for gram, tf in count_grams(text).items()
    }
    norm = math.sqrt(sum(weight * weight for weight in weights.values()))
    return {gram: weight / norm for gram, weight in weights.items()} if norm else {}


def pick_reason_lines(
    query_text: str, lines: Sequence[tuple[int, str]], index: SectionIndex, cache: dict[int, dict[str, float]] | None = None,
) -> tuple[int, ...]:
    """후보 문단 하나의 근거 줄 — lines(그 문단의 내용 줄, 첫 줄이 대표 줄, 문서 차례, build_line_score_texts)마다 질문 글과의 코사인(색인의 idf)을
    재어 가장 큰 줄과, 그 줄에 붙은 이웃 줄 가운데 겹침이 REASON_NEIGHBOR_RATIO 이상인 줄을 잇달아 더한 묶음(문서 차례, 대표 줄은 넣지 않는다).
    가장 큰 줄이 대표 줄이거나 그 겹침이 REASON_MIN_SCORE에 못 미치면 빈 튜플 — 카드는 대표 줄을 제목으로 이미 보인다(글자 행 · 단계는 대표 줄이 곧 내용이다).
    점수는 내지 않는다(G8). cache는 줄 id → 벡터(한 요청 안에서 같은 후보를 여러 문단이 볼 때)."""
    query = _weigh_grams(query_text, index)
    if not query or not lines:
        return ()
    scores = []
    for line_id, text in lines:
        vector = cache.get(line_id) if cache is not None else None
        if vector is None:
            vector = _weigh_grams(text, index)
            if cache is not None:
                cache[line_id] = vector
        shorter, longer = (vector, query) if len(vector) < len(query) else (query, vector)
        scores.append(sum(weight * longer.get(gram, 0.0) for gram, weight in shorter.items()))
    best = max(range(len(scores)), key=scores.__getitem__)  # 같으면 앞 줄
    if best == 0 or scores[best] < REASON_MIN_SCORE:
        return ()
    floor = REASON_NEIGHBOR_RATIO * scores[best]
    start = end = best
    while start > 1 and scores[start - 1] >= floor:
        start -= 1
    while end + 1 < len(scores) and scores[end + 1] >= floor:
        end += 1
    return tuple(line_id for line_id, _ in lines[start:end + 1])


def has_long_body(body_lines: int) -> bool:
    """줄로 보낼 만큼 긴 본문인가(보이는 본문 줄, 대표 줄 뺌) — 줄 칸(can_send_reason_lines)과 AI에 줄을 싣는 후보(줄까지 고르기)가 같이 쓴다."""
    return body_lines >= LINE_SEND_MIN_BODY


def can_send_reason_lines(body_lines: int, reason_lines: int) -> bool:
    """근거 줄로 보내기를 내놓나(사용자 결정 2026-12-15 줄 추천 Q3 B) — 근거 줄이 있고, 그 문단의 보이는 본문 줄(대표 줄 뺌)이
    LINE_SEND_MIN_BODY 이상이고, 근거 줄이 본문의 LINE_SEND_MAX_SHARE 이하일 때만. 짧은 문단이나 본문 대부분이 맞은 문단은 문단째 보낸다.
    AI가 고른 줄은 can_send_ai_lines로 잰다."""
    return reason_lines > 0 and has_long_body(body_lines) and reason_lines <= LINE_SEND_MAX_SHARE * body_lines


def can_send_ai_lines(body_lines: int, picked_lines: int) -> bool:
    """AI가 고른 줄(줄까지 고르기)로 보내기를 내놓나 — 긴 본문이고 본문 전부가 아니면. 반 규칙은 걸지 않는다(사용자 결정 2026-12-15 재점검):
    AI에게는 "후보 대부분이면 빈 목록"이라 묻기에 줄을 낸 것이 곧 "일부"라는 답이고, 합쳐진 제목 줄까지 맞게 고른 답이 반을 넘어 칸을 잃었다."""
    return picked_lines > 0 and has_long_body(body_lines) and picked_lines < body_lines


# --- 순위 (N8-R4) ---


def rank_sections(
    query_text: str,
    index: SectionIndex,
    allowed_docs: Collection[int] | None,
    prev_target: int | None,
    *,
    limit: int = RECOMMEND_LIMIT,
) -> list[tuple[int, tuple[str, ...]]]:
    """As-is 문단 하나의 후보 — (To-be 문단 id, 근거 꼬리표) 위 limit개. 점수는 내지 않는다.

    allowed_docs 밖의 문단은 뺀다(None이면 거르지 않는다 — 축 거름 ∩ 사람의 문서 거름은 호출부가 정한다). prev_target이 남은 후보에
    있으면 그 문단에 PREV_BONUS × 이 문단 최고점을 더하고 `prev`를 단다. 점수 내림차순, 같으면 색인 자리(문서 차례 → 문단 차례).
    그 위 SMALL_FIRST_WINDOW개 가운데 1위 점수의 SMALL_FIRST_BAND 안에 든 후보끼리는 작은 단위 먼저(order_small_first)로 다시 세운 뒤
    limit개를 자른다 — 제목만 맞는 큰 제목 문단이 내용이 든 자식 문단을 앞지르지 않게(사용자 결정 2026-12-15).
    점수가 0인 후보(글이 전혀 겹치지 않고 가산도 없음)는 내지 않는다.
    """
    text_scores = score_sections(query_text, index)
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
    ranked = found[np.lexsort((found, -scores[found]))][:max(limit, SMALL_FIRST_WINDOW)]
    top_score = float(scores[ranked[0]]) if len(ranked) else 0.0
    close = {index.ids[int(position)] for position in ranked if scores[position] >= SMALL_FIRST_BAND * top_score}
    ids = order_small_first([index.ids[int(position)] for position in ranked], close, index.tree.ancestors_of)[:limit]
    ordered = [index.position_of[paragraph_id] for paragraph_id in ids]
    out = []
    for position in ordered:
        basis = []
        if text_scores[position] > 0:
            basis.append(BASIS_TEXT)
        if has_prev and position == prev_position:
            basis.append(BASIS_PREV)
        out.append((index.ids[int(position)], tuple(basis)))
    return out


# --- 앞 문단 (N8-R5) ---


@dataclass(frozen=True)
class PrevParagraph:
    """앞 문단 찾기가 읽는 As-is 문단 — 같은 문서의 문단 차례(order_index) 목록에 든다."""

    id: int
    document_id: int
    n_content_lines: int  # 보이는 내용 줄 수(paragraphs.is_content_line)


def find_prev_target(
    paragraph_id: int, document_paragraphs: Sequence[PrevParagraph], rows_by_source: Mapping[SourceKey, Sequence[MappingRow]],
    line_paragraph: Mapping[int, int] | None = None,
) -> int | None:
    """이 문단 앞의 가장 가까운 문단 가운데 내용 줄이 있고 사람이 확정한 대상(문단 머리의 풀이 — 문단 · 문서 행)이 있는 것의 마지막 To-be 문단.

    풀이(mapping_rules.resolve_targets)가 하나면 그 대상, 여럿이면 마지막(position 차례). 그 대상이 Deleted면 None이다
    (더 앞으로 가지 않는다). 줄 대상이면 그 줄의 지금 문단(line_paragraph — 없는 줄이면 None). 줄 자신의 행만 있는 문단은 머리가
    미배정이라 건너뛴다. document_paragraphs는 그 문서의 문단 차례다.
    To-be 문단은 모두 후보라 섹션으로 올리지 않는다 — 대상 문단 그대로 낸다.
    """
    position = next((index for index, item in enumerate(document_paragraphs) if item.id == paragraph_id), None)
    if position is None:
        return None
    for item in reversed(document_paragraphs[:position]):
        if item.n_content_lines == 0:
            continue
        targets = resolve_targets(SourceRef(line_id=None, paragraph_id=item.id, document_id=item.document_id), rows_by_source, line_paragraph)
        if not targets:
            continue
        last = targets[-1]
        return last.paragraph_id if last.kind in (TARGET_PARAGRAPH, TARGET_LINE) else None
    return None
