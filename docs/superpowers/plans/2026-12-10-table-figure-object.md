# 표 · 그림 오브젝트 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 표 · 그림 줄에서 New paragraph here(Shift+N)를 누르면 이름(`Table 1` · `Figure 2`)을 받아 그 표 · 그림 + 캡션을 원래 문단 바로 뒤의 따로 선 문단(오브젝트)으로 빼고, 보통 문단처럼 보내 Excel에 `Table 1 (6.1.1)` 한 행으로 낸다. Tree의 표는 칸 격자 상자로 범위가 보인다.

**Architecture:** 오브젝트는 새 층이 아니라 `doc_paragraphs`의 문단 하나(`label_kind` `table` · `figure`, 새 칸 `name`)다. 만들기는 범위 줄의 `order_index`를 원래 문단 끝 뒤로 옮겨 "문단은 이어진 줄 구간" 불변식을 지키므로 차례대로 읽는 코드(Excel · 비교 · 추천 · Batch)는 그대로다. 바뀌는 판정은 셋 — 범위 고르기(`paragraph_edit`), 내용 줄(`paragraphs.is_content_line`에 문단 맥락), Step No.(`export_rows.format_step_no`) — 모두 서버 한 곳이고 화면은 서버 값을 그린다.

**Tech Stack:** Python 3.11 · FastAPI · SQLAlchemy async · Alembic · pytest / Next.js 16 · React 19 · TypeScript · vitest · Playwright 스모크.

**Spec:** `docs/superpowers/specs/2026-12-10-table-figure-object-design.md` (설명 페이지: 아티팩트 `b4b4ac9d-…`, 승인 2026-12-10)

## Global Constraints

- 판정은 서버 한 곳, 화면은 서버 값만 그린다(제품 명세 §3 G15). 화면에 판정 사본을 새로 두지 않고, 지금 사본 `frontend/src/lib/paragraph-model.ts` `isContentLine`은 걷는다.
- As-is · To-be 두 쪽 똑같다 — 같은 조작 · 같은 부품(`paragraph-tree.tsx` · `paragraph-menu.tsx`), 켜짐은 `menuItemsFor` 한 곳.
- Alembic 리비전 `0018`은 더하기만(기존 행을 바꾸거나 지우지 않는다). 생성물을 직접 읽고 다듬는다. CHECK를 넓히면 `tests/test_migrations.py`에 부딪혀 보는 시험. 불리언 server_default는 `sa.false()`.
- 거절은 `errors.raise_rule`만, 새 코드 · 사유는 frontend i18n `rule.<code>` · `rule.<code>.<reason>` en · ko를 같은 커밋에서(`test_invariants.py`가 본다).
- 화면 · 동작 · 라벨이 바뀌는 커밋은 `frontend/public/manual/user-manual.md`도 같은 커밋에서(굵은 영어 라벨은 en 사전 대조). 글쇠를 바꾸면 `lib/assign-keys.ts` 표와 설명서 `{#assign-keys}`.
- i18n en · ko 한 쌍, 인터랙티브 요소에 `data-testid`(`surface-role`), raw hex 금지(토큰만), 새 `useEffect` · 타이머는 공용 훅에만(`effect-baseline.json`).
- 커밋마다 `PROGRESS.md` 1~3줄, 제목 `type(scope): English — 한국어`, `git add <파일>`로 골라 담기. API가 바뀌면 `docs/architecture/api-contract.md`, 구조가 바뀌면 `docs/architecture/backend.md` · `frontend.md` · 폴더 CLAUDE.md, 화면이 바뀌면 `docs/qa/feature-map.md`.
- 앱 동작이 바뀌는 `dev` 푸시마다 `frontend/`에서 `npm version patch --no-git-tag-version` + `CHANGELOG.md` `## Unreleased (dev)` 한 줄. 배포 메모에 리비전 0018 한 줄.
- 하위 에이전트는 서버 · 브라우저를 띄우지 않는다(고친 파일 단위 시험 · ruff · lint · tsc까지), model을 늘 적는다(기계적 → sonnet, 판정 · 여러 파일 뜻 맞추기 → opus). 스모크는 메인 세션이 스텝 끝에 고친 화면만.
- 검증 명령: backend `.venv/bin/python -m pytest tests/<file> -q` · 전체 `-n auto` · `.venv/bin/ruff check app/ tests/`, frontend `npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run` · `npm run build`(경고 0).

## Review Focus

1. **한 문단에 오브젝트 둘**(Table 1 뒤에 Figure 1) — 원래 문단 뒤에서 원문 차례로 서야 하고, 앞 것을 풀어도 뒤 것은 제자리에 남아야 한다 → Task 1.3 · 1.4 시험.
2. **만든 뒤 다른 조작 → Ctrl+Z 두 번** — 줄 `order_index`가 정확히 처음대로, 문단 이어짐 불변식 유지 → Task 1.3 시험.
3. **두 언어 캡션 · 숨은 캡션 · 다른 언어 캡션만** — 범위에 두 언어가 모두 들고, 이름은 출력 언어 → 다른 언어 순으로 채워진다 → Task 1.2 시험.
4. **원래 문단이 뒤에 앞 문단으로 합쳐짐**(H 위에 붙이기) — 오브젝트는 남고 Step No.의 윗 번호 · 풀기 자리가 새 H를 따른다 → Task 1.4 · 2.2 시험.
5. **오브젝트 안 표를 Rows ↔ Paragraphs로 다시 읽기** — 새 줄이 오브젝트 안에 남고 격자가 다시 그려진다(병합 칸이면 줄 목록) → Task 1.4 · 0.1 시험.

---

## 스텝 0 — `feat/table-range-box` (dev에서, 혼자 dev에 합침)

### Task 0.1: 격자 재료를 읽기 응답에

**Files:**
- Modify: `backend/app/sop/paragraph_store.py`(`LineOut` · `TableOut` · 응답 짓기)
- Test: `backend/tests/test_paragraph_store.py`, `backend/tests/test_paragraphs_api.py`

**Interfaces:**
- Produces: `LineOut.cells: list[str] | None`(행 줄만 — Rows로 읽은 표의 행 줄의 칸 글 목록, 아니면 None), `TableOut.grid: bool`(칸 격자로 그릴 수 있나), 순수 함수 `paragraph_store.is_grid_table(table: LineTable, lines: Sequence[LineView]) -> bool`.

- [ ] **Step 1: 실패하는 시험** — `test_row_line_carries_cells`(Rows 표의 행 줄 `cells == ["Field", "Value"]`, 칸 줄 · 보통 줄은 `None`), `test_grid_table_flags`(단순 표 `grid is True`, 안쪽 표가 있는 표 · 같은 (row, col)에 칸 줄이 겹치지 않는데 병합으로 열 수가 행마다 다른 표 `grid is False`, 띠 표(heading 읽기) `False`).
- [ ] **Step 2: 실패 확인** — `.venv/bin/python -m pytest tests/test_paragraph_store.py -q -k "cells or grid"` → FAIL.
- [ ] **Step 3: 구현** — 행 줄의 칸 글은 줄의 `spans`가 가리키는 칸 블록 글(행 줄을 지은 같은 재료 — `asis_lines`의 행 줄 짓기)에서 읽는다. 화면이 ` | `를 자르지 않게 서버가 나눈다. `grid`는 `parent_index` 없는 표 · 안쪽 표 없음 · `read_as != "heading"` · 행마다 칸 수가 `n_cols`와 같음.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS, `tests/test_paragraphs_api.py -q` PASS.
- [ ] **Step 5: 커밋** — `feat(paragraphs): send table grid cells — 표 칸 격자 재료` (api-contract · PROGRESS 함께).

### Task 0.2: Tree 표 상자 · 칸 격자 · 접기

**Files:**
- Modify: `frontend/src/lib/api-paragraphs.ts`(타입 `cells` · `grid`), `frontend/src/lib/paragraph-model.ts`, `frontend/src/components/assign/paragraph-tree.tsx`, `frontend/src/styles/assign.css`, `frontend/src/lib/i18n-messages.ts`, `frontend/public/manual/user-manual.md`
- Test: `frontend/src/lib/paragraph-model.test.ts`, `frontend/src/components/assign/paragraph-tree.test.ts`

**Interfaces:**
- Consumes: Task 0.1 `cells` · `grid`.
- Produces: `planTableBoxes(lines: readonly ParagraphLine[], tables: readonly LineTable[]): TableBox[]` — `interface TableBox { tableIndex: number; lineIds: number[]; grid: boolean; rows: number; cellAt: Map<number, {row: number; col: number}> }`(한 문단 안 이어진 표 가족 줄 조각마다 하나, 바깥 표 기준).

- [ ] **Step 1: 실패하는 시험** — `planTableBoxes`: 표 줄이 이어진 조각 하나 → 상자 하나 `rows` = 서버 `n_rows`; 안쪽 표 줄은 바깥 상자에 포함; 보통 줄 사이에 끊긴 같은 표(숨은 줄 아님)는 조각마다 상자; `grid false`면 `cellAt` 비어 있음. Tree 시험: 상자 머리 `data-testid="assign-table-box-<index>"`, 머리 누르면 접혀 줄이 안 보임, 격자 칸 줄도 `assign-line-<id>`로 고를 수 있음.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/lib/paragraph-model.test.ts src/components/assign/paragraph-tree.test.ts` → FAIL.
- [ ] **Step 3: 구현** — 상자는 중립색 얇은 테두리(토큰), 머리 `Table · n rows`(i18n `assign.table.box` en "Table · {n} rows" · ko "표 · {n}행"). 칸 줄은 CSS grid로 `row_index` · `col_index` 자리에(한 칸에 줄 여럿이면 세로로 쌓음), 행 줄은 `cells`를 칸으로 그린 한 행(고름은 행 줄 하나). `grid false`는 지금 줄 목록 그대로 상자 안에. 열 폭은 칸 글 길이 비례, 줄바꿈 · 가로 굴림 없음. 접기 움직임은 `use-tree-fold-motion`(새 이펙트 없음), 접힘 상태는 Tree 상태에. 선 띠 · 호버 · 숨김 흐림 · 찾기 칠이 칸 안 줄에도 그대로 걸리는지 본다.
- [ ] **Step 4: 통과 확인** — 같은 vitest + `npm run lint && npx tsc --noEmit -p tsconfig.json` → 초록.
- [ ] **Step 5: 설명서 · 커밋** — `{#assign}` Tree 절에 표 상자 한 단락. `feat(assign): tables show as a bordered grid in the trees — 표 범위 상자 · 칸 격자`. 버전 PATCH · CHANGELOG. 메인 세션: `QUIET=1 ONLY="assign:" node scripts/pw-smoke-sop.mjs`, 극단 표(긴 표)는 화면으로 한 번 본다 → `dev`에 합치고 푸시.

---

## 모음 `feat/table-object` (새 `dev`에서) — 스텝마다 그 diff만 검토해 합치고, 모음을 `dev`에 합칠 때는 시험 · 고친 화면 스모크만

## 스텝 1 — `feat/table-object-1-model`

### Task 1.1: Alembic 0018 · 상수 · 모델

**Files:**
- Create: `backend/alembic/versions/0018_paragraph_objects.py`
- Modify: `backend/app/sop/constants.py`(`PARAGRAPH_LABEL_KINDS`에 `"table"`, `"figure"`; `STRUCTURE_EDIT_OPS`에 `"make_object"`, `"release_object"`, `"rename"`), `backend/app/sop/models.py`(`DocParagraph.name: Mapped[str] = mapped_column(String(80), default="", server_default="")`), `backend/app/sop/paragraphs.py:52-53` · `backend/app/sop/export_rows.py:89`(라벨 종류 풀어 받기 — 열 개로), `backend/app/sop/paragraph_edit.py:62`(`_PARAGRAPH_SNAPSHOT_FIELDS`에 `"name"`), `frontend/src/lib/api-paragraphs.ts:10`(`LabelKind`에 `"table" | "figure"`)
- Test: `backend/tests/test_migrations.py`

**Interfaces:**
- Produces: `paragraphs.KIND_TABLE = "table"`, `paragraphs.KIND_FIGURE = "figure"`, `paragraphs.OBJECT_KINDS = (KIND_TABLE, KIND_FIGURE)`, `paragraphs.is_object_kind(label_kind: str) -> bool`, 상수 `paragraph_edit.OP_MAKE_OBJECT` · `OP_RELEASE_OBJECT` · `OP_RENAME`, `OBJECT_NAME_MAX = 80`.

- [ ] **Step 1: 실패하는 시험** — `test_0018_accepts_object_kinds_and_ops`: head까지 올린 DB에 `label_kind="table"` 문단 · `op="make_object"` 기록을 넣으면 들어가고, `label_kind="bogus"`는 IntegrityError. `test_models_match_migrations` 그대로 초록.
- [ ] **Step 2: 실패 확인** — `.venv/bin/python -m pytest tests/test_migrations.py -q` → FAIL.
- [ ] **Step 3: 구현** — `.venv/bin/alembic revision --autogenerate --rev-id 0018 -m "paragraph objects"` 뒤 손으로: `name` 열 더하기, `doc_paragraphs` `label_kind` CHECK와 `structure_edits` `op` CHECK를 상수에서 다시 만들기(sqlite `batch_alter_table`, postgres drop/create — 0015 `tobe_edit_lang_op` · 0017 꼴을 따른다). downgrade는 열 · 값 되돌림.
- [ ] **Step 4: 통과 확인** — `tests/test_migrations.py tests/test_invariants.py -q` PASS, ruff 초록.
- [ ] **Step 5: 커밋** — `feat(paragraphs): revision 0018 adds paragraph name and object kinds — 문단 이름 · 오브젝트 종류`.

### Task 1.2: 범위 고르기 · 이름 미리 채움 (순수)

**Files:**
- Modify: `backend/app/sop/paragraph_edit.py`
- Test: `backend/tests/test_paragraph_edit.py`(사례는 `paragraph_edit_cases.py` · `paragraph_edit_helpers.py` 꼴)

**Interfaces:**
- Produces:
  - `@dataclass(frozen=True) class ObjectRange: kind: str  # "table" | "figure"; line_ids: tuple[int, ...]; host_id: int; caption_ids: tuple[int, ...]`
  - `find_object_range(lines: Sequence[LineRef], tables: Mapping[int, LineTable], paragraphs: Sequence[ParagraphRef], line_id: int, caption_of: Mapping[int, int]) -> ObjectRange | str` — 범위 또는 거절 사유 글. `caption_of`는 캡션 줄 id → 가리키는 그림 · 표 자리 줄 id(호출자가 블록 flags에서 읽어 넘김, 못 읽으면 빈 사전 → 앞 · 뒤 짐작).
  - 사유: `"not_object_start"` · `"spans_paragraphs"` · `"whole_paragraph"` · `"includes_opening"` · `"frame_table"` · `"already_object"`.
  - `suggest_object_name(captions: Sequence[LineRef], output_lang: str) -> str`.

- [ ] **Step 1: 실패하는 시험** (표 시험 하나, 사례마다 한 줄):
  - 표 자리 줄에서: 표 가족 줄 전부 + 앞 캡션(ko) + 앞 캡션(en) → `kind "table"`, 범위에 셋 다.
  - 안쪽 표 자리 줄에서 → 바깥 표 가족 전부.
  - 표 칸 줄 · 행 줄에서 → `"not_object_start"`. 표 안 그림 줄에서 → `"not_object_start"`.
  - 표 밖 그림 줄 + 뒤 캡션 → `kind "figure"`. 캡션 사이 숨은 줄은 범위에 들고 셈에서 건너뜀. 캡션이 아닌 보이는 줄에서 멈춤.
  - 캡션 줄에서(`caption_of` 있음 / 없음 → 바로 앞 그림) → 그 그림 범위.
  - 행이 단계 문단을 여는 표 → `"spans_paragraphs"`; 문단이 표뿐 → `"whole_paragraph"`; 범위가 문단 첫 줄 품음 → `"includes_opening"`; `is_frame` → `"frame_table"`; 오브젝트 문단 안 → `"already_object"`.
  - `suggest_object_name`: `"Table 1. Login fields"` → `"Table 1"`; `"Fig. 3 Rotor"` → `"Figure 3"`; ko 묶음 `"표 2 시약"` → `"표 2"`; 출력 언어 캡션 없고 다른 언어만 → 그 언어 규칙; 번호 없음 → `""`.
- [ ] **Step 2: 실패 확인** — `.venv/bin/python -m pytest tests/test_paragraph_edit.py -q -k "object_range or object_name"` → FAIL.
- [ ] **Step 3: 구현** — 이름 정규식 `^(Table|Figure|Fig\.?|표|그림)\s*(\d+)` (대소문자 무시), `Fig.` → `Figure`. 바깥 표로 올라가기는 `LineTable.parent_index`, 가족은 `_list_table_family`.
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS.
- [ ] **Step 5: 커밋** — `feat(paragraphs): pick a table or figure object range on the server — 오브젝트 범위 고르기`.

### Task 1.3: `make_object` 조작 · 되돌리기

**Files:**
- Modify: `backend/app/sop/paragraph_edit.py`(`EditPayload`에 `name: str | None`(1~80, `NO_NUL`), `_apply_make_object`, `_APPLY`, `_relabel` 오브젝트 건너뜀), `frontend/src/lib/i18n-messages.ts`(새 rule 문구)
- Test: `backend/tests/test_paragraph_edit.py`, `backend/tests/test_paragraph_edit_undo.py`

**Interfaces:**
- Consumes: Task 1.2 `find_object_range` · `suggest_object_name`.
- Produces: 요청 `{op: "make_object", document_id, line_ids: [시작 줄 id], payload: {name}}` → `EditResult`(지금 꼴, `applied True`, 지워지는 매핑 0). 거절 `raise_rule(422, "object_not_allowed", reason=<사유>)`, 빈 이름 422 검증.

- [ ] **Step 1: 실패하는 시험**
  - `test_make_object_moves_lines_after_host`: 문단 H `[s1, cap, tbl, cellA, cellB, s2]` → H `[s1, s2]`, 새 문단 O `[cap, tbl, cellA, cellB]`가 H 바로 다음 문단 차례, `O.level == H.level + 1`, `O.label == ""`, `O.label_kind == "table"`, `O.name == "Table 1"`, 모든 문단 이어짐(`test_invariants`의 검사 함수를 다시 부름).
  - `test_make_object_keeps_host_label`: 조작 뒤 H의 label · label_kind · level 그대로, O는 `_relabel`이 덮지 않음.
  - `test_second_object_in_original_order`: 같은 H에서 Figure(원문 뒤) 먼저, Table(원문 앞) 나중에 만들면 차례 H, Table, Figure.
  - `test_make_object_no_title_takeover`: 제목 바로 아래 그림이어도 H 제목이 숨지 않음.
  - `test_make_object_undo`(undo 시험 파일): 만들기 → 다른 줄 숨기기 → 되돌리기 둘 → 줄 `order_index` · `paragraph_id`가 처음과 같음.
  - 줄 매핑이 있는 표 줄은 오브젝트로 가도 매핑 행 그대로(`mappings_removed == 0`).
- [ ] **Step 2: 실패 확인** — `.venv/bin/python -m pytest tests/test_paragraph_edit.py tests/test_paragraph_edit_undo.py -q -k make_object` → FAIL.
- [ ] **Step 3: 구현** — 범위 줄을 H 끝 뒤(그 자리에 이어진 오브젝트들 사이에선 원문 자리 `_read_sort_key` 차례)로 옮기고 사이 줄의 `order_index`를 당긴다(`touch_line`으로 스냅숏). `caption_of`는 `state.load_blocks`로 캡션 줄 첫 블록 flags(`segment.CAPTION_OF_FLAG`)에서 읽는다. 기록 op `make_object`, 예시 새로 고침은 지금 조작과 같은 길.
- [ ] **Step 4: 통과 확인** — 같은 명령 + `tests/test_invariants.py -q` → PASS.
- [ ] **Step 5: 커밋** — `feat(paragraphs): make a table or figure its own paragraph after the host — 오브젝트 만들기`(i18n `rule.object_not_allowed.*` en · ko 함께).

### Task 1.4: 풀기 · 이름 고치기 · 이웃 거절 · 메뉴 판정 · 미리보기 API

**Files:**
- Modify: `backend/app/sop/paragraph_edit.py`(`_apply_release_object`, `_apply_rename`, `EditLayout.read_refusal`에 사유 `object_paragraph`, `fill_menu_verdicts`), `backend/app/sop/paragraph_store.py`(`LineOut.can_make_object` · `object_kind` · `object_refusal`, `ParagraphOut.name` · `can_release` · `can_rename`, 오브젝트 `title` = 캡션 → 이름), `backend/app/routers/paragraphs.py`(`GET /{bundle_id}/paragraphs/object-preview`), `frontend/src/lib/i18n-messages.ts`, `docs/architecture/api-contract.md`
- Test: `backend/tests/test_paragraph_edit.py`, `backend/tests/test_paragraphs_api.py`

**Interfaces:**
- Produces:
  - `GET /bundles/{id}/paragraphs/object-preview?line_id=` → `ObjectPreviewOut {kind: "table" | "figure"; name: str; n_lines: int; n_captions: int; host_label: str; n_uninherited: int}` 또는 422 `object_not_allowed`(사유). `n_uninherited` = H가 보낸 곳을 `resolve_targets`로 물려받던 범위 내용 줄 가운데 오브젝트가 되면 잃는 줄 수(문서째 보낸 곳은 잃지 않음).
  - 요청 `release_object`(`line_ids` = 오브젝트의 줄 하나 이상), `rename`(`payload.name`).
  - `LineOut.object_kind: "table" | "figure" | None`, `can_make_object: bool`, `object_refusal: str | None`; `ParagraphOut.name: str`, `can_release: bool`, `can_rename: bool`.
- [ ] **Step 1: 실패하는 시험**
  - `test_release_object_returns_lines_to_original_place`: 만들기 → 풀기 → H 줄 차례가 만들기 전과 같음, O 문단 없음.
  - `test_release_after_host_merged`: 만들기 → H를 앞 문단에 위에 붙이기 → 풀기 → 줄이 합쳐진 문단의 원문 자리로.
  - `test_release_removes_object_mappings_with_confirm`: O로 보낸 매핑이 있으면 `applied False` · `mappings_removed 1`, `confirm` 뒤 지워짐.
  - `test_rename`: 이름 바뀜, 같은 이름이면 바뀐 것 없음, 오브젝트 아닌 문단 `rename` → 거절(다음 세션이 넓힌다 — 지금은 오브젝트만).
  - `test_object_refuses_inside_ops`: 오브젝트 안 `new_paragraph` · `attach_up` · `send_down` · `split_line` · `join_next` → 거절 사유 `object_paragraph`; O 바로 뒤 문단의 `attach_up`, H 끝 줄의 `send_down`, H 끝 줄 `join_next` → 같은 거절. 숨기기 · `read_table`은 됨, `read_table` 뒤 새 줄이 O 안.
  - `test_menu_verdicts_match_refusals`: 응답의 `can_make_object` · `object_refusal` · `can_*`가 쓰기 거절과 같다(지금 "메뉴 판정 = 쓰기 거절" 시험 꼴).
  - API: `object-preview` 값(이름 · 수 · `n_uninherited`, 문서째 매핑이면 0), 남의 묶음 404.
- [ ] **Step 2: 실패 확인** — `.venv/bin/python -m pytest tests/test_paragraph_edit.py tests/test_paragraphs_api.py -q -k "release or rename or object"` → FAIL.
- [ ] **Step 3: 구현** — H 찾기는 저장하지 않고 원문 자리로: 오브젝트 아닌 줄 가운데 원문 자리가 O 첫 줄 바로 앞인 줄의 문단(없으면 문서 첫 문단). 풀 때 그 문단 줄 사이 원문 자리 차례로 끼움. 메뉴 판정과 쓰기 거절은 `EditLayout.read_refusal` 하나를 부른다.
- [ ] **Step 4: 통과 확인** — 같은 명령, 그리고 backend 전체 `.venv/bin/python -m pytest tests/ -q -n auto` · ruff 초록.
- [ ] **Step 5: 커밋** — `feat(paragraphs): release, rename and guard object paragraphs — 오브젝트 풀기 · 이름 · 이웃 거절`. 스텝 1 diff 검토 → 모음에 합침.

## 스텝 2 — `feat/table-object-2-rules`

### Task 2.1: 내용 줄 판정에 문단 맥락 · 화면 사본 걷기 재료

**Files:**
- Modify: `backend/app/sop/paragraphs.py`(`is_content_line(line, *, object_paragraph: bool) -> bool` — 키워드 필수, `OBJECT_CONTENT_KINDS = CONTENT_KINDS + ("caption", "figure", "table")`), 부르는 곳 전부(`unchanged.py:226,258` · `exact_match.py:212` · `export_rows.py:281` · `section_rank.py:69` · `examples.py:113,133` · `recommend.py:306,427` · `mappings.py:379` · `mapping_rules`의 상태 판정 · `paragraph_store`), SQL 앞 거름 `mappings.py:376` · `paragraph_store.py:495`(`OBJECT_CONTENT_KINDS`로 넓히고 판정은 함수가), `LineOut.is_content: bool`
- Test: `backend/tests/test_paragraphs.py`, `backend/tests/test_mapping_rules.py`, `backend/tests/test_invariants.py`

**Interfaces:**
- Produces: `is_content_line(line, *, object_paragraph: bool)` — 오브젝트 문단이면 숨지 않은 `caption` 줄(글 있음)과 `figure` · `table` 자리 줄(글 없어도)도 참. `LineOut.is_content`(그 줄 문단 맥락으로 서버가 셈).
- [ ] **Step 1: 실패하는 시험** — `test_content_line_in_object`(보통 문단의 캡션 · 그림 줄 거짓, 오브젝트의 캡션 · 그림 · 표 자리 줄 참, 숨은 줄 거짓), `test_figure_object_without_caption_is_unassigned`(캡션 없는 그림 오브젝트 문단 상태 `unassigned`, 진행 수에 듦), `test_is_content_line_keyword_required`(소스 검사 — `is_content_line(` 부름마다 `object_paragraph=`가 있음, `test_invariants`에).
- [ ] **Step 2: 실패 확인** — `.venv/bin/python -m pytest tests/test_paragraphs.py tests/test_mapping_rules.py tests/test_invariants.py -q -k "content or object"` → FAIL.
- [ ] **Step 3: 구현** — 부르는 곳마다 그 줄 문단의 `label_kind`로 `object_paragraph=is_object_kind(...)`. 줄만 가진 곳은 문단 id → 종류 사전을 함께 읽는다.
- [ ] **Step 4: 통과 확인** — backend 전체 `-n auto` 초록(행동이 바뀌는 곳은 오브젝트뿐이라 기존 시험 그대로).
- [ ] **Step 5: 커밋** — `feat(paragraphs): object paragraphs count captions and placeholders as content — 오브젝트 내용 줄`.

### Task 2.2: Excel — Step No. · Simple Description

**Files:**
- Modify: `backend/app/sop/export_rows.py`(`StepParagraph` · `SnapParagraph`에 `name`, `format_step_no`, `build_simple_description` 부르는 곳, As-is Step No. `:476`), `backend/app/sop/export.py`(스냅숏에 `name`)
- Test: `backend/tests/test_export_step_no.py`, `backend/tests/test_export_rows.py`

**Interfaces:**
- Produces: `format_step_no` — 오브젝트면 `f"{name} ({format_step_no(holder)})"`(holder = `_HOLDER_KINDS`이고 level이 더 낮은 가장 가까운 위 문단, 없으면 `name`). 번호 없는 문단의 위 찾기는 오브젝트를 건너뜀. As-is Step No. 칸도 오브젝트면 같은 함수.
- [ ] **Step 1: 실패하는 시험** — Step No. 표: H `6.1.1` 아래 `Table 1` → `"Table 1 (6.1.1)"`; To-be `Chapter 2, 2.1` 아래 `Figure 3` → `"Figure 3 (Chapter 2, 2.1)"`; H가 글자 문단 `B`(Chapter 2, 2.1 아래) → `"Table 1 (Chapter 2, 2.1)"`; 위 번호 없음 → `"Table 1"`; 오브젝트 뒤 번호 없는 문단 → 오브젝트가 아닌 `"6.1.1"`. 행 시험: 오브젝트 행이 H 행 바로 뒤, Simple Description = 출력 언어 캡션(없으면 다른 언어 → 이름), As-is Step No. 칸 `"Table 1 (6.1.1)"`, 숨은 오브젝트는 행 없음, H에만 보낸 매핑이면 오브젝트 행 To-be 칸 빔(미배정).
- [ ] **Step 2: 실패 확인** — `.venv/bin/python -m pytest tests/test_export_step_no.py tests/test_export_rows.py -q` → FAIL.
- [ ] **Step 3: 구현** — 위 Interfaces 그대로. 골든이 있으면 `UPDATE_GOLDEN=1`로 다시 뽑고 바뀐 줄이 오브젝트뿐인지 diff로 본다.
- [ ] **Step 4: 통과 확인** — 같은 명령 + `tests/test_export_api.py -q` PASS.
- [ ] **Step 5: 커밋** — `feat(export): object rows read Table 1 (6.1.1) with the caption — 오브젝트 Excel 행`.

### Task 2.3: 비교 · 추천 · Batch · 번호 튐

**Files:**
- Modify: `backend/app/sop/unchanged.py`, `backend/app/sop/exact_match.py`, `backend/app/sop/section_rank.py`, `backend/app/sop/paragraphs.py`(`find_label_breaks`가 오브젝트 건너뜀)
- Test: `backend/tests/test_unchanged_rules.py` · `test_unchanged_api.py`, `backend/tests/test_change_summary.py`, `backend/tests/test_exact_match.py`, `backend/tests/test_section_rank.py`, `backend/tests/test_paragraphs.py`

- [ ] **Step 1: 실패하는 시험** — 그림 오브젝트 → 같은 캡션의 To-be 그림 오브젝트: 바뀌지 않음 `same`, Change summary 빈칸; 캡션 한 낱말 다름 → `changed` · 조각이 캡션 차이; 표 오브젝트 ↔ 같은 칸 글 표 오브젝트 → `same`; Batch 후보에 오브젝트 ↔ 오브젝트 쌍이 뜸(대표 줄 빼기 없음); 추천 점수 글에 캡션 + 칸 글; 번호 튐 계산이 오브젝트를 건너뜀(오브젝트 사이 `6.1.1` → `6.1.2`는 튐 아님).
- [ ] **Step 2: 실패 확인** → FAIL.
- [ ] **Step 3: 구현** — 대부분 Task 2.1로 이미 따라온다. 남는 곳만: 오브젝트는 `HEAD_TITLE_KINDS`가 아니라 대표 줄 빼기 없음(확인), `find_label_breaks` 건너뜀.
- [ ] **Step 4: 통과 확인** — backend 전체 `-n auto` · ruff 초록.
- [ ] **Step 5: 커밋** — `feat(paragraphs): compare, rank and batch object paragraphs by caption and cells — 오브젝트 비교 · 추천 · Batch`. 스텝 2 diff 검토 → 모음에 합침.

## 스텝 3 — `feat/table-object-3-screen`

### Task 3.1: 모델 — 메뉴 · 내용 줄 · 나무

**Files:**
- Modify: `frontend/src/lib/api-paragraphs.ts`(`ParagraphLine.is_content` · `object_kind` · `can_make_object` · `object_refusal`, `Paragraph.name` · `can_release` · `can_rename`, `PARAGRAPH_EDIT_OPS`에 `make_object` · `release_object` · `rename`, `getObjectPreview(bundleId, lineId)`), `frontend/src/lib/paragraph-model.ts`(`isContentLine` 걷고 `line.is_content` 읽기 — 부르는 곳 `pick-panel` · `target-list` · 바닥 시트 · 흐린 줄 모두; `menuItemsFor`; 부모 쌓기 `:75`가 오브젝트를 부모로 쌓지 않음)
- Test: `frontend/src/lib/paragraph-model.test.ts`, `frontend/src/source-rules.test.ts`

**Interfaces:**
- Produces: `menuItemsFor(subject)` — 고른 줄 `object_kind != null`이면 `new_paragraph` 자리에 `{ id: "make_object", labelKey: "assign.para.newHere", enabled: can_make_object, disabledReasonKey: object_refusal }`(`ParagraphMenuItem`에 `disabledReasonKey?: string` 칸을 더한다 — 툴팁 `rule.object_not_allowed.<사유>`)(같은 라벨 · 같은 Shift+N); 오브젝트 문단 행이면 `rename` · `release_object` · 숨기기. `pickKeyEdit`가 Shift+N에서 `make_object`를 고른다.
- [ ] **Step 1: 실패하는 시험** — 표 자리 줄 → 메뉴 `make_object` 켜짐 · `new_paragraph` 없음; 표 칸 줄 → 지금처럼 `new_paragraph`; 거절 사유 있는 표 → `make_object` 꺼짐 + 사유 키; 오브젝트 행 → Rename · Back into the paragraph; 오브젝트 아래 문단이 오브젝트의 자식으로 쌓이지 않음; `source-rules` "one path" — `isContentLine`이 없고 `is_content`를 읽음.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/lib/paragraph-model.test.ts src/source-rules.test.ts` → FAIL.
- [ ] **Step 3: 구현** — 위 Interfaces.
- [ ] **Step 4: 통과 확인** — vitest 전체 · lint · tsc 초록.
- [ ] **Step 5: 커밋** — `feat(assign): menu and tree read object verdicts from the server — 오브젝트 메뉴 · 나무 모델`.

### Task 3.2: 이름 창 · 오브젝트 행 · Rename

**Files:**
- Create: `frontend/src/components/assign/object-name-dialog.tsx`
- Modify: `frontend/src/components/assign/paragraph-tree.tsx`, `frontend/src/components/assign/paragraph-menu.tsx`, `frontend/src/components/assign/assign-board.tsx`(쓰기 줄 `paragraph_edit`에 `make_object` · `release_object` · `rename`, Ctrl+Z 길 그대로), `frontend/src/lib/i18n-messages.ts`
- Test: `frontend/src/components/assign/paragraph-tree.test.ts`, 새 `object-name-dialog.test.tsx`

**Interfaces:**
- Consumes: Task 1.4 `object-preview` · Task 3.1 타입.
- Produces: `<ObjectNameDialog preview={ObjectPreview} mode="create" | "rename" onSubmit={(name: string) => void} onClose />` — `Modal size="sm"`, 입력 `data-testid="assign-object-name"`, 만들기 `assign-object-create`(Enter), 범위 줄 "This table and {n} caption line(s)", 물려받기 줄 "No longer follows {label}'s targets"(`n_uninherited > 0`일 때만), 빈 이름이면 Create 꺼짐.
- [ ] **Step 1: 실패하는 시험** — 창: 미리 채운 이름 · 빈 이름 Create 꺼짐 · Enter 보냄 · Esc 닫음 · 물려받기 줄 0이면 없음. Tree: 오브젝트 행에 `Table2` · `Image` 아이콘, 글 `이름 · 캡션`, 한 단 들여씀, `data-testid="assign-paragraph-<id>"` 그대로.
- [ ] **Step 2: 실패 확인** → FAIL.
- [ ] **Step 3: 구현** — Shift+N · 메뉴가 `make_object`면 `getObjectPreview` → 창 → `paragraph_edit` 명령. Rename은 같은 창 `mode="rename"`. 풀기는 지금 확인 창 `assign-para-confirm` 길(`applied false`). i18n: `assign.object.title.table` "Table object" / "표 오브젝트", `assign.object.title.figure` "Figure object" / "그림 오브젝트", `assign.object.range`, `assign.object.uninherited`, `assign.para.rename` "Rename…" / "이름 바꾸기…", `assign.para.release` "Back into the paragraph" / "문단으로 되돌리기", `assign.object.create` "Create" / "만들기".
- [ ] **Step 4: 통과 확인** — vitest · lint · tsc · `npm run build`(경고 0).
- [ ] **Step 5: 커밋** — `feat(assign): name dialog turns a table or figure into an object — 오브젝트 이름 창 · 행`.

### Task 3.3: 설명서 · 문서 · 시드 · 스모크

**Files:**
- Modify: `frontend/public/manual/user-manual.md`(`#assign` 문단 조작 절 한 단락 — **New paragraph here** · **Rename…** · **Back into the paragraph**, `#export`에 `Table 1 (6.1.1)` 한 줄), `backend/scripts/synthetic_asis.py` · `backend/scripts/synthetic_tobe.py`(캡션 붙은 표 하나씩 — 없으면), `frontend/scripts/smoke/assign.mjs`(단계 `assign: table object`), `docs/architecture/api-contract.md` · `backend.md` · `frontend.md` · `backend/CLAUDE.md`("한 곳에만 두는 판정"에 범위 고르기 · 내용 줄 문단 맥락 한 줄) · `docs/qa/feature-map.md` · 제품 명세 `docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md` §2.3 한 줄 · `CHANGELOG.md` · `PROGRESS.md`
- Test: `frontend/src/lib/manual-content.test.ts`, `backend/tests/test_seed_v2_demo.py`

- [ ] **Step 1:** 시드 시험이 새 캡션 표를 기대하게 고치고 FAIL 확인 → 시드 고침 → PASS.
- [ ] **Step 2:** 설명서 · 문서 고침 → `npx vitest run src/lib/manual-content.test.ts` PASS.
- [ ] **Step 3:** 스모크 단계 — As-is · To-be 각각 표 자리 줄에서 Shift+N → 이름 확인 → Create → 오브젝트 행 보임 → Export 미리보기 `Table n (…)` 행 → Ctrl+Z로 원래대로(시드를 되돌림). 메인 세션: `scripts/dev-worktree.sh reset` → `QUIET=1 ONLY="assign:,export:" node scripts/pw-smoke-sop.mjs` 초록.
- [ ] **Step 4:** 실사례 확인은 사용자 몫(:4444) — SOP-QC-00176 6.1.1(Figure 1 · Table 1), SOP-QC-00092 7.8 Table 5, SOP-QC-00077 9.1.2 Figure 3을 PROGRESS에 확인 거리로 적는다.
- [ ] **Step 5:** 버전 PATCH · CHANGELOG(배포 메모 "리비전 0018 — 열 · CHECK 더하기만") 커밋 `docs(assign): manual, contract and smoke for table objects — 오브젝트 설명서 · 스모크`. 스텝 3 diff 검토 → 모음에 합침 → 모음을 `dev`에(시험 · 고친 화면 스모크만) → 푸시 → 작업 브랜치 지움.

## 구현 메모 — 계획과 어긋난 곳(코드에 맞춤, 2026-12-10)

- 0.1: `LineOut.cells`는 `[{col, text}]`(두 언어 행 줄은 한 언어 칸만 있어 열 자리가 필요), `is_grid_table`은 줄이 아니라 블록의 병합 칸을 읽고 WI 틀 표를 뺀다.
- 0.2: WI 틀 표는 상자 없음, 접기는 공용 `Collapse`, 상자는 `gridRows` · `colWeights` · `loose`, testid `assign-table-box-<문단>-<표>`.
- 1.x: 시험은 새 파일 `tests/test_paragraph_objects.py`. `find_object_range`에 `caption_of` 인자 없음(캡션은 이웃 + 낱말로 짐작 — 메뉴와 쓰기가 같은 답). 줄 판정은 평평한 세 칸 대신 `LineOut.object {kind, can_make, refusal}` 하나(최악 응답 5MiB 예산). `ParagraphOut.name`은 1.3에서.
- 2.2: 오브젝트의 괄호 번호는 level이 아니라 바로 앞 번호 문단에서(저장된 level은 원래 문단이 합쳐지면 낡는다 — 스텝 2 검토).
- 2.3: 2.1 · 2.2로 이미 따라와 시험만 더했다.
- 3.1: `is_content`는 필수 칸, 화면 `isContentLine`은 `source-rules` "content line verdict"가 막는다.
- 3.2: 이름 창은 배정 화면 한 곳(나무는 `onOpenObject`로 부른다), 컴포넌트 시험(`.test.tsx`) 대신 `planObjectDialog` 모델 시험 + 스모크. 행 testid는 그대로 `assign-para-<id>`.
- 3.3: 그림 · 캡션 · 표 자리 줄은 내용 줄이 아니라 고르지 못해 Shift+N이 닿지 않는다 — 메뉴로만(줄 ⋯, 표는 숨은 자리 줄 대신 표 상자 머리 ⋯). 시드는 그대로(As-is 캡션 그림 · To-be 보통 표가 이미 있다).

