"""AI 보조 순위의 순수 규칙(N12) — 입력 해시(compute_input_hash), 프롬프트(build_rank_payload), 응답 읽기(parse_rank_reply),
추천 셋 합치기(merge_ai_candidates). DB를 모른다 — 판정마다 함수 하나다(G15).

예시 · 문단 글은 사내 모델에만 가고 로그에 남기지 않는다(G10). 점수는 다루지 않는다 — AI는 순위(To-be 문단 id 차례)만 낸다(D5).
"""

import hashlib
import json
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass

from app.sop.section_rank import BASIS_AI, BASIS_PREV, BASIS_TEXT, RECOMMEND_LIMIT, order_small_first
from app.sop.segment import replace_unstorable_chars

AI_RANK_MAX = 3  # AI가 문단마다 내는 순위 수 — 화면 숫자 글쇠 1 · 2 · 3
PROMPT_EXAMPLE_TEXT = 300  # 예시 As-is 문단 글을 프롬프트에 싣는 길이(자)
PROMPT_PARAGRAPH_TEXT = 600  # As-is 문단 글을 프롬프트에 싣는 길이(자)
PROMPT_HEAD_TEXT = 150  # 후보 문단 첫 줄들을 싣는 길이(자)
TASK_SECTION_RANK = "section_rank"  # 데이터 구간의 task — 가짜 AI(frontend/scripts/fake-ai-server.mjs)가 이 값으로 답을 고른다
# 프롬프트 판 — 입력 해시에 든다. 프롬프트 · 후보 칸을 바꾸면 올려서 받아 둔 순위를 다시 묻는다(2: 작은 단위 먼저, 2026-12-15)
RANK_PROMPT_VERSION = 2

SYSTEM_PROMPT = (
    "You help restructure SOP documents. For each OLD paragraph, rank up to 3 NEW paragraphs where its content most "
    "likely moved, choosing only from that paragraph's candidate ids. Prefer the most specific paragraph that actually holds "
    "the content (a step, a lettered item or a sub-clause) and rank its parent heading after it; rank a heading first only "
    "when the old paragraph is itself just a heading or its content covers that whole section. Set deleted_likely true only "
    "if the paragraph most likely does not appear in any new document. Answer with JSON only."
)
ANSWER_FORMAT = '{"items":[{"paragraph_id":<int>,"ranking":[<int>,...],"deleted_likely":<bool>}]}'
READING_NOTE = (
    "The data block holds `examples` (confirmed moves from earlier work, one line each: OLD text -> NEW paragraph) and "
    "`paragraphs` (each with its id, the kind of the old document, its text and its candidate NEW paragraphs — a candidate's "
    "`level` is its depth, 1 being the top, and `children` counts the paragraphs right under it). "
    f"Answer in this shape: {ANSWER_FORMAT}"
)


# --- 입력 해시 (N12-R3) ---


def compute_input_hash(
    paragraph_text: str, candidates: Collection[tuple[int, str]], examples: Collection[Sequence[object]]
) -> str:
    """sha256(As-is 문단 점수 글 + 후보 (To-be 문단 id, 문단 글 해시)의 집합 + 예시 내용의 집합) — 추천을 물을 때와 작업이 읽을 때 같은 값이면
    그 제안을 쓴다.

    차례와 예시 id는 넣지 않는다 — 앞 문단을 보내면 다음 문단의 후보 차례(앞 문단 가산)가 바뀌고 예시 행이 새 id로 다시 쓰이는데,
    그것만으로 미리 받아 둔 AI 순위를 버리지 않게(사람이 막 그 문단에 닿을 때). 예시는 내용(문단 글 · 대상 칸)으로 견준다.
    """
    body = json.dumps(
        [
            RANK_PROMPT_VERSION, paragraph_text, sorted([list(pair) for pair in candidates]),
            sorted([list(map(str, example)) for example in examples]),
        ],
        ensure_ascii=False,
    )
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def hash_section_text(text: str) -> str:
    """후보 문단 점수 글의 해시 — 색인을 지을 때 한 번 세어 둔다."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# --- 프롬프트 (N12-R4) ---


@dataclass(frozen=True)
class PromptExample:
    """예시 한 줄의 재료 — target_kind가 paragraph가 아니면 Deleted."""

    asis_text: str
    target_kind: str
    tobe_kind: str | None
    tobe_label: str
    tobe_title: str


@dataclass(frozen=True)
class PromptCandidate:
    id: int
    doc_no: str
    label: str
    title: str
    head: str
    level: int = 0  # 깊이(1이 맨 위) — 0은 모름
    children: int = 0  # 바로 아래 문단 수


@dataclass(frozen=True)
class PromptParagraph:
    id: int
    doc_kind: str
    text: str
    candidates: tuple[PromptCandidate, ...]


def _clean(text: str, limit: int) -> str:
    return replace_unstorable_chars(text)[:limit]


def format_example_line(example: PromptExample) -> str:
    """`OLD: <글 300자> → NEW: <종류> <라벨> "<제목>"` — 삭제 예시는 `→ Deleted`."""
    old = _clean(example.asis_text, PROMPT_EXAMPLE_TEXT)
    if example.target_kind == "deleted":
        return f"OLD: {old} → Deleted"
    return f'OLD: {old} → NEW: {example.tobe_kind or "other"} {_clean(example.tobe_label, 100)} "{_clean(example.tobe_title, 200)}"'


def build_rank_payload(examples: Sequence[PromptExample], paragraphs: Sequence[PromptParagraph]) -> dict[str, object]:
    """데이터 구간(llm.wrap_data) — 예시 줄들과 As-is 문단마다 id · 문서 종류 · 글 · 후보. 글은 모두 replace_unstorable_chars를 거친다."""
    return {
        "task": TASK_SECTION_RANK,
        "examples": [format_example_line(example) for example in examples],
        "paragraphs": [
            {
                "id": paragraph.id,
                "doc_kind": paragraph.doc_kind,
                "text": _clean(paragraph.text, PROMPT_PARAGRAPH_TEXT),
                "candidates": [
                    {
                        "id": candidate.id, "doc_no": _clean(candidate.doc_no, 100), "label": _clean(candidate.label, 100),
                        "title": _clean(candidate.title, 200), "head": _clean(candidate.head, PROMPT_HEAD_TEXT),
                        "level": candidate.level, "children": candidate.children,
                    }
                    for candidate in paragraph.candidates
                ],
            }
            for paragraph in paragraphs
        ],
    }


# --- 응답 읽기 (N12-R5) ---


@dataclass(frozen=True)
class RankResult:
    """As-is 문단 하나의 AI 답 — ranking은 그 문단 후보 가운데 To-be 문단 id(겹침 없이 3개까지, 차례가 순위)."""

    ranking: tuple[int, ...]
    deleted_likely: bool

    @property
    def is_empty(self) -> bool:
        """제안 없음 — 순위도 없고 삭제될 듯도 아니다."""
        return not self.ranking and not self.deleted_likely


def _slice_first_object(text: str) -> str | None:
    """첫 `{`에서 짝이 맞는 `}`까지 — 글 안의 중괄호는 세지 않는다. 짝이 없으면 None."""
    start = text.find("{")
    if start < 0:
        return None
    depth = 0
    in_string = False
    escaped = False
    for position in range(start, len(text)):
        char = text[position]
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
        elif char == '"':
            in_string = True
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return text[start:position + 1]
    return None


def _read_ids(value: object, allowed: Collection[int]) -> tuple[int, ...]:
    if not isinstance(value, list):
        return ()
    found: list[int] = []
    for item in value:
        # bool은 int의 아래형이라 따로 막는다(true가 문단 1로 읽히지 않게)
        if isinstance(item, int) and not isinstance(item, bool) and item in allowed and item not in found:
            found.append(item)
        if len(found) == AI_RANK_MAX:
            break
    return tuple(found)


def parse_rank_reply(text: str, request: Mapping[int, Collection[int]]) -> dict[int, RankResult] | None:
    """응답 글 → 문단마다의 답. request는 As-is 문단 id → 그 문단 후보 To-be 문단 id. JSON을 못 읽으면 None(작업 전체 무효 — 원문은 남기지 않는다).

    요청에 없는 paragraph_id · 그 문단 후보에 없는 To-be 문단 id · 겹친 id는 버리고 3개까지만 받는다. 같은 문단이 두 번 오면 처음 것.
    deleted_likely는 참(true)일 때만 참이다. 답이 없는 문단은 결과에 없다(부른 쪽이 제안 없음으로 친다).
    """
    sliced = _slice_first_object(text)
    if sliced is None:
        return None
    try:
        data = json.loads(sliced)
    except (ValueError, RecursionError):
        return None
    items = data.get("items") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return None
    results: dict[int, RankResult] = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        paragraph_id = item.get("paragraph_id")
        if not isinstance(paragraph_id, int) or isinstance(paragraph_id, bool) or paragraph_id not in request or paragraph_id in results:
            continue
        results[paragraph_id] = RankResult(
            ranking=_read_ids(item.get("ranking"), request[paragraph_id]), deleted_likely=item.get("deleted_likely") is True,
        )
    return results


# --- 합치기 (N12-R7) ---


def merge_ai_candidates(
    text_found: Sequence[tuple[int, tuple[str, ...]]], ranking: Sequence[int],
    ancestors_of: Mapping[int, tuple[int, ...]] | None = None, *, limit: int = RECOMMEND_LIMIT,
) -> list[tuple[int, tuple[str, ...]]]:
    """추천 셋 — AI 순위가 먼저(근거 `ai`, 글자 겹침 위 limit에도 있으면 그 근거 `text` · `prev`를 뒤에), 남은 자리는 글자 겹침 차례로
    채우고 겹친 것은 뺀다. 모두 limit개까지. text_found는 rank_sections의 결과(차례가 순위)다.
    끝에 작은 단위 먼저(section_rank.order_small_first)를 한 번 더 — AI가 고른 것과 글자 겹침 위 것은 모두 가까운 후보로 보고, 셋 안에 자손이
    함께 있는 제목 문단을 그 뒤로 보낸다(사용자 결정 2026-12-15). ancestors_of가 없으면(나무 없음) 그대로다.
    """
    top_text = {paragraph_id: basis for paragraph_id, basis in text_found[:limit]}
    merged: list[tuple[int, tuple[str, ...]]] = []
    for paragraph_id in ranking:
        if len(merged) == limit:
            break
        extra = tuple(basis for basis in top_text.get(paragraph_id, ()) if basis in (BASIS_TEXT, BASIS_PREV))
        merged.append((paragraph_id, (BASIS_AI, *extra)))
    taken = {paragraph_id for paragraph_id, _ in merged}
    for paragraph_id, basis in text_found:
        if len(merged) == limit:
            break
        if paragraph_id not in taken:
            merged.append((paragraph_id, basis))
            taken.add(paragraph_id)
    if not ancestors_of:
        return merged
    basis_of = dict(merged)
    ids = [paragraph_id for paragraph_id, _ in merged]
    return [(paragraph_id, basis_of[paragraph_id]) for paragraph_id in order_small_first(ids, set(ids), ancestors_of)]
