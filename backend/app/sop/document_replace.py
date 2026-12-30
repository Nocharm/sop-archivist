"""고친 파일로 바꾸기 · 이전 파일로 되돌리기(사용자 결정 2026-12-29) — 검토하며 조금 고친 docx를 같은 문서에 다시 올린다. 글이 같은 문단은
매핑 · 사유 · Change summary · 손질을 그대로 지니고, 바뀐 문단으로 이어지는 매핑은 지운 뒤 다시 확인할 거리(mapping_rechecks)로 남긴다.

무엇이 같은 문단인지는 replace_rules(글로만), 어느 매핑이 남는지는 다시 읽기와 같은 carry_rules다. 확인 창의 수(preview)와 쓰기가 같은
계산(_draft)을 쓴다. 쓰기는 묶음 쓰기의 꼴(잠금 → revision 대조 → 쓰기 → revision + 1 → 기록 한 줄)이고 커밋은 라우터가 한다. 바꾸기 바로 앞의
한 벌(파일 · 구조 · 매핑)을 document_previous에 두어 되돌린다. 원문 글은 기록 · 로그에 남기지 않는다.
"""

import asyncio
import gzip
import hashlib
import json
from collections.abc import Collection, Iterable, Mapping as MappingOf, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from pydantic import BaseModel
from sqlalchemy import delete, func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.routers.admin import KstDatetime
from app.sop.carry_rules import CarriedRow, DocumentLoss, list_covering_keys, split_rows
from app.sop.constants import (
    ASIS_SIDE, ASIS_SOURCE_KINDS, MEMBER_ROLES, SOURCE_DOCUMENT, SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE, TARGET_PARAGRAPH, TOBE_SIDE,
)
from app.sop.doc_meta import detect_header_fields
from app.sop.documents import (
    MIN_REREAD_EXTRACTOR, READY_STATUS, DocumentContext, build_edits_left, count_lost_edits, is_old_extractor,
)
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.extract.types import ExtractResult
from app.sop.filename import parse_file_name
from app.sop.identity_text import fold_blanks
from app.sop.ingest import (
    MAX_FILE_NAME_CHARS, UploadRead, build_document_warnings, ensure_new_file, map_figure_md5s, parse_extract_result, read_upload,
    write_extraction,
)
from app.sop.mapping_rules import SourceKey
from app.sop.mappings import (
    EVENT_DOCUMENT_REPLACE, EVENT_DOCUMENT_REVERT, MAPPING_EVENT_SCHEMA, close_broken_undo, delete_mapping_rows, is_same_mapping,
    list_document_rows, list_live_recheck_ids, refresh_reread_examples, refresh_source_examples, restore_mapping, snapshot_mapping,
)
from app.sop.membership import ensure_active_account, lock_bundle, resolve_bundle_role
from app.sop.models import (
    Bundle, BundleEvent, DocImage, DocLine, DocParagraph, Document, DocumentFile, DocumentPrevious, Extraction, LineTable, Mapping,
    MappingRecheck,
)
from app.sop.paragraph_store import (
    KeptEdits, dump_structure, load_extract_result, load_parsed_document, read_row_title, restore_structure, rewrite_structure,
)
from app.sop.paragraphs import ParsedDocument, ParsedLine, ParsedParagraph, is_content_line, is_object_kind, pick_row_head_line
from app.sop.replace_rules import (
    BlockFacts, ReplacePlan, StoredStructure, group_lines, list_linked, list_stored_lines, pick_best_link, plan_replacement,
)
from app.sop.reset_rules import plan_document_reset
from app.sop.segment import has_unstorable_char
from app.sop.templates import rescore_document

MAX_LISTED = 6  # 확인 창에 이름을 보이는 문단 수 — 나머지는 수로만
_ID_CHUNK = 500
# 새 파일에서 오는 문서 칸 — 번호 · 제목 · 종류 · 공장 · 기기는 사람이 고쳤을 수 있어 그대로 둔다(사용자 결정 2026-12-29)
_FILE_FIELDS = ("file_name", "version", "size_bytes", "sha256", "warnings", "lang_layout", "uploaded_by", "template_facts", "template_score")


class ReplaceParagraphOut(BaseModel):
    label: str  # 번호("7.3")나 오브젝트 이름, 없으면 ""
    title: str


class ReplacePreviewOut(BaseModel):
    """바꾸기의 확인 창 — 쓰지 않고 셈한 것. 이름은 앞의 몇 개만 싣는다(수는 전부)."""

    file_name: str
    version: str  # 바꾼 뒤의 판
    mappings_kept: int
    mappings_removed: int  # 이어지는 문단이 없어 함께 빠지는 매핑
    paragraphs_same: int
    paragraphs_renumbered: int  # 그 가운데 번호만 밀린 것
    recheck: int  # 할 일로 돌아오는 As-is(문단 · 줄 · 문서) — 이전에 보낸 곳을 함께 보인다
    recheck_paragraphs: list[ReplaceParagraphOut]
    removed: int  # 새 파일에 없는 문단
    removed_paragraphs: list[ReplaceParagraphOut]
    added: int  # 이전 파일에 없던 문단
    added_paragraphs: list[ReplaceParagraphOut]
    doc_no_differs: str | None  # 파일 이름의 문서 번호가 이 문서와 다르면 그 번호 — 다른 문서를 올렸을 수 있다
    is_mostly_different: bool  # 남는 것이 절반이 안 된다 — 다른 문서를 올렸을 수 있다


class ReplaceResult(BaseModel):
    mappings_kept: int
    mappings_removed: int
    recheck: int


class RevertImpactOut(BaseModel):
    """이전 파일로 되돌리면 잃는 것 — 바꾼 뒤에 한 일."""

    file_name: str  # 되돌아갈 파일
    replaced_at: KstDatetime
    replaced_by: str
    mappings_removed: int  # 바꾼 뒤 보내거나 고쳐 없어지는 매핑
    mappings_restored: int
    edits: int  # 바꾼 뒤의 문단 손질


class RevertResult(BaseModel):
    mappings_removed: int
    mappings_restored: int


@dataclass
class _Recheck:
    """만들 다시 확인 하나. 문단 · 줄 id가 음수면 새 구조의 차례(-1 = 첫째)다 — 쓴 뒤에 id로 푼다."""

    key: SourceKey
    document_id: int
    paragraph_id: int | None = None
    before_lines: list[str] = field(default_factory=list)
    rows: list[dict[str, Any]] = field(default_factory=list)
    created_by: str = ""
    created_at: datetime | None = None


def _mark_new(index: int) -> int:
    return -index - 1


@dataclass(frozen=True)
class _Draft:
    plan: ReplacePlan
    stored: StoredStructure
    kept: list[CarriedRow]
    lost: list[CarriedRow]
    removed_ids: list[int]  # 지울 매핑 행(다른 문서로 보낸 것까지)
    touched_keys: frozenset[SourceKey]  # 바꾸기가 건드릴 수 있는 As-is 대상 · 표시 — 이전 한 벌에 그 행 전부를 담는다
    rechecks: list[_Recheck]
    moved_rechecks: list[MappingRecheck]  # 새 구조로 옮기거나 끝나는 앞선 다시 확인
    dropped_keys: frozenset[SourceKey]  # 이어지는 곳 없이 매핑을 잃은 As-is
    old_paragraph_ids: set[int]
    loss: DocumentLoss


# --- 셈하기 ---


def _check_ready(document: Document) -> None:
    if document.status != READY_STATUS:
        raise_rule(409, "document_not_ready")


def _check_file(document: Document, file_name: str, sha256: str) -> None:
    if len(file_name) > MAX_FILE_NAME_CHARS:
        raise_rule(422, "file_name_too_long", max_chars=MAX_FILE_NAME_CHARS)
    if has_unstorable_char(file_name):
        raise_rule(422, "invalid_file_name")
    _check_ready(document)
    if document.sha256 == sha256:
        raise_rule(409, "replace_same_file")


def _check_read(read: UploadRead) -> tuple[ExtractResult, ParsedDocument]:
    """읽지 못한 파일로는 바꾸지 않는다 — 지금 문서는 그대로다. 까닭은 업로드의 거절 코드와 같다."""
    if read.outcome.result is None or read.analysis.parsed is None:
        raise_rule(422, "replace_unreadable", reason=read.outcome.code or read.outcome.outcome)
    return read.outcome.result, read.analysis.parsed


def _build_block_facts(result: ExtractResult) -> dict[int, BlockFacts]:
    images = map_figure_md5s(result)
    return {
        block.seq: BlockFacts(
            text=block.text, xml_path=block.xml_path, table_index=block.table_index, row_index=block.row_index, col_index=block.col_index,
            image=images.get(block.seq, ""),
        )
        for block in result.blocks
    }


async def _load_structure(session: AsyncSession, document_id: int) -> StoredStructure:
    stored = await load_parsed_document(session, document_id)
    names = dict((await session.execute(
        select(DocParagraph.id, DocParagraph.name).where(DocParagraph.document_id == document_id, DocParagraph.name != "")
    )).tuples().all())
    edited = {
        line_id: sources
        for line_id, sources in await session.execute(select(DocLine.id, DocLine.edited_from).where(DocLine.document_id == document_id))
        if sources
    }
    read_as = dict((await session.execute(
        select(LineTable.table_index, LineTable.read_as)
        .where(LineTable.document_id == document_id, LineTable.read_as != LineTable.read_as_auto)
    )).tuples().all())
    return StoredStructure(
        parsed=stored.parsed, line_ids=stored.line_ids, paragraph_ids=stored.paragraph_ids, names=names, edited_from=edited, read_as=read_as,
    )


async def _draft(session: AsyncSession, bundle: Bundle, document: Document, result: ExtractResult, parsed: ParsedDocument) -> _Draft:
    old_result, version = await load_extract_result(session, document.id)
    if is_old_extractor(version):
        raise_rule(409, "replace_old_extraction", min_version=MIN_REREAD_EXTRACTOR)
    stored = await _load_structure(session, document.id)
    rows = await list_document_rows(session, document)

    def compute() -> ReplacePlan:
        old = parse_extract_result(old_result, document.lang_layout or "", bundle.output_lang)
        return plan_replacement(
            old, stored, parsed, old_blocks=_build_block_facts(old_result), new_blocks=_build_block_facts(result),
        )

    plan = await asyncio.to_thread(compute)
    kept, lost = split_rows(rows, document.side, plan.carry)
    old_paragraph_ids = set(stored.paragraph_ids)
    mover = _Mover(document, stored, plan)
    lost_keys = {(row.source_kind, row.source_id) for row in lost if row.source_kind in ASIS_SOURCE_KINDS}
    covering = {key for row in lost if row.source_kind in ASIS_SOURCE_KINDS for key in list_covering_keys(row)}
    every_key = {(row.source_kind, row.source_id) for row in rows} | covering
    current = await _load_rows_of(session, bundle.id, every_key)
    lost_ids = {row.id for row in lost}
    by_key: dict[SourceKey, list[Mapping]] = {}
    for row in current:
        by_key.setdefault((row.source_kind, row.source_id), []).append(row)

    rechecks: dict[SourceKey, _Recheck] = {}
    dropped: set[SourceKey] = set()
    removed = set(lost_ids)
    # 다른 문서로도 보낸 As-is와, 그 자리를 조용히 채울 윗 대상은 함께 돌아온다 — 한 곳만 남으면 사람이 정한 적 없는 매핑이 Excel에 나간다
    returning = {key for key in lost_keys if mover.can_follow(key, [row for row in by_key.get(key, []) if row.id in lost_ids])}
    above = {
        key for row in lost if (row.source_kind, row.source_id) in returning for key in list_covering_keys(row)
    } if document.side == TOBE_SIDE else set()
    for key in sorted(lost_keys | {key for key in above if key in by_key}):
        own = by_key.get(key, [])
        if key in returning or key in above:
            removed.update(row.id for row in own)
        else:
            own = [row for row in own if row.id in lost_ids]
        if not mover.add(rechecks, key, own):
            dropped.add(key)
    live = await list_live_recheck_ids(session, bundle.id)
    earlier = list(await session.scalars(
        select(MappingRecheck).where(MappingRecheck.bundle_id == bundle.id).order_by(MappingRecheck.event_id, MappingRecheck.id)
    ))
    moved = [item for item in earlier if item.id in live and mover.move_recheck(rechecks, item)]
    loss = DocumentLoss(
        keys=frozenset({(row.source_kind, row.source_id) for row in current if row.id in removed}),
        paragraph_ids=frozenset(old_paragraph_ids - plan.carry.mappable_paragraphs),
        line_ids=frozenset(set(stored.line_ids) - plan.carry.mappable_lines),
    )
    return _Draft(
        plan=plan, stored=stored, kept=kept, lost=lost, removed_ids=sorted(removed), touched_keys=frozenset(every_key),
        rechecks=list(rechecks.values()), moved_rechecks=moved, dropped_keys=frozenset(dropped), old_paragraph_ids=old_paragraph_ids, loss=loss,
    )


class _Mover:
    """지워지는 매핑을 새 구조의 어디로 이어 보일지 — 이어지는 곳이 없으면 다시 확인도 없다."""

    def __init__(self, document: Document, stored: StoredStructure, plan: ReplacePlan) -> None:
        self.document, self.stored, self.plan = document, stored, plan
        self.carry = plan.carry
        self.paragraphs, self.lines = set(stored.paragraph_ids), set(stored.line_ids)
        self.paragraph_of = {
            line_id: stored.paragraph_ids[line.paragraph_index] for line_id, line in zip(stored.line_ids, stored.parsed.lines, strict=True)
        }
        self.best = pick_best_link(plan.links)
        self.new_line_of = {old: index for index, old in plan.line_links.items()}
        self.new_index_of = {line_id: index for index, line_id in plan.carry.line_ids.items()}
        self.shown: dict[int, list[str]] = {}
        for line_id, line in zip(stored.line_ids, stored.parsed.lines, strict=True):
            if not line.hidden and line.text:
                self.shown.setdefault(self.paragraph_of[line_id], []).append(line.text)
        self.open_paragraphs = {
            line.paragraph_index for line in plan.parsed.lines
            if is_content_line(line, object_paragraph=is_object_kind(plan.parsed.paragraphs[line.paragraph_index].label_kind))
        }

    def follow_paragraph(self, paragraph_id: int) -> list[int]:
        """옛 문단 → 이어지는 새 문단들. 남은 문단이면 그 id, 바뀌었으면 새 문단의 차례(음수)."""
        if paragraph_id not in self.paragraphs or paragraph_id in self.carry.mappable_paragraphs:
            return [paragraph_id]
        return [_mark_new(index) for index in list_linked(self.plan.links, paragraph_id) if index in self.open_paragraphs]

    def follow_line(self, line_id: int) -> int | None:
        if line_id not in self.lines or line_id in self.carry.mappable_lines:
            return line_id
        index = self.new_line_of.get(line_id)
        if index is None or not self._is_open_line(self.plan.parsed.lines[index]):
            return None
        return _mark_new(index)

    def _is_open_line(self, line: ParsedLine) -> bool:
        kind = self.plan.parsed.paragraphs[line.paragraph_index].label_kind
        return is_content_line(line, object_paragraph=is_object_kind(kind))

    def _follow_target(self, row: dict[str, Any]) -> dict[str, Any] | None:
        """되살릴 행의 To-be 쪽 — 바뀐 문단이면 이어지는 새 문단 하나로."""
        if row["target_kind"] == TARGET_PARAGRAPH:
            old = row["target_paragraph_id"]
            found = self.follow_paragraph(old)
            if found == [old]:
                return row
            index = self.best.get(old)
            return row | {"target_paragraph_id": _mark_new(index)} if index is not None and index in self.open_paragraphs else None
        if row["target_kind"] == TARGET_LINE:
            line_id = self.follow_line(row["target_line_id"])
            return None if line_id is None else row | {"target_line_id": line_id}
        return row

    def _follow_key(self, key: SourceKey) -> list[SourceKey]:
        if self.document.side != ASIS_SIDE:
            return [key]
        kind, source_id = key
        if kind == SOURCE_PARAGRAPH:
            return [(kind, found) for found in self.follow_paragraph(source_id)]
        if kind == SOURCE_LINE:
            line_id = self.follow_line(source_id)
            return [] if line_id is None else [(kind, line_id)]
        return [key]

    def can_follow(self, key: SourceKey, rows: Iterable[Mapping]) -> bool:
        return bool(self._follow_key(key)) and any(self._follow_target(snapshot_mapping(row)) is not None for row in rows)

    def _find_change(self, key: SourceKey, new_key: SourceKey, rows: Sequence[dict[str, Any]]) -> tuple[int | None, list[str]]:
        """글이 바뀐 자리 — (새 문단, 그 문단의 이전 글). 글은 그대로인데 함께 돌아온 대상이면 (None, [])."""
        if self.document.side == ASIS_SIDE:
            old = key[1] if key[0] == SOURCE_PARAGRAPH else self.paragraph_of.get(key[1]) if key[0] == SOURCE_LINE else None
            if old is None or new_key == key and key[0] == SOURCE_PARAGRAPH:
                return None, []
            new = new_key[1] if key[0] == SOURCE_PARAGRAPH else self._find_line_paragraph(new_key[1])
            return (None, []) if new == old else (new, self.shown.get(old, []))
        for row in rows:
            if row["target_kind"] == TARGET_PARAGRAPH:
                old, moved = row["target_paragraph_id"], self._follow_target(row)
                new = moved["target_paragraph_id"] if moved is not None else None
            elif row["target_kind"] == TARGET_LINE and row["target_line_id"] in self.lines:
                old, moved = self.paragraph_of[row["target_line_id"]], self._follow_target(row)
                new = self._find_line_paragraph(moved["target_line_id"]) if moved is not None else None
            else:
                continue
            if new is not None and new != old:
                return new, self.shown.get(old, [])
        return None, []

    def _find_line_paragraph(self, line_id: int) -> int | None:
        """옮긴 줄이 든 새 구조의 문단 — 남은 문단이면 그 id."""
        index = -line_id - 1 if line_id < 0 else self.new_index_of.get(line_id)
        if index is None:
            return None
        at = self.plan.parsed.lines[index].paragraph_index
        return self.carry.paragraph_ids.get(at, _mark_new(at))

    def add(self, rechecks: dict[SourceKey, _Recheck], key: SourceKey, rows: Sequence[Mapping]) -> bool:
        """지워지는 행들을 다시 확인으로 — 하나라도 이어졌으면 True."""
        snapshots = [snapshot_mapping(row) for row in rows]
        moved = [found for row in snapshots if (found := self._follow_target(row)) is not None]
        new_keys = self._follow_key(key)
        if not moved or not new_keys:
            return False
        for new_key in new_keys:
            paragraph_id, before = self._find_change(key, new_key, snapshots)
            self._merge(rechecks, _Recheck(key=new_key, document_id=self.document.id, paragraph_id=paragraph_id, before_lines=before, rows=moved))
        return True

    def move_recheck(self, rechecks: dict[SourceKey, _Recheck], item: MappingRecheck) -> bool:
        """앞서 바꾸며 남긴, 아직 살아 있는 다시 확인을 새 구조로 — 바뀐 것이 없으면 False(그 행을 그대로 둔다)."""
        key: SourceKey = (item.source_kind, item.source_id)
        new_keys = self._follow_key(key)
        rows = [found for row in item.rows if (found := self._follow_target(row)) is not None]
        places = [item.paragraph_id]
        if item.paragraph_id is not None and self.document.id == item.document_id:
            places = list(self.follow_paragraph(item.paragraph_id)) or [None]
        if new_keys == [key] and rows == list(item.rows) and places == [item.paragraph_id] and key not in rechecks:
            return False
        if rows:
            for at, new_key in enumerate(new_keys):
                place = places[at] if len(places) == len(new_keys) else places[0]
                self._merge(rechecks, _Recheck(
                    key=new_key, document_id=item.document_id, paragraph_id=place, before_lines=list(item.before_lines) if place else [],
                    rows=rows, created_by=item.created_by, created_at=item.created_at,
                ))
        return True

    @staticmethod
    def _merge(rechecks: dict[SourceKey, _Recheck], made: _Recheck) -> None:
        """한 대상에 하나 — 두 옛 문단이 한 문단이 되었으면 보낸 곳을 모은다(같은 곳은 하나)."""
        found = rechecks.setdefault(made.key, _Recheck(
            key=made.key, document_id=made.document_id, paragraph_id=made.paragraph_id, created_by=made.created_by, created_at=made.created_at,
        ))
        if found.paragraph_id is None:
            found.paragraph_id = made.paragraph_id
        if made.paragraph_id is not None and made.paragraph_id == found.paragraph_id:
            found.before_lines += [line for line in made.before_lines if line not in found.before_lines]
        seen = {_read_target(row) for row in found.rows}
        found.rows += [row for row in made.rows if _read_target(row) not in seen]


def _read_target(row: MappingOf[str, Any]) -> tuple[Any, ...]:
    return row["target_kind"], row["target_paragraph_id"], row.get("target_line_id")


async def _load_rows_of(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> list[Mapping]:
    """그 대상들의 매핑 행 전부(다른 문서로 보낸 것까지), 차례대로."""
    found: list[Mapping] = []
    for kind in {key[0] for key in keys}:
        ids = sorted(source_id for source_kind, source_id in keys if source_kind == kind)
        for start in range(0, len(ids), _ID_CHUNK):
            found.extend(await session.scalars(
                select(Mapping).where(
                    Mapping.bundle_id == bundle_id, Mapping.source_kind == kind, Mapping.source_id.in_(ids[start:start + _ID_CHUNK])
                )
            ))
    return sorted(found, key=lambda row: (row.source_kind, row.source_id, row.position, row.id))


# --- 확인 창 ---


def _name_paragraph(paragraph: ParsedParagraph, lines: Sequence[ParsedLine], name: str) -> ReplaceParagraphOut:
    head = pick_row_head_line(paragraph.label_kind, lines)
    return ReplaceParagraphOut(label=name or paragraph.label, title=read_row_title(paragraph.label, paragraph.label_kind, name, head))


def _list_open(parsed: ParsedDocument) -> list[int]:
    """배정 대상인 문단(보이는 내용 줄이 있다)의 차례 — 화면의 진행 수가 세는 것과 같다."""
    return [
        index for index, own in enumerate(group_lines(parsed))
        if any(is_content_line(parsed.lines[at], object_paragraph=is_object_kind(parsed.paragraphs[index].label_kind)) for at in own)
    ]


async def _name_sources(session: AsyncSession, document: Document, draft: _Draft, keys: Sequence[SourceKey]) -> list[ReplaceParagraphOut]:
    """다시 확인할 As-is의 이름 — 이 문서가 As-is면 새 구조에서, 아니면 저장된 As-is 문단에서."""
    parsed, out = draft.plan.parsed, []
    members = group_lines(parsed)
    at_id = {paragraph_id: index for index, paragraph_id in draft.plan.carry.paragraph_ids.items()}
    line_at = {line_id: index for index, line_id in draft.plan.carry.line_ids.items()}
    for kind, source_id in keys:
        if kind == SOURCE_DOCUMENT:
            owner = await session.get(Document, source_id)
            out.append(ReplaceParagraphOut(label="", title=(owner.doc_no or owner.title or owner.file_name) if owner is not None else ""))
            continue
        if document.side == ASIS_SIDE:
            index = -source_id - 1 if source_id < 0 else at_id.get(source_id) if kind == SOURCE_PARAGRAPH else line_at.get(source_id)
            if index is None:
                continue
            if kind == SOURCE_LINE:
                index = parsed.lines[index].paragraph_index
            name = draft.plan.names.get(draft.plan.carry.paragraph_ids.get(index, 0), "")
            out.append(_name_paragraph(parsed.paragraphs[index], [parsed.lines[at] for at in members[index]], name))
            continue
        paragraph_id = source_id if kind == SOURCE_PARAGRAPH else await session.scalar(select(DocLine.paragraph_id).where(DocLine.id == source_id))
        row = await session.get(DocParagraph, paragraph_id)
        if row is None:
            continue
        lines = list(await session.scalars(select(DocLine).where(DocLine.paragraph_id == row.id).order_by(DocLine.order_index)))
        head = pick_row_head_line(row.label_kind, lines)
        out.append(ReplaceParagraphOut(label=row.name or row.label, title=read_row_title(row.label, row.label_kind, row.name, head)))
    return out


async def preview_replacement(session: AsyncSession, ctx: DocumentContext, *, file_name: str, data: bytes) -> ReplacePreviewOut:
    """새 파일을 읽어 무엇이 남고 돌아오는지만 셈한다 — 아무것도 쓰지 않는다."""
    bundle_id, document_id, output_lang = ctx.bundle.id, ctx.document.id, ctx.bundle.output_lang
    sha256 = hashlib.sha256(data).hexdigest()
    _check_file(ctx.document, file_name, sha256)
    await ensure_new_file(session, bundle_id, ctx.document.side, sha256)
    await session.rollback()  # 파싱하는 동안 DB 연결을 붙잡지 않는다
    read = await read_upload(data, file_name, output_lang)
    result, parsed = _check_read(read)
    bundle, document = await _reload(session, bundle_id, document_id, actor=ctx.login_id, lock=False)
    draft = await _draft(session, bundle, document, result, parsed)
    return await _build_preview(session, document, draft, result, file_name)


async def _build_preview(
    session: AsyncSession, document: Document, draft: _Draft, result: ExtractResult, file_name: str
) -> ReplacePreviewOut:
    plan, stored = draft.plan, draft.stored
    kept_ids = set(plan.carry.paragraph_ids.values())
    old_open, new_open = _list_open(stored.parsed), _list_open(plan.parsed)
    linked = {paragraph_id for ids in plan.links.values() for paragraph_id in ids}
    removed = [at for at in old_open if stored.paragraph_ids[at] not in kept_ids | linked]
    added = [at for at in new_open if at not in plan.carry.paragraph_ids and at not in plan.links]
    same = [at for at in old_open if stored.paragraph_ids[at] in kept_ids]
    members, new_members = group_lines(stored.parsed), group_lines(plan.parsed)
    asis_kept = sum(1 for row in draft.kept if row.source_kind in ASIS_SOURCE_KINDS)
    asis_lost = sum(1 for row in draft.lost if row.source_kind in ASIS_SOURCE_KINDS)
    dropped = sum(1 for row in draft.lost if (row.source_kind, row.source_id) in draft.dropped_keys)
    code = parse_file_name(file_name).doc_code
    total = asis_kept + asis_lost
    return ReplacePreviewOut(
        file_name=file_name, version=_read_version(file_name, result) or document.version,
        mappings_kept=asis_kept, mappings_removed=dropped, paragraphs_same=len(same),
        paragraphs_renumbered=sum(1 for at in same if stored.paragraph_ids[at] in plan.renumbered),
        recheck=len(draft.rechecks),
        recheck_paragraphs=await _name_sources(session, document, draft, [item.key for item in draft.rechecks[:MAX_LISTED]]),
        removed=len(removed),
        removed_paragraphs=[
            _name_paragraph(
                stored.parsed.paragraphs[at], [stored.parsed.lines[line] for line in members[at]], stored.names.get(stored.paragraph_ids[at], ""),
            )
            for at in removed[:MAX_LISTED]
        ],
        added=len(added),
        added_paragraphs=[
            _name_paragraph(plan.parsed.paragraphs[at], [plan.parsed.lines[line] for line in new_members[at]], "") for at in added[:MAX_LISTED]
        ],
        doc_no_differs=code if code and document.doc_no and _fold_code(code) != _fold_code(document.doc_no) else None,
        is_mostly_different=(asis_kept * 2 < total) if total else (len(same) * 2 < len(old_open)),
    )


def _fold_code(code: str) -> str:
    return fold_blanks(code).upper()


def _read_version(file_name: str, result: ExtractResult) -> str:
    return parse_file_name(file_name).version or detect_header_fields(result.blocks).version or ""


# --- 쓰기 ---


async def _reload(session: AsyncSession, bundle_id: int, document_id: int, *, actor: str, lock: bool) -> tuple[Bundle, Document]:
    """파싱하는 동안 바뀌었을 수 있는 것을 다시 본다 — 묶음 · 문서가 있는지, 사람이 아직 활성 구성원인지(업로드와 같은 판정)."""
    bundle = await session.get(Bundle, bundle_id, with_for_update=lock, populate_existing=True)
    if bundle is None:
        raise_rule(404, "document_not_found")
    await ensure_active_account(session, actor)
    await resolve_bundle_role(session, bundle_id, actor, MEMBER_ROLES, not_found_code="document_not_found")
    document = await session.get(Document, document_id, populate_existing=True)
    if document is None:
        raise_rule(404, "document_not_found")
    _check_ready(document)
    return bundle, document


async def replace_document(
    session: AsyncSession, ctx: DocumentContext, *, revision: int, file_name: str, data: bytes, actor: str
) -> ReplaceResult:
    """새 파일로 바꾼다 — 문서 id는 그대로다. 확인 창(preview_replacement)이 본 뒤 묶음이 바뀌었으면 409 revision_conflict."""
    bundle_id, document_id, output_lang = ctx.bundle.id, ctx.document.id, ctx.bundle.output_lang
    sha256 = hashlib.sha256(data).hexdigest()
    check_revision("bundle", bundle_id, revision, ctx.bundle.revision)  # 긴 파싱 앞에서 먼저 거른다
    _check_file(ctx.document, file_name, sha256)
    await ensure_new_file(session, bundle_id, ctx.document.side, sha256)
    await session.rollback()
    read = await read_upload(data, file_name, output_lang)
    result, parsed = _check_read(read)

    bundle, document = await _reload(session, bundle_id, document_id, actor=actor, lock=True)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    _check_file(document, file_name, sha256)
    await ensure_new_file(session, bundle_id, document.side, sha256)
    draft = await _draft(session, bundle, document, result, parsed)
    state = await _dump_state(session, document, draft)
    # 손댄 적 없는 문서는 세지 않는다 — 옛 규칙으로 읽은 문서는 다르게 읽힌 곳이 손질처럼 옮겨진다
    edits_left = await asyncio.to_thread(_count_edits_left, draft.plan, parsed) if state["edits"] else 0
    event_id = await _record_replacement(session, bundle, document, draft, edits_left=edits_left, actor=actor)
    await _keep_previous(session, document, state | {"event_id": event_id}, actor=actor)

    await delete_mapping_rows(session, draft.removed_ids)
    if document.side == TOBE_SIDE:  # 표시(added · no_row)의 출발은 문단 id다 — 남지 않는 것은 위에서 함께 지워졌다
        await session.flush()
    await _swap_file(session, document, result, read, data)
    await rewrite_structure(
        session, document.id, draft.plan.parsed, draft.plan.carry,
        KeptEdits(names=draft.plan.names, edited_from=draft.plan.edited_from, read_as=draft.plan.read_as),
    )
    document.file_name, document.size_bytes, document.sha256 = file_name, len(data), sha256
    document.version = _read_version(file_name, result) or document.version
    document.lang_layout = read.analysis.lang_layout
    document.warnings = build_document_warnings(result, read.analysis, bundle.output_lang)
    document.uploaded_by, document.uploaded_at = actor, now()
    document.template_facts = result.template_facts
    try:
        await session.flush()
    except IntegrityError:  # 잠금이 없는 sqlite에서 같은 파일이 그 사이 올라왔다
        await session.rollback()
        raise_rule(409, "duplicate_document")
    await rescore_document(session, document)
    await _write_rechecks(session, bundle, document, draft, event_id=event_id, actor=actor)
    await close_broken_undo(session, document, draft.loss, closed_by=EVENT_DOCUMENT_REPLACE)
    await refresh_reread_examples(session, document, [*draft.kept, *draft.lost], draft.old_paragraph_ids)
    if document.side == TOBE_SIDE:  # 다른 문서로도 보낸 윗 대상까지 함께 돌아왔을 수 있다
        await refresh_source_examples(session, bundle.id, {key for key in draft.loss.keys if key[0] in ASIS_SOURCE_KINDS})
    bundle.revision += 1
    return ReplaceResult(
        mappings_kept=sum(1 for row in draft.kept if row.source_kind in ASIS_SOURCE_KINDS), recheck=len(draft.rechecks),
        mappings_removed=sum(1 for row in draft.lost if (row.source_kind, row.source_id) in draft.dropped_keys),
    )


def _count_edits_left(plan: ReplacePlan, fresh: ParsedDocument) -> int:
    """새 구조로 옮긴 손질 수 — 새 파일을 읽은 그대로와 다른 문단 · 숨김(초기화의 셈과 같다). id는 아직 없어 차례로 부른다."""
    made = StoredStructure(
        parsed=plan.parsed, line_ids=range(len(plan.parsed.lines)), paragraph_ids=range(len(plan.parsed.paragraphs)),
        names={}, edited_from={}, read_as={},
    )
    named = {index for index, paragraph_id in plan.carry.paragraph_ids.items() if paragraph_id in plan.names}
    found = plan_document_reset(list_stored_lines(made), named, fresh)
    return found.edited + found.hidden


async def _record_replacement(
    session: AsyncSession, bundle: Bundle, document: Document, draft: _Draft, *, edits_left: int, actor: str
) -> int:
    payload: dict[str, object] = {
        "document_id": document.id, "side": document.side, "mappings": len(draft.removed_ids), "mappings_kept": len(draft.kept),
        "recheck": len(draft.rechecks), "schema": MAPPING_EVENT_SCHEMA, **build_edits_left({document.id: edits_left}),
    }
    if document.side == TOBE_SIDE and draft.dropped_keys:  # 이어지는 곳이 없는 것은 문서 지우기와 같은 까닭 표시(Target removed, D25)
        payload["removed_sources"] = [list(key) for key in sorted(draft.dropped_keys)]
        payload["document_name"] = document.doc_no or document.title or document.file_name
    return await _record(session, bundle.id, actor, EVENT_DOCUMENT_REPLACE, payload)


async def _record(session: AsyncSession, bundle_id: int, actor: str, kind: str, payload: MappingOf[str, object]) -> int:
    """기록 한 줄과 그 id — 다시 확인이 뒤의 매핑 쓰기와 차례를 견주는 값이다. 묶음이 잠겨 있어 마지막 줄이 방금 것이다."""
    record_event(session, bundle_id=bundle_id, actor=actor, kind=kind, payload=payload)
    await session.flush()
    return await session.scalar(select(func.max(BundleEvent.id)).where(BundleEvent.bundle_id == bundle_id, BundleEvent.kind == kind)) or 0


async def _swap_file(session: AsyncSession, document: Document, result: ExtractResult, read: UploadRead, data: bytes) -> None:
    """원본 · 추출 · 그림을 새것으로 — 바로 앞 추출은 되돌리기의 재료로 남기고 그보다 앞의 것만 지운다."""
    latest = await session.scalar(select(func.max(Extraction.id)).where(Extraction.document_id == document.id))
    await session.execute(delete(Extraction).where(Extraction.document_id == document.id, Extraction.id < (latest or 0)))
    await session.execute(delete(DocImage).where(DocImage.document_id == document.id))
    await _write_file(session, document.id, data)
    await write_extraction(session, document.id, result, read.outcome.aux_error, read.missing)


async def _write_file(session: AsyncSession, document_id: int, data: bytes) -> None:
    stored = await session.get(DocumentFile, document_id)
    if stored is None:
        session.add(DocumentFile(document_id=document_id, content=data))
    else:
        stored.content = data


async def _write_rechecks(
    session: AsyncSession, bundle: Bundle, document: Document, draft: _Draft, *, event_id: int, actor: str
) -> None:
    for item in draft.moved_rechecks:
        await session.delete(item)
    if not draft.rechecks:
        return
    paragraph_ids = list(await session.scalars(
        select(DocParagraph.id).where(DocParagraph.document_id == document.id).order_by(DocParagraph.order_index)
    ))
    line_ids = list(await session.scalars(select(DocLine.id).where(DocLine.document_id == document.id).order_by(DocLine.order_index)))

    def resolve(value: int | None, ids: Sequence[int]) -> int | None:
        return ids[-value - 1] if value is not None and value < 0 else value

    for item in draft.rechecks:
        kind, source_id = item.key
        session.add(MappingRecheck(
            bundle_id=bundle.id, document_id=item.document_id, event_id=event_id, source_kind=kind,
            source_id=resolve(source_id, line_ids if kind == SOURCE_LINE else paragraph_ids),
            paragraph_id=resolve(item.paragraph_id, paragraph_ids), before_lines=item.before_lines,
            rows=[
                row | {
                    "target_paragraph_id": resolve(row["target_paragraph_id"], paragraph_ids),
                    "target_line_id": resolve(row.get("target_line_id"), line_ids),
                }
                for row in item.rows
            ],
            created_by=item.created_by or actor, created_at=item.created_at or now(),
        ))
    await session.flush()


# --- 이전 한 벌 ---


_RECHECK_FIELDS = ("document_id", "source_kind", "source_id", "paragraph_id", "before_lines", "rows", "created_by")
_IMAGE_FIELDS = ("block_seq", "image_part", "md5", "cx", "cy", "content_type")


async def _dump_state(session: AsyncSession, document: Document, draft: _Draft) -> dict[str, Any]:
    facts = await session.scalar(select(Document.template_facts).where(Document.id == document.id))
    images = await session.execute(
        select(*(getattr(DocImage, name) for name in _IMAGE_FIELDS)).where(DocImage.document_id == document.id).order_by(DocImage.id)
    )
    return {
        "document": {
            **{name: getattr(document, name) for name in _FILE_FIELDS if name != "template_facts"}, "template_facts": facts,
            "uploaded_at": document.uploaded_at.isoformat(),
        },
        "structure": await dump_structure(session, document.id),
        "edits": await count_lost_edits(session, document),
        "images": [dict(row._mapping) for row in images],
        "mappings": [snapshot_mapping(row) for row in await _load_rows_of(session, document.bundle_id, draft.touched_keys)],
        "rechecks": [
            {**{name: getattr(item, name) for name in _RECHECK_FIELDS}, "created_at": item.created_at.isoformat()} for item in draft.moved_rechecks
        ],
    }


async def _keep_previous(session: AsyncSession, document: Document, state: dict[str, Any], *, actor: str) -> None:
    stored = await session.get(DocumentFile, document.id)
    if stored is None:  # 읽은 문서는 늘 원본이 있다
        raise_rule(404, "file_not_found")
    packed = await asyncio.to_thread(lambda: gzip.compress(json.dumps(state, ensure_ascii=False).encode("utf-8")))
    await session.execute(delete(DocumentPrevious).where(DocumentPrevious.document_id == document.id))
    await session.execute(insert(DocumentPrevious).values(
        document_id=document.id, file_name=document.file_name, content=stored.content, state=packed, replaced_by=actor, replaced_at=now(),
    ))


@dataclass(frozen=True)
class _RevertPlan:
    previous: Any  # document_previous 행
    state: dict[str, Any]
    current: list[Mapping]
    removed: list[Mapping]  # 바꾼 뒤에 생기거나 달라진 행
    restored: list[dict[str, Any]]


async def _plan_revert(session: AsyncSession, document: Document) -> _RevertPlan:
    _check_ready(document)
    previous = (await session.execute(
        select(DocumentPrevious.file_name, DocumentPrevious.content, DocumentPrevious.state, DocumentPrevious.replaced_at,
               DocumentPrevious.replaced_by)
        .where(DocumentPrevious.document_id == document.id)
    )).first()
    if previous is None:
        raise_rule(409, "no_previous_file")
    state = await asyncio.to_thread(lambda: json.loads(gzip.decompress(previous.state)))
    snapshots = {row["id"]: row for row in state["mappings"]}
    keys = {(row["source_kind"], row["source_id"]) for row in snapshots.values()}
    touching = {row.id for row in await list_document_rows(session, document)}
    here = {row.id: row for row in await _load_rows_of(session, document.bundle_id, keys)}
    for start in range(0, len(missing := sorted(touching - set(here))), _ID_CHUNK):
        here |= {row.id: row for row in await session.scalars(select(Mapping).where(Mapping.id.in_(missing[start:start + _ID_CHUNK])))}
    same = {row_id for row_id, row in here.items() if row_id in snapshots and is_same_mapping(snapshot_mapping(row), snapshots[row_id])}
    alive = await _find_open_ends(session, document, state, snapshots.values())
    return _RevertPlan(
        previous=previous, state=state, current=list(here.values()), removed=[row for row_id, row in here.items() if row_id not in same],
        restored=[row for row_id, row in snapshots.items() if row_id not in same and alive(row)],
    )


async def _find_open_ends(
    session: AsyncSession, document: Document, state: dict[str, Any], rows: Iterable[dict[str, Any]]
) -> Any:  # noqa: ANN401 -- 행 → 되살릴 수 있나
    """되살릴 행의 다른 쪽 끝이 아직 있는지 — 그 사이 지우거나 숨긴 곳으로 매핑을 되살리지 않는다. 이 문서 쪽은 되살아나므로 state로 본다."""
    rows = list(rows)
    paragraphs = {row["target_paragraph_id"] for row in rows} | {row["source_id"] for row in rows if row["source_kind"] == SOURCE_PARAGRAPH}
    lines = {row.get("target_line_id") for row in rows} | {row["source_id"] for row in rows if row["source_kind"] == SOURCE_LINE}
    open_paragraphs = {row["id"] for row in state["structure"]["paragraphs"]}
    open_lines = {row["id"] for row in state["structure"]["lines"]}
    documents = set(await session.scalars(select(Document.id).where(Document.bundle_id == document.bundle_id)))
    for wanted, column, found in ((paragraphs, DocLine.paragraph_id, open_paragraphs), (lines, DocLine.id, open_lines)):
        ids = sorted({item for item in wanted if item is not None} - found)
        for start in range(0, len(ids), _ID_CHUNK):
            found.update(await session.scalars(
                select(column).where(column.in_(ids[start:start + _ID_CHUNK]), DocLine.hidden.is_(False), DocLine.document_id != document.id)
            ))

    def is_open(row: dict[str, Any]) -> bool:
        kind, source_id = row["source_kind"], row["source_id"]
        if kind == SOURCE_DOCUMENT and source_id not in documents or kind == SOURCE_PARAGRAPH and source_id not in open_paragraphs:
            return False
        if kind == SOURCE_LINE and source_id not in open_lines:
            return False
        if row["target_kind"] == TARGET_PARAGRAPH:
            return row["target_paragraph_id"] in open_paragraphs
        return row["target_kind"] != TARGET_LINE or row["target_line_id"] in open_lines

    return is_open


async def count_revert_impact(session: AsyncSession, document: Document, edits: int) -> RevertImpactOut:
    plan = await _plan_revert(session, document)
    return RevertImpactOut(
        file_name=plan.previous.file_name, replaced_at=plan.previous.replaced_at, replaced_by=plan.previous.replaced_by,
        mappings_removed=len(plan.removed), mappings_restored=len(plan.restored), edits=edits,
    )


async def revert_document(session: AsyncSession, ctx: DocumentContext, *, revision: int, actor: str) -> RevertResult:
    """바꾸기 바로 앞으로 되돌린다 — 파일 · 줄 · 문단 · 손질 · 매핑. 바꾼 뒤에 이 문서로 한 일은 없어진다(화면이 먼저 묻는다). 되돌린 뒤에는
    더 되돌릴 것이 없다. 문단 손질의 되돌리기 기록은 되살리지 않는다."""
    bundle, document = ctx.bundle, ctx.document
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    await session.refresh(document)
    plan = await _plan_revert(session, document)
    state, fields = plan.state, plan.state["document"]
    taken = await session.scalar(select(Document.id).where(
        Document.bundle_id == bundle.id, Document.side == document.side, Document.sha256 == fields["sha256"], Document.id != document.id
    ))
    if taken is not None:  # 바꾼 뒤 이전 파일을 새 문서로도 올렸다
        raise_rule(409, "duplicate_document", document_id=taken)
    before = await dump_ids(session, document.id)
    removed_keys = {(row.source_kind, row.source_id) for row in plan.removed}
    touched_rows = [*await list_document_rows(session, document)]
    await delete_mapping_rows(session, [row.id for row in plan.removed])
    for row in (row for row in plan.removed if row in session):
        session.expunge(row)  # 지운 행의 id로 다시 넣는다 — 세션이 옛 객체를 쥐고 있지 않게
    await _restore_file(session, document, state, plan.previous.content)
    await restore_structure(session, document.id, state["structure"])
    session.add_all([restore_mapping(bundle.id, row, actor=actor) for row in plan.restored])
    await session.flush()
    await rescore_document(session, document)
    event_id = await _record(session, bundle.id, actor, EVENT_DOCUMENT_REVERT, {
        "document_id": document.id, "side": document.side, "mappings": len(plan.removed), "mappings_restored": len(plan.restored),
        "schema": MAPPING_EVENT_SCHEMA, **build_edits_left({document.id: state.get("edits", 0)}),
    })
    await _restore_rechecks(session, bundle, document, state, event_id=event_id)
    await session.execute(delete(DocumentPrevious).where(DocumentPrevious.document_id == document.id))

    keys = removed_keys | {(row["source_kind"], row["source_id"]) for row in plan.restored}
    paragraphs = {row["id"] for row in state["structure"]["paragraphs"]}
    lines = {row["id"] for row in state["structure"]["lines"]}
    loss = DocumentLoss(keys=frozenset(keys), paragraph_ids=frozenset(before[0] - paragraphs), line_ids=frozenset(before[1] - lines))
    await close_broken_undo(session, document, loss, closed_by=EVENT_DOCUMENT_REVERT)
    await refresh_reread_examples(session, document, touched_rows, before[0] | paragraphs)
    await refresh_source_examples(session, bundle.id, {key for key in keys if key[0] in ASIS_SOURCE_KINDS})
    bundle.revision += 1
    return RevertResult(mappings_removed=len(plan.removed), mappings_restored=len(plan.restored))


async def dump_ids(session: AsyncSession, document_id: int) -> tuple[set[int], set[int]]:
    """그 문서의 지금 (문단 id, 줄 id)."""
    return (
        set(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document_id))),
        set(await session.scalars(select(DocLine.id).where(DocLine.document_id == document_id))),
    )


async def _restore_file(session: AsyncSession, document: Document, state: dict[str, Any], content: bytes) -> None:
    fields = state["document"]
    for name in _FILE_FIELDS:
        setattr(document, name, fields[name])
    document.uploaded_at = datetime.fromisoformat(fields["uploaded_at"])
    await _write_file(session, document.id, content)
    latest = await session.scalar(select(func.max(Extraction.id)).where(Extraction.document_id == document.id))
    await session.execute(delete(Extraction).where(Extraction.document_id == document.id, Extraction.id == latest))
    await session.execute(delete(DocImage).where(DocImage.document_id == document.id))
    if state["images"]:
        await session.execute(insert(DocImage), [{"document_id": document.id, **row} for row in state["images"]])
    await session.flush()


async def _restore_rechecks(session: AsyncSession, bundle: Bundle, document: Document, state: dict[str, Any], *, event_id: int) -> None:
    """그 바꾸기가 만든 다시 확인을 거두고, 바꾸며 옮겼던 앞선 것을 되살린다."""
    await session.execute(delete(MappingRecheck).where(
        MappingRecheck.bundle_id == bundle.id,
        (MappingRecheck.event_id == state["event_id"])
        | ((MappingRecheck.document_id == document.id) & (MappingRecheck.event_id > state["event_id"])),
    ))
    documents = set(await session.scalars(select(Document.id).where(Document.bundle_id == bundle.id)))
    session.add_all([
        MappingRecheck(
            bundle_id=bundle.id, event_id=event_id, created_at=datetime.fromisoformat(row["created_at"]),
            **{name: row[name] for name in _RECHECK_FIELDS},
        )
        for row in state["rechecks"] if row["document_id"] in documents  # 그 사이 지운 문서가 남긴 것은 되살리지 않는다
    ])
    await session.flush()


# --- 올리는 파일의 같은 번호 문서 ---


class SameNumberOut(BaseModel):
    file_name: str
    document_id: int | None  # 같은 쪽의 읽은 문서 가운데 번호가 같은 것이 꼭 하나일 때만


async def find_same_numbers(session: AsyncSession, bundle_id: int, side: str, file_names: Sequence[str]) -> list[SameNumberOut]:
    """올리려는 파일마다 이미 있는 같은 번호의 문서 — 화면이 바꿀지 새로 올릴지 묻는다. 여럿이면 짐작하지 않는다."""
    documents: dict[str, list[int]] = {}
    for document_id, doc_no in await session.execute(
        select(Document.id, Document.doc_no).where(Document.bundle_id == bundle_id, Document.side == side, Document.status == READY_STATUS)
    ):
        documents.setdefault(_fold_code(doc_no), []).append(document_id)
    out = []
    for file_name in file_names:
        code = parse_file_name(file_name).doc_code
        found = documents.get(_fold_code(code), []) if code else []
        out.append(SameNumberOut(file_name=file_name, document_id=found[0] if len(found) == 1 else None))
    return out
