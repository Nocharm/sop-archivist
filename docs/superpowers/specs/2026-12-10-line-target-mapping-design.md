# 줄 단위 매핑 — To-be 줄로 보내기 · 새 문단 이름 · 줄 Step No. (2026-12-10)

> 상태: 설계 — 사용자 결정 셋(결정판 아티팩트 `8e318908-…` db `answers`, 경우별 시안 `8759fd93-…` db `answers` 두 차례, 2026-12-10)을 받아 씀. 기준 코드 dev v2.3.47.
> 1차(이 설계) 뒤에 2차(Change summary · Justification 두 칸 AI)와 3차(새로 더함)가 온다.

## 1. 왜

지금 매핑의 To-be 대상은 **문단** 하나뿐이다(`mappings.target_kind` = paragraph · deleted).
As-is는 문서 · 문단 · 줄을 고를 수 있지만, To-be 쪽은 2.1 문단 안의 `1)` 단계 하나만 받는 경우에도 문단 전체를 가리킨다.
그래서 Excel To-be Step No.가 `Chapter 2, 2.1`에서 멈추고, Change summary도 문단 전체 글과 견준다.

사용자는 줄 단위로 보낸 결과가 Excel에 그대로 나오기를 바란다(`1) (Chapter 2, 2.1)`).
또 New paragraph here로 연 번호 없는 문단에 이름을 붙여 Excel에 그 이름이 나오기를 바란다.

## 2. 목표 · 하지 않을 것

- **목표**
  - 줄을 대상으로 저장한다. As-is 문단|줄 → To-be 문단|줄의 네 조합이 모두 되고, 떨어진 줄 여럿도 된다.
  - 문단 조작이 그 줄에 닿아도 정한 규칙대로 남거나 지워진다.
  - Excel Step No. · Change summary · 바뀌지 않음이 고른 줄을 따른다.
  - 번호 없는 문단에 이름을 넣는다. 그림 · 캡션 · 표 자리 줄도 고를 수 있다. 모두 두 쪽 같다.
- **하지 않음**
  - 추천 · AI 순위 · Batch는 문단 단위 그대로 둔다. 줄은 사람이 고른다.
  - 두 칸 AI · 새로 더함은 2 · 3차에서 한다.
- **실패로 볼 것**
  - 화면이 줄 번호나 Step No.를 스스로 센다(G15 위반).
  - 줄 대상이 문단 조작 뒤 엉뚱한 줄을 가리킨다.
  - 숨긴 것이 Excel에 남는다.
  - 두 쪽 동작이 다르다.

## 3. 정한 것 (사용자 2026-12-10, 다시 묻지 않는다)

| 코드 | 결정 |
|---|---|
| L-scope | 1차만 지금(줄 · 새 문단 매핑과 Excel), 2 · 3차는 뒤에 |
| L-store | **줄 자체를 대상으로** 저장한다 — As-is 문단\|줄 → To-be 문단\|줄 네 조합, 떨어진 줄 여럿도 |
| L-step | 줄 번호가 있으면 `1) (Chapter 2, 2.1)`, 없으면 문단 Step No. `Chapter 2, 2.1` |
| L-multi | 같은 문단의 줄 여럿은 한 행 `1), 2) (Chapter 2, 2.1)`, 다른 문단이면 문단마다 한 행(지금 규칙) |
| L-nested | 이름 넣은 문단 · 글자 문단 안의 줄은 괄호 하나에 쉼표로 잇는다 — `1) (Sample prep, Chapter 2, 2.1)` · `1) (B, Chapter 2, 2.1)` |
| L-name | 번호 없는 문단의 **번호 자리(`·`)를 눌러** 그 자리에서 이름을 넣는다(메뉴 항목 없음), 이름 있는 문단도 이름을 눌러 고친다. 사람이 넣은 이름 왼쪽에 ✎. 두 쪽 같다. Excel `Sample prep (Chapter 2, 2.1)`, As-is `Rinse (7.2)` |
| L-click | To-be 줄은 **As-is처럼 두 번 눌러** 고른다 — 한 번은 문단이 보낼 곳(누른 줄에 점선 테 "한 번 더 누르면 이 줄만"), 두 번째에 줄. 줄을 골라 둔 동안 같은 문단의 다른 줄은 한 번에, Shift · Ctrl은 바로 줄 |
| L-edit | ① 줄이 남으면 줄 매핑은 줄을 따라간다(New paragraph here · Attach above · Send to next). ② 나누기는 두 조각 모두 받는다(지금 As-is와 같다, 확인 창 없음). ③ 사라지는 줄(붙이기의 뒤 줄 · 표 다시 읽기)과 없어지는 문단으로 보낸 것은 지우고 확인 창을 띄운다(지금 규칙), 창에 "줄을 따라가는 수"를 더한다 |
| L-hide | **숨기면 매핑도 지운다** — 두 쪽 모두. 숨긴 줄 · 문단이 보낸(As-is) · 받은(To-be) 행. 문단 매핑은 줄 하나만 숨기면 남는다. 보이는 줄이 0개가 되면 문단을 숨긴 것과 같다. **확인 창 없이** 바로 지우고 "매핑 n개 지움 · Undo" 알림만. Ctrl+Z(숨기기 되돌리기)는 매핑도 살리고, Show로 다시 보이면 매핑은 돌아오지 않는다 |
| L-objline | 그림 · 캡션 · 표 자리 줄도 고를 수 있다(Shift+N = 오브젝트 만들기, 줄로 보내기도 된다). 보내기 진행 수는 지금처럼 내용 줄만 센다 |
| L-others | 바뀌지 않음 · Change summary는 To-be 쪽 고른 줄만 견준다. 추천 · AI 예시 · Match · 받은 수는 줄 대상을 그 줄의 문단으로 센다 |
| L-rule | Step No. 줄 번호: 고른 줄 가운데 **번호 있는 줄의 번호만** 적고, 하나도 없을 때만 문단 Step No.(시안 e를 `2) (Chapter 2, 2.1)`로 — 고친 시안 승인) |

## 4. 방법 (고른 것과 버린 것)

- **고름 — 새 대상 종류 `line`.**
  `mappings`에 `target_line_id`(FK `doc_lines.id`)를 더하고 `target_kind`에 `line`을 더한다.
  줄 대상 행은 `target_paragraph_id`가 비어 있고, 그 줄의 문단은 읽을 때 `doc_lines.paragraph_id`에서 찾는다.
  이렇게 하면 줄이 다른 문단으로 옮겨 가도(Attach · Send · New paragraph) 행을 고치지 않고 "줄을 따라간다".
- **버림**
  - 줄 대상 행에 `target_paragraph_id`를 함께 적기: 문단 조작마다 고쳐야 하고, 잊으면 엉뚱한 문단을 가리킨다.
  - 줄 번호 목록을 JSON으로 한 행에 담기: 유일 제약 · FK · 되돌리기 스냅숏이 모두 깨진다.
- **문단이 없어질 때 문단 매핑을 그 문단의 줄들로 바꿔 남기기** — 버림. 사람이 정하지 않은 범위가 되므로 지금처럼 지우고 묻는다(시안 5-6, 사용자 승인).

## 5. 동작

### 5.1 자료 (Alembic `0019`, 더하기만 — 기존 행을 바꾸지 않는다)

- `mappings.target_line_id` INTEGER NULL, FK `doc_lines.id` ON DELETE CASCADE, 인덱스.
- CHECK
  - `target_kind`에 `line`을 더한다(`constants.MAPPING_TARGET_KINDS = ("paragraph", "deleted", "line")`, `TARGET_LINE`).
  - `(target_kind = 'line') = (target_line_id IS NOT NULL)`을 더한다. 기존 `target_paragraph` CHECK는 그대로다(line이면 문단 id가 없다).
- 유일 제약
  - 부분 유일 인덱스 `uq_mappings_source_without_paragraph`의 조건을 `target_kind = 'deleted'`로 바꾼다(지금 조건 `target_paragraph_id IS NULL`은 줄 행 여럿을 막는다).
  - `(bundle_id, source_kind, source_id, target_line_id)` 부분 유일 인덱스 `WHERE target_line_id IS NOT NULL`을 더한다.
  - 인덱스를 다시 만드는 것이고 행은 그대로다.
- sqlite는 표 다시 만들기(batch)로 한다 — 0018과 같은 길. `sqlite_autoincrement`를 지킨다(되돌리기가 제 id로 되살린다).
- 다른 표(AI 예시 `target_kind` — models.py `Example…`)는 바꾸지 않는다. 줄 대상은 그 줄의 문단으로 적는다(L-others).
- 배포 메모: 0019는 더하기만이다(열 하나, CHECK · 인덱스 조건). 지우거나 바꾸는 행은 없다.

### 5.2 판정 (서버 한 곳)

- `mapping_rules.Target`에 `line_id: int | None`을 더한다. 대상 집합 열쇠는 `(kind, paragraph_id, line_id)`이고, `_get_target_set` · `read_paragraph_state`가 같은 열쇠를 쓴다.
- 줄 대상의 문단은 `Target.paragraph_id`에 채워 준다. 행은 비어 있어도 읽을 때 그 줄의 지금 문단을 넣는다.
  - 그러면 "문단으로 센다" 소비처(받은 수 · 예시 · 추천 · Match)가 `paragraph_id`만 보고 돌아간다.
  - 다만 `kind == TARGET_PARAGRAPH`로 거르는 곳은 `kind in (paragraph, line)`인지 하나씩 본다.
- **줄 머리 표지** `paragraphs.read_line_marker(text, auto_label) -> str`(한 곳)
  - 받는 꼴: `1)` · `(1)` · `1.` · `a)` · `(a)` · `a.` · `가.` · `가)` · `①`~`⑳`. 없으면 `""`.
  - 글머리표 · 양(`2.5 mL`)은 표지가 아니다.
  - 글에 없으면 auto_label(자동 번호)을 본다 — `read_line_front_number`와 같은 순서.
  - `/lines` 응답의 줄마다 `marker`로 보낸다. 화면은 칩 · 받은 표시에 이것만 쓴다.
- **Step No.** `export_rows.format_step_no` 옆에 `format_line_step_no(markers, paragraph, preceding)`를 둔다. 꼴은 여기 둘만이다.
  - 표지가 하나도 없으면 `format_step_no`와 같다.
  - 있으면 `"{표지들 ', '} ({안})"`이다. 안 = 그 문단 Step No.를 괄호 없이 편 것이다.
    - 글자 `B (Chapter 2, 2.1)` → `B, Chapter 2, 2.1`.
    - 이름 · 오브젝트도 같다.
    - 번호 문단은 label 그대로다.
    - 번호 없는 문단은 윗 번호 문단의 편 꼴이다.
  - 그러려면 `format_step_no`가 안에서 (자기, 괄호 안) 두 조각을 내는 함수(`_split_step`)를 두고, 두 꼴이 그것을 조립한다.
- **번호 없는 문단 이름**(L-name)
  - `format_step_no`의 KIND_NONE 갈래는 `name`이 있으면 `"{name} ({윗 번호})"`이다(윗 번호가 없으면 이름만).
  - As-is Step No. 칸(지금 `paragraph.label` 그대로)도 번호 없는 문단에 이름이 있으면 `format_step_no`를 쓴다 — `Rinse (7.2)`.
  - 이름 없는 번호 없는 문단은 지금처럼 빈칸이다.

### 5.3 저장 API (`POST /bundles/{id}/mappings`)

- `TargetIn.kind`에 `"line"`을 더한다. `id`는 To-be 줄 id다.
- 검사
  - 이 묶음의 읽은 To-be 문서 줄인지(422 `target_line_not_in_bundle`).
  - 보이는 줄인지(422 `target_line_hidden` — L-hide와 맞춘다).
  - 고를 수 있는 줄인지(내용 줄 또는 오브젝트 시작 줄, 422 `target_line_not_pickable`).
- Deleted는 혼자여야 한다는 규칙(`delete_with_target`)은 "Deleted가 아닌 것과 섞이면"으로 넓힌다.
- `_Writer`의 대상 열쇠는 `(kind, paragraph_id|line_id)`이다(`_dedupe_targets`). `_add`는 kind에 따라 `target_paragraph_id` 또는 `target_line_id`에 쓴다.
- 읽기 `TargetOut` · `MappingRowOut`에 `line_id`(줄 대상만)를 더하고, `paragraph_id`는 5.2대로 그 줄의 문단이다.
  - 새 거절 코드는 `rule.<code>` en · ko를 같은 커밋에(체크리스트).
- 스냅숏 · 되살리기(`snapshot_mapping` · `restore_mapping` · `_snapshot` · `is_same_mapping` · `undo_mappings` · `_has_lost_references`)가 `target_line_id`를 싣는다.
  - 되살릴 때 줄이 없으면 지금 문단과 같게 "잃은 참조"로 본다.
- 문서 지우기 · Re-read(`delete_document_mappings` · `_build_document_filter`)는 그 문서의 줄을 가리키는 행도 지우고 `Target removed` 까닭에 든다.

### 5.4 문단 조작 (`paragraph_edit`, L-edit · L-hide)

| 조작 | 줄 대상 행 | 문단 대상 행 |
|---|---|---|
| New paragraph here · 제목 대체 | 그대로(줄을 따라감) | 그대로 · 문단이 없어지면 지움(`_drop_paragraph`, 지금) |
| Attach above · Send to next | 그대로 | 없어지는 문단 것 지움(지금) |
| Split here… | 뒤 조각마다 같은 행을 더한다(As-is 줄 출처를 베끼는 지금 코드처럼, `target_line_id`만 바꿔) | 그대로 |
| Join with next | 뒤 줄 것 지움 · 앞 줄 것 그대로 | 그대로 |
| Read table as… | 바뀌는 표 줄 것 지움 | 그대로 |
| Make object · Back into paragraph | 그대로(줄이 옮겨 갈 뿐) | 지금 규칙 |
| **Hide** | 숨긴 줄 것 지움 | 숨긴 문단 것 · 보이는 줄이 0개가 된 문단 것 지움 |
| **Show** | 돌아오지 않음 | 돌아오지 않음 |

- 지우기는 모두 `state.remove_mappings`로 해 조작 기록에 실린다. 그래서 Ctrl+Z가 되살린다(지금 길).
- 줄 대상 행을 찾는 `_load_line_rows`류는 As-is 출처 행과 To-be 대상 행을 함께 읽는 함수로 넓힌다. 이름은 빌더가 정한다.
- 숨기기도 지금 확인 길(`applied=false` + `mappings_removed`)을 그대로 쓴다. 화면이 숨기기에서는 늘 `confirm=true`로 한 번에 보내고, 응답의 `mappings_removed`로 알림을 띄운다(L-hide "확인 창 없이").
  - 서버 규칙은 다른 조작과 같고, 묻지 않는 것은 화면의 몫이다.
- **확인 창 수**: 응답에 `mappings_following`(문단이 없어질 때 그 문단의 줄로 보낸 것 가운데 줄을 따라가는 수)을 더한다. 화면은 0이 아닐 때만 한 줄을 보인다.
- **이름**(L-name): 지금 `rename` 조작(0018, 오브젝트 전용)을 번호 없는 문단에도 연다.
  - 판정은 `build_edit_layout`의 문단마다 `can_name`이다: 오브젝트이거나 label이 빈 문단(`label_kind == none`).
  - 빈 이름은 이름 지우기다(오브젝트는 지금처럼 빈 이름 거절).
  - 기록 · Ctrl+Z는 지금 rename 그대로다.

### 5.5 고를 수 있는 줄 (L-objline)

- `/lines` 줄마다 `can_pick`을 보낸다: 내용 줄(`is_content_line`) 또는 오브젝트 시작 줄(표 자리 줄 · 캡션 · 표 밖 그림 줄 — `find_object_range`가 받는 시작점과 같은 판정).
  - 화면은 지금의 "흐리게 · 고를 수 없음" 대신 이것을 읽는다.
- 그 줄에서 Shift+N = 오브젝트 만들기(지금 메뉴 판정 `can_make_object` 그대로).
- As-is 진행 수 · 상태는 지금처럼 내용 줄만 센다. 그림 줄을 줄로 보낸 행은 Excel에 그 문단 Step No.로 나간다.

### 5.6 Excel · 바뀌지 않음 · Change summary (L-step · L-multi · L-others)

- `resolve_paragraphs`의 구간 열쇠에 `line_id`를 넣는다. 그러면 줄 대상이 다른 As-is 줄은 다른 구간이 된다.
- `list_row_sources`는 구간의 대상들을 **행 대상**으로 묶는다.
  - 문단 대상은 하나씩이다.
  - 줄 대상은 그 줄의 To-be 문단마다 한 묶음이다(첫 등장 차례, 줄은 문서 차례).
  - `RowSource.target`을 `RowTarget(kind, paragraph_id, line_ids)`로 바꾸고, `covering`은 묶음의 줄을 준 행 전부다.
- To-be Step No. 칸: 문단 대상은 `format_step_no`, 줄 묶음은 `format_line_step_no`(5.2).
- Change summary · 바뀌지 않음(`unchanged`): 줄 묶음은 그 줄들만 To-be 글로 견준다(보이는 줄, 문서 차례). 문단 대상은 지금 그대로다.
  - `unchanged`의 판정 함수 하나를 두 곳(Excel · 화면 Send 카드)이 함께 쓴다(지금처럼).
- Info · 남은 일 · 행 수는 `RowSource`를 읽으니 따라온다.

### 5.7 화면 (두 쪽 같은 부품)

- **To-be 줄 고르기**(L-click)
  - `assign-board`의 As-is 줄 고르기(첫 누르기 점선 테 · 두 번째 줄 · 같은 문단 한 번 · Shift/Ctrl)를 To-be에도 같은 함수로 쓴다.
  - To-be 고른 줄은 보낼 곳이다 — Enter · Ctrl+Enter(Also to…)가 줄 대상으로 보낸다. Esc로 푼다.
  - 메뉴 대상은 지금처럼 누른 줄이다.
- **보낸 곳 표시**
  - As-is 칩 `→ 2.1 · 1)`: 문단 표시 번호 + ` · ` + `marker`, 없으면 줄 글 앞 12자 + …. 여럿이면 `+n`.
  - Send 칸 SENT TO 카드 경로 끝에 ` · 1)`과 그 줄 글.
  - 링크 띠는 To-be 줄 행까지 가고, 그 줄이 접혀 있으면 문단 행에서 점선으로 끝난다.
  - To-be 줄 행 끝에 `← 7.1`. 문단 받은 수에 줄 대상도 센다.
- **숨기기 알림**(L-hide): 숨기기 · Shift+H는 확인 창 없이 `confirm=true`로 보낸다. `mappings_removed > 0`이면 "Hidden · n mappings removed · Undo" 알림(Undo = Ctrl+Z와 같은 되돌리기).
- **확인 창**: 문단이 없어지는 창에 `mappings_following` 줄("n mappings to its lines follow them").
- **이름**(L-name)
  - `can_name`인 문단 행의 번호 자리가 단추가 된다(`·` 또는 ✎ + 이름, 툴팁 "Name this paragraph" / "Name you entered — click to edit").
  - 누르면 그 자리 입력: Enter 저장, Esc 취소, 비우고 Enter면 지움. 아래에 Excel Step No. 미리 보기가 붙는다 — 서버가 계산해 보낸 값(`step_no_preview`)이거나 저장 뒤 다시 읽은 값.
  - F2 = 고른 문단의 이름 넣기.
  - 오브젝트는 지금처럼 Rename… 창이고 ✎는 붙이지 않는다.
- **고를 수 있는 줄**: `can_pick`을 읽는다(흐림을 걷는다).
- 사용 설명서 글(`user-manual.md`)은 스텝마다 같은 커밋에. 단축키 표에 F2를 넣는다.

## 6. 시험 · 확인

- **backend**
  - 0019 위 · 아래(빈 DB · 기존 행 있는 DB, 행 수 그대로).
  - 저장 네 조합 · 떨어진 줄 여럿 · 거절 셋.
  - 조작 표 5.4의 칸마다 하나씩, Ctrl+Z가 되살리는 것, Show는 살리지 않는 것.
  - `read_line_marker` 꼴 표, `format_line_step_no`(시안 a~i · L-nested · L-rule 예 전부).
  - Excel 행 묶음(같은 문단 줄 둘 → 한 행, 두 문단 → 두 행), Change summary가 고른 줄만 견주는 것.
  - `can_name` · `can_pick` 판정, 문서 지우기 · Re-read의 Target removed.
  - `test_invariants`(새 거절 코드 문구).
- **frontend**: 고르기 모델(첫 · 둘째 누르기, 같은 문단 한 번, Shift), 칩 글, 숨기기 알림, 이름 입력 단위 시험. 스모크 assign 한 단계(줄로 보내기 → 칩 · 받은 표시 · Excel 미리보기 Step No.).
- 실사례 확인 항목은 PROGRESS에: 줄 번호가 Word 자동 번호인 WI 단계 줄의 `marker`.

## 7. 스텝 (모음 브랜치 `feat/line-target` — 백엔드만 올리면 화면이 반쪽)

| 스텝 | 브랜치 | 한 문장 |
|---|---|---|
| 1 | `feat/line-target-1-model` | 0019 · 저장 API · 판정 · 문단 조작(숨기기 포함)이 줄 대상을 다룬다(백엔드) |
| 2 | `feat/line-target-2-assign` | To-be 줄을 두 번 눌러 보내고, 칩 · 띠 · 받은 표시 · 숨기기 알림이 줄을 보인다 |
| 3 | `feat/line-target-3-excel` | Excel Step No. · Change summary · 바뀌지 않음이 고른 줄을 따른다 |
| 4 | `feat/line-target-4-name` | 번호 없는 문단의 번호 자리를 눌러 이름을 넣고 Excel에 나간다 |
| 5 | `feat/line-target-5-pick-objects` | 그림 · 캡션 · 표 자리 줄도 고르고 Shift+N · 줄 보내기가 된다 |

모음을 dev에 합칠 때: PATCH 버전 하나, CHANGELOG(0019 배포 메모), PROGRESS 요약 하나, 제품 명세 §2.3에 한 줄.

## 8. 빌더에게 맡김

- 함수 · 필드 이름(`RowTarget` · `_split_step` · `mappings_following` · 줄 행 읽기 함수)은 지금 코드의 말에 맞춰 바꿔도 된다. 바꾸면 계획의 구현 메모에 적는다.
- `kind == TARGET_PARAGRAPH`로 거르는 소비처(`unchanged` · `examples` · `section_rank` · `export` · `exact_match`)를 하나씩 보고 줄 대상을 그 줄의 문단으로 셀지 정한다. 원칙은 L-others다.
- 자동 번호(auto_label)가 `/lines` 줄에 어떻게 실리는지 보고 `marker`가 화면 글과 같은지 확인한다.
- 숨은 **문단**으로 보내기: 지금은 허용(`_check_target_paragraphs`)이고 이번에는 바꾸지 않는다. 줄은 보이는 줄만 받는다. 어긋남은 PROGRESS에 한 줄.
