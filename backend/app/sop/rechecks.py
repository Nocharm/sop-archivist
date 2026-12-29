"""다시 확인(Recheck) 읽기 — 고친 파일로 바꾸며 글이 바뀌어 할 일로 돌아온 As-is에 이전에 보낸 곳 · 써 둔 글 · 바뀐 낱말을 싣는다(사용자 결정
2026-12-29). 저장된 것은 재료(mapping_rechecks)뿐이고, 아직 살아 있는지는 읽을 때 정한다 — Target removed와 같은 판정
(mapping_rules.find_target_removal: 할 일이고, 그 뒤로 사람이 그 대상을 건드리지 않았다)이다. 매핑이 아니라 Excel · 진행 수에는 없다.
"""

import asyncio
from collections.abc import Collection, Iterable, Sequence
from collections.abc import Mapping as MappingOf
from dataclasses import dataclass
from datetime import datetime
from difflib import SequenceMatcher
from itertools import zip_longest
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.routers.admin import KstDatetime
from app.sop.change_summary import PARAGRAPH_BREAK, diff_words
from app.sop.constants import TARGET_DELETED, TARGET_LINE, TARGET_PARAGRAPH
from app.sop.mapping_rules import SourceKey
from app.sop.models import DocLine, DocParagraph, Document, MappingRecheck
from app.sop.sheet_model import ChangeSegment

MAX_SHOWN_LINES = 6  # 바뀐 글로 보이는 줄 수 — 통째로 고친 문단이 Send 칸을 덮지 않게
MAX_DIFF_LINES = 300  # 앞에서부터 견주는 줄 수 · 낱말로 견주는 줄의 글자 수 — 넘는 줄은 통째로 빠짐 · 더함(읽을 때마다 세는 값이라 묶어 둔다)
MAX_DIFF_CHARS = 1_500
_ID_CHUNK = 500


class RecheckTargetOut(BaseModel):
    kind: str  # paragraph | line | deleted
    paragraph_id: int | None  # 줄 대상이면 그 줄의 지금 문단
    line_id: int | None = None
    justification: str
    change_summary: str


class RecheckOut(BaseModel):
    """이 문단에서 되살릴 수 있는 것 — ids를 op restore로 보내면 targets 그대로의 매핑과 글이 돌아온다."""

    ids: list[int]
    side: str  # 어느 쪽 글이 바뀌었나 — asis(이 문단) | tobe(보낸 곳)
    document_name: str
    at: KstDatetime
    actor: str
    segments: list[ChangeSegment]  # 바뀐 줄의 낱말 차이 — 글은 그대로인데 함께 돌아온 문단이면 빈 목록
    targets: list[RecheckTargetOut]


@dataclass(frozen=True)
class Recheck:
    id: int
    event_id: int
    key: SourceKey
    document_id: int  # 파일을 바꾼 문서
    side: str
    document_name: str
    at: datetime
    actor: str
    paragraph_id: int | None
    before_lines: list[str]
    rows: list[dict[str, Any]]  # 대상이 아직 있는 행만


async def load_rechecks(session: AsyncSession, bundle_id: int) -> list[Recheck]:
    """묶음의 다시 확인 재료(오래된 것부터) — 보낸 곳이 그 사이 없어진 행은 빼고, 남는 행이 없으면 싣지 않는다."""
    found = list(await session.execute(
        select(MappingRecheck, Document.side, Document.doc_no, Document.title, Document.file_name)
        .join(Document, Document.id == MappingRecheck.document_id)
        .where(MappingRecheck.bundle_id == bundle_id).order_by(MappingRecheck.event_id, MappingRecheck.id)
    ))
    if not found:
        return []
    rows = [row for item, *_ in found for row in item.rows]
    paragraphs = await _find_existing(session, DocParagraph.id, (row["target_paragraph_id"] for row in rows))
    lines = await _find_existing(session, DocLine.id, (row.get("target_line_id") for row in rows))
    out = []
    for item, side, doc_no, title, file_name in found:
        alive = [
            row for row in item.rows
            if row["target_kind"] == TARGET_DELETED or row["target_paragraph_id"] in paragraphs or row.get("target_line_id") in lines
        ]
        if alive:
            out.append(Recheck(
                id=item.id, event_id=item.event_id, key=(item.source_kind, item.source_id), document_id=item.document_id, side=side,
                document_name=doc_no or title or file_name, at=item.created_at, actor=item.created_by,
                paragraph_id=item.paragraph_id, before_lines=list(item.before_lines), rows=alive,
            ))
    return out


async def _find_existing(session: AsyncSession, column: Any, ids: Iterable[int | None]) -> set[int]:  # noqa: ANN401 -- 모델 열
    wanted = sorted({item for item in ids if item is not None})
    found: set[int] = set()
    for start in range(0, len(wanted), _ID_CHUNK):
        found.update(await session.scalars(select(column).where(column.in_(wanted[start:start + _ID_CHUNK]))))
    return found


def build_recheck_segments(before: Sequence[str], after: Sequence[str]) -> list[ChangeSegment]:
    """바뀐 줄만 — 짝지은 줄은 낱말 차이(diff_words), 남는 줄은 통째로 빠짐 · 더함. 그대로인 줄은 싣지 않는다."""
    start = 0
    while start < min(len(before), len(after)) and before[start] == after[start]:
        start += 1
    old_lines, new_lines = list(before[start:start + MAX_DIFF_LINES]), list(after[start:start + MAX_DIFF_LINES])
    changed: list[tuple[str, str]] = []  # (옛 줄, 새 줄) — 한쪽이 비면 통째로 빠짐 · 더함
    for tag, a, b, c, d in SequenceMatcher(None, old_lines, new_lines, autojunk=False).get_opcodes():
        if tag != "equal":
            changed += zip_longest(old_lines[a:b], new_lines[c:d], fillvalue="")
        if len(changed) > MAX_SHOWN_LINES:
            break
    out: list[ChangeSegment] = []
    for at, (left, right) in enumerate(changed[:MAX_SHOWN_LINES]):
        if at:
            out.append(ChangeSegment(kind="same", text=PARAGRAPH_BREAK))
        out += _diff_line(left, right)
    if len(changed) > MAX_SHOWN_LINES:
        out.append(ChangeSegment(kind="same", text=f"{PARAGRAPH_BREAK}…"))
    return out


def _diff_line(left: str, right: str) -> list[ChangeSegment]:
    if max(len(left), len(right)) <= MAX_DIFF_CHARS:
        return diff_words(left, right)
    return [ChangeSegment(kind=kind, text=text) for kind, text in (("del", left), ("add", right)) if text]


async def load_shown_texts(session: AsyncSession, paragraph_ids: Collection[int]) -> dict[int, list[str]]:
    """문단마다 보이는 줄의 글(문서 차례) — 바꾸기 앞뒤를 같은 함수로 읽어 견준다. 글 없는 줄(표 자리 · 그림)은 뺀다."""
    wanted = sorted(set(paragraph_ids))
    texts: dict[int, list[str]] = {paragraph_id: [] for paragraph_id in wanted}
    for start in range(0, len(wanted), _ID_CHUNK):
        for paragraph_id, text in await session.execute(
            select(DocLine.paragraph_id, DocLine.text)
            .where(DocLine.paragraph_id.in_(wanted[start:start + _ID_CHUNK]), DocLine.hidden.is_(False), DocLine.text != "")
            .order_by(DocLine.order_index, DocLine.id)
        ):
            texts[paragraph_id].append(text)
    return texts


async def build_rechecks_out(
    session: AsyncSession, found: MappingOf[int, Sequence[Recheck]], line_paragraph: MappingOf[int, int]
) -> dict[int, RecheckOut]:
    """As-is 문단마다 화면 꼴 — 한 문단에 여럿(문단 · 그 안 줄)이면 하나로 모은다."""
    if not found:
        return {}
    after = await load_shown_texts(session, {item.paragraph_id for items in found.values() for item in items if item.paragraph_id is not None})
    return await asyncio.to_thread(_build_out, found, line_paragraph, after)  # 낱말 견주기가 다른 요청을 막지 않게


def _build_out(
    found: MappingOf[int, Sequence[Recheck]], line_paragraph: MappingOf[int, int], after: MappingOf[int, list[str]]
) -> dict[int, RecheckOut]:
    out: dict[int, RecheckOut] = {}
    for paragraph_id, items in found.items():
        last = items[-1]
        changed = next((item for item in items if item.paragraph_id is not None and item.before_lines), None)
        targets: dict[tuple[str, int | None, int | None], RecheckTargetOut] = {}
        for row in (row for item in items for row in item.rows):
            is_line = row["target_kind"] == TARGET_LINE
            line_id = row.get("target_line_id") if is_line else None
            place = line_paragraph.get(line_id or 0) if is_line else row["target_paragraph_id"]
            targets.setdefault((row["target_kind"], place, line_id), RecheckTargetOut(
                kind=row["target_kind"], paragraph_id=place, line_id=line_id,
                justification=row["justification_extra"], change_summary=row.get("change_summary", ""),
            ))
        out[paragraph_id] = RecheckOut(
            ids=[item.id for item in items], side=last.side, document_name=last.document_name, at=last.at, actor=last.actor,
            segments=build_recheck_segments(changed.before_lines, after.get(changed.paragraph_id or 0, [])) if changed is not None else [],
            targets=list(targets.values()),
        )
    return out


def read_target_key(row: MappingOf[str, Any]) -> tuple[str, int | None]:
    """되살릴 행의 대상 — 저장 요청의 (kind, id)와 같은 꼴."""
    if row["target_kind"] == TARGET_DELETED:
        return TARGET_DELETED, None
    return row["target_kind"], row["target_paragraph_id"] if row["target_kind"] == TARGET_PARAGRAPH else row["target_line_id"]
