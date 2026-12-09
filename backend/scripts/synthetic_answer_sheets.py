"""합성 정답표 넷(N13-R9) — 정답표 씨앗 가져오기의 시험 · 화면 스모크가 쓰는 `SYNTHETIC_answer_layout{A..D}.xlsx`. 실제 정답표는 저장소 ·
개발 스택에 넣지 않는다(G11) — 꼴(머리 줄 자리 · 열 이름 · 띠 줄 · 삭제와 범위 밖 표기)만 01-evidence §3을 따르고 글은 모두 지어냈다.

맞물리는 합성 문서(씨앗 묶음에 올린다, `SEED_DEMO_DOCUMENTS`): As-is `SOP-QA-0114` 저울 점검(scripts/synthetic_asis.py
RECOMMEND_DEMO_DOCUMENT, 7.1~7.5), To-be `WI-QA-0201` · `SOP-QA-0101`(scripts/synthetic_tobe.py). 네 꼴은 같은 줄(`ANSWER_LINES`)을
제 열 배치로 적는다 — 줄마다 가져오기에서 어디로 가는지(`expect`)를 적어 두고 `EXPECTED_COUNTS`가 그 합이다. 삭제 · 범위 밖 · 1:다 ·
줄 글자 · 못 찾는 문서 · 비슷한 글 · 조항 올림 · 못 찾는 To-be 문서가 줄 하나씩 든다.

파일로 쓰기 — 정답표 넷과 씨앗 묶음 문서 셋, 그리고 가져오기 수의 정답(`expected_counts.json`)(화면 스모크가 관리 화면 Seeds에 올린다):

    bash:       .venv/bin/python -m scripts.synthetic_answer_sheets <폴더>
    PowerShell: .venv\\Scripts\\python -m scripts.synthetic_answer_sheets <폴더>
"""

import json
import sys
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

from openpyxl import Workbook

from scripts.demo_docs import DemoDocument, write_demo_documents
from scripts.synthetic_asis import RECOMMEND_DEMO_DOCUMENT
from scripts.synthetic_docx import FILE_PREFIX
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi

LAYOUTS = ("A", "B", "C", "D")
SEED_TITLE = "SYNTHETIC seed 1"  # 화면 스모크 · 시험이 만드는 씨앗 묶음 제목

# 씨앗 묶음에 올리는 합성 문서 — As-is 하나 뒤 To-be 둘. As-is는 추천 데모 문서와 같은 글이고, 정답표의 문서 번호와 맞도록 파일 이름에
# 문서 번호를 넣는다(실제 As-is 파일도 이름에 번호가 있다 — 문서 번호는 파일 이름 · 머리말에서 읽는다)
SEED_DEMO_DOCUMENTS: tuple[DemoDocument, ...] = (
    DemoDocument(f"{FILE_PREFIX}SOP-QA-0114 Balance check v1.0.docx", "asis", RECOMMEND_DEMO_DOCUMENT.build),
    DemoDocument(TOBE_WI_FILE_NAME, "tobe", build_tobe_wi),
    DemoDocument(TOBE_SOP_FILE_NAME, "tobe", build_tobe_sop),
)


def get_file_name(layout: str) -> str:
    return f"{FILE_PREFIX}answer_layout{layout}.xlsx"


@dataclass(frozen=True)
class AnswerLine:
    """정답표 한 줄(꼴과 상관없는 뜻) — expect는 가져오기 결과의 갈래(matched · relaxed · deleted · na · unmatched_doc ·
    unmatched_asis · unmatched_tobe), target은 맞춘 줄이 가는 To-be 마디 경로(시험이 배정 결과를 견준다)."""

    asis_doc: str
    step: str
    text: str
    tobe_doc: str
    tobe_step: str
    expect: str
    target: tuple[str, ...] = ()
    change: str = ""
    justification: str = "Restructured into WI by task."
    tobe_title: str = ""


DEFAULT_JUSTIFICATION = "Restructured into WI by task."  # 가장 많이 나오는 사유 — 묶음 사유가 된다
WI, SOP = "WI-QA-0201", "SOP-QA-0101"

ANSWER_LINES: tuple[AnswerLine, ...] = (
    # 7.1 — 두 줄이 같은 섹션(ch1/1.1)으로 간다 → 묶음 매핑 하나, 줄 글자 C(N13-AC3 — 1.1에는 묶음 C가 없어 섹션 + 메모. 묶음이 있는 글자는 G5 시험이 줄을 바꿔 쓴다)
    AnswerLine("SOP-QA-0114", "7.1", "Look at the level indicator of Instrument X.", WI, "C (Chapter 1, 1.1)", "matched",
               ("ch1/1.1",), tobe_title="Balance check"),
    AnswerLine("SOP-QA-0114", "7.1", "Turn the leveling feet until the bubble is centered.", WI, "Chapter 1 (1.1)", "matched",
               ("ch1/1.1",)),
    # 7.2 — 둘째 줄은 1:다(WI 단계 + SOP 조항) → 줄 매핑
    AnswerLine("SOP-QA-0114", "7.2", "Wait until the display is stable.", WI, "Chapter 1 - 1.2 - C", "matched", ("ch1/1.2",),
               change="Shortened."),
    AnswerLine("SOP-QA-0114", "7.2", "Press the zero key and confirm that the display shows 0.0000 g.", f"1) {WI} 2) {SOP}",
               "1) Chapter 1, 1.2, C 2) 6.1", "matched", ("ch1/1.2", "6.1"), justification="Split between WI and SOP."),
    # 7.3 — 단계 없는 줄 글자(C (Chapter 2, 2.1) → 2.1에 묶음 C가 없어 섹션 ch2/2.1), 글이 조금 다른 줄(3-gram 코사인으로 맞춤)
    AnswerLine("SOP-QA-0114", "7.3", "Place the sample container on the center of the pan.", WI, "C (Chapter 2, 2.1)", "matched",
               ("ch2/2.1",)),
    AnswerLine("SOP-QA-0114", "7.3", "Write down the displayed value on the record sheet.", WI, "Chapter 2 (2.1)", "matched",
               ("ch2/2.1",)),
    # 7.4 — 줄은 단계 없는 Chapter, 글 칸이 빈 줄은 묶음째(SOP 6.1.2는 없어 6.1로 올림)
    AnswerLine("SOP-QA-0114", "7.4", "Wipe the pan with a dry wipe and discard it in the designated bin.", WI, "Chapter 3",
               "matched", ("ch3",)),
    AnswerLine("SOP-QA-0114", "7.4", "", SOP, "6.1.2", "relaxed", ("6.1",)),
    # 7.5 — 삭제, 제목 줄은 부록
    AnswerLine("SOP-QA-0114", "7.5", "Tell the supervisor and keep the record.", "Deleted", "Deleted", "deleted",
               justification="Covered by the site record procedure."),
    AnswerLine("SOP-QA-0114", "7.5", "Finish", WI, "Appendix 1", "matched", ("part:app1",)),
    # 머리 줄 — 범위 밖
    AnswerLine("SOP-QA-0114", "", "This procedure defines the daily check of the synthetic balance.", "N/A", "N/A", "na",
               justification=""),
    # 못 맞추는 줄 — 묶음에 없는 문서 · 문서 안에 없는 글 · 묶음에 없는 To-be 문서
    AnswerLine("SOP-QA-0199", "1.1", "A synthetic line of a document that is not in the bundle.", WI, "Chapter 1 (1.1)",
               "unmatched_doc"),
    AnswerLine("SOP-QA-0114", "7.2", "Calibrate the moisture analyzer with the reference plate.", SOP, "6.1", "unmatched_asis"),
    AnswerLine("SOP-QA-0114", "7.3", "Weigh the sample", "WI-QA-0299", "Chapter 2 (2.1)", "unmatched_tobe"),
)
ONE_TO_MANY_ROWS = 1  # 1:다 줄 수(위 7.2 둘째 줄)


def count_expected(lines: Sequence[AnswerLine] = ANSWER_LINES) -> dict[str, int]:
    """가져오기 결과 수의 정답 — relaxed는 맞춘 줄에도 든다(seed_imports.relaxed는 matched의 일부)."""
    kinds = Counter(line.expect for line in lines)
    return {
        "rows": len(lines), "matched": kinds["matched"] + kinds["relaxed"], "deleted": kinds["deleted"], "na": kinds["na"],
        "unmatched_doc": kinds["unmatched_doc"], "unmatched_asis": kinds["unmatched_asis"],
        "unmatched_tobe": kinds["unmatched_tobe"], "relaxed": kinds["relaxed"],
    }


EXPECTED_COUNTS = count_expected()

# 꼴마다 머리 줄 · 역할의 열(N13-AC1). 꼴 D의 As-is 번호는 3수준 > 2수준 > 1수준
EXPECTED_LAYOUTS: dict[str, dict[str, object]] = {
    "A": {"header_row": 6, "columns": {
        "asis_doc": "B", "asis_ver": "C", "asis_step": "D", "asis_text": "E", "tobe_doc": "F", "tobe_title": "G",
        "tobe_step": "H", "change": "I", "justification": "J",
    }, "step_more": []},
    "B": {"header_row": 6, "columns": {
        "asis_doc": "B", "asis_ver": "C", "asis_step": "D", "asis_text": "E", "tobe_doc": "F", "tobe_step": "G",
        "justification": "H",
    }, "step_more": []},
    "C": {"header_row": 6, "columns": {
        "asis_doc": "B", "asis_ver": "C", "asis_step": "D", "asis_text": "E", "tobe_doc": "F", "tobe_title": "G",
        "tobe_step": "H", "tobe_text": "I", "justification": "J",
    }, "step_more": []},
    "D": {"header_row": 2, "columns": {
        "asis_doc": "A", "asis_step": "G", "asis_text": "I", "tobe_doc": "J", "tobe_step": "K", "justification": "L",
    }, "step_more": ["E", "C"]},
}


def _write_head_rows(sheet: object, *, first: str, tobe: str) -> None:
    """꼴 A~C 머리 위 줄 — 2행 묶음 제목, 3행 문서 목록, 5행 띠(01-evidence §3). 이 줄들은 가져오기가 읽지 않는다."""
    sheet["B2"], sheet["D2"] = "Title", "SYNTHETIC balance check restructuring"  # type: ignore[index]
    sheet["B3"], sheet["D3"], sheet["E3"] = "Doc. lists / (No./Ver./Title)", "As-is / Document List", "SOP-QA-0114 / 1.0"  # type: ignore[index]
    sheet["F3"], sheet["G3"] = "To-be / Document List", f"{WI} / {SOP}"  # type: ignore[index]
    sheet[f"{first}5"], sheet[f"{tobe}5"] = "Assessment of current SOPs (As-is)", "Restructuring Plan for SOP and WI (To-be)"  # type: ignore[index]


def _deleted_word(line: AnswerLine, layout: str, cell: str) -> str:
    """꼴 C는 삭제를 `-`로 적는다."""
    return "-" if layout == "C" and cell == "Deleted" else cell


def _build_row(line: AnswerLine, layout: str, number: int, *, is_first: bool) -> list[object]:
    doc = _deleted_word(line, layout, line.tobe_doc)
    step = _deleted_word(line, layout, line.tobe_step)
    ver = "1.0" if is_first else None
    if layout == "A":
        return [None, line.asis_doc, ver, line.step, line.text, doc, line.tobe_title, step, line.change, line.justification]
    if layout == "B":
        return [None, line.asis_doc, ver, line.step, line.text, doc, step, line.justification]
    if layout == "C":
        return [number, line.asis_doc, ver, line.step, line.text, doc, line.tobe_title, step, "", line.justification]
    parts = line.step.split(".") if line.step else []
    level1 = parts[0] if parts else None
    level2 = ".".join(parts[:2]) if len(parts) >= 2 else None
    level3 = ".".join(parts[:3]) if len(parts) >= 3 else None
    return [line.asis_doc, "Balance check", level1, None, level2, None, level3, None, line.text, doc, step, line.justification]


_HEADERS = {
    "A": [None, "SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification"],
    "B": [None, "SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Step No.", "Change Information and Justification"],
    "C": ["No", "SOP no.", "ver.", "SOP Step no.", "Contents", "Document No.", "Title", "Step no.", "Contents", "Comment"],
    "D": ["문서번호", "문서 제목", "1수준 번호", "1수준 제목", "2수준 번호", "2수준 제목", "3수준 번호", "3수준 제목", "Description",
          "신규 매핑", "Step", "Change infromation/Justification"],
}


def build_answer_sheet(layout: str, lines: Sequence[AnswerLine] = ANSWER_LINES) -> bytes:
    """꼴 하나의 합성 정답표 xlsx — 첫 시트에 머리 위 줄 · 띠 · 머리 줄 · 자료 줄, 끝에 합계 줄(문서 번호 꼴이 아니라 건너뛴다)."""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Mapping"
    if layout == "D":
        sheet["A1"], sheet["J1"] = "As-is", "To-be"
        header_row = 2
    else:
        _write_head_rows(sheet, first="A" if layout == "C" else "B", tobe="F")
        header_row = 6
    for column, name in enumerate(_HEADERS[layout], start=1):
        if name is not None:
            sheet.cell(row=header_row, column=column, value=name)
    row = header_row + 1
    for number, line in enumerate(lines, start=1):
        for column, value in enumerate(_build_row(line, layout, number, is_first=number == 1), start=1):
            if value not in (None, ""):
                sheet.cell(row=row, column=column, value=value)
        row += 1
    sheet.cell(row=row, column=1 if layout == "D" else 2, value="Total")
    sheet.cell(row=row, column=5, value=f"{len(lines)} rows")
    if layout == "B":
        workbook.create_sheet("Notes")["A1"] = "Second sheet — the import reads the first sheet only."
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def write_answer_sheets(folder: Path) -> list[Path]:
    """정답표 넷 · 씨앗 문서 셋 · 수의 정답 JSON을 folder에 쓴다."""
    written = write_demo_documents(folder, SEED_DEMO_DOCUMENTS)
    for layout in LAYOUTS:
        path = folder / get_file_name(layout)
        path.write_bytes(build_answer_sheet(layout))
        written.append(path)
    expected = folder / "expected_counts.json"
    expected.write_text(json.dumps(EXPECTED_COUNTS))
    written.append(expected)
    return written


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: python -m scripts.synthetic_answer_sheets <directory>", file=sys.stderr)
        sys.exit(2)
    for written in write_answer_sheets(Path(sys.argv[1])):
        print(written)
