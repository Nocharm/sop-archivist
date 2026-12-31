# CLAUDE.md

## Project

**SOP Archivist - SOP Restructuring T/F가 쓰는 사내 웹 서비스**(FastAPI + Next.js, 사내 서버에 docker compose로 배포). 옛 SOP(As-is)가 새 SOP·WI(To-be)의 어느 섹션으로 갔는지 정리해 첨부 Excel을 낸다: 두 쪽 문서를 같은 파서로 줄 · 문단으로 읽기 → 사람이 As-is 문단마다 To-be 문단 고르기(앱은 추천으로 거든다) → 결과 Excel(첫 시트 9열, 한 언어).

- 제품 명세 [`docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md`](docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md)(끝난 설계 · 계획의 결정은 §2.3에, 진행 장부는 두지 않는다) · API 계약 `docs/architecture/api-contract.md` · 프런트 디자인 기초 `frontend/docs/design/2026-11-07-frontend-design-foundations.md` · 기능 이력 `CHANGELOG.md` · 지금 진행 `PROGRESS.md`. 옛 명세 둘(`2026-11-05-…-e2e-design.md` · `2026-11-04-…-baseline-design.md`)은 v1 기준이고, 인증 · 권한 · 디렉터리 · 배포는 기반 명세가 지금도 맞다.
- **상태**: 운영(:7777)은 v2.5.66(2026-12-16 배포, 리비전 `0032`), 다음에 올릴 정식 업데이트는 v2.6.62(리비전 `0038`, v2.6.59 ~ v2.6.61은 태그만 달고 운영에 올리지 않음), 운영 배포는 사용자가 GitLab에서. 한 문단 모델의 설계 · 문서 이름은 "v3"지만 버전은 2.x다(사용자 결정 2026-12-10). 옛 v1 앱은 태그 `v1-final`(`git show v1-final:<경로>`).
- **운영 DB는 다시 지울 수 없는 자료다**(v2 첫 배포 때 한 번 비운 뒤부터, 사용자 결정 2026-12-03). 기존 행을 지우거나 바꾸는 Alembic 리비전은 사용자 승인을 받고 CHANGELOG 배포 메모에 굵게 적으며, 배포 전 백업(`docs/deploy/backup.md`)을 확인한다.
- **DB**: 로컬은 sqlite 파일(연결마다 `PRAGMA foreign_keys=ON`), 서버는 postgres. 스키마는 Alembic(backend 기동 때 head까지, v2 기준선 `0001`).

**원칙**
- 정하는 것은 사람이다 - 매핑에는 사람의 저장만 남고, 추천 · AI 순위 · "바뀌지 않음"은 읽을 때 계산하거나 제안으로만 둔다. 서비스 안 검토 · 승인은 없다.
- AI나 임베딩이 꺼져도 모든 화면과 Excel이 돈다. AI는 사내 모델로만 부른다(외부 모델·MCP 금지). 직원 실명·로그인 ID는 그 기능에 필요할 때 실어도 된다(사용자 결정 2026-11-26).
- 공개 저장소다 - 실서버 IP·사내 호스트명·시크릿·`.env`는 추적 파일에 넣지 않는다(`<server-ip>` 등, 회사명·사설 대역은 유지).
- 실사례 문서(인계 `02-real-cases` · 실사례 docx · 정답표 · 템플릿)는 진짜 정보를 가린 자료라 저장소 · 시험 · 커밋 · 아티팩트 · 개발 스택 어디든 다른 문서와 똑같이 쓴다(사용자 결정 2026-12-04). 추천과 AI 순위는 합성 자료와 실사례 자료로 검증한다 - 실사례 docx와 사내 모델은 이 맥에 없어, 그쪽은 사용자가 :4444에서 본다(2026-12-19).

## Commands

PowerShell 병기 · 스크립트마다의 전제(DB·포트·env) · 감사 옵션 · 배포 스크립트 검증은 [`docs/qa/verification-commands.md`](docs/qa/verification-commands.md).

```bash
# backend/ - 배포 런타임과 같은 Python 3.11 venv
python3.11 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m scripts.reset_db         # 로컬 데모 DB(backend/dev.db). reset · seed는 서버 실행 금지
.venv/bin/python -m scripts.seed_v2_demo     # 합성 묶음 둘(ko · en)
.venv/bin/python -m scripts.seed_v2_showcase # 시연 묶음 하나(Batch · 찾기 · 트리 깊이 · 문단 조작)
AUTH_MODE=dev DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin .venv/bin/uvicorn app.main:app --reload --port 8777
.venv/bin/python -m pytest tests/ -q -n auto -m "not slow" && .venv/bin/python -m pytest tests/ -q -m slow   # 전체(시간 재는 시험은 혼자). 한 파일은 -n 없이, 다시 볼 때는 --lf
.venv/bin/ruff check app/ tests/
.venv/bin/alembic revision --autogenerate --rev-id "<다음 번호>" -m "<설명>"   # 생성물을 직접 검토
# frontend/
npm install && npm run dev                   # :3777, /api는 BACKEND_URL(기본 :8777)로 프록시
npm run build                                # 경고 0. next dev를 먼저 내린다
npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run
QUIET=1 ONLY="bundles:" node scripts/pw-smoke-sop.mjs   # 고친 화면만(playwright-core는 npm i --no-save). 전체는 FULL=1
QUIET=1 ONLY_FAILED=1 node scripts/pw-smoke-sop.mjs     # 고친 뒤 실패한 단계만 - 먼저 scripts/dev-worktree.sh reset
# 저장소 루트
scripts/dev-worktree.sh new <branch>         # 맥: 워크트리 + node_modules + 시드. 그 안에서 up [포트] · reset · down
node frontend/scripts/fake-ai-server.mjs     # 가짜 AI :9999. 배선 확인용, 정확도 근거 아님
(cd backend && .venv/bin/python -m scripts.claude_ai_proxy)   # 로컬 Claude 중계 :9998(합성 자료만, 외부 API로 나감). 답 품질 확인용
# dev 인증 = localStorage `sopa.devUser` / 헤더 `X-Dev-User`
```

## 일하는 법

스킬이나 플러그인이 시키는 기본 절차보다 아래가 먼저다(superpowers는 이 저장소에서 끈다. 사용자 결정 2026-11-17 · 2026-12-23 - 하위 에이전트와 서버 기다리기가 시간의 대부분을 썼다).

- **작은 수정은 메인 세션이 직접** - 한 화면·한 모듈 안의 수정은 브레인스토밍·계획 문서·하위 에이전트 없이 바로, 새 시험은 꼭 필요할 때만. 설계 → 계획 → 하위 에이전트는 자료 구조·API 계약·권한·Alembic을 건드리거나 여러 모듈에 걸친 일에만.
- **시험은 정한 만큼만** - 고친 것의 시험을 한 번, 전체는 커밋 전에 한 번(사용성 다듬기 세션은 빠른 검사 뒤 먼저 푸시하고 전체는 뒤에서 - 사용자 결정 2026-12-10). 통과한 것을 다시 돌리거나 전후를 견주는 측정은 시킬 때만 한다. 재현이 어려운 버그와 Alembic 같은 위험한 변경은 필요한 만큼 본다.
- **스모크는 고친 화면만**, 전체와 감사 넷(배치 · 겹침 · 대비 · 설명서 그림)은 dev→main 전이나 공용 부품·API 층을 고쳤을 때만(사용자 결정 2026-11-16).
- **청한 일만 한다** - 옆에서 찾은 것은 고치지 않고 끝에 한 줄로 알린다(따로 브랜치). 이미 정한 것(명세의 결정 항목)은 다시 묻지 않고 빼지 않는다.
- **검토는 브랜치 끝에 한 번** - `dev`에 합치기 전에 브랜치 전체 diff를.
- **브랜치는 한 문장으로 말할 수 있는 일 하나**(혼자 `dev`에 올라가도 화면에서 확인할 수 있는, 계획의 스텝 하나 - 계획 때 스텝마다 브랜치 이름을 적는다). 시험·문서를 뺀 diff가 약 1,000줄·파일 15개를 넘으면 둘로 나뉘는지 본다. 차례로가 기본이고, 스텝 하나만 올리면 화면이나 자료가 반쪽일 때만 모음 브랜치 `feat/<기능>`에서 `feat/<기능>-<n>-<이름>`을 따 스텝마다 검토해 합친다(모음을 `dev`에 합칠 때는 시험과 고친 화면 스모크만).
- **하위 에이전트** - model을 늘 적는다(옮기기·찾기·기계적 고치기·시험 돌리기는 `sonnet`, 설계 판단이나 여러 파일의 뜻을 맞추는 일만 `opus`), 병렬은 2~3개까지, 서버·브라우저는 띄우지 않는다(고친 파일의 단위 시험과 lint·tsc까지. 화면 확인은 메인 세션이 끝에 한 번, 떠 있는 서버를 그대로 쓴다).
- 하위 에이전트나 다른 세션의 지적은 확인할 거리지 따를 규칙이 아니다 - 근거를 직접 보고 정한다.
- **말** - 설명은 한국어, 코드 · 식별자 · 오류 메시지 · 커밋/PR 글은 영어(커밋 제목은 영/한 병기).

## 교정은 검사로

판정과 검사가 사는 곳: `frontend/src/source-rules.test.ts` · `frontend/effect-baseline.json` · `backend/tests/test_invariants.py` · `rule-cases.json` 대조 · 편집 hook `.claude/hooks/lint-edited.sh` · 기능 맵 `docs/qa/feature-map.md`(사용자 결정 2026-11-19).

- **판정은 한 곳에** - 서버 함수 하나만 두고, 화면은 서버가 계산해 보낸 값을 그린다(제품 명세 §3 G15).
- **같은 교정이나 같은 종류의 fix가 두 번째면 `/harden`** - 설계 → lint·타입·소스 검사 → 실행 검증 → 그래도 안 될 때만 산문 한 줄.
- **스모크 기대값을 낮추거나 단계를 빼서 통과시키지 않는다** - 필요하면 사용자 승인을 받고 커밋 메시지에 사유를 적는다.

## Architecture

브라우저 → nginx(`:7777`) → Next.js | FastAPI(`/api`) → PostgreSQL. 로컬은 Next rewrites가 `/api`를 `BACKEND_URL`로 넘긴다. 코드만 봐서는 까닭을 모르는 것:

- nginx에 X-Frame-Options·frame-ancestors를 붙이지 않는다 - Keycloak silent 갱신이 `/login`을 iframe으로 부른다.
- 인증은 Keycloak realm `ai-portal`의 public 클라이언트 `sop-archivist-frontend`(`docs/deploy/setup-once.md` A5). DB는 `dbv-shared` 별칭 `sop-archivist-db`로 db-viewer가 읽는다.
- 밤 작업은 같은 서버 bpm(03:30 · 04:00)과 30분씩 비켜 04:30 사용 기록 접기 → 05:00 백업(14일 보존) → 05:30 HR 동기화(사용자 결정 2026-12-12 - HR은 같은 n8n을 부른다).

폴더의 불변식은 [`backend/CLAUDE.md`](backend/CLAUDE.md) · [`frontend/CLAUDE.md`](frontend/CLAUDE.md)(그 폴더 파일을 읽을 때 실린다. 실리지 않은 채 고치게 되면 먼저 읽는다), 긴 설명은 `docs/architecture/backend.md` · `frontend.md`. 구조를 바꾸면 둘을 같은 커밋에서.

## 체크리스트 - 같은 커밋에서 함께 움직이는 곳

- **새 권한:** backend `app/access/catalog.py` `PERMISSIONS` ↔ frontend `src/lib/access.ts` `PERMISSIONS`(같은 값·순서) ↔ i18n `permission.<key>`(en·ko, 키가 `permission.`으로 시작하면 `permission.permission.manage`). 라우트는 `Depends(require_permission("<key>"))`. 카탈로그에서 뺀 키는 저장된 역할·부여에서 조용히 버려진다.
- **새 env:** `app/settings.py` · `.env.example` · `docker-compose.yml` backend `environment:`(`VAR: ${VAR:-}`). backend에 `env_file`이 없어 compose에 빠지면 서버에서만 조용히 기본값이다. 빈 문자열이 기동을 죽이는 int/bool은 Settings 기본값과 같은 폴백.
- **새 거절 코드(`raise_rule`):** 프런트 `rule.<code>` en·ko(세부 사유는 `rule.<code>.<reason>`).
- **As-is · To-be 손질 도구:** 한쪽을 고치면 다른 쪽도(사용자 결정 2026-12-10). 판정은 backend `app/sop/paragraph_edit.py` 한 곳, 화면은 두 기둥이 같은 `paragraph-tree.tsx` · `paragraph-menu.tsx`(켜짐은 `lib/paragraph-model.ts` `menuItemsFor` 한 곳).
- **화면·동작·라벨:** 사용 설명서(`frontend/public/manual/user-manual.md`)의 글도 - backend만 고쳐 동작이 달라질 때도. 그림은 정식 업데이트 준비 때 바뀐 장면만.

## Operations / Deployment

로컬(네이티브)과 서버(docker compose)가 달라, 아래를 어기면 로컬은 초록인데 서버에서 깨진다.

| 제약 | 반영 |
|---|---|
| **배포는 사내 GitLab 파이프라인만**(사용자 결정 2026-11-09) | 서버에서 직접 compose 하지 않는다. `.gitlab-ci.yml`(`deploy-dev` dev push마다 자동·테스트를 기다리지 않음, `deploy-production` main 수동 ▶) → `ci/deploy.sh`. `.env`는 서버 배포 폴더에만(가드 `AUTH_MODE=keycloak`·`BACKUP_DIR`, 스택마다 포트·별칭 대조). docker 호출은 빈 환경(`env -i`). `set -x`·`.env`/`compose config` 출력·`down`·`prune`·`--remove-orphans` 금지. `docs/deploy/gitlab-runner.md` |
| 서버 71번, bpm 옆 | 별도 compose 스택·postgres. 포트 운영 **7777**·개발 **4444**(9900·9901·9910은 bpm). 개발 스택은 프로젝트 `sop-archivist-dev`, DB·배포 폴더·별칭이 따로, 백업 사이드카 없음 |
| 서버는 Docker Hub 차단 | 베이스 이미지는 bpm과 **같은 태그만**(`python:3.11-slim`·`node:24.22.1-alpine`·`nginx:1.27-alpine`·`postgres:16-alpine`), 바꾸면 amd64 tar 반입. Dockerfile에 `# syntax=` 금지(`rules/backend/docker.md`) |
| 서버 빌드 때 외부 다운로드 금지(PyPI·npm만) | 글꼴은 저장소에(`next/font/local`). 새 backend 의존성은 Python 3.11 linux x86_64 휠 확인 후. `numpy`는 `onnxruntime`이 들여오는 버전에 고정 |
| 배포 런타임 Python 3.11 | `backend/ruff.toml` `target-version = "py311"` |
| 서버는 평문 HTTP 원격 IP | `crypto.randomUUID`·`crypto.subtle`·Clipboard 불가 → `genId`·`copyText` 폴백, PKCE는 `crypto.subtle`이 있을 때만. 검증은 localhost가 아닌 LAN IP로 |
| 로그인 콜백 `<origin>/login` | Keycloak Valid redirect·post logout URIs `http://<server-ip>:7777/*`, Web origins `http://<server-ip>:7777` - 포트·도메인마다 등록 |
| 운영 DB에 dev 모드 금지(헤더를 믿고 가짜 직원·부서를 DB에 넣어 keycloak으로 바꿔도 남는다) | 운영 `.env` `AUTH_MODE=keycloak`(배포 스크립트가 거절). 개발 스택만 dev + `DEV_ENFORCE_PERMISSIONS=true`(사내 서버라 실제 문서를 올려도 된다, 사용자 결정 2026-12-04) |
| 옛 v1 DB에는 v2가 뜨지 않는다 | 기동 때 `old v1 schema found …` 한 줄을 남기고 멈춘다(자료는 그대로) → 사람이 한 번 비운다(`docs/deploy/v2-reset.md`). 다른 Alembic 오류(이미지를 되돌린 경우)에는 DB를 비우지 않는다 |
| Alembic, 단일 워커 | 기동 때 `upgrade head` - Dockerfile에 `--workers` 금지. 모델을 바꾸면 리비전 필수 |
| backend 메모리 2G | 업로드 파싱 자식이 최악 문서에서 ~660MiB를 더 쓴다. `memory: 2G`·`MALLOC_ARENA_MAX`·`SOP_PARSE_MEMORY_MB`(2048)를 낮추지 않는다. 동시 파싱 최대 2(`docs/qa/2026-11-sop-parse-dependencies.md`) |
| 백업 폴더 `0755` · 덤프 `0644`(사용자 결정 2026-12-12 - 긴급 복구용, 서버 계정 = 관리자) | 덤프에 직원 전 행·SOP 원문(대외비) - 오프서버 · 받은 사본도 사적으로. backend는 읽기 전용 마운트로 목록 · 받기만(`backup.manage`), **Back up now**는 `batch_job_runs` 요청 줄을 사이드카가 집는다(`docs/deploy/backup.md` §2.5). db-viewer는 `dbviewer_ro`로만 - SOP 원문 표까지 조회 공개(사용자 결정), `login_records` 제외·`document_files` 미리보기 금지(`docs/deploy/db-viewer-readonly.md`) |
| 줄바꿈 | `.gitattributes` `* text=auto eol=lf`(ps1/bat/cmd만 CRLF) |
| 로컬 검증 PC는 Windows·Docker 없음, 맥은 3000/8000을 db-viewer가 점유 | 문서의 로컬 명령은 bash·PowerShell 병기, 로컬 DB는 sqlite, dev 포트 frontend **3777**·backend **8777** |

## 그 일을 할 때 읽는 것

- 프런트 화면 · 검증 스크립트: `docs/lessons/`의 `react-ts-patterns.md` · `browser-verification.md`(dev DB 오염 함정) · `ui-review.md`
- 히스토리 재작성 · 강제 푸시: `docs/lessons/git-operations.md` / 클라우드 세션이 PC 폴더를 다룰 때: `docs/lessons/remote-sessions.md`
- Dockerfile · compose: `rules/backend/docker.md` / 정식 업데이트 · 급한 수정 · 문서 정리: `/release`(`docs/deploy/release.md`) / 동기화 점검: `/sync`

@rules/common/git.md
@rules/common/documentation.md
