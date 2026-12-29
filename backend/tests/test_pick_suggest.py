"""한글로 쓴 글의 영문 추천 · 영문으로 바꾸기 — 뜻이 가까운 차례, 임베딩 · 사내 모델이 꺼졌을 때, 읽지 못한 답."""

from collections.abc import Iterator

import httpx2
import pytest
from fastapi.testclient import TestClient

from app.settings import settings
from app.sop import meaning, pick_suggest
from tests.ai_helpers import build_chat_body, build_embed_body, enable_embed, install_ai_transport, read_payload
from tests.sop_helpers import ADMIN, OWNER

ENTERED = "중복 내용이라 7.3으로 통합함"
VECTORS = {"Merged because of duplicate content.": [1.0, 0.1], "Moved to the WI.": [0.5, 1.0], "Removed as obsolete.": [0.1, 1.0], ENTERED: [1.0, 0.0]}


@pytest.fixture(autouse=True)
def setup(clean_directory: None, clean_ai_usage: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    monkeypatch.setattr(meaning, "_memory", meaning._Memory())
    pick_suggest.clear_pick_vectors()
    yield
    pick_suggest.clear_pick_vectors()


@pytest.fixture
def picks(client: TestClient) -> list[int]:
    """영문 셋 · 한글 하나 — 시험이 끝나면 끈다(전사 공용 표라 다른 시험의 목록에 섞이지 않게)."""
    bodies = [{"field": "justification", "text": text, "lang": "en"} for text in VECTORS if text != ENTERED]
    bodies.append({"field": "justification", "text": "중복 내용 통합", "lang": "ko"})
    ids = [client.post("/api/admin/pick-lists", json=body, headers=ADMIN).json()["id"] for body in bodies]
    yield ids
    for pick_id in ids:
        client.patch(f"/api/admin/pick-lists/{pick_id}", json={"active": False}, headers=ADMIN)


def _suggest(client: TestClient) -> dict:
    response = client.post("/api/pick-lists/suggest", json={"field": "justification", "text": ENTERED}, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()


def test_english_texts_come_closest_first_and_their_vectors_are_kept(
    client: TestClient, picks: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    enable_embed(monkeypatch)
    sent: list[list[str]] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        sent.append(read_payload(request)["input"])
        return httpx2.Response(200, json=build_embed_body([VECTORS.get(text, [0.0, 1.0]) for text in sent[-1]]))

    install_ai_transport(monkeypatch, answer)

    first = _suggest(client)
    n_calls = len(sent)
    _suggest(client)

    assert [item["text"] for item in first["items"]][:2] == ["Merged because of duplicate content.", "Moved to the WI."]
    assert {item["lang"] for item in first["items"]} == {"en"} and len(first["items"]) == 3
    assert first["can_translate"] is False
    assert sent[n_calls:] == [[ENTERED]]  # 두 번째부터는 쓴 글만 묻는다


def test_a_dead_or_missing_embedding_server_leaves_the_list_empty(
    client: TestClient, picks: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert _suggest(client)["items"] == []
    enable_embed(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(503, json={}))
    assert _suggest(client)["items"] == []


def test_translate_returns_the_models_text_or_why_not(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def ask() -> dict:
        response = client.post("/api/pick-lists/translate", json={"text": ENTERED}, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()

    assert ask() == {"text": None, "failure": "off"}

    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "ai_base_url", "http://ai.test/v1")
    monkeypatch.setattr(settings, "ai_model", "chat-test")
    replies = iter(['{"text": "Merged into 7.3 because the content was duplicated."}', "not json"])
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(200, json=build_chat_body(next(replies))))

    assert ask() == {"text": "Merged into 7.3 because the content was duplicated.", "failure": None}
    assert ask() == {"text": None, "failure": "bad_reply"}
