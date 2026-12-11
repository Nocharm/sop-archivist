# 사용 현황 · 활동 기록 설계

2026-12-11 · 상태: 사용자 승인(2026-12-11) · 시안 아티팩트 "사용 현황 대시보드 시안"(화면) · "사용 현황 설계 시안"(장면 9개, 2판)

## 1. 왜

운영(:7777)에 실사용이 붙으면서 두 가지를 알아야 한다.

- **유지보수**: 어느 요청이 실패(5xx)하거나 오래 걸리는지. 지금은 `docker logs`에만 남아 컨테이너를 다시 만들면 사라진다.
- **내부 동향 파악**: 누가 · 얼마나 · 어떤 기능을 쓰는지, 묶음마다 일이 움직이는지.

감사 기록은 **내부 동향 파악용**이다(사용자 2026-12-11). 규제 · 품질 감사에 내보이는 audit trail이 아니다.

## 2. 목표 · 하지 않을 것

**목표**
- 서버가 API 요청마다 한 줄을 남긴다(B안, 사용자 2026-12-11). 원문 없이, 경로 꼴만.
- 관리 화면 **운영** 묶음에 새 탭 **Usage**를 두고, 숫자 · 그림 · 표 · 기록 목록을 보인다.
- 묶음을 지워도 활동 기록은 남는다.
- 서버 오류가 나면 화면에 **오류 번호**(`request_id`)를 보이고, 사람은 **피드백 링크**(허브 사이트)로 알린다(5.8).

**하지 않을 것**
- 고칠 수 없는 기록, 전자 서명, 열람 기록을 빠짐없이 보장하는 것(규제용 audit trail).
- 프런트 화면 이벤트(단추 누름 · 화면 열람) 수집(C안을 버림).
- 외부 분석 도구 · 외부 전송.

**실패로 볼 것**(돌아가도 안 되는 것)
- 기록 때문에 요청이 느려지거나 실패한다.
- 기록에 SOP 원문 · 요청 본문 · 질의 문자열 · 토큰이 들어간다.
- 폴링이 사용량을 부풀린다.

## 3. 방식 — 고른 것과 버린 것

| 안 | 내용 | 결과 |
|---|---|---|
| A | 이미 있는 표(`bundle_events` · `login_records` · `ai_usage_events`)를 세고 오류 표 하나만 더함 | 버림 — 묶음을 지우면 추세가 사라지고 읽기 기능 사용은 안 보인다 |
| **B** | **API 요청마다 한 줄 남기는 활동 표 하나 + 미들웨어** | **고름** — 프런트를 고치지 않고 세 가지(오류 · 사용 · 쓰기 기록)를 한 표로 |
| C | B + 프런트 화면 이벤트 | 버림 — 화면을 고칠 때마다 이벤트 이름을 함께 관리해야 하고, 동향 파악에는 과하다 |

## 4. 사용자 결정 (2026-12-11, 결정 카드)

| # | 물음 | 답 |
|---|---|---|
| U1 | 원본 기록 보관 | **180일**, 그 앞은 일별 집계로 접어 오래 둔다 |
| U2 | 무엇을 기록할지 | **폴링 · 정적 요청은 빼고 나머지 전부**(읽기 포함). 덧붙임: "원하면 추적 켜고 끌 수 있게" |
| U3 | 사람별 표 | **이름 · 부서까지** 보인다 |
| U4 | 권한 | **기존 `system.view`**에 얹는다(새 권한 없음) |
| U5 | 느린 요청 기준 | **5초**(정말 막힌 것만) |
| U6 | 쓰기 기록 목록 | **둔다 — 오류 목록 옆 탭으로, 권한 변경 기록(권한 > 기록)도 이 목록에 합친다** |
| U7 | 피드백 | **앱 안 피드백 창은 만들지 않고 링크로 대신한다** — env에 주소를 넣고 그 링크로 보낸다(허브 사이트에 서비스마다 피드백을 만들어 둠). 연동은 필요해지면 그때 |
| U8 | bpm에 있는 백업 목록 · 지금 백업, 앱 안 공지 | **Usage 다음에 따로**(이 설계 밖, 9절) |

## 5. 설계

### 5.1 자료 (Alembic `0025`)

**`activity_events`** — 요청 한 번이 한 줄. 묶음 · 사람에 FK를 걸지 않는다(지워도 남게).

| 칸 | 뜻 |
|---|---|
| `id` | PK |
| `at` | 요청 시작 시각(`clock.now()`, index) |
| `login_id` | 요청 사용자. 인증 전에 끝난 요청(401)은 null |
| `method` | GET · POST · PUT · PATCH · DELETE |
| `route` | **경로 꼴**(`/api/bundles/{bundle_id}/mappings`) — 실제 경로 · 질의 문자열은 남기지 않는다. 맞는 라우트가 없으면(404) `<unmatched>` |
| `feature` | 기능 이름(5.3). 표에 없으면 null(화면에는 "기타 + 경로 꼴") |
| `status` | 응답 상태 코드 |
| `duration_ms` | 걸린 시간 |
| `bundle_id` | 경로 매개변수에 묶음 id가 있으면 그 값(FK 아님) |
| `request_id` | 짧은 요청 id — 응답 헤더 `X-Request-Id`와 5xx 앱 로그 줄에 같은 값을 실어 `docker logs`에서 찾게 한다 |

색인: `at`, `(login_id, at)`, `(feature, at)`, `(bundle_id, at)`.

**`activity_daily`** — 접은 일별 집계. PK `(day, login_id, feature)`, 칸 `requests` · `errors`(5xx) · `slow`(U5 기준 이상). 대시보드의 90일 범위는 원본으로 충분하다. 집계는 원본을 지우기 전에 추세를 남겨 두는 자리다.

**`app_settings`** — 열쇠 · 값 한 줄씩. 지금은 `activity.recording`(켜짐 · 꺼짐, 바꾼 사람 · 시각) 하나.

### 5.2 기록하는 길 — 미들웨어 하나

- `app/activity/` 새 모듈. 미들웨어가 `/api/*` 요청의 시작 · 끝 시각, 상태, 라우트 꼴(`request.scope["route"].path`), 경로 매개변수의 `bundle_id`를 읽는다.
- 사용자는 `auth.get_current_user`가 `request.state.login_id`에 적어 두고 미들웨어가 응답 뒤에 읽는다. 판정은 그대로 `get_current_user` 하나다.
- **요청을 늦추거나 실패시키지 않는다**: 쓰기는 응답을 보낸 뒤 자기 짧은 세션으로 한다(`record_ai_usage`와 같은 꼴). 쓰기가 실패하면 앱 로그에 예외 클래스 이름 한 줄(`logger.warning`)만 남기고 요청에는 영향이 없다.
- **빼는 요청**(U2)은 `activity/rules.py`의 `EXCLUDED_ROUTES` 한 곳에 둔다:
  - `GET /api/health`
  - AI 작업 폴링(`use-ai-jobs`가 3초 · 30초마다 묻는 라우트)
  - `GET /api/me`(화면마다 부른다. 로그인 현황은 `login_records`가 맡는다)
  - 정적 파일은 nginx가 내고 backend에 오지 않는다.
- **항목별로 켜고 끄기**(U2 덧붙임 · D1, 사용자 2026-12-11): 갈래 셋 — **오류 · 느린 요청**(5xx · 5초 이상, 다른 항목을 꺼도 이 갈래가 켜져 있으면 남는다) · **쓰기** · **읽기** — 과 그 안의 기능(`FEATURES`의 키)마다 켜고 끈다. 저장은 `app_settings`의 `activity.recording` 한 값(꺼진 갈래 · 꺼진 기능 목록, 바꾼 사람 · 시각)이고, 바뀔 때마다 그 이력을 한 줄씩 남긴다(화면의 "꺼진 기간" 띠 재료). 판정 `should_record(method, route, status, duration_ms, setting)`은 `activity/rules.py` 한 곳. 묶음 쓰기 기록(`bundle_events`) · 권한 기록 · AI 사용량 · 로그인 기록은 원래 기능이라 설정과 상관없이 남는다. 값은 프로세스 메모리에 두어(단일 워커) 요청마다 DB를 읽지 않는다.

### 5.3 기능 이름 — 경로 꼴을 기능으로

- `activity/rules.py`의 `FEATURES: dict[(method, route), feature]` 한 곳에서 정한다. 예: `mapping.save` · `paragraph.edit` · `search` · `suggest` · `original.view` · `batch.send` · `document.upload` · `export.download` · `ai.rank` · `ai.change_summary` · `meaning.find`.
- **검사**(`test_invariants.py`): 모든 쓰기 라우트(POST · PUT · PATCH · DELETE)는 `FEATURES`에 있거나 `EXCLUDED_ROUTES`에 있어야 한다. 새 엔드포인트가 조용히 "기타"로 떨어지지 않게, 실패 메시지에 어디에 더하는지를 적는다. 읽기 라우트는 null을 허용한다.
- 화면 글: `usage.feature.<key>` en · ko.

### 5.4 보관 — 매일 한 번 접기

- backend 안의 배치(HR 스케줄러와 같은 꼴, 매일 03:30 KST)가 180일(U1, `ACTIVITY_KEEP_DAYS` 설정)보다 오래된 날을 `activity_daily`로 접고 원본을 지운다. 접기와 지우기는 하루 단위 한 트랜잭션이다.
- 결과는 `batch_job_runs`에 `activity_rollup`으로 남겨 **배치 작업** 탭에 보인다.
- 이 배치가 지우는 것은 기록 표뿐이다. 운영 자료(문서 · 매핑)는 건드리지 않는다.

### 5.5 API (`/api/admin/usage/*`, 엔드포인트마다 `require_permission("system.view")`)

| 엔드포인트 | 내용 |
|---|---|
| `GET /summary?days=7\|30\|90&bundle_id=&login_id=` | 숫자 6칸(활동 사용자 · 매핑 저장 · 문서 올림 · Excel 받기 · 오류 · 느린 요청, 지난 같은 기간 대비), 일별 활동 사용자, 기능별 횟수, 사람별(이름 · 부서는 `employees` 조인, 활동 일 · 저장 · 최근 14일 · 마지막 활동), 묶음별(사람 · 쓰기 · 진행 — 진행은 묶음 목록과 같은 `mappings.count_progress` · 지운 묶음은 "지움") |
| `GET /requests?kind=error\|slow&before=&limit=` | 오류 · 느린 요청 목록(커서). 칸: 시각 · 경로 꼴 · 상태 · 걸린 시간 · 사람 · `request_id` |
| `GET /writes?login_id=&bundle_id=&feature=&before=&limit=` | 쓰기 기록(커서) — `activity_events`의 쓰기 요청(상태 < 400)과 `access_audit_events`를 시각순으로 합친다 |
| `GET /recording` · `PUT /recording` | 기록 설정(갈래 · 기능별 켜짐, 바뀐 이력) 읽기 · 바꾸기. 바꾸기는 `permission.manage`도 있어야 한다 |

- 원문 · 점수는 응답에 없다. 이름 · 부서는 싣는다(U3, 실명 허용 결정 2026-11-26).
- **권한 변경 줄은 `permission.manage`도 있는 사람에게만 `/writes`에 섞는다** — `system.view`만으로 권한 기록이 새로 열리지 않게 한다.

### 5.6 화면 — 관리 > 운영 > **Usage**

시안 그대로다. 위에서부터:

1. 기간(7 · 30 · 90일) · 묶음 · 사람 거름
2. 숫자 6칸
3. 일별 활동 사용자 막대(주말 흐림) + 기능별 가로 막대(AI · 임베딩은 `st-ai` 색)
4. 사람별 · 묶음별 표
5. 탭 **오류 · 느린 요청** / **쓰기 기록**(`use-cursor-list`로 50줄씩)
6. 맨 위 줄 끝에 **기록 설정** 단추 → 창(갈래 셋 스위치 + 펼치면 기능별 스위치, 맨 아래 바뀐 이력). 꺼진 항목이 있으면 머리 아래에 "꺼진 항목: … (날짜부터)" 띠, 기능별 그림에서 꺼진 기능은 빗금 + "꺼짐"

- 그림은 SVG 손그림이다(새 차트 의존성 없음). 막대는 accent 한 색, 호버 툴팁을 붙인다.
- **권한 > 기록**(`access-audit.tsx`)은 지우고, 그 줄은 Usage **쓰기 기록**으로 옮긴다(U6). 옛 주소 `?sub=audit`은 Usage 탭으로 보낸다.

### 5.7 같이 움직이는 곳

- **새 env**: `ACTIVITY_KEEP_DAYS`(180) · `ACTIVITY_SLOW_MS`(5000) · `FEEDBACK_URL`(빈 값 = 링크 숨김) — `settings.py` · `.env.example` · `docker-compose.yml`. `FEEDBACK_URL`의 실제 값은 사내 호스트라 서버 `.env`에만 둔다(`.env.example`은 빈 값).
- 관리 탭 `ADMIN_TABS` · `NAV_GROUPS`, i18n en · ko.
- 사용 설명서 `{#admin}`, `docs/qa/feature-map.md`, `docs/architecture/backend.md` · `frontend.md` · `api-contract.md`(관리 절).
- `backend/CLAUDE.md` 핵심 구조에 `app/activity/` 한 줄과 불변식(원문 없음 · 쓰기 라우트는 `FEATURES` · 요청을 막지 않음).
- 버전: 운영 전 첫 개발 빌드라 **v2.4.0**(MINOR — 최근 릴리스 v2.3.98).

### 5.8 오류 번호 · 피드백 링크 (U7)

- **오류 번호**: backend가 모든 응답에 `X-Request-Id`를 싣는다(5.1의 `request_id`와 같은 값). 프런트는 5xx 응답일 때만 **오류 알림(토스트) 하나에 번호와 행동 하나**를 띄운다 — "Server error · ref `ab12cd1f`", 행동은 피드백 주소가 있으면 **Copy and send feedback**(번호를 `copyText`로 복사하고 피드백 쪽을 새 탭으로), 없으면 **Copy ref**(작성자 판단 — 화면마다의 오류 문구는 그대로 두고 번호만 따로 알린다. 문구마다 번호를 끼우면 화면 수만큼 고칠 곳이 생긴다). 고치는 곳은 `lib/api.ts`(요청 래퍼 한 곳) · `lib/server-error.ts`. 폴링 경로(`/ai/jobs/recent`), 번호가 없는 응답(프록시가 대신 답함), 503(backend가 "기능이 꺼짐 · 설정 안 됨"을 알리는 답 — AI · HR 동기화 · 임베딩, 화면이 이미 설명한다)에는 띄우지 않는다. Usage 오류 목록 · 숫자는 그대로 5xx를 모두 센다. 4xx(업무 규칙 거절)에는 붙이지 않는다.
- **피드백 링크**: env `FEEDBACK_URL`. 값이 있으면 사용자 메뉴에 **Send feedback**(새 탭)이 생기고, 오류 알림의 행동도 같은 주소를 연다. `http://` · `https://`로 시작하지 않는 값은 빈 값으로 보고 기동 때 warning 한 줄을 남긴다. 값이 비면 둘 다 보이지 않는다. 주소를 프런트에 넘기는 길은 `/api/me` 응답의 `feedback_url`이다(작성자 판단 — 빌드 상수로 굽지 않는다, `auth-mode.ts`와 같은 까닭).
- 허브 사이트와의 연동(오류 번호를 자동으로 싣기 등)은 하지 않는다. 필요해지면 그때 정한다(사용자 2026-12-11).

## 6. 스텝 · 브랜치 (모음 브랜치 `feat/usage-log`)

스텝 하나만 올리면 기록은 쌓이는데 볼 화면이 없어서 모음 브랜치로 간다.

1. `feat/usage-log-1-record` — 0025 표 셋 · 미들웨어 · `FEATURES` · `EXCLUDED_ROUTES` · 켜고 끄기 · 불변식 시험
2. `feat/usage-log-2-dashboard` — `/summary` · Usage 탭(숫자 · 그림 · 표 · 거름 · 스위치)
3. `feat/usage-log-3-lists` — `/requests` · `/writes` · 기록 탭 둘 · 권한 > 기록 옮기기 · 일별 접기 배치 · 오류 번호 · 피드백 링크(5.8) · 설명서

## 7. 작성자 판단 (사용자 확인 2026-12-11 — D1은 항목별로 고침, D2~D5 확정)

- **D1 켜고 끄기 → 항목별**(사용자 고침): 갈래 셋 + 기능별 스위치(5.2), 관리 화면 창에서 DB에 저장해 재배포 없이 바뀐다. 바꾸기는 `permission.manage`가 있어야 한다(보기만 하는 `system.view`로 추적을 끌 수 없게).
- **D2 느린 기준 5초 하나**: 업로드 · Excel 받기도 같은 기준이다. 숫자는 env로 바꾼다.
- **D3 권한 기록 합치기**: 권한 > 기록 하위 탭을 없애고 Usage로 옮긴다. 권한 줄은 `permission.manage` 보유자에게만 보인다.
- **D4 `/api/me`는 빼기**: 화면마다 불려 사용량을 부풀린다. 하루 로그인은 `login_records`가 이미 센다.
- **D5 404 요청**: `<unmatched>`로 남긴다. 경로 원문을 남기지 않아서, 엉뚱한 주소를 두드린 흔적은 수만 보인다.

## 8. 빌더에게 맡기는 것

- 응답 뒤 쓰기를 `BackgroundTask`로 할지, 메모리 버퍼에 모아 몇 초마다 한 번에 쓸지(요청을 막지 않는다는 조건만 지키면 된다).
- 기능 이름표의 정확한 키 목록(5.3의 예를 바탕으로 92개 라우트를 훑어 정한다).
- `request_id`의 꼴(짧은 무작위 문자열).

## 9. 이 설계 밖 — Usage 다음에 (U8, bpm과 비교해 고름)

- **백업 목록 · 받기 · 지금 백업**: 관리 > 운영 > 배치 작업에서 덤프 파일 목록과 "지금 백업". 위험한 배포 · 리비전 전에 서버에 들어가지 않고 백업한다(bpm `/api/admin/backups*`).
- **앱 안 공지**: 정식 업데이트 때 바뀐 것을 사람들에게 알리는 자리(bpm 공지 탭 · `docs/notices` 초안 불러오기).
- 하지 않기로 한 것: 앱 안 피드백 창(U7 링크로 대신) · DB 표 보기(db-viewer가 맡음) · 로그인 시도 제한(Keycloak이 맡음) · 휴지통(필요해지면).
