# frontend/CLAUDE.md

frontend(Next.js) 세부 구조와 frontend에만 걸리는 체크리스트. 이 폴더의 파일을 읽을 때 실린다. 프로젝트 개요·명령·배포 제약·규칙(`rules/`)·양쪽에 걸친 체크리스트(권한·env·거절 코드 문구)는 루트에 있다.
경로 표기는 루트에 있을 때 그대로다 — `src/…`·`public/…`·`app/…` 라우트·`scripts/pw-*.mjs`는 `frontend/` 아래, `docs/…`·`rules/…`는 저장소 루트. 화면이나 검증 스크립트를 건드리기 전에 `docs/lessons/`도 먼저 읽는다(루트 Lessons).

**상세는 [`docs/architecture/frontend.md`](../docs/architecture/frontend.md)에 있다**(부품·모델·화면 목록, 아래 "→ N"은 그 문서의 절 번호). 이 파일은 고치기 전에 알아야 할 자리와 금지 규칙만 싣는다. 화면·부품을 고치기 전에 그 절을 읽고, 구조를 바꾸면 두 파일을 같은 커밋에서 고친다.

v2(섹션 매핑)는 모듈마다 화면을 더해 간다 — 지금 있는 것만 싣는다. 옛 v1 화면 · 모델은 태그 `v1-final`(`git show v1-final:frontend/src/<경로>`)에서 읽고, 옮길 때는 새 응답 꼴에 맞춘다(→ 15).

## 핵심 구조

- **공통 lib**: `src/lib/api.ts` `apiFetch`, `api-errors.ts` `humanizeApiError`(서버 원문은 422 검증 사유에만), `keycloak-login.ts` OIDC 설정 단일 소스(PKCE는 `crypto.subtle`이 있을 때만), `genId()`·`copyText()`(secure context 우회). localStorage 키 접두는 `sopa.`. → 1
- **화면 규칙은 순수 모델에 두고 시험한다**(`new-bundle-model` · `stages` · `grants-model` · `upload-model` · `document-model` 등). 묶음 API는 `lib/api-bundles.ts`, 문서 API는 `lib/api-documents.ts`. **업로드는 고르는 순간 모든 파일을 읽어 두고 그 바이트로 차례로 보낸다**(`upload-model` `pickFiles` → `sendInOrder`, 착수 결정 K3 — 보낼 때 `File`을 다시 읽지 않는다). **화면은 서버가 계산해 보낸 값을 그리고 판정의 사본을 두지 않는다** — 꼭 필요한 사본만 `rule-cases.json`으로 대조한다(지금은 `identity-text` 하나). → 2
- **화면 지도**: `/`(묶음 목록 · **New bundle** 창) · `/bundles/[id]`(Documents — `components/documents/`, 문서 줄의 **Original** 은 원본 보기 창) · `/assign`(`components/assign/`, `?group=<id>`면 그 묶음을 고른 채, `?doc=<id>`(Documents 행)면 As-is는 첫 묶음을 고르고 · To-be는 오른쪽 나무를 그 문서로 굴린 채 — `assign-model` `readStartView`) · `/export`(`components/export/` — 남은 일 · 시트 미리보기 · Excel 받기, 남은 일 · 흐린 칸은 서버가 보낸 값) · `/admin` · `/account` · `/manual` · `/login`. 묶음 안 단계는 `lib/stages.ts` `STAGES`(Documents → Assign → Export) 하나가 단계 띠(`components/stage-nav.tsx`) · 본문 폭(`page-width.ts`) · 설명서 조각(`manual.ts` `MANUAL_STAGE_SECTION`)의 근거다. 단계를 더하거나 주소를 바꾸면 이 셋과 `stages.test.ts`가 함께 움직인다. → 3
- **묶음 안 화면의 틀** `components/bundles/bundle-stage.tsx` `BundleStage`: 묶음을 읽어(`lib/bundle-store.ts` `useBundle` — 상단 막대와 함께 쓰는 캐시, 들어올 때마다 다시 읽는다) 머리 줄(코드 · 제목 · 출력 언어 · 내 역할 · **Members** · **Edit bundle**)을 그리고 단계 내용을 그 아래에 둔다. 못 여는 묶음은 `BundleLoadError`. 새 단계 화면은 이 틀 안에 그린다(칸마다 따로 굴리는 화면은 `fill`).
  - 묶음 쓰기는 읽은 `revision`을 싣는다. 응답(묶음 전체)은 `putBundle`로 캐시에 넣고, 실패(409 포함)하면 `loadBundle`로 다시 읽는다. revision만 주는 응답은 `setBundleRevision`.
  - 출력 언어는 만들 때 한 번(**New bundle** 창 — 기본값 없음, 고르기 전에는 **Create**가 꺼져 있다. 판정 `lib/new-bundle-model.ts` `buildBundleInput`).
- **명령 큐** `lib/command-queue.ts`(순수, 종류는 화면이 정한 문자열): 누른 차례대로 하나씩 보내는 쓰기의 틀. **거절(4xx)은 그 명령만 버리고 뒤의 것을 이어 보내고, 409 `revision_conflict`는 다시 읽은 뒤 그 명령부터 이어 보내고(As-is 손질의 문서 판(`asis_document`)이 어긋났으면 다시 보내지 않는다 — B3), 보내지 못한 것(끊김 · 5xx)만 멈춘다**(`classifyFailure` · `shouldHalt`, 착수 결정 K1 · K2). 배정 화면의 줄은 `lib/use-assign-queue.ts`. → 4
- **배정 화면** `components/assign/`(본문 `assign-board.tsx`) · 모델 `lib/assign-model.ts` · 글쇠 표 `lib/assign-keys.ts`: **물려받은 칩 · Split/Partial · 진행 수는 서버가 푼 값(`/mappings`와 저장 응답의 `groups`)을 그리고 화면에 `resolve_targets` · `read_group_state`의 사본을 두지 않는다.** 사람이 고른 것만 응답 전에 먼저 보인다 — 보낸 대상의 칩(줄 선 명령의 `PendingPick`)과 커서 이동. 쓰기는 묶음 캐시가 아니라 **매핑 화면이 읽은 revision**(`use-assign-data` `readRevision`)을 싣는다. 글쇠를 더하거나 바꾸면 표에 줄을 더하고 설명서 `{#assign-keys}` 표도 고친다(`assign-keys.test.ts`가 대조). 행에 내려가는 처리기는 `useLatestCallback`으로 고정한다(커서 이동에 모든 행이 다시 그려지지 않게). 바뀌지 않음(칩 · Compare · Change summary, `unchanged-box.tsx`)도 서버가 보낸 `MappingRow.unchanged` · 비교 응답을 그린다 — 판정 사본을 두지 않는다(단어 차이 `diffWords`는 보이기만 하는 표시). AI 보조 순위(N12)의 합친 후보 차례 · **Deleted?** 힌트도 서버 값이다 — 화면은 받은 출처(`getCandidateOrigin`)와 보낸 묶음의 다시 그리지 않기(`keepShownCandidates`)만 정한다. → 2 · 3
  - **배치 B(U2, 사용자 결정 2026-12-05)**: `assign-columns.tsx`(Trees — 찾기 줄 `tree-search-bar.tsx` + As-is │ 선 띠 자리 │ To-be · 경계 `column-splitter.tsx` · 오른쪽 칸 `right-column.tsx` — **Send** · **Preview** 탭, 판단 단추는 탭과 상관없이 아래 고정, `]`로 44px 아이콘 레일). **오른쪽 칸의 폭 · 접힘은 `lib/assign-layout.ts` 한 곳**(`sopa.assign.*`, 360~720px), **창 폭 단계는 `lib/width-stage.ts` 한 곳**(1080 · 1280 · 2240 · 2560 — CSS의 폭 media query는 이 경계만 쓰고 `width-stage.test.ts`가 대조한다, 화면은 `use-width-stage.ts`). 진행 띠의 거름 칩 수는 `assign-model.countStateFilters`. Tree 줄 두 번 누르기는 Preview 탭 열기다(`assign-keys.isRowDoubleClick`, D30 — 두 번 눌러 보내지 않는다). → 3
  - 
**바닥 시트(U8, D23)** `bottom-sheet.tsx` — **Result preview**(`Space` 누르고 있기 · 탁) · **Match**(`M`), 판정 · 높이는 `lib/bottom-sheet-model.ts`, 글쇠는 `lib/use-bottom-sheet.ts`(창 capture — 배정 글쇠 처리는 `sheet_*`를 건너뛴다). 결과 행은 Export 미리보기 응답을 문서로 거르기만 하고(Export와 같은 `SheetPreview`), Match는 서버가 푼 대상을 편다 — 판정 사본을 두지 않는다. → 3
  - 
**선 띠 · To-be 흐림(U3, D11 · D13)**: `link-gutter.tsx`(SVG 하나) · 보이기 계산 `lib/link-lines.ts`(무엇을 잇고 밝힐지 — 서버가 푼 보낸 곳 · 추천으로, 판정 사본 아님) · 재기 · 호버 머묾 · 따라 굴리기 `lib/use-link-lines.ts`. 긴 문서에서도 끝 줄만 rAF로 잰다 — 줄마다 재는 코드를 더하지 않는다. → 3
  - 
**As-is 손질(N16)**: 왼쪽 칸 메뉴의 손질 항목과 창은 `components/assign/asis-edit-tools.tsx`(`useAsisEdit`) · `asis-edit-dialogs.tsx`, 모델 `lib/asis-edit-model.ts`, API `lib/api-asis-edit.ts`. **⚠(번호 차례 튐) · 묶음 열쇠 · 매핑 이동은 서버 값(`group.breaks` · `moved_mappings`)을 그린다** — 화면이 셈하지 않는다. 손질은 배정 화면의 쓰기 줄에 서고(`asis_edit` · `asis_undo`), **Ctrl+Z는 이 화면에서 마지막으로 한 쓰기(매핑 저장이든 손질이든)를 되돌린다**(`use-assign-queue`의 차례 기억). 고른 묶음 · 줄 위에서 메뉴를 열면 고름을 지우지 않는다(손질이 고른 것 전부에 닿는다). → 3 · 4
- **원본 보기(A4)** `components/original/original-view.tsx`(배정 화면 오른쪽 칸의 **Preview** 탭 `components/assign/original-pane.tsx` — `O` · Tree 줄 두 번 누르기, Documents 창 `components/documents/original-modal.tsx`): 올린 DOCX를 host의 **그림자 뿌리** 안에 `docx-preview`로 그린다. 그리개(`docx-preview` · `jszip` · `emf-converter/lite`)는 **`import()`로만**(첫 화면 번들 밖 — `source-rules.test.ts`가 본다). **자리 · 번호는 서버 값**: `/asis` 줄의 `xml_path` · `number`를 쓰고 자리 조회를 따로 두지 않는다. 경로를 따라가는 규칙은 추출기 `docx_reader.py` `_iter_tagged`의 사본(`lib/original-place-model.ts`)이라 함께 고친다. 그리개 CSS · 링크는 믿지 않는다 — 거르기는 `original-render.ts`(`scopeRenderedStyles` · `stripUnsafeLinks`) 한 곳. **목록 번호에 그리개의 카운터를 쓰지 않는다** — 짝지어진 문단에만 서버 번호를 건다(`applyServerNumbers`, Word처럼 세는 규칙을 더하지 않는다). EMF · WMF는 메타파일이 있을 때만 불러 그리고 그림 하나 5초를 넘으면 빗금 상자. 이펙트는 공용 훅 `lib/use-original-render.ts` · `use-original-follow.ts`에만, `crypto.*`를 쓰지 않는다. 배정 화면은 처음 보일 때 붙이고(숨긴 칸에서는 쪽 나누기가 잴 것이 없다) `<Activity>`로 숨긴다. → 3
- **공장 · 기기(N07)**: 문서 줄 칸 `components/documents/axis-cell.tsx` · 모델 `lib/axis-model.ts` · API `lib/api-axis.ts` · 관리 탭 `components/admin/axis-panel.tsx`. 값 · 출처 · "확인" 표시 · 정하지 않은 As-is 수는 서버가 보낸 값(`document.axis` · `axis_undecided_asis`)을 그린다 — 맞추기 · 거름 판정은 backend `axis.py`뿐이다. → 8
- **템플릿 점수 · 옛 꼴 물음(N05)**: 문서 줄 칩 `components/documents/template-cell.tsx` · 글자 모델 `lib/template-model.ts`, 물음 창 `components/documents/side-question-modal.tsx` · 차례 `lib/side-question-model.ts`, 관리 탭 `components/admin/templates-panel.tsx` · API `lib/api-templates.ts`. 점수 · 항목 · 옛 꼴(`template.old_format`) · 물을지(`ask_side`)는 서버 값을 그린다 — 판정은 backend `template_rules.py`뿐이다. → 8
- **아이콘(N06)**: 줄 칩 `components/assign/icon-chip.tsx`(`IconText` · `IconChip` · `IconPicture`) · 자리 모델 `lib/icon-model.ts` · 그림 `lib/use-icon-image.ts` · API `lib/api-icons.ts`, 판 `components/icons/icon-board.tsx`(`/bundles/[id]/icons`와 배정 화면 창이 함께), 관리 탭 `components/admin/icons-panel.tsx`. 이름 · 이름 없는 수 · 제안은 서버 값(`icon_rules.resolve_icon_name`)을 그린다 — 화면은 이름을 고르지 않는다. → 3 · 8
- **정답표 씨앗 · 추천 점검(N13)**: 관리 탭 `components/admin/seeds-panel.tsx` · 가져오기 창 `seed-import-modal.tsx` · `eval-panel.tsx`, API `lib/api-seeds.ts`, 표시 규칙 `lib/seeds-model.ts`. 머리 줄 · 역할 열 · 결과 수 · 점검 숫자는 서버 값을 그린다 — 화면은 사람이 고친 열을 보내기만 한다. 정답표는 고르는 순간 읽어 두고 미리보기 · 가져오기에 같은 바이트를 보낸다(K3). → 8
- **UI 규칙(디자인 기초 문서)**: raw hex는 `src/styles/tokens.css` 밖에서 쓰지 않고, 다크는 토큰만 바꾸며 화면 코드가 테마로 분기하지 않는다. → 5
- **이동**: 앱 안 이동은 `lib/nav-buffer.ts` `navigate()` — 사람이 고른 이동에 `router.push`를 새로 쓰지 않는다(`useLeaveGuard`도 이 길에 걸려 있다). → 6
- **움직임·끌기는 새로 짜지 않는다**: `components/ui/motion.tsx`(접기·쉬머·`useFlip`·`useUnwrapMotion`), `lib/use-progressive-list.ts`, 보조 단추 `.row-actions`, 상자 끌기 `lib/box-drag.ts`. → 6·7
- **Markdown 보기는 `components/ui/markdown-view.tsx` 하나** — 원문 HTML을 그대로 넣는 길을 새로 만들지 않는다. 관리 화면만의 CSS는 `styles/admin.css`(`.adm-*`, 표 모양은 `.adm-scope` 안에서만) — 공용 `DataList`·`components.css`를 고치지 않는다. 서버 커서로 이어 받는 목록은 `lib/use-cursor-list.ts`. → 8
- **목록·값 고르기**: 읽기 목록 `DataList`, 값 고르기 `Select` · 여럿 고르기 `MultiSelect`(기본 `<select>`를 새로 쓰지 않는다). 본문 폭은 `--page-max`·`--page-max-wide`·`--page-max-desk`(`AppShell` `.page-wrap`, `lib/page-width.ts`). → 9·10
- **편집 칸(D26)** `components/ui/edit-field.tsx` `EditText`(글) · `MultiSelect appearance="field"`(고르기): 평소 글만 · 호버 때 테두리 + 커서(연필 · ▾) · 그 자리에서 고침(Enter = 저장 후 같은 `data-edit-scope` 안 다음 `data-edit-field`, Esc = 되돌림). Icons 이름 · Documents Plant · Instrument가 쓴다 — 새 즉시 저장 칸은 새로 짜지 않고 이것을 쓴다. 스타일 `.ef*`(`components.css`)
- **화면 공통 부품**: 브라우저 기본 모양(체크박스·`title` 툴팁)을 쓰지 않는다 — `Checkbox`·`Tooltip`·`InfoTip`. 아이콘만 있는 표시는 호버·포커스에 툴팁, 수가 많으면 `useDelegatedTip`. 삭제류 `MorphButton`, 빈 화면 `EmptyState`, 알림 `toast.tsx`. → 11
  - 창은 `Modal`의 `size`(`sm`·`md`·`lg`·`xl`·`sheet`)로 폭을 고른다 — 새 창에 임의 폭 클래스를 쓰지 않는다.
  - Tree 줄(As-is · To-be Tree, 앞으로 Export 남은 일)은 `components/ui/tree-row.tsx` 하나로 그린다 — 줄 높이 · 들여쓰기 · 호버는 토큰(`--row` · `--ind` · `--row-hover`), 2L/1L은 화면 설정 `treeLines`. 깊이 · 접기는 `lib/tree-model.ts`.
  - 사람 고르기 `subject-picker.tsx` · `lib/people-order.ts`는 부서명으로 찾지 않는다. 도메인 용어 Bundle·As-is·To-be·Step No.와 역할 Owner·Editor는 화면 언어와 상관없이 영어.
- **사용 설명서(`/manual`)**: 글은 `frontend/public/manual/user-manual.md` 한 벌, `##`·`###`마다 자리 이름 `{#id}`가 있어야 한다(조각: `overview` · `bundles` · `documents` · `assign` · `export` · `admin`). `lib/manual-files.ts`(node:fs)는 브라우저 쪽 코드가 가져오지 않는다. 뷰어가 그리지 않는 문법은 `manual-content.test.ts`가 잡는다. → 12
- **포커스 테두리**: 전역 `:focus-visible`(`base.css` `@layer base`)을 끄는 곳은 자기 포커스 표시를 반드시 그린다(레이어 밖으로 다시 빼지 않는다). → 13
- **상단 막대**: 워드마크 · 버전(`APP_VERSION`) · 묶음 제목과 출력 언어 · AI 작업 표시(`ai-jobs-indicator.tsx` → `ai-jobs-popover.tsx`, 하루 안에 작업이 있을 때만) · 설명서 · 사용자 메뉴 · 언어. AI 작업 폴러는 `lib/use-ai-jobs.ts` 하나 — 화면은 타이머를 두지 않고 그 지문(`useAiBundleSignature`)으로 다시 묻는다. → 14 · 4

## 체크리스트 — 같이 움직여야 하는 곳

- **effect·타이머 예산(사용자 결정 2026-11-19):** `useEffect`·`useLayoutEffect`·`setTimeout`·`setInterval`·`requestAnimationFrame`은 공용 훅(`src/lib/use-*.ts`)과 `effect-baseline.json`에 적힌 파일에만 있다 — ESLint가 새 파일을 막고 `src/source-rules.test.ts`가 파일별 개수가 늘지 않게(줄면 기준선을 낮추게) 본다. 기준선을 올리는 것은 사용자 승인. 줄였으면 `UPDATE_EFFECT_BASELINE=1 npx vitest run src/source-rules.test.ts`.
- **한 길 규칙(사용자 결정 2026-11-19):** raw hex · 기본 `<select>` · `router.push` · 기본 체크박스 · `dangerouslySetInnerHTML` · `title` 툴팁 · 맨 `fetch(`는 공용 부품 한 곳에만 — `src/source-rules.test.ts` "one path per concern"이 본다(허용 목록에 사유). 서버 규칙의 사본은 `src/lib/rule-cases.test.ts`가 백엔드가 뽑은 사례로 대조한다(사본을 더하면 backend `scripts/dump_rule_cases.py`에 사례도).
- **기능 맵:** 화면의 주소·조작·함정·스모크 머리가 바뀌면 `docs/qa/feature-map.md`의 그 줄도 같은 커밋에서 고친다(에이전트가 앱을 열 때 보는 색인).
- **프런트 텍스트:** en·ko 메시지를 한 쌍으로 추가한다(`i18n-messages.test.ts`가 키 집합을 가드). 인터랙티브 요소에는 `data-testid`(`rules/frontend/identifiers.md`). 새 `raise_rule` 코드는 `rule.<code>` en · ko. **ko 화면에서도 영어로 두는 말**(Template · Plant · Instrument · Common · Seed)과 "정답표 → 참고 매핑표"는 `i18n-messages.test.ts`가 ko 메시지에서 템플릿 · 공장 · 기기 · 공통 · 씨앗 · 정답표를 막는다 — 같은 기준의 말을 더 바꾸면 그 시험 목록에도 넣는다(사용자 결정 2026-12-04).
- **API를 더하거나 바꾸면** `lib/api-<화면>.ts`의 타입과 `docs/architecture/api-contract.md`의 그 절을 같은 커밋에서.
- **화면·동작·라벨을 바꾸면 사용 설명서의 글도 같은 커밋에서, 그림은 정식 업데이트 준비 때(사용자 결정 2026-11-15):** `frontend/public/manual/user-manual.md`의 해당 조각을 고친다.
  - 그림은 `dev`에 올릴 때마다 다시 뽑지 않고 정식 업데이트 준비 때 그 묶음에서 바뀐 화면의 장면만 뽑는다(`MANUAL=app ONLY=<장면,…> node scripts/pw-manual-shots.mjs`, 장면 이름은 스크립트의 `SCENES`) — 새 그림이 필요한 조각은 그때까지 글로만 적고, 그림 줄(`![…](img/…)`)과 찍는 장면은 정식 업데이트 때 더한다(없는 그림을 가리키거나 그림 줄 없는 그림이 `public/manual/img/`에 남으면 아래 시험이 실패한다. v2는 그림 없이 시작했다).
  - 설명서는 화면 라벨을 영어 화면 글자 그대로 **굵게** 적는다 — `manual-content.test.ts`가 굵은 영어 글자를 en 문구 사전과 대조하고(라벨을 바꾸면 여기서 걸린다), 권한 키 전부·그림 빠짐과 남음·도움말이 여는 조각·바깥 주소와 IP 없음을 본다.
- **스모크**: 화면 단계는 `scripts/smoke/<화면>.mjs`의 `run()` 안에(`runStep("<화면>: …")`), 실행기 `scripts/pw-smoke-sop.mjs`에 한 줄. 시드를 바꾸는 단계는 끝에 되돌린다(시드 지문 — `scripts/dev-worktree.sh`). 기대값을 낮추거나 단계를 빼서 통과시키지 않는다.

## 규칙 — frontend에서 불러오는 것

아래 규칙은 루트에서 세션마다 싣지 않고 이 폴더를 다룰 때만 실린다(2026-11-14 문맥 정리).

@../rules/languages/typescript.md
@../rules/frontend/identifiers.md
@AGENTS.md
