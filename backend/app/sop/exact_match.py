"""Batch 보내기(사용자 결정 2026-12-06) — 아직 보내지 않은 As-is 문단 가운데 내용이 To-be 문단 하나와 글자까지 같은 것을 찾고(읽기),
사람이 고른 것을 한 번의 저장으로 보낸다(쓰기). 이 판정은 여기 `match_exact_paragraphs` 하나다(G15) — 화면은 서버가 보낸 목록을 그린다.

같다는 것: As-is 문단의 견줄 글 == To-be 문단의 견줄 글, 같은 언어끼리. 견줄 글(`build_match_text`)은 줄마다 "바뀌지 않음"(N10)이 쓰는
정규화 글(`CompareLine.key` — `normalize_identity`, 아이콘은 이름째)을 문서 차례로 빈칸 하나로 이은 것이다. 앞 번호 · 글머리 · 공백 · 따옴표 모양 ·
줄 끝 마침표만 다른 글은 정규화가 같게 만든다(재구성으로 번호가 바뀐다) — 그 밖에는 한 글자라도, 줄 차례가 달라도 다르다.
- 두 쪽 같은 읽기: 문단의 보이는 내용 줄(`paragraphs.is_content_line` — 숨은 줄 · 그림 · 캡션 · 표 자리 줄 제외) 가운데, 대표 줄
  (`paragraphs.pick_head_line`)이 제목이면(`paragraphs.is_title_head` — 조항 · Chapter · 단계 · 부록 · 앞쪽 부분 문단이고 번호 뒤 글이 제목 꼴)
  그 줄 하나를 뺀 것. 줄 종류(heading · cell)로 가르지 않는다 — 같은 제목이 한쪽은 제목 줄, 다른 쪽은 칸 줄이어도 두 쪽이 같게 뺀다. 번호
  문장("7.4.1 합성 노즐을 점검한다.")과 글자 · 줄 앞 번호 · 번호 없는 문단의 대표 줄은 내용이라 그대로 둔다. 대표 줄을 빼면 줄이 남지 않는 문단(제목뿐인 문단)은 제목(번호를 뗀 대표 줄 글, `build_paragraph_title`)이
  견줄 글이다(1차 I, Q08-4 (c)) — 그래서 제목만 있는 To-be 문단과 맞을 수 있다. 줄의 견줄 꼴은 바뀌지 않음과 같은 함수
  (`unchanged_rules.make_stored_compare_line`)다.
  언어는 `paragraphs.read_shown_lang`(출력 언어, 출력 언어 줄이 없으면 보이는 다른 언어).
- 후보: 자기 행도 물려받은 행도 없는 As-is 문단(`mapping_rules.resolve_targets` — 문단 머리 · 문서가 비고 그 안 줄 자신의 행도 없다), 내용 줄이
  있고, 견줄 글이 약하지 않다(`identity_text.is_identity_too_weak` — "N/A" 하나뿐인 문단이 어디에나 맞지 않게). 같은 글의 To-be 문단이 묶음 전체에서
  정확히 하나일 때만 후보이고, 둘 이상이면 애매(ambiguous)로 수만 센다. 줄이 모두 숨은 To-be 문단은 후보가 아니다.
원문 글은 로그에 남기지 않는다.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import ASIS_SIDE, SOURCE_LINE, SOURCE_PARAGRAPH, TOBE_SIDE
from app.sop.errors import check_revision
from app.sop.export_rows import StepParagraph, format_step_no
from app.sop.icon_dictionary import load_icon_names
from app.sop.identity_text import is_identity_too_weak
from app.sop.mapping_rules import SourceRef, index_rows, resolve_targets
from app.sop.mappings import (
    MAX_SOURCES,
    MappingId,
    MappingWriteOut,
    Revision,
    SetOp,
    SourceIn,
    TargetIn,
    apply_mapping_ops,
)
from app.sop.membership import lock_bundle
from app.sop.models import Bundle, DocLine, DocParagraph, Document, Mapping
from app.sop.paragraphs import build_paragraph_title, is_content_line, is_object_kind, is_title_head, pick_head_line, read_shown_lang
from app.sop.tobe_marks import is_asis_row
from app.sop.unchanged_rules import WEAK_PHRASES, CompareLine, make_stored_compare_line

READY_STATUS = "ready"


# --- 판정 (순수) ---


@dataclass(frozen=True)
class ParagraphText:
    """견줄 문단 하나(두 쪽 같다) — lang은 보이는 언어, text는 build_match_text."""

    paragraph_id: int
    lang: str
    text: str


@dataclass(frozen=True)
class ExactMatches:
    matches: dict[int, int]  # As-is 문단 id → 같은 글의 To-be 문단 하나(문단 id), 문서 차례 → 문단 차례
    ambiguous: frozenset[int]  # 같은 글의 To-be 문단이 둘 이상인 As-is 문단


def build_match_text(lines: Iterable[CompareLine]) -> str:
    """견줄 글 — 줄마다 정규화 글(CompareLine.key)을 차례대로 빈칸 하나로 잇는다. 글 없는 줄은 건너뛴다.

    줄 끝 마침표는 줄마다의 정규화가 뗀 그대로 둔다(되살리지 않는다) — 한 줄의 끝 마침표만 다른 글을 같게 보는 normalize_identity의 뜻을
    잇는다. 그래서 마침표 없는 두 줄과 그 둘을 이은 한 줄은 같고, "A." · "B." 두 줄과 "A. B." 한 줄은 다르다(글 가운데 마침표는 글자다)."""
    return " ".join(line.key for line in lines if line.key)


def match_exact_paragraphs(asis: Sequence[ParagraphText], tobe: Iterable[ParagraphText]) -> ExactMatches:
    """As-is 문단마다 글자까지 같은 To-be 문단(같은 언어) — 이 판정은 이 함수 하나다(G15). 해시 맵 하나로 O(문단 + 문단).

    약한 글(is_identity_too_weak)의 문단은 후보도 애매도 아니다. 같은 글의 To-be 문단이 하나면 후보, 둘 이상이면 애매, 없으면 빠진다.
    """
    by_text: dict[tuple[str, str], list[int]] = {}
    for paragraph in tobe:
        if paragraph.text:
            by_text.setdefault((paragraph.lang, paragraph.text), []).append(paragraph.paragraph_id)
    matches: dict[int, int] = {}
    ambiguous: set[int] = set()
    for paragraph in asis:
        if is_identity_too_weak(paragraph.text, WEAK_PHRASES):
            continue
        found = by_text.get((paragraph.lang, paragraph.text), ())
        if len(found) == 1:
            matches[paragraph.paragraph_id] = found[0]
        elif len(found) > 1:
            ambiguous.add(paragraph.paragraph_id)
    return ExactMatches(matches=matches, ambiguous=frozenset(ambiguous))


def list_body_lines(content: Sequence[Any], head: Any, label: str, label_kind: str) -> list[Any]:
    """문단의 견줄 줄 — 대표 줄(head)이 제목이면(paragraphs.is_title_head) 보이는 내용 줄에서 그 줄 하나를 뺀 것, 아니면 내용 줄 전부. 빼면 비는
    문단(제목뿐인 문단)은 대표 줄이 견줄 줄이다(1차 I — 견줄 글은 번호를 뗀 제목)."""
    if head is None or not is_title_head(head, label, label_kind):
        return list(content)
    body = [line for line in content if line.id != head.id]
    return body or [line for line in content if line.id == head.id]


# --- 응답 · 요청 ---


class ExactMatchOut(BaseModel):
    paragraph_id: int  # As-is 문단
    label: str  # As-is 문단 번호 글(빈 글은 번호 없는 문단)
    title: str  # 대표 줄 글에서 번호를 뺀 것
    document_id: int  # As-is 문서
    target_paragraph_id: int  # 같은 글의 To-be 문단 하나
    target_document_id: int
    target_label: str  # To-be Step No.(export_rows.format_step_no — Excel과 같은 꼴)
    target_title: str
    n_lines: int  # 견준 As-is 줄 수(머리 줄 뺌)


class ExactMatchCountsOut(BaseModel):
    candidates: int
    ambiguous: int  # 같은 글의 To-be 문단이 둘 이상이라 목록에 싣지 않은 As-is 문단


class ExactMatchesOut(BaseModel):
    revision: int
    items: list[ExactMatchOut]  # As-is 문서 차례 → 문단 차례
    counts: ExactMatchCountsOut


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExactSendItemIn(_StrictModel):
    paragraph_id: MappingId
    target_paragraph_id: MappingId


class ExactSendIn(_StrictModel):
    revision: Revision
    items: Annotated[list[ExactSendItemIn], Field(min_length=1, max_length=MAX_SOURCES)]


class ExactSendOut(MappingWriteOut):
    """저장 응답(MappingWriteOut)에 보낸 수와 건너뛴 수 — 건너뜀은 보내는 순간 다시 판정해 더는 후보가 아니거나(그새 배정 · 글이 바뀜) To-be 문단이
    달라진 문단이다."""

    sent: int
    skipped: int


# --- 읽기 ---


@dataclass(frozen=True)
class _Paragraph:
    id: int
    document_id: int
    label: str
    label_kind: str
    level: int
    title: str
    n_lines: int  # 견준 줄 수(머리 줄 뺌)


@dataclass(frozen=True)
class _Side:
    """한 쪽의 읽은 문서 문단들 — texts는 견줄 글이 있는 문단(문서 차례 → 문단 차례), steps는 문서마다 문단 차례의 Step No. 재료."""

    texts: list[ParagraphText]
    info: dict[int, _Paragraph]
    steps: dict[int, list[StepParagraph]]
    at: dict[int, int]


async def _read_side(
    session: AsyncSession, bundle: Bundle, side: str, names: dict[str, str], *, is_open: Any = None
) -> _Side:
    """한 쪽의 견줄 문단 — 보이는 내용 줄의 머리 줄을 뺀 글을 문서 차례 → 문단 차례로. is_open(문단 id, 문서 id, 줄들)이 거짓인 문단은 뺀다(As-is가
    미배정만 거르려고). 두 쪽이 이 한 함수를 쓴다 — 읽기가 달라 글이 갈리지 않게."""
    paragraphs = (await session.execute(
        select(
            DocParagraph.id, DocParagraph.document_id, DocParagraph.label, DocParagraph.label_kind, DocParagraph.level, DocParagraph.name,
        )
        .join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == side, Document.status == READY_STATUS)
        .order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
    )).all()
    lines_of: dict[int, list[Any]] = {}
    for line in await session.execute(
        select(
            DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.lang, DocLine.text, DocLine.hidden, DocLine.number_hidden_len,
            DocLine.icon_tokens,
        )
        .join(Document, Document.id == DocLine.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == side, Document.status == READY_STATUS, DocLine.hidden.is_(False))
        .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    ):
        lines_of.setdefault(line.paragraph_id, []).append(line)
    result = _Side(texts=[], info={}, steps={}, at={})
    for paragraph in paragraphs:
        document_steps = result.steps.setdefault(paragraph.document_id, [])
        result.at[paragraph.id] = len(document_steps)
        document_steps.append(StepParagraph(
            label=paragraph.label, label_kind=paragraph.label_kind, level=paragraph.level, name=paragraph.name,
        ))
        lines = lines_of.get(paragraph.id, [])
        if not lines or (is_open is not None and not is_open(paragraph.id, paragraph.document_id, lines)):
            continue
        head = pick_head_line(lines)  # 숨은 줄을 거른 줄이라 보이는 첫 줄 — 바뀌지 않음과 같은 대표 줄
        in_object = is_object_kind(paragraph.label_kind)
        body = list_body_lines(
            [line for line in lines if is_content_line(line, object_paragraph=in_object)], head, paragraph.label, paragraph.label_kind,
        )
        if not body:
            continue
        title_of = (paragraph.label, paragraph.label_kind)
        compare = [
            make_stored_compare_line(line, title_of=title_of if head is not None and line.id == head.id else None, names=names)
            for line in body
        ]
        result.texts.append(ParagraphText(
            paragraph_id=paragraph.id, lang=read_shown_lang(body, bundle.output_lang), text=build_match_text(compare),
        ))
        result.info[paragraph.id] = _Paragraph(
            id=paragraph.id, document_id=paragraph.document_id, label=paragraph.label, label_kind=paragraph.label_kind,
            level=paragraph.level, title=build_paragraph_title(head, paragraph.label) if head is not None else "", n_lines=len(body),
        )
    return result


async def find_bundle_exact_matches(
    session: AsyncSession, bundle: Bundle
) -> tuple[ExactMatches, dict[int, _Paragraph], _Side]:
    """묶음의 Batch 후보 — 판정은 match_exact_paragraphs 하나. 읽기와 보내기(다시 판정)가 이 길을 함께 쓴다. (판정, As-is 문단 정보, To-be 쪽)."""
    names = await load_icon_names(session, bundle.id, bundle.output_lang)  # 견줄 글의 아이콘 이름(N6-R8) — N10과 같다
    by_source = index_rows(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle.id, is_asis_row())))

    def is_open(paragraph_id: int, document_id: int, lines: Sequence[Any]) -> bool:
        """자기 행도 물려받은 행도 없고(문단 머리 · 문서), 줄 자신의 행도 없다 — 줄 자신의 행이 있으면 보낸 문단이다(Split · Partial)."""
        if resolve_targets(SourceRef(line_id=None, paragraph_id=paragraph_id, document_id=document_id), by_source):
            return False
        return not any(by_source.get((SOURCE_LINE, line.id)) for line in lines)

    asis = await _read_side(session, bundle, ASIS_SIDE, names, is_open=is_open)
    if not asis.texts:
        return ExactMatches(matches={}, ambiguous=frozenset()), asis.info, _Side(texts=[], info={}, steps={}, at={})
    tobe = await _read_side(session, bundle, TOBE_SIDE, names)
    return match_exact_paragraphs(asis.texts, tobe.texts), asis.info, tobe


def _read_target_label(tobe: _Side, paragraph: _Paragraph) -> str:
    """To-be 문단의 Step No. — 문서의 앞 문단들로 format_step_no 하나가 짓는다(Excel과 같은 꼴)."""
    steps = tobe.steps[paragraph.document_id]
    at = tobe.at[paragraph.id]
    return format_step_no(replace(steps[at], title=paragraph.title), steps[:at])


async def load_exact_matches(session: AsyncSession, bundle: Bundle) -> ExactMatchesOut:
    """Batch 탭의 목록(GET /bundles/{id}/exact-matches)."""
    found, info, tobe = await find_bundle_exact_matches(session, bundle)
    items = []
    for paragraph_id, target_id in found.matches.items():
        paragraph, target = info[paragraph_id], tobe.info[target_id]
        items.append(ExactMatchOut(
            paragraph_id=paragraph_id, label=paragraph.label, title=paragraph.title, document_id=paragraph.document_id,
            target_paragraph_id=target_id, target_document_id=target.document_id, target_label=_read_target_label(tobe, target),
            target_title=target.title, n_lines=paragraph.n_lines,
        ))
    return ExactMatchesOut(
        revision=bundle.revision, items=items,
        counts=ExactMatchCountsOut(candidates=len(items), ambiguous=len(found.ambiguous)),
    )


# --- 보내기 ---


async def send_exact_matches(session: AsyncSession, bundle: Bundle, body: ExactSendIn, *, actor: str) -> ExactSendOut:
    """고른 후보를 한 번의 저장으로 보낸다(POST /bundles/{id}/exact-matches/send) — 저장 길 `mappings.apply_mapping_ops` 한 번(둘째 쓰기 길을
    만들지 않는다)이라 revision + 1 · 기록 한 줄 · 되돌리기 한 번이다. 묶음을 잠근 뒤 다시 판정해 지금도 그 To-be 문단의 후보인 것만 보낸다(origin
    human — 사람이 목록을 보고 고른 것). 보낼 것이 없으면 바뀐 것 없는 저장(revision 그대로)이고 모두 건너뜀이다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    found, _, _ = await find_bundle_exact_matches(session, bundle)
    wanted = {item.paragraph_id: item.target_paragraph_id for item in body.items}
    by_target: dict[int, list[int]] = {}
    for paragraph_id, target_id in wanted.items():
        if found.matches.get(paragraph_id) == target_id:
            by_target.setdefault(target_id, []).append(paragraph_id)
    ops = [
        SetOp(
            op="set", sources=[SourceIn(kind=SOURCE_PARAGRAPH, id=paragraph_id) for paragraph_id in paragraph_ids],
            targets=[TargetIn(kind="paragraph", id=target_id)], origin="human",
        )
        for target_id, paragraph_ids in by_target.items()
    ]
    sent = sum(len(paragraph_ids) for paragraph_ids in by_target.values())
    write = await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)
    return ExactSendOut(**dict(write), sent=sent if write.changed else 0, skipped=len(wanted) - (sent if write.changed else 0))
