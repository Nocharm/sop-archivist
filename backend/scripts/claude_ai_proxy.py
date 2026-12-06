"""로컬 시험용 Claude 중계 — OpenAI 호환 /v1/chat/completions를 받아 Claude Messages API로 넘긴다(합성 자료 전용).

왜: 가짜 AI(frontend/scripts/fake-ai-server.mjs)는 배선만 확인하고 답의 질은 보여 주지 못한다. 사내 GLM-5.3에 가까운
실제 모델로 순위·부여 읽기 같은 AI 경로를 로컬에서 밟아 보려고 둔다. backend 앱 코드는 그대로이고(AI_BASE_URL만 이쪽),
외부 모델을 부르는 길은 이 개발 전용 스크립트에만 있다 — 운영·개발 스택에서 돌리지 않고, 실제 SOP 원문을 보내지 않는다.

실행(backend/에서, requirements-dev.txt의 anthropic 필요):
  bash:        .venv/bin/python -m scripts.claude_ai_proxy
  PowerShell:  .venv\\Scripts\\python -m scripts.claude_ai_proxy
키: ANTHROPIC_API_KEY, 없으면 CLAUDE_PROXY_KEY_FILE(기본 ~/.config/sop-archivist/anthropic-key, 저장소 밖) 파일의 첫 줄.
backend: AI_ENABLED=true AI_BASE_URL=http://127.0.0.1:9998/v1 AI_MODEL=claude-sonnet-5-5 AI_API_TOKEN=local AI_ENDPOINTS=""
  AI 보조 순위까지 보려면 AI_SECTION_RANK_ENABLED=true. 임베딩은 Anthropic에 없어 이 중계가 501로 답한다(EMBED_*는 가짜 AI나 끈 채로).
조정: CLAUDE_PROXY_PORT(기본 9998 — 가짜 AI 9999 옆), CLAUDE_PROXY_MODEL(기본 claude-sonnet-5-5),
  CLAUDE_PROXY_FALLBACKS=0이면 거절 시 다른 모델로 넘기는 서버 쪽 대체를 끈다.
"""

import logging
import os
import re
import time
from pathlib import Path

import anthropic
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

logger = logging.getLogger("claude_ai_proxy")

DEFAULT_PORT = 9998  # 가짜 AI(9999)와 함께 띄울 수 있게 한 칸 아래
DEFAULT_MODEL = "claude-sonnet-5-5"  # GLM-5.3(큰 사고 모델)에 가장 가까운 급 — 사용자 결정 2026-12-04
DEFAULT_KEY_FILE = Path.home() / ".config" / "sop-archivist" / "anthropic-key"
DEFAULT_MAX_TOKENS = 8000  # backend settings.ai_max_tokens와 같은 값 — 요청에 없을 때만
FALLBACK_BETA = "server-side-fallback-2026-07-01"

# GLM-5.3 reasoning_effort(None=최대, high=중간, low=최소 — app/ai_client.py) → Claude effort
EFFORT_BY_REASONING = {None: "high", "high": "medium", "low": "low"}

# json_object 모드는 Messages API에 없다 — GLM이 보장하던 "JSON 하나만"을 시스템 글 한 줄로 옮긴다
JSON_ONLY_NOTE = "Reply with exactly one JSON object and nothing else — no code fences, no prose before or after it."
_FENCE_RE = re.compile(r"^```(?:json)?\s*\n(.*)\n```$", re.DOTALL)

# 과부하 · 한도는 503으로 — backend llm.call_llm은 5xx만 다시 시도하고 4xx는 바로 실패한다(GLM 서버가 과부하에 내는 꼴과 맞춘다)
RETRYABLE_UPSTREAM = {429, 529}


def get_api_key() -> str:
    """ANTHROPIC_API_KEY, 없으면 저장소 밖 키 파일의 첫 줄 — 키는 출력하지 않는다."""
    key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if key:
        return key
    path = Path(os.environ.get("CLAUDE_PROXY_KEY_FILE", str(DEFAULT_KEY_FILE))).expanduser()
    if path.is_file():
        lines = path.read_text(encoding="utf-8").splitlines()
        if lines and lines[0].strip():
            return lines[0].strip()
    raise SystemExit(f"claude_ai_proxy: no API key. Fix: export ANTHROPIC_API_KEY=… or put the key on the first line of {path}")


def build_claude_request(body: dict, default_model: str, *, use_fallbacks: bool) -> dict:
    """OpenAI 호환 요청 본문 → beta.messages.create 인자.

    시스템 메시지는 어느 자리에 있든 top-level system으로 모은다. temperature는 Sonnet 5.5가 기본값 밖을 거절해 버리고,
    chat_template_kwargs.reasoning_effort는 effort로 옮긴다. claude-로 시작하지 않는 모델 이름은 기본 모델로 바꾼다.
    """
    systems: list[str] = []
    messages: list[dict] = []
    for message in body.get("messages", []):
        role, content = message.get("role"), message.get("content") or ""
        if role == "system":
            systems.append(content)
        elif role in ("user", "assistant"):
            messages.append({"role": role, "content": content})
    wants_json = (body.get("response_format") or {}).get("type") == "json_object"
    if wants_json:
        systems.append(JSON_ONLY_NOTE)
    reasoning = (body.get("chat_template_kwargs") or {}).get("reasoning_effort")
    model = str(body.get("model") or "")
    request: dict = {
        "model": model if model.startswith("claude-") else default_model,
        "max_tokens": int(body.get("max_tokens") or DEFAULT_MAX_TOKENS),
        "messages": messages,
        "output_config": {"effort": EFFORT_BY_REASONING.get(reasoning, "high")},
    }
    if systems:
        request["system"] = "\n\n".join(systems)
    if use_fallbacks:
        # 거절(stop_reason refusal)이면 같은 호출 안에서 거절 갈래에 맞는 모델이 이어 답한다 — 끄면 거절은 빈 답이 된다
        request["betas"] = [FALLBACK_BETA]
        request["fallbacks"] = "default"
    return request


def extract_reply_text(blocks: list, *, wants_json: bool) -> str:
    """응답 블록에서 text만 잇는다(thinking · fallback 블록은 버린다). JSON을 원했으면 통째로 두른 코드 울타리를 벗긴다."""
    text = "".join(block.text for block in blocks if getattr(block, "type", None) == "text").strip()
    if wants_json:
        match = _FENCE_RE.match(text)
        if match:
            text = match.group(1).strip()
    return text


def build_completion(text: str, model: str, usage: object) -> dict:
    """OpenAI 호환 응답 — backend ai_client가 읽는 choices[0].message.content와 usage만."""
    input_tokens = (
        (getattr(usage, "input_tokens", 0) or 0)
        + (getattr(usage, "cache_read_input_tokens", 0) or 0)
        + (getattr(usage, "cache_creation_input_tokens", 0) or 0)
    )
    return {
        "object": "chat.completion",
        "model": model,
        "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": input_tokens, "completion_tokens": getattr(usage, "output_tokens", 0) or 0},
    }


def convert_upstream_error(exc: Exception) -> JSONResponse:
    """Anthropic 오류 → backend가 재시도 여부를 가르는 상태 코드. 오류 글에 키가 실리지 않는다(SDK 메시지 · 클래스 이름만)."""
    if isinstance(exc, anthropic.APIStatusError):
        status = 503 if exc.status_code in RETRYABLE_UPSTREAM else exc.status_code
        return JSONResponse({"error": {"type": type(exc).__name__, "message": exc.message}}, status_code=status)
    if isinstance(exc, anthropic.APITimeoutError):
        return JSONResponse({"error": {"type": "timeout"}}, status_code=504)
    return JSONResponse({"error": {"type": type(exc).__name__}}, status_code=502)


def create_app(client: anthropic.AsyncAnthropic, default_model: str, *, use_fallbacks: bool) -> FastAPI:
    """중계 앱 — client를 받아 시험이 외부 호출만 바꿔 끼운다."""
    app = FastAPI(title="claude-ai-proxy (local test only)")

    @app.get("/v1/models")
    async def list_models() -> dict:
        return {"object": "list", "data": [{"id": default_model, "object": "model"}]}

    @app.post("/v1/embeddings")
    async def reject_embeddings() -> JSONResponse:
        return JSONResponse({"error": {"type": "not_supported", "message": "Anthropic has no embeddings API"}}, 501)

    @app.post("/v1/chat/completions")
    async def chat_completions(request: Request) -> JSONResponse:
        body = await request.json()
        wants_json = (body.get("response_format") or {}).get("type") == "json_object"
        kwargs = build_claude_request(body, default_model, use_fallbacks=use_fallbacks)
        started = time.monotonic()
        try:
            response = await client.beta.messages.create(**kwargs) if use_fallbacks else await client.messages.create(
                **kwargs
            )
        except anthropic.APIError as exc:
            logger.warning("upstream failed: model=%s error=%s", kwargs["model"], type(exc).__name__)
            return convert_upstream_error(exc)
        # 원문 · 답 글은 로그에 남기지 않는다 — 모델 · 토큰 · 멈춤 사유 · 걸린 시간만
        logger.info(
            "ok: model=%s effort=%s stop=%s in=%s out=%s %.1fs",
            response.model, kwargs["output_config"]["effort"], response.stop_reason,
            response.usage.input_tokens, response.usage.output_tokens, time.monotonic() - started,
        )
        if response.stop_reason == "refusal":
            category = getattr(response.stop_details, "category", None) if response.stop_details else None
            logger.warning("refused: category=%s — backend sees an empty reply", category)
        text = extract_reply_text(response.content, wants_json=wants_json)
        return JSONResponse(build_completion(text, body.get("model") or response.model, response.usage))

    return app


def run() -> None:
    """127.0.0.1에만 띄운다 — 같은 PC의 backend만 닿는다."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    port = int(os.environ.get("CLAUDE_PROXY_PORT", DEFAULT_PORT))
    model = os.environ.get("CLAUDE_PROXY_MODEL", DEFAULT_MODEL)
    use_fallbacks = os.environ.get("CLAUDE_PROXY_FALLBACKS", "1") != "0"
    client = anthropic.AsyncAnthropic(api_key=get_api_key())
    logger.warning("LOCAL TEST ONLY — synthetic SOP data only; requests leave this PC for the Anthropic API (model=%s)", model)
    uvicorn.run(create_app(client, model, use_fallbacks=use_fallbacks), host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    run()
