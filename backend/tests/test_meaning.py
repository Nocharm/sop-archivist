"""뜻으로 찾기 — 가르는 규칙(순수), 색인 · 찾기 · 상태 API, 서버가 답하지 않을 때, 구성원만."""

import asyncio
from collections.abc import Iterator

import httpx2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.db import SessionLocal
from app.settings import settings
from app.sop import ingest, meaning
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.meaning_rules import build_meaning_text, find_close_rows, normalize_vectors, pack_vector, unpack_vectors
from app.sop.models import LineVector
from tests.access_helpers import add_grant
from tests.ai_helpers import build_embed_body, enable_embed, install_ai_transport, read_payload
from tests.docx_factory import build_docx, p
from tests.sop_helpers import ADMIN, OUTSIDER, OWNER, create_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
FILLER = [f"7.{n} SYNTHETIC filler line number {n} about topic {n * 7}." for n in range(1, 31)]
WASH = "8.1 Wash the synthetic vessel."


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, clean_ai_usage: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def fresh_memory(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(meaning, "_memory", meaning._Memory())
    yield


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _embed(text: str, dim: int) -> list[float]:
    """가짜 뜻 — 씻는 글(wash · clean)은 한 방향, 나머지는 글마다 조금씩 다른 방향."""
    rng = np.random.default_rng(sum(text.encode("utf-8")))
    noise = rng.normal(0, 0.05, dim)
    noise[0 if any(word in text.lower() for word in ("wash", "clean")) else 1 + len(text) % (dim - 1)] += 1
    return noise.tolist()


class Server:
    """가짜 임베딩 서버 — 받은 글을 모으고, is_up이 거짓이면 503을 준다."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.is_up = True
        self.dim = 16
        self.max_texts = 1_000  # 한 번에 받는 글 수 — 넘으면 422
        self.refused = ""  # 이 말이 든 글이 하나라도 있으면 400(너무 긴 줄을 흉내 낸다)
        self.sent: list[list[str]] = []
        install_ai_transport(monkeypatch, self.answer)

    def answer(self, request: httpx2.Request) -> httpx2.Response:
        texts = read_payload(request)["input"]
        self.sent.append(texts)
        if not self.is_up:
            return httpx2.Response(503, json={})
        if len(texts) > self.max_texts:
            return httpx2.Response(422, json={})
        if self.refused != "" and any(self.refused in text for text in texts):
            return httpx2.Response(400, json={})
        return httpx2.Response(200, json=build_embed_body([_embed(text, self.dim) for text in texts]))


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> Server:
    enable_embed(monkeypatch)
    return Server(monkeypatch)


def _upload(client: TestClient, bundle_id: int, lines: list[str], name: str = "SOP-1.docx") -> int:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": "asis"},
        files={"file": (name, build_docx([p(line) for line in lines]), DOCX_TYPE)}, headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]["id"]


def _status(client: TestClient, bundle_id: int, headers: dict[str, str] = OWNER) -> dict:
    response = client.get(f"/api/bundles/{bundle_id}/meaning", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _wait_until(client: TestClient, bundle_id: int, state: str) -> dict:
    for _ in range(100):
        out = _status(client, bundle_id)
        if out["state"] == state:
            return out
        client.portal.call(asyncio.sleep, 0.02)
    raise AssertionError(f"state stayed {out}")


def _search(client: TestClient, bundle_id: int, text: str = "clean the synthetic vessel") -> dict:
    response = client.post(f"/api/bundles/{bundle_id}/meaning-search", json={"text": text}, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()


def _read_lines(client: TestClient, bundle_id: int) -> dict[int, str]:
    body = client.get(f"/api/bundles/{bundle_id}/paragraphs?side=asis", headers=OWNER).json()
    return {line["id"]: line["text"] for document in body["documents"] for line in document["lines"]}


def _count_vectors(client: TestClient) -> int:
    async def count() -> int:
        async with SessionLocal() as session:
            return await session.scalar(select(func.count()).select_from(LineVector))

    return client.portal.call(count)


# --- 순수 규칙 ---


def test_meaning_text_drops_the_number_and_skips_lines_without_words() -> None:
    assert build_meaning_text("7.1 Wash the vessel.", 4) == "Wash the vessel"
    assert build_meaning_text("7.1.2") == ""
    assert build_meaning_text("N/A") == ""


def test_close_rows_stand_out_from_the_rest_whatever_the_model_scale() -> None:
    rng = np.random.default_rng(1)
    closeness = np.concatenate([rng.normal(0.3, 0.02, 200), [0.9, 0.41]])
    for shift, scale in ((0.0, 1.0), (0.7, 0.25)):  # 값이 넓게 퍼진 모델과 좁은 자리에 몰린 모델
        found = dict(find_close_rows((closeness * scale + shift)[:, None].astype(np.float32), np.ones(1, dtype=np.float32)))
        assert found[200] == "narrow"
        assert set(found) >= {200, 201}
        assert len(found) < 8


def test_identical_rows_give_no_hits() -> None:
    assert find_close_rows(np.ones((10, 1), dtype=np.float32), np.ones(1, dtype=np.float32)) == []


def test_vectors_survive_storage_and_bad_ones_are_refused() -> None:
    vectors = normalize_vectors([[3.0, 4.0], [1.0, 0.0]])
    assert np.allclose(unpack_vectors([pack_vector(vector) for vector in vectors]), [[0.6, 0.8], [1.0, 0.0]], atol=1e-3)
    with pytest.raises(ValueError):
        normalize_vectors([[0.0, 0.0]])
    with pytest.raises(ValueError):
        unpack_vectors([b"\0\0", b"\0\0\0\0"])


# --- API ---


def test_off_without_settings_and_nothing_is_sent(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    server = Server(monkeypatch)
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, [WASH])
    assert _status(client, bundle_id) == {"state": "off", "indexed": 0, "total": 0}
    assert _search(client, bundle_id) == {"state": "off", "indexed": 0, "total": 0, "hits": []}
    assert server.sent == []


def test_finds_a_line_with_other_words_and_the_same_meaning(client: TestClient, server: Server) -> None:
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, [*FILLER, WASH])
    assert _status(client, bundle_id)["state"] == "indexing"
    ready = _wait_until(client, bundle_id, "ready")
    assert ready["indexed"] == ready["total"] >= 31
    out = _search(client, bundle_id)
    lines = _read_lines(client, bundle_id)
    assert [lines[hit["line_id"]] for hit in out["hits"]] == [WASH]
    assert out["hits"][0]["level"] == "narrow"
    assert set(out["hits"][0]) == {"line_id", "level"}  # 점수는 내지 않는다


def test_only_new_texts_are_sent_and_vectors_go_with_the_document(client: TestClient, server: Server) -> None:
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, FILLER)
    _wait_until(client, bundle_id, "ready")
    server.sent.clear()
    document_id = _upload(client, bundle_id, [*FILLER[:3], WASH], "SOP-2.docx")
    _wait_until(client, bundle_id, "ready")
    assert [text for texts in server.sent for text in texts if text != meaning.CHECK_TEXT] == ["Wash the synthetic vessel"]
    before = _count_vectors(client)
    revision = client.get(f"/api/bundles/{bundle_id}", headers=OWNER).json()["revision"]
    response = client.delete(f"/api/documents/{document_id}?revision={revision}", headers=OWNER)
    assert response.status_code in (200, 204), response.text
    _status(client, bundle_id)
    for _ in range(100):
        if _count_vectors(client) == before - 1:
            break
        client.portal.call(asyncio.sleep, 0.02)
    assert _count_vectors(client) == before - 1


def test_a_server_that_stops_answering_turns_only_this_off_and_comes_back(client: TestClient, server: Server) -> None:
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, [*FILLER, WASH])
    _wait_until(client, bundle_id, "ready")
    server.is_up = False
    assert _search(client, bundle_id)["state"] == "down"
    n_sent = len(server.sent)
    again = _search(client, bundle_id)
    assert (again["state"], again["hits"], len(server.sent)) == ("down", [], n_sent)  # 바로 다시 부르지 않는다
    server.is_up = True
    assert client.post("/api/admin/ai/embed-ping", headers=ADMIN).status_code == 200
    assert _search(client, bundle_id)["state"] == "ready"


def test_indexing_that_fails_reports_down_then_retries(client: TestClient, server: Server, monkeypatch: pytest.MonkeyPatch) -> None:
    server.is_up = False
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, [*FILLER, WASH])
    _status(client, bundle_id)
    _wait_until(client, bundle_id, "down")
    server.is_up = True
    monkeypatch.setattr(meaning, "RETRY_SECONDS", 0.0)
    _wait_until(client, bundle_id, "ready")


def test_a_server_that_takes_few_texts_and_refuses_a_long_line_still_gets_ready(client: TestClient, server: Server) -> None:
    server.max_texts, server.refused = 5, "number 3 about"
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, [*FILLER, WASH])
    ready = _wait_until(client, bundle_id, "ready")
    assert ready["indexed"] == ready["total"] == _count_vectors(client) >= 30  # 받지 않은 줄 하나만 빠진다
    n_sent = len(server.sent)
    assert _status(client, bundle_id)["state"] == "ready"
    assert len(server.sent) == n_sent  # 받지 않은 글을 물을 때마다 다시 보내지 않는다
    assert len(_search(client, bundle_id)["hits"]) == 1
    assert _search(client, bundle_id, "filler line number 3 about")["state"] == "ready"  # 찾는 글 하나를 안 받은 것은 서버 탓이 아니다


def test_a_server_that_refuses_every_text_is_down_and_is_not_asked_line_by_line(client: TestClient, server: Server) -> None:
    server.max_texts = 0  # 모델 이름이 틀린 서버처럼 무엇을 보내도 거절한다
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, [*FILLER, WASH])
    _wait_until(client, bundle_id, "down")
    assert len(server.sent) < 10
    assert client.post("/api/admin/ai/embed-ping", headers=ADMIN).status_code == 502


def test_a_model_swapped_under_the_same_name_is_indexed_again(client: TestClient, server: Server) -> None:
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, [*FILLER, WASH])
    _wait_until(client, bundle_id, "ready")
    server.dim = 8
    out = _search(client, bundle_id)
    assert (out["state"], out["indexed"], out["hits"]) == ("indexing", 0, [])
    _wait_until(client, bundle_id, "ready")
    assert len(_search(client, bundle_id)["hits"]) >= 1


def test_members_only_and_the_text_is_checked(client: TestClient, server: Server) -> None:
    bundle_id = create_bundle(client)["id"]
    assert client.get(f"/api/bundles/{bundle_id}/meaning", headers=OUTSIDER).status_code == 404
    path = f"/api/bundles/{bundle_id}/meaning-search"
    assert client.post(path, json={"text": "x"}, headers=OUTSIDER).status_code == 404
    for text in ("", "  ", "a" * 501, "a\0b"):
        assert client.post(path, json={"text": text}, headers=OWNER).status_code == 422


def test_admin_check_tells_off_down_and_hides_the_address(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    server = Server(monkeypatch)
    assert client.post("/api/admin/ai/embed-ping", headers=ADMIN).status_code == 503
    enable_embed(monkeypatch)
    server.is_up = False
    response = client.post("/api/admin/ai/embed-ping", headers=ADMIN)
    assert response.status_code == 502
    assert "ai.test" not in response.text and settings.embed_api_token not in response.text
    server.is_up = True
    assert client.post("/api/admin/ai/embed-ping", headers=ADMIN).json()["model"] == "embed-test"
