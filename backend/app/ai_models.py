"""AI 모델 고르기 — 기능마다 쓸 채팅 모델의 판정 한 곳(G15). 목록은 env(AI_ENDPOINTS)에만, 켜짐 · 지정은 DB에(0027).

쓸 모델: 사람이 고른 모델(켜져 있고 env가 아는 것만) → 관리자 지정(env에서 빠졌으면 무시) → env 기본 모델.
실패해도 다른 모델로 넘기지 않는다(사용자 결정 2026-12-14) — 넘기는 것은 사람이 다시 하기에서 고를 때만.
"""

import logging
import statistics
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai_client import get_default_selector, is_selector_in_env, list_model_entries, split_selector
from app.clock import now
from app.db import SessionLocal
from app.models import AI_MODEL_FEATURES, AiFeatureModel, AiModelSetting, AiUsageEvent
from app.sop.errors import raise_rule

STATUS_FAILED_WINDOW = timedelta(hours=24)  # 상태의 "최근 실패 수" 범위
STATUS_LATENCY_SAMPLES = 10  # 응답 시간 = 최근 성공 몇 건의 중간값
logger = logging.getLogger(__name__)

EMBED_FEATURE_PREFIX = "meaning_"  # 임베딩 사용량 행의 기능 이름 앞머리(app.sop.meaning) — 채팅 상태와 섞지 않는다

StatusDot = Literal["ok", "down", "none"]


class ModelUnavailable(Exception):
    """고른 모델이 꺼져 있거나 env가 모른다 — API는 rule.ai_model_unavailable, 작업은 config 실패로 바꾼다."""


@dataclass(frozen=True)
class FeatureModel:
    """기능 하나의 모델 — assigned는 관리자 지정(없으면 None), effective는 지금 실제로 부르는 모델."""

    feature: str
    assigned: str | None
    effective: str
    is_missing: bool  # 지정했는데 env에서 빠졌다 — effective는 기본 모델


@dataclass(frozen=True)
class ModelStatus:
    """모델 하나의 통신 상태 — 사용량 행에서 읽는다(주기 점검은 하지 않는다)."""

    last_ok_at: datetime | None
    last_failed_at: datetime | None
    failed_24h: int
    latency_ms: int | None
    dot: StatusDot  # 마지막 호출이 성공 ok · 실패 down · 기록 없음 none


@dataclass(frozen=True)
class CatalogModel:
    """목록의 모델 하나 — 이름만, 주소 · 토큰은 없다."""

    selector: str
    endpoint: str
    model: str
    is_enabled: bool
    used_by: list[str]  # 지금 이 모델을 부르는 기능
    status: ModelStatus


@dataclass(frozen=True)
class ModelCatalog:
    default: str  # env 기본 모델 선택자(AI 미설정이면 빈 값)
    models: list[CatalogModel]
    features: list[FeatureModel]


def read_feature_models(
    assigned: Mapping[str, str | None], default: str, is_known: Callable[[str], bool]
) -> list[FeatureModel]:
    """기능마다 지정 · 실제 모델(AI_MODEL_FEATURES 차례). is_known은 env가 아는 선택자인지(ai_client.is_selector_in_env)."""
    features: list[FeatureModel] = []
    for feature in AI_MODEL_FEATURES:
        model = assigned.get(feature)
        is_missing = model is not None and not is_known(model)
        effective = model if model is not None and not is_missing else default
        features.append(FeatureModel(feature=feature, assigned=model, effective=effective, is_missing=is_missing))
    return features


def find_models_in_use(features: Sequence[FeatureModel]) -> set[str]:
    """지금 어느 기능이든 부르는 모델 — 끌 수 없다(지정 없는 기능의 기본 모델 포함)."""
    return {feature.effective for feature in features}


async def load_assigned_models(session: AsyncSession) -> dict[str, str | None]:
    rows = await session.scalars(select(AiFeatureModel))
    return {row.feature: row.model for row in rows}


async def load_disabled_models(session: AsyncSession) -> set[str]:
    return set(await session.scalars(select(AiModelSetting.model).where(AiModelSetting.is_enabled.is_(False))))


async def load_feature_models(session: AsyncSession) -> list[FeatureModel]:
    return read_feature_models(await load_assigned_models(session), get_default_selector(), is_selector_in_env)


async def resolve_feature_model(session: AsyncSession, feature: str, requested: str | None) -> str:
    """이 기능이 지금 부를 모델 선택자. requested(사람이 고른 것)가 꺼져 있거나 env가 모르면 ModelUnavailable.

    env 설정이 깨졌으면(AI_ENDPOINTS JSON 오류) ValueError가 그대로 올라간다 — 호출부가 config로 다룬다.
    """
    if requested:
        if not is_selector_in_env(requested) or requested in await load_disabled_models(session):
            raise ModelUnavailable(requested)
        return requested
    # 지정 → 기본의 판정은 read_feature_models 하나 — 관리 화면이 보이는 "실제 모델"과 호출이 부르는 모델이 갈리지 않게
    effective = {item.feature: item.effective for item in await load_feature_models(session)}
    return effective.get(feature) or get_default_selector()


async def ensure_requested_model(session: AsyncSession, feature: str, requested: str | None) -> None:
    """사람이 고른 모델을 요청에서 받을 때 — 꺼졌거나 env가 모르면 rule.ai_model_unavailable(422). 작업이 돌 때 load가 다시 판정한다."""
    if requested is None:
        return
    try:
        await resolve_feature_model(session, feature, requested)
    except (ModelUnavailable, ValueError):  # ValueError: AI_ENDPOINTS 설정 오류 — 그 모델은 지금 쓸 수 없다
        raise_rule(422, "ai_model_unavailable")


async def pick_usable_model(session: AsyncSession, feature: str, requested: str | None) -> str | None:
    """저절로 묻는 읽기(추천)가 실을 모델 — 꺼졌거나 env가 모르면 None(지정 모델로). 탭에 기억한 낡은 선택이 글자 후보까지 막지 않게(저절로 묻는 읽기만 — 사람이 청한 요청은 ensure_requested_model이 거절한다)."""
    if requested is None:
        return None
    try:
        await resolve_feature_model(session, feature, requested)
    except (ModelUnavailable, ValueError):
        logger.info("requested ai model is unavailable, using the assignment", extra={"feature": feature, "model": requested})
        return None
    return requested


async def load_model_catalog(session: AsyncSession) -> ModelCatalog:
    """관리 화면 · 사람의 모델 고르기가 함께 쓰는 목록 — env에 등록된 모델 + 기능이 부르는데 /models가 내지 않은 모델, 켜짐 · 쓰는 기능 · 상태.

    DB를 먼저 읽고 세션을 닫은 뒤 /models를 묻고(서버마다 상한 5초) 상태는 새 세션으로 읽는다 — 네트워크 동안 연결을 잡지 않는다.
    env 설정 오류(AI_ENDPOINTS)는 ValueError로 올린다.
    """
    disabled = await load_disabled_models(session)
    features = await load_feature_models(session)
    default = get_default_selector()
    await session.close()
    entries = await list_model_entries()
    names = {entry.selector: (entry.endpoint, entry.model) for entry in entries}
    # 기능이 부르는데 /models가 내지 않은 모델(조회 실패 등)도 — 끄기 거절 · 상태가 보이게. AI 미설정이면 기본 모델이 빈 값이라 뺀다
    selectors = [selector for selector in dict.fromkeys([*names, *(feature.effective for feature in features)]) if selector]
    async with SessionLocal() as status_session:
        statuses = await load_model_statuses(status_session, selectors)
    models = [
        CatalogModel(
            selector=selector, endpoint=names[selector][0] if selector in names else split_selector(selector)[0],
            model=names[selector][1] if selector in names else split_selector(selector)[1], is_enabled=selector not in disabled,
            used_by=[feature.feature for feature in features if feature.effective == selector], status=statuses[selector],
        )
        for selector in selectors
    ]
    return ModelCatalog(default=default, models=models, features=features)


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

