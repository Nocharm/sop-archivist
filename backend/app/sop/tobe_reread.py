"""To-be 다시 읽기(1차 B4) — 원본을 다시 올리지 않고 저장된 추출로 섹션 나무를 다시 짓는다. 고친 읽기 규칙(B1 · B2 · T2 …)을 이미 올린
문서에 맞추는 길이다(설계 메모 docs/superpowers/specs/2026-12-10-tobe-reread-design.md).

계획은 `tobe_reread_rules.plan_reread` 하나가 셈하고, 미리 보기(apply false)는 그 값만 내며, 쓰기는 묶음 쓰기 꼴(K1)이다: 잠금 → revision
대조 → 남는 마디 고쳐 쓰기(id 그대로) · 새 마디 넣기 → 새 줄 넣기 → 옛 줄 지우기 → 매핑 옮기기 · 합치기 · 지우기 → 사라진 마디 지우기 →
구조 고침 지우기 → 나무 경고 갈기 → revision + 1 → 기록 `document.tobe_reread` → 매핑 예시 새로 고침. 숨긴 마디까지 읽어야 해서
`select(TobeNode)`를 직접 쓴다(tobe_edit과 같은 예외 — test_invariants). 커밋은 라우터가 한다.
"""

import asyncio
import logging
from collections.abc import Sequence

from pydantic import BaseModel
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.sop.constants import TOBE_SIDE
from app.sop.documents import DocumentContext
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.examples import refresh_examples
from app.sop.extract.types import ExtractedBlock, ExtractedImage, ExtractedTable, ExtractResult
from app.sop.mapping_rules import SourceKey
from app.sop.mappings import list_affected_groups
from app.sop.membership import lock_bundle
from app.sop.models import Block, DocImage, DocTable, Extraction, Mapping, TobeEdit, TobeLine, TobeNode
from app.sop.tobe_reread_rules import (
    DemoteRestore,
    MappingRef,
    OldLine,
    OldNode,
    PreviewRow,
    RereadPlan,
    RowSide,
    plan_reread,
)
from app.sop.tobe_tree import TREE_WARNING_KINDS, TreeDraft, build_tobe_tree

logger = logging.getLogger(__name__)

EVENT_TOBE_REREAD = "document.tobe_reread"
MIN_REREAD_EXTRACTOR = 11  # 추출기 11부터 블록 · 표 · 그림이 같다(extract/types.py) — 그 전 추출은 신호가 없어 다시 올려야 한다
READY_STATUS = "ready"


class RereadCountsOut(BaseModel):
    sections_before: int
    sections_after: int
    mappings_kept: int
    mappings_moved: int
    mappings_merged: int
    mappings_removed: int
    edits_removed: int


class RereadBeforeOut(BaseModel):
    path: str
    label: str
    title: str
    mappings: int  # 지금 그 마디로 간 매핑 수
    moved_out: int  # 옮겨 나가는 수(합침 포함)


class RereadAfterOut(BaseModel):
    path: str
    label: str
    title: str
    mappings: int  # 다시 읽은 뒤의 수(옮겨 온 것 포함)
    moved_in: int


class RereadRowOut(BaseModel):
    change: str  # added | removed | changed
    before: RereadBeforeOut | None
    after: RereadAfterOut | None


class RereadResult(BaseModel):
    """미리 보기 · 쓰기 결과 — 문서 줄(document)은 라우터가 쓴 뒤 붙인다."""

    changed: bool
    applied: bool
    counts: RereadCountsOut
    rows: list[RereadRowOut]
    more_rows: int


def _to_before(side: RowSide | None) -> RereadBeforeOut | None:
    if side is None:
        return None
    return RereadBeforeOut(path=side.path, label=side.label, title=side.title, mappings=side.mappings, moved_out=side.moved)


def _to_after(side: RowSide | None) -> RereadAfterOut | None:
    if side is None:
        return None
    return RereadAfterOut(path=side.path, label=side.label, title=side.title, mappings=side.mappings, moved_in=side.moved)


def _to_row(row: PreviewRow) -> RereadRowOut:
    return RereadRowOut(change=row.change, before=_to_before(row.before), after=_to_after(row.after))


# --- 저장된 추출 ---


async def load_extract_result(session: AsyncSession, document_id: int) -> tuple[ExtractResult, str]:
    """마지막 추출을 업로드가 나무를 지을 때 받은 `ExtractResult`로 되살린다(블록의 모든 칸 · 표 · 그림 파일) — 추출기 버전과 함께.
    추출기 경고는 나무 짓기가 읽지 않아 비운다. 추출이 없으면 409 document_not_tobe(Ready 문서는 늘 추출이 있다)."""
    extraction = (await session.execute(
        select(Extraction.id, Extraction.extractor_version)
        .where(Extraction.document_id == document_id).order_by(Extraction.id.desc()).limit(1)
    )).first()
    if extraction is None:
        raise_rule(409, "document_not_tobe")
    extraction_id, version = extraction
    table_rows = list(await session.execute(
        select(DocTable.id, DocTable.table_index, DocTable.parent_table_id, DocTable.part, DocTable.xml_path,
               DocTable.n_rows, DocTable.n_cols, DocTable.signals)
        .where(DocTable.extraction_id == extraction_id)
    ))
    index_of = {row.id: row.table_index for row in table_rows}
    tables = tuple(sorted(
        (
            ExtractedTable(
                index=row.table_index, parent_index=index_of.get(row.parent_table_id) if row.parent_table_id else None,
                part=row.part, xml_path=row.xml_path, n_rows=row.n_rows, n_cols=row.n_cols, signals=row.signals or {},
            )
            for row in table_rows
        ),
        key=lambda table: table.index,
    ))
    blocks = tuple(
        ExtractedBlock(
            seq=row.seq, part=row.part, kind=row.kind, text=row.text, xml_path=row.xml_path, page=row.page,
            page_basis=row.page_basis, section_label=row.section_label, heading_level=row.heading_level,
            table_index=index_of.get(row.table_id) if row.table_id is not None else None, row_index=row.row_index,
            col_index=row.col_index, grid_span=row.grid_span, row_span=row.row_span, image_part=row.image_part,
            flags=tuple(row.flags or ()), signals=row.signals or {},
        )
        for row in await session.execute(
            select(Block.seq, Block.part, Block.kind, Block.text, Block.xml_path, Block.page, Block.page_basis,
                   Block.section_label, Block.heading_level, Block.table_id, Block.row_index, Block.col_index,
                   Block.grid_span, Block.row_span, Block.image_part, Block.flags, Block.signals)
            .where(Block.extraction_id == extraction_id).order_by(Block.seq)
        )
    )
    images: dict[str, ExtractedImage] = {}
    for part, md5, content_type in await session.execute(
        select(DocImage.image_part, DocImage.md5, DocImage.content_type)
        .where(DocImage.document_id == document_id).order_by(DocImage.id)
    ):
        images.setdefault(part, ExtractedImage(part=part, md5=md5, content_type=content_type))
    return ExtractResult(blocks=blocks, tables=tables, warnings=(), images=tuple(images.values())), version


def _is_old_extractor(version: str) -> bool:
    try:
        return int(version) < MIN_REREAD_EXTRACTOR
    except ValueError:
        return True


# --- 계획 ---


async def _load_restores(session: AsyncSession, document_id: int) -> tuple[int, list[DemoteRestore]]:
    """그 문서의 구조 고침 수와, 합치기 · 묶음 닫기 고침이 앞 섹션(앞 묶음)으로 옮긴 매핑(mode moved — same은 받은 곳 행이 남아 돌릴 것이
    없다). 두 고침은 기록 꼴이 같다(tobe_edit._apply_demote · _apply_drop_group)."""
    edits = list(await session.execute(
        select(TobeEdit.id, TobeEdit.op, TobeEdit.payload).where(TobeEdit.document_id == document_id)
    ))
    restores = [
        DemoteRestore(edit_id=edit_id, source_kind=item["source_kind"], source_id=item["source_id"],
                      from_node_id=item["from_node_id"], into_node_id=item["to_node_id"])
        for edit_id, op, payload in edits if op in ("demote", "drop_group")
        for item in (payload or {}).get("moved_mappings", ()) if item.get("mode") == "moved"
    ]
    return len(edits), restores


async def _load_old(
    session: AsyncSession, document_id: int, bundle_id: int
) -> tuple[list[TobeNode], list[OldLine], list[MappingRef], int]:
    """지금 마디(숨긴 것까지) · 줄 · 그 마디로 간 매핑 · 줄 id 최댓값."""
    nodes = list(await session.scalars(
        select(TobeNode).where(TobeNode.document_id == document_id).order_by(TobeNode.order_index, TobeNode.id)
    ))
    node_ids = [node.id for node in nodes]
    lines = [
        OldLine(node_id=row.node_id, lang=row.lang, kind=row.kind, text=row.text, order_index=row.order_index,
                block_seq=row.block_seq, icon_tokens=tuple(row.icon_tokens or ()))
        for row in await session.execute(
            select(TobeLine.node_id, TobeLine.lang, TobeLine.kind, TobeLine.text, TobeLine.order_index, TobeLine.block_seq,
                   TobeLine.icon_tokens)
            .join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id == document_id).order_by(TobeLine.order_index, TobeLine.id)
        )
    ]
    max_line_id = await session.scalar(
        select(func.max(TobeLine.id)).join(TobeNode, TobeNode.id == TobeLine.node_id).where(TobeNode.document_id == document_id)
    )
    mappings = [
        MappingRef(id=row.id, source_kind=row.source_kind, source_id=row.source_id, target_node_id=row.target_node_id,
                   position=row.position)
        for row in await session.execute(
            select(Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_node_id, Mapping.position)
            .where(Mapping.bundle_id == bundle_id, Mapping.target_node_id.in_(node_ids))
        )
    ] if node_ids else []
    return nodes, lines, mappings, max_line_id or 0


def _to_old_node(node: TobeNode) -> OldNode:
    return OldNode(
        id=node.id, path=node.path, parent_id=node.parent_id, level=node.level, label=node.label,
        number_parts=tuple(node.number_parts or ()), title_ko=node.title_ko, title_en=node.title_en,
        order_index=node.order_index, is_section=node.is_section, retired=node.retired_edit_id is not None,
    )


# --- 쓰기 ---


async def _write_nodes(session: AsyncSession, document_id: int, nodes: Sequence[TobeNode], draft: TreeDraft,
                       plan: RereadPlan) -> dict[str, int]:
    """남는 마디는 고쳐 쓰고(id 그대로, 숨김 풀림) 새 경로는 넣는다. 경로 → 마디 id."""
    by_id = {node.id: node for node in nodes}
    id_by_path = dict(plan.kept)
    for draft_node in draft.nodes:
        old_id = plan.kept.get(draft_node.path)
        if old_id is None:
            continue
        node = by_id[old_id]
        node.level, node.label, node.number_parts = draft_node.level, draft_node.label, list(draft_node.number_parts)
        node.title_ko, node.title_en = draft_node.title_ko, draft_node.title_en
        node.order_index, node.is_section, node.retired_edit_id = draft_node.order_index, draft_node.is_section, None
    added = [node for node in draft.nodes if node.path not in plan.kept]
    if added:
        ids = await session.scalars(
            insert(TobeNode).returning(TobeNode.id, sort_by_parameter_order=True),
            [
                {
                    "document_id": document_id, "path": node.path, "level": node.level, "label": node.label,
                    "number_parts": list(node.number_parts), "title_ko": node.title_ko, "title_en": node.title_en,
                    "order_index": node.order_index, "is_section": node.is_section,
                }
                for node in added
            ],
        )
        id_by_path.update(zip((node.path for node in added), ids, strict=True))
    await session.flush()
    await session.execute(
        update(TobeNode),
        [
            {"id": id_by_path[node.path], "parent_id": id_by_path[node.parent_path] if node.parent_path is not None else None}
            for node in draft.nodes
        ],
    )
    return id_by_path


async def _write_lines(session: AsyncSession, document_id: int, draft: TreeDraft, id_by_path: dict[str, int],
                       old_max_line_id: int) -> None:
    """새 줄을 먼저 넣고 옛 줄을 지운다 — sqlite는 끝 id를 다시 쓰므로 이 차례여야 줄 id 최댓값이 반드시 커진다(추천 색인 해시의 재료)."""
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
    if old_max_line_id:
        document_nodes = select(TobeNode.id).where(TobeNode.document_id == document_id).scalar_subquery()
        await session.execute(
            delete(TobeLine).where(TobeLine.node_id.in_(document_nodes), TobeLine.id <= old_max_line_id)
            .execution_options(synchronize_session=False)
        )


async def _write_mappings(
    session: AsyncSession, bundle_id: int, plan: RereadPlan, id_by_path: dict[str, int], actor: str
) -> list[dict[str, object]]:
    """사라지는 마디의 매핑을 옮기고(합칠 것 · 옮길 곳 없는 것은 지움), 건드린 As-is 대상의 position을 0부터 다시 매긴다. 기록의 moved."""
    ids = [move.mapping_id for move in plan.moves] + [row.id for row in plan.removed_mappings]
    if not ids:
        return []
    rows = {row.id: row for row in await session.scalars(select(Mapping).where(Mapping.id.in_(ids)))}
    moved: list[dict[str, object]] = []
    stamp = now()
    for move in plan.moves:
        row = rows[move.mapping_id]
        to_id = id_by_path[move.to_path]
        moved.append({
            "mapping_id": move.mapping_id, "source_kind": move.source_kind, "source_id": move.source_id,
            "from_node_id": move.from_node_id, "to_node_id": to_id, "mode": move.mode,
        })
        if move.mode == "same":
            await session.delete(row)
        else:
            row.target_node_id, row.updated_by, row.updated_at = to_id, actor, stamp
    for removed in plan.removed_mappings:
        await session.delete(rows[removed.id])
    await session.flush()
    keys = {(move.source_kind, move.source_id) for move in plan.moves} | {
        (row.source_kind, row.source_id) for row in plan.removed_mappings
    }
    for source_kind, source_id in keys:
        remaining = list(await session.scalars(
            select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.source_kind == source_kind, Mapping.source_id == source_id)
            .order_by(Mapping.position, Mapping.id)
        ))
        for position, row in enumerate(remaining):
            row.position = position
    return moved


async def reread_tobe(
    session: AsyncSession, ctx: DocumentContext, *, revision: int, apply: bool, actor: str
) -> RereadResult:
    """미리 보기(apply false — 아무것도 쓰지 않는다) 또는 쓰기. 읽은 To-be가 아니면 409 document_not_tobe, 추출기 11 전 추출이면
    409 reread_old_extraction. 바뀐 것이 없으면 쓰지 않는다(revision · 기록 그대로)."""
    bundle, document = ctx.bundle, ctx.document
    if apply:
        await lock_bundle(session, bundle)
        check_revision("bundle", bundle.id, revision, bundle.revision)
    if document.side != TOBE_SIDE or document.status != READY_STATUS:
        raise_rule(409, "document_not_tobe")
    result, version = await load_extract_result(session, document.id)
    if _is_old_extractor(version):
        raise_rule(409, "reread_old_extraction", extractor_version=version)
    draft = await asyncio.to_thread(build_tobe_tree, result, document.lang_layout)
    nodes, lines, mappings, max_line_id = await _load_old(session, document.id, bundle.id)
    edits, restores = await _load_restores(session, document.id)
    tree_warnings = [item for item in document.warnings if item.get("kind") in TREE_WARNING_KINDS]
    old_nodes = [_to_old_node(node) for node in nodes]
    plan = plan_reread(
        old_nodes, lines, mappings, draft,
        output_lang=bundle.output_lang, old_warnings=tree_warnings, edits=edits, restores=restores,
    )
    out = RereadResult(
        changed=plan.changed, applied=False, counts=RereadCountsOut(**vars(plan.counts)),
        rows=[_to_row(row) for row in plan.rows], more_rows=plan.more_rows,
    )
    if not apply or not plan.changed:
        return out
    draft = plan.draft  # 사람이 연 묶음을 다시 놓은 나무
    touched_before: set[SourceKey] = {(row.source_kind, row.source_id) for row in mappings}
    id_by_path = await _write_nodes(session, document.id, nodes, draft, plan)
    await _write_lines(session, document.id, draft, id_by_path, max_line_id)
    moved = await _write_mappings(session, bundle.id, plan, id_by_path, actor)
    if plan.removed_node_ids:
        await session.execute(
            delete(TobeNode).where(TobeNode.id.in_(list(plan.removed_node_ids))).execution_options(synchronize_session=False)
        )
    # 구조 고침 기록은 옛 마디 · 줄을 가리킨다 — 남기면 문서의 마지막 고침 id · 되돌리기가 없는 줄을 찾는다(side_question과 같은 까닭)
    await session.execute(delete(TobeEdit).where(TobeEdit.document_id == document.id))
    others = [item for item in document.warnings if item.get("kind") not in TREE_WARNING_KINDS]
    document.warnings = [*others, *(dict(warning) for warning in draft.warnings)]
    bundle.revision += 1
    payload: dict[str, object] = {
        "document_id": document.id, "nodes_before": sum(1 for node in old_nodes if not node.retired),
        "nodes_after": len(draft.nodes), "edits_removed": edits, "moved": moved, "removed": len(plan.removed_mappings),
    }
    removed_sources = sorted({(row.source_kind, row.source_id) for row in plan.removed_mappings})
    if removed_sources:  # 보낸 곳이 사라진 대상 — Target removed(D25)의 재료, 문서 지우기 기록과 같은 꼴
        payload["removed_sources"] = [list(key) for key in removed_sources]
        payload["document_name"] = document.doc_no or document.title or document.file_name
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_TOBE_REREAD, payload=payload)
    await session.flush()
    removed = set(plan.removed_node_ids)
    for node in nodes:  # 문으로 지운 마디 객체를 세션에서 뗀다 — 남겨 두면 뒤 flush가 없는 행을 고치려 든다
        if node.id in removed:
            session.expunge(node)
    if touched_before:
        await refresh_examples(session, bundle.id, await list_affected_groups(session, touched_before))
    logger.info(
        "tobe reread: document=%d nodes=%d->%d moved=%d removed=%d edits=%d",
        document.id, payload["nodes_before"], len(draft.nodes), len(moved), len(plan.removed_mappings), edits,
    )
    return out.model_copy(update={"applied": True})
