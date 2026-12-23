"""작업 종류 section_rank(N12-R3) — As-is 문단 10개까지의 N08 후보 위 8을, 비슷한 확정 매핑(예시)을 본보기로 사내 모델이 다시
매긴다. load(세션) → compute(세션 없음, AI 호출) → apply(제안 행만 쓴다). payload에 line_ids가 있으면 그 문단 하나에서 사람이 고른 줄만
묻는 작업이고 제안은 (문단, line_key) 행이다(사용자 결정 2026-12-14).

매핑(mappings)에는 쓰지 않는다 — 제안은 ai_suggestions에만 남고 사람이 눌러야 저장된다(G9, 검사 test_invariants). 프롬프트 ·
응답 원문은 로그에 남기지 않는다(G10). 입력은 추천 요청과 같은 함수(recommend.load_rank_inputs)로 읽어 해시가 맞는다.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import CallPlan
from app.sop.ai.constants import AI_JOB_TOTAL_SECONDS, REASK_KEY
from app.sop.ai.jobs import RUN_NOTE_KEYS
from app.sop.ai.llm import build_messages, call_llm, ensure_llm_enabled, list_tried, note_job_answer, resolve_job_plan
from app.sop.ai.rank_rules import (
    AI_LINE_CANDIDATES,
    AI_LINE_MAX,
    PROMPT_HEAD_TEXT,
    PromptCandidate,
    PromptExample,
    PromptParagraph,
    RankResult,
    build_rank_instructions,
    build_rank_payload,
    parse_rank_reply,
)
from app.sop.ai.runner import AiCallFailed, is_section_rank_lines_on
from app.sop.examples import load_paragraph_briefs
from app.sop.models import AiJob, AiSuggestion, Bundle, Document
from app.sop.recommend import RankInput, load_line_choices, load_rank_inputs

SECTION_RANK_FEATURE = "section_rank"  # 사용량 표(ai_usage_events)의 기능 이름
MAX_LINE_SUGGESTIONS = 20  # 문단 하나에 남기는 고른 줄 제안 수(최근 것부터) — 고를 때마다 줄 묶음이 달라 행이 쌓이지 않게. 줄이면 오래된 줄 고름은 다시 묻는다
NO_SUGGESTION = RankResult(ranking=(), deleted_likely=False)


@dataclass(frozen=True)
class RankLoaded:
    """load가 읽은 것 — compute는 이것만 본다(세션 없음). request는 As-is 문단 → 후보 To-be 문단 id(응답 읽기의 기준)."""

    login_id: str
    tobe_doc_ids: tuple[int, ...]
    line_ids: tuple[int, ...] | None  # 고른 줄 작업이면 그 줄(payload) — 문단 전체 작업은 None
    line_key: str  # 제안 행의 줄 열쇠 — 문단 전체 작업은 빈 값
    hashes: Mapping[int, str]
    inputs: Mapping[int, RankInput]  # 물은 문단의 읽은 때 입력 — apply가 답이 선 바탕이 그대로인지 견준다
    request: Mapping[int, tuple[int, ...]]
    payload: Mapping[str, object]
    plan: CallPlan | None  # 부를 모델의 차례(app.ai_models) — 물을 것이 없으면 None
    # 줄까지 고르기(사용자 결정 2026-12-15 줄 추천 Q6 B) — As-is 문단 → 줄을 실은 후보 → 실은 줄 id(프롬프트 번호 차례). 끄면 빈 것
    shown_lines: Mapping[int, Mapping[int, tuple[int, ...]]] = field(default_factory=dict)
    with_lines: bool = False


@dataclass(frozen=True)
class RankAnswer:
    """compute의 답 — As-is 문단마다의 순위와 실제로 답한 모델(넘겼으면 넘긴 모델도). 묻지 않았으면 모델은 빈 값."""

    results: Mapping[int, RankResult]
    model: str = ""
    switched_from: str = ""


def collect_examples(inputs: Sequence[RankInput]) -> list[PromptExample]:
    """문단마다 붙은 예시를 한 목록으로 — 같은 예시는 한 번, 처음 나온 차례."""
    seen: set[int] = set()
    examples = []
    for item in inputs:
        for example in item.examples:
            if example.id in seen:
                continue
            seen.add(example.id)
            examples.append(PromptExample(
                asis_text=example.asis_text, target_kind=example.target_kind, tobe_kind=example.tobe_kind,
                tobe_label=example.tobe_label, tobe_title=example.tobe_title,
            ))
    return examples


async def _load_suggestion_hashes(session: AsyncSession, paragraph_ids: Sequence[int], line_key: str) -> dict[int, str]:
    if not paragraph_ids:
        return {}
    rows = await session.execute(
        select(AiSuggestion.paragraph_id, AiSuggestion.input_hash)
        .where(AiSuggestion.paragraph_id.in_(paragraph_ids), AiSuggestion.line_key == line_key)
    )
    return {row.paragraph_id: row.input_hash for row in rows}


async def _prune_line_suggestions(session: AsyncSession, paragraph_ids: Sequence[int]) -> None:
    """문단마다 고른 줄 제안을 최근 MAX_LINE_SUGGESTIONS개만 남긴다(문단 전체 행은 그대로)."""
    rows = (await session.execute(
        select(AiSuggestion.id, AiSuggestion.paragraph_id)
        .where(AiSuggestion.paragraph_id.in_(paragraph_ids), AiSuggestion.line_key != "")
        .order_by(AiSuggestion.paragraph_id, AiSuggestion.id.desc())
    )).all()
    seen: dict[int, int] = {}
    old = []
    for row in rows:
        seen[row.paragraph_id] = seen.get(row.paragraph_id, 0) + 1
        if seen[row.paragraph_id] > MAX_LINE_SUGGESTIONS:
            old.append(row.id)
    if old:
        await session.execute(delete(AiSuggestion).where(AiSuggestion.id.in_(old)))


def pick_line_candidates(
    items: Sequence[RankInput], choices: Mapping[int, Sequence[tuple[int, str]]],
) -> dict[int, dict[int, tuple[tuple[int, str], ...]]]:
    """As-is 문단마다 줄을 실을 후보 — 후보 차례(글자 겹침 → 제목 문단의 자식)로 줄을 고를 수 있는 긴 문단(choices) AI_LINE_CANDIDATES개,
    줄은 앞 AI_LINE_MAX개(그 뒤 줄은 AI가 고를 수 없고 서버 근거 줄이 남는다)."""
    picked: dict[int, dict[int, tuple[tuple[int, str], ...]]] = {}
    for item in items:
        shown: dict[int, tuple[tuple[int, str], ...]] = {}
        for paragraph_id, _, _ in item.ai_candidates:
            if len(shown) == AI_LINE_CANDIDATES:
                break
            if paragraph_id in choices:
                shown[paragraph_id] = tuple(choices[paragraph_id][:AI_LINE_MAX])
        picked[item.paragraph_id] = shown
    return picked


async def load_prompt_paragraphs(
    session: AsyncSession, items: Sequence[RankInput], *, with_lines: bool = False,
) -> tuple[list[PromptParagraph], dict[int, dict[int, tuple[int, ...]]]]:
    """As-is 문단마다 프롬프트 재료 — 후보 To-be 문단의 요약(load_paragraph_briefs)과 As-is 문서 종류. 순위 작업이 쓴다.
    with_lines(줄까지 고르기)면 긴 후보의 본문 줄도 싣고, 실은 줄 id(As-is 문단 → 후보 → 줄, 프롬프트 번호 차례)를 함께 돌려준다."""
    candidate_ids = {paragraph_id for item in items for paragraph_id, _, _ in item.ai_candidates}
    briefs = await load_paragraph_briefs(session, candidate_ids, PROMPT_HEAD_TEXT)
    line_candidates = pick_line_candidates(items, await load_line_choices(session, candidate_ids)) if with_lines and items else {}
    kinds = dict((await session.execute(
        select(Document.id, Document.kind).where(Document.id.in_({item.document_id for item in items}))
    )).all()) if items else {}
    shown_ids = {
        asis_id: {paragraph_id: tuple(line_id for line_id, _ in lines) for paragraph_id, lines in shown.items()}
        for asis_id, shown in line_candidates.items()
    }
    return [
        PromptParagraph(
            id=item.paragraph_id, doc_kind=kinds.get(item.document_id, "other"), text=item.prompt_text,
            candidates=tuple(
                PromptCandidate(
                    id=brief.paragraph_id, doc_no=brief.doc_no, label=brief.label, title=brief.title, head=brief.head,
                    level=level, children=children, match=item.match_of.get(paragraph_id, ""),
                    lines=tuple(text for _, text in line_candidates.get(item.paragraph_id, {}).get(paragraph_id, ())),
                )
                for paragraph_id, level, children in item.ai_candidates
                if (brief := briefs.get(paragraph_id)) is not None
            ),
        )
        for item in items
    ], shown_ids


async def ask_section_rank(
    login_id: str, feature: str, payload: Mapping[str, object], request: Mapping[int, tuple[int, ...]], *, plan: CallPlan | None = None,
    shown_lines: Mapping[int, Mapping[int, Sequence[int]]] | None = None, with_lines: bool = False,
) -> RankAnswer:
    """사내 모델에 한 번 묻는다(세션 없음) — 차례(plan)의 첫 모델이 답하지 못하면 다음 모델로 넘어간다(전체 상한 AI_JOB_TOTAL_SECONDS).
    응답을 읽지 못하면 invalid_reply로 실패한다(응답 원문은 남기지 않는다). 물을 묶음이 없으면 빈 답.
    with_lines면 줄 고르기 지시를 싣고, shown_lines(실은 줄)의 수로 line_picks를 읽는다."""
    if not request:
        return RankAnswer(results={})
    ensure_llm_enabled()
    reply = await call_llm(
        login_id=login_id, feature=feature, messages=build_messages(build_rank_instructions(with_lines=with_lines), payload),
        reasoning="low", plan=plan, total_seconds=AI_JOB_TOTAL_SECONDS,
    )
    counts = {
        asis_id: {paragraph_id: len(line_ids) for paragraph_id, line_ids in shown.items()} for asis_id, shown in (shown_lines or {}).items()
    } if with_lines else None
    results = parse_rank_reply(reply.content, request, counts)
    if results is None:
        raise AiCallFailed("invalid_reply", list_tried(reply))
    return RankAnswer(results=results, model=reply.model, switched_from=reply.switched_from)


def build_line_picks(result: RankResult, shown: Mapping[int, Sequence[int]]) -> dict[str, list[int]]:
    """제안 행의 line_picks — AI가 고른 줄 번호(1부터)를 실은 줄 id로(JSON이라 열쇠는 글자). 빈 목록은 AI가 "맞는 줄 없음 · 대부분"이라 답한
    후보(줄 칸을 끈다), 열쇠가 없으면 그 후보의 줄을 답하지 않은 것."""
    return {
        str(paragraph_id): [shown[paragraph_id][number - 1] for number in numbers]
        for paragraph_id, numbers in result.line_picks.items()
        if paragraph_id in shown
    }


def _build_reask_job(job: AiJob, paragraph_ids: list[int]) -> AiJob:
    """답에서 빠진 문단만 다시 묻는 작업 — 요청 · 사람 · 순위 · 고른 모델은 처음 작업 그대로(상단 바 목록에서도 한 요청이다)."""
    return AiJob(
        bundle_id=job.bundle_id, kind=job.kind, status="queued", paragraph_ids=paragraph_ids,
        payload={**{key: value for key, value in (job.payload or {}).items() if key not in RUN_NOTE_KEYS}, REASK_KEY: True},
        requested_by=job.requested_by, request_id=job.request_id, priority=job.priority, background=job.background,
    )


class SectionRankHandler:
    """N12-R3의 세 단계."""

    async def load(self, session: AsyncSession, job: AiJob) -> RankLoaded | None:
        """묶음 · 대상 문단 · 후보 위 8 · 예시를 읽는다. 이미 같은 해시의 제안이 있는 문단과 그사이 사람이 보낸 문단은 뺀다.
        묶음이 지워졌으면 None(stale)."""
        bundle = await session.get(Bundle, job.bundle_id)
        if bundle is None:
            return None
        payload = job.payload or {}
        tobe_doc_ids = tuple(int(doc_id) for doc_id in payload.get("tobe_doc_ids", ()))
        line_ids = tuple(int(line_id) for line_id in payload["line_ids"]) if payload.get("line_ids") else None
        line_key = str(payload.get("line_key", ""))
        # 고른 줄 작업은 쌓을 때의 열쇠 그대로인 대상만 — 그사이 그 문단 줄이 바뀌어 열쇠가 달라졌으면 물을 것이 없다
        inputs = [
            item for item in await load_rank_inputs(
                session, bundle, list(job.paragraph_ids), tobe_doc_ids, line_ids=line_ids, asked_paragraph_id=payload.get("asked_paragraph_id"),
            )
            if item.line_key == line_key
        ]
        done = await _load_suggestion_hashes(session, [item.paragraph_id for item in inputs], line_key)
        todo = [item for item in inputs if item.should_ask and done.get(item.paragraph_id) != item.input_hash]
        with_lines = is_section_rank_lines_on()
        paragraphs, shown_lines = await load_prompt_paragraphs(session, todo, with_lines=with_lines)
        return RankLoaded(
            login_id=job.requested_by, tobe_doc_ids=tobe_doc_ids, line_ids=line_ids, line_key=line_key,
            hashes={item.paragraph_id: item.input_hash for item in todo}, inputs={item.paragraph_id: item for item in todo},
            request={paragraph.id: tuple(candidate.id for candidate in paragraph.candidates) for paragraph in paragraphs},
            payload=build_rank_payload(collect_examples(todo), paragraphs),
            # 사람이 고른 모델(payload.model)도 실행 때 다시 판정한다 — 그사이 꺼졌으면 차례의 다음 모델이 답한다
            plan=await resolve_job_plan(session, job, SECTION_RANK_FEATURE) if paragraphs else None,
            shown_lines=shown_lines, with_lines=with_lines,
        )

    async def compute(self, job: AiJob, loaded: object) -> RankAnswer:
        """AI 한 번 — 응답을 읽지 못하면 작업 전체가 invalid_reply로 실패한다(응답 원문은 남기지 않는다)."""
        if not isinstance(loaded, RankLoaded):
            raise TypeError("section_rank compute expects RankLoaded")
        return await ask_section_rank(
            loaded.login_id, SECTION_RANK_FEATURE, loaded.payload, loaded.request, plan=loaded.plan,
            shown_lines=loaded.shown_lines, with_lines=loaded.with_lines,
        )

    async def apply(self, session: AsyncSession, job: AiJob, loaded: object, computed: object) -> str:
        """문단마다(고른 줄 작업이면 그 줄 묶음에) 제안 한 행(같은 열쇠의 앞 제안은 지운다). 입력을 다시 읽어 해시가 지금과 다르고 답이 선 바탕
        (RankInput.compute_basis)도 달라진 문단은 쓰지 않는다 — 하나도 못 쓰면 stale. 해시만 달라진 답(묻는 사이 앞 문단을 보냈다)은 물은 때의
        해시로 남긴다 — 추천이 옛 답으로 보이고 새 답을 다시 묻는다(사용자 결정 2026-12-19).
        비어 있는 답은 빈 제안으로 남긴다(같은 질문을 되풀이하지 않게). 답에서 아예 빠진 문단은 그 문단만 든 작업으로 한 번 더 묻고(같은 요청 ·
        같은 순위), 다시 물은 작업에서도 빠지면 빈 제안으로 남긴다 — 그동안 받아 둔 옛 답은 그대로다."""
        if not isinstance(loaded, RankLoaded) or not isinstance(computed, RankAnswer):
            raise TypeError("section_rank apply expects RankLoaded and RankAnswer")
        if not loaded.request:
            return "done"
        note_job_answer(job, computed.model, computed.switched_from)
        results = computed.results
        bundle = await session.get(Bundle, job.bundle_id)
        if bundle is None:
            return "stale"
        current = {
            item.paragraph_id: item
            for item in await load_rank_inputs(session, bundle, list(loaded.hashes), loaded.tobe_doc_ids, line_ids=loaded.line_ids)
            if item.line_key == loaded.line_key
        }
        missing = [] if (job.payload or {}).get(REASK_KEY) else [key for key in loaded.request if key not in results and key in current]
        if missing:
            session.add(_build_reask_job(job, missing))
        stored = await _load_suggestion_hashes(session, list(current), loaded.line_key)
        bases: dict[int, str] = {}  # 쓸 문단 → 지금 입력에서 그 답이 선 바탕
        for paragraph_id, expected in loaded.hashes.items():
            item = current.get(paragraph_id)
            if item is None or paragraph_id in missing:
                continue
            ranking = results.get(paragraph_id, NO_SUGGESTION).ranking
            basis = item.compute_basis(ranking)
            if item.input_hash == expected:
                bases[paragraph_id] = basis
            # 해시만 달라진 답 — 그사이 다른 작업이 지금 해시에 맞는 답을 이미 남겼으면 덮지 않는다(맞는 답이 옛 답으로 돌아간다)
            elif stored.get(paragraph_id) != item.input_hash and basis == loaded.inputs[paragraph_id].compute_basis(ranking):
                bases[paragraph_id] = basis
        fresh = list(bases)
        if not fresh:
            return "done" if missing else "stale"
        await session.execute(delete(AiSuggestion).where(AiSuggestion.paragraph_id.in_(fresh), AiSuggestion.line_key == loaded.line_key))
        session.add_all(
            AiSuggestion(
                bundle_id=job.bundle_id, paragraph_id=paragraph_id, line_key=loaded.line_key, job_id=job.id,
                ranking=list(results.get(paragraph_id, NO_SUGGESTION).ranking),
                deleted_likely=results.get(paragraph_id, NO_SUGGESTION).deleted_likely,
                input_hash=loaded.hashes[paragraph_id], basis_hash=bases[paragraph_id], model=computed.model, switched_from=computed.switched_from,
                line_picks=build_line_picks(results.get(paragraph_id, NO_SUGGESTION), loaded.shown_lines.get(paragraph_id, {}))
                if loaded.with_lines else None,
            )
            for paragraph_id in fresh
        )
        if loaded.line_key:
            await session.flush()
            await _prune_line_suggestions(session, fresh)
        return "done"
