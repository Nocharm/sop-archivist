# 한 문단 모델 — As-is · To-be를 같은 파서 · 같은 조작으로 (설계)

- 날짜: 2026-12-10 · 기준: `dev` 36a1a8f5 (v2.3.26) · 상태: **사용자 승인(2026-12-10)** — 다음은 단계 계획
- 결정 출처: 사용자 결정(2026-12-10, 이 대화), 메모리 `unified-asis-tobe-model` · `scope1-principles`
- 이 문서가 제품 명세 `2026-12-03-sop-mapping-v2-design.md`의 As-is 묶음(N03 · N16) · To-be 나무(N04 · 구조 고침) · Seed(N13) 부분을 대신한다. 확정되면 그 명세 §2.3에 한 절로 옮긴다.

## 1. 왜

As-is와 To-be가 별도 트랙으로 같은 문제(번호로 문단 묶기, 앞의 가짜 번호, 숨김, 손 고침)를 따로 풀어 규칙 · 단추 · 판정이 계속 늘었다(As-is 손질 10가지 · To-be 구조 고침 7가지, 판정 함수 · 거절 코드 · 창이 쪽마다 따로). 사용자: "이렇게 계속 나눠 가는 건 답이 없다", "코드가 복잡하니까 방향도 복잡하다 — 단순화를 해야 한다".

사용자가 정한 요점(2026-12-10):

1. **파싱은 복잡해도 결과는 깔끔해야 한다.** To-be 문서를 다음 판에서 As-is로 올릴 수 있으니 **같은 문서는 어느 쪽에 올려도 같은 줄 · 같은 문단**이어야 한다. As-is / To-be는 매핑에서 어느 편이냐만 가른다.
2. 문단은 모아 온 케이스대로 자동으로 자르되, 문서마다 개성이 넘쳐 다 맞을 수 없다 → **사람이 문단을 고치는 조작이 두 쪽 똑같아야 한다**: 문단을 나누거나 뽑기, 위 몇 줄을 위 문단에 붙이기(남은 첫 줄이 대표 — 제목도 차례대로 바뀜), 아래 몇 줄을 다음 문단으로 보내기(받는 문단의 맨 위가 대표).
3. **줄은 보임 / 숨김 둘** — 까닭은 버린다. 매핑의 Deleted와 줄 숨김만 남기고, 숨긴 줄은 필요하면 꺼내 쓴다.
4. **기존 자료는 무시해도 된다** — 새로 올리는 문서부터 적용, 필요하면 DB를 비운다.
5. **참고 매핑표(Seed)는 들어낸다** — 거의 안 쓰고, 정답도 아니고, 몸집만 키웠다.
6. 앞선 결정은 참고만 한다. 규칙이 정 안 되면 LLM도 되고, 아니면 규칙 입력만 바꿔 가며 최적안을 스스로 고른다(방법은 맡김).

## 2. 목표 · 하지 않을 것 · 실패로 볼 것

**목표**
- 파서 하나: 추출 블록 → 줄 → 문단. 결과 꼴이 두 쪽 같다.
- 문단 조작 넷 + 줄 손질(나누기 · 붙이기 · 표 읽기)이 두 쪽 같다 — 판정 함수 하나, 고침 엔진 하나, 메뉴 부품 하나.
- 문단 자르기 규칙을 스위치로 두고 점수로 기본값을 고른다.
- Seed · 추천 점검을 들어내 몸집을 줄인다.

**하지 않을 것**
- 옛 자료 옮기기(경로 → 열쇠, 매핑 옮기기, id 지키기, 옛 고침 기록 변환). 문서 이하 자료는 비운다.
- 떨어진 곳의 같은 번호를 한 묶음으로 합치기(As-is 지금 규칙). 문단은 늘 이어진 줄이다.
- 문단 수준(들여쓰기)을 고치는 메뉴, 번호 · 제목만 고치기.
- 이번에 LLM 구조 읽기(나중 스텝 후보 — §11).
- 섹션 안 번호 없는 소제목 아래로 묶기, 표가 풀리고 묶이는 것 알아보기(원칙 넷 때 범위 밖으로 둔 것 그대로).

**실패로 볼 것(돌아가도)**
- 같은 docx를 As-is로 올린 결과와 To-be로 올린 결과가 줄 · 문단 · 숨김에서 하나라도 다르다.
- 한쪽에만 있는 메뉴 항목 · 판정 · 거절 코드가 남는다.
- 조작 하나가 확인 없이 매핑 행을 지운다.

## 3. 만드는 길 (고려한 셋)

| 길 | 무엇 | 장단 |
|---|---|---|
| **A. 줄 표시 + 묶음 계산, 운영 자료 옮김** (첫 안) | To-be를 As-is 꼴(줄 표시 → 번호로 묶음 계산, 열쇠마다 id 유지)로 바꾸고 운영 매핑을 경로 → 열쇠로 옮김 | 운영 자료를 지키나 마이그레이션 · id 지키기 장치가 크고, "같은 번호 = 한 묶음"이 떨어진 줄을 합쳐 결과가 깔끔하지 않음. 사용자 반응 "방향도 복잡하다" |
| **B. 저장된 문단 + 파서 하나 + 자료 비움** (고름) | 두 쪽 같은 표: 줄(`doc_lines`)과 문단(`doc_paragraphs` — 이어진 줄 구간). 파서 하나가 짓고, 사람 조작은 줄을 이웃 문단으로 옮기거나 문단을 나눔. 문서 이하 자료는 비움 | 모델이 가장 단순(문단 = 저장된 구간, 매핑은 문단 id). 옮기기 장치 없음. 대가: 운영의 진행 중 매핑을 잃음(사용자 승인 — "DB 초기화 가능") |
| **C. LLM이 문단 구조를 읽음** | 규칙 대신 사내 모델이 문단 경계 · 수준을 냄 | 문서 개성에 강할 수 있으나 AI가 꺼지면 화면이 안 돈다(G16), 결과가 매번 다를 수 있음. B 위의 제안 기능으로 나중에(§11) |

**B로 간다**(사용자가 방법을 맡김, 2026-12-10). B 안에서 줄 만들기는 지금 As-is 것(v1에서 옮겨 다듬은 줄 · 표 읽기 · 번호 칸 · 목차 · 1장 앞)을 두 쪽에 쓰고, 문단 자르기 규칙은 두 쪽 규칙(As-is 여는 번호 · To-be 조항 · WI 표 행 · 부록 · 줄 앞 번호)을 한 벌로 모은다. To-be 나무 짓기(`tobe_tree.py`)는 걷고 그 규칙만 옮긴다.

## 4. 자료 모델

### 4.1 표

두 쪽이 같은 표를 쓴다. 쪽은 `documents.side`(지금 있는 칸)만 가른다.

| 표 | 칸(요지) | 대신하는 것 |
|---|---|---|
| `doc_lines` | id, document_id, order_index(문서 안 차례), part, kind(heading · sentence · cell · figure · caption · table), lang(ko · en · neutral — 속의 값, 화면 꼬리표 없음), text, number(번호 칸 값) · number_source, **hidden**(bool), **paragraph_id**(FK), block_seq, xml_path, table_index · row_index · col_index, icon_tokens, spans, edited_from | `asis_lines` · `tobe_lines` |
| `doc_paragraphs` | id, document_id, order_index, **level**(들여쓰기 · Step No. 꼴), **label**(대표 줄에서 읽은 번호 글 — `6.1.2` · `Chapter 2` · `2.1` · `B` · `Appendix 1`, 없으면 빈 글) | `asis_groups` · `tobe_nodes` |
| `line_tables` | document_id, table_index, parent_index, depth, n_rows, n_cols, read_as, read_as_auto, is_frame | `asis_tables` |
| `structure_edits` | id(sqlite_autoincrement), document_id, actor, created_at, op, payload(줄 · 문단 id와 앞 값, 지운 매핑 스냅숏 — 원문 글 없음) | `asis_edits` · `tobe_edits` |

- **불변식**: 문단은 문서 안에서 이어진 줄 구간이고(줄 `order_index` 차례로 paragraph_id가 한 번 바뀌면 되돌아오지 않는다), 비지 않는다(줄이 0개가 된 문단은 그 쓰기에서 지운다). 검사는 `test_invariants`.
- **대표 줄 · 제목**은 저장하지 않고 읽을 때 셈: 문단의 보이는 첫 줄(없으면 첫 줄). 제목 = 대표 줄 글에서 번호를 뺀 것(원칙 1 "제목은 한 번만" — 대표 줄은 펼친 글에서 빠진다, 지금 T2와 같은 뜻).
- **문단 숨김**은 저장하지 않음: 줄이 모두 숨으면 문단도 숨는다(화면 · 진행 수 · Excel · 추천 · Batch에서 빠짐, H 누르기로 보임).
- 매핑은 `mappings`: As-is 대상 `source_kind` ∈ document · **paragraph** · line, To-be 대상 `target_kind` ∈ **paragraph** · deleted · na, `target_paragraph_id` FK(CASCADE). 물려받기 줄 > 문단 > 문서는 그대로(`mapping_rules.resolve_targets`). `seed_line_label` · `change_summary` 칸은 뺀다.
- AI: `ai_suggestions.group_id` → `paragraph_id`, `ai_jobs.group_ids` → `paragraph_ids`, `mapping_examples.group_id` → `paragraph_id`.

### 4.2 들어내는 표 · 칸

`asis_lines` · `asis_groups` · `asis_tables` · `asis_edits` · `tobe_nodes` · `tobe_lines` · `tobe_edits` · `seed_imports` · `seed_clears` · `eval_runs`, `bundles.is_seed`, `mappings.seed_line_label` · `change_summary`, 매핑 origin `seed`.

### 4.3 Alembic · 자료 비우기

- 리비전 **0016 하나**: 옛 표를 버리고 새 표를 만들며 아래를 지운다.
  - **지우는 것**: 문서와 그 아래 전부(파일 · 추출 · 블록 · 그림 · 줄 · 묶음 · 나무 · 고침 기록 · 매핑 · AI 작업 · 제안 · 예시), 씨앗 묶음(`bundles.is_seed = true`인 묶음과 그 구성원 · 기록 — 칸만 버리면 보통 묶음으로 목록에 나타나므로).
  - **남기는 것**: 직원 · 부서 · 권한 · 묶음 · 구성원 · 묶음 기록(`bundle_events`) · 아이콘 묶음 이름(`bundle_icon_names`) · 템플릿 · 아이콘 사전 · 공장/기기 · 사유 목록 · AI 사용량 · 로그인 기록.
  - 저장된 파일에서 새 파서로 다시 짓는 길은 쓰지 않는다 — 사용자가 문서를 다시 올린다("새로 적용하는 문서만 적용해도 된다", 사용자 2026-12-10).
- **기존 행을 지우는 리비전**이라 운영 배포는 사용자 승인(원칙 승인 2026-12-10 "DB 초기화 가능", 비우는 때는 운영 배포 직전에 다시 묻는다) · CHANGELOG 배포 메모 굵게 · 배포 전 백업 확인(`docs/deploy/backup.md`). 개발 스택 :4444도 같은 리비전이 비운다.
- 묶음은 남지만 문서가 비므로 화면은 빈 묶음 상태(업로드 안내)로 연다. `bundles.revision`은 그대로 둔다.
- v1 기동 가드(`db.SchemaState.is_v1`)는 그대로 — `bundles` 표 이름을 바꾸지 않는다.

## 5. 파서 — 블록 → 줄 → 문단

한 함수 `parse_document(extraction, output_lang, rules) -> ParsedDocument`(순수, 새 모듈 `app/sop/paragraphs.py`)가 두 쪽 업로드 · 다시 읽기 · 쪽 바꾸기에서 같이 불린다.

### 5.1 줄

지금 As-is 줄 만들기(`asis_lines.build_asis_lines` → v1 `_build_unit_rows` 옮김, 골든 `tests/golden/asis_v1.json`)를 그대로 쓴다 — 표 읽는 방식(paragraphs · rows · heading), 번호 칸(auto · typed · cell · pair), 아이콘 토큰, 참조 줄을 포함. **To-be 문서도 이 길로 줄이 된다**(지금 To-be 줄과 꼴이 달라진다 — WI 틀 표의 칸도 칸 줄).
- WI 틀 표(바깥 표 첫 칸이 `Chapter n`)는 `line_tables.is_frame` — 표 읽기 메뉴가 없고, 행의 첫 칸(`Chapter n` · `n.m` · `A` · `A-1` · `Key Point`)은 문단 규칙(§5.2)의 재료다. 첫 칸 라벨만 든 칸 줄은 숨김으로 시작한다(대표 줄은 그 행의 글 칸).
- 지금 To-be에만 있는 읽기 신호(`empty_labels` · `labels_before` · 스타일 꼬리 `[Kor]`/`[Eng]` · `Appendix title`)는 **줄 글 · 줄 수를 바꾸지 않는 곁 칸**(번호 칸 값 · 스타일 칸)으로만 옮긴다 — As-is 골든(`tests/golden/asis_v1.json`)의 줄은 그대로 지킨다. 글 없이 번호만 든 문단은 줄이 되지 않고 다음 줄의 번호 칸 값이 된다. *(내 판단)*

### 5.2 문단 자르기 — 규칙 스위치

줄을 차례로 보며 "이 줄이 새 문단을 여나, 연다면 label · level은"을 정하는 함수 **`read_paragraph_head(line, context, rules) -> Head | None`** 하나(G15). 조작(§6)이 새 대표 줄의 label · level을 다시 읽을 때도 이 함수를 부른다.

`rules`는 데이터클래스 `ParagraphRules`(스위치 · 값). **코드 안 기본값 하나**만 쓴다 — 문서 · 묶음마다 고르는 화면 · 저장 칸 · API는 두지 않는다(문서마다 다른 꼴은 사람 조작으로 고친다). *(내 판단)* 처음 후보(지금 두 쪽 규칙을 모은 것):

| 스위치 | 뜻 | 출처 |
|---|---|---|
| `heading_style` | 제목 스타일 · 개요 수준 · 템플릿 `_Text n_` 문단은 연다 | To-be 조항 1 |
| `auto_number_min_parts` (2) | Word 자동 번호 n마디 이상은 연다(제목다움 안 봄) | To-be B1 · As-is 여는 번호 |
| `typed_number_needs_heading_shape` | 손으로 친 번호는 제목다움(`segment.is_heading_like`)일 때만 | To-be 조항 4 |
| `heading_line_single_part` | 제목 줄은 한 마디 번호(`7`)도 연다 | As-is 규칙 1 |
| `number_only_cell` | 번호만 든 표 칸은 연다 | As-is 규칙 1 |
| `band_table_title` | 띠 표 제목 행은 연다 | As-is |
| `wi_frame_rows` | WI 틀 표 행의 첫 칸 Chapter · n.m · 글자(A · A-1)는 연다 | To-be WI |
| `appendix_title` | 부록 제목(스타일 `Appendix title`, 없으면 `Appendix n` + 제목다움)은 연다 | To-be |
| `line_front_numbers` | 섹션 바로 아래 줄 앞 `1.` · `1.1.` · `1.1` · `①`은 한 단계 아래 문단을 연다, 같은 언어로 다시 매긴 목록이면 그 섹션에선 안 엶 | To-be G3 |
| `max_depth` (값) | 이보다 깊은 번호는 열지 않는다(As-is 지금 3) | As-is 열쇠 깊이 · "문단 수준" |
| `translation_pair` | 바로 앞 문단과 같은 번호 · 다른 언어 줄은 새 문단을 열지 않는다(한영 번갈이) | As-is 번호 물려받기 · To-be twin title |
| `order_guard` | 1장 앞에서 뒤 본문 첫 번호보다 큰 번호(가짜 6.5.1)는 열지 않는다 | 새(사용자 사례) |
| `front_hidden` · `toc_hidden` · `history_hidden` | 1장 앞 · 목차 · 개정 이력은 숨김으로 시작(문단은 안 엶, 앞 문단 `(front)`에 든다) | As-is `noise.py` |
| `wi_front_tables` | WI 앞쪽 표 Document Information · Document Relationships · Process Flow는 **보이는 문단**을 연다(label = 표 제목, level 1). Summary of changes · 목차 표는 `history_hidden` · `toc_hidden`을 따른다 | To-be WI 부분 섹션(지금 매핑 대상 · Step No.가 그대로) *(내 판단)* |

- **level**: 번호 꼴로 정한다 — 조항 `6.1.2` = 마디 수, WI `Chapter n` 1 · `n.m` 2 · 글자 3(· `A-1` 4), 부록 1, 줄 앞 번호 = 열린 문단 level + 1. 번호가 없는 대표 줄(조작으로 생김)은 앞 문단과 같은 level.
- 첫 여는 줄 앞의 줄은 문단 `(front)` 하나(label 빈 글, level 1). 보이는 줄이 없으면 화면에 안 나온다.
- **숨김 처음 값**: 목차 · 1장 앞 · 개정 이력(스위치), 머리말 · 꼬리말 · 각주 · 미주 part, 출력 언어가 아닌 줄(neutral은 보임). 단 문단에 출력 언어 줄이 하나도 없으면 그 문단의 다른 언어 줄은 보임으로 시작(지금 D6 대신 보이기와 같은 뜻, 저장 값으로).
- 한/영 반쪽 문서: 둘째 반쪽은 다른 언어라 그 문단들이 통째로 숨는다 — 문단 합치기 없음.
- **번호 튐 표시**: `find_order_breaks`를 문단 label에 돌려 화면 문단 머리에 ⚠(툴팁만, 창 · 끄기 없음). 두 쪽 같다.

### 5.3 기본 규칙 고르기 — 점수

- **채점 틀** `scripts/score_paragraphs.py`(로컬 · 숫자만): 문서마다 정답 문단(시작 줄 · 숨김 줄)과 파서 결과를 견주어 **"정답이 되려면 사람이 해야 할 조작 수"**(빠진 시작 + 남는 시작 + 숨김 차이)를 센다. 스위치 조합을 돌려 합계가 가장 작은 조합을 기본값으로 쓴다.
- **정답 자료**: 합성 생성기(`scripts/synthetic_asis.py` · `synthetic_tobe.py` · `showcase_docs.py` · `synthetic_worst*.py`)가 문서와 함께 정답 문단을 낸다 + 사례집(`sop-archivist-v2-handoff/02-real-cases.md`)의 꼴(RC-N · B · A · T, 가짜 6.5.1)을 합성으로 다시 만든다. 참고 매핑표는 쓰지 않는다(들어냄).
- **실사례는 맥에서 못 잰다**(docx가 회사 PC에만 있다). 사용자가 :4444에서 올려 보고, `structure_edits` 건수(문서마다 조작 종류별 수)를 db-viewer 조회문 하나로 센다(`docs/qa/`에 조회문을 적음, 화면 · API는 두지 않음) — 그 숫자가 다음 규칙 조정의 근거다. *(내 판단)*

## 6. 조작 — 두 쪽 같게

### 6.1 문단 조작 넷 (줄 메뉴 · 문단 행 메뉴)

고른 줄 L이 문단 P(줄 p1 … pn, L = pk) 안에 있을 때:

| 메뉴(en / ko) | 하는 일 | 꺼짐 |
|---|---|---|
| **New paragraph here / 여기서 새 문단** | pk … pn을 P 바로 뒤의 새 문단 Q로. Q의 label · level은 `read_paragraph_head`(번호 없으면 빈 label, P와 같은 level). 중간 몇 줄 뽑기 = 시작 줄과 끝 다음 줄에서 한 번씩 | k = 1(이미 대표) |
| **Attach to paragraph above / 위 문단에 붙이기** | p1 … pk를 앞 문단 O 끝으로. P에 pk+1 … pn이 남으면 그 첫 줄이 새 대표(label · level 다시 읽음), 안 남으면 P를 지움(= P를 위로 합침) | 문서 첫 문단 |
| **Send to next paragraph / 다음 문단으로 보내기** | pk … pn을 다음 문단 R 머리로. R의 대표가 pk가 되어 label · level 다시 읽음. k = 1이면 P를 지움(= P를 아래로 합침) | 문서 끝 문단 |
| **Hide / Show (숨기기 / 보이기)** | 고른 줄의 hidden을 바꿈. 까닭 없음, 마지막 줄 지키기 없음 — 다 숨으면 문단이 숨는다 | 없음 |

- **문단 행**(대표 줄 행)의 메뉴도 같은 넷이고 L = 대표 줄로 본다: 위에 붙이기 = 문단 통째로 위로 합침, 다음으로 보내기 = 통째로 아래로 합침, 숨기기 = 문단의 줄 전부.
- 여러 줄을 고르면(Shift 범위): 위에 붙이기는 범위 끝까지, 다음으로 보내기는 범위 처음부터, 숨기기는 고른 줄만. 여러 문단에 걸친 범위는 숨기기만 켜진다.
- **매핑**: 문단은 줄이 남아 있는 한 제 id · 매핑을 지킨다. 새 문단(Q)은 매핑이 없다. **문단이 지워지면 그 문단의 매핑(As-is면 그 문단이 대상인 행, To-be면 그 문단으로 간 행)도 지워지고, 그런 조작은 확인 창(“매핑 n개가 지워집니다”)을 거친다**(`confirm` 없으면 `applied: false` + 건수). 줄 단위 매핑은 줄을 따라간다. 옮겨 주기(첫 줄을 따라 매핑 옮기기)는 하지 않는다 — 단순하게.
- 같은 조작이 같은 판정(`app/sop/paragraph_edit.py`의 `can_attach_up` · `can_send_down` · `can_start_paragraph` 하나씩)을 서버에서 하고, 줄 응답이 그 값을 싣는다(화면은 계산하지 않는다 — G15).

### 6.2 줄 손질 (두 쪽 같게)

- **Split here… / 여기서 나누기…**(문장마다 나누기 포함) · **Join with next / 다음 줄과 붙이기** — 지금 As-is 것(spans · `edited_from` · `sentence-cuts`)을 두 쪽에. 줄 차례 불변식(12-06 To-be)은 푼다.
- **Read table as / 표 읽기**(표 머리 줄) — 지금 As-is 것을 두 쪽에(틀 표 제외). 다시 세운 줄의 문단은 그 표가 든 문단을 따르고, 표 안에서 문단을 열던 줄은 `read_paragraph_head`로 다시 읽는다.

### 6.3 되돌리기

조작 하나 = `structure_edits` 한 줄 = 문서마다 되돌리기 한 번(내 마지막 것만, 남의 것 뒤면 409 `undo_conflict`). Ctrl+Z가 마지막 쓰기가 구조 조작이면 그것을 되돌린다(지금 As-is · To-be 두 길이 하나로). 쓰기 꼴은 지금 묶음 쓰기(K1: 잠금 → revision 대조 → 문서 마지막 조작 id 대조 → 기록 → revision+1 → `bundle_events` 한 줄 → 예시 새로 고침).

### 6.4 지금 단추 → 새 메뉴

| 지금 | 쪽 | 새 |
|---|---|---|
| Start group here… / Start a new section here… / Start group here… | As-is / To-be / To-be | 여기서 새 문단 |
| Not a group start / Merge into previous · parent section | 둘 / To-be | 위 문단에 붙이기(문단 행에서) |
| Send to previous section / Send to next section | To-be | 위 문단에 붙이기 / 다음 문단으로 보내기 |
| Move to group… · Reset grouping | As-is | 없음 — 나누기 · 붙이기 · 보내기로 |
| Edit number · title… | To-be | 없음 — 맞는 줄에서 새 문단 |
| Hide line / Show line · Mark as noise / Not noise | 둘 / As-is | 숨기기 / 보이기 |
| ⚠ 창(Start · Not start · Move · Dismiss) · "n number jumps · Go" | As-is | ⚠ 툴팁만(두 쪽) — 고치기는 줄 메뉴 |
| Split here… · Join with next · Read table as | As-is | 그대로, 두 쪽 |
| Import paragraph Excel… | As-is | 없음(Download는 남김 — 두 쪽 문단 꼴로) |
| Undo last As-is edit / Undo last structure fix | As-is / To-be | Undo last edit(문서 머리) · Ctrl+Z |
| 창: KeyDialog · BreakDialog · TobeLabelDialog · TobeMoveConfirm | | 확인 창 하나(매핑이 지워질 때) |

## 7. 쓰는 곳

| 곳 | 바뀌는 것 |
|---|---|
| **업로드 · 문서** | 두 쪽 같은 `parse_document`. "Move to As-is / To-be"(쪽 바꾸기)는 다시 파싱 없이 `side`만 바꾸고 그 문서의 매핑을 지운다(확인). **다시 읽기**는 두 쪽 모두: 저장된 추출로 다시 파싱 — 그 문서의 문단 · 줄 · 조작 기록 · 매핑을 지우고 새로 짓는다(확인 창에 건수). 옛 id 지키기 · 매핑 옮기기는 없다 |
| **Assign** | As-is Tree · To-be Tree가 같은 문단 행 · 줄 행 부품과 같은 메뉴를 쓴다(쪽마다 다른 것은 고르기 뜻 — As-is 커서 / To-be 보낼 곳 — 과 보내기 항목뿐). 문단 행 = label + 제목(대표 줄) + 칩, 펼치면 대표 줄을 뺀 줄들. To-be "Groups: n" · 묶음 행 · 합친 제목 줄 · 묶음 꼬리표는 없어진다(WI 글자 행 A · B도 보통 문단) |
| **매핑 · 물려받기** | 줄 > 문단 > 문서 그대로. To-be 대상은 문단(어느 level이든) |
| **Excel** | As-is Step No. = 문단 label(`(front)` · 빈 label은 빈칸). To-be Step No. = `format_step_no(paragraph, 앞 문단들)` — label과 level로 윗 label을 찾아 지금 꼴(`6.1.2` · `Chapter 3` · `Chapter 2, 2.1` · `B (Chapter 2, 2.1)` · `1 (6.1.2)` · `Appendix 1` · `Document Information`). **번호 없는 To-be 문단**(조작으로 생긴 것)의 Step No.는 가장 가까운 윗 번호 문단의 Step No.(같은 번호가 두 행에 나올 수 있다). 위에 번호 문단이 없으면 대표 줄 제목(`Document Information`처럼) — 사용자 결정 2026-12-10. **행은 구간마다 대상 문단 하나**(1차 G1의 "같은 섹션의 묶음들은 한 행 `I, J (Chapter 3)`"은 없어진다 — 앞선 결정을 바꿈) |
| **바뀌지 않음 · Change summary** | To-be 쪽 견줄 줄 = 대상 문단의 보이는 줄(아래 문단까지 모으지 않음 — 지금은 하위 나무 전체). 판정 · 줄 맞추기 함수는 그대로 |
| **추천 · AI 순위** | 후보 = 보이는 To-be 문단 전부(지금은 섹션만). 점수 글 = 대표 줄 두 번 + 문단 줄. 색인 해시는 `structure_edits` id 목록 + 줄 id 최댓값. AI 예시는 사람 매핑에서만 |
| **Batch** | As-is 문단 ↔ To-be 문단, 글자까지 같고 하나뿐일 때(지금 규칙 그대로, 단위만 문단) |
| **Preview · 원본 보기** | 두 쪽 모두 줄 `xml_path`로 칠하고 따라감(`tobe_places`의 마디 자리 셈은 걷음) |
| **바닥 시트** | Result preview · Match 그대로. As-is 문단 탭(A)은 두 쪽 같은 문단 꼴 |
| **관리** | Seeds 탭 · 추천 점검 탭을 걷음. 템플릿 · 아이콘 · 공장/기기 · 사유는 그대로 |
| **설명서** | Assign 조작 절 · Documents 다시 읽기 · Seeds/점검 절을 고쳐 씀 |
| **시드 · 시험** | `seed_v2_demo` · `seed_v2_showcase`를 새 모델로, 쇼케이스의 "구조 고침" 장면은 문단 조작 장면으로. Seed 관련 시험 · 스모크 · `synthetic_answer_sheets.py` 지움 |

## 8. 원칙 넷과의 관계 (2026-12-09)

1. **한 번만**: 대표 줄은 문단 행에만, 펼친 글에서 빠진다. 같은 번호의 떨어진 줄을 합치지 않으므로 "한 번 나온 것은 한 번" 그대로.
2. **문단 단위로 읽기**: 파서의 문단 자르기(§5.2)가 이 원칙의 자리다.
3. **잘못 읽힌 것만 고침**: 조작 넷 + 줄 손질만. 수준 · 번호 · 제목 고치기는 없다.
4. **언어는 숨김 / 보임만**: 다른 언어는 숨김으로 시작, 꼬리표 없음. lang은 속에 남긴다.

## 9. 빠지는 기능 (요약)

참고 매핑표 Seed(가져오기 · 지운 기록 · 줄 글자 · origin seed · 합성 정답표), 추천 점검(eval_runs, rank_eval 작업), 문단 Excel 되받기, 묶음 열쇠 창 · 옮기기(key_pin) · 되돌려 놓기, ⚠ 창 · 끄기, To-be 번호 · 제목 고치기, 합친 제목 줄(C4), To-be 묶음 두 겹(G1~G3의 묶음 행 · Groups: n — 줄 앞 번호 규칙은 문단 규칙으로 남음), Excel "같은 섹션 묶음 한 행", 다시 읽기의 id · 매핑 지키기(B4), To-be 원본 자리 셈(`tobe_places`), 떨어진 같은 번호 합치기.

## 10. 앞선 결정 중 바뀌는 것 (참고만 — 사용자 2026-12-10)

- 12-06 "To-be는 줄 나누기 · 붙이기 · 문단 단위 고침을 하지 않는다, 줄 차례 불변" → 두 쪽 같게 한다.
- N03 "같은 열쇠는 한 묶음" · 열쇠 깊이 3 → 이어진 줄만, 깊이는 `max_depth` 스위치.
- 1차 G1 Excel 한 행 규칙 → 대상 문단마다 한 행.
- 1차 B4 다시 읽기의 id 지키기 → 지우고 새로.
- C2 · As-is 맞추기의 "마지막 출력 언어 줄 지키기"(`line_hide.can_hide_lines`) → 없음(다 숨으면 문단이 숨음).
- "As-is 줄은 v1과 같아야"(골든)는 **줄**에 대해서는 지킨다 — 문단 자르기는 새 규칙이다.

## 11. 나중 (이번 범위 밖)

- **LLM 구조 제안**: 채점 틀의 점수가 낮거나 사람이 많이 고친 문서에 사내 모델이 문단 시작 줄을 제안(제안 행에만, 사람이 받아들임 — G9 · G16). 규칙 스위치로 안 되는 꼴이 쌓이면 그때.
- 실사례로 규칙 다시 고르기(:4444 `structure_edits` 숫자).

## 12. 만드는 사람에게 맡기는 것

- 새 모듈 · 파일 이름, 표 칸의 정확한 꼴(위는 요지), API 경로(묶음 API는 `api-contract.md`를 같은 커밋에서).
- `read_paragraph_head`가 WI 틀 표 행에서 어느 칸 줄을 대표로 삼을지(행의 글 칸이 기본).
- 채점 틀의 조작 수 셈 방식(위 정의를 따르되 세부).
- 화면 부품을 하나로 합치는 방식(As-is Tree · To-be Tree를 한 부품으로 할지, 같은 하위 부품을 쓸지).

## 13. 위험

- **To-be 줄 꼴이 바뀐다**: 지금 To-be 줄(블록마다)이 As-is 줄(번호 칸 · 표 읽기 · 띠 표)로 바뀌어 추천 · 바뀌지 않음 · Batch의 숫자가 달라질 수 있다. 합성 시드로 화면을 보고, 실사례는 :4444.
- **WI 틀 표**: 지금 To-be WI 읽기가 표 구실(Summary · 목차 · 문서 정보 · 관계 · 흐름도)을 가르던 것을 줄 만들기 + 문단 규칙으로 옮겨야 한다 — 가장 큰 옮기기.
- **추천 후보가 늘어난다**(WI 글자 행까지): 순위 품질은 합성으로만 본다.
- 실사례 숫자는 맥에서 못 잰다.

## 부록 A. 지금 두 쪽 대조 (점검 2026-12-10, dev v2.3.26)

| | As-is | To-be |
|---|---|---|
| 자료 구조 | 줄 저장(`asis_lines`), 묶음은 줄에서 셈한 캐시(`asis_groups`, (문서, 열쇠)마다 id 유지) | 업로드 때 지은 나무 저장(`tobe_nodes` 경로 · level · is_section) + 줄(`tobe_lines.node_id`), 그 뒤 고침 7가지 · 다시 읽기만 |
| 문단을 여는 것 | 두 마디 이상 번호, 제목 줄은 한 마디도, 번호만 든 칸. 열쇠 = 앞 3마디 | 조항(스타일 · 자동 번호 · 손 번호 + 제목다움 · 부록), WI 표(Chapter · n.m · A), 섹션 안 줄 앞 번호(G3) — 두 겹 |
| 같은 번호 | 문서 어디서든 한 묶음 | 언어가 다르면 한 마디, 같은 언어면 `#2` + 경고, 첫 조항 번호가 다시 나오면 다음 언어 세트 |
| 1장 앞 | 줄로 저장, 잡음(목차 · 앞 · 이력)으로 숨김, 애매하면 `(front)` 묶음 | SOP는 버림, WI는 문서 정보 · 관계 · 흐름도만 부분 섹션, Summary는 영어 낱말 하나로 |
| 가짜 6.5.1 | 앞 줄 "시작 아님" → 본문이 대표(됨) | 지울 길 없음, 둘째 언어 세트 오판 위험(코드 추론) |
| 숨김 | 셋: 잡음 `is_noise`(묶음 밖) · 다른 언어 `lang`(묶음 안) · 머리말 `part` | 숨기기 = 줄 언어 뒤집기(비교 · Excel에도 듦), 잡음 개념 없음 |
| 손 고침 | 10가지(시작 · 시작 아님 · 옮기기 · 되돌려 놓기 · 끄기 · 언어 · 잡음 · 나누기 · 붙이기 · 표 읽기) + Excel 되받기, 줄 칸에 표시 | 7가지(경계 앞/뒤 · 새 섹션 · 합치기 · 번호제목 · 묶음 열기/닫기 · 숨기기), 나무를 직접 — 다시 읽으면 일부 잃음 |
| 메뉴 | 줄 메뉴 최대 9 + ⚠ 창 + 문서 3 | 섹션 2 · 줄 6 · 숨은 줄 1 · 문서 1, 묶음 줄 메뉴 없음 |
| 매핑 대상 | 묶음 id(FK 없음), 열쇠가 사라지면 첫 줄 따라 옮김 | 마디 id(FK CASCADE), 합치기 · 닫기 · 다시 읽기가 옮김 |
| Excel Step No. | 열쇠 글 | level · number_parts · 윗마디 |
| 추천 · Batch | 묶음 단위 | 섹션만 후보(묶음은 아님) |

전체 근거(파일:줄)는 점검 보고서 세 개(세션 메모)에서 옮겨 왔다.

## 14. 검토 뒤 남은 것 (2026-12-10)

**사용자 답 (2026-12-10)**
1. 운영 배포 차례 — **건너뛰고 한 번에**: 운영은 지금 판 그대로 두고, 새 모델(비우기 포함)을 다 만든 뒤 한 번에 올린다. v2.2.3 ~ v2.3.26을 따로 운영에 내보내지 않는다.
2. 번호 없는 To-be 문단의 Step No. — **가장 가까운 윗 번호 문단의 것**(§7 Excel).
3. 설계 · 시안 승인. 시안 페이지(지금/시안 여섯 장면)는 세션 아티팩트.

**내가 정한 것** (읽으며 확인)
- 0016이 지우는 것 · 남기는 것(§4.3) — 씨앗 묶음은 지우고, 묶음 기록 · 아이콘 묶음 이름은 남김. 파일에서 다시 짓지 않고 다시 올림.
- WI 앞쪽 표 셋은 보이는 문단(§5.2 `wi_front_tables`) — 지금 매핑 대상 · Step No.를 그대로 둔다.
- To-be 읽기 신호는 곁 칸으로만, As-is 골든 줄은 그대로(§5.1).
- 규칙 스위치는 코드 기본값 하나, 문서마다 고르기 없음(§5.2).
- 실사례 고친 수는 db-viewer 조회문으로(§5.3).

## 15. 구현 뒤 (2026-12-10, dev v2.3.27)

일곱 스텝을 모두 끝내 `dev`에 올렸다. 구현 · 검토 중 정한 것(문단 행 메뉴는 문단 통째로, To-be 줄도 메뉴 대상으로 고름, 여럿 고른 문단은 숨기기 · 보이기만, 서버가 더 보내는 값, Documents 단추 등)과 버전(2.x — 사용자 결정)은 제품 명세 §2.3 "한 문단 모델"의 **구현 때 정한 것**에 모았다. 다음은 :4444에서 실사례로 써 보며 사용성을 다듬는 일이다.
