"""최악 합성 묶음(N3-T5)에서 문단 읽기 — `GET /api/bundles/{id}/paragraphs?side=asis`가 500ms 안 · 5MB 아래(N3-AC5, 로컬 sqlite). 같은 묶음에서
매핑도 잰다(N9-AC9의 서버 몫): 문단 1,300여 개를 한 번에 저장하고, 줄 몇 개를 따로 보낸 뒤 `GET …/mappings`가 500ms 안.
문단 조작(스텝 4)의 시간은 그 스텝의 시험이 잰다."""

import time

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from scripts.synthetic_worst import build_worst_asis_documents
from tests.perf_budget import scale_budget
from tests.sop_helpers import OWNER, create_bundle

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MAX_SECONDS = scale_budget(0.5)  # N3-AC5 — 배정 화면 첫 그림(G17 2초)의 몫
MAX_BYTES = 5 * 1024 * 1024
MIN_LINES, MIN_PARAGRAPHS = 7_000, 1_300  # G17 최악 규모


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_paragraphs_of_the_worst_bundle_are_fast_and_small(client: TestClient) -> None:
    bundle = create_bundle(client)
    for demo in build_worst_asis_documents():
        response = client.post(
            f"/api/bundles/{bundle['id']}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    # Split을 만들 두 번째 대상 — 같은 파서라 As-is 문서 하나를 To-be로도 올린다(N/A 대상을 없앤 뒤, 사용자 결정 2026-12-10)
    first = build_worst_asis_documents()[0]
    response = client.post(
        f"/api/bundles/{bundle['id']}/documents", data={"side": "tobe"},
        files={"file": (f"TOBE_{first.file_name}", first.build(), DOCX_TYPE)}, headers=OWNER,
    )
    assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    url = f"/api/bundles/{bundle['id']}/paragraphs?side=asis"
    client.get(url, headers=OWNER)  # 첫 질의의 준비(문장 캐시)를 재지 않는다

    started = time.perf_counter()
    response = client.get(url, headers=OWNER)
    seconds, size = time.perf_counter() - started, len(response.content)
    assert response.status_code == 200
    documents = response.json()["documents"]
    n_lines = sum(len(document["lines"]) for document in documents)
    n_paragraphs = sum(len(document["paragraphs"]) for document in documents)
    print(f"paragraphs worst: lines={n_lines} paragraphs={n_paragraphs} seconds={seconds:.3f} bytes={size}")  # noqa: T201 — 보고에 적을 숫자
    assert n_lines >= MIN_LINES and n_paragraphs >= MIN_PARAGRAPHS
    assert seconds < MAX_SECONDS and size < MAX_BYTES

    # 매핑: 보이는 문단 전부를 한 요청으로(여러 개 고르기), 문서마다 줄 하나를 따로 — 그 문단들만 줄을 읽어 푼다
    paragraphs = [
        {"kind": "paragraph", "id": paragraph["id"]} for document in documents for paragraph in document["paragraphs"] if not paragraph["hidden"]
    ]
    lines = [
        {"kind": "line", "id": next(line["id"] for line in document["lines"] if line["kind"] == "sentence" and not line["hidden"] and not line["is_head"])}
        for document in documents
    ]
    tobe = client.get(f"/api/bundles/{bundle['id']}/paragraphs?side=tobe", headers=OWNER).json()["documents"]
    target = next(paragraph["id"] for paragraph in tobe[0]["paragraphs"] if not paragraph["hidden"])
    revision = client.get(f"/api/bundles/{bundle['id']}", headers=OWNER).json()["revision"]
    started = time.perf_counter()
    saved = client.post(
        f"/api/bundles/{bundle['id']}/mappings/save", headers=OWNER,
        json={"revision": revision, "ops": [
            {"op": "set", "sources": paragraphs, "targets": [{"kind": "deleted"}]},
            {"op": "set", "sources": lines, "targets": [{"kind": "paragraph", "id": target}]},
        ]},
    )
    save_seconds = time.perf_counter() - started
    assert saved.status_code == 200, saved.text
    started = time.perf_counter()
    mapped = client.get(f"/api/bundles/{bundle['id']}/mappings", headers=OWNER)
    read_seconds = time.perf_counter() - started
    progress = mapped.json()["progress"]
    print(f"mappings worst: save={save_seconds:.3f}s read={read_seconds:.3f}s bytes={len(mapped.content)} progress={progress}")  # noqa: T201 — 보고에 적을 숫자
    assert progress["paragraphs"] >= MIN_PARAGRAPHS and progress["split"] + progress["assigned"] == progress["paragraphs"]
    assert progress["split"] >= 1
    assert read_seconds < MAX_SECONDS
