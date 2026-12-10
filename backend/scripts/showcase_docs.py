"""showcase 시드의 합성 문서 — 배치(Batch) · 찾기 · 트리 깊이 · To-be 구조 바로잡기를 한 묶음에서 시연하는 As-is 다섯 · To-be 넷.
로컬 전용(개발 의존성 python-docx). 시드는 scripts/seed_v2_showcase.py.

모든 글과 번호는 지어낸 것이다(`SOP-QA-1001` · `WI-QA-2101` · `Instrument X` 꼴). 파일 이름은 `SYNTHETIC_`로 시작한다.
As-is 묶음 본문이 To-be 섹션과 글자까지 같게 하려고 두 쪽이 같은 글 상수(단계 `_Step`)를 쓴다 — 바꾸면 Batch 후보 수가 달라진다.

장면(숫자는 시드가 출력하고 tests/test_seed_v2_showcase.py가 본다):
- Batch(한 문단 모델 — 문단 단위, 제목인 대표 줄은 두 쪽 모두 빼고 견준다): 글자까지 같은 문단 5(SOP-QA-1003 4.1 · 4.2 · 6.1.2.1 ·
  6.1.2.1.1 · 6.3.1 → SOP-QA-2001), 애매 0, 한 글자만 달라 후보가 아닌 문단 3(1001 7.5 · 1002 7.4 · 1004 3.3). 아래 문서별 설명의 다른
  "Batch 후보" · "애매"(1001 · 1002 · 1004)는 옛 묶음 단위의 설계로, 문단 단위에서는 후보도 애매도 아니다.
- 찾기: SEARCH_WORDS 셋이 As-is 여러 묶음 · To-be 여러 섹션의 줄에만 있다(머리 · 제목에는 없다). 찾기 Similar(거의 같은 뜻): SIMILAR_ASIS_LINE
  (As-is SOP-QA-1004 3.5)으로 찾으면 To-be SOP-QA-2001 5의 SIMILAR_TOBE_LINE이 Similar로 걸린다(동사만 다르다).
- 트리 깊이: To-be SOP 6.1.2.1.1(다섯 단) · WI Chapter > 단계 > A > A-1, 줄 10개인 단계 1.3 · As-is 7.3, 10줄 섹션 6.2. As-is 묶음은 세 마디
  (6 > 6.1 > 6.1.1)까지다 — 더 깊은 번호 제목(6.1.2.1)은 그 묶음 안 줄이다(settings.sop_group_depth).
- 구조 바로잡기(SOP-QA-2001): 번호 서식이 빠져 6.3.2의 줄로 붙은 "폐기 기록", 본문 문장 "0.5 M …"이 연 섹션 0.5, 6.1.1의 마지막 줄이
  6.1.2 첫 줄로 밀린 경계.
"""

from dataclasses import dataclass

from docx.document import Document as DocxDocument

from scripts import synthetic_docx
from scripts.demo_docs import DemoDocument
from scripts.synthetic_tobe import SopSection, SopSpec, SopTable, WiChapter, WiLine, WiSpec, WiStep, build_sop, build_wi

Pair = tuple[str, str]  # (국문, 영문)
# 줄 글에만 있는 낱말(찾기 시연) — To-be WI에서는 단계 설명 · Key Point 줄에만 둔다(줄 마디 A · B는 제목이 곧 그 줄 글이다)
SEARCH_WORDS = ("진동이나 바람", "건조 캐비닛", "교정 성적서")
# 찾기 Similar 짝(사용자 결정 2026-12-06) — "에탄올 70%로 닦는다"로 찾으면 As-is 줄은 Exact, To-be 줄은 Similar(동사만 다르다)
SIMILAR_ASIS_LINE = "꺼낸 시료 용기는 에탄올 70%로 닦는다."
SIMILAR_TOBE_LINE: Pair = ("시료 용기는 에탄올 70%로 문지른다.", "Rub the sample containers with ethanol 70%.")


@dataclass(frozen=True)
class _Step:
    """WI 단계 하나 — 이름, 설명 행(note), 줄 행들(라벨, 국문, 영문). As-is 묶음 본문은 note와 줄 글을 차례로 잇는다."""

    name: Pair
    note: Pair
    lines: tuple[tuple[str, str, str], ...] = ()

    def build(self) -> WiStep:
        return WiStep(self.name[0], self.name[1], self.note[0], self.note[1], tuple(WiLine(*line) for line in self.lines))

    def list_body(self) -> list[Pair]:
        return [self.note, *((ko, en) for _, ko, en in self.lines)]


def _change(pairs: list[Pair], index: int, old: str, new: str) -> list[Pair]:
    """본문 한 줄의 국문에서 한 글자를 바꾼 사본 — 한 글자만 달라 Batch 후보가 아닌 묶음."""
    ko, en = pairs[index]
    if ko.count(old) != 1 or len(old) != len(new):
        raise ValueError(f"near-miss edit must replace one same-length piece: {old!r} -> {new!r}")
    return [*pairs[:index], (ko.replace(old, new), en), *pairs[index + 1:]]


# --- 단계 글 (To-be WI와 As-is가 함께 쓴다) ---

BAL_WARM = _Step(("저울 예열", "Warm up the balance"),
    ("Instrument X의 전원을 켜고 30분 동안 예열한다.", "Switch on Instrument X and warm it up for 30 minutes."),
    (("A", "예열하는 동안 저울판 위에 아무것도 올리지 않는다.", "Keep the pan empty during warm-up."),))
BAL_PLACE = _Step(("설치 환경 확인", "Check the installation environment"),
    ("저울 주변에 진동이나 바람이 없는지 확인한다.", "Confirm that there is no vibration or draft around the balance."),
    (("A", "에어컨 바람이 저울에 직접 닿지 않게 한다.", "Keep air-conditioner air away from the balance."),
     ("B", "저울대가 흔들리지 않는지 손으로 눌러 본다.", "Press the balance table to check that it does not shake.")))
BAL_LEVEL = _Step(("수평 맞추기", "Level the balance"),
    ("수평계의 기포 위치를 본다.", "Look at the position of the level bubble."),
    (("A", "기포가 원 밖에 있으면 수평 나사를 돌린다.", "Turn the leveling feet if the bubble is outside the circle."),
     ("A-1", "왼쪽 나사를 돌려 기포를 좌우로 옮긴다.", "Turn the left foot to move the bubble sideways."),
     ("A-2", "오른쪽 나사를 돌려 기포를 앞뒤로 옮긴다.", "Turn the right foot to move the bubble back and forth."),
     ("B", "기포가 원 가운데에 오면 나사를 더 돌리지 않는다.", "Stop turning when the bubble is in the center."),
     ("B-1", "나사를 너무 세게 조이지 않는다.", "Do not overtighten the feet."),
     ("C", "수평을 맞춘 뒤 바람막이 문을 모두 닫는다.", "Close all draft shield doors after leveling."),
     ("D", "표시가 안정될 때까지 1분 기다린다.", "Wait one minute until the display is stable."),
     ("E", "수평을 맞춘 시각을 점검 기록에 적는다.", "Write the leveling time in the check record."),
     ("F", "기포가 맞지 않으면 사용 중지 표시를 붙인다.", "Attach an out-of-use sign if the bubble cannot be centered.")))
BAL_ZERO = _Step(("영점 확인", "Check the zero"),
    ("영점 단추를 눌러 표시가 0.0000 g인지 확인한다.", "Press the zero key and confirm that the display shows 0.0000 g."),
    (("A", "영점이 맞지 않으면 단추를 다시 누른다.", "Press the key again if the zero is not reached."),))
BAL_WEIGHT = _Step(("분동 점검", "Check weight test"),
    ("표준 분동 100 g을 저울판 가운데에 올린다.", "Place the 100 g check weight on the center of the pan."),
    (("A", "표시 값이 ±0.0005 g 안인지 확인한다.", "Confirm that the displayed value is within ±0.0005 g."),
     ("B", "분동은 핀셋으로만 집는다.", "Handle the weight with tweezers only.")))
BAL_CALIB = _Step(("교정 상태 확인", "Check the calibration status"),
    ("외부 교정 성적서 사본이 장비 파일에 있는지 본다.", "Check that a copy of the external calibration certificate is in the equipment file."),
    (("A", "교정 라벨의 유효 기간을 확인한다.", "Check the validity period of the calibration label."),))
BAL_CLEAN = _Step(("저울판 청소", "Clean the pan"),
    ("저울판을 마른 천으로 닦는다.", "Wipe the pan with a dry wipe."),
    (("A", "쓴 천은 지정된 통에 버린다.", "Discard the used wipe in the designated bin."),))
BENCH_TIDY = _Step(("작업대 정리", "Tidy the bench"),  # WI-QA-2101 3.2와 WI-QA-2103 2.2 — 같은 글(애매 하나)
    ("작업대 위의 시료 용기와 도구를 제자리에 둔다.", "Put sample containers and tools back in place."),
    (("A", "흘린 시료가 있으면 즉시 닦는다.", "Wipe spilled sample at once."),))
BAL_RECORD = _Step(("기록", "Record"),
    ("점검 결과를 저울 점검 기록에 적고 서명한다.", "Write the result in the balance check record and sign it."))
PPE = _Step(("보호구 착용", "Wear protective equipment"),  # WI-QA-2102 1.3과 WI-QA-2103 1.3 — 같은 글(애매 둘)
    ("보호 장갑과 보안경을 착용한다.", "Wear protective gloves and safety glasses."),
    (("A", "장갑이 찢어지면 바로 바꾼다.", "Replace torn gloves at once."),))

PH_ELECTRODE = _Step(("전극 준비", "Prepare the electrode"),
    ("전극 보호 캡을 벗기고 정제수로 헹군다.", "Remove the electrode cap and rinse it with purified water."),
    (("A", "전극 안에 기포가 있으면 가볍게 흔들어 뺀다.", "Shake the electrode gently to remove air bubbles."),))
PH_BUFFER = _Step(("표준액 준비", "Prepare the buffers"),
    ("pH 4.01, 7.00, 10.01 표준액을 준비한다.", "Prepare the pH 4.01, 7.00 and 10.01 buffer solutions."),
    (("A", "표준액 병은 직사광선을 피해 둔다.", "Keep buffer bottles out of direct sunlight."),
     ("B", "표준액의 로트 번호와 유효 기간을 기록한다.", "Record the lot number and expiry date of the buffers.")))
PH_CALIBRATE = _Step(("세 점 교정", "Three-point calibration"),
    ("pH 7.00 표준액부터 차례로 교정한다.", "Calibrate in turn, starting with the pH 7.00 buffer."),
    (("A", "값이 안정되면 확정 단추를 누른다.", "Press the confirm key when the value is stable."),
     ("B", "pH 4.01과 10.01 표준액을 같은 방법으로 맞춘다.", "Calibrate the pH 4.01 and 10.01 buffers in the same way.")))
PH_SLOPE = _Step(("기울기 확인", "Check the slope"),
    ("기울기가 95 %에서 105 % 사이인지 확인한다.", "Confirm that the slope is between 95 % and 105 %."),
    (("A", "범위를 벗어나면 전극을 교체한다.", "Replace the electrode if the slope is out of range."),))
PH_CERT = _Step(("표준액 확인", "Check the buffers"),
    ("교정에 쓴 표준액의 교정 성적서를 확인한다.", "Check the calibration certificate of the buffers used."),
    (("A", "성적서의 유효 기간이 지났으면 그 표준액을 쓰지 않는다.", "Do not use a buffer whose certificate has expired."),))

STO_LABEL = _Step(("시료 라벨 확인", "Check the sample label"),
    ("시료 용기에 시료 번호와 채취 날짜가 적혀 있는지 본다.", "Check that the sample number and collection date are on the container."),
    (("A", "라벨이 없으면 접수하지 않는다.", "Do not receive a sample without a label."),))
STO_COND = _Step(("보관 조건 고르기", "Choose the storage condition"),
    ("흡습성 시료는 건조 캐비닛에 둔다.", "Keep hygroscopic samples in the drying cabinet."),
    (("A", "냉장 시료는 2 ℃에서 8 ℃ 사이에 둔다.", "Keep refrigerated samples between 2 °C and 8 °C."),
     ("B", "냉동 시료는 −20 ℃ 이하에 둔다.", "Keep frozen samples at −20 °C or below.")))
STO_TEMP = _Step(("보관함 관리", "Manage the storage unit"),
    ("보관함 주변에 진동이나 바람이 심하면 자리를 옮긴다.", "Move the storage unit if there is strong vibration or draft around it."),
    (("A", "보관함 온도를 하루 두 번 확인해 기록한다.", "Check and record the storage temperature twice a day."),
     ("B", "온도가 범위를 벗어나면 관리자에게 알린다.", "Tell the supervisor if the temperature is out of range.")))
STO_OUT = _Step(("반출 기록", "Record the removal"),
    ("시료를 꺼낼 때 반출 기록에 이름과 시간을 적는다.", "Write the name and time in the removal log when taking out a sample."),
    (("A", "꺼낸 시료는 실온에 한 시간 넘게 두지 않는다.", "Do not leave a removed sample at room temperature for more than one hour."),))


def _build_chapter(number: int, title: Pair, key_point: Pair, steps: tuple[_Step, ...]) -> WiChapter:
    return WiChapter(number=number, title_ko=title[0], title_en=title[1], key_point_ko=key_point[0], key_point_en=key_point[1],
                     steps=tuple(step.build() for step in steps))


# --- To-be ---

WI_BALANCE = WiSpec(
    doc_no="WI-QA-2101", version="1.0", title_ko="저울 일상 점검", title_en="Balance daily check", governing_sop="SOP-QA-2001",
    building="Plant A",
    chapters=(
        _build_chapter(1, ("준비", "Preparation"), ("점검 전에 저울 상태를 본다.", "Look at the balance before the check."),
                       (BAL_WARM, BAL_PLACE, BAL_LEVEL)),
        _build_chapter(2, ("점검", "Check"), ("값은 표시가 안정된 뒤 읽는다.", "Read values after the display is stable."),
                       (BAL_ZERO, BAL_WEIGHT, BAL_CALIB)),
        _build_chapter(3, ("마무리", "Finish"), ("쓴 자리를 처음처럼 둔다.", "Leave the place as you found it."),
                       (BAL_CLEAN, BENCH_TIDY, BAL_RECORD)),
    ),
)

PH_STORAGE_LINES = (
    ("A", "측정 뒤 전극을 헹구고 보관액에 담근다.", "After measuring, rinse the electrode and keep it in storage solution."),
    ("B", "전극이 마르지 않게 한다.", "Do not let the electrode dry out."),
)
PH_STORAGE_KEY_POINT: Pair = ("여분 전극은 건조 캐비닛에 보관한다.", "Keep spare electrodes in the drying cabinet.")
PH_STORAGE_BODY: list[Pair] = [PH_STORAGE_KEY_POINT, *((ko, en) for _, ko, en in PH_STORAGE_LINES)]  # As-is 7.6 = Chapter 3(같은 글로 미리 저장)
WI_PH = WiSpec(
    doc_no="WI-QA-2102", version="1.0", title_ko="pH 미터 교정", title_en="pH meter calibration", governing_sop="SOP-QA-2001",
    building="Plant A",
    chapters=(
        _build_chapter(1, ("준비", "Preparation"), ("표준액은 실온에 둔다.", "Keep buffers at room temperature."),
                       (PH_ELECTRODE, PH_BUFFER, PPE)),
        _build_chapter(2, ("교정", "Calibration"), ("교정은 매 사용일 처음에 한다.", "Calibrate at the start of each use day."),
                       (PH_CALIBRATE, PH_SLOPE, PH_CERT)),
        # 단계 없이 줄만 있는 Chapter — Chapter 자신이 섹션이다
        WiChapter(number=3, title_ko="보관", title_en="Storage", key_point_ko=PH_STORAGE_KEY_POINT[0],
                  key_point_en=PH_STORAGE_KEY_POINT[1], lines=tuple(WiLine(*line) for line in PH_STORAGE_LINES)),
    ),
)

WI_STORAGE = WiSpec(
    doc_no="WI-QA-2103", version="1.0", title_ko="시료 보관", title_en="Sample storage", governing_sop="SOP-QA-2001",
    building="Plant A",
    chapters=(
        _build_chapter(1, ("접수", "Receipt"), ("라벨이 없는 시료는 받지 않는다.", "Do not receive unlabeled samples."),
                       (STO_LABEL, STO_COND, PPE)),
        _build_chapter(2, ("관리", "Management"), ("보관 기록은 매일 본다.", "Review the storage records daily."),
                       (STO_TEMP, BENCH_TIDY, STO_OUT)),
    ),
)

# SOP-QA-2001 — 절 글. 6.1.1의 마지막 줄(VISUAL_SHIFTED)이 6.1.2 첫 줄로 밀려 있다(경계 한 줄)
VISUAL_LINES: tuple[Pair, ...] = (
    ("장비 표면에 금이나 녹이 없는지 본다.", "Check the equipment surface for cracks or rust."),
    ("전원 코드의 피복이 벗겨지지 않았는지 본다.", "Check that the power cord insulation is not damaged."),
    ("이상이 있으면 사용 중지 표시를 붙인다.", "Attach an out-of-use sign if anything is wrong."),
)
VISUAL_SHIFTED: Pair = ("외관 점검 결과는 장비 이력 카드에 적는다.", "Write the visual check result on the equipment history card.")
OPERATION_LINES: tuple[Pair, ...] = (
    ("전원을 켜고 자가 진단 결과를 확인한다.", "Switch on and check the self-test result."),
    ("자가 진단 오류가 나면 담당자에게 알린다.", "Tell the equipment owner if the self-test fails."),
)
DAILY_LINES: tuple[Pair, ...] = (
    ("매 사용일 처음에 표시 값과 경보 상태를 확인한다.", "Check the display and alarm status at the start of each use day."),
    ("점검 항목은 장비별 점검표를 따른다.", "Follow the checklist of each equipment."),
)
ALARM_LINES: tuple[Pair, ...] = (
    ("경보 단추를 눌러 소리와 표시등을 확인한다.", "Press the alarm test key and check the sound and lamp."),
    ("경보가 울리지 않으면 장비를 쓰지 않는다.", "Do not use the equipment if the alarm does not sound."),
)
WEEKLY_LINES: tuple[Pair, ...] = (
    ("매주 첫 사용일에 필터와 배기구를 확인한다.", "Check the filter and exhaust on the first use day of each week."),
)
CLEANING_LINES: tuple[Pair, ...] = (  # 열 줄 — 긴 섹션(6.2)
    ("세척 전에 장비의 전원을 끄고 플러그를 뽑는다.", "Switch off the equipment and unplug it before cleaning."),
    ("분리할 수 있는 부품을 빼서 세척 통에 담는다.", "Remove detachable parts and put them in the cleaning tray."),
    ("부품을 정제수로 먼저 헹궈 큰 찌꺼기를 없앤다.", "Rinse the parts with purified water first to remove large residue."),
    ("중성 세제 1 % 용액으로 5분 동안 닦는다.", "Wipe for 5 minutes with 1 % neutral detergent solution."),
    ("솔을 쓸 때는 부품 표면에 흠이 나지 않게 한다.", "Take care not to scratch the surface when using a brush."),
    ("정제수로 세제가 남지 않게 세 번 헹군다.", "Rinse three times with purified water so no detergent remains."),
    ("70 % 에탄올을 뿌려 닦는다.", "Spray and wipe with 70 % ethanol."),
    ("세척한 부품은 건조 캐비닛에서 말린다.", "Dry the cleaned parts in the drying cabinet."),
    ("마른 부품을 다시 끼우고 외관을 확인한다.", "Reassemble the dry parts and check the appearance."),
    ("세척 기록지에 세척 방법과 시간을 적는다.", "Write the cleaning method and time on the cleaning log."),
)
DISPOSAL_REQUEST_LINES: tuple[Pair, ...] = (
    ("폐기할 장비는 담당자가 폐기 요청서를 쓴다.", "The equipment owner writes a disposal request."),
    ("QA 검토자가 요청서를 검토하고 승인한다.", "The QA reviewer reviews and approves the request."),
)
DECON_LINES: tuple[Pair, ...] = (
    ("장비 안팎을 70 % 에탄올로 닦는다.", "Wipe the inside and outside of the equipment with 70 % ethanol."),
    ("오염 제거 표시를 장비에 붙인다.", "Attach a decontaminated label to the equipment."),
)
DISPOSAL_TITLE: Pair = ("폐기 기록", "Disposal record")  # 번호 서식이 빠진 절 제목 — 6.3.2의 줄로 읽힌다(새 섹션 6.3.3으로 올리기)
DISPOSAL_RECORD_LINES: tuple[Pair, ...] = (
    ("폐기한 장비 번호를 장비 목록에서 지운다.", "Remove the disposed equipment number from the equipment list."),
    ("폐기 요청서는 3년 동안 보관한다.", "Keep the disposal request for three years."),
)
OWNER_LINES: tuple[Pair, ...] = (
    ("장비 담당자는 점검 일정을 세우고 지킨다.", "The equipment owner plans and keeps the check schedule."),
    ("장비 담당자는 고장을 QA 검토자에게 알린다.", "The equipment owner reports failures to the QA reviewer."),
)
REVIEWER_LINES: tuple[Pair, ...] = (
    ("QA 검토자는 점검 기록을 매월 검토한다.", "The QA reviewer reviews the check records monthly."),
    ("QA 검토자는 벗어남이 있으면 조사를 요청한다.", "The QA reviewer requests an investigation for any deviation."),
)
FALSE_CLAUSE: Pair = ("0.5 M 염화칼륨 용액은 전극 보관에 쓴다.", "0.5 M KCl solution stores the electrode.")  # 본문 문장이 연 섹션 0.5
GENERAL_LINES: tuple[Pair, ...] = (
    ("장비는 사용 전에 유효한 교정 성적서가 있어야 한다.", "Equipment must have a valid calibration certificate before use."),
    ("장비는 진동이나 바람이 없는 곳에 둔다.", "Keep the equipment away from vibration or draft."),
    SIMILAR_TOBE_LINE,
    FALSE_CLAUSE,
    ("용액 병마다 만든 날짜를 적는다.", "Write the preparation date on each solution bottle."),
)


def _section(
    level: int, title: Pair, lines: tuple[Pair, ...] = (), *, tables: tuple[SopTable, ...] = (), has_flow_chart: bool = False,
    is_numbered: bool = True,
) -> SopSection:
    return SopSection(
        level, title[1], title[0], tuple(en for _, en in lines), tuple(ko for ko, _ in lines), tables=tables,
        has_flow_chart=has_flow_chart, is_numbered=is_numbered,
    )


SOP_EQUIPMENT = SopSpec(
    doc_no="SOP-QA-2001", version="1.0", title_ko="시험실 장비 관리", title_en="Laboratory equipment management", heading_levels=5,
    sections=(
        _section(1, ("목적", "Purpose"), (("이 절차는 시험실 장비의 공통 관리 방법을 정한다.", "This procedure defines the common management of laboratory equipment."),)),
        _section(1, ("범위", "Scope"), (("이 절차는 Plant A 시험실의 모든 장비에 적용한다.", "This procedure applies to all equipment in the Plant A laboratory."),)),
        _section(1, ("정의", "Definitions"), (("이 절차에서 쓰는 용어는 아래와 같다.", "Terms used in this procedure are below."),),
                 tables=(SopTable(("Term", "Definition"), (("Owner", "The person who manages the equipment."),), (("Owner", "장비를 관리하는 사람."),)),)),
        _section(1, ("책임", "Responsibilities")),
        _section(2, ("장비 담당자", "Equipment owner"), OWNER_LINES),
        _section(2, ("QA 검토자", "QA reviewer"), REVIEWER_LINES),
        _section(1, ("일반 요구 사항", "General Requirements"), GENERAL_LINES),
        _section(1, ("절차", "Procedures"), has_flow_chart=True),
        _section(2, ("장비 점검", "Equipment check"), (("장비는 사용할 때마다 점검한다.", "Check the equipment before each use."),)),
        _section(3, ("외관 점검", "Visual check"), VISUAL_LINES),
        _section(3, ("작동 점검", "Operation check"), (VISUAL_SHIFTED, *OPERATION_LINES)),
        _section(4, ("일일 점검", "Daily check"), DAILY_LINES),
        _section(5, ("경보 시험", "Alarm test"), ALARM_LINES),
        _section(4, ("주간 점검", "Weekly check"), WEEKLY_LINES),
        _section(2, ("장비 세척", "Equipment cleaning"), CLEANING_LINES),
        _section(2, ("장비 폐기", "Equipment disposal")),
        _section(3, ("폐기 요청", "Disposal request"), DISPOSAL_REQUEST_LINES),
        _section(3, ("오염 제거", "Decontamination"), DECON_LINES),
        _section(3, DISPOSAL_TITLE, DISPOSAL_RECORD_LINES, is_numbered=False),
        _section(1, ("기록", "Records"), (("점검 · 세척 기록은 5년 동안 보관한다.", "Keep check and cleaning records for five years."),)),
        _section(1, ("참고 문서", "References"), (("Instrument X 사용 안내(합성).", "Instrument X user guide (synthetic)."),)),
    ),
)


# --- As-is (옛 SOP — 타자 번호 제목, 한/영이 문단마다 번갈아 나오거나 국문만) ---

_HEADING_STYLES = {1: "Heading 1", 2: "Heading 2", 3: "Heading 3", 4: "Heading 4", 5: "Heading 5"}


def _add_asis_section(document: DocxDocument, number: str, title: Pair, body: list[Pair] | tuple[Pair, ...], *, korean_only: bool = False) -> None:
    """옛 SOP의 절 하나 — 타자 번호 제목(깊이만큼의 Heading 스타일)과 본문. 한/영이면 제목도 본문도 국문 · 영문 차례로."""
    style = _HEADING_STYLES[min(number.count(".") + 1, 5)]
    label = number if "." in number else f"{number}."  # 한 마디 번호는 "4." 꼴로 친다(점 없는 "4"는 번호로 읽지 않는다)
    texts = [f"{label} {title[0]}"] if korean_only else [f"{label} {title[0]}", f"{label} {title[1]}"]
    synthetic_docx.add_paragraphs(document, *texts, style=style)
    for ko, en in body:
        synthetic_docx.add_paragraphs(document, *([ko] if korean_only else [ko, en]))


def _add_intro(document: DocxDocument, intro: Pair, *, korean_only: bool = False) -> None:
    synthetic_docx.add_paragraphs(document, *([intro[0]] if korean_only else intro))


def build_asis_balance() -> bytes:
    """SOP-QA-1001 저울 사용 — 7.1~7.4는 WI-QA-2101 단계와 같은 글(Batch 후보), 7.5는 한 글자 다름, 7.6 · 7.7은 미리 저장한 매핑."""
    document = synthetic_docx.new_docx("SOP-QA-1001", "Balance use")
    _add_intro(document, ("이 절차서는 합성 저울의 사용과 점검을 정한다.", "This procedure defines the use and check of the synthetic balance."))
    _add_asis_section(document, "7.1", ("예열", "Warm-up"), BAL_WARM.list_body())
    _add_asis_section(document, "7.2", ("설치 환경", "Installation environment"), BAL_PLACE.list_body())
    _add_asis_section(document, "7.3", ("수평", "Leveling"), BAL_LEVEL.list_body())
    _add_asis_section(document, "7.4", ("영점", "Zero"), BAL_ZERO.list_body())
    _add_asis_section(document, "7.5", ("분동 점검", "Check weight"), _change(BAL_WEIGHT.list_body(), 1, "0005", "0006"))
    _add_asis_section(document, "7.6", ("저울판 청소", "Clean the pan"), BAL_CLEAN.list_body())
    _add_asis_section(document, "7.7", ("기록", "Records"), [("점검 결과를 기록지에 적는다.", "Write the result on the record sheet.")])
    return synthetic_docx.save_docx(document)


def build_asis_ph() -> bytes:
    """SOP-QA-1002 pH 미터 사용 — 7.1~7.3은 WI-QA-2102 단계와 같은 글, 7.4는 한 글자 다름, 7.5(바뀐 글) · 7.6(같은 글)은 미리 저장한 매핑."""
    document = synthetic_docx.new_docx("SOP-QA-1002", "pH meter use")
    _add_intro(document, ("이 절차서는 합성 pH 미터의 교정과 측정을 정한다.", "This procedure defines the calibration and measurement of the synthetic pH meter."))
    _add_asis_section(document, "7.1", ("전극 준비", "Electrode preparation"), PH_ELECTRODE.list_body())
    _add_asis_section(document, "7.2", ("표준액", "Buffers"), PH_BUFFER.list_body())
    _add_asis_section(document, "7.3", ("교정", "Calibration"), PH_CALIBRATE.list_body())
    _add_asis_section(document, "7.4", ("기울기", "Slope"), _change(PH_SLOPE.list_body(), 0, "105", "106"))
    _add_asis_section(document, "7.5", ("표준액 확인", "Buffer check"), [
        ("표준액의 교정 성적서 유효 기간을 확인한다.", "Check the expiry of the buffer calibration certificate."),
    ])
    _add_asis_section(document, "7.6", ("보관", "Storage"), PH_STORAGE_BODY)
    return synthetic_docx.save_docx(document)


def build_asis_equipment() -> bytes:
    """SOP-QA-1003 장비 관리 — 4.1 · 4.2 · 6.3.1은 SOP-QA-2001과 같은 글(Batch 후보). 6.1.1 · 6.3.2는 To-be 쪽이 잘못 읽혀(경계가 한 줄
    밀림 · 번호 서식이 빠진 절이 붙음) 지금은 후보가 아니고, 바로잡으면 후보가 된다. 6.1.2 묶음 안에 6.1.2.1 · 6.1.2.1.1 제목이 든다(묶음 깊이는
    세 마디 — settings.sop_group_depth). 6.2는 열 줄(한 줄이 달라 바뀐 글로 미리 저장)."""
    document = synthetic_docx.new_docx("SOP-QA-1003", "Equipment management")
    _add_intro(document, ("이 절차서는 합성 시험실 장비의 관리를 정한다.", "This procedure defines the management of the synthetic laboratory equipment."))
    _add_asis_section(document, "4", ("책임", "Responsibilities"), [("장비마다 담당자와 검토자를 둔다.", "Each equipment has an owner and a reviewer.")])
    _add_asis_section(document, "4.1", ("장비 담당자", "Equipment owner"), OWNER_LINES)
    _add_asis_section(document, "4.2", ("QA 검토자", "QA reviewer"), REVIEWER_LINES)
    _add_asis_section(document, "6", ("절차", "Procedures"), [("이 장은 장비 점검 · 세척 · 폐기를 정한다.", "This chapter covers equipment check, cleaning and disposal.")])
    _add_asis_section(document, "6.1", ("장비 점검", "Equipment check"), [("장비는 사용 전에 점검한다.", "Check the equipment before use.")])
    _add_asis_section(document, "6.1.1", ("외관 점검", "Visual check"), (*VISUAL_LINES, VISUAL_SHIFTED))
    _add_asis_section(document, "6.1.2", ("작동 점검", "Operation check"), OPERATION_LINES)
    _add_asis_section(document, "6.1.2.1", ("일일 점검", "Daily check"), DAILY_LINES)
    _add_asis_section(document, "6.1.2.1.1", ("경보 시험", "Alarm test"), ALARM_LINES)
    cleaning = list(CLEANING_LINES)
    cleaning[6] = ("70 % 에탄올을 뿌려 닦고 완전히 마르게 둔다.", "Spray and wipe with 70 % ethanol and let it dry completely.")
    _add_asis_section(document, "6.2", ("장비 세척", "Equipment cleaning"), cleaning)
    _add_asis_section(document, "6.3", ("장비 폐기", "Equipment disposal"), [("폐기는 QA 승인 뒤에만 한다.", "Dispose only after QA approval.")])
    _add_asis_section(document, "6.3.1", ("폐기 요청", "Disposal request"), DISPOSAL_REQUEST_LINES)
    _add_asis_section(document, "6.3.2", ("오염 제거", "Decontamination"), DECON_LINES)
    _add_asis_section(document, "6.3.3", ("폐기 기록", "Disposal record"), DISPOSAL_RECORD_LINES)
    _add_asis_section(document, "6.4", ("교정 관리", "Calibration control"), [
        ("교정 성적서는 장비 파일에 함께 둔다.", "Keep the calibration certificate in the equipment file."),
        ("교정 중에는 진동이나 바람이 없게 문을 닫는다.", "Close the door during calibration to avoid vibration or draft."),
    ])
    return synthetic_docx.save_docx(document)


def build_asis_storage() -> bytes:
    """SOP-QA-1004 시료 관리(국문만) — 3.1 · 3.2는 같은 글이 To-be 섹션 둘에 있어 애매, 3.3은 한 글자 다름, 3.4는 Batch 후보."""
    document = synthetic_docx.new_docx("SOP-QA-1004", "Sample management")
    _add_intro(document, ("이 절차서는 합성 시료의 접수와 보관을 정한다.", ""), korean_only=True)
    _add_asis_section(document, "3.1", ("보호구", "PPE"), PPE.list_body(), korean_only=True)
    _add_asis_section(document, "3.2", ("정리", "Tidy"), BENCH_TIDY.list_body(), korean_only=True)
    _add_asis_section(document, "3.3", ("보관 조건", "Conditions"), _change(STO_COND.list_body(), 1, "8 ℃", "6 ℃"), korean_only=True)
    _add_asis_section(document, "3.4", ("온도", "Temperature"), STO_TEMP.list_body(), korean_only=True)
    _add_asis_section(document, "3.5", ("반출", "Removal"), [
        ("시료를 꺼내면 반출 기록에 적는다.", ""), ("꺼낸 시료는 되도록 빨리 돌려놓는다.", ""), (SIMILAR_ASIS_LINE, ""),
    ], korean_only=True)
    return synthetic_docx.save_docx(document)


def build_asis_calibration() -> bytes:
    """SOP-QA-1005 교정 관리 — 찾기 낱말이 든 묶음들, 7.4는 Deleted로 미리 저장, 7.2는 두 곳으로 미리 저장."""
    document = synthetic_docx.new_docx("SOP-QA-1005", "Calibration control")
    _add_intro(document, ("이 절차서는 합성 장비의 교정 관리를 정한다.", "This procedure defines the calibration control of the synthetic equipment."))
    _add_asis_section(document, "7.1", ("교정 대상", "Scope of calibration"), [
        ("교정 대상 장비 목록을 해마다 처음에 검토한다.", "Review the list of equipment to calibrate at the start of each year."),
        ("목록의 장비마다 교정 성적서 번호를 적는다.", "Write the calibration certificate number for each listed equipment."),
    ])
    _add_asis_section(document, "7.2", ("외부 교정", "External calibration"), [
        ("외부 교정 기관의 교정 성적서를 받아 검토한다.", "Receive and review the calibration certificate from the external laboratory."),
        ("성적서의 측정 불확도가 허용 범위 안인지 본다.", "Check that the measurement uncertainty is within the limit."),
    ])
    _add_asis_section(document, "7.3", ("분동 보관", "Weight storage"), [
        ("표준 분동은 건조 캐비닛에 보관한다.", "Keep check weights in the drying cabinet."),
        ("습도 표시를 매주 확인한다.", "Check the humidity display every week."),
    ])
    _add_asis_section(document, "7.4", ("옛 점검표", "Old checklist"), [
        ("종이 점검표는 더 쓰지 않는다.", "Paper checklists are no longer used."),
    ])
    return synthetic_docx.save_docx(document)


def build_tobe_equipment_sop() -> bytes:
    """SOP-QA-2001 시험실 장비 관리 — 영문 세트 다음 국문 세트, 절 5단(6.1.2.1.1), 잘못 읽히는 곳 셋(모듈 설명)."""
    return build_sop(SOP_EQUIPMENT)


ASIS_BALANCE_FILE = f"{synthetic_docx.FILE_PREFIX}SOP-QA-1001 Balance use v3.0.docx"
ASIS_PH_FILE = f"{synthetic_docx.FILE_PREFIX}SOP-QA-1002 pH meter use v2.0.docx"
ASIS_EQUIPMENT_FILE = f"{synthetic_docx.FILE_PREFIX}SOP-QA-1003 Equipment management v4.0.docx"
ASIS_STORAGE_FILE = f"{synthetic_docx.FILE_PREFIX}SOP-QA-1004 Sample management v1.0.docx"
ASIS_CALIBRATION_FILE = f"{synthetic_docx.FILE_PREFIX}SOP-QA-1005 Calibration control v2.0.docx"
TOBE_SOP_FILE = f"{synthetic_docx.FILE_PREFIX}tobe_SOP-QA-2001.docx"

# 시드가 이 차례로 올린다 — As-is 다섯 뒤 To-be 넷(SOP 하나 · WI 셋)
SHOWCASE_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument(ASIS_BALANCE_FILE, "asis", build_asis_balance),
    DemoDocument(ASIS_PH_FILE, "asis", build_asis_ph),
    DemoDocument(ASIS_EQUIPMENT_FILE, "asis", build_asis_equipment),
    DemoDocument(ASIS_STORAGE_FILE, "asis", build_asis_storage),
    DemoDocument(ASIS_CALIBRATION_FILE, "asis", build_asis_calibration),
    DemoDocument(TOBE_SOP_FILE, "tobe", build_tobe_equipment_sop),
    DemoDocument(f"{synthetic_docx.FILE_PREFIX}tobe_WI-QA-2101.docx", "tobe", lambda: build_wi(WI_BALANCE)),
    DemoDocument(f"{synthetic_docx.FILE_PREFIX}tobe_WI-QA-2102.docx", "tobe", lambda: build_wi(WI_PH)),
    DemoDocument(f"{synthetic_docx.FILE_PREFIX}tobe_WI-QA-2103.docx", "tobe", lambda: build_wi(WI_STORAGE)),
)
