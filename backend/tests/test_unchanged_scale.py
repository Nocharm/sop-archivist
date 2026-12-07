"""최악 합성 묶음(G17 — As-is 번호 묶음 1,310개, To-be 40문서 · 섹션 1,500개)에서 바뀌지 않음 전체 계산(N10-T4 · N10-R4): 매핑 행 전부의
판정이 1초 안 [D]. 묶음마다 제 섹션으로 보낸 행 1,300여 개 + 문서째 Chapter로 보낸 행 + 줄 자신의 행, 그리고 묶음 전부를 가장 큰 Chapter
하나로 보낸 경우. 보고에 적을 숫자를 찍는다."""

import time
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Bundle, Mapping
from app.sop.unchanged import judge_rows
from scripts.synthetic_tobe import TOBE_WI_SPEC, WiChapter, WiLine, WiStep, build_wi
from scripts.synthetic_worst import build_worst_documents
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER, create_bundle
from tests.perf_budget import scale_budget

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_GROUPS = 1_300
JUDGE_SECONDS = scale_budget(1.0)  # 매핑 행 전부의 판정(N10-R4 [D])
READ_SECONDS = scale_budget(1.0)  # GET /mappings 전체(지휘자 기준 — 행이 모두 한 큰 Chapter로 갈 때)


def _build_big_wi() -> bytes:
    """Chapter 하나에 단계 60개, 단계마다 설명 줄과 줄 25개(A~Y) — 두 언어."""
    letters = "ABCDEFGHIJKLMNOPQRSTUVWXY"
    steps = tuple(
        WiStep(
            f"합성 단계 {step}", f"Synthetic step {step}", f"합성 단계 {step}의 설명 줄이다.", f"Note of synthetic step {step}.",
            tuple(WiLine(letter, f"합성 단계 {step}의 {letter} 줄 내용을 기록하고 확인한다.", f"Record and check line {letter} of step {step}.") for letter in letters),
        )
        for step in range(1, 61)
    )
    chapter = WiChapter(number=1, title_ko="합성 큰 장", title_en="Synthetic big chapter", key_point_ko="합성 핵심.", key_point_en="Key point.", steps=steps)
    return build_wi(replace(TOBE_WI_SPEC, doc_no="WI-QA-0299", chapters=(chapter,), has_icons=False))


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

    # 묶음 전부를 큰 Chapter 하나로 — 최악 합성 To-be의 Chapter는 작아서(줄 수십) 단계 60 × 줄 26의 합성 WI를 더 올린다. 행 1,300여 개가
    # 같은 마디의 줄 1,500여 개와 견준다(마디의 색인은 한 번만 짓는다)
    big_wi = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": "tobe"},
        files={"file": ("SYNTHETIC_WI-QA-0299 big.docx", _build_big_wi(), DOCX_TYPE)}, headers=OWNER,
    )
    assert big_wi.status_code == 201 and big_wi.json()["document"]["status"] == "ready", big_wi.text
    big_doc = next(document for document in client.get(f"/api/bundles/{bundle_id}/tobe", headers=OWNER).json()["documents"] if document["id"] == big_wi.json()["document"]["id"])
    nodes = big_doc["nodes"]
    below: dict[int, int] = {node["id"]: node["n_lines"] for node in nodes}
    for node in reversed(nodes):  # 나무 차례의 거꾸로 — 아랫마디를 윗마디에 더한다
        if node["parent_id"] is not None:
            below[node["parent_id"]] += below[node["id"]]
    big = max((node for node in nodes if node["level"] == "chapter"), key=lambda node: below[node["id"]])

    async def send_all_to_big(session: AsyncSession) -> None:
        for row in await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.source_kind == "group")):
            row.target_node_id = big["id"]
        await session.commit()

    run_in_session(send_all_to_big)
    big_seconds, big_same, big_lines = run_in_session(judge)
    started = time.perf_counter()
    big_read = client.get(f"/api/bundles/{bundle_id}/mappings", headers=OWNER)
    big_read_seconds = time.perf_counter() - started
    assert big_read.status_code == 200
    print(  # noqa: T201 — 보고에 적을 숫자
        f"unchanged one big chapter: tobe_lines={below[big['id']]} judged_lines={big_lines} same={big_same} "
        f"judge={big_seconds:.3f}s mappings_read={big_read_seconds:.3f}s"
    )
    assert below[big["id"]] >= 3_000  # 두 언어 — 견주는 한국어 줄은 그 절반
    assert big_seconds < JUDGE_SECONDS and big_read_seconds < READ_SECONDS

