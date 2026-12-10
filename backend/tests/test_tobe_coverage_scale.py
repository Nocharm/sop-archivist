"""최악 합성 묶음(G17 — As-is 문단 1,300여 개, To-be 40문서)에서 남은 것 판정의 시간 — 저장마다 더해지는 coverage와, 훑기(모든 카드를 맺는다).
예산은 잰 값(맥, 2026-12-11)의 세 배쯤이다. 보고에 적을 숫자를 찍는다."""

import time

import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.settings import settings
from app.sop import ingest, meaning
from app.sop.asis_rank import load_asis_candidates
from app.sop.meaning_rules import normalize_vectors, pack_vector
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Bundle, LineVector, Mapping
from app.sop.tobe_coverage import list_remaining, load_coverage
from scripts.synthetic_worst import build_worst_documents
from tests.access_helpers import run_in_session
from tests.perf_budget import scale_budget
from tests.sop_helpers import OWNER, create_bundle

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
COVERAGE_SECONDS = scale_budget(0.1)  # 저장 · 읽기마다 더해진다(설계 §13, 계획 Task 2.1 — 100ms를 넘으면 읽기를 줄인다)
SCAN_SECONDS = scale_budget(1.0)  # 훑기 한 번
ASIS_SECONDS = scale_budget(1.0)  # 맞는 As-is 한 번(색인 · 벡터를 읽어 둔 뒤) — 사람이 누르고 기다린다


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_coverage_and_scan_on_the_worst_bundle(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bundle_id = create_bundle(client)["id"]
    for demo in build_worst_documents():
        response = client.post(
            f"/api/bundles/{bundle_id}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text

    def list_shown(side: str) -> list[int]:
        documents = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": side}, headers=OWNER).json()["documents"]
        return [paragraph["id"] for document in documents for paragraph in document["paragraphs"] if not paragraph["hidden"]]

    asis, tobe = list_shown("asis"), list_shown("tobe")

    async def measure_asis(session: AsyncSession) -> tuple[float, float, bool]:
        """(첫 번 — 색인을 짓고 벡터를 읽는다, 그다음 번, 뜻을 썼나). 벡터는 서버 모델과 같은 1,024차원으로 심는다."""
        rng = np.random.default_rng(1)
        texts = await meaning._load_texts(session, bundle_id)
        session.add_all(
            LineVector(bundle_id=bundle_id, model="fake-embed", text_hash=key, vector=pack_vector(vector))
            for key, vector in zip(texts.texts, normalize_vectors(rng.normal(size=(len(texts.texts), 1024))), strict=True)
        )
        await session.commit()
        bundle = await session.get_one(Bundle, bundle_id)
        (first, *_, last) = await list_remaining(session, bundle)
        started = time.perf_counter()
        await load_asis_candidates(session, bundle, first.paragraph.id)
        first_seconds = time.perf_counter() - started
        started = time.perf_counter()
        found = await load_asis_candidates(session, bundle, last.paragraph.id)
        return first_seconds, time.perf_counter() - started, found.used_meaning

    async def measure(session: AsyncSession) -> tuple[float, float, int, int]:
        session.add_all(  # 차례로 돌려 가며 하나씩 — 저장 흐름을 1,300번 돌지 않게 행을 바로 넣는다
            Mapping(
                bundle_id=bundle_id, source_kind="paragraph", source_id=source, target_kind="paragraph",
                target_paragraph_id=tobe[at % len(tobe)], position=0, origin="human", created_by="qa.member", updated_by="qa.member",
            )
            for at, source in enumerate(asis)
        )
        await session.commit()
        bundle = await session.get_one(Bundle, bundle_id)
        rows = list(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id)))
        await load_coverage(session, bundle_id, rows)  # 첫 질의의 준비(문장 캐시)를 재지 않는다
        started = time.perf_counter()
        coverage = await load_coverage(session, bundle_id, rows)
        coverage_seconds = time.perf_counter() - started
        started = time.perf_counter()
        remaining = await list_remaining(session, bundle)
        return coverage_seconds, time.perf_counter() - started, sum(item.total for item in coverage.documents), len(remaining)

    coverage_seconds, scan_seconds, n_counted, n_remaining = run_in_session(measure)

    print(  # noqa: T201 — 보고에 적을 숫자
        f"tobe coverage worst: asis={len(asis)} tobe={len(tobe)} counted={n_counted} remaining={n_remaining} "
        f"coverage={coverage_seconds:.3f}s scan={scan_seconds:.3f}s"
    )
    assert n_counted > 1_000 and n_remaining > 0
    assert coverage_seconds < COVERAGE_SECONDS
    assert scan_seconds < SCAN_SECONDS

    monkeypatch.setattr(settings, "embed_enabled", True)
    monkeypatch.setattr(settings, "embed_base_url", "http://embed.test")  # 부르지 않는다 — 설정이 있어야 벡터를 읽는다
    monkeypatch.setattr(settings, "embed_model", "fake-embed")
    first_seconds, asis_seconds, used_meaning = run_in_session(measure_asis)
    print(f"asis candidates worst: first={first_seconds:.3f}s next={asis_seconds:.3f}s")  # noqa: T201 — 보고에 적을 숫자
    assert used_meaning and asis_seconds < ASIS_SECONDS
