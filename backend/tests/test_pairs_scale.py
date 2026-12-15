"""최악 합성 묶음(G17 — As-is 문단 1,300개 넘게)에서 차례대로 짝지어 보내기(op pairs) 한 번의 시간 — 창이 1,300짝을 한 저장으로 보낼 때.
짝마다 flush하지 않는다(설계 2026-12-15 pair-send §3). 보고에 적을 숫자를 찍는다."""

import time

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from scripts.synthetic_worst import build_worst_documents
from tests.perf_budget import scale_budget, start_clock
from tests.sop_helpers import OWNER, create_bundle, get_bundle

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
N_PAIRS = 1_300
SAVE_SECONDS = scale_budget(2.0)  # 1,300짝 저장 한 번 — 행 1,300개 쓰기 · 기록 한 줄 · 예시 새로 고침(맥 0.72초, 2026-12-15)
UNDO_SECONDS = scale_budget(1.0)  # 그 저장의 되돌리기 한 번(맥 0.17초)


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _visible_ids(client: TestClient, bundle_id: int, side: str) -> list[int]:
    documents = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": side}, headers=OWNER).json()["documents"]
    return [paragraph["id"] for document in documents for paragraph in document["paragraphs"] if not paragraph["hidden"]]


@pytest.mark.usefixtures("inline_extract")
def test_pairs_on_the_worst_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]
    for demo in build_worst_documents():
        response = client.post(
            f"/api/bundles/{bundle_id}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    asis, tobe = _visible_ids(client, bundle_id, "asis"), _visible_ids(client, bundle_id, "tobe")
    assert len(asis) >= N_PAIRS and len(tobe) >= N_PAIRS
    items = [{"sources": [{"kind": "paragraph", "id": source}], "targets": [{"kind": "paragraph", "id": target}]} for source, target in zip(asis[:N_PAIRS], tobe[:N_PAIRS], strict=True)]
    body = {"revision": get_bundle(client, bundle_id)["revision"], "ops": [{"op": "pairs", "mode": "set", "items": items}]}

    started = start_clock()
    response = client.post(f"/api/bundles/{bundle_id}/mappings/save", json=body, headers=OWNER)
    save_seconds = time.perf_counter() - started

    assert response.status_code == 200, response.text
    assert len(response.json()["rows_changed"]) == N_PAIRS

    started = start_clock()
    undone = client.post(f"/api/bundles/{bundle_id}/mappings/undo", json={"revision": response.json()["revision"]}, headers=OWNER)
    undo_seconds = time.perf_counter() - started

    assert undone.status_code == 200, undone.text
    assert len(undone.json()["rows_deleted"]) == N_PAIRS
    print(f"pairs worst: pairs={N_PAIRS} save={save_seconds:.3f}s undo={undo_seconds:.3f}s")  # noqa: T201 — 보고에 적을 숫자
    assert save_seconds < SAVE_SECONDS and undo_seconds < UNDO_SECONDS
