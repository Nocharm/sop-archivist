"""두 쪽 같은 파서 — 추출 블록 → 줄 → 문단 · 숨김 처음 값. DB를 모르는 순수 계산(설계 2026-12-10 한 문단 모델 §5).

As-is · To-be가 같은 함수 `parse_document`를 부른다 — 쪽(side) 인자가 없어 같은 docx는 어느 쪽에 올려도 줄 · 문단 · 숨김이 같다.
줄은 As-is 줄 만들기(`asis_lines.build_asis_lines`, v1 골든)를 그대로 쓰고, 문단을 여는지는 `read_paragraph_head` 하나가 정한다(G15).
문단은 늘 이어진 줄 구간이고 비지 않는다. 규칙 스위치(`ParagraphRules`)는 코드 기본값 하나 — 문서마다 고르지 않는다(§5.2).
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Protocol, TypeVar

from app.sop.asis_lines import AsisLineDraft, SourceBlock, SourceTable, build_asis_lines
from app.sop.constants import LINE_NUMBER_MAX, OUTPUT_LANGS, OUTSIDE_FLOW_PARTS, PARAGRAPH_LABEL_KINDS
from app.sop.noise import NOISE_FRONT, NOISE_HISTORY, NOISE_TOC
from app.sop.numbering import NUMBER_AUTO, NUMBER_PAIR
from app.sop.segment import (
    NEUTRAL,
    SENTENCE_TERMINATORS,
    TYPED_NUMBER_RE,
    has_visible_char,
    is_blank_char,
    is_heading_like,
    is_title_shaped,
    trim_blank_range,
)


@dataclass(frozen=True)
class ParagraphRules:
    """문단 자르기 · 숨김 처음 값의 스위치(§5.2). 기본값은 채점 틀(scripts/score_paragraphs.py)이 고른 것이다."""

    heading_style: bool = True  # 제목 스타일 · 개요 수준 · 템플릿 _Text n_ 문단의 번호는 연다
    auto_number_min_parts: int = 2  # Word 자동 번호가 이 마디 수 이상이면 연다(제목다움 안 봄)
    typed_number_needs_heading_shape: bool = True  # 손으로 친 번호는 제목다울 때만
    heading_line_single_part: bool = True  # 제목 줄은 한 마디 번호(7)도 연다
    number_only_cell: bool = True  # 두 마디 이상 번호만 든 표 칸은 연다
    band_table_title: bool = True  # 띠 표 제목 줄은 연다
    wi_frame_rows: bool = True  # WI 틀 표 행의 첫 칸 Chapter · n.m · 글자(A · A-1)는 연다
    wi_front_tables: bool = True  # WI 앞쪽 표(문서 정보 · 관계 문서 · 흐름도)는 보이는 문단을 연다
    appendix_title: bool = True  # 부록 제목은 연다
    line_front_numbers: bool = True  # 섹션 바로 아래 줄 앞 1. · 1.1 · ①은 한 단계 아래 문단을 연다
    max_depth: int = 8  # 이보다 마디가 많은 조항 번호는 문단을 열지 않는다 — 화면 단계의 끝(numbering.MAX_ROW_LEVEL)과 같다(사용자 요청 2026-12-15: 6~8수준 제목). 채점 정답에는 6마디 이상이 없어 5~8은 같은 점수, 3이면 6.1.2.1 제목이 앞 절 줄이 된다
    translation_pair: bool = True  # 열린 문단과 같은 번호 · 다른 언어 줄은 새 문단을 열지 않는다(한영 번갈이)
    order_guard: bool = True  # 1장 앞에서 본문 첫 번호보다 큰 번호(가짜 6.5.1)는 열지 않는다
    front_hidden: bool = True  # 1장 앞은 숨김으로 시작
    toc_hidden: bool = True  # 목차는 숨김으로 시작
    history_hidden: bool = True  # 개정 이력(Summary of Changes)은 숨김으로 시작


DEFAULT_RULES = ParagraphRules()
LABEL_KINDS = PARAGRAPH_LABEL_KINDS  # doc_paragraphs.label_kind CHECK와 같은 튜플
KIND_CLAUSE, KIND_CHAPTER, KIND_STEP, KIND_LETTER, KIND_FRONT, KIND_APPENDIX, KIND_TITLE, KIND_NONE, KIND_TABLE, KIND_FIGURE = LABEL_KINDS
OBJECT_KINDS = (KIND_TABLE, KIND_FIGURE)  # 오브젝트 문단 — 파서는 만들지 않고 사람의 make_object만 만든다(paragraph_edit)


def is_object_kind(label_kind: str) -> bool:
    """표 · 그림 오브젝트 문단의 꼴인가."""
    return label_kind in OBJECT_KINDS

# 줄 앞 번호 문단을 여는 섹션 — 글자 행(WI A · B) · 앞쪽 부분 · 번호 없는 문단 아래에서는 열지 않는다(G3)
_FRONT_NUMBER_SECTIONS = (KIND_CLAUSE, KIND_CHAPTER, KIND_STEP, KIND_APPENDIX)
_OPENING_KINDS = ("heading", "sentence", "cell")  # 문단을 열 수 있는 줄 — 그림 · 캡션 · 표 자리 줄은 열지 않는다
_TABLE_KIND = "table"  # 데이터 표 자리 줄 — 글이 없어 숨김으로 시작한다(칸 줄이 그 표의 글이다)
_BODY_PART = "body"

# 번호 꼴 — 마디마다 네 자리까지(조작한 긴 번호가 label을 넘치지 않게)
_CHAPTER_RE = re.compile(r"Chapter\s*(\d{1,4})(?!\d)\.?", re.IGNORECASE)
_STEP_RE = re.compile(r"\d{1,4}\.\d{1,4}\.?")
_LETTER_RE = re.compile(r"([A-Z])(?:-(\d{1,4}))?")
_CLAUSE_RE = re.compile(r"\d{1,4}(?:\.\d{1,4}){0,8}\.?")
# 번호 칸이 비었는데 제목 줄 글이 번호로 시작한다("6 절차" — 마침표 없는 한 마디 번호는 번호 칸이 읽지 않는다)
_LEADING_CLAUSE_RE = re.compile(r"(\d{1,4}(?:\.\d{1,4}){0,8}\.?)(?=\s)")
_LEADING_LABEL_RE = re.compile(r"(?:[①-⑳]|\d+(?:\.\d+)*\.?)\s*")
# 부록 제목 — 번호 뒤가 점 · 쌍점 · 공백 · 끝일 때만("Appendix 1을 따른다" 같은 문장을 집지 않게)
_APPENDIX_RE = re.compile(r"Appendix\s*(\d{1,4})(?=[.:\s]|$)[.:]?", re.IGNORECASE)
_HEADING_STYLE_HEADS = ("heading", "제목")
_TEXT_STYLE_RE = re.compile(r"_text\s*\d+_")  # 템플릿 제목 스타일 꼴(<접두>_Text 1_Eng) — 소문자로 견준다
_APPENDIX_STYLE, _APPENDIX_TITLE_STYLE = "appendix", "appendix title"
STYLE_SIGNAL = "style"  # extract.docx_reader 신호(추출기 11부터)
EMPTY_LABELS_SIGNAL, LABELS_BEFORE_SIGNAL = "empty_labels", "labels_before"
_SPACES_RE = re.compile(r"\s+")
_LABEL_NOISE_RE = re.compile(r"[\s.:]")  # 라벨만 든 줄 견주기에서 무시하는 글자("Chapter 3." = "Chapter 3")
_PROSE_CLOSERS = " \t\"'”’)]}」』"

# WI 표 구실 — 바깥 표의 칸 글로 정한다(옛 tobe_tree._classify_wi_table의 규칙)
_ROLE_CHAPTER, _ROLE_SUMMARY, _ROLE_TOC, _ROLE_DOCINFO, _ROLE_REL, _ROLE_FLOW = (
    "chapter", "summary", "toc", "docinfo", "rel", "flow",
)
_MARKER_PREFIX = "marker:"  # 칸 하나짜리 표지 표("Document Information" · "Instruction") — 구실 이름 앞에 붙는다
_PART_TITLES = {
    "document information": "Document Information", "document relationships": "Document Relationships",
    "process flow": "Process Flow",
}
_PART_ROLES = {_ROLE_DOCINFO: "document information", _ROLE_REL: "document relationships", _ROLE_FLOW: "process flow"}
_MARKER_NOISE = {"table of contents": NOISE_TOC, "instruction": NOISE_FRONT}  # 문단을 열지 않고 숨기는 WI 표지 칸
_KEY_POINT = "key point"
# 1장 앞(문단 (front))을 표지로 볼 표 밖 글 줄 수 상한 — 표지 제목 · 문서 번호 정도. 넘거나 문장이 있으면 본문일 수 있어 보인다
MAX_FRONT_FLOW_LINES = 3
MAX_TITLE_LINE_CHARS = 120  # 이보다 긴 글은 표지 글이 아니라 문장으로 본다
_FIRST_BODY_NUMBER = (1,)  # 본문 첫 번호 — 맨 위 조항 1 · Chapter 1(order_guard가 그 앞의 더 큰 번호를 막는다)
MAX_CHAPTER_TITLE_CHARS = 40  # 손으로 친 한 마디 번호 장 제목("1. 목적")의 글자 수 상한 — 넘으면 목록 문장으로 본다


@dataclass(frozen=True)
class Head:
    """문단을 여는 줄에서 읽은 것."""

    label: str  # "6.1.2" · "Chapter 2" · "2.1" · "B" · "1" · "Appendix 1" · "Document Information" · ""
    label_kind: str  # LABEL_KINDS
    level: int  # 1부터


@dataclass
class ParsedLine:
    """줄 하나 — As-is 줄 초안(AsisLineDraft)의 칸에 숨김 · 문단 차례와 곁 칸(스타일 · 개요 수준)을 더했다. 글 · 줄 수는 As-is 줄 그대로다."""

    order_index: int
    part: str
    kind: str
    lang: str
    text: str
    number: str | None
    number_hidden_len: int
    number_source: str | None
    hidden: bool
    paragraph_index: int
    block_seq: int
    xml_path: str
    table_index: int | None
    row_index: int | None
    col_index: int | None
    icon_tokens: list[dict[str, object]]
    spans: list[list[int]]
    is_ref: bool
    style: str = ""  # 줄 첫 블록의 문단 스타일 이름(곁 칸 — 문단 규칙만 읽는다)
    heading_level: int | None = None  # 줄 첫 블록의 개요 수준(곁 칸)
    # 문단 판정이 보는 줄의 고정 사정(곁 칸) — build_head_context가 읽는다
    frame_row: str | None = None  # WI 틀 표의 줄이면 그 행 첫 칸 글(칸 안 표 · 첫 칸 없는 행은 ""), 아니면 None
    wi_part: str | None = None  # WI 앞쪽 표의 첫 줄이면 그 부분 제목(Document Information · …)
    noise_kind: str | None = None  # 목차 · 1장 앞 · 개정 이력(toc · front · history) — 문단을 열지 않고 스위치에 따라 숨김으로 시작
    before_body: bool = False  # 본문 첫 번호(맨 위 조항 1 · Chapter 1) 줄 앞 — order_guard가 본다
    in_restarted_list: bool = False  # 섹션 · 언어의 줄 앞 번호가 다시 매긴 목록이다(G3 — 그 섹션에서는 열지 않는다)


@dataclass
class ParsedParagraph:
    order_index: int
    level: int
    label: str
    label_kind: str


@dataclass(frozen=True)
class ParsedTable:
    """표 하나 — As-is 표 초안의 칸에 WI 틀 표 표시를 더했다(틀 표는 표 읽기 메뉴가 없다)."""

    table_index: int
    parent_index: int | None
    depth: int
    n_rows: int
    n_cols: int
    read_as: str
    is_frame: bool


@dataclass
class ParsedDocument:
    lines: list[ParsedLine]
    paragraphs: list[ParsedParagraph]
    tables: list[ParsedTable]


@dataclass(frozen=True)
class HeadContext:
    """read_paragraph_head가 보는 앞뒤 사정 — 앞 여섯 칸은 계획의 꼴, 뒤 칸은 번역 짝 · 줄 앞 번호 · WI 앞쪽 표가 더 본다."""

    open_label: str | None  # 지금 열린 문단의 label((front)는 "")
    open_kind: str
    open_level: int
    in_front: bool  # 본문 첫 번호 줄 앞
    first_body_number: tuple[int, ...] | None  # order_guard용 본문 첫 번호
    frame_row: str | None  # WI 틀 표의 줄이면 그 행 첫 칸 글(칸 안 표 · 첫 칸 없는 행은 ""), 아니면 None
    open_lang: str = ""  # 지금 열린 문단을 연 줄의 언어
    section_kind: str = KIND_NONE  # 줄 앞 번호 문단이 아닌 가장 가까운 문단의 label_kind
    section_level: int = 1
    restarted: bool = False  # 이 섹션 · 이 언어의 줄 앞 번호가 다시 매긴 목록이다(G3 — 그 섹션에서는 열지 않는다)
    wi_part: str | None = None  # WI 앞쪽 표의 첫 줄이면 그 부분 제목(Document Information · …)
    top_number: int | None = None  # 지금까지 연 맨 위(한 마디) 조항 번호 — 제목 꼴 한 마디 번호가 그 차례를 잇는지 본다


def parse_document(
    blocks: Sequence[SourceBlock], tables: Sequence[SourceTable], layout: str, image_md5s: Mapping[int, str],
    output_lang: str, rules: ParagraphRules = DEFAULT_RULES, *, read_as: Mapping[int, str] | None = None,
) -> ParsedDocument:
    """추출 결과 → 줄 · 문단 · 숨김 처음 값. 쪽을 받지 않는다 — 두 쪽 업로드 · 다시 읽기 · 쪽 바꾸기가 같은 결과를 낸다."""
    if output_lang not in OUTPUT_LANGS:
        raise ValueError(f"unknown output language {output_lang!r}")
    built = build_asis_lines(blocks, tables, layout, image_md5s, read_as=read_as)
    facts = _DocFacts.collect(blocks, tables)
    lines = [_convert_line(index, draft, facts) for index, draft in enumerate(built.lines)]
    _set_line_facts(lines, [draft.noise_kind for draft in built.lines], facts)
    heads, twins = _read_all_heads(lines, rules)
    starts = _place_starts(lines, heads)
    paragraphs = _build_paragraphs(lines, heads, starts)
    structural = _mark_structure_hidden(lines, heads, starts, facts, rules)
    _mark_language_hidden(lines, starts, paragraphs, structural, twins, output_lang)
    parsed_tables = [
        ParsedTable(
            table_index=table.table_index, parent_index=table.parent_index, depth=table.depth, n_rows=table.n_rows,
            n_cols=table.n_cols, read_as=table.read_as, is_frame=table.table_index in facts.frames,
        )
        for table in built.tables
    ]
    return ParsedDocument(lines=lines, paragraphs=paragraphs, tables=parsed_tables)


def read_paragraph_head(line: ParsedLine, context: HeadContext, rules: ParagraphRules = DEFAULT_RULES) -> Head | None:
    """이 줄이 새 문단을 여나, 연다면 label · level은 — 문단 시작 판정은 여기 하나다(G15). 조작이 새 대표 줄을 다시 읽을 때도 부른다.

    차례: WI 앞쪽 부분 → WI 틀 표 행(Chapter · n.m · 글자) 또는 부록 제목 · 조항 번호 → 줄 앞 번호. 틀 표 안에서는 조항 규칙을 보지 않는다.
    찾은 머리도 번역 짝(translation_pair)이거나 1장 앞의 차례 어긋난 번호(order_guard)면 열지 않는다.
    """
    return _read_head(line, context, rules)[0]


def _read_head(line: ParsedLine, context: HeadContext, rules: ParagraphRules) -> tuple[Head | None, bool]:
    """(여는 머리, 번역 짝이라 막았나) — 파싱은 막은 짝 줄을 기억해 숨김 처음 값에 쓴다."""
    if line.kind not in _OPENING_KINDS or not has_visible_char(line.text) or _is_never_opening(line):
        return None, False
    if context.wi_part is not None:
        return (Head(context.wi_part, KIND_TITLE, 1) if rules.wi_front_tables else None), False
    if context.frame_row is not None:
        head = _read_frame_head(line, context, rules) if context.frame_row else None
        if head is not None and head.label == context.open_label and head.label_kind == context.open_kind:
            return None, False  # 같은 행의 뒤 줄 · 바로 앞 행과 같은 글자를 되적은 행 — 열린 문단의 이어짐이다
    else:
        head = _read_appendix_head(line, rules) or _read_clause_head(line, context, rules)
    if head is None and context.frame_row is None:
        head = _read_front_number_head(line, context, rules)  # 틀 표 안의 번호 목록(Key Point 아래 "1.")은 Chapter 글이다
    if head is None:
        return None, False
    if rules.translation_pair and _is_translation_twin(head, line, context):
        return None, True
    return (None if _is_out_of_order(head, context, rules) else head), False


def _is_never_opening(line: ParsedLine) -> bool:
    """머리말 · 꼬리말 · 각주 · 미주와 목차 · 1장 앞 · 개정 이력 줄은 문단을 열지 않는다(스위치는 숨김만 정한다). 본문의 개정 이력 절
    제목만은 연다 — 앞 절에 숨은 줄로 붙지 않고 제 문단(처음부터 숨김)이 되게."""
    if line.part in OUTSIDE_FLOW_PARTS:
        return True
    return line.noise_kind is not None and not (line.noise_kind == NOISE_HISTORY and line.kind == "heading")


def build_head_context(lines: Sequence[ParsedLine], paragraphs: Sequence[ParsedParagraph], at: int) -> HeadContext:
    """줄 at을 읽을 때의 앞뒤 사정 — 앞 줄들의 문단(paragraph_index)과 줄의 곁 칸에서 읽는다. 파싱(_walk_heads)이 줄마다 부르고,
    조작(새 문단 · 붙이기)이 대표 줄을 다시 읽을 때도 read_paragraph_head(line, build_head_context(...))로 같은 계산을 쓴다."""
    line = lines[at]
    open_index = _find_open_paragraph(lines, at)
    opened = paragraphs[open_index] if open_index is not None else None
    section_index = _find_section_paragraph(paragraphs, open_index)
    section = paragraphs[section_index] if section_index is not None else None
    top_number = None
    if open_index is not None:
        top_number = next(
            (int(paragraph.label) for paragraph in reversed(paragraphs[: open_index + 1])
             if paragraph.label_kind == KIND_CLAUSE and paragraph.level == 1),
            None,
        )
    return HeadContext(
        open_label=opened.label if opened is not None else "", open_kind=opened.label_kind if opened is not None else KIND_NONE,
        open_level=opened.level if opened is not None else 1, in_front=line.before_body,
        first_body_number=_FIRST_BODY_NUMBER if line.before_body else None, frame_row=line.frame_row,
        open_lang=_read_open_lang(lines, at, open_index, opened), section_kind=section.label_kind if section is not None else KIND_NONE,
        section_level=section.level if section is not None else 1, restarted=line.in_restarted_list, wi_part=line.wi_part,
        top_number=top_number,
    )


def _find_open_paragraph(lines: Sequence[ParsedLine], at: int) -> int | None:
    """줄 at 바로 앞까지 열린 문단 — 표 첫 행이 연 문단은 그 표 자리 줄부터 시작하니(_place_starts) 그 자리 줄은 건너 본다."""
    before = at - 1
    while before >= 0 and lines[before].kind == _TABLE_KIND and lines[before].table_index == lines[at].table_index:
        before -= 1
    return lines[before].paragraph_index if before >= 0 else None


def _find_section_paragraph(paragraphs: Sequence[ParsedParagraph], open_index: int | None) -> int | None:
    """줄 앞 번호 문단이 아닌 가장 가까운 문단 — 줄 앞 번호의 수준과 다시 매긴 목록을 이 섹션 안에서 본다."""
    index = open_index
    while index is not None and index >= 0 and paragraphs[index].label_kind == KIND_FRONT:
        index -= 1
    return index if index is not None and index >= 0 else None


def _read_open_lang(lines: Sequence[ParsedLine], at: int, open_index: int | None, opened: ParsedParagraph | None) -> str:
    """열린 문단을 연 줄의 언어 — 문단의 첫 줄(표 자리 줄 다음). 문단 (front)는 연 줄이 없다."""
    if open_index is None or opened is None or opened.label_kind == KIND_NONE:
        return ""
    first = at - 1
    while first > 0 and lines[first].paragraph_index != open_index:
        first -= 1  # 건너본 표 자리 줄
    while first > 0 and lines[first - 1].paragraph_index == open_index:
        first -= 1
    while first < at - 1 and lines[first].kind == _TABLE_KIND:
        first += 1
    return lines[first].lang


def read_label_value(label: str) -> tuple[int, ...] | None:
    """번호 label의 크기("6.1.2" → (6, 1, 2), "Chapter 3" → (3,)) — 숫자 번호가 아니면 None."""
    chapter = _CHAPTER_RE.fullmatch(label)
    text = chapter.group(1) if chapter is not None else label
    parts = text.split(".")
    return tuple(int(part) for part in parts) if all(part.isascii() and part.isdigit() for part in parts) else None


# --- 판정 부품 ---


def _read_frame_head(line: ParsedLine, context: HeadContext, rules: ParagraphRules) -> Head | None:
    """WI 틀 표 행 — 첫 칸이 Chapter n · n.m · 글자(A · A-1)면 그 머리(행의 첫 줄이 연다 — 뒤 줄은 열린 문단과 같은 label이다).
    Key Point · 다른 행은 머리가 없다."""
    if not rules.wi_frame_rows:
        return None
    first = _flatten(context.frame_row or "")
    head: Head | None = None
    if (chapter := _CHAPTER_RE.match(first)) is not None:
        head = Head(f"Chapter {int(chapter.group(1))}", KIND_CHAPTER, 1)
    elif (step := _read_step_number(line, first)) is not None:
        number, source = step
        if source == NUMBER_AUTO or not rules.typed_number_needs_heading_shape or is_heading_like(first):
            head = Head(number.rstrip("."), KIND_STEP, 2)
    elif (letter := _LETTER_RE.fullmatch(first)) is not None:
        head = Head(letter.group(0), KIND_LETTER, 3 if letter.group(2) is None else 4)
    return head


def _read_step_number(line: ParsedLine, first: str) -> tuple[str, str] | None:
    """단계 번호와 출처 — 줄의 번호 칸이 첫 칸 앞머리의 n.m이면 그 출처(자동 번호는 auto), 아니면 첫 칸 글 앞머리의 타자 n.m."""
    number = (line.number or "").strip()
    if _STEP_RE.fullmatch(number) is not None and first.startswith(number.rstrip(".")):
        return number, line.number_source or "typed"
    typed = _match_typed_step(first)
    return None if typed is None else (typed, "typed")


def _match_typed_step(first: str) -> str | None:
    """첫 칸 글 앞머리의 타자 n.m(뒤에 빈 글자나 끝) — 없으면 None."""
    found = _STEP_RE.match(first)
    if found is None or (found.end() < len(first) and not is_blank_char(first[found.end()])):
        return None
    return found.group(0)


def _read_appendix_head(line: ParsedLine, rules: ParagraphRules) -> Head | None:
    """부록 제목 — 스타일 이름에 Appendix title이 있거나(번호가 없으면 label "Appendix"), 표 밖 본문 글이 Appendix n으로 시작하고
    제목답다(문장 끝 글자로 끝나지 않는다). 부록 본문 스타일(Appendix 1 …) 문단은 부록 제목이 아니다."""
    if not rules.appendix_title or line.table_index is not None or line.part != _BODY_PART:
        return None
    text = _flatten(line.text)
    found = _APPENDIX_RE.match(_flatten(line.number or "")) or _APPENDIX_RE.match(text)
    style = line.style.casefold()
    if _APPENDIX_TITLE_STYLE in style:
        return Head(f"Appendix {int(found.group(1))}" if found is not None else "Appendix", KIND_APPENDIX, 1)
    if found is None or _APPENDIX_STYLE in style or not is_title_shaped(text):
        return None
    return Head(f"Appendix {int(found.group(1))}", KIND_APPENDIX, 1)


def _read_clause_head(line: ParsedLine, context: HeadContext, rules: ParagraphRules) -> Head | None:
    """조항 번호(6 · 6.1 · 6.1.2) — 제목 스타일, 띠 표 제목, 제목 줄의 한 마디 번호, 번호만 든 칸, 자동 번호 n마디 이상, 손 번호 + 제목다움.
    부록 안에서는 제목 스타일 번호만 연다(부록 본문은 번호를 1부터 다시 매긴다)."""
    style = line.style.casefold()
    is_band = line.kind == "heading" and line.table_index is not None
    is_styled = rules.heading_style and not is_band and (
        line.heading_level is not None or style.startswith(_HEADING_STYLE_HEADS) or _TEXT_STYLE_RE.search(style) is not None
    )
    number = (line.number or "").strip()
    is_number_only = False
    if not number and line.kind == "cell" and _CLAUSE_RE.fullmatch(_flatten(line.text)):
        number, is_number_only = _flatten(line.text), True
    elif not number and (is_styled or line.kind == "heading"):
        leading = _LEADING_CLAUSE_RE.match(_flatten(line.text))
        number = leading.group(1) if leading is not None else ""
    if not number or _CLAUSE_RE.fullmatch(number) is None or _APPENDIX_STYLE in style:
        return None
    if line.kind == "cell" and line.col_index not in (None, 0):
        return None  # 표의 둘째 열부터는 값 칸이다("7.2 kg" · 판 "2.0") — 번호 열은 첫 열이다
    if line.number_source == NUMBER_PAIR and rules.translation_pair:
        return None  # 앞 다른 언어 조항의 번호를 물려받은 줄 — 그 조항의 번역이다
    label = number.rstrip(".")
    parts = label.split(".")
    n_parts = len(parts)
    if n_parts > rules.max_depth or int(parts[0]) == 0:
        return None  # 0으로 시작하는 번호는 조항이 아니라 값이다("0.5 M 용액")
    in_appendix = context.section_kind == KIND_APPENDIX
    if is_band:
        opens = rules.band_table_title
    elif is_styled:
        opens = True
    elif in_appendix:
        opens = False
    elif n_parts == 1 and (line.kind == "heading" or _continues_top(int(label), line, context)):
        opens = rules.heading_line_single_part
    elif is_number_only:
        opens = rules.number_only_cell and n_parts >= 2
    elif line.number_source == NUMBER_AUTO:
        opens = n_parts >= rules.auto_number_min_parts
    else:
        # 손으로 친 n.m은 맨 위 조항 번호를 이을 때만 조항이다 — 6.3 아래 "1.1 닦는다"는 줄 앞 번호 목록이다
        continues = context.top_number is None or int(parts[0]) == context.top_number
        opens = n_parts >= 2 and continues and (not rules.typed_number_needs_heading_shape or is_heading_like(line.text))
    return Head(label, KIND_CLAUSE, n_parts) if opens else None


def _continues_top(value: int, line: ParsedLine, context: HeadContext) -> bool:
    """표 밖 제목 꼴(짧고 문장이 아닌) 한 마디 번호 줄이 맨 위 번호 차례를 잇나("1. 목적" → "2. 범위") — 스타일 없이 손으로 친 장 제목.
    줄 앞 번호 목록 안에서 그 목록의 다음 번호와도 맞으면 목록 항목으로 본다("1. 목적 / 1. 가 / 2. 나")."""
    flat = _flatten(line.text)
    if line.table_index is not None or len(flat) > MAX_CHAPTER_TITLE_CHARS or _is_prose(flat):
        return False
    if value != (context.top_number or 0) + 1:
        return False
    listed = read_label_value(context.open_label or "") if context.open_kind == KIND_FRONT else None
    return listed is None or listed != (value - 1,)


# 줄 앞 번호 가운데 동그라미 숫자(①~⑳) — 숫자 꼴은 segment.TYPED_NUMBER_RE 하나(`1.` · `1.1.` · `1.1`)를 쓴다(G3)
_CIRCLED_RE = re.compile(r"[①-⑳]")
FRONT_KEY_MAX_CHARS = 20  # 줄 앞 번호 열쇠의 길이 — 넘으면 번호 목록이 아니라 숫자 덩어리로 본다(doc_paragraphs.label 길이 안에 든다)
FRONT_KEY_MAX_HEAD_DIGITS = 3  # 열쇠 앞 마디의 자릿수 — 넷부터는 해 · 날짜(`2024.01.15`)다
FRONT_KEY_MAX_PARTS = 3  # 열쇠의 마디 수 — 넷부터는 번호 목록이 아니라 판 · 날짜 · 버전 덩어리로 본다


def _trim(text: str) -> str:
    span = trim_blank_range(text, 0, len(text))
    return text[span[0]:span[1]] if span is not None else ""


def read_line_front_number(text: str, auto_label: str | None = None) -> str | None:
    """줄 앞 번호 → 섹션 안 문단의 열쇠(G3, 사용자 결정 2026-12-10) — 아니면 None. 문단 머리 판정과 `/lines`의 `front_key`가 이 함수 하나를 쓴다.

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


# 줄 머리 표지(read_line_marker) — 숫자 · 영문 한 글자 · 가나다 한 글자에 ) 또는 앞뒤 괄호, 끝 점 꼴(뒤가 빈 글자이거나 끝 — "1.1" · "2.5"는
# 아니다), 동그라미 숫자. 숫자는 세 자리까지(넷부터는 해 · 양)
_MARK_BODY = r"(?:\d{1,3}|[A-Za-z]|[가나다라마바사아자차카타파하])"
_LINE_MARKER_RE = re.compile(rf"[①-⑳]|\({_MARK_BODY}\)|{_MARK_BODY}\)|{_MARK_BODY}\.(?=\s|$)")


def read_line_marker(text: str, auto_label: str | None = None) -> str:
    """줄 머리 표지 — Excel 줄 Step No. `1) (Chapter 2, 2.1)`와 화면 칩 `→ 2.1 · 1)`이 이 값 하나를 쓴다(줄 단위 매핑 설계 §5.2, G15).

    받는 꼴: `1)` · `(1)` · `1.` · `a)` · `(a)` · `a.` · `가.` · `가)` · `(가)` · `①`~`⑳`. 없으면 "". 글머리표 · 문단 번호 꼴(`1.1`) ·
    양(`2.5 mL`) · 해(`2024.01.15`)는 표지가 아니다. 글에 표지가 없을 때만 auto_label(글에 붙지 않은 자동 번호)을 본다 —
    read_line_front_number와 같은 차례.
    """
    for candidate in (text, auto_label):
        head = _trim(candidate) if candidate else ""
        found = _LINE_MARKER_RE.match(head) if head else None
        if found is not None:
            return found.group()
    return ""


def _read_front_number_head(line: ParsedLine, context: HeadContext, rules: ParagraphRules) -> Head | None:
    """줄 앞 번호(1. · 1.1 · ①) — 섹션 바로 아래 줄은 한 단계 아래 문단을 연다(G3, 받는 꼴은 read_line_front_number 하나).
    표 안은 행의 첫 칸만, 번호 뒤에 글자가 있어야 한다. 그 섹션 · 언어에서 같은 번호가 다시 나오면(다시 매긴 목록) 열지 않는다."""
    if not rules.line_front_numbers or context.restarted or context.section_kind not in _FRONT_NUMBER_SECTIONS:
        return None
    if line.kind == "cell" and line.col_index not in (None, 0):
        return None
    key = read_line_front_number(line.text, line.number if line.number_source == NUMBER_AUTO else None)
    if key is None or not any(char.isalpha() for char in _strip_leading_label(line.text)):
        return None
    # 섹션 아래 줄 앞 번호는 모두 한 수준이다 — "1."과 "1.1"도 형제(그 안의 깊이는 사람이 문단 조작으로 고친다, 코디네이터 결정 12-10)
    level = context.open_level if context.open_kind == KIND_FRONT else context.section_level + 1
    return Head(key, KIND_FRONT, level)


def _is_translation_twin(head: Head, line: ParsedLine, context: HeadContext) -> bool:
    """열린 문단과 같은 번호를 다른 언어로 다시 적은 줄(한영이 번갈아 나오는 꼴)인가 — 머리 종류는 보지 않는다(국문 "1. 목적"은 장 제목,
    영문 "1. Purpose"는 그 섹션 아래 줄 앞 번호로 읽힐 수 있다)."""
    if head.label != context.open_label:
        return False
    return line.lang != NEUTRAL and context.open_lang not in ("", NEUTRAL, line.lang)


def _is_out_of_order(head: Head, context: HeadContext, rules: ParagraphRules) -> bool:
    """order_guard — 본문 첫 번호 줄 앞의 번호가 그 번호보다 크면(표지 · 개정 요약의 가짜 6.5.1) 열지 않는다."""
    if not rules.order_guard or not context.in_front or context.first_body_number is None:
        return False
    value = read_label_value(head.label)
    return value is not None and value > context.first_body_number


def _strip_leading_label(text: str) -> str:
    flat = _flatten(text)
    found = _LEADING_LABEL_RE.match(flat)
    return flat[found.end():] if found is not None else flat


def _flatten(text: str) -> str:
    return _SPACES_RE.sub(" ", text).strip()


def _fold_label(text: str) -> str:
    return _LABEL_NOISE_RE.sub("", text).casefold()


# --- 문서 사실 (블록 · 표에서 한 번 읽는다) ---


@dataclass
class _DocFacts:
    """블록 · 표에서 읽은 사실 — 줄의 곁 칸(스타일 · 개요 수준 · 글 없는 자동 번호)과 WI 표 구실(WI 문서만)."""

    by_seq: dict[int, SourceBlock]
    roots: dict[int, int]  # 표 → 가장 바깥 표
    roles: dict[int, str]  # 바깥 표 → 구실(chapter · summary · toc · docinfo · rel · flow · marker:<글> · "")
    frames: set[int]  # WI 틀 표(첫 칸이 Chapter n인 바깥 표)
    row_firsts: dict[tuple[int, int], str]  # (틀 표, 행) → 첫 칸 글(글 없는 자동 번호를 앞에 되살린 것)
    part_opens: dict[int, str]  # 부분 문단을 여는 바깥 표 → 부분 제목
    first_labels: dict[int, str]  # 블록 seq → 그 블록 첫 줄이 받을 글 없는 자동 번호(empty_labels · labels_before)
    label_styles: dict[int, str]  # 블록 seq → 앞에 있던 글 없는 자동 번호 문단의 스타일(labels_before — 부록 제목 등)

    @classmethod
    def collect(cls, blocks: Sequence[SourceBlock], tables: Sequence[SourceTable]) -> "_DocFacts":
        by_seq = {block.seq: block for block in blocks}
        roots = _map_root_tables(tables)
        cells: dict[int, list[SourceBlock]] = {}
        for block in blocks:
            if block.kind == "table_cell" and block.table_index is not None and roots.get(block.table_index) == block.table_index:
                cells.setdefault(block.table_index, []).append(block)
        first_labels, label_styles = _read_empty_labels(blocks)
        heads = {index: _restore_label(own[0], first_labels) for index, own in cells.items()}
        frames = {index for index, text in heads.items() if _CHAPTER_RE.match(_flatten(text)) is not None}
        roles = {index: _classify_wi_table(own, heads[index]) for index, own in cells.items()} if frames else {}
        row_firsts: dict[tuple[int, int], str] = {}
        for index in frames:
            for cell in cells[index]:
                if cell.row_index is not None and (index, cell.row_index) not in row_firsts:
                    row_firsts[index, cell.row_index] = _restore_label(cell, first_labels)
        part_opens: dict[int, str] = {}
        previous = ""
        for index in sorted(roles):
            role = roles[index]
            name = role.removeprefix(_MARKER_PREFIX) if role.startswith(_MARKER_PREFIX) else _PART_ROLES.get(role, "")
            # 칸 하나짜리 표지 표(Document Information)가 바로 앞에 있으면 그 표지가 이미 부분을 열었다
            if name in _PART_TITLES and not (role in _PART_ROLES and previous == _MARKER_PREFIX + name):
                part_opens[index] = _PART_TITLES[name]
            previous = role
        return cls(by_seq, roots, roles, frames, row_firsts, part_opens, first_labels, label_styles)


def _map_root_tables(tables: Sequence[SourceTable]) -> dict[int, int]:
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


def _read_empty_labels(blocks: Sequence[SourceBlock]) -> tuple[dict[int, str], dict[int, str]]:
    """글 없이 자동 번호만 든 문단의 번호 — 그런 문단은 줄이 되지 않으니 다음 줄의 번호 칸 값이 된다(§5.1). 칸의 첫 문단(empty_labels,
    앞에 글 없음)은 그 칸 블록이, 본문 문단(labels_before)은 뒤 블록이 받는다. 줄 글 · 줄 수는 바꾸지 않는다."""
    labels: dict[int, str] = {}
    styles: dict[int, str] = {}
    for block in blocks:
        before = block.signals.get(LABELS_BEFORE_SIGNAL)
        last = before[-1] if isinstance(before, list) and before else None
        if isinstance(last, list) and len(last) == 2 and all(isinstance(part, str) for part in last):
            labels[block.seq], styles[block.seq] = last[0], last[1]
        empty = block.signals.get(EMPTY_LABELS_SIGNAL)
        first = empty[0] if isinstance(empty, list) and empty else None
        if isinstance(first, list) and len(first) >= 2 and isinstance(first[0], int) and isinstance(first[1], str):
            if 0 <= first[0] <= len(block.text) and not has_visible_char(block.text[:first[0]]):
                labels.setdefault(block.seq, first[1])
    return labels, styles


def _restore_label(block: SourceBlock, first_labels: Mapping[int, str]) -> str:
    """칸 글 앞에 글 없는 자동 번호를 되살린 글 — 표 구실 · 틀 표 행 첫 칸 판정만 읽는다. 칸 글이 이미 머리 꼴(Chapter n · n.m · 글자)이면
    되살리지 않는다 — 단계 칸 첫머리의 빈 목록 문단이 "1. 2.1. …"로 앞에 붙어 그 쪽 언어에서만 단계가 열리지 않았다(실제 WI, 2026-12-10).
    번호만 든 칸 · 번호는 빈 문단에, 글은 다음 문단에 있는 칸은 그대로 되살린다."""
    label = first_labels.get(block.seq)
    if not label or block.kind != "table_cell" or _is_frame_head_text(block.text):
        return block.text
    return f"{label} {block.text}"


def _is_frame_head_text(text: str) -> bool:
    """칸 글만으로 틀 표 행 머리 꼴인가 — _read_frame_head가 보는 세 꼴(Chapter n · 타자 n.m · 글자)과 같은 정규식."""
    flat = _flatten(text)
    return _CHAPTER_RE.match(flat) is not None or _match_typed_step(flat) is not None or _LETTER_RE.fullmatch(flat) is not None


def _classify_wi_table(cells: Sequence[SourceBlock], head: str) -> str:
    """바깥 표 하나의 구실 — Chapter 표를 먼저 본다(본문 글에 Language · Chapter 같은 낱말이 있어도 Chapter 표다)."""
    first = _flatten(head).casefold()
    text = " | ".join(_flatten(cell.text).casefold() for cell in cells)
    folded = {_flatten(cell.text).casefold() for cell in cells}
    if _CHAPTER_RE.match(first) is not None:
        return _ROLE_CHAPTER
    if "summary of changes" in text:
        return _ROLE_SUMMARY
    if "language" in folded and "chapter" in folded:
        return _ROLE_TOC
    if "governing sop" in text and "applicability" in text:
        return _ROLE_DOCINFO
    if "associated documents" in text:
        return _ROLE_REL
    if first == "process flow":
        return _ROLE_FLOW
    if len(cells) == 1 and (first in _PART_TITLES or first in _MARKER_NOISE):
        return _MARKER_PREFIX + first
    return ""


def _convert_line(index: int, draft: AsisLineDraft, facts: _DocFacts) -> ParsedLine:
    """줄 초안 → ParsedLine. 번호 칸이 빈 블록 첫 줄은 글 없는 자동 번호를 번호 칸 값으로 받는다(출처 auto, 글은 그대로)."""
    block = facts.by_seq[draft.block_seq]
    number, source = draft.number, draft.number_source
    style = block.signals.get(STYLE_SIGNAL)
    line_style = style if isinstance(style, str) else ""
    label = facts.first_labels.get(draft.block_seq)
    if number is None and label is not None and draft.spans and draft.spans[0][1] <= _find_first_char(block.text):
        # 글 없는 자동 번호는 60자까지 신호에 실린다(이미 저장된 추출도) — 번호 칸 길이에서 자른다, 넘으면 postgres가 쓰기를 거절한다
        number, source = label[:LINE_NUMBER_MAX].rstrip(), NUMBER_AUTO
        line_style = facts.label_styles.get(draft.block_seq) or line_style
    return ParsedLine(
        order_index=index, part=draft.part, kind=draft.kind, lang=draft.lang, text=draft.text, number=number,
        number_hidden_len=draft.number_hidden_len, number_source=source, hidden=False, paragraph_index=0,
        block_seq=draft.block_seq, xml_path=draft.xml_path, table_index=draft.table_index, row_index=draft.row_index,
        col_index=draft.col_index, icon_tokens=[dict(token) for token in draft.icon_tokens],
        spans=[list(span) for span in draft.spans], is_ref=draft.is_ref, style=line_style, heading_level=block.heading_level,
    )


def _find_first_char(text: str) -> int:
    return next((at for at, char in enumerate(text) if has_visible_char(char)), 0)


# --- 줄마다의 고정 사정 ---


def _set_line_facts(lines: Sequence[ParsedLine], noise_kinds: Sequence[str | None], facts: _DocFacts) -> None:
    """줄마다 문단 판정이 보는 고정 사정을 곁 칸에 — 틀 표 행 첫 칸 글, WI 부분 제목, 구조로 숨기는 까닭(문단을 열지 않는다)."""
    opened: set[int] = set()
    for line, noise_kind in zip(lines, noise_kinds, strict=True):
        root = facts.roots.get(line.table_index) if line.table_index is not None else None
        if root is not None and root in facts.frames:
            is_root_row = line.table_index == root and line.row_index is not None
            line.frame_row = facts.row_firsts.get((root, line.row_index or 0), "") if is_root_row else ""
        part = facts.part_opens.get(root) if root is not None and root not in opened else None
        if part is not None and line.kind != _TABLE_KIND:
            opened.add(root)  # type: ignore[arg-type]
        line.wi_part = part if line.kind != _TABLE_KIND else None
        line.noise_kind = noise_kind or _read_table_noise(facts.roles.get(root, "") if root is not None else "")


def _read_table_noise(role: str) -> str | None:
    """WI 표 구실이 숨기는 까닭 — 변경 요약 표는 개정 이력, 목차 표 · Table of Contents 표지는 목차, Instruction 표지는 1장 앞."""
    if role == _ROLE_SUMMARY:
        return NOISE_HISTORY
    if role == _ROLE_TOC:
        return NOISE_TOC
    return _MARKER_NOISE.get(role.removeprefix(_MARKER_PREFIX)) if role.startswith(_MARKER_PREFIX) else None


# --- 문단 시작 ---


def _read_all_heads(lines: Sequence[ParsedLine], rules: ParagraphRules) -> tuple[list[Head | None], set[int]]:
    """줄마다 문단을 여는 머리와 번역 짝이라 막은 줄 — 본문 첫 번호(맨 위 조항 1 · Chapter 1, order_guard)를 먼저 찾고, 다시 매긴
    줄 앞 번호 목록이 보이면 그 섹션 · 언어를 빼고 다시 센다."""
    first_body: int | None = None
    for index, head in enumerate(_walk_heads(lines, replace(rules, order_guard=False), None, set())[0]):
        if head is not None and head.label_kind in (KIND_CLAUSE, KIND_CHAPTER) and read_label_value(head.label) == _FIRST_BODY_NUMBER:
            first_body = index
            break
    suppressed: set[tuple[int, str]] = set()
    while True:  # 섹션 · 언어가 한 번에 하나 이상 더해지고 줄어들지 않으니 끝난다
        heads, restarts, twins = _walk_heads(lines, rules, first_body, suppressed)
        if restarts <= suppressed:
            return heads, twins
        suppressed |= restarts


def _walk_heads(
    lines: Sequence[ParsedLine], rules: ParagraphRules, first_body: int | None, suppressed: set[tuple[int, str]],
) -> tuple[list[Head | None], set[tuple[int, str]], set[int]]:
    """문서 차례로 한 번 — 줄마다 build_head_context로 사정을 읽고 read_paragraph_head 판정을 따른다. 돌려주는 것은 (줄마다 머리,
    같은 언어로 같은 줄 앞 번호가 또 나온 (섹션을 연 줄, 언어), 번역 짝이라 막은 줄). 줄의 paragraph_index는 가는 길에 채운다
    (_build_paragraphs가 표 자리 줄을 옮겨 다시 채운다)."""
    heads: list[Head | None] = []
    paragraphs: list[ParsedParagraph] = []
    opener_at: list[int] = []  # 문단마다 연 줄(문단 (front)는 -1)
    seen: dict[tuple[int, str], set[str]] = {}
    restarts: set[tuple[int, str]] = set()
    twins: set[int] = set()
    for index, line in enumerate(lines):
        section_index = _find_section_paragraph(paragraphs, _find_open_paragraph(lines, index))
        section_key = (opener_at[section_index] if section_index is not None else -1, line.lang)
        line.before_body = first_body is not None and index < first_body
        line.in_restarted_list = section_key in suppressed
        head, is_twin = _read_head(line, build_head_context(lines, paragraphs, index), rules)
        heads.append(head)
        if is_twin:
            twins.add(index)
        if head is None:
            if not paragraphs:
                paragraphs.append(ParsedParagraph(order_index=0, level=1, label="", label_kind=KIND_NONE))
                opener_at.append(-1)
            line.paragraph_index = len(paragraphs) - 1
            continue
        paragraphs.append(ParsedParagraph(order_index=len(paragraphs), level=head.level, label=head.label, label_kind=head.label_kind))
        opener_at.append(index)
        line.paragraph_index = len(paragraphs) - 1
        if head.label_kind != KIND_FRONT:
            continue
        keys = seen.setdefault(section_key, set())
        if head.label in keys:
            restarts.add(section_key)
        keys.add(head.label)
    return heads, restarts, twins


def _place_starts(lines: Sequence[ParsedLine], heads: Sequence[Head | None]) -> dict[int, int]:
    """문단 시작 줄 → 머리를 낸 줄. 표 첫 행이 여는 문단은 바로 앞 그 표의 자리 줄부터 시작한다(표 자리 줄이 앞 문단에 남지 않게)."""
    starts: dict[int, int] = {}
    for index, head in enumerate(heads):
        if head is None:
            continue
        start = index
        table = lines[index].table_index
        if table is not None and start > 0 and lines[start - 1].kind == _TABLE_KIND and lines[start - 1].table_index == table:
            start -= 1
        starts[start] = index
    return starts


def _build_paragraphs(lines: Sequence[ParsedLine], heads: Sequence[Head | None], starts: Mapping[int, int]) -> list[ParsedParagraph]:
    """시작 줄마다 문단 하나, 첫 시작 앞 줄은 문단 (front)(label 빈 글, level 1). 줄의 paragraph_index를 채운다."""
    paragraphs: list[ParsedParagraph] = []
    for index, line in enumerate(lines):
        head = heads[starts[index]] if index in starts else None
        if head is not None:
            paragraphs.append(ParsedParagraph(order_index=len(paragraphs), level=head.level, label=head.label, label_kind=head.label_kind))
        elif not paragraphs:
            paragraphs.append(ParsedParagraph(order_index=0, level=1, label="", label_kind=KIND_NONE))
        line.paragraph_index = len(paragraphs) - 1
    return paragraphs


# --- 숨김 처음 값 ---


def _mark_structure_hidden(
    lines: Sequence[ParsedLine], heads: Sequence[Head | None], starts: Mapping[int, int], facts: _DocFacts, rules: ParagraphRules,
) -> list[bool]:
    """언어와 상관없이 숨기는 줄 — 머리말 · 꼬리말 · 각주 · 미주, 표 자리 줄, 라벨만 든 줄(문단 label과 같은 글 · 틀 표 첫 칸 라벨),
    목차 · 1장 앞 · 개정 이력(스위치), 표지인 문단 (front). 돌려주는 목록은 줄마다 "구조로 숨겼나"(언어 판정이 세지 않는다)."""
    switches = {NOISE_TOC: rules.toc_hidden, NOISE_FRONT: rules.front_hidden, NOISE_HISTORY: rules.history_hidden}
    structural: list[bool] = []
    for index, line in enumerate(lines):
        head = heads[index]
        frame_row = line.frame_row
        is_label = head is not None and _fold_label(line.text) == _fold_label(head.label)
        is_frame_label = rules.wi_frame_rows and bool(frame_row) and _is_frame_label(line.text, frame_row or "")
        noise = line.noise_kind
        structural.append(
            line.part in OUTSIDE_FLOW_PARTS or line.kind == _TABLE_KIND or is_label or is_frame_label
            or (noise is not None and switches[noise])
        )
    if rules.front_hidden and starts and min(starts) > 0 and _is_cover_front(lines, heads, starts, structural, facts):
        for index in range(min(starts)):
            structural[index] = True
    for line, is_hidden in zip(lines, structural, strict=True):
        line.hidden = is_hidden
    return structural


def _is_frame_label(text: str, frame_row: str) -> bool:
    """틀 표 행 첫 칸의 라벨만 든 줄(A · A-1 · Key Point · Chapter n.) — 숨김으로 시작하고 대표 줄은 그 행의 글 칸이다."""
    flat = _flatten(text)
    if _fold_label(flat) != _fold_label(frame_row):
        return False
    return _LETTER_RE.fullmatch(flat) is not None or flat.casefold() == _KEY_POINT or _CHAPTER_RE.fullmatch(flat) is not None


def _is_cover_front(
    lines: Sequence[ParsedLine], heads: Sequence[Head | None], starts: Mapping[int, int], structural: Sequence[bool],
    facts: _DocFacts,
) -> bool:
    """문단 (front)가 1장 앞 표지인가 — WI 문서(틀 표가 있다)면 늘. 아니면 첫 문단이 1로 시작하는 번호이고 (front)의 보이는 표 밖 글이
    MAX_FRONT_FLOW_LINES 이하이며 문장이 없을 때(제목 · 문서 번호 · 결재 표뿐인 표지). 본문 글이 앞에 있는 문서(번호 없는 한글 반쪽)는
    문장이 있어 보인다 — 앱은 확실할 때만 먼저 숨긴다."""
    if facts.frames:
        return True
    first = min(starts)
    head = heads[starts[first]]
    value = read_label_value(head.label) if head is not None else None
    if value is None or value[0] != 1:
        return False
    flow = [
        line for line in lines[:first]
        if line.table_index is None and line.part == _BODY_PART and line.kind in ("heading", "sentence")
        and not structural[line.order_index]
    ]
    return len(flow) <= MAX_FRONT_FLOW_LINES and not any(_is_prose(line.text) for line in flow)


def _is_prose(text: str) -> bool:
    """문장인가 — 문장 끝 글자나 한글 서술 끝("다")으로 끝나거나 긴 글. 표지 글은 이름 · 번호 · 날짜라 문장이 아니다."""
    flat = _flatten(text).rstrip(_PROSE_CLOSERS)
    return flat.endswith((*SENTENCE_TERMINATORS, "다")) or len(flat) > MAX_TITLE_LINE_CHARS


def _mark_language_hidden(
    lines: Sequence[ParsedLine], starts: Mapping[int, int], paragraphs: Sequence[ParsedParagraph],
    structural: Sequence[bool], twins: set[int], output_lang: str,
) -> None:
    """출력 언어가 아닌 줄은 숨김으로 시작한다(neutral은 보임, 구조로 숨긴 줄은 세지 않는다). 문단마다:

    - 출력 언어 줄이 있으면 다른 언어 줄만 숨긴다 — 단 문단을 연 줄은 보인다(그 문단의 제목). 여는 줄의 번역 짝(같은 label을 다른
      언어로 다시 적어 열지 못한 줄, twins)이나 번호 없이 바로 아래 적은 출력 언어 제목(_has_title_twin_below)이 있으면 여는 줄도 숨는다.
      WI 앞쪽 부분(label_kind title)은 다른 언어 줄이 더 많으면 모두 보인다(1차 B2 — 영어 18줄 + 한국어 1줄인 문서 정보).
    - 출력 언어 줄이 없으면: 아래 문단에 출력 언어 줄이 있으면 여는 줄만 보이고(제목만 다른 언어인 섹션), 같은 경로의 다른 문단(번역 짝)이
      출력 언어를 품거나 앞서 대신 보였으면 문단이 통째로 숨고(한/영 반쪽의 둘째 반쪽), 아니면 다른 언어 줄이 보인다(대신 보이기 — 1차 D6).
    """
    members: dict[int, list[ParsedLine]] = {}
    for line in lines:
        if not structural[line.order_index]:
            members.setdefault(line.paragraph_index, []).append(line)
    openers = {lines[at].paragraph_index: at for at in starts.values()}
    paths = _build_paths(paragraphs)
    with_output = _find_output_below(paragraphs, members, output_lang)
    output_paths = {paths[index] for index in range(len(paragraphs)) if with_output[index]}
    shown_paths: set[tuple[str, ...]] = set()
    for index, paragraph in enumerate(paragraphs):
        own = members.get(index, [])
        opener = openers.get(index)
        others = [line for line in own if line.lang not in (output_lang, NEUTRAL)]
        n_output = sum(1 for line in own if line.lang == output_lang)
        if n_output:
            if paragraph.label_kind == KIND_TITLE and len(others) > n_output:
                continue
            has_twin_heading = any(line.order_index in twins and line.lang == output_lang for line in own) or _has_title_twin_below(
                lines, own, opener, output_lang
            )
            for line in others:
                line.hidden = line.order_index != opener or has_twin_heading
        elif with_output[index]:
            for line in others:
                line.hidden = line.order_index != opener
        elif paragraph.label and (paths[index] in output_paths or paths[index] in shown_paths):
            for line in own:
                line.hidden = True
        elif paragraph.label:
            shown_paths.add(paths[index])


def _has_title_twin_below(lines: Sequence[ParsedLine], own: Sequence[ParsedLine], opener: int | None, output_lang: str) -> bool:
    """다른 언어로 문단을 연 줄 바로 다음 줄이 그 번역(번호 없이 한/영을 번갈아 적은 꼴)인가 — 그 줄이 문단 제목이 되고 여는 줄은 숨는다
    (사용자 요청 2026-12-10: 한국어 묶음에서 "1 Purpose" 아래 "목적", "5.1 <영어 문장>" 아래 한글 번역이 줄로 나왔다). 다음 줄이 출력 언어이고
    셋 중 하나면 번역으로 본다: 다음 줄이 제목 꼴(문장 아님) · 여는 줄이 문장(번호 붙은 내용 문장 — 제목이 아니다) · 문단 안에 다른 언어 줄이
    더 있다(문단 전체가 두 언어). 다른 언어 짧은 제목 아래 바로 출력 언어 본문만 오는 문단("2 Scope" + 한글 문장)은 제목이 그대로 보인다."""
    if opener is None or lines[opener].lang in (output_lang, NEUTRAL):
        return False
    at = next((index for index, line in enumerate(own) if line.order_index == opener), None)
    if at is None or at + 1 >= len(own):
        return False
    below = own[at + 1]
    if below.lang != output_lang or below.table_index != lines[opener].table_index:
        return False
    is_bilingual = any(line.lang == lines[opener].lang for line in own[at + 1:])
    return not _is_prose(below.text) or _is_prose(lines[opener].text) or is_bilingual


def _build_paths(paragraphs: Sequence[ParsedParagraph]) -> list[tuple[str, ...]]:
    """문단마다 경로 — 앞쪽에서 level이 더 낮은 가장 가까운 문단의 경로에 제 label을 이은 것. 번역 짝(같은 경로)을 찾는 데만 쓴다."""
    paths: list[tuple[str, ...]] = []
    stack: list[tuple[int, tuple[str, ...]]] = []
    for paragraph in paragraphs:
        while stack and stack[-1][0] >= paragraph.level:
            stack.pop()
        path = (*(stack[-1][1] if stack else ()), paragraph.label)
        paths.append(path)
        stack.append((paragraph.level, path))
    return paths


def _find_output_below(
    paragraphs: Sequence[ParsedParagraph], members: Mapping[int, Sequence[ParsedLine]], output_lang: str,
) -> list[bool]:
    """문단마다 — 그 문단이나 아래 문단(level이 더 깊은 바로 뒤 문단들)에 출력 언어 줄이 있나. 제목뿐인 문단의 반쪽 언어를 아래에서 읽는다."""
    found = [False] * len(paragraphs)
    for index, paragraph in enumerate(paragraphs):
        for below in range(index, len(paragraphs)):
            if below > index and paragraphs[below].level <= paragraph.level:
                break
            if any(line.lang == output_lang for line in members.get(below, [])):
                found[index] = True
                break
    return found


# --- 읽을 때 셈하는 것(저장하지 않는다 — 문단 행 · Excel · 조작이 같은 함수를 쓴다) ---


class HeadLine(Protocol):
    """대표 줄 고르기 · 제목이 읽는 줄의 칸 — ParsedLine과 저장된 줄(models.DocLine)이 함께 맞춘다."""

    kind: str
    text: str
    hidden: bool
    number_hidden_len: int


HL = TypeVar("HL", bound=HeadLine)


def pick_head_line(lines: Sequence[HL]) -> HL | None:
    """문단의 대표 줄 — 보이는 첫 줄, 모두 숨었으면 글이 있는 첫 줄(표 자리 줄은 글이 없다), 그것도 없으면 첫 줄(§4.1)."""
    for line in lines:
        if not line.hidden:
            return line
    return next((line for line in lines if line.kind != _TABLE_KIND and has_visible_char(line.text)), lines[0] if lines else None)


_TEXTLESS_KINDS = ("figure", _TABLE_KIND)  # 글이 없는 줄 — 문단 행에 그릴 글이 없어 행의 대표 줄로 삼지 않는다


class CaptionLine(HeadLine, Protocol):
    """오브젝트 캡션 판정이 더 읽는 칸."""

    table_index: int | None


CL = TypeVar("CL", bound=CaptionLine)

# 칸 안 그림 캡션의 머리 — "Figure." · "Figure 1" · "Fig. 3" · "그림1"(번호는 없어도 된다). 낱말이 이어지면("Figures" · "그림은") 아니다
_CELL_FIGURE_RE = re.compile(r"\s*(?:figure|fig\.?|그림)(?![a-z가-힣])", re.IGNORECASE)


def is_object_caption(object_kind: str, line: CaptionLine) -> bool:
    """표 · 그림 오브젝트의 캡션 줄인가(몸이 아닌 줄) — 표 밖 캡션, 그림이면 칸 안의 "Figure …" 줄도(칸 안 글은 종류가 cell이다). 범위
    고르기(paragraph_edit) · 문단 행 글 · Excel Simple Description이 이 함수 하나를 쓴다. 표 안의 캡션은 표의 몸이다."""
    if line.table_index is None:
        return line.kind == "caption"
    return object_kind == KIND_FIGURE and line.kind not in _TEXTLESS_KINDS and _CELL_FIGURE_RE.match(line.text) is not None


def pick_row_head_line(label_kind: str, lines: Sequence[CL]) -> CL | None:
    """문단 행에 그리는 대표 줄 — 화면은 이 줄을 문단 행 글로 그리고 펼친 줄에서 뺀다(paragraph_store가 head_line_id · is_head로 보낸다).
    오브젝트는 행 글이 캡션(보이는 것 먼저)이라 그 캡션 줄, 캡션이 없으면 없음 — 표 첫 행 · 그림 줄이 펼친 줄에 남는다(사용자 보고 2026-12-10:
    표를 오브젝트로 만들자 첫 행이 숨김 보기에서도 사라졌다). 보통 문단은 pick_head_line이되, 그 줄이 그림 · 표 자리 줄이면 없음(글이 없어 행에 그리지 못한다).
    문단 조작 판정(paragraph_edit)은 pick_head_line 그대로다."""
    if is_object_kind(label_kind):
        captions = [line for line in lines if is_object_caption(label_kind, line)]
        return next((line for line in captions if not line.hidden), captions[0] if captions else None)
    head = pick_head_line(lines)
    return None if head is None or head.kind in _TEXTLESS_KINDS else head


# 대표 줄이 제목일 수 있는 문단 — 그 줄이 제목 꼴이면(is_title_head) Batch는 빼고 견주고, 견줄 글은 번호를 뗀 제목이다
# (unchanged_rules.make_stored_compare_line). 글자(WI 틀 A · A-1) · 줄 앞 번호 · 번호 없는 문단의 대표 줄은 내용 줄이다
HEAD_TITLE_KINDS = (KIND_CLAUSE, KIND_CHAPTER, KIND_STEP, KIND_APPENDIX, KIND_TITLE)


def find_title_start(line: HeadLine, label: str) -> int:
    """대표 줄 글에서 제목이 시작하는 자리 — 번호 칸이 차지한 글자 뒤, 그래도 label로 시작하면(마침표 없는 "6 절차" · "Appendix 1. 제목" ·
    "Chapter 2. 목적") label과 뒤따르는 점 · 쌍점 뒤. 제목(build_paragraph_title)과 견줄 글이 이 한 자리를 쓴다 — 원문 글의 자리라
    아이콘 토큰 자리(at)가 그대로 맞는다."""
    text, start = line.text, line.number_hidden_len
    parts = _flatten(label).split(" ") if _flatten(label) else []
    if not parts:
        return start
    # label 안의 빈 글자는 원문에서 빈 글자 여럿일 수 있다(_flatten과 같은 뜻)
    found = re.compile(r"\s*" + r"\s+".join(re.escape(part) for part in parts), re.IGNORECASE).match(text, start)
    if found is None:
        return start
    end = found.end()
    if end < len(text) and text[end].isalnum():  # "6"이 "60일"을 떼지 않게 — 번호 뒤는 글자 · 숫자가 아니어야 한다
        return start
    while end < len(text) and text[end] in ".:":
        end += 1
    return end  # 뒤따르는 빈 글자는 읽는 쪽이 뗀다(_flatten · numbering.get_content_start)


def build_paragraph_title(line: HeadLine, label: str) -> str:
    """문단 제목 — 대표 줄 글에서 번호를 뺀 것(원칙 1 "제목은 한 번만", 자리는 find_title_start)."""
    return _flatten(line.text[find_title_start(line, label):])


def is_title_head(line: HeadLine, label: str, label_kind: str) -> bool:
    """대표 줄이 제목인가 — 제목 문단(HEAD_TITLE_KINDS)이고 번호 뒤 글이 제목 꼴(segment.is_title_shaped)이다. 번호 문장("7.4.1 합성 노즐을
    점검한다.")은 조항 문단의 대표 줄이어도 내용이다. Batch(대표 줄 빼기)와 견줄 글(번호 뗀 제목 — unchanged_rules.make_stored_compare_line)이
    두 쪽 모두 이 판정 하나를 쓴다."""
    return label_kind in HEAD_TITLE_KINDS and is_title_shaped(build_paragraph_title(line, label))


CONTENT_KINDS = ("heading", "sentence", "cell")  # 배정 · 진행 수 · Excel이 세는 줄 종류 — 보통 문단에서는 그림 · 캡션 · 표 자리 줄을 세지 않는다
OBJECT_SLOT_KINDS = ("figure", "table")  # 오브젝트 문단의 자리 줄 — 글이 없어도 내용이다(그 그림 · 표 자체)
OBJECT_CONTENT_KINDS = (*CONTENT_KINDS, "caption", *OBJECT_SLOT_KINDS)  # 오브젝트 문단의 내용 줄 종류 — SQL 앞 거름도 이 튜플로 넓힌다


class ContentLine(Protocol):
    kind: str
    text: str
    hidden: bool


def is_content_line(line: ContentLine, *, object_paragraph: bool) -> bool:
    """배정 대상인 내용 줄인가 — 보이는(숨지 않은) 글 있는 제목 · 문장 · 칸 줄. 오브젝트 문단(표 · 그림, object_paragraph)에서는 글 있는
    캡션과 그림 · 표 자리 줄(글 없어도)도 내용이다(설계 2026-12-10 §5.6 T-content). 문단 상태 · 진행 수 · 물려받기 풀이 · Excel · 바뀌지
    않음 · Batch · 추천 점수 글 · 예시가 이것 하나로 센다 — 부르는 곳이 그 줄 문단의 종류를 넘긴다(test_invariants가 인자를 본다)."""
    if line.hidden:
        return False
    if object_paragraph and line.kind in OBJECT_SLOT_KINDS:
        return True
    return line.kind in (OBJECT_CONTENT_KINDS if object_paragraph else CONTENT_KINDS) and has_visible_char(line.text)


class LangLine(Protocol):
    lang: str


def read_shown_lang(lines: Sequence[LangLine], output_lang: str) -> str:
    """문단이 보이는 언어 — 보이는 내용 줄에 출력 언어가 있거나 언어 없는(neutral) 줄뿐이면 출력 언어, 출력 언어 줄 없이 다른 언어 줄만 보이면
    그 언어(문서 전체가 그 언어라 숨김이 비어 있다). 예시 · Batch가 같은 함수로 "같은 언어끼리"를 가른다(G15). lines는 보이는 내용 줄이다."""
    langs = [line.lang for line in lines if line.lang != NEUTRAL]
    return output_lang if not langs or output_lang in langs else langs[0]


_BREAK_KINDS = (KIND_CLAUSE, KIND_CHAPTER, KIND_STEP)  # 차례를 견주는 번호 꼴 — 줄 앞 번호 · 글자 · 부록은 섹션마다 다시 매긴다


class LabeledParagraph(Protocol):
    label: str
    label_kind: str


def find_label_breaks(paragraphs: Sequence[LabeledParagraph]) -> dict[int, str]:
    """번호 튐 ⚠(§5.2) — 문단 차례에서 처음 나온 번호 label이 바로 앞에 나온 번호 label보다 작은 문단의 자리 → 그 앞 label(⚠ 툴팁의
    "2.2 → 1.4"). 이미 나온 label이 다시 나오는 것(한/영 반쪽의 둘째 반쪽)은 튐이 아니다. 짚기만 하고 고치지 않는다 — 고치기는 문단 조작이다."""
    seen: set[str] = set()
    last: tuple[int, ...] | None = None
    last_label = ""
    breaks: dict[int, str] = {}
    for index, paragraph in enumerate(paragraphs):
        if paragraph.label_kind not in _BREAK_KINDS:
            continue
        value = read_label_value(paragraph.label)
        if value is None:
            continue
        if paragraph.label not in seen and last is not None and value < last:
            breaks[index] = last_label
        seen.add(paragraph.label)
        last = value
        last_label = paragraph.label
    return breaks


KEPT_TITLE_LANGS = frozenset({"en"})  # 남은 제목을 짚는 출력 언어 — 한국어 문서는 제목을 영어로 쓰는 일이 흔해 한국어 묶음에서는 짚으면 잡음이다(사용자 결정 2026-12-14). 넓히면 그 묶음의 남은 제목에도 표시가 붙는다
KEPT_TITLE_MAX_LABELS = 3  # 툴팁에 싣는 아래 번호 수 — 넘으면 has_more(화면 "…")


class LeveledParagraph(Protocol):
    """find_kept_titles가 읽는 문단 칸 — paragraph_store.ParagraphView가 맞춘다."""

    @property
    def id(self) -> int: ...
    @property
    def level(self) -> int: ...
    @property
    def label(self) -> str: ...


class ShownLangLine(Protocol):
    """find_kept_titles가 읽는 줄 칸 — paragraph_store.LineView가 맞춘다."""

    @property
    def paragraph_id(self) -> int: ...
    @property
    def lang(self) -> str: ...
    @property
    def hidden(self) -> bool: ...
    @property
    def is_head(self) -> bool: ...


@dataclass(frozen=True)
class KeptTitle:
    """아래 때문에 남은 제목 — 출력 언어 줄이 보이는 아래 문단 번호(앞에서 KEPT_TITLE_MAX_LABELS개, 번호 없는 문단은 뺀다). 출력 언어 글이 같은
    문단 안(제목 줄 아래 번호 없는 줄)에 있으면 번호가 없다."""

    labels: tuple[str, ...]
    has_more: bool


def find_kept_titles(
    paragraphs: Sequence[LeveledParagraph], lines: Sequence[ShownLangLine], output_lang: str,
) -> dict[int, KeptTitle]:
    """문단 id → 아래 때문에 남은 다른 언어 제목(_mark_language_hidden의 "다른 언어 줄은 숨되 문단을 연 줄은 보인다"). 둘 중 하나다:
    보이는 줄에 출력 언어가 없고 다른 언어가 있는데 아래 문단(level이 더 깊은 바로 뒤 문단들)에 출력 언어 줄이 보이는 문단, 또는 출력 언어 줄이
    보이고 보이는 다른 언어 줄은 대표 줄(제목) 하나뿐인 문단(제목 아래 번호 없는 본문이 같은 문단에 든 꼴 — "2 용액 조제" + 영어 본문). 업로드 때 정한
    숨김을 다시 셈하지 않고 지금 보이는 줄로 본다 — 사람이 Hide/Show로 바꾸면 따라간다(저장하지 않는다). 아래에도 출력 언어가 없어 다른 언어를
    대신 보이는 문단(1차 D6)은 까닭이 달라 짚지 않는다. 출력 언어가 KEPT_TITLE_LANGS 밖이면 빈 값."""
    if output_lang not in KEPT_TITLE_LANGS:
        return {}
    shown: dict[int, set[str]] = {}
    others: dict[int, list[ShownLangLine]] = {}
    for line in lines:
        if not line.hidden:
            shown.setdefault(line.paragraph_id, set()).add(line.lang)
            if line.lang not in (output_lang, NEUTRAL):
                others.setdefault(line.paragraph_id, []).append(line)
    kept: dict[int, KeptTitle] = {}
    for index, paragraph in enumerate(paragraphs):
        langs = shown.get(paragraph.id, set())
        if output_lang in langs:
            own_others = others.get(paragraph.id, [])
            if len(own_others) == 1 and own_others[0].is_head:
                kept[paragraph.id] = KeptTitle(labels=(), has_more=False)
            continue
        if not langs - {NEUTRAL}:
            continue
        has_below = False
        labels: list[str] = []
        # 아래 문단만 걷는다 — 걷는 길이의 합은 문단 수 × 깊이라 긴 문서에서도 작다. 자르기(paragraphs[index + 1:])는 문단마다 남은 목록을 베껴 쓰지 않는다
        for at in range(index + 1, len(paragraphs)):
            below = paragraphs[at]
            if below.level <= paragraph.level or len(labels) > KEPT_TITLE_MAX_LABELS:
                break
            if output_lang in shown.get(below.id, ()):
                has_below = True
                if below.label:
                    labels.append(below.label)
        if has_below:
            kept[paragraph.id] = KeptTitle(labels=tuple(labels[:KEPT_TITLE_MAX_LABELS]), has_more=len(labels) > KEPT_TITLE_MAX_LABELS)
    return kept
