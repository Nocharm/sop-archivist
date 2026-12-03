"""합성 As-is SOP 셋 — 번호 묶음(N03)을 보이는 데모 문서. 시드가 묶음마다 올린다(N3-R8). 로컬 전용(개발 의존성 python-docx).

모든 글과 번호는 지어낸 것이다(`SOP-QA-0101` · `Plant A` · `Instrument X` 꼴). 언어 배치마다 하나:
- 한/영 연달아: 문단마다 한글 · 영어, 번호 7.1~7.5, 표 하나, 그림 하나, 글 속 아이콘 둘.
- 영어만: 묶음 출력 언어가 ko면 문서 전체가 영어로 대신 보인다(경고 no_output_language_lines).
- 한/영 반쪽: 한글 7.1~7.3 뒤 영어 7.1~7.3 · 7.4, 영어 반쪽 머리에 번호 없는 글 한 줄 — 같은 번호는 한 묶음이고 7.4만 영어다.

파일로 쓰기(배정 화면 스모크가 자기 묶음에 올린다): `python -m scripts.synthetic_asis <폴더>`.
"""

import sys
from io import BytesIO
from pathlib import Path

from docx.document import Document as DocxDocument
from docx.shared import Cm

from scripts import synthetic_docx
from scripts.demo_docs import DemoDocument, write_demo_documents

ICON_CM = 0.5  # 1cm 미만 — 아이콘 크기


def _add_icon_paragraph(document: DocxDocument, before: str, after: str, icon: bytes) -> None:
    """글 가운데 작은 그림이 든 문단 하나 — 앱은 그 그림을 이 줄의 아이콘 토큰으로 싣는다."""
    paragraph = document.add_paragraph(before)
    paragraph.add_run().add_picture(BytesIO(icon), width=Cm(ICON_CM), height=Cm(ICON_CM))
    paragraph.add_run(after)


def build_interleaved_sop() -> bytes:
    document = synthetic_docx.new_docx("SOP-QA-0111", "Centrifuge cleaning")
    figure = synthetic_docx.draw_figure()
    add = synthetic_docx.add_paragraphs
    add(document, "이 절차서는 합성 원심분리기 세척을 정한다.", "This procedure defines the synthetic centrifuge cleaning.")
    add(document, "7.1 준비", "7.1 Preparation", style="Heading 2")
    add(document, "Instrument X의 전원을 끈다.", "Switch off Instrument X.")
    _add_icon_paragraph(document, "세척 전 안전 표시", "를 확인한다.", figure)
    _add_icon_paragraph(document, "Check the safety mark", " before cleaning.", figure)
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
    for written in write_demo_documents(Path(sys.argv[1]), ASIS_DEMO_DOCUMENTS):
        print(written)
