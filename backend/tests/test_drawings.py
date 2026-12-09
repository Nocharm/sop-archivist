"""도형 흐름도 PNG — 그리기(크기 상한 · 조작한 큰 값) · 목록과 PNG 엔드포인트(구성원만 · 없는 key 404)."""

from io import BytesIO
from time import perf_counter

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.drawing_image import MAX_HEIGHT, MAX_WIDTH, render_drawing_png
from app.sop.extract.docx_reader import read_docx
from app.sop.extract.drawing import MAX_ITEMS, SIGNAL_DRAWING
from app.sop.extract.types import ExtractResult
from tests.docx_factory import build_docx, make_canvas_run, make_flow_shape_xml, p
from tests.sop_helpers import ADMIN, OUTSIDER, OWNER, create_bundle
from tests.test_documents_api import DOCX_TYPE
from tests.test_sop_docx_reader import LIMITS


def _read(body: str) -> ExtractResult:
    return read_docx(build_docx(body), LIMITS)


def _drawing(body: str) -> dict:
    return next(block for block in _read(body).blocks if block.kind == "figure").signals[SIGNAL_DRAWING]


def test_render_draws_a_png_and_unknown_shapes_as_boxes() -> None:
    shapes = make_flow_shape_xml("cloudCallout", (0, 0, 1828800, 457200), "모르는 모양") + make_flow_shape_xml(
        "bentConnector3", (0, 457200, 914400, 457200), connector=True
    )
    drawing = _drawing(f"<w:p>{make_canvas_run(shapes)}</w:p>")

    image = Image.open(BytesIO(render_drawing_png(drawing)))

    assert image.format == "PNG"
    assert image.size == (round(4114800 / 9525 * 1.4) + 16, round(3429000 / 9525 * 1.4) + 16)
    assert image.convert("L").crop((8, 8, 20, 20)).getextrema()[0] < 128


def test_render_rejects_a_drawing_without_size() -> None:
    with pytest.raises(ValueError):
        render_drawing_png({"w": 0, "h": 100, "items": []})


def test_huge_canvas_stays_within_limits() -> None:
    shapes = "".join(
        make_flow_shape_xml("rect", ((index % 20) * 600000, (index // 20) * 300000, 500000, 200000), f"상자 {index}")
        for index in range(MAX_ITEMS + 100)
    )
    drawing = _drawing(f"<w:p>{make_canvas_run(shapes)}</w:p>")

    started = perf_counter()
    image = Image.open(BytesIO(render_drawing_png(drawing)))

    assert len(drawing["items"]) == MAX_ITEMS
    assert image.width <= MAX_WIDTH and image.height <= MAX_HEIGHT
    assert perf_counter() - started < 10


def test_render_ignores_huge_line_widths_and_text_sizes() -> None:
    item = {
        "geom": "rect", "x": 0, "y": 0, "w": 914400, "h": 457200, "rot": 0, "fh": False, "fv": False, "line": True,
        "lw": 10**12, "head": "", "tail": "triangle", "conn": False, "text": "가" * 300, "sz": 10**9,
    }
    drawing = {"w": 914400, "h": 457200, "items": [item, {**item, "geom": "line", "conn": True, "text": ""}]}

    started = perf_counter()
    image = Image.open(BytesIO(render_drawing_png(drawing)))

    assert image.format == "PNG"
    assert perf_counter() - started < 5


# --- 엔드포인트 ---


@pytest.fixture(autouse=True)
def _enforce(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    from tests.access_helpers import add_grant

    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    """추출을 자식 프로세스 없이 이 프로세스에서 돌린다(test_documents_api와 같다)."""

    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_drawings_list_and_png_serve_members_only(client: TestClient) -> None:
    bundle = create_bundle(client)
    data = build_docx(p("본문 문장이다.") + f"<w:p>{make_canvas_run()}</w:p>")
    uploaded = client.post(
        f"/api/bundles/{bundle['id']}/documents", data={"side": "asis"},
        files={"file": ("SYNTHETIC_SOP-QC-00077_flow.docx", data, DOCX_TYPE)}, headers=OWNER,
    )
    assert uploaded.status_code == 201, uploaded.text
    document_id = uploaded.json()["document"]["id"]
    base = f"/api/documents/{document_id}/drawings"

    listed = client.get(base, headers=OWNER)
    rows = listed.json()
    png = client.get(f"{base}/{rows[0]['key']}.png", headers=OWNER)

    assert listed.status_code == 200 and len(rows) == 1
    assert set(rows[0]) == {"key", "xml_path", "index", "w", "h"} and rows[0]["index"] == 0
    assert rows[0]["w"] > 0 and rows[0]["h"] > 0
    assert png.status_code == 200 and png.headers["content-type"] == "image/png"
    assert png.content.startswith(b"\x89PNG\r\n\x1a\n")
    assert png.headers["cache-control"] == "no-store" and png.headers["x-content-type-options"] == "nosniff"
    missing = client.get(f"{base}/9999.png", headers=OWNER)
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "drawing_not_found")
    for headers in (OUTSIDER, ADMIN):  # 구성원이 아니면 관리자도 404
        assert client.get(base, headers=headers).status_code == 404
        assert client.get(f"{base}/{rows[0]['key']}.png", headers=headers).status_code == 404


@pytest.mark.usefixtures("inline_extract")
def test_document_without_drawings_lists_nothing(client: TestClient) -> None:
    bundle = create_bundle(client)
    uploaded = client.post(
        f"/api/bundles/{bundle['id']}/documents", data={"side": "asis"},
        files={"file": ("SYNTHETIC_SOP-QC-00078_plain.docx", build_docx(p("글만 있다.")), DOCX_TYPE)}, headers=OWNER,
    )

    assert client.get(f"/api/documents/{uploaded.json()['document']['id']}/drawings", headers=OWNER).json() == []
