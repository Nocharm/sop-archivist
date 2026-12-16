# CLAUDE.md

## Project

**SOP Archivist — SOP Restructuring T/F가 쓰는 사내 웹 서비스** (FastAPI + Next.js, 사내 서버에 docker compose로 배포). 옛 SOP(As-is)가 새 SOP·WI(To-be)의 어느 섹션으로 갔는지 정리해 첨부 Excel을 낸다: As-is · To-be 문서를 같은 파서로 줄 · 문단으로 읽기 → 사람이 As-is 문단마다 To-be 문단 고르기(앱은 추천으로 거든다) → 결과 Excel(첫 시트 9열, 한 언어). **제품 명세: [`docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md`](docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md)**, 진행 장부는 두지 않는다(끝난 설계 · 계획의 결정은 제품 명세 §2.3으로 옮겼다), 프런트와 맞춘 API 계약은 `docs/architecture/api-contract.md`, 프런트 디자인 기초 `frontend/docs/design/2026-11-07-frontend-design-foundations.md`. 옛 명세 둘(`2026-11-05-…-e2e-design.md` · `2026-11-04-…-baseline-design.md`)은 v1 기준이다 — 인증 · 권한 · 디렉터리 · 배포는 기반 명세가 지금도 맞다.

> 상태: **v2.4.27 운영 중(2026-12-14 배포), 다음 정식 업데이트 v2.5.66 준비 끝(2026-12-16 — AI가 다 본 뒤에 보이는 추천(Batch 판정 함께) · 줄까지 추천 · 여럿:여럿 짝 보내기 · Batch Same · Similar · Redo · 설명서에 묻기(지금 화면 함께) · 전체 Bundle 읽기 권한 · 연습 스물한 장면 · AI 모델 주기 점검과 자동 전환, 운영 배포는 사용자가 GitLab으로)**(한 문단 모델의 설계 · 문서 이름은 "v3"지만 버전은 2.x로 — 사용자 결정 2026-12-10, 결정은 제품 명세 §2.3 "한 문단 모델" · "운영 관리 화면" 절). 옛 v1 앱은 태그 `v1-final`(`git show v1-final:<경로>`), 정식 릴리스 태그는 `v2.5.66`(그전 `v2.4.27`, 그리고 태그만 달고 다음 번호와 함께 나가는 `v2.5.64` · `v2.5.63` · `v2.5.60`, v2.4.27과 함께 나간 `v2.4.26` · `v2.3.98`). 운영(:7777)은 v2.4.27(리비전 `0028`)이고 v2.5.66을 올리면 `0032`까지 간다 — 새 리비전 넷(`0029` ~ `0032`)은 칸 · 제약 · 표를 더하기만 한다(배포 메모 · 검증 결과는 CHANGELOG `## v2.5.66` · `## v2.5.64` · `## v2.5.63`). 운영은 v2.1.3에서 한 번에 올라가며 리비전 `0016`이 DB를 한 번 비웠고(문서 · 매핑 · 씨앗 묶음) `0024`가 아이콘 이름을 합쳤다(`docs/deploy/v3-0016.md`, 그 배포의 메모 · 검증 결과는 `docs/history/CHANGELOG-archive.md` `## v2.4.27` · `## v2.4.26`). 기능 이력은 `CHANGELOG.md`, 지금 진행은 `PROGRESS.md`. **운영 DB는 v2 첫 배포 때 사용자 결정(2026-12-03)으로 한 번 비운 뒤부터 다시 지울 수 없는 자료다**(개발 스택 :4444도 v2를 올리기 전에 한 번 비운다 — `docs/deploy/v2-reset.md`, 비우지 않은 옛 DB에서는 backend가 기동을 거절한다). 그 뒤로는 Alembic 리비전이 기존 행을 지우거나 바꾸면 사용자 승인을 받고 CHANGELOG 배포 메모에 굵게 적으며, 배포 전 백업(`docs/deploy/backup.md`)을 확인한다. 추천과 AI 순위는 합성 자료와 실사례 자료로 검증한다.
> **DB**: 로컬은 sqlite 파일(연결마다 `PRAGMA foreign_keys=ON`), 서버는 postgres. 스키마는 **Alembic**(backend 기동 때 head까지 자동 적용, v2 기준선 `0001`).
> **원칙**: 정하는 것은 사람이다 — 매핑에는 사람의 저장만 남고, 추천 · AI 순위 · "바뀌지 않음" 판정은 읽을 때 계산하거나 제안으로만 둔다. AI나 임베딩이 꺼져도 모든 화면과 Excel이 돈다. 서비스 안 검토 · 승인은 없다. AI는 사내 모델로만 부른다(외부 모델·MCP 금지) — 직원 실명·로그인 ID는 그 기능에 필요할 때 실어도 된다(사용자 결정 2026-11-26, 전에는 실명 금지). 공개 저장소라 실서버 IP·사내 호스트명·시크릿은 추적 파일에 넣지 않는다(`<server-ip>` 등). **실사례 문서(인계 `02-real-cases` · 실사례 docx · 정답표 · 템플릿)는 진짜 정보를 가린 자료라 다른 문서와 똑같이 쓴다** — 저장소 · 시험 · 커밋 · 아티팩트 · 개발 스택 어디든 (사용자 결정 2026-12-04).

## Commands

자주 쓰는 것만 bash로. PowerShell 병기·스크립트마다의 전제(DB·포트·env)·감사 옵션·배포 스크립트 검증은 [`docs/qa/verification-commands.md`](docs/qa/verification-commands.md).

```bash
# backend/ — 배포 런타임과 같은 Python 3.11 venv
python3.11 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m scripts.reset_db        # 로컬 데모 DB(backend/dev.db). 서버 실행 금지
.venv/bin/python -m scripts.seed_v2_demo   # 합성 묶음 둘(ko · en, owner qa.member에게 bundle.create 부여). 로컬 전용(AUTH_MODE=dev)
.venv/bin/python -m scripts.seed_v2_showcase   # 시연 묶음 하나(Batch · 찾기 · 트리 깊이 · 문단 조작, 끝에 장면별 숫자). 로컬 전용
AUTH_MODE=dev DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin .venv/bin/uvicorn app.main:app --reload --port 8777
.venv/bin/python -m pytest tests/ -q -n auto   # 작업자마다 DB 파일이 따로. 한 파일만 볼 때는 -n 없이, 고친 뒤 다시 볼 때는 --lf(지난번 실패만) — 전체는 커밋 전에 한 번
.venv/bin/ruff check app/ tests/
.venv/bin/alembic revision --autogenerate --rev-id "<다음 번호>" -m "<설명>"   # 생성물을 직접 검토
# frontend/
npm install && npm run dev                  # :3777, /api는 BACKEND_URL(기본 :8777)로 프록시
npm run build                               # 경고 0이어야 한다. next dev를 먼저 내린다
npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run   # 커밋 전 필수
# 브라우저 검증(npm i --no-save playwright-core, 시스템 Chrome): scripts/pw-smoke-sop.mjs · pw-smoke-baseline.mjs · pw-layout-audit.mjs · pw-overlap-audit.mjs · pw-contrast-audit.mjs · pw-manual-shots.mjs · pw-worst-scan.mjs(극단 자료 시드 위에서만)
# 평소(변경마다)는 고친 화면의 스모크만: QUIET=1 ONLY="bundles:" node scripts/pw-smoke-sop.mjs  (전체 스모크는 FULL=1 — 감사 넷과 함께 dev→main 전, 또는 공용 부품·API 층을 고쳤을 때만, 사용자 결정 2026-11-16. ONLY도 FULL도 없으면 실행기가 멈춘다)
# 스모크가 실패하면 고친 뒤 화면 전체가 아니라 실패한 단계만: scripts/dev-worktree.sh reset → QUIET=1 ONLY_FAILED=1 node scripts/pw-smoke-sop.mjs  (실패 단계 이름은 .dev/smoke-failed.txt)
scripts/dev-worktree.sh new <branch>        # 맥: 워크트리 + node_modules + 시드 스냅숏. 워크트리 안에서 up [포트] · reset(스모크 전 DB를 시드로) · down
node frontend/scripts/fake-ai-server.mjs    # 가짜 AI :9999(저장소 루트에서). 배선 확인용, 정확도 근거 아님
(cd backend && .venv/bin/python -m scripts.claude_ai_proxy)   # 로컬 Claude 중계 :9998(합성 자료만, 외부 API로 나감 — 키 ANTHROPIC_API_KEY). 답 품질 확인용
# dev 인증 = localStorage `sopa.devUser` / 헤더 `X-Dev-User`. 권한 차등은 DEV_ENFORCE_PERMISSIONS=true(dev.admin이 sysadmin)
```

## 일 크기에 맞는 절차

플러그인 스킬(superpowers 등)이 시키는 기본 절차보다 아래가 먼저다(사용자 결정 2026-11-17 — 하위 에이전트와 서버 기다리기가 시간의 대부분을 썼다).

- **작은 수정은 메인 세션이 직접** — 한 화면·한 모듈 안의 수정(스타일·문구·작은 기능·뻔한 버그)은 브레인스토밍·계획 문서·하위 에이전트 없이 바로 하고, 새 시험은 꼭 필요할 때만(관련 기존 시험은 돌린다). 설계 → 계획 → 하위 에이전트는 자료 구조·API 계약·권한·Alembic을 건드리거나 여러 모듈에 걸친 일에만.
- **검토는 브랜치 끝에 한 번** — 작업(task)마다 따로 검토를 띄우지 않고, `dev`에 합치기 전에 브랜치 전체 diff를 한 번.
- **브랜치는 한 문장으로 말할 수 있는 일 하나**(혼자 `dev`에 올라가도 화면에서 확인할 수 있는, 계획의 스텝 하나). 계획 때 스텝마다 브랜치 이름을 미리 적고, 끼어든 다른 일(다른 화면 개선·따로 설명할 리팩터링·옆에서 찾은 버그)은 따로 뺀다. 시험·문서를 뺀 diff가 약 1,000줄·파일 15개를 넘으면 둘로 나뉘는지 한 번 본다.
  - **차례로(기본)**: 스텝 브랜치 → 검토 → `dev` → 다음 스텝은 새 `dev`에서.
  - **모음 브랜치**: 스텝 하나만 올리면 화면이나 자료가 반쪽일 때만. `feat/<기능>`에서 `feat/<기능>-<n>-<이름>`을 따 스텝마다 그 diff만 검토해 합치고, 모음을 `dev`에 합칠 때는 다시 검토하지 않고 시험과 고친 화면 스모크만.
- **하위 에이전트는 서버·브라우저를 띄우지 않는다**(맡길 때 그렇게 적는다) — 고친 파일의 단위 시험과 lint·tsc까지. 스모크·감사·화면 확인은 메인 세션이 끝에 한 번, 고친 화면만, 떠 있는 서버를 그대로 쓴다.
- **하위 에이전트는 model을 늘 적는다** — 옮기기·찾기·기계적 고치기·시험 돌리기는 `sonnet`, 설계 판단이나 여러 파일의 뜻을 맞추는 일만 `opus`. 병렬은 동시에 2~3개까지.

## 신뢰 기반 — 교정은 검사로

같은 화면의 fix가 되풀이되지 않게 세운 검사: `frontend/src/source-rules.test.ts`·`frontend/effect-baseline.json`, `backend/tests/test_invariants.py`, `rule-cases.json` 대조(화면이 사본을 둔 규칙만 — 지금은 같은 글 정규화 하나), 편집 hook `.claude/hooks/lint-edited.sh`, 기능 맵 `docs/qa/feature-map.md`(사용자 결정 2026-11-19).

- **판정은 한 곳에** — 문단 열기 · 문단 조작 메뉴 · Step No. 꼴 · 같은 글 · 물려받기 · 바뀌지 않음 같은 판정은 서버 함수 하나만 두고, 화면은 서버가 계산해 보낸 값을 그린다(사본을 두지 않는다. 제품 명세 §3 G15).
- **같은 교정이나 같은 종류의 fix가 두 번째면 `/harden`** — 설계로 못 하게 → lint·타입·소스 검사 → 실행 검증 → 그래도 안 될 때만 산문 한 줄(왜 검사로 못 하는지와 함께). lint·시험 메시지에는 고치는 방법까지 적는다.
- **스모크 기대값을 낮추거나 단계를 빼서 통과시키지 않는다** — 필요하면 사용자 승인을 받고 커밋 메시지에 사유를 적는다.

## Architecture

모노레포, docker compose 프로젝트 `sop-archivist`의 서비스 5개를 nginx 뒤에 둔다: **proxy** nginx 1.27(`/api` → backend, 나머지 → frontend, 노출 `APP_PORT`, JSON · CSS · JS 응답은 gzip. X-Frame-Options·frame-ancestors를 붙이지 않는다 — Keycloak silent 갱신이 `/login`을 iframe으로 부른다) · **frontend** Next.js 16 · React 19 · Tailwind 4 · `oidc-client-ts`(UI 영어 기본 + 한국어, 라이트·다크) · **backend** Python 3.11 · FastAPI · SQLAlchemy(async) · Alembic · Pydantic · **db** PostgreSQL 16(`dbv-shared` 별칭 `sop-archivist-db`, db-viewer 읽기 전용) · **db-backup** 일간 05:00 KST `pg_dump -Fc` 14일 보존(`docs/deploy/backup.md`). 밤 작업은 같은 서버 bpm(03:30 · 04:00)과 30분씩 비켜 04:30 사용 기록 접기 → 05:00 백업 → 05:30 HR 동기화(사용자 결정 2026-12-12 — HR은 같은 n8n을 부른다).

**경계:** 브라우저 → `:7777` nginx → (Next.js | FastAPI) → PostgreSQL. 로컬은 Next rewrites가 `/api`를 `BACKEND_URL`로 넘긴다. 입력 검증은 backend API 경계. 인증은 Keycloak realm `ai-portal`의 public 클라이언트 `sop-archivist-frontend`, 주소는 `.env`(`docs/deploy/setup-once.md` A5).

**디렉터리:** `backend/`(앱·Alembic·시드 `scripts/`·tests) · `frontend/`(src/app·components·lib, `scripts/` 스모크·감사·가짜 AI) · `nginx/` · `scripts/db-backup.sh` · `ci/`(`deploy.sh`·`test-deploy.sh`, `.gitlab-ci.yml`이 부름) · `docs/`(인덱스 `docs/README.md`).

**세부 구조는 폴더별 CLAUDE.md에** — 그 폴더의 파일을 읽을 때 함께 실리고, 실리지 않은 채 그 폴더를 고치게 되면 먼저 직접 읽는다. 폴더 CLAUDE.md는 모듈마다 한두 줄과 불변식만 싣고, 줄 끝 `→ N`이 가리키는 긴 설명은 `docs/architecture/backend.md`·`frontend.md`의 N절에 있다(구조를 바꾸면 둘 다 같은 커밋에서). [`backend/CLAUDE.md`](backend/CLAUDE.md)(핵심 모듈·AI 층 불변식·한 곳에만 두는 판정, Python·설정 규칙을 불러옴) · [`frontend/CLAUDE.md`](frontend/CLAUDE.md)(핵심 구조·공통 부품·사용 설명서, TypeScript·식별자 규칙을 불러옴).

## 체크리스트 — 같이 움직여야 하는 곳

양쪽에 걸친 것만. 한쪽에만 걸리는 항목은 폴더 CLAUDE.md의 같은 이름 절.

- **새 권한(permission) — 3곳을 한 커밋에서:** backend `app/access/catalog.py` `PERMISSIONS` ↔ frontend `src/lib/access.ts` `PERMISSIONS`(같은 값·순서) ↔ i18n `permission.<key>`(en·ko). 키가 `permission.`으로 시작하면 메시지 키는 `permission.permission.manage`. 라우트는 `Depends(require_permission("<key>"))`(모르는 키는 import 때 `ValueError`). 카탈로그에서 뺀 키는 저장된 역할·부여에서 조용히 버려진다.
- **새 env — 3곳:** `app/settings.py` · `.env.example` · `docker-compose.yml` backend `environment:`(`VAR: ${VAR:-}`). backend에 `env_file`이 없어 compose에 빠지면 서버에서만 조용히 기본값이다. 빈 문자열이 기동을 죽이는 int/bool은 Settings 기본값과 같은 폴백. 시크릿 값은 어디에도 쓰지 않는다.
- **새 업무 규칙 거절 코드(`raise_rule`) = 프런트 문구:** `rule.<code>` en·ko를 같은 커밋에서(세부 사유는 `rule.<code>.<reason>`). 없으면 상태 코드 문구로 떨어진다 — backend `tests/test_invariants.py`가 코드마다 두 언어 문구가 있는지 본다.
- **As-is · To-be 손질 도구(줄 메뉴 Hide/Show 등 두 쪽에 다 있는 조작) — 한쪽을 고치면 다른 쪽도 같은 커밋에서, 판정은 공용 함수 하나·말·아이콘은 공용 부품 (사용자 결정 2026-12-10)**: 판정은 backend 문단 조작의 `app/sop/paragraph_edit.py` 한 곳(서버가 줄 · 문단마다 `can_*`를 보낸다), 화면은 두 기둥이 같은 나무 `components/assign/paragraph-tree.tsx`와 같은 메뉴 `paragraph-menu.tsx`(켜짐은 `lib/paragraph-model.ts` `menuItemsFor` 한 곳 — `source-rules` "paragraph edit verdicts" · "Assign columns"). 규칙 자체는 그대로다.
- **화면·동작·라벨을 바꾸면 사용 설명서(`frontend/public/manual/user-manual.md`)의 글도 같은 커밋에서** — backend만 고쳐 동작이 달라질 때도. 그림은 정식 업데이트 준비 때 바뀐 장면만(세부 `frontend/CLAUDE.md`, 설명서 버전 `docs/deploy/release.md`).

## Operations / Deployment

로컬(네이티브)과 서버(docker compose)가 달라, 아래를 어기면 로컬은 초록인데 서버에서 깨진다.

| 제약 | 반영 |
|---|---|
| **배포는 사내 GitLab 파이프라인만**(사용자 결정 2026-11-09) | 서버에서 직접 compose 하지 않는다. `.gitlab-ci.yml`(test 자동, `deploy-dev` dev push마다 자동·테스트를 기다리지 않음, `deploy-production` main 수동 ▶) → 배포 러너가 `ci/deploy.sh`로 `compose up -d --build`. `.env`는 서버 배포 폴더에만(가드 `AUTH_MODE=keycloak`·`BACKUP_DIR`, 스택마다 포트·별칭 대조). docker 호출은 빈 환경(`env -i`). `set -x`·`.env`/`compose config` 출력·`down`·`prune`·`--remove-orphans` 금지. 절차·복구 `docs/deploy/gitlab-runner.md` |
| 서버 71번, bpm 옆 | 별도 compose 스택·postgres. 포트 운영 **7777**·개발 **4444**(9900·9901·9910은 bpm). 개발 스택은 프로젝트 `sop-archivist-dev`, DB·배포 폴더·별칭이 따로, 백업 사이드카 없음 |
| 서버는 Docker Hub 차단 | 베이스 이미지는 bpm과 **같은 태그만**(`python:3.11-slim`·`node:24.22.1-alpine`·`nginx:1.27-alpine`·`postgres:16-alpine`), 바꾸면 amd64 tar 반입. Dockerfile에 `# syntax=` 금지. Docker 규칙 `rules/backend/docker.md`(Dockerfile·compose를 고치기 전에 읽는다) |
| 서버 빌드 때 외부 다운로드 금지(PyPI·npm만) | 글꼴은 저장소에(frontend `src/app/fonts/` `next/font/local`). 새 backend 의존성은 Python 3.11 linux x86_64 휠 확인 후. `numpy`는 `onnxruntime`이 들여오는 버전에 고정 |
| 배포 런타임 Python 3.11 | `backend/ruff.toml` `target-version = "py311"`(로컬 3.12 문법 사고, bpm) |
| backend에 `env_file` 없음 | 모든 backend env를 compose `environment:`에 매핑(위 체크리스트) |
| 서버는 평문 HTTP 원격 IP | `crypto.randomUUID`·`crypto.subtle`·Clipboard 불가 → `genId`·`copyText` 폴백. Keycloak PKCE는 선택(앱이 `crypto.subtle`이 있을 때만 켠다). 검증은 localhost가 아닌 LAN IP로 |
| 로그인 콜백 `<origin>/login` | Keycloak Valid redirect·post logout URIs `http://<server-ip>:7777/*`, Web origins `http://<server-ip>:7777` — 포트·도메인마다 등록 |
| 운영 DB에 dev 모드 금지(헤더를 믿고 가짜 직원·부서를 DB에 넣어 keycloak으로 바꿔도 남는다) | 운영 `.env` `AUTH_MODE=keycloak`(배포 스크립트가 거절). 개발 스택만 dev + `DEV_ENFORCE_PERMISSIONS=true`(사내 서버라 실제 문서를 올려도 된다 (사용자 결정 2026-12-04)). `scripts.reset_db` · `scripts.seed_v2_demo`도 서버 금지(`docs/deploy/setup-once.md` C절) |
| 옛 v1 DB에는 v2가 뜨지 않는다 | backend가 기동 때 DB의 표를 보고 v1 스키마면 `old v1 schema found …` 한 줄을 남기고 멈춘다(자료는 그대로). 이 문구가 아닌 Alembic 오류(코드보다 앞선 v2 리비전 — 이미지를 되돌린 경우)에는 DB를 비우지 않는다. 사람이 한 번 비운 뒤 다시 올린다 — `docs/deploy/v2-reset.md`. `ci/deploy.sh`는 DB를 비우지 않는다 |
| Alembic, 단일 워커 | 기동 때 `upgrade head` — Dockerfile에 `--workers` 금지. 모델을 바꾸면 리비전 필수(v2는 `0001` 기준선에 더하기만) |
| backend 메모리 2G | 업로드 파싱 자식이 최악 문서에서 ~660MiB를 더 쓴다. `memory: 2G`·`MALLOC_ARENA_MAX`·`SOP_PARSE_MEMORY_MB`(2048)를 낮추지 않는다(자식 `RLIMIT_AS`는 `MALLOC_ARENA_MAX=2`와 함께일 때만 충분). 동시 파싱 최대 2(`docs/qa/2026-11-sop-parse-dependencies.md`) |
| 백업 폴더 `0755` · 덤프 `0644`(사용자 결정 2026-12-12 — 긴급 복구용, 서버 계정 = 관리자) | 덤프에 직원 전 행·SOP 원문(대외비). backend는 읽기 전용 마운트로 목록 · 받기만(관리 Batch jobs, `backup.manage`), **Back up now**는 `batch_job_runs` 요청 줄을 사이드카가 집는다(`docs/deploy/backup.md` §2.5). 오프서버 · 받은 사본도 사적으로. db-viewer는 `dbviewer_ro`로만 — SOP 원문 표까지 조회 공개(사용자 결정), `login_records` 제외·`document_files` 미리보기 금지(`docs/deploy/db-viewer-readonly.md`) |
| 줄바꿈 | `.gitattributes` `* text=auto eol=lf`(ps1/bat/cmd만 CRLF) |
| 로컬 검증 PC는 Windows·Docker 없음, 맥은 3000/8000을 db-viewer가 점유 | 로컬 명령은 bash·PowerShell 병기(문서), 로컬 DB는 sqlite, dev 포트 frontend **3777**·backend **8777** |
| 공개 저장소 `Nocharm/sop-archivist` | 실서버 IP·사내 호스트명은 플레이스홀더(회사명·사설 대역은 유지, bpm과 같음), 시크릿·`.env`는 추적 금지. 시험·데모 문서는 합성(`SYNTHETIC_`)이든 가린 실사례든 된다 (사용자 결정 2026-12-04) |

## Lessons — 시행착오 방지

`docs/lessons/`(인덱스 [`docs/lessons/README.md`](docs/lessons/README.md)). **프런트 화면이나 검증 스크립트를 건드리기 전에 해당 문서를 먼저 읽는다.**

- [`react-ts-patterns.md`](docs/lessons/react-ts-patterns.md) — useCallback deps TDZ, `useEffectEvent`(§7)·`<Activity>`(§8), 이펙트 안 setState, Tailwind display 이중 지정.
- [`browser-verification.md`](docs/lessons/browser-verification.md) — Playwright + 시스템 Chrome, **dev DB 오염 함정**, 폴더마다 `next dev` 하나, 평문 HTTP는 localhost에서 재현 안 됨, 글자 대비 감사.
- [`ui-review.md`](docs/lessons/ui-review.md) — **극단 자료에서만 무너지는 표**, 처방은 화면에 주입해 잰 뒤, grid `minmax(0, 1fr)`, 줄 끝 단추는 흐리게.
- [`git-operations.md`](docs/lessons/git-operations.md) — 강제 푸시 전에 **같은 폴더의 다른 세션부터 확인, lease에 예상 해시**, zsh는 변수를 단어로 나누지 않는다.
- [`remote-sessions.md`](docs/lessons/remote-sessions.md) — 클라우드 세션 파일 전송은 비동기(체크섬), 다른 경로로 마운트된 워크트리를 prune하지 않는다.

---

## Rules

@rules/guidelines.md
@rules/common/conventions.md
@rules/common/git.md
@rules/common/documentation.md

**필요할 때 읽는 것**(세션마다 싣지 않는다): 언어·폴더 규칙은 폴더 CLAUDE.md가 불러온다 — `rules/languages/python.md`·`rules/backend/config.md`는 `backend/CLAUDE.md`, `rules/languages/typescript.md`·`rules/frontend/identifiers.md`는 `frontend/CLAUDE.md`. Docker는 `rules/backend/docker.md`(Dockerfile·compose를 고치기 전에), 동기화 점검은 `rules/backend/sync-checklist.md`(`/sync`·`/sync-all` 때), 정식 업데이트·급한 수정·문서 정리는 `docs/deploy/release.md`(`/release`).
