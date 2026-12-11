# 표 · 그림 오브젝트 — 문단 밖으로 빼 하나의 매핑 단위로 (2026-12-10)

> 상태: 설계 — 빌더 확인 반영, 사용자 결정(결정판 아티팩트 `d8987aaa-…` db `answers`, 2026-12-10)을 받아 씀. 기준 코드 dev v2.3.41.
> 다음 세션들의 일(줄 · 하위 문단 단위 매핑, Change summary · Justification AI, 새로 더함)은 이 일 **뒤**에 한다 — 이 설계가 더하는 문단 '이름' 칸을 줄 단위 매핑 세션의 새 문단 이름이 그대로 쓴다.

## 1. 왜

As-is · To-be 문단 안에 표 · 그림이 끼어 있으면 지금은 그 문단의 줄로 함께 보내지고 Excel에도 그 문단 한 행에 묻힌다. 표 · 그림을 따로 보내려고 **New paragraph here**를 누르면 고른 줄부터 **문단 끝까지**가 떼어져(`paragraph_edit._apply_new_paragraph`) 표 아래 문장까지 딸려 가고, 제목 바로 아래면 제목 대체 규칙(`_is_below_title`)이 걸려 앞 줄이 숨는다. 사용자는 표 · 그림을 **하나의 오브젝트** — 이름(`Table 1` · `Figure 2`)이 있고 캡션을 품은 한 덩이 — 로 보고 그대로 매핑해 Excel에 그 이름이 나가기를 바란다. 표는 지금보다 범위가 또렷하게 보여야 한다.

## 2. 목표 · 하지 않을 것

- **목표**: 표 · 그림 줄에서 New paragraph here(Shift+N) → 이름 창 → 그 표(또는 그림)와 붙은 캡션이 **원래 문단 바로 뒤의 따로 선 문단(오브젝트)**이 된다. 원래 문단은 한 덩이로 남는다. 오브젝트는 보통 문단처럼 보내고 Excel에 `Table 1 (6.1.1)` 한 행으로 나간다. 두 쪽(As-is · To-be) 똑같다.
- **목표**: Tree에서 표의 범위를 상자로 보인다(오브젝트가 아니어도).
- **하지 않음**: 올릴 때 저절로 오브젝트 만들기(사용자 결정 — 틀 표 · 레이아웃 표가 섞여 있다, 실사례 As-is 표 2,938 중 번호 캡션 127). 여러 표를 한꺼번에. 줄 단위 To-be 매핑(다음 세션).
- **실패로 볼 것**: 원래 문단이 Tree · Excel에 두 번 나옴(원칙 1 "한 번만"), 표 뒤 문장이 오브젝트로 딸려 감, 화면이 범위 · 이름을 스스로 셈(G15 위반).

## 3. 정한 것 (사용자 2026-12-10, 다시 묻지 않는다)

| 코드 | 결정 |
|---|---|
| T-scope | 이번 세션은 이 일의 설계까지. 줄 단위 매핑 · 두 칸 AI · 새로 더함은 다음 세션, 이 일 뒤 |
| T-approach | **문단 밖으로 뺀다** — 오브젝트는 원래 문단 안에 끼지 않고 그 문단 바로 뒤의 따로 선 문단이 된다. 원래 문단은 이어진 한 덩이로 남는다(사용자 메모: "사이가 아닌 문단 밖으로 빼면 크지 않고 원칙도 지킬 듯") |
| T-trigger | 같은 메뉴 · 같은 단축키 — 표 · 그림 · 캡션 줄의 New paragraph here(Shift+N)가 오브젝트 만들기(이름 창)로 바뀐다 |
| T-auto | 누를 때만. 올릴 때 저절로 만들지 않는다 |
| T-excel | Step No. = `이름 (윗 번호)` — As-is `Table 1 (6.1.1)`, To-be `Figure 3 (Chapter 2, 2.1)`. Simple Description = 캡션 글, 캡션이 없으면 이름 |
| T-content | 그림 오브젝트는 캡션을 내용으로 친다. 캡션도 없으면 이름만으로 한 행, 미배정 수에 든다. 바뀌지 않음 · Change summary는 그림 캡션 ↔ 캡션, 표는 칸 글끼리. 추천 · Batch 후보가 된다. 통째로 숨기면 Excel 행 없음 |
| T-range | Tree의 표 줄을 얇은 중립색 상자로 감싸고 머리 `Table · n rows`(오브젝트면 이름). 접으면 머리 한 줄. 줄 단위(행 · 칸)로 펴 보기는 상자 안에서 그대로. **상자 안은 `┆ a ┆ b ┆` 글이 아니라 진짜 표 모양(칸 격자)으로**(승인 메모 2026-12-10 — "표처럼 보이게, 그걸 더 좋아할 듯") **→ 2026-12-11 뼈대 규칙으로 바뀜**([설계](2026-12-11-table-skeleton-boxes-design.md)) |
| T-undo | 만든 직후 Ctrl+Z 한 번. 나중에 풀기는 오브젝트 메뉴 **Back into the paragraph**(오브젝트로 간 매핑은 확인 창 뒤 지움, 풀면 원래 문단이 보낸 곳을 다시 물려받음). 이름은 **Rename…** |
| T-start | (사용자 결정 2026-12-10 — 권함대로) 오브젝트 시작점은 표 머리 줄(표 자리 줄) · 캡션 · 표 밖 그림 줄뿐. 표 칸 · 행 줄의 New paragraph here는 지금처럼 나누기 — WI 단계 표 · 레이아웃 표 안 나누기를 지킨다 **→ 2026-12-11 뼈대 규칙으로 바뀜**([설계](2026-12-11-table-skeleton-boxes-design.md)) |
| T-inherit | (검토 답, 2026-12-10 "ok") 오브젝트는 따로 선 문단이라 원래 문단이 보낸 곳을 물려받지 않고 **미배정으로 시작**한다. 이름 창에 "6.1.1이 보낸 곳을 더는 물려받지 않습니다" 한 줄. 표 줄 자신으로 보낸 줄 매핑은 줄을 따라간다 |

## 4. 방법 (고른 것과 버린 것)

- **고름 — 줄 차례를 옮겨 따로 선 문단으로**: 오브젝트의 줄(표 가족 + 붙은 캡션)의 `order_index`를 원래 문단 마지막 줄 뒤로 옮기고 그 줄들로 새 문단을 만든다. **문단은 이어진 줄 구간**이라는 불변식(`test_invariants.test_stored_paragraphs_contiguous_nonempty`)을 그대로 지키므로 차례대로 읽는 코드(Excel · 바뀌지 않음 · Batch · 추천 · 진행 수)는 고치지 않는다. 되돌리기는 줄 스냅숏에 `order_index` · `paragraph_id`가 이미 들어 있어(`_LINE_SNAPSHOT_FIELDS`) 지금 길 그대로다. 원본 Preview는 줄의 `xml_path`로 찾아가 차례와 상관없다.
- 버림 — 문단 안의 오브젝트(문단 → 오브젝트 → 줄 새 층): 원래 문단이 물려줄 수 있어 좋지만 매핑 단위 · 물려받기 · Excel 구간 · 화면을 모두 넓혀야 한다.
- 버림 — 문단 셋으로 쪼갬(앞 / 오브젝트 / 이어짐): 원래 문단이 두 번 나오고 이어진 쪽을 따로 보내야 한다(원칙 1).
- 버림 — 줄을 그 자리에 두고 문단을 이어지지 않게(옛 v2 `key_pin` 꼴): 문단 조작 · 판정 전부가 "이어진 구간"에 기대고 있다.

## 5. 동작

### 5.1 자료 (Alembic `0018`, 더하기만 — 기존 행을 바꾸지 않는다)

- `doc_paragraphs.name` 글 칸(빈 글 기본, 1~80자) — 사람이 넣은 문단 이름. 오브젝트는 늘 채워져 있다. 줄 단위 매핑 세션의 "번호 없는 새 문단 이름"이 같은 칸을 쓴다. `label`은 여는 줄에서 다시 읽혀 덮이므로(`paragraph_edit` "label은 여는 줄이 바뀐 문단만 다시 읽는다") 이름을 `label`에 두지 않는다.
- `PARAGRAPH_LABEL_KINDS`에 `table` · `figure` 더함(CHECK 다시 만듦) — 오브젝트 문단의 종류. 오브젝트의 `label`은 빈 글이다.
- `STRUCTURE_EDIT_OPS`에 `make_object` · `release_object` · `rename` 더함(CHECK 다시 만듦). `_PARAGRAPH_SNAPSHOT_FIELDS`에 `name`.
- 시험: `test_migrations.py`에 넓힌 CHECK에 부딪혀 보는 경우(sqlite · postgres 꼴), `test_models_match_migrations`.
- 운영 자료는 지워도 되지만(사용자 결정 2026-12-10) 이 리비전은 지우지 않는다. CHANGELOG 배포 메모에 리비전 한 줄.

### 5.2 범위 고르기 (서버 한 곳 — 새 순수 함수, 예 `paragraph_edit.find_object_range`)

- **어느 줄에서 오브젝트가 되나** — (사용자 결정 2026-12-10 — 권함대로) 표는 **표 자리 줄**(`kind == "table"`, Tree의 표 머리 줄 — 0번 스텝의 범위 상자 머리)과 그 표의 캡션 줄, 그림은 **표 밖 그림 줄**(`kind == "figure"`이고 `table_index` 없음)과 그 캡션 줄. 표 칸 · 행 줄과 표 안 그림 줄은 오브젝트 시작점이 아니다 — 거기서 New paragraph here는 지금처럼 나누기다.
- **표**: 그 표의 가족(`_list_table_family` — 안쪽 표 자리 줄을 눌렀으면 가장 바깥 표로 올라간다) 줄 전부 + 바로 앞 · 뒤에 이어진 캡션 줄(두 언어, 숨은 줄은 캡션이거나 글이 없을 때만 건너뛰고 범위에 넣는다 — 2026-12-11 바뀜, 글이 있는 다른 줄을 만나면 숨었어도 멈춘다). 표 밖 캡션 줄은 `table_index`가 없다(`segment.py:631` · `asis_lines.py:396`) — 칸 안 캡션만 바깥 표의 번호를 가진다. 표 칸 안의 그림은 표의 일부다(그림 오브젝트가 되지 않는다).
- **그림**: 그 줄 + 바로 앞 · 뒤에 이어진 캡션 줄.
- 캡션 줄에서 시작하면 그 캡션이 가리키는 그림 · 표에서 시작한다. `caption_of` 표시(`segment.CAPTION_OF_FLAG`)는 `DocLine`에 없고 원문 블록 flags에만 있다 — 조작은 이미 블록을 읽으므로(`state.load_blocks`) 캡션 줄의 첫 블록 flags로 찾고, 못 찾으면 바로 앞 · 뒤의 그림 · 표 자리 줄로 짐작한다(빌더 몫 — 블록 읽기가 비싸면 짐작만).
- **한 문단 안이어야 한다**: 범위가 두 문단 이상에 걸치면(예 WI 단계 표 — 행이 단계 문단을 연다) 만들지 않는다 — 메뉴는 꺼지고 툴팁 사유 `spans_paragraphs`. 범위가 원래 문단의 줄 전부면(문단이 표뿐) 만들지 않는다 — 사유 `whole_paragraph`(그 문단을 그대로 보내면 된다). 범위가 원래 문단을 여는 줄(첫 줄)을 품으면 만들지 않는다 — 사유 `includes_opening`(H의 label · 종류가 다시 읽혀 `6.1.1`이 바뀔 수 있다 — `_relabel`, 내 판단). 이미 오브젝트 안이면 만들지 않는다(`already_object`). WI 틀 표(`LineTable.is_frame`)는 오브젝트가 되지 않는다(`frame_table`).
- 이름 미리 채움(같은 모듈 순수 함수, 예 `suggest_object_name`): 출력 언어 캡션의 머리 `^(Table|Figure|Fig\.?|표|그림)\s*(\d+)` → `Table 1` · `Figure 1`(`Fig.` → `Figure`), 한글 묶음은 `표 1` · `그림 1`. 출력 언어 캡션이 없으면 다른 언어 캡션에서 같은 규칙. 없으면 빈 칸(사람이 적는다 — 빈 이름은 422).

### 5.3 조작 `make_object` (문단 조작 길 `paragraph_edit` 하나에 더한다)

- 입력: 시작 줄 id 하나 + 이름. 서버가 범위를 다시 고르고(5.2) 거절은 `raise_rule`(새 코드는 `rule.<code>` en · ko).
- 원래 문단 H의 줄 가운데 범위 줄을 H의 마지막 줄 바로 뒤로 옮긴다(사이 줄은 앞으로 당긴다 — 줄 `order_index`만 바꾸고 문서 밖 줄은 그대로). 범위 줄로 새 문단 O를 만든다: `order_index` = H 다음(H 뒤에 이미 H의 오브젝트가 있으면 그것들 사이에서 **원문 차례**로 — 원문 차례는 `_read_sort_key`/블록 자리), `level` = H.level + 1, `label` = "", `label_kind` = `table` | `figure`, `name` = 입력 이름.
- 제목 대체 규칙(`_is_below_title`)은 걸지 않는다 — 다른 조작이다.
- **`_relabel`이 오브젝트를 다시 읽지 않게 한다** — 지금은 새 문단을 늘 다시 읽어(`state.openings`에 없으므로, `paragraph_edit.py:943`) `table` · `figure`를 첫 칸 · 캡션에서 읽은 값으로 덮는다. 오브젝트 문단(`label_kind` `table` · `figure`)은 다시 읽기에서 빼고, 뒤에 표 읽기로 여는 줄이 바뀌어도 그대로다.
- `PARAGRAPH_LABEL_KINDS`를 이름 여덟 개로 풀어 받는 곳(`export_rows.py:89` · `paragraphs.py:53`)을 함께 고친다(종류를 더하면 import가 깨진다).
- 매핑: 지우는 것이 없다(줄 매핑은 줄을 따라가고 H의 문단 매핑은 그대로). `confirm`이 필요 없다. 오브젝트는 H가 보낸 곳을 물려받지 않지만 **문서째 보낸 곳은 다른 문단처럼 물려받는다**(`resolve_targets` 그대로 — 그때는 미배정으로 시작하지 않는다). 오브젝트의 줄 일부를 줄 매핑으로 따로 보냈다면 Excel 구간이 나뉘어 행이 여럿이 된다(지금 규칙 그대로). 응답의 영향에 "H가 보낸 곳을 더는 물려받지 않는 줄 수"를 실어 화면이 이름 창 한 줄에 쓴다 — 이 수는 서버가 `resolve_targets`로 센다.
- 기록 `structure_edits` 한 줄(op `make_object`), 되돌리기 `undo_edit`가 줄 차례 · 문단을 되살린다. 예시 새로 고침(`refresh_document_examples`) · revision · `bundle_events`는 지금 조작과 같다.

### 5.4 오브젝트 문단에 되는 조작 · 안 되는 조작

- 된다: 줄 · 문단 숨기기 · 보이기, **Rename…**(op `rename`, 1~80자, 같은 이름이면 바뀐 것 없음), **Back into the paragraph**(op `release_object`), 표 읽기(`read_table` — 새 줄은 같은 블록의 옛 줄 문단에 들므로 오브젝트 안에 남는다. 빌더가 시험으로 확인하고, 안 되면 꺼서 "Back into the paragraph 먼저" 사유).
- 안 된다(메뉴 꺼짐 · 서버 거절 사유 `object_paragraph`): 오브젝트 안에서 새 문단 · 위에 붙이기 · 다음으로 보내기 · 줄 나누기 · 붙이기. **이웃 문단에서 오브젝트로 넘기는 것도 안 된다** — 오브젝트 바로 뒤 문단의 위에 붙이기, 오브젝트 바로 앞 문단(H)의 다음으로 보내기, 줄 붙이기(`join_next`)가 오브젝트 경계를 넘는 것. 판정은 `EditLayout.read_refusal` 한 곳(메뉴 `can_*`와 쓰기 거절이 같은 판정 — 지금 규칙).
- **H는 저장하지 않는다**(내 판단 — 칸 하나 덜고, H가 합쳐지거나 나뉘어도 낡은 참조가 남지 않는다). 대신 **원문 자리**(줄의 첫 블록 자리 — `_read_sort_key`)로 찾는다: 오브젝트 아닌 줄 가운데 원문 자리가 오브젝트 첫 줄 바로 앞인 줄의 문단이 지금의 H다(없으면 문서 첫 문단).
- 만들 때 자리: O는 H의 마지막 줄 바로 뒤, 그 자리에 이미 오브젝트들이 이어 있으면 그것들 사이에서 원문 자리 차례.
- `release_object`: 오브젝트 줄을 그때의 H(위 규칙)로 되돌리되 H의 줄 가운데 원문 자리 차례로 끼운다(원문 자리가 H 끝보다 뒤면 H 끝에). 오브젝트가 As-is 대상 · To-be 대상인 매핑은 지운다(지금 `confirm` 길 — 확인 창에 수). 오브젝트 문단을 지운다.
- 원래 문단 H가 다른 조작으로 사라지거나(위에 붙이기로 앞 문단에 합쳐짐) 바뀌어도 오브젝트는 남는다 — 따로 선 문단이다. 이때 "윗 번호"는 Excel 규칙대로 그때 바로 위 번호 문단이다.

### 5.5 메뉴 판정 · 읽기 응답

- 줄마다 `can_make_object`(+ 꺼진 사유)와 `object_kind`(`table` | `figure` | null — 이 줄에서 New paragraph here를 누르면 무엇이 되나)를 싣는다(`fill_menu_verdicts`). `object_kind`가 있는 줄의 New paragraph here는 `can_start` 대신 `can_make_object`를 읽는다 — 화면은 `menuItemsFor` 한 곳에서 그 값만 읽는다(`source-rules` "paragraph edit verdicts").
- 이름 미리 채움 · 범위 줄 수 · 물려받지 않게 되는 줄 수는 창을 열 때 묻는 읽기 API 하나(예 `GET /bundles/{id}/paragraphs/object-preview?line_id=`)가 낸다 — 줄마다 싣지 않는다.
- 문단마다 `name`, 문단 행 글(`ParagraphView.title`)은 오브젝트면 캡션(출력 언어 → 다른 언어), 없으면 이름.

### 5.6 내용 줄 · 상태 · Excel (판정 한 곳)

- 내용 줄 판정에 문단 맥락을 더한다: **오브젝트 문단에서는 캡션 줄과 그림 · 표 자리 줄도 내용 줄**이다(자리 줄은 글이 없어도). 보통 문단은 지금 그대로(`CONTENT_KINDS`). 판정 함수는 `paragraphs.py` 한 곳 — 지금 `is_content_line`을 부르는 곳(문단 상태 · 진행 수 · 물려받기 풀이 · Excel 구간 · 바뀌지 않음 · Batch · 추천 점수 글 · 예시)이 문단 종류를 알고 부르게 한다. 어떻게 넘길지(문단 종류 인자 · 줄에 미리 표시)는 빌더 몫, 둘째 판정은 두지 않는다.
- **지금 사본 셋을 걷는다**: SQL로 먼저 거르는 `mappings.py:376`(`DocLine.kind.in_(CONTENT_KINDS)` — 오브젝트가 배정 화면에서 빈 문단으로 읽힌다) · `paragraph_store.py:495`의 같은 꼴, 프런트 `lib/paragraph-model.ts:89` `isContentLine`(고를 수 있는 줄 · 흐린 줄 · 바닥 시트 · `pick-panel` · `target-list`). 프런트는 서버가 줄마다 싣는 `is_content` 값을 읽게 바꾼다(G15 — 사본을 두지 않는다).
- 그래서 오브젝트는 숨지 않았으면 늘 비지 않은 문단이다 — 미배정이면 진행 수 · 남은 일 "미배정 문단"에 든다.
- Excel(`export_rows`):
  - `format_step_no`: `label_kind`가 `table` · `figure`면 `f"{name} ({holder})"` — holder는 글자 문단과 같은 찾기(`_HOLDER_KINDS`이고 level이 더 낮은 가장 가까운 위 문단, 내 판단 — 괄호가 겹치는 `Table 1 (B (Chapter 2, 2.1))`을 피한다. H가 글자 문단이면 `Table 1 (Chapter 2, 2.1)`), 없으면 이름만. As-is Step No. 칸(지금은 `paragraph.label` 그대로, `export_rows.py:476`)도 오브젝트면 같은 꼴로 짓는다.
  - 번호 없는 보통 문단의 위 찾기(`label_kind != KIND_NONE`, `export_rows.py:142`)는 오브젝트를 건너뛴다 — 오브젝트 뒤 번호 없는 문단이 `Table 1 (…)`을 물려받지 않게.
  - Simple Description: 오브젝트면 캡션(출력 언어 → 다른 언어, 번호 범위는 떼지 않는다 — 캡션의 `Table 1.`은 문단 번호가 아니다), 없으면 이름. 300자 · 아이콘 규칙은 지금 그대로.
  - 행 차례는 문단 차례라 원래 문단 행 바로 뒤에 선다.
- 바뀌지 않음 · Change summary: 견줄 줄은 위 내용 줄 판정을 따른다 — 그림은 캡션 ↔ 캡션, 표는 칸 ↔ 칸. 자리 줄은 글이 없어 약한 글로 빠진다(지금 규칙).
- 추천 점수 글(`section_rank.build_paragraph_score_text`)은 캡션 + 칸 글. Batch 견줄 글(`exact_match._read_side`)도 같은 내용 줄. 오브젝트의 대표 줄 빼기(제목 꼴)는 하지 않는다(`HEAD_TITLE_KINDS`에 넣지 않음).
- `paragraphs.find_label_breaks`(번호 튐)는 오브젝트를 건너뛴다.

### 5.7 화면 (두 쪽 같은 부품 — `paragraph-tree.tsx` · `paragraph-menu.tsx`)

- **이름 창**(`Modal` `sm`): 제목 "Table object" / "Figure object", 이름 칸(`EditText` 아님 — 창 안 입력, 미리 채움), 범위 한 줄("This table and 1 caption line"), 물려받기 한 줄("No longer follows 6.1.1's targets" — 수가 0이면 없음), **Create**(Enter) · Cancel(Esc). Shift+N이 표 · 그림 · 캡션 줄에서 이 창을 연다(`lib/assign-keys.ts` 표 · 설명서 `{#assign-keys}` 함께).
- **오브젝트 문단 행**: 앞에 `Table2` · `Image` 아이콘, 글은 `이름 · 캡션`(캡션 없으면 이름), 들여쓰기는 level대로(원래 문단 아래 한 단). 메뉴: Rename… · Back into the paragraph · 숨기기. 프런트 나무의 부모 쌓기(`paragraph-model.ts:75` — none이 아닌 문단을 부모 후보로)는 오브젝트를 부모로 쌓지 않는다(아래 문단을 품지 않게).
- **표 범위 상자**: 같은 바깥 표 가족의 이어진 줄을 중립색 얇은 테두리 상자로 감싸고 위에 머리 `Table · 5 rows`(오브젝트 안이면 이름). 머리를 누르면 상자 접기(머리 한 줄). 행 수는 서버 `tables[]`의 값.
- **상자 안은 칸 격자로 그린다**(승인 메모): 칸 줄(표를 Paragraphs로 읽음)은 줄의 `row_index` · `col_index`로 격자 칸에 놓고 칸마다 지금처럼 고를 수 있는 줄이다(고름 · 메뉴 · 선 띠 · 숨김 표시가 칸 단위로). 행 줄(Rows로 읽음 — 칸 글을 ` | `로 이은 한 줄)은 서버가 칸 글 목록을 함께 실어(예 줄의 `cells`) 한 행으로 그리고, 고름은 행 단위 그대로. 화면은 ` | `를 스스로 자르지 않는다(G15). 한 칸에 줄이 여럿이면(칸 안 문장 나눔) 그 칸 안에 세로로 쌓는다. 병합 칸 · 안쪽 표처럼 격자에 안 맞는 표는 지금처럼 줄 목록으로 상자 안에 그린다(판정은 서버 — 예 `tables[].grid: boolean`). 열 폭은 칸 글 길이로 나누되 Tree 폭 안에서 줄바꿈(가로 굴림 없음), 긴 표는 접기로. 상자는 표가 문단 경계에 걸려도 한 문단 안 조각마다 그린다. 색은 토큰만(raw hex 금지), 메모리 "중립 타일 + 토큰 색 띠" · 한쪽 막대는 직각.
- 접기 · 펼치기 움직임은 `use-tree-fold-motion`을 쓰고 새 이펙트를 늘리지 않는다(`effect-baseline.json`).
- i18n en · ko 한 쌍, `data-testid`(`assign-object-name` · `assign-object-create` · `assign-table-box-<table>` 등), 설명서 `#assign` 문단 조작 절에 한 단락 + Export 절에 `Table 1 (6.1.1)` 한 줄.

## 6. 시험 · 확인

- backend: 범위 고르기 표(표 + 앞 캡션 두 언어 · 그림 + 뒤 캡션 · 캡션 없음 · 안쪽 표 줄에서 시작 · 캡션 줄에서 시작 · 두 문단에 걸침 거절 · 문단이 표뿐 거절 · 틀 표 거절), 이름 미리 채움(영 · 한 · `Fig.` · 다른 언어만), `make_object`(줄 차례 · 새 문단 자리 · level · 문단 이어짐 불변식 · 같은 문단에 둘째 오브젝트의 원문 차례), 되돌리기 · `release_object`(원문 자리로) · `rename`, 이웃 조작 거절, 내용 줄 판정(오브젝트 / 보통), Excel(`Table 1 (6.1.1)` · To-be `Figure 3 (Chapter 2, 2.1)` · Simple Description 캡션 · 캡션 없는 그림 이름 · 행 차례), 바뀌지 않음(캡션 ↔ 캡션), 숨김(행 없음), 메뉴 판정이 쓰기 거절과 같다. `test_invariants`(문단 이어짐 · 거절 코드 문구).
- frontend: `menuItemsFor`(표 · 그림 줄에서 New paragraph here = 오브젝트), 이름 창, 표 상자 계획(순수 모델에 — 예 `paragraph-model`), i18n, 설명서 시험.
- 스모크: Assign As-is · To-be 각각 표 하나를 오브젝트로 → Export 미리보기 `Table n (…)` 행 → Ctrl+Z. 시드(`seed_v2_demo` · showcase)에 캡션 붙은 표 · 그림이 있는지 보고 없으면 합성 문서에 더한다.
- 실사례(맥에 없으면 :4444에서 사용자): SOP-QC-00176 6.1.1(Figure 1 · Table 1), SOP-QC-00092 7.8 Table 5, SOP-QC-00077 9.1.2 Figure 3.

## 7. 스텝 (모음 브랜치 — 백엔드만 올리면 화면이 반쪽)

| 스텝 | 브랜치 | 내용 |
|---|---|---|
| 0 | `feat/table-range-box` (따로, 먼저) | Tree 표 범위 상자 · 접기 · 칸 격자 — 읽기 응답에 격자 재료(`cells` · `grid`)를 더하는 작은 서버 일과 화면, 혼자 올라가도 보인다 |
| 1 | `feat/table-object` ← `feat/table-object-1-model` | Alembic 0018 · 범위 고르기 · 이름 미리 채움 · `make_object` · `release_object` · `rename` · 이웃 거절 · 메뉴 판정 · 미리보기 API |
| 2 | `feat/table-object-2-rules` | 내용 줄 판정(문단 맥락) · 상태 · Excel Step No. · Simple Description · 바뀌지 않음 · 추천 · Batch · 번호 튐 |
| 3 | `feat/table-object-3-screen` | 이름 창 · Shift+N · 오브젝트 행 · 메뉴 · i18n · 설명서 · 스모크 |

스텝마다 그 diff만 검토해 모음에 합치고, 모음을 `dev`에 합칠 때는 시험 · 고친 화면 스모크만(루트 CLAUDE.md). 앱 동작이 바뀌는 dev 푸시마다 PATCH 하나. 제품 명세 §2.3에 결정 한 줄(T-approach · T-content — 오브젝트 문단은 캡션 · 자리 줄을 내용으로, U5를 좁게 바꿈), `backend/CLAUDE.md` "한 곳에만 두는 판정"에 범위 고르기 · 내용 줄 판정 한 줄, `api-contract.md` · `backend.md` · `frontend.md` · `feature-map.md`.

## 8. 빌더에게 맡김

- 이름 칸 길이 상한 · 줄 차례 옮기기의 구현(`_shift_tail`을 두 번 쓸지 한 번에 다시 셀지).
- 내용 줄 판정에 문단 종류를 넘기는 방법(5.6).
- 오브젝트 안 `read_table`을 열지 닫을지(5.4 — 시험 결과로).
- 표 상자의 정확한 모양(테두리 두께 · 머리 글 크기)은 지금 토큰 안에서.
