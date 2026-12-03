"""작업 종류 section_rank(N12-R3) — 번호 묶음 10개까지의 N08 후보 위 8을, 비슷한 확정 매핑(예시)을 본보기로 사내 모델이 다시
매긴다. load(세션) → compute(세션 없음, AI 호출) → apply(묶음 잠금, 제안 행만 쓴다).

매핑(mappings)에는 쓰지 않는다 — 제안은 ai_suggestions에만 남고 사람이 눌러야 저장된다(G9, 검사 test_invariants). 프롬프트 ·
응답 원문은 로그에 남기지 않는다(G10). 입력은 추천 요청과 같은 함수(recommend.load_rank_inputs)로 읽어 해시가 맞는다.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.ai.llm import build_messages, call_llm, ensure_llm_enabled
from app.sop.ai.rank_rules import (
    PROMPT_HEAD_TEXT,
    READING_NOTE,
    SYSTEM_PROMPT,
    PromptCandidate,
    PromptExample,
    PromptGroup,
    RankResult,
    build_rank_payload,
    parse_rank_reply,
)
from app.sop.ai.runner import AiCallFailed
from app.sop.examples import load_node_briefs
from app.sop.models import AiJob, AiSuggestion, Bundle, Document
from app.sop.recommend import RankInput, load_rank_inputs

SECTION_RANK_FEATURE = "section_rank"  # 사용량 표(ai_usage_events)의 기능 이름
NO_SUGGESTION = RankResult(ranking=(), deleted_likely=False)


@dataclass(frozen=True)
class RankLoaded:
    """load가 읽은 것 — compute는 이것만 본다(세션 없음). request는 묶음 → 후보 마디 id(응답 읽기의 기준)."""

    login_id: str
    tobe_doc_ids: tuple[int, ...]
    hashes: Mapping[int, str]
    request: Mapping[int, tuple[int, ...]]
    payload: Mapping[str, object]


def _collect_examples(inputs: Sequence[RankInput]) -> list[PromptExample]:
    """묶음마다 붙은 예시를 한 목록으로 — 같은 예시는 한 번, 처음 나온 차례."""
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


async def _load_suggestion_hashes(session: AsyncSession, group_ids: Sequence[int]) -> dict[int, str]:
    if not group_ids:
        return {}
    rows = await session.execute(select(AiSuggestion.group_id, AiSuggestion.input_hash).where(AiSuggestion.group_id.in_(group_ids)))
    return {row.group_id: row.input_hash for row in rows}


class SectionRankHandler:
    """N12-R3의 세 단계."""

    async def load(self, session: AsyncSession, job: AiJob) -> RankLoaded | None:
        """묶음 · 대상 묶음 · 후보 위 8 · 예시를 읽는다. 이미 같은 해시의 제안이 있는 묶음과 그사이 사람이 보낸 묶음은 뺀다.
        묶음이 지워졌으면 None(stale)."""
        bundle = await session.get(Bundle, job.bundle_id)
        if bundle is None:
            return None
        tobe_doc_ids = tuple(int(doc_id) for doc_id in (job.payload or {}).get("tobe_doc_ids", ()))
        inputs = await load_rank_inputs(session, bundle, list(job.group_ids), tobe_doc_ids)
        done = await _load_suggestion_hashes(session, [item.group_id for item in inputs])
        todo = [item for item in inputs if item.score_text and not item.is_assigned and done.get(item.group_id) != item.input_hash]
        briefs = await load_node_briefs(
            session, {node_id for item in todo for node_id, _ in item.text_found}, bundle.output_lang, PROMPT_HEAD_TEXT
        )
        kinds = dict((await session.execute(
            select(Document.id, Document.kind).where(Document.id.in_({item.document_id for item in todo}))
        )).all()) if todo else {}
        groups = [
            PromptGroup(
                id=item.group_id, doc_kind=kinds.get(item.document_id, "other"), text=item.prompt_text,
                candidates=tuple(
                    PromptCandidate(id=brief.node_id, doc_no=brief.doc_no, label=brief.label, title=brief.title, head=brief.head)
                    for node_id, _ in item.text_found
                    if (brief := briefs.get(node_id)) is not None
                ),
            )
            for item in todo
        ]
        return RankLoaded(
            login_id=job.requested_by, tobe_doc_ids=tobe_doc_ids,
            hashes={item.group_id: item.input_hash for item in todo},
            request={group.id: tuple(candidate.id for candidate in group.candidates) for group in groups},
            payload=build_rank_payload(_collect_examples(todo), groups),
        )

    async def compute(self, job: AiJob, loaded: object) -> dict[int, RankResult]:
        """AI 한 번 — 응답을 읽지 못하면 작업 전체가 invalid_reply로 실패한다(응답 원문은 남기지 않는다)."""
        if not isinstance(loaded, RankLoaded):
            raise TypeError("section_rank compute expects RankLoaded")
        if not loaded.request:
            return {}
        ensure_llm_enabled()
        reply = await call_llm(
            login_id=loaded.login_id, feature=SECTION_RANK_FEATURE,
            messages=build_messages([SYSTEM_PROMPT, READING_NOTE], loaded.payload), reasoning="low",
        )
        results = parse_rank_reply(reply.content, loaded.request)
        if results is None:
            raise AiCallFailed("invalid_reply")
        return results

    async def apply(self, session: AsyncSession, job: AiJob, loaded: object, computed: object) -> str:
        """묶음마다 제안 한 행(앞 제안은 지운다). 입력을 다시 읽어 해시가 지금과 다른 묶음은 쓰지 않는다 — 하나도 못 쓰면 stale.
        답이 없거나 비어 있는 묶음도 빈 제안으로 남긴다(같은 질문을 되풀이하지 않게)."""
        if not isinstance(loaded, RankLoaded) or not isinstance(computed, dict):
            raise TypeError("section_rank apply expects RankLoaded and a result dict")
        if not loaded.request:
            return "done"
        bundle = await session.get(Bundle, job.bundle_id)
        if bundle is None:
            return "stale"
        current = {
            item.group_id: item.input_hash
            for item in await load_rank_inputs(session, bundle, list(loaded.hashes), loaded.tobe_doc_ids)
        }
        fresh = [group_id for group_id, expected in loaded.hashes.items() if current.get(group_id) == expected]
        if not fresh:
            return "stale"
        await session.execute(delete(AiSuggestion).where(AiSuggestion.group_id.in_(fresh)))
        session.add_all(
            AiSuggestion(
                bundle_id=job.bundle_id, group_id=group_id, job_id=job.id,
                ranking=list(computed.get(group_id, NO_SUGGESTION).ranking),
                deleted_likely=computed.get(group_id, NO_SUGGESTION).deleted_likely,
                input_hash=loaded.hashes[group_id],
            )
            for group_id in fresh
        )
        return "done"
