"""로컬 Claude 중계(scripts/claude_ai_proxy.py) — OpenAI 호환 요청을 Messages 인자로 옮기고 답을 backend가 읽는 꼴로 돌려준다."""

from types import SimpleNamespace

import anthropic
import httpx2
from fastapi.testclient import TestClient

from scripts.claude_ai_proxy import (
    JSON_ONLY_NOTE,
    build_claude_request,
    create_app,
    extract_reply_text,
)

MODEL = "claude-sonnet-5-5"


def _text(value: str) -> SimpleNamespace:
    return SimpleNamespace(type="text", text=value)


def _response(blocks: list, stop_reason: str = "end_turn") -> SimpleNamespace:
    usage = SimpleNamespace(input_tokens=10, output_tokens=5, cache_read_input_tokens=3, cache_creation_input_tokens=None)
    return SimpleNamespace(content=blocks, model=MODEL, stop_reason=stop_reason, stop_details=None, usage=usage)


class _FakeMessages:
    """Anthropic 호출만 바꿔 끼운다 — 받은 인자를 남기고 정해 둔 응답이나 예외를 낸다."""

    def __init__(self, outcome: object) -> None:
        self.outcome = outcome
        self.calls: list[dict] = []

    async def create(self, **kwargs: object) -> object:
        self.calls.append(kwargs)
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def _client_for(outcome: object) -> tuple[TestClient, _FakeMessages]:
    messages = _FakeMessages(outcome)
    fake = SimpleNamespace(beta=SimpleNamespace(messages=messages), messages=messages)
    return TestClient(create_app(fake, MODEL, use_fallbacks=True)), messages


def test_request_moves_system_effort_and_json_note() -> None:
    body = {
        "model": "glm-5.3",
        "messages": [{"role": "system", "content": "rank"}, {"role": "user", "content": "data"}],
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "max_tokens": 4000,
        "chat_template_kwargs": {"reasoning_effort": "low", "clear_thinking": True},
    }

    request = build_claude_request(body, MODEL, use_fallbacks=False)

    assert request == {
        "model": MODEL,
        "max_tokens": 4000,
        "messages": [{"role": "user", "content": "data"}],
        "output_config": {"effort": "low"},
        "system": f"rank\n\n{JSON_ONLY_NOTE}",
    }


def test_request_without_reasoning_is_max_thinking_and_keeps_claude_model() -> None:
    body = {"model": "claude-haiku-5-5", "messages": [{"role": "user", "content": "x"}]}

    request = build_claude_request(body, MODEL, use_fallbacks=True)

    assert request["model"] == "claude-haiku-5-5"
    assert request["output_config"] == {"effort": "high"}
    assert request["fallbacks"] == "default"
    assert "system" not in request


def test_reply_text_drops_thinking_and_fence() -> None:
    blocks = [SimpleNamespace(type="thinking", thinking=""), _text('```json\n{"ok": true}\n```')]

    assert extract_reply_text(blocks, wants_json=True) == '{"ok": true}'
    assert extract_reply_text(blocks, wants_json=False).startswith("```json")


def test_chat_completion_returns_openai_shape() -> None:
    client, messages = _client_for(_response([_text('{"ok": true}')]))

    reply = client.post(
        "/v1/chat/completions",
        json={"model": "claude-sonnet-5-5", "messages": [{"role": "user", "content": "ping"}],
              "response_format": {"type": "json_object"}},
    )

    assert reply.status_code == 200
    data = reply.json()
    assert data["choices"][0]["message"]["content"] == '{"ok": true}'
    assert data["usage"] == {"prompt_tokens": 13, "completion_tokens": 5}
    assert messages.calls[0]["betas"] == ["server-side-fallback-2026-07-01"]


def test_overload_becomes_503_so_backend_retries() -> None:
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    error = anthropic.RateLimitError("rate limited", response=httpx2.Response(429, request=request), body=None)
    client, _ = _client_for(error)

    reply = client.post("/v1/chat/completions", json={"model": MODEL, "messages": [{"role": "user", "content": "x"}]})

    assert reply.status_code == 503


def test_embeddings_are_not_supported() -> None:
    client, _ = _client_for(_response([]))

    assert client.post("/v1/embeddings", json={"input": ["a"]}).status_code == 501
