"""관리 운영 API — HR 동기화 실행·프리뷰·이력, 배치 작업 상태, DB 백업 목록·받기·지금 백업, 사내 AI 연결 점검(ping)·모델 켜기 끄기·일별 사용량.

엔드포인트마다 필요한 권한이 달라 라우터 단 게이트를 두지 않는다. 새 엔드포인트는 자기 권한을
의존성으로 직접 걸어야 하고, 빠뜨리면 test_admin_ops의 라우트 순회 테스트가 잡는다.
"""

import asyncio
import json
import logging
import time
from collections.abc import Collection, Iterable
from datetime import date, datetime, timedelta
from typing import Annotated

import httpx2
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints, model_validator
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.ai_client import get_default_selector, is_selector_in_env
from app.ai_health import forget_streaks, note_check, read_checks, send_ping
from app.ai_models import (
    AI_MODEL_FEATURES,
    CAUSE_CHECKED,
    DISPLAY_NAME_MAX,
    FeatureModel,
    ModelStatus,
    check_display_name_chars,
    ensure_display_name_free,
    load_disabled_models,
    load_feature_models,
    load_model_catalog,
    load_model_events,
    load_model_states,
    load_model_statuses,
    note_model_switch,
    set_model_state,
)
from app.backups import (
    PENDING_OUTCOMES,
    BackupState,
    PendingStage,
    find_backup_file,
    list_backup_files,
    read_age_seconds,
    read_backup_state,
    read_last_failure,
    read_pending_request,
    request_backup,
)
from app.clock import KST, now
from app.db import SessionLocal, get_session
from app.hr.service import SyncTooSoon, build_sync_preview, get_upstream_status, run_full_sync
from app.models import AiFeatureModel, AiModelSetting, AiUsageEvent, BatchJobRun, Employee, HrSyncRun
from app.settings import settings
from app.sop.errors import raise_rule
from app.sop.meaning import EmbedServerDown, check_embed_server, is_meaning_on
from app.sop.schemas import NO_NUL

logger = logging.getLogger(__name__)

_require_directory_sync = require_permission("directory.sync")
_require_system_view = require_permission("system.view")
_require_ai_admin = require_permission("ai.admin")
_require_backup_manage = require_permission("backup.manage")

router = APIRouter(prefix="/api/admin", tags=["admin"])

# 회차 이력 한 번에 돌려주는 기본·최대 건수 — 큰 limit은 거부하지 않고 최대로 자른다
DEFAULT_HR_RUNS_LIMIT = 20
MAX_HR_RUNS_LIMIT = 200

# 일별 사용량 조회 기간(일) 기본·최대 — 범위 밖은 422
DEFAULT_AI_USAGE_DAYS = 30
MAX_AI_USAGE_DAYS = 365


def _normalize_to_kst(value: datetime) -> datetime:
    # sqlite는 시간대 없이 KST 벽시계로, Postgres(asyncpg)는 UTC로 돌려준다 — 응답은 어느 DB든 KST 오프셋으로 맞춘다
    return value.replace(tzinfo=KST) if value.tzinfo is None else value.astimezone(KST)


KstDatetime = Annotated[datetime, AfterValidator(_normalize_to_kst)]


class HrSyncSummaryOut(BaseModel):
    """HR 전체 동기화 요약 — HrSyncSummary 필드 그대로. 변경 인원 목록(changes)은 회차 이력 전용이라 뺀다."""

    model_config = ConfigDict(from_attributes=True)

    scanned: int
    upserted: int
    deactivated: int
    deleted: int
    skipped: int
    org_mismatches: int
    truncated_levels: int
    departments_upserted: int
    aborted_reason: str | None
    created: int
    reactivated: int
    duplicates: int
    managed: int
    mass_departure: bool


class HrSyncPreviewOut(BaseModel):
    """이행 드라이런 리포트 — HrSyncPreview 필드 그대로(샘플 리스트는 서비스가 50개로 자른다)."""

    model_config = ConfigDict(from_attributes=True)

    scanned: int
    skipped: int
    would_upsert: int
    would_deactivate: int
    would_delete: int
    org_mismatches: int
    truncated_levels: int
    korean_overwrites: int
    new_login_ids: list[str]
    delete_login_ids: list[str]
    case_mismatches: list[str]


class HrSyncRunOut(BaseModel):
    """HR 동기화 회차 요약 — 바뀐 사람 목록(changes)은 수천 명일 수 있어 목록에 싣지 않는다."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    ran_at: KstDatetime
    outcome: str
    detail: str | None
    scanned: int
    created: int
    deactivated: int
    reactivated: int
    deleted: int
    skipped: int
    duplicates: int
    managed: int
    mass_departure: bool


class BatchRunOut(BaseModel):
    """배치 작업 실행 기록 — (job, outcome)별 최신 1행."""

    model_config = ConfigDict(from_attributes=True)

    job: str
    outcome: str
    ran_at: KstDatetime
    detail: str | None


class AiPingOut(BaseModel):
    """AI 연결 점검 결과 — ok는 연결 성공(응답을 받았다), reply_ok는 모델이 요청대로 {"ok": true}를 돌려줬는지."""

    ok: bool
    model: str
    latency_ms: int
    reply_ok: bool


class AiPingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model: Annotated[str, StringConstraints(min_length=1, max_length=200)] | None = None  # 없으면 기본 모델


class AiModelStatusOut(BaseModel):
    """모델 하나의 통신 상태 — 사용량 행에서 읽는다(app.ai_models.ModelStatus)."""

    model_config = ConfigDict(from_attributes=True)

    dot: str
    last_ok_at: KstDatetime | None
    last_failed_at: KstDatetime | None
    failed_24h: int
    latency_ms: int | None


class AiModelCheckOut(BaseModel):
    """주기 점검이 마지막으로 본 결과(app.ai_models.ModelCheck) — 재시작 뒤 첫 점검까지는 없다."""

    model_config = ConfigDict(from_attributes=True)

    checked_at: KstDatetime
    is_ok: bool
    latency_ms: int | None  # 사람의 호출이 방금 성공해 점검을 건너뛰었으면 null
    code: str  # 실패 코드(성공이면 빈 값)


class AiActorOut(BaseModel):
    """켜거나 끈 관리자 — 이름은 직원 명부에서(없으면 빈 값, 화면은 로그인 ID를 보인다)."""

    login_id: str
    name: str
    korean_name: str


class AiModelOut(BaseModel):
    """채팅 모델 하나 — 선택자 · 표시 이름 · 켜짐(끈 쪽 · 까닭) · 쓰는 기능 · 상태. 서버 주소 · 토큰은 싣지 않는다."""

    selector: str
    endpoint: str
    model: str
    display_name: str | None  # 관리자가 준 보일 이름 — 없으면 화면은 "서버 / 모델"(화면에만, 선택자는 그대로)
    is_enabled: bool
    off_by: str | None  # 꺼져 있으면 끈 쪽 — admin(관리자, 저절로 켜지지 않는다) · auto(주기 점검, 다시 답하면 켜진다)
    off_cause: str | None  # 자동으로 꺼진 까닭(timeout · server_error · connection · client_error)
    state_at: KstDatetime | None  # 켜짐 · 꺼짐이 마지막으로 바뀐 때
    state_by: AiActorOut | None  # 바꾼 관리자(자동이면 null)
    used_by: list[str]  # 이 모델을 부르기로 한 기능(지정 · 기본) — 꺼져 있어도 남는다
    standing_in_for: list[str]  # 다른 모델이 꺼져 지금 이 모델이 대신 답하는 기능
    stand_in: str  # 이 모델을 끄면 대신 답할 모델(없으면 빈 값 — 끄면 AI가 멈춘다)
    status: AiModelStatusOut
    check: AiModelCheckOut | None


class AiFeatureOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    feature: str
    assigned: str | None
    wanted: str  # 부르기로 한 모델(지정, 없거나 env에서 빠졌으면 기본)
    effective: str  # 지금 실제로 부르는 모델 — wanted가 꺼져 있으면 차례의 다음 켜진 모델, 켜진 모델이 없으면 빈 값
    is_missing: bool
    is_switched: bool  # wanted가 꺼져 있어 effective가 대신 답한다(지정은 그대로)


class AiModelEventOut(BaseModel):
    """켜짐 · 꺼짐이 바뀐 기록 한 줄."""

    at: KstDatetime
    model: str
    is_enabled: bool
    is_auto: bool  # 주기 점검이 바꿨다(거짓이면 관리자)
    by: AiActorOut | None
    cause: str  # 실패 코드 · recovered(다시 답함) · checked(관리자가 점검해 켬) · 빈 값(관리자가 직접)


class AiHealthOut(BaseModel):
    """주기 점검 설정(env) — is_running이 거짓이면 점검이 돌지 않는다(AI 꺼짐 · 간격 0)."""

    is_running: bool
    interval_seconds: int
    fail_threshold: int
    ok_threshold: int


class EmbedStatusOut(BaseModel):
    model: str
    status: AiModelStatusOut


class AiModelsOut(BaseModel):
    enabled: bool  # AI_ENABLED — 꺼져 있어도 목록은 보인다(켜기 전에 정해 둘 수 있게)
    default: str  # env 기본 모델 선택자
    models: list[AiModelOut]
    features: list[AiFeatureOut]
    embed: EmbedStatusOut | None  # 임베딩이 꺼져 있으면 null
    health: AiHealthOut
    events: list[AiModelEventOut]  # 최근 켜짐 · 꺼짐 기록(새것부터)


# 앞뒤 공백을 걷은 뒤 길이를 잰다 — 빈 글은 이름 없음(NULL)으로 받는다. 보이는 글자 · 제어 글자 규칙은 ai_models 한 곳
AiModelDisplayName = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=DISPLAY_NAME_MAX), NO_NUL, AfterValidator(check_display_name_chars)
]


class AiModelUpdateIn(BaseModel):
    """켜짐 · 보일 이름 — 둘 중 보낸 것만 바꾼다. display_name이 null이거나 빈 글이면 이름을 지운다(행은 남는다)."""

    model_config = ConfigDict(extra="forbid")

    is_enabled: bool | None = None
    display_name: AiModelDisplayName | None = None

    @model_validator(mode="after")
    def check_something_to_change(self) -> "AiModelUpdateIn":
        if self.is_enabled is None and "display_name" not in self.model_fields_set:
            raise ValueError("is_enabled or display_name is required")
        return self


class AiModelCheckIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model: Annotated[str, StringConstraints(min_length=1, max_length=200)]


class AiFeatureModelIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model: Annotated[str, StringConstraints(min_length=1, max_length=200)] | None  # null이면 기본 모델로


class AiFeatureModelsOut(BaseModel):
    features: list[AiFeatureOut]
    reply_ok: bool  # 지정 전 ping에 모델이 {"ok": true}로 답했는지 — 거짓이면 화면이 경고만(연결은 됐다)


class EmbedPingOut(BaseModel):
    """임베딩 서버 연결 점검 결과 — 답한 모델 이름과 걸린 시간."""

    model: str
    latency_ms: int


class AiUsageDayOut(BaseModel):
    """KST 하루치 AI 호출 집계 — failed는 ok=False 호출 수, 토큰이 없던 호출은 0으로 합산."""

    date: date
    calls: int
    failed: int
    prompt_tokens: int
    completion_tokens: int


def _build_hr_source_error(exc: httpx2.HTTPError) -> HTTPException:
    """상류 HR 호출 실패 -> 502. 문구는 상태 코드나 예외 클래스명만 — 예외 메시지에는 웹훅 주소가 들어 있다."""
    logger.exception("HR source request failed")  # 원문은 서버 로그에만
    status = get_upstream_status(exc)
    return HTTPException(
        status_code=502, detail=f"HR source error: {type(exc).__name__ if status is None else status}"
    )


async def _require_hr_sync(login_id: str = Depends(_require_directory_sync)) -> str:
    """directory.sync 보유자에게만, HR이 설정돼 있을 때 hr-sync 계열을 연다.

    권한 판정이 설정 판정보다 먼저 돈다(의존성 순서) — 권한 없는 사람은 설정 상태를 알 수 없다.
    """
    if not settings.hr_enabled:
        raise HTTPException(status_code=503, detail="HR sync is not configured")
    return login_id


@router.post("/hr-sync", response_model=HrSyncSummaryOut, dependencies=[Depends(_require_hr_sync)])
async def run_hr_sync(session: AsyncSession = Depends(get_session)) -> HrSyncSummaryOut:
    # 중단(aborted_reason)은 오류가 아니라 요약으로 돌려준다. 상류 HR 오류는 서비스가 실패 기록을 남긴 뒤 올라오고 502가 된다.
    try:
        summary = await run_full_sync(session)
    except SyncTooSoon as exc:
        raise HTTPException(status_code=409, detail="sync ran too recently") from exc
    except httpx2.HTTPError as exc:
        raise _build_hr_source_error(exc) from exc
    return HrSyncSummaryOut.model_validate(summary)


@router.get("/hr-sync/preview", response_model=HrSyncPreviewOut, dependencies=[Depends(_require_hr_sync)])
async def get_hr_sync_preview(session: AsyncSession = Depends(get_session)) -> HrSyncPreviewOut:
    """DB 무변경 드라이런 — 5분 가드를 쓰지 않고, 실패해도 기록을 남기지 않는다."""
    try:
        preview = await build_sync_preview(session)
    except httpx2.HTTPError as exc:
        raise _build_hr_source_error(exc) from exc
    return HrSyncPreviewOut.model_validate(preview)


@router.get("/hr-sync/runs", response_model=list[HrSyncRunOut], dependencies=[Depends(_require_hr_sync)])
async def list_hr_sync_runs(
    limit: int = Query(DEFAULT_HR_RUNS_LIMIT, ge=1),
    session: AsyncSession = Depends(get_session),
) -> list[HrSyncRun]:
    # 시각이 같은 회차가 있어도 순서가 흔들리지 않게 autoincrement id로 최신순을 정한다
    rows = await session.scalars(
        select(HrSyncRun).order_by(HrSyncRun.id.desc()).limit(min(limit, MAX_HR_RUNS_LIMIT))
    )
    return list(rows)


@router.get("/batch-runs", response_model=list[BatchRunOut], dependencies=[Depends(_require_system_view)])
async def list_batch_runs(session: AsyncSession = Depends(get_session)) -> list[BatchJobRun]:
    # 지금 백업 요청 · 뜨는 중 줄은 실행 결과가 아니다 — DB backups 상자가 따로 읽는다
    rows = await session.scalars(
        select(BatchJobRun)
        .where(BatchJobRun.outcome.notin_(PENDING_OUTCOMES))
        .order_by(BatchJobRun.job, BatchJobRun.outcome)
    )
    return list(rows)


class BackupFileOut(BaseModel):
    """덤프 파일 하나 — 이름 꼴은 backups.BACKUP_NAME_RE."""

    model_config = ConfigDict(from_attributes=True)

    name: str
    size: int
    modified_at: KstDatetime


class BackupPendingOut(BaseModel):
    """지금 백업 요청 — waiting: 사이드카가 집기 전, running: 뜨는 중. age_seconds는 서버 시계로 잰 요청 뒤 초."""

    stage: PendingStage
    since: KstDatetime
    age_seconds: int


class BackupFailedOut(BaseModel):
    at: KstDatetime
    detail: str | None


class BackupListOut(BaseModel):
    """DB backups 상자 — state가 ready일 때만 Back up now를 받는다. failed: 가장 최근 결과가 실패일 때만."""

    state: BackupState
    files: list[BackupFileOut]
    pending: BackupPendingOut | None
    failed: BackupFailedOut | None


class BackupRunOut(BaseModel):
    requested_at: KstDatetime


@router.get("/backups", response_model=BackupListOut, dependencies=[Depends(_require_backup_manage)])
async def list_backups(session: AsyncSession = Depends(get_session)) -> BackupListOut:
    folder = settings.app_backup_dir
    state = await asyncio.to_thread(read_backup_state, folder, time.time())
    files = await asyncio.to_thread(list_backup_files, folder)
    pending = await read_pending_request(session)
    failure = await read_last_failure(session)
    return BackupListOut(
        state=state,
        files=[BackupFileOut.model_validate(item) for item in files],
        pending=None
        if pending is None
        else BackupPendingOut(stage=pending.stage, since=pending.since, age_seconds=read_age_seconds(pending.since, now())),
        failed=None if failure is None else BackupFailedOut(at=failure.at, detail=failure.detail),
    )


@router.post(
    "/backups/run", status_code=202, response_model=BackupRunOut,
)
async def run_backup_now(
    login_id: str = Depends(_require_backup_manage), session: AsyncSession = Depends(get_session)
) -> BackupRunOut:
    # 사이드카가 없거나 멈췄으면 아무도 집지 않을 줄을 쌓지 않는다 — 화면은 같은 state로 단추를 이미 끈다
    state = await asyncio.to_thread(read_backup_state, settings.app_backup_dir, time.time())
    if state != "ready":
        raise HTTPException(status_code=409, detail="backup_unavailable")
    return BackupRunOut(requested_at=await request_backup(session, login_id))


@router.get("/backups/{name}", dependencies=[Depends(_require_backup_manage)])
async def download_backup(name: str) -> FileResponse:
    path = await asyncio.to_thread(find_backup_file, settings.app_backup_dir, name)
    if path is None:
        raise HTTPException(status_code=404, detail="unknown backup file")
    return FileResponse(path, filename=name, media_type="application/octet-stream")


def _build_ai_error(exc: Exception) -> HTTPException:
    """상류 AI 호출 실패 -> 502. 문구는 HTTP 상태 코드나 예외 클래스명만 — 예외 메시지에는 AI 주소가 들어 있다."""
    logger.exception("AI endpoint request failed")  # 원문은 서버 로그에만 (토큰은 헤더에만 있어 메시지에 없다)
    status = get_upstream_status(exc)
    return HTTPException(
        status_code=502, detail=f"AI endpoint error: {type(exc).__name__ if status is None else status}"
    )


def _is_ping_reply_ok(content: str) -> bool:
    """답이 JSON 객체이고 ok가 정확히 true인가 — 문자열 "true"나 1은 아니다."""
    try:
        parsed = json.loads(content)
    except ValueError:
        return False
    return isinstance(parsed, dict) and parsed.get("ok") is True


def _sum_usage_by_kst_day(
    rows: Iterable[tuple[datetime, bool, int | None, int | None]],
) -> list[AiUsageDayOut]:
    """(시각, ok, 프롬프트 토큰, 응답 토큰) 행을 KST 날짜별로 합산해 날짜 오름차순으로 돌려준다.

    날짜 묶기는 DB의 date()가 아니라 여기서 한다 — sqlite는 KST 벽시계로, Postgres는 UTC로 돌려줘 SQL로는 갈라진다.
    """
    totals: dict[date, list[int]] = {}
    for occurred_at, ok, prompt_tokens, completion_tokens in rows:
        day = totals.setdefault(_normalize_to_kst(occurred_at).date(), [0, 0, 0, 0])
        day[0] += 1
        day[1] += 0 if ok else 1
        day[2] += prompt_tokens or 0
        day[3] += completion_tokens or 0
    return [
        AiUsageDayOut(date=day, calls=calls, failed=failed, prompt_tokens=prompt, completion_tokens=completion)
        for day, (calls, failed, prompt, completion) in sorted(totals.items())
    ]


async def _require_ai_enabled(login_id: str = Depends(_require_ai_admin)) -> str:
    """ai.admin 보유자에게만, AI가 켜져 있을 때 ping을 연다 — 권한 판정이 먼저라 권한 없는 사람은 설정 상태를 알 수 없다."""
    if not settings.ai_enabled:
        raise HTTPException(status_code=503, detail="AI is disabled")
    return login_id


async def _send_ping(login_id: str, model: str | None) -> tuple[str, int]:
    """관리자가 누른 연결 테스트 — 고정 문구 한 번, (답 글, 걸린 ms). 사용량 한 행이 남는다(app.ai_health.send_ping). 실패는 예외 그대로."""
    return await send_ping(model, login_id=login_id)


@router.post("/ai/ping", response_model=AiPingOut)
async def ping_ai(
    body: AiPingIn | None = None,
    login_id: str = Depends(_require_ai_enabled),
    session: AsyncSession = Depends(get_session),
) -> AiPingOut:
    """사내 AI에 고정 문구 한 번을 보내 연결을 점검한다(본문의 model, 없으면 기본 모델) — 성공·실패 모두 사용량 행이 남는다."""
    # 권한 판정이 이 요청 세션으로 연결을 잡았다 — 느린 AI 호출 동안 풀 연결을 붙들지 않게 먼저 돌려준다(이후 DB는 쓰지 않는다)
    await session.close()
    try:
        requested = body.model if body is not None else None
        if requested and not is_selector_in_env(requested):
            raise_rule(422, "ai_model_unavailable")  # 끈 모델은 점검할 수 있다(켜기 전에 본다) — env가 모르는 것만 거절
        # 기본 모델은 호출이 푼다 — 설정이 깨졌어도 실패 행이 남는다(call_ai_recorded)
        content, latency_ms = await _send_ping(login_id, requested)
        model = requested or get_default_selector()
    except (HTTPException, SQLAlchemyError):
        raise  # 거절은 그대로, 사용량 저장 실패는 AI 오류가 아니다 — 502로 둔갑시키지 않고 500으로 드러낸다
    except Exception as exc:  # noqa: BLE001 -- HTTP·설정·응답 형식 오류 모두 "AI 연결 문제"로 502 변환
        raise _build_ai_error(exc) from exc
    return AiPingOut(ok=True, model=model, latency_ms=latency_ms, reply_ok=_is_ping_reply_ok(content))


def _build_status_out(status: ModelStatus) -> AiModelStatusOut:
    return AiModelStatusOut.model_validate(status)


async def _load_actors(session: AsyncSession, login_ids: Collection[str]) -> dict[str, AiActorOut]:
    if not login_ids:
        return {}
    rows = await session.execute(select(Employee.login_id, Employee.name, Employee.korean_name).where(Employee.login_id.in_(list(login_ids))))
    names = {login_id: (name, korean_name) for login_id, name, korean_name in rows}
    return {
        login_id: AiActorOut(login_id=login_id, name=names.get(login_id, ("", ""))[0] or "", korean_name=names.get(login_id, ("", ""))[1] or "")
        for login_id in login_ids
    }


async def _build_models_out(session: AsyncSession) -> AiModelsOut:
    """모델 목록 · 기능 · 임베딩 상태 · 주기 점검 · 켜짐 기록 — 목록은 ai_models.load_model_catalog 한 곳(사람의 모델 고르기와 같다)."""
    try:
        catalog = await load_model_catalog(session, read_checks())
    except ValueError as exc:  # AI_ENDPOINTS 설정 오류 — 문구는 클래스 이름만
        raise _build_ai_error(exc) from exc
    embed_model = settings.embed_model if settings.embed_enabled and settings.embed_model else None
    embed_status = None
    async with SessionLocal() as extra_session:  # 목록이 요청 세션을 닫았다(네트워크 동안 연결을 잡지 않게) — 나머지는 새 연결로
        if embed_model:
            embed_status = (await load_model_statuses(extra_session, [embed_model], is_embed=True))[embed_model]
        events = await load_model_events(extra_session)
        actors = await _load_actors(
            extra_session, {login_id for login_id in [*(item.state_by for item in catalog.models), *(event.login_id for event in events)] if login_id}
        )
    return AiModelsOut(
        enabled=settings.ai_enabled, default=catalog.default,
        models=[
            AiModelOut(
                selector=item.selector, endpoint=item.endpoint, model=item.model, display_name=item.display_name, is_enabled=item.is_enabled,
                off_by=item.off_by, off_cause=item.off_cause, state_at=item.state_at, state_by=actors.get(item.state_by or ""),
                used_by=item.used_by, standing_in_for=item.standing_in_for, stand_in=item.stand_in,
                status=_build_status_out(item.status), check=AiModelCheckOut.model_validate(item.check) if item.check is not None else None,
            )
            for item in catalog.models
        ],
        features=[AiFeatureOut.model_validate(feature) for feature in catalog.features],
        embed=EmbedStatusOut(model=embed_model, status=_build_status_out(embed_status)) if embed_model and embed_status else None,
        health=AiHealthOut(
            is_running=settings.ai_enabled and settings.ai_health_interval_seconds > 0,
            interval_seconds=settings.ai_health_interval_seconds, fail_threshold=settings.ai_health_fail_threshold,
            ok_threshold=settings.ai_health_ok_threshold,
        ),
        events=[
            AiModelEventOut(
                at=event.at, model=event.model, is_enabled=event.is_enabled, is_auto=event.is_auto, by=actors.get(event.login_id or ""), cause=event.cause,
            )
            for event in events
        ],
    )


@router.get("/ai/models", response_model=AiModelsOut, dependencies=[Depends(_require_ai_admin)])
async def list_ai_models(session: AsyncSession = Depends(get_session)) -> AiModelsOut:
    """env에 등록된 채팅 모델 · 켜짐 · 기능별 모델 · 통신 상태(사용량 행). 주소 · 토큰은 싣지 않는다."""
    return await _build_models_out(session)


@router.put("/ai/models/{selector:path}", response_model=AiModelsOut)
async def update_ai_model(
    selector: str, body: AiModelUpdateIn, login_id: str = Depends(_require_ai_admin), session: AsyncSession = Depends(get_session)
) -> AiModelsOut:
    """모델 켜기 · 끄기와 보일 이름 — 보낸 것만 바꾼다. 쓰는 모델도 바로 끈다 — 그 기능은 차례의 다음 모델이 답하고 지정은 그대로 남는다.

    관리자가 끈 모델은 주기 점검이 켜지 않는다(다시 켤 때까지 꺼져 있다). 자동으로 꺼진 모델을 켜면 점검 없이 바로 켜진다. 판정 · 기록은
    ai_models.set_model_state 한 곳(바뀔 때만 기록 한 줄).
    이름은 화면에만 보인다 — 다른 모델의 이름 · 기본 이름과 겹치면 rule.ai_model_name_taken(판정 ai_models.find_name_clash). 이름만 바꾸는 저장은 켜짐을 건드리지 않는다.
    """
    is_naming = "display_name" in body.model_fields_set
    name = body.display_name or None  # 빈 글 = 이름 없음
    try:
        if not is_selector_in_env(selector):
            raise_rule(422, "ai_model_unavailable")
        if is_naming and name is not None:
            await ensure_display_name_free(session, selector, name)
    except ValueError as exc:
        raise _build_ai_error(exc) from exc
    is_switched = body.is_enabled is not None and await set_model_state(session, selector, is_enabled=body.is_enabled, login_id=login_id)
    if is_naming:
        row = await session.get(AiModelSetting, selector)
        if row is None:
            row = AiModelSetting(model=selector, is_enabled=True, updated_by=login_id)  # 이름만 담는 행도 켜짐으로 시작한다
            session.add(row)
        row.display_name = name  # 지워도 행은 남긴다 — 켜짐이 함께 들어 있을 수 있다
        row.updated_by, row.updated_at = login_id, now()
    await session.commit()
    if is_switched and body.is_enabled is not None:
        forget_streaks(selector)  # 방금 켠 모델이 옛 실패 수로 곧바로 다시 꺼지지 않게 처음부터 센다
        note_model_switch(selector, is_enabled=body.is_enabled)  # 도는 호출도 꺼진 모델의 남은 시도를 건너뛴다
    return await _build_models_out(session)


@router.post("/ai/model-check", response_model=AiModelsOut)
async def check_ai_model(
    body: AiModelCheckIn, login_id: str = Depends(_require_ai_enabled), session: AsyncSession = Depends(get_session)
) -> AiModelsOut:
    """지금 점검 — 자동으로 꺼진 모델을 다음 주기까지 기다리지 않고 바로 불러 보고, 답하면 그 자리에서 켠다(기록의 까닭 checked).

    답하지 않으면 rule.ai_model_unreachable(422)이고 그대로 꺼져 있다. 켜져 있거나 관리자가 끈 모델은 켜짐을 바꾸지 않는다(결과만 적는다).
    """
    try:
        is_known = is_selector_in_env(body.model)
    except ValueError as exc:
        raise _build_ai_error(exc) from exc
    if not is_known:
        raise_rule(422, "ai_model_unavailable")
    await session.close()  # ping 동안 연결을 잡지 않는다
    try:
        _, latency_ms = await _send_ping(login_id, body.model)
    except SQLAlchemyError:
        raise
    except Exception as exc:  # noqa: BLE001 -- 어떤 실패든 "답하지 않는다" — 문구에 주소를 싣지 않는다
        logger.warning("AI model check failed: error=%s", type(exc).__name__)
        raise_rule(422, "ai_model_unreachable")
    note_check(body.model, is_ok=True, latency_ms=latency_ms)
    async with SessionLocal() as write_session:
        state = (await load_model_states(write_session)).get(body.model)
        # 쓰기 직전에 다시 읽는다 — ping을 기다리는 동안 다른 관리자가 껐으면(관리자가 끔) 켜지 않는다
        if state is not None and state.off_by == "auto":
            if await set_model_state(write_session, body.model, is_enabled=True, login_id=login_id, cause=CAUSE_CHECKED):
                await write_session.commit()
                forget_streaks(body.model)
                note_model_switch(body.model, is_enabled=True)
        return await _build_models_out(write_session)


@router.put("/ai/features/{feature}", response_model=AiFeatureModelsOut)
async def set_ai_feature_model(
    feature: str, body: AiFeatureModelIn, login_id: str = Depends(_require_ai_admin), session: AsyncSession = Depends(get_session)
) -> AiFeatureModelsOut:
    """기능 하나의 모델 — 저장 전에 그 모델로 ping 한 번, 연결이 안 되면 저장하지 않는다(rule.ai_model_unreachable). 꺼진 모델은 지정할 수 없다
    (rule.ai_model_unavailable). null은 기본 모델로 — 기본 모델이 꺼져 있어도 받는다(차례의 다음 모델이 답한다)."""
    if feature not in AI_MODEL_FEATURES:
        raise HTTPException(status_code=404, detail="unknown AI feature")
    reply_ok = True
    if body.model is not None:
        if not settings.ai_enabled:
            raise HTTPException(status_code=503, detail="AI is disabled")
        try:
            is_known = is_selector_in_env(body.model)
        except ValueError as exc:
            raise _build_ai_error(exc) from exc
        if not is_known or body.model in await load_disabled_models(session):
            raise_rule(422, "ai_model_unavailable")
        await session.close()  # ping 동안 연결을 잡지 않는다
        try:
            content, _ = await _send_ping(login_id, body.model)
        except SQLAlchemyError:
            raise
        except Exception as exc:  # noqa: BLE001 -- 어떤 실패든 "연결이 안 된다" — 문구에 주소를 싣지 않는다
            logger.warning("AI feature model ping failed: feature=%s error=%s", feature, type(exc).__name__)
            raise_rule(422, "ai_model_unreachable")
        reply_ok = _is_ping_reply_ok(content)
    async with SessionLocal() as write_session:
        # 저장 직전에 다시 — ping을 기다리는 동안 다른 관리자가 그 모델을 끌 수 있다(꺼진 모델을 새로 지정하지는 않는다)
        if body.model is not None and body.model in await load_disabled_models(write_session):
            raise_rule(422, "ai_model_unavailable")
        row = await write_session.get(AiFeatureModel, feature)
        if body.model is None:
            if row is not None:
                await write_session.delete(row)
        elif row is None:
            write_session.add(AiFeatureModel(feature=feature, model=body.model, updated_by=login_id))
        else:
            row.model, row.updated_by, row.updated_at = body.model, login_id, now()
        await write_session.commit()
        features: list[FeatureModel] = await load_feature_models(write_session)
    return AiFeatureModelsOut(features=[AiFeatureOut.model_validate(item) for item in features], reply_ok=reply_ok)


@router.post("/ai/embed-ping", response_model=EmbedPingOut)
async def ping_embed(
    login_id: str = Depends(_require_ai_admin), session: AsyncSession = Depends(get_session)
) -> EmbedPingOut:
    """임베딩 서버(뜻으로 찾기)에 고정 문구 한 번을 보내 연결을 점검한다 — 답하면 꺼져 있던 뜻으로 찾기가 바로 다시 켜진다."""
    if not is_meaning_on():
        raise HTTPException(status_code=503, detail="Embedding is disabled")
    await session.close()  # 호출 동안 연결을 돌려준다(ping_ai와 같은 까닭)
    started = time.perf_counter()
    try:
        await check_embed_server(login_id)
    except EmbedServerDown as exc:
        cause = exc.__cause__
        status = get_upstream_status(cause) if isinstance(cause, Exception) else None
        raise HTTPException(
            status_code=502, detail=f"Embedding endpoint error: {type(cause).__name__ if status is None else status}"
        ) from exc
    return EmbedPingOut(model=settings.embed_model, latency_ms=round((time.perf_counter() - started) * 1000))


@router.get("/ai/usage", response_model=list[AiUsageDayOut], dependencies=[Depends(_require_ai_admin)])
async def list_ai_usage(
    days: int = Query(DEFAULT_AI_USAGE_DAYS, ge=1, le=MAX_AI_USAGE_DAYS),
    session: AsyncSession = Depends(get_session),
) -> list[AiUsageDayOut]:
    """오늘을 포함한 최근 days개 KST 날짜별 호출 집계(오름차순). 호출이 없던 날은 줄이 없다."""
    # 첫 날을 KST 자정부터 잡아 맨 앞 날짜가 부분 집계로 어긋나지 않게 한다
    since = datetime.combine(now().date() - timedelta(days=days - 1), datetime.min.time(), tzinfo=KST)
    rows = await session.execute(
        select(
            AiUsageEvent.occurred_at, AiUsageEvent.ok, AiUsageEvent.prompt_tokens, AiUsageEvent.completion_tokens
        ).where(AiUsageEvent.occurred_at >= since)
    )
    return _sum_usage_by_kst_day(rows.all())
