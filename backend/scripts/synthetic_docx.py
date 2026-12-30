"""합성 DOCX 쓰기 부품 — 데모 시드와 시험이 쓰는 지어낸 문서를 python-docx로 만든다(문단 · 표 · 텍스트 상자 · 그림 · 변경 추적 ·
사용자 정의 스타일 · 자동 번호 목록 · XML로 짠 표 · 작은 아이콘 그림).

모든 글은 호출부가 지어낸 것이고 실제 SOP 문장이 아니다. DOCX 핵심 속성 title·subject에 `SYNTHETIC`이 들어가고, 파일 이름은
호출부가 `SYNTHETIC_`로 시작하게 짓는다(FILE_PREFIX). 같은 입력이면 같은 바이트다(zip 항목 시각·문서 속성 시각을 고정한다).
개발 전용이다 — 개발 의존성 python-docx를 쓰므로 운영 이미지에서는 부르지 않는다. XML을 직접 짜는 낮은 수준의 팩토리는 tests/docx_factory.py.
"""

import re
import zipfile
from collections.abc import Sequence
from datetime import UTC, datetime
from io import BytesIO
from xml.sax.saxutils import escape

import docx
from docx.document import Document as DocxDocument
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml.ns import qn
from docx.oxml.parser import OxmlElement, parse_xml
from docx.shared import Cm
from docx.table import Table
from docx.text.paragraph import Paragraph
from PIL import Image, ImageDraw

FILE_PREFIX = "SYNTHETIC_"
FIXED_TIME = datetime(2026, 1, 1, tzinfo=UTC)
FIXED_ZIP_TIME = (2026, 1, 1, 0, 0, 0)
_PAGES_RE = re.compile(rb"<Pages>(\d+)</Pages>")
_CORE_TIME_RE = re.compile(r"(<dcterms:(created|modified)\b[^>]*>)[^<]*(</dcterms:\2>)")


def freeze_zip(data: bytes) -> bytes:
    """zip 항목 시각과 핵심 속성의 만든·고친 시각을 고정해 다시 싼다 — 저장 라이브러리는 지금 시각을 적는다."""
    out = BytesIO()
    with zipfile.ZipFile(BytesIO(data)) as source, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            content = source.read(info)
            if info.filename == "docProps/core.xml":
                fixed = FIXED_TIME.strftime("%Y-%m-%dT%H:%M:%SZ")
                content = _CORE_TIME_RE.sub(rf"\g<1>{fixed}\g<3>", content.decode("utf-8")).encode("utf-8")
            target.writestr(zipfile.ZipInfo(info.filename, date_time=FIXED_ZIP_TIME), content, zipfile.ZIP_DEFLATED)
    return out.getvalue()


def new_docx(code: str, title: str) -> DocxDocument:
    document = docx.Document()
    props = document.core_properties
    props.title = f"SYNTHETIC {code} {title}"
    props.subject = "SYNTHETIC test data, not a real SOP"
    props.keywords = "SYNTHETIC"
    props.author = props.last_modified_by = "SYNTHETIC generator"
    props.created = props.modified = FIXED_TIME
    props.revision = 1
    return document


def save_docx(document: DocxDocument) -> bytes:
    buffer = BytesIO()
    document.save(buffer)
    return freeze_zip(buffer.getvalue())


def start_saved_page(document: DocxDocument, paragraph: Paragraph) -> None:
    """이 문단에서 새 쪽이 시작한다고 적는다 — Word는 저장할 때 쪽 경계(w:lastRenderedPageBreak)와 쪽 수(docProps/app.xml Pages)를 남긴다."""
    paragraph.runs[0]._r.insert_element_before(OxmlElement("w:lastRenderedPageBreak"), "w:t")
    app = next(part for part in document.part.package.iter_parts() if part.partname == "/docProps/app.xml")
    app._blob = _PAGES_RE.sub(lambda found: b"<Pages>%d</Pages>" % (int(found[1]) + 1), app.blob)


def add_paragraphs(document: DocxDocument, *texts: str, style: str | None = None) -> None:
    for text in texts:
        document.add_paragraph(text, style=style)


def add_table(document: DocxDocument, rows: list[list[str]]) -> None:
    """표 하나 — 칸 글의 줄바꿈("\\n")은 칸 안 문단을 나눈다."""
    table = document.add_table(rows=len(rows), cols=len(rows[0]))
    for row_cells, row_texts in zip(table.rows, rows, strict=True):
        for cell, text in zip(row_cells.cells, row_texts, strict=True):
            first, *rest = text.split("\n")
            cell.text = first
            for paragraph in rest:
                cell.add_paragraph(paragraph)


def add_textbox(document: DocxDocument, paragraphs: list[str]) -> None:
    """Word가 저장하는 모양의 텍스트 상자 하나 — Choice(DrawingML)와 Fallback(VML)이 같은 글을 담는다(메인 추출기는 Choice만 읽는다)."""
    content = "".join(f'<w:p><w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>' for text in paragraphs)
    run = (
        '<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
        ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
        ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
        ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
        ' xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
        ' xmlns:v="urn:schemas-microsoft-com:vml">'
        '<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>'
        '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0"'
        ' locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'
        '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
        '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
        '<wp:extent cx="3657600" cy="685800"/><wp:wrapNone/><wp:docPr id="901" name="Text Box 901"/>'
        '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
        '<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/>'
        '<a:ext cx="3657600" cy="685800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
        f"<wps:txbx><w:txbxContent>{content}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>"
        "</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice>"
        '<mc:Fallback><w:pict><v:shape type="#_x0000_t202" style="width:288pt;height:54pt">'
        f"<v:textbox><w:txbxContent>{content}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback>"
        "</mc:AlternateContent></w:r>"
    )
    document.add_paragraph()._p.append(parse_xml(run))


def draw_figure() -> bytes:
    """합성 그림 한 장(PNG) — 글자 없는 도형만 그린다."""
    image = Image.new("RGB", (240, 160), "white")
    draw = ImageDraw.Draw(image)
    draw.ellipse((60, 20, 180, 140), outline="black", width=3)
    for x, y in ((120, 35), (165, 80), (120, 125), (75, 80)):
        draw.ellipse((x - 8, y - 8, x + 8, y + 8), fill="gray")
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


_W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
_TRACK_ATTRS = 'w:author="SYNTHETIC" w:date="2026-01-01T00:00:00Z"'


def add_tracked_paragraph(document: DocxDocument, text: str, *, inserted: str = "", deleted: str = "") -> None:
    """변경 추적이 남은 문단 하나 — text 뒤에 삽입한 글(w:ins)과 지운 글(w:del)을 붙인다. 앱은 모두 수락한 모습으로 읽는다."""
    paragraph = document.add_paragraph(text)
    revision_id = len(document.element.body) * 10  # 문서 안에서 겹치지 않는 변경 id
    if inserted:
        paragraph._p.append(parse_xml(
            f'<w:ins {_W_NS} w:id="{revision_id + 1}" {_TRACK_ATTRS}>'
            f'<w:r><w:t xml:space="preserve">{escape(inserted)}</w:t></w:r></w:ins>'
        ))
    if deleted:
        paragraph._p.append(parse_xml(
            f'<w:del {_W_NS} w:id="{revision_id + 2}" {_TRACK_ATTRS}>'
            f'<w:r><w:delText xml:space="preserve">{escape(deleted)}</w:delText></w:r></w:del>'
        ))


def add_picture(document: DocxDocument, image: bytes, *, width_cm: float, height_cm: float) -> None:
    """그림 문단 하나 — 문서에 적히는 크기(wp:extent)가 width_cm × height_cm이다(아이콘은 1cm 미만)."""
    document.add_picture(BytesIO(image), width=Cm(width_cm), height=Cm(height_cm))


def add_style(document: DocxDocument, name: str) -> str:
    """사용자 정의 문단 스타일 하나(customStyle) — 그 styleId를 돌려준다. 이름은 합성 접두(`SYN_…`)로 짓는다."""
    return document.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH).style_id


def add_number_list(document: DocxDocument, level_texts: Sequence[str]) -> int:
    """자동 번호 목록 하나 — level_texts는 수준 0부터의 번호 꼴("%1." · "%1.%2."). 그 목록의 numId를 돌려준다.
    목록마다 따로 세므로 세트(국문 · 영문)마다 하나씩 만들면 번호가 1부터 다시 시작한다."""
    numbering = document.part.numbering_part.element
    used = [int(element.get(qn("w:abstractNumId"))) for element in numbering.findall(qn("w:abstractNum"))]
    abstract_id = max(used, default=-1) + 1
    levels = "".join(
        f'<w:lvl w:ilvl="{index}"><w:start w:val="1"/><w:numFmt w:val="decimal"/>'
        f'<w:lvlText w:val="{escape(text, {chr(34): "&quot;"})}"/><w:lvlJc w:val="left"/></w:lvl>'
        for index, text in enumerate(level_texts)
    )
    abstract = parse_xml(
        f'<w:abstractNum {_W_NS} w:abstractNumId="{abstract_id}"><w:multiLevelType w:val="multilevel"/>{levels}</w:abstractNum>'
    )
    first_num = numbering.find(qn("w:num"))
    if first_num is not None:
        first_num.addprevious(abstract)  # abstractNum은 num보다 앞에 있어야 한다
    else:
        numbering.append(abstract)
    return numbering.add_num(abstract_id).numId


def set_numbering(paragraph: Paragraph, num_id: int, level: int = 0) -> None:
    """문단에 자동 번호를 건다 — 번호 글자는 문서에 없고 Word(와 앱의 추출기)가 목록 정의로 센다."""
    num_pr = paragraph._p.get_or_add_pPr().get_or_add_numPr()
    num_pr.get_or_add_ilvl().val = level
    num_pr.get_or_add_numId().val = num_id


def append_table_xml(document: DocxDocument, table_xml: str) -> Table:
    """XML로 짠 표(w:tbl, 네임스페이스 선언 없이)를 본문 끝에 붙이고 그 표를 돌려준다 — 합친 칸 · 칸 안 스타일과 번호를 직접 정할 때.
    뒤에 빈 문단을 하나 둔다(이웃한 표가 Word에서 붙지 않게)."""
    element = parse_xml(table_xml.replace("<w:tbl>", f"<w:tbl {_W_NS}>", 1))
    document.element.body._insert_tbl(element)
    document.add_paragraph()
    return Table(element, document)


_ICON_SHAPES = ("caution", "safety", "why")
ICON_SIZE_CM = 0.6  # 아이콘으로 놓을 크기 — 두 변 모두 1cm 미만


def draw_icon(shape: str) -> bytes:
    """합성 아이콘 한 장(PNG 32×32, 글자 없음) — caution(세모) · safety(네모) · why(동그라미). 종류마다 바이트가 달라 MD5가 다르다."""
    if shape not in _ICON_SHAPES:
        raise ValueError(f"shape must be one of {_ICON_SHAPES}: {shape}")
    image = Image.new("RGB", (32, 32), "white")
    draw = ImageDraw.Draw(image)
    if shape == "caution":
        draw.polygon(((16, 3), (29, 28), (3, 28)), outline="black", width=3)
    elif shape == "safety":
        draw.rectangle((4, 4, 27, 27), outline="black", width=3)
    else:
        draw.ellipse((3, 3, 28, 28), outline="black", width=3)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def add_inline_picture(paragraph: Paragraph, image: bytes, *, size_cm: float = ICON_SIZE_CM) -> None:
    """문단 끝에 그림을 놓는다(가로 · 세로 size_cm) — 표 칸 안 문단에도 쓴다."""
    paragraph.add_run().add_picture(BytesIO(image), width=Cm(size_cm), height=Cm(size_cm))
