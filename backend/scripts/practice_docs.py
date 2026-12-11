"""Assign 연습(온보딩 가이드)의 예시 문서 — 시료 보관을 다루는 옛 SOP 하나(As-is)와 새 SOP · WI(To-be). 로컬 전용(개발 의존성 python-docx).

모든 글과 번호는 지어낸 것이다. 문단 하나가 연습의 장면 하나라 글을 고치면 장면이 달라진다 — 고친 뒤 `scripts.dump_practice`로 다시
녹화하고 장면이 아직 맞는지 본다(3번 장면의 고를 문단은 1번 추천이 아니어야 한다 — 시험이 본다).

- 5.1 → WI 1.1: 글이 거의 같아 1번 추천이 맞다(장면 2)
- 5.2 → WI 2.2: 종이 기록이 시스템 입력으로 바뀌어 추천의 첫째가 아니다(장면 3 · 7)
- 5.3 → WI 2.3 + SOP 4.2: 할 일과 보고가 두 문서로 갈라졌다(장면 4)
- 5.4의 표 → WI 2.1: 표 하나만 따로 보낸다(장면 5)
- 5.5: 새 문서에 없다(장면 6)
- WI 2.4: 옛 문서에 없던 내용(장면 8)
"""

from scripts import synthetic_docx
from scripts.demo_docs import DemoDocument
from scripts.synthetic_tobe import SopSection, SopSpec, WiChapter, WiSpec, WiStep, build_sop, build_wi

ASIS_FILE = "SYNTHETIC_SOP-QC-1001 시료 보관 v3.0.docx"
TOBE_WI_DOC_NO = "WI-QC-2001"
TOBE_SOP_DOC_NO = "SOP-QC-2001"
TABLE_CAPTION = "표 1. 냉장고별 온도 기준"


def build_practice_asis() -> bytes:
    document = synthetic_docx.new_docx("SOP-QC-1001", "Sample storage")
    synthetic_docx.add_paragraphs(
        document,
        "SOP-QC-1001 시료 보관",
        "1. 목적",
        "이 절차는 시료를 받아 보관하는 방법을 정한다.",
        "2. 범위",
        "이 절차는 품질 시험실에서 받는 모든 시료에 적용한다.",
        "3. 책임",
        "시험자는 시료를 받아 보관하고 기록한다.",
        "4. 준비물",
        "냉장고, 온도계, 시료 라벨을 준비한다.",
        "5. 절차",
        "시료를 받은 날 아래 차례로 한다.",
        "5.1 시료 접수",
        "시료를 받으면 라벨의 시료 번호를 확인한다.",
        "5.2 냉장고 표시 값 확인",
        "하루에 한 번 냉장고 문의 표시 값을 보고 종이 기록지에 적는다.",
        "5.3 온도가 벗어났을 때",
        "시료를 다른 냉장고로 옮기고 관리자에게 알린다.",
        "5.4 온도 기준",
        "시료는 종류에 맞는 온도에서 보관한다.",
        TABLE_CAPTION,
    )
    synthetic_docx.add_table(document, [["시료", "온도"], ["냉장 시료", "영상 2 ~ 8 °C"], ["냉동 시료", "영하 20 °C 이하"]])
    synthetic_docx.add_paragraphs(
        document, "5.5 종이 기록지 보관", "다 쓴 종이 기록지는 철해서 문서함에 3년 동안 둔다.",
    )
    return synthetic_docx.save_docx(document)


PRACTICE_WI = WiSpec(
    doc_no=TOBE_WI_DOC_NO, version="1.0", title_ko="시료 보관 작업", title_en="Sample storage work",
    governing_sop=TOBE_SOP_DOC_NO, building="N/A", has_icons=False,
    chapters=(
        WiChapter(
            number=1, title_ko="시료 받기", title_en="Receive the sample",
            key_point_ko="냉장고, 온도계, 시료 라벨을 준비한다.", key_point_en="Prepare the refrigerator, thermometer and sample labels.",
            steps=(
                WiStep(
                    "시료 접수", "Receive",
                    "시료를 받으면 라벨의 시료 번호를 확인한다.", "Check the sample number on the label.",
                ),
            ),
        ),
        WiChapter(
            number=2, title_ko="보관하기", title_en="Store the sample",
            key_point_ko="시료를 받은 날 아래 차례로 한다.", key_point_en="Follow the steps below on the day of receipt.",
            steps=(
                WiStep(
                    "냉장고 고르기", "Choose the refrigerator",
                    "냉장고 문의 온도 표를 보고 시료 종류에 맞는 냉장고를 고른다.", "Choose the refrigerator for the sample type.",
                ),
                WiStep(
                    "측정값 입력", "Enter the reading",
                    "매일 오전 온도계 값을 시스템에 입력한다.", "Enter the thermometer reading in the system every morning.",
                ),
                WiStep(
                    "시료 옮기기", "Move the sample",
                    "온도가 벗어나면 시료를 다른 냉장고로 옮긴다.", "Move the sample to another refrigerator when out of range.",
                ),
                WiStep(
                    "정전 대비", "Power failure",
                    "정전 경보가 울리면 비상 전원이 켜졌는지 확인한다.", "Confirm that emergency power is on when the alarm sounds.",
                ),
            ),
        ),
    ),
)

PRACTICE_SOP = SopSpec(
    doc_no=TOBE_SOP_DOC_NO, version="1.0", title_ko="시료 보관", title_en="Sample storage",
    sections=(
        SopSection(1, "Purpose", "목적", ("This procedure describes how to store samples.",), ("이 절차는 시료를 받아 보관하는 방법을 정한다.",)),
        SopSection(1, "Scope", "범위", ("This procedure applies to all samples in the laboratory.",), ("이 절차는 품질 시험실에서 받는 모든 시료에 적용한다.",)),
        SopSection(1, "Responsibilities", "책임", ("The analyst stores the sample and records it.",), ("시험자는 시료를 받아 보관하고 기록한다.",)),
        SopSection(1, "Procedures", "절차", ("The detailed steps are in the work instruction.",), ("자세한 단계는 작업 지침서를 따른다.",)),
        SopSection(2, "Storage criteria", "보관 기준", ("Store each sample at the temperature for its type.",), ("시료는 종류에 맞는 온도에서 보관한다.",)),
        SopSection(2, "Deviation report", "이상 보고", ("Report to the supervisor and open a deviation.",), ("온도가 벗어나면 관리자에게 알리고 일탈을 등록한다.",)),
    ),
)

PRACTICE_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument(ASIS_FILE, "asis", build_practice_asis),
    DemoDocument("SYNTHETIC_SOP-QC-2001 시료 보관 v1.0.docx", "tobe", lambda: build_sop(PRACTICE_SOP)),
    DemoDocument("SYNTHETIC_WI-QC-2001 시료 보관 작업 v1.0.docx", "tobe", lambda: build_wi(PRACTICE_WI)),
)
