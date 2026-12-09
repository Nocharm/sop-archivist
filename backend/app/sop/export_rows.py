"""결과 Excel의 행 짓기 — 묶음 하나를 앞에서 한 번 읽은 꼴(BundleSnapshot)에서 세 시트(Restructuring · Documents · Info)를 짓는다.
DB를 모르는 순수 계산이다(N11-R1). 읽기는 export.py가 한다.

한 곳에만 두는 판정(제품 명세 §3 G15): To-be Step No. 꼴 `format_step_no`, 한 행에 묶는 대상과 그 Step No. `group_row_targets` ·
`format_step_nos`(G1 — 같은 섹션의 묶음들은 한 행). 물려받기와 묶음 상태는 mapping_rules의 `resolve_targets` ·
`read_group_state`를, 보이는 줄 · 내용 줄은 asis_groups의 `pick_visible_lines` · `is_content_line`을, Change summary 조각은
`change_summary.build_change_segments`를, 사유 없음은 `unchanged_rules.is_changed_without_justification`을 부른다(둘째 구현을 두지 않는다).

내용 글(Simple Description)은 묶음 출력 언어로 보이는 줄이고, 시스템 값(머리 · `Deleted` · `N/A` · 경고 말)은 영어 한 벌이다.
그림 · 캡션 줄은 Excel에 내지 않는다(사용자 결정 U5) — 내용 줄이 없는 묶음(empty)은 행이 없다.
"""

import re
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import PurePath
from typing import Protocol, TypeVar

from app.sop.asis_groups import is_content_line, pick_visible_lines
from app.sop.change_summary import build_change_segments
from app.sop.constants import ASIS_SIDE, FRONT_KEY, TARGET_DELETED, TARGET_NA, TARGET_NODE, TOBE_SIDE
from app.sop.excel_export import format_kst
from app.sop.icon_rules import insert_icon_marks
from app.sop.mapping_rules import (
    STATE_ASSIGNED,
    STATE_EMPTY,
    STATE_PARTIAL,
    STATE_SPLIT,
    STATE_UNASSIGNED,
    SourceRef,
    Target,
    index_rows,
    read_group_state,
    resolve_targets,
)
from app.sop.numbering import get_content_start
from app.sop.segment import trim_blank_range
from app.sop.template_rules import is_old_format
from app.sop.sheet_model import (
    R_BANDS,
    R_COLUMN_KEYS,
    R_COLUMN_WIDTHS,
    R_HEADERS,
    R_PREVIEW_WIDTHS,
    R_SHARED_COLUMNS,
    SHEET_RESTRUCTURING,
    ChangeSegment,
    RowMeta,
    Sheet,
    SheetBand,
    SheetRow,
    find_shared_cols,
    make_row,
    make_sheet,
)
from app.sop.unchanged_rules import (
    STATE_CHANGED,
    CompareLine,
    TobeIndex,
    is_changed_without_justification,
    make_compare_line,
)

DELETED_TEXT, NA_TEXT = "Deleted", "N/A"  # 시스템 값 — 출력 언어와 상관없이 영어(D3)
# 바뀐 행인데 기계 조각이 없을 때(사람이 바뀜으로 뒤집었고 글은 같다)의 Change summary — 묶음 출력 언어로(옛 D12 문구)
REVISED_TEXT = {"en": "Revised", "ko": "수정"}
MAX_DESCRIPTION_CHARS = 300  # Simple Description 길이 — 넘으면 자르고 "…"(한 칸이 한 줄 요약으로 읽히게)
ELLIPSIS = "…"
_DUPLICATE_TAIL = re.compile(r"#\d+$")  # 묶음 열쇠 · 마디 경로의 `#2` 꼬리 — Excel에는 적힌 번호만

SHEET_DOCUMENTS, SHEET_INFO = "Documents", "Info"
D_HEADERS = ("Side", "Doc No.", "Ver.", "Title", "Kind", "Template score", "Warnings", "Plants", "Instruments")
D_COLUMN_WIDTHS = (8, 18, 8, 40, 8, 14, 40, 20, 20)
I_HEADERS = ("Item", "Value")
I_COLUMN_WIDTHS = (30, 60)
SIDE_TEXT = {ASIS_SIDE: "As-is", TOBE_SIDE: "To-be"}
WARNING_JOINER = " · "
AXIS_JOINER = "; "  # 공장 · 기기 이름 사이 — 이름 안에 쉼표가 있을 수 있어 쉼표를 쓰지 않는다
# 문서 경고 → 영어 짧은 말. 모르는 종류는 종류 코드 그대로 쓴다(새 경고가 말 없이 사라지지 않게)
WARNING_TEXTS: dict[str, Callable[[Mapping[str, object]], str]] = {
    "tracked_changes_accepted": lambda detail: f"Tracked changes accepted ({detail.get('total', 0)})",
    "no_output_language_lines": lambda _: "Other language only",
    "suspicious_section_number": lambda _: "Check section numbers",
    "duplicate_path": lambda _: "Repeated section numbers",
    "no_sections": lambda _: "No sections found",
}
OLD_FORMAT_TOBE_TEXT = "Old format kept as To-be"  # 옛 꼴 점수인데 To-be로 둔 문서(N05) — 저장된 경고가 아니라 점수로 붙인다


# --- To-be Step No. 꼴 (G15) ---


class StepNode(Protocol):
    @property
    def level(self) -> str: ...

    @property
    def label(self) -> str: ...

    @property
    def number_parts(self) -> Sequence[int | str]: ...


NodeT = TypeVar("NodeT", bound=StepNode)


def find_step_holder(node: NodeT, get_parent: Callable[[NodeT], NodeT | None]) -> NodeT | None:
    """묶음(줄 마디)을 품은 마디 — 자기가 줄 마디가 아니면 자기, 줄 마디면 가장 가까운 줄 마디 아닌 윗마디(없으면 None).

    Step No. 괄호 안(`B (Chapter 3)`의 `Chapter 3`)과 Excel 한 행에 묶는 대상 섹션(group_row_targets)이 같은 이 마디다.
    """
    current: NodeT | None = node
    while current is not None and current.level == "line":
        current = get_parent(current)
    return current


def _format_line_key(node: StepNode) -> str:
    """줄 마디의 열쇠 — `B` · `C-1`(적힌 글자 그대로, `#2` 꼬리 없음)."""
    return "-".join(str(part) for part in node.number_parts)


def format_step_no(node: NodeT, get_parent: Callable[[NodeT], NodeT | None]) -> str:
    """Excel To-be Step No. — 이 꼴은 여기 하나다(G15). 문서에 적힌 번호 그대로이고 `#2` 꼬리는 붙이지 않는다.

    SOP 조항 `6.1.2`, WI 단계 `Chapter 2, 2.1`, WI Chapter `Chapter 3`(단계가 있는 Chapter 자체도), 부분은 라벨 그대로
    (`Appendix 1` · `Document Information` …), 줄 마디(2단계) `B (Chapter 2, 2.1)` · 단계 없는 Chapter 아래 `B (Chapter 3)`.
    get_parent는 윗마디를 주는 길이다(DB 행은 parent_id로).
    """
    parts = list(node.number_parts)
    if node.level == "clause" and parts:
        return ".".join(str(part) for part in parts)
    if node.level == "chapter" and parts:
        return f"Chapter {parts[0]}"
    if node.level == "step" and len(parts) >= 2:
        return f"Chapter {parts[0]}, {'.'.join(str(part) for part in parts)}"
    if node.level == "line" and parts:
        letters = _format_line_key(node)
        holder = find_step_holder(node, get_parent)
        return f"{letters} ({format_step_no(holder, get_parent)})" if holder is not None else letters
    return node.label


def format_step_nos(nodes: Sequence[NodeT], get_parent: Callable[[NodeT], NodeT | None]) -> str:
    """한 행에 묶인 대상들(group_row_targets — 같은 섹션의 묶음들과 그 섹션 자신)의 Step No.(Q07-3, 사용자 결정 2026-12-09).

    대상이 하나면 format_step_no 그대로. 여럿이면 묶음 열쇠를 처음 나온 차례로 겹치지 않게 이어 `I, J (Chapter 3)` — 섹션 자신으로
    간 것이 섞여도 열쇠만 쓴다(`B (Chapter 3)`, 섹션 몫은 따로 쓰지 않는다). 묶음 없이 섹션뿐이면 그 섹션의 꼴.
    """
    if len(nodes) == 1:
        return format_step_no(nodes[0], get_parent)
    keys = list(dict.fromkeys(_format_line_key(node) for node in nodes if node.level == "line" and node.number_parts))
    holder = find_step_holder(nodes[0], get_parent)
    head = format_step_no(holder, get_parent) if holder is not None else ""
    if not keys:
        return head
    return f"{', '.join(keys)} ({head})" if head else ", ".join(keys)


# --- 앞에서 한 번 읽은 묶음 ---


@dataclass(frozen=True)
class SnapLine:
    """As-is 줄 하나(문서 차례) — 보이는 줄 · 내용 줄 판정(asis_groups)이 읽는 칸과 Simple Description 재료."""

    id: int
    kind: str
    lang: str
    text: str
    number_hidden_len: int
    is_noise: bool
    icon_tokens: tuple[Mapping[str, object], ...] = ()


@dataclass(frozen=True)
class SnapGroup:
    id: int
    key: str
    lines: tuple[SnapLine, ...]  # 그 묶음의 줄 전부(다른 언어 · 그림 줄 포함, 문서 차례)


@dataclass(frozen=True)
class SnapDocument:
    id: int
    side: str
    status: str
    kind: str
    doc_no: str
    version: str
    title: str
    file_name: str
    warnings: tuple[Mapping[str, object], ...] = ()
    groups: tuple[SnapGroup, ...] = ()  # As-is만, 묶음 차례
    # 공장 · 기기(N07) — 값 이름(목록 차례)과 출처. 이름이 비어 있으면 "공통"
    plant_names: tuple[str, ...] = ()
    instrument_names: tuple[str, ...] = ()
    axis_source: str | None = None
    template_score: int | None = None  # 템플릿 점수(N05, template_rules.score_template의 score) — 없으면 None
    # 묶음 차례가 튄 자리의 묶음 id(N16, asis_groups.find_order_breaks — 사람이 끈 것은 빠진다), 문서 차례. 남은 일 목록만 읽는다
    order_break_groups: tuple[int, ...] = ()


@dataclass(frozen=True)
class SnapNode:
    id: int
    document_id: int
    parent_id: int | None
    level: str
    label: str
    number_parts: tuple[int | str, ...]


@dataclass(frozen=True)
class SnapMapping:
    """매핑 행 — mapping_rules.MappingRow의 칸 + Excel이 쓰는 사람의 글."""

    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_node_id: int | None
    position: int
    justification_extra: str = ""  # 사람 Justification 전체(사용자 결정 2026-12-06 — 묶음 사유는 Info에만)
    unchanged_state: str | None = None  # 바뀌지 않음 실효 상태(N10, unchanged.judge_rows) — same | changed, 판정하지 않은 행은 None


@dataclass(frozen=True)
class BundleSnapshot:
    bundle_id: int
    code: str
    title: str
    output_lang: str
    default_justification: str
    documents: tuple[SnapDocument, ...]  # 묶음의 문서 전부(쪽 · 상태 가리지 않음, 올린 차례)
    nodes: Mapping[int, SnapNode]
    mappings: tuple[SnapMapping, ...]
    icon_names: Mapping[str, str] = field(default_factory=dict)  # MD5 → 토큰 이름(묶음 > 사전, 출력 언어) — Simple Description의 `[이름]`
    unnamed_icons: int = 0  # 묶음에 나온 아이콘 종류 가운데 이름 없는 수(N06) — Info 시트 · 남은 일
    # 매핑 대상 마디마다 견줄 To-be 줄(unchanged.CompareInputs.list_tobe_lines — 마디와 그 아래 전부) — Change summary 재료. 없는 마디는 빈 섹션
    tobe_lines: Mapping[int, Sequence[CompareLine]] = field(default_factory=dict)


def get_doc_label(document: SnapDocument) -> str:
    """문서 번호 칸 — doc_no, 없으면 파일 이름에서 확장자를 뗀 것."""
    return document.doc_no or PurePath(document.file_name).stem


# ASCII 숫자만 — `\d`는 다른 문자 체계의 숫자까지 잡고 `isdigit()`은 위 첨자(²)도 참이라 int()가 깨진다(받기가 500)
_DIGITS = re.compile(r"([0-9]+)")
_MAX_NUMBER_DIGITS = 30  # 더 긴 숫자 덩어리는 글로 견준다 — 문서 번호에 이보다 긴 수는 없고, 아주 긴 수는 int() 한도(4300자리)에 걸린다


def build_natural_key(text: str) -> tuple[tuple[int, int | str], ...]:
    """자연 차례 열쇠 — 숫자 덩어리는 수로 견준다(`SOP-9` < `SOP-10`), 글 덩어리는 대소문자를 가리지 않는다."""
    return tuple(
        (0, int(part)) if _DIGITS.fullmatch(part) and len(part) <= _MAX_NUMBER_DIGITS else (1, part.casefold())
        for part in _DIGITS.split(text)
        if part
    )


def list_ready(snapshot: BundleSnapshot, side: str) -> list[SnapDocument]:
    """한 쪽의 읽은 문서 — 문서 번호(없으면 파일 이름)의 자연 차례, 같으면 올린 차례. Restructuring과 Documents가 같은 차례다."""
    found = [document for document in snapshot.documents if document.side == side and document.status == "ready"]
    return sorted(found, key=lambda document: (build_natural_key(get_doc_label(document)), document.id))


# --- 묶음마다 풀기 ---


@dataclass(frozen=True)
class Run:
    """한 묶음 안에서 대상 집합이 같은 내용 줄이 이어진 구간 — targets는 그 첫 줄의 풀이(position 차례), line_targets는 줄마다의
    풀이(같은 대상이라도 줄마다 다른 매핑 행에서 왔을 수 있다 — 행의 사람 글은 이것을 모두 본다)."""

    lines: tuple[SnapLine, ...]
    targets: tuple[Target, ...]
    line_targets: tuple[tuple[Target, ...], ...]


@dataclass(frozen=True)
class ResolvedGroup:
    document: SnapDocument
    group: SnapGroup
    state: str  # mapping_rules.GROUP_STATES
    runs: tuple[Run, ...] = field(default_factory=tuple)  # empty 묶음은 빈 목록


def _get_target_set(targets: Iterable[Target]) -> frozenset[tuple[str, int | None]]:
    return frozenset((target.kind, target.node_id) for target in targets)


def resolve_groups(snapshot: BundleSnapshot) -> list[ResolvedGroup]:
    """As-is 문서(번호 차례) · 묶음 차례로 묶음마다 내용 줄을 풀어 구간과 상태를 낸다 — 진행 수 · 남은 일 · 행이 함께 쓴다."""
    by_source = index_rows(snapshot.mappings)
    resolved = []
    for document in list_ready(snapshot, ASIS_SIDE):
        for group in document.groups:
            content = [line for line, _ in pick_visible_lines(group.lines, snapshot.output_lang) if is_content_line(line)]
            per_line = [
                resolve_targets(SourceRef(line_id=line.id, group_id=group.id, document_id=document.id), by_source)
                for line in content
            ]
            runs: list[Run] = []
            for line, targets in zip(content, per_line, strict=True):
                if runs and _get_target_set(runs[-1].targets) == _get_target_set(targets):
                    last = runs[-1]
                    runs[-1] = Run(lines=(*last.lines, line), targets=last.targets, line_targets=(*last.line_targets, tuple(targets)))
                else:
                    runs.append(Run(lines=(line,), targets=tuple(targets), line_targets=(tuple(targets),)))
            resolved.append(ResolvedGroup(document=document, group=group, state=read_group_state(per_line), runs=tuple(runs)))
    return resolved


# --- 칸 글 ---


def build_simple_description(line: SnapLine, names: Mapping[str, str] | None = None) -> str:
    """구간 첫 줄의 글 — 번호를 떼고, 글 속 그림 자리에 `[이름]`(묶음 > 사전 이름, 없으면 `[icon]`), 앞뒤 빈 글자를 빼고
    MAX_DESCRIPTION_CHARS에서 "…"."""
    text = insert_icon_marks(line.text, line.icon_tokens, names or {}, start=get_content_start(line.text, line.number_hidden_len))
    kept = trim_blank_range(text, 0, len(text))
    text = text[kept[0]:kept[1]] if kept is not None else ""
    return text[:MAX_DESCRIPTION_CHARS] + ELLIPSIS if len(text) > MAX_DESCRIPTION_CHARS else text


def format_group_key(key: str) -> str:
    """As-is Step No. — 묶음 열쇠, `(front)`는 빈칸, `#2` 꼬리는 뗀다."""
    return "" if key == FRONT_KEY else _DUPLICATE_TAIL.sub("", key)


def _get_snap_parent(snapshot: BundleSnapshot) -> Callable[[SnapNode], SnapNode | None]:
    def get_parent(item: SnapNode) -> SnapNode | None:
        return snapshot.nodes.get(item.parent_id) if item.parent_id is not None else None

    return get_parent


def group_row_targets(targets: Sequence[Target], nodes: Mapping[int, SnapNode]) -> list[tuple[Target, ...]]:
    """구간 하나의 대상들을 Excel 행으로 나눈다 — 대상 섹션 하나에 한 행(Q07-3, 사용자 결정 2026-12-09 · D1 · N11-R1을 넓힘).

    같은 섹션의 묶음들(줄 마디)과 그 섹션 자신은 한 행(find_step_holder가 같은 마디), 다른 섹션 · Deleted · N/A · 모르는 마디는 대상마다
    한 행. 행 차례와 행 안 대상 차례는 처음 나온 차례(position)다. 이 판정은 여기 하나다(G15 — 행 · 남은 일 · Info가 함께 쓴다).
    """
    buckets: dict[tuple[str, int | None, int], list[Target]] = {}
    for at, target in enumerate(targets):
        node = nodes.get(target.node_id) if target.kind == TARGET_NODE and target.node_id is not None else None
        holder = find_step_holder(node, lambda item: nodes.get(item.parent_id) if item.parent_id is not None else None) if node is not None else None
        key = (TARGET_NODE, holder.id, -1) if holder is not None else (target.kind, target.node_id, at)
        buckets.setdefault(key, []).append(target)
    return [tuple(found) for found in buckets.values()]


def _build_target_cells(
    snapshot: BundleSnapshot, targets: Sequence[Target], tobe_docs: Mapping[int, SnapDocument]
) -> tuple[str, str, str]:
    """To-be Doc No. · Title · Step No. — 미배정은 빈칸, 삭제 `Deleted`, 범위 밖 `N/A`. 한 행에 묶인 대상(group_row_targets)은
    같은 문서 · 같은 섹션이라 Step No.만 format_step_nos로 잇는다."""
    if not targets:
        return "", "", ""
    target = targets[0]
    if target.kind == TARGET_DELETED:
        return DELETED_TEXT, "", DELETED_TEXT
    if target.kind == TARGET_NA:
        return NA_TEXT, "", NA_TEXT
    nodes = [
        node for node in (snapshot.nodes.get(item.node_id) for item in targets if item.kind == TARGET_NODE and item.node_id is not None)
        if node is not None
    ]
    document = tobe_docs.get(nodes[0].document_id) if nodes else None
    if not nodes or document is None:
        return "", "", ""
    return get_doc_label(document), document.title, format_step_nos(nodes, _get_snap_parent(snapshot))


def list_run_mappings(run: Run, target: Target, rows_by_id: Mapping[int, SnapMapping]) -> list[SnapMapping]:
    """구간의 줄들에게 그 대상을 준 매핑 행 전부 — 줄 차례, 같은 행은 한 번. 묶음 · 문서의 행과 줄 자신의 행이 섞일 수 있다."""
    key = (target.kind, target.node_id)
    found = dict.fromkeys(
        item.mapping_id for targets in run.line_targets for item in targets if (item.kind, item.node_id) == key
    )
    return [rows_by_id[mapping_id] for mapping_id in found if mapping_id in rows_by_id]


def join_distinct(texts: Iterable[str]) -> str:
    """빈 글을 빼고 같은 글은 한 번만, 차례대로 줄바꿈으로 잇는다 — 한 행에 든 여러 매핑 행의 사람 글."""
    return "\n".join(dict.fromkeys(text.strip() for text in texts if text.strip()))


@dataclass(frozen=True)
class RowSource:
    """Restructuring 자료 행 하나의 재료 — 구간 하나 × 대상 섹션 하나(group_row_targets — 같은 섹션의 묶음들은 한 행, 미배정 구간은 대상
    없음). covering은 그 구간의 줄들에게 그 대상들을 준 매핑 행 전부(list_run_mappings)다. 행의 칸 · Info · 남은 일이 모두 이것을 읽는다."""

    resolved: ResolvedGroup
    run: Run
    targets: tuple[Target, ...]
    covering: tuple[SnapMapping, ...]

    @property
    def target(self) -> Target | None:
        """행의 첫 대상(미배정이면 None) — 행 meta의 mapping_id와 Deleted · N/A 판정이 읽는다."""
        return self.targets[0] if self.targets else None

    @property
    def state(self) -> str | None:
        """행의 실효 상태 — 덮는 행 가운데 하나라도 바뀜이면 changed, 판정한 행이 있으면 same, 판정하지 않은 행(Deleted · N/A · 미배정)은 None."""
        states = [item.unchanged_state for item in self.covering if item.unchanged_state is not None]
        return STATE_CHANGED if STATE_CHANGED in states else states[0] if states else None

    @property
    def justification(self) -> str:
        """Justification 칸 글 — 덮는 행의 사람 사유를 모은 것(대상만 같고 행이 다른 줄의 글이 사라지지 않게)."""
        return join_distinct(item.justification_extra for item in self.covering)

    @property
    def lacks_justification(self) -> bool:
        """바뀐 행인데 칸의 사유가 빈가 — 남은 일 changedNoJustification · Info가 칸과 같은 기준으로 센다(판정 is_changed_without_justification)."""
        return is_changed_without_justification(self.state, self.justification)


def list_row_sources(snapshot: BundleSnapshot, resolved: Sequence[ResolvedGroup]) -> Iterator[RowSource]:
    """자료 행의 재료를 Excel 차례로 — build_restructuring_rows와 같은 차례 · 같은 수."""
    rows_by_id = {mapping.id: mapping for mapping in snapshot.mappings}
    for item in resolved:
        for run in item.runs:
            if not run.targets:
                yield RowSource(resolved=item, run=run, targets=(), covering=())
                continue
            for targets in group_row_targets(run.targets, snapshot.nodes):
                covering = dict.fromkeys(mapping for target in targets for mapping in list_run_mappings(run, target, rows_by_id))
                yield RowSource(resolved=item, run=run, targets=targets, covering=tuple(covering))


def count_changed_rows(sources: Iterable[RowSource]) -> tuple[int, int]:
    """(바뀐 자료 행 수, 그 가운데 Justification 칸이 빈 수) — Info 시트와 남은 일 목록이 함께 쓴다(RowSource.lacks_justification)."""
    found = list(sources)
    return sum(1 for item in found if item.state == STATE_CHANGED), sum(1 for item in found if item.lacks_justification)


class _ChangeContext:
    """Change summary 재료를 행마다 다시 짜지 않게 — As-is 줄은 줄마다, To-be는 대상 마디마다 한 번(TobeIndex)."""

    def __init__(self, snapshot: BundleSnapshot) -> None:
        self._snapshot = snapshot
        self._asis: dict[int, CompareLine] = {}
        self._tobe: dict[tuple[int, ...], TobeIndex] = {}

    def _get_asis(self, line: SnapLine) -> CompareLine:
        found = self._asis.get(line.id)
        if found is None:
            found = self._asis[line.id] = make_compare_line(
                line.id, line.lang, line.text, line.number_hidden_len, icon_tokens=line.icon_tokens, names=self._snapshot.icon_names,
            )
        return found

    def _get_tobe(self, node_ids: tuple[int, ...]) -> TobeIndex:
        found = self._tobe.get(node_ids)
        if found is None:
            found = self._tobe[node_ids] = TobeIndex(self._merge_tobe_lines(node_ids))
        return found

    def _merge_tobe_lines(self, node_ids: tuple[int, ...]) -> list[CompareLine]:
        """대상 마디들의 견줄 줄 — 하나면 그 마디의 줄, 여럿(한 행에 묶인 같은 섹션의 묶음들)이면 합친 것(같은 줄은 한 번). 섹션 자신이 섞이면
        섹션의 줄이 먼저다 — 그 아래 묶음의 줄을 이미 품는다."""
        if len(node_ids) == 1:
            return list(self._snapshot.tobe_lines.get(node_ids[0], ()))
        nodes = self._snapshot.nodes
        ordered = sorted(node_ids, key=lambda node_id: node_id in nodes and nodes[node_id].level == "line")
        lines: list[CompareLine] = []
        seen: set[int] = set()
        for node_id in ordered:
            for line in self._snapshot.tobe_lines.get(node_id, ()):
                if line.id is not None and line.id in seen:
                    continue
                if line.id is not None:
                    seen.add(line.id)
                lines.append(line)
        return lines

    def build_segments(self, source: RowSource) -> list[ChangeSegment]:
        """Change summary 조각(사용자 결정 2026-12-06) — 행의 실효 상태(RowSource.state)가 바뀜이면 구간의 줄과 대상 섹션 글을 견준 조각, 같음이면
        빈칸(U4). 대상이 마디가 아닌 행(Deleted · N/A)은 빈칸."""
        node_ids = tuple(target.node_id for target in source.targets if target.kind == TARGET_NODE and target.node_id is not None)
        if not node_ids or source.state != STATE_CHANGED:
            return []
        return build_change_segments(
            [self._get_asis(line) for line in source.run.lines], self._get_tobe(node_ids), output_lang=self._snapshot.output_lang,
        )


def build_restructuring_rows(snapshot: BundleSnapshot, resolved: Sequence[ResolvedGroup] | None = None) -> list[SheetRow]:
    """Restructuring 자료 행(머리 줄 없이) — 한 행은 As-is 번호 묶음 하나, 구간마다 대상 섹션 하나에 한 행(D1 · N11-R1, G1에서 넓힘 —
    같은 섹션의 묶음들로 간 구간은 한 행에 열쇠를 이어 `I, J (Chapter 3)`, group_row_targets · format_step_nos).

    Change summary는 기계가 계산한 조각(_ChangeContext.build_segments — 칸에 서식 있는 글로) — 바뀐 행인데 조각이 없으면(사람이 바뀜으로 뒤집었고
    글은 같다) 묶음 언어의 REVISED_TEXT. Justification은 RowSource.justification(덮는 매핑 행 전부의 사람 사유). 묶음 사유는 행에 넣지 않는다
    (Info에만, 사용자 결정 2026-12-06). resolved는 이미 푼 resolve_groups(없으면 여기서 푼다). meta는 화면만 읽는다: group_id · mapping_id(첫 줄의
    행, 미배정 행은 None) · shared_cols(같은 묶음의 윗행과 같은 칸 1 · 2 · 3 · 4 · 9, cells 자리 0부터). 파일에는 값을 그대로 쓴다(N11-R2).
    """
    tobe_docs = {document.id: document for document in list_ready(snapshot, TOBE_SIDE)}
    rows_by_id = {mapping.id: mapping for mapping in snapshot.mappings}
    changes = _ChangeContext(snapshot)
    change_col = R_COLUMN_KEYS.index("change") + 1
    revised = REVISED_TEXT.get(snapshot.output_lang, REVISED_TEXT["en"])
    rows: list[SheetRow] = []
    previous: list[str] | None = None
    last_group: int | None = None
    descriptions: dict[int, str] = {}
    for source in list_row_sources(snapshot, resolve_groups(snapshot) if resolved is None else resolved):
        group_id = source.resolved.group.id
        if group_id != last_group:
            previous, last_group = None, group_id
        first_line = source.run.lines[0]
        description = descriptions.get(first_line.id)
        if description is None:
            description = descriptions[first_line.id] = build_simple_description(first_line, snapshot.icon_names)
        target = source.target
        mapping = rows_by_id.get(target.mapping_id) if target is not None else None
        segments = changes.build_segments(source)
        is_revised = not segments and source.state == STATE_CHANGED and target is not None and target.kind == TARGET_NODE
        texts = [
            get_doc_label(source.resolved.document), source.resolved.document.version, format_group_key(source.resolved.group.key),
            description, *_build_target_cells(snapshot, source.targets, tobe_docs),
            revised if is_revised else "",  # 조각이 있으면 make_row가 조각 글로 채운다
            source.justification,
        ]
        row = make_row("group_start" if previous is None else "in_group", texts, segments={change_col: segments})
        shown = [cell.text for cell in row.cells]
        shared = find_shared_cols(shown, previous, (col - 1 for col in R_SHARED_COLUMNS))
        rows.append(row.model_copy(update={"meta": RowMeta(
            group_id=group_id, mapping_id=mapping.id if mapping is not None else None, shared_cols=shared,
        )}))
        previous = shown
    return rows


def build_restructuring_sheet(rows: Sequence[SheetRow]) -> Sheet:
    """첫 시트 — 머리 한 줄(굵게 · 고정 · 자동 거름) + 자료 행. 띠 As-is · To-be는 미리보기만 그린다."""
    return make_sheet(
        SHEET_RESTRUCTURING, R_COLUMN_WIDTHS, [make_row("header", R_HEADERS), *rows], freeze="A2",
        filter_columns=len(R_HEADERS), fit_widths=R_PREVIEW_WIDTHS,
        bands=[SheetBand(label=label, span=span, tone=tone) for label, span, tone in R_BANDS], column_keys=R_COLUMN_KEYS,
    )


# --- Documents · Info ---


def format_warnings(warnings: Iterable[Mapping[str, object]]) -> str:
    """문서 경고 → 영어 짧은 말을 ` · `로."""
    texts = []
    for warning in warnings:
        kind = str(warning.get("kind", ""))
        detail = warning.get("detail")
        maker = WARNING_TEXTS.get(kind)
        texts.append(maker(detail if isinstance(detail, Mapping) else {}) if maker is not None else kind)
    return WARNING_JOINER.join(text for text in texts if text)


def build_documents_sheet(snapshot: BundleSnapshot) -> Sheet:
    """Documents — 읽은 문서를 As-is 다음 To-be로. 공장 · 기기는 값 이름을 `; `로 잇는다(공통이면 빈칸). 템플릿 점수(N05)는 To-be에만
    쓰고, 옛 꼴 점수인 To-be에는 경고 말 `Old format kept as To-be`를 붙인다(판정 template_rules.is_old_format)."""
    rows = [make_row("header", D_HEADERS)]
    for side in (ASIS_SIDE, TOBE_SIDE):
        for document in list_ready(snapshot, side):
            is_tobe = side == TOBE_SIDE
            score = str(document.template_score) if is_tobe and document.template_score is not None else ""
            warnings = format_warnings(document.warnings)
            if is_tobe and is_old_format(document.template_score):
                warnings = WARNING_JOINER.join(text for text in (warnings, OLD_FORMAT_TOBE_TEXT) if text)
            rows.append(make_row("plain", [
                SIDE_TEXT[side], get_doc_label(document), document.version, document.title, document.kind, score,
                warnings, AXIS_JOINER.join(document.plant_names), AXIS_JOINER.join(document.instrument_names),
            ]).model_copy(update={"wrap": True}))
    return make_sheet(SHEET_DOCUMENTS, D_COLUMN_WIDTHS, rows, freeze="A2", filter_columns=len(D_HEADERS))


@dataclass(frozen=True)
class ExportCounts:
    """Info의 수 — 묶음(내용 줄이 있는 것)과 상태별 수, 행 가운데 Deleted · N/A."""

    groups: int
    assigned: int
    split: int
    partial: int
    unassigned: int
    deleted_rows: int
    na_rows: int


def count_export(resolved: Sequence[ResolvedGroup], rows: Sequence[SheetRow]) -> ExportCounts:
    states = [item.state for item in resolved if item.state != STATE_EMPTY]
    doc_no_col = R_COLUMN_KEYS.index("doc_no")
    return ExportCounts(
        groups=len(states), assigned=states.count(STATE_ASSIGNED), split=states.count(STATE_SPLIT),
        partial=states.count(STATE_PARTIAL), unassigned=states.count(STATE_UNASSIGNED),
        deleted_rows=sum(1 for row in rows if row.cells[doc_no_col].text == DELETED_TEXT),
        na_rows=sum(1 for row in rows if row.cells[doc_no_col].text == NA_TEXT),
    )


@dataclass(frozen=True)
class ExportStamp:
    exported_by: str
    exported_at: datetime
    app_version: str


def build_info_sheet(snapshot: BundleSnapshot, counts: ExportCounts, stamp: ExportStamp) -> Sheet:
    """Info — 두 열(항목 · 값). 끝 줄은 이름 없는 아이콘 종류 수(N06)."""
    changed_rows, changed_without_justification = count_changed_rows(list_row_sources(snapshot, resolve_groups(snapshot)))
    items: list[tuple[str, str]] = [
        ("Bundle", snapshot.code),
        ("Title", snapshot.title),
        ("Output language", snapshot.output_lang),
        ("Bundle justification", snapshot.default_justification),
        ("Exported at (KST)", format_kst(stamp.exported_at)),
        ("Exported by", stamp.exported_by),
        ("App version", stamp.app_version),
        ("Groups", str(counts.groups)),
        ("Assigned", str(counts.assigned)),
        ("Split", str(counts.split)),
        ("Partially assigned", str(counts.partial)),
        ("Unassigned", str(counts.unassigned)),
        ("Deleted rows", str(counts.deleted_rows)),
        ("N/A rows", str(counts.na_rows)),
        ("Changed rows", str(changed_rows)),
        ("Changed rows without justification", str(changed_without_justification)),
        ("Unnamed icons", str(snapshot.unnamed_icons)),
    ]
    rows = [make_row("header", I_HEADERS), *(make_row("plain", item).model_copy(update={"wrap": True}) for item in items)]
    return make_sheet(SHEET_INFO, I_COLUMN_WIDTHS, rows, freeze="A2")
