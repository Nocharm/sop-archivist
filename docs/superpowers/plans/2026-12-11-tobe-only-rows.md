# 새로 더함 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 절차는 루트 CLAUDE.md "일 크기에 맞는 절차"가 먼저다(검토는 스텝 브랜치 끝에 한 번, 하위 에이전트는 서버 · 브라우저를 띄우지 않고 model을 적는다).

**Goal:** To-be에만 있는 문단과 새 줄을 New 탭에서 훑어, 사람이 고른 것을 결과 Excel의 "-" 행으로 싣는다.

**Architecture:** 표시는 `mappings`의 새 As-is 종류 둘(`added` · `no_row`)이라 저장 · 되돌리기 · 두 칸 · AI 요약 길을 그대로 쓴다. 무엇이 남았는지는 `tobe_coverage.py` 한 곳이 읽을 때 계산하고, 화면은 문단 id만 보낸다. 매핑을 읽는 기존 코드는 기본으로 표시를 보지 못한다.

**Tech Stack:** FastAPI · SQLAlchemy async · Alembic · pytest / Next.js 16 · React 19 · vitest · Playwright 스모크

**Spec:** `docs/superpowers/specs/2026-12-11-tobe-only-rows-design.md`. 화면은 결정판 4차의 그림과 같게(아티팩트 slug `b772701b-e857-49a9-a1a8-a60cafd6a462`, `img/list.png` · `img/decided.png` · `img/find.png`).

## Global Constraints

- 리비전 `0023`은 CHECK만 넓힌다. 기존 행을 지우거나 바꾸지 않는다. 시작할 때 `origin/dev`의 마지막 리비전이 0022인지 다시 본다(다른 세션이 동시에 일한다).
- 판정은 서버 한 곳(G15). 화면에 받음 · 새 줄 · 남은 수의 사본을 두지 않는다.
- 새 거절 코드는 `rule.<code>` en · ko를 같은 커밋에. 화면 · 동작이 바뀌면 `frontend/public/manual/user-manual.md`도 같은 커밋에. API가 바뀌면 `docs/architecture/api-contract.md`, 구조가 바뀌면 폴더 CLAUDE.md와 `docs/architecture/backend.md` · `frontend.md`도.
- 로그에 원문 · AI 입출력을 남기지 않는다.
- 새 효과 · 타이머를 더하지 않는다(`frontend/effect-baseline.json`). 훑기는 CSS 애니메이션과 `onAnimationIteration`.
- 사용자에게 보이는 말은 한국어에서 "남은 것" · "정한 것" · "Excel에 싣기" · "빼기" · "새로 더함" · "뺌" · "맞는 As-is". 코드의 `no_row`는 화면에 나오지 않는다.
- PROGRESS.md는 커밋마다, 버전은 `dev`에 올리는 푸시마다 하나. 스모크 기대값을 낮추지 않는다.

## Review Focus

1. 두 As-is가 한 To-be를 나눠 덮었는데 하나를 뺀다 → 그 줄들이 곧바로 새 줄로 나온다. 다시 보내면 사라진다. → Task 1.2
2. 실은 문단에 Batch로 As-is를 한꺼번에 보낸다 → 표시가 같은 저장에서 지워지고 Ctrl+Z 한 번에 글까지 돌아온다. → Task 1.4
3. 줄에 건 표시가 있는 문단을 나눈 뒤(줄이 새 문단으로 감) 원래 문단을 지우거나 붙인다 → 표시는 줄을 따라 살고, 되돌리기가 500이 아니다. → Task 1.5
4. 훑는 동안 다른 사람이 매핑을 저장한다 → 목록은 낡은 채 남지 않고, 낡은 revision으로 누른 싣기는 409 뒤 새 목록으로 맞춰진다. → Task 3.2
5. To-be 문단이 두 언어 줄(한국어 · 영어)을 함께 가진다 → Change summary에는 출력 언어의 글만 들어간다. 출력 언어 줄이 없으면 있는 글을 쓴다. → Task 1.3

---

## 스텝 1 — `feat/tobe-only-1-marks` (백엔드)

### Task 1.1: 0023 · 상수 · 새지 않기

**Files:**
- Create: `backend/alembic/versions/0023_tobe_marks.py`, `backend/app/sop/tobe_marks.py`
- Modify: `backend/app/sop/constants.py`, `backend/app/sop/models.py`(머리 설명), `backend/app/sop/mappings.py`(`_load_rows`), `recommend.py:282` · `examples.py:213` · `exact_match.py:242` · `object_send.py:167` · `export.py:75`
- Test: `backend/tests/test_migrations.py`, `backend/tests/test_tobe_marks.py`, `backend/tests/test_invariants.py`

**Interfaces — Produces:**
- `constants.py`: `MAPPING_SOURCE_KINDS = ("document", "paragraph", "line", "added", "no_row")`, `ASIS_SOURCE_KINDS = MAPPING_SOURCE_KINDS[:3]`, `MARK_KINDS = (MARK_ADDED, MARK_NO_ROW) = ("added", "no_row")`.
- `tobe_marks.py`: `is_asis_row() -> ColumnElement[bool]`(= `Mapping.source_kind.in_(ASIS_SOURCE_KINDS)`), `async load_marks(session, bundle_id) -> list[Mapping]`(id 차례).

- [ ] 시험 `test_0023_keeps_rows_and_allows_marks`: 0022에 매핑 셋(문단 · 줄 · Deleted) → upgrade 뒤 값이 같다. `added` → 문단, `no_row` → 줄 행이 들어간다. `source_kind='x'`는 IntegrityError. `added` 행이 있으면 downgrade는 `RuntimeError`.
- [ ] 시험 `test_marks_are_not_asis_rows`: 묶음에 `added`(문단) · `no_row`(문단) 행을 바로 넣고 — `GET /mappings`의 `rows` · `progress` · `documents`, 추천 응답, Excel 미리보기의 행 수가 넣기 전과 같다.
- [ ] 시험 `test_invariants.py::test_mapping_readers_know_marks`: `backend/app`에서 `select(Mapping` · `select(Mapping.`을 쓰는 `(파일, 함수)` 목록을 고정한다. 새 읽기가 생기면 실패하고, 메시지는 "As-is 행만이면 `tobe_marks.is_asis_row()`를 더하고 이 목록에 적는다".
- [ ] 실패 확인 → 구현. 리비전은 0019의 `_read_sequence` · `_put_back_sequence` · 부분 유일 인덱스 다시 만들기 꼴. `mappings._load_rows(session, bundle_ids)`는 `is_asis_row()`로 거른다. 문단 조작(`paragraph_edit`)의 읽기는 거르지 않는다(표시도 지우고 되살려야 한다).
- [ ] `.venv/bin/python -m pytest tests/ -q -n auto` · `ruff check` 초록. 커밋 `feat(mappings): 0023 kinds for To-be-only rows — 새로 더함 · 뺌 종류`.

### Task 1.2: 판정 `tobe_coverage.py`

**Files:**
- Create: `backend/app/sop/tobe_coverage.py`, `backend/tests/test_tobe_coverage.py`
- Modify: `backend/app/sop/mappings.py`(`MappingsOut` · `MappingWriteOut`에 `coverage`)

**Interfaces — Produces:**
```python
@dataclass(frozen=True)
class TobeParagraph:            # 세는 문단 하나(To-be 차례)
    id: int; document_id: int; order: int; view: ParagraphView; line_ids: tuple[int, ...]  # 보이는 내용 줄

def list_counted(documents: Sequence[DocumentParagraphs]) -> list[TobeParagraph]
def find_received(rows: Iterable[Mapping], line_paragraph: Mapping[int, int]) -> set[int]
def find_new_lines(inputs: CompareInputs, cards: Iterable[RowCard], *, head_lines: Mapping[int, int], output_lang: str) -> dict[int, tuple[int, ...]]

@dataclass(frozen=True)
class RemainingItem:
    paragraph: TobeParagraph; kind: Literal["paragraph", "lines"]; line_ids: tuple[int, ...]

class CoverageDocumentOut(BaseModel): document_id: int; received: int; total: int
class CoverageMarkOut(BaseModel): paragraph_id: int; mark: Literal["added", "no_row"]   # 두 종류가 있으면 added
class CoverageOut(BaseModel): documents: list[CoverageDocumentOut]; marks: list[CoverageMarkOut]

async def load_coverage(session, bundle_id, rows) -> CoverageOut          # 저장마다 — 맺지 않는다
async def list_remaining(session, bundle) -> list[RemainingItem]          # 훑기 · mark op · Export — 맺는다
```
- `find_new_lines`는 카드마다 `judge_unchanged` · `align_with_judgement(..., fallback_lang=output_lang, min_ratio=MIN_CONTENT_RATIO)`를 부르고 `{pair.tobe_index}`(As-is 쪽이 있는 쌍)와 `judgement.covers`를 문단마다 합친다. 줄 대상 카드의 줄은 덮은 것으로 친다. 제목 줄(`head_line_id`)은 빼고 돌려준다.

- [ ] 판정 표 시험(한 묶음, parametrize). 기대값 — 남음: 아무것도 안 받음 · 윗문단만 받음 · 받은 문단 아래 A. 남지 않음: 문단이 받음(새 줄 없음) · 그 줄만 받았고 나머지도 맺음 · `added` 문단째 · `no_row` 문단째. 세지 않음: 제목만 + 아래 있음 · `Document Information` · `Process Flow` · Governing SOP 줄 문단 · 모든 줄이 숨은 문단.
- [ ] 시험 `test_new_lines_join_every_asis`(Review Focus 1): To-be 여섯 줄을 As-is 둘이 세 줄씩 덮음 → `{}`. 하나를 빼면 그 문단에 나머지 세 줄, 다시 보내면 `{}`.
- [ ] 시험 `test_new_lines_skip_title_and_marked`: 제목만 다른 문단 → 남지 않음. 끝에 붙은 줄 하나 → `kind == "lines"`, 그 줄에 `added` 표시 → 남지 않음, 줄을 하나 더 넣으면(문단 조작) 그 줄만 남음.
- [ ] 시험 `test_line_marks_do_not_cover_an_unreceived_paragraph`: 새 줄을 실은 뒤 그 As-is를 뺌 → `kind == "paragraph"`로 남음.
- [ ] 시연 묶음으로 잰다: `seed_v2_showcase` 뒤 모든 As-is를 첫 추천으로 보내면 남은 것 59(문단째 56 · 줄 3). 시드를 부르는 시험이 이미 있으면 거기에, 없으면 손으로 재고 PROGRESS에 적는다.
- [ ] 구현 → 전체 시험 초록 → 커밋 `feat(tobe-only): coverage in one place — 받음 · 새 줄 판정`.

### Task 1.3: op `mark`와 To-be 글 채우기

**Files:**
- Modify: `backend/app/sop/mappings.py`(`MarkOp` · `_Writer` · `apply_mapping_ops`), `backend/app/sop/change_summary.py`, `backend/app/sop/row_cards.py`, `backend/app/sop/tobe_marks.py`, `frontend/src/lib/i18n-messages.ts`
- Test: `backend/tests/test_tobe_marks.py`, `backend/tests/test_change_summary.py`

**Interfaces — Produces:**
```python
class MarkOp(_StrictModel): op: Literal["mark"]; mark: Literal["added", "no_row"]; paragraph_ids: list[MappingId]  # 1..500

def build_added_segments(lines: Sequence[CompareLine], *, output_lang: str) -> list[ChangeSegment]   # change_summary.py
def build_mark_cards(marks, places, inputs) -> list[RowCard]   # tobe_marks.py — added만, 지금 문단마다 하나(id = 가장 작은 행 id, line_ids=())
```
- `load_cards`는 표시 행 id도 받는다: `added`면 그 문단의 카드와 상태 changed, `no_row`면 422 `row_not_editable`. `FoundCard.paragraph_id`는 To-be 문단 id.

- [ ] 시험 `test_build_added_segments`(Review Focus 5): ko · en · neutral 줄이 섞이고 `output_lang="ko"` → ko와 neutral 글만, 모두 `add`, 줄 사이는 `PARAGRAPH_BREAK`. ko가 없고 en만 → en 글. 상한을 넘으면 `…`로 끝난다.
- [ ] API 시험 `test_mark_added_fills_the_text`: 받지 않은 문단 → 행 하나(`added`, 대상 문단), `change_summary`는 본문 글(제목 빼고), `source == "compare"`. 제목뿐인 A 문단 → 제목 글.
- [ ] `test_mark_added_takes_every_new_line`: 새 줄 둘인 받은 문단 → 줄 행 둘, 두 행의 글이 같고, 카드 하나.
- [ ] `test_mark_again_adds_later_lines`: 실은 뒤 새 줄이 하나 더 → 다시 mark → 카드 하나 · 줄 셋 · 글이 세 줄. 그사이 사람이 글을 고쳤으면 글은 그대로이고 새 행도 그 글 · 사유를 받는다.
- [ ] `test_mark_switches_and_removes`: 문단째 `no_row` → `added`는 거절이 아니라 바뀜(행 하나). `remove`로 지우면 남은 것에 돌아온다.
- [ ] `test_mark_refusals`: As-is 문단 · 다른 묶음 → 422 `mark_not_tobe`. 새 줄 없는 받은 문단 · Process Flow → 422 `mark_nothing`. 문구 en · ko(`rule.mark_not_tobe` · `rule.mark_nothing`)를 같은 커밋에.
- [ ] `test_edit_row_on_a_mark`: 사유 · Pick list 글 · `compare`로 되채우기(`build_added_segments`)가 듣는다. `GET …/{mapping_id}/compare`는 422 `row_not_editable`.
- [ ] 구현 → 전체 시험 → 커밋 `feat(tobe-only): mark op fills the To-be text — 싣기 · 빼기`.

### Task 1.4: As-is를 보내면 표시 지우기 · 되돌리기

**Files:** Modify `backend/app/sop/mappings.py`(`apply_mapping_ops` · `_has_lost_references` · `MappingWriteOut.marks_removed: int` · `undo_mappings`), `list_justifications` · `replace_justification` · `_find_derived_texts`(표시 행 포함). Test `backend/tests/test_tobe_marks.py`.

- [ ] `test_sending_asis_clears_the_marks_and_one_undo_returns_them`(Review Focus 2): 실은 문단(글 · 사유를 고침)에 `set`, 줄 대상 `add`, 그리고 `POST /exact-matches/send`로 각각 보냄 → 표시 0, `marks_removed == 1`, undo 한 번 → 표시 행이 같은 id · 글 · 사유로 돌아오고 매핑은 저장 앞과 같다.
- [ ] `test_undo_is_not_blocked_by_another_persons_mark`: qa.member가 문단 1을, qa.lead가 문단 2를 실음 → qa.member의 undo가 200이고 문단 2는 그대로.
- [ ] `test_undo_mark_after_the_source_paragraph_is_gone`: 줄 표시의 줄이 새 문단으로 옮겨 가고 처음 문단이 사라진 뒤에도 글 고치기의 undo가 200(대상 줄이 살아 있다). 대상 줄이 사라졌으면 409 `undo_conflict`.
- [ ] `test_justification_lists_include_marks`: 고유값의 행 수에 들고 일괄 바꾸기가 함께 바꾼다.
- [ ] 구현: `all_keys`에 지울 표시의 열쇠를 넣고 `_Writer._drop`으로 지운다. `_has_lost_references`는 표시의 `source_id`를 보지 않는다. → 커밋.

### Task 1.5: 문단 조작과 되돌리기

**Files:** Modify `backend/app/sop/paragraph_edit.py`(`_restore_removed_mappings` 1914 · `_check_undo_mappings` · `refresh_edit_examples`의 종류 거르기). Test `backend/tests/test_paragraph_edit_undo.py`.

- [ ] `test_marks_follow_lines_and_come_back`(Review Focus 3): ① 실은 문단을 위에 붙임 → 확인 수 1, 표시 사라짐, undo → 글까지 돌아옴 ② 새 줄 표시가 있는 문단을 그 줄에서 나눔 → 표시는 새 문단의 것 ③ 그 뒤 처음 문단을 붙여 없앰 → 표시가 산다 ④ 줄 숨기기 → 그 줄의 표시가 지워지고 undo로 돌아옴. 모두 5xx가 아니다.
- [ ] 구현 → 전체 시험. 커밋. **스텝 1 검토**(diff 한 번) → 모음에 합침.

---

## 스텝 2 — `feat/tobe-only-2-excel` (백엔드)

### Task 2.1: `GET /bundles/{id}/to-be-only`

**Files:** Create `backend/app/sop/tobe_only.py`, `backend/tests/test_tobe_only_api.py`. Modify `backend/app/routers/mappings.py`, `docs/architecture/api-contract.md`.

**Interfaces — Produces:**
```python
class ToBeOnlyLineOut(BaseModel): id: int; text: str
class RemainingOut(BaseModel):
    paragraph_id: int; document_id: int; label: str; title: str
    kind: Literal["paragraph", "lines"]; lines: list[ToBeOnlyLineOut]   # paragraph는 첫 본문 줄 하나, lines는 새 줄 앞의 둘
    n_more: int                                                          # 보이지 않은 나머지 줄 수
    n_new: int                                                           # lines일 때 새 줄 수, paragraph면 0
class AddedOut(BaseModel): paragraph_id: int; document_id: int; label: str; title: str; n_lines: int; text: str; card: RowCardOut   # n_lines 0 = 문단째
class DroppedOut(BaseModel): paragraph_id: int; document_id: int; label: str; title: str; n_lines: int; mapping_ids: list[int]
class ToBeOnlyOut(BaseModel): revision: int; undecided_asis: int; scanned: int; remaining: list[RemainingOut]; added: list[AddedOut]; dropped: list[DroppedOut]
```
`undecided_asis` = `ProgressOut`의 미배정 + 일부. `scanned` = 세는 문단 수.

- [ ] 시험: 차례(문서 · To-be), 문단째 본문과 `n_more`, 새 줄 다섯 → `lines` 둘 · `n_more` 3 · `n_new` 5, 실은 카드의 글과 `n_lines`, 뺀 것의 `mapping_ids`로 `remove` → 남은 것에 돌아옴, 멤버 아님 → 다른 읽기 라우트와 같은 거절, 빈 묶음 → 빈 목록.
- [ ] 크기: `test_export_scale`의 긴 묶음으로 훑기 시간과, 저장 응답에 `coverage`가 더한 시간을 잰다. 예산은 잰 값의 세 배로 시험에 적고 PROGRESS에 값을 남긴다. 저장에 100ms 넘게 더해지면 멈추고 읽기를 줄인다.
- [ ] 구현 → 커밋.

### Task 2.2: Excel "-" 행 · Info · 남은 일

**Files:** Modify `backend/app/sop/export.py`(`BundleSnapshot.marks` · `remaining_tobe: int`), `export_rows.py`(`insert_added_rows`), `sheet_model.py`(`RowMeta.paragraph_id: int | None`, `tobe_paragraph_id: int | None = None`), `frontend/src/lib/api-export.ts` · `export-model.ts` · `components/export/sheet-preview.tsx` · `remaining-rows.tsx` · `i18n-messages.ts`. Test `backend/tests/test_export_rows.py`, `frontend/src/lib/export-model.test.ts`.

**Interfaces — Produces:** `insert_added_rows(rows: list[SheetRow], snapshot: BundleSnapshot) -> list[SheetRow]` — `build_restructuring_rows` 끝에서 부른다.

- [ ] 닻 시험(To-be 1 · 2 · 3 · 4, parametrize). 2를 실음 · As-is가 1로 → 1의 묶음 뒤. 앞이 없음(1을 실음, 2만 받음) → 시트 끝. 2 · 3을 실음 → 1 뒤에 2, 3 차례. 다른 문서만 받음 → 시트 끝. As-is 한 문단이 1과 4로 간 묶음 → 두 행 **뒤**. 새 줄 행 → 그 문단을 받은 마지막 묶음 뒤.
- [ ] 칸 시험: 앞 네 칸 `"-"`, To-be 세 칸이 그 문단의 것(새 줄 행도 문단 Step No.), 글의 조각 색, `meta == {paragraph_id: None, tobe_paragraph_id, mapping_id, shared_cols: []}`.
- [ ] Info `To-be only rows` 수. 남은 일 `tobeOnly` count = `len(list_remaining)`, href `/bundles/{id}/assign?tab=new`. 사유가 빈 실은 행이 `changedNoJustification`의 count에 들되 문단 목록에는 들지 않는다.
- [ ] 프런트: `export-model.ts`의 묶음 첫 행 판정(89행)이 `paragraph_id === null`인 행을 저마다 한 묶음으로 본다(시험 하나). `sheet-preview.tsx`의 강조 · 이어 보이기는 `null` 행을 건너뛴다. 눌러서 가는 길은 Task 3.3이 만든다.
- [ ] 전체 시험 · lint · tsc · vitest → 커밋 → **스텝 2 검토** → 모음에 합침.

---

## 스텝 3 — `feat/tobe-only-3-new-tab` (프런트)

### Task 3.1: 자료 · 탭 · 글쇠

**Files:** Create `frontend/src/lib/api-tobe-only.ts`, `lib/tobe-only-model.ts`(+ `.test.ts`), `lib/use-tobe-only.ts`. Modify `lib/preview-model.ts`(`RightTab`에 `"new"`), `lib/api-assign.ts`(`coverage` · `marks_removed` · `mark` op), `lib/assign-keys.ts`, `components/assign/right-column.tsx` · `assign-board.tsx`, `i18n-messages.ts`.

**Interfaces — Produces:**
- `assign-keys.ts`: `tab_new`(`n`, Shift 없음), `new_drop`(`x`), `new_find`(`r`). `isSendKeyOnNewTab(id): boolean` — New 탭이 보이는 동안 Send의 뜻으로 듣지 않는 글쇠(`assign`은 싣기로, `point_*`는 목록 옮기기로 바뀌고 `pick_*` · `also` · `deleted`는 듣지 않는다).
- `tobe-only-model.ts`: `type ScanPhase = "blocked" | "scanning" | "ready" | "failed"`, `readScanPhase(args)`, `toggleRange(ids, anchor, to)`, `listMarkTargets(checked, cursor)`(체크가 없으면 커서 하나).
- `useTobeOnly(bundleId, revision, isShown)` → `{phase, data, isFirstScan, scanNow, retry}`. 같은 revision이면 다시 부르지 않고, 탭이 보이는 동안 revision이 바뀌면 조용히 새로 받는다.

- [ ] 모델 시험: 남은 As-is가 있으면 `blocked`, `scanNow` 뒤 `scanning`, 같은 revision으로 다시 들어오면 바로 `ready`, 실패 → `failed`. 범위 체크와 대상 고르기.
- [ ] 글쇠 시험: `N` · `X` · `R`이 표에 하나씩이고 `Shift+N`은 그대로 새 문단. 도움말 · 설명서 글쇠 대조(`manual-keys.test.ts`)가 초록.
- [ ] 구현 → `npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run` → 커밋.

### Task 3.2: 남은 것 목록 · 훑기 애니메이션

**Files:** Create `components/assign/new-tab.tsx`, `components/assign/new-remaining.tsx`. Modify 배정 화면 CSS(`assign.css`), `paragraph-tree.tsx`(훑는 띠 · 꼬리표 **새로 더함** · **뺌** · 문서 머리 "받음 m / n").

- [ ] 그림 `img/list.png`과 같게: 머리 갈래 · 안내 한 줄 · 문서 머리 · 칸(체크, 번호, 제목, 본문 또는 초록 `+` 줄 둘, 오른쪽 "+n줄" / "받음 · 새 줄 n") · 바닥 단추 둘. 커서 줄의 왼쪽 막대 쪽 모서리는 직각. [맞는 As-is]는 스텝 4가 넣는다.
- [ ] 띠: `[data-scanning]`일 때 두 판에 CSS 애니메이션 700ms, `onAnimationIteration`에서 응답이 와 있으면 끝낸다. 수 올라가기와 줄 나타나기도 CSS(`@property` 수 · `animation-delay`는 앞 12줄까지). `prefers-reduced-motion`이면 글만.
- [ ] 막힘 · 실패 · 빈 목록("To-be에만 있는 내용이 없습니다") · 훑는 중 넷의 화면.
- [ ] Review Focus 4: 싣기가 409면 지금 매핑 저장이 하는 새로 읽기 길을 타고 목록도 새로 받는다. 체크는 남은 id만 남긴다.
- [ ] 보낸 뒤 `marks_removed > 0`이면 알림 "새로 더함 {n}개를 지웠습니다 · Ctrl+Z" / "Removed {n} added rows · Ctrl+Z".
- [ ] lint · tsc · vitest → 커밋.

### Task 3.3: 정한 것 · 마무리

**Files:** Create `components/assign/new-decided.tsx`. Modify `sent-card.tsx`(Compare 단추를 뺄 수 있게, 꼬리표 자리), `use-card-panels.tsx`, `user-manual.md`, `frontend/scripts/smoke/assign.mjs`, 문서들.

- [ ] 그림 `img/decided.png`과 같게. 카드는 `SentCard`를 다시 쓴다(사본을 만들지 않는다). 카드를 여럿 고르면(체크) Pick list · 고치기의 사유가 고른 카드마다 `edit_row` 하나씩 — 저장 한 번의 op 상한(10)을 넘으면 나눠 보낸다.
- [ ] 뺀 것 줄과 [되돌리기](`remove` + `mapping_ids`).
- [ ] Send 탭의 다음 할 일 자리에 [To-be에만 있는 내용 훑기 `N`](`undecided_asis`가 0일 때). 주소 `/assign?tab=new`는 New 탭을, `/assign?tobe=<문단 id>`는 To-be Tree의 그 문단을 연다(`?paragraph=` · `?doc=`를 읽는 자리에 나란히). Export 미리보기와 바닥 시트의 "-" 행은 `?tobe=`로 간다.
- [ ] 스모크 단계 `assign: the New tab scans once every As-is is decided, adds and drops rows, and Export shows them with "-"` — 남은 수가 싣기 뒤 줄고, 정한 것에 To-be 글이 있고, 사유를 고른 뒤 Export 미리보기에 "-" 행, Ctrl+Z 뒤 남은 것에 돌아옴. 움직임 줄이기로 한 번 더.
- [ ] 메인 세션: `scripts/dev-worktree.sh up 3847` → `QUIET=1 ONLY="assign:" …` · `ONLY="export:" …`, 1080 · 1440 · 2560 폭과 라이트 · 다크에서 눈으로.
- [ ] 설명서 · api-contract · 폴더 CLAUDE.md · `docs/architecture` · 제품 명세 §2.3의 결정 · CHANGELOG · PROGRESS · 버전. **스텝 3 검토** → 모음을 최신 `origin/dev`와 합쳐 시험 → `dev` 푸시(GitHub). 화면 그림을 넣은 HTML 보고.

---

## 스텝 4 — `feat/tobe-only-4-asis`

### Task 4.1: 거꾸로 순위

**Files:** Create `backend/app/sop/asis_rank.py`, `backend/tests/test_asis_rank.py`. Modify `meaning.py`, `routers/mappings.py`, `api-contract.md`.

**Interfaces — Produces:**
```python
class AsisCandidateOut(BaseModel): paragraph_id: int; document_id: int; doc_no: str; label: str; title: str; text: str; targets: list[TargetOut]; basis: Literal["text", "meaning"]
class AsisCandidatesOut(BaseModel): items: list[AsisCandidateOut]; used_meaning: bool
def mix_ranks(text: Sequence[int], meaning: Sequence[int], *, limit: int = 5) -> list[tuple[int, Literal["text", "meaning"]]]   # 1 / (60 + 자리), 같으면 text 먼저
async def rank_asis_by_stored_vectors(session, bundle_id, tobe_texts: Sequence[str], asis: Mapping[int, Sequence[str]]) -> list[int] | None   # meaning.py, 벡터가 없으면 None
```
- [ ] `mix_ranks` 시험: 두 쪽 첫째가 같으면 맨 앞, 한쪽에만 있어도 나온다, 뜻이 비면 글자 차례 그대로.
- [ ] API 시험: 벡터 없음 → `used_meaning=false`와 글자 순위. 벡터를 심음 → 글자가 겹치지 않는 As-is가 `basis="meaning"`으로 든다. 임베딩 호출 0번(클라이언트를 세는 가짜). 숨은 As-is는 나오지 않는다. 새 줄 문단은 새 줄 글로만 찾는다. 세지 않는 문단 → 422 `mark_nothing`.
- [ ] 구현 → 전체 시험 → 커밋.

### Task 4.2: 화면

**Files:** Create `components/assign/new-find.tsx`. Modify `new-remaining.tsx`, `assign-board.tsx`, 설명서, 스모크.

- [ ] 그림 `img/find.png`과 같게(단, 바닥의 "AI로 순서 매기기"는 없다). 커서 줄의 [맞는 As-is `R`], 플라이아웃은 `use-flyout.ts`로 화면 안에 남고 `1`~`5`가 듣는다. `basis="meaning"`이면 ✦와 툴팁.
- [ ] 후보를 누르면 Send 탭 · As-is 고름 · To-be 고름. 저절로 보내지 않는다.
- [ ] 스모크 단계 하나 → 검토 → `dev` 푸시 → 보고.

---

## 스텝 5 — `feat/tobe-only-5-ai`

### Task 5.1: 실은 카드의 AI 요약

**Files:** Modify `backend/app/sop/change_summary_ai.py`(`load_question` · `_load_bundle_texts`)와 프롬프트 모듈, `sent-card.tsx`. Test `backend/tests/test_change_summary_ai.py`.

- [ ] 시험: 표시 카드 → `is_changed=True`, `asis == ""`, 프롬프트에 To-be에만 있는 글이라는 줄, 프롬프트 판이 하나 오름, To-be에 없는 숫자가 든 답은 지금 검사대로 걸러짐. 보통 카드의 프롬프트는 판 번호 말고 그대로.
- [ ] 카드의 AI 단추(`Shift+C`)가 New 탭에서도 듣는다. 가짜 AI로 배선, 답의 질은 로컬 Claude 중계(합성 자료)로 다섯 건을 보고 보고에 싣는다.
- [ ] 검토 → `dev` 푸시 → 보고 → 모음 · 스텝 브랜치 정리, 이 계획과 설계를 `docs/README.md` 정리 정책대로.
