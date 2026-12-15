"""합성 As-is SOP 셋 — 번호 묶음(N03)을 보이는 데모 문서. 시드가 묶음마다 올린다(N3-R8). 로컬 전용(개발 의존성 python-docx).

모든 글과 번호는 지어낸 것이다(`SOP-QA-0101` · `Plant A` · `Instrument X` 꼴). 언어 배치마다 하나:
- 한/영 연달아: 문단마다 한글 · 영어, 번호 7.1~7.5, 표 하나, 그림 하나, 글 속 아이콘 둘(Key Symbol Safety와 같은 그림).
- 영어만: 묶음 출력 언어가 ko면 문서 전체가 영어로 대신 보인다(경고 no_output_language_lines).
- 한/영 반쪽: 한글 7.1~7.3 뒤 영어 7.1~7.3 · 7.4, 영어 반쪽 머리에 번호 없는 글 한 줄 — 같은 번호는 한 묶음이고 7.4만 영어다.

섹션 추천(N08)을 보이는 넷째 문서 `RECOMMEND_DEMO_DOCUMENT`(저울 점검, 한/영 연달아 7.1~7.5)는 합성 To-be WI-QA-0201
(scripts/synthetic_tobe.py)의 단계 글을 옮겨 적은 옛 SOP 꼴이다 — 7.1~7.4는 1.1 · 1.2 · 2.1 · Chapter 3과 글이 거의 같고, 7.5는 글이
애매하다(앞 묶음이 간 곳이 1순위를 가른다). 시드는 올리지 않고 추천 시험과 배정 화면 스모크가 제 묶음에 올린다.

As-is 손질(N16)을 보이는 다섯째 문서 `EDIT_DEMO_DOCUMENT`는 자동 묶기가 틀리는 꼴 셋을 한 문서에 담았다(영어만): 표지 표의 버전 칸
`15.0`(뒤의 `1`이 ⚠), 사양표의 값 칸 `7.2 kg`(뒤의 `6.2`가 ⚠), 글머리표 줄 다섯(묶음 `4` 하나). 이것도 시드는 올리지 않고 손질 시험과
배정 화면 스모크가 제 묶음에 올린다. 문단 파서(v3)는 15.0 · 7.2 kg을 번호로 읽지 않아 이 문서에는 ⚠가 없다.

번호 튐 ⚠를 보이는 여섯째 문서 `JUMP_DEMO_DOCUMENT`(영어만)는 번호 차례가 정말로 튄다 — 2.2 다음 1.4, 3 다음 2.5가 ⚠다. 배정 화면
스모크(Number jumps)가 제 묶음에 올린다.

표형 옛 SOP를 보이는 일곱째 문서 `STEP_TABLE_DEMO_DOCUMENT`(영어만)는 단계(7.2.1 · 7.2.2)를 큰 표의 행으로 쓴다 — 문단을 넘는 뼈대 표라
상자가 없고, 그 안의 제목 카드 · 값 표와 앞의 Process | Flow 표만 상자다. 7.2.1 · 7.2.2의 그림은 칸 안 캡션 "Figure. …"를 가진다(제품 명세 §2.3
"보이는 상자 = 빠지는 단위"). 상자 시험과 배정 화면 스모크가 제 묶음에 올린다.

파일로 쓰기(배정 화면 스모크가 자기 묶음에 올린다): `python -m scripts.synthetic_asis <폴더>`.
"""

import sys
from io import BytesIO
from pathlib import Path

from docx.document import Document as DocxDocument
from docx.shared import Cm
from docx.table import _Cell

from scripts import synthetic_docx
from scripts.demo_docs import DemoDocument, write_demo_documents

ICON_CM = 0.5  # 1cm 미만 — 아이콘 크기


def _add_icon_paragraph(document: DocxDocument, before: str, after: str, icon: bytes) -> None:
    """글 가운데 작은 그림이 든 문단 하나 — 앱은 그 그림을 이 줄의 아이콘 토큰으로 싣는다."""
    paragraph = document.add_paragraph(before)
    paragraph.add_run().add_picture(BytesIO(icon), width=Cm(ICON_CM), height=Cm(ICON_CM))
    paragraph.add_run(after)


def _add_cell_picture(cell: _Cell, image: bytes) -> None:
    """칸 끝에 그림만 든 문단 하나(아이콘이 아닌 크기)."""
    cell.add_paragraph().add_run().add_picture(BytesIO(image), width=Cm(5), height=Cm(3))


def build_interleaved_sop() -> bytes:
    document = synthetic_docx.new_docx("SOP-QA-0111", "Centrifuge cleaning")
    figure = synthetic_docx.draw_figure()
    add = synthetic_docx.add_paragraphs
    add(document, "이 절차서는 합성 원심분리기 세척을 정한다.", "This procedure defines the synthetic centrifuge cleaning.")
    add(document, "7.1 준비", "7.1 Preparation", style="Heading 2")
    add(document, "Instrument X의 전원을 끈다.", "Switch off Instrument X.")
    safety = synthetic_docx.draw_icon("safety")  # 합성 WI 템플릿 Key Symbol의 Safety와 같은 그림 — 사전에 Safety가 있으면 이름이 붙는다(N6-AC2)
    _add_icon_paragraph(document, "세척 전 안전 표시", "를 확인한다.", safety)
    _add_icon_paragraph(document, "Check the safety mark", " before cleaning.", safety)
    add(document, "7.2 분해", "7.2 Disassembly", style="Heading 2")
    add(document, "7.2.1 로터를 분리한다.", "7.2.1 Remove the rotor.", "로터를 받침대에 둔다.", "Put the rotor on the stand.")
    add(document, "7.3 세척", "7.3 Cleaning", style="Heading 2")
    synthetic_docx.add_table(document, [
        ["부위 Part", "세척제 Agent", "시간 Time"],
        ["로터 Rotor", "중성 세제 Neutral detergent", "10 min"],
        ["챔버 Chamber", "정제수 Purified water", "5 min"],
    ])
    synthetic_docx.add_picture(document, figure, width_cm=5, height_cm=3)
    add(document, "그림 1 합성 원심분리기", "Figure 1 Synthetic centrifuge", style="Caption")
    add(document, "7.4 조립", "7.4 Assembly", style="Heading 2")
    add(document, "7.4.1 로터를 다시 끼운다.", "7.4.1 Fit the rotor again.")
    add(document, "7.5 기록", "7.5 Records", style="Heading 2")
    add(document, "Plant A 세척 기록지에 적는다.", "Write it in the Plant A cleaning log.")
    return synthetic_docx.save_docx(document)


def build_english_sop() -> bytes:
    document = synthetic_docx.new_docx("SOP-QA-0112", "Balance check")
    add = synthetic_docx.add_paragraphs
    add(document, "This procedure defines the daily check of Instrument X.")
    add(document, "7.1 Preparation", style="Heading 2")
    add(document, "7.1.1 Level the balance.", "Wait until the bubble is in the circle.")
    add(document, "7.2 Check", style="Heading 2")
    add(document, "7.2.1 Place the check weight.", "7.2.2 Read the value.", "Record the value in the Plant A log.")
    return synthetic_docx.save_docx(document)


def build_separate_sop() -> bytes:
    document = synthetic_docx.new_docx("SOP-QA-0113", "Filter change")
    add = synthetic_docx.add_paragraphs
    add(document, "이 절차서는 합성 필터 교체를 정한다.")
    add(document, "7.1 준비", style="Heading 2")
    add(document, "새 필터를 준비한다.")
    add(document, "7.2 교체", style="Heading 2")
    add(document, "헌 필터를 빼고 새 필터를 끼운다.")
    synthetic_docx.add_table(document, [["항목", "기준"], ["차압", "최대 0.5 bar"]])
    add(document, "7.3 확인", style="Heading 2")
    add(document, "차압을 확인한다.")
    add(document, "Synthetic filter change procedure")
    add(document, "7.1 Preparation", style="Heading 2")
    add(document, "Prepare a new filter.")
    add(document, "7.2 Replacement", style="Heading 2")
    add(document, "Take out the old filter and fit the new one.")
    synthetic_docx.add_table(document, [["Item", "Limit"], ["Differential pressure", "Max. 0.5 bar"]])
    add(document, "7.3 Check", style="Heading 2")
    add(document, "Check the differential pressure.")
    add(document, "7.4 Disposal", style="Heading 2")
    add(document, "Dispose of the old filter as Plant A waste.")
    return synthetic_docx.save_docx(document)


def build_balance_check_sop() -> bytes:
    document = synthetic_docx.new_docx("SOP-QA-0114", "Balance check")
    add = synthetic_docx.add_paragraphs
    add(document, "이 절차서는 합성 저울의 일일 점검을 정한다.", "This procedure defines the daily check of the synthetic balance.")
    add(document, "7.1 저울 수평 확인", "7.1 Check the balance level", style="Heading 2")
    add(document, "Instrument X의 수평계를 본다.", "Look at the level indicator of Instrument X.")
    add(document, "수평 나사를 돌려 기포를 가운데에 맞춘다.", "Turn the leveling feet until the bubble is centered.")
    add(document, "7.2 영점 맞추기", "7.2 Zero the balance", style="Heading 2")
    add(document, "표시가 안정될 때까지 기다린다.", "Wait until the display is stable.")
    add(document, "영점 단추를 누르고 표시가 0.0000 g인지 확인한다.", "Press the zero key and confirm that the display shows 0.0000 g.")
    add(document, "7.3 시료 무게 재기", "7.3 Weigh the sample", style="Heading 2")
    add(document, "시료 용기를 저울판 가운데에 올린다.", "Place the sample container on the center of the pan.")
    add(document, "표시된 값을 기록지에 적는다.", "Write the displayed value on the record sheet.")
    add(document, "7.4 정리", "7.4 Cleanup", style="Heading 2")
    add(document, "저울판을 마른 천으로 닦고 쓴 천을 지정된 통에 버린다.", "Wipe the pan with a dry wipe and discard it in the designated bin.")
    add(document, "7.5 마치기", "7.5 Finish", style="Heading 2")
    add(document, "관리자에게 알리고 기록을 보관한다.", "Tell the supervisor and keep the record.")
    return synthetic_docx.save_docx(document)


def build_messy_sop() -> bytes:
    """자동 묶기가 틀리는 꼴 — 표지 표의 버전 칸 · 사양표의 값 칸 · 글머리표 줄. 장 제목이 1 하나뿐이라(다음 장 제목이 없다) 표지
    표가 앞부분 잡음으로 가려지지 않는다."""
    document = synthetic_docx.new_docx("SOP-QA-0115", "Spectrometer use")
    add = synthetic_docx.add_paragraphs
    synthetic_docx.add_table(document, [["Document No.", "Version"], ["SOP-QA-0115", "15.0"]])
    add(document, "1. Purpose", style="Heading 1")
    add(document, "This procedure defines the use of Instrument X in Plant A.")
    add(document, "4.1 Responsibilities", style="Heading 2")
    for duty in (
        "The operator prepares Instrument X.", "The operator records the lot.", "The reviewer checks the record.",
        "The reviewer signs the record.", "The manager approves the record.",
    ):
        add(document, duty, style="List Bullet")
    add(document, "6.1 Specification", style="Heading 2")
    add(document, "Instrument X has the values below.")
    synthetic_docx.add_table(document, [["Item", "Specification"], ["Dimensions", "208 x 255 mm"], ["Weight", "7.2 kg"]])
    add(document, "6.2 Overview", style="Heading 2")
    add(document, "Instrument X measures the synthetic sample.")
    return synthetic_docx.save_docx(document)


def build_order_jump_sop() -> bytes:
    """번호 차례가 정말로 튀는 꼴 — 1 · 2 · 2.1 · 2.2 다음에 1.4(2.2보다 작다), 3 다음에 2.5(3보다 작다). 문단 파서는 이 둘을 제목으로 읽고
    번호 튐 ⚠(paragraphs.find_label_breaks)를 단다 — 배정 화면의 Number jumps 칩 · J 걷기 · ⚠ 툴팁 스모크가 쓴다."""
    document = synthetic_docx.new_docx("SOP-QA-0116", "Order check")
    add = synthetic_docx.add_paragraphs
    add(document, "1. Purpose", style="Heading 1")
    add(document, "This procedure defines the synthetic order check.")
    add(document, "2. Procedure", style="Heading 1")
    add(document, "2.1 Preparation", style="Heading 2")
    add(document, "Prepare Instrument X.")
    add(document, "2.2 Measurement", style="Heading 2")
    add(document, "Measure the synthetic sample.")
    add(document, "1.4 Cleaning", style="Heading 2")
    add(document, "Clean Instrument X.")
    add(document, "3. Records", style="Heading 1")
    add(document, "Record the result.")
    add(document, "2.5 Disposal", style="Heading 2")
    add(document, "Discard the used sample.")
    return synthetic_docx.save_docx(document)


def build_kept_title_sop() -> bytes:
    """한/영 번갈아 쓴 SOP인데 몇 섹션 제목만 한국어로 적은 꼴 — 영어 묶음에서 5 절차 · 5.2 점검 · 6 기록은 아래 문단의 영어 때문에 남은
    제목이다(paragraphs.find_kept_titles). 7 폐기는 아래에도 영어가 없어 한국어를 대신 보이는 문단이라 짚지 않는다. 1 목적은 영어 짝이 있다."""
    document = synthetic_docx.new_docx("SOP-QA-0190", "Balance check")
    add = synthetic_docx.add_paragraphs
    add(document, "1 목적", "1 Purpose", style="Heading 1")
    add(document, "이 절차서는 합성 저울 점검을 정한다.", "This procedure defines the synthetic balance check.")
    add(document, "5 절차", style="Heading 1")
    add(document, "5.1 준비", "5.1 Preparation", style="Heading 2")
    add(document, "5.1.1 저울의 수평을 맞춘다.", "5.1.1 Level the balance.")
    add(document, "5.1.2 저울을 30분 예열한다.", "5.1.2 Warm up the balance for 30 minutes.")
    add(document, "5.2 점검", style="Heading 2")
    add(document, "5.2.1 점검 추를 올린다.", "5.2.1 Place the check weight.")
    add(document, "5.2.2 값을 읽는다.", "5.2.2 Read the value.")
    add(document, "6 기록", style="Heading 1")
    add(document, "6.1 Record the value in the log.", "6.1 값을 기록지에 적는다.")
    add(document, "7 폐기", style="Heading 1")
    add(document, "7.1 쓴 장갑은 일반 폐기물로 버린다.")
    return synthetic_docx.save_docx(document)


def build_step_table_sop() -> bytes:
    """표형 옛 SOP의 꼴 — 절 제목은 띠 표(번호 | 빈 칸 | 제목), 단계는 큰 표의 행. 단계 칸 안에 글머리 글 · 캡션 · 그림, 7.2.2에는 값 표도."""
    document = synthetic_docx.new_docx("SOP-QA-0117", "Filter installation")
    figure = synthetic_docx.draw_figure()
    synthetic_docx.add_paragraphs(document, "7. Procedure", style="Heading 1")
    synthetic_docx.add_paragraphs(document, "7.1 Preparation", style="Heading 2")
    synthetic_docx.add_paragraphs(document, "Prepare the synthetic filter.")
    synthetic_docx.add_table(document, [["7.2", "", "Filter installation"]])
    document.add_paragraph()
    flow = document.add_table(rows=1, cols=2)
    flow.cell(0, 0).text = "Process"
    flow.cell(0, 1).text = "Flow"
    _add_cell_picture(flow.cell(0, 1), figure)
    document.add_paragraph()
    steps = document.add_table(rows=4, cols=2)
    card = steps.cell(0, 0).add_table(rows=1, cols=2)
    card.cell(0, 0).text, card.cell(0, 1).text = "Title", "Filter installation card"
    steps.cell(1, 0).text, steps.cell(1, 1).text = "Activity", "Description"
    steps.cell(2, 0).text = "7.2.1 Remove the synthetic spool"
    steps.cell(2, 1).text = "Loosen the clamp and remove the spool."
    steps.cell(2, 1).add_paragraph("Figure. Synthetic spool")
    _add_cell_picture(steps.cell(2, 1), figure)
    steps.cell(3, 0).text = "7.2.2 Fit the synthetic filter"
    steps.cell(3, 1).text = "Fit the filter to the nozzle below."
    values = steps.cell(3, 1).add_table(rows=2, cols=2)
    for row, (tank, volume) in enumerate((("Tank A", "300 L"), ("Tank B", "1500 L"))):
        values.cell(row, 0).text, values.cell(row, 1).text = tank, volume
    steps.cell(3, 1).add_paragraph("Figure. Location of the nozzle")
    _add_cell_picture(steps.cell(3, 1), figure)
    document.add_paragraph()
    synthetic_docx.add_paragraphs(document, "7.3 Records", style="Heading 2")
    synthetic_docx.add_paragraphs(document, "Record the synthetic lot.")
    return synthetic_docx.save_docx(document)


RECOMMEND_DEMO_DOCUMENT = DemoDocument("SYNTHETIC_asis_balance_check.docx", "asis", build_balance_check_sop)
EDIT_DEMO_DOCUMENT = DemoDocument("SYNTHETIC_asis_messy_groups.docx", "asis", build_messy_sop)
JUMP_DEMO_DOCUMENT = DemoDocument("SYNTHETIC_asis_order_jumps.docx", "asis", build_order_jump_sop)
STEP_TABLE_DEMO_DOCUMENT = DemoDocument("SYNTHETIC_asis_step_table.docx", "asis", build_step_table_sop)

# 시드가 묶음마다 이 차례로 올린다(scripts.seed_v2_demo.seed_asis_documents)
ASIS_DEMO_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument("SYNTHETIC_asis_ko_en_interleaved.docx", "asis", build_interleaved_sop),
    DemoDocument("SYNTHETIC_asis_en_only.docx", "asis", build_english_sop),
    DemoDocument("SYNTHETIC_asis_ko_en_separate.docx", "asis", build_separate_sop),
)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: python -m scripts.synthetic_asis <directory>", file=sys.stderr)
        sys.exit(2)
    own = (RECOMMEND_DEMO_DOCUMENT, EDIT_DEMO_DOCUMENT, JUMP_DEMO_DOCUMENT, STEP_TABLE_DEMO_DOCUMENT)  # 시드가 올리지 않는 것
    for written in write_demo_documents(Path(sys.argv[1]), (*ASIS_DEMO_DOCUMENTS, *own)):
        print(written)
