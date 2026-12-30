"""테스트용 최소 DOCX — python-docx 없이 WordprocessingML을 zip에 직접 써서 Word가 여는 파일을 만든다."""

import itertools
import re
import zipfile
from collections.abc import Mapping, Sequence
from io import BytesIO
from xml.sax.saxutils import escape

NAMESPACES = (
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
    'xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" '
    'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" '
    'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" '
    'xmlns:v="urn:schemas-microsoft-com:vml" '
    'xmlns:o="urn:schemas-microsoft-com:office:office"'
)
XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
CT = "application/vnd.openxmlformats-officedocument.wordprocessingml"
# 1×1 투명 PNG — 그림 블록의 image_part가 가리킬 실제 미디어
TINY_PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000b49444154789c6360000200000500017a5eab3f0000000049454e44ae426082"
)
STYLES_XML = (
    f"<w:styles {NAMESPACES}>"
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/>'
    '<w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/>'
    '<w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/></w:style>'
    "</w:styles>"
)
_MEDIA_TYPES = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif"}
# 머리말·꼬리말을 구역에 거는 종류 — Word는 종류마다 하나씩만 받는다
_SECTION_REF_TYPES = ("default", "first", "even")
# 문서 안 그림마다 다른 docPr id — 같은 id가 겹치면 Word가 복구를 묻는다
_drawing_ids = itertools.count(1)


def p(text: str, style: str | None = None) -> str:
    """문단 하나 — 글자는 xml:space="preserve"로 앞뒤 공백까지 그대로 둔다."""
    p_pr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    run = f'<w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r>' if text else ""
    return f"<w:p>{p_pr}{run}</w:p>"


def numbered(text: str, num_id: int, level: int = 0, style: str | None = None) -> str:
    """자동 번호가 걸린 문단 — 번호 글자는 문서에 없고 Word가 목록 정의(numbering)로 그린다."""
    p_style = f'<w:pStyle w:val="{style}"/>' if style else ""
    num_pr = f'<w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{num_id}"/></w:numPr>'
    run = f'<w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r>' if text else ""
    return f"<w:p><w:pPr>{p_style}{num_pr}</w:pPr>{run}</w:p>"


# 변경 추적 표지의 공통 속성 — 합성 작성자 · 고정 시각(id는 요소마다 다르게 준다)
_TRACK_IDS = itertools.count(100)


def _track_attrs() -> str:
    return f'w:id="{next(_TRACK_IDS)}" w:author="SYNTHETIC" w:date="2026-12-01T00:00:00Z"'


def run(text: str, r_pr: str = "") -> str:
    """글자 run 하나 — r_pr는 w:rPr 안에 넣을 XML."""
    props = f"<w:rPr>{r_pr}</w:rPr>" if r_pr else ""
    return f'<w:r>{props}<w:t xml:space="preserve">{escape(text)}</w:t></w:r>'


def inserted(text: str) -> str:
    """변경 추적 삽입 run(w:ins로 감쌈)."""
    return f"<w:ins {_track_attrs()}>{run(text)}</w:ins>"


def deleted(text: str) -> str:
    """변경 추적 지움 run(w:del 안의 w:delText)."""
    return f'<w:del {_track_attrs()}><w:r><w:delText xml:space="preserve">{escape(text)}</w:delText></w:r></w:del>'


def mark(kind: str) -> str:
    """문단 기호 · 행 표지의 변경 추적 요소 — kind는 ins · del · moveFrom · moveTo."""
    return f"<w:{kind} {_track_attrs()}/>"


def tracked_paragraph(content_xml: str, *, mark_kind: str | None = None, num_id: int | None = None) -> str:
    """문단 하나 — mark_kind면 문단 기호가 그 변경 추적이다(w:pPr/w:rPr/w:<kind>), num_id면 자동 번호."""
    num_pr = f'<w:numPr><w:ilvl w:val="0"/><w:numId w:val="{num_id}"/></w:numPr>' if num_id is not None else ""
    r_pr = f"<w:rPr>{mark(mark_kind)}</w:rPr>" if mark_kind else ""
    p_pr = f"<w:pPr>{num_pr}{r_pr}</w:pPr>" if num_pr or r_pr else ""
    return f"<w:p>{p_pr}{content_xml}</w:p>"


def move_range(kind: str, name: str, inner_xml: str) -> str:
    """이동 범위 — kind는 moveFrom · moveTo, 같은 name의 두 범위가 이동 하나다."""
    range_id = next(_TRACK_IDS)
    return (
        f'<w:{kind}RangeStart w:id="{range_id}" w:name="{name}" w:author="SYNTHETIC" w:date="2026-12-01T00:00:00Z"/>'
        f'{inner_xml}<w:{kind}RangeEnd w:id="{range_id}"/>'
    )


def moved_paragraph(kind: str, text: str) -> str:
    """이동 전(moveFrom) · 이동 뒤(moveTo) 문단 — 글과 문단 기호가 모두 그 이동이다."""
    return tracked_paragraph(f"<w:{kind} {_track_attrs()}>{run(text)}</w:{kind}>", mark_kind=kind)


def format_changed(text: str) -> str:
    """서식 바꿈 기록이 붙은 run — 굵게로 바뀌었고 옛 서식(빈 rPr)이 w:rPrChange에 남았다."""
    return run(text, f"<w:b/><w:rPrChange {_track_attrs()}><w:rPr/></w:rPrChange>")


def make_list(abstract_id: int, levels: Sequence[tuple[str, str]], num_ids: Sequence[int], extra: str = "") -> str:
    """목록 정의 하나와 그것을 쓰는 num들 — levels는 수준 0부터 (numFmt, lvlText). extra는 abstractNum에 더 넣을 XML."""
    level_xml = "".join(
        f'<w:lvl w:ilvl="{index}"><w:start w:val="1"/><w:numFmt w:val="{fmt}"/><w:lvlText w:val="{escape(text)}"/></w:lvl>'
        for index, (fmt, text) in enumerate(levels)
    )
    nums = "".join(f'<w:num w:numId="{n}"><w:abstractNumId w:val="{abstract_id}"/></w:num>' for n in num_ids)
    return f'<w:abstractNum w:abstractNumId="{abstract_id}">{extra}{level_xml}</w:abstractNum>{nums}'


def make_style(
    style_id: str,
    name: str,
    *,
    based_on: str | None = None,
    num_id: int | None = None,
    level: int | None = None,
    outline: int | None = None,
    bold: bool = False,
) -> str:
    """문단 스타일 하나 — 번호(numId·ilvl은 따로 줄 수 있다)·개요 수준·굵게를 스타일에 둔다(회사 양식 꼴)."""
    based = f'<w:basedOn w:val="{based_on}"/>' if based_on else ""
    num_pr = ""
    if num_id is not None or level is not None:
        ilvl = f'<w:ilvl w:val="{level}"/>' if level is not None else ""
        num = f'<w:numId w:val="{num_id}"/>' if num_id is not None else ""
        num_pr = f"<w:numPr>{ilvl}{num}</w:numPr>"
    outline_xml = f'<w:outlineLvl w:val="{outline}"/>' if outline is not None else ""
    p_pr = f"<w:pPr>{num_pr}{outline_xml}</w:pPr>" if num_pr or outline_xml else ""
    r_pr = "<w:rPr><w:b/></w:rPr>" if bold else ""
    return (
        f'<w:style w:type="paragraph" w:styleId="{style_id}"><w:name w:val="{escape(name)}"/>{based}{p_pr}{r_pr}'
        "</w:style>"
    )


def make_levels(levels: Sequence[tuple[str, str, str | None, int]]) -> str:
    """목록 수준들 — 수준 0부터 (numFmt, lvlText, 묶인 문단 스타일 id | None, 시작 값)."""
    return "".join(
        f'<w:lvl w:ilvl="{index}"><w:start w:val="{start}"/><w:numFmt w:val="{fmt}"/>'
        + (f'<w:pStyle w:val="{style}"/>' if style else "")
        + f'<w:lvlText w:val="{escape(text)}"/></w:lvl>'
        for index, (fmt, text, style, start) in enumerate(levels)
    )


def make_abstract(abstract_id: int, levels_xml: str, num_ids: Sequence[int]) -> str:
    """make_levels로 만든 수준들을 담은 목록 정의 하나와 그것을 쓰는 num들."""
    nums = "".join(f'<w:num w:numId="{n}"><w:abstractNumId w:val="{abstract_id}"/></w:num>' for n in num_ids)
    return f'<w:abstractNum w:abstractNumId="{abstract_id}">{levels_xml}</w:abstractNum>{nums}'


def tbl(rows: list[list[str]]) -> str:
    """병합 없는 표 — 칸마다 글자 문단 하나, 열 수는 첫 행 기준."""
    grid = "".join('<w:gridCol w:w="2000"/>' for _ in rows[0])
    body = "".join("<w:tr>" + "".join(f"<w:tc>{p(text)}</w:tc>" for text in row) + "</w:tr>" for row in rows)
    return f'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{body}</w:tbl>'


def make_row(cells: list[str], *, header: bool = False, spans: list[int] | None = None) -> str:
    """표 행 하나 — spans는 칸마다 gridSpan, header면 표 머리 행(w:tblHeader). 칸 글이 "<"로 시작하면 XML 그대로 넣는다."""
    row_pr = "<w:trPr><w:tblHeader/></w:trPr>" if header else ""
    spans = spans or [1] * len(cells)
    tcs = "".join(
        "<w:tc>"
        + (f'<w:tcPr><w:gridSpan w:val="{span}"/></w:tcPr>' if span > 1 else "")
        + (text if text.startswith("<") else p(text))
        + "</w:tc>"
        for text, span in zip(cells, spans, strict=True)
    )
    return f"<w:tr>{row_pr}{tcs}</w:tr>"


def make_grid_table(n_cols: int, rows_xml: str, widths: Sequence[int] | None = None) -> str:
    """격자 열 수를 정한 표 — widths는 열 폭(twip, 없으면 모두 2000)."""
    grid = "".join(f'<w:gridCol w:w="{width}"/>' for width in (widths or [2000] * n_cols))
    return f"<w:tbl><w:tblGrid>{grid}</w:tblGrid>{rows_xml}</w:tbl>"


# 띠 표(표형 옛 SOP의 절 제목 표) 열 폭 0.9 / 0.4 / 8.0 cm(twip, 1 cm = 567)와 칸 음영 — 장은 번호 칸 1F497D · 제목 칸 EAF1DD, 절은 회색
BAND_WIDTHS = (510, 227, 4536)
BAND_CHAPTER_FILLS = ("1F497D", "EAF1DD", "EAF1DD")
BAND_SECTION_FILLS = ("D9D9D9", "D9D9D9", "D9D9D9")


def make_band_table(number: str, title: str, *, middle: str = "") -> str:
    """합성 띠 표 하나 — 1행 3칸(번호 칸 | 좁은 빈 칸 | 제목 칸). 번호에 점이 있으면 절 음영, 없으면 장 음영.
    middle에 글을 넣으면 띠 표 꼴이 아니다(애매한 표)."""
    fills = BAND_SECTION_FILLS if "." in number.rstrip(".") else BAND_CHAPTER_FILLS
    cells = "".join(
        f'<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="{fill}"/></w:tcPr>{p(text)}</w:tc>'
        for text, fill in zip((number, middle, title), fills, strict=True)
    )
    return make_grid_table(3, f"<w:tr>{cells}</w:tr>", BAND_WIDTHS)


def get_media_rel_id(name: str) -> str:
    """build_docx(media=…)가 미디어마다 붙이는 관계 id."""
    return "rIdMedia_" + name.replace(".", "_")


def make_drawing_run(media_name: str, *, cx: int = 914400, cy: int = 914400, anchor: bool = False) -> str:
    """media_name 그림을 담은 그림 run — 문단 안에 넣어 쓴다. 크기는 EMU(기본 1인치), anchor면 떠 있는 그림(wp:anchor)."""
    n = next(_drawing_ids)
    holder = (
        '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" '
        'locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'
        '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
        '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
        if anchor
        else '<wp:inline distT="0" distB="0" distL="0" distR="0">'
    )
    wrap = "<wp:wrapNone/>" if anchor else ""
    return (
        f'<w:r><w:drawing>{holder}<wp:extent cx="{cx}" cy="{cy}"/>{wrap}<wp:docPr id="{n}" name="Picture {n}"/>'
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{n}" name="{escape(media_name)}"/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip r:embed="{get_media_rel_id(media_name)}"/><a:stretch><a:fillRect/></a:stretch>'
        f'</pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>'
        f"</a:graphicData></a:graphic></{'wp:anchor' if anchor else 'wp:inline'}></w:drawing></w:r>"
    )


def make_vml_picture_run(media_name: str, style: str) -> str:
    """옛 VML 그림 run(w:pict/v:shape) — style은 v:shape의 style 글("width:28.35pt;height:28.35pt")."""
    return (
        f'<w:r><w:pict><v:shape id="_x0000_i{next(_drawing_ids)}" type="#_x0000_t75" style="{escape(style)}">'
        f'<v:imagedata r:id="{get_media_rel_id(media_name)}" o:title=""/></v:shape></w:pict></w:r>'
    )


def make_textbox_run(content_xml: str) -> str:
    """Word가 저장하는 모양의 텍스트 상자 run — Choice(DrawingML)와 Fallback(VML)이 같은 글을 두 번 담는다."""
    n = next(_drawing_ids)
    return (
        '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>'
        '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" '
        'locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'
        '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
        '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
        f'<wp:extent cx="1828800" cy="457200"/><wp:wrapNone/><wp:docPr id="{n}" name="Text Box {n}"/>'
        '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
        '<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/>'
        '<a:ext cx="1828800" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
        f"<wps:txbx><w:txbxContent>{content_xml}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>"
        "</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>"
        '<mc:Fallback><w:pict><v:shape type="#_x0000_t202" style="width:144pt;height:36pt">'
        f"<v:textbox><w:txbxContent>{content_xml}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback>"
        "</mc:AlternateContent></w:r>"
    )


# 합성 업무흐름도 도형(EMU) — (모양, x, y, 폭, 높이, 글). 위에서 아래로 시작 → 확인 → 판단 → 알림 → 결과
FLOW_SHAPES = (
    ("roundRect", 1143000, 0, 1828800, 457200, "공정 시작"),
    ("flowChartProcess", 1143000, 685800, 1828800, 457200, "7.1.1 장비 상태 확인"),
    ("flowChartDecision", 1143000, 1371600, 1828800, 685800, "이상 있음?"),
    ("rect", 1143000, 2286000, 1828800, 457200, "담당 부서에 알림"),
    ("roundRect", 1143000, 2971800, 1828800, 457200, "공정 결과"),
)
# 연결선 — (x, y, 폭, 높이): 도형 사이 세로선 넷, 끝에 화살촉
FLOW_CONNECTORS = (
    (2057400, 457200, 0, 228600), (2057400, 1143000, 0, 228600),
    (2057400, 2057400, 0, 228600), (2057400, 2743200, 0, 228600),
)
FLOW_SIZE = (4114800, 3429000)  # 캔버스 크기(EMU) — 4.5 × 3.75 인치


def make_flow_shape_xml(geom: str, box: tuple[int, int, int, int], text: str = "", *, connector: bool = False) -> str:
    """wps:wsp 도형 하나 — 연결선이면 wps:cNvCnPr와 끝 화살촉, 글이 있으면 글상자."""
    x, y, cx, cy = box
    head = "<wps:cNvCnPr/>" if connector else "<wps:cNvSpPr/>"
    line = '<a:ln w="12700"><a:tailEnd type="triangle"/></a:ln>' if connector else '<a:ln w="9525"/>'
    body = f"<wps:txbx><w:txbxContent>{p(text)}</w:txbxContent></wps:txbx>" if text else ""
    return (
        f'<wps:wsp>{head}<wps:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
        f'<a:prstGeom prst="{geom}"><a:avLst/></a:prstGeom>{line}</wps:spPr>{body}<wps:bodyPr/></wps:wsp>'
    )


def make_flow_shapes_xml() -> str:
    """합성 흐름도의 도형 다섯과 연결선 넷."""
    shapes = "".join(make_flow_shape_xml(geom, (x, y, cx, cy), text) for geom, x, y, cx, cy, text in FLOW_SHAPES)
    lines = "".join(make_flow_shape_xml("straightConnector1", box, connector=True) for box in FLOW_CONNECTORS)
    return shapes + lines


def make_canvas_run(shapes_xml: str | None = None, *, wrapped: bool = False, grouped: bool = False) -> str:
    """도형 캔버스(wpc) 흐름도 run. wrapped는 Word처럼 mc:AlternateContent(Choice = 도형, Fallback = VML)로 감싸고,
    grouped는 캔버스 대신 도형 묶음(wpg:wgp, 자식 좌표가 절반 크기라 chExt로 두 배로 맞춘다)으로 낸다."""
    n = next(_drawing_ids)
    width, height = FLOW_SIZE
    shapes = make_flow_shapes_xml() if shapes_xml is None else shapes_xml
    if grouped:
        uri = "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"
        root = (
            f'<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{width}" cy="{height}"/>'
            f'<a:chOff x="0" y="0"/><a:chExt cx="{width * 2}" cy="{height * 2}"/></a:xfrm></wpg:grpSpPr>'
            f"{_double_boxes(shapes)}</wpg:wgp>"
        )
    else:
        uri = "http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"
        root = f"<wpc:wpc><wpc:bg/><wpc:whole/>{shapes}</wpc:wpc>"
    drawing = (
        f'<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{width}" cy="{height}"/>'
        f'<wp:docPr id="{n}" name="Canvas {n}"/><a:graphic><a:graphicData uri="{uri}">{root}'
        "</a:graphicData></a:graphic></wp:inline></w:drawing>"
    )
    if not wrapped:
        return f"<w:r>{drawing}</w:r>"
    return (
        f'<w:r><mc:AlternateContent><mc:Choice Requires="wpc">{drawing}</mc:Choice>'
        '<mc:Fallback><w:pict><v:group style="width:324pt;height:270pt">'
        f"<v:shape><v:textbox><w:txbxContent>{p('공정 시작')}</w:txbxContent></v:textbox></v:shape>"
        "</v:group></w:pict></mc:Fallback></mc:AlternateContent></w:r>"
    )


def _double_boxes(shapes_xml: str) -> str:
    """묶음 변형 — 자식 좌표계가 두 배라 도형 좌표·크기도 두 배로 적는다(읽으면 원래 자리로 돌아와야 한다)."""
    return re.sub(r'(x|y|cx|cy)="(\d+)"', lambda m: f'{m.group(1)}="{int(m.group(2)) * 2}"', shapes_xml)


def build_docx(
    body_xml: str,
    *,
    headers: Sequence[str] = (),
    footers: Sequence[str] = (),
    footnotes: Sequence[str] = (),
    endnotes: Sequence[str] = (),
    media: Mapping[str, bytes] = {},
    alt_chunks: Sequence[str] = (),
    numbering: str = "",
    styles: str | None = None,
) -> bytes:
    """최소 DOCX 바이트 — 머리말·꼬리말은 구역에 걸고, 미디어 관계 id는 get_media_rel_id, altChunk는 rIdAltChunk{n}.

    numbering은 w:numbering 안에 넣을 XML(abstractNum·num)이다 — 주면 번호 부분(word/numbering.xml)을 만든다.
    styles는 w:styles 안에 넣을 XML(make_style들)이다 — 주면 기본 스타일(STYLES_XML) 대신 쓴다.
    """
    styles_xml = STYLES_XML if styles is None else f"<w:styles {NAMESPACES}>{styles}</w:styles>"
    files: dict[str, bytes] = {"word/styles.xml": (XML_DECL + styles_xml).encode()}
    overrides = {"/word/document.xml": f"{CT}.document.main+xml", "/word/styles.xml": f"{CT}.styles+xml"}
    defaults = {"rels": "application/vnd.openxmlformats-package.relationships+xml", "xml": "application/xml"}
    rels = [("rIdStyles", f"{REL}/styles", "styles.xml")]
    section_refs = []
    for kind, root, contents in (("header", "w:hdr", headers), ("footer", "w:ftr", footers)):
        for n, content in enumerate(contents, start=1):
            files[f"word/{kind}{n}.xml"] = f"{XML_DECL}<{root} {NAMESPACES}>{content}</{root}>".encode()
            overrides[f"/word/{kind}{n}.xml"] = f"{CT}.{kind}+xml"
            rels.append((f"rId{kind.title()}{n}", f"{REL}/{kind}", f"{kind}{n}.xml"))
        section_refs += [
            f'<w:{kind}Reference w:type="{ref_type}" r:id="rId{kind.title()}{n}"/>'
            for n, ref_type in enumerate(_SECTION_REF_TYPES[: len(contents)], start=1)
        ]
    if numbering:
        files["word/numbering.xml"] = f"{XML_DECL}<w:numbering {NAMESPACES}>{numbering}</w:numbering>".encode()
        overrides["/word/numbering.xml"] = f"{CT}.numbering+xml"
        rels.append(("rIdNumbering", f"{REL}/numbering", "numbering.xml"))
    for kind, contents in (("footnote", footnotes), ("endnote", endnotes)):
        if contents:
            files[f"word/{kind}s.xml"] = _build_notes(kind, contents).encode()
            overrides[f"/word/{kind}s.xml"] = f"{CT}.{kind}s+xml"
            rels.append((f"rId{kind.title()}s", f"{REL}/{kind}s", f"{kind}s.xml"))
    for name, content in media.items():
        files[f"word/media/{name}"] = content
        extension = name.rsplit(".", 1)[-1].lower()
        defaults[extension] = _MEDIA_TYPES.get(extension, "application/octet-stream")
        rels.append((get_media_rel_id(name), f"{REL}/image", f"media/{name}"))
    for n, html in enumerate(alt_chunks, start=1):
        files[f"word/afchunk{n}.htm"] = html.encode()
        defaults["htm"] = "text/html"
        rels.append((f"rIdAltChunk{n}", f"{REL}/aFChunk", f"afchunk{n}.htm"))
    files["word/document.xml"] = (
        f"{XML_DECL}<w:document {NAMESPACES}><w:body>{body_xml}"
        f"<w:sectPr>{''.join(section_refs)}</w:sectPr></w:body></w:document>"
    ).encode()
    files["word/_rels/document.xml.rels"] = _build_rels(rels).encode()
    files["_rels/.rels"] = _build_rels([("rId1", f"{REL}/officeDocument", "word/document.xml")]).encode()
    content_types = (
        f'{XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        + "".join(f'<Default Extension="{ext}" ContentType="{ctype}"/>' for ext, ctype in defaults.items())
        + "".join(f'<Override PartName="{part}" ContentType="{ctype}"/>' for part, ctype in overrides.items())
        + "</Types>"
    )
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        # 시각을 고정한다 — writestr의 기본은 지금 시각이라, 같은 글도 2초를 넘겨 만들면 다른 파일이 되어 "같은 파일" 시험이 가끔 실패했다
        for name, content in {"[Content_Types].xml": content_types, **files}.items():
            archive.writestr(zipfile.ZipInfo(name), content, compress_type=zipfile.ZIP_DEFLATED)
    return buffer.getvalue()


def _build_notes(kind: str, contents: Sequence[str]) -> str:
    """각주·미주 부분 — Word처럼 구분선 두 개(id -1, 0)를 앞에 두고 실제 주석은 1부터."""
    separators = (
        f'<w:{kind} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:{kind}>'
        f'<w:{kind} w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p>'
        f"</w:{kind}>"
    )
    notes = "".join(f'<w:{kind} w:id="{n}">{content}</w:{kind}>' for n, content in enumerate(contents, start=1))
    return f"{XML_DECL}<w:{kind}s {NAMESPACES}>{separators}{notes}</w:{kind}s>"


def _build_rels(rels: Sequence[tuple[str, str, str]]) -> str:
    items = "".join(f'<Relationship Id="{rid}" Type="{rtype}" Target="{target}"/>' for rid, rtype, target in rels)
    return f'{XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{items}</Relationships>'
