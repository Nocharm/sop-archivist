# 로컬 실행·검증 명령

루트 `CLAUDE.md`에서 옮긴 명령 전체(2026-11-14, 1.0.0 문서 정리). 세션마다 실리는 `CLAUDE.md`에는 자주 쓰는 bash 명령만 남겼고, PowerShell 병기·스크립트마다의 전제(DB·포트·env)·감사 옵션은 여기를 본다.

> 워크트리에서 돌릴 때(맥): `scripts/dev-worktree.sh`가 준비 · 서버 · DB 되돌리기를 한다 — `new <브랜치>`(origin/dev에서 — 모음에서 딸 때는 `BASE=origin/feat/<모음>` — 워크트리 + node_modules APFS 복제 + 시드 스냅숏 `.dev/seed.db`), 워크트리 안에서 `up [frontend 포트]`(시드 사본으로 backend 포트+5000 · frontend를 뒤에서, 약 10초), 스모크를 다시 돌리기 전 `reset`(backend만 다시, DB를 시드로), `seed`(Alembic · 시드를 바꾼 브랜치), `down`. backend는 원본 체크아웃의 `backend/.venv`로 돈다(워크트리에는 venv가 없다 — 스모크도 `findBackendPython`이 저절로 찾아 `BACKEND_PYTHON`이 필요 없다). `up` · `reset`이 적는 시드 지문(`.dev/seed-fingerprint.json`)과 지금 묶음(updated_at · revision)이 다르면 스모크가 첫 초에 종료 코드 2로 멈춘다 — 쓰는 중인 단계 하나를 거듭 돌릴 때만 `DIRTY_DB_OK=1`. Next 16은 폴더마다 `next dev` 하나만 뜨고, 여러 워크트리를 함께 띄우면 포트를 달리한다(`up 3787`).

실행 명령은 **bash(macOS/Linux)와 PowerShell(Windows)을 병기**한다 — 로컬 검증이 Windows PC에서 이뤄지기 때문 (`rules/common/documentation.md`). 서버(리눅스) 명령은 bash만.

```bash
# === bash (macOS/Linux) ===
# backend (backend/ 에서, 로컬 네이티브) — 배포 런타임과 같은 Python 3.11로 venv를 만든다
python3.11 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m scripts.reset_db      # 로컬 데모 DB 초기화(backend/dev.db): Alembic base→head + dev 디렉터리·데모 권한. 옛 v1 DB면 표를 모두 지우고 v2 기준선부터 만든다. 서버 실행 금지
.venv/bin/python -m scripts.seed_v2_demo  # 로컬 전용(운영 DB 금지): 합성 묶음 둘(ko 하나 · en 하나, owner qa.member · editor qa.lead)과 qa.member의 bundle.create 부여. reset_db 뒤에, 다시 돌려도 된다. AUTH_MODE=dev가 아니면 멈춘다
.venv/bin/python -m scripts.seed_v2_demo --worst  # 최악 합성 묶음(As-is 약 8,000줄 · 번호 묶음 1,310개, To-be 40문서)을 하나 더 — 배정 화면 첫 그림 · 글쇠 이동을 잴 때만(몇 분 걸린다). 스모크 전에는 DB를 다시 시드한다
.venv/bin/python -m scripts.seed_v2_showcase  # 로컬 전용(운영 DB 금지): 시연 묶음 하나(ko, As-is 5 · To-be 4) — Batch 후보 11 · 애매 2 · 한 글자 다름 3, 찾기 낱말 셋, To-be 5단 나무, 잘못 읽힌 To-be 세 곳(SOP-QA-2001), 미리 저장한 매핑 7묶음, 문단 조작 다섯(WI-QA-2103 넷 · SOP-QA-1004 하나 — 되돌리기 기록). 끝에 장면마다 숫자 · 마디 id를 찍는다. reset_db 뒤에(seed_v2_demo와 함께여도 된다), 다시 돌려도 된다. 다른 DB에는 DATABASE_URL=sqlite+aiosqlite:///./showcase.db AUTH_MODE=dev를 앞에
.venv/bin/python -m scripts.dump_practice    # Assign 연습(/practice)의 녹화 frontend/src/lib/practice/recording.json 다시 뽑기 — 파서 · 추천 · 응답 꼴이 바뀌어 tests/test_practice_recording.py가 실패하면. 그 뒤 스모크 ONLY="practice:"
.venv/bin/python -m scripts.dump_rule_cases  # 화면이 사본을 둔 규칙의 사례 frontend/src/lib/rule-cases.json 다시 뽑기(지금은 같은 글 정규화 하나) — 안 뽑으면 tests/test_rule_cases.py가, 사본이 다르면 frontend rule-cases.test.ts가 실패한다
AUTH_MODE=dev DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin .venv/bin/uvicorn app.main:app --reload --port 8777   # 개발 서버. 옛 v1 DB면 "old v1 schema found …"를 남기고 멈춘다 — reset_db로 비운다
.venv/bin/python -m pytest tests/ -q -n auto -m "not slow" && .venv/bin/python -m pytest tests/ -q -m slow   # 테스트 전체. 앞은 병렬(작업자마다 DB 파일이 따로), 뒤는 시간을 재는 시험이라 혼자 돈다(함께 돌리면 부하로 가끔 실패한다) — conftest가 AUTH_MODE·AI·HR 등을 baseline으로 고정해 backend/.env가 있어도 안전. 한 파일만 볼 때는 -n 없이
TEST_POSTGRES_URL=postgresql+asyncpg://postgres@127.0.0.1:5533/postgres .venv/bin/python -m pytest tests/ -q -n 6 -m "not slow"   # 같은 시험을 운영과 같은 postgres 16에서 — DB 쓰기 · 잠금 · 리비전을 고쳤을 때와 정식 업데이트 전에. 빈 시험 서버만(작업자마다 test_sopa_* DB를 지우고 새로 만든다). 서버는 아래 "시험용 postgres"
.venv/bin/ruff check app/ tests/          # 린트(target py311)
.venv/bin/alembic revision --autogenerate --rev-id "<다음 번호>" -m "<설명>"   # 모델을 바꾼 뒤 리비전 생성 → 생성물을 직접 검토(번호는 장부, 불리언 server_default는 sa.false()로)

# frontend (frontend/ 에서)
npm install
npm run dev                               # 개발 서버 :3777 — /api는 BACKEND_URL(기본 localhost:8777)로 프록시
npm run build                             # 프로덕션 빌드(standalone) — 경고 0이어야 한다. next dev를 먼저 내린다
npm run lint
npx tsc --noEmit -p tsconfig.json         # 타입 게이트
npx vitest run                            # 단위 테스트 — 커밋 전 필수
# 브라우저 스모크(Playwright + 시스템 Chrome): reset_db → seed_v2_demo 직후 + 위 uvicorn(DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin) + npm run dev 상태에서
npm i --no-save playwright-core           # package.json 불변
BASE_URL=http://localhost:3777 node scripts/pw-smoke-baseline.mjs   # 기반 화면(로그인 · 계정 · 관리 · 설명서). 산출물은 저장소 루트 .shots/(gitignore). Chrome 경로는 CHROME_PATH
QUIET=1 ONLY="bundles:" BASE_URL=http://localhost:3777 node scripts/pw-smoke-sop.mjs   # 고친 화면만(지금은 bundles: 하나 — 화면을 더하는 모듈이 머리를 더한다). 전부는 FULL=1(정식 업데이트 전 · 공용 부품을 고쳤을 때) — ONLY도 FULL도 없으면 멈춘다
QUIET=1 ONLY_FAILED=1 BASE_URL=http://localhost:3777 node scripts/pw-smoke-sop.mjs   # 지난 실행에서 실패한 단계만(이름은 저장소 루트 .dev/smoke-failed.txt). DB를 시드로 되돌린 뒤(scripts/dev-worktree.sh reset)
BASE_URL=http://localhost:3777 node scripts/pw-contrast-audit.mjs   # 글자 대비: v2 화면 8장면 × 라이트·다크, 4.5:1
BASE_URL=http://localhost:3777 node scripts/pw-layout-audit.mjs     # 배치 감사(DB 불변): 가로 넘침 · 묶음 머리 줄. ONLY=항목 id·WIDTHS·LANGS·THEMES, 실패는 종료 코드 1과 ../.shots/layout-<id>-<width>.png (docs/lessons/browser-verification.md)
BASE_URL=http://localhost:3777 node scripts/pw-worst-scan.mjs     # 극단 자료 전 화면 훑기(DB 불변, seed_v2_extremes 뒤 — docs/lessons/ui-review.md 1번): 옆 굴림 · 창 밖 단추 · 넘침 · 말없이 잘림 · 겹침 · 한 글자 열. ONLY=장면·WIDTHS·LANGS·THEMES·SHARD=i/n, 찾은 것은 종료 코드 1, 그림과 report.json은 ../.shots/worst/
BASE_URL=http://localhost:3777 node scripts/pw-overlap-audit.mjs    # 겹침 감사(seed 직후, DB 불변): 모핑 단추 · 묶음 머리 줄이 옆 글자를 덮는지, 1280·1920 × EN·KO. 긴 글은 LONG=1, 다크는 THEMES=light,dark, 묶음은 BUNDLE(기본 1)
MANUAL=app BASE_URL=http://localhost:3777 node scripts/pw-manual-shots.mjs   # 사용 설명서(/manual) 그림을 frontend/public/manual/img/에 — 1120x720(Documents · Assign · Export 장면은 1280 · 1440), 번호 표시 없음, DB를 바꾸지 않는다. 시드는 seed_v2_demo 뒤 seed_v2_showcase까지(시연 묶음을 제목으로 찾는다). 정식 업데이트 때 그림 줄을 넣는 장면만(ONLY=<장면,…>) — 그림 줄 없는 그림이 남으면 manual-content.test.ts가 실패한다

# 가짜 AI — 고정 응답, 배선 확인용 (저장소 루트에서, 포트 9999). 합성 응답이라 프롬프트 품질·정확도의 근거가 아니다
node frontend/scripts/fake-ai-server.mjs
#   backend를 AI_ENABLED=true AI_BASE_URL=http://localhost:9999/v1 AI_MODEL=fake AI_API_TOKEN=fake AI_ENDPOINTS="" 로 띄운다(관리 화면의 연결 점검 · 사내 AI로 부여 읽기).
#   토큰이 비면 ai_client가 "Bearer " 헤더를 보내 호출이 실패하므로 가짜 서버에도 아무 값이나 넣는다.
#   AI 보조 순위(N12)는 여기에 AI_SECTION_RANK_ENABLED=true를 더한다 — 그때만 작업이 쌓이고 실행기가 돈다. 스모크 assign:ai 단계는 이때만 돈다:
#   QUIET=1 ONLY="assign:ai" node scripts/pw-smoke-sop.mjs  (가짜 AI 주소가 9999가 아니면 FAKE_AI_URL). FAKE_AI_RANK=unknown(후보에 없는 id) · deleted(Deleted? 칩)로 답을 바꾼다. 섹션 순위 답은 FAKE_AI_RANK_DELAY_MS(기본 1500, 0이면 바로)만큼 늦게 온다 — 배정 화면의 AI 순위 기다림(점 넷 · 글쇠 쉼)이 보이게.
# 로컬 Claude 중계 — 실제 모델(기본 claude-sonnet-5-5, 사내 GLM-5.3 자리)로 AI 경로의 답 품질을 본다. 합성 자료만(요청이 이 PC 밖 Anthropic API로 나간다), 운영 · 개발 스택에서 돌리지 않는다
(cd backend && .venv/bin/python -m scripts.claude_ai_proxy)   # 127.0.0.1:9998. 키는 ANTHROPIC_API_KEY 또는 ~/.config/sop-archivist/anthropic-key 첫 줄(저장소 밖, chmod 600)
#   backend를 AI_ENABLED=true AI_BASE_URL=http://127.0.0.1:9998/v1 AI_MODEL=claude-sonnet-5-5 AI_API_TOKEN=local AI_ENDPOINTS="" (+ AI_SECTION_RANK_ENABLED=true)로 띄운다.
#   reasoning low/high/생략 → effort low/medium/high, json_object → "JSON 하나만" 시스템 글. 임베딩은 501(EMBED_*는 가짜 AI나 끈 채로). 모델 · 포트는 CLAUDE_PROXY_MODEL · CLAUDE_PROXY_PORT
#   스모크 assign:ai는 가짜 AI의 정해진 답을 기대하니 이 중계로 돌리지 않는다 — 화면에서 손으로 본다
# dev 인증 = localStorage `sopa.devUser` / 헤더 `X-Dev-User`. 권한 차등은 DEV_ENFORCE_PERMISSIONS=true로 본다(dev.admin이 sysadmin). 끄면 모두가 전권이라 남의 묶음도 보인다.
# 시험용 postgres(맥, 한 번 설치: brew install postgresql@16) — 저장소 밖 폴더에 따로 띄우고 끝나면 내린다. 정렬 C · 시간대 UTC가 운영 컨테이너와 같다
#   PG=$(brew --prefix postgresql@16)/bin; D=/tmp/sopa-test-pg
#   $PG/initdb -D $D -U postgres --auth=trust --encoding=UTF8 --locale=C
#   $PG/pg_ctl -D $D -l $D.log -o "-p 5533 -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c timezone=UTC -c max_connections=200 -c fsync=off" -w start    # 끄기: $PG/pg_ctl -D $D stop
```

```powershell
# === PowerShell (Windows) ===
# backend (backend\ 에서, 로컬 네이티브)
py -3.11 -m venv .venv; .venv\Scripts\pip install -r requirements-dev.txt
.venv\Scripts\python -m scripts.reset_db
.venv\Scripts\python -m scripts.seed_v2_demo     # 로컬 전용(운영 DB 금지) — 설명은 bash 쪽과 같다
.venv\Scripts\python -m scripts.seed_v2_demo --worst   # 최악 합성 묶음을 하나 더 — 설명은 bash 쪽과 같다
.venv\Scripts\python -m scripts.seed_v2_showcase   # 시연 묶음 하나(Batch · 찾기 · 트리 깊이 · 두 쪽 문단 조작) — 설명은 bash 쪽과 같다. 다른 DB는 먼저 $env:DATABASE_URL="sqlite+aiosqlite:///./showcase.db"; $env:AUTH_MODE="dev"
.venv\Scripts\python -m scripts.dump_practice    # Assign 연습 녹화 다시 뽑기 — 설명은 bash 쪽과 같다
.venv\Scripts\python -m scripts.dump_rule_cases  # 규칙 사례 다시 뽑기 — 설명은 bash 쪽과 같다
$env:AUTH_MODE="dev"; $env:DEV_ENFORCE_PERMISSIONS="true"; $env:APP_SYSADMINS="dev.admin"; .venv\Scripts\uvicorn app.main:app --reload --port 8777
.venv\Scripts\python -m pytest tests\ -q -n auto -m "not slow"; .venv\Scripts\python -m pytest tests\ -q -m slow
$env:TEST_POSTGRES_URL="postgresql+asyncpg://postgres@127.0.0.1:5533/postgres"; .venv\Scripts\python -m pytest tests\ -q -n 6 -m "not slow"; Remove-Item Env:TEST_POSTGRES_URL   # 같은 시험을 postgres에서 — 서버는 postgres 16이면 된다
.venv\Scripts\ruff check app\ tests\
.venv\Scripts\alembic revision --autogenerate --rev-id "<다음 번호>" -m "<설명>"

# frontend (frontend\ 에서) — npm/npx 명령은 bash와 동일
npm install
npm run dev
npm run build
npm run lint
npx tsc --noEmit -p tsconfig.json
npx vitest run
npm i --no-save playwright-core
$env:BASE_URL="http://localhost:3777"; $env:CHROME_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"; node scripts\pw-smoke-baseline.mjs
$env:QUIET="1"; $env:ONLY="bundles:"; node scripts\pw-smoke-sop.mjs   # seed_v2_demo 직후. 전부는 $env:FULL="1", 실패한 단계만은 $env:ONLY_FAILED="1" — 설명은 bash 쪽과 같다
node scripts\pw-contrast-audit.mjs
node scripts\pw-overlap-audit.mjs   # 겹침 감사. 설명은 bash 쪽과 같다
node scripts\pw-layout-audit.mjs    # 배치 감사. 설명은 bash 쪽과 같다
node scripts\pw-worst-scan.mjs      # 극단 자료 전 화면 훑기. 설명은 bash 쪽과 같다
$env:MANUAL="app"; node scripts\pw-manual-shots.mjs; Remove-Item Env:MANUAL   # 사용 설명서(/manual) 그림. 설명은 bash 쪽과 같다(변수를 지우지 않으면 다음 실행도 app 모드다)

# 가짜 AI (저장소 루트에서)
node frontend\scripts\fake-ai-server.mjs

# 로컬 Claude 중계 (backend\ 에서) — 설명은 bash 쪽과 같다. 키: $env:ANTHROPIC_API_KEY 또는 %USERPROFILE%\.config\sop-archivist\anthropic-key
.venv\Scripts\python -m scripts.claude_ai_proxy
# backend: $env:AI_ENABLED="true"; $env:AI_BASE_URL="http://127.0.0.1:9998/v1"; $env:AI_MODEL="claude-sonnet-5-5"; $env:AI_API_TOKEN="local"; $env:AI_ENDPOINTS=""

# 배포 스크립트 검증은 POSIX sh가 필요하다 — Git Bash에서 sh ci/test-deploy.sh, 아니면 GitLab의 deploy-script-test Job 결과를 본다
# backend: $env:AI_ENABLED="true"; $env:AI_BASE_URL="http://localhost:9999/v1"; $env:AI_MODEL="fake"; $env:AI_API_TOKEN="fake"; $env:AI_ENDPOINTS=""
#   AI 보조 순위까지: $env:AI_SECTION_RANK_ENABLED="true" — 스모크는 $env:QUIET="1"; $env:ONLY="assign:ai"; node scripts\pw-smoke-sop.mjs
#   가짜 AI의 섹션 순위 늦춤: $env:FAKE_AI_RANK_DELAY_MS="0"(바로) — 기본 1500
```

```bash
# 서버 배포 = 사내 GitLab 파이프라인 (서버에서 직접 compose 하지 않는다) — 절차 전체: docs/deploy/gitlab-runner.md. v2를 처음 올리는 스택은 먼저 DB를 비운다: docs/deploy/v2-reset.md
# 개발(작업은 dev 브랜치에서): git push gitlab dev → deploy-dev가 테스트를 기다리지 않고 바로 배포(테스트는 옆에서). 접속: http://<server-ip>:4444
# 운영(dev를 main에 합친 뒤): git push gitlab main && git push gitlab vX.Y.Z → GitLab main 파이프라인 test 통과 → deploy-production ▶
# 배포 Job(ci/deploy.sh)이 스택의 배포 폴더(운영 /data/home_<계정>/deployments/sop-archivist, 개발 …-dev, .env는 거기에만)로 checkout을 맞추고 docker compose -p <프로젝트> up -d --build. 운영 접속: http://<server-ip>:7777
sh ci/test-deploy.sh            # 배포 스크립트 검증(가짜 docker, 저장소 루트에서) — busybox·GNU 둘 다에서 돌아야 한다
# 로컬 Docker로 컨테이너 검증할 때도 공유 브리지를 먼저 만든다: docker network create dbv-shared
```
