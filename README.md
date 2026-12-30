# SOP Archivist

SOP Restructuring T/F가 쓰는 사내 웹 서비스 (FastAPI + Next.js, 사내 서버에 docker compose로 배포). 사용자는 전 부서의 SOP 담당자다.

옛 SOP(As-is)가 새 SOP·WI(To-be)의 **어느 섹션으로 갔는지** 정리해 첨부 Excel을 내는 일을 돕는다.

1. **As-is 쪼개기** — 올린 As-is 문서(DOCX)를 줄로 쪼개고 번호 묶음으로 묶는다.
2. **섹션 매핑** — 올린 To-be 문서를 섹션 나무로 읽고, 사람이 묶음마다 섹션을 고른다. 앱은 추천으로 거든다(정하는 것은 사람이다).
3. **결과 Excel** — 첫 시트 9열에, 묶음을 만들 때 고른 한 언어로 낸다. 검토는 서비스 밖에서 한다.

현재 **v2.6.61**(고친 파일로 바꾸기 · 여러 To-be를 한 행으로 · 결과 표의 칸에서 바로 쓰기 · Step No. 단계 · 문단과 줄 섞어 고르기 · Bundle 초기화 정식 업데이트, 2026-12-31 — 버전별 변경은 [`CHANGELOG.md`](CHANGELOG.md)). 기반(**사내 로그인(Keycloak)·직원 디렉터리(HR 웹훅 동기화)·사내 AI 연결·표 기반 권한 체계·관리 화면·DB 자동 백업**) 위에 묶음(Bundle) · 문서 올리기(As-is · To-be를 같은 파서로 줄 · 문단으로 읽기, 고친 파일로 바꾸기) · 배정(추천(줄까지) · AI 보조 순위 · Batch(Same · Similar) · 여럿:여럿 짝 보내기 · Redo · 찾기와 뜻으로 찾기 · 두 쪽 같은 문단 조작 · 표/그림 오브젝트 · 줄 단위 매핑 · Change summary와 Justification · To-be에만 있는 내용 · 연습(스물한 장면)) · Bundle 초기화(세 단계 · 되돌리기) · 9열 Excel(미리보기 칸에서 바로 쓰기) · 설명서에 묻기(지금 화면을 함께 보내 묻기)가 있고, 관리 쪽에 사용 현황 · 백업 받기 · 앱 안 공지 · 업데이트 기록 · AI 모델 고르기가 있다. 문장마다 잇고 서비스 안에서 검토하던 옛 앱(v1.7.29까지)은 태그 `v1-final`에 남아 있다. 제품 명세: [`docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md`](docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md).

## 로컬 실행 (Docker 없이)

로컬 DB는 sqlite 파일(`backend/dev.db`)이라 설정 없이 뜬다. 백엔드는 배포 런타임과 같은 Python 3.11, 프런트는 Node 24를 쓴다. 포트는 backend **8777**, frontend **3777**이다.

```bash
# === bash (macOS/Linux) ===
# 1) backend (backend/ 에서)
python3.11 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m scripts.reset_db                     # 데모 DB(dev 직원·부서·데모 권한) 만들기 — 옛 v1 dev.db면 비우고 다시 만든다
.venv/bin/python -m scripts.seed_v2_demo                 # 합성 묶음 둘(ko · en) + qa.member에게 묶음 만들기 권한
.venv/bin/python -m scripts.seed_v2_showcase             # (선택) 시연 묶음 하나 — Batch · 찾기 · 트리 깊이 · 두 쪽 문단 조작
AUTH_MODE=dev DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin .venv/bin/uvicorn app.main:app --reload --port 8777

# 2) frontend (frontend/ 에서, 다른 터미널)
npm install
npm run dev                                              # http://localhost:3777
```

```powershell
# === PowerShell (Windows) ===
# 1) backend (backend\ 에서)
py -3.11 -m venv .venv; .venv\Scripts\pip install -r requirements-dev.txt
.venv\Scripts\python -m scripts.reset_db
.venv\Scripts\python -m scripts.seed_v2_demo
.venv\Scripts\python -m scripts.seed_v2_showcase
$env:AUTH_MODE="dev"; $env:DEV_ENFORCE_PERMISSIONS="true"; $env:APP_SYSADMINS="dev.admin"; .venv\Scripts\uvicorn app.main:app --reload --port 8777

# 2) frontend (frontend\ 에서, 다른 터미널)
npm install
npm run dev
```

브라우저에서 `http://localhost:3777`을 열면 dev 모드 로그인 화면에서 데모 사용자를 고를 수 있다(`dev.admin`은 시스템 관리자). 권한 차등은 사용자를 바꿔 가며 본다. 검증 명령(테스트·린트·빌드·브라우저 스모크·감사)과 가짜 AI 서버는 [`docs/qa/verification-commands.md`](docs/qa/verification-commands.md)에 있다(bash·PowerShell).

> `reset_db`는 모든 테이블을 지우고 다시 만드는 **로컬 전용** 스크립트다. 서버에서 실행하지 않는다.

### 데모 묶음 (로컬 전용, 운영 DB 금지)

`scripts.seed_v2_demo`는 합성 묶음 둘(`SYNTHETIC …`, 출력 언어 ko 하나 · en 하나)을 만든다. owner는 `qa.member`, editor는 `qa.lead`(dev 사용자)이고, `qa.member`에게 `bundle.create`를 직접 부여해 권한 판정을 켠 서버에서도 **New bundle**을 쓸 수 있다. 같은 제목의 묶음이 이미 있으면 건너뛰므로 다시 돌려도 된다. `AUTH_MODE=dev`가 아니면 아무것도 만들지 않고 멈춘다. 문서와 매핑은 그 기능이 들어오는 대로 시드에 더한다. 실제 SOP 원문 · 정답표 · 회사 템플릿은 저장소와 개발 스택에 넣지 않는다.

```bash
# === bash (macOS/Linux) ===
# API 문서(OpenAPI): backend를 띄운 뒤 http://localhost:8777/docs. 호출은 dev 헤더로 — curl -H "X-Dev-User: qa.member" http://localhost:8777/api/bundles
```

```powershell
# === PowerShell (Windows) ===
# API 문서(OpenAPI): backend를 띄운 뒤 http://localhost:8777/docs. 호출은 dev 헤더로 — Invoke-RestMethod -Headers @{"X-Dev-User"="qa.member"} http://localhost:8777/api/bundles
```

> 옛 v1 DB로는 backend가 뜨지 않는다(`old v1 schema found …`). 로컬은 `scripts.reset_db`가 비우고, 서버는 [`docs/deploy/v2-reset.md`](docs/deploy/v2-reset.md)대로 한 번 비운다.

### AI·임베딩 서버 (선택)

AI는 사내 채팅 모델(`AI_*`)과 별개의 사내 임베딩 모델(`EMBED_*`, OpenAI 호환 `/embeddings`)을 쓴다. 둘 다 기본은 꺼짐이고, 꺼져 있어도 모든 화면과 Excel이 돈다(추천은 글자 겹침만으로 나온다). SOP 원문은 이 두 주소로만 나간다. 값과 설명은 [`.env.example`](.env.example)이 전체 목록이고, 시크릿(`*_API_TOKEN`)은 커밋하지 않는다.

| 키 | 뜻 |
|---|---|
| `AI_ENABLED` / `AI_BASE_URL` / `AI_API_TOKEN` / `AI_MODEL` | 채팅 모델. 배정 화면의 AI 보조 순위(`AI_SECTION_RANK_ENABLED`도 켜야 돈다, AI가 긴 섹션의 줄까지 고르는 것은 `AI_SECTION_RANK_LINES_ENABLED` — 기본 꺼짐)와 **Write with AI**, 관리 화면의 연결 점검과 사내 AI로 부여 읽기가 쓴다. 모델을 여럿 두려면 `AI_ENDPOINTS`에 적고 관리 › AI에서 기능마다 고른다 |
| `EMBED_ENABLED` / `EMBED_BASE_URL` / `EMBED_API_TOKEN` / `EMBED_MODEL` | 임베딩 모델(한국어 · 영어 다국어). 배정 화면의 뜻으로 찾기(Meaning)가 쓴다 — 답하지 않으면 그 기능만 꺼진다 |

로컬에서 배선만 확인할 때는 가짜 AI 서버(`frontend/scripts/fake-ai-server.mjs`)를 쓴다. 명령은 [`docs/qa/verification-commands.md`](docs/qa/verification-commands.md)에 있고, 응답이 고정이라 정확도의 근거가 아니다. 답의 질까지 보려면 로컬 Claude 중계(`backend/scripts/claude_ai_proxy.py`, 합성 자료 전용 — 요청이 Anthropic API로 나간다)를 같은 문서대로 띄운다.

## 서버 배포

서버(사내 71번)에는 **사내 GitLab 파이프라인으로만 배포한다**(접속 `http://<server-ip>:7777`). 서버에서 `git pull`·`docker compose up`을 손으로 치지 않는다. 작업은 `dev` 브랜치에서 하고, 사내 GitLab에 `git push gitlab dev` 하면 테스트를 기다리지 않고 개발 스택(`http://<server-ip>:4444`)에 바로 올라간다. 확인이 끝나 `dev`를 `main`에 합친 뒤 `git push gitlab main`(+ 태그) 하면 테스트가 자동으로 돌고, `deploy-production`의 ▶가 운영 스택을 올린다(`.gitlab-ci.yml`, `ci/deploy.sh`, 두 스택: [`gitlab-runner.md`](docs/deploy/gitlab-runner.md) 9절). 처음 세울 때는 [`setup-once.md`](docs/deploy/setup-once.md)를 순서대로, 이후 배포는 [`deploy.md`](docs/deploy/deploy.md)를 따른다.

| 문서 | 내용 |
|---|---|
| [`docs/deploy/gitlab-runner.md`](docs/deploy/gitlab-runner.md) | GitLab 프로젝트 설정, 러너 두 개(테스트·배포) 등록, 배포 폴더, 평소 흐름, 되돌리기, 비상 수동 경로, 개발 스택(:4444) |
| [`docs/deploy/setup-once.md`](docs/deploy/setup-once.md) | 최초 1회 셋업 — `.env`, Keycloak 클라이언트, 첫 기동, 첫 HR 동기화, 권한 위임 |
| [`docs/deploy/deploy.md`](docs/deploy/deploy.md) | 매 배포 절차(파이프라인 ▶), 헬스체크, 트러블슈팅, 롤백 |
| [`docs/deploy/backup.md`](docs/deploy/backup.md) | 일간 DB 백업 정책과 복구 |
| [`docs/deploy/db-viewer-readonly.md`](docs/deploy/db-viewer-readonly.md) | db-viewer 읽기 전용 연결 |

## 디렉터리 구조

```
backend/    # FastAPI 앱(app/, 섹션 매핑 코어는 app/sop/), Alembic 마이그레이션(alembic/, v2 기준선 0001), 로컬 시드·합성 DOCX 부품(scripts/), tests/
frontend/   # Next.js 앱(src/app 라우트, src/components, src/lib), scripts/ = 브라우저 스모크·감사·가짜 AI
nginx/      # 앱 리버스 프록시 설정
scripts/    # db-backup.sh (백업 사이드카)
ci/         # deploy.sh(GitLab 배포 Job 본체) · test-deploy.sh(가짜 docker로 배포 스크립트 검증)
docs/       # 문서 인덱스 docs/README.md — deploy/(배포 런북), qa/(검증 명령·감사), lessons/(시행착오), superpowers/(설계 명세·계획), history/(지난 PROGRESS·CHANGELOG)
docker-compose.yml   # proxy · frontend · backend · db · db-backup
.gitlab-ci.yml       # 사내 GitLab: test 3개 자동, deploy-dev 자동(dev, 테스트를 기다리지 않음), deploy-production 수동(main)
```

## 문서

- 문서 인덱스: [`docs/README.md`](docs/README.md)
- 설계 명세: [`섹션 매핑 v2 설계`](docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md)(제품), [`기반 세팅 설계`](docs/superpowers/specs/2026-11-04-sop-archivist-baseline-design.md)(인증 · 권한 · 배포), 옛 v1 제품 명세 [`SOP 재구성 End-to-End 설계`](docs/superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md)
- 파싱 의존성·메모리 실측: [`docs/qa/2026-11-sop-parse-dependencies.md`](docs/qa/2026-11-sop-parse-dependencies.md), 프런트 디자인 기초: [`frontend/docs/design/2026-11-07-frontend-design-foundations.md`](frontend/docs/design/2026-11-07-frontend-design-foundations.md)
- 프런트와 맞춘 API 계약(v2): [`docs/architecture/api-contract.md`](docs/architecture/api-contract.md), v2로 올리기 전 DB 비우기: [`docs/deploy/v2-reset.md`](docs/deploy/v2-reset.md)
- 작업 가이드(명령·구조·체크리스트): [`CLAUDE.md`](CLAUDE.md)(backend·frontend 세부는 [`backend/CLAUDE.md`](backend/CLAUDE.md)·[`frontend/CLAUDE.md`](frontend/CLAUDE.md)), 변경 기록: [`CHANGELOG.md`](CHANGELOG.md), 진행 현황: [`PROGRESS.md`](PROGRESS.md)
