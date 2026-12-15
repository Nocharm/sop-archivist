"""AI 모델 고르기(app.ai_models) — 기능마다 쓸 모델 판정 · 켜짐 · 상태. 목록은 env에만, 켜짐 · 지정은 DB에."""

import asyncio
from datetime import timedelta

import httpx2
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app import ai_models, manual_chat
from app.ai_client import get_default_selector, is_selector_in_env, list_model_entries
from app.ai_models import (
    EMBED_FEATURE_PREFIX,
    CallPlan,
    FeatureModel,
    ModelState,
    NoModelAvailable,
    decide_health_move,
    load_call_plan,
    load_model_catalog,
    load_model_events,
    load_model_states,
    load_model_statuses,
    read_call_order,
    read_feature_models,
    set_model_state,
)
from app.clock import now
from app.models import AiFeatureModel, AiModelEvent, AiModelSetting, AiUsageEvent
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


def _plan(feature: str, requested: str | None = None) -> CallPlan:
    async def _run(session: AsyncSession) -> CallPlan:
        return await load_call_plan(session, feature, requested)

    return run_in_session(_run)


def _resolve(feature: str, requested: str | None = None) -> str:
    return _plan(feature, requested).models[0]


def _switch(selector: str, *, is_enabled: bool, login_id: str | None, cause: str = "") -> bool:
    async def _run(session: AsyncSession) -> bool:
        changed = await set_model_state(session, selector, is_enabled=is_enabled, login_id=login_id, cause=cause)
        await session.commit()
        return changed

    return run_in_session(_run)


def _state(selector: str) -> ModelState:
    return run_in_session(load_model_states).get(selector, ModelState())


def _events() -> list[tuple[str, bool, bool, str | None, str]]:
    """기록을 옛것부터 — (모델, 켜짐, 자동, 관리자, 까닭)."""
    rows: list[AiModelEvent] = run_in_session(load_model_events)
    return [(row.model, row.is_enabled, row.is_auto, row.login_id, row.cause) for row in reversed(rows)]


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


# --- 부를 차례(사용자 결정 2026-12-16): 사람이 고른 모델 → 지정 → 기본 → 켜진 나머지 ---


def test_the_call_order_is_picked_then_assigned_then_default_then_the_rest(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    _add(AiFeatureModel(feature="change_summary", model="GPU::qwen", updated_by="a"))

    assert _plan("change_summary", "CPU::small") == CallPlan(models=("CPU::small", "GPU::qwen", "GPU::glm"))
    assert _plan("change_summary") == CallPlan(models=("GPU::qwen", "GPU::glm", "CPU::small"))
    assert _plan("section_rank") == CallPlan(models=("GPU::glm", "GPU::qwen", "CPU::small"))  # 지정이 없으면 기본부터, 나머지는 모델 표 차례


@pytest.mark.parametrize("requested", ["GPU::qwen", "TPU::big", "GPU::gone"])
def test_a_picked_model_that_is_off_or_unknown_is_skipped_not_refused(monkeypatch: pytest.MonkeyPatch, requested: str) -> None:
    # 사람이 고른 모델이 꺼졌거나 env가 몰라도 거절하지 않는다 — 차례의 다음 모델이 답하고, 건너뛴 모델을 답에 남긴다
    _use_two_endpoints(monkeypatch)
    _add(AiModelSetting(model="GPU::qwen", is_enabled=False, updated_by="a"))

    plan = _plan("change_summary", requested)

    assert plan == CallPlan(models=("GPU::glm", "CPU::small"), skipped=requested)


def test_a_model_that_is_off_is_never_in_the_order_whoever_chose_it(monkeypatch: pytest.MonkeyPatch) -> None:
    # 꺼진 모델은 어느 길로도 부르지 않는다 — 관리자 지정이어도, env 기본 모델이어도
    _use_two_endpoints(monkeypatch)
    _add(
        AiFeatureModel(feature="change_summary", model="GPU::qwen", updated_by="a"),
        AiModelSetting(model="GPU::qwen", is_enabled=False, updated_by="a"),
        AiModelSetting(model="GPU::glm", is_enabled=False, is_auto_off=True, updated_by="a"),
    )

    assert _plan("change_summary").models == ("CPU::small",)
    assert _plan("section_rank").models == ("CPU::small",)


def test_no_model_left_is_its_own_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    _add(*(AiModelSetting(model=selector, is_enabled=False, updated_by="a") for selector in ("GPU::glm", "GPU::qwen", "CPU::small")))

    with pytest.raises(NoModelAvailable):
        _plan("section_rank")


def test_read_call_order_drops_off_and_unknown_models_and_repeats() -> None:
    order = read_call_order(["b", None, "gone"], "a", ["a", "b", "c", "d"], {"c"}, lambda selector: selector != "gone")

    assert order == ("b", "a", "d")


def test_read_feature_models_flags_missing_assignment() -> None:
    features = read_feature_models({"section_rank": "TPU::big", "grant_ai": "GPU::qwen"}, "GPU::glm", lambda selector: selector != "TPU::big")

    assert [(item.feature, item.assigned, item.wanted, item.effective, item.is_missing, item.is_switched) for item in features] == [
        ("section_rank", "TPU::big", "GPU::glm", "GPU::glm", True, False),
        ("change_summary", None, "GPU::glm", "GPU::glm", False, False),
        ("grant_ai", "GPU::qwen", "GPU::qwen", "GPU::qwen", False, False),
        ("manual_chat", None, "GPU::glm", "GPU::glm", False, False),
    ]


def test_a_feature_whose_model_is_off_keeps_its_assignment_and_names_the_stand_in() -> None:
    # "지정은 A, 지금은 B" — 지정은 지우지 않는다(켜지면 돌아온다)
    features = read_feature_models(
        {"grant_ai": "GPU::qwen"}, "GPU::glm", lambda selector: True, listed=["GPU::glm", "GPU::qwen", "CPU::small"], disabled={"GPU::qwen"},
    )
    grant = next(item for item in features if item.feature == "grant_ai")

    assert grant == FeatureModel(feature="grant_ai", assigned="GPU::qwen", wanted="GPU::qwen", effective="GPU::glm", is_missing=False, is_switched=True)


def test_every_model_off_leaves_features_without_a_model() -> None:
    features = read_feature_models({}, "GPU::glm", lambda selector: True, listed=["GPU::glm", "GPU::qwen"], disabled={"GPU::glm", "GPU::qwen"})

    assert {(item.wanted, item.effective, item.is_switched) for item in features} == {("GPU::glm", "", True)}


def test_the_catalog_tells_used_by_from_standing_in(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    install_ai_transport(monkeypatch, lambda request: httpx2.Response(200, json={"data": [{"id": "small"}]}))
    _add(
        AiFeatureModel(feature="manual_chat", model="GPU::qwen", updated_by="a"),
        AiModelSetting(model="GPU::qwen", is_enabled=False, is_auto_off=True, state_cause="timeout", updated_by="ai_health"),
    )

    catalog = run_in_session(load_model_catalog)
    models = {item.selector: item for item in catalog.models}

    assert models["GPU::qwen"].used_by == ["manual_chat"] and models["GPU::qwen"].standing_in_for == []  # 지정은 그대로
    assert (models["GPU::qwen"].off_by, models["GPU::qwen"].off_cause) == ("auto", "timeout")
    assert models["GPU::glm"].used_by == ["section_rank", "change_summary", "grant_ai"]
    assert models["GPU::glm"].standing_in_for == ["manual_chat"]
    assert models["GPU::glm"].stand_in == "CPU::small"  # 기본 모델을 끄면 켜진 나머지의 첫 모델이 답한다
    assert models["CPU::small"].stand_in == "GPU::glm"  # 다른 모델을 끄면 기본 모델이 답한다
    manual = next(item for item in catalog.features if item.feature == "manual_chat")
    assert (manual.assigned, manual.effective, manual.is_switched) == ("GPU::qwen", "GPU::glm", True)


# --- 켜짐 · 꺼짐(set_model_state) — 바뀔 때만 기록 ---


def test_an_admin_switches_off_a_model_in_use_and_it_is_logged(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    assert _switch("GPU::glm", is_enabled=False, login_id="ops.member") is True  # 기본 모델도 바로 꺼진다

    state = _state("GPU::glm")
    assert (state.is_enabled, state.off_by, state.by) == (False, "admin", "ops.member") and state.at is not None
    assert _events() == [("GPU::glm", False, False, "ops.member", "")]
    assert _resolve("section_rank") == "GPU::qwen"  # 호출은 다음 모델로


def test_switching_to_the_same_state_writes_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    assert _switch("GPU::qwen", is_enabled=True, login_id="ops.member") is False  # 이미 켜져 있다
    _switch("GPU::qwen", is_enabled=False, login_id="ops.member")
    assert _switch("GPU::qwen", is_enabled=False, login_id="ops.member") is False

    assert _events() == [("GPU::qwen", False, False, "ops.member", "")]


def test_the_check_switches_off_then_back_on_only_its_own(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)

    assert _switch("GPU::qwen", is_enabled=False, login_id=None, cause="timeout") is True
    assert (_state("GPU::qwen").off_by, _state("GPU::qwen").cause) == ("auto", "timeout")
    assert _switch("GPU::qwen", is_enabled=False, login_id=None, cause="timeout") is False  # 이미 꺼져 있다
    assert _switch("GPU::qwen", is_enabled=True, login_id=None, cause="recovered") is True

    assert _state("GPU::qwen").is_enabled is True
    assert _events() == [("GPU::qwen", False, True, None, "timeout"), ("GPU::qwen", True, True, None, "recovered")]


def test_the_check_never_switches_on_a_model_an_admin_switched_off(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    _switch("GPU::qwen", is_enabled=False, login_id="ops.member")

    assert _switch("GPU::qwen", is_enabled=True, login_id=None, cause="recovered") is False

    assert _state("GPU::qwen").off_by == "admin"
    assert len(_events()) == 1


def test_a_row_switched_off_before_0032_reads_as_an_admin_s(monkeypatch: pytest.MonkeyPatch) -> None:
    _use_two_endpoints(monkeypatch)
    _add(AiModelSetting(model="GPU::qwen", is_enabled=False, updated_by="a"))  # 0032 앞의 꺼진 행 — is_auto_off는 기본값(거짓)

    assert _state("GPU::qwen").off_by == "admin"
    assert _switch("GPU::qwen", is_enabled=True, login_id=None, cause="recovered") is False


def test_an_admin_takes_over_a_model_the_check_switched_off(monkeypatch: pytest.MonkeyPatch) -> None:
    # 자동으로 꺼진 모델을 관리자가 끄면 "관리자가 끔"으로 바뀐다(저절로 켜지지 않게) — 켜면 점검 없이 바로 켜진다
    _use_two_endpoints(monkeypatch)
    _switch("GPU::qwen", is_enabled=False, login_id=None, cause="server_error")

    assert _switch("GPU::qwen", is_enabled=False, login_id="ops.member") is True
    assert _state("GPU::qwen").off_by == "admin"
    assert _switch("GPU::qwen", is_enabled=True, login_id="ops.member") is True
    assert _state("GPU::qwen").is_enabled is True
    # 기록은 켜짐 · 꺼짐이 바뀔 때만 — 끈 쪽만 바뀐 것(자동 → 관리자)은 줄을 남기지 않는다
    assert [event[1:4] for event in _events()] == [(False, True, None), (True, False, "ops.member")]


@pytest.mark.parametrize(("state", "fails", "oks", "move"), [
    (ModelState(), 2, 0, None),  # 한두 번 실패로는 끄지 않는다
    (ModelState(), 3, 0, "off"),
    (ModelState(is_enabled=False, is_auto_off=True), 0, 1, None),  # 한 번 답한 것으로는 켜지 않는다
    (ModelState(is_enabled=False, is_auto_off=True), 0, 2, "on"),
    (ModelState(is_enabled=False, is_auto_off=False), 0, 9, None),  # 관리자가 끈 모델은 점검이 건드리지 않는다
    (ModelState(is_enabled=False, is_auto_off=True), 5, 0, None),
])
def test_decide_health_move(state: ModelState, fails: int, oks: int, move: str | None) -> None:
    assert decide_health_move(state=state, fail_streak=fails, ok_streak=oks, fail_threshold=3, ok_threshold=2) == move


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


def test_a_failed_models_fetch_keeps_the_list_it_had(monkeypatch: pytest.MonkeyPatch) -> None:
    # /models가 한 번 실패해도 전에 받은 그 서버의 모델을 잊지 않는다 — 넘길 모델과 점검할 모델이 기본 모델 하나로 줄지 않게
    enable_ai(monkeypatch)
    answers = iter([httpx2.Response(200, json={"data": [{"id": "glm-test"}, {"id": "second"}]}), httpx2.Response(503)])
    install_ai_transport(monkeypatch, lambda request: next(answers))

    first = [entry.selector for entry in asyncio.run(list_model_entries())]
    second = [entry.selector for entry in asyncio.run(list_model_entries())]

    assert first == second == ["glm-test", "second"]
    assert _plan("section_rank").models == ("glm-test", "second")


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


def test_the_manual_chat_embedding_counts_as_an_embedding_row() -> None:
    # 설명서 채팅의 임베딩 실패가 채팅 상태로 세어지고 임베딩 상태에는 안 보였다(v2.5.x 검토 L5)
    at = now()
    _add(AiUsageEvent(login_id="a", feature=manual_chat.MANUAL_EMBED_FEATURE, model="embed-m", ok=False, occurred_at=at))

    async def _run(session: AsyncSession) -> tuple[dict, dict]:
        return await load_model_statuses(session, ["embed-m"]), await load_model_statuses(session, ["embed-m"], is_embed=True)

    chat, embed = run_in_session(_run)

    assert manual_chat.MANUAL_EMBED_FEATURE.startswith(EMBED_FEATURE_PREFIX)
    assert chat["embed-m"].dot == "none"
    assert embed["embed-m"].dot == "down" and embed["embed-m"].failed_24h == 1


def test_server_qualified_choice_is_missing_after_moving_to_one_server(monkeypatch: pytest.MonkeyPatch) -> None:
    enable_ai(monkeypatch)  # 서버 하나, models 목록 없음 — 여럿일 때 지정한 "alt::glm"이 남았다
    _add(AiFeatureModel(feature="section_rank", model="alt::glm", updated_by="dev.admin"))

    assert is_selector_in_env("alt::glm") is False
    assert _resolve("section_rank") == "glm-test"  # 기본 모델로 — "alt::glm"을 모델 이름으로 보내지 않는다


def test_status_reads_bounded_rows_not_the_whole_usage_table(monkeypatch: pytest.MonkeyPatch) -> None:
    from sqlalchemy import event

    from app.db import engine

    at = now()
    _add(*[AiUsageEvent(login_id="a", feature="ping", model="m", ok=True, latency_ms=ms, occurred_at=at - timedelta(minutes=60 - ms)) for ms in range(1, 31)])
    statements: list[str] = []

    def _capture(conn, cursor, statement, parameters, context, executemany) -> None:  # noqa: ANN001, ARG001
        if "ai_usage_events" in statement:
            statements.append(" ".join(statement.split()).upper())

    event.listen(engine.sync_engine, "before_cursor_execute", _capture)
    try:
        status = run_in_session(lambda session: load_model_statuses(session, ["m"]))["m"]
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", _capture)

    assert status.latency_ms == 26  # 최근 성공 10건(21~30)의 중간값
    assert statements and all("GROUP BY" in sql or "LIMIT" in sql for sql in statements), statements


def test_every_ai_job_kind_is_a_model_feature() -> None:
    from app.sop.constants import AI_JOB_KINDS

    assert set(AI_JOB_KINDS) <= set(ai_models.AI_MODEL_FEATURES)  # 요청이 작업 종류 이름으로 모델을 판정한다(recommend · change_summary_ai)


def test_module_names_every_feature_once() -> None:
    assert ai_models.AI_MODEL_FEATURES == ("section_rank", "change_summary", "grant_ai", "manual_chat")


# --- 보일 이름 겹침(find_name_clash) — 판정 한 곳, API는 이 함수만 부른다 ---

NAMED = [
    ai_models.NamedModel("GPU::glm", "GPU", "glm", "Fast"),
    ai_models.NamedModel("GPU::qwen", "GPU", "qwen", None),
    ai_models.NamedModel("CPU::small", "CPU", "small", None),
]


@pytest.mark.parametrize(
    ("selector", "name", "clash"),
    [
        ("CPU::small", "fast", "display_name"),  # 대소문자 없이
        ("CPU::small", "  FAST ", "display_name"),  # 앞뒤 공백 없이
        ("CPU::small", "gpu / GLM", "default_label"),  # 서버가 여럿일 때 화면 이름
        ("CPU::small", "qwen", "default_label"),  # 서버 하나로 보일 때 화면 이름
        ("CPU::small", "gpu::QWEN", "default_label"),  # 목록에 없을 때 화면이 보이는 선택자 꼴
        ("CPU::small", "Fa\u200bst", "display_name"),  # 폭 없는 공백을 끼워도 같은 이름
        ("GPU::glm", "fast", None),  # 제 이름을 다시
        ("CPU::small", "small", None),  # 제 기본 이름
        ("CPU::small", "CPU / small", None),
        ("CPU::small", "Small model", None),
    ],
)
def test_find_name_clash(selector: str, name: str, clash: str | None) -> None:
    assert ai_models.find_name_clash(selector, name, NAMED) == clash


def test_default_labels_match_the_screen_format() -> None:
    # 화면 formatModelLabel(components/ai-model-status.tsx): 여럿이면 "서버 / 모델", 하나면 모델 이름
    assert ai_models.list_default_labels("GPU::org/qwen", "GPU", "org/qwen") == ("GPU / org/qwen", "org/qwen", "GPU::org/qwen")


@pytest.mark.parametrize("name", ["Fast", "", "  Fast model  ", "빠른 모델"])
def test_display_name_chars_accept_plain_names(name: str) -> None:
    assert ai_models.check_display_name_chars(name) == name


@pytest.mark.parametrize("name", ["\u200b", "\u200b\u200b", "Fa\nst", "Fa\tst", "Fa\u2028st", "Fa\x7fst"])
def test_display_name_chars_refuse_invisible_or_breaking_names(name: str) -> None:
    with pytest.raises(ValueError):
        ai_models.check_display_name_chars(name)
