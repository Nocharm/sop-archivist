"""온프레미스 AI(OpenAI 호환) 호출 어댑터 — 교체 가능 경계. 비OpenAI 서버면 이 파일만 수정."""

import asyncio
import json
import logging
from dataclasses import dataclass, field
from typing import Literal

import httpx2

from app.settings import settings

logger = logging.getLogger(__name__)

MODEL_SEP = "::"  # 다중 엔드포인트 모델 id 구분자 — "<엔드포인트명>::<모델id>"
MODELS_DISCOVERY_TIMEOUT_SECONDS = 5  # /models 조회 상한(초) — 관리 화면이 기다린다. 죽은 서버 하나가 목록을 1분씩 붙들지 않게

# 사고량 — SGLang GLM-5.3(glm-5.3-nvfp4, 2026-10-21)은 chat_template_kwargs.reasoning_effort(low/high/max,
# 생략=max)로 정한다. 5.2의 enable_thinking은 없어져 사고를 완전히 끄는 값은 없다.
# None=최대 사고(파라미터 생략), "high"=중간, "low"=최소(5.2 enable_thinking=false 자리, 사내 공지 권장).
AiReasoning = Literal["high", "low"]

# 전역 동시성 가드 — 루프별 캐시(세마포어는 첫 경합 루프에 바인딩되므로 루프 간 공유 금지).
# 운영은 uvicorn 단일 루프라 전역 상한과 동치. 닫힌 루프 엔트리는 접근 시 정리.
_semaphores: dict[asyncio.AbstractEventLoop, asyncio.Semaphore] = {}
# 임베딩 서버는 채팅과 다른 서버라 상한도 따로 센다 — 같이 세면 AI 순위가 자리를 다 쓰는 동안(호출마다 수십 초) 뜻으로 찾기가 기다린다
_embed_semaphores: dict[asyncio.AbstractEventLoop, asyncio.Semaphore] = {}
# 뒤에서 도는 임베딩(줄 벡터 만들기)은 한 번에 하나 — 여러 묶음을 함께 만들어도 사람이 기다리는 찾기의 자리를 쓰지 않는다
_embed_background_semaphores: dict[asyncio.AbstractEventLoop, asyncio.Semaphore] = {}
# 주기 점검(app.ai_health)의 짧은 채팅은 자리를 따로 하나 — 긴 작업이 자리를 다 쓰는 동안 기다리다 끊기면 산 모델을 죽은 것으로 본다
_probe_semaphores: dict[asyncio.AbstractEventLoop, asyncio.Semaphore] = {}


def _get_semaphore(known: dict[asyncio.AbstractEventLoop, asyncio.Semaphore], limit: int | None = None) -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    semaphore = known.get(loop)
    if semaphore is None:
        for stale in [item for item in known if item.is_closed()]:
            del known[stale]
        semaphore = asyncio.Semaphore(limit or max(1, settings.ai_max_concurrency))
        known[loop] = semaphore
    return semaphore


@dataclass(frozen=True)
class AiReply:
    """chat/completions 1회 응답 — 본문 + usage(비표준 서버는 None)."""

    content: str
    prompt_tokens: int | None = None
    completion_tokens: int | None = None


@dataclass(frozen=True)
class EmbedReply:
    """embeddings 1회 응답 — 입력 순서대로 정렬한 벡터 + usage(비표준 서버는 None)."""

    vectors: list[list[float]]
    prompt_tokens: int | None = None


@dataclass(frozen=True)
class AiEndpoint:
    """OpenAI 호환 엔드포인트 1개 — models가 있으면 그 목록만 노출(/models 조회 생략)."""

    name: str
    base_url: str
    token: str = ""
    model: str = ""  # 기본 모델 — 선택자가 모델을 안 주면 사용
    models: tuple[str, ...] = field(default_factory=tuple)  # 노출 목록(비면 /models 자동 조회)


def get_ai_endpoints() -> list[AiEndpoint]:
    """AI_ENDPOINTS(JSON 배열) 파싱 — 비우면 기존 단일 설정(AI_BASE_URL 등)으로 폴백.

    잘못된 JSON/빈 배열은 ValueError — 설정 오류는 조용히 넘기지 않는다(라우터가 502 변환).
    """
    raw = settings.ai_endpoints.strip()
    if not raw:
        return [
            AiEndpoint(
                name="default",
                base_url=settings.ai_base_url,
                token=settings.ai_api_token,
                model=settings.ai_model,
            )
        ]
    try:
        items = json.loads(raw)
    except ValueError as exc:
        raise ValueError(f"AI_ENDPOINTS invalid JSON: {exc}") from exc
    if not isinstance(items, list) or not items:
        raise ValueError("AI_ENDPOINTS must be a non-empty JSON array")
    endpoints: list[AiEndpoint] = []
    # 꼴이 틀린 값(객체가 아닌 항목 · 목록이 아닌 models)은 AttributeError · TypeError가 아니라 ValueError로 — 호출부는 ValueError만 설정 오류로 다룬다.
    # 문구에는 몇 번째 항목인지만 — 주소 · 토큰을 싣지 않는다
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise ValueError(f"AI_ENDPOINTS entry {index} must be a JSON object")
        if not item.get("name") or not item.get("base_url"):
            raise ValueError("AI_ENDPOINTS entries require name and base_url")
        models = item.get("models", [])
        if not isinstance(models, list) or not all(isinstance(m, str) for m in models):
            raise ValueError(f"AI_ENDPOINTS entry {index} models must be a list of strings")
        endpoints.append(
            AiEndpoint(
                name=str(item["name"]),
                base_url=str(item["base_url"]),
                token=str(item.get("token", "")),
                model=str(item.get("model", "")),
                models=tuple(m for m in models if m.strip()),
            )
        )
    # 서버가 여럿인데 첫 서버에 model이 없으면 기본 선택자가 "이름::"이 된다(지정 없는 기능은 부를 모델이 없다) — 여기서 막지는 않는다:
    # 기능마다 모델을 지정해 쓰던 서버가 배포 뒤 AI 전체를 잃지 않게(.env.example · docs/deploy/setup-once.md가 첫 항목의 model을 적으라고 한다)
    return endpoints


def resolve_endpoint(model: str | None) -> tuple[AiEndpoint, str]:
    """모델 선택자("이름::모델" 또는 단일 모델명)를 (엔드포인트, 모델)로 해석.

    접두어가 없거나 이름이 안 맞으면 첫 엔드포인트 — 구형 프론트/저장값 하위호환.
    """
    endpoints = get_ai_endpoints()
    if model and MODEL_SEP in model:
        name, _, model_id = model.partition(MODEL_SEP)
        for endpoint in endpoints:
            if endpoint.name == name:
                return endpoint, model_id or endpoint.model
    first = endpoints[0]
    return first, (model or first.model)


def get_default_selector() -> str:
    """첫 엔드포인트 기본 모델의 선택자 — 지정이 없는 기능이 쓰고, 사용량 행에 남는 값이다(빈 값을 남기지 않는다)."""
    endpoints = get_ai_endpoints()
    first = endpoints[0]
    return _build_selector(first.name, first.model, is_multi=len(endpoints) > 1)


def is_selector_in_env(selector: str) -> bool:
    """선택자가 env가 아는 모델인지 — 서버가 여럿이면 "이름::모델"의 이름이 있어야 하고, env에 models를 적은 서버는 그 목록(또는 기본 모델)에 있어야 한다.

    models를 적지 않은 서버는 /models가 정하므로 env로는 막지 않는다(호출 때 서버가 거절한다). 네트워크를 타지 않는다.
    """
    endpoints = get_ai_endpoints()
    if len(endpoints) > 1:
        name, sep, model = selector.partition(MODEL_SEP)
        endpoint = next((item for item in endpoints if item.name == name), None)
        if not sep or endpoint is None or not model:
            return False
    else:
        endpoint, model = endpoints[0], selector
        # 서버가 여럿일 때 남긴 "이름::모델"은 서버 하나에서 모르는 것 — 그대로 모델 이름으로 보내지 않고 기본 모델로
        if not model or MODEL_SEP in model:
            return False
    return not endpoint.models or model in endpoint.models or model == endpoint.model


def split_selector(selector: str) -> tuple[str, str]:
    """선택자 → (서버 이름, 모델 이름) — 화면에 보일 이름만, 주소는 없다. 단일 서버면 첫 서버 이름."""
    endpoints = get_ai_endpoints()
    if len(endpoints) > 1:
        name, _, model = selector.partition(MODEL_SEP)
        return name, model
    return endpoints[0].name, selector


def _build_selector(endpoint_name: str, model: str, *, is_multi: bool) -> str:
    return f"{endpoint_name}{MODEL_SEP}{model}" if is_multi else model


def _build_auth_headers(token: str) -> dict[str, str]:
    """토큰이 비면 헤더를 아예 싣지 않는다 — 토큰을 요구하지 않는 사내 서버가 있고, 빈 "Bearer "는 httpx가 보내기 전에 거절한다."""
    return {"Authorization": f"Bearer {token}"} if token.strip() else {}


async def call_ai(
    messages: list[dict],
    model: str | None = None,
    *,
    reasoning: AiReasoning | None = None,
    max_tokens: int | None = None,
    timeout_seconds: float | None = None,
    wait_seconds: float | None = None,
    is_probe: bool = False,
) -> AiReply:
    """OpenAI 호환 /chat/completions 호출 → 첫 choice의 message.content + usage 반환.

    wait_seconds를 주면 자리 기다림까지 합친 상한이 그 값이고 timeout_seconds는 HTTP 호출만 센다 — 작업은 자리를 기다린 시간으로 산 모델을
    시간 초과로 보지 않는다(전체 상한은 부른 쪽이 wait_seconds로 건다).
    is_probe는 주기 점검의 짧은 채팅 — 동시 상한(AI_MAX_CONCURRENCY)과 다른 자리 하나에서 돈다(한 번에 하나, 작업이 밀려도 기다리지 않는다).

    timeout_seconds를 안 주면 AI_TIMEOUT_SECONDS — 사람이 기다리는 대화(설명서 채팅)는 짧게 주고, 그때는 자리를 기다린 시간까지 합쳐 끊는다(TimeoutError).

    model 선택자로 엔드포인트 라우팅("이름::모델"), 없으면 첫 엔드포인트의 기본 모델.
    reasoning은 SGLang chat_template_kwargs로 전달(None=최대 사고). max_tokens는 사고 토큰
    포함 상한 — 너무 작으면 사고가 예산을 소진해 content가 빈 문자열로 온다(기본 settings.ai_max_tokens).
    네트워크/HTTP 오류는 예외로 전파(라우터가 502로 변환). 토큰은 로그에 남기지 않는다.
    """
    endpoint, model_id = resolve_endpoint(model)
    url = f"{endpoint.base_url.rstrip('/')}/chat/completions"
    payload = {
        "model": model_id,
        "messages": messages,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "max_tokens": max_tokens if max_tokens is not None else settings.ai_max_tokens,
    }
    if reasoning is not None:
        # clear_thinking(생략=false)은 이전 턴의 사고 내용을 프롬프트에서 지운다 — 사내 공지가 채팅 용도에 true 권장.
        # 최대 사고(None)는 종전대로 파라미터를 통째로 생략한다
        payload["chat_template_kwargs"] = {"reasoning_effort": reasoning, "clear_thinking": True}
    slot = _get_semaphore(_probe_semaphores, 1) if is_probe else _get_semaphore(_semaphores)
    async with asyncio.timeout(wait_seconds if wait_seconds is not None else timeout_seconds), slot:
        async with httpx2.AsyncClient(timeout=timeout_seconds or settings.ai_timeout_seconds) as client:
            response = await client.post(url, json=payload, headers=_build_auth_headers(endpoint.token))
            response.raise_for_status()
            data = response.json()
    usage = data.get("usage") or {}
    return AiReply(
        # content null(사고만 하고 끝난 응답 등)은 빈 응답으로 — 호출부가 None.strip()으로 죽으면 응답을 못 받고
        # 사용량도 안 남는다(bpm에서 겪은 경로). 빈 응답은 호출부의 무효 응답 처리를 그대로 탄다
        content=data["choices"][0]["message"].get("content") or "",
        prompt_tokens=usage.get("prompt_tokens"),
        completion_tokens=usage.get("completion_tokens"),
    )


async def call_embeddings(texts: list[str], *, timeout_seconds: float | None = None, is_background: bool = False) -> EmbedReply:
    """OpenAI 호환 /embeddings 호출 → 입력 순서대로 정렬한 벡터 + usage 반환.

    채팅(AI_*)과 별개인 임베딩 서버(EMBED_*)로 보내고, 동시 상한(AI_MAX_CONCURRENCY)도 채팅과 따로 센다.
    timeout_seconds를 안 주면 AI_TIMEOUT_SECONDS — 사람이 기다리는 찾기는 짧게 주고, 그때는 자리를 기다린 시간까지 합쳐 끊는다(TimeoutError).
    is_background는 사람이 기다리지 않는 호출 — 한 번에 하나만, 찾기와 다른 자리에서 돈다.
    서버가 index를 뒤섞어 줄 수 있어 index로 정렬하며, 개수가 다르면 ValueError — 벡터가 다른 문장에 붙으면 안 된다.
    네트워크/HTTP 오류는 예외로 전파. 토큰·원문은 로그에 남기지 않는다.
    """
    url = f"{settings.embed_base_url.rstrip('/')}/embeddings"
    payload = {"model": settings.embed_model, "input": texts}
    headers = _build_auth_headers(settings.embed_api_token)
    slot = _get_semaphore(_embed_background_semaphores, 1) if is_background else _get_semaphore(_embed_semaphores)
    async with asyncio.timeout(timeout_seconds), slot:
        async with httpx2.AsyncClient(timeout=timeout_seconds or settings.ai_timeout_seconds) as client:
            response = await client.post(url, json=payload, headers=headers)
            response.raise_for_status()
            data = response.json()
    items = sorted(data["data"], key=lambda item: item["index"])
    if len(items) != len(texts):
        raise ValueError(f"embeddings count mismatch: sent {len(texts)}, got {len(items)}")
    usage = data.get("usage") or {}
    return EmbedReply(vectors=[item["embedding"] for item in items], prompt_tokens=usage.get("prompt_tokens"))


async def _discover_models(endpoint: AiEndpoint) -> list[str] | None:
    """엔드포인트의 /models 조회 — 실패하면 None(개별 실패가 전체를 막지 않게, 부른 쪽이 전에 받은 목록이나 기본 모델로 채운다)."""
    try:
        url = f"{endpoint.base_url.rstrip('/')}/models"
        async with httpx2.AsyncClient(timeout=MODELS_DISCOVERY_TIMEOUT_SECONDS) as client:
            response = await client.get(url, headers=_build_auth_headers(endpoint.token))
            response.raise_for_status()
            data = response.json()
        return [model["id"] for model in data.get("data", [])]
    except Exception as exc:  # noqa: BLE001 -- 개별 엔드포인트 조회 실패는 기본 모델 폴백
        # 예외 메시지에는 서버 주소가 들어 있다 — 클래스 이름만
        logger.warning("AI models list failed for endpoint %s: %s", endpoint.name, type(exc).__name__)
        return None


@dataclass(frozen=True)
class ModelEntry:
    """채팅 모델 하나 — 선택자와 표시용 서버 이름 · 모델 이름. 주소 · 토큰은 싣지 않는다."""

    selector: str
    endpoint: str
    model: str


async def list_model_entries() -> list[ModelEntry]:
    """전 엔드포인트 모델 — 서버마다 기본 모델을 먼저, 그다음 env의 models 목록(없으면 /models 조회 — 실패하면 기본 모델 하나).

    기본 모델은 env에 적힌 값이라 /models가 내지 않아도 싣는다(is_selector_in_env도 받는다). 서버 차례, 같은 선택자는 한 번.
    """
    endpoints = get_ai_endpoints()
    known = _known_entries.get(_read_env_key(), [])
    discovered: dict[str, list[str]] = {}
    for endpoint in endpoints:
        if endpoint.models:
            continue
        found = await _discover_models(endpoint)
        # 조회가 실패하면 전에 받은 그 서버의 목록을 그대로 둔다 — 한 번의 실패로 넘길 모델과 점검할 모델이 기본 모델 하나로 줄지 않게
        discovered[endpoint.name] = found if found is not None else [entry.model for entry in known if entry.endpoint == endpoint.name]
    entries = _build_entries(endpoints, discovered)
    _known_entries[_read_env_key()] = entries
    return entries


def _build_entries(endpoints: list[AiEndpoint], discovered: dict[str, list[str]]) -> list[ModelEntry]:
    is_multi = len(endpoints) > 1
    entries: dict[str, ModelEntry] = {}
    for endpoint in endpoints:
        listed = list(endpoint.models) or discovered.get(endpoint.name, [])
        for model in [endpoint.model, *listed]:
            if not model:  # AI를 설정하지 않은 서버(기본 모델 빈 값) — 이름 없는 줄을 만들지 않는다
                continue
            selector = _build_selector(endpoint.name, model, is_multi=is_multi)
            entries.setdefault(selector, ModelEntry(selector=selector, endpoint=endpoint.name, model=model))
    return list(entries.values())


# 마지막으로 받은 목록(env 설정 → 목록) — 호출 차례(app.ai_models.load_call_plan)가 네트워크 없이 읽는다. env가 바뀌면(시험) 열쇠가 달라 쓰지 않는다
_known_entries: dict[tuple[str, str, str], list[ModelEntry]] = {}


def _read_env_key() -> tuple[str, str, str]:
    return settings.ai_endpoints, settings.ai_base_url, settings.ai_model


def forget_known_model_entries() -> None:
    """마지막으로 받은 목록을 잊는다 — 시험이 같은 env 값으로 다른 /models 답을 쓸 때."""
    _known_entries.clear()


def read_known_model_entries() -> list[ModelEntry]:
    """네트워크 없이 아는 모델 — 마지막 list_model_entries의 답(주기 점검 · 모델 목록 화면이 채운다), 아직 없으면 env에 적힌 것만.

    호출이 다른 모델로 넘어갈 차례를 풀 때 쓴다 — 작업의 load는 세션을 잡고 있어 /models를 기다리지 않는다.
    """
    known = _known_entries.get(_read_env_key())
    return known if known is not None else _build_entries(get_ai_endpoints(), {})


async def list_models() -> list[str]:
    """전 엔드포인트 모델 선택자 — 다중 엔드포인트면 "이름::모델", 단일이면 모델명 그대로."""
    return [entry.selector for entry in await list_model_entries()]
