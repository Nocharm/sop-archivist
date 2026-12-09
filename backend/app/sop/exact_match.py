"""Batch 보내기(사용자 결정 2026-12-06) — 아직 보내지 않은 As-is 번호 묶음 가운데 내용이 To-be 섹션 하나와 글자까지 같은 것을 찾고(읽기),
사람이 고른 것을 한 번의 저장으로 보낸다(쓰기). 이 판정은 여기 `match_exact_sections` 하나다(G15) — 화면은 서버가 보낸 목록을 그린다.

같다는 것: 묶음의 견줄 글 == 섹션의 견줄 글, 같은 언어끼리. 견줄 글(`build_match_text`)은 줄마다 "바뀌지 않음"(N10)이 쓰는 정규화 글
(`CompareLine.key` — `normalize_identity`, 아이콘은 이름째)을 문서 차례로 빈칸 하나로 이은 것이다. 앞 번호 · 글머리 · 공백 · 따옴표 모양 ·
줄 끝 마침표만 다른 글은 정규화가 같게 만든다(재구성으로 번호가 바뀐다) — 그 밖에는 한 글자라도, 줄 차례가 달라도 다르다.
- 묶음 쪽: 출력 언어로 보이는 내용 줄(`asis_groups.pick_visible_lines` · `is_content_line` — N10 · 묶음 상태와 같은 줄) 가운데 머리 줄을 뺀 것.
  머리 줄 = 보이는 내용 줄의 맨 앞에 이어진 제목(heading) 줄이다(번호 · 제목). 번호가 붙은 문장 줄은 머리가 아니다(번호만 정규화가 뗀다).
  머리 줄을 빼면 줄이 남지 않는 묶음(제목 줄뿐인 묶음)은 머리 줄들이 견줄 글이다(1차 I, Q08-4 (c)) — 그래서 제목만 있는 섹션과 맞을 수 있다.
  언어는 보이는 언어(출력 언어, 없으면 대체 언어).
- 섹션 쪽: `tobe_tree.find_section_node`가 섹션으로 보는 마디(is_section)의 섹션 글(`build_section_text` — 그 마디와 아래의 섹션 아닌 마디의
  줄, 마디 제목은 들지 않는다 — 합친(숨긴) 섹션의 제목은 그 자리에 든다, 1차 C4) 가운데 그림 · 캡션 · 글 없는 줄을 뺀 것(N10의 To-be 줄과 같은 거름). 묶음의 To-be 문서 전부(Ready).
  그 언어의 섹션 글이 비면(제목만 있는 섹션) 그 언어의 마디 제목이 견줄 글이다(같은 정규화 — 1차 I). 제목이 라벨 · 번호뿐이면(`Appendix 1` · `6.2`) 뺀다.
  줄이 있는 섹션에는 제목을 더하지 않는다.
- 후보: 자기 행도 물려받은 행도 없는 묶음(`mapping_rules.resolve_targets` — 묶음 머리 · 문서가 비고 그 안 줄 자신의 행도 없다), 내용 줄이 있고,
  견줄 글이 약하지 않다(`identity_text.is_identity_too_weak` — "N/A" 하나뿐인 묶음이 어디에나 맞지 않게). 같은 글의 섹션이 묶음 전체에서 정확히
  하나일 때만 후보이고, 둘 이상이면 애매(ambiguous)로 수만 센다.
원문 글은 로그에 남기지 않는다.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.asis import build_heading_text
from app.sop.asis_groups import HEADING_KIND, is_content_line, pick_visible_lines
from app.sop.constants import ASIS_SIDE, OUTPUT_LANGS, SOURCE_GROUP, SOURCE_LINE, TOBE_SIDE
from app.sop.errors import check_revision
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
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Mapping, TobeLine, TobeNode
from app.sop.segment import NEUTRAL, has_visible_char
from app.sop.tobe_live import select_live_nodes, select_merged_titles
from app.sop.tobe_tree import LEVEL_LINE, MergedTitle, build_section_text, format_node_label
from app.sop.unchanged_rules import WEAK_PHRASES, CompareLine, make_compare_line

READY_STATUS = "ready"
TOBE_SKIPPED_KINDS = ("figure", "caption")  # unchanged.TOBE_SKIPPED_KINDS와 같은 거름 — 그림 · 캡션 줄은 견주지 않는다


# --- 판정 (순수) ---


@dataclass(frozen=True)
class GroupText:
    """견줄 묶음 하나 — lang은 보이는 언어, text는 build_match_text."""

    group_id: int
    lang: str
    text: str


@dataclass(frozen=True)
class SectionText:
    node_id: int
    lang: str
    text: str


@dataclass(frozen=True)
class ExactMatches:
    matches: dict[int, int]  # 묶음 id → 같은 글의 섹션 하나(마디 id), 묶음 차례
    ambiguous: frozenset[int]  # 같은 글의 섹션이 둘 이상인 묶음


def build_match_text(lines: Iterable[CompareLine]) -> str:
    """견줄 글 — 줄마다 정규화 글(CompareLine.key)을 차례대로 빈칸 하나로 잇는다. 글 없는 줄은 건너뛴다.

    줄 끝 마침표는 줄마다의 정규화가 뗀 그대로 둔다(되살리지 않는다) — 한 줄의 끝 마침표만 다른 글을 같게 보는 normalize_identity의 뜻을
    잇는다. 그래서 마침표 없는 두 줄과 그 둘을 이은 한 줄은 같고, "A." · "B." 두 줄과 "A. B." 한 줄은 다르다(글 가운데 마침표는 글자다)."""
    return " ".join(line.key for line in lines if line.key)


def match_exact_sections(groups: Sequence[GroupText], sections: Iterable[SectionText]) -> ExactMatches:
    """묶음마다 글자까지 같은 섹션(같은 언어) — 이 판정은 이 함수 하나다(G15). 해시 맵 하나로 O(묶음 + 섹션).

    약한 글(is_identity_too_weak)의 묶음은 후보도 애매도 아니다. 같은 글의 섹션이 하나면 후보, 둘 이상이면 애매, 없으면 빠진다.
    """
    by_text: dict[tuple[str, str], list[int]] = {}
    for section in sections:
        if section.text:
            by_text.setdefault((section.lang, section.text), []).append(section.node_id)
    matches: dict[int, int] = {}
    ambiguous: set[int] = set()
    for group in groups:
        if is_identity_too_weak(group.text, WEAK_PHRASES):
            continue
        found = by_text.get((group.lang, group.text), ())
        if len(found) == 1:
            matches[group.group_id] = found[0]
        elif len(found) > 1:
            ambiguous.add(group.group_id)
    return ExactMatches(matches=matches, ambiguous=frozenset(ambiguous))


def _split_head(visible: Sequence[tuple[Any, bool]]) -> tuple[list[Any], list[Any]]:
    content = [line for line, _ in visible if is_content_line(line)]
    start = 0
    while start < len(content) and content[start].kind == HEADING_KIND:
        start += 1
    return content[:start], content[start:]


def list_body_lines(visible: Sequence[tuple[Any, bool]]) -> list[Any]:
    """묶음의 견줄 줄 — 보이는 내용 줄(pick_visible_lines의 결과에서 is_content_line)에서 맨 앞에 이어진 제목 줄(머리)을 뺀 것.
    머리 줄을 빼면 비는 묶음(제목 줄뿐인 묶음)은 머리 줄들이 견줄 줄이다(1차 I)."""
    head, body = _split_head(visible)
    return body or head


def read_shown_lang(visible: Sequence[tuple[Any, bool]], output_lang: str) -> str:
    """묶음이 보이는 언어 — 대체 언어 줄(lang_fallback)이 있으면 그 언어, 아니면 출력 언어(neutral 줄만 있어도 출력 언어)."""
    return next((line.lang for line, fallback in visible if fallback and line.lang != NEUTRAL), output_lang)


# --- 응답 · 요청 ---


class ExactMatchOut(BaseModel):
    group_id: int
    group_key: str
    heading: str  # 묶음 머리 글(asis.build_heading_text — /asis의 heading_text와 같다)
    document_id: int  # As-is 문서
    node_id: int
    tobe_document_id: int
    node_label: str  # tobe_tree.format_node_label — 화면은 문서 · 윗마디와 이어 그린다
    n_lines: int  # 견준 As-is 줄 수(머리 줄 뺌)


class ExactMatchCountsOut(BaseModel):
    candidates: int
    ambiguous: int  # 같은 글의 섹션이 둘 이상이라 목록에 싣지 않은 묶음


class ExactMatchesOut(BaseModel):
    revision: int
    items: list[ExactMatchOut]  # As-is 문서 차례 → 묶음 차례
    counts: ExactMatchCountsOut


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExactSendItemIn(_StrictModel):
    group_id: MappingId
    node_id: MappingId


class ExactSendIn(_StrictModel):
    revision: Revision
    items: Annotated[list[ExactSendItemIn], Field(min_length=1, max_length=MAX_SOURCES)]


class ExactSendOut(MappingWriteOut):
    """저장 응답(MappingWriteOut)에 보낸 수와 건너뛴 수 — 건너뜀은 보내는 순간 다시 판정해 더는 후보가 아니거나(그새 배정 · 글이 바뀜) 섹션이
    달라진 묶음이다."""

    sent: int
    skipped: int


# --- 읽기 ---


@dataclass(frozen=True)
class _Group:
    id: int
    document_id: int
    key: str
    heading: str
    n_lines: int


@dataclass(frozen=True)
class _Node:
    id: int
    document_id: int
    parent_id: int | None
    level: str
    label: str
    path: str
    number_parts: tuple[int | str, ...]
    is_section: bool
    title_ko: str = ""
    title_en: str = ""


@dataclass(frozen=True)
class _Line:
    lang: str
    order_index: int
    compare: CompareLine


def read_title_match_text(node: _Node, lang: str) -> str:
    """글이 빈 섹션의 견줄 글 — 그 언어의 마디 제목을 줄과 같은 정규화로. 제목이 라벨 · 번호뿐이면(라벨과 같거나 정규화가 다 떼어 비면) ""."""
    title = node.title_ko if lang == "ko" else node.title_en
    text = build_match_text([make_compare_line(None, lang, title, node_id=node.id)]) if title else ""
    label = build_match_text([make_compare_line(None, lang, format_node_label(node), node_id=node.id)])
    return "" if text == label else text


async def _load_candidate_groups(session: AsyncSession, bundle: Bundle, names: dict[str, str]) -> tuple[list[GroupText], dict[int, _Group]]:
    """미배정이고 내용 줄이 있는 묶음의 견줄 글(As-is 문서 차례 → 묶음 차례)."""
    groups = (await session.execute(
        select(AsisGroup.id, AsisGroup.document_id, AsisGroup.key, AsisGroup.n_content_lines)
        .join(Document, Document.id == AsisGroup.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(AsisGroup.document_id, AsisGroup.order_index)
    )).all()
    by_source = index_rows(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle.id)))
    open_groups = [
        group for group in groups
        if group.n_content_lines > 0
        and not resolve_targets(SourceRef(line_id=None, group_id=group.id, document_id=group.document_id), by_source)
    ]
    if not open_groups:
        return [], {}
    lines_of: dict[int, list[Any]] = {}
    for line in await session.execute(
        select(
            AsisLine.id, AsisLine.group_id, AsisLine.kind, AsisLine.lang, AsisLine.text, AsisLine.number_hidden_len,
            AsisLine.is_noise, AsisLine.icon_tokens,
        )
        .join(Document, Document.id == AsisLine.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, AsisLine.group_id.is_not(None))
        .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
    ):
        lines_of.setdefault(line.group_id, []).append(line)
    texts: list[GroupText] = []
    info: dict[int, _Group] = {}
    for group in open_groups:
        lines = lines_of.get(group.id, [])
        if any(by_source.get((SOURCE_LINE, line.id)) for line in lines):
            continue  # 줄 자신의 행이 있으면 보낸 묶음이다(Split · Partial)
        visible = pick_visible_lines(lines, bundle.output_lang)
        body = list_body_lines(visible)
        if not body:
            continue
        compare = [
            make_compare_line(line.id, line.lang, line.text, line.number_hidden_len, icon_tokens=line.icon_tokens or (), names=names)
            for line in body
        ]
        texts.append(GroupText(group_id=group.id, lang=read_shown_lang(visible, bundle.output_lang), text=build_match_text(compare)))
        info[group.id] = _Group(
            id=group.id, document_id=group.document_id, key=group.key,
            heading=build_heading_text(line for line, _ in visible), n_lines=len(body),
        )
    return texts, info


async def _load_section_texts(session: AsyncSession, bundle_id: int, names: dict[str, str]) -> tuple[list[SectionText], dict[int, _Node]]:
    """묶음 To-be 문서(Ready) 섹션마다 언어별 견줄 글 — 마디 · 줄을 문서 하나씩이 아니라 묶음째 한 번에 읽는다."""
    nodes = {
        row.id: _Node(
            id=row.id, document_id=row.document_id, parent_id=row.parent_id, level=row.level, label=row.label, path=row.path,
            number_parts=tuple(row.number_parts or ()), is_section=row.is_section, title_ko=row.title_ko or "", title_en=row.title_en or "",
        )
        for row in await session.execute(
            select_live_nodes(
                TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.level, TobeNode.label, TobeNode.path,
                TobeNode.number_parts, TobeNode.is_section, TobeNode.title_ko, TobeNode.title_en,
            )
            .join(Document, Document.id == TobeNode.document_id)
            .where(Document.bundle_id == bundle_id, Document.side == TOBE_SIDE, Document.status == READY_STATUS)
            .order_by(TobeNode.document_id, TobeNode.order_index)
        )
    }
    if not nodes:
        return [], {}
    children: dict[int, list[_Node]] = {}
    for node in nodes.values():
        if node.parent_id is not None:
            children.setdefault(node.parent_id, []).append(node)
    lines_of: dict[int, list[_Line]] = {}
    for row in await session.execute(
        select(TobeLine.node_id, TobeLine.lang, TobeLine.kind, TobeLine.text, TobeLine.order_index, TobeLine.icon_tokens, TobeLine.id)
        .join(TobeNode, TobeNode.id == TobeLine.node_id)
        .join(Document, Document.id == TobeNode.document_id)
        .where(
            Document.bundle_id == bundle_id, Document.side == TOBE_SIDE, Document.status == READY_STATUS,
            TobeLine.kind.not_in(TOBE_SKIPPED_KINDS),
        )
    ):
        if has_visible_char(row.text):
            lines_of.setdefault(row.node_id, []).append(_Line(
                lang=row.lang, order_index=row.order_index,
                compare=make_compare_line(row.id, row.lang, row.text, node_id=row.node_id, icon_tokens=row.icon_tokens or (), names=names),
            ))
    # 합친(숨긴) 섹션의 제목은 받는 섹션 글의 그 자리에 줄처럼 든다(1차 C4)
    merged = await select_merged_titles(session, {node.document_id for node in nodes.values()})
    sections: list[SectionText] = []
    for node in nodes.values():
        if not node.is_section or node.level == LEVEL_LINE:
            continue
        lines = [
            make_compare_line(None, entry.lang, entry.text, node_id=entry.node_id) if isinstance(entry, MergedTitle) else entry.compare
            for entry in build_section_text(
                node, None, lambda item: children.get(item.id, ()), lambda item: lines_of.get(item.id, ()), merged_titles=merged,
            )
        ]
        for lang in OUTPUT_LANGS:
            text = build_match_text(line for line in lines if line.lang == lang) or read_title_match_text(node, lang)
            if text:
                sections.append(SectionText(node_id=node.id, lang=lang, text=text))
    return sections, nodes


async def find_bundle_exact_matches(session: AsyncSession, bundle: Bundle) -> tuple[ExactMatches, dict[int, _Group], dict[int, _Node]]:
    """묶음의 Batch 후보 — 판정은 match_exact_sections 하나. 읽기와 보내기(다시 판정)가 이 길을 함께 쓴다."""
    names = await load_icon_names(session, bundle.id, bundle.output_lang)  # 견줄 글의 아이콘 이름(N6-R8) — N10과 같다
    groups, info = await _load_candidate_groups(session, bundle, names)
    if not groups:
        return ExactMatches(matches={}, ambiguous=frozenset()), info, {}
    sections, nodes = await _load_section_texts(session, bundle.id, names)
    return match_exact_sections(groups, sections), info, nodes


async def load_exact_matches(session: AsyncSession, bundle: Bundle) -> ExactMatchesOut:
    """Batch 탭의 목록(GET /bundles/{id}/exact-matches)."""
    found, info, nodes = await find_bundle_exact_matches(session, bundle)
    items = []
    for group_id, node_id in found.matches.items():
        group, node = info[group_id], nodes[node_id]
        items.append(ExactMatchOut(
            group_id=group_id, group_key=group.key, heading=group.heading, document_id=group.document_id, node_id=node_id,
            tobe_document_id=node.document_id, node_label=format_node_label(node), n_lines=group.n_lines,
        ))
    return ExactMatchesOut(
        revision=bundle.revision, items=items,
        counts=ExactMatchCountsOut(candidates=len(items), ambiguous=len(found.ambiguous)),
    )


# --- 보내기 ---


async def send_exact_matches(session: AsyncSession, bundle: Bundle, body: ExactSendIn, *, actor: str) -> ExactSendOut:
    """고른 후보를 한 번의 저장으로 보낸다(POST /bundles/{id}/exact-matches/send) — 저장 길 `mappings.apply_mapping_ops` 한 번(둘째 쓰기 길을
    만들지 않는다)이라 revision + 1 · 기록 한 줄 · 되돌리기 한 번이다. 묶음을 잠근 뒤 다시 판정해 지금도 그 섹션의 후보인 것만 보낸다(origin human —
    사람이 목록을 보고 고른 것). 보낼 것이 없으면 바뀐 것 없는 저장(revision 그대로)이고 모두 건너뜀이다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    found, _, _ = await find_bundle_exact_matches(session, bundle)
    wanted = {item.group_id: item.node_id for item in body.items}
    by_node: dict[int, list[int]] = {}
    for group_id, node_id in wanted.items():
        if found.matches.get(group_id) == node_id:
            by_node.setdefault(node_id, []).append(group_id)
    ops = [
        SetOp(
            op="set", sources=[SourceIn(kind=SOURCE_GROUP, id=group_id) for group_id in group_ids],
            targets=[TargetIn(kind="node", node_id=node_id)], origin="human",
        )
        for node_id, group_ids in by_node.items()
    ]
    sent = sum(len(group_ids) for group_ids in by_node.values())
    write = await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)
    return ExactSendOut(**dict(write), sent=sent if write.changed else 0, skipped=len(wanted) - (sent if write.changed else 0))
