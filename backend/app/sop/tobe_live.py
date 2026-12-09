"""보이는 To-be 마디만 읽는 한 길(G15) — 앞 섹션에 합쳐 숨긴 마디(tobe_nodes.retired_edit_id, 2026-12-06 명세 ③)를 거른다.

마디를 섹션 목록으로 읽는 곳(나무 · 원본 자리 · 추천 색인 · Excel · 아이콘 자리 · 예시 · 매핑 저장 대상 · 바뀌지 않음 · Seed)은 모두
`select_live_nodes`로 시작한다 — `select(TobeNode…)`를 새로 쓰면 `tests/test_invariants.py`가 잡는다. 숨긴 마디까지 읽어야 하는 곳은
구조 고침과 그 되돌리기(`tobe_edit.py`), 다시 읽기(`tobe_reread.py`), 그리고 여기의 가름 함수(매핑 저장 · As-is 손질 되돌리기가 숨긴 마디를 다른 사유로 거절)와
숨긴 마디의 제목을 받는 섹션 글에 줄처럼 넣는 `select_merged_titles`(1차 C4)뿐이다. 숨긴 마디에는 줄 · 아랫마디 · 매핑이 남지 않는다(합칠 때 앞 섹션으로 옮긴다).
"""

from collections.abc import Collection
from typing import Any

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import TOBE_SIDE
from app.sop.models import Document, TobeEdit, TobeLine, TobeNode
from app.sop.tobe_tree import KIND_HEADING, MergedTitle, RetiredTitleNode, TitleAnchorLine, place_merged_titles


def select_live_nodes(*entities: Any) -> Select[Any]:
    """`select(*entities)`에 "숨기지 않은 마디만"을 더한 질의 — 칸 고르기 · 조인 · 거름은 부르는 쪽이 잇는다."""
    return select(*entities).where(TobeNode.retired_edit_id.is_(None))


async def split_unlisted_nodes(session: AsyncSession, node_ids: Collection[int]) -> tuple[set[int], set[int]]:
    """그 마디들 가운데 (지워진 것, 앞 섹션에 합쳐 숨긴 것) — 기록의 매핑을 되살리는 되돌리기(As-is 손질)가 둘을 가른다: 지워진 마디의
    매핑은 마디와 함께 사라졌고(FK CASCADE) 숨긴 마디의 매핑은 합치기가 앞 섹션으로 옮겼다(그대로 되살리면 숨긴 마디로 간다)."""
    if not node_ids:
        return set(), set()
    found = dict((await session.execute(
        select(TobeNode.id, TobeNode.retired_edit_id).where(TobeNode.id.in_(list(node_ids)))
    )).tuples().all())
    return set(node_ids) - set(found), {node_id for node_id, retired in found.items() if retired is not None}


async def find_retired_nodes(session: AsyncSession, bundle_id: int, node_ids: Collection[int]) -> set[int]:
    """이 묶음 To-be 마디들 가운데 앞 섹션에 합쳐 숨긴 것 — 매핑 저장이 "없는 마디"와 "합쳐진 마디"를 다른 사유로 거절하려고 읽는다.
    묶음으로 거른다: 다른 묶음의 마디 id를 넣어 숨김 여부를 캐 보지 못하게(존재 여부가 새지 않게)."""
    if not node_ids:
        return set()
    return set(await session.scalars(
        select(TobeNode.id)
        .join(Document, Document.id == TobeNode.document_id)
        .where(
            TobeNode.id.in_(list(node_ids)), TobeNode.retired_edit_id.is_not(None),
            Document.bundle_id == bundle_id, Document.side == TOBE_SIDE,
        )
    ))


async def select_merged_titles(session: AsyncSession, document_ids: Collection[int]) -> dict[int, list[MergedTitle]]:
    """그 문서들의 합친(숨긴) 마디 제목 → {받는 산 마디 id: [MergedTitle]}(1차 C4) — 읽을 때 받는 섹션 글에 줄처럼 넣는다(저장은 그대로).

    숨긴 마디의 제목을 읽는 길은 이 함수 하나다(`test_invariants.test_merged_node_titles_have_one_read_path`) — 바뀌지 않음 · 추천 점수 글 ·
    Batch 같은 글 · 화면 줄 · 예시가 이 값을 `tobe_tree.build_section_text(merged_titles=…)` · `merge_title_lines`로 받는다. 자리 규칙은
    순수 `tobe_tree.place_merged_titles`. 숨긴 마디가 없는 문서는 질의 하나로 끝나고, 있는 문서만 줄(자리 재료 — 글 없이)을 읽고 옮긴 heading
    줄의 글만 더 읽는다(질의는 셋까지).
    """
    if not document_ids:
        return {}
    retired_by_document: dict[int, list[RetiredTitleNode]] = {}
    for row in await session.execute(
        select(
            TobeNode.id, TobeNode.document_id, TobeNode.level, TobeNode.order_index, TobeNode.title_ko, TobeNode.title_en,
            TobeEdit.payload,
        )
        .join(TobeEdit, TobeEdit.id == TobeNode.retired_edit_id)  # 기록 없는 숨김(생기지 않아야 한다)은 건너뛴다
        # 섹션 합치기만 — 묶음 닫기(drop_group, G2)도 마디를 숨기고 into_node_id를 남기지만 줄 마디라 제목이 없다(옛 업로드의 WI 줄 마디
        # 제목은 행 글이라 끼우면 글이 두 번 든다)
        .where(
            TobeNode.document_id.in_(list(document_ids)), TobeNode.retired_edit_id.is_not(None), TobeEdit.op == "demote",
        )
    ):
        payload = row.payload or {}
        into = payload.get("into_node_id")
        if into is None:
            continue
        retired_by_document.setdefault(row.document_id, []).append(RetiredTitleNode(
            id=row.id, level=row.level, order_index=row.order_index, title_ko=row.title_ko or "", title_en=row.title_en or "",
            into_node_id=into, moved_line_ids=tuple(item["id"] for item in payload.get("lines", ())),
        ))
    if not retired_by_document:
        return {}
    # 자리 재료는 글 없이 — 글은 제목 줄 판정(is_title_line)에 드는 옮긴 heading 줄만 따로 읽는다(질의는 늘 셋까지)
    rows = list(await session.execute(
        select(
            TobeNode.document_id, TobeLine.id, TobeLine.node_id, TobeNode.order_index.label("node_order"), TobeLine.lang, TobeLine.kind,
            TobeLine.order_index,
        )
        .join(TobeNode, TobeNode.id == TobeLine.node_id)
        .where(TobeNode.document_id.in_(list(retired_by_document)))
    ))
    kinds = {row.id: row.kind for row in rows}
    heading_ids = [
        line_id
        for retired in retired_by_document.values() for node in retired for line_id in node.moved_line_ids
        if kinds.get(line_id) == KIND_HEADING
    ]
    texts = dict((await session.execute(
        select(TobeLine.id, TobeLine.text).where(TobeLine.id.in_(heading_ids))
    )).tuples().all()) if heading_ids else {}
    lines_by_document: dict[int, list[TitleAnchorLine]] = {}
    for row in rows:
        lines_by_document.setdefault(row.document_id, []).append(TitleAnchorLine(
            id=row.id, node_id=row.node_id, node_order=row.node_order, lang=row.lang, kind=row.kind, order_index=row.order_index,
            text=texts.get(row.id, ""),
        ))
    found: dict[int, list[MergedTitle]] = {}
    for document_id, retired in retired_by_document.items():
        for into, titles in place_merged_titles(retired, lines_by_document.get(document_id, ())).items():
            found.setdefault(into, []).extend(titles)
    return found
