# 기능 맵 (에이전트용)

에이전트가 앱을 직접 열어 확인할 때 쓰는 색인이다. **앱이 원본이고 이 맵은 싼 색인이다** — 맵과 화면이 다르면 화면을 믿고 맵을 고친다. 화면을 바꾸는 브랜치는 해당 줄도 같은 커밋에서 고친다. 사람용 설명은 `frontend/public/manual/user-manual.md`, 띄우는 법·함정 전부는 `docs/lessons/browser-verification.md`. v2(섹션 매핑)는 모듈마다 화면을 더해 간다 — 화면이 열리면 그 모듈이 줄을 더한다.

## 띄우기

- 이미 떠 있는 서버가 있으면 그대로 쓴다(`lsof -i :3777 -i :8777`). 새로 띄우면 backend `:8777`(`AUTH_MODE=dev DEV_ENFORCE_PERMISSIONS=true APP_SYSADMINS=dev.admin`), frontend `:3777`(루트 `CLAUDE.md` Commands). 워크트리는 `scripts/dev-worktree.sh seed` → `up`.
- 자료: `backend/`에서 `scripts.reset_db` → `scripts.seed_v2_demo`(합성 묶음 둘 — `SYNTHETIC 원심분리기 재구성`(ko) · `SYNTHETIC Balance restructuring`(en), owner `qa.member` · editor `qa.lead`, `qa.member`에게 `bundle.create`, 묶음마다 데모 문서 넷 `SYNTHETIC_SOP-QA-0101 …` · `SYNTHETIC_SOP-QA-0102 …`(변경 추적) · To-be `SYNTHETIC_tobe_WI-QA-0201.docx`(섹션 나무 마디 18) · `SYNTHETIC_tobe_SOP-QA-0101.docx`(마디 16) — 파일로 쓰기: `python -m scripts.demo_docs <폴더>`). **DB를 바꾸면 backend를 다시 띄운다**(실행 중 교체는 readonly). 옛 v1 DB 파일로는 backend가 뜨지 않는다 — `reset_db`가 비운다.
- 사용자: dev 로그인은 localStorage `sopa.devUser`(API는 헤더 `X-Dev-User`). 스모크 기본은 `qa.member`(시드의 owner), editor는 `qa.lead`, 권한 없는 사람은 `prod.member`, 전권은 `dev.admin`(sysadmin). 권한 판정을 끄면(`DEV_ENFORCE_PERMISSIONS` 없이) 모두가 전권이라 남의 묶음도 보인다.
- 화면 하나만 확인: `frontend/`에서 `QUIET=1 ONLY="<머리>" node scripts/pw-smoke-sop.mjs`(첫 단계 `bundle list`는 늘 함께 돈다).
- 스모크 단계는 화면별 파일 `frontend/scripts/smoke/bundles.mjs` · `documents.mjs`에, 공용 도우미와 첫 단계는 `smoke/common.mjs`에 있다. `pw-smoke-sop.mjs`는 그 차례로 부르는 실행기다. 로그인 · 계정 · 관리 · 설명서는 `pw-smoke-baseline.mjs`.

## 화면

| 기능 | 도달 | 조작의 요점 | 알려진 함정 | 스모크 `ONLY` | 설명서 |
|---|---|---|---|---|---|
| 로그인 | `/login` | dev는 계정 목록에서 고른다 | 평문 HTTP 서버에서만 깨지는 코드(`crypto.subtle`·Clipboard)는 localhost에서 재현되지 않는다 — LAN IP로 | (`bundle list`가 겸함, `pw-smoke-baseline`) | — |
| Bundle 목록 | `/` | 줄 하나 = 묶음(`bundles-row-<id>` — 코드 `bundles-code-<id>` · 출력 언어 `bundles-lang-<id>` · 역할 · 문서 수 `bundles-docs-<id>` · 배정 `bundles-assigned-<id>`), 표 ↔ 카드 `bundles-view`. **New bundle** `bundles-new`(권한 `bundle.create`가 있을 때만) | DB가 오염되면 "목록 비어 있음"이 코드 버그처럼 보인다. `bundle.admin`은 구성원이 아닌 묶음도 본다(역할 칸이 –) | `bundle list` | `#bundles`, `#bundle-list` |
| New bundle 창 | `/` › **New bundle** | 창 `new-bundle`: 제목 `new-bundle-title`, 출력 언어 `new-bundle-lang-ko` · `-en`(기본값 없음 — 고르기 전에는 **Create** `new-bundle-create`가 꺼져 있다, 안내 `new-bundle-lang-tip`), 묶음 사유 `new-bundle-justification`. 만들면 그 묶음이 바로 열린다 | 출력 언어는 만든 뒤 바꿀 수 없다(API도 422) | `bundles: New bundle` | `#new-bundle` |
| 묶음 머리 줄 · 구성원 | `/bundles/{id}`(세 단계 화면 공통) | 머리 줄: `bundle-code` · `bundle-title` · `bundle-output-lang` · `bundle-my-role` · 묶음 사유 `bundle-justification`. **Members** `bundle-members` → 창 `members`(줄 `members-row-<login>`, 역할 `members-role-<login>`, 빼기 `members-remove-<login>`, 더하기 `members-add` → `members-picker` · `members-new-role` · `members-add-confirm`) — owner만 고치고 누를 때마다 저장. **Edit bundle** `bundle-edit`(owner만) → 창 `bundle-edit-window`(칸은 `bundle-edit-title` · `-lang` · `-justification` · `-save` · `-cancel`) | 마지막 owner는 빼거나 내릴 수 없다(409 `last_owner`). 다른 사람이 먼저 고쳤으면 409 — 창에 알림이 뜨고 묶음을 다시 읽는다. 구성원이 아니면 `documents-missing`(목록으로 가기)만 보인다 | `bundles: the owner`, `bundles: an editor`, `bundles: no New bundle` | `#edit-bundle`, `#members` |
| 1단계 Documents | `/bundles/{id}` | 단계 띠 `stage-nav`(`stage-nav-documents` · `-assign` · `-export`, 지금 단계는 `aria-current="page"`). 두 칸 `documents-column-asis` · `-tobe`: 업로드 상자 `documents-drop-<side>`(파일 입력 `documents-file-<side>` — 스모크는 `setInputFiles`, **Choose files** `documents-pick-<side>`), 처리 중 줄 `documents-upload-<id>`(`data-state` reading · waiting · sending · readError · sendError, 닫기 `-dismiss`), 문서 줄 `documents-row-<id>`(`data-status`, 상태 `-status`, 까닭 `-reason`, 번호 `-number` · 판 `-version` · 제목 `-title`(떠나거나 Enter면 저장), 종류 `-kind`(To-be만, 항목 `-kind-option-<SOP\|WI\|other>`), 경고 칩 `-warning-<kind>`, 자리 `-template` · `-axis`, 지우기 `-delete`). 문서가 하나도 없으면 `documents-empty` | 업로드는 파일마다 자식 프로세스 추출이라 몇 초씩 걸린다(동시 파싱 2). 같은 칸에 같은 파일은 409(그 처리 중 줄만 거절). 시드 묶음에는 데모 문서 넷(As-is 둘 · To-be 둘, 하나는 변경 추적)과 번호 묶음 데모 As-is 셋(`scripts/synthetic_asis.py`)이 있다 — As-is 다섯 · To-be 둘. To-be 문서는 올릴 때 섹션 나무가 생긴다(화면은 배정 단계에서 — 지금은 API `GET /api/bundles/{id}/tobe`로만 보인다). 경고 칩 종류: `tracked_changes_accepted` · `no_output_language_lines` · `duplicate_path` · `no_sections` · `suspicious_section_number` — 업로드를 시험하는 단계는 제 묶음을 만들어 쓰고 지운다 | `documents:`, `bundles: New bundle` | `#documents` |
| 2단계 Assign | `/bundles/{id}/assign` | 지금은 빈 화면 `assign-empty` | 배정 화면은 아직 없다 | `bundles: New bundle` | `#assign` |
| 3단계 Export | `/bundles/{id}/export` | 지금은 빈 화면 `export-empty` | 내보내기는 아직 없다 | `bundles: New bundle` | `#export` |
| 없는 주소 | 옛 v1 주소(`/bundles/{id}/classify` · `/outputs` · `/practice` …) | 빈 화면 `not-found`와 목록으로 가기 `not-found-back` | 옛 API(`/api/bundles/{id}/units` 등)는 404 | `bundles: v1 addresses` | — |
| 계정 · 화면 설정 | `/account`, 사용자 메뉴 `top-bar-user` | 레이아웃(레일/위 탭)·테마·언어, 첫 페인트 전 적용 | 첫 페인트 전 boot 스크립트와 `ui-prefs`가 같은 값을 써야 한다 | (`pw-smoke-baseline`) | `#admin` |
| 관리 | `/admin?tab=<access·directory·batch·ai>&sub=<roles·grants·audit>` | 역할·권한·AI 연결·HR 동기화. 부여는 왼쪽 목록(`grants-table` · 줄 `grants-subject-<user·dept>:<id>` · 찾기 `grants-search`) + 오른쪽 상세(`grant-detail`, 부여 줄 `grant-row-<id>`), 회수는 바로 되고 알림 Undo, 역할 더하기 `grant-add`·<kbd>A</kbd> → `grant-add-pop`, 사내 AI로 등록 `grant-ai-open` → `grant-ai`(읽기 `grant-ai-read`, 줄 `grant-ai-row-<n>`, 반영 `grant-ai-apply`, 서버 `POST /api/access/grants/ai-read`는 읽기만). | 탭은 넷이다(참조 자료 탭은 아직 없다 — `reference.manage`만 있는 사람에게는 관리 화면이 열리지 않는다) | (`pw-smoke-baseline`) | `#admin`, `#permissions` |
| 사용 설명서 | `/manual` | 조각 목차·찾기·읽음 표시. 조각 id `overview` · `bundles` · `documents` · `assign` · `export` · `admin` | 글을 바꾸면 `manual-content.test.ts`가 라벨·그림·권한 키를 대조한다. 그림은 아직 없다 | (`pw-smoke-baseline`) | — |

## 감사 (화면 배치)

정식 업데이트 전이나 공용 부품을 고쳤을 때만(루트 `CLAUDE.md`): `pw-layout-audit.mjs`, `pw-overlap-audit.mjs`, `pw-contrast-audit.mjs`, 그림은 `pw-manual-shots.mjs`. 넷 다 v2 화면(목록 · New bundle 창 · 묶음 머리 줄 · 빈 단계 셋 · 관리 · 설명서)만 본다 — 화면을 더하는 모듈이 장면을 더한다.
