"""AI 보조 순위의 순수 규칙(N12) — 입력 해시(compute_input_hash), 프롬프트(build_rank_payload), 응답 읽기(parse_rank_reply),
추천 셋 합치기(merge_ai_candidates). DB를 모른다 — 판정마다 함수 하나다(G15).

예시 · 묶음 글은 사내 모델에만 가고 로그에 남기지 않는다(G10). 점수는 다루지 않는다 — AI는 순위(마디 id 차례)만 낸다(D5).
"""

import hashlib
import json
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass

from app.sop.section_rank import BASIS_AI, BASIS_PREV, BASIS_TEXT, RECOMMEND_LIMIT
from app.sop.segment import replace_unstorable_chars

AI_RANK_MAX = 3  # AI가 묶음마다 내는 순위 수 — 화면 숫자 글쇠 1 · 2 · 3
PROMPT_EXAMPLE_TEXT = 300  # 예시 묶음 글을 프롬프트에 싣는 길이(자)
PROMPT_GROUP_TEXT = 600  # 묶음 글을 프롬프트에 싣는 길이(자)
PROMPT_HEAD_TEXT = 150  # 후보 섹션 첫 줄들을 싣는 길이(자)
TASK_SECTION_RANK = "section_rank"  # 데이터 구간의 task — 가짜 AI(frontend/scripts/fake-ai-server.mjs)가 이 값으로 답을 고른다

SYSTEM_PROMPT = (
    "You help restructure SOP documents. For each OLD paragraph group, rank up to 3 NEW sections where its content most "
    "likely moved, choosing only from that group's candidate ids. Set deleted_likely true only if the group most likely does "
    "not appear in any new document. Answer with JSON only."
)
ANSWER_FORMAT = '{"items":[{"group_id":<int>,"ranking":[<int>,...],"deleted_likely":<bool>}]}'
READING_NOTE = (
    "The data block holds `examples` (confirmed moves from earlier work, one line each: OLD text -> NEW section) and "
    "`groups` (each with its id, the kind of the old document, its text and its candidate NEW sections). "
    f"Answer in this shape: {ANSWER_FORMAT}"
)


# --- 입력 해시 (N12-R3) ---


def compute_input_hash(
    group_text: str, candidates: Collection[tuple[int, str]], examples: Collection[Sequence[object]]
) -> str:
    """sha256(묶음 점수 글 + 후보 (마디 id, 섹션 글 해시)의 집합 + 예시 내용의 집합) — 추천을 물을 때와 작업이 읽을 때 같은 값이면
    그 제안을 쓴다.

    차례와 예시 id는 넣지 않는다 — 앞 묶음을 보내면 다음 묶음의 후보 차례(앞 묶음 가산)가 바뀌고 예시 행이 새 id로 다시 쓰이는데,
    그것만으로 미리 받아 둔 AI 순위를 버리지 않게(사람이 막 그 묶음에 닿을 때). 예시는 내용(묶음 글 · 대상 칸)으로 견준다.
    """
    body = json.dumps(
        [group_text, sorted([list(pair) for pair in candidates]), sorted([list(map(str, example)) for example in examples])],
        ensure_ascii=False,
    )
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def hash_section_text(text: str) -> str:
    """섹션 점수 글의 해시 — 색인을 지을 때 한 번 세어 둔다."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# --- 프롬프트 (N12-R4) ---


@dataclass(frozen=True)
class PromptExample:
    """예시 한 줄의 재료 — target_kind가 node가 아니면 Deleted · N/A."""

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


@dataclass(frozen=True)
class PromptGroup:
    id: int
    doc_kind: str
    text: str
    candidates: tuple[PromptCandidate, ...]


def _clean(text: str, limit: int) -> str:
    return replace_unstorable_chars(text)[:limit]


def format_example_line(example: PromptExample) -> str:
    """`OLD: <글 300자> → NEW: <종류> <라벨> "<제목>"` — 삭제 예시는 `→ Deleted`, 범위 밖은 `→ N/A`."""
    old = _clean(example.asis_text, PROMPT_EXAMPLE_TEXT)
    if example.target_kind == "deleted":
        return f"OLD: {old} → Deleted"
    if example.target_kind == "na":
        return f"OLD: {old} → N/A"
    return f'OLD: {old} → NEW: {example.tobe_kind or "other"} {_clean(example.tobe_label, 100)} "{_clean(example.tobe_title, 200)}"'


def build_rank_payload(examples: Sequence[PromptExample], groups: Sequence[PromptGroup]) -> dict[str, object]:
    """데이터 구간(llm.wrap_data) — 예시 줄들과 묶음마다 id · 문서 종류 · 글 · 후보. 글은 모두 replace_unstorable_chars를 거친다."""
    return {
        "task": TASK_SECTION_RANK,
        "examples": [format_example_line(example) for example in examples],
        "groups": [
            {
                "id": group.id,
                "doc_kind": group.doc_kind,
                "text": _clean(group.text, PROMPT_GROUP_TEXT),
                "candidates": [
                    {
                        "id": candidate.id, "doc_no": _clean(candidate.doc_no, 100), "label": _clean(candidate.label, 100),
                        "title": _clean(candidate.title, 200), "head": _clean(candidate.head, PROMPT_HEAD_TEXT),
                    }
                    for candidate in group.candidates
                ],
            }
            for group in groups
        ],
    }


# --- 응답 읽기 (N12-R5) ---


@dataclass(frozen=True)
class RankResult:
    """묶음 하나의 AI 답 — ranking은 그 묶음 후보 가운데 마디 id(겹침 없이 3개까지, 차례가 순위)."""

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
        # bool은 int의 아래형이라 따로 막는다(true가 마디 1로 읽히지 않게)
        if isinstance(item, int) and not isinstance(item, bool) and item in allowed and item not in found:
            found.append(item)
        if len(found) == AI_RANK_MAX:
            break
    return tuple(found)


def parse_rank_reply(text: str, request: Mapping[int, Collection[int]]) -> dict[int, RankResult] | None:
    """응답 글 → 묶음마다의 답. request는 묶음 id → 그 묶음 후보 마디 id. JSON을 못 읽으면 None(작업 전체 무효 — 원문은 남기지 않는다).

    요청에 없는 group_id · 그 묶음 후보에 없는 마디 id · 겹친 id는 버리고 3개까지만 받는다. 같은 묶음이 두 번 오면 처음 것.
    deleted_likely는 참(true)일 때만 참이다. 답이 없는 묶음은 결과에 없다(부른 쪽이 제안 없음으로 친다).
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
        group_id = item.get("group_id")
        if not isinstance(group_id, int) or isinstance(group_id, bool) or group_id not in request or group_id in results:
            continue
        results[group_id] = RankResult(
            ranking=_read_ids(item.get("ranking"), request[group_id]), deleted_likely=item.get("deleted_likely") is True,
        )
    return results


# --- 합치기 (N12-R7) ---


def merge_ai_candidates(
    text_found: Sequence[tuple[int, tuple[str, ...]]], ranking: Sequence[int], *, limit: int = RECOMMEND_LIMIT
) -> list[tuple[int, tuple[str, ...]]]:
    """추천 셋 — AI 순위가 먼저(근거 `ai`, 글자 겹침 위 limit에도 있으면 그 근거 `text` · `prev`를 뒤에), 남은 자리는 글자 겹침 차례로
    채우고 겹친 것은 뺀다. 모두 limit개까지. text_found는 rank_sections의 결과(차례가 순위)다.
    """
    top_text = {node_id: basis for node_id, basis in text_found[:limit]}
    merged: list[tuple[int, tuple[str, ...]]] = []
    for node_id in ranking:
        if len(merged) == limit:
            break
        extra = tuple(basis for basis in top_text.get(node_id, ()) if basis in (BASIS_TEXT, BASIS_PREV))
        merged.append((node_id, (BASIS_AI, *extra)))
    taken = {node_id for node_id, _ in merged}
    for node_id, basis in text_found:
        if len(merged) == limit:
            break
        if node_id not in taken:
            merged.append((node_id, basis))
            taken.add(node_id)
    return merged
