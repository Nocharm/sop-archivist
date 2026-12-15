"""설명서 채팅(POST /api/manual/ask) — 절 나누기 · 고르기, 고른 절만 싣기, AI 꺼짐 · 실패 때 링크만, 질문을 남기지 않음."""

import asyncio
import json
import os
import time
from collections.abc import Iterator
from pathlib import Path

import httpx2

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import manual_chat
from app.models import AiModelSetting, AiUsageEvent, Employee
from app.settings import settings
from app.sop import meaning
from tests.access_helpers import run_in_session
from tests.ai_helpers import assign_feature_model, build_chat_body, build_embed_body, enable_ai, enable_embed, install_ai_transport
from tests.fake_ai import FakeAi, install_fake_ai

URL = "/api/manual/ask"


def _reply(answer: str, *used: str) -> str:
    return json.dumps({"answer": answer, "used": list(used)}, ensure_ascii=False)
MEMBER = {"X-Dev-User": "qa.member"}

MANUAL = """# 사용 설명서

머리말은 절이 아니다.

## Bundle {#bundles}

Bundle 목록에서 새 Bundle을 만든다.

### 구성원 {#members}

구성원 단추로 사람을 더하거나 뺀다. owner만 구성원을 바꾼다.

![구성원 창](images/members.png)

## 2단계 Assign {#assign}

As-is 문단을 To-be 섹션으로 보낸다.

### 되돌리기 {#assign-undo}

Ctrl+Z로 되돌리고 Ctrl+Y로 다시 한다.

### 제목만 있는 줄

{#가 없는 제목은 앞 절에 붙는다.

## 3단계 Export {#export}

결과 Excel을 받는다.
"""


@pytest.fixture(autouse=True)
def synthetic_manual(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    path = tmp_path / manual_chat.MANUAL_FILE
    path.write_text(MANUAL, encoding="utf-8")
    monkeypatch.setattr(settings, "app_manual_dir", str(tmp_path))
    monkeypatch.setattr(meaning, "_memory", meaning._Memory())
    manual_chat.clear_manual_cache()
    yield path
    manual_chat.clear_manual_cache()


def _count(model: type) -> int:
    async def _go(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(model)) or 0

    return run_in_session(_go)


def test_split_keeps_headings_with_an_id_and_drops_pictures() -> None:
    sections = manual_chat.split_manual(MANUAL)

    assert [section.id for section in sections] == ["bundles", "members", "assign", "assign-undo", "export"]
    undo = next(section for section in sections if section.id == "assign-undo")
    assert "제목만 있는 줄" in undo.text  # id 없는 제목은 앞 절의 본문
    assert "images/members.png" not in next(section for section in sections if section.id == "members").text
    assert "머리말" not in "".join(section.text for section in sections)


def test_the_shipped_manual_splits_into_sections_with_unique_ids() -> None:
    path = Path(__file__).resolve().parents[2] / "frontend" / "public" / "manual" / manual_chat.MANUAL_FILE
    sections = manual_chat.split_manual(path.read_text(encoding="utf-8"))

    ids = [section.id for section in sections]
    assert len(ids) >= 30 and len(ids) == len(set(ids))
    assert {"assign", "assign-undo", "export", "members"} <= set(ids)  # 화면 링크(getManualHref)가 가리키는 절


def test_ai_off_returns_the_matching_sections_only(client: TestClient) -> None:
    response = client.post(URL, json={"question": "구성원을 더하려면?", "screen": "export"}, headers=MEMBER)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ai"] == "off" and body["answer"] is None
    ids = [section["id"] for section in body["sections"]]
    assert ids[0] == "members" and ids[-1] == "export"  # 질문에 맞는 절 먼저, 지금 화면의 절은 끝에
    assert {"id": "members", "title": "구성원"} in body["sections"]


def test_the_ai_gets_only_the_picked_sections_and_answers(client: TestClient, fake_ai: FakeAi) -> None:
    fake_ai.chat = lambda data: _reply("  Ctrl+Z로 되돌립니다.  ", "assign-undo", "nowhere", "assign-undo")

    response = client.post(URL, json={"question": "되돌리기 글쇠가 뭐야?", "screen": "assign"}, headers=MEMBER)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ai"] == "ok" and body["answer"] == "Ctrl+Z로 되돌립니다."
    assert body["cited"] == ["assign-undo"]  # 실은 절 밖의 id · 겹친 id는 버린다
    assert body["model"] == "glm-test"
    (sent,) = fake_ai.requests
    assert set(sent) == {"task", "question", "sections"}
    assert sent["question"] == "되돌리기 글쇠가 뭐야?"
    assert sent["sections"][0]["id"] == "assign-undo"
    assert [section["id"] for section in sent["sections"]] == [section["id"] for section in body["sections"]]
    assert len(sent["sections"]) <= manual_chat.PICKED_PIECES + 1


def test_bold_and_code_marks_are_taken_off_the_answer(client: TestClient, fake_ai: FakeAi) -> None:
    # 화면은 답을 글 그대로 그린다 — 프롬프트가 막는데도 남은 **굵게** · `코드`는 서버가 뗀다(재점검 2026-12-15). 글자 하나 *는 둔다
    fake_ai.chat = lambda data: _reply("**Mark Deleted**(`Del`)를 누릅니다. 2 * 3", "assign-undo")

    body = client.post(URL, json={"question": "삭제 표시는?", "screen": "assign"}, headers=MEMBER).json()

    assert body["answer"] == "Mark Deleted(Del)를 누릅니다. 2 * 3"


def test_an_unreadable_reply_is_a_failure_with_links(client: TestClient, fake_ai: FakeAi) -> None:
    fake_ai.chat = lambda data: "그냥 글"

    body = client.post(URL, json={"question": "구성원"}, headers=MEMBER).json()

    assert body["ai"] == "failed" and body["failure"] == "bad_reply" and body["sections"][0]["id"] == "members"


def test_the_question_is_not_stored(client: TestClient, fake_ai: FakeAi) -> None:
    fake_ai.chat = lambda data: _reply("답")

    async def _features(session: AsyncSession) -> list[str]:
        return list(await session.scalars(select(AiUsageEvent.feature).order_by(AiUsageEvent.id)))

    before = run_in_session(_features)
    client.post(URL, json={"question": "구성원에 대한 비밀스러운 질문 글"}, headers=MEMBER)

    # 사용량 행 하나(기능 이름 · 토큰)뿐 — 그 표에는 글 칸이 없고, 질문을 담는 표도 없다
    assert run_in_session(_features)[len(before):] == ["manual_chat"]
    assert not any("question" in column.name or "answer" in column.name for column in AiUsageEvent.__table__.columns)


def test_a_failed_call_still_returns_the_links(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[httpx2.Request] = []
    enable_ai(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: sent.append(request) or httpx2.Response(500, json={"error": "down"}))

    response = client.post(URL, json={"question": "결과 Excel"}, headers=MEMBER)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ai"] == "failed" and body["failure"] == "server_error" and body["answer"] is None
    assert body["sections"][0]["id"] == "export"
    assert len(sent) == 1  # 사람이 기다리는 대화라 다시 하지 않는다(v2.5.x 검토 L6)


def test_a_model_that_does_not_answer_stops_at_the_limit_with_links(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # Arrange - 모델이 한도보다 오래 답하지 않는다
    async def _slow(request: httpx2.Request) -> httpx2.Response:
        await asyncio.sleep(5)
        return httpx2.Response(200, json=build_chat_body(_reply("늦은 답")))

    enable_ai(monkeypatch)
    monkeypatch.setattr(manual_chat, "MANUAL_CHAT_TIMEOUT_SECONDS", 0.2)
    install_ai_transport(monkeypatch, _slow)

    # Act
    before = _count(AiUsageEvent)
    started = time.perf_counter()
    body = client.post(URL, json={"question": "결과 Excel"}, headers=MEMBER).json()

    # Assert - 한 번 · 한도에서 멈추고 절 링크만, 실패 사용량 한 행
    assert time.perf_counter() - started < 3
    assert body["ai"] == "failed" and body["failure"] == "timeout" and body["sections"][0]["id"] == "export"
    assert _count(AiUsageEvent) == before + 1


def test_no_matching_section_is_no_match_even_with_ai_off(client: TestClient) -> None:
    # AI 꺼짐 문구는 "…도움이 될 수 있습니다:"로 끝나 링크가 없으면 빈다(v2.5.x 검토 N2)
    body = client.post(URL, json={"question": "zzzz qqqq"}, headers=MEMBER).json()

    assert body["ai"] == "no_match" and body["sections"] == []


def test_no_matching_section_does_not_call_the_ai(client: TestClient, fake_ai: FakeAi) -> None:
    response = client.post(URL, json={"question": "zzzz qqqq"}, headers=MEMBER)

    assert response.json() == {"ai": "no_match", "answer": None, "model": None, "failure": None, "sections": [], "cited": []}
    assert fake_ai.requests == []


def test_the_picked_model_answers(client: TestClient, fake_ai: FakeAi, clean_ai_models: None) -> None:
    assign_feature_model("manual_chat", "chat-model")
    fake_ai.chat = lambda data: _reply("답")

    first = client.post(URL, json={"question": "구성원"}, headers=MEMBER)
    second = client.post(URL, json={"question": "구성원", "model": "picked-model"}, headers=MEMBER)

    assert first.json()["model"] == "chat-model" and second.json()["model"] == "picked-model"
    assert [body["model"] for body in fake_ai.bodies] == ["chat-model", "picked-model"]


def test_a_disabled_model_is_422(client: TestClient, fake_ai: FakeAi, clean_ai_models: None) -> None:
    async def _off(session: AsyncSession) -> None:
        session.add(AiModelSetting(model="off-model", is_enabled=False, updated_by="ops.member"))
        await session.commit()

    run_in_session(_off)

    response = client.post(URL, json={"question": "구성원", "model": "off-model"}, headers=MEMBER)

    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "ai_model_unavailable"
    assert fake_ai.requests == []


@pytest.mark.parametrize(
    "body",
    [{"question": ""}, {"question": "   "}, {"question": "x" * (manual_chat.MAX_QUESTION_CHARS + 1)}, {"question": "a", "screen": "../etc"}],
)
def test_bad_input_is_422(client: TestClient, body: dict) -> None:
    assert client.post(URL, json=body, headers=MEMBER).status_code == 422


def test_meaning_ranking_is_used_when_embedding_is_on(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def _embed(text: str) -> list[float]:
        return [1.0, 0.0] if ("Export" in text or "보관" in text) else [0.0, 1.0]

    install_fake_ai(monkeypatch, chat=lambda data: _reply("답"), embed=_embed)

    body = client.post(URL, json={"question": "보관"}, headers=MEMBER).json()  # 글자로는 어느 절과도 겹치지 않는다

    assert body["ai"] == "ok" and body["sections"][0]["id"] == "export"
    assert _count(AiUsageEvent) >= 2  # 절 벡터 · 질문 벡터 · 채팅


def test_the_manual_is_read_again_when_it_changes(client: TestClient, synthetic_manual: Path) -> None:
    client.post(URL, json={"question": "구성원"}, headers=MEMBER)
    synthetic_manual.write_text(MANUAL.replace("{#members}", "{#people}"), encoding="utf-8")
    stat = synthetic_manual.stat()
    os.utime(synthetic_manual, (stat.st_atime, stat.st_mtime + 5))

    body = client.post(URL, json={"question": "구성원"}, headers=MEMBER).json()

    assert body["sections"][0]["id"] == "people"


def test_sections_the_embedding_server_rejects_are_not_sent_again(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[int] = []

    def _embed(request: httpx2.Request) -> httpx2.Response:
        texts = json.loads(request.content)["input"]
        sent.append(len(texts))
        return httpx2.Response(413, json={"error": "too long"}) if len(texts) > 1 else httpx2.Response(200, json=build_embed_body([[1.0, 0.0]]))

    enable_ai(monkeypatch)
    enable_embed(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: _embed(request) if request.url.path.endswith("/embeddings") else httpx2.Response(200, json=build_chat_body(_reply("답"))))

    first = client.post(URL, json={"question": "구성원"}, headers=MEMBER).json()
    second = client.post(URL, json={"question": "구성원"}, headers=MEMBER).json()

    assert first["sections"][0]["id"] == second["sections"][0]["id"] == "members"  # 글자로 골랐다
    assert sent == [5]  # 절 묶음은 한 번만 보냈다 — 거절을 기억한다


def _long_section(marker: str) -> str:
    """PIECE_CHARS를 몇 번 넘는 Assign 절 — 끝 가까이에만 marker가 있다."""
    filler = "\n".join(f"{n}번째 줄은 화면의 다른 단추를 설명한다." for n in range(400))
    return f"{filler}\n{marker}\n"


def test_a_long_section_splits_into_pieces_under_the_limit() -> None:
    section = manual_chat.ManualSection(id="assign", title="2단계 Assign", text="2단계 Assign\n" + _long_section("끝"))

    pieces = manual_chat.split_pieces(section)

    assert len(pieces) > 2
    assert all(len(piece.body) <= manual_chat.PIECE_CHARS for piece in pieces)
    assert "\n".join(piece.body for piece in pieces).split() == section.text.split()  # 글을 잃지 않는다
    assert pieces[1].text.startswith("2단계 Assign\n")  # 둘째 조각부터 제목을 붙여 고른다


def test_a_question_about_the_end_of_a_long_section_gets_that_part(client: TestClient, synthetic_manual: Path, fake_ai: FakeAi) -> None:
    # Arrange - Assign 절 뒤쪽에만 있는 글쇠(앞 4,000자만 싣던 때는 모델에 가지 않았다 — 검토 M2)
    synthetic_manual.write_text(MANUAL.replace("As-is 문단을 To-be 섹션으로 보낸다.", _long_section("다음 Unassigned 문단은 G 글쇠로 간다.")), encoding="utf-8")
    manual_chat.clear_manual_cache()
    fake_ai.chat = lambda data: _reply("G를 누릅니다.", "assign")

    # Act
    body = client.post(URL, json={"question": "다음 Unassigned 문단으로 가는 글쇠?", "screen": "assign"}, headers=MEMBER).json()

    # Assert - 그 조각이 실렸고, 절은 한 번 · 링크는 절 id
    (sent,) = fake_ai.requests
    assign = [section for section in sent["sections"] if section["id"] == "assign"]
    assert len(assign) == 1 and "G 글쇠" in assign[0]["text"]
    assert len(assign[0]["text"]) < len(_long_section("x"))  # 절 전체가 아니라 고른 조각만
    assert [section["id"] for section in body["sections"]].count("assign") == 1
    assert body["ai"] == "ok" and body["cited"] == ["assign"]


def test_the_screen_section_adds_one_piece_when_none_of_it_matches(client: TestClient, synthetic_manual: Path, fake_ai: FakeAi) -> None:
    # Arrange - 질문은 구성원 절에만 맞고, 긴 Assign 절은 지금 화면이다
    synthetic_manual.write_text(MANUAL.replace("As-is 문단을 To-be 섹션으로 보낸다.", _long_section("끝")), encoding="utf-8")
    manual_chat.clear_manual_cache()
    fake_ai.chat = lambda data: _reply("답")

    # Act
    body = client.post(URL, json={"question": "owner만 구성원을 바꾼다", "screen": "assign"}, headers=MEMBER).json()

    # Assert - 화면 절은 끝에 한 조각(첫 조각)만
    (sent,) = fake_ai.requests
    assert body["sections"][0]["id"] == "members" and body["sections"][-1]["id"] == "assign"
    assign = sent["sections"][-1]
    assert assign["id"] == "assign" and assign["text"].startswith("2단계 Assign") and len(assign["text"]) <= manual_chat.PIECE_CHARS


def test_an_inactive_account_is_403(client: TestClient, fake_ai: FakeAi) -> None:
    # 설명서는 모두의 것이라 권한은 로그인만이지만, 퇴직자는 다른 화면처럼 막는다(v2.5.x 검토 T8)
    async def _set_active(session: AsyncSession, active: bool) -> None:
        employee = await session.get(Employee, "qa.member")
        assert employee is not None
        employee.active = active
        await session.commit()

    run_in_session(lambda session: _set_active(session, False))
    try:
        response = client.post(URL, json={"question": "구성원"}, headers=MEMBER)
    finally:
        run_in_session(lambda session: _set_active(session, True))

    assert (response.status_code, response.json()["detail"]["code"]) == (403, "inactive_account")
    assert fake_ai.requests == []
