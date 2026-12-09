"""To-be 섹션 나무 서비스 — 나무 쓰기(문서가 Ready가 되는 트랜잭션에서), 묶음의 To-be 나무 읽기, 섹션의 줄 읽기, 마디 경로의 접근 판정.

읽기는 마디 표를 그대로 내지 않고 묶음 출력 언어로 고른 값을 낸다: 제목은 출력 언어(없으면 다른 언어 + `title_fallback`), 줄 수와
첫 줄은 그 마디의 글(`tobe_tree.build_section_text` — 아래 마디까지, 다른 섹션은 빼고)에서. 출력 언어 줄이 하나도 없는 마디는 다른
언어 줄로 대신 보인다(문서 경고 `no_output_language_lines`와 같은 규칙). 판정은 `tobe_tree`의 함수들이 한다.
"""

import logging
from collections.abc import Awaitable, Callable, Collection, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal

from fastapi import Depends, Path
from pydantic import BaseModel
from sqlalchemy import func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_session
from app.sop.constants import OUTPUT_LANGS, TOBE_SIDE
from app.sop.errors import raise_rule
from app.sop.icon_dictionary import load_icon_names
from app.sop.icon_rules import name_tokens
from app.sop.line_hide import can_hide_lines
from app.sop.membership import ensure_active_account, ensure_known_roles, resolve_bundle_role
from app.sop.models import Block, Bundle, DocTable, Document, Extraction, TobeEdit, TobeLine, TobeNode
from app.sop.tobe_live import select_live_nodes, select_merged_titles
from app.sop.tobe_places import (
    LineBlock,
    LinePlaceKind,
    PlaceBlock,
    PlaceLine,
    PlaceNode,
    PlaceTable,
    build_node_places,
    find_line_place,
    has_frame_tables,
    read_block_numbers,
    read_place_titles,
)
from app.sop.tobe_structure import (
    GroupBlock,
    MergeKind,
    MergeTarget,
    PromoteBlock,
    count_node_lines,
    find_group_first_lines,
    find_line_edges,
    is_hand_group,
    map_group_start_blocks,
    map_merge_targets,
    map_promote_blocks,
)
from app.sop.tobe_tree import (
    KIND_FIGURE,
    KIND_HEADING,
    LEVEL_LINE,
    MergedTitle,
    TreeDraft,
    build_section_text,
    format_node_label,
    is_title_line,
    list_section_nodes,
    pick_node_title,
    pick_text_lang,
    read_line_front_number,
)

logger = logging.getLogger(__name__)

# 경로의 마디 ID 범위 — 정수 범위를 넘는 값이 DB까지 가서 500이 되지 않게(Postgres INTEGER 상한)
TobeNodeIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]
HEAD_TEXT_CHARS = 120  # 나무 응답의 첫 줄 첫 조각 길이(글자) — 넘으면 줄임표를 붙인다
ELLIPSIS = "…"
KIND_MERGED_TITLE = "merged_title"  # /lines 줄 종류 — 합친(숨긴) 섹션의 제목을 읽을 때 끼운 줄(1차 C4). 저장된 줄의 kind에는 없다
_OTHER_LANG = {"ko": "en", "en": "ko"}
assert tuple(_OTHER_LANG) == OUTPUT_LANGS


class TobeEditMark(BaseModel):
    """구조 고침 한 번(tobe_edits 한 줄)의 표시 — 누가 · 언제 · 무엇(op). 원문 글은 없다."""

    id: int
    actor: str
    at: datetime
    op: str


class TobeDemoteInto(BaseModel):
    """섹션을 합칠 곳(tobe_structure.map_merge_targets) — previous = 바로 앞 같은 수준 섹션, parent = 첫 자식이 합치는 윗섹션."""

    node_id: int
    kind: MergeKind


class TobeNodeOut(BaseModel):
    """나무의 마디 하나(N4-R8) — nodes는 나무 차례라 윗마디가 먼저 온다. 앞 섹션에 합쳐 숨긴 마디는 싣지 않는다."""

    id: int
    parent_id: int | None
    path: str
    level: str
    label: str  # 화면 라벨(tobe_tree.format_node_label) — 단계는 화면이 앞마디와 함께 `Chapter 2 › 2.1`로 잇는다
    title: str  # 묶음 출력 언어의 제목 — 없으면 다른 언어의 제목
    title_fallback: bool  # 출력 언어 제목이 없어 다른 언어로 대신했다
    is_section: bool
    n_lines: int  # 그 마디의 글(아래 마디까지, 다른 섹션은 빼고)의 줄 수 — 보이는 언어 기준
    head_text: str  # 그 글의 첫 줄(HEAD_TEXT_CHARS에서 줄임)
    can_demote: bool = False  # 합칠 곳이 있다 — demote_into != null과 늘 같다(옛 화면 호환)
    demote_into: TobeDemoteInto | None = None  # 합칠 곳(tobe_structure.map_merge_targets) — 화면은 kind로 메뉴 글을 고른다
    edited: TobeEditMark | None = None  # 이 마디를 건드린 마지막 구조 고침(없으면 null) — 화면의 "고침" 표시
    # 사람이 연 묶음(start_group, G2 — tobe_structure.is_hand_group)이다 — 화면은 묶음 줄에 손질 꼬리표 `▸ 열쇠`를 단다
    hand_start: bool = False


class TobeDocumentOut(BaseModel):
    id: int
    doc_no: str
    version: str
    title: str
    kind: str
    nodes: list[TobeNodeOut]
    last_edit: TobeEditMark | None = None  # 그 문서의 마지막 구조 고침 — id가 다음 고침 · 되돌리기의 base_edit_id


class TobeOut(BaseModel):
    documents: list[TobeDocumentOut]


class TobeLinePlaceOut(BaseModel):
    """줄 하나의 원본 자리(tobe_places.find_line_place) — 그림 줄은 그 블록, 내용 표의 칸 줄은 그 표 전체. 화면은 이 줄을 누르면 Preview의 그 자리로 간다."""

    kind: LinePlaceKind
    xml_path: str


class TobeLineOut(BaseModel):
    id: int | None  # 합친 제목 줄(kind merged_title)만 null — 저장된 줄이 아니다
    node_id: int  # 이 줄이 바로 든 마디(섹션 아래의 줄 마디일 수 있다). 합친 제목 줄은 받는 산 마디
    lang: str
    kind: str  # 줄 종류(tobe_tree KIND_*), 또는 merged_title — 합친(숨긴) 섹션의 제목을 읽을 때 끼운 줄(1차 C4, 메뉴 · 고르기 · 짚기 없음)
    text: str
    icon_tokens: list[dict[str, object]]  # [{at, md5, name}] — name은 묶음 > 사전 이름(출력 언어), 없으면 null(N6-R7)
    # 섹션 경계에 닿았나(tobe_structure.find_line_edges) — first는 앞 섹션으로, last는 뒤 섹션으로 보낼 수 있다. 그 언어에서 섹션의
    # 마지막 남은 줄은 null(보내면 섹션이 빈다)
    edge: Literal["first", "last"] | None = None
    # 이 줄에서 새 섹션을 시작할 수 있나(tobe_structure.map_promote_blocks — promote 검사와 같은 함수). 못 하면 promote_reason에 까닭
    # (section · nested · first_line · too_deep — 거절 코드 tobe_promote_not_allowed의 reason). 번호 꼴은 보내 봐야 안다
    can_promote: bool = False
    promote_reason: PromoteBlock | None = None
    # 이 줄에서 섹션 안 묶음을 열 수 있나(G2 — tobe_structure.map_group_start_blocks, start_group 검사와 같은 함수). 못 하면 start_group_reason에
    # 까닭(section · nested · lang · first_line · too_deep — 거절 코드 tobe_group_not_allowed의 reason). 열쇠가 겹치나는 보내 봐야 안다
    can_start_group: bool = False
    start_group_reason: GroupBlock | None = None
    # 묶음(줄 마디)의 그 언어 첫 줄이다(tobe_structure.find_group_first_lines) — 메뉴의 Not a group start가 node_id의 묶음을 닫는다(drop_group)
    starts_group: bool = False
    # 줄 앞 번호의 열쇠(tobe_tree.read_line_front_number — 나무 짓기가 묶음을 저절로 여는 판정과 같은 함수, G3). 없으면 null.
    # 화면은 Start group here… 창의 열쇠 칸을 이 값으로 미리 채운다(화면에서 번호를 읽지 않는다)
    front_key: str | None = None
    place: TobeLinePlaceOut | None = None  # 그림 · 표 줄만(tobe_places.find_line_place) — 그 밖의 줄은 null
    # 숨은 줄 — 기본 보기에서 빠진다(출력 언어 줄이 있을 때의 다른 언어 줄). 화면은 숨은 줄 보기를 켤 때만 그린다(한 요청에 함께 실어 켜면 바로 보인다)
    hidden: bool = False
    # 이 줄을 숨길 수 있나(Hide line, C2 — line_hide.can_hide_lines, lang 고침 검사 · As-is와 같은 함수). 출력 언어 줄이고 그 줄이 바로 든 마디
    # (섹션 · 섹션 안 묶음 — 매핑 대상)에 다른 출력 언어 줄이 남을 때만 — 마디의 마지막 출력 언어 줄 · 다른 언어로 대신 보이는 줄(1차 D6)은
    # false(거절 코드 tobe_line_hide_last)
    can_hide: bool = False
    merged_from: int | None = None  # 합친 제목 줄이면 그 숨긴 마디 id(tobe_live.select_merged_titles), 아니면 null


class TobeLinesOut(BaseModel):
    node_id: int
    lines: list[TobeLineOut]


class TobeSearchLineOut(BaseModel):
    """찾기용 줄 하나 — 나무에 보이는 마디(node_id)의 글(/tobe-nodes/{id}/lines와 같은 범위 · 같은 언어 고르기)에 든 줄."""

    node_id: int  # 나무에 보이는 마디(줄 마디가 아닌 것) — 줄이 바로 든 마디가 아니라 그 글을 펼치는 마디
    line_id: int  # 그 줄(tobe_lines.id) — 펼친 글 줄의 id와 같다
    text: str
    order: int  # 문서 안 줄 차례(order_index)


class TobeSearchLinesOut(BaseModel):
    lines: list[TobeSearchLineOut]  # 문서 차례 · 나무 차례 · 줄 차례, 글이 빈 줄은 뺀다


class TobePlaceOut(BaseModel):
    """마디 하나의 원본 자리 — 원본 보기가 칠할 블록의 xml_path들(문서 차례, 머리 블록을 찾았으면 맨 앞)."""

    node_id: int
    xml_paths: list[str]


class TobeNumberOut(BaseModel):
    """자동 번호 문단 하나 — 원본 그리개가 세지 않는 번호를 서버가 읽은 값으로 보인다(As-is 줄의 number와 같은 읽기)."""

    xml_path: str
    number: str


class TobePlacesOut(BaseModel):
    document_id: int
    places: list[TobePlaceOut]  # 나무 차례, 자리를 못 찾은 마디는 빠진다. As-is 문서면 빈 목록
    numbers: list[TobeNumberOut]  # 문서 차례
    line_paths: list[str]  # 그림 · 표 줄의 자리(TobeLineOut.place의 xml_path)를 한 번씩, 문서 차례 — 원본 그리개가 미리 표지를 심는다


# --- 쓰기: 문서가 Ready가 되는 트랜잭션에서 ---


async def write_tobe_tree(session: AsyncSession, document: Document, draft: TreeDraft) -> int:
    """지어 둔 나무 초안(tobe_tree.build_tobe_tree — 업로드가 DB 연결을 잡기 전에 스레드에서 짓는다)을 마디 · 줄 행으로 쓰고,
    나무 경고를 문서 경고에 더한다(N4-R1). 커밋은 부르는 쪽(업로드)이 한다 — 문서 · 추출과 한 트랜잭션이다. 마디 수를 돌려준다."""
    if draft.nodes:
        ids = await session.scalars(
            insert(TobeNode).returning(TobeNode.id, sort_by_parameter_order=True),
            [
                {
                    "document_id": document.id, "path": node.path, "level": node.level, "label": node.label,
                    "number_parts": list(node.number_parts), "title_ko": node.title_ko, "title_en": node.title_en,
                    "order_index": node.order_index, "is_section": node.is_section,
                }
                for node in draft.nodes
            ],
        )
        id_by_path = dict(zip((node.path for node in draft.nodes), ids, strict=True))
        parents = [
            {"id": id_by_path[node.path], "parent_id": id_by_path[node.parent_path]}
            for node in draft.nodes
            if node.parent_path is not None
        ]
        if parents:
            await session.execute(update(TobeNode), parents)
        if draft.lines:
            await session.execute(
                insert(TobeLine),
                [
                    {
                        "node_id": id_by_path[line.path], "lang": line.lang, "kind": line.kind, "text": line.text,
                        "order_index": line.order_index, "block_seq": line.block_seq,
                        "icon_tokens": [dict(token) for token in line.icon_tokens],
                    }
                    for line in draft.lines
                ],
            )
    if draft.warnings:
        document.warnings = [*document.warnings, *(dict(warning) for warning in draft.warnings)]
    logger.info(
        "tobe tree: document=%d reader=%s nodes=%d lines=%d warnings=%d",
        document.id, draft.reader, len(draft.nodes), len(draft.lines), len(draft.warnings),
    )
    return len(draft.nodes)


async def count_nodes(session: AsyncSession, document_ids: Sequence[int]) -> dict[int, int]:
    """문서 → 마디 수(문서 줄의 counts.nodes). 마디가 없는 문서는 없다."""
    if not document_ids:
        return {}
    rows = await session.execute(
        select_live_nodes(TobeNode.document_id, func.count())
        .where(TobeNode.document_id.in_(document_ids)).group_by(TobeNode.document_id)
    )
    return {document_id: count for document_id, count in rows}


# --- 읽기 ---


@dataclass
class _Stat:
    """한 마디의 글(아래 마디까지) 한 언어분 — 줄 수와, 글이 있는 첫 줄."""

    count: int = 0
    first_order: int | None = None
    first_text: str = ""

    def add(self, count: int, order: int | None, text: str) -> None:
        self.count += count
        if order is not None and (self.first_order is None or order < self.first_order):
            self.first_order, self.first_text = order, text


def _cut_head(text: str) -> str:
    """섹션 글 첫 줄의 첫 조각(칸 안 줄바꿈 앞까지, 넘김 A1 Q01-4) — 빈칸을 펴서 HEAD_TEXT_CHARS를 넘으면 잘라 "…", 넘지 않는데 뒤 조각이
    더 있으면 끝에 " …"(카드 · Match 표가 한 줄로 보인다)."""
    pieces = [flat for flat in (" ".join(piece.split()) for piece in text.split("\n")) if flat]
    if not pieces:
        return ""
    head = pieces[0]
    if len(head) > HEAD_TEXT_CHARS:
        return head[:HEAD_TEXT_CHARS] + ELLIPSIS
    return f"{head} {ELLIPSIS}" if len(pieces) > 1 else head


async def load_title_line_ids(session: AsyncSession, document_ids: Collection[int]) -> set[int]:
    """그 문서들에서 마디 제목을 낸 줄(tobe_tree.is_title_line — 마디의 그 언어 첫 줄) — 제목은 섹션 행에 한 번만 보이고 줄로 다시
    나오지 않는다(원칙 1, 1차 T2). 펼친 글(/lines) · 섹션 행의 줄 수와 첫 줄 · 찾기 · 바뀌지 않음 비교가 이 줄을 뺀다. 저장은 그대로다."""
    if not document_ids:
        return set()
    firsts = {
        (node_id, lang): order
        for node_id, lang, order in await session.execute(
            select(TobeLine.node_id, TobeLine.lang, func.min(TobeLine.order_index))
            .join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id.in_(list(document_ids)))
            .group_by(TobeLine.node_id, TobeLine.lang)
        )
    }
    found: set[int] = set()
    for line_id, node_id, lang, order, text, level, title_ko, title_en in await session.execute(
        select(
            TobeLine.id, TobeLine.node_id, TobeLine.lang, TobeLine.order_index, TobeLine.text, TobeNode.level, TobeNode.title_ko,
            TobeNode.title_en,
        )
        .join(TobeNode, TobeNode.id == TobeLine.node_id)
        .where(TobeNode.document_id.in_(list(document_ids)), TobeLine.kind == KIND_HEADING)
    ):
        title = title_ko if lang == "ko" else title_en
        if firsts.get((node_id, lang)) == order and is_title_line(level, KIND_HEADING, text, title):
            found.add(line_id)
    return found


async def list_bundle_tobe(session: AsyncSession, bundle: Bundle, document_ids: Sequence[int] | None = None) -> TobeOut:
    """묶음의 To-be 문서 전부(document_ids를 주면 그 문서만)와 그 나무(N4-R8) — 문서는 올린 차례, 마디는 나무 차례. 질의는 문서 · 마디 ·
    줄 · 구조 고침 넷이다."""
    query = select(Document).where(Document.bundle_id == bundle.id, Document.side == TOBE_SIDE, Document.status == "ready")
    if document_ids is not None:
        query = query.where(Document.id.in_(list(document_ids)))
    documents = list(await session.scalars(query.order_by(Document.id)))
    document_ids = [document.id for document in documents]
    nodes_by_document: dict[int, list[TobeNode]] = {document_id: [] for document_id in document_ids}
    stats: dict[int, dict[str, _Stat]] = {}
    marks, last_marks = await _load_edit_marks(session, document_ids)
    if document_ids:
        nodes = await session.scalars(
            select_live_nodes(TobeNode)
            .where(TobeNode.document_id.in_(document_ids)).order_by(TobeNode.document_id, TobeNode.order_index)
        )
        for node in nodes:
            nodes_by_document[node.document_id].append(node)
            stats[node.id] = {lang: _Stat() for lang in OUTPUT_LANGS}
        # 첫 줄만 쓰므로 글은 앞머리만 읽는다 — 섹션 1,500개 묶음에서 줄 글 전체를 끌고 오지 않게
        title_lines = await load_title_line_ids(session, document_ids)
        lines = await session.execute(
            select(
                TobeLine.id, TobeLine.node_id, TobeLine.lang, TobeLine.kind, TobeLine.order_index,
                func.substr(TobeLine.text, 1, HEAD_TEXT_CHARS * 2),
            )
            .join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id.in_(document_ids))
        )
        for line_id, node_id, lang, kind, order, head in lines:
            if line_id in title_lines:
                continue  # 제목 줄은 섹션 행 제목이 이미 보인다 — 줄 수 · 첫 줄에 넣지 않는다
            node_stats = stats.get(node_id)
            if node_stats is None:
                continue  # 마디 질의와 줄 질의는 한 스냅숏이 아니다(sqlite 자동 커밋 · postgres READ COMMITTED) — 그 사이 커밋된 고침 · 되돌리기가 줄을 이 읽기가 못 본 마디로 옮겼다. 다음 읽기가 맞춘다
            has_text = kind != KIND_FIGURE and bool(head.split())
            node_stats[lang].add(1, order if has_text else None, head if has_text else "")
    output_lang = bundle.output_lang
    out: list[TobeDocumentOut] = []
    for document in documents:
        doc_nodes = nodes_by_document[document.id]
        # 마디의 글 = 제 줄 + 섹션이 아닌 아랫마디의 글 — tobe_tree.list_section_nodes와 같은 범위를 나무 차례의 거꾸로 훑어 아래에서
        # 위로 더한다(마디마다 다시 걷지 않게). 두 길이 같은 수를 내는지는 시험이 마디마다 대조한다(test_tobe_api)
        for node in reversed(doc_nodes):
            if node.parent_id is not None and not node.is_section and node.parent_id in stats:
                for lang in OUTPUT_LANGS:
                    below = stats[node.id][lang]
                    stats[node.parent_id][lang].add(below.count, below.first_order, below.first_text)
        merge_targets = map_merge_targets({node.id: node for node in doc_nodes})
        out.append(TobeDocumentOut(
            id=document.id, doc_no=document.doc_no, version=document.version, title=document.title, kind=document.kind,
            nodes=[
                _build_node_out(node, stats[node.id], output_lang, merge=merge_targets.get(node.id), edited=marks.get(node.id))
                for node in doc_nodes
            ],
            last_edit=last_marks.get(document.id),
        ))
    return TobeOut(documents=out)


async def _load_edit_marks(
    session: AsyncSession, document_ids: Sequence[int]
) -> tuple[dict[int, TobeEditMark], dict[int, TobeEditMark]]:
    """(마디 → 그 마디를 건드린 마지막 구조 고침, 문서 → 그 문서의 마지막 구조 고침). 건드린 마디는 고침 기록의 payload.nodes다."""
    by_node: dict[int, TobeEditMark] = {}
    by_document: dict[int, TobeEditMark] = {}
    if not document_ids:
        return by_node, by_document
    rows = await session.execute(
        select(TobeEdit.id, TobeEdit.document_id, TobeEdit.actor, TobeEdit.created_at, TobeEdit.op, TobeEdit.payload)
        .where(TobeEdit.document_id.in_(list(document_ids)))
        .order_by(TobeEdit.id)
    )
    for row in rows:
        mark = TobeEditMark(id=row.id, actor=row.actor, at=row.created_at, op=row.op)
        by_document[row.document_id] = mark
        for node_id in (row.payload or {}).get("nodes", ()):
            by_node[node_id] = mark
    return by_node, by_document


def _build_node_out(
    node: TobeNode, stats: dict[str, _Stat], output_lang: str, *, merge: MergeTarget | None, edited: TobeEditMark | None
) -> TobeNodeOut:
    titles = {"ko": node.title_ko, "en": node.title_en}
    other = _OTHER_LANG[output_lang]
    shown = stats[output_lang] if stats[output_lang].count else stats[other]
    label = format_node_label(node)
    title = pick_node_title(node, node.title_ko, node.title_en, output_lang)
    return TobeNodeOut(
        id=node.id, parent_id=node.parent_id, path=node.path, level=node.level, label=label,
        title=title, title_fallback=bool(title) and not titles[output_lang] and bool(titles[other]),
        is_section=node.is_section, n_lines=shown.count, head_text=_cut_head(shown.first_text), can_demote=merge is not None,
        demote_into=TobeDemoteInto(node_id=merge.into_id, kind=merge.kind) if merge is not None else None, edited=edited,
        hand_start=is_hand_group(node),
    )


async def load_node_lines(session: AsyncSession, node: TobeNode, bundle: Bundle) -> TobeLinesOut:
    """그 마디의 글(build_section_text) — 두 언어 줄을 문서 차례로, 보이는 줄은 출력 언어 줄, 하나도 없으면 다른 언어 줄(보통 줄로 — 1차 D6).
    합친(숨긴) 섹션의 제목은 그 자리에 kind merged_title 줄로 든다(id null · merged_from — 1차 C4).

    그 밖의 줄은 hidden — 숨은 줄 판정은 여기 한 곳이다(화면은 hidden을 보고 빼거나 흐리게 그린다).
    """
    output_lang = bundle.output_lang
    rows = await session.execute(
        select_live_nodes(TobeNode.id, TobeNode.parent_id, TobeNode.is_section, TobeNode.level, TobeNode.order_index, TobeNode.path)
        .where(TobeNode.document_id == node.document_id)
    )
    below: dict[int, list[_NodeRef]] = {}
    refs: dict[int, _NodeRef] = {}
    for node_id, parent_id, is_section, level, order_index, path in rows:
        refs[node_id] = _NodeRef(node_id, is_section, parent_id, level, order_index, path)
        below.setdefault(parent_id, []).append(refs[node_id])
    # 경계 · 새 섹션 판정은 문서 전체의 줄 차례로 한다(tobe_structure.find_line_edges · map_promote_blocks) — 글 없이 id · 마디 · 언어 · 차례만 읽는다
    # 마디 질의와 한 스냅숏이 아니다 — 그 사이 커밋된 고침이 줄을 이 읽기가 못 본 마디로 옮겼으면 그 줄은 판정에서 뺀다(list_bundle_tobe와 같은 까닭)
    order = [
        row for row in await session.execute(
            select(TobeLine.id, TobeLine.node_id, TobeLine.lang, TobeLine.order_index)
            .join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id == node.document_id)
        )
        if row.node_id in refs
    ]
    edges = find_line_edges(refs, order)
    promote_blocks = map_promote_blocks(refs, order)
    group_blocks = map_group_start_blocks(refs, order, output_lang)
    group_firsts = find_group_first_lines(refs, order)
    title_lines = await load_title_line_ids(session, [node.document_id])
    # 숨기기(C2) — 마디마다 바로 든 출력 언어 줄 수(제목 줄은 섹션 행에 보여 세지 않는다), lang 고침 검사와 같은 셈
    output_counts = count_node_lines((row for row in order if row.id not in title_lines), output_lang)
    # 다른 섹션으로 내려가지 않는 범위의 마디만 줄을 읽는다
    scope = list_section_nodes(refs[node.id], lambda ref: below.get(ref.id, ()))
    lines_by_node: dict[int, list[TobeLine]] = {}
    found = await session.scalars(select(TobeLine).where(TobeLine.node_id.in_([ref.id for ref in scope])))
    for line in found:
        if line.id in title_lines:
            continue  # 제목 줄 — 섹션 행에 제목으로 이미 있다(원칙 1)
        lines_by_node.setdefault(line.node_id, []).append(line)

    # 합친(숨긴) 섹션의 제목은 그 마디가 있던 자리에 줄처럼 든다(1차 C4) — 저장된 줄이 아니라 id · 메뉴 · 자리가 없다
    merged = await select_merged_titles(session, [node.document_id])
    lines = build_section_text(
        refs[node.id], None, lambda ref: below.get(ref.id, ()), lambda ref: lines_by_node.get(ref.id, ()), merged_titles=merged,
    )
    stored = [line for line in lines if not isinstance(line, MergedTitle)]
    shown_lang = pick_text_lang(stored, output_lang)  # 저장된 줄로만 — 합친 제목 하나가 다른 언어 줄 대신 보이기를 막지 않게
    names = await load_icon_names(session, bundle.id, output_lang) if any(line.icon_tokens for line in stored) else {}
    line_blocks, tables = await _load_line_place_inputs(session, node.document_id, {line.block_seq for line in stored})
    frame_tables = has_frame_tables(ref.level for ref in refs.values())

    def to_out(line: TobeLine | MergedTitle) -> TobeLineOut:
        if isinstance(line, MergedTitle):
            return TobeLineOut(
                id=None, node_id=line.node_id, lang=line.lang, kind=KIND_MERGED_TITLE, text=line.text, icon_tokens=[],
                hidden=line.lang != shown_lang, merged_from=line.merged_from,
            )
        return TobeLineOut(
            id=line.id, node_id=line.node_id, lang=line.lang, kind=line.kind, text=line.text,
            icon_tokens=name_tokens(line.icon_tokens or (), names), edge=edges.get(line.id),
            can_promote=line.id not in promote_blocks, promote_reason=promote_blocks.get(line.id),
            can_start_group=line.id not in group_blocks, start_group_reason=group_blocks.get(line.id), starts_group=line.id in group_firsts,
            front_key=read_line_front_number(line.text),
            place=_to_place_out(find_line_place(line.kind, line_blocks.get(line.block_seq), tables, frame_tables=frame_tables)),
            hidden=line.lang != shown_lang,
            can_hide=can_hide_lines(output_counts, [(line.node_id, line.lang)], output_lang),
        )

    return TobeLinesOut(node_id=node.id, lines=[to_out(line) for line in lines])


def _to_place_out(place: tuple[LinePlaceKind, str] | None) -> TobeLinePlaceOut | None:
    return None if place is None else TobeLinePlaceOut(kind=place[0], xml_path=place[1])


async def _load_latest_extraction_id(session: AsyncSession, document_id: int) -> int | None:
    return await session.scalar(
        select(Extraction.id).where(Extraction.document_id == document_id).order_by(Extraction.id.desc()).limit(1)
    )


async def _load_place_tables(session: AsyncSession, extraction_id: int | None) -> dict[int, PlaceTable]:
    rows = await session.execute(
        select(DocTable.id, DocTable.parent_table_id, DocTable.xml_path).where(DocTable.extraction_id == extraction_id)
    )
    return {row.id: PlaceTable(row.id, row.parent_table_id, row.xml_path) for row in rows}


async def _load_line_place_inputs(
    session: AsyncSession, document_id: int, seqs: set[int]
) -> tuple[dict[int, LineBlock], dict[int, PlaceTable]]:
    """줄 자리 셈의 재료 — 그 문서 마지막 추출에서 줄들이 난 블록과 표(tobe_places.find_line_place)."""
    if not seqs:
        return {}, {}
    extraction_id = await _load_latest_extraction_id(session, document_id)
    blocks = {
        row.seq: LineBlock(row.seq, row.xml_path, row.table_id)
        for row in await session.execute(
            select(Block.seq, Block.xml_path, Block.table_id).where(Block.extraction_id == extraction_id, Block.seq.in_(seqs))
        )
    }
    tables = await _load_place_tables(session, extraction_id) if any(block.table_id is not None for block in blocks.values()) else {}
    return blocks, tables


@dataclass(frozen=True)
class _SearchLine:
    id: int
    node_id: int
    lang: str
    text: str
    order_index: int


async def list_bundle_tobe_lines(session: AsyncSession, bundle: Bundle) -> TobeSearchLinesOut:
    """묶음 To-be 나무의 보이는 마디마다 그 글의 줄(사용자 요청 2026-12-06 — To-be 찾기가 줄 글까지 본다). 마디마다의 글은
    load_node_lines와 같은 규칙이다: build_section_text(아래 줄 마디까지, 다른 섹션은 빼고) · 출력 언어, 없으면 다른 언어. 숨긴 마디는
    select_live_nodes가 거른다. 질의는 문서 · 마디 · 줄 셋이고 경계 · 새 섹션 판정 · 아이콘 이름은 싣지 않는다(찾기는 글만 본다)."""
    document_ids = list(await session.scalars(
        select(Document.id)
        .where(Document.bundle_id == bundle.id, Document.side == TOBE_SIDE, Document.status == "ready")
        .order_by(Document.id)
    ))
    if not document_ids:
        return TobeSearchLinesOut(lines=[])
    refs: dict[int, _NodeRef] = {}
    below: dict[int | None, list[_NodeRef]] = {}
    shown: list[_NodeRef] = []
    for node_id, parent_id, is_section, level, order_index, path in await session.execute(
        select_live_nodes(TobeNode.id, TobeNode.parent_id, TobeNode.is_section, TobeNode.level, TobeNode.order_index, TobeNode.path)
        .where(TobeNode.document_id.in_(document_ids))
        .order_by(TobeNode.document_id, TobeNode.order_index)
    ):
        refs[node_id] = _NodeRef(node_id, is_section, parent_id, level, order_index, path)
        below.setdefault(parent_id, []).append(refs[node_id])
        if level != LEVEL_LINE:
            shown.append(refs[node_id])
    lines_by_node: dict[int, list[_SearchLine]] = {}
    title_lines = await load_title_line_ids(session, document_ids)
    for line_id, node_id, lang, text, order_index in await session.execute(
        select(TobeLine.id, TobeLine.node_id, TobeLine.lang, TobeLine.text, TobeLine.order_index)
        .join(TobeNode, TobeNode.id == TobeLine.node_id)
        .where(TobeNode.document_id.in_(document_ids), TobeNode.retired_edit_id.is_(None))
    ):
        if line_id not in title_lines:  # 제목 줄은 마디 제목으로 찾힌다
            lines_by_node.setdefault(node_id, []).append(_SearchLine(line_id, node_id, lang, text, order_index))
    output_lang, other = bundle.output_lang, _OTHER_LANG[bundle.output_lang]

    def get_children(ref: _NodeRef) -> list[_NodeRef]:
        return below.get(ref.id, [])

    def get_lines(ref: _NodeRef) -> list[_SearchLine]:
        return lines_by_node.get(ref.id, [])

    out: list[TobeSearchLineOut] = []
    for ref in shown:
        lines = build_section_text(ref, output_lang, get_children, get_lines) or build_section_text(ref, other, get_children, get_lines)
        out.extend(
            TobeSearchLineOut(node_id=ref.id, line_id=line.id, text=line.text, order=line.order_index) for line in lines if line.text
        )
    return TobeSearchLinesOut(lines=out)


async def load_tobe_places(session: AsyncSession, document: Document, bundle: Bundle) -> TobePlacesOut:
    """To-be 문서의 마디마다 원본 자리와 자동 번호(U7 · 제품 명세 §2.3 U-g) — 읽을 때 셈하고 저장하지 않는다(tobe_places).
    질의는 마디 · 줄 · 마지막 추출의 블록 셋이다. 블록 글은 머리 블록 · 번호를 찾는 데만 쓰고 응답에 싣지 않는다."""
    nodes = [
        PlaceNode(
            row.id, row.parent_id, row.is_section, row.level, read_place_titles({"ko": row.title_ko, "en": row.title_en}, row.label),
            (("ko", row.title_ko or ""), ("en", row.title_en or "")),
        )
        for row in await session.execute(
            select_live_nodes(
                TobeNode.id, TobeNode.parent_id, TobeNode.is_section, TobeNode.level, TobeNode.title_ko, TobeNode.title_en,
                TobeNode.label,
            )
            .where(TobeNode.document_id == document.id)
            .order_by(TobeNode.order_index)
        )
    ]
    if not nodes:
        return TobePlacesOut(document_id=document.id, places=[], numbers=[], line_paths=[])
    line_rows = list(await session.execute(
        select(TobeLine.node_id, TobeLine.lang, TobeLine.order_index, TobeLine.block_seq, TobeLine.kind)
        .join(TobeNode, TobeNode.id == TobeLine.node_id)
        .where(TobeNode.document_id == document.id)
    ))
    lines = [PlaceLine(row.node_id, row.lang, row.order_index, row.block_seq) for row in line_rows]
    extraction_id = await _load_latest_extraction_id(session, document.id)
    block_rows = list(await session.execute(
        select(Block.seq, Block.part, Block.text, Block.xml_path, Block.signals, Block.table_id).where(Block.extraction_id == extraction_id)
    ))
    blocks = [PlaceBlock(row.seq, row.part, row.text, row.xml_path, row.signals) for row in block_rows]
    found = build_node_places(nodes, lines, blocks, bundle.output_lang)
    # 그림 · 표 줄의 자리 — 펼친 글(load_node_lines)의 place와 같은 셈, 원본 그리개가 그릴 때 함께 심는다(누를 때 다시 그리지 않게)
    line_blocks = {row.seq: LineBlock(row.seq, row.xml_path, row.table_id) for row in block_rows}
    tables = await _load_place_tables(session, extraction_id) if any(row.table_id is not None for row in block_rows) else {}
    frame_tables = has_frame_tables(node.level for node in nodes)
    line_paths: dict[str, None] = {}
    for row in sorted(line_rows, key=lambda one: one.order_index):
        place = find_line_place(row.kind, line_blocks.get(row.block_seq), tables, frame_tables=frame_tables)
        if place is not None:
            line_paths.setdefault(place[1])
    return TobePlacesOut(
        document_id=document.id,
        places=[TobePlaceOut(node_id=node.id, xml_paths=found[node.id]) for node in nodes if node.id in found],
        numbers=[TobeNumberOut(xml_path=path, number=number) for path, number in read_block_numbers(blocks)],
        line_paths=list(line_paths),
    )


@dataclass(frozen=True)
class _NodeRef:
    id: int
    is_section: bool
    parent_id: int | None
    level: str
    order_index: int
    path: str


# --- 마디 경로의 접근 ---


@dataclass(frozen=True)
class TobeNodeContext:
    node: TobeNode
    bundle: Bundle
    login_id: str


def require_tobe_node_role(*roles: str) -> Callable[..., Awaitable[TobeNodeContext]]:
    """경로 변수 node_id의 마디가 든 묶음에서 역할을 본다 — 계정 활성(403) → 마디 · 구성원(404 tobe_node_not_found) → 역할(403).
    구성원이 아니면 있는 마디도 없는 마디와 같은 404다."""
    ensure_known_roles(roles)

    async def check_tobe_node_role(
        node_id: TobeNodeIdPath,
        login_id: str = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ) -> TobeNodeContext:
        await ensure_active_account(session, login_id)
        node = await session.get(TobeNode, node_id)
        if node is not None and node.retired_edit_id is not None:
            node = None  # 앞 섹션에 합쳐 숨긴 마디 — 없는 마디와 같다(화면이 나무를 다시 읽는다)
        document = await session.get(Document, node.document_id) if node is not None else None
        if node is None or document is None:
            raise_rule(404, "tobe_node_not_found")
        ctx = await resolve_bundle_role(session, document.bundle_id, login_id, roles, not_found_code="tobe_node_not_found")
        return TobeNodeContext(node=node, bundle=ctx.bundle, login_id=login_id)

    return check_tobe_node_role
