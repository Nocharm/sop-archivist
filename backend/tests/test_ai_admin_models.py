"""/api/admin/ai/models · /api/admin/ai/features · /api/admin/ai/model-check — 모델 목록 · 켜짐(끈 쪽 · 기록) · 기능별 모델(지정 전에 ping) ·
지금 점검. 주소 · 토큰은 응답에 없다."""

import asyncio

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import app
from app import ai_health
from app.models import AI_MODEL_FEATURES, AiFeatureModel, AiModelEvent, AiModelSetting, AiUsageEvent
from app.settings import settings
from tests.access_helpers import run_in_session
from tests.ai_helpers import AI_TEST_TOKEN, assign_feature_model, build_chat_body, enable_ai, install_ai_transport, read_payload

pytestmark = pytest.mark.usefixtures("enforce", "clean_directory", "demo_access", "clean_ai_models")

OPS = {"X-Dev-User": "ops.member"}  # ai.admin
LEAD = {"X-Dev-User": "qa.lead"}  # ai.admin 없음

MODELS = "/api/admin/ai/models"
FEATURES = "/api/admin/ai/features"
PING = "/api/admin/ai/ping"
CHECK = "/api/admin/ai/model-check"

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

    assert {("GET", MODELS), ("PUT", MODELS + "/{selector:path}"), ("PUT", FEATURES + "/{feature}"), ("POST", CHECK)} <= routes


@pytest.mark.parametrize(
    ("method", "path"), [("GET", MODELS), ("PUT", MODELS + "/glm"), ("PUT", FEATURES + "/section_rank"), ("POST", CHECK)],
)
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


def test_an_admin_switches_off_a_model_in_use_at_once(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 급할 때 — 쓰는 모델(기본 모델)도 바로 꺼진다. 그 기능은 다음 모델이 답하고 지정은 그대로, 기록 한 줄(사용자 결정 2026-12-16)
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/GPU::glm", json={"is_enabled": False}, headers=OPS)

    assert response.status_code == 200, response.text
    body = response.json()
    glm, qwen, small = body["models"]
    assert (glm["is_enabled"], glm["off_by"], glm["state_by"]["login_id"]) == (False, "admin", "ops.member")
    assert glm["used_by"] == list(AI_MODEL_FEATURES) and glm["standing_in_for"] == []  # 지정은 지우지 않는다
    assert qwen["standing_in_for"] == list(AI_MODEL_FEATURES) and qwen["used_by"] == []
    assert small["stand_in"] == "GPU::org/qwen"
    assert [(item["wanted"], item["effective"], item["is_switched"]) for item in body["features"]] == [("GPU::glm", "GPU::org/qwen", True)] * 4
    assert [(event["model"], event["is_enabled"], event["is_auto"], event["by"]["login_id"], event["cause"]) for event in body["events"]] == [
        ("GPU::glm", False, False, "ops.member", ""),
    ]
    assert [(row.model, row.is_enabled, row.is_auto_off, row.updated_by) for row in _rows(AiModelSetting)] == [("GPU::glm", False, False, "ops.member")]


def test_switching_a_model_that_is_already_on_writes_no_row_and_no_event(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/GPU::org/qwen", json={"is_enabled": True}, headers=OPS)

    assert response.status_code == 200, response.text
    assert response.json()["events"] == [] and _rows(AiModelSetting) == [] and _rows(AiModelEvent) == []


def test_every_model_off_leaves_features_empty_and_the_user_list_empty(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 모두 꺼짐 — 기능이 부를 모델이 없고(빈 값), 사람의 목록은 enabled인데 비어 있다(화면은 "지금 쓸 수 있는 AI 없음")
    _use_two_endpoints(monkeypatch)
    for selector in ("GPU::glm", "GPU::org/qwen", "CPU::small"):
        assert client.put(MODELS + "/" + selector, json={"is_enabled": False}, headers=OPS).status_code == 200

    body = client.get(MODELS, headers=OPS).json()
    mine = client.get("/api/ai/models", headers=LEAD).json()

    assert [item["effective"] for item in body["features"]] == [""] * 4 and [item["stand_in"] for item in body["models"]] == [""] * 3
    assert mine["enabled"] is True and mine["models"] == [] and set(mine["features"].values()) == {""}


def _switch_off_by_check(selector: str, cause: str = "timeout") -> None:
    async def _run(session: AsyncSession) -> None:
        from app.ai_models import set_model_state

        await set_model_state(session, selector, is_enabled=False, login_id=None, cause=cause)
        await session.commit()

    run_in_session(_run)


def test_a_model_the_check_switched_off_shows_who_and_why(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    _switch_off_by_check("GPU::org/qwen", "server_error")

    body = client.get(MODELS, headers=OPS).json()

    qwen = body["models"][1]
    assert (qwen["is_enabled"], qwen["off_by"], qwen["off_cause"], qwen["state_by"]) == (False, "auto", "server_error", None)
    assert qwen["state_at"] is not None
    assert [(event["is_auto"], event["by"], event["cause"]) for event in body["events"]] == [(True, None, "server_error")]
    assert body["health"] == {"is_running": True, "interval_seconds": 300, "fail_threshold": 3, "ok_threshold": 2}


def test_check_now_switches_a_recovered_model_back_on(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 자동으로 꺼진 모델 — 관리자가 "지금 점검"을 누르면 다음 주기를 기다리지 않고 불러 보고, 답하면 그 자리에서 켠다
    bodies = _use_two_endpoints(monkeypatch)
    _switch_off_by_check("GPU::org/qwen")

    response = client.post(CHECK, json={"model": "GPU::org/qwen"}, headers=OPS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["models"][1]["is_enabled"] is True and body["models"][1]["off_by"] is None
    assert [body["model"] for body in bodies] == ["org/qwen"]
    assert [(event["is_enabled"], event["is_auto"], event["cause"]) for event in body["events"]] == [(True, False, "checked"), (False, True, "timeout")]
    assert body["events"][0]["by"]["login_id"] == "ops.member"


def test_check_now_leaves_a_dead_model_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch, failing="org/qwen")
    _switch_off_by_check("GPU::org/qwen")

    response = client.post(CHECK, json={"model": "GPU::org/qwen"}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unreachable"
    assert [(row.is_enabled, row.is_auto_off) for row in _rows(AiModelSetting)] == [(False, True)]
    assert len(_rows(AiModelEvent)) == 1  # 바뀌지 않았으니 기록도 없다


def test_check_now_never_switches_on_a_model_an_admin_switched_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    assert client.put(MODELS + "/GPU::org/qwen", json={"is_enabled": False}, headers=OPS).status_code == 200

    response = client.post(CHECK, json={"model": "GPU::org/qwen"}, headers=OPS)

    assert response.status_code == 200, response.text  # 답은 했다 — 켜짐은 그대로
    assert response.json()["models"][1]["off_by"] == "admin"
    assert len(_rows(AiModelEvent)) == 1


def test_the_health_check_needs_three_failures_in_a_row_to_switch_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 주기 점검 — 한두 번 실패로는 끄지 않고, 연속 세 번째에 끈다. 살아 있는 모델은 그대로. 점검 호출은 사용량에 남지 않는다
    bodies = _use_two_endpoints(monkeypatch, failing="org/qwen")

    changed = [asyncio.run(ai_health.run_health_pass()) for _ in range(3)]

    assert changed == [0, 0, 1]
    assert [(row.model, row.is_enabled, row.is_auto_off, row.state_cause) for row in _rows(AiModelSetting)] == [("GPU::org/qwen", False, True, "server_error")]
    assert [(row.model, row.is_enabled, row.is_auto, row.cause) for row in _rows(AiModelEvent)] == [("GPU::org/qwen", False, True, "server_error")]
    assert len(bodies) == 9 and _rows(AiUsageEvent) == []
    checks = {item["selector"]: item["check"] for item in client.get(MODELS, headers=OPS).json()["models"]}
    assert checks["GPU::glm"]["is_ok"] is True and checks["GPU::org/qwen"]["is_ok"] is False and checks["GPU::org/qwen"]["code"] == "server_error"


def test_one_success_between_failures_starts_the_count_again(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    enable_ai(monkeypatch)
    monkeypatch.setattr(settings, "ai_endpoints", TWO_ENDPOINTS)
    answers = iter([503, 503, 200, 503, 503])  # qwen의 답 — 실패 둘, 성공 하나, 실패 둘

    def handler(request: httpx2.Request) -> httpx2.Response:
        status = next(answers) if read_payload(request)["model"] == "org/qwen" else 200
        return httpx2.Response(status, json=build_chat_body('{"ok": true}')) if status == 200 else httpx2.Response(status)

    install_ai_transport(monkeypatch, handler)

    changed = [asyncio.run(ai_health.run_health_pass()) for _ in range(5)]

    assert changed == [0] * 5 and _rows(AiModelSetting) == [] and _rows(AiModelEvent) == []


def test_the_health_check_switches_a_recovered_model_back_on_after_two_answers(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    _switch_off_by_check("GPU::org/qwen")

    changed = [asyncio.run(ai_health.run_health_pass()) for _ in range(2)]

    assert changed == [0, 1]  # 한 번 답한 것으로는 켜지 않는다(깜빡임 방지)
    assert [(row.is_enabled, row.is_auto_off) for row in _rows(AiModelSetting)] == [(True, False)]
    assert [(row.is_enabled, row.is_auto, row.cause) for row in _rows(AiModelEvent)] == [(False, True, "timeout"), (True, True, "recovered")]


def test_the_health_check_leaves_a_model_an_admin_switched_off_alone(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bodies = _use_two_endpoints(monkeypatch)
    assert client.put(MODELS + "/GPU::org/qwen", json={"is_enabled": False}, headers=OPS).status_code == 200

    changed = [asyncio.run(ai_health.run_health_pass()) for _ in range(3)]

    assert changed == [0, 0, 0]
    assert "org/qwen" not in {body["model"] for body in bodies}  # 부르지도 않는다
    assert [(row.is_enabled, row.is_auto_off) for row in _rows(AiModelSetting)] == [(False, False)]


def test_an_admin_switching_off_during_a_check_wins(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 자동으로 꺼진 모델이 두 번째로 답하는 사이 관리자가 껐다 — 점검이 켜지 않는다(쓰기 직전에 다시 읽는다)
    _use_two_endpoints(monkeypatch)
    _switch_off_by_check("GPU::org/qwen")
    asyncio.run(ai_health.run_health_pass())
    real_check = ai_health.check_model

    async def _check_while_the_admin_switches_off(selector: str) -> object:
        memo = await real_check(selector)
        if selector == "GPU::org/qwen":
            async def _off(session: AsyncSession) -> None:
                from app.ai_models import set_model_state

                await set_model_state(session, selector, is_enabled=False, login_id="ops.member")
                await session.commit()

            from app.db import SessionLocal

            async with SessionLocal() as session:
                await _off(session)
        return memo

    monkeypatch.setattr(ai_health, "check_model", _check_while_the_admin_switches_off)

    assert asyncio.run(ai_health.run_health_pass()) == 0
    assert [(row.is_enabled, row.is_auto_off, row.state_by) for row in _rows(AiModelSetting)] == [(False, False, "ops.member")]


def test_a_model_that_just_answered_a_real_call_is_not_pinged(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 방금 사람의 호출에 답한 모델은 점검을 건너뛴다(바쁜 모델에 호출을 얹지 않는다) — 성공으로 친다
    bodies = _use_two_endpoints(monkeypatch)

    async def _used(session: AsyncSession) -> None:
        session.add(AiUsageEvent(login_id="qa.member", feature="section_rank", model="GPU::glm", prompt_tokens=1, completion_tokens=1, ok=True))
        await session.commit()

    run_in_session(_used)

    asyncio.run(ai_health.run_health_pass())

    assert sorted(body["model"] for body in bodies) == ["org/qwen", "small"]
    assert ai_health.read_checks()["GPU::glm"].is_ok is True and ai_health.read_checks()["GPU::glm"].latency_ms is None


def test_unknown_model_cannot_be_switched(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    response = client.put(MODELS + "/TPU::big", json={"is_enabled": False}, headers=OPS)

    assert response.status_code == 422 and response.json()["detail"]["code"] == "ai_model_unavailable"


def test_assign_feature_pings_first_then_saves(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bodies = _use_two_endpoints(monkeypatch)

    response = client.put(FEATURES + "/section_rank", json={"model": "CPU::small"}, headers=OPS)

    assert response.status_code == 200, response.text
    assert response.json()["reply_ok"] is True
    assert response.json()["features"][0] == {
        "feature": "section_rank", "assigned": "CPU::small", "wanted": "CPU::small", "effective": "CPU::small", "is_missing": False,
        "is_switched": False,
    }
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


def test_clearing_a_feature_is_accepted_while_the_default_is_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """기본 모델이 꺼져 있어도 기본으로 돌릴 수 있다 — 꺼진 모델은 부르지 않고 차례의 다음 모델이 답한다(지정 없음 = 기본은 그대로)."""
    _use_two_endpoints(monkeypatch)
    for feature in AI_MODEL_FEATURES:
        assign_feature_model(feature, "CPU::small")
    assert client.put(MODELS + "/GPU::glm", json={"is_enabled": False}, headers=OPS).status_code == 200

    response = client.put(FEATURES + "/section_rank", json={"model": None}, headers=OPS)

    assert response.status_code == 200, response.text
    first = response.json()["features"][0]
    assert (first["assigned"], first["wanted"], first["effective"], first["is_switched"]) == (None, "GPU::glm", "GPU::org/qwen", True)
    assert sorted((row.feature, row.model) for row in _rows(AiFeatureModel)) == [
        ("change_summary", "CPU::small"), ("grant_ai", "CPU::small"), ("manual_chat", "CPU::small"),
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

    assert body["features"][0] == {
        "feature": "section_rank", "assigned": "TPU::big", "wanted": "GPU::glm", "effective": "GPU::glm", "is_missing": True, "is_switched": False,
    }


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


def test_a_model_answering_a_call_right_now_is_not_pinged(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 쓰는 중인 모델에는 점검을 끼워 넣지 않는다 — 쉬는 모델만 점검한다(사용자 결정 2026-12-16)
    bodies = _use_two_endpoints(monkeypatch)
    monkeypatch.setattr(ai_health, "is_model_busy", lambda selector: selector == "GPU::glm")

    asyncio.run(ai_health.run_health_pass())

    assert sorted(body["model"] for body in bodies) == ["org/qwen", "small"]
    assert "GPU::glm" not in ai_health.read_checks()  # 성공으로도 실패로도 치지 않는다 - 그 호출의 결과가 다음 바퀴에 보인다


def test_a_call_marks_its_model_busy_only_while_it_waits(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app import ai_usage

    seen: list[bool] = []
    enable_ai(monkeypatch)

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(ai_usage.is_model_busy("glm-test"))
        return httpx2.Response(503)

    install_ai_transport(monkeypatch, handler)

    with pytest.raises(httpx2.HTTPStatusError):
        asyncio.run(ai_usage.call_ai_recorded(login_id="qa.member", feature="ping", messages=[], model="glm-test"))

    assert seen == [True] and ai_usage.is_model_busy("glm-test") is False  # 실패해도 표시가 남지 않는다
