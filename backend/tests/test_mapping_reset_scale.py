"""최악 합성 묶음(G17)에서 매핑 초기화와 그 되돌리기 — 문단과 줄이 모두 매핑된 5,140행이 한 번에 비고 그대로 돌아온다. 질의 매개변수 상한도 여기서 넘는지 본다."""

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
    counts = client.get(f"{path}/reset", headers=OWNER)
    count_seconds = time.perf_counter() - started
    started = start_clock()
    done = client.post(f"{path}/reset", json={"revision": counts.json()["revision"]}, headers=OWNER)
    reset_seconds = time.perf_counter() - started
    assert done.status_code == 200, done.text
    assert done.json()["mappings"] == len(before) and _read_rows(bundle_id) == []

    started = start_clock()
    undone = client.post(f"{path}/undo", json={"revision": done.json()["revision"]}, headers=OWNER)
    undo_seconds = time.perf_counter() - started
    assert undone.status_code == 200, undone.text
    assert _read_rows(bundle_id) == before
    print(f"reset worst: rows={len(before)} count={count_seconds:.3f}s reset={reset_seconds:.3f}s undo={undo_seconds:.3f}s")  # noqa: T201 — 보고에 적을 숫자
    assert reset_seconds < RESET_SECONDS and undo_seconds < UNDO_SECONDS
