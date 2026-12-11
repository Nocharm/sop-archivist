# PROGRESS 아카이브

`PROGRESS.md`에서 옮긴 오래된 상세 항목(태스크 단위 기록)이다. 지금 진행 현황은 루트 [`PROGRESS.md`](../../PROGRESS.md)에 있다(`rules/common/documentation.md` "PROGRESS 아카이브").

> 날짜 머리는 기록 당시 그대로다. 계획 2(AI 층)와 v0.2.1 항목은 실제로는 2026-11-06–08에 했지만 `## 2026-11-04` 아래에 쌓였다. 날짜는 루트 `CHANGELOG.md`의 버전 날짜가 기준이다.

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

## 2026-12-10 — 한 문단 모델 뒤 다듬기(v2.3.28 ~ v2.3.41, 요약)

- N/A 대상을 없애고 범위 밖은 숨김으로(v2.3.28), To-be도 여럿 고르기(v2.3.29), 고름 모양을 두 Tree에서 같게(v2.3.31). 번호 없는 · 번호 붙은 한/영 제목과 문장의 번역 짝을 파서가 잇는다(v2.3.30 · v2.3.32).
- 문단 조작에 전환 효과(v2.3.33), Deleted 줄 취소선(v2.3.34), 번호 아래 첫 줄의 제목 대체와 그 전환(v2.3.35 · v2.3.36), 잘린 제목 툴팁(v2.3.37), 펼침 표지 · H 켜고 끄기(v2.3.38), 제목 줄을 숨기면 펼침(v2.3.39), 할 일 없는 메뉴 항목 꺼짐 · 문단 조작 글쇠(v2.3.40), 새 문단 글쇠 Shift+N(v2.3.41). 결정 · 까닭은 각 커밋 메시지와 CHANGELOG에.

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

## 2026-12-10 — 1차 계획(v2.3.14~v2.3.26, 옛 To-be 나무 위)

- 넘김 MD B · C · G · H · I 스텝(To-be 다시 읽기 · Preview 흐름도 PNG · 구조 고침 Ctrl+Z · 합치기 · 묶음 열기/닫기 · 문장마다 나누기 · Batch 제목 섹션 · 두 쪽 숨기기 서버 판정). 대부분의 구조 코드는 v2.3.27 한 문단 모델이 바꿔 썼다 — 항목별 상세는 `docs/history/PROGRESS-archive.md` 맨 위.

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

## 2026-12-09 — To-be 제목은 한 번만(v2.3.13, 1차 T2)

- 원칙 1. 저장은 그대로 두고 읽을 때 한 곳에서 거른다(되돌릴 수 있고 이미 올린 문서에도 바로 맞는다): 마디 제목을 낸 줄 = 마디의 그 언어 첫 줄이 heading이고 앞 번호 뗀 글이 그 언어 제목과 같은 줄(`tobe_tree.is_title_line` — 새 섹션 시작이 제목을 짓는 `read_line_title`과 같은 함수). `tobe.load_title_line_ids`를 `/lines` · 섹션 행 줄 수와 첫 줄 · 찾기 줄 · 바뀌지 않음 비교가 같이 쓴다.
- 부분: 라벨과 같은 제목은 `/tobe`가 ""로(화면에 "Document Information Document Information"이던 것 — 브라우저로 확인). WI 줄 마디(A · B): 지금 화면에 행으로 그려지지 않아 보이는 중복은 없었고, 새 업로드부터 행 글을 제목에 넣지 않는다(G1의 묶음 행은 첫 줄 글로 — MD G). `unchanged.py`의 줄 마디 제목 건너뛰기는 옛 업로드 때문에 남겼다(계획은 걷기였으나 걷으면 운영의 옛 문서 판정이 바뀐다 — B4 다시 읽기 뒤 걷는다).
- 가정: 제목 줄은 `/lines`에서 아예 뺀다(그 줄 ⋯ 메뉴도 없다 — 되돌리기는 문서 머리). IMG_1991 몫(번호 없는 다른 언어 제목)은 문서를 받은 뒤. 확인: pytest 전체 · ruff, 스모크 To-be 6단계(찾기 · Preview To-be · 새 섹션 시작 · 추천 카드 · Batch · 호버 hv2) 초록.

## 2026-12-09 — WI 한 벌짜리 부분의 줄 언어(v2.3.12, 1차 B2)

- 실사례 WI 37개의 문서 정보 19줄이 글은 영어인데 ko였다 — 한글 반쪽이 앞이라 맨 앞 문서 정보가 뒤 Chapter 표(한글)의 범위를 따랐다. 문서 정보 · 관계 문서만 그 부분 줄의 다수결 언어 하나로(`_pick_text_lang`, Q02-4 (a)). 줄마다가 아니다 — 영어 18 + 한국어 1을 줄마다 정하면 한국어 묶음에 한 줄만 남는다. 같거나 글이 없거나 문서에 두 번이면 지금처럼 범위 언어.
- 새 합성 시험 셋(영어 · 한국어 다수 · 영어 넷 + 한국어 둘), 흐름도 · 부록 시험 그대로, 전체 pytest 초록. 화면 코드 그대로라 스모크 없음. 새로 올린 문서부터. 실사례 WI의 `docinfo={'en': 19}`는 못 쟀다 — 회사 PC나 :4444에서 한국어 묶음에 WI를 올려 숨은 줄 보기에 Document Information이 흐려지지 않는지(영어로 대신 보이는지) 본다.

## 2026-12-09 — SOP 깊은 자동 번호 문단 = 조항(v2.3.11, 1차 B1)

- 원인(MD B §1.3): 깊은 번호 문단의 스타일에 언어 꼬리가 없으면(SOP-00052 `SBL_Text 3`) 제목다움(60자)만 남아 같은 문장이 영어로는 줄 · 한국어로는 섹션이 됐다. `_read_clause_number`가 열린 길을 `styled` · `auto` · `shape`로 돌려주고, Word 자동 번호 두 마디 이상은 제목다움을 보지 않고 조항(①), 세트 언어 표에 본문 문단이 연 조항(`auto` · `shape`)의 제목도 넣는다(②). 경고 `suspicious_section_number`는 `shape`만.
- 새 합성 시험(꼬리 없는 `SYN_Text 3`, 한글 세트의 줄은 영어 표 칸뿐)이 ①만으로는 `1.1#2`로 실패하고 ①+②에서 통과하는 것을 봤다. 기존 To-be 시험 69개 · 전체 pytest 초록. 화면 코드는 그대로라 스모크는 돌리지 않음.
- 새로 올린 문서부터 맞는다(기존 행을 고치는 리비전 없음 — 이미 올린 문서는 B4 다시 읽기 뒤). 실사례 숫자(SOP-00052 84 → 107 마디, 한글 제목만 32 → 0)는 맥에 문서가 없어 못 쟀다 — 회사 PC나 :4444에서 SOP-00052를 영어 묶음에 올려 6.1.3.2 · 6.1.2.3.1이 영어 제목인지 본다.

## 2026-12-09 — 머리 글 줄의 표 머리 줄(v2.3.10, T1 회귀)

- T1(v2.3.7)이 머리 글 줄을 펼친 줄에서 뺄 때 그 줄이 연 표 머리 줄까지 빠져, 표 칸 하나뿐인 묶음(시드 3.1)은 펼쳐도 줄이 없고 표 짚기 스모크가 실패했다. `listLineRows` · `hasGroupLinesBelow`가 표 머리 줄은 머리 글 줄을 포함한 보이는 줄로 세게 고침. 확인: vitest · lint · tsc, 스모크 6단계(표 · 그림 짚기, 줄 나누기 · 보내기, 줄 열기 · 찾기) 초록.

## 2026-12-09 — Preview 숨은 줄 번호(v2.3.9, 1차 N1)

- 사진 유추 재현(IMG_1992 · 1993): 영문 문단만 Word 자동 번호(1.1.1.1.)이고 뒤 한글 문단은 번호 없는 번역인 합성 docx. 한글 묶음에서 눈 단추를 끄면 Preview 번호표(`readLineNumbers`)가 받은 줄에만 번호를 걸어 영문 번호 문단 넷이 번호 없이 그려졌다. 서버가 숨은 줄을 싣지 않을 때 문서마다 `hidden_numbers`(번호 있는 숨은 줄의 id · 자리 · 번호, `asis._list_hidden_numbers`)를 얇게 싣고, 화면은 자리 · 번호표 맨 뒤에 더한다(같은 문단을 나눈 보이는 줄이 먼저 잡는다). 줄 만들기 · 골든은 그대로.
- Tree 쪽 확인: 한글 문단에 번호가 없는 것은 원본 그대로이고 1.1.1.1은 묶음 깊이 3 규칙대로 1.1.1 묶음 안 — 줄 만들기 안의 원인이 아니라 묻지 않음(README §7 N1). 두 묶음 언어 모두 시험(영어 묶음은 `hidden_numbers` 빔).
- 확인: pytest(asis) · ruff · vitest · lint · tsc, 브라우저로 한글 묶음 1.1.1 Preview(번호 넷 모두 걸림), Preview 스모크(표 · 그림 짚기 단계는 T1 회귀로 실패 — 바로 다음 커밋에서 고침). LG에서 남은 문서 줄(frontend/CLAUDE.md · frontend.md의 EN/KO 꼬리표)도 고침. pytest 전체에서 `test_recommend_scale.py::test_rank_at_the_text_caps`(시간 상한)가 개발 서버를 띄운 채 병렬로 돌 때 한 번 넘쳤고 혼자 돌리면 통과.

## 2026-12-09 — 언어는 숨김/보임만(v2.3.8, 1차 LG)

- 원칙 4: 두 Tree 숨은 줄의 KO/EN/– 꼬리표를 걷고(잡음 꼬리표는 남김), As-is 메뉴 Language → KO/EN/Neutral을 **Hide line** · **Show line**으로 — 속은 그대로 op `lang`(숨기기 = 출력 언어의 반대 언어, 보이기 = 출력 언어, neutral은 보내지 않음). 숨기기는 묶음에 보이는 출력 언어 줄이 남을 때만(`asis-edit-model.canHideLines`) — 다 빠지면 서버가 다른 언어로 대신 보여 숨긴 줄이 다시 선다(계획 §0.1, 묶음째 빼기는 N/A). 대신 보인 줄(출력 언어 줄 없는 묶음)도 숨길 수 없게 둠.
- 화면이 안 읽던 `lang_fallback`(As-is 줄 · To-be `/lines`)과 시험만 쓰던 `segment.suggest_interleaved_pairs` · `count_pair_directions`(+ `MAX_PAIR_SIDE` · 짝 가드 상수), CSS `.lang-token` · `.strip-lang` · `.shape-langs`를 걷음. 내부 판정(`pick_visible_lines`의 대신 보임)은 그대로 — Excel · 같은 글 · 예시가 쓴다.
- 스모크 `one Hidden lines button …`의 "To-be 숨은 줄에 EN/KO 꼬리표" 확인을 "두 Tree 숨은 줄에 언어 꼬리표 없음"으로 뒤집음(계획 LG — 사용자 결정 12-09 원칙 4). 확인: pytest 전체 · ruff · vitest 전체 · lint · tsc, As-is 스모크 6단계, 대비 감사 전부 PASS, 브라우저로 7.1 숨은 줄 보기(꼬리표 없음 · Hide line · 숨은 줄 Show line).

## 2026-12-09 — As-is 묶음 제목 줄은 한 번만(v2.3.7, 1차 T1)

- 묶음 행 제목(서버 `build_heading_text`)과 펼친 첫 줄이 같은 글을 두 번 보였다(원칙 1). 서버 `asis.find_heading_line`이 제목과 그 줄 id를 한 번에 내고(`/asis` `heading_line_id`, 제목이 200자에서 잘린 긴 줄은 null — 줄 목록에 남아 다 읽힘), 화면은 `listLineRows` · `hasGroupLinesBelow` · 찾기 펼침 · Match 글이 같은 id를 본다(글 비교 땜질 둘을 걷음 — 번호 붙은 문장 줄은 글 비교로 못 걸렀다). 꼴 가(질문 4): 펼친 동안 묶음 행 제목은 2L/1L로 줄이지 않고, 그 줄의 **Split here…**는 묶음 ⋯로. DB의 `heading_line_id`(첫 줄, 숨은 언어일 수 있음)는 쓰지 않았다.
- 스모크 두 단계(`a line of its own splits …` · `a line sent elsewhere …`)는 7.2.1의 줄이 하나가 되어, 같은 묶음 안 옮겨 가기 확인만 줄이 둘인 7.1에서 보고 머리 줄 없음 · 묶음 메뉴 Split 확인을 더했다(기대값은 그대로). A1 커밋이 설명서에 굵게 쓴 `+ n more · show all`이 `manual-content.test.ts`를 깨뜨린 것을 코드 꼴로 고침.
- 확인: pytest(asis · exact_match · export) · ruff · vitest 전체 · lint · tsc, As-is 스모크 10단계, 브라우저로 7.1 펼침(Preparation이 한 번만).

## 2026-12-09 — To-be 줄바꿈 보이기 · 긴 칸 접기(v2.3.6, 1차 A1 · A2 뺌)

- To-be 줄은 칸 글 전체라 칸 안 `\n`이 화면에서 빈칸으로 붙었다(실사례 줄 14%). 화면만 고침(Q01-1): `.asg-tline-text` · Compare 칸 `pre-line`, 조각 아홉 이상은 여섯 + `+ n more`(`lib/tobe-line-fold.ts`, 찾기 걸린 줄은 접지 않음, 표 줄에서 펴기가 Preview를 옮기지 않게 `TreeLinesMore`가 이벤트를 넘김). 서버 `_cut_head`는 첫 조각만(값만 바뀜, API 모양 그대로).
- 확인: pytest 전체 · vitest · lint · tsc · build, 스모크 72 · 배치 감사 A1~A3 · 겹침 감사(1080 · 1920). 시드에 줄바꿈 칸이 없어 펼친 글 응답을 열 조각 칸으로 바꿔 끼워 브라우저로 봄(꺾임 · 접힘 · 펴짐). 실사례(WI-00454 2.1 · SOP-00052 5)는 맥에서 못 봄 — :4444에서 사용자 확인.
- A2(두 Tree 경계 끌기)는 사용자 결정(12-09)으로 뺌 — 지금처럼 반반.

## 2026-12-09 — As-is 없이 To-be Preview가 고른 섹션을 짚음(v2.3.5, 1차 M)

- Preview는 나무에서 고른 섹션을 "지금 As-is 고름의 것"일 때만 받아(`pickedForSubject`) To-be만 올린 묶음에서 늘 비었다. `assign-model.readPreviewPickedNodeId` 하나로 As-is 고름이 비었을 때도 넘기고, 보내기(`pickEnterTarget`)는 그대로 `pickedForSubject`라 막힌다(사용자 확인 2026-12-09 — README §7 M).
- 확인: vitest · Preview 스모크 44, To-be 하나만 올린 묶음을 브라우저로 — 1.1을 누르면 판 `data-node`가 1.1이고 원본에 그 문단 다섯이 옅게 칠해짐, Enter 뒤 매핑 0행.

## 2026-12-09 — To-be 섹션 글은 숨은 줄까지 한 요청에(v2.3.4, 1차 L3 · L4 건너뜀)

- `/tobe-nodes/{id}/lines`가 늘 두 언어를 싣고 줄마다 `hidden`(판정은 `load_node_lines` 한 곳 — 보이는 언어는 출력 언어, 없으면 다른 언어 · `lang_fallback`). 화면 `NodeLines`는 요청 하나를 받아 숨은 줄 보기가 꺼졌으면 `hidden` 줄을 거르기만 한다. `all_langs` 질의는 바로 지웠다(FastAPI가 모르는 질의를 무시해 옛 탭도 그대로 돈다). `lang_fallback`은 LG에서 걷으니 남겼다.
- 숫자(합성 최악 묶음의 가장 큰 문서, 마디 154 · 섹션 40, sqlite): 섹션 글 한 요청 중앙값 4.7ms(전후 같음, 최대 5.4 → 7.3ms), 응답 852 → 1,758바이트. **L4(문서 단위 메모)는 기준 50ms 아래라 건너뜀**. 사용자 시험 묶음(문서당 섹션 약 150)과 postgres 숫자는 맥에서 못 잼 — :4444에서 섹션 펼침 · H가 느리면 다시 본다.(v2.3.3, 1차 L2)

- To-be `showHidden`을 섹션 줄(`NodeRow`, memo) prop에서 빼 context로 펼친 글(`NodeLines`)만 읽게 했다. H 차오름은 배정 판 상태에서 빼 작은 저장소(`useSyncExternalStore`)에 두고 단추(`ProgressStrip`)만 구독한다 — `data-filling`은 그대로(스모크가 본다). 이펙트 수 그대로.
- 확인: vitest 전체 · 숨은 줄 스모크 초록. Profiler로 커밋 범위를 재지는 않았다(구조로만 확인) — :4444 사용자 묶음에서 눈 단추 · H 체감은 사용자 확인.

## 2026-12-09 — 숨은 줄 단추는 As-is만 다시 받기(v2.3.2, 1차 L1)

- 눈 단추가 `load()`로 As-is · To-be 나무 · 매핑 셋을 다시 받아 두 Tree가 통째로 다시 그려지던 것을, H 잠깐 보기와 같은 길(`switchHidden`)로 합쳐 As-is만 받게 했다. 끌 때는 켜기 전 As-is로 바로 돌리고(그사이 손질이 있었으면 As-is만), 받는 동안 단추에 도는 표시(`aria-busy`).
- 숫자(로컬 데모 묶음, 사용자 시험 묶음 크기는 맥에서 못 잼): 켤 때 요청 3 → 1(`/asis?with_hidden=1` 11ms, 단추 풀릴 때까지 111ms), 끌 때 3 → 0. 사용자 묶음 크기 재기는 :4444에서.

## 2026-12-09 — 1차 범위 계획(원칙 넷 · 25스텝)

- 넘김 묶음 A~N(38브랜치)을 1차 범위로 다시 짬: D · E · F는 2차, 차례 1-c → 1-a → 1-b. 사진 피드백마다 장치를 붙이지 않고 원칙 넷(한 번만 · 문단 단위로 읽기 · 잘못 읽힌 것만 고침 · 언어는 숨김/보임만)으로 거름 — 사용자 결정. 정한 것과 부딪힌 B3 뺌 · B5 · G4 · N2 미룸 · C2는 "숨기기/보이기"로(사용자 답).
- 새 스텝 T1(As-is 머리 줄 한 번) · LG(언어 꼬리표 걷기) · T2(To-be 제목 한 번). IMG_1991 몫과 소제목 아래로 묶기는 미룸. 계획 `docs/superpowers/plans/2026-12-09-scope1-tobe-paragraphs.md`.

## 2026-12-08 — 숨은 줄 단추 하나 · 같은 묶음 줄 한 번에 옮기기(v2.3.1)

- 사용자 요청 여섯: 두 Tree의 숨은 줄을 띠의 단추 하나로(Undo 왼쪽, 이름 붙임), H는 그 단추가 차오른 뒤 켜짐(600ms, 떼면 원래대로), 숨은 줄 나타남 · 사라짐 움직임(사라짐은 판 `data-hidden-leaving` 160ms 뒤에 빼기, 움직임 줄이기면 바로), 줄을 고른 동안 같은 묶음의 다른 줄은 한 번 누르기로(다른 묶음은 두 번 그대로 — 사용자 답).
- To-be 머리 표시 툴팁이 키 글자로 보이던 까닭은 v2.3.0에서 `assign.tobe.peekHint` 문구를 빠뜨린 것. 표시는 단추 하나로 합치며 없앴고, 코드의 `t("…")` 글자 키가 en · ko 모두에 있는지 보는 시험을 `i18n-messages.test.ts`에 더했다(같은 종류 재발 방지).
- 스모크 H 단계는 단추 하나에 맞춰 다시 썼다(옛 `assign-tobe-peek` · `assign-asis-hidden` 대신 `assign-hidden` — 단추 켜고 끄기 · Undo 왼쪽 · 차오르는 동안 숨김 · 다 차면 두 Tree · 떼면 끔). 줄 단계에 같은 묶음 한 번 옮기기 확인을 더했다(기대값을 낮추거나 뺀 단계 없음).

## 2026-12-08 — 찾을 곳 유지 · Shift+/ · H 잠깐 보기(v2.3.0)

- 사용자 요청: F가 찾을 곳을 Both로 되돌리지 않게, 찾는 중(칸에 커서 · 찾는 글 있음)의 Shift+/ 는 찾을 곳 돌리기(아니면 도움말 그대로), H 1초 누르고 있기는 두 Tree 숨은 줄 잠깐 보기(As-is도 — 사용자 답). As-is는 숨은 줄을 실은 As-is만 받아 끼우고 떼면 받기 전 것으로 바로 돌린다(그 사이 손질 · 다시 읽기가 있었으면 다시 읽음), To-be는 펼친 섹션 글을 `all_langs`로 한 번 더 받아 보통 글에 없는 줄을 EN/KO 꼬리표로 흐리게 — 서버 · API 계약은 그대로.
- 조사(사용자 질문): To-be 줄 언어는 줄 글이 아니라 세트(반쪽) 언어라, 한/영이 섞인 줄이 영어 낱말 때문에 빠지지는 않는다(detect_language는 한글 한 글자면 ko). 대신 세트 경계가 틀리면 줄이 통째로 숨는다.
- 남은 일: To-be 줄 언어 고침 — 세트 경계가 틀리면 줄이 통째로 숨고 되살리는 길이 없다(As-is의 Language 고침에 해당하는 To-be op 없음, N15와 무관). :4444 실사례에서 잘못 숨은 줄을 확인한 뒤 따로 설계.

## 2026-12-07 — 골라진 묶음 위에서도 반짝임(v2.2.3)

- 커서 묶음 줄은 이미 accent-tint라 22% 칠의 반짝임이 묻혔다. 묶음 줄만 30% 칠 + accent 테(outline, 기존 inset 그림자를 건드리지 않음)로 따로 두고, 줄은 그대로.

## 2026-12-07 — 줄 첫 누르기가 보이게(v2.2.2)

- 두 번 누르기의 첫 누르기가 물려받은 줄에서만 칩을 깜빡여, 대개는 아무 일도 없이 위 묶음만 잡혀 클릭 오류로 보였다(사용자). 첫 누르기마다 누른 줄 · 묶음 줄을 CSS 애니메이션(data-flash, 누르기 처리에서 걸고 animationend에 뗌 — 이펙트 없음)으로 함께 반짝이고, 겨눈 줄은 상태(`armed`)로 점선 테 + 안내 글을 남긴다. 고름이 그 묶음 하나에서 벗어나면 그리는 중에 푼다.

## 2026-12-07 — As-is 문단 미리보기는 바닥 시트 탭(v2.2.1)

- v2.2.0에서 물음의 보기에 시트 탭이 없어 Preview As-is 판에 넣었다가, 사용자 답으로 시트 탭에 옮김: `A`는 M과 같은 여닫기(상태 기계의 `match` · `paragraphs` 한 갈래), 받기는 커서 문서의 문단 Excel. Preview 판의 `A` · 받기 단추 · 받기 도우미 파일은 v2.1.3 그대로 되돌림.

## 2026-12-07 — 배정 화면 사용성 묶음(v2.2.0, main에서 바로)

- 사용자 요청 일곱(To-be 고름 풀기 · O/Shift+O · 줄 두 번 누르기와 깜빡임 · Esc 찾기 비우기 · Del · As-is 판 받기와 A · 다시 누르기 접기와 그림자). 답: As-is "미리보기"는 Preview의 As-is 판, 줄은 차례로 두 번(골라 둔 줄의 두 번 누르기만 Preview), 그림자는 두 Tree 다.
- To-be 고름은 고른 때의 묶음이 고름 밖으로 갈 때만 푼다 — 전의 결정 "Shift+J로 넓혀도 고른 섹션으로 Enter"를 지키려고(같은 묶음의 줄을 골라도 남는다). 펼칠 것 없음은 서버 머리 글과 같은 줄(보이는 첫 글 줄) 말고 줄 · 표 머리 줄이 없을 때(`lines-open.hasGroupLinesBelow`), To-be는 `n_lines` 0. 깜빡임은 누르기 처리 안의 Web Animations라 이펙트 예산 그대로.

- 공유 러너에서 `-n auto` 부하와 느린 CPU로 규모 시험 넷(asis · exact_match · recommend · unchanged)이 벽시계 예산을 넘었다. CI만 slow를 직렬로 · 예산 2배(`PERF_BUDGET_SCALE`), 로컬은 제품 예산 그대로(직렬 8개 통과 확인). 사용자 요청(12-07)으로 예산을 CI에서만 넓힘.

## 2026-12-07 — 기반 스모크 "부여 없는 직원"

- v2 시드가 qa.member에게 `bundle.create`를 직접 줘 "No grants" 찾기 검사가 v2.0.69부터 멈춰 있었다 — 부서로만 받는 qa.lead로 찾게 고침(상속 검사는 qa.member 그대로).

## 2026-12-07 — 바닥 시트 As-is 문단 탭 · 문단 Excel 숨긴 열

- 시트 짓기는 파일과 같은 `build_paragraph_sheet` 하나(열 고르기 · 잡음 줄 빼기 인자, 행 meta에 묶음 · `find_shared_cols`), 응답 꼴은 Export와 같게 하려고 `PreviewSheetOut`/`build_preview_sheet`를 `sheet_model`로 옮김(들여쓰기 `indents` 더함). 탭은 글쇠 없이 시작, 그 탭의 Space는 Result preview로. 극단 자료(7,000줄) 확인은 폴리싱 때.

## 2026-12-07 — 시트 미리보기 같은 값 흐리기

- 윗칸과 같은 칸 판정을 `sheet_model.find_shared_cols` 하나로 빼(결과 시트 규칙 그대로 — 빈 칸끼리도 같음으로 둠, 회귀 없음) 문단 시트(다음 스텝)가 함께 쓰게. 화면은 글 `#6B7076`(흰 종이 4.99:1 — #9AA0A6은 대비 감사 기준 4.5에 걸려 쓰지 않음) · 위 선 `#E8EAED`, 고른 행은 글 진하게.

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

## 2026-11-30 — 편집 lint hook을 이 저장소 파일로 한정

- `.claude/hooks/lint-edited.sh`가 편집한 파일 쪽 git 루트의 eslint·ruff를 돌려, 다른 클론 파일을 고치면 그 클론의 실행 파일이 돌았다(자동 보안 검토 MEDIUM, bpm b2ee9659와 같은 수정) — 파일의 git common dir가 `$CLAUDE_PROJECT_DIR`의 것과 같을 때만 lint, 워크트리는 그대로 됨.

## 2026-11-30 — frontend 세션에 AGENTS.md 싣기

- `frontend/AGENTS.md`(Next.js 16 바뀐 점 경고 · 저장소 함정 다섯)는 `next dev`가 만든 파일인데 Claude Code가 읽지 않아 쓰이지 않았다 — `frontend/CLAUDE.md` 끝에 `@AGENTS.md`를 불러 frontend 세션마다 실림.

## 2026-12-01 ~ 03 — v1.6.50 피드백 회차 (요약, 상세는 `docs/history/PROGRESS-archive.md`)

- v1 위에서 사용자 피드백 19가지(F1~F19)와 2단계 확인표 보완 · 디자인 검토 고침을 브랜치마다 dev에 올렸다(v1.7.29까지). 운영에는 올리지 않고 v2 재구성으로 넘어갔다(사용자 2026-12-03) — v1 코드는 태그 `v1-final`.

## 2026-12-04 — v2 모음(feat/v2) — 섹션 매핑 앱 한 바퀴

- 목적: v1(문장 잇기 · 검토)을 걷고, 옛 SOP를 번호 묶음으로 쪼개 → 사람이 묶음마다 To-be 섹션을 고르고 → 9열 Excel을 내는 v2를 같은 저장소 · 배포 자리에 새로 세운다(사용자 결정 2026-12-03, 옛 앱은 태그 v1-final). 착수 결정 K1~K10은 장부 `docs/superpowers/plans/2026-12-03-v2-ledger.md`.
- 결과: N01 뼈대 · 기준선 0001 · 묶음, N02 docx 업로드(변경 추적은 모두 수락하고 경고, 여러 파일은 고르는 순간 읽어 둠 — DRM 일괄 업로드 버그), N03 As-is 줄(v1 줄 만들기를 본문 그대로, 골든 35사례 일치) · 번호 앞 세 마디 묶음, N04 To-be 섹션 나무(WI Chapter 표 · SOP 조항), N09 세 칸 배정 화면(문서 · 묶음 · 줄, 아래가 이김, 고른 칩만 먼저 그림, 4xx 거절에 큐가 멈추지 않음, nginx gzip), N11 Excel · 미리보기 · 남은 일. Alembic 0001~0005.
- 주요 결정: 충돌은 묶음 revision 하나(최소한). 머리말 · 꼬리말 · 각주는 묶음 밖. 소수로 시작하는 글이 단계가 되는 꼴은 경고만. 최악 자료(묶음 1,310 · 섹션 1,500) 첫 그림 0.28–0.68초, /asis 64ms, /tobe 99ms, xlsx 0.33초. 게이트 pytest 1298 · vitest 613, FULL 스모크 143, 감사 셋 통과.

## 2026-12-04 — v2 모음을 dev에 (2.0.0)

- 모음 feat/v2(N01 · N02 · N03 · N04 · N09 · N11)를 dev에 합쳐 2.0.0. 요약은 바로 위 'v2 모음' 항목.

## 2026-12-04 — v2 N07 — 공장 · 기기 값

- 공장 · 기기 목록(axis_values)과 문서 축 칸: To-be 자동 읽기(사람이 고친 문서는 덮지 않음, 목록이 바뀌면 사람이 고치지 않은 To-be만 조건부로 다시 읽음), As-is 고르기, 추천 거름 filter_candidates_by_axis(N08이 잇는다). 판정은 정규화 함수 하나, 정규화하면 같은 이름 · 별칭은 409.

## 2026-12-04 — v2 N08 — 섹션 추천

- 추천은 쓰지 않는다(누르면 N09 저장, origin=recommended). 색인은 묶음 · 언어마다 메모리 캐시(상한 3 — 최악 색인 81MB 상주), 최악 합성 색인 0.13초 · 100묶음 0.02초. 다시 받는 동안 목록을 흐리고 숫자 · Enter 첫 추천을 막는다. 사람이 고른 문서 거름은 섹션이 없어도 풀지 않는다.

## 2026-12-04 — v2 N05 — 템플릿 점수 · 옛 꼴 물음

- 업로드 때 추출 자식이 템플릿 사실을 읽어 두고 check_template(항목 판정 한 곳)으로 점수를 매긴다. 템플릿이 바뀌면 업로드 때 남긴 작은 재료(스타일별 문단 수 · 작은 그림 MD5)로 참고 값만 다시 매긴다(사실 전체를 다시 읽지 않음, 그 사이 사람이 바꾼 종류 점수는 덮지 않음). 아이콘 크기 판정 is_icon_size는 extract/template_read.py 한 곳(N06이 쓴다).

## 2026-12-04 — v2 N10 — 바뀌지 않음 · Change summary

- 판정 judge_unchanged는 읽을 때 계산(저장은 사람의 뒤집기와 요약만). 문단을 나누거나 합쳐 경계만 달라진 글은 15자 이상 · 낱말 경계일 때 같음(contained). 사람이 쓴 요약이 있으면 뒤집기가 없어도 바뀜으로 본다(화면 · Excel 같음). To-be 쪽 견줄 줄에 마디 제목을 넣는다(번호 제목 줄이 늘 바뀜이 되지 않게). 큰 Chapter로 몰아 보내도 매핑 읽기 0.39초.

## 2026-12-04 — v2 N06 — 아이콘 사전

- 아이콘 판정은 N05의 is_icon_size 하나, 아이콘이 붙을 줄 규칙은 icon_rules.can_host_icon 하나를 As-is · To-be가 함께 쓴다(제목 · 묶음을 여는 줄 · 잡음은 받지 않고 다음 글 줄로) — 같은 문서를 양쪽에 올리면 Same text. 바뀌지 않음은 이름째 견준다. 배정 화면은 /mappings의 가벼운 수만 읽고 판은 열 때만.

## 2026-12-04 — v2 N16 — As-is 손질

- 자동 묶기는 규칙 다섯 그대로 두고(U19) 사람의 열쇠(key_start · key_pin)로 우회한다 — 판정은 asis_groups 한 곳. 손질로 사라지는 묶음의 매핑은 옮기고 되돌리기가 함께 되돌린다(대상 마디가 사라진 뒤에도 되돌리기가 막히지 않음). 줄 범위는 그 묶음 안의 줄만. 문단 Excel 되받기는 압축 폭탄 검사(open_safe_zip) 뒤에만 연다. 실사례 §B 일곱 곳은 도구 한두 번으로 풀린다.

## 2026-12-04 — v2 아침 답 반영

- 사용자 아침 답(2026-12-04) 아홉 가운데 반영 셋: bundle.admin 구성원 고치기(화면은 서버의 can_manage_members로), 안 쓰는 설정 · 의존성 걷기, 실사례 흔적이 있던 v1 문서 지우기. 나머지는 지금대로이고 숫자만 든 칸 ⚠는 설명 뒤 확정.

## 2026-12-04 — v2 N12 — AI 보조 순위

- AI는 순위 제안 행만 쓰고 매핑은 쓰지 않는다(새 불변식 검사). 예시는 사람의 저장 · 손질 · 되돌리기와 같은 트랜잭션에서 새로 고치고, 내용이 같으면 행을 그대로 둬 다음 묶음의 미리 받은 순위가 낡지 않게 한다(입력 해시는 후보 · 예시의 내용 집합). 예시 색인은 지난 것으로 바로 답하고 뒤에서 다시 짓는다. 미배정 · 후보 있는 묶음만 묻는다.

## 2026-12-04 — v2 N13 — 정답표 씨앗 · 추천 점검

- 씨앗도 보통 묶음과 같은 길(저장 한 번, 되돌리기 한 번, 예시 새로 고침 같은 트랜잭션). 사람이 고친 씨앗 행은 사람 행이 되어 다시 가져와도 남는다. xlsx는 압축 폭탄 검사 뒤에만 열고 칸 글 길이를 묶어 줄 해석은 스레드에서. 시험의 단계 문법 예는 합성 글만 — 실사례 예시 글이 들어갔던 커밋은 푸시 전에 하나로 다시 써서 이력에 없다.

## 2026-12-04 — 숫자 칸 ⚠ — 지금대로, 실자료 케이스 스터디

- 숫자만 든 칸 ⚠는 지금 규칙(같은 언어끼리)대로 두고, 실자료 점검 스크립트가 두 규칙의 ⚠ 수를 함께 찍게 했다 — 갈리는 문서만 화면에서 함께 본 뒤 정한다. 화면 동작은 그대로라 번호를 올리지 않았다.

## 2026-12-04 — 실사례 문서를 대외비로 다루지 않는다(규칙)

- 사용자 결정: 개발 스택 :4444는 사내 서버라 실제 문서를 올려도 되고, 실사례 문서(인계 `02-real-cases` · 실사례 docx · 정답표 · 템플릿)는 진짜 정보를 가린 자료라 다른 문서와 똑같이 쓴다 — 루트 CLAUDE.md · 명세 G11 · `gitlab-runner.md` · `v2-seed.md` · 할 일 문서 · 장부를 고침. 실서버 IP · 호스트명 · 시크릿 금지와 운영 덤프 대외비는 그대로.

## 2026-12-04 — 로컬 시험용 Claude 중계

- 가짜 AI는 배선만 보여 줘, 사내 GLM-5.3 자리에 실제 모델(기본 `claude-sonnet-5-5`, 사용자 결정)을 끼워 AI 경로의 답 품질을 로컬에서 보려고 `backend/scripts/claude_ai_proxy.py`(OpenAI 호환 → Messages API, 127.0.0.1:9998)를 둠. 앱 코드는 그대로 두고 `AI_BASE_URL`만 바꾼다 — "AI는 사내 모델로만" 원칙은 앱 안에서 지키고, 외부 호출은 개발 전용 스크립트 하나에 가둠(`anthropic`은 requirements-dev에만, `test_app_calls_no_external_model`이 `app/`의 벤더 SDK import를 막는다).
- 옮김: reasoning low/high/생략 → effort low/medium/high, json_object → "JSON 하나만" 시스템 글 + 울타리 벗기기, 429·529 → 503(backend가 5xx만 다시 시도), 임베딩 501. 거절은 서버 쪽 대체(`fallbacks: "default"`)로 넘기고 `CLAUDE_PROXY_FALLBACKS=0`으로 끈다. 합성 자료 전용.

## 2026-12-04 — v2 검토 뒤 수정안 받음

- 실자료 검토(As-is 34 · To-be 41 · 템플릿 3 · 참고 매핑표 4)에서 나온 14가지를 `docs/superpowers/plans/2026-12-04-v2-review-fixes.md`로 두고 장부 "후속 수정" 표로 차례를 잡음. 결정 U-a~U-h(⚠ 언어 상관없이 · 참고 매핑표 · ko에서도 영어 낱말 · 병합 칸 이어받지 않음 · 묶음 지우기 · 아이콘 되살리기 · Documents → Assign · 원본 보기)를 장부 "사용자 답"에, 실자료 점검 결과를 할 일 문서 4-1절에.

## 2026-12-04 — 후속 C2 — 화면 용어 정리

- 사용자 결정 U-b · U-h · U-c대로 ko · en 문구 · 설명서 · 명세 · 배포 문서의 용어를 바꿈(코드 식별자 · API · DB는 그대로, backend/CLAUDE.md에 대응 한 줄). 옛 낱말은 `i18n-messages.test.ts`가 잡는다(`기기`는 앞에 한글이 붙지 않은 것만 — 옮기기).

## 2026-12-04 — 후속 C1 — ⚠ 언어와 상관없이

- `find_order_breaks`의 언어별 비교를 걷고 하나로(배정 화면 ⚠ · 내보내기 남은 일 함께). 점검 도구도 `breaks` 하나로. 한/영 반쪽 · 번갈아 쓴 문서는 둘째 반쪽 번호가 이미 나온 번호라 여전히 ⚠ 없음(시험).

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

## 2026-12-03 — 같은 문장 찾기 (4-D F7)

- 찾기는 C2 FE `normalizeIdentity` + 부분 일치로 화면에서만(R8), 접기는 기존 `buildFoldPlan`에 New 문장 ↔ 줄 대응을 더해 씀. 걸린 것이 없는 탭은 접지 않고 '다음 문서' 안내. 검토 뒤: 접은 표 안 칸이 걸리면 그 표를 펴 보이고, AI 거르기 띠에 걸린 박스를 접지 않으며, 연습 화면에서도 F · Ctrl+F, New 문서가 없으면 Ctrl+F를 가로채지 않음, 글은 목록이 바뀔 때만 미리 정규화.

## 2026-12-03 — 표째 잇기 (4-C F4)

- 판정을 `table_link.plan_table_link`로 꺼내 사람 저장(`_settle_table_types`)과 AI 계획이 함께 쓴다 — 칸 글 비교(C2)가 들어가 운영 표는 다시 저장할 때만 종류가 바뀐다. 표째 저장은 한 줄 잇기 명령에 `table` 칸을 더해 사유 창 · 끊기 길을 그대로 썼다(요청 하나). F4-R6 짝 표는 표가 한/영 짝을 맺지 않아 해당 없음(시험으로 못 박음).
- 검토 막음 1: 칸 번호를 Old만 떼어 평소 놓기도 '수정'이 되던 것 → 양쪽 전체 글 · 번호 뗀 글로 견줌. 스모크에서 렌더 중 `liveRef` TDZ(단추 줄 미리보기)로 New 표 머리 메뉴 · 표째 단계가 죽던 것을 그려진 보기에서 읽게 고침.

## 2026-12-03 — 하위 따라 잇기 (4-E F18)

- 하위 찾기와 짝 짓기 차례(번호 끝 → 같은 글 → 비슷 하한 이상 → 차례, 열린 줄 수가 언어마다 2배를 넘으면 차례 짝 없음)는 서버 `children_plan.py`에만 두고 화면 사본은 없다. 띠는 D8대로 이은 New 박스 아래(그 박스가 안 그려지면 Old 박스 아래, 그것도 없으면 칸 머리), 판은 같은 글 판과 같은 인스펙터 자리(하나만 열림). 연습 경로는 늘 빈 계획.
- 검토 권함 3 고침: 다른 언어 줄을 통째로 건너뛰어 절을 못 닫던 것(부모의 쌍둥이만 건너뜀), 번호 마디 수와 제목 단계를 따로 견줌(다시 1부터 매긴 본문 번호는 절을 안 닫음), New 표 칸 짝은 같은 글 판처럼 꺼진 채.

## 2026-12-03 — Excel 첨부 양식 (6-A F11)

- 결과물 A 줄(단위마다)과 `/outputs/a`는 그대로 두고 `sheet_model`이 A 줄을 접어 두 시트를 같은 줄 목록에서 함께 낸다(Tracking은 첫 시트와 같은 행, Row는 의미 묶음 번호). 상태 → 셀 값 · 취소선은 `read_line_state` 한 곳. 화면 표시는 미리보기 줄 `meta`(C7)로만. 검토 뒤 짝이 다른 자리로 가면 행마다 제 언어 글(짝 반쪽 삭제 취소선이 남의 글까지 긋던 것), 고아 번역 줄 KeyError, 번호 없는 새 문서 둘이 한 행으로 합쳐지던 것을 고쳤다. 파일 머리의 As-is / To-be 띠 줄은 사용자 결정 거리(아침에 볼 것).

## 2026-12-03 — New 제목 잇기 · 제외(제목) (5-A F8)

- 스키마 없이 `RULE_HEADING_TARGET = 3` 이상 추출만 제목 새 문장을 만들어 옛 문서는 그대로(검토가 규칙 1 · 2 계획이 예전과 같음을 무작위 3000벌로 확인). 제외(제목)은 줄 상태에만 다섯째 값 `excluded`(읽을 때 계산), 단위 응답은 네 값 + `title_excluded` — 단위 목록 `?status=` · 같은 글 후보 SQL 사본은 저장 상태 그대로(화면이 쓰지 않거나 이으면 이음이 이김이라 숫자가 어긋나지 않음). 6-A Excel(`read_line_state`) · 4-E 하위 따라 잇기(`TEXT_TARGET_KINDS`)와 잇기.
- FULL 스모크가 잡은 회귀 넷 고침: 제외 판정 질의를 늘 한 번(문서 보기 질의 수 고정), 화면 `markNew`가 `kind` 없이 보내던 제목 저장 422, Pair view를 끈 뒤 용지 끝 조각이 칸 밖으로 밀리던 것(바로 옮기고 되맞춤). 템플릿 보기의 제목은 제 언어 절반에.

## 2026-12-03 — 제외(제목) 칩 폭 (끝 확인 고침)

- 밤샘 끝 배치 감사(극단 자료)에서 결과물 A의 새 칩이 틀 밖으로 나가 A4 둘이 실패 — 칩 글만 짧게, 시트 미리보기 · Excel 글 `Excluded (heading)`은 그대로.

## 2026-12-03 — 디자인 검토 고침 — 미리보기 · 결과물 글

- 사용자 '버그성 디자인은 고쳐'에 따라 검토 48건 중 잘림 · 끊김 · 대비 여섯. 시트 최소 폭 1180 → 1000px, `--sheet-faint` 2.6 → 5.7:1(화면만, xlsx 값은 그대로) — 대비 감사가 이 색을 빼던 두 줄을 지워 이제 감사 대상.

## 2026-12-03 — 디자인 검토 고침 — Assigned 라벨

- 두 수 모두 같은 스냅숏 규칙이고 세는 범위(삭제 · 그림 포함 여부)만 달라 계산은 그대로 두고 라벨만 맞췄다. Excel B Flow 시트의 같은 이름은 파일 양식이라 그대로(사용자 결정 거리).

## 2026-12-03 — 디자인 검토 고침 — Assign 잘림 · 겹침

- 칩은 글자 단위 말줄임 대신 container query 문턱에서 이름을 통째로 숨기고(`Tooltip whenClipped`), 오른쪽 칸 머리는 첫 ID만 글로 — 스모크는 머리 글 대신 `data-ids`를 읽게 바꿨다(같은 check 수, 짝 단계 넷이 이것 때문에 처음 실패).

## 2026-12-03 — 디자인 검토 고침 — Documents · 관리 · AI 작업

- `.doc-state` 간격 6px, Roles Grants 열 sticky(불투명 토큰 바탕), AI 팝오버 폭 440 → 520px와 제목 `flex-1` — 완료 줄 한 줄(≤36px)은 배치 감사로 확인.

## 2026-12-03 — v1.6.50 검토표 읽기 전용 사본

- 기능 확인표 · 디자인 검토표(claude.ai 아티팩트)를 회사 PC 등 다른 로컬에서도 보게 `docs/qa/2026-12-03-v1650-review/`에 정적 HTML + 사진으로 둠 — 저장소 연결 없이 글만, 사용자 답은 싣지 않고 지휘 세션의 '이미 고침' 21건만. 기능 확인표에는 합성 시드 스모크로 찍은 장면 사진 18항목.

## 2026-11-21 — 버전 규칙: 개발 번호를 그대로 운영에 (`chore/version-policy`)

- 운영 번호의 끝자리가 늘 0이고(정식 업데이트마다 MINOR를 새로 만들었다) 개발에서 본 번호와 달라 헷갈린다는 사용자 판단 — `dev` 번호를 그대로 태그해 운영에 올리고, 운영 뒤 첫 `dev` 푸시에 MINOR, 급한 수정은 운영 줄의 PATCH(번호가 `dev`와 겹치지 않는다). v1.5.0 뒤 첫 앱 변경 푸시가 1.6.0.
- 정식 업데이트를 가볍게: 버전 커밋 없음, CHANGELOG는 줄들 위에 제목·배포 메모만, 설명서 그림은 바뀐 장면만, CHANGELOG·PROGRESS 보관은 `release-docs.test.ts` 크기 상한(각 4만 바이트)이 알릴 때 따로. 설명서 머리 `version`은 `X.Y.Z`로, `manual-content.test.ts`가 CHANGELOG 최근 릴리스 제목과 줄(MAJOR.MINOR)을 대조한다.

## 2026-11-21 — md 점검 고침 (`docs/md-audit-fixes`)

- 오늘 버전 규칙에서 설계·계획 삭제를 크기 시험 쪽으로 옮겨 계기가 없어졌던 것을 정식 업데이트 준비로 되돌림. 루트 CLAUDE.md의 지난 기록 문장·세 곳에 겹친 설명서 그림 규칙을 줄이고, `sync-checklist.md`를 이 저장소의 파일(`.env.example`·compose `environment:`·기능 맵·설명서)로 바꿈.
- 끝난 신뢰 기반 계획 문서를 지움 — 아직 쓰일 스텝 4-3의 생각은 문단 분리 요청서로 옮기고, 코드 주석은 파일 이름만, 문서 링크는 글로 낮춤.

## 2026-11-21 — 폴더 CLAUDE.md 줄이기 (`docs/slim-folder-claude-md`)

- **폴더 CLAUDE.md 줄이기(브랜치 `docs/slim-folder-claude-md`, 문서만)** — `backend/CLAUDE.md`(42KB)·`frontend/CLAUDE.md`(16KB)는 그 폴더를 다루는 세션마다 실리는데 "핵심 구조"가 한 줄 수천 자의 글 벽이었다. 흐름·파일 목록·이력은 새 살아 있는 문서 `docs/architecture/backend.md`·`frontend.md`로 원문 그대로 옮기고, 폴더 CLAUDE.md에는 자리·불변식·금지 규칙과 절 번호 링크만 남겼다(약 15KB·8KB). 구조를 바꾸면 두 파일을 같은 커밋에서 고친다.

## 2026-11-22 — 끝난 설계 하나 정리 · "스텝" 표기 (`docs/spec-trim`)

- 기능별 설계 가운데 코드·살아 있는 문서가 전혀 가리키지 않는 `four-step-workflow`만 지움(보수적으로, 사용자 결정) — 나머지는 코드 주석·제품 명세·`docs/architecture`가 절을 가리켜 남김. 루트 CLAUDE.md의 "걸음"을 사용자가 쓰는 "스텝"으로.

## 2026-11-22 — 끝난 설계에서 인용된 부분만 남김 (`docs/spec-extract`)

- 제품·기반 명세 밖의 끝난 기능 설계 16개와 계획 2를 지움(사용자 결정) — 코드·문서가 가리키는 절(`D3`·`§5.2`·`G3`·"1걸음에서 정한 것")만 `docs/architecture/decisions.md`의 `## <stem>` 절로, 계획 2의 "API 계약" 블록은 `docs/architecture/api-contract.md`로 글자 그대로 옮기고 전체 경로 인용을 고침. 전문은 git 이력. 문서 규칙에 같은 정책을 적음.

## 2026-11-22 — 스모크 실패 단계만 다시 돌기 · 전체 실행은 FULL=1 (`chore/smoke-rerun-failed`)

- 11-20~22 세션 기록을 재 보니 도구 시간 9.7시간 중 스모크가 3.7시간(38%), 217번 중 71번이 ONLY 없이(전부) 돌았고 실패 뒤 다시 돌기가 잦았다. 실행기가 실패한 단계 이름을 `.dev/smoke-failed.txt`에 남기고 `ONLY_FAILED=1`로 그 단계만 다시 돌며, ONLY도 FULL=1도 없으면 멈춘다(규칙을 실행기로 — 교정 사다리).
- 같은 기록에서 pytest 1.2시간 · 하위 에이전트 31번 중 27번 opus — CLAUDE.md에 `--lf`와 일에 맞춘 model 고르기 한 줄씩.

## 2026-11-22~26 — 관리 화면 다듬기 (`feat/admin-polish`, v1.6.19에 `dev`로)

- 관리 메뉴 코드 검토(하위 탭 주소·부여 이름 언어 버그 둘, 두 줄 표·한 명씩 부여 불편)와 시안 세션 결정을 `docs/design/2026-11-22-admin-polish-design.md`에 모음 — 부여 목록+상세, 사내 AI 일괄 등록은 로그인 ID 기준(이름은 브라우저가 ID로 바꾸고 못 바꾼 이름은 지움, 사용자 결정), batch API, 이어 불러오기, 2단 전환 규칙, 머리글자 원은 겹친 명단에서만. 눌러 보는 프로토타입은 `docs/design/admin-polish/prototype.html`. 구현은 스텝 0~8 브랜치로.
- 구현(모음 브랜치 `feat/admin-polish`, 2026-11-25~): 스텝 0 — 하위 탭을 주소에(`?tab=access&sub=`), 부여 대상 이름을 화면 언어로(직원 디렉터리·부서 표, 없으면 서버 이름). 스텝 1 — `POST /api/access/grants/batch`(회수 먼저·추가 나중, 한 트랜잭션, 이미 있음/없음은 거절하지 않고 skipped·unknown·missing으로, 항목마다 기록) — 스텝 2의 여러 역할 더하기·되돌리기가 쓴다(사내 AI 등록은 빠졌다). 스텝 2 — 부여를 목록+상세로, 유효 권한 조회 항목을 흡수(옛 `sub=lookup` 주소는 부여로), 역할 여러 개 더하기(`grant-add-pop`, 키 A)와 5초 되돌리기 회수, 30개씩 이어 그리기. 새 CSS는 `styles/admin.css`(`.adm-*`)만, 공용 부품·`components.css`는 그대로. 스모크는 조회·회수 단계를 같은 뜻으로 옮기고 되돌리기·고르기·키보드를 더함. 스텝 5 — 관리 본문(`.adm-scope`)에서만 표 모양(줄 52px·좌우 16px·짝수 줄·올린 줄 선택색)을 `styles/admin.css`로 얹음, 홈·작업 기록 표의 계산값이 앞뒤로 같음을 잼. 스텝 6 — 왼쪽 메뉴 묶음 제목(사람·권한 / 운영 / SOP 기준), 표준 골격 한 줄(키는 영문 제목 아래, 조용한 편집 칸, 하위 항목 칸은 눌러 펼침). 스모크에 줄 높이·펼침·묶음 확인을 더함. 스텝 7 — AI 지침에 읽을 이름(`guidelines.name.<key>`, 모르는 키는 내부 이름 그대로)과 버전 타임라인, 본문 560px 상자 스크롤 없앰, Bundle에 상태 알약·진행 막대·구성원 머리글자 요약·패널 제목. AI 층·지침 키·시드는 그대로(스텝 3이 나중에 `prompt.grant`를 더함). 스텝 4 — 역할 × 권한 표(칸을 눌러 켜고 끔, 바뀐 칸·받은 대상 건수 저장 띠, 저장 전 확인, 받은 대상 명단 → 부여에서 역할로 거르기, 폼 권한 묶음 + `permission.<key>.hint`). 저장 직전 역할을 다시 받아 표를 연 뒤 바뀌었으면 아무것도 쓰지 않고 멈춤(서버 버전 확인은 Alembic이라 뺌). effect 2 → 0이라 기준선을 낮춤(사용자 승인 2026-11-26). 역할 삭제 단추 미리 끄기는 409 스모크 단계를 바꿔야 해서 미룸. 스텝 8 — 변경 기록을 날짜 묶음·종류 알약·찾기·30건씩 이어 불러오기로(서버 `GET /api/access/audit?before=<기록 id>`, 시각이 같아도 빠지지 않게 (시각, id)로 끊음, 공용 훅 `use-cursor-list`), 배치는 한 작업 한 줄, 동기화 미설정이면 실행 기록 칸을 숨기고 설정되면 최근 실행 요약 한 줄, AI 사용량 합계·천 단위. 스텝 3(2026-11-26 다시 넣음, 쪼개기 먼저의 `table-follow-3-ai`보다 먼저) — 사내 AI로 부여 등록: `POST /api/access/grants/ai-read`는 요청 안 동기 호출로 읽기만 하고(지침 `prompt.grant`, Alembic 없음) 서버가 AI가 옮겨 쓴 이름·ID·부서를 직원·부서 표에 맞춘다. 창은 지금 부여와 맞춘 미리보기(새로·이미 있음·회수·받은 적 없음·확인할 줄), 동명이인 고르기, 고른 줄만 batch로. 사용자 결정으로 실명 금지를 예외 대신 완화 — AI는 사내 모델로만, 실명·로그인 ID는 필요할 때(루트·backend CLAUDE.md, 명세 §8.5). 그래서 이름 → ID 바꾸기·`[이름 지움]`·서버 재검사는 하지 않음. 끝 점검 — 극단 자료(worst) 배치 감사의 관리 항목을 돌려 좁은 창(1120)에서 Bundle 표가 넘치던 것을 고침(칸 여백 줄임, 만든 날 열 감춤). 문서 — 빠뜨렸던 `docs/architecture` 두 파일과 시스템 설명서 글을 맞춤(그림은 정식 업데이트 때, 폴더 CLAUDE.md는 사용자 확인 대기).

## 2026-11-25 — 쪼개기 먼저 설계 (`docs/split-first`)

- T/F 피드백 15건 · 회의 결정 · 11-23 명세를 쪼개기 관점으로 다시 묶어 다음 패치 설계를 썼다(`docs/superpowers/specs/2026-11-25-split-first-design.md`, 2026-11-25 승인). 결정: 새 문서 생성 쪽은 모두 숨김, 문단 안 언어별 한 박스, Old 규칙을 New에도, 양 단 New도 같은 용지, 새로 올리는 문서부터. 시안 1차 답 반영: 앞부분은 "삭제 · 삭제 취소", 고른 것에 따라 단추 줄 바꿈(한쪽이면 손질, 양쪽이면 잇기), 여럿 고름 강조, New 표 벗기기를 넣음, 자동 칸 추천 스모크 변경 승인. 시안 2차 답 · 코드 대조 반영: 삭제 취소 · 사유 쓰기 늘 보임, 단추 한 줄, 표 칸 표시, 표 여럿 벗기기, Claude API는 매핑 패치 때 합성 문서로만. **New 편집을 Ctrl+Z로 되돌리면 New 문장이 중복되는 결함을 찾음**(스텝 0 `fix/new-edit-undo`). 시안 3차 답: C 시트 가림, 시험 변경 승인, Ctrl+Z 결함만 먼저, 반응속도(6-1절)를 넣음 — 실측 `Del` → 다음 박스 366ms, 0.15초 연타 5번 중 3번 사라짐. 11-23 명세 17개 항목은 모두 확정 · 모두 범위(원문을 `specs/2026-11-23-assign-feedback-2.md`로 넣음, 겹치는 곳은 설계 11-1절 — F2의 To-Be 이동 · 새 문서 추가만 숨김 결정으로 보류). 구현 계획은 `docs/superpowers/plans/2026-11-25-split-first.md`(브랜치 35개, 다섯 파일 + 장부), 구현은 다음 세션.
- 합성 문서로 확인한 것: 한 문단에 한/영이 섞인 문서를 배치가 "한/영 따로"로 잡는다, 제목 스타일 조항은 New에서 이을 박스가 없다, 짝 판이 넓은 창에서 용지 폭을 줄인다(860 → 752).

## 2026-11-26 — 짝 판을 열어도 보던 자리 그대로 (`fix/pair-spot-scroll`)

- 쪼개기 먼저 2a. 판이 열릴 때 용지 폭을 줄이던 것이(1920에서 860→752) 자리가 튀는 까닭이라, 폭은 두고 옆으로만 비킨다(`planSpotPlace`). 재현 스모크가 고치기 전 실패 · 고친 뒤 통과. Part 탭을 오가며 낡은 `.sheet`를 보던 것은 검토에서 잡아 같이 고침.

## 2026-11-26 — New 편집 되돌리기의 중복 (`fix/new-edit-undo`)

- 쪼개기 먼저 0. 단계 되돌리기가 문장을 되쓰기 전에 새 문장 맞추기가 먼저 만들어 단위 하나에 둘이 되던 것 — 되쓸 단위는 맞추기가 건너뛴다(`restoring_unit_ids`). 검토에서 둘을 더 고침: 번역 행의 NULL 정렬이 sqlite · postgres에서 갈리던 것, 단계에 안 찍힌 중복 행에 붙은 남의 이음은 확인 없이 떼지 않음(409).
- 결과물 C의 칸 안 순서는 아직 새 문장 id 순(계획 범위 밖).

## 2026-11-26 — 좁은 화면에서 오른쪽 칸 떼기 (`feat/inspector-float`)

- 쪼개기 먼저 2b. 같은 `aside`를 띄워 다시 마운트하지 않고, 높이는 창의 70%로 고정(줄이 바뀌어도 Confirm 제자리). 계획 밖에 셋을 더함 — 접힌 채 편집하면 펴기, 뜬 동안 알림을 내림, 두 칸 끝 빈 칸(끝 줄을 판 위로 굴리게). 새 이펙트 없음.

## 2026-11-26 — 문단 안 언어별 박스 (`feat/split-rule-2`)

- 쪼개기 먼저 5a. 추출마다 규칙 번호(`split_rule`)를 남기고 편집은 그 추출의 규칙으로 — 이미 올린 문서의 박스는 하나도 안 바뀐다(시험으로 못 박음). 정답 문서 21개(`tests/split_golden/`), 남은 xfail은 R3 · R4 몫.
- 검토에서 잡아 고침: 칸 안 캡션 문단의 둘째 줄이 캡션과 겹치던 것(커버리지 실패), PDF 문서 번호 · 줄표 줄에서 문장 중간이 끊기던 것(계획과 달리 앞 줄이 문장 끝일 때만 — 지휘자 판단). 자동 보안 검토 셋(긴 입력의 계산량)도 고침.
- 규칙 1을 보는 시험 파일은 입력 · 기대 그대로 `legacy_split_rule`로 돈다. 시연 시드에 묶음 하나(SYNTHETIC 10 문단 박스)를 더해 7~9번 묶음 id가 하나씩 밀린다.

## 2026-11-26 — 새 문서 생성 쪽을 숨김 (`feat/hide-drafting`)

- 쪼개기 먼저 1a. 상수 · 개발 전용 스위치 하나(`isDraftingOn`, 운영 빌드는 늘 false)로 숨기고 자료는 그대로 둔다. 스모크는 숨긴 기능을 쓰는 단계만 켜고 돌린다.
- 검토 막음 둘: 문장 번역을 확정 · 지운 뒤 상자가 남던 것, 번역의 출처 문장을 나누면 어느 줄에서도 닿지 않아 검토 요청이 막히던 것(숨기기 전부터 있던 막힘) — 묶음 단위 `GET /translations/open` 목록으로 풀었다. 출처가 없는 번역은 지우기만.

## 2026-11-26 — 다른 Bundle로 이동 제거 (`fix/remove-bundle-move`)

- 쪼개기 먼저 1b. 만드는 길만 없애고 자료 · 서버 API는 둔다. 검토에서 H(보류)와 초안이 생긴 뒤의 잇기 · 삭제가 읽기 전용을 풀던 것을 막음(저장된 값 기준) — 명세 F2-R7 글자 그대로. 부르는 곳이 없어진 Combobox도 걷음(effect-baseline이 줄었다).

## 2026-11-26 — Assign 반응 시간 재기 (`perf/assign-measure`)

- 쪼개기 먼저 3a. `pw-perf-assign.mjs`에 글쇠 · 연타 · 필터 · 번호 시나리오, 서버는 `app.timing` 로거 하나만 켜 저장 시간을 JSON 한 줄로(원문 · 이름 없음). 검토에서 앱에 logging 설정이 없어 INFO가 버려지던 것을 잡음. 측정 결과 문서는 3b 앞뒤를 재서 `docs/qa/2026-11-assign-perf.md`에.

## 2026-11-26 — New도 같은 쪼개기 규칙 (`feat/split-new-parity`)

- 쪼개기 먼저 5c. 규칙 2 추출만 띠 표 · 조항 제목을 같게 읽고 절 경로도 그때만 바꾼다. 검토 막음 하나: New 칸 모양 전환이 형제 칸의 확정을 묻지 않고 보류로 돌리던 것 — 구경꾼 규칙을 `detach_targets`에도(은퇴하는 칸의 있던 같은 문제도 함께). 이음이 풀리면 Old 줄 · 진행 수를 다시 받는다.

## 2026-11-26 — 번호 칸 창에 확인 · 취소 (`feat/number-cell-buttons`)

- 쪼개기 먼저 4d. Enter와 확인이 같은 판정을 쓴다. 점 기호 · None 창은 그대로.

## 2026-11-26 — 명령 큐 (`fix/assign-command-queue`)

- 쪼개기 먼저 3b. 순수 모델(`lib/command-queue`)과 훅(`use-command-queue`)으로 떼고 이펙트 기준선은 15 → 14. CPU 4배 · 289박스에서 Del → 다음 박스 471 → 61ms, 0.15초 간격 5연타가 5개 모두(전 2개).
- 검토(fable)에서 고침: 글쇠 자동 반복이 줄줄이 삭제하던 것, Undo 지름길이 고름을 잃어 뒤의 Del이 말없이 사라지던 것, 나가기 확인의 버리기가 누른 판단까지 버리던 것. 자동 보안 검토의 낙관 잠금 구멍(받은 값으로 보내던 것)도 막음.
- 보류(H) · 배정 취소(U) · 일괄은 지금 저장 뒤 규칙대로 머문다(6-1절 "다음 박스 규칙은 지금 저장 뒤 규칙과 같다"를 따름, A1-R2 글자와 다름 — 장부 물음).

## 2026-11-26 — 움직임이 누른 순간 시작 (`fix/assign-instant-motion`)

- 쪼개기 먼저 3c. 접힘 · 번호는 큐 상태에서 파생하고 벗기기는 `begin().commit()/revert()`로 나눔. 다시 표로 머리의 전환 자리를 안쪽으로 옮겨 처리 중 알약이 줄 높이를 밀지 않게. 새 이펙트 없음.

## 2026-11-26 — 필터를 켠 용지도 덩어리로 (`perf/assign-filter-chunks`)

- 쪼개기 먼저 3d + 측정 결과 문서. 검토에서 묶음을 펼쳐 120칸을 넘나들면 용지 전체가 다시 마운트되던 것을 고침(덩어리 여부를 펼침에 안 바뀌는 칸 수로). 덩어리 값마다 변이 시험으로 조임. 목표(필터 J 60 · Del 100ms 안)를 이뤄 진짜 가상화는 열지 않음.

## 2026-11-26 — 본문 앞부분 · 개정 이력 제외 (`feat/split-front-matter`)

- 쪼개기 먼저 5b. 판정은 `noise.py` 순수 함수, 규칙 2로 새로 쪼갠 문서만. 검토에서 본문이 저절로 지워질 수 있는 꼴 셋(한/영 따로, 절차 안 목록 "1.", 이력이 끝까지 먹음)을 잡아 판정을 좁혔다 — 헷갈리면 표시하지 않는다(정답 문서 G22~G28, 의심 꼴 26개). 그 결과 개정 이력은 제목 + 글 두 줄 이하 + 이력 표 하나까지로 명세("같은 단계 제목까지")보다 좁다.
- 삭제 취소 · 사유 · 여기부터 본문은 큐를 지나되 장벽이 아니다(계획 T7) — 응답 전에 누른 Del · H · Enter · R은 알림을 띄운다. 자동 보안 검토 둘(숫자 꼴 글자의 ValueError, O(n²) 훑기)도 고침.

## 2026-11-26 — Enter는 늘 확정 단추 (`fix/assign-enter`)

- 쪼개기 먼저 4a. 무엇을 확정할지는 `lib/primary-model`, 누른 자리는 `lib/assign-key-target`(순수 모델). 검토에서 고침: 추천 첫 로딩 중 다른 카드가 확정될 수 있던 것, 오른쪽 칸 링크의 Enter. 브라우저에서 잡은 것: 위쪽 거르기 단추를 누른 뒤 Enter가 거르기를 다시 누르던 것 — 마우스로 누른 위쪽 줄도 포커스를 용지로. 5b와 맞물려 삭제된 블록 단추를 누른 뒤의 Enter가 다른 줄을 확정하던 길도 막음.

## 2026-11-26 — Assign 글쇠 목록 하나로 (`feat/assign-keymap`)

- 쪼개기 먼저 4b. 삭제된 줄의 U · R · ⇧U · ⇧R(5b)도 목록으로 옮김. 검토에서 고침: 되살아난 Tab의 저장 차례가 뒤집히던 것, R 뒤에 친 글자가 장벽 뒤 명령으로 되살아나던 것, 낡은 글쇠를 알리던 문구 둘(설명서 전체를 보는 검사를 더함). 덩어리 시험(`paper-chunks`)은 바쁜 기계에서 5초를 넘어 시간 제한만 30초로.

## 2026-11-26 — Space 미리보기 다듬기 (`feat/space-preview-trim`)

- 쪼개기 먼저 8(계획 5)의 하나. Section No.는 빠질 줄까지 세고 나서 줄만 뺀다. Outputs 내보내기 · Excel A 파일은 그대로(Assign 미리보기에서만 위치 글자를 뺌). 체크 16가지를 검토에서 모두 돌려 봄.

## 2026-11-26 — Excel A 삭제 줄 취소선 (`fix/excel-a-strike`)

- 쪼개기 먼저 8의 하나. Old text 칸에만, 이어진 줄마다. 검토에서 삭제를 보류한 줄의 경계 시험을 더함.

## 2026-11-26 — 되돌리기 중 누른 줄이 고름을 지킴 (`fix/undo-follow-after-click`)

- 3b 뒤에 찾은 결함(4c 스모크가 드러냄): 같은 박스를 다시 고르면 늦은 따라가기를 남기는 규칙 때문에 Del이 옮겨 간 줄을 누른 뒤 고름이 되돌린 줄로 튀었다. 사람의 고름은 늘 따라가기를 버리고(`isPickedOver`), 큐의 다시 시도는 따로 `restore`로 되살린다(검토가 잡은 회귀).

## 2026-11-26 — ⇧J ⇧J · ⇧K ⇧K 합치기 (`feat/assign-merge-keys`)

- 쪼개기 먼저 4c. 무장은 순수 모델 `merge-arm-model`, 실행은 우클릭 메뉴와 같은 길. 검토에서 처리 중인 박스 · 이웃의 막음을 더함. 스모크의 Esc 단계가 3b의 늦은 따라가기 결함을 드러내 `fix/undo-follow-after-click`으로 먼저 고침.

## 2026-11-26 — 진행 숫자를 처분별로 (`fix/progress-by-disposition`)

- 쪼개기 먼저 8의 하나. 세 사본(snapshot · outputs/review · progress-model.ts)을 함께 바꿈 — 검토에서 합성 자료 16벌로 서버와 화면의 1,424값을 맞대 어긋남 0, 검토 조건은 전과 같음. 대시보드의 "묶음 전체" 참조 수가 연 문서 하나만 세던 것도 고침. 큰 문서 판정 시험을 벽시계 대신 읽은 줄 수로.

## 2026-11-26 — fix/ai-suggestions-retire — 편집이 바꾼 Unit의 AI 제안 거두기

- 편집(`_write_change`)이 은퇴시킨 Unit의 분류 · 묶기 제안을 stale로 거두고, 되돌리기 단계에서는 이번에 거둔 id만 빼서 되살리지 않는다(번역 제안의 stale은 전처럼 되돌린다 — 검토가 찾은 회귀를 고침). 받아 보류한 줄이 가리키는 제안은 남긴다(`keep_linked`).
- 알약 · 수락 창 · 개요가 안 정한 줄의 제안만 센다(`countLiveOffer`). 구조 편집 · 되돌리기 뒤 제안 목록을 다시 받는다 — 스모크가 '되돌린 뒤 옛 캐시가 다시 세어짐'을 찾아 고침. `WAITING_KINDS == OFFERED_KINDS - HIDDEN_AI_KINDS`를 불변식 시험으로 묶음.

## 2026-11-26 — 모음 feat/table-follow — 짝 표 고르기 · 규칙 따라 하기 · AI 따라 하기

- 1 짝 표: 영어 표의 짝 한글 표를 꼴 · 토큰 · 뜻(임베딩, 운영은 꺼짐)으로 고르고 애매하거나 점수 미달이면 사람이 고른다(새 표 `table_counterparts`, Alembic 0040). 가중치는 계획 식으로는 계획 자신의 시험이 성립 안 해 0.2·꼴+0.3·토큰+0.5·뜻으로.
- 2 규칙: 한글 표의 순서 · 삭제 · 합치기 · 들여쓰기 · 번호를 행 짝으로 맞춰 칩으로 보이고, 적용은 `follow_table` 편집 하나(되돌리기 한 번). 검토가 순서만 있는 계획 422 · 한 줄 적용 꼬리 줄 · 삭제만 적용 뒤 Undo가 잘못 켜짐을 찾아 고침. 스모크가 머리 글이 폭 0으로 사라지는 결함을 찾음.
- 3 AI: 행이 규칙으로 안 맞으면 `table_follow` AI 작업(Alembic 0041, CHECK 값 하나)이 같은 꼴 제안을 내고 사람이 받는다. 알약 · 수락 창 · 대기 수에는 들지 않는다. 낡은 차례로 순서를 되돌리던 것 · 한 줄 적용 채택 기록을 검토 뒤 고침.

## 2026-11-26 — 모음 feat/new-paper — New 용지 · 두 고름과 단추 줄 · New 손질

- 6-1: 이미 쓴 New 문서를 `Paper`로 그리고 얹기 층을 둠. 6-2: 고름을 Old · New 쪽마다 하나로, 단추 줄 `buildPickBar`가 화면 · 글쇠 · 확정 단추의 뜻을 한곳에서 정함, 잇기는 명령 하나(그 자리 메뉴 없앰). fable 검토 두 번이 숨은 확정 · 되돌리기 문서 어긋남 · 출처 없음 두 번째 Enter 갈아 끼움을 찾아 고침.
- 6-3: New에서도 Old와 같은 손질(표 벗기기 · 다시 표로 · 번호 · 나누기 · 제목 · 줄 순서 손잡이 · 삭제 블록 되돌리기 · 여기부터 본문), New 표를 바꾸기 전 n · m을 물음 — 6-3 전 운영 금지 조건(New의 거짓 제외를 되돌릴 화면 없음)이 풀림. 스모크가 Shift+누르기 선택 범위 · New 줄을 확정으로 셈 · 되돌리기 중 쌓인 Ctrl+Z를 버림(명령 큐, fable 한 번)을 찾아 고침.

## 2026-11-26 — feat/assign-two-level-pick (계획 4-1) dev에

- 누른 조각(pickedId)과 배정 박스(boxId)를 `pick-scope-model`로 갈랐다(C1-R1~R5). 칸을 눌러도 Del · U · 잇기 · 확정 · 끌기는 표째, 다듬기(언어 · 번호)만 누른 칸.
- 이웃한 짝의 다른 조각은 `data-mate` 대신 `data-group="pair"` — 스모크 locator 셋을 같은 검사 수로 따라 고침. 양 단에서 New를 마지막에 누르면 Shape 맨 위가 누른 New 조각(검토 고침, `pickShapeScope`).

## 2026-11-26 — feat/assign-tables-tab (계획 5) dev에

- 표 탭 · 본문 표 접기를 Old · New 용지에(E2-R1~R5, S15), 접힘은 문서마다 브라우저에 기억(`use-folded-tables`, 새 effect 없음). 표 탭도 같은 `Paper` · `strips`라 `renderFollow`가 그대로 뜬다(사용자 답).
- 접힌 표 안 줄은 J/K와 확정 뒤 다음 줄 고르기에서 건너뛴다(검토 고침, `readStepTab`). 성능은 dev v1.6.23과 극단 시드로 견줘 긴 문서 J · Delete · 스크롤이 잡음 안(세워 둘 조건 ② 아님).

## 2026-11-26 — feat/assign-table-menu (계획 4-2) dev에

- 표 칸 · 벗긴 표 줄의 우클릭 메뉴를 "이 칸" · "이 표" 구역으로(C2-R1~R4, ⇧D 제외), 항목 호버 · 포커스에 닿는 칸을 칠한다(`menu-section-model` · `menu-reach-model` · `ReachPaint`, 칠 상태는 메뉴 안).
- 메뉴의 AI order 켜짐 · 꺼짐을 ⇧O와 같은 `readUnwrapOrderReason`으로 모음, 한 단 New의 칠은 그린 용지 쪽으로(검토 고침).

## 2026-11-26 — feat/assign-multi-mark (계획 4-3) dev에

- Shift로 고른 줄(Old `checked` · New `checkedNew`)을 `multi-mark-model`로 이어진 덩어리마다 inset 테 · "n줄 고름" 꼬리표, 줄마다 칠 · 왼쪽 막대(막대 쪽 직각) · 오른쪽 체크로(§9). 용지의 `pickedIds`는 짝 고르기와 New Ctrl 고름만, Shift 고름은 `checkedRows`로 따로.
- 접힌 표 안 줄을 Shift로 고른 채면 표가 펴진다(검토 고침). 여럿 고른 동안은 묶음 꼬리표를 그리지 않는다.

## 2026-11-26 — feat/split-by-sentence (계획 4-6) dev에

- `SplitSentencesOp`(`split_sentences`)를 `_write_change` 길의 편집 하나로(§9) — 경계는 규칙 1(`RULE_LEGACY`) 고정, 판단 · 짝 · New 새 문장까지 되돌리기 한 번(검토 뒤 시험 더함). 글쇠 ⇧S는 새 `when: "sentence"`(언어 글쇠의 막는 까닭을 빌리지 않게).
- 메뉴가 한 줄 늘어 키 큰 메뉴가 박스 위 · 아래 어디에도 안 들어가면 박스 옆으로 비켜 선다(`placeLinkMenu`, Assign 우클릭만 — 지운 줄 메뉴가 박스를 덮던 스모크 실패).

## 2026-11-26 — feat/assign-multi-merge (계획 4-4) dev에

- `MergeRowsOp`(`merge_rows`) · `SetLayoutTablesOp`(`set_layout_tables`)를 `_write_change`의 `_Change` 하나로(§9) — 짝 줄은 언어끼리 합쳐 다시 짝, `payload.merged`로 합친 박스의 조각 · 풀기(`find_merged_pieces`, 옛 기록은 지금 규칙). Alembic 없음.
- opus 검토가 바깥 표 + 칸 안 캡션 달린 안쪽 표를 함께 벗기면 캡션이 은퇴한 표 단위에 매달리는 것을 찾아 고침(차례로 벗긴 것과 같게). 합치며 짝에 드는 외톨이 Unit의 AI 번역도 `create_pair`처럼 쓸어 냄.

## 2026-11-26 — feat/assign-pair-bracket (계획 4-7) dev에

- 고른 박스의 떨어진 짝이 둘 다 보이면 왼쪽 괄호선(`resolvePairBracket`, Old · New 같음)을 긋고 안내 줄을 숨긴다(E1-R1~R4). 재는 이펙트는 `use-pane-measure.ts`로 옮겨 effect-baseline 109→107 · 타이머 74→73.
- 검토 뒤: 고를 때 안내 줄이 섰다 숨으며 내용이 밀리던 것을 같은 높이 빈 자리로 막고(재기 전 · 괄호선 동안), 선색을 `--accent`로(28% 선은 1.6:1이라 대비 시험 더함).

## 2026-11-26 — feat/assign-multi-pick (계획 4-5) dev에

- ⇧G로 고른 줄을 넣고 빼고(Shift+클릭과 같은 `toggleOldChecked` · `toggleNewChecked`, 한쪽에 넣으면 다른 쪽 비움), 위쪽 바에서 삭제 · 배정 취소 · →KO · →EN · 합치기 · 표 벗기기(G1-R1~R4). 일괄 배정 취소는 서버 요청 하나(`bulk` action `clear`, 낡은 줄 하나면 409로 아무것도 안 바뀜) · 되돌리기 한 칸.
- 고름은 일괄 뒤 그 자리에 머문다(사용자 결정, 계획 T3의 "다음 박스로"는 따르지 않음). opus 검토 뒤 일괄 취소 응답에 보류로 바뀐 형제 줄의 revision을 실어 이어 누른 글쇠가 409로 멈추지 않게.

## 2026-11-26 — feat/unwrap-continue-numbers (계획 5) dev에

- Old 표를 벗기면 첫 칸 숫자를 위 번호 아래로 잇는 `continue_numbers`를 벗기기 뒤 따로 한 칸으로(D1-R1~R5, New는 저절로 안 함 §11-1), 번호가 있는 줄을 합치면 뒤 번호 당기기(D1-R6, 여럿 합치기 포함). 규칙 사본 셋(`numbering.py` · `continue-number-model.ts` · `rule-cases.json`)이 같은 답. Alembic 없음.
- opus 검토 막음 고침: "저절로 이은 번호"를 적용 중인 `continue_numbers` 기록이 쓴 값과 같을 때만으로 좁혀, 사람이 번호만 고친 한글 표가 손댄 표로 읽히게(따라 하기 · 문단 Excel). 이미 벗긴 운영 표는 다시 매기지 않는다.

## 2026-11-26 — 정식 업데이트 전 자동 검사 · 고침 (v1.6.31 → v1.6.32)

- 전체 스모크 `FULL=1`(`2ccff578`) 2522 통과 · 1 흔들림(New 판 그림 캡션). 같은 흔들림의 두 번째 고침이라 `readCaptionLine`을 맞을 때까지 다시 읽고 실패 글에 본 값을 남기게 함(`test/smoke-caption-settle`, 기대값 그대로).
- 감사 넷(`f2e20b78`): overlap · contrast · manual-shots 통과, layout `DS=worst` 196 중 5 실패. 관리 역할 표 1120 넘침(X0 · A11)은 제품 결함 — 켜진 칸의 `sr-only`(absolute)가 위치 기준 없는 스크롤 상자를 빠져나가 문서를 넓혔다: 감싸개 `position: relative`, 긴 역할 이름 `clamp-2`(`fix/admin-roles-fit`, v1.6.32). 낡은 기대값 둘은 사용자 승인("다 처리")으로 고침 — P1 Excel 미리보기 탭 5 → 4(1a §14), A4b는 W1 옛 줄이 738이라 번호 칸 마지막 20개에 네 자리를 넣어 잰다(`test/layout-audit-stale`). 고친 넷 모두 다시 통과.
- 정식 업데이트 체크리스트 HTML을 읽기 쉽게 다시 씀(항목마다 제목 · 볼 것 목록 · 버전 칩 · 정할 것 띠, 섹션별 셈, 남은 것만).

## 2026-11-26 — 1차 피드백 개선 (v1.6.32 → )

- 스크롤 막대(`fix/scrollbar-near-reveal`, v1.6.33): macOS 오버레이가 아니라 앱 CSS가 막대를 늘 투명하게 두고 스크롤 중에만 보이던 것 — `nav-host`의 같은 배선에 포인터가 스크롤 상자 오른쪽 끝 40px 안이면 `.is-scroll-near`(흐린 색)를 붙임. 조상 상자 찾기는 가리킨 요소가 바뀔 때만.
- 글쇠(`feat/assign-tab-keys`, v1.6.34): Tab/⇧Tab = J/K, 들여쓰기는 ` · ⇧`(사용자 요청). 접근성 — Tab은 용지(`.pane-body`)에 포커스가 있을 때만 옮기기, 단추 줄 · 오른쪽 칸 · 위쪽 줄은 브라우저 기본. ` 는 자리(`event.code === "Backquote"`)로 받는다 — 맥 한글 입력은 ₩, Shift는 ~를 친다.
- 짝 판 두 번 누름(`fix/pair-dblclick-panel`, v1.6.35): 판의 바깥 누르기 닫기(`useDismiss`)가 안내 줄의 첫 mousedown에 판을 닫아 용지가 가운데로 돌아오는 동안 둘째 누름이 빗나갔다 — `useDismiss`에 `keepOpenOn`(`.pair-hint`). Playwright `dblclick`은 사이가 없어 재현되지 않아 150ms 사이를 둔 두 번 누름으로 스모크 검사를 더함(고치기 전 실패 확인).
- 스모크 표 접기 흔들림(`test/smoke-fold-settle`, 시험만): `[new-pair] Collapse folds the table…`가 dev 코드에서도 3번에 1번 빈 글(`innerText` "")로 실패 — 접는 움직임 중 한 번 읽던 것을 T 안에서 맞을 때까지 다시 읽고 실패 글에 본 값(줄 · 머리 수)을 남김. 기대값 그대로, 혼자 4/4 통과. 7e의 글 기다리기 · smoke-caption-settle에 이어 같은 꼴(한 번 읽기)의 세 번째 고침.
- 참조 칸 이름(`feat/ref-section-forms`, v1.6.36): 조사 결과 참조 칸은 정상 동작(제목 스타일 + 이름 목록)이었고 목록에 Form이 없었다 — `_REF_SECTION_NAME`에 form(s) · 서식 · 양식, 조각을 and · & · , · 및으로 한 번 더 나눠 조각마다 통째로 맞춤("Forms and equipment" · "Formulation"은 닫힘). 굵은 글 제목은 여전히 열지 않음. Reference 아래가 안 된 실제 사례 · 표 꼴 개정 이력(6)은 실제 문서로 분석한 뒤.
- 밀린 명령 이름(`feat/assign-queue-labels`, v1.6.37, 사용자 결정 1-A): 박스를 잡은 명령은 그 박스 칩 "Queued · X"(같으면 ×n, 섞이면 +n), 박스 없는 명령(Undo · Redo · 장벽 뒤 글쇠)은 Undo 옆 `assign-queue-global` 하나. 규칙은 `command-queue.ts` `listQueueWaits` · `formatQueueWait`, 칩 순번 대신 개수. 나누기 이름 Cut → Split(단추와 같게). `assign:` 1516 통과.
- 키보드 그림(`feat/assign-keyboard-map`, v1.6.38, 사용자 결정 3-A + 화면 피드백 셋): 처음 자판 전체 · 파스텔 채움은 "낡아 보임" → 예전 시안 모양(둥근 타일 · 큰 글쇠 · 짧은 이름) 요청 → "자판 전체는 좋음, Esc 자리 현실화" → 75% 배열(Esc · F열 · Del 위 줄, 화살표를 블록 안에) · Graphite 톤(중립 타일 + 종류 아래 띠, 앱 토큰만). 글쇠 표(`ASSIGN_KEYS`)에서 그림(`keyboard-map-model.ts`), 창이 떠 있는 동안 누른 글쇠는 `data-pressed` · 기능 있으면 `data-flash`(effect 없이 onKeyDown). `Modal` 크기 `board` 하나 더함.

## 2026-11-26 — F7b 양 단 New 칸 메뉴 (feat/new-cell-menu-two-pane)

- 양 단 New 칸 · 머리 · 제목 · 캡션 · 그림 우클릭 = 한 단 메뉴(`buildMenuSections(…, doc)`), Shift+F10 · 메뉴 글쇠는 마지막 고른 쪽(`readMenuKeyTarget`) — 사용자가 자는 동안 추천안(New 박스에서도 열기)으로 정함.

## 2026-11-27 — F5 단추 줄 라벨 (feat/pick-bar-labels)

- 순수 CSS container query로 단추 줄 이름 접기, 못 하는 손질도 이름 + 까닭은 툴팁, ⋯는 줄 오른쪽 끝(에이전트 판단 그대로). 넓은 박스 가운데에 단추가 오게 되어 짝 판 스모크 단계는 박스 글 자리를 누르게 따라 고침.

## 2026-11-27 — Fm 메뉴가 이동 뒤 열린 채 남던 결함 (fix/user-menu-close-on-nav)

- nav-host의 capture click이 `stopPropagation`해 항목의 `closeAll`이 안 불렸다 — nav-host는 그대로 두고 user-menu · ai-jobs-indicator가 경로가 바뀌면 렌더 중에 닫는다(새 effect 없음). 연습 페이지 스모크가 찾음.

## 2026-11-27 — F9 연습 페이지 (feat/practice-page, 스텝 4개)

- 설계 · 계획(opus) → 스텝 1 백엔드가 합성 docx로 뽑는 연습 자료 JSON + 신선도 시험 · 2 `api.ts` 앞 가짜 서버(25경로, 업무 규칙 사본 없음) · 3 `/practice` 띠 + 실제 Assign(`useRouteBundleId` 한 줄) · 진입 두 곳 · 4 과제 12개 자동 ✓.
- opus 검토가 막은 것: 실제 Assign에서 밀린 저장이 /practice로 옮길 때 버려짐 → `/bundles/<id>`는 id로만 가름(-1만 가짜). D22 짐작(확정 op)이 틀려 잇기/확정은 `focus_target_id`로 가름. 연습 스모크가 앞부터 있던 메뉴 결함을 찾음(v1.6.41).

## 2026-11-27 — Fh 문서 하나인 칸 머리 줄 (fix/assign-new-head-fit)

- `.pane-head > * { flex-shrink: 0 }` 때문에 하나뿐인 문서 제목 `.pane-title`이 줄지 않았다 — Old · New 모두 `Truncate` + `flex-shrink: 1; min-width: 4ch`. 연습 화면(1120, 과제 칸 펼침) 그림에서 찾음. overlap 감사 새 장면 `assign-pane-head-narrow`(고치기 전 16 문제를 잡음).

## 2026-11-27 — 설명서 그림 — 바뀐 장면만 (docs/manual-shots-1-6)

- 새 장면 넷(practice · assign-keyboard-map · assign-queued(저장을 6초 늦춰 칩을 띄움, mutates라 맨 끝) · assign-new-cell-menu(합성 묶음을 만들고 지움))과 다시 찍은 셋(user-menu · assign · assign-link), 설명서에 그림 줄 넷.

## 2026-11-27 — v1.6.43 정식 업데이트 준비 (`chore/release-1.6.43`)

- CHANGELOG `## v1.6.43 — 2026-11-27` 제목 + 배포 메모(Alembic `0038`~`0041` 더하기만, v1.5.0 운영 배포 기록이 없어 운영이 v1.4.0이면 v1.5.0의 `0035` 행 변경도 함께 — 굵게) · 검증 결과, 설명서 머리 · 루트 CLAUDE.md 상태 줄 · README 버전 · 프런트 체크리스트 HTML(1차 피드백 셋 · 감사 결과).
- 끝난 설계 · 계획을 지움: 쪼개기 먼저 설계 · 계획 `-0`~`-5`, 연습 페이지 설계 · 계획. 코드 · 문서가 인용하는 절만 `docs/architecture/decisions.md`로 글자 그대로 — `## 2026-11-25-split-first`(§4-1 · §5 · §6-1 · §7 R3 · §8 · §9 · §11-1 · §14), `## 2026-11-25-split-first-3` · `-4`("정한 것"), `## 2026-11-26-practice-page`(§2~§7 · §10). 11-23 명세는 F2-R1~R5(숨긴 새 문서로 보내기) 보류라 남기고, 장부는 main 합친 뒤 지운다.

## 2026-11-27 — F9b 연습 화면 말풍선 (feat/practice-coach)

- 시안 A(스포트라이트) + 완료 플립(사용자 11-27). 오른쪽 과제 칸 · 좁은 창 접기를 지우고 `practice-coach.tsx` · 자리 셈 `coach-place.ts` · 공용 훅 `use-target-rect.ts`(effect 1, 화면 쪽 effect · 타이머 0, 넘어가기는 `animationend`). 막은 클릭을 막지 않는다.

## 2026-11-27 — Space 시트 높이 끌기 (F10, v1.6.45)

- Space 시트 위 손잡이를 끌어 작업 화면 높이의 30~90%로 조절하고 보기 설정에 기억한다(사용자 11-27, 이번 정식 업데이트에). 비율 기준은 시트가 아니라 작업 화면(손잡이 offsetParent 버그 고침), 스모크 `assign: Space preview`에 끌기 단계.

## 2026-11-27 — 늘 실리는 md 다이어트 (`docs/env-diet`)

- 모델이 기본으로 하는 것(단순하게 · 고칠 곳만 · 범용 보안/시험/오류 규칙)을 늘 싣는 글에서 빼자는 사용자 점검 — 루트 CLAUDE.md + rules 41KB → 24KB. guidelines는 이 저장소만의 것(물을 때 · 멈춤 · 말하기)만, 범용 6개는 `conventions.md` 하나로, `git.md`는 커밋 · dev 푸시 버전만 남기고 정식 업데이트 · 급한 수정 · 문서 정리는 `docs/deploy/release.md` + `/release`로, docs 폴더 정책은 `docs/README.md`로. `/agile`은 루트 "작은 수정은 직접"과 겹쳐 지움.
- 같은 날 저장소 밖에서: 겹치는 플러그인(karpathy · code-review · code-simplifier)과 context-mode는 전역, claude-mem · claude-md-management는 이 프로젝트(`.claude/settings.local.json`)에서 끔.

## 2026-11-27 — 원본 보기 (F11, 모음 `feat/original-view`)

- Space 시트 "원본 보기" 탭 — 서버는 Unit → 원본 XML 경로만(`GET …/original-places`, 표 · 그림 Unit은 표 경로 · `pos_seq` 블록), 원본 파일에 ETag 캐시. 브라우저가 책갈피 표지를 심어 `docx-preview`로 그림자 뿌리 안에 그리고 앱이 쪽을 나눈다(종이 크기가 없는 장은 Word 기본 A4). 그리개 CSS · 링크는 거른다(보안 검토 두 번), CSP는 nginx라 다음 일.
- EMF · WMF는 사용자 결정으로 1차에 — `rtf.js` EMFJS가 글자 · 비트맵 · 타원을 건너뛰어(합성 EMF 비교) `emf-converter/lite` 4.28.1로(같은 img의 PNG 2배, 5초 넘으면 빗금). 그린 원본은 시트를 닫아도 문서 넷까지 남겨 다시 열 때 그대로(자리 조회가 바뀌면 다시 그림).
- 스텝 넷을 하위 에이전트로(서버 sonnet ∥ 그리개 opus → 시트 opus ∥ EMF sonnet), 지휘 세션이 스텝마다 diff 검토 · 게이트 · 스모크. 새 npm 의존성 `docx-preview` 0.4.1 · `jszip` 3.10.2 · `emf-converter` 4.28.1.

## 2026-11-27 — 원본 보기 · Space 시트 고침 (v1.6.47~v1.6.49)

- v1.6.47 쪽 나누기에 문단 바깥 여백까지 셈(`FULL=1`이 첫 장 23px 넘침을 잡음), v1.6.48 칠은 4px 번지고 막대는 그 바깥, v1.6.49 양 단에서 New를 골라도 Space 시트를 켜 둠(`isNewEdit`가 껐다).

## 2026-11-27 — UI 다듬기 넷 (v1.6.50, 모음 `feat/ui-polish-1127`)

- 사용자 넷 + 후속: 단추 줄 호버 진동(`:has(:hover)`가 형제를 접고 올린 단추는 240px에 묶여 포인터에서 빠짐 → 호버는 색만, 이름은 툴팁, 소스 검사 "hover never re-lays out siblings"), 우클릭 메뉴 동안 줄 유지(줄이 이미 떠 있던 박스만 — 다른 박스는 메뉴 덮침 때문에 그대로) · ⋯ 바로 열기, 삭제 줄 포커스의 Space(`data-space-pick`), 연습 안내형(결정 D25~D27), 맥 안내 제외.
- 하위 에이전트 넷(opus 셋 · sonnet 하나, 워크트리마다) → 모음에서 vitest · 연습 · Assign 스모크. 준비 커밋 내용을 v1.6.50으로 다시 맞춤.


## 2026-11-21 — v1.5.0 정식 업데이트 (`dev` → `main`)

- v1.4.1~v1.4.19(Assign 시험 피드백 B1–B13)를 릴리스 항목 하나로 모으고, CHANGELOG v1.4.0은 아카이브로, v1.4.0 뒤 PROGRESS 항목은 이 파일로 옮겼다. 사용 설명서 · 시스템 설명서 그림을 다시 뽑고 설명서 버전을 1.5로. 끝난 계획 `2026-11-20-assign-test-feedback-plan.md`를 지웠다 — 결정은 명세(B13 §164) · 사용 설명서 · `docs/qa/feature-map.md` · 이 파일의 B 항목에 있다. 신뢰 기반 계획 · 문단 분리 요청서는 남김.
- 검증 중 찾은 것: 워크트리가 복제한 원본 체크아웃의 `node_modules`가 Next 16.4.3에 머물러(잠금 파일은 16.4.5) `next build`가 보안 경고로 멈췄다 — 워크트리에서 `npm ci`로 맞춘 뒤 통과. 원본 체크아웃도 `npm ci`가 필요하다.

## 2026-11-21 — B13 WI 상위 선택 · 참조로 찾은 상위 (`feat/wi-parent-optional`)

- 실효 상위는 `snapshot.TargetDocInfo.effective_parent_ids`(직접 → 참조) 하나로, 결과물 C 순서 · 머리 · 7.2 자동 목록 · 채움 검사 · AI 분류 라벨 · 후보 라벨이 모두 이것을 읽는다. 참조 상위는 `load_ref_parent_ids`가 읽을 때 센다(New SOP 문서의 최신 추출 · 활성 REF 단위 · `unit_refs` confirmed 번호, `refs.normalize_ref_code`로 견줌) — 저장 없음, To-Be 응답 `ref_parent_codes`로 화면에.
- 계획과 달라진 것: 참조는 올린 SOP(입구 2)에만 있는데 입구 2 SOP의 결과물 C는 골격이 아니라 파일의 절을 따라 7.2 자동 목록 · 채움 검사가 없다 — 그래서 참조 상위가 실제로 보이는 곳은 Documents · C 머리 · 순서 · AI 라벨이다(참조 줄은 그 SOP의 References 절에 이미 있다). 7.2 · 채움도 같은 함수를 읽게 두었다.
- Documents: 여러 SOP가 참조한 WI는 번호 순 첫 SOP 아래만 온전한 줄(펼침 · 끌기 · testid 중복 없이), 나머지 SOP 아래는 읽기 줄(`ToBeRefEchoRow`). 상위도 참조도 없는 WI의 **No parent SOP** 알약은 경고색에서 옅은 색으로(이제 받는 자료). Assign 새 문서 더하기 · AI 목록 읽기는 파일이 없어 참조가 없으니 상위 필수를 그대로 둠. 스모크 "WI는 상위를 골라야 올린다" 검사는 B13 결정대로 "비워도 올린다"로 바꿈(기대를 낮춘 것 아님).

## 2026-11-21 — B12 업무흐름도를 간이 그림으로 (`feat/flowchart-figure`)

- 뒤따른 보안 검토(v1.4.18): 그리기 값(선 굵기 · 글자 크기)은 문서가 적은 것이라 그리기 쪽에서 묶었다 — 이미 저장된 신호도 거치므로 추출기가 아니라 렌더러에서.
- 그린 그림을 어디 둘지(계획 §5 B12-2)는 **저장하지 않고 보낼 때 그리기**로 골랐다 — 추출기가 도형 재료(EMU 자리 · 모양 · 선 끝 · 글)를 기존 `source_blocks.signals`에 `drawing`으로 남기고, 그림 블록 `image_part`를 `#drawing`(ZIP 부분 이름은 `#`로 시작하지 않음)으로 둬 `has_image` · 결과물 그림 찾기(`image_part IS NOT NULL`)가 그대로 돈다. 새 표 · Alembic · 백업 규칙 변화가 없고, 그리기를 고치면 다시 올리지 않아도 바뀐다(PNG는 약 50ms).
- 도형 그림이면 `_walk_inline`이 그 안으로 내려가지 않아 글상자가 텍스트 상자 문단이 되지 않는다. `mc:AlternateContent`는 이미 Choice만 읽어 VML 대체 갈래 글도 안 나온다. 그림 안 글은 보기 응답 `figure_texts`(위에서 아래 · 왼쪽부터)로만 — 용지 그림 줄의 `<details>`(그림 탭 카드도 같은 그리기). 상한: 도형 500 · 그림 1000×3000px. 실사례 30개 흐름도 대조는 사용자 PC에서.

## 2026-11-21 — B11 벗긴 표 AI 순서 제안 (`feat/ai-unwrap-order`)

- 새 AI 작업 `unwrap_order`(`ai/unwrap_order_job.py`, 경로 `POST /ai/unwrap_order {document_id, table_id}`): 표 하나 = 작업 하나, 표 id는 작업 `payload`. 보내는 것은 원문 표 Markdown과 덩이 줄(id · 글 · 원래 행 · 열)뿐. 답이 덩이 줄의 순열이 아니면 `invalid`(경고 `order_mismatch`). 제안 `content = {table_id, unit_ids, reason}`은 그대로 `reorder_unwrapped`로 보낼 수 있다. 채택 기록은 split 전용이던 것을 `record_manual_adoption`(split · unwrap_order)으로 넓힘.
- 명세와 다르게 정한 것: 낡음 기준을 문서 revision이 아니라 **덩이 자체**(최신 추출 · 줄 id와 글의 해시)로 — 문서 어디든 편집하면 revision이 올라 사람이 일하는 동안 거의 모든 제안이 낡는다. 사람이 그 사이 순서만 바꾼 것은 낡음이 아니다(여전히 같은 줄의 순열).
- 화면: 상태는 새 훅 `use-unwrap-ai.ts`(effect · 타이머 없음 — `useLoaded` · `useAiJobs` 재사용), 미리 보기 판정은 `unwrap-ai-model.ts`. 작업 중 칩은 `/ai/status`의 종류별 끝난 수가 요청 때 기준에 닿으면 걷힌다(표별 상태가 없어 두 표를 연달아 물으면 걷히는 차례가 실제와 다를 수 있음). 놓기는 `runUnitEdit`에 더한 `afterOk`로 편집이 받아들여진 뒤에만 채택을 남긴다.
- 스모크: 벗긴 표 머리 글 전체를 "↺ Back to table"과 견주던 두 검사를 머리 단추 둘(✦ AI order · ↺ Back to table)로 고침(머리에 단추가 늘었기 때문 — 기대를 낮춘 것 아님). 새 단계(AI가 켜진 backend에서만): 미리 보기 → 놓기 → 되돌리기, 다시 물어 그대로 두기. 가짜 AI는 받은 줄 차례를 거꾸로 답한다. 긴 줄에서 "n → m" 칩이 글을 덮지 않는 것을 화면에 주입해 쟀다(겹침 0).

## 2026-11-21 — B10-3 캡션 지정 길 넷 (`feat/caption-pick-paths`)

- 우클릭: 글 대상의 위/아래 캡션 항목(`caption_attach_prev/next` + `prevBundle/nextBundle`)을 `caption_of` 줄들로 바꿈 — `listCaptionHolders`가 가까운 표·그림 5개(자리 거리 → 원문 자리 차이)를 고르고 줄마다 `holder`(번호 · 거리 · 쪽)를 싣는다. 묶음 대상의 "위/아래 문장을 캡션으로"는 그대로. 다듬기 줄의 글 대상 캡션 단추는 없어졌다(캡션은 우클릭 · 캡션 자리가 맡음).
- 줄 고르기는 짝 고르기(`pairFrom`)와 같은 꼴: 상태 `captionPick` · 안내 띠 · Esc · `handleOldClick` 앞단 가로채기, 판단은 끌어 놓기와 같은 `resolveCaptionDrop`. effect · 타이머는 더하지 않음. `slotPlaces`를 그리는 중에 읽게 돼 `buildUnitMenu` 앞으로 옮김(TDZ).
- 검증: frontend 1,904 · lint · tsc, assign 스모크(새 단계: 우클릭 줄 · 줄 고르기 · Esc · 되돌리기 통과). 전체 스모크의 "언어 바꾸면 모양 전환" 단계가 두 번째 Ctrl+Z에서 응답을 못 기다리는 일이 두 번 있었으나 그 단계만 새 DB로 돌리면 19/19 — 메뉴를 다 지난 뒤의 되돌리기라 이 변경과 무관한, 전에도 기록된 흔들림으로 봄.

## 2026-11-21 — B10-2 캡션 규칙 넓히기 (`feat/caption-any-line`)

- 캡션 가능 = 문장 · 제목 · 묶음이 풀린 칸 문장(서버 `CAPTIONABLE_KINDS` + `group_unit_id` 검사, 프런트 `getCaptionRefusal` 하나 — 메뉴 모델의 사본은 걷음). 거리 제한을 걷어 서버 `_measure_caption_distance` · `get_place_distance` · `CAPTION_REACH`(rule-cases 상수 포함)를 지웠고, 블록 자리는 후보 순서 잣대로만 남겼다. 그림 묶기 후보는 이웃 그림의 일이라 프런트 상수 `FIGURE_GROUP_REACH = 2`로 남김.
- 후보 순서: 자리 거리 → 원문 자리 차이. 같은 바깥 표 안(자리 0)은 위 · 아래를 원문 차례로 정하고 "같은 표 안"으로 적는다 — 칸 안 줄은 블록이 안쪽 표보다 앞이라 위 · 아래 구분이 원문 읽기 차례와 다를 수 있어 거리 0은 방향을 적지 않는다. 결과물 A의 캡션 위치는 명세가 권한 "캡션 자리"(`표 n 캡션` · `그림 캡션`, 대상 표의 첫 행에서 올린 캡션은 칸 좌표 그대로).
- 검증: backend 전체(거리 제한을 박아 둔 옛 시험 둘을 새 규칙으로 고침), frontend 전체, assign 스모크 1,076(첫 실행 1건 실패 · 다시 돌려 통과 — 알려진 흔들림), 합성 업로드 화면(벗긴 바깥 표 · 안쪽 표 캡션 자리 후보).

## 2026-11-21 — B10-1 칸 안 캡션 · 캡션 읽기 넓히기 (`feat/caption-extract`)

- B10을 스텝 셋으로 나눔(B10-1 추출 · B10-2 규칙 넓히기 · B10-3 지정 길 넷). B10-1은 추출기 8: 칸 블록을 쪼개지 않고 칸 블록 신호 `captions`([시작, 끝, 안쪽 표 첫 칸 seq])로 줄 범위만 가리키고, `build_unit_drafts`가 그 줄을 캡션 Unit(`table_id` 없음, 안쪽 표 묶음)으로 만든다 — 명세 권장대로 캡션은 안쪽 표 쪽. 번호 칸은 캡션 줄에 붙지 않는다.
- 합성 문서로 화면을 보다 찾은 것: 바깥 표 바로 뒤 "<표 2>"가 위 표로 갔다(먼저 만난 묶음이 갖는 규칙). 템플릿 자리(표 위 · 그림 아래)를 모든 묶음이 먼저 보고 남은 묶음만 반대쪽을 보는 두 바퀴로 바꿨다(칸 안도 같은 규칙) — 옛 시험 둘의 기대를 이 규칙으로 고침. 괄호 꼴은 옛 시험이 "머리 아님"을 박아 두었으나 명세대로 머리로 바꿈(rule-cases `caption_heads`로 프런트 사본 대조).
- 떼기 · 안쪽 표 벗기기는 바깥 칸 줄로 돌아간다(`_build_freed_caption`이 대상 표의 칸일 때만 첫 행, 다른 표의 칸이면 그 표 단위 · 벗긴 표면 묶음 없음). 프런트 캡션 칩의 "첫 행" 판정도 블록의 표가 대상 표일 때만(`cellTables`), 용지는 바깥 칸에서 그 줄을 빼고(`isOtherTableCaption`) 안쪽 표 머리에 접는다. 검증: backend 3,185, frontend 1,900+, assign 스모크 1,076, 합성 업로드 화면(바깥 표 그대로 · 벗김).

## 2026-11-21 — 벗긴 표 안 벗긴 표의 Section No. (`fix/nested-cell-numbers`)

- B9가 남긴 끝 사례를 사용자 결정으로 고침("자주 있을 수 있고 경험 통일성을 해친다"): 줄이 덩이 하나가 아니라 덩이 사슬(바깥 → 안쪽, `_list_blocks`)을 지니고, `build_section_numbers`는 열린 덩이마다 돌아갈 번호를 쌓는다 — 안쪽 덩이로 들어갈 때는 지금 번호를 복사해 이어받고, 나갈 때만 그 덩이(와 안쪽)의 칸 번호를 버린다. 칸 번호는 열린 어느 덩이의 돌아갈 값에도 넣지 않는다. 합성 업로드 시험(칸 "1" 안 안쪽 표를 둘 다 벗김 → 안쪽 줄 "1", 표 뒤 "5.")과 단위 시험(안쪽 칸 "A"는 안쪽 표 안에서만). 검증: backend 3,166, 문단 시트 스모크 단계.

## 2026-11-21 — B9 문단 Excel에 편집 반영 (`feat/paragraph-sheet-edits`)

- 시트 모형에 미리보기 전용 줄 값 둘(`SheetRow.deleted` · `unit_ids`)과 칸 `strike`를 더했다 — 파일과 미리보기가 같은 줄이라는 계약은 그대로(지운 줄도 파일 행), 화면만 지운 줄을 숨긴다(`listShownItems`, 고른 지운 줄은 `data-mark="deleted"`). 미리보기 머리 "n rows"는 파일 행 수 그대로 두고 범례에 지운 줄 안내를 더했다(행 수를 숨긴 수만큼 빼면 잘린 창의 위 · 아래 수와 어긋난다).
- 한 행 묶기(9-c): 확정 배정(`assigned` + `confirmed`)이고 New 문장이 하나뿐인 Old 줄끼리 시트 차례로 이어지면 한 행 — 섹션 번호는 묶기 전 줄로 세어 뒤 줄의 번호 물려받기가 그대로다. 나누어 여러 문장으로 간 줄은 묶지 않는다. 시트 글은 영어 한 벌이라 Remark는 "Deleted"(명세의 "삭제"를 바꿈).
- 칸 번호 범위(내 판단 그대로): `number_source == cell` · 사람이 안 고침 · 띠 표 제목 줄 아님인 번호만 그 벗긴 덩이(`find_line_table`) 안에서 쓰고, 덩이를 나오면 칸 번호를 뺀 번호 상태로 돌아간다(`build_section_numbers`가 두 상태를 든다). 합성 §6-3(절 "5." 아래 숫자 칸 표 → 벗김)으로 업로드 경로 시험 — 고치기 전에는 표 뒤 문단이 "3"이었다. 안쪽 벗긴 표로 들어갈 때도 바깥 칸 번호가 풀리는 끝 사례는 남겼다.
- 들여쓰기: 용지 `getRowLevels`를 `numbering.build_row_levels`로 옮기고 rule-cases(`row_levels`, `MAX_ROW_LEVEL`)로 대조. Excel 들여쓰기 = 단계 − 1(맨 바깥은 0). 옛 추출(번호 범위 없는 추출기 5 전)은 용지가 절 번호로 셈하지만 시트는 번호 칸 값으로 셈한다.
- 덤: B8이 남긴 설명서 굵은 글 `**◀ ▶**`(화면 라벨이 아니라 `manual-content.test.ts`가 dev에서 실패)를 보통 글로.
- 스모크: 지운 줄 단계에 문단 시트(숨김 · 고르면 빨간 음영 · 취소선 · Lang 빈 칸) 확인을 더했다. 전체 실행에서는 앞 단계가 묶음 목록 순서를 바꿔 "첫 묶음 첫 줄 = 확정 삭제한 제목"이 되므로, 문단 시트의 고른 행 고르개를 `picked` 또는 `deleted`로 넓혔다(Excel A 쪽은 그대로) — 시트 옮기기(`sheet-pan`)도 고른 지운 줄을 가운데로 맞추게 같은 고르개. 검증: backend 3,164 · vitest 1,883, 전체 스모크 2,059/2,060(남은 하나는 B6-3 언어 바꾸기 단계의 흔들림 — 깨끗한 시드에서 브랜치 3/3 · dev 2/2 통과), 대비 · 겹침(72) 감사 통과.

## 2026-11-21 — B8 번호 ◀ ▶ · 들여쓰기 저장 · 일괄 (`feat/number-levels`)

- 들여쓰기는 상대 값 `units.indent_shift`(명세 그대로): 화면 단계 = 셈한 단계 + 차이. 셈한 단계를 `getRowLevels`(strip-pill-model)로 옮겨 정했다 — 숫자 번호는 깊이(차이 무시), 점 기호는 앞 숫자 깊이 + 1 + 순번, 직접 · 번호 없는 줄은 **가장 가까운 숫자 · 기호 줄(anchor)의 화면 단계**에 기댄다(앞 줄이 아니라). 그래야 기호 줄을 옮기면 이어 쓴 줄이 따라가고, 이어진 번호 없는 줄끼리는 서로 기대지 않아 일괄을 한 칸씩 되돌릴 수 있다. 차이가 모두 0이면 옛 "앞 줄 폭"과 같다. 일괄(`planIndent`)은 옮기는 기호 줄에 기댄 줄을 적지 않는다(두 번 더하지 않게).
- 편집 `set_indents [{unit_id, indent_shift}]`(제자리 · 한 칸, 번호 칸 있는 줄만 · -9…9) + `set_number.indent_shift`(기호 위로 맞춤을 번호와 한 편집으로). 명세의 `set_numbers`는 만들지 않았다 — 번호 줄 ◀ ▶는 입력 상자 값만 바꾸고 기존 `set_number`(+ 따라 고치기 미리 보기)로 저장해 필요가 없었다. 일괄 두 칸은 화면이 `set_indents`를 차례로 두 번 보낸다.
- 내 판단: ◀ 끝은 1단계(명세 "0"은 맨 바깥으로 읽음), 입력 상자는 이미 9ch 고정이라 그대로(40자 폭은 창에 너무 넓다), 기호 위로 맞춤은 숫자 번호 줄을 만나면 멈추고 위 기호 줄의 차이를 그대로 복사(같은 절이면 숫자 깊이가 같아 같은 단계), 없으면 차이를 건드리지 않음. 연속 번호 제안만 표 경계를 무시(`listSuggestSiblings`), 서버 따라 고치기 범위는 그대로(rule-cases 변경 없음). 일괄은 숫자 번호 줄에서 멈추고 표 · 그림 줄 · 짝 카드 둘째 줄은 건너뛴다.
- 스모크 새 단계(시드 "1." 아래 번호 없는 줄 셋): 연속 번호 → ◀ ▶ 끝 · 단추 자리 고정 · Esc 무저장, 첫 줄 • → 둘 • 단계, 둘째 ◀ → 둘 다 내어씀 → Undo 한 번은 셋째만.

## 2026-11-21 — B7 1단 보기 짝 엿보기 · 그림 위치 판 넓히기 (`feat/pair-peek`)

- 위치 판을 `SpotPanel`(전 `FigureSpotPanel`) 하나로 — 대상이 그림이면 그림 자리, 짝이면 짝 박스(`findUnitSpot`, 앞뒤 3줄은 `findFigureSpot`과 같은 `listAround`). 판 상태는 OldPane에 두고, 짝 판은 연 때 고른 박스를 쥐어 고름이 바뀌거나 2단 보기로 가면 렌더 중에 지운다(다시 그 박스로 와도 열리지 않게). 한 번/두 번 누름은 새 공용 훅 `use-click-or-double`(250ms, effect 예산 밖).
- 1단 보기 배치(내 판단 그대로): 판이 열리면 CSS 컨테이너 쿼리로 Old 칸이 1000px 이상이면 두 열(판 `min(600px, 45%)`, 용지는 판 옆으로) — 명세의 1180 대신 1000으로 정했다(오른쪽 결정 칸 때문에 1680px 창에서도 Old 칸이 1144px). 좁으면 판 `min(600px, 92%)`이 덮는다. 비켜서는 움직임은 `use-pane-slide`의 FLIP을 `startSlide`로 떼어 낸 `useSheetSlide`(`data-motion="aside"`).
- 그림 자리 표지: 줄 사이는 점선 네모(그림 미리 보기 48px · "그림 · here" · 캡션 한 줄 — `FigureImage thumb`), 문장 속은 나눌 선 자리(`renderAtCut`)에 "▣ 그림" 칩. 스모크: 그림 단계는 표지 둘 중 하나 + 1단 보기 오른쪽 판, 짝 단계에 1단 엿보기(1248 · 1680px 덮음 / 비켜섬, Esc 복귀, 판 줄 누름, 두 번 누름). 판 들어오는 움직임이 끝난 뒤 재고 찍게 했다(전에는 움직이는 도중 스크린숏).

## 2026-11-21 — B6-3 언어 바꾸기 → 모양 전환 (`feat/lang-shape-switch`)

- 새 편집 `switch_language {unit_id, lang, piece?, merge_pair?}`(옛 문서만): 짝을 한 언어로 → `merge_pair`면 `_plan_merge`로 합치고 아니면 언어만(짝은 `_leave_pairs`가 지움), `piece`면 그 합치기가 은퇴시킨 조각을 되살려 언어를 바꾸고 남은 조각은 하나면 되살리고 둘 이상이면 새로 합쳐 짝(`_Change.pair_units` · `pair_drafts` → `_create_human_pair`). 이웃 판단은 합치기 이웃 검사처럼 화면이 용지 순서로(`planLanguageChange`). 3-c는 `_Change.release`(확인 없이 settled, 제자리 단위는 `detach_units(cleared)`) — 보통 언어 바꾸기의 409는 그대로.
- 짝을 합친 박스도 조각이 남게 `is_merge_edit`가 `switch_language`의 합침(만든 1 · 은퇴 2+)을 합치기로 본다 — 끝 조각을 되돌리면 다시 짝(사용자 원문 "반대의 경우에도 짝으로"). 문서 보기 `merge_pieces`(조각 글, 원문 순 = piece 순번). 되돌리기는 B6-2 스냅숏이 짝 · 배정을 되쓴다.
- 내 판단: 남은 조각은 합친 박스의 언어를 따른다(조각마다 따로 정하지 않음). "One sentence → KO/EN pair"는 `pickPairPiece`(planPairLanguages 기준의 EN 조각이 끝이고 합친 문장이 KO)일 때만 이 편집 하나, 아니면 옛 세 걸음. 풀린 배정 수는 `detach.reset_unit_ids`.
- 응답 `shape`는 값이 있을 때만 싣는다(`model_serializer`) — 다른 편집 응답은 전과 같은 꼴. 스모크: 보통 언어 바꾸기 · 배정 문장 언어 잠김을 보던 두 단계는 대상을 짝 없는 문장으로(짝 구성원은 이제 모양 전환), "One sentence → KO/EN pair" 단계는 확인 창 없이(3-c), 새 단계(이웃 짝 합침 → 끝 조각 → 짝, 떨어진 짝 풂, Ctrl+Z). 떨어진 짝은 시드에 없어 짝 없는 문장끼리 API로 맺고 끝에 푼다. 검증: backend 3,150 · vitest 1,853, Assign 스모크 1,045, 대비 · 겹침 감사(극단 자료 배치 감사는 폴리싱 때 — 메모리 결정).

## 2026-11-21 — B6-2 짝 맺기 · 풀기와 편집이 푼 판단을 되돌리기 줄에 (`feat/pair-undo`)

- 짝 라우트(만들기 · 확정 · 풀기)에 `undo` 메타 → 판단 단계와 같은 스냅숏 단계(`record_snapshot_step`, op `pair` · `confirm_pair` · `unpair`). 스냅숏 엔진이 이미 짝 · 멤버 · 번역 쓸기 · AI 채택을 찍어 새 되쓰기 코드는 없다. DELETE는 JSON 본문(`PairUndoIn`)을 받는다.
- 편집 단계(`kind="unit_edit"`)도 편집 전후 판단 상태 diff를 같은 칸(`before` · `after`, 스키마 변경 없음)에 찍는다 — 되돌리기는 찍은 쪽이 지금과 같은지 먼저 보고(아니면 편집도 움직이지 않고 409), Split 되돌리기를 부른 뒤 스냅숏처럼 되쓴다(`_move_snapshot`을 `_ensure_unchanged` + `_restore_state`로 나눔). 찍은 판단의 단위는 확인 없이 뗀다(`_write_change(settled=…)`), 편집이 만든 단위의 빈 판단 행은 찍지 않는다(그 뒤 판단한 조각은 지금처럼 `confirm_required`). 다시 하기는 편집이 방금 은퇴시킨 단위의 판단 행을 되써도 된다(`retired`). 응답 `restored_decisions`로 화면이 다시 받을 범위를 고른다(편집만이면 가벼운 다시 받기 그대로).
- 알림의 Undo = Ctrl+Z(내 판단을 하나 더함): 알림 뒤 되돌리기 줄이 움직였으면(`stepTick`) 되돌리지 않고 Ctrl+Z를 알린다 — 줄이 하나라 앞 알림의 단계를 건너뛰어 되돌릴 수 없다. 옛 `canUndoPair`(다시 읽어 확인 후 DELETE)는 걷었다. 확정 알림의 Undo는 이제 짝을 지우지 않고 제안으로 돌린다.
- 스모크가 찾은 것: 판단 상태를 찍은 편집 단계를 되돌릴 때 기록 재생이 짝을 건드리면 안 된다(`keeps_pairs`) — 제목 ↔ 문장 재생의 짝 다시 세우기가 되쓸 짝과 부딪쳤고(409), `_leave_pairs`는 지운 뒤 같은 id로 다시 생긴 짝(SQLite rowid 재사용)의 그대로인 멤버를 지워 되쓰기가 되살리지 못했다. 되쓴 뒤 은퇴한 단위에 남은 단계 밖 짝만 뺀다. 짝 요청이 아무것도 쓰지 않으면(이미 확정인 짝 확정) 단계가 없어 알림에 Undo를 주지 않는다. "한 문장 → 한/영 짝" 전환의 짝 맺기는 B6-3 전까지 기록하지 않는다(Undo 한 번에 합친 문장, 이제 풀린 배정도 함께 돌아옴).

## 2026-11-21 — B6-1 끌어 놓기로 합치기 (`feat/assign-drop-join`)

- B6을 차례로 세 브랜치로 나눴다(diff가 크고 셋 다 혼자 화면에서 확인된다): B6-1 끌어 놓기 합치기(FE) → B6-2 짝 맺기 · 풀기를 Ctrl+Z 줄에 + 편집 단계가 배정 · 짝도 되살림(BE 되돌리기 엔진) → B6-3 언어 바꾸기 → 모양 전환 · 조각 언어 메뉴.
- 놓기 판단은 `resolveBoxDrop`(pair-drop-model) 하나 — 같은 언어는 용지 순서(`paperTabs.order`)에서 바로 옆일 때만 합치기(틈 Join · `merge_prev`와 같은 이웃 기준 · `getMergeBlocker`), 다른 언어는 지금 `resolvePairDrop` 그대로(문서 꼴 제한은 짝에만). 배정된 박스 합치기는 막지 않고 서버 409 → 확인 창(틈 Join과 같다). Pair view 끌기는 짝만 그대로.
- 스모크: 옛 "같은 언어 → 짝 거절" 기대를 새 규칙의 "이웃만 합친다" 까닭으로 바꿨다(결정된 동작 변경, y′ · x′가 이웃이 아님을 먼저 확인), en_only 문서에서 거절 · 합치기 · Ctrl+Z 단계를 더했다.

## 2026-11-21 — B5 박스 안 줄바꿈 없애기 · 첫머리 번호 저절로 (`fix/unit-text-linebreaks`)

- 6-a: 단위 글을 늘 띄어쓰기로 잇고 범위 안 줄바꿈도 띄어쓰기(`segment.build_unit_text`, 한 글자 ↔ 한 글자라 범위 · 번호 · 그림 좌표 그대로). 옛 글은 데이터 리비전 `0035`(사용자 승인 — 운영 기존 행 변경, CHANGELOG 굵게). 확정한 New 문장 글은 사람 글이라 두고, 변경 종류 "그대로"는 `numbering.is_source_text`가 줄바꿈 = 띄어쓰기로 견줘 다시 저장해도 고침이 되지 않게 했다(사람 저장 · AI 제안 사본 둘 다). 용지는 블록 글을 그리므로 단위 조각만 `flattenLineBreaks`. 남는 부작용: 줄바꿈이 있던 줄의 옛 AI 분류 제안은 해시가 달라 일괄 수락에서 건너뛴다.
- 6-b: "본문 타자 번호는 ↤ 전에는 글"을 세 곳에서 거뒀다(`get_number` · `read_draft_number` · 문서 보기 `typed_len` → `from_text`). Shift+Enter 뒤 줄은 추출기를 바꾸지 않고 `read_number_range`가 DOCX일 때 줄바꿈 뒤 줄머리를 같은 정규식(`segment.TYPED_NUMBER_RE`로 옮김)으로 읽는 대체를 골랐다 — 다시 올리지 않아도 그 줄을 편집할 때부터 적용되고(편집하지 않은 옛 줄은 번호 열이 저장값이라 그대로) `EXTRACTOR_VERSION`을 B10 · B12에 남긴다. PDF는 줄바꿈이 접힌 줄이라 읽지 않는다(편집 길 `_load_blocks`가 문서 형식을 함께 읽는다). 첫 범위 전체가 번호이고 뒤 범위가 있으면 번호 칸 칸만이 아니라 어느 출처든 번호.
- 확인한 것: 이미 확정한 New 문장(옛 규칙에서 번호를 품고 복사된 글)은 저장값이라 그대로이고, 다시 저장해도 Old 글 전체와 같아 "그대로"다. 결과물 A 원문 칸은 이제 번호를 뺀 내용이다. Number note는 본문 줄에서 저절로 읽은 번호만 "Read from text"(제목 줄은 전부터 번호라 빼고, 결과물 A 위치 칸은 바꾸지 않음). 전환은 effect 없이 렌더 중 상태 맞추기 훅(`use-number-arrival`) + CSS 키프레임(`data-arrived`).
- 검증: backend 3,130 · ruff, vitest · lint · tsc, Assign 스모크(아래).

## 2026-11-20 — 워크트리 준비 · 시드 DB 검사 (`chore/worktree-setup`)

- 까닭: 워크트리마다 venv · node_modules · 시드 DB · 서버를 손으로 갖추다 거짓 스모크 실패가 되풀이됐다 — B4에서 전체 Assign 스모크 한 번(7분)이 `BACKEND_PYTHON` 누락 실패 5개 · 바뀐 DB 실패 2개로 버려졌고, B1도 바뀐 DB로 거짓 실패했다. 교정 사다리대로 산문 대신: 스모크가 원본 체크아웃 venv를 저절로 찾고(`findBackendPython`, 단계마다 찾지 못하게 `source-rules.test.ts`가 막음), `scripts/dev-worktree.sh`(new · up · reset · seed · down)가 준비와 DB 되돌리기를 하며, 스모크는 시드 지문과 다르면 첫 초에 멈춘다(`DIRTY_DB_OK=1`로 넘김).
- 지문은 묶음 `updated_at`만으로는 안 됐다 — 판단 · 편집은 그것도 `revision`도 바꾸지 않아 마지막 History 사건 id(`/events?limit=1`)를 더했다. `next dev`가 업그레이드 안내를 찍고 한 번 멈출 때가 있어 `up`은 응답 뒤에도 듣고 있는지 보고 한 번 다시 띄운다(Next 업그레이드 자체는 보류 중인 그대로).
- 검증: `new`(버릴 브랜치로 1분 24초, upstream 없음) · `up`(약 10초) · 포트 충돌 메시지, `BACKEND_PYTHON` 없이 xlsx 단계 통과, 두 번째 실행이 종료 코드 2로 멈춤 → `DIRTY_DB_OK=1` 통과 → `reset` 뒤 통과. shellcheck 깨끗.

## 2026-11-20 — B4 삭제 줄 다시 접기 · 우클릭 "삭제 취소" (`feat/deleted-fold-restore`)

- 펼침을 화면 상태(`deletedOpen`, 빼는 곳이 없었다) 대신 고름 하나로(`isDeletedLineOpen`) — 다른 박스를 고르면 저절로 접히고, 접을 단위가 고름으로 바뀌지 않아 먼 덩어리는 다시 그리지 않는다. 줄 ↔ 박스는 `Collapse` 둘로 전환하고, 펼친 뒤에는 `.fold-inner` 잘림을 CSS 키프레임(`fold-release`, `--dur-slow` 뒤 `overflow: visible`)으로 풀어 고른 테두리 · 번호 창이 잘리지 않게 — effect · 타이머 수는 그대로.
- 우클릭: 접힌 줄에 `data-strip-unit`, 닻은 `assign-paper-deleted-u<id>`로 대체, 메뉴가 피할 박스는 렌더 때가 아니라 잴 때 찾는다(`readCover`) — 우클릭이 그 줄을 펼치니 렌더 때는 박스가 아직 없다. 내 판단을 하나 바꿨다: 위 테두리 DELETED 꼬리표는 박스 안 상태 칩 "Deleted"와 겹치고 첫 줄 글을 덮어 빼고 옅은 빨강 바탕만 남겼다.
- 검증: vitest 1,835 · lint · tsc, Assign 스모크 1,019(새 DB, 새 단계 20 — 펼침 · 다시 접힘 · Undo delete 메뉴 · 메뉴가 박스를 덮지 않음).

## 2026-11-20 — B3 표 벗긴 뒤 보던 자리 지키기 (`fix/unwrap-scroll`)

- 까닭: 풀기 전환은 스크롤을 브라우저 스크롤 고정에 맡겨, 고정한 요소가 바뀌는 표 안이면 놓쳤고, 바꿈을 그리는 렌더에서 따라가기가 새 줄(캡션 · 번호 붙인 줄)로 다시 굴렸다. 공용 `useUnwrapMotion`이 바꾸기 전 기준(표 머리 `data-unwrap-scope`가 칸에 보이면 그것, 아니면 칸 윗변에 걸친 `data-flip-key` 줄)을 재 두고, 바꾼 직후 · 끝 자리 재기 전에 `scrollTop`을 되맞춘다(순수 계산 `pickScrollAnchor` · `computeAnchoredScrollTop`). 표 벗기기 · 다시 표로의 따라가기 스크롤은 `afterMotion`으로 전환 뒤에, 박스가 칸 밖일 때만 — effect · 타이머 수는 그대로.
- 기준은 걷기 전에 잰다: 다시 표로의 걷기는 머리 줄을 작게 줄여(enter 표시 scale) 바꾸기 직전에 재면 3px 밀렸다. 스모크 새 단계는 편집 응답을 붙든 동안(처리 중 표시가 그려진 뒤)의 표 머리 높이와 비교해 ±1.5px — 옛 코드는 6~8px 어긋나 실패, 문서 맨 위 표는 scrollTop 0이라 못 올리니 문서에서 가장 아래 표를 쓴다.
- 검증: vitest 1,835 · lint · tsc, 전체 스모크 1,994, 대비 · 겹침 감사 통과. 배치 감사(극단 자료)는 CSS · DOM 구조를 바꾸지 않아 돌리지 않았다.

## 2026-11-20 — B2 Space 미리보기가 누른 박스의 행으로 늘 (`fix/space-preview-follow`)

- 되다 안 되다의 까닭: 같은 박스를 다시 누르면 고른 행이 같아 가운데 맞추기가 돌지 않았고(끌어 둔 시트 그대로), 줄의 첫 단위를 찾아 한/영 따로 문서의 EN 박스가 KO 행으로 갔고, 본문 밖(머리말 · 꼬리말) 단위는 시트에 없어 맨 위 창으로 갔다. 누른 박스를 맨 앞에(`pickSheetAnchor`, 시트에 없으면 문서 차례로 가까운 위 본문 단위), 박스를 누를 때마다 오르는 `spacePickSeq`를 `SheetView`의 가운데 맞추기 effect deps(`centreKey`)에 더했다 — effect 수는 그대로.
- 서버 `limit_window`는 그대로: 프런트가 늘 본문 단위를 `around`로 보내 못 찾는 경우가 없어졌다. 다시 받는 중에 누른 것은 받은 뒤 deps(`selectedUnitId` · `sheet`)가 다시 맞춘다. 스모크 단계는 옛 코드에서 실패하는 것을 확인했다.

## 2026-11-20 — B1 삭제 뒤 고름이 튀지 않게 (`fix/assign-delete-focus`)

- 까닭: 확정 뒤 다음 줄을 처음 불러온 목록 스냅숏에서 찾아, 표 벗기기로 새로 생긴 칸 줄은 목록에 없어 지우면 묶음 맨 처음(다른 문서 · 그림 탭)으로 갔고, 아래가 모두 확정이면 되감아 맨 위로 갔다. All 거르기는 스냅숏 대신 지금 줄 전부를 쓰고(J/K가 벗긴 줄을 건너뛰던 것도 함께), 다음 고름은 줄 이동 차례(문서 차례)에서 같은 문서 · 같은 탭 안 · 되감기 없이(`findNextAfterSave`). 삭제는 바로 아래 박스, 다른 확정은 아래로 첫 미확정. 옮김은 `focusCtl.succeed`로 다시 받은 뒤 — 그 사이 다른 박스를 골랐으면 그대로.
- 내 판단: 삭제 뒤 "바로 아래"는 이미 삭제한 접힌 줄을 건너뛴다(골라 펼치면 연달아 지울 때 걸린다). 거르기가 All이 아니면 그 거르기 목록 안에서 고른다. 스모크에 "벗긴 줄 삭제 → 바로 아래 · 스크롤 그대로" 단계를 더했다.

## 2026-11-20 — Assign 시험 피드백 13가지 명세

- 사용자가 v1.4.0을 실제 SOP로 시험한 피드백 13가지를 시안으로 정한 명세를 `docs/superpowers/plans/2026-11-20-assign-test-feedback-plan.md`(v1.5.0 정식 업데이트 때 지움, git 이력에 있다)에 남겼다 — 브랜치 B1–B13을 차례로, 진행은 그 문서 §4 "상태" 열. B1(삭제 뒤 고름)부터.

## 2026-11-20 — v1.4.0 운영 배포 · 실사용 시작

- 사용자가 v1.4.0을 운영에 올리고 실사용자에게 접속 안내 메일을 보냈다 — 이제 운영 DB에 실제 데이터가 쌓인다. 운영 배포 기록이 v1.1.0 뒤 처음이라 v1.2.0 · v1.3.0 배포 메모(`outline.manage` 부여, `prompt.classify` 새 버전 저장)도 이번 배포의 일이다. CLAUDE.md 상태 줄에 운영 자료를 지우는 리비전은 승인 · 배포 전 백업 확인을 적었다.
- md 오딧(`/sync-all`): 설정 · Docker · README는 맞았다. 기능 맵에 v1.3.3 단축키 · 이동 창, 아카이브로 옮긴 글의 깨진 자기 링크 4곳, CLAUDE.md의 풀린 기능 작업 보류 문장, 끝난 handoff 둘(`2026-11-18-1` · `-2`, 코드 주석 참조는 파일 이름만)을 정리했다. 문단 분리 요청서는 2차(매핑 · 비교 엑셀)가 남아 둔다.

## 2026-11-20 — v1.3.3: Assign 삭제 · 이동 우클릭 메뉴와 단축키 (dev)

- 오른쪽 칸을 펼쳐 고르고 확정까지 두 번 누르던 삭제 · 이동이 어렵다는 요청 — 메뉴 · <kbd>Del</kbd>는 바로 확정, 이동은 대상 문서가 있어야 해 <kbd>M</kbd>/메뉴가 창을 연다. 저장은 초안이 그려지기 전이라 `runSave`에 고른 곳(pick)을 직접 넘긴다(effect 예산을 늘리지 않으려고). 애자일 구현 — 새 시험 없음(모델 시험 기대값만 갱신).

## 2026-11-20 — v1.3.2: 빈 템플릿 용지 위 나누기 · 합치기 · 짝 (dev)

- 시안 2 확인할 것 5(스텝 8) — 서버 묶음 저장이 이미 새 문장 하나 → 둘(나눔) · 둘 → 하나(합침)를 받아 프런트만(되돌리기 op `split_new` · `merge_new` 두 값 — Old 원문 편집의 `cut` · `merge`를 쓰면 화면이 원문 편집으로 읽어 New를 다시 받지 않았다). 사용자 결정: 셋 다(짝 = Old `createPair`), 확정으로 저장, 아무 박스나 두 번 누르기(시안 https://claude.ai/artifact/UCQS8Lc2UPA51EBhTnNd6K). 짝 다시 받기에 New 문장 목록을 더해 Old에서 맺은 짝도 빈 템플릿 카드에 바로 보인다.

## 2026-11-20 — v1.3.1: Assign 끝 아이콘 정리 · v1.3.0 감사 셋 (dev)

- **아이콘 정리**(feat/assign-quiet-marks): 한/영 문서 조각의 70% 안팎에 붙던 짝 · 확정 · AI 아이콘을 뺐다 — 확정은 간 곳 줄, 이웃한 짝은 짝 카드가 이미 말한다(떨어진 짝 고리는 남김). AI 칸 · 삭제 추천은 ✦ 대신 간 곳 줄 자리에 "AI · 문서 칸"(잇기 추천은 점선 연결 배지가 있어 뺌). 시안은 실제 화면에 주입해 찍은 지금/시안으로 확정(사용자 결정 2026-11-20, 할 일 아이콘 바탕은 넣지 않음).
- **감사 셋은 모두 재는 법의 문제**(v1.2.1~v1.2.11에 생김): 그 자리 메뉴는 2026-11-19부터 누른 문단 안 글 아래(inline)라 그 줄은 상자 대신 글자와 견주고(fix/link-menu-overlap — 하위 에이전트가 낸 뜨는 메뉴 배치 변경은 무관해 넣지 않음), 접기 장면은 e3bf6197 뒤 시드에 보류가 없고 OLD-1 확정 구간에 묶음이 없어 단위 목록 응답만 바꿔 그리며(fix/fold-runs, DB 그대로), TW1은 삭제로 접힌 600자 표를 펼친 뒤 잰다(fix/tw1-long-cell — 화면이 `?edit=`를 지우고 묶음 Unit이 1,000개를 넘는 것도 같이 고침). 대비 감사가 접기에서 멈춰 가려졌던 번호 칸 "+" 4.2:1은 `--ink-3`으로(fix/num-add-contrast).

## 2026-11-20

- **시안 2 구현 — 번호 종류 · 벗긴 표 순서 · 그림 탭 · 문단 Excel · New 표 칸 잇기 · 빈 템플릿 용지(v1.2.12, 모음 `feat/mockup2` 스텝 7개, 요청서 2 · 7 · 10 · 11 · 17 + 통일, 설계 `docs/superpowers/specs/2026-11-20-assign-mockup2-design.md`)** — 번호 칸은 종류(연속 · • ○ ▪ · 직접 · 없음)를 값에서 읽고(새 열 없음), 원문과 다르게 고친 번호는 `get_number_note` 하나로 툴팁 · 문단 Excel 노트가 본다. 벗긴 표 줄 순서는 `units.unwrap_seq`(Alembic 0034) + 편집 `reorder_unwrapped` — 판단을 막지 않고, 나누기 · 붙이기 조각은 옛 줄 값을 물려받아 옮긴 자리를 지킨다(설계의 "물려받지 않음"을 바꿈 — 빌리기만으로는 옮긴 줄을 나누면 조각이 원문 자리로 튀었다), 벗긴 덩이 안에서는 벗긴 표 손잡이가 짝 카드 손잡이보다 먼저다. 그림은 본문에서 빠져 Figures 탭 카드로(위치 보기 판은 추출기 7의 `inline.at` — 그림만 든 문단 · 옛 추출은 null로 앞 줄 뒤 선), 카드 지우기는 일괄 결정 저장 길. 문단 Excel은 `Section No. | Text | Lang | Number note | Remark` 시트 모델 하나로 파일 · 한 단 보기 Space 미리 보기가 같다. New 표 칸 잇기는 표 전체가 한 관계 묶음이라 칸 하나 저장이 형제 칸을 신규 확정 · AI 번역을 확정으로 바꾸던 것을 구경꾼(`find_cell_bystanders`)으로 빼 막았다. 빈 템플릿 기본 보기는 `strip-box.tsx` 줄 틀을 같이 쓰는 용지 + 손잡이(Order와 같은 `PUT …/targets/order`) — 박스를 눌러 Old 줄을 고르게 했던 것은 "Old 줄을 고른 채 놓는" 클릭 길을 깨 걷었다. 합친 뒤 고친 것: 종류 단추로 커진 번호 창이 `content-visibility` 줄의 쌓임 맥락에 갇혀 다음 줄 밑에 깔림 → 연 줄만 가둠을 푼다. 스모크는 읽는 자리만 고쳤다(문단 Excel Text는 번호 뺀 글 — 칸 글 "F-45-30-11"도 번호로 읽혀 Section No.로 간다, 필터 접힘은 본문 탭에서, 그림 되돌리기는 닿을 때까지 기다림). 그림 탭이 지운 스모크 검사 하나("그림 위로 끌면 표시 없음")는 "그림은 본문 탭에 없다"로 바꿨다(사용자 승인 2026-11-20). "확인할 것" 6개는 모두 기본안.

- **시안 1 구현 — 고름 · 처리 중 · 짝 · 삭제 줄 · 끌기(v1.2.11, 모음 `feat/mockup1` 스텝 9개, 요청서 1 · 5 · 9 · 13 · 15, 설계 `docs/superpowers/specs/2026-11-20-assign-mockup1-design.md`)** — 고름 · 따라가기 · 처리 중이 화면 훅 네 군데에 흩어져 짝을 누르면 위 박스가 잡히고 편집마다 결정 칸이 깜빡였다. ① 상태 하나(`lib/assign-focus-model.ts` + `use-assign-focus.ts`): 고름은 Unit 하나, 편집 중에도 유지, 응답 뒤 결과 박스를 그새 다른 걸 고르지 않았을 때만 따라감. ② 편집 뒤 고친 문서의 보기와 그 문서 줄만 기다려 받기(`use-doc-views.ts`, 붙이기 한 번 = 쓰기 1 + 읽기 N+8↑ → 기다림 2 + 뒤 2~3). ③ 누른 박스만 고르고 짝은 `data-mate`, 떨어진 짝은 흐린 안내 줄(`pair-hint-model.ts`), J/K는 박스 하나씩. ④ 누르는 즉시 그 자리 알약 · 쉬머, 잠금은 그 박스만(`doc-write-queue.ts`로 같은 문서 쓰기 차례). ⑤ 결정 칸으로 날아오던 카드를 걷고 그 자리 쉬머(움직임 줄이기면 없음). ⑥ 삭제로 확정한 줄은 흐린 한 줄로 접기(Confirmed 거르기 · 엿보기에서는 펼침). ⑦ 앱 전체 끌어 놓기 모양 하나(흐린 원래 박스 · 따라오는 한 줄 카드 · 점 달린 선, 거절 사유는 숨은 상태 글 + 놓으면 알림), 사용자 결정으로 카드 끝에 도착지("→ 5.2", "→ SOP-CF · Scope"). ⑧ 한/영 따로 쓴 문서에서도 끌어 짝 맺기. ⑨ 짝 카드 안 순서를 손잡이로(편집 `reorder_pair`, Alembic `0033` `units.pair_seq` · `unit_edits.pair_seq_changes`; 합치기 글 순서는 원문 범위 규칙상 그대로). 스텝마다 하위 에이전트(opus), 4 · 5 · 6 · 7과 8 · 9는 워크트리를 나눠 동시에, 메인 세션이 스텝 diff · 스모크로 확인해 합침. 스모크는 새 동작에 맞춘 것만 바꿨다(K 박스 하나씩, 접힌 삭제 짝 피하기, 다시 표로 뒤 API 되돌리기 전에 따라가기 기다리기, 끌기 글은 `drag-status` · 카드 끝, 따로 쓴 문서 "놓아도 조용함" → 짝 맺기 단계로) + 새 단계(붙이기 뒤 고친 문서만 받기, 붙이는 중 알약, 따로 쓴 문서 끌어 짝, 손잡이 순서). 흔들림 기록: 전체 실행 중 프록시 ECONNRESET 500 한 번, 무거운 동시 실행에서 To-Be 끌기 두 검사 한 번(단독 · 재실행 통과). 확인: pytest 3090 · ruff, vitest 1744 · lint · tsc, 새 시드(0033) 전체 스모크 ALL PASS 1885.

- **변경 종류 둘 — "=" / "수정"(v1.2.10, 모음 `feat/change-type` = 스텝 1 서버 · 2 화면 · 3 AI, 요청서 16, 설계 `docs/superpowers/specs/2026-11-20-change-type-two-design.md`)** — 사람이 고르던 그대로 · 말투 · 고쳐 씀은 경계가 흐리고 안 고르면 확정이 막혔다. 종류를 서버가 글로 정한다: 문장은 출처(앞 번호 뺀 글 포함)와 같으면 `as_is`, 다르면 `rewritten`, 표는 원문 모양(R27)을 지키면 `as_is` 아니면 `rewritten`이고 사유는 선택(검토 요청의 표 사유 조건도 뺌). Alembic `0032`가 `tone` · `table_restructured` → `rewritten`(대상 문장, AI 제안 content, 되돌리기 기록 JSON까지)과 대기 중 `match` 작업 취소. 라벨은 화면 · 결과물 · Excel 모두 "=" / "수정"·"Modified". 결정 칸의 세 칸 고르기는 읽기 전용 표시(`change-kind-chip.tsx`)가 됐다. 분류 AI는 종류를 답하지 않고, 말투 · 고침을 가르던 LLM `match` 작업(`MatchHandler` · `prompt.match` · `provisional` · 일괄 수락의 `excluded_provisional`)을 걷었다 — 계획(`match_plan`, LLM 없음)이 정한 종류가 마지막. 옛 행은 지우지 않는다(`ai_jobs.kind` CHECK 그대로, 옛 `match` 실패 작업은 다시 시도하지 않음 `AI_RETIRED_JOB_KINDS`, 옛 `provisional` 표시는 무시, 옛 `prompt.match` 지침 행은 목록에서 빠짐). 사용자 확인(2026-11-20, 권장안 그대로): 결과물 라벨도 "=", 표 구성 변경은 수정에 합침, AI가 꺼진 서버에서는 짝 맞추기도 쉰다(계획이 LLM을 부르지 않아도 AI 단추 묶음의 일로 둔다). 스모크: Assign 편집 · 확정 단계의 말투 단추 누르기 → 읽기 전용 "=" / "Modified" 표시가 글을 고치면 바뀌고 되돌리면 돌아오는 검사로. 서버 · 화면 · AI 스텝을 하위 에이전트 셋(opus)이 맡고 스텝마다 diff를 보고 모음 브랜치에 합쳤다. 확인: pytest 3086 · ruff, vitest 1646 · lint · tsc, 새 시드(Alembic 0032)로 전체 스모크 ALL PASS 1830.

- **Reference 절 아래 줄은 올릴 때 REF로(v1.2.9, `feat/ref-section-confirm`, 요청서 12 · 14)** — "REF는 뒤쪽 Reference 절 이후만, 제안은 기본 확정". 쪼개기(`units._build_unit_rows`)가 이름이 맞는 본문 제목 아래(같거나 높은 단계의 다음 제목 전까지) 줄을 REF로 만들고 `unit_refs`에 `system` 확정을 남겨 "참조 아님"이 원래 언어로 돌린다. 사용자 답: 이름에 Work Instruction(s), EQUIS에 없는 줄도 참조, 번호 없는 한/영 짝 문장은 보통 문장(연달아 = 바로 앞뒤 다른 언어, 따로 = 절들의 한 · 영 줄 차례 맞춤). 추출기 판을 6으로 올려 6의 추출은 글에서 제안하지 않고 5까지는 그대로(`refs.is_proposing_version`, `read_ref_state(propose=)` — 문서 보기 · REF 카드 · 지도 · 쓴 문장 검사). 남은 `REF?`는 Shape 언어 칸의 REF로도 확정(14). 시드: 1번 묶음과 지도용 5 · 6번을 옛 추출기 5로 올려 REF? 확인 · 지도 REF? 선 스모크가 계속 돈다. 시험: 지도 · REF 제안 모듈은 `legacy_ref_proposals` 픽스처로 옛 길을, 새 길은 `test_sop_ref_section.py`. 스모크: REF 단계에 REF 필 확정을 더하고, 새 단계 "a line under References is a reference line from upload…"; 참조 줄이 REF가 되며 OLD-1의 남은 한/영 문장이 짝이 돼 "짝 없는 줄" 단계 둘이 짝 없는 줄이 가장 많은 문서를 열게 했다(기대값 그대로). 확인: pytest 3128 · ruff, vitest 1643 · lint · tsc, 스모크 `assign:` 845 · `map,outputs` 287 ALL PASS.

## 2026-11-19

- **표 행으로 나누기 걷기(v1.2.8, `fix/table-rows-remove`, 요청서 7번)** — 실제 경우가 없고 헷갈리기만 해 나누기 · 합치기 편집, 메뉴 · Shape 단추, Unit 종류 `table_row`와 그 처리(결정 저장의 1행 표 검사, 결과물 · AI 매칭 · 일괄 수락의 행 좌표, 캡션 첫 행, AI 지침)를 모두 걷었다. 사용자가 운영 DB에 나뉜 표가 없다고 보고 Alembic은 두지 않았다(옛 리비전 0021과 그 시험은 그대로). 표는 "표로 유지 / 벗기기" 둘뿐이다. 스모크: 행 나누기 · 합치기만 보던 단계 "split rows of a table, then assign a row as a table"는 지우고, 우클릭 표 메뉴 단계는 **Unwrap table**을 보는 검사로 바꿨다. 서버 · 화면을 하위 에이전트 둘(opus)이 나눠 걷었다. 확인: pytest 3111 · ruff, vitest 1643 · lint · tsc, `assign:` 스모크 ALL PASS 839.
- **대응 표 함께 벗기기 걷기(v1.2.7, `fix/unwrap-together-remove`, 요청서 8번)** — "더 헷갈리기만 한다"는 요청. 창(`counterpart-modal`) · 모형 · 서버의 `counterpart_table_id` 편집 · 후보 목록(`list_counterpart_options`) · 편집 기록의 사람 짝(`_load_table_links`, `_Change.links`)을 걷고, 둘 다 벗긴 대응 표의 같은 행 자동 짝(`match_unwrapped_tables`)은 남겼다. 옛 기록의 `counterpart_table_id`는 읽지 않아 그런 문서는 다음 짝 다시 세우기 때 같은 꼴 판정으로 맺는다(기능이 하루 살아 거의 없음, Alembic 없음). 스모크 대응 표 단계는 새 동작(창 없이 하나씩 → 둘 다 벗기면 짝 → Undo 하나씩)으로 바꿨고, Undo · 편집 직후 결정 칸 단추가 잠긴 사이를 누르지 않게 단추가 풀린 뒤 누른다. 확인: pytest 3123 · ruff, vitest · lint · tsc, `assign:` 스모크 ALL PASS 841.
- **번호 칸 폭은 그 깊이의 가장 긴 번호에 맞춰(v1.2.6, `fix/number-cell-width`, 요청서 3번)** — 깊이별 고정 폭(`PILL_WIDTH_BY_LEVEL`)이 10px 글꼴 기준이라 11px 번호가 4단계부터 잘렸다. 엮은 New 문서만 하던 "그 깊이 전체를 가장 긴 번호에 맞춰 넓힘"을 `getLevelWidths`로 `strip-pill-model`에 올려 Old · 이미 쓴 New도 쓴다(들여쓰기 폭 자체는 사용자가 지금이 좋다고 함). 확인: 임시 DB에서 번호를 5.2.1.10.으로 바꿔 잘림 없음(66px) 측정, vitest · lint · tsc, `assign:` 스모크 ALL PASS 845.
- **삭제 · 이동 Remark는 선택(v1.2.5, `fix/remark-optional-delete-move`, 요청서 4번)** — 삭제 · 이동마다 사유를 강제해 손이 많이 갔다. 저장 검사 · 일괄 처리 · AI 일괄 수락 · 검토 조건에서 강제를 풀고, 비면 결과물 · Excel의 Remark가 처분 이름을 라벨 언어로 적는다(DB에는 빈 글 — 언어마다 다른 글을 저장하지 않으려고). 결정 칸의 빈 Remark 자리에 Deleted · Moved를 흐리게 보인다. 보류 · 두 문서 보내기 · 표 구성 변경의 사유는 그대로 필수. 스모크의 "삭제 때 Remark 창이 열린다" 두 단계는 새 동작(창 없이 확정)을 보는 검사로 바꿨다.
- **붙이기 · 묶기 단추는 고른 박스 위아래 틈에만(v1.2.4, `fix/merge-gap-near-selected`, 요청서 6번)** — 문단 사이 어느 틈에 올려도 단추가 떠 산만했다. 용지가 고른 박스(짝 카드면 카드 전체)에 닿은 틈에만 단추를 그리고, 먼 틈은 올려도 벌어지지 않는다(벌어져도 할 일이 없어서). 고른 것이 없으면 단추도 없다. 스모크: 먼 틈에 단추가 없는지 검사를 더했다.
- **번호 칸 입력 상자 닫기(v1.2.3, `fix/number-pop-close`, 요청서 2번 일부)** — 입력에 포커스가 있을 때 Esc로만 닫혀 "끄기가 너무 힘들다"는 요청. 바깥 누르기 · Esc 층 규칙을 공용 훅 `lib/use-dismiss.ts`로 두어(새 effect를 화면 파일에 늘리지 않으려고) 번호 칸이 쓴다. 저장하지 않고 닫는다.
- **다음 작업 받음 — 문단 분리 · 문단 엑셀 개선 요청** — 사용자 요청서를 `docs/superpowers/handoff/2026-11-19-paragraph-split-requests.md`로 옮겨 적었다. 신뢰 기반 스텝 4-3은 따로 하지 않고 이 요청의 설계(쪼개기 사용감 통일 · 고름 · 처리 중 상태 기계)에 녹인다.
- **Assign 쪼개기 2단계 — 결정 칸 · 위쪽 줄 컴포넌트(`refactor/assign-split-2-side-panel`)** — 그리기 가운데 오른쪽 결정 칸(`renderSideBody`와 그것만 쓰는 선언 38개)을 `assign-side-panel.tsx`로, 위쪽 줄(`bar`)을 `assign-bar.tsx`로 글자 그대로 옮겼다(둘이 함께 쓰던 `error` · `canClear` · `renderPlaceLabel` · `listDestinationEls`는 `useAssignPage`로). `page.tsx` 974줄. 컴포넌트 경계로 그리기 시점이 조금 바뀌어 클릭 배치 스모크가 자리를 누른 바로 다음 ↵(Confirm으로 포커스가 가는 한 그림 틀 전)를 누르는 경합이 드러났다(dev 5/5 · 이 브랜치 1/3 실패) — 사람은 한 틀 안에 못 누르므로 Confirm 포커스를 기다린 뒤 ↵. 남은 훅 나누기는 설계부터(계획 스텝 4-3).
  - 확인: tsc · lint · vitest 1,643, click place 6/6, 깨끗한 시드 Assign 스모크 ALL PASS 841. 동작 변화 없음이라 버전 그대로. effect · 타이머 총합 그대로(타이머 1개가 결정 칸 파일로).
- **Assign 쪼개기 1단계 — 그리기와 상태 나누기(`refactor/assign-split-1-core`, 신뢰 기반 계획 스텝 4)** — 5,211줄 `page.tsx`에서 "그리기" 앞의 상태 · 데이터 · 동작을 `use-assign-page.tsx` `useAssignPage()`로 글자 그대로 옮겼다(TypeScript AST로 나눔 — 그리기 쪽 선언 가운데 동작이 부르던 `pickRecommendation` 등 5개는 함께 옮김). `page.tsx`는 2,081줄로 그리기만 하고 쓰는 이름 274개를 받는다. effect 19 · 타이머 26은 개수 그대로 새 파일로 옮겨 기준선을 옮겨 적었다(총합 effect 120 · 타이머 86 그대로). 다음 단계는 그리기를 컴포넌트로, 훅을 기능별로.
  - 확인: tsc · lint · vitest 1,643, 깨끗한 시드 Assign 스모크 ALL PASS 841. 동작 변화 없음이라 버전은 그대로.
- **"group head" 스모크 검사가 10번에 1번 흔들림(`test/heading-shift-head-wait`)** — 제목 → 문장 묶음 머리는 들어오는 움직임 동안 꼬리표가 아직 보이지 않아, 한 번만 읽는 `innerText`가 꼬리표를 빼고 읽혔다(실패 기록의 두 번째 읽기에는 꼬리표가 있었다). 기대는 그대로 두고 보일 때까지 기다린 뒤 잰다. 확인: 고치기 전 10회 중 1 실패, 고친 뒤 10/10.
- **편집 직후 lint hook이 워크트리에서 거짓 실패(`fix/lint-hook-worktree`)** — `node_modules` 없는 워크트리에서 원본의 eslint를 빌려 썼는데, 설정 파일이 그 워크트리 기준으로 `eslint`를 import해 "Cannot find package"로 늘 실패했다. eslint는 그 워크트리의 것만 쓰고 없으면 건너뛴다(ruff는 단독 바이너리라 원본 venv를 그대로). 확인: 없는 워크트리 → 0, 있는 워크트리의 위반 → 2, 깨끗한 파일 → 0.
- **되돌리기가 은퇴할 줄을 따라가던 경합(v1.2.2, `fix/assign-gone-unit-fetch`)** — 쓴 DB 전체 스모크의 Assign 제목 → 문장 콘솔 404(`groups/by-unit`). 편집의 따라가기(`follow`)는 다시 받은 보기가 오면 렌더 중에 걸리는데, 되돌리기는 응답이 온 뒤에야 그것을 버렸다 — 응답을 기다리는 사이 편집의 보기가 오면 서버에서 이미 은퇴한 Unit을 골랐다. `runUndoStep`이 요청 전에 `follow`·`soloFollow`를 버린다(v1.1.51 · v1.1.53에 이은 같은 종류 세 번째 — `/harden` 사다리로 설계 칸에서 막고, 실행 검증으로 스모크가 보기 · Undo 응답을 붙들어 경합을 늘 재현).
  - 확인: 고치기 전 재현 단계 3/3 실패(404), 고친 뒤 10회 중 404 없음(별개로 "group head" 검사가 10회 중 1번 흔들림 — 되돌리기 전 구간, 따로). lint · tsc · vitest 1,643.
- **AI는 제안 기록에만 — 스텝 3 종류별 일괄 수락(`feat/ai-suggest-only-3-bulk`)** — 상단 바 AI 알약 목록 맨 위 **Take AI suggestions** 의 **Classify** · **Match** 가 Assign의 확인 창을 연다. 알약은 묶음을 몰라 Assign이 공용 훅(`lib/use-ai-accept-offer.ts` — effect는 공용 훅에만)에 묶음·지금 Old 문서의 종류별 건수를 올리고, 받을 추천이 있으면 작업이 없어도 알약이 보인다. 창은 범위(지금 Old 문서 기본 / Bundle 전체)마다 서버 미리 보기로 모양별 수를 보이고 경고·다듬기 대기·바뀐 제안 수를 따로 알리며, 삭제는 따로 체크 + 공통 Remark. 서버 `app/sop/accept_suggestions.py`(사람의 저장 경로라 `ai/` 밖)가 제안마다 `check_group` → `save_group`을 `suggestion_id`를 실어 부르고 라우터가 되돌리기 한 단계(`accept_ai`)로 감싼다 — `check_group` 거절(캡션 없는 표 등)은 그 제안만 건너뛴다. 신규는 `confirm_in_bulk` 길로 합쳤고(3-5) 그 길이 신규 제안을 "그대로"로 받는다(`test_new_rows_left_by_the_plan…` 기대값을 설계대로 None → as_is). 정한 것: 받을지는 revision이 아니라 활성·미배정 + 분류 단위 해시, 짝은 통째로만(처음 revision으로 봤다가 되돌리기가 revision을 올려 되돌린 뒤 다시 받을 수 없어 바꿨다). 스텝 2에서 넘어온 것은 사용자 결정으로 서버 판정을 1:1로(고쳐 쓴 글 수 = 그 언어 단위 수면 문서 순서로 짝지음, `adoption.build_rewrite_shapes` — 일괄 수락의 저장도 같은 모양). 제품 명세 §7.7을 D3로, 설명서 `#ai-accept` 새 절과 WARNING 상자. 스모크: 스텝 1·2 뒤 AI가 판단을 쓰기를 기다리던 셋을 카드 기준으로 고쳤다 — AI 나눔은 상단 바 일괄 수락 → 되돌리기 → 다시 받기, 그림 캡션은 카드 → <kbd>A</kbd> → 확정, 출력의 참조 경고는 AI 묶음을 API로 받아 보고 같은 세션으로 되돌린다(Assign 단계의 살아 있는 추천을 지킨다). 브랜치 끝 검토로 다섯을 고쳤다 — 고쳐 쓰지 않는 참조 줄이 문단 번호째 저장되던 것(채택 판정도 `strip_number`로), 신규 1000개 넘으면 500(제안째 1000개씩 나눔), 화면이 2000개 넘게 한 번에 보내던 것(같은 `step_key`로 나눔), 늘 거절될 제안(표 구성 변경·두 New 문서 나눔·캡션 없는 표·그림)을 받을 수로 세던 것(`excluded_manual`), 묶기 계획이 짝을 언어마다 따로 묶는데 한쪽만 담은 묶기를 "바뀜"으로 빼던 것(화면 Use처럼 `release_unit_ids`로 풀어 받음). 확인: pytest 3126(새 시험 18) · ruff, vitest 1643 · lint · tsc, `outputs:`·`assign:` 스모크 ALL PASS 914(검토 뒤 다시), 브라우저로 메뉴·창 화면 확인과 일괄 수락 → 되돌리기 한 번(스모크 단계), API로 AI 묶음 50개를 333ms에 받고 되돌리기 한 번에 50개가 살아 있는 추천으로 돌아옴.

- **Next.js 16.4.3 → 16.4.5 보안 올림(`chore/next-security-upgrade`)** — `next dev`가 뜰 때마다 보안 안내로 멈췄다(16.3.0~16.4.4의 `use cache` 정보 노출 두 건, moderate). 권고 목록에서 취약점이 없는 가장 작은 버전 16.4.5로 `next`만 올렸다(lockfile은 `next`·`@next/*`만). `next upgrade --agent=security`는 16.4.6과 `experimental.agentUpgrade` 설정·원격 보고를 권했지만 수정과 무관해 따르지 않았다. 확인: lint · tsc · vitest 1638, `npm run build` 경고 0, `next dev` 안내 없이 뜸, 전체 스모크 1837 통과 · 실패 4 — 모두 이미 `dev`의 것(AI가 판단을 쓰기를 기다리는 AI 검사 셋은 스텝 1·2 설계 뒤 남은 것으로 스텝 3에서 카드 기준으로, 제목→문장 콘솔 404는 알려진 것).

- **AI는 제안 기록에만 — 스텝 2 Assign(`feat/ai-suggest-only-2-assign`)** — 줄의 AI 추천을 판단 상태가 아니라 살아 있는 제안(`applied`·채택 없음)에서 읽는다(`lib/ai-suggestion-model.ts`). 기존 추천 카드가 곧 **Use**(카드 누름·`A`)라 받으면 자리·고쳐 쓴 글·변경 종류가 초안에 채워지고 저장이 `suggestion_id`를 싣는다. "AI suggested" 탭은 "AI 추천"(미배정 + 살아 있는 제안) 거르기로, 용지 줄 끝 ✦는 `statusOf`로, 묶기 추천의 점선은 기존 후보 테두리로, 무효 답은 카드 자리 한 줄로. 서버 2-7: 받지 않고 다르게 확정·일괄 처분하면 `judge_unused_suggestions`가 버림으로 남긴다(같으면 stale). 정한 것과 다르게 둔 것: 2-9 "추천 n"은 상단 바 대신 Assign 거르기 칩 수(상단 바 알약은 묶음을 모른다), AI가 나누거나 합친 고쳐 쓰기는 초안 칸 모양이 달라 자리만 채우고 글은 사유 아래에 보인다. 확인: pytest AI 파일 574 · ruff, vitest 1638 · lint · tsc, `assign:` 스모크 830 통과 · 실패 2 → 설계대로 고쳐 다시 돌려 26/26(↵만으로는 AI를 확정하지 않고 A 뒤 ↵, 접힌 출처 칩은 New 문서를 돌며 찾기), 브라우저로 A → 확정 → 채택 as_is. 브랜치 끝 검토로 넷을 고쳤다 — 참조 줄(REF)이 든 줄을 받지 않고 확정하면 판정이 `rewrites["ref"]` KeyError로 500, 다른 New 문서의 AI 추천 알약이 꺼져 있던 것, Use 뒤 다른 길(취소·끌어 놓기·Ctrl로 빼기)로 자리를 바꿔도 제안 id가 남던 것(`setDraft`가 한 곳에서 비운다), 지난 무효 답이 "고르지 못했다"로 남던 것. 남은 것: 같은 언어 단위가 둘 이상인 줄을 그대로 받아도 채택이 "고침"으로 셀 수 있다(초안이 단위마다 칸 하나라 출처 묶음이 서버 판정과 다르다 — 통계만).

- **그 자리 메뉴를 누른 New 문단 안 단추 줄로(`feat/assign-inline-actions`)** — 사용자 결정: Old 줄을 고르고 New 문단을 누르면 선 끝 근처에 따로 뜨던 상자 대신, 누른 문단 상자가 아래로 늘며(`Collapse`) 글 아래에 단추 줄(Old 문단의 `.strip-act`와 같은 모양)이 나온다 — 시선이 누른 문단에 머물게. `LinkMenu`·`JoinMenu`에 `inline`을 두어 같은 효과(Esc·바깥 누름·포커스)를 쓰고, 추천 카드·Old 조각·끌어 놓은 초안에서 여는 메뉴는 그대로 떠 있다. 첫 스모크가 잡은 것: 단추 줄을 누르는 순간(pointerdown) 접으면 아래 줄이 올라와 다른 문장 클릭이 빗나갔다 — 문단 안 줄은 클릭이 끝난 뒤 닫는다. 확인: vitest 1631 · lint · tsc, `assign:` 스모크 819 통과 · 실패 5 중 이 브랜치 몫 1(옛 `.link-menu` 클래스를 찾던 셀렉터 → testid, 다시 돌려 18/18). 나머지 넷은 이미 `dev`의 것 — AI 제안 탭·AI 묶음의 이음을 보던 셋(스텝 1 뒤라 스텝 2에서 카드 기준으로), 쓴 DB의 제목→문장 콘솔 404(알려진 것).

- **Assign 나눌 선 풀기·잡기(`fix/assign-split-cancel`)** — 사용자 보고: 선을 풀 길이 Esc·취소뿐이고 손잡이(14px)를 잡기 어렵다. 그 문단 상자의 글 밖(여백)을 누르면 선을 거둔다(`OldPane`이 `isMargin`을 넘김 — 한/영 짝 카드에서 다른 문장 글을 누르면 용지가 caret을 비우므로 caret이 아니라 누른 자리로 가린다). 손잡이를 28px·2.2em으로 넓히고 올리거나 끄는 동안 옅은 강조색 띠를 보인다. 확인: 브라우저로 손잡이 28×33, 여백 누름 → 선 사라짐, 글자 누름 → 그대로.

- **Assign 확정한 이음 선이 가까워도 안 보이던 것(`fix/assign-link-lines`)** — 사용자 보고. 재 보니 셋이 겹쳤다: 두 끝 높이 차 24px 넘으면 꼬리만(데모의 나란한 짝 0~8px로 잡은 값이라 한두 문단 어긋난 Assign 이음이 다 꼬리), 40개 상한을 화면이 아니라 두 문서 이음 전체로 세어 긴 문서는 고른 선만, 평소 선 투명도 0.38. 화면에 보이는 이음으로 세기·0.5로 바꾸고, 기준은 사용자 의도("가까우면 이어진 선, 조금 멀면 가지만")에 맞춰 120px로 했다(`fix/assign-link-lines-near` — 처음 240px은 두세 문단 떨어진 것까지 이었다). 데모 이음 높이 차가 6·22·59 / 127~171 / 209~297px로 나뉘어 그 사이다.

- **AI는 제안 기록에만 — 설계와 스텝 1 서버(`feat/ai-suggest-only`, v1.2.1)** — 혼자 쓰는데도 Assign의 "다른 사람이 먼저 바꿨습니다"는 배경 AI 분류가 판단 revision을 올리고 New 문장을 직접 쓰기 때문이었다(로컬 재현, 보류 12번 중 2번 409). 사용자가 AI를 보조 수단으로 돌리기로 정했다(설계 `docs/superpowers/specs/2026-11-19-ai-suggest-only-design.md`). 스텝 1: 분류·묶기·다듬기는 `ai_suggestions` 행만 쓰고(내용에 자리·고쳐 쓴 글·변경 종류, 묶기는 `links`·`target_change_types`), 살아 있는 제안은 `content`로 찾는다. 저장의 `suggestion_id`가 판단에 이어 채택을 남기고(D2 서버 쪽을 당김, 사용자 결정), 받지 않고 확정한 줄의 제안은 밀어낸다. 판단의 `ai_suggested`는 진행 숫자·검토 조건에서 걷고 새 문장의 것은 AI 번역 줄로 남겼다(사용자 결정). Alembic `0031`, 불변식 시험 "AI 핸들러는 판단·새 문장을 쓰지 않는다". 사용자 요청으로 스텝 1만 `dev`에 먼저 합쳤다 — 카드·Use·설명서(스텝 2)와 일괄 수락(스텝 3) 전이라 Assign에 AI 제안이 아직 안 보인다.
  - 확인: pytest 3107 · ruff, 프런트 lint · tsc · vitest 1625. 스모크는 스텝 2에서(`PREPARE=1` 단계의 AI suggested 탭 검사는 카드 기준으로 바꿀 몫).

- **혼자 연달아 고쳐도 나던 "다른 사람이 먼저 바꿨습니다"(`fix/assign-self-conflict`)** — 사용자 보고: 혼자일 때도 Assign에서 동시 작업 토스트가 잦고 굼뜨다. 1인 편집 잠금을 검토했지만 원인이 아니었다 — 편집이 끝나면 `busy`가 바로 풀리는데 화면의 문서 revision은 다시 받기(요청 10여 개)가 끝나야 바뀌어, 그 사이 다음 편집이 낡은 revision으로 409 `revision_conflict` → 토스트 + 또 다시 받기였다. 문서 쓰기(편집·되돌리기·짝·캡션 참조)를 `lib/doc-revision.ts` `sendDocWrite`로 보내 이 탭이 응답으로 받은 revision과 화면 값 중 큰 것을 보낸다(대상은 Unit id라 낡은 보기로 보내도 없어진 Unit은 서버가 따로 거절, 남·AI의 쓰기는 그대로 409). 남은 것: 편집마다 다시 받는 양 줄이기(느림의 나머지)는 재어 본 뒤 따로. 확인: vitest 새 시험 5 · lint · tsc, `assign:` 스모크 839 통과.

- **v1.2.0 정식 업데이트(`dev` → `main`)** — v1.1.1~v1.1.54를 릴리스 항목 하나로 모으고, 그때까지의 항목을 [`docs/history/PROGRESS-archive.md`](PROGRESS-archive.md)로, CHANGELOG v1.0.0을 아카이브로 옮겼다. 사용 설명서 그림을 다시 찍고 설명서 버전을 1.2로 올렸다. 끝난 구현 계획 12개와 이어하기 핸드오프를 지우고(코드 주석이 가리키는 표 풀기 · 후속 명세와 API 계약 · 신뢰 기반 계획은 남김) 색인의 낡은 상태 표시를 고쳤다.
  - 확인: 설명서 그림 20장 다시 찍음, 겹침 감사 72 · 대비 감사 통과, 전체 스모크 ALL PASS 1,825, 배치 감사(DS=worst) 196 통과 — R2의 기대값이 v1.1.18 전의 한 줄 Remark 그대로라 두 줄(`clamp-2`)로 고쳤다.

## 2026-11-19

- **신뢰 기반 먼저(v1.1.54, `docs/trust-direction` — 스텝 브랜치 `chore/static-gate` · `test/invariants` · `docs/feature-map` · `test/smoke-split`)** — Lauren Tan 방식으로 dev를 점검했다: 검증 층은 두꺼운데 ESLint·ruff가 기본값이고 hook·경계 검사가 없어 같은 화면 fix가 되풀이되고 스모크 기대값을 낮춰 합치는 일이 있었다. 사용자 결정으로 교정 사다리(`/harden`, 루트 CLAUDE.md "신뢰 기반 먼저")를 두고 기반을 깔았다(계획 `docs/superpowers/plans/2026-11-19-trust-foundation-plan.md`).
  - 정적 관문: effect·타이머 기준선(`frontend/effect-baseline.json`, 새 파일은 ESLint가 막고 파일별 개수는 래칫 시험), lessons §9·§10 · 사유 없는 `eslint-disable` · 프런트 "한 길" 규칙 7개를 `src/source-rules.test.ts`로, ruff `B`·`BLE`·`UP`·`TID`(맨 `datetime.now()` 금지), 고친 파일 하나를 lint하는 PostToolUse hook.
  - 불변식: `backend/CLAUDE.md` 글 규칙 7개를 `tests/test_invariants.py`로, 프런트가 사본을 둔 서버 규칙은 `scripts/dump_rule_cases.py` → `rule-cases.json` ↔ vitest. 첫 실행에서 캡션 자리 빈 문단 판정 어긋남(`\x1c`–`\x1f`·`\x85`)을 찾아 프런트를 고쳤다(앱 동작 변경 → PATCH).
  - 검증: 에이전트용 기능 맵 `docs/qa/feature-map.md`, 스모크를 실행기 + `scripts/smoke/` 화면 파일 여섯으로(글자 그대로 옮기고 대조), 검토 완료 단계가 시드를 남겨 다시 돌리면 첫 단계부터 깨지던 것을 되돌리기로 고쳤다.
  - 확인: backend 3,068 + 새 시험, ruff, lint · tsc · vitest, 같은 시드에서 나누기 전 · 뒤 전체 스모크 ALL PASS 1,824. 남은 것: 쓴 DB로 다시 돌린 전체 스모크의 Assign 제목 → 문장 콘솔 404(`groups/by-unit`) — 앱 쪽, 따로. assign 화면 쪼개기(스텝 4)는 미채택.

## 2026-11-18

- **스모크 흔들림 고치기(v1.1.53, `fix/smoke-flaky`)** — 전체 실행·쓴 DB에서만 깨지던 스모크 단계의 원인을 코드로 찾아 고쳤다.
  - 앱: Assign에서 편집 뒤 다시 받기를 기다리는 동안 다른 줄을 고르면 늦게 온 따라가기(`follow`)가 고름을 편집한 줄로 되돌렸다 — `selectRow`가 따라가기를 버린다. 직원 행이 없는 계정(`/api/me` name 빈 글)은 상단 바 AI 작업 폴러를 켜지 않는다(늘 403이던 `/ai/jobs/recent`).
  - 스모크: 신호를 누르기 전에 걸어 기다린다 — 의미 확인 넷이 모두 켜진 저장 응답 뒤에 떠나기(검토 세 단계), 되돌리기 응답(캡션 자리), 다시 받은 단위 목록(대응 표), 그 글이 든 추천 카드(한/영 짝 — 비슷한 문장 카드는 늦게 온다). Order ⋯ 단추는 포커스 + Enter로 연다(올림이 스크롤에 풀려 틀이 누름을 받았다). 지도 ⓑ는 ⓐ와 다른 마디를 고른다(같은 마디를 다시 누르면 고름이 풀린다). 못 놓는 칸 머리는 맨 위가 그 머리인 점을 누른다. 끄는 동안 커밋 수는 세 창까지 재어 한 번이라도 0이면 통과(배경 다시 읽기). baseline의 AI 사용량은 빈 목록으로 돌려준다. 끌어 잇기·한/영 짝 단계는 끝에 그 저장의 되돌리기 세션으로 확정을 거둔다(배정 지우기는 다른 출처를 보류로 돌릴 수 있다).
  - 메인 세션이 더 고침: 편집 직후 곧바로 되돌리면 그 편집의 따라가기(`follow`)가 남아 다시 받은 뒤 은퇴한 Unit을 골라 `groups/by-unit` 404 → 되돌리기가 고름을 비울 때 따라가기도 비운다. 확인: 새 시드 전체 스모크 1,824 · 기본 스모크 모두 통과(첫 실행은 1,823 + 위 404 하나, v1.1.49 때는 실패 11 · 2).

- **편집 이음매 고치기(v1.1.52, `fix/editing-seams`, backend 코드 검토 5건)** — ① 따라 고치기의 같은 목록 후보가 "같은 표"라 장마다 자기 표를 가리키는 띠 표 제목 줄에서 목록이 끊겼다 → 띠 표 제목 줄을 표 밖 줄로 친다(서버 `_plan_set_number` · 프런트 `number-model.listFollowPreview` 같은 규칙, F5의 한/영 데이터 표 경계는 그대로). ② 번호 칸 줄을 이을 때 내용 줄을 `like`로 써 사람이 고친 번호가 읽은 값으로 돌아갔고, 띠 표 ↔ 표는 은퇴 단위를 보지 않았다 → 번호 칸 줄을 `like`로, 띠 표는 같은 자리에서 시작하는 단위의 `number_set`을 옮긴다(`_carry_number_sets`). ③ `counterpart_table_id`는 보기의 후보(`list_counterpart_options`)만 — 안쪽 띠 표 · 벗긴 표를 넘기면 단위를 두 번 세워 500이던 것을 422 `invalid_counterpart`로. ④ 사용자 결정(2026-11-19): 목차 줄은 나누기 · 합치기 · 골라 만들기 · 경계 옮기기를 받지 않는다(422 `toc_line_locked`, 먼저 목차 아님) — Assign 메뉴는 꺼진 항목(까닭 툴팁), 다듬기 줄은 숨김, 두 번 눌러 자르기 · 끌어 고르기는 목차 줄을 건너뛴다, 설명서 `#assign-toc` 한 문장. ⑤ `_merge_change`를 `_merge_changes` 하나로(모든 `_Change` 칸을 꼴대로 합친다 — 표 벗기기 + 안쪽 띠 표에서 `links` 등이 빠질 수 있던 것), 되돌리기는 기록을 먼저 `undone`으로 내린 뒤 다시 세운다(되돌리는 링크를 남은 기록으로 읽지 않게 — 지금 자료로는 드러나는 차이가 없어 시험은 "되돌린 뒤 짝 없음"을 지킨다).
  - 확인: pytest 새 시험 7(`test_sop_band` 2 · `test_sop_unwrap` 1 · `test_sop_pair_tables` 2 · `test_sop_toc` 1 · `test_sop_editing` 1) · backend 전체 3,075 · ruff, vitest `number-model` +1 · `paper-model` +2 · `assign-context-menu-model` +3(전체 1,573) · lint · tsc. 스모크는 돌리지 않았다.
  - 전체 검토(v1.1.49)에서 나온 것. 메인 세션 확인: backend 3,075 · vitest 1,585 · lint · tsc, `assign:` · `outputs` 스모크 869 통과. 실패 2 — KO/EN 추천 카드(전부터, `fix/smoke-flaky`에서 고침), 잘라 만들기 → 되돌리기 뒤 `groups/by-unit` 404 한 번(그 단계만 세 번 모두 통과, 전체 실행에서만 나는 타이밍 — 남은 일).

- **끌어 놓기 깊이를 줄의 최종 표시로(v1.1.50, `fix/order-bullet-drag-depth`)** — 칸을 넘는 끌기(`planCrossDrop`)가 깊이를 늘 번호 줄 규칙(상한 9)으로 재서, 글머리 기호 덩어리를 깊은 번호 줄 아래로 끌면 깊이 4를 저장하고 놓은 뒤 화면이 0–2로 눌러 튀었다. `calcDropDepths`가 줄마다 최종 표시(칸을 넘으면 도착 칸 `default_style`로 바뀐 뒤 — `previewCrossPlace`·서버 `restyle_moved`와 같은 규칙, WI 단계로 간 줄은 그대로)로 갈래를 나눠 글머리 기호 줄은 같은 칸 앞 글머리 기호 줄 + 1(상한 2, 번호 줄과 무관)·번호 줄은 기존 규칙으로 재고, 글머리 기호가 된 줄은 `getSectionDepths`처럼 한 줄씩 다시 눌러 저장 깊이와 화면 깊이가 같다. 같은 칸 안 끌기도 번호 첫 줄 아래 글머리 기호 줄들이 번호 깊이 차이를 받던 것을 갈래마다 따로 센다. `planCrossDrop`의 `dest`에 `defaultStyle`을 더했다(`output-c.tsx`가 넘김). 서버는 저장 때 글머리 기호 깊이를 누르지 않고 읽을 때만 누른다(`get_bullet_depths`) — 화면이 맞는 값을 보내므로 서버는 그대로 둔다. 확인: vitest 1,572 · lint · tsc, 새 시험 4개가 옛 코드에서는 실패.
  - 전체 검토(v1.1.49)에서 나온 것. 메인 세션 확인: vitest 1,572 · lint · tsc, `order:` · `outputs` 스모크 331 모두 통과.

- **Assign 고른 줄이 사라진 단위를 붙드는 것 고침(v1.1.51, `fix/assign-stale-selection`, 전체 검토 v1.1.49)** — 콘솔 404(`groups/by-unit`)의 원인: 되돌리기 · 다시 하기로 단위가 은퇴하는 편집(제목 ↔ 문장 · 경계 옮기기 · 첫 행 ↔ 캡션 · 그림 묶기/풀기)이 고름을 비우는 허용 목록에 빠져 있었다 → 목록을 뒤집어 제자리 편집(언어 · 참조 · 번호)과 판단 저장만 고름을 지킨다(`decision-step-model.shouldDropSelectionOnStep`). 편집 직후 원문 보기를 다시 받는 동안 묶음 · 후보를 부르지 않는다. 번호 칸을 고치는 줄의 덩어리는 화면 밖에서도 살려 둔다. 못 놓는 클릭 배치 자리에 까닭을 aria-label로.
  - 메인 세션 확인: vitest 1,574 · lint · tsc, 새 시드 `assign:` 스모크 835 통과, 백엔드 로그의 404 0건(전에는 단계마다 났다). 실패 1(캡션 자리 끌기 단계의 되돌리기 뒤 캡션 수)은 따로 두 번 통과 — 전체 실행에서만 흔들림.
- **대응 표 함께 벗기기 · 문장 짝(v1.1.49, `feat/pair-same-tables`, MD 1 §10 브랜치 10 — F8a, 사용자 결정 2026-11-19로 다시 짠 것)** — 표는 하나씩 벗긴다(같은 언어 일괄 벗기기 없음). 한/영 따로 문서에서 표를 벗길 때 다른 언어 절반에 같은 꼴(열 수 · 열 폭 ±0.1 cm · 첫 행 신호) 표가 아직 묶여 있으면 창이 한 번 묻는다 — 행 수 · 절반 안 순번까지 가장 비슷한 표 하나만 미리 고르고, 목록에서 다른 표나 **This table only**. 함께 벗기면 편집 한 번(`set_layout_table.counterpart_table_id`)이라 Undo 한 번에 둘 다 돌아온다. 둘 다 벗긴 대응 표(지금이든 나중에 따로든)는 같은 행 · 같은 순서 칸 줄끼리 코드 짝 제안(행 안 줄 수가 다르면 한 덩어리), 행 수가 다르면 짝 대신 추출 경고 `pair_rows_differ`(확인 불필요)와 알림.
  - 데이터: Alembic 없음. 판정은 순수 모듈 `app/sop/counterparts.py` 하나를 보기의 후보(`tables[].lang` · `counterparts`)와 짝 다시 세우기(`units.refresh_code_pairs`의 `ko_en_separate` 갈래)가 함께 쓴다. 사람이 고른 표 짝은 따로 저장하지 않고 남은 `set_layout_table` 편집 기록의 payload에서 읽는다(다시 하기는 `_Change.links`). 이미 짝에 든 줄은 빼고 나머지만 다시 세워, 확정한 짝 하나가 그 행의 다른 제안을 막지 않는다.
  - 정한 것(명세에 없던 것): 후보 목록은 다른 절반의 아직 묶인 표 전부(같은 꼴 먼저) — 맨 앞이 같은 꼴일 때만 묻는다. 경고는 `needs_ack: false`(검토 요청을 막지 않음, Documents 경고 칩에 보임). 행 수 비교는 표의 `n_rows`, 한 행의 줄 수가 다르면 한 덩어리 짝(F8b 조항 덩어리와 같은 규칙, 한쪽 `MAX_PAIR_SIDE` 넘으면 짝 없음). 시드에 9번 묶음 "SYNTHETIC 9 한/영 따로 표"(스모크용) 추가 — dev v1.1.47(브랜치 6, 시드 8번 "표 안 표")을 합치며 8 → 9.
  - 확인: pytest `test_sop_counterparts` 8 · `test_sop_pair_tables` 7(합성 `SYN-PAIR-1` — 가장 비슷한 표 · 다른 표 고름(다시 하기까지) · 이 표만 → 나중 짝 · 행 수 다름 → 경고 · 확정 짝 유지 · 422) · 시드 시험 · backend 전체 3,048 · ruff, vitest `counterpart-model` 5(전체 1,544) · lint · tsc. 스모크 `assign: counterpart table - …` 하나는 써 두고 돌리지 않았다. 설명서 "대응 표 함께 벗기기" · 경고 표에 한 줄.
  - 사용자 결정(2026-11-19): 같은 언어 같은 꼴 표는 함께 벗기지 않고, 다른 언어 절반의 대응 표만 확인창으로 한 번 묻는다(가장 비슷한 1개를 미리 고르고 다른 표로 바꿀 수 있음). 메인 세션 확인(dev v1.1.48을 합친 뒤): backend 3,068 · vitest 1,567, `assign:` 스모크 817 통과(실패는 흔들리는 단계와 정리 브랜치로 넘긴 콘솔 404). 시드는 "SYNTHETIC 9 한/영 따로 표"(9번).
- **표 안 표 스모크 자리 재기(`fix/nested-place`)** — `assign: nested table - unwrapping …`의 "값 표가 칸 두 문단 사이" 검사가 풀기 전환 도중에 재서 실패했다(197 < 346 < 230 — 문단 줄은 펼치는 동안 transform으로 옛 표 칸 자리에 붙들려 있고, 키 없는 값 표 줄 상자만 새 자리). 화면 · 모델은 그대로이고, 스모크가 Old 칸의 애니메이션이 끝나기를 기다린 뒤 잰다(`waitForOldMotion`). 브랜치 4의 `assign: unwrap table …` 둘도 같은 꼴의 경주였다 — 서버 상태(API)가 바뀐 것만 보고 바로 재거나 눌렀는데, 화면은 새 원문 보기를 받고 걷기(160ms) 뒤에야 바뀌고 칸 줄의 testid는 표 안 칸 조각에도 있다. 표 줄이 화면에서 빠지고 전환이 끝나기를 기다린 뒤 재고 누른다(바뀐 데이터로 용지 모델을 돌려 보니 칸 줄은 문장 카드로 맞게 나왔다).

- **캡션 자리 · 후보 · 그림 여럿 ↔ 캡션 하나(v1.1.48, `feat/caption-slot`, MD 1 §10 브랜치 8 — F7)** — 표·그림마다 캡션 자리를 템플릿 규칙대로 둔다(표는 머리 줄 = 위, 그림은 그림 밑 한 줄 = 아래, 원문 자리와 상관없이 §11-5). 캡션은 테두리 칩(문장 같은 캡션은 테두리만 주황 — 캡션 꼴 아님, 또는 마침표로 끝나고 번호 뒤 40자 넘음). 오른쪽 칸 Shape 아래 캡션 자리 칸: 비었으면 후보 단추(2칸 안 캡션 꼴 문단 + 바로 위·아래 문단 · 첫 행 · 캡션 있는 이웃 그림 · ✎ 써 넣기, 오른쪽에 작은 설명, 가장 그럴듯한 것 강조), 채웠으면 칩과 손잡이(↩ 다시 첫 행으로 · ✂ 한/영 나누기 · × 떼서 문장으로 · 그림 풀기). Old 용지에서 문장 카드를 캡션 자리로 끌면 붙고, 칩을 밖으로 끌면 뗀다. 후보를 누르면 글이 자리로 미끄러진다(`useUnwrapMotion` 붙이기 — 그림 캡션은 줄째 전환 키라 나타나기만). 표의 Shape 줄 [캡션 붙이기] 단추와 캡션의 Shape 줄은 캡션 자리로 옮겼다(우클릭 메뉴는 그대로).
  - 데이터(Alembic `0030`, down `0029`): `units.caption_figure_id`(묶음의 첫 그림, FK SET NULL)와 되돌리기 기록 `unit_edits.figure_changes`. 편집: `attach_caption`을 블록 자리 2 안으로 넓힘(`caption_slot.py` — 문단 · 표(바깥 표 하나) · 그림이 한 자리, 빈 문단 안 셈, 프런트 사본 `caption-slot-model.ts`), 새 `set_first_row_caption`(첫 행 칸 문장 ↔ 캡션, 칸 블록 위 캡션의 `detach_caption`은 그 표의 칸 문장으로, 표를 벗기면 묶이지 않은 칸 문장으로) · `group_figures`(원문 순 첫 그림이 머리, 나머지 그림의 캡션을 머리로 옮김) · `ungroup_figures` — 모두 쪼개기 편집이라 Ctrl+Z. 묶인 그림은 `attach_caption` 422 `caption_shared`, 확정 캡션 검사(`caption_required`)와 프런트 `isCaptionGate` · 남은 수는 캡션 있는 머리의 그림을 캡션 있는 것으로 본다(게이트 규칙 자체는 그대로).
  - 열린 질문: "캡션 없이 두기(WI로 갈 때만)" 후보는 게이트가 그대로라 두지 않았다(작업 4) · 묶인 그림의 캡션은 결과물 C · Excel에서 머리 그림에만 실린다(묶음 아래로 옮길지) · 끌어 놓기도 2칸 안만(더 먼 문장은 빨간 까닭) · 한/영 짝 줄을 끌면 "한 문장씩" 거절(KO · EN 둘을 한 번에 붙일지) · 비어 있는 "↓ 바로 아래 문단 — 없음" 같은 누를 수 없는 후보는 그리지 않았다 · "원문 표 3 → 표 2"는 New 칸의 기존 표시만 · 위쪽 줄 캡션 남은 수 띠는 그대로 · 데모 시드에 캡션 묶음은 넣지 않았다(첫 행 · 그림 묶기 스모크는 맞는 자료가 없으면 건너뜀).
  - 확인: pytest `test_sop_caption_slot` 13(합성 `SYNTHETIC_OLD-9` — ①–⑦, 커버리지, 되돌리기 · 다시 하기) · `test_sop_editing`(먼 문장 사례를 3칸으로) · `test_migrations`, vitest `caption-slot-model` 15 · `caption-model` +2 · `paper-model` +1 · lint · tsc. 스모크 `assign: caption slot - …` 셋(끌어 붙이고 칩 끌어 떼기 · 첫 행 올리고 되돌리기 · 그림 묶고 풀기)과 고친 `assign: attach and detach a caption from Shape`는 써 두고 돌리지 않았다. 설명서 "쪼개기와 묶기" · Shape 글 고침, "캡션 자리" 조각 추가(그림은 정식 업데이트 때).
  - 사용자 결정(2026-11-19, §11-5 + 저장 모양): 캡션 자리는 템플릿 규칙(표 위 · 그림 아래), 후보는 위아래 2블록 안 캡션 꼴, 문장 같음 = 마침표 · 40자, 그림 여럿 ↔ 캡션 하나는 그림 Unit의 "같이 쓰는 첫 그림" 열(Alembic `0030`). 메인 세션 확인(dev v1.1.47을 합친 뒤): backend 3,052 · vitest 1,562, 캡션 스모크 단계 통과(첫 행 · 그림 묶기 단계는 데모 시드에 자료가 없어 건너뜀). 남은 다듬을 것: 첫 행을 캡션으로 올린 표를 확정하면 새 문서 표에 빈 첫 행이 남음, 묶인 그림의 캡션은 결과물에 머리 그림에만 실림.
- **표 안 표(v1.1.47, `feat/unwrap-nested`, MD 1 §10 브랜치 6 — F2, 같은 꼴 표 함께 벗기기는 뺌: 사용자 결정 2026-11-19 "표는 하나씩")** — 벗긴 바깥 표의 칸 줄 사이, 안쪽 표가 원래 놓인 문단 자리에 안쪽 표를 다시 보통 표 한 줄로 그린다(추출은 안쪽 표를 칸의 모든 문단 뒤에 내므로 칸 글을 그 자리에서 둘로 나눈다 — `paper-model.orderBlockPieces`, 블록 일부 항목 `range`, J/K 순서도 용지 순서). 안쪽 표도 같은 **Unwrap table**로 또 벗기고, **↺ Back to table**은 누른 표만(겹마다 제 세로선 · 제 머리). 바깥 묶음의 세로선은 아직 표인 안쪽 표 줄을 지나 이어진다(`getRowUnwrapTable`이 표 줄은 바깥으로 올라가 찾는다).
  - 데이터 · API: Alembic 없음. 문서 보기 `tables[]`에 `is_band`와 `anchor {block_id, at}`(신호 `place`의 문단 수를 바깥 칸 블록 신호 `paras`로 글자 자리로 — `segment.read_table_place` · `find_anchor_offset`). 편집 `set_layout_table`이 띠 표가 아닌 표를 바꿀 때 바로 안쪽 띠 표도 함께 제목 줄 ↔ 표로(`editing._merge_change`로 한 편집, 되돌리기 한 번) — 판단 있는 안쪽 제목 줄은 확인창이 함께 센다(`countDecidedLines`), 전환 범위도 함께(`listUnwrapScopes`). 결과물 A · Excel A 위치는 바깥 칸부터 `표 4 · 3행 2열 › 표 6 · 2행 1열`(`outputs._format_outer_cells`, 라벨 `nested_separator`, 스냅숏 `TableInfo.parent_id · place`, `BlockInfo.table_id`).
  - 정한 것(명세에 없던 것 — 열린 질문): 바깥을 다시 표로 묶으면 바깥과 함께 제목 줄이 된 띠 표만 함께 표로(따로 벗긴 안쪽 표는 그대로). 띠 표 제목 줄 위치도 `… › 띠 표`, 표 단위는 `… › 표 4`, 칸 자리를 모르는 옛 추출은 `표 3 › …`. 띠 표 제목 줄은 바깥 묶음 세로선에 들지 않는다(줄 중간이면 그 뒤에 머리가 다시 선다). 결과물 A의 줄 순서는 지금처럼 단위 자리(pos) 순이라 칸 두 문단 사이 안쪽 표의 줄은 그 칸의 뒤 문단 뒤에 온다(용지와 다름). 데이터 바깥 표는 지금처럼 안쪽 표를 바깥 표 뒤에 그린다.
  - 시드: 8번 묶음 "SYNTHETIC 8 표 안 표"(작업 표 하나 — 첫 행 띠 표 7.1, "점검 항목" 칸 두 문단 사이 값 표, "권한 표" 칸 권한 표). 스모크 `assign: nested table - …` 셋은 써 두고 돌리지 않았다.
  - 확인: pytest `test_sop_unwrap_nested` 6(합성 `SYN-UNWRAP-2` — 자리 신호 · anchor, 바깥 벗기기 = 띠 표 제목 줄 + 값 표 그대로 + 한 번 되돌리기, 안쪽 또 벗기기 · 겹마다 다시 표로, 판단 있는 안쪽 제목 줄 확인, 결과물 A 앞붙이, 커버리지) · `test_seed_sop_demo` 12 · backend 전체 3,039(스냅숏은 안쪽 표가 있을 때만 표 신호를 읽는다 — 신호 열 전 스키마의 이행 시험) · ruff, vitest `unwrap-model` 표 안 표 5(전체 1,544) · lint · tsc. 설명서 `#assign-nested`, API 계약 한 줄.
  - 사용자 결정(2026-11-19): 같은 언어 안 같은 꼴 표 일괄 벗기기는 하지 않는다(혼란만 더함) — 표는 하나씩. 메인 세션 확인(dev v1.1.46을 합친 뒤): backend 3,039 · 전체 스모크 1,754 통과. 실패 중 새로 보인 "벗긴 표의 줄을 배정한다"(4의 단계)는 사용자 요청으로 남은 브랜치를 먼저 합친 뒤 전체 검토에서 본다. 감사는 합친 dev에서 돌린다.

- **클릭 배치(v1.1.45, `feat/assign-click-place`, MD 2 §S3 브랜치 e — 기본 · 템플릿 보기)** — Old 줄을 고른 채 안 쓴 New 문서의 자리를 눌러 보낼 곳을 고른다(고르기만, 확정은 ↵ · Confirm). 칸 머리 · 5장 범주 행은 그 칸 끝(줄이 있으면 `after_target_id` = 마지막 줄, 없으면 position 키 없음), 빈 칸 자리 표시는 자리 없이, 번호를 세는 칸의 첫 줄 앞 · 의미 묶음 사이 틈은 그 자리(`null` = 맨 앞). 자리 목록은 끌기와 같은 `place-spot-model` — 틈은 끌기의 줄 위 · 아래 절반 꼴로 만들어 `resolvePlaceSpot`이 같은 답을 내고(`listGapSpots` · `buildGapBlocks` · `readGapKey`, 템플릿 두 절반의 같은 경계는 같은 키), 못 놓는 까닭(묶음 제목 · 7.2 · N/A · 같은 칸 · 앱이 만드는 목차 · 표지 · 빈 Site 표 · Attachment 1)도 같은 규칙. 9장은 결정 C대로 놓되 부록 선언 알림.
  - 화면: 칠하기 · 틈 꼬리표("6.1.1 다음 — 6.1.2가 된다") · 빨간 까닭은 CSS `:hover`와 `data-place*` 속성만(포인터마다 종이를 다시 그리지 않음, 끄는 동안은 끌기 표시만). 자리 보기는 `components/assign/place-spot.tsx` 하나를 New 칸(`place` prop)과 템플릿(`spotProps` · 새 `renderGap`)이 함께 써서 두 절반의 같은 자리는 함께 골라진다. 고른 곳 상자에 위치 줄(`assign-chosen-position`, `readPlacePosition` · `formatPlacePosition` — 초안이 열린 엮은 문서의 칸이면 추천 카드 · 끌기로 고른 것에도 보임), 칸 확정 알림은 "확정함 · OLD-… → 칸 머리 · 번호" + 되돌리기. 다른 줄의 AI 제안 줄은 누를 수 없고 알림 꼬리표, 고른 줄 자신의 AI 제안 줄은 그 AI 추천 카드와 같다(§9-7). 역할 단추 자리의 ↵는 그 자리를 누른다(전역 단축키가 `[role=button]`을 넘긴다).
  - 고침(스모크): 틈 띠가 줄 끝 4px를 덮어, 놓는 순간(엔진이 `data-box-drag`를 먼저 걷어 CSS `pointer-events`로 비킬 수 없다) 끌어 놓기가 줄 대신 띠를 읽어 문장 사이 놓기가 사라졌다 — `findUnderPoint`가 `elementsFromPoint`에서 `data-drag-pass`(틈 띠)를 건너뛴다(`pickUnderPoint` 시험).
  - 열린 질문: 고른 줄의 AI 제안이 든 칸 머리도 끌기처럼 "같은 칸"으로 거절(끌기와 같은 답 유지) · 알림의 칸 머리는 끌기 꼬리표와 같은 `readSectionHead`("6.1. Procedures › Filter change") · 알림의 되돌리기는 세션 되돌리기 한 걸음(그 사이 다른 저장이 있으면 그것을 되돌린다) · 번호 없는 WI 칸의 위치 글은 "at the end" 등만.
  - 확인: vitest 1,528(`place-spot-model` +10) · lint · tsc. 스모크 `assign: click place - …` 둘(기본 보기 틈 · 범주 · 빈 칸 · 못 놓는 묶음 제목, 템플릿 보기 두 절반 · 목차)은 써 두고 돌리지 않았다. 설명서 "보낼 곳 고르기"에 **자리를 눌러 고르기** 추가(그림은 정식 업데이트 때).
  - 메인 세션 확인(dev v1.1.44를 합친 뒤): vitest 1,533 · lint · tsc, 새 시드 `assign:` 스모크 757 통과(실패는 정리 브랜치로 넘긴 콘솔 404). 첫 실행에서 기존 끌어 놓기 단계가 깨졌다 — 클릭 배치 틈 띠가 줄 끝을 덮어 놓는 순간 놓기가 사라짐(끌기 엔진이 `data-box-drag`를 먼저 걷고 놓기를 부름) → `findUnderPoint`가 `elementsFromPoint`로 `[data-drag-pass]`를 건너뛰게 고쳤다. 남은 다듬을 것: 고른 줄의 AI 제안이 든 칸을 누르면 "이미 이 칸에 있습니다"(확정 전이라 어색), 위치 글의 칸 머리가 "6.1. Procedures › …" 꼴.

- **표 벗기기 → 문장 카드(v1.1.46, `feat/unwrap-cards`, MD 1 §10 브랜치 4 — F1 + F3 + F11의 표 부분)** — 벗긴 표(레이아웃 표)의 칸 줄을 Old 용지에서 표가 아니라 보통 문장 카드로 그린다(`paper-model`이 칸을 문단처럼 제자리에 편다 — 원문 순 = 행 → 왼쪽부터). 같은 표의 줄 묶음 왼쪽에 세로선 하나(2px, accent 45%, 줄과 틈을 잇는다), 묶음 머리에 "↺ Back to table" 하나만(`lib/unwrap-model.ts`). 벗기기는 늘 사람이 누른다(Shape의 **Unwrap table**, 지금 자리), 다시 표로는 묶음 머리와 벗긴 줄의 Shape 맨 아래(F12 A3). 둘 다 `useUnwrapMotion` 전환(표 선 · TABLE 머리가 걷히고 칸 글이 같은 블록 · 시작 자리 키로 미끄러진다, 화면 안만, 움직임 줄이기면 번쩍임) — 새 원문 보기를 먼저 받아 전환 안에서 그리고 다시 받는 동안 그것을 쓴다. 긴 문서 덩어리(`PaperChunk`)는 그대로 — 머리 · 세로선은 줄마다 달려 덩어리를 가르지 않는다.
  - 데이터: 새 저장 구조 없음(Alembic 없음). 편집 `set_layout_table`(벗기기)이 번호만 든 칸(신호 `cell`)의 줄을 같은 행 다음 칸의 첫 줄과 한 줄로 합친다 — 처음 쪼개기의 레이아웃 표 규칙과 같은 판정(`segment.is_number_cell_range` 공용), 붙을 줄이 없으면 제 줄(§11-7). 다시 표로는 그 줄을 합친 채 묶는다(처음 모양은 Ctrl+Z). 배정이 있으면 F12 A6 문구의 확인창 — 화면이 그 표의 판단 있는 줄을 세어 서버에 보내기 전에 묻는다(`unwrap-model.countDecidedLines`, 409를 거치지 않음 — 낡은 화면이면 서버의 409 `confirm_required`가 대신 묻는다). 확인한 다시 표로가 푼 배정은 Assign Undo가 살리지 않는다(되돌리기 설계 §4.4) — 스모크는 문서 편집 기록 되돌리기 둘로 시드를 처음 그대로 둔다(벗기면 문장이 된 캡션 · 번호를 받은 줄은 다시 표로만으로는 처음 모양이 아니다). 결과물 A 위치는 지금 꼴 `표 3 · 1행 2열`(§11-6), 번호 칸을 받은 줄은 내용 칸을 가리킨다. 요약 `unwrapped_rows`("풀린 표에서 온 줄", 있을 때만 — 화면 요약 · Excel B).
  - 정한 것(명세에 없던 것): 확인창 제목 ko는 F12 A6 꼴 "표 3을 다시 표로 묶을까요?" — 을/를은 번호 끝자리 소리로(`place-spot-model.readObjectParticle`, 주격 `readSubjectParticle` 옆, 사용자 결정 2026-11-19). 알림 "표를 벗겼습니다" / "다시 표로 묶었습니다". 고칠 수 없는 사람(읽기 전용 · New 문장 고치는 중)에게는 머리 없이 세로선만. 칸 선 색은 표에서 물려받게 바꿨다(`.ptbl` — 전환이 표 하나의 테두리만 옅게 해 선 전체를 걷는다).
  - 하지 않은 것: N:1 "이 문장에 잇기"(떨어진 라벨 줄을 안 쓴 문서의 New 문장에 잇기)는 따로 브랜치 `feat/assign-join-sentence`. 안쪽 표 · 같은 꼴 표는 브랜치 6. dev v1.1.44(띠 표 → 제목 줄, 잇기)를 합치며 `set_layout_table`은 띠 표면 브랜치 5의 제목 줄로, 아니면 이 브랜치의 문장 카드로 갈라 둘 다 살렸다(Shape는 줄마다 **↺ Back to table** 또는 **Back to band table** 하나).
  - 확인: pytest `test_sop_unwrap` 5(합성 `SYN-UNWRAP-1` — 표 1줄 → 칸 · 문단마다 줄, 번호 칸, 되돌리기, 다시 표로 확인 · 표 밖 배정 그대로, 커버리지, 결과물 A 위치 · 요약) · 요약 키 시험 · backend 전체 3,022 · ruff, vitest `unwrap-model` 4 · 조사 1(전체 1,506) · lint · tsc. 스모크 `assign: unwrap table …` 둘은 써 두고 돌리지 않았다 — 화면 · 전환은 브라우저로 보지 못했다(공용 부품 `paper.tsx`를 고쳐 전체 스모크 · 감사 대상).
  - 사용자 결정(2026-11-19, §11-3 · §11-6 · §11-7): "다시 표로"는 배정이 있으면 보내기 전에 한 번 묻고 풀기, 위치 칸은 dev 꼴 그대로, 번호만 든 칸은 같은 행 첫 줄의 번호. 메인 세션 확인(dev v1.1.44를 합친 뒤): backend 3,031 · vitest 1,539 · lint · tsc, 전체 스모크 1,672 통과 → 고친 뒤 새 시드 `assign:` 740 통과, 겹침 · 대비 감사 통과, 레이아웃은 dev에도 있는 R2뿐. 알릴 것: 확인하고 푼 배정은 되돌리기 밖이라 Ctrl+Z로 처음 표까지 돌아가지 않는다(문서 편집 되돌리기로는 된다). 데모의 서식 번호 칸 "F-45-30-11"이 번호 꼴(`A-1-2`)에 맞아 벗기면 옆 줄 번호가 된다 — 실제 SOP의 서식 번호 칸으로 다시 볼 것.

- **놓인 New 문장 잇기(v1.1.43, `feat/assign-join-sentence`, MD 2 §S3의 일부 앞당김 — 사용자 결정 2026-11-19)** — 안 쓴(composed) New 문서에서 Old 줄을 고른 채 사람이 확정해 놓은 문장을 누르면 작은 메뉴가 뜬다: **Link to this sentence**("Old 2줄 → New 1문장 · 그 뒤 글을 고쳐 쓴다")와 **Place after this line**. 떨어진 Old 줄(라벨 "관리자" + 내용 줄)을 한 New 문장에 잇는 MD 1 F3의 길이다. 고르기만 하고 저장은 ↵·Confirm(고르면 포커스가 Confirm으로).
  - 저장은 백엔드 변경 없음 — 놓인 문장(origin `units`)을 `id`·`revision` + 지금 자리 + 출처 `[기존…, 고른 줄 단위]`로 되보내면 서버가 합침으로 정하고 글은 그대로 둔다(시험 `test_join_second_unit_into_a_placed_target_merges_sources`로 못박음). 프런트는 보낼 곳 `{ kind: "join", docId, targetId }`를 더했고 `buildGroupSave`가 link와 같은 줄 단위 고르기 · 짝 남는 언어 `release_unit_ids`를 쓴다. 고른 곳 상자는 `아직 안 쓴 문서의 문장` + 문서 번호·문장 번호·글 + "이 문장에 잇기 (Old n줄 → New 1문장)".
  - 누를 수 있는 문장(`lib/join-sentence-model.ts`): 확정된 문장·출처 있음·고른 줄에 같은 언어 글 단위가 있고 아직 그 문장의 출처가 아님. AI 제안·표·그림 줄과 편집 권한 없음은 읽기만(전에 읽기 전용 `span`이던 자리가 이 조건에서만 `button.new-hit`). 저장 응답은 그 자리에서 출처·종류만 미리 고쳐 번호가 깜빡이지 않는다. "이 줄 다음에 놓기"는 끌어 놓기의 `resolveGapDrop`(그 의미 묶음 뒤)과 `draft.position`을 그대로 쓴다 — 고른 줄이 이미 그 칸에 있으면 항목이 없다.
  - 확정 뒤(F12 E4, 사용자 결정): 잇기 저장만 다음 줄로 넘어가지 않고 그 줄에 머문다(`shouldAdvanceAfterSave` — 다른 확정은 평소대로). 고른 곳 상자 머리가 여러 Old 줄이 합쳐진 문장이면 `Old n줄 → New 1문장 · 고쳐 씀`이고, 그 문장의 연필(Rewrite)에 포커스를 둔다.
  - 열린 질문: 출처 순서는 잇는 순서(라벨 줄을 나중에 이으면 뒤) · 템플릿 보기 클릭과 고른 줄 자신의 AI 제안 줄 클릭은 브랜치 e · "다른 줄의 AI 제안 — 확정 전이라 누를 수 없음" 툴팁은 안 넣음.
  - 확인: vitest(`join-sentence-model` 13 · `classify-model` join 5 추가) · lint · tsc, pytest 한 파일 64. 스모크 `assign: join a picked Old line to a placed New sentence …`은 써 두고 돌리지 않았다. 설명서 "보낼 곳 고르기"에 글 추가(그림은 정식 업데이트 때).
  - 사용자 결정(2026-11-19): MD 1 F3의 떨어진 줄 잇기 길이 아직 안 쓴 문서에 없어(dev 확인 — 여럿 골라 하는 일은 지우기 · 밖으로 옮기기뿐), 클릭 배치(e)에서 "이 문장에 잇기"만 떼어 4와 함께 했다. 확정 뒤 그 줄에 머물고 고쳐 쓰기에 포커스(F12 E4). 메인 세션 확인: vitest 1,519 · lint · tsc, `assign:` 스모크 706 통과(실패는 흔들리는 단계와 정리 브랜치로 넘긴 콘솔 404).

- **띠 표 → 제목 줄(v1.1.44, `feat/band-heading`, MD 1 §10 브랜치 5 — F4 + F11 띠 표 위치 · F12 G5, §11-1 권장대로)** — 꼴이 확실한 띠 표(추출기 신호 `band` — 1행 3칸 · 번호 꼴 첫 칸 · 빈 가운데 칸 · 글 있는 셋째 칸 — 이고 본문의 바깥 표)는 옛 문서를 올릴 때 벗긴 표(`is_layout`)로 두고, 번호 칸 블록 전체 + 제목 칸이 `heading` 단위 하나다(번호 칸 `7.4` · 출처 `cell`, 글은 제목만 — 번호가 두 번 나오지 않는다). 데이터 표 안 · 머리말의 띠 표와 가운데 칸에 글이 있는 표는 표로 두고, 사람이 벗기면 같은 제목 줄이 된다. Alembic 없음, 추출기 그대로(5).
  - 편집: 새 연산 없이 `set_layout_table`이 띠 표면 단위 모양을 바꾼다(`editing._plan_band_layout` — 처음 쪼개기 `build_unit_drafts`를 그 표의 칸 블록에 다시 돌려 제목 줄 ↔ 표 단위 + 새 칸 문장, 새 칸을 같은 변경의 표 단위에 묶는 `_Draft.group_draft`). 한 편집이라 되돌리기 · 다시 하기가 같은 Unit id로 오간다. 표 밖 줄과 합친 제목 줄은 422 `cell_crosses_table`, 띠 표 제목 줄의 `set_heading`(문장으로)은 422 `heading_shift_kind`. "`table_id`가 있는 `heading`"이 띠 표 제목 줄이다(`segment.is_band_heading` ↔ 프런트 `isBandHeading`).
  - 화면: 용지가 벗긴 띠 표를 표 대신 제목 줄 조각 하나로 그린다(번호 칸 블록은 번호 칸으로 가려지고 빈 가운데 칸은 그리지 않음). Shape 맨 아래 **Back to band table**, 우클릭 · Shape에 띠 표 제목 줄의 **Turn into sentences** 없음. 추천: 띠 표 제목 줄에 AI가 SOP 칸을 권했으면 그 칸의 칸 제목 자리를 바로 앞에 함께(카드 꼬리 **Slot heading**). 결과물 A · Excel A 위치 `§7.4 · 띠 표`(en `Band table`), 원문 칸은 제목만.
  - 시드: 7번 목차 묶음 본문에 띠 표 "7.4 | | 필터 교체 (Filter change)"를 더했다(남은 수 3 → 4 — 목차 스모크의 숫자도 고침). 스모크 `assign: band heading …` 둘은 써 두고 돌리지 않았다.
  - 확인: pytest `test_sop_band` 8(합성 `SYNTHETIC_OLD-BAND` — 올리자마자 제목 줄 · 번호 한 번 · 애매한 띠 표 둘 · 벗기면 제목 줄 · 표로 되돌리기 + 되돌리기/다시 하기 · 커버리지 그대로 · 합친 줄 거절 · 결과물 A/Excel A 위치), `test_sop_numbers`의 띠 표 셋을 새 동작으로 고침 · backend 전체 3,025 · `test_seed_sop_demo` 11 · ruff, vitest 1,505(`paper-model` 2 · 추천 1 · 메뉴 1) · lint · tsc.
  - 사용자 결정(2026-11-19, §11-1): 꼴이 확실한 띠 표는 올릴 때부터 제목 줄, 애매하면 표로 두고 벗기면 제목 줄, "표로 되돌리기". 메인 세션 확인(dev v1.1.42를 합친 뒤): backend 3,025 · vitest · lint · tsc, 전체 스모크 1,680 통과(실패는 흔들리는 단계와 정리 브랜치로 넘긴 콘솔 404). 새 문서(New 쪽) 띠 표는 그대로(파일 구조를 따른다).

- **제목 → 문장(v1.1.42, `feat/heading-sentence`, MD 1 §10 브랜치 9 — F8b = 설계 2d, 짝 1:1 · 번호 물려받기)** — 조항형 옛 SOP의 "제목 N수준" 조항을 문장으로 바꾼다. 규칙 `segment.is_heading_like`(문장 끝 둘 이상, 또는 머리 번호 뒤 글 60자 초과 + 마침표 — 합성 값)를 쪼개기와 추출기 절 이름이 함께 쓴다. **옛 문서를 올릴 때 앱이 먼저 한다**(명세 자신의 규칙이라 원칙 1의 "확실할 때"로 봄) — 새 문서·이미 쓴 문서와 그 전에 올린 문서는 그대로. 바꾼 조항 바로 뒤의 번호 없는 다른 언어 제목(번역)도 함께 바꾸고 절을 잇는다.
  - 데이터: Alembic `0029` `units.from_heading`(bool, 기본 거짓). 번호 물려받기는 `number_source = "pair"`(범위 없음 · `number_len` 0, `numbering.find_inherited_numbers`) — 번호 없는 바꾼 조항의 첫 문장이 바로 앞 블록의 다른 언어 번호 조항에서 받는다. 바꾼 문장의 타자 번호는 제목 줄처럼 처음부터 번호다.
  - 짝: 코드 짝은 바꾼 조항마다 덩어리, 문장 수가 같은 두 조항은 문장마다 1:1(`suggest_interleaved_pairs`의 `clauses`). 그 밖의 짝 규칙은 그대로다.
  - 편집 `set_heading {unit_ids, heading}` — 제목 → 문장마다(표시 · 번호 물려받기), 문장 → 제목(바꾼 문장은 조항 줄 전체를 모아 하나로). 한 편집이라 되돌리기 한 번, 뒤에 새로 활성이 된 단위의 짝만 다시 세운다(`units.pair_new_units`). 거절 `heading_shift_kind`.
  - 화면: Old 용지에 바꾼 조항 짝마다 머리 "[Heading → sentence] Headings n → sentence pairs m · ↺ To heading"(`lib/heading-shift-model.ts`), Shape 맨 아래 **Back to heading**(짝이면 두 조항 줄), 우클릭 **Turn into sentences** · **Make it a heading** / **Back to heading**, 제목 줄 Shape에 문단 기호 단추. 설명서 `#assign-heading-shift`, API 계약 한 줄.
  - 확인: pytest `test_sop_heading_sentence` 15(합성 `SYN-HEADING-1` — 규칙 · 1:1 짝 · 물려받기 · 진짜 제목 · 되돌리기/다시 하기 · 커버리지) · backend 전체 3,017 · ruff, vitest(`heading-shift-model` 3 · 메뉴 3) · lint · tsc. 스모크 `assign: heading to sentence …` 둘은 써 두고 돌리지 않았다.
  - 메인 세션 확인(dev v1.1.41을 합친 뒤): backend 3,017 · ruff · vitest 1,501 · lint · tsc, 전체 스모크 1,655 통과. 실패 중 새 것은 단위를 고친 직후 사라진 단위의 묶음을 한 번 더 받다 나는 콘솔 404(`groups/by-unit`, 제목 ↔ 문장 두 단계와 끌어 고른 글 단위 만들기 — 기능 확인은 통과) — 저장 직후 고른 줄과 단위 목록이 맞물리는 순서 문제라 스모크 정리 브랜치로 넘겼다. 나머지는 흔들리는 단계(Documents WI 끌기는 따로 돌리면 통과, dev에서도 통과). 진짜 제목 짝("1. Purpose"/"목적")은 번호를 물려받지 않는다(지금 그대로 — 사용자에게 알림). PostgreSQL에서 `0029`는 돌려 보지 못했다.

- **Order 템플릿 보기(v1.1.41, `feat/order-template-view`, MD 2 §S5 ③ · 4-a · 4-d)** — Order 문서 머리(번호 · 제목 줄 오른쪽, 문서 종류 칩 앞)에 **Basic | Template** 전환(`sopa.order.template`). Assign과 같은 부품 `components/ui/view-switch.tsx`로 뽑아 둘이 함께 쓴다 — 좁은 머리는 컨테이너 쿼리로 아이콘만(`.c-doc-head`). 템플릿은 보기만 한다: 위에 안내 한 줄, 줄 끝 단추 · 끌기 없음, 같은 `TemplateView`(branch 11)에 C 문서를 그대로 넘기니 번호는 C 번호다. "번역 없음" 자리는 템플릿에서만 보인다.
  - 결정(최소·되돌리기 쉬운 쪽): Order에는 번역 만들기 · 직접 쓰기가 없어, 자리를 누르면 그 줄의 Old 출처(`getGroupByTarget` 첫 단위)를 고른 채 Assign을 연다(`getAssignSourceHref`) — 포커스를 번역 만들기 단추까지 옮기지는 않는다. 작성자만 누를 수 있다. To-Be를 받기 전에는 전환이 없다(이름 사전 때문).
  - 확인: vitest 1,460 · lint · tsc. 스모크 `order: template view switch …` · `order: the No translation slot …` 둘은 써 두고 돌리지 않았다.
  - 메인 세션 확인(dev v1.1.40을 합친 뒤): vitest · lint · tsc, `order:` · `outputs` 스모크 330 통과 — 실패 1은 스모크가 고른 "번역 없음" 자리가 Old 출처 없는 줄이라 Assign 처음으로 간 것(명세대로) → 주소에 줄이 있을 때만 고름을 보게 고쳤다. 1120에서 문서 머리가 넘치지 않는 것을 쟀다. 남은 다듬을 것: 출처 없는 줄의 "번역 없음" 자리는 Order에서 누를 곳이 Assign 처음뿐이다, 자리 툴팁 글이 Assign 기준이다.

- **템플릿 보기 끌어 놓기(v1.1.40, `feat/template-dnd`, MD 1 §10 브랜치 12 — F9 끌어 놓기)** — Old 조각을 New 칸 템플릿 보기에 놓으면 기본 보기와 같은 저장 · 바로 확정 · Undo다. 판단은 새 순수 모델 `lib/place-spot-model.ts`(자리 목록 — 칸 자리 · 줄 사이 · 앱이 만드는 것 → 갈 칸 + `position` + 꼬리표 번호 + 못 놓는 까닭) 하나이고, 줄 사이는 `resolveGapDrop`을 그대로 불러 기본 보기와 답이 같다(시험으로 맞춤). 다음 브랜치 e(클릭 배치)가 같은 모델을 쓴다.
  - 칸 자리(장·절 제목 · 범주 행 · 빈 칸 · 3·4장 표 머리)는 칸 끝(마지막 줄 뒤, 빈 칸은 자리 없음), 줄 위는 묶음 앞·뒤에 선 + "after 6.1.1 (becomes 6.1.2)". 거절: 묶음 제목(7 · 7.1) · 7.2 · 목차 · 표지 · 2장 빈 표 · 8장 Attachment 1 + 기본 보기의 N/A · 같은 칸. 6 · 9장 머리는 그대로 받는다(사용자 결정 C), 선언한 부록이 없는 9장은 꼬리표에 알림만.
  - 끄는 동안 칠하기는 시작 때 DOM에 `data-tpl-open`을 바로 단다(움직일 때 React를 다시 그리지 않음 — 시작·끝에 결정 칸 안내 글 상태만 바뀜). 확인: vitest 1,476 · lint · tsc. 스모크 `assign: template view drag …` 둘은 써 두고 돌리지 않았다.
  - 메인 세션 확인(dev v1.1.39를 합친 뒤): vitest 1,492 · lint · tsc, `assign:` 스모크 668 통과 — 실패 셋을 스모크 쪽에서 고쳤다(되돌리기 알림이 보기를 오가는 사이 10초가 지나 사라짐 → 없으면 Ctrl+Z, 좁은 머리에서 접은 확대 %를 보이기 기다림 → 붙어 있기만 기다림, 데모 시드에 번호 줄 칸이 없음 → 건너뜀). 새 시드에서 두 단계 42 통과. 에이전트가 정한 것(되돌리기 쉬움): 거절 꼬리표는 기존 끌기와 같은 회색 점선, 꼬리표 글에 칸 번호와 상위 이름, "6.1.2가 된다"는 꼬리표에만.

- **문단 번호 — 번호는 늘 번호 칸에(v1.1.39, `feat/number-pill`, MD 1 §10 브랜치 3, F5 + F11의 번호 부분)** — 번호를 단위에 둔다(Alembic `0028` — `0027` 목차 표시 뒤로 옮김: `units.number_read`·`number_source`·`number_len`·`number_set`, `unit_edits.number_changes`). 읽은 값·출처·범위 길이는 단위 범위와 블록 신호(`signals.numbers`)에서 나오는 값이고 사람이 고치는 것은 `number_set` 하나다 — 글자는 그대로라 커버리지가 안 바뀐다. 자동 번호와 제목 줄(절을 여는 줄)의 타자 번호는 처음부터 번호 칸으로 가고, 본문 줄의 타자 번호만 `↤`를 눌러야 번호가 된다(사용자 결정 2026-11-18 — 전에 화면이 가리던 절 첫 줄 번호가 그대로 번호 칸에 남게). 새 편집 `set_number`는 단위를 은퇴시키지 않아 배정이 그대로이고, `follow`면 같은 목록의 뒤 번호와 그 번호가 여는 절 이름(`section_label`)까지 한 편집으로 옮긴다(되돌리기 한 번).
  - 번호를 뺀 "내용"을 쓰는 곳: New 초안(프런트)·글 없이 저장한 새 문장·결과물 A 원문 칸·엮은 문서의 줄. 문장 검사는 번호를 뺀 내용과도 견줘, 번호 칸으로 간 번호가 새 문장에 없다고 숫자 불일치를 내지 않는다. 결과물 A 위치는 사람이 고친 줄만 바뀐다 — 제목 줄은 고친 번호가 절이고(`§6.1.1 (읽은 값 6.2)`), 본문 줄은 속한 절 뒤에 줄 번호를 잇는다(`§2 · 2.1 (읽은 값 2.2)`, 사용자 결정). AI 입력 글은 그대로다(§11-8).
  - 정한 것(명세에 없던 것): ① 따라 고치기의 같은 목록 후보는 같은 언어 · 같은 표(표 밖이면 표 밖) — 한/영 번갈아 문서에서 한 언어의 고침이 다른 언어 줄을 밀지 않게. ② 숫자와 대문자 한 글자 마디만 센다(가나다·로마 숫자는 그 줄만). ③ 같은 수준에서 고친 줄의 아래 줄(6.2.1)은 앞머리가 따라가고, 수준이 바뀐 줄의 아래 줄은 두고 간다. ④ 번호뿐인 단위는 번호가 아니라 글이다(내용이 남을 때만 번호). ⑤ 번호 범위가 있는 문서의 번호 칸은 줄마다 제 번호를 보인다(전의 "절 첫 줄에 절 번호"는 옛 추출에만 남는다).
  - 하지 않은 것: 번호 꼴 칸("A", "7")을 같은 행 첫 줄의 번호로 붙이는 일은 쪼개기 규칙(레이아웃 표)과 합치기 편집에만 넣었다 — 표는 올릴 때 모두 데이터 표라 실제로는 표를 푼 뒤 사람이 두 줄을 합쳐야 번호가 된다(표 벗기기 브랜치 4 · 띠 표 제목 줄 브랜치 5가 저절로 잇는다). 표 칸 안 줄에는 번호 칸이 없다. 결과물 요약의 "번호를 고친 줄"(F11 요약)은 나머지 두 줄과 함께 넣도록 남겼다. AI 제안 글의 번호는 그대로 남는다.
  - 검증: backend `test_sop_numbers.py` 22건(dev v1.1.37을 합친 뒤 전체 다시 — 목차 줄은 번호 칸이 없고 `set_number`를 받지 않는다)(P-NUM1 꼴 합성 문서 — 고침·따라 고침·절 이동·써 넣기·타자 번호·번호 없음·되돌리기·자르기/합치기·결과물 A) · 프런트 vitest(`number-model` 13건, `classify-model` 3건) · lint · tsc. 스모크 두 단계(`assign: number cell …`)는 쓰기만 하고 돌리지 않았다 — 화면은 브라우저로 확인하지 못했다. PostgreSQL에서는 `0026`을 돌려 보지 못했다.
  - 사용자 결정(2026-11-18): 절을 여는 제목 줄의 타자 번호는 처음부터 번호 칸으로(본문 줄은 "↤ 번호로"), 결과물 A 위치는 본문 줄이면 속한 절 뒤에 고친 줄 번호(`§2 · 2.1 (읽은 값 2.2)`). Alembic은 목차(0027) 뒤로 `0028`. 메인 세션 확인(dev v1.1.38을 합친 뒤): backend 3,002 · vitest 1,473 · lint · tsc, 전체 스모크 1,596 통과(실패는 흔들리는 단계 — 끌어 고른 글 단위 만들기의 404는 따로 두 번 통과). Old 용지에서 제목 번호가 번호 칸에 서는 것을 화면으로 봤다. 번호 꼴 칸("A" · "7")이 같은 행 첫 줄의 번호가 되는 것은 표를 풀어야 닿아 브랜치 4 · 5가 잇는다. PostgreSQL에서 `0028`은 돌려 보지 못했다.

- **New 칸 템플릿 보기 · 미러링(v1.1.38, `feat/new-template-view`, MD 1 §10 브랜치 11 — F9 보기 + F8c)** — 아직 안 쓴 New 문서의 머리에 **Basic | Template** 전환(`sopa.assign.newTemplate`, 처음 기본). 결과물 C 꼴 문서를 회사 템플릿 모양으로 그리는 부품 하나(`components/template/template-view.tsx` + 순수 모델 `lib/template-model.ts`) — 머리글 · 빈 표지 표(Document No.만) · 앱 목차 · SOP 영어 → 한글 / WI 한글 → 영어 절반, 2장 빈 Site 표 + In Scope, 3·4장 표 머리, 5장 범주 표, 6장 번호, 7.2 WI 목록, 8장 Attachment 1, 벗어남 · Empty 표시. 짝은 같은 묶음 키(`meaning_key`)로 두 절반에 비추고(생략 줄만 상대의 번호 · 기호를 빌림), 반대 언어가 없는 줄은 "번역 없음" 자리(누르면 그 Old 줄을 고르고 번역 만들기 · 직접 쓰기 단추로). WI는 단계 = Chapter 표, 줄 = 세부 단계 행(지금 번호), Why는 아래 기울임, 그림은 그림 칸. 보기 + 고르기만(끌기는 브랜치 12, 클릭 배치는 e) — 쓰는 쪽이 `onPickLine` · `onMissing` · `renderBlock` · `spotProps`로 켠다.
  - 서버: 엮은 문서 항목(`ComposedItem`)에 결과물 C 항목과 같은 `number_style` · `indent_level` · `meaning_key`를 더했다(Alembic 없음, 계산은 `_build_c_context` 하나를 같이 쓴다).
  - 확인: pytest 손댄 셋 146 · backend 전체 2,964 · ruff, vitest 1,447 · lint · tsc. 스모크 `assign: New template view …` 셋은 써 두고 돌리지 않았다(공용 부품이라 메인 세션이 전체 스모크 · 감사).
  - 열린 물음: 1:2 짝의 번호(지금은 C 그대로 — 첫 한글 줄만 영어 번호를 빌리고 둘째는 번호 없음), 따로 저장해 둘 다 번호인 짝은 두 절반 번호가 다르다(6.1.1 | 6.1.2), 표 · 그림은 짝 없이 두 절반에 같이 그린다.
  - 사용자 결정(2026-11-18): 1:2 짝과 짝 없이 따로 놓은 두 줄 모두 템플릿 보기는 결과물 C 번호를 그대로 그린다(설계 §3 — C와 다른 내용을 보이지 않는다). 메인 세션 확인: 전체 스모크 1,556 통과(실패 3은 전부터 흔들리는 단계), 대비 감사 통과. 겹침 감사(1280)와 레이아웃 N1(1120, dev에도 있던 실패)에서 New 칸 머리가 넘쳐 고쳤다 — 좁은 머리에서는 보기 전환이 아이콘 둘(툴팁)이 되고 확대의 % 글을 접고, 400px 아래에서는 "not written" 꼬리표를 접는다. 남은 레이아웃 R2(결정 칸의 1,200자 사유)는 dev에도 있는 것. SOP · WI 템플릿 보기를 화면으로 봤다.

- **목차 블록(v1.1.37, `feat/toc-block`, MD 1 F6 · §10 브랜치 7)** — 목차 줄은 결정 행이 아니라 단위의 잡음 표시 `units.noise_kind = "toc"`(Alembic `0027`, 되돌리기 기록 `unit_edits.noise_changes`)로 다룬다(§11-2 · §11-12). 단위를 만들 때 블록 목차 신호로 붙이고(`noise.py`), 목차 줄은 점 끌기에서 쪼개지 않아 한 줄이 한 단위다. 표시 단위는 진행 숫자 · 검토 조건 · 배정 줄 · AI 범위 · 코드 짝 · 입구 2 새 문장에서 빠지고, 결과물 A에 줄마다 "삭제 · 목차"(Status `deleted`, 확정한 사람 없음), 요약 `toc_deleted`, B는 삭제 노드, Excel 미리보기 `toc: true`. 목차 아님 = 편집 `clear_noise`(줄 하나 · 블록 전체, 되돌리기가 다시 붙이고 그사이 판단했으면 409). 데모 시드에 7번 목차 묶음.
  - 정한 것(확실할 때만, 원칙 1): Word가 목차라고 적은 줄(스타일 · 필드 · 구성 요소)이 든 덩어리는 바로 붙은 점 끌기 줄까지 통째로, 점 끌기만인 덩어리는 쪽 번호로 끝나는 줄이 3개 이상일 때만. 목차 줄을 자르거나 합친 새 단위는 표시가 없다(보통 줄). 요약 `old_rows`는 목차 줄을 더해 A와 맞추고 확정률은 판단 줄로 잰다.
  - 화면: Assign Old 용지에서 연달아 오는 목차 줄은 흐린 블록 한 카드(`Paper` `strips.toc`, `lib/toc-block-model.ts`, 덩어리 나누기 그대로) — 접힘이 기본, 머리를 누르면 펼침(`Collapse`), 펼치면 줄을 골라 그 줄 끝 **Not contents**, 머리의 **None of these are contents**(작성자 · Old 문서를 다듬을 때만), 되돌리기는 Assign <kbd>Ctrl+Z</kbd>. 목차 줄은 `buildRows` 줄이 아니라 남은 수 · Next에서 빠진다. Outputs 요약 `Contents · auto-deleted`(있을 때만), A의 목차 줄 상태는 칩 대신 Deleted 글.
  - 결정 칸(F12 G2 · G3 · G4): 블록 머리나 줄을 누르면, 또는 All에서 ↑↓ · J/K가 블록 자리에 오면 화면의 목차 고름(줄 `row`가 아니라 남은 수 · 필터 수에 들지 않는다)이 되어 오른쪽 칸이 목차 칸을 그린다 — 머리 "목차 · n줄"/"목차 · n행"(상태 칩 없음), 1에 줄 수 · 언어별 수와 펼치기 · 모두 목차 아님 / 그 줄과 목차 아님 (이 줄만), 2에 까닭 글, 3에 "따로 할 일 없음"과 꺼진 Confirm. 펼침 · 고름은 화면이 쥐고 용지는 그리기만, 목차 아님 뒤에는 돌아온 줄이 보통 줄로 골라진다.
  - 확인: pytest `test_sop_toc` 15 등 · ruff, vitest 1,416 · lint · tsc. 스모크 `assign: TOC block …` 둘과 `outputs: export preview folds TOC rows …`는 써 두고 돌리지 않았다(메인 세션이 시드 7번 묶음으로).
  - 메인 세션 확인(dev v1.1.36을 합친 뒤): vitest 1,442 · lint · tsc, `assign:` · `outputs` 스모크 665 통과(실패 1은 스모크가 결과물 A 탭을 누르지 않은 것 — 고침). 목차 블록 펼침 · 한/영 점선 · 결정 칸 G2를 화면으로 봤다. 결정 칸의 목차 칸(F12 G2 · G3 · G4)은 명세에 있어 두 번째 커밋으로 더했다. 판정 기준(점 끌기만 있는 덩어리는 쪽 번호 줄 3개 이상)은 실제 문서로 다시 정한다. PostgreSQL에서 `0027`은 돌려 보지 못했다.

- **Space 미리보기(v1.1.36, `feat/assign-space-preview`, MD 2 S2 · 1.2.0 피드백 7번, 새로 만듦)** — Assign에서 글 칸·단추 밖의 Space를 누르고 있으면 작업 화면 바닥에서 시트(높이 70%)가 올라와 지금 Old 문서의 Excel A를 `SheetView`로 보인다(고른 줄 · 같은 Group ID 칠함, 확정 전 고른 곳 점선 덮어 그리기). 짧게 탁(250ms 미만, 끌지 않음)이면 열어 두고 Space 탁 · Esc로 닫고, 끌었으면 떼는 순간 닫는다(상태 기계 `lib/space-preview-model.ts`). role=dialog를 쓰지 않아 열어 둔 동안에도 ↵ 등 단축키가 돈다. 새 API `GET /export/preview/a?doc_id&around_unit_id` — 그 문서의 묶음만, 긴 문서는 고른 단위를 가운데로 500줄 창 + `Sheet.offset`(사용자 결정 §9-2). 머리 Download는 묶음 전체 파일(§9-3), 닫혀 있을 때 안내는 세 번 열 때까지만(`sopa.assign.spacePreviewOpens`, §9-4). 연 동안만 불러오고 저장(unitsKey)이 바뀌면 다시 부른다.
  - 확인: pytest `test_sop_excel` 33 · backend 2,903 · vitest 1,420 · lint · tsc. 스모크 `assign: Space preview …` 둘은 써 두고 돌리지 않았다.
  - 메인 세션 확인(dev v1.1.35를 합친 뒤): vitest 1,432 · lint · tsc, `assign:` 스모크 569 통과(실패 셋은 흔들리는 단계 — 끌어 놓기 React 그리기 수 단계는 dev에서도 거듭 돌리면 실패, Pair view 단계는 따로 두 번 통과). 미리보기를 1440 · 1120에서 직접 봤고, 왼쪽 아래 안내가 Old 칸 맨 아래 카드 글을 덮어 작업 화면 바닥에 제 줄(36px)을 비워 거기 놓게 고쳤다. 명세와 다르게 한 것: Destination 값은 받는 파일과 같은 "WI"(명세 "New WI"), 비구성원은 다른 미리보기 API와 같은 404.

- **글머리 기호 들여쓰기 · N:1 출처 꼬리표(v1.1.35, `feat/order-bullet-indent`, MD 2 S5 ①②④⑤)** — 글머리 기호 줄이 번호 줄과 따로 앞 글머리 기호 줄 + 1까지(3단계 • ○ ▪) 들여진다: `canIndent`에 갈래를 더해 Tab · 단추 · ⋯ · 끌기가 같이 쓰고, 서버는 `get_bullet_depths`로 같은 규칙을 눌러 읽는다(저장 범위 0–9는 그대로 — Alembic 없음). Order · 결과물 C는 번호 자리에 단계 기호, Excel C는 No. 칸 기호 + Item 칸 들여쓰기(`SheetCell.indent`). `CItem.source_count`를 더해 옛 두 줄 이상에서 온 줄에 올리거나 고르면 `source_note`를 그대로 어두운 꼬리표로 보인다. ③ 템플릿 보기는 브랜치 f, ④⑤는 코드 변경 없음.
  - 확인: pytest · vitest · lint · tsc는 돌렸다. 스모크 `order:` 셋(5장 글머리 기호 Tab → ○ · 6장 번호 줄 규칙 그대로 · N:1 꼬리표)은 써만 두고 돌리지 않았다.
  - 메인 세션 확인(dev v1.1.34를 합친 뒤): `order:` · `outputs` 스모크 299 통과 — 실패 둘은 스모크 탓이라 고쳤다(글머리 기호 줄도 들일 수 있게 되어 번호 들임 단계가 번호 없는 줄을 골랐다, 데모 시드의 6장 절차에는 번호 줄이 둘 이상인 곳이 없다 — 번호 줄이 든 칸이면 어디든 본다). 5장 범주 글머리 기호 줄을 Tab으로 들이면 ○로 바뀌는 것을 화면으로 봤다.

- **Word 파싱 2a와 구조 신호(v1.1.34, `feat/parse-2a` → `feat/parse-2a-signals`, MD 1 §10 브랜치 1)** — 설계 작업 2a의 P-NUM1/2(물려받은 목록 수준, 숨긴 윗수준 뒤 번호) · P-SPLIT(줄 머리 라벨·`e.g.`·`No. (`) · P-META(표지 표의 라벨 아래 칸) · P-LAYOUT(표 밖 문단이 20개 미만이면 표의 행도 센다, 절반 책갈피·`[Kor]`/`[Eng]` 스타일 한 쌍이 있으면 분리) · P-AUX(줄 머리 글머리 기호) · P-DRM(`drm_protected`, 문구는 기존 꼴 `docReason.*`) · P-MERGEWARN(표 머리 행·전체 폭 한 칸 행은 경고에서 뺀다). 추출기 버전 3 → 4(번호가 달라진다), 모델 변경 없음.
  - 구조 신호: 뒤 브랜치(번호 칸 · 표 벗기기 · 띠 표 제목 줄 · 목차 블록)가 읽을 값을 추출 때 남긴다. `source_blocks.signals`(번호 라벨 범위와 출처 auto · typed · cell, 칸 안 문단 시작, 목차 까닭 style · field · sdt · leader)와 `source_tables.signals`(열 폭, 첫 행 칸 안의 표, 띠 표 번호 · 수준, 안쪽 표 자리)를 JSON 열로 둔다(Alembic `0025`, 옛 추출은 NULL — 채우지 않는다). 추출기 4 → 5. 띠 표(1행 3칸: 번호 | 빈 칸 | 제목)는 번호로 절 경로(`section_label`)를 연다. 측정 스크립트 `scripts.measure_extraction`(숫자만 출력).
  - 하지 않은 것: P-LAYOUT의 나머지 신호(절반 사이 구역 나눔, 목차 표의 `국문`·`English` 행, 장 순서 다시 시작 + 한글 비율)와 `Record No.` 저장(읽기만 한다 — 담을 열을 정하지 않았다). 임계값(20개)은 합성 자료로만 봤다.
  - 정한 것: 신호는 사실만 남기고 판정(어느 까닭이면 목차인지, 번호 꼴 칸이 어느 줄의 번호가 되는지)은 읽는 브랜치가 한다. 띠 표 칸에 `heading_level`은 붙이지 않았다(문서 보기 응답에 실려 화면이 달라질 수 있다 — 수준은 표 신호의 `level`). 띠 표를 추출 때부터 제목 줄로 만드는 것(§11-1)은 단위 꼴이 바뀌는 일이라 브랜치 5로 남겼다. 띠 표는 가운데 칸이 비어야 한다(명세의 "확실한 꼴"보다 한 조건 더). 타자 번호는 점이 있어야 잡는다("7 절차"는 안 잡는다).
  - 측정 스크립트에서 아직 null인 키: `icon_marks` · `icon_figures` · `noise_marked_units` · `en_units_in_ko_half` · `numbering_mismatch`(그 표시를 만드는 브랜치가 채운다). 옆에서 본 것: 타자로 친 점 끌기 줄은 쪼개기가 점 뒤에서 둘로 나눈다("관련 서식 ........" / "별첨") — 목차 블록(브랜치 7)에서 한 줄로 다뤄야 한다.
  - 사용자 결정(2026-11-18): 번호 꼴 칸은 MD 1 F3의 `A-1-2`까지(측정 스크립트도 맞춤), `Record No.`는 쓸 곳이 생길 때까지 버린다, P-LAYOUT의 남은 신호 셋은 실제 문서를 측정 스크립트로 재 본 뒤에.
  - 메인 세션 확인(dev v1.1.31을 합친 뒤): backend 2,955 · ruff, 전체 스모크 1,468 통과(실패 5는 전부터 흔들리는 단계) · 기본 스모크(전부터 있던 2건만 실패), 대비 감사 통과, 겹침 · 레이아웃 감사의 실패(Assign New 칸 머리 · R2 · N1)는 dev에도 있던 것(New 칸 머리는 v1.1.33에서 고침). PostgreSQL에서는 `0025`를 돌려 보지 못했다.

- **New 쪽 AI 제안 필터(v1.1.33, `feat/assign-new-ai-filter`, MD 2 S4)** — New 칸 머리 칩 "고른 줄의 AI 제안만"(`sopa.assign.newAiOnly`, 처음 꺼짐)을 켜고 Old 줄을 고르면 그 줄의 제안·간 곳만 강조, 다른 줄 제안은 칸마다 띠로 접고 확정 줄은 흐리게, 다른 New 문서에 있으면 알약으로 열기·돌아가기. 규칙은 `lib/new-ai-filter-model.ts`, 프런트만(API·저장 무관). 스모크 단계는 써 두었으나 아직 돌리지 않았다.
  - 메인 세션 확인(dev v1.1.31을 합친 뒤): vitest 1,370 · lint · tsc. 가짜 AI(나누기 모드)를 붙인 새 시드에서 `assign:` 스모크 580 통과(KO/EN 짝 추천 1건은 전부터 흔들림), AI 필터 단계 18 통과. New 칸 머리가 1280 반반에서 결정 칸 위로 넘치던 것(dev에도 있던 겹침 감사 실패, 칩이 하나 늘어 더 심해짐)을 고쳤다 — 출처 없는 New 칩과 "New · not written" 꼬리표가 말줄임으로 줄고(아이콘 · 수는 남음, 잘린 글은 툴팁), 겹침 감사 1280 · 1920 통과.

- **시트 보기 부품 + Export 미리보기 창(v1.1.32, `feat/sheet-view`, MD 2 S1 · MD 1 §10 브랜치 b)** — `SheetView`를 폭에 맞춘 한 장(열 비율 `fit_widths`, 칸 11px, 머리는 띄어쓰기에서만 감음)으로 바꾸고 스크롤바 대신 끌기 · 휠 · 글쇠로 옮긴다(`lib/sheet-pan.ts`, 셈은 `lib/sheet-view-model.ts`). 띠 · Status 칩 · To-be 칠 · 위치 막대 · 고른 줄/같은 무리 · 확정 전 덮어 그리기 · 목차 줄 접기는 미리보기 모델 값만 그린다(파일 모양은 그대로). Export 미리보기는 거의 전체 화면 창(`Modal` `sheet` + `subtitle`). 고른 줄 · 확정 전 값은 Assign Space 미리보기(브랜치 c)가 주고, 목차 표시는 MD 1 브랜치 7에서 생겨 이번에는 vitest로만 본다.
  - 확인: pytest `test_sop_excel` 29 · vitest(시트 셋 + 설명서 · i18n) · lint · tsc. 스모크 `outputs: export preview …`는 써 두고 돌리지 않았다.
  - 메인 세션 확인(dev v1.1.31을 합친 뒤): backend 2,900 · vitest 1,391, 전체 스모크 1,454 통과(실패 5는 전부터 흔들리는 단계), 대비 감사 통과, 레이아웃 감사 P1을 새 구조에 맞춰 1120 · 1920 통과(R2 · N1과 겹침 감사의 Assign New 칸 머리 2건은 dev에도 있는 것), Outputs 스모크 51 통과. 시트 띠 라벨은 영어 그대로(사용자 결정 2026-11-18).

- **풀기 전환 부품(v1.1.31, `feat/unwrap-motion`, F10 바탕)** — `useUnwrapMotion`(`motion.tsx`) + `lib/unwrap-motion.ts`: 걷기 160 → 펼치기 520(시차 28, 최대 280) → 붙이기 200 ms, 토큰 `--dur-spread/attach`·`--stagger-*`, 움직임 줄이기는 토큰 0 + 바로 바꿈·번쩍, 긴 문서는 화면 안만. `useFlip`은 그대로. 쓰는 곳은 뒤 브랜치들.

- **표준 골격(v1.1.30, `feat/outline` 스텝 1–6, 계획 `2026-11-17-template-fit-1-outline-plan.md`)** — SOP 칸을 코드 상수 15개에서 "관리자가 고치는 표준 골격 + 문서마다 사본"으로 바꾸고(Alembic `0022`–`0024`), 표준을 회사 SOP 템플릿 1–9장으로 했다. 순서는 먼저 15칸을 그대로 사본으로 옮겨 읽는 쪽만 바꾸고(동작 그대로) 그다음 내용을 바꿨다 — 키의 점 위계는 남겨 접두사로 부모를 찾는 코드가 그대로 산다.
  - 스텝: 1 글머리 기호 표시(`bullet`, 세지 않음) · 2 DB 골격과 문서 사본(`outline.DocOutline`, To-Be 응답 `outline_items`) · 3 Admin **Outline** 탭(권한 `outline.manage`, 이미 만든 문서는 그대로) · 4 템플릿 1–9장(6장 · 부록만 번호, 7장 묶음 제목 · 7.2 자동 목록(자식 WI) · 7.1.x 선택 항목, 번호는 내보내는 항목끼리, 줄 번호는 절마다 따로, `shows_number` · `auto_items`, `slot_not_assignable`) · 5 Documents에서 6장 절차 · 9장 부록 · 5장 범주 선언과 To-Be Excel `SOP 절차` 시트 · 6 표준과 다름(사유 422 `deviation_reason_required`, 뺀 장은 번호를 세지 않고 되살리면 제자리) · 비어 있음(알림만, 검토 요청은 막지 않음).
  - 정한 것: 뺀 선언 · 표준 항목은 행을 남겨 키를 다시 쓰지 않는다(다시 쓰면 그 키를 든 되돌리기가 다른 항목에 옛 줄을 되살린다 — SOP → WI → SOP 종류 바꾸기도 같다). 파일이 붙은 SOP(입구 2)는 선언하지 않는다. 6장 · 9장 머리 자체에도 지금처럼 줄을 놓는다(사용자 결정 2026-11-18 — 9장만 막으면 규칙이 갈라진다). 부록 안 줄 번호는 2.1 · 2.2(사용자 확인 2026-11-18). 하위가 모두 N/A이거나 채워진 묶음 제목, 자동 목록이 자식 WI로 찬 장은 비어 있지 않다.
  - 확인: backend 2,897 · vitest 1,332 · lint · tsc. 스텝마다 고친 화면의 스모크(`new documents:` · `order:` · `outputs` · `assign:`, 마지막 1,054 통과 — 흔들리는 단계와 같은 DB를 거듭 쓴 단계만 실패)와 스텝 diff 검토를 했고, Documents 칸 표를 1440 · 1120에서 직접 봤다(한 단으로 쌓인 두 덩어리의 열 맞춤을 고침). PostgreSQL에서는 `0023` · `0024`를 돌려 보지 못했다.
  - 남은 것: 글머리 기호 줄 들여쓰기(MD 2 S5 브랜치 d), SOP 글머리 기호 줄을 WI로 옮길 때의 표시(설계 작업 4), 데모 SOP에 기본 `Procedure 1`과 시드 `Procedure`가 함께 있음, AI 후보 라벨에 옛 괄호 설명이 빠짐, Assign 나무는 스모크로만 확인.

## 2026-11-17

- **Assign 긴 문서 끊김 스텝 3 — 카드 덩어리(v1.1.29, `feat/assign-long-doc-3-chunks`)** — 줄 메모(받은 값이 같으면 건너뛰기)는 React Compiler가 꺼져 페이지가 넘기는 값이 매번 새로 생겨 걸리지 않으므로, 카드 40장씩 덩어리로 묶어 화면 가까운 덩어리만 다시 그리고 먼 덩어리는 얼렸다(DOM은 남겨 Ctrl+F·줄 데려오기는 그대로). `content-visibility`도 줄·틈(약 2,650개) 대신 덩어리(34개)에 걸었다 — 교차 계산·배치가 요소 수에 비례했다. 처음엔 덩어리와 줄 두 겹으로 걸었다가, 위로 굴릴 때 스크롤 고정이 가끔 놓쳐 화면이 1,220px 튀는 것을 재서 덩어리 안 줄은 건너뛰지 않게 바꿨다(한 겹이면 튐 0). 튐을 처음엔 `scrollTop` 차이로 재 고정이 잘 된 것을 튐으로 셌다 — 보던 줄이 굴린 양만큼 움직였나로 잰다. 결과(1,323문단, 운영 빌드, CPU 4배): 호버 69→17ms, 스크롤 60~120→16.8ms, 누르기 480~700→72ms로 51문단 문서와 같아졌고, 줄 2,645개의 자리가 덩어리 없는 배치와 같다. 진짜 가상화(스텝 4)는 사용자가 실제 문서로 본 뒤 정한다.

- **Assign 긴 문서 끊김 스텝 2 — 연결선 다시 재기(v1.1.28, `feat/assign-long-doc-2-lines`)** — 호버 한 번의 JS 대부분이 `LinkLines`였다. 출처 칩마다 `findOldStrip`이 문서 전체를 뒤졌고, 맞은편 강조는 그릴 때마다 표시를 문서 전체에서 찾았다. 그래서 Old 조각은 재기 한 번에 한 번만 훑어 id로 두고(`buildOldStripIndex`, `findOldStrip`과 같은 답), New 줄은 New 칸 안에서만 찾고, 강조는 지난번에 단 요소만 거둔다. 방향 표시는 위치를 다 읽은 뒤에 쓰고, 받은 값은 그대로이고 올린 조각만 바뀐 그리기에서는 다시 재지 않는다. 그 사이 확인한 것: React Compiler가 꺼져 있어 Assign 페이지가 `Paper`에 넘기는 콜백·집합 22개가 그릴 때마다 새로 생기고, 누르기 한 번에 `Paper`가 세 번 그려진다 — 스텝 3의 처방을 줄 메모에서 덩어리 얼리기로 바꾼 까닭.

- **Assign 긴 문서 끊김 스텝 1 — 문단 사이 틈(v1.1.27, `feat/assign-long-doc-1-gaps`, 설계 `2026-11-17-assign-long-doc-design.md`)** — 1.2.0 피드백 8번. 사용자가 실제 회사 문서로 스크롤·호버·고르기마다 프레임이 떨어진다고 했다. 처음 처방은 "화면 밖 문단 가상화"였는데 재 보니 문단 줄은 이미 `content-visibility`였고, 문단 사이 틈 1,322개(합치기 단추 + 아이콘)만 빠져 있었다. 틈에만 주입하니 가상화(220줄만 DOM에) 효과의 대부분이 나와(호버 20 대 17ms, 스크롤 40 대 25ms) 가상화는 마지막 조건부 스텝으로 미뤘다. 가상화는 Ctrl+F, 줄 데려오기, 방향 표시, 끌어서 놓기, 스모크가 모두 DOM에 줄이 있다고 가정해 비용이 크다. 숫자는 개발 빌드가 운영 빌드의 몇 배라 운영 빌드에 CPU 4배로 쟀고, 잴 도구를 `pw-perf-assign.mjs`로 남겼다. 남은 것: 연결선 다시 재기(스텝 2), 고르면 `Paper`가 모든 줄을 다시 그림(스텝 3, 누르기 0.3~0.5초).

- **Assign Old 문서 대시보드와 문단 Excel(v1.1.26, `feat/assign-dashboard`)** — 1.2.0 피드백 6번. 시안(위쪽 줄 맨 왼쪽 계기판)을 본 사용자가 자리를 Old 칸 문서 고르기 옆 단추로 바꿨다(문서를 누르면 뜨게 하면 문서 바꾸기와 겹친다). 올리면 150ms 뒤 뜨고 상자로 옮겨도 그대로, 누르면 고정(`DocDashboard`, 순수 모델 `doc-dashboard-model`). 받는 New 문서는 화면에 이미 있는 `written`(입구 2만)으로는 셀 수 없어 `GET /units` 줄에 `target_doc_ids`를 더했다(시안의 문서 칩 숫자는 이걸 하기 전 어림이었다). 문단 Excel은 새 `paragraph_excel.py` — 본문 활성 단위 한 줄씩 A열, Word 자동 번호는 추출이 글에 붙여 둔 그대로, 그림 `[Figure]`, 표는 내려받을 때 고른다(사용자: "표 포함할지 선택") — 넣으면 행 = 줄 · 칸 = 옆 열. 그림 · 표 단위는 범위(spans)가 비어 `pos_seq`로 블록을 찾는다. "Old 문서 모두"(문서마다 시트) 단추는 사용자가 자리를 더 고민하기로 해 임시로 대시보드 맨 아래에 두었다. Pair view 칸에는 단추가 없다.
- **Assign 추천 카드 ↔ New 칸(v1.1.25, `feat/assign-ai-focus`)** — 1.2.0 피드백 5번, 실제 화면 지금/시안 비교로 정했다. "AI 제안만 보기"는 **AI suggested** 거르기 접기가 이미 그 일이라 새 토글은 만들지 않고(사용자: "있는 거로 충분"), New 문서에 거는 **New without source** 칩만 New 칸 머리로 옮겼다(한 단 · Pair view에서는 New 칸이 없어 안 보인다). New 칸 문서는 `heldNewDoc`로 붙잡아 Old 줄을 바꿔도 그대로 두고(줄을 따라 추천 문서로 넘어가던 `autoNewDoc`과 줄 바꿀 때 New 스크롤을 뺐다), `pickDestination`이 고른 곳의 문서로 옮긴다. 카드 클릭은 `openMenu` 대신 그 자리로 보이기 · 번쩍임 + Confirm 포커스(카드에 포커스가 남으면 ↵가 카드를 다시 누른다). 카드 ↔ New 상자 호버는 다시 그리지 않으려 DOM 표시 `data-rec-hover`로 — `data-link-hover`는 Old↔New 선 호버가 이미 쓰던 이름이라 겹치면 서로 지웠다. 문서 바꿈 넘기기는 `.sheet`를 문서로 key 해 `data-slide` 애니메이션(LinkLines가 `animationend`에 다시 잰다). 스모크는 New 칸이 줄을 따라간다고 기대던 곳(쓴 문서 잇기 · 한/영 짝 다시 불러오기)을 손으로 문서를 열게 바꿨다 — 그러지 않으면 뒤 단계(끌어서 잇기)가 참조 줄을 끌어 저장되지 않았다.
- **회사 템플릿·실사례 맞춤 설계를 저장소에(`docs/superpowers/specs/2026-11-17-template-fit-design.md`, 미구현)** — 사용자가 브레인스토밍으로 확정한 설계(작업 1–7)를 그대로 넣었다. 원본 템플릿·실사례는 저장소 밖이라 작업 세션은 부록 A–F만 본다. 기준 코드가 v1.1.18이라 그 뒤 바뀐 것과 어긋나는 곳이 하나 있다 — v1.1.23의 "하위 칸이 있는 칸의 직접 줄은 번호 없음"(`has_sub_slots` · `hasSubSlots` · `listCounted`)은 작업 1에서 골격 항목 종류(묶음 제목 · 이름 붙인 하위 절 · 범주 표)로 바뀌어야 하고, 옛 6 칸에 직접 놓인 줄의 새 자리는 설계의 마이그레이션 표에 없어 작업 1 계획에서 정한다.
  - 나란히 할 때 겹치는 곳: Alembic 리비전 번호(작업 1 · 2a · 3 · 4 · 5 · 7이 모두 리비전을 만든다 — 번호는 `dev`에 합칠 때 매기고 나중에 합치는 쪽이 `down_revision`을 고친다), `outputs.py` · `section-number.ts`(작업 1 → 4 → 7은 차례로), `docx_reader.py`와 추출기 버전(작업 2 · 3은 한 줄로), `assign/page.tsx` · `new-pane.tsx`(작업 1 · 2c · 3 · 7과 1.2.0 피드백 5 · 8번).

- **참조 지도의 줄을 Assign에서 그 줄을 고른 채 열기(v1.1.24, `feat/map-line-open`, 계획 `2026-11-17-reference-map-lines-plan.md` Task 2의 남은 것 · Task 3)** — 옆 칸의 문장 줄 끝에 **Open in Assign**(응답에 실린 줄에만, 호버 · 포커스에 보이는 아이콘 링크, 줄마다 주소가 달라 `prefetch` 끔)과 줄 주소 `?doc=&unit=`(`stages.getAssignLineHref`). Assign은 주소 값 둘을 읽는 것만 더했다(`openLineParam`, 풀이는 순수 모델 `assign-line-param`) — 줄을 고르고 그 조각으로 가며 보기는 바꾸지 않는다. 사라진 줄이면 문서만 열고 알림, 이 Bundle의 읽힌 Old 문서가 아니면 주소만 뗀다. `edit`이 같이 오면 `edit`이 이긴다.
  - 계획과 다른 곳: 이펙트는 용지가 그려진 뒤(`ready`)에 돌고(그 전에는 갈 조각이 없다), 이펙트에서 바꾼 상태는 다음 작업에서 그려져 스크롤을 한 프레임 미룬다. 스모크: 새 단계 둘 포함 `map:` 235 · `assign:` 562 통과. 흔들리던 `map: keyboard only`는 스모크의 경합이었다("+0"에 맞는 문서가 없어 늦춘 찾기가 먼저 걸리면 지도가 "맞는 것 없음"이 되고 배율 글자가 사라진다) — 찾기를 비운 뒤 배율을 읽게 고쳤다.

- **하위 칸이 있는 칸에 직접 놓인 줄은 번호 없이(v1.1.23, `fix/parent-slot-line-numbers`)** — 5 칸에 직접 놓인 첫 줄이 5.1이 되어 하위 칸 제목 "5.1 Safety"와 번호가 겹쳤다. 사용자 결정: 그런 줄(5 · 6 · 7 칸)은 번호가 없고 세지 않는다 — 저장된 번호 표시는 그대로라 하위 칸으로 옮기면 다시 센다(리비전 · API 변경 없음). 규칙은 `outputs.has_sub_slots` 한 곳(`number_targets`만 읽는다), 프런트 사본 `slot-status-model.hasSubSlots`(미리 세기 `numberDoc`, 세는 줄 `listCounted`, 표시 단추 `readStyleChoices`). Order는 그 줄에 **Numbered** 를 숨기고 깊이 0으로 그린다. 그 칸 안에서는 들여쓰기도 꺼진다(세는 줄이 없어 깊이를 잴 기준이 없다).
- **끌어다 놓으면 바로 확정(v1.1.22, `feat/pair-drop-confirm`)** — 1.2.0 피드백 4번("비교에서 드래그 앤 드롭" = Old|New 나란히 보기의 끌어서 잇기 · 보내기로 보았다. Pair view 짝 끌기는 이미 바로 저장). 검토 흐름 판단: 끌기는 사람이 고르는 행동이라 "AI는 제안만, 사람이 확정" 원칙과 맞고, 잘못 놓기는 되돌리기로 거둔다. 막는 까닭(참조 번호 · 캡션)이 있으면 확정하지 않고 지금 메뉴로 까닭을 보이며, 사유가 필요한 저장은 `runSave`가 Remark 창을 연다. 구현: 메뉴를 띄우던 두 자리(jump 이펙트 · draftMenu 이펙트)가 `settleDrop`(useEffectEvent)으로 확정하거나 메뉴를 띄우고, 나무 줄 놓기는 `treeConfirm` 이펙트로 확정. 이미 이은 문장(`menu_only`)은 끊기 메뉴 그대로. 스모크 넷(잇기 · 보내기 · 나무 · WI step)을 "저장 요청 하나, 메뉴 없음"으로 바꾸고 놓은 뒤 되돌리기 검사를 더했다(확정은 다음 줄로 넘어가 "끈 줄이 골라짐" 검사는 뺐다). `assign:` 547 통과(남은 1개는 기존 흔들림 "추천 후보").
- **Assign 위쪽 줄 줄이기(v1.1.21, `feat/assign-toolbar`)** — 1.2.0 피드백 3번. 오른쪽 묶음에 단추가 최대 12개까지 붙어 넘쳤다. 결과(사용자 선택 "목록 모달"): `PendingCount`(아이콘 + 수, 이름은 `::after` `attr(data-words)`로 펼쳐 innerText에 들지 않게 — 스모크의 수 읽기 유지, 읽어 주는 이름은 수가 든 옛 문구) + 목록 창(줄 → 그 줄, **Next** → 옛 "다음으로"), 누락 경고는 `PendingTrigger`만 같은 모양. `AssignMoreMenu`(⋯): 같은 글 일괄 확정 · AI 항목(`assign-ai-menu-<key>`) · 원문 글꼴(같은 메뉴 안 하위 보기, `SourceFontLists`) · 초기화 둘(위험색). 이로써 안 쓰게 된 `ResetMenu`·`SourceFontMenu`·`AiAskMenu` 부품과 좁은 줄 `isBarCompact` 관찰, i18n 다섯 개를 지웠다(`AiAskItem` 형은 남김). 스모크 · 레이아웃 감사 F1 · 설명서 그림 스크립트를 ⋯·Next로 고쳤다. 검증: `assign:` 566 통과(남은 1개 "추천 후보"는 따로 돌리면 통과 — 앞 단계 상태에 기대는 기존 흔들림).
- **올리기 창을 Old · New 묶음으로(v1.1.20, `feat/documents-upload-group`, Documents 화면 설계 §9, 계획 Task 4 · 5)** — 고른 파일이 한 줄씩 늘어서 어느 쪽에 무엇이 가는지 한눈에 안 보였고 **Choose files** 는 앞서 고른 것을 갈아 치웠다. 결과(프런트만, `UploadModal` props 그대로): 묶음 둘과 두 줄 줄, 쪽은 단추 · 줄 끌기 · 묶음에 파일 놓기, 고르기도 놓기도 더한다(이름 · 크기가 같으면 한 번, 규칙은 `upload-model`), 올리는 동안 줄이 제자리에서 **Waiting** → **Reading** → 결과. 결정: 파일 놓기는 `window`에서 창이 열린 내내 듣고 올리는 중에는 받지 않되 막는다(브라우저가 파일을 열면 올리던 것이 끊긴다), 줄은 자리가 아니라 id로 고친다, 올린 뒤의 묶음은 보낸 쪽 그대로. 검토 뒤 고침: 단추로 쪽을 바꾸면 줄이 다시 그려져 자판 포커스가 사라지던 것을 옮겨 간 줄의 같은 단추로 돌려놓는다.
  - 남은 것(프런트 다듬기 때): 좁은 창에서 단추가 내려가는 문턱 560px은 재지 않은 시작값, 극단 자료(255자 파일 이름 · 30개)와 감사, 결과 줄의 번호 · 버전 · 언어 배치 칸에 보이는 라벨이 없다(표 머리가 없어졌다), ko `upload.createNoCode`의 긴 대시(전부터 있던 것). 정식 업데이트 때 그림 스크립트의 `documents` · `upload` 장면을 새 화면에 맞춘다.
- **결정 칸 단추 정리(v1.1.19, `feat/decide-actions`)** — 1.2.0 피드백 2번. 변경 종류 드롭다운은 값이 눈에 안 들어왔고, 고쳐서 확정 · 지우기는 언제 쓰는지 몰랐다(지우기 = 배정을 없애 미배정으로, 삭제와 다름). 결과(사용자 선택): `ChangeKindToggle`(세 칸 radiogroup, 아이콘 Equal · CaseSensitive · PenLine, AI 칸 ✦ — 그 칸이 눌린 채면 AI 제안 그대로 null) + `ChangeKindChip`(나눔 · 합침 · 번역). 고쳐서 확정은 고른 곳 상자 줄 끝 연필(칸 · 단계일 때만, 첫 줄 testid `assign-edit` 유지), 지우기는 **Unassign**/배정 취소로 이름을 바꾸고 배정이 있을 때만 그린다. 머리 줄은 Hold · Unassign 둘(편집 권한 · 고른 줄이 없으면 줄째 없음). 안 쓰게 된 i18n `assign.clearShort` · `why.editPlace` · `why.nothingToClear`를 지웠다. 스모크: 연필 · As is 잠김 · Tone 고르기 · Unassign 숨김 넷을 더해 `assign:` 580 통과.
- **Remark 줄 다시 짜기(v1.1.18, `feat/remark-recent`)** — 1.2.0 피드백 1번. 결정 칸의 **Write remark** 단추가 자리를 먹고 최근 사유는 창 안에서만 고를 수 있었다. 결과: 공용 `RemarkLine`(remark-modal.tsx) — 글 두 줄, 연필은 글 오른쪽 위(자리를 늘 비워 글을 덮지 않음), 줄 끝 최근 Remark 단추+이전 목록 메뉴는 창 없이 바로 채운다. 최근 목록은 저장 뒤(`unitsKey`) 다시 불러 맨 앞이 방금 쓴 글이 된다. 단추 폭은 줄의 34%까지(1280 창 좁은 패널에서 글 자리 확보).
- **참조 지도 3걸음: 구성원에게만 보이는 문장(v1.1.17, `feat/map-lines`, 계획 `2026-11-17-reference-map-lines-plan.md` Task 1·2)** — 고른 문서의 줄 문장을 그 줄이 든 Bundle의 구성원에게만 보이려는 것(사용자 규칙 "문장은 그 묶음 구성원만 본다"). 서버: `GET /api/bundles/{id}/map/lines?node=&scope=`(`ref_map.build_node_lines`) — 줄은 지도와 같은 `collect_map_lines`를 그 마디로 좁혀 얻고(둘째 규칙 없음, 지도에 없는 마디는 따로 묻지 않고 빈 200), 글은 `bundle_members`를 SQL에서 조인한 `load_line_texts` 하나로만 싣는다. 결정(설계 "3걸음 문장에서 정한 것"): 계획의 `hidden_out`·`hidden_in`(한쪽의 수)을 선마다 한 항목 `withheld_*`(`{source, target, kind, state, lines}`)로 바꿨다 — 선마다 문장 줄 + 가려진 수 = 지도의 `lines`가 시험으로 박힌다. 남의 확인 안 된 줄은 가려진 줄로도 없다(1걸음 결정). 글 질의가 돌려주지 않은 줄은 가려진 줄로 센다. 시험은 계획의 새 파일 대신 `test_sop_map.py`에 더했다(도우미를 같이 쓴다). 화면: 옆 칸의 Cites · Cited by 줄마다 그 아래에 문장(표시 ID · 300자까지 그대로 — 읽기 전용이라 툴팁 · Tab 자리 · 호버 바탕 없음)과 가려진 줄 "N lines hidden · you are not a member of that Bundle"(`map-lines.tsx`, 순수 모델 `map-lines-model` — `attachLines`·`pickCurrentLines`로 늦게 온 앞 문서의 응답은 그리지 않는다). 문장 읽기가 403·404면 지도를 다시 읽어(접근을 잃은 길) 옆 칸째 비우고, 그 밖의 실패는 "Could not read the lines." + 다시 시도, **Read again** 은 지도와 문장을 함께. 줄 끝 **Open in Assign** 과 `map.assign.gone`은 다음 브랜치(Task 3 — 갈 곳이 생길 때). 알고 둔 한계: 줄 문장 읽기는 요약의 마디 · 선 상한을 걸지 않는다(잘린 지도에서 요약이 뺀 선의 줄은 옆 칸이 그리지 않는다). 검증: 접근 우선 브랜치 전체 검토 "Ready to merge" — 구성원이 아닌 사람이 닿는 숨은 줄의 글 · 존재 없음(검토자 탐침 둘: 구성원이 아닌 Bundle에 확인 전 줄을 심기 전후 응답이 바이트까지 같다). `test_sop_map.py` 87개(새 49개 — 고치기 전 32개 실패 확인, M에서 빠진 뒤의 시험은 처음부터 통과), ruff, dev(v1.1.15)를 합친 뒤 vitest 1182 · lint · tsc. dev(v1.1.16)까지 합친 결과에서 메인 세션이 vitest 1191 · `ONLY="map:"` 200개(새 단계 넷 포함, 첫 실행) · 백엔드 전체 2740개 · ruff 통과. 남은 것: 줄의 **Open in Assign**(다음 브랜치), 긴 문장 · 좁은 창 확인(프런트 다듬기 때), Postgres에서의 시간.

- **Old 목록 두 줄(v1.1.16, `feat/documents-old-list`, Documents 화면 설계 4걸음 §5)** — Old 목록만 아직 넓은 표(`DataList`, 줄 안의 입력 · 고르기 칸)여서 New 목록과 모양 · 고치는 길이 달랐다. 결과: New 목록의 줄 틀(`DocRow`)을 그대로 쓰는 두 줄 줄(`OldRow`) — 왼쪽 번호와 그 아래 버전, 가운데 제목(누르면 Assign 한 단 보기)과 딸린 정보 줄(언어 배치 · 파일 이름 · EQUIS), 오른쪽 예외만 알약인 상태와 호버 · 포커스 때의 **Preview** · **Download** · **Delete**(좁으면 ⋯). 고치기는 줄을 눌러(또는 Enter) 펼친 곳에서(번호 · 제목은 `CommitInput`, 빈 값도 저장 — 옛 `InlineText`와 같다). 줄 규칙은 순수 모델 `old-row-model`. 결정: 받지 못한 파일은 펼치지 않고 화살표 자리를 비우며(`DocRow expandable`) 올림 바탕도 없고, 번호 · 버전 없이(§5) 까닭이 줄 아래 — 파일 이름만은 §5와 달리 남긴다(무엇이 거절됐는지 알게), 빈 값은 **No number** · **No version**(호박색 알약) · **No title**, 정상 보조 검사(**Checked**)는 펼친 곳으로, 좁을 때 EQUIS 글자는 컨테이너 질의 대신 New와 같은 `data-fit` 4단계에서 숨고 그때도 단추에 이름과 툴팁이 남는다(`EquisStatus`는 늘 `aria-label`, 글자가 숨었을 때만 툴팁 — 글자가 보이는 화면은 그대로), `.docs-old`는 머리 + 목록 묶음에 남기고(끄는 동안 머리도 흐린다) `[data-parent-drag]` 흐림에서 Old 줄 · 그 펼친 곳을 빼 한 번만 흐린다, 읽기 전용에서 단추가 없는 줄도 단추 자리를 비워 상태가 같은 x(`DocRow reserveActions`). 브랜치 검토에서 고친 것: 긴 번호 · 버전이 식별 자리 밖으로 넘쳤다 — 툴팁 자리의 `shrink-0` 유틸리티가 컴포넌트 레이어 규칙을 이겨서, `ClampText shrinks`(Tooltip의 기존 옵션)로 바꿨다, 제목 링크의 포커스 테두리가 두 줄 상자에 잘렸다(상자에 그린다), 감사 `pw-layout-audit` C7b · C10a~d를 새 줄로 옮기고 C10e(열 폭 합)를 뺐으며 `pw-overlap-audit`의 줄 끝 단추 장면을 두 목록에 쓴다, 안 쓰게 된 `use-element-width.ts`를 지웠다. 식별 자리 164px · 단추 자리 80px는 시작값 그대로이고 극단 자료로 재지 않았다(프런트 다듬기 때). `DataList`는 다른 화면이 쓰므로 그대로다. 검증: 브랜치 전체 검토 한 번, 공용 부품(`EquisStatus`)을 고쳐 전체 스모크(1298 통과 — 실패 셋은 좁히는 스타일을 다시 읽기 전에 넣은 내 검사의 실수라 고쳤다)와 겹침 감사(기본 · 긴 이름 72회씩 통과), dev(v1.1.15)를 합친 뒤 vitest 1185와 `ONLY="documents:,new documents:,outputs:"` 313개 통과. 레이아웃 감사의 고친 항목은 극단 DB가 필요해 돌리지 않았다(프런트 다듬기 때). 남은 것: 그림 스크립트 `documents` 장면이 옛 표를 가리킨다(정식 업데이트 때).

- **표·그림 참조와 번호 다시 매기기 3단계(v1.1.15, `feat/tables-figures-refs`)** — 결과물에서 새 문서(SOP·WI)마다 결과물 순서대로 표·그림을 따로 1부터 다시 매기고, 캡션과 이어진 참조 문장의 같은 (종류, 원문 번호) 토큰만 바꾼다. 규칙 계산(AI 아님)이고 DB 확정 글·A의 옛 문서 칸은 원문 번호, 바뀐 번호는 C·Excel·A 새 문장 칸·New 칸에만("표 3 → 표 1"·"+ 표 2" 칩). 읽기는 순수 `renumber.py`(캡션 머리 정규식 한 벌을 `docx_reader`가 씀), 연결은 올릴 때(옛 문서만) 블록 좌표로 `caption_refs`(Alembic 0021, 옛 문서 최신 추출 백필 — 규칙을 파일에 얼림)에 잡아 나누기·합치기에 행을 옮기지 않고, Assign **Shape** 아래 **Table and figure references** 카드에서 다시 잇기·떼기(되돌리기 줄 밖). 판정: 같은 번호 캡션을 가진 묶음 수(캡션 단위 수가 아님 — 한/영 캡션 둘이 한 표)가 0이면 `caption_ref_unresolved`, 둘 이상이면 `caption_ref_ambiguous`(바꾸지 않음), 그 밖에 broken·order·text_changed — 검토 알림 다섯, 막지 않음, 참조 문장이 결과물에 없으면 경고 없음. 최종 심사가 잡은 것: 복합 번호 캡션("Table 3-1"·"표 3.2")을 "Table 1-1"로 바꾸던 것(복합 번호는 번호 없는 캡션으로 보고 손대지 않는다), 괄호 캡션("<표 3>")에 머리를 덧붙이던 것, 보기 카드와 결과물의 판정이 갈리던 것, 합친 문장에서 다른 출처의 같은 번호까지 바꾸던 것. 남은 것(실제 SOP 시험 목록): "표 1 에 따라"(숫자 뒤 띄어쓰기)가 캡션으로 잡힘, "<표 3-1>"은 머리가 덧붙음, 한국어 자리 참조 어휘가 좁음("아래의 표"), 써 넣은 한 언어 캡션은 한 언어 숫자·AI 번역 밖(출처 단위가 없어 별도 작업).
- **참조 지도: 들어오는 줄 읽기 좁히기(v1.1.14, `fix/map-incoming-scan`)** — 1걸음 접근 검토가 남긴 것. `_collect_incoming`이 남의 Bundle의 확인 안 된 줄을 번호가 맞으면 읽은 뒤 `collect_map_lines`에서 버렸다(남의 글이 질의 결과로 오고 시간 차가 생긴다). 결과: 구성원이 아닌 Bundle에서는 언어가 REF인 줄만 읽는다(표시한 참조 · `LIKE` 두 길에 같은 조건, 질의 수 그대로) — `_collect_candidate_lines`가 `member_of`를 받는다. `collect_map_lines`의 거르기는 그대로 둔다(겹 방어). 시험: 구성원이 아니면 그 줄이 후보에도 없고 구성원이면 있다(고치기 전 실패 확인). 시간(로컬 sqlite · 극단 시드 M1): `linked` 15ms · `all` 21ms, 고치기 전과 마디 · 선 수 같음. Postgres에서는 재지 않았다.

- **참조 지도 2걸음: 지도 그리기(v1.1.13, `feat/map-drawing`, 계획 Task 7·8)** — 1걸음의 List를 그림으로 읽게 한다. 기본 보기가 지도(**Map** · **List**): 줄기는 Bundle, 마디는 DOM 단추, 선은 SVG 한 장(줄기 위·마디 아래), 내 것은 강조 파랑 · 남의 것은 `--peer-*` · 아무도 없으면 점선. 올리기·포커스 강조는 DOM 속성(`data-hot`·`data-on`), 고르기만 React 상태 — 이웃 강조 `data-on`도 고름이 바뀔 때 한 함수가 단다(올리기와 같은 속성을 React와 손이 나눠 달면 서로 지운다). 접기·"문서 N개 더"(→ **All Bundles**, 그 줄기만 편 채)·찾기 Enter는 접힘과 무관한 지도 순서로 돌고 접힌 줄기를 편다. 순수 모델에 선의 자리(`getEdgeSides`)·줄 수(`countNodeLines`)·지도 순서(`listMapOrder`)·이웃(`listNeighbors`)과 시험을 더했다. 확대(50~150%, 단추 · 지도 위 Ctrl+휠 · **Fit all**, 기준점을 지키는 스크롤 `getZoomScroll`)·바탕 끌기(`use-map-pan` — 끌기 층의 문턱만 쓰고 pointerdown을 막지 않으며 끈 뒤 click을 삼킨다)·글쇠(움직이는 tabindex, 지도 안의 Tab 자리 하나 — 고르기 · 접기는 단추의 click 한 길). 브랜치 검토 뒤 고친 것: Tab 자리가 포커스를 따르지 않아 지도 안에서 옮긴 뒤 Shift+Tab이 첫 마디로 돌아왔다(마지막 포커스를 DOM에서 하나만 `tabIndex=0`으로 — `getTabStop`, 다시 그리지 않는다), Map 보기에도 **Nothing matches**, 지도 끝의 화살표가 칸을 스크롤했다, 마디에서 누르고 밖에서 떼거나 Esc로 거둔 끌기를 늦게 놓으면 고름이 풀렸다(누른 곳까지 바탕일 때만 — `map-pointer`), List에서 고른 문서가 Map으로 넘어올 때 접힌 줄기를 펴고 보이게, 빈 상태 위의 확대 단추를 감춤, 보기 묶음 이름 **View**, REF? 선 끝점 색, 찾기 Enter는 보고 있는 순서(List는 줄 순서 — 1걸음대로). 검증: 브랜치 전체 검토 한 번(그리거나 이름 붙인 것 가운데 응답이 허락하지 않는 것 없음), dev(v1.1.12)를 합친 뒤 vitest 1169와 메인 세션의 `ONLY="map:"` 161개 통과(찾기 흐림 검사는 전환이 끝나기를 기다려 재게 고쳤다). 남은 것: 극단 자료 · 폭 확인(프런트 다듬기 때), 감사 스크립트의 `/map` 항목, 응답 시간 재기.

- **WI를 SOP에 끌어 상위 SOP 바꾸기(v1.1.12, `feat/documents-parent-drag`, Documents 화면 설계 §7)** — 상위 SOP를 바꾸려면 줄을 펼쳐 **Parent SOP** 를 골라야 했다. 결과: WI 줄 상자 전체를 다른 SOP 줄에 끌어 놓으면 지금의 `PATCH …/tobe/docs/{id}`로 바로 저장되고(서버 변경 없음) 줄들이 새 자리로 미끄러져 번쩍인다. 알림에 번호를 적어 잇달아 옮겨도 알림마다 **Undo**(다른 화면에서도), Restore 알림에도 **Undo**(지우기 전 사유로 다시 N/A, 알림에 문서 번호). 판정은 순수 모델 `parent-drop-model` · `canUndoRestore`. 결정: Undo는 다시 읽은 목록에서 그 줄이 놓았던 그대로일 때만 쓴다(남이 바꾼 것을 덮지 않는다), Undo도 진행 중인 쓰기로 세어 그동안 끌기 · Restore가 시작되지 않고 놓은 Bundle을 알림이 들고 간다, 부모가 없던 WI는 Undo 없이, 저장 중 · 읽기 전용 · SOP가 하나뿐이면 끌 상자가 없다, 끄는 동안 표시는 DOM 속성뿐이고 지나가는 두 줄 글 · N/A 이름도 재지 않는다(`ClampText`에 끌기 중 가드), 거절 테두리가 걸린 WI 줄은 흐리지 않는다(Order와 같은 까닭), 스크롤 칸은 앱 틀 `main.frame-view`. 브랜치 리뷰에서 고친 것: 옮긴 줄로 스크롤할 때 미끄러지는 중(translateY)의 옛 자리를 재어 긴 목록에서 화면이 거꾸로 올라갔다 — 미끄러짐을 되돌린 제자리로 정한다(`lib/reveal-scroll.ts`). 검증: 브랜치 전체 검토 한 번, 고친 뒤 메인 세션의 `ONLY="documents:,new documents:"` 230개 통과(긴 목록 단계 포함), vitest 1157. 극단 자료 · 폭 확인은 프런트 다듬기 때. 정식 업데이트 전 Old 목록 브랜치가 `[data-parent-drag]` 흐림을 Old 줄에 맞게 좁힌다.

- **참조 지도 1걸음: 요약과 목록(v1.1.11, `feat/reference-map`)** — Bundle 사이의 참조·이동·후속 문서를 한 화면에서 보려는 것. 결과: 읽기 전용 요약 API `GET /api/bundles/{id}/map?scope=linked|all`(`app/sop/ref_map.py`, 질의 수는 Bundle 수와 무관, 새 권한·env·마이그레이션 없음), 레일 **Map** · 도구 줄 · List 표 · 옆 칸(`components/map/`, 순수 모델 `map-model`), 중립 색 `--peer-*`, 시드의 Bundle 사이 참조(데모 묶음 6개, 극단 M1~M8), 설명서 `#map`. 배치·글쇠 순수 모델(`map-layout`·`map-keys`)은 들어 있지만 그리는 화면은 다음 브랜치다(계획 Task 7~9). 접근 결정(설계 "1걸음에서 정한 것", 사용자 확인 필요): ① 남의 Bundle 제목은 싣지 않는다(코드만) — 지금 Bundle 목록이 구성원 것만 주므로 넓히지 않았다. ② 문서 번호 꼴이고 임시 번호가 아닌 값만 맞춘다(양쪽·모든 길·이 Bundle 안에서도) — 접근 검토가 자기 문서 번호를 아무 글로 바꿔 남의 숨은 글을 맞혀 보는 길을 찾았다. 대가: `QP 07`·`SOP-CF` 같은 번호는 선을 받지 않는다. ③ 확인 안 된 줄(REF?)은 구성원인 Bundle의 것만 쓴다 — 자기 New 번호를 바꿔 남의 문장 첫머리를 맞혀 보는 길을 막았다. 대가: 남의 Bundle의 언급은 그쪽이 확정하기 전에는 보이지 않는다. ④ 줄을 선으로 바꾸는 규칙은 `collect_map_lines` 한 곳이고, 구성원 확인 없이 불리면 제안 줄을 내지 않는다. 남은 것: 들어오는 줄을 찾는 `LIKE` 훑기가 남의 문장을 읽은 뒤 버린다(응답으로는 새지 않지만 시간 차와 비용 — 다음 브랜치에서 구성원이 아닌 Bundle은 REF 줄만 읽게 고치고 시간을 잰다). Old 문서 제목의 기본값이 파일 이름이라 파일 이름 대부분이 남에게 보인다(사용자 확인 필요). 검증: 공개 범위 검토 네 번(마지막은 최신 dev를 합친 결과 전체), 합친 뒤 pytest 2642·vitest 1138, 메인 세션의 전체 스모크와 `map:` 단계.

- **Documents New 목록 두 줄 · N/A 칸 상태 표(v1.1.10, `feat/documents-na-table`, Documents 화면 설계 1·2걸음)** — New 목록을 표 대신 두 줄 줄 상자(`DocRow` — 다음 계획의 Old 목록도 쓴다)로 바꿨다. 줄은 값을 글자로 읽고 고치기는 펼친 곳(**Document** | **Sections** · **Steps**)에서 하며, 줄 끝 **Edit** · **Remove** 는 호버 · 포커스 때만(목록 틀이 좁으면 ⋯). 등록 칸은 머리 아래로 와 미리 보기를 붙였고, SOP 줄에는 칸 15개의 상태 막대와 요약, WI 단계에는 문장 수. 펼친 SOP의 N/A 체크 목록은 칸 상태 표(`slot-status-model` + `slot-table`)가 됐다 — 사유와 함께 저장할 때만 N/A, 편집기는 화면에 하나이고 줄을 접어도 · 떠나려 해도 적던 사유가 남으며, 409 `slot_has_targets`만 편집기를 닫는다. 서버는 New 목록 응답에 `slot_counts` 하나(화면이 막는 칸 = 서버가 거절하는 칸을 시험으로 박음). 결정과 잰 값은 설계 §6 · §8 "1·2걸음에서 정한 것"과 §14로 옮겼다(식별 자리 172px, 넓음 · 좁음 840px — 목록 틀이 1016px 아래로 내려가지 않아 ⋯는 대비, 딸린 정보 줄은 컨테이너 질의 대신 넘치는 동안 올리는 `data-fit` 네 단계, 칸 표의 단 최소 420px). 걸음 사이에 고친 것: 다시 받기와 겹친 쓰기가 낡은 목록에 덮였다(끝날 때 한 번 더 받는다), N/A 저장 · **Restore** · 더하기가 한 작업 안의 두 번째 Enter에 요청을 두 번 보냈다(`saving` 상태 대신 바로 바뀌는 ref — 서버는 겹친 같은 PUT에 500을 답했다), 접힌 줄에 적던 사유가 있을 때 다른 칸의 **Mark N/A** 가 말없이 막혔다(그 줄을 다시 펼친다), 극단 자료에서 긴 번호 · 알약 · 1248 창의 두 단 표가 넘치거나 접혔다. 스모크는 첫 단계가 두 묶음 id를 다 잡아 `ONLY="assign:"`가 돈다. 정식 업데이트 때 사용 설명서 그림 스크립트(`pw-manual-shots.mjs`)의 `tobe` · `tobe-sop` · `tobe-wi` 장면의 표시 자리를 새 화면에 맞춘다(이번에는 그림을 뽑지 않아 고치지 않았다).
- **일 크기에 맞는 절차(문서만, `CLAUDE.md`)** — "작업이 다 너무 오래 걸린다"의 원인을 세션 기록 48개(11-10~16)로 쟀다: 하위 에이전트 463번·누적 약 109시간(62%가 검토), 서버 기다림 약 16시간, 스모크·pytest·감사 반복 약 28시간. 훅과 문맥 크기는 원인이 아니었다. 사용자 결정: 작은 수정은 메인 세션이 직접(`/agile`), 검토는 브랜치 끝에 한 번, 하위 에이전트는 서버·브라우저 없이. 검토가 한 번뿐이라 브랜치가 비대해지지 않게 끊는 기준도 같이 정했다: 브랜치 하나 = 작업 단위 하나(혼자 `dev`에 올라가도 확인할 수 있는 일), 길이(약 1,000줄·파일 15개)는 나눌지 한 번 보는 참고선일 뿐이다(사용자 결정 — 줄 수로 자르는 것보다 단위로 끊는 쪽이 품질이 높다). 기본은 걸음마다 차례로 `dev`에 합치고, 반쪽으로 올리면 안 될 때만 모음 브랜치에서 걸음 브랜치를 다시 딴다. 맥 과부하(동시 세션·오래된 `claude` 프로세스)는 규칙이 아니라 사용자가 정리할 몫으로 남겼다.
- **표·그림 묶음과 캡션 1·2단계(v1.1.9, `feat/tables-figures`)** — 피드백: Assign에서 표를 눌러도 아무 일이 없고 캡션이 결과물에서 사라진다. 사용자 결정: 표·그림+캡션은 한 묶음으로 문장과 같은 로직, 배정한 묶음은 캡션 필수, 넓은 표는 좌우 스크롤, 번호 다시 매기기·참조(3단계)는 뒤로, Word만, Excel은 캡션 글만. 극단 자료(합성 OLD-7, 극단 시드 OLD-89)부터 만들고 진행.
  - 1단계(화면): 표·그림 어디를 눌러도·끌어도 묶음 전체(`resolvePickUnit`, 짝 고르기·혼자 다듬기는 칸 그대로). 묶음마다 TABLE/FIGURE 머리 줄(캡션 글 또는 **Caption needed**) — 조각 상자 `data-strip-unit`로 고르고 끌기(`findOldStrip`)도 찾는다. 넓은 표는 `.ptbl-scroll`(Old·C·Order 공통, 가로 막대 누름만 끌기에서 뺀다). New 칸에 실제 표 격자·그림 이미지.
  - 2단계(모델): 추출 3이 캡션 문단을 제 블록·캡션 단위로 묶음에 묶는다(표 앞/뒤, 번호 뒤 조사면 캡션 아님 — "표 1 에"의 띄어쓰기는 실제 SOP 확인 목록). 옛 그림 글 캡션은 Alembic 0020(데이터만, 규칙을 파일에 얼림)이 캡션 단위·캡션 새 문장으로 옮긴다 — sqlite 시험 + postgres:16 컨테이너에서 데모·극단 시드로 올리고 내리고 다시 올려 봤다(2026-11-17, 캡션 20↔12, 83↔47). 캡션 새 문장 = 칸 좌표 없는 자식(출처는 캡션 단위 하나 또는 없음 — 써 넣으면 new). 확정은 배정한 표·그림마다 캡션 필요(`caption_required`; 보류·삭제·이동·입구 2는 아님) — **이미 확정된 옛 표·그림도 다시 저장할 때 캡션이 있어야 한다**(수용한 판정). 붙이기·떼기(`attach_caption`/`detach_caption`, 묶음 바로 앞뒤·언어당 하나, 0020 그림 블록 캡션은 뗄 수 없음), Shape·우클릭에 그 길, 결정 칸 **Write a caption**과 미리 꺼진 Confirm(결정 칸·↵·그 자리 메뉴·끌어 놓은 초안이 같은 `readConfirmBlockKey`). 머리 줄과 위쪽 줄 수는 같은 면제 규칙(`makeIsLinkedToWritten`·`isBundleCaptionNeeded`). AI 분류는 캡션 새 문장을 함께 쓰고 `context.caption`을 받는다(`prompt.classify` 새 버전은 배포 메모). 결과물 C·Excel·A에 캡션 줄(번호는 아직 원문).
  - 심사 뒤 고침: dev v1.1.7 끌어 보내기와 합침 — 캡션 자식은 `position`이 없고 자리 받은 표는 칸·캡션을 달고 간다. 같은 언어 두 조각으로 캡션 나누기는 서버가 `caption_exists`(reason `split`)로 막고 Split은 한/영 한 줄 캡션에서만 켠다(전에는 저장이 `duplicate_key`). 캡션 초안·저장 키는 캡션 단위 id(써 넣은 것은 묶음·언어). 써 넣은 캡션의 되돌리기 시험. dev v1.1.8 Pair view와 합침(v1.1.9로) — 끌어 짝 맺기는 표·그림 줄을 받지 않고 Pair view는 칸 문장을 그대로 고른다(스모크의 표 위 끌기는 표 손잡이 대신 조각 상자를 잡는다). 캡션 Split 판단이 묶음 언어 목록에 제 언어가 없을 때 다른 캡션의 언어를 지우던 것(`splice(-1)`)을 막음.
  - 남은 것: 써 넣은 한 언어 캡션은 한 언어 숫자에 들지 않고 AI 번역도 없다(출처 단위가 없다). 3단계(번호 다시 매기기·참조)는 계획만.
- **Assign Pair view · 끌어 짝 맺기(v1.1.8, `feat/pair-view`, 끌어다 놓기 4걸음)** — 한/영 따로 Old 문서를 KO | EN 두 칸으로 펴는 **Pair view**(용지를 두 번 그리지 않는 가벼운 조각 목록, 짝은 확정 실선 · 제안 회색 점선 선과 조각 변의 막대)에서 조각을 맞은편 언어 조각에 놓으면 바로 짝 맺기·제안 확정이고, 연달아 문서는 평소 Old 칸에서 같은 끌기·같은 규칙이다(나무 → 잇기 → 짝 → 보내기 순). 알림이 행동 단추 하나를 지니게 해(공용, 10초·포인터·포커스 동안 멈춤) **Undo** 가 그 짝을 푼다 — 다시 읽어 같은 Unit들의 확정 짝이고 판단이 없을 때만, 알림 글에 번호를 적어 잇달아 맺어도 알림마다 제 Undo. 서버 변경 없음(화면이 처음으로 제안 확정 라우트를 부른다). 결정(설계 §7 "4걸음에서 정한 것"으로 옮김): 거절 사유와 순서는 순수 모델 `pair-drop-model`이고 지금 짝 메뉴가 막는 넷(배정·REF 줄·저장 전 고름·글이 아닌 Unit)을 모두 쓴다(속성 시험으로 묶음), 여러 Unit의 줄은 끌기로 맺지 않는다, 다른 짝을 가리키는 제안은 거절(서버가 지워 주면 Undo로 돌아오지 않는다), Pair view를 끄는 길은 모두 고른 조각이나 켜기 전 자리로 돌아오고 나누기는 먼저 끈다, 언어 없는 줄은 앞 Unit의 칸에 회색으로(opacity로 흐리면 번호가 2.7:1). 극단 자료(`seed_sop_worst` + 언어마다 600여 Unit 문서, 1120·2560)에서 고친 것: 먼 짝을 부드럽게 굴려 보이면 그려지며 자라는 조각에 밀려 5,000px 모자랐다(한 화면 넘게 떨어지면 바로 옮긴다), KO 머리 30%에서 3px 넘침, 접힌 단추의 툴팁. 300쌍 문서에서 굴리는 동안 긴 프레임 0·끄는 동안 React 커밋 0이라 짝 선 재기는 그대로 둔다(한 번 약 5ms). 남은 것: AI 분류 제안만 붙은 문장도 "배정됨"이라 미리 분류가 켜진 묶음에서는 끌어 맺기가 대부분 거절된다(메뉴 규칙 그대로, **사용자 확인 필요**), 언어 없는 줄의 자리는 실제 `ko_en_separate` 문서로 확인 필요, 제안 확정은 임베딩이 없어 응답을 바꿔 그린 화면으로만 봤다, Assign을 떠났다 온 뒤의 Undo는 그 화면을 다시 받을 때까지 전 모습, 연달아 문서에서 Old 조각을 지나는 동안 표의 메모가 바뀐다(G6·G7대로), 칸 머리 확대 값이 쉴 때 흐려 3.3:1(전부터, 감사가 재지 않던 것), 세로선 30%의 Old 머리 12px·70%의 New 머리 넘침(전부터). 브랜치 리뷰에서 고친 것: Pair view를 끈 뒤 긴 문서 끝 가까이 고른 조각이 다시 그려진 Old 용지에서 11,000px 모자란 곳에 섰다(다섯 길 모두 — Old 용지의 이동도 Pair view 칸과 같은 "멀면 바로 옮기기" 하나를 쓴다, 스모크는 생성기로 만든 긴 문서를 새 묶음에 올려 본다), New 문장을 다듬던 중에 맺은 짝은 아무 줄도 고르지 않았다, **New without source** 로 끄면 용지가 맨 위로 돌아갔다, 단추로 켜고 끄면 포커스가 사라졌다. **Undo** 가 한 번뿐인 것(풀기 실패 뒤에는 **Separate the KO/EN pair**)은 한계로 적었다.
- **Assign 끌어 보내기(v1.1.7, `feat/assign-drag-send`, 끌어다 놓기 3걸음)** — Old 조각을 아직 쓰지 않은 New 문서의 두 문장 사이·빈 칸, 옆 패널 **All** 의 칸·step 줄에 놓으면 저장 전 초안이 되고(놓기는 저장하지 않는다), 확정은 지금처럼 한다. 서버는 `POST /groups/save`의 새 문장 항목에 선택 `position`(그 새 문장 뒤 | 칸의 맨 앞)을 받아, 검사를 모두 끝낸 뒤 `manual_order`가 아닌 문서를 지금 보이는 순서로 굳히고 끼운다 — `position`이 없는 저장은 v1.1.6과 같다. 결정(설계 §6·§8에 "내 판단"으로 옮김): 굳히기는 되돌리기 단계 밖이라 되돌리면 새 문장만 사라지고 굳힌 순서는 남는다(단계 안이면 순번만 돌아가 문서가 뒤섞인다 — 그 값으로 굳히며 순번이 바뀐 문장을 건드린 그 전 단계는 409, **사용자 확인 필요**), 한 자리에 짝이 오면 받은 순서가 아니라 영어 먼저(번호 기본값과 맞춘다), 옮긴 문장의 남은 번역은 그 바로 뒤로, 놓을 자리는 의미 묶음 상자의 위·아래 절반(묶음 한가운데에는 끼지 않는다), 끄는 동안의 선·표시는 DOM만(React 커밋 0), 초안은 줄마다 남는다(설계의 "다른 줄 고르기로 사라진다"를 코드대로 고쳤다), 나무에 놓으면 클릭과 같은 `pickDestination`이라 한 단 보기에서도 놓을 곳이고 끄는 동안 옆 패널의 단추·툴팁은 꺼진다. 2걸음 스모크의 "엮은 문서에 놓아도 아무 일도 없다"는 이번 걸음이 바꾼 동작이라 허락을 받아 고쳤다. 극단 자료(`seed_sop_worst`, 1120·2560)에서 가장 긴 거절 이유가 300px 표 밖으로 275px 삐져나와 메모는 표 안에서 줄을 바꾸고 창 오른쪽을 넘는 표는 포인터 왼쪽으로 넘기게 했다(공통 끌기 층 — Order도 같다). 스모크는 놓기마다 저장 0, 놓은 직후 고름 한 번, 놓자마자 j로 옮긴 줄에 늦은 초안이 붙지 않는 것, API로 만든 WI의 step 줄·step 안 문장 사이·Instruction → Why를 본다. 남은 것: 접힌 나무는 끄는 동안 펼쳐지지 않는다, 고른 줄이 아닌 줄을 나무에 놓으면 **All** 의 펼침이 처음으로 돌아간다(**사용자 확인 필요**), 창 아래 끝에서는 표가 잘릴 수 있다, 시드의 가장 큰 Old 문서가 450 Unit이라 "수천 개" 문서는 재지 못했다, 하위 칸이 있는 상위 칸의 번호 충돌(열린 질문)은 손대지 않았다.

## 2026-11-16

- **Assign 끌어 잇기(v1.1.6, `feat/assign-drag-link`, 끌어다 놓기 2걸음)** — Old 조각을 이미 쓴 New 문장에 놓으면 클릭으로 이을 때와 같은 상태(그 줄 고름 · 그 문장 고름 · 그 자리 메뉴)가 되고 저장은 하지 않는다. 클릭·단축키 길은 그대로 두고 놓기가 그 길(`selectRow` → `pickNewSentence` → `jump`)을 다시 탄다. 판단은 순수 모델(`assign-drop-model`), 끄는 동안의 점선·표시는 React 밖(`drag-link-line.ts`·DOM 속성)이라 끄는 동안 React 커밋이 없다. 결정(설계 §6에 "내 판단"으로 옮김): 다른 줄을 끌어도 되고 그 줄의 관계 묶음이 온 뒤 렌더 중에 풀며 그 사이 다른 줄을 고르면 버린다, 메뉴는 놓은 자리를 들고 가 클릭과 같은 이음 선 끝에 뜬다(계획의 "→ 간 곳과 같은 길"은 틀려 고쳤다), 한 단 보기에서도 끌기는 시작된다, 커서는 손가락 그대로, 짝 카드는 카드 전체를 고리 하나로 들고(줄마다 두르면 점선 구분선 위에 실선이 생긴다 — 윗줄은 네 변, 아랫줄은 위 변 없이) 엿보기 조각은 들지 않는다(점선 바로 바깥에 실선). 끌기 직전의 올림은 끌기마다 한 번 거둔다(남기면 선을 다시 그릴 때 맞은편 강조가 되살아났다). 브랜치 리뷰에서 고친 것: 누르는 동안 `selectstart`를 막아 브라우저가 하던 "누르면 고른 글자 풀기"가 사라져, 긁어 둔 글자가 남으면 Old 조각 클릭·Shift+클릭이 죽었다 — 공통 끌기 층이 끌기가 될 수 있는 누름에서 고른 글자를 푼다(Alt 누름은 그대로, Order도 같은 층), Alt 동안 글자 커서가 조각의 손가락 커서에 지던 것, 표에 묶인 칸 Unit은 제 줄이 없어 표 칸에서 끌기가 시작되지 않던 것(표 줄 전체를 끈다). 표 가로 스크롤바 누름은 Chrome이 스크롤바를 잡는 동안 pointermove를 보내지 않아 끌기가 되지 않음을 고전 스크롤바로 재 확인했다(바꾸지 않음). 극단 자료(1120·2560)에서 잰 것: 1,801자 문단의 표 32px 한 줄·폭 300, Unit 372·450개 문서에서 40걸음 동안 커밋 0, 자동 스크롤로 출발 조각이 밀려 나가면 점선이 사라진다, 놓은 뒤 메뉴는 화면 안·문장 글을 덮지 않고 클릭과 같은 자리, 놓을 문장 테두리는 상자 안 2px(출처 칩·이웃 줄 0px, 언어 탭은 테두리 위에 그려진다). 남은 것: 아직 쓰지 않은 문서·옆 패널에 놓기는 3걸음, 좁은 창에서 표가 창 밖으로 나갈 수 있다(공통 층), `seed_sop_worst`의 가장 큰 Old 문서가 450 Unit이라 "수천 개" 문서는 재지 못했다.
- **Order 줄을 다른 칸으로 끌기(v1.1.5, `feat/order-cross-section`, 끌어다 놓기 1b걸음)** — 사용자 요청("6.1을 5의 어딘가로 옮기면 5.x"). Order에서 줄 덩어리를 같은 New 문서의 다른 칸(SOP 칸·하위 칸, WI의 같은 part 안 다른 step)과 빈 칸으로 끌면 그 칸에서 다시 번호가 매겨진다 — 문장이 속한 칸(결과물의 자리)이 Assign 밖에서도 바뀐다. 서버는 순서 저장(`PUT /targets/order`)의 줄마다 선택 필드 `slot_key`로 받아 step 옮김과 같은 길(표 칸·revision·번역 쓸기·`targets.reorder` 이벤트)로 쓰고 검사는 모두 쓰기 전에 한다. 화면은 떠날 수 있나(이미 쓴 문서의 줄, 원문 없이 가는 번역) → 들어갈 수 있나(N/A, 다른 part, 받을 자리가 없는 칸) 순서로 까닭을 표에 적고, 받을 수 없는 칸만 흐리게 한다. 결정: 단추·Alt+↑·↓는 칸 경계에서 멈춘다(끌기만 넘는다), 번역 줄 규칙은 화면이 서버보다 엄격하다(화면이 번역의 원문 id를 모른다), 깊이가 잠긴 덩어리(원문+AI 번역)도 도착 칸의 깊이 한계로 통째로 당긴다, 같은 칸 안 끌기의 결과와 저장 요청은 v1.1.4와 글자 하나 다르지 않다(시험으로 고정). 극단 자료에서 잰 겹침 셋을 고쳤다(놓을 선 동그라미와 테두리 2px, 고른 줄 막대가 번호 첫 글자를 덮던 것 — v1.1.4부터 있었다, 흐려진 N/A 사유 대비 1.7:1 → 6.2:1). Assign 되돌리기는 Order에서 칸을 바꾼 줄을 만나면 409 `undo_conflict`로 거절한다(조용히 되돌리지 않는다). 남은 것: 선언이 지워진 WI step의 칸으로 놓으면 서버가 422 `unknown_wi_step`으로 거절(화면은 미리 알 수 없다), WI의 step 없는 구역은 마지막 줄을 끌어내면 사라지고 그 저장 도중 그 구역에 넣은 편집은 버려진다, 끌려가는 표는 좁은 창에서 화면 밖으로 나갈 수 있다(공통 끌기 층, v1.1.4도 같다), 이미 쓴 SOP·AI 번역 줄의 거절은 시드가 없어 단위 시험만 있다, **사용자 결정 필요** — 상위 칸에 직접 놓인 줄의 번호(7.1…)가 하위 칸 제목 번호(7.1 …)와 겹친다(원래 있던 번호 규칙). 설계 `docs/superpowers/specs/2026-11-16-drag-and-drop-design.md` §5·§8.
- **끌어다 놓기 1걸음: 끌기 층 + Order(v1.1.4, `feat/drag-and-drop`)** — 손잡이 없이 상자 전체를 끄는 공통 끌기 층(`lib/box-drag.ts`·`use-box-drag.ts`: 4px 문턱, Alt를 누른 동안만 글자 긁기, Esc 취소, 가장자리 자동 스크롤, `pointerdown`에서 `preventDefault`를 부르지 않는다)과 Order 줄 끌기(`c-drop-model`·`place` 편집: 같은 의미 이웃과 더 깊은 줄이 한 덩어리, 같은 칸 안에서만, 좌우로 깊이, 넣을 자리 선과 표의 "→ 새 번호")를 넣었다. 줄 끝 단추는 호버·포커스 때만 보인다 — 넓으면 줄 옆 묶음, 좁으면 ⋯ 메뉴(사용자 결정 2026-11-16, 2026-11-12 "늘 흐리게"의 Order 예외). 고칠 수 있는 모든 줄을 고르고 Alt+↑·↓로 옮긴다. 결정: 단추·글쇠는 한 줄씩(끌기만 묶음째), 끄는 도중 덩어리가 바뀌면 그 끌기는 거절, 새 번호는 선이 아니라 표에만(왼쪽 여백이 세 단계 번호보다 좁다). 남은 것: 한 칸이 80줄을 넘을 때의 이어 그리기 경로는 단위 시험만 있다(시드의 가장 긴 칸이 9줄), Windows Chrome에서 Alt를 뗄 때 메뉴 포커스는 **사용자 확인 필요**, `seed_sop_worst`의 `sop.classify KeyError` 로그는 dev에 원래 있던 것. 설계 `docs/superpowers/specs/2026-11-16-drag-and-drop-design.md`(2~4걸음 Assign 잇기·보내기·Pair view는 미구현).
- **AI 나누기가 거의 안 되던 것(v1.1.3)** — 서버가 미배정 문장만 받는데 배정 화면 첫 진입의 미리 분류가 거의 모든 줄을 AI 분류 제안으로 채워, 줄 요청·문서 요청이 대부분 "건너뜀" 토스트로 끝났다. 나누기는 판단을 쓰지 않으니 AI 분류 제안 위에서도 받고(확정·보류·짝 맞추기 제안은 그대로 거절), 낡음은 판단 revision 대신 사람 판단·글자 해시만 본다 — 함께 도는 미리 분류가 revision을 올려 멀쩡한 위치를 버리지 않게. 그래도 못 받는 줄이면 AI 메뉴 항목을 미리 끄고 까닭을 툴팁으로(사용자 요청 — 눌러 보고 토스트로 알리지 않는다). 메뉴 라벨은 **AI**(사용자 결정).
- **`samples/` 삭제** — 윈도우에서 만든 사본의 docx 속 PNG 압축 바이트가 리눅스 생성기 출력과 달라 CI의 `test_samples_match_generator`만 실패했다. 사본은 이제 필요 없어 폴더·시험·생성기의 `SAMPLES_DIR`·`__main__`을 지웠다. 그 파일을 올리던 업로드 창 스모크는 backend venv로 생성기를 돌려 `.shots/synthetic`에 만든 파일을 쓴다.
- **Shape 줄 단추 정리(v1.1.2)** — 짝 줄에 꺼진 짝 맺기 아이콘이 네 개씩 뜨던 것은 줄마다 앞·뒤 묶기를 늘 그린 데다 배정된 줄은 "배정됨"이 "이미 짝"보다 먼저 걸려서였다. 풀 길이 없는 까닭으로 꺼진 단추는 Shape에서 빼고(`listShapeLineItems`, 우클릭 메뉴는 그대로 다 보인다), 먼저 할 일이 있는 까닭만 흐리게 남긴다. 참조 줄 본문 표시는 바탕색 대신 늘 뜨는 REF 태그(사용자 선택 — 바탕은 짝 카드·이음 호버·고른 줄이 쓴다). 언어 세 칸은 한/영 줄은 KO | EN을 늘 보여 자리로도 읽게 하고 REF만 접는다(사용자 결정).
- **Assign 작은 개편(v1.1.1, `feat/assign-menu-tidy`)** — 실사용 피드백 묶음. 우클릭 메뉴의 확정을 뺐다(Enter와 같고 늘 꺼져 있었다). 그 자리 메뉴는 이음 선이 New 문장에 닿는 끝에 맞춰 뜬다 — 선 끝은 `link-lines`의 계산을 그대로 쓰고, 선이 그려졌는지는 SVG `data-link`로 본다(안 그려졌으면 예전 자리, 끊기 메뉴도 같은 규칙 — 사용자 결정). 고른 조각은 짝 카드와 같은 2px 문단 테두리로 두르고 글자 윤곽(contour)·hover 언어 칩·맞은편 강조의 고리는 지웠다 — 올린 곳이 고른 것처럼 깜빡였다. 언어·참조 편집은 고름을 비우지 않아 오른쪽 칸·포커스가 그대로다. Shape 언어는 줄마다 KO | EN | REF 세 칸(사용자 선택).
- **v1.1.0 정식 업데이트(`dev` → `main`)** — v1.0.1~v1.0.37을 릴리스 항목 하나로 모으고, 그때까지의 항목을 [`docs/history/PROGRESS-archive.md`](PROGRESS-archive.md)로 옮겼다. 사용 설명서 그림을 다시 찍었다. 끝난 구현 계획 둘(EQUIS 조회, 워크플로우 B1)을 지웠다. 설계 문서는 지우지 않았다 — 코드 주석이 절 번호로 가리키거나(되돌리기·EQUIS·참조 줄) 다른 세션이 이어 쓰는 것(AI 미리 돌리기)이라 다음 정리 때 본다.

## 2026-11-16

- **스모크를 가볍게(브랜치 `chore/smoke-quick`, 앱 변화 없음)** — 사용자: "스모크 검사 좀 간소화해, 작업할 때마다 토큰 다 쓰네". 변경마다 전체 스모크(AI 켬·끔 각 10분 남짓)와 감사 넷을 돌린 것이 원인이었다. 평소에는 고친 화면만 돈다: `QUIET=1 ONLY="<화면>"`(통과 줄을 찍지 않고 마지막 한 줄만, 첫 단계 `bundle list`는 늘 함께 돌아 화면 하나만 골라도 된다 — 화면 하나에 10초). 전체 스모크와 감사는 `dev`→`main` 전, 또는 여러 화면이 같이 쓰는 것을 고쳤을 때만(`CLAUDE.md`에 적음).
- **AI 미리 돌리기와 대기 줄 순서(v1.0.37, 브랜치 `feat/ai-speed-accuracy`)** — 시연 피드백 "AI가 느리다"의 첫 조각(서버 쪽 체감 속도). 설계 `docs/superpowers/specs/2026-11-15-ai-prepare-queue-design.md`의 계획 Task 1~10을 서브에이전트 방식으로 구현하고 Task마다 리뷰, 끝에 브랜치 전체 리뷰를 거쳤다. **결과**: `ai_jobs.priority` · `background`(리비전 0019 — dev의 0018 뒤로 다시 매김)와 `(priority, id)` 꺼내기 · 묶기 먼저 · 계획은 묶음마다 하나 / 사람 요청이 줄 선 미리 돌리기 작업의 순위를 올린다 / `match_plan`이 문장 묶음 제안을 잠정 변경 종류로 바로 쓰고 `match`는 제자리에서 다듬는다(다시 세운 계획은 그대로인 묶음을 두고, 달라진 묶음의 다듬기는 취소한다) / `AI_AUTO_PREPARE`와 업로드 끝의 자동 계획 / 일괄 삭제·이동이 AI 제안 줄을 받는다 / `POST …/ai/prepare`와 배정 화면 첫 진입 훅 · 목록의 Background 표시 / `user_active`와 15초 다시 받기 간격. **주요 결정**: 업로드 계획은 삭제 후보를 새로 쓰지 않되 살아 있는 것은 걷지 않는다 · 저절로 선 계획은 사람이 거절한 묶음을 다시 내지 않는다(Match는 다시 낸다) · 무효 다듬기 답은 계획의 제안을 남긴다 · 다듬기는 사람이 청한 AI 번역을 지우지 않는다 · 첫 진입 때 분류할 줄이 없던 문서는 "미리 돌렸다"로 치지 않는다(설계 그대로, 문서에 적음). **검증**: backend 2475 · vitest 851 · build 경고 0 · AI 끔 스모크와 `PREPARE=1` 스모크 ALL PASS — 합성 SOP·가짜 AI의 배선 검증이다. **남은 것**: PostgreSQL에서 0019 업그레이드와 꺼내기 질의(`EXPLAIN`) 확인 · 설계 §12 회사에서 확인할 것 여섯 가지 · 저절로 선 계획이 Background 표시 없이 쌓여 업로드마다 완료 알림이 뜨는 것(설계 §5.1)의 재검토 · `match_jobs.py`(1000줄 남짓) 쪼개기. **dev에 합칠 때(2026-11-16)**: dev가 v1.0.36(남은 것 고치기)까지 나아가 있어 v1.0.37로 매겼다. git이 잡은 충돌은 이 파일 하나였고 Alembic은 dev에 새 리비전이 없어 `0019` 그대로다. 넘김 메모의 남은 것 가운데 배치 감사의 Excel 탭 기대값(4 → 5)은 v1.0.36에서 이미 고쳐져 뺐다. 합친 나무에서 관문: backend 2475 통과(`-n auto`) · ruff 통과 · lint · tsc · vitest 855 · build 경고 0. 스모크와 감사는 합친 뒤 다시 돌리지 않았다.
- **남은 것 고치기(v1.0.36, 브랜치 `fix/leftovers-after-assign-merge`)** — 사용자가 "남은 항목 중 고칠 수 있는 것은 고쳐"라고 해서, v1.0.24~35 보고의 "확인하지 못한 것·남은 것"을 차례로 본다. 커밋은 일마다 나누고 버전은 하나다.
  - **배치 감사(극단 자료)를 돌렸다** — v1.0.30에서 항목만 고치고 돌리지 않았던 것. 열 건이 떨어졌고 화면 문제가 셋이었다. ① New 목록 표가 1120 폭에서 넘쳐 빼기 단추가 잘렸다(영문 112px) → 1280 미만에서만 칸 여백(10→6px)과 열의 최소 폭을 줄였다. 번호 칸 160px은 지킨다(감사 A1의 기준). 그래도 영문이 21px 넘쳐 `N/A sections: {n}`을 `N/A: {n}`으로 줄였다(내 판단 — 열 제목이 "N/A or steps"다). ② 한 단 보기에서 열이 많은 표의 칸이 67px로 찌그러졌다 — 옛 원문 고치기의 `16ch` 규칙이 `.split-desk`에 묶여 있어 화면을 걷을 때 함께 죽었다 → `.assign-panes[data-single]`로 옮겼다(양 단은 그대로 "표가 조각을 넘지 않는다", 감사 I2). ③ 결과물 A에서 12px 글로 시작하는 칸의 첫 줄이 13px 칸보다 2.3px 높았다 → 첫 조각만 2px 내렸다. 나머지 일곱은 감사가 옛 화면을 보던 것이다: 없어진 Documents 카드 보기 둘(지움), 새 머리 `documents-old-title`이 제목 칸 셀렉터에 걸린 둘(`td` 안으로 좁힘), Excel 시트 다섯(v1.0.16) 둘, `?edit=`가 기억시킨 한 단 보기를 물려받은 하나(문서를 읽을 때마다 지운다). 쓰는 곳이 없어진 `.split-desk` 규칙 넷도 걷었다.
  - **줄의 정보를 받는 동안 누른 Hold·확정** — v1.0.24의 스모크가 드러낸 것: 단추는 켜져 보이는데 `runSave`가 조용히 돌아가 아무 일이 없었다. 단추를 끄지 않았다(내 판단 — 줄을 옮길 때마다 단추가 깜박인다). 누른 것을 적어 두었다가 다 받으면 하고, 그 사이 다른 줄로 갔으면 버린다. 화면에서 확인: 응답을 1.5초 늦추고 Hold를 누르면 받은 뒤 사유 창이 뜨고, 누른 뒤 다른 줄로 가면 뜨지 않는다.
  - **양 단의 New 문장 다듬기에 빠져 있던 둘(v1.0.29에서 미룬 것)** — ① 선 끌기: 선에 Old 용지와 같은 손잡이를 달았다. 처음에는 선이 끝으로만 갔다 — 줄을 덮은 누름 자리(`.new-hit::after`)가 끄는 자리의 글자 읽기를 가로챈다 → 끄는 동안만 비켜 둔다. 글자 자리 읽기는 `lib/caret-point.ts`로 꺼내 용지와 같이 쓴다. ② 떨어진 문장과 짝 맺기: 짝 고르기가 Old 문서의 모델만 봤다 → 다듬는 대상의 모델(`shapeModel`)을 보게 하고, 안내 줄을 New 칸 머리 아래에도 둔다. 고르는 중의 New 칸 누르기는 짝 고르기이고(다듬을 대상을 바꾸지 않는다), Old 용지의 누르기는 평소처럼 그 줄을 고른다(짝은 같은 문서 안에서만). 화면에서 확인: 끌어서 28→44 글자 자리로 옮겨 가고 위·아래로 벗어나면 처음·끝에 멈춘다, Shift로 모아 ↵로 맺기, 그냥 눌러 바로 맺기, Esc.
  - **양 단 → 한 단에서 New 칸이 사라지는 쪽의 움직임(v1.0.35에서 "값에 비해 크다"고 미룬 것)** — 화면이 두 상태를 함께 들지 않아도 되는 길을 찾았다: 바꾸기 직전에 New 칸을 **복제**해 두고(그림일 뿐 — `inert`, 테스트 id·`id`·들어오는 움직임 표시를 뗀다), 바뀐 뒤 같은 자리에 붙여 옅어지게 한 다음 뗀다. 복제본은 스크롤 자리를 잃어 되돌린다. 넓어지는 Old 용지와 글이 겹쳐 보여서 용지(0.24초)보다 빨리(0.16초) 끝내고 오른쪽으로 24px 물러나게 했다. 움직임 줄이기에서는 복제하지 않는다. 화면에서 확인: 같은 자리·같은 스크롤에서 11프레임에 걸쳐 1→0, 다섯 번 연달아 바꿔도 남는 복제본이 없다.
  - **EQUIS 제안 칩을 화면에서 봤다(v1.0.33에서 단위 테스트로만 본 것)** — 가짜 EQUIS에 장비 번호가 있는 합성 줄(`SOP-ABC-00300`)을 더해 띄웠다. 장비 SOP 제안과 종류 제안이 뜨고, 누르면 값이 들어가며 칩이 사라진다. 보다가 찾은 것 셋을 고쳤다: ① 장비 SOP가 켜진 줄의 종류를 WI로 바꾸면 서버가 거절했다(`equipment_flag_on_wi`) → 종류를 바꿀 때 표시를 함께 끈다. ② 칩의 글이 두 줄로 접히면 가운데로 몰렸다(단추의 기본 정렬) → 왼쪽 맞춤, EQUIS 표지는 첫 줄에 맞춘다. ③ 들여쓴 WI 줄에 EQUIS 표시가 붙으면 13자 번호의 끝이 잘렸다 → 들여쓰기를 24→16px로, 넓은 창의 번호 칸을 164px로. 실제 EQUIS의 값(장비 번호가 "있으면 장비 SOP"가 맞는지, WI의 `subtype`)은 여전히 모른다.
  - **AI 목록 읽기에 큰 파일을 넣어 봤다(v1.0.34에서 합성 글 몇 줄로만 본 것)** — 가짜 AI로 합성 Word 200줄, Excel 300줄·3000줄, 2.4MB 글 파일. 읽기는 된다: 200줄은 2초, 2만 자를 넘는 Excel은 앞 209줄만 읽고 알리며, 2MB를 넘으면 말로 거절하고 고른 파일은 남는다. 고친 것 셋: ① 미리 보기가 200줄이면 창이 18,000px로 길어져 더하기 단추가 화면 밖이었다 → 표만 창 안에서 스크롤한다. ② 번호 칸이 좁아 번호가 넉 줄로 접혔다 → 13자 번호가 한 줄에 드는 폭을 지킨다. ③ **더하기가 209줄에 57초(요청 767번)였고 진행 표시가 없었다** → 지금 목록을 새로 받아 고른 줄을 붙인 전체를 `PUT …/tobe` 한 번으로 보낸다(0.4초, `buildProposalInput` + 테스트 4). v1.0.34의 "줄마다 차례로"를 뒤집은 것이다 — 덤으로 다 들어가거나 하나도 안 들어간다. 서버는 손대지 않았다(통째 쓰기 길은 전부터 있었다). 실제 모델의 읽기 품질은 여전히 모른다.
  - **backend 전체 테스트를 다시 돌렸다** — v1.0.34에서 시험 표 한 줄을 고친 뒤 전체를 돌리지 않았던 것. 2392건 통과.
  - **마지막 검증** — vitest 834, lint·tsc, build 경고 0, 겹침 감사 64, 대비 감사 46, 배치 감사 극단 187·보통 107 모두 통과. 스모크는 AI 끔 428·가짜 AI 켬 446 통과에 한 건씩 떨어졌는데, 양 단 New 문장 메뉴에 짝 맺기 항목이 "없어야 한다"던 옛 확인이었다(이번에 일부러 넣은 것) → 확인을 고치고 그 단계만 새 DB에서 다시 돌려 통과(전체를 한 번 더 돌리지는 않았다). **고치지 않은 것**: 실제 모델·실제 EQUIS 확인, v1.0.24의 간헐 실패 재현, 번호 여러 줄 붙여 넣기는 여전히 줄마다 요청 하나(수십 줄까지는 줄이 차례로 보여 그대로 뒀다), `split-*` 이름과 안 쓰는 문구 31개 정리.
- **한 단 ↔ 양 단 전환의 움직임(v1.0.35, 브랜치 `feat/assign-pane-motion`, 설계 2번의 마지막 남은 것)** — 설계는 "폭 움직임"이라고 적었는데 **폭은 움직이지 않고 용지만 옮긴다**(내 판단): 폭을 프레임마다 바꾸면 긴 문서의 글이 매번 다시 흘러 끊긴다. 바꾸기 직전 Old 용지의 왼쪽 자리를 재 두고, 바뀐 뒤 그 차이만큼 옮긴 자리에서 제자리로 온다(`lib/use-pane-slide.ts`, CSS `pane-slide`). 연결선은 화면이 그려질 때 자리를 재므로 움직이는 도중에 잰 값이 어긋난다 → 그 동안 숨기고, `link-lines`가 `animationend`를 들어 끝난 뒤 다시 잰다. 양 단 → 한 단에서 New 칸이 사라지는 쪽은 움직임이 없다(칸을 잠깐 남겨 두려면 화면이 두 상태를 함께 들어야 한다 — 값에 비해 크다). 화면에서 확인: 용지가 14프레임에 걸쳐 106→214px로 가고 표시가 지워진다, 빠르게 다섯 번 바꿔도 남는 것이 없다, 움직임 줄이기에서는 한 번에 바뀐다, 이은 문장의 연결선이 전환 뒤 강제로 다시 잰 것과 같다.
- **새 문서 목록 AI 읽기(v1.0.34, 브랜치 `feat/tobe-list-ai`, 설계 6번 — 승인된 구상의 마지막 걸음)** — 설계 §5. 문서도 Unit도 없는 AI 작업이라 `doc_meta_job`을 본보기로 했다: 뽑은 글은 작업 `payload`에 싣고 `apply`에서 비우며, `apply`는 제안만 저장한다. 지어낸 번호를 막는 일(`judge_reply`)은 서버가 한다 — 화면을 믿지 않는다. 미리 보기의 규칙(기본 체크·막는 까닭·SOP 먼저 쓰기·기다림 판정)은 `lib/tobe-proposal-model.ts`에 있다. **설계와 다르게 한 것**(내 판단, 설계 §5.2 끝에 적음): ① 입구는 `⋯` 메뉴 하나(올리기 창에는 두지 않음 — 목록 파일은 문서가 아니다). ② "바꿔 쓰기"는 넣지 않고 더하기만 — 배정한 줄을 지울 수 있는 길은 Excel 가져오기 하나로 둔다. ③ 저장은 줄 하나 쓰기 길을 차례로 부른다(통째 쓰기 한 번이 아니다) — 중간에 거절돼도 들어간 줄이 남고 다시 누르면 나머지만 간다. **하다가 찾은 빈틈**: 읽기 작업이 실패하면 창이 끝없이 기다렸다 → 멈춘 읽기 작업 수가 요청 때보다 늘면 기다림을 끝내고 알린다(가짜 AI를 끄고 확인: 6초 뒤 알림, 글은 남고, 다시 켜서 보내면 미리 보기). 메뉴 항목과 창의 `data-testid`가 같던 것도 갈랐다(`tobe-read-open`). **확인하지 않은 것**: 실제 모델의 읽기 품질, 큰 Excel·Word 계획 파일(합성 글 몇 줄로만 봤다).
- **New 목록: 번호로 더하기·칸마다 저장·EQUIS 제안(v1.0.33, 브랜치 `feat/tobe-row-save`, Documents 개편 5번)** — 설계 §4.3·§4.4. 서버는 줄 하나 고치기 넷을 더했고 모두 "지금 목록을 읽어 그 줄만 바꾼 전체를 `apply_tobe`에 넘기는" 한 줄 추가·삭제와 같은 길이다 — 검사가 통째 쓰기와 갈라지지 않는다. 번호만은 줄 id를 지키려고 직접 바꾼다(`rename_match_doc`을 그대로 쓴다). 화면은 초안(`tobe-draft`의 편집 함수들)을 걷고 `CommitInput`(떠나거나 Enter면 저장, 거절되면 저장된 값으로)을 뒀다. **설계와 다르게 한 것**(내 판단): ① EQUIS 값은 "채운다"가 아니라 **제안**이다 — 종류를 저절로 바꾸면 상위 SOP·단계가 함께 지워질 수 있고, 조회는 줄이 저장된 뒤에야 끝나 더하는 순간에는 값을 모른다. ② 종류의 기본값에 "번호가 SOP-…·WI-…로 시작하면 그대로"를 더했다 — 붙여 넣은 목록에서 SOP와 그 아래 WI가 한 번에 제자리를 찾는다. ③ WI의 `subtype`은 여전히 읽지 않는다(실제 표의 값을 모른다). **확인하지 않은 것**: EQUIS 제안의 화면 모습(가짜 EQUIS의 장비 번호가 비어 있고 합성 줄은 EQUIS에 없다).

## 2026-11-15

- **Documents 목록 둘(v1.0.32, 브랜치 `feat/documents-two-lists`, Documents 개편 4번의 둘째 조각)** — 설계 §4.1. 설계는 New 줄의 Written file 칸에 "파일 이름·언어 배치·읽기 결과"를 다 두라고 했는데, 칸에는 파일 이름과 단추 셋만 두고 버전·언어 배치는 줄을 펼친 자리에 뒀다(내 판단) — 표가 이미 넓어 1120 폭에서 넘치고, 그 둘은 가끔 고치는 값이다. 읽기 결과(추출·보조 대조·경고)는 New 줄에 두지 않았다: 줄이 있다는 것이 읽혔다는 뜻이고(읽지 못한 파일은 줄이 안 생겨 위 목록에 남는다), 누락 경고는 Assign의 경고 표시가 모은다. 설계의 "칸·단계 수 열을 누르면 펼친다"와 초안·Save 없애기는 줄마다 저장(5번)과 함께 한다.
- **올리는 창구 하나(v1.0.31, 브랜치 `feat/documents-one-upload`, Documents 개편 4번의 첫 조각)** — 설계 §4.2. 쪽을 고르는 규칙과 붙을 줄의 판단은 `lib/upload-model.ts`(파일 이름의 번호를 서버 `filename.py`와 같은 식으로 읽는다)에 두고, 서버가 같은 검사를 다시 한다. 서버는 `find_attachable_doc`(붙일 줄 찾기)와 `release_match_doc`(파일을 지우면 줄을 assign으로) 둘을 더했다. **내 판단**: ① 임시 번호(`NEW-<id>`)로 생긴 줄은 파일과 함께 지운다 — 그 줄은 파일이 전부라 남기면 뜻 없는 줄이 된다(설계는 "줄은 남는다"만 적었다). ② 붙는 파일은 종류·상위 SOP를 보내지 않아도 된다(줄이 안다). ③ 결과 표에서 New 문서의 번호는 고치지 않게 했다 — 그 번호는 목록 줄의 번호다. 목록 둘·표/카드 전환 없애기·`⋯` 메뉴는 다음 조각이다.
- **옛 원문 고치기 화면 걷기(v1.0.30, 브랜치 `feat/retire-edit-original`, Assign 통합 2번의 길 돌리기 + 3번)** — 주소 계약(`?edit=<문서>|first`)은 남기고 뜻만 바꿨다: 배정 화면이 값을 읽어 그 문서를 한 단으로 열고(`openEditParam`) 주소에서 뗀다. 그래서 Documents·경고 목록·옛 `/split` 주소의 링크는 손대지 않아도 된다. 지운 것: `split-workspace` · `split-context-menu` · `split-help` · `manage/split-ai*` 셋 · `split-keys` · `use-split-ai` · `edit-step-model`, 그리고 `split-menu-model`·`split-ai-tabs-model`의 옛 화면 몫. 남긴 이름(`split-menu-model`, `split-unit-actions`, `getEditOriginalHref`, 문구 키 `split.*`)은 바꾸지 않았다 — 뜻은 주석에 적었고, 이름 바꾸기는 이 일의 범위가 아니다. **옛 화면에만 있던 것 셋이 없어졌다**(왼쪽 문서 목록, 문장 하나만 AI에 보내기, 제안 탭 줄) — 앞의 둘은 대신하는 길이 있고, 문장 하나만 보내기는 줄 단위 요청이 대신한다고 봤다(내 판단). 스모크는 옛 화면을 몰던 단계 넷을 빼거나 Assign으로 고쳐 썼다(옛 주소가 한 단으로 열리는지 보는 단계로 대체). 안 쓰는 문구는 "이번 변경으로 새로 안 쓰게 된 것"만 지웠다(전부터 안 쓰던 31개는 그대로). 설명서 그림 스크립트의 옛 화면 장면 셋도 뺐다 — 정식 업데이트 때 다듬기 장면을 새로 찍어야 한다.
- **양 단에서 New 문장 바로 다듬기(v1.0.29, 브랜치 `feat/assign-new-inplace`)** — v1.0.27에서 미뤘던 설계 §3.3. 사용자가 "양단에서 할 수 있으면 함"이라고 해서 넣었다. v1.0.27의 `solo` 상태에 `inPlace`를 더해, 왼쪽 용지는 Old 문서 그대로 두고 **다듬는 대상의 원문만**(`shapeView` · `shapeModel` · `shapeTabs`) 그 New 문서로 바꾼다 — 편집 함수는 손대지 않고 대상만 바뀐다. 누르기의 뜻이 둘이 되는 문제는 설계대로 갈랐다: Old 줄이 없으면 고르기, 있으면 잇기, 우클릭은 늘 고치기 메뉴. New 칸은 Paper가 아니라 새 문장 목록이라 나눌 선을 따로 그렸다(줄의 글 = 문장의 글일 때만. 아니면 한 단으로 넘긴다). **넣지 않은 것**(내 판단): 떨어진 문장과 짝 맺기와 선 끌기 — 한 단에서 된다. 서버는 `new_unit_id` 칸 하나만 더했다(이미 있는 열).
- **머리말·꼬리말 장의 설명 줄(v1.0.28, 브랜치 `feat/assign-sheet-captions`, Assign 통합 2번의 여덟째 조각)** — v1.0.26에서 미뤘던 것. 원문 고치기의 탭 모델(`buildPaperTabs`)은 내용이 같은 머리말을 숨기고 설명 줄에 구역을 모으지만 Assign은 숨길 수 없어, 묶음마다 한 쪽을 그대로 내는 `listPartSheets`를 따로 뒀다(구역 정보는 그 묶음 것만). Old 칸은 본문이 아니면 쪽마다 Paper를 따로 그린다. 이제 옛 화면에만 있는 기능이 없으니 다음은 그 화면으로 가는 길을 돌리는 일이다.
- **이미 쓴 New 문서를 한 단으로 열어 다듬기(v1.0.27, 브랜치 `feat/assign-new-original`, Assign 통합 2번의 일곱째 조각)** — 설계 §3.3은 "양 단에서 New 문장을 누르면 그 문장을 고른다"까지 적었는데, 이번에는 **한 단에서만** 넣었다(내 판단). 까닭: 양 단의 New 칸은 새 문장 목록(`written-sentences`)이라 Unit 번호가 없고, 거기서 누르기는 이미 "Old 줄에 잇기"에 쓰인다 — 같은 누르기에 뜻이 둘이 되고 서버도 바꿔야 한다. 한 단은 New 문서의 원문 보기(`DocumentView`)를 Old 원문 자리에 그대로 놓으면 되어 도구 한 벌이 손대지 않고 따라온다(`oldView`를 바꿔 끼움 — `solo` 상태). 이로써 옛 원문 고치기 화면에만 있는 기능은 머리말·꼬리말 설명 줄뿐이다. 양 단에서 New 문장을 바로 고쳐 쓰는 것은 필요해지면 따로 본다 — 설계 §3.3에 적었다. New 문서에는 줄(배정)이 없어 고름·따라가기·J K를 문장 단위로 따로 뒀다(`selectSolo` · `followUnit` · `goToUnit`).
- **용지 위 경고 표시·쪽 번호(v1.0.26, 브랜치 `feat/assign-paper-marks`, Assign 통합 2번의 여섯째 조각)** — Paper에 이미 있던 `warnBlockIds`를 Assign의 Old 칸에도 넘겼다. 경고는 문서 목록에서 읽는다(위쪽 줄의 목록과 같은 자료 — 확인하면 목록을 다시 받으므로 표시도 같이 사라진다). 쪽 번호는 원문 고치기에서는 위쪽 줄에 있었는데 Assign은 위쪽 줄이 이미 차 있어 오른쪽 칸 머리의 아랫줄에 뒀다(내 판단). **넘긴 것**: 머리말·꼬리말 탭의 쪽별 설명 줄. 원문 고치기는 내용이 같은 머리말을 하나만 보이고 "1·3·5구역" 식으로 설명을 붙이지만, Assign은 그 머리말들이 저마다 배정할 줄이라 숨길 수 없다 — 그대로 옮길 수 없고 따로 설계해야 한다. 설계 문서 표에 적었다.
- **여러 문장 한 번에 짝(v1.0.25, 브랜치 `feat/assign-pair-many`, Assign 통합 2번의 다섯째 조각)** — 원문 고치기는 "고르기 켜기 → 문장들 누르기 → Pair 단추"였다. Assign은 **그냥 누르면 바로 맺고, Shift+클릭은 모은다**로 했다(내 판단): 짝은 대부분 두 문장이라 흔한 경우의 누르기를 늘리지 않으려는 것이다. 모을 때는 문장 하나하나만 보고(`getPairPickBlocker`), 한글·영어가 모두 있는지는 맺을 때 본다(`getPairSetBlocker`) — 한글 둘을 먼저 모으고 영어를 나중에 눌러도 되게. 용지 표시는 Paper에 이미 있던 `pickedIds`(Shift로 고른 줄과 같은 표시)를 썼다.
- **한 문장 ↔ 한/영 짝 바꾸기(v1.0.24, 브랜치 `feat/assign-shape-mode`, Assign 통합 2번의 넷째 조각)** — 원문 고치기의 `switchToPair`(합치기 풀기 → 언어 맞추기 → 짝 맺기)를 Assign으로 옮겼다. 전환을 보일지와 못 바꾸는 까닭은 `planShapeMode`, 맞출 언어는 `planPairLanguages`(순수 함수 + 테스트)다. 원문 고치기 쪽 코드는 손대지 않았다 — 3번에서 통째로 걷는다. 배정이 있어도 막지 않는다(내 판단): 두 방향 모두 첫 편집이 합치기·풀기라 서버가 묻고 배정을 풀어 주며, 풀린 뒤의 문장은 미배정이라 언어 바꾸기·짝 맺기가 거절되지 않는다. **찾은 결함**: 확인 창이 다시 보낼 일을 함수로 들고 있어, 묻는 사이에 다시 받은 원문 보기보다 옛 값을 "고치기 전"으로 삼았다 — 고친 뒤 새 줄을 따라가지 못했다(v1.0.21의 세 경로 모두, 혼자 돌린 스모크에서 매번 재현). 다시 보낼 일을 값(`ConfirmedEdit`)으로 두고 확인을 누른 렌더의 함수로 보내게 고쳤다. 그 뒤에도 전체 스모크에서만 같은 자리가 두 번 떨어졌다(기계 부하가 높을 때). 되묻는 409에서는 다시 받지 않게 했고(바뀐 것이 없다 — 확인 창 경로가 평소 경로와 같아진다) 그 뒤 전체 스모크가 두 번 통과했다. **확인하지 못한 것**: 그 간헐 실패의 정확한 순서 — 읽기 응답을 0.9초 늦춘 A/B로는 옛 동작도 통과해 재현하지 못했다. 풀기 단계에는 `focus_unit_id`(합친 문장)를 실어 되돌리면 그 줄로 돌아간다. 스모크의 보류 단계가 드러낸 것: 줄의 정보를 받는 동안 **Hold** 는 켜져 보이지만 눌러도 아무 일이 없다(`runSave`가 조용히 돌아간다) — 화면은 손대지 않았고 스모크에 기다림만 넣었다.
- **오른쪽 칸 세 걸음(v1.0.23, 브랜치 `feat/assign-inspector-steps`, Assign 통합 2번의 셋째 조각)** — 구상 그림의 "1 Shape → 2 Where it goes → 3 Decide"를 넣었다. 그림은 줄 하나에 단추 한 벌(Split · Merge · 언어)이었는데, **문장마다 한 줄**로 바꿨다(내 판단): Assign의 줄은 대부분 한/영 짝이라 "이 줄을 자른다"가 어느 문장인지 정해지지 않는다 — 문장마다 줄을 두면 누를 곳이 곧 대상이다. 할 수 있는 일의 계산은 우클릭 메뉴와 한 벌이다(`buildUnitMenu` · `runUnitAction`으로 묶어 냈다 — 메뉴와 오른쪽 칸이 다른 답을 내지 않게). `One sentence | KO/EN pair` 바꾸기는 다음 조각이다(합치기 풀기 + 언어 맞추기 + 짝 맺기를 한 번에 하는 것이라 따로 본다). 머리의 grid 열을 `minmax(0, 1fr)`로 고쳤다 — 아랫줄의 긴 글이 열을 넓혀 윗줄 끝의 단추가 잘렸다(극단 자료 교훈과 같은 원인).
- **조각 사이 붙이기 단추 · 합친 문장 풀기(v1.0.22, 브랜치 `feat/assign-join-unmerge`, Assign 통합 2번의 둘째 조각)** — 용지 부품(`Paper`)이 두 기능을 이미 지원해서 Assign의 Old 칸에 연결만 했다(`strips.join`, `renderUnitActions`). 틈 단추의 규칙은 순수 함수로 두었다(`planAssignJoin` — 원문 고치기의 `planJoin`에 Assign의 막는 까닭을 더한다). 고른 조각 아래 단추 줄에는 **풀기만** 두었다(내 판단): Assign의 줄은 대부분 한/영 짝이라 짝 풀기까지 두면 줄을 고를 때마다 단추 줄이 붙는다 — 짝 풀기는 우클릭 메뉴에 있고, 오른쪽 칸을 세 걸음으로 바꿀 때 1번(Shape)에 둔다. 되돌리기에서 합치기·풀기도 "단위가 은퇴하는 편집"으로 쳐서 고름을 비운다(`RETIRING_OPS`). 스모크에 `ONLY="이름 조각"`으로 한 단계만 도는 길을 더했다 — 단계를 고칠 때마다 6분을 기다리지 않게(커밋 전에는 전부 돌린다). 스모크의 기다림 하나를 배웠다: 브라우저 안 `fetch`를 `waitForFunction`에 넣으면 저장이 끝나기 전에 통과할 수 있다 — 서버 값은 스크립트 쪽에서 다시 읽으며 기다린다.
- **배정된 문장 고치기 — 묻고 푼다(v1.0.21, 브랜치 `feat/assign-edit-assigned`, Assign 통합 2번의 첫 조각)** — 2번(빠진 도구와 새 오른쪽 칸)은 커서 작은 업데이트로 나눠 올린다. 첫 조각으로 규칙 하나를 맞췄다: 서버는 "단위를 은퇴시키는 편집"만 409 `confirm_required`로 묻고(자르기·합치기·풀기·표·새 Unit) "제자리에서 바꾸는 편집"(언어 → `unit_has_decision`)은 묻지 않고 거절한다. 그래서 메뉴의 막는 까닭을 둘로 갈랐다(`getRetireBlocker` · `getEditBlocker`) — 설계 §3.5의 "배정한 문장을 고칠 때 한 번 묻는다"는 앞의 것에만 해당한다. 짝 맺기·풀기는 서버에 확인 길이 없어 그대로 막았다(내 판단 — 짝 API를 고치는 것은 범위 밖). 확인 창의 글은 원문 고치기의 것을 그대로 쓴다. 남은 조각: 조각 사이 붙이기 단추, 합친 문장 풀기, 한 문장↔짝 바꾸기, 오른쪽 칸 세 걸음, 이미 쓴 New 문서 다듬기, 길 돌리기.
- **Assign 한 단·양 단 보기(v1.0.20, 브랜치 `feat/assign-single-pane`) — "원문 고치기를 Assign에 합치기"의 첫 걸음** — 사용자가 구상 그림(스테이지쇼 네 장)을 보고 "제안한 대로 진행"이라고 했고, 같은 말에 "템플릿에 맞지 않는 Excel·Word·글에서 AI가 새 문서 목록을 읽게"를 더했다. 셋(Assign 통합, Documents 정리, 목록 AI 읽기)을 설계 문서 하나에 적고 여섯 걸음으로 나눴다(`2026-11-15-assign-merge-documents-design.md` §6). 구현 전 검토에서 사용자에게 물을 것은 없었고 설계의 사실 다섯 군데를 고쳤다(§9) — 그중 큰 것: Assign의 되돌리기 줄은 이미 문장 고치기를 함께 싣고 있어 화면이 순서를 따로 기억할 필요가 없다. **1번의 범위를 구상 그림의 설명보다 좁혔다(내 판단)**: 보기만 더하고 **Edit original** 로 가는 길은 하나도 돌리지 않았다 — 한 단 보기에는 아직 그 화면에만 있는 도구(합친 문장 풀기, 한 문장↔짝 바꾸기 등)가 없어 길을 먼저 돌리면 그 도구로 가는 걸음이 는다. 한 단은 Old 문서만 연다(이미 쓴 New 문서는 고칠 수 있게 되는 2번에서). 세로선은 오른쪽 끝에서 놓을 때만 접는다(왼쪽 끝은 "New만 보기"인데 그 보기가 아직 없다). 한 단에서 "못 하는 것"은 구상 때 말한 것보다 적었다 — 추천 카드로 이미 쓴 문장에 잇는 것은 New 칸 없이도 된다. 스테이지쇼 그림과 그 소스는 git 밖(`.agents/`)에 있다.
- **샘플 파일 `samples/`(dev 직접, 앱 동작 변화 없음)** — 화면에 직접 올려 볼 합성 파일을 찾기 어렵다는 사용자 말에 생성기 출력(정답 JSON 제외)을 저장소에 넣었다. 생성기가 같은 입력에 같은 바이트를 내서 사본을 둘 수 있고, `python -m scripts.synthetic_sop`으로 다시 쓰며 `test_samples_match_generator`가 어긋남을 잡는다(사본이 생성기와 몰래 어긋나지 않게).
- **EQUIS 표시를 화면에 — New 원문의 참조 줄과 결과물 B·C(v1.0.19, 브랜치 `feat/equis-on-screens`, REF 문단 (나)와 3단계의 화면 쪽 마무리)** — 서버는 v1.0.18에서 끝나 화면만 했다. **참조 줄**: 표시 하나에 종류 다섯(`readWrittenRefMark` — 번호·이름 어긋남은 서버의 `ref_issue`, EQUIS에 없음·폐기·조회 실패는 `ref.equis`에서 읽는다). 문제없는 줄과 조회 중인 줄에는 아무것도 띄우지 않는다(내 판단 — 사용자 원칙 "시끄럽지 않게". 조회 중 표시를 넣으면 참조 목록이 열릴 때마다 줄줄이 깜박인다). "EQUIS에 없음"은 경고색이 아니라 회색이다(내 판단 — 재구성 중에는 아직 EQUIS에 없는 새 문서를 가리키는 줄이 흔하다. Documents의 같은 표시도 회색). 조회 실패는 회색으로 알린다(내 판단 — 표시가 없으면 "맞다"로 읽힌다). 표시를 누르면 Documents와 같은 정보 창이 뜬다 — `EquisStatus`의 펼친 창(`EquisPopover`)만 꺼내 쓰고, 읽기만 하는 자리는 다시 조회 함수를 넘기지 않게 `onRefresh`를 선택 값으로 바꿨다. 다시 읽기는 남은 조회 수가 줄 때마다 30초를 새로 센다(`useEquisPolling`의 `progress`) — 10개씩 나눠 조회되는 긴 참조 목록이 30초 상한에 걸려 중간에 멈추지 않게. **결과물**: 문서 목록(옛 문서)·To-Be(새 문서) 응답의 `equis`를 B의 노드 id로 잇는다(`mapOutputEquis`). B의 새 문서는 카드마다 반복돼 아이콘만 둔다. A에는 넣지 않았다. B 카드 왼쪽 칸(180px)에서는 긴 표시("Check · Old number, now …")가 말줄임된다 — 폭을 넓히면 EQUIS가 꺼진 화면도 달라져 그대로 두었고 전체는 눌러서 본다. **남은 것(사용자 답 대기)**: "원문 고치기" 입구를 이미 쓴 New 문서용만 남길지, 스테이지쇼를 어디에 쓸지.
- **새 문서에만 있는 참조 줄 — 서버 쪽(v1.0.18, 브랜치 `feat/ref-new-only`, REF 문단 (나)의 셋째 조각)** — 사용자가 화면 작업은 다음 세션에 맡겨 서버와 API 타입만 했다. 출처에 참조 줄이 없는 새 문서 문장은 그 문장의 단위를 옛 문서와 같은 규칙(`read_ref_state`)으로 본다 — 새 문서 쪽에는 확인 절차가 없어 제안도 참조 줄로 친다(내 판단, v1.0.17의 "새 문서 쪽에 절차를 두지 않는다"를 잇는다). 응답은 `ref_issue`의 값을 늘리지 않고 `ref`(번호 + 참조 카드와 같은 `EquisOut`)를 더했다 — 지금 화면이 `ref_issue`를 "번호 아니면 제목"으로 읽어서 새 값을 넣으면 틀린 문구가 뜨고, EQUIS가 모르는 번호·폐기·조회 중은 `EquisOut`에 이미 있다. v1.0.17은 이 목록에서 조회를 걸지 않았는데, 출처 없는 참조 줄은 카드를 거치지 않아 걸 자리가 여기뿐이라 건다. 한 번에 10개까지다(`REF_LOOKUPS_PER_READ`) — 조회가 응답 뒤에 줄지어 돌아 한꺼번에 걸면 뒤쪽이 60초를 넘겨 다음 읽기에 또 걸린다. **화면에는 아직 보이지 않는다**: New 원문 칸이 주의 표시를 출처 표시 줄 안에만 그려서 출처 없는 문장에는 뜨지 않는다. 결과물 화면의 EQUIS 값(3단계의 남은 것)은 서버에 더할 것이 없었다 — 문서 목록과 To-Be 응답이 이미 문서마다 `equis`를 싣는다.
- **경계 확인 서버 쪽 걷기(v1.0.18, 브랜치 `chore/remove-boundary-api`, 워크플로우 B3 나의 끝)** — 화면이 부르지 않는 확인 API 둘과 남은 수·`boundary_confirmed` 응답 칸, 시드·테스트의 `confirm_boundaries`를 없앴다. 열(`units.boundary_confirmed`)과 옛 되돌리기 기록을 돌리는 가지(`_step_edit`의 `BOUNDARY_OPS`)는 남겼다 — 운영 DB의 되돌리기 줄에 옛 확인 기록이 편집과 섞여 있어 지우면 거기서 막힌다. 그 가지는 이제 API로 만들 수 없어 옛 기록을 DB에 직접 넣는 테스트로 지킨다. 화면에 보이는 변화는 없다.

- **REF 문단 (나)의 둘째 조각 — 이미 쓴 새 문서에 이은 참조 줄(v1.0.17, 브랜치 `feat/ref-written-caution`)** — 사용자가 말한 것은 "참조문이 올드에서 뉴로 갔을 때 번호·제목이 어긋나면 작은 주의"라, 새 문서 쪽에 확인 절차를 또 두지 않고 출처가 참조 줄인 새 문장만 견준다(내 판단 — 새 문서 문장에는 번호를 확인할 자리가 따로 없고, 걸음이 느는 쪽이다). 목록의 표시는 서버가 받아 둔 조회 결과로 계산한다(`written._find_ref_issues`, 조회를 걸지 않는다) — 화면의 판정(`readRefAdvice`)과 같은 규칙을 `refs.check_ref_text`에 한 번 더 적었다. REF는 언어가 아니라서 번역 판정에서 뺐다. 올린 새 문서 안에서 출처 없이 홀로 있는 참조 줄은 견주지 않는다(남은 것).
- **Excel 문서 목록 시트(v1.0.16, 브랜치 `feat/excel-documents-sheet`, EQUIS 3단계의 Excel 쪽)** — 계획의 "문서 정보에 정식 이름·지금 판·시행일·소유 부서·EQUIS 링크"를 다섯째 시트로 실었다. 앞의 네 시트(제품 명세 §7.13의 줄 규칙)를 건드리지 않으려고 칸을 끼워 넣지 않고 시트를 더했다(내 판단). 내보내기는 받아 둔 조회 결과만 읽고 조회를 걸지 않는다 — 파일 받기가 느려지거나 웹훅에 기대지 않게. 참조 줄의 새 문장은 이미 C 시트에 문장으로 실린다(v1.0.14~15). 결과물 화면(A·B·C)에 EQUIS 값을 보이는 것은 하지 않았다.
- **REF 문단 (나)의 첫 조각 — 새 문장을 EQUIS에 맞추기(v1.0.15, 브랜치 `feat/ref-new-text`)** — 맞춘 글은 서버가 만든다(`refs.build_ref_text`: 번호로 시작하는 줄은 번호 뒤를 이름으로, 문장 가운데 번호는 번호만). 어긋남 판정은 화면이 그 글과 지금 새 문장(초안 포함)을 견주어 한다 — 사람이 치는 글자마다 조회하지 않고, 번호는 여전히 단위의 글에서만 나온다. 주의는 저장하지 않는다(EQUIS 값이 날마다 바뀔 수 있어 읽을 때 계산). 결과물·Excel에 싣는 것과 올린 새 문서의 참조 줄 검사는 다음 조각이다. EQUIS 표시 받기를 카드에서 화면으로 올려 카드와 결정 칸이 같은 답을 쓴다.
- **REF 문단 (가) 화면(v1.0.14, 같은 브랜치)** — 오른쪽 칸 맨 위의 참조 카드(AI 나누기 제안 카드와 같은 자리·모양), 위쪽 줄의 남은 수, 줄 끝 표시와 `REF?`/`REF` 언어 표시, 우클릭 메뉴 두 항목. 확정을 막는 자리는 `runSave` 하나(↵·그 자리 메뉴·사유 창 뒤 확정이 모두 지난다)와 눌러 잇기(`linkAsSource`)다 — 브라우저 확인에서 그 자리 메뉴로 확정이 새는 것을 보고 옮겼다. 저장 전 고름이 있어도 번호 확인은 되게 했다(보낼 곳을 먼저 고른 사람이 서로 막히지 않게). 이미 확정한 줄은 막지 않는다(전부터 있던 묶음의 줄). 합성 문서 7절에 참조 줄 한 줄을 넣었다(가짜 EQUIS 웹훅이 아는 옛 번호).
- **REF 문단 (가) 서버(브랜치 `feat/ref-units`, EQUIS 2단계)** — 참조 줄을 KO·EN과 같은 자리(`Unit.lang = "ref"`)에 둔다. 제안은 저장하지 않고 읽을 때 글에서 찾는다(줄 맨 앞의 번호만) — 이미 있는 묶음에 바로 적용되고 편집으로 단위가 바뀌어도 채울 것이 없다. 사람의 확인·참조 아님만 `unit_refs`에 남기고, 편집 길(`set_ref`·`clear_ref`)에 얹어 잠금·되돌리기를 그대로 쓴다. 번호는 단위의 글 안에 있는 것만 받는다(자유 검색 창구가 되지 않게). 제안만 있는 단위의 결정을 서버가 막지는 않는다 — 제안은 추측이라 일괄 길까지 멈추면 안 된다(명세 `2026-11-15-ref-paragraph-design.md` §4).
- **경계 확인 화면 걷기(v1.0.13, 브랜치 `feat/remove-boundary-check`, 워크플로우 B3 나의 마지막 화면 쪽)** — 확정 = 확인(v1.0.3)으로 뜻이 없어진 확인 단추·남은 수·**Check the rest**·줄 끝 표시·`↵`/`U`·메뉴 항목을 원문 고치기에서 없앴다. 프런트만 고쳤다: 백엔드의 `units/boundary`·`units/boundary/all`과 `boundary_confirmed` 열, `unchecked_boundaries` 응답 필드는 그대로다(되돌리기 기록에 옛 확인 단계가 남아 있어 `runStep`이 그 단계를 계속 처리한다). 백엔드 정리는 따로 한다. 스모크의 편집기 단계는 확인 대신 고르기·자르기·나누기·되돌리기·이동을 본다. 배치 감사 C7은 원문 고치기의 본문 폭을 배정과 같은 1920으로 본다(v1.0.12부터 배정 화면 틀 안에서 열리므로 — 오갈 때 폭이 바뀌지 않는 쪽을 택했다).
- **Split 화면을 배정 화면 안으로(v1.0.12, 브랜치 `feat/split-inside-assign`, 워크플로우 B3 가의 마지막)** — 남은 Split 전용 일은 이미 쓴 New 문서의 원문 고치기였다. 명세(§4.3)대로 New 칸에 도구를 다시 짓지 않고, 화면 몸통을 컴포넌트(`split-workspace.tsx`)로 옮겨 배정 화면이 주소의 `edit` 값으로 그 자리에 연다. 배정 화면은 살아 있는 채 다른 것을 그릴 뿐이라 고르던 줄·초안이 남고, 돌아올 때 단위·원문을 다시 받는다(브라우저 뒤로 가기로 닫혀도 같게 하려고 닫는 단추가 아니라 주소 값의 변화에 건다). 화면 이동은 이 앱의 이동 버퍼(`nav-buffer`)를 지나므로 저장 안 한 고름이 있으면 지금처럼 묻는다. 앞서 `#warnings` 주소 조각이 사라진 것도 이 버퍼가 경로+쿼리만 넘기기 때문이었다 — 그래서 이번에는 쿼리(`?edit=`)를 썼다. 남은 것: 원문 고치기 안의 경계 확인 걷기(프런트 + `units/boundary` API·시드·시험), EQUIS 2·3단계.
- **떨어진 문장끼리 짝 맺기를 Assign으로(v1.0.11, 브랜치 `feat/assign-pair-pick`, 워크플로우 B3 가)** — Shift+클릭 여럿 고르기에 얹지 않았다: 그건 줄 단위이고 사이의 줄도 함께 담긴다. 메뉴에서 시작하는 "다음에 누르는 문장" 방식으로 했다(쪼개기 화면의 Join with…와 같은 생각). 같은 언어를 눌렀을 때 합치기 규칙의 까닭("이웃한 문장만")이 나와 헷갈려서 짝에 맞는 문구를 따로 뒀다. 스모크의 우클릭 단계가 한 번 실패했는데, 언어를 바꾼 뒤 화면이 줄을 다시 고르기 전에 메뉴를 열어 메뉴가 닫힌 것이라 다시 받기를 기다리게 고쳤다. 남은 Split 전용 도구는 이미 쓴 New 문서의 원문 고치기 하나다.
- **고른 범위로 Unit 만들기를 Assign으로(v1.0.10, 브랜치 `feat/assign-carve`, 워크플로우 B3 가)** — 용지 부품(`Paper`)은 끌어 고르기(`onRangeSelect`)가 있으면 Shift+클릭의 기본 동작을 막지 않게 돼 있었다(Assign은 끌어 고르기가 없다는 전제). Assign에서 둘을 함께 쓰려고 `shiftClickPicks`를 따로 받게 했다 — 쪼개기 화면의 동작은 그대로다. 고른 범위는 오른쪽 칸이 아니라 용지 위 한 줄에 둔다: 줄을 고르지 않아도 보여야 하고 손이 용지에 있기 때문이다. 남은 Split 전용 도구: 떨어진 문장끼리 짝, 이미 쓴 New 문서의 원문 고치기.
- **AI 나누기 제안을 Assign으로(v1.0.9, 브랜치 `feat/assign-ai-split`, 워크플로우 B3 가)** — Assign에는 줄 단위 요청만 있고 적용할 곳이 없어 사실상 쪼개기 화면 전용이었다. 쪼개기 화면의 훅(`useSplitAi`)을 끌어오지 않고 Assign의 편집 길(`editUnits` + 되돌리기 기록)로 적용을 따로 썼다 — 훅의 적용은 기록을 남기지 않아 Assign의 Ctrl+Z와 어긋난다. 조각 미리보기 계산만 모델(`cutSplitPieces`)로 옮겨 두 화면이 함께 쓴다. 처음에는 제안이 와도 표시가 안 떴는데, AI 작업이 끝났을 때 원문 보기를 다시 받지 않아서였다(제안 표시가 거기 실려 온다). 스모크를 AI를 켜고 돌린 것은 이번이 처음이다. 남은 Split 전용 도구: 떨어진 문장끼리 짝, 고른 범위로 Unit, New 원문 고치기.
- **표 행 나누기를 Assign 우클릭 메뉴로(v1.0.8, 브랜치 `feat/assign-table-rows`, 워크플로우 B3 가)** — Assign의 용지에는 표·행 단위의 조각이 따로 없고 칸 문장만 있어, 누른 칸 문장이 든 표(행)를 찾아 그 표의 항목을 문장 항목 아래에 붙였다. 편집 API라 `runUnitEdit`를 그대로 써서 되돌리기 기록에 들어간다 — 되돌리면 단위가 은퇴하므로 자르기처럼 고름을 비운다(안 비우면 없는 단위의 묶음을 불러 404가 났다). 처음에는 다른 행에 배정이 있는 표를 합치려 하면 서버 거절 알림이 떴는데, 메뉴가 미리 잠그고 까닭을 말하게 했다. 남은 Split 전용 도구: 떨어진 문장끼리 짝, 고른 범위로 Unit, AI 문서 전체 나눔, New 원문 고치기.
- **한/영 짝을 Assign 우클릭 메뉴로(v1.0.7, 브랜치 `feat/assign-pairing`, 워크플로우 B3 가)** — 메뉴 줄을 늘리지 않으려고 앞·뒤 방향마다 항목을 하나만 둔다: 같은 언어면 합치기, 한글·영어면 짝 맺기(`assign-context-menu-model`의 `buildJoin`). 묶을 수 있는지는 Split과 같은 `planJoin`이 정한다. 짝 API는 편집 기록과 따로라 Assign의 되돌리기에 넣지 않았다 — 반대 항목이 같은 메뉴에 있다. 남은 Split 전용 도구: 떨어진 문장끼리 짝, 표 행, 고른 범위로 Unit, AI 문서 전체 나눔, New 원문 고치기.
- **배치 감사 맞추기(dev 직접 커밋)** — 극단 자료 시드로 `pw-layout-audit`를 돌려 v1.0.2~v1.0.6의 화면 변경을 확인했다. 실패 5회는 모두 감사 쪽 기대값(조건 줄 수, 줄 끝 단추의 화면)이라 그것만 고쳤다. C13(이어 그리는 끝 표지)은 읽기 전용 Outputs에서 그대로 잰다 — Order는 문서를 하나씩 열어 끝 표지가 나올 만큼 길지 않을 수 있다.
- **누락 의심 경고를 Assign으로(v1.0.6, 브랜치 `feat/assign-warnings`, 워크플로우 B3 가의 첫 조각)** — Split 도구를 한꺼번에 옮기지 않고, 검토 조건에 걸려 모든 사람이 거쳐야 하는 것부터 옮겼다. 경고는 문서 목록 응답(`extraction.warnings`)에 이미 실려 있어 새 API 없이 모았다 — Assign은 Old 문서의 보기만 읽지만 목록에는 New 문서의 경고도 있다. 개요에서 올 때 목록을 바로 여는 주소 조각(`#warnings`)은 넣었다가 뺐다: 화면 전환 뒤 조각이 남지 않아 믿을 수 없었고, 위쪽 줄의 경고 표시만으로 충분하다. 데모 시드에 경고가 없어 스모크로는 못 덮는다(합성 경고를 임시 DB에 넣어 확인). 남은 것: 한/영 짝, 표 행, 고른 범위로 Unit, AI 문서 전체 나눔, New 원문 고치기 → 그 뒤 `/split` 넘기기.
- **네 단계 워크플로우 B4(v1.0.5, 브랜치 `feat/outputs-review`)** — Review 화면의 머리(상태·안내·단추·사유 창)를 `components/review/review-bar.tsx`로 옮겨 Outputs 위에 붙이고 `/review`를 넘겼다. testid를 그대로 둬서 스모크의 검토 시나리오는 주소만 바뀌었다. 명세와 다르게 한 것 셋: 검토자에게 1·3단계를 잠그지 않았다(원본 미리 보기·내려받기처럼 지금 되던 일이 막힌다), 검토 조건 목록을 Outputs에 다시 그리지 않고 Overview 카드로 보냈다(같은 목록을 두 곳에 두지 않는다), 주 버튼은 제목 줄 대신 띠의 오른쪽 끝(1120 폭에서 제목 줄이 모자란다). 스모크의 접힌 출처 단계는 잇기 메뉴가 뜨기 전에 Esc를 눌러 가끔 실패해, 메뉴를 기다린 뒤 누르게 고쳤다. 남은 것: B3 (가) Split 도구 옮기기와 `/split` 넘기기, EQUIS 2단계(REF 문단)·3단계.
- **보낼 곳 추가·삭제(v1.0.4, 브랜치 `feat/assign-destinations`, 워크플로우 B3 다)** — 사용자 결정 "쪼개기·배정 중간에 추가·삭제". 한 줄 쓰기를 따로 짜지 않고 "지금 목록 ± 한 줄"을 `apply_tobe`에 넘겼다 — 번호 중복·부모·문장이 든 자리 검사가 한 벌로 남는다. revision은 묻지 않는다(배정 중에는 다른 저장이 revision을 계속 올려, 물으면 거의 매번 충돌한다). 지울 수 있는지는 화면이 가진 자료로 알 수 없어 To-Be 응답에 문장이 든 자리 수를 더했고, 배정 화면은 To-Be를 저장할 때마다 다시 받는다. 지우기는 명세에 없던 두 번 누르기로 했다 — 문장이 없어도 1단계에서 적은 제목·N/A·단계 제목이 함께 사라진다. 남은 것: B3 (가) Split 도구 옮기기와 `/split` 넘기기, B4, EQUIS 2단계(REF 문단).

## 2026-11-14

- **네 단계 워크플로우 B2 + 확정 = 경계(v1.0.3, 브랜치 `feat/workflow-order-assign`)** — 레일을 마지막 모양(Documents·Assign·Order·Outputs)으로 한 번에 바꿨다. Order 화면은 새로 짜지 않고 Outputs 화면 몸통을 `components/outputs/outputs-workspace.tsx`로 옮겨 `mode`(`outputs`|`order`)로 나눴다 — C의 저장 대기·충돌 되돌리기가 한 벌로 남는다. "확정 = 경계 확인"은 명세(§8)와 다르게 저장 경로마다 표시를 올리지 않고 읽을 때 계산했다(표시 OR 사람 확정 판단): 저장 경로가 여럿이고 되돌리기 스냅숏에 칸을 더해야 해서다. Split 화면은 걷지 않고 `stages.ts`의 `under`로 2단계 아래에 뒀다 — Split에만 있는 도구를 Assign으로 옮기기 전에 주소를 넘기면 그 도구에 갈 길이 없어진다(B1과 같은 이유). 스모크의 번쩍임 검사는 1.3초짜리 표시를 1초 뒤에 읽는 경합이 있어 누르기 전부터 지켜보게 고쳤다. 남은 것: B3 (가) Split 도구 옮기기와 `/split` 넘기기, (다) 보낼 곳 추가·삭제, B4, EQUIS 2단계(REF 문단). 배치 감사와 시스템 설명서는 아직.
- **네 단계 워크플로우 B1(v1.0.2, 브랜치 `feat/workflow-documents-tobe`)** — To-Be 화면을 컴포넌트(`components/tobe/tobe-section.tsx`)로 옮겨 Documents 화면 아래에 붙였다. 처음 설계는 레일만 먼저 묶으려 했지만, 화면이 합쳐지기 전에 주소를 넘기면 그 화면에 갈 길이 없어져서 화면을 합칠 때마다 주소를 넘기는 순서로 바꿨다(명세 §11). 영역 이름은 **To-Be** 를 그대로 뒀다 — 단추·알림이 이미 그 이름으로 가리킨다. 해시 이동만으로는 위 목록이 늦게 채워지며 영역이 밀려나서, 두 목록이 그려진 뒤 스크롤하게 했다. 남은 것: B2(순서·문단번호 화면)와 B3(Split·Assign 합치기)는 레일 번호가 한 번만 더 바뀌게 같은 업데이트로 올린다. 시스템 설명서(`docs/manual/system-walkthrough.html`)와 배치 감사(극단 자료)는 아직.
- **EQUIS 조회 1단계(v1.0.1, 브랜치 `feat/equis-lookup`)** — 번호를 EDW의 EQUIS 문서 표에서 조회해 문서·To-Be 줄에 표시를 붙이고, EQUIS에 있는 문서의 제목을 가장 높은 승인 판의 이름으로 맞춰 잠근다. 조회 창구는 새 웹훅 대신 db-viewer의 `dbv-query`(`table_preview` 조건 조회)를 쓴다(사용자 결정). 판정은 번호별 표에 담지 않고 읽을 때 계산한다 — 같은 번호라도 올린 판에 따라 달라서다. 제목을 맞출 때 revision을 올리지 않고 To-Be 저장은 잠긴 제목을 거절하지 않는다(업로드·저장 직후의 충돌을 피한다). 화면에서는 열을 늘리지 않으려고 표시를 파일 이름 줄 오른쪽 끝에 뒀다(이 화면은 워크플로우 개편에서 다시 짠다) — To-Be는 칸이 좁아 아이콘만. 실제 웹훅·실제 EDW 값은 미검증(가짜 응답만). 사람 이름 칸은 앱이 받는 자리에서 버리는 것으로 확정했다(사용자 결정 — 쿼리에서 칸을 고르게 하는 안은 n8n 워크플로를 다시 임포트해야 해서 접었다). 남은 확인: EDW 표 이름과 EQUIS 주소, EDW 적재 주기, Legacy `contains` 조회의 속도.
- **설계 두 건(사용자 승인 2026-11-14)** — `2026-11-13-equis-lookup-design.md`(EQUIS 1단계)와 `2026-11-14-four-step-workflow-design.md`(문서 / 쪼개기&배정 / 순서·번호 / 결과). 순서는 EQUIS 표시와 워크플로우 개편을 함께, REF 문단과 결과물 연동은 개편 뒤. "배정 확정 = 경계 확인"으로 2026-11-10 결정(경계 확인을 따로 센다)을 뒤집는다.

- **1.0.0 문서 정리(브랜치 `chore/md-tidy` → dev)** — 세션이 무겁다는 피드백으로 1.0.0에 맞춰 md를 정리했다(사용자가 범위를 골랐다). 늘 실리는 양(루트 CLAUDE.md + `@` 불러오기)이 약 1.7만 → 9.6천 토큰: 상태 줄은 이력 대신 버전·배포·검증 상태만, 명령 전체(bash·PowerShell·전제)는 `docs/qa/verification-commands.md`로 옮기고 자주 쓰는 bash만, 운영 표는 제약을 그대로 두고 문장만 압축, Python·설정 규칙은 `backend/CLAUDE.md`·TypeScript·식별자 규칙은 `frontend/CLAUDE.md`가 불러오고 docker·sync 규칙은 필요할 때 읽게. 커밋 때 읽는 PROGRESS·CHANGELOG의 1.0.0 이전 기록은 `docs/history/`로(약 4만 → 1.6천 토큰). 끝난 설계 스냅숏 셋(11-09 피드백 개편·11-11 v0.14 피드백·11-12 용지 표시)은 지웠고 코드가 가리키는 Assign 통합·되돌리기 설계는 남겼다. 앞으로도 유지되게 `rules/common/git.md`에 "정식 업데이트 때 문서 정리"를 더했다(사용자 요청). README 현재 상태 문단도 1.0.0으로.

## 2026-11-14

- **v1.0.0 운영 배포 기록** — 사용자가 사내 GitLab에서 운영(:7777)에 올렸다(그전 v0.10.1). v0.11.0~v0.16.0 항목에도 같은 날짜를 적었다(따로 나가지 않고 함께 들어감, Alembic 0010~0015가 이 배포에서 적용).
- **v1.0.0 정식 업데이트(dev → main)** — 사용자 요청으로 v0.16.1~v0.16.15를 main에 합치고 버전을 1.0.0으로 올렸다(MAJOR — 규칙상 T/F 정식 사용 시작 때 사용자와 정하는 값, 사용자가 정함). CHANGELOG `Unreleased (dev)` 줄들을 v1.0.0 항목 하나로 모으고 설명서 `version` 1.0, CLAUDE.md 상태 줄. 끝난 구현 계획 5개를 문서 규칙대로 지웠고, Assign 되돌리기 설계(`2026-11-13-assign-undo-design.md`)는 코드 주석이 절 번호로 가리키는 살아 있는 계약이라 남겼다. 운영 배포는 사용자가 GitLab에서.
- **dev 정리 검토의 결정 반영(브랜치 `fix/review-decisions` → dev, v0.16.15)** — 리뷰 페이지의 결정 여섯을 사용자가 정했다: ① 결과물 C 순서가 바뀐 문서로의 되돌리기는 거절하고 화면을 다시 받는다 — 단계가 마지막으로 움직인 때(`decision.undo/redo` 기록의 `step_id`, 없으면 `created_at`) 뒤의 `targets.reorder`를 본다(내 판단: 기준 시점, 시험으로 고정), ② Split 다음 조각 단추는 넘어가면 바로(연쇄 `on-after` 걷음), ③ 엮은 문서 미리 보기에 C와 같은 문장 번호(서버 값 그대로, 저장 직후 줄은 다시 받을 때까지 번호 없음 — 내 판단), ④ 거절 알림에 줄 번호와 Can't undo/redo, ⑤ 숨긴 같은 머리말도 하나씩 세기(`readCountedCheck`), ⑥ 1280+AI 도구 줄은 그대로(1440 기준). 설명서 해당 조각을 같이 고쳤다.

## 2026-11-13

- **dev 정리·기획 의도 검토(브랜치 `fix/merge-review` → dev, v0.16.14)** — 남은 브랜치를 dev에 합치고(v0.16.13) 작업 브랜치·워크트리를 모두 지운 뒤, v0.16.1~v0.16.13 의도 약 120개를 영역 넷(Assign·Split·결과물/번호·줄 규칙과 나머지 화면)으로 나눠 코드·시험·화면 그림(1120·1920 × EN·KO × 라이트·다크)과 대조했다. 나중 merge가 앞 의도를 덮은 흔적은 없었고, 어긋남은 한 기능 안의 빈 곳이거나 뒤 기능이 앞 불변식을 놓친 것이었다. 실행으로 다시 확인한 회귀만 고쳤다: Assign 그 자리 메뉴가 함께 골라지는 New 짝 문장을 덮음(v0.16.6 뒤 v0.16.1 의도, `LinkMenu` `cover`), Split 저장 응답이 줄 꺼짐보다 늦으면 접히는 옛 단추 줄이 다시 켜짐(v0.16.11, 고름이 떠난 줄도 `isHeld`), 되돌리기가 `settle_pairs`·번역 쓸기 불변식을 놓침(v0.16.13 — 그 사이 생긴 짝·번역과 어긋나면 409 `undo_conflict`), Assign 도움말 Ctrl+Z, 명세의 낡은 언어 표시 문장. 제품 결정이 필요한 여섯(되돌리기×C 순서, Split 다음 줄 켜짐 때, 엮은 문서 미리 보기 번호, 거절 알림 줄 번호, 숨긴 머리말 경계 수, 1280+AI 도구 줄)은 고치지 않고 리뷰 페이지로 물었다.

- **Assign 되돌리기·다시 하기(브랜치 `feat/assign-undo` → dev, v0.16.13)** — 배정 화면에서 한 판단을 Split처럼 Ctrl+Z로 되돌리고 싶다는 요청. 서버에 판단 이력이 없어 "직전 값을 다시 저장"이 안 되므로, 저장마다 바뀐 행의 앞뒤 스냅숏을 남기는 표 `decision_steps`(Alembic 0015)와 엔진 `app/sop/decision_steps.py`(추적 표 6개 — 판단·새 문장·출처·짝·짝 멤버·AI 제안 채택 열)를 두었다. 판단 저장 길(묶음 저장·비우기·일괄·초기화·같은 글 일괄 확정)은 `undo` 메타가 있을 때만 단계를 남기고, Assign의 자르기·합치기·언어 바꾸기는 Split 편집 기록을 가리키는 단계다. `POST …/decisions/undo`·`redo`는 단계 한쪽이 지금과 같을 때만(revision 빼고) 되쓰고, 그 사이 바뀐 줄·사라진 To-Be 자리·남이 붙인 출처·다시 맺은 짝(유일 제약)이면 409 `undo_conflict`. 화면은 도구 줄 오른쪽 Undo·Redo 아이콘과 Ctrl/⌘+Z·+Shift(입력 칸·층이 열려 있으면 브라우저 몫), 되돌린 줄을 고르고 알림 "Undone: Confirm · OLD-…". 기록은 화면을 연 동안만(세션 키). 내 판단: 덤프 전에 묶음을 잠근다, 되쓴 뒤 단계 두 쪽을 실제 모습으로 바꿔 왕복해도 revision이 뒤로 가지 않게, 1280 EN 도구 줄 한 줄(아이콘 28px). 설계 `docs/superpowers/specs/2026-11-13-assign-undo-design.md`. dev(v0.16.12 결과물 한 벌)와 합칠 때 Alembic 번호가 둘 다 0014라 되돌리기 표를 0015로 옮겼고, 충돌은 import 두 줄뿐이었다 — 칸 제목(`kind=slot_heading`)·번호 열은 스냅숏이 새 문장 표의 모든 열을 담아 그대로 되돌아간다. 설명서 Assign 그림을 되돌리기 아이콘이 든 화면으로 다시 뽑았다.

- **결과물 한 벌 — 언어 축 (4)(브랜치 `feat/outputs-one-set` → dev, v0.16.12)** — 언어 축 (1)~(3) 뒤에도 결과물만 한글판·영어판 두 벌이라 개요의 줄 숫자와 결과물 요약이 어긋나 보이고 같은 의미의 한/영 문장이 두 판에 흩어졌다. 설계(시안을 보고 사용자가 고름 — O1~O13)와 계획 `docs/superpowers/plans/2026-11-13-outputs-one-set.md`(Task 1~15)로, 태스크마다 서브에이전트 구현·검토를 돌렸다. 결과:
  - 계산: 줄 목록 한 곳 `output_rows.build_meaning_rows`를 결과물 A 묶음·B 건수·C 삭제·이동·요약·검토 조건이 함께 쓰고 진행 숫자와 같은 줄임을 시험으로 묶었다. A는 의미 묶음마다 문장 한 줄(번역 줄·`Translated · Added`, `Row`·Remark·`이름 (ID)`), B·요약 한 벌(`No destination`은 처분 기준), C는 칸마다 한 목록. 번호는 칸마다 한 줄로 세고(`number_lines`), O10 기본값(영어 번호·한글 생략)은 `target_placement.arrange_new_targets` 하나가 저장과 AI 분류에 준다. 짝 상대 표시 옮기기와 번역 표시 잠금은 걷었다(깊이·단계 잠금은 그대로). 칸 제목 `slot_heading`/`heading`(Alembic 0014), 검토 조건 `missing_doc_versions`.
  - Excel·화면: 시트 모델 `sheet_model.py` 하나가 Graphite xlsx와 미리보기 JSON을 내고 파일 이름도 서버가 짓는다. 결과물·검토 화면의 판 전환을 걷고 화면 A 7열·미리보기 창을 더했다. C 순서 바꾸기는 바로 반영(FLIP)·한 줄 요청 줄·문서 단위 되돌림·80줄 이어 그리기이고, 순서 저장 응답에 그 문서의 C를 실어 C 전체를 다시 받지 않는다.
  - 실행 중 dev를 두 번 merge 커밋으로 합쳤다 — v0.16.7·v0.16.8(Assign New 칸 엮은 문서를 한 벌 번호·칸 제목 머리 줄로 맞춤)과 v0.16.9~v0.16.11(충돌은 설명서·도움말·고른 곳 라벨·그림 둘, 합친 뒤 칸 머리 출처가 dev 언어 탭에 닿아 여백 8px).
  - 주요 결정(내 판단 — 제품 명세에 "(내 판단 2026-11-13, 결과물 한 벌)"): B도 요약의 줄 처분을 따른다(일부만 판단한 줄은 미배정 노드), AI 분류 제안에도 O10, 칸 제목은 관계 그래프의 끝 노드이고 상태는 출처 판단 중 가장 덜 끝난 것(`apply_slot_heading_status`), 자리 수 배지는 칸 제목 항목을 세지 않음, 32,767자 이어진 줄도 묶음 안 줄로 되풀이, 프런트 번호 미리 세기 사본(`numberLines`), C에 언어 토큰 없음.
  - 검증: 극단 자료 배치·겹침·대비 감사, 새 DB 스모크(합친 뒤 297 PASS), 데모 묶음 4는 61줄·확정 16·26%. 두 설계 문서(언어 축 명세 수정안·결과물 한 벌 설계)는 제품 명세 §6.4·§6.5·§6.7·§7.7·§7.9·§7.13·§7.14·§7.15·§11·§12와 `backend/CLAUDE.md`(번역 잠금·결과물 이중 사용 지점)에 흡수하고 지웠다. 같은 커밋에서 시스템 설명서 Excel 상자, 교훈 `browser-verification.md` 9(Next 16은 폴더마다 `next dev` 하나), 사용 설명서 칸 제목 문장을 맞췄다. 검토 반영: 지운 두 설계의 절 번호를 가리키던 코드 주석 84줄(결과물 한 벌 설계 §4–§9, 언어 축 수정안 §5.2·§5.3·§7 — 제품 명세에서는 다른 절이라 엉뚱한 곳을 가리켰다)을 내용이 들어간 제품 명세 절(§6.5·§6.7·§7.7·§7.9·§7.13·§7.14)로 돌리고, 시스템 설명서 결과물 "피드백 거리"에서 고쳐진 두 줄을 걷었다. 브랜치 전체 검토 반영: 짝 없는 단위가 두 언어 문장의 첫 출처여도 O10을 걸지 않고(짝 id만 양수), 여러 옛 문서가 함께 쓰는 칸 제목의 remark는 옛 묶음 Remark에 싣지 않으며, C 저장 줄은 아직 안 보낸 바뀜이 있으면 이탈 확인(새로 고침·닫기는 브라우저)과 떠난 뒤 알림을 내고, 409·422 뒤 C를 다시 받지 못하면 멈춘 채 다시 시도 안내를 보이며(낡은 C 위에서 보내지 않는다), 순서 저장 5xx는 서버가 저장했을 수 있어 묶음·C를 다시 읽는다. 자료 옮기기가 없어 개발 스택의 기존 Bundle은 번호를 C에서 사람이 고친다(CHANGELOG). 남은 것: AI 분류의 칸 제목 제안(다음 작업), 실제 SOP·모델 미검증.
- **Assign 연결선 꼬리·Split 확인 흐름·실행 취소(브랜치 `feat/link-lines`)** — 사용자 피드백: Old·New 끝이 위아래로 벌어지면 두 칸 사이 좁은 틈(약 30px)에 세로선이 다발로 겹쳐 지저분하다. 실제 화면에 세 안(가까운 것만 선·먼 것은 꼬리 / 레인 / 고른 것만)을 주입해 비교했고 사용자가 꼬리 안을 골랐다 — 높이 차 24px 넘는 이음은 평소 양 끝 12px 꼬리만, 고르거나 올리면 선 전체(`link-route-model` `isFarLink`·`buildLinkStubs`). 레인은 틈이 좁아 4px 간격밖에 안 나와 더 복잡했다. 꼬리가 둥근 끝에서 뚝 끊겨 보인다는 피드백으로 상자 쪽 진하게 → 끝 투명 그라디언트로 바꿨다. Split 틈 Join은 반투명 바탕을 올리자마자 채우고(벌어지기 기다림이 곧 버퍼) 벌어진 뒤 300ms 버퍼를 없애 단추가 약 0.75 → 0.45초에 나온다. Split 경계 확인 흐름도 다시 정함(사용자): 누르면 상태 칩 뒤집힘(확인·확인 취소 모두)과 단추 줄 꺼짐이 함께 시작해 칩이 조금 먼저 끝나고, 줄이 다 꺼지면(276ms) 새 줄(Uncheck)을 켜지 않고 넘어간다 — 넘어갈 곳이 없으면 그때 켠다(`isHeld`), 접히는 줄은 꺼진 채(`gone`, 접히는 동안 새 단추가 비쳤다). 경계 확인을 Ctrl+Z 기록에 넣음(사용자 결정): `UnitEdit` op `boundary`·`check_all`(바뀐 단위만, payload에 unit_ids·confirmed — 열 제약이 없어 리비전 불필요), 되돌리기 응답 `EditStepResult`에 `op`·`boundary_unit_ids`·`confirmed`를 실어 알림이 "Undone: Check boundary · Unit 번호"처럼 말하고 그 Unit으로 돌아간다.

- **Assign 오른쪽 패널 재배치(브랜치 `fix/lang-tag`, v0.16.10)** — 사용자 승인 시안대로 목록(위·스크롤) → 결정 칸(아래 고정, 몸통 52% 상한, 고른 곳만 내부 스크롤)으로. 내 판단: 다른 길 셋(Edit·Hold·Clear)은 결정 칸 머리로 올려 고른 곳 → Remark → Confirm 사이에 끼지 않게(확정 위 Clear 오클릭 방지), Help는 맨 아래 그대로. 사용자 추가 요청으로 목록 클릭 → 결정 칸 그림자 비행(`pick-flight.ts`, transform·opacity만). 배치 감사 R2를 한 줄 Remark 기준으로 고침.

- **언어 탭 색·Assign 탭 위치(브랜치 `fix/lang-tag`, v0.16.9)** — v0.16.8 뒤 사용자 피드백: KO/EN을 색으로도 가르고(KO 파랑 accent·EN 초록, v0.16.6 이전 `--lang-*` 값을 `--lang-{ko,en}-{ink,bg,line}`로 되살림), Assign은 늘 보이는 왼쪽 언어 칸(`langLead`) 대신 Split과 같은 위 테두리 탭(올림·고름·포커스, New 칸 짝은 `data-mate-hover`), 연결선은 토큰이 아니라 New 상자 왼쪽 테두리로, 출처 없음은 inset 대신 상자 바깥 2px 틈의 3px 세로선(`::before`). 탭이 연결 배지·끝 표시와 겹치지 않음을 Old/New 연결 문서에서 재어 확인했고, 대비 감사에 고른 Split 조각 장면을 더했다.
- **작은 화면 개선 묶음(브랜치 `fix/minor-ux`, v0.16.7)** — 사용자 요청 7건 + 추가 2건. 사용자 결정: 언어 표시는 Split은 올림·고름 때만(짝은 하나만 올려도 모두), Assign은 "쪼개기 토큰 재활용"으로 문단 앞에 늘 — v0.16.6에서 언어 막대를 걷어 내자 Assign이 읽기 어려워지고 출처 없는 New가 상자 전체 빨간 테두리가 되며 연결선 끝이 어긋났던 것을 같이 고침. 첫 언어 칩은 마크가 3개 이상인 조각 아래에 붙어 대부분의 조각을 늘 키워서 테두리 위 탭으로 바꿨다. Assign 우클릭 메뉴는 "방향만 맞으면 재구성 가능"이라 배정 묶음을 위에, 편집은 미배정 문장에만(서버 409 `unit_has_decision`), 자르는 선은 Split과 공용(`use-cut-line`·`cut-pop`). Remark는 창(`RemarkModal`) — 최근 Remark는 내가 쓴 것·모든 Bundle(보류 사유는 판단 행에서 작성자가 지워져 이벤트 기록에서 읽음). 이동 대상은 "추천 방식" `Combobox`(멤버인 다른 Bundle To-Be). 배정 실시간 반영은 안 쓴 문서까지(사용자) — 서버 `build_composed_doc`이 결과물 C 계획 함수를 다시 써 칸 순서를 맞추고, 안 쓴 문서 문단은 읽기 전용 미리 보기(이음 대상 아님). 결과물 C 순서 바꾸기 애니메이션·지연·이어 그리기는 결과물 개편(`feat/outputs-one-set`)으로 넘김(사용자). v0.16.8 워크플로 검토(새 시드 전 과정·읽기 전용·비멤버 API·worst 배치·가짜 AI 스모크): 바꾸지 않은 Remark 확인이 미저장 초안을 남기던 것, 다시 읽기 전 연달아 확정하면 엮은 문서 미리 고침이 앞 것을 지우던 것 고침.
- **언어 축 걷어 내기 (1)~(3)(브랜치 `feat/lang-axis` → dev, v0.16.6)** — 사용자 피드백(2026-11-12): 나누고 합치는 일이 중심이어야 하는데 언어 태그가 더 중심처럼 보인다 — 알아야 할 것은 "옛 문장이 어디로 갔고 어떤 변경인가"뿐. 명세 수정안 "언어 축 걷어 내기"(시안을 보고 사용자가 고름, v0.16.12에서 제품 명세에 흡수하고 지움)과 계획 `docs/superpowers/plans/2026-11-13-language-axis.md`(사용자 결정: 한 브랜치에 쌓고 끝에 `dev`에 한 번). 같은 브랜치에서 정식 승인 시스템 이름을 EQUIS로 통일(사용자 결정). 결과: (1) 진행 숫자(`snapshot.load_bundle_progress`, `RowProgress` + 보조 `single_language`)와 검토 요청 조건(`outputs.build_review_facts`, `BundleSnapshot.pair_of`)이 배정 화면 `buildRows`와 같은 줄 기준 한 벌 — 데모 묶음 4가 61줄(5·33·7·16)로 화면과 같다. (2) 쪼개기는 `Join` 하나(`planJoin`, 다른 언어끼리 합치기 허용·풀면 제 언어로), `One sentence | KO/EN pair` 전환, 용지 언어 막대·`LangMark`·`--lang-*` 삭제, 이웃 짝은 1:N도 한 카드. (3) 배정은 언어로 막지 않는다(언어가 다르면 코드가 `translated`, 나눔은 같은 언어만), New 짝 함께 고르기, `Write Korean|English`, Remark(새 문장 `remark`, Alembic 0013), 짝의 확정·풀기는 `pair_settle.settle_pairs` 하나가 판단·짝을 쓰는 모든 길 끝에서(`release_unit_ids`, 응답 `pairs_dissolved`), 짝 확정 때 번역 쓸기(`mark_pair_confirmed`). 구현 중 정한 것(내 판단, 명세 본문에 "(내 판단 2026-11-13, 언어 축)"): `One sentence`는 이어진 짝만·같은 짝 안 틈엔 `Join` 없음, New 칸 카드는 1:1만(API에 짝 id 없음), 문장 언어는 `neutral` 금지·비우면 지금 값, `release_unit_ids`는 이 묶음 옛 단위만, 처분이 갈린 단위의 사람 짝은 409 `pair_fates_differ`·제안 짝은 건너뜀, AI 번역은 이미 쓴 언어를 건너뜀, Ctrl로 뗀 짝 문장은 다시 붙지 않음, Mark as new는 묶음 저장(기록 `group.confirm`). 최종 전체 검토 뒤 한 번 고침(판단 뒤 맺는 짝·AI 번역 겹침·다른 언어 단추). 제품 명세 §6.4·§6.5·§6.7·§7.4·§7.5·§7.7·§7.9·§7.15와 `backend/CLAUDE.md`(줄 기준 숫자·짝의 운명)에 흡수. 가짜 AI로 처음 돈 스모크의 AI 나눔 단계는 고른 줄 가정만 고쳤다(제품 무관). 남은 것: (4) 결과물·번호 — 결과물·검토 화면은 판 전환·언어별 요약·Excel이 남아 개요 숫자와 다르게 보여 운영(`main`)에는 (4) 뒤에 올린다. Postgres에서 진행 숫자 질의는 돌려 보지 않았다(sqlite만).

## 2026-11-12

- **용지 표시·상태 칩·필터 접기(브랜치 `feat/paper-marks-impl`, v0.16.5)** — 사용자 요청: 탭의 번호·한영·보류가 크고 안 어울리며 같은 뜻이 화면마다 다름. HTML 시안으로 정함(명세 `docs/superpowers/specs/2026-11-12-paper-marks-filter-fold-design.md`) — 정보는 용지 왼쪽에만: `StripLead`(절 번호 칸 + 3px 언어 막대, 툴팁·sr-only), 보류는 글 첫머리 ON HOLD 칩, 한/영 짝은 한 카드 + 이어 붙은 두 색 막대(P2, 짝 강조는 카드 바깥 한 테두리). 문장 앞 절 번호는 표시만 숨긴다(`getHiddenPrefixLength` — 번호뿐인 단위·번호 안 나눌 선은 숨기지 않음), New 칸도 같은 앞머리. Unit 상태는 알약 대신 `UnitStatusChip`·`FilterChip` 한 벌(mono, CSS 대문자), 언어 이름표는 `LangMark` 하나로 묶음 목록·개요·Assign·관리 표까지. Assign 첫 진입은 All, 상태 필터를 걸면 스냅숏 기준으로 맞음 제 모양·곁 한 줄 판·먼 구간 "N more" 묶음(`paper-fold-model.ts`), 고른 Unit과 짝은 저절로 엿보기, 맞음이 없는 문서는 빈 상태 + 바로 가기. 옛 `.strip-tab*`·`--tab-*` 삭제. 감사에서: 한 줄 판 글은 명세 `--ink-4`가 4.2:1이라 `--ink-3`, 극단 자료 R8(1120 Split 긴 문단 글 폭)이 번호 칸만 46px로 막으면 333px(기준 340)라 앞머리 전체를 옛 탭과 같은 46px로 막고(341px) 말줄임 번호는 툴팁에 전체, `.lmark` 글줄 안 `vertical-align: middle`. 대비 감사에 필터 접기 장면 둘. 설명서 글과 그림(앱 18장·시스템 38장) 갱신. 마지막 전체 검토 반영: 접힌 묶음 안의 고른 Unit은 그것만 엿보기로 꺼내고 앞뒤는 제 묶음으로 남겨(`buildFoldPlan`, 접기 범위도 모델의 `memberKeys`로) 고른 뒤 Collapse가 먹히고 큰 묶음을 통째로 펼치지 않는다. 한 줄 판의 표는 "Table", 절 머리 한 줄 판은 번호를 앞머리에 남기고 글에서는 뺀다, 표·그림 보류 칩, New 절 머리는 앞머리가 번호를 보일 때만 번호를 뺀다.
- **화면 검토 반영 11~14/14 (브랜치 `fix/screen-review` → dev, v0.16.4)** — 계획 끝. 관리(HR 미설정 503은 단추 줄 위 안내+두 단추 끔+토글 숨김, 하위 탭 선택 CSS는 `.sub` 자신 제외, 관리 Bundle 카드는 구성원 단추를 메타 줄 오른쪽 흐린 단추로·카드 폭 440, 멤버 창 역할 칸 140·삭제 32 아이콘+툴팁, `Modal` 머리 2줄 제한+잘릴 때만 포커스 툴팁·"멤버 — 코드 제목", 역할 행 권한 칩은 실제 줄바꿈을 재 한 줄로 접고 "+N" 툴팁 — 이름·설명이 두 줄인 극단 행이 140px 안에 들려면 한 줄이어야 했다), 공통 부품(끝난 AI 작업 한 줄·진행 수는 성공만 "12 / 14"·다른 멤버 표시는 `Truncate`, 다크 `--scrim` 62%, 도움말 패널 스크롤 그림자, 선택 칸 화살표 평소 .45, dev 전환 칸 로그인 ID+DEV), 계정 권한은 사용자 결정으로 한 줄+"출처 N" 툴팁(D4 기준 44px×권한 수, 337→149px), Documents(정상 상태 Ready·Checked는 아이콘+툴팁, 예외만 글자 알약, 뒤쪽 칸 한 줄, 단추는 아이콘+툴팁 `.row-actions-quiet` — 1440 상태+보조 열 177→105px), To-Be 제목 열 최소 196(영어 1120 넘침), 설명서 그림 다크 밝기 .85·그림 56장 다시 뽑기. 도중에 dev v0.16.2·v0.16.3을 합쳤다(충돌은 이 파일만). 스모크 baseline의 HR 단계·계정 출처 단언과 SOP의 Documents 읽기를 새 표시에 맞췄다. 전체 감사를 처음으로 en까지 돌려 영어에서만 나던 A1·A4·A11을 잡았다(그동안 LANGS 기본이 ko라 못 봤다). WIDTHS로 모든 폭을 강제하면 한 폭 전용 항목이 빨갛게 되는 것은 감사 설계상 그대로 둔다. 검토에서 찍지 못했던 역할 편집 창은 새 문제 없음.
- **화면 다듬기 묶음(브랜치 `fix/ui-tweaks` → dev, v0.16.3)** — 사용자 요청 여러 건. 로고는 22px에서 6줄 막대가 뭉개져 시안 셋 중 4줄·굵은 막대(쪼갠 조각·뚫는 화살 뜻 유지)로. 툴팁은 아래에 두면 포인터가 가려 `Tooltip`·`useDelegatedTip` 기본을 위로(`data-tip-side="top"`은 기본이 되어 지움). 고른 조각 곁 틈의 450ms 지연(두 번 눌러 나눌 자리의 둘째 클릭이 밀린 자리에 떨어지지 않게 둔 것)을 없애고, 대신 Paper가 첫 누름 때 조각 높이를 적어 두었다가 둘째 클릭을 밀린 만큼 되돌려 읽는다(40px 밀려도 같은 글자에서 나뉨을 확인). Split 단추 줄은 묶음이 바뀌면 CSS 브라운관 꺼짐(`crt-off`) 뒤 새 묶음 켜짐 — 확인 뒤 다음 Unit으로 넘어가면 접히는 옛 줄(inert)은 꺼진 채, 새로 붙는 줄은 1.5초 안이면 꺼짐 시간만큼 기다렸다 켜진다(모듈 시각 `lastTurnOffAt`), 움직임 줄이기에서는 animationend가 반드시 오게 1ms. Assign: 다른 언어 New 문장은 토스트 대신 미리 비활성, 출처 칩 갈매기는 Old 배지와 같은 방식(LinkLines가 data-dir), 진해진 선 양 끝 `data-link-hot`, AI 이음은 `LinkPair.ai`로 선·칩 보라(사용자). 설명서 그림은 로고가 바뀌어 전부 다시 뽑았다.

- **Split 틈 선·짝 간격·합치기 버퍼(브랜치 `feat/split-assign-visuals` → dev, v0.16.2)** — 사용자 요청: 틈에 그어지는 선이 거의 안 보임, 고른 조각 곁 간격이 경우마다 다름, 합치기 단추는 더 늦게·더 넓은 자리에서·머무는 동안 쉬머. 선은 1px 옅은 점선 → 2px 실선(강조색 70%, 못 합침은 회색 끊은 선). 간격은 묶음 1~5에서 경우별로 재 보니 그림·표·일반 문장은 위아래 12px로 같고 이웃한 한/영 짝만 고른 쪽 바깥만 벌어졌다 — 짝을 한 카드로 보고 위아래를 같이 벌린다(`selectedBlock`, Assign Old 용지에도 같이). 올림 자리는 실제로 위 조각 쪽 5px+틈 4px뿐이었다(다음 조각이 `::before`를 덮음) — 틈을 z-index 1로 올리고 위아래 조각 안쪽 10px(글줄 간격 안이라 글자·끝 아이콘 밖)까지 24px. 넓힌 만큼 스쳐도 오래 머물러 최소 머묾을 160 → 300ms로 올려 스쳐 열리는 빠르기를 예전(초당 약 56px)과 비슷한 60~80px로 맞췄고(초당 40~220px로 지나가며 잼), 틈이 벌어진 뒤 쉬머 300ms가 한 번 훑고 선·단추가 나온다(단추 약 0.75초, 움직임 줄이기면 쉬머 없이). 합치기 단추가 있는 틈에만.
- **Assign 연결선 색·끝(같은 브랜치)** — 사용자 요청: 연결선을 더 눈에 띄게, 시안 먼저. 실제 화면에 CSS를 주입해 찍은 시안 셋(청록 진하게·강조 파랑·선명한 청록+맞은편 청록) 중 사용자가 B(배지·출처 칩과 같은 강조 파랑, 쉼 38%·올림 100%, 1.5/2.25px)를 골랐고, 끝은 칩을 찌르지 않고 출처 칩 높이에서 문단 상자 바깥에, 끝 점 없이(사용자). Old 쪽도 같은 모양으로 배지 높이의 조각 오른쪽 테두리에서 나가게 했다(내 판단 — 선이 배지를 지나 상자 테두리를 넘지 않게). 칩 사이로 꺾어 들어가던 길(`link-route-model`)은 S자 하나로 줄었고 `--link-line` 토큰을 지웠다. 설명서 Assign 그림 6장(짝 간격 변화 포함)만 다시 뽑았다 — 나머지는 시각·번호 잡음이라 되돌림.
- **화면 검토 반영 6~10/14 (브랜치 `fix/screen-review` → dev, v0.16.1)** — Assign(그 자리 메뉴를 줄 상자 기준 순수 함수 `placeLinkMenu`로 — 이은 두 줄을 덮지 않고, 화면보다 긴 줄에서는 누른 y 근처로 화면 안에, 패널 `clamp(280px,24vw,420px)`·Assign만 `--page-max-desk` 1920, 도구 줄은 1200px 미만에서 오른쪽 단추를 아이콘+툴팁으로 줄여 AI 켠 1440에서도 한 줄, 트리 코드 말줄임은 키보드 포커스에도 전체 글 `Truncate revealOnFocus`, 사유 칸 textarea), R8 사용자 결정(1280 미만 Split 문서 목록 232→216px — 긴 문단 326→342px, 기준 340 유지), 개요(장비 SOP 칸 안내 묶기 `groupNotices`·검토 요청 단추를 위로, 빈 Bundle 중립 한 줄, 되돌림 사유 흐림+더 보기), 없는 주소 화면(`not-found.tsx`)과 못 여는 Bundle(여섯 단계 화면 `BundleLoadError`, 403·404 판정 `isBundleUnavailable` 하나를 셸·상단 바가 같이 써 레일·뒤로를 숨김 — 일시 500은 그대로), 검토 화면 되돌림 쪽지(1280 이상 오른쪽 열), Bundle 카드 뼈대·이름 없음·경로→폭 `getPageWidth`(목록 화면 1600). 가짜 AI를 켠 backend에서 Assign 도구 줄을 따로 쟀다(AI 메뉴가 더해져 1440 60px → 아이콘 축소로 해결). 도중에 dev(v0.15.2 Split 틈·조각 단추 줄, v0.16.0 릴리스)를 두 번 합쳤다. 최종 검토로 카드 meta가 auto 여백 둘 사이에 뜨던 것·To-Be 비멤버 출구 없음·메뉴 화면 밖 등 6건을 고쳤다. 감사 F1은 AI 메뉴가 없으면 SKIP. Task 11~14는 다음 세션.
  - SOP 스모크 Split 합치기 되돌리기 시간 초과는 스모크 경합이었다 — 나눈 뒤 고른 조각 아래 단추 줄(`Collapse appear`)이 펼쳐지며 아래 틈을 33px 밀어 160ms 머묾 전에 포인터 밑에서 빠졌다(origin/dev 코드에서도 4번 중 1번 실패, 이 브랜치는 4/4). 제품은 그대로 두고 스모크가 단추 줄이 다 펼쳐진 뒤 틈에 올리게 했다.
- **v0.16.0 정식 업데이트(dev → main)** — 사용자 요청으로 v0.15.1~v0.15.2를 main에 합쳤다. CHANGELOG `Unreleased (dev)` 줄들을 릴리스 항목 하나로 모으고 설명서 `version` 0.16. 화면 검토 계획(`2026-11-12-screen-review-fixes.md`)은 Task 6~14가 `fix/screen-review`에서 진행 중이라 남겼다. 운영 배포는 사용자가 GitLab에서.
- **Split 틈·조각 다듬기(브랜치 `fix/split-gap-hit` → dev, v0.15.2)** — 사용자 피드백 네 차례. 합치기 단추가 다시 가운데였던 것은 5c 탭 커밋(91ddb62)이 v0.14 피드백 8번(글 시작 x)을 되돌린 회귀 — 위아래 탭 중 넓은 폭 + `--pg-pad-l`로 되돌렸다. 조각 빈 곳·탭 누르기로 고르기(표 안 칸 여백은 표 전체를 고르지 않음), 틈은 160ms 머문 뒤 벌어지고 가운데 점선이 느리게-빠르게-느리게 차다 느려질 즈음 단추가 튀어나온다(`--ease-pop`, 숨은 단추는 나타날 때까지 pointer-events 없음 — 글 첫머리를 누르다 보이지 않는 합치기를 누르지 않게). 언어가 달라 못 합치는 틈은 짝 지을 수 있으면 보라색 짝 짓기(`canPair`, 우클릭 메뉴와 같은 규칙). 문장 끝 ↵를 없애고 고른 조각 아래 단추 줄을 접기·펼치기로(사용자 지시: 상자가 늘어 아래를 밀어 내림, `Collapse appear`·접히는 동안 inert, 윤곽은 전환 동안 프레임마다 다시 잼). 합치기 풀기는 새 편집 `unmerge` — 적용 중인 합치기가 만든 단위가 그대로일 때 은퇴한 원래 단위를 같은 ID로 되살린다(되돌리기와 같은 `_write_change`, 언어·칸 묶음은 지금 값을 따르고 짝은 되살리지 않음). 독립 검토(렌즈 3 + 반박 검증)로 R31 언어 검사가 은퇴·되살리는 단위에도 걸려 확인 없이 409가 나던 것 등 6건을 고쳤다. 설명서 그림 56장은 v0.15.1 화면 검토 뒤 다시 뽑지 않았던 것까지 맞췄다. 실제 다른 깊이 탭이 이웃한 틈은 합성 자료에 없어 화면으로는 못 봤다.
- **화면 검토 반영 1~5/14 (브랜치 `fix/screen-review` → dev, v0.15.1)** — 극단 자료 시드(`seed_sop_worst.py`, W1~W7·light 36 = 43 묶음)와 배치 감사(`pw-layout-audit.mjs`)를 저장소에 넣고, 관리 목록·History(`.clamp-2`·`ClampText`, 감사 A8은 요약 칸까지 제한해야 56 이하), To-Be(상위 SOP 160px·N/A 칸 360px 단), Split(넓은 표는 조각만 가로 스크롤·빈 패널은 진행 요약·도움말 기본 접힘), 결과물 A·B·C(A 고정 배치·6줄+펼치기, B 가운데 말줄임·"N개 더", C 단추는 줄 사이 홈이 4px라 계획의 겹쳐 그리기가 불가능해 글 흐름 안에 늘 흐리게 `.row-actions-quiet`)를 고쳤다. 최종 검토에서 가운데 정렬과 Split 표 칸 폭이 다른 화면으로 새는 것을 `.dl-table`·`.split-desk`로 가뒀다. R8(Split 1120 긴 문단 글 폭)은 처방대로 해도 326px로 기준 340에 못 미쳐 임계값을 그대로 두고 사용자 결정을 기다린다. Task 6~14는 다음 세션.

- **전 화면 검토와 반영 계획(문서만, 브랜치 `dev`)** — 사용자 요청으로 보통·극단 자료 두 벌(별도 sqlite)에서 201장면을 찍어 45건을 찾았다. 극단 자료에서만 무너지는 표 7곳의 원인은 하나(긴 글이 옆 칸 폭을 빼앗음)였고, 처방 20건을 화면에 주입해 재 보니 5건이 틀려 고쳤다. 사용자 결정: 전부 수용, Documents 줄 끝 단추는 호버 전용이 아니라 늘 흐리게·정상 상태 알약은 아이콘만. 내 판단: 목록 화면 1600·Assign 1920, 빈 Assign 패널은 접지 않음. 계획 `docs/superpowers/plans/2026-11-12-screen-review-fixes.md`(작업 14개, 구현 전), 교훈 `docs/lessons/ui-review.md`, 디자인 기초 §11·§15 갱신.

## 2026-11-11

- **v0.15.0 정식 업데이트(dev → main)** — 사용자 요청으로 v0.14.1~v0.14.4를 main에 합쳤다. CHANGELOG `Unreleased (dev)` 줄들을 릴리스 항목 하나로 모으고 설명서 `version` 0.15, 끝난 구현 계획 `2026-11-11-v014-feedback.md`는 지웠다(명세는 남김). 운영 배포는 사용자가 GitLab에서.
- **Assign 연결선 길·배지 정리(`feat/assign-link-routing`, v0.14.4)** — 사용자 요청: 배지를 더 모서리로, 열린 문서면 아이콘만·다른 문서면 옅은 번호, New는 왼쪽 탭으로 되돌리고 출처 칩은 본문 위, 선은 본문을 가리지 않게. 시안(HTML) 세 번을 거쳐 정한 길: 위아래 이동은 두 칸 사이 띠에서만, 맨 왼쪽 칩은 옆에서(번호 탭이 조금 가려도 된다 — 사용자), 나머지는 Old 배지가 위면 문단 위 틈·아래면 칩 줄 아래 틈으로 들어와 칩 사이 10px에서 꺾어 칩 왼쪽으로. 경로는 `link-route-model.ts` 순수 함수로 시험. 내 판단: 출처 셋까지는 모두, 넷부터 둘 + `+N`(셋에서 `+1`은 자리를 못 아낀다), 칩 글자는 기존 Old Unit 번호 그대로, 끝 표시와 배지가 한 줄 조각에 겹치면 높이 56px.
- **Assign 연결 표시 정리(`fix/tab-width`, v0.14.3, 사용자 요청 21번)** — 간 곳 줄·연결 배지의 `→` 글자 화살표를 아이콘/갈매기로, 배지는 `.strip-foot`(글과 같은 흐름)의 오른쪽 아래로, New 미리보기는 `.pg[data-mirror]`로 Old 종이 조각 거울판(탭 오른쪽·출처 칩 왼쪽 아래, 짝 괄호·`getTabWidths` 재사용). `.ptag` 대신 `data-lang`(스모크 갱신). 설명서 글만 고쳤고 그림은 다시 뽑지 않았다.
- **절 탭 폭 규칙(브랜치 `fix/tab-width`, v0.14.3)** — 사용자 요청: 짝 카드의 두 탭 폭이 달랐고 번호 없는 조각은 1단 폭으로 튀었다. `getTabWidths`(strip-pill-model)로 부분 안 문서 순서 규칙을 모았다: 번호 없는 줄은 직전 줄 폭, 부분의 첫 줄은 1단 폭, 짝은 위 줄 폭(번호 글자도 위 줄만 보이므로, 내 판단). 같은 브랜치에서 문장 끝 확인 단추는 ↵ 화살표만, 폭이 넓어지는 호버 단추는 `--morph-delay`(180ms) 뒤에 펼침(색 먼저, 돌아갈 때·포커스는 바로, 겹침 감사 대기 950ms로).
- **v0.14 피드백 21건 반영(브랜치 `feat/v014-feedback`, v0.14.2)** — 사용자 첫 피드백 뒤 시안(HTML)을 보고 승인해 착수. 결과: Documents(번갈아 그림·단추 묶음·Select 고정 폭·경고 칩), To-Be 목록 단위 `Upload written`(New 업로드를 Documents에서 옮김 — 서버에 기존 줄에 붙이는 길이 없어 줄별 단추 대신 목록 단추 하나, API 불변), Split(조각 간격·짝 괄호·우클릭 메뉴 `split-menu-model`·문장 단위 AI 나누기와 결과 탭·언어 경고 `findLangMismatch`·오른쪽 칸 폭), Assign(`PartTabs` 공유·항상 두 칸·연결 배지 방향 `getLinkDirection`), 강조 글꼴 Paperlogy(Gmarket → IBM Plex Sans KR → 사용자 재결정으로 Paperlogy 600, OFL·한글 11,172자 확인), 영어 먼저 번갈아 문서 자동 짝(두 방향 시험 뒤 번역 짝이 많은 쪽, 동점은 문서 전체 우세 순서). 주요 결정: 절 번호 표시는 세 번 바꿨다 — 오른쪽 필(5a) → 문장 앞 왼쪽 고정 칸에 한 번만(5b) → 블록 왼쪽 탭(5c, 폭은 절 깊이로만·언어 색·보류 사선 줄무늬)이 최종. 우클릭 AI 나누기는 백엔드와 같은 규칙(`isAiSplitKind`)으로 문장·칸 문장만. 최종 검토에서 표 조각 절 깊이·탭 그림자 잘림·보류 탭 흐림을 고쳤고 사용 설명서·디자인 기초·명세를 맞췄다. 설명서 그림 전부 다시 뽑음. 합성 자료·가짜 AI만 검증, 운영 미배포.
- **러너 런북 CI 변수 단계·남은 옛 경로(브랜치 `dev`)** — 사용자 지적: 1절 CI 변수가 설명뿐이고 9-1에는 `SOP_DEV_DEPLOY_DIR` 단계가 없었다. 1절 5를 Settings → CI/CD → Variables 화면 값 표로, 9-1에 변수 단계를 더했다(Protect 켬 — 브랜치가 보호돼야 변수가 Job에 온다). 러너 설정 폴더는 `/data/home_<계정>/gitlab-runner/sop-archivist`(사용자 결정), 포트 확인은 sudo 없는 `ss`. 트러블슈팅 "does not exist" 행은 기본값 경로가 찍히면 변수 누락이라는 원인을 앞에 두었고, `ci/deploy.sh` 가드 문구는 스택의 변수 이름(`DEPLOY_DIR_VAR`)과 새 예시 경로를 쓴다(내 판단: 개발 Job 오류가 `SOP_DEPLOY_DIR`을 가리키지 않게).
- **배포 폴더를 실제 서버 경로로(문서만, 브랜치 `dev`)** — 사용자가 서버에 배포 폴더를 계정 홈 아래(`/data/home_<계정>/deployments/sop-archivist`)에 만들고 GitLab CI 변수도 그 값으로 두었다. 런북·셋업·백업·db-viewer·CLAUDE.md의 `/data/deployments/…`를 그 경로로 바꾸고, CI 변수를 "선택"에서 "필수"로, 폴더 만들기에서 `sudo`를 뺐다. 공개 저장소라 계정 이름은 `<계정>` 플레이스홀더(사용자 결정), `ci/deploy.sh` 기본값은 그대로. 개발 폴더는 같은 곳의 `sop-archivist-dev`로 적었다(내 판단). 아래 db-viewer 항목의 "`/data/deployments` root `0700`이라 `sudo`" 남은 일은 이것으로 풀렸다.
- **개발 스택·버전 규칙·개발 로그인(브랜치 `dev`, v0.14.1)** — 사용자 요청: "개발은 배포 자체가 빠르게", bpm처럼 같은 서버 다른 포트(4444, 사용자 결정)에 `dev` 브랜치를 쭉 올리고 확인 뒤 `main`. 사용자 결정: 개발 배포는 테스트를 기다리지 않는다, 버전은 dev 업데이트마다 PATCH·main 정식 업데이트마다 MINOR, 개발 로그인은 Keycloak 없이 사람을 골라 그 사람 권한으로, 커밋·푸시는 GitHub에만. 내 판단: MAJOR 1.0.0은 T/F 정식 사용 시작, dev PATCH는 푸시 한 번에 하나·태그 없음·CHANGELOG `Unreleased (dev)`에 모았다가 MINOR 때 합침, 개발 스택은 백업 사이드카 없음, 스택마다 배포 폴더 변수를 따로(`SOP_DEV_DEPLOY_DIR` — 프로젝트 변수 하나가 두 Job에 걸려도 개발이 운영 폴더로 못 가게)·`.env` 포트/별칭 대조로 다른 스택 `.env` 거절, 개발 로그인은 검색어가 없으면 로컬 5명·있으면 디렉터리 전체 순위. **미룬 것**: Keycloak 장애 때 AD(LDAP) 로그인 — bpm에서 시험 포함 약 1,900줄이라 다음 세션. **미검증**: 러너 개발 폴더 마운트·첫 `deploy-dev`·:4444 접속(서버 준비는 사용자, `gitlab-runner.md` 9-1).
- **backend 시험 병렬화(브랜치 `dev`)** — 러너에서 15~20분, 로컬 9분 43초. 상위 40개 합이 120초뿐이고 나머지는 0.3~1초짜리 2000여 개가 DB 파일 하나를 쓰며 차례로 도는 구조라 pytest-xdist로 나눴다(작업자마다 `test_sopa_gwN.db`, 다른 시험은 이미 tmp_path). 로컬 2분 38초. CI는 메모리 여유로 작업자 4개 상한(내 판단).
- **GitLab 러너 시험 흔들림 — 워커 취소 시험(시험만, 버전 그대로)** — v0.14.0 배포 파이프라인에서 `test_worker_loop_stops_cleanly_on_cancel`이 실패했다(로컬은 늘 통과). 동시 상한 4라 워커가 작업을 띄우자마자 다음 꺼내기(DB 호출)에 들어가, 느린 러너에서는 취소가 그 도중에 떨어진 것으로 본다(추정, 로컬 재현 못 함). 사용자 제안대로 그 시험만 상한을 1로 고정해 두 번째 꺼내기를 없앴다 — 제품 코드는 그대로.
- **v0.14.0 — AI 작업 상태·번호 생략/노트·한/영 New 짝 시드·겹침(브랜치 `feat/round4`)** — v0.13.0 직후 사용자 요청 넷. 사용자 결정: AI 상태는 상단 바 공통 표시 + 목록 + 알림, 생략·노트 줄은 번호를 건너뛰고 노트는 기울임, 지정은 결과물 C에서만, 번호는 언어판마다 세되 한/영 짝은 하나. 내 판단(뒤집을 수 있다): 알림은 내가 요청한 것만(남의 실패는 배지·목록에), 24시간 안에 아무 일도 없으면 표시를 숨김, Cancel·Retry는 응답에 역할이 없어 내 요청에만, "오래 걸림"은 3분(추정), 요청을 묶으려고 `ai_jobs.request_id`(uuid) 추가, 짝 상대의 표시는 서버가 맞춘다(두 쪽을 다른 값으로 바꾸면 422), 다른 칸으로 옮겨도 표시는 남고 깊이만 0, 표시 고르기는 떠 있는 메뉴 대신 호버로 보이는 세 칸 단추(덮지 않게 — C 줄 오른쪽 자리가 넓어짐). 시드 확인 중 한/영 New 짝이 추천 카드 둘로 갈리는 버그를 찾아 고쳤다. 겹침은 사용자가 "보고만 하지 말고 고쳐라"라고 해서 전 화면을 훑어 고치고 다시 잴 수 있게 `pw-overlap-audit.mjs`를 남겼다. 리뷰에서 3초 폴링에 맞는 인덱스, 실행 중 요청이 100개 상한에 밀려나는 것, 알림이 목록을 덮는 것을 고쳤다. **남은 것**: 글자 유사도 대체 기준(0.2)이 낮아 새 WI-05 한국어 문장이 무관한 한국어 Old 줄의 첫 추천으로도 뜬다(합성 기준값이라 실제 모델 시험 뒤 정한다), 저장된 줄은 다시 열면 추천 카드에 고른 표시가 없다(지금 설계), 동시에 100개 넘게 도는 요청은 목록에 다 안 실린다, Split 실사용 피드백은 아직 없음.

## 2026-11-10

- **v0.13.0 — Assign 3차 피드백 + Split 부품 전파(브랜치 `feat/assign-round3`)** — 계획 세션에서 사용자와 정한 9항목을 작업 묶음 A~F로 나눠 구현했다(backend는 별도 워크트리에서 병렬). 뿌리 원인: 인스펙터 넘침은 Split에서 고친 것과 같은 격자 열 버그, 추천 고른 표시는 짝 대상 ID를 더한 집합과 비교하던 것. 사용자 결정: 초기화는 문서·Bundle 전체 둘 다 + 확인 창, 번호는 칸 고정 자리 + 들여쓰기 깊이, 추천은 2단계 유지 + 그 자리 메뉴, 다른 화면 적용은 넷 다. 내 판단(뒤집을 수 있다): 칸 번호는 도메인 문서 S1–S7 계층 그대로(`procedures.procedure` = 6.1, 사용자가 예로 든 "Procedure = 5"와 다르다), 번호는 판(KO/EN)마다 세고 번역은 출처 깊이를 따른다(한 판에만 있는 줄이 있으면 두 판 번호가 어긋날 수 있다), 이미 쓴 New 문서(입구 2)는 번호를 새로 매기지 않아 Assign New 쪽에는 번호가 없다, 초기화 미리 세기는 같은 길을 돌리고 되돌리는 `dry_run`, 호버 강조는 Old 종이를 다시 그리지 않게 DOM 속성으로, 이동 코드 줄은 늘 자리를 잡는다(빈 줄이 남는다), Bundle 이름 옆 연필은 호버 라벨 묶음으로 바꾸지 않았다(고칠 글을 덮는다). **남은 것**: To-Be 문서 지우기·멤버 지우기 단추의 펼친 라벨이 옆 글을 덮는다(보고만), 한/영 New 짝 문장의 추천 표시는 시드에 자료가 없어 단위 시험으로만, 1:1이 아닌 KO/EN 짝(합침·나눔)은 깊이가 따로 간다. Split 실사용 피드백은 아직 오지 않아 반영하지 않았다.

- **v0.12.1 — DOCX 번호·구역 표시 자원 상한** — v0.12.0 푸시 뒤 자동 보안 검토가 짚었다: 번호 시작 값이 무제한이라 글자 번호 형식에서 문단 하나가 수 GB 글이 될 수 있었고, 구역 표시가 머리말 블록마다 구역 수만큼 실렸다. 추출은 한도가 걸린 자식 프로세스라 서버가 죽지는 않지만 파싱 자리(최대 2)를 묶는다. 시작 값·되풀이·`lvlText`·구역 표시 수에 상한을 두고 제곱 조회를 없앴다. 태그는 옮기지 않고 PATCH로 냈다.

- **v0.12.0 — 두 번째 실사용 피드백(브랜치 `feat/split-feedback-round2`)** — 사용자 18항목 + 작업 중 추가 3(도움말 패널·아이콘 툴팁·인스펙터 폭)을 반영했다. 뿌리는 둘이었다: Split 종이가 Unit이 아니라 원본 문단 단위로 그려져 "확인해야 잘리고", 합치기 단추가 그 틈에만 있어 들쭉날쭉했다(서버는 인접·확인을 따지지 않았다 — 화면만 고쳤다). 사용자 결정: 조각은 처음부터 잘려 있고 확인은 표시만, 합치기는 가운데 한 길, Body/Header/Footer는 탭, 나눌 선은 끌기 + 상자는 늦게, AI 나누기는 "일단 고쳐 보고 피드백". 내 판단: 합칠 수 없는 자리는 숨기지 않고 비활성 + 까닭, 머리말 장은 DB 변경 없이 부분 파일 단위(`part_groups`, 같은 내용은 `same_as`), 자동 짝은 AI 없이 번호·숫자·길이 비로 보수적으로("애매하면 맺지 않는다"), AI 나누기 하한 30자, 언어를 바꾸면 짝이 풀리는 동작은 그대로. 자동 번호는 bpm의 지워진 `word-import.ts`(목차 캐시 방식, 제목만)를 확인한 뒤 본문 글머리까지 되도록 `numbering.xml` 해석으로 새로 썼다. **요청과 다르게 된 것**: Documents 줄 단추 열은 가장 긴 라벨 폭을 미리 잡지 않고 100px 고정 + 왼쪽으로 겹쳐 펼친다(폭을 잡으면 1440 창에서 표가 넘쳤다 — 펼치는 동안 옆 경고 칸을 덮는다, 사용자 확인 대기). **남은 것**: 이미 올린 문서는 다시 올려야 반영, 짝 기준값·번호 해석은 합성 자료로만 검증("5분"↔"five minutes"는 짝이 안 맺힌다), `Paper`를 같이 쓰는 Assign도 조각 모양이 됐는데 따로 검토하지 않았다, 다른 탭의 짝으로 건너가기·수천 Unit 성능·1000px 창 넘침 미확인.

- **db-viewer 읽기 전용 연결(운영 서버, 문서만)** — 사용자가 서버에서 `dbviewer_ro`를 발급하고 db-viewer에 소스를 등록했다. **조회 범위는 SOP 원문 표까지 공개, `login_records`만 제외**(사용자 결정). 런북 `docs/deploy/db-viewer-readonly.md`를 겪은 대로 고쳤다: 표 10 → 36개, 3절 SQL은 히어독으로(`psql -c`는 psql 변수를 바꾸지 않는다 — 로컬 postgres 16 컨테이너에서 실패와 성공을 모두 재현), 4절 잠금 바를 열어야 등록 단추가 켜진다, `document_files`는 미리보기 금지(원본 파일이 통째로 내려온다). **남은 것**: 서버 `/data/deployments`가 root `0700`이라 배포 폴더 작업에 `sudo`가 든다(권한을 풀지, 런북에 `sudo`를 적을지 미정), CHANGELOG 배포일(v0.11.0·v0.11.1이 "운영 배포 전"으로 남아 있다).
- **세션 문맥 줄이기 · 시스템 설명서 기준 갱신(문서만, 버전 그대로)** — 세션마다 통째로 실리는 루트 `CLAUDE.md`가 49KB라 대화 압축이 잦았다(사용자 지적). backend·frontend에만 걸리는 구조·체크리스트를 `backend/CLAUDE.md`·`frontend/CLAUDE.md`로 그대로 옮겨(그 폴더 파일을 읽을 때만 실린다) 루트를 25KB로 줄였다 — 내용 삭제 없음, 양쪽에 걸친 체크리스트(권한·env·거절 코드·설명서)와 `rules/` 가져오기는 루트에 남겼다. `docs/manual/system-walkthrough.html`의 기준 표기(v0.8.0)와 운영 배포 상태를 v0.11.1 시점으로 맞췄다(그림은 v0.11.0 때 찍은 것 그대로).
- **v0.11.1 — Assign 한 언어만 잇는 짝 줄(브랜치 `fix/assign-one-language-link`)** — v0.11.0 작업 중 찾은 거절(한/영 짝 줄에서 한 언어만 New 문장에 이으면 422 `hold_required`)을 사용자 결정대로 고쳤다: 있는 언어만 이어 확정하고 그 줄의 짝을 풀어, 판단이 없던 다른 언어 문장을 제 줄로 남긴다(사람이 Deleted+사유나 Hold로 끝낸다). 명세 §6.5의 정상 흐름(두 언어가 함께 이어짐)이 아닌 경우의 대응이다. 서버는 바꾸지 않았다 — 화면이 판단 없는 Unit을 확정 저장에서 빼고(`classify-model` `listLinkLeftovers`) 기존 짝 풀기 API를 새로 읽은 문서 revision으로 부른다. 이미 판단이 있는 다른 언어 Unit은 그대로 함께 싣고 짝도 둔다(풀 이유가 없다). 짝 풀기가 실패해도 이음은 되돌리지 않고 알린다(Split에서 손으로 푼다). 보고서 6.8. 같은 릴리스(v0.11.1)에서 GitLab 러너의 `people-order.test.ts` 시간 시험 실패(300~460ms > 250ms)를 기준 2000ms로 넓혀 풀었다 — 러너 속도에 기대는 기준이었고 제품 코드는 그대로다.
- **v0.11.0 — 전체 검토 반영 · 사용 설명서 · 검토 요청 거두기 · 경계 확인 필수(브랜치 `feat/review-fixes-and-manual`)** — 사용자 요청으로 디자인·워크플로우·편의성을 전체 검토해 보고서(`docs/qa/2026-11-10-design-workflow-convenience-review.md`, 발견 72건, 6절에 반영 범위와 검증)를 쓰고 고칠 것을 일괄 반영한 뒤 설명서를 썼다. 막히는 자리는 대부분 "다음에 무엇을"과 "왜 안 되는지"를 화면이 말하지 않는 곳이었다(문구 없던 거절 27종, 다시 시도 없는 오류 화면, 409 뒤 최신을 안 불러오던 To-Be, 안 보이던 되돌린 사유). **사용 설명서(`/manual`)**는 나중에 챗봇도 같은 글로 안내하도록 Markdown 한 벌(`frontend/public/manual/user-manual.md`)로 쓰고 제품 개념대로 보인다 — 조각마다 종이 한 장, 안 읽은 조각은 점선·읽으면 실선·글이 바뀌면 `Updated`. "업데이트마다 따라가게"는 가드 테스트(`manual-content.test.ts`)와 CLAUDE.md 체크리스트·릴리스 규칙(MINOR마다 설명서 `version`)으로 묶었다. 내 판단: 한국어로만, 읽음 표시는 브라우저에, 글·그림은 로그인 밖 정적 파일(그래서 합성 자료만). 이어서 사용자가 정한 것 넷 — ① **검토 요청 거두기**(작성자가 검토 대기를 사유 없이 작업 중으로, `review.withdraw`. 내 판단: 요청한 사람이 아니어도 그 Bundle의 작성자면 되고, 의미 검토 4항목을 지우며, 취소된 AI 작업은 되살리지 않는다) ② **경계 확인을 검토 요청 조건으로**("이 기준으로 엑셀도 나온다". 나는 선택으로 두자고 했으나 사용자가 필수로 정했다. 내 판단: 글자 범위를 가진 Unit만 세고, 명시한 표시만 인정하며 — 명세의 "판단을 확정하면 경계도 확인된 것으로 본다"는 코드가 없어 문장을 고쳤다 — 수백 문장이 막일이 되지 않게 문서 하나의 남은 것을 한 번에 확인하는 **Check the rest**를 두고 History에 `unit.check_all` 한 줄을 남긴다. 세는 곳은 `snapshot.count_unchecked_boundaries` 하나) ③ **창 폭 줄이기**(`Modal` `size` — 확인 창 384·양식 448·미리 보기 512·업로드 768, 역할 양식은 권한을 두 열로) ④ **포커스 테두리**(전역 규칙을 `@layer base` 안으로 — 끄는 곳은 자기 표시를 그린다). 스키마 변화 없음. 남긴 것: 한/영 짝 줄에서 한 언어만 New 문장에 이으면 저장이 `hold_required`로 거절되고 사유 문구가 없다(이 브랜치 앞부터, 보고서 6.7 — 동작을 바꾸는 일이라 결정 대기). 실제 SOP·실제 모델·운영 서버는 여전히 미검증.
- **운영 배포(v0.10.1)** — 배포 전이던 v0.9.0·v0.10.0을 서비스 마크(v0.10.1)와 함께 사내 GitLab 파이프라인으로 한 번에 올렸다(사용자 배포). CHANGELOG 세 항목에 배포일을 적었다.
- **서비스 마크** — 사용자가 시안 비교(조각·Old→New·색인 카드, 2차 쌓은 조각) 끝에 직접 가져온 참고 이미지의 마크로 정했다. 참고 이미지의 두 벌 중 벽돌처럼 쌓은 문장 조각 + 오른쪽 종이 테두리 + 가운데 줄 끝이 테두리를 뚫는 화살 구조를 SVG로 다시 그렸다(위쪽 벌의 그라디언트 칸은 16px에서 뭉개져 뺌). `components/brand-mark.tsx`(색은 바탕이 `--mark-base`·`--mark-pop`으로 정한다)를 상단 바 서비스 이름 앞과 로그인 카드 제목에 두고, 임시 파란 문서 파비콘(`app/icon.svg`)을 그래파이트 타일 위 같은 마크로 바꿨다.
- **3단계 Assign 통합 화면(v0.10.0)** — 사용자와 브레인스토밍·단계별 목업(겹치기 → 나란히 + 세로선 폭 + 문서별 확대, Old 목록 대신 Split 조각, 범례는 빈 칸 또는 (i))을 거쳐 분류·짝 맞추기를 Old 조각 한 줄씩 처리하는 한 화면으로 합쳤다(설계 `docs/superpowers/specs/2026-11-09-assign-unified-design.md`, 계획·목업은 머지 뒤 지움). 서버는 읽기 둘(이미 쓴 문서 문장 목록·Old 하나의 New 후보, 임베딩 캐시만)을 더했고 저장은 그대로 `/groups/save`다. 핵심 판단: 모든 저장 경로가 닫힌 관계 묶음 전체(합쳐진 문장의 다른 출처, 잇지 않는 언어의 짝 단위, 다른 단위의 칸 문장은 자리까지)를 보내고, 보낼 곳은 바꾸기가 기본(칸·삭제로 바꾸면 New 문장에서 출처를 빼고 줄만 출처였으면 미배정으로)이며, 다른 언어 문장은 고를 수 없다. 조사 중 v0.9.0 짝 맞추기의 나눔 저장 거절 버그를 시험으로 확인했고 이 화면이 대신한다. 최종 리뷰에서 연결을 칸·삭제로 바꿀 때 연결이 남던 문제와 짝 일부 잇기·묶음 밖 칸 문장 되보내기를 고쳤다. 남은 것: 칸 배정 조각의 간 곳 줄이 칸 이름 없이 "Assigned", AI가 꺼진 묶음의 다른 언어 직접 쓰기, New 표 잇기(범위 밖), 미룬 작은 항목 둘(닫힌 New 칸 위의 Ctrl ±, 섞인 점수 척도).

## 2026-11-09

- **피드백 패턴을 나머지 화면에 맞춤(v0.9.0 뒤)** — 사용자 요청으로 v0.9.0에서 정한 규칙을 그때 손대지 않은 화면에도 적용했다. 대상은 To-Be·분류·짝 맞추기·결과물·검토·관리·계정·로그인이고, 기능은 바꾸지 않았다. 바꾼 것: 취소 단추마다 X 아이콘, 확인 모달 지우기·되돌리기 단추에 아이콘과 위험색(`ConfirmModal` `confirmIcon`, 관리 역할 삭제·부여 회수는 primary에서 danger로), To-Be·멤버 행 삭제는 `MorphButton`(라벨은 왼쪽 위로 펼쳐져 옆 칸을 밀지 않는다, `.mbtn-host`). 빈 화면은 "짧은 제목 + 한 줄"로 통일하고 결과물 A·B·C에도 넣었으며, Split 빈 화면에는 업로드로 가는 단추를 달았다. 결과물·검토의 판 고르기는 상단 막대와 같은 네모 KO|EN(`EditionToggle`)으로, 결과물 오른쪽 칸은 개요와 같은 `side-box`로 바꿨다. 영어로 박혀 있던 "Request in progress"는 i18n으로 옮겼다. 검토 단추에는 아이콘을 달았고, 분류에서도 ↑↓가 J/K처럼 움직인다(드롭다운이 열려 있으면 무시). 관리 패널의 설명 문단은 제목 옆 (i)로 옮겼다(`PanelTitle`). `gray-*` 클래스는 같은 값의 토큰 이름(`ink`·`line`·`sunken`)으로 바꿔 v0.9.0에서 미룬 팔레트 클래스 항목도 닫았다. 클래스가 따로 없는 탭·칩·토글 단추에도 손가락 커서가 나오게 했다(Tailwind preflight가 default로 둔다). 레일에서 둘 다 3이던 분류·짝 맞추기는 번호 하나 아래 한 칸으로 묶었다(`groupStages`). 사용자와 정한 다음 일(v0.10.0): 3단계를 Old 문장 한 줄씩 처리하는 한 화면으로 합친다 — 보낼 곳 하나에 이미 쓴 New 문서의 문장(지금의 짝 맞추기)과 아직 안 쓴 문서의 칸(지금의 분류)이 같이 나오고, 출처 없는 New 문장(신규)은 따로 보인다. 설계부터 한다. 함께 나온 생각: 업로드한 New 문서는 To-Be 화면을 반은 목록·반은 미리보기로, 아닌 문서는 짝 맞춘 내용을 To-Be에 반영(나중에). 이 작업은 배포 전이라 v0.9.0에 합치고 태그를 이 커밋으로 다시 달았다(사용자 결정, 태그 고정 규칙의 예외).
- **첫 실사용 피드백 개편(v0.9.0)** — T/F 첫 실사용 직전, 사용자가 단계별로 써 보며 낸 31개 + 추가 지시를 설계(`docs/superpowers/specs/2026-11-09-ui-feedback-revamp-design.md`)·승인 목업·계획으로 묶어 반영했다. 운영에서 검토자를 못 넣던 버그는 실제 HR의 긴 부서 경로가 피커 칸을 넓혀 "추가" 단추가 잘린 것(`min-w-0`). 주요 결과: 사용자 메뉴(레이아웃 하위 메뉴·마지막 로그인은 기존 접속 기록에서)와 EN|KO 토글, 토큰 공통 부품(체크박스·InfoTip·MorphButton·EmptyState, 브라우저 기본 모양 제거), 드롭다운 가운데 라벨·곧은 호버 막대, 오른쪽 위 토스트, Bundle 바로 생성(`BND-{id:04d}`)·개요 상자·Fail/Pass 카드·History(사건 전/후 `detail`, Alembic `0008`)·문서 0이면 단계 잠금(To-Be 제외), 업로드 때 문서 번호·버전·언어 배치 규칙 탐지와 AI 제안(`doc_meta`, `0009`, 제안만·사람이 저장하면 채택), 문서 목록 버전 단추·제목 드릴인·미리보기, Split 종이 조각·틈 합치기·태그/아이콘·바깥 윤곽 선택·인라인 확인·더블클릭 나누기·↑↓, 피커 순위(bpm 검색)·내 부서 먼저·무한 스크롤, 라벨 정리(Bundle·Old·New·Unit 영어). 판단: Split 표시는 문단 단위로 모음, 피커 "내 부서"는 부서 코드 체인(이 HR의 `dept_path`는 잎 이름뿐), 공용 가짜 AI는 업로드 자동 `doc_meta`를 끔. 최종 리뷰에서 레이아웃 표 문서의 코드 짝, 틈 합치기 조건, AI 제안 덮어쓰기, 제안 즉시 표시, History 거르기 쪽 넘김을 고쳤다. 미룬 작은 항목: 이름 없는 Bundle의 Excel 정보 시트·서버 내보내기 이름, 원문 글꼴 변경 때 윤곽 재측정, Split 키와 드롭다운 충돌, 레이아웃 탐지가 이벤트 루프에서 돎, 머리글 번호 정규식 대소문자, 여러 점 버전, AI 작업 패널의 doc_meta 줄, History 줄 키보드 접근, 용지 안 앱 단추, 관리 부여 화면 팔레트 클래스 1곳, 언어 배치 출처 표.
- **첫 운영 배포(v0.8.0)** — 사용자가 사내 GitLab 파이프라인으로 배포했고 상단 바 `v0.8.0`을 확인했다. Keycloak 클라이언트를 연결하고, HR 첫 동기화를 마친 뒤 주기를 24시간(`HR_SYNC_INTERVAL_HOURS=24`)으로 켰다. CHANGELOG v0.8.0에 배포일과 "앞 버전 배포 메모가 함께 적용됨"을 적고, CLAUDE.md·README·설명서의 "서버 미배포"를 고쳤다. 다음 큰 일은 실제 SOP 한 묶음으로 처음부터 끝까지 돌려 보는 것(설명서 15장의 질문들).
- **시스템 설명서** — 사용자가 시스템을 이해하고 피드백하려고 요청했다. 옛 `docs/deploy/workflow-manual.html`(v0.7.0 손그림·낡은 배포 순서)을 지우고 `docs/manual/system-walkthrough.html`로 대체했다: 합성 QC Centrifuge 묶음의 "따라갈 문장" 12개를 쪼개기→To-Be→분류→짝 맞추기→결과물→검토까지 실제 화면 39장(번호 표시)으로 따라가고, 용어·데이터 모양·AI 경계·라이프사이클(묶음·문서·단위·AI 작업)·관리자 화면과 권한·피드백해 볼 곳을 담았다. 그림은 `frontend/scripts/pw-manual-shots.mjs`가 시드 DB에서 다시 뽑는다(번호 위치는 `img/marks.js`). 쓰며 발견한 것(고치지 않음): 짝 맞추기가 나눔(split) 새 문장의 변경 종류를 "Rewritten"으로 표시, 결과물 A가 코드값(`as_is` 등)을 그대로 표시, B의 삭제·이동 라벨만 한글, C에 문장별 출처 표시 없음.
- **CI 러너 속도에 묶인 시험 상한(v0.8.0 뒤)** — GitLab CI backend-test에서 `test_sop_checks`의 선형성 시험이 6.6초로 5.0초 상한에 걸렸다(로컬 1.8초, 입력 4배에 시간 4~7배라 선형 — 러너가 느린 것). 선형성 상한 둘(`test_sop_checks`·`test_sop_aux_compare`)을 30초로 올리고 이유를 주석에 남겼다. 같은 위험: 동시성 시험이 호출이 상한까지 차기를 1초만 기다리던 것(`test_ai_client`, 최대 10초로 — 차면 바로 빠진다)과 멈춤 가드 `wait_for` 5·10초(HR 동기화·AI 작업·임베딩, `HANG_GUARD_SECONDS = 30`)도 넉넉히 했다. 통과할 때는 비용이 없고 실패 때만 늦게 끝난다.
- **화면 시인성 개편(v0.8.0)** — 사용자 확인 뒤 넓은 화면의 시선 이동과 통일성 문제를 고쳤다. 본문 폭 상한(목록·읽기 1280, 쪼개기·분류·짝 맞추기 1600, `.page-wrap`), 기본 `<select>` 11곳을 `Select`로(떠 있는 목록은 `Menu` listbox, 화살표는 호버·포커스·열림 때만이고 자리는 남겨 폭 불변), 읽기 목록 9개를 표·카드 겸용 `DataList`로(목록마다 보기 기억), 인라인 편집은 보기·입력이 같은 상자라 폭이 튀지 않는다. 상태 칩은 색 가짓수 대신 진하기 3단(테두리·연한 바탕·꽉 참, 디자인 기초 10절), 관리 화면은 다른 화면과 같은 머리 줄 + 왼쪽 세로 메뉴(식별자·`?tab=` 유지)로 바꾸고 버튼·칩 상수를 앱 공통 클래스로 맞췄다. 사용자 지시로 극단 데이터(긴 무공백 제목, 행 수십, 실패 문서, 모르는 결과 값)·극단 폭(1120·2560)·다크를 먼저 만들어 검토했고, 그 과정에서 표 칸 nowrap이 표를 옆으로 미는 문제·모달 아래 깔리는 메뉴·짧은 열이 한 글자씩 접히는 문제를 잡았다(`docs/lessons/react-ts-patterns.md` §11). 미룬 것: 글자 렌더링(강조 글꼴 Gmarket Sans의 기준선·비율, 가변 Pretendard의 무힌팅 의심), 개요 "Add a description" 대비 4.20(기존부터).
- **GitLab Runner 배포 파이프라인(v0.7.1)** — 사내 정책이 바뀌어 서버에서 손으로 compose 하지 않고 사내 GitLab(CE, GitHub 미러 없음 — 사용자가 PC에서 push) 파이프라인으로 배포한다. 결정(사용자와 합의): 파이프라인은 배포만(운영·진단·복구는 배포 폴더에서 손으로), 운영 환경 하나, test 자동·deploy 수동 ▶, 레지스트리·DinD 없이 배포 러너가 서버 Docker 소켓으로 같은 `compose up -d --build`, SOP 전용 러너 둘(`sop-archivist-test`·Protected `sop-archivist-deploy`, `pull_policy = never`), `.env`는 서버 배포 폴더에만, 롤백은 옛 파이프라인 Retry. 구현 판단: compose의 상대 bind 경로를 호스트 데몬이 풀어서 배포 폴더를 양쪽 같은 경로로 마운트하고, 새 컨테이너로 표시 파일을 찾아 호스트가 같은 폴더를 보는지 확인한다. docker 호출은 `env -i`(CI 변수·`COMPOSE_*`·DinD용 `DOCKER_HOST`가 `.env`를 덮지 못하게), 첫 배포 판정은 `.deployed` 표시 파일, 스크립트 변경 감지는 `cksum`(busybox·GNU·macOS 공통). 남은 것: busybox·GNU 컨테이너 실행 확인(로컬 Docker가 컨테이너를 시작 못 함 → CI 첫 실행), 러너 등록과 실제 파이프라인. `docs/deploy/workflow-manual.html` 9절(첫 배포 순서)은 서버에서 `up` 하던 시절 것이라 낡았다 — 고치지 않고 `docs/README.md` 색인에 표시했다.
- **작업 흐름 설명서** — 첫 배포 날 사용자가 흐름을 그림으로 훑어보도록 `docs/deploy/workflow-manual.html`(인라인 SVG, 의존성 없음)을 저장소에 넣었다. v0.7.0 코드에서 확인해 그렸고, 남은 막힘은 짝 맞추기의 입구 2 표·그림 하나로 적었다.
- **마크다운 뷰어(v0.7.0)** — AI 지침은 Markdown인데 원문 그대로 보여 읽기 어려웠다. bpm 공지·매뉴얼과 같은 방식(의존성 없는 작은 파서, escape 뒤 서식)으로 `components/ui/markdown-view.tsx`를 두고, 지침 보기는 읽기 보기로, 고칠 때는 원문 textarea와 미리 보기 전환으로 했다. 긴 판단 기준 표가 읽히도록 칸 안 줄바꿈을 허용했다(bpm은 nowrap).
- **프런트 완성 1차(v0.6.0)** — 화면이 없던 엔드포인트를 이었다(`lib/api-manage.ts`): 개요의 제목·설명 고치기·묶음 삭제·멤버·작업 기록, 원본 내려받기, AI 요청·취소·재시도와 나누기·짝 제안 적용, 결과물 C 순서 바꾸기(두 판을 칸마다 이어 전체 순서를 보낸다, `lib/target-order.ts`), 관리 탭 "묶음"·"AI 지침". 공통 동작은 사용자 요청대로 단별 스크롤·움직일 때만 보이는 스크롤바, 0.6초 이동 버퍼와 재클릭·Esc 취소(`lib/nav-buffer.ts`, 이탈 가드와 한 길), 접기·쉬머·폭 모핑(`components/ui/motion.tsx`), 긴 목록 점진 렌더. 결과물 A는 열을 합쳐 1248px에 맞췄다. 결정: 접기 클래스는 Tailwind `collapse`와 겹쳐 `fold`, 페이지 진입은 투명도만. main v0.5.1과 합치며 개요의 readiness 공유와 사용자 전환 리마운트(키를 사용자+경로로)를 함께 살렸다.

## 2026-11-08

- **작은 항목(v0.4.0 검토, v0.5.1)** — v0.5.0 뒤 작은 항목을 주제별로 고쳤다. 미룬 것: 분류의 옛 문서 보기 지연 로딩(성능), 짝 맞추기로 확정한 단위의 분류 재저장(6번과 함께 설계), 내보내기 파일 이름을 서버 값으로, CSP(Keycloak 주소 반영 방식 결정 필요).
  - 분류 화면 상태: 초안을 줄마다 따로 두어 묶음을 불러오는 중에 쓴 글(M3)과 다른 줄을 보고 돌아왔을 때의 편집(M4)이 남고, 묶음이 오기 전에는 저장하지 않는다. 지운 사유가 저장 값으로 되돌아가지 않는다(null=손대지 않음). 빈 목록으로 열지 않고(`pickFirstFilter`), AI 경고 종류에 문구를 달았다(`readCheckKey`). `useLoaded`는 다시 불러오다 실패해도 이전 데이터를 남기고, 분류는 다시 시도 표시를 보인다. 일괄 처리 409 뒤 다시 불러온다.
  - 오류 처리: 여러 단위 배정 지우기는 앞 단위가 나머지를 보류로 돌려 revision이 오르므로 `clearDecisions`가 다시 읽고 지운다(분류·짝 맞추기). 모달은 요청 중(`isBusy`)에 닫히지 않는다. 짝 맞추기는 불러오기 실패와 후보 없음을 나눠 보이고, 검토 화면은 묶음을 못 불러오면 이유와 다시 시도를 보인다. 쪼개기는 요청 중 경계 확인을 먼저 칠하지 않고, 문서를 바꾸는 동안 이전 문서 보기를 쓰지 않는다.
  - 결과물 C: AI가 제안한 표의 칸이 비어 보였다 — 칸도 문장처럼 확정 글이 없으면 AI 글을 보이고 확정 전은 점선이다. 결과물 A의 `row_kind`에 `translation`을 더했다(타입).
  - 입력 검증: To-Be의 빈 번호·사유 없는 N/A는 서버가 줄을 말하지 않고 422라, 보내기 전에 몇 번째 줄인지 알린다(`findDraftProblem`). 새 묶음 설명은 2,000자에서 멈춘다. 새 문장이 있는 문서의 번호를 바꾸면 서버가 지우고 새로 만드는 것이라 `doc_has_targets` 문구가 그 이유를 말한다.
  - 사용자 바꿈: 로그아웃·dev 사용자 전환 때 묶음 캐시(멤버 실명 포함)를 비우고(`clearBundleStore`), 앱 틀이 사용자마다 화면을 다시 그려 앞 사용자로 불러온 원문·제안이 남지 않는다(기반 스모크의 "새로고침 없이 전환"은 그대로).
  - 규칙 정합: `rules/frontend/identifiers.md`의 testid 형식을 실제 관례(케밥 `surface-role`, 338곳)에 맞췄고 빠진 testid 9곳을 달았다. 동사로 시작하지 않던 이름(`docPath`·`afterChange`, 감사 스크립트의 `lum`·`backgroundOf`)을 바꾸고 쪼개기의 `as number` 단언을 걷었다.
  - 대비 감사에 AI 제안 묶음(분류·결과물)을 더해 11화면×2테마가 됐다 — 보라 점선 제안 표시가 감사 밖이었다.
  - 다음 행동: `decide_units`는 backend가 단위와 새 문장을 함께 세서, 남은 것이 입구 2 새 문장뿐인데도 "시작"이 할 일 없는 분류로 갔다. 개요가 검토 조건을 한 번 불러 두 카드에 나눠 주고 그때는 짝 맞추기로 보낸다(`pickNextStage`).
  - 문서 정리: 끝난 구현 계획 둘(기반·계획 1)을 지우고 계획 2에 완료 표시(살아 있는 것은 API 계약 블록), 디자인 기초 문서에서 비공개 시안 링크·개인 경로·인계 문답·낡은 문장을 걷고 토큰 사본을 지웠다(값의 기준은 `src/styles/tokens.css`). 색인·README·CLAUDE.md(프런트 핵심 모듈, UI 규칙, 글꼴 반입, `raise_rule`↔문구 체크리스트, SOP 스모크·대비 감사 명령 bash·PowerShell)를 맞추고, PROGRESS의 태스크 단위 기록을 `docs/history/PROGRESS-archive.md`로 옮겼다(날짜 머리가 어긋난 계획 2 항목 포함).
- **v0.4.0 검토 수정(v0.5.0)** — 검토 보고의 치명 1·중요 15건을 재현 시험 먼저 쓰고 main에서 고쳤다. 핵심 결정: To-Be는 서버가 (code, step_no)로 단계를 알아보므로 번호를 다시 매기지 않고, 하위 항목은 코드 대신 줄 키에 묶는다. 분류 저장은 단위가 아니라 새 문장 칸(`buildSentenceSlots`)으로 다뤄 AI 나눔·합침·번역을 보존하고, 손대지 않은 새 문장은 글·종류를 비워 보낸다. `system:` 보류 코드는 사유가 아니라 라벨이다. 묶음 캐시는 화면 진입마다 다시 부르고 나중 요청이 이긴다. AI 작업은 대기·실행 중일 때만 폴링한다. 같은 글자 후보에 revision을 더해(백엔드, 더하기만) 1,000개씩 확정한다. nginx `/api/`에 `no-store`. 스모크에 미검증 경로를 더하고 가짜 AI에 켜야만 도는 `FAKE_AI_SPLIT=1`을 뒀다. 남은 것: 짝 맞추기의 입구 2 표·그림(6번, 설계 먼저), 작은 항목 약 35건(묶음 로딩 중 입력이 버려지는 M3 포함).
- **교훈 추가(원격 세션·브라우저 검증)** — 프런트 1차 세션에서 겪은 것을 `docs/lessons/remote-sessions.md`(파일 전송 비동기로 커밋이 한 칸씩 밀린 사고와 체크섬 확인, 다른 경로 마운트의 `prunable` 오표시, git lock 파일과 삭제 권한, VM의 백그라운드 프로세스·맥 `node_modules`, 브라우저 검증 위치)와 `browser-verification.md` 7·8(헤드리스 blob 내려받기 이름, 그려진 글자 대비 감사)로 남겼다. 템플릿 분리 때 겪은 것은 `git-operations.md`(재작성 중 다른 세션의 푸시를 명시 lease가 막은 일, zsh 인자 분리)로 남겼다.
- **템플릿에서 저장소 분리** — 이 폴더는 템플릿 클론의 워크트리였고 공개 저장소 히스토리 앞에 템플릿 커밋 32개가 붙어 있었다. 템플릿 커밋을 걷어 낸 히스토리(145커밋, 트리·작성 정보 그대로 대조)로 `main`과 태그 v0.1.0–v0.4.0을 lease 걸어 강제 푸시하고(사용자 결정, '태그는 옮기지 않는다' 규칙의 일회성 예외), 폴더를 독립 clone(`origin`, `main`)으로 바꿨다. 템플릿 쪽 remote·브랜치·프런트 워크트리는 지웠다. 기존 clone은 다시 받아야 한다.
- **머지 뒤 문서 정리** — 문서 규칙(머지된 기능의 인계 문서 삭제)대로 프런트 시작 프롬프트(`docs/design/`)와 디자인 기초 문서의 인계 0·1절을 지웠다(나머지 절 번호는 코드 주석이 참조해 그대로). 템플릿에서 온 `.claude/commands/setup-from-template.md`도 지웠다.
- **프런트 1차 화면 머지(feat/sop-frontend → main, v0.4.0)** — Claude Design 컨셉(G Graphite 라이트·다크, 설계 기초 `frontend/docs/design/2026-11-07-frontend-design-foundations.md`) 위에 SOP 재구성의 모든 단계 화면을 얹었다: 앱 틀(레일/상단 탭, 첫 페인트 전 화면 설정)·묶음 목록·개요, 문서, 원문 대조 쪼개기, To-Be 편집, 분류(사람 경로 + AI 제안 표시), 짝 맞추기·결과물·검토. 화면 규칙은 순수 모델(`paper-model`·`tobe-draft`·`classify-model`)에 두고 테스트했고, SOP 규칙 거절은 `ApiError.rule` → `rule.<code>` 문구로 옮긴다. 다크 테마는 실제 글자 대비 감사(`scripts/pw-contrast-audit.mjs`, 9화면×2테마 4.5:1)를 통과했다. 1차에서 뺀 것: 경계 손잡이 끌기·줄 더블클릭, 보낼 곳 없는 보류(`H`), 결과물 B·C 최종 시안.

## 2026-11-06 – 2026-11-08

- **v0.3.0 AI 제안 층(계획 2)** — 결정적 코어 위에 분류·고쳐 쓰기·번역·입구 2 짝·한/영 짝·나누기 제안을 얹었다. 작업은 `load`/`compute`/`apply` 세 단계로 AI 호출 동안 DB를 잡지 않고, AI는 제안만 하며 채택은 사람 저장 때 코드가 계산한다. 가짜 AI·합성 SOP로만 검증했고 임계값은 합성 값이다. 태스크별 기록은 [`docs/history/PROGRESS-archive.md`](PROGRESS-archive.md).
- **v0.2.0–v0.2.1 결정적 코어(계획 1)** — AI 없이 두 입구를 업로드부터 검토 완료까지 API로 끝까지 처리한다(격리 추출, 규칙 쪼개기·편집, 관계 묶음 저장, 결과물 A·B·C·Excel, 검토). v0.2.1은 검토 대기 중 자기 역할 변경 금지. 태스크별 기록은 아카이브.

## 2026-11-04 – 2026-11-05

- **제품 설계와 v0.1.0 기반 세팅** — 킥오프 부록을 `docs/domain/`으로 옮기고 SOP 재구성 End-to-End 설계를 썼다. 템플릿에서 분기해 bpm의 사내 인프라(Keycloak·HR 디렉터리·사내 AI·백업·db-viewer)를 도메인 결합 없이 이식하고 표 기반 권한 체계를 두었다. 상세는 아카이브.

## 2026-11-05

- **제품 설계: SOP 재구성 End-to-End** — 킥오프 부록 A·B를 `docs/domain/`(판단 기준 R01–R13·SOP 일곱 칸·WI Instruction/Why, 사례 B1–B5)으로 옮겨 AI 지침과 테스트 정답의 근거로 두고, 설계 `docs/superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md`를 썼다(두 입구, 원문 불변 블록 위 범위 단위, 제안·확정 분리, 관계 묶음 저장, 결과물 A·B·C는 코드 계산). 백엔드 먼저(계획 1 결정적 코어 → 계획 2 AI 층), 프런트는 Claude Design으로 1차 작업. 사용자 답: 표는 기본 데이터 표(레이아웃 표는 표마다 전환), 한/영은 한 파일, 공개 저장소에 문서·시드를 둔다.
- **구현 계획 1(결정적 코어)** — 설계 승인 뒤 `docs/superpowers/plans/2026-11-05-sop-restructuring-plan1-core.md`(20개 태스크). 스키마는 Alembic 0005 하나, 파싱은 spawn 자식 프로세스, 결과물은 스냅숏 위 순수 함수, 떼어 내기·상태 계산·빈 글자 판정은 각각 한 함수로 모은다.
- **계획 1 Task 1: 권한 키 3개** — `bundle.create`·`bundle.admin`·`guideline.manage`를 백엔드 카탈로그·프런트 미러·i18n en/ko에 한 커밋으로 더했다(뒤 태스크의 `require_permission`이 쓴다). 관리 탭이 없는 키가 관리 화면을 열지 않도록 `canSeeAdmin`은 `ADMIN_TAB_PERMISSIONS`(기존 4개)만 본다. sysadmin 유효 권한이 7개가 되어 스모크(`pw-smoke-baseline.mjs`)의 개수 단언도 맞췄다.
- **계획 1 Task 2: SOP 스키마 리비전 0005** — 묶음·문서·추출·단위·판단·새 문서 문장 22개 표를 `app/sop/models.py`와 `0005_sop_core.py` 하나로 두고 코드 값은 `app/sop/constants.py`에 모았다. `target_docs.parent_id`·`target_sentences.target_doc_id`는 ondelete를 비워(NO ACTION) 둔다. sqlite에서 RESTRICT는 묶음 CASCADE가 부모 SOP를 WI보다 먼저 지우는 순간 실패했다(변이 실험으로 확인). 비어 있을 수 있는 `grid`는 `JSON(none_as_null=True)`로 JSON null이 아닌 SQL NULL을 저장한다. CHECK는 스키마 표에 표시된 상태·역할 4곳만 두었다. 리뷰 반영: 캐스케이드·역조회가 순차 스캔하던 FK 8곳(`units` 둘, `source_blocks.table_id`, `extraction_warnings.block_id`, `target_sentences` 둘, `target_sources.unit_id`, 내 묶음 조회용 `bundle_members.login_id`)에 인덱스를 0005 안에 더했다(미배포라 새 리비전 대신 제자리 수정).
- **계획 1 Task 3: 묶음·멤버십·작업 기록·묶음 관리** — `/api/bundles`(내 목록·만들기·고치기·삭제·멤버 바꾸기·작업 기록)와 `/api/admin/bundles`(`bundle.admin`, 메타만·멤버 바꾸기 기록 reason `admin`). 멤버십은 권한과 별개로 항상 검사하고(계정 활성 403 → 비멤버 404 → 역할 403, sysadmin도 비멤버면 404), 업무 거절은 `detail={"code",…}`(`app/sop/errors.py`). 쓰기 직전 `lock_bundle`(FOR UPDATE 재읽기)로 같은 revision을 든 두 요청이 둘 다 통과하는 걸 막고, 멤버 바꾸기는 바뀐 게 없으면 revision·기록을 건드리지 않는다.
- **계획 1 Task 4: To-Be 목록 API와 Excel 가져오기** — `GET/PUT /api/bundles/{id}/tobe`, 템플릿 내려받기, 가져오기. 검사와 저장은 `tobe.apply_tobe` 한 곳(API·Excel 공용)이라 거절 규칙이 같고, 모든 검사가 쓰기 전에 끝나 거절된 요청은 아무것도 남기지 않는다. 문서는 번호로 합쳐 id를 지키고, match 문서(입구 2)는 목록에서 빠져도 지우지 않으며 종류를 못 바꾼다. PUT은 N/A·단계를 요청에 나온 문서 기준으로 통째로 바꾸고(그래서 생략 불가), 가져오기는 N/A를 건드리지 않는다. Excel은 `data_only` 값만 읽고, 템플릿은 `=`로 시작하는 글을 수식이 아닌 문자열 셀로 쓴다(왕복에서 제목이 사라지지 않게). 새 문장 수를 세는 거절(`doc/slot/step_has_targets`)은 구현만 했고 테스트는 문장이 생기는 Task 11에서 더한다.
  - 리뷰 반영: 열 때 깨지는 zip(CRC·압축 손상·암호화)이 500이던 것을 `invalid_tobe_file` 422로, 바뀐 게 없는 PUT·가져오기는 revision·기록을 건드리지 않게(멤버 바꾸기와 같은 규칙), 상위 칸 N/A(`procedures`)가 하위 칸 문장도 막게(`is_within_slot`, 컨트롤러 결정 R8) 했다.
- **계획 1 Task 5: DOCX 메인 추출기** — `app/sop/extract/`(피클 가능한 불변 결과 타입 + `read_docx`)와 Word 모양 그대로 쓰는 테스트 팩토리 `tests/docx_factory.py`. 문단 글자는 화이트리스트 대신 모든 하위 요소로 내려가고 필드 코드·지운 글·속성(`w:pPr`의 탭 위치 정의)·`mc:Fallback`·상자 글만 뺀다(실제 Word의 감싸는 요소에서 글이 조용히 빠지지 않게). 쪽 나눔을 세는 순서와 블록을 내는 순서가 달라(칸 블록은 칸 글을 다 읽은 뒤, 캡션은 이웃 문단을 본 뒤) 레코드 모으기 → 블록 쓰기 두 단계로 나눴다. 스타일 basedOn 사슬의 번호·개요 수준, VML 그림, 수식 글자(`m:t`)·`w:ptab`도 읽는다. `defusedxml`을 더해 openpyxl도 이것으로 읽는다.
  - 리뷰 반영: zip 항목은 선언 크기까지만 푼다(`archive.read`는 크기를 속인 0.4 MiB 파일 하나로 400 MiB를 풀었다, 속인 크기는 CRC 불일치로 드러나 `unsafe_zip`). vMerge 이어지는 칸에 남은 글·안쪽 표는 버리지 않고 제자리 칸 블록(`merged_cell`)과 표마다 경고 `merged_cell_content`로 낸다(R11). 한 행의 칸들은 나란한 흐름이라 칸마다 행 시작 쪽에서 출발하고 행 뒤는 가장 멀리 간 칸을 따른다. 칸 안 그림은 칸 블록 바로 뒤에 그림마다 그림 블록(캡션 묶지 않음, R9), `xml_path`는 500자에 맞춰 가운데를 줄인다(R10).
- **계획 1 Task 6: PDF 보조 추출기** — `read_pdf`(pdfminer, 쪽마다 빈 줄·공백뿐인 줄로 문단 블록, 줄바꿈 보존, 표 없음, 경고 `pdf_layout` 항상). 암호화는 열리든(빈 암호) 암호를 묻든 `encrypted_pdf`, 쪽 수는 상한+1장만 읽어 판정한다. 글자 배치는 `LAParams(all_texts=True)`로 읽는다(기본값은 Form XObject·그림 안 글을 분석 없이 이어 붙여 줄·낱말이 붙었다). 합성 PDF 팩토리 `tests/pdf_factory.py`(손으로 쓴 xref, 암호화 두 변형, Pillow 스캔본). 깨진 PDF는 pdfminer 자체 예외만 `invalid_format`으로 바꾸고 그 밖(내부 AttributeError 등)은 그대로 올린다.
- **계획 1 Task 7: MarkItDown 보조 대조와 의존성 실측** — `aux_compare.py`(`convert_with_markitdown`·`normalize_for_compare`·`find_missing_text`)가 같은 파일을 MarkItDown으로 읽어 메인 블록에 없는 조각만 표시한다(메인은 안 고침). 변환기는 DOCX·PDF 둘만 등록(기본 변환기를 끄고)하고 `markitdown`은 함수 안에서 import해 누락 대조만 하는 부모가 onnxruntime을 올리지 않는다. 0.1.9 실물로 정규화가 각주 표식(`[[1]](#footnote-1)`)·들여쓴 목록 머리·`\_` 이스케이프를 걷게 했다(없으면 각주 문서마다 오탐). 실측(`docs/qa/2026-11-sop-parse-dependencies.md`): 자식 최대 RSS 657MiB(칸 10만 표) + backend 115MiB > 768MiB라 compose backend `1G`→`2G`, MarkItDown이 20~27초 걸려 Task 8의 60초 제한과 부딪칠 수 있다는 점을 넘긴다. 리뷰 반영: 삭제선·밑줄·대괄호 링크 글·괄호/긴 주소가 오탐이던 것을 링크는 주소만 지우고 대괄호는 다른 표시와 함께 지우는 방식으로 고쳤고, `find_missing_text`는 `max_items`(200)에서 멈춰 모든 줄이 빠진 입력도 조각 수와 무관하게 0.15초다(종전 3만 조각 14초). 2차: 글 모양 표시를 줄 머리보다 먼저 지워 `[1. 목적](#a)`·`**1. 목적**` 오탐을 막았다.
- **계획 1 Task 8: 업로드·격리 추출·문서 API** — 메인 추출과 MarkItDown을 시간 한도를 따로 가진 spawn 자식 둘로 차례로 돌린다(R13: 보조가 느려 메인이 성공한 문서까지 `failed`가 되지 않게, 보조 실패는 `aux_status=failed`만). 자식 예외는 클래스 이름만 넘기고(메시지에 원문이 들 수 있다), 파싱하는 동안 DB 연결을 놓은 뒤 묶음을 다시 잠그고 모든 검사(상태·중복·새 문서 규칙)를 되풀이한다. 거절·실패도 사유와 함께 문서 행으로 남기되 바이트·추출은 `ready`만, 블록·표는 묶음 INSERT…RETURNING으로 seq·순번을 같은 트랜잭션에서 id로 바꾼다. 새 문서는 To-Be에 입구 2 줄(번호 없으면 `NEW-{id}`)을 만들고 묶음 revision을 올린다. 누락 상한 경고 `missing_text_truncated`(22자)가 `kind` S20에 안 들어가 리비전 0006으로 S40으로 넓혔다. 일회용 postgres로 업로드·중복·상한·새 문서·삭제 경로를 확인했다.
  - 리뷰 반영: RLIMIT_AS는 자식 하나만 막아 무거운 업로드 셋이 겹치면 2G 컨테이너가 OOM이므로 업로드당 한 자리(메인+보조)를 쓰는 세마포어 `MAX_PARALLEL_PARSES=2`(R16, DB 연결을 놓은 뒤에 기다린다). 입구 2 줄은 `ready`일 때만 만들어(거절된 새 문서가 번호를 붙잡아 고친 파일이 `duplicate_code`가 되던 것), 새 문서의 `doc_code`를 고치면 목록 줄 번호도 함께 바꾼다(R15, 겹치면 409·비우면 다시 `NEW-{id}`).
- **계획 1 Task 9: 규칙 쪼개기·언어·연달아 짝·원문 대조 데이터** — 순수 `segment.py`(문장 경계·약어·이니셜 예외, 한글 비율 0.2 언어 판정, 블록 → 단위 초안, 연달아 짝)와 `coverage.py`, 업로드 트랜잭션 안에서 단위·옛 문서 판단 행·코드 짝을 쓰는 `units.py`, 상태 계산 `status.get_cover_status`, `GET …/view`(DB 표마다 한 번 읽어 쿼리 수가 단위 수와 무관). 빈 글자 판정은 `segment.is_blank_char` 하나를 추출기·누락 대조·커버리지가 쓴다(R1). 정한 것: 표에 묶인 칸 문장은 코드 짝에서 빼고(넣으면 표 앞뒤 문단과 칸이 엇갈려 짝지어진다) 이미 짝인 단위에서 순서를 끊는다. 칸 안 그림은 `table_id` 없는 독립 그림 단위(R9), 병합 칸은 보통 칸(R11). 범위 없는 표·캡션 없는 그림도 자리가 필요해 `UnitDraft`에 정렬 키(`pos_seq`·`pos_start`)를 더했다.
  - 리뷰 반영: 연달아 짝은 한글 덩어리 바로 뒤 영어 덩어리만 잇고(R20, 앞머리 영어 줄 하나가 문서 전체 짝을 한 칸씩 밀던 것) 부분(본문·머리말·각주)이 바뀌면 끊는다. `Rev.`·`Ver.`, 점 이니셜(`J.R.`·`U.S.`), 블록 첫 토큰 목록 번호(`1.`·`5.1.`)에서 자르지 않는다(R21). view 단위에 `pos_seq`·`block_id`(R18), 업로드의 쪼개기는 `asyncio.to_thread`로 이벤트 루프 밖에서(R19, 단일 워커가 묶음 잠금을 쥔 채 멈추지 않게).
- **계획 1 Task 10: 문장 검사(숫자·단위·부정)** — 순수 `app/sop/checks.py` `check_sentence(출처들, 새 문장)`가 `number_mismatch`·`unit_mismatch`·`negation_mismatch`를 값 토큰만 담아 돌려준다. 단위는 숫자 바로 뒤(공백·하이픈 허용)만 세고 라틴 단위 뒤 라틴 글자는 다른 낱말이라 `분리`·`Label`이 걸리지 않는다. 출처가 여럿이면 숫자는 다중집합 합집합(max)이라 한/영 짝 출처의 같은 숫자를 두 번 세지 않는다. 부정 사전은 `불가피`·`No. 5`를 부정으로 보지 않는다.
  - 리뷰 반영: 한글 금지 표현(`마십시오`·`안 된다`·`못 한다`·`금한다` 등)이 빠져 정상 한→영 짝이 경고되던 것, 부호(`-20 ℃`)·앞점 소수·위 첨자 지수(`10⁶`≠`106`)가 숫자 정체를 잃던 것, 값 짝이 바뀐 문장(`5 mL, 10 min` ↔ `10 mL, 5 min`)을 못 잡던 것, 문장 앞 조항 번호(`5.1 `)가 수치로 세이던 것을 고쳤다. 값 칸은 300자에서 자른다. 짝 경고는 종류를 늘리지 않고 `unit_mismatch`에 `숫자 단위` 값으로 싣는다.
- **계획 1 Task 11: 관계 묶음 저장·일괄 처분·배정 지우기·떼어 내기** — 사람의 저장 단위는 연결 요소 전체라 서버가 닫힘(이어진 새 문장을 다 보냈는가, 출처가 다 보낸 단위 안인가)을 먼저 보고, 검사 11가지를 쓰기 전에 모두 끝내 낡은 revision 하나도 전체 409로 아무것도 바꾸지 않는다. 변경 종류는 구조(신규·합침·나눔)를 코드가 먼저 정하고, 글자가 원문과 같으면 `as_is`로 고정하며 다르면 `as_is`를 받지 않는다. 표 `as_is`는 원문 격자·칸 자리를 지키고(R27), 문장 새 문장은 문장·제목·칸 문장에서만 온다(R28). 상위 칸 N/A는 하위 칸 배정도 막는다(R8). 떼어 내기(`detach.py`)는 배정 지우기·문서 삭제(확인 플래그, 새 문서는 입구 2 새 문장도)·쪼개기 편집이 함께 쓰고, 묶음 ID·표 접기는 `groups.py` 하나(결과물도 쓴다). 큰 표·문서에서 IN 목록이 asyncpg 인자 상한을 넘지 않게 5,000개씩 나눠 읽는다. 일회용 postgres 16에서도 새 테스트가 통과했다.
  - 리뷰 반영: 닫힘 검사가 출처 연결만 따라가 입구 2 표 새 문장의 칸 새 문장(다른 문단이 출처)을 빼고 표만 확정할 수 있었다. 닫힘도 묶음 읽기·떼어 내기와 같은 `collect_component` 그래프(표·칸 새 문장 연결 포함)로 본다.
- **계획 1 Task 12: 입구 2 새 문장·같은 글자 후보·한 번에 확정** — 새 문서를 올리면 업로드 트랜잭션 안에서 단위마다 미배정 `new_doc` 새 문장(원문 그대로, 절 경로 = 앞 제목 단계 스택, 머리말·꼬리말·제목 제외, 표는 표+칸 새 문장)을 만들고, 수동 짝 맞추기는 Task 11 관계 묶음 저장을 그대로 쓴다. 한 번에 확정은 코드가 확인할 수 있는 것만(같은 글자 1:1 → 그대로, 출처 없는 새 문장 → 신규) 묶음 잠금 아래 항목마다 다시 확인해 전부 아니면 무(422 `not_identical`·`not_new`)로 쓴다. 칸 문장·칸 새 문장은 표와 한 관계 묶음이라 1:1 후보에서 빼고(같은 글자 수에는 세어 모호하면 빠진다), 신규로 표를 확정하려면 칸을 모두 함께 담아야 한다. 편집 뒤 맞추기는 `sync_new_doc_targets`(Task 13).
  - 리뷰 반영(R30): 제목 편집·언어 바꾸기·표 묶음 바꾸기는 단위를 제자리에서 바꿔 만든·은퇴한 단위만 보는 맞추기로는 뒤 새 문장의 절 경로·언어·칸 부모가 낡는다. `sync_new_doc_targets`는 문서 하나를 통째로 다시 맞춘다(낡은 새 문장 떼어 내기 → 없는 새 문장 만들기, 표 먼저 → 남은 것의 경로·언어·칸 부모·좌표 고치기, 순서는 사람이 정한 문서면 최댓값 + 1, 아니면 단위 순서). 자리가 바뀐 새 문장만 revision을 올린다. 각주·미주는 마지막 본문 절을 물려받지 않는다.
- **계획 1 Task 13: 쪼개기 편집·서버 되돌리기** — `editing.py`(나누기·합치기·경계 옮기기·골라 만들기·언어 바꾸기)와 순수 범위 계산 `spans.py`, `POST …/edits`·`/edits/undo`·`/edits/redo`·`/units/boundary`. 편집은 옛 단위를 은퇴시키고 새 단위(local_no 다음 번호, 자리는 첫 범위)를 만들며, 되돌리기·다시 하기는 `unit_edits`의 만든·은퇴한 id·언어 변경을 같은 ID로 뒤집는다(새 편집은 undone 행을 지운다). 판단 있는 단위를 은퇴시키면 앞으로 가기·되돌리기·다시 하기 모두 확인 플래그가 필요하고(`find_units_needing_confirm` 공유), 옛 문서는 `detach_units`, 새 문서는 `sync_new_doc_targets` 전체 맞추기로 이어진다.
  - 정한 것: 나누기 `at`은 오른쪽 조각 첫 글자 위치라 범위 이음 글자 위면 `invalid_offset`(빈 조각은 단위 앞뒤가 빈 글자가 아니라 나누기로는 생기지 않는다). 합친 단위는 판정 대신 합친 단위들의 같은 언어, 묶인 칸 문장의 언어 바꾸기는 그룹 단위 판단도 본다(R31). 은퇴하거나 언어가 바뀐 단위는 한/영 짝에서 빠지고 되돌려도 짝은 되살리지 않는다.
  - 리뷰 반영: 경계를 제자리에 다시 놓거나 단위 하나의 범위를 그대로 골라 만들면 같은 범위를 새 ID로 다시 만들어 확정 판단을 떼고 표시 ID를 바꿨다. 새 범위가 은퇴할 범위와 같으면(모음 비교) 아무것도 쓰지 않는다. 칸 문장 조각의 표·행 번호는 첫 범위 칸 블록에서 가져온다(R33, Task 14 행 나누기가 이 값으로 칸을 묶는다).
- **계획 1 Task 14: 표 행·레이아웃 표·한/영 짝** — 편집 종류 셋(`split_table_rows`·`merge_table_rows`·`set_layout_table`)은 Task 13 쓰기 길 하나에 얹었다. 표·행 단위는 은퇴·생성하고 칸 문장은 제자리에서 `group_unit_id`만 옮기며, 그 옮김(`regrouped`)과 표 표시(`layout_changes`)를 기록해 되돌리기·다시 하기가 같은 ID로 뒤집는다. 다시 묶이는 칸도 확인 대상이라 옛 문서는 레이아웃 칸의 자기 판단을 떼고(이력 cause `regrouped`), 새 문서는 미배정이 아닌 칸·표 새 문장을 새 문장 쪽 떼어 내기(`detach_targets`, R32)로 미배정·보류 처리한 뒤 다시 맞춘다. 표 표시가 바뀌면 코드 짝을 다시 제안해 한/영 두 열 레이아웃 표가 이웃 짝이 된다. 짝 API(`pairs.py`)는 사람 짝=확정·human, 제안 짝 단위는 그 제안을 지우고, 확정 짝 단위는 409.
  - 정한 것: 행을 넘어 합친 칸은 행으로 나누기 전에 나눠야 하고(422 `cell_spans_rows`), 칸 문장이 없는 표는 나누지 않으며(`empty_table`), 표 경계를 넘어 합친 레이아웃 칸이 있으면 그 표를 데이터 표로 묶지 않는다(`cell_crosses_table`). 짝을 풀면 문서 revision이 오르므로 DELETE도 새 revision을 돌려준다.
  - 리뷰 반영(R34): 레이아웃 표의 이웃 짝이 표 앞뒤 문단까지 끌어들였다. 코드 짝 구간은 글자 단위의 표(표 밖은 None, 칸 안의 표는 그 표)가 바뀌는 자리에서도 끊고, 그림·표 단위 같은 중립 단위는 경계로 세지 않는다(데이터 표 앞뒤 문단 짝은 그대로).
- **계획 1 Task 15: 결과물 A·B·C·요약 숫자·C 순서 바꾸기·진행 숫자** — `snapshot.py`가 묶음을 DB 표마다 질의 한 번으로 읽고(결과물 A 13회, 단위 수 무관), `outputs.py` 순수 함수가 보낸 곳·칸 순서·신규 판정을 한 벌만 두고 A·B·C·요약이 함께 쓴다(묶음 ID는 `groups.py` 접기 그대로). 진행 숫자는 SQL 집계 한 번으로 목록·개요·관리 목록(R7)에 싣고, 순서 바꾸기는 묶음 revision과 `manual_order`를 쓴다.
  - 정한 것: 입구 2 새 문장의 칸 안 순서는 짝지은 옛 단위가 아니라 새 문서의 실제 자리(스펙 §6.7). 표 새 문장은 신규 줄에서 빼고(칸이 따로 나온다), 칸 새 문장이 빠진 칸 문장은 표의 보낸 곳을 글 없이 따른다. 동시 편집이 끼어든 출처 연결은 스냅숏 단위만 남긴다.
- **계획 1 Task 16: 언어별 Excel 내보내기·흐름도 그림** — `excel_export.py`가 Task 15 결과물(A·B·C·요약)을 옮겨 쓰기만 하고, 모든 글 칸은 `write_text_cell` 하나로 쓴다(못 쓰는 제어 문자는 `�`로 바꾸고 `data_type="s"`·`quotePrefix`로 `=`·`+`·`-`·`@` 글이 수식이 되지 않게 — DB 원문은 그대로). 32,767자(UTF-16 단위)를 넘는 글은 다음 줄에 이어 싣고 표시 ID 칸에 `(이어짐)`. 흐름도는 `flow_image.py`(Pillow, 저장소에 넣은 NanumGothic OFL)로 그리고 열마다 문서 노드 30개까지만 그려 그림 크기를 묶되 미배정·삭제·이동 노드는 건수와 무관하게 늘 그린다(스펙 §7.13 B). 엔드포인트는 `GET /api/bundles/{id}/export.xlsx?lang=`(멤버·모든 상태), 파일 생성 실패는 500 `export_failed`로 저장 실패와 구별하고 기록 `export`를 남긴다.
  - 정한 것: 결과물 C는 문서·칸·항목·표 칸을 들여쓰기 열로 쓰고 삭제·이동은 끝에 따로 두며, A의 `종류`·`제목`·`시각`은 시트가 한 줄 머리라 `보낸 곳 종류`·`새 문서 제목`·`확정 시각`으로 풀어 적는다. 정보 시트에는 만든 시각(KST)도 더했다.
- **계획 1 Task 17: 검토 흐름·검토 요청 조건·다음 행동** — `review.py`가 결과물과 같은 스냅숏(+ 질의 둘)으로 막는 이유·알림·다음 행동을 계산해 검토 요청 때 잠금 안에서 다시 가리고(422 `not_ready`), 개요 `next_action`과 `GET …/review/readiness`가 같은 계산을 쓴다(질의 15회, 단위 수 무관). 전이는 잠금 → revision → 현재 상태(409 `invalid_transition`) 순이고, 작업 중으로 돌아가면(되돌리기·다시 열기) 의미 검토 확인을 모두 거짓으로 되돌린다.
  - 정한 것: 검토자는 활성 계정만 센다(퇴직 검토자만 남으면 `no_reviewer`). 장비 SOP 알림은 문서마다 하나(`doc_code`, `slot_keys`)이고 `sentence_warnings`는 경고가 붙은 새 문장 수다. 바뀐 항목이 없는 확인 저장은 revision을 올리지 않는다(멤버 저장과 같다).
  - 리뷰 반영(R35): 개요마다 불리는 검토 조건 계산은 원문 글자를 읽지 않는다 — `load_bundle_snapshot(include_text=False)`가 단위·새 문장 글자 열을 SELECT에서 빼고 빈 글로 채운다. 새 묶음 만들기 응답은 조건 계산 없이 `upload_documents`.
- **계획 1 Task 18: 합성 자료 생성기·처음부터 끝까지 테스트** — `scripts/synthetic_sop.py`가 QC Centrifuge 합성 묶음(옛 DOCX 4·PDF 1, 입구 2 WI-04, To-Be xlsx)과 기대 정답 `SYNTHETIC_expected.json`을 같은 바이트로 만들고(zip·속성 시각 고정), 정답 글자를 문서와 한 곳에서 정한다. `test_sop_e2e.py`는 저장을 모두 정답에서만 만들어 업로드→편집→배정·짝 맞추기→누락 거절→검토 완료를 몰고, 두 작성자의 결과물 형식이 같은지 본다.
  - 정한 것: 모든 파일 이름이 `SYNTHETIC_`로 시작해야 해 정답 파일도 `SYNTHETIC_expected.json`이다. 템플릿에 N/A 칸이 없어 `tobe_na_slots`를, 언어·외부 이동 문서·일괄 처분·같은 글자 확정을 나타내려 답에 `lang`·`move_target_code`·`bulk`·`identical`을, 기대 숫자로 `summary`·`flow_edge_total`을 선택 키로 더했다. 메인 추출기는 글 상자 도형을 캡션 없는 그림 단위로도 내므로 정답이 그 그림을 지운다.
- **계획 1 Task 19: 로컬 데모 시드** — `scripts/seed_sop_demo.py`가 합성 묶음 셋(쪼개기 직후·분류 절반·검토 대기)을 `TestClient(app)`+`X-Dev-User`로 만들어 화면과 같은 API 경로를 타고, 모는 쪽은 E2E 테스트에서 `scripts/sop_demo_driver.py`로 옮겨 시드와 테스트가 한 벌을 쓴다. 가드는 `reset_db`와 같은 HR postgres 판정(`count_hr_rows` 공개)에 `AUTH_MODE=dev`를 더했고, 같은 제목 묶음은 건너뛰며 만들다 실패한 묶음은 지운다(제목만 남으면 다음 실행이 건너뛰어 데모가 덜 만들어진 채 굳는다).
  - 정한 것: "절반"은 입구 1 답 수의 절반을 group 경계에서 끊는다(입구 2 문서의 답은 미배정). `DEV_ENFORCE_PERMISSIONS=true`면 데모 권한에 `bundle.create`가 없어 403이라 docstring에 적었다.
- **계획 1 Task 20: 문서·v0.2.0** — CLAUDE.md(`app/sop/` 구조, "SOP 규칙 이중 사용 지점" 체크리스트, 메모리 2G·글꼴 반입 제약 행, 데모 시드 명령)·README·백업 문서("덤프가 SOP 원문을 담아 대외비")·설계 문서(계획 1이 정한 세부를 해당 절에 "(계획 1에서 정함)" 한 줄씩)를 갱신하고 서비스 버전을 0.2.0으로 올렸다(CHANGELOG, 미배포). `setup-once.md`의 "권한 4개"는 7개로, 상단 바 버전 기대값은 고정 문구 대신 "배포한 버전"으로 바꿨다. 태그 `v0.2.0`은 전체 리뷰 뒤 컨트롤러가 단다.
- **계획 1 최종 리뷰 반영**
  - 스냅숏 읽기 경합: 표마다 따로 읽는 사이 업로드·삭제가 커밋되면 KeyError로 결과물·개요가 500이었다. 묶음 행에 FOR SHARE를 먼저 걸고(쓰기는 모두 FOR UPDATE를 먼저 잡는다) 읽기 경로는 다 읽은 뒤 커밋해 순수 계산 동안 쓰기를 막지 않는다(검토 요청은 잠금을 쥔 채라 끝내지 않는다). 잠금이 없는 sqlite를 위해 뒤 질의는 첫 질의의 추출 id로만 거르고, 판단 행 없는 옛 단위는 미배정으로 읽는다. 일회용 postgres 16에서 잠금 대기(쓰기 중 로더 대기·로더 중 쓰기 대기)와 SOP 스위트 434건을 확인했다. 도중 커밋 테스트는 Postgres에서 서로를 기다리므로 sqlite 전용이다.
  - 로그의 원문: SQLAlchemy가 DB 오류 메시지에 바인딩 값을 실어 500 트레이스백으로 블록·단위·새 문장 글자가 로그에 남을 수 있었다 — 앱·마이그레이션 엔진 모두 `hide_parameters=True`. 문서 내용·파일 이름에서 채우는 `String(n)` 컬럼을 전수 점검해 넘칠 수 있던 셋을 막았다: 그림 관계 대상(`image_part`)은 버리고 블록 플래그 `image_part_too_long`, 긴 조항 번호 구역 이름은 200자로 자르고, 파일 이름 제목은 NFC가 글자를 늘릴 수 있어 500자로 자른다.
  - 칸 없는 "그대로" 표: 표 새 문장 하나만으로 확정되어 결과물 A가 칸 문장을 빈 확정 글로 "그대로"라 적었다(R27 위반). 그대로인 표·행은 묶인 활성 칸 문장마다 칸 새 문장이 정확히 하나여야 하고(422 `table_cells_missing`), 입구 2 칸 새 문장은 parent_key 없이 지금 부모로 센다. 칸을 빼려면 표 구성 변경과 사유 — 입구 2 닫힘 테스트도 그렇게 바꿨다.
  - 조항 번호 오탐: `5.2 일반 사항`의 일, `6.1 분석`의 분, `7.1 주의`의 주가 단위로 읽혀 번호·단위 경고가 났다. 한글 단위는 끝·한글 아닌 글자·정한 이음말(간·동안·이내·후·마다·씩·에서 …, 의는 뺌)이 뒤따를 때만 센다(단위 찾기와 조항 번호 판정이 같은 정규식). `3.4 시간 관리`는 `1시간 동안`과 구별할 수 없어 남은 오탐으로 테스트에 적었다.
  - 추출 자식의 서드파티 로그·경고가 stderr로 앱 로그에 섞이지 않게 자식 진입점에서만 `logging.disable`·`warnings.simplefilter("ignore")`.
- **계획 1 잔여 수정(v0.2.0 태그 전)**
  - 입구 2 칸 자리: parent_key 없이 묶인 칸 새 문장은 `cell_position_mismatch` 검사를 건너뛰어, 칸이 뒤바뀐 표가 "그대로"로 저장됐다. 칸 완비 검사의 부모 찾기를 `_find_parent_plan`으로 꺼내 두 검사가 같은 규칙을 쓴다.
  - NUL: Postgres text는 U+0000을 담지 못해(sqlite는 받아 준다) PDF 글꼴 맵이 낸 NUL이 업로드 500이었다. `read_pdf`와 MarkItDown 쪽을 `replace_unstorable_chars`(같은 길이 대체 문자)로 맞췄다(메인만 바꾸면 같은 줄이 누락 의심이 된다). 글꼴 맵이 낸 짝 없는 서로게이트도 같은 500이고 asyncpg 오류 메시지에 글이 실려 함께 바꾼다. JSON·폼 입력은 `schemas.NO_NUL`로 422, NUL 든 파일 이름은 긴 이름처럼 행을 남기지 못해 422 `invalid_file_name`. `AfterValidator`는 `StringConstraints` 뒤에 둔다(앞이면 길이를 공백 걷기 전에 잰다).
  - 스냅숏: 묶음 삭제의 FOR UPDATE를 기다리던 읽기가 깨어나 행이 없으면 500이던 것을 404 `bundle_not_found`로.
  - 문장 검사 다듬기: 이음말(내·당·경·와·과·보다·만·쯤·도, `초과`는 제외), 단위를 나누는 이음(또는·혹은·or·및·±), 부호 앞 `/`, 말라리아·마라톤 부정 오탐. 도·당을 받아 `2.3 초도 검사`·`6.1 분당 회전수`는 `3.4 시간 관리`처럼 구별되지 않는 남은 오탐이라 테스트에 적었다.
  - 문서: 명세에 칸 완비 규칙과 `revision`이 오르는 조건(순서만 바뀌면 안 오른다)을 적고, README 호출 예에 PowerShell 짝, CLAUDE.md 빈 글자 판정 이름, CHANGELOG 테스트 수(1031개)와 이번 동작 변화를 맞췄다.

## 2026-11-04

- **SOP Archivist 기반 세팅 v0.1.0 (Task 1–11 압축)** — SOP Restructuring T/F용 AI 에이전트를 템플릿에서 분기해(`feat/sop-archivist` → 공개 저장소 `Nocharm/sop-archivist`) 제품 기능 전에 bpm의 사내 인프라(서버 71번·포트 7777·Keycloak·HR 디렉터리·사내 GLM·백업·db-viewer)를 도메인 결합 없이 이식하고, 표 기반 권한 체계를 새로 두었다. 설계·계획: `docs/superpowers/specs/2026-11-04-sop-archivist-baseline-design.md`, `docs/superpowers/plans/2026-11-04-sop-archivist-baseline.md`. 주요 결정:
  - **스키마**: `create_all`+수동 `_ADDED_COLUMNS`(미등록 컬럼 500 반복 사고) 대신 Alembic을 처음부터 쓴다. 기동 때 head까지 자동 적용하므로 backend는 단일 워커다. 모델 변경 누락은 `test_models_match_migrations`, CHECK 제약은 마이그레이션된 DB에 직접 부딪쳐 확인한다.
  - **인증**: `keycloak|dev` 두 모드만. realm `ai-portal`을 다른 사내 앱과 공유하므로 토큰 `azp`가 `KEYCLOAK_CLIENT_ID`와 다르면 401이고 client id가 비면 전부 거부(fail closed)한다. 실패 사유는 응답이 아니라 서버 로그에만 남긴다(`%r` 이스케이프·200자). 로그인 복귀 경로는 URL 파서로 origin을 확인해 `//evil.com`류를 막고, PKCE는 `crypto.subtle`이 있을 때만 켠다(Keycloak은 필수로 걸지 않는다).
  - **직원 디렉터리**: HR 웹훅 동기화에 가드 3종·500건 청크를 두고 `source="hr"` 행만 지우거나 비활성화한다(dev 시드 행은 건드리지 않음). 전체 동기화는 모듈 잠금으로 동시에 둘이 돌지 않고, 실패 기록에는 예외 메시지 대신 클래스명+상태만 남겨 웹훅 주소가 새지 않게 했다.
  - **권한**: 개인/부서 부여 → 부서 체인 상속 → 역할 펼침, 더하기만. 판정은 `get_effective_access` 하나를 `require_permission`·`/api/me`·유효 권한 조회가 공유한다. 대상은 FK 없이 두어 개편으로 사라진 부서·사람의 부여도 `subject_missing`으로 보존하고, 역할은 부여가 남으면 지울 수 없다(409+RESTRICT). `/api/access/*`는 라우터 단 게이트, `/api/admin/*`는 엔드포인트별 권한과 전 라우트 순회 테스트.
  - **AI**: `ai_client`(GLM-5.3 사고량 kwargs·동시성 상한)를 이식하고 `call_ai_recorded`가 성공·실패 모두 사용량 한 행을 남긴다(원문 없음). 연결 테스트 오류는 주소·토큰을 뺀 503/502.
  - **프런트**: Next 16.4.3, 사내 공용 lib 이식(`sopa.` 키 접두). `humanizeApiError`는 상태 코드별 사람 말만 보이고(서버 원문은 422 검증 사유에만), 관리 화면은 권한별 탭이다. 평문 HTTP 대응은 `genId`·`copyText`.
  - **컨테이너**: 5서비스·7777·자동 할당 대역(ipam 없음), backend env 전부 `environment:` 매핑(`AUTH_MODE` 기본은 keycloak으로 닫음). 백업 사이드카는 `batch_job_runs`를 만들지 않고 Alembic을 기다리며, 디렉터리 `0700`·덤프 `0600`(직원 디렉터리 포함).
- **Task 12 운영 문서·CLAUDE.md·v0.1.0** — 배포 런북 4종(`docs/deploy/`)을 bpm에서 줄여 이식하고 CLAUDE.md(Commands·Architecture·체크리스트)·README·CHANGELOG `v0.1.0`(서버 미배포)을 채웠다. 로컬 postgres 실측으로 bpm 복구 절차의 결함 둘을 고쳤다(새 볼륨 복원은 `--no-acl`, `DROP ROLE` 전에 `DROP OWNED BY`). `up -d`는 proxy를 다시 만들지 않고 nginx는 시작 때 푼 backend 주소를 계속 쓰므로, backend를 다시 만드는 단계는 `up -d backend && docker compose restart proxy`로 통일했다. 태그는 전체 리뷰 뒤 컨트롤러가 단다.
- **v0.1.0 전체 리뷰 반영** — 스펙 §5.3·§5.5대로 `/api/me`에 권한 출처(`sources`, `/api/access/effective`와 같은 모양, 이름 조회는 `app/access/sources.py` 공유)를 싣고 홈이 권한마다 역할·부서·직접 부여를 보여 준다. 그 밖에 i18n `t()`가 변수 값의 `$&`를 치환 패턴으로 읽던 버그, `.env.example`이 서버로 복사돼 `APP_SYSADMINS=dev.admin`·`HR_SYNC_INTERVAL_HOURS=24`로 시작하던 기본값(런북은 빈 값·0), CLAUDE.md의 `--rev-id 0005` 고정, 공개 저장소 문서의 로컬 절대 경로·"비공개" 문구를 고쳤다.
- **v0.2.1: 검토 대기 중 자기 역할 변경 금지** — 작성자가 둘이면 한 명이 자기를 검토자로 바꿔 자기 묶음을 검토 완료할 수 있었다(최종 검토에서 보류한 항목, 사용자 결정으로 막음). 검사는 `replace_bundle_members` 한 곳이라 `bundle.admin` 경로도 같이 막힌다. 작업 중에 미리 바꾸거나 다른 작성자가 바꿔 주는 길은 남겨 두었다(정식 승인은 Veeva).
- **프런트 병행 프롬프트** — 사용자가 프런트 1차를 별도 워크트리로 계획 2와 병행하기로 해서, 시작 프롬프트와 경계(frontend/만, 버전·main은 건드리지 않음)를 `docs/design/2026-11-06-frontend-first-pass-prompt.md`에 뒀다.
- **구현 계획 2(AI 층)** — 설계 §14 범위를 17개 태스크로 나눴다. 작업은 `load`(짧은 세션)·`compute`(세션 없음)·`apply`(묶음 잠금, revision 재확인) 세 단계이고, 번역 출처는 관계 묶음을 흔들지 않게 별도 칸으로 둔다. 프런트가 병행하므로 API 계약을 계획 문서에 먼저 적었다.
- **계획 2 사전 점검** — 실행 전 계획을 설계·코드와 대조해 어긋난 곳을 계획에 바로 고쳤다. `runner`↔핸들러 순환 import, `AiStr` 길이 상한, 깨진 서버 응답의 실패 코드, 밀린 제안의 `stale` 처리(채택률 `pending`), 요청 상한을 넘은 단위의 `limit_reached` 알림(프런트 계약에 추가)이 주요 항목이다.
- **계획 2 Task 1: 입력 경계 마무리** — v0.2.0 보고서의 짝 없는 서로게이트 500은 pydantic이 이미 422로 거절하는데 기본 422 본문의 `input`이 그 글자를 되돌리다 응답 인코딩이 깨지는 것이 원인이었다. 그래서 `RequestValidationError` 핸들러가 `type·loc·msg`만 돌려주게 해 값이 응답과 로그로 되돌아가지 않게 하고(프런트는 `msg`만 읽어 영향 없음), 저장 못 하는 글자의 판정은 `segment.has_unstorable_char`로 모았다.
- 선택 칸(`BundleUpdateIn.description`·`TargetIn.text`)은 `| None`에 `Field` 상한을 걸면 오류 종류가 `too_long`이라 `StringConstraints`+`NO_NUL`을 `Annotated`로 걸었다.
- **계획 2 Task 2: AI 호출 경계** — 임베딩은 채팅과 서버·모델이 달라 `EMBED_*`를 따로 두되 동시성 세마포어는 `call_ai`와 공유한다(동시 상한이 전체 AI 부하 기준이라서). 느린 AI 호출 동안 DB 연결을 잡지 않으려고 `call_ai_recorded`에서 세션 인자를 없애고 `record_ai_usage`가 호출 뒤 자기 짧은 세션으로 기록한다. `ping_ai`는 권한 판정이 잡은 요청 세션을 호출 직전에 닫는다.
- 실패 기록이 실패해도 원래 AI 오류를 가리지 않는 동작은 그대로이고, 그 경고 로그는 트레이스백 대신 예외 클래스 이름만 남긴다(값이 로그에 실리지 않게).
- **계획 2 Task 3: 스키마 0007** — AI 작업·제안·지침·임베딩 표 4개와 판단·새 문장·짝의 `suggestion_id`(제안이 지워져도 행은 남는 SET NULL), 번역 출처 칸 `translation_source_unit_id`(`TargetSource`와 따로, 단위가 지워지면 CASCADE)를 더했다. 지침의 "키당 활성 하나"는 부분 유일 인덱스라 sqlite·Postgres 방언 인자를 둘 다 달았고, sqlite는 길이를 강제하지 않아 코드 값 튜플이 컬럼 길이에 들어가는지를 테스트로 묶었다.
- `ai_suggestions`의 CHECK 둘은 `result`·`adoption`(`kind`는 작업 쪽 CHECK가 막는다). 마이그레이션은 일회용 Postgres 16에서 upgrade·downgrade·`alembic check`와 제약·CASCADE 동작을 실측했다.
- 묶음을 지우면 제안 행마다 SET NULL이 `suggestion_id` 3곳(판단·새 문장·짝)과 `ai_jobs.document_id`를 찾으므로, 프로젝트의 "CASCADE·SET NULL이 닿는 FK는 인덱스" 관례대로 네 곳에 인덱스를 달았다(표 전체 순차 스캔 방지).
- **계획 2 Task 4: 지침·프롬프트 버전** — 규칙 문서와 프롬프트 4종은 `app/sop/ai/seeds/`에 둔다(도커 이미지가 `app/`만 복사). `rules.md`는 도메인 문서의 바이트 복사본이라 테스트가 같음을 지키고, 기동 때 버전이 없는 키만 v1 활성으로 시드한다. `prompt.pair`는 일부러 없다(한/영 짝은 임베딩과 사람). Excel 정보 시트의 지침 버전은 `"-"` 대신 활성 규칙 버전(`rules v1`)이다.
- 새 버전 번호를 `max+1`로 셀 때 "그 키의 모든 행을 FOR UPDATE로 읽기"는 막아 주지 못했다(일회용 Postgres 16에서 동시 생성 6건 중 UNIQUE 위반): 기다리던 쪽은 앞선 쪽이 새로 넣은 행을 못 본다. 그래서 키의 가장 오래된 행 하나를 뮤텍스로 잠근 뒤 번호를 따로 읽고, 활성화는 이전 활성을 먼저 끄는 벌크 UPDATE로 순서를 고정한다(부분 유일 인덱스).
- **계획 2 Task 4 수정: 지침 버전 경로 범위** — `version` 경로 값에 하한 1·Postgres INTEGER 상한을 걸었다(기존 `IdPath` 관례). 상한 밖 값은 sqlite에선 404지만 Postgres에선 비교 중 500이 되는데 sqlite 테스트는 이를 못 본다. 권한 의존성이 먼저라 권한 없는 사람은 여전히 403이다.
- **계획 2 Task 5: 작업 실행기와 진행 API** — 뒤따르는 모든 AI 작업이 얹히는 틀이다. 상태 전이는 `running`인 행에만 걸어 그사이 온 취소가 실패·낡음으로 덮이지 않고, 워커가 종료로 끊은 작업은 `running`으로 남겨 재시작이 회수한다(세 번째로 끊기면 `failed`/`interrupted`).
- 적용 단계는 설계의 `lock_bundle` 대신 `session.get(with_for_update=True)`로 읽기와 잠금을 한 문장으로 했다(`ingest`와 같은 방식). 일회용 Postgres 16에서 잠금을 기다리는 동안 묶음이 지워지면 `lock_bundle`의 refresh가 `InvalidRequestError`를 내는 것을 확인했고, sqlite는 행 잠금이 없어 테스트로 보이지 않는다.
- `scope_required`는 다른 AI 거절과 같이 `detail.code`로 읽히도록 업무 규칙 거절로 내고, 범위 목록 상한은 넘친 단위가 422가 아니라 `limit_reached`로 돌아가게 작업 상한보다 크게 뒀다. 묶음 목록(`BundleListItem`)은 `build_bundle_out`을 타지 않고 계약도 `BundleOut`뿐이라 `ai_jobs`를 더하지 않았다.
- **계획 2 Task 5 수정: 핸들러 import 실패** — `process_job` 안의 지연 import가 `try` 밖이라 핸들러 모듈이 깨지면 예외가 태스크로 새어 작업이 `running`에 갇혔다. import를 `try` 안으로 옮겨 그 작업의 `failed`/`internal`로 끝낸다.
- **계획 2 Task 6: 임베딩 캐시와 유사도** — 임베딩 호출의 모든 실패(HTTP·망가진 본문·NaN·영벡터)를 재시도 뒤 `EmbeddingUnavailable("failed")` 하나로 모아 Task 8이 `reason`(`disabled`/`failed`)으로 검색 상태를 가른다. 캐시는 배치마다 써서 뒤 배치가 실패해도 앞 배치가 남고, 쓰기는 dialect별 `on_conflict_do_nothing`이라 같은 글의 동시 삽입이 충돌하지 않는다(일회용 Postgres 16에서도 확인). 테스트 conftest에 `EMBED_ENABLED=false`를 고정했다(켜져 있으면 lifespan 워커가 `run_jobs()`와 겨룬다).
- **계획 2 Task 6 수정: 캐시 조회 나눠 읽기** — 캐시 읽기가 글 해시 전부를 한 `IN (...)`에 실어 asyncpg 바인드 상한(32767)을 넘으면 `EmbeddingUnavailable`이 아닌 DB 오류로 작업 전체가 내부 실패가 됐다. 저장소 규칙대로 `select_in_chunks`(`IN_CHUNK_SIZE`)로 나눠 읽고, 이 함수의 타입은 정수 id와 문자열 해시를 함께 받게 `ChunkKey`로 넓혔다(동작 불변).
- **계획 2 Task 7: LLM 경계와 맥락** — 원문은 시스템 메시지가 아니라 사용자 메시지의 nonce 구분 줄 사이 JSON 한 줄로만 간다(줄바꿈이 이스케이프라 원문이 닫는 줄을 흉내 낼 수 없다). 프롬프트 시드가 모델에게 알리는 표지(`<<<DATA {nonce}>>>`)와 코드가 내보내는 표지가 갈라지지 않게 테스트로 묶었다. 재시도 대상은 시간 초과·5xx·연결 오류에 깨진 본문까지(`server_error`)이고, 본문이 객체가 아닐 때 나는 `AttributeError`도 여기 넣었다(브리프는 네 예외만 적었다). 설정 오류는 호출 전에 `config`로 가려 사용량 행을 남기지 않는다.
- `load_unit_context`는 질의 5번 고정(단위·순서·이웃 글·첫 블록 절·표 칸)이다. 이웃은 순서 열만 읽어 두고 뽑힌 단위의 글만 가져오며, 표 단위의 이웃에서는 자기 칸 문장을 뺀다(표 Markdown이 이미 싣는다). 표 행 단위도 전체 표를 싣는다(큰 표를 행마다 보내면 프롬프트가 커지는 비용은 Task 8에서 보고 정한다). 일회용 Postgres 16에서 질의 수와 조각 읽기를 확인했다.
- **계획 2 Task 7 수정: 깨진 응답 분류·표 맥락 크기** — UTF-8이 아닌 200 본문(`UnicodeDecodeError`)과 글이 아닌 `content`(목록·숫자)가 분류를 건너뛰어 재시도 없이 `internal`로 끝나거나 `parse_reply`에서 터졌다. 둘 다 깨진 본문으로 보고 `server_error`로 재시도한다. 표 맥락은 칸 번호(DOCX `gridBefore`·`gridSpan`에서 옴)로 격자를 만들던 탓에 조작한 파일의 칸 하나가 메모리를 채울 수 있었다. 실제로 칸이 있는 행·열만 남겨 압축하고 앞쪽 200행·50열·2만 자로 자르며, 표 하나는 호출마다 한 번만 그린다.
- **계획 2 Task 8: To-Be 칸 후보 추리기** — 임베딩이 꺼진 것(`no_index`)과 호출이 끝내 실패한 것(`embedding_failed`)은 같은 글자 유사도 폴백이어도 다른 `retrieval` 상태로 남겨 Task 9·화면이 둘을 구분한다. 하위 칸 라벨은 도메인 문서가 "넣는 것"을 비워 둔 칸이라 이름 앞에 상위 칸을 붙여(`Procedures > Troubleshooting`) 라벨만으로 어느 칸인지 보이게 했다. 후보 키는 문서 순서 열 순으로 `c1`부터 매겨 같은 입력이면 같은 키다.
- **계획 2 Task 8 수정: 제목 없는 문서 라벨** — `TargetDoc.title`은 비어 있을 수 있고 문서를 가르는 값은 번호뿐이라, 빈 제목 문서 둘이 같은 라벨(` / Purpose: …`)을 내고 WI 머리가 `()`가 됐다. SOP·WI·부모 모두 `title or code`로 쓴다(Excel 내보내기와 같은 폴백).
- **계획 2 Task 9: 분류와 고쳐 쓰기** — 첫 실제 작업 핸들러다. 낡음은 판단 revision에 글자·언어 해시를 더해 본다(언어 고치기는 판단 revision을 안 올리는데 언어별 고쳐 쓰기를 어긋나게 한다). 고른 자리는 적용 때 `list_candidates`를 다시 돌려 확인해 N/A·단계 삭제·입구 변경을 한 규칙으로 잡고, 표·행·그림은 자리만 고른다(글자는 그대로).
- 제안 하나가 짝을 덮으므로 일부 단위만 다시 받아도 제안을 통째로 걷는다(남기면 새 문장 없는 `ai_suggested` 판단이 생긴다). `GroupTargetOut.suggestion_id`는 계획상 Task 10 몫이지만 이 작업의 시험이 읽어 먼저 더했고, `fake_ai` 픽스처는 시험 인자로 쓰면 import가 F811이라 `conftest.py`에 뒀다. 일회용 Postgres 16에서 적용·교체·표·무효 경로를 IN 조각 2로 돌려 확인했다.
- **계획 2 Task 9 수정: 검토 판정 반영** — 문서 범위는 미배정만 받는다. 끝난 앞쪽을 다시 받으면 작업 상한을 넘는 문서의 뒤쪽이 영영 처리되지 않아서다(§7.8). 고른 단위는 AI가 쓸 수 있는 짝을 함께 보낸다(§7.8 "대상 단위(와 짝)", 제안은 확정이 아니라 §7.7의 "담긴 것만"과 부딪치지 않는다). 제안 기록에 고쳐 쓴 문장을 남겨(§6.11) 밀린 뒤에도 글이 사라지지 않게 했고, AI 경고는 Excel이 읽는 `check_sentence` 모양으로 맞췄다. 사람이 정한 짝을 지키는 상태 조건 두 개에 시험을 달았다.
- **계획 2 Task F1: 프런트 1차 요청 세 건** — 보낼 곳 없는 보류가 `POST /groups/save`에서 `assigned_without_targets`로 막혀 있어(§6.8 미배정 → 보류, 쪼개기 `H`) `UnitDecisionIn.disposition`에 `unassigned`를 더하고 보류 저장에서만 새 문장 없이 받는다(확정이면 `hold_required`). 그 상태는 시스템 보류 `hold_invalid`와 같은 모양이라 배정 지우기·검토 조건(`units_on_hold`)·결과물 A·AI 대상 고르기는 고칠 것 없이 시험으로 묶었고, `list_identical_candidates`는 이미 상태까지 걸러 같은 시험으로 닫았다.
- `GET /api/bundles` 항목에 `is_synthetic`, `/units` 행에 `pair_id`(`/documents/{id}/view`와 같은 뜻, `select_in_chunks`로 질의 하나)를 더했다. 목록 키 집합을 고정하던 기존 단언(`test_list_shows_only_my_bundles_with_my_role`)에 `is_synthetic`을 넣었다.
- **계획 2 Task 10: 사람 확정과 채택 기록** — 판정은 제안 기록(`content`)을 이 저장에 담긴 단위 몫만 꺼내 견주고(짝이 제안 하나를 나눠 쓴다) 먼저 정한 판정이 남는다. 채택이 기록된 제안은 짝 다른 쪽을 다시 받아도 `stale`로 바꾸지 않고, 보류만 한 쪽은 밀린 뒤 확정해도 채택률에 들게 `as_is`·`edited`·`rejected`는 결과와 무관하게 센다. `pending`은 사람이 아직 정할 수 있는 제안만이다 — 편집으로 은퇴해 아무 판단·새 문장도 가리키지 않는 제안을 세면 대기가 영영 줄지 않는다(그 제안은 `applied`에는 남는다).
- 브리프 밖 하나: 보류한 제안 단위는 일괄 처분을 지날 수 있어(`dispose_units`의 409는 `ai_suggested`만) 거기서도 채택을 남긴다. 표·칸은 제안 기록에 글이 없어 원문 그대로를 제안 모습으로 본다. `test_person_owned_mate_survives_reclassify_of_other_side`의 결과 단언은 확정이면 `applied`로 바꿨다(결정 이월). 일회용 Postgres 16에서 IN 조각 2로 채택·분류 시험을 돌렸다.
- **계획 2 Task 10 수정: 표 구성 변경·사람 변경 종류** — 칸 글이 같은 표를 다른 격자로 저장해도 `as_is`가 됐고 첫 판정이 남아 고칠 길이 없었다. 표의 "그대로"는 격자·칸 자리까지 같을 때뿐이라(§6.7) `table_restructured` 저장은 `edited`다. `text`를 비운 변경 종류 이어받기는 AI 글이 있는 행에만 둔다 — 사람이 쓴 새 문장은 출처를 바꾸고 비워 보내면 예전처럼 `change_type_required`다(§6.7 사람이 고른다).
- **계획 2 Task 11: 번역 제안·결과물 번역 줄** — 번역은 출처 연결 없이 `translation_source_unit_id`로만 단위를 가리켜 관계 묶음·닫힘·커버 숫자를 흔들지 않고(칸 번역만 부모로 그 표에 묶인다), 자리는 출처 새 문장에 잠근다(사람은 글만 고치고, 비운 자리는 지금 값). 번역 행에 출처 새 문장 칸이 없어 "같은 번역"은 제안 기록의 `source_target_id`로 가린다 — 단위·언어만 보면 나눔의 둘째 작업이 첫 조각의 번역을 밀어낸다. 합친 새 문장은 어느 출처로 물어도 번역이 하나다.
- 떼어 내기와 AI 재분류가 출처를 지우면 AI 번역은 지우고 사람이 정한 번역은 보류한다(§7.5). 표가 지워질 때 칸 번역이 CASCADE로 조용히 사라지지 않게 표에서 떼어 남기고, 은퇴한 단위의 보류 번역은 결과물 A 끝에 위치 없이 보인다. 제안 기록에는 계약의 네 칸에 `text`를 더했다(§6.11, 밀린 뒤에도 글이 남게 — Task 9 `rewrites`와 같은 이유). 일회용 Postgres 16에서 IN 조각 2로 번역·채택·분류·판단·입구 2·결과물 시험을 돌렸다.
- **계획 2 Task 11 수정: 출처가 바뀌면 번역 다시 보게 하기** — 번역은 단위만 가리켜서, 사람이 출처를 지우거나(배정→삭제) 합친 새 문장의 다른 출처를 떼거나 입구 2 새 단위가 은퇴해도 `confirmed`로 남아 옛 글의 번역이 결과물로 나갔다. 찾는 열쇠를 출처 새 문장(제안 기록 `source_target_id`)으로 바꾼 `sweep_translations` 하나로 모았다(AI 번역은 지우고 제안 `stale`, 사람이 정한 번역은 보류). 저장의 지운 출처와 글·자리가 바뀐 출처(같은 저장에 담긴 번역은 빼고, AI 글 그대로 확정은 변경이 아니다), `detach_units`, `PUT /targets/order`의 단계 변경, 입구 2 다시 맞추기의 자리 변경이 부른다.
- 번역 줄의 단계 변경은 `PUT /targets/order`도 `translation_locked`로 막아 잠금이 모든 쓰기 길에서 같다. 이전 번역은 출처 새 문장이 없어진 것까지 보고, 확정·보류 확인은 합친 새 문장도 새 문장 기준으로 본다. 무효 응답은 이제 이전 AI 번역을 지우지 않는다(분류와 달리 보류가 없어 쓸 수 있는 글만 잃는다). 일회용 Postgres 16에서 IN 조각 2로 JSON 경로 질의를 확인했다.
- **계획 2 Task 11 수정 2: 보류된 번역이 출처를 따라감** — 번역의 자리는 출처와 같아야 하고(§7.9) 잠겨 있어서, 출처가 옮겨 간 뒤 옛 자리에 보류해 두면 사람이 고친 번역을 지우는 수밖에 없었다. `sweep_translations`가 남기는 번역을 출처 자리(문서·칸·단계·부분·절 경로)로 옮기고, 같은 저장에 담겨 보류되지 않는 번역도 같은 이유로 옮긴다. 출처가 없어졌으면 자리는 그대로다.
- **계획 2 Task 11 수정 3: 표 칸 번역 규칙 마무리** — 표 저장은 닫힘 때문에 칸 번역을 늘 담아서, 같은 저장에 담겼다는 것을 면제로 보면 칸 글을 고쳐도 옛 번역이 확정으로 남았다. 면제는 그 저장이 번역 글을 고쳤을 때뿐이고, 되보낸 번역은 아예 쓰지 않고 쓸어 낸다(쓰면 AI 번역이 확정이 되고 채택이 남는다). 자리 잠금은 출처의 저장 뒤 자리도 받아 표를 통째로 옮기는 저장이 통과하고, 끝자리는 늘 출처의 자리다. 트리거에 칸 좌표·부모·출처 단위 집합을 더했고 번역은 좌표·부모까지 따른다. 재분류 쓸기는 다시 지우기 전으로 옮겼다(표와 함께 CASCADE로 사라진 AI 번역의 제안이 `applied`로 남았다).
- **계획 2 Task 12: 입구 2 짝 계획** — 계획 작업은 LLM을 부르지 않고 묶음 전체를 한 번에 묶는다. 문장 그룹만 `match` 작업으로 쌓고 표·그림·남은 항목은 바로 제안을 쓰는데, 작업이 `match_plan`이어도 제안 종류는 `match`이고 문서는 그 항목의 것이라 같은 종류 규칙·화면·문서 거르기가 한 벌로 돈다. 낡음은 항목마다 봐서 바뀐 행이 든 그룹만 건너뛰고, revision이 못 보는 언어 고치기가 같은 언어 규칙을 깨지 않게 적용 때 글·언어까지 견준다. 빈 글은 임베딩에 보내지 않는다(서버가 거절하면 묶음 전체가 임베딩을 잃는다).
- 다시 돌리기가 입구 2 새 문장을 지우면 새 문서의 글이 사라져, Task 13 몫이던 `clear_previous_suggestion`의 새 문장 처리를 여기서 고쳤다(출처를 떼고 미배정으로, 번역 쓸기도 탄다). 판단 없는 신규 제안도 걷게 `targets`를 받는다. 브리프 밖 결정 둘: 격자가 같아도 옛 칸 문장이 남으면 그대로로 저장할 수 없어(`table_cells_missing`) 표 구성 변경으로 제안하고, 묶음 전체 요청의 `already_queued`는 가리킬 단위가 없어 `unit_id: 0`으로 낸다. 일회용 Postgres 16에서 IN 조각 2로 계획·분류·번역·채택 시험을 돌렸다.
- **계획 2 Task 12 수정: 반복 글자·글자 없는 단위** — 같은 문장이 되풀이되면 점수가 모두 같아 N:M이 되고, 한쪽으로 줄이면 거짓 나눔과 거짓 삭제 후보가 나왔다(§13 "같은 문장 반복"). 글이 똑같은 항목을 먼저 id 순으로 1:1로 잇고 그 행·열을 지워 남는 항목이 다시 붙지 못하게 했다. 이 짝은 한 번에 확정이 아니라 변경 종류 작업으로 간다. 표·그림은 서로 최고인 간선만 쓰면 문장 경로가 지키는 쌍을 잃어서, 같은 별을 만든 뒤 별마다 가장 높은 쌍만 남긴다.
- 캡션 없는 그림처럼 글자가 없는 단위는 비교할 수 없어(§7.10 사람이 손으로) `load`에서 빼고, 그래서 삭제 후보·신규가 되지 않고 임베딩에도 가지 않는다. 표 칸 숫자 경고는 제안 행에도 실어 `SuggestionOut.warnings`로 읽히고, 계획이 쓴 표·그림·삭제 제안이 `POST /groups/save`로 확정되는 것을 시험으로 묶었다.
- **계획 2 Task 13: 입구 2 변경 종류 제안** — 문장 그룹마다 LLM에 변경 종류만 묻고 새 문장 글은 그대로 둔 채 출처만 잇는다. 나눔·합침과 같은 글자가 응답보다 먼저라 분류의 `decide_ai_change_type`을 그대로 쓰고, 그룹은 한 덩어리라 한 행만 바뀌어도 통째로 `stale`이다.
- 채택은 새 문장의 글·자리가 잠겨 있어 출처만 견준다(같으면 그대로, 모두 비면 버림, 그 밖은 고침). 사람이 출처를 바꾸면 옛 단위 처분도 따라 바뀌어 처분 검사를 빼고 제안의 새 문장으로 범위를 잡는다. 삭제 후보는 처분만 보고, 판단 행이 없는 신규는 새 문장에서 찾으며 지울 때는 `reset_target` 전에 버림을 남긴다. 제안 기록에 칸 연결이 없어 표는 표 새 문장만 견준다.
- **계획 2 Task 13 수정: 문서 걸친 짝과 제안 종류 채택** — 나눔은 같은 새 문서 안에서만이라(§6.7, §6.9) 문서에 걸친 1:N은 모습만 `split`이고 종류는 새 문장마다 그 문서 안의 수로 정한다. 짝 하나와 표는 LLM·코드가 낸 것이 종류뿐이라 종류만 고쳐도 `edited`로 세어 채택률이 지침을 고치는 근거가 되게 했다.
- 글과 종류를 비워 보내면 두 입구 모두 제안을 받는다. 입구 2는 `ai_text`가 없어 제안이 있고 출처가 그대로일 때만 받고, 손으로 맞춘 짝과 출처를 바꾼 저장은 여전히 422다. 계획 뒤 언어를 고치면 revision이 그대로라 `load`에서 언어가 갈린 그룹을 낡음으로 끝내고, 시드는 띄어쓰기만 다른 짝을 `tone`으로 옮겼다(글이 다르면 그대로일 수 없다).
- **계획 2 Task 14: 한/영 따로 짝 제안** — 임베딩만 쓰는 작업이라 LLM·지침이 없고, `POST /pair`는 `require_ai_enabled` 대신 임베딩 관문(409 `embedding_disabled`)을 건다(채팅이 꺼져 있어도 돈다). 문서 하나에 작업 하나로, 짝 없는 활성 한글·영어 글자 단위(표·행에 묶인 칸 문장은 코드 짝처럼 제외)를 서로 최고이고 `PAIR_THRESHOLD` 이상인 1:1만 `suggested`·출처 `ai` 짝으로 쓴다. 낡음은 쌍마다 봐서 호출 중 짝이 생기거나 은퇴하거나 언어가 바뀐 단위가 든 쌍만 건너뛰고, 배치가 바뀌거나 문서가 지워졌으면 작업이 `stale`이다.
- `confirm_pair`는 `as_is`, `delete_pair`는 `rejected`를 남기되 짝 행을 지우기 전에 쓴다(지운 뒤엔 `suggestion_id`로 제안을 찾을 길이 없다). `can_decide`에 `UnitPair.suggestion_id`를 더해 `pair` 제안도 `pending`에 잡힌다. 브리프 밖 결정: 임베딩이 꺼진 채 시작한 작업은 `config`, 호출 실패는 `connection`으로 끝내고, AI가 짝을 써도 문서 revision은 올리지 않으며(제안이라 열어 둔 화면의 저장을 막지 않는다).
- **계획 2 Task 14 수정: 바뀐 AI 짝 채택·같은 부분 안의 짝** — 사람이 `create_pair`로 AI 제안 짝을 대신하면 제안이 채택 없이 `pending`에서 빠졌다. 지우기 전에 짝의 단위 집합이 새 짝과 같으면 `as_is`, 다르면 `rejected`를 남긴다(코드 짝·이미 채택된 제안은 그대로). AI 후보는 본문 문장이 머리말·꼬리말·각주의 다른 언어 문장과 짝지어질 수 있어, 점수 행렬에서 부분이 다른 칸을 -inf로 가려 같은 부분의 최고만 쓰게 했다(표 경계는 넘는다 — 한글 표와 영어 표가 짝인 배치).
- **계획 2 Task 15: 복합 문장 나누기 제안** — 제안은 나눌 글자 위치(`offsets`)만 기록하고 단위·판단·새 문장은 건드리지 않는다(나누기는 사람이 `SplitOp`으로, 그래서 무효 응답도 분류와 달리 보류하지 않는다). 응답 조각이 원문을 빈 글자만 빼고 순서대로 그대로 덮을 때만 위치로 바꾸고(`find_split_offsets`, 아니면 `parts_mismatch`로 무효·응답 글 미보관), 조각 하나가 문장 전체면 제안을 쓰지 않는다. 낡음은 판단 revision에 글자 해시를 더해 보며(언어 고치기는 위치와 무관해 낡음이 아니다), 위치는 늘 보이는 글자 위라 두 블록에 걸친 단위의 줄바꿈 이음 글자 위에 놓이지 않는다.
- `POST /split`의 문서 범위는 묶이지 않은 문장·칸 문장 중 미배정만 받고, 열린 나누기 제안이 있으면 `already_suggested`, `MIN_SPLIT_CHARS`보다 짧으면 `too_short`다(고른 단위는 둘 다 없이 다시 물을 수 있고, 제목·표·묶인 칸은 문서 범위에서 알리지 않으며 고른 단위면 묶인 칸은 `bound_cell`, 제목·그림·표는 요청 전체를 막지 않고 `not_splittable`로 단위마다 건너뛴다). `POST /suggestions/{id}/adoption`은 적용된 나누기 제안의 채택을 한 번만 받고(다른 종류·이미 채택·낡음·무효는 409 `not_manual_adoption`) 작업 기록은 남기지 않으며(누가·언제는 제안 행), 이어진 행이 없는 나누기 제안은 채택이 비어 있는 동안 `pending`이다.
- 새 답(나누라는 답도 나누지 말라는 답도)이 오면 같은 단위의 열린 이전 제안을 `stale`로 내린다(묶음 잠금 안, 문서의 열린 제안을 읽어 `content.unit_id`를 파이썬에서 거른다). 채택이 있는 제안은 `applied` 그대로고, 무효·낡은 새 답은 이전 제안을 내리지 못한다. 일회용 Postgres 16에서 IN 조각 2로 나누기·채택·짝 시험을 돌렸다(이 수정 전 구현 기준).
- **계획 2 Task 16: 가짜 AI로 두 입구 끝까지·데모 AI 단계** — `SyntheticAnswers`는 응답 하나에 담을 수 있는 답만 정답으로 주고(한 자리, 같은 언어, 짝이면 자리와 변경 종류까지 같을 때) 합침·중복 배정·표·외부 이동은 무효로 돌려 보류 → 사람 경로를 타게 한다. 임베딩은 정답끼리 같은 벡터를 줘 상위 3개 후보와 입구 2 계획이 정답을 고르게 할 뿐 유사도 값에는 뜻이 없다. 드라이버는 일괄 삭제를 AI 앞에 두고(`ai_suggested_units`) 제안을 글·종류를 비운 `POST /groups/save`로 받으며, 대기 0이 사람의 확정에서 나왔는지는 받은 수 = 채택 `as_is` 합으로 묶었다.
- 데모 단계 4는 `fake_ai_session()` 안에서만 돌고 시드는 lifespan 워커를 끈다: 로컬 `.env`가 AI를 켠 채면 워커가 `run_jobs_until_idle`과 작업을 다투고 남은 작업이 가짜 전송이 풀린 뒤 실제 주소로 나간다. `reset_db`가 지침을 시드한다(비면 떠 있는 백엔드의 `export.xlsx`가 재시작 전까지 500). Node 가짜 서버에 task별 응답과 `/v1/embeddings`를 더했다. 시험과 손 확인 모두 합성이고 실제 모델 연결이 아니다.
- **계획 2 Task 17: 문서·버전 v0.3.0** — 구현 중 판단 약 70건 가운데 동작이 바뀐 것을 설계 문서의 해당 절에 한 줄씩 "(계획 2에서 정함)"으로 옮겼다(§6.10 `prompt.pair` 없음, §6.11 작업 종류 `match_plan`·종류별 채택, §7.5 번역 쓸어 내기, §7.7 일괄 거절·제안 받기, §7.8~7.11, §8.2~8.3, §14 프런트 병행). `CLAUDE.md`는 `app/sop/ai/` 구조와 `load/compute/apply`·합성 임계값·번역 쓸어 내기를 불변식으로 더했고, `setup-once.md`에 `EMBED_*`를 더했다.
- 버전만 올렸고(`frontend/package.json` 0.2.1 → 0.3.0) 태그는 최종 검토 뒤 컨트롤러가 단다. 전체 게이트는 backend 1859 passed·ruff·`import app.main` 통과, 일회용 Postgres 16 실행은 컨트롤러 몫이다. 서버 미배포, 실제 모델 미검증, 임계값은 합성 기준이라는 점을 CHANGELOG 배포 메모에 적었다.
- **계획 2 Task 17 수정: v0.3.0 문서를 코드에 맞게 정정** — 검토에서 문서가 코드보다 단정적인 곳 다섯 군데를 고쳤다: 새 제안이 이전 제안을 `stale`로 내려도 채택이 남은 제안은 `applied` 그대로, 검토 요청은 실행기가 작업을 `cancelled`로 끝내고(`stale` 아님), 번역 자리 잠금의 오류 모양은 저장 경로와 순서 바꾸기가 다르며, 말투 판정은 지침 시드와 코드 보정의 합이다. 문서만 고쳤고 코드·버전은 그대로다.
- **계획 2 최종 검토 수정: 표 칸 번역·AI 끄기** — 표가 보류돼도 자기 출처가 그대로인 AI 번역은 일반 보류에서 뺐다(확정 글이 빈 보류가 결과물 C에 빈 줄로 나가고 `already_translated`로 다시 번역도 막았다). 저장 쪽은 닫힘·`_is_echoed`·`_resolve_text`가 이미 다뤄 고치지 않았다. `call_llm` 맨 앞에서 AI 꺼짐을 `config`로 막아, 임베딩만 켜진 워커가 재시작 복구·다시 시도 작업의 원문을 `AI_BASE_URL`로 보내던 길을 닫았다.
- **계획 2 최종 검토 수정: 글자 유사도 속도** — 2-gram을 항목마다 한 번만 세어 재사용하고 겹침은 키 교집합으로 구해, 합성 글 1000×1000이 20초에서 1.6초, 3000×3000이 14초가 됐다(앞 50자가 같은 최악에 가까운 글은 59초). 값은 `text_similarity` 정의 그대로이고 프로세스 풀은 넣지 않았다.
- **계획 2 최종 검토 수정: 임베딩 4xx·unit_not_found** — 임베딩도 채팅과 같은 기준으로 4xx는 재시도 없이 바로 `failed`다(5xx·시간 초과·깨진 응답은 그대로 재시도). AI 요청 세 곳의 `unit_not_found`는 `ensure_units_found` 하나로 모아 id를 `MAX_SKIPPED_REPORTED`까지 싣고 `missing_total`을 더했다(필드 추가라 프런트 병행 작업과 어긋나지 않는다).
- **계획 2 최종 검토 수정: 끝낼 수 없는 작업은 아무것도 보내지 않기** — `call_llm` 관문만으로는 분류가 후보 추리기 임베딩을 먼저 보내고, 다시 시도한 `match_plan`은 묶음 전체를 임베딩한 뒤 모두 실패할 작업을 쌓았다. `ensure_llm_enabled`를 두 `compute` 맨 앞에도 둬 임베딩 호출도 없이 `config`로 끝낸다. 임베딩만 쓰는 `pair`는 그대로 돈다.
- **v0.3.0 최종 검토 마감** — 브랜치 전체 검토 뒤 지적 수정분까지 재검토했다. sqlite 1879개 통과, 임시 Postgres 16은 1870개 통과에 시험 환경 때문에 실패한 8개뿐이다. 합성 검증이고 실제 모델은 아직 시험하지 않았다.
