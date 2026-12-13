# AI 모델 고르기 — 기능별 지정 · 사용자 선택 · 통신 상태 설계

2026-12-14 · 상태: 사용자 승인(2026-12-14) · 대화 결정 2026-12-14

## 1. 왜

지금은 사내 AI 모델 하나(`AI_ENDPOINTS`의 첫 서버 기본 모델)를 모든 기능이 쓴다. 기능마다 맞는 모델이 다르고, 모델 서버가 죽으면 관리자가 없는 동안 일이 멈춘다. 그래서 관리자는 기능마다 모델을 정하고, 사용자는 보내기 전이나 실패했을 때 다른 모델을 고를 수 있게 하며, 모델마다 지금 통신이 되는지를 화면에서 본다.

## 2. 목표 · 하지 않을 것

**목표**
- 관리 > AI 탭에 **모델 목록**(env에 등록된 모델 · 상태 · 켜기/끄기 · 확인 버튼)과 **기능별 모델**(기능마다 켜진 모델 하나)을 둔다.
- 사용자는 AI를 부르는 자리에서 보내기 전에 모델을 고를 수 있다. 기본은 관리자 지정 모델, 브라우저 탭 안에서는 직전 선택을 기억한다.
- 사람이 요청한 AI 작업이 연결 문제로 실패하면 요청한 사람에게 확인창을 띄워 다른 모델로 다시 하게 한다.
- 모델마다 통신 상태(마지막 성공 · 최근 실패 수 · 응답 시간)를 보여 준다.

**하지 않을 것**
- 화면에서 서버 주소 · 토큰을 등록하기 — 등록은 env(`AI_ENDPOINTS` 또는 단일 `AI_*`)에만(사용자 2026-12-14). 토큰이 DB · 백업 덤프 · db-viewer로 가지 않는다.
- 사용자 선택을 오래 기억하기 — 탭을 닫으면 관리자 지정으로 돌아간다(사용자 2026-12-14, "이번 한 번 + 탭 안 직전 선택").
- 실패 때 자동으로 다른 모델로 넘기기 — 넘기는 것은 사람이 확인창에서 고를 때만.
- 임베딩 모델 고르기 — 임베딩은 하나만 쓴다(사용자 2026-12-14). 같은 화면에 상태 · 점검만 따로 둔다.
- 새 env, 새 권한.

**실패로 볼 것**
- 토큰 · 서버 주소가 화면 · 응답 · 로그에 나가는 것.
- 끈 모델이나 env에 없는 모델로 호출이 나가는 것(사용자가 보낸 값도 서버가 다시 거른다).
- 사람마다 다른 모델을 고른다고 AI 순위 결과를 서로 지우며 다시 돌리는 것.
- AI가 꺼져 있거나 모든 모델이 죽어도 화면 · Excel이 멈추는 것.

## 3. 지금 모습

- `app/ai_client.py`: `AI_ENDPOINTS`(JSON 배열 — name · base_url · token · model · models) 또는 단일 `AI_BASE_URL` · `AI_MODEL`. 모델 선택자는 서버가 여럿이면 `"이름::모델"`, 하나면 모델 이름. `list_models()`가 env의 `models` 또는 `/models` 조회로 목록을 낸다. `resolve_endpoint(model)`이 선택자를 서버로 푼다.
- 채팅 AI를 부르는 기능 셋은 모두 `llm.call_llm` → `resolve_endpoint(None)`(첫 서버 기본 모델): `section_rank`(AI 보조 순위, 작업), `change_summary`(Change summary 제안, 작업), `grant_ai`(권한 부여 읽기, 관리자 · 즉시). 점검 `ping`은 `POST /api/admin/ai/ping`.
- 사용량 `ai_usage_events`에 `model` 칸이 있으나 기본 모델 호출은 빈 문자열로 남는다. 걸린 시간 칸은 없다.
- 작업 `ai_jobs.payload`(JSON)에 종류별 인자가 들어간다. 결과 `ai_suggestions` · `change_summary_suggestions`는 `job_id`(SET NULL)만 있고 모델 칸은 없다.
- AI 순위 입력 해시(`rank_rules.compute_input_hash`)와 Change summary 물음 해시에는 모델이 들어가지 않는다 — **그대로 둔다**(4절 D4).
- 관리 > AI 탭(`components/admin/ai-panel.tsx`): 채팅 · 임베딩 점검 버튼과 일별 사용량. 권한 `ai.admin`.

## 4. 고른 길 (Approaches)

| 물음 | 길 | 결과 |
|---|---|---|
| D1 서버 등록 | env만 / 화면에서도(토큰 DB 저장) | **env만**, 목록 안 켜기/끄기는 화면(사용자) |
| D2 지정 모델이 꺼지거나 죽으면 | (a) 지정된 모델은 끄지 못함 · env에서 빠지면 기본 모델 + 경고 · 실패는 실패로 / (b) 실패 때 기본 모델로 자동 넘김 | **(a)**(사용자) — 어느 모델의 결과인지 섞이지 않게 |
| D3 사용자 선택 | 빼기 / 실패 때만 / 보내기 전에도 | **보내기 전에도 + 실패 확인창**(사용자). 기억은 "이번 한 번"이 기본, 탭 안에서는 직전 선택 |
| D4 AI 순위 해시에 모델 | 넣기(모델 바꾸면 다시 매김) / 빼기 | **빼기**(사용자 승인) — 넣으면 사람마다 다른 모델이 서로의 결과를 지우며 다시 돈다. 결과에는 낸 모델 이름을 남겨 보인다. 관리자가 지정을 바꿔도 이미 매긴 순위는 남고, 입력이 바뀔 때 새 모델로 매긴다 |

## 5. 설계

### 5.1 자료 (Alembic `0027`, 더하기만)

- 새 표 `ai_model_settings`: `model`(선택자, String(200), PK) · `is_enabled`(bool, 기본 참) · `updated_by` · `updated_at`. 관리자가 건드린 모델만 행이 있고, 행이 없으면 켜짐.
- 새 표 `ai_feature_models`: `feature`(String(50), PK — `section_rank` · `change_summary` · `grant_ai`, CHECK) · `model`(선택자) · `updated_by` · `updated_at`. 행이 없으면 기본 모델.
- `ai_usage_events.latency_ms`(Integer, NULL) 칸을 더한다 — 상태의 응답 시간.
- `ai_suggestions.model` · `change_summary_suggestions.model`(String(200), 기본 `""`) — 결과를 낸 모델. 옛 행은 빈 값(화면은 이름을 안 보인다).
- 기존 행은 지우거나 바꾸지 않는다.

### 5.2 모델 고르기 판정 — `app/ai_models.py` 한 곳 (G15)

- `load_model_catalog()`: env 목록(`list_models`) + 켜짐 행 → 모델마다 (선택자 · 서버 이름 · 모델 이름 · 켜짐 · env에 있음).
- `resolve_feature_model(feature, requested)`가 쓸 모델을 정한다:
  1. `requested`(사용자가 고른 값)가 있으면 env에 있고 켜진 모델이어야 한다 — 아니면 거절 `rule.ai_model_unavailable`(422).
  2. 없으면 `ai_feature_models`의 지정. 지정 모델이 env에서 빠졌으면 기본 모델(+ 관리 화면 경고).
  3. 지정이 없으면 기본 모델(첫 서버의 `model`).
- `call_llm`은 `model` 인자를 받아 `call_ai_recorded`에 넘기고, 사용량 행에는 **푼 선택자**와 걸린 시간을 남긴다(빈 값 남기지 않기).
- 끄기 거절: 어느 기능이든 지금 실제로 쓰는 모델(지정, 또는 지정 없는 기능의 기본 모델)은 끌 수 없다 — `rule.ai_model_in_use`(409). 먼저 기능의 모델을 바꾼다.
- 통신 상태 `read_model_status(model)`: 그 모델의 사용량 행에서 마지막 성공 시각 · 마지막 실패 시각 · 최근 24시간 실패 수 · 최근 성공 10건의 중간 응답 시간. 상태 점은 "최근 호출이 성공 = 초록 · 마지막 호출이 실패 = 빨강 · 기록 없음 = 회색". 주기 ping은 돌리지 않는다(GPU 자원).

### 5.3 관리 API (`ai.admin`)

- `GET /api/admin/ai/models` → 모델 목록(선택자 · 서버 이름 · 모델 이름 · 켜짐 · 쓰는 기능들 · 상태) + 기능 목록(기능 · 지정 모델 · 실제로 쓰는 모델 · 경고 `missing`). 주소 · 토큰은 싣지 않는다.
- `PUT /api/admin/ai/models/{model}` `{is_enabled}` — 끄기 거절은 5.2.
- `PUT /api/admin/ai/features/{feature}` `{model | null}` — 저장 직전에 그 모델로 ping 한 번, 연결이 되면 저장(모델이 요청대로 답하지 않았으면 `reply_ok=false`를 함께 돌려 화면이 경고만). 연결이 안 되면 `rule.ai_model_unreachable`(502 아님, 422 — 화면 문구). `null`은 기본 모델로.
- `POST /api/admin/ai/ping`에 선택 `{model}` — 모델별 확인 버튼. 없으면 지금처럼 기본 모델.

### 5.4 사용자 API (로그인한 사람)

- `GET /api/ai/models` → 켜진 모델(선택자 · 표시 이름 · 상태 점)과 기능마다 지정 모델. AI가 꺼져 있으면 `enabled:false`만.
- 모델을 고르는 요청에 선택 `model`을 더한다: Change summary `POST …/change-summary/suggest` `{force, model?}`, 추천 `POST /bundles/{id}/recommendations` `{…, model?}`(이 요청이 쌓는 AI 순위 작업에 붙는다). 값은 `ai_jobs.payload.model`에 들어가고 실행기가 `resolve_feature_model(kind, payload.model)`로 다시 판정한다(그 사이 꺼졌으면 작업은 `config` 실패).
- 같은 문단에 이미 대기 중인 작업이 있으면 모델이 달라도 새로 쌓지 않는다(지금 규칙 그대로).
- `POST /api/ai/jobs/{request_id}/retry` `{model}` — 요청한 사람만, 그 요청의 실패한 작업을 고른 모델로 다시 쌓는다(새 request_id). 실패 코드가 `timeout` · `server_error` · `connection`일 때만(`client_error` · `config`는 모델 문제가 아니라 거절).
- `GET /api/ai/jobs/recent` 응답의 요청마다 `model`(작업이 쓴/쓸 모델)과 `retryable`(위 조건 + 요청자 본인)을 싣는다 — 다시 할 수 있는지는 서버가 정한다.

### 5.5 화면

- **관리 > AI 탭**: 위에 "채팅 모델" 표(모델 · 서버 · 상태 점과 "3분 전 성공 · 24시간 실패 0 · 1.2s" · 켜짐 스위치 · 확인), 그 아래 "기능별 모델" 표(기능 · 모델 고르기 — 켜진 모델만, 고르면 확인 중 → 저장/거절 문구), 따로 "임베딩" 상자(지금 점검 버튼 + 같은 꼴의 상태), 맨 아래 지금의 일별 사용량. 지정 모델이 env에서 빠졌으면 그 기능 줄에 경고.
- **모델 칩(공용 부품 하나)**: `glm-5.3 ▾` — 상태 점과 함께, 펼치면 켜진 모델 목록. 기본 표시는 관리자 지정, 고르면 `sessionStorage`에 기능마다 직전 선택을 둔다(탭 안에서만). 고른 모델이 꺼지거나 목록에서 빠지면 조용히 지정으로 돌아간다.
  - Change summary 제안 버튼 옆.
  - Assign 상단 도구(AI 순위가 켜져 있을 때만) — 이 탭이 쌓는 AI 순위 작업의 모델.
- **실패 확인창**: 상단 바 작업 목록이 이 사람이 요청한 작업 가운데 `retryable`인 실패를 처음 볼 때 한 번 띄운다(본 request_id는 `sessionStorage`). "지정 모델 X가 답하지 않습니다. 다른 모델로 다시 할까요?" + 모델 칩(실패한 모델은 빼고) + 취소 / 다시 하기. 다시 하기를 누르면 retry를 부르고, 고른 모델을 그 기능의 탭 안 직전 선택으로 둔다. 작업 목록의 실패 줄에도 "다른 모델로" 단추를 둔다(확인창을 닫은 뒤에도).
- **결과의 모델 이름**: AI 순위 표시의 툴팁과 Change summary 제안 카드에 "모델: X"(빈 값이면 안 보인다).
- 권한 부여 읽기(`grant_ai`)에는 칩을 두지 않는다 — 관리자가 설정에서 바꾼다.

### 5.6 같이 움직이는 곳

- 새 거절 코드 `ai_model_unavailable` · `ai_model_in_use` · `ai_model_unreachable` → 프런트 `rule.<code>` en · ko.
- `docs/architecture/api-contract.md` §7에 모델 절, `docs/architecture/backend.md` 6 · 7절 · `backend/CLAUDE.md` AI 호출 줄(판정은 `ai_models.py` 한 곳), `frontend.md`.
- 사용 설명서(관리 > AI, 모델 칩, 실패 확인창), CHANGELOG.
- `/api/admin/*` 새 라우트는 `ai.admin` 의존성(`test_every_admin_route_rejects_a_user_without_permissions`), 쓰기 라우트는 `activity/rules.py` `FEATURES`.
- 가짜 AI(`frontend/scripts/fake-ai-server.mjs`)는 `/models`에 둘을 내고, 한 모델은 실패하게 만들 수 있게(스모크 · 확인창 재현).

## 6. 시험

- `resolve_feature_model`: 요청 값 / 지정 / env에서 빠진 지정 / 지정 없음 / 끈 모델 거절.
- 끄기 거절(쓰는 기능이 있을 때, 기본 모델 포함), 기능 지정 저장의 ping 성공 · 실패(가짜 AI mock).
- 작업 `payload.model`이 실행기까지 가고 결과 행 `model` · 사용량 `model` · `latency_ms`가 남는다. 실행 때 꺼진 모델은 `config` 실패.
- retry: 본인만, 실패 코드별 허용, 새 작업의 모델.
- 응답 · 로그에 주소 · 토큰이 없다(기존 불변식 시험에 새 라우트를 더한다).
- 프런트: 모델 칩의 탭 기억과 지정 복귀, 확인창이 한 요청에 한 번.
- 스모크: 관리 AI 탭, Assign Change summary 칩 · 실패 확인창(가짜 AI 실패 모델).

## 7. 스텝 · 브랜치 (모음 `feat/ai-models`)

1. `feat/ai-models-1-admin` — 자료 0027 · `ai_models.py` · 관리 API · 관리 > AI 탭 · `call_llm`이 기능별 모델을 쓴다(사용자 선택 없음). 혼자 올라가도 관리자가 화면에서 확인할 수 있다.
2. `feat/ai-models-2-user` — 사용자 API · 모델 칩 · 작업 payload · 결과 모델 이름.
3. `feat/ai-models-3-retry` — retry API · 실패 확인창 · 작업 목록 단추.

## 8. 빌더에게 남긴 것 (작성자 판단)

- 표 · 칸 이름, 상태 점 기준(최근 성공 10건 중간값 · 24시간), 칩의 모양은 작성자 판단 — Graphite 톤, 아이콘만 있는 표시는 툴팁.
- 서버가 하나일 때 칩은 모델 이름만, 여럿이면 "서버 / 모델".
- 켜진 모델이 하나뿐이면 칩은 펼치지 않는 글자로만, 확인창은 "다른 모델이 없습니다" 안내와 닫기만.
