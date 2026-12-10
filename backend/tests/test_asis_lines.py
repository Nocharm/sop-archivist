"""As-is 줄 만들기 — v1 대조 골든(N3-T7), 새 행 꼴(종류 · 참조 · 자리 · 글 속 그림), 표 읽는 방식(N3-R9). DB 없이 돈다."""

import json
import pathlib
from collections.abc import Callable
from dataclasses import dataclass

import pytest

from app.sop.asis_lines import (
    READ_HEADING,
    READ_PARAGRAPHS,
    READ_ROWS,
    ROW_JOINER,
    AsisBuild,
    build_asis_lines,
    build_opener_key,
    find_opener,
    run_v1_line_rows,
)
from app.sop.doc_meta import detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.extract.types import ExtractResult
from app.sop.ingest import build_limits
from app.sop.segment import RULE_PARAGRAPH
from tests.docx_factory import build_docx, make_band_table, p, tbl
from tests.golden.asis_cases import CASES, FIGURE_SIZE, MEDIA, STYLES, drawing_run, figure, h, inline_icon, table
from tests.golden.capture_v1_asis import GOLDEN_FIELDS

LONG_CELL = "합성 장비가 멈춘 것을 확인하고 기록지에 시각과 이름을 적는다. 그다음 담당자에게 알린다."
GOLDEN = json.loads((pathlib.Path(__file__).parent / "golden" / "asis_v1.json").read_text(encoding="utf-8"))


def _read(build: Callable[[], bytes] | bytes) -> tuple[ExtractResult, str]:
    result = read_docx(build if isinstance(build, bytes) else build(), build_limits())
    layout = detect_language_layout(
        result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
    )
    return result, layout


def _build(body: str) -> AsisBuild:
    result, layout = _read(build_docx(body, styles=STYLES, media=MEDIA))
    md5s = {image.part: image.md5 for image in result.images}
    figure_md5s = {block.seq: md5s[block.image_part] for block in result.blocks if block.image_part in md5s}
    return build_asis_lines(result.blocks, result.tables, layout, figure_md5s)


def test_golden_covers_every_case() -> None:
    assert sorted(GOLDEN) == sorted(CASES)


@pytest.mark.parametrize("key", sorted(CASES))
def test_line_rows_match_v1_golden(key: str) -> None:
    # v1-final의 _build_unit_rows가 같은 합성 문서에 낸 줄과 번호 열 · 잡음 · 참조 줄(lang "ref")까지 같아야 한다(N3-R1)
    result, layout = _read(CASES[key])

    _, rows = run_v1_line_rows(result.blocks, result.tables, layout)

    assert layout == GOLDEN[key]["layout"]
    assert [{name: row[name] for name in GOLDEN_FIELDS} for row in rows] == GOLDEN[key]["rows"]


def test_golden_holds_reference_noise_and_inherited_numbers() -> None:
    # 골든이 비교하는 값이 실제로 들어 있다 — 참조 줄 · 잡음 셋 · 물려받은 번호 · 칸 번호
    rows = [row for case in GOLDEN.values() for row in case["rows"]]

    assert {row["noise_kind"] for row in rows} >= {"toc", "front", "history"}
    assert any(row["lang"] == "ref" for row in rows)
    assert {row["number_source"] for row in rows} >= {"auto", "typed", "cell"}


def test_new_rows_rename_kinds_and_keep_the_reference_language() -> None:
    built = _build(
        h("3. Reference") + p("SOP-QA-0112 합성 시료 채취 절차") + h("4. 책임") + tbl([["합성 담당", LONG_CELL]])
    )

    kinds = [(line.kind, line.lang, line.is_ref) for line in built.lines]

    assert ("cell", "ko", False) in kinds and ("table", "neutral", False) in kinds
    ref = next(line for line in built.lines if line.text.startswith("SOP-QA-0112"))
    assert (ref.lang, ref.is_ref) == ("ko", True)
    cell = next(line for line in built.lines if line.text == LONG_CELL)
    assert (cell.table_index, cell.row_index, cell.col_index) == (0, 0, 1)
    assert all(line.xml_path for line in built.lines)


def test_icon_tokens_point_into_the_line_text() -> None:
    built = _build(inline_icon("합성 안전 표시", "를 확인한다."))

    line = next(line for line in built.lines if line.kind == "sentence")

    assert line.text == "합성 안전 표시를 확인한다."
    assert [token["at"] for token in line.icon_tokens] == [len("합성 안전 표시")]
    assert len(str(line.icon_tokens[0]["md5"])) == 32


def test_icon_figures_are_tokens_not_lines() -> None:
    # N6-R1: 아이콘(두 변 1cm 미만) 그림 블록은 줄이 아니다 — 그림만 든 문단의 아이콘은 뒤 글 줄 앞(To-be 나무와 같은 can_host_icon 규칙)
    alone = f"<w:p>{drawing_run('icon1.png', 324_000)}</w:p>"  # 0.9cm
    built = _build(p("합성 장갑을 낀다.") + alone + inline_icon("합성 안전 표시", "를 본다.") + figure())

    kinds = [line.kind for line in built.lines]
    first, second = (next(line for line in built.lines if line.text.startswith(text)) for text in ("합성 장갑", "합성 안전"))

    assert kinds.count("figure") == 1  # 큰 그림(FIGURE_SIZE)만 그림 줄로 남는다
    assert first.icon_tokens == []
    assert [token["at"] for token in second.icon_tokens] == [0, len("합성 안전 표시")]
    assert FIGURE_SIZE >= 360_000


def test_icons_skip_headings_and_fall_back_to_the_line_before_at_the_end() -> None:
    # 제목 줄은 아이콘을 품지 않는다(To-be에서는 마디 제목) — 제목의 글 속 아이콘도 뒤 글 줄로. 뒤 글 줄이 없으면 앞 글 줄 끝
    alone = f"<w:p>{drawing_run('icon1.png', 200_000)}</w:p>"
    built = _build(h("7.4 합성 점검", 2) + alone + p("합성 장갑을 낀다.") + inline_icon("7.5 합성", " 기록") + p("합성 기록지에 적는다.") + alone)

    tokens = {line.text: [token["at"] for token in line.icon_tokens] for line in built.lines}

    assert tokens["7.4 합성 점검"] == [] and tokens["합성 장갑을 낀다."] == [0]
    assert tokens["7.5 합성 기록"] == [] and tokens["합성 기록지에 적는다."] == [0, len("합성 기록지에 적는다.")]


def test_icon_alone_before_any_text_goes_to_the_next_line() -> None:
    alone = f"<w:p>{drawing_run('icon1.png', 200_000)}</w:p>"
    built = _build(alone + p("합성 장갑을 낀다."))

    assert [(line.kind, [token["at"] for token in line.icon_tokens]) for line in built.lines] == [("sentence", [0])]


def test_a_big_picture_inside_text_is_a_figure_line_not_a_token() -> None:
    big = f"<w:p><w:r><w:t>합성 그림을 본다.</w:t></w:r>{drawing_run('image1.png', FIGURE_SIZE)}</w:p>"

    built = _build(big)

    assert [(line.kind, line.icon_tokens) for line in built.lines] == [("sentence", []), ("figure", [])]


def test_one_centimetre_figure_stays_a_figure_line() -> None:
    # N6-AC1: cx = 360,000(1.0cm)이면 아이콘이 아니다
    built = _build(p("합성 장갑을 낀다.") + f"<w:p>{drawing_run('icon1.png', 360_000)}</w:p>")

    assert [line.kind for line in built.lines] == ["sentence", "figure"]
    assert built.lines[0].icon_tokens == []


def test_short_value_tables_read_as_rows_and_others_as_paragraphs() -> None:
    values = table(["Item", "Value"], ["Weight", "2 kg"], ["Speed", "30 rpm"])
    steps = table(["Step", "Description"], ["7.4.1", "Open the synthetic valve and wait until the pressure is stable."])
    built = _build(h("7.4 Synthetic check", 2) + values + steps + make_band_table("7.5", "Synthetic end"))

    read_as = [table.read_as for table in built.tables]
    rows = [line.text for line in built.lines if line.table_index == 0 and line.kind == "cell"]

    assert read_as == [READ_ROWS, READ_PARAGRAPHS, READ_HEADING]
    assert rows == [f"Item{ROW_JOINER}Value", f"Weight{ROW_JOINER}2 kg", f"Speed{ROW_JOINER}30 rpm"]
    step_cells = [line.text for line in built.lines if line.table_index == 1 and line.kind == "cell"]
    assert len(step_cells) == 4


def test_tables_record_their_depth() -> None:
    result, layout = _read(CASES["S_STEP_TABLE"])

    built = build_asis_lines(result.blocks, result.tables, layout, {})

    depths = {table.table_index: table.depth for table in built.tables}
    assert sorted(depths.values()) == [1, 1, 1, 1, 2, 3]
    assert [table.read_as for table in built.tables if table.depth == 1].count(READ_HEADING) == 3


def test_a_mixed_short_table_row_becomes_one_line_per_language() -> None:
    # 한 행을 한 언어로 몰면 다른 언어 Bundle에서 행이 사라진다 — 언어마다 그 언어 칸과 글자 없는 칸("25 %")을 잇는다
    built = _build(h("7.4 합성 점검", 2) + table(["항목", "Item", "값"], ["무게", "Weight", "25 %"], ["30 %", "40 %", "50 %"]))

    rows = [(line.lang, line.text, line.row_index) for line in built.lines if line.table_index == 0 and line.kind == "cell"]

    assert [table.read_as for table in built.tables] == [READ_ROWS]
    assert rows == [
        ("ko", f"항목{ROW_JOINER}값", 0), ("en", "Item", 0),
        ("ko", f"무게{ROW_JOINER}25 %", 1), ("en", f"Weight{ROW_JOINER}25 %", 1),
        ("neutral", f"30 %{ROW_JOINER}40 %{ROW_JOINER}50 %", 2),  # 글자 없는 칸뿐인 행은 neutral 줄 하나
    ]


@dataclass
class _OpenerCase:
    kind: str
    text: str
    number: str | None


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        (_OpenerCase("sentence", "7.4.1.2 합성", "7.4.1.2"), "7.4.1"),  # 마디 둘 이상 번호는 앞 세 마디(SOP_GROUP_DEPTH)
        (_OpenerCase("heading", "7 합성", "7."), "7"),  # 제목 줄은 한 마디 번호도 연다
        (_OpenerCase("sentence", "7 합성", "7."), None),  # 본문 줄의 한 마디 번호는 열지 않는다
        (_OpenerCase("cell", "7.2.1", None), "7.2.1"),  # 번호 칸이 빈 표 칸의 번호뿐인 글
        (_OpenerCase("sentence", "• 합성", "•"), None),  # 글머리표
        (_OpenerCase("cell", "A-1", "A-1"), None),  # 칸 라벨
    ],
)
def test_find_opener_reads_only_numbered_openers(line: _OpenerCase, expected: str | None) -> None:
    assert find_opener(line) == expected


def test_build_opener_key_trims_to_the_depth_and_drops_the_trailing_dot() -> None:
    assert (build_opener_key("7.4.1.2."), build_opener_key("7."), build_opener_key("abc")) == ("7.4.1", "7", None)
