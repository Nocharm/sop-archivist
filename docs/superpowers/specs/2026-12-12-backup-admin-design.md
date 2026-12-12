# 백업 목록 · 받기 · 지금 백업 설계

2026-12-12 · 상태: 사용자 승인(2026-12-12) · 결정 아티팩트 "백업 목록 · 받기 · 지금 백업 — 결정"(답 셋, 2026-12-12)

## 1. 왜

위험한 배포나 리비전을 올리기 전에 서버에 들어가지 않고 앱에서 백업을 뜨고, 덤프를 PC로 받아 두려는 것이다. 사용 현황 설계(`2026-12-11-usage-log-design.md`) 9절 U8의 앞 절반이고, bpm `/api/admin/backups*`를 본뜬다. 앱 안 공지는 이 설계에 넣지 않는다.

백업은 서버가 망가졌을 때 긴급 복구하는 데 쓰고, 서버 · 시스템 관리자가 다루는 기능이다. 복구도 관리자만 한다(사용자 2026-12-12).

## 2. 목표 · 하지 않을 것

**목표**
- 관리 > 운영 > **Batch jobs** 탭에 **DB backups** 상자를 둔다. 덤프 목록(이름 · 크기 · 시각), 줄마다 **Download**, 위에 **Back up now**를 둔다.
- 세 동작 모두 새 권한 `backup.manage` 하나로 연다(사용자 2026-12-12).
- 개발 스택(:4444) · 로컬처럼 백업 사이드카가 없는 곳에서는 "이 서버에는 백업이 없다"는 안내만 보인다.

**하지 않을 것**
- 앱 안 복원 · 지우기 · 올리기(복구는 `docs/deploy/backup.md` §3, 사람이 서버에서 한다).
- 개발 스택에 사이드카 켜기(지금 결정 유지, `ci/deploy.sh`).
- 덤프 보존 규칙 바꾸기 — 지금 백업으로 뜬 것도 같은 이름 · 같은 14일 규칙(사용자 2026-12-12).

**실패로 볼 것**
- backend가 덤프를 지우거나 고칠 수 있게 되는 것(읽기 전용 마운트).
- 받기 경로로 정해진 꼴 밖의 파일(경로 탈출 · `pre-restore-*` · `.tmp`)이 나가는 것.
- 사이드카가 죽었는데 화면이 "요청됨"에서 영원히 기다리는 것.

## 3. 제약 · 지금 모습

- 사이드카 `db-backup`(`postgres:16-alpine`, root)이 `scripts/db-backup.sh` 루프로 매일 04:00 KST 이후 한 번 `pg_dump -Fc` → `pg_restore --list` 검증 → `sop-archivist_YYYYMMDD-HHMMSS.dump`. 실행 결과를 `batch_job_runs`에 psql로 쓴다. 운영에서만 뜬다.
- 지금은 `umask 077` · `chmod 700`으로 폴더 0700 · 덤프 0600, 주인 root. backend는 비root(`appuser`)라 이 폴더를 읽을 수 없다. bpm은 잠그지 않아(0755 · 0644) backend가 그냥 읽는다.
- backend 컨테이너에는 디스크 영속이 없고, `pg_dump`를 설치할 수 없다(서버 빌드는 PyPI · npm만).
- 사이드카 스크립트는 바인드 마운트라 바뀌면 `ci/deploy.sh`가 `--force-recreate db-backup`을 한다(이미 있음).
- 덤프에는 직원 전 행과 SOP 원문 · 원본 파일이 들어 있다.

## 4. 고른 길 (Approaches)

**backend가 덤프를 읽는 길** — 결정 페이지의 질문 1.

| 길 | 내용 | 결과 |
|---|---|---|
| A. backend 전용 번호가 주인 | backend UID 고정, 사이드카가 주인을 그 번호로. 0700 · 0600 유지 | 추천했으나 고르지 않음 |
| B. 공용 그룹 읽기 | 0750 · 0640 + 그룹 번호 맞추기 | 움직이는 곳이 많고 얻는 게 없음 |
| **C. bpm처럼 잠금을 푼다** | 폴더 0755 · 덤프 0644. 서버 계정이면 sudo 없이 읽는다 | **고름**(사용자 2026-12-12) — 서버에 들어오는 사람이 곧 관리자이고 복구도 관리자가 한다 |

그래서 `docs/deploy/backup.md` §1 "권한" 행과 루트 `CLAUDE.md` Operations의 "백업은 root 전용 `0700`" 행을 이 결정으로 고친다(대외비 문구는 남긴다 — 서버 밖으로 옮긴 사본은 여전히 사적으로).

**누가** — 질문 2: 새 권한 `backup.manage` 하나로 셋 다(목록 · 받기 · 지금 백업). 권한 화면에서 사람 · 역할에 준다. sysadmin은 늘 가진다.

**보존** — 질문 3: 같은 규칙.

## 5. 설계

### 5.1 사이드카 (`scripts/db-backup.sh`)

- `umask 022`로 바꾸고, 기동 때 `chmod 755 /backups`와 이미 있는 `sop-archivist_*.dump`를 `chmod 644`(운영에 있는 0600 덤프를 한 번 풀어 준다). `pre-restore-*.dump`는 건드리지 않는다(사람이 sudo로 만든 것).
- 루프 간격을 60초에서 **5초**로. 매 바퀴:
  1. **살아 있음 표지** `/backups/.alive`를 `touch`한다(backend가 mtime으로 사이드카가 도는지 본다).
  2. **지금 백업 요청**을 DB에서 집어 간다: 남은 `running` 줄을 지우고 `UPDATE batch_job_runs SET outcome='running' WHERE job='db_backup' AND outcome='requested' RETURNING <거른 요청자>`(요청자는 `[A-Za-z0-9._-]`만, 비면 `-` — 집은 요청은 늘 덤프로 간다). 줄이 나오면 바로 `run_backup` 한 번(검증 · 기록 · 보존 정리 그대로), 끝나면(성공 · 실패) `running` 줄을 지운다 — 화면은 `running`인 동안 "백업 중"을 두고, 줄이 사라진 응답에 새 덤프가 있다(검토 2026-12-12: 처음엔 집을 때 지워서 덤프가 끝나기 전에 화면이 기다리기를 그만뒀다). 성공 기록의 detail은 `<파일> (<크기>) · on demand by <login_id>`.
  3. 기존 하루 한 번 판정(04:00 이후 오늘자 덤프가 없으면)은 그대로. psql은 1분에 12번이라 가볍다 — 다만 `batch_job_runs`가 아직 없으면(첫 기동) 요청 확인을 건너뛴다(`wait_for_status_table`을 매 바퀴 부르지 않는다 — 한 번 확인되면 기억).
- 요청을 파일이 아니라 DB 줄로 받는 까닭: backend가 백업 폴더에 쓰지 않아도 되어 **읽기 전용 마운트**로 둘 수 있다(bpm은 누구나 쓰는 하위 폴더를 둔다).

### 5.2 compose

- backend에 `- ${BACKUP_DIR:-./backups}:/backups:ro` 마운트, `environment`에 `APP_BACKUP_DIR: /backups`(글자 그대로 — .env의 `BACKUP_DIR`은 호스트 경로라 이름을 나눈다).
- 개발 스택도 같은 compose를 쓰므로 마운트가 붙는다. 배포 폴더에 `backups/`가 없으면 도커가 빈 폴더를 만든다 — `.alive`가 없어 화면은 "사이드카 없음"이다.
- Dockerfile은 바꾸지 않는다(길 C라 UID 고정이 필요 없다).

### 5.3 backend

- **Settings** `backup_dir: str = ""`(env `APP_BACKUP_DIR`). 비면 기능 꺼짐(로컬 기본). 새 env 세 곳: `settings.py` · `.env.example`(설명: compose가 넣는다, 로컬은 시험할 때만) · compose.
- **권한** `backup.manage` — `catalog.py` `PERMISSIONS`의 관리용 넷 뒤(`system.view` 다음)에, 프런트 `access.ts` 같은 자리, i18n `permission.backup.manage` en · ko. `ADMIN_TAB_PERMISSIONS`에도.
- **새 모듈** `app/backups.py`(순수에 가까운 파일 읽기 + 요청 쓰기)와 `routers/admin.py`의 세 라우트, 모두 `Depends(require_permission("backup.manage"))`:

| 라우트 | 응답 |
|---|---|
| `GET /api/admin/backups` | `{state, files, pending, failed}` — `state`: `off`(설정 없음) · `no_sidecar`(`.alive` 없음) · `stale`(`.alive`가 2분보다 오래됨 — 사이드카가 멈춤) · `ready`. `files`: `[{name, size, modified_at}]` 이름 정규식 `^sop-archivist_\d{8}-\d{6}\.dump$`만, 최신 먼저. `pending`: `{stage: waiting|running, since, age_seconds}`(서버 시계로 잰 초 — PC 시계와 상관없이 30초 경고) 또는 null. `failed`: 가장 최근 `db_backup` 결과가 실패면 `{at, detail}` — 실행 기록을 못 보는 `backup.manage`에게도 알린다 |
| `POST /api/admin/backups/run` | 202 `{requested_at}` — `batch_job_runs`에 `('db_backup','requested', now, login_id)`를 넣는다. 이미 기다리거나 뜨는 중이면 넣지 않고 그 시각을 준다(두 번 눌러도 덤프 하나, 동시에 눌러 PK가 겹치면 먼저 넣은 줄을 쓴다 — 고치지 않아 사이드카의 UPDATE와 겹쳐도 깨지지 않는다). `state`가 `ready`가 아니면 409 `backup_unavailable`(`raise_rule`이 아니라 admin 라우터의 기존 방식 — 5.6) |
| `GET /api/admin/backups/{name}` | 파일 바이트(`FileResponse`, `application/octet-stream`, attachment). 이름이 정규식에 안 맞거나 파일이 없으면 404 |

- 폴더를 못 읽으면(`PermissionError` 등) `stale`, 목록은 빈 채 — 500이 아니다. 개발 스택 `.env`의 `BACKUP_DIR`은 `./backups`만 받는다(`ci/deploy.sh` — 개발 스택은 헤더 인증이라 운영 덤프 경로를 가리키면 내준다).
- `GET /admin/batch-runs`는 `requested` · `running` 줄을 내보내지 않는다(배치 작업 표에는 성공 · 실패만).
- **사용 현황**: `activity/rules.py` `FEATURES`에 `admin.backup`(POST run은 쓰기), 받기 GET도 같은 기능 이름으로 읽기 갈래 — 누가 받았는지가 사용 현황에 남는다.
- `batch_job_runs` 스키마는 바꾸지 않는다(`outcome` String(10)에 `requested` 9자, CHECK 없음). **Alembic 리비전 없음.**

### 5.4 frontend

- **Batch jobs 탭**은 `system.view` 또는 `backup.manage`가 있으면 보인다(`AdminTab`이 권한 여럿을 받게). 탭 안에서 실행 기록 표는 `system.view`, **DB backups** 상자는 `backup.manage`일 때만 그린다.
- 상자 `components/admin/backups-panel.tsx`, API `lib/api.ts`(또는 `api-admin`)에 세 함수, 상태 판정은 순수 모델 `lib/backups-model.ts`(어떤 안내 · 단추를 보일지).
  - `ready`: **Back up now** + 목록. 줄마다 **Download** — 누르면 확인 창(대외비 문구) → `saveBlob`. 덤프 크기가 수십 MB라 메모리로 받아도 된다(수백 MB가 되면 다시 본다).
  - 요청 뒤(`pending`이 있음): 단추 자리에 "Backing up…" — `lib/use-backups.ts`가 3초 `setInterval`로 목록을 다시 받고(받기가 한 번 실패해도 이어 간다), `pending`이 사라지면 멈춘다. `waiting`이 30초를 넘으면 안내. `failed`가 있으면(뜨는 중이 아닐 때) 실패 안내.
  - `no_sidecar` · `off`: "이 서버에는 백업 사이드카가 없습니다(개발 스택 · 로컬)" 안내만. `stale`: "백업 사이드카가 응답하지 않습니다 — 서버에서 `docker compose ps db-backup`".
- 타이머는 공용 훅에만(effect 예산) — 있는 폴링 훅을 쓰고, 없으면 `lib/use-poll.ts`류를 하나 더한다(기준선 승인 필요 없게 `lib/use-*`).
- 사용 설명서 `{#admin}` 조각에 Batch jobs의 DB backups 글, `feature-map.md` 한 줄, 권한 표 글.

### 5.5 문서

- `docs/deploy/backup.md`: §1 권한 행(0755 · 0644, 사용자 결정 2026-12-12), 온디맨드 백업 없음 문장 고침, 새 §2.5 "앱에서 백업 · 받기"(bpm과 같은 번호), §3 · §5의 `sudo` 문장 정리(읽기는 sudo 없이, `pre-restore`는 그대로 sudo).
- 루트 `CLAUDE.md` Operations "백업은 root 전용 `0700`" 행.
- `docs/architecture/api-contract.md` 관리 절에 세 라우트, `backend.md` · `frontend.md` 해당 절.

### 5.6 오류 코드

admin 라우터는 지금 `HTTPException`을 쓴다(`raise_rule`은 `app/sop` · 묶음 라우터 규칙). 409는 `detail`에 코드 `backup_unavailable`를 싣고 프런트는 `humanizeApiError`로 상태 코드 문구 대신 이 코드의 문구를 보인다 — 구현 때 기존 admin 오류가 어떻게 문구를 내는지 보고 같은 길을 쓴다.

## 6. 검증

- backend 시험 `tests/test_admin_backups.py`: 권한 없는 사람 403(세 라우트) · 이름 정규식(`../` · `pre-restore-` · `.tmp` 404) · `state` 넷(빈 설정 · `.alive` 없음 · 오래됨 · 새것) · 요청 upsert 두 번에 한 줄 · batch-runs가 `requested`를 숨김 · 받기 바이트 그대로.
- 사이드카: 맥에 도커가 있으니 `postgres:16-alpine` 두 개(db · 사이드카)로 스크립트를 돌려 기동 chmod · `.alive` · 요청 줄 소비 · 덤프 0644를 본다(운영 전 유일한 실물 확인 — 개발 스택에는 사이드카가 없다).
- frontend: 모델 시험, 고친 화면 스모크(`ONLY="admin:"` — 로컬은 `no_sidecar` 안내를 본다, `APP_BACKUP_DIR`에 가짜 덤프 폴더를 줘 목록 · 받기까지 보는 단계는 구현 때 정한다).
- 버전: dev에 올릴 때 PATCH 하나(v2.4.5).

## 7. 만드는 사람에게 남긴 것

- 폴링 훅 · 확인 창 모양 · 문구.
- 로컬 스모크에서 `ready`를 흉내 낼지(가짜 `.alive` + 가짜 덤프).
- `stale` 기준 2분 · 요청 뒤 30초 기다림은 시작값 — 실제 덤프 시간을 보고 바꿔도 된다.
