"""최악 합성 묶음(N3-T5 · G17) — As-is 7,000줄 · 번호 묶음 1,300개, To-be 40문서 · 섹션 1,500개. 규모 시험과 화면 첫 그림 재기에 쓴다.

As-is 쪽은 여기서 짓는다: 문서 ASIS_DOCS개, 문서마다 장 하나(7) · 절 SECTIONS개 · 소절 SUBSECTIONS개 — 묶음이 문서마다
1 + 10 + 120 = 131개. 줄은 한/영 연달아 문단과, 실사례 꼴을 본뜬 표(번호만 든 칸 · 칸 안 글머리표 · 표 안의 표)로 채운다.
To-be 쪽(40문서 · 섹션 1,500개)은 `scripts/synthetic_worst_tobe.py`가 짓고 `build_worst_tobe_documents`가 그것을 부른다.
모든 글은 지어낸 것이다. 로컬 전용(개발 의존성 python-docx).

    bash:       .venv/bin/python -m scripts.synthetic_worst <폴더>
    PowerShell: .venv\\Scripts\\python -m scripts.synthetic_worst <폴더>
"""

import sys
from pathlib import Path

from docx.document import Document as DocxDocument

from scripts import synthetic_docx, synthetic_worst_tobe
from scripts.demo_docs import DemoDocument

ASIS_DOCS = 10  # As-is 문서 수 — 문서마다 묶음 131개 · 줄 약 800개(모두 약 8,000줄 — 7,000줄보다 넉넉히)
SECTIONS = 10  # 문서마다 절(7.1 …) 수
SUBSECTIONS = 12  # 절마다 소절(7.1.1 …) 수
TABLE_EVERY = 3  # 소절 몇 개마다 단계 표 하나

_KO_WORDS = ("합성", "장비", "세척", "밸브", "노즐", "필터", "압력", "기록", "점검", "확인", "시료", "용액", "탱크", "배관")
_EN_WORDS = ("synthetic", "unit", "cleaning", "valve", "nozzle", "filter", "pressure", "record", "check", "sample")


def _ko(seed: int, words: int = 9) -> str:
    return " ".join(_KO_WORDS[(seed * 7 + index * 3) % len(_KO_WORDS)] for index in range(words)) + "을 확인한다."


def _en(seed: int, words: int = 11) -> str:
    text = " ".join(_EN_WORDS[(seed * 5 + index * 3) % len(_EN_WORDS)] for index in range(words))
    return text[:1].upper() + text[1:] + "."


def _add_step_table(document: DocxDocument, number: str, seed: int) -> None:
    """단계 표 한 행 [번호만 든 칸 | 글 칸(글머리표 문단) | 안쪽 표] — 실사례 꼴(번호만 든 칸 · 표 안의 표)을 글만 바꿔 본떴다."""
    table = document.add_table(rows=2, cols=3)
    for cell, text in zip(table.rows[0].cells, ("단계 Step", "내용 Description", "기준 Criteria"), strict=True):
        cell.text = text
    number_cell, text_cell, inner_cell = table.rows[1].cells
    number_cell.text = f"{number}.1"
    text_cell.text = f"• {_ko(seed)}"
    text_cell.add_paragraph(f"• {_en(seed)}")
    inner_cell.text = _ko(seed + 1, 5)
    inner = inner_cell.add_table(rows=2, cols=2)
    for row_index, row in enumerate(inner.rows):
        for col_index, cell in enumerate(row.cells):
            cell.text = _en(seed + row_index * 2 + col_index, 9)


def build_worst_asis(doc_index: int) -> bytes:
    document = synthetic_docx.new_docx(f"SOP-QA-{9000 + doc_index}", f"Worst case {doc_index}")
    add = synthetic_docx.add_paragraphs
    add(document, _ko(doc_index), _en(doc_index))
    add(document, "7 절차", "7 Procedure", style="Heading 1")
    for section in range(1, SECTIONS + 1):
        add(document, f"7.{section} 합성 절 {section}", f"7.{section} Synthetic section {section}", style="Heading 2")
        add(document, _ko(section), _en(section))
        for sub in range(1, SUBSECTIONS + 1):
            seed = doc_index * 1000 + section * 100 + sub
            number = f"7.{section}.{sub}"
            add(document, f"{number} {_ko(seed)}", _en(seed))
            if sub % TABLE_EVERY == 0:
                _add_step_table(document, number, seed)
    return synthetic_docx.save_docx(document)


def build_worst_asis_documents() -> list[DemoDocument]:
    return [
        DemoDocument(f"SYNTHETIC_SOP-QA-{9000 + index} Worst case.docx", "asis", lambda index=index: build_worst_asis(index))
        for index in range(ASIS_DOCS)
    ]


def build_worst_tobe_documents() -> list[DemoDocument]:
    """To-be 40문서(WI 32 · SOP 8) · 섹션 1,500개 — scripts/synthetic_worst_tobe.py가 짓는다."""
    return [DemoDocument(name, "tobe", build) for name, build in synthetic_worst_tobe.list_worst_tobe_builders()]


def build_worst_documents() -> list[DemoDocument]:
    return [*build_worst_asis_documents(), *build_worst_tobe_documents()]


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: python -m scripts.synthetic_worst <directory>", file=sys.stderr)
        sys.exit(2)
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    for demo in build_worst_documents():
        (folder / demo.file_name).write_bytes(demo.build())
        print(folder / demo.file_name)
