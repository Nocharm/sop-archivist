"""As-is 손질(N16) 시험의 합성 문서 — 실사례의 꼴(표지 표의 버전 칸 · 사양표의 값 칸 · 부록에서 다시 매긴 번호 · 글머리표 줄 ·
단계 표)만 본뜨고 글은 합성이다. 골든 사례(tests/golden/asis_cases.py)의 부품을 쓰되 골든 파일에는 넣지 않는다(v1에 없던 시험).
"""

from collections.abc import Callable

from tests.docx_factory import build_docx, numbered, p
from tests.golden.asis_cases import MEDIA, STEP_NUMBERING, STYLES, cell, h, inline_icon, table

# AC1 — 표지 표에 번호만 든 칸 "15.0"(버전). 1장 하나뿐이라 v1 앞부분 잡음이 표지를 가리지 않는다
E_COVER = (
    table(["Document No.", "Version"], ["SOP-QA-0101", "15.0"])
    + h("1. Purpose") + p("This procedure defines the synthetic cleaning.")
    + h("1.1 Scope", 2) + p("It applies to the synthetic line in Plant A.")
)
# AC2 — 장 6 안의 사양표 값 칸 "7.2 kg"
E_SPEC = (
    h("6. Instrument") + h("6.1 Specification", 2) + p("Instrument X has the values below.")
    + table(["Item", "Specification"], ["Dimensions", "208 x 255 mm"], ["Weight", "7.2 kg"])
    + h("6.2 Overview", 2) + p("Instrument X measures the synthetic sample.")
)
# AC3 — 부록에서 1부터 다시 매긴 번호. 본문은 n.m 단계뿐이라 부록의 "1"이 문서에서 처음 나온 열쇠다
E_APPENDIX = (
    p("1.1 Prepare the synthetic sample.") + p("2.1 Measure the synthetic sample.") + p("3.5 Record the synthetic result.")
    + h("Appendix 1. Synthetic method items")
    + h("1. Scan") + p("Scan the synthetic range.") + h("2. Quantify") + p("Quantify the synthetic peak.")
)
# AC3의 다른 꼴 — 본문에 이미 "1" · "2"가 있어 부록의 "1"은 처음 나온 열쇠가 아니다(⚠ 없음, 묶음은 섞인다)
E_APPENDIX_MIXED = (
    h("1. Purpose") + p("This procedure defines the synthetic method.") + h("2. Scope") + p("It applies to Plant A.")
    + h("3. Procedure") + p("Follow the synthetic steps.")
    + h("Appendix 1. Synthetic method items")
    + h("1. Scan") + p("Scan the synthetic range.") + h("2. Quantify") + p("Quantify the synthetic peak.")
)
# AC4 — 글머리표 줄 다섯이 묶음 "4"에 든다(사람이 문서에 없는 4.1 · 4.2 …를 붙이는 꼴)
E_BULLETS = (
    h("4. Responsibilities")
    + numbered("The operator prepares the synthetic line.", 11) + numbered("The operator records the synthetic lot.", 11)
    + numbered("The reviewer checks the synthetic record.", 11) + numbered("The reviewer signs the synthetic record.", 11)
    + numbered("The manager approves the synthetic record.", 11)
    + h("5. Procedure") + p("Follow the synthetic steps.")
)
# AC5 — 조항 7.2 아래 세부 조항 7.2.1(매핑이 걸린 묶음을 없앤다)
E_CLAUSES = (
    h("7. Procedure") + h("7.2 Cleaning", 2) + p("Clean the synthetic unit.")
    + p("7.2.1 Open the synthetic valve.") + p("Check the synthetic pressure.")
    + h("7.3 Records", 2) + p("Keep the synthetic records.")
)
# AC7 — 단계 표(번호 칸 | 글 칸 | 안쪽 표). 안쪽 표는 짧은 값 표다
E_STEP_TABLE = (
    h("7. Procedure") + h("7.2 Cleaning", 2)
    + table(
        ["Step", "Description", "Criteria"],
        ["7.2.1", cell("Clean the synthetic nozzle thoroughly before every run.", "Record the cleaning in the synthetic logbook."),
         cell("Synthetic criteria", table(["Item", "Value"], ["Pressure", "Low"]))],
        ["7.2.2", cell("Open the synthetic valve slowly until the pressure settles."), "Synthetic value"],
    )
    + h("7.3 Records", 2) + p("Keep the synthetic records.")
)
# AC8 · N16-T4 — 타자 번호가 든 단계 줄(v1 시험 test_split_keeps_the_number_on_the_front_piece…의 사례)
E_SPLIT = (
    h("1. 합성 절차") + p("1.3.1 합성 필터를 교체한다.") + p("합성 필터 번호를 기록한다.")
    + p("1.3.2 Replace the synthetic gasket.")
)

# AC6 — 글머리표 줄 스물이 묶음 "4"에 든다(문단 Excel의 Group 칸 20줄을 채워 되받는다)
E_TWENTY = (
    h("4. Responsibilities")
    + "".join(numbered(f"Synthetic duty {number} of the operator.", 11) for number in range(1, 21))
    + h("5. Procedure") + p("5.1 Synthetic step.")
)

# 글 속 아이콘이 든 줄 — 제목과 붙이면 붙인 줄이 묶음을 여는 줄이 되어 아이콘을 품지 못한다(N06 icon_rules.can_host_icon)
E_ICON = (
    h("7.2 Cleaning", 2) + inline_icon("Wipe the synthetic nozzle", " carefully.") + p("Dry the synthetic nozzle.")
    + h("7.3 Records", 2) + p("Keep the synthetic records.")
)

# C5 — 문장마다 나누기: 타자 번호가 든 세 문장 줄 · 세 문장이 든 표 칸 · 한 문장 줄
E_SENTENCES = (
    h("7.2 Cleaning", 2)
    + p("7.2.1 Clean the synthetic nozzle. Dry the synthetic nozzle. Record the synthetic lot.")
    + p("Keep the synthetic records.")
    + table(["Step", "Description"], ["7.2.2", "Wipe the synthetic tray. Rinse the synthetic tray. Dry the synthetic tray."])
)

EDIT_CASES: dict[str, str] = {
    "E_COVER": E_COVER, "E_SPEC": E_SPEC, "E_APPENDIX": E_APPENDIX, "E_APPENDIX_MIXED": E_APPENDIX_MIXED,
    "E_BULLETS": E_BULLETS, "E_CLAUSES": E_CLAUSES, "E_STEP_TABLE": E_STEP_TABLE, "E_SPLIT": E_SPLIT, "E_TWENTY": E_TWENTY, "E_ICON": E_ICON,
    "E_SENTENCES": E_SENTENCES,
}


def build_case(key: str) -> bytes:
    return build_docx(EDIT_CASES[key], styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA)


CASES: dict[str, Callable[[], bytes]] = {key: (lambda key=key: build_case(key)) for key in EDIT_CASES}
