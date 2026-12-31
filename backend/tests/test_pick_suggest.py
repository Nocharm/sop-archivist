"""한글로 쓴 글의 영문 추천 · 영문으로 바꾸기 — 뜻이 가까운 차례, 임베딩 · 사내 모델이 꺼졌을 때, 읽지 못한 답."""

import asyncio
import json
from collections.abc import Iterator

import httpx2
import pytest
from fastapi.testclient import TestClient

from app.settings import settings
from app.sop import meaning, pick_suggest
from tests.ai_helpers import build_chat_body, build_embed_body, enable_embed, install_ai_transport, read_payload
from tests.sop_helpers import ADMIN, OUTSIDER, OWNER, create_bundle
from tests.test_mappings_api import Desk, inline_extract, permissions  # noqa: F401 -- autouse 준비를 함께 쓴다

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
        return httpx2.Response(200, json=build_embed_body([VECTORS.get(text, [-1.0, 0.0]) for text in sent[-1]]))

    install_ai_transport(monkeypatch, answer)

    fourth = client.post("/api/admin/pick-lists", json={"field": "justification", "text": "Out of scope.", "lang": "en"}, headers=ADMIN).json()["id"]
    first = _suggest(client)
    n_calls = len(sent)
    _suggest(client)
    client.patch(f"/api/admin/pick-lists/{fourth}", json={"active": False}, headers=ADMIN)

    assert [item["text"] for item in first["items"]][:2] == ["Merged because of duplicate content.", "Moved to the WI."]
    assert {item["lang"] for item in first["items"]} == {"en"} and first["items"][-1]["text"] == "Out of scope."  # 셋 뒤의 것도 모두 온다
    assert first["can_translate"] is False
    assert sent[n_calls:] == [[ENTERED]]  # 두 번째부터는 쓴 글만 묻는다


def test_a_dead_or_missing_embedding_server_leaves_the_list_empty(
    client: TestClient, picks: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert _suggest(client)["items"] == []
    enable_embed(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(503, json={}))
    assert _suggest(client)["items"] == []


REPLY = '{"text": "Merged into 7.3 because the content was duplicated."}'


def _enable_chat(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "ai_base_url", "http://ai.test/v1")
    monkeypatch.setattr(settings, "ai_model", "chat-test")


def _translate(client: TestClient, bundle_id: int, headers: dict[str, str] = OWNER, **body: object):  # noqa: ANN202 -- httpx 응답
    return client.post(f"/api/bundles/{bundle_id}/pick-lists/translate", json={"field": "justification", "text": ENTERED, **body}, headers=headers)


def test_translate_returns_the_models_text_or_why_not(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bundle_id = create_bundle(client)["id"]
    assert _translate(client, bundle_id).json() == {"text": None, "wording": None, "failure": "off"}

    _enable_chat(monkeypatch)
    replies = iter([REPLY, "not json"])
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(200, json=build_chat_body(next(replies))))

    first = _translate(client, bundle_id).json()
    assert (first["text"], first["failure"]) == ("Merged into 7.3 because the content was duplicated.", None)
    assert _translate(client, bundle_id).json() == {"text": None, "wording": None, "failure": "bad_reply"}
    assert _translate(client, bundle_id, OUTSIDER).status_code == 404


def test_translate_sends_the_wording_of_the_bundle_the_list_and_the_target_titles(
    client: TestClient, picks: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    desk = Desk(client)
    texts = {"7.4": "Consolidated due to duplicate content.", "7.4.1": "Consolidated due to duplicate content.", "7.4.2": "Moved for the operator.", "7.5": "한글로 쓴 사유"}
    for key, text in texts.items():
        saved = desk.save({"op": "set", "sources": [desk.source(key)], "targets": [desk.target("Chapter 1/1.1")], "origin": "human"})
        card = next(row["id"] for row in saved["rows_changed"] if row["source_id"] == desk.paragraphs[key])
        desk.save({"op": "edit_row", "mapping_id": card, "justification_extra": text})
    other = create_bundle(client)["id"]
    _enable_chat(monkeypatch)
    sent: list[dict] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        content = read_payload(request)["messages"][-1]["content"]
        sent.append(json.loads(content[content.index("{") : content.rindex("}") + 1].split("\n")[0]))
        return httpx2.Response(200, json=build_chat_body(REPLY))

    install_ai_transport(monkeypatch, answer)

    reply = _translate(client, desk.bundle_id, mapping_ids=[card]).json()

    assert sent[0]["used"] == ["Consolidated due to duplicate content.", "Moved for the operator."]  # 많이 쓴 차례, 한글 글은 뺀다
    assert set(sent[0]["listed"]) == {text for text in VECTORS if text != ENTERED}
    assert sent[0]["titles"] and all(isinstance(title, str) for title in sent[0]["titles"])
    assert reply["wording"] == {"used": 2, "listed": 3, "titles": len(sent[0]["titles"])}

    # 다른 묶음의 글과 다른 묶음의 카드는 새지 않는다
    assert _translate(client, other, mapping_ids=[card]).status_code == 200
    assert (sent[1]["used"], sent[1]["titles"]) == ([], [])


def test_translate_puts_the_closest_wording_first(client: TestClient, picks: list[int], monkeypatch: pytest.MonkeyPatch) -> None:
    enable_embed(monkeypatch)
    install_ai_transport(
        monkeypatch, lambda request: httpx2.Response(200, json=build_embed_body([VECTORS.get(text, [0.0, 1.0]) for text in read_payload(request)["input"]]))
    )
    found = pick_suggest.Wording(used=("Removed as obsolete.", "Merged because of duplicate content."), listed=("Moved to the WI.",), titles=("Cleaning",))

    picked = asyncio.run(pick_suggest.pick_wording(found, ENTERED, "qa.member"))

    assert picked == pick_suggest.Wording(used=("Merged because of duplicate content.", "Removed as obsolete."), listed=("Moved to the WI.",), titles=("Cleaning",))
