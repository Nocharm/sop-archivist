"""AI 모델 고르기 — 기능마다 쓸 채팅 모델의 판정 한 곳(G15). 목록은 env(AI_ENDPOINTS)에만, 켜짐 · 지정은 DB에(0027), 보일 이름도 DB에(0028),
끈 쪽 · 까닭 · 켜짐 기록도 DB에(0032).

부를 차례(load_call_plan): 사람이 고른 모델 → 관리자 지정 → env 기본 모델 → 켜진 나머지(모델 표 차례). 꺼졌거나 env가 모르는 모델은 차례에서 빠진다 —
꺼진 모델은 어느 기능도 부르지 않고, 지정은 지우지 않는다(켜지면 돌아온다). 호출이 시간 초과 · 서버 오류 · 연결 실패로 끝나면 그 자리에서 다음 모델로
넘긴다(app.sop.ai.llm.call_llm — 사용자 결정 2026-12-16, 그전 2026-12-14의 "넘기지 않는다"를 바꿨다).
켜짐 · 꺼짐: 관리자는 쓰는 모델도 바로 끄고, 주기 점검(app.ai_health)은 연속으로 실패한 모델을 끄고 자기가 끈 모델이 다시 답하면 켠다. 관리자가 끈 모델은
저절로 켜지지 않는다. 바꾸는 곳은 set_model_state 하나 — 바뀔 때만 기록 한 줄(ai_model_events).
보일 이름(display_name)은 화면에만 — 선택자 · 호출 · 해시 · 사용량 행에는 늘 실제 선택자가 든다(사용자 결정 2026-12-14).
"""

import logging
import statistics
import unicodedata
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_client import (
    ModelEntry,
    get_default_selector,
    is_selector_in_env,
    list_model_entries,
    read_known_model_entries,
    split_selector,
)
from app.clock import now
from app.db import SessionLocal
from app.models import AI_MODEL_FEATURES, AiFeatureModel, AiModelEvent, AiModelSetting, AiUsageEvent
from app.sop.errors import raise_rule
from app.sop.segment import INVISIBLE_CHARS, has_visible_char

STATUS_FAILED_WINDOW = timedelta(hours=24)  # 상태의 "최근 실패 수" 범위
STATUS_LATENCY_SAMPLES = 10  # 응답 시간 = 최근 성공 몇 건의 중간값
logger = logging.getLogger(__name__)

DISPLAY_NAME_MAX = 40  # 보일 이름 최대 글자 수(앞뒤 공백을 걷은 뒤) — 칩 · 표 칸에 한 줄로 들게. 바꾸면 0028의 String(40)도
LABEL_SEP = " / "  # 서버가 여럿일 때 기본 이름 "서버 / 모델"의 구분 — 화면 formatModelLabel(components/ai-model-status.tsx)과 같아야 한다
EMBED_FEATURE_PREFIX = "meaning_"  # 임베딩 사용량 행의 기능 이름 앞머리(app.sop.meaning) — 채팅 상태와 섞지 않는다
MODEL_EVENTS_SHOWN = 30  # 관리 > AI가 보이는 최근 켜짐 · 꺼짐 기록 수
AUTO_ACTOR = "ai_health"  # 주기 점검이 처음 만든 설정 행의 updated_by — 사람 ID가 아니다
CAUSE_RECOVERED = "recovered"  # 기록의 까닭 — 자동으로 꺼졌던 모델이 다시 답해 켜졌다
CAUSE_CHECKED = "checked"  # 기록의 까닭 — 관리자가 "지금 점검"으로 확인해 켰다

StatusDot = Literal["ok", "down", "none"]
OffBy = Literal["admin", "auto"]
HealthMove = Literal["on", "off"]


NameClash = Literal["display_name", "default_label"]


class ModelUnavailable(Exception):
    """부를 모델을 풀 수 없다 — 작업은 실패 코드로 바꾼다."""


class NoModelAvailable(ModelUnavailable):
    """켜진 모델이 하나도 없다 — 작업은 no_model 실패, 요청은 rule.ai_no_model, 화면은 "지금 쓸 수 있는 AI 없음"."""


@dataclass(frozen=True)
class FeatureModel:
    """기능 하나의 모델 — assigned는 관리자 지정(없으면 None), wanted는 켜져 있으면 부를 모델(지정, 없거나 env에서 빠졌으면 기본),
    effective는 지금 실제로 부르는 모델(wanted가 꺼져 있으면 차례의 다음 켜진 모델, 켜진 모델이 없으면 빈 값)."""

    feature: str
    assigned: str | None
    wanted: str
    effective: str
    is_missing: bool  # 지정했는데 env에서 빠졌다 — wanted는 기본 모델
    is_switched: bool  # wanted가 꺼져 있어 다른 모델이 대신 답한다(지정은 그대로 — 켜지면 돌아온다)


@dataclass(frozen=True)
class ModelStatus:
    """모델 하나의 통신 상태 — 사람이 쓴 호출의 사용량 행에서 읽는다(주기 점검의 호출은 사용량에 남기지 않아 섞이지 않는다)."""

    last_ok_at: datetime | None
    last_failed_at: datetime | None
    failed_24h: int
    latency_ms: int | None
    dot: StatusDot  # 마지막 호출이 성공 ok · 실패 down · 기록 없음 none


@dataclass(frozen=True)
class ModelCheck:
    """주기 점검이 마지막으로 본 결과(app.ai_health가 메모리에 둔다 — 재시작하면 첫 점검까지 없다)."""

    checked_at: datetime
    is_ok: bool
    latency_ms: int | None  # 실제 호출이 방금 성공해 점검을 건너뛰었으면 None
    code: str  # 실패 코드(성공이면 빈 값)


@dataclass(frozen=True)
class ModelState:
    """모델 하나의 켜짐 — 설정 행이 없으면 켜짐."""

    is_enabled: bool = True
    is_auto_off: bool = False
    cause: str | None = None
    at: datetime | None = None
    by: str | None = None

    @property
    def off_by(self) -> OffBy | None:
        """끈 쪽 — 켜져 있으면 None. 0032 앞에 꺼 둔 행은 관리자가 끈 것으로 읽는다."""
        if self.is_enabled:
            return None
        return "auto" if self.is_auto_off else "admin"


@dataclass(frozen=True)
class CatalogModel:
    """목록의 모델 하나 — 이름만, 주소 · 토큰은 없다."""

    selector: str
    endpoint: str
    model: str
    display_name: str | None  # 관리자가 준 보일 이름(없으면 화면은 "서버 / 모델")
    is_enabled: bool
    off_by: OffBy | None  # 꺼져 있으면 끈 쪽 — 관리자 admin · 주기 점검 auto
    off_cause: str | None  # 자동으로 꺼진 까닭(실패 코드)
    state_at: datetime | None  # 켜짐 · 꺼짐이 마지막으로 바뀐 때
    state_by: str | None  # 바꾼 관리자(자동이면 None)
    used_by: list[str]  # 이 모델을 부르기로 한 기능(지정 · 기본) — 꺼져 있어도 남는다
    standing_in_for: list[str]  # 다른 모델이 꺼져 지금 이 모델이 대신 답하는 기능
    stand_in: str  # 이 모델을 끄면 대신 답할 모델(없으면 빈 값 — 끄면 AI가 멈춘다)
    status: ModelStatus
    check: ModelCheck | None


@dataclass(frozen=True)
class CallPlan:
    """호출 하나가 부를 모델의 차례 — 켜져 있고 env가 아는 것만, 비지 않는다. 앞 모델이 답하지 못하면 다음으로 넘긴다(llm.call_llm)."""

    models: tuple[str, ...]
    skipped: str = ""  # 사람이 골랐지만 꺼졌거나 env가 몰라 건너뛴 모델 — 답에 "이 모델 대신"으로 남긴다


@dataclass(frozen=True)
class NamedModel:
    """이름 겹침 판정의 재료 — 목록의 모델 하나와 그 보일 이름."""

    selector: str
    endpoint: str
    model: str
    display_name: str | None


@dataclass(frozen=True)
class ModelCatalog:
    default: str  # env 기본 모델 선택자(AI 미설정이면 빈 값)
    models: list[CatalogModel]
    features: list[FeatureModel]


def read_call_order(
    heads: Sequence[str | None], default: str, listed: Sequence[str], disabled: Collection[str], is_known: Callable[[str], bool]
) -> tuple[str, ...]:
    """부를 차례 — heads(사람이 고른 모델 · 관리자 지정) → 기본 모델 → 나머지(모델 표 차례)에서 꺼졌거나 env가 모르는 것을 빼고 한 번씩."""
    order = [*heads, default, *listed]
    return tuple(dict.fromkeys(selector for selector in order if selector and selector not in disabled and is_known(selector)))


def read_feature_models(
    assigned: Mapping[str, str | None], default: str, is_known: Callable[[str], bool],
    *, listed: Sequence[str] = (), disabled: Collection[str] = (),
) -> list[FeatureModel]:
    """기능마다 지정 · 부르기로 한 모델 · 실제 모델(AI_MODEL_FEATURES 차례). is_known은 env가 아는 선택자인지(ai_client.is_selector_in_env).

    listed는 모델 표의 차례, disabled는 꺼진 모델 — 부르기로 한 모델이 꺼져 있으면 read_call_order의 다음 모델이 실제 모델이다.
    """
    features: list[FeatureModel] = []
    for feature in AI_MODEL_FEATURES:
        model = assigned.get(feature)
        is_missing = model is not None and not is_known(model)
        wanted = model if model is not None and not is_missing else default
        order = read_call_order([wanted], default, listed, disabled, is_known)
        effective = order[0] if order else ""
        features.append(FeatureModel(
            feature=feature, assigned=model, wanted=wanted, effective=effective, is_missing=is_missing, is_switched=effective != wanted,
        ))
    return features


async def load_assigned_models(session: AsyncSession) -> dict[str, str | None]:
    rows = await session.scalars(select(AiFeatureModel))
    return {row.feature: row.model for row in rows}


async def load_disabled_models(session: AsyncSession) -> set[str]:
    return set(await session.scalars(select(AiModelSetting.model).where(AiModelSetting.is_enabled.is_(False))))


async def load_model_states(session: AsyncSession) -> dict[str, ModelState]:
    rows = await session.scalars(select(AiModelSetting))
    return {
        row.model: ModelState(is_enabled=row.is_enabled, is_auto_off=row.is_auto_off, cause=row.state_cause, at=row.state_at, by=row.state_by)
        for row in rows
    }


async def load_display_names(session: AsyncSession) -> dict[str, str]:
    rows = await session.execute(select(AiModelSetting.model, AiModelSetting.display_name).where(AiModelSetting.display_name.is_not(None)))
    return {selector: name for selector, name in rows}


# 이름 안에 두면 줄을 끊거나 보이지 않는 글자 범주 — 제어 글자(\n · \t …), 줄 · 문단 구분자
_NAME_BREAK_CATEGORIES = frozenset({"Cc", "Zl", "Zp"})


def check_display_name_chars(name: str) -> str:
    """보일 이름의 글자 규칙(API 경계에서 422) — 빈 글은 이름 지우기라 받고, 아니면 보이는 글자가 있어야 하고(폭 없는 공백뿐 금지) 제어 글자 · 줄 구분자가 없어야 한다."""
    if name == "":
        return name
    if not has_visible_char(name):
        raise ValueError("display_name must have a visible character")
    if any(unicodedata.category(char) in _NAME_BREAK_CATEGORIES for char in name):
        raise ValueError("display_name must not contain control characters or line breaks")
    return name


def _fold_name(name: str) -> str:
    # 보이지 않는 글자(폭 없는 공백 등)를 끼워 같은 이름을 피하지 못하게 — 빈 글자 판정은 segment 한 곳
    return "".join(char for char in name if char not in INVISIBLE_CHARS).strip().casefold()


def list_default_labels(selector: str, endpoint: str, model: str) -> tuple[str, ...]:
    """이름이 없는 모델을 화면이 부르는 글 — 서버가 여럿이면 "서버 / 모델", 하나면 모델 이름(화면 formatModelLabel), 목록에 없을 때의 선택자 그대로.

    화면은 보이는 목록의 서버 수로 꼴을 고르니(켜진 모델만 받는 칩은 서버 하나로 볼 수 있다) 겹침 판정은 꼴을 다 본다.
    """
    return f"{endpoint}{LABEL_SEP}{model}", model, selector


def list_shown_models(
    entries: Sequence[ModelEntry], features: Sequence[FeatureModel], display_names: Mapping[str, str]
) -> list[NamedModel]:
    """관리 · 사람 목록에 서는 모델 — env · /models의 모델 + 기능이 부르는데 /models가 내지 않은 모델(조회 실패 등), 차례 그대로.

    목록(load_model_catalog)과 이름 겹침 판정(ensure_display_name_free)이 같은 함수를 써서 보이는 모델과 견주는 모델이 갈리지 않는다.
    AI 미설정이면 기본 모델이 빈 값이라 뺀다.
    """
    names = {entry.selector: (entry.endpoint, entry.model) for entry in entries}
    called = [selector for feature in features for selector in (feature.wanted, feature.effective)]  # 꺼져 있어도 지정된 모델은 줄이 있어야 켤 수 있다
    selectors = [selector for selector in dict.fromkeys([*names, *called]) if selector]
    return [
        NamedModel(selector, *(names[selector] if selector in names else split_selector(selector)), display_names.get(selector))
        for selector in selectors
    ]


def find_name_clash(selector: str, name: str, models: Sequence[NamedModel]) -> NameClash | None:
    """보일 이름이 다른 모델과 겹치나 — 다른 모델의 보일 이름(display_name)이나 기본 이름 · 선택자(default_label)와 같으면 그 까닭, 아니면 None.

    앞뒤 공백 · 보이지 않는 글자를 걷고 대소문자 없이 견준다. 자기 기본 이름과 같은 것은 받는다(그 모델로만 보인다).
    """
    key = _fold_name(name)
    for other in models:
        if other.selector == selector:
            continue
        if other.display_name is not None and _fold_name(other.display_name) == key:
            return "display_name"
        if key in {_fold_name(label) for label in list_default_labels(other.selector, other.endpoint, other.model)}:
            return "default_label"
    return None


async def ensure_display_name_free(session: AsyncSession, selector: str, name: str) -> None:
    """보일 이름을 저장하기 전에 — 지금 목록(list_shown_models — 화면 목록과 같은 모델)의 다른 모델과 겹치면 rule.ai_model_name_taken(409, reason · name).

    목록에서 빠진 모델의 이름은 견주지 않는다(고칠 길이 없는 이름이 새 이름을 막지 않게). DB를 먼저 읽고 세션을 닫은 뒤 /models를 묻는다 —
    부른 쪽은 같은 세션으로 다시 쓴다(새 연결을 잡는다). env 설정 오류(AI_ENDPOINTS)는 ValueError로 올린다.
    """
    names = await load_display_names(session)
    features = await load_feature_models(session)
    await session.close()
    models = list_shown_models(await list_model_entries(), features, names)
    clash = find_name_clash(selector, name, models)
    if clash is not None:
        raise_rule(409, "ai_model_name_taken", reason=clash, name=name)


async def load_feature_models(session: AsyncSession) -> list[FeatureModel]:
    """기능마다의 모델 — 모델 표 차례는 마지막으로 받은 목록(네트워크 없이)."""
    return read_feature_models(
        await load_assigned_models(session), get_default_selector(), is_selector_in_env,
        listed=[entry.selector for entry in read_known_model_entries()], disabled=await load_disabled_models(session),
    )


async def load_call_plan(session: AsyncSession, feature: str, requested: str | None = None) -> CallPlan:
    """이 기능의 호출이 부를 모델의 차례 — 사람이 고른 모델(requested) → 지정 → 기본 → 켜진 나머지. 켜진 모델이 없으면 NoModelAvailable.

    세션이 있는 곳(작업의 load · 요청)에서 풀고, 호출(세션 없음)에는 이 차례만 넘긴다. 모델 표 차례는 마지막으로 받은 목록으로 — /models를
    기다리지 않는다. env 설정이 깨졌으면(AI_ENDPOINTS JSON 오류) ValueError가 그대로 올라간다 — 호출부가 config로 다룬다.
    """
    assigned = (await load_assigned_models(session)).get(feature)
    disabled = await load_disabled_models(session)
    listed = [entry.selector for entry in read_known_model_entries()]
    order = read_call_order([requested, assigned], get_default_selector(), listed, disabled, is_selector_in_env)
    if not order:
        raise NoModelAvailable(feature)
    return CallPlan(models=order, skipped=requested if requested and order[0] != requested else "")


async def resolve_feature_model(session: AsyncSession, feature: str) -> str:
    """이 기능이 지금 부를 첫 모델(load_call_plan의 맨 앞) — 켜진 모델이 없으면 NoModelAvailable."""
    return (await load_call_plan(session, feature)).models[0]


async def has_usable_model(session: AsyncSession, feature: str) -> bool:
    """이 기능이 부를 켜진 모델이 있는가 — 없으면 화면은 AI가 꺼진 것처럼 돈다(추천은 글자 겹침만, 제안 단추 없음).

    env 설정 오류는 참으로 둔다 — 호출이 config로 실패해 관리 화면에 드러난다(조용히 꺼진 것으로 가리지 않는다).
    """
    try:
        await load_call_plan(session, feature)
    except NoModelAvailable:
        return False
    except ValueError:
        return True
    return True


async def pick_usable_model(session: AsyncSession, feature: str, requested: str | None) -> str | None:
    """저절로 묻는 읽기(추천)가 실을 모델 — 꺼졌거나 env가 모르면 None(지정 모델로). 탭에 기억한 낡은 선택을 "넘겼다"고 알리지 않게
    작업에 싣지 않는다(사람이 청한 요청은 그대로 실어 load_call_plan이 건너뛰고 답에 남긴다)."""
    if requested is None:
        return None
    try:
        is_usable = is_selector_in_env(requested) and requested not in await load_disabled_models(session)
    except ValueError:  # AI_ENDPOINTS 설정 오류
        is_usable = False
    if not is_usable:
        logger.info("requested ai model is unavailable, using the assignment", extra={"feature": feature, "model": requested})
        return None
    return requested


async def load_model_catalog(session: AsyncSession, checks: Mapping[str, ModelCheck] | None = None) -> ModelCatalog:
    """관리 화면 · 사람의 모델 고르기가 함께 쓰는 목록 — env에 등록된 모델 + 기능이 부르는데 /models가 내지 않은 모델, 켜짐 · 쓰는 기능 · 상태.

    DB를 먼저 읽고 세션을 닫은 뒤 /models를 묻고(서버마다 상한 5초) 상태는 새 세션으로 읽는다 — 네트워크 동안 연결을 잡지 않는다.
    checks는 주기 점검의 마지막 결과(app.ai_health.read_checks — 관리 화면만 싣는다). env 설정 오류(AI_ENDPOINTS)는 ValueError로 올린다.
    """
    states = await load_model_states(session)
    display_names = await load_display_names(session)
    assigned = await load_assigned_models(session)
    default = get_default_selector()
    await session.close()
    entries = await list_model_entries()
    listed = [entry.selector for entry in entries]
    disabled = {selector for selector, state in states.items() if not state.is_enabled}
    features = read_feature_models(assigned, default, is_selector_in_env, listed=listed, disabled=disabled)
    # 기능이 부르는데 /models가 내지 않은 모델(조회 실패 등)도 — 상태가 보이고 켜고 끌 수 있게
    shown = list_shown_models(entries, features, display_names)
    async with SessionLocal() as status_session:
        statuses = await load_model_statuses(status_session, [item.selector for item in shown])
    on = ModelState()
    models = []
    for item in shown:
        state = states.get(item.selector, on)
        stand_in = read_call_order([], default, listed, {*disabled, item.selector}, is_selector_in_env)
        models.append(CatalogModel(
            selector=item.selector, endpoint=item.endpoint, model=item.model, display_name=item.display_name,
            is_enabled=state.is_enabled, off_by=state.off_by, off_cause=state.cause if state.off_by == "auto" else None,
            state_at=state.at, state_by=state.by,
            used_by=[feature.feature for feature in features if feature.wanted == item.selector],
            standing_in_for=[feature.feature for feature in features if feature.is_switched and feature.effective == item.selector],
            stand_in=stand_in[0] if stand_in else "",
            status=statuses[item.selector], check=(checks or {}).get(item.selector),
        ))
    return ModelCatalog(default=default, models=models, features=features)


# --- 켜짐 · 꺼짐 ---

# 방금 꺼진 모델(메모리) — 이미 차례를 풀어 돌고 있는 호출이 다음 시도 전에 본다. 차례는 DB로 풀지만 그 뒤 꺼진 모델은 DB를 다시 읽지 않고는
# 모르니, 켜짐을 바꾼 곳이 커밋 뒤에 note_model_switch로 알린다(단일 워커). 재시작하면 비지만 그때는 도는 호출도 없다
_switched_off_now: set[str] = set()


def note_model_switch(selector: str, *, is_enabled: bool) -> None:
    """켜짐이 바뀌어 커밋됐다 — 도는 호출이 꺼진 모델의 남은 시도를 건너뛰게 알린다."""
    if is_enabled:
        _switched_off_now.discard(selector)
    else:
        _switched_off_now.add(selector)


def is_switched_off_now(selector: str) -> bool:
    """차례를 푼 뒤에 꺼진 모델인가 — call_llm이 시도마다 본다(급히 끈 모델을 도는 작업이 계속 부르지 않게)."""
    return selector in _switched_off_now


def forget_model_switches() -> None:
    """방금 꺼진 모델 기억을 비운다(시험)."""
    _switched_off_now.clear()



def decide_health_move(*, state: ModelState, fail_streak: int, ok_streak: int, fail_threshold: int, ok_threshold: int) -> HealthMove | None:
    """주기 점검의 판정 — 켜진 모델이 연속 fail_threshold번 실패하면 끄고, 자동으로 꺼진 모델이 연속 ok_threshold번 답하면 켠다.

    한 번의 실패 · 성공으로는 바꾸지 않는다(깜빡임 방지). 관리자가 끈 모델은 건드리지 않는다.
    """
    if state.is_enabled:
        return "off" if fail_streak >= max(1, fail_threshold) else None
    if state.is_auto_off:
        return "on" if ok_streak >= max(1, ok_threshold) else None
    return None


async def set_model_state(session: AsyncSession, selector: str, *, is_enabled: bool, login_id: str | None, cause: str = "") -> bool:
    """모델을 켜거나 끈다 — 켜짐 · 꺼짐을 바꾸는 한 곳. 바뀌었을 때만 기록 한 줄을 남기고 True(커밋은 부른 쪽).

    login_id가 None이면 주기 점검: 켜진 모델만 끄고(자동으로 꺼짐), 자기가 끈 모델만 켠다 — 그사이 관리자가 끄거나 켰으면 관리자 쪽이 이겨
    아무것도 하지 않는다. 관리자는 쓰는 모델도 바로 끈다(호출은 다음 모델로 넘어간다). 자동으로 꺼진 모델을 관리자가 끄면 "관리자가 끔"으로
    바뀐다(저절로 켜지지 않게) — 끈 쪽만 바뀌고 켜짐 · 꺼짐은 그대로라 기록 줄은 남기지 않는다(기록은 켜짐 · 꺼짐이 바뀔 때만).
    """
    row = await session.get(AiModelSetting, selector, with_for_update=True)
    is_auto = login_id is None
    was_enabled = row.is_enabled if row is not None else True
    was_auto_off = row is not None and not row.is_enabled and row.is_auto_off
    if is_auto:
        if (not is_enabled and not was_enabled) or (is_enabled and not was_auto_off):
            return False
    elif was_enabled == is_enabled and not was_auto_off:
        return False
    changed_at = now()
    if row is None:
        row = AiModelSetting(model=selector, is_enabled=True, updated_by=login_id or AUTO_ACTOR)
        session.add(row)
    row.is_enabled = is_enabled
    row.is_auto_off = is_auto and not is_enabled
    row.state_cause = cause or None
    row.state_at, row.state_by = changed_at, login_id
    if login_id is not None:
        row.updated_by, row.updated_at = login_id, changed_at
    if was_enabled != is_enabled:
        session.add(AiModelEvent(at=changed_at, model=selector, is_enabled=is_enabled, is_auto=is_auto, login_id=login_id, cause=cause))
    return True


async def load_model_events(session: AsyncSession, limit: int = MODEL_EVENTS_SHOWN) -> list[AiModelEvent]:
    """최근 켜짐 · 꺼짐 기록 — 새것부터."""
    return list(await session.scalars(select(AiModelEvent).order_by(AiModelEvent.at.desc(), AiModelEvent.id.desc()).limit(limit)))


async def load_model_statuses(session: AsyncSession, selectors: Sequence[str], *, is_embed: bool = False) -> dict[str, ModelStatus]:
    """선택자마다 통신 상태 — 채팅이면 임베딩 행(meaning_*)을, 임베딩이면 그 밖을 뺀다.

    사용량 표는 지우지 않아 계속 자란다 — 모델마다 묶은 값(마지막 성공 · 실패, 24시간 실패 수) 한 번과 최근 행 몇 개씩만 읽는다.
    """
    usage = AiUsageEvent
    is_embed_row = usage.feature.startswith(EMBED_FEATURE_PREFIX)
    kind = is_embed_row if is_embed else ~is_embed_row
    since = now() - STATUS_FAILED_WINDOW
    grouped = await session.execute(
        select(
            usage.model,
            func.max(case((usage.ok.is_(True), usage.occurred_at))),
            func.max(case((usage.ok.is_(False), usage.occurred_at))),
            func.count(case((and_(usage.ok.is_(False), usage.occurred_at >= since), 1))),
        )
        .where(usage.model.in_(list(selectors)), kind)
        .group_by(usage.model)
    )
    summary = {model: (last_ok, last_failed, failed) for model, last_ok, last_failed, failed in grouped}
    latest_first = (usage.occurred_at.desc(), usage.id.desc())
    statuses: dict[str, ModelStatus] = {}
    for selector in selectors:
        if selector not in summary:
            statuses[selector] = ModelStatus(last_ok_at=None, last_failed_at=None, failed_24h=0, latency_ms=None, dot="none")
            continue
        last_ok_at, last_failed_at, failed_24h = summary[selector]
        is_last_ok = await session.scalar(select(usage.ok).where(usage.model == selector, kind).order_by(*latest_first).limit(1))
        latencies = list(await session.scalars(
            select(usage.latency_ms)
            .where(usage.model == selector, kind, usage.ok.is_(True), usage.latency_ms.is_not(None))
            .order_by(*latest_first)
            .limit(STATUS_LATENCY_SAMPLES)
        ))
        statuses[selector] = ModelStatus(
            last_ok_at=last_ok_at,
            last_failed_at=last_failed_at,
            failed_24h=failed_24h,
            latency_ms=round(statistics.median(latencies)) if latencies else None,
            dot="ok" if is_last_ok else "down",
        )
    return statuses

