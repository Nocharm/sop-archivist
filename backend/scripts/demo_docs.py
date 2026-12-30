"""데모 문서 — 시드와 화면 스모크가 함께 쓰는 합성 DOCX 넷(As-is 둘 · To-be 둘). 로컬 전용(개발 의존성 python-docx).

모든 글과 번호는 지어낸 것이다(`SOP-QA-0101` · `WI-QA-0201` · `Plant A` · `Instrument X` 꼴). 파일 이름은 `SYNTHETIC_`로 시작한다.
To-be 둘은 공식 템플릿 구조를 다시 만든 합성 WI · SOP다(scripts/synthetic_tobe.py — 섹션 나무가 생긴다).
스모크는 이 문서들을 파일로 써서 화면의 업로드 상자에 올린다:

    bash:       .venv/bin/python -m scripts.demo_docs <폴더>
    PowerShell: .venv\\Scripts\\python -m scripts.demo_docs <폴더>
"""

import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from scripts import synthetic_docx, synthetic_tobe


@dataclass(frozen=True)
class DemoDocument:
    file_name: str
    side: str  # asis | tobe
    build: Callable[[], bytes]


def build_balance_sop() -> bytes:
    """As-is SOP — 한/영이 문단마다 번갈아 나오고, 절차 표와 아이콘(0.8cm) · 그림(5cm × 3cm)이 있다."""
    document = synthetic_docx.new_docx("SOP-QA-0101", "Balance use")
    synthetic_docx.add_paragraphs(
        document,
        "SOP-QA-0101 저울 사용",
        "SOP-QA-0101 Balance use",
        "1. 목적",
        "1. Purpose",
        "저울로 시료의 무게를 잰다.",
        "Weigh the sample on Instrument X.",
        "2. 범위",
        "2. Scope",
        "이 절차는 Plant A 시험실에 적용한다.",
        "This procedure applies to the Plant A laboratory.",
        "3. 절차",
        "3. Procedure",
    )
    synthetic_docx.add_table(
        document,
        [
            ["단계 / Step", "내용 / Action"],
            ["3.1", "영점을 맞춘다.\nTare the balance."],
            ["3.2", "값을 기록한다.\nRecord the value."],
        ],
    )
    figure = synthetic_docx.draw_figure()
    synthetic_docx.add_picture(document, figure, width_cm=0.8, height_cm=0.8)
    synthetic_docx.add_picture(document, figure, width_cm=5, height_cm=3)
    synthetic_docx.start_saved_page(document, next(paragraph for paragraph in document.paragraphs if paragraph.text == "3. 절차"))
    return synthetic_docx.save_docx(document)


def build_cleaning_sop() -> bytes:
    """As-is SOP — 변경 추적이 남은 채 저장된 문서(삽입 둘 · 지움 하나). 앱은 모두 수락한 모습으로 읽고 경고를 붙인다."""
    document = synthetic_docx.new_docx("SOP-QA-0102", "Cleaning")
    synthetic_docx.add_paragraphs(document, "SOP-QA-0102 세척", "SOP-QA-0102 Cleaning", "1. 목적", "1. Purpose")
    synthetic_docx.add_tracked_paragraph(document, "세척 노즐을 점검한다", inserted=" (매일)", deleted=" (매주)")
    synthetic_docx.add_tracked_paragraph(document, "Check the cleaning nozzle", inserted=" daily")
    synthetic_docx.add_paragraphs(document, "2. 기록", "2. Records", "점검 결과를 남긴다.", "Keep the check result.")
    return synthetic_docx.save_docx(document)


def build_plant_tagged_sop() -> bytes:
    """As-is SOP — 제목에 `(PA)`가 있어 업로드가 Plant A를 미리 골라 두고 "확인" 표시를 붙인다(N7-R8)."""
    document = synthetic_docx.new_docx("SOP-QA-0103", "Balance check (PA)")
    synthetic_docx.add_paragraphs(
        document, "SOP-QA-0103 저울 점검 (PA)", "SOP-QA-0103 Balance check (PA)", "1. 목적", "1. Purpose",
        "저울 상태를 점검한다.", "Check the balance.",
    )
    return synthetic_docx.save_docx(document)


# 시드가 묶음마다 이 차례로 올린다 — As-is 둘 뒤 To-be 둘(템플릿 꼴의 WI와 SOP)
DEMO_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument("SYNTHETIC_SOP-QA-0101 Balance use v1.0.docx", "asis", build_balance_sop),
    DemoDocument("SYNTHETIC_SOP-QA-0102 Cleaning v2.0.docx", "asis", build_cleaning_sop),
    DemoDocument(synthetic_tobe.TOBE_WI_FILE_NAME, "tobe", synthetic_tobe.build_tobe_wi),
    DemoDocument(synthetic_tobe.TOBE_SOP_FILE_NAME, "tobe", synthetic_tobe.build_tobe_sop),
)


# 공장 · 기기 값(N07)을 보이는 문서 둘 — 시드가 값 목록과 함께 따로 올린다(DEMO_DOCUMENTS의 수 · 차례를 바꾸지 않는다)
AXIS_DEMO_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument("SYNTHETIC_SOP-QA-0103 Balance check (PA) v1.0.docx", "asis", build_plant_tagged_sop),
    DemoDocument(synthetic_tobe.TOBE_WI_B_FILE_NAME, "tobe", synthetic_tobe.build_tobe_wi_b),
)


# 옛 꼴 물음(N5-R6)을 보이는 합성 옛 꼴 문서 — 스모크가 To-be 칸에 올려 "To-be가 맞나요?" 창을 본다(시드는 올리지 않는다)
OLD_FORMAT_DEMO_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument(synthetic_tobe.OLD_FORMAT_FILE_NAME, "tobe", synthetic_tobe.build_old_format),
)


def write_demo_documents(directory: Path, documents: tuple[DemoDocument, ...] = DEMO_DOCUMENTS) -> list[Path]:
    """데모 문서를 directory에 파일로 쓴다(없으면 만든다) — 스모크가 업로드 상자에 놓는다."""
    directory.mkdir(parents=True, exist_ok=True)
    paths = []
    for demo in documents:
        path = directory / demo.file_name
        path.write_bytes(demo.build())
        paths.append(path)
    return paths


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: python -m scripts.demo_docs <directory>", file=sys.stderr)
        sys.exit(2)
    for written in write_demo_documents(Path(sys.argv[1]), DEMO_DOCUMENTS + AXIS_DEMO_DOCUMENTS + OLD_FORMAT_DEMO_DOCUMENTS):
        print(written)
