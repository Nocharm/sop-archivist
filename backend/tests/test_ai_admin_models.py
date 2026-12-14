"""/api/admin/ai/models · /api/admin/ai/features — 모델 목록 · 켜짐 · 기능별 모델(지정 전에 ping). 주소 · 토큰은 응답에 없다."""

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import app
from app.models import AI_MODEL_FEATURES, AiFeatureModel, AiModelSetting, AiUsageEvent
from app.settings import settings
from tests.access_helpers import run_in_session
from tests.ai_helpers import AI_TEST_TOKEN, assign_feature_model, build_chat_body, enable_ai, install_ai_transport, read_payload

pytestmark = pytest.mark.usefixtures("enforce", "clean_directory", "demo_access", "clean_ai_models")

OPS = {"X-Dev-User": "ops.member"}  # ai.admin
LEAD = {"X-Dev-User": "qa.lead"}  # ai.admin 없음

MODELS = "/api/admin/ai/models"
FEATURES = "/api/admin/ai/features"
PING = "/api/admin/ai/ping"

TWO_ENDPOINTS = (
    '[{"name": "GPU", "base_url": "http://gpu.test/v1", "token": "tok-gpu-secret", "model": "glm", "models": ["glm", "org/qwen"]},'
    ' {"name": "CPU", "base_url": "http://cpu.test/v1", "token": "tok-cpu-secret", "model": "small", "models": ["small"]}]'
)


def _use_two_endpoints(monkeypatch: pytest.MonkeyPatch, *, failing: str | None = None) -> list[dict]:
    """서버 둘(목록은 env에) — 보낸 요청 본문을 모아 돌려준다. failing 모델로 온 요청은 503."""
    enable_ai(monkeypatch)
    monkeypatch.setattr(settings, "ai_endpoints", TWO_ENDPOINTS)
    bodies: list[dict] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        body = read_payload(request)
        bodies.append(body)
        if body.get("model") == failing:
            return httpx2.Response(503)
        return httpx2.Response(200, json=build_chat_body('{"ok": true}'))

    install_ai_transport(monkeypatch, handler)
    return bodies


def _rows(model: type) -> list:
    async def _run(session: AsyncSession) -> list:
        return list(await session.scalars(select(model)))

    return run_in_session(_run)


def test_new_routes_are_admin_routes() -> None:
    routes = {(method, route.path) for route in app.routes if hasattr(route, "methods") for method in route.methods}

    assert {("GET", MODELS), ("PUT", MODELS + "/{selector:path}"), ("PUT", FEATURES + "/{feature}")} <= routes


@pytest.mark.parametrize(("method", "path"), [("GET", MODELS), ("PUT", MODELS + "/glm"), ("PUT", FEATURES + "/section_rank")])
def test_new_routes_require_ai_admin(client: TestClient, method: str, path: str) -> None:
    response = client.request(method, path, headers=LEAD, json={})

    assert response.status_code == 403


def test_models_list_has_no_nameless_row_when_ai_is_not_set_up(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_enabled", False)
    monkeypatch.setattr(settings, "ai_endpoints", "")
    monkeypatch.setattr(settings, "ai_base_url", "")
    monkeypatch.setattr(settings, "ai_model", "")

    response = client.get(MODELS, headers=OPS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["enabled"] is False and body["default"] == ""
    assert [item["selector"] for item in body["models"]] == []  # 이름 없는 줄을 싣지 않는다


def test_models_list_hides_urls_and_tokens(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.get(MODELS, headers=OPS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert [(item["selector"], item["endpoint"], item["model"]) for item in body["models"]] == [
        ("GPU::glm", "GPU", "glm"), ("GPU::org/qwen", "GPU", "org/qwen"), ("CPU::small", "CPU", "small"),
    ]
    assert body["enabled"] is True and body["default"] == "GPU::glm"
    assert body["models"][0]["used_by"] == ["section_rank", "change_summary", "grant_ai", "manual_chat"]
    assert body["models"][0]["status"]["dot"] == "none"
    assert [item["effective"] for item in body["features"]] == ["GPU::glm"] * len(AI_MODEL_FEATURES)
    for secret in ("gpu.test", "cpu.test", "tok-gpu-secret", "tok-cpu-secret", AI_TEST_TOKEN):
        assert secret not in response.text


def test_disabling_a_model_in_use_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    default = client.put(MODELS + "/GPU::glm", json={"is_enabled": False}, headers=OPS)
    free = client.put(MODELS + "/GPU::org/qwen", json={"is_enabled": False}, headers=OPS)

    assert default.status_code == 409 and default.json()["detail"]["code"] == "ai_model_in_use"
    assert free.status_code == 200, free.text
    assert [item["is_enabled"] for item in free.json()["models"]] == [True, False, True]
    assert [(row.model, row.is_enabled, row.updated_by) for row in _rows(AiModelSetting)] == [("GPU::org/qwen", False, "ops.member")]


def test_unknown_model_cannot_be_switched(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/TPU::big", json={"is_enabled": False}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unavailable"


def test_assign_feature_pings_first_then_saves(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bodies = _use_two_endpoints(monkeypatch)

    response = client.put(FEATURES + "/section_rank", json={"model": "CPU::small"}, headers=OPS)

    assert response.status_code == 200, response.text
    assert response.json()["reply_ok"] is True
    assert response.json()["features"][0] == {"feature": "section_rank", "assigned": "CPU::small", "effective": "CPU::small", "is_missing": False}
    assert [body["model"] for body in bodies] == ["small"]  # 그 모델로 ping 한 번
    assert [(row.feature, row.model) for row in _rows(AiFeatureModel)] == [("section_rank", "CPU::small")]
    [event] = _rows(AiUsageEvent)
    assert (event.feature, event.model, event.ok) == ("ping", "CPU::small", True)


def test_assign_feature_refused_when_unreachable(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch, failing="small")

    response = client.put(FEATURES + "/section_rank", json={"model": "CPU::small"}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unreachable"
    assert _rows(AiFeatureModel) == []
    assert "cpu.test" not in response.text


def test_assign_disabled_model_is_refused_without_calling(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bodies = _use_two_endpoints(monkeypatch)
    client.put(MODELS + "/CPU::small", json={"is_enabled": False}, headers=OPS)

    response = client.put(FEATURES + "/grant_ai", json={"model": "CPU::small"}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unavailable"
    assert bodies == []


def test_clearing_a_feature_goes_back_to_default_without_a_ping(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bodies = _use_two_endpoints(monkeypatch)
    assign_feature_model("change_summary", "CPU::small")

    response = client.put(FEATURES + "/change_summary", json={"model": None}, headers=OPS)

    assert response.status_code == 200
    assert response.json()["features"][1]["effective"] == "GPU::glm"
    assert _rows(AiFeatureModel) == [] and bodies == []


def test_clearing_a_feature_is_refused_while_the_default_is_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """기능이 모두 다른 모델이면 기본 모델을 끌 수 있다 — 그때 기본으로 돌리면 꺼진 모델을 부르게 되니 받지 않는다."""
    _use_two_endpoints(monkeypatch)
    for feature in AI_MODEL_FEATURES:
        assign_feature_model(feature, "CPU::small")
    assert client.put(MODELS + "/GPU::glm", json={"is_enabled": False}, headers=OPS).status_code == 200

    response = client.put(FEATURES + "/section_rank", json={"model": None}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unavailable"
    assert sorted((row.feature, row.model) for row in _rows(AiFeatureModel)) == [
        ("change_summary", "CPU::small"), ("grant_ai", "CPU::small"), ("manual_chat", "CPU::small"), ("section_rank", "CPU::small"),
    ]


def test_assign_refused_when_the_model_is_switched_off_during_the_ping(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """ping을 기다리는 동안 다른 관리자가 그 모델을 껐다(그때는 쓰는 기능이 없어 끄기가 받아진다) — 저장 직전에 다시 보고 거절한다."""
    from app.db import SessionLocal
    from app.routers import admin

    _use_two_endpoints(monkeypatch)

    async def _ping_while_switched_off(login_id: str, model: str | None) -> tuple[str, int]:
        async with SessionLocal() as session:
            session.add(AiModelSetting(model="CPU::small", is_enabled=False, updated_by="other.admin"))
            await session.commit()
        return '{"ok": true}', 1

    monkeypatch.setattr(admin, "_send_ping", _ping_while_switched_off)

    response = client.put(FEATURES + "/section_rank", json={"model": "CPU::small"}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unavailable"
    assert _rows(AiFeatureModel) == []


def test_unknown_feature_is_404(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    assert client.put(FEATURES + "/other", json={"model": None}, headers=OPS).status_code == 404


def test_missing_assigned_model_is_flagged(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    assign_feature_model("section_rank", "TPU::big")  # 지정한 뒤 서버 .env에서 빠졌다

    body = client.get(MODELS, headers=OPS).json()

    assert body["features"][0] == {"feature": "section_rank", "assigned": "TPU::big", "effective": "GPU::glm", "is_missing": True}


def test_ping_with_model_uses_that_model(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bodies = _use_two_endpoints(monkeypatch)

    response = client.post(PING, json={"model": "GPU::org/qwen"}, headers=OPS)

    assert response.status_code == 200, response.text
    assert response.json()["model"] == "GPU::org/qwen"
    assert [body["model"] for body in bodies] == ["org/qwen"]


def test_status_reads_usage_rows(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch, failing="small")
    client.post(PING, json={"model": "GPU::glm"}, headers=OPS)
    client.post(PING, json={"model": "CPU::small"}, headers=OPS)

    models = {item["selector"]: item["status"] for item in client.get(MODELS, headers=OPS).json()["models"]}

    assert models["GPU::glm"]["dot"] == "ok" and isinstance(models["GPU::glm"]["latency_ms"], int)
    assert models["CPU::small"]["dot"] == "down" and models["CPU::small"]["failed_24h"] == 1
    assert models["GPU::org/qwen"]["dot"] == "none"


# --- 사용자가 고를 모델 목록(GET /api/ai/models) ---

USER_MODELS = "/api/ai/models"


def test_user_models_list_only_enabled_and_no_urls(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    assert client.put(f"{MODELS}/GPU::org/qwen", json={"is_enabled": False}, headers=OPS).status_code == 200
    assign_feature_model("change_summary", "CPU::small")

    response = client.get(USER_MODELS, headers=LEAD)  # 관리 권한 없이 — 로그인만

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["enabled"] is True
    assert [(item["selector"], item["endpoint"], item["model"], item["dot"]) for item in body["models"]] == [
        ("GPU::glm", "GPU", "glm", "none"), ("CPU::small", "CPU", "small", "none"),
    ]
    assert body["features"] == {"section_rank": "GPU::glm", "change_summary": "CPU::small", "manual_chat": "GPU::glm"}  # 사람이 고르지 않는 grant_ai는 빼고
    assert "gpu.test" not in response.text and "secret" not in response.text


# --- 보일 이름(display_name, 0028) — 화면에만, 선택자 · 호출은 그대로 ---


def _name_rows() -> list[tuple[str, bool, str | None]]:
    return [(row.model, row.is_enabled, row.display_name) for row in _rows(AiModelSetting)]


def test_display_name_alone_keeps_the_model_on_and_both_lists_carry_it(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/GPU::org/qwen", json={"display_name": "  Qwen big  "}, headers=OPS)

    assert response.status_code == 200, response.text
    models = response.json()["models"]
    assert [(item["selector"], item["display_name"], item["is_enabled"]) for item in models] == [
        ("GPU::glm", None, True), ("GPU::org/qwen", "Qwen big", True), ("CPU::small", None, True),
    ]
    assert _name_rows() == [("GPU::org/qwen", True, "Qwen big")]
    user = client.get("/api/ai/models", headers=LEAD).json()
    assert [(item["selector"], item["model"], item["display_name"]) for item in user["models"]] == [
        ("GPU::glm", "glm", None), ("GPU::org/qwen", "org/qwen", "Qwen big"), ("CPU::small", "small", None),
    ]
    assert client.get(MODELS, headers=OPS).json()["models"][1]["display_name"] == "Qwen big"


def test_display_name_on_a_switched_off_model_keeps_it_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    assert client.put(MODELS + "/GPU::org/qwen", json={"is_enabled": False}, headers=OPS).status_code == 200

    response = client.put(MODELS + "/GPU::org/qwen", json={"display_name": "Qwen"}, headers=OPS)

    assert response.status_code == 200, response.text
    assert _name_rows() == [("GPU::org/qwen", False, "Qwen")]


def test_switching_alone_keeps_the_display_name(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    assert client.put(MODELS + "/GPU::org/qwen", json={"display_name": "Qwen"}, headers=OPS).status_code == 200

    response = client.put(MODELS + "/GPU::org/qwen", json={"is_enabled": False}, headers=OPS)

    assert response.status_code == 200, response.text
    assert _name_rows() == [("GPU::org/qwen", False, "Qwen")]


@pytest.mark.parametrize("cleared", ["", "   ", None])
def test_clearing_the_display_name_keeps_the_row(client: TestClient, monkeypatch: pytest.MonkeyPatch, cleared: str | None) -> None:
    _use_two_endpoints(monkeypatch)
    assert client.put(MODELS + "/CPU::small", json={"display_name": "Small"}, headers=OPS).status_code == 200

    response = client.put(MODELS + "/CPU::small", json={"display_name": cleared}, headers=OPS)

    assert response.status_code == 200, response.text
    assert response.json()["models"][2]["display_name"] is None
    assert _name_rows() == [("CPU::small", True, None)]


def test_display_name_length_counts_after_trimming(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    fits = client.put(MODELS + "/CPU::small", json={"display_name": "  " + "a" * 40 + "  "}, headers=OPS)
    too_long = client.put(MODELS + "/CPU::small", json={"display_name": "b" * 41}, headers=OPS)

    assert fits.status_code == 200, fits.text
    assert too_long.status_code == 422
    assert _name_rows() == [("CPU::small", True, "a" * 40)]


def test_display_name_with_nul_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/CPU::small", json={"display_name": "Sm\x00all"}, headers=OPS)

    assert response.status_code == 422
    assert _rows(AiModelSetting) == []


def test_empty_body_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/CPU::small", json={}, headers=OPS)

    assert response.status_code == 422
    assert _rows(AiModelSetting) == []


def test_display_name_on_an_unknown_model_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/TPU::big", json={"display_name": "Big"}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unavailable"
    assert _rows(AiModelSetting) == []


def test_display_name_taken_by_another_model_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    assert client.put(MODELS + "/GPU::glm", json={"display_name": "Fast"}, headers=OPS).status_code == 200

    taken = client.put(MODELS + "/CPU::small", json={"display_name": " fast "}, headers=OPS)
    again = client.put(MODELS + "/GPU::glm", json={"display_name": "FAST"}, headers=OPS)  # 제 이름을 고쳐 쓰기는 받는다

    assert taken.status_code == 409, taken.text
    assert taken.json()["detail"] == {"code": "ai_model_name_taken", "reason": "display_name", "name": "fast"}
    assert again.status_code == 200, again.text
    assert _name_rows() == [("GPU::glm", True, "FAST")]


@pytest.mark.parametrize("name", ["gpu / GLM", "org/qwen"])
def test_display_name_equal_to_another_default_label_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch, name: str) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/CPU::small", json={"display_name": name}, headers=OPS)

    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == "ai_model_name_taken" and response.json()["detail"]["reason"] == "default_label"
    assert _rows(AiModelSetting) == []


def test_display_name_never_reaches_the_call(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bodies = _use_two_endpoints(monkeypatch)
    assert client.put(MODELS + "/CPU::small", json={"display_name": "Little"}, headers=OPS).status_code == 200

    response = client.put(FEATURES + "/section_rank", json={"model": "CPU::small"}, headers=OPS)

    assert response.status_code == 200, response.text
    assert response.json()["features"][0]["effective"] == "CPU::small"
    assert [body["model"] for body in bodies] == ["small"]
    assert [(event.feature, event.model) for event in _rows(AiUsageEvent)] == [("ping", "CPU::small")]


def test_display_name_needs_ai_admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/CPU::small", json={"display_name": "Little"}, headers=LEAD)

    assert response.status_code == 403
    assert _rows(AiModelSetting) == []


@pytest.mark.parametrize("name", ["\u200b", " \u200b ", "Sm\nall", "Sm\tall", "Sm\u2028all"])
def test_display_name_without_a_visible_character_or_with_a_control_character_is_refused(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/CPU::small", json={"display_name": name}, headers=OPS)

    assert response.status_code == 422, response.text
    assert _rows(AiModelSetting) == []


def test_display_name_equal_to_another_selector_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/CPU::small", json={"display_name": "gpu::glm"}, headers=OPS)

    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == "ai_model_name_taken"


def test_display_name_clash_sees_the_models_the_list_shows(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 서버 하나 · env에 models 없음 — /models가 503이면 목록은 기본 모델 + 기능이 부르는 모델이다. 그 둘이 같은 이름을 갖지 못한다
    enable_ai(monkeypatch)

    def handler(request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/models"):
            return httpx2.Response(503)
        return httpx2.Response(200, json=build_chat_body('{"ok": true}'))

    install_ai_transport(monkeypatch, handler)
    assign_feature_model("section_rank", "qwen")
    assert client.put(MODELS + "/qwen", json={"display_name": "Fast"}, headers=OPS).status_code == 200

    response = client.put(MODELS + "/glm-test", json={"display_name": "fast"}, headers=OPS)

    assert response.status_code == 409, response.text
    assert response.json()["detail"]["reason"] == "display_name"
    shown = client.get(MODELS, headers=OPS).json()["models"]
    assert [(item["selector"], item["display_name"]) for item in shown] == [("glm-test", None), ("qwen", "Fast")]
