"""Pure ASGI middleware: adds X-Request-Id, answers unhandled errors with a 500 JSON, then records one row after the response."""

import json
import logging
import secrets
import time
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.activity.recording import get_cached_recording
from app.activity.rules import find_feature, should_record
from app.activity.store import ActivityRow, write_activity

logger = logging.getLogger(__name__)

REQUEST_ID_HEADER = "X-Request-Id"
UNMATCHED_ROUTE = "<unmatched>"


def new_request_id() -> str:
    # 8자 hex — 사람이 불러 주고 로그에서 찾기 쉬운 길이, 하루 요청 수에서 겹칠 일이 드물다
    return secrets.token_hex(4)


def _read_route(scope: Scope) -> str:
    # 라우트 꼴만 — 실제 경로에는 묶음 · 문서 번호 말고도 사용자가 친 글이 들어갈 수 있다
    route = scope.get("route")
    path = getattr(route, "path", None)
    return path if isinstance(path, str) else UNMATCHED_ROUTE


def _read_bundle_id(scope: Scope) -> int | None:
    raw = (scope.get("path_params") or {}).get("bundle_id")
    try:
        return int(raw) if raw is not None else None
    except (TypeError, ValueError):
        return None


def _read_login_id(scope: Scope) -> str | None:
    # get_current_user가 request.state.login_id에 적어 둔다(Starlette의 request.state는 scope["state"])
    state: Any = scope.get("state") or {}
    login_id = state.get("login_id") if isinstance(state, dict) else None
    return login_id if isinstance(login_id, str) else None


class ActivityMiddleware:
    """BaseHTTPMiddleware를 쓰지 않는다 — 그것은 스트리밍 · 파일 응답의 몸통을 감싸 막는다."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            await self.app(scope, receive, send)
            return

        request_id = new_request_id()
        started = time.perf_counter()
        status = 500
        response_started = False

        async def send_with_id(message: Message) -> None:
            nonlocal status, response_started
            if message["type"] == "http.response.start":
                response_started = True
                status = message["status"]
                message["headers"] = [*message.get("headers", []), (b"x-request-id", request_id.encode())]
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            route = _read_route(scope)
            logger.error("unhandled error request_id=%s route=%s", request_id, route, exc_info=True)
            if response_started:
                await self._record(scope, status, started, request_id)
                raise
            await _send_internal_error(send_with_id)
        await self._record(scope, status, started, request_id)

    async def _record(self, scope: Scope, status: int, started: float, request_id: str) -> None:
        duration_ms = int((time.perf_counter() - started) * 1000)
        method = scope["method"]
        route = _read_route(scope)
        if status >= 500:
            # 예외 없는 5xx(502 등)도 docker logs에서 id로 찾게
            logger.warning("server error request_id=%s status=%d route=%s", request_id, status, route)
        if not should_record(method, route, status, duration_ms, get_cached_recording()):
            return
        feature = find_feature(method, route)
        await write_activity(
            ActivityRow(
                login_id=_read_login_id(scope),
                method=method,
                route=route,
                feature=feature.key if feature is not None else None,
                status=status,
                duration_ms=duration_ms,
                bundle_id=_read_bundle_id(scope),
                request_id=request_id,
            )
        )


async def _send_internal_error(send: Send) -> None:
    body = json.dumps({"detail": "internal error"}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": 500,
            "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())],
        }
    )
    await send({"type": "http.response.body", "body": body})
