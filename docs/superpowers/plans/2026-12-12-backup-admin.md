# 백업 목록 · 받기 · 지금 백업 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리 > Batch jobs 탭에 DB backups 상자(목록 · Download · Back up now)를 `backup.manage` 권한으로 연다.

**Architecture:** 사이드카가 덤프를 0644로 풀고 5초마다 `.alive`를 갱신하며 `batch_job_runs`의 `requested` 줄을 집어 간다. backend는 백업 폴더를 읽기 전용으로 붙여 목록 · 받기를 내고, 요청은 DB 줄로만 쓴다. 화면은 서버의 `state`를 그린다.

**Tech Stack:** POSIX sh(alpine) · FastAPI · Next.js 16 / React 19

**Spec:** `docs/superpowers/specs/2026-12-12-backup-admin-design.md`

## Global Constraints

- 덤프 이름 정규식 `^sop-archivist_\d{8}-\d{6}\.dump$` — 목록 · 받기 둘 다 이것만.
- 권한 키 `backup.manage` — backend `catalog.py` · frontend `access.ts`(같은 자리, `system.view` 다음) · i18n `permission.backup.manage`(+ `.hint`) en · ko를 한 커밋에서.
- env `APP_BACKUP_DIR` — `settings.py` · `.env.example` · compose backend `environment`(글자 그대로 `/backups`).
- `state` 값: `off` · `no_sidecar` · `stale` · `ready`. `stale` = `.alive` mtime이 120초보다 오래됨.
- `batch_job_runs` 요청 줄: `job='db_backup'`, `outcome='requested'`, `detail`=요청자 login_id. 스키마 · Alembic 변경 없음.
- 타이머 · 이펙트는 `src/lib/use-*.ts`에만(effect 예산).
- 화면 라벨은 영어 기본 + ko, 설명서는 라벨을 굵게.

## Review Focus

1. 사이드카가 멈춘 뒤 누른 Back up now — 409로 거절되고 화면은 "응답 없음" 안내(요청 줄을 쌓지 않음). → Task 2 `test_run_refused_when_sidecar_stale`
2. 받기 이름에 `..`·`/`·`pre-restore-…`·`….dump.tmp` — 404. → Task 2 `test_download_rejects_names_outside_pattern`
3. Back up now 두 번 — 요청 줄 하나(시각만 새로). → Task 2 `test_run_twice_keeps_one_request`
4. `system.view`만 가진 사람 — 탭은 보이되 백업 상자는 없음, 백업 API 403. `backup.manage`만 가진 사람 — 탭은 보이고 실행 기록 표는 없음. → Task 2 권한 시험 · Task 3 모델 시험
5. 운영에 이미 있는 0600 덤프 — 사이드카 기동 때 0644로 풀린다. → Task 1 도커 확인

---

### Task 1: 사이드카 · compose · 운영 문서

**Files:**
- Modify: `scripts/db-backup.sh` · `docker-compose.yml` · `.env.example` · `docs/deploy/backup.md` · `CLAUDE.md`(Operations "백업은 root 전용" 행)

- [ ] **Step 1:** `db-backup.sh` — `umask 022`, 기동 때 `chmod 755 "$BACKUP_DIR"` + `sop-archivist_*.dump`만 `chmod 644`. 루프 `sleep 5`, 매 바퀴 `touch "$BACKUP_DIR/.alive"` → 표가 있으면(한 번 확인되면 기억) `DELETE … outcome='requested' RETURNING detail`로 요청을 집어 `run_backup "on demand by <id>"`(성공 detail 끝에 붙인다) → 기존 하루 한 번 판정. requester 문자열은 psql에 넣지 않는다(detail은 `[A-Za-z0-9._-]`만 남겨 따옴표 사고를 막는다).
- [ ] **Step 2:** compose backend — `volumes: - ${BACKUP_DIR:-./backups}:/backups:ro`, `environment: APP_BACKUP_DIR: /backups`. `.env.example`에 `APP_BACKUP_DIR` 설명(compose가 넣는다 · 로컬은 시험할 때만).
- [ ] **Step 3: 도커로 확인** — scratchpad에서 `postgres:16-alpine` db + 같은 이미지로 스크립트 실행(`/backups` 바인드, 미리 0600 덤프 하나와 `batch_job_runs` 표). 볼 것: 폴더 755 · 옛 덤프 644 · `.alive` 갱신 · 기동 덤프 644 · 요청 줄 넣으면 5초 안에 지워지고 새 덤프 + success detail에 `on demand by`.
- [ ] **Step 4:** `backup.md` §1 권한 행 · 주기 행(온디맨드 있음) · §2 `sudo ls` → `ls` · 새 §2.5(앱에서 백업 · 받기, `backup.manage`, 사이드카 재생성 안내), 루트 `CLAUDE.md` 행 고침(사용자 결정 2026-12-12).
- [ ] **Step 5: Commit** `feat(backup): sidecar takes on-demand requests and leaves dumps readable — 사이드카 지금 백업 · 덤프 풀기`

### Task 2: backend — 권한 · 설정 · 세 라우트

**Files:**
- Create: `backend/app/backups.py` · `backend/tests/test_admin_backups.py`
- Modify: `backend/app/access/catalog.py` · `backend/app/settings.py` · `backend/app/routers/admin.py` · `backend/app/activity/rules.py` · `frontend/src/lib/access.ts` · `frontend/src/lib/i18n-messages.ts` · `frontend/public/manual/user-manual.md`(권한 표 한 줄) · `docs/architecture/api-contract.md` · `docs/architecture/backend.md`

**Interfaces — Produces:**
- `app/backups.py`: `BACKUP_NAME_RE`, `STALE_AFTER_SECONDS = 120`, `read_backup_state(backup_dir: str, now: datetime) -> Literal["off","no_sidecar","stale","ready"]`, `list_backup_files(backup_dir: str) -> list[BackupFile]`(dataclass `name`, `size`, `modified_at` KST, 최신 먼저), `find_backup_file(backup_dir: str, name: str) -> Path | None`, `async request_backup(session, login_id) -> datetime`, `async read_pending_request(session) -> datetime | None`.
- API: `GET /api/admin/backups` → `{state, files:[{name,size,modified_at}], requested_at}`; `POST /api/admin/backups/run` → 202 `{requested_at}` · `ready`가 아니면 409 `{"detail": "backup_unavailable"}`; `GET /api/admin/backups/{name}` → 바이트 · 404 `unknown backup file`.
- `GET /api/admin/batch-runs`는 `outcome != 'requested'`.

- [ ] **Step 1: 실패하는 시험** — `test_admin_backups.py`(tmp_path를 `settings.backup_dir`로 monkeypatch):
  - `test_state_off_without_setting` · `test_state_no_sidecar_without_alive` · `test_state_stale_when_alive_old`(mtime 121초 전) · `test_state_ready_lists_only_dumps_newest_first`(`pre-restore-…`, `….dump.tmp`, `.alive` 섞어 두고 두 덤프만, 새것 먼저, size 맞음)
  - `test_run_twice_keeps_one_request`(요청 줄 1, detail = 로그인 id, 응답 202 · GET의 `requested_at` 채워짐) · `test_run_refused_when_sidecar_stale`(409 `backup_unavailable`, 줄 0)
  - `test_download_returns_bytes` · `test_download_rejects_names_outside_pattern`(`..%2Fx`, `pre-restore-20261212-000000.dump`, `sop-archivist_20261212-000000.dump.tmp` → 404)
  - `test_backup_routes_need_backup_manage`(`system.view`만 있는 사람 403 `missing permission: backup.manage`) · `test_batch_runs_hide_requested`
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/test_admin_backups.py -q` → 실패(모듈 없음).
- [ ] **Step 3: 구현** — 카탈로그 키, Settings `backup_dir: str = ""`, `app/backups.py`, 라우트(`_require_backup_manage = require_permission("backup.manage")`, 파일 I/O는 `asyncio.to_thread`), `FEATURES`에 `_write("admin.backup", ("POST", "/api/admin/backups/run"))`(받기 GET은 읽기라 표 밖 — 경로 꼴로 사용 현황에 남는다). frontend `access.ts` `PERMISSIONS` · `ADMIN_TAB_PERMISSIONS`, i18n `permission.backup.manage` "Manage backups"/"백업 관리" · `.hint` "List, download and take DB backups"/"DB 백업을 보고 받고 뜹니다", 설명서 권한 표 한 줄.
- [ ] **Step 4:** 위 시험 + `tests/test_admin_ops.py tests/test_invariants.py tests/test_access_*.py` 통과, `ruff check`. frontend `npx vitest run src/lib/i18n-messages.test.ts src/lib/manual-content.test.ts`.
- [ ] **Step 5: Commit** `feat(backup): list, download and request backups behind backup.manage — 백업 API · 권한`

### Task 3: frontend — DB backups 상자

**Files:**
- Create: `frontend/src/lib/backups-model.ts`(+ `.test.ts`) · `frontend/src/lib/api-backups.ts` · `frontend/src/lib/use-backups.ts` · `frontend/src/components/admin/backups-panel.tsx`
- Modify: `frontend/src/app/admin/page.tsx`(탭 권한 여럿) · `frontend/src/components/admin/batch-runs-panel.tsx` · `frontend/src/lib/i18n-messages.ts` · `frontend/public/manual/user-manual.md` · `docs/qa/feature-map.md` · `docs/architecture/frontend.md` · `frontend/scripts/smoke/admin.mjs`

**Interfaces — Consumes:** Task 2 API. **Produces:** `readBackupView(data: BackupList | null, nowMs: number, requestedLocallyAt: number | null) -> {kind: "loading"|"unavailable"|"stale"|"ready", isRequested: boolean, isWaitingTooLong: boolean}`; 탭 표 `AdminTab.permissions: readonly PermissionKey[]`(하나라도 있으면 보임).

- [ ] **Step 1: 실패하는 모델 시험** `backups-model.test.ts`: `off`·`no_sidecar` → `unavailable`; `stale` → `stale`; `ready` + `requested_at` → `isRequested`; 요청 뒤 30초 넘게 `requested_at`이 남음 → `isWaitingTooLong`; 탭 보임 — `system.view`만 · `backup.manage`만 둘 다 Batch jobs가 보임.
- [ ] **Step 2:** `npx vitest run src/lib/backups-model.test.ts` → 실패.
- [ ] **Step 3: 구현** — `use-backups.ts`: `useLoaded`로 받고, `requested_at`이 있는 동안 3초마다 `reload`(타이머는 이 훅 안 하나). 상자: 머리 **DB backups** + **Back up now**(요청 중이면 **Requested…** 꺼짐), 안내 줄(매일 04:00 KST · 14일 · 대외비), `DataList` 행(이름 · 크기 `formatBytes`류 · `formatKst` · **Download**). Download → `Modal size="sm"` 확인(대외비 문구, **Download** / **Cancel**) → `apiFetchBlobWithName` → `saveBlob`. `unavailable` · `stale`은 `InlineNotice`. testid `backups-panel` · `backups-run` · `backups-row-<name>` · `backups-download-<name>` · `backups-confirm` · `backups-unavailable` · `backups-stale`. Batch 탭은 `system.view`면 실행 기록, `backup.manage`면 상자.
- [ ] **Step 4:** 설명서 `{#admin}` 조각에 DB backups 문단(라벨 굵게), feature-map 한 줄, frontend.md 절. 스모크 `admin: batch backups notice` — 로컬(설정 없음)에서 `backups-unavailable`이 보이고 **Back up now**가 없음.
- [ ] **Step 5:** `npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run`, 서버 띄워 `QUIET=1 ONLY="admin:" node scripts/pw-smoke-sop.mjs`. 추가로 `APP_BACKUP_DIR`에 가짜 덤프 · `.alive`를 둔 backend로 ready 화면 스크린숏(목록 · 확인 창).
- [ ] **Step 6: Commit** `feat(backup): DB backups box in Batch jobs — 배치 작업에 백업 상자`

### Task 4: 버전 · 기록 · 합치기

- [ ] `npm version patch --no-git-tag-version`(2.4.5), `CHANGELOG.md` Unreleased에 v2.4.5 줄(배포 메모: **사이드카가 재생성되고 운영 덤프 권한이 0644로 바뀐다**), `PROGRESS.md` 1–3줄. 전체 `pytest -n auto` 한 번, 브랜치 diff 검토 한 번 → `dev`에 합치기 · origin 푸시.
