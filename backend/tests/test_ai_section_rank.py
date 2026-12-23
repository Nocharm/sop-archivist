"""AI 보조 순위의 흐름(N12) — 추천 요청이 작업을 쌓고(한 request_id · 사람이 고른 덩이가 앞 순위), 가짜 AI로 load → compute →
apply를 돌린 뒤 AI 꼬리표 후보로 바뀐다(N12-AC1 · T4). 입력이 바뀌면 stale(T4), 모르는 id는 버려 글자 겹침 그대로(AC2),
다른 묶음의 확정이 예시로 프롬프트에 든다(AC3), 꺼져 있으면 작업이 없고 off(AC4), 응답 · 로그에 예시 글 · 문단 글 · 점수가 없다(AC5).
대상은 As-is 문단이고 후보는 보이는 To-be 문단이다(한 문단 모델 §7).
"""

import asyncio
import json
import logging
from collections.abc import Iterator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

import httpx2

from app.clock import now
from app.models import AiModelSetting, AiUsageEvent
from app.settings import settings
from app.sop import examples, ingest, recommend, section_rank
from app.sop.ai.rank_rules import AI_LINE_CANDIDATES
from app.sop.ai.runner import run_jobs_until_idle
from app.sop.ai.section_rank_job import SectionRankHandler
from app.sop.examples import load_example_index
from app.sop.recommend import RankInput
from app.sop.constants import AI_PRIORITY_BACKGROUND, AI_PRIORITY_USER
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AiJob, AiSuggestion, MappingExample
from tests.access_helpers import add_grant, run_in_session
from tests.ai_helpers import assign_feature_model, install_ai_transport, read_payload
from tests.fake_ai import FakeAi
from tests.sop_helpers import OUTSIDER, OWNER
from tests.test_recommend_api import Desk

KEYS = ("7.1", "7.2", "7.3", "7.4", "7.5")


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


def _reverse(data: dict) -> str:
    """가짜 AI — As-is 문단마다 받은 후보 차례를 거꾸로(셋까지)."""
    items = [
        {"paragraph_id": paragraph["id"], "ranking": [candidate["id"] for candidate in paragraph["candidates"]][::-1][:3], "deleted_likely": False}
        for paragraph in data["paragraphs"]
    ]
    return json.dumps({"items": items})


@pytest.fixture
def ai_on(fake_ai: FakeAi, monkeypatch: pytest.MonkeyPatch) -> FakeAi:
    monkeypatch.setattr(settings, "ai_section_rank_enabled", True)
    fake_ai.chat = _reverse
    return fake_ai


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _ask(desk: Desk, *keys: str, focus: str | None = None, headers: dict[str, str] = OWNER) -> dict:
    body: dict = {"paragraph_ids": [desk.paragraphs[key] for key in keys]}
    if focus is not None:
        body["focus_paragraph_id"] = desk.paragraphs[focus]
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _candidates(body: dict, desk: Desk, key: str) -> list[dict]:
    return next(item for item in body["items"] if item["paragraph_id"] == desk.paragraphs[key])["candidates"]


def _jobs() -> list[AiJob]:
    return run_in_session(lambda session: _scalars(session, select(AiJob).order_by(AiJob.id)))


async def _scalars(session: AsyncSession, query) -> list:  # noqa: ANN001 — select 문
    return list(await session.scalars(query))


async def _disable(session: AsyncSession, model: str) -> None:
    session.add(AiModelSetting(model=model, is_enabled=False, updated_by="qa.lead"))
    await session.commit()


def _run_jobs() -> None:
    asyncio.run(run_jobs_until_idle())


# --- N12-AC1 · T4 ---


def test_text_candidates_come_first_and_the_ai_rank_replaces_them(desk: Desk, ai_on: FakeAi, clean_ai_usage: None) -> None:
    before = _ask(desk, "(front)", *KEYS, focus="7.1")

    assert before["ai"] == {"state": "pending"}
    first = _candidates(before, desk, "7.1")[0]
    assert (first["paragraph_id"], first["basis"]) == (desk.tobe("Chapter 1/1.1/A"), ["text"])  # 작은 단위 먼저
    # 작업을 기다리는 문단마다 ai_pending — 화면은 그 문단에서 글 추천 대신 기다림을 보인다(P4)
    assert {item["paragraph_id"] for item in before["items"] if item["ai_pending"]} == {desk.paragraphs[key] for key in ("(front)", *KEYS)}
    jobs = _jobs()
    assert len({job.request_id for job in jobs}) == 1  # 한 요청은 한 request_id
    assert [(job.priority, len(job.paragraph_ids)) for job in jobs] == [(AI_PRIORITY_USER, 5), (AI_PRIORITY_BACKGROUND, 1)]
    assert jobs[0].paragraph_ids[0] == desk.paragraphs["7.1"] and jobs[1].paragraph_ids == [desk.paragraphs["(front)"]]
    assert _ask(desk, "(front)", *KEYS, focus="7.1")["ai"] == {"state": "pending"} and len(_jobs()) == 2  # 줄 선 문단은 다시 쌓지 않는다

    _run_jobs()

    assert [job.status for job in _jobs()] == ["done", "done"]
    assert [sorted(paragraph["id"] for paragraph in request["paragraphs"]) for request in ai_on.requests][0] == sorted(desk.paragraphs[key] for key in KEYS)
    after = _ask(desk, "(front)", *KEYS, focus="7.1")
    assert after["ai"] == {"state": "ready"} and len(_jobs()) == 2
    assert not any(item["ai_pending"] for item in after["items"])
    first = _candidates(after, desk, "7.1")
    text_only = [candidate["paragraph_id"] for candidate in _candidates(before, desk, "7.1")]
    assert first[0]["basis"][0] == "ai" and first[0]["paragraph_id"] != text_only[0]
    assert len(first) == 3 and len({candidate["paragraph_id"] for candidate in first}) == 3
    usage = run_in_session(lambda session: _scalars(session, select(AiUsageEvent.feature)))
    assert usage == ["section_rank", "section_rank"]  # call_ai_recorded를 거쳤다


def test_two_requests_at_once_queue_each_paragraph_once(desk: Desk, ai_on: FakeAi) -> None:
    # 요청 둘이 같은 시각에 "대기 중인 작업 없음"을 읽고 같은 문단을 둘 다 쌓으면 AI를 두 번 부른다
    from app.db import SessionLocal
    from app.sop.models import Bundle
    from app.sop.recommend import RecommendIn, recommend_sections

    run_in_session(load_example_index)  # 색인을 미리 지어 두 요청이 같은 길로 간다

    async def ask() -> None:
        async with SessionLocal() as session:
            bundle = await session.get(Bundle, desk.bundle_id)
            assert bundle is not None
            await recommend_sections(session, bundle, RecommendIn(paragraph_ids=[desk.paragraphs[key] for key in KEYS]), login_id="qa.member")
            await session.commit()  # 라우터와 같다

    async def both() -> None:
        await asyncio.gather(ask(), ask())

    asyncio.run(both())

    queued = [paragraph_id for job in _jobs() for paragraph_id in job.paragraph_ids]
    assert sorted(queued) == sorted(set(queued))  # 같은 묶음이 두 작업에 들지 않는다


def test_the_first_request_after_an_example_changes_queues_with_the_new_hash(desk: Desk, ai_on: FakeAi) -> None:
    # 저장 직후 화면은 한 번만 다시 묻는다(타이머 없음) — 그 한 번이 낡은 색인을 만나도 작업이 쌓이고, 해시는 새 색인 것이어야 한다
    run_in_session(load_example_index)  # 색인을 한 번 짓는다(예시 0개)

    async def add_example(session: AsyncSession) -> None:
        session.add(MappingExample(
            source="bundle", bundle_id=desk.bundle_id, paragraph_id=desk.paragraphs["7.5"], lang="en", asis_text="zero the balance",
            target_kind="deleted",
        ))
        await session.commit()

    run_in_session(add_example)  # 열쇠가 바뀌어 색인이 낡았다
    first = _ask(desk, *KEYS)
    _run_jobs()
    second = _ask(desk, *KEYS)

    assert first["ai"] == {"state": "pending"} and _jobs()  # 폴링 없이 첫 요청에 쌓였다
    assert second["ai"] == {"state": "ready"} and len(_jobs()) == 1  # 새 해시로 쌓았으니 끝난 제안이 맞고 다시 쌓이지 않는다


def test_a_job_whose_input_changed_is_stale(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "7.2")
    (job,) = _jobs()
    handler = SectionRankHandler()
    loaded = run_in_session(lambda session: handler.load(session, job))
    assert loaded is not None and list(loaded.request) == [desk.paragraphs["7.2"]]

    computed = asyncio.run(handler.compute(job, loaded))
    ranking = computed.results[desk.paragraphs["7.2"]].ranking
    assert ranking
    desk.hide_paragraphs(desk.wi, [ranking[0]])  # 묻는 사이 답이 가리킨 To-be 문단이 숨었다 — 입력 해시도, 답이 선 바탕도 바뀐다

    async def apply(session: AsyncSession) -> str:
        return await handler.apply(session, job, loaded, computed)

    assert run_in_session(apply) == "stale"
    assert run_in_session(lambda session: _scalars(session, select(AiSuggestion))) == []


# --- 받아 둔 옛 답(사용자 결정 2026-12-19) ---


def _item(body: dict, desk: Desk, key: str) -> dict:
    return next(item for item in body["items"] if item["paragraph_id"] == desk.paragraphs[key])


def _suggestion(paragraph_id: int) -> AiSuggestion:
    (row,) = run_in_session(lambda session: _scalars(session, select(AiSuggestion).where(AiSuggestion.paragraph_id == paragraph_id)))
    return row


def _queued() -> list[AiJob]:
    return [job for job in _jobs() if job.status == "queued"]


def test_a_save_above_keeps_showing_the_stored_rank_and_asks_again_behind(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, *KEYS, focus="7.1")
    _run_jobs()
    ranked = [candidate["paragraph_id"] for candidate in _candidates(_ask(desk, "7.2"), desk, "7.2")]
    stored = _suggestion(desk.paragraphs["7.2"])
    assert stored.basis_hash and stored.basis_hash != stored.input_hash

    desk.save("7.1", "Chapter 1/1.1")  # 7.1의 확정이 7.2의 예시가 된다 — 입력 해시가 바뀐다
    after = _ask(desk, "7.2", "7.3", "7.4", "7.5", focus="7.2")

    # 기다리게 하지 않는다 — 받아 둔 답 그대로이고(AI 꼬리표 · 같은 To-be 문단), 그 문단은 pending이 아니다
    item = _item(after, desk, "7.2")
    assert (item["ai_stale"], item["ai_pending"]) == (True, False)
    assert item["candidates"][0]["basis"][0] == "ai" and {candidate["paragraph_id"] for candidate in item["candidates"]} >= set(ranked[:1])
    assert after["ai"] == {"state": "ready"} and not any(entry["ai_pending"] for entry in after["items"])
    # 새 답은 뒤에서 다시 묻는다 — 사람이 보는 문단(focus)이어도 미리 돌리기 순위다(기다리는 사람이 없다)
    queued = _queued()
    assert queued and all(job.priority == AI_PRIORITY_BACKGROUND for job in queued)
    assert desk.paragraphs["7.2"] in {paragraph_id for job in queued for paragraph_id in job.paragraph_ids}
    again = _ask(desk, "7.2", "7.3", "7.4", "7.5", focus="7.2")
    assert _item(again, desk, "7.2")["ai_stale"] is True and len(_queued()) == len(queued)  # 줄 선 문단은 다시 쌓지 않는다

    _run_jobs()

    fresh = _item(_ask(desk, "7.2", focus="7.2"), desk, "7.2")
    assert (fresh["ai_stale"], fresh["ai_pending"]) == (False, False) and fresh["candidates"][0]["basis"][0] == "ai"


def test_a_stored_rank_whose_target_vanished_is_not_shown(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "7.2", focus="7.2")
    _run_jobs()
    ranking = _suggestion(desk.paragraphs["7.2"]).ranking
    assert ranking

    desk.save("7.1", "Chapter 1/1.1")
    desk.hide_paragraphs(desk.wi, [ranking[0]])  # 답이 가리킨 To-be 문단 하나가 숨었다 — 답이 선 바탕이 달라졌다
    after = _item(_ask(desk, "7.2", focus="7.2"), desk, "7.2")

    assert (after["ai_stale"], after["ai_pending"]) == (False, True)
    assert all(candidate["basis"][0] != "ai" for candidate in after["candidates"])


def test_a_rank_stored_before_the_basis_column_is_not_shown_as_old(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "7.2", focus="7.2")
    _run_jobs()

    async def blank(session: AsyncSession) -> None:
        (await session.scalars(select(AiSuggestion))).one().basis_hash = ""
        await session.commit()

    run_in_session(blank)
    desk.save("7.1", "Chapter 1/1.1")

    after = _item(_ask(desk, "7.2", focus="7.2"), desk, "7.2")
    assert (after["ai_stale"], after["ai_pending"]) == (False, True)


def test_get_suggestions_waits_for_a_new_rank_instead_of_the_old_one(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "7.2", focus="7.2")
    _run_jobs()
    desk.save("7.1", "Chapter 1/1.1")

    body = {"paragraph_ids": [desk.paragraphs["7.2"]], "focus_paragraph_id": desk.paragraphs["7.2"], "asked_paragraph_id": desk.paragraphs["7.2"]}
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=OWNER)

    assert response.status_code == 200, response.text
    (item,) = response.json()["items"]
    assert (item["ai_stale"], item["ai_pending"]) == (False, True) and _queued()[0].priority == AI_PRIORITY_USER


def test_an_answer_that_lands_after_a_save_above_is_kept_as_the_old_rank(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "7.2")
    (job,) = _jobs()
    handler = SectionRankHandler()
    loaded = run_in_session(lambda session: handler.load(session, job))

    desk.save("7.1", "Chapter 1/1.1")  # 묻는 사이 앞 문단을 보냈다 — 입력 해시만 달라지고 답이 선 바탕은 그대로다
    computed = asyncio.run(handler.compute(job, loaded))

    async def apply(session: AsyncSession) -> str:
        status = await handler.apply(session, job, loaded, computed)
        await session.commit()
        return status

    assert run_in_session(apply) == "done"
    stored = _suggestion(desk.paragraphs["7.2"])
    assert stored.input_hash == loaded.hashes[desk.paragraphs["7.2"]] and stored.basis_hash
    after = _item(_ask(desk, "7.2", focus="7.2"), desk, "7.2")
    assert (after["ai_stale"], after["ai_pending"]) == (True, False) and after["candidates"][0]["basis"][0] == "ai"


def test_a_focus_paragraph_waiting_in_the_background_is_promoted(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, *KEYS, focus="7.1")  # 7.1부터 — 앞이 없으니 모두 사람 순위의 한 작업
    _ask(desk, "(front)")  # 고른 문단 없이 — 미리 돌리기
    assert [job.priority for job in _jobs()] == [AI_PRIORITY_USER, AI_PRIORITY_BACKGROUND]

    _ask(desk, "(front)", focus="(front)")

    # 사람 순위는 지금 고른 문단의 작업 하나 — 앞서 고른 7.1의 작업은 미리 돌리기로 내려가 새로 고른 문단 앞을 막지 않는다
    assert [job.priority for job in _jobs()] == [AI_PRIORITY_BACKGROUND, AI_PRIORITY_USER]

    _ask(desk, "7.3", focus="7.3")  # 다시 돌아오면 그 작업이 다시 올라간다

    assert [job.priority for job in _jobs()] == [AI_PRIORITY_USER, AI_PRIORITY_BACKGROUND]


def test_a_new_focus_leaves_line_retry_and_other_people_jobs_alone(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "7.1", focus="7.1")

    async def add_kept(session: AsyncSession) -> None:
        # 그대로 남을 사람 순위 셋 — 다른 사람의 고름 · 내 고른 줄 작업 · 내 다시 하기
        kept = (("qa.lead", "7.2", {}), ("qa.member", "7.4", {"line_ids": [1], "line_key": "k"}), ("qa.member", "7.4", {"retry_of": "old"}))
        session.add_all([
            AiJob(
                bundle_id=desk.bundle_id, kind="section_rank", status="queued", paragraph_ids=[desk.paragraphs[key]], payload=payload,
                requested_by=login_id, request_id=f"kept-{index}", priority=AI_PRIORITY_USER, background=False,
            )
            for index, (login_id, key, payload) in enumerate(kept)
        ])
        await session.commit()

    run_in_session(add_kept)
    _ask(desk, "7.5", focus="7.5")

    priorities = {job.request_id if job.request_id.startswith("kept-") else job.paragraph_ids[0]: job.priority for job in _jobs()}
    assert priorities[desk.paragraphs["7.1"]] == AI_PRIORITY_BACKGROUND  # 내 앞선 고름만 내려간다
    assert priorities[desk.paragraphs["7.5"]] == AI_PRIORITY_USER
    assert [priorities[f"kept-{index}"] for index in range(3)] == [AI_PRIORITY_USER] * 3


# --- N12-AC2 ---


def test_unknown_ids_are_dropped_and_the_text_candidates_stay(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch) -> None:
    ai_on.chat = lambda data: json.dumps({"items": [{"paragraph_id": item["id"], "ranking": [987654, 123456]} for item in data["paragraphs"]]})
    text_only = _ask(desk, *KEYS, focus="7.1")["items"]

    _run_jobs()
    after = _ask(desk, *KEYS, focus="7.1")

    assert after["ai"] == {"state": "ready"}
    # 제안이 비어 글자 겹침 후보 그대로, Deleted? 없음 — 기다림(ai_pending)만 풀린다
    assert all(item["ai_pending"] for item in text_only) and not any(item["ai_pending"] for item in after["items"])
    assert [{**item, "ai_pending": False} for item in after["items"]] == [{**item, "ai_pending": False} for item in text_only]
    suggestions = run_in_session(lambda session: _scalars(session, select(AiSuggestion)))
    assert len(suggestions) == len(KEYS) and all(suggestion.ranking == [] for suggestion in suggestions)


def test_deleted_likely_shows_as_a_hint_only(desk: Desk, ai_on: FakeAi) -> None:
    ai_on.chat = lambda data: json.dumps({"items": [{"paragraph_id": item["id"], "ranking": [], "deleted_likely": True} for item in data["paragraphs"]]})
    _ask(desk, "7.5", focus="7.5")

    _run_jobs()
    body = _ask(desk, "7.5", focus="7.5")

    assert body["items"][0]["deleted_hint"] is True
    assert desk.client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OWNER).json()["rows"] == []  # 사람이 눌러야 삭제


# --- N12-AC3 ---


def test_a_confirmed_mapping_of_another_bundle_is_an_example_in_the_prompt(client: TestClient, ai_on: FakeAi) -> None:
    first = Desk(client)
    first.save("7.3", "Chapter 2/2.1")
    second = Desk(client)

    _ask(second, "7.3", focus="7.3")
    _run_jobs()

    (request,) = ai_on.requests
    assert [paragraph["id"] for paragraph in request["paragraphs"]] == [second.paragraphs["7.3"]]
    assert any(line.startswith("OLD: weigh the sample") and line.endswith('→ NEW: WI Chapter 2, 2.1 "Weigh the sample"') for line in request["examples"]), request["examples"]
    ids = {candidate["id"] for candidate in request["paragraphs"][0]["candidates"]}
    assert second.tobe("Chapter 2/2.1") in ids and first.tobe("Chapter 2/2.1") not in ids  # 후보는 이 묶음의 문단뿐


# --- N12-AC4 ---


@pytest.mark.parametrize(("ai_enabled", "rank_enabled"), [(True, False), (False, True)])
def test_no_jobs_when_the_rank_is_off(desk: Desk, fake_ai: FakeAi, monkeypatch: pytest.MonkeyPatch, ai_enabled: bool, rank_enabled: bool) -> None:
    monkeypatch.setattr(settings, "ai_enabled", ai_enabled)
    monkeypatch.setattr(settings, "ai_section_rank_enabled", rank_enabled)

    body = _ask(desk, *KEYS, focus="7.1")

    assert body["ai"] == {"state": "off"} and _jobs() == []
    assert all(item["deleted_hint"] is False and item["ai_pending"] is False for item in body["items"])


def test_assigned_paragraphs_are_not_asked(desk: Desk, ai_on: FakeAi) -> None:
    for key in KEYS:
        desk.save(key, "Chapter 3")

    assert _ask(desk, *KEYS, focus="7.1")["ai"] == {"state": "ready"}
    assert _jobs() == []


def test_a_sent_paragraph_is_asked_when_the_person_presses_get_suggestions(desk: Desk, ai_on: FakeAi) -> None:
    # 사용자 요청 2026-12-16 — 이미 보낸 문단도 사람이 청하면 AI가 본 순위로 답한다. 청한 문단 하나만이고 매핑은 그대로다
    for key in KEYS:
        desk.save(key, "Chapter 3")
    body = {
        "paragraph_ids": [desk.paragraphs[key] for key in KEYS],
        "focus_paragraph_id": desk.paragraphs["7.1"], "asked_paragraph_id": desk.paragraphs["7.1"],
    }
    url = f"/api/bundles/{desk.bundle_id}/recommendations"

    before = desk.client.post(url, json=body, headers=OWNER).json()

    assert [item["paragraph_id"] for item in before["items"] if item["ai_pending"]] == [desk.paragraphs["7.1"]]
    _run_jobs()
    [job] = _jobs()
    assert (job.status, job.paragraph_ids) == ("done", [desk.paragraphs["7.1"]])
    after = desk.client.post(url, json=body, headers=OWNER).json()
    assert after["ai"] == {"state": "ready"} and len(_jobs()) == 1
    assert "ai" in [basis for candidate in _candidates(after, desk, "7.1") for basis in candidate["basis"]]


def test_the_prompt_tells_the_ai_which_candidates_batch_found(desk: Desk, ai_on: FakeAi) -> None:
    # 사용자 요청 2026-12-16 — Batch와 같은 판정으로 찾은 곳은 후보 맨 앞에 서고 match(same · similar)로 알린다. 나머지 후보에는 칸이 없다
    _ask(desk, *KEYS, focus="7.1")
    _run_jobs()
    items = {item["paragraph_id"]: item for item in desk.client.get(f"/api/bundles/{desk.bundle_id}/exact-matches", headers=OWNER).json()["items"]}
    asked = {paragraph["id"]: paragraph for request in ai_on.requests for paragraph in request["paragraphs"]}

    listed = {paragraph_id: items[paragraph_id] for paragraph_id in asked if paragraph_id in items}

    assert listed
    for paragraph_id, item in listed.items():
        places = {place["target_paragraph_id"] for place in item["split"] or item["places"]}
        matched = [candidate for candidate in asked[paragraph_id]["candidates"] if "match" in candidate]
        assert {candidate["id"] for candidate in matched} == places and {candidate["match"] for candidate in matched} == {item["kind"]}
        assert asked[paragraph_id]["candidates"][:len(matched)] == matched


# --- N12-AC5 ---


def test_replies_and_logs_carry_no_text_or_score(client: TestClient, ai_on: FakeAi, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO)
    caplog.set_level(logging.DEBUG, logger="app")  # 앱 로그 — DB 드라이버의 DEBUG(매개변수 그대로)는 운영 로그 수준 밖이다
    first = Desk(client)
    first.save("7.3", "Chapter 2/2.1")
    second = Desk(client)

    asked = _ask(second, *KEYS, focus="7.1")
    _run_jobs()
    answered = _ask(second, *KEYS, focus="7.1")
    ai_on.chat = lambda data: "NOT JSON — Weigh the sample on the pan"

    async def drop_suggestions(session: AsyncSession) -> None:
        await session.execute(AiSuggestion.__table__.delete())
        await session.commit()

    run_in_session(drop_suggestions)  # 제안이 없어 다시 묻는다 — 이번에는 깨진 답
    failed_ask = _ask(second, *KEYS, focus="7.2")
    _run_jobs()
    failed = _ask(second, *KEYS, focus="7.2")

    assert failed_ask["ai"] == {"state": "pending"} and failed["ai"] == {"state": "failed"}
    assert any(item["ai_pending"] for item in failed_ask["items"]) and not any(item["ai_pending"] for item in failed["items"])  # 실패한 문단은 기다리지 않는다
    assert _jobs()[-1].status == "failed" and _jobs()[-1].error == "invalid_reply"
    for body in (asked, answered, failed):
        text = json.dumps(body).lower()
        assert "weigh" not in text and "balance" not in text and "score" not in text
    logged = caplog.text.lower()
    for word in ("weigh the sample", "zero the balance", "check the balance", "not json", "examples", "score"):
        assert word not in logged, word


# --- 상단 바 최근 요청 (N12-R10) ---


def test_recent_requests_show_the_section_rank_to_members_only(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "(front)", *KEYS, focus="7.1")
    _run_jobs()

    mine = desk.client.get("/api/ai/jobs/recent", headers=OWNER).json()
    other = desk.client.get("/api/ai/jobs/recent", headers=OUTSIDER).json()

    (request,) = mine["requests"]
    assert request["kind"] == "section_rank" and request["total"] == 2 and request["paragraphs"] == 6
    assert request["jobs"]["done"] == 2 and request["finished_at"] is not None and request["requested_by_me"] is True
    assert request["bundle_id"] == desk.bundle_id and request["background"] is False
    assert other["requests"] == []


def test_saving_the_paragraph_before_keeps_the_next_paragraphs_ready_suggestion(desk: Desk, ai_on: FakeAi) -> None:
    # 미리 받아 둔 AI 순위는 사람이 그 묶음에 닿을 때 버려지지 않는다 — 앞 묶음을 다시 저장해도(같은 대상, 사유만 고침) 예시 내용 ·
    # 후보 집합이 그대로면 해시가 같다(예시 행 · id도 그대로, 후보 차례는 해시에 없다)
    desk.save("7.1", "Chapter 1/1.1")
    _ask(desk, *KEYS, focus="7.2")
    _run_jobs()
    assert _ask(desk, *KEYS, focus="7.2")["ai"] == {"state": "ready"}
    jobs = len(_jobs())
    example_ids = run_in_session(lambda session: _scalars(session, select(MappingExample.id).order_by(MappingExample.id)))

    revision = desk.client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).json()["revision"]
    body = {"revision": revision, "ops": [{
        "op": "set", "sources": [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}],
        "targets": [{"kind": "paragraph", "id": desk.tobe("Chapter 1/1.1")}], "justification_extra": "SYNTHETIC note",
    }]}
    saved = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json=body, headers=OWNER)
    assert saved.status_code == 200 and saved.json()["changed"] is True
    asyncio.run(examples.wait_for_rebuild())
    after = _ask(desk, *KEYS, focus="7.2")

    assert run_in_session(lambda session: _scalars(session, select(MappingExample.id).order_by(MappingExample.id))) == example_ids
    assert after["ai"] == {"state": "ready"} and len(_jobs()) == jobs  # 다시 묻지 않는다
    assert _candidates(after, desk, "7.2")[0]["basis"][0] == "ai"


def test_partial_paragraphs_and_paragraphs_without_candidates_are_not_asked(desk: Desk, ai_on: FakeAi) -> None:
    line = next(
        item["id"] for item in desk.asis_lines
        if item["paragraph_id"] == desk.paragraphs["7.2"] and item["lang"] == "en" and item["kind"] != "heading" and not item["hidden"]
    )
    revision = desk.client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).json()["revision"]
    body = {"revision": revision, "ops": [{"op": "set", "sources": [{"kind": "line", "id": line}], "targets": [{"kind": "paragraph", "id": desk.tobe("Chapter 1/1.2")}]}]}
    assert desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json=body, headers=OWNER).status_code == 200

    _ask(desk, "7.2", "7.3", focus="7.2")

    asked = {paragraph_id for job in _jobs() for paragraph_id in job.paragraph_ids}
    assert desk.paragraphs["7.2"] not in asked and desk.paragraphs["7.3"] in asked  # 화면이 보낸 것으로 치는 Partial은 묻지 않는다
    empty = RankInput(
        paragraph_id=1, document_id=1, lang="en", score_text="x", prompt_text="x", text_found=[], examples=[], input_hash="h",
        is_unassigned=True,
    )
    assert not empty.should_ask  # 글자 겹침 후보가 없으면 고를 것이 없다


def test_the_rank_uses_the_assigned_model_and_names_it_on_the_suggestion(desk: Desk, ai_on: FakeAi, clean_ai_models: None) -> None:
    assign_feature_model("section_rank", "rank-model")

    _ask(desk, *KEYS, focus="7.1")
    _run_jobs()

    assert {body["model"] for body in ai_on.bodies} == {"rank-model"}
    models = run_in_session(lambda session: _scalars(session, select(AiSuggestion.model)))
    assert models and set(models) == {"rank-model"}


def test_recommend_request_model_reaches_job_payload(desk: Desk, ai_on: FakeAi, clean_ai_models: None) -> None:
    assign_feature_model("section_rank", "rank-model")
    body = {"paragraph_ids": [desk.paragraphs[key] for key in KEYS], "focus_paragraph_id": desk.paragraphs["7.1"], "model": "rank-pick"}

    asked = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=OWNER)
    payloads = run_in_session(lambda session: _scalars(session, select(AiJob.payload)))
    _run_jobs()
    after = _ask(desk, *KEYS)

    assert asked.status_code == 200, asked.text
    assert payloads and all(payload["model"] == "rank-pick" for payload in payloads)
    assert {body["model"] for body in ai_on.bodies} == {"rank-pick"}
    ranked = [item for item in after["items"] if item["candidates"] and "ai" in item["candidates"][0]["basis"]]
    assert ranked and {item["ai_model"] for item in ranked} == {"rank-pick"}  # 화면이 어느 모델의 순위인지 보인다


def test_recommend_with_a_switched_off_pick_falls_back_to_the_assignment(desk: Desk, ai_on: FakeAi, clean_ai_models: None) -> None:
    # 탭에 기억한 모델이 그사이 꺼졌다 - 추천(글자 후보까지)을 막지 않고 지정 모델로 돈다(ai_models.pick_usable_model — 저절로 묻는 읽기는 꺼진 선택을 조용히 지정으로)
    assign_feature_model("section_rank", "rank-model")
    run_in_session(lambda session: _disable(session, "rank-pick"))
    body = {"paragraph_ids": [desk.paragraphs[key] for key in KEYS], "focus_paragraph_id": desk.paragraphs["7.1"], "model": "rank-pick"}

    asked = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=OWNER)
    payloads = run_in_session(lambda session: _scalars(session, select(AiJob.payload)))
    _run_jobs()

    assert asked.status_code == 200, asked.text
    assert any(item["candidates"] for item in asked.json()["items"])
    assert payloads and all("model" not in payload for payload in payloads)
    assert {body["model"] for body in ai_on.bodies} == {"rank-model"}


# --- 고른 줄의 AI 순위(사용자 결정 2026-12-14) ---


def _ask_line(desk: Desk, key: str, line_ids: list[int]) -> dict:
    body = {"paragraph_ids": [], "line_pick": {"paragraph_id": desk.paragraphs[key], "line_ids": line_ids}}
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()


def _picked_line(desk: Desk) -> int:
    return next(line["id"] for line in desk.asis_lines if line["text"] == "Write the displayed value on the record sheet.")


def _suggestion_keys() -> list[tuple[int, str]]:
    rows = run_in_session(lambda session: _scalars(session, select(AiSuggestion).order_by(AiSuggestion.id)))
    return [(row.paragraph_id, row.line_key) for row in rows]


def test_a_line_pick_gets_its_own_ai_rank_beside_the_paragraphs(desk: Desk, ai_on: FakeAi) -> None:
    line = _picked_line(desk)
    _ask(desk, "7.3", focus="7.3")

    before = _ask_line(desk, "7.3", [line])

    assert before["ai"] == {"state": "pending"} and before["items"][0]["ai_pending"] is True
    paragraph_job, line_job = _jobs()
    assert paragraph_job.paragraph_ids == line_job.paragraph_ids == [desk.paragraphs["7.3"]]
    assert "line_ids" not in paragraph_job.payload
    assert line_job.payload["line_ids"] == [line] and line_job.payload["line_key"] == recommend.make_line_key([line])
    assert line_job.priority == AI_PRIORITY_USER
    assert _ask_line(desk, "7.3", [line])["ai"] == {"state": "pending"} and len(_jobs()) == 2  # 줄 선 줄 묶음은 다시 쌓지 않는다

    _run_jobs()

    asked = [paragraph for request in ai_on.requests for paragraph in request["paragraphs"]]
    assert [paragraph["id"] for paragraph in asked] == [desk.paragraphs["7.3"]] * 2
    assert asked[1]["text"] == "Write the displayed value on the record sheet."  # 고른 줄 글만 실었다
    assert _suggestion_keys() == [(desk.paragraphs["7.3"], ""), (desk.paragraphs["7.3"], recommend.make_line_key([line]))]
    after = _ask_line(desk, "7.3", [line])
    assert after["ai"] == {"state": "ready"}
    # 고른 줄과 글이 똑같은 곳은 하나(A)뿐이라 AI가 뒤로 미뤄도 1번이고(사용자 요청 2026-12-16), AI가 낸 차례는 그다음이다
    found = after["items"][0]["candidates"]
    assert found[0]["paragraph_id"] == desk.tobe("Chapter 2/2.1/A") and found[1]["basis"][0] == "ai"
    assert _ask(desk, "7.3")["ai"] == {"state": "ready"} and len(_jobs()) == 2  # 문단 전체 제안은 줄 제안과 따로 남았다


def test_picking_lines_already_sent_does_not_ask_the_ai(desk: Desk, ai_on: FakeAi) -> None:
    desk.save("7.3", "Chapter 3")

    answer = _ask_line(desk, "7.3", [_picked_line(desk)])

    assert answer["ai"] == {"state": "ready"} and answer["items"][0]["candidates"]
    assert _jobs() == []


def test_picking_every_line_queues_the_paragraph_job_at_user_priority(desk: Desk, ai_on: FakeAi) -> None:
    lines = [line["id"] for line in desk.asis_lines if line["paragraph_id"] == desk.paragraphs["7.3"]]

    answer = _ask_line(desk, "7.3", lines)

    assert answer["ai"] == {"state": "pending"} and answer["items"][0]["line_ids"] == lines
    (job,) = _jobs()
    assert job.priority == AI_PRIORITY_USER and "line_ids" not in job.payload  # 문단 전체와 같은 작업 · 같은 제안


def test_a_new_line_pick_takes_back_the_earlier_queued_one(desk: Desk, ai_on: FakeAi) -> None:
    first = next(line["id"] for line in desk.asis_lines if line["text"] == "Place the sample container on the center of the pan.")
    second = _picked_line(desk)
    _ask_line(desk, "7.3", [first])

    _ask_line(desk, "7.3", [second])

    # 한 사람 · 한 묶음에 기다리는 줄 작업은 하나 — 고름을 옮길 때마다 AI 작업이 쌓이지 않는다
    assert [(job.status, job.payload["line_ids"]) for job in _jobs()] == [("cancelled", [first]), ("queued", [second])]
    assert _ask_line(desk, "7.3", [first])["items"][0]["ai_pending"] is True  # 돌아오면 다시 쌓는다
    assert [job.status for job in _jobs()] == ["cancelled", "cancelled", "queued"]


def test_a_new_line_pick_leaves_a_retried_line_job_queued(desk: Desk, ai_on: FakeAi) -> None:
    # Arrange - 줄 작업 하나를 AI 작업 목록의 Retry로 다시 쌓은 것처럼(payload의 retry_of)
    first = next(line["id"] for line in desk.asis_lines if line["text"] == "Place the sample container on the center of the pan.")
    second = _picked_line(desk)
    _ask_line(desk, "7.3", [first])
    (retried,) = _jobs()

    async def _mark_retry(session: AsyncSession) -> None:
        job = await session.get(AiJob, retried.id)
        assert job is not None
        job.payload = {**job.payload, "retry_of": "earlier-request"}
        await session.commit()

    run_in_session(_mark_retry)

    # Act - 다른 줄을 고른다
    _ask_line(desk, "7.3", [second])

    # Assert - 사람이 청한 Retry는 거두지 않는다(v2.5.x 검토 L2)
    assert [(job.status, job.payload["line_ids"]) for job in _jobs()] == [("queued", [first]), ("queued", [second])]


def test_only_the_latest_line_suggestions_are_kept(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.sop.ai.section_rank_job.MAX_LINE_SUGGESTIONS", 1)
    first = next(line["id"] for line in desk.asis_lines if line["text"] == "Place the sample container on the center of the pan.")
    second = _picked_line(desk)
    _ask_line(desk, "7.3", [first])
    _run_jobs()

    _ask_line(desk, "7.3", [second])
    _run_jobs()

    assert _suggestion_keys() == [(desk.paragraphs["7.3"], recommend.make_line_key([second]))]


# --- 줄까지 고르기 (사용자 결정 2026-12-15 줄 추천 Q6 B) ---


def _reverse_with_last_line(data: dict) -> str:
    """가짜 AI — 줄을 실은 후보를 거꾸로 셋까지 고르고, 그 후보마다 마지막 줄."""
    items = []
    for paragraph in data["paragraphs"]:
        ranking = [candidate["id"] for candidate in paragraph["candidates"] if candidate.get("lines")][::-1][:3]
        picks = [
            {"id": candidate["id"], "lines": [len(candidate["lines"])]}
            for candidate in paragraph["candidates"] if candidate["id"] in ranking and candidate.get("lines")
        ]
        items.append({"paragraph_id": paragraph["id"], "ranking": ranking, "deleted_likely": False, "line_picks": picks})
    return json.dumps({"items": items})


def _suggestion_line_picks(paragraph_id: int) -> dict | None:
    rows = run_in_session(lambda session: _scalars(session, select(AiSuggestion).where(AiSuggestion.paragraph_id == paragraph_id)))
    return rows[0].line_picks


def test_the_ai_picks_lines_that_replace_the_reason_lines(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_section_rank_lines_enabled", True)
    monkeypatch.setattr(section_rank, "LINE_SEND_MIN_BODY", 1)  # 데모 WI 문단은 본문이 짧다 — 본문 한 줄부터 긴 문단으로 쳐서 줄을 싣는다
    ai_on.chat = _reverse_with_last_line
    _ask(desk, "7.1", focus="7.1")

    _run_jobs()

    (request,) = ai_on.requests
    shown = [candidate for candidate in request["paragraphs"][0]["candidates"] if "lines" in candidate]
    assert 0 < len(shown) <= AI_LINE_CANDIDATES
    assert any("line_picks" in message["content"] for message in ai_on.messages[0] if message["role"] == "system")  # 읽는 법에 줄 답 꼴
    picks = _suggestion_line_picks(desk.paragraphs["7.1"])
    assert picks and all(len(line_ids) == 1 for line_ids in picks.values())
    after = _candidates(_ask(desk, "7.1", focus="7.1"), desk, "7.1")
    replaced = [candidate for candidate in after if str(candidate["paragraph_id"]) in picks]
    assert replaced and all(candidate["reason_line_ids"] == picks[str(candidate["paragraph_id"])] for candidate in replaced)
    body_lines = {candidate["id"]: len(candidate["lines"]) for candidate in shown}
    for candidate in replaced:  # 줄 칸은 같은 can_send_reason_lines — 한 줄을 골랐으니 본문 둘 이상이면 연다
        assert candidate["can_send_lines"] == (body_lines[candidate["paragraph_id"]] >= 2)


def test_turning_lines_on_asks_the_ranked_paragraph_again(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(section_rank, "LINE_SEND_MIN_BODY", 1)
    _ask(desk, "7.1", focus="7.1")
    _run_jobs()

    assert _ask(desk, "7.1", focus="7.1")["ai"] == {"state": "ready"}
    assert "lines" not in json.dumps(ai_on.requests[0]["paragraphs"]) and _suggestion_line_picks(desk.paragraphs["7.1"]) is None
    monkeypatch.setattr(settings, "ai_section_rank_lines_enabled", True)
    # 해시가 바뀌어 다시 묻는다(결정 페이지에서 받아들임) — 새 답이 올 때까지는 받아 둔 답을 보인다(사용자 결정 2026-12-19)
    again = _ask(desk, "7.1", focus="7.1")
    assert again["ai"] == {"state": "ready"} and again["items"][0]["ai_stale"] is True
    assert [job.paragraph_ids for job in _jobs() if job.status == "queued"] == [[desk.paragraphs["7.1"]]]


# --- 다른 모델로 넘기기(사용자 결정 2026-12-16) ---


def _fail_models(monkeypatch: pytest.MonkeyPatch, ai: FakeAi, *failing: str) -> list[str]:
    """failing 모델로 온 요청은 503, 나머지는 가짜 AI가 답한다 — 돌려받은 리스트에 부른 모델이 차례로 쌓인다."""
    called: list[str] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/models"):
            return httpx2.Response(200, json={"data": [{"id": "glm-test"}, {"id": "second-model"}]})
        model = read_payload(request)["model"]
        called.append(model)
        return httpx2.Response(503) if model in failing else ai.handle(request)

    install_ai_transport(monkeypatch, handler)
    monkeypatch.setattr("app.sop.ai.llm.sleep", _no_sleep)
    desk_models = asyncio.run(_list_models())
    assert desk_models == ["glm-test", "second-model"]  # 모델 표 차례 — 기본 다음이 second-model
    return called


async def _no_sleep(_: float) -> None:
    return None


async def _list_models() -> list[str]:
    from app.ai_client import list_models

    return await list_models()


def test_the_next_model_ranks_when_the_assigned_one_fails(desk: Desk, ai_on: FakeAi, clean_ai_usage: None, monkeypatch: pytest.MonkeyPatch) -> None:
    # 지정 모델이 5xx — 그 자리에서 다음 모델이 순위를 매기고, 제안 · 추천 응답 · 작업 목록 · 사용량에 실제로 답한 모델이 남는다
    called = _fail_models(monkeypatch, ai_on, "glm-test")
    _ask(desk, "7.1", focus="7.1")

    _run_jobs()

    assert called == ["glm-test"] * 3 + ["second-model"]
    (suggestion,) = run_in_session(lambda session: _scalars(session, select(AiSuggestion)))
    assert (suggestion.model, suggestion.switched_from) == ("second-model", "glm-test")
    (item,) = _ask(desk, "7.1", focus="7.1")["items"]
    assert (item["ai_model"], item["ai_switched_from"]) == ("second-model", "glm-test")
    (recent,) = desk.client.get("/api/ai/jobs/recent", headers=OWNER).json()["requests"]
    assert (recent["jobs"]["done"], recent["model"], recent["switched_from"], recent["tried_models"]) == (1, "second-model", "glm-test", [])
    usage = run_in_session(lambda session: _scalars(session, select(AiUsageEvent).order_by(AiUsageEvent.id)))
    assert [(row.model, row.ok) for row in usage] == [("glm-test", False)] * 3 + [("second-model", True)]


def test_every_model_failing_fails_the_job_once_and_lists_what_was_tried(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch) -> None:
    called = _fail_models(monkeypatch, ai_on, "glm-test", "second-model")
    _ask(desk, "7.1", focus="7.1")

    _run_jobs()

    assert called == ["glm-test"] * 3 + ["second-model"]
    (recent,) = desk.client.get("/api/ai/jobs/recent", headers=OWNER).json()["requests"]
    assert recent["error_counts"] == {"server_error": 1} and recent["tried_models"] == ["glm-test", "second-model"]
    assert recent["retryable"] is True and recent["model"] == "glm-test"  # 처음 부른 모델
    assert run_in_session(lambda session: _scalars(session, select(AiSuggestion))) == []


def test_a_model_switched_off_while_the_job_waited_is_not_called(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch, clean_ai_models: None) -> None:
    # 큐에 쌓인 뒤 지정 모델이 꺼졌다(관리자든 주기 점검이든) — 돌 때 다시 판정해 꺼진 모델은 부르지 않는다
    called = _fail_models(monkeypatch, ai_on)
    _ask(desk, "7.1", focus="7.1")
    run_in_session(lambda session: _disable(session, "glm-test"))

    _run_jobs()

    assert called == ["second-model"]
    (suggestion,) = run_in_session(lambda session: _scalars(session, select(AiSuggestion)))
    assert (suggestion.model, suggestion.switched_from) == ("second-model", "")  # 사람이 고른 모델이 아니라 넘겼다고 알리지 않는다


def test_no_model_switched_on_ranks_by_text_only_and_queues_nothing(desk: Desk, ai_on: FakeAi, clean_ai_models: None) -> None:
    # 모두 꺼짐 — AI가 꺼진 것과 같다: 글자 겹침 후보만 내고 작업을 쌓지 않는다(매핑 화면은 그대로 돈다)
    run_in_session(lambda session: _disable(session, "glm-test"))

    body = _ask(desk, "7.1", focus="7.1")

    assert body["ai"] == {"state": "off"} and _candidates(body, desk, "7.1")
    assert _jobs() == []


def test_an_older_answer_does_not_replace_the_rank_that_matches_now(desk: Desk, ai_on: FakeAi) -> None:
    _ask(desk, "7.2")
    (job,) = _jobs()
    handler = SectionRankHandler()
    loaded = run_in_session(lambda session: handler.load(session, job))
    computed = asyncio.run(handler.compute(job, loaded))
    desk.save("7.1", "Chapter 1/1.1")
    _run_jobs()  # 같은 문단을 지금 입력으로 물은 답이 먼저 남았다
    matching = _suggestion(desk.paragraphs["7.2"])
    assert matching.input_hash != loaded.hashes[desk.paragraphs["7.2"]]

    async def apply(session: AsyncSession) -> str:
        status = await handler.apply(session, job, loaded, computed)
        await session.commit()
        return status

    assert run_in_session(apply) == "stale"  # 옛 입력으로 물은 답이 늦게 왔다 — 맞는 답을 덮지 않는다
    assert _suggestion(desk.paragraphs["7.2"]).input_hash == matching.input_hash
    assert _item(_ask(desk, "7.2"), desk, "7.2")["ai_stale"] is False


# --- 답에서 빠진 문단 · 이어진 거절(전체 검토 R10) ---


def _omit(*paragraph_ids: int):  # noqa: ANN202 — 가짜 AI의 chat
    """가짜 AI — 이 문단들은 답에서 빼먹는다."""
    def chat(data: dict) -> str:
        return _reverse({**data, "paragraphs": [item for item in data["paragraphs"] if item["id"] not in paragraph_ids]})

    return chat


def test_a_paragraph_missing_from_the_answer_is_asked_once_more_alone(desk: Desk, ai_on: FakeAi) -> None:
    skipped = desk.paragraphs["7.2"]
    asked: list[list[int]] = []

    def chat(data: dict) -> str:
        asked.append([item["id"] for item in data["paragraphs"]])
        return (_omit(skipped) if len(asked) == 1 else _reverse)(data)

    ai_on.chat = chat
    _ask(desk, "7.1", "7.2", focus="7.1")

    _run_jobs()

    assert [sorted(ids) for ids in asked] == [sorted([desk.paragraphs["7.1"], skipped]), [skipped]]
    first, again = _jobs()
    assert (again.paragraph_ids, again.request_id, again.priority) == ([skipped], first.request_id, first.priority)
    body = _ask(desk, "7.1", "7.2", focus="7.2")
    assert body["ai"] == {"state": "ready"} and "ai" in _candidates(body, desk, "7.2")[0]["basis"]


def test_a_paragraph_missing_twice_ends_as_no_suggestion(desk: Desk, ai_on: FakeAi) -> None:
    ai_on.chat = _omit(desk.paragraphs["7.2"])
    _ask(desk, "7.1", "7.2", focus="7.1")

    _run_jobs()

    assert len(_jobs()) == 2
    assert _suggestion(desk.paragraphs["7.2"]).ranking == []
    assert _ask(desk, "7.1", "7.2", focus="7.2")["ai"] == {"state": "ready"}  # 또 묻지 않는다
    assert len(_jobs()) == 2


def test_refused_requests_are_asked_again_less_and_less_often(desk: Desk, ai_on: FakeAi, monkeypatch: pytest.MonkeyPatch) -> None:
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(400))

    def ask_after(minutes: int) -> int:
        """끝난 작업들을 minutes분 앞으로 밀고 다시 연다 — 지금까지 쌓인 작업 수."""
        async def _age(session: AsyncSession) -> None:
            for job in await session.scalars(select(AiJob)):
                job.finished_at = now() - timedelta(minutes=minutes)
            await session.commit()

        run_in_session(_age)
        _ask(desk, "7.1", focus="7.1")
        _run_jobs()
        return len(_jobs())

    _ask(desk, "7.1", focus="7.1")
    _run_jobs()
    assert _jobs()[0].error == "client_error"

    assert ask_after(4) == 1
    assert ask_after(6) == 2  # 한 번 거절 — 5분
    assert ask_after(6) == 2 and ask_after(11) == 3  # 두 번 — 10분
    assert ask_after(11) == 3 and ask_after(21) == 4
    assert ask_after(41) == 5
    assert ask_after(59) == 5 and ask_after(61) == 6 and ask_after(61) == 7  # 그 뒤로는 한 시간마다 — 끝까지 막지 않는다
