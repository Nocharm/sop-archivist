"""템플릿 사실 읽기(N5-R1) — 추출 자식에서 read_docx 뒤에 같은 바이트를 한 번 더 가볍게 읽어 템플릿 점수의 재료를 낸다(순수 함수).

낸 값은 피클 · JSON이 되는 dict와 튜플이다(문서 행 `template_facts`에 그대로 저장한다). 판정은 하지 않는다 — 항목 판정은
`app.sop.template_rules.check_template` 한 곳이다. 그림 크기 · MD5는 메인 추출이 이미 낸 값(ExtractResult.images · 그림 블록 size 신호)을 쓴다.
"""

import zipfile
from collections.abc import Iterable
from io import BytesIO
from typing import TypedDict
from xml.etree.ElementTree import Element

from app.sop.extract.docx_reader import (
    DOCUMENT_PART,
    SIGNAL_SIZE,
    W_BODY,
    W_NAME,
    W_P,
    W_STYLE,
    W_STYLE_ID,
    W_TBL,
    W_TC,
    W_TR,
    W_VAL,
    _accept_revisions,
    _find_targets,
    _InlineRead,
    _iter_tagged,
    _load_numbering,
    _load_part,
    _load_styles,
    _Numbering,
    _parse_xml,
    _read_entry,
    _read_para_style,
    _Relationship,
    _Style,
    _w,
    _walk_inline,
)
from app.sop.extract.types import DRAWING_IMAGE_PART, ExtractResult

MAX_PARAS = 20_000  # 남기는 문단 수 — 큰 문서의 사실이 문서 행을 끝없이 불리지 않게(N5-R1)
MAX_TEXT_CHARS = 200  # 칸 글 · 문단 글을 자르는 길이 — 항목 판정은 짧은 라벨 · 제목만 본다(문단 글 자르기는 저장 크기 때문)
ICON_MAX_EMU = 360_000  # 아이콘 크기 경계(1cm) — 두 변 모두 이보다 작아야 아이콘이다(업무 상수, 01-evidence §6)
_W_CUSTOM_STYLE = _w("customStyle")
_ON_VALUES = frozenset({"1", "true", "on"})
CELL_JOINER = "\n"  # 칸 안 문단을 잇는 글자 — 칸 글 전체가 줄 글자(`A`)인지 보는 판정이 앞뒤 공백을 떼고 본다


class CellFacts(TypedDict):
    text: str  # 칸 안 문단 글(자동 번호 글자 포함)을 줄바꿈으로 이은 것, 안쪽 표 글도 이어 붙인다. MAX_TEXT_CHARS에서 자른다
    has_num: bool  # 칸 안(안쪽 표 포함) 문단 하나라도 Word 자동 번호가 걸렸다
    styles: list[str]  # 칸 안 문단의 스타일 이름(처음 나온 차례, 한 번씩)


class TemplateFacts(TypedDict):
    styles: list[str]  # styles.xml의 사용자 정의(customStyle="1") 문단 · 글자 스타일 이름
    # 몸통의 모든 문단(표 안 포함) 문서 차례 — [스타일 이름, 앞뒤 공백을 뗀 글(자동 번호 글자 빼고), 자동 번호가 걸렸는지, 표 안인지]
    paras: list[tuple[str, str, bool, bool]]
    tables: list[list[list[CellFacts]]]  # 몸통 바깥 표마다 행 · 칸
    small_images: list[str]  # 두 변 모두 ICON_MAX_EMU 미만인 그림의 MD5(처음 나온 차례, 한 번씩)


def is_icon_size(cx: object, cy: object) -> bool:
    """그림 크기(EMU)가 아이콘인가 — 둘 다 알고 둘 다 1cm 미만. 크기를 모르는 그림은 아이콘이 아니다(N6-R1이 쓰는 판정 한 곳)."""
    return isinstance(cx, int) and isinstance(cy, int) and cx < ICON_MAX_EMU and cy < ICON_MAX_EMU


def read_template_facts(data: bytes, result: ExtractResult) -> TemplateFacts:
    """DOCX 바이트와 그 메인 추출 결과 → 템플릿 사실. read_docx가 이미 받은 파일이라 ZIP 안전 검사는 다시 하지 않는다."""
    with zipfile.ZipFile(BytesIO(data)) as archive:
        document = _load_part(archive, DOCUMENT_PART)
        styles = _load_styles(archive, document.relationships)
        numbering = _load_numbering(archive, document.relationships, styles)
        custom = _read_custom_styles(archive, document.relationships)
    _accept_revisions(document.root)  # 메인 추출과 같은 모습(변경 추적을 수락한 글)으로 읽는다
    reader = _FactReader(styles, numbering)
    body = document.root.find(W_BODY)
    if body is not None:
        reader.read_body(body)
    return TemplateFacts(styles=custom, paras=reader.paras, tables=reader.tables, small_images=list_small_images(result))


def list_small_images(result: ExtractResult) -> list[str]:
    """그림 블록 가운데 아이콘 크기인 것의 그림 MD5 — 도형 그림과 파일 안에 없는 그림은 뺀다(N2-R5의 값)."""
    md5s = {image.part: image.md5 for image in result.images}
    found: dict[str, None] = {}
    for block in result.blocks:
        if block.kind != "figure" or block.image_part in (None, DRAWING_IMAGE_PART) or block.image_part not in md5s:
            continue
        size = block.signals.get(SIGNAL_SIZE)
        if isinstance(size, dict) and is_icon_size(size.get("cx"), size.get("cy")):
            found.setdefault(md5s[block.image_part])
    return list(found)


def _read_custom_styles(archive: zipfile.ZipFile, relationships: Iterable[_Relationship]) -> list[str]:
    """styles.xml에서 customStyle이 켜진 스타일의 이름(없으면 styleId) — 적힌 차례, 한 번씩."""
    names: dict[str, None] = {}
    for name in _find_targets(relationships, "styles")[:1]:
        content = _read_entry(archive, name)
        if content is None:
            continue
        for element in _parse_xml(content).findall(W_STYLE):
            if element.get(_W_CUSTOM_STYLE, "").lower() not in _ON_VALUES:
                continue
            name_element = element.find(W_NAME)
            style_name = (name_element.get(W_VAL, "") if name_element is not None else "") or element.get(W_STYLE_ID, "")
            if style_name.strip():
                names.setdefault(style_name.strip())
    return list(names)


class _CellBuffer:
    """칸 하나를 읽는 동안 모은 것 — 안쪽 표의 문단도 바깥 칸에 이어 붙인다."""

    def __init__(self) -> None:
        self.texts: list[str] = []
        self.has_num = False
        self.styles: dict[str, None] = {}

    def build(self) -> CellFacts:
        text = CELL_JOINER.join(text for text in self.texts if text).strip()
        return CellFacts(text=text[:MAX_TEXT_CHARS], has_num=self.has_num, styles=list(self.styles))


class _FactReader:
    """몸통을 문서 차례로 걷는다 — 자동 번호는 메인 추출과 같은 카운터로 센다(번호 문단마다 한 번)."""

    def __init__(self, styles: dict[str, _Style], numbering: _Numbering) -> None:
        self._styles = styles
        self._numbering = numbering
        self.paras: list[tuple[str, str, bool, bool]] = []
        self.tables: list[list[list[CellFacts]]] = []

    def read_body(self, body: Element) -> None:
        for element, _ in _iter_tagged(body, "", {W_P, W_TBL}):
            if element.tag == W_P:
                self._read_paragraph(element, None)
            else:
                self.tables.append(self._read_table(element, None))

    def _read_table(self, table: Element, outer: _CellBuffer | None) -> list[list[CellFacts]]:
        """표 하나 — 바깥 칸(outer)이 있으면 안쪽 표라 그 칸에 글을 보탠다(행 · 칸 꼴은 바깥 표만 남긴다)."""
        rows: list[list[CellFacts]] = []
        for row, _ in _iter_tagged(table, "", {W_TR}):
            cells: list[CellFacts] = []
            for cell, _ in _iter_tagged(row, "", {W_TC}):
                buffer = outer if outer is not None else _CellBuffer()
                for element, _ in _iter_tagged(cell, "", {W_P, W_TBL}):
                    if element.tag == W_P:
                        self._read_paragraph(element, buffer)
                    else:
                        self._read_table(element, buffer)
                if outer is None:
                    cells.append(buffer.build())
            rows.append(cells)
        return rows

    def _read_paragraph(self, paragraph: Element, cell: _CellBuffer | None) -> None:
        style = _read_para_style(paragraph, self._styles)
        read = _InlineRead(marks=None)
        _walk_inline(paragraph, read)
        text = "".join(read.pieces).strip()
        label = self._numbering.take_label(style.number) if style.number is not None else None
        has_num = style.number is not None
        if len(self.paras) < MAX_PARAS:
            self.paras.append((style.name, text[:MAX_TEXT_CHARS], has_num, cell is not None))
        if cell is None:
            return
        # 칸 글은 보이는 모습 그대로 — 자동 번호 글자(`Chapter 1.` · `1.1.`)가 글 앞에 온다. 글 없이 번호만 든 문단도 번호 글자를 남긴다
        cell.texts.append(f"{label}{text}".strip() if label else text)
        cell.has_num = cell.has_num or has_num
        if style.name:
            cell.styles.setdefault(style.name)
