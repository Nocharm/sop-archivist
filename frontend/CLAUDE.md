# frontend/CLAUDE.md

frontend(Next.js) 세부 구조와 frontend에만 걸리는 체크리스트. 루트 [`CLAUDE.md`](../CLAUDE.md)에서 그대로 옮겨 왔고 이 폴더의 파일을 읽을 때 실린다. 프로젝트 개요·명령·배포 제약·규칙(`rules/`)·양쪽에 걸친 체크리스트(권한·env·거절 코드 문구)는 루트에 있다.
경로 표기는 루트에 있을 때 그대로다 — `src/…`·`public/…`·`app/…` 라우트·`scripts/pw-*.mjs`는 `frontend/` 아래, `docs/…`·`rules/…`는 저장소 루트. 화면이나 검증 스크립트를 건드리기 전에 `docs/lessons/`도 먼저 읽는다(루트 Lessons).

**상세는 [`docs/architecture/frontend.md`](../docs/architecture/frontend.md)에 있다**(부품·모델·화면 목록, 아래 "→ N"은 그 문서의 절 번호). 이 파일은 고치기 전에 알아야 할 자리와 금지 규칙만 싣는다. 화면·부품을 고치기 전에 그 절을 읽고, 구조를 바꾸면 두 파일을 같은 커밋에서 고친다.

## 핵심 구조

- **공통 lib**: `src/lib/api.ts` `apiFetch`, `api-errors.ts` `humanizeApiError`(서버 원문은 422 검증 사유에만), `keycloak-login.ts` OIDC 설정 단일 소스(PKCE는 `crypto.subtle`이 있을 때만), `genId()`·`copyText()`(secure context 우회). localStorage 키 접두는 `sopa.`. → 1
- **화면 규칙은 순수 모델에 두고 시험한다**(`paper-model`·`classify-model`·`assign-model` 등, API는 `api-sop.ts`). → 2
  - 용지 `content-visibility`는 덩어리에 한 겹만 — 줄에도 걸면 스크롤 고정이 놓친다. 덩어리 `deps`에 글쇠마다 새 값이 되는 것을 통째로 넣지 않는다(`readChunk…`로 그 안의 것만). `tobe-draft`는 단계 번호를 다시 매기지 않는다.
  - `classify-model` `buildRows`의 줄은 서버 진행 숫자·검토 조건과 같은 규칙이다(`backend/CLAUDE.md` 줄 기준 숫자). 숨긴 New 구역에만 이어진 Old 줄은 다시 할 일이다(F9 · D10) — `findReopenedUnitIds`(서버 사본, `rule-cases.json` `hidden_links`)를 `reopenHiddenUnits`가 `unitMap`을 만들 때 한 번 얹고(줄 · 용지 표시 · 진행 수가 모두 그 값을 읽는다), 숨긴 New 문장(`is_hidden`)은 `written`에서 뺀다 — 둘 다 `use-assign-page`의 한 자리. 처분별 칸 · 그림 빼기는 `progress-model` 하나(서버 사본). 잇기는 짝째다 — 짝 규칙은 `lib/pair-link-model.ts` `planPairLink` 한 곳(클릭 · 끌기 · 추천 · 여러 줄 잇기가 함께 부른다, F1 공용 계약 C1)이고 `release_unit_ids`를 만들지 않는다. 여러 줄을 한 번에 잇는 길도 한 곳이다 — `lib/multi-link-model.ts` `planMultiLink` · `buildMultiLinkSave`(F3 공용 계약 C3, 명령 `link_many`: `groups/save` 한 요청 = 되돌리기 한 번, 새 저장 경로를 만들지 않는다). 줄마다 이을 New가 정해져 오는 쪽(같은 글 모아 확정 판 F6 — `lib/match-model.ts`, 오른쪽 칸 자리의 `components/assign/identical-panel.tsx`)은 `planLinkPairs`로 계획을 세워 같은 명령으로 보낸다. 같은 글 후보는 서버가 준 것을 쓰고(정규화 사본 `lib/identity-text.ts`는 `rule-cases.json` `identity_text`가 대조한다) 화면에서 다시 견주지 않는다. 짝 맺기의 이음 갈림은 서버가 정한다 — 화면은 409 `pair_fates_differ`를 받아 따르기 창(`pair-follow-model`)을 열고 사본을 두지 않는다. → 2
- **New 구역 숨기기(v1.6.50 F9)**: 사람이 숨긴 구역은 문서 보기의 `hidden_sections`(범위는 서버가 정한다 — 사본을 두지 않는다)이고, `lib/hidden-section-model.ts` `markHiddenSections`가 New 보기를 받자마자 그 단위에 화면 전용 표시(`noise_kind: "hidden"` · `hidden_section_id`)를 단다 — 그래서 용지 · 메뉴 · 짝 · 나누기가 저절로 삭제된 줄과 같은 길로 다룬다(같은 블록 `toc-block-model`, 구역마다 한 블록). New 용지의 블록은 `strips.noise.tone: "hidden"`으로 DELETED 대신 HIDDEN · 숨김 풀기이고(Old는 DELETED 그대로), 손 숨김의 풀기는 `strips.noise.hidden.onUnhide`, 저절로 숨긴 줄의 풀기는 지금처럼 편집 `clear_noise`다. 쓰기는 묶음 전체 명령 둘(`hideDocSection` · `unhideDocSection`) — 이음이 있으면 서버 409 `hidden_section_has_links`를 받아 창이 묻는다. → 3
- **같은 문장 찾기(v1.6.50 F7)**: `lib/assign-find-model.ts` `findInNewDocs`가 화면의 New 문장 목록에서 거른다(서버 요청 없음, 정규화는 `identity-text` 사본을 그대로). 걸러 보이기는 Old 필터와 같은 `Paper` `strips.fold`(`paper-fold-model` `mapFindMatches`로 새 문장 → 용지 Unit), 띠 `components/assign/find-band.tsx`는 포커스를 `autoFocus` · ref로만 옮긴다(effect를 더하지 않는다). → 3
- **숨긴 기능(`lib/drafting.ts`)**: 새 문서를 만드는 쪽은 지우지 않고 `isDraftingOn()` · `useDraftingOn()`(서버 렌더 · 하이드레이션 중 null, `=== true`로 읽는다) 하나로 숨긴다. 운영 빌드에는 켜는 길이 없고 개발은 `localStorage sopa.drafting="1"`. 숨긴 기능의 스모크는 `runStep(…, { drafting: true }, …)`. → 2
- **Assign** `app/bundles/[id]/assign`: 상태·데이터·동작은 `use-assign-page.tsx` `useAssignPage()`, `page.tsx`는 그리기. 고름(Old · New 쪽마다 하나)·처리 중·따라가기는 `lib/assign-focus-model.ts` + `lib/use-assign-focus.ts` 한 곳(고른 Unit은 칸일 수 있다 — 누른 조각과 줄의 박스 · 묶음은 `lib/pick-scope-model.ts`), 박스 아래 단추 줄 · Enter의 뜻은 `lib/pick-bar-model.ts` `buildPickBar` 한 곳. 쓰기는 모두 `use-command-queue.ts` `enqueue` 한 줄로(순수 모델 `lib/command-queue.ts`) — 화면에서 API 쓰기를 바로 부르지 않고, 보내기는 누른 때의 값이 아니라 `liveRef`(나갈 때의 값)와 `lib/write-log.ts`의 revision으로. 확정 단추(= Enter)가 할 일은 `lib/primary-model.ts` `planPrimary` 한 곳, 양 단의 이미 쓴 New 문서는 `components/assign/new-paper.tsx`가 Old와 같은 `Paper`에 얹기 층(`lib/new-overlay-model.ts`, `strips.overlay`)을 얹어 그린다 — 얹어 그리는 값은 빠짐없이 덩이의 `key`나 `readKey`에(빠지면 먼 덩어리에 낡은 모습이 남는다). `new-pane.tsx`는 숨긴 엮은 문서만. 용지마다 쓸 수 있는 손질(Old · 한 단 New · 양 단 New)은 `lib/doc-tools-model.ts` `buildDocTools` 한 표에서 읽는다. 글쇠는 `lib/assign-keymap.ts` `ASSIGN_KEYS` 한 표(키 처리 · 도움말 · 글쇠 표시 · 설명서 대조)에만 더하고, 글쇠를 누른 자리는 `lib/assign-key-target.ts`(층 고르개 `LAYER_SELECTOR`도) — 비모달 판에 `role="dialog"`를 쓰지 않는다. → 3
- **UI 규칙(디자인 기초 문서)**: raw hex는 `src/styles/tokens.css` 밖에서 쓰지 않고, 다크는 토큰만 바꾸며 화면 코드가 테마로 분기하지 않고, 상태 표기는 화면 언어와 상관없이 영어다. → 5
- **이동**: 앱 안 이동은 `lib/nav-buffer.ts` `navigate()` — 사람이 고른 이동에 `router.push`를 새로 쓰지 않는다(`useLeaveGuard`도 이 길에 걸려 있다). → 6
- **움직임·끌기는 새로 짜지 않는다**: `components/ui/motion.tsx`(접기·쉬머·`useFlip`·`useUnwrapMotion`), `lib/use-progressive-list.ts`, 보조 단추 `.row-actions`, 상자 끌기 `lib/box-drag.ts`·`use-box-drag.ts`(놓기 규칙은 화면마다 순수 모델). → 6·7
- **결과물 C**: 화면에 먼저 얹고(`lib/c-edit-model.ts`) 저장은 `lib/c-save-queue.ts`로 하나씩. `section-number.ts` `numberLines`는 backend `outputs.number_lines`의 사본이라 함께 고친다(저장 응답이 이긴다). → 8
- **Markdown 보기는 `components/ui/markdown-view.tsx` 하나** — 원문 HTML을 그대로 넣는 길을 새로 만들지 않는다. 관리 API는 `lib/api-manage.ts`. 관리 화면만의 CSS는 `styles/admin.css`(`.adm-*`, 표 모양은 `.adm-scope` 안에서만) — 공용 `DataList`·`components.css`를 고치지 않는다. 서버 커서로 이어 받는 목록은 `lib/use-cursor-list.ts`. → 4·9
- **목록·값 고르기**: 읽기 목록 `DataList`, 값 고르기 `Select`(기본 `<select>`를 새로 쓰지 않는다), 고르거나 입력 `Combobox`. 본문 폭은 `--page-max`·`--page-max-wide`(`AppShell` `.page-wrap`). → 10·11
- **화면 공통 부품**: 브라우저 기본 모양(체크박스·라디오·`title` 툴팁)을 쓰지 않는다 — `Checkbox`·`Tooltip`·`InfoTip`. 아이콘만 있는 표시는 호버·포커스에 툴팁, 수가 많으면 `useDelegatedTip`. 삭제류 `MorphButton`, 빈 화면 `EmptyState`, 알림 `toast.tsx`. → 12
  - 창은 `Modal`의 `size`(`sm`·`md`·`lg`·`xl`·`sheet`)로 폭을 고른다 — 새 창에 임의 폭 클래스를 쓰지 않는다.
  - 사람 고르기 `lib/people-order.ts`는 부서명으로 찾지 않는다. 도메인 용어 Bundle·Old·New·Unit은 화면 언어와 상관없이 영어(산출물 문구는 제외).
- **사용 설명서(`/manual`)**: 글은 `frontend/public/manual/user-manual.md` 한 벌, `##`·`###`마다 자리 이름 `{#id}`가 있어야 한다. `lib/manual-files.ts`(node:fs)는 브라우저 쪽 코드가 가져오지 않는다. 뷰어가 그리지 않는 문법은 `manual-content.test.ts`가 잡는다. → 13
- **포커스 테두리**: 전역 `:focus-visible`(`base.css` `@layer base`)을 끄는 곳은 자기 포커스 표시를 반드시 그린다(레이어 밖으로 다시 빼지 않는다). → 14
- **원본 보기** `components/assign/original-view.tsx`: 원본 DOCX를 host의 **그림자 뿌리** 안에 `docx-preview`로 그린다(`import()`로만 — 첫 화면 번들에 넣지 않는다). 표지 경로 규칙은 추출기 `docx_reader.py` `_iter_tagged`의 사본(`lib/original-place-model.ts`, 같은 태그 형제 중 1부터)이라 함께 고친다. 그리개 CSS · 링크는 믿지 않는다 — 거르기는 `original-render.ts`(`scopeRenderedStyles` · `stripUnsafeLinks`) 한 곳. 목록 번호는 그리개의 카운터를 쓰지 않는다 — 번호 형식 수준의 문단은 그리개 번호를 끄고, Unit과 짝지어진 문단에만 **Assign 번호 칸과 같은 서버 값**(`units[].number.value`)을 같은 `::before` 자리에 건다(`applyServerNumbers`, 판정 `lib/original-numbering-model.ts` `readNumberedLevels`). 짝 없는 번호 문단(목차 등)은 번호 없이, 글머리표는 그대로 — Word처럼 세는 규칙을 더하지 않는다(2026-12-02 사용자 결정, F19 numId 묶기는 걷었다). EMF·WMF 그림은 `emf-converter` 4.28.1(Apache-2.0, 의존성 0)의 `emf-converter/lite`(gzip 약 157KB, 전체판은 850KB)를 메타파일이 있을 때만 `import()`로 불러 같은 img의 PNG로 바꾼다 — GDI · GDI+(EMF+) 기록을 Windows 그림과 맞춰 다시 그린다(rtf.js EMFJS는 글자 · 비트맵 · 타원을 건너뛰어 버렸다, 2026-11-27 비교). 그림 하나 5초 넘으면 빗금 상자(`renderMetafiles`, 실패한 것만 빗금). Space 시트 원본 탭(`space-preview.tsx`)은 탭을 처음 보일 때 붙이고(숨긴 칸에서 그리면 쪽 나누기가 잴 것이 없다) `<Activity>`로 숨긴다. → 3
- **Map** `app/bundles/[id]/map/page.tsx` + `components/map/`: 읽기 전용, 서버가 준 것만 그린다(남의 Bundle은 코드만). → 15
- **연습 화면 가짜 서버**: `api.ts` `sendRequest`가 `lib/practice-route.ts` `isPracticeRequest`로 연습 요청(Bundle -1, `/practice`에서는 Bundle 밖 경로 중 `/me` · `/ai/jobs/recent` 밖)을 `lib/practice/practice-server.ts`로 보낸다 — `fetch(`는 `api.ts` · `auth-mode.ts`에만. Assign 쓰기 · 읽기를 더하면 가짜 서버의 경로 표(`practice-server.ts` `ROUTES` · `practice-state.ts`)도 — 없으면 연습에서 Not available. 과제 ✓는 그 기록을 `practice-tasks.ts`가 읽는다(잇기 · 카드 확정은 `sendLink` · `sendSave`의 되돌리기 메타로 가른다 — 바꾸면 `practice-tasks.test.ts`가 알린다). 말풍선이 밝힐 상자는 과제 표의 `target`(자료의 Unit id · Assign testid)으로 찾는다 — Assign 부품을 연습 때문에 고치지 않는다, 자리 재기는 `lib/use-target-rect.ts`. 열린 과제에 없는 Assign 글쇠는 틀의 캡처가 막고(`listAllowedKeys`), 지금 보기(한 단 · 양 단)는 `lib/practice/use-assign-pane.ts`가 용지 칸의 `data-single`로 읽는다. → 17

## 체크리스트 — 같이 움직여야 하는 곳

- **effect·타이머 예산(사용자 결정 2026-11-19):** `useEffect`·`useLayoutEffect`·`setTimeout`·`setInterval`·`requestAnimationFrame`은 공용 훅(`src/lib/use-*.ts`)과 `effect-baseline.json`에 적힌 파일에만 있다 — ESLint가 새 파일을 막고 `src/source-rules.test.ts`가 파일별 개수가 늘지 않게(줄면 기준선을 낮추게) 본다. 기준선을 올리는 것은 사용자 승인. 줄였으면 `UPDATE_EFFECT_BASELINE=1 npx vitest run src/source-rules.test.ts`.
- **한 길 규칙(사용자 결정 2026-11-19):** raw hex · 기본 `<select>` · `router.push` · 기본 체크박스 · `dangerouslySetInnerHTML` · `title` 툴팁은 공용 부품 한 곳에만 — `src/source-rules.test.ts` "one path per concern"이 본다(허용 목록에 사유). 서버 규칙의 사본(`section-number`·`number-model`·`caption-slot-model`·`identity-text`)은 `src/lib/rule-cases.test.ts`가 백엔드가 뽑은 사례로 대조한다.
- **기능 맵:** 화면의 주소·조작·함정·스모크 머리가 바뀌면 `docs/qa/feature-map.md`의 그 줄도 같은 커밋에서 고친다(에이전트가 앱을 열 때 보는 색인).
- **프런트 텍스트:** en·ko 메시지를 한 쌍으로 추가한다(`i18n-messages.test.ts`가 키 집합을 가드). 인터랙티브 요소에는 `data-testid`(`rules/frontend/identifiers.md`).
- **화면·동작·라벨을 바꾸면 사용 설명서의 글도 같은 커밋에서, 그림은 정식 업데이트 준비 때(사용자 결정 2026-11-15):** `frontend/public/manual/user-manual.md`의 해당 조각을 고친다.
  - 그림은 `dev`에 올릴 때마다 다시 뽑지 않고 `dev`→`main` 정식 업데이트 준비 때 그 묶음에서 바뀐 화면의 장면만 뽑는다(`MANUAL=app ONLY=<장면,…> node scripts/pw-manual-shots.mjs`, 장면 이름은 스크립트의 `SCENES`, 루트 Commands. 전부는 공용 부품·테마처럼 모든 화면이 바뀌었을 때만) — 새 그림이 필요한 조각은 그때까지 글로만 적고, 그림 줄(`![…](img/…)`)과 찍는 장면은 정식 업데이트 때 더한다(없는 그림을 가리키면 아래 시험이 실패한다).
  - 설명서는 화면 라벨을 영어 화면 글자 그대로 **굵게** 적는다 — `manual-content.test.ts`가 굵은 영어 글자를 en 문구 사전과 대조하고(라벨을 바꾸면 여기서 걸린다), 권한 키 전부·그림 빠짐과 남음·도움말이 여는 조각·바깥 주소와 IP 없음을 본다.
- **문단 번호 칸(표 풀기·표준화 명세 F5):** 번호 칸의 값과 내용 경계는 서버가 정해 보낸다(문서 보기 `units[].number`, 단위 목록 `content_start`) — 화면은 읽기만 하고 다시 정하지 않는다. 따라 고치기 미리 보기 `planFollow`는 서버 `numbering.plan_follow`의 사본이라 함께 고친다. 용지·번호 칸 부품은 → 16

## 규칙 — frontend에서 불러오는 것

아래 규칙은 루트에서 세션마다 싣지 않고 이 폴더를 다룰 때만 실린다(2026-11-14 문맥 정리).

@../rules/languages/typescript.md
@../rules/frontend/identifiers.md
@AGENTS.md
