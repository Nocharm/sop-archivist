"""최악 합성 묶음(G17 — As-is 문단 1,300여 개, To-be 40문서 · 섹션 1,500개)에서 바뀌지 않음 전체 계산(N10-T4 · N10-R4): 매핑 행 전부의
판정이 1초 안 [D]. 문단마다 제 To-be 문단으로 보낸 행 1,300여 개 + 문서째 To-be 문단으로 보낸 행 + 줄 자신의 행, 그리고 As-is 문단 전부를 가장
큰 To-be 문단 하나(보이는 줄 1,500여 개)로 보낸 경우. 보고에 적을 숫자를 찍는다."""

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
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import STYLES
from tests.sop_helpers import OWNER, create_bundle
from tests.perf_budget import scale_budget

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_PARAGRAPHS = 1_300
JUDGE_SECONDS = scale_budget(1.0)  # 매핑 행 전부의 판정(N10-R4 [D])
READ_SECONDS = scale_budget(1.0)  # GET /mappings 전체(지휘자 기준 — 행이 모두 한 큰 To-be 문단으로 갈 때)


def _build_big_sop() -> bytes:
    """To-be SOP 하나 — 조항 문단 하나에 한국어 문장 줄 1,500개(조항 번호 줄이 문단을 열고 번호 없는 문장은 모두 그 문단에 붙는다)."""
    sentences = "".join(p(f"합성 장비의 {index}번 부품을 점검하고 그 결과를 기록한다.") for index in range(1, 1_501))
    return build_docx(p("9.9 합성 큰 절") + sentences, styles=STYLES)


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
    def read_side(side: str) -> list[dict]:
        return client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": side}, headers=OWNER).json()["documents"]

    def list_content_lines(document: dict) -> dict[int, list[int]]:
        found: dict[int, list[int]] = {}
        for line in document["lines"]:
            if not line["hidden"] and line["kind"] in ("heading", "sentence", "cell"):
                found.setdefault(line["paragraph_id"], []).append(line["id"])
        return found

    asis = read_side("asis")
    tobe = read_side("tobe")
    paragraphs = [paragraph for document in asis for paragraph in document["paragraphs"] if not paragraph["hidden"]]
    sections = [paragraph["id"] for document in tobe for paragraph in document["paragraphs"] if not paragraph["hidden"]]
    assert len(paragraphs) >= MIN_PARAGRAPHS

    # 문단마다 제 To-be 문단(차례로 돌려 가며), 문서째 To-be 문단 하나, 문서마다 줄 하나는 다른 문단 — 저장 흐름을 1,300번 돌지 않게 행을 바로 넣는다
    def build_rows() -> list[Mapping]:
        rows = [
            Mapping(bundle_id=bundle_id, source_kind="paragraph", source_id=paragraph["id"], target_kind="paragraph",
                    target_paragraph_id=sections[at % len(sections)], position=0, origin="human", created_by="qa.member", updated_by="qa.member")
            for at, paragraph in enumerate(paragraphs)
        ]
        for at, document in enumerate(asis):
            rows.append(Mapping(bundle_id=bundle_id, source_kind="document", source_id=document["id"], target_kind="paragraph",
                                target_paragraph_id=sections[(at * 3) % len(sections)], position=0, origin="human", created_by="qa.member", updated_by="qa.member"))
            line = next(ids[0] for ids in list_content_lines(document).values() if len(ids) >= 2)
            rows.append(Mapping(bundle_id=bundle_id, source_kind="line", source_id=line, target_kind="paragraph",
                                target_paragraph_id=sections[-1 - at], position=0, origin="human", created_by="qa.member", updated_by="qa.member"))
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
        """문단 행이 없을 때 — 문서째 To-be 문단으로 보낸 행이 문서의 줄 전부를 견준다(가장 긴 한 행)."""
        rows = list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.source_kind != "paragraph")))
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
        f"unchanged worst: paragraphs={len(paragraphs)} rows={n_rows} judged_lines={n_lines} same={n_same} "
        f"judge={judge_seconds:.3f}s mappings_read={read_seconds:.3f}s bytes={len(response.content)} "
        f"documents_only: judged_lines={document_lines} judge={documents_seconds:.3f}s"
    )
    assert sum(1 for row in response.json()["rows"] if row["unchanged"] is not None) == n_rows
    assert judge_seconds < JUDGE_SECONDS and documents_seconds < JUDGE_SECONDS

    # As-is 문단 전부를 큰 To-be 문단 하나로 — 최악 합성 To-be의 문단은 작아서(줄 수십) 조항 문단 하나에 문장 1,500줄인 합성 SOP를 더 올린다.
    # 행 1,300여 개가 같은 문단의 줄 1,500여 개와 견준다(문단의 색인은 한 번만 짓는다)
    big_sop = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": "tobe"},
        files={"file": ("SYNTHETIC_SOP-QA-0299 big.docx", _build_big_sop(), DOCX_TYPE)}, headers=OWNER,
    )
    assert big_sop.status_code == 201 and big_sop.json()["document"]["status"] == "ready", big_sop.text
    big_doc = next(document for document in read_side("tobe") if document["id"] == big_sop.json()["document"]["id"])
    big = max(big_doc["paragraphs"], key=lambda paragraph: paragraph["counts"]["lines"])

    async def send_all_to_big(session: AsyncSession) -> None:
        for row in await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.source_kind == "paragraph")):
            row.target_paragraph_id = big["id"]
        await session.commit()

    run_in_session(send_all_to_big)
    big_seconds, big_same, big_lines = run_in_session(judge)
    started = time.perf_counter()
    big_read = client.get(f"/api/bundles/{bundle_id}/mappings", headers=OWNER)
    big_read_seconds = time.perf_counter() - started
    assert big_read.status_code == 200
    print(  # noqa: T201 — 보고에 적을 숫자
        f"unchanged one big paragraph: target_lines={big['counts']['lines']} judged_lines={big_lines} same={big_same} "
        f"judge={big_seconds:.3f}s mappings_read={big_read_seconds:.3f}s"
    )
    assert big["counts"]["lines"] >= 1_500
    assert big_seconds < JUDGE_SECONDS and big_read_seconds < READ_SECONDS
