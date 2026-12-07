# Progress

프로젝트 진행 현황 로그. 커밋 직전 갱신한다 (`rules/common/git.md` 규칙). v1.6.50(2026-11-27 정식 업데이트)까지의 항목은 [`docs/history/PROGRESS-archive.md`](docs/history/PROGRESS-archive.md)에 있다 — 이 파일이 크기 상한을 넘으면 최근 릴리스까지의 항목을 거기로 옮긴다(`docs/deploy/release.md` "문서 정리").


## 2026-12-07 — To-be Preview 위치 — 제 글 없는 조항 마디

- SOP-00088 6장처럼 조항 문장이 제목인 마디(윗마디도 줄 없음)는 places에서 빠져 Preview가 맨 위로 갔다. 스키마 없이 읽을 때: 닻(그 언어의 제 줄이 있는 마디, 대체 자리는 닻 아님) 사이 구간에서 같은 블록 먼저 · 품은 블록 다음, 출력 언어 → 다른 언어 닻 → 아래 첫 줄 → 윗마디 첫 자리. 라벨은 구간 맞춤에 쓰지 않음(`6.1` ⊂ `6.10`). 실문서는 이 맥에 없어 합성 시험으로만 — 개발 스택에서 6.2 · 6.7.4 확인 남음.

## 2026-12-07 — 사용자 메뉴 배치 하위 메뉴

- `4b148b5a`의 긴 메뉴 굴리기(`overflow-y: auto` → x도 auto)가 바깥에 붙는 하위 메뉴를 잘랐다. 하위 메뉴를 품은 메뉴만 `Menu scroll={false}`(`data-scroll="off"`)로 굴리지 않게 — 긴 메뉴의 고침은 그대로. 스모크는 click이 상자를 굴려 누르므로 하위 메뉴 가운데 hit test로 본다.

## 2026-12-06 — v2 설명서 그림 장면

- 설명서 그림 장면을 시연 묶음(seed_v2_showcase, 제목으로 찾고 id는 API로) 기준 12장(Documents · Template 칩 · Assign · 추천 가리킴 · 찾기 · Batch · 보낸 카드 · 구조 고침 ⋯ · Preview · 바닥 시트 · Export · Admin Roles) 더하고 그림 줄 15개를 넣음 — 그림 파일은 지휘자가 뽑는다(그때까지 manual-content 그림 빠짐 검사만 실패). 글은 낡은 두 곳(세 단계가 아직 안 열렸다는 줄 · 축 거름 "업데이트에서 켜짐")과 Change summary `Revised`를 고침.

## 2026-12-06 — 그림 · 표 줄을 누르면 Preview가 그 자리로

- 사용자 요청: As-is 그림 줄 · 표 머리 줄, To-be 펼친 글의 그림 · 표 줄을 누르면 열린 Preview가 원본의 그 자리로(닫혀 있으면 줄 앞 표지가 열고 감). 자리는 서버가 읽을 때 셈(`tobe_places.find_line_place` — WI 바깥 표는 틀이라 표 줄 아님, 스키마 없음), 굴림은 따라가기의 lead를 다시 써 새 이펙트 없음.

## 2026-12-06 — v2 첫 정식 업데이트 전 문서 정리

- 끝난 설계 · 계획 17개(계획 7 · 설계 4 · v1.6.50 명세 폴더 · 2차 피드백 명세)를 지움. 아직 인용되는 결정(검토 U-a~U-h · 화면 UI-D1~D30 · 다듬기 · Justification/Change summary · To-be 구조 고침 불변식)은 제품 명세 §2.3으로 옮기고 코드 주석 · 문서 참조를 그 자리로 고침(git history가 보존).

## 2026-12-04 — 후속 B1 — To-be 두 반쪽 언어

- 세트 언어 판정을 `tobe_tree._pick_set_langs` 하나로. 짝은 글 먼저, 둘 다 en + 비율 차이 ≥ 20%p일 때만 가름(검토: 한 언어 WI 오기 짝이 조용히 en이 되지 않게 — 한 언어 배치면 WI 짝을 만들지 않음). 실자료 41개 숫자(0 · 0 · 5) · SOP-00088은 회사 PC에서.

## 2026-12-04 — 후속 B2 — 지운 Seed 답 되살리지 않음

- Seed 묶음에서 clear가 행을 실제로 지웠을 때만 `seed_clears`에 표시(보통 묶음 · 가져오기 자신의 지우기는 달지 않음), 다시 가져오기가 사람 행처럼 건너뜀, 저장 기록에 새로 단 표시만 적어 되돌리기가 그것만 걷음. 묶음 이벤트에서 찾는 길은 op 종류가 없어 버림.

## 2026-12-04 — 후속 B3 — As-is 손질 판 · 되돌리기

- 대기열이 손질의 `base_edit_id`를 줄에 설 때 고정하고 내 손질끼리만 이어받음(`advanceBases`), `asis_document` 409는 거절로(같은 판 대기 손질 `dropStaleBases`로 함께), bundle뿐인 409는 K1대로 이어 보냄. 서버 `begin_edit(only_own_last)`가 마지막 손질 주인을 판보다 먼저 봐 `undo_conflict` · `other_editor`. 검토 권함 둘(낡은 화면 Ctrl+Z가 기억을 잃음 · 줄줄이 거절) 반영.

## 2026-12-04 — 후속 B5 — WI 합친 머리 칸 기기

- `axis._read_tables`가 합친 머리(`_COMBINED_HEADER_RE`)를 머리로 보고 값을 `_split_maker_model` 한 곳에서 나눔 — 따로 칸일 때와 같은 (제조사, 모델) 쌍. 실제 값 모양은 이 맥에 없어 추정 규칙이고 회사 PC에서 확인.

## 2026-12-04 — 후속 B6 — 앱 로거 INFO

- `configure_timing_log`가 `app`에 INFO + StreamHandler를 한 번만, `app.timing`은 propagate False. `logger.info` 11곳 G10 감사 — 원문 · 참고 매핑표 글 · AI 원문 없음.

## 2026-12-04 — 후속 B8 — 같은 라벨 다음 행은 이어짐

- `_WiReader._last_line`(바로 앞 라벨 행)과 같은 라벨이면 앞 마디를 잇는다 — 단계 · Chapter · Key Point 행에서 초기화, 세로 병합 `_merged_until`은 그대로. 범용 규칙(U19), 특정 문서 · 그림 행을 겨냥하지 않음.

## 2026-12-04 — 후속 A1 — 묶음 지우기

- 기존 `DELETE /bundles/{id}`를 화면에 — 판정은 서버 값 `can_delete`(구성원 관리와 같은 근거). `bundle_id`가 있는 표가 모두 CASCADE인지 메타데이터를 훑는 시험, 집은 AI 작업 · AI 응답 중 묶음이 사라져도 실행기 정상, 예시 색인에서 빠짐을 시험.

## 2026-12-04 — 후속 B4 — 추천 점검 우선순위

- `AI_PRIORITY_EVAL = 9`(스키마 그대로, 실행기 ORDER BY priority, id), `run_eval`이 요청 id 하나. 500행 상한으로는 큰 점검이 목록을 차지해 `list_recent_requests`를 요청 50개 → 집계로(`json_array_length` — 칸이 postgres `json`이라 됨, jsonb로 바꾸면 깨짐). 검토 참고 — 여러 묶음 점검이 대표 묶음의 Assign 지문을 흔들던 것은 지문에서 rank_eval을 빼 고침.

## 2026-12-04 — 후속 A3 — Documents → Assign

- 시작 고름은 순수 함수 `assign-model.readStartView({group, doc})`(옛 `readStartPick` 대신), 굴림은 공용 훅 `use-scroll-into-view`가 `{selector, block}`을 받게 — 화면 파일에 effect를 더하지 않음. 페이지 전체는 밀리지 않음(1248 폭에서 잼).

## 2026-12-04 — 후속 A2 — 아이콘 Dismiss 되돌리기

- 상태 판정은 `icon_dictionary.restore_icon_kind` 하나(Restore · 템플릿 업로드가 함께). 묶음 후보의 Dismiss 표지 행(origin admin)은 Restore가 지워 Dismiss 전 그대로 돌아가고, 템플릿이 되살리면 origin template. 뺀 사람 · 날짜는 표지 행의 created_* — 템플릿 씨앗을 뺀 경우는 칸이 없어 보이지 않음(칸을 더하려면 Alembic).

## 2026-12-04 — 후속 B7 — Seed 작은 것

- 검토 2차 (2)~(6). 미리보기 응답에 `required_roles`(화면 사본 대신 — G15), Seeds 목록은 `listBundles` 실패해도 그대로 그림.

## 2026-12-04 — 후속 B7 — AI 색인 · 쌓기 경합

- 검토 1차 (2)(3)(4) · 2차 (7). 짓기 차례 `_BUILD_SEQ`, 쌓기는 묶음마다 프로세스 안 `asyncio.Lock`(단일 워커 전제 — 문서에 적음), 낡은 색인은 잠금 밖에서 `wait_for_rebuild()` 뒤 해시를 다시 냄(검토 막음: 처음 고침의 'pending만 답함'은 화면을 깨우는 길이 없어 멈췄다).

## 2026-12-04 — 후속 B7 — 검토 작은 것

- 검토 1차 (1)(5)(6) · 2차 (1)(8). revision 건너뜀은 `assign-model.hasRevisionGap`(안전망 — 내 쓰기만 보내면 거의 안 생김), 이름 셋을 동사로(`_build_layout_out` · `_build_target_set` · `find_top_k_indices`).

## 2026-12-04 — 스모크 줄 메뉴 흔들림

- `assign:` 'Shift range … Ctrl+Z' 단계가 dev에서도 4번에 1번 실패 — 메뉴가 첫 프레임에 숨긴 채 top 0에서 크기를 잰 뒤 자리를 잡는데 그 프레임을 쟀다. 보인 뒤에 재게 해 5/5 통과(기대 범위는 그대로).

## 2026-12-04 — 후속 A4 — Assign 원본 보기

- v1 그리개를 `components/original/` · `lib/original-*`로 옮김(거르기 함수는 한 글자도 안 바뀜 — 그림자 뿌리 · 링크 · 외부 자원 · EMF 5초), 자리는 `/asis` 줄의 `xml_path`, 번호는 그 줄의 `number`만(판정 새로 없음). 그리개는 `import()`로만(`source-rules` 검사 새로). To-be 따라가기는 없음(To-be 줄에 xml_path 없음). 검토 권함(좁은 화면 `/`가 숨은 검색 칸에 초점) 반영. 최악 합성 문서(382줄 · 30쪽) 첫 그림 0.6초, 원본을 연 채 J 3~7ms.

## 2026-12-04 — 후속 수정 14가지 끝

- 검토 수정안의 B1~B8 · C1 · C2 · A1~A4를 브랜치 16개로 dev에(v2.0.10 ~ v2.0.25). 마지막 검증 FULL 스모크 290 · 감사 셋 통과. 사람이 볼 것은 확인판(할 일 문서 머리)과 장부 "아침에 볼 것".

## 2026-12-04 — 후속 수정 확인판을 그림으로

- 확인판을 항목마다 원본 문서 모양(표지 판 번호 · 한/영 반쪽 · 라벨을 되적은 단계 표 · 합친 장비 머리 칸 · 병합 칸)과 앱 화면의 "지금 ↔ 고친 뒤" 움직임 · 칠로 다시 그림(사용자 요청). 저장소에 사본 `docs/qa/2026-12-04-v2-fix-checks.html`(회사 PC에서 git pull 뒤 브라우저로 열어 보기만 — 체크 저장은 아티팩트).

## 2026-12-04 — v2 재구성 dev로 마무리

- 사용자 결정: 운영(N14)으로 가지 않고 v2.0.25에서 이번 재구성을 닫는다. 다음은 UI 개선 · 기능 확장(v1 편의 기능을 번호 묶음 → 섹션 꼴로) — 장부 "사용자 답" · 할 일 문서 5절.

## 2026-12-04 — 열린 물음 둘 닫음

- 사용자가 추천으로 정하라고 맡김: 참고 매핑표에 없는 묶음 안 줄은 묶음 답을 물려받는 지금대로, 추천 점검 범위(Seed + 내가 여는 묶음)도 지금대로(새 권한 없음). 원본 보기 '문서를 오가며' 버그는 합성 자료로 재현 안 됨 — 실제 문서 증상을 받아 다음에 잡는다.

## 2026-12-04 — 원본 보기 A → B → A 멈춤 (v2.0.26)

- 다른 세션의 UI 조사(F1)가 원인을 찾았다: `use-original-render`의 "다 그렸음" 표지(`doneRef`)가 host에서 그림이 바뀐 뒤에도 남아, 돌아온 문서를 그렸다고 보고 아무것도 하지 않았다. 새 그리기를 시작하는 순간(host에 다른 뿌리가 붙는 때) 표지를 지운다. 시험 셋(다 그리기 전 · 실패 뒤 · 원본 없음)이 고치기 전에 실패하는 것을 확인했다.

## 2026-12-04 — 원본 보기 같은 문서 다시 그림 (v2.0.27)

- UI 조사 F2: 따라가기 이펙트가 문서 id · 쪽 수만 보고 있어 같은 문서를 새 DOM으로 다시 그려도 돌지 않았다. 그리기 횟수(`drawn`)를 상태에 두고 두 이펙트가 함께 본다(이펙트 수 그대로).

## 2026-12-04 — Also가 앞 묶음에서 고른 섹션으로 보내던 것 (v2.0.28)

- UI 조사 F4: Enter는 '지금 고름에서 고른 섹션'만 쓰는데 Also는 고른 섹션을 그대로 썼다 — 같은 규칙을 `assign-model` `pickAlsoTarget`으로 두고 단추 켜짐도 그것을 본다. 줄 메뉴의 Also는 그 줄을 콕 집어 고르는 길이라 그대로.

## 2026-12-05 — v2 UI 개편 장부와 시안 사본

- 층 쌓기 시안 최종본(아티팩트 8판)을 정답 그림으로 저장소에 사본을 두고(`docs/design/2026-12-05-v2-ui-base.html`), 결정 D1~D30과 스텝 U1~U13을 새 장부 `2026-12-05-v2-ui-ledger.md`에 담았다. 워크트리가 이 커밋에서 갈라져야 하위 에이전트가 장부와 시안을 읽는다.

## 2026-12-05 — U12 Bundle 카드 (v2 UI 개편)

- 장부 D28: 목록을 카드형 기본으로, 목록형(☰)은 지금 표 그대로. 카드의 멤버 이름이 목록 API에 없어 `member_names`를 더했다(질의 하나 · owner 먼저 → login_id, 기존 필드 그대로, 스키마 없음). 검토 권함(진행 수 mono · 순서 시험)을 반영.

## 2026-12-05 — U11 편집 칸 · 문서 줄 (v2 UI 개편)

- 장부 D26 · D27: 공용 `EditText`(+ `MultiSelect appearance="field"`)로 Icons 이름과 Plant · Instrument를 고친다. Plant가 필수로 보이지 않게 주황 경고를 흐린 안내로 내렸다(사람이 빈 목록을 저장한 것만 Common — `isCommonChosen`, 띠의 수는 서버 값 그대로). 열 폭은 시안 128 · 148, 줄 끝 단추 칸은 단추 넷이 들어가는 136 고정(시안 auto — 열이 줄마다 같은 자리여야 해서).

## 2026-12-05 — U1 Tree 줄 부품 (v2 UI 개편)

- 장부 D3~D10: 공용 `ui/tree-row.tsx` + `tree-row.css`(토큰 `--row-hover` 라이트 #eceef1 · 다크 #272c34, 시안 값). As-is 깊이는 묶음 열쇠의 앞마디 관계를 화면 lib(`lib/tree-model.ts`)에서 센다 — 백엔드에 묶음 위계 판정이 없고 들여쓰기에만 쓰는 보이기 계산이라(검토 확인), U13도 이 함수를 쓴다. 칩 차례는 `assign-model`, 값은 서버 상태 그대로(Target removed 자리는 U10까지 비어 있음).
- 스모크: 갓 보낸 묶음은 바뀐 글 + 요약 없음이라 D8 차례상 첫 칩이 No summary — 첫 칩에 `data-tones`(줄의 칩 전부)를 달아 같은 단언을 그것으로 읽게 옮겼다(사용자 결정 D8). 검토에서 나온 다음 미배정이 접힌 곳을 건너뛰던 것 · To-be Chapter 글을 볼 길이 없던 것(→ / ←를 마지막으로 고른 To-be 마디에도, D30 같은 경험으로 가정) · +n 팝오버가 아래 줄 +n을 덮던 것(칩 왼쪽 · 줄 위 맞춤, 호버로 연 것은 떠나고 0.12초 뒤 닫힘)을 고쳤다.

## 2026-12-05 — U2 Assign 배치 B · 폭 단계 (v2 UI 개편)

- 장부 D1 · D2 · D12 · D15 · D16 · D17 · D18 · D30: 폭 단계 lib 하나(1080 · 2240 · 2560)와 글쇠 S · O · ]를 `assign-keys` 표에. 2240+는 zoom이 아니라 글자 토큰 +1px · `--row` 30(모든 화면). 선 띠 · 찾기 줄은 자리만(U3 · U4), ⧉ · ▥는 U6로. 스모크 "under 1180px …"는 자리 바꾸기가 없어져 "at 1100px both Trees …"로 단언을 뒤집었다(D12, 4 → 5 check). 감사 둘을 다섯 폭(+ 2880 가운데 확인)으로.
- 검토 막음(저장 폭 없을 때 경계가 끄는 동안 따라오지 않음) · 긴 제목에서 사유 단추 넘침 · 1728/1920 띠 두 줄(안내를 짧은 글 + 툴팁으로, Paragraph Excel을 Tree 머리로, 넓은 꼴 문턱 본문 1560px) · Admin 역할 1080 겹침을 고쳤다. 거름 칩 수(보여 줄 묶음 수)와 서버 진행 수가 다를 수 있음은 설명서에 적음.

## 2026-12-05 — U3 연결선 · To-be 흐림 (v2 UI 개편)

- 장부 D11 · D13: 무엇을 잇고 밝힐지는 `lib/link-lines.ts` 하나(서버가 준 보낸 곳 · 추천으로 화면이 계산), 선 띠는 SVG 하나 + rAF로 끝 줄만 잰다. 검토 반영: 따라 굴리기가 사람이 굴린 자리를 빼앗지 않게(`stepFollow`), 붙여 그린 줄 수가 커서마다 줄지 않게(`use-progressive-list`), 추천이 없으면 흐리지 않게(G16 — 지휘자 결정). 스모크 거짓 실패는 BASE_URL 없이 3777(다른 워크트리 서버)로 간 탓이었다.

## 2026-12-05 — U8 바닥 시트 (v2 UI 개편)

- 장부 D23: 시트 판정 · 높이는 `lib/bottom-sheet-model.ts`, 글쇠는 `lib/use-bottom-sheet.ts`(창 capture, 길게/짧게는 keyup까지). Result preview는 Export 미리보기 응답을 문서로 거르기만(Export와 같은 `SheetPreview`). 검토 막음(시트가 덮은 아래에서 커서 줄이 가려짐 — Tree 본문에 `scroll-padding-bottom`)과 500행 한계(서버 `limit_window`를 `around_group` 인자로 열기, 없으면 응답 그대로)를 고쳤다. 장부에 없는 동작 둘(Match를 보다 M = 닫힘 · Space 누르는 동안 M/탭 = 열어 둠)은 설명서에 적고 그대로 둠.

## 2026-12-05 — U5 Send 인스펙터 · 추천 (v2 UI 개편)

- 장부 D18 · D19 · D20: 가리키기 규칙 · 늦춤은 `lib/suggest-model.ts` 하나, 같은 후보는 번호가 아니라 node id로 본다(AI 순위로 차례가 바뀐 뒤 같은 번호는 새 카드를 가리킬 뿐). 검토 반영: 보낸 뒤 가리킴 풀기(줄 · Also 뒤 첫 누르기가 바로 보내던 것), Tree에 `pointedNodeId`를 고른 섹션과 따로, 줄을 고르면 줄 상태 알약, 묶음 글은 앞 20줄. U3 · U8과 합치며 가리킨 추천 선은 진한 실선(`pt`, 사람이 가리켰을 때만), 가리킨 굴림이 따라 굴리기를 이긴다. 처음 상태(가리키기 전)에는 나무를 펼치지 않음(지휘자 결정).

## 2026-12-05 — U10 Target removed (v2 UI 개편)

- 장부 D25: 판정은 `mapping_rules.find_target_removal` 하나(서버), 저장은 `document.delete` 기록 payload의 `removed_sources` · `document_name`뿐(Alembic 없음). 검토 반영: "지금 행이 없는 대상"이 아니라 "지운 뒤로 손대지 않은 대상"으로 — 새로 보낸 뒤 Clear해도 몇 달 전 까닭이 다시 뜨지 않게(대상 열쇠 단위). 지우기 창 매핑 수 스모크 단언이 파일 이름의 1로 늘 통과하던 것을 고침. 남은 걱정: 지우기 기록이 있는 묶음은 그 뒤 저장 기록 payload를 읽을 때마다 훑는다(쓰기가 수천 번 쌓이면 무거워질 수 있음).

## 2026-12-05 — U6 Preview 위아래 · 창 · 옆 칸 (v2 UI 개편)

- 장부 D21 · D30: 보기 차례 · 자리 · 2240 경계 · 창 한계는 `lib/preview-model.ts`, 기억은 `lib/preview-layout.ts`, 끌기는 `lib/use-pointer-drag.ts`. 원본 그리개는 늘 한 자리(옮기면 다 그린 원본을 옮겨 붙임, 다시 그리지 않음). 검토 반영: To-be 판 머리는 고른 마디 → 보낸 곳 → 가리킨 추천(사람이 두 번 누른 것이 이김 — 지휘자 결정), O 반복 무시, 좁은 단계 탭 줄 넘침(보기 고르기를 뺌 + 1100 스모크 좌표 단언), 옆 칸 끄면 접힌 칸 폄.

## 2026-12-05 — U4 찾기 줄 · 거름 보기 (v2 UI 개편)

- 장부 D14 · D15: 맞춤은 `lib/tree-search.ts` 하나(두 Tree 공용), 거름 계획은 `tree-model.planFilterView` 하나, 상태 거름 + 찾기는 `assign-model.findAsisMatches` 하나(옛 `filterGroupEntries` 사본 지움), 입력은 `useDeferredValue`. 검토 막음 반영: 조상 줄이 J/K · Shift 범위에 끼어 안 보이게 고른 채 Enter로 덮어쓰던 것(order에서 뺌 + 고른 표시가 톤을 이김). 화면 확인에서 본 것: 본문에서만 맞은 줄이 칠 없이 서던 것 → in text 꼬리표, 1080 머리 수 잘림 → `5 / 23`.

## 2026-12-05 — U13 Export 남은 일 (v2 UI 개편)

- 장부 D29: 줄 재료는 서버가 항목마다 묶음 목록(`UnresolvedItem.groups`, 항목마다 앞 200개 + `groups_truncated`)을 보내고 화면은 `export-model.buildRemainingModel`로 position 차례로 합치기만(수를 다시 세지 않음). 줄 제목은 Assign As-is 줄과 같은 `asis.build_heading_text`(번호가 두 번 보이던 것 고침). 게이트에서 응답을 통째 비교하던 `test_paragraph_excel` 하나가 깨져 필드 추가로 고침. Target removed는 Export 응답에 없어 넣지 않음.

## 2026-12-05 — 초점 테 조각 고침 (v2 UI 개편 중 화면 확인)

- U4 · U6 화면 확인에서 본 것: Tree 목록 칸의 2px 안쪽 테를 position: relative 줄들이 덮어 조각만 보였다(U2 이후 dev에도 있음). 칸에 커서 · 고른 줄이 있으면 칸 테를 끄고 그 줄에 테(없으면 칸 테 그대로).

## 2026-12-05 — U7 Preview To-be 원본 (v2 UI 개편)

- 장부 D22 · A4: To-be 섹션 → 원본 자리는 읽을 때 서버가 셈(`app/sop/tobe_places.py`, `/tobe` 응답이 최악 문서에서 이미 1.28MB라 따로 받음), 화면은 `lib/tobe-original-model.ts` · `use-tobe-places.ts`로 서버 값을 옮기기만. 검토 반영: 그려 둔 원본 캐시를 판마다 따로(To-be가 As-is 큰 원본을 밀어내 다시 그리던 것), 사람이 가리킨 추천이면 보낸 묶음이어도 종이가 그 섹션으로(시안 3-4, 사람이 나중에 한 것이 이긴다 — 지휘자 결정), 스모크가 칠한 글을 보낸 마디 글과 대조. 머리 칸 어림(첫 줄 앞 3블록)은 합성 문서로만 확인 — 실제 WI의 자동 번호 라벨만 있는 머리는 줄만 칠한다.

## 2026-12-05 — U9 호버로 이어진 곳 짚기 (v2 UI 개편)

- 장부 D24 hv1~hv8: 무엇을 짚을지는 `lib/hover-links.ts` `planHoverLinks` 하나(서버가 푼 보낸 곳만), 짚기 · 머묾은 배정 판 뿌리의 위임 훅 `lib/use-hover-links.ts` 하나(`data-hv`), U3 회색 점선도 같은 계획으로 합침. 검토 반영: 칩 위에서 회색 점선이 사라지던 것, 시트가 열려도 판 밖 수를 다시 재지 않던 것, 사라진 카드의 초점 짚기가 남던 것, 글자를 끌어 고른 뒤 종이 누르기가 커서를 옮기던 것. 줄인 범위(가정): hv4 Preview To-be 판은 호버로 따라가지 않음(U7의 사람이 가리킨 추천은 따라감) · hv7 칩 누르기 = 줄 고르기로 갈음 · hv8 레일 수 없음 → 진행 수 · 거름 칩 툴팁.

## 2026-12-05 — v2 UI 개편 U1~U13 끝 · 마지막 검증

- 장부 2026-12-05-v2-ui-ledger U1~U13을 dev v2.0.29~v2.0.42로 합쳤다(지휘 세션 + 스텝마다 하위 에이전트, 합치기 전 검토 · 게이트 · 고친 화면 스모크). 마지막 검증은 새 워크트리에서: pytest 1827 · vitest 1049 · build, 스모크 FULL=1 424/424 + 가짜 AI 23/23, 대비 · 배치 · 겹침(라이트 · 다크 · LONG) 초록. 겹침 감사가 스크롤 칸 밖으로 잘린 단추 · 입력 칸을 겹침으로 잡던 거짓 실패를 글자와 같은 잘림 규칙으로 고쳤다(U5 인스펙터 뒤 To-be 문서 거름이 단추 아래로 굴러 내려간 자리). 교훈: 스모크 · 감사는 BASE_URL을 꼭 준다(없으면 3777 — 다른 워크트리 서버를 시험해 거짓 실패가 났다).

## 2026-12-05 — v2 UI 다듬기 장부(사용자 피드백 7)

- 앞 장부 지휘자 가정 8개는 사용자 답 "이대로". 로컬 복잡 묶음(As-is 9 · To-be 9, Claude 중계)으로 써 본 피드백 7(Shift 고르기 · 선 톤 · 자동 펼침 · AI 기다림 · 하위 항목 선 · 번호 튐 찾기 · F 찾기)을 `2026-12-05-v2-ui-polish-ledger.md` P1~P7로 — 요청 원문과 지휘자 해석을 함께 적어 해석을 사용자가 확인할 수 있게.

## 2026-12-05 — P1 Shift · Ctrl 누르기는 고르기만 (v2 UI 다듬기)

- Tree 줄은 끌기 상자가 아니라 box-drag 막음이 닿지 않았다 — 줄 onMouseDown에서 수정 키 누름의 기본 동작(범위 칠)을 막고 초점은 목록으로 직접 옮긴다(`preventModifierSelect`). 끌기 상자 쪽도 Shift 누름은 끌기 시작 안 함.

## 2026-12-05 — P7 F 찾기 · 맞는 것 없는 문서는 이름만 (v2 UI 다듬기)

- F는 → · ←와 같은 "마지막으로 고른 Tree" 규칙으로 줄을 고르고, 넣을 글은 `pickSearchSeed` 하나(번호 뗀 제목, 없으면 번호). 맞는 것 없는 문서는 `isEmptyFilterDocument`(두 Tree 공통)로 이름 줄만 — 커서 · 고른 마디를 품은 문서는 그 줄이 남는다(U4).

## 2026-12-05 — P4 AI 순위 기다림 (v2 UI 다듬기)

- 응답의 ai.state는 묶음 100개 덩이 전체 값이라 "이 묶음이 기다리는가"를 몰라 서버가 묶음마다 `ai_pending`을 보낸다(G15, 더하기만). 기다림 판정 `isAiRankWaiting` · 막는 글쇠 `isHeldWhileAiRanks` 한 곳씩, 상한 20초(서버 AI 시간 초과 60초보다 짧게, 지휘자 확인 대기).

## 2026-12-05 — P6 번호 튐 찾아가기 (v2 UI 다듬기)

- 판정은 서버의 `group.breaks` · `prev_key`만 읽는다(G15, backend 변경 없음). 거름 보기는 U4 것을 그대로 써서 j/k가 번호 튐 사이만 옮긴다. 가장 좁은 폭(본문 1152 아래)에서는 칩을 숨기고 띠 알림이 같은 일을 한다.

## 2026-12-05 — P3 자동 펼침 · 내용 열기 · 아코디언 (v2 UI 다듬기)

- 트리는 처음부터 펼쳐져 있어 자손 펼침(`unfoldSubtree`)만으로는 달라지는 게 없어, "내용 확인이 쉽게"를 따라 고른 줄의 내용도 연다 — 저절로 연 것과 사람이 연 것은 `lib/lines-open.ts` 한 곳에서 가른다. 움직임은 `use-tree-fold-motion`(보이는 줄 최대 48줄), 접기는 움직임 뒤에 상태가 바뀌어 접기 직후 개수를 보는 스모크는 다시 읽게.

## 2026-12-05 — P2 · P5 선 톤 · 하위 항목 선택 톤 (v2 UI 다듬기)

- 선 톤 판정 `readLinkTone`, 조상 판정 `listSelectedAncestors` 한 곳씩. 선 끝은 이미 정말 숨은 경우(사람이 접음 · 빈 문서 · 거름)에만 머리 · 틈에 붙고 있었다 — 그 대신 `scrollTobeTo`가 틈 열쇠를 문서 머리로 읽던 버그를 고쳤다. WI 단계는 거의 Chapter 아래라 WI로 가는 선은 대부분 하위 색이 된다.

## 2026-12-05 — P8 줄에서 나가는 선 · 묶음 조상 톤 (v2 UI 다듬기 후속)

- 사용자가 P5 "하위 항목끼리 연결"의 원뜻(묶음 안 한 문장만 다른 섹션에 보내면 선은 그 문장 줄에서)을 다시 말해 줌 — 서버 line_targets를 읽는 lib 함수 listSentOrigins 하나로 시작 줄을 정하고, 줄이 그려지지 않으면 묶음 줄로 옮긴다. backend 변경 없음.
- 줄을 고르면 그 묶음 줄도 조상 톤(listAsisSelectedAncestors) — P2·P5 가정을 사용자 승인으로 뒤집음.

## 2026-12-06 — P10 F로 고른 문단 줄 글 찾기 (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: 문단 줄을 고르고 F를 누르면 묶음 제목이 아니라 그 줄 글이 찾기 칸에 — readFindLineSeed · clipSearchSeed 한 곳에서, 여럿 고르면 초점 줄.

## 2026-12-06 — P9 저장 선 실선 · Enter 선 흐르는 점선 (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: 저장된 연결은 실선(가이드보다 한 단계 진하게), 흐르는 점선은 Enter가 보낼 곳으로 · 새 보라 톤. Enter 대상은 assign-model.pickEnterTarget 한 곳을 Enter 처리와 선 계산이 함께 읽는다.
- 지휘자 보탬: 줄을 골랐으면 Enter가 그 줄만 보내므로 Enter 선도 고른 줄에서 나간다(P8 규칙과 같게).

## 2026-12-06 — P12 줄 칩 짧게 · 따르는 줄 흐리게 · Compare (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: "from group" 칩이 길어 오히려 읽기 어려움 — 물려받은 줄은 opacity .7 + 아이콘 칩(툴팁에 대상), 자기 대상 칩은 마지막 마디 라벨만. 판정은 기존 칩 값 그대로.

## 2026-12-06 — P11 회색 선 · 테마색 Enter 선 · 줄 곁 ↑↓ 칩 (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: 점선이 촘촘하고 색이 많다 — 저장 실선 ink-3 · 추천 점선 그 70%(둥근 점 0.5/8), 하위 항목은 저채도 차가운 회색, Enter 선 accent. ↑n/↓n은 placeLinkChips로 선이 나가는 줄 바로 위 · 아래(띠 안에 붙듦). A/B안은 사용자 "이대로".

## 2026-12-06 — P13 저장된 묶음 추천은 단추로 (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: 이미 확정된 묶음에 추천 점선을 계속 그리지 말고 오른쪽 칸 추천 받기로 — suggest-model.isSuggestAuto 등 한 곳에서, 보낸 묶음은 옆 묶음 덩이 요청에서도 뺌(서버는 원래 보낸 묶음에 AI를 부르지 않음). backend 변경 없음.

## 2026-12-06 — P14 Enter 뒤 확정 표시 · 부드럽게 다음 묶음 (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: 확정되고 넘어갔다는 느낌 — lib/advance-motion.ts(시간 · 머무는 동안 글쇠 판정) + use-advance-motion.ts(타이머) 한 곳. 머무는 동안 다시 Enter · 숫자 · D · N은 넘어가기만 하고 버림(두 번 보내기 방지).
- 지휘자: 보드 시험의 실시간 머묾(20~40ms) · arrive(180ms)가 전체 실행에서 흔들려 넉넉히, 추천 받기 스모크는 넘어간 뒤 돌아오게.

## 2026-12-06 — P15 AI 기다리는 동안 고른 섹션 선 바로 (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: Enter로 넘어간 뒤 섹션을 누르면 선이 AI 순위가 와야(약 6초) 보였다 — 기다리는 동안은 사람이 고른 섹션의 선을 흐르지 않는 held 선으로 바로 긋는다. Enter 막기(P4)는 그대로.

## 2026-12-06 — P16 AI 기다리는 동안 고른 섹션은 Enter (v2 UI 다듬기 후속)

- 사용자 질문 "엔터를 풀면 문제가 될까?" — 첫 추천으로 갈 Enter는 AI가 순서를 바꿀 수 있어 막고, 사람이 고른 섹션은 AI와 상관없어 연다(사용자 "둘다 진행"). pickEnterTarget 한 곳, isHeldWhileAiRanks는 1·2·3만. P15 held 선은 지움.

## 2026-12-06 — P17 As-is 찾기 문단 칠 (v2 UI 다듬기 후속)

- 로컬에서 써 본 사용자 요청: 문단 수준 검색이 칠이 없어 안 되는 것처럼 보임 — haystack은 문단 글까지인데 칠은 머리만이었다. findGroupLineHits(판정) · planShownLines(그릴 줄) 한 곳씩, 열림 상태는 건드리지 않음. To-be 문단 검색은 설계(결정 페이지)로.

## 2026-12-06 — P18 Batch 탭 — 같은 글 묶음 일괄 보내기 (v2 UI 다듬기 후속)

- 사용자 요청 "완전히 같은 문단구조는 일괄로 + 가벼운 결과보고 대시보드를 우측에" → 확인 "섹션 단위, 글자까지 같은 것", "오른쪽 새 탭". 판정 exact_match.py 하나(머리 줄 빼고 normalize_identity, 섹션 하나일 때만), 보내기는 새 경로 POST /exact-matches/send(묶음 잠금 · 다시 판정 · 한 revision — 기존 저장은 10건씩 나뉘어 되돌리기가 여러 번이라).

## 2026-12-06 — P19 To-be 구조 바로잡기 (모음 feat/tobe-edit)

- 사용자 결정 2026-12-06: To-be 문단 매핑은 v1로 돌아가는 것 같아 범위를 좁혀 "구조가 잘못 읽힌 것만, 원본 다시 올리기 없이". 0013(더하기만) · tobe_edit.py 한 길(asis_edit 꼴) · 숨긴 마디는 tobe_live.select_live_nodes 한 곳(소스 검사) · 판정은 tobe_structure(can_demote · edge · can_promote). 합치기 매핑은 앞 섹션으로 + confirm(Q1 추천안).
- 스텝마다 검토: 서버 5건(As-is 되돌리기와 겹칠 때 매핑 유실 → 409 · 추천 색인 열쇠 · 합치기 되돌리기 대조 · 빈 섹션 금지), 화면 4건(⋯ 글쇠 삼킴 · 문서 머리 button 회귀 · 사라진 고름 · 서버 can_promote). 두 언어 문서는 출력 언어 줄만 고침(한계로 문서화).

## 2026-12-06 — P20 To-be 문단 찾기 · 찾는 동안 선 (v2 UI 다듬기 후속)

- 사용자: "To-Be는 여전히 문단 하이라이트 안 됨 · 검색 중 추천 선이 문단 제목으로 가 인식을 방해". 새 읽기 GET /tobe/lines(출력 언어, 숨긴 마디 거름)를 찾기 시작 때 한 번 받아 As-is와 같은 judgeLineHits로 판정. 찾는 동안 선은 planLinkPaint에 걸린 섹션 집합을 넣어 저장 · Enter · 추천 · 호버 모두 거름.

## 2026-12-06 — 시연 시드 seed_v2_showcase

- 사용자 요청 "로컬 DB를 지우고 배치 · 검색 · 트리 수준 조절을 시험할 데모 DB로": 데모 시드(스모크 전제)는 그대로 두고 따로 시연 묶음 하나 — As-is · To-be가 같은 글 상수를 써 Batch 후보 수를 설계로 정하고, 잘못 읽힌 To-be 세 곳을 넣었다. 숫자는 앱 판정 함수로 셈해 찍고 시험이 범위를 본다(As-is 묶음 깊이는 세 마디 상수라 4~5단은 To-be만).


## 2026-12-06 — Justification · Change summary 1 서버 (모음 feat/justification)

- 사용자 결정 2026-12-06: Change summary는 사람이 쓰지 않고 기계가 As-is 글과 섹션 글을 견준 결과 전체(빠짐 빨강 취소선 · 더함 초록)를 읽을 때 계산(`change_summary.build_change_segments` — N10 줄 맞추기 · 정규화 재사용, 문단 안은 낱말 · 한글 어절은 글자), Excel 칸은 CellRichText · 미리보기는 같은 조각 `segments`. Justification 열은 행의 사람 사유만(묶음 사유는 Info에만), 사유 고유값 목록 · 일괄 바꾸기 API(apply_mapping_ops 한 번 · Ctrl+Z 한 번), 남은 일 `changedNoSummary` → `changedNoJustification`.
- 가정: 쓰기 API의 `change_summary`는 받아도 무시(옛 화면 호환), 같은 사유 판정은 앞뒤 공백만. 시드는 스텝 2에서 행 사유를 그대로 저장하게 고침(기본 사유와 같아도).
- 스텝 2 화면: Assign 입력은 사유 하나(Change summary 칸 없앰, 다시 쓰기 = 이 Bundle 사유 + 공용 목록, 고르면 글 복사), Batch 탭에 사유 갈래(고유값 · 정렬 · 거름 · 고치면 같은 글 행 전부를 쓰기 줄 `justification_replace` 한 번 — Ctrl+Z 한 번), Export · 바닥 시트 미리보기는 서버 조각을 빨강 취소선 · 초록으로, "No summary" → "No justification".
- 화면 검토 지적: 사유 칸 셋을 줄 수대로 자라는 textarea(`JustificationText` — Enter 저장 · Shift+Enter 줄바꿈, 여러 줄 사유가 붙어 저장되던 것), Enter · 고르기 뒤 떠나기 저장 한 번만, 사유 목록 · 결과 줄을 매핑 revision에 맞춤, 확인 줄은 다시 받은 행 수, 같은 글 판정 사본(trim 비교) 걷고 단추는 늘 켜 서버 결과를 따름(G15).

## 2026-12-06 — Batch 줄의 To-be 펼침 · Unassign / Mark Deleted 구분 · 찾기 결과 없음 (fix/assign-batch-focus-labels-empty)

- 사용자 요청 셋: Batch 줄을 누르면 To-be 섹션도 펼쳐 굴려 보이고(고르지는 않음), 판단 단추 "지우기"를 **Unassign · 배정 풀기**(링크 끊기 아이콘) · "Deleted"를 **Mark Deleted · Deleted로 표시**로 갈라 툴팁에 무엇이 저장되는지 적음(Excel · 칩의 Deleted는 그대로).
- 찾는 글에 맞은 것이 없는 Tree 칸은 이름 줄 대신 결과 없음 빈 상태(**Clear find**), 찾기 전 To-be 고름이 찾기에 걸리지 않으면 찾는 동안 없는 것(`readFoundPick` — 선 거름과 같은 `tobeHitIds`, 찾기를 지우면 돌아옴).

## 2026-12-06 — P21 Batch 펼침 · 배정 풀기/Deleted로 표시 · 찾기 결과 없음 (v2 UI 다듬기 후속)

- 사용자: Batch 줄 누르면 To-be는 안 펴짐 · 지우기와 Deleted가 헷갈림 · 결과 없을 때 마지막 고른 To-be가 살아 있어 헷갈림. revealTobeNode 재사용, 숨긴 고름은 readFoundPick 한 곳(P20 찾기 걸린 섹션 집합)에서 빼고 값은 남김. 저장된 선 톤 스모크는 떨어진 path를 읽던 흔들림(두 번째)이라 한 틱 안에서 읽게 고침.

## 2026-12-06 — P22 추천 카드 누르면 섹션 펼침 (v2 UI 다듬기 후속)

- 사용자: "AI 추천을 눌러도 해당 섹션의 아래 문단이 열려야 · 포커싱도 AI 추천으로". pointAt이 Batch와 같은 revealInTobe를 부름, 찾기로 숨긴 섹션은 펼치지 않음. PROGRESS가 40,000바이트 상한을 넘어 12-04 이전 항목을 아카이브로 옮김.

## 2026-12-06 — 찾기 Similar (feat/find-similar)

- 사용자 결정: 거의 같은 뜻의 줄(「에탄올 70%로 닦는다」 ↔ 「…문지른다」)을 Exact · In order 뒤 셋째 종류 Similar로, 결과 앞에 ≈ 표지. 영어 3낱말 · 한국어 2어절 이상일 때만(표현 단위가 달라 기준을 나눔), 한국어 글자 2-gram · 영어 낱말 + 3-gram 60% 이상이 한 줄에 — 같은 matchSearch에 더해 줄 단위(pieces)로 보고 조각 집합은 글마다 캐시.

## 2026-12-06 — P23 찾기 Similar (v2 UI 다듬기 후속)

- 사용자: 긴 찾는 글은 그대로 쓰면 거의 같은 뜻의 줄을 놓친다 — AI 대신 글자 조각 겹침(추천 엔진과 같은 생각)으로 셋째 종류 Similar, 판정은 matchSearch 한 벌. 기준은 "3단어, 영어와 한글은 다르게" → 영어 3낱말 · 한국어 2어절(가정). 시연 시드에 짝 한 쌍.

## 2026-12-06 — P24 Justification · Change summary 재구성 (모음 feat/justification)

- 사용자: Change summary는 코드가 Compare 내용으로(빨강 · 초록), Justification은 사람이 쓰는 사유 · v1처럼 다시 쓰기 · 묶음 단위 · 글 자체로 이어 일괄 바꾸기(오름 · 내림 고유값 목록). 서버(계산 · replace API) → 화면 → 검토 두 번(남의 글 실림 · 성능 · 맺기 순서 · 줄바꿈 · 여러 줄 사유 등 12건) 고침. mappings.change_summary는 쓰지 않음(Alembic 없음).

## 2026-12-06 — To-be 펼침 굴림 자리 (fix/tobe-reveal-center)

- 사용자: 추천을 누르면 섹션이 판 끝에 겨우 걸려 아래 펼친 내용이 안 보임 → revealInTobe(추천 · 1/2/3 · ↑↓ · Batch 줄)가 머리를 판 40%에, 내용이 잘리면 끝이 보이게 올리고 판보다 길면 문서 머리 밑에(판정 `link-lines.planRevealScroll` 하나, 이미 15~45% 안이고 다 보이면 그대로). 내용 받기 · 아코디언 동안 기존 `useScrollIntoView` 안에서 다시 맞추고 사람 입력이면 멈춤.

## 2026-12-06 — P25 추천으로 펼친 섹션을 판 가운데쯤에 (v2 UI 다듬기 후속)

- 사용자: 추천을 눌러도 화면 끝에 겨우 걸려 아코디언 내용이 안 보임 → 머리를 판 40%에(planRevealScroll 하나, 굴림은 use-scroll-into-view의 block "reveal" — 새 effect 없음, 받아 온 내용 · 펼침 뒤 다시 맞추고 사람 조작 · 3초에 멈춤).

## 2026-12-06 — Change summary 앞뒤 두 낱말 (fix/change-summary-ellipsis)

- 사용자: 바뀌지 않은 글을 다 쓰지 말고 바뀐 곳 앞뒤 2낱말만, 나머지는 "…". `change_summary.shorten_segments` 하나가 같음 조각만 줄여 Excel · 미리보기 · 칸 글이 같은 결과(새 조각 갈래 없음). 낱말은 띄어 쓴 덩어리로 셈 — 낱말 차이 토큰은 마침표 하나도 낱말이라 `Wear gloves.`가 `Wear gloves…`가 되어서.

## 2026-12-06 — P26 Change summary 앞뒤 두 낱말 (v2 UI 다듬기 후속)

- 사용자: 바뀌지 않은 글은 다 쓰지 말고 앞뒤 2개 정도만, 나머지는 …. 판정은 change_summary.shorten_segments 한 곳, 생략 표지는 같음 조각 안의 "…"(계약 그대로). 낱말은 띄어 쓴 덩어리로 셈(마침표가 낱말로 세지지 않게).

## 2026-12-06 — v2.0.67 정식 업데이트 준비 (v2 첫 운영)

- CHANGELOG에 `## v2.0.67` 제목 · 배포 메모(**운영 DB 비우기 · 0011이 ai_jobs rank_eval 행 지움**) · 검증 결과, 설명서 머리 2.0.67, 루트 CLAUDE.md 상태 줄 · README 현재 버전. 끝난 v2 설계 · 계획은 앞 커밋에서 지우고 결정은 제품 명세 §2.3으로 흡수.

## 2026-12-06 — 추천으로 펼친 섹션 굴림을 부드럽게 (fix/tobe-reveal-smooth)

- 사용자: 40% 자리는 맞고 바로 옮기지 말고 부드럽게. followReveal이 매번 지금 scrollTop · 줄 자리로 목표를 새로 재니 다시 맞출 때의 scrollTo(smooth)가 목표만 바꾼다 — 움직임 줄이기면 바로.

## 2026-12-06 — v2.0.69 정식 업데이트 (설명서 그림 · 그림/표 줄 → Preview)

- 사용자 승인으로 v2.0.68 바로 뒤 v2.0.69를 main에. CHANGELOG가 상한을 넘어 v1.6.50 항목을 아카이브로 옮김. v2.0.68이 운영에 아직 안 올라가 그 배포 메모(DB 비우기 등)가 그대로 적용된다고 적음.
