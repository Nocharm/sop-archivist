"""최악 합성 묶음(N3-T5)에서 As-is 읽기 — `GET /api/bundles/{id}/asis`가 500ms 안 · 5MB 아래(N3-AC5, 로컬 sqlite). 같은 묶음에서
매핑도 잰다(N9-AC9의 서버 몫): 번호 묶음 1,300개를 한 번에 저장하고, 줄 몇 개를 따로 보낸 뒤 `GET …/mappings`가 500ms 안."""

import time

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from scripts.synthetic_worst import build_worst_asis_documents
from tests.sop_helpers import OWNER, create_bundle

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MAX_SECONDS = 0.5  # N3-AC5 — 배정 화면 첫 그림(G17 2초)의 몫
MAX_BYTES = 5 * 1024 * 1024
MIN_LINES, MIN_GROUPS = 7_000, 1_300  # G17 최악 규모


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_asis_of_the_worst_bundle_is_fast_and_small(client: TestClient) -> None:
    bundle = create_bundle(client)
    for demo in build_worst_asis_documents():
        response = client.post(
            f"/api/bundles/{bundle['id']}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    client.get(f"/api/bundles/{bundle['id']}/asis", headers=OWNER)  # 첫 질의의 준비(문장 캐시)를 재지 않는다

    timings, sizes = [], []
    for hidden in ("", "?with_hidden=1"):
        started = time.perf_counter()
        response = client.get(f"/api/bundles/{bundle['id']}/asis{hidden}", headers=OWNER)
        timings.append(time.perf_counter() - started)
        sizes.append(len(response.content))
        assert response.status_code == 200

    documents = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"]
    n_groups = sum(document["counts"]["groups"] for document in documents)
    asis = client.get(f"/api/bundles/{bundle['id']}/asis?with_hidden=1", headers=OWNER).json()["documents"]
    n_lines = sum(len(group["lines"]) for document in asis for group in document["groups"])
    print(f"asis worst: lines={n_lines} groups={n_groups} seconds={timings} bytes={sizes}")  # noqa: T201 — 보고에 적을 숫자
    assert n_lines >= MIN_LINES and n_groups >= MIN_GROUPS
    assert timings[0] < MAX_SECONDS and sizes[0] < MAX_BYTES

    # 매핑: 모든 번호 묶음을 한 요청으로(여러 개 고르기), 문서마다 줄 하나를 따로 — 그 묶음들만 줄을 읽어 푼다
    visible = client.get(f"/api/bundles/{bundle['id']}/asis", headers=OWNER).json()["documents"]
    groups = [{"kind": "group", "id": group["id"]} for document in visible for group in document["groups"]]
    lines = [
        {"kind": "line", "id": next(group for group in document["groups"] if group["n_content_lines"] >= 2)["lines"][0]["id"]}
        for document in visible
    ]
    revision = client.get(f"/api/bundles/{bundle['id']}", headers=OWNER).json()["revision"]
    started = time.perf_counter()
    saved = client.post(
        f"/api/bundles/{bundle['id']}/mappings/save", headers=OWNER,
        json={"revision": revision, "ops": [
            {"op": "set", "sources": groups, "targets": [{"kind": "na"}]},
            {"op": "set", "sources": lines, "targets": [{"kind": "deleted"}]},
        ]},
    )
    save_seconds = time.perf_counter() - started
    assert saved.status_code == 200, saved.text
    started = time.perf_counter()
    mapped = client.get(f"/api/bundles/{bundle['id']}/mappings", headers=OWNER)
    read_seconds = time.perf_counter() - started
    progress = mapped.json()["progress"]
    print(f"mappings worst: save={save_seconds:.3f}s read={read_seconds:.3f}s bytes={len(mapped.content)} progress={progress}")  # noqa: T201 — 보고에 적을 숫자
    assert progress["groups"] >= MIN_GROUPS and progress["split"] + progress["assigned"] == progress["groups"]
    assert progress["split"] >= 1
    assert read_seconds < MAX_SECONDS
