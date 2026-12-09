"""As-is 줄 · 번호 묶음 서비스 — 업로드가 만든 줄 · 묶음 · 표 읽기 쓰기, 묶음 다시 맞추기(rebuild_groups), 묶음의 As-is 읽기(/asis),
문서 줄의 수(counts), 저장된 추출을 줄 짓기의 입력으로 읽기(load_asis_sources). 판정은 asis_groups(열쇠 · 보이는 언어 · 차례 튐)와
asis_lines(줄 만들기)에 있고 여기는 읽고 쓰기만 한다. 커밋은 부르는 쪽.
"""

from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.asis_groups import (
    UNSHOWN_KINDS,
    GroupPlan,
    find_order_breaks,
    is_content_line,
    pick_visible_lines,
    plan_groups,
    read_hide_scope,
)
from app.sop.asis_lines import AsisBuild
from app.sop.constants import ASIS_SIDE, SOURCE_GROUP
from app.sop.icon_dictionary import load_icon_names
from app.sop.icon_rules import name_tokens
from app.sop.line_hide import can_hide_lines
from app.sop.mappings import delete_source_mappings
from app.sop.models import AsisEdit, AsisGroup, AsisLine, AsisTable, Block, Bundle, DocImage, DocTable, Document, Extraction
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


@dataclass(frozen=True)
class GroupRebuild:
    """묶음을 다시 맞춘 결과 — 손질(N16)이 사라진 묶음의 매핑을 옮길 때 읽는다."""

    removed: dict[int, str] = field(default_factory=dict)  # 사라진 묶음 id → 열쇠
    id_of: dict[str, int] = field(default_factory=dict)  # 지금 열쇠 → 묶음 id


async def rebuild_groups(session: AsyncSession, document_id: int, *, drop_mappings: bool = True) -> GroupRebuild:
    """줄에서 묶음을 다시 셈해 asis_groups를 맞춘다(N3-R4) — 같은 (문서, 열쇠)의 묶음은 id를 그대로 두고, 없어진 열쇠의 묶음은
    지우고, 새 열쇠는 더한다. 줄의 group_id는 바뀐 줄만 고친다. 줄을 손질한 쓰기(N16)가 같은 트랜잭션에서 부른다.

    drop_mappings가 거짓이면 사라진 묶음을 가리키는 매핑을 지우지 않는다 — 부르는 쪽이 그 매핑을 옮기거나 지워야 한다
    (asis_edit — 사라지는 묶음의 매핑을 첫 줄이 든 묶음으로 옮긴다, N16-R4)."""
    output_lang = await session.scalar(
        select(Bundle.output_lang).join(Document, Document.bundle_id == Bundle.id).where(Document.id == document_id)
    )
    if output_lang is None:
        return GroupRebuild()
    lines = list(await session.scalars(
        select(AsisLine).where(AsisLine.document_id == document_id).order_by(AsisLine.order_index, AsisLine.id)
    ))
    plans = plan_groups(lines, output_lang)
    existing = {
        group.key: group
        for group in await session.scalars(select(AsisGroup).where(AsisGroup.document_id == document_id))
    }
    wanted = {plan.key for plan in plans}
    removed = {group.id: key for key, group in existing.items() if key not in wanted}
    stale = list(removed)
    if stale:
        if drop_mappings:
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
    # 지운 묶음을 가리키던 줄은 DB에서 이미 비었다(SET NULL) — 새 묶음이 지운 id를 다시 받아도(sqlite) 다시 쓴다
    changed = [
        {"id": line.id, "group_id": group_id}
        for line, group_id in zip(lines, target, strict=True)
        if line.group_id != group_id or line.group_id in removed
    ]
    if changed:
        await session.execute(update(AsisLine), changed)
    return GroupRebuild(removed=removed, id_of=id_of)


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


async def load_bundle_asis(
    session: AsyncSession, bundle: Bundle, *, with_hidden: bool, document_ids: Collection[int] | None = None
) -> dict[str, Any]:
    """묶음의 As-is 문서 전부를 한 번에(N3-R6) — 배정 화면 첫 그림이 이 응답 하나로 그려진다(G17). document_ids를 주면 그 문서만
    (손질 응답이 바뀐 문서 하나를 같은 꼴로 싣는다).

    줄은 묶음 출력 언어로 보이는 것만(pick_visible_lines), 잡음과 표 자리 줄은 뺀다. with_hidden이면 묶음마다 다른 언어 줄도
    싣고(`hidden: true`), 어느 묶음에도 들지 않는 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주)은 문서의 `ungrouped_lines`에 싣는다. 응답이 크므로 Pydantic 모델을 거치지
    않고 dict로 짓는다 — 꼴은 api-contract.md §As-is.

    손질(N16)이 읽는 값도 여기서 싣는다: 문서의 `last_edit_id`(다음 손질의 base_edit_id) · `tables`(표마다 읽는 방식 · 원본 자리 `xml_path`), 묶음의
    `breaks`(차례 튐 ⚠ — asis_groups.find_order_breaks, 화면은 다시 셈하지 않는다), 줄의 `key_start` · `key_pin` · `table_index` ·
    `edited` · `can_hide`(있을 때만 — can_hide는 참일 때만, 손질 lang 검사와 같은 line_hide.can_hide_lines).
    """
    query = (
        select(Document.id, Document.doc_no, Document.version, Document.title)
        .where(Document.bundle_id == bundle.id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(Document.id)
    )
    if document_ids is not None:
        query = query.where(Document.id.in_(list(document_ids)))
    documents = list(await session.execute(query))
    found_ids = [row.id for row in documents]
    if not found_ids:
        return {"documents": []}
    names = await load_icon_names(session, bundle.id, bundle.output_lang)  # 토큰 이름(N6-R7) — 묶음 > 사전, 출력 언어
    groups = list(await session.execute(
        select(AsisGroup.id, AsisGroup.document_id, AsisGroup.key, AsisGroup.n_content_lines)
        .where(AsisGroup.document_id.in_(found_ids))
        .order_by(AsisGroup.document_id, AsisGroup.order_index)
    ))
    lines = list(await session.execute(
        select(
            AsisLine.id, AsisLine.document_id, AsisLine.group_id, AsisLine.part, AsisLine.kind, AsisLine.lang,
            AsisLine.text,
            AsisLine.number, AsisLine.number_hidden_len, AsisLine.icon_tokens, AsisLine.is_noise, AsisLine.noise_kind,
            AsisLine.block_seq, AsisLine.xml_path, AsisLine.table_index, AsisLine.key_start, AsisLine.key_pin,
            AsisLine.break_dismissed, AsisLine.edited_from,
        )
        .where(AsisLine.document_id.in_(found_ids))
        .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
    ))
    # 표 자리(원본 보기가 표 머리 줄에서 그 표로 간다) — 문서마다 마지막 추출의 표 행(doc_tables.table_index = asis_tables.table_index)
    latest = (
        select(Extraction.document_id, func.max(Extraction.id).label("extraction_id"))
        .where(Extraction.document_id.in_(found_ids)).group_by(Extraction.document_id).subquery()
    )
    table_paths: dict[tuple[int, int], str] = {
        (document_id, table_index): xml_path
        for document_id, table_index, xml_path in await session.execute(
            select(latest.c.document_id, DocTable.table_index, DocTable.xml_path)
            .join(latest, DocTable.extraction_id == latest.c.extraction_id)
        )
    }
    tables_of: dict[int, list[dict[str, Any]]] = {}
    for table in await session.execute(
        select(
            AsisTable.document_id, AsisTable.table_index, AsisTable.parent_index, AsisTable.n_rows, AsisTable.n_cols,
            AsisTable.read_as, AsisTable.read_as_auto,
        )
        .where(AsisTable.document_id.in_(found_ids))
        .order_by(AsisTable.document_id, AsisTable.table_index)
    ):
        tables_of.setdefault(table.document_id, []).append({
            "index": table.table_index, "parent_index": table.parent_index, "n_rows": table.n_rows,
            "n_cols": table.n_cols, "read_as": table.read_as, "read_as_auto": table.read_as_auto,
            "xml_path": table_paths.get((table.document_id, table.table_index), ""),
        })
    last_edits = dict((await session.execute(
        select(AsisEdit.document_id, func.max(AsisEdit.id)).where(AsisEdit.document_id.in_(found_ids))
        .group_by(AsisEdit.document_id)
    )).tuples().all())
    key_of = {group.id: group.key for group in groups}
    members: dict[int, list[Any]] = {}
    ungrouped: dict[int, list[Any]] = {}
    flow: dict[int, list[Any]] = {}  # 문서마다 묶음에 든 줄(문서 차례) — 차례 튐을 센다
    for line in lines:
        if line.group_id is not None:
            members.setdefault(line.group_id, []).append(line)
            flow.setdefault(line.document_id, []).append(line)
        elif line.kind not in UNSHOWN_KINDS:
            ungrouped.setdefault(line.document_id, []).append(line)
    breaks_of: dict[int, list[dict[str, Any]]] = {}
    for doc_lines in flow.values():
        for found in find_order_breaks(doc_lines, [key_of[line.group_id] for line in doc_lines]):
            at, prev = doc_lines[found.index], doc_lines[found.prev_index]
            breaks_of.setdefault(at.group_id, []).append({
                "line_id": at.id, "text": at.text, "table_index": at.table_index,
                "prev_line_id": prev.id, "prev_text": prev.text, "prev_key": key_of[prev.group_id],
                "prev_table_index": prev.table_index,
            })
    groups_of: dict[int, list[dict[str, Any]]] = {}
    hidden_numbers: dict[int, list[dict[str, Any]]] = {}
    for group in groups:
        group_lines = members.get(group.id, [])
        visible = pick_visible_lines(group_lines, bundle.output_lang)
        shown = {line.id for line, _ in visible}
        # 줄 숨기기(Hide line)를 켤 줄 — To-be /lines의 can_hide와 같은 함수(line_hide.can_hide_lines), 손질 lang 검사와 같은 셈
        n_output, hideable = read_hide_scope(visible, bundle.output_lang)
        can_hide = {
            line.id for line in hideable
            if can_hide_lines({group.id: n_output}, [(group.id, line.lang)], bundle.output_lang)
        }
        out_lines = [_build_line_out(line, names, can_hide=line.id in can_hide) for line, _ in visible]
        if with_hidden:
            out_lines = _merge_hidden(group_lines, out_lines, shown, names)
        else:
            hidden_numbers.setdefault(group.document_id, []).extend(_list_hidden_numbers(group_lines, shown))
        heading_line_id, heading_text = find_heading_line(line for line, _ in visible)
        item: dict[str, Any] = {
            "id": group.id, "key": group.key, "heading_text": heading_text, "heading_line_id": heading_line_id,
            "n_content_lines": group.n_content_lines, "lines": out_lines,
        }
        if group.id in breaks_of:
            item["breaks"] = breaks_of[group.id]
        groups_of.setdefault(group.document_id, []).append(item)
    out = []
    for document in documents:
        item = {
            "id": document.id, "doc_no": document.doc_no, "version": document.version, "title": document.title,
            "last_edit_id": last_edits.get(document.id), "tables": tables_of.get(document.id, []),
            "groups": groups_of.get(document.id, []),
        }
        if not with_hidden:
            item["hidden_numbers"] = hidden_numbers.get(document.id, []) + _list_hidden_numbers(ungrouped.get(document.id, []), set())
        else:
            item["ungrouped_lines"] = [
                {**_build_line_out(line, names), "hidden": True, "noise_kind": line.noise_kind, "part": line.part}
                for line in ungrouped.get(document.id, [])
            ]
        out.append(item)
    return {"documents": out}


def _list_hidden_numbers(lines: Sequence[Any], shown: Collection[int]) -> list[dict[str, Any]]:
    """숨은 줄 가운데 번호가 있는 줄의 자리 · 번호 — 원본 보기(Preview)는 받은 줄의 number로만 자동 번호를 다시 건다.
    숨은 줄을 싣지 않을 때도 그 문단 번호(한글 묶음의 영문 6.1.1.1. 등)가 빠지지 않게 이것만 얇게 싣는다(1차 N1)."""
    return [
        {"id": line.id, "xml_path": line.xml_path, "number": line.number}
        for line in lines
        if line.id not in shown and line.number and line.xml_path
    ]


def _build_line_out(line: Any, names: Mapping[str, str], *, can_hide: bool = False) -> dict[str, Any]:
    out = {
        "id": line.id, "kind": line.kind, "lang": line.lang, "text": line.text, "number": line.number,
        "icon_tokens": name_tokens(line.icon_tokens, names) if line.icon_tokens else [], "block_seq": line.block_seq,
        "xml_path": line.xml_path,
    }
    if not is_content_line(line):
        # 그림 · 캡션 · 글 없는 줄 — 화면이 흐리게 보이고 줄 단위 배정 대상으로 고르지 않는다(판정은 여기 한 곳, 내용 줄에는 싣지 않는다)
        out["is_content"] = False
    # 손질(N16)이 읽는 값 — 있을 때만 싣는다(7,000줄 응답이 늘지 않게)
    if line.table_index is not None:
        out["table_index"] = line.table_index
    if line.key_start is not None:
        out["key_start"] = line.key_start
    if line.key_pin is not None:
        out["key_pin"] = line.key_pin
    if line.is_noise:
        out["is_noise"] = True
    if line.edited_from:
        out["edited"] = True
    if can_hide:
        out["can_hide"] = True  # 숨겨도 그 묶음에 보이는 출력 언어 줄이 남는다(Hide line이 켜진다) — 아니면 싣지 않는다(false)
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
            merged.append({**_build_line_out(line, names), "hidden": True})
    return merged


def build_heading_text(visible: Any) -> str:
    """묶음 머리 글 — 보이는 첫 글 줄에서 번호 범위를 뺀 글, MAX_HEADING_CHARS에서 줄인다."""
    return find_heading_line(visible)[1]


def find_heading_line(visible: Any) -> tuple[int | None, str]:
    """묶음 머리 글(build_heading_text)과, 그 글이 그 줄을 다 담으면 그 줄 id — 화면은 그 줄을 펼친 줄 목록에서 뺀다(원칙 1 "한 번만",
    1차 T1). 글이 MAX_HEADING_CHARS에서 잘린 긴 줄은 id 없이(None) 둔다 — 줄 목록에 남아 다 읽힌다."""
    for line in visible:
        if line.text.strip():
            content = line.text[get_content_start(line.text, line.number_hidden_len):]
            return (line.id if len(content) <= MAX_HEADING_CHARS else None), content[:MAX_HEADING_CHARS]
    return None, ""


# --- 저장된 추출 → 줄 짓기의 입력 ---


@dataclass(frozen=True)
class StoredBlock:
    """저장된 블록 행 → As-is 줄 짓기가 읽는 꼴(asis_lines.SourceBlock) — 업로드 때의 추출 블록과 같은 칸."""

    seq: int
    part: str
    kind: str
    text: str
    xml_path: str
    heading_level: int | None
    flags: tuple[str, ...]
    table_index: int | None
    row_index: int | None
    col_index: int | None
    signals: Mapping[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class StoredTable:
    """저장된 표 행 → asis_lines.SourceTable."""

    index: int
    parent_index: int | None
    part: str
    n_rows: int
    n_cols: int
    signals: Mapping[str, object] = field(default_factory=dict)


async def load_asis_sources(
    session: AsyncSession, document_id: int
) -> tuple[list[StoredBlock], list[StoredTable], dict[int, str]]:
    """마지막 추출의 블록 · 표와 그림 블록 seq → MD5 — 업로드가 As-is 줄을 지을 때 넘긴 값과 같다. 원본을 다시 읽지 않고 줄을
    다시 짓는 곳(To-be → As-is 옮기기, 표 읽는 방식 바꾸기)이 쓴다."""
    extraction_id = await session.scalar(
        select(Extraction.id).where(Extraction.document_id == document_id).order_by(Extraction.id.desc()).limit(1)
    )
    tables = list(await session.execute(
        select(DocTable.id, DocTable.table_index, DocTable.parent_table_id, DocTable.part, DocTable.n_rows,
               DocTable.n_cols, DocTable.signals)
        .where(DocTable.extraction_id == extraction_id)
    ))
    index_of = {row.id: row.table_index for row in tables}
    stored_tables = sorted(
        (
            StoredTable(
                index=row.table_index, parent_index=index_of.get(row.parent_table_id) if row.parent_table_id else None,
                part=row.part, n_rows=row.n_rows, n_cols=row.n_cols, signals=row.signals or {},
            )
            for row in tables
        ),
        key=lambda table: table.index,
    )
    blocks = [
        StoredBlock(
            seq=row.seq, part=row.part, kind=row.kind, text=row.text, xml_path=row.xml_path,
            heading_level=row.heading_level, flags=tuple(row.flags or ()),
            table_index=index_of.get(row.table_id) if row.table_id is not None else None,
            row_index=row.row_index, col_index=row.col_index, signals=row.signals or {},
        )
        for row in await session.execute(
            select(Block.seq, Block.part, Block.kind, Block.text, Block.xml_path, Block.heading_level, Block.flags,
                   Block.table_id, Block.row_index, Block.col_index, Block.signals)
            .where(Block.extraction_id == extraction_id)
            .order_by(Block.seq)
        )
    ]
    md5s = dict((await session.execute(
        select(DocImage.block_seq, DocImage.md5).where(DocImage.document_id == document_id)
    )).tuples().all())
    return blocks, stored_tables, md5s
