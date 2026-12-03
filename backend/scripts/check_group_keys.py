"""실사례 묶음 열쇠 점검(N3-R10, 로컬 전용) — As-is docx 폴더와 정답표 xlsx로 앱 묶음 열쇠가 사람 As-is Step과 맞는 비율을 잰다.

줄 만들기(asis_lines.build_asis_lines — 표는 v1처럼 칸 줄 그대로) → 묶음 열쇠(asis_groups.plan_groups)를 앱과 똑같이 돌리고, 정답표 줄을 앱 줄에 글로 맞춰
(01-evidence §11.1: 번호 · 기호 · 공백을 뗀 글이 같은 줄을 먼저, 15자가 넘으면 서로 포함하는 줄도, 앞에서부터 차례로) 정답 Step의
앞 세 마디(build_group_key)와 견준다. **숫자만 찍는다** — 글 · 문서 번호 · 파일 이름은 찍지 않는다(G11). 자료는 저장소에 넣지 않고
경로로만 받는다. R1이나 R3을 고친 브랜치는 머지 전에 사람이 이 PC에서 돌려 01-evidence §11.3 규칙 F 숫자보다 낮지 않은지 본다.

정답표 꼴(01-evidence §3)은 앱의 정답표 씨앗 가져오기와 같은 함수(seed_sheet.detect_sheet_layout, N13-R2)로 찾는다. --layout A|B|C|D는
찾은 꼴을 덮어쓸 때만 준다.

    bash:       .venv/bin/python -m scripts.check_group_keys <As-is 폴더> <정답표.xlsx> [--layout A]
    PowerShell: .venv\\Scripts\\python -m scripts.check_group_keys <As-is 폴더> <정답표.xlsx> [--layout A]
"""

import argparse
import re
import sys
import unicodedata
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

from openpyxl import load_workbook

from app.sop.asis_groups import build_group_key, find_order_breaks, plan_groups
from app.sop.asis_lines import AsisLineDraft, build_asis_lines
from app.sop.constants import FRONT_KEY
from app.sop.doc_meta import detect_header_fields, detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.filename import parse_file_name
from app.sop.ingest import LAYOUT_RULE, build_limits
from app.sop.numbering import get_content_start
from app.sop.seed_sheet import HEAD_SCAN_ROWS, detect_sheet_layout
from app.sop.segment import DOCUMENT_NUMBER_BODY


@dataclass(frozen=True)
class SheetLayout:
    """정답표 꼴 — 열은 1부터(A=1). step_columns는 깊은 것부터(꼴 D는 3수준 > 2수준 > 1수준 가운데 비지 않은 것)."""

    data_start: int
    doc_column: int
    step_columns: tuple[int, ...]
    text_column: int


# 01-evidence §3의 꼴 A~D(QC 첨부 양식 · 복잡 DS · EPCV · 간단 DS)
LAYOUTS: dict[str, SheetLayout] = {
    "A": SheetLayout(data_start=7, doc_column=2, step_columns=(4,), text_column=5),
    "B": SheetLayout(data_start=7, doc_column=2, step_columns=(4,), text_column=5),
    "C": SheetLayout(data_start=7, doc_column=2, step_columns=(4,), text_column=5),
    "D": SheetLayout(data_start=3, doc_column=1, step_columns=(7, 5, 3), text_column=9),
}
MIN_CONTAINED_CHARS = 15  # 이보다 긴 글만 서로 포함하는 줄도 맞춘 것으로 친다(01-evidence §11.1)
_DOC_NUMBER = re.compile(DOCUMENT_NUMBER_BODY)
_LEADING_NUMBER = re.compile(r"\s*(?:\(?\d+(?:\.\d+)*[.)]?|[•○▪\-–·*])\s*")
CATEGORIES = ("front", "not_in_doc", "shallow", "deeper", "sibling", "other_chapter", "other")


@dataclass(frozen=True)
class AnswerRow:
    doc_no: str
    step: str
    text: str


@dataclass
class DocResult:
    rows: int = 0
    matched: int = 0
    counted: int = 0  # 숫자 Step이고 맞춘 줄
    agree: int = 0
    breaks: int = 0
    breaks_any_lang: int = 0  # 언어와 상관없이 견준 ⚠ 수(바꿀지 정하려고 함께 잰다)
    misses: Counter[str] = field(default_factory=Counter)


def normalize_text(text: str) -> str:
    """맞추기용 글 — 앞 번호 · 글머리를 떼고, 글자 · 숫자만 남겨 소문자로."""
    text = unicodedata.normalize("NFC", text)
    text = _LEADING_NUMBER.sub("", text, count=1)
    return "".join(ch for ch in text if ch.isalnum()).lower()


def read_answer_rows(path: Path, layout: SheetLayout) -> list[AnswerRow]:
    """정답표 첫 시트의 줄 — 문서 번호 꼴이 없는 줄(머리 위 줄 · 합계 줄 · 빈 줄)은 뺀다."""
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook.worksheets[0]
        rows = []
        for values in sheet.iter_rows(min_row=layout.data_start, values_only=True):
            def cell(column: int, values: Sequence[object] = values) -> str:
                value = values[column - 1] if column - 1 < len(values) else None
                return "" if value is None else str(value).strip()

            found = _DOC_NUMBER.search(cell(layout.doc_column).upper())
            if found is None:
                continue
            step = next((cell(column) for column in layout.step_columns if cell(column)), "")
            rows.append(AnswerRow(doc_no=found.group(0), step=step, text=cell(layout.text_column)))
        return rows
    finally:
        workbook.close()


def detect_layout(path: Path) -> SheetLayout | None:
    """정답표 첫 시트의 머리 줄과 역할 열을 앱과 같은 함수로 찾는다 — 못 찾거나(머리 줄 · As-is 문서 · 글 열이 없음) 하면 None."""
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        head = list(workbook.worksheets[0].iter_rows(max_row=HEAD_SCAN_ROWS, values_only=True))
    finally:
        workbook.close()
    found = detect_sheet_layout(head)
    columns = found.columns
    if found.header_row is None or "asis_doc" not in columns or "asis_text" not in columns:
        return None
    steps = (columns["asis_step"], *found.step_more) if "asis_step" in columns else ()
    return SheetLayout(data_start=found.data_start, doc_column=columns["asis_doc"], step_columns=steps, text_column=columns["asis_text"])


def read_doc_keys(data: bytes) -> tuple[list[AsisLineDraft], list[str | None]]:
    """앱과 같은 길로 줄과 줄마다 묶음 열쇠(잡음 줄은 None)."""
    result = read_docx(data, build_limits())
    layout = detect_language_layout(
        result.blocks, has_language_halves=result.has_language_halves, rule=LAYOUT_RULE, split_lines=True
    )
    # 표는 칸 줄 그대로(rows로 잇지 않는다) — 01-evidence §11 숫자가 v1 줄로 잰 것이라 같은 줄로 견준다
    lines = build_asis_lines(result.blocks, result.tables, layout, {}, read_rows=False).lines
    keys: list[str | None] = [None] * len(lines)
    for plan in plan_groups(lines, "en"):  # 열쇠는 출력 언어와 상관없다 — 내용 줄 수만 달라진다
        for index in plan.line_indices:
            keys[index] = plan.key
    return lines, keys


def read_doc_no(path: Path, data: bytes) -> str | None:
    parsed = parse_file_name(path.name).doc_code
    if parsed:
        return parsed.upper()
    header = detect_header_fields(read_docx(data, build_limits()).blocks).doc_code
    return header.upper() if header else None


def match_lines(rows: Sequence[AnswerRow], lines: Sequence[AsisLineDraft]) -> list[int | None]:
    """정답표 줄마다 맞춘 앱 줄 — 앞에서부터 차례로 찾고(지난 자리부터), 없으면 처음부터 한 번 더."""
    texts = [normalize_text(line.text[get_content_start(line.text, line.number_hidden_len):]) for line in lines]
    found: list[int | None] = []
    at = 0
    for row in rows:
        wanted = normalize_text(row.text)
        index = _find(texts, wanted, at) if wanted else None
        if index is None and wanted:
            index = _find(texts, wanted, 0)
        if index is not None:
            at = index
        found.append(index)
    return found


def _find(texts: Sequence[str], wanted: str, start: int) -> int | None:
    for index in range(start, len(texts)):
        if texts[index] == wanted:
            return index
    if len(wanted) > MIN_CONTAINED_CHARS:
        for index in range(start, len(texts)):
            if texts[index] and (wanted in texts[index] or (len(texts[index]) > MIN_CONTAINED_CHARS and texts[index] in wanted)):
                return index
    return None


def classify_miss(truth: str, app: str, doc_keys: set[str]) -> str:
    """어긋남 갈래 — 앱이 (front) · 정답 번호가 문서에 없음 · 앱이 얕음 · 깊음 · 형제 · 다른 장 · 그 밖."""
    if app == FRONT_KEY:
        return "front"
    if truth not in doc_keys:
        return "not_in_doc"
    truth_parts, app_parts = truth.split("."), app.split(".")
    if truth_parts[: len(app_parts)] == app_parts:
        return "shallow"
    if app_parts[: len(truth_parts)] == truth_parts:
        return "deeper"
    if truth_parts[0] != app_parts[0]:
        return "other_chapter"
    if len(truth_parts) == len(app_parts) and truth_parts[:-1] == app_parts[:-1]:
        return "sibling"
    return "other"


def check(folder: Path, sheet: Path, layout: SheetLayout) -> tuple[list[DocResult], int]:
    """(문서마다 결과, 폴더에 없는 정답표 문서 줄 수)."""
    rows_by_doc: dict[str, list[AnswerRow]] = {}
    for row in read_answer_rows(sheet, layout):
        rows_by_doc.setdefault(row.doc_no, []).append(row)
    results: list[DocResult] = []
    seen_docs: set[str] = set()
    for path in sorted(folder.glob("*.docx")):
        data = path.read_bytes()
        doc_no = read_doc_no(path, data)
        rows = rows_by_doc.get(doc_no or "", [])
        if not rows:
            continue
        seen_docs.add(doc_no or "")
        lines, keys = read_doc_keys(data)
        doc_keys = {key for key in keys if key is not None}
        result = DocResult(
            rows=len(rows), breaks=len(find_order_breaks(lines, keys)),
            breaks_any_lang=len(find_order_breaks(lines, keys, by_lang=False)),
        )
        for row, index in zip(rows, match_lines(rows, lines), strict=True):
            if index is None:
                continue
            result.matched += 1
            truth = build_group_key(row.step)
            app = keys[index]
            if truth is None or app is None:
                continue
            result.counted += 1
            if truth == app:
                result.agree += 1
            else:
                result.misses[classify_miss(truth, app, doc_keys)] += 1
        results.append(result)
    missing = sum(len(rows) for doc_no, rows in rows_by_doc.items() if doc_no not in seen_docs)
    return results, missing


def format_report(results: Sequence[DocResult], missing: int) -> list[str]:
    """숫자만 — 문서는 차례 번호로만 가리킨다."""
    lines = []
    for number, result in enumerate(results, start=1):
        rate = result.agree / result.counted if result.counted else 0.0
        misses = " ".join(f"{name}={result.misses[name]}" for name in CATEGORIES if result.misses[name])
        lines.append(
            f"doc{number:02d} rows={result.rows} matched={result.matched} counted={result.counted} agree={result.agree}"
            f" rate={rate:.3f} breaks={result.breaks} breaks_any_lang={result.breaks_any_lang}" + (f" {misses}" if misses else "")
        )
    total = DocResult()
    for result in results:
        total.rows += result.rows
        total.matched += result.matched
        total.counted += result.counted
        total.agree += result.agree
        total.breaks += result.breaks
        total.breaks_any_lang += result.breaks_any_lang
        total.misses.update(result.misses)
    rate = total.agree / total.counted if total.counted else 0.0
    lines.append(
        f"total docs={len(results)} rows={total.rows} matched={total.matched} counted={total.counted}"
        f" agree={total.agree} rate={rate:.3f} breaks={total.breaks} docs_with_breaks="
        f"{sum(1 for result in results if result.breaks)} breaks_any_lang={total.breaks_any_lang}"
        f" docs_with_breaks_any_lang={sum(1 for result in results if result.breaks_any_lang)} missing_doc_rows={missing} "
        + " ".join(f"{name}={total.misses[name]}" for name in CATEGORIES)
    )
    return lines


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="As-is group key check against an answer sheet (numbers only)")
    parser.add_argument("folder", type=Path, help="As-is docx folder")
    parser.add_argument("sheet", type=Path, help="answer sheet xlsx")
    parser.add_argument("--layout", choices=sorted(LAYOUTS), help="override the detected answer sheet shape (01-evidence §3)")
    args = parser.parse_args(argv)
    layout = LAYOUTS[args.layout] if args.layout else detect_layout(args.sheet)
    if layout is None:
        print("answer sheet header not found — pass --layout A|B|C|D", file=sys.stderr)  # noqa: T201 -- 로컬 점검 도구의 안내
        return 2
    results, missing = check(args.folder, args.sheet, layout)
    for line in format_report(results, missing):
        print(line)  # noqa: T201 -- 숫자만 찍는 로컬 점검 도구의 출력
    return 0


if __name__ == "__main__":
    sys.exit(main())
