# Progress

프로젝트 진행 현황 로그. 커밋 직전 갱신한다 (`rules/common/git.md` 규칙). v2.0.69(2026-12-06 정식 업데이트)까지의 항목은 [`docs/history/PROGRESS-archive.md`](docs/history/PROGRESS-archive.md)에 있다 — 이 파일이 크기 상한을 넘으면 최근 릴리스까지의 항목을 거기로 옮긴다(`docs/deploy/release.md` "문서 정리").


## 2026-12-10 — 화면 글의 "group"을 문단 말로 · 문서 인덱스

- Assign · Export · Bundles · Documents 글(en · ko) 37개가 한 문단 모델 뒤에도 As-is 문단을 "group"/"묶음"으로 불렀다 → "paragraph"/"문단". 쓰지 않게 된 키 다섯(`assign.chip.from.group` · `follows.group` · `menu.group` · `edit.startGroup` · `edit.notStart`)은 지움. 스모크의 툴팁 글 대조 둘(documents · assign)도 같은 말로. Bundle 뜻의 "묶음"은 그대로.
- `docs/README.md`: v3 설계 · 계획을 인덱스에 올리고, v3가 대신한 1차 B4 · C4 설계 메모는 "지난 설계"로 표시(지우는 것은 정책대로 main 머지 때).

## 2026-12-10 — 감사 · 설명서 그림 스크립트를 문단 id로

- `pw-layout-audit` · `pw-overlap-audit`은 `assign-para-`를 기다리고, `pw-manual-shots`는 시연 묶음을 `GET /paragraphs?side=`에서 번호(label)로 찾아 `?paragraph=` · `assign-para-`로 연다. 옛 To-be 구조 바로잡기 장면은 문단 메뉴 장면(`assign-paragraph-fix`, SOP-QA-2001 6.1.2)으로 — 설명서에 그림 줄이 없던 장면이라 그림은 정식 업데이트 때. 시연 시드를 임시 DB에 지어 장면이 찾는 문단 여섯이 있는지 봤다(장면 실행은 하지 않음).

## 2026-12-10 — 문단 줄 아이콘 칩에 이름을 다시 싣기

- 한 문단 모델의 `GET /paragraphs`가 날 토큰만 보내 배정 화면 칩이 이름을 보이지 못했다(옛 `/asis`는 서버가 이름을 실었다, 화면은 `token.name`을 그린다 — 이름표를 붙이는 화면 코드는 없었다). 아이콘 판에서 이름을 붙인 뒤 다시 읽어도 칩이 `?`로 남던 icons 스모크의 실패. 서버가 읽을 때 `load_icon_names` → `name_tokens`로 싣는다(G15 — 이름 고르기는 서버). 시험 `test_icons_api` ac2 · ac3이 응답의 이름을 그대로 본다.

## 2026-12-10 — 문서 단추 두 쪽 같게 · 남은 옛 말 걷기(v3 스텝 6)

- 한 일: Documents 줄 끝 단추가 두 쪽 같다(`document-model.listRowActions` — Open in Assign · Original · Paragraph Excel · Re-read · Delete, 시험이 두 쪽 목록을 견준다). Re-read는 두 쪽 모두 `ConfirmModal`이 서버 `impact`(지울 매핑 · 문단 조작 수)를 보인 뒤 `POST /documents/{id}/reread` — 옛 To-be 전후 그림 창 · `reread-model`은 지웠다. 바닥 시트 문단 탭은 As-is · To-be 바꾸기로 같은 꼴. 옛 To-be 나무 경고 칩 셋 · 결과 Excel 남은 일 `sectionNumbers`(`check_section_numbers`)와 그 경고 말 · 안 쓰는 i18n 열쇠 · To-be 나무 CSS를 걷었다. 시연 시드의 구조 고침 장면은 문단 조작 다섯(`seed_showcase_edits`)으로.
- 문서: 설명서 Documents(두 쪽 단추 · 문단 Excel 다섯 열 · 되받기 없음 · 다시 읽기 확인) · 바닥 시트 · Ctrl+Z · Export(문단 행 · Step No. 꼴), feature-map Documents · Assign 줄 다시 씀, api-contract · backend.md · frontend.md의 옛 말.
- 스모크: `documents.mjs`의 옛 `/asis` · `/tobe` · `tobe-reread` 단계를 문단 API로 다시 씀 — "막 올린 문서는 바뀐 것 없음"과 전후 그림 확인은 기능이 없어져 뺐고, 두 쪽 확인 창의 수 · 닫으면 그대로 · 숨긴 줄 돌아옴 · Target removed를 더 본다. 바닥 시트 단계에 To-be 쪽을 더했다. 시험: pytest 1824 · ruff · vitest 1266 · lint · tsc · build 경고 0. 스모크는 돌리지 못했다(서버 금지).

## 2026-12-10 — Assign 두 기둥 한 문단 나무 · 한 메뉴(v3 스텝 5)

- 한 일: As-is · To-be 기둥이 같은 부품 `paragraph-tree.tsx`(장식만 `AsisDecor` · `TobeDecor`)와 같은 메뉴 항목 `paragraph-menu.tsx`를 쓴다 — 자료는 `GET /paragraphs?side=`, 조작은 쓰기 줄의 `paragraph_edit`(`applied: false`면 "n mappings will be removed" 확인 창 하나 뒤 `confirm: true`), Ctrl+Z는 마지막 쓰기가 조작이면 `/paragraph-edits/undo`, ⚠ 번호 튐은 툴팁 표지만, 숨은 줄 보기는 화면 안에서만. 옛 나무 · 손질 도구 · 창 · `asis-notice`(띠의 번호 튐 알림 포함) · `api-asis-edit` · `api-tobe-edit` · 손질 모델 · `use-tobe-places`와 그 시험, 죽은 `rule.*` · i18n 열쇠를 걷었다.
- 검사: `source-rules` "paragraph edit verdicts"(`.can_*`는 `paragraph-model` 밖에서 읽지 않음) · "Assign columns"(`asis-tree` · `tobe-tree` · `*-edit-tools` 파일 금지). Export · 묶음 카드 · 바닥 시트의 API 이름도 backend(스텝 3)에 맞춤(`paragraphs` · `paragraph_id` · `around_paragraph` · `progress.paragraphs`). 시험: vitest 1258 · lint · tsc · build 경고 0. 스모크는 돌리지 못했다(서버 금지).
- 검토 반영: 행 memo(안정 `onMenu` · 장식 `useMemo`, 그리기 수 시험), To-be 글 줄은 흐리지 않음, To-be 줄도 누르기 · Shift로 골라 메뉴 대상(보낼 곳 그대로), 여럿 고른 문단 메뉴는 숨기기 · 보이기만, 문단 행의 붙이기 · 보내기는 문단 통째로(줄 전부를 보내고 행 can_*도 그 범위로), 조작으로 지운 문단의 커서는 받은 문단으로, 자료가 바뀌면 메뉴 · 창 닫음, 표 손잡이 · ⚠ 앞 번호는 서버(`head_line_id` · `order_break_from`). 스모크: Shift 범위 · 두 번 되돌리기 · 메뉴 화면 안 · To-be 조작 · 검토 초점 3 되살림.
- 남긴 것(스텝 6): 설명서 Documents 절의 문단 Excel · Re-read 글, `documents.mjs` · `icons.mjs` · `pw-manual-shots.mjs`의 옛 `/asis` 묶음 읽기, feature-map Assign 줄 다시 쓰기.
- 스모크 맞춤: 열쇠 맵은 보이는 문단만(숨은 다른 언어 짝 제외). 모델이 바꾼 뜻만 고쳐 봄 — 글자 문단은 위 단계에 붙인 뒤 같은 글 · Batch, 번호 튐은 새 합성 `asis_order_jumps`(1.4 · 2.5), 찾기는 Chapter 3 제 글, 줄 열기는 자식 없는 Appendix 1, 앞 묶음 가산은 Prev 후보, 선 시작은 한 화면의 Chapter 2, Change summary는 결과 미리보기 칸. 앱: `GET /paragraphs` `tables`, 표 손잡이는 서버 값, 번호 없는 문단은 자식을 받지 않음, 빈 판 문구 paragraph.

## 2026-12-10 — 문단 조작 넷 · 줄 손질 · 되돌리기(v3 스텝 4)

- `paragraph_edit.py` + `POST …/paragraph-edits`(· `/undo`): 두 쪽 같은 문단 조작 넷과 줄 손질(나누기 · 붙이기 · 표 읽기 — 옛 `asis_edit` 범위 규칙). 메뉴 `can_*`와 쓰기 거절이 같은 `EditLayout.read_refusal`. K1 쓰기, 기록에 원문 글 없음. 되돌리기는 문서마다 내 마지막 조작 하나를 제 id로(글은 블록 범위 · 다시 파싱에서).
- 정한 것: label은 대표 줄이 아니라 여는 줄(첫 줄, 표 자리 줄 건너뜀)이 바뀐 문단만 `read_paragraph_head`로 다시 읽는다(숨은 번호 칸 · WI 글자 칸이 label을 줘서). 매핑이 지워지는 조작은 `confirm` 필수, 붙이기는 같은 문단 안만, 나눈 조각은 줄 매핑을 물려받는다. 안 쓰이던 `delete_source_mappings` 지움.
- 시험: 조작 11가지 × 두 쪽을 되돌려 DB 행이 그대로인지 견준다.
- 검토 반영: 새 문단은 대표 줄과 그 앞 거절, 다시 저장된 대상은 되돌리기 거절, Move는 기록 지움.

## 2026-12-10 — 새 표 · 업로드 · 매핑을 문단으로(v3 스텝 3)

- 한 일: 0016이 `doc_lines`(줄 + 문단 판정 곁 칸 — `paragraph_store.load_parsed_document`가 `ParsedLine`을 되살려 스텝 4가 `build_head_context`를 다시 부른다) · `doc_paragraphs` · `line_tables` · `structure_edits`를 만들고, 업로드 · 쪽 바꾸기 · `POST /documents/{id}/reread`가 두 쪽 같은 `parse_document` → `write_parsed` 길을 탄다. 매핑 대상이 문단이 됐다(As-is `document` · `paragraph` · `line`, To-be `paragraph` · `deleted` · `na`, `target_paragraph_id` FK CASCADE, 물려받기 줄 > 문단 > 문서). Excel 행은 구간 × 대상 문단(Step No. = `format_step_no`, 번호 없는 문단은 윗 번호 문단, 바뀌지 않음은 대상 문단의 보이는 줄 전부), 추천 · AI 순위 · Batch · 예시 · 아이콘 자리가 문단 단위(`ai_suggestions.paragraph_id` · `ai_jobs.paragraph_ids` · `mapping_examples.paragraph_id`, AI 프롬프트 열쇠 `paragraphs` · `paragraph_id`)가 됐다.
- 3.5(옛것 걷기): 0016이 옛 표 열(`asis_lines` · `asis_groups` · `asis_tables` · `asis_edits` · `tobe_nodes` · `tobe_lines` · `tobe_edits` · `seed_imports` · `seed_clears` · `eval_runs`)과 `bundles.is_seed` · `mappings.seed_line_label` · `mappings.change_summary`, CHECK 값 origin `seed` · 예시 출처 `seed` · 작업 `rank_eval`을 버린다(downgrade는 옛 표를 0015 모델에서 뽑은 DDL로 비어 있게 되살려 base ↔ head가 돈다 — 지운 행은 못 되살린다). `asis.py` · `asis_groups.py` · `asis_edit.py` · `tobe*.py`(나무 · 구조 고침 · 다시 읽기 · 자리 · 합친 제목) · `line_hide.py` · `routers/asis.py` · `routers/tobe.py`와 그 시험을 지웠고, 문단 파서가 기대던 도우미는 `paragraphs.read_line_front_number` · `asis_lines.find_opener`로 옮겼다(`app/sop`에 `asis_lines.py` · `asis_spans.py` 말고 쪽 이름 모듈 없음 — `test_no_side_specific_structure_modules`). 시드 둘은 업로드 길로만 짓고 매핑은 문단 id로 쓴다(`seed_v2_showcase`의 구조 고침 장면은 지움 — 스텝 6). **스텝 4는 줄 나누기 · 붙이기 · 표 읽기를 git 이력의 옛 `asis_edit.py`(`git show 6bb706b4:backend/app/sop/asis_edit.py`)에서 `paragraph_edit.py`로 옮긴다.**
- 정한 것 · 남긴 것: downgrade는 `NotImplementedError`가 아니라 스키마만 되살림. 매핑 이벤트에 `schema: 3`을 실어 0016 앞 기록은 되돌리기 · Target removed가 읽지 않는다. 시험: backend 1745 passed(스텝 1 뒤 2038에서 옛 시험을 걷고 `test_paragraphs_scale` · opener · front_number · 불변식을 더함), frontend vitest 1317 · lint · tsc · ruff 깨끗.
- 검토 반영(대표 줄을 두 쪽 같게): 제목 문단(조항 · Chapter · 단계 · 부록 · 앞쪽 부분)의 대표 줄은 Batch가 줄 종류 대신 `pick_head_line` 하나로 빼고(제목뿐이면 제목으로 견줌), 바뀌지 않음 · Change summary · Batch가 같은 `make_stored_compare_line`으로 번호를 뗀 제목을 견준다 — 시연 Batch 5(1003 → 2001)·같음 2, 데모 영문 같음 1 · 바뀜 4. `doc_paragraphs` · `doc_lines`는 sqlite_autoincrement(다시 읽기 뒤 옛 id 재사용 막음), 쪽 바꾸기(Move)도 `removed_sources` · `document_name` · `schema`를 실어 Target removed가 보인다.
- 문장인 대표 줄은 내용(조정자 결정 12-10): 제목 문단이어도 번호 뒤 글이 제목 꼴(`segment.is_title_shaped` = `is_heading_like` + 문장 끝 글자 없음, 부록 제목 판정과 같은 함수)일 때만 `paragraphs.is_title_head`가 참 — Batch 대표 줄 빼기와 번호 뗀 제목 견주기가 이 하나를 쓰고, "7.4.1 합성 노즐을 점검한다."는 남겨 보통 줄로 견준다(시연 · 데모 숫자 그대로).

## 2026-12-10 — 두 쪽 같은 파서와 규칙 채점 틀(v3 스텝 2)

- `app/sop/paragraphs.py` `parse_document` — 쪽 인자 없이 줄(`build_asis_lines` 그대로) · 이어진 문단 · 숨김 처음 값을 낸다. 문단 시작 판정은 `read_paragraph_head` 하나(조항 번호 · WI 틀 표 행 · 부록 제목 · 줄 앞 번호 · WI 앞쪽 표), 규칙 스위치는 `ParagraphRules`. 채점 `scripts/score_paragraphs.py` + 정답 19건(`tests/paragraph_answers/`, 생성기 문서 10 · 사례집 꼴 합성 9).
- 격자(스위치 하나씩 뒤집기 × max_depth 3/4/5 × auto_number_min_parts 1/2, 나아지지 않을 때까지 되풀이)가 고른 기본값은 `max_depth=5`만 바뀜 — 조작 합계 11 → 7. 남은 7: As-is 장비(깊이 3 정답과 To-be 5단 정답이 한 규칙으로 안 맞음) 2 · To-be 장비 SOP 번호 빠진 "폐기 기록" 2 · 한영 번갈이 표의 "10 min" · "5 min" 칸 2 · WI 영어 출력의 한영 섞인 칸 1.
- 정답은 파서 결과를 줄마다 보고 사람이 다르게 할 곳만 고쳐 만들었다(파서도 같은 문서로 다듬어 기본값 점수는 낙관적). 실사례는 못 쟀다(맥에 문서 없음).
- 검토 반영: 번역 짝 숨김을 줄 번호 대신 파싱이 막은 짝 줄로(번호 없는 "1 Purpose" · 다시 매긴 목록의 "2." 오판), 채점 열쇠를 "앞글#n"(문서에서 몇 번째 같은 글)으로 해 자리 바뀐 같은 글 "A"도 셈, 공개 `build_head_context`(파싱 · 조작이 같은 사정 계산)와 목차 · 이력 · 머리말 줄 열지 않음을 `read_paragraph_head` 안으로 — 기본값 · 합계(11 → 7)는 그대로.

## 2026-12-10 — Seed · 추천 점검 들어냄(v3 스텝 1)

- 사용자 결정(12-10): "거의 안 쓰고 정답도 아니고 몸집만 키웠다" — 참고 매핑표 Seed(가져오기 · 지움 표시 · 줄 글자 · 합성 정답표)와 추천 점검(eval_runs · rank_eval 작업 · 관리 탭 둘)을 backend · 프런트 · 스모크 · 설명서 · 문서에서 들어냄. 표 · 모델 클래스 · `is_seed` · `seed_line_label` · `ORIGIN_SEED` · `rank_eval` CHECK 값은 마이그레이션 0016(스텝 3)이 버릴 때까지 남기고, 시험 `test_no_seed_routes`가 `/seeds` · `/eval` 경로의 부활을 막는다.
- 시험: backend 2038 passed, frontend vitest 1317 passed(lint · tsc · ruff 깨끗). 점검 스크립트 `check_group_keys`는 정답표에만 기대 함께 지움.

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
