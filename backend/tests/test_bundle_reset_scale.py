"""최악 합성 묶음(G17)에서 Bundle 초기화와 그 되돌리기 — 문단과 줄이 모두 매핑된 5,140행이 한 번에 비고 그대로 돌아온다. 질의 매개변수 상한도 여기서 넘는지 본다.
문단까지 돌리는 단계는 손질한 문서를 다시 파싱한다."""

import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import DocLine, Document, Mapping
from scripts.synthetic_worst import build_worst_documents
from tests.access_helpers import run_in_session
from tests.perf_budget import scale_budget, start_clock
from tests.sop_helpers import OWNER, create_bundle
from tests.test_pairs_scale import DOCX_TYPE, _visible_ids, inline_extract  # noqa: F401 -- 고정물을 쓴다

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

RESET_SECONDS = scale_budget(1.0)  # 맥 0.16초(2026-12-29)
UNDO_SECONDS = scale_budget(5.0)  # 맥 1.5초
STRUCTURE_SECONDS = scale_budget(10.0)


def _read_rows(bundle_id: int) -> list[tuple[object, ...]]:
    async def read(session: AsyncSession) -> list[tuple[object, ...]]:
        columns = [column for column in Mapping.__table__.c if column.name not in ("updated_at", "updated_by")]
        return [tuple(row) for row in await session.execute(select(*columns).where(Mapping.bundle_id == bundle_id).order_by(Mapping.id))]

    return run_in_session(read)


@pytest.mark.usefixtures("inline_extract")
def test_reset_and_undo_on_the_worst_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]
    for demo in build_worst_documents():
        response = client.post(
            f"/api/bundles/{bundle_id}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    asis, tobe = _visible_ids(client, bundle_id, "asis"), _visible_ids(client, bundle_id, "tobe")

    async def fill(session: AsyncSession) -> None:
        lines = await session.scalars(
            select(DocLine.id).join(Document, Document.id == DocLine.document_id)
            .where(Document.bundle_id == bundle_id, Document.side == "asis", DocLine.hidden.is_(False)).order_by(DocLine.id)
        )
        sources = [*(("paragraph", source) for source in asis), *(("line", source) for source in lines)]
        await session.execute(insert(Mapping), [
            {
                "bundle_id": bundle_id, "source_kind": kind, "source_id": source, "target_kind": "paragraph",
                "target_paragraph_id": tobe[at % len(tobe)], "justification_extra": "Moved to the common WI.", "change_summary": "Reworded.",
                "change_summary_source": "manual", "origin": "human", "created_by": "qa.member", "updated_by": "qa.member",
            }
            for at, (kind, source) in enumerate(sources)
        ])
        await session.commit()

    run_in_session(fill)
    before = _read_rows(bundle_id)
    assert len(before) > 5_000

    path = f"/api/bundles/{bundle_id}/mappings"
    started = start_clock()
    counts = client.get(f"/api/bundles/{bundle_id}/reset", headers=OWNER)
    count_seconds = time.perf_counter() - started
    started = start_clock()
    done = client.post(f"/api/bundles/{bundle_id}/reset", json={"revision": counts.json()["revision"], "level": "mappings"}, headers=OWNER)
    reset_seconds = time.perf_counter() - started
    assert done.status_code == 200, done.text
    assert counts.json()["mappings"] == len(before) and _read_rows(bundle_id) == []

    started = start_clock()
    undone = client.post(f"{path}/undo", json={"revision": done.json()["revision"]}, headers=OWNER)
    undo_seconds = time.perf_counter() - started
    assert undone.status_code == 200, undone.text
    assert _read_rows(bundle_id) == before
    print(f"reset worst: rows={len(before)} count={count_seconds:.3f}s reset={reset_seconds:.3f}s undo={undo_seconds:.3f}s")  # noqa: T201 — 보고에 적을 숫자
    assert reset_seconds < RESET_SECONDS and undo_seconds < UNDO_SECONDS

    # 문단까지 — 두 쪽 첫 문서의 문단 하나씩을 앞에 붙이고(두 문서를 다시 파싱하게) 모두 되돌린다
    for side in ("asis", "tobe"):
        document = client.get(f"/api/bundles/{bundle_id}/paragraphs?side={side}", headers=OWNER).json()["documents"][0]
        joined = document["paragraphs"][3]["id"]
        edit = client.post(f"/api/bundles/{bundle_id}/paragraph-edits", headers=OWNER, json={
            "base_revision": client.get(f"/api/bundles/{bundle_id}", headers=OWNER).json()["revision"], "document_id": document["id"],
            "op": "attach_up", "line_ids": [line["id"] for line in document["lines"] if line["paragraph_id"] == joined], "confirm": True,
            "payload": {},
        })
        assert edit.status_code == 200 and edit.json()["applied"], edit.text
    kept = _read_rows(bundle_id)
    seconds = []
    counts = client.get(f"/api/bundles/{bundle_id}/reset", headers=OWNER).json()
    assert counts["edits"] >= 2
    for path, body in (("reset", {"level": "all"}), ("reset/undo", {})):
        revision = client.get(f"/api/bundles/{bundle_id}", headers=OWNER).json()["revision"]
        started = start_clock()
        out = client.post(f"/api/bundles/{bundle_id}/{path}", json={"revision": revision, **body}, headers=OWNER)
        seconds.append(time.perf_counter() - started)
        assert out.status_code == 200, out.text
        if path == "reset":
            assert _read_rows(bundle_id) == []
    assert _read_rows(bundle_id) == kept
    print(f"reset worst, structure too: reset={seconds[0]:.3f}s undo={seconds[1]:.3f}s")  # noqa: T201
    assert max(seconds) < STRUCTURE_SECONDS
