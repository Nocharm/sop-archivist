"""최악 규모의 합성 To-be 묶음 — 문서 40개(WI 32 · SOP 8)에 섹션 1,500개. 로컬 · 시험 전용(개발 의존성 python-docx).

배정 화면과 추천의 시간 기준(제품 명세 §3 G17)을 재는 자료다. 글과 번호는 모두 지어낸 것이고 파일 이름은 `SYNTHETIC_`로 시작한다.
As-is 쪽 최악 자료(7,000줄 · 묶음 1,300개)는 `scripts/synthetic_worst.py`가 만들고, 그쪽 `build_worst_tobe_documents`가 여기 것을 이어 묶음 하나로 쓴다.

섹션 수: WI 한 문서 = Chapter 6 × 단계 6 = 36 + 몸통 밖 부분 4(문서 정보 · 흐름도 · 부록 · 관계 문서) = 40, 32개면 1,280.
SOP 한 문서 = 조항 26~27 + 부록 1 = 27~28, 8개면 220. 합계 1,500.
"""

from collections.abc import Callable

from scripts import synthetic_docx
from scripts.synthetic_tobe import (
    SopSection,
    SopSpec,
    WiChapter,
    WiLine,
    WiSpec,
    WiStep,
    build_sop,
    build_wi,
)

WORST_WI_DOCS, WORST_SOP_DOCS = 32, 8
WORST_TOBE_DOCS = WORST_WI_DOCS + WORST_SOP_DOCS  # 40
WORST_TOBE_SECTIONS = 1500
_WI_CHAPTERS, _WI_STEPS = 6, 6
_SOP_TOP_TITLES = (
    "Purpose", "Scope", "Definitions", "Responsibilities", "General Requirements", "Procedures",
    "Document Relationships", "Attachments", "Appendices",
)
_PROCEDURES = 5  # `Procedures`의 자리(0부터) — 그 아래에 2 · 3수준 조항을 단다
# 글이 문서 · Chapter · 단계마다 달라지게 섞는 낱말(합성) — 같은 글만 되풀이하면 추천 시험이 뜻이 없다
_KO_WORDS = ("저울", "배지", "여과기", "세척액", "시료", "용기", "밸브", "기록지", "온도계", "교반기", "필터", "라벨")
_EN_WORDS = ("balance", "medium", "filter unit", "rinse", "sample", "vessel", "valve", "record", "probe", "mixer", "membrane", "label")
_KO_ACTS = ("확인한다", "닫는다", "연다", "기록한다", "세척한다", "교체한다", "측정한다")
_EN_ACTS = ("Check", "Close", "Open", "Record", "Rinse", "Replace", "Measure")


def _pick(words: tuple[str, ...], *keys: int) -> str:
    return words[sum(key * prime for key, prime in zip(keys, (7, 13, 31, 101), strict=False)) % len(words)]


def _build_worst_wi_spec(index: int) -> WiSpec:
    plant = "Plant A" if index % 2 == 0 else "Plant B"
    chapters = []
    for chapter in range(1, _WI_CHAPTERS + 1):
        steps = []
        for step in range(1, _WI_STEPS + 1):
            ko, en = _pick(_KO_WORDS, index, chapter, step), _pick(_EN_WORDS, index, chapter, step)
            act_ko, act_en = _pick(_KO_ACTS, step, chapter, index), _pick(_EN_ACTS, step, chapter, index)
            tag = f"{plant} {index + 1}-{chapter}.{step}"
            steps.append(WiStep(
                f"{ko} {act_ko[:-2]}기", f"{act_en} the {en}",
                f"{tag}: Instrument X의 {ko}를 준비한다.", f"{tag}: Prepare the {en} of Instrument X.",
                (
                    WiLine("A", f"{ko}의 상태를 {act_ko}.", f"{act_en} the state of the {en}."),
                    WiLine("A-1", f"이상이 있으면 {ko}를 교체하고 관리자에게 알린다.", f"If it is abnormal, replace the {en} and tell the supervisor."),
                    WiLine("B", f"{ko} 결과를 {tag} 기록지에 적는다.", f"Write the {en} result on the {tag} record."),
                ),
            ))
        chapters.append(WiChapter(
            number=chapter, title_ko=f"{_pick(_KO_WORDS, index, chapter)} 작업 {chapter}", title_en=f"{_pick(_EN_WORDS, index, chapter).capitalize()} work {chapter}",
            key_point_ko=f"{plant}의 보호구 규정을 따른다.", key_point_en=f"Follow the protective equipment rules of {plant}.",
            steps=tuple(steps),
        ))
    return WiSpec(
        doc_no=f"WI-QA-{1001 + index}", version="1.0", title_ko=f"{plant} 작업 지침 {index + 1}", title_en=f"{plant} work instruction {index + 1}",
        governing_sop=f"SOP-QA-{2001 + index % WORST_SOP_DOCS}", building=plant, chapters=tuple(chapters), has_icons=index == 0,
    )


def _build_worst_sop_spec(index: int) -> SopSpec:
    n_subs = 17 + index % 2  # 조항 26 · 27개 — 여덟 문서의 섹션 합이 220이 되게
    sections = []
    for position, title in enumerate(_SOP_TOP_TITLES):
        sections.append(SopSection(
            1, title, title, (f"Synthetic {title.lower()} text of procedure {index + 1}.",), (f"절차 {index + 1}의 {title} 항목(합성).",),
        ))
        if position != _PROCEDURES:
            continue
        for sub in range(n_subs):
            level = 3 if sub % 3 == 2 else 2  # 6.1 · 6.2 · 6.2.1 · 6.3 …
            ko, en = _pick(_KO_WORDS, index, sub), _pick(_EN_WORDS, index, sub)
            sections.append(SopSection(
                level, f"{en.capitalize()} handling {sub + 1}", f"{ko} 취급 {sub + 1}",
                (f"{_pick(_EN_ACTS, sub, index)} the {en} before use.", f"Record the {en} lot on the sheet of procedure {index + 1}."),
                (f"사용 전에 {ko}를 {_pick(_KO_ACTS, sub, index)}.", f"{ko}의 로트를 절차 {index + 1}의 기록지에 적는다."),
            ))
    return SopSpec(
        doc_no=f"SOP-QA-{2001 + index}", version="1.0", title_ko=f"합성 절차 {index + 1}", title_en=f"Synthetic procedure {index + 1}",
        sections=tuple(sections),
    )


def list_worst_tobe_builders() -> list[tuple[str, Callable[[], bytes]]]:
    """(파일 이름, DOCX를 짓는 함수) 40개 — WI 32개 다음 SOP 8개. 부를 때 짓는다(scripts/synthetic_worst.py가 묶음 하나로 잇는다)."""
    builders: list[tuple[str, Callable[[], bytes]]] = []
    for index in range(WORST_WI_DOCS):
        wi = _build_worst_wi_spec(index)
        builders.append((f"{synthetic_docx.FILE_PREFIX}worst_tobe_{wi.doc_no}.docx", lambda spec=wi: build_wi(spec)))
    for index in range(WORST_SOP_DOCS):
        sop = _build_worst_sop_spec(index)
        builders.append((f"{synthetic_docx.FILE_PREFIX}worst_tobe_{sop.doc_no}.docx", lambda spec=sop: build_sop(spec)))
    return builders


def build_worst_tobe_documents() -> list[tuple[str, bytes]]:
    """(파일 이름, DOCX 바이트) 40개. 같은 입력이면 같은 바이트다."""
    return [(name, build()) for name, build in list_worst_tobe_builders()]
