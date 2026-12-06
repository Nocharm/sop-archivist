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
| [superpowers/specs/2026-12-06-justification-change-summary-design.md](superpowers/specs/2026-12-06-justification-change-summary-design.md) | Justification(사람 · 묶음 단위 · 일괄 바꾸기)과 Change summary(기계 · Compare 색) 다시 나누기 — U7 · D11을 바꿈, 모음 `feat/justification` |
| [superpowers/specs/2026-12-06-tobe-structure-fix-design.md](superpowers/specs/2026-12-06-tobe-structure-fix-design.md) | To-be 구조 바로잡기 설계(경계 옮기기 · 새 섹션 · 합치기 · 번호 제목, 원본 다시 올리기 없이) — 확정(추천안), 모음 `feat/tobe-edit`에서 구현 |
| [superpowers/plans/2026-12-03-v2-ledger.md](superpowers/plans/2026-12-03-v2-ledger.md) | v2 장부 — 착수 결정, 차례 · Alembic 번호, 모듈별 진행과 "아침에 볼 것" |
| [superpowers/plans/2026-12-05-v2-ui-ledger.md](superpowers/plans/2026-12-05-v2-ui-ledger.md) | v2 UI 개편 장부 — 층 쌓기 시안 최종 결정 D1~D29, 스텝 U1~U13(브랜치 · model · 차례), 범위 밖, 진행. 시안 사본 [`design/2026-12-05-v2-ui-base.html`](design/2026-12-05-v2-ui-base.html)(브라우저로 열면 그대로 돈다) |
| [superpowers/plans/2026-12-05-v2-ui-polish-ledger.md](superpowers/plans/2026-12-05-v2-ui-polish-ledger.md) | v2 UI 다듬기 장부 — 로컬 복잡 묶음으로 써 본 사용자 피드백 7(요청 원문 · 지휘자 해석), 스텝 P1~P7, 진행 |
| [superpowers/plans/2026-12-04-v2-review-fixes.md](superpowers/plans/2026-12-04-v2-review-fixes.md) | v2 수정안 — dev v2.0.9 검토(실자료) 뒤 고칠 것 14가지(B1~B8 · C1 · C2 · A1~A4)와 결정 U-a~U-h. 진행은 장부 "후속 수정" |
| [deploy/v2-reset.md](deploy/v2-reset.md) | v2로 올리기 전에 DB 비우기(스택마다 한 번) — 옛 v1 DB에서는 backend가 기동을 거절한다. 서버 절차 · 확인 · 로컬 |
| [deploy/v2-seed.md](deploy/v2-seed.md) | 운영에 정답표 씨앗 넣기(N13) — 씨앗 묶음 만들기 → 실사례 문서 올리기 → 정답표 가져오기(열 확인) → 결과 수 읽는 법 → 추천 점검. 실사례는 운영에서만(G11) |
| [superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md](superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md) | **v1 기준(기록)** 제품 설계: SOP 재구성 End-to-End(쪼개기 → 분류·제안 → 결과물 A·B·C, 두 입구, 데이터 모델, AI 경계). 코드는 태그 `v1-final` |
| [superpowers/specs/2026-12-01-v1650-feedback-design.md](superpowers/specs/2026-12-01-v1650-feedback-design.md) | v1.6.50 T/F 피드백 19가지(F1~F19) 설계 — 명세(같은 폴더 `2026-12-01-v1650-feedback/`)를 코드와 대조해 바로잡은 것 · 사용자 결정 D1~D12 · 6단계 · 지휘 규칙. 설계가 명세보다 먼저 |
| [superpowers/plans/2026-12-01-v1650-feedback.md](superpowers/plans/2026-12-01-v1650-feedback.md) | 위 설계의 구현 계획(공용 계약 C1~C7 · 22브랜치)과 장부 [`…-ledger.md`](superpowers/plans/2026-12-01-v1650-feedback-ledger.md). 끝나 main에 합치면 지운다 |
| [superpowers/plans/2026-11-25-split-first-ledger.md](superpowers/plans/2026-11-25-split-first-ledger.md) | 쪼개기 먼저 · 연습 페이지 장부(넘김 문서) — 브랜치별 결과와 "아침에 볼 것". v1.6.43 정식 업데이트를 main에 합친 뒤 지운다 |
| [superpowers/specs/2026-11-23-assign-feedback-2.md](superpowers/specs/2026-11-23-assign-feedback-2.md) | T/F 피드백 2차 명세 원문(17개 항목): 요구 · 문구 · 수용 기준 · 시나리오. v1.6.43까지 모두 끝났고 **F2-R1~R5(To-Be 문서로 이동 · 새 문서 추가 ⇧D)만 보류** — 숨긴 새 문서 기능을 다시 켤 때 함께. 겹치는 곳의 결정은 태그 `v1-final`의 `docs/architecture/decisions.md` `## 2026-11-25-split-first` 11-1절 |
| [superpowers/handoff/2026-11-19-paragraph-split-requests.md](superpowers/handoff/2026-11-19-paragraph-split-requests.md) | 문서 문단 분리 · 문단 엑셀 개선 요청(사용자, 2026-11-19, 사진에서 옮김) 16항목 + 공통 요구(제로베이스 통일 설계)와 시안 1 · 2 결정. 작은 것 · 시안 1(v1.2.11) · 시안 2(v1.2.12~v1.3.2) 됨 — 남은 것은 끝 "다음 순서"의 4번 2차(매핑 · 비교 엑셀) |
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

