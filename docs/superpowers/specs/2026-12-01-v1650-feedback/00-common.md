# 00 공통 — v1.6.50 피드백 기능 19가지 (main v1.6.50 기준)

## 0. 메타
- 대상 독자: Claude Code 작업 세션. **이 파일 + 맡은 기능 파일 하나**로 완결된다(대화 기록 불필요). 기능 파일은 §3 표의 링크. 그림은 `visual.html`(참고용 — 기준은 글).
- 기준 코드: `main` v1.6.50, 커밋 `08e9d80c`(2026-11-27). `file:line`은 이 커밋 기준이다. 줄이 밀렸으면 함께 적은 **심볼 이름**으로 다시 찾는다.
- 경로 약어: `FE/` = `frontend/src/`, `BE/` = `backend/app/`, `UAP` = `FE/app/bundles/[id]/assign/use-assign-page.tsx`, `PG` = `FE/app/bundles/[id]/assign/page.tsx`, `MAN` = `frontend/public/manual/user-manual.md`.
- ID 체계: `F<n>-R<k>` 요구, `F<n>-AC<k>` 수용 기준, `F<n>-T<k>` 시험.
- 출처 표시: **[U]** = 사용자가 고른 결정(바꾸지 않는다), **[D]** = 명세 작성자 판단(사용자가 06 검토에서 승인했지만 세부는 작성자가 채움 — 바꿔야 할 근거가 있으면 사용자에게 먼저 묻는다), **[B]** = 빌더 재량.
- 우선순위: 요구(R) > 수용 기준(AC) > 문구 예시. 충돌하면 앞의 것을 따른다. 문구의 en · ko는 뜻을 고정한 예시이고 최종 꼴은 기존 i18n 꼴에 맞춘다 [B]. testid는 `surface-role` 규칙대로 [B].
- 승인 상태: 06 검토(2026-12-01)에서 F1~F18 **모두 승인**(F3 글쇠 · F17은 고친 뒤 다시 승인). **F19**(원본 보기 문단 번호 버그)는 승인 뒤 사용자 요청으로 조사해 더했다.
- 예시 문장 · 파일 이름은 모두 합성이다. 시험 자료 파일 이름은 `SYNTHETIC_`로 시작한다. 실제 SOP 원문 · 실서버 IP · 사내 호스트명 · 시크릿은 어디에도 넣지 않는다.

## 1. 목적과 범위

**왜**: SOP Restructuring T/F가 v1.6.50을 실제 SOP로 써 보며 낸 피드백(Question & Request #1~30, 12-01 사용 중 추가 피드백 넷, Troubleshooting 슬라이드, 12-01 회의). 가장 큰 불편 셋:
1. 짝 · 여러 줄 · 표를 한 번에 이을 수 없어 같은 일을 여러 번 한다(#9 · #19 · #21 · #28 · #29 · #14 · #26).
2. 추천이 없거나 엉뚱하다(#20) — 가장 큰 원인은 **To-be 표 칸 문장이 추천 후보에 아예 없다**는 것.
3. 결과물 Excel이 첨부 양식과 다르고, 사람이 문서에서 확인할 수 없는 값이 섞여 있다(#11 · #18 · #22~#26).

**목표**: §3의 브랜치를 dev에 올린다. **차례 · 일정은 사용자가 나중에 정한다** — §3에는 의존만 적었다.
**비목표**: 회신 문서 작성(#20 · #27 · #29 · 슬라이드 4 답), T/F 메일 발송, To-be 자동 생성(보류), 추출기의 쪼개기 규칙 변경, 운영 DB 기존 행 변경, AI가 판단을 직접 쓰기.
**실패 조건(하나라도 생기면 실패)**: 운영 자료 삭제 · 변경 / AI · 규칙이 사람 확인 없이 판단을 씀 / 스모크 기대값을 낮춰 통과 / 같은 글쇠가 상황마다 다른 일을 해 예측 불가 / 짝이 잇기 때문에 풀림.

## 2. 전역 제약 (모든 브랜치에 적용)

- **G1 브랜치 단위**: 브랜치 1개 = §3 표의 한 줄. dev에 합치고 다음 브랜치는 새 dev에서 딴다. 브랜치 끝에 diff 전체를 한 번 검토한다.
- **G2 버전 · 기록**: 운영 v1.6.50 뒤 첫 dev 푸시는 MINOR(`1.7.0`), 그다음은 PATCH. `CHANGELOG.md` `## Unreleased (dev)`에 `vX.Y.Z — 날짜` 한 줄, `PROGRESS.md` 1~3줄. 커밋 메시지 `type(scope): English — 한국어`.
- **G3 설명서**: 화면 · 동작 · 라벨이 바뀌면 같은 커밋에서 `MAN`의 해당 글을 고친다(그림은 정식 업데이트 때). `manual-content.test.ts`가 굵은 영어 라벨을 en 문구와 대조한다.
- **G4 i18n · testid**: 새 문구는 en · ko 한 쌍(`i18n-messages.test.ts`). 새 `raise_rule` 코드는 `rule.<code>` 문구도. 인터랙티브 요소에 `data-testid`.
- **G5 effect 기준선**: 새 `useEffect` · 타이머는 `effect-baseline.json`이 막는다. 늘리려면 사용자 승인 — 기존 훅(`FE/lib/use-*.ts`)을 넓히는 길을 먼저.
- **G6 스모크**: 기대값을 낮추거나 단계를 빼지 않는다. 평소엔 고친 화면만(`QUIET=1 ONLY="assign" node scripts/pw-smoke-sop.mjs`).
- **G7 Alembic**: 다음 번호는 `0042`. 이 명세에서 스키마가 바뀌는 것은 **F9 하나**이고 더하기만 한다(새 칸 또는 새 표). 기존 행을 지우거나 바꾸는 리비전 금지. 처분(`DISPOSITIONS`, `BE/sop/constants.py:15`)에 새 값을 넣지 않는다(F8의 '제외(제목)'은 읽을 때 계산).
- **G8 AI 층 불변식**(`backend/CLAUDE.md`): AI는 제안 기록에만 쓴다, 점수는 응답 · 로그에 남기지 않는다, 페이로드 규칙 그대로. `test_invariants.py` 통과.
- **G9 사람이 확정**: 규칙 · AI가 찾은 것(F2 짝 제안, F6 같은 글, F18 하위 짝)은 제안으로만 보이고, 사람이 누른 것만 저장한다. AI가 꺼져도 손 경로는 모두 된다.
- **G10 짝 규칙 한 곳**: F1의 '짝은 함께 간다'를 F3 · F4 · F6 · F18 · 끌어 놓기가 **같은 함수**로 쓴다. 기능마다 짝을 따로 다루지 않는다. <!-- OCR 확인 필요: 문장 순서 -->
- **G11 클릭 = 끌기**: 끌어 놓기는 클릭과 같은 `buildPickBar`(`FE/lib/pick-bar-model.ts`)를 탄다. 각 절의 '끌기' 요구는 다른 점만 적었다. 끌기 엔진은 `FE/lib/box-drag.ts` · `use-box-drag.ts`를 쓰고 새로 짜지 않는다.
- **G12 되돌리기**: 여러 줄을 한 번에 저장한 것(F3 · F6 · F18 · F2 R2)은 `Ctrl+Z` 한 번에 모두 되돌린다. 쓰기는 모두 `use-command-queue.ts` `enqueue` 한 줄로.
- **G13 연습 화면**: 새 쓰기 · 읽기 경로는 `FE/lib/practice/practice-server.ts` `ROUTES` · `practice-state.ts`에도 넣는다(없으면 연습에서 Not available).
- **G14 글쇠**: `FE/lib/assign-keymap.ts` `ASSIGN_KEYS` 한 표에만 더한다(키 처리 · 도움말 · 설명서 대조가 이 표를 읽는다).
- **G15 하위 에이전트**: 서버 · 브라우저를 띄우지 않는다(단위 시험 · lint · tsc까지). model을 적는다(기계적 일 `sonnet`, 여러 파일의 뜻을 맞추는 일 `opus`).
- **G16 커밋 전 필수**: `npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run`, backend `pytest tests/ -q -n auto` · `ruff check app/ tests/`, `npm run build` 경고 0. 기능 맵 `docs/qa/feature-map.md`의 그 화면 줄도 같은 커밋에서.

## 3. 브랜치 계획

차례는 사용자가 정한다. 아래 '의존'만 지킨다.

| 항목 | 브랜치 | 요구 | 의존 | 크기 | 스키마 | 상태 |
|---|---|---|---|---|---|---|
| [F1 짝째 잇기](F01-link-pair-together.md) | `fix/link-pair-together` | F1-R1~R6 | — | 중 | 없음 | 승인 |
| [F2 짝 맺기 · 풀기 · 제안](F02-pair-rules.md) | `feat/pair-rules` | F2-R1~R6 | F1 | 중 | 없음 | 승인 |
| [F3 여러 줄 잇기](F03-multi-link.md) | 모음 `feat/multi-link` + `-1-save`(저장 · 마우스) · `-2-keys`(⇧G 범위) | F3-R1~R10 | F1 | 대 | 없음 | 승인 |
| [F4 표째 잇기](F04-link-whole-table.md) | `feat/link-whole-table` | F4-R1~R8 | F1 | 중 | 없음 | 승인 |
| [F5 표 칸 추천 후보](F05-candidates-table-cells.md) | `fix/candidates-table-cells` | F5-R1~R5 | — | 소~중 | 없음 | 승인 |
| [F6 같은 글 · 1:다 · 모아 확정](F06-identical-normalize.md) | `feat/identical-normalize` | F6-R1~R7 | F3-1, F5 | 중 | 없음 | 승인 |
| [F7 찾기](F07-assign-find.md) | `feat/assign-find` | F7-R1~R8 | F6(정규화 함수) | 중 | 없음 | 승인 |
| [F8 제목 · 제외(제목)](F08-new-headings.md) | `feat/new-headings` | F8-R1~R6 | — | 중 | 없음 | 승인 |
| [F9 To-be 구역 숨기기](F09-tobe-hide-sections.md) | `feat/tobe-hide-sections` | F9-R1~R6 | — | 중 | **더하기 0042** | 승인 |
| [F10 표 · 그림 이름](F10-caption-names.md) | `fix/caption-names` | F10-R1~R6 | — | 중 | 없음 | 승인 |
| [F11 Excel 첨부 양식](F11-excel-attachment.md) | `feat/excel-attachment` | F11-R1~R11 | F10 · T/F 양식 확정 | 대 | 없음 | 승인(양식 확정 뒤) |
| [F12 Space 속도](F12-space-preview.md) | `perf/space-preview` | F12-R1~R5 | — | 중 | 없음 | 승인 |
| [F13 J/K 큰 표](F13-jk-tall-box.md) | `fix/assign-jk-tall-box` | F13-R1~R4 | — | 소 | 없음 | 승인 |
| [F14 짝 풀기 단추](F14-unpair-tone.md) | `fix/unpair-tone` | F14-R1~R2 | — | 소 | 없음 | 승인 |
| [F15 업로드 종류](F15-upload-type-guess.md) | `feat/upload-type-guess` | F15-R1~R3 | — | 소 | 없음 | 승인 |
| [F16 단추 이름](F16-tool-labels.md) | `fix/assign-tool-labels` | F16-R1~R2 | — | 소 | 없음 | 승인 |
| [F17 상위 SOP 없앰](F17-drop-parent-sop.md) | `feat/drop-parent-sop` | F17-R1~R6 | F15(같은 창 부품) | 소~중 | 없음 | 승인 |
| [F18 하위 따라 잇기](F18-follow-children-link.md) | `feat/follow-children-link` | F18-R1~R9 | F3-1, F6 | 중~대 | 없음 | 승인 |
| [F19 원본 보기 문단 번호](F19-original-list-numbering.md) | `fix/original-list-numbering` | F19-R1~R6 | — | 소 | 없음 | 사용자 요청 |

- F3는 모음 브랜치다. `-1-save`(여러 잇기 저장 · 마우스 고르기 · 띠 · 끌기)가 F6 · F18의 저장을 받치므로 먼저 갈 수 있고, `-2-keys`(⇧G 범위 글쇠)는 그 뒤에 붙인다. 모음을 dev에 합칠 때는 다시 검토하지 않고 시험과 고친 화면 스모크만.
- F11은 T/F 양식 확정(메일) 뒤에 F11-R2 · R3 · R5 · R8의 꼴을 고정한다. 확정 전에는 손대지 않는다.

---

---

## 5. 끌어 놓기 규칙 모음 (05 검토, 각 절에 흩어진 것을 한곳에)

| # | 상황 | 규칙 | 절 |
|---|---|---|---|
| D1 | 짝 카드를 끌어 놓음 | 클릭과 같이 짝째(F1) | F1 |
| D2 | 고른 줄 안을 눌러 끎 | 고른 줄 모두, New 하나 → 모두 여기 / 밖을 누르면 그 줄 하나, 고름은 남음 | F3-R7 |
| D3 | 이미 이은 줄을 다른 New에 놓음 | 그냥 = 바꾸기, 끄는 도중 Ctrl = 더하기 | F3-R8 |
| D4 | Old 표를 New 표에 놓음 | 머리 줄 = 표째, 칸 = 그 칸 | F4-R8 |
| D5 | 새 자리 | 새로 올린 New 제목 = 놓임, 옛 제목 = 알림(F8-R6) · 찾기 결과 = 놓임, 접힌 줄 = 안 놓임(F7-R6) · 숨긴 구역 = 안 그려짐(F9) · Pair view 짝 맺기 이음이 다르면 R2 창(F2-R6) · 놓으면 바로 확정은 그대로 | — |
| D6 | 하지 않음 | New → Old 반대 끌기, 끌어서 여러 줄 고르기(고무줄) | — |

## 6. 이 명세 밖 (기록만)

- 회신(#20 · #27 · #29 · 슬라이드 4)과 T/F 메일은 사용자가 나중에 한다.
- Sheet2 'Split 게이트'는 무시, 'AI 속도 체감'은 지금 방향(사용자 05 메모).
- 유사도 하한은 합성 자료 값 — 실제 자료로 다시 정할 일.
