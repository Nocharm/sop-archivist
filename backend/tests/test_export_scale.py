"""최악 합성 묶음(G17 — As-is 약 8,000줄 · 번호 묶음 1,310개, To-be 40문서 · 섹션 1,500개)에서 결과 Excel — 미리보기 응답과
.xlsx 만들기를 잰다(인계에 기준 숫자는 없다 — 보고에 적을 숫자만 찍는다). 미리보기는 시트마다 500행까지다."""

import time
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.sheet_model import MAX_PREVIEW_ROWS
from scripts.synthetic_worst import build_worst_documents
from tests.sop_helpers import OWNER, create_bundle, get_bundle

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_GROUPS = 1_300
CHUNKS = 9  # 번호 묶음을 나눠 보낼 섹션 수(한 저장의 op 상한 10 — 하나는 줄 갈라짐에 쓴다)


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
