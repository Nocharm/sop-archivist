# Progress

프로젝트 진행 현황 로그. 커밋 직전 갱신한다 (`rules/common/git.md` 규칙). v1.6.50(2026-11-27 정식 업데이트)까지의 항목은 [`docs/history/PROGRESS-archive.md`](docs/history/PROGRESS-archive.md)에 있다 — 이 파일이 크기 상한을 넘으면 최근 릴리스까지의 항목을 거기로 옮긴다(`docs/deploy/release.md` "문서 정리").


## 2026-11-30 — 편집 lint hook을 이 저장소 파일로 한정

- `.claude/hooks/lint-edited.sh`가 편집한 파일 쪽 git 루트의 eslint·ruff를 돌려, 다른 클론 파일을 고치면 그 클론의 실행 파일이 돌았다(자동 보안 검토 MEDIUM, bpm b2ee9659와 같은 수정) — 파일의 git common dir가 `$CLAUDE_PROJECT_DIR`의 것과 같을 때만 lint, 워크트리는 그대로 됨.

## 2026-11-30 — frontend 세션에 AGENTS.md 싣기

- `frontend/AGENTS.md`(Next.js 16 바뀐 점 경고 · 저장소 함정 다섯)는 `next dev`가 만든 파일인데 Claude Code가 읽지 않아 쓰이지 않았다 — `frontend/CLAUDE.md` 끝에 `@AGENTS.md`를 불러 frontend 세션마다 실림.

## 2026-12-01 — v1.6.50 피드백 19가지 설계 · 계획

- T/F 피드백 작업 묶음(F1~F19)을 dev 코드와 대조해(검토 에이전트 셋) 틀린 사실 셋 · 이미 있는 기능 둘 · 과소 추정 다섯을 바로잡고, 사용자 결정 D1~D12(6단계 끝마다 멈추는 지휘, F17 상위 전부 없앰, New 숨김은 HIDDEN 하나로, F6 제외 문구는 관리자 목록 등)를 설계에 넣었다.
- 구현 계획은 단계를 건너 쓰는 이름(C1~C7)을 먼저 박고 22브랜치로 나눴다. 지휘는 저장소 밖 `~/Documents/sop-orchestration/v1650-orchestrate.md`로 다음 세션에서.
- 에이전트 모델: 크기 대(사본 여럿 · 여러 층을 맞추는 6브랜치)는 fable, 중은 opus, 소는 sonnet — 사용자가 "최대 Fable까지" 허락.

## 2026-12-01 — F16 단추 이름 (v1.6.50 피드백 1-C)

- 고름 막대 단추는 그 자리에 메뉴 항목이 없으면(이웃 없음 등) `action: null`이라 id(`merge_next`)로 떨어졌다. `PICK_TOOL_LABEL_KEYS`(PickToolId → 있는 문구 키)를 두고 시험이 모든 id의 en · ko를 본다.

## 2026-12-01 — F14 짝 풀기 주황 · 짝 안내 유지 (v1.6.50 피드백 1-B)

- 짝 풀기를 `--warn-*` 토큰의 `caution` 톤으로(꺼진 항목은 `aria-disabled`로 빼 흐린 회색 그대로). `isPairHintShown`이 괄호선 여부를 보지 않아 안내 줄이 늘 둘째 줄에 남는다.
- 스모크 'a far pair on screen…'은 같은 check 넷으로 '안내 줄 0 → 1', 둘째 절반은 안내 줄이 이미 떠 있어 `data-dir=down` · 괄호선 떨어짐을 기다리게 고쳤다(경합).

## 2026-12-01 — F13 J/K 큰 표 (v1.6.50 피드백 1-A)

- 원인은 `revealElement` · `revealFarElement` · `revealNewUnit`의 `scrollIntoView` 가운데/가까이 맞춤이었다. `pickRevealBlock`(칸보다 크면 start)을 기존 rAF 안에서 쓰고, `scrollToUnit`은 `findUnitElementId`로 표 조각(`-piece-`)도 찾는다. 양 단 New 경로는 검토에서 찾아 같이 고쳤다.

## 2026-12-01 — F15 업로드 종류 추측 (v1.6.50 피드백 1-D)

- `guessDocType`은 화면 순수 함수, 경계는 `\b` 대신 영숫자가 아닌 것(밑줄 포함)이라 `SYNTHETIC_WI-…`는 WI, `Wiring`은 SOP. 이미 고른 줄은 덮지 않는다. 'SOP-WI-연계'처럼 SOP 이름 속 WI도 WI로 잡히는 것은 명세 문자 그대로라 두었다.

## 2026-12-01 — F19 원본 보기 문단 번호 (v1.6.50 피드백 1-E)

- docx-preview는 numId마다 카운터를 따로 세서 같은 abstractNum의 num이 갈리면 번호가 어긋났다. 그리기 전에 zip의 document · styles · 머리말 · 꼬리말 · 각주 · 미주의 numId를 대표 하나로 바꿔 쓴다(`original-numbering-model.ts`). lvlOverride가 있는 num · numStyleLink로 이어진 abstractNum은 묶지 않는다. 실사례(회사 PC) 확인이 남음.

## 2026-12-01 — F1 짝째 잇기 (v1.6.50 피드백 2-A)

- 잇기가 짝 한쪽을 `release_unit_ids`로 풀던 것을 공용 계약 C1(`planPairLink` · 서버 `plan_pair_link` · `count_change_sources`)로 바꿨다. 같은 짝은 출처 하나로 세되 짝 안 같은 언어는 따로(`lang_of`, 문단 짝 KO2+EN2), 변경 종류 판정과 AI 사본(`decide_ai_change_type` · `_get_group_shape`)이 같은 함수를 쓴다. 사본 대조 `rule-cases.json` `pair_link` · `pair_plan` · `unit_change_type`.
- 검토 막음(결과물 A · Excel에서 짝의 다른 언어 줄이 '그대로')은 읽을 때만 기존 값 `translated`로(저장 행 불변). 일괄 수락은 짝 상대 문장이 이미 차 있으면 사람 몫으로. 연습 서버에는 규칙 사본을 두지 않는다(D5).

## 2026-12-01 — F2 짝 맺기 · 풀기 · 제안 (v1.6.50 피드백 2-C)

- `create_pair`에 `follow`(ko · en · both)와 `reason`, 409 `pair_fates_differ`에 `follow_options`, 새 경로 `POST …/pairs/batch`. '둘 다'는 짝의 모든 구성원을 이음이 닿은 새 문서마다 한 번씩 잇고(놓을 자리 C1), 저장 뒤 짝이 풀려 있으면 409로 전체를 물린다. 따를 쪽이 보류면 보류 그대로. R3는 사람 경로 `delete_pair`에만(`dissolve_pair` 그대로).
- 명세 R2가 배정된 줄끼리의 짝 맺기를 전제해 화면 막음(`isDecided`)을 풀었다 — 스모크의 거절 둘이 제안 둘로(같은 4 check). 짝 제안은 화면 계산(1:1만).

## 2026-12-02 — F3 여러 줄 잇기 · ⇧G 범위 (v1.6.50 피드백 2-B · 2-D, 모음 feat/multi-link)

- 새 저장 경로 없이 `groups/save` 한 요청에 여러 줄 · 여러 대상(C3 `planMultiLink` · `buildMultiLinkSave`, 명령 `link_many`). 짝은 C1. 상한은 단위 500 · 대상 2000 · 문장당 출처 200을 화면에서 먼저 막는다. Shift 범위는 박스 차례로 자르고(한/영 따로 문서), Pair view · 여백 자르기의 Shift는 그대로. 끌기 엔진에 키 상태(`DragKeys`), ⌘로도 끌기 시작을 막는다.
- ⇧G는 하나 켜고 끄기 → 범위 고르기(J/K로 늘리고 줄임, 범위 중 목차 · 표지 · 이력 블록은 건너뜀). 새 스모크 단계 둘('assign: multi-link - …' · 'assign: Shift+G range pick - …').

## 2026-12-02 — G2 스모크 고침 (v1.6.50 피드백 2단계 큰 게이트)

- FULL · `assign:` 차례에서 ⇧G 두 단계가 실패하고 그 여파로 Enter 단계도 실패했다(단독은 통과). 옛 ⇧G 단계는 떨어진 두 줄을 ⇧G ⇧G · J · ⇧G ⇧G(앞 고름에 더함)로 고르게 고치고 개수는 정확히 보게 강화, 새 범위 단계는 앞 단계 자료 대신 단계 안 합성 묶음을 쓴다. 스모크만 고쳐 번호는 그대로.

## 2026-12-02 — 흐린 고름 막대 단추의 까닭 (2단계 확인표 보완 G2+c)

- 다른 언어 이웃이면 합치기 대신 짝 항목이 생겨 '그쪽에는 문장이 없습니다'로 떨어지던 것을 사유 → 문구 표(`PICK_REASON_KEYS`, 위/아래 · pair도)로. 짝 안내는 짝 항목이 켜져 있을 때만, 꺼졌으면 그 항목의 사유. 흐린 단추를 눌러도 같은 까닭 알림. 표에 빠진 사유는 소스 스캔 시험이 잡는다.

## 2026-12-02 — 짝 풀기 주황 · 끊기 빨강 (2단계 확인표 보완 G2+b)

- 문단 안 짝 풀기(`SplitUnitActions`)가 `data-tone="pair"`(AI 보라)라 F14에서 빠졌다 → `caution`. 끊기 · 배정 취소는 새 `.btn.danger-soft`(꺼진 · 저장 중 단추는 제외), 우클릭의 되살리기(Undo delete)는 중립.

## 2026-12-02 — 원본 보기 번호를 서버 값으로 (2단계 확인표 보완 G2+d)

- 실제 문서에서 목차 아래에서 1이 시작돼 '1 Purpose'가 2로 보였다. 사용자 결정: 규칙을 더하지 않고 번호의 출처를 Assign 번호 칸 하나로 — `sopa-ov-autonum`으로 그리개 번호를 끄고 Unit의 첫 표지 문단에 `data-ov-num`(`::before attr()`). 한 Unit 안 둘째 이후 번호 문단 · 짝 없는 번호 문단은 숨김(사용자 확인). 번호 칸이 바뀌면 다시 그리지 않고 번호만 다시 건다(서명 ref).

## 2026-12-02 — New 쪽 여러 줄 고르기 · ⇧G (2단계 확인표 보완 G2+a)

- New의 Shift+클릭(하나 넣고 빼기) → 범위, Ctrl은 더하기 · 빼기 그대로, New 고름을 잇기 대상 여럿으로 하나로 합침, Old · New 여럿 고름은 함께 남기되 한 단에서는 남은 Old 고름에 잇지 않음. New 고름은 문서에 묶고(`NewPicks.docId`) 이동 · 잇기 뒤 푼다. 이을 수 없는 New는 범위에서만 건너뛰고(판정은 그때그때 — F8 · F4/F5 뒤 저절로 빠짐) Ctrl로 집은 것은 건너뛰지 않음(사용자 결정).

## 2026-12-02 — 표 · 그림 이름을 문서 캡션 번호로 (3-A F10)

- 표 번호가 나온 차례(`table_index+1`)라 실제 문서 번호와 달랐다. 서버 `table_labels.py`(C5)가 캡션 번호 · 짝 표 · 겹침 차례를 세어 뷰 · 결과물 일곱 곳에 싣고 화면은 받기만 한다. 검토 뒤: 번호 없는 이름은 앱 라벨이라 표 칸 언어가 아닌 결과물 언어 · i18n으로(`unnumbered_index`를 더함, C5 이름 그대로), 그림도 캡션 이름, 짝 표 고른 뒤 문서 보기 다시 읽기.

## 2026-12-02 — New 구역 숨기기 (3-B F9)

- 손 숨김은 잡음 표시로 하지 않고(편집 뒤 새 문장을 떼어 지우므로) 표시 한 행 `0042` + 읽을 때 거르기(`load_hidden_target_ids`, C4). D10대로 숨긴 곳에만 이어진 Old 줄은 사본 넷(진행 SQL · 표지 상태 · 스냅숏 · 화면)이 같은 '다시 할 일'. 검토 뒤: Order 저장 422(숨긴 문장을 순서 집합에서 빼고 앞 보이는 줄 뒤에 끼움), single_language 사본, 숨긴 문장의 번역, AI 제안은 밀지 않고 읽을 때 거름(풀면 돌아옴), History 문구. 문서 절은 3-A와 겹쳐 backend.md 12.21.

## 2026-12-02 — 상위 SOP 없앰 첫째 (5-C F17)

- D8 답을 기다리는 동안 4단계와 파일이 겹치지 않는 5-C를 앞당김. 상위 고르는 UI를 지우며 그 UI에 기댄 스모크 check는 D2 승인 범위로 지우거나(4) 상위 없음 기대로 바꿈. 상위가 있는 SOP의 지우기 막음 check는 옛 자료에서 아직 닿아 API로 상위를 저장해 되살림. 목록 끌기 · 알약 · 'No parent SOP' 묶음과 `tobe.colParent` 키는 5-D.

## 2026-12-02 — 상위 SOP 없앰 둘째 (5-D F17)

- 상위 끌기 · 묶음 · 알약과 `parent-drop-model.ts`를 지우고 effect 기준선 6→5(줄이기). 스모크는 D2 승인대로 상위 끌기 단계 둘(32 · 6)과 묶음 · 알약 check을 지우되, 끌기 단계에 있던 상위와 무관한 check(눌렀다 떼면 펼침 · Undo에 Enter · 다른 화면에서 Undo)은 Restore Undo 흐름으로 옮겨 남김.

## 2026-12-02 — 표 칸 추천 후보 (4-A F5)

- New 칸만 후보에 넣고(Old 칸은 F4 몫) 자리 이름은 서버가 부품(표 이름 · 행 머리 · 행 번호)을 주고 화면이 제 언어로 짓는다. AI 계획은 표를 먼저 짝짓고 남은 Old 문장을 짝 없는 표의 칸과만 견줘 겹침을 막았다. 검토 뒤 `/written-sentences` 칸에 `place`를 실어 고른 칸 · 함께 확정 표 · AI 칸 카드도 이름이 붙는다. 비슷 하한 0.5 · 0.2는 합성 자료 값 — 실제 자료로 다시 정할 일.

## 2026-12-02 — 여러 줄 띠 · 이은 문서 목록 자리 (4-F D8)

- D8 답(band=box)대로 띠를 Paper의 새 `band` 자리(박스 단추 줄 자리)에 넣어 박스와 함께 움직이게 했고, 박스가 안 그려지면 칸 머리로 돌아간다. F2 목록은 사용자 장면 F′ ① — 배지는 그대로 바로 가고 옆 `n ⌄`만 목록을 연다. 검토 뒤 클릭 · Ctrl+B · Ctrl+A로 고른 경우 띠가 고르지 않은 박스에 걸리던 것을 `pickBandBox`로 고쳤다.

## 2026-12-03 — Space 미리보기 속도 (5-B F12)

- 설계는 '이미 한 문서만 짓는다'였으나 실제로는 묶음 전체 A를 지은 뒤 걸렀다 — 다른 문서는 Row 번호만 세게 고침(한 벌 지어 거른 것과 같다는 시험). 극단 시드(묶음 10 · 문서 53, 452줄) 서버 응답 전 ~250ms → 뒤 ~210ms(curl 8회 중앙값), 뒤 내역 load ~147 · build ~53 · serialize ~6ms — 남은 병목은 묶음 스냅숏 읽기. 화면 쪽은 열쇠별 캐시 · 미리 받기로 미리 받은 자리는 바로 뜸(그리기 시간은 재지 않음).
- 검토 막음 1: 편집 뒤 다시 읽기는 `unitsKey`를 올리지 않아 낡은 캐시가 맞았다 → `flushReload`마다 오르는 `reloadSeq`를 열쇠에. 닫힌 동안 미리 받기는 서버 부하(단일 워커, 저장마다 ~205ms) 때문에 Space를 한 번 연 뒤에만(지휘 세션 가정 — 아침 확인).

## 2026-12-03 — 같은 글 정규화 · 1:다 · 모아 확정 (4-B F6)

- C2(`identity_text.py` · FE 사본 · rule-cases 48)와 제외 문구 표 `0043` · 관리 판. 판은 D8 ③ 인스펙터 자리, 칸 미리보기 부품 `place-preview`는 추천 카드에도. 1:다가 New 문서 둘에 걸치면 서버가 Remark 없이 거절하므로 판에서 잠그고 카드로 잇게 했다. 연습 서버는 같은 글 후보 빈 답 그대로(연습 과제가 '비슷' 기준).
- 검토 막음 1: 정규화 열쇠만으로 묶어 안 바뀐 문서의 되풀이(`6.1.3 X` · `6.2.3 X`)가 다:다로 사라지고 `T-101` · `T-102`가 틀린 1:다 → 글자 그대로 같은 짝을 먼저 맺고, 앞머리만 다른 묶음은 `loose`(기본 체크 끔). 판 확정은 줄의 모든 단위가 미배정일 때만, 문서 수는 짝 New까지 세어 잠금.
