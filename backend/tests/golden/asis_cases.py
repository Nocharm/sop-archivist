"""As-is 줄 골든 사례 — 합성 DOCX(SYNTHETIC) 몸글. v1 대조(N3-T7)와 묶음 시험(N3-T1 · T6 · T8)이 함께 쓴다.

v1 태그(v1-final)의 `tests/docx_factory.py`에도 있는 부품만 쓴다 — 뜨는 스크립트(capture_v1_asis.py)가 이 파일을 v1 코드 옆에서
그대로 불러 v1 출력을 뜬다. G01–G28 몸글은 v1 `tests/split_golden/builder.py`(쪼개기 정답 문서)의 DOCX 사례를 옮긴 것이고,
S로 시작하는 사례는 실사례의 **구조**(표 깊이 · 번호가 놓인 칸 · 세로 병합 · 언어 배치 · 표지 버전 칸 · 사양 값 칸 · 부록 번호
다시 매기기)만 본떠 글을 합성으로 쓴 것이다(N3-T8). 실사례 글 · 문서 번호는 없다.
"""

import itertools
from collections.abc import Callable
from xml.sax.saxutils import escape

from tests.docx_factory import (
    TINY_PNG,
    build_docx,
    get_media_rel_id,
    make_abstract,
    make_band_table,
    make_grid_table,
    make_levels,
    make_list,
    make_row,
    make_style,
    numbered,
    p,
    tbl,
)

STYLES: str = (
    make_style("Heading1", "heading 1", outline=0) + make_style("Heading2", "heading 2", outline=1)
    + make_style("Heading3", "heading 3", outline=2) + make_style("TOC1", "toc 1")
    + make_style("Caption", "caption")
)
ICON_SIZE = 200_000  # EMU — 1cm(360,000) 미만의 작은 그림
FIGURE_SIZE = 914_400  # EMU — 1인치
MEDIA = {"icon1.png": TINY_PNG, "image1.png": TINY_PNG}
_drawing_ids = itertools.count(500)  # 문서 안 그림마다 다른 docPr id


def drawing_run(media: str, size: int) -> str:
    """크기를 정한 인라인 그림 run — v1 docx_factory.make_drawing_run에는 크기 인자가 없어 여기서 짓는다."""
    n = next(_drawing_ids)
    return (
        f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{size}" cy="{size}"/>'
        f'<wp:docPr id="{n}" name="Picture {n}"/>'
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{n}" name="{escape(media)}"/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip r:embed="{get_media_rel_id(media)}"/><a:stretch><a:fillRect/></a:stretch>'
        f'</pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{size}" cy="{size}"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>'
        "</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
    )


def h(text: str, level: int = 1) -> str:
    """제목 스타일 문단."""
    return p(text, f"Heading{level}")


def lines(*parts: str, style: str | None = None) -> str:
    """한 문단 안 Shift+Enter(<w:br/>) 줄."""
    p_pr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    runs = "<w:r><w:br/></w:r>".join(f'<w:r><w:t xml:space="preserve">{escape(part)}</w:t></w:r>' for part in parts)
    return f"<w:p>{p_pr}{runs}</w:p>"


def cell(*paragraphs: str) -> str:
    """칸 안 문단 여럿 — make_row는 "<"로 시작하는 글을 XML 그대로 넣는다."""
    return "".join(text if text.startswith("<") else p(text) for text in paragraphs)


def table(*rows: list[str]) -> str:
    return make_grid_table(len(rows[0]), "".join(make_row(row) for row in rows))


def inline_icon(before: str, after: str, media: str = "icon1.png") -> str:
    """글 가운데 작은 그림이 든 문단 — 그림 블록의 inline.at이 앞 글 블록 안 자리를 가리킨다."""
    return (
        f'<w:p><w:r><w:t xml:space="preserve">{escape(before)}</w:t></w:r>'
        f"{drawing_run(media, ICON_SIZE)}"
        f'<w:r><w:t xml:space="preserve">{escape(after)}</w:t></w:r></w:p>'
    )


def figure(media: str = "image1.png") -> str:
    """그림만 든 문단(큰 그림)."""
    return f"<w:p>{drawing_run(media, FIGURE_SIZE)}</w:p>"


def merged_cell(content: str, *, restart: bool) -> str:
    """세로 병합 칸 — restart면 병합의 첫 칸(글이 있다), 아니면 이어지는 칸(빈 문단)."""
    merge = '<w:vMerge w:val="restart"/>' if restart else "<w:vMerge/>"
    return f"<w:tc><w:tcPr>{merge}</w:tcPr>{content if restart else '<w:p/>'}</w:tc>"


def plain_cell(content: str) -> str:
    return f"<w:tc>{content if content.startswith('<') else p(content)}</w:tc>"


def raw_table(n_cols: int, *rows: str) -> str:
    """행 XML(<w:tr>…</w:tr>)을 그대로 받는 표."""
    return make_grid_table(n_cols, "".join(rows))


# --- v1 쪼개기 정답 문서(G01–G28 중 DOCX) ---

_PROCEDURE = h("5. 절차")
_PURPOSE = "탱크 세척 방법을 정한다."
_SCOPE = "합성 공정에 적용한다."
_FRONT_BODY = (
    p("합성 표준 절차서")
    + table(["문서 번호", "SOP-QA-0101"], ["제목", "합성 세척 절차"])
    + table(["작성", "검토", "승인"], ["2026-01-02", "2026-01-03", "2026-01-04"])
    + h("Summary of Changes") + table(["개정", "내용"], ["1", "1. 처음 만듦"])
    + p("목차") + p("1. 목적 ........ 3", "TOC1") + p("2. 범위 ........ 3", "TOC1")
    + h("1. 목적") + p(_PURPOSE) + h("2. 범위") + p(_SCOPE)
)
_HALVES_BODY = (
    p("합성 표준 절차서") + table(["승인", "홍보팀"])
    + p("1. 목적 ........ 3", "TOC1") + p("2. 범위 ........ 3", "TOC1")
    + h("1. 목적") + p(_PURPOSE) + h("2. 범위") + p(_SCOPE)
    + p("첨부 1 기록지") + table(["항목", "값"], ["온도", "측정"])
    + p("Synthetic Standard Procedure") + table(["Approved", "Synthetic team"])
    + p("1. Purpose ........ 3", "TOC1") + p("2. Scope ........ 3", "TOC1")
    + h("1. Purpose") + p("This procedure defines how to clean the tank.")
    + h("2. Scope") + p("It applies to the synthetic process.")
)
_HISTORY_BODY = (
    h("1. 목적") + p(_PURPOSE)
    + h("9. Document Change History") + p("개정 내용을 적는다.") + table(["Rev", "Change"], ["01", "New document"])
    + h("10. 첨부") + p("기록지를 붙인다.")
)
V1_SPLIT_CASES: dict[str, str] = {
    "G01": _PROCEDURE + p("5.1 탱크를 비운다. 밸브를 닫는다. 잔량을 기록한다."),
    "G02": _PROCEDURE + p("탱크를 비운다. 밸브를 닫는다. Drain the tank completely. Close the outlet valve."),
    "G03": _PROCEDURE + p("탱크를 비운다. Drain the tank completely. 밸브를 닫는다. Close the outlet valve."),
    "G04": _PROCEDURE + lines("탱크를 비우고", "잔량을 확인한다.", "결과를 기록한다."),
    "G05": _PROCEDURE + lines(
        "다음 순서로 준비한다.", "1) 전원을 켠다.", "2) 압력을 확인한다.", "• 장갑을 낀다.", "가. 기록지를 준비한다.",
    ),
    "G06": _PROCEDURE + p("5.1 탱크를 비운다. 밸브를 닫는다.") + p("작업이 끝나면 기록한다. 서명한다."),
    "G07": _PROCEDURE + p("Biosafety Cabinet(BSC-01)의 HEPA filter를 확인한다. SOP-QA-0112에 따라 pH meter를 교정한다."),
    "G08": _PROCEDURE + p("세척액을 준비한다. Buffer A. 탱크에 넣는다.") + p("희석액을 준비한다. Buffer A."),
    "G09": _PROCEDURE + table(
        ["항목", "내용"], ["세척", cell("탱크를 비운다. 물을 채운다.", "밸브를 닫는다.", "결과를 기록한다.")],
    ),
    "G10": _PROCEDURE + table(
        ["항목", "내용"], [cell(lines("온도", "Temperature")), cell(lines("탱크를 비운다.", "Drain it."))],
    ),
    "G11": _PROCEDURE + h(
        "5.1 배출 밸브를 모두 닫는다. 닫힌 것을 확인한다. Close all drain valves. Confirm that they are closed.", 2,
    ),
    "G12": _PROCEDURE + h("5.2 Pre-cleaning", 2) + p("탱크를 비운다."),
    "G13": make_band_table("5", "절차") + p("탱크를 비운다.") + make_band_table("5.1", "준비") + p("밸브를 닫는다."),
    "G14": _FRONT_BODY,
    "G15": _HALVES_BODY,
    "G16": _HISTORY_BODY,
    "G17": p("합성 안내문") + table(["작성", "검토"]) + h("2. 범위") + p(_SCOPE) + h("개정 이력") + p("처음 만들었다."),
    "G19": "".join(p(f"합성 절차 {n}를 시작한다. Start the synthetic step {n} now.") for n in range(1, 5)),
    "G20": (
        h("3. Reference") + lines("SOP-QA-0112 시료 채취 절차", "SOP-QA-0113 세척 절차", "ISO 9001:2015")
        + h("4. 책임") + p("담당자가 확인한다.")
    ),
    "G22": (
        p("합성 안내문") + _PROCEDURE + p(_PURPOSE) + p("1. 전원을 켠다.") + p("2. 압력을 확인한다.")
        + h("6. 개정 이력") + p("처음 만들었다.")
    ),
    "G23": (
        p("합성 표준 절차서") + h("목적") + p(_PURPOSE) + h("범위") + p(_SCOPE)
        + p("Synthetic Standard Procedure") + h("1. Purpose") + p("This procedure defines how to clean the tank.")
        + h("2. Scope") + p("It applies to the synthetic process.")
    ),
    "G24": (
        p("합성 표준 절차서") + p("1.0 목적") + p(_PURPOSE) + p("2.0 절차") + p("1. 전원을 켠다.") + p("2. 압력을 확인한다.")
        + p("3.0 기록") + p("기록한다.")
    ),
    "G25": (
        p("합성 표준 절차서") + p("제1장 목적") + p(_PURPOSE) + p("제2장 절차") + p("1. 전원을 켠다.") + p("2. 압력을 확인한다.")
    ),
    "G26": (
        h("1. 목적") + p(_PURPOSE) + h("2. 개정 이력") + table(["Rev", "Change"], ["01", "New document"])
        + p("3. 절차") + p("3.1 탱크를 비운다.") + p("부록 A 기록지") + table(["항목", "값"])
    ),
    "G27": (
        p("합성 표준 절차서") + table(["승인", "홍보팀"]) + h("1. 목적") + p(_PURPOSE) + h("2. 범위") + p(_SCOPE)
        + h("3. 약어") + p("QA: Quality Assurance") + p("HEPA: High Efficiency Particulate Air")
        + h("1. Purpose") + p("This procedure defines how to clean the tank.") + h("2. Scope")
        + p("It applies to the synthetic process.") + h("3. Abbreviations") + p("See the list above.")
    ),
    "G28": (
        h("1. 목적") + p(_PURPOSE) + h("6. 변경 관리 (변경 이력)") + p("변경은 품질팀이 승인한다.") + table(["변경", "일자"])
        + h("7. 기록") + p("기록한다.")
    ),
}

# --- v1 단위 · 번호 시험의 몸글 ---

_LEVELS = [("decimal", "%1"), ("decimal", "%1.%2"), ("decimal", "%1.%2.%3")]
_NUMBERS_BODY = (
    numbered("합성 절차", 1, 0, "Heading1") + numbered("합성 필터 점검", 1, 1, "Heading2")
    + numbered("합성 필터 확인", 1, 1, "Heading2") + p("합성 확인 내용이다.") + numbered("합성 필터 교체", 1, 1, "Heading2")
    + numbered("합성 필터를 교체한다.", 1, 2) + p("2.1 합성 타자 번호 줄이다.") + numbered("합성 못 읽은 줄이다.", 99)
    + p("합성 보통 문장이다.") + p("3. 합성 타자 제목", "Heading1") + tbl([["7", "", "합성 띠 제목"]])
)
_INTERLEAVED_BODY = (
    p("1. 목적", "Heading1") + p("1. Purpose", "Heading1")
    + p("합성 장비의 전원을 켠다. 합성 기록은 보관한다.") + p("Turn on the synthetic unit. Synthetic records are kept.")
    + tbl([["항목", "Item"], ["합성 값", "Synthetic value"]]) + figure() + p("그림 1 합성 장비", "Caption")
)

# --- 실사례 구조를 본뜬 합성 사례(N3-T8) ---

# 자동 번호 목록 — 수준 0~3은 장 · 절 번호(7. · 7.1. · 7.1.1. · 7.1.1.1., 장은 7부터), 수준 4는 지역 목록 번호 1)
_STEP_LEVELS = make_levels([
    ("decimal", "%1.", None, 7), ("decimal", "%1.%2.", None, 1), ("decimal", "%1.%2.%3.", None, 1),
    ("decimal", "%1.%2.%3.%4.", None, 1), ("decimal", "%5)", None, 1),
])
STEP_NUMBERING = make_abstract(10, _STEP_LEVELS, [10]) + make_list(11, [("bullet", "•")], [11])

# AC1: 7.4 · 7.4.1 · 번호 없는 글 · 7.4.1.1 · 7.4.2 · 칸 둘 · 7.5 (앞에 글 하나)
S_AC1 = (
    p("합성 앞 안내 글이다.")
    + h("7.4 합성 세척 준비", 2) + p("7.4.1 합성 노즐을 점검한다.") + p("점검 결과를 기록지에 적는다.")
    + p("7.4.1.1 합성 노즐 마개를 연다.") + p("7.4.2 합성 밸브를 닫는다.")
    + table(["합성 밸브 A", "합성 밸브 B"]) + h("7.5 합성 마무리", 2)
)
# 한/영 연달아 — 한글 문단은 자동 번호 7.1~7.5, 영어 번역 문단은 번호 없음. 표 하나(칸 안 글머리표), 그림 하나, 글 속 아이콘
# 둘, 자동 번호 7.4.3.2. 아래 지역 목록 1) 2) 3)
S_INTERLEAVED = (
    numbered("절차", 10, 0, "Heading1") + p("Procedure", "Heading1")
    + numbered("합성 장비 세척 절차를 정한다.", 10, 1) + p("This procedure defines the synthetic cleaning.")
    + numbered("준비", 10, 1) + p("Preparation")
    + inline_icon("세척 전 안전 표시", "를 확인한다.") + inline_icon("Check the safety mark", " before cleaning.")
    + numbered("세척", 10, 1) + p("Cleaning")
    + table(
        ["항목 Item", "내용 Description"],
        ["노즐 Nozzle", cell(numbered("합성 노즐을 닦는다.", 11), numbered("Wipe the synthetic nozzle.", 11))],
    )
    + numbered("보호구", 10, 1) + p("Protective equipment")
    + numbered("합성 보호구를 점검한다.", 10, 2) + p("Inspect the synthetic protective equipment.")
    + numbered("합성 보호구 목록", 10, 2) + p("List of the synthetic protective equipment.")
    + numbered("합성 착용 순서", 10, 2) + p("Order of wearing.")
    + numbered("합성 손을 씻는다.", 10, 3) + p("Wash the hands.")
    + numbered("아래 보호구를 준비한다.", 10, 3) + p("Prepare the items below.")
    + numbered("보안경", 10, 4) + p("Safety glasses") + numbered("장갑", 10, 4) + p("Gloves")
    + numbered("안전화", 10, 4) + p("Safety shoes")
    + figure() + p("그림 1 합성 장비", "Caption")
    + numbered("기록", 10, 1) + p("Records")
)
# 한/영 반쪽 — 한글 7.1~7.3 뒤 영어 7.1~7.3 · 7.4, 영어 반쪽 머리에 번호 없는 글 한 줄
S_SEPARATE = (
    p("이 절차서는 합성 장비의 세척을 정한다.") + h("7.1 합성 준비", 2) + p("합성 장비를 준비한다.") + h("7.2 합성 세척", 2) + p("합성 장비를 세척한다.")
    + h("7.3 합성 기록", 2) + p("결과를 기록한다.")
    + p("Synthetic procedure for cleaning")
    + h("7.1 Synthetic preparation", 2) + p("Prepare the synthetic unit.")
    + h("7.2 Synthetic cleaning", 2) + p("Clean the synthetic unit.")
    + h("7.3 Synthetic records", 2) + p("Record the result.")
    + h("7.4 Synthetic review", 2) + p("Review the records.")
)
# 단계 표 한 행 [번호만 든 칸 7.2.1 | 글 칸 | 안쪽 표(그 안에 또 표 — 깊이 3)] — 앞에 띠 표 7.2
_DEPTH3 = table(["합성 깊이3 값", "Synthetic depth three"])
_DEPTH2 = make_grid_table(2, make_row(["합성 안쪽 항목", cell(p("합성 안쪽 값"), _DEPTH3, p(""))]))
S_STEP_TABLE = (
    make_band_table("7", "합성 절차") + make_band_table("7.2", "합성 세척")
    + table(
        ["단계", "내용", "기준"],
        ["7.2.1", "합성 노즐을 세척한다.", cell(p("합성 기준 표"), _DEPTH2, p(""))],
        ["7.2.2", cell(numbered("합성 밸브를 연다.", 11), numbered("합성 압력을 본다.", 11)), "합성 값"],
    )
    + make_band_table("7.3", "합성 기록") + p("합성 기록을 남긴다.")
)
# 한/영 반쪽 표 — [한글 칸 "7.1.1 장비 상태 확인"(세로 병합 2) | 영어 칸 넷], 다음 행은 병합으로 첫 칸이 빈다
S_MERGED = (
    h("7. 합성 절차") + h("7.1 합성 점검", 2)
    + raw_table(
        2,
        f"<w:tr>{plain_cell('단위 업무')}{plain_cell('세부 업무 내용')}</w:tr>",
        "<w:tr>" + merged_cell(p("7.1.1 합성 장비 상태 확인"), restart=True)
        + plain_cell(cell(
            "SOP-QA-0101 Synthetic inspection", "SOP-QA-0102 Synthetic corrosion control",
            "WI-QA-0201 Synthetic logbook", "WI-QA-0202 Synthetic equipment use",
        )) + "</w:tr>",
        "<w:tr>" + merged_cell("", restart=False) + plain_cell("Check the synthetic gauge.") + "</w:tr>",
        "<w:tr>" + plain_cell(p("7.1.2 합성 기록 확인")) + plain_cell("Check the synthetic record.") + "</w:tr>",
    )
    + h("8. 합성 기록") + p("합성 기록을 남긴다.")
    + h("7. Synthetic procedure") + p("Follow the synthetic procedure.")
    + h("8. Synthetic records") + p("Keep the synthetic records.")
)
# 표지 표의 버전 칸 · 사양표의 값 칸 · 부록의 번호 다시 매기기(N16 AC가 쓴다)
S_COVER_SPEC_APPENDIX = (
    table(["Document No.", "Version", "Title"], ["SOP-QA-0101", "3.0", "Synthetic cleaning procedure"])
    + h("1. Purpose") + p("This procedure defines the synthetic cleaning.")
    + h("7. Procedure") + p("7.1 Weigh the synthetic powder.")
    + table(["Item", "Specification"], ["Weight", "7.2 kg"], ["Temperature", "0.1 °C"], ["Absorbance", "0.0004 Abs"])
    + p("7.2 Mix the synthetic powder.")
    + h("Appendix 1. Synthetic checklist") + p("1. Check the synthetic tank.") + p("1.1 Check the synthetic valve.")
    + p("1.2 Check the synthetic gauge.")
)
# 앞부분 · 목차 · 개정 이력이 있는 띠 표 문서
S_BAND_NOISE = (
    p("합성 표준 절차서") + table(["문서 번호", "SOP-QA-0101"], ["판", "2.0"])
    + p("목차") + p("1 목적 ........ 3", "TOC1") + p("7 절차 ........ 4", "TOC1")
    + make_band_table("1", "목적 (Purpose)") + p("이 절차서는 합성 장비 세척을 정한다.")
    + make_band_table("7", "절차 (Procedure)") + make_band_table("7.1", "준비 (Preparation)")
    + table(["항목", "내용"], ["7.1.1 합성 점검", cell(numbered("합성 노즐을 본다.", 11), numbered("합성 밸브를 본다.", 11))])
    + h("개정 이력") + table(["Rev", "Change"], ["1.0", "New document"], ["2.0", "Synthetic update"])
)

S_CASES: dict[str, str] = {
    "S_AC1": S_AC1,
    "S_INTERLEAVED": S_INTERLEAVED,
    "S_SEPARATE": S_SEPARATE,
    "S_STEP_TABLE": S_STEP_TABLE,
    "S_MERGED": S_MERGED,
    "S_COVER_SPEC_APPENDIX": S_COVER_SPEC_APPENDIX,
    "S_BAND_NOISE": S_BAND_NOISE,
}


def _build(body: str, numbering: str = STEP_NUMBERING) -> Callable[[], bytes]:
    return lambda: build_docx(body, styles=STYLES, numbering=numbering, media=MEDIA)


CASES: dict[str, Callable[[], bytes]] = {
    **{key: _build(body) for key, body in V1_SPLIT_CASES.items()},
    "V1_NUMBERS": _build(_NUMBERS_BODY, make_list(0, _LEVELS, [1])),
    "V1_INTERLEAVED": _build(_INTERLEAVED_BODY),
    **{key: _build(body) for key, body in S_CASES.items()},
}
