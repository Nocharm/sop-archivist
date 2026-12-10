# Progress

프로젝트 진행 현황 로그. 커밋 직전 갱신한다 (`rules/common/git.md` 규칙). v2.3.13(2026-12-09)까지의 항목은 [`docs/history/PROGRESS-archive.md`](docs/history/PROGRESS-archive.md)에 있다 — 이 파일이 크기 상한을 넘으면 최근 릴리스까지의 항목을 거기로 옮긴다(`docs/deploy/release.md` "문서 정리").


## 2026-12-11 — Similar 수준 세 단계(v2.3.55, `feat/similar-level`)

- 문서에 따라 너무 많이 · 적게 걸린다 → 사람이 수준을 고른다(세 단계 · 브라우저가 기억, 사용자 결정 12-11). 실사례 줄 166개로 잰 Similar 추가 걸림: 35% 최대 13줄 · 60% 6줄 · 80% 3줄. 흔한 말의 무게를 낮추는 방식(idf)은 차이가 작아 버렸다. 계산은 그대로 브라우저(보이기 계산, G15 밖). 뜻으로 찾기(임베딩)는 따로 재는 중.

## 2026-12-11 — 게이트 보내기의 범위 줄 행(v2.3.56, `fix/gate-line-rows`)

- 검토 G1: 게이트 보내기가 출발 줄을 오브젝트 문단으로 바꿔 저장해, 전에 따로 보낸 표 칸 줄 행이 남아 물려받기(줄 > 문단)로 그 줄만 옛 대상(v2.3.50까지는 줄 단위 set이 바꿨던 퇴행). set(· Deleted)이면 범위 줄의 줄 행을 같은 저장의 clear op로 지운다 — 되돌리기 한 번 그대로, add는 1:다 더하기라 둔다. G5: 그 되돌리기의 409는 뒤 조작이 남의 것이면 `other_editor`.

## 2026-12-11 — 안 맞는 문서는 이름 줄을 포개기(v2.3.54, `fix/find-empty-heads`)

- v2.3.53의 번호 띠를 사용자가 물렸다("모이는 게 더 읽어야 할 것 같다"). 원래 이름 줄로 되돌리고 버그(비치는 바탕 + sticky)만 고친 뒤 이어진 것끼리 포갠다 — 한 문서 42px → 18px, 이름은 가리지 않는다.

## 2026-12-11 — Assign 찾기 · 추천 다듬기(v2.3.53, `fix/find-tidy`)

- 사용자 요청 셋. 안 맞는 문서 머리가 투명한 채 모두 `sticky`라 같은 자리에 쌓였다 → 머리를 그리지 않고 이어진 문서끼리 이름 조각 띠 하나(붙지 않음). 줄 계획(`planParagraphRows`)은 그대로고 그릴 때만 모은다.
- To-be 따라 굴리기는 보낸 곳만. "To-be를 골랐을 때만 안 굴리기"는 As-is를 바꾸면 To-be 고름이 풀려 다음 이동에서 다시 튀므로 추천으로는 아예 굴리지 않는다(가정 — 추천 카드 · 1/2/3 · ↑↓ 수로 간다). Preview 종이가 첫 추천을 여는 것은 그대로. Similar 수준 고르기 · 임베딩은 의견 먼저, 답 뒤에.

## 2026-12-11 — 문단 · 줄 읽기 경합 500(v2.3.52, `fix/paragraphs-read-race`)

- `load_side`(GET /paragraphs · Export · 문단 Excel)와 `load_state`(object-preview · object-gate)가 문단 · 줄을 SELECT 두 번으로 읽어, 그 사이 남의 문단 조작이 커밋되면 줄이 모르는 문단을 가리켜 500 KeyError(sqlite · postgres READ COMMITTED 모두). 스냅숏 격리 대신 `has_line_parents`로 어긋남을 보고 다시 읽기(최대 3번) — DB마다 다른 격리 설정 없이 같은 코드. v2.3.50부터 실패하던 스모크 "named object rows on both sides"가 이것이었다.

## 2026-12-10 — 표 · 그림 게이트(v2.3.51, `feat/table-figure-gate`)

- 목적: 표 · 그림을 고르고 보내면 이름을 받아 오브젝트로 올리고 바로 매핑(설계 `docs/superpowers/specs/2026-12-10-table-figure-gate-design.md`, 결정 12-10 — 표 안의 표 재귀는 뺌). 판정은 서버 `read_object_pick` 하나(읽기 `object-gate` · 쓰기 `object-sends`가 같이), 만들기 + 매핑 저장은 서버 쓰기 하나라 Ctrl+Z 한 번(`objects.send` 기록, 뒤에 다른 조작 · 저장이 있으면 409 `later_edits`).
- 주요 결정: 화면의 묻기 거름은 표 줄 · `object` 표시 줄이 있을 때만(판정 사본 아님 — 표 행 일부면 서버가 게이트 아님). As-is 게이트면 보내는 출발은 고른 줄 전부(보내기 출발은 내용 줄만이라 표 자리 줄이 빠지던 것). 이름 접두어는 그 쪽 문서 언어(두 언어 문서는 묶음 출력 언어), 번호 없으면 접두어만 — Shift+N 이름 창도 같이 바뀜. 기존 스모크 "named object rows on both sides"는 origin/dev에서도 실패(창이 닫히자마자 읽는 스모크 + `load_side`의 문단 · 줄 두 번 읽기 경합 → 500 KeyError) — 이 브랜치 밖, 따로 알림.

## 2026-12-10 — 표 머리 고르기 · 오브젝트 안 머리 빼기(v2.3.50, `feat/table-head-pick`)

- 사용자 요청: 표 상자 머리를 문단 행과 같은 손놀림으로 — 누르기는 그 표의 고를 줄 전부(첫 줄 → Shift 끝 줄과 같은 `clickLine` 두 번, 두 쪽), 두 번은 Preview의 그 표, 접기는 쉐브론만. 오브젝트 안 표는 행 이름과 겹치던 머리를 빼고 칸만(`data-bare`). 표 단위 연결 게이트(표 · 그림을 고르고 보내면 오브젝트로 올리기)는 결정 뒤 다음 세션 — 이번 고르기가 그 입구다.

## 2026-12-10 — 로컬 시험 보고 고침(v2.3.49, `fix/object-rows-hidden-fold-box-menu`)

- 사용자 로컬 시험(BND-0001) 보고 셋. 표 오브젝트의 첫 행이 사라짐: 행에 그리는 대표 줄을 판정 하나(`paragraphs.pick_row_head_line`)로 — 오브젝트는 캡션(없으면 없음), 보통 문단은 글 없는 그림 · 표 자리 줄이면 없음(Process Flow 그림이 보이지 않던 것도). 문단 조작의 대표 줄(`pick_head_line`)은 그대로라, 그 뜻으로 `head_line_id`를 읽던 시험 도우미는 보이는 첫 줄을 직접 읽게 고쳤다.
- 숨은 줄 보기에서 고른 문단을 다시 누르면 접혔다 바로 펴짐: 보기가 고른 문단을 펴 더하는 것이 사람이 닫은 것을 덮었다 — `LinesOpen.closed`(`isClosedByPerson`)로 사람이 닫은 문단은 더하지 않고, 다시 누르기 · 화살표는 보이는 펼침을 뒤집는다. 표 상자 머리 · 테두리 오른쪽 클릭이 ⋯과 같은 표 메뉴(상자 안 줄은 그 줄 메뉴). 드러난 김에 격자 표 첫 행의 짚기 표지를 첫 칸 안으로(칸이 한 줄 밀리던 것).

## 2026-12-10 — 줄 단위 매핑 · 새 문단 이름 · 그림 줄 고르기(v2.3.48, 모음 `feat/line-target`)

- 목적: To-be 문단 안의 `1)` 단계 하나만 받는 경우까지 매핑이 Excel에 그대로 나가게(설계 `docs/superpowers/specs/2026-12-10-line-target-mapping-design.md`, 계획 `docs/superpowers/plans/2026-12-10-line-target-mapping.md`, 스텝 다섯을 차례로 검토 뒤 합침).
- 결과: Alembic `0019`(더하기만) `mappings.target_line_id` — To-be 줄로 보내기(두 번 누르기, 칩 `2.1 · 1)`, 줄 끝 `← 7.2`, 선은 그 줄까지). Excel To-be Step No. `1), 2) (Chapter 2, 2.1)`(To-be 문단마다 한 행), 바뀌지 않음 · Change summary는 그 줄 묶음만. 숨기기는 묻지 않고 두 쪽 매핑을 지운 뒤 알림 + Undo. 번호 없는 문단은 번호 자리 `·` · F2로 이름(`rename`을 넓힘, Excel `Sample prep (…)`). 그림 · 캡션 · 표 자리 줄도 고른다(Shift+N 오브젝트, To-be는 줄로 보내기).
- 주요 결정: 줄의 문단은 읽을 때 찾는다(문단 조작 뒤에도 행이 줄을 따라감, 나누기는 조각마다 베낌). 줄 표지는 서버 `read_line_marker` 하나를 칩 · Excel이 함께. 판정은 서버에만 — `can_name`, `can_pick_line`(응답 5MiB 예산 때문에 줄 `object.can_pick`에만 싣고 화면은 `is_content || object.can_pick`). As-is는 고른 그림 줄을 보내지 않는다(진행 수 · Excel이 내용 줄만 센다). 사용자 결정에 맞춰 바꾼 옛 시험: 숨기기가 매핑을 지움, To-be 줄은 두 번 누르기, 그림 줄이 늘 흐림 → 시작 줄은 고름.

## 2026-12-10 — 표 · 그림 오브젝트(v2.3.47, 모음 `feat/table-object`)

- 목적: 표 · 그림(과 붙은 캡션)을 원래 문단 바로 뒤의 따로 선 문단(오브젝트, 이름 `Table 1`)으로 떼어 따로 매핑하고 Excel에 `Table 1 (6.1.1)`로 낸다. 0018(더하기만): `doc_paragraphs.name`, label 꼴 table · figure, 조작 make_object · release_object · rename.
- 결정: 범위는 `find_object_range` 하나(메뉴 `line.object` · 미리보기 · 쓰기 — 캡션은 이웃 + 낱말로 몸을 찾고, 계획의 `caption_of`는 뺐다). 원래 문단은 저장하지 않고 원문 자리로 찾는다(그사이 합쳐져도 풀린다). 메뉴 판정은 줄마다 `object` 한 칸(평평한 셋은 최악 응답 5MiB 예산 초과). 내용 줄 판정 `is_content_line(line, *, object_paragraph)` — 오브젝트면 캡션 · 그림 · 표 자리 줄도 내용, 화면은 줄의 `is_content`만(사본 `isContentLine` 걷음, `source-rules`로 막음). Excel 괄호 번호는 level이 아니라 바로 앞 번호 문단(원래 문단이 합쳐지면 level이 낡는다).
- 화면: 그림 · 캡션 줄 ⋯, 표는 표 상자 머리 ⋯의 New paragraph here → 이름 창(미리 채운 이름 · 범위 · 물려받기를 잃는 줄 수) → 오브젝트 행(종류 아이콘 + 이름 · 캡션), 메뉴 Rename… · Back into the paragraph · 숨기기. 그림 · 캡션 · 표 자리 줄은 고를 수 없어 Shift+N은 닿지 않는다(메뉴로만 — 사용자 확인 거리). Review Focus 다섯은 `test_paragraph_objects.py`, 화면은 스모크 `assign: a figure (line menu) and a table (box head menu) …`.
- 사용자 확인 거리(:4444, 실사례): SOP-QC-00176 6.1.1 Figure 1 · Table 1, SOP-QC-00092 7.8 Table 5, SOP-QC-00077 9.1.2 Figure 3 — 만들기(이름 미리 채움 · 범위) · 행 · Excel `Table 1 (6.1.1)` · Ctrl+Z. 합성 두 언어 섞인 문서에서는 한글 캡션 뒤 영어 캡션을 파서가 문장으로 읽어 이름이 `그림 1`로 채워졌다 — 실사례에서도 그러면 따로 고친다.

## 2026-12-10 — 숨은 것 더 흐리게(v2.3.45~46)

- 사용자 요청: 숨김 보기에서 숨은 줄 · 문단이 배정됨 · 내용 아닌 줄과 같은 `data-dim` 글색이라 구분이 안 됐다 → `[data-hidden]`을 메뉴 꺼진 항목과 같은 흐림(ink-4 + 투명도 0.45, v2.3.46에서 맞춤 — 사용자 "우측 메뉴 비활성화 정도로"), 호버로 진해지지 않고 커서 · 고름만 0.7.

## 2026-12-10 — 표 범위 상자 · 칸 격자(v2.3.44, 표 · 그림 오브젝트 스텝 0)

- 표를 Tree에서 상자로(설계 T-range): 서버가 격자 재료를 보낸다 — 행 줄의 칸 글 `cells`(범위가 가리키는 칸 블록의 열로 나눔, `{col, text}` — 두 언어 표의 행 줄은 제 언어 칸만 품어 열이 비므로 계획의 `list[str]` 대신 열을 실음), 표의 `grid`(`is_grid_table` — 바깥 표 · 안쪽 표 없음 · 띠 · 틀 표 아님 · 병합 칸 없음). 화면은 `planLineChunks`가 같은 바깥 표의 이어진 줄을 상자로 묶고 서버 값만 읽는다.
- 틀 표(WI 뼈대)는 상자 없음(문서 전체가 상자가 된다), 접기는 공용 `Collapse`(Tree 아코디언 훅은 맨 위 줄만 다룬다). 표 자리 줄(빈 글 표 아이콘)은 상자 안 격자 위에 그대로 — 오브젝트 스텝 3에서 상자 머리로 다시 본다.

## 2026-12-10 — To-be 원본 누르기 · 빈 자동 번호 뒤 단계 칸(v2.3.42~43)

- 목적(사용자 보고 12-10): To-be 원본은 문단을 눌러도 가지 않았고, 실제 WI 영어 묶음에서 A · B · C에 한글이 같이 보였다.
- To-be 판에 `data-hv-pane`도 `linked`도 없어 종이 문단에 `data-hv`가 붙지 않았다 → 판 `tobepaper`로 As-is 종이와 같은 길(누르면 `showTobeParagraph` — 고름 + `revealInTobe`), 칠은 짚은 판 자신을 빼려고 `HoverLinks.tobePaper`를 따로 둔다.
- 단계 행 첫 칸 앞의 글 없는 자동 번호를 `_restore_label`이 "1. 2.1. …"로 붙여 한쪽 언어의 단계가 안 열리고 그 아래 글자 문단의 경로가 한/영 달라 `_mark_language_hidden`이 짝을 못 찾았다(원인 분석은 사내 세션). 빈 칸용 되살리기는 남기고, 칸 글이 이미 머리 꼴이면 붙이지 않는다(`_is_frame_head_text`, 단계 꼴 `_match_typed_step` 하나).
- `b716ccdf`는 rebase 충돌 중 커밋돼 v2.3.42 코드와 충돌 표시가 함께 올라갔다 — 다음 커밋이 표시를 걷었다.

## 2026-12-10 — 표 · 그림 오브젝트 설계 · 계획(문서만)

- 사용자 결정(12-10): 다음 큰 가지(줄 단위 매핑 · 두 칸 AI · 새로 더함)보다 표 · 그림 오브젝트를 먼저 — 표 · 그림 줄의 New paragraph here가 이름(`Table 1`)을 받아 표 · 그림 + 캡션을 원래 문단 바로 뒤 따로 선 문단으로 빼고 Excel `Table 1 (6.1.1)`로. "문단 안 오브젝트"(새 층) 대신 줄 차례를 옮겨 문단 이어짐 불변식을 지키는 쪽(사용자 제안).
- 설계 `docs/superpowers/specs/2026-12-10-table-figure-object-design.md`(빌더 확인 반영), 계획 `docs/superpowers/plans/2026-12-10-table-figure-object.md`(스텝 0 표 상자 · 칸 격자 → 모음 `feat/table-object` 스텝 1~3).

## 2026-12-10 — 새 문단 글쇠 Shift+N(v2.3.41)

- 사용자 교정(12-10): 새 문단은 맨 N이 아니라 Shift+N — 표 한 줄 · 시험 · 설명서만.

## 2026-12-10 — 메뉴 꺼짐 · 문단 조작 글쇠(v2.3.40)

- 사용자 요청(12-10): 고른 To-be 문단 숨김에 움직임이 없었다 — `listHidingElements`가 `[data-picked]`를 남는 줄로 보고 건너뛰었는데 To-be 고름은 찾지 않을 때 줄 계획이 남기지 않는다 → 계획의 keep id(As-is 커서 · 찾는 동안의 To-be 고름)만 건너뛴다.
- 효과 없는 메뉴는 끔: Unassign은 자기 행이 있을 때만(`canClearSource`, via는 서버 값), 나누기 · 붙이기는 서버 `can_split` · `can_join`(`read_join_refusal` — `_apply_join`과 같은 이웃 찾기 `find_join_partner`). 꺼진 항목은 통째로 opacity .45.
- 글쇠: N 새 문단(N/A가 빠진 자리) · Shift+H 숨기기/보이기 · U 배정 풀기 — 대상은 마지막으로 누른 Tree의 고른 줄, 없으면 고른 문단(`buildKeySubject`), 켜짐은 메뉴와 같은 `menuItemsFor`(`pickKeyEdit`). 위 · 아래 문단 붙이기는 글쇠 없음(사용자).

## 2026-12-10 — 제목 줄 숨기면 펼침(v2.3.39)

- 사용자 요청(12-10): 숨은 줄 보기에서 제목 줄을 숨기면 제목이 숨은 영어 짝 줄로 바뀌는데 숨긴 줄이 어디 갔는지 안 보였다 → 숨긴 줄 중 대표 줄(`is_head`, 서버 값)이 있던 문단을 다시 읽은 커밋에서 사람이 연 것으로 편다(`listParagraphsToRevealAfterHide`). 새 대표 줄은 셈하지 않는다(서버 `pick_head_line` 한 곳).

## 2026-12-10 — 펼침 표지 · H 켜고 끄기(v2.3.38)

- 사용자 요청(12-10): 펼칠 줄이 있으면 쉐브론, 없으면 누를 수 없는 점(`TreeDot`). `H` 짧게 = 켜고 끄기(누름 시간 < `HOLD_PEEK_MS`), 길게 = 잠깐 보기 그대로.
- 숨은 줄 보기 동안 고른 문단 자동 펼침은 상태가 아닌 파생(`addHiddenLinesOpen`) — 끄면 원래대로. 끌 때 줄이 빠진 뒤 `onHidden`으로 고른 줄을 `scrollIntoView`(nearest).

## 2026-12-10 — 잘린 문단 제목 툴팁(v2.3.37)

- 사용자 요청(12-10): Tree에서 잘린 문단 제목 전체를 보게 — `TreeRow` `fullText` → `.tree-tx[data-tip][data-tip-clip]`, 공용 `useDelegatedTip`이 넘칠 때만 띄운다(줄마다 이펙트 · 재기 없음).

## 2026-12-10 — 제목 대체 전환 효과(v2.3.36)

- 사용자 요청(12-10): 대체와 되돌리기에서 무슨 일이 일어났는지 보이게 — `playEdit`이 조작 앞 문단 줄 제목을 적어 두고, 바뀐 줄은 새 제목이 조작이면 아래에서 · 되돌리기면 위에서 미끄러져 들어오며 반짝인다(밀려난 줄은 새 문단으로 열리며 반짝임). 브라우저에서 보다가 찾은 것: 보이는 제목 위에 숨은 짝 제목이 여는 줄이면 대체가 안 됐다 → "보이는 첫 줄"만 본다.

## 2026-12-10 — 제목 대체(v2.3.35)

- 사용자 결정(12-10): 번갈아 쓴 문서마다 파서를 고칠 수 없으니 사람이 한 번에 바로잡는 길 — 제목(보이는 여는 줄) 바로 아래 줄의 **New paragraph here**는 나누기 기록 뒤 "새 문단을 되돌려 합치고 제목 숨김"을 둘째 기록(op hide)으로 남긴다(`_is_below_title` · `_apply_take_title`). 새 op · CHECK 리비전 없이 기록 둘이라 Ctrl+Z 한 번은 나누기만 남긴다 — 응답 `edits`만큼 화면 되돌리기 기억에 쌓는다. 시연 시드의 2.3 새 문단 장면도 대체가 되어 기록 수를 `result.edits`로 센다.

## 2026-12-10 — Deleted 줄 취소선(v2.3.34)

- 사용자 보고(12-10): 문단을 Deleted로 보내면 펼친 줄도 물려받아 Deleted인데 취소선이 문단 줄에만 있었다 → 줄 칩이 Deleted면 `.asg-line[data-struck]`. 규칙(물려받기)은 그대로 — "하위"는 문단 안 줄이고 아래 문단(블록)이 아니다(사용자 확인).

## 2026-12-10 — 문단 조작 전환 효과(v2.3.33)

- 사용자 요청(12-10): 숨기기 · 새 문단으로 시선 유도. `use-tree-fold-motion` `playEdit` — 응답 뒤 빠질 줄 · 문단(`listHidingElements`, 고른 문단은 흐린 채 남으니 뺀다)을 접고 다시 읽은 뒤, 새로 생긴 Tree 줄은 열며 `data-arrived` 반짝임. 흐려짐은 글 색 전환.

## 2026-12-10 — 번호 붙은 문장의 번역 짝(v2.3.32)

- 사용자 보고(12-10): v2.3.30 뒤 1수준은 맞았지만 하위 문단(번호 붙은 영어 본문 문장 + 다음 줄 한글 번역)은 그대로였다 — 여는 줄이 문장이면 짝으로 보지 않았다. 다음 줄이 출력 언어이고 (다음 줄이 제목 꼴 · 여는 줄이 문장 · 문단에 여는 줄 언어 줄이 더 있음) 중 하나면 짝. 다른 언어 짧은 제목 + 출력 언어 본문만인 문단은 그대로 보인다.

## 2026-12-10 — 고름 모양 · 풀기(v2.3.31)

- 사용자 요청(12-10): As-is · To-be 고름 모양이 달랐고(To-be는 막대만), 여럿 고름이 이어져 있으면 묶음이 구분되지 않았다 → 커서 모양 하나로, 여럿 고름은 이어진 묶음마다 바깥 굵은 테두리(`paragraph-tree` `readSelEdge`, 위 · 아래는 첫 · 끝 줄에만). 고름이 남으면 To-be가 흐린 채라 숨김과 헷갈렸다 → 찾는 글 없는 `Esc` · Tree 빈 곳 · 선 띠 빈 곳이 두 고름을 함께 푼다(`clearPicks`).

## 2026-12-10 — 번호 없는 한/영 제목 짝(v2.3.30)

- 사용자 보고(12-10, :4444 영/한 번갈아 쓴 문서): 한국어 묶음인데 문단 제목이 영어("1 Purpose")이고 한글 제목이 그 아래 줄로 나왔다. 번역 짝 판정(twins)은 같은 번호를 다시 적은 줄만 봤다 — 번호 없는 짝은 여는 줄 바로 다음의 출력 언어 제목 꼴(문장 아님) 줄로 보고 여는 줄을 숨긴다(`_has_title_twin_below`). 재현은 합성 문서(실제 문서 꼴은 사진 · 설명으로 가정 — 같은 Word 문단 안 줄바꿈 꼴이면 다시 볼 것). 기존 문서는 Re-read해야 바뀐다.

## 2026-12-10 — To-be 문단 여럿 고르기(v2.3.29)

- 사용자 요청(12-10): To-be도 As-is처럼 Shift · Ctrl로 여럿 고른다. 같은 `clickParagraph`를 To-be 차례로 부르고(고른 문단 = 커서), 고름은 `readTargetSelection` 하나. 여럿 고른 커서로 보내면 그 문단 전부가 대상(1:다) — 가정: 여럿 고름은 숨기기와 함께 "여러 곳으로 보내기"에도 쓴다. 문단 메뉴는 이미 고름(selected)을 읽어 숨기기 · 보이기가 그 문단들에 닿는다.

## 2026-12-10 — N/A 대상 없앰, 범위 밖은 숨김(v2.3.28)

- 사용자 결정(12-10, :4444 실사용 첫 불편): 판단은 보냄 · 삭제 · 대상 아님 셋이고 대상 아님은 숨김 하나로 — N/A 플래그는 숨김과 겹친다. 둘의 실제 차이는 Excel(N/A는 행이 남고 숨김은 빠짐)뿐이었고 사용자가 "엑셀에 안 보여도 됨"으로 정했다. 0017이 기존 N/A 매핑 · 예시를 지운다(사용자 승인, 숨김으로 옮기지 않음 — 문단 N/A 아래 다른 곳으로 보낸 줄까지 숨겨 버릴 수 있어서). 그 앞 저장 기록의 되돌리기가 N/A 행을 되살리려 하면 CHECK 500 대신 409 `undo_conflict`.

## 2026-12-10 — 한 문단 모델 계획 마감(문서만)

- 계획에 끝난 상태 · 버전 변경(v3.0.0 → v2.3.27) · "구현 뒤 바뀐 것"을 적고 체크 칸을 닫았다. 검토 중 조정자가 정한 것(문단 행 메뉴는 문단 통째로, To-be 줄 고름은 메뉴 대상만, 여럿 고른 문단은 숨기기 · 보이기만 등)을 제품 명세 §2.3 "구현 때 정한 것"에 모으고, 설계 문서 §15가 그곳을 가리킨다 — 세션을 넘기기 전에 결정이 대화에만 남지 않게.

## 2026-12-10 — 한 문단 모델(v2.3.27, feat/v3 스텝 1–7)

- 버전: 계획은 MAJOR v3.0.0이었으나 사용자가 부담스럽다며 2.x로 정했다(12-10) — 운영에 안 나간 v2.3.x 줄의 다음 PATCH v2.3.27. 설계 · 배포 문서의 "v3"는 이 모델의 이름으로 남긴다.
- 목적: As-is · To-be가 다른 구조(묶음 · 섹션 나무)와 다른 손질 도구를 가져 같은 문서가 쪽마다 다르게 읽히고 고침도 따로였다(사용자 12-10 "파싱은 복잡해도 표로 오는 결과는 깔끔해야", "조작은 하나로"). 설계 `docs/superpowers/specs/2026-12-10-unified-paragraph-model-design.md`, 계획 `…/plans/2026-12-10-unified-paragraph-model.md`.
- 결과: 파서 하나 `paragraphs.parse_document`(문단 시작 판정 `read_paragraph_head` 하나, 규칙 채점 틀 + 정답 19건) → 저장된 문단(0016: `doc_lines` · `doc_paragraphs` · `line_tables` · `structure_edits`, 옛 표 열 · Seed · 추천 점검 들어냄, **기존 문서 · 매핑을 지움**). 매핑은 문단 id(As-is 문서 · 문단 · 줄 → To-be 문단 · Deleted · N/A), Excel은 대상 문단마다 한 행(Step No. `format_step_no`, 번호 없는 문단은 윗 번호 문단, 없으면 제목). 추천 · AI 순위 · Batch · 바뀌지 않음 · Change summary가 문단 단위이고 대표 줄 견주기는 두 쪽 같은 `make_stored_compare_line`(문장인 대표 줄은 내용). 조작 `paragraph_edit.py`(새 문단 · 위에 붙이기 · 다음으로 보내기 · 숨기기/보이기 + 나누기 · 잇기 · 표 읽기, K1 쓰기, 매핑이 지워지면 확인, 내 마지막 조작 되돌리기 — 다른 사람의 뒤 저장과 부딪히면 409). Assign 두 기둥은 같은 `paragraph-tree` · `paragraph-menu`(판정은 서버 `can_*` · `head_line_id` · `order_break_from`), Documents는 두 쪽 같은 단추(Re-read · Paragraph Excel), 아이콘 이름은 `/paragraphs`가 싣는다.
- 주요 결정: 사용자 — 기존 자료 무시 · DB 비우기 가능, Seed 들어냄, 숨김과 Deleted만 남김, 번호 없는 To-be 문단 Step No.는 "위", 운영은 v3와 0016을 한 번에(v2.3.x 따로 올리지 않음). 조정자 — 문단 행 메뉴의 붙이기 · 보내기는 문단 통째로, To-be 줄도 메뉴 대상으로 고름(보낼 곳 그대로), 여럿 고른 문단은 숨기기 · 보이기만.
- 검증: pytest 1824(`test_paragraphs_scale`는 병렬 부하에서 시간 상한을 넘어 한 번 실패, 홀로 통과 — `test_recommend_scale`과 같은 꼴) · ruff · vitest 1266 · lint · tsc · build 경고 0, `FULL=1` 스모크 648 통과(AI 두 단계는 AI 꺼짐으로 건너뜀), 감사 layout 146 · overlap 50 · contrast 전부 통과, 설명서 그림 15장면 다시 뽑음(새 장면 `assign-paragraph-fix`). 실사례 문서로는 재지 못했다(맥에 없음) — :4444에서 사용자가 본다. 운영 배포 전 `docs/deploy/v3-0016.md`대로 확인 · 백업.

## 2026-12-10 — 한 문단 모델 설계(문서만)

- 사용자 결정(12-10): As-is · To-be를 파서 하나 · 문단 조작 넷(여기서 새 문단 · 위에 붙이기 · 다음으로 보내기 · 숨기기)으로 통일, 숨김은 하나(까닭 없음), Seed · 추천 점검 들어냄, 문서 이하 자료는 비우고 다시 올림(옮기기 없음). 길 B(저장된 이어진 문단) — 설계 `docs/superpowers/specs/2026-12-10-unified-paragraph-model-design.md`.
- 검토자 질문 일곱 중 사용자 답 둘: 운영은 v2.3.x를 건너뛰고 새 모델과 한 번에, 번호 없는 To-be 문단 Step No.는 가장 가까운 윗 번호. 나머지(비우는 범위 · WI 앞 표 셋은 보이는 문단 · 골든 줄 유지 · 규칙은 코드 기본값 · 고친 수는 db-viewer)는 내 판단으로 문서 §14. 시안 여섯 장면은 세션 아티팩트.

## 2026-12-10 — As-is 숨기기도 서버가 판정(v2.3.26)

- 사용자 결정(12-10): "두 도구 완전히 맞추고 앞으로 수정은 두 개 동시에" — 판정을 `line_hide.can_hide_lines` 하나로(As-is는 번호 묶음, To-be는 마디 단위), As-is 서버 거절 `asis_line_hide_last` · `/asis` `can_hide`, 화면 사본 `canHideLines` 지움(source-rules가 막음), 루트 CLAUDE.md 체크리스트에 한 줄. 구현은 하위 에이전트(opus).
- 브랜치 끝 검토: 큰 문제 없음. 바뀐 것 — 여러 줄을 골라 숨겨 묶음이 비면 회색 대신 거절 알림(서버가 한 번에 판정), As-is 그림 줄은 항목 없음(서버가 언어를 바꾸지 않아 눌러도 안 되던 것). 확인: pytest 2151 · ruff, vitest 1326 · lint · tsc · build, 스모크 assign · export 473 초록.

## 2026-12-10 — To-be 줄 숨기기 · 보이기(v2.3.25, 1차 C2)

- 사용자 답(12-10, "두 조작성 통일이 중요"): 넘김 MD C §4의 섹션 항목 · `lang_fix` · KO/EN 말을 빼고 As-is(LG)와 같은 Hide line / Show line만 — 공용 부품 `line-visibility-item.tsx`, 속은 op `lang`(리비전 0015, CHECK만 다시). 판정은 `tobe_structure.can_hide_lines` 한 곳(`/lines` `can_hide`와 서버 거절 `tobe_line_hide_last`). 구현은 하위 에이전트(opus).
- 브랜치 끝 검토로 고침: 마지막 줄을 섹션 단위로 세어 묶음(G1 대상)이 비던 것(줄이 바로 든 마디에서 셈), 숨은 줄 ⋯에 구조 항목이 보이던 것(Show line만), 제목 줄이 검사를 건너뛰던 것. 확인: pytest 2145 · ruff, vitest 1325 · lint · tsc · build, 스모크 assign · export 초록. 범위 밖: As-is 마지막 줄 숨기기는 서버가 거절하지 않음(화면만).

## 2026-12-10 — 줄 앞 번호로 To-be 묶음을 저절로 엶(v2.3.24, 1차 G3)

- 넘김 MD G §6, 사용자 답(12-10): `1.` · `1.1.` · `1.1` · `①`~`⑳`만 시작(판정은 `tobe_tree.read_line_front_number` 한 곳, `/lines` `front_key`로 G2 창을 미리 채움). `1.1A` 꼴은 실제 문서에 없어 뺐고(글자 칸 A는 이미 `A (Chapter 1, 1.1)`), `2.5 mL` 같은 소수 시작은 단위 규칙 없이 사람이 닫는다. 구현은 하위 에이전트(opus).
- 브랜치 끝 검토로 고침: 표의 맨 숫자 칸 · 날짜 · 판 번호가 묶음을 열던 것(행 첫 칸 + 글, 4자리 앞 마디 · 4마디 이상 거절), 문서 정보 · 관계 문서 안 묶음과 그 줄 언어(부모를 따름), 다시 매긴 목록의 `#2` 경고(그 섹션 · 언어는 안 엶, 한영 번갈아는 합침), 다시 읽기에서 G2 묶음 매핑이 섹션으로 밀리던 것, 빈 번호 문단. 확인: pytest 2132 · ruff, vitest 1322 · lint · tsc, 스모크 assign · export · documents · seeds 579 초록. 실사례(SOP-00114 Appendix 4 = 10묶음)는 못 쟀다 — 읽기 규칙이라 새 업로드 · 다시 읽기에만.

## 2026-12-10 — 사람이 To-be 묶음을 열고 닫음(v2.3.23, 1차 G2)

- 넘김 MD G §5: op `start_group` · `drop_group`(리비전 0014 — CHECK만 다시, 행 그대로), 판정은 `tobe_structure` 한 곳(`/lines` `can_start_group`), 열쇠 손질은 As-is `clean_group_key`를 같이, 겹치면 `group_key_taken`. 사람이 연 묶음 경로는 `<섹션>/edit:<id>`(열쇠 경로는 숨긴 마디와 부딪혀서 — 라벨은 열쇠), 묶음 안 줄에서 열면 그 묶음을 나눈다(§0 "어느 줄에서나"). 다시 읽기는 첫 줄이 든 새 섹션에 다시 놓고 못 찾으면 섹션으로. 구현은 하위 에이전트(opus).
- 브랜치 끝 검토 · 스모크로 고침: 닫은 묶음 제목이 합친 제목 줄로 들던 것(demote만 합침), 다시 읽기가 지금 부모로 섹션을 잡던 것, 닫으면 아래 묶음(A-1)으로 가던 것(같은 단계 A로), `/tobe`가 두 질의 사이 고침에 500(읽지 못한 마디의 줄은 뺌 — demote · promote에도 있던 경합). 확인: pytest 2087 · ruff, vitest 1321 · lint · tsc · build, 스모크 assign · export · 다시 읽기 · seeds 507 초록. G3(줄 앞 번호 미리 채우기)는 §7 확인 뒤.

## 2026-12-10 — Seed가 줄 글자를 같은 열쇠 묶음으로(v2.3.22, 1차 G5)

- 넘김 MD G §8, 사용자 결정 Q07-4: `seeds.resolve_tobe_hits` — 참고 매핑표의 줄 글자가 가리키는 섹션에 같은 열쇠 묶음(줄 마디)이 있으면 그 묶음으로(글자마다 행), 없으면 지금처럼 섹션 + 메모(묶음을 만들지 않음). 점검은 `find_answer_section`이 이미 섹션으로 올림(시험만 더함). 합성 정답표의 글자 행은 묶음이 없는 글자(C)로 바꿔 메모 길을 지키고 스모크 기대 글도 같이(묶음 길은 `test_seeds_api` 넷). 구현은 하위 에이전트(sonnet). 확인: pytest · ruff, seeds 스모크 32 초록. 실사례(QC 글자 행 777 중 748)는 못 쟀다.

## 2026-12-10 — 스모크 F 찾기 단계를 지금 화면에 맞춤(시험만)

- dev에서 늘 실패하던 `assign: F puts the selected row's text …` — 앱이 아니라 단계가 옛 화면을 가정: 묶음 안 줄은 두 번 눌러야 골라짐(12-07/08 — `data-armed`를 기다려 두 번), 고른 묶음을 다시 누르면 줄이 접힘(목록 초점 + →), 파트 · 제목뿐 마디는 제목이 번호 칸(T2 — 번호 칸 + 글 칸을 읽고 보통 섹션을 고름), Esc 뒤 미룬 찾기 그리기가 끝나길 기다림(`assign-search-counts`가 사라질 때까지). 기대값은 그대로, "Esc가 칸을 비움" 확인 하나 더함. vitest에 범위 돌린 뒤 F 시험 하나. 4회 연속 통과.

## 2026-12-10 — To-be 묶음으로 보내기(v2.3.21, 1차 G1)

- 넘김 MD G §4, 사용자 결정 Q07-3: 줄 마디(지금은 WI 글자 A · B · C-1)도 보낼 대상 — `line_target_not_open` 걷음. Excel 행은 "구간마다 대상 섹션 하나에 한 행", Step No. 꼴은 `export_rows.format_step_nos` 한 곳(`I, J (Chapter 3)`, 섹션 자신과 섞이면 열쇠만), 행 수 · 차례는 `group_row_targets` 하나를 남은 일 · Info · 바뀐 행 수가 같이 쓴다. 화면은 펼친 글 사이 묶음 행(처음 접힘) · **Groups: n**(바로 든 묶음만). E(빠진 내용)는 아직 없어 4번은 건너뜀. 구현은 하위 에이전트(opus).
- 브랜치 끝 검토로 고침: 묶음 첫 줄에서 새 섹션을 열면 묶음째 id로 옮김(매핑이 빈 마디에 남던 것), 앞 묶음 가산은 섹션으로 올려 셈, 먼 묶음 굴림, C 접으면 C-1도. 남긴 것: 머리 줄뿐인 묶음을 올리면 빈 묶음, 숨은 줄만 든 묶음은 행 없음, 합친 행 Change summary 줄 차례. 확인: pytest 2065 · ruff, vitest 1315 · lint · tsc · build, 스모크 assign · export 460 통과 — 실패 둘은 dev에도 있는 F 찾기 단계(따로 고침). 실사례(QC WI-00632 Chapter 3 → `I, J (Chapter 3)`)는 못 봤다 — :4444.

## 2026-12-10 — 문장마다 나누기(v2.3.20, 1차 C5)

- 넘김 MD C §7(v1 #23.1): 나누기 창에 **Split by sentence · n pieces** — 경계는 서버 `segment.split_sentences(split_lines=True)`(As-is 줄 만들기와 같은 값) 한 곳, 창을 열 때만 `sentence-cuts`를 읽는다(줄 목록에 싣지 않음 — 2만 줄). split은 `at` 그대로에 `cuts` 목록을 더해(둘 중 하나) 뒤 자리부터 자르고, 하나라도 끝이면 전부 422. 되돌리기는 기록 하나라 한 번. Q03-6 설명서 한 줄(다중 잡음). 나눌 수 없는 줄의 cuts는 빈 목록으로 가정. 구현은 하위 에이전트(opus).
- 확인: pytest 2051 · ruff, vitest 1307 · lint · tsc · build, 스모크(나누기 · 번호 튐 · Shift 범위) 52 초록. 실사례(SOP-MFE-00683 표 칸 3문장 → 3줄 · Ctrl+Z 한 번)는 못 봤다 — :4444.

## 2026-12-10 — Batch가 제목만 섹션 · 제목 줄뿐인 묶음도 견줌(v2.3.19, 1차 I)

- 넘김 MD I, 사용자 결정 Q08-4 (c): `exact_match`만 — 그 언어 섹션 글이 비면 마디 제목(라벨 · 번호뿐인 제목은 뺌, `read_title_match_text`), 머리 줄을 빼면 비는 묶음은 머리 줄로(`list_body_lines`). C4 합친 제목이 든 섹션은 비지 않은 것으로 본다. 구현은 하위 에이전트(sonnet). 확인: pytest 2042 · ruff, vitest 1305 · lint · tsc, Batch 스모크 22 초록. 실사례 숫자(EPCV 영문 1 → 11 · 한글 0 → 7, measure08)는 못 쟀다 — :4444에서.

## 2026-12-10 — 합친 섹션의 제목 글을 남김(v2.3.18, 1차 C4)

- 넘김 MD C §6, 설계 메모 `2026-12-10-tobe-merged-title-design.md`: 숨긴 마디의 제목을 읽을 때 줄처럼(`tobe_live.select_merged_titles` — 숨긴 마디를 읽는 유일한 길, 불변식 시험) 넣고 `tobe_tree.place_merged_titles` / `build_section_text(merged_titles=…)`로 쓰는 곳 다섯(바뀌지 않음 · 추천 점수 글 · Batch · `/lines` kind merged_title · 예시)이 같이 읽는다. 자리는 언어마다, 옮긴 첫 줄이 지금 든 섹션 앞(없으면 사슬), 첫 줄이 그 마디 제목 줄(T2)이면 넣지 않음. 구현은 하위 에이전트(opus).
- 브랜치 끝 검토로 고침: 보일 언어를 저장된 줄로만 고름(합친 영어 제목 하나가 한국어 줄을 숨기던 것), 자리 줄이 다른 섹션으로 가면 제목도 따라감, 질의 셋으로(줄 글 전부 읽지 않음). 남긴 것: 찾기(/tobe/lines)에는 안 듦, 제목뿐인 섹션끼리 합치면 펼칠 단추 없음. 확인: pytest 2037 · ruff, vitest 1305 · lint · tsc · build, 스모크 69 초록, 화면에서 꼬리표 줄 봄. 실사례(SOP-00052 6.1.3.2 → 6.1.3.1)는 못 봤다 — :4444.

## 2026-12-10 — 윗섹션에 합치기(v2.3.17, 1차 C3)

- 넘김 MD C §5: 첫 자식 섹션(앞 형제 없음)은 윗마디가 섹션이면 윗섹션에 합친다. 판정은 `tobe_structure.map_merge_targets` 하나(`MergeTarget(into_id, previous|parent)`), 새 op 없이 demote의 합칠 곳만 넓힘 — 기록 꼴이 같아 되돌리기 · 다시 읽기(B4 DemoteRestore)는 그대로. `/tobe` 마디에 `demote_into`, `can_demote`는 같은 값으로 남김. 구현은 하위 에이전트(opus).
- 합칠 곳이 윗섹션일 수 있어 확인 창 · 거절 문구를 "앞 섹션" 대신 중립으로("섹션 2로") — 스모크 확인 글도 라벨 뒤 마침표로 맞춤(기대값은 그대로 라벨 한정). 확인: pytest 전체 · ruff, vitest · lint · tsc, 스모크(To-be 구조 고침 · Batch · 다시 읽기) 초록. 실사례(parent 65곳, SOP-00052 6.1.3.1 → 6.1.3)는 못 봤다 — :4444에서 사용자가 본다.

## 2026-12-10 — Ctrl+Z가 To-be 구조 고침도(v2.3.16, 1차 C1)

- 넘김 MD C §3대로 화면만: 차례 기억에 `{kind: "tobe", documentId}`, Ctrl+Z가 고른 구조 고침 되돌리기는 머리 메뉴 되돌리기와 같은 응답 처리(확인 창 · 알림 한 길), 머리 메뉴로 되돌리면 그 문서의 맨 위 기억을 뺀다. 구현은 하위 에이전트(opus).
- 가정: MD는 "undo_conflict면 기억을 버리지 않는다(As-is와 같다)"인데 As-is는 실제로 뺀다 — 남기면 매핑 충돌(`tobe_mappings`)에서도 Ctrl+Z가 같은 거절만 되풀이해 앞의 쓰기로 못 가니 As-is처럼 뺐다. 확인: vitest 전체 · lint · tsc, 스모크(To-be 합치기 → Ctrl+Z로 섹션 · 칩 복귀 · 서버 확인, As-is Shift 범위 Ctrl+Z) 초록.

## 2026-12-10 — Preview 도형 흐름도 PNG(v2.3.15, 1차 H)

- 원인: docx-preview가 도형 캔버스(wpc)도 VML 묶음(v:group)도 못 그려 흐름도가 빈 칸. 넘김 MD H 결정대로 서버가 v1 그리개(`drawing_image.py`, Pillow + 나눔고딕 — 저장소에)로 추출 신호 `drawing`을 PNG로 그리고, 화면은 그리기 전 그 도형 덩이를 책갈피로 바꿔 쪽 나누기 전에 원래 크기 상자를 박은 뒤 그림을 끼운다. 빈 곳은 설계 메모 `specs/2026-12-10-preview-drawing-png-design.md`(경로는 원본 파일과 같은 `/documents/{id}/…`, key = 블록 seq, 같은 문단 안 `index`). 꼬리표 설명은 판의 맡겨 두는 툴팁이 그림자 뿌리 안 `data-tip`도 읽게(`composedPath`) — 새 장치 없음. backend는 하위 에이전트(sonnet), 화면은 opus.
- 확인: 새 시험(backend 렌더 · API, vitest 표지 · 상자), 새 Documents 스모크(합성 흐름도 둘 — 감싼 캔버스 · 묶음 — 하나는 그림, 하나는 404로 실패 상자) 초록. 헤드리스 Playwright는 그림자 뿌리 안에 pointerover를 내지 않아 꼬리표 설명은 초점으로 본다(호버 길은 같은 처리기 — 합성 이벤트로 확인). 실사례(SOP-MFE-00288 · SOP-00088 6장 흐름도, 쪽 밀림, J1 6 · 6.2 · 6.7 · 6.7.4 짚기)는 맥에 문서가 없어 못 봤다 — :4444에서 사용자가 본다. 브랜치 끝 검토(opus)로 고침: 화면이 문단 안 도형 그림을 셀 때 추출기 `read_drawing`처럼 빈 캔버스 · 사진뿐인 묶음 · 크기 0 틀을 빼고(서버 index와 같게), 종이 안 단추 누르기는 문단 고르기가 아니다(`use-hover-links`). 남긴 것: 같은 선반을 쓰는 두 판에서 그리던 원본이 밀려나면 남은 판의 상자가 loading으로 남는다(다시 열면 그린다).

## 2026-12-10 — To-be 다시 읽기(v2.3.14, 1차 B4)

- 목적: 고친 읽기 규칙(B1 · B2 · T2)을 이미 올린 To-be에 맞춘다 — 원본을 다시 올리지 않고 저장된 추출로 나무를 다시 짓는다. 넘김 MD B §4 그대로(같은 경로 마디 id · 매핑 지킴, 사라지는 마디의 매핑은 첫 줄이 간 섹션으로 · 같은 대상이면 합침 · 옮길 곳 없으면 지움, 구조 고침 지움, 바뀐 것 없으면 쓰지 않음, 창에 전후 그림). 빈 곳은 설계 메모 `docs/superpowers/specs/2026-12-10-tobe-reread-design.md`: 추출기 11 전 추출은 409 `reread_old_extraction`, 옛 줄 ↔ 새 줄은 `(block_seq, lang)` + 그 안 차례, 숨긴 마디도 되살림, B5 칸은 뺌(D2 미룸), 새 줄을 먼저 넣고 옛 줄을 지워 줄 id 최댓값(추천 색인 해시 재료)이 sqlite에서도 커진다.
- 계획은 순수 `tobe_reread_rules.plan_reread` 하나(미리 보기와 쓰기가 같은 값), Target removed는 기록 `document.tobe_reread`의 `removed_sources`도 읽는다. 부분 제목 비우기를 `tobe_tree.pick_node_title` 하나로 모아 미리 보기 행도 같은 규칙. `unchanged.py`의 줄 마디 제목 건너뛰기를 걷었다(T2 메모) — v2.3.13 전에 올린 WI는 다시 읽어야 판정이 맞는다(CHANGELOG에 굵게). 화면(창 · 모델 · 설명서)은 하위 에이전트(opus). 브랜치 끝 검토(opus)로 고침: 지워지는 합치기 고침이 옮긴 매핑은 되살아나는 섹션으로, 줄 언어가 바뀐 블록 · 제 줄 없는 마디의 옮길 곳 폴백, 기록 nodes_before, 쓰기는 미리 보기의 revision으로(설계 메모 끝 절, 경로만 보는 한계도 거기).
- 확인: 저장된 추출 = 원본 읽기 나무(합성 SOP · WI · 최악 40문서), 새 시험 14 · pytest 전체 · ruff, vitest · lint · tsc · build 경고 0, Documents 스모크(새 단계 — 막 올린 WI는 바뀐 것 없음 → 제목 고침 하나 뒤 미리 보기 · 쓰기 · 마디 id 그대로) 초록. 실사례 숫자는 못 쟀다 — :4444에서 SOP-00052를 다시 읽어 창이 섹션 84 → 107 · 지워지는 매핑 0인지, WI는 Document Information 줄이 영어로 바뀌는지 사용자가 본다.
