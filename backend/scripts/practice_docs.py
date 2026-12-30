"""Assign 연습(온보딩 가이드)의 예시 문서 — 시료 보관을 다루는 옛 SOP 하나(As-is)와 새 SOP · WI(To-be). 로컬 전용(개발 의존성 python-docx).

모든 글과 번호는 지어낸 것이다. 문단 하나가 연습의 장면 하나라 글을 고치면 장면이 달라진다 — 고친 뒤 `scripts.dump_practice`로 다시
녹화하고 장면이 아직 맞는지 본다(own 장면의 고를 문단은 추천에 없어야 한다 — 시험이 본다).

괄호 안은 frontend/src/lib/practice/scenes.ts의 장면 id다.

- 5.1 → WI 1.1: 글이 거의 같아 1번 추천이 맞다(suggestion)
- 5.2 → WI 2.2: 종이 기록이 시스템 입력으로 바뀌어 추천의 첫째가 아니다(own · texts)
- 5.3 → WI 2.3 + SOP 4.2: 할 일과 보고가 두 문서로 갈라졌다(two)
- 5.6 → SOP 4.2, 마지막 줄만 WI 2.3: 미리 보낸 문단에서 줄 하나만 다른 곳으로 보낸다(line). 미리 보낸 행의 Justification이
  texts에서 5.2에 고르는 글과 같아 그 글이 두 행에 선다(justification)
- 6.4 · 6.5 → WI 3.4 · 3.5: 글이 글자까지 그대로 옮겨져 Batch의 Same text로 한 번에 보낸다(batch). 그 목록에 5.7이 Similar로 함께 뜬다
- 5.7 → SOP 4.4의 두 줄: 본문이 여섯 줄인 긴 섹션의 넷째 · 다섯째 줄로 갔다 — 첫 추천 카드가 그 두 줄을 근거 줄로 짚고 줄로만 보내기를
  내놓는다(lineSuggestion, 본문이 넉 줄 이상이고 근거 줄이 그 반 이하여야 줄 칸이 선다 — section_rank.can_send_reason_lines)
- 5.4의 표 → WI 2.1: 표 하나만 따로 보낸다(table)
- 6.1의 그림 → SOP 4.3: 단계를 행으로 쓴 표의 칸 안에 있는 그림만 따로 보낸다(figure)
- 5.5: 새 문서에 없다(deleted — Delete, Ctrl+Z, Ctrl+Y)
- 6.2 · "2.5 mL …": 줄이 바뀐 문장의 뒷부분이 숫자로 시작해 문단으로 잘못 열렸다 — 위 문단에 붙인다(cut)
- 6.3 · "시료 버리기": 번호 없는 제목이라 앞 문단에 묻혔다 — 새 문단으로 나눠 WI 3.3에 보낸다(merged, 나눈 문단의 1번 추천이 WI 3.3이어야 한다)
- 2: 미리 숨겨 두어 번호가 1에서 3으로 건너뛴다 — 숨은 줄 보기로 찾아 다시 보이게 하고 SOP 2에 보낸다(hidden, 보인 문단의 1번 추천이 SOP 2여야 한다)
- 6.6의 "참고 1." · "노트 1.": 번호가 없어 6.6에 묻힌 두 줄을 골라 줄마다 새 문단으로 나누고, 둘을 함께 WI 1.4에 보낸다(notes, 구 양식 SOP의
  참고 · 노트 — 사용자 피드백 49번). 6.6의 나머지는 미리 WI 1.3에 보냈다
- WI 2.4: 옛 문서에 없던 내용(added)
"""

from io import BytesIO

from docx.shared import Cm

from scripts import synthetic_docx
from scripts.demo_docs import DemoDocument
from scripts.synthetic_tobe import SopSection, SopSpec, WiChapter, WiSpec, WiStep, build_sop, build_wi

ASIS_FILE = "SYNTHETIC_SOP-QC-1001 시료 보관 v3.0.docx"
TOBE_WI_DOC_NO = "WI-QC-2001"
TOBE_SOP_DOC_NO = "SOP-QC-2001"
TABLE_CAPTION = "표 1. 냉장고별 온도 기준"
MISCUT_LINE = "2.5 mL 보다 적게 남은 시료를 고른다."
BURIED_TITLE = "시료 버리기"
MOVED_LINE = "고칠 때까지 시료는 다른 냉장고에 옮겨 둔다."
# 6.6 안의 참고 · 노트 — 번호로 읽히지 않는 말로 시작해야 6.6에 남는다(scene "notes"가 줄마다 새 문단으로 나눈다)
NOTE_LINES = ("참고 1. 운반 상자는 하루 전에 차게 해 둔다.", "노트 1. 운반하는 동안에는 상자를 열지 않는다.")
# 5.7의 두 줄 — 새 SOP 4.4(본문 여섯 줄)의 넷째 · 다섯째 줄과 낱말이 거의 같다(글자까지 같으면 Batch가 Same text로 먼저 보낸다). 제목까지 센 낱말
# 적중률이 Batch 기본값 80%를 넉넉히 넘어야 Similar로 뜬다 — 제목이나 이 줄을 고치면 dump_practice가 목록을 다시 본다
DOOR_LINES = ("냉장고 문은 한 번에 1분 넘게 열어 두지 않는다.", "문을 닫으면 표시 값이 기준 안으로 돌아왔는지 본다.")
# 6.4 · 6.5의 글 — WI 3.4 · 3.5에 글자까지 그대로 있다(Batch의 Same text)
SAME_TEXTS = ("폐기 작업을 할 때는 장갑과 보안경을 반드시 쓴다.", "작업이 끝나면 비누로 손을 30초 넘게 씻는다.")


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
        "5.6 냉장고 고장",
        "냉장고가 고장 나면 관리자에게 알리고 종이 일탈 기록지에 적는다.",
        MOVED_LINE,
        "5.7 냉장고 문",
        *DOOR_LINES,
        "6. 라벨과 폐기",
        "라벨을 붙이고, 다 쓴 시료를 버린다.",
    )
    steps = document.add_table(rows=2, cols=2)
    steps.cell(0, 0).text, steps.cell(0, 1).text = "할 일", "방법"
    steps.cell(1, 0).text = "6.1 라벨 붙이기"
    steps.cell(1, 1).text = "라벨은 용기 옆면에 붙인다."
    steps.cell(1, 1).add_paragraph("그림. 라벨을 붙이는 자리")
    steps.cell(1, 1).add_paragraph().add_run().add_picture(BytesIO(synthetic_docx.draw_figure()), width=Cm(5), height=Cm(3))
    synthetic_docx.add_paragraphs(
        document,
        "6.2 버릴 시료 고르기",
        "보관 기간이 지났거나",
        MISCUT_LINE,
        "6.3 실험대 닦기",
        "실험대를 소독제로 닦는다.",
        BURIED_TITLE,
        "고른 시료는 폐액 용기에 버린다.",
        "6.4 보호구",
        SAME_TEXTS[0],
        "6.5 손 씻기",
        SAME_TEXTS[1],
        "6.6 시료 운반",
        "시료는 흔들리지 않게 상자에 담아 옮긴다.",
        *NOTE_LINES,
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
                WiStep("라벨 붙이기", "Label the container", "라벨은 용기 옆면에 붙인다.", "Put the label on the side of the container."),
                WiStep("시료 운반", "Carry the sample", "시료는 상자에 담아 흔들리지 않게 옮긴다.", "Carry the sample in a box without shaking it."),
                WiStep("운반 상자", "Carrying box", "운반 상자는 하루 전에 차게 해 두고, 옮기는 동안 열지 않는다.", "Cool the box a day before and keep it closed on the way."),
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
        WiChapter(
            number=3, title_ko="폐기하기", title_en="Discard the sample",
            key_point_ko="다 쓴 시료를 버린다.", key_point_en="Discard used samples.",
            steps=(
                WiStep("버릴 시료 고르기", "Choose", "보관 기간이 지났거나 남은 양이 적은 시료를 고른다.", "Choose expired or nearly empty samples."),
                WiStep("실험대 닦기", "Clean the bench", "실험대를 소독제로 닦는다.", "Wipe the bench with disinfectant."),
                WiStep("시료 버리기", "Discard", "고른 시료는 폐액 용기에 버리고 시스템에 기록한다.", "Discard the samples in the waste container and record it."),
                WiStep("보호구", "Protective gear", SAME_TEXTS[0], "Always wear gloves and safety glasses when discarding."),
                WiStep("손 씻기", "Wash hands", SAME_TEXTS[1], "Wash your hands with soap for over 30 seconds afterwards."),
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
        SopSection(2, "Label criteria", "라벨 기준", ("The label must be readable from the front.",), ("라벨은 앞에서 글자가 보여야 한다.",)),
        SopSection(
            2, "Taking samples out", "시료 반출",
            (
                "Write the sample number in the removal log when taking a sample out.",
                "Start the test within 30 minutes of taking the sample out.",
                "Put the remaining sample back in the refrigerator right after the test.",
                "Do not leave the refrigerator door open for more than 1 minute at a time.",
                "After closing the door, check that the display value is back within the limits.",
                "The supervisor checks the removal log every month.",
            ),
            (
                "시료를 꺼낼 때는 반출 대장에 시료 번호를 적는다.",
                "꺼낸 시료는 30분 안에 시험을 시작한다.",
                "시험이 끝나면 남은 시료를 바로 냉장고에 다시 넣는다.",
                "냉장고 문은 한 번에 1분 넘게 열어 두지 않는다.",
                "문을 닫은 뒤 표시 값이 기준 안으로 돌아왔는지 확인한다.",
                "반출 대장은 달마다 관리자가 확인한다.",
            ),
        ),
    ),
)

PRACTICE_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument(ASIS_FILE, "asis", build_practice_asis),
    DemoDocument("SYNTHETIC_SOP-QC-2001 시료 보관 v1.0.docx", "tobe", lambda: build_sop(PRACTICE_SOP)),
    DemoDocument("SYNTHETIC_WI-QC-2001 시료 보관 작업 v1.0.docx", "tobe", lambda: build_wi(PRACTICE_WI)),
)
