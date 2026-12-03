"""최악 합성 묶음(G17 — As-is 번호 묶음 1,310개, To-be 40문서 · 섹션 1,500개)에서 바뀌지 않음 전체 계산(N10-T4 · N10-R4): 매핑 행 전부의
판정이 1초 안 [D]. 묶음마다 제 섹션으로 보낸 행 1,300여 개 + 문서째 Chapter로 보낸 행 + 줄 자신의 행. 보고에 적을 숫자를 찍는다."""

import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Bundle, Mapping
from app.sop.unchanged import judge_rows
from scripts.synthetic_worst import build_worst_documents
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER, create_bundle

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_GROUPS = 1_300
JUDGE_SECONDS = 1.0  # 매핑 행 전부의 판정(N10-R4 [D])


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_unchanged_on_the_worst_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]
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
    chapters = [node["id"] for document in tobe for node in document["nodes"] if node["level"] == "chapter"] or sections
    assert len(groups) >= MIN_GROUPS

    # 묶음마다 제 섹션(차례로 돌려 가며), 문서째 Chapter 하나, 문서마다 줄 하나는 다른 섹션 — 저장 흐름을 1,300번 돌지 않게 행을 바로 넣는다
    def build_rows() -> list[Mapping]:
        rows = [
            Mapping(bundle_id=bundle_id, source_kind="group", source_id=group["id"], target_kind="node",
                    target_node_id=sections[at % len(sections)], position=0, origin="human", created_by="qa.member", updated_by="qa.member")
            for at, group in enumerate(groups)
        ]
        for at, document in enumerate(asis):
            rows.append(Mapping(bundle_id=bundle_id, source_kind="document", source_id=document["id"], target_kind="node",
                                target_node_id=chapters[at % len(chapters)], position=0, origin="human", created_by="qa.member", updated_by="qa.member"))
            line = next(group for group in document["groups"] if group["n_content_lines"] >= 2)["lines"][0]["id"]
            rows.append(Mapping(bundle_id=bundle_id, source_kind="line", source_id=line, target_kind="node",
                                target_node_id=sections[-1 - at], position=0, origin="human", created_by="qa.member", updated_by="qa.member"))
        return rows

    async def insert(session: AsyncSession) -> int:
        rows = build_rows()
        session.add_all(rows)
        await session.commit()
        return len(rows)

    n_rows = run_in_session(insert)

    async def judge(session: AsyncSession) -> tuple[float, int, int]:
        bundle = await session.get(Bundle, bundle_id)
        assert bundle is not None
        rows = list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id)))
        started = time.perf_counter()
        states = await judge_rows(session, bundle_id, bundle.output_lang, rows, rows)
        seconds = time.perf_counter() - started
        found = [state for state in states.values() if state is not None]
        return seconds, sum(1 for state in found if state.effective == "same"), sum(state.judgement.total for state in found)

    async def judge_documents(session: AsyncSession) -> tuple[float, int]:
        """묶음 행이 없을 때 — 문서째 Chapter로 보낸 행이 문서의 줄 전부를 견준다(가장 긴 한 행)."""
        rows = list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.source_kind != "group")))
        started = time.perf_counter()
        states = await judge_rows(session, bundle_id, "ko", rows, rows)
        return time.perf_counter() - started, sum(state.judgement.total for state in states.values() if state is not None)

    run_in_session(judge)  # 첫 질의의 준비(문장 캐시)를 재지 않는다
    judge_seconds, n_same, n_lines = run_in_session(judge)
    documents_seconds, document_lines = run_in_session(judge_documents)
    started = time.perf_counter()
    response = client.get(f"/api/bundles/{bundle_id}/mappings", headers=OWNER)
    read_seconds = time.perf_counter() - started
    assert response.status_code == 200
    print(  # noqa: T201 — 보고에 적을 숫자
        f"unchanged worst: groups={len(groups)} rows={n_rows} judged_lines={n_lines} same={n_same} "
        f"judge={judge_seconds:.3f}s mappings_read={read_seconds:.3f}s bytes={len(response.content)} "
        f"documents_only: judged_lines={document_lines} judge={documents_seconds:.3f}s"
    )
    assert sum(1 for row in response.json()["rows"] if row["unchanged"] is not None) == n_rows
    assert judge_seconds < JUDGE_SECONDS and documents_seconds < JUDGE_SECONDS
