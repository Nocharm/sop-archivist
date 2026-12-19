"""AI 보조 순위의 순수 규칙(N12) — 입력 해시(compute_input_hash), 프롬프트(build_rank_payload), 응답 읽기(parse_rank_reply),
추천 셋 합치기(merge_ai_candidates). DB를 모른다 — 판정마다 함수 하나다(G15).

예시 · 문단 글은 사내 모델에만 가고 로그에 남기지 않는다(G10). 점수는 다루지 않는다 — AI는 순위(To-be 문단 id 차례)만 낸다(D5).
줄까지 고르기(AI_SECTION_RANK_LINES_ENABLED, 사용자 결정 2026-12-15 줄 추천 Q6 B)가 켜지면 긴 후보 문단의 본문 줄을 번호와 함께 싣고, AI는 후보마다
줄 번호를 더 낸다(line_picks) — 카드의 근거 줄 · 줄 칸을 그 줄이 대신한다(pick_ai_reason_lines).
"""

import hashlib
import json
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field

from app.sop.section_rank import BASIS_AI, BASIS_PREV, BASIS_TEXT, RECOMMEND_LIMIT
from app.sop.segment import replace_unstorable_chars

AI_RANK_MAX = 3  # AI가 문단마다 내는 순위 수 — 화면 숫자 글쇠 1 · 2 · 3
PROMPT_EXAMPLE_TEXT = 300  # 예시 As-is 문단 글을 프롬프트에 싣는 길이(자)
PROMPT_PARAGRAPH_TEXT = 600  # As-is 문단 글을 프롬프트에 싣는 길이(자)
PROMPT_HEAD_TEXT = 150  # 후보 문단 첫 줄들을 싣는 길이(자)
TASK_SECTION_RANK = "section_rank"  # 데이터 구간의 task — 가짜 AI(frontend/scripts/fake-ai-server.mjs)가 이 값으로 답을 고른다
AI_LINE_CANDIDATES = 4  # 줄을 싣는 후보 수(As-is 문단마다, 후보 차례로 긴 문단만) — 늘리면 프롬프트가 그만큼 길어진다
AI_LINE_MAX = 30  # 후보 하나에 싣는 본문 줄 수 — 그 뒤 줄은 AI가 고를 수 없다(서버 근거 줄이 그대로 남는다)
PROMPT_LINE_TEXT = 120  # 줄 하나를 싣는 길이(자)
# 줄까지 고르기를 켠 입력 해시의 표시 — 켜고 끄면 해시가 달라져 받아 둔 순위를 다시 묻는다(결정 페이지에서 받아들임). 끈 채로는 해시가 그대로다.
# 2: 빈 고름("맞는 줄 없음 · 대부분")도 남긴다(재점검) — 그 전 행은 빈 답을 버려 서버 줄 칸으로 떨어졌으니 다시 묻는다
LINE_MODE_MARK = "lines-2"
# 프롬프트 판 — 입력 해시에 든다. 프롬프트 · 후보 칸을 바꾸면 올려서 받아 둔 순위를 다시 묻는다(2: 작은 단위 먼저, 2026-12-15 · 3: Batch가 찾은 곳 match, 2026-12-16)
RANK_PROMPT_VERSION = 3

SYSTEM_PROMPT = (
    "You help restructure SOP documents. For each OLD paragraph, rank up to 3 NEW paragraphs where its content most "
    "likely moved, choosing only from that paragraph's candidate ids. Prefer the most specific paragraph that actually holds "
    "the content (a step, a lettered item or a sub-clause) and rank its parent heading after it; rank a heading first only "
    "when the old paragraph is itself just a heading or its content covers that whole section. A candidate with `match` was "
    "found by comparing the text line by line: `same` holds the OLD text word for word, `similar` holds most of its words — "
    "rank these before candidates that only share a title or a topic, unless the meaning clearly differs. Set deleted_likely true only "
    "if the paragraph most likely does not appear in any new document. Answer with JSON only."
)
ANSWER_FORMAT = '{"items":[{"paragraph_id":<int>,"ranking":[<int>,...],"deleted_likely":<bool>}]}'
LINE_PROMPT = (
    "Some candidates also list their body lines, numbered from 1. For each such candidate you rank, also give the numbers of the "
    "lines that hold the OLD paragraph's content — only those lines, in any order; give an empty list when the content covers most "
    "of the candidate or matches none of its lines."
)
LINE_ANSWER_FORMAT = (
    '{"items":[{"paragraph_id":<int>,"ranking":[<int>,...],"deleted_likely":<bool>,'
    '"line_picks":[{"id":<candidate id>,"lines":[<line number>,...]}]}]}'
)
READING_NOTE = (
    "The data block holds `examples` (confirmed moves from earlier work, one line each: OLD text -> NEW paragraph) and "
    "`paragraphs` (each with its id, the kind of the old document, its text and its candidate NEW paragraphs — a candidate's "
    "`level` is its depth, 1 being the top, and `children` counts the paragraphs right under it). "
    f"Answer in this shape: {ANSWER_FORMAT}"
)
LINE_READING_NOTE = READING_NOTE.replace(ANSWER_FORMAT, LINE_ANSWER_FORMAT) + (
    " A candidate's `lines` (when present) are its body lines after the title line, each with its number `n`."
)


def build_rank_instructions(*, with_lines: bool) -> list[str]:
    """시스템 글 · 읽는 법 — 줄까지 고르기면 줄 고르기 문단과 그 답 꼴을 쓴다."""
    if with_lines:
        closing = " Answer with JSON only."
        return [SYSTEM_PROMPT.removesuffix(closing) + " " + LINE_PROMPT + closing, LINE_READING_NOTE]
    return [SYSTEM_PROMPT, READING_NOTE]


# --- 입력 해시 (N12-R3) ---


def compute_input_hash(
    paragraph_text: str, candidates: Collection[tuple[int, str]], examples: Collection[Sequence[object]], *, line_mode: bool = False,
) -> str:
    """sha256(As-is 문단 점수 글 + 후보 (To-be 문단 id, 문단 글 해시)의 집합 + 예시 내용의 집합) — 추천을 물을 때와 작업이 읽을 때 같은 값이면
    그 제안을 쓴다.

    차례와 예시 id는 넣지 않는다 — 앞 문단을 보내면 다음 문단의 후보 차례(앞 문단 가산)가 바뀌고 예시 행이 새 id로 다시 쓰이는데,
    그것만으로 미리 받아 둔 AI 순위를 버리지 않게(사람이 막 그 문단에 닿을 때). 예시는 내용(문단 글 · 대상 칸)으로 견준다.
    line_mode(줄까지 고르기)면 LINE_MODE_MARK를 더한다 — 끈 채로는 그 앞 해시와 같다(켜기 전에 받아 둔 순위를 버리지 않게).
    """
    parts: list[object] = [
        RANK_PROMPT_VERSION, paragraph_text, sorted([list(pair) for pair in candidates]),
        sorted([list(map(str, example)) for example in examples]),
    ]
    if line_mode:
        parts.append(LINE_MODE_MARK)
    body = json.dumps(parts, ensure_ascii=False)
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def compute_basis_hash(paragraph_text: str, allowed_doc_ids: Collection[int], ranked: Collection[tuple[int, str]]) -> str:
    """sha256(As-is 문단 점수 글 + 고를 수 있던 To-be 문서 id + 답이 가리킨 (To-be 문단 id, 문단 글 해시)) — 받아 둔 답이 선 바탕.

    입력 해시(compute_input_hash)는 앞 문단을 보낼 때마다(후보 집합의 앞 문단 가산 · 새 예시) 달라져 받아 둔 답이 버려졌다. 이 값은 그런
    것에는 그대로이고 As-is 글 · To-be 문서 거름 · 답이 가리킨 To-be 문단(지워짐 · 숨김 · 글 바뀜)이 달라질 때만 달라진다 — 같으면 새 답이
    올 때까지 옛 답을 보인다(사용자 결정 2026-12-19). 후보 전체 · 예시 · 줄까지 고르기 표시는 넣지 않는다.
    """
    body = json.dumps(
        [RANK_PROMPT_VERSION, "basis", paragraph_text, sorted(allowed_doc_ids), sorted([list(pair) for pair in ranked])], ensure_ascii=False,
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
    match: str = ""  # Batch가 찾은 갈래(same · similar) — 빈 값은 싣지 않는다
    lines: tuple[str, ...] = ()  # 줄까지 고르기에 싣는 본문 줄(대표 줄 뺌, 1부터 번호) — 비면 줄을 싣지 않는다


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
                        **({"match": candidate.match} if candidate.match else {}),
                        **({"lines": [
                            {"n": number, "text": _clean(line, PROMPT_LINE_TEXT)} for number, line in enumerate(candidate.lines, start=1)
                        ]} if candidate.lines else {}),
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
    """As-is 문단 하나의 AI 답 — ranking은 그 문단 후보 가운데 To-be 문단 id(겹침 없이 3개까지, 차례가 순위).
    line_picks는 줄을 실은 후보 → 고른 줄 번호(1부터, 작은 차례, 빈 답은 담지 않는다)."""

    ranking: tuple[int, ...]
    deleted_likely: bool
    line_picks: Mapping[int, tuple[int, ...]] = field(default_factory=dict)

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


def _read_line_picks(value: object, shown: Mapping[int, int]) -> dict[int, tuple[int, ...]]:
    """line_picks → 후보마다 줄 번호. shown은 줄을 실은 후보 → 실은 줄 수 — 그 밖의 후보 · 범위 밖 번호 · bool은 버리고, 같은 후보가
    두 번 오면 처음 것. 빈 목록은 빈 고름으로 담는다("맞는 줄 없음 · 대부분" — 줄 칸을 끈다, 재점검). 번호가 있었는데 다 버려졌으면 답이 없는 것으로 친다."""
    if not isinstance(value, list):
        return {}
    picks: dict[int, tuple[int, ...]] = {}
    for entry in value:
        if not isinstance(entry, dict):
            continue
        candidate_id = entry.get("id")
        if not isinstance(candidate_id, int) or isinstance(candidate_id, bool) or candidate_id not in shown or candidate_id in picks:
            continue
        numbers = entry.get("lines")
        if not isinstance(numbers, list):
            continue
        picked = sorted({
            number for number in numbers
            if isinstance(number, int) and not isinstance(number, bool) and 1 <= number <= shown[candidate_id]
        })
        if picked or not numbers:
            picks[candidate_id] = tuple(picked)
    return picks


def parse_rank_reply(
    text: str, request: Mapping[int, Collection[int]], shown_lines: Mapping[int, Mapping[int, int]] | None = None,
) -> dict[int, RankResult] | None:
    """응답 글 → 문단마다의 답. request는 As-is 문단 id → 그 문단 후보 To-be 문단 id. JSON을 못 읽으면 None(작업 전체 무효 — 원문은 남기지 않는다).

    요청에 없는 paragraph_id · 그 문단 후보에 없는 To-be 문단 id · 겹친 id는 버리고 3개까지만 받는다. 같은 문단이 두 번 오면 처음 것.
    deleted_likely는 참(true)일 때만 참이다. 답이 없는 문단은 결과에 없다(부른 쪽이 제안 없음으로 친다).
    shown_lines(줄까지 고르기 — As-is 문단 → 줄을 실은 후보 → 실은 줄 수)가 있으면 line_picks도 읽는다(_read_line_picks). 없으면 무시한다.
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
        shown = (shown_lines or {}).get(paragraph_id)
        results[paragraph_id] = RankResult(
            ranking=_read_ids(item.get("ranking"), request[paragraph_id]), deleted_likely=item.get("deleted_likely") is True,
            line_picks=_read_line_picks(item.get("line_picks"), shown) if shown else {},
        )
    return results


# --- AI 줄 (사용자 결정 2026-12-15 줄 추천 Q6 B) ---


def pick_ai_reason_lines(picked: Collection[int], body_line_ids: Sequence[int]) -> tuple[int, ...]:
    """AI가 고른 줄(제안에 남은 줄 id) 가운데 지금 그 후보의 본문 줄(보이는 내용 줄, 대표 줄 뺌, 문서 차례)인 것 — 문서 차례로. 비면 서버 근거 줄을 쓴다
    (그사이 숨거나 옮겨 간 줄은 빠진다). 카드의 근거 줄과 줄 칸(can_send_ai_lines)이 이 줄로 정해진다."""
    wanted = set(picked)
    return tuple(line_id for line_id in body_line_ids if line_id in wanted)


# --- 합치기 (N12-R7) ---


def merge_ai_candidates(
    text_found: Sequence[tuple[int, tuple[str, ...]]], ranking: Sequence[int], *, limit: int = RECOMMEND_LIMIT,
) -> list[tuple[int, tuple[str, ...]]]:
    """추천 셋 — AI 순위가 먼저(근거 `ai`, 글자 겹침 위 limit에도 있으면 그 근거 `text` · `prev`를 뒤에), 남은 자리는 글자 겹침 차례로
    채우고 겹친 것은 뺀다. 모두 limit개까지. text_found는 rank_sections의 결과(차례가 순위)다.
    AI가 낸 차례는 다시 세우지 않는다(사용자 결정 2026-12-15 재점검) — 프롬프트가 이미 가장 구체적인 문단을 먼저 고르게 묻고, 작은 단위 먼저를
    다시 걸면 AI가 일부러 고른 제목(장 제목 → 장 제목)이나 줄을 고른 윗문단이 자식 뒤로 밀렸다. 글자 겹침 차례는 rank_sections가 이미 세웠다.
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
    return merged
