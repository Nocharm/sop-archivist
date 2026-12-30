"""결과 Excel의 행 짓기 — 묶음 하나를 앞에서 한 번 읽은 꼴(BundleSnapshot)에서 세 시트(Restructuring · Documents · Info)를 짓는다.
DB를 모르는 순수 계산이다(N11-R1). 읽기는 export.py가 한다.

한 곳에만 두는 판정(제품 명세 §3 G15): To-be Step No. 꼴 `format_step_no`(번호 없는 To-be 문단은 가장 가까운 윗 번호 문단의 것 — 사용자 결정
2026-12-10). 행은 구간(대상 집합이 같은 내용 줄)마다 하나이고 그 구간이 간 To-be를 모두 한 행에 담는다 — 묶음의 row_layout이 each면 대상
문단마다 한 행이다(사용자 결정 2026-12-30). 세 칸의 묶음과 글은 row_targets.py다.
물려받기와 문단 상태는 mapping_rules의 `resolve_targets` · `read_paragraph_state`를, 내용 줄은 paragraphs의 `is_content_line`(숨은 줄 · 그림 ·
캡션 · 표 자리 줄 제외)을, 구간 · 행 대상 묶기는 `row_groups`를, 사유 · 요약 없음은 `unchanged_rules.is_changed_without_justification` ·
`is_changed_without_summary`를 부른다(둘째 구현을 두지 않는다). Change summary는 사람이 넣은 글만 싣는다 — 여기서 계산하지 않는다.

내용 글(Simple Description)은 구간 첫 줄이고, 시스템 값(머리 · `Deleted` · 경고 말)은 영어 한 벌이다. 숨은 줄뿐인 문단과 내용 줄이
없는 문단(empty)은 행이 없다.
"""

import re
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from pathlib import PurePath

from app.sop.change_summary import cap_cell_text, join_place_texts, join_shown_summaries, join_summaries, list_shown_summaries
from app.sop.constants import ASIS_SIDE, PARAGRAPH_LABEL_KINDS, PICK_CHANGE_SUMMARY, PICK_FIELDS, PICK_JUSTIFICATION, ROW_LAYOUT_EACH, ROW_LAYOUT_ONE, SOURCE_DOCUMENT, SOURCE_PARAGRAPH, TARGET_DELETED, TARGET_LINE, TARGET_PARAGRAPH, TOBE_SIDE
from app.sop.excel_export import format_kst
from app.sop.icon_rules import insert_icon_marks
from app.sop.mapping_rules import (
    STATE_ASSIGNED,
    STATE_EMPTY,
    STATE_PARTIAL,
    STATE_SPLIT,
    STATE_UNASSIGNED,
    SourceRef,
    index_rows,
    read_paragraph_state,
    resolve_targets,
)
from app.sop.numbering import get_content_start
from app.sop.paragraphs import is_content_line, is_object_caption, is_object_kind
from app.sop.row_groups import RowTarget, Run, group_row_targets, join_justifications, list_covering_ids, split_runs
from app.sop.segment import trim_blank_range
from app.sop.template_rules import is_old_format
from app.sop.row_targets import TargetPlace, format_target_cells, group_targets, label_places
from app.sop.step_levels import build_step_levels, clamp_level, join_step_parts
from app.sop.sheet_model import (
    R_BANDS,
    R_COLUMN_KEYS,
    R_COLUMN_WIDTHS,
    R_DIVIDER_COLUMNS,
    R_HEADERS,
    R_PREVIEW_WIDTHS,
    R_SHARED_COLUMNS,
    SHEET_RESTRUCTURING,
    ChangeSegment,
    RowMeta,
    RowPlace,
    Sheet,
    SheetBand,
    SheetRow,
    TargetGroup,
    find_shared_cols,
    make_row,
    make_sheet,
)
from app.sop.unchanged_rules import (
    STATE_CHANGED,
    is_changed_without_justification,
    is_changed_without_summary,
    list_fill_fields,
)

_TEXT_COLUMNS = {name: R_COLUMN_KEYS.index("justification" if name == PICK_JUSTIFICATION else "change") for name in PICK_FIELDS}  # 두 칸의 자리(cells 0부터)
NO_ASIS_TEXT = "-"  # To-be에만 있는 행의 As-is 네 칸(사용자 결정 2026-12-11)
DELETED_TEXT = "Deleted"  # 시스템 값 — 출력 언어와 상관없이 영어(D3)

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
}
OLD_FORMAT_TOBE_TEXT = "Old format kept as To-be"  # 옛 꼴 점수인데 To-be로 둔 문서(N05) — 저장된 경고가 아니라 점수로 붙인다


# --- To-be Step No. 꼴 (G15) ---

KIND_CLAUSE, KIND_CHAPTER, KIND_STEP, KIND_LETTER, KIND_FRONT, KIND_APPENDIX, KIND_TITLE, KIND_NONE, KIND_TABLE, KIND_FIGURE = PARAGRAPH_LABEL_KINDS
_OBJECT_KINDS = (KIND_TABLE, KIND_FIGURE)  # 표 · 그림 오브젝트 — 이름(name)이 번호 자리다
# 글자 · 줄 앞 번호 문단이 괄호 안에 쓰는 윗 문단 — 번호 문단(조항 · Chapter · 단계 · 부록)과 WI 앞쪽 표 제목(글자 · 줄 앞 번호끼리는 윗 문단이 아니다)
_HOLDER_KINDS = (KIND_CLAUSE, KIND_CHAPTER, KIND_STEP, KIND_APPENDIX, KIND_TITLE)


@dataclass(frozen=True)
class StepParagraph:
    """Step No.를 짓는 문단의 칸 — doc_paragraphs 행(label · label_kind · level)과 대표 줄 제목(위에 번호 문단이 없는 번호 없는 문단의 글)."""

    label: str
    label_kind: str
    level: int
    title: str = ""
    name: str = ""  # 오브젝트(표 · 그림)의 이름 "Table 1" — 그 밖의 문단은 ""


class _Prefix(Sequence[StepParagraph]):
    """앞 n개만 보는 창 — 문단마다 앞 목록을 새로 잘라 복사하지 않는다(수천 문단 문서)."""

    def __init__(self, items: Sequence[StepParagraph], size: int) -> None:
        self._items, self._size = items, size

    def __len__(self) -> int:
        return self._size

    def __getitem__(self, index):  # noqa: ANN001, ANN204 -- Sequence 규약(정수만 쓴다)
        if not isinstance(index, int) or not -self._size <= index < self._size:
            raise IndexError(index)
        return self._items[index % self._size if index < 0 else index]


def _find_preceding(preceding: Sequence[StepParagraph], is_match: Callable[[StepParagraph], bool]) -> tuple[StepParagraph, Sequence[StepParagraph]] | None:
    """가장 가까운 윗 문단과 그 문단의 앞 목록 — 없으면 None."""
    for at in range(len(preceding) - 1, -1, -1):
        if is_match(preceding[at]):
            return preceding[at], _Prefix(preceding, at)
    return None


def _find_object_holder(preceding: Sequence[StepParagraph]) -> tuple[StepParagraph, Sequence[StepParagraph]] | None:
    """오브젝트 괄호의 번호 문단 — 오브젝트의 level은 만든 때의 원래 문단 + 1로 저장돼 원래 문단이 합쳐지면 낡는다. 그래서 level을 보지 않고
    바로 앞의 오브젝트 아닌 · 번호 있는 문단(원래 문단, 번호 없으면 그 위)을 고르고, 그것이 글자 · 줄 앞 번호면 그 문단의 괄호 문단(같은 규칙)."""
    for at in range(len(preceding) - 1, -1, -1):
        item = preceding[at]
        if item.label_kind == KIND_NONE or item.label_kind in _OBJECT_KINDS:
            continue
        if item.label_kind in _HOLDER_KINDS:
            return item, _Prefix(preceding, at)
        level = item.level
        return _find_preceding(_Prefix(preceding, at), lambda above, level=level: above.label_kind in _HOLDER_KINDS and above.level < level)
    return None


def list_step_parts(paragraph: StepParagraph, preceding: Sequence[StepParagraph]) -> list[str]:
    """Step No.의 마디 — 첫 마디가 이 문단의 자리, 나머지가 괄호 안(가까운 것부터). format_step_no와 format_line_step_no가 같은 마디를 쓴다."""
    kind, label = paragraph.label_kind, paragraph.label
    if kind in _OBJECT_KINDS:
        holder = _find_object_holder(preceding)
        return [paragraph.name, *list_step_parts(*holder)] if holder is not None else [paragraph.name]
    if kind == KIND_STEP:
        return [f"Chapter {label.split('.')[0]}, {label}"]
    if kind in (KIND_LETTER, KIND_FRONT):
        holder = _find_preceding(preceding, lambda item: item.label_kind in _HOLDER_KINDS and item.level < paragraph.level)
        return [label, *list_step_parts(*holder)] if holder is not None else [label]
    if kind == KIND_NONE:
        above = _find_preceding(preceding, lambda item: item.label_kind not in (KIND_NONE, *_OBJECT_KINDS))
        if paragraph.name:  # 사람이 넣은 이름(L-name) — 이름 + 윗 번호 문단, 없으면 이름만
            return [paragraph.name, *list_step_parts(*above)] if above is not None else [paragraph.name]
        return list_step_parts(*above) if above is not None else [paragraph.title]
    return [label]


def format_line_step_no(markers: Sequence[str], paragraph: StepParagraph, preceding: Sequence[StepParagraph]) -> str:
    """줄 대상(같은 To-be 문단의 줄 묶음)의 Step No. — 번호 있는 줄의 표지(`1)`, 문서 차례)를 쉼표로 잇고 그 문단의 자리를 괄호에 쉼표 꼴로
    편다: `1), 2) (B, Chapter 2, 2.1)`(사용자 결정 2026-12-10, 줄 단위 매핑 설계 §5.2 L-step). 번호 없는 줄은 표지를 내지 않고, 표지가
    하나도 없으면 문단의 Step No.(format_step_no) 그대로다."""
    shown = [marker for marker in markers if marker]
    parts = [part for part in list_step_parts(paragraph, preceding) if part]
    if not shown:
        return join_step_parts(parts) if parts else ""
    head = ", ".join(shown)
    return f"{head} ({', '.join(parts)})" if parts else head


def format_step_no(paragraph: StepParagraph, preceding: Sequence[StepParagraph]) -> str:
    """Excel To-be Step No. — 이 꼴은 여기 하나다(G15). 문서에 적힌 번호 그대로이고 `#2` 꼬리는 없다. preceding은 같은 문서에서 이 문단 앞의
    문단 전부(문서 차례).

    조항 `6.1.2` · Chapter `Chapter 3` · 단계 `Chapter 2, 2.1` · 부록 · 부분 제목은 label 그대로, 글자 `B (Chapter 2, 2.1)` · 줄 앞 번호
    `1 (6.1.2)`는 가장 가까운 윗 번호 문단을 괄호에. 번호 없는 문단(문단 조작으로 생긴 것)은 가장 가까운 윗 번호 문단의 Step No. — 없으면
    대표 줄 제목(사용자 결정 2026-12-10). 표 · 그림 오브젝트는 `Table 1 (6.1.1)` · `Figure 3 (Chapter 2, 2.1)` — 이름과 글자 문단처럼 찾은 윗
    번호 문단(원래 문단이 글자 B여도 괄호가 겹치지 않게 그 위 단계), 없으면 이름만(설계 2026-12-10 T-excel). 두 쪽 같은 꼴이고, 번호 없는
    문단 · 글자 문단은 오브젝트를 윗 문단으로 보지 않는다.
    """
    return join_step_parts(list_step_parts(paragraph, preceding))


def list_step_levels(markers: Sequence[str], paragraph: StepParagraph, preceding: Sequence[StepParagraph]) -> tuple[str, ...]:
    """To-be Step No.를 줄여 쓸 수 있는 글 전부 — 첫째가 전체 글(format_line_step_no)이다."""
    full = format_line_step_no(markers, paragraph, preceding)
    return build_step_levels(full, list_step_parts(paragraph, preceding), has_markers=any(markers))


# --- 앞에서 한 번 읽은 묶음 ---


@dataclass(frozen=True)
class SnapLine:
    """As-is 줄 하나(문서 차례) — 내용 줄 판정(paragraphs.is_content_line)이 읽는 칸과 Simple Description 재료."""

    id: int
    kind: str
    lang: str
    text: str
    number_hidden_len: int
    hidden: bool
    icon_tokens: tuple[Mapping[str, object], ...] = ()
    table_index: int | None = None  # 오브젝트의 캡션 판정(paragraphs.is_object_caption)이 읽는다


@dataclass(frozen=True)
class SnapParagraph:
    """문단 하나 — 두 쪽 같은 꼴. lines는 As-is만 싣는다(To-be는 견줄 줄을 target_lines가 따로 든다)."""

    id: int
    label: str
    label_kind: str
    level: int
    title: str  # 대표 줄 글에서 번호를 뺀 것(paragraph_store.ParagraphView.title)
    order_break: bool = False  # 번호 튐 ⚠
    lines: tuple[SnapLine, ...] = ()  # 그 문단의 줄 전부(숨은 줄 · 그림 줄 포함, 문서 차례)
    name: str = ""  # 오브젝트(표 · 그림)의 이름 — Step No. · Simple Description이 쓴다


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
    paragraphs: tuple[SnapParagraph, ...] = ()  # 읽은 문서의 문단, 문서 차례
    # 공장 · 기기(N07) — 값 이름(목록 차례)과 출처. 이름이 비어 있으면 "공통"
    plant_names: tuple[str, ...] = ()
    instrument_names: tuple[str, ...] = ()
    axis_source: str | None = None
    template_score: int | None = None  # 템플릿 점수(N05, template_rules.score_template의 score) — 없으면 None


@dataclass(frozen=True)
class SnapMapping:
    """매핑 행 — mapping_rules.MappingRow의 칸 + Excel이 쓰는 사람의 글."""

    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_paragraph_id: int | None
    position: int
    justification_extra: str = ""  # 사람 Justification 전체(사용자 결정 2026-12-06 — 묶음 사유는 Info에만)
    change_summary: str = ""  # 사람이 넣은 Change summary(비교 · AI · Pick list · 직접)
    change_summary_segments: tuple[ChangeSegment, ...] = ()  # 비교에서 넣고 고치지 않은 글의 조각 — Excel이 서식 있는 글로 쓴다
    unchanged_state: str | None = None  # 바뀌지 않음 실효 상태(N10, unchanged.judge_rows) — same | changed, 판정하지 않은 행은 None
    step_level: int = 0  # 고른 To-be Step No. 단계(step_levels.py) — 0이 전체
    target_line_id: int | None = None  # 줄 대상의 To-be 줄(0019) — Excel의 줄 대상 풀이는 스텝 3(Task 3.2)


@dataclass(frozen=True)
class SnapTargetLine:
    """줄 대상이 가리키는 To-be 줄의 자리 — 지금 문단 · 줄 머리 표지(paragraph_store.LineView.marker) · 문서 차례(order_index)."""

    paragraph_id: int
    marker: str
    order: int


@dataclass(frozen=True)
class SnapMark:
    """Excel에 실은 To-be 문단(새로 더함) 하나 = 행 하나 — 문단째든 새 줄이든 자리는 그 문단이다. 글은 사람이 남긴 것(tobe_marks 카드)."""

    mapping_id: int
    paragraph_id: int
    justification: str = ""
    change_summary: str = ""
    change_summary_segments: tuple[ChangeSegment, ...] = ()
    step_level: int = 0

    @property
    def lacks_justification(self) -> bool:
        return is_changed_without_justification(STATE_CHANGED, self.justification)

    @property
    def lacks_change_summary(self) -> bool:
        return is_changed_without_summary(STATE_CHANGED, self.change_summary)


@dataclass(frozen=True)
class BundleSnapshot:
    bundle_id: int
    code: str
    title: str
    output_lang: str
    default_justification: str
    documents: tuple[SnapDocument, ...]  # 묶음의 문서 전부(쪽 · 상태 가리지 않음, 올린 차례)
    mappings: tuple[SnapMapping, ...]
    icon_names: Mapping[str, str] = field(default_factory=dict)  # MD5 → 토큰 이름(묶음 > 사전, 출력 언어) — Simple Description의 `[이름]`
    unnamed_icons: int = 0  # 묶음에 나온 아이콘 종류 가운데 이름 없는 수(N06) — Info 시트 · 남은 일
    # 줄 대상의 To-be 줄마다 자리(줄 단위 매핑 설계 §5.6) — 행 묶음 · Step No. 표지 · 문단 채우기. 없는 줄(지워진 줄)은 빠진다
    tobe_line_places: Mapping[int, SnapTargetLine] = field(default_factory=dict)
    marks: tuple[SnapMark, ...] = ()  # Excel에 실은 To-be 문단(새로 더함)
    revision: int = 0  # 이 장면을 읽은 때의 묶음 revision — 미리보기와 받은 파일이 같은 것인지 화면이 견준다
    row_layout: str = ROW_LAYOUT_EACH  # 행 묶기(constants.ROW_LAYOUTS) — 묶음의 값은 export.py가 싣는다
    remaining_tobe: int = 0  # 싣지도 빼지도 않은 To-be 문단 수(tobe_coverage.list_remaining) — 남은 일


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


# --- 문단마다 풀기 ---


@dataclass(frozen=True)
class ResolvedParagraph:
    document: SnapDocument
    paragraph: SnapParagraph
    state: str  # mapping_rules.PARAGRAPH_STATES
    runs: tuple[Run[SnapLine], ...] = field(default_factory=tuple)  # empty 문단은 빈 목록


def resolve_paragraphs(snapshot: BundleSnapshot) -> list[ResolvedParagraph]:
    """As-is 문서(번호 차례) · 문단 차례로 문단마다 내용 줄을 풀어 구간과 상태를 낸다 — 진행 수 · 남은 일 · 행이 함께 쓴다. 숨은 줄은 내용 줄이
    아니라서 줄이 모두 숨은 문단은 empty(행 없음)다."""
    by_source = index_rows(snapshot.mappings)
    line_paragraph = {line_id: place.paragraph_id for line_id, place in snapshot.tobe_line_places.items()}
    resolved = []
    for document in list_ready(snapshot, ASIS_SIDE):
        for paragraph in document.paragraphs:
            in_object = is_object_kind(paragraph.label_kind)
            content = [line for line in paragraph.lines if is_content_line(line, object_paragraph=in_object)]
            per_line = [
                resolve_targets(SourceRef(line_id=line.id, paragraph_id=paragraph.id, document_id=document.id), by_source, line_paragraph)
                for line in content
            ]
            runs = split_runs(zip(content, per_line, strict=True))
            resolved.append(ResolvedParagraph(document=document, paragraph=paragraph, state=read_paragraph_state(per_line), runs=tuple(runs)))
    return resolved


# --- 칸 글 ---


def build_simple_description(line: SnapLine, names: Mapping[str, str] | None = None) -> str:
    """구간 첫 줄의 글 — 번호를 떼고, 글 속 그림 자리에 `[이름]`(묶음 > 사전 이름, 없으면 `[icon]`), 앞뒤 빈 글자를 뺀다. 줄이지 않는다
    (사용자 결정 2026-12-15 — 원문이 끝까지 Excel에 가야 한다, 화면은 접어 보이고 Show more로 편다). Excel 칸 한계를 넘는 글은 make_row가
    한계에서 자르고 칸에 over_limit을 단다."""
    text = insert_icon_marks(line.text, line.icon_tokens, names or {}, start=get_content_start(line.text, line.number_hidden_len))
    kept = trim_blank_range(text, 0, len(text))
    text = text[kept[0]:kept[1]] if kept is not None else ""
    return text


def build_object_description(paragraph: SnapParagraph, output_lang: str, names: Mapping[str, str] | None = None) -> str:
    """오브젝트 행의 Simple Description — 캡션(출력 언어 → 다른 언어, 보이는 것 먼저), 없으면 이름. 캡션의 "Table 1."은 문단 번호가
    아니라 떼지 않는다(number_hidden_len을 보지 않는다)."""
    captions = [line for line in paragraph.lines if is_object_caption(paragraph.label_kind, line) and line.text.strip()]
    if not captions:
        return paragraph.name
    caption = min(captions, key=lambda line: (line.hidden, line.lang != output_lang))
    return build_simple_description(replace(caption, number_hidden_len=0), names)


class StepPlaces:
    """한 쪽 문단마다 (문서, Step No.) — To-be는 대상 칸이, As-is는 오브젝트 행의 Step No. 칸이 읽는다. Step No.는 문서 차례의 앞 문단들로
    format_step_no 하나가 짓고 문단마다 한 번만 센다."""

    def __init__(self, snapshot: BundleSnapshot, side: str = TOBE_SIDE) -> None:
        self._where: dict[int, tuple[SnapDocument, int]] = {}
        self._steps: dict[int, list[StepParagraph]] = {}
        self._document_order: dict[int, int] = {}
        for document in list_ready(snapshot, side):
            self._document_order[document.id] = len(self._document_order)
            self._steps[document.id] = [
                StepParagraph(label=item.label, label_kind=item.label_kind, level=item.level, title=item.title, name=item.name)
                for item in document.paragraphs
            ]
            for at, paragraph in enumerate(document.paragraphs):
                self._where[paragraph.id] = (document, at)
        self._cache: dict[int, str] = {}
        self._levels: dict[int, tuple[str, ...]] = {}

    def find_document(self, paragraph_id: int) -> SnapDocument | None:
        found = self._where.get(paragraph_id)
        return found[0] if found is not None else None

    def get_order(self, paragraph_id: int) -> tuple[int, int]:
        """(문서 차례, 문단 차례)."""
        document, at = self._where[paragraph_id]
        return self._document_order[document.id], at

    def get_step_no(self, paragraph_id: int) -> str:
        found = self._cache.get(paragraph_id)
        if found is None:
            document, at = self._where[paragraph_id]
            steps = self._steps[document.id]
            found = self._cache[paragraph_id] = format_step_no(steps[at], _Prefix(steps, at))
        return found

    def get_step_levels(self, paragraph_id: int, markers: Sequence[str] = ()) -> tuple[str, ...]:
        """Step No.와 그 윗 단계(list_step_levels) — 줄 표지가 없으면 문단의 것(캐시)."""
        found = None if any(markers) else self._levels.get(paragraph_id)
        if found is None:
            document, at = self._where[paragraph_id]
            steps = self._steps[document.id]
            found = list_step_levels(markers, steps[at], _Prefix(steps, at))
            if not any(markers):
                self._levels[paragraph_id] = found
        return found


def _find_target_place(part: "RowPart", places: StepPlaces, line_places: Mapping[int, SnapTargetLine]) -> TargetPlace | None:
    """행이 담은 To-be 하나의 자리 — 삭제 · 읽지 않은 문서면 None. 줄 묶음의 Step No.는 줄 표지까지(format_line_step_no)."""
    target = part.target
    document = places.find_document(target.paragraph_id) if target.paragraph_id is not None else None
    if target.paragraph_id is None or document is None:
        return None
    markers = [line_places[line_id].marker for line_id in target.line_ids] if target.kind == TARGET_LINE else []
    levels = places.get_step_levels(target.paragraph_id, markers)
    level = clamp_level(part.step_level, levels)
    return TargetPlace(
        order=places.get_order(target.paragraph_id), document_id=document.id, doc_no=get_doc_label(document), title=document.title,
        step_no=levels[level], paragraph_id=target.paragraph_id, card_id=part.card_id, levels=levels, level=level,
    )


def _build_target_cells(
    parts: Sequence["RowPart"], places: StepPlaces, line_places: Mapping[int, SnapTargetLine],
) -> tuple[tuple[str, str, str], list[TargetGroup]]:
    """To-be Doc No. · Title · Step No. 칸 글과 화면이 그릴 묶음 — 미배정은 빈칸, 삭제는 `Deleted`(범위 밖은 숨김이라 행이 없다)."""
    if any(part.target.kind == TARGET_DELETED for part in parts):  # Deleted는 늘 제 행이다(list_row_sources)
        return (DELETED_TEXT, "", DELETED_TEXT), []
    groups = group_targets(filter(None, (_find_target_place(part, places, line_places) for part in parts)))
    return format_target_cells(groups), groups


@dataclass(frozen=True)
class SplitTexts:
    """글 칸이 나뉜 행의 두 모습 — 화면은 To-be마다 한 줄(groups · places), Excel은 칸 하나의 글(cells — 글 뒤에 To-be 이름)."""

    groups: list[TargetGroup]
    places: list[RowPlace]
    cells: dict[str, tuple[str, list[ChangeSegment]]]


def _split_texts(source: "RowSource", places: StepPlaces, line_places: Mapping[int, SnapTargetLine]) -> SplitTexts:
    """나뉜 칸(source.mixed_fields)의 글을 To-be 차례로 — 같은 문단이면 문단째 보낸 것이 먼저, 그다음 줄 차례다. 자리를 모르는 곳(읽지 않은 문서)의
    글은 끝에 이름 없이 남긴다."""
    def get_order(item: tuple[RowPart, TargetPlace | None]) -> tuple:
        part, place = item
        return (place is None, place.order if place is not None else (0, 0), [line_places[line_id].order for line_id in part.target.line_ids])

    listed = sorted(((part, _find_target_place(part, places, line_places)) for part in source.parts), key=get_order)
    labels = iter(label_places([place for _, place in listed if place is not None]))
    named = [(part, place, next(labels) if place is not None else "") for part, place in listed]
    texts = {name: [part.read_shown(name) for part, _, _ in named] for name in source.mixed_fields}
    return SplitTexts(
        groups=[group_targets([place])[0] if place is not None else TargetGroup(docs=[], steps=[]) for _, place, _ in named],
        places=[
            RowPlace(
                card_id=part.card_id, texts={_TEXT_COLUMNS[name]: found[at][0].strip() for name, found in texts.items()},
                segments={_TEXT_COLUMNS[name]: found[at][1] for name, found in texts.items() if found[at][1]},
            )
            for at, (part, _, _) in enumerate(named)
        ],
        cells={name: join_place_texts((*shown, label) for shown, (_, _, label) in zip(found, named, strict=True)) for name, found in texts.items()},
    )


def list_run_mappings(run: Run[SnapLine], target: RowTarget, rows_by_id: Mapping[int, SnapMapping]) -> list[SnapMapping]:
    """구간의 줄들에게 그 행 대상을 준 매핑 행 전부 — 판정은 row_groups.list_covering_ids."""
    return [rows_by_id[mapping_id] for mapping_id in list_covering_ids(run.line_targets, target) if mapping_id in rows_by_id]


def _read_state(covering: Iterable[SnapMapping]) -> str | None:
    """덮는 행 가운데 하나라도 바뀜이면 changed, 판정한 행이 있으면 same, 판정하지 않은 행뿐이면 None."""
    states = [item.unchanged_state for item in covering if item.unchanged_state is not None]
    return STATE_CHANGED if STATE_CHANGED in states else states[0] if states else None


@dataclass(frozen=True)
class RowPart:
    """행이 담은 To-be 하나 — covering은 그 구간의 줄들에게 그 대상을 준 매핑 행 전부(list_run_mappings)다. 글을 고치는 단위(카드)와 같다."""

    target: RowTarget
    covering: tuple[SnapMapping, ...]

    @property
    def card_id(self) -> int | None:
        """이 To-be의 카드를 부르는 매핑 행(row_groups.RowCard.id와 같은 값) — 문서째 매핑뿐이면 문서 전체가 바뀌어 고치지 못하니 None."""
        return min((item.id for item in self.covering if item.source_kind != SOURCE_DOCUMENT), default=None)

    @property
    def step_level(self) -> int:
        """고른 Step No. 단계 — 카드를 부르는 행의 것. 뒤에 같은 곳으로 더 보낸 줄이 이미 고른 표기를 되돌리지 않는다."""
        return next((item.step_level for item in self.covering if item.id == self.card_id), 0)

    def read_shown(self, name: str) -> tuple[str, list[ChangeSegment]]:
        """이 To-be의 글(PICK_FIELDS의 칸 하나)과 조각 — 카드(row_cards.CardContext.build_out)와 같은 셈이라 글쓰기 창이 보이는 글과 같다."""
        if name == PICK_JUSTIFICATION:
            return join_justifications((item.source_kind, item.justification_extra) for item in self.covering), []
        return join_shown_summaries(_read_state(self.covering), ((item.change_summary, item.change_summary_segments) for item in self.covering))


@dataclass(frozen=True)
class RowSource:
    """Restructuring 자료 행 하나의 재료 — 구간 하나와 그 행이 담은 To-be들(parts — 한 행에 모으기면 여럿, To-be마다 한 행이면 하나, 미배정
    구간은 없음). 행의 칸 · Info · 남은 일이 모두 이것을 읽는다."""

    resolved: ResolvedParagraph
    run: Run[SnapLine]
    parts: tuple[RowPart, ...]

    @property
    def targets(self) -> tuple[RowTarget, ...]:
        return tuple(part.target for part in self.parts)

    @property
    def covering(self) -> tuple[SnapMapping, ...]:
        """이 행의 To-be들을 준 매핑 행 전부 — 같은 행은 한 번."""
        return tuple({item.id: item for part in self.parts for item in part.covering}.values())

    @property
    def state(self) -> str | None:
        """행의 실효 상태 — To-be 하나라도 바뀜이면 changed, 판정하지 않은 행(Deleted · 미배정)은 None."""
        return _read_state(self.covering)

    @property
    def justification(self) -> str:
        """Justification 칸 글 — 덮는 행의 사람 사유를 모은 것(대상만 같고 행이 다른 줄의 글이 사라지지 않게). 이은 글은 칸 글 상한에서 자른다."""
        return cap_cell_text(join_justifications((item.source_kind, item.justification_extra) for item in self.covering))

    @property
    def lacks_justification(self) -> bool:
        """바뀐 행인데 칸의 사유가 빈가 — 남은 일 changedNoJustification · Info가 칸과 같은 기준으로 센다(판정 is_changed_without_justification)."""
        return is_changed_without_justification(self.state, self.justification)

    @property
    def change_summary(self) -> tuple[str, list[ChangeSegment]]:
        """Change summary 칸 — 사람이 넣은 글만(사용자 결정 2026-12-11). 덮는 행의 다른 글을 줄바꿈으로 잇고, 비교에서 넣어 서식이 남은 글이 있으면
        조각으로 낸다(없으면 빈 목록 — 평문). 무엇을 보이는지는 To-be마다의 상태로 따로 정한다(change_summary.list_shown_summaries)."""
        return join_summaries(
            shown for part in self.parts
            for shown in list_shown_summaries(_read_state(part.covering), ((item.change_summary, item.change_summary_segments) for item in part.covering))
        )

    @property
    def card_ids(self) -> list[int]:
        """이 행이 덮는 카드 전부 — 글을 고치면 모두에 쓴다. 비면 고칠 수 없는 행이다."""
        return list(dict.fromkeys(part.card_id for part in self.parts if part.card_id is not None))

    @property
    def card_id(self) -> int | None:
        """이 행을 부르는 카드 — card_ids의 첫째."""
        return next(iter(self.card_ids), None)

    @property
    def edit_fields(self) -> tuple[str, ...]:
        """사람이 고칠 수 있는 칸 — Deleted(상태 없음)는 Change summary가 없다."""
        if self.card_id is None:
            return ()
        return (PICK_JUSTIFICATION,) if self.state is None else (PICK_CHANGE_SUMMARY, PICK_JUSTIFICATION)

    @property
    def mixed_fields(self) -> tuple[str, ...]:
        """To-be마다 글이 달라 나누는 칸 — 칸마다 따로 정하고, 쓰지 않은 곳도 다른 것으로 친다(사용자 결정 2026-12-31). 나누기 판정은 여기 하나다(G15)."""
        return tuple(name for name in (PICK_CHANGE_SUMMARY, PICK_JUSTIFICATION) if len({part.read_shown(name)[0].strip() for part in self.parts}) > 1)

    @property
    def fill_fields(self) -> tuple[str, ...]:
        """바뀌지 않은 행 채우기가 채울 빈 칸(판정 unchanged_rules.list_fill_fields)."""
        return list_fill_fields(self.state, self.change_summary[0], self.justification) if self.card_id is not None else ()

    @property
    def lacks_change_summary(self) -> bool:
        """바뀐 행인데 넣은 Change summary가 없나 — 남은 일 changedNoSummary(판정 is_changed_without_summary)."""
        return is_changed_without_summary(self.state, self.change_summary[0])


def list_missing_fields(row: "RowSource | SnapMark") -> tuple[str, ...]:
    """써야 하는데 빈 칸 — 표의 주황 점 · "빈 칸만" · Enter가 갈 다음 칸이 읽는다. 남은 일의 두 칸과 같은 판정이다."""
    missing = ((PICK_CHANGE_SUMMARY, row.lacks_change_summary), (PICK_JUSTIFICATION, row.lacks_justification))
    return tuple(name for name, is_missing in missing if is_missing)


def _list_missing_cols(row: "RowSource | SnapMark") -> list[int]:
    return [_TEXT_COLUMNS[name] for name in list_missing_fields(row)]


def list_row_sources(snapshot: BundleSnapshot, resolved: Sequence[ResolvedParagraph]) -> Iterator[RowSource]:
    """자료 행의 재료를 Excel 차례로 — build_restructuring_rows와 같은 차례 · 같은 수. 한 행에 모으기(ROW_LAYOUT_ONE)여도 Deleted는 제 행이다."""
    rows_by_id = {mapping.id: mapping for mapping in snapshot.mappings}
    for item in resolved:
        for run in item.runs:
            parts = [
                RowPart(target=target, covering=tuple(list_run_mappings(run, target, rows_by_id)))
                for target in group_row_targets(run.targets, snapshot.tobe_line_places)
            ]
            if not parts:  # 미배정 — 대상이 모두 자리를 모르는 줄이어도 행을 잃지 않는다
                yield RowSource(resolved=item, run=run, parts=())
                continue
            together = [part for part in parts if part.target.kind != TARGET_DELETED] if snapshot.row_layout == ROW_LAYOUT_ONE else []
            if together:
                yield RowSource(resolved=item, run=run, parts=tuple(together))
            for part in parts:
                if part not in together:
                    yield RowSource(resolved=item, run=run, parts=(part,))


def count_changed_rows(sources: Iterable[RowSource]) -> tuple[int, int]:
    """(바뀐 자료 행 수, 그 가운데 Justification 칸이 빈 수) — Info 시트와 남은 일 목록이 함께 쓴다(RowSource.lacks_justification)."""
    found = list(sources)
    return sum(1 for item in found if item.state == STATE_CHANGED), sum(1 for item in found if item.lacks_justification)


def insert_added_rows(rows: Sequence[SheetRow], snapshot: BundleSnapshot) -> list[SheetRow]:
    """As-is 행 사이에 To-be에만 있는 행을 끼운다(새로 더함 설계 §9) — 닻은 같은 To-be 문서에서 그 문단이나 그 앞을 받은 행 가운데 To-be 차례가
    가장 뒤인 것(같으면 시트의 마지막 행)이고, 그 행의 As-is 문단 묶음이 끝난 뒤에 넣는다. 같은 닻이면 To-be 차례, 닻이 없으면 시트 끝."""
    order = {
        paragraph.id: (doc_at, at)
        for doc_at, document in enumerate(list_ready(snapshot, TOBE_SIDE)) for at, paragraph in enumerate(document.paragraphs)
    }
    marks = sorted((mark for mark in snapshot.marks if mark.paragraph_id in order), key=lambda mark: order[mark.paragraph_id])
    if not marks:
        return list(rows)
    group_end: list[int] = [0] * len(rows)  # 행마다 그 As-is 문단 묶음의 마지막 행
    received: dict[int, list[tuple[int, int]]] = {}  # To-be 문서 차례 → (받은 문단 차례, 행) — 행 차례로 쌓인다
    for at in range(len(rows) - 1, -1, -1):
        meta, below = rows[at].meta, rows[at + 1].meta if at + 1 < len(rows) else None
        is_last = below is None or meta is None or below.paragraph_id != meta.paragraph_id
        group_end[at] = at if is_last else group_end[at + 1]
        for paragraph_id in {item for group in (meta.groups if meta is not None else ()) for step in group.steps for item in step.paragraph_ids}:
            doc_at, paragraph_at = order[paragraph_id]
            received.setdefault(doc_at, []).append((paragraph_at, at))
    places = StepPlaces(snapshot)
    after: dict[int, list[SheetRow]] = {}
    for mark in marks:
        doc_at, paragraph_at = order[mark.paragraph_id]
        anchor = max((found for found in received.get(doc_at, ()) if found[0] <= paragraph_at), default=None)
        after.setdefault(group_end[anchor[1]] if anchor is not None else len(rows) - 1, []).append(_build_added_row(mark, places))
    merged = [*after.pop(-1, [])]  # As-is 행이 하나도 없는 시트
    for at, row in enumerate(rows):
        merged.append(row)
        merged.extend(after.get(at, ()))
    return merged


def _build_added_row(mark: SnapMark, places: StepPlaces) -> SheetRow:
    """To-be에만 있는 행 — As-is 네 칸은 "-", 새 줄의 행도 Step No.는 그 문단의 것이다."""
    target = RowTarget(kind=TARGET_PARAGRAPH, paragraph_id=mark.paragraph_id, line_ids=(), mapping_id=mark.mapping_id)
    row = SnapMapping(mark.mapping_id, SOURCE_PARAGRAPH, mark.paragraph_id, TARGET_PARAGRAPH, mark.paragraph_id, 0, step_level=mark.step_level)
    cells, groups = _build_target_cells([RowPart(target=target, covering=(row,))], places, {})
    texts = [*[NO_ASIS_TEXT] * 4, *cells, mark.change_summary, mark.justification]
    row = make_row("group_start", texts, segments={R_COLUMN_KEYS.index("change") + 1: list(mark.change_summary_segments)})
    return row.model_copy(update={"meta": RowMeta(
        paragraph_id=None, mapping_id=mark.mapping_id, tobe_paragraph_id=mark.paragraph_id, card_id=mark.mapping_id, card_ids=[mark.mapping_id],
        groups=groups, edit_cols=sorted(_TEXT_COLUMNS.values()), missing_cols=_list_missing_cols(mark),
    )})


def build_restructuring_rows(snapshot: BundleSnapshot, resolved: Sequence[ResolvedParagraph] | None = None) -> list[SheetRow]:
    """Restructuring 자료 행(머리 줄 없이) — 한 행은 As-is 문단 하나의 구간 하나이고, 그 구간이 간 To-be를 한 행에 모을지 대상 문단마다 나눌지는
    snapshot.row_layout(사용자 결정 2026-12-30). To-be에만 있는 행은 다 지은 뒤 끼운다(insert_added_rows).

    To-be마다 글이 다른 칸(RowSource.mixed_fields)은 화면이 나누어 그리고 Excel 칸에는 공통 줄을 한 번만, 나머지 줄에 To-be 이름을 붙인다(_split_texts, 사용자 결정 2026-12-31).
    Change summary는 사람이 넣은 글만(RowSource.change_summary — 넣은 것이 없으면 빈칸). Justification은 RowSource.justification(덮는 매핑 행 전부의 사람 사유). 묶음 사유는 행에 넣지 않는다
    (Info에만, 사용자 결정 2026-12-06). resolved는 이미 푼 resolve_paragraphs(없으면 여기서 푼다). meta는 화면만 읽는다: paragraph_id · mapping_id(첫 줄의
    행, 미배정 행은 None) · shared_cols(같은 As-is 문단의 윗행과 같은 칸 1 · 2 · 3 · 4 · 9, cells 자리 0부터). 파일에는 값을 그대로 쓴다(N11-R2).
    """
    places, asis_places = StepPlaces(snapshot), StepPlaces(snapshot, ASIS_SIDE)
    rows_by_id = {mapping.id: mapping for mapping in snapshot.mappings}
    change_col = R_COLUMN_KEYS.index("change") + 1
    rows: list[SheetRow] = []
    previous: list[str] | None = None
    last_paragraph: int | None = None
    descriptions: dict[int, str] = {}
    for source in list_row_sources(snapshot, resolve_paragraphs(snapshot) if resolved is None else resolved):
        paragraph_id = source.resolved.paragraph.id
        if paragraph_id != last_paragraph:
            previous, last_paragraph = None, paragraph_id
        first_line = source.run.lines[0]
        paragraph = source.resolved.paragraph
        is_object = paragraph.label_kind in _OBJECT_KINDS
        description = descriptions.get(first_line.id)
        if description is None:
            description = descriptions[first_line.id] = (
                build_object_description(paragraph, snapshot.output_lang, snapshot.icon_names) if is_object
                else build_simple_description(first_line, snapshot.icon_names)
            )
        mapping = rows_by_id.get(source.targets[0].mapping_id) if source.targets else None
        target_cells, groups = _build_target_cells(source.parts, places, snapshot.tobe_line_places)
        written = {PICK_CHANGE_SUMMARY: source.change_summary, PICK_JUSTIFICATION: (source.justification, [])}
        split = _split_texts(source, places, snapshot.tobe_line_places) if source.mixed_fields else None
        if split is not None:
            groups, written = split.groups, written | split.cells
        summary, segments = written[PICK_CHANGE_SUMMARY]
        mixed_cols = [_TEXT_COLUMNS[name] for name in source.mixed_fields]
        texts = [
            get_doc_label(source.resolved.document), source.resolved.document.version,
            # 보통 문단은 문서에 적힌 번호 그대로 — 오브젝트 · 이름 넣은 번호 없는 문단은 Step No. 꼴(`Rinse (7.2)`, L-name)
            asis_places.get_step_no(paragraph_id) if is_object or (paragraph.label_kind == KIND_NONE and paragraph.name) else paragraph.label,
            description, *target_cells,
            summary,  # 조각이 있으면 make_row가 조각 글로 채운다(같은 글)
            written[PICK_JUSTIFICATION][0],
        ]
        row = make_row("group_start" if previous is None else "in_group", texts, segments={change_col: segments})
        shown = [cell.text for cell in row.cells]
        shared = find_shared_cols(shown, previous, (col - 1 for col in R_SHARED_COLUMNS if col - 1 not in mixed_cols))
        rows.append(row.model_copy(update={"meta": RowMeta(
            paragraph_id=paragraph_id, mapping_id=mapping.id if mapping is not None else None, shared_cols=shared,
            card_id=source.card_id, card_ids=source.card_ids, groups=groups, fill_cols=[_TEXT_COLUMNS[name] for name in source.fill_fields], edit_cols=[_TEXT_COLUMNS[name] for name in source.edit_fields],
            missing_cols=_list_missing_cols(source) if source.card_id is not None else [], mixed_cols=mixed_cols, places=split.places if split is not None else [],
        )}))
        previous = shown
    return insert_added_rows(rows, snapshot)


def build_restructuring_sheet(rows: Sequence[SheetRow]) -> Sheet:
    """첫 시트 — 머리 한 줄(굵게 · 고정 · 자동 거름) + 자료 행. 띠 As-is · To-be는 미리보기만 그린다."""
    return make_sheet(
        SHEET_RESTRUCTURING, R_COLUMN_WIDTHS, [make_row("header", R_HEADERS), *rows], freeze="A2",
        filter_columns=len(R_HEADERS), fit_widths=R_PREVIEW_WIDTHS,
        bands=[SheetBand(label=label, span=span, tone=tone) for label, span, tone in R_BANDS], column_keys=R_COLUMN_KEYS,
        divider_columns=R_DIVIDER_COLUMNS,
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
    """Info의 수 — As-is 문단(보이는 내용 줄이 있는 것)과 상태별 수, 행 가운데 Deleted."""

    paragraphs: int
    assigned: int
    split: int
    partial: int
    unassigned: int
    deleted_rows: int


def count_export(resolved: Sequence[ResolvedParagraph], rows: Sequence[SheetRow]) -> ExportCounts:
    states = [item.state for item in resolved if item.state != STATE_EMPTY]
    doc_no_col = R_COLUMN_KEYS.index("doc_no")
    return ExportCounts(
        paragraphs=len(states), assigned=states.count(STATE_ASSIGNED), split=states.count(STATE_SPLIT),
        partial=states.count(STATE_PARTIAL), unassigned=states.count(STATE_UNASSIGNED),
        deleted_rows=sum(1 for row in rows if row.cells[doc_no_col].text == DELETED_TEXT),
    )


@dataclass(frozen=True)
class ExportStamp:
    exported_by: str
    exported_at: datetime
    app_version: str


def build_info_sheet(snapshot: BundleSnapshot, counts: ExportCounts, stamp: ExportStamp) -> Sheet:
    """Info — 두 열(항목 · 값). 끝 줄은 이름 없는 아이콘 종류 수(N06)."""
    changed_rows, changed_without_justification = count_changed_rows(list_row_sources(snapshot, resolve_paragraphs(snapshot)))
    # 실은 To-be 행도 바뀐 행이다 — 남은 일(changedNoJustification)과 같은 수를 적는다
    changed_rows += len(snapshot.marks)
    changed_without_justification += sum(1 for mark in snapshot.marks if mark.lacks_justification)
    items: list[tuple[str, str]] = [
        ("Bundle", snapshot.code),
        ("Title", snapshot.title),
        ("Output language", snapshot.output_lang),
        ("Bundle note", snapshot.default_justification),  # 화면 이름 "메모 · Note"(사용자 결정 2026-12-14) — 행의 Justification이 아니다
        ("Exported at (KST)", format_kst(stamp.exported_at)),
        ("Exported by", stamp.exported_by),
        ("App version", stamp.app_version),
        ("Paragraphs", str(counts.paragraphs)),
        ("Assigned", str(counts.assigned)),
        ("Split", str(counts.split)),
        ("Partially assigned", str(counts.partial)),
        ("Unassigned", str(counts.unassigned)),
        ("Deleted rows", str(counts.deleted_rows)),
        ("To-be only rows", str(len(snapshot.marks))),
        ("Changed rows", str(changed_rows)),
        ("Changed rows without justification", str(changed_without_justification)),
        ("Unnamed icons", str(snapshot.unnamed_icons)),
    ]
    rows = [make_row("header", I_HEADERS), *(make_row("plain", item).model_copy(update={"wrap": True}) for item in items)]
    return make_sheet(SHEET_INFO, I_COLUMN_WIDTHS, rows, freeze="A2")
