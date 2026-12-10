# 줄 단위 매핑 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** To-be 줄을 매핑 대상으로 저장하고, 문단 조작 · Excel · 화면 · 새 문단 이름 · 오브젝트 시작 줄 고르기가 그것을 따른다.

**Architecture:** `mappings`에 `target_kind='line'`과 `target_line_id`(FK `doc_lines`)를 더한다(0019). 줄의 문단은 읽을 때 찾으니, 줄이 옮겨 가도 행은 그대로 줄을 따라간다. 판정(줄 머리 표지 · Step No. · 고를 수 있는 줄 · 이름 넣기)은 서버 한 곳에 두고, 화면은 받은 값을 그린다.

**Tech Stack:** FastAPI · SQLAlchemy async · Alembic · pytest / Next.js 16 · React 19 · vitest · Playwright 스모크

**Spec:** `docs/superpowers/specs/2026-12-10-line-target-mapping-design.md`

## Global Constraints

- 모음 브랜치 `feat/line-target`. 스텝 브랜치는 `feat/line-target-<n>-<이름>`(설계 §7). 스텝 끝마다 그 diff를 검토해 모음에 합친다.
- Alembic `0019`은 더하기만이다. 기존 행을 지우거나 바꾸지 않는다.
- 판정은 서버 한 곳에 둔다(G15). 화면에 사본을 두지 않는다(`source-rules` "paragraph edit verdicts").
- 두 쪽(As-is · To-be) 같은 동작, 같은 부품(`paragraph-tree.tsx` · `paragraph-menu.tsx`).
- 새 거절 코드는 `rule.<code>` en · ko를 같은 커밋에. 화면 · 동작이 바뀌면 `frontend/public/manual/user-manual.md`도 같은 커밋에.
- PROGRESS.md는 커밋마다 같은 커밋에. 커밋 제목은 영/한 병기. `git add <파일>`만.
- 정한 글: 숨기기 알림 `Hidden · {n} mappings removed` + `Undo`. 이름 툴팁 `Name this paragraph` / `Name you entered — click to edit`. 확인 창 덧줄 `{n} mappings to its lines follow them`.
- 스모크 기대값을 낮추지 않는다.

## Review Focus

1. 같은 As-is 대상이 문단 2.1과 2.1 안의 줄을 함께 받는다. 유일 제약에 걸리지 않고, Excel은 두 행으로 나간다. → Task 1.3, 3.2
2. 줄로 보낸 To-be 문서를 Re-read · 지운다. 줄 대상 행이 함께 지워지고, As-is에 `Target removed`가 뜬다(500이 아니다). → Task 1.3
3. 줄 대상 저장 뒤 Join이 그 줄을 지우고, 사람이 매핑 Undo를 누른다. 잃은 참조로 409가 나고 500이 아니다. → Task 1.3
4. 문서째(As-is 문서 → To-be) 보낸 문단을 숨긴다. 지울 행이 없으면 `mappings_removed=0`이고 알림도 없다. → Task 1.4
5. 큰 묶음(`test_export_scale`)에 줄 대상 수백 개가 있어도 Excel 시간 예산이 지금 시험 그대로 통과한다(Step No.는 문단마다 캐시). → Task 3.2

---

## 스텝 1 — `feat/line-target-1-model` (백엔드)

### Task 1.1: 0019 · 모델 · 상수

**Files:**
- Create: `backend/alembic/versions/0019_line_targets.py`
- Modify: `backend/app/sop/constants.py` (`MAPPING_TARGET_KINDS = ("paragraph", "deleted", "line")`, `TARGET_PARAGRAPH, TARGET_DELETED, TARGET_LINE`), `backend/app/sop/models.py` (`Mapping.target_line_id`, CHECK `target_line`, 인덱스 둘)
- Test: `backend/tests/test_migrations.py`

**Interfaces:**
- Produces: `Mapping.target_line_id: Mapped[int | None]` (FK `doc_lines.id` ON DELETE CASCADE, index). `TARGET_LINE = "line"`.
- 인덱스
  - `uq_mappings_source_without_paragraph`의 조건을 `target_kind = 'deleted'`로 바꾼다.
  - 새 `uq_mappings_source_line` (bundle_id, source_kind, source_id, target_line_id) WHERE `target_line_id IS NOT NULL`.

- [ ] 시험 `test_0019_keeps_rows_and_allows_line_targets`: 0018에 매핑 행 3개(문단 둘 · Deleted 하나)를 넣는다 → upgrade → 행 수 3이고 값이 같다. 같은 source에 line 행 둘을 넣으면 된다. 같은 line을 두 번 넣으면 IntegrityError. Deleted 둘이면 IntegrityError. `target_kind='line'`인데 `target_line_id` NULL이면 IntegrityError. downgrade(line 행이 없을 때) 성공.
- [ ] 실패를 확인한다: `.venv/bin/python -m pytest tests/test_migrations.py -k 0019 -q` → FAIL
- [ ] 0018과 같은 batch 길로 구현한다(sqlite `recreate="always"`, `sqlite_autoincrement` 유지). downgrade는 line 행이 있으면 `RuntimeError`(지우지 않는다).
- [ ] 통과 확인 + `tests/test_invariants.py` 통과. 커밋 `feat(mappings): 0019 line targets column — 줄 대상 열`.

### Task 1.2: 줄 머리 표지 `read_line_marker` · `/lines` `marker`

**Files:**
- Modify: `backend/app/sop/paragraphs.py` (`read_line_marker`), `/lines` 줄 출력 모델(`front_key`를 만드는 곳 옆에 `marker: str`)
- Test: `backend/tests/test_paragraphs_marker.py` (새 파일), `/lines` 응답 시험 한 줄

**Interfaces:**
- Produces: `read_line_marker(text: str, auto_label: str | None = None) -> str`. `/lines` 줄 `marker: str`.

- [ ] 시험 `test_read_line_marker_forms`(parametrize). 받는 꼴의 기대값:
  - `"1) Place"` → `"1)"`, `"(1) Place"` → `"(1)"`, `"1. Place"` → `"1."`.
  - `"a) x"` → `"a)"`, `"(a) x"` → `"(a)"`, `"a. x"` → `"a."`.
  - `"가. x"` → `"가."`, `"가) x"` → `"가)"`, `"① x"` → `"①"`.
  - `"" , auto_label="2)"` → `"2)"`.
- [ ] 같은 시험의 받지 않는 꼴(모두 `""`): `"• x"` · `"- x"` · `"2.5 mL"` · `"2024.01.15 x"` · `"Place"` · `"1.1 x"`(문단 번호 꼴은 문단이 된다 — 줄 표지가 아니다).
- [ ] 실패를 확인하고 구현한다. 정규식 하나에 꼴마다 갈래를 둔다. 뒤에 빈 글자나 끝이 와야 한다.
- [ ] `/lines` 응답에 `marker`가 실리는지 시험한다(줄 `"1) Place"` → `"1)"`). 커밋.

### Task 1.3: 판정 · 저장 API · 되돌리기 · 문서 지우기

**Files:**
- Modify: `backend/app/sop/mapping_rules.py` (`Target.line_id`), `backend/app/sop/mappings.py` (`TargetIn` · 검사 · `_Writer` · 출력 · 스냅숏 · 문서 지우기), `backend/app/sop/export_rows.py` (`_get_target_set` 열쇠만)
- Modify: frontend `src/lib/i18n-messages.ts` (`rule.target_line_not_in_bundle` · `rule.target_line_hidden` · `rule.target_line_not_pickable` en · ko)
- Test: `backend/tests/test_mapping_rules.py`, `backend/tests/test_mappings_api.py`

**Interfaces:**
- Consumes: Task 1.1 `TARGET_LINE`, `Mapping.target_line_id`.
- Produces:
  - `Target(kind, paragraph_id, via, mapping_id, line_id: int | None = None)`. 줄 대상의 `paragraph_id`는 그 줄의 지금 문단이다. 행을 읽는 쪽이 `line_paragraph: Mapping[int, int]`로 채운다 — `resolve_targets(line, rows_by_source, line_paragraph=None)`.
  - 대상 열쇠는 `(kind, paragraph_id, line_id)`.
  - API: `TargetIn{kind:"line", id:<To-be line id>}`. `TargetOut` · `MappingRowOut`에 `line_id: int | None`.

- [ ] 시험 `test_resolve_line_target_carries_line_and_paragraph`: 줄 행 하나 → `Target(kind="line", paragraph_id=<그 줄 문단>, line_id=<줄>)`.
- [ ] 시험 `test_paragraph_state_splits_on_line_targets`: 같은 문단 대상이라도 줄 대상이 다르면 split이다.
- [ ] API 시험
  - `test_save_line_targets_four_combos`: As-is 문단→To-be 줄, 줄→줄, 문단→문단+줄(Review Focus 1), 떨어진 줄 셋.
  - `test_save_line_target_refusals`: 다른 묶음 줄 → 422 `target_line_not_in_bundle`, 숨은 줄 → `target_line_hidden`, 그림 줄 → `target_line_not_pickable`(스텝 5 전까지), Deleted+줄 → `delete_with_target`.
- [ ] 같은 파일에 셋을 더 쓴다.
  - `test_reread_removes_line_targets_with_reason`(Review Focus 2).
  - `test_undo_save_after_line_lost_is_conflict`(Review Focus 3 — 409).
  - `test_mappings_out_line_fields`(`line_id` · `paragraph_id`).
- [ ] 실패를 확인한다 → 구현한다. `_dedupe_targets`는 `(kind, paragraph_id or line_id)`를 쓴다. 스냅숏 dict에 `target_line_id`를 넣고 `is_same_mapping` · `_pick_compared`가 견준다. `_has_lost_references`는 줄도 본다. `delete_document_mappings` · `_build_document_filter`는 그 문서 줄의 대상 행도 지운다.
- [ ] `kind == TARGET_PARAGRAPH`로 거르는 소비처(`unchanged` · `examples` · `section_rank` · `export` · `exact_match`)가 줄 행에서 터지지 않는지만 본다(지금은 건너뛴다 — 셈은 Task 3.3). 전체 pytest `-n auto`가 초록이어야 한다. 커밋.

### Task 1.4: 문단 조작 — 따라감 · 나누기 · 사라짐 · 숨기기

**Files:**
- Modify: `backend/app/sop/paragraph_edit.py`
- Test: `backend/tests/test_paragraph_edit.py`, `backend/tests/test_paragraph_edit_undo.py`

**Interfaces:**
- Consumes: Task 1.3 `TARGET_LINE` 행.
- Produces:
  - `_load_line_rows`가 출처 행과 대상 행을 함께 읽는다. 이름은 `_load_line_rows(state, ids, *, targets=True)` 또는 새 함수 — 구현 메모에 적는다.
  - `EditResult.mappings_following: int`(문단이 없어질 때 그 문단 줄로 보낸 대상 행 가운데 남는 수, 줄이 없어지지 않으면 0).

- [ ] 시험들(To-be 문서, As-is 7.1 → 줄 `1)`로 보낸 상태에서 시작).
  - `test_new_paragraph_keeps_line_target`.
  - `test_attach_up_keeps_line_target_drops_paragraph_target`: `mappings_removed==1`, `mappings_following==1`.
  - `test_split_copies_line_target_to_pieces`: 행 둘, 확인 없이 applied.
  - `test_join_removes_back_line_target`: applied=false, removed 1.
  - `test_read_table_removes_cell_targets`.
- [ ] 숨기기 시험(두 쪽).
  - `test_hide_line_removes_line_targets_and_sources`.
  - `test_hide_one_line_keeps_paragraph_target`.
  - `test_hide_all_lines_removes_paragraph_rows`: 출처 · 대상 둘 다.
  - `test_hide_document_level_only_removes_nothing`(Review Focus 4).
  - `test_show_does_not_restore`.
- [ ] 되돌리기 시험: `test_undo_hide_restores_mappings`, `test_undo_split_drops_copied_targets`.
- [ ] 실패를 확인한다 → 구현한다.
  - `_apply_visibility`는 숨길 때 숨긴 줄의 행(출처 · 대상)과, 보이는 줄이 0개가 된 문단의 행(`_drop_paragraph`의 select와 같은 조건)을 `state.remove_mappings`에 넣는다.
  - `_apply_split`은 대상 행도 뒤 조각마다 베낀다(`target_line_id=back.id`).
  - `remove_line` 경로(join · read_table)는 대상 행도 지운다.
- [ ] 전체 백엔드 시험 · ruff를 돌린다. 커밋.

### Task 1.5: 문서 · 스텝 검토 · 모음에 합치기

**Files:** `docs/architecture/api-contract.md`(TargetIn line, TargetOut line_id, `/lines` marker, EditResult mappings_following, 거절 셋), `docs/architecture/backend.md`, `backend/CLAUDE.md`(줄 대상 한 줄), `PROGRESS.md`

- [ ] 문서를 고치고 커밋한다.
- [ ] 스텝 diff 검토(opus 하위 에이전트, 서버 · 브라우저 금지)를 하고, 지적을 고친 뒤 `feat/line-target`에 합친다.

## 스텝 2 — `feat/line-target-2-assign` (화면)

### Task 2.1: 자료 · 모델 함수

**Files:**
- Modify: `frontend/src/lib/api-paragraphs.ts` (`marker`), `frontend/src/lib/api-mappings.ts`(또는 매핑 타입 파일: `line_id`), `frontend/src/lib/assign-model.ts`
- Test: `frontend/src/lib/assign-model.test.ts`

**Interfaces:**
- Produces:
  - `formatLineTargetLabel(paragraphLabel: string, line: {marker: string; text: string}) -> string`: `"2.1 · 1)"`, 표지가 없으면 `"2.1 · Check the dr…"`(앞 12자 + …).
  - `formatChipTargets(targets)`: `→ 2.1 · 1), 2)`(같은 문단 줄 여럿), `+n`(다른 문단).
  - `buildSendTargets(tobePick: {paragraphs:number[]; lines:number[]}) -> TargetIn[]`: 줄이 있으면 line 대상만, 없으면 문단.
  - To-be 고르기는 As-is와 같은 `readLineClick` · `armLineParagraph`를 쓴다.

- [ ] 시험: 위 세 함수의 시안 칩 넷(`→ 2.1 · 1)` · `→ 2.1 · 1), 2)` · `→ 2.1 · Check the dr…` · `→ 2.1 · 1) +1`), To-be 첫 누르기는 문단 · 둘째는 줄.
- [ ] 실패를 확인한다 → 구현한다 → 통과. 커밋.

### Task 2.2: 보드 · 나무 · 칩 · 띠 · 카드 · 숨기기 알림

**Files:**
- Modify: `frontend/src/components/assign/assign-board.tsx` (To-be `armed` · pick lines · Enter/Ctrl+Enter 줄 대상), `paragraph-tree.tsx` (To-be 줄 행 `← 7.1` 표시 · 받은 수), `status-chip.tsx`, `link-gutter.tsx`(줄 행까지, 접혔으면 문단 행 점선), `target-list.tsx` 또는 Send 카드(경로 끝 ` · 1)` + 줄 글), 확인 창(`mappings_following` 줄), 숨기기 알림(`Hidden · {n} mappings removed` + Undo), `i18n-messages.ts`, `frontend/public/manual/user-manual.md`, `frontend/scripts/smoke/assign.mjs`
- Test: 고친 lib의 단위 시험, `source-rules.test.ts` 통과, 스모크 assign 한 단계

- [ ] 단위 시험(숨기기 보내기는 `confirm: true`, 응답 removed>0이면 알림 상태)을 쓰고 실패를 확인한다.
- [ ] 구현한다. 숨기기 · Shift+H는 확인 창 없이 `confirm=true`로 보낸다.
- [ ] 스모크 단계를 더한다: `assign: a To-be line takes a mapping (double-click), chip shows the line, hiding it removes the mapping with an Undo toast`.
- [ ] lint · tsc · vitest를 돌리고, 떠 있는 :3797/:8797로 `ONLY="assign:"` 스모크를 돌린다. 커밋 → 스텝 검토 → 합치기.

## 스텝 3 — `feat/line-target-3-excel`

### Task 3.1: `format_line_step_no`

**Files:** Modify `backend/app/sop/export_rows.py` (`_split_step`, `format_line_step_no`). Test `backend/tests/test_export_step_no.py`

**Interfaces:**
- Produces: `format_line_step_no(markers: Sequence[str], paragraph: StepParagraph, preceding: Sequence[StepParagraph]) -> str`. `format_step_no`의 결과는 바뀌지 않는다.

- [ ] 시험 `test_line_step_no_cases`. 시안의 기대값:
  - b `["1)"]` in 단계 2.1 → `"1) (Chapter 2, 2.1)"`.
  - c `["1)","2)"]` → `"1), 2) (Chapter 2, 2.1)"`.
  - d `[]` → `"Chapter 2, 2.1"`.
  - e `["2)",""]` → `"2) (Chapter 2, 2.1)"`.
  - f 글자 A 문단의 `[""]` → `"A (Chapter 1, 1.2)"`.
  - 글자 B 안 `["1)"]` → `"1) (B, Chapter 2, 2.1)"`.
  - 이름 Sample prep(번호 없음, 위 2.1) 안 `["1)"]` → `"1) (Sample prep, Chapter 2, 2.1)"`(이름 꼴은 Task 4.1이 켠다 — 여기서는 오브젝트 `Table 1` 안 `["1)"]` → `"1) (Table 1, 6.1.1)"`).
  - 번호 없는 문단(이름 없음, 위 2.1) 안 `["1)"]` → `"1) (Chapter 2, 2.1)"`.
- [ ] 기존 `format_step_no` 시험이 그대로 통과해야 한다. 구현하고 커밋한다.

### Task 3.2: 행 묶음 · Step No. 칸 · Change summary

**Files:** Modify `backend/app/sop/export_rows.py` (`resolve_paragraphs`의 `line_paragraph`, `RowTarget`, `list_row_sources`, `_build_target_cells`, `_ChangeContext`, `list_run_mappings`), `backend/app/sop/export.py`(스냅숏에 줄 표지 · 줄의 문단). Test `backend/tests/test_export_rows.py`, `test_export_scale.py`

**Interfaces:**
- Produces: `RowTarget(kind: str, paragraph_id: int | None, line_ids: tuple[int, ...])`. `RowSource.target: RowTarget | None`. 스냅숏 `SnapLine.marker: str`.

- [ ] 시험들.
  - `test_rows_group_line_targets_by_tobe_paragraph`: 같은 문단 줄 둘 → 한 행 `1), 2) (Chapter 2, 2.1)`, 두 문단 → 두 행.
  - `test_paragraph_and_line_target_rows`(Review Focus 1).
  - `test_change_summary_compares_picked_lines_only`.
  - `test_export_scale`에 줄 대상 300개를 더한다(Review Focus 5).
- [ ] 실패를 확인한다 → 구현한다 → 전체 export 시험이 통과한다. 커밋.

### Task 3.3: 바뀌지 않음 · 예시 · 추천 · Match의 줄 대상

**Files:** Modify `backend/app/sop/unchanged.py`, `examples.py`, `section_rank.py`, `exact_match.py`(받은 수). Test `test_unchanged_rules.py` · `test_unchanged_api.py` · 예시 시험

- [ ] 시험들.
  - `test_unchanged_line_target_compares_lines`: 같은 글 줄 → same, 다른 줄 → changed.
  - `test_examples_count_line_target_as_paragraph`.
- [ ] 구현한다. 판정 함수 하나를 Excel · Send 카드가 함께 쓴다. 전체 시험 · 문서(`api-contract`, `user-manual` Excel 절)를 고치고 커밋한다. 스텝 검토 → 합치기.

## 스텝 4 — `feat/line-target-4-name`

### Task 4.1: 서버 — `can_name` · rename 넓히기 · 이름 Step No.

**Files:** Modify `backend/app/sop/paragraph_edit.py`(rename 대상, 빈 이름 = 지우기 — 보통 문단만), 메뉴 판정(`build_edit_layout` 문단 `can_name`), 문단 출력(`can_name` · `name`), `export_rows.format_step_no` KIND_NONE+name, As-is Step No. 칸. Test `test_paragraph_edit.py`, `test_export_step_no.py`, `test_export_rows.py`

- [ ] 시험들.
  - `test_name_numberless_paragraph`: 저장 · Ctrl+Z · 빈 이름 지우기 · 번호 문단은 422.
  - `test_step_no_named_numberless`: `"Sample prep (Chapter 2, 2.1)"`. 위 번호가 없으면 `"Sample prep"`.
  - `test_line_step_no_in_named`: `"1) (Sample prep, Chapter 2, 2.1)"`.
  - `test_asis_step_no_named`: `"Rinse (7.2)"`.
- [ ] 실패를 확인한다 → 구현한다 → 통과. 커밋.

### Task 4.2: 화면 — 번호 자리 입력 · ✎ · F2

**Files:** Modify `paragraph-tree.tsx`(번호 자리 단추 · 그 자리 입력), `assign-board.tsx`(F2), `i18n-messages.ts`, `user-manual.md`(단축키 표 F2), `assign.css`, 스모크 assign 한 단계. Test `paragraph-tree.test.ts`

- [ ] 시험: `can_name` 문단만 단추, Enter → `rename` 보냄, Esc → 안 보냄, 빈 이름 → 이름 지움, 이름 있으면 ✎.
- [ ] 구현한다 → lint · tsc · vitest · 스모크 `ONLY="assign:"`. 커밋 → 스텝 검토 → 합치기.

## 스텝 5 — `feat/line-target-5-pick-objects`

### Task 5.1: `can_pick` · 줄 대상 받기

**Files:** Modify `backend/app/sop/paragraphs.py`(`is_pickable_line` — 내용 줄 또는 `find_object_range`가 받는 시작 줄), `/lines` `can_pick`, `mappings._check`(Task 1.3의 `target_line_not_pickable`가 이것을 쓴다). Test

- [ ] 시험 `test_caption_figure_table_lines_pickable`: 캡션 · 표 밖 그림 · 표 자리 줄은 True, 표 칸 줄은 지금 내용 판정 그대로, 숨은 줄은 False. 그림 줄로 저장하면 된다.
- [ ] 구현하고 커밋한다.

### Task 5.2: 화면 — `can_pick` 읽기

**Files:** `paragraph-tree.tsx` · `paragraph-model.ts`(흐림 · 고르기 판정을 `can_pick`으로), `user-manual.md`("그림과 캡션 줄은 … 고를 수 없습니다" 고침), 스모크

- [ ] 시험: 그림 줄을 고르고 Shift+N → 오브젝트 이름 창. 구현한다 → 검사 → 커밋 → 스텝 검토 → 합치기.

## 마무리 — 모음을 dev에

- [ ] origin/dev를 합친다(PROGRESS 충돌은 요약 하나로).
- [ ] 백엔드 전체 · 프런트 lint · tsc · vitest · build · 스모크 `ONLY="assign:"` · `ONLY="export:"`를 돌린다.
- [ ] `npm version patch --no-git-tag-version`. CHANGELOG에 배포 메모 "**Alembic `0019`은 더하기만이다(`mappings.target_line_id`, target_kind line, 인덱스 조건). 지우거나 바꾸는 행 없음.**"를 넣는다.
- [ ] 제품 명세 §2.3에 한 줄, feature-map을 고친다.
- [ ] dev에 합치고 origin에 푸시한다. 보고는 HTML(바뀐 화면 스크린숏)로 한다.
