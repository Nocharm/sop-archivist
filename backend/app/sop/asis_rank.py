"""남은 To-be 문단에 맞는 As-is 찾기(GET /bundles/{id}/to-be-only/{paragraph_id}/asis) — 추천을 거꾸로. 글자 순위(section_rank의 색인을 As-is
문단으로 지은 것)와 저장된 벡터의 뜻 순위(meaning)를 자리로 섞는다(설계 2026-12-11-tobe-only-rows §10).

임베딩 서버를 부르지 않는다 — 벡터가 없으면 글자만 쓴다. 점수는 내지 않고(G8) 후보를 골라도 저장하지 않는다(보내는 것은 사람이다).
"""

import asyncio
from collections.abc import Sequence
from typing import Literal

import numpy as np
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import ASIS_SIDE
from app.sop.meaning import rank_by_stored_vectors
from app.sop.models import Bundle, DocLine, DocParagraph
from app.sop.paragraphs import is_content_line, is_object_kind
from app.sop.recommend import load_side_index
from app.sop.errors import raise_rule
from app.sop.section_rank import TOBE_TEXT_MAX_CHARS, SectionIndex, build_paragraph_score_text, score_sections
from app.sop.tobe_coverage import list_paragraph_coverage, pick_remaining

ASIS_LIMIT = 5  # 보일 후보 수 — 글쇠 1~5와 같다
RANK_OFFSET = 60  # 1 / (60 + 자리)를 더한다 — 크면 두 순위에 다 든 것이, 작으면 한쪽의 첫째가 앞선다

AsisBasis = Literal["text", "meaning"]


class AsisCandidateOut(BaseModel):
    """후보 하나(As-is 문단) — 번호 · 제목 · 지금 보낸 곳은 화면이 이미 가진 것을 그린다(추천의 CandidateOut과 같은 꼴)."""

    paragraph_id: int
    basis: AsisBasis  # 더 앞선 쪽 — meaning이면 글자가 아니라 뜻으로 찾았다


class AsisCandidatesOut(BaseModel):
    items: list[AsisCandidateOut]
    used_meaning: bool  # 저장된 벡터를 썼다 — 거짓이면 글자만


def mix_ranks(text: Sequence[int], meaning: Sequence[int], *, limit: int = ASIS_LIMIT) -> list[tuple[int, AsisBasis]]:
    """두 순위를 자리로 섞은 앞의 limit개와 근거(더 앞선 쪽, 같으면 text). 같은 값이면 text가 앞선 것부터.

    뜻 순위는 벡터가 있는 문단 전부다(앞에서 자르지 않는다) — 거기 없으면 뜻이 먼 것이 아니라 벡터가 아직 없는 것이라(색인 중 · 너무 긴 줄)
    글자 자리를 그대로 쓴다. 그러지 않으면 글자의 첫째가 다섯 밖으로 밀린다."""
    places: dict[int, dict[AsisBasis, int]] = {}
    sides: tuple[tuple[AsisBasis, Sequence[int]], ...] = (("text", text), ("meaning", meaning))
    for basis, ranked in sides:
        for at, paragraph_id in enumerate(ranked):
            places.setdefault(paragraph_id, {})[basis] = at
    for found in places.values():
        found.setdefault("meaning", found.get("text", 0))
    mixed = [
        (-sum(1 / (RANK_OFFSET + at) for at in found.values()), min(found, key=lambda basis: (found[basis], basis != "text")), paragraph_id)
        for paragraph_id, found in places.items()
    ]
    mixed.sort(key=lambda item: (item[0], item[1] != "text"))  # 안정 정렬 — 나머지는 넣은 차례(글자 순위)
    return [(paragraph_id, basis) for _, basis, paragraph_id in mixed[:limit]]


def _rank_by_text(query: str, index: SectionIndex) -> list[int]:
    scores = score_sections(query, index)
    order = np.argsort(-scores, kind="stable")
    return [index.ids[at] for at in order if scores[at] > 0]


async def load_asis_candidates(session: AsyncSession, bundle: Bundle, paragraph_id: int) -> AsisCandidatesOut:
    """묻는 글 — 받지 않은 문단이면 문단 글, 받은 문단이면 그 새 줄만. 남은 것이 아니면 422 mark_nothing."""
    remaining = pick_remaining(await list_paragraph_coverage(session, bundle, {paragraph_id}))
    if not remaining:
        raise_rule(422, "mark_nothing", paragraph_ids=[paragraph_id])
    item = remaining[0]
    wanted = set(item.line_ids)
    lines = [line for line in item.paragraph.lines if line.id in wanted]
    query = build_paragraph_score_text(
        lines, object_paragraph=is_object_kind(item.paragraph.label_kind), max_chars=TOBE_TEXT_MAX_CHARS,
    )
    index = await load_side_index(session, bundle.id, ASIS_SIDE)
    text_rank = await asyncio.to_thread(_rank_by_text, query, index)
    asis_lines = (await session.execute(
        select(DocLine.paragraph_id, DocLine.kind, DocLine.text, DocLine.hidden, DocLine.number_hidden_len, DocParagraph.label_kind)
        .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
        .where(DocLine.document_id.in_(sorted(set(index.document_ids.tolist()))), DocLine.hidden.is_(False))
    )).all()
    # 글자 순위와 같은 줄만 — 보통 문단의 캡션은 내용이 아니다
    targets = [
        (line.paragraph_id, line.text, line.number_hidden_len) for line in asis_lines
        if is_content_line(line, object_paragraph=is_object_kind(line.label_kind))
    ]
    meaning_rank = await rank_by_stored_vectors(session, bundle.id, [(line.text, line.number_hidden_len) for line in lines], targets)
    return AsisCandidatesOut(
        items=[AsisCandidateOut(paragraph_id=found, basis=basis) for found, basis in mix_ranks(text_rank, meaning_rank or [])],
        used_meaning=meaning_rank is not None,
    )
