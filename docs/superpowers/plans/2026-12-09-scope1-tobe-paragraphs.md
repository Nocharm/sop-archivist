# 1차 범위 계획 — To-be 문단 구분 · 매핑 · 추출/렌더 오류 · 가시성 (2026-12-09)

> **원칙으로 다시 거름(같은 날 사용자 결정)**: 사진마다 장치(칩 · 꼬리표 · 묻는 창 · 제안)를 더하는 대신 아래 원칙 넷 아래로 다시 짰다. 버그성은 고치되 이 방향을 따른다. 새 스텝 · 장치를 넣기 전에 어느 원칙인지 대고, 어디에도 안 맞으면 빼거나 미룬다.
>
> 1. **한 번만** — 문서에 한 번 나오는 것은 화면에도 한 번만 나온다.
> 2. **문단 단위로 읽기** — 문단 번호, To-be Chapter 아래 A · B · C · B-1은 읽을 때 문단 단위로 묶는다.
> 3. **잘못 읽힌 것만 고침** — 그 밖에 잘못 소팅된 것은 사람이 손으로 고친다.
> 4. **언어는 숨김/보임만** — 묶음 언어를 고르면 반대 언어는 숨김, 숨김을 풀면 보임. 화면에 KO/EN 꼬리표를 두지 않는다. 속의 줄 `lang`(ko · en · neutral)은 Excel 한 언어 출력 · 한영 짝 맞추기 때문에 그대로 둔다.
>
> 표가 풀리고 묶이는 것을 알아보기 쉽게 하는 일은 범위 밖(나중에).

## 0. 원칙 점검 — 지금 코드의 경우 나눔 (읽기만, 2026-12-09)

기준은 최신 `dev` `f4855422`(v2.3.1, 로컬 dev를 origin/dev로 맞춤). backend 읽기 경로는 main과 같고, 화면 줄 번호는 dev에서 다시 찾았다.

| 원칙 | 지금 | 판정 · 할 일 |
|---|---|---|
| 1 | As-is 묶음 머리 글 = 보이는 첫 줄 글(`asis.py:325` `build_heading_text`)인데 펼친 줄 목록이 그 줄을 다시 그린다. 서버는 `heading_line_id`를 저장만 하고 읽는 곳이 없다(`asis.py:65,128`, `models.py:315`). 화면은 찾기 펼침(`assign-model.ts:128`) · Send 글 상자(`bottom-sheet-model.ts:199`)에서만 따로 거른다 — 세 곳이 제각각 | **T1**: 서버가 `heading_line_id`를 보내고 화면 한 곳(`listLineRows`)에서 뺀다. 두 땜질은 같은 값으로 바꾼다 |
| 1 | To-be WI 글자 줄 마디(A · B): 제목 = 같은 행 칸 글을 이은 것(`tobe_tree.py:883`), 제외 칸은 첫 칸뿐(`:891`)이라 같은 글이 줄로도 든다(`:900`). 시험이 이 중복을 고정(`test_tobe_tree.py:139,144`), `unchanged.py:40,179`는 이 때문에 줄 마디 제목을 건너뛰는 땜질 | **T2**에 넣음. 땜질도 걷는다 |
| 1 | promote(여기서 새 섹션 시작): 머리 줄 글을 제목에 복사하고 그 줄도 남긴다(`tobe_edit.py:305-308,356`) — 화면 두 번, 바뀌지 않음 비교에도 두 번 | **T2** |
| 1 | 부분(문서 정보 · 흐름도) 라벨 = 제목(`tobe_tree.py:780,1088,1165`) | **T2**(화면에서 둘 다 그리는지 확인 뒤) |
| 1 | 조항 제목 문단은 줄이 되지 않고 같은 번호의 다른 언어 제목은 `twin_title`로 흡수(`:1014-1046`) — 맞음. 다만 번호 없는 다른 언어 제목은 줄이 된다(`:1015`) — IMG_1991 후보 | **T2** |
| 2 | WI A · B · C · B-1은 줄 마디(`LEVEL_LINE`)로 읽고 섹션 글은 단계 단위(`list_section_nodes` `:169`) — 맞음. 그러나 보내기 막힘(`mappings.py:665`) · 고침 막힘(`tobe_edit.py:438`) · Excel Step No.(`export_rows.py:121-126`) · Seed(`seeds.py:561`)에 따로 처리 | **G1~G3**이 "묶음" 하나로 바꾸면 따로 처리가 합쳐진다 |
| 2 | SOP 조항(숫자 번호만), As-is 문자 번호(묶음을 열지 않음, `asis_groups.py:20,60`), 번호 물려받기(`NUMBER_PAIR`) | 맞음 · 골든이 고정, 손대지 않음 |
| 3 | As-is 손질 op 열(key_start · key_pin · reset · split · join · lang · noise · read_as · excel_import · dismiss), To-be 넷(move_lines · promote · demote · relabel) | 맞음. 빈 곳: To-be 줄 숨기기/보이기(**C2**) |
| 4 | 숨은 줄 KO/EN/– 점선 꼬리표 — As-is(`asis-tree.tsx:643`)와 v2.3.1에서 생긴 To-be(`tobe-tree.tsx:569`, 숨은 줄 보기의 `all_langs` 줄) 두 곳, i18n `assign.edit.tag.ko/en/neutral`(`i18n-messages.ts:923-925` · `:2168-2170`), `assign.css:237`, 설명서 `user-manual.md:407`("`EN` · `KO` 꼬리표와 함께") | **LG**: 두 Tree 모두 걷는다(잡음 · pin · start 표시는 언어가 아니라 그대로) |
| 4 | As-is 메뉴 Language → KO/EN/Neutral(`asis-edit-tools.tsx:171`) | **LG**: 말을 "숨기기 / 보이기"로, 속은 `lang` 손질 그대로 |
| 4 | 대신 보임: 줄 `lang_fallback`(`tobe.py:121,356`)은 서버가 보내지만 화면 부품이 읽지 않는다(타입 `api-assign.ts:19,147` · 시험만), 묶음 · 섹션 단위 대신 보임은 Excel이 같은 함수를 쓴다(`asis_groups.py:166-182`, `export_rows.py:270`) | 규칙 **D6**(아래). 죽은 필드는 LG에서 걷음 |
| 4 | 죽은 것: CSS `.lang-token` · `.strip-lang` · `.shape-langs`(`components.css`, ts · tsx에서 안 씀), `segment.suggest_interleaved_pairs` · `count_pair_directions`(시험만) | **LG**에서 걷음 |
| 불가피 | To-be 세트 언어 판정(`_pick_set_langs`), As-is 줄 언어(한글 하나면 ko, 그림 · 표 neutral), 문서 단위 "Other language only" 칩 | 문서 꼴 때문 — 그대로 |

### 0.1 앞 결정과 부딪히는 곳 — 사용자 답(2026-12-09): D1~D6 모두 권함대로

원칙으로 거르면 넘김 MD의 "정한 것" 몇이 어긋나 페이지에서 사용자가 골랐다 — 모두 아래 권함대로다(질문 4 T1 꼴도 가). 구현 때 제품 명세 §2.3에 한 줄씩 옮긴다.

| # | 정한 것 | 권함 |
|---|---|---|
| D1 | B3 한쪽 언어 알림 칩 + Tree 꼬리표(Q02-5 · 6) | **뺌** — B1이 대부분을 없애고, 남는 것은 D6 규칙대로 보통 줄 |
| D2 | B5 WI 나뉜 Chapter 표: 업로드 직후 묻기 + 열 하나(Q02-2 · 3) | **미룸** — 실사례 41개 중 1개, 그동안은 지금의 합치기로 |
| D3 | C2 To-be 줄 언어 고침(Q03-1) | **꼴만 바꿈** — 메뉴는 "숨기기 / 보이기", 섹션 메뉴 "숨은 줄 모두 보이기(n)". 줄 하나 · 섹션 전부라는 뜻은 그대로 |
| D4 | G4 [Groups] 좁히기 제안(Q07-2) | **미룸** — G1~G3 뒤 섹션에 보낸 것이 많이 남으면 그때 |
| D5 | N2 표 · 그림을 따로 묶음(12-09) | **미룸** — 표 풀림 · 묶임 일과 함께. N1(숨은 줄 번호)은 1차 그대로 |
| D6 | (새 규칙) 대신 보임 | **"보이는 것 = Excel에 나가는 것"** — 출력 언어 줄이 없는 묶음 · 섹션은 지금처럼 다른 언어 줄이 보통 줄로 보이고 Excel에도 나간다, 꼬리표만 없다. (다른 꼴: 대신 보임을 없애 그런 묶음은 줄이 모두 숨고 사람이 보이기를 눌러야 Excel에 나감 — Excel 칸이 빌 수 있다) |

C5(문장마다 나누기 — 한 덩어리로 읽힌 문단을 고치는 원칙 3) · I(Batch 넓히기 — 화면 장치 없음)는 정한 대로 둔다.

### 0.2 사용자 메모(2026-12-09)와 답

- **숨긴 것과 Deleted · N/A** — 사용자: "숨김은 N/A여야 할 듯, 해당없음이니까". 지금 코드: 숨은 줄은 Excel · Change summary 비교에 들지 않는다(`export_rows.py:270` 보이는 내용 줄만, Deleted도 N/A도 아니고 행 자체에 없다). 다른 언어 줄은 보이는 줄의 번역이라 따로 행이 필요 없다. **묶음 전체를 빼고 싶을 때는 숨기기가 아니라 N/A로 보낸다** — 행이 남고 To-be 칸 `N/A`, Change summary는 빈칸(Deleted · N/A 행은 판정하지 않음). 그래서 LG · C2의 "숨기기"는 묶음 · 섹션의 마지막 보이는 줄에는 켜지 않는다(D6 규칙상 다시 대신 보여 숨겨지지 않는다 — 꺼진 항목 팁 "묶음째 빼려면 N/A로").
- **섹션 안 번호 없는 소제목 아래로 묶기** — 사용자 뜻: 예) 5.3.2.1 아래 `사이트`, `P1`, `P2`, `P3`가 있으면 P1~P3를 `사이트` 아래로 넣고 싶을 것(범용 묶음 계층). 사용자 결정(2026-12-09): **1차 범위 밖** — 확실한 것만 먼저 하고, 표 · 그림을 잡을 때(D5 N2와 표 풀림 · 묶임 일) 함께 잡는다.

넘김 MD 묶음(A~N, 브랜치 38개, 2026-12-08~09)을 1차 범위로 다시 짠 계획이다. 결정 · 코드 자리 · 시험의 정본은 넘김 MD(OCR본, iCloud `다운로드/image to ocr 결과/sop-archivist/` — 저장소에 복사하지 않는다, 사용자 결정 2026-12-09)이고, 이 문서는 **차례 · 브랜치 · 기대는 곳 · Alembic · 확인 · 위험**만 싣는다. "MD X §n"은 그 OCR본의 절이다.

- **기준 코드**: `origin/dev` v2.3.1 `f4855422` — 계획을 쓴 때(12-09) dev 머리가 바로 이 커밋이라 MD 줄 번호가 그대로 맞다(표본 9곳 확인: M `assign-board.tsx:1042`·`:421`, L1 `use-assign-data.ts:174`, L3 `tobe-tree.tsx:525`, A1 `tobe.py:233`·`assign.css:246`, G1 `mappings.py:667`, C `constants.py:38`, I `exact_match.py:250`, Alembic 머리 `0013`).
- **차례(사용자 결정 2026-12-09)**: **1-c → 1-a → 1-b**. 다음 번호 **v2.3.2**, 앱 동작이 바뀌는 dev 푸시마다 PATCH 하나(건너뛴 스텝이 있으면 번호가 당겨진다).
- **2차로 미룸**: D(Change summary AI) · E(빠진 내용) · F(KO/EN 점검). 그 MD에 기대는 줄(G1 §4.4 E 올리기, G4의 D 단축키 메모)은 1차에서 하지 않는다.
- **멈추고 묻는 곳**: 위 D1~D6(페이지), README §7 확인 목록(M · C2 · G3, D4 · D5가 1차면 G4 · N2)을 그 스텝 전에 한 번, T1 꼴(페이지 질문 4), T2 문서(질문 2). 그 밖에는 묻지 않고 간다.

## 1. 피드백 → 스텝 대조표 (서비스 화면 사진 4장)

| 사진 | 보인 문제 | 고치는 스텝 | 고친 뒤 화면 | 확신 |
|---|---|---|---|---|
| IMG_1991 | To-be 6.2 펼침에 섹션 제목이 `EN 6.2. Manual batch Login…` 줄과 한글 `원자재 배치들에 대한…` 줄로 다시 나온다 | **새 스텝 T2** `fix/tobe-title-once`(1-a, 원칙 1) | 6.2를 펴면 Note · 비고부터 나온다(제목은 섹션 행에만) | 낮음 — 아래 §1.1 |
| IMG_1992 · 1993 | SOP-QC-00176 As-is — 눈 단추를 끄면 Preview에서 `6.1.1.1.` 번호가 사라지고(1993), 한글 줄 `표 1과 같이…`에도 번호가 없다. 그림 · 표가 6.1.1 본문 묶음에 섞인다 | **N1**(번호, 1-a) · (N2 표 · 그림 따로 묶음 — D5 미룸 권함) | Preview가 눈 단추와 상관없이 `6.1.1.1.`을 보인다. 메뉴 한 번으로 `Figure 1` · `Table 1` 묶음이 6.1.1 바로 뒤에 선다 | Preview 원인 높음(코드 확인), Tree 쪽 중간 |
| IMG_1994 | SOP-MFE-00288 → SOP-00088 배정. 원본 표에는 7.1.3이 한 번인데 As-is Tree에는 두 번(묶음 행 + 펼친 머리 줄) — 사용자 답 2026-12-09 | **새 스텝 T1**(1-c, 원칙 1) · (KO 줄은 숨은 줄 보기라 L1~L3) | 묶음을 펴도 머리 줄이 한 번 더 나오지 않는다 | 높음(코드 확인) |

### 1.1 IMG_1991 — 어느 MD에도 없음, 재현 결과

- 합성 docx 넷(`tests/docx_factory`, `build_tobe_tree`)으로 재현해 본 것: **번갈아 꼴(`ko_en_interleaved`) To-be에서 번호 든 영문 제목 바로 뒤의 번호 없는 한글 제목 문단은 그 조항의 줄이 된다**(`_ClauseReader._open_clause`의 짝 제목 `twin_title`은 한글 문단에도 같은 번호가 있을 때만 잡는다). 또 번갈아 꼴은 세트가 하나라 모든 제목이 한 언어 칸(`title_ko`)에 들고 모든 줄이 한 언어가 된다.
- **사진과 다른 점**: 사진은 영문 줄(EN 꼬리표)과 한글 줄이 한 섹션에 섞여 있다 — 줄 언어는 세트마다 하나라(`_merge_occurrences`) 세트가 둘이어야 나오는 꼴이다. 영문 줄 글에 `6.2.`가 붙어 있어 그 문단은 조항을 열지 못하고 줄이 되었다. 그래서 **원인 후보가 둘**이고 문서 없이는 확정하지 못했다: ⓐ 두 반쪽 문서에서 제목 문단이 둘(번호 문단 + 번역 문단)로 나뉜 꼴 ⓑ 번갈아 꼴 옛 SOP를 To-be로 올린 꼴(옛 꼴 물음을 닫은 경우).
- **IMG_1991 몫은 미룸**(사용자 답 2026-12-09: 이 개발 환경에서는 문서를 구할 길이 없어 사내 로컬에서 확인) — T2는 나머지 셋(WI 글자 줄 · 새 섹션 시작 · 부분 라벨)으로 가고, 문서를 받으면 이 몫을 잇는다.
- 스텝 T2의 IMG_1991 몫 첫 일: 사용자에게 문서 이름(또는 :4444 db-viewer에서 그 섹션 줄의 `kind` · `lang` · `block_seq` · 글 머리 30자)을 받아 꼴을 확정 → 합성 시험 → 고침. 고칠 꼴 후보(그때 묻는다): ① 조항을 연 문단 바로 뒤, 번호 없는 짧은 다른 언어 제목다운 문단은 그 조항의 짝 제목으로 읽는다(`twin_title`을 넓힘) ② 섹션 첫 줄의 글(번호 뗀)이 그 섹션 제목과 같으면 줄로 두지 않는다. ①은 읽기 규칙, ②는 결과 거름 — 권함은 ①(제목은 제목 칸으로, C4 "합친 제목은 줄로"와 겹치지 않음).
- 이미 올린 문서는 B4(다시 읽기)로 맞춘다.

### 1.2 IMG_1992 · 1993 — N1의 원인(코드로 확인)

- 사진 두 장의 차이는 As-is Tree 눈 단추(1992 켬 · 1993 끔)뿐인데 Preview의 `6.1.1.1.`이 1992에만 있다.
- Preview는 그리개(docx-preview)의 자동 번호를 끄고(`original-render.ts:335` `content: none`), **받은 As-is 줄의 `number`가 있는 문단에만** 번호를 다시 건다(`applyServerNumbers` `:125`, 번호표는 `original-pane.tsx:41` `readLineNumbers(document)`). 한글 묶음에서 영문 6.1.1.1 줄은 숨은 줄이라 눈 단추를 켤 때만(`with_hidden`) 받아지므로, 끄면 그 문단은 번호 없이 그려진다.
- 그래서 N1은 **As-is 줄 만들기(골든)를 건드리지 않는다** — MD N §1.2가 바란 대로 보이기 쪽 고침이다. 고칠 꼴(스텝에서 정함): Preview 번호표만 숨은 줄 번호까지 받게(`/asis` 응답에 숨은 줄의 `{line_id, number}`만 얇게 싣거나, 원본 보기용 번호 읽기 하나).
- 남은 확인(합성 재현): Tree에서 한글 줄 `표 1과 같이…`에 번호가 없고 6.1.1.1이 제 묶음을 열지 않는 것 — 짝 줄 번호 물려받기(`asis_lines.py:139-140` `NUMBER_PAIR`, `number_len=0`)와 열쇠 규칙(`derive_group_keys`)이 숨은 여는 줄을 어떻게 다루는지. 원인이 줄 만들기 안이면 바꾸기 전에 묻는다(README §7 N1).
- MD N은 "영어 묶음"이라 적었지만 사진은 한글 묶음(영문 줄에 EN 꼬리표)이다. 두 묶음 모두 합성으로 본다. 문서 꼴은 사진 유추(사용자 결정 3) — CHANGELOG · PROGRESS에 "사진 유추 재현"이라 적는다.

### 1.3 IMG_1994 — As-is 머리 줄 두 번 (사용자 답 2026-12-09)

- 사용자 메모: "우측(원본) 표 안에는 7.1.3이 한 번 나오는데 As-is에는 두 번". As-is 묶음 행 글은 그 묶음의 보이는 첫 글 줄(`asis.build_heading_text` :325)이고, 펼친 줄 목록(`asis-tree.tsx` `shown.rows`)은 그 첫 줄도 다시 그린다 — 모든 묶음에서 같다.
- **새 스텝 T1** `fix/asis-heading-line-once`(1-c — As-is 줄 · 골든은 그대로): 꼴은 요약 페이지 질문 4(가: 줄 목록에서 빼고 묶음 행이 대신 — 그 줄의 칩 · 메뉴(Start group here · Split)는 묶음 행에서 / 나: 흐린 "↑ 묶음 제목 줄" 한 줄). 어느 줄이 머리 줄인지는 서버가 이미 저장한 `heading_line_id`를 응답에 실어 보낸다 — 화면이 다시 판정하지 않는다(G15). 찾기 펼침 · Send 글 상자의 따로 거름(§0)도 이 값으로 바꾼다.
- 사진은 영어 묶음 · 숨은 줄 보기 켬이라 To-be 6.1.3.1의 KO 줄은 규칙대로 보인 숨은 줄이다 — L1~L3로 충분.
- N1 묶음 언어: 사용자 답 "보통 영어로 쓰지만 둘 다 확인" — 한글 · 영어 묶음 둘 다 시험한다.

## 2. 스텝 — 1-c 가시성 · 사용성 (먼저)

| # | 브랜치 | 바꾸는 것 | 크기 | 기대는 곳 | 확인 | 버전 |
|---|---|---|---|---|---|---|
| L1 | `perf/hidden-toggle-asis-only` | 화면: 눈 단추가 As-is만 다시 받음 + 바쁨 표시 | 작음 | — | MD L 0단계 숫자 전후, 스모크 `ONLY="assign: one Hidden lines"`, 요청 1개 | 2.3.2 |
| L2 | `perf/hidden-view-narrow-render` | 화면: `showHidden` context, H 차오름을 작은 저장소로 | 작음 | L1 | 같은 스모크, Profiler에서 판 전체 커밋 사라짐, effect 기준 | 2.3.3 |
| L3 | `perf/tobe-lines-with-hidden` | 서버 `/tobe-nodes/{id}/lines`가 두 언어 + 줄마다 `hidden`, 화면 요청 하나 | 작음 | L2 | backend 시험 · api-contract §4 · 줄 `···` 메뉴 | 2.3.4 |
| L4 | `perf/tobe-lines-doc-memo` | 서버: 문서 단위 메모(열쇠 = 문서 · 마지막 고침 id · 줄 id 최댓값) | 작음 | L3 | 쿼리 수 시험. **L3 뒤 한 요청 50ms 아래면 건너뜀**(PROGRESS에 숫자) | (2.3.5) |
| M | `fix/tobe-preview-without-asis` | 화면: As-is 고름이 없을 때 Tree에서 고른 섹션을 Preview가 짚음(보내기는 막힌 채) | 작음 | — | vitest 새 함수, To-be만 든 묶음을 손으로 | +1 |
| A1 | `fix/tobe-line-breaks` | 화면 `pre-line` · 9조각 넘는 칸 접기, 서버 `_cut_head` 첫 조각 | 작음~중간 | — | vitest 접기, `test_tobe_api.py`, layout · overlap 감사 | +1 |
| A2 | `feat/assign-trees-splitter` | 화면: 두 Tree 사이 경계 끌기(비율, `sopa.assign.treesRatio`) | 작음~중간 | — | `assign-layout.test.ts`, layout 감사 1080 · 1280 · 1920 | +1 |
| T1 | `fix/asis-heading-line-once` **(새 · 원칙 1)** | 서버 응답에 `heading_line_id`, 화면은 그 줄을 줄 목록에서 한 곳에서 뺌(§1.3, 꼴은 질문 4) · 찾기 펼침 · Send 글 상자 땜질도 같은 값으로 | 작음 | — | `test_asis_api.py`, vitest(`asis-edit.test.ts` · `lines-open.test.ts`), As-is Tree 스모크 | +1 |
| LG | `refactor/lang-hide-only` **(새 · 원칙 4)** | 화면: 숨은 줄 KO/EN/– 꼬리표 걷기, As-is 메뉴 Language → KO/EN/Neutral을 "숨기기 / 보이기"로(속은 `lang` 손질), 죽은 `lang_fallback` · CSS · `segment.suggest_interleaved_pairs` 걷기, 설명서 · i18n | 작음 | D3 · D6 답 | vitest · `test_asis_api.py` · `manual-content.test.ts`, As-is Tree 스모크, 대비 감사 | +1 |

- **M 전 확인(README §7)**: "As-is 고름이 없을 때만 Tree에서 고른 섹션을 Preview가 짚고, 보내기는 그대로 막힌다" — 요약 페이지에 이미 실었다. "진행"이면 이 꼴로 간다.
- **B3는 뺌(D1 권함)**: 원칙 4로 꼬리표 · 칩을 두지 않는다. 한쪽 언어에만 있는 마디는 B1이 대부분 없애고(SOP-00052 34 → 1), 남는 것은 D6 규칙대로 보통 줄로 보인다.
- **LG의 "보이기"가 속에서 하는 일**(가정 — 스텝에서 확인): 숨은 줄 보이기 = 그 줄 `lang`을 출력 언어로, 숨기기 = 반대 언어로. 한영 짝 맞추기가 그 줄에서 달라질 수 있어 짝 시험을 함께 본다.

## 3. 스텝 — 1-a 추출 · 렌더 오류

| # | 브랜치 | 바꾸는 것 | 크기 | 기대는 곳 | 확인 | Alembic |
|---|---|---|---|---|---|---|
| N1 | `fix/asis-hidden-numbered-line` | Preview 번호표가 숨은 줄 번호까지(§1.2), Tree 쪽은 재현 뒤 | 작음 | — | 합성 docx(사진 유추: 6.1.1 아래 6.1.1.1 영 · 한, Figure 1 · 그림1, Table 1 · 표 1) 실패 시험 먼저, 두 묶음 언어 | — |
| B1 | `fix/tobe-auto-number-clauses` | 서버: 자동 번호 두 마디 이상 = 조항, 세트 언어에 본문 문단 조항 제목도 셈 | 작음 | — | MD B §1.6 시험(①만이면 실패하는지), 기존 69개 | — |
| B2 | `fix/wi-shared-part-lang` | 서버: WI 문서 정보 · 관계 줄 언어를 그 부분 글 다수결로 | 작음 | — | MD B §2.4 시험 | — |
| T2 | `fix/tobe-title-once` **(새 · 원칙 1)** | 서버 읽기 · 고침: 제목이 줄로 다시 나오지 않게 — WI 글자 줄 마디 행 글 중복(`test_tobe_tree.py:139,144` 기대를 바꿈, `unchanged.py:40,179` 땜질 걷기), promote가 머리 줄을 남기는 것, 부분 라벨, 번호 없는 다른 언어 제목(§1.1) | 중간 | B1 위에서, G1과 같은 줄 마디를 만짐 | 합성 시험 넷, IMG_1991은 문서 꼴 확정 뒤. 저장된 마디는 B4로 | — |
| B4 | `feat/tobe-reread` | 서버 API `POST /documents/{id}/tobe-reread`(미리 보기 · 쓰기), 저장된 추출 되살리기, 마디 id 지키기 · 매핑 옮기기, 화면 다시 읽기 창(전후 그림) | 중간~큼 · **설계부터** | B1 · B2 · T2(고친 규칙을 이미 올린 문서에) | "저장된 추출 같음" 시험(합성), MD B §4.7, Documents 스모크 단계 하나 | — |
| H | `feat/preview-drawing-png` | 서버 v1 그리개 옮김(Pillow · 나눔고딕 저장소에) + 읽기 API 둘, 화면 Preview에 PNG 끼우기 · 실패 상자 · '간이 그림' 꼬리표 | 중간(400~550줄) · 짧은 설계 | — | MD H §4, 쪽 나누기 밀림 없음, J1(SOP-00088 6장 6 · 6.2 · 6.7 · 6.7.4) | — |

- **B5는 미룸(D2 권함)** — 1차면 B4 뒤, 리비전 `documents.tobe_read_options` 하나가 더 든다.
- B4 · H는 자료 구조 · API에 걸쳐 설계 → 계획 → 하위 에이전트(모델 명시, 서버 · 브라우저 안 띄움). B4는 MD B §4가 거의 설계라 짧은 설계 메모(`docs/superpowers/specs/`)로 빈 곳만 정한다.
- B1 · B2 · T2의 읽기 고침은 새로 올린 문서부터 — 기존 행을 고치는 리비전은 만들지 않는다(README §4).

## 4. 스텝 — 1-b To-be 문단 구분 · 매핑

| # | 브랜치 | 바꾸는 것 | 크기 | 기대는 곳 | 확인 | Alembic |
|---|---|---|---|---|---|---|
| C1 | `feat/assign-undo-tobe` | 화면: Ctrl+Z가 To-be 구조 고침도 | 작음 | — | `tobe-edit.test.ts:273` 뒤집기, 차례 섞임, 확인 창 | — |
| C2 | `feat/tobe-line-hide` (꼴 바꿈 · D3) | op `lang`(줄 · 섹션) — 메뉴 말은 "숨기기 / 보이기" · "숨은 줄 모두 보이기(n)", LG와 같은 말 | 중간 | LG | MD C §4 시험, 마이그레이션 CHECK 시험 | **0014** `ck_tobe_edits_op` + `lang` |
| C3 | `feat/tobe-merge-into-parent` | `map_merge_targets`, `demote_into`, 메뉴 글 | 작음 | — | 판정 표 시험, SOP-00052 6.1.3.1 → 6.1.3 | — |
| C4 | `fix/tobe-merged-title-text` | 읽을 때 합친 제목을 줄로(`select_merged_titles`, 쓰는 곳 다섯) | 중간 · **설계부터** | C3 | 자리 표 · 사슬 · 불변식 시험 | — |
| C5 | `feat/asis-split-sentences` | `sentence-cuts` 읽기, split `at` 목록, 창 단추 + Q03-6 설명서 한 줄 | 작음~중간 | — | MD C §7 시험 | — |
| I | `feat/batch-title-sections` | `exact_match`: 제목만 섹션 · 제목 줄뿐인 묶음도 견줌 | 작음 | B1 · C4(같은 함수 위에서) | MD I §3 시험, Batch 스모크 | — |
| G1 | `feat/tobe-groups-open` | 줄 마디도 보낼 대상, To-be Tree 묶음 행, Excel "대상 섹션마다 한 행 `I, J (Chapter 3)`" | 중간 | B1 · C | MD G §4.9, Assign · Export 스모크 | — |
| G2 | `feat/tobe-group-start` | op `start_group` · `drop_group`, 창, `group_key_taken` | 중간 | G1 · C1 | MD G §5 시험 | **0015** `ck_tobe_edits_op` + 둘(`lang` 포함해 다시) |
| G3 | `feat/tobe-group-auto-numbers` | `read_line_front_number`, 나무 지을 때 묶음 열기 | 작음~중간 | G2 · B1 | 꼴마다 시험, SOP-00114 Appendix 4 = 10묶음 | — |
| G5 | `fix/seed-line-letters-to-groups` | Seed가 줄 글자를 같은 열쇠 묶음으로 | 작음 | G1 | 합성 참고 매핑표 | — |

- **G4 · N2는 미룸(D4 · D5 권함)** — 1차면 G4는 G1 뒤, N2는 G1 · I 뒤(설계부터)로 되돌린다.
- **스텝 전 확인(README §7)**: C2(섹션 메뉴는 바로 든 줄이 모두 숨은 언어일 때만), G3(시작 꼴 `1.` · `1.1.` · `①` · `1.1A`, `1)` 등은 아님 / #35 문서 `1.1A` 확인).
- **Alembic 둘은 모두 더하기**(기존 행 그대로 — 승인 대상 아님). CHANGELOG 배포 메모에 적고 배포 전 백업 확인. `ck_tobe_edits_op`은 C2 · G2가 차례로 넓힌다 — G2는 그때의 `TOBE_EDIT_OPS` 전부로 다시 만든다(sqlite `batch_alter_table`, postgres drop/create), `test_migrations.py`에 `op='lang'` · `'start_group'` 행 넣기 시험.
- 제품 명세 §2.3 결정 줄: C1~C5 · Q03-6, G1(Excel 행 규칙 — D1 · N11-R1을 바꿈), 원칙 넷 · D6 규칙, T1 · T2(고칠 꼴이 정해지면).

## 5. 검증 (README §5)

- 브랜치마다: 고친 파일 단위 시험 → backend `pytest -n auto` · `ruff`, frontend `lint` · `tsc` · `vitest` · `build`(경고 0) → 고친 화면 스모크만 → MD의 실사례 확인.
- **맥에서 못 재는 것**: 실사례 docx 네 폴더는 회사 PC에 있다 — MD가 적은 실사례 숫자(B1 SOP-00052 84 → 107, I 영문 1 → 11, G3 10묶음, C3 parent 65 등)는 합성 재현으로 같은 꼴만 보고, 숫자는 "못 쟀다"고 PROGRESS에 적는다. 회사 PC나 :4444에서 사용자가 볼 목록을 스텝마다 남긴다.
- 1차 끝(dev → main 전): J2(바닥 시트 As-is 문단 탭 — 긴 문서 · 7,000줄 극단), `FULL=1` 스모크 + 감사 넷, 바뀐 장면만 설명서 그림, `/release`.

## 6. 1차에서 뺀 것

| 무엇 | 까닭 |
|---|---|
| D · E · F (브랜치 12) | AI 기능 · 빠진 내용 · KO/EN 점검 — 사용자 결정으로 2차 |
| G1 §4.4(E의 섹션 받음 올리기) | E가 2차 |
| README §8 범위 밖(Excel 하위 문단 행 · 300자 자르기 · 앞부분 표 번호 칸 · Category, Seed '새로 더함', v1 #16 · #7 · #1 · #17.5, 흐름도 SVG) | 사용자가 접어 둠 |
| L §5(As-is 숨은 줄 응답 줄이기 · 가상화) | MD L이 하지 않기로 함 — 0단계 숫자에서 이것이 가장 크면 그때 묻는다 |
| B3 한쪽 언어 알림(D1) | 원칙 4 — 꼬리표 · 칩 없음 |
| B5 · G4 · N2 미룸(D2 · D4 · D5) | 원칙 밖 덧붙임이거나 드문 꼴 · 표 일과 함께 |
| 섹션 안 번호 없는 소제목 아래로 묶기(§0.2) | 사용자: 표 · 그림 일과 함께 나중에 |
| 표가 풀리고 묶이는 것 알아보기 | 사용자: 범위 밖, 나중에 |

## 7. 크기 한눈에

1-c 9브랜치(L4는 숫자 따라, 새 T1 · LG) · 1-a 6브랜치(새 T2) · 1-b 10브랜치 — 모두 25(D1~D6 권함대로일 때. 정한 대로면 B3 · B5 · G4 · N2가 돌아와 29). 설계부터: B4 · C4(짧은 설계 메모), H(짧은 설계). 리비전 둘: 0014 C2 · 0015 G2. 버전 v2.3.2부터 PATCH마다 하나(대략 v2.3.25까지).
