# 한 문단 모델 구현 계획 (v3)

> **상태: 끝남(2026-12-10)** — 일곱 스텝을 모두 `dev`에 합쳤다(**v2.3.27** — 계획의 v3.0.0을 사용자가 2.x로 바꿈). 계획과 달라진 것은 맨 아래 "구현 뒤 바뀐 것", 결정은 제품 명세 §2.3 "한 문단 모델". 이 문서는 main 머지 때 정리 정책대로 지운다.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** As-is · To-be 문서를 파서 하나로 같은 줄 · 같은 문단으로 읽고, 두 쪽 같은 문단 조작 넷과 숨김 하나로 고치게 한다.

**Architecture:** 두 쪽이 같은 표 `doc_lines` · `doc_paragraphs`(이어진 줄 구간) · `line_tables` · `structure_edits`를 쓰고, 순수 함수 `parse_document`가 업로드 · 다시 읽기에서 그 행을 짓는다. 매핑은 문단 id를 가리키고(To-be는 FK CASCADE), 조작은 `paragraph_edit.py` 하나가 판정 · 적용한다. 화면은 Assign 두 기둥이 한 문단 나무 부품을 쓴다.

**Tech Stack:** Python 3.11 · FastAPI · SQLAlchemy async · Alembic(0016) · pytest / Next.js 16 · React 19 · vitest · Playwright 스모크

**Spec:** `docs/superpowers/specs/2026-12-10-unified-paragraph-model-design.md` (§ 번호는 이 문서)

## Global Constraints

- 모음 브랜치 `feat/v3`(dev에서), 스텝마다 `feat/v3-<n>-<이름>`을 `feat/v3`에서 따 그 diff만 검토해 합친다. `feat/v3` → `dev`가 **v3.0.0**(MAJOR — `/release` 절차의 MAJOR 항목) — *끝난 뒤 사용자가 v2.3.27로 바꿈*. 스텝 사이 버전 번호는 올리지 않는다.
- 커밋 · 푸시는 GitHub `origin`만. 운영 배포는 사용자가 GitLab에서, v2.2.3 ~ v2.3.26을 따로 올리지 않고 v3과 한 번에(사용자 2026-12-10).
- 0016은 **기존 행을 지우는 리비전**: CHANGELOG 배포 메모에 굵게, 운영 배포 직전 사용자에게 다시 묻고 백업 확인(`docs/deploy/backup.md`).
- 같은 docx는 어느 쪽에 올려도 줄 · 문단 · 숨김이 같다(§2 실패로 볼 것 1).
- 한쪽에만 있는 메뉴 항목 · 판정 함수 · 거절 코드를 남기지 않는다(§2 실패로 볼 것 2). 판정은 서버 한 곳, 화면은 응답 값을 그린다(G15).
- 문단을 지우는 조작은 확인 없이 매핑을 지우지 않는다 — `confirm` 없으면 `applied: false` + 지울 수(§6.1).
- 메뉴 말(en / ko): `New paragraph here` / `여기서 새 문단`, `Attach to paragraph above` / `위 문단에 붙이기`, `Send to next paragraph` / `다음 문단으로 보내기`, `Hide line` · `Hide paragraph` / `줄 숨기기` · `문단 숨기기`, `Show line` · `Show paragraph` / `줄 보이기` · `문단 보이기`, 메뉴 칸 이름 `Paragraph` / `문단`.
- 새 거절 코드는 `rule.<code>` en · ko를 같은 커밋에서(`test_invariants`가 본다). 화면 · 동작을 바꾸면 `frontend/public/manual/user-manual.md` 글도 같은 커밋에서.
- 하위 에이전트는 서버 · 브라우저를 띄우지 않고 model을 적는다(옮기기 · 지우기 · 시험 `sonnet`, 파서 · 조작 엔진 · 화면 합치기 `opus`). 스모크는 메인 세션이 스텝 끝에 고친 화면만.
- 실사례 docx는 맥에 없다 — 실사례 숫자는 "못 쟀다"로 적고 :4444에서 사용자가 본다.

## Review Focus

1. **두 사람이 같은 문서를 동시에 고침** — 둘째 쓰기는 revision이 어긋나 409 `revision_conflict`, 남의 조작 뒤 되돌리기는 409 `undo_conflict`. → Task 4.2 시험.
2. **대표 줄이 숨은 문단** — 보이는 첫 줄이 대표, 모두 숨으면 문단이 숨고 Excel · 진행 수 · 추천 · Batch에서 빠진다. 숨은 문단에 붙이기 · 보내기도 된다. → Task 3.2 · 4.1 시험.
3. **다른 쪽에서 들어온 매핑을 가진 To-be 문단이 지워짐** — 위에 붙이기로 To-be 문단이 사라질 때 확인 수에 그 문단으로 간 As-is 매핑이 든다. → Task 4.1 시험.
4. **다시 읽은 뒤 되돌리기** — 다시 읽기가 조작 기록을 지우므로 되돌릴 것이 없다(409 `nothing_to_undo`, 화면은 단추 흐림). → Task 4.2 시험.
5. **출력 언어 줄이 하나도 없는 문서**(ko 묶음에 영문만) — 다른 언어 줄이 보임으로 시작, 문단은 정상. → Task 2.1 시험.

---

## 스텝 한눈에

| # | 브랜치 | 한 문장 | 크기(시험 · 문서 뺀 diff) | 하위 에이전트 |
|---|---|---|---|---|
| 1 | `feat/v3-1-drop-seed` | 참고 매핑표(Seed)와 추천 점검을 코드 · 화면 · 시험에서 들어낸다(표는 0016에서) | 지우기 약 −4,000 / 더하기 100 | sonnet |
| 2 | `feat/v3-2-parser` | 추출 결과에서 줄 · 문단 · 숨김을 짓는 순수 파서와 규칙 채점 틀을 만든다 | +900 · 파일 4 | opus |
| 3 | `feat/v3-3-store` | 0016으로 새 표에 옮겨 타고 업로드 · 다시 읽기 · 매핑 · Excel · 추천 · Batch를 문단 단위로 바꾼다 | +2,500 / −6,000 · 파일 30여(나눌 수 없는 까닭 아래) | opus(3.1 · 3.2) · sonnet(3.3 ~ 3.5) |
| 4 | `feat/v3-4-paragraph-edits` | 문단 조작 넷 · 줄 손질 · 되돌리기를 서버 한 곳에 둔다 | +900 · 파일 6 | opus |
| 5 | `feat/v3-5-assign` | Assign 두 기둥이 한 문단 나무 부품과 한 메뉴를 쓴다 | +1,400 / −3,500 · 파일 20여 | opus |
| 6 | `feat/v3-6-docs-export` | Documents · 바닥 시트 · 설명서 · 시드를 새 모델에 맞춘다 | +600 / −800 | sonnet |
| 7 | `feat/v3` → `dev` | 전체 시험 · 스모크 · 감사 넷 뒤 v3.0.0으로 dev에 합친다 | 문서 · 버전만 | — |

**스텝 3이 큰 까닭**: 옛 표(`asis_*` · `tobe_*`)를 버리는 순간 매핑 · Excel · 바뀌지 않음 · 추천 · Batch가 모두 그 표를 읽으므로, 임시 어댑터 없이 나누면 사이 커밋에서 backend 시험이 깨진다. 대신 Task 3.1 ~ 3.5를 차례로 커밋하고, 각 Task 끝에 그 Task가 건드린 시험 파일이 초록이어야 하며 전체 pytest 초록은 3.5 끝에서 본다. 화면(frontend)은 스텝 3 ~ 4 동안 깨져 있어도 된다(모음 브랜치) — tsc · lint · vitest는 스텝마다 초록.

---

## 스텝 1 — `feat/v3-1-drop-seed`

### Task 1.1: Seed · 추천 점검 들어내기

**Files:**
- Delete: `backend/app/routers/seeds.py`, `backend/app/sop/seeds.py`, `backend/app/sop/seed_sheet.py`, `backend/app/sop/eval_runs.py`, `backend/app/sop/ai/rank_eval_job.py`, `backend/scripts/synthetic_answer_sheets.py`, `backend/tests/test_seeds_api.py`, `test_seed_sheet.py`, `test_eval_runs.py`
- Delete: `frontend/src/components/admin/seeds-panel.tsx`, `seed-import-modal.tsx`, `eval-panel.tsx`, `frontend/src/lib/api-seeds.ts`, `seeds-model.ts`(+test), `frontend/scripts/smoke/seeds.mjs`
- Modify: `backend/app/main.py`(라우터), `backend/app/sop/ai/handlers.py` · `jobs.py`(rank_eval 작업 종류), `recommend.py`(`evaluate_bundle` · `_load_eval_answers` · `find_answer_section`이 점검만 쓰면 지움), `bundles.py`(씨앗 묶음 목록 거름은 0016까지 둠), `mappings.py`(origin seed 쓰기 길 · `seed_clears` 쓰기), `dev_users.py`, `frontend/src/app/admin/page.tsx`(탭 `seeds` · `eval`), `ai-jobs-model.ts` · `use-ai-jobs.ts` · `api-ai.ts`(rank_eval), `i18n-messages.ts`(쓰지 않는 키), `frontend/scripts/pw-smoke-sop.mjs` · `smoke/common.mjs` · 감사 스크립트의 seeds 장면, `user-manual.md`(Seeds · 점검 절)
- Keep: 모델 클래스 `SeedImport` · `SeedClear` · `EvalRun` · `Bundle.is_seed` · `Mapping.seed_line_label` — 표는 0016이 버린다(마이그레이션 시험이 모델 ↔ 표 차이를 보므로).

- [x] **Step 1:** 위 파일을 지우고 import를 걷는다. `git grep -n -i -E "seed|rank_eval|eval_run" -- backend/app frontend/src frontend/scripts`가 Keep 목록과 `constants.ORIGIN_SEED`(0016까지)만 남길 때까지.
- [x] **Step 2:** `backend/tests/test_invariants.py`에 시험 `test_no_seed_routes` — `app.routes` 경로에 `/seeds` · `/eval`이 없다.
- [x] **Step 3:** 돌린다: `cd backend && .venv/bin/python -m pytest tests/ -q -n auto && .venv/bin/ruff check app/ tests/` / `cd frontend && npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run` — 모두 초록.
- [x] **Step 4:** 스모크 `QUIET=1 ONLY="admin:" node scripts/pw-smoke-sop.mjs`(관리 탭) 초록.
- [x] **Step 5:** 커밋 `refactor(seed): remove reference mapping sheets and the recommendation check — 참고 매핑표 · 추천 점검 들어냄` + PROGRESS 한 줄, `feat/v3`에 합침.

---

## 스텝 2 — `feat/v3-2-parser`

### Task 2.1: `parse_document` — 줄 · 문단 · 숨김

**Files:**
- Create: `backend/app/sop/paragraphs.py`
- Test: `backend/tests/test_paragraphs.py`, `backend/tests/paragraph_cases.py`(합성 docx 만드는 도우미, `docx_factory.py` 사용)

**Interfaces — Produces:**
```python
@dataclass(frozen=True)
class ParagraphRules:
    heading_style: bool = True
    auto_number_min_parts: int = 2
    typed_number_needs_heading_shape: bool = True
    heading_line_single_part: bool = True
    number_only_cell: bool = True
    band_table_title: bool = True
    wi_frame_rows: bool = True
    wi_front_tables: bool = True
    appendix_title: bool = True
    line_front_numbers: bool = True
    max_depth: int = 3            # 이보다 깊은 번호는 문단을 열지 않음 — Task 2.2 채점으로 다시 고름
    translation_pair: bool = True
    order_guard: bool = True
    front_hidden: bool = True
    toc_hidden: bool = True
    history_hidden: bool = True

DEFAULT_RULES = ParagraphRules()
LABEL_KINDS = ("clause", "chapter", "step", "letter", "front_number", "appendix", "title", "none")

@dataclass(frozen=True)
class Head:            # 문단을 여는 줄에서 읽은 것
    label: str         # "6.1.2" · "Chapter 2" · "2.1" · "B" · "1" · "Appendix 1" · "Document Information" · ""
    label_kind: str    # LABEL_KINDS
    level: int         # 1부터

@dataclass
class ParsedLine:      # AsisLineDraft의 칸 + hidden · paragraph_index
    ...                # order_index, part, kind, lang, text, number, number_source, hidden, paragraph_index,
                       # block_seq, xml_path, table_index, row_index, col_index, icon_tokens, spans, is_ref

@dataclass
class ParsedParagraph:
    order_index: int
    level: int
    label: str
    label_kind: str

@dataclass
class ParsedDocument:
    lines: list[ParsedLine]
    paragraphs: list[ParsedParagraph]
    tables: list[AsisTableDraft]      # is_frame 칸을 더함

@dataclass(frozen=True)
class HeadContext:     # read_paragraph_head가 보는 앞뒤 사정
    open_label: str | None     # 지금 열린 문단의 label
    open_kind: str
    open_level: int
    in_front: bool             # 첫 여는 줄 앞
    first_body_number: tuple[int, ...] | None   # order_guard용 본문 첫 번호
    frame_row: str | None      # WI 틀 표 행 첫 칸 글(그 행이면)

def parse_document(
    blocks: Sequence[SourceBlock], tables: Sequence[SourceTable], layout: str, image_md5s: Mapping[int, str],
    output_lang: str, rules: ParagraphRules = DEFAULT_RULES, *, read_as: Mapping[int, str] | None = None,
) -> ParsedDocument
def read_paragraph_head(line: ParsedLine, context: HeadContext, rules: ParagraphRules = DEFAULT_RULES) -> Head | None
```
- 줄은 `asis_lines.build_asis_lines`를 그대로 부른다(골든 유지). 숨김 처음 값은 `noise.py`(목차 · 1장 앞 · 이력) + part(header · footer · footnote · endnote) + 언어(§5.2). 문단 규칙은 `tobe_tree.py`의 `read_line_front_number` · `_read_appendix` · `_classify_wi_table` · `_read_clause_number`, `asis_groups.py`의 여는 번호 판정을 이 모듈로 옮겨 쓴다(옛 모듈은 스텝 3에서 지움 — 이 스텝에서는 복사 후 import만).
- To-be 읽기 신호(`empty_labels` · `labels_before` · `[Kor]/[Eng]` · `Appendix title`)는 줄을 늘리지 않고 다음 줄의 `number` · 스타일 판단에만(§5.1).

- [x] **Step 1: 실패하는 시험을 쓴다** (`tests/test_paragraphs.py`)
```python
def test_lines_match_v1_golden():               # 골든 asis_v1.json의 각 사례: [l.text for l in parse_document(...).lines] == golden lines
def test_paragraph_is_contiguous_and_nonempty(): # 모든 사례: paragraph_index가 줄 차례로 줄지 않고 빈 문단 없음
def test_same_input_same_output():              # 같은 입력 두 번 → dataclasses.asdict 같음 (side 인자가 없음을 확인하는 뜻)
def test_clause_opens_by_number_depth():        # "6 절차" "6.1 준비" "6.1.2 점검" "6.1.2.1 세부" → labels ["6","6.1","6.1.2"], 6.1.2.1 줄은 6.1.2 문단에 (max_depth=3)
def test_fake_front_number_does_not_open():     # 1장 앞 "6.5.1 ..." 줄 + 본문 "1 목적" → 첫 문단 label "" (front, hidden), "6.5.1"은 문단을 열지 않음
def test_wi_frame_rows_open_letters():          # WI 틀 표 Chapter 1 / 1.1 / A / B → labels ["Chapter 1","1.1","A","B"], kinds ["chapter","step","letter","letter"], levels [1,2,3,3]
def test_wi_front_tables_are_visible_paragraphs(): # Document Information · Document Relationships · Process Flow → label_kind "title", 줄 hidden False
def test_toc_and_history_start_hidden():        # 목차 · 개정 이력 줄 hidden True, 문단을 열지 않음
def test_other_language_lines_start_hidden():   # ko 출력, 한영 번갈이 → en 줄 hidden, translation_pair로 같은 번호 en 줄은 새 문단 아님
def test_no_output_language_lines_start_visible(): # Review Focus 5: ko 출력인데 문서 전체 en → 모든 본문 줄 hidden False
def test_line_front_numbers_open_one_level_down(): # "6.1.2 점검" 아래 "1. 수평" "2. 라벨" → labels "1","2", kind "front_number", level 4
def test_read_paragraph_head_none_for_body_text(): # 본문 문장 → None
```
- [x] **Step 2:** `.venv/bin/python -m pytest tests/test_paragraphs.py -q` → 모두 FAIL(모듈 없음).
- [x] **Step 3:** `paragraphs.py`를 만든다. level은 번호 꼴(§5.2): 조항 = 마디 수, Chapter 1 · step 2 · letter 3 · `A-1` 4, appendix 1, title 1, front_number = 열린 문단 level + 1, 번호 없음 = 앞 문단 level.
- [x] **Step 4:** 같은 명령 → PASS. `tests/test_asis_lines.py`도 초록.
- [x] **Step 5:** 커밋 `feat(parser): read lines and paragraphs with one parser for both sides — 두 쪽 같은 파서`.

### Task 2.2: 규칙 채점 틀

**Files:**
- Create: `backend/scripts/score_paragraphs.py`, `backend/tests/paragraph_answers/*.json`(사례마다 정답: `{"case": ..., "starts": [줄 글 앞 30자...], "hidden": [줄 글 앞 30자...]}`), `backend/tests/test_score_paragraphs.py`
- Consumes: `parse_document`, `ParagraphRules`, `paragraph_cases.py`, 합성 생성기(`synthetic_asis.py` · `synthetic_tobe.py` · `showcase_docs.py` · `synthetic_worst*.py`)
- Produces: `count_fix_ops(parsed: ParsedDocument, answer: Answer) -> int`(빠진 시작 + 남는 시작 + 숨김 차이), `pick_best_rules(cases, grid) -> tuple[ParagraphRules, int]`

- [x] **Step 1:** 시험 `test_count_fix_ops_zero_on_answer`(정답 그대로 만든 ParsedDocument → 0), `test_count_fix_ops_counts_each_kind`(빠진 시작 1 + 남는 시작 1 + 숨김 1 → 3).
- [x] **Step 2:** FAIL 확인 → 구현 → PASS.
- [x] **Step 3:** 정답 파일 12개 이상: 합성 생성기 문서 + 사례집 꼴을 합성으로 다시 만든 것(RC-N · B · A · T, 가짜 6.5.1, 한영 반쪽, WI 앞 표). 사례집 원문은 옮기지 않고 꼴만.
- [x] **Step 4:** `.venv/bin/python -m scripts.score_paragraphs` → 스위치 격자(불 스위치 각각 끔/켬 + `max_depth` 3 · 4 · 5 + `auto_number_min_parts` 1 · 2)에서 합계가 가장 작은 조합을 표로 출력. 그 값을 `DEFAULT_RULES`에 넣고, 숫자(전/후 합계)를 PROGRESS에 적는다. 실사례: "못 쟀다".
- [x] **Step 5:** 커밋 `feat(parser): score paragraph rules against answers and pick defaults — 규칙 채점 틀`, 스텝 2를 `feat/v3`에 합침.

---

## 스텝 3 — `feat/v3-3-store`

### Task 3.1: 0016 · 새 표 · 업로드 · 다시 읽기 · 쪽 바꾸기

**Files:**
- Create: `backend/alembic/versions/0016_unified_paragraphs.py`, `backend/app/sop/paragraph_store.py`(쓰기 · 읽기), `backend/tests/test_paragraph_store.py`
- Modify: `backend/app/sop/models.py`(새 클래스 `DocLine` · `DocParagraph` · `LineTable` · `StructureEdit`, 옛 클래스 지움), `ingest.py`(두 쪽 `parse_document` → `write_parsed`), `documents.py`(쪽 바꾸기 = side만 + 그 문서 매핑 지움, 다시 읽기 두 쪽), `routers/documents.py`(`POST /documents/{id}/reread`가 `tobe-reread`를 대신, `impact`가 지울 매핑 · 조작 수), `constants.py`
- Delete: `asis.py` · `asis_groups.py` · `tobe_tree.py` · `tobe_reread*.py` · `tobe_live.py` · `tobe_places.py` · `tobe_structure.py` · `renumber.py`(쓰는 곳이 없으면) 와 그 시험 — 스텝 2가 옮긴 규칙 외에 남는 import가 없을 때
- 표 칸: 명세 §4.1 + `doc_paragraphs.label_kind`(str(14), CHECK ∈ LABEL_KINDS — Step No. 꼴을 label 글에서 다시 짐작하지 않으려고 더함). `structure_edits.id`는 `sqlite_autoincrement`.

**Interfaces — Produces:**
```python
async def write_parsed(session: AsyncSession, document_id: int, parsed: ParsedDocument) -> None
async def clear_document_structure(session: AsyncSession, document_id: int) -> int   # 지운 매핑 수
async def load_side(session: AsyncSession, bundle_id: int, side: str) -> list[DocumentParagraphs]
@dataclass class ParagraphView: id, document_id, order_index, level, label, label_kind, title, head_line_id, hidden, order_break: bool
@dataclass class LineView: id, paragraph_id, order_index, kind, lang, text, hidden, is_head: bool, ...
```
- 0016 지우는 것 · 남기는 것은 명세 §4.3 그대로. 씨앗 묶음(`is_seed`)은 행째 지운 뒤 칸을 버린다. downgrade는 `raise NotImplementedError("0016 clears document data")`.

- [x] **Step 1: 시험**
```python
def test_migration_0016_clears_documents_keeps_bundles()   # 0015 DB에 문서 · 매핑 · 씨앗 묶음 · 보통 묶음 · 묶음 기록 → upgrade 뒤 문서 0, 씨앗 묶음 0, 보통 묶음 · 기록 · 구성원 남음
def test_same_docx_both_sides_same_rows()                   # 같은 docx를 As-is · To-be로 업로드 → (text, hidden, paragraph order_index) 목록이 같음
def test_reread_rebuilds_and_clears_mappings()               # 매핑 · 조작 있는 문서 다시 읽기 → 매핑 0, structure_edits 0, impact가 미리 그 수를 냄
def test_move_side_keeps_lines_clears_mappings()
def test_head_is_first_visible_line()                         # Review Focus 2: 첫 줄 숨김 → head_line_id = 둘째 줄, 모두 숨김 → paragraph hidden True
# tests/test_invariants.py 에 더함:
def test_stored_paragraphs_contiguous_nonempty()             # 시드 · 시험 DB의 모든 문서: 줄 order_index 차례로 paragraph_id가 되돌아오지 않고 빈 문단 없음 (§4.1)
```
- [x] **Step 2:** FAIL → 구현 → `pytest tests/test_paragraph_store.py tests/test_migrations.py tests/test_documents_api.py -q` PASS.
- [x] **Step 3:** 커밋 `feat(store): store lines and paragraphs the same way for both sides — 두 쪽 같은 표 (0016)`.

### Task 3.2: 매핑 · 물려받기 · 읽기 API

**Files:** Modify `constants.py`(`MAPPING_SOURCE_KINDS = ("document", "paragraph", "line")`, `MAPPING_TARGET_KINDS = ("paragraph", "deleted", "na")`, origin에서 seed 뺌), `mapping_rules.py`(`Target.paragraph_id`), `mappings.py`, `schemas.py`, `routers/asis.py` · `routers/tobe.py` → `routers/paragraphs.py` 하나, `docs/architecture/api-contract.md`
**Interfaces — Produces:**
- `GET /bundles/{bundle_id}/paragraphs?side=asis|tobe` → `{revision, documents: [{id, side, doc_no, title, paragraphs: [ParagraphOut], lines: [LineOut]}]}` — 줄은 전부 싣는다(찾기는 화면에서). `ParagraphOut`에 `can_attach_up` · `can_send_down` · `can_start`(Task 4.1이 채움, 이 Task에선 칸만), `order_break`, `counts`.
- `GET /bundles/{bundle_id}/lines/{line_id}/sentence-cuts` (As-is 길 옮김).
- 매핑 쓰기 body의 `target: {kind: "paragraph", id}` · `source: {kind: "paragraph"|"line"|"document", id}`.
- [x] **Step 1: 시험** `test_resolve_targets_line_over_paragraph_over_document`, `test_target_paragraph_delete_cascades_mapping`, `test_hidden_paragraph_not_counted_in_progress`(Review Focus 2), `test_paragraphs_api_same_shape_both_sides`.
- [x] **Step 2:** FAIL → 구현 → `pytest tests/test_mapping_rules.py tests/test_mappings_api.py tests/test_paragraphs_api.py -q` PASS.
- [x] **Step 3:** 커밋 `feat(mappings): map paragraphs instead of groups and nodes — 매핑 대상은 문단`.

### Task 3.3: Excel · 바뀌지 않음 · Change summary

**Files:** Modify `export_rows.py` · `export.py` · `excel_export.py` · `unchanged.py` · `change_summary.py`(입력만), `paragraph_excel.py`(두 쪽 내려받기만, 되받기 지움)
**Interfaces — Produces:** `format_step_no(paragraph: StepParagraph, preceding: Sequence[StepParagraph]) -> str` — `StepParagraph`는 (label, label_kind, level, title). 규칙:
- clause → label(`6.1.2`) · chapter → `Chapter 3` · step → `Chapter 2, 2.1` · letter → `B (Chapter 2, 2.1)` · front_number → `1 (6.1.2)` · appendix · title → label
- none → 앞쪽 가장 가까운 label_kind ≠ none 문단의 Step No., 없으면 대표 줄 제목(사용자 결정 2026-12-10)
- As-is Step No. = label(빈 label은 빈칸)
- [x] **Step 1: 시험** (`tests/test_export_step_no.py` 고쳐 씀)
```python
def test_step_no_letter_under_step():        assert format_step_no(B, [ch2, s21]) == "B (Chapter 2, 2.1)"
def test_step_no_front_number():             assert format_step_no(one, [c612]) == "1 (6.1.2)"
def test_step_no_unnumbered_uses_above():    assert format_step_no(none_p, [c632]) == "6.3.2"
def test_step_no_unnumbered_first_uses_title(): assert format_step_no(none_p_titled("폐기 기록"), []) == "폐기 기록"
def test_rows_one_per_target_paragraph()     # 한 구간이 문단 둘로 가면 두 행 (G1 한 행 규칙 없음)
def test_unchanged_compares_target_paragraph_visible_lines_only()
```
- [x] **Step 2:** FAIL → 구현 → `pytest tests/test_export_*.py tests/test_unchanged_*.py tests/test_change_summary.py tests/test_paragraph_excel.py -q` PASS.
- [x] **Step 3:** 커밋 `feat(export): build Excel rows from paragraphs — Excel을 문단으로`.

### Task 3.4: 추천 · AI 순위 · Batch · 예시

**Files:** Modify `recommend.py` · `section_rank.py` · `ai/section_rank_job.py` · `ai/rank_rules.py` · `exact_match.py` · `examples.py` · `models.py`(`ai_suggestions.paragraph_id` · `ai_jobs.paragraph_ids` · `mapping_examples.paragraph_id` — 0016에 함께)
- 후보 = 보이는 To-be 문단 전부, 점수 글 = 대표 줄 두 번 + 문단 줄(§7). 색인 해시 = To-be 문서 · 추출 id + `structure_edits` id 목록 + 줄 id 최댓값. Batch = 문단 ↔ 문단, 글이 같고 하나뿐.
- [x] **Step 1: 시험** `test_candidates_are_visible_paragraphs`, `test_index_hash_changes_after_structure_edit`, `test_exact_match_paragraph_to_paragraph`, `test_hidden_paragraph_not_a_candidate`.
- [x] **Step 2:** FAIL → 구현 → `pytest tests/test_recommend_*.py tests/test_section_rank.py tests/test_ai_*.py tests/test_exact_match*.py tests/test_examples.py -q` PASS.
- [x] **Step 3:** 커밋 `feat(recommend): rank and batch-match paragraphs — 추천 · Batch를 문단으로`.

### Task 3.5: 남은 것 걷기 · 전체 초록

- [x] **Step 1:** `git grep -n -E "asis_groups|tobe_nodes|tobe_lines|asis_lines|AsisGroup|TobeNode|group_id|node_id" -- backend/app backend/scripts` → 0(`paragraph_id` · `line_id`로). 시드 `seed_v2_demo` · `seed_v2_showcase`는 업로드 길로만 짓게 고친다(장면 "구조 고침"은 스텝 6에서).
- [x] **Step 2:** `.venv/bin/python -m pytest tests/ -q -n auto` · `ruff` 초록. `test_invariants`에 `test_no_side_specific_structure_modules` — `app/sop/`에 `asis_*.py` · `tobe_*.py` 이름이 `asis_lines.py` · `asis_spans.py` 말고 없다.
- [x] **Step 3:** 커밋 · 스텝 3 검토(diff 전체, 하위 에이전트 opus 검토 하나) · `feat/v3`에 합침.

---

## 스텝 4 — `feat/v3-4-paragraph-edits`

### Task 4.1: 판정 · 조작 엔진

**Files:** Create `backend/app/sop/paragraph_edit.py`, `backend/tests/test_paragraph_edit.py` · Modify `routers/paragraphs.py`, `app/sop/line_hide.py` 지움(판정 없어짐 — §10), `frontend/src/lib/i18n-messages.ts`(거절 코드 문구), `rules/`·루트 CLAUDE.md 체크리스트 줄(`line_hide` → `paragraph_edit`)
**Interfaces — Produces:**
```python
EDIT_OPS = ("new_paragraph", "attach_up", "send_down", "hide", "show", "split_line", "join_next", "read_table")
def can_start_paragraph(lines: Sequence[LineRef], line_ids: Sequence[int]) -> bool     # 첫 줄이 대표가 아니고 한 문단 안
def can_attach_up(paragraphs, lines, line_ids) -> bool                                 # 문서 첫 문단이 아님, 한 문단 안
def can_send_down(paragraphs, lines, line_ids) -> bool                                 # 문서 끝 문단이 아님, 한 문단 안
async def apply_edit(session, bundle_id: int, actor: str, request: EditRequest) -> EditResult
@dataclass class EditRequest: op: str; document_id: int; line_ids: list[int]; base_revision: int; confirm: bool = False; payload: dict = {}
@dataclass class EditResult: applied: bool; revision: int; edit_id: int | None; mappings_removed: int
```
- `POST /bundles/{bundle_id}/paragraph-edits` body = EditRequest. 거절 코드: `paragraph_edit_first` · `paragraph_edit_last` · `paragraph_edit_head` · `paragraph_edit_span`(여러 문단에 걸친 범위는 hide · show만).
- 문단 행 메뉴는 L = 대표 줄로 같은 op를 보낸다(별도 op 없음).
- 줄 손질 `split_line` · `join_next` · `read_table`은 지금 `asis_edit.py`의 해당 길을 옮긴다(틀 표 제외). 다 옮기면 `asis_edit.py` 지움.
- [x] **Step 1: 시험**
```python
def test_new_paragraph_moves_rest_to_new_paragraph()      # P=[a,b,c,d], L=c → P=[a,b], Q=[c,d], Q 매핑 없음, P 매핑 그대로
def test_attach_up_moves_top_lines_and_reheads()          # L=b → O 끝에 [a,b], P=[c,d], P.label = read_paragraph_head(c)
def test_attach_up_whole_paragraph_needs_confirm()        # L=d → P 지워짐: confirm 없으면 applied False, mappings_removed = P로 간 매핑 + P가 원천인 매핑
def test_attach_up_counts_incoming_as_is_mappings()       # Review Focus 3: To-be P로 간 As-is 매핑 2 → 확인 수 2
def test_send_down_reheads_next()                          # L=c → R 머리에 [c,d], R 대표 = c
def test_hide_all_lines_hides_paragraph_keeps_mappings()  # Review Focus 2
def test_attach_up_into_hidden_paragraph_allowed()
def test_span_across_paragraphs_only_hide()               # 두 문단에 걸친 범위 attach_up → 422 paragraph_edit_span
def test_same_ops_on_asis_and_tobe_documents()            # 같은 docx 두 쪽에 같은 op 차례 → 같은 결과
```
- [x] **Step 2:** FAIL → 구현 → `pytest tests/test_paragraph_edit.py tests/test_invariants.py -q` PASS.
- [x] **Step 3:** 커밋 `feat(edit): four paragraph operations on both sides — 문단 조작 넷`.

### Task 4.2: 되돌리기 · 동시 쓰기

**Files:** Modify `paragraph_edit.py`, `routers/paragraphs.py` · Test `tests/test_paragraph_edit_undo.py`
**Interfaces:** `POST /bundles/{bundle_id}/paragraph-edits/undo` body `{document_id, base_revision}` → EditResult. 쓰기 꼴 K1(잠금 → revision 대조 → 문서 마지막 조작 id 대조 → 기록 → revision+1 → `bundle_events` 한 줄 → 예시 새로 고침). 지운 매핑은 `structure_edits.payload` 스냅숏에서 제 id로 되살림.
- [x] **Step 1: 시험** `test_undo_restores_lines_paragraphs_and_mappings`, `test_undo_after_other_users_edit_conflicts`(409 `undo_conflict`), `test_stale_revision_conflicts`(409 `revision_conflict`, Review Focus 1), `test_undo_after_reread_nothing_to_undo`(409 `nothing_to_undo`, Review Focus 4).
- [x] **Step 2:** FAIL → 구현 → PASS. 전체 pytest · ruff 초록.
- [x] **Step 3:** 커밋 `feat(edit): undo paragraph edits per document — 문단 조작 되돌리기`, 스텝 4 검토 · 합침.

---

## 스텝 5 — `feat/v3-5-assign`

### Task 5.1: 공용 문단 나무 · 메뉴

**Files:**
- Create: `frontend/src/components/assign/paragraph-tree.tsx`(두 기둥 공용: 문서 머리 · 문단 행 · 줄 행), `paragraph-menu.tsx`(메뉴 칸 `Paragraph`, 항목은 응답 `can_*`로 켜고 끔), `frontend/src/lib/api-paragraphs.ts`, `frontend/src/lib/paragraph-model.ts`(+ `.test.ts`)
- Modify: `assign-board.tsx` · `assign-columns.tsx` · `assign-model.ts` · `assign-keys.ts`(Ctrl+Z → `/paragraph-edits/undo`), `tree-search.ts`(두 쪽 화면 찾기), `line-visibility-item.tsx`(문단 숨기기도), `i18n-messages.ts`, `source-rules.test.ts`(옛 부품 이름 금지 규칙)
- Delete: `asis-tree.tsx` · `tobe-tree.tsx` · `asis-edit-tools.tsx` · `asis-edit-dialogs.tsx` · `tobe-edit-tools.tsx` · `tobe-edit-dialogs.tsx` · `asis-notice.tsx` · `api-asis-edit.ts` · `api-tobe-edit.ts` · `asis-edit-model.ts`와 시험들
- 쪽마다 다른 것은 고르기 뜻(As-is 커서 / To-be 보낼 곳)과 보내기 메뉴 칸(Assign · Also · Deleted · N/A · Unassign)뿐. 문단 행 = label + 제목 + 칩, 펼치면 대표 줄을 뺀 줄. ⚠ 번호 튐은 문단 머리 툴팁만. 확인 창 하나(`매핑 n개가 지워집니다`).
- [x] **Step 1: 시험**(vitest) `paragraph-model.test.ts`: `menuItemsFor(line, side)`가 두 쪽 같은 항목 목록, `can_attach_up=false`면 그 항목 disabled, 문단 행은 `New paragraph here` disabled. `source-rules.test.ts`: `components/assign`에 `asis-tree` · `tobe-tree` · `*-edit-tools` 파일이 없고 `can_hide` 화면 계산이 없다.
- [x] **Step 2:** FAIL → 구현 → `npm run lint && npx tsc --noEmit -p tsconfig.json && npx vitest run` 초록, `npm run build` 경고 0.
- [x] **Step 3:** 스모크 `frontend/scripts/smoke/assign.mjs`를 새 메뉴로 고쳐 쓴다 — 단계: 두 쪽 줄 메뉴 항목이 같다, 여기서 새 문단 → 행이 하나 늘고 대표가 그 줄, 위에 붙이기로 문단이 지워질 때 확인 창이 수를 보이고 취소하면 그대로, Ctrl+Z로 돌아옴, 숨기기 → H 눌러 흐리게 보임. `QUIET=1 ONLY="assign:" node scripts/pw-smoke-sop.mjs` 초록(기대값을 낮추지 않는다 — 없어진 기능의 단계만 지우고 커밋 메시지에 적음).
- [x] **Step 4:** 설명서 Assign 조작 절을 고쳐 쓴다. 커밋 `feat(assign): one paragraph tree and menu for both columns — Assign 두 기둥 한 부품`, 스텝 5 검토 · 합침.

---

## 스텝 6 — `feat/v3-6-docs-export`

### Task 6.1: Documents · 바닥 시트 · 시드 · 설명서

**Files:** Modify `frontend/src/components/documents/*`(다시 읽기 두 쪽 · 문단 Excel 내려받기 두 쪽 · `suspicious_section_number` 꼬리표 지움 · 확인 창에 지울 매핑 · 조작 수), `api-documents.ts`, `bottom-sheet.tsx` · `bottom-sheet-model.ts`(문단 탭 두 쪽 같은 꼴), `preview-*` · `original-pane.tsx` · `tobe-preview-pane.tsx`(줄 `xml_path`로 칠하기 — `tobe-places` 지움), `backend/scripts/seed_v2_showcase.py`(구조 고침 장면 → 문단 조작 장면), `frontend/scripts/smoke/documents.mjs` · `export.mjs`, `user-manual.md`(Documents 다시 읽기 · 문단 Excel · Export Step No.)
- [x] **Step 1: 시험** vitest `document-model.test.ts`: 두 쪽 행 단추 목록이 같다(`reread` · `paragraph-excel` · `original` · `delete`). pytest `test_seed_v2_showcase`: 장면 숫자에 `structure_edits` > 0.
- [x] **Step 2:** FAIL → 구현 → 단위 시험 · lint · tsc · build 초록.
- [x] **Step 3:** 스모크 `ONLY="documents:,export:"` 초록.
- [x] **Step 4:** 커밋 `feat(documents): same document actions on both sides — 문서 단추 두 쪽 같게`, 합침.

---

## 스텝 7 — `feat/v3` → `dev` (v3.0.0 → v2.3.27)

- [x] **Step 1:** `/release`의 MAJOR 항목대로 `frontend`에서 `npm version major --no-git-tag-version`, CHANGELOG `## Unreleased (dev)` 아래 `v3.0.0 — 날짜`와 **배포 메모(굵게): 0016이 문서 · 매핑 · 씨앗 묶음을 지운다, 운영 배포 직전 사용자 확인 · 백업**.
- [x] **Step 2:** 전체: pytest `-n auto` · ruff · vitest · lint · tsc · build, `FULL=1 node scripts/pw-smoke-sop.mjs` + 감사 넷(layout · overlap · contrast · manual-shots) 초록.
- [x] **Step 3:** 제품 명세 `2026-12-03-sop-mapping-v2-design.md` §2.3에 이 설계의 결정을 한 절로 옮기고, 루트 · 폴더 CLAUDE.md와 `docs/architecture/backend.md` · `frontend.md`의 바뀐 절, `docs/qa/feature-map.md`, `docs/deploy/v2-reset.md` 옆에 0016 안내, `docs/qa/`에 실사례 고친 수 db-viewer 조회문(`structure_edits`를 문서 · op로 센 수 — §5.3).
- [x] **Step 4:** `dev`에 합쳐 origin에 푸시. :4444 배포 · 실사례 확인 · 운영 배포는 사용자가 GitLab에서(0016 비우기 확인 포함).

---

## 구현 뒤 바뀐 것 (2026-12-10)

- **버전**: v3.0.0으로 합친 뒤 사용자가 MAJOR가 부담스럽다고 해 **v2.3.27**(운영에 안 나간 v2.3.x의 다음 PATCH)로 바꿨다.
- **스텝 5 검토**: 문단 행 메뉴의 붙이기 · 보내기 · 숨기기는 문단 통째로(서버 `can_*`도 그 범위), To-be 줄도 한 번 눌러 고르고 Shift 범위로 메뉴를 씀(보낼 곳 그대로), 여럿 고른 문단은 숨기기 · 보이기만, 조작으로 지운 문단의 커서는 받은 문단으로, 행 memo 고침(키 한 번에 두 나무가 다시 그려지던 것), 표 손잡이 · ⚠ 앞 번호는 서버 값(`head_line_id` · `order_break_from`).
- **스텝 6**: 아이콘 이름을 `/paragraphs`가 싣는다(빠져 칩이 `?`로 남았다). 감사 · 설명서 그림 스크립트도 문단 id로. 스모크 기대값은 낮추지 않고 새 모델 뜻으로 바꿈(뺀 것은 없어진 기능의 둘 — 커밋 본문).
- **검증**: pytest 1824 · vitest 1266 · build 경고 0, FULL 스모크 648, 감사 넷 초록. 실사례 정확도는 못 쟀다.
- **남은 것**: :4444에서 실사례로 써 보며 사용성 다듬기(사용자), 자식 문단이 있는 문단의 줄 여는 점(사용자 확인 대기), 운영 배포는 `docs/deploy/v3-0016.md`대로 확인 · 백업 뒤 사용자가.
