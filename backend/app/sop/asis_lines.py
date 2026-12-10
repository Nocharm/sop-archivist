"""As-is 줄 만들기 — 추출 블록 · 표를 v1 쪼개기(규칙 2)로 줄로 만들고, 표 읽는 방식 · 글 속 그림 · 여는 번호를 붙인다. DB를 모르는 순수 계산.

`build_asis_line_rows`는 v1 `units._build_unit_rows`(태그 v1-final)의 본문을 그대로 옮긴 것이다(인계 N3-R1): 단위 초안 → 번호 열 →
번역 조항의 번호 물려받기 → 잡음 표시 → 참조 줄. 단계를 새로 잇거나 줄이지 않는다 — 번호 읽기는 실사례에서 이미 맞았다
(01-evidence §11). 그것이 부르는 `get_noise_langs` · `_mark_noise`도 그대로다. v1과 같은지는 골든(tests/golden, N3-T7)이 지킨다.
블록 id 자리에는 블록 seq를, 표 id 자리에는 표 순번(table_index)을 쓴다 — 추출 안에서 하나뿐인 값이라 DB id 없이 셈할 수 있다.

그 뒤 `build_asis_lines`가 새 표(asis_lines)의 행 꼴로 바꾼다: 종류 이름(cell_sentence → cell), 참조 줄 표시, 첫 블록 자리, 글 속
그림 토큰, 짧은 값 표의 행 줄(N3-R9), 여는 번호(find_opener).
"""

import re
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Protocol

from app.settings import settings
from app.sop.constants import LINE_LANGS
from app.sop.icon_rules import can_host_icon, is_icon_block
from app.sop.noise import NoiseLine, find_noise_lines
from app.sop.numbering import (
    NUMBER_PAIR,
    ClauseLine,
    build_number_columns,
    find_inherited_numbers,
    read_draft_number,
)
from app.sop.refs import (
    REF_LANG,
    SENTENCE_KINDS,
    SectionLine,
    find_leading_number,
    find_ref_section_lines,
    list_ref_section_blocks,
)
from app.sop.segment import (
    NEUTRAL,
    NUMBERS_SIGNAL,
    RULE_LEGACY,
    RULE_PARAGRAPH,
    BlockView,
    TableView,
    UnitDraft,
    build_unit_drafts,
    build_unit_text,
    detect_language,
    is_band_heading,
    is_band_table,
    is_certain_band,
    read_band_level,
    read_figure_inline,
)

BODY_PART = "body"
INTERLEAVED_LAYOUT = "ko_en_interleaved"
SEPARATE_LAYOUT = "ko_en_separate"
# 줄 종류 이름 — v1 단위 종류 → 새 표. 나머지(heading · sentence · figure · caption · table)는 같은 이름이다
_KIND_NAMES = {"cell_sentence": "cell"}
ROW_JOINER = " | "  # 행 줄(rows 표)의 칸 글 사이
# 짧은 값 표(rows)의 조건 — 셋 다(인계 N3-R9 [D], 실사례 표 꼴로 잡은 값. 틀리면 사람이 N16-R8로 바꾼다)
SHORT_CELL_MEAN_CHARS = 25  # 칸 글 평균 글자 수가 이 미만
LONG_CELL_CHARS = 60  # 이 글자 수를 넘는 칸이
LONG_CELL_MAX_RATIO = 0.05  # 이 비율 미만
READ_PARAGRAPHS, READ_ROWS, READ_HEADING = "paragraphs", "rows", "heading"
HEADING_KIND, CELL_KIND = "heading", "cell"
# 마디 둘 이상인 숫자 번호("7.4" · "7.4.1." · "7.4.1.2") — 글머리표(•) · 지역 목록 번호(1) a. 가. (1) ①) · 칸 라벨(A-1)은 아니다
_MULTI_PART_NUMBER = re.compile(r"\d+(?:\.\d+)+\.?")
# 제목 줄의 한 마디 숫자 번호("7" · "7.") — "1)"처럼 괄호가 붙은 것은 목록 번호라 열지 않는다
_ONE_PART_NUMBER = re.compile(r"\d+\.?")


class OpenerLine(Protocol):
    kind: str
    text: str
    number: str | None


def build_opener_key(number: str) -> str | None:
    """번호 → 여는 열쇠: 앞 SOP_GROUP_DEPTH 마디, 끝 점은 뗀다("7.4.1.2" → "7.4.1", "7." → "7"). 숫자 번호가 아니면 None."""
    stripped = number.strip()
    if not (_MULTI_PART_NUMBER.fullmatch(stripped) or _ONE_PART_NUMBER.fullmatch(stripped)):
        return None
    return ".".join(stripped.rstrip(".").split(".")[: settings.sop_group_depth])


def find_opener(line: OpenerLine) -> str | None:
    """줄이 여는 번호 열쇠 — 없으면 None. 아이콘을 품는 줄 판정(can_host_icon)만 읽는다(문단 머리는 paragraphs.read_paragraph_head 하나가 정한다).

    - 번호 칸 값이 마디 둘 이상인 숫자 번호면 연다(출처 auto · typed · cell · pair를 가리지 않는다).
    - 제목 줄(띠 표 제목 포함)은 한 마디 숫자 번호("7" · "7.")도 연다.
    - 표 칸 글 전체가 마디 둘 이상인 숫자인 줄("7.2.1"만 든 칸)은 번호 칸이 비어도 연다 — v1은 "번호뿐인 단위는 글"로 두어
      이런 칸에 번호가 없다(인계 01-evidence §11.2, 규칙 F).
    - 글머리표 · 지역 목록 번호 · 짧은 칸 라벨("A-1")은 숫자 번호 꼴이 아니라 열지 않는다.
    """
    number = (line.number or "").strip()
    if _MULTI_PART_NUMBER.fullmatch(number) or (line.kind == HEADING_KIND and _ONE_PART_NUMBER.fullmatch(number)):
        return build_opener_key(number)
    if not number and line.kind == CELL_KIND and _MULTI_PART_NUMBER.fullmatch(line.text.strip()):
        return build_opener_key(line.text)
    return None


# --- v1 units._build_unit_rows 옮김 (N3-R1) ---


def build_asis_line_rows(
    block_rows: Sequence[Sequence[object]],
    table_rows: Sequence[Sequence[object]],
    layout: str,
    split_lines: bool,
    shift_headings: bool = False,
    confirm_ref_sections: bool = False,
    rule: int = RULE_LEGACY,
    band_levels: Mapping[int, int | None] = {},
) -> tuple[list[UnitDraft], list[dict[str, object]]]:
    """블록·표 행 → 단위 초안과 줄 행(order_index는 0부터) — DB를 쓰지 않는 순수 계산이라 스레드에서 돌린다.

    shift_headings(옛 문서와 규칙 2의 New)면 제목답지 않은 제목 줄을 문장으로 바꾸고(F8b), 번호 없는 번역 조항의 첫 문장이 앞 조항의 번호를 물려받는다.
    confirm_ref_sections면 Reference 절 아래 줄을 REF로 둔다(refs.find_ref_section_lines). 규칙 2는 참조 줄을 규칙 1의 줄로 먼저
    찾아(한 문단에 줄바꿈으로 적은 참조 줄들을 잇지 않게) 그 조각을 그대로 둔 채 나머지를 잇는다(R2-6). 규칙 2는 1장 앞과 개정 이력에
    잡음 표시를 붙인다(R3) — 이미 올린 문서(규칙 1)는 그대로다.
    """
    blocks = [BlockView(*row) for row in block_rows]
    tables = [TableView(*row) for row in table_rows]
    by_block = {block.id: block for block in blocks}
    block_texts = {block.id: block.text for block in blocks}

    def build_drafts(of: Sequence[BlockView], by_rule: int, kept: Mapping[int, Collection[int]]) -> list[UnitDraft]:
        return build_unit_drafts(
            of, tables, layout, split_lines=split_lines, shift_headings=shift_headings, rule=by_rule, kept=kept
        )

    def find_ref_lines(of: Sequence[UnitDraft], texts: Sequence[str]) -> list[int]:
        section_lines = [
            SectionLine(
                draft.kind, text, draft.lang, by_block[draft.spans[0][0]].heading_level if draft.spans else None,
                not draft.spans or by_block[draft.spans[0][0]].part == BODY_PART, draft.noise_kind is not None,
            )
            for draft, text in zip(of, texts, strict=True)
        ]
        return find_ref_section_lines(
            section_lines, interleaved=layout == INTERLEAVED_LAYOUT, separate=layout == SEPARATE_LAYOUT
        )

    kept: dict[int, set[int]] = {}
    # 규칙 1 초안은 Reference 절 블록만으로 만든다 — 200만 자 문서를 통째로 두 번 쪼개지 않게
    if rule != RULE_LEGACY and confirm_ref_sections:
        legacy = build_drafts(list_ref_section_blocks(blocks, tables), RULE_LEGACY, {})
        for index in find_ref_lines(legacy, [build_unit_text(draft.spans, block_texts) for draft in legacy]):
            for block_id, start, _ in legacy[index].spans:
                kept.setdefault(block_id, set()).add(start)
    drafts = build_drafts(blocks, rule, kept)
    signals = {block.id: block.signals for block in blocks if block.signals}
    rows = [
        {
            "order_index": order_index, "kind": draft.kind,
            "spans": [list(span) for span in draft.spans], "text": build_unit_text(draft.spans, block_texts),
            "lang": draft.lang, "table_id": draft.table_id, "row_index": draft.row_index,
            "pos_seq": draft.pos_seq, "pos_start": draft.pos_start, "noise_kind": draft.noise_kind,
            "from_heading": draft.from_heading,
            # 목차 줄은 번호 칸이 없다 — 줄 앞 번호도 목차 글이다
            **build_number_columns(
                draft.kind if draft.noise_kind is None else "", draft.spans, signals, block_texts,
                reads_line_starts=split_lines,
            ),
        }
        for order_index, draft in enumerate(drafts)
    ]
    lines = [
        ClauseLine(
            draft.pos_seq, draft.lang, draft.kind, draft.from_heading,
            read_draft_number(row) if draft.noise_kind is None else None,
        )
        for draft, row in zip(drafts, rows, strict=True)
    ]
    for index, number in find_inherited_numbers(lines).items():
        rows[index].update(number_read=number, number_source=NUMBER_PAIR, number_len=0)
    if rule >= RULE_PARAGRAPH:
        _mark_noise(drafts, rows, blocks, band_levels, separate=layout == SEPARATE_LAYOUT)
    if not confirm_ref_sections:
        return drafts, rows
    if rule == RULE_LEGACY:
        ref_lines = find_ref_lines(drafts, [str(row["text"]) for row in rows])
    else:
        # 번호 칸이 앞에 붙은 줄은 둘째 범위가 글이다
        ref_lines = [
            index for index, draft in enumerate(drafts)
            if draft.kind in SENTENCE_KINDS and rows[index]["noise_kind"] is None
            and any(start in kept.get(block_id, ()) for block_id, start, _ in draft.spans[:2])
        ]
    for index in ref_lines:
        rows[index]["lang"] = REF_LANG
    return drafts, rows


def get_noise_langs(lang: str, text: str) -> frozenset[str]:
    """앞부분 판정이 보는 줄의 언어 — 문서 번호로 시작하는 줄(참조 줄)은 제목 언어가 그 반쪽의 언어가 아니라 중립으로 둔다(한글 반쪽
    끝의 영어 제목 참조 줄을 둘째 반쪽의 앞부분으로 지우지 않게)."""
    return frozenset({lang}) if lang in ("ko", "en") and find_leading_number(text) is None else frozenset()


def _mark_noise(
    drafts: Sequence[UnitDraft], rows: Sequence[dict[str, object]], blocks: Sequence[BlockView],
    band_levels: Mapping[int, int | None], *, separate: bool,
) -> None:
    """본문 앞부분 · 개정 이력에 잡음 표시(noise.find_noise_lines) — 묶음(표 · 그림)의 칸 · 캡션은 묶음을 따른다. rows를 고친다."""
    by_seq = {block.seq: block for block in blocks}
    langs = [get_noise_langs(draft.lang, str(row["text"])) for draft, row in zip(drafts, rows, strict=True)]
    group_langs: dict[int, frozenset[str]] = {}
    for draft, own in zip(drafts, langs, strict=True):
        if draft.group_index is not None:
            group_langs[draft.group_index] = group_langs.get(draft.group_index, frozenset()) | own
    lines = []
    for index, (draft, row) in enumerate(zip(drafts, rows, strict=True)):
        block = by_seq[draft.pos_seq]
        is_band = is_band_heading(draft.kind, draft.table_id)
        lines.append(NoiseLine(
            kind=draft.kind, text=str(row["text"]),
            langs=group_langs.get(index if draft.group_index is None else draft.group_index, langs[index]),
            number=read_draft_number(row), level=band_levels.get(draft.table_id) if is_band else block.heading_level,
            is_body=block.part == BODY_PART, is_flow=draft.table_id is None or is_band, noise=draft.noise_kind,
            group=draft.group_index,
        ))
    for index, noise_kind in find_noise_lines(lines, separate=separate).items():
        rows[index]["noise_kind"] = noise_kind
    for draft, row in zip(drafts, rows, strict=True):
        if draft.group_index is not None:
            row["noise_kind"] = rows[draft.group_index]["noise_kind"]


# --- 추출 결과 → 옮긴 함수의 입력 (v1 create_initial_units의 앞부분) ---


class SourceBlock(Protocol):
    """추출 블록(extract.types.ExtractedBlock)에서 읽는 칸."""

    seq: int
    part: str
    kind: str
    text: str
    xml_path: str
    heading_level: int | None
    flags: Sequence[str]
    table_index: int | None
    row_index: int | None
    col_index: int | None
    signals: Mapping[str, object]


class SourceTable(Protocol):
    """추출 표(extract.types.ExtractedTable)에서 읽는 칸."""

    index: int
    parent_index: int | None
    part: str
    n_rows: int
    n_cols: int
    signals: Mapping[str, object]


@dataclass(frozen=True)
class SourceInputs:
    block_rows: list[tuple[object, ...]]
    table_rows: list[tuple[object, ...]]
    band_levels: dict[int, int | None]
    bands: set[int]  # 올리자마자 제목 줄로 만든 띠 표(표 순번)


def build_source_inputs(
    blocks: Sequence[SourceBlock], tables: Sequence[SourceTable], read_as: Mapping[int, str] | None = None
) -> SourceInputs:
    """v1 create_initial_units가 DB에서 읽어 넘기던 블록 · 표 행을 추출 결과에서 — 블록 id = seq, 표 id = 표 순번.

    꼴이 확실한 띠 표는 올리자마자 벗긴 표(레이아웃)로 둔다(v1 F4 · §11-1) — 제목 줄이 된다. As-is는 늘 제목을 다듬는 쪽이다.
    read_as(표 순번 → 사람이 고른 읽는 방식, N16-R8)가 있으면 그 표는 고른 값을 따른다 — heading이 아니면 띠 표도 보통 표로 읽는다
    (v1 set_layout_table과 같은 길: 같은 줄 만들기에 레이아웃 표시만 바꿔 넣는다).
    """
    bands = {table.index for table in tables if is_certain_band(table.signals, table.parent_index, table.part)}
    for index, mode in (read_as or {}).items():
        if mode != READ_HEADING:
            bands.discard(index)
    block_rows = [
        (
            block.seq, block.seq, block.kind, block.part, block.text, block.heading_level, list(block.flags),
            block.table_index, block.row_index, dict(block.signals) or None,
        )
        for block in blocks
    ]
    table_rows = [(table.index, table.index in bands, is_band_table(table.signals)) for table in tables]
    band_levels = {table.index: read_band_level(table.signals) for table in tables}
    return SourceInputs(block_rows=block_rows, table_rows=table_rows, band_levels=band_levels, bands=bands)


def run_v1_line_rows(
    blocks: Sequence[SourceBlock], tables: Sequence[SourceTable], layout: str, read_as: Mapping[int, str] | None = None
) -> tuple[list[UnitDraft], list[dict[str, object]]]:
    """v1 업로드와 같은 인자로 옮긴 함수를 부른다(01-evidence §11.1): docx(줄바꿈에서도 나눔) · As-is(제목 다듬기) · Reference 절
    확정 · 규칙 2 · 띠 표 레이아웃 켬과 band_levels."""
    inputs = build_source_inputs(blocks, tables, read_as)
    return build_asis_line_rows(
        inputs.block_rows, inputs.table_rows, layout, split_lines=True, shift_headings=True,
        confirm_ref_sections=True, rule=RULE_PARAGRAPH, band_levels=inputs.band_levels,
    )


# --- 새 표의 행 꼴 ---


@dataclass
class AsisLineDraft:
    """asis_lines 한 행이 될 값 — spans는 [[블록 seq, 시작, 끝], …], icon_tokens는 [{at, md5}]."""

    kind: str
    part: str
    lang: str
    text: str
    number: str | None
    number_hidden_len: int
    number_source: str | None
    is_noise: bool
    noise_kind: str | None
    is_ref: bool
    block_seq: int
    xml_path: str
    table_index: int | None
    row_index: int | None
    col_index: int | None
    spans: list[list[int]]
    icon_tokens: list[dict[str, object]] = field(default_factory=list)
    opener: str | None = None


@dataclass(frozen=True)
class AsisTableDraft:
    table_index: int
    parent_index: int | None
    depth: int
    n_rows: int
    n_cols: int
    read_as: str


@dataclass(frozen=True)
class AsisBuild:
    lines: list[AsisLineDraft]
    tables: list[AsisTableDraft]


def build_asis_lines(
    blocks: Sequence[SourceBlock], tables: Sequence[SourceTable], layout: str, image_md5s: Mapping[int, str],
    *, read_as: Mapping[int, str] | None = None,
) -> AsisBuild:
    """추출 결과 → As-is 줄과 표 읽기 처음 값. image_md5s는 그림 블록 seq → 그림 MD5(doc_images가 있는 그림만).

    read_as(표 순번 → 읽는 방식)는 사람이 고른 값이다(N16-R8) — 그 표는 자동 값 대신 그 방식으로 줄을 세우고, 돌려주는 표 초안의
    read_as도 그 값이다. 줄 세우기 규칙은 업로드와 같다(띠 표는 제목 줄, rows 표는 언어마다 행 줄, 나머지는 칸 안 문단마다).
    """
    drafts, rows = run_v1_line_rows(blocks, tables, layout, read_as)
    by_seq = {block.seq: block for block in blocks}
    lines = [_convert_row(draft, row, by_seq) for draft, row in zip(drafts, rows, strict=True)]
    for line in lines:
        line.opener = find_opener(line)  # 아이콘을 품는 줄 판정이 묶음을 여는 줄을 알아야 한다(토큰과 무관한 값)
    attached = _attach_icon_tokens(lines, blocks, image_md5s)
    lines = _fold_icon_figures(lines, by_seq, image_md5s, attached)
    table_drafts = _build_table_drafts(blocks, tables, build_source_inputs(blocks, tables).bands)
    if read_as:
        table_drafts = [
            AsisTableDraft(
                table_index=table.table_index, parent_index=table.parent_index, depth=table.depth, n_rows=table.n_rows,
                n_cols=table.n_cols, read_as=read_as.get(table.table_index, table.read_as),
            )
            for table in table_drafts
        ]
    lines = _merge_row_tables(lines, {table.table_index for table in table_drafts if table.read_as == READ_ROWS})
    return AsisBuild(lines=lines, tables=table_drafts)


def _convert_row(draft: UnitDraft, row: Mapping[str, object], by_seq: Mapping[int, SourceBlock]) -> AsisLineDraft:
    """옮긴 함수의 행 → 새 행 꼴. 참조 줄(v1 lang "ref")은 제 언어를 지키고 is_ref로 표시한다. 자리 칸은 첫 블록에서."""
    lang = str(row["lang"])
    is_ref = lang == REF_LANG
    if is_ref:
        lang = draft.lang
    if lang not in LINE_LANGS:  # 옮긴 쪼개기는 ko · en · neutral만 낸다 — 다른 값이면 표에 담지 못한다
        raise ValueError(f"unexpected line language {lang!r} at block {draft.pos_seq}")
    block = by_seq[draft.pos_seq]
    is_table = draft.kind == "table"  # 데이터 표 자리 줄 — 자리 블록은 첫 칸이지만 행 · 열은 표 전체다
    noise_kind = row["noise_kind"]
    number = row["number_read"]
    return AsisLineDraft(
        kind=_KIND_NAMES.get(draft.kind, draft.kind), part=block.part, lang=lang, text=str(row["text"]),
        number=str(number) if number is not None else None, number_hidden_len=int(row["number_len"]),
        number_source=str(row["number_source"]) if row["number_source"] is not None else None,
        is_noise=noise_kind is not None, noise_kind=str(noise_kind) if noise_kind is not None else None, is_ref=is_ref,
        block_seq=draft.pos_seq, xml_path=block.xml_path,
        table_index=draft.table_id if draft.table_id is not None else block.table_index,
        row_index=None if is_table else block.row_index, col_index=None if is_table else block.col_index,
        spans=[list(span) for span in draft.spans],
    )


def _attach_icon_tokens(
    lines: Sequence[AsisLineDraft], blocks: Sequence[SourceBlock], image_md5s: Mapping[int, str]
) -> set[int]:
    """글 속 아이콘을 그 글이 든 줄에 토큰 {at, md5}로 — at은 줄 글 안 자리. 그림이 놓인 글자 자리(신호 inline)는 앞선 가장 가까운
    그림 아닌 블록 글 안이다. 토큰은 아이콘(is_icon_size)만이다. 토큰을 단 그림 블록의 seq를 돌려준다."""
    attached: set[int] = set()
    placed: dict[int, list[tuple[AsisLineDraft, int, int, int]]] = {}  # 블록 seq → (줄, 범위 시작, 끝, 줄 글 안 시작)
    for line in lines:
        offset = 0
        for seq, start, end in line.spans:
            placed.setdefault(seq, []).append((line, start, end, offset))
            offset += end - start + 1  # build_unit_text가 범위 사이에 띄어쓰기 하나를 넣는다
    anchor: int | None = None
    for block in blocks:
        if block.kind != "figure":
            anchor = block.seq
            continue
        if not is_icon_block(block.signals):  # 큰 그림은 토큰이 아니다 — v1 줄의 그림 줄로 남는다(U5)
            continue
        at = read_figure_inline(block.signals)
        md5 = image_md5s.get(block.seq)
        if at is None or md5 is None or anchor is None or anchor not in placed:
            continue
        candidates = placed[anchor]
        # 그 자리를 덮는 범위, 없으면(줄 사이 빈칸) 그 자리 앞에서 시작한 마지막 범위의 끝, 그것도 없으면 첫 범위의 앞
        line, start, end, offset = next(
            (item for item in candidates if item[1] <= at <= item[2]),
            next((item for item in reversed(candidates) if item[1] <= at), candidates[0]),
        )
        line.icon_tokens.append({"at": offset + min(max(at, start), end) - start, "md5": md5})
        attached.add(block.seq)
    return attached


def _fold_icon_figures(
    lines: Sequence[AsisLineDraft], by_seq: Mapping[int, SourceBlock], image_md5s: Mapping[int, str], attached: Collection[int]
) -> list[AsisLineDraft]:
    """아이콘 그림 블록은 줄로 두지 않고 토큰으로만(N6-R1) — v1 줄을 만든 뒤 여기서 걷어 v1 줄(골든)은 그대로다.

    품는 줄은 `icon_rules.can_host_icon` 한 곳이 정한다(To-be 나무와 같은 규칙). 글 속 아이콘은 그 줄의 토큰이고, 그림만 든 문단의
    아이콘과 품지 못하는 줄(제목 · 묶음을 여는 줄 — To-be에서는 마디 제목)의 글 속 아이콘은 같은 부분의 뒤 글 줄 앞에, 뒤 글 줄이 없으면
    앞 글 줄 끝에 붙인다. 붙일 글 줄이 그 부분에 하나도 없으면 그림만 든 문단의 아이콘은 그림 줄로 남긴다(토큰을 잃지 않게).
    """
    kept: list[AsisLineDraft] = []
    pending: list[tuple[AsisLineDraft | None, str, str]] = []  # 뒤 글 줄을 기다리는 (그림 줄 또는 None, md5, 부분) — 그림 줄은 제자리에 둔다
    for line in lines:
        md5 = image_md5s.get(line.block_seq)
        if line.kind == "figure" and md5 is not None and is_icon_block(by_seq[line.block_seq].signals):
            if line.block_seq not in attached:
                pending.append((line, md5, line.part))
                kept.append(line)
            continue
        if not _can_host(line):
            if line.icon_tokens:  # 제목 · 여는 줄의 글 속 아이콘 — 뒤 글 줄로
                pending += [(None, str(token["md5"]), line.part) for token in sorted(line.icon_tokens, key=lambda token: int(str(token["at"])))]
                line.icon_tokens = []
            kept.append(line)
            continue
        waiting = [item for item in pending if item[2] == line.part]
        if waiting:
            line.icon_tokens[:0] = [{"at": 0, "md5": md5} for _, md5, _ in waiting]
            placed = {id(figure) for figure, _, _ in waiting if figure is not None}
            kept = [item for item in kept if id(item) not in placed]
            pending = [item for item in pending if item[2] != line.part]
        kept.append(line)
    for figure, md5, part in pending:  # 뒤 글 줄이 없다 — 같은 부분의 마지막 글 줄 끝에
        host = next((item for item in reversed(kept) if item.part == part and _can_host(item)), None)
        if host is None:
            continue  # 그 부분에 글 줄이 없다 — 그림 줄(있으면)이 그대로 남는다
        host.icon_tokens.append({"at": len(host.text), "md5": md5})
        if figure is not None:
            kept = [item for item in kept if item is not figure]
    return kept


def _can_host(line: AsisLineDraft) -> bool:
    return can_host_icon(line.kind, line.text, opens_group=line.opener is not None, is_noise=line.is_noise)


def _list_table_depths(tables: Sequence[SourceTable]) -> dict[int, int]:
    parents = {table.index: table.parent_index for table in tables}
    depths: dict[int, int] = {}
    for table in tables:
        depth, parent = 1, table.parent_index
        while parent is not None and depth <= len(tables):
            depth, parent = depth + 1, parents.get(parent)
        depths[table.index] = depth
    return depths


def pick_table_read_as(cells: Sequence[SourceBlock], *, is_band: bool, has_nested: bool) -> str:
    """표 읽는 방식의 처음 값(N3-R9) — 띠 표는 heading, 짧은 값 표는 rows, 나머지(단계 표 · 안에 표를 품은 표)는 paragraphs.

    짧은 값 표: 글 있는 칸의 평균 글자 수가 SHORT_CELL_MEAN_CHARS 미만, LONG_CELL_CHARS를 넘는 칸이 LONG_CELL_MAX_RATIO 미만,
    번호(추출기의 numbers 신호)로 시작하는 칸이 없음 — 셋 다.
    """
    if is_band:
        return READ_HEADING
    texts = [cell.text.strip() for cell in cells if cell.text.strip()]
    if has_nested or not texts:
        return READ_PARAGRAPHS
    is_short = sum(len(text) for text in texts) / len(texts) < SHORT_CELL_MEAN_CHARS
    is_rarely_long = sum(1 for text in texts if len(text) > LONG_CELL_CHARS) / len(texts) < LONG_CELL_MAX_RATIO
    starts_with_number = any(
        int(number[0]) == 0 for cell in cells for number in _list_numbers(cell.signals)
    )
    return READ_ROWS if is_short and is_rarely_long and not starts_with_number else READ_PARAGRAPHS


def _list_numbers(signals: Mapping[str, object]) -> list[Sequence[object]]:
    numbers = signals.get(NUMBERS_SIGNAL)
    return list(numbers) if isinstance(numbers, list | tuple) else []


def _build_table_drafts(
    blocks: Sequence[SourceBlock], tables: Sequence[SourceTable], bands: Collection[int]
) -> list[AsisTableDraft]:
    depths = _list_table_depths(tables)
    nested = {table.parent_index for table in tables if table.parent_index is not None}
    cells: dict[int, list[SourceBlock]] = {}
    for block in blocks:
        if block.kind == "table_cell" and block.table_index is not None:
            cells.setdefault(block.table_index, []).append(block)
    return [
        AsisTableDraft(
            table_index=table.index, parent_index=table.parent_index, depth=depths[table.index], n_rows=table.n_rows,
            n_cols=table.n_cols,
            read_as=pick_table_read_as(
                cells.get(table.index, []), is_band=table.index in bands, has_nested=table.index in nested
            ),
        )
        for table in tables
    ]


def _merge_row_tables(lines: list[AsisLineDraft], row_tables: Collection[int]) -> list[AsisLineDraft]:
    """rows 표의 칸 줄을 행마다 언어별로 한 줄씩 — 언어 L의 칸 줄과 언어 없는 칸 줄(숫자 · 기호뿐)을 칸 차례대로 ROW_JOINER로
    잇는다. 언어 없는 칸뿐인 행은 neutral 줄 하나다. 한 행을 한 언어로 몰면 다른 언어 Bundle의 보기 · Excel에서 행이 통째로
    사라진다(그 Bundle에 다른 줄이 있으면 대체 언어도 켜지지 않는다). 자리 · 번호 칸 · 잡음은 그 줄의 첫 칸 줄, 여는 번호는
    든 칸 줄 가운데 첫 것이다. 캡션 · 그림 · 표 자리 줄은 그대로 둔다."""
    if not row_tables:
        return lines
    members: dict[tuple[int, int], list[AsisLineDraft]] = {}
    for line in lines:
        if _is_row_cell(line, row_tables):
            members.setdefault((line.table_index, line.row_index), []).append(line)
    built = {key: _build_row_lines(cells) for key, cells in members.items()}
    merged: list[AsisLineDraft] = []
    for line in lines:
        if not _is_row_cell(line, row_tables):
            merged.append(line)
            continue
        for row_line, first in built[(line.table_index, line.row_index)]:
            if first is line:  # 행 줄은 그 첫 칸 줄 자리에 선다
                merged.append(row_line)
    return merged


def _is_row_cell(line: AsisLineDraft, row_tables: Collection[int]) -> bool:
    return line.kind == "cell" and line.table_index in row_tables and line.row_index is not None


def _build_row_lines(cells: Sequence[AsisLineDraft]) -> list[tuple[AsisLineDraft, AsisLineDraft]]:
    """한 행의 칸 줄 → (행 줄, 그 첫 칸 줄) 목록. 언어 없는 칸은 글에 글자가 없는 칸(detect_language None)이다."""
    neutral = {id(cell) for cell in cells if detect_language(cell.text) is None}
    langs = list(dict.fromkeys(cell.lang for cell in cells if id(cell) not in neutral and cell.lang != NEUTRAL))
    groups = (
        [(lang, [cell for cell in cells if id(cell) in neutral or cell.lang == lang]) for lang in langs]
        if langs else [(NEUTRAL, list(cells))]
    )
    return [(_join_row(lang, members), members[0]) for lang, members in groups]


def _join_row(lang: str, cells: Sequence[AsisLineDraft]) -> AsisLineDraft:
    first = cells[0]
    text, spans, tokens = "", [], []
    for cell in cells:
        shift = len(text) + (len(ROW_JOINER) if text else 0)
        text = f"{text}{ROW_JOINER}{cell.text}" if text else cell.text
        spans.extend(list(span) for span in cell.spans)
        tokens.extend({"at": int(token["at"]) + shift, "md5": token["md5"]} for token in cell.icon_tokens)
    return AsisLineDraft(
        kind=first.kind, part=first.part, lang=lang, text=text, number=first.number,
        number_hidden_len=first.number_hidden_len, number_source=first.number_source, is_noise=first.is_noise,
        noise_kind=first.noise_kind, is_ref=any(cell.is_ref for cell in cells), block_seq=first.block_seq,
        xml_path=first.xml_path, table_index=first.table_index, row_index=first.row_index, col_index=None, spans=spans,
        icon_tokens=tokens, opener=next((cell.opener for cell in cells if cell.opener), None),
    )
