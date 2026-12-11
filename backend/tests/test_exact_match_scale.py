"""최악 합성 묶음(G17 — As-is 문단 1,300개 넘게, To-be 40문서 · 문단 1,500개 넘게)에서 Batch 목록(GET /exact-matches)의 시간 — 복잡 묶음
(As-is 9 · To-be 9)보다 크다. 화면은 Batch 탭을 열 때와 revision이 바뀔 때마다 묻는다(즉시). 보고에 적을 숫자를 찍는다."""

import time

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from scripts.synthetic_worst import build_worst_documents
from tests.sop_helpers import OWNER, create_bundle
from tests.perf_budget import scale_budget, start_clock

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_PARAGRAPHS = 1_300
LIST_SECONDS = scale_budget(1.0)  # 목록 한 번 — 문단마다 해시 한 번이라 묶음 크기에 곧게 는다


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_exact_matches_on_the_worst_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]
    for demo in build_worst_documents():
        response = client.post(
            f"/api/bundles/{bundle_id}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    asis = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": "asis"}, headers=OWNER).json()["documents"]
    assert sum(1 for document in asis for paragraph in document["paragraphs"] if not paragraph["hidden"]) >= MIN_PARAGRAPHS
    url = f"/api/bundles/{bundle_id}/exact-matches"
    client.get(url, headers=OWNER)  # 첫 질의의 준비(문장 캐시)를 재지 않는다

    started = start_clock()
    response = client.get(url, headers=OWNER)
    seconds = time.perf_counter() - started

    assert response.status_code == 200, response.text
    counts = response.json()["counts"]
    print(f"exact matches worst: candidates={counts['candidates']} ambiguous={counts['ambiguous']} list={seconds:.3f}s")  # noqa: T201 — 보고에 적을 숫자
    assert seconds < LIST_SECONDS
