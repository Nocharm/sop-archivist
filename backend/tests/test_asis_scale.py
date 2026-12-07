"""최악 합성 묶음(N3-T5)에서 As-is 읽기 — `GET /api/bundles/{id}/asis`가 500ms 안 · 5MB 아래(N3-AC5, 로컬 sqlite). 같은 묶음에서
매핑도 잰다(N9-AC9의 서버 몫): 번호 묶음 1,300개를 한 번에 저장하고, 줄 몇 개를 따로 보낸 뒤 `GET …/mappings`가 500ms 안.
As-is 손질(N16)도 가장 큰 문서에서 잰다: 줄 나누기(뒤 줄 차례 밀기) · 묶음 서른 옮기기 · 되돌리기가 저마다 2초 안."""

import time

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from scripts.synthetic_worst import build_worst_asis_documents
from tests.sop_helpers import OWNER, create_bundle
from tests.perf_budget import scale_budget

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MAX_SECONDS = scale_budget(0.5)  # N3-AC5 — 배정 화면 첫 그림(G17 2초)의 몫
MAX_BYTES = 5 * 1024 * 1024
MIN_LINES, MIN_GROUPS = 7_000, 1_300  # G17 최악 규모
MAX_EDIT_SECONDS = scale_budget(2.0)  # 손질 한 번 — 문서의 줄을 모두 읽고 묶음을 다시 맞춘다(G17 2초)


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

    # As-is 손질: 가장 큰 문서의 첫 글 줄을 나누고(뒤 줄 차례를 민다), 묶음 서른을 한 묶음으로 옮기고(매핑 이동 포함), 둘 다 되돌린다
    big = max(visible, key=lambda document: sum(len(group["lines"]) for group in document["groups"]))
    doc_lines = [line for group in big["groups"] for line in group["lines"]]
    target = next(line for line in doc_lines if line["kind"] == "sentence" and " " in line["text"][5:])
    edits = [
        {"op": "split", "line_ids": [target["id"]], "at": target["text"].index(" ", 5) + 1},
        {"op": "key_pin", "group_ids": [group["id"] for group in big["groups"][20:50]], "value": "SYNTHETIC group", "confirm": True},
    ]
    edit_seconds = []
    for body in edits:
        state = client.get(f"/api/bundles/{bundle['id']}/asis", headers=OWNER).json()["documents"]
        last = next(document["last_edit_id"] for document in state if document["id"] == big["id"])
        revision = client.get(f"/api/bundles/{bundle['id']}", headers=OWNER).json()["revision"]
        started = time.perf_counter()
        done = client.post(
            f"/api/bundles/{bundle['id']}/asis/edits", headers=OWNER,
            json={"revision": revision, "document_id": big["id"], "base_edit_id": last, **body},
        )
        edit_seconds.append(time.perf_counter() - started)
        assert done.status_code == 200 and done.json()["applied"] and done.json()["changed"], done.text
    for _ in edits:
        state = client.get(f"/api/bundles/{bundle['id']}/asis", headers=OWNER).json()["documents"]
        last = next(document["last_edit_id"] for document in state if document["id"] == big["id"])
        revision = client.get(f"/api/bundles/{bundle['id']}", headers=OWNER).json()["revision"]
        started = time.perf_counter()
        undone = client.post(
            f"/api/bundles/{bundle['id']}/asis/undo", headers=OWNER,
            json={"revision": revision, "document_id": big["id"], "base_edit_id": last},
        )
        edit_seconds.append(time.perf_counter() - started)
        assert undone.status_code == 200, undone.text
    after = client.get(f"/api/bundles/{bundle['id']}/asis", headers=OWNER).json()["documents"]
    restored = next(document for document in after if document["id"] == big["id"])
    print(f"asis edit worst: doc_lines={len(doc_lines)} split/pin/undo/undo={[round(seconds, 3) for seconds in edit_seconds]}")  # noqa: T201 — 보고에 적을 숫자
    assert [group["key"] for group in restored["groups"]] == [group["key"] for group in big["groups"]]
    assert [line["id"] for group in restored["groups"] for line in group["lines"]] == [line["id"] for line in doc_lines]
    assert max(edit_seconds) < MAX_EDIT_SECONDS
