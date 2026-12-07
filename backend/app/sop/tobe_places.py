"""To-be 마디의 원본 자리 — 원본 보기(Preview의 To-be 판, U7 · 제품 명세 §2.3 U-g)가 칠할 블록 자리(xml_path)를 마디마다 읽을 때 셈한다(순수).

저장하지 않는다(스키마 없음): 재료는 저장된 줄(`tobe_lines.block_seq`)과 그 문서 마지막 추출의 블록(`blocks.xml_path`)뿐이다.
마디 하나의 자리 = 그 마디 글(`tobe_tree.build_section_text` — 그 마디와 섹션이 아닌 아랫마디의 줄, 묶음 출력 언어, 없으면 다른 언어)의
블록들이고, 그 앞에 마디 제목이 든 머리 블록을 찾으면 맨 앞에 둔다(화면은 첫 자리로 굴린다). 머리 칸 · 제목 문단은 줄이 되지 않아(라벨 칸)
줄만으로는 제목이 칠해지지 않는다. 글이 없는 마디(단계만 든 Chapter · 조항 문장 전체가 제목인 조항과 그 윗마디)는 머리 블록 하나다.
머리는 나무 차례로 걸으며 구간에서 찾는다(사용자 결정 2026-12-07): 닻(제 줄이 있는 마디) 뒤 ~ 다음 닻의 첫 블록 앞, 앞에서 잡은 머리
뒤부터 — 줄이 된 블록 · 목차 블록은 빼고, 제목과 같은 블록(앞 번호를 뗀 글)을 먼저, 없으면 제목을 품은 블록(윗마디 제목이 아랫마디
제목을 품는다). 출력 언어 닻으로 못 찾으면 다른 언어 닻으로(한쪽 반쪽에만 있는 마디), 그래도 없으면 아랫마디 전부(`list_subtree_nodes`)의
첫 줄 앞 머리 또는 그 첫 줄 블록 하나, 그것도 없으면 가장 가까운 윗마디의 첫 자리다. 한/영 두 반쪽 문서는 출력 언어 쪽 반쪽의 블록만 낸다.
자동 번호(`read_block_numbers`)도 함께 낸다 — 원본 그리개는 번호를 세지 않고 서버가 읽은 값을 보인다(As-is 원본 보기와 같은 규칙).
줄 하나의 자리(`find_line_place`, 사용자 요청 2026-12-06 — 그림 · 표 줄을 누르면 원본의 그 자리로)도 여기서 정한다: 그림 줄은 그 블록,
표 칸 줄은 그 칸이 든 표 전체. WI 꼴(Chapter 마디가 있다)의 바깥 표는 문서의 틀(Chapter 표 · 단계 행)이라 표 줄로 치지 않는다.
"""

from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Final, Literal

from app.sop.constants import OUTPUT_LANGS
from app.sop.identity_text import fold_blanks
from app.sop.numbering import NUMBER_AUTO, read_number_range
from app.sop.segment import TYPED_NUMBER_RE
from app.sop.tobe_tree import (
    EMPTY_LABELS_SIGNAL,
    KIND_FIGURE,
    LEVEL_CHAPTER,
    LEVEL_PART,
    build_section_text,
    list_subtree_nodes,
)

HEAD_LOOKBACK = 3  # 블록 수 — 첫 줄 블록 앞에서 머리(제목) 블록을 찾아 거슬러 오르는 한계. WI 단계 행 · Chapter 머리 행(라벨 칸 · 제목 칸)이 셋 안에 든다. 늘리면 목차 줄을 머리로 잡을 수 있다
HEAD_TITLE_MIN_CHARS = 2  # 글자 — 이보다 짧은 제목은 아무 칸에나 들어 있어 머리를 찾는 데 쓰지 않는다
_TOC_SIGNAL = "toc"  # 추출기가 목차 블록에 다는 신호(docx_reader.SIGNAL_TOC) — 목차 줄은 제목을 품어도 머리가 아니다
_HEAD_PART = "body"  # 구간 찾기는 본문 블록에서만 — 머리말 · 꼬리말 · 글상자의 같은 글을 머리로 잡지 않는다
_OTHER_LANG = {"ko": "en", "en": "ko"}
assert tuple(_OTHER_LANG) == OUTPUT_LANGS


@dataclass(frozen=True)
class PlaceNode:
    """마디 행에서 자리 셈에 쓰는 칸 — titles는 첫 줄 앞 머리 블록을 찾는 글(두 언어 제목과 라벨 `Chapter 3` · `1.1`, read_place_titles),
    lang_titles는 구간 찾기에 쓰는 (언어, 제목) — 라벨은 넣지 않는다(`6.1`이 `6.10` · 다른 조항 글에 걸린다). 비면 titles로 찾는다."""

    id: int
    parent_id: int | None
    is_section: bool
    level: str
    titles: tuple[str, ...]
    lang_titles: tuple[tuple[str, str], ...] = ()


@dataclass(frozen=True)
class PlaceLine:
    node_id: int
    lang: str
    order_index: int
    block_seq: int


@dataclass(frozen=True)
class PlaceBlock:
    seq: int
    part: str
    text: str
    xml_path: str
    signals: Mapping[str, object] | None = None  # 추출 신호 — 자동 번호(numbers)만 읽는다


LinePlaceKind = Literal["figure", "table"]
LINE_PLACE_FIGURE: Final = "figure"  # 줄 자리 종류 — 그 그림 문단
LINE_PLACE_TABLE: Final = "table"  # 그 칸이 든 표 전체(원본 그리개가 표를 칠한다)


@dataclass(frozen=True)
class LineBlock:
    """줄 자리 셈에 쓰는 블록 칸 — table_id는 칸이 든 표(doc_tables.id, 표 밖이면 None)."""

    seq: int
    xml_path: str
    table_id: int | None = None


@dataclass(frozen=True)
class PlaceTable:
    """줄 자리 셈에 쓰는 표 칸 — parent_id는 칸 안의 표면 바깥 표(doc_tables.id)."""

    id: int
    parent_id: int | None
    xml_path: str


def has_frame_tables(levels: Iterable[str]) -> bool:
    """WI 꼴인가 — Chapter 마디는 WI 읽기(tobe_tree._WiReader)만 만든다. 그 문서의 바깥 표는 Chapter 표 · 단계 행이라 내용 표가 아니다."""
    return any(level == LEVEL_CHAPTER for level in levels)


def find_line_place(
    kind: str, block: LineBlock | None, tables: Mapping[int, PlaceTable], *, frame_tables: bool
) -> tuple[LinePlaceKind, str] | None:
    """줄 하나의 원본 자리(종류, xml_path) — 그림 줄은 그 블록, 내용 표의 칸 줄은 그 표 전체, 그 밖은 None(화면은 섹션 자리로 충분하다).
    frame_tables면(has_frame_tables) 바깥 표의 칸 줄은 틀의 글이라 None이고, 칸 안의 표만 표 줄이다."""
    if block is None:
        return None
    if kind == KIND_FIGURE:
        return (LINE_PLACE_FIGURE, block.xml_path) if block.xml_path else None
    table = None if block.table_id is None else tables.get(block.table_id)
    if table is None or not table.xml_path or (frame_tables and table.parent_id is None):
        return None
    return LINE_PLACE_TABLE, table.xml_path


def build_node_places(
    nodes: Sequence[PlaceNode], lines: Iterable[PlaceLine], blocks: Iterable[PlaceBlock], output_lang: str
) -> dict[int, list[str]]:
    """마디 id → 칠할 블록 자리(문서 차례, 머리 블록이 있으면 맨 앞). 자리가 하나도 없는 마디는 빠진다. nodes는 나무 차례다."""
    children: dict[int | None, list[PlaceNode]] = {}
    for node in nodes:
        children.setdefault(node.parent_id, []).append(node)
    lines_by_node: dict[int, list[PlaceLine]] = {}
    line_seqs: set[int] = set()
    for line in lines:
        lines_by_node.setdefault(line.node_id, []).append(line)
        line_seqs.add(line.block_seq)
    ordered = sorted(blocks, key=lambda block: block.seq)
    by_seq = {block.seq: block for block in ordered}
    position = {block.seq: index for index, block in enumerate(ordered)}
    by_id = {node.id: node for node in nodes}
    other_lang = _OTHER_LANG[output_lang]

    def get_children(node: PlaceNode) -> list[PlaceNode]:
        return children.get(node.id, [])

    def get_lines(node: PlaceNode) -> list[PlaceLine]:
        return lines_by_node.get(node.id, [])

    def find_head(node: PlaceNode, first_seq: int) -> int | None:
        """첫 줄 블록 바로 앞(같은 부분, 줄이 된 블록을 만나기 전)에서 마디 제목이 든 블록."""
        titles = _fold_titles(node.titles)
        at = position.get(first_seq)
        if node.level == LEVEL_PART or not titles or at is None:
            return None
        part = ordered[at].part
        for index in range(at - 1, max(at - 1 - HEAD_LOOKBACK, -1), -1):
            block = ordered[index]
            if block.part != part or block.seq in line_seqs:  # 앞 마디의 줄 — 머리는 그 사이에만 있다
                return None
            text = fold_blanks(block.text)
            if any(title in text for title in titles):
                return block.seq
        return None

    # 제 글(그 마디와 섹션이 아닌 아랫마디의 줄)을 언어마다 — 출력 언어 글이 있으면 그 글이 자리이고, 언어마다의 글은 구간의 닻이다
    own_by_lang = {
        lang: {node.id: [line.block_seq for line in build_section_text(node, lang, get_children, get_lines)] for node in nodes}
        for lang in (output_lang, other_lang)
    }
    window_heads = _walk_windows(nodes, own_by_lang[output_lang], ordered, position, line_seqs, output_lang)
    if any(window_heads[node.id] is None and not own_by_lang[output_lang][node.id] for node in nodes):
        # 한쪽 반쪽에만 있는 마디 — 다른 언어 줄로 닻을 잡은 구간에서 다시 찾는다
        other_heads = _walk_windows(nodes, own_by_lang[other_lang], ordered, position, line_seqs, output_lang)
        window_heads = {node_id: head if head is not None else other_heads[node_id] for node_id, head in window_heads.items()}

    places: dict[int, list[str]] = {}
    for node in nodes:
        seqs = list(dict.fromkeys(own_by_lang[output_lang][node.id] or own_by_lang[other_lang][node.id]))
        head = find_head(node, seqs[0]) if seqs else window_heads[node.id]
        if not seqs and head is None:
            first = _find_first_line(list_subtree_nodes(node, get_children), get_lines, output_lang)
            head = None if first is None else find_head(node, first.block_seq)
            seqs = [] if head is not None or first is None else [first.block_seq]
        paths = [by_seq[seq].xml_path for seq in ([head] if head is not None else []) + seqs if seq in by_seq]
        found = list(dict.fromkeys(path for path in paths if path))
        if not found and node.level != LEVEL_PART:
            found = _find_ancestor_place(node, by_id, places)
        if found:
            places[node.id] = found
    return places


def _fold_titles(titles: Iterable[str]) -> list[str]:
    folded = [fold_blanks(title) for title in titles]
    return [title for title in dict.fromkeys(folded) if len(title) >= HEAD_TITLE_MIN_CHARS]


def _read_window_titles(node: PlaceNode, output_lang: str) -> list[str]:
    """구간 찾기 제목 — 출력 언어 제목 먼저, 라벨 없이. lang_titles가 없으면(시험의 짧은 마디) titles 그대로."""
    if not node.lang_titles:
        return _fold_titles(node.titles)
    by_lang = dict(node.lang_titles)
    return _fold_titles([by_lang.get(output_lang, ""), by_lang.get(_OTHER_LANG[output_lang], "")])


def _strip_lead_number(text: str) -> str:
    """글 앞 타자 번호("6.1." "6.1.1")와 뒤따르는 빈 글자를 뗀 글 — 제목과 같은 블록을 찾을 때 쓴다."""
    typed = TYPED_NUMBER_RE.match(text)
    return text[typed.end():].lstrip() if typed is not None else text


def _walk_windows(
    nodes: Sequence[PlaceNode],
    own: Mapping[int, list[int]],
    ordered: Sequence[PlaceBlock],
    position: Mapping[int, int],
    line_seqs: set[int],
    output_lang: str,
) -> dict[int, int | None]:
    """제 글 없는 마디의 머리 블록(seq)을 나무 차례로 걸으며 찾는다 — 닻 = own에 글이 있는 마디. 구간은 커서(앞 닻의 마지막 블록 또는
    앞에서 잡은 머리) 뒤 ~ 다음 닻의 첫 블록 앞. 그 언어의 닻이 하나도 없으면 찾지 않는다(문서 전체를 구간으로 삼지 않는다)."""
    found: dict[int, int | None] = {node.id: None for node in nodes}
    spans = {node_id: sorted(position[seq] for seq in seqs if seq in position) for node_id, seqs in own.items()}
    if not any(spans.values()):
        return found
    next_anchor: dict[int, int] = {}
    upcoming = len(ordered)
    for node in reversed(nodes):
        next_anchor[node.id] = upcoming
        if spans.get(node.id):
            upcoming = spans[node.id][0]
    cursor = -1
    for node in nodes:
        span = spans.get(node.id)
        if span:
            cursor = max(cursor, span[-1])
            continue
        titles = _read_window_titles(node, output_lang)
        if node.level == LEVEL_PART or not titles:
            continue
        candidates = [
            index for index in range(cursor + 1, next_anchor[node.id])
            if ordered[index].part == _HEAD_PART and ordered[index].seq not in line_seqs
            and not (ordered[index].signals or {}).get(_TOC_SIGNAL)
        ]
        texts = {index: fold_blanks(ordered[index].text) for index in candidates}
        # 같은 블록 먼저 — 윗마디 제목이 아랫마디 제목을 품을 때(6.1 "… Solution Preparation and Inspection" ⊃ 6.1.1 "Solution Preparation") 윗마디 머리를 잡지 않게
        hit = next((index for title in titles for index in candidates if title in (texts[index], _strip_lead_number(texts[index]))), None)
        if hit is None:
            hit = next((index for title in titles for index in candidates if title in texts[index]), None)
        if hit is not None:
            found[node.id] = ordered[hit].seq
            cursor = hit
    return found


def _find_ancestor_place(node: PlaceNode, by_id: Mapping[int, PlaceNode], places: Mapping[int, list[str]]) -> list[str]:
    """가장 가까운 윗마디의 첫 자리 — 나무 차례라 윗마디는 이미 셈했다."""
    parent_id = node.parent_id
    while parent_id is not None:
        if places.get(parent_id):
            return places[parent_id][:1]
        parent = by_id.get(parent_id)
        parent_id = parent.parent_id if parent is not None else None
    return []


def read_block_numbers(blocks: Iterable[PlaceBlock]) -> list[tuple[str, str]]:
    """자동 번호가 든 블록의 (자리, 번호) — As-is 줄 번호와 같은 읽기(numbering.read_number_range — 블록 머리의 번호 범위, 뒤에 글이
    있을 때만). 원본 그리개는 자동 번호를 세지 않고 서버가 읽은 이 값을 짝지어진 문단에 보인다(As-is 원본 보기와 같다)."""
    found: list[tuple[str, str]] = []
    for block in sorted(blocks, key=lambda one: one.seq):
        if not block.xml_path or not block.signals:
            continue
        number = read_number_range([(block.seq, 0, len(block.text))], {block.seq: block.signals}, {block.seq: block.text})
        if number is not None and number.source == NUMBER_AUTO:
            found.append((block.xml_path, number.read))
            continue
        # 칸의 첫 문단이 글 없이 자동 번호뿐이다(Chapter 머리 칸 `Chapter 2.`) — 그 번호 글자는 신호에만 있다(추출기 11)
        head_label = next((label for offset, label, *_ in block.signals.get(EMPTY_LABELS_SIGNAL) or () if offset == 0), None)
        if isinstance(head_label, str) and head_label.strip():
            found.append((block.xml_path, head_label.strip()))
    return found


def _find_first_line(
    scope: Sequence[PlaceNode], get_lines: Callable[[PlaceNode], list[PlaceLine]], output_lang: str
) -> PlaceLine | None:
    """마디들의 줄 가운데 문서 차례로 첫 줄 — 출력 언어, 없으면 다른 언어."""
    for lang in (output_lang, _OTHER_LANG[output_lang]):
        found = [line for node in scope for line in get_lines(node) if line.lang == lang]
        if found:
            return min(found, key=lambda line: line.order_index)
    return None


def read_place_titles(titles: Mapping[str, str], label: str) -> tuple[str, ...]:
    """머리 블록을 찾는 글 — 두 언어 제목과 라벨. 제목이 목차에서 온 Chapter는 머리 칸에 라벨(`Chapter 3.`)만 있다."""
    return tuple(text for text in (*(titles.get(lang, "") for lang in OUTPUT_LANGS), label) if text)
