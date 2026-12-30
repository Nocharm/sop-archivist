"""Change summary · 사유 AI 제안의 서비스 — 물음 재료 읽기(load_question), 요청(작업 쌓기), 상태 읽기. 실행은 ai.change_summary_job이 한다.

AI 층은 매핑을 모른다(G9 — test_invariants) — 카드와 매핑 행은 여기서 읽어 글만 넘긴다. 제안은 change_summary_suggestions에만 남고, 사람이 눌러야
매핑 저장 길(edit_row)로 들어간다. 저절로 부르지 않는다: 사람이 누를 때만, 같은 물음은 한 번만.
"""

from collections import Counter
from collections.abc import Collection, Mapping as TextMapping
from dataclasses import dataclass
from datetime import timedelta
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_models import has_usable_model
from app.clock import now
from app.routers.admin import KstDatetime
from app.settings import settings
from app.sop.ai.jobs import RECENT_HOURS, count_job_ahead
from app.sop.ai.summary_rules import MAX_EXAMPLES, LangCandidates, MatchVerdict, build_candidates, clip_entered, compute_question_hash
from app.sop.change_summary import build_change_segments, get_display_text, hash_compare_lines
from app.sop.constants import (
    AI_ACTIVE_STATUSES,
    AI_KIND_CHANGE_SUMMARY,
    MARK_ADDED,
    MARK_KINDS,
    NOT_APPLICABLE_TEXT,
    PICK_JUSTIFICATION,
    SUMMARY_COMPARE,
)
from app.sop.errors import raise_rule
from app.sop.examples import load_paragraph_briefs
from app.sop.mappings import load_cards, normalize_justification
from app.sop.membership import lock_bundle
from app.sop.models import AiJob, Bundle, ChangeSummarySuggestion, Mapping
from app.sop.pick_lists import list_picks
from app.sop.segment import has_visible_char
from app.sop.unchanged_rules import STATE_CHANGED

ENTERED_KEY = "entered"  # 작업 payload — 청할 때 이 행에 이미 쓰여 있던 글. 끝나면 지운다(change_summary_job)
ENTERED_FIELDS_KEY = "entered_fields"  # 그 글이 어느 칸의 것이었나 — 화면이 "참고함"을 알리는 데 쓴다

STATE_OFF, STATE_SAME, STATE_NONE, STATE_DONE, STATE_FAILED = "off", "same", "none", "done", "failed"


class JustificationPickOut(BaseModel):
    text: str
    origin: Literal["bundle", "bundle_other", "list", "written"]
    numbers: list[str]  # 원문에 없는 숫자(쓴 글만)


class MatchOut(BaseModel):
    """As-is와 To-be가 맞는 내용인가 — 화면이 알리기만 한다(매핑은 사람이 고친다)."""

    verdict: MatchVerdict
    asis: dict[str, str]  # {lang: 무슨 내용인지 한마디} — ok면 빈 것
    tobe: dict[str, str]


class SummarySuggestionOut(BaseModel):
    texts: dict[str, dict[str, str]]  # {style: {lang: 글}}
    kinds: list[str]
    justification: dict[str, JustificationPickOut | None]
    numbers: dict[str, dict[str, list[str]]]  # {style: {lang: [원문에 없는 숫자]}}
    examples: list[str]  # 본보기로 보인 이 묶음의 글
    created_at: KstDatetime
    model: str  # 이 제안을 낸 모델 선택자(0027 앞 제안은 빈 값)
    switched_from: str = ""  # 먼저 불렀지만 답하지 못해(또는 고른 모델이 꺼져 있어) model이 대신 답했다 — 넘기지 않았으면 빈 값
    match: MatchOut | None = None  # 판정이 없으면(0038 앞 제안 · 글이 같은 행 · 실은 행) null
    entered: list[str] = []  # 이 제안을 쓸 때 참고한, 이 행에 이미 쓰여 있던 칸(change_summary · justification) — 글은 싣지 않는다


class SummaryStateOut(BaseModel):
    state: Literal["off", "same", "none", "queued", "running", "done", "failed"]
    ahead: int | None  # 대기 중일 때 앞에서 먼저 나갈 작업 수
    error: str
    suggestion: SummarySuggestionOut | None  # 다시 만드는 동안에는 앞 제안


@dataclass(frozen=True)
class SummaryQuestion:
    """물음 하나의 재료 — 세션 없이 프롬프트를 지을 수 있게 글로 모은 것."""

    paragraph_id: int
    input_hash: str
    is_changed: bool
    is_askable: bool  # 물을 글이 있다 — Deleted와 글 없는(그림뿐인) 행은 아니다. 바뀌지 않은 행은 물을 수 있다(확인은 화면이 받는다)
    is_same: bool  # 두 쪽 글이 정말 같다(사람이 뒤집은 표시와 상관없이) — 없는 변경을 지어내지 않게 달리 묻는다
    is_added: bool  # 실은 To-be(새로 더함) — As-is 글이 비고, 새 글로 묻는다
    asis: str
    section: str
    tobe: str
    candidates: dict[str, LangCandidates]
    examples: tuple[str, ...]


async def _load_bundle_texts(
    session: AsyncSession, bundle_id: int, *, is_added: bool, own_ids: Collection[int]
) -> tuple[list[str], list[str]]:
    """(이 묶음의 사유 — 많이 쓴 차례, 사람이 넣은 Change summary — 최근 것부터 MAX_EXAMPLES개). 비교에서 넣은 글은 사람의 말이 아니라 뺀다.
    본보기는 같은 종류의 행에서만 — 옮긴 글을 적은 말("고침")이 새 글의 본보기가 되지 않게. 뺀 행의 글은 어디에도 쓰지 않는다. 묻는 행의
    글(own_ids)도 뺀다 — 따라 쓸 본보기가 아니라 이미 쓴 글(entered)로 따로 싣는다."""
    found = (await session.execute(
        select(Mapping.id, Mapping.justification_extra, Mapping.change_summary, Mapping.change_summary_source, Mapping.change_summary_at,
               Mapping.source_kind)
        .where(Mapping.bundle_id == bundle_id)
    )).all()
    rows = [row for row in found if row.id not in own_ids]
    counts = Counter(text for row in rows if (text := normalize_justification(row.justification_extra)) and text != NOT_APPLICABLE_TEXT)
    written = [
        row for row in rows
        if row.change_summary and row.change_summary != NOT_APPLICABLE_TEXT and row.change_summary_source != SUMMARY_COMPARE and (row.source_kind == MARK_ADDED if is_added else row.source_kind not in MARK_KINDS)
    ]
    written.sort(key=lambda row: row.change_summary_at.isoformat() if row.change_summary_at is not None else "", reverse=True)
    return [text for text, _ in counts.most_common()], list(dict.fromkeys(row.change_summary for row in written))[:MAX_EXAMPLES]


async def load_question(session: AsyncSession, bundle: Bundle, mapping_id: int) -> SummaryQuestion:
    """매핑 행이 든 카드(Excel 행)의 물음 — 없는 행 404, 문서째 매핑 422는 load_cards가 낸다."""
    found = (await load_cards(session, bundle, [mapping_id]))[mapping_id]
    asis, tobe = found.context.inputs.collect_card_lines(found.card)
    target_id = found.card.target.paragraph_id
    brief = (await load_paragraph_briefs(session, [target_id], 0)).get(target_id) if target_id is not None else None
    section = " ".join(part for part in (brief.doc_no, brief.label, brief.title) if part) if brief is not None else ""
    own_ids = {row_id for card in (found.card, *found.siblings) for row_id in card.writable_ids}
    justifications, examples = await _load_bundle_texts(session, bundle.id, is_added=found.is_mark, own_ids=own_ids)
    listed = [] if justifications else [(pick.text, pick.lang) for pick in await list_picks(session, PICK_JUSTIFICATION)]
    # 글 없는 그림 문단을 물으면 모델이 지어낸다 — 견줄 쪽마다 보이는 글이 있어야 묻는다(실은 행은 As-is가 없다)
    has_text = all(any(has_visible_char(get_display_text(line)) for line in side) for side in ([tobe] if found.is_mark else [asis, tobe]))
    state = None if found.is_mark else found.context.read_state(found.card)
    is_same = not found.is_mark and not build_change_segments(asis, tobe, output_lang=bundle.output_lang)
    is_changed = has_text if found.is_mark else state == STATE_CHANGED and not is_same
    return SummaryQuestion(
        paragraph_id=found.paragraph_id, input_hash=compute_question_hash(hash_compare_lines(asis, tobe), section),
        is_changed=is_changed, is_askable=has_text and (found.is_mark or state is not None), is_same=is_same, is_added=found.is_mark,
        asis="\n".join(get_display_text(line) for line in asis), section=section, tobe="\n".join(get_display_text(line) for line in tobe),
        candidates=build_candidates(justifications, listed, fallback_lang=bundle.output_lang), examples=tuple(examples),
    )


async def find_question(session: AsyncSession, bundle: Bundle, mapping_id: int) -> SummaryQuestion | None:
    """작업이 읽는 물음 — 그사이 매핑이 지워졌거나 카드가 없어졌거나 물을 글이 없어졌으면 None(stale). 글이 달라졌는지는 부르는 쪽이 해시로 본다."""
    try:
        question = await load_question(session, bundle, mapping_id)
    except HTTPException:
        return None
    return question if question.is_askable else None


def _build_suggestion_out(row: ChangeSummarySuggestion, job: AiJob | None) -> SummarySuggestionOut:
    flagged = row.number_flags.get("justification", {})
    return SummarySuggestionOut(
        texts=row.texts, kinds=row.kinds, numbers=row.number_flags.get("texts", {}), examples=row.examples, created_at=row.created_at, model=row.model,
        switched_from=row.switched_from, match=MatchOut(**row.match) if row.match is not None else None, entered=job.payload.get(ENTERED_FIELDS_KEY, []) if job is not None else [],
        justification={
            lang: None if pick is None else JustificationPickOut(text=pick["text"], origin=pick["from"], numbers=flagged.get(lang, []))
            for lang, pick in row.justification_pick.items()
        },
    )


async def _find_suggestion(session: AsyncSession, bundle_id: int, input_hash: str) -> ChangeSummarySuggestion | None:
    return await session.scalar(
        select(ChangeSummarySuggestion)
        .where(ChangeSummarySuggestion.bundle_id == bundle_id, ChangeSummarySuggestion.input_hash == input_hash)
    )


async def _find_last_job(session: AsyncSession, bundle_id: int, input_hash: str) -> AiJob | None:
    return await session.scalar(
        select(AiJob)
        .where(AiJob.bundle_id == bundle_id, AiJob.kind == AI_KIND_CHANGE_SUMMARY, AiJob.payload["input_hash"].as_string() == input_hash)
        .order_by(AiJob.id.desc())
        .limit(1)
    )


async def _is_recent_failure(session: AsyncSession, job: AiJob) -> bool:
    """하루 안의 실패만 알린다 — 시각 견주기는 DB에서(sqlite는 시간대 없는 값을 돌려준다)."""
    since = now() - timedelta(hours=RECENT_HOURS)
    return await session.scalar(select(AiJob.id).where(AiJob.id == job.id, AiJob.status == "failed", AiJob.finished_at >= since)) is not None


async def _read_state(session: AsyncSession, bundle_id: int, question: SummaryQuestion) -> SummaryStateOut:
    if not question.is_askable:
        return SummaryStateOut(state=STATE_SAME, ahead=None, error="", suggestion=None)
    row = await _find_suggestion(session, bundle_id, question.input_hash)
    writer = await session.get(AiJob, row.job_id) if row is not None and row.job_id is not None else None
    suggestion = _build_suggestion_out(row, writer) if row is not None else None
    # 켜진 모델이 하나도 없으면(모두 꺼짐) AI가 꺼진 것과 같다 — 받아 둔 제안은 그대로 보이고 새로 청하는 단추만 없다
    if not settings.ai_enabled or not await has_usable_model(session, AI_KIND_CHANGE_SUMMARY):
        return SummaryStateOut(state=STATE_DONE if suggestion is not None else STATE_OFF, ahead=None, error="", suggestion=suggestion)
    job = await _find_last_job(session, bundle_id, question.input_hash)
    if job is not None and job.status in AI_ACTIVE_STATUSES:
        ahead = await count_job_ahead(session, job) if job.status == "queued" else None
        return SummaryStateOut(state=job.status, ahead=ahead, error="", suggestion=suggestion)
    if job is not None and (row is None or (row.job_id or 0) < job.id) and await _is_recent_failure(session, job):
        return SummaryStateOut(state=STATE_FAILED, ahead=None, error=job.error, suggestion=suggestion)
    state = STATE_DONE if suggestion is not None else STATE_NONE if question.is_changed else STATE_SAME
    return SummaryStateOut(state=state, ahead=None, error="", suggestion=suggestion)


async def load_summary_state(session: AsyncSession, bundle: Bundle, mapping_id: int) -> SummaryStateOut:
    return await _read_state(session, bundle.id, await load_question(session, bundle, mapping_id))


async def request_summary(
    session: AsyncSession, bundle: Bundle, mapping_id: int, *, force: bool, actor: str, model: str | None = None,
    entered: TextMapping[str, str] | None = None,
) -> SummaryStateOut:
    """작업 하나를 쌓는다 — 같은 물음의 제안이 있으면(force가 아니면) 그것을, 대기 · 실행 중이면 그 작업을 돌려주고 겹쳐 쌓지 않는다.
    바뀌지 않은 행도 청할 수 있다 — 한 번 더 확인받는 것은 화면의 일이다(사용자 결정 2026-12-30). 물을 글이 없는 행만 422 change_summary_no_text.

    model은 사람이 고른 모델 — 작업에 실어 두고 돌 때 load가 판정한다(꺼졌거나 모르면 차례의 다음 모델이 답하고 제안에 남는다).
    켜진 모델이 하나도 없으면 rule.ai_no_model(503).
    entered는 이 행에 이미 쓰여 있는 글(저장 전 글도) — 작업에만 실어 참고하게 한다. 물음 해시에는 넣지 않는다: 해시는 DB만으로 다시 셈하고,
    고칠 때마다 새 물음이 되면 같은 답을 두고 다시 부른다. 받아 둔 제안이 있으면 force일 때만 새 글로 다시 묻는다.
    """
    if not settings.ai_enabled:
        raise_rule(503, "ai_off")
    await lock_bundle(session, bundle)  # 동시에 누른 두 사람이 같은 물음을 두 번 쌓지 않게
    question = await load_question(session, bundle, mapping_id)
    if not question.is_askable:
        raise_rule(422, "change_summary_no_text")
    if not await has_usable_model(session, AI_KIND_CHANGE_SUMMARY):  # 작업 종류 이름 = 모델을 고르는 기능 이름(AI_MODEL_FEATURES)
        raise_rule(503, "ai_no_model")
    state = await _read_state(session, bundle.id, question)
    if state.state in AI_ACTIVE_STATUSES or (state.state == STATE_DONE and not force):
        return state
    texts = clip_entered(entered or {})
    session.add(AiJob(
        bundle_id=bundle.id, kind=AI_KIND_CHANGE_SUMMARY, status="queued", paragraph_ids=[question.paragraph_id], requested_by=actor,
        payload={
            "mapping_id": mapping_id, "input_hash": question.input_hash, "force": force, **({"model": model} if model else {}),
            **({ENTERED_KEY: texts, ENTERED_FIELDS_KEY: list(texts)} if texts else {}),
        },
    ))
    await session.flush()
    return await _read_state(session, bundle.id, question)
