"""최악 합성 묶음(G17 — As-is 약 8,000줄 · 번호 묶음 1,310개, To-be 40문서 · 섹션 1,500개)에서 결과 Excel — 미리보기 응답과
.xlsx 만들기를 잰다(인계에 기준 숫자는 없다 — 보고에 적을 숫자만 찍는다). 미리보기는 시트마다 500행까지다.

한 섹션(1,500줄)에 300구간이 간 경우는 순수 행 짓기로 시간 · 글 크기 상한을 본다 — 행마다 섹션 전부를 더함으로 싣던 때(검토 지적: 1.6초 ·
980만 자)로 돌아가지 않게."""

import time
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.sop import ingest
from app.sop.sheet_model import build_preview_sheet
from app.sop.export_rows import (
    BundleSnapshot,
    SnapDocument,
    SnapGroup,
    SnapLine,
    SnapMapping,
    SnapNode,
    build_restructuring_rows,
    build_restructuring_sheet,
)
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.sheet_model import MAX_PREVIEW_ROWS
from app.sop.unchanged_rules import make_compare_line
from scripts.synthetic_worst import build_worst_documents
from tests.sop_helpers import OWNER, create_bundle, get_bundle
from tests.perf_budget import scale_budget

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_GROUPS = 1_300
CHUNKS = 9  # 번호 묶음을 나눠 보낼 섹션 수(한 저장의 op 상한 10 — 하나는 줄 갈라짐에 쓴다)
SECTION_LINES, RUNS, RUN_LINES = 1_500, 300, 5  # 한 섹션의 줄 수 · 그 섹션으로 간 구간(묶음) 수 · 구간마다 줄 수
MAX_ROWS_SECONDS = scale_budget(1.5)  # 300행 짓기 상한(초) — 고친 뒤 직렬 약 0.5초(-n auto 부하에서 두 배쯤), 고치기 전 직렬 3.0초
MAX_ROW_CHARS = 2_000  # 한 행 Change summary 글 상한 — 제 줄 다섯과 그 사이 줄만(고치기 전 한 행에 섹션 전부 약 3만 자)
MAX_PREVIEW_BYTES = 1_000_000  # 미리보기 Restructuring JSON 상한(바이트) — 고치기 전 980만 자
NOUNS = ("chamber", "nozzle", "pan", "door", "filter", "valve", "sensor", "tray", "lid", "hose", "pump")


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_export_of_the_worst_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client, default_justification="Synthetic worst case.")["id"]
    for demo in build_worst_documents():
        response = client.post(
            f"/api/bundles/{bundle_id}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    asis = client.get(f"/api/bundles/{bundle_id}/asis", headers=OWNER).json()["documents"]
    tobe = client.get(f"/api/bundles/{bundle_id}/tobe", headers=OWNER).json()["documents"]
    groups = [group for document in asis for group in document["groups"]]
    sections = [node["id"] for document in tobe for node in document["nodes"] if node["is_section"]]
    assert len(groups) >= MIN_GROUPS
    # 묶음을 섹션 아홉으로 나눠 보내고(첫 덩이는 1:다), 문서마다 줄 하나는 Deleted로 갈라 둔다
    size = len(groups) // CHUNKS + 1
    ops = [
        {
            "op": "set", "sources": [{"kind": "group", "id": group["id"]} for group in groups[start:start + size]],
            "targets": [{"kind": "node", "node_id": node_id} for node_id in sections[index * 7:index * 7 + (2 if index == 0 else 1)]],
        }
        for index, start in enumerate(range(0, len(groups), size))
    ]
    lines = [
        {"kind": "line", "id": next(group for group in document["groups"] if group["n_content_lines"] >= 2)["lines"][0]["id"]}
        for document in asis
    ]
    ops.append({"op": "set", "sources": lines, "targets": [{"kind": "deleted"}]})
    saved = client.post(
        f"/api/bundles/{bundle_id}/mappings/save", headers=OWNER,
        json={"revision": get_bundle(client, bundle_id)["revision"], "ops": ops},
    )
    assert saved.status_code == 200, saved.text
    client.get(f"/api/bundles/{bundle_id}/export/preview", headers=OWNER)  # 첫 질의의 준비(문장 캐시)를 재지 않는다

    started = time.perf_counter()
    preview = client.get(f"/api/bundles/{bundle_id}/export/preview", headers=OWNER)
    preview_seconds = time.perf_counter() - started
    started = time.perf_counter()
    download = client.get(f"/api/bundles/{bundle_id}/export.xlsx", headers=OWNER)
    file_seconds = time.perf_counter() - started

    assert preview.status_code == 200 and download.status_code == 200
    sheets = {sheet["name"]: sheet for sheet in preview.json()["sheets"]}
    restructuring = sheets["Restructuring"]
    book = load_workbook(BytesIO(download.content), read_only=True)
    print(  # noqa: T201 — 보고에 적을 숫자
        f"export worst: groups={len(groups)} rows={restructuring['total']} preview={preview_seconds:.3f}s "
        f"preview_bytes={len(preview.content)} xlsx={file_seconds:.3f}s xlsx_bytes={len(download.content)}"
    )
    assert len(restructuring["rows"]) == MAX_PREVIEW_ROWS < restructuring["total"]
    assert restructuring["total"] >= len(groups) and book["Restructuring"].max_row == restructuring["total"] + 1


def _section_line(index: int) -> str:
    return f"Step {index}: wipe the {NOUNS[index % len(NOUNS)]} unit {index} with a dry cloth and log reading {index * 7}."


def test_many_runs_into_one_large_section_stay_small_and_fast() -> None:
    # 한 To-be 섹션(마디 제목 + 1,500줄)에 묶음 300개(줄 다섯)가 바뀜으로 간다 — 넷에 하나는 줄 하나만, 다섯째마다 줄 전부를 고쳐 닻이 없다
    node = SnapNode(900, 20, None, "chapter", "Chapter 9", (9,))
    tobe = SnapDocument(id=20, side="tobe", status="ready", kind="WI", doc_no="WI-QA-0900", version="1", title="Big", file_name="SYNTHETIC_big.docx")
    section = (
        make_compare_line(None, "en", "Cleaning and logging", node_id=900),
        *(make_compare_line(10_000 + index, "en", _section_line(index), node_id=900) for index in range(SECTION_LINES)),
    )
    groups = []
    for run in range(RUNS):
        texts = [_section_line(run * RUN_LINES + offset) for offset in range(RUN_LINES)]
        edited = range(RUN_LINES) if run % 5 == 4 else (2,)
        texts = [text.replace("wipe", "clean") if offset in edited else text for offset, text in enumerate(texts)]
        lines = tuple(
            SnapLine(id=run * 100 + offset + 1, kind="sentence", lang="en", text=text, number_hidden_len=0, is_noise=False)
            for offset, text in enumerate(texts)
        )
        groups.append(SnapGroup(id=100_000 + run, key=f"{run + 1}.1", lines=lines))
    asis = SnapDocument(
        id=10, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0900", version="1", title="", file_name="SYNTHETIC_asis.docx",
        groups=tuple(groups),
    )
    shot = BundleSnapshot(
        bundle_id=1, code="BND-0001", title="SYNTHETIC big section", output_lang="en", default_justification="", documents=(asis, tobe),
        nodes={900: node}, tobe_lines={900: section},
        mappings=tuple(SnapMapping(run + 1, "group", group.id, "node", 900, 0, unchanged_state="changed") for run, group in enumerate(groups)),
    )

    started = time.perf_counter()
    rows = build_restructuring_rows(shot)
    seconds = time.perf_counter() - started
    sizes = [len(row.cells[7].text) for row in rows]
    preview_bytes = len(build_preview_sheet(build_restructuring_sheet(rows), MAX_PREVIEW_ROWS, None).model_dump_json())
    print(  # noqa: T201 — 보고에 적을 숫자
        f"one section: rows={len(rows)} seconds={seconds:.3f} summary_chars={sum(sizes)} max_row_chars={max(sizes)} preview_bytes={preview_bytes}"
    )

    assert len(rows) == RUNS and all(sizes)
    assert seconds < MAX_ROWS_SECONDS and max(sizes) < MAX_ROW_CHARS and preview_bytes < MAX_PREVIEW_BYTES
    assert "Cleaning and logging" not in rows[0].cells[7].text  # 섹션 제목 · 다른 묶음의 줄은 싣지 않는다
    assert [piece.kind for piece in rows[0].cells[7].segments or ()] == ["same", "del", "add", "same"]
