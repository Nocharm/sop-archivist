"""최악 합성 묶음(G17 — As-is 문단 1,300개 넘게, To-be 40문서 · 후보 문단 1,500개 넘게)에서 문단 추천의 시간(N8-T5 · N8-R7 · N8-AC5):
색인 첫 짓기 2초, 문단 100개 순위 1초 [D]. 보고에 적을 숫자를 찍는다."""

import random
import time

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest, recommend
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.section_rank import ASIS_TEXT_MAX_CHARS, TOBE_TEXT_MAX_CHARS, SectionEntry, build_section_index, normalize_score_text, rank_sections
from scripts.synthetic_worst import build_worst_documents
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER, create_bundle
from tests.perf_budget import scale_budget

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_PARAGRAPHS = 1_300
MIN_CANDIDATES = 1_500
INDEX_SECONDS = scale_budget(2.0)  # 색인 첫 짓기(N8-R7)
RANK_SECONDS = scale_budget(1.0)  # 문단 100개 순위(N8-R7)
PAGE = 100


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_recommend_on_the_worst_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]
    for demo in build_worst_documents():
        response = client.post(
            f"/api/bundles/{bundle_id}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    asis = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": "asis"}, headers=OWNER).json()["documents"]
    paragraphs = [paragraph["id"] for document in asis for paragraph in document["paragraphs"] if not paragraph["hidden"]]
    assert len(paragraphs) >= MIN_PARAGRAPHS
    recommend.clear_index_cache()

    started = time.perf_counter()
    index = run_in_session(lambda session: recommend.load_section_index(session, bundle_id))
    index_seconds = time.perf_counter() - started
    url = f"/api/bundles/{bundle_id}/recommendations"
    client.post(url, json={"paragraph_ids": paragraphs[:PAGE]}, headers=OWNER)  # 첫 질의의 준비(문장 캐시)를 재지 않는다
    timings = []
    for start in range(0, len(paragraphs), PAGE):
        started = time.perf_counter()
        response = client.post(url, json={"paragraph_ids": paragraphs[start:start + PAGE]}, headers=OWNER)
        timings.append(time.perf_counter() - started)
        assert response.status_code == 200
    items = response.json()["items"]
    with_candidates = sum(1 for item in items if item["candidates"])
    print(  # noqa: T201 — 보고에 적을 숫자
        f"recommend worst: paragraphs={len(paragraphs)} candidates={index.n_sections} grams={len(index.vocab)} "
        f"postings={len(index.posting_positions)} index={index_seconds:.3f}s "
        f"rank100 max={max(timings):.3f}s mean={sum(timings) / len(timings):.3f}s last_page_with_candidates={with_candidates}/{len(items)}"
    )

    assert index.n_sections >= MIN_CANDIDATES
    assert index_seconds < INDEX_SECONDS
    assert max(timings) < RANK_SECONDS


def _build_long_text(rng: random.Random, words: list[str], n_chars: int) -> str:
    text = ""
    while len(text) < n_chars:
        text += " ".join(rng.choice(words) for _ in range(12)) + ". "
    return text[:n_chars]


def test_rank_at_the_text_caps() -> None:
    """글 길이 상한에서(후보 문단 1,500개 × 3,000자, 문단 100개 × 2,000자) 순수 계산만 — 최악 합성 묶음보다 글이 길고 낱말이 많은 실제 문서의 위 끝."""
    rng = random.Random(8)
    letters = "abcdefghijklmnopqrstuvwxyz가나다라마바사아자차카타파하"
    words = ["".join(rng.choice(letters) for _ in range(rng.randint(3, 9))) for _ in range(3_000)]
    raw = [_build_long_text(rng, words, TOBE_TEXT_MAX_CHARS) for _ in range(MIN_CANDIDATES)]
    queries = [_build_long_text(rng, words, ASIS_TEXT_MAX_CHARS) for _ in range(PAGE)]

    started = time.perf_counter()  # 점수 글 정규화(normalize_score_text)부터 잰다 — 색인 짓기에서 가장 무거운 파이썬 고리다
    entries = [
        SectionEntry(id=position + 1, document_id=position // 40 + 1, text=normalize_score_text(text))
        for position, text in enumerate(raw)
    ]
    index = build_section_index(entries)
    index_seconds = time.perf_counter() - started
    started = time.perf_counter()
    ranked = [rank_sections(normalize_score_text(query), index, None, 7) for query in queries]
    rank_seconds = time.perf_counter() - started
    print(  # noqa: T201 — 보고에 적을 숫자
        f"recommend caps: candidates={index.n_sections} grams={len(index.vocab)} postings={len(index.posting_positions)} "
        f"index={index_seconds:.3f}s rank100={rank_seconds:.3f}s"
    )

    assert all(len(found) == 3 for found in ranked)
    assert index_seconds < INDEX_SECONDS
    assert rank_seconds < RANK_SECONDS
