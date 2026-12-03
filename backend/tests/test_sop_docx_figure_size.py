"""그림 크기 · 그림 파일(N2-R5, N2-T3) — DrawingML inline · anchor의 wp:extent, VML style의 pt, 크기 없음, 그림 파일 MD5."""

import hashlib

import pytest

from app.sop.extract.docx_reader import read_docx
from app.sop.extract.types import ExtractedBlock, ExtractedImage
from tests.docx_factory import TINY_PNG, build_docx, make_drawing_run, make_vml_picture_run, tbl
from tests.test_sop_docx_reader import LIMITS

EMU_PER_CM = 360_000
ICON = round(0.8 * EMU_PER_CM)  # 0.8cm
WIDE, TALL = 5 * EMU_PER_CM, 3 * EMU_PER_CM  # 5cm × 3cm
PNG_MD5 = hashlib.md5(TINY_PNG, usedforsecurity=False).hexdigest()


def _figures(body: str, **media: bytes) -> list[ExtractedBlock]:
    result = read_docx(build_docx(body, media=media or {"icon.png": TINY_PNG}), LIMITS)
    return [block for block in result.blocks if block.kind == "figure"]


def test_inline_drawing_size_comes_from_the_extent() -> None:
    figures = _figures(f"<w:p>{make_drawing_run('icon.png', cx=ICON, cy=ICON)}</w:p>")

    assert [figure.signals.get("size") for figure in figures] == [{"cx": ICON, "cy": ICON}]


def test_anchored_drawing_size_comes_from_the_extent() -> None:
    figures = _figures(f"<w:p><w:r><w:t>Flow</w:t></w:r>{make_drawing_run('icon.png', cx=WIDE, cy=TALL, anchor=True)}</w:p>")

    assert [figure.signals.get("size") for figure in figures] == [{"cx": WIDE, "cy": TALL}]


@pytest.mark.parametrize(
    ("style", "size"),
    [
        ("width:22.68pt;height:22.68pt", {"cx": 288036, "cy": 288036}),
        ("position:absolute; width: 5cm ; height:3cm", {"cx": WIDE, "cy": TALL}),
        ("width:1in;height:0.5in", {"cx": 914400, "cy": 457200}),
        ("width:40px;height:40px", None),
        ("visibility:visible", None),
    ],
    ids=["pt", "cm", "in", "px-unread", "no-size"],
)
def test_vml_picture_size_comes_from_the_style(style: str, size: dict[str, int] | None) -> None:
    figures = _figures(f"<w:p>{make_vml_picture_run('icon.png', style)}</w:p>")

    assert [figure.signals.get("size") for figure in figures] == [size]


def test_drawing_without_an_extent_has_no_size() -> None:
    run = make_drawing_run("icon.png").replace('<wp:extent cx="914400" cy="914400"/>', "")

    figures = _figures(f"<w:p>{run}</w:p>")

    assert len(figures) == 1 and "size" not in figures[0].signals


def test_figure_in_a_table_cell_keeps_its_size() -> None:
    body = tbl([["Icon"]]).replace("Icon</w:t></w:r>", f"Icon</w:t></w:r>{make_drawing_run('icon.png', cx=ICON, cy=ICON)}")

    figures = _figures(body)

    assert [figure.signals.get("size") for figure in figures] == [{"cx": ICON, "cy": ICON}]
    assert figures[0].table_index == 0


def test_images_list_each_picture_file_once_with_its_md5() -> None:
    body = (
        f"<w:p>{make_drawing_run('icon.png', cx=ICON, cy=ICON)}</w:p>"
        f"<w:p>{make_drawing_run('icon.png', cx=WIDE, cy=TALL)}</w:p>"
        f"<w:p>{make_drawing_run('chart.gif')}</w:p>"
    )
    gif = b"GIF89a-synthetic"

    result = read_docx(build_docx(body, media={"icon.png": TINY_PNG, "chart.gif": gif}), LIMITS)

    assert sorted(result.images, key=lambda image: image.part) == [
        ExtractedImage("word/media/chart.gif", hashlib.md5(gif, usedforsecurity=False).hexdigest(), "image/gif"),
        ExtractedImage("word/media/icon.png", PNG_MD5, "image/png"),
    ]
