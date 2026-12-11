"""문단 파서 시험 · 채점 사례 — 합성 DOCX(SYNTHETIC)와 읽기 도우미. 실사례 글 · 문서 번호는 없다.

사례는 둘이다: 합성 생성기 문서(시드가 쓰는 To-be WI · SOP, As-is 데모)와, 모아 온 실사례의 **꼴**만 글을 합성으로 다시 쓴 문서(WI 글자
행 · 1장 앞 가짜 번호 · 한영 번갈이 · 한영 반쪽 · 줄 앞 번호 · 목차와 개정 이력 · WI 앞쪽 표 · 부록 · 출력 언어 줄이 없는 문서).
정답(tests/paragraph_answers/*.json)은 사례 이름으로 이 표를 찾는다.
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from functools import cache

from app.sop.doc_meta import detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.extract.types import ExtractResult
from app.sop.ingest import build_limits
from app.sop.paragraphs import DEFAULT_RULES, ParagraphRules, ParsedDocument, parse_document
from app.sop.segment import RULE_PARAGRAPH
from scripts import demo_docs, showcase_docs, synthetic_asis, synthetic_tobe
from scripts.synthetic_tobe import WiChapter, WiLine, WiSpec, WiStep, build_wi
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import CASES as GOLDEN_CASES
from tests.golden.asis_cases import STYLES, h, table


@dataclass(frozen=True)
class ParagraphCase:
    build: Callable[[], bytes]
    output_lang: str


@dataclass(frozen=True)
class CaseInput:
    """한 번 읽은 추출 — 채점 틀이 규칙 조합마다 다시 읽지 않게."""

    result: ExtractResult
    layout: str
    image_md5s: Mapping[int, str]
    output_lang: str


def read_case_input(data: bytes, output_lang: str) -> CaseInput:
    """docx 바이트 → 업로드와 같은 추출 · 언어 배치 · 그림 MD5."""
    result = read_docx(data, build_limits())
    layout = detect_language_layout(result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True)
    md5s = {image.part: image.md5 for image in result.images}
    image_md5s = {block.seq: md5s[block.image_part] for block in result.blocks if block.image_part in md5s}
    return CaseInput(result=result, layout=layout, image_md5s=image_md5s, output_lang=output_lang)


def parse_input(case: CaseInput, rules: ParagraphRules = DEFAULT_RULES) -> ParsedDocument:
    return parse_document(case.result.blocks, case.result.tables, case.layout, case.image_md5s, case.output_lang, rules)


def parse_bytes(data: bytes, output_lang: str = "ko", rules: ParagraphRules = DEFAULT_RULES) -> ParsedDocument:
    return parse_input(read_case_input(data, output_lang), rules)


@cache
def load_case_input(name: str) -> CaseInput:
    case = PARAGRAPH_CASES[name]
    return read_case_input(case.build(), case.output_lang)


def build_styled(body: str) -> Callable[[], bytes]:
    """제목 스타일(Heading 1~3) · 목차 스타일이 든 합성 문서를 짓는 함수."""
    return lambda: build_docx(body, styles=STYLES)


# --- 사례집 꼴을 합성으로 다시 만든 문서 ---

FAKE_FRONT_NUMBER = (
    p("합성 표준 절차서") + table(["문서 번호", "SOP-QA-0301"], ["판", "3.0"]) + p("6.5.1 합성 장비 사용 기록")
    + h("1 목적") + p("합성 장비의 사용 방법을 정한다.") + h("2 범위") + p("합성 시험실에 적용한다.")
    + h("3 절차") + h("3.1 준비", 2) + p("장비를 켠다.") + h("3.2 기록", 2) + p("결과를 기록지에 적는다.")
)
KO_EN_ALTERNATING = (
    h("1. 목적") + h("1. Purpose") + p("합성 장비 사용법을 정한다.") + p("This procedure defines the use of the synthetic unit.")
    + h("2. 절차") + h("2. Procedure") + h("2.1 준비", 2) + h("2.1 Preparation", 2)
    + p("2.1.1 전원을 켠다.") + p("2.1.1 Switch on the unit.") + p("장비가 데워질 때까지 기다린다.") + p("Wait until the unit warms up.")
    + h("2.2 기록", 2) + h("2.2 Records", 2) + p("결과를 기록지에 적는다.") + p("Write the result on the record sheet.")
)
KO_EN_HALVES = (
    h("1. 목적") + p("합성 필터 교체 방법을 정한다.") + h("2. 절차") + h("2.1 준비", 2) + p("새 필터를 준비한다.")
    + h("2.2 교체", 2) + p("헌 필터를 빼고 새 필터를 끼운다.")
    + p("Synthetic filter change") + h("1. Purpose") + p("This procedure defines the filter change.") + h("2. Procedure")
    + h("2.1 Preparation", 2) + p("Prepare a new filter.") + h("2.2 Replacement", 2) + p("Take out the old filter and fit the new one.")
    + h("2.3 Disposal", 2) + p("Dispose of the old filter as synthetic waste.")
)
LINE_FRONT_NUMBERS = (
    h("6 절차") + p("절차는 아래와 같다.") + h("6.1 준비", 2) + h("6.1.2 점검", 3)
    + p("1. 수평을 본다.") + p("수평계 기포가 가운데에 있어야 한다.") + p("2. 라벨을 확인한다.")
    + h("6.2 기록", 2) + p("① 결과를 기록지에 적는다.") + p("② 기록지에 서명한다.")
    + h("6.3 정리", 2) + p("1.1 저울판을 닦는다.") + p("1.2 쓴 천을 버린다.")
    + h("6.4 재점검", 2) + p("1. 전원을 끈다.") + p("2. 덮개를 닫는다.") + p("1. 전원을 다시 켠다.") + p("2. 표시를 본다.")
)
TOC_HISTORY = (
    p("합성 표준 절차서") + table(["문서 번호", "SOP-QA-0401"], ["제목", "합성 세척 절차"])
    + h("Summary of Changes") + table(["개정", "내용"], ["1", "처음 만듦"])
    + p("목차") + p("1. 목적 ........ 3", "TOC1") + p("2. 절차 ........ 3", "TOC1") + p("3. 개정 이력 ........ 4", "TOC1")
    + h("1. 목적") + p("탱크 세척 방법을 정한다.") + h("2. 절차") + p("탱크를 비운다.") + p("밸브를 닫는다.")
    + h("3. 개정 이력") + p("개정 내용을 적는다.") + table(["Rev", "Change"], ["01", "New document"])
    + h("4. 첨부") + p("기록지를 붙인다.")
)
APPENDIX = (
    h("1. 목적") + p("점검 방법을 정한다.") + h("2. 절차") + p("점검표에 따라 점검한다.")
    + p("Appendix 1 점검표") + p("1. 수평을 확인한다.") + p("2. 라벨을 확인한다.") + table(["항목", "결과"], ["수평", "적합 / 부적합"])
    + p("Appendix 2: 기록 양식") + p("기록 양식을 붙인다.") + p("Appendix 3에 따라 기록을 보관한다.")
)
NO_OUTPUT_LANGUAGE = (
    h("1. Purpose") + p("This procedure defines the cleaning of the synthetic unit.") + h("2. Procedure")
    + h("2.1 Preparation", 2) + p("Switch off the unit.") + h("2.2 Cleaning", 2) + p("Wipe the surface with a dry wipe.")
)
WI_CHAPTER_LETTERS = WiSpec(
    doc_no="WI-QA-0301", version="1.0", title_ko="합성 작업대 정리", title_en="Synthetic bench cleanup", governing_sop="SOP-QA-0301",
    building="Plant A", has_icons=False,
    chapters=(
        WiChapter(
            number=1, title_ko="정리", title_en="Cleanup", key_point_ko="마른 천만 쓴다.", key_point_en="Use dry wipes only.",
            lines=(
                WiLine("A", "작업대를 마른 천으로 닦는다.", "Wipe the bench with a dry wipe."),
                WiLine("A-1", "얼룩이 남으면 다시 닦는다.", "Wipe again if a stain remains."),
                WiLine("A", "닦은 자리를 눈으로 확인한다.", "Check the wiped area by eye."),
                WiLine("B", "쓴 천을 지정된 통에 버린다.", "Discard the used wipe in the designated bin."),
            ),
        ),
        WiChapter(
            number=2, title_ko="기록", title_en="Records", key_point_ko="기록은 바로 남긴다.", key_point_en="Record right away.",
            steps=(
                WiStep(
                    "기록지 쓰기", "Fill in the record", "기록지를 꺼낸다.", "Take out the record sheet.",
                    (WiLine("A", "날짜와 이름을 적는다.", "Write the date and name."), WiLine("B", "서명한다.", "Sign it.")),
                ),
            ),
        ),
    ),
)
WI_FRONT_TABLES = WiSpec(
    doc_no="WI-QA-0302", version="2.0", title_ko="합성 시료 보관", title_en="Synthetic sample storage", governing_sop="SOP-QA-0302",
    building="Plant B", has_icons=False,
    chapters=(
        WiChapter(
            number=1, title_ko="보관", title_en="Storage", key_point_ko="온도를 지킨다.", key_point_en="Keep the temperature.",
            steps=(
                WiStep(
                    "보관함 넣기", "Put into the storage unit", "라벨을 확인한다.", "Check the label.",
                    (WiLine("A", "시료를 선반에 둔다.", "Place the sample on the shelf."),),
                ),
            ),
        ),
    ),
)

PARAGRAPH_CASES: dict[str, ParagraphCase] = {
    # 합성 생성기 문서
    "tobe_wi": ParagraphCase(synthetic_tobe.build_tobe_wi, "ko"),
    "tobe_sop": ParagraphCase(synthetic_tobe.build_tobe_sop, "ko"),
    "asis_interleaved": ParagraphCase(synthetic_asis.build_interleaved_sop, "ko"),
    "asis_separate": ParagraphCase(synthetic_asis.build_separate_sop, "ko"),
    "asis_messy": ParagraphCase(synthetic_asis.build_messy_sop, "en"),
    "demo_balance": ParagraphCase(demo_docs.build_balance_sop, "ko"),
    "showcase_equipment": ParagraphCase(showcase_docs.build_asis_equipment, "ko"),
    "showcase_tobe_sop": ParagraphCase(showcase_docs.build_tobe_equipment_sop, "ko"),
    "golden_cover_spec_appendix": ParagraphCase(GOLDEN_CASES["S_COVER_SPEC_APPENDIX"], "ko"),
    "golden_step_table": ParagraphCase(GOLDEN_CASES["S_STEP_TABLE"], "ko"),
    # 사례집 꼴의 합성 문서
    "wi_chapter_letters": ParagraphCase(lambda: build_wi(WI_CHAPTER_LETTERS), "ko"),
    "wi_front_tables": ParagraphCase(lambda: build_wi(WI_FRONT_TABLES), "en"),
    "fake_front_number": ParagraphCase(build_styled(FAKE_FRONT_NUMBER), "ko"),
    "ko_en_alternating": ParagraphCase(build_styled(KO_EN_ALTERNATING), "ko"),
    "ko_en_halves": ParagraphCase(build_styled(KO_EN_HALVES), "ko"),
    "line_front_numbers": ParagraphCase(build_styled(LINE_FRONT_NUMBERS), "ko"),
    "toc_history": ParagraphCase(build_styled(TOC_HISTORY), "ko"),
    "appendix": ParagraphCase(build_styled(APPENDIX), "ko"),
    "no_output_language": ParagraphCase(build_styled(NO_OUTPUT_LANGUAGE), "ko"),
}
