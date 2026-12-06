"""도형 그림(업무흐름도) — 도형 캔버스·묶음을 그림 블록 하나로 읽는다(도형 안 글은 문단이 아니라 그림 안 글)."""


import pytest

from app.sop.extract.docx_reader import read_docx
from app.sop.extract.drawing import SIGNAL_DRAWING, list_drawing_texts
from app.sop.extract.types import DRAWING_IMAGE_PART, ExtractResult
from tests.docx_factory import (
    FLOW_SHAPES, TINY_PNG, build_docx, make_canvas_run, make_drawing_run, make_grid_table, make_textbox_run, p,
)
from tests.test_sop_docx_reader import LIMITS


FLOW_TEXTS = [text for *_, text in FLOW_SHAPES]


def _flow_in_cell(run: str) -> str:
    """흐름도를 "공정흐름도" 표 칸 안 문단에 둔다(실사례 꼴)."""
    return make_grid_table(2, f"<w:tr><w:tc>{p('공정흐름도')}</w:tc><w:tc><w:p>{run}</w:p></w:tc></w:tr>")


def _read(body: str, **kwargs: object) -> ExtractResult:
    return read_docx(build_docx(body, **kwargs), LIMITS)


def _figures(result: ExtractResult) -> list:
    return [block for block in result.blocks if block.kind == "figure"]


@pytest.mark.parametrize("variant", ["canvas", "wrapped", "grouped"])
def test_flowchart_in_a_cell_is_one_figure_with_its_texts_not_paragraphs(variant: str) -> None:
    run = make_canvas_run(wrapped=variant == "wrapped", grouped=variant == "grouped")

    result = _read(p("앞 문단") + _flow_in_cell(run))

    figures = _figures(result)
    assert len(figures) == 1
    figure = figures[0]
    assert figure.image_part == DRAWING_IMAGE_PART
    assert (figure.table_index, figure.row_index, figure.col_index) == (0, 0, 1)
    # 도형 안 글은 문단(텍스트 상자 블록)으로 나오지 않는다 — 감싼 변형의 VML 대체 갈래 글도
    assert [block.part for block in result.blocks if block.part == "textbox"] == []
    assert not any("공정 시작" in block.text for block in result.blocks)
    drawing = figure.signals[SIGNAL_DRAWING]
    assert list_drawing_texts(drawing) == FLOW_TEXTS
    assert len(drawing["items"]) == 9  # 도형 다섯 + 연결선 넷
    decision = next(item for item in drawing["items"] if item["geom"] == "flowChartDecision")
    # 묶음 변형은 자식 좌표가 두 배라도 원래 자리로 돌아온다
    assert (decision["x"], decision["y"], decision["w"], decision["h"]) == (1143000, 1371600, 1828800, 685800)
    connectors = [item for item in drawing["items"] if item["conn"]]
    assert len(connectors) == 4 and all(item["tail"] == "triangle" and not item["head"] for item in connectors)


def test_flowchart_paragraph_in_the_body_is_a_figure_block() -> None:
    result = _read(p("공정흐름도") + f"<w:p>{make_canvas_run()}</w:p>")

    assert [(block.kind, block.text) for block in result.blocks] == [("paragraph", "공정흐름도"), ("figure", "")]
    assert result.blocks[1].image_part == DRAWING_IMAGE_PART


def test_plain_textbox_and_picture_stay_as_before() -> None:
    """캔버스·묶음 밖 글상자는 지금처럼 텍스트 상자 문단, 그림 파일은 그 파일을 가리킨다."""
    body = f"<w:p>{make_textbox_run(p('상자 글'))}</w:p>" + f"<w:p>{make_drawing_run('a.png')}</w:p>"

    result = _read(body, media={"a.png": TINY_PNG})

    assert [(block.part, block.text) for block in result.blocks if block.kind == "paragraph"] == [("textbox", "상자 글")]
    assert [block.image_part for block in _figures(result)] == [None, "word/media/a.png"]
    assert not any(SIGNAL_DRAWING in block.signals for block in result.blocks)


def test_canvas_without_shapes_is_not_a_drawing() -> None:
    result = _read(f"<w:p>{make_canvas_run('')}</w:p>")

    assert [(block.kind, block.image_part) for block in result.blocks] == [("figure", None)]
