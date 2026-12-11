# docs/ 인덱스

늘 지키는 문서 규칙은 [`rules/common/documentation.md`](../rules/common/documentation.md), 폴더 구성과 지우기 · 아카이브는 아래 "문서 정리 정책". 새 문서를 추가하면 이 표에 한 줄 더한다.

## 문서 정리 정책

- **루트 유지**: `docs/README.md`(인덱스). 살아있는 기능 명세는 `docs/superpowers/specs/`의 v2 제품 명세(`2026-12-03-sop-mapping-v2-design.md`)와 기반 명세(`2026-11-04-sop-archivist-baseline-design.md`)다. 옛 v1 제품 명세(`2026-11-05-sop-restructuring-e2e-design.md`)는 기록으로 남긴다. 셋 다 코드·문서가 `§X`로 참조하니 이동·개명 금지.
- **카테고리 폴더**: `docs/deploy/`(배포·DB 시드·마이그레이션·정식 업데이트 절차 `release.md`) · `docs/qa/`(검증·감사) · `docs/design/`(기능별 설계 스냅샷 + 분야별 인덱스) · `docs/architecture/`(코드 구조 상세 — 폴더 CLAUDE.md가 줄여 싣는 내용의 원문, v2 API 계약 `api-contract.md`, 살아있는 문서) · `docs/lessons/`(시행착오 방지) · `docs/domain/`(업무 도메인 기준·사례 — AI 지침과 테스트 정답의 근거, 살아있는 문서) · `docs/manual/`(시스템 설명서 — 실제 화면 그림은 스크립트로 다시 뽑는다) · `docs/superpowers/`(`specs/` 설계·`plans/` 구현 계획) · `docs/history/`(아카이브).
- **설계 스냅샷 폐기**: 기능이 **main에 머지되면 해당 설계 스냅샷은 삭제**한다(git history가 보존). 저장소에는 아직 소비될 문서(미구현 트랙·대기 중 계약·핸드오프)만 남긴다. **단, 개발 중 자주 참조하는 불변식·계약은 삭제 전에 살아있는 문서(CLAUDE.md 계약 섹션·`docs/lessons/`·`docs/superpowers/specs/`)로 흡수했는지 확인하고, 흡수가 어색하면 파일을 유지한다.** 삭제 시 `git grep`으로 코드 주석 참조는 `docs/design/` 경로 접두를 떼 파일명만 남기고, 문서 링크는 라벨 텍스트로 강등한다. 완료된 기능의 구현 플랜(`docs/superpowers/plans/`)도 동일하게 삭제.
- **끝난 기능 설계(`docs/superpowers/specs/`)**: 제품·기반 명세 밖의 기능 설계는 main에 머지되면 지운다(사용자 결정 2026-11-22). 지우기 전에 코드·문서가 아직 인용하는 부분만 살아있는 문서(제품 명세 · `docs/architecture/` · 폴더 CLAUDE.md)로 옮기고 전체 경로 인용을 그 자리로 고친다 — 끝난 계획도 같다. v1 설계의 발췌 모음(태그 `v1-final`의 `docs/architecture/decisions.md`)은 v2에서 지웠다(`git show v1-final:docs/architecture/decisions.md`).
- **새 문서 · 옮기기**: 위 카테고리 중 하나에 넣고 이 인덱스(설계 문서면 `docs/design/README.md`도)에 한 줄 추가한다. 문서를 옮기면 `git grep`으로 참조를 전수 갱신하고 끊긴 링크가 없는지 확인한다.
- **PROGRESS·CHANGELOG 아카이브**: 루트 `PROGRESS.md`·`CHANGELOG.md`는 최근 것만 두고, 지난 항목은 크기 상한을 넘을 때(`frontend/src/lib/release-docs.test.ts`가 알린다) `docs/history/PROGRESS-archive.md`·`CHANGELOG-archive.md` 맨 위로 옮긴다(절차: `deploy/release.md` "문서 정리").

## 인덱스

| 문서 | 내용 |
|------|------|
| [superpowers/specs/2026-12-03-sop-mapping-v2-design.md](superpowers/specs/2026-12-03-sop-mapping-v2-design.md) | **v2 제품 명세**: 섹션 매핑 재구성 — 목적과 범위, 사용자 결정 U1~U19 · 작성자 판단 D1~D17 · 착수 결정 K1~K10, 전역 제약 G1~G18, 용어와 표, 모듈 요약(N01~N16), 실사례 근거 숫자 |
| [deploy/v2-reset.md](deploy/v2-reset.md) | v2로 올리기 전에 DB 비우기(스택마다 한 번) — 옛 v1 DB에서는 backend가 기동을 거절한다. 서버 절차 · 확인 · 로컬 |
| [deploy/v3-0016.md](deploy/v3-0016.md) | v3(리비전 0016)를 올리기 전에 — 기동 때 자동으로 문서 · 매핑 · 씨앗 묶음을 지운다(지우는 것 · 남기는 것 표), 운영 배포 전 수 확인 · 사용자 확인 · 덤프, 배포 뒤 확인, 되돌리기 |
| [superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md](superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md) | **v1 기준(기록)** 제품 설계: SOP 재구성 End-to-End(쪼개기 → 분류·제안 → 결과물 A·B·C, 두 입구, 데이터 모델, AI 경계). 코드는 태그 `v1-final` |
| [superpowers/specs/2026-12-10-unified-paragraph-model-design.md](superpowers/specs/2026-12-10-unified-paragraph-model-design.md) | **v3 한 문단 모델 설계**(2026-12-10, 사용자 승인): As-is · To-be를 파서 하나(`parse_document`) · 같은 표(`doc_lines` · `doc_paragraphs`) · 문단 조작 넷과 숨김 하나로 — 제품 명세의 As-is 묶음(N03 · N16) · To-be 나무(N04 · 구조 고침) · Seed(N13)를 대신한다. 결정은 제품 명세 §2.3 "한 문단 모델" 절로 옮겼다(2026-12-10) — 근거 · 대조표로 남기고 v3가 main에 오르면 정리한다 |
| [superpowers/plans/2026-12-10-unified-paragraph-model.md](superpowers/plans/2026-12-10-unified-paragraph-model.md) | **v3 한 문단 모델 구현 계획**(2026-12-10): 7스텝 브랜치(`feat/v3-<n>-…`, 모음 `feat/v3` → v2.3.27, 계획 때는 v3.0.0) — 스텝마다 파일 · 시험 · 리비전 0016. v3가 main에 머지되면 지운다 |
| [superpowers/specs/2026-12-10-ai-two-columns-design.md](superpowers/specs/2026-12-10-ai-two-columns-design.md) | **2차 Change summary · Justification 두 칸 설계**(2026-12-10~11, 사용자 결정판 네 번): Excel 행 = 카드 하나, 사람이 넣은 글만 Excel에, Compare · Pick list 플라이아웃 · 고치기 창 · AI 제안, 관리자 Pick lists, Alembic `0020` 더하기만 |
| [superpowers/specs/2026-12-11-tobe-only-rows-design.md](superpowers/specs/2026-12-11-tobe-only-rows-design.md) | **3차 새로 더함 설계**(2026-12-11, 사용자 결정판 네 번): To-be에만 있는 문단 · 줄을 As-is를 다 정한 뒤 New 탭에서 훑어 Excel에 싣거나 뺀다(한 칸 = 한 행), 맞는 As-is 찾기(글자 · 임베딩) |
| [superpowers/specs/2026-12-11-assign-practice-design.md](superpowers/specs/2026-12-11-assign-practice-design.md) | **Assign 연습(온보딩 가이드) 설계**(2026-12-11, 승인 · v2.3.91 구현): 실제 Assign 화면에 녹화한 응답을 넣어 예시 문서로 장면 아홉을 따라 한다, 첫 진입 창 + 다시 보기, 서버에 남는 것 없음 |
| [superpowers/specs/2026-12-11-table-skeleton-boxes-design.md](superpowers/specs/2026-12-11-table-skeleton-boxes-design.md) | **표 상자 · 표 안 그림 설계**(2026-12-11, 사용자 결정, v2.3.93): 문단을 넘거나 여는 뼈대 표는 상자 없이 줄로, 상자는 뼈대를 벗긴 내용 표만(`tables[].box_index`), 뼈대 안 그림은 칸 안 캡션과 함께 그림째 오브젝트 · 막다른 길 점검 표 · 실사례 기준 값 |
| [superpowers/plans/2026-12-11-tobe-only-rows.md](superpowers/plans/2026-12-11-tobe-only-rows.md) | **3차 새로 더함 구현 계획**(2026-12-11): 5스텝(`feat/tobe-only-<n>-…`, 모음 `feat/tobe-only`), 1~3은 한 번에 `dev`로 — v2.3.74 · 76 · 77로 끝. main에 머지되면 설계와 함께 지운다 |
| [superpowers/specs/2026-12-10-table-figure-gate-design.md](superpowers/specs/2026-12-10-table-figure-gate-design.md) | **표 · 그림 게이트 설계**(2026-12-10, 사용자 결정 db 답 + 표 안의 표 재귀 뺌): 고른 표 전체 · 그림을 보내면 이름 창 → 오브젝트로 올리고 바로 매핑, Ctrl+Z 한 번(`object-gate` · `object-sends` · `object-sends/undo`, v2.3.51). main에 머지되면 지운다 |
| [superpowers/specs/2026-12-10-preview-drawing-png-design.md](superpowers/specs/2026-12-10-preview-drawing-png-design.md) | **1차 H 도형 흐름도 PNG 설계 메모**(2026-12-10): 넘김 MD H가 비워 둔 곳(경로 · key · 문단 안 index · 표지 · 실패 상자 · 꼬리표 툴팁)만. main에 머지되면 지운다 |
| [superpowers/specs/2026-12-10-tobe-merged-title-design.md](superpowers/specs/2026-12-10-tobe-merged-title-design.md) | **(지난 설계 — v3 한 문단 모델이 대신함)** 1차 C4 합친 섹션 제목 글 설계 메모(2026-12-10): 숨긴 마디 제목을 읽을 때 받는 섹션 글에 끼우기. v3는 To-be 나무 · 합친 제목 줄을 들어냈다(한 문단 모델 설계 §9 · §10) — 코드는 `feat/v3`에 없다. v3가 main에 머지되면 지운다 |
| [superpowers/specs/2026-12-10-tobe-reread-design.md](superpowers/specs/2026-12-10-tobe-reread-design.md) | **(지난 설계 — v3 한 문단 모델이 대신함)** 1차 B4 다시 읽기 설계 메모(2026-12-10): 저장된 추출로 To-be 나무를 다시 짓기(id 지키기 · 매핑 옮기기). v3의 다시 읽기는 두 쪽 같게 지우고 새로 짓는다(확인 창에 지울 매핑 · 조작 수) — 지금 동작은 한 문단 모델 설계 §7 · §10을 본다. v3가 main에 머지되면 지운다 |
| [superpowers/plans/2026-12-09-scope1-tobe-paragraphs.md](superpowers/plans/2026-12-09-scope1-tobe-paragraphs.md) | **1차 범위 계획**(2026-12-09, 끝 — v2.3.26 dev. 그 위의 As-is 묶음 · To-be 나무 부분은 v3 한 문단 모델이 대신한다): 넘김 MD A~N을 원칙 넷(한 번만 · 문단 단위 · 잘못 읽힌 것만 고침 · 언어는 숨김/보임만)으로 거른 25브랜치(1-c 가시성 · 1-a 추출/렌더 · 1-b To-be 문단 · 매핑) — 원칙 점검표, 사진 4장 대조표, 앞 결정과 부딪히는 곳 D1~D6, 리비전 0014~0015. D · E · F는 2차 |
| [superpowers/handoff/2026-11-19-paragraph-split-requests.md](superpowers/handoff/2026-11-19-paragraph-split-requests.md) | 문서 문단 분리 · 문단 엑셀 개선 요청(사용자, 2026-11-19, 사진에서 옮김) 16항목 + 공통 요구(제로베이스 통일 설계)와 시안 1 · 2 결정. 작은 것 · 시안 1(v1.2.11) · 시안 2(v1.2.12~v1.3.2) 됨 — 남은 것은 끝 "다음 순서"의 4번 2차(매핑 · 비교 엑셀) |
| [qa/2026-12-10-structure-edits-count.sql](qa/2026-12-10-structure-edits-count.sql) | 실사례 문단 고친 수 db-viewer 조회문 — 문서마다 문단 조작 종류(op)별 `structure_edits` 건수 · 쪽/종류별 합계 · 고치지 않은 문서 수(한 문단 모델 설계 §5.3, 다음 규칙 조정의 근거) |
| [qa/feature-map.md](qa/feature-map.md) | 기능 맵(에이전트용, v2) — 화면마다 도달 주소·조작 요점(testid)·알려진 함정·스모크 `ONLY` 머리·설명서 자리. 앱이 원본, 맵은 색인(화면을 바꾸면 같은 커밋에서 고친다) |
| [../frontend/docs/design/2026-11-07-frontend-design-foundations.md](../frontend/docs/design/2026-11-07-frontend-design-foundations.md) | 프런트 디자인 기초 — 토큰(색 값의 단일 소스는 `frontend/src/styles/tokens.css`)·글꼴·화면 구조·상태 표현·동작 규칙·언어. 화면 코드 주석이 "디자인 문서 N절"로 절 번호를 참조한다 |
| [domain/restructuring-rules.md](domain/restructuring-rules.md) | (v1 기준) SOP 재구성 판단 기준(R01–R13, SOP 일곱 칸, WI Instruction/Why, 고쳐 쓰기 원칙) — AI 지침의 원문·테스트 정답의 근거 |
| [manual/system-walkthrough.html](manual/system-walkthrough.html) | (v1 기준, 그림은 다시 뽑지 않는다) 시스템 설명서(v0.8.0) — 합성 묶음 하나를 처음부터 끝까지 실제 화면(번호 표시)으로 따라가며 용어·데이터 모양·단계별 동작·AI 경계·결과물·검토·라이프사이클·관리자 화면과 권한·피드백해 볼 곳을 설명한다. 브라우저로 연다. 그림은 `frontend/scripts/pw-manual-shots.mjs`로 다시 뽑는다(옛 `deploy/workflow-manual.html`을 대체) |
| [../frontend/public/manual/user-manual.md](../frontend/public/manual/user-manual.md) | 사용 설명서(사용자용, 한국어, v2 목차) — 앱의 `/manual` 화면이 이 Markdown 한 벌을 조각으로 나눠 보인다(상단 바 도움말). 한눈에 보기 · Bundle · 세 단계 · 계정과 권한. 화면을 바꾸면 같은 커밋에서 고친다(그림은 정식 업데이트 때) |
| [superpowers/specs/2026-11-04-sop-archivist-baseline-design.md](superpowers/specs/2026-11-04-sop-archivist-baseline-design.md) | 기반 세팅 설계(범위·사내 서버 제약·이식 목록·권한 체계) |
| [deploy/setup-once.md](deploy/setup-once.md) | 서버 최초 1회 셋업 — GitLab·러너·배포 폴더, `.env`, Keycloak 클라이언트, 첫 파이프라인·`FORWARDED_ALLOW_IPS`, 첫 HR 동기화, `permission.manage` 위임, 절대 하지 말 것 |
| [deploy/gitlab-runner.md](deploy/gitlab-runner.md) | GitLab Runner 배포 파이프라인 — 프로젝트 설정, 러너 두 개 등록, 배포 폴더, 평소 흐름, `.env`만 바꿀 때, 가드 메시지별 트러블슈팅, 되돌리기, 비상 수동 경로 |
| [deploy/deploy.md](deploy/deploy.md) | 매 배포 런북 — GitLab 파이프라인 ▶, 베이스 이미지 tar 반입, 헬스체크, 트러블슈팅, 롤백 |
| [deploy/release.md](deploy/release.md) | 정식 업데이트(dev→main) · 태그 · 배포 기록 · 운영 급한 수정 · MAJOR · 설명서 그림과 버전 · 문서 정리 절차(`/release`가 읽는다). 평소 dev 푸시마다의 버전 규칙은 `rules/common/git.md` |
| [deploy/backup.md](deploy/backup.md) | 일간 DB 백업 정책(덤프에 SOP 원문·원본 파일이 들어 있어 대외비), 기존 스택 복구·신규 서버 복구, 오프서버 사본 |
| [deploy/db-viewer-readonly.md](deploy/db-viewer-readonly.md) | db-viewer 읽기 전용 연결(`dbviewer_ro`, 별칭 `sop-archivist-db`) |
| [qa/2026-11-sop-parse-dependencies.md](qa/2026-11-sop-parse-dependencies.md) | 파싱 의존성·메모리 실측 — MarkItDown 새 패키지 목록, 메인이 될 수 없는 이유, 자식 프로세스 RSS, backend 메모리 상한 결정, Task 8에 넘기는 주의 |
| [qa/2026-12-03-v1650-review/](qa/2026-12-03-v1650-review/) | v1.6.50 피드백 검토표 읽기 전용 사본 — `checks/index.html`(3~6단계 기능 확인표, 장면 사진) · `design/index.html`(디자인 검토 48건, 지휘 세션이 고친 21건 표시). 브라우저로 파일을 열어 본다, 고르기는 claude.ai 표에서. `/release` 뒤 지운다 |
| [qa/2026-11-26-release-frontend-checklist.html](qa/2026-11-26-release-frontend-checklist.html) | 정식 업데이트 화면 체크리스트 — v1.5.0 → v1.6.31 프런트 변경을 화면에서 볼 것(브라우저에서 열어 체크, 정식 업데이트 뒤 지운다) |
| [qa/2026-12-04-v2-todo.md](qa/2026-12-04-v2-todo.md) | v2 사용자가 할 일(dev v2.0.9) — :4444 전 DB 비우기, 남은 물음(아침 확인판 · 숫자 칸 ⚠ 설명판 링크), 화면 확인, 실자료 PC에서만 볼 것(묶음 열쇠 점검 명령). 첫 운영 배포 뒤 지운다 |
| [qa/2026-12-04-v2-fix-checks.html](qa/2026-12-04-v2-fix-checks.html) | v2 후속 수정 확인판 사본(dev v2.0.25) — 원본 문서 모양과 앱 화면의 전 · 후를 움직임으로 보이는 페이지. 체크 저장은 아티팩트(https://claude.ai/artifact/T3jo6KMEbutgMuMwDXDr6q)에서만, 이 사본은 브라우저로 열어 보기만 한다 |
| [qa/2026-12-03-responsiveness-investigation.md](qa/2026-12-03-responsiveness-investigation.md) | 반응 속도 · 충돌 경고 · DRM 업로드 조사(v1.7.29, 코드 안 고침) — 편집 · 잇기가 응답 뒤에야 바뀌는 까닭, 문서 단위 잠금과 큐 멈춤, 여러 파일 업로드의 읽는 시점. 제로베이스 재설계의 입력 |
| [qa/2026-11-assign-perf.md](qa/2026-11-assign-perf.md) | Assign 반응 시간 실측 — 명령 큐 · 필터 덩어리 앞뒤의 글쇠 → 다음 박스, 연타, 번호 입력, 스크롤 튐(합성 자료, 로컬 운영 빌드) |
| [qa/verification-commands.md](qa/verification-commands.md) | 로컬 실행·검증 명령 전체(bash·PowerShell) — 시드·서버·테스트·브라우저 스모크·배치/겹침/대비 감사·설명서 그림·가짜 AI·배포 스크립트 검증의 전제와 옵션 |
| [qa/2026-11-10-design-workflow-convenience-review.md](qa/2026-11-10-design-workflow-convenience-review.md) | 디자인·워크플로우·편의성 전체 검토(v0.10.1) — 코드 감사 3건 + 극단 자료·5개 화면 조합 확인, 발견 표(근거 `파일:줄`·심각도·처리), 이번에 반영한 것과 보류한 것 |
| [architecture/backend.md](architecture/backend.md) | backend 코드 구조 상세(v2) — `backend/CLAUDE.md`가 줄여 싣는 내용의 원문(기동과 v1 DB 가드·권한·묶음과 쓰기의 꼴·옮겨 온 규칙 모듈·AI 층의 틀·v1에서 옮길 것). 구조를 바꾸면 `backend/CLAUDE.md`와 같은 커밋에서 고친다 |
| [architecture/frontend.md](architecture/frontend.md) | frontend 코드 구조 상세(v2) — `frontend/CLAUDE.md`가 줄여 싣는 내용의 원문(공통 lib·묶음 API와 순수 모델·화면 지도·공통 부품·설명서·v1에서 옮길 것). 구조를 바꾸면 `frontend/CLAUDE.md`와 같은 커밋에서 고친다 |
| [architecture/api-contract.md](architecture/api-contract.md) | v2 API 계약 — 공통(거절 꼴 · revision 충돌)과 묶음 API(경로 · 요청 · 응답 꼴 · 거절 코드). API를 더하는 모듈이 절을 더한다 |
| [lessons/README.md](lessons/README.md) | 시행착오 방지 — React/TS 패턴, 브라우저 검증 |
| [history/PROGRESS-archive.md](history/PROGRESS-archive.md) | `PROGRESS.md`에서 옮긴 지난 기록(v0.1.0–v1.0.0) — `PROGRESS.md`가 크기 상한을 넘으면 최근 릴리스까지의 항목이 맨 위로 온다 |
| [history/CHANGELOG-archive.md](history/CHANGELOG-archive.md) | `CHANGELOG.md`에서 옮긴 지난 릴리스 항목(0.x — v0.1.0–v0.16.0) |

