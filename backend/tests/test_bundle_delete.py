"""묶음 지우기(A1) — 묶음을 가리키는 표가 모두 함께 지워지고, 대기 · 실행 중 AI 작업이 있어도 실행기가 죽지 않으며, 지운 묶음의 예시가 색인에서 빠진다."""

import asyncio
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.models import Base
from app.settings import settings
from app.sop import examples, ingest, recommend
from app.sop.ai import runner
from app.sop.ai.section_rank_job import SectionRankHandler
from app.sop.examples import load_example_index
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AiJob, AiSuggestion, Bundle, BundleIconName, EvalRun, MappingExample, SeedClear, SeedImport
from tests.access_helpers import add_grant, run_in_session
from tests.fake_ai import FakeAi
from tests.sop_helpers import EDITOR, OWNER, add_member, get_bundle
from tests.test_recommend_api import Desk

OPS = {"X-Dev-User": "ops.member"}


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.fixture(autouse=True)
def fresh_caches() -> Iterator[None]:
    recommend.clear_index_cache()
    examples.clear_example_index()
    yield
    recommend.clear_index_cache()
    examples.clear_example_index()


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


@pytest.fixture
def ai_on(fake_ai: FakeAi, monkeypatch: pytest.MonkeyPatch) -> FakeAi:
    monkeypatch.setattr(settings, "ai_section_rank_enabled", True)
    return fake_ai


def _delete(desk: Desk, headers: dict[str, str] = OWNER):  # noqa: ANN201 — httpx 응답
    revision = get_bundle(desk.client, desk.bundle_id)["revision"]
    return desk.client.delete(f"/api/bundles/{desk.bundle_id}", params={"revision": revision}, headers=headers)


def _count_rows(bundle_id: int) -> dict[str, int]:
    """묶음 id 칸(bundle_id)이 있는 모든 표에서 그 묶음의 행 수 — 표를 더하면 이 시험이 저절로 따라온다."""

    async def count(session: AsyncSession) -> dict[str, int]:
        found: dict[str, int] = {}
        for table in Base.metadata.sorted_tables:
            if "bundle_id" in table.c:
                found[table.name] = await session.scalar(select(func.count()).select_from(table).where(table.c.bundle_id == bundle_id)) or 0
        return found

    return run_in_session(count)


def _fill_every_table(desk: Desk) -> None:
    """AI 작업 · 제안 · 예시 · Seed 가져오기 · 지움 · 점검 · 아이콘 이름 — 매핑 저장 하나가 예시를 만들고 나머지는 직접 넣는다."""
    desk.save("7.1", "Chapter 1/1.1")

    async def add(session: AsyncSession) -> None:
        session.add(AiJob(bundle_id=desk.bundle_id, kind="section_rank", status="queued", paragraph_ids=[desk.paragraphs["7.2"]], requested_by="qa.member"))
        session.add(AiJob(bundle_id=desk.bundle_id, kind="section_rank", status="running", paragraph_ids=[], requested_by="qa.member"))
        session.add(AiSuggestion(bundle_id=desk.bundle_id, paragraph_id=desk.paragraphs["7.3"], ranking=[], input_hash="x" * 64))
        session.add(SeedImport(bundle_id=desk.bundle_id, file_name="SYNTHETIC.xlsx", sha256="0" * 64, imported_by="qa.member"))
        session.add(SeedClear(bundle_id=desk.bundle_id, source_kind="group", source_id=desk.paragraphs["7.4"], cleared_by="qa.member"))
        session.add(EvalRun(bundle_id=desk.bundle_id, kind="text", run_by="qa.member"))
        session.add(BundleIconName(bundle_id=desk.bundle_id, md5="a" * 32, name_en="Key", named_by="qa.member"))
        await session.commit()

    run_in_session(add)


def test_every_table_that_points_at_a_bundle_goes_with_it(desk: Desk) -> None:
    _fill_every_table(desk)
    before = _count_rows(desk.bundle_id)
    assert all(before[name] > 0 for name in (
        "bundle_members", "bundle_events", "documents", "mappings", "mapping_examples", "ai_jobs", "ai_suggestions", "seed_imports", "seed_clears", "eval_runs", "bundle_icon_names",
    )), before

    assert _delete(desk).status_code == 204

    assert {name: n for name, n in _count_rows(desk.bundle_id).items() if n} == {}
    assert desk.client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).status_code == 404


def test_the_overview_tells_what_a_delete_takes_with_it(desk: Desk) -> None:
    desk.save("7.1", "Chapter 1/1.1")

    seen = get_bundle(desk.client, desk.bundle_id)

    assert (seen["can_delete"], seen["n_documents"]) == (True, 2)  # As-is 하나 · To-be WI 하나
    assert seen["n_mappings"] == 1


def test_only_the_owner_and_bundle_admin_can_delete(desk: Desk) -> None:
    add_member(desk.client, desk.bundle_id, "qa.lead", "editor")
    add_grant("user", "ops.member", permission="bundle.admin")

    editor_view = get_bundle(desk.client, desk.bundle_id, EDITOR)
    refused = _delete(desk, EDITOR)
    admin_view = get_bundle(desk.client, desk.bundle_id, OPS)

    assert editor_view["can_delete"] is False and refused.status_code == 403
    assert admin_view["can_delete"] is True
    assert _delete(desk, OPS).status_code == 204


def test_a_stale_revision_does_not_delete(desk: Desk) -> None:
    revision = get_bundle(desk.client, desk.bundle_id)["revision"]

    stale = desk.client.delete(f"/api/bundles/{desk.bundle_id}", params={"revision": revision - 1}, headers=OWNER)

    assert stale.status_code == 409
    assert desk.client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).status_code == 200


def test_the_worker_survives_jobs_of_a_deleted_bundle(desk: Desk, ai_on: FakeAi) -> None:
    _fill_every_table(desk)
    claimed = asyncio.run(runner.claim_next_job())  # 대기 중이던 작업 하나를 실행기가 집은 뒤
    assert claimed is not None
    assert _delete(desk).status_code == 204

    asyncio.run(runner.process_job(claimed))  # 집은 작업의 묶음이 사라졌다 — 예외 없이 끝난다
    asyncio.run(runner.run_jobs_until_idle())

    assert run_in_session(lambda session: session.scalar(select(func.count()).select_from(AiJob))) == 0


def test_a_bundle_deleted_while_the_ai_is_answering_is_not_written_back(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch) -> None:
    ai_on.chat = lambda data: '{"items": []}'
    desk.ask("7.1", "7.2")
    handler = SectionRankHandler()
    original = handler.compute
    lost: list[int] = []

    async def compute_then_lose_the_bundle(job: AiJob, loaded: object) -> object:
        computed = await original(job, loaded)
        async with SessionLocal() as session:  # AI가 답하는 동안 다른 사람이 묶음을 지웠다
            bundle = await session.get(Bundle, job.bundle_id)
            assert bundle is not None
            await session.delete(bundle)
            await session.commit()
        lost.append(job.bundle_id)
        return computed

    monkeypatch.setattr(handler, "compute", compute_then_lose_the_bundle)
    monkeypatch.setattr("app.sop.ai.handlers.HANDLERS", {"section_rank": handler})

    asyncio.run(runner.run_jobs_until_idle())

    assert lost == [desk.bundle_id]  # AI를 부른 뒤에 지워졌다
    assert run_in_session(_scalars_count) == (0, 0)


async def _scalars_count(session: AsyncSession) -> tuple[int, int]:
    return (
        await session.scalar(select(func.count()).select_from(AiJob)) or 0,
        await session.scalar(select(func.count()).select_from(AiSuggestion)) or 0,
    )


def test_the_examples_of_a_deleted_bundle_leave_the_example_index(client: TestClient, desk: Desk) -> None:
    other = Desk(client)
    desk.save("7.1", "Chapter 1/1.1")
    other.save("7.1", "Chapter 1/1.1")
    other.save("7.2", "Chapter 1/1.2")

    async def bundle_ids_in_index(session: AsyncSession) -> set[int]:
        index = await load_example_index(session, wait=True)
        return {int(bundle_id) for bundle_id in index.bundle_ids}

    assert run_in_session(bundle_ids_in_index) == {desk.bundle_id, other.bundle_id}

    assert _delete(desk).status_code == 204

    assert run_in_session(bundle_ids_in_index) == {other.bundle_id}
    assert run_in_session(lambda session: session.scalar(select(func.count()).select_from(MappingExample).where(MappingExample.bundle_id == desk.bundle_id))) == 0
