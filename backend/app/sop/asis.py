"""As-is 줄 · 번호 묶음 서비스 — 업로드가 만든 줄 · 묶음 · 표 읽기 쓰기, 묶음 다시 맞추기(rebuild_groups), 묶음의 As-is 읽기(/asis),
문서 줄의 수(counts). 판정은 asis_groups(열쇠 · 보이는 언어)와 asis_lines(줄 만들기)에 있고 여기는 읽고 쓰기만 한다. 커밋은 부르는 쪽.
"""

from collections.abc import Mapping, Sequence
from typing import Any

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.asis_groups import UNSHOWN_KINDS, GroupPlan, is_content_line, pick_visible_lines, plan_groups
from app.sop.asis_lines import AsisBuild
from app.sop.constants import ASIS_SIDE, SOURCE_GROUP
from app.sop.icon_dictionary import load_icon_names
from app.sop.icon_rules import name_tokens
from app.sop.mappings import delete_source_mappings
from app.sop.models import AsisGroup, AsisLine, AsisTable, Bundle, Document
from app.sop.numbering import get_content_start

READY_STATUS = "ready"
MAX_HEADING_CHARS = 200  # 묶음 제목 글(heading_text) 길이 — 화면 한 줄 머리


async def write_asis_build(session: AsyncSession, document_id: int, build: AsisBuild, output_lang: str) -> None:
    """막 올린 As-is 문서의 표 읽기 · 묶음 · 줄을 묶음 INSERT로 쓴다 — 7,000줄 문서도 행 단위 flush 없이."""
    if build.tables:
        await session.execute(insert(AsisTable), [
            {
                "document_id": document_id, "table_index": table.table_index, "parent_index": table.parent_index,
                "depth": table.depth, "n_rows": table.n_rows, "n_cols": table.n_cols, "read_as": table.read_as,
                "read_as_auto": table.read_as,
            }
            for table in build.tables
        ])
    if not build.lines:
        return
    plans = plan_groups(build.lines, output_lang)
    group_ids = await _insert_groups(session, document_id, plans)
    group_of = {index: group_id for plan, group_id in zip(plans, group_ids, strict=True) for index in plan.line_indices}
    line_ids = list(await session.scalars(
        insert(AsisLine).returning(AsisLine.id, sort_by_parameter_order=True),
        [
            {
                "document_id": document_id, "order_index": order_index, "part": line.part, "kind": line.kind,
                "lang": line.lang,
                "text": line.text, "number": line.number, "number_hidden_len": line.number_hidden_len,
                "number_source": line.number_source, "group_id": group_of.get(order_index), "is_noise": line.is_noise,
                "noise_kind": line.noise_kind, "is_ref": line.is_ref, "block_seq": line.block_seq,
                "xml_path": line.xml_path, "table_index": line.table_index, "row_index": line.row_index,
                "col_index": line.col_index, "icon_tokens": line.icon_tokens, "spans": line.spans, "opener": line.opener,
            }
            for order_index, line in enumerate(build.lines)
        ],
    ))
    headings = [
        {"id": group_id, "heading_line_id": line_ids[plan.heading_index]}
        for plan, group_id in zip(plans, group_ids, strict=True)
        if plan.heading_index is not None
    ]
    if headings:
        await session.execute(update(AsisGroup), headings)


async def _insert_groups(session: AsyncSession, document_id: int, plans: Sequence[GroupPlan]) -> list[int]:
    if not plans:
        return []
    return list(await session.scalars(
        insert(AsisGroup).returning(AsisGroup.id, sort_by_parameter_order=True),
        [
            {"document_id": document_id, "key": plan.key, "order_index": plan.order_index,
             "n_content_lines": plan.n_content_lines}
            for plan in plans
        ],
    ))


async def rebuild_groups(session: AsyncSession, document_id: int) -> None:
    """줄에서 묶음을 다시 셈해 asis_groups를 맞춘다(N3-R4) — 같은 (문서, 열쇠)의 묶음은 id를 그대로 두고, 없어진 열쇠의 묶음은
    지우고, 새 열쇠는 더한다. 줄의 group_id는 바뀐 줄만 고친다. 줄을 손질한 쓰기(N16)가 같은 트랜잭션에서 부른다."""
    output_lang = await session.scalar(
        select(Bundle.output_lang).join(Document, Document.bundle_id == Bundle.id).where(Document.id == document_id)
    )
    if output_lang is None:
        return
    lines = list(await session.scalars(
        select(AsisLine).where(AsisLine.document_id == document_id).order_by(AsisLine.order_index, AsisLine.id)
    ))
    plans = plan_groups(lines, output_lang)
    existing = {
        group.key: group
        for group in await session.scalars(select(AsisGroup).where(AsisGroup.document_id == document_id))
    }
    wanted = {plan.key for plan in plans}
    stale = [group.id for key, group in existing.items() if key not in wanted]
    if stale:
        # 묶음을 가리키는 매핑은 FK가 아니라 DB가 따라 지우지 않는다 — 사라지는 묶음의 매핑을 먼저 지운다
        await delete_source_mappings(session, SOURCE_GROUP, stale)
        await session.execute(delete(AsisGroup).where(AsisGroup.id.in_(stale)))
    new_plans = [plan for plan in plans if plan.key not in existing]
    new_ids = dict(zip((plan.key for plan in new_plans), await _insert_groups(session, document_id, new_plans), strict=True))
    id_of = {plan.key: existing[plan.key].id if plan.key in existing else new_ids[plan.key] for plan in plans}
    if plans:
        await session.execute(update(AsisGroup), [
            {
                "id": id_of[plan.key], "order_index": plan.order_index, "n_content_lines": plan.n_content_lines,
                "heading_line_id": lines[plan.heading_index].id if plan.heading_index is not None else None,
            }
            for plan in plans
        ])
    target: list[int | None] = [None] * len(lines)
    for plan in plans:
        for index in plan.line_indices:
            target[index] = id_of[plan.key]
    changed = [
        {"id": line.id, "group_id": group_id}
        for line, group_id in zip(lines, target, strict=True)
        if line.group_id != group_id
    ]
    if changed:
        await session.execute(update(AsisLine), changed)


async def count_asis(session: AsyncSession, documents: Sequence[Document]) -> dict[int, dict[str, int]]:
    """문서 줄의 수(N2-R7 counts) — 읽은 As-is 문서마다 {lines: 묶음 출력 언어로 보이는 내용 줄 수, groups: 묶음 수}.
    To-be와 읽지 못한 문서는 싣지 않는다(다른 모듈이 채우거나 null)."""
    ids = [document.id for document in documents if document.side == ASIS_SIDE and document.status == READY_STATUS]
    if not ids:
        return {}
    rows = await session.execute(
        select(AsisGroup.document_id, func.count(AsisGroup.id), func.coalesce(func.sum(AsisGroup.n_content_lines), 0))
        .where(AsisGroup.document_id.in_(ids))
        .group_by(AsisGroup.document_id)
    )
    counts = {document_id: {"lines": 0, "groups": 0} for document_id in ids}
    for document_id, groups, lines in rows:
        counts[document_id] = {"lines": int(lines), "groups": int(groups)}
    return counts


async def load_bundle_asis(session: AsyncSession, bundle: Bundle, *, with_hidden: bool) -> dict[str, Any]:
    """묶음의 As-is 문서 전부를 한 번에(N3-R6) — 배정 화면 첫 그림이 이 응답 하나로 그려진다(G17).

    줄은 묶음 출력 언어로 보이는 것만(pick_visible_lines), 잡음과 표 자리 줄은 뺀다. with_hidden이면 묶음마다 다른 언어 줄도
    싣고(`hidden: true`), 어느 묶음에도 들지 않는 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주)은 문서의 `ungrouped_lines`에 싣는다. 응답이 크므로 Pydantic 모델을 거치지
    않고 dict로 짓는다 — 꼴은 api-contract.md §As-is.
    """
    documents = list(await session.execute(
        select(Document.id, Document.doc_no, Document.version, Document.title)
        .where(Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(Document.id)
    ))
    document_ids = [row.id for row in documents]
    if not document_ids:
        return {"documents": []}
    names = await load_icon_names(session, bundle.id, bundle.output_lang)  # 토큰 이름(N6-R7) — 묶음 > 사전, 출력 언어
    groups = await session.execute(
        select(AsisGroup.id, AsisGroup.document_id, AsisGroup.key, AsisGroup.n_content_lines)
        .where(AsisGroup.document_id.in_(document_ids))
        .order_by(AsisGroup.document_id, AsisGroup.order_index)
    )
    lines = await session.execute(
        select(
            AsisLine.id, AsisLine.document_id, AsisLine.group_id, AsisLine.part, AsisLine.kind, AsisLine.lang,
            AsisLine.text,
            AsisLine.number, AsisLine.number_hidden_len, AsisLine.icon_tokens, AsisLine.is_noise, AsisLine.noise_kind,
            AsisLine.block_seq, AsisLine.xml_path,
        )
        .where(AsisLine.document_id.in_(document_ids))
        .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
    )
    members: dict[int, list[Any]] = {}
    ungrouped: dict[int, list[Any]] = {}
    for line in lines:
        if line.group_id is not None:
            members.setdefault(line.group_id, []).append(line)
        elif line.kind not in UNSHOWN_KINDS:
            ungrouped.setdefault(line.document_id, []).append(line)
    groups_of: dict[int, list[dict[str, Any]]] = {}
    for group in groups:
        group_lines = members.get(group.id, [])
        visible = pick_visible_lines(group_lines, bundle.output_lang)
        shown = {line.id for line, _ in visible}
        out_lines = [_build_line_out(line, names, fallback=fallback) for line, fallback in visible]
        if with_hidden:
            out_lines = _merge_hidden(group_lines, out_lines, shown, names)
        groups_of.setdefault(group.document_id, []).append({
            "id": group.id, "key": group.key, "heading_text": _build_heading_text(line for line, _ in visible),
            "n_content_lines": group.n_content_lines, "lines": out_lines,
        })
    out = []
    for document in documents:
        item: dict[str, Any] = {
            "id": document.id, "doc_no": document.doc_no, "version": document.version, "title": document.title,
            "groups": groups_of.get(document.id, []),
        }
        if with_hidden:
            item["ungrouped_lines"] = [
                {**_build_line_out(line, names, fallback=False), "hidden": True, "noise_kind": line.noise_kind, "part": line.part}
                for line in ungrouped.get(document.id, [])
            ]
        out.append(item)
    return {"documents": out}


def _build_line_out(line: Any, names: Mapping[str, str], *, fallback: bool) -> dict[str, Any]:
    out = {
        "id": line.id, "kind": line.kind, "lang": line.lang, "text": line.text, "number": line.number,
        "icon_tokens": name_tokens(line.icon_tokens, names) if line.icon_tokens else [], "block_seq": line.block_seq,
        "xml_path": line.xml_path,
    }
    if fallback:
        out["lang_fallback"] = True
    if not is_content_line(line):
        # 그림 · 캡션 · 글 없는 줄 — 화면이 흐리게 보이고 줄 단위 배정 대상으로 고르지 않는다(판정은 여기 한 곳, 내용 줄에는 싣지 않는다)
        out["is_content"] = False
    return out


def _merge_hidden(
    group_lines: Sequence[Any], shown_out: list[dict[str, Any]], shown: set[int], names: Mapping[str, str]
) -> list[dict[str, Any]]:
    """보이는 줄 사이에 숨은 줄(다른 언어 · 표 자리 줄은 빼고)을 문서 차례대로 끼운다."""
    by_id = {item["id"]: item for item in shown_out}
    merged = []
    for line in group_lines:
        if line.id in by_id:
            merged.append(by_id[line.id])
        elif line.kind not in UNSHOWN_KINDS:
            merged.append({**_build_line_out(line, names, fallback=False), "hidden": True})
    return merged


def _build_heading_text(visible: Any) -> str:
    """묶음 머리 글 — 보이는 첫 글 줄에서 번호 범위를 뺀 글, MAX_HEADING_CHARS에서 줄인다."""
    for line in visible:
        if line.text.strip():
            return line.text[get_content_start(line.text, line.number_hidden_len):][:MAX_HEADING_CHARS]
    return ""
