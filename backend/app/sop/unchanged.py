"""바뀌지 않음 서비스 — 매핑 행마다 견줄 줄을 모아(`CompareInputs.collect_compare_lines`) 판정하고(`unchanged_rules.judge_unchanged`,
G15), 비교 보기(두 단 · 줄 맞추기)를 낸다. 읽기만 한다 — 판정은 저장하지 않고 읽을 때 계산한다(G9).

As-is 쪽은 그 매핑의 As-is 대상(문서 · 묶음 · 줄) 아래 내용 줄 가운데 물려받기(`mapping_rules.resolve_targets`) 결과에 이 매핑의 대상
마디가 든 줄이다 — 갈라진 묶음이면 이 대상으로 간 줄만 든다. 보이는 언어(`asis_groups.pick_visible_lines`)의 내용 줄(`is_content_line`)만
쓴다. To-be 쪽은 대상 마디와 그 아래 마디 전부(`tobe_tree.list_subtree_nodes`)의 제목과 줄이다 — 섹션 제목(Chapter · 단계 · 조항 · 부분)은
나무에 줄이 아니라 마디 제목으로 있어, 제목 줄인 As-is 줄이 견줄 곳이 되게 마디 제목도 To-be 줄로 싣는다(줄 마디의 제목은 그 줄 글과
같아 싣지 않는다). 합친(숨긴) 섹션의 제목도 받는 마디의 줄 사이 그 자리에 같은 꼴로 든다(`tobe_live.select_merged_titles`, 1차 C4). 그림 · 캡션 · 글 없는 줄은 뺀다. 글 속 아이콘은 이름째(없으면 MD5로) 견준다(N6-R8, 견줄 글은
`icon_rules.build_compare_text`). 원문 글은 로그에 남기지 않는다.
"""

from collections.abc import Collection, Iterable, Sequence
from collections.abc import Mapping as MappingOf
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.asis_groups import is_content_line, pick_visible_lines
from app.sop.constants import ASIS_SIDE, OUTPUT_LANGS, SOURCE_DOCUMENT, SOURCE_GROUP, SOURCE_LINE, TARGET_NODE
from app.sop.icon_dictionary import load_icon_names
from app.sop.mapping_rules import MappingRow, SourceKey, SourceRef, index_rows, resolve_targets
from app.sop.models import AsisGroup, AsisLine, Document, Mapping, TobeLine, TobeNode
from app.sop.tobe import load_title_line_ids
from app.sop.tobe_live import select_live_nodes, select_merged_titles
from app.sop.segment import has_visible_char
from app.sop.tobe_tree import MergedTitle, format_node_label, list_subtree_nodes, merge_title_lines
from app.sop.unchanged_rules import (
    CompareLine,
    Judgement,
    TobeIndex,
    align_with_judgement,
    is_changed_without_justification,
    judge_unchanged,
    make_compare_line,
    read_effective_state,
)

READY_STATUS = "ready"
TOBE_SKIPPED_KINDS = ("figure", "caption")  # 그림 · 캡션 줄은 견주지 않는다(사용자 결정 U5)


class UnchangedOut(BaseModel):
    """매핑 행 하나의 바뀌지 않음 상태 — state는 실효 상태(사람이 뒤집은 값 > 기계 판정, empty는 same), matched/total은 기계 판정의 수."""

    state: str  # same | changed
    matched: int
    total: int
    override: str | None  # 사람이 뒤집은 값 — changed | unchanged | None
    # 바뀐 행인데 사람 Justification이 비었다(unchanged_rules.is_changed_without_justification — 거름 "사유 없음" · 칩 "No justification")
    no_justification: bool = False


@dataclass(frozen=True)
class UnchangedState:
    judgement: Judgement
    effective: str

    def to_out(self, override: str | None, justification: str) -> UnchangedOut:
        return UnchangedOut(
            state=self.effective, matched=self.judgement.matched, total=self.judgement.total, override=override,
            no_justification=is_changed_without_justification(self.effective, justification),
        )


class CompareAsisOut(BaseModel):
    line_id: int
    document_id: int  # 줄의 아이콘 그림을 읽을 문서
    text: str
    icon_tokens: list[dict[str, object]]  # {at, md5, name} — 판정이 견준 이름과 같다(N6-R8)


class CompareTobeOut(BaseModel):
    line_id: int | None  # 마디 제목이면 None
    node_id: int
    node_label: str  # tobe_tree.format_node_label
    document_id: int
    text: str
    icon_tokens: list[dict[str, object]]  # {at, md5, name} — 마디 제목 줄은 빈 목록


class ComparePairOut(BaseModel):
    """맺은 쌍 하나 — 자리는 asis · tobe 목록의 차례(0부터, 짝 없으면 None). basis: same · contained · order · none."""

    asis_index: int | None
    tobe_index: int | None
    asis_line_id: int | None
    tobe_line_id: int | None
    basis: str


class CompareOut(BaseModel):
    """비교 보기(N10-R5) — 그 묶음의 글이라 싣는다. Deleted · N/A 행은 견주지 않아 상태가 null이고 목록이 비어 있다."""

    state: str | None
    machine_state: str | None  # same | changed | empty
    override: str | None
    matched: int
    total: int
    asis: list[CompareAsisOut]
    tobe: list[CompareTobeOut]
    pairs: list[ComparePairOut]


@dataclass(frozen=True)
class _Node:
    id: int
    document_id: int
    parent_id: int | None
    order_index: int
    level: str
    label: str
    path: str
    number_parts: tuple[int | str, ...]
    title_ko: str
    title_en: str


@dataclass(frozen=True)
class _AsisRef:
    line: CompareLine
    group_id: int
    document_id: int


class CompareInputs:
    """묶음 하나에서 한 번 읽은 견줄 재료 — 매핑 행마다 견줄 줄을 모은다(collect_compare_lines)."""

    def __init__(
        self, rows: Sequence[MappingRow], asis_by_doc: dict[int, list[_AsisRef]], nodes: dict[int, _Node],
        node_lines: dict[int, list[CompareLine]],
    ) -> None:
        self._by_source = index_rows(rows)
        self._asis_by_doc = asis_by_doc
        self._asis_by_group: dict[int, list[_AsisRef]] = {}
        self._asis_by_line: dict[int, _AsisRef] = {}
        for refs in asis_by_doc.values():
            for ref in refs:
                self._asis_by_group.setdefault(ref.group_id, []).append(ref)
                if ref.line.id is not None:
                    self._asis_by_line[ref.line.id] = ref
        self._nodes = nodes
        self._children: dict[int, list[_Node]] = {}
        for node in sorted(nodes.values(), key=lambda item: item.order_index):
            if node.parent_id is not None:
                self._children.setdefault(node.parent_id, []).append(node)
        self._node_lines = node_lines
        self._resolved: dict[int, frozenset[int]] = {}
        self._tobe_cache: dict[int, list[CompareLine]] = {}
        self._index_cache: dict[int, TobeIndex] = {}  # 대상 마디마다 한 번 — 같은 마디로 간 행이 많아도 다시 짜지 않는다

    def _list_source_refs(self, source_kind: str, source_id: int) -> list[_AsisRef]:
        if source_kind == SOURCE_DOCUMENT:
            return self._asis_by_doc.get(source_id, [])
        if source_kind == SOURCE_GROUP:
            return self._asis_by_group.get(source_id, [])
        ref = self._asis_by_line.get(source_id)
        return [] if ref is None else [ref]

    def _read_target_nodes(self, ref: _AsisRef) -> frozenset[int]:
        """그 줄이 물려받아 가는 마디들(resolve_targets) — 줄마다 한 번 푼다."""
        line_id = ref.line.id or 0
        found = self._resolved.get(line_id)
        if found is None:
            targets = resolve_targets(SourceRef(line_id=line_id, paragraph_id=ref.group_id, document_id=ref.document_id), self._by_source)
            found = self._resolved[line_id] = frozenset(t.paragraph_id for t in targets if t.kind == TARGET_NODE and t.paragraph_id is not None)
        return found

    def list_tobe_lines(self, node_id: int) -> list[CompareLine]:
        """대상 마디와 그 아래 전부의 견줄 줄(마디 제목 포함, 문서 차례) — 판정과 Change summary(change_summary.build_change_segments)가 쓴다."""
        found = self._tobe_cache.get(node_id)
        if found is not None:
            return found
        node = self._nodes.get(node_id)
        lines: list[CompareLine] = []
        if node is not None:
            for item in list_subtree_nodes(node, lambda current: self._children.get(current.id, ())):
                lines += [
                    make_compare_line(None, lang, title, node_id=item.id)
                    for lang, title in zip(OUTPUT_LANGS, (item.title_ko, item.title_en), strict=True)
                    if has_visible_char(title)
                ]
                lines += self._node_lines.get(item.id, ())
        self._tobe_cache[node_id] = lines
        return lines

    def collect_compare_lines(self, row: MappingRow) -> tuple[list[CompareLine], list[CompareLine]]:
        """견줄 줄(N10-R1) — (As-is 줄, To-be 줄). 대상이 마디가 아닌 행(Deleted · N/A)은 두 쪽 모두 빈 목록."""
        if row.target_kind != TARGET_NODE or row.target_paragraph_id is None:
            return [], []
        node_id = row.target_paragraph_id
        asis = [ref.line for ref in self._list_source_refs(row.source_kind, row.source_id) if node_id in self._read_target_nodes(ref)]
        return asis, self.list_tobe_lines(node_id)

    def judge(self, row: MappingRow) -> Judgement:
        asis, tobe = self.collect_compare_lines(row)
        if row.target_paragraph_id is None:
            return judge_unchanged(asis, tobe)
        index = self._index_cache.get(row.target_paragraph_id)
        if index is None:
            index = self._index_cache[row.target_paragraph_id] = TobeIndex(tobe)
        return judge_unchanged(asis, index)

    def find_asis_document(self, line_id: int) -> int:
        ref = self._asis_by_line.get(line_id)
        return ref.document_id if ref is not None else 0

    def find_tobe_document(self, node_id: int) -> int:
        node = self._nodes.get(node_id)
        return node.document_id if node is not None else 0

    def format_label(self, node_id: int) -> str:
        node = self._nodes.get(node_id)
        return format_node_label(node) if node is not None else ""


async def _find_source_documents(session: AsyncSession, keys: Collection[SourceKey]) -> set[int]:
    """그 As-is 대상들이 든 문서."""
    found = {source_id for kind, source_id in keys if kind == SOURCE_DOCUMENT}
    groups = [source_id for kind, source_id in keys if kind == SOURCE_GROUP]
    lines = [source_id for kind, source_id in keys if kind == SOURCE_LINE]
    if groups:
        found.update(await session.scalars(select(AsisGroup.document_id).where(AsisGroup.id.in_(groups)).distinct()))
    if lines:
        found.update(await session.scalars(select(AsisLine.document_id).where(AsisLine.id.in_(lines)).distinct()))
    return found


async def _load_asis(
    session: AsyncSession, bundle_id: int, output_lang: str, document_ids: Collection[int] | None, names: MappingOf[str, str]
) -> dict[int, list[_AsisRef]]:
    """문서마다 보이는 내용 줄(문서 차례) — 묶음마다 보이는 언어를 고르고(pick_visible_lines) 내용 줄(is_content_line)만 남긴다."""
    if document_ids is not None and not document_ids:
        return {}
    query = (
        select(
            AsisLine.id, AsisLine.document_id, AsisLine.group_id, AsisLine.kind, AsisLine.lang, AsisLine.text,
            AsisLine.number_hidden_len, AsisLine.is_noise, AsisLine.icon_tokens,
        )
        .join(Document, Document.id == AsisLine.document_id)
        .where(
            Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == READY_STATUS,
            AsisLine.group_id.is_not(None),
        )
        .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
    )
    if document_ids is not None:
        query = query.where(AsisLine.document_id.in_(list(document_ids)))
    rows = (await session.execute(query)).all()
    by_group: dict[int, list] = {}
    for row in rows:
        by_group.setdefault(row.group_id, []).append(row)
    shown = {
        line.id
        for lines in by_group.values()
        for line, _ in pick_visible_lines(lines, output_lang)
        if is_content_line(line)
    }
    by_doc: dict[int, list[_AsisRef]] = {}
    for row in rows:
        if row.id in shown:
            by_doc.setdefault(row.document_id, []).append(_AsisRef(
                line=make_compare_line(
                    row.id, row.lang, row.text, row.number_hidden_len, icon_tokens=row.icon_tokens or (), names=names,
                ),
                group_id=row.group_id, document_id=row.document_id,
            ))
    return by_doc


async def _load_tobe(
    session: AsyncSession, node_ids: Collection[int], names: MappingOf[str, str]
) -> tuple[dict[int, _Node], dict[int, list[CompareLine]]]:
    """대상 마디가 든 To-be 문서의 마디 전부와 마디마다 견줄 줄(문서 차례)."""
    if not node_ids:
        return {}, {}
    document_ids = list(await session.scalars(select_live_nodes(TobeNode.document_id).where(TobeNode.id.in_(list(node_ids))).distinct()))
    nodes = {
        row.id: _Node(
            id=row.id, document_id=row.document_id, parent_id=row.parent_id, order_index=row.order_index, level=row.level,
            label=row.label, path=row.path, number_parts=tuple(row.number_parts or ()), title_ko=row.title_ko,
            title_en=row.title_en,
        )
        for row in await session.execute(
            select_live_nodes(
                TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.order_index, TobeNode.level, TobeNode.label,
                TobeNode.path, TobeNode.number_parts, TobeNode.title_ko, TobeNode.title_en,
            ).where(TobeNode.document_id.in_(document_ids))
        )
    }
    rows_by_node: dict[int, list[Any]] = {}
    title_lines = await load_title_line_ids(session, document_ids)  # 제목 줄은 마디 제목으로 이미 견준다(원칙 1)
    for row in await session.execute(
        select(TobeLine.id, TobeLine.node_id, TobeLine.lang, TobeLine.kind, TobeLine.text, TobeLine.icon_tokens, TobeLine.order_index)
        .join(TobeNode, TobeNode.id == TobeLine.node_id)
        .where(TobeNode.document_id.in_(document_ids), TobeLine.kind.not_in(TOBE_SKIPPED_KINDS))
        .order_by(TobeLine.order_index, TobeLine.id)
    ):
        if has_visible_char(row.text) and row.id not in title_lines:
            rows_by_node.setdefault(row.node_id, []).append(row)
    # 합친(숨긴) 섹션의 제목은 받는 마디의 줄 사이 그 자리에 마디 제목 줄과 같은 꼴(id 없음)로 든다(1차 C4)
    merged = await select_merged_titles(session, document_ids)
    node_lines: dict[int, list[CompareLine]] = {}
    for node_id in rows_by_node.keys() | merged.keys():
        node_lines[node_id] = [
            make_compare_line(None, item.lang, item.text, node_id=node_id) if isinstance(item, MergedTitle)
            else make_compare_line(item.id, item.lang, item.text, node_id=node_id, icon_tokens=item.icon_tokens or (), names=names)
            for item in merge_title_lines(rows_by_node.get(node_id, ()), merged.get(node_id, ()), None)
        ]
    return nodes, node_lines


async def load_compare_inputs(
    session: AsyncSession, bundle_id: int, output_lang: str, rows: Sequence[MappingRow], judged: Iterable[MappingRow]
) -> CompareInputs:
    """judged 행들을 견줄 재료 — rows는 묶음의 매핑 행 전부(물려받기를 풀려면 모두 있어야 한다)."""
    judged = [row for row in judged if row.target_kind == TARGET_NODE and row.target_paragraph_id is not None]
    keys = {(row.source_kind, row.source_id) for row in judged}
    names = await load_icon_names(session, bundle_id, output_lang) if judged else {}  # 견줄 글의 아이콘 이름(N6-R8)
    asis = await _load_asis(session, bundle_id, output_lang, await _find_source_documents(session, keys), names) if keys else {}
    nodes, node_lines = await _load_tobe(session, {row.target_paragraph_id for row in judged if row.target_paragraph_id is not None}, names)
    return CompareInputs(rows, asis, nodes, node_lines)


async def judge_rows(
    session: AsyncSession, bundle_id: int, output_lang: str, rows: Sequence[MappingRow], judged: Sequence[Mapping]
) -> dict[int, UnchangedState | None]:
    """매핑 행마다 바뀌지 않음 상태 — 대상이 마디가 아닌 행(Deleted · N/A)은 None(판정하지 않는다)."""
    return judge_with_inputs(await load_compare_inputs(session, bundle_id, output_lang, rows, judged), judged)


def judge_with_inputs(inputs: CompareInputs, judged: Sequence[Mapping]) -> dict[int, UnchangedState | None]:
    """이미 읽은 재료로 판정 — 결과 Excel이 같은 재료로 Change summary까지 지을 때(export.load_snapshot)."""
    states: dict[int, UnchangedState | None] = {}
    for row in judged:
        if row.target_kind != TARGET_NODE or row.target_paragraph_id is None:
            states[row.id] = None
            continue
        judgement = inputs.judge(row)
        states[row.id] = UnchangedState(judgement=judgement, effective=read_effective_state(row, judgement))
    return states


async def build_compare(session: AsyncSession, bundle_id: int, output_lang: str, rows: Sequence[MappingRow], row: Mapping) -> CompareOut:
    """비교 보기(N10-R5) — 두 단의 줄과 맺은 쌍(align_with_judgement — 판정이 같은 글로 맺은 줄은 그 짝으로, 경계 관대 맞추기로 맺은 줄은
    contained)."""
    if row.target_kind != TARGET_NODE or row.target_paragraph_id is None:
        return CompareOut(state=None, machine_state=None, override=row.unchanged_override, matched=0, total=0, asis=[], tobe=[], pairs=[])
    inputs = await load_compare_inputs(session, bundle_id, output_lang, rows, [row])
    asis, tobe = inputs.collect_compare_lines(row)
    judgement = judge_unchanged(asis, tobe)
    pairs = align_with_judgement(asis, tobe, judgement)
    shown = sorted({pair.tobe_index for pair in pairs if pair.tobe_index is not None})
    position = {index: at for at, index in enumerate(shown)}
    out_pairs = []
    for pair in pairs:
        basis = pair.basis
        tobe_line = tobe[pair.tobe_index] if pair.tobe_index is not None else None
        out_pairs.append(ComparePairOut(
            asis_index=pair.asis_index, tobe_index=position[pair.tobe_index] if pair.tobe_index is not None else None,
            asis_line_id=asis[pair.asis_index].id if pair.asis_index is not None else None,
            tobe_line_id=tobe_line.id if tobe_line is not None else None, basis=basis,
        ))
    return CompareOut(
        state=read_effective_state(row, judgement), machine_state=judgement.state, override=row.unchanged_override,
        matched=judgement.matched, total=judgement.total,
        asis=[
            CompareAsisOut(
                line_id=line.id or 0, document_id=inputs.find_asis_document(line.id or 0), text=line.text,
                icon_tokens=[dict(token) for token in line.icon_tokens],
            )
            for line in asis
        ],
        tobe=[
            CompareTobeOut(
                line_id=tobe[index].id, node_id=tobe[index].node_id or 0,
                node_label=inputs.format_label(tobe[index].node_id or 0),
                document_id=inputs.find_tobe_document(tobe[index].node_id or 0), text=tobe[index].text,
                icon_tokens=[dict(token) for token in tobe[index].icon_tokens],
            )
            for index in shown
        ],
        pairs=out_pairs,
    )
