"""Change summary · 사유 AI 제안 — 요청이 작업 하나를 쌓고(같은 물음은 한 번만), 가짜 AI의 답이 제안 행에만 남는다. 사람마다 번갈아 꺼내기와 "앞에 n개",
사유 후보(묶음 → 다른 언어 → Pick list), 원문에 없는 숫자."""

import asyncio
import json
import logging

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.settings import settings
from app.sop.ai.jobs import QueuedJob, count_ahead
from app.sop.ai.runner import claim_next_job, run_jobs_until_idle
from app.sop.ai.summary_rules import (
    ADDED_RULES,
    ENTERED_JUSTIFICATION_RULES,
    ENTERED_RULES,
    ENTERED_SUMMARY_RULES,
    PROMPTS,
    SAME_PROMPTS,
    LangCandidates,
    break_items,
    build_candidates,
    find_shared_first_line,
    find_unknown_numbers,
    parse_summary_reply,
)
from app.models import AiModelSetting
from app.sop.models import AiJob, ChangeSummarySuggestion, DocLine, DocParagraph, Mapping
from tests.access_helpers import run_in_session
from tests.ai_helpers import assign_feature_model
from tests.fake_ai import FakeAi, install_fake_ai
from tests.sop_helpers import OUTSIDER, OWNER
from tests.test_mappings_api import Desk, inline_extract, permissions  # noqa: F401 -- autouse 준비를 함께 쓴다
from tests.tobe_only_helpers import MarkDesk

REPLY = {
    "kinds": ["reworded", "bogus"],
    "brief": {"en": "Nozzle check is reworded.", "ko": "노즐 점검 문장을 고침."},
    "itemized": {"en": "1) Nozzle check is reworded. 2) 9 bar is added.", "ko": "1) 문장을 고침."},
    "standard": {"en": "The sentence has been updated without changing its meaning.", "ko": "뜻은 같고 문장만 고침."},
    "justification": {"en": {"write": "Wording is simplified."}, "ko": None},
}


@pytest.fixture
def ai(monkeypatch: pytest.MonkeyPatch) -> FakeAi:
    return install_fake_ai(monkeypatch, chat=lambda data: json.dumps(REPLY))


@pytest.fixture
def desk(client: TestClient) -> Desk:
    desk = Desk(client)
    desk.save({"op": "set", "sources": [desk.source("7.4.1")], "targets": [desk.target("Chapter 1/1.1")], "origin": "human"})
    return desk


def _url(desk: Desk) -> str:
    card = next(item for item in desk.read()["paragraphs"] if item["id"] == desk.paragraphs["7.4.1"])["cards"][0]
    return f"/api/bundles/{desk.bundle_id}/mappings/{card['id']}/change-summary"


def _ask(desk: Desk, *, force: bool = False, **entered: str):  # noqa: ANN202 -- httpx 응답
    body = {"force": force, **({"entered": entered} if entered else {})}
    return desk.client.post(f"{_url(desk)}/suggest", json=body, headers=OWNER)


def _state(desk: Desk) -> dict:
    response = desk.client.get(_url(desk), headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()


def _count_jobs() -> int:
    async def count(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(AiJob))

    return run_in_session(count)


def test_a_request_runs_once_and_lands_only_in_suggestions(desk: Desk, ai: FakeAi, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    asked, twice = _ask(desk), _ask(desk)
    asyncio.run(run_jobs_until_idle())
    done, again = _state(desk), _ask(desk)

    assert (asked.json()["state"], asked.json()["ahead"], twice.json()["state"]) == ("queued", 0, "queued")
    assert done["state"] == "done" and again.json()["state"] == "done" and _count_jobs() == 1 and len(ai.requests) == 1
    suggestion = done["suggestion"]
    assert suggestion["kinds"] == ["reworded"]
    assert suggestion["texts"]["itemized"]["en"] == "1) Nozzle check is reworded.\n2) 9 bar is added."
    assert suggestion["numbers"]["itemized"]["en"] == ["9"]
    assert suggestion["justification"] == {"en": {"text": "Wording is simplified.", "origin": "written", "numbers": []}, "ko": None}

    async def read(session: AsyncSession) -> list[tuple[str, str]]:
        return [(row.change_summary, row.justification_extra) for row in await session.scalars(select(Mapping))]

    assert run_in_session(read) == [("", "")]  # G9 — 사람이 눌러야 들어간다
    logged = " ".join(record.getMessage() for record in caplog.records if record.name.startswith("app"))
    assert "노즐" not in logged and "Nozzle check" not in logged  # G10


def test_force_asks_again_and_keeps_the_old_suggestion_meanwhile(desk: Desk, ai: FakeAi) -> None:
    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    forced = _ask(desk, force=True).json()

    assert forced["state"] == "queued" and forced["suggestion"] is not None
    asyncio.run(run_jobs_until_idle())
    assert _state(desk)["state"] == "done" and len(ai.requests) == 2


def test_a_text_changed_while_asking_goes_stale(desk: Desk, ai: FakeAi) -> None:
    _ask(desk)

    async def rewrite(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.id == desk.lines["7.4.1"][1]).values(text="점검 결과를 전자 기록에 적는다."))
        await session.commit()

    run_in_session(rewrite)
    asyncio.run(run_jobs_until_idle())

    async def count(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(ChangeSummarySuggestion))

    assert run_in_session(count) == 0 and ai.requests == [] and _state(desk)["state"] == "none"


def test_an_unreadable_reply_fails_and_can_be_asked_again(desk: Desk, ai: FakeAi) -> None:
    ai.chat = lambda _data: "not json"
    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    failed = _state(desk)

    assert (failed["state"], failed["error"], failed["suggestion"]) == ("failed", "invalid_reply", None)
    assert _ask(desk).json()["state"] == "queued"


def test_refusals(desk: Desk, client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    off = _ask(desk)
    assert off.status_code == 503 and off.json()["detail"]["code"] == "ai_off" and _state(desk)["state"] == "off"
    monkeypatch.setattr(settings, "ai_enabled", True)
    assert client.post(f"{_url(desk)}/suggest", json={}, headers=OUTSIDER).status_code == 404
    card_id = int(_url(desk).split("/")[-2])
    desk.save({"op": "edit_row", "mapping_id": card_id, "unchanged_override": "unchanged"})
    assert _state(desk)["state"] == "off"  # 켜진 모델이 없다 — 바뀌지 않은 행에서도 단추를 그리지 않게


def test_an_unchanged_row_is_asked_when_a_person_asks(desk: Desk, ai: FakeAi) -> None:
    """바뀌지 않음으로 표시한 행도 청하면 묻는다(사용자 결정 2026-12-30) — 한 번 더 확인받는 것은 화면이다. AI 글은 그 행에 AI 글로 들어간다."""
    card_id = int(_url(desk).split("/")[-2])
    desk.save({"op": "edit_row", "mapping_id": card_id, "unchanged_override": "unchanged"})
    before = _state(desk)["state"]

    asked = _ask(desk)
    asyncio.run(run_jobs_until_idle())
    done = _state(desk)
    desk.save({"op": "edit_row", "mapping_id": card_id, "change_summary": {"source": "ai", "text": "Nozzle check is reworded.", "style": "brief", "lang": "en"}})

    assert (before, asked.json()["state"], done["state"]) == ("same", "queued", "done")
    card = next(item for item in desk.read()["paragraphs"] if item["id"] == desk.paragraphs["7.4.1"])["cards"][0]
    assert (card["state"], card["change_summary"]["source"]) == ("same", "ai")


def test_a_row_with_the_same_text_is_asked_without_looking_for_a_change(desk: Desk, ai: FakeAi) -> None:
    async def copy(session: AsyncSession) -> None:
        tobe = [line.text for line in await session.scalars(select(DocLine).where(DocLine.paragraph_id == desk.target("Chapter 1/1.1")["id"]).order_by(DocLine.id))]
        for line_id, text in zip(desk.lines["7.4.1"], tobe[-len(desk.lines["7.4.1"]):], strict=True):
            await session.execute(update(DocLine).where(DocLine.id == line_id).values(text=text, number_hidden_len=0))
        await session.commit()

    run_in_session(copy)
    assert _state(desk)["state"] == "same"
    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    assert ai.messages[0][0]["content"] == "\n\n".join(SAME_PROMPTS) and _state(desk)["suggestion"]["match"] is None


def test_the_suggestion_says_whether_the_two_texts_belong_together(desk: Desk, ai: FakeAi) -> None:
    match = {"verdict": "unrelated", "asis": {"en": "Nozzle check", "ko": "노즐 점검"}, "tobe": {"en": "Training plan"}}
    ai.chat = lambda _data: json.dumps({**REPLY, "match": match})
    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    suggestion = _state(desk)["suggestion"]

    assert suggestion["match"] == match
    assert suggestion["texts"]["brief"]["en"] == "Nozzle check is reworded."  # 글은 그대로 싣는다 — 접어 두는 것은 화면이다


def test_the_rows_own_saved_texts_are_not_its_examples(desk: Desk, ai: FakeAi) -> None:
    """묻는 행의 글은 따라 쓸 본보기가 아니다 — 화면이 이미 쓴 글(entered)로 싣는다. 다른 행의 글을 본보기로 싣는 것은 아래 실은 행 시험이 본다."""
    card_id = int(_url(desk).split("/")[-2])
    desk.save({"op": "edit_row", "mapping_id": card_id, "justification_extra": "Moved to the WI.",
               "change_summary": {"source": "manual", "text": "Nozzle check is moved."}})
    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    (data,) = ai.requests
    assert data["examples"] == [] and "Moved to the WI." not in json.dumps(data) and "entered" not in data
    assert "1.1" in data["tobe_section"] and "노즐" in data["asis"]


def _read_payloads() -> list[dict]:
    async def read(session: AsyncSession) -> list[dict]:
        return [job.payload for job in await session.scalars(select(AiJob).order_by(AiJob.id))]

    return run_in_session(read)


def test_texts_already_written_are_sent_along_and_leave_no_copy(desk: Desk, ai: FakeAi, caplog: pytest.LogCaptureFixture) -> None:
    """저장 전 글도 참고로 싣고, 끝나면 어느 칸이었는지만 남긴다. 그 글에만 있는 숫자는 그대로 알린다."""
    caplog.set_level(logging.DEBUG)
    ai.chat = lambda _data: json.dumps({**REPLY, "brief": {"en": "Pressure is 0.87 bar.", "ko": "압력을 고침."}})
    _ask(desk, justification="Audit finding 0.87.", change_summary="N/A")
    asyncio.run(run_jobs_until_idle())

    (data,), (messages,) = ai.requests, ai.messages
    prompt = messages[0]["content"]
    assert data["entered"] == {"justification": "Audit finding 0.87."}  # 채우기 표시(N/A)는 말이 아니다
    assert ENTERED_RULES in prompt and ENTERED_JUSTIFICATION_RULES in prompt and ENTERED_SUMMARY_RULES not in prompt
    suggestion = _state(desk)["suggestion"]
    assert suggestion["entered"] == ["justification"] and suggestion["numbers"]["brief"]["en"] == ["0.87"]
    (payload,) = _read_payloads()
    assert "entered" not in payload and payload["entered_fields"] == ["justification"]
    assert "Audit finding" not in " ".join(record.getMessage() for record in caplog.records if record.name.startswith("app"))


def test_a_stored_answer_is_reused_until_asked_again(desk: Desk, ai: FakeAi) -> None:
    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    kept = _ask(desk, change_summary="Nozzle check is reworded.").json()
    assert (kept["state"], kept["suggestion"]["entered"], len(ai.requests)) == ("done", [], 1)

    _ask(desk, force=True, change_summary="Nozzle check is reworded.", justification=" ")
    asyncio.run(run_jobs_until_idle())
    assert ai.requests[1]["entered"] == {"change_summary": "Nozzle check is reworded."}
    assert _state(desk)["suggestion"]["entered"] == ["change_summary"]


def test_a_failed_job_keeps_the_written_text_for_retry_and_a_stale_one_does_not(desk: Desk, ai: FakeAi) -> None:
    ai.chat = lambda _data: "not json"
    _ask(desk, change_summary="Nozzle check is reworded.")
    asyncio.run(run_jobs_until_idle())
    assert _read_payloads()[0]["entered"] == {"change_summary": "Nozzle check is reworded."}

    _ask(desk, change_summary="Nozzle check is reworded.")

    async def rewrite(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.id == desk.lines["7.4.1"][1]).values(text="점검 결과를 전자 기록에 적는다."))
        await session.commit()

    run_in_session(rewrite)
    asyncio.run(run_jobs_until_idle())
    assert "entered" not in _read_payloads()[1]


def test_written_text_is_clipped_and_a_nul_is_refused(desk: Desk, ai: FakeAi) -> None:
    assert _ask(desk, change_summary="a\x00b").status_code == 422
    _ask(desk, change_summary="a" * 5000)
    asyncio.run(run_jobs_until_idle())
    assert len(ai.requests[0]["entered"]["change_summary"]) == 2001  # 자른 자리의 … 하나


def _mark_card(desk: MarkDesk, label: str) -> dict:
    added = desk.get("/to-be-only")["added"]
    return next(item["card"] for item in added if item["paragraph_id"] == desk.paragraph(label))


def _ask_mark(desk: MarkDesk, label: str) -> str:
    """실은 행의 AI 요약을 청하고 끝까지 돌린다 — 상태를 읽을 주소를 돌려준다."""
    url = f"/mappings/{_mark_card(desk, label)['id']}/change-summary"
    asked = desk.client.post(f"/api/bundles/{desk.bundle_id}{url}/suggest", json={"force": False}, headers=OWNER)
    assert asked.status_code == 200 and asked.json()["state"] == "queued", asked.text
    asyncio.run(run_jobs_until_idle())
    return url


def test_an_added_row_asks_with_no_asis_and_says_the_text_is_only_in_the_tobe(client: TestClient, ai: FakeAi) -> None:
    """새로 더함 설계 §11 — 견줄 As-is가 없으니 옮긴 글이 아니라 새 글로 묻는다. 숫자는 To-be 글과만 견준다."""
    desk = MarkDesk(client)
    desk.mark("added", "2")

    url = _ask_mark(desk, "2")

    (data,), (messages,) = ai.requests, ai.messages
    assert data["asis"] == "" and "Alpha" in data["tobe"]
    assert ADDED_RULES in messages[0]["content"]
    done = desk.get(url)
    assert done["state"] == "done" and done["suggestion"]["numbers"]["itemized"]["en"] == ["9"]


def test_an_ordinary_row_is_asked_as_before(desk: Desk, ai: FakeAi) -> None:
    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    (messages,) = ai.messages
    assert messages[0]["content"] == "\n\n".join(PROMPTS)
    assert ADDED_RULES not in messages[0]["content"]


def test_examples_come_from_rows_of_the_same_kind(client: TestClient, ai: FakeAi) -> None:
    """옮긴 글을 적은 말과 새 글을 적은 말은 서로 본보기가 되지 않는다 — 사유 후보는 함께 쓴다."""
    desk = MarkDesk(client)
    desk.send("1", "3")
    moved = next(item for item in desk.get("/mappings")["paragraphs"] if item["id"] == desk.paragraph("1", "asis"))["cards"][0]
    desk.mark("added", "1", "2")
    desk.edit_mark(moved["id"], change_summary={"source": "manual", "text": "The scope is moved."}, justification_extra="New template.")
    desk.edit_mark(_mark_card(desk, "1")["id"], change_summary={"source": "manual", "text": "A purpose section is added."})

    _ask_mark(desk, "2")

    (data,) = ai.requests
    assert data["examples"] == ["A purpose section is added."]
    assert [item["text"] for item in data["justifications"]["en"]] == ["New template."]


def test_a_left_out_row_gives_no_example(client: TestClient, ai: FakeAi) -> None:
    """뺀 행의 글은 사람이 싣지 않기로 한 것이다."""
    desk = MarkDesk(client)
    desk.mark("added", "1", "2")
    desk.edit_mark(_mark_card(desk, "1")["id"], change_summary={"source": "manual", "text": "A purpose section is added."})
    desk.mark("no_row", "1")

    _ask_mark(desk, "2")

    assert ai.requests[0]["examples"] == []


def test_an_added_row_without_text_is_not_asked(client: TestClient, ai: FakeAi) -> None:
    """글 없는 그림 문단 — 물으면 모델이 없는 내용을 지어낸다."""
    desk = MarkDesk(client)
    desk.mark("added", "2")
    card, paragraph_id = _mark_card(desk, "2"), desk.paragraph("2")

    async def make_figure(session: AsyncSession) -> None:
        await session.execute(update(DocParagraph).where(DocParagraph.id == paragraph_id).values(label_kind="figure"))
        await session.execute(update(DocLine).where(DocLine.paragraph_id == paragraph_id).values(kind="figure", text="", number_hidden_len=0))
        await session.commit()

    run_in_session(make_figure)
    url = f"/mappings/{card['id']}/change-summary"

    asked = client.post(f"/api/bundles/{desk.bundle_id}{url}/suggest", json={"force": False}, headers=OWNER)

    assert (asked.status_code, asked.json()["detail"]["code"]) == (422, "change_summary_no_text")
    assert desk.get(url)["state"] == "same" and ai.requests == []


def test_jobs_take_turns_between_people(desk: Desk) -> None:
    async def pile(session: AsyncSession) -> None:
        for login_id, count in (("a", 12), ("b", 1), ("c", 1)):
            for _ in range(count):
                session.add(AiJob(bundle_id=desk.bundle_id, kind="change_summary", status="queued", paragraph_ids=[], requested_by=login_id))
                await session.flush()
        await session.commit()

    run_in_session(pile)

    async def claim() -> list[int | None]:
        return [await claim_next_job() for _ in range(4)]

    claimed = asyncio.run(claim())

    async def owners(session: AsyncSession) -> list[str]:
        found = {job.id: job.requested_by for job in await session.scalars(select(AiJob))}
        return [found[job_id] for job_id in claimed]

    assert run_in_session(owners) == ["a", "b", "c", "a"]


def test_count_ahead_follows_the_turns() -> None:
    queued = [QueuedJob(at, 1, "a", "ra") for at in range(1, 13)] + [QueuedJob(13, 1, "b", "rb"), QueuedJob(14, 1, "b", "rb2"), QueuedJob(15, 5, "c", "rc")]

    assert count_ahead(queued, queued[12]) == 1  # b의 첫 작업 — a 하나만 앞
    assert count_ahead(queued, queued[13]) == 3  # b의 둘째 — 제 앞 작업 하나 + a 둘
    assert count_ahead(queued, queued[14]) == 14  # 낮은 순위는 사람 작업이 모두 앞


def test_candidates_come_from_the_bundle_then_the_other_language_then_the_list() -> None:
    both = build_candidates(["Moved to the WI.", "WI로 옮김."], [("Listed.", "en")], fallback_lang="ko")
    one = build_candidates(["Moved to the WI."], [], fallback_lang="ko")
    none = build_candidates([], [("Listed.", "en"), ("목록 글.", "ko")], fallback_lang="ko")

    assert {lang: (found.texts, found.origin) for lang, found in both.items()} == {"en": (("Moved to the WI.",), "bundle"), "ko": (("WI로 옮김.",), "bundle")}
    assert (one["ko"].texts, one["ko"].origin) == (("Moved to the WI.",), "bundle_other")
    assert (none["en"].texts, none["ko"].texts, none["en"].origin) == (("Listed.",), ("목록 글.",), "list")


def test_a_shared_first_line_needs_two_texts_with_more_than_one_line() -> None:
    assert find_shared_first_line(["Restructured.\nA", "Restructured.\nB", "Other.\nC"]) == "Restructured."
    assert find_shared_first_line(["Restructured.\nA", "Other.\nB"]) == ""
    assert find_shared_first_line(["Same", "Same"]) == ""


@pytest.mark.parametrize(("answer", "expected"), [
    ({"pick": 2}, {"text": "B", "from": "bundle", "head": ""}),
    ({"pick": 9}, None),
    ({"write": "Typo fixed."}, {"text": "Shared.\nTypo fixed.", "from": "written", "head": "Shared."}),
    ({"write": "Shared. Typo fixed."}, {"text": "Shared.\nTypo fixed.", "from": "written", "head": "Shared."}),
    ({"write": "x" * 121}, None),
    (None, None),
])
def test_the_justification_answer(answer: dict | None, expected: dict | None) -> None:
    reply = json.dumps({**REPLY, "justification": {"en": answer}})

    result = parse_summary_reply(reply, {"en": LangCandidates(texts=("A", "B"), head="Shared.")}, ["text"])

    assert result is not None and result.justification == {"en": expected, "ko": None}


def test_a_reply_without_any_summary_is_unreadable() -> None:
    assert parse_summary_reply('{"kinds": []}', {}, []) is None


@pytest.mark.parametrize("odd", [{"match": {"verdict": "maybe"}}, {"match": "ok"}, {"standard": None}, {"kinds": None}, {"justification": {"en": 3}}, {"itemized": {"en": ["a"], "ko": "나"}}])
def test_one_odd_field_does_not_throw_the_whole_reply_away(odd: dict) -> None:
    result = parse_summary_reply(json.dumps({"brief": {"en": "Reworded."}, **odd}), {}, [])

    assert result is not None and result.texts["brief"] == {"en": "Reworded."} and result.match is None


def test_numbers_missing_from_the_sources() -> None:
    sources = ["Target 0.5-0.78 bar, 1,000 mL", "0.68 bar", "WI-QA-0201 1.5 Pump"]

    assert find_unknown_numbers("1) 0.5에서 0.68로 바꿈. 2) 1000 mL를 유지함.", sources) == []  # 항목 번호 · 조사 · 천 단위
    assert find_unknown_numbers("The step is split into 2 steps at 1.5.", sources) == ["2"]


def test_items_break_into_lines_only_when_numbered_from_one() -> None:
    assert break_items("1) A is added. 2) B (see 3) is removed.") == "1) A is added.\n2) B (see 3) is removed."
    assert break_items("Steps 2) and 3) are removed.") == "Steps 2) and 3) are removed."


def test_the_summary_uses_the_assigned_model_and_names_it_on_the_suggestion(desk: Desk, ai: FakeAi, clean_ai_models: None) -> None:
    assign_feature_model("change_summary", "summary-model")

    _ask(desk)
    asyncio.run(run_jobs_until_idle())

    assert [body["model"] for body in ai.bodies] == ["summary-model"]
    assert run_in_session(lambda session: _scalar_models(session)) == ["summary-model"]


async def _scalar_models(session: AsyncSession) -> list[str]:
    return list(await session.scalars(select(ChangeSummarySuggestion.model)))


def test_summary_request_with_model_runs_on_that_model(desk: Desk, ai: FakeAi, clean_ai_models: None) -> None:
    assign_feature_model("change_summary", "summary-model")

    asked = desk.client.post(f"{_url(desk)}/suggest", json={"force": False, "model": "picked-model"}, headers=OWNER)
    asyncio.run(run_jobs_until_idle())

    assert asked.status_code == 200, asked.text
    assert [body["model"] for body in ai.bodies] == ["picked-model"]  # 사람이 고른 것이 지정보다 먼저
    assert _state(desk)["suggestion"]["model"] == "picked-model"


def test_a_picked_model_that_is_off_is_skipped_and_the_suggestion_says_so(desk: Desk, ai: FakeAi, clean_ai_models: None) -> None:
    # 사람이 고른 모델이 꺼져 있어도 거절하지 않는다 — 차례의 다음 모델이 쓰고, 제안과 작업 목록에 넘긴 모델이 남는다(사용자 결정 2026-12-16)
    run_in_session(lambda session: _add_setting(session, "off-model", is_enabled=False))

    asked = desk.client.post(f"{_url(desk)}/suggest", json={"force": False, "model": "off-model"}, headers=OWNER)
    asyncio.run(run_jobs_until_idle())

    assert asked.status_code == 200 and asked.json()["state"] == "queued", asked.text
    state = _state(desk)
    assert state["state"] == "done"
    assert (state["suggestion"]["model"], state["suggestion"]["switched_from"]) == ("glm-test", "off-model")
    assert [body["model"] for body in ai.bodies] == ["glm-test"]  # 꺼진 모델은 부르지 않는다
    (recent,) = desk.client.get("/api/ai/jobs/recent", headers=OWNER).json()["requests"]
    assert (recent["model"], recent["switched_from"]) == ("glm-test", "off-model")


def test_a_picked_model_switched_off_before_the_run_falls_over_to_the_next(desk: Desk, ai: FakeAi, clean_ai_models: None) -> None:
    # 큐에 있던 작업의 모델이 꺼졌다 — 돌 때 다시 판정해 다음 모델이 답한다(그전에는 config 실패였다)
    asked = desk.client.post(f"{_url(desk)}/suggest", json={"force": False, "model": "picked-model"}, headers=OWNER)
    assert asked.status_code == 200 and asked.json()["state"] == "queued", asked.text
    run_in_session(lambda session: _add_setting(session, "picked-model", is_enabled=False))  # 쌓은 뒤 관리자가 껐다

    asyncio.run(run_jobs_until_idle())

    state = _state(desk)
    assert state["state"] == "done" and state["suggestion"]["switched_from"] == "picked-model"
    assert [body["model"] for body in ai.bodies] == ["glm-test"]


def test_no_model_switched_on_reads_as_off_and_refuses_a_request(desk: Desk, ai: FakeAi, clean_ai_models: None) -> None:
    # 켜진 모델이 하나도 없다 — AI가 꺼진 것처럼 보이고(단추 없음), 그래도 온 요청은 rule.ai_no_model
    run_in_session(lambda session: _add_setting(session, "glm-test", is_enabled=False))

    asked = _ask(desk)

    assert asked.status_code == 503 and asked.json()["detail"]["code"] == "ai_no_model"
    assert _state(desk)["state"] == "off" and _count_jobs() == 0


def test_a_job_whose_models_all_went_off_fails_as_no_model(desk: Desk, ai: FakeAi, clean_ai_models: None) -> None:
    assert _ask(desk).json()["state"] == "queued"
    run_in_session(lambda session: _add_setting(session, "glm-test", is_enabled=False))  # 쌓은 뒤 모든 모델이 꺼졌다

    asyncio.run(run_jobs_until_idle())

    (recent,) = desk.client.get("/api/ai/jobs/recent", headers=OWNER).json()["requests"]
    assert recent["error_counts"] == {"no_model": 1} and recent["retryable"] is False
    assert ai.bodies == []


async def _add_setting(session: AsyncSession, model: str, *, is_enabled: bool) -> None:
    session.add(AiModelSetting(model=model, is_enabled=is_enabled, updated_by="ops.member"))
    await session.commit()
