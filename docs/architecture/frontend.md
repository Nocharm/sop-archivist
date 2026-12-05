# frontend 코드 구조 상세

> [`frontend/CLAUDE.md`](../../frontend/CLAUDE.md)가 줄여 싣는 내용의 원문이다(살아 있는 문서). 이 문서가 설명하는 구조(부품·모델·화면)가 바뀌면 `frontend/CLAUDE.md`와 함께 같은 커밋에서 고친다. 경로 표기는 `frontend/CLAUDE.md`와 같다 — `src/…`·`public/…`·`scripts/…`는 `frontend/` 아래.
>
> v2(섹션 매핑, 제품 명세 `docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md`)는 모듈마다 화면을 더해 간다. 이 문서는 **지금 있는 것**만 싣고, 모듈이 더한 것은 그 모듈이 절을 더한다. 옛 v1(문장 잇기 · 검토) 화면의 구조는 태그 `v1-final`의 이 문서에 있다.

## 1. 공통 lib

- `src/lib/api.ts` `apiFetch`(인증 헤더, dev 사용자는 요청마다 localStorage에서 읽음) — 맨 `fetch(`는 여기와 `auth-mode.ts`에만 둔다.
- `api-errors.ts` `humanizeApiError`(상태 코드별 사람 말 문구, 업무 규칙 거절은 `rule.<code>` 문구, 서버 원문은 422 검증 사유에만).
- `access.ts` 권한 카탈로그 미러(backend `app/access/catalog.py`와 같은 값 · 같은 차례, 7개) · `permission-groups.ts`(화면의 갈래) · `i18n-messages.ts` en/ko 메시지(쓰는 키만 둔다).
- `keycloak-login.ts` OIDC 설정 단일 소스(PKCE는 `crypto.subtle`이 있을 때만).
- `genId()`·`copyText()`(secure context 우회), `datetime.ts`(Asia/Seoul), `download-name.ts` · `save-file.ts`(파일 받기).
- localStorage 키 접두는 `sopa.`.

## 2. 묶음 API와 순수 모델

- `lib/api-bundles.ts`: 목록 `listBundles`, 만들기 `createBundle`, 개요 `getBundle`, 고치기 `updateBundle`, 삭제 `deleteBundle`, 구성원 `putBundleMember` · `removeBundleMember`와 응답 타입(`BundleListItem` · `Bundle` · `BundleMember`). 값 목록 `OUTPUT_LANGS` · `MEMBER_ROLES`와 입력 상한은 backend와 같다. 계약은 `docs/architecture/api-contract.md`.
- `lib/api-documents.ts`: 문서 목록 `listDocuments`, 업로드 `uploadDocument`(읽어 둔 바이트를 `new Blob([bytes])` + 원래 이름으로 보낸다, revision 없음), 고치기 `updateDocument`, 지우기 영향 `getDocumentImpact`, 지우기 `deleteDocument`와 응답 타입(`SopDocument` · `DocumentWarning`). 값 목록 `DOC_SIDES` · `DOC_KINDS`와 입력 상한은 backend와 같다.
- `lib/upload-model.ts`(착수 결정 K3): 업로드의 순수 흐름 — `pickFiles`(고르기 · 놓기 이벤트 처리 안에서 모든 `File`의 `arrayBuffer()` 읽기를 그 자리에서 시작, 읽기 실패는 결과에 담음) → `buildUploadItems`(처리 중 줄) → `sendInOrder`(**읽기가 모두 끝난 뒤** 고른 차례로 하나씩 보내고 줄마다 `reading` · `waiting` · `sending` · `done` · `readError` · `sendError`를 알림, 실패한 줄을 건너 다음을 보낸다). 사내 PC의 DRM이 고른 직후 잠깐만 복호화해 주는 것으로 보고 고친 "뒤 파일이 DRM 거절" 버그의 처방이다 — 파일을 보낼 때 다시 읽지 않는다.
- `lib/document-model.ts`: 문서 줄의 글자 — 경고 칩(`getWarningChip`: **Tracked changes accepted** · `n changes`와 종류별 수 툴팁, **Other language only**와 두 언어 툴팁), 까닭 문구 키(`getReasonKey`: 거절은 `rule.<reject_code>`, 실패는 `documents.failed.<code>`). 판정은 서버가 했다.
- `lib/new-bundle-model.ts` `buildBundleInput`: **New bundle** 창의 입력 판정 — 제목이 있고 출력 언어를 골라야 본문이 나온다(아니면 null → **Create**가 꺼진다). 출력 언어에는 기본값이 없다.
- `lib/identity-text.ts` `normalizeIdentity`: 같은 글 정규화의 화면 사본(backend `identity_text.normalize_identity`). `rule-cases.json`의 사례를 `rule-cases.test.ts`가 대조한다 — 지금 남은 사본은 이것 하나다.
- `lib/assign-model.ts`: 배정 화면의 순수 모델 — 고름(`PickState`: 커서 · 닻 · 고른 묶음 · 고른 줄, `moveCursor` · `extendPick` · `clickGroup` · `clickLine` · `listPickSources` · `keepVisiblePick`), 거름(`filterGroupEntries`), 다음 미배정(`findNextUnassigned` — 마지막으로 받은 상태로 고르고 방금 보낸 것은 건너뛴다), 칩(`buildGroupChip` · `buildLineChip` · `buildDocumentChip` — 서버가 푼 `GroupState`를 그대로 읽고, 줄 선 명령의 `PendingPick`이 있으면 사람이 고른 대상을 먼저 보인다), To-be 나무의 줄(`buildNodeIndex` · `buildTobeRows` · `formatNodeLabel`), 서버 응답 넣기(`buildMappingView` · `applyMappingWrite`), 세기(`countProgress` · `countDocumentProgress` · `countGroupsByNode`), 명령 짓기(`buildSendCommand` · `buildClearCommand` · `buildRemoveTargetCommand` · `buildEditExtraCommand`). **물려받기와 묶음 상태를 여기서 다시 풀지 않는다**(`resolve_targets` · `read_group_state`의 사본이 없다 — 착수 결정 K2 · G15).
- `lib/assign-keys.ts`: 배정 화면의 글쇠 표 하나(`ASSIGN_KEYS` · `HELP_ONLY`). 키 처리(`findAssignKey` — 글자는 글쇠 자리 `code`로 읽어 한글 입력에서도 듣는다) · 도움말 판(`listKeyHelpRows`) · 단추의 글쇠 표시(`formatAssignKey`)가 이 표를 읽고, Tree 줄 두 번 누르기의 판정(`isRowDoubleClick`)도 여기 하나다. `assign-keys.test.ts`가 설명서 `{#assign-keys}` 표와 대조한다.
- 화면은 서버가 계산해 보낸 값을 그린다(묶음 열쇠 · 섹션 · Step No. 꼴 · 물려받기 · 바뀌지 않음의 판정을 화면에 다시 쓰지 않는다).

## 3. 화면 지도와 묶음 안 화면

| 주소 | 화면 | 파일 |
|---|---|---|
| `/` | 묶음 목록(`DataList`, 표 · 카드) · **New bundle** 창 | `app/page.tsx` · `components/bundles/new-bundle-modal.tsx` |
| `/bundles/[id]` | Documents 단계 — As-is · To-be 두 칸의 끌어 놓기 업로드 · 문서 줄(공장 · 기기 고르기 `axis-cell.tsx`, N07 · 템플릿 점수 `template-cell.tsx` · 옛 꼴 물음 창 `side-question-modal.tsx`, N05) | `app/bundles/[id]/page.tsx` · `components/documents/` |
| `/bundles/[id]/assign` | Assign 단계 — 진행 띠 + 배치 B(As-is Tree · To-be Tree │ 경계 │ 오른쪽 칸 Send · Preview) | `app/bundles/[id]/assign/page.tsx` · `components/assign/` |
| `/bundles/[id]/export` | Export 단계 — 남은 일 · 시트 미리보기 · Excel 받기 | `app/bundles/[id]/export/page.tsx` |
| `/bundles/[id]/icons` | 묶음 아이콘 판(N06, 단계 밖 — 배정 화면 알림의 창 · 남은 일 **Go**가 연다) | `app/bundles/[id]/icons/page.tsx` · `components/icons/icon-board.tsx` |
| `/admin` | 권한(역할 · 부여 · 기록) · 직원 동기화 · 배치 작업 · AI · 참조 자료(`reference.manage` — 사유 목록 · 공장/기기 · 템플릿 · 아이콘 사전 `icons-panel.tsx`) | `app/admin/page.tsx` · `components/admin/` |
| `/account` · `/login` · `/manual` | 내 계정 · 로그인 · 사용 설명서 | `app/account` · `app/login` · `app/manual` |

- 단계는 `lib/stages.ts` `STAGES`(Documents `""` → Assign `/assign` → Export `/export`) 하나가 정한다. `parseBundlePath`(주소 → 묶음 id와 단계), `getStageHref`. 단계 띠 `components/stage-nav.tsx`는 한 벌의 마크업을 `<html data-shell>`에 따라 CSS가 왼쪽 레일 또는 위쪽 탭으로 그린다(testid `stage-nav` · `stage-nav-<단계>`). 좁은 모드(창 폭 1280px 아래, `lib/width-stage.ts`)의 왼쪽 레일은 48px에 번호만 남고 이름은 오른쪽 툴팁(`Tooltip side="right"`, 글은 화면 읽기용으로 남는다).
- `components/app-shell.tsx`: 상단 막대 + 본문. 묶음 안이면 단계 띠를 두고, 못 여는 묶음(403 · 404)이면 띠와 묶음 제목을 그리지 않는다. 없는 주소는 `app/not-found.tsx`.
- `components/bundles/bundle-stage.tsx` `BundleStage`: 묶음 안 화면의 틀. `useBundle`로 묶음을 읽어 머리 줄을 그린다 — 코드(`bundle-code`) · 제목(`bundle-title`) · 출력 언어(`bundle-output-lang`) · 내 역할(`bundle-my-role`) · **Members**(`bundle-members`) · **Edit bundle**(`bundle-edit`, owner만), 그 아래 묶음 사유(`bundle-justification`). 못 열면 `BundleLoadError`(`<testId>-missing` · `-error`).
- `components/bundles/members-modal.tsx`: 구성원 창(testid `members`). owner는 사람을 찾아(`SubjectPicker`) 역할을 정해 넣고, 역할을 바꾸고, 뺀다 — 한 번의 동작이 한 번의 저장이다. editor · 구성원이 아닌 관리자는 명단만 본다.
- `components/bundles/bundle-edit-modal.tsx`: 제목과 묶음 사유 고치기(창 testid `bundle-edit-window` — 여는 단추가 `bundle-edit`이라 따로 부른다. 창과 그 창을 여는 단추에 같은 testid를 주지 않는다). 출력 언어는 보이기만 한다.
- `components/documents/documents-board.tsx` `DocumentsBoard`: Documents 단계의 본문. 목록은 `lib/use-documents.ts`(읽기 훅 — 쓰기 응답은 다시 읽지 않고 넣는다, 읽은 `bundle_revision`은 묶음 캐시로). 칸마다 `UploadDropBox`(`documents-drop-<side>` · 숨은 `documents-file-<side>` · **Choose files** `documents-pick-<side>`, `.docx`만 고르게 하지만 놓은 파일은 걸러 내지 않는다 — 서버가 까닭을 남긴다), 처리 중 줄 `UploadRow`(쉬머 `.sk`, 거절이면 까닭과 닫기), 문서 줄 `DocumentRow`(상태 칩 · 번호 · 판 · 제목 `CommitInput` · 종류 `Select`(To-be만) · 경고 칩 · 템플릿(N05) · 공장/기기(N07) 자리 · 줄 끝 `MorphButton` — **Open in Assign**(Ready가 아니면 꺼짐, 파일 이름도 같은 곳으로 가는 링크 · `?doc=`) · **Original**(Ready인 문서 · 구성원만 — `original-modal.tsx`가 원본 보기를 `Modal size="sheet"`로 연다, 아래 "원본 보기") · 문단 Excel · 지우기). 고르기를 여러 번 해도 보내기는 `sendQueue` 하나로 선다. 쓰기는 `readBundleRevision`을 싣고 응답의 revision을 `setBundleRevision`으로, 409면 묶음과 목록을 다시 읽는다. 지우기는 영향(`impact.mappings`)이 0이 아니면 `ConfirmModal`로 먼저 묻는다. 구성원이 아닌 `bundle.admin`에게는 상자와 고치기가 없다.
- `components/assign/assign-board.tsx` `AssignBoard`: Assign 단계의 본문(`BundleStage`의 `fill` — 본문이 남은 높이를 채우고 칸마다 따로 굴린다, `styles/assign.css` `.asg-*`). 자료는 `lib/use-assign-data.ts`(세 읽기 `/asis` · `/tobe` · `/mappings`를 나란히, 쓰기 응답은 `applyWrite`로 그 자리에), 쓰기는 `lib/use-assign-queue.ts`(4절). 고름 · 거름 · 펼침 · 고른 섹션 · 덧붙일 사유는 화면 상태이고, 글쇠는 `lib/use-key-handler.ts`로 창에서 받아 `assign-keys`의 표로 푼다(입력 칸과 떠 있는 창 · 메뉴는 건드리지 않는다). Enter · Space는 키보드로 포커스가 간 단추(`:focus-visible`)에서만 그 단추의 것이다 — 마우스로 누른 단추에는 포커스를 남기지 않고(판의 `onClick`이 뗀다), 남아 있어도 화면의 글쇠로 받는다. 쓰는 글쇠(`isWriteKey`)는 누르고 있어 되풀이되는 것(`event.repeat`)을 받지 않는다.
  - **배치 B(U2, 사용자 결정 2026-12-05 — 장부 번호: D1 폭 · 좁은 모드, D2 2240부터 글자, D12 배치 B, D15 띠의 거름 칩, D16 탭 · 접기 · 바닥 판단 단추, D17 아이콘, D18 사유 ▾, D21 옆 칸 자리, D30 두 번 누르기)** — `assign-columns.tsx` `AssignColumns`가 grid 하나(`.asg-cols`)를 그린다: `[Trees] [경계 7px] [오른쪽 칸] [2240px부터 옆 칸 자리 .asg-side]`. Trees는 찾기 줄(`tree-search-bar.tsx` — 두 찾기 칸, 44px) 아래 As-is │ 선 띠(38px, 좁은 모드 26px — 아래 "선 띠") │ To-be.
    - **폭 단계는 `lib/width-stage.ts` 한 곳**: `WIDTH_MIN` 1080(앱 최소 폭 `.app`) · `WIDTH_NARROW_BELOW` 1280(좁은 모드: 레일 48 · Trees 최소 560 · 오른쪽 칸 최소 320) · `WIDTH_LARGE_FROM` 2240(글자 토큰 한 단계 `--fs-ui` 13 → 14px · `--row` 28 → 30px, 옆 칸 자리) · `WIDTH_MAX` 2560(`--page-max-desk`). CSS의 `@media (width < …)` · `(width >= …)`는 이 값만 쓰고 `width-stage.test.ts`가 세 스타일 파일을 읽어 대조한다. 화면이 단계를 알아야 하면 `lib/use-width-stage.ts`(`useWindowSize` 위). 진행 띠가 줄어드는 자리는 창이 아니라 판의 폭이라 `@container`(`.asg-board`)로 건다.
    - **오른쪽 칸의 폭 · 접힘은 `lib/assign-layout.ts` 한 곳**(`sopa.assign.rightWidth` · `sopa.assign.rightFolded`, `useSyncExternalStore`): 경계 `column-splitter.tsx`(`assign-split`, role separator — 끄는 동안은 `--asg-right-w`만 고쳐 다시 그리지 않고 놓을 때 한 번 적는다, 360~720px(`clampRightWidth`), 두 번 누르기 · Enter = 기본 폭, ← · →는 16px씩). 이펙트 · 타이머가 없다.
    - **오른쪽 칸 `right-column.tsx` `RightColumn`**(`assign-panel`): 아이콘 탭 **Send**(`S`) · **Preview**(`O`) — 고른 탭만 이름과 글쇠를 보이고 다른 탭은 툴팁, 탭 본문은 `<Activity>`로 숨긴다(Preview는 처음 열 때 붙는다). 판단 단추(`assign-actions`: Assign · Also · Deleted · N/A · Clear)는 탭과 상관없이 아래 고정. `]`(또는 접기 단추)로 44px 레일(`assign-rail`)이 되고 같은 아이콘이 남는다 — 레일의 툴팁은 안쪽(`Tooltip side="left"`, `floating.placeBeside`)으로 뜬다. 탭 글쇠 · 도움말 · Tree 줄 두 번 누르기는 접힌 칸을 편다. 따로 띄우기(⧉) · 옆 칸(▥)은 U6이라 그리지 않는다.
    - **선 띠 · To-be 흐림(U3, D11 · D13)** — `link-gutter.tsx` `LinkGutter`(`assign-links`)가 SVG 하나에 커서 묶음 → 보낸 곳 실선 · → 추천 옅은 점선, 0.12초 머문 호버 묶음 → 회색 점선을 긋는다. **무엇을 잇고 밝히는지는 `lib/link-lines.ts` 한 곳**(`planTobeLinks` — 서버가 푼 `GroupState`의 보낸 곳과 추천 위 셋으로: 밝은 마디 = 보낸 곳 · 그 윗마디 · 추천 · 고른 섹션, 찾는 동안 흐림 없음 / 끝 줄 = 그려진 줄 · 접혔으면 가장 가까운 윗마디 · 문서를 접었으면 문서 머리, 찾기로 빠진 마디는 긋지 않음 / `planLinkPaint` — 두 끝이 판 안일 때만 긋고 밖의 To-be 끝은 ↑ · ↓ 수). 사본 판정이 아니다 — 보낸 곳 풀이는 서버 값이다. 재기 · 쓰기 · 호버 머묾 · 따라 굴리기는 공용 훅 `lib/use-link-lines.ts`: 두 Tree의 scroll · ResizeObserver · 줄 붙고 빠짐(MutationObserver childList) · `<html data-tree-lines>`마다 rAF 한 번에 **끝 줄만** 읽고(줄마다 재지 않는다) SVG만 다시 쓴다. To-be Tree는 `links`로 `data-off`(38%, 호버 · 포커스면 밝게) · `data-follow`(하늘색 막대 `--hl` + `← 7.2.1`) · 추천 차례를 그리고, 선의 끝 줄은 아직 붙이지 않은 구간이어도 그려 둔다(`useProgressiveList` `minVisible`). 커서를 옮기면 To-be Tree가 보낸 곳(없으면 추천 1)으로 굴러간다 — 커서가 바뀐 때만이고(첫 커서는 아니다 — `?doc=`로 연 To-be 자리를 덮지 않게), 그때 따라갈 곳이 없었으면 처음 나타날 때 한 번, 그사이 사람이 To-be를 굴렸으면 굴리지 않는다(`link-lines.stepFollow`). 같은 커서에서 끝만 바뀌어도(늦은 AI 순위 · 펼침 · 찾기) 다시 굴리지 않는다.
    - **Tree 줄 두 번 누르기 = Preview 탭**(D30): 두 Tree의 목록이 한 번씩 받아 `assign-keys.isRowDoubleClick`으로 가린다(줄 안의 단추를 두 번 누른 것은 그 단추의 일). 두 번 눌러 보내기는 없다 — 보내기는 Enter · 숫자 글쇠 · 단추.
    - **바닥 시트(U8, D23)** `bottom-sheet.tsx` `BottomSheet`(`assign-sheet`): 배정 화면(`.asg-board`) 바닥에서 올라오는 시트, 탭 **Result preview**(`Space`) · **Match**(`M`). 상태 기계(누르고 있기 · 탁 · M · Esc) · 높이(30~90%, `sopa.assign.sheetHeight`) · 문서로 거른 행 · Match 행은 `lib/bottom-sheet-model.ts`, 글쇠는 `lib/use-bottom-sheet.ts`가 창 capture에서 먼저 받아(keyup까지 봐야 길게/짧게를 가른다) 기본 동작을 막고 배정 글쇠 처리는 `sheet_result` · `sheet_match`를 건너뛴다. Result preview는 Export 미리보기 응답(`GET …/export/preview?around_group=` — 커서 묶음 둘레 500행 창, 열 때만 · 매핑 revision · 손질 id가 바뀌거나 창 밖 묶음으로 옮기면 다시 — `shouldMoveWindow`)의 첫 시트를 Export와 같은 `SheetPreview`로 그리고 커서 묶음의 문서 행만 보이게 거른다(`currentGroups` 행에 `data-cur`) — 행은 서버 값 그대로. Match는 서버가 푼 `GroupState` 대상(묶음 머리 + 줄마다)을 묶음 차례로 편다. 창(aria-modal)이 아니라 열어 둔 채 배정 글쇠 · 줄 누르기가 그대로 듣는다. Match 행 = 커서 이동(`moveTo`), 섹션 = To-be Tree 그 마디(`revealTobeNode` + 고르기 + 굴리기). 줄 펼치기 글쇠였던 Space는 → · ←가 맡는다. 열린 동안 `useSheetInset`이 시트가 덮는 높이를 `.asg-board`의 `--bsh-h`로 실어 두 Tree 본문이 그만큼 아래 여백 · scroll-padding을 둔다(커서 줄이 시트 밑에 가려지지 않게).
  - **K2(고른 것만 화면이 먼저)**: 보내면 `send()`가 명령을 줄에 세우고 커서를 바로 옮긴다(`goNextUnassigned`). 보낸 대상의 칩은 줄 선 명령에서 읽은 `PendingPick`으로 먼저 그리고(`data-pending`), 응답이 오면 `applyWrite`가 서버가 다시 푼 `groups` · `documents`를 넣은 뒤 명령이 줄에서 빠진다. 거절되면 명령만 빠져 칩이 서버 값으로 돌아간다.
  - **As-is 손질**(`components/assign/asis-edit-tools.tsx` `useAsisEdit` · `asis-edit-dialogs.tsx` · `asis-notice.tsx`(띠의 번호 튐 알림 `AsisNotice` · As-is Tree 머리의 문단 Excel 단추 `ParagraphExcelTool`), 모델 `lib/asis-edit-model.ts`, API `lib/api-asis-edit.ts`): 왼쪽 칸 메뉴에 손질 항목을 더하고(`renderMenuItems(subject)` — 묶음 · 줄은 `source-menu`의 `extra`에, 표 머리 줄 · 숨은 줄은 손질 항목만 있는 메뉴 `EditMenu`) 그 창을 그린다(묶음 열쇠 적기 · 줄 나누기 · ⚠ 살피기 · 매핑이 옮겨지는 손질의 확인 · 문단 Excel 되받기). **⚠ · 묶음 열쇠 · 매핑이 어디로 옮겨지는지는 서버가 보낸 값(`group.breaks` · 손질 응답의 `moved_mappings` · `question`)을 그린다** — 화면이 번호 차례를 셈하지 않는다.
    - 대상: 고른 것 위에서 메뉴를 열면 고른 것 전부(`buildSubjectTarget` — 묶음들은 `group_ids`, 이어진 줄 범위는 두 끝과 `span`, 표 머리 줄은 `table_index`). `asis-tree`는 고른 묶음 · 줄 위의 오른쪽 클릭이 고름을 지우지 않게 한다.
    - 손질은 배정 화면의 쓰기 줄에 선다(`AssignCommand`의 `asis_edit` · `asis_undo`, 4절). 응답이 `applied: false`면 확인 창을 띄워 `confirm`(붙이기는 `keep`)을 실어 다시 세운다. 받아들여지면 `use-assign-data.applyAsisEdit`가 그 문서를 갈아 끼우고 `/mappings`를 다시 읽는다(줄이 기다린다).
    - 왼쪽 칸의 표시(`asis-tree.tsx`): 묶음 머리의 ⚠ 단추(`assign-group-<id>-break`), 표 머리 줄(`listLineRows` — 표의 줄이 처음 나오는 자리 앞에 하나, 띠 표는 없음), 사람이 정한 열쇠의 꼬리표(`KeyTag`), **Hidden lines**(`with_hidden` 다시 읽기 — 다른 언어 · 잡음 줄은 흐린 줄, 묶음 밖 줄은 문서 끝 `UngroupedBlock`).
    - 문단 Excel 되받기는 줄에 세우지 않는다 — 줄이 비었을 때만 **Apply** 가 켜지고, 쓴 뒤 세 읽기를 다시 한다.
  - 부품: `progress-strip.tsx`(한 줄 띠: 진행 막대 `assigned / groups`(나머지 수는 툴팁과 화면 읽기용 글 `assign-progress-<key>`) · 거름 칩(여기 한 번만 — 칩의 수는 `assign-model.countStateFilters`, 그 거름이 보여 줄 묶음 수) · 다음 미배정 · 다른 모듈의 알림 자리 `notices` · 되돌리기 · Export · 멈춘 쓰기의 다시 시도/버리기. 알림은 늘 짧은 글 + 툴팁이고 알림 전체가 단추다. 판이 좁으면(`@container` 1560px 아래) 단추 · 알림이 아이콘 + 수로 줄고 이름은 툴팁 — 띠는 어느 폭에서도 한 줄(D15, 배치 감사 A2)), `asis-tree.tsx`(As-is Tree: 문서 · 묶음 · 줄 — Tree 줄 부품(11절), 깊이 · 접기 · 글쇠 차례는 `lib/tree-model.ts` `buildAsisTreeShape`(열쇠의 앞마디 묶음 아래, 보이기 계산) · `planAsisRows`(접힌 묶음 · 문서를 빼고 커서 묶음은 남긴다 — 배정 화면 `order`가 이 차례), 칩은 `buildGroupChips`(미배정은 칩 없음 · No summary는 `listNoSummaryGroups` — D7 · D8), `memo` 행 + `useProgressiveList`, 커서 묶음은 `minVisible`로 늘 그린다, 행은 제 낙관 값(`pendingPick`)만 받아 보낼 때 그 행만 다시 그린다 — 줄의 낙관 표는 펼친 묶음만 받는다, 줄 끝 ⋯ · 오른쪽 클릭은 `source-menu.tsx` — As-is 손질 도구가 `extra`에 항목을 더한다), `pick-panel.tsx`(Send 탭의 본문 `assign-send`: 머리 · `recommend-list.tsx` 추천 셋(숫자 글쇠 · 근거 꼬리표 Text/Prev/AI, 점수는 오지 않는다 — 후보가 없거나 받지 못했으면 "오른쪽 나무에서 고르세요"). 추천은 `lib/use-recommendations.ts`가 고른 묶음이 든 100개 덩이(`assign-model.pickRecommendPage`)를 To-be 문서 거름 · 매핑 revision과 함께 묻는다(`useLoaded` 캐시 4덩이, 고른 묶음 `focus_group_id`는 열쇠 밖 — 덩이 안에서 커서를 옮기면 목록을 다시 받지 않고, AI 순위가 아직 없는 그 묶음 하나만 따로 물어 AI 작업 순위를 올린다). AI 보조 순위(N12)가 `pending`이면 상단 바 폴러의 이 묶음 작업 지문(`use-ai-jobs` `useAiBundleSignature`)이 바뀔 때마다 한 바퀴 더 묻는다(바퀴는 늘기만 한다 — 지난 열쇠의 캐시로 돌아가지 않는다, 새 타이머 없음). AI 순위가 막 도착한 묶음을 사람이 이미 보냈으면(배정됐거나 보내는 중) 앞 후보를 그대로 둔다(`keepShownCandidates`). AI가 삭제될 듯하다고 한 묶음은 **Deleted?** 칩(`deletedHints` → `onDeletedHint`, 출처 `ai`). `Enter` · **Assign** 의 대상은 `pickAssignTarget`(그 묶음에서 나무로 고른 섹션 → 첫 추천 → 전에 고른 섹션, 추천이면 `getCandidateOrigin` — 근거에 AI가 있으면 `ai`, 아니면 `recommended`) · 문서 거름 `MultiSelect` · `justification-box.tsx` · `target-list.tsx`(지금 대상 — 행마다 `renderExtra`에 `unchanged-box.tsx`) · `assign-help.tsx`), `tobe-tree.tsx`(To-be Tree: 문서 · 마디 — 줄 마디는 숨긴다, 아래 마디가 있는 마디(`NodeInfo.hasChildren`)는 접고(`TobeView.foldedNodes`), 없는 마디는 점을 누르면 `/tobe-nodes/{id}/lines`), `status-chip.tsx`(`StatusChip` 하나 · `StatusChips` 하나 + n — +n에 올리거나 누르면 칩 전부와 할 일 팝오버, 열 때만 그린다. 차례는 `assign-model` `CHIP_ORDER`: Target removed › No summary › Split › 보낸 곳 › Deleted · N/A), `icon-chip.tsx`(줄 글 속 아이콘 칩 `IconText` — 왼쪽 줄과 오른쪽 섹션 글이 부른다).
  - **아이콘(N06)**: 줄 토큰 `{at, md5, name}`의 이름은 서버가 고른 값(묶음 > 사전)이다 — 칩은 그 자리에 그림 16px + 이름, 이름이 없으면 점선 + `?`(자리 나누기 `lib/icon-model.ts` `splitIconText`). 그림은 `lib/use-icon-image.ts`(인증 헤더로 한 번 받아 object URL로 남기고 같은 주소는 모든 칩이 함께 쓴다, EMF · WMF는 `emf-converter/lite`로 PNG). 위쪽 알림 `icons-notice.tsx`(수는 매핑 읽기의 `unnamed_icons` — 무거운 판은 창을 열 때만 읽는다)가 판을 창(`Modal size="xl"`)으로 열고, 창을 닫을 때 이름을 저장했으면 `reload()`로 칩을 다시 읽는다. 판 `components/icons/icon-board.tsx`는 `/bundles/[id]/icons` 페이지와 함께 쓴다(저장 응답이 판 전체라 다시 읽지 않는다, 409 · 404면 다시 읽는다).
  - 행에 내려가는 처리기는 `lib/use-latest-callback.ts`로 늘 같은 함수다 — 커서를 한 칸 옮길 때 바뀐 행 둘만 다시 그린다(최악 묶음 1,300개).
  - **원본 보기(A4, U-g)** — 올린 DOCX를 회색 책상 위 종이(인쇄 미리보기)로 그리고 고른 As-is 줄의 문단 · 표 칸을 칠해 따라간다. 읽기만 한다. v1(`v1-final`)의 부품을 v2 꼴로 옮겼다(v1 설계 `git show v1-final:docs/architecture/decisions.md` 2026-11-27-original-view §5.2~5.5).
    - **자리와 번호는 서버 값이다.** 따로 묻는 자리 조회가 없다 — `/asis` 응답의 줄마다 실린 `xml_path`(그 줄이 난 원본 블록)와 `number`(서버가 읽은 번호)를 쓴다(`lib/original-place-model.ts` `listLinePlaces` · `lib/original-numbering-model.ts` `readLineNumbers`). 원본 파일만 `GET /documents/{id}/file`로 받는다(`lib/api-documents.ts` `fetchDocumentFile`).
    - **그리기** `lib/use-original-render.ts`(공용 훅): 원본 파일 → 표지 심기(`plantPlaceMarks` — 경로마다 책갈피 `sopa_<n>`, 그리개가 `<span id>`로 그린다) → `components/original/original-render.ts` `renderOriginal`(docx-preview) → 링크 거르기 → EMF · WMF → 서버 번호 → 쪽 나누기. host는 React가 자식을 두지 않는 빈 div이고 그 **그림자 뿌리** 안에 그린다(`openOriginalRoot` — 그리개 CSS가 앱에 닿지 않고 앱 CSS도 안으로 들어가지 않는다, 안의 모양은 `OV_SHADOW_CSS`의 토큰뿐).
      - 그리개(`docx-preview` · `jszip` · `emf-converter/lite`)는 `import()`로만 불러온다 — 첫 화면 번들에 넣지 않는다(`source-rules.test.ts` "the original view's renderer").
      - 올린 문서에서 온 CSS · 링크는 믿지 않는다. 거르는 곳은 `original-render.ts` 하나(`scopeRenderedStyles` — 바깥 자원을 받는 규칙 · `:host` 규칙을 버린다, `stripUnsafeLinks` — `http(s)` · `#`만 남긴다).
      - EMF · WMF는 메타파일이 든 문서에서만 `emf-converter/lite`를 불러 같은 img의 PNG로 바꾼다(`renderMetafiles`, 그림 하나 5초를 넘거나 못 그리면 빗금 상자 `replaceUnrenderable`).
      - **목록 번호에 그리개의 카운터를 쓰지 않는다**(2026-12-02 사용자 결정 그대로) — 번호 형식 수준의 문단(`readNumberedLevels`)은 그리개 번호를 끄고, 줄과 짝지어진 문단에만 그 줄의 `number`를 같은 `::before` 자리에 건다(`applyServerNumbers`). 짝 없는 번호 문단(목차 · 화면에 없는 줄)은 번호 없이, 글머리표는 그리개 그대로. 화면이 번호를 세지 않는다(G15).
      - 쪽은 앱이 종이 높이로 나눈다(`paginateRendered`, 셈은 `lib/original-page-model.ts` `planPageBreaks` · `planRowBreaks`) — 숨긴 칸에서는 잴 것이 없어 **처음 보일 때 붙이고 그 뒤로는 `<Activity>`로 숨긴다**(배정 화면).
      - 같은 문서는 다시 그리지 않는다: 그린 DOM을 문서 넷까지 둔다(`keptRenders` — 칸 · 창을 닫아 부품이 떼어져도 옮겨 붙인다). 그린 뒤 줄이 바뀌면(As-is 손질 · 숨은 줄 보기) 심어 둔 표지를 경로로 다시 짝짓고(`remapPlaceMarks`) 번호만 다시 건다 — 심지 않은 경로의 줄이 생겼을 때만 다시 그린다. 상태 전이는 순수 함수 `reduceOriginalRender`(`loading` · `ready` · `none`(404 — 바이트가 없는 문서) · `error`).
    - **따라가기** `lib/use-original-follow.ts`(공용 훅): 고른 줄들의 표지를 모두 칠하고(`pickFollowTarget` — 문단 `p` · 표 칸 `td` · 표 `table`) 첫 문단을 거리별 움직임으로 가운데에 둔다(`readFollowMotion` — 보이면 칠만 · 한 화면 남짓이면 부드럽게 · 멀면 흐렸다 밝힘 · 글쇠 반복과 움직임 줄이기는 바로). 칸 폭에 맞춘 배율(CSS `zoom`)과 쪽 칩도 여기서. 줄에는 쪽이 실리지 않아 표지를 못 찾은 줄은 "자리를 못 찾았어요"만 알린다.
    - **부품** `components/original/original-view.tsx` `OriginalView`(`follow`가 없으면 원본만 — Documents의 창). 이 파일과 아래 두 파일에는 이펙트가 없다.
      - 배정 화면: `components/assign/original-pane.tsx` — 오른쪽 칸의 **Preview** 탭 본문(글쇠 `O` · 탭 `assign-tab-preview` · Tree 줄 두 번 누르기가 연다, 닫기 단추는 없다 — **Send** 탭 `S`로 돌아간다). 보이는 문서는 커서 묶음의 것, 칠하는 줄은 고른 줄 또는 고른 묶음들의 줄 전부(`assign-model.readOriginalPick` — 커서 묶음이 맨 앞). 두 Tree는 늘 그대로 보인다(아래 시트 · 1180px 아래 To-be 나무 자리 바꾸기는 배치 B에서 없앴다 — `revealTree` · `flushSync`도 함께). 글쇠를 누르고 있는 동안(`event.repeat`)은 `repeating`으로 바로 따라간다.
      - Documents: `components/documents/original-modal.tsx`(문서 줄의 **Original** — As-is · To-be 모두, 따라가지 않는다. 줄 자료가 없어 자동 번호 문단은 번호 없이 보이고 그렇다고 알린다).
    - To-be 원본을 배정 화면에서 따라가는 것은 하지 않았다 — To-be 줄 응답에는 `xml_path`가 없다(블록에는 있다).
  - **바뀌지 않음(N10)** `unchanged-box.tsx`: 대상 행의 칩(서버가 보낸 `MappingRow.unchanged`를 `assign-model.describeUnchanged`로 글만 짓는다 — 판정 사본 없음), **Compare**(펼칠 때 `GET /mappings/{id}/compare`를 `useLoaded`로, 열쇠는 매핑 id와 revision — 쌍 → 줄은 `buildCompareRows`, `order` 쌍만 `diffWords`로 단어 차이를 짚는다. 차이 표시는 보이기만 한다. 아이콘이 든 줄은 판정이 견준 이름의 칩을 조각 사이 그 자리에 끼운다 — `icon-model.placeIconsInParts`), **Mark as unchanged** · **Mark as changed**(`buildOverrideCommand`), **Change summary**(`buildEditSummaryCommand` — 같음이면 접혀 있고 쓰면 서버가 바뀜으로 함께 저장). 쓰기 응답의 `unchanged`(닿은 문서 · 묶음의 행마다 다시 계산한 값)는 `applyMappingWrite`가 그 행들에 넣는다. 거름 **Changed** · **Changed, no summary**는 그 묶음에서 고칠 수 있는 행 — 묶음 자신의 행(`targets`의 via group)과 줄 자신의 행(`line_targets`의 via line) — 의 상태로(문서째 행은 거기서 고칠 칸이 없어 빼다), 진행 띠의 바뀐 행 · 요약 없음은 `countChangedRows`.
  - 주소의 `?group=<id>`(내보내기 화면 남은 일의 **Go**)와 `?doc=<id>`(Documents 행의 **Open in Assign** · 파일 이름 링크, `stages.getAssignDocHref`)는 페이지(`app/bundles/[id]/assign/page.tsx` — `useSearchParams`라 `Suspense` 안)가 읽어 `start`로 넘기고, 처음 그릴 때 한 번 `assign-model.readStartView`가 고름 · 굴릴 자리를 정한다: `?group=`은 그 묶음을 고르고 그 자리로(가까운 쪽), `?doc=`의 As-is 문서는 첫 묶음을 고르고 문서 머리를 왼쪽 칸 위로, To-be 문서는 고름을 비운 채 오른쪽 나무의 문서 머리를 칸 위로(`TobeTree` `focusDocumentId`가 그 머리까지 미리 그린다). 둘 다 오면 `?group=`이 먼저, 이 화면에 없는 묶음 · 문서면 그 값은 없는 것으로 본다. 굴리기는 `use-scroll-into-view`(`ScrollTarget` — `nearest` · `start`).
- `components/export/export-board.tsx` `ExportBoard`: Export 단계의 본문. 한 읽기(`lib/api-export.ts` `getExportPreview` — `useLoaded`)가 남은 일 목록과 시트 셋(시트마다 앞 500행)을 준다. 위: **Remaining items**(`unresolved-list.tsx` — 수가 있는 항목은 줄마다 수와 **Go**(`navigate(href)`, 주소는 서버가 보낸다), 0인 항목은 한 줄에 ✓로, 알림(`notice`)은 ⓘ로 — 나누기는 `lib/export-model.ts` `groupUnresolved`) · 오른쪽 위 **Download Excel**(`downloadExport` → `saveBlob`, 이름은 서버의 `Content-Disposition`, 남은 일이 있으면 옆에 그 수 — 막지 않는다). 가운데: 시트 탭(`export-tab-<시트>`)과 `sheet-preview.tsx`(머리 위에 붙는 표, 띠 As-is · To-be와 흐린 칸(`meta.shared_cols` — `isSharedCell`)은 화면만, 묶음 첫 행은 굵은 위 선 `isGroupStart`, 열 비율 `toColumnPercents` · 띠 `listBandTones`는 옛 `sheet-view-model`에서 옮겼다). 앱 버전(`APP_VERSION`)은 `?app_version=`으로 실어 Info 시트에 적게 한다. 문서가 하나도 없으면 `export-empty`.
- `components/status.tsx`: 역할 태그 `RoleTag`, 배치 결과 `OutcomePill`.

## 4. 공용 훅·저장소·쓰기의 틀

- `bundle-store`(묶음 캐시 — 화면 진입마다 다시 부르고 로그아웃·사용자 전환 때 비운다. 저장 응답은 `putBundle`, revision만 주는 응답은 `setBundleRevision`, 지금 revision은 `readBundleRevision`. 나중에 시작한 요청 · 저장이 늘 이긴다).
- `command-queue.ts`: 쓰기를 누른 차례대로 하나씩 보내는 순수 큐(React 없음) — `push` · `take` · `settle` · `requeue`(달리던 명령을 맨 앞에 다시) · `fail`(멈춤) · `retry` · `drop`. 실패는 `classifyFailure(status, code)`가 셋으로 가른다: `conflict`(409 `revision_conflict`) · `refused`(그 밖의 4xx — `undo_conflict`도) · `broken`(끊김 · 5xx). **`shouldHalt`: 거절은 멈추지 않는다**(그 명령만 버리고 뒤에 줄 선 것을 이어 보낸다), 어긋남도 멈추지 않고 다시 읽은 뒤 이어 보내되 같은 명령이 `MAX_CONFLICT_RETRIES`(3)번을 넘겨 어긋나면 멈춘다, 보내지 못한 것만 멈춘다(착수 결정 K1 · K2). 옛 장벽 · 미루기 · 되묻기와 `write-log.ts`는 걷었다 — v2의 revision은 묶음 하나의 것이라 `bundle-store`가 든다.
- `use-assign-queue.ts`: 배정 화면의 쓰기 줄. `enqueue`가 명령을 세우고 `pump`가 하나씩 보낸다 — 보낼 때 **화면이 보고 있는 매핑의 revision**(`use-assign-data`의 `readRevision` — 마지막으로 `/mappings`를 읽었거나 쓴 때의 값)을 싣고, 받아들여지면 `onWrite`(응답을 화면 상태에, 묶음 캐시의 revision도 따라온다) → `settle`. 묶음 캐시(`bundle-store`)의 revision을 싣지 않는다 — 제목 · 구성원을 고치거나 다른 화면이 묶음을 다시 읽어 캐시만 앞서가면 낡은 매핑 화면이 409 없이 저장한다. 409 `revision_conflict`면 `onConflict`(세 읽기를 다시 하고 "다른 사람이 고쳐 다시 읽었습니다")가 끝난 뒤 `requeue`로 그 명령부터 이어 보낸다(K1 · N9-R12). 거절은 `onRefused`(알림, 409 · 404면 다시 읽기 — **그 읽기가 끝날 때까지 줄이 기다린다**: 기다리지 않으면 뒤 명령의 응답 위에 늦게 온 읽기가 덮인다) 뒤 `settle`. `unsettled`가 낙관 칩의 재료다. As-is 손질(`asis_edit` · `asis_undo`)도 같은 줄에 서고(`postAsisEdit` · `undoAsisEdit`, **그 문서의 마지막 손질 id는 줄에 설 때** `readEditId`로 읽어 명령 id에 적어 두고 — 앞에 선 내 손질이 받아들여지면 그 결과의 `last_edit_id`를 이어받는다(`advanceBases`) — 숨은 줄 보기 `readWithHidden`은 보낼 때 읽는다). 409의 대상이 `asis_document`(다른 사람이 그 문서를 먼저 손질함)면 다시 보내지 않고 거절처럼 `onRefused`(알림 + 다시 읽기)로 끝낸다(B3) — 새 판을 붙여 다시 보내면 사람이 보지 못한 남의 손질 위에 앉는다. 같은 문서 · 같은 낡은 판으로 뒤에 선 손질은 함께 걷고(`dropStaleBases` → `command-queue`의 `remove`, 다시 읽기는 한 번), 그렇게 거절된 Ctrl+Z는 차례 기억에서 빼지 않는다(서버가 남의 손질을 판보다 먼저 거절하니 아직 내 손질이다) 응답은 `onAsis`(약속을 기다린다)로 간다. **되돌리기(`undo`)는 이 화면에서 마지막으로 받아들여진 쓰기를 되돌린다** — 줄이 받아들여진 쓰기의 차례를 기억해(`asis-edit-model`의 `pushUndo` · `peekUndo`) 그것이 손질이면 그 문서의 손질 되돌리기를, 아니면(기억이 비었을 때도) 매핑 되돌리기를 보낸다. 바뀐 것이 없는 쓰기는 기억하지 않고, 거절된 되돌리기는 기억에서 뺀다.
- `use-assign-data.ts`(세 읽기 · `reload()`는 끝날 때 풀리는 약속) · `use-key-handler.ts`(창 keydown 하나) · `use-latest-callback.ts`(늘 같은 함수로 최신 처리기) · `use-scroll-into-view.ts`(글쇠로 옮긴 커서를 보이는 곳까지).
- `use-ai-jobs.ts`: 최근 AI 작업 저장소 + 폴러 하나(`/api/ai/jobs/recent`, 도는 동안 3초 · 조용하면 30초, 실패하면 늘려 다시, 401 · 403은 쉰다) — 상단 바가 `useAiJobsPolling(loginId)`로 켜고, 화면은 `useAiJobsSnapshot` · `useAiBundleSignature`로 읽는다. 작업을 쌓은 요청 뒤에는 `pokeAiJobs`. 규칙(간격 · 상태 · 묶기 · 지문)은 순수 `ai-jobs-model.ts`, API 타입은 `api-ai.ts`(옛 v1 `ai-jobs-store` · `use-ai-jobs`를 한 파일로 옮겼다).
- `leave-guard`(미저장 이탈 가드)·`use-loaded`·`use-documents`(묶음의 문서 목록)·`use-cursor-list`(서버 커서로 한 묶음씩 이어 받는 목록 — 이미 받은 목록을 나눠 그리는 `use-progressive-list`와 다르다)·`use-dismiss`·`use-window-size`·`use-delayed-flag`·`use-list-view`·`use-route-bundle-id`.
- `ui-prefs`(화면 설정 값 목록)와 `layout.tsx`의 첫 페인트 전 boot 스크립트가 같은 값을 쓴다.

## 5. UI 규칙(디자인 기초 문서)

- raw hex는 `src/styles/tokens.css` 밖에서 쓰지 않고, 다크는 토큰만 바꾸며 화면 코드가 테마로 분기하지 않는다.
- 새 부품은 중립 타일 + 토큰 색 띠로 그린다(파스텔 채움을 쓰지 않는다 — 예: **New bundle** 창의 `.lang-choice`).

## 6. 이동·움직임 공통 층

- 앱 안 이동은 `lib/nav-buffer.ts` `navigate()`(0.6초 버퍼, 같은 곳 재클릭·Esc 취소, 이미 확인받은 이동은 `{ immediate: true }`)로 하고 링크 클릭은 `components/nav-host.tsx`가 창 캡처 단계에서 같은 길로 돌린다 — 사람이 고른 이동에 `router.push`를 새로 쓰지 않는다(저장 안 한 변경 가드 `useLeaveGuard`도 이 길에 걸려 있다).
- 접기·쉬머·폭 모핑·말줄임 툴팁은 `components/ui/motion.tsx`, 긴 목록은 `lib/use-progressive-list.ts`.
- 목록 자리 바꿈(FLIP)은 `motion.tsx` `useFlip`(거리는 `lib/flip.ts`), 원문 모양이 바뀌는 전환은 `useUnwrapMotion`(순수 계산 `lib/unwrap-motion.ts`) — 새로 짜지 않는다.
- 호버로 드러나는 보조 단추는 `.row-actions`(`styles/motion.css`).

## 7. 상자 전체 끌기

- 상자 전체 끌기는 `lib/box-drag.ts`로 한다(끌기 중 표시 `<html data-box-drag>`를 CSS와 `isBoxDragActive()`가 같이 본다). 화면마다의 놓기 규칙은 순수 모델에 둔다 — 포인터 끌기를 새로 짜지 않는다.

## 8. 관리 화면·Markdown 보기

- 관리 화면 `app/admin/page.tsx` + `components/admin/`: 탭·하위 탭은 주소(`?tab=&sub=`)에 둔다. 탭은 `access`(역할 · 부여 · 기록) · `directory` · `batch` · `ai` 넷과 참조 자료 `justifications` · `axis`(공장 · 기기) · `templates`(공식 템플릿) · `icons`(아이콘 사전) · `seeds`(정답표 씨앗) · `eval`(추천 점검)이고 권한 없는 탭은 그리지 않는다. 참조 자료(템플릿 · 아이콘 사전 · 공장/기기 · 사유 · 씨앗)의 탭은 그 모듈이 묶음 `NAV_GROUPS`와 `access.ts` `ADMIN_TAB_PERMISSIONS`에 더한다.
- 부여는 `access-grants.tsx`(목록) + `grant-detail.tsx`(상세, 유효 권한 `effective-permissions.tsx`), 역할 여러 개 더하기는 `add-roles-popover.tsx`. 사내 AI로 등록은 `grant-ai-modal.tsx` — 읽기는 `readGrantsWithAi`(아무것도 쓰지 않음), 미리보기·동명이인 고르기·일괄 본문은 순수 모델 `lib/grant-ai-model.ts`, 반영은 `batchGrants`.
- 규칙은 순수 모델 — `lib/grants-model.ts`(왼쪽 목록), `lib/audit-model.ts`(거르기·날짜 묶음), `lib/batch-jobs.ts`(작업마다 한 줄), `lib/subject-label.ts` + `lib/use-subject-names.ts`(대상 이름을 화면 언어로).
- 관리 화면만의 CSS는 `styles/admin.css`(`.adm-*`, 표 모양은 관리 본문 `.adm-scope` 안에서만) — 공용 `DataList`·`components.css`를 고치지 않는다.
- Markdown 글의 읽기 보기는 `components/ui/markdown-view.tsx` 하나를 쓴다(escape 뒤 서식만 태그로 — 원문 HTML을 그대로 넣는 길을 새로 만들지 않는다).

- 공장 · 기기(N07): 문서 줄의 칸 `components/documents/axis-cell.tsx`(두 `MultiSelect` + 출처 아이콘 + 확인 표시 + 목록에 없음 안내)와 순수 모델 `lib/axis-model.ts`(고르는 목록 거름 · 트리거 글 · 출처 아이콘), API `lib/api-axis.ts`. 값은 서버가 보낸 `document.axis`를 그대로 그린다 — 화면은 거르기 · 추천 판정을 하지 않는다(그 판정은 backend `axis.py`). 관리 탭 `axis`(`components/admin/axis-panel.tsx` · 별칭 글 `lib/axis-admin-model.ts`)는 `?tab=axis&add=<날값>`으로 이름 칸을 미리 채운다. 배정 화면 위쪽 알림은 `components/assign/axis-notice.tsx`(수는 `axis_undecided_asis`).
- 템플릿 점수 · 옛 꼴 물음(N05): 문서 줄의 칩 `components/documents/template-cell.tsx`(`Template 83` + 툴팁의 항목 ✓ · ✗와 참고 값, 옛 꼴이면 경고색 + **Old format?**)와 글자 모델 `lib/template-model.ts`, 창 `components/documents/side-question-modal.tsx`(`Modal size="sm"`, 닫아도 keep)와 차례 모델 `lib/side-question-model.ts`(서버의 `ask_side`인 문서를 그 세션에서 올렸을 때 한 번씩, 처리 중 줄이 다 빈 뒤에 연다 — 답은 409면 다시 읽고 한 번 더 보낸다 `sendWithConflictRetry`). 점수 · 항목 · 옛 꼴 판정(`template.old_format`)은 서버 값 — 화면은 다시 판정하지 않는다(backend `template_rules.py`). 관리 탭 `templates`(`components/admin/templates-panel.tsx` · 자기 점검 글자 `lib/templates-admin-model.ts` · API `lib/api-templates.ts`)는 파일을 고른 자리에서 읽어 보낸다(K3).
- 정답표 씨앗 · 추천 점검(N13): 관리 탭 `seeds`(`components/admin/seeds-panel.tsx` — **New seed bundle**, 줄마다 문서 수 · 마지막 가져오기 · 예시 수 · **Import answer sheet** · **Delete**)와 가져오기 창 `seed-import-modal.tsx`(서버가 찾은 역할 열을 `Select`로 고치고 **Import**, 뒤에 결과 수 · 못 맞춘 줄), 탭 `eval`(`eval-panel.tsx` — 묶음 고르기 · **Run** · 글자 겹침 칸(지난 실행 값) · AI 칸 상태 · 채택률). API `lib/api-seeds.ts`, 표시 규칙 `lib/seeds-model.ts`(열 보기 · 열 바꾸기 · 비율 글자만 — 머리 찾기 · 맞추기 · 점검 숫자는 서버 값). 정답표는 고르는 순간 읽어 두고(K3) 미리보기 · 가져오기에 같은 바이트를 보낸다(서버는 파일을 남기지 않는다). AI 칸은 `use-ai-jobs`의 `useAiKindSignature("rank_eval")`가 바뀌면 다시 읽는다(화면에 타이머 없음).
- 아이콘 사전(N06): 관리 탭 `icons`(`components/admin/icons-panel.tsx` · API `lib/api-icons.ts`) — 후보(템플릿 씨앗 · 묶음 이름, 두 언어 칸 + **Add to dictionary** · **Dismiss**)와 사전 표(이름은 `CommitInput`, **Delete**), 뺀 것(**Restore** — `POST /admin/icons/{md5}/restore`, 뺀 사람 · 때는 서버가 보낸 값이 있을 때만). 그림은 `GET /admin/icons/{md5}/image`(구성원이 아니어도 그림만). 쓰기는 여러 목록을 함께 바꾸므로 다시 읽는다.

## 9. 목록·값 고르기 공통 부품

- 읽기 위주 목록은 `components/ui/data-list.tsx` `DataList`(열 정의 하나로 표·밀도 높은 카드, 보기는 `ListViewToggle`·`lib/use-list-view.ts`가 목록마다 `sopa.listView.<key>`에 기억, 남은 폭을 채우는 열은 `grow`)를 쓴다.
- 값 하나 고르기는 `components/ui/select.tsx` `Select`(떠 있는 목록은 `Menu` listbox, 항목 testid `<testId>-option-<value>`, 스모크는 트리거→항목 클릭)를 쓴다 — 기본 `<select>`를 새로 쓰지 않는다.

## 10. 본문 폭

- 본문 폭 상한은 `tokens.css` `--page-max`(1280)·`--page-max-wide`(1600 — 목록 · 관리 · Documents · Export)·`--page-max-desk`(2560 — Assign, 그 아래에서는 옆 여백 없이 창을 채운다)이고 `AppShell`의 `.page-wrap`이 건다(`lib/page-width.ts` `getPageWidth`).

## 11. 화면 공통 부품

- 브라우저 기본 모양(체크박스·`title` 툴팁)을 쓰지 않는다 — `components/ui/checkbox.tsx` `Checkbox`·`tooltip.tsx` `Tooltip`(기본은 위, 세로 레일의 단추는 `side="left"` · `"right"`로 화면 안쪽 옆 — `floating.placeBeside`)·`info-tip.tsx` `InfoTip`(개념 설명은 본문 대신 (i) 툴팁).
- 글자 없이 아이콘만 있는 표시는 포인터를 올리거나 키보드 포커스가 가면 툴팁이 뜨게 한다 — 수가 많은 것은 `components/ui/delegated-tip.tsx` `useDelegatedTip`.
- 삭제류 아이콘 단추는 `morph-button.tsx` `MorphButton`, 빈 화면은 `empty-state.tsx` `EmptyState`, 알림은 `toast.tsx`(`showToast(text, tone, { action })`), 확인 창은 `confirm-modal.tsx`.
- 창은 `components/modal.tsx` `Modal`의 `size`로 폭을 고른다 — 확인 창은 `sm`(384), 양식은 `md`(448, 기본), 미리 보기는 `lg`(512), 표가 들어가는 창은 `xl`(768), 시트 미리보기는 `sheet`. 새 창에 임의 폭 클래스를 쓰지 않는다.
- 사람 고르기(`subject-picker.tsx`)는 `lib/directory-cache.ts`가 직원 전체(`/api/directory/all`)를 한 번 받아 `lib/people-order.ts`(이름 > 한글 이름 > 아이디, 부서명으로는 찾지 않음, 비었으면 내 부서 코드 체인 먼저)로 정렬하고 25명씩 이어 그린다.
- **Tree 줄** `components/ui/tree-row.tsx`(`TreeRow` · `TreeToggle` · `TreeChevron` · `TreeDot` · `TreeDocHead` · `TreeGap` · `TreePanelHead` · `TreeLinesSwitch`, 모양 `styles/tree-row.css`): As-is Tree 묶음과 To-be Tree 섹션이 같은 칸 순서 `[들여쓰기][펼침 16][번호][글 2줄][오른쪽][⋯ 18]`로 그린다(시안 `docs/design/2026-12-05-v2-ui-base.html` 층 2). 높이 · 들여쓰기 · 호버 바탕은 토큰 `--row`(28) · `--ind`(14) · `--row-hover`, 글 줄 수 2L/1L은 화면 설정 `treeLines`(`<html data-tree-lines>`, `sopa.treeLines`)라 줄은 상태를 들지 않는다. 펼침 칸은 아래 마디가 있으면 접기 쉐브론, 없으면 그 줄의 글을 펼치는 점(펼친 동안 열린 쉐브론). 줄 끝 ⋯(`.tree-menu`)는 호버 · 포커스 · 커서일 때만 보인다.
- 라벨은 짧은 명사형. 도메인 용어 Bundle·As-is·To-be·Step No.와 역할 Owner·Editor는 화면 언어와 상관없이 영어다. 배정 상태 칩 글도 영어다(D7).
- `components/ui/menu-lang-row.tsx`(메뉴 안 KO | EN 한 줄) · `view-switch.tsx` · `version-input.tsx` · `commit-input.tsx` · `help-panel.tsx`는 옛 화면에서 쓰던 공용 부품이다 — v2 화면이 다시 쓸 때 그 화면에 맞춰 다듬는다.

## 12. 사용 설명서(`/manual`)

- 글은 Markdown 한 벌 `frontend/public/manual/user-manual.md`(한국어)이고 화면은 나눠 보이기만 한다. v2 조각: `overview` · `bundles` · `documents` · `assign` · `export` · `admin`. 그림(`public/manual/img/`)은 정식 업데이트 때 넣는다 — 지금은 폴더가 없다.
- `##` 하나가 조각 하나이고 `##`·`###`마다 자리 이름 `{#id}`가 있어야 한다.
- `app/manual/page.tsx`(서버 컴포넌트, 정적)가 빌드 때 `lib/manual-files.ts`(node:fs — 브라우저 쪽 코드가 가져오지 않는다)로 글과 그림 크기를 읽어 `components/manual/`(`manual-view`·`manual-toc`·`manual-unit`·`read-state`)에 넘긴다.
- 규칙은 순수 모델에 둔다 — `lib/manual.ts`(조각 나누기·찾기·읽음 상태·도움말이 여는 조각 `getManualHref`: 단계 화면은 `MANUAL_STAGE_SECTION`, 목록은 `bundles`, 계정 · 관리는 `admin`)·`manual-keys.ts`(글쇠)·`manual-read.ts`(읽음 표시, 이 브라우저의 `sopa.manual.read`).
- 도움말 길은 상단 바 `top-bar-manual`과 사용자 메뉴 `user-menu-manual`(새 탭, 지금 화면을 설명하는 조각으로)이고, 로그인 전 주소의 `#자리`는 `providers.tsx`가 로그인 뒤까지 들고 간다.
- 뷰어가 그리지 않는 문법을 글에 쓰면 `manual-content.test.ts`가 잡는다(굵은 영어 라벨 ↔ en 문구, 권한 키 전부, 그림 빠짐과 남음, 도움말이 여는 조각, 바깥 주소와 IP 없음, 버전 줄).

## 13. 포커스 테두리

- 전역 `:focus-visible` 테두리는 `base.css`의 `@layer base` 안에 있어 `outline-none`이나 컴포넌트 레이어 규칙으로 끌 수 있다 — 끄는 곳은 자기 포커스 표시(테두리 색·`focus-within` 고리·바탕)를 반드시 그린다(레이어 밖으로 다시 빼면 끈 곳마다 테두리가 겹친다).

## 14. 상단 막대

- `components/top-bar.tsx`: 워드마크 · 버전(`top-bar-version`, `next.config.ts`가 `package.json` version을 `APP_VERSION`으로 인라인) · 묶음 안이면 묶음 제목(`top-bar-bundle-title`)과 출력 언어(`top-bar-output-lang`) · 설명서 단추 · dev 사용자 바꾸기 · 사용자 메뉴(`user-menu.tsx` — 계정 · 관리 · 레이아웃 하위 메뉴 · 설명서 · 로그아웃 · 마지막 로그인) · 언어(`lang-toggle.tsx`).
- AI 작업 표시 `components/ai-jobs-indicator.tsx`(`top-bar-ai` — 도는 요청 수 · 보지 않은 실패 배지, 하루 안에 작업이 없으면 숨는다) → 목록 `ai-jobs-popover.tsx`(공용 `Menu` — Bundle마다(`ai-jobs-bundle-<id>`, 여러 Bundle에 걸친 추천 점검 한 번은 따로 "Bundle n개" 머리 `ai-jobs-bundles-<request_id>` — `ai-jobs-model.groupRequestsByBundle`) 요청 줄 `ai-jobs-request-<request_id>`: 종류 `ai.kind.<kind>`(Section ranking · Recommendation check) · 진행 n/N · 묶음 수 · 상태 · 실패 이유, 누르면 그 Bundle의 Assign — 추천 점검은 `/admin?tab=eval`(`ai-jobs-model.getRequestHref`)). 취소 · 다시 시도 단추는 없다(실패한 묶음은 서버가 몇 분 뒤 다시 쌓는다). 열면 실패를 본 것으로 둔다(이번 창에서만).

## 15. 옛 v1에서 옮길 것 (태그 `v1-final`)

옛 화면과 모델은 옛 API 타입(`lib/api-sop.ts`)에 묶여 있어 남기지 않았다. 아래는 쓰는 모듈이 `git show v1-final:frontend/src/<경로>`에서 가져와 새 응답 꼴에 맞춘다(제품 명세 §4.2 "옮겨 다듬음").

| 옛 자리 | 가져올 것 | 쓰는 곳 |
|---|---|---|
| `components/outputs/sheet-view.tsx` · `lib/sheet-view-model.ts` · `lib/sheet-pan.ts` | 시트 미리보기 — **옮김**(열 비율 · 띠만 `lib/export-model.ts`로, 끌어 옮기기 · 목차 접기 · 확정 전 점선은 v2에 없어 두지 않았다. 표는 틀 안에서 굴리고 `styles/sheet.css`를 그 꼴로 다시 썼다) | 결과 Excel |
| `components/assign/original-view.tsx` · `original-render.ts` · `lib/original-*-model.ts` · `lib/use-original-*.ts` | 원본 보기(docx-preview, 그림자 뿌리) — **옮김**(3절 "원본 보기". `components/original/`로, 자리 조회 · 쪽 머리로 물러나기 · PDF 안내 · Space 시트 탭은 v2에 없어 두지 않았다) | 배정 화면 · Documents |
| `components/ai-jobs-*.tsx` · `lib/ai-jobs-*.ts` | 상단 바 AI 작업 표시 — **옮김**(14절 · 4절 `use-ai-jobs`, 알림 토스트 · 취소 · 다시 시도는 옮기지 않았다) | AI 보조 순위 |

- `styles/components.css`에는 옛 용지 · Assign 부품의 규칙이 남아 있다(화면을 옮길 때 다시 쓰는 것과 지울 것을 가린다). 연습 화면 · 참조 지도 · 템플릿 보기의 규칙은 걷었다.
