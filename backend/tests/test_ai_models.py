"""AI 모델 고르기(app.ai_models) — 기능마다 쓸 모델 판정 · 켜짐 · 상태. 목록은 env에만, 켜짐 · 지정은 DB에."""

import asyncio
from datetime import timedelta

import httpx2
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app import ai_models
from app.ai_client import get_default_selector, is_selector_in_env, list_model_entries
from app.ai_models import (
    FeatureModel,
    ModelUnavailable,
    find_models_in_use,
    load_model_statuses,
    read_feature_models,
    resolve_feature_model,
)
from app.clock import now
from app.models import AiFeatureModel, AiModelSetting, AiUsageEvent
from app.settings import settings
from tests.access_helpers import run_in_session
from tests.ai_helpers import AI_TEST_BASE_URL, enable_ai, install_ai_transport

pytestmark = pytest.mark.usefixtures("clean_ai_models")

TWO_ENDPOINTS = (
    '[{"name": "GPU", "base_url": "http://gpu.test/v1", "token": "t1", "model": "glm", "models": ["glm", "qwen"]},'
    ' {"name": "CPU", "base_url": "http://cpu.test/v1", "model": "small"}]'
)


def _use_two_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    enable_ai(monkeypatch)
    monkeypatch.setattr(settings, "ai_endpoints", TWO_ENDPOINTS)


def _add(*rows: object) -> None:
    async def _run(session: AsyncSession) -> None:
        session.add_all(rows)
        await session.commit()

    run_in_session(_run)


def _resolve(feature: str, requested: str | None = None) -> str:
    async def _run(session: AsyncSession) -> str:
        return await resolve_feature_model(session, feature, requested)

    return run_in_session(_run)


def test_single_endpoint_selector_is_plain_model_name(monkeypatch: pytest.MonkeyPatch) -> None:
    enable_ai(monkeypatch)

    assert get_default_selector() == "glm-test"
    assert is_selector_in_env("glm-test")


def test_multi_endpoint_selector_names_the_server(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    assert get_default_selector() == "GPU::glm"
    assert is_selector_in_env("GPU::qwen")
    assert is_selector_in_env("CPU::anything")  # 목록을 env에 적지 않은 서버는 /models가 정한다 — env로는 막지 않는다
    assert not is_selector_in_env("GPU::gone")  # env 목록에 없는 모델
    assert not is_selector_in_env("TPU::glm")  # env에 없는 서버
    assert not is_selector_in_env("glm")  # 서버가 여럿이면 이름이 있어야 한다


def test_resolve_prefers_requested_then_assigned_then_default(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    assert _resolve("change_summary") == "GPU::glm"

    _add(AiFeatureModel(feature="change_summary", model="GPU::qwen", updated_by="a"))
    assert _resolve("change_summary") == "GPU::qwen"
    assert _resolve("change_summary", "CPU::small") == "CPU::small"
    assert _resolve("section_rank") == "GPU::glm"  # 다른 기능은 그대로 기본


def test_resolve_falls_back_when_assigned_model_left_env(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    _add(AiFeatureModel(feature="section_rank", model="TPU::big", updated_by="a"))

    assert _resolve("section_rank") == "GPU::glm"


@pytest.mark.parametrize("requested", ["GPU::qwen", "TPU::big", "GPU::gone"])
def test_resolve_rejects_disabled_or_unknown_requested(monkeypatch: pytest.MonkeyPatch, requested: str) -> None:
    _use_two_endpoints(monkeypatch)
    _add(AiModelSetting(model="GPU::qwen", is_enabled=False, updated_by="a"))

    with pytest.raises(ModelUnavailable):
        _resolve("change_summary", requested)


def test_read_feature_models_flags_missing_assignment() -> None:
    features = read_feature_models({"section_rank": "TPU::big", "grant_ai": "GPU::qwen"}, "GPU::glm", lambda selector: selector != "TPU::big")

    assert features == [
        FeatureModel(feature="section_rank", assigned="TPU::big", effective="GPU::glm", is_missing=True),
        FeatureModel(feature="change_summary", assigned=None, effective="GPU::glm", is_missing=False),
        FeatureModel(feature="grant_ai", assigned="GPU::qwen", effective="GPU::qwen", is_missing=False),
    ]


def test_models_in_use_include_default_for_unassigned() -> None:
    features = read_feature_models({"section_rank": "GPU::qwen"}, "GPU::glm", lambda selector: True)

    assert find_models_in_use(features) == {"GPU::qwen", "GPU::glm"}


def test_catalog_lists_env_models_and_discovered_ones(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(200, json={"data": [{"id": "small"}, {"id": "tiny"}]}))

    entries = asyncio.run(list_model_entries())

    assert [entry.selector for entry in entries] == ["GPU::glm", "GPU::qwen", "CPU::small", "CPU::tiny"]


def test_catalog_keeps_each_server_default_when_discovery_leaves_it_out(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(200, json={"data": [{"id": "tiny"}]}))

    entries = asyncio.run(list_model_entries())

    assert [entry.selector for entry in entries] == ["GPU::glm", "GPU::qwen", "CPU::small", "CPU::tiny"]


def test_catalog_keeps_default_when_models_discovery_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    enable_ai(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(500))

    entries = asyncio.run(list_model_entries())

    assert [(entry.endpoint, entry.model, entry.selector) for entry in entries] == [("default", "glm-test", "glm-test")]
    assert AI_TEST_BASE_URL not in repr(entries)  # 주소는 목록에 싣지 않는다


def test_status_dot_and_median_latency(monkeypatch: pytest.MonkeyPatch) -> None:
    at = now()
    rows = [
        AiUsageEvent(login_id="a", feature="ping", model="m", ok=True, latency_ms=ms, occurred_at=at - timedelta(minutes=30 - index))
        for index, ms in enumerate([100, 300, 200])
    ]
    rows.append(AiUsageEvent(login_id="a", feature="change_summary", model="m", ok=False, occurred_at=at - timedelta(minutes=1)))
    rows.append(AiUsageEvent(login_id="a", feature="change_summary", model="m", ok=False, occurred_at=at - timedelta(days=2)))
    rows.append(AiUsageEvent(login_id="a", feature="meaning_search", model="m", ok=True, occurred_at=at))  # 임베딩 행은 채팅 상태에 넣지 않는다
    _add(*rows)

    async def _run(session: AsyncSession) -> dict:
        return await load_model_statuses(session, ["m", "unused"])

    statuses = run_in_session(_run)

    status = statuses["m"]
    assert status.dot == "down"  # 마지막 호출이 실패
    assert status.failed_24h == 1
    assert status.latency_ms == 200
    assert status.last_ok_at is not None and status.last_failed_at is not None
    assert statuses["unused"].dot == "none"


def test_module_names_every_feature_once() -> None:
    assert ai_models.AI_MODEL_FEATURES == ("section_rank", "change_summary", "grant_ai")
