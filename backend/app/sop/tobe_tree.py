"""To-be 섹션 나무 읽기 — 추출 블록을 마디(Chapter · 단계 · 줄 · 조항 · 부분)와 그 아래 줄로 읽는다. 순수 계산이다(DB · FastAPI 없음).

읽기 길은 둘이고 `pick_tree_reader`가 고른다: 공식 WI 템플릿 꼴(Chapter 표)이면 WI 읽기, 아니면 조항 읽기(SOP와 옛 꼴).
두 길 모두 "나온 마디"(_Occurrence)를 문서 차례로 모은 뒤 `_merge_occurrences`가 언어 세트를 합친다 — 국문 · 영문 두 세트에서 경로가
같으면 한 마디이고 제목은 언어 칸에, 줄은 그 세트의 언어와 함께 둔다. 같은 언어에 같은 경로가 두 번 나오면 둘째에 `#2`가 붙는다.

한 곳에만 두는 판정(제품 명세 §3 G15): 세트 언어 `_pick_set_langs`(두 반쪽은 서로 다른 언어), 줄의 섹션 `find_section_node`, 섹션 글 `build_section_text`(범위 `list_section_nodes` —
아래 섹션은 들지 않는다), 화면 라벨 `format_node_label`. 아래 섹션까지 넓힌 범위는 따로 `list_subtree_nodes`(바뀌지 않음이 쓴다).
Excel Step No. 꼴은 여기서 정하지 않는다(결과 Excel 모듈의 `format_step_no`). 원문 글은 로그에 남기지 않는다.
"""

import re
from collections import Counter
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import NamedTuple, Protocol, TypeVar, overload

from app.sop.constants import OUTPUT_LANGS
from app.sop.extract.types import ExtractedBlock, ExtractedTable, ExtractResult
from app.sop.icon_rules import can_host_icon, is_icon_block
from app.sop.noise import find_toc_block_ids
from app.sop.segment import (
    CAPTION_OF_FLAG,
    INLINE_SIGNAL,
    NUMBER_CELL,
    NUMBERS_SIGNAL,
    SENTENCE_TERMINATORS,
    TYPED_NUMBER_RE,
    detect_language,
    has_visible_char,
    is_heading_like,
    trim_blank_range,
)

WI_READER, CLAUSE_READER = "wi", "clause"
LEVEL_CHAPTER, LEVEL_STEP, LEVEL_LINE, LEVEL_CLAUSE, LEVEL_PART = "chapter", "step", "line", "clause", "part"
KIND_SENTENCE, KIND_CELL, KIND_HEADING, KIND_FIGURE, KIND_CAPTION, KIND_KEY_POINT = (
    "sentence", "cell", "heading", "figure", "caption", "key_point",
)
WARNING_DUPLICATE_PATH = "duplicate_path"  # 같은 언어에 같은 경로가 두 번 — 둘째부터 `#n`이 붙었다
WARNING_NO_SECTIONS = "no_sections"  # 조항이 하나도 없어 문서 전체가 마디 하나(part:doc)다
# 본문 글의 숫자가 마디를 열었을 수 있다 — 타자로 친 단계 번호의 앞 마디가 Chapter 번호와 다르거나, 제목다움만으로 열린 조항의
# 앞 마디가 0이거나 윗조항이 없다. 마디는 그대로 두고(적힌 번호를 고치지 않는다) 사람이 보게 알리기만 한다
WARNING_SUSPICIOUS_NUMBER = "suspicious_section_number"
# 나무 짓기가 다는 경고 — 다시 읽기(tobe_reread)가 이것만 떼고 새 초안 것을 단다(변경 추적 · 출력 언어 경고는 그대로)
TREE_WARNING_KINDS = frozenset({WARNING_DUPLICATE_PATH, WARNING_NO_SECTIONS, WARNING_SUSPICIOUS_NUMBER})
MAX_WARNING_PATHS = 5  # 경고에 싣는 경로 수 — 나머지는 count로만
TITLE_MAX_CHARS = 500  # tobe_nodes.title_ko · title_en 길이
LABEL_MAX_CHARS = 60  # tobe_nodes.label 길이 — 사람이 적는 번호(구조 고침)도 이 안에서 받는다
STYLE_SIGNAL = "style"  # extract.docx_reader.SIGNAL_STYLE(추출기 11부터)
# 글 없이 자동 번호만 든 문단의 번호 글자 — extract.docx_reader.SIGNAL_EMPTY_LABELS · SIGNAL_LABELS_BEFORE(추출기 11부터)
EMPTY_LABELS_SIGNAL, LABELS_BEFORE_SIGNAL = "empty_labels", "labels_before"
NUMBER_AUTO = "auto"
PART_DOCINFO, PART_FLOW, PART_REL, PART_DOC = "part:docinfo", "part:flow", "part:rel", "part:doc"
PART_LABELS = {
    PART_DOCINFO: "Document Information", PART_FLOW: "Process Flow", PART_REL: "Document Relationships",
    PART_DOC: "Document",
}
_BODY_PARTS = ("body", "textbox")  # 머리말 · 꼬리말 · 주석은 나무에 넣지 않는다
_OTHER_LANG = {"ko": "en", "en": "ko"}
_ONE_LANGUAGE_LAYOUTS = ("ko_only", "en_only")  # 언어 배치가 한 언어인 문서 — WI의 같은 번호 Chapter 표 둘을 반쪽 짝으로 보지 않는다
# 같은 언어로 나온 두 반쪽을 가르는 한국어 줄 비율 차이(0~1) — 실제 SOP-00088은 국문 46% · 영문 0%라 넉넉히 넘는다. 낮추면 한 언어
# 문서에 오기로 두 번 나온 같은 번호(둘 다 한국어 위주)를 조용히 en으로 갈라 `#2` 경고가 사라지고, 높이면 국문 반쪽에 영어 칸이
# 아주 많은 문서가 다시 `#2`가 된다
_KO_RATIO_GAP = 0.2

# 번호 꼴 — 마디마다 네 자리까지만 받아 경로(tobe_nodes.path 200자)가 조작한 긴 번호로 넘치지 않게 한다
_CHAPTER_RE = re.compile(r"Chapter\s*(\d{1,4})(?!\d)\.?", re.IGNORECASE)
_STEP_RE = re.compile(r"\d{1,4}\.\d{1,4}\.?")
_LINE_RE = re.compile(r"([A-Z])(?:-(\d{1,4}))?")
# 줄 앞 번호 가운데 동그라미 숫자(①~⑳) — 숫자 꼴은 segment.TYPED_NUMBER_RE 하나(`1.` · `1.1.` · `1.1`)를 쓴다(G3)
_CIRCLED_RE = re.compile(r"[①-⑳]")
FRONT_KEY_MAX_CHARS = 20  # 줄 앞 번호 열쇠의 길이 — 넘으면 번호 목록이 아니라 숫자 덩어리로 본다(경로 200자 · 라벨 60자 안에 든다)
FRONT_KEY_MAX_HEAD_DIGITS = 3  # 열쇠 앞 마디의 자릿수 — 넷부터는 해 · 날짜(`2024.01.15`)다
FRONT_KEY_MAX_PARTS = 3  # 열쇠의 마디 수 — 넷부터는 번호 목록이 아니라 판 · 날짜 · 버전 덩어리로 본다
_NO_GROUP_PARTS = frozenset({PART_DOCINFO, PART_REL})  # 줄 앞 번호 묶음을 열지 않는 부분 — 문서 정보 · 관계 문서 표의 판 · 날짜 칸(G3 검토)
_CLAUSE_RE = re.compile(r"\d{1,4}(?:\.\d{1,4}){0,8}\.?")
# 부록 제목 — 번호 뒤가 점 · 쌍점 · 공백 · 끝일 때만("Appendix 1을 따른다" 같은 문장을 집지 않게)
_APPENDIX_RE = re.compile(r"Appendix\s*(\d{1,4})(?=[.:\s]|$)[.:]?", re.IGNORECASE)
_APPENDIX_STYLE = "appendix"  # 템플릿의 부록 제목(… Appendix title …)과 부록 본문(… Appendix 1~4) 스타일이 품는 낱말
_APPENDIX_TITLE_STYLE = "appendix title"
_HEADING_STYLE_HEADS = ("heading", "제목")
_TEXT_STYLE_RE = re.compile(r"_text\s*\d+_")  # 템플릿 제목 스타일 꼴(<접두>_Text 1_Eng) — 소문자로 견준다
_OPENED_STYLED = "styled"  # 조항이 열린 길 — 제목 스타일 · 개요 수준 · _TEXT_STYLE_RE(제목은 세트 언어를 세지 않는다)
_OPENED_AUTO = "auto"  # Word 자동 번호 두 마디 이상(1차 B1)
_OPENED_SHAPE = "shape"  # 손으로 친 번호 두 마디 이상 + 제목다움 — 앞 마디가 0이거나 윗조항이 없으면 경고
_STYLE_TAILS = {"[kor]": "ko", "[eng]": "en"}  # 템플릿 단계 칸 스타일의 꼬리 → 세트 언어
_SPACES_RE = re.compile(r"\s+")
_DUPLICATE_RE = re.compile(r"#(\d+)$")
_KO_NAMES = frozenset({"국문", "한글", "한국어", "korean", "kor"})  # 목차 표 Language 칸
_EN_NAMES = frozenset({"영문", "영어", "english", "eng"})


# --- 내는 꼴 ---


@dataclass(frozen=True)
class NodeDraft:
    """마디 하나 — parent_path가 None이면 맨 위. nodes는 나무 차례(윗마디 먼저)라 order_index 순이다."""

    path: str
    parent_path: str | None
    level: str
    label: str
    number_parts: tuple[int | str, ...]
    title_ko: str
    title_en: str
    order_index: int
    is_section: bool


@dataclass(frozen=True)
class LineDraft:
    """마디 바로 아래 줄 하나 — order_index는 문서 안 차례(마디를 가로질러 하나), icon_tokens는 [{at, md5}]."""

    path: str
    lang: str
    kind: str
    text: str
    order_index: int
    block_seq: int
    icon_tokens: tuple[Mapping[str, object], ...]


@dataclass(frozen=True)
class TreeDraft:
    reader: str  # wi | clause
    nodes: tuple[NodeDraft, ...]
    lines: tuple[LineDraft, ...]
    warnings: tuple[Mapping[str, object], ...]  # 문서 경고 [{kind, detail}] — duplicate_path · no_sections


# --- 판정: 섹션 · 섹션 글 · 라벨 (G15) ---


class LabelNode(Protocol):
    @property
    def path(self) -> str: ...

    @property
    def level(self) -> str: ...

    @property
    def label(self) -> str: ...

    @property
    def number_parts(self) -> Sequence[int | str]: ...


class SectionNode(Protocol):
    """find_section_node · build_section_text가 읽는 마디 칸 — key는 마디의 열쇠(DB는 id, 초안은 path)."""

    @property
    def is_section(self) -> bool: ...


class SectionLine(Protocol):
    @property
    def lang(self) -> str: ...

    @property
    def order_index(self) -> int: ...


NodeT = TypeVar("NodeT", bound=SectionNode)
LineT = TypeVar("LineT", bound=SectionLine)


def find_section_node(node: NodeT, get_parent: Callable[[NodeT], NodeT | None]) -> NodeT | None:
    """줄(마디)의 섹션 — 자기와 조상 가운데 가장 가까운 is_section 마디. 이 판정은 여기 하나다(G15).

    단계가 있는 Chapter와 그 바로 아래(단계 앞)의 줄 마디처럼 위에 섹션이 없으면 None이다.
    get_parent는 윗마디를 주는 길이다 — DB 행은 parent_id로, 초안은 parent_path로 찾는다.
    """
    current: NodeT | None = node
    while current is not None and not current.is_section:
        current = get_parent(current)
    return current


def list_section_nodes(section: NodeT, get_children: Callable[[NodeT], Iterable[NodeT]]) -> list[NodeT]:
    """섹션 글이 걸치는 마디들 — 그 마디와 그 아래 마디. 아래에 있는 다른 섹션 마디(와 그 아래)는 뺀다."""
    found: list[NodeT] = []
    stack = [section]
    while stack:
        node = stack.pop()
        found.append(node)
        stack.extend(child for child in get_children(node) if not child.is_section)
    return found


def list_subtree_nodes(node: NodeT, get_children: Callable[[NodeT], Iterable[NodeT]]) -> list[NodeT]:
    """마디와 그 아래 마디 전부(아래 섹션 포함) — list_section_nodes를 아래 섹션까지 넓힌 범위, 나무 차례(윗마디 다음 아랫마디).

    "바뀌지 않음" 판정과 비교 보기의 To-be 쪽이 쓴다 — 대상이 Chapter면 그 Chapter 전부다. get_children은 문서 차례로 준다.
    """
    found: list[NodeT] = []
    stack = [node]
    while stack:
        current = stack.pop()
        found.append(current)
        stack.extend(reversed(list(get_children(current))))
    return found


class MergedTitle(NamedTuple):
    """합친(숨긴) 섹션의 제목 한 언어분 — 읽을 때 받는 산 섹션의 글에 줄처럼 든다(1차 C4). 저장된 줄이 아니라 줄 id가 없다.

    order_index는 자리다 — 줄 차례(tobe_lines.order_index)와 같은 축에서 이 차례의 줄 바로 앞(MERGED_TITLE_END면 끝). 섹션 글의 줄과 함께
    order_index로 줄 세울 수 있게 줄과 같은 이름이다. node_order는 숨긴 마디의 나무 차례 — 같은 자리 제목끼리의 차례."""

    merged_from: int  # 숨긴 마디 id
    node_id: int  # 받는 산 마디 id — 자리 줄이 지금 든 마디, 자리 줄이 없으면 사슬 끝
    lang: str
    text: str
    order_index: int
    node_order: int


MERGED_TITLE_END = 2_147_483_647  # 자리가 없는 제목(뒤에 그 언어 줄을 가진 마디가 없다) — 받는 섹션 글의 끝. 줄 차례(int4)의 최댓값


@dataclass(frozen=True)
class RetiredTitleNode:
    """숨긴 마디 하나의 자리 재료 — 마디 행과 그 합치기 기록(tobe_edits.payload의 into_node_id · lines)."""

    id: int
    level: str
    order_index: int  # 나무 차례
    title_ko: str
    title_en: str
    into_node_id: int
    moved_line_ids: tuple[int, ...]  # 합치기가 옮긴 줄 — 차례는 바뀌지 않는다(구조 고침 불변식)


@dataclass(frozen=True)
class TitleAnchorLine:
    """자리를 셀 줄 하나 — node_id · node_order는 그 줄이 지금 든 마디와 그 나무 차례. text는 제목 줄 판정(is_title_line)에만 쓰여
    옮긴 heading 줄만 실으면 된다(나머지는 "" — tobe_live가 글을 다 읽지 않게)."""

    id: int
    node_id: int
    node_order: int
    lang: str
    kind: str
    order_index: int
    text: str = ""


def place_merged_titles(retired: Sequence[RetiredTitleNode], lines: Iterable[TitleAnchorLine]) -> dict[int, list[MergedTitle]]:
    """문서 하나의 숨긴 마디 제목 → {받는 산 마디 id: [MergedTitle]}(설계 메모 2026-12-10 C4 §2). 순수 — 자리 규칙은 여기 하나다(G15).

    언어마다: 빈 제목은 넣지 않는다. 자리는 그 마디가 옮긴 그 언어 첫 줄(자리 줄) 바로 앞이고, 받는 마디는 자리 줄이 지금 든 마디다 — 합친
    뒤 새 섹션 시작 · 경계 옮기기로 그 줄이 다른 섹션으로 갔으면 제목도 따라간다. 자리 줄이 그 마디의 제목 줄(is_title_line, T2)이면 그 줄이
    받는 섹션의 보통 줄로 이미 보이니 넣지 않는다. 옮긴 그 언어 줄이 없으면(제목뿐인 섹션) 받는 곳은 into_node_id를 산 마디까지 따라간
    곳(사슬, 돌면 버린다)이고 자리는 나무 차례로 그 마디 뒤에서 그 언어 줄을 가진 첫 마디의 첫 줄 바로 앞, 없으면 끝. 줄의 마디는 집 차례
    (지금 마디와 그 줄을 옮긴 숨긴 마디들 가운데 가장 뒤 — 합치기는 줄을 앞으로만 옮긴다)로 본다.
    """
    by_id = {node.id: node for node in retired}
    lines = list(lines)
    line_by_id = {line.id: line for line in lines}
    home: dict[int, int] = {line.id: line.node_order for line in lines}
    for node in retired:
        for line_id in node.moved_line_ids:
            if line_id in home:
                home[line_id] = max(home[line_id], node.order_index)
    found: dict[int, list[MergedTitle]] = {}
    for node in retired:
        chain_end = _follow_merge_chain(node, by_id)
        for lang, title in zip(OUTPUT_LANGS, (node.title_ko, node.title_en), strict=True):
            if not has_visible_char(title):
                continue
            moved = sorted(
                (line_by_id[line_id] for line_id in node.moved_line_ids if line_id in line_by_id and line_by_id[line_id].lang == lang),
                key=lambda line: line.order_index,
            )
            if moved and moved[0].node_id not in by_id:  # 줄은 숨긴 마디에 남지 않는다 — 자리 줄이 든 마디는 산 마디다
                if is_title_line(node.level, moved[0].kind, moved[0].text, title):
                    continue  # 제목을 낸 줄이 받는 섹션의 보통 줄로 이미 보인다 — 두 번 나오지 않게
                into, at = moved[0].node_id, moved[0].order_index
            elif chain_end is None:
                continue
            else:
                later = [(home[line.id], line.order_index) for line in lines if line.lang == lang and home[line.id] > node.order_index]
                into, at = chain_end, min(later)[1] if later else MERGED_TITLE_END
            found.setdefault(into, []).append(MergedTitle(node.id, into, lang, title, at, node.order_index))
    return found


def _follow_merge_chain(node: RetiredTitleNode, by_id: Mapping[int, RetiredTitleNode]) -> int | None:
    seen = {node.id}
    into = node.into_node_id
    while into in by_id:
        if into in seen:
            return None
        seen.add(into)
        into = by_id[into].into_node_id
    return into


def _read_merge_order(item: object) -> tuple[int, int, int]:
    """섹션 글의 차례 — 줄 차례, 같으면 제목이 줄보다 앞, 제목끼리는 숨긴 마디의 나무 차례."""
    if isinstance(item, MergedTitle):
        return item.order_index, 0, item.node_order
    return item.order_index, 1, 0  # type: ignore[attr-defined]


def merge_title_lines(lines: Iterable[LineT], merged_titles: Iterable[MergedTitle], lang: str | None) -> list[LineT | MergedTitle]:
    """줄 목록에 그 언어(None이면 둘 다) 합친 제목을 자리대로 끼운다(1차 C4) — build_section_text와 바뀌지 않음의 마디 줄이 이 함수 하나를 쓴다."""
    items: list[LineT | MergedTitle] = list(lines)
    titles = [title for title in merged_titles if lang is None or title.lang == lang]
    if not titles:
        return items
    return sorted([*items, *titles], key=_read_merge_order)


def pick_text_lang(lines: Iterable[SectionLine | MergedTitle], lang: str) -> str:
    """섹션 글을 보일 언어 — 그 언어의 저장된 줄이 있거나 어느 언어 줄도 없으면 lang, 아니면 다른 언어(한 언어 세트뿐인 To-be). 합친 제목
    (MergedTitle)은 보지 않는다 — 출력 언어 제목 하나가 다른 언어 줄로 대신 보이기를 막으면 저장된 줄이 모두 숨는다(1차 C4). 화면 줄
    (tobe.load_node_lines) · 추천 점수 글 · 예시 첫 줄이 이 함수로 언어를 고른 뒤 그 언어의 제목을 더한다."""
    langs = {line.lang for line in lines if not isinstance(line, MergedTitle)}
    return lang if lang in langs or not langs else _OTHER_LANG[lang]


@overload
def build_section_text(
    section: NodeT, lang: str | None, get_children: Callable[[NodeT], Iterable[NodeT]], get_lines: Callable[[NodeT], Iterable[LineT]],
) -> list[LineT]: ...


@overload
def build_section_text(
    section: NodeT, lang: str | None, get_children: Callable[[NodeT], Iterable[NodeT]], get_lines: Callable[[NodeT], Iterable[LineT]],
    *, merged_titles: Mapping[int, Sequence[MergedTitle]] | None,
) -> list[LineT | MergedTitle]: ...


def build_section_text(
    section: NodeT,
    lang: str | None,
    get_children: Callable[[NodeT], Iterable[NodeT]],
    get_lines: Callable[[NodeT], Iterable[LineT]],
    *,
    merged_titles: Mapping[int, Sequence[MergedTitle]] | None = None,
) -> list[LineT] | list[LineT | MergedTitle]:
    """섹션 글 — 그 마디와 그 아래 마디(list_section_nodes)의 줄을 문서 차례로.

    추천과 "바뀌지 않음" 판정이 같은 글을 쓴다. lang이 None이면 두 언어를 모두 낸다. 섹션이 아닌 마디(줄 마디 등)에 불러도
    같은 규칙으로 그 마디의 글을 낸다. merged_titles(tobe_live.select_merged_titles — 받는 마디 id → 합친 제목)를 주면 범위 마디마다의
    합친 제목을 자리대로 끼운다(1차 C4 — 이때 마디는 id가 있어야 한다).
    """
    nodes = list_section_nodes(section, get_children)
    lines = [line for node in nodes for line in get_lines(node) if lang is None or line.lang == lang]
    lines.sort(key=lambda line: line.order_index)
    if not merged_titles:
        return lines
    titles = [title for node in nodes for title in merged_titles.get(node.id, ())]  # type: ignore[attr-defined]
    return merge_title_lines(lines, titles, lang)


def format_node_label(node: LabelNode) -> str:
    """화면 라벨 — Chapter `Chapter 2`, 단계 `2.1`, 줄 `B` · `A-1`, 조항 `6.1.2`, 부분은 라벨 그대로.

    단계는 화면이 앞마디와 함께 `Chapter 2 › 2.1`로 잇는다. 같은 경로가 두 번 나온 마디(`…#2`)는 ` #2`를 붙여 가른다.
    """
    duplicate = _DUPLICATE_RE.search(node.path)
    base = _format_label(node.level, node.number_parts, node.label)
    return f"{base} #{duplicate.group(1)}" if duplicate is not None else base


def parse_node_label(level: str, text: str) -> tuple[str, tuple[int | str, ...]] | None:
    """사람이 적은 마디 번호를 그 수준의 (라벨, 번호 마디)로 — 구조 고침(번호 · 제목 고치기 · 새 섹션)이 쓴다. 꼴이 안 맞으면 None.

    Chapter `Chapter 3` · `3`, 단계 `2.2`, 조항 `6.1.3`(끝 점은 떼어 낸다), 부분은 적은 글 그대로(`Appendix 2`면 번호 [2]). 줄
    마디(A · B)는 부모 섹션을 따라 움직여 따로 고치지 않는다(None). 번호 꼴은 나무 읽기와 같은 정규식이다.
    """
    flat = _flatten(text)
    if not flat or len(flat) > LABEL_MAX_CHARS:
        return None
    if level == LEVEL_CHAPTER:
        found = _CHAPTER_RE.fullmatch(flat) or re.fullmatch(r"(\d{1,4})\.?", flat)
        return (f"Chapter {int(found.group(1))}", (int(found.group(1)),)) if found is not None else None
    if level in (LEVEL_STEP, LEVEL_CLAUSE):
        pattern = _STEP_RE if level == LEVEL_STEP else _CLAUSE_RE
        if pattern.fullmatch(flat) is None:
            return None
        parts = tuple(int(part) for part in flat.rstrip(".").split("."))
        return ".".join(str(part) for part in parts), parts
    if level == LEVEL_PART:
        appendix = _APPENDIX_RE.fullmatch(flat)
        return flat, ((int(appendix.group(1)),) if appendix is not None else ())
    return None


def read_head_label(level: str, text: str) -> tuple[str, tuple[int | str, ...], str] | None:
    """줄 글 앞머리의 마디 번호 — (라벨, 번호 마디, 번호 뒤 제목). 새 섹션 시작이 사람이 번호를 주지 않았을 때 읽는다.

    번호 뒤는 빈 글자거나 글 끝이어야 한다(`6.1.3절에 따라` 같은 문장을 번호로 집지 않게). 부분은 `Appendix n`만 읽는다.
    """
    flat = _flatten(text)
    patterns = {
        LEVEL_CHAPTER: _CHAPTER_RE, LEVEL_STEP: _STEP_RE, LEVEL_CLAUSE: _CLAUSE_RE, LEVEL_PART: _APPENDIX_RE,
    }
    pattern = patterns.get(level)
    found = pattern.match(flat) if pattern is not None else None
    if found is None or (found.end() < len(flat) and has_visible_char(flat[found.end()])):
        return None
    parsed = parse_node_label(level, found.group(0))
    return (*parsed, _flatten(flat[found.end():])[:TITLE_MAX_CHARS]) if parsed is not None else None


def read_line_title(level: str, text: str) -> str:
    """줄 글을 마디 제목으로 — 앞머리 번호가 있으면 번호 뒤, 없으면 글 전체. 새 섹션 시작이 머리 줄을 제목으로 옮길 때와 제목 줄 판정
    (is_title_line)이 같은 함수를 쓴다."""
    head = read_head_label(level, text)
    return head[2] if head is not None else _flatten(text)[:TITLE_MAX_CHARS]


def is_title_line(level: str, kind: str, text: str, title: str) -> bool:
    """마디의 그 언어 첫 줄이 제목을 낸 줄인가(원칙 1 — 제목은 섹션 행에 한 번만, 1차 T2) — heading 줄이고 read_line_title이 그 언어
    제목과 같다(새 섹션 시작이 머리 줄을 heading으로 바꾸고 그 글을 제목으로 옮긴다). 첫 줄인지는 부른 쪽이 본다."""
    return kind == KIND_HEADING and bool(title) and read_line_title(level, text) == title


def pick_node_title(node: LabelNode, title_ko: str, title_en: str, output_lang: str) -> str:
    """화면에 보일 마디 제목 — 출력 언어(없으면 다른 언어). 제 제목이 없는 부분(문서 정보 · 흐름도 · 제목 없는 부록)은 라벨이 곧
    제목이라 ""(행에 한 번만, 원칙 1 · 1차 T2). /tobe 나무와 다시 읽기 미리 보기가 함께 쓴다."""
    titles = {"ko": title_ko, "en": title_en}
    title = titles[output_lang] or titles["en" if output_lang == "ko" else "ko"]
    return "" if node.level == LEVEL_PART and title == format_node_label(node) else title


def _format_label(level: str, parts: Sequence[int | str], fallback: str) -> str:
    if level == LEVEL_CHAPTER and parts:
        return f"Chapter {parts[0]}"
    if level in (LEVEL_STEP, LEVEL_CLAUSE) and parts:
        return ".".join(str(part) for part in parts)
    if level == LEVEL_LINE and parts:
        return "-".join(str(part) for part in parts)
    return fallback


# --- 읽기 길 고르기 · 나무 짓기 ---


def read_line_front_number(text: str, auto_label: str | None = None) -> str | None:
    """줄 앞 번호 → 섹션 안 묶음의 열쇠(G3, 사용자 결정 2026-12-10) — 아니면 None. 나무 짓기와 `/lines`의 `front_key`가 이 함수 하나를 쓴다.

    받는 꼴: `1.` · `1.1.` · `1.1`(segment.TYPED_NUMBER_RE — 뒤가 빈 글자이거나 끝) · 동그라미 숫자 `①`~`⑳`. 끝 점은 뗀다(`1.1.` → `1.1`).
    받지 않는 꼴: `1)` · `(1)` · `a.` · `가.` · 글머리표 · 문서 번호 안의 수 · 앞 마디가 0인 수(`0.5`) · 앞 마디가 네 자리 이상인 수(날짜 · 해
    `2024.01.15`) · 네 마디 이상인 수. 양(`2.5 mL`)은 가르지 않는다 — 사람이 닫는다(사용자 결정 2026-12-10).
    글에 번호가 없을 때만 auto_label(글에 붙지 않은 자동 번호 — 칸 첫 문단의 empty_labels)을 본다.
    """
    for candidate in (text, auto_label):
        head = _trim(candidate) if candidate else ""
        if not head:
            continue
        if _CIRCLED_RE.match(head) is not None:
            return head[0]
        typed = TYPED_NUMBER_RE.match(head)
        if typed is None:
            continue
        key = typed.group().rstrip(".")
        parts = key.split(".")
        is_list_number = len(key) <= FRONT_KEY_MAX_CHARS and parts[0] != "0" and len(parts[0]) <= FRONT_KEY_MAX_HEAD_DIGITS
        return key if is_list_number and len(parts) <= FRONT_KEY_MAX_PARTS else None
    return None


def _read_front_label(block: ExtractedBlock) -> str | None:
    """글에 붙지 않은 자동 번호 — 칸의 첫 문단이 번호뿐이면(empty_labels, 앞에 보이는 글 없음) 그 번호. 번호뿐인 본문 문단(labels_before —
    글 없는 목록 항목)은 아무것도 열지 않는다(G3 검토)."""
    labels = block.signals.get(EMPTY_LABELS_SIGNAL)
    first = labels[0] if isinstance(labels, list) and labels else None
    if isinstance(first, list) and len(first) >= 2 and isinstance(first[0], int) and isinstance(first[1], str):
        if 0 <= first[0] <= len(block.text) and not has_visible_char(block.text[:first[0]]):
            return first[1]
    return None


def _has_letter(text: str) -> bool:
    """번호 말고 글이 있나 — 글자(한글 · 영문 등)가 하나라도. 수 · 날짜 · 기호뿐인 칸(`1.0` · `2023.01.01`)은 아니다."""
    return any(char.isalpha() for char in text)


def _find_worded_rows(blocks: Iterable[ExtractedBlock]) -> set[tuple[int, int]]:
    """첫 열 바로 다음 칸에 글이 있는 표 행 (표, 행) — 첫 열의 번호뿐인 칸이 그 행에서 묶음을 열 수 있다(G3 검토). 다음 칸이 날짜 · 수뿐이면
    (`1.0 | 2023.01.01 | New` 판 표) 열지 않는다."""
    next_cells: dict[tuple[int, int], ExtractedBlock] = {}
    for block in blocks:
        if block.kind != "table_cell" or block.table_index is None or block.row_index is None or block.col_index in (None, 0):
            continue
        row = (block.table_index, block.row_index)
        current = next_cells.get(row)
        if current is None or (current.col_index or 0) > block.col_index:
            next_cells[row] = block
    return {row for row, cell in next_cells.items() if _has_letter(cell.text)}


def pick_tree_reader(result: ExtractResult) -> str:
    """첫 칸이 `Chapter <n>`인 본문 표가 하나라도 있으면 WI 읽기, 아니면 조항 읽기(N4-R1). 자동 번호뿐인 머리 칸도 센다."""
    return _pick_reader([_restore_head_label(block) for block in result.blocks], result.tables)


def _pick_reader(blocks: Sequence[ExtractedBlock], tables: Sequence[ExtractedTable]) -> str:
    roots = _map_root_tables(tables)
    seen: set[int] = set()
    for block in blocks:
        if block.table_index is None or block.part != "body" or block.kind != "table_cell":
            continue
        if block.table_index in seen or roots.get(block.table_index) != block.table_index:
            continue
        seen.add(block.table_index)  # 표의 첫 칸 블록만 본다
        if _CHAPTER_RE.match(_trim(block.text)) is not None:
            return WI_READER
    return CLAUSE_READER


def build_tobe_tree(result: ExtractResult, lang_layout: str | None) -> TreeDraft:
    """추출 결과 → 나무 초안. lang_layout은 세트 언어가 글로 정해지지 않을 때의 첫 언어를 준다(en_only만 en)."""
    default_lang = "en" if lang_layout == "en_only" else "ko"
    images = {image.part: image.md5 for image in result.images}
    blocks = [_restore_head_label(block) for block in result.blocks if block.part in _BODY_PARTS]
    reader = _pick_reader(blocks, result.tables)
    if reader == WI_READER:
        collector = _read_wi(blocks, result.tables, images, default_lang, has_halves=lang_layout not in _ONE_LANGUAGE_LAYOUTS)
        return _merge_occurrences(reader, collector, nested=True)
    collector = _read_clauses(blocks, result.tables, images, default_lang)
    warnings: list[Mapping[str, object]] = []
    if not any(occurrence.level == LEVEL_CLAUSE for occurrence in collector.occurrences):
        collector = _read_plain(blocks, result.tables, images, default_lang)
        warnings.append({"kind": WARNING_NO_SECTIONS, "detail": {}})
    draft = _merge_occurrences(reader, collector, nested=False)
    return TreeDraft(draft.reader, draft.nodes, draft.lines, (*warnings, *draft.warnings))


# --- 공용 부품 ---


def _trim(text: str) -> str:
    span = trim_blank_range(text, 0, len(text))
    return text[span[0]:span[1]] if span is not None else ""


def _flatten(text: str) -> str:
    """제목으로 쓸 글 — 앞뒤 빈 글자를 걷고 줄바꿈 · 연속 공백을 공백 하나로."""
    return _SPACES_RE.sub(" ", _trim(text))


def _fold(text: str) -> str:
    return _flatten(text).casefold()


def _get_style(block: ExtractedBlock) -> str:
    style = block.signals.get(STYLE_SIGNAL)
    return style.casefold() if isinstance(style, str) else ""


def _map_root_tables(tables: Sequence[ExtractedTable]) -> dict[int, int]:
    """표 → 가장 바깥 표. 칸 안의 표는 바깥 표의 행에 딸린 글이다."""
    parents = {table.index: table.parent_index for table in tables}
    roots: dict[int, int] = {}
    for index in parents:
        root = index
        for _ in range(len(parents)):  # 조작한 순환이 돌지 않게 표 수만큼만 오른다
            parent = parents.get(root)
            if parent is None:
                break
            root = parent
        roots[index] = root
    return roots


def _read_leading_number(block: ExtractedBlock) -> tuple[str, int, str] | None:
    """블록 글 앞 번호 라벨의 (번호, 끝 자리, 출처) — 추출기 신호(numbers)의 첫 범위가 글 앞머리일 때만.

    자동 번호 뒤에 같은 번호를 타자로 또 친 범위("1.1. 1.1")는 첫 낱말만 번호다.
    """
    numbers = block.signals.get(NUMBERS_SIGNAL)
    if not isinstance(numbers, list) or not numbers:
        return None
    first = numbers[0]
    if not isinstance(first, list) or len(first) != 3:
        return None
    start, end, source = first
    if not (isinstance(start, int) and isinstance(end, int) and isinstance(source, str)):
        return None
    if not 0 <= start < end <= len(block.text) or has_visible_char(block.text[:start]):
        return None
    words = block.text[start:end].split()
    return (words[0], end, source) if words else None


def _restore_head_label(block: ExtractedBlock) -> ExtractedBlock:
    """칸의 첫 문단이 글 없이 자동 번호 `Chapter <n>.` · `<n.m>.`뿐이면 그 번호를 칸 글 앞에 되살린 블록 — 아니면 그대로.

    추출기는 글 없는 번호 문단에 번호를 붙이지 않고 신호(empty_labels)로만 남긴다. Chapter 머리 칸과 단계 칸은 번호가 곧 그 행의
    구실이라 여기서 되살린다(그 칸은 줄이 되지 않으므로 줄 글과 그림 자리는 달라지지 않는다). 다른 번호 글자는 건드리지 않는다.
    """
    labels = block.signals.get(EMPTY_LABELS_SIGNAL)
    if block.kind != "table_cell" or not isinstance(labels, list) or not labels:
        return block
    first = labels[0]
    if not (isinstance(first, list) and len(first) >= 2 and isinstance(first[0], int) and isinstance(first[1], str)):
        return block
    at, label = first[0], first[1]
    if not 0 <= at <= len(block.text) or has_visible_char(block.text[:at]):
        return block
    if _CHAPTER_RE.fullmatch(label) is None and _STEP_RE.fullmatch(label) is None:
        return block
    numbers = block.signals.get(NUMBERS_SIGNAL)
    shifted = [
        [item[0] + len(label), item[1] + len(label), item[2]]
        for item in (numbers if isinstance(numbers, list) else [])
        if isinstance(item, list) and len(item) == 3 and isinstance(item[0], int) and isinstance(item[1], int)
    ]
    signals = {**block.signals, NUMBERS_SIGNAL: [[at, at + len(label), NUMBER_AUTO], *shifted]}
    return replace(block, text=block.text[:at] + label + block.text[at:], signals=signals)


def _iter_title_paragraphs(block: ExtractedBlock) -> Iterator[ExtractedBlock]:
    """이 블록 바로 앞에 있던, 글 없이 자동 번호만 든 본문 문단들을 문단 블록 꼴로 — 자동 번호뿐인 부록 제목(`Appendix 1.`)을 읽는다."""
    labels = block.signals.get(LABELS_BEFORE_SIGNAL)
    for item in labels if isinstance(labels, list) else ():
        if isinstance(item, list) and len(item) == 2 and all(isinstance(part, str) for part in item):
            yield replace(
                block, kind="paragraph", part="body", text=item[0], heading_level=None, table_index=None, row_index=None,
                col_index=None, image_part=None, flags=(), signals={STYLE_SIGNAL: item[1]} if item[1] else {},
            )


@dataclass(eq=False)
class _RawLine:
    kind: str
    text: str
    block_seq: int
    order: int
    tokens: list[Mapping[str, object]] = field(default_factory=list)


@dataclass(eq=False)
class _Occurrence:
    """문서에 한 번 나온 마디 — 같은 경로가 다른 세트에 또 나오면 _merge_occurrences가 한 마디로 합친다."""

    segment: str  # 경로의 제 조각 — ch1 · 1.1 · A · A-1 · 6.1.2 · part:flow
    level: str
    number_parts: tuple[int | str, ...]
    label: str
    parent: "_Occurrence | None"
    scope: int  # 언어를 함께 정하는 범위 — WI는 Chapter 표 차례, 조항 읽기는 세트 차례
    title: str = ""
    twin_title: str = ""  # 그 조항이 열린 채 같은 번호가 다른 언어로 또 나온 제목(한/영이 번갈아 나오는 옛 꼴)
    is_suspicious: bool = False  # 본문 글의 숫자가 이 마디를 열었을 수 있다(WARNING_SUSPICIOUS_NUMBER)
    title_is_body: bool = False  # 본문 스타일 문단이 연 조항이다(자동 번호 · 제목다움) — 제목이 세트 언어로 쓰인 본문 문장이다
    lang_by_text: bool = False  # WI 한 벌짜리 부분(문서 정보 · 관계 문서) — 이웃 Chapter 표가 아니라 제 글의 다수결이 언어다(1차 B2)
    auto_start: bool = False  # 줄 앞 번호가 연 묶음(G3) — 윗마디가 섹션이 아니게 되면(단계가 든 Chapter) 합칠 때 줄을 윗마디로 되돌린다
    start_langs: set[str | None] = field(default_factory=set)  # 줄 앞 번호 묶음을 연 줄들의 글 언어(다시 매긴 목록 판정)
    lines: list[_RawLine] = field(default_factory=list)
    path: str = ""  # 합친 뒤의 경로


class _Collector:
    """나온 마디와 줄을 문서 차례로 모은다 — 그림 블록은 바로 앞 글 줄의 토큰이 되거나 그림 줄이 된다."""

    def __init__(self, images: Mapping[str, str], default_lang: str, blocks: Iterable[ExtractedBlock] = ()) -> None:
        self.occurrences: list[_Occurrence] = []
        self.scope_langs: dict[int, str] = {}  # 읽기 길이 다 읽은 뒤 채운다
        self.default_lang = default_lang
        self._images = images
        self._n_lines = 0
        self._last_text_seq: int | None = None  # 가장 최근의 그림 아닌 블록
        self._host: tuple[_Occurrence, _RawLine] | None = None  # 블록 글 전체로 만든 가장 최근 줄(그림 자리의 기준)
        self._pending_icons: list[tuple[_Occurrence, str, int]] = []  # 뒤 글 줄을 기다리는 아이콘 (마디, md5, 블록 seq)(N6-R1)
        self._last_host: _RawLine | None = None  # 아이콘을 품을 수 있는 가장 최근 줄
        # 섹션 바로 아래에서 줄 앞 번호가 연 지금의 묶음(G3) — 그 섹션의 뒤 줄은 다음 번호 · 섹션 끝까지 이 묶음에 든다.
        # 그 섹션 아래에 다른 마디(WI 글자 묶음 · 아랫조항 · 단계)가 열리면 끝난다
        self._auto_groups: dict[_Occurrence, _Occurrence] = {}
        # 섹션마다 열쇠 → [(첫 줄의 글 언어, 묶음)] — 같은 언어에 같은 열쇠가 또 나오면(다시 매긴 목록) 그 섹션 · 언어는 저절로 열지 않는다
        self._section_keys: dict[_Occurrence, dict[str, list[tuple[str | None, _Occurrence]]]] = {}
        self.restarted: set[tuple[_Occurrence, str | None]] = set()  # (섹션, 글 언어) — 합칠 때 그 묶음들의 줄을 섹션으로 되돌린다
        self._worded_rows = _find_worded_rows(blocks)
        # 첫 열의 글 없는 번호뿐인 칸(자동 번호)의 번호 — 같은 마디 · 같은 행의 다음 칸이 받는다 (마디, 표, 행, 번호)
        self._pending_label: tuple[_Occurrence, int | None, int | None, str] | None = None

    def open(
        self, segment: str, level: str, *, parts: tuple[int | str, ...] = (), label: str = "",
        parent: _Occurrence | None = None, scope: int = 0, title: str = "",
    ) -> _Occurrence:
        occurrence = _Occurrence(
            segment=segment, level=level, number_parts=parts, label=label or _format_label(level, parts, segment),
            parent=parent, scope=scope, title=title[:TITLE_MAX_CHARS],
        )
        self.occurrences.append(occurrence)
        if parent is not None:
            self._auto_groups.pop(parent, None)
        return occurrence

    def note(self, block: ExtractedBlock) -> None:
        """읽기 길이 블록마다 한 번 부른다 — 줄이 되지 않는 블록(라벨 칸 · 잡음)도 그림 자리의 기준에서 빠지게."""
        if block.kind != "figure":
            self._last_text_seq = block.seq

    def add(self, target: _Occurrence | None, block: ExtractedBlock, kind: str, text: str | None = None) -> None:
        """블록을 target의 줄로 — 빈 글은 줄이 아니다. text를 따로 주면(칸 글의 일부) 그림 자리의 기준이 되지 않는다."""
        if block.kind == "figure":
            self._add_figure(self._auto_groups.get(target, target) if target is not None else None, block)
            return
        body = block.text if text is None else text
        in_table = block.kind == "table_cell"
        is_first_column = not in_table or block.col_index in (None, 0)
        label = _read_front_label(block) if text is None and in_table and is_first_column else None
        if target is None or not has_visible_char(body):
            if target is not None and label is not None:
                self._pending_label = (target, block.table_index, block.row_index, label)
            return
        pending, self._pending_label = self._pending_label, None
        # 묶음을 여는 줄 — 번호 뒤에 글이 있어야 하고(번호뿐인 문단은 열지 않는다), 표에서는 행의 첫 열만(그 칸에 글이 없으면 같은 행의
        # 다음 칸에 글이 있을 때만 — 판 · 날짜 · 규격 값 칸을 집지 않게). 첫 열의 번호뿐인 칸(자동 번호)의 번호는 같은 행의 다음 칸이 받는다
        if pending is not None and pending[0] is target and (pending[1], pending[2]) == (block.table_index, block.row_index):
            can_open, label = _has_letter(body), pending[3]
        elif in_table:
            can_open = is_first_column and (_has_letter(body) or (block.table_index, block.row_index) in self._worded_rows)
        else:
            can_open = _has_letter(body)
        target = self._route(target, body, label if can_open else None, can_open=can_open)
        line = self._append(target, kind, body, block.seq)
        if text is None:
            self._host = (target, line)

    def _route(self, target: _Occurrence, text: str, label: str | None, *, can_open: bool) -> _Occurrence:
        """줄이 들 마디 — 섹션 바로 아래 줄(줄 마디 안이 아닌 줄)에 줄 앞 번호가 있으면 거기서 묶음을 연다(G3). 묶음은 한 단계뿐이다.
        문서 정보 · 관계 문서에는 열지 않는다. 같은 섹션에 같은 열쇠가 다른 글 언어로 또 나오면(한/영이 번갈아 든 세트) 앞 묶음을 다시
        쓰고, 같은 언어로 또 나오면 그 섹션 · 언어를 다시 매긴 목록으로 적어 둔다(합칠 때 묶음을 걷는다 — `#2`를 만들지 않는다)."""
        current = self._auto_groups.get(target, target)
        if target.level == LEVEL_LINE or target.segment in _NO_GROUP_PARTS or not can_open:
            return current
        key = read_line_front_number(text, label)
        if key is None:
            return current
        lang = detect_language(text)
        seen = self._section_keys.setdefault(target, {}).setdefault(key, [])
        if any(seen_lang == lang for seen_lang, _ in seen):
            self.restarted.add((target, lang))
        elif lang is not None and seen and all(seen_lang is not None for seen_lang, _ in seen):
            group = seen[0][1]
            group.start_langs.add(lang)
            self._auto_groups[target] = group
            return group
        group = self.open(key, LEVEL_LINE, parts=(key,), label=key, parent=target, scope=target.scope)
        group.auto_start, group.start_langs = True, {lang}
        seen.append((lang, group))
        self._auto_groups[target] = group
        return group

    def _add_figure(self, target: _Occurrence | None, block: ExtractedBlock) -> None:
        md5 = self._images.get(block.image_part or "")
        inline = block.signals.get(INLINE_SIGNAL)
        at = inline.get("at") if isinstance(inline, dict) else None
        host = self._host
        is_icon = md5 is not None and is_icon_block(block.signals)
        if isinstance(at, int) and host is not None and host[1].block_seq == self._last_text_seq and host[0] is target:
            if is_icon and can_host_icon(host[1].kind, host[1].text):  # 글 속 아이콘 — 그 줄의 자리 토큰(N6-R1)
                host[1].tokens.append({"at": min(max(at, 0), len(host[1].text)), "md5": md5})
                return
            if md5 is None:
                return
        if target is None:
            return
        if is_icon:
            # 그림만 든 문단 · 품지 못하는 줄(제목)의 아이콘은 줄이 아니다(N6-R1) — 뒤 글 줄 앞에 토큰으로(As-is와 같은 규칙,
            # icon_rules.can_host_icon). 문서 끝까지 뒤 글 줄이 없으면 finish_icons가 앞 글 줄 끝에 붙인다
            self._pending_icons.append((target, md5, block.seq))
            return
        # 글 속 큰 그림도 그림 줄이다(U5)
        line = self._append(target, KIND_FIGURE, "", block.seq)
        if md5 is not None:
            line.tokens.append({"at": 0, "md5": md5})

    def _append(self, target: _Occurrence, kind: str, text: str, block_seq: int) -> _RawLine:
        line = _RawLine(kind=kind, text=text, block_seq=block_seq, order=self._n_lines)
        self._n_lines += 1
        target.lines.append(line)
        if can_host_icon(kind, text):
            if self._pending_icons:
                line.tokens[:0] = [{"at": 0, "md5": md5} for _, md5, _ in self._pending_icons]
                self._pending_icons = []
            self._last_host = line
        return line

    def finish_icons(self) -> None:
        """뒤 글 줄을 못 만난 아이콘 — 마지막 글 줄 끝에, 글 줄이 하나도 없으면 그 마디의 그림 줄로 남긴다(As-is와 같다)."""
        for target, md5, block_seq in self._pending_icons:
            if self._last_host is not None:
                self._last_host.tokens.append({"at": len(self._last_host.text), "md5": md5})
            else:
                figure = _RawLine(kind=KIND_FIGURE, text="", block_seq=block_seq, order=self._n_lines, tokens=[{"at": 0, "md5": md5}])
                self._n_lines += 1
                target.lines.append(figure)
        self._pending_icons = []


def _pick_majority(votes: Iterable[str | None]) -> str | None:
    """ko · en 다수결 — 표가 없거나 같으면 None."""
    counts = Counter(vote for vote in votes if vote in OUTPUT_LANGS)
    return None if counts["ko"] == counts["en"] else max(OUTPUT_LANGS, key=lambda lang: counts[lang])


def _get_ko_ratio(votes: Iterable[str | None]) -> float:
    """ko 표 / (ko + en) 표 — 표가 없으면 0."""
    counts = Counter(vote for vote in votes if vote in OUTPUT_LANGS)
    total = counts["ko"] + counts["en"]
    return counts["ko"] / total if total else 0.0


@dataclass
class _SetVotes:
    """세트(언어 범위) 하나의 표 — texts는 줄 · 제목마다 detect_language, styles는 단계 칸 스타일 꼬리(WI만)."""

    texts: list[str | None] = field(default_factory=list)
    styles: list[str] = field(default_factory=list)


def _pick_set_langs(votes: Mapping[int, _SetVotes], pairs: Iterable[tuple[int, int]], default_lang: str) -> dict[int, str]:
    """세트 언어 판정 — 두 읽기 길이 이 함수 하나를 쓴다(G15). pairs는 같은 내용을 두 언어로 쓴 두 반쪽(SOP의 두 세트, WI의
    같은 번호 Chapter 표 둘).

    - 짝 없는 세트(한 언어 문서 · 짝 없는 Chapter 표): 스타일 꼬리 다수결 → 글 다수결 → 문서 첫 언어(지금까지와 같다).
    - 짝인 두 반쪽은 서로 다른 언어다(수정안 B1). 저마다 글 다수결이 먼저이고 스타일 꼬리는 글로 정해지지 않을 때만 —
      영문 표를 국문 표에서 복사해 영어 단계 칸에도 `[Kor]`가 붙은 WI가 있다. 한쪽만 정해지면 다른 쪽은 그 반대 언어.
      둘이 같은 언어로 나오면: 둘 다 en이고 한국어 줄 비율의 차이가 `_KO_RATIO_GAP` 이상일 때만 큰 반쪽이 ko, 다른 쪽이 en이다 —
      국문 반쪽에도 적용 범위 표 · 공장 이름 같은 영어 칸이 많아 다수결로는 en이 되는 SOP가 있다. 둘 다 ko(영문 반쪽에는 한글이
      없으니 진짜 두 반쪽이 아니다)이거나 차이가 문턱 아래면(한 언어 문서에 오기로 두 번 나온 같은 번호 · 둘 다 빈 표) 짝 없는
      세트와 같은 차례로 정한다 — 대개 같은 언어로 남아 같은 경로에 `#2`와 `duplicate_path` 경고가 붙고 사람이 본다.
    """
    pairs = list(pairs)
    paired = {scope for pair in pairs for scope in pair}
    langs: dict[int, str | None] = {}
    for scope, vote in votes.items():
        text, style = _pick_majority(vote.texts), _pick_majority(vote.styles)
        langs[scope] = (text or style) if scope in paired else (style or text)
    for first, second in pairs:
        one, two = langs[first], langs[second]
        if one is None or two is None:
            if (known := one or two) is not None:
                langs[first], langs[second] = one or _OTHER_LANG[known], two or _OTHER_LANG[known]
            continue
        if one != two:
            continue
        ratios = _get_ko_ratio(votes[first].texts), _get_ko_ratio(votes[second].texts)
        if one == "en" and abs(ratios[0] - ratios[1]) >= _KO_RATIO_GAP:
            langs[first], langs[second] = ("ko", "en") if ratios[0] > ratios[1] else ("en", "ko")
            continue
        for scope in (first, second):  # 가를 근거가 뚜렷하지 않다 — 짝 없는 세트와 같은 차례(꼬리 먼저)로
            langs[scope] = _pick_majority(votes[scope].styles) or one
    return {scope: lang or default_lang for scope, lang in langs.items()}


def _get_paragraph_kind(block: ExtractedBlock) -> str:
    if any(flag.startswith(CAPTION_OF_FLAG) for flag in block.flags):
        return KIND_CAPTION
    return KIND_HEADING if block.heading_level is not None else KIND_SENTENCE


def _has_appendix_title_style(blocks: Iterable[ExtractedBlock]) -> bool:
    return any(
        _APPENDIX_TITLE_STYLE in _get_style(item) for block in blocks for item in (block, *_iter_title_paragraphs(block))
    )


def _read_appendix(block: ExtractedBlock, *, styled_only: bool) -> tuple[int | None, str] | None:
    """부록 제목 문단이면 (번호, 제목) — 스타일 이름에 Appendix title이 있거나 글이 `Appendix <n>`으로 시작한다(N4-R2 · R3).

    문서에 부록 제목 스타일이 있으면(styled_only) 그 스타일 문단만 부록 제목이다 — 템플릿 문서의 본문에는 "Appendix 1 …"으로
    시작하는 줄(부록 목록 · 참조 문장)이 흔하다. 스타일이 없는 문서는 글로 보되 문장(마침표로 끝나는 글)은 제목이 아니다.
    스타일만 맞고 글에 번호가 없으면 번호는 None이다(부르는 쪽이 차례로 매긴다).
    """
    if block.kind != "paragraph" or block.part != "body" or block.table_index is not None:
        return None
    text = _flatten(block.text)
    match = _APPENDIX_RE.match(text)
    if _APPENDIX_TITLE_STYLE in _get_style(block):
        return (int(match.group(1)), _flatten(text[match.end():])) if match is not None else (None, text)
    if styled_only or match is None:
        return None
    title = _flatten(text[match.end():])
    if title.endswith(tuple(SENTENCE_TERMINATORS)) or not is_heading_like(text):
        return None
    return int(match.group(1)), title


def _collect_table_cells(blocks: Sequence[ExtractedBlock]) -> dict[int, list[ExtractedBlock]]:
    """표 → 제 칸 블록들(읽은 차례) — 칸 안 표의 칸은 그 안쪽 표의 것이다."""
    cells: dict[int, list[ExtractedBlock]] = {}
    for block in blocks:
        if block.kind == "table_cell" and block.table_index is not None:
            cells.setdefault(block.table_index, []).append(block)
    return cells


def _join_table_text(cells: Iterable[ExtractedBlock]) -> str:
    return " | ".join(_fold(cell.text) for cell in cells)


# --- WI 읽기 (N4-R2) ---

_ROLE_SUMMARY, _ROLE_TOC, _ROLE_MARKER, _ROLE_DOCINFO, _ROLE_REL, _ROLE_FLOW, _ROLE_CHAPTER, _ROLE_OTHER = range(8)
_MARKER_TEXTS = frozenset({"document information", "table of contents", "instruction", "document relationships"})
_KEY_POINT = "key point"
_PART_HEADS = {_ROLE_DOCINFO: "document information", _ROLE_REL: "document relationships", _ROLE_FLOW: "process flow"}
_PART_SEGMENTS = {_ROLE_DOCINFO: PART_DOCINFO, _ROLE_REL: PART_REL, _ROLE_FLOW: PART_FLOW}


def _classify_wi_table(cells: Sequence[ExtractedBlock]) -> int:
    """바깥 표 하나의 구실 — Chapter 표를 먼저 본다(본문 글에 Language · Chapter 같은 낱말이 있어도 Chapter 표다)."""
    if not cells:
        return _ROLE_OTHER
    first, text = _fold(cells[0].text), _join_table_text(cells)
    if _CHAPTER_RE.match(first) is not None:
        return _ROLE_CHAPTER
    if "summary of changes" in text:
        return _ROLE_SUMMARY
    folded = {_fold(cell.text) for cell in cells}
    if "language" in folded and "chapter" in folded:
        return _ROLE_TOC
    if "governing sop" in text and "applicability" in text:
        return _ROLE_DOCINFO
    if "associated documents" in text:
        return _ROLE_REL
    if first == "process flow":
        return _ROLE_FLOW
    if len(cells) == 1 and first in _MARKER_TEXTS:
        return _ROLE_MARKER
    return _ROLE_OTHER


def _read_toc_titles(cells: Sequence[ExtractedBlock]) -> dict[tuple[str, int], str]:
    """목차 표 → {(언어, Chapter 번호): Description}. Language 칸은 세로로 합쳐져 있어 그 행부터 다음 Language 칸 전까지다."""
    rows: dict[int, list[ExtractedBlock]] = {}
    for cell in cells:
        if cell.row_index is not None:
            rows.setdefault(cell.row_index, []).append(cell)
    columns: dict[str, int] = {}
    titles: dict[tuple[str, int], str] = {}
    lang: str | None = None
    for row_index in sorted(rows):
        row = {cell.col_index: cell for cell in rows[row_index] if cell.col_index is not None}
        if not columns:
            names = {_fold(cell.text): col for col, cell in row.items()}
            if "language" in names and "chapter" in names:
                columns = {name: names[name] for name in ("language", "chapter", "description") if name in names}
            continue
        named = _fold(row[columns["language"]].text) if columns["language"] in row else ""
        if named:
            lang = "ko" if named in _KO_NAMES else "en" if named in _EN_NAMES else detect_language(named)
        chapter = _fold(row[columns["chapter"]].text) if columns["chapter"] in row else ""
        description = row.get(columns.get("description", -1))
        if lang is not None and chapter.isdecimal() and len(chapter) <= 4 and description is not None:
            titles.setdefault((lang, int(chapter)), _flatten(description.text))
    return titles


class _WiReader:
    """WI 템플릿 꼴을 블록 차례로 읽는 상태 기계 — 표의 구실은 미리 정하고, 행의 구실은 그 행의 첫 칸으로 정한다."""

    def __init__(
        self, blocks: Sequence[ExtractedBlock], tables: Sequence[ExtractedTable], images: Mapping[str, str],
        default_lang: str, *, has_halves: bool = True,
    ) -> None:
        self.collector = _Collector(images, default_lang, blocks)
        self._has_halves = has_halves  # 거짓이면(한 언어 문서) 같은 번호 Chapter 표 둘은 짝이 아니라 오기다 — `#2` · 경고로 남긴다
        self._blocks = blocks
        self._roots = _map_root_tables(tables)
        self._cells = _collect_table_cells(blocks)
        root_tables = [index for index in self._cells if self._roots.get(index, index) == index]
        self._roles = {index: _classify_wi_table(self._cells[index]) for index in root_tables}
        chapter_tables = [index for index in root_tables if self._roles[index] == _ROLE_CHAPTER]
        self._chapter_order = {index: order for order, index in enumerate(chapter_tables)}
        self._toc: dict[tuple[str, int], str] = {}
        for index in root_tables:
            if self._roles[index] == _ROLE_TOC:
                self._toc.update(_read_toc_titles(self._cells[index]))
        self._styled_appendix = _has_appendix_title_style(blocks)
        self._n_chapters_seen = 0  # 지금까지 지난 Chapter 표 수 — 몸통 밖 부분의 언어 범위를 정한다
        self._n_appendices = 0  # 지금 세트에서 나온 부록 수(번호 없는 부록 제목의 차례)
        self._current: _Occurrence | None = None  # 표 밖 글 · 모르는 표 · 칸 안 표가 붙는 마디
        self._kind = KIND_CELL  # 지금 행의 칸이 될 줄 종류
        self._table: int | None = None  # 지금 읽는 바깥 표
        self._row: int | None = None
        self._skip = False  # 지금 바깥 표(행)의 칸은 줄이 아니다
        self._chapter: _Occurrence | None = None
        self._step: _Occurrence | None = None
        self._letters: dict[str, _Occurrence] = {}  # 지금 단계(없으면 Chapter) 아래의 줄 글자 → 줄 마디
        self._is_key_point = False
        self._merged_until = -1  # 줄 글자 칸이 세로로 합쳐 덮는 마지막 행
        self._last_line: tuple[tuple[str, str | None], _Occurrence] | None = None  # 바로 앞 라벨 행의 (라벨, 마디) — 같은 라벨의 이어짐 판정
        self._label_seqs: frozenset[int] = frozenset()  # 지금 행에서 줄이 되지 않는 칸들(라벨 칸 · 제목으로 쓴 칸)
        self._title_rest: tuple[int, str] | None = None  # (단계 칸 seq, 단계 이름 아래 문단들)
        self._chapter_rows: dict[int, list[ExtractedBlock]] = {}
        self._style_votes: dict[int, list[str]] = {}
        self._chapters: list[tuple[_Occurrence, int]] = []  # (Chapter 마디, Chapter 번호) — 제목을 목차로 보충한다

    def read(self) -> _Collector:
        for block in self._blocks:
            for title in _iter_title_paragraphs(block):  # 자동 번호뿐인 부록 제목 — 이 블록 앞에서 부록을 연다
                if _read_appendix(title, styled_only=self._styled_appendix) is not None:
                    self._read_loose(title)
            self.collector.note(block)
            if block.table_index is None:
                self._read_loose(block)
                continue
            root = self._roots.get(block.table_index, block.table_index)
            if root != self._table:
                self._enter_table(root)
            if block.table_index == root and block.kind == "table_cell":
                self._read_cell(block, root)
            elif not self._skip:  # 칸 안 표의 칸 · 칸 안 그림 — 그 행의 마디에 붙는다
                self.collector.add(self._current, block, self._kind)
        self._resolve_languages()
        return self.collector

    def _read_loose(self, block: ExtractedBlock) -> None:
        """표 밖 블록 — 부록 제목이면 부록을 열고, 아니면 지금 마디의 줄(없으면 버린다: 문서 제목 · 안내 글)."""
        if block.part == "textbox" and self._table is not None:
            if not self._skip:  # 칸 안 글 상자 — 그 행의 마디에
                self.collector.add(self._current, block, self._kind)
            return
        self._table, self._row, self._kind, self._skip = None, None, KIND_CELL, False
        appendix = _read_appendix(block, styled_only=self._styled_appendix)
        if appendix is None:
            self.collector.add(self._current, block, _get_paragraph_kind(block))
            return
        self._n_appendices += 1
        number = appendix[0] if appendix[0] is not None else self._n_appendices
        label = f"Appendix {number}"
        self._current = self.collector.open(
            f"part:app{number}", LEVEL_PART, parts=(number,), label=label, title=appendix[1] or label,
            scope=self._pick_scope(follows=True),
        )

    def _pick_scope(self, *, follows: bool) -> int:
        """몸통 밖 부분의 언어 범위 — 부록 · 관계 문서는 앞 Chapter 표, 문서 정보 · 흐름도는 뒤 Chapter 표를 따른다."""
        last = max(len(self._chapter_order) - 1, 0)
        return min(max(self._n_chapters_seen - 1, 0), last) if follows else min(self._n_chapters_seen, last)

    def _enter_table(self, root: int) -> None:
        role = self._roles.get(root, _ROLE_OTHER)
        self._table, self._row, self._kind = root, None, KIND_CELL
        self._skip = role in (_ROLE_SUMMARY, _ROLE_TOC, _ROLE_MARKER)
        if self._skip:
            self._current = None
        elif role in _PART_SEGMENTS:
            segment = _PART_SEGMENTS[role]
            if role == _ROLE_FLOW:
                self._n_appendices = 0  # 흐름도가 새 세트를 연다
            self._current = self.collector.open(
                segment, LEVEL_PART, label=PART_LABELS[segment], title=PART_LABELS[segment],
                scope=self._pick_scope(follows=role == _ROLE_REL),
            )
            self._current.lang_by_text = role in (_ROLE_DOCINFO, _ROLE_REL)
        elif role == _ROLE_CHAPTER:
            self._chapter_rows = {}
            for cell in self._cells[root]:
                if cell.row_index is not None:
                    self._chapter_rows.setdefault(cell.row_index, []).append(cell)
            self._chapter, self._step, self._letters, self._is_key_point, self._merged_until = None, None, {}, False, -1
            self._last_line = None
        elif self._current is None:
            self._skip = True  # 어느 마디에도 들지 않는 모르는 표(표지 등)

    def _read_cell(self, block: ExtractedBlock, root: int) -> None:
        role = self._roles.get(root, _ROLE_OTHER)
        if self._skip:
            return
        if role == _ROLE_CHAPTER:
            if block.row_index != self._row:
                self._row = block.row_index
                self._enter_chapter_row(root, block.row_index if block.row_index is not None else -1)
            self._read_chapter_cell(block)
        elif _fold(block.text) != _PART_HEADS.get(role):  # 부분 표의 머리 칸은 라벨이라 줄이 아니다
            self.collector.add(self._current, block, KIND_CELL)

    def _enter_chapter_row(self, root: int, row_index: int) -> None:
        """Chapter 표 한 행의 구실 — 첫 칸 글로 정한다(N4-R2 행 규칙). 이 행의 칸이 붙을 마디와 줄 종류를 정해 둔다."""
        cells = self._chapter_rows.get(row_index, [])
        first = cells[0]
        self._label_seqs, self._title_rest = frozenset(), None
        if row_index == 0 or self._chapter is None:
            self._open_chapter(root, cells)
            return
        scope = self._chapter.scope
        if row_index <= self._merged_until:  # 세로로 합친 줄 글자 칸 아래 행 — 같은 줄 마디다
            self._kind = KIND_CELL
            return
        number = _read_leading_number(first)
        line = _LINE_RE.fullmatch(_flatten(first.text))
        if number is not None and _STEP_RE.fullmatch(number[0]) is not None:
            self._open_step(first, number, scope)
        elif line is not None:
            self._open_line(first, line, scope)
        elif _fold(first.text) == _KEY_POINT:
            self._last_line = None
            self._is_key_point, self._label_seqs = True, frozenset({first.seq})
            self._current, self._kind = self._chapter, KIND_KEY_POINT
        else:
            self._current = self._chapter if self._is_key_point or self._step is None else self._step
            self._kind = KIND_KEY_POINT if self._is_key_point else KIND_CELL

    def _open_chapter(self, root: int, cells: Sequence[ExtractedBlock]) -> None:
        first = cells[0]
        text = _flatten(first.text)
        match = _CHAPTER_RE.match(text)
        number = int(match.group(1)) if match is not None else 0
        title = _flatten(text[match.end():]) if match is not None else ""
        used = {first.seq}  # 머리 칸은 제목 재료다. 제목이 머리 칸에 있으면 같은 행의 다른 칸은 Chapter의 줄이다
        if not title and len(cells) > 1:
            title = _flatten(cells[1].text)
            used.add(cells[1].seq)
        scope = self._chapter_order.get(root, 0)
        self._n_chapters_seen = scope + 1
        self._chapter = self.collector.open(f"ch{number}", LEVEL_CHAPTER, parts=(number,), scope=scope, title=title)
        self._chapters.append((self._chapter, number))
        self._current, self._kind = self._chapter, KIND_CELL
        self._label_seqs = frozenset(used)

    def _open_step(self, first: ExtractedBlock, number: tuple[str, int, str], scope: int) -> None:
        label = number[0].rstrip(".")
        # 단계 이름은 번호 뒤 첫 문단이고 그 아래 문단들은 단계의 줄이다 — 번호만 든 문단이면 다음 문단까지가 이름이다
        title, _, after = first.text[number[1]:].partition("\n")
        if not has_visible_char(title):
            title, after = after, ""
        tail = _STYLE_TAILS.get(_get_style(first)[-5:])
        if tail is not None:
            self._style_votes.setdefault(scope, []).append(tail)
        # 번호의 앞 마디가 Chapter 번호와 달라도 적힌 번호를 그대로 쓴다(문서 오기를 고치지 않는다)
        parts = tuple(int(part) for part in label.split("."))
        self._step = self.collector.open(
            label, LEVEL_STEP, parts=parts, parent=self._chapter, scope=scope, title=_flatten(title),
        )
        # 타자로 친 번호인데 앞 마디가 Chapter 번호와 다르다 — 설명 글의 숫자("2.5 mL를 …")일 수 있다
        chapter_number = self._chapter.number_parts[0] if self._chapter is not None and self._chapter.number_parts else None
        self._step.is_suspicious = number[2] != NUMBER_AUTO and parts[0] != chapter_number
        self._letters, self._is_key_point, self._last_line = {}, False, None
        self._current, self._kind, self._label_seqs = self._step, KIND_CELL, frozenset({first.seq})
        self._title_rest = (first.seq, after)

    def _open_line(self, first: ExtractedBlock, line: re.Match[str], scope: int) -> None:
        letter, sub = line.group(1), line.group(2)
        key = (letter, sub)
        if self._last_line is not None and self._last_line[0] == key:
            # 바로 앞 라벨 행과 같은 라벨이 다시 적힌 행(작성자가 그림 행마다 라벨을 되적는다) — 새 마디가 아니라 앞 마디의 이어짐이다.
            # 사이에 다른 라벨 행이 끼면 `_last_line`이 바뀌어 여기 오지 않고 지금처럼 새 마디 + duplicate_path 경고다
            self._current, self._kind, self._label_seqs = self._last_line[1], KIND_CELL, frozenset({first.seq})
            self._is_key_point = False
            if first.row_index is not None and first.row_span > 1:
                self._merged_until = first.row_index + first.row_span - 1
            return
        container = self._step if self._step is not None else self._chapter
        parent = self._letters.get(letter, container) if sub is not None else container
        parts: tuple[int | str, ...] = (letter,) if sub is None else (letter, int(sub))
        # 제목은 비운다 — 행 글은 그 마디의 줄로 한 번만 든다(원칙 1, 1차 T2). 전에는 같은 칸 글을 이어 제목에도 넣어 두 번이었다
        occurrence = self.collector.open(
            _format_label(LEVEL_LINE, parts, letter), LEVEL_LINE, parts=parts, parent=parent, scope=scope,
        )
        if sub is None:
            self._letters[letter] = occurrence
        self._last_line = (key, occurrence)
        self._is_key_point = False
        self._current, self._kind, self._label_seqs = occurrence, KIND_CELL, frozenset({first.seq})
        if first.row_index is not None and first.row_span > 1:
            self._merged_until = first.row_index + first.row_span - 1

    def _read_chapter_cell(self, block: ExtractedBlock) -> None:
        if block.seq in self._label_seqs:
            if self._title_rest is not None and self._title_rest[0] == block.seq:
                self.collector.add(self._current, block, KIND_CELL, self._title_rest[1])  # 단계 이름 아래 문단들
            return
        self.collector.add(self._current, block, self._kind)

    def _resolve_languages(self) -> None:
        """Chapter 표마다 세트 언어(`_pick_set_langs`) — 같은 번호의 Chapter 표 둘은 두 반쪽의 짝이다(언어 배치가 한 언어인
        문서는 빼고). 표는 그 표 마디의 제목 · 줄의 글과 단계 칸 스타일 꼬리([Kor] · [Eng]). Chapter 제목이 비었으면 목차 표의
        그 언어 · 그 Chapter 행으로 채운다."""
        votes = {scope: _SetVotes(styles=self._style_votes.get(scope, [])) for scope in range(max(len(self._chapter_order), 1))}
        for occurrence in self.collector.occurrences:
            if occurrence.level == LEVEL_PART:
                continue
            texts = votes[occurrence.scope].texts
            texts.append(detect_language(occurrence.title))
            texts.extend(detect_language(line.text) for line in occurrence.lines)
        scopes_by_number: dict[int, list[int]] = {}
        for chapter, number in self._chapters:
            scopes_by_number.setdefault(number, []).append(chapter.scope)
        pairs = [(scopes[0], scopes[1]) for scopes in scopes_by_number.values() if len(scopes) == 2 and self._has_halves]
        self.collector.scope_langs.update(_pick_set_langs(votes, pairs, self.collector.default_lang))
        for chapter, number in self._chapters:
            if not chapter.title:
                chapter.title = self._toc.get((self.collector.scope_langs[chapter.scope], number), "")[:TITLE_MAX_CHARS]


def _read_wi(
    blocks: Sequence[ExtractedBlock], tables: Sequence[ExtractedTable], images: Mapping[str, str], default_lang: str,
    *, has_halves: bool = True,
) -> _Collector:
    return _WiReader(blocks, tables, images, default_lang, has_halves=has_halves).read()


# --- 조항 읽기 (N4-R3) ---


@dataclass(frozen=True)
class _TocView:
    """noise.find_toc_block_ids가 읽는 칸 — 목차 판정은 그 함수 하나다."""

    id: int
    kind: str
    part: str
    text: str
    signals: Mapping[str, object] | None


def _find_noise_blocks(blocks: Sequence[ExtractedBlock], tables: Sequence[ExtractedTable]) -> set[int]:
    """나무에 넣지 않는 블록 seq — 목차 문단과 변경 요약 표(그 안의 표 포함)."""
    noise = find_toc_block_ids([_TocView(block.seq, block.kind, block.part, block.text, block.signals) for block in blocks])
    roots = _map_root_tables(tables)
    cells = _collect_table_cells(blocks)
    summaries = {
        index for index, own in cells.items()
        if roots.get(index, index) == index and "summary of changes" in _join_table_text(own)
    }
    noise.update(
        block.seq for block in blocks
        if block.table_index is not None and roots.get(block.table_index, block.table_index) in summaries
    )
    return noise


def _read_clause_number(block: ExtractedBlock, *, in_appendix: bool) -> tuple[str, int, str] | None:
    """조항 문단이면 (번호, 번호 끝 자리, 어떻게 열렸나) — 표 밖 문단의 번호가 숫자 꼴이고 제목 스타일 · 개요 수준(`_OPENED_STYLED`),
    Word 자동 번호 두 마디 이상(`_OPENED_AUTO`), 손으로 친 번호 두 마디 이상 + 제목다움(`_OPENED_SHAPE`) 가운데 하나에 맞는다.

    자동 번호는 문서 구조 자체라 제목다움을 보지 않는다 — 스타일에 언어 꼬리가 없는 템플릿(SOP-00052 `SBL_Text 3`)에서 같은 문장이
    영어로는 60자를 넘어 줄 · 한국어로는 60자 안이라 섹션이 되던 것을 막는다(1차 B1). 손으로 친 번호는 문장 앞 숫자("0.5 M 용액")를
    막으려 지금처럼 제목다움을 본다.

    한 마디 번호의 번호 목록 문단(제목답지 않은 `1.` · `2.`)은 조항이 아니라 줄이다. 부록 스타일 문단과, 부록 안에서 제목다움만으로
    걸리는 번호는 조항으로 보지 않는다 — 부록 본문은 번호를 1부터 다시 매긴다(템플릿의 Appendix 1~4 스타일).
    """
    if block.kind != "paragraph" or block.part != "body" or block.table_index is not None:
        return None
    number = _read_leading_number(block)
    if number is None or number[2] == NUMBER_CELL or _CLAUSE_RE.fullmatch(number[0]) is None:
        return None
    style = _get_style(block)
    if _APPENDIX_STYLE in style:
        return None
    label = number[0].rstrip(".")
    if block.heading_level is not None or style.startswith(_HEADING_STYLE_HEADS) or _TEXT_STYLE_RE.search(style) is not None:
        return label, number[1], _OPENED_STYLED
    if "." not in label or in_appendix:
        return None
    if number[2] == NUMBER_AUTO:
        return label, number[1], _OPENED_AUTO
    return (label, number[1], _OPENED_SHAPE) if is_heading_like(block.text) else None


class _ClauseReader:
    """조항 문단이 마디를 열고, 그 아래 문단 · 표 칸은 다음 조항 전까지 그 조항의 줄이다. 첫 조항의 번호가 다시 나오면 다음 세트다."""

    def __init__(
        self, blocks: Sequence[ExtractedBlock], tables: Sequence[ExtractedTable], images: Mapping[str, str],
        default_lang: str,
    ) -> None:
        self.collector = _Collector(images, default_lang, blocks)
        self._blocks = blocks
        self._noise = _find_noise_blocks(blocks, tables)
        self._styled_appendix = _has_appendix_title_style(blocks)
        self._current: _Occurrence | None = None
        self._open: dict[str, _Occurrence] = {}  # 지금 세트에서 번호 → 가장 최근 조항(윗마디 찾기)
        self._first_number: str | None = None
        self._scope = 0
        self._in_appendix = False
        self._n_appendices = 0

    def read(self) -> _Collector:
        for block in self._blocks:
            for title in _iter_title_paragraphs(block):  # 자동 번호뿐인 부록 제목 — 이 블록 앞에서 부록을 연다
                self._open_appendix(title)
            self.collector.note(block)
            if block.seq in self._noise:
                continue
            if block.kind == "table_cell":
                self.collector.add(self._current, block, KIND_CELL)
                continue
            if block.kind == "figure":
                self.collector.add(self._current, block, KIND_FIGURE)
                continue
            if not self._open_appendix(block) and not self._open_clause(block):
                self.collector.add(self._current, block, _get_paragraph_kind(block))
        self._resolve_languages()
        return self.collector

    def _open_appendix(self, block: ExtractedBlock) -> bool:
        appendix = _read_appendix(block, styled_only=self._styled_appendix)
        if appendix is None:
            return False
        self._n_appendices += 1
        number = appendix[0] if appendix[0] is not None else self._n_appendices
        label = f"Appendix {number}"
        self._current = self.collector.open(
            f"part:app{number}", LEVEL_PART, parts=(number,), label=label, title=appendix[1] or label, scope=self._scope,
        )
        self._in_appendix = True
        return True

    def _open_clause(self, block: ExtractedBlock) -> bool:
        clause = _read_clause_number(block, in_appendix=self._in_appendix)
        if clause is None:
            return False
        number, end, opened = clause
        title = _flatten(block.text[end:])[:TITLE_MAX_CHARS]
        twin = self._current
        if (
            twin is not None and twin.level == LEVEL_CLAUSE and twin.segment == number and not twin.twin_title
            and {detect_language(twin.title), detect_language(title)} == set(OUTPUT_LANGS)
        ):
            # 그 조항이 아직 열려 있는데(사이에 다른 조항이 없다) 같은 번호가 다른 언어 제목으로 또 나왔다 — 한/영이 번갈아 나오는
            # 옛 꼴이다. 새 마디(와 새 세트)가 아니라 같은 조항의 다른 언어 제목이고, 뒤따르는 글도 그 조항의 줄이다
            twin.twin_title = title
            return True
        if self._first_number is None:
            self._first_number = number
        elif number == self._first_number:  # 첫 조항이 다시 나왔다 — 다음 세트
            self._scope += 1
            self._open, self._n_appendices = {}, 0
        parts = number.split(".")
        parent = next(
            (self._open[prefix] for size in range(len(parts) - 1, 0, -1) if (prefix := ".".join(parts[:size])) in self._open),
            None,
        )
        self._current = self.collector.open(
            number, LEVEL_CLAUSE, parts=tuple(int(part) for part in parts), parent=parent, scope=self._scope, title=title,
        )
        # 제목다움만으로 열린 조항인데 앞 마디가 0이거나 윗조항이 없다 — 문장 앞의 숫자("0.5 M 용액")일 수 있다. 자동 번호는 문서 구조다
        self._current.is_suspicious = opened == _OPENED_SHAPE and (parts[0] == "0" or parent is None)
        self._current.title_is_body = opened != _OPENED_STYLED
        self._open[number] = self._current
        self._in_appendix = False
        return True

    def _resolve_languages(self) -> None:
        """세트 언어(`_pick_set_langs`) — 표는 그 세트 본문 줄의 언어와 본문 스타일 문단이 연 조항의 제목(그 세트 언어로 쓴 본문
        문장 — 1차 B1, 깊은 자동 번호 문단이 조항이 되면 한글 세트에 남는 줄은 영어 표 칸 · 장비 이름뿐일 수 있다). 제목 스타일 ·
        개요 수준으로 열린 조항의 제목은 세지 않는다(한글 세트도 절 제목은 영어일 수 있다). 세트가 둘이면 두 반쪽의 짝이다."""
        votes = {scope: _SetVotes() for scope in range(self._scope + 1)}
        for occurrence in self.collector.occurrences:
            texts = votes[occurrence.scope].texts
            if occurrence.title_is_body:
                texts.append(detect_language(occurrence.title))
            texts.extend(detect_language(line.text) for line in occurrence.lines)
        pairs = [(0, 1)] if self._scope == 1 else []
        self.collector.scope_langs.update(_pick_set_langs(votes, pairs, self.collector.default_lang))


def _read_clauses(
    blocks: Sequence[ExtractedBlock], tables: Sequence[ExtractedTable], images: Mapping[str, str], default_lang: str
) -> _Collector:
    return _ClauseReader(blocks, tables, images, default_lang).read()


def _read_plain(
    blocks: Sequence[ExtractedBlock], tables: Sequence[ExtractedTable], images: Mapping[str, str], default_lang: str
) -> _Collector:
    """조항이 하나도 없는 문서 — 잡음(목차 · 변경 요약 표)을 뺀 문서 전체가 마디 하나(part:doc)의 줄이다."""
    collector = _Collector(images, default_lang, blocks)
    noise = _find_noise_blocks(blocks, tables)
    document = collector.open(PART_DOC, LEVEL_PART, label=PART_LABELS[PART_DOC], title=PART_LABELS[PART_DOC])
    for block in blocks:
        collector.note(block)
        if block.seq not in noise:
            kind = KIND_CELL if block.kind == "table_cell" else _get_paragraph_kind(block)
            collector.add(document, block, kind)
    lang = _pick_majority(detect_language(line.text) for line in document.lines)
    collector.scope_langs[0] = lang or default_lang
    return collector


# --- 세트 합치기 ---


@dataclass(eq=False)
class _Node:
    path: str
    parent: "_Node | None"
    level: str
    label: str
    number_parts: tuple[int | str, ...]
    titles: dict[str, str] = field(default_factory=dict)
    children: list["_Node"] = field(default_factory=list)
    visited: "_Node | None" = None  # 가장 최근에 지난 아랫마디 — 뒤 세트에만 있는 마디를 제자리에 끼운다


def _pick_text_lang(lines: Sequence[_RawLine]) -> str | None:
    """줄 글의 다수결 언어 — 같거나 글이 없으면 None(부른 쪽이 범위 언어를 쓴다). 줄마다 다르게 두지 않는다: 영어 18줄 + 한국어 1줄인
    문서 정보를 줄마다 정하면 한국어 묶음에서 한 줄만 보이고 18줄이 숨는다."""
    votes = Counter(lang for line in lines if (lang := detect_language(line.text)) is not None)
    if votes["en"] == votes["ko"]:
        return None
    return "en" if votes["en"] > votes["ko"] else "ko"


def _fold_auto_groups(collector: _Collector) -> None:
    """줄 앞 번호가 연 묶음을 걷어 줄을 윗마디로 되돌린다 — 윗마디가 섹션이 아니게 된 것(단계가 뒤에 열린 Chapter의 줄 — 묶음은 섹션
    바로 아래에만)과, 그 섹션 · 글 언어에서 같은 열쇠가 또 나온 것(다시 매긴 목록 — 그 섹션은 사람이 연다)(G3)."""
    stepped = {occurrence.parent for occurrence in collector.occurrences if occurrence.level == LEVEL_STEP and occurrence.parent is not None}
    kept: list[_Occurrence] = []
    for occurrence in collector.occurrences:
        parent = occurrence.parent
        restarted = parent is not None and any((parent, lang) in collector.restarted for lang in occurrence.start_langs)
        if occurrence.auto_start and parent is not None and (parent in stepped or restarted):
            occurrence.parent.lines.extend(occurrence.lines)
            occurrence.parent.lines.sort(key=lambda line: line.order)
            continue
        kept.append(occurrence)
    collector.occurrences = kept


def _merge_occurrences(reader: str, collector: _Collector, *, nested: bool) -> TreeDraft:
    """나온 마디를 경로로 합친다 — 같은 경로는 한 마디, 같은 언어에 두 번이면 둘째부터 `#n`.

    nested면 경로가 윗마디 경로에 제 조각을 잇는 꼴(WI `ch1/1.1/A`), 아니면 제 조각 그대로다(조항 `6.1.2`).
    마디 차례는 나무 차례다 — 뒤 세트에만 있는 마디는 그 세트에서 바로 앞에 지난 형제 다음에 끼운다.
    """
    collector.finish_icons()
    _fold_auto_groups(collector)
    root = _Node(path="", parent=None, level="", label="", number_parts=())
    nodes: dict[str, _Node] = {}
    counts: Counter[tuple[str, str]] = Counter()
    duplicates: list[str] = []
    suspicious: dict[str, None] = {}  # 경로(나온 차례, 두 세트의 같은 마디는 한 번)
    lines: list[LineDraft] = []
    # 한 벌짜리 부분이 문서에 두 번이면(반쪽마다 둔 문서) 지금처럼 범위 언어로 두 반쪽을 짝짓는다 — 글로 정하면 둘 다 en일 수 있다
    by_text = Counter(occurrence.segment for occurrence in collector.occurrences if occurrence.lang_by_text)
    langs: dict[_Occurrence, str] = {}  # 나온 마디 → 그 언어(윗마디가 먼저 나온다)
    for occurrence in collector.occurrences:
        lang = collector.scope_langs.get(occurrence.scope, collector.default_lang)
        if occurrence.lang_by_text and by_text[occurrence.segment] == 1:
            lang = _pick_text_lang(occurrence.lines) or lang
        if occurrence.auto_start and occurrence.parent in langs:
            lang = langs[occurrence.parent]  # 줄 앞 번호 묶음은 윗마디 줄과 같은 언어(B2 — 범위 언어가 아니라 윗마디가 정한 언어)
        langs[occurrence] = lang
        parent = nodes[occurrence.parent.path] if occurrence.parent is not None else root
        # 줄 마디(묶음)는 조항 읽기에서도 윗마디 경로에 잇는다 — `6.1/1` · `part:app4/2`(G3)
        is_nested = nested or occurrence.level == LEVEL_LINE
        base = f"{parent.path}/{occurrence.segment}" if is_nested and parent is not root else occurrence.segment
        counts[base, lang] += 1
        path = base if counts[base, lang] == 1 else f"{base}#{counts[base, lang]}"
        if counts[base, lang] > 1:
            duplicates.append(path)
        occurrence.path = path
        if occurrence.is_suspicious:
            suspicious[path] = None
        node = nodes.get(path)
        if node is None:
            node = _Node(path, parent, occurrence.level, occurrence.label, occurrence.number_parts)
            nodes[path] = node
            if parent.visited is None or parent.visited is parent.children[-1]:
                parent.children.append(node)  # 흔한 길 — 문서 차례대로 끝에 붙는다(형제가 아주 많은 문서에서 자리를 찾지 않게)
            else:
                parent.children.insert(parent.children.index(parent.visited) + 1, node)
        node.parent.visited = node  # type: ignore[union-attr]
        title, twin = occurrence.title, occurrence.twin_title
        if twin and detect_language(twin) == lang:
            title, twin = twin, title
        if title and not (occurrence.level == LEVEL_PART and title == occurrence.label):  # 부분의 라벨 제목은 아래에서 채운다
            node.titles.setdefault(lang, title)
        if twin:
            node.titles.setdefault(_OTHER_LANG[lang], twin)
        lines.extend(
            LineDraft(path, lang, line.kind, line.text, line.order, line.block_seq, tuple(line.tokens))
            for line in occurrence.lines
        )
    lines.sort(key=lambda line: line.order_index)
    drafts: list[NodeDraft] = []
    stack = list(reversed(root.children))
    while stack:
        node = stack.pop()
        has_step = any(child.level == LEVEL_STEP for child in node.children)
        # 제 제목이 없는 부분(문서 정보 · 흐름도 · 제목 없는 부록)은 라벨이 두 언어의 제목이다
        fallback = node.label if node.level == LEVEL_PART else ""
        drafts.append(NodeDraft(
            path=node.path, parent_path=node.parent.path if node.parent is not None and node.parent is not root else None,
            level=node.level, label=node.label, number_parts=node.number_parts,
            title_ko=node.titles.get("ko") or fallback, title_en=node.titles.get("en") or fallback, order_index=len(drafts),
            # 섹션: 단계 · 조항 · 부분, 그리고 단계가 없는 Chapter. 줄 마디의 섹션은 find_section_node가 위에서 찾는다
            is_section=node.level in (LEVEL_STEP, LEVEL_CLAUSE, LEVEL_PART) or (node.level == LEVEL_CHAPTER and not has_step),
        ))
        stack.extend(reversed(node.children))
    warnings: list[Mapping[str, object]] = []
    if duplicates:
        detail = {"count": len(duplicates), "paths": duplicates[:MAX_WARNING_PATHS]}
        warnings.append({"kind": WARNING_DUPLICATE_PATH, "detail": detail})
    if suspicious:
        detail = {"count": len(suspicious), "paths": list(suspicious)[:MAX_WARNING_PATHS]}
        warnings.append({"kind": WARNING_SUSPICIOUS_NUMBER, "detail": detail})
    return TreeDraft(reader=reader, nodes=tuple(drafts), lines=tuple(lines), warnings=tuple(warnings))
