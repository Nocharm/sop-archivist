# AI 모델 고르기 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자가 env에 등록된 채팅 모델을 켜고 끄며 기능마다 모델을 정하고, 사용자는 보내기 전이나 실패 뒤에 모델을 고르며, 모델마다 통신 상태를 본다.

**Architecture:** 모델 판정은 새 모듈 `backend/app/ai_models.py` 한 곳(G15) — 카탈로그(env 목록 + 켜짐 행) · `resolve_feature_model` · 상태 읽기. `llm.call_llm`이 `model`을 받아 그 선택자로 부르고, 작업은 `ai_jobs.payload.model`로 사용자 선택을 실행기까지 나른다. 화면은 서버가 낸 목록 · 상태 · `retryable`을 그린다.

**Tech Stack:** FastAPI · SQLAlchemy async · Alembic · Pydantic / Next.js 16 · React 19 · vitest · Playwright 스모크.

**Spec:** `docs/superpowers/specs/2026-12-14-ai-model-routing-design.md`

## Global Constraints

- 서버 주소 · 토큰은 env(`AI_ENDPOINTS` 또는 단일 `AI_*`)에만. 응답 · 로그 · DB에 주소 · 토큰을 싣지 않는다. 새 env 없음, 새 권한 없음(관리는 `ai.admin`).
- Alembic `0027`은 더하기만(표 둘 + 칸 셋) — 기존 행을 지우거나 바꾸지 않는다. 불리언 `server_default`는 `sa.true()`.
- AI 순위 입력 해시 · Change summary 물음 해시에 모델을 넣지 않는다(명세 D4).
- 실패 때 자동으로 다른 모델로 넘기지 않는다. 지정 모델(또는 지정 없는 기능이 쓰는 기본 모델)은 끌 수 없다.
- 사용자 선택은 브라우저 탭(`sessionStorage`) 안에서만 기억한다.
- 기능 이름 상수: `section_rank` · `change_summary` · `grant_ai`(`AI_MODEL_FEATURES`, 차례 고정).
- 새 거절 코드 `ai_model_unavailable`(422) · `ai_model_in_use`(409) · `ai_model_unreachable`(422) — 프런트 `rule.<code>` en · ko 같은 커밋.
- 로그에는 ID · 건수 · 상태 코드 · 예외 클래스 이름만(`logger.exception` 금지 — `app/sop/ai/`). AI 호출 동안 DB 세션을 잡지 않는다.
- 하위 에이전트는 서버 · 브라우저를 띄우지 않는다(단위 시험 · lint · tsc까지). 스모크는 메인 세션이 스텝 끝에.
- 화면 · 라벨이 바뀌면 `frontend/public/manual/user-manual.md` 같은 커밋. 앱 동작이 바뀌는 `dev` 푸시마다 `frontend/package.json` PATCH 하나 + CHANGELOG `## Unreleased (dev)` 한 줄 + PROGRESS.md.

## Review Focus

1. **env에서 모델이 빠진 지정**(관리자가 지정한 뒤 서버 `.env`가 바뀜) → 기능은 기본 모델로 돌고, 관리 화면 기능 줄에 `missing` 경고. Task 2 · 4에서 시험.
2. **`/models` 조회가 실패하는 서버**(env에 `models` 없음 + 서버 다운) → 목록에 그 서버의 기본 모델만 남고 화면이 비지 않는다. Task 2에서 시험.
3. **작업이 대기하는 사이 사용자가 고른 모델이 꺼짐** → 실행 때 다시 판정해 `config` 실패(호출을 보내지 않는다). Task 6에서 시험.
4. **남의 요청 다시 하기**(`request_id`를 아는 다른 사람) → 403, 작업이 쌓이지 않는다. Task 8에서 시험.
5. **서버가 하나인 설정에서 선택자 꼴**(`"이름::모델"`이 아니라 모델 이름) → 켜짐 행 · 지정 행 · 사용량 행이 같은 선택자로 맞는다. Task 2에서 시험.

---

## 스텝 1 — `feat/ai-models-1-admin` (모음 `feat/ai-models`에서 딴다)

### Task 1: 자료 — 리비전 0027

**Files:**
- Modify: `backend/app/models.py`(`AiUsageEvent` 옆에 새 모델 둘, `latency_ms` 칸)
- Modify: `backend/app/sop/models.py`(`AiSuggestion.model` · `ChangeSummarySuggestion.model`)
- Create: `backend/alembic/versions/0027_ai_models.py`
- Test: `backend/tests/test_migrations.py`

**Interfaces:**
- Produces: `AiModelSetting(model: str PK String(200), is_enabled: bool = True, updated_by: str, updated_at: datetime)` · `AiFeatureModel(feature: str PK String(50) CHECK in AI_MODEL_FEATURES, model: str String(200), updated_by, updated_at)` · `AiUsageEvent.latency_ms: int | None` · `AiSuggestion.model: str = ""` · `ChangeSummarySuggestion.model: str = ""`(둘 다 String(200), `server_default=""`).
- `AI_MODEL_FEATURES = ("section_rank", "change_summary", "grant_ai")`는 `backend/app/ai_models.py`에 두고 models.py가 들인다(Task 2가 같은 파일을 채운다 — 이 Task에서 상수만 담은 파일을 만든다).

- [ ] **Step 1:** `test_migrations.py`에 `test_0027_adds_ai_model_tables_without_touching_rows` — 0026까지 올린 DB에 `ai_usage_events` · `ai_suggestions` 행 하나씩 넣고 0027로 올리면 행이 그대로이고 새 칸이 `latency_ms IS NULL` · `model = ''`, `ai_feature_models`에 `feature='other'`를 넣으면 CHECK로 실패, downgrade 뒤 두 표가 없다.
- [ ] **Step 2:** 실행 → 실패(리비전 없음). `cd backend && .venv/bin/python -m pytest tests/test_migrations.py -q -k 0027`
- [ ] **Step 3:** 모델 · 상수 파일을 쓰고 `.venv/bin/alembic revision --autogenerate --rev-id 0027 -m "ai models"` → 생성물 다듬기(맨 위 설명은 0026처럼 "더하기만, 승인 필요 없음", 불리언 기본 `sa.true()`).
- [ ] **Step 4:** `-k 0027`과 `tests/test_invariants.py -k models_match` 통과.
- [ ] **Step 5:** 커밋 `feat(ai): tables for model enable and per-feature model (0027) — 모델 켜짐 · 기능별 모델 표`

### Task 2: 판정 모듈 `app/ai_models.py` + 호출이 고른 모델을 쓴다

**Files:**
- Modify: `backend/app/ai_models.py`(Task 1의 상수 파일)
- Modify: `backend/app/ai_client.py`(`list_model_entries` 더함, `list_models`는 그 위에)
- Modify: `backend/app/ai_usage.py`(`call_ai_recorded`가 푼 선택자 · 걸린 시간을 남긴다)
- Modify: `backend/app/sop/ai/llm.py`(`call_llm(..., model: str | None = None)`)
- Test: `backend/tests/test_ai_models.py`(새), `backend/tests/test_ai_usage.py`

**Interfaces:**
- Produces (ai_client): `@dataclass(frozen=True) ModelEntry(selector: str, endpoint: str, model: str)`; `async def list_model_entries() -> list[ModelEntry]` — 서버가 여럿이면 selector `"이름::모델"`, 하나면 모델 이름(`list_models`와 같은 꼴). `def get_default_selector() -> str` — 첫 서버 기본 모델의 선택자.
- Produces (ai_models):
  - `@dataclass(frozen=True) CatalogModel(selector: str, endpoint: str, model: str, is_enabled: bool)`
  - `async def load_catalog(session: AsyncSession) -> list[CatalogModel]` — env 목록 + `AiModelSetting`(행 없으면 켜짐).
  - `async def load_feature_models(session) -> dict[str, str | None]` — 기능 → 지정 선택자(없으면 None).
  - `@dataclass(frozen=True) FeatureModel(feature: str, assigned: str | None, effective: str, is_missing: bool)`; `def read_feature_models(catalog, assigned: Mapping[str, str | None], default: str) -> list[FeatureModel]`(순수 — 지정이 카탈로그에 없으면 `effective=default, is_missing=True`).
  - `async def resolve_feature_model(session, feature: str, requested: str | None) -> str` — 명세 5.2의 세 단계. `requested`가 카탈로그에 없거나 꺼졌으면 `raise_rule(422, "ai_model_unavailable")`.
  - `def find_models_in_use(features: Sequence[FeatureModel]) -> set[str]`(순수 — effective 모음).
  - `@dataclass(frozen=True) ModelStatus(last_ok_at: datetime | None, last_failed_at: datetime | None, failed_24h: int, latency_ms: int | None, dot: Literal["ok", "down", "none"])`; `async def load_model_statuses(session, selectors: Sequence[str]) -> dict[str, ModelStatus]` — `ai_usage_events`에서 한 번에. latency는 최근 성공 10건의 중간값, dot은 마지막 호출이 성공이면 ok · 실패면 down · 없으면 none.
- Produces (llm): `call_llm(*, login_id, feature, messages, reasoning, model: str | None = None) -> LlmReply` — `model`이 None이면 지금처럼 기본(`resolve_endpoint(None)`). `LlmReply.model`은 푼 선택자.
- `call_ai_recorded`는 `record_ai_usage(model=<푼 선택자>, latency_ms=...)` — 빈 문자열을 남기지 않는다(실패 행도).

- [ ] **Step 1:** `test_ai_models.py` — `test_read_feature_models_falls_back_when_assigned_model_left_env`(effective=default, is_missing), `test_resolve_prefers_requested_then_assigned_then_default`, `test_resolve_rejects_disabled_or_unknown_requested`(`ai_model_unavailable`), `test_single_endpoint_selector_is_plain_model_name`(AI_ENDPOINTS 비움 → selector == `AI_MODEL`), `test_catalog_keeps_default_when_models_discovery_fails`(가짜 전송이 `/models`에 500), `test_status_dot_and_median_latency`(사용량 행을 넣고 dot · failed_24h · 중간값), `test_models_in_use_include_default_for_unassigned`.
- [ ] **Step 2:** `test_ai_usage.py`에 `test_recorded_row_carries_resolved_selector_and_latency`(model=None 호출 → 행 model == 기본 선택자, latency_ms 정수), 실패 행도 선택자.
- [ ] **Step 3:** 실행 → 실패. `.venv/bin/python -m pytest tests/test_ai_models.py tests/test_ai_usage.py -q`
- [ ] **Step 4:** 위 시그니처대로 구현. 걸린 시간은 `time.perf_counter()`로 `call_ai` 앞뒤.
- [ ] **Step 5:** 통과 + `tests/test_sop_ai_llm.py tests/test_ai_client.py` 그대로 초록.
- [ ] **Step 6:** 커밋 `feat(ai): one place decides which model a feature uses — 기능별 모델 판정 한 곳`

### Task 3: 기능 셋이 기능별 모델을 쓰고, 결과에 모델을 남긴다

**Files:**
- Modify: `backend/app/sop/ai/section_rank_job.py` · `change_summary_job.py` · `backend/app/access/grant_ai.py` · `backend/app/routers/access.py`(grant_ai 부르는 곳)
- Modify: `backend/app/sop/ai/handlers.py` 또는 각 핸들러 `load`
- Test: `backend/tests/test_ai_section_rank.py` · `test_change_summary_ai.py` · `test_access_grant_ai.py`

**Interfaces:**
- Consumes: `resolve_feature_model`, `call_llm(model=...)`.
- 핸들러 `load`(세션 있음)에서 `model = await resolve_feature_model(session, <kind>, job.payload.get("model"))`를 풀어 Loaded에 `model: str`로 싣고, `compute`(세션 없음)는 그 값으로 `call_llm`. `resolve_feature_model`이 거절하면 `load`가 `AiCallFailed("config")`.
- `ask_section_rank(login_id, feature, payload, request, *, model: str)` — 키워드 `model` 더함.
- `apply`가 `AiSuggestion.model` · `ChangeSummarySuggestion.model` = `reply.model`(compute 결과에 실어 넘긴다).
- grant_ai: 라우터가 세션을 닫기 전에 `resolve_feature_model(session, "grant_ai", None)`을 풀어 `read_grant_text(..., model=...)`.

- [ ] **Step 1:** 시험 셋에 `test_<feature>_uses_assigned_model` — `AiFeatureModel` 행으로 다른 모델 지정, 가짜 전송이 받은 요청 본문 `model`이 지정 모델, 결과 행 `model`이 그 선택자(grant_ai는 응답의 model).
- [ ] **Step 2:** 실패 확인 → 구현 → 통과. `.venv/bin/python -m pytest tests/test_ai_section_rank.py tests/test_change_summary_ai.py tests/test_access_grant_ai.py -q`
- [ ] **Step 3:** `tests/test_invariants.py` 초록(compute 세션 없음 · 매핑 안 씀).
- [ ] **Step 4:** 커밋 `feat(ai): AI features call their assigned model — 기능이 지정 모델로 부른다`

### Task 4: 관리 API

**Files:**
- Modify: `backend/app/routers/admin.py`(새 라우트 셋, ping에 선택 본문)
- Modify: `backend/app/activity/rules.py`(`FEATURES`에 `admin.ai_models` 쓰기 둘)
- Modify: `frontend/src/lib/i18n-messages.ts`(`rule.ai_model_in_use` · `rule.ai_model_unreachable` · `rule.ai_model_unavailable` en · ko)
- Modify: `docs/architecture/api-contract.md`(§7.7 새 절)
- Test: `backend/tests/test_ai_admin.py`

**Interfaces:**
- `GET /api/admin/ai/models` → `AiModelsOut{enabled: bool, models: list[AiModelOut], features: list[AiFeatureOut], embed: EmbedStatusOut | None}`
  - `AiModelOut{selector, endpoint, model, is_enabled, used_by: list[str], status: AiModelStatusOut}` · `AiModelStatusOut{dot, last_ok_at, last_failed_at, failed_24h, latency_ms}`
  - `AiFeatureOut{feature, assigned: str | None, effective: str, is_missing: bool}`
  - `EmbedStatusOut{model, status}` — 임베딩 사용량 행(`meaning_*` 기능)의 상태, 꺼져 있으면 null.
- `PUT /api/admin/ai/models/{selector:path}` `{is_enabled: bool}` → `AiModelsOut`. 끄려는 모델이 `find_models_in_use`에 있으면 `rule.ai_model_in_use`(409). (`errors.raise_rule` — 라우터는 admin이지만 같은 꼴로.)
- `PUT /api/admin/ai/features/{feature}` `{model: str | None}` → `{features: list[AiFeatureOut], reply_ok: bool}`. 모르는 feature 404. model이 꺼졌거나 없음 → `ai_model_unavailable`. 세션을 닫지 말고 먼저 검증 · 읽기 → `await session.close()` → ping(`call_ai_recorded(feature="ping", model=selector)`) → 실패면 `ai_model_unreachable`(422) → 새 세션(`SessionLocal()`)으로 저장. `None`은 ping 없이 행 지움.
- `POST /api/admin/ai/ping` 본문 선택 `{model: str | None}` — 없으면 지금 그대로. 응답 `model`은 그 선택자.
- 모두 `Depends(_require_ai_admin)`, ping 계열은 지금처럼 `_require_ai_enabled`.

- [ ] **Step 1:** `test_ai_admin.py` — 새 라우트를 `test_ai_routes_require_ai_admin` 매개 목록에 더하고, `test_models_list_hides_urls_and_tokens`(응답 JSON 문자열에 base_url · token 값이 없다), `test_disabling_a_model_in_use_is_refused`(기본 모델 포함), `test_assign_feature_pings_first`(가짜 전송 성공 → 저장 · 사용량 행 feature=ping model=selector), `test_assign_feature_refused_when_unreachable`(가짜 전송 500 → 422 `ai_model_unreachable`, 행 없음), `test_ping_with_model_uses_that_model`, `test_missing_assigned_model_is_flagged`(Review Focus 1).
- [ ] **Step 2:** 실패 확인 → 구현 → 통과. `.venv/bin/python -m pytest tests/test_ai_admin.py tests/test_activity_rules.py tests/test_invariants.py -q`(`test_every_rule_code_has_a_message_in_both_languages` · `test_every_write_route_has_a_feature` 포함)
- [ ] **Step 3:** api-contract §7.7 · `docs/architecture/backend.md` 7절 · `backend/CLAUDE.md` AI 호출 줄에 "모델 판정은 `app/ai_models.py` 한 곳" 한 줄.
- [ ] **Step 4:** 커밋 `feat(ai): admin API for model list, enable and per-feature model — 모델 관리 API`

### Task 5: 관리 > AI 탭

**Files:**
- Modify: `frontend/src/lib/api.ts`(`getAiModels` · `setAiModelEnabled` · `setAiFeatureModel` · `pingAi(model?)` + 타입)
- Modify: `frontend/src/components/admin/ai-panel.tsx`(모델 표 · 기능 표 · 임베딩 상자 · 사용량 — 길어지면 `ai-models-table.tsx` · `ai-features-table.tsx`로 나눈다)
- Create: `frontend/src/components/ai-model-status.tsx`(상태 점 + "3분 전 성공 · 24시간 실패 0 · 1.2s" — 칩 · 확인창도 쓴다)
- Modify: `frontend/src/lib/i18n-messages.ts`(`ai.models.*` · `ai.features.*` · `ai.feature.section_rank` 등 en · ko)
- Modify: `frontend/public/manual/user-manual.md`(관리 > AI 절)
- Test: `frontend/src/lib/api-admin.test.ts`, `frontend/src/components/ai-model-status.test.ts`(새)

**Interfaces:**
- Consumes: Task 4 응답 꼴 그대로(TS 타입 `AiModels` · `AiModel` · `AiFeature` · `AiModelStatus`).
- Produces: `<AiModelStatus status={AiModelStatus} compact?: boolean />`, `formatModelLabel(model: {endpoint: string; model: string}, isMulti: boolean): string`(여럿이면 `"서버 / 모델"`) — Task 7이 쓴다.

- [ ] **Step 1:** vitest — `formatModelLabel` 두 꼴, 상태 문구(ok · down · none, latency 없음), api 함수들이 경로 · 메서드 · 본문을 맞게 보낸다(`setAiModelEnabled`는 선택자를 `encodeURIComponent`).
- [ ] **Step 2:** 구현. 켜짐 스위치 · 기능 고르기는 거절 문구를 `humanizeApiError`로, 저장 중에는 "확인 중…". `reply_ok=false`면 기능 줄에 경고만. 지정이 `is_missing`이면 줄에 경고.
- [ ] **Step 3:** `npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run` 초록.
- [ ] **Step 4:** 버전 `npm version patch --no-git-tag-version`, CHANGELOG · PROGRESS · 설명서. 커밋 `feat(admin): AI tab picks a model per feature and shows connection status (vX.Y.Z) — 기능별 모델 · 통신 상태`
- [ ] **Step 5 (메인 세션):** 가짜 AI(Task 9의 모델 둘 전에는 하나)로 `QUIET=1 ONLY="admin:" node scripts/pw-smoke-sop.mjs` + 화면 확인 → 브랜치 diff 검토 한 번 → `feat/ai-models`에 합침 → 시험 · 스모크 뒤 `dev`.

## 스텝 2 — `feat/ai-models-2-user`

### Task 6: 사용자 API · 작업이 고른 모델을 나른다

**Files:**
- Modify: `backend/app/routers/ai_jobs.py`(`GET /api/ai/models`)
- Modify: `backend/app/routers/mappings.py`(`SummaryRequestIn.model`) · `backend/app/sop/change_summary_ai.py`(`request_summary(..., model: str | None)` → payload)
- Modify: `backend/app/sop/recommend.py`(`RecommendIn.model`, 쌓는 payload에 `model`, `RecommendItemOut.ai_model: str = ""`)
- Modify: `backend/app/sop/change_summary_ai.py`(`SummarySuggestionOut.model: str`)
- Test: `backend/tests/test_ai_models.py` · `test_change_summary_ai.py` · `test_ai_section_rank.py`

**Interfaces:**
- `GET /api/ai/models`(로그인, 퇴직 계정 403) → `UserAiModelsOut{enabled: bool, models: list[UserAiModelOut{selector, endpoint, model, dot}], features: dict[str, str]}`(features는 기능 → effective; `grant_ai` 제외).
- 요청의 `model`(`str | None`, `NO_NUL`, 200자)은 받을 때 `resolve_feature_model(session, kind, model)`로 검증(거절 422) 뒤 payload에 원래 선택자 그대로 `"model": model`(None이면 칸 없음). 실행 때 Task 3의 `load`가 다시 판정.
- `RecommendItemOut.ai_model` = 그 문단 `AiSuggestion.model`(AI 제안이 없으면 `""`).

- [ ] **Step 1:** 시험 — `test_user_models_list_only_enabled_and_no_urls`, `test_summary_request_with_model_runs_on_that_model`, `test_recommend_request_model_reaches_job_payload`, `test_requested_model_disabled_before_run_fails_as_config`(Review Focus 3: 쌓은 뒤 끔 → 작업 failed · error `config` · 가짜 전송에 요청 없음), `test_request_with_unknown_model_is_422`.
- [ ] **Step 2:** 실패 확인 → 구현 → 통과. api-contract의 해당 절(추천 · Change summary · 7.7).
- [ ] **Step 3:** 커밋 `feat(ai): requests carry the model a person picked — 사용자 선택 모델을 작업으로`

### Task 7: 모델 칩

**Files:**
- Create: `frontend/src/lib/ai-model-choice.ts`(+ `.test.ts`)
- Create: `frontend/src/components/ai-model-chip.tsx`
- Modify: `frontend/src/lib/api-ai.ts`(`getUserAiModels`) · `frontend/src/lib/api-assign.ts`(`requestSummary(bundleId, mappingId, force, model?)`, 추천 본문 `model`) · `use-summary-ai.ts` · `use-recommendations.ts`
- Modify: Change summary 버튼이 있는 부품(`components/assign/use-card-panels.tsx` 주변 — 버튼 옆 칩) · `components/assign/assign-top-tools.tsx`(AI 순위가 켜졌을 때 칩)
- Modify: 결과의 모델 이름 — AI 순위 표시 툴팁(`recommend-list.tsx`), Change summary 제안 카드
- Modify: i18n · 설명서
- Test: `frontend/src/lib/ai-model-choice.test.ts`

**Interfaces:**
- Produces: `readModelChoice(feature: AiModelFeature): string | null` · `saveModelChoice(feature, selector: string | null): void`(키 `sopa.aiModel.<feature>`, sessionStorage, 없으면 조용히 null) · `pickEffectiveModel(feature, choice: string | null, models: UserAiModels): string`(고른 것이 목록에 없으면 지정으로) · 훅 `useAiModelChoice(feature): {models, selector, isAssigned, setSelector}`.
- `<AiModelChip feature excludeSelector? onChange? />` — 켜진 모델이 하나면 펼치지 않는 글자, 아이콘에는 툴팁.
- 요청 함수에는 `isAssigned`면 `model`을 싣지 않는다(지정을 따라가게).

- [ ] **Step 1:** vitest — 탭 기억 · 목록에서 빠진 선택은 지정으로 · 하나뿐이면 고를 것 없음 · storage가 없을 때(평문 HTTP 사파리 등) 예외 없이 null.
- [ ] **Step 2:** 구현 → lint · tsc · vitest 초록.
- [ ] **Step 3:** 버전 · CHANGELOG · PROGRESS · 설명서, 커밋 `feat(assign): pick an AI model before sending, remembered for the tab (vX.Y.Z) — 보내기 전 모델 고르기`
- [ ] **Step 4 (메인 세션):** `QUIET=1 ONLY="assign:" node scripts/pw-smoke-sop.mjs`(AI 순위는 끄고 — 메모리 규칙), 검토 → 합침.

## 스텝 3 — `feat/ai-models-3-retry`

### Task 8: 다시 하기 API

**Files:**
- Modify: `backend/app/sop/ai/jobs.py`(`RecentRequest.model` · `retryable` 계산, `retry_request`)
- Modify: `backend/app/routers/ai_jobs.py`(`POST /api/ai/jobs/{request_id}/retry`, `RecentAiRequestOut.model` · `retryable`)
- Modify: `backend/app/activity/rules.py`(`ai.retry` 쓰기)
- Test: `backend/tests/test_ai_jobs_retry.py`(새)

**Interfaces:**
- `RETRYABLE_ERRORS = frozenset({"timeout", "server_error", "connection"})`(jobs.py).
- `retryable` = 요청자 본인 ∧ 활성 작업 없음 ∧ 실패 작업 중 하나라도 `error in RETRYABLE_ERRORS`. `model` = 그 요청 작업들의 `payload.model` 또는 기능 지정(effective).
- `async def retry_request(session, request_id: str, *, login_id: str, model: str) -> str`(새 request_id) — 실패 작업(`RETRYABLE_ERRORS`)의 `paragraph_ids`를 같은 kind · bundle · payload(+ `model`)로 `priority=AI_PRIORITY_USER` 새 작업으로 쌓는다. 남의 요청 403 `rule.ai_retry_not_yours`, 다시 할 것 없음 409 `rule.ai_retry_nothing`(코드 둘 더 — i18n 같은 커밋), 모델 검증은 `resolve_feature_model`. 묶음 구성원이 아니게 됐으면 404.
- section_rank의 `recently_failed` 거름(`AI_FAILED_RETRY_SECONDS`)은 사람이 다시 하기로 쌓는 작업을 막지 않는다(직접 쌓는다).

- [ ] **Step 1:** 시험 — `test_retry_requeues_failed_jobs_on_chosen_model`, `test_retry_someone_elses_request_is_403`(Review Focus 4), `test_retry_client_error_is_not_retryable`, `test_recent_out_carries_model_and_retryable`.
- [ ] **Step 2:** 실패 확인 → 구현 → 통과 + `test_invariants.py` · `test_activity_rules.py`.
- [ ] **Step 3:** api-contract §7.1. 커밋 `feat(ai): retry a failed request on another model — 다른 모델로 다시 하기 API`

### Task 9: 실패 확인창 · 가짜 AI

**Files:**
- Create: `frontend/src/components/ai-retry-dialog.tsx`
- Modify: `frontend/src/components/ai-jobs-indicator.tsx`(이 탭에서 처음 본 retryable 실패에 확인창 — 본 id는 sessionStorage `sopa.aiRetrySeen`) · `ai-jobs-list.tsx`(실패 줄에 "다른 모델로")
- Modify: `frontend/src/lib/ai-jobs-model.ts`(+ test — `findNewRetryable(requests, seen): RecentAiRequest | null`)
- Modify: `frontend/src/lib/api-ai.ts`(`retryAiRequest(requestId, model)`, 타입에 `model` · `retryable`)
- Modify: `frontend/scripts/fake-ai-server.mjs`(`/v1/models`가 `fake-a` · `fake-b`, `FAKE_AI_FAIL_MODEL=fake-b`면 그 모델 요청에 503)
- Modify: i18n · 설명서 · `frontend/scripts/pw-smoke-sop.mjs`(관리 AI 탭 · 확인창 단계 더하기)
- Test: `frontend/src/lib/ai-jobs-model.test.ts`

**Interfaces:**
- `<AiRetryDialog request onClose />` — 문구 "지정 모델 X가 답하지 않습니다. 다른 모델로 다시 할까요?", `<AiModelChip excludeSelector={request.model}>`, 취소 / 다시 하기. 다시 하기 → `retryAiRequest` → `saveModelChoice(kind, selector)`. 고를 모델이 없으면 안내 + 닫기만.

- [ ] **Step 1:** vitest — `findNewRetryable`가 본 것 · 남의 것 · retryable 아님을 거른다.
- [ ] **Step 2:** 구현 → lint · tsc · vitest 초록, `npm run build` 경고 0.
- [ ] **Step 3:** 버전 · CHANGELOG · PROGRESS · 설명서, 커밋 `feat(ai): ask to retry on another model when a request fails (vX.Y.Z) — 실패 확인창`
- [ ] **Step 4 (메인 세션):** `FAKE_AI_FAIL_MODEL=fake-b`로 가짜 AI, 스모크 `ONLY="admin:,assign:"`, 검토 → `feat/ai-models` → 백엔드 전체 시험 `-n auto` · 프런트 검사 → `dev`. 설계 · 계획 문서는 main에 합칠 때 지운다(`docs/README.md` 정책).
