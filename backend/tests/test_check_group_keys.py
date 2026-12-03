"""scripts.check_group_keys(N3-R10) — 합성 정답표 하나로 끝까지 돌고 숫자만 찍는다(글 · 문서 번호 없음). 실자료는 이 PC에 없다."""

import pathlib

import pytest
from openpyxl import Workbook

from scripts.check_group_keys import LAYOUTS, classify_miss, detect_layout, main, read_answer_rows
from scripts.synthetic_answer_sheets import build_answer_sheet, get_file_name
from tests.golden.asis_cases import CASES


def _write_sheet(path: pathlib.Path, rows: list[dict[int, str]], start: int) -> None:
    workbook = Workbook()
    sheet = workbook.active
    sheet.cell(row=start - 1, column=2, value="SOP No.")  # 머리 줄 — 문서 번호 꼴이 아니라 건너뛴다
    for offset, row in enumerate(rows):
        for column, value in row.items():
            sheet.cell(row=start + offset, column=column, value=value)
    workbook.save(path)


def test_check_runs_end_to_end_on_a_synthetic_answer_sheet(
    tmp_path: pathlib.Path, capsys: pytest.CaptureFixture[str]
) -> None:
    folder = tmp_path / "asis"
    folder.mkdir()
    (folder / "SYNTHETIC_SOP-QA-0101 AC1.docx").write_bytes(CASES["S_AC1"]())
    (folder / "SYNTHETIC_SOP-QA-0102 Spec.docx").write_bytes(CASES["S_COVER_SPEC_APPENDIX"]())
    sheet = tmp_path / "SYNTHETIC_answer_layoutA.xlsx"
    _write_sheet(sheet, [
        {2: "SOP-QA-0101", 4: "7.4.1", 5: "점검 결과를 기록지에 적는다."},  # 맞음
        {2: "SOP-QA-0101", 4: "7.4.1.1", 5: "7.4.1.1 합성 노즐 마개를 연다."},  # 앞 세 마디로 맞음
        {2: "SOP-QA-0101", 4: "7.4.3", 5: "합성 밸브를 닫는다."},  # 정답 번호가 문서에 없음
        {2: "SOP-QA-0102 v3.0", 4: "7.1", 5: "Weigh the synthetic powder."},  # 맞음(번호 뒤 글은 떼고 읽는다)
        {2: "SOP-QA-0102", 4: "7.1", 5: "Mix the synthetic powder."},  # 앱은 7.2 — 형제
        {2: "SOP-QA-0102", 4: "Purpose", 5: "This procedure defines the synthetic cleaning."},  # 숫자 Step이 아님
        {2: "SOP-QA-0103", 4: "1.1", 5: "Synthetic missing document."},  # 폴더에 없는 문서
        {5: "합계 줄"},
    ], start=7)

    assert main([str(folder), str(sheet), "--layout", "A"]) == 0

    out = capsys.readouterr().out.splitlines()
    assert out == [
        "doc01 rows=3 matched=3 counted=3 agree=2 rate=0.667 breaks=0 breaks_any_lang=0 not_in_doc=1",
        "doc02 rows=3 matched=3 counted=2 agree=1 rate=0.500 breaks=2 breaks_any_lang=2 sibling=1",
        "total docs=2 rows=6 matched=6 counted=5 agree=3 rate=0.600 breaks=2 docs_with_breaks=1 breaks_any_lang=2 docs_with_breaks_any_lang=1 missing_doc_rows=1"
        " front=0 not_in_doc=1 shallow=0 deeper=0 sibling=1 other_chapter=0 other=0",
    ]
    # 숫자만 — 글 · 문서 번호 · 파일 이름은 찍지 않는다(G11)
    assert not any(word in "\n".join(out) for word in ("SOP-QA", "합성", "synthetic", "SYNTHETIC"))


def test_layout_d_reads_the_deepest_filled_step(tmp_path: pathlib.Path) -> None:
    sheet = tmp_path / "SYNTHETIC_answer_layoutD.xlsx"
    _write_sheet(sheet, [
        {1: "SOP-QA-0101", 3: "7", 5: "7.4", 7: "7.4.1", 9: "합성 글"},
        {1: "SOP-QA-0101", 3: "7", 5: "7.5", 9: "합성 글 둘"},
    ], start=3)

    rows = read_answer_rows(sheet, LAYOUTS["D"])

    assert [(row.doc_no, row.step, row.text) for row in rows] == [
        ("SOP-QA-0101", "7.4.1", "합성 글"), ("SOP-QA-0101", "7.5", "합성 글 둘"),
    ]


@pytest.mark.parametrize(
    ("truth", "app", "expected"),
    [
        ("7.4.1", "(front)", "front"), ("9.1", "7.4", "not_in_doc"), ("7.4.1", "7.4", "shallow"),
        ("7.4", "7.4.1", "deeper"), ("7.4.1", "7.4.2", "sibling"), ("7.4.1", "6.1", "other_chapter"),
        ("7.4.1", "7.5", "other"),
    ],
)
def test_misses_fall_into_their_kind(truth: str, app: str, expected: str) -> None:
    assert classify_miss(truth, app, {"7.4", "7.4.1", "7.4.2", "7.5", "6.1"}) == expected


@pytest.mark.parametrize("layout", sorted(LAYOUTS))
def test_the_layout_is_detected_like_the_seed_import(tmp_path: pathlib.Path, layout: str) -> None:
    # N13-R2: 점검 스크립트도 앱의 머리 찾기(seed_sheet.detect_sheet_layout)를 쓴다 — 합성 꼴 A~D가 손으로 적던 꼴과 같다
    sheet = tmp_path / get_file_name(layout)
    sheet.write_bytes(build_answer_sheet(layout))

    assert detect_layout(sheet) == LAYOUTS[layout]


def test_without_the_flag_a_sheet_without_a_header_stops(tmp_path: pathlib.Path, capsys: pytest.CaptureFixture[str]) -> None:
    sheet = tmp_path / "SYNTHETIC_answer_noheader.xlsx"
    _write_sheet(sheet, [{2: "SOP-QA-0101", 4: "7.1", 5: "text"}], start=7)

    assert main([str(tmp_path), str(sheet)]) == 2
    assert "--layout" in capsys.readouterr().err
