"""다른 모델로 다시 하기(api-contract.md 7.1) — 실패한 요청의 작업을 사람이 고른 모델로 다시 쌓는다. 남의 요청 · 다시 할 것 없음은 거절."""

import warnings
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import ORMExecuteState, Session

from app.clock import now
from app.models import AiFeatureModel, AiModelSetting
from app.settings import settings
from app.sop import examples, ingest, recommend
from app.sop.constants import AI_KIND_CHANGE_SUMMARY, AI_PRIORITY_USER
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AiJob, BundleMember
from tests.access_helpers import add_grant, run_in_session
from tests.ai_helpers import assign_feature_model
from tests.fake_ai import FakeAi
from tests.sop_helpers import EDITOR, OUTSIDER, OWNER, add_member, create_bundle
from tests.test_ai_section_rank import KEYS, _reverse, _run_jobs
from tests.test_recommend_api import Desk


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
def ai_on(fake_ai: FakeAi, monkeypatch: pytest.MonkeyPatch, clean_ai_models: None) -> FakeAi:
    monkeypatch.setattr(settings, "ai_section_rank_enabled", True)
    fake_ai.chat = _reverse
    return fake_ai


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _ask(desk: Desk) -> None:
    body = {"paragraph_ids": [desk.paragraphs[key] for key in KEYS], "focus_paragraph_id": desk.paragraphs["7.1"]}
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=OWNER)
    assert response.status_code == 200, response.text


async def _fail_all(session: AsyncSession, error: str) -> None:
    await session.execute(update(AiJob).values(status="failed", error=error, finished_at=now()))
    await session.commit()


async def _disable(session: AsyncSession, model: str) -> None:
    session.add(AiModelSetting(model=model, is_enabled=False, updated_by="qa.lead"))
    await session.commit()


async def _load_jobs(session: AsyncSession) -> list[AiJob]:
    return list(await session.scalars(select(AiJob).order_by(AiJob.id)))


def _recent(desk: Desk, headers: dict[str, str] = OWNER) -> list[dict]:
    response = desk.client.get("/api/ai/jobs/recent", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["requests"]


def _retry(desk: Desk, request_id: str, model: str, headers: dict[str, str] = OWNER):  # noqa: ANN202 — 응답
    return desk.client.post(f"/api/ai/jobs/{request_id}/retry", json={"model": model}, headers=headers)


def test_retry_requeues_failed_jobs_on_chosen_model(desk: Desk, ai_on: FakeAi) -> None:
    assign_feature_model("section_rank", "rank-model")
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    failed = run_in_session(_load_jobs)
    (request,) = _recent(desk)

    answer = _retry(desk, request["request_id"], "rank-pick")
    jobs = run_in_session(_load_jobs)
    new = [job for job in jobs if job.status == "queued"]
    _run_jobs()

    assert answer.status_code == 200, answer.text
    new_id = answer.json()["request_id"]
    assert new_id != request["request_id"]
    assert sorted(id_ for job in new for id_ in job.paragraph_ids) == sorted(id_ for job in failed for id_ in job.paragraph_ids)
    assert all(job.request_id == new_id and job.payload["model"] == "rank-pick" for job in new)
    assert all(job.priority == AI_PRIORITY_USER and job.requested_by == "qa.member" and not job.background for job in new)
    assert {body["model"] for body in ai_on.bodies} == {"rank-pick"}  # 지정(rank-model)이 아니라 고른 모델로 돈다
    assert {item["request_id"]: item["retryable"] for item in _recent(desk)}[request["request_id"]] is False  # 다시 한 요청은 또 하지 않는다
    assert _retry(desk, request["request_id"], "rank-pick").json()["detail"]["code"] == "ai_retry_nothing"


def test_retry_someone_elses_request_is_403(desk: Desk, ai_on: FakeAi) -> None:
    add_member(desk.client, desk.bundle_id, "qa.lead", "editor")
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    (request,) = _recent(desk)
    before = len(run_in_session(_load_jobs))

    other = _retry(desk, request["request_id"], "rank-pick", headers=EDITOR)
    outsider = _retry(desk, request["request_id"], "rank-pick", headers=OUTSIDER)

    assert other.status_code == 403 and other.json()["detail"]["code"] == "ai_retry_not_yours"
    assert outsider.status_code == 404
    assert len(run_in_session(_load_jobs)) == before
    assert _recent(desk, EDITOR)[0]["retryable"] is False  # 남의 요청에는 다시 하기가 없다


def test_retry_client_error_is_not_retryable(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "client_error"))
    (request,) = _recent(desk)

    answer = _retry(desk, request["request_id"], "rank-pick")

    assert request["retryable"] is False  # 모델을 바꿔도 같은 요청이 같은 거절을 받는다
    assert answer.status_code == 409 and answer.json()["detail"]["code"] == "ai_retry_nothing"


def test_retry_with_a_switched_off_model_is_accepted_and_skips_it(desk: Desk, ai_on: FakeAi) -> None:
    # 꺼진 모델을 골라 다시 해도 거절하지 않는다 — 돌 때 건너뛰고 다음 모델이 답한다(목록에 넘긴 모델이 남는다)
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    (request,) = _recent(desk)
    run_in_session(lambda session: _disable(session, "rank-pick"))

    answer = _retry(desk, request["request_id"], "rank-pick")
    _run_jobs()

    assert answer.status_code == 200, answer.text
    again = next(item for item in _recent(desk) if item["request_id"] == answer.json()["request_id"])
    assert (again["jobs"]["done"], again["model"], again["switched_from"]) == (1, "glm-test", "rank-pick")


def test_retry_without_a_model_asks_in_the_same_order_again(desk: Desk, ai_on: FakeAi) -> None:
    # 모든 모델이 답하지 않아 실패한 요청 — 모델을 고르지 않고 다시 하면 처음 차례 그대로 다시 부른다
    assign_feature_model("section_rank", "rank-model")
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "server_error"))
    (request,) = _recent(desk)

    answer = desk.client.post(f"/api/ai/jobs/{request['request_id']}/retry", json={}, headers=OWNER)
    _run_jobs()

    assert answer.status_code == 200, answer.text
    again = next(item for item in _recent(desk) if item["request_id"] == answer.json()["request_id"])
    assert (again["jobs"]["done"], again["model"], again["switched_from"], again["tried_models"]) == (1, "rank-model", "", [])
    jobs = run_in_session(_load_jobs)
    assert "model" not in jobs[-1].payload or jobs[-1].payload.get("model") is None


def test_recent_out_carries_model_and_retryable(desk: Desk, ai_on: FakeAi) -> None:
    assign_feature_model("section_rank", "rank-model")
    _ask(desk)
    (waiting,) = _recent(desk)
    run_in_session(lambda session: _fail_all(session, "server_error"))
    (failed,) = _recent(desk)

    assert waiting["model"] == "rank-model" and waiting["retryable"] is False  # 아직 도는 요청은 다시 하지 않는다
    assert failed["model"] == "rank-model" and failed["retryable"] is True


@pytest.mark.parametrize("switch", ["ai_enabled", "ai_section_rank_enabled"])
def test_retry_is_503_while_that_ai_is_off(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch, switch: str) -> None:
    """AI가 꺼졌으면(AI_ENABLED — 워커가 없다, AI_SECTION_RANK_ENABLED — 추천 AI만 꺼졌다) 처음 요청처럼 다시 하기도 쌓지 않는다."""
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    monkeypatch.setattr(settings, switch, False)
    (request,) = _recent(desk)
    before = len(run_in_session(_load_jobs))

    answer = _retry(desk, request["request_id"], "rank-pick")

    assert request["retryable"] is False
    assert answer.status_code == 503 and answer.json()["detail"]["code"] == "ai_off"
    assert len(run_in_session(_load_jobs)) == before


def _add_summary_job(bundle_id: int, *, status: str, request_id: str, error: str = "") -> None:
    async def _run(session: AsyncSession) -> None:
        session.add(AiJob(
            bundle_id=bundle_id, kind=AI_KIND_CHANGE_SUMMARY, status=status, error=error, paragraph_ids=[1], requested_by="qa.member",
            request_id=request_id, payload={"mapping_id": 1, "input_hash": "same-question"}, finished_at=now() if status == "failed" else None,
        ))
        await session.commit()

    run_in_session(_run)


def test_retry_summary_is_409_when_the_card_asked_again(desk: Desk, ai_on: FakeAi) -> None:
    """Change summary가 실패한 뒤 카드에서 다시 물어 같은 물음이 대기 중이면 — 다시 하기가 같은 물음을 두 번째로 쌓지 않는다."""
    _add_summary_job(desk.bundle_id, status="failed", error="timeout", request_id="summary-failed")
    (alone,) = _recent(desk)
    _add_summary_job(desk.bundle_id, status="queued", request_id="summary-again")
    before = len(run_in_session(_load_jobs))

    listed = {item["request_id"]: item["retryable"] for item in _recent(desk)}
    answer = _retry(desk, "summary-failed", "rank-pick")

    assert alone["retryable"] is True  # 다시 물은 것이 없으면 다시 할 수 있다
    assert listed["summary-failed"] is False
    assert answer.status_code == 409 and answer.json()["detail"]["code"] == "ai_retry_nothing"
    assert len(run_in_session(_load_jobs)) == before


def test_retry_list_and_post_agree_after_leaving_one_bundle(desk: Desk, ai_on: FakeAi) -> None:
    """여러 묶음에 걸친 요청에서 한 묶음을 나왔다 — 목록도 POST(404)와 같이 다시 할 수 없다고 말한다(판정 한 곳)."""
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    (request,) = _recent(desk)
    other_id = create_bundle(desk.client)["id"]

    async def _span_and_leave(session: AsyncSession) -> None:
        session.add(AiJob(
            bundle_id=other_id, kind="section_rank", status="failed", error="timeout", paragraph_ids=[1], requested_by="qa.member",
            request_id=request["request_id"], payload={}, finished_at=now(),
        ))
        await session.execute(delete(BundleMember).where(BundleMember.bundle_id == other_id))
        await session.commit()

    run_in_session(_span_and_leave)

    (listed,) = _recent(desk)
    answer = _retry(desk, request["request_id"], "rank-pick")

    assert listed["retryable"] is False
    assert answer.status_code == 404 and answer.json()["detail"]["code"] == "ai_request_not_found"


def test_recent_names_the_model_the_job_ran_on(desk: Desk, ai_on: FakeAi) -> None:
    """실패한 작업이 부른 모델 — 그 뒤 관리자가 기능의 모델을 바꿔도 목록 · 다시 하기 창은 실제로 부른 모델을 보인다."""
    assign_feature_model("section_rank", "rank-model")
    _ask(desk)
    _run_jobs()

    async def _reassign_and_fail(session: AsyncSession) -> None:
        await session.execute(update(AiFeatureModel).where(AiFeatureModel.feature == "section_rank").values(model="rank-new"))
        await session.execute(update(AiJob).values(status="failed", error="timeout", finished_at=now()))
        await session.commit()

    run_in_session(_reassign_and_fail)
    jobs = run_in_session(_load_jobs)
    (request,) = _recent(desk)

    assert {job.payload["called_model"] for job in jobs} == {"rank-model"}
    assert request["model"] == "rank-model"
    answer = _retry(desk, request["request_id"], "rank-pick")
    queued = [job for job in run_in_session(_load_jobs) if job.status == "queued"]
    assert answer.status_code == 200, answer.text
    assert queued and all("called_model" not in job.payload for job in queued)  # 다시 쌓은 작업은 앞 작업이 부른 모델을 베끼지 않는다


@pytest.fixture
def statements() -> Iterator[list[str]]:
    """앱이 ORM으로 낸 select마다 (SQL 글, FOR UPDATE 여부) — sqlite는 FOR UPDATE를 SQL에 쓰지 않아 문장에서 읽는다."""
    seen: list[str] = []

    def record(state: ORMExecuteState) -> None:
        if state.is_select:
            locked = state.statement._for_update_arg is not None  # noqa: SLF001 — 잠금 구문은 문장에만 남는다
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")  # 기본 키로 읽기(session.get)는 컴파일 때 값이 아직 없어 NULL 경고 - 실행과 무관
                try:  # 값까지 글로 - JSON 열쇠("retry_of")가 매개변수로 빠지지 않게
                    sql = str(state.statement.compile(compile_kwargs={"literal_binds": True}))
                except Exception:  # noqa: BLE001 — 글로 못 쓰는 값이 있으면 매개변수 그대로
                    sql = str(state.statement)
            seen.append(("FOR UPDATE " if locked else "") + sql)

    event.listen(Session, "do_orm_execute", record)
    yield seen
    event.remove(Session, "do_orm_execute", record)


def test_retry_locks_the_request_jobs_before_checking(desk: Desk, ai_on: FakeAi, statements: list[str]) -> None:
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    (request,) = _recent(desk)
    statements.clear()

    answer = _retry(desk, request["request_id"], "rank-pick")

    assert answer.status_code == 200, answer.text
    # 두 탭이 같은 실패를 동시에 다시 하면 둘째는 첫째가 커밋할 때까지 기다렸다가 retry_of를 보고 409 - 두 번 쌓지 않는다(Postgres)
    assert any(sql.startswith("FOR UPDATE ") and "FROM ai_jobs" in sql for sql in statements), statements


def test_retried_lookup_reads_only_jobs_after_the_requests(desk: Desk, ai_on: FakeAi, statements: list[str]) -> None:
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    statements.clear()

    _recent(desk)

    lookups = [sql for sql in statements if "retry_of" in sql]
    assert lookups, statements
    # 다시 한 작업은 늘 원래 작업보다 뒤 id - 기본 키 범위로 읽어 3초마다 묻는 목록이 작업 표 전체를 훑지 않는다
    assert all("ai_jobs.id >" in sql for sql in lookups), lookups


def test_retry_is_refused_while_no_model_is_switched_on(desk: Desk, ai_on: FakeAi) -> None:
    # 켜진 모델이 하나도 없으면 다시 쌓아도 no_model로 실패한다 — 목록의 단추와 창도 뜨지 않게 retryable이 거짓
    _ask(desk)
    run_in_session(lambda session: _fail_all(session, "timeout"))
    (request,) = _recent(desk)
    assert request["retryable"] is True
    run_in_session(lambda session: _disable(session, "glm-test"))

    (now_off,) = _recent(desk)
    answer = desk.client.post(f"/api/ai/jobs/{request['request_id']}/retry", json={}, headers=OWNER)

    assert now_off["retryable"] is False
    assert answer.status_code == 503 and answer.json()["detail"]["code"] == "ai_no_model"


def test_the_list_reads_the_answering_and_the_switched_model_from_the_same_job(desk: Desk, ai_on: FakeAi) -> None:
    # 한 요청의 작업 둘 — 첫 작업은 A에서 B로 넘겼고 마지막 작업은 A가 답했다. 목록은 마지막 작업 것만 읽는다("A → A"가 되지 않게)
    _ask(desk)

    async def two_jobs(session: AsyncSession) -> None:
        (job,) = await _load_jobs(session)
        job.status, job.finished_at = "done", now()
        job.payload = {**job.payload, "called_model": "model-b", "switched_from": "model-a"}
        session.add(AiJob(
            bundle_id=job.bundle_id, kind=job.kind, status="done", paragraph_ids=list(job.paragraph_ids), payload={"called_model": "model-a"},
            requested_by=job.requested_by, request_id=job.request_id, priority=job.priority, background=False, finished_at=now(),
        ))
        await session.commit()

    run_in_session(two_jobs)

    (request,) = _recent(desk)

    assert (request["model"], request["switched_from"], request["tried_models"]) == ("model-a", "", [])
