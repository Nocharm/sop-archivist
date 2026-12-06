"""추천 점검(N13-R8 · T5) — 글자 겹침 칸이 evaluate_bundle 값과 같다(N13-AC5), AI 칸은 가짜 AI로 rank_eval 작업이 끝까지 돌고 숫자만
남는다(묶음째 예시 빼기 · 고정 표본), 상단 바에 내가 요청한 점검이 보인다, reference.manage 없으면 403."""

import asyncio
import json
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.settings import settings
from app.sop import examples, ingest, recommend
from app.sop.ai.runner import claim_next_job, run_jobs_until_idle
from app.sop.constants import AI_PRIORITY_BACKGROUND, AI_PRIORITY_EVAL, AI_PRIORITY_USER
from app.sop.eval_runs import EVAL_MAX_GROUPS, sample_eval_groups
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AiJob, Bundle, EvalRun, MappingExample
from app.sop.recommend import evaluate_bundle, list_eval_groups, load_eval_rank_inputs
from scripts.synthetic_answer_sheets import build_answer_sheet
from tests.access_helpers import add_grant, run_in_session
from tests.fake_ai import FakeAi
from tests.sop_helpers import OWNER, add_member
from tests.test_recommend_api import Desk
from tests.test_seeds_api import SEEDER, SeedDesk


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.lead", permission="reference.manage")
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


def _first_candidate(data: dict) -> str:
    """가짜 AI — 묶음마다 받은 후보 차례 그대로(셋까지)."""
    items = [
        {"group_id": group["id"], "ranking": [candidate["id"] for candidate in group["candidates"]][:3], "deleted_likely": False}
        for group in data["groups"]
    ]
    return json.dumps({"items": items})


@pytest.fixture
def ai_on(fake_ai: FakeAi, monkeypatch: pytest.MonkeyPatch) -> FakeAi:
    monkeypatch.setattr(settings, "ai_section_rank_enabled", True)
    fake_ai.chat = _first_candidate
    return fake_ai


@pytest.fixture
def seeded(client: TestClient) -> SeedDesk:
    desk = SeedDesk(client)
    assert desk.import_sheet(build_answer_sheet("A")).status_code == 200
    return desk


def _run(client: TestClient, *bundle_ids: int, headers: dict[str, str] = SEEDER) -> dict:
    response = client.post("/api/admin/eval/runs", json={"bundle_ids": list(bundle_ids)}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _bundle(body: dict, bundle_id: int) -> dict:
    return next(bundle for bundle in body["bundles"] if bundle["id"] == bundle_id)


def _numbers(run: dict) -> dict[str, int]:
    return {key: run[key] for key in ("top1", "top3", "doc1", "n")}


# --- N13-AC5 글자 겹침 ---


def test_the_text_column_equals_the_evaluate_bundle_test_value(client: TestClient) -> None:
    desk = Desk(client)
    for key, path in (("7.1", "ch1/1.1"), ("7.2", "ch1/1.2"), ("7.3", "ch2/2.1"), ("7.4", "ch3")):
        desk.save(key, path)
    add_member(client, desk.bundle_id, "qa.lead")  # 점검은 씨앗과 부른 사람이 여는 묶음만

    body = _run(client, desk.bundle_id)

    item = _bundle(body, desk.bundle_id)
    assert body["ai_enabled"] is False and item["ai_runs"] == []
    assert _numbers(item["text_runs"][0]) == {"top1": 4, "top3": 4, "doc1": 4, "n": 4}  # test_recommend_api N8-T6과 같은 값
    assert (item["text_runs"][0]["state"], item["origins"]) == ("done", {"human": 4, "recommended": 0, "ai": 0, "seed": 0})


def test_a_seed_bundle_is_checked_like_any_bundle_and_compared_with_the_last_run(client: TestClient, seeded: SeedDesk) -> None:
    expected = run_in_session(lambda session: evaluate_bundle(session, seeded.bundle_id))

    _run(client, seeded.bundle_id)
    body = _run(client, seeded.bundle_id)

    item = _bundle(body, seeded.bundle_id)
    assert item["is_seed"] is True and item["origins"]["seed"] == item["n_mappings"] > 0
    assert [_numbers(run) for run in item["text_runs"]] == [expected, expected]  # 지금 것과 지난 것
    assert item["text_runs"][0]["id"] > item["text_runs"][1]["id"]


def test_bundles_without_mappings_are_not_listed_or_run(client: TestClient) -> None:
    desk = Desk(client)

    listed = client.get("/api/admin/eval", headers=SEEDER).json()
    refused = client.post("/api/admin/eval/runs", json={"bundle_ids": [desk.bundle_id]}, headers=SEEDER)

    assert listed["bundles"] == []
    assert refused.status_code == 422
    assert refused.json()["detail"] == {"code": "eval_bundle_unavailable", "bundle_ids": [desk.bundle_id]}


# --- N13-T5 표본 · 숫자만 ---


def test_the_sample_is_fixed_and_capped() -> None:
    ids = range(1, 501)

    first, second = sample_eval_groups(ids), sample_eval_groups(list(reversed(ids)))

    assert first == second == sorted(first)
    assert len(first) == EVAL_MAX_GROUPS
    assert sample_eval_groups(ids, seed=14) != first
    assert sample_eval_groups([5, 3, 4]) == [3, 4, 5]


def test_eval_runs_hold_numbers_only() -> None:
    assert set(EvalRun.__table__.columns.keys()) == {
        "id", "bundle_id", "kind", "n", "top1", "top3", "doc1", "started_at", "finished_at", "run_by",
    }


# --- N13-AC5 AI 칸 ---


def test_the_ai_column_runs_to_the_end_without_the_bundles_own_examples(client: TestClient, seeded: SeedDesk, ai_on: FakeAi) -> None:
    other = Desk(client)  # 다른 묶음의 확정 — 예시로 든다
    for key, path in (("7.1", "ch1/1.1"), ("7.3", "ch2/2.1")):
        other.save(key, path)
    own_examples = run_in_session(lambda session: _count_examples(session, seeded.bundle_id))
    groups = run_in_session(lambda session: list_eval_groups(session, seeded.bundle_id))
    inputs = run_in_session(lambda session: _load_inputs(session, seeded.bundle_id, groups))

    queued = _bundle(_run(client, seeded.bundle_id), seeded.bundle_id)
    jobs = run_in_session(lambda session: _list_jobs(session, seeded.bundle_id))
    asyncio.run(run_jobs_until_idle())
    done = _bundle(client.get("/api/admin/eval", headers=SEEDER).json(), seeded.bundle_id)

    assert queued["ai_runs"][0]["state"] == "running"
    assert jobs and {(job.kind, job.background) for job in jobs} == {("rank_eval", True)}
    assert own_examples > 0
    used = {example.bundle_id for item in inputs for example in item.examples}
    assert used == {other.bundle_id}  # 그 묶음 예시는 묶음째 빼고, 다른 묶음의 예시는 쓴다
    assert ai_on.requests and any(request["examples"] for request in ai_on.requests)
    ai_run = done["ai_runs"][0]
    assert ai_run["state"] == "done" and ai_run["finished_at"] is not None
    assert ai_run["n"] == done["text_runs"][0]["n"] > 0
    assert all(isinstance(ai_run[key], int) for key in ("top1", "top3", "doc1"))


def test_a_check_i_asked_for_shows_in_the_top_bar_even_on_a_seed_i_am_not_in(client: TestClient, seeded: SeedDesk, ai_on: FakeAi) -> None:
    add_grant("user", "qa.member", permission="reference.manage")  # 다른 참조 자료 관리자 — 이 씨앗 묶음의 구성원이 아니다

    _run(client, seeded.bundle_id, headers=OWNER)
    recent = client.get("/api/ai/jobs/recent", headers=OWNER).json()["requests"]
    others = client.get("/api/ai/jobs/recent", headers={"X-Dev-User": "prod.member"}).json()["requests"]

    assert [(request["kind"], request["bundle_id"]) for request in recent] == [("rank_eval", seeded.bundle_id)]
    assert others == []


def test_reference_manage_alone_does_not_open_someone_elses_bundle(client: TestClient, seeded: SeedDesk) -> None:
    desk = Desk(client)  # qa.member의 보통 묶음 — SEEDER(qa.lead, reference.manage)는 구성원이 아니다
    desk.save("7.1", "ch1/1.1")

    listed = [bundle["id"] for bundle in client.get("/api/admin/eval", headers=SEEDER).json()["bundles"]]
    refused = client.post("/api/admin/eval/runs", json={"bundle_ids": [desk.bundle_id]}, headers=SEEDER)
    add_member(client, desk.bundle_id, "qa.lead")
    joined = [bundle["id"] for bundle in client.get("/api/admin/eval", headers=SEEDER).json()["bundles"]]

    assert listed == [seeded.bundle_id]  # 씨앗은 보이고 남의 보통 묶음은 제목도 보이지 않는다
    assert refused.status_code == 422
    assert refused.json()["detail"] == {"code": "eval_bundle_unavailable", "bundle_ids": [desk.bundle_id]}
    assert set(joined) == {seeded.bundle_id, desk.bundle_id}  # 구성원이 되면 점검한다
    assert _bundle(_run(client, desk.bundle_id), desk.bundle_id)["text_runs"][0]["n"] == 1


# --- 우선순위 · 상단 바 한 줄(수정안 B4) ---


def test_a_users_section_rank_runs_before_a_check_queued_earlier(client: TestClient, seeded: SeedDesk, ai_on: FakeAi) -> None:
    desk = Desk(client)
    _run(client, seeded.bundle_id)  # 점검이 먼저 줄 선다
    asked = desk.client.post(
        f"/api/bundles/{desk.bundle_id}/recommendations",
        json={"group_ids": list(desk.groups.values()), "focus_group_id": desk.groups["7.1"]}, headers=OWNER,
    )
    assert asked.status_code == 200, asked.text

    claimed: list[int] = []
    while (job_id := asyncio.run(claim_next_job())) is not None:
        claimed.append(job_id)

    jobs = {job.id: job for job in run_in_session(_list_all_jobs)}
    order = [(jobs[job_id].kind, jobs[job_id].priority) for job_id in claimed]
    assert {kind for kind, _ in order} == {"section_rank", "rank_eval"}
    first_eval = next(index for index, (kind, _) in enumerate(order) if kind == "rank_eval")
    assert all(kind == "section_rank" for kind, _ in order[:first_eval])  # 사람의 작업(미리 돌리기까지)이 모두 먼저
    assert all(kind == "rank_eval" for kind, _ in order[first_eval:])
    assert {priority for kind, priority in order if kind == "section_rank"} == {AI_PRIORITY_USER, AI_PRIORITY_BACKGROUND}
    assert {priority for kind, priority in order if kind == "rank_eval"} == {AI_PRIORITY_EVAL}


def test_one_check_over_two_bundles_is_one_line_in_the_top_bar_and_counts_as_before(
    client: TestClient, seeded: SeedDesk, ai_on: FakeAi
) -> None:
    desk = Desk(client)
    for key, path in (("7.1", "ch1/1.1"), ("7.2", "ch1/1.2"), ("7.3", "ch2/2.1")):
        desk.save(key, path)
    add_member(client, desk.bundle_id, "qa.lead")

    _run(client, seeded.bundle_id, desk.bundle_id)
    (request,) = client.get("/api/ai/jobs/recent", headers=SEEDER).json()["requests"]
    jobs = run_in_session(_list_all_jobs)
    asyncio.run(run_jobs_until_idle())
    body = client.get("/api/admin/eval", headers=SEEDER).json()

    assert len({job.request_id for job in jobs}) == 1  # 점검 한 번 = 요청 하나
    assert {job.bundle_id for job in jobs} == {seeded.bundle_id, desk.bundle_id}
    assert (request["kind"], request["bundles"], request["total"]) == ("rank_eval", 2, len(jobs))
    assert request["groups"] == sum(len(job.group_ids) for job in jobs)
    assert request["bundle_id"] == seeded.bundle_id  # 줄의 대표 묶음은 먼저 고른 것
    for bundle_id in (seeded.bundle_id, desk.bundle_id):
        item = _bundle(body, bundle_id)
        ai_run = item["ai_runs"][0]
        assert ai_run["state"] == "done" and ai_run["n"] == item["text_runs"][0]["n"] > 0  # 숫자는 묶음마다 그대로
    assert _numbers(_bundle(body, desk.bundle_id)["ai_runs"][0])["n"] == 3


def test_a_large_check_does_not_push_a_waiting_user_request_off_the_top_bar(client: TestClient, seeded: SeedDesk) -> None:
    desk = Desk(client)
    add_member(client, desk.bundle_id, "qa.lead")
    run_in_session(lambda session: _add_jobs(session, desk.bundle_id, "section_rank", "user-request", 1, priority=AI_PRIORITY_USER))
    run_in_session(lambda session: _add_jobs(session, seeded.bundle_id, "rank_eval", "big-check", 600, priority=AI_PRIORITY_EVAL))

    requests = client.get("/api/ai/jobs/recent", headers=SEEDER).json()["requests"]

    assert [(request["request_id"], request["total"]) for request in requests] == [("big-check", 600), ("user-request", 1)]


async def _add_jobs(session: AsyncSession, bundle_id: int, kind: str, request_id: str, count: int, *, priority: int) -> None:
    session.add_all(
        AiJob(
            bundle_id=bundle_id, kind=kind, status="queued", group_ids=[1, 2], payload={}, requested_by="qa.lead",
            request_id=request_id, priority=priority, background=priority != AI_PRIORITY_USER,
        )
        for _ in range(count)
    )
    await session.commit()


async def _list_all_jobs(session: AsyncSession) -> list[AiJob]:
    return list(await session.scalars(select(AiJob).order_by(AiJob.id)))


async def _load_inputs(session: AsyncSession, bundle_id: int, group_ids: list[int]) -> list:
    bundle = await session.get(Bundle, bundle_id)
    assert bundle is not None
    return await load_eval_rank_inputs(session, bundle, group_ids)


def test_a_queued_run_reads_incomplete_once_the_ai_is_turned_off(
    client: TestClient, seeded: SeedDesk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch
) -> None:
    run_id = _bundle(_run(client, seeded.bundle_id), seeded.bundle_id)["ai_runs"][0]["id"]  # 덩이는 대기 중
    monkeypatch.setattr(settings, "ai_section_rank_enabled", False)  # 실행기가 돌지 않는다

    off = _bundle(client.get("/api/admin/eval", headers=SEEDER).json(), seeded.bundle_id)["ai_runs"][0]
    monkeypatch.setattr(settings, "ai_section_rank_enabled", True)
    on = _bundle(client.get("/api/admin/eval", headers=SEEDER).json(), seeded.bundle_id)["ai_runs"][0]

    assert (off["id"], off["state"]) == (run_id, "incomplete")  # 안 돌 덩이를 'Running'으로 두지 않는다
    assert on["state"] == "running"  # 다시 켜면 그 덩이가 이어 돈다


def test_a_failed_chunk_leaves_the_ai_run_incomplete(client: TestClient, seeded: SeedDesk, ai_on: FakeAi) -> None:
    run_id = _bundle(_run(client, seeded.bundle_id), seeded.bundle_id)["ai_runs"][0]["id"]
    run_in_session(lambda session: _add_failed_chunk(session, seeded.bundle_id, run_id))

    asyncio.run(run_jobs_until_idle())

    ai_run = _bundle(client.get("/api/admin/eval", headers=SEEDER).json(), seeded.bundle_id)["ai_runs"][0]
    assert (ai_run["state"], ai_run["finished_at"]) == ("incomplete", None)  # 남은 덩이는 셌지만 끝났다고 하지 않는다
    assert ai_run["n"] > 0


async def _add_failed_chunk(session: AsyncSession, bundle_id: int, run_id: int) -> None:
    session.add(AiJob(
        bundle_id=bundle_id, kind="rank_eval", status="failed", group_ids=[], payload={"eval_run_id": run_id},
        error="timeout", requested_by="qa.lead", priority=5, background=True,
    ))
    await session.commit()


async def _count_examples(session: AsyncSession, bundle_id: int) -> int:
    return len((await session.scalars(select(MappingExample.id).where(MappingExample.bundle_id == bundle_id))).all())


async def _list_jobs(session: AsyncSession, bundle_id: int) -> list[AiJob]:
    return list(await session.scalars(select(AiJob).where(AiJob.bundle_id == bundle_id)))


# --- N13-AC6 ---


def test_without_reference_manage_the_eval_routes_are_403(client: TestClient) -> None:
    for method, path in (("GET", "/api/admin/eval"), ("POST", "/api/admin/eval/runs")):
        response = client.request(method, path, headers=OWNER)
        assert (response.status_code, response.json()["detail"]) == (403, "missing permission: reference.manage")
