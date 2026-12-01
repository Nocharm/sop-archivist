# v1.6.50 피드백 19가지 — 설계 (명세 검토 보정 · 결정 · 지휘 규칙)

> 2026-12-01. 입력 명세는 같은 폴더의 [`2026-12-01-v1650-feedback/`](2026-12-01-v1650-feedback/)(`00-common.md` + `F01`~`F19`, 사용자가 다른 세션에서 만든 작업 묶음을 옮긴 것 — F19의 실사례 경로 줄과 F11의 실제 SOP 번호는 뺐다). 화면 사진(명세의 `visual.html` 대신)은 저장소 밖 `~/Documents/sop-orchestration/v1650-handoff/visual-screens/`(`INDEX.md`로 기능별 사진).
> **우선순위: 이 문서 > `Fxx` > `00-common`.** 이 문서는 명세를 dev `8ddd6817` 코드와 하나씩 대조해(읽기 전용 에이전트 셋 + 지휘 세션) 틀린 사실을 바로잡고, 2026-12-01 사용자 답을 넣고, 단계 · 게이트를 정한다. 여기 없는 것은 명세 그대로다.

## 1. 왜 · 목표 · 실패 조건

- **왜**: T/F가 v1.6.50을 실제 SOP로 쓰며 낸 불편 셋 — ① 짝 · 여러 줄 · 표를 한 번에 잇지 못해 같은 일을 되풀이, ② 추천이 없거나 엉뚱함(가장 큰 원인: New 표 칸 문장이 후보에 없음), ③ 결과물 Excel이 첨부 양식과 다르고 사람이 문서에서 확인할 수 없는 값이 섞임(`00-common` §1).
- **목표**: §5의 6단계를 dev에 올린다(개발 :4444). 운영(main)은 사용자가 `/release`로 따로.
- **비목표**: `00-common` §1 그대로(회신 문서 · T/F 메일 · To-be 자동 생성 · 추출기 쪼개기 규칙 변경 · 운영 행 변경 · AI가 판단을 씀).
- **실패 조건**: `00-common` §1 그대로 + **단계 사이 사용자 확인 없이 다음 단계를 시작함**.

## 2. 사용자 결정 (2026-12-01, 이 세션)

| # | 물음 | 답 |
|---|---|---|
| D1 | 큰 게이트 | **6단계 끝마다 멈춤**(§5). 단계 안 브랜치는 시험 · 검토 · dev 푸시까지 이어서 |
| D2 | F17 범위 | **상위를 고르는 곳 모두 없앰** — 업로드 창 · 문서 목록 · 문서 정보 + Assign 새 문서 만들기(`destination-tree`) · AI/Excel 목록 읽기(`list-reader`) · 'WI로 바꾸기'(`tobe-section`) · 제안 모델의 `kind:"parent"` 문제 · 'No parent SOP' 묶음과 알약. **상위 끌기를 보는 스모크 단계를 기능과 함께 지우는 것 승인**(커밋 메시지에 사유). 브랜치 둘 |
| D3 | F17 목록 모양 | **WI를 (참조로 찾은) 상위 SOP 아래 들여 보이는 모양은 남김, 읽기 전용**(고르는 칸 · 끌기만 없앰) |
| D4 | F9 New 숨김 | **New 문서에서는 자동(잡음 표시)과 손 숨김을 같은 `HIDDEN · 제목 · n문장` 접힌 줄 하나로**, 둘 다 '숨김 풀기'. 자동은 이미 있는 잡음 표시 · 복원(`clear_noise`, 풀면 `sync_new_doc_targets`가 문장을 만든다)을 그대로 쓰고 이름 · 모양만 바꾼다. 손 숨김은 새 표(Alembic `0042`, 더하기만)에 적어 이음을 지우지 않는다. **Old 문서는 지금처럼 DELETED**. 까닭(사용자): New는 원본 수정이 아니라 '삭제'가 헷갈리고, 어차피 최종 문서에 안 나올 줄이다 |
| D5 | F5 표 칸과 '같은 글' | New 표 칸 문장은 '동일' 카드에 뜬다(하나씩 확정). **'같은 글 n건' 모아 확정 판에는 보이되 체크 꺼짐**(표를 반만 정하는 일은 사람이 일부러 켤 때만). Old 표 칸은 계속 빠진다(표 ↔ 표는 F4). 판 줄마다 그 자리의 **렌더링 미리보기**(원본 보기 · Space 미리보기 응용)를 붙인다 — 모양은 D8 |
| D6 | F6 짧은 글 | **고정 규칙 + 관리자 목록**: 정규화 뒤 4자 이하이거나 숫자 · 기호뿐이면 '같은 글' 제안을 하지 않는다(코드 상수). 그 밖의 문구('해당 없음' · 'Not applicable' 등)는 관리자 화면 목록에서 더하고 뺀다(새 표 + 관리자 판, Alembic 더하기). 손으로 잇기는 그대로 |
| D7 | F11 | **명세의 양식을 확정본으로 보고 6단계로 진행**, T/F 메일 회신이 오면 따로 고친다 |
| D8 | 오른쪽 인스펙터 재활용 | 사용자 제안: 지금 단계에서 인스펙터가 쓰이지 않는 때가 많으니 F6 판 · F18 판 · F7 찾기 결과 같은 "줄 목록 + 미리보기"를 인스펙터 자리에 담는 방향. **3단계 끝 큰 게이트에서 시안(Assign 지금/시안, 영향받는 화면 전부)을 보고 정한다** — 시안은 지휘 세션이 3단계 동안 만든다. 4단계는 그 결정을 따른다. F3의 여러 줄 미리보기 띠는 명세대로 띠로 만들고, 인스펙터로 옮기기로 하면 4단계에서 함께 옮긴다 |
| D9 | 방식 | 지휘 세션 하나 + 하위 에이전트(§6). 지난 패치의 도구 `~/Documents/sop-orchestration/`(이번 실행용 지침 `brief-impl-v1650.md` · `brief-review-v1650.md`, `gate.sh` · `merge.py` · `ship.sh` · `wmerge.py`)를 그대로 쓴다 |
| D10 | F9 숨긴 구역에만 이어진 Old 줄 | **다시 할 일로 센다**(읽을 때 — 보이는 목적지가 없으니 미배정처럼: 진행 수가 줄고 검토 요청이 막힌다). 이음은 지우지 않고, 숨김을 풀면 원래대로. 숨기기 확인 창(R4)은 "이음 n개가 있습니다 — 숨기면 그 Old 줄은 다시 할 일이 됩니다"로 |
| D11 | F8-R3 '제외(제목)'의 범위 | **운영의 이미 있는 묶음에도 적용**(사람이 정하지 않은 1수준 제목만, 읽을 때 계산 — 저장 행 불변, 다 정한 묶음은 영향 없음). 새/옛 묶음을 가르는 조건을 사본에 넣지 않는다. CHANGELOG 배포 메모에 "진행 숫자 · Excel이 달라질 수 있음" |
| D12 | F17 이미 저장된 상위 값 | **그대로 둔다** — 화면에는 안 보이고 지금처럼 `effective_parent_ids`가 읽는다(옛 묶음 결과물 불변). 고칠 길은 만들지 않는다. 까닭(사용자): 상하위는 결과물 차례 · 'SOP의 관련 WI 목록' · AI 참고 힌트에만 쓰이고, 문서 사이 참조 분포를 보는 정도(Map)면 충분하다 |

## 3. 명세 보정 — 코드와 대조해 바로잡은 것

표시: **[사실]** 명세의 '현재 동작'이 틀림 · **[보정]** 뜻은 그대로, 코드 때문에 방법을 바꿈 · **[B]** 이 문서가 정한 만드는 사람 몫(다르게 하려면 근거를 보고에 적는다).

### 공통
- **G10 짝 규칙 한 곳** [보정]: 모아 확정(`match.confirm_in_bulk`) · 추천 받기(`accept_suggestions.py`)는 서버에서 돈다. 그래서 **화면 함수 하나 + 서버 함수 하나**로 두고 사본 대조(`rule-cases.json`)를 붙인다. 화면 쪽은 `classify-model.ts`의 `pickLinkUnits` 자리, 서버 쪽 이름은 [B].
- **정규화 함수(F6-R1)** [보정]: 번호 떼기는 새 정규식을 만들지 않고 `numbering.strip_number`(타자 번호 정규식은 `segment.TYPED_NUMBER_RE` 하나 — backend 불변식 12.11)를 다시 쓴다. 공백은 `is_blank_char`(12.3). 화면 사본은 `rule-cases.json`에 사례로. F4 · F7 · F18이 같은 함수를 쓴다.
- **Alembic** [사실 확인]: 마지막은 `0041_ai_table_follow.py`. 이 설계에서 생기는 리비전은 **둘, 모두 더하기만**: `0042` F9 손 숨김 표, `0043` F6 제외 문구 표(초기 행 몇 개를 넣는 것은 더하기). 번호는 합치는 차례대로.
- **의존 고침** [사실]: F5는 F10(자리 이름의 표 이름)과 F9(숨긴 구역 제외)에, F4는 F6(칸 글 비교)에 기댄다. §5 차례에 반영.
- **스모크(G6)**: 기능이 바뀌어 따라 바뀌는 단계는 같은 수로 고친다. 지우는 것은 D2(F17 상위 끌기)만 승인됨. 그 밖은 멈추고 묻는다.

### F1 짝째 잇기 — 크기 중 → 중~대
- [보정] 짝 KO+EN을 한 New에 이으면 서버 `_decide_change_type`(`decisions.py:914`)이 출처 둘이라 `merged`를 준다. R3 '번역 이음'이 되려면 **같은 짝의 출처를 하나로 세는 규칙**을 변경 종류 판정과 AI 쪽 사본 셋(`apply.decide_ai_change_type` · `match_jobs._plan_table` · `classify._derive_change_type`, 불변식 12.1)에 함께 넣는다.
- [사실] 끌기(`dragConfig.pick`, UAP:4229)는 이미 짝 줄 전체를 끈다. R4(다른 쪽 이음 옮기기)는 줄이 짝 단위라 지금 `replace`가 C-7 이음을 이미 걷는다 — 새로 할 일은 띠 미리보기.
- 빠진 곳: `assign-side-panel.tsx:425` 호출, `isSplit` 장벽(UAP:2641 · 2696), 연습 `practice-state.ts:468` 사본.
- 범위 밖으로 둠: `settle_pairs`는 삭제 · 한쪽 이동처럼 운명이 갈리는 다른 길에서는 지금처럼 짝을 푼다(F1은 잇기 길만).

### F2 짝 맺기 · 풀기 · 제안 — 중
- [사실] `pair_fates_differ`는 `pairs.py:85`, `delete_pair`가 147, `dissolve_pair`가 167.
- [보정] R3(풀면 같은 언어만 남김)은 시스템도 부르는 `dissolve_pair`가 아니라 **사람 경로**(`delete_pair` 또는 라우트)에. R2 · R3 쓰기 끝에서 `settle_pairs`(12.7), 되돌리기는 `record_snapshot_step` 한 단계.
- [보정] R4 짝 제안은 **화면에서 계산**한다(`pair_id` · `partner_target_id` · 이음이 이미 내려온다) — 새 읽기 경로 · G13 일이 없으면 만들지 않는다.
- [보정] R5 '한 번에 맺기'의 범위는 "화면에 보이는"이 아니라 **"연 문서 안"**(보이는지 재려면 새 effect가 필요해 G5에 걸림).

### F3 여러 줄 잇기 — 대 (모음 `feat/multi-link`)
- [보정] 새 저장 경로 없이 **기존 `groups/save` 한 요청에 여러 줄 · 여러 대상**을 싣는다(단위 500 · 대상 2000 상한, 닫힘 `not_closed` 규칙 지킴, 한 요청 = Ctrl+Z 한 번). 화면에 여러 줄을 한 저장으로 묶는 함수가 새로 필요하다(`mergeGroups` 활용). `PickLink` · `WriteCommand link`의 `rowKey` 하나 기준과 `buildPickBar`의 여러 줄 NONE을 넓힌다(G11).
- [B] **Ctrl = Ctrl 또는 ⌘**(맥에서 Ctrl+클릭은 우클릭). Old 클릭이 지금 `shiftKey`만 읽는 곳(UAP:4622)을 New처럼.
- [보정] Shift는 Pair view `pickPairUnit(shiftKey)` · 여백 자르기(UAP:4599) · `paper.tsx:2384`에도 걸려 있다. 범위 고르기는 **Assign 용지에서만**, 그 셋의 지금 동작은 바꾸지 않는다. 바꿔야만 하면 멈추고 묻는다.
- R8(끄는 도중 Ctrl)은 공용 `use-box-drag`에 키 상태를 더한다(공용 훅).
- 빠진 곳: 연습 과제와 `listAllowedKeys`, 글쇠 도움말 문구.

### F4 표째 잇기 — 중 → 중~대
- [사실] `resolveBoxUnit`: Old 표도 칸을 누르면 칸이 골라진다(끌기 · 줄 · 배정만 표째, `pick-scope-model.ts:15`). 명세 '현재 동작' 셋째 줄은 틀림.
- [보정] R2 '`TargetSource` 하나'만으로는 R3 '변경 없음'이 나오지 않는다(`_keeps_table_shape`, `decisions.py:937`는 옛 칸마다 칸 새 문장을 요구). **표째 저장에 칸 ↔ 칸 이음을 함께 싣는다**(`_plan_table`과 같은 방식).
- [보정] `_plan_table`은 칸 글을 비교하지 않는다(격자 · 자리만). R3의 칸 글 비교는 F6 정규화로 새로 하고, 판정은 AI 층에서 `sop/`로 꺼내 함께 쓴다(12.1 사본 규칙).
- R4(진행 수)는 이미 `group_unit_id IS NULL`만 세서(`snapshot.py:603`) 바꿀 것이 없을 수 있다 — 시험으로 확인만.
- [보정] R5(Excel '바뀐 칸 수')는 F11에서(D7로 F11이 같은 실행에 들어옴).

### F5 표 칸 추천 후보 — 중
- [사실] 비슷 후보 함수는 `written.py:356` `list_new_candidates`(143은 화면 New 목록과 같이 쓰는 `list_written_sentences` 필터). AI 계획은 표를 칸 글을 이어 붙인 한 덩어리로 넣는다(칸 하나하나는 아님).
- [보정] **`list_new_candidates` 안에서만** 칸을 넣는다(화면 New 목록은 그대로). AI 계획에 칸 항목을 넣으면 지금의 표째 제안과 겹치지 않게 한다.
- D5대로: 동일 후보에 New 칸, 모아 확정 판에는 체크 꺼짐. 서버 `_is_identical_pair` · 일괄 확정은 칸 줄을 받을 때 닫힘 규칙(표와 칸이 한 묶음)을 지키게 넓힌다.
- 후보 응답(`NewCandidateOut`)에 칸 자리를 실으면 `docs/architecture/api-contract.md`도.

### F6 같은 글 · 1:다 · 모아 확정 — 중 → 대
- [사실] **'같은 글 한 번에 확정'이 이미 있다**(`confirmIdenticalAll`, UAP:3488 → `confirmMatchesInBulk`, 되돌리기 한 번). [보정] 새 판('같은 글 n건')으로 **바꾼다**(둘을 두지 않는다). 1:다 · 다:1은 F3-1 저장으로(지금 일괄 확정은 중복 단위를 422 `duplicate_items`로 막고 `change_type`을 직접 씀). 1:다는 카드 하나에 New 여럿.
- D6 제외: 고정 규칙 + 관리자 목록(새 표 `0043`). [B] 권한은 기존 `guideline.manage` 재사용(새 권한 없음 — 필요해지면 멈추고 묻는다), 관리자 판은 `components/admin/` 기존 패널 꼴, 새 `/api/admin/*`이면 권한 의존성 필수(backend 10.1). 연습 경로(G13)에는 목록 읽기만.
- 따라 바뀌는 것: 데모 몰이 · 정답(`scripts/sop_demo_driver.py` · `SYNTHETIC_expected.json`, backend 13) — 정답 변경은 까닭을 커밋에.

### F7 찾기 — 중
- [보정] `buildFoldPlan`은 Old 용지용(`unitIds` 열쇠) — New에는 문장 ↔ 용지 줄 대응(오버레이 `unitOfTarget`)을 더한다. 찾기 칸 포커스는 새 effect 없이.
- 화면에 받은 New 목록에 칸은 `cells`로 있고 제목은 F8 이후 문서에만 있다.

### F8 New 제목 · 제외(제목) — 중 → 대
- [보정] **새 문서와 옛 문서를 가르는 길**: 전역으로 바꾸면 `sync_new_doc_targets`가 옛 문서도 다음 편집 때 제목 문장을 만들어 차례가 밀린다(R1 위반). 스키마 없이 **`NEW_SPLIT_RULE`(ingest.py:50)을 한 단계 올리고 그 규칙 이상인 추출에서만 제목 문장을 만든다**(선례 `match.py:192` `split_rule >= RULE_PARAGRAPH`). 연습 자료 · `rule-cases`를 다시 뽑는다. 화면이 R6 알림을 띄우려면 문서의 규칙 번호를 응답에 싣는다(`api-sop.ts`에 아직 없음).
- [보정] `TARGET_KINDS`에 heading이 없어 후보 · 동일 · AI가 `kind=="sentence"`로 거른다. 결과물 B/C · 번호 다시 매기기에 제목 문장이 처음 들어간다 — 결과물 시험으로 확인.
- [보정] '제외(제목)' 읽을 때 계산은 사본 여럿을 함께: `snapshot.load_bundle_progress` SQL · `outputs.build_review_facts` · 화면 `classify-model.buildRows` · `get_cover_status` SQL 사본 둘(12.5 · 12.6) · 검토 요청 조건 · Excel.
- [B] '1수준' = 사람이 바꾼 제목 단계(`headingShift`)를 반영한 뒤의 1수준. 단계가 없는 문서는 판정하지 않는다(제외 없음).
- D11: R3은 모든 묶음에(R1의 '새 문서부터'는 New 제목에만 걸린다). 배포 메모에 적는다.

### F9 To-be 구역 숨기기 — 중 → 대
- [사실] R1 자동 숨김은 **이미 있다**(v1.6.6부터 New도 규칙 2 이상이면 `_mark_noise`, `units.py:249`; 잡음 줄은 새 문장이 없음, `match.py:200`; 화면은 접힌 DELETED, `new-paper.tsx`).
- D4대로: New 쪽 접힌 줄 이름 · 모양을 HIDDEN으로, 자동은 `clear_noise`로 풀기. **손 숨김은 잡음 표시로 하지 않는다**(편집 뒤 `sync_new_doc_targets`가 문장을 떼어 지워 R3 · 되돌리기와 어긋남) — 새 표 `0042`, 읽을 때 거른다.
- 숨긴 구역을 빼야 하는 곳: 후보 · 동일 · AI 계획(`_load_new_entries`), 결과물, 연습, 찾기 · 끌어 놓기 · F18. F5 · F6 · F7 · F18이 F9 뒤에 오므로(§5) 그 기능들이 처음부터 넣는다.
- 진행 수: 진행 수는 Old 판단만 센다. D10대로 **숨긴 New 문장에만 이어진 Old 줄을 다시 할 일로** 세는 판정을 사본 넷(`snapshot.load_bundle_progress` SQL · `status.get_cover_status` SQL · `outputs.build_review_facts` · 화면 `classify-model.buildRows`)과 검토 요청 조건에 함께 넣는다. 결과물 A에서 그 줄은 미배정 줄과 같은 모양.

### F10 표 · 그림 이름 — 중
- [사실] 파일은 `BE/sop/extract/docx_reader.py`이고 `table_index+1`은 거기 없다. 표 번호 계산은 `outputs.py` 일곱 곳(1018 · 1028 · 1043 · 1055 · 1062 · 1082 · 1349)과 화면 `unwrap-model.ts:87` `getTableNumber`. `output_labels.py`는 문구 틀 모음이라 계산 함수는 새로.
- [보정] **서버가 이름을 계산해 응답(`ViewTable` 등)에 싣고 화면은 받기만**(화면 사본 없음). 한/영 짝 표는 `table_follow` / `table_counterparts`. 결과물 시험이 따라 바뀐다.

### F11 Excel 첨부 양식 — 대 (6단계)
- 사실 확인 ✅. 영향이 명세보다 넓다: `A_*` 상수 묶음 전부(`A_HEADERS` · `A_COLUMN_WIDTHS` · `A_PREVIEW_WIDTHS` · `A_BANDS` · `A_COLUMN_KEYS` …), **화면 `sheet-view-model.ts`가 `A_COLUMN_KEYS`를 이름으로 읽음**(접힌 목차 · 확정 전 점선 · Group ID 칠하기 · Status 칩), 문단 Excel(`paragraph_excel.py`)이 같은 `sheet_model`을 씀, 시험(backend 5파일 · frontend 2파일 · 스모크 `outputs.mjs:121` · `assign.mjs:4327` 탭 이름 · 'four sheet tabs'), 설명서 Excel A 절(MAN:858 부근).
- [B] 시트 구성(명세 그림 F11-1b · 1c대로): **첫 시트 `A Comparison`을 9열 `Restructuring`으로 바꾸고, `Tracking` 시트를 더한다.** 나머지 시트(`B Flow` · `Info` · `Documents` 등, `SHEET_NAMES`)는 그대로. 숨긴 C 시트도 그대로.
- [B] 앱 안 시트 보기(Space 미리보기 · 결과물 화면)는 파일과 같은 9열을 보이고, 지금의 표시(확정 전 점선 · Group ID 칠하기 · Status 칩)는 **화면에만 실리는 줄 정보**로 남긴다(문단 Excel이 미리보기에서만 `unit_id`를 다는 것과 같은 방식) — 파일에는 안 나감.
- [B] 1:다 줄(F6)은 지금 A 시트의 관례(같은 Row 번호로 To-be 행 여럿)를 따른다.
- [B] 골든 파일은 새로(합성 묶음). Tracking 시트로 시트 탭 수가 바뀌는 스모크 단계는 새 구조에 맞게 기대값을 고친다(단계 수 그대로 — 빼지 않음).
- R2의 '번호 없는 문단' 꼴은 명세 예시(`Note of 7.8`)로 하고 메일 회신 뒤 고친다(D7).
- F4-R5 '바뀐 칸 수'를 Change summary에.

### F12 Space 속도 — 중 → 중~대
- [사실] 미리보기 라우터(`sop_outputs.py:247-265`)는 이미 한 문서 A만 짓는다. 병목은 스냅숏 읽기일 수 있어 R1 측정이 먼저다.
- [보정] **`bundle.revision`은 보통 저장에서 오르지 않는다**(순서 저장 · 되돌리기 · 검토 등만) — 캐시 열쇠로 쓰면 R5를 어긴다. 그래서 **화면 쪽 캐시**(저장마다 바뀌는 `reloadKey`를 열쇠로) + 서버는 한 문서만 짓기로 R4를 줄인다. 서버 쪽 판 카운터는 만들지 않는다.
- [보정] R3 0.3초 미리 받기는 기존 공용 훅을 넓힌다(`use-loaded.ts`에 늦은 응답 버리기 · 취소, 지연은 `use-delayed-flag.ts` 꼴). `space-preview.tsx`에 새 `useEffect` 없음.
- `timing_log.TIMING_KEYS`에 짓기 · 보내기 키를 더한다(`test_invariants.py` 확인).

### F13 J/K 큰 표 — 소
- 사실 ✅(UAP:1385에 `-piece-` 폴백 없음, 1877 · 5104에는 있음). [보정] `revealFarElement`는 Pair view와 함께 쓰는 함수 — 새 rAF를 더하지 않고 기존 것 안에서.

### F14 짝 풀기 주황 — 소
- [사실] `--now` 토큰은 없다. 주황은 **`--warn-ink` · `--warn-tint` · `--warn-fill`**(`tokens.css:122`, 다크 `:244`). [B] 우클릭 메뉴의 '짝 풀기' 항목도 같은 톤.

### F15 업로드 종류 — 소
- [보정] 낱말은 경계로 본다(`\bWI\b`, 대소문자 무시) — "Wiring" · "wide"가 WI가 되지 않게. '작업지침'은 그대로. 추측은 **화면 순수 함수만**(서버에 doc_type 추측이 없다) — R3 사본 대조는 필요 없다(서버 `filename.py` `_CODE_RE`와 화면 `CODE_RE`의 기존 사본은 그대로).

### F16 단추 이름 — 소
- [사실] 원인이 다르다: `merge_next`는 `ASSIGN_ACTION_LABELS`에 있다. 그 자리에 메뉴 항목이 없으면(이웃 없음) `readPickTools`가 `action: null`을 돌려 `toolLabel`이 id로 떨어진다(UAP:3051). [보정] **`PickToolId` → 문구 키 표**를 두고(`pair`는 `assign.ctx.pairPick` 등 있는 키), 시험은 `PickToolId` 전부를 돈다.

### F17 상위 SOP 없앰 — 소~중 → 중~대, 브랜치 둘
- D2 · D3대로. 지울 상위 UI(명세 밖 포함): `upload-modal.tsx` · `upload-model.ts` `parentCode`, `tobe-section.tsx` `canDragParent` · `:461`(WI로 바꿀 때 상위 지정 · `tobe.needSop`), `tobe-row.tsx`(:198 알약), `tobe-panel.tsx:73-166`(문서 정보 Parent SOP), `destination-tree.tsx:107-208`(WI 새 문서의 `parentCode` 필수 · `assign.tree.problem.parentRequired`), `list-reader.tsx:58-295`, `tobe-proposal-model.ts:42-45`(`kind:"parent"`), `tobe-add-model.ts:67 · 92`, `parent-drop-model.ts`.
- R4 · R5 · R6 그대로(저장된 값 안 지움, `effective_parent_ids` 그대로, API는 `parent_code`를 계속 받음). D12: 저장된 값을 고치거나 비우는 길은 만들지 않는다. [사실] 새로 만드는 WI는 상위 없이 저장되므로 결과물 차례는 **참조로 찾은 상위**를 따른다 — AC "결과물이 전과 같다"는 옛 묶음에만 적용.
- 스모크: `documents.mjs` 1469-1502 · 1660-1740 · 1785-1794 · 2019, `assign.mjs` 6곳의 상위 단계 — 지우는 것 승인(D2). 시험 `parent-drop-model.test.ts` · `destination-manage-model.test.ts` 등.
- 설명서: MAN:166-167 · 280-302 · 288-289 · 294 · 370-371.
- 브랜치: `-1-upload-info`(업로드 창 · 문서 정보 · 새 문서 만들기 · 목록 읽기 · WI로 바꾸기), `-2-list`(목록 고르는 칸 · 끌기 · 'No parent SOP' 묶음 · 알약 · 스모크).

### F18 하위 따라 잇기 — 중~대 → 대
- [사실] `TargetSentence.section_path`는 제목 글을 " › "로 이은 것이라 번호가 아니다. New 번호는 `new_unit_id`로 가서 `numbering.get_number`. 비슷 순위 `rank_new_candidates`는 순수 함수(하한 적용됨, 점수는 응답에 안 실음 — `NewCandidateOut` 선례).
- F8 이전 문서는 New 제목이 이을 대상이 아니어서 R1 띠가 뜨지 않는다 — R2 메뉴(절 목록 고르기)만. 새 POST(`children-plan`)는 연습 서버(G13)에도.

### F19 원본 보기 문단 번호 — 소
- 분석 · 처방 ✅. [보정] numbering 부분의 위치는 `word/_rels/document.xml.rels`에서 찾고 없으면 `word/numbering.xml`. **`numStyleLink`로 이어진 abstractNum은 묶지 않는다**(docx-preview 0.4.1이 수준을 잇지 못해 오히려 깨질 수 있음 — R1의 '풀린 abstractNum 기준'을 이렇게 좁힘). 대표 numId는 실제 있는 `w:num` 중에서만.
- 동기화: `docs/architecture/frontend.md` 원본 보기 절 · `frontend/CLAUDE.md` 원본 보기 줄.

## 4. 입력 항목 대조표

명세의 요구는 아래 '달라진 것' 밖은 모두 그대로 넣는다(빼거나 미룬 요구 없음).

| 기능 | 넣음 | 달라진 것 (까닭은 §3) |
|---|---|---|
| F1 | R1~R6 | R3에 변경 종류 판정 보정, G10은 화면 + 서버 함수 |
| F2 | R1~R6 | R3 자리(사람 경로), R4 화면 계산, R5 범위 "연 문서 안" |
| F3 | R1~R10 | Ctrl = Ctrl/⌘, 범위는 Assign 용지에서만 |
| F4 | R1~R8 | R2에 칸 이음 함께, R5는 F11에서 |
| F5 | R1~R5 | D5(모아 확정 판 체크 꺼짐 + 미리보기) |
| F6 | R1~R7 | 기존 일괄 확정을 새 판으로 바꿈, D6 제외 목록(새 표) |
| F7 | R1~R8 | — (인스펙터 자리는 D8) |
| F8 | R1~R6 | 새/옛 문서를 규칙 번호로 가름(R1), R3은 모든 묶음(D11) |
| F9 | R2~R6 | R1은 이미 있음 → D4(HIDDEN 하나로), 숨긴 구역 이음 = 다시 할 일(D10) |
| F10 | R1~R6 | 서버가 이름을 실어 보냄 |
| F11 | R1~R11 | 명세 양식을 확정본으로(D7) + F4-R5 |
| F12 | R1~R5 | R4를 화면 캐시로 |
| F13~F16 | 모두 | F14 토큰 이름, F15 낱말 경계, F16 원인 |
| F17 | R1~R6 | D2로 범위 넓힘, D3 들여쓰기 남김, D12 저장 값 그대로, 브랜치 둘 |
| F18 | R1~R9 | — |
| F19 | R1~R6 | numStyleLink 묶지 않음, rels에서 위치 |

## 5. 단계 · 브랜치

브랜치마다 dev에서 따고 dev에 합친다(G1). 크기는 §3 보정 뒤. 모델 = 구현 에이전트 — 소 sonnet · 중~중대 opus · **대 fable**(사본 여럿 · 여러 층의 뜻을 맞추는 일, 사용자 허락 2026-12-01 "최대 Fable까지"). 검토 에이전트도 같은 줄: 소 sonnet · 중~중대 opus · 대 fable. 같은 단계의 '함께'는 동시에 2개까지.

| 단계 | 브랜치 | 기능 | 크기 | 구현 모델 | 차례 |
|---|---|---|---|---|---|
| 1 작은 버그 | `fix/assign-jk-tall-box` | F13 | 소 | sonnet | 함께 |
| | `fix/unpair-tone` | F14 | 소 | sonnet | 함께 |
| | `fix/assign-tool-labels` | F16 | 소 | sonnet | 함께 |
| | `feat/upload-type-guess` | F15 | 소 | sonnet | 함께 |
| | `fix/original-list-numbering` | F19 | 소 | opus | 함께 |
| 2 잇기 기반 | `fix/link-pair-together` | F1 | 중~대 | opus | 1 |
| | `feat/multi-link-1-save` (모음 `feat/multi-link`) | F3 R1~R9 | 대 | fable | 2 |
| | `feat/pair-rules` | F2 | 중 | opus | 3 (F3-1과 같은 파일이 적으면 함께) |
| | `feat/multi-link-2-keys` | F3 R10 | 중 | opus | 4 → 모음을 dev에 |
| 3 이름 · 숨김 | `fix/caption-names` | F10 | 중 | opus | 함께 |
| | `feat/tobe-hide-sections` | F9 (+0042) | 대 | fable | 함께 |
| | (지휘 세션) 인스펙터 시안 | D8 | — | — | 3단계 동안 |
| 4 추천 · 찾기 | `fix/candidates-table-cells` | F5 | 중 | opus | 1 |
| | `feat/identical-normalize` | F6 (+0043, 관리자 목록) | 대 | fable | 2 |
| | `feat/link-whole-table` | F4 | 중~대 | opus | 3 |
| | `feat/assign-find` | F7 | 중 | opus | 3 (F4와 함께) |
| | `feat/follow-children-link` | F18 | 대 | fable | 4 |
| 5 구조 · 속도 | `feat/new-headings` | F8 | 대 | fable | 함께 |
| | `perf/space-preview` | F12 | 중~대 | opus | 함께 |
| | `feat/drop-parent-sop-1-upload-info` | F17 | 중 | sonnet | 다음 |
| | `feat/drop-parent-sop-2-list` | F17 | 중 | sonnet | 그다음 |
| 6 결과물 | `feat/excel-attachment` | F11 (+F4-R5) | 대 | fable | — |

- 4단계의 판 모양(F6 · F18 · F7)은 D8 결정을 따른다. D8에서 F3 띠를 옮기기로 하면 4단계에 작은 브랜치 하나를 더한다.
- 번호(G2): 이 실행의 첫 dev 푸시 = `1.7.0`, 그다음 PATCH. 모음 브랜치는 dev에 합칠 때 번호 하나.

## 6. 지휘 규칙

**지휘 세션**(Opus)은 계획 · 장부 · 게이트 · 스모크 · 검토 판단을 맡고, 구현 · 검토는 하위 에이전트에게 맡긴다. 하위 에이전트는 서버 · 브라우저를 띄우지 않는다(G15, `brief-impl-v1650.md`).

**작은 게이트 — 멈추지 않고 잇는다** (브랜치마다)
1. 워크트리: `scripts/dev-worktree.sh new <branch>`(모음 스텝은 모음 브랜치에서).
2. 구현 에이전트(§5 모델) — `brief-impl-v1650.md` + 계획의 그 절 + 이 문서 §3 그 기능 + `Fxx`.
3. `gate.sh <wt> be fe build`(고친 쪽만) — 실패는 같은 에이전트에 돌려 고침.
4. 지휘 세션이 고친 화면의 스모크(`QUIET=1 ONLY="<화면>:"`, 실패하면 `reset` → `ONLY_FAILED=1`).
5. 검토 에이전트(`brief-review-v1650.md`, 브랜치 diff 전체 한 번, 모델은 §5 크기 줄). 막음은 고치고, 고침이 크면 짧은 재검토.
6. `merge.py`(번호 · CHANGELOG · PROGRESS 요약 · 장부 줄) → `ship.sh`(origin/dev 푸시 → :4444 자동 배포, 워크트리 정리).

**큰 게이트 — 멈추고 묻는다** (단계 끝)
- 보고: 합친 브랜치 · 번호 · 시험 숫자, :4444에서 사용자가 볼 것(화면 · 손짓 목록), 남은 걱정 · 아침에 볼 것, 다음 단계 계획 한 줄. 사용자 답 "계속" 전에는 다음 단계 브랜치를 만들지 않는다.
- 2단계 · 4단계 끝(공용 부품 · API 층): `FULL=1` 스모크 + 감사 넷(`pw-layout-audit` · `pw-overlap-audit` · `pw-contrast-audit` 등). 나머지 단계는 고친 화면 스모크.
- 3단계 끝에는 D8 시안(아티팩트, 폰에서 보기)을 함께 낸다.

**비상 정지 — 단계 중간에도 멈추고 묻는다**
- [U] 결정(명세 · 이 문서 §2)과 부딪침, [D] 항목을 바꿔야 할 근거
- 계획에 없는 Alembic · 새 `useEffect`(effect 기준선) · 새 권한 · 새 env · 새 의존성 · nginx/Docker/CI 변경
- 스모크 단계를 빼거나 기대값을 낮춰야 함(D2 승인분 밖)
- 같은 고침을 두 번 해도 게이트나 검토가 막힘
- 운영 자료를 지우거나 바꾸는 변경이 보임

**기록**: 장부 `docs/superpowers/plans/2026-12-01-v1650-feedback-ledger.md`(브랜치마다 상태 · 번호 · 게이트 · 남은 것, 세션 끝 '이어 가기'). 압축되거나 새 세션이면 장부와 `git log --oneline origin/dev`부터.

## 7. 만드는 사람 몫

- 이름(함수 · 경로 · testid), 화면 사본을 둘지(서버에서 실어 보낼 수 있으면 사본 없이), 관리자 판 배치, 문구 en · ko의 최종 꼴, 골든 파일 모양, 시험 배치.
- §3의 [B] 항목. 다르게 하면 보고에 까닭.

## 8. 범위 밖 (기록만)

- 표 짝 후보 응답(`api-sop.ts:658`)에 점수가 실려 온다 — AI 층 밖이라 규칙 위반은 아니지만 F18의 "점수는 보이지 않는다"와 맞는지 따로 볼 일.
- `settle_pairs`가 운명이 갈리는 다른 길(삭제 · 한쪽 이동)에서 짝을 푸는 것(F1 밖).
- `00-common` §6 그대로.
