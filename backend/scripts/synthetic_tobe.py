"""합성 To-be 문서 — 공식 WI · SOP 템플릿의 구조를 코드로 다시 만든 DOCX. 로컬 전용(개발 의존성 python-docx).

구조만 템플릿을 따른다: WI는 변경 요약 표 · 문서 정보 표 · 목차 표 · 국문 세트 · 영문 세트(세트마다 Process Flow · Instruction ·
Chapter 표들 · Appendix) · 관계 문서 표, SOP는 변경 요약 표 · 두 목차 · 영문 세트 다음 국문 세트(9개 절 · 범위 표 · 정의/책임 표 ·
Appendix). 글과 번호는 모두 지어낸 것이고(`SOP-QA-0101` · `WI-QA-0201` · `Plant A` · `Instrument X` 꼴) 회사 이름 · 꼬리말 표시 ·
템플릿의 안내 문구는 넣지 않는다. 스타일 이름은 합성 접두 `SYN_`를 쓴다. 같은 입력이면 같은 바이트다.

시드와 시험이 쓰는 두 문서는 `build_tobe_wi` · `build_tobe_sop`이고, 규모를 정해 만드는 길은 명세(`WiSpec` · `SopSpec`)를 지어
`build_wi` · `build_sop`에 넘긴다(scripts/synthetic_worst_tobe.py).
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from xml.sax.saxutils import escape

from docx.document import Document as DocxDocument
from docx.table import Table

from scripts import synthetic_docx

TOBE_WI_FILE_NAME = f"{synthetic_docx.FILE_PREFIX}tobe_WI-QA-0201.docx"
TOBE_SOP_FILE_NAME = f"{synthetic_docx.FILE_PREFIX}tobe_SOP-QA-0101.docx"
LANGS = ("ko", "en")
_TAIL = {"ko": "Kor", "en": "Eng"}
_LANGUAGE_NAME = {"ko": "국문", "en": "English"}
STEP_STYLE = {lang: f"SYN_Process Step [{tail}]" for lang, tail in _TAIL.items()}
APPENDIX_TITLE_STYLE = {lang: f"SYN_Appendix title_{tail}" for lang, tail in _TAIL.items()}
APPENDIX_BODY_STYLE = {lang: f"SYN_Appendix 1_{tail}" for lang, tail in _TAIL.items()}
CONTENTS_STYLE = "SYN_Text contents"
TOC_STYLES = ("toc 1", "toc 2")
SOP_HEADING_LEVELS = 3


def get_heading_style(level: int, lang: str) -> str:
    """SOP 절 제목 스타일 이름 — `SYN_Text 1_Eng` 꼴(수준 1~3, 언어 꼬리)."""
    return f"SYN_Text {level}_{_TAIL[lang]}"


# --- 문서 명세 ---


@dataclass(frozen=True)
class WiLine:
    """Chapter 표의 줄 행 하나 — 첫 칸의 줄 글자(`A` · `A-1`)와 내용 칸."""

    label: str
    ko: str
    en: str


@dataclass(frozen=True)
class WiStep:
    """단계(n.m) 하나 — 자동 번호 칸의 이름, 그 아래 설명 행, 줄 행들."""

    name_ko: str
    name_en: str
    note_ko: str
    note_en: str
    lines: tuple[WiLine, ...] = ()
    blank_number_ko: bool = False  # 국문 단계 칸 첫머리에 글 없는 자동 번호 문단(실제 WI 꼴 - 그 칸의 단계가 한쪽에서만 안 열리던 사례)


@dataclass(frozen=True)
class WiChapter:
    """Chapter 표 하나. steps가 비면 단계 없이 lines만 있는 Chapter다. has_head_title이 거짓이면 머리 칸은 `Chapter <n>.`뿐이고
    제목은 목차 표에만 있다. list_note는 Key Point 아래의 번호 목록(한 마디 자동 번호) 행이다."""

    number: int
    title_ko: str
    title_en: str
    key_point_ko: str
    key_point_en: str
    steps: tuple[WiStep, ...] = ()
    lines: tuple[WiLine, ...] = ()
    has_head_title: bool = True
    list_note_ko: str = ""
    list_note_en: str = ""


@dataclass(frozen=True)
class WiSpec:
    doc_no: str
    version: str
    title_ko: str
    title_en: str
    governing_sop: str
    building: str  # 문서 정보 표의 Building 칸 — 공장 값
    chapters: tuple[WiChapter, ...]
    appendix_title_ko: str = "점검표"
    appendix_title_en: str = "Checklist"
    has_icons: bool = True
    unused_styles: tuple[str, ...] = ()  # 정의만 하고 쓰지 않는 사용자 정의 스타일(템플릿의 잡음 스타일 — 합성 템플릿만)
    # 단계 칸 스타일의 언어를 두 세트에 하나로 — None이면 세트마다 제 언어. "ko"면 영문 세트의 단계 칸에도 [Kor] 스타일이 붙는다
    # (국문 표를 복사해 영문 표를 만든 실제 꼴, 세트 언어를 글로 정하는지 보는 자료)
    step_style_lang: str | None = None


@dataclass(frozen=True)
class SopTable:
    """절 아래 표 하나 — 머리 행은 템플릿의 영어 라벨 그대로, 값 행은 언어마다."""

    head: tuple[str, ...]
    rows_en: tuple[tuple[str, ...], ...]
    rows_ko: tuple[tuple[str, ...], ...]


@dataclass(frozen=True)
class SopSection:
    """절 하나 — level 1~3(자동 번호 `6.` · `6.1.` · `6.1.1.`). 국문 세트의 1수준 제목은 템플릿처럼 영어일 수 있다(title_ko에 그대로 준다)."""

    level: int
    title_en: str
    title_ko: str
    body_en: tuple[str, ...] = ()
    body_ko: tuple[str, ...] = ()
    tables: tuple[SopTable, ...] = ()
    has_flow_chart: bool = False
    # 거짓이면 제목 스타일은 그대로 두고 자동 번호만 뺀다 — 번호 서식이 빠져 앞 절의 줄로 읽히는 절(잘못 읽힌 문단을 문단 조작으로 고치는 시연 · showcase 시드)
    is_numbered: bool = True


@dataclass(frozen=True)
class SopSpec:
    doc_no: str
    version: str
    title_ko: str
    title_en: str
    sections: tuple[SopSection, ...]
    appendix_items_en: tuple[str, ...] = ("Check the level bubble.", "Check the calibration label.")
    appendix_items_ko: tuple[str, ...] = ("수평 기포를 확인한다.", "교정 라벨을 확인한다.")
    unused_styles: tuple[str, ...] = ()  # 정의만 하고 쓰지 않는 사용자 정의 스타일(템플릿의 잡음 스타일 — 합성 템플릿만)
    heading_levels: int = SOP_HEADING_LEVELS  # 절 제목 스타일 · 자동 번호의 수준 수 — 4 이상이면 6.1.2.1 꼴의 깊은 절(showcase 시드)


# --- XML 조각 (표는 합친 칸 · 칸 안 스타일과 번호를 직접 정하려고 XML로 짠다) ---


def _p(text: str, *, style_id: str | None = None, num: tuple[int, int] | None = None) -> str:
    """문단 하나 — num은 (numId, 수준)."""
    props = f'<w:pStyle w:val="{escape(style_id)}"/>' if style_id else ""
    if num is not None:
        props += f'<w:numPr><w:ilvl w:val="{num[1]}"/><w:numId w:val="{num[0]}"/></w:numPr>'
    run = f'<w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r>' if text else ""
    return f"<w:p>{f'<w:pPr>{props}</w:pPr>' if props else ''}{run}</w:p>"


def _tc(content: str, *, span: int = 1, merge: str | None = None) -> str:
    """칸 하나 — content가 `<`로 시작하면 문단 XML 그대로, 아니면 글 한 문단. merge는 세로 합치기(restart | continue)."""
    props = f'<w:gridSpan w:val="{span}"/>' if span > 1 else ""
    if merge is not None:
        props += "<w:vMerge/>" if merge == "continue" else '<w:vMerge w:val="restart"/>'
    body = content if content.startswith("<") else _p(content)
    return f"<w:tc>{f'<w:tcPr>{props}</w:tcPr>' if props else ''}{body}</w:tc>"


def _tr(*cells: str) -> str:
    return f"<w:tr>{''.join(cells)}</w:tr>"


def _tbl(n_cols: int, rows: Sequence[str]) -> str:
    grid = "".join(f'<w:gridCol w:w="{9000 // n_cols}"/>' for _ in range(n_cols))
    return (
        '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr>'
        f"<w:tblGrid>{grid}</w:tblGrid>{''.join(rows)}</w:tbl>"
    )


def _add_table(document: DocxDocument, n_cols: int, rows: Sequence[str]) -> Table:
    return synthetic_docx.append_table_xml(document, _tbl(n_cols, rows))


def _add_plain_table(document: DocxDocument, rows: Sequence[Sequence[str]]) -> Table:
    return _add_table(document, len(rows[0]), [_tr(*(_tc(text) for text in row)) for row in rows])


def _add_summary_table(document: DocxDocument, doc_no: str, version: str, title: str) -> None:
    """변경 요약 표(8행) — 문서 번호 · 판은 라벨 칸 바로 아래 칸에 있다(앱이 문서 첫 장에서 읽는 자리)."""
    _add_table(document, 2, [
        _tr(_tc("Summary of Changes for Current Version", span=2)),
        _tr(_tc("Document No."), _tc("Ver.")),
        _tr(_tc(doc_no), _tc(version)),
        _tr(_tc("Record No."), _tc("Title")),
        _tr(_tc("CC-QA-0001"), _tc(title)),
        _tr(_tc("Section No."), _tc("Description of Change")),
        _tr(_tc("ENG"), _tc("KOR")),
        _tr(_tc("New document (synthetic)."), _tc("새 문서(합성).")),
    ])


def _add_styles(document: DocxDocument, names: Sequence[str]) -> dict[str, str]:
    return {name: synthetic_docx.add_style(document, name) for name in names}


# --- WI ---


def build_wi(spec: WiSpec) -> bytes:
    """WI 템플릿 꼴의 문서 — 국문 세트 다음 영문 세트."""
    document = synthetic_docx.new_docx(spec.doc_no, spec.title_en)
    styles = _add_styles(document, [*STEP_STYLE.values(), *APPENDIX_TITLE_STYLE.values(), CONTENTS_STYLE, *spec.unused_styles])
    document.sections[0].header.paragraphs[0].text = "Work Instruction"
    document.add_paragraph(f"{spec.title_ko} / {spec.title_en}", style="Title")
    _add_summary_table(document, spec.doc_no, spec.version, spec.title_en)
    _add_doc_info(document, spec)
    _add_wi_contents(document, spec)
    for lang in LANGS:
        before = len(document.paragraphs)
        _add_wi_set(document, spec, lang, styles)
        if lang != LANGS[0]:
            synthetic_docx.start_saved_page(document, next(one for one in document.paragraphs[before:] if one.runs))
    _add_relationships(document, spec)
    return synthetic_docx.save_docx(document)


def _add_doc_info(document: DocxDocument, spec: WiSpec) -> None:
    """문서 정보 — 1행 표 다음 8행 표. Key Symbol 행의 세 칸에 작은 그림(0.6cm)과 그 뜻이 있다."""
    _add_plain_table(document, [["Document Information"]])
    symbols = (("caution", ": Quality/Process Precautions"), ("safety", ": Safety"), ("why", ": Why"))
    table = _add_table(document, 4, [
        _tr(_tc("Governing SOP"), _tc(spec.governing_sop, span=3)),
        _tr(_tc("Applicability", merge="restart"), _tc("Site"), _tc("Site 1", span=2)),
        _tr(_tc("", merge="continue"), _tc("Building"), _tc(spec.building, span=2)),
        _tr(_tc("", merge="continue"), _tc("Functional Unit"), _tc("QA Laboratory", span=2)),
        _tr(_tc("", merge="continue"), _tc("Product"), _tc("N/A", span=2)),
        _tr(_tc("Performer"), _tc("QA operator", span=3)),
        _tr(_tc("Process Description"), _tc(f"{spec.title_ko} / {spec.title_en}", span=3)),
        _tr(_tc("Key Symbol"), *(_tc("" if spec.has_icons else text) for _, text in symbols)),
    ])
    if spec.has_icons:
        for column, (shape, text) in enumerate(symbols, start=1):
            paragraph = table.cell(7, column).paragraphs[0]
            synthetic_docx.add_inline_picture(paragraph, synthetic_docx.draw_icon(shape))
            paragraph.add_run(text)


def _add_wi_contents(document: DocxDocument, spec: WiSpec) -> None:
    """목차 — 1행 표 다음 Language | Chapter | Description 표. Language 칸은 그 언어의 행들에 세로로 합친다."""
    _add_plain_table(document, [["Table of Contents"]])
    rows = [_tr(_tc("Language"), _tc("Chapter"), _tc("Description"))]
    for lang in LANGS:
        entries = [("N/A", "공정 흐름" if lang == "ko" else "Process flow")]
        entries += [(str(chapter.number), chapter.title_ko if lang == "ko" else chapter.title_en) for chapter in spec.chapters]
        entries.append(("Appendix 1", spec.appendix_title_ko if lang == "ko" else spec.appendix_title_en))
        for index, (chapter_cell, description) in enumerate(entries):
            language = _tc(_LANGUAGE_NAME[lang], merge="restart") if index == 0 else _tc("", merge="continue")
            rows.append(_tr(language, _tc(chapter_cell), _tc(description)))
    rows.append(_tr(_tc("", span=2), _tc("Document Relationships")))
    _add_table(document, 3, rows)


def _add_wi_set(document: DocxDocument, spec: WiSpec, lang: str, styles: dict[str, str]) -> None:
    """언어 한 세트 — Process Flow(그림) · Instruction · Chapter 표들 · Appendix 1."""
    flow = _add_plain_table(document, [["Process Flow"], [""]])
    synthetic_docx.add_inline_picture(flow.cell(1, 0).paragraphs[0], synthetic_docx.draw_figure(), size_cm=3)
    _add_plain_table(document, [["Instruction"]])
    for chapter in spec.chapters:
        _add_chapter_table(document, chapter, lang, styles, step_style_lang=spec.step_style_lang or lang)
    title = spec.appendix_title_ko if lang == "ko" else spec.appendix_title_en
    document.add_paragraph(f"Appendix 1. {title}", style=APPENDIX_TITLE_STYLE[lang])
    if lang == "ko":
        document.add_paragraph("점검 결과를 아래 표에 적는다.")
        _add_plain_table(document, [["항목", "결과"], ["수평", "적합 / 부적합"]])
    else:
        document.add_paragraph("Write the check result in the table below.")
        _add_plain_table(document, [["Item", "Result"], ["Level", "Pass / Fail"]])


def _add_chapter_table(
    document: DocxDocument, chapter: WiChapter, lang: str, styles: dict[str, str], *, step_style_lang: str
) -> None:
    """Chapter 표 — 머리 행 · Key Point · (번호 목록) · 단계 행(자동 번호 n.m, 스타일 Process Step [Kor|Eng])과 줄 행들."""
    is_ko = lang == "ko"
    contents = styles[CONTENTS_STYLE]
    title = chapter.title_ko if is_ko else chapter.title_en
    head = f"Chapter {chapter.number}. {title}" if chapter.has_head_title else f"Chapter {chapter.number}."
    rows = [
        _tr(_tc(head, span=2)),
        _tr(_tc("Key Point", span=2)),
        _tr(_tc(_p(chapter.key_point_ko if is_ko else chapter.key_point_en, style_id=contents), span=2)),
    ]
    list_note = chapter.list_note_ko if is_ko else chapter.list_note_en
    if list_note:
        list_id = synthetic_docx.add_number_list(document, ["%1."])
        rows.append(_tr(_tc(_p(list_note, style_id=contents, num=(list_id, 0)), span=2)))
    if chapter.steps:
        # 단계 번호는 Word 자동 번호다 — Chapter(와 세트)마다 목록을 따로 두어 `<n>.1.`부터 센다
        step_list = synthetic_docx.add_number_list(document, [f"{chapter.number}.%1."])
        for step in chapter.steps:
            name = step.name_ko if is_ko else step.name_en
            cell = _p(name, style_id=styles[STEP_STYLE[step_style_lang]], num=(step_list, 0))
            if is_ko and step.blank_number_ko:
                cell = _p("", style_id=contents, num=(synthetic_docx.add_number_list(document, ["%1."]), 0)) + cell
            rows.append(_tr(_tc(cell, span=2)))
            rows.append(_tr(_tc(_p(step.note_ko if is_ko else step.note_en, style_id=contents), span=2)))
            rows.extend(_build_line_row(line, is_ko, contents) for line in step.lines)
    rows.extend(_build_line_row(line, is_ko, contents) for line in chapter.lines)
    _add_table(document, 2, rows)


def _build_line_row(line: WiLine, is_ko: bool, contents_style: str) -> str:
    return _tr(_tc(line.label), _tc(_p(line.ko if is_ko else line.en, style_id=contents_style)))


def _add_relationships(document: DocxDocument, spec: WiSpec) -> None:
    """관계 문서 — 1행 표 다음 6행 표."""
    _add_plain_table(document, [["Document Relationships"]])
    _add_table(document, 3, [
        _tr(_tc("Associated Documents", merge="restart"), _tc("Governing SOP"), _tc(spec.governing_sop)),
        _tr(_tc("", merge="continue"), _tc("Form"), _tc("FRM-QA-0001")),
        _tr(_tc("", merge="continue"), _tc("Quality Risk Assessment"), _tc("N/A")),
        _tr(_tc("", merge="continue"), _tc("Other Associated Documents"), _tc("N/A")),
        _tr(_tc("Reference Documents"), _tc("N/A", span=2)),
        _tr(_tc("Attachments"), _tc("N/A", span=2)),
    ])


# --- SOP ---


def build_sop(spec: SopSpec) -> bytes:
    """SOP 템플릿 꼴의 문서 — 두 목차 뒤에 영문 세트, 그다음 국문 세트. 절 번호는 세트마다 따로 세는 Word 자동 번호다."""
    document = synthetic_docx.new_docx(spec.doc_no, spec.title_en)
    heading_styles = [get_heading_style(level, lang) for lang in LANGS for level in range(1, spec.heading_levels + 1)]
    names = [
        *heading_styles, *APPENDIX_TITLE_STYLE.values(), *APPENDIX_BODY_STYLE.values(), CONTENTS_STYLE, *TOC_STYLES,
        *spec.unused_styles,
    ]
    _add_styles(document, names)
    document.sections[0].header.paragraphs[0].text = "Standard Operating Procedure"
    document.add_paragraph(f"{spec.title_en} / {spec.title_ko}", style="Title")
    _add_summary_table(document, spec.doc_no, spec.version, spec.title_en)
    for lang in ("en", "ko"):
        _add_sop_contents(document, spec, lang)
    for lang in ("en", "ko"):
        _add_sop_set(document, spec, lang)
    return synthetic_docx.save_docx(document)


def _number_sections(sections: Sequence[SopSection], levels: int = SOP_HEADING_LEVELS) -> list[str]:
    """절마다 보이는 번호(`6.1.1`) — 목차 줄을 쓰려고 Word와 같은 차례로 센다. 번호를 뺀 절은 세지 않고 빈 글자다(Word와 같다)."""
    counters = [0] * levels
    numbers = []
    for section in sections:
        if not section.is_numbered:
            numbers.append("")
            continue
        counters[section.level - 1] += 1
        counters[section.level:] = [0] * (levels - section.level)
        numbers.append(".".join(str(count) for count in counters[: section.level]))
    return numbers


def _add_sop_contents(document: DocxDocument, spec: SopSpec, lang: str) -> None:
    """목차 한 벌 — 1 · 2수준 절을 `toc 1` · `toc 2` 스타일 문단으로(앱은 목차 스타일 문단을 나무에 넣지 않는다)."""
    for number, section in zip(_number_sections(spec.sections, spec.heading_levels), spec.sections, strict=True):
        if number and section.level <= len(TOC_STYLES):
            title = section.title_ko if lang == "ko" else section.title_en
            document.add_paragraph(f"{number} {title}\t{section.level}", style=TOC_STYLES[section.level - 1])


def _add_sop_set(document: DocxDocument, spec: SopSpec, lang: str) -> None:
    is_ko = lang == "ko"
    levels = [".".join(f"%{depth}" for depth in range(1, level + 1)) + "." for level in range(1, spec.heading_levels + 1)]
    heading_list = synthetic_docx.add_number_list(document, levels)
    for section in spec.sections:
        heading = document.add_paragraph(
            section.title_ko if is_ko else section.title_en, style=get_heading_style(section.level, lang)
        )
        if section.is_numbered:
            synthetic_docx.set_numbering(heading, heading_list, section.level - 1)
        if section.has_flow_chart:
            flow = _add_plain_table(document, [["Flow chart"], [""]])
            synthetic_docx.add_inline_picture(flow.cell(1, 0).paragraphs[0], synthetic_docx.draw_figure(), size_cm=3)
        for text in section.body_ko if is_ko else section.body_en:
            document.add_paragraph(text)
        for table in section.tables:
            _add_plain_table(document, [table.head, *(table.rows_ko if is_ko else table.rows_en)])
    document.add_paragraph("Appendix 1.", style=APPENDIX_TITLE_STYLE[lang])
    # 부록 본문은 번호를 1부터 다시 매긴다(템플릿의 Appendix 1~4 스타일) — 절 번호와 섞이지 않는지 보는 자료
    appendix_list = synthetic_docx.add_number_list(document, ["%1."])
    for text in spec.appendix_items_ko if is_ko else spec.appendix_items_en:
        item = document.add_paragraph(text, style=APPENDIX_BODY_STYLE[lang])
        synthetic_docx.set_numbering(item, appendix_list, 0)


# --- 시드와 시험이 쓰는 두 문서 (N4-R10) ---

TOBE_WI_SPEC = WiSpec(
    doc_no="WI-QA-0201",
    version="1.0",
    title_ko="저울 점검",
    title_en="Balance check",
    governing_sop="SOP-QA-0101",
    building="Plant A",
    chapters=(
        WiChapter(
            number=1, title_ko="준비", title_en="Preparation",
            key_point_ko="보호구를 착용하고 저울 주변을 정리한다.",
            key_point_en="Wear protective equipment and clear the area around the balance.",
            steps=(
                WiStep(
                    "저울 수평 확인", "Check the balance level",
                    "Instrument X의 수평계를 본다.", "Look at the level indicator of Instrument X.",
                    (
                        WiLine("A", "수평 나사를 돌려 기포를 가운데에 맞춘다.", "Turn the leveling feet until the bubble is centered."),
                        WiLine("A-1", "기포가 움직이지 않으면 관리자에게 알린다.", "Tell the supervisor if the bubble does not move."),
                        WiLine("B", "바람막이 문을 닫는다.", "Close the draft shield doors."),
                    ),
                ),
                WiStep(
                    "영점 맞추기", "Zero the balance",
                    "표시가 안정될 때까지 기다린다.", "Wait until the display is stable.",
                    (
                        WiLine("A", "영점 단추를 누른다.", "Press the zero key."),
                        WiLine("B", "표시가 0.0000 g인지 확인한다.", "Confirm that the display shows 0.0000 g."),
                    ),
                ),
            ),
        ),
        WiChapter(
            number=2, title_ko="측정", title_en="Measurement",
            key_point_ko="시료는 실온에서 잰다.", key_point_en="Weigh the sample at room temperature.",
            steps=(
                WiStep(
                    "시료 무게 재기", "Weigh the sample",
                    "시료 용기를 저울판 가운데에 올린다.", "Place the sample container on the center of the pan.",
                    (WiLine("A", "표시된 값을 기록지에 적는다.", "Write the displayed value on the record sheet."),),
                ),
            ),
        ),
        # 단계 없이 줄만 있는 Chapter — 머리 칸에 제목이 없어 제목은 목차 표에서 온다. Key Point 아래의 번호 목록은 한 마디
        # 번호라 단계가 아니다(그 행의 자동 번호가 템플릿 점수의 Chapter 표 꼴 항목이 보는 "첫 칸의 번호"이기도 하다)
        WiChapter(
            number=3, title_ko="정리", title_en="Cleanup", has_head_title=False,
            key_point_ko="마른 천만 쓴다.", key_point_en="Use dry wipes only.",
            list_note_ko="저울판에 남은 시료가 없어야 한다.", list_note_en="No sample may remain on the pan.",
            lines=(
                WiLine("A", "저울판을 마른 천으로 닦는다.", "Wipe the pan with a dry wipe."),
                WiLine("B", "쓴 천을 지정된 통에 버린다.", "Discard the used wipe in the designated bin."),
            ),
        ),
    ),
)

_PLANT_ROW = ("Site 1", "Plant A", "QA Laboratory", "N/A")
TOBE_SOP_SPEC = SopSpec(
    doc_no="SOP-QA-0101",
    version="2.0",
    title_ko="저울 사용",
    title_en="Balance use",
    sections=(
        SopSection(1, "Purpose", "Purpose", ("This procedure describes how to weigh a sample on Instrument X.",), ("이 절차는 Instrument X로 시료의 무게를 재는 방법을 정한다.",)),
        SopSection(
            1, "Scope", "Scope",
            ("In Scope: weighing in the Plant A laboratory.", "Out of Scope: moisture analyzers."),
            ("In Scope: Plant A 시험실의 무게 재기.", "Out of Scope: 수분 측정기."),
            (
                SopTable(("Site", "Building", "Functional Unit", "Product"), (_PLANT_ROW,), (_PLANT_ROW,)),
                SopTable(("Manufacturer", "Model Name"), (("Maker X", "Instrument X"),), (("Maker X", "Instrument X"),)),
            ),
        ),
        SopSection(
            1, "Definitions", "Definitions", ("Terms used in this procedure.",), ("이 절차에서 쓰는 용어.",),
            (SopTable(("Term", "Definition"), (("Tare", "Setting the display to zero with a container."),), (("Tare", "용기를 올린 채 표시를 0으로 맞추는 것."),)),),
        ),
        SopSection(
            1, "Responsibilities", "Responsibilities", ("Each role does the following.",), ("역할마다 아래 일을 맡는다.",),
            (SopTable(("Role", "Responsibility"), (("Operator", "Weighs the sample and records the value."),), (("Operator", "시료의 무게를 재고 값을 기록한다."),)),),
        ),
        SopSection(
            1, "General Requirements", "General Requirements", ("The balance must be calibrated.",), ("저울은 교정되어 있어야 한다.",),
            (SopTable(("Category", "Requirement"), (("Environment", "No draft near the balance."),), (("Environment", "저울 근처에 바람이 없어야 한다."),)),),
        ),
        SopSection(1, "Procedures", "Procedures", ("The flow chart shows the whole procedure.",), ("흐름도는 절차 전체를 보인다.",), has_flow_chart=True),
        SopSection(2, "Procedure 1", "절차 1", ("Prepare the balance before weighing.",), ("무게를 재기 전에 저울을 준비한다.",)),
        SopSection(3, "Leveling", "수평 맞추기", ("Center the level bubble.",), ("수평 기포를 가운데에 맞춘다.",)),
        SopSection(2, "Procedure 2", "절차 2", ("Weigh the sample and record the value.",), ("시료의 무게를 재고 값을 기록한다.",)),
        SopSection(1, "Document Relationships", "Document Relationships"),
        SopSection(
            2, "Associated Documents", "Associated Documents",
            ("Form: FRM-QA-0001", "Visual Aid: N/A", "Training Material: N/A", "Quality Risk Assessment: N/A"),
            ("Form: FRM-QA-0001 (기록지)", "Visual Aid: 해당 없음", "Training Material: 해당 없음", "Quality Risk Assessment: 해당 없음"),
        ),
        SopSection(2, "Work Instructions", "Work Instructions", ("WI-QA-0201 Balance check",), ("WI-QA-0201 저울 점검",)),
        SopSection(2, "References", "References", ("Instrument X user guide (synthetic).",), ("Instrument X 사용 안내(합성).",)),
        SopSection(1, "Attachments", "Attachments", ("None.",), ("없음.",)),
        SopSection(1, "Appendices", "Appendices", ("Appendix 1 lists the daily checks.",), ("Appendix 1은 일일 점검 항목이다.",)),
    ),
)


TOBE_WI_B_FILE_NAME = f"{synthetic_docx.FILE_PREFIX}tobe_WI-QA-0202.docx"  # 문서 정보 표의 Building 칸이 Plant B인 둘째 합성 WI(N7-R8)


def build_tobe_wi(building: str | None = None, doc_no: str | None = None) -> bytes:
    """`SYNTHETIC_tobe_WI-QA-0201.docx` — Chapter 1: 1.1(A, A-1, B) · 1.2(A, B), Chapter 2: 2.1(A), Chapter 3: 단계 없이 A · B, Appendix 1.
    building · doc_no를 주면 문서 정보 표의 Building 칸과 번호만 바꾼 같은 구조의 WI다(공장 값 시험 · 시드, N7-R8)."""
    spec = replace(TOBE_WI_SPEC, building=building or TOBE_WI_SPEC.building, doc_no=doc_no or TOBE_WI_SPEC.doc_no)
    return build_wi(spec)


def build_tobe_wi_b() -> bytes:
    """`SYNTHETIC_tobe_WI-QA-0202.docx` — 첫 WI와 같은 구조에 Building 칸이 `Plant B`."""
    return build_tobe_wi(building="Plant B", doc_no="WI-QA-0202")


def build_tobe_sop() -> bytes:
    """`SYNTHETIC_tobe_SOP-QA-0101.docx` — 9개 절, 6.1 · 6.1.1 · 6.2, 7.1~7.3, Appendix 1. 영문 세트 다음 국문 세트."""
    return build_sop(TOBE_SOP_SPEC)


# --- 합성 공식 템플릿 (N5-R9) ---
# 관리 화면 Templates에 올리는 합성 SOP · WI · General 템플릿 — 구조는 01-evidence §4, 글은 자리 표시뿐이다. 템플릿 자기 점검이 100점이어야
# 한다(N5-AC1). 정의만 하고 쓰지 않는 잡음 스타일 둘을 넣어 profile_styles가 쓰는 스타일만 남기는지 본다. Key Symbol 칸에 합성 아이콘 셋(0.6cm)

TEMPLATE_FILE_NAMES = {
    "SOP": f"{synthetic_docx.FILE_PREFIX}template_SOP.docx",
    "WI": f"{synthetic_docx.FILE_PREFIX}template_WI.docx",
    "general": f"{synthetic_docx.FILE_PREFIX}template_General.docx",
}
TEMPLATE_UNUSED_STYLES = ("SYN_Unused note", "SYN_Unused caption")
_STEP_PLACEHOLDER = WiStep(
    "[단계 이름]", "[Step name]", "[단계 설명]", "[Step description]",
    (WiLine("A", "[내용]", "[Content]"), WiLine("A-1", "[세부 내용]", "[Detail]"), WiLine("B", "[내용]", "[Content]")),
)
TEMPLATE_WI_SPEC = WiSpec(
    doc_no="WI-#####", version="0.0", title_ko="[문서 제목]", title_en="[Document Title]", governing_sop="SOP-#####",
    building="[Building]",
    chapters=tuple(
        WiChapter(number=n, title_ko=f"[Chapter {n} 제목]", title_en=f"[Chapter {n} title]", key_point_ko="[핵심]",
                  key_point_en="[Key point]", steps=(_STEP_PLACEHOLDER, replace(_STEP_PLACEHOLDER, lines=())))
        for n in (1, 2)
    ),
    appendix_title_ko="[부록 제목]", appendix_title_en="[Appendix title]", unused_styles=TEMPLATE_UNUSED_STYLES,
)
_PLACEHOLDER_ROW = ("[Site]", "[Building]", "[Functional Unit]", "[Product]")
TEMPLATE_SOP_SPEC = SopSpec(
    doc_no="SOP-#####", version="0.0", title_ko="[문서 제목]", title_en="[Document Title]",
    sections=(
        SopSection(1, "Purpose", "Purpose", ("[Purpose]",), ("[목적]",)),
        SopSection(
            1, "Scope", "Scope", ("In Scope: [text]", "Out of Scope: [text]"), ("In Scope: [내용]", "Out of Scope: [내용]"),
            (
                SopTable(("Site", "Building", "Functional Unit", "Product"), (_PLACEHOLDER_ROW,), (_PLACEHOLDER_ROW,)),
                SopTable(("Manufacturer", "Model Name"), (("[Maker]", "[Model]"),), (("[Maker]", "[Model]"),)),
            ),
        ),
        SopSection(
            1, "Definitions", "Definitions", ("[Definitions]",), ("[정의]",),
            (SopTable(("Term", "Definition"), (("[Term]", "[Definition]"),), (("[용어]", "[정의]"),)),),
        ),
        SopSection(
            1, "Responsibilities", "Responsibilities", ("[Responsibilities]",), ("[책임]",),
            (SopTable(("Role", "Responsibility"), (("[Role]", "[Responsibility]"),), (("[역할]", "[책임]"),)),),
        ),
        SopSection(
            1, "General Requirements", "General Requirements", ("[Requirements]",), ("[요구 사항]",),
            (SopTable(("Category", "Requirement"), (("[Category]", "[Requirement]"),), (("[구분]", "[요구 사항]"),)),),
        ),
        SopSection(1, "Procedures", "Procedures", ("[Flow]",), ("[흐름]",), has_flow_chart=True),
        SopSection(2, "Procedure 1", "Procedure 1", ("[Procedure]",), ("[절차]",)),
        SopSection(1, "Document Relationships", "Document Relationships"),
        SopSection(2, "Associated Documents", "Associated Documents", ("Form: [No.]",), ("Form: [번호]",)),
        SopSection(2, "Work Instructions", "Work Instructions", ("[WI No.]",), ("[WI 번호]",)),
        SopSection(2, "References", "References", ("[Reference]",), ("[참고]",)),
        SopSection(1, "Attachments", "Attachments", ("[Attachment]",), ("[첨부]",)),
        SopSection(1, "Appendices", "Appendices", ("[Appendix]",), ("[부록]",)),
    ),
    appendix_items_en=("[Item]",), appendix_items_ko=("[항목]",), unused_styles=TEMPLATE_UNUSED_STYLES,
)


def build_template_wi() -> bytes:
    """`SYNTHETIC_template_WI.docx` — Chapter 표 둘(단계 · 줄 A · A-1 · B), Key Symbol 아이콘 셋, 잡음 스타일 둘."""
    return build_wi(TEMPLATE_WI_SPEC)


def build_template_sop() -> bytes:
    """`SYNTHETIC_template_SOP.docx` — 9개 절과 범위 · 정의 · 책임 표, 잡음 스타일 둘."""
    return build_sop(TEMPLATE_SOP_SPEC)


def build_template_general() -> bytes:
    """`SYNTHETIC_template_General.docx` — 머리말과 SOP 접두 스타일만 있고 본문이 빈 템플릿(점수 항목 없음)."""
    document = synthetic_docx.new_docx("GENERAL-#####", "[Document Title]")
    _add_styles(document, [get_heading_style(1, "en"), CONTENTS_STYLE])
    document.sections[0].header.paragraphs[0].text = "[Enter Document Type]"
    body = document.element.body
    for paragraph in list(body.iterchildren("{*}p")):
        body.remove(paragraph)
    return synthetic_docx.save_docx(document)


TEMPLATE_BUILDERS = {"SOP": build_template_sop, "WI": build_template_wi, "general": build_template_general}


# --- 합성 옛 꼴 문서 (N5-AC2) — 변경 요약 표 하나와 타자 번호 제목뿐(자동 번호 · 템플릿 스타일 없음) ---

OLD_FORMAT_FILE_NAME = f"{synthetic_docx.FILE_PREFIX}SOP-QA-0104 Old format v3.0.docx"


def build_old_format(doc_no: str = "SOP-QA-0104", *, with_contents_table: bool = False) -> bytes:
    """옛 꼴 문서 — To-be로 올리면 SOP 20점(변경 요약 표만). with_contents_table이면 Language | Chapter 표도 있어 WI 33점이 된다."""
    document = synthetic_docx.new_docx(doc_no, "Old format")
    document.add_paragraph(f"{doc_no} 옛 꼴 문서 / Old format document")
    _add_summary_table(document, doc_no, "3.0", "Old format document")
    if with_contents_table:
        _add_plain_table(document, [["Language", "Chapter", "Description"], ["English", "1", "General"]])
    for number, title, body in (
        ("1.0", "목적 / Objective", "이 문서는 옛 꼴이다. / This document uses the old layout."),
        ("2.0", "적용 / Application", "시험실에 적용한다. / Applies to the laboratory."),
        ("3.0", "방법 / Method", "저울로 무게를 잰다. / Weigh on the balance."),
    ):
        document.add_paragraph(f"{number} {title}")
        document.add_paragraph(body)
    return synthetic_docx.save_docx(document)
