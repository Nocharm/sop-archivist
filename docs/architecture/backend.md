# backend 코드 구조 상세

> [`backend/CLAUDE.md`](../../backend/CLAUDE.md)가 줄여 싣는 내용의 원문이다(살아 있는 문서). 이 문서가 설명하는 구조(모듈·흐름·규칙이 사는 자리)가 바뀌면 `backend/CLAUDE.md`와 함께 같은 커밋에서 고친다. 경로 표기는 `backend/CLAUDE.md`와 같다 — `app/…`·`tests/…`·`alembic/…`은 `backend/` 아래, `scripts/db-backup.sh`·`docs/…`·`rules/…`는 저장소 루트.
>
> v2(섹션 매핑, 제품 명세 `docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md`)는 모듈마다 표와 서비스를 더해 간다. 이 문서는 **지금 있는 것**만 싣고, 모듈이 더한 것은 그 모듈이 절을 더한다. 옛 v1(문장 잇기 · 검토)의 구조는 태그 `v1-final`의 이 문서에 있다.

## 1. 기동과 라우터 — `app/main.py`

- lifespan 차례: 타이밍 로그 설정 → `db.run_migrations`(스레드) → (dev 모드만) dev 디렉터리 시드 → 끊긴 AI 작업 회수(`ai.runner.requeue_running_jobs`, AI가 꺼져 있어도) → HR 동기화 스케줄러(HR이 설정됐고 주기가 0보다 클 때) → AI 작업 실행기(`run_ai_worker`, `AI_ENABLED`와 `AI_SECTION_RANK_ENABLED`가 함께 참일 때만 — `ai.runner.is_section_rank_on`).
- `db.run_migrations`는 `upgrade head` 전에 **옛 v1 DB인지** 본다(`read_schema_state` → `SchemaState.is_v1`): `alembic_version`에 리비전이 찍혀 있고, v1에만 있던 표(`V1_MARKER_TABLE = "unit_decisions"`)가 있거나 v2 기준선의 표(`V2_MARKER_TABLE = "bundles"`)가 없으면 v1이다 → `OldSchemaError`. lifespan은 `old v1 schema found (revision <값>); wipe the database first — docs/deploy/v2-reset.md` 한 줄을 남기고 기동을 멈춘다(DB에는 손대지 않는다). 빈 DB와 v2 DB는 그대로 올린다.
  - **리비전 번호로는 가리지 않는다.** v2 번호(`0001`~)가 옛 번호(`0001`~`0043`)와 겹치고, v2 DB의 리비전이 이 코드보다 앞선 경우(이미지를 되돌림)를 v1으로 읽으면 "DB를 비우라"는 틀린 안내가 나간다 — 그런 DB는 Alembic이 제 오류(`Can't locate revision`)로 멈추게 둔다.
  - 두 표 이름은 가드의 근거다 — v2에 `unit_decisions`라는 표를 만들지 않고 `bundles` 표의 이름을 바꾸지 않는다.
- 라우터는 `app/routers/`: `auth`·`me`·`directory`·`access`·`admin`과 묶음 `bundles`(`/api/bundles`) · 문서 `documents`(`/api/bundles/{id}/documents` · `/api/documents/{id}`) · As-is `asis`(`/api/bundles/{id}/asis`) · To-be 섹션 나무 `tobe`(`/api/bundles/{id}/tobe` · `/api/tobe-nodes/{id}/lines`) · 매핑 `mappings`(`/api/bundles/{id}/mappings` · `/api/justification-phrases`) · 섹션 추천 `recommend`(`/api/bundles/{id}/recommendations` — AI 보조 순위가 켜져 있으면 작업 행을 쌓아 커밋한다) · 결과 Excel `export`(`/api/bundles/{id}/export/preview` · `/export.xlsx`) · 공장 · 기기 `axis`(`/api/axis-values` · `/api/admin/axis-values`) · 공식 템플릿 `templates`(`/api/admin/templates`) · AI 작업 목록 `ai_jobs`(`/api/ai/jobs/recent`) · 참고 매핑표 Seed · 추천 점검 `seeds`(`/api/admin/seeds` · `/api/admin/eval`). `GET /api/health`.
- AI 작업 실행기는 단일 워커 전제다(Dockerfile에 `--workers` 금지) — 꺼낼 때 겨루지 않는다(6절). 추천 작업 쌓기의 묶음 잠금(`recommend._get_schedule_lock`)도 프로세스 안이다.
- 422 응답 본문에는 `type`·`loc`·`msg`만 싣는다(요청 원문을 응답과 로그로 되돌리지 않는다).

## 2. 인증 — `app/auth.py`

- Keycloak은 서명·issuer에 더해 `azp == KEYCLOAK_CLIENT_ID`까지 검사한다(같은 realm의 다른 앱 토큰 거부, 빈 값이면 전부 거부).
- dev는 `X-Dev-User` 헤더 신뢰(서버에서 쓰면 안 됨).

## 3. 권한 — `app/access/`(권한 판정 단일 소스)

- `catalog.py` `PERMISSIONS`(권한 키는 코드가 정의, 7개): `permission.manage` · `directory.sync` · `ai.admin` · `system.view` · `bundle.create` · `bundle.admin` · `reference.manage`. 프런트 `lib/access.ts`와 같은 값 · 같은 차례. 카탈로그에서 뺀 키는 저장된 역할 · 부여에서 조용히 버려진다.
- `resolve.py` `get_effective_access`(개인 부여 ∪ 소속 부서 체인 부여, 역할은 권한으로 펼침, 퇴직자 무권한, `APP_SYSADMINS`는 전권, dev 모드는 `DEV_ENFORCE_PERMISSIONS`가 꺼져 있으면 모두 전권).
- `deps.py` `require_permission("<key>")`(라우터 의존성, 모르는 키는 import 때 `ValueError`).
- `sources.py`(권한 출처 응답 `SourceOut`·대상 이름 조회 — `/api/me`의 `sources`와 유효 권한 조회가 공유).
- `POST /api/access/grants/batch`(`{add, remove}` 각 200건까지, 회수 먼저·추가 나중을 한 트랜잭션으로, 항목마다 변경 기록) — 이미 있거나 없는 항목은 거절하지 않고 `skipped`·`unknown`·`missing`으로 돌려준다.
- `GET /api/access/audit?before=<기록 id>`는 그 기록보다 먼저 남은 것만 준다 — 시각이 같은 기록이 빠지지 않게 (시각, id)로 끊고, 기준 기록이 없으면 404.
- `require_permission`·`/api/me`·관리 화면의 유효 권한 조회·묶음의 `bundle.admin` 판정(`sop/membership.py`)과 목록 거름(`sop/bundles.py`)이 모두 `get_effective_access` 하나를 부른다 — 판정을 다른 곳에 새로 쓰지 않는다.
- 부여는 더하기만 있고 부서 부여는 하위 부서까지 내려간다. 대상은 FK 없이 두어 개편으로 사라진 부서·사람의 부여도 지우지 않고 `subject_missing`으로 보인다.
- 사내 AI로 부여 읽기 `grant_ai.py`(`POST /api/access/grants/ai-read`): 프롬프트는 `access/prompt.grant.md` 파일 하나(버전 표 없음), LLM 경계는 `sop/ai/llm.py`. 요청 안의 동기 호출이고 아무것도 쓰지 않는다 — 반영은 화면이 `/grants/batch`로 한다.

## 4. HR — `app/hr/`·`app/orgchart.py`

- `app/hr/`: HR 웹훅(`client`)·동기화 가드 3종(건수 정합·빈 피드·삭제 상한)·`source="hr"` 행만 지움(`service`)·내장 스케줄러(`scheduler`)·회차 기록(`history`).
- `app/orgchart.py`: 부서 체인 해석.

## 5. 섹션 매핑 코어 — `app/sop/`

AI 없이 사람이 끝까지 가는 결정적 경로다. **원문 글자는 앱 로그에 남기지 않는다.**

### 5.1 코드 값 · 표

- `constants.py`: `MEMBER_ROLES = ("owner", "editor")`, `OUTPUT_LANGS = ("ko", "en")`, 문서의 `DOC_SIDES = ("asis", "tobe")` · `DOC_KINDS = ("SOP", "WI", "other")` · `DOC_STATUSES = ("ready", "rejected", "failed")`와 추출 · 쪼개기가 쓰는 값(`LANGUAGE_LAYOUTS` · `BLOCK_PARTS` · `BLOCK_KINDS` · `MAX_PAIR_SIDE` · `BULLET_SYMBOLS`), As-is 줄의 `ASIS_LINE_KINDS` · `LINE_LANGS` · `NUMBER_SOURCES` · `TABLE_READ_AS` · `FRONT_KEY` · `OUTSIDE_FLOW_PARTS`, As-is 손질의 `ASIS_EDIT_OPS` · `GROUP_KEY_MAX`, To-be 나무의 `TOBE_LEVELS` · `TOBE_LINE_KINDS`. DB CHECK · 검증 · 화면이 이 튜플을 단일 소스로 쓴다.
- `models.py`(Alembic `0001`):
  - `bundles` — `id`, `code`(유일, `BND-0001` 꼴 — `bundle_code.format_bundle_code(id)`), `title`, `output_lang`(CHECK `ko`·`en`), `default_justification`, `is_seed`, `revision`, `created_by`, `created_at`, `updated_at`.
  - `bundle_members` — PK(`bundle_id` FK CASCADE, `login_id`), `role`(CHECK `owner`·`editor`), `added_by`, `added_at`.
  - `bundle_events` — `id`, `bundle_id` FK CASCADE, `kind`, `actor`, `at`, `payload`(JSON, 원문 글 없이 ID와 대상만).
- `models.py`(Alembic `0002`, 문서 · 추출):
  - `documents` — `bundle_id` FK CASCADE, `side`(CHECK `DOC_SIDES`), `kind`(CHECK `DOC_KINDS`), `doc_no` · `version` · `title`, `file_name` · `size_bytes` · `sha256`, `status`(CHECK `DOC_STATUSES`), `reject_code`(ready면 NULL), `warnings`(JSON `[{kind, detail}]` — 화면 칩), `lang_layout`(CHECK `LANGUAGE_LAYOUTS`, 읽지 못하면 NULL), `uploaded_by` · `uploaded_at`. 유일 (`bundle_id`, `side`, `sha256`).
  - `document_files` — PK `document_id` FK CASCADE, `content`(원본 바이트, ready만).
  - `extractions` — `document_id` FK CASCADE, `extractor_version`, `aux_status` · `aux_detail`(보조 변환), `warnings`(추출기 경고 전부 `[{kind, block_seq, detail}]` — 병합 칸 · 자동 번호 · 누락 의심 등).
  - `doc_tables` — `extraction_id` FK CASCADE, `table_index`, `parent_table_id`(자기 FK CASCADE), `part` · `xml_path` · `n_rows` · `n_cols` · `signals`.
  - `blocks` — `extraction_id` FK CASCADE, `seq`(유일 (`extraction_id`, `seq`)), `ExtractedBlock`의 칸 그대로(`table_id`는 `doc_tables` FK CASCADE).
  - `doc_images` — `document_id` FK CASCADE, `block_seq`, `image_part`, `md5`(색인 — 아이콘 종류의 열쇠), `cx` · `cy`(EMU), `content_type`. 그림 블록마다 한 행, 도형 그림은 없다. 아이콘 판정은 하지 않는다(N06 `is_icon_size`).
- `models.py`(Alembic `0003`, As-is 줄 · 번호 묶음):
  - `asis_lines` — `document_id` FK CASCADE, `order_index`(문서 안 차례), `part`(첫 블록의 부분, CHECK `BLOCK_PARTS`), `kind`(CHECK `ASIS_LINE_KINDS`), `lang`(CHECK `LINE_LANGS`), `text`(번호 포함 원문), `number` · `number_hidden_len` · `number_source`(CHECK `NUMBER_SOURCES`), `group_id`(`asis_groups` FK SET NULL, 잡음 · 머리말 · 꼬리말 · 각주 · 미주 줄은 NULL), `is_noise` · `noise_kind`(CHECK `NOISE_KINDS`), `is_ref`(Reference 절 아래 참조 줄 — 언어는 그대로), `block_seq` · `xml_path`(첫 블록), `table_index` · `row_index` · `col_index`, `icon_tokens`(JSON `[{at, md5}]` — 아이콘(`is_icon_size`)만, 이름은 읽을 때 싣는다), `spans`(JSON `[[블록 seq, 시작, 끝], …]`), `opener`(이 줄이 여는 열쇠).
  - `asis_groups` — `document_id` FK CASCADE, `key`(유일 (`document_id`, `key`)), `order_index`, `heading_line_id`(FK 없음 — 줄 ↔ 묶음 고리를 만들지 않는다), `n_content_lines`.
  - `asis_tables` — `document_id` FK CASCADE, `table_index`(유일 (`document_id`, `table_index`)), `parent_index` · `depth` · `n_rows` · `n_cols`, `read_as` · `read_as_auto`(CHECK `TABLE_READ_AS`).
- `models.py`(Alembic `0004`, To-be 섹션 나무):
  - `tobe_nodes` — `document_id` FK CASCADE, `parent_id`(자기 FK CASCADE), `path`(유일 (`document_id`, `path`) — `ch2/2.1/B` · `6.1.2` · `part:docinfo`, 같은 언어에 두 번이면 `#2`), `level`(CHECK `TOBE_LEVELS` = `chapter` · `step` · `line` · `clause` · `part`), `label`, `number_parts`(JSON), `title_ko` · `title_en`, `order_index`(나무 차례), `is_section`.
  - `tobe_lines` — `node_id` FK CASCADE, `lang`(CHECK `ko` · `en` — 줄이 든 세트의 언어), `kind`(CHECK `TOBE_LINE_KINDS` = `sentence` · `cell` · `heading` · `figure` · `caption` · `key_point`), `text`, `order_index`(문서 안 차례, 마디를 가로질러 하나), `block_seq`, `icon_tokens`(JSON `[{at, md5}]` — 글 줄은 아이콘만, 그림 줄은 at 0인 큰 그림 자리).
- `models.py`(Alembic `0005`, 매핑 · 사유 목록):
  - `mappings` — `bundle_id` FK CASCADE, `source_kind`(CHECK `MAPPING_SOURCE_KINDS` = `document` · `group` · `line`) · `source_id`(FK 없음 — 그 대상을 지우는 서비스가 매핑도 지운다), `target_kind`(CHECK `MAPPING_TARGET_KINDS` = `node` · `deleted` · `na`) · `target_node_id`(`tobe_nodes` FK CASCADE), `position`, `justification_extra`, `change_summary` · `unchanged_override`(CHECK `UNCHANGED_OVERRIDES`, "바뀌지 않음" 모듈이 쓴다), `origin`(CHECK `MAPPING_ORIGINS`), `created_by` · `created_at` · `updated_by` · `updated_at`. CHECK `target_node`(node이면 마디가 있고 아니면 없다). 유일 (`bundle_id`, `source_kind`, `source_id`, `target_kind`, `target_node_id`)와 마디 없는 행의 부분 유일 색인 `uq_mappings_source_without_node`(NULL은 유일 제약에서 서로 다른 값이라 Deleted · N/A 행을 대상마다 하나로 막는다). `sqlite_autoincrement`(지운 id를 다시 쓰지 않는다 — 되돌리기가 제 id로 되살린다).
  - `justification_phrases` — `text`(유일, 빈 글자를 접은 꼴), `lang`(CHECK `ko` · `en`), `use_count`, `last_used_at`(색인), `created_by`, `active`.
- `models.py`(Alembic `0008`, 아이콘 사전 — 5.13): `icon_kinds`(PK `md5`, `name_ko` · `name_en`, `origin` CHECK `template` · `admin`, `status` CHECK `candidate` · `active` · `dismissed`(색인), `sample`(그림 바이트 64KB 이하, 미뤄 읽음), `content_type`, `created_by` · `created_at`) · `bundle_icon_names`(PK (`bundle_id` FK CASCADE, `md5` 색인), `name_ko` · `name_en`, `named_by` · `named_at`).
- `models.py`(Alembic `0009`, As-is 손질):
  - `asis_lines`에 열 넷 — `key_start`(NULL = 자동, `""` = 여기서 묶음을 열지 않음, 글 = 이 열쇠로 묶음을 엶) · `key_pin`(이 줄만 이 묶음에) · `break_dismissed`(차례 튐 ⚠를 껐다) · `edited_from`(JSON, 나누거나 붙인 줄의 원래 줄 id 목록).
  - `asis_edits` — `document_id` FK CASCADE, `actor`, `created_at`, `op`(CHECK `ASIS_EDIT_OPS` = `key_start` · `key_pin` · `reset` · `split` · `join` · `lang` · `noise` · `read_as` · `excel_import` · `dismiss`), `payload`(JSON — 줄 id와 바꾸기 전 값, 매핑 이동. 원문 글 없음). `sqlite_autoincrement`(문서의 마지막 id가 그 문서 쓰기의 `base_edit_id`이고 문단 Excel의 대조 값이라 지운 id를 다시 쓰지 않는다).
- `models.py`(Alembic `0010`, AI 보조 순위 — 6절): `ai_jobs`(`bundle_id` FK CASCADE, `kind` CHECK `AI_JOB_KINDS` = `section_rank`, `status` CHECK `AI_JOB_STATUSES`, `group_ids` · `payload` JSON, `attempts`, `error`(정해진 짧은 코드), `requested_by`, `request_id`(색인), `priority`(작을수록 먼저 — `AI_PRIORITY_USER` 1 · `AI_PRIORITY_BACKGROUND` 5 · 추천 점검 `AI_PRIORITY_EVAL` 9, 칸에 CHECK가 없어 값만 더했다), `background`, `created_at` · `started_at` · `finished_at`, 색인 (`status`, `priority`, `id`) · (`bundle_id`, `finished_at`)) · `ai_suggestions`(`bundle_id` FK CASCADE, `group_id` 유일 · `asis_groups` FK CASCADE, `job_id` FK SET NULL, `ranking` JSON 마디 id 3개까지, `deleted_likely`, `input_hash`, `created_at`) · `mapping_examples`(`source` CHECK `bundle` · `seed`, `bundle_id` FK CASCADE, `group_id`(색인, FK 없음), `lang`, `asis_text`(1,000자), `target_kind`, `tobe_kind`(NULL 또는 `DOC_KINDS`), `tobe_label` · `tobe_title` · `tobe_head`(300자), `created_at`).
- `models.py`(Alembic `0011`, 참고 매핑표 Seed · 추천 점검 — 5.14절): `seed_imports`(`bundle_id` FK CASCADE, `file_name`, `sha256`, `layout` JSON(머리 줄 · 역할 → 열 글자), 줄 수 `rows` · `matched` · `deleted` · `na` · `unmatched_doc` · `unmatched_asis` · `unmatched_tobe` · `relaxed`, `imported_by` · `imported_at` — 파일 · 못 맞춘 줄 목록은 남기지 않는다) · `eval_runs`(`bundle_id` FK CASCADE, `kind` CHECK `EVAL_KINDS` = `text` · `ai`, `n` · `top1` · `top3` · `doc1`, `started_at` · `finished_at`(AI 칸이 돌고 있으면 NULL), `run_by` — 숫자만) · `mappings.seed_line_label`(0~40자, 기본 빈 글 — Seed가 섹션으로 올린 줄 글자, 2단계 N15가 읽는다). `ai_jobs.kind` CHECK에 `rank_eval`을 더했다.
- `models.py`(Alembic `0012`, B2): `seed_clears`(`bundle_id` FK CASCADE, `source_kind` CHECK `MAPPING_SOURCE_KINDS`, `source_id` — FK 없음, 유일 (묶음, 종류, id), `cleared_by` · `cleared_at`) — Seed 묶음에서 사람이 `clear`로 지운 As-is 대상. 다시 가져오기가 사람 행이 있는 대상처럼 건너뛴다(5.14). 매핑처럼 대상을 지우는 서비스(`mappings.delete_document_mappings` · `delete_source_mappings`)가 함께 지운다.
- 앱 공통 표 10개는 `app/models.py`: `employees` · `departments` · `batch_job_runs` · `hr_sync_runs` · `roles` · `role_permissions` · `access_grants` · `access_audit_events` · `login_records` · `ai_usage_events`.

### 5.2 묶음 — `bundles.py` · `membership.py` · `events.py` · `routers/bundles.py`

- `membership.require_bundle_role(*roles, admin=False)`: 순서는 계정 활성(403 `inactive_account`) → 구성원(404 `bundle_not_found`) → 역할(403 `role_required`). 구성원이 아니면 있는 묶음도 없는 묶음과 같은 404다. `admin=True`면 `bundle.admin`을 가진 사람은 구성원이 아니어도 지난다(읽기 · 삭제 길만 그렇게 연다).
- `bundles.py`: 목록(`list_visible_bundles` — 내가 구성원인 묶음, `bundle.admin`이면 전부, Seed 묶음은 `reference.manage`에게만), 응답 짓기(`build_bundle_out`), 만들기(`create_bundle` — 만든 사람이 `owner`, 코드는 id가 정해진 뒤 같은 트랜잭션에서 채운다), 고치기(`update_bundle`), 구성원(`put_member` — 더하기 · 역할 바꾸기, `remove_member`. 묶음을 열 수 있는 owner — 활성 직원 — 가 하나는 남아야 한다: `_has_other_active_owner`, 아니면 409 `last_owner`. owner 혼자 남은 사람이 퇴직하는 경우는 막지 못한다 — `bundle.admin`이 지우거나 관리자가 손본다). 커밋은 라우터가 한다.
- **쓰기의 꼴**: `lock_bundle`(Postgres `FOR UPDATE`, sqlite는 다시 읽기만) → `errors.check_revision("bundle", …)`(다르면 409 `revision_conflict`, `conflicts=[{entity, id, current_revision}]`) → 바꾸기 → `bundle.revision += 1` → `events.record_event(kind, payload)`. 묶음 아래에 표를 더하는 모듈도 같은 꼴로 쓴다(여럿이 함께 고쳐도 서로 덮어쓰지 않게 — 제품 명세 §3 G18, 착수 결정 K1).
- 기록 종류(지금): `bundle.create` · `bundle.update`(`fields`: 바뀐 칸 이름) · `member.add` · `member.role` · `member.remove`.
- `load_bundle_counts`: 목록과 개요의 문서 수 · 배정 진행. 문서 표와 매핑 표가 생기기 전이라 모두 0이다 — 그 표를 만드는 모듈이 여기에 채운다(묶음 여럿을 질의 하나씩으로).
- API의 꼴과 거절 코드는 `docs/architecture/api-contract.md`.

### 5.3 문서 — `ingest.py` · `documents.py` · `routers/documents.py`

- `ingest.ingest_upload`(v1 흐름을 옮김): 파일 이름 검사(422) → sha256 겹침(같은 묶음 **같은 쪽**, 409 `duplicate_document`) → `session.rollback()`으로 DB 연결을 놓고 → `_extract`(크기 `too_large` · 확장자 `unsupported_file_type`은 자식 없이, 나머지는 `_parse_slots`(동시 2) 안에서 `extract/worker.extract_in_subprocess` — 메인 · 보조 자식, 한도 `build_limits()`) → 누락 대조(`find_missing_text`, 스레드) → `_analyze`(언어 배치와 As-is 줄 셈, 스레드 — DB 연결을 잡기 전) → 묶음을 잠그고 겹침을 다시 본 뒤 `Document`(거절 · 실패도 행) · `DocumentFile` · `Extraction` · `DocTable` · `Block` · `DocImage`와 As-is면 줄 · 묶음 · 표 읽기(`asis.write_asis_build`), To-be면 섹션 나무(`tobe.write_tobe_tree` → 5.6)를 한 트랜잭션으로 쓴다 → `revision + 1` → `document.upload` 기록. 업로드는 요청의 `revision`을 받지 않는다(더하기만 하는 쓰기, `IngestResult.bundle_revision`을 돌려준다).
  - 문서 정보의 첫 값: 번호 · 판 · 제목은 `filename.parse_file_name`이 먼저, 비면 `doc_meta.detect_header_fields`. 종류는 To-be면 `template_rules.guess_doc_kind`(파일 이름의 WI 번호, 아니면 템플릿 점수 견주기, 5.11), As-is면 `read_kind_from_file_name`(파일 이름의 `WI-` · `SOP-`). 템플릿 사실(`template_facts`)과 점수(`template_score`)도 이 행에 함께 쓴다. 언어 배치는 `detect_language_layout`(쪼개기 규칙 2, 스레드).
  - 문서 경고(`documents.warnings`): 추출기의 `tracked_changes_accepted`와 `find_output_language_warning`(출력 언어 줄이 하나도 없으면 `no_output_language_lines` — As-is는 잡음 아닌 줄의 언어로 `asis_groups.find_fallback_lang`, 보기의 대체 언어와 같은 조건. To-be는 언어 배치로) — 이 판정은 이 함수 하나다 — 에 To-be 나무의 경고(`duplicate_path` · `no_sections` · `suspicious_section_number`, 5.6)가 더해진다.
- `documents.py`: 문서 줄 응답 `DocumentOut`(`template` · `ask_side`는 N05 — To-be만 점수를 싣고 물을지는 `template_rules.should_ask_side`, `axis`는 N07, `counts`는 `load_document_counts`가 모은다 — 읽은 As-is 문서의 `{lines, groups}`(`asis.count_asis`)와 읽은 To-be 문서의 `{nodes}`(`tobe.count_nodes`), 쓰기 응답은 `load_document_out`), 목록, `update_document` · `delete_document`(묶음 쓰기의 꼴, 기록 `document.update`(`fields`) · `document.delete`(`mappings`, To-be 문서면 함께 지운 매핑의 As-is 대상 `removed_sources` · `document_name` — Target removed의 재료, 5.7)), `count_document_impact`(매핑 표 전이라 0 — N09가 센다), 그림 읽기(`find_image_md5` → `load_image_file`, 원본 docx에서 그 부분을 선언 크기까지만 푼다). 원본 파일 읽기 `load_original_file`(`GET /documents/{id}/file` — 원본 보기가 화면에서 그린다. 구성원만 · `no-store`, 바이트가 없으면 404 `file_not_found`. 자리 조회는 따로 두지 않는다 — As-is 줄 응답의 `xml_path`가 그 일을 한다).
  - 문서 경로의 접근은 `require_document_role` — 계정 활성 → 문서 · 구성원(404 `document_not_found`, `membership.resolve_bundle_role`의 `not_found_code`) → 역할. 쓰기와 그림은 owner · editor, 목록은 `bundle.admin`도 읽는다.

### 5.4 옮겨 온 규칙 모듈(v1에서 그대로)

아래 모듈은 표를 만드는 모듈이 부르는 순수 함수들이고, 시험(`tests/test_sop_*.py`의 순수 시험)이 지금도 돈다.

| 모듈 | 하는 일 |
|---|---|
| `extract/docx_reader.py` · `drawing.py` · `types.py` | DOCX 바이트 → 불변 원문 블록 · 표 · 그림(순수, DB·FastAPI 없음). `renumber.py`의 캡션 머리 정규식을 쓴다. 추출기 10부터 변경 추적을 모두 수락한 나무로 고쳐 읽고(`_accept_revisions` → `RevisionCounts`, 경고 `tracked_changes_accepted`) 그림 블록에 크기 신호 `size`(EMU)를, 결과에 그림 파일 MD5(`ExtractResult.images`)를 남긴다. 추출기 11부터 문단 · 칸 블록에 스타일 이름 신호 `style`(적힌 그대로, 칸은 글이 있는 첫 문단의 것)을, 글 없이 자동 번호만 든 문단의 번호 글자를 신호(칸 블록 `empty_labels` `[[자리, 번호, 스타일]]`, 본문 문단은 제 블록이 없어 뒤 블록의 `labels_before` `[[번호, 스타일]]`)로 남긴다 — 블록 글 · 차례는 그대로라 As-is 줄은 달라지지 않고 To-be 나무가 읽는다. altChunk는 거절한다 |
| `extract/worker.py` | 추출과 보조 변환을 시간·메모리 한도를 건 spawn 자식 프로세스에서 돌린다(`extract_in_subprocess`) |
| `extract/aux_compare.py` | MarkItDown 보조 변환(DOCX만)과 누락 대조 `find_missing_text` |
| `segment.py` | 문장 경계 · 언어 판정 · 빈 글자 규칙 · 블록 → 줄 초안(`build_unit_drafts`) · 타자 번호 정규식 `TYPED_NUMBER_RE` |
| `numbering.py` | 번호 칸(`build_number_columns`) · 번호 물려받기(`find_inherited_numbers`) |
| `noise.py` | 목차 · 본문 앞부분 · 개정 이력 줄 찾기(`find_noise_lines`) |
| `doc_meta.py` · `filename.py` | 머리글 · 첫 장에서 문서 번호 · 버전, 언어 배치, 파일 이름에서 번호 |
| `identity_text.py` | 같은 글 정규화 `normalize_identity`(화면 사본 `identity-text.ts`, 사례 `rule-cases.json`) |
| `excel_export.py` · `sheet_model.py` | 수식이 되지 않는 글 칸 쓰기(`write_text_cell`) · 32,767자 나누기 · 파일 이름(`build_export_file_name`) · 시트 모델 → xlsx(`build_workbook` — 자동 거름은 고정한 줄의 마지막 줄 = 머리 줄에) · 시트 모델의 꼴과 첫 시트 9열 머리 · 폭(`R_HEADERS`) · 흐리게 그리는 칸(`R_SHARED_COLUMNS`) · 행의 화면 정보(`RowMeta` — group_id · mapping_id · shared_cols), `make_row` · `make_sheet`, 미리보기 창(`limit_window`). 결과 Excel(5.8)이 쓴다 |
| `errors.py` · `schemas.py` · `bundle_code.py` | `raise_rule` · `check_revision`, 입력 글자 `NO_NUL`, `BND-0001` 꼴 |

### 5.5 As-is 줄 · 번호 묶음 · 손질 — `asis_lines.py` · `asis_groups.py` · `refs.py` · `asis.py` · `asis_spans.py` · `asis_edit.py` · `paragraph_excel.py` · `routers/asis.py`

- `asis_lines.build_asis_line_rows`: v1 `units._build_unit_rows`(태그 `v1-final`)의 본문을 **그대로** 옮겼다(단위 초안 → 번호 열 → 번역 조항의 번호 물려받기 → 잡음 → 참조 줄, `get_noise_langs` · `_mark_noise`도 그대로). 블록 id 자리에 seq, 표 id 자리에 표 순번을 넣는다. v1과 같은지는 골든 `tests/golden/asis_v1.json`(합성 35사례, 뜨는 스크립트 `tests/golden/capture_v1_asis.py`)이 지킨다 — 이 함수의 단계를 새로 잇거나 줄이지 않는다.
  - `run_v1_line_rows`: v1 업로드와 같은 인자(docx · As-is · Reference 절 확정 · 규칙 2 · 띠 표 레이아웃 켬과 `band_levels`, `build_source_inputs`).
  - `build_asis_lines`: 새 행 꼴로(`cell_sentence` → `cell`, v1 `lang "ref"` → `is_ref`, 첫 블록 자리), 글 속 그림 토큰(신호 `inline.at` + 그림 MD5), 표 읽기 처음 값(`pick_table_read_as`: 띠 표 `heading`, 짧은 값 표 `rows` — 칸 평균 25자 미만 · 60자 넘는 칸 5% 미만 · 번호로 시작하는 칸 없음, 나머지 `paragraphs`)과 `rows` 표의 행 줄(행마다 언어별로 — 그 언어 칸과 글자 없는 칸을 이은 줄, 한 언어로 몰면 다른 언어 Bundle에서 행이 사라진다), 여는 번호(`find_opener`).
- `refs.py`: v1 `refs.py`에서 위 함수가 부르는 순수 부분만(`find_ref_section_lines` · `list_ref_section_blocks` · `find_leading_number` · `SectionLine` · `SENTENCE_KINDS` · `REF_LANG`).
- **`asis_groups.py` = 묶음 판정 단일 소스(G15).** `build_group_key`(번호 → 앞 `settings.sop_group_depth`(3) 마디, N13도 쓴다) · `find_opener` · `derive_group_keys`(문서 차례 한 줄기, 사람 손질 `key_start` · `key_pin` 먼저, 흐름 밖 줄 — 잡음 · 머리말 · 꼬리말 · 각주 · 미주(`is_outside_flow`) — 은 None) · `plan_groups` · `pick_visible_lines`(출력 언어 + neutral, 묶음에 출력 언어 줄이 없으면 다른 언어로 `lang_fallback`) · `find_fallback_lang`(문서 경고와 같은 조건) · `is_content_line` · `find_order_breaks`(차례 튐 ⚠ — 새로 열린 숫자 열쇠가 언어와 상관없이 바로 앞에 열린 숫자 열쇠보다 작고(사용자 2026-12-04) 그 문서에서 처음 나온 열쇠인 자리. 사람이 열쇠를 정했거나 끈 줄은 짚지 않는다. `/asis`의 `breaks` · 남은 일 목록 · 점검 스크립트가 이 함수 하나를 쓴다) · `list_line_keys`(저장된 줄 · 새 줄 초안 → `derive_group_keys`의 입력). 자동 규칙은 다섯뿐이다 — 특정 문서 꼴을 겨냥한 규칙을 더하지 않는다(사용자 결정 U19).
- `asis.py`: 업로드 쓰기(`write_asis_build` — 표 · 묶음 · 줄을 묶음 INSERT로), `rebuild_groups(document_id)`(줄에서 다시 셈해 같은 열쇠의 묶음 id를 지키고 사라진 열쇠는 지운다 — 손질이 같은 트랜잭션에서 부르고, `drop_mappings=False`면 사라진 묶음의 매핑을 부르는 쪽이 옮긴다. 사라진 묶음 · 지금 열쇠 → id를 `GroupRebuild`로 돌려준다), `load_bundle_asis`(`GET /api/bundles/{id}/asis`, 구성원만, Pydantic 없이 dict로 — 문서의 `last_edit_id` · `tables`, 묶음의 `breaks`도 여기서), `count_asis`(문서 줄의 counts), `load_asis_sources`(저장된 추출의 블록 · 표 · 그림 MD5 → 줄 짓기의 입력 — To-be → As-is 옮기기와 표 읽는 방식 바꾸기가 쓴다).
- **As-is 손질(`asis_edit.py`, 인계 N16)**: `apply_edit`(op 아홉) · `undo_edit`. 판정은 여기에 없다 — 줄의 사람 손질 값을 쓰고 `rebuild_groups`를 부른다.
  - 틀: `begin_edit`(묶음 잠금 → 문서 확인 → 그 문서의 마지막 손질 id 대조 → revision 대조 → 줄 · 묶음 · 표 읽기 `_State` — 문서의 판을 먼저 봐 둘 다 어긋나면 409의 대상이 `asis_document`, 화면은 그때 다시 보내지 않는다) → op 함수(`_APPLY`) → `finish_edit`(묶음 다시 맞추기 → 사라진 묶음의 매핑 옮기기 `_move_group_mappings` → 문서 경고 다시 보기 → `asis_edits` 한 줄 + `bundle_events` 한 줄). 확인이 필요한데 `confirm`이 없으면 `applied: false`를 돌려주고 라우터가 트랜잭션을 물린다(써 본 뒤 물리는 미리 보기).
  - 대상 고르기 `pick_lines`: 줄(span이면 두 끝 사이의 **같은 묶음** 줄 — 다른 묶음의 줄로 번지지 않는다, `lang`은 span을 받지 않는다) · 묶음 · 표(안쪽 표 포함)를 더한 것.
  - 나누기 · 붙이기는 v1 `editing._plan_split` · `_build_draft` · `_build_merged_draft`의 규칙만 옮겼다: 범위 계산은 `asis_spans.py`(v1 `spans.py` — 자리 찾기 · 자르기 · 잇기, 글 속 그림 토큰 옮기기), 번호는 `numbering.build_number_columns`로 다시 읽는다(번호는 앞 조각에, 붙이면 앞 줄 번호, 번역 조항이 물려받은 번호는 같은 자리에서 시작하는 조각이 갖는다). 앞 조각 · 붙인 줄이 줄 id를 지킨다(줄 단위 매핑 · 바뀌지 않음 판정이 그대로 따라간다). 뒤 줄들의 차례는 한 문장 UPDATE로 민다(`_shift_tail`).
  - 표 읽는 방식: 저장된 추출에서 `asis_lines.build_asis_lines(read_as=…)`로 문서 줄을 다시 세워 그 표의 줄만 갈아 끼운다(안쪽 표 줄은 원문 자리 차례로 사이에 남긴다 `_merge_by_place`). 사람이 정한 묶음 열쇠 · 끈 ⚠는 같은 글에서 시작하는 새 줄이 이어받는다.
  - 아이콘 토큰(N06)은 줄 만들기와 같은 판정(`icon_rules.can_host_icon`)을 따른다: 나누면 그 글이 든 조각이 갖고(`asis_spans.place_tokens`), 나누거나 붙인 줄이 품지 못하는 줄(묶음을 여는 줄 · 제목)이 되면 같은 부분의 뒤 글 줄 앞(없으면 앞 글 줄 끝)으로 옮긴다(`_rehost_icons`). 표 다시 읽기는 `build_asis_lines`의 접기를 그대로 받고, 띠 표는 표 밖 줄의 토큰도 같은 다시 세운 줄에서 맞춘다(`_refresh_icon_tokens`). 묶음 열쇠 · 잡음만 바꾸는 손질은 토큰을 옮기지 않는다.
  - 매핑은 `_Ledger`가 손대기 전 · 뒤 행 값(`mappings.snapshot_mapping`)을 모아 기록에 싣고, 되돌리기가 제 id로 되살린다(`mappings.restore_mapping`). 묶음 행에는 그때의 열쇠도 적어 묶음 id가 달라져도 찾는다.
  - **문단 Excel(`paragraph_excel.py`, N16-R9)**: 시트 짜기 `build_paragraph_sheet`(v1의 다섯 열에 Line ID · Group · Noise를 더한 8열, 순수 — 시트 모델을 지어 `excel_export.make_workbook`으로 쓴 뒤 Line ID 열 잠금 · Group 칸 글 서식 · 파일 속성을 더한다 `build_paragraph_file`), 내려받기 `create_paragraph_file`, 되받기 `read_paragraph_file`(Line ID · Group · Noise만 — 먼저 `check_excel_zip`이 DOCX와 같은 ZIP 안전 검사 `extract.docx_reader.open_safe_zip`에 xlsx의 풀린 크기 상한을 넣어 돌리고, 시트 수 · 열 여덟 · 줄 수를 묶어 읽는다) · `import_paragraph_file`(문서마다 `load_state` → 잡음 → 흐름 열쇠와 견주어 `key_pin` → `finish_edit` — 손질과 같은 길이라 매핑 이동 · 되돌리기가 같다). 미리 보기는 같은 함수를 돌린 뒤 라우터가 물린다.
  - 되돌리기는 내 손질만이다 — 그 문서의 마지막 기록의 `actor`가 부른 사람이 아니면 409 `undo_conflict`(`reason: "other_editor"`). `begin_edit(only_own_last=True)`가 판 · revision 대조보다 먼저 본다(화면이 낡았어도 같은 사유). 되돌리기는 기록의 값만으로 거꾸로 간다: 더한 줄 지우기 → 차례 되밀기 → 표 값 → 지운 줄 되살리기(글은 범위로 블록에서, 행 줄은 그 표를 행으로 다시 세워 같은 범위의 줄에서 `_restore_lines`) → 고친 줄 전 값 → 사라졌던 묶음을 제 id로 → `rebuild_groups` → 매핑. 그사이 대상 마디가 지워진 매핑 행(`_find_lost_nodes`)은 충돌로 치지 않고 되살리지 않는다(마디를 지우면 그 매핑도 지워지는 것과 같은 결과 — `mappings.undo_mappings`의 잃은 참조와 같은 까닭).

### 5.6 To-be 섹션 나무 — `tobe_tree.py` · `tobe.py` · `routers/tobe.py`

- **`tobe_tree.py`는 순수 계산이다**(DB · FastAPI 없음). `build_tobe_tree(result, lang_layout) -> TreeDraft(reader, nodes, lines, warnings)`가 추출 결과를 마디 초안(`NodeDraft`, 나무 차례)과 줄 초안(`LineDraft`, 문서 차례)으로 읽는다.
  - 읽기 길은 `pick_tree_reader(result)`: 첫 칸이 `Chapter <n>`인 본문 바깥 표가 하나라도 있으면 `wi`, 아니면 `clause`.
  - **WI 읽기**(`_WiReader`, 블록 차례로 도는 상태 기계): 바깥 표의 구실을 먼저 정한다(`_classify_wi_table` — Chapter 표 · 변경 요약 · 목차 · 문서 정보 · 관계 문서 · 흐름도 · 1행 표시 표 · 모르는 표). Chapter 표는 행의 첫 칸으로 구실을 정한다: 번호가 `n.m` 꼴이면 단계(어느 출처의 번호든 — 번호만 든 칸 `2.2.`도), 글 전체가 `A` · `A-1`이면 줄 마디(바로 앞 단계 아래, 없으면 Chapter 아래. `A-1`은 앞 `A` 아래), `Key Point`면 그 행과 다음 단계 · 줄 마디 전까지가 Chapter의 `key_point` 줄, 그 밖은 지금 단계(없으면 Chapter)의 줄. 세로로 합친 줄 글자 칸 아래 행은 같은 줄 마디다. 바로 앞 라벨 행과 같은 라벨이 다시 적힌 행도 새 마디가 아니라 그 마디의 이어짐이다(그림 행마다 라벨을 되적는 작성 습관 — 수정안 B8. 사이에 다른 라벨이 끼면 `#2` · 경고). 나눔은 업로드 때 한 번 만들어지니 기존 문서는 다시 올려야 반영된다. 칸 안 표 · 칸 안 그림 · 글 상자는 그 행의 마디에 붙는다. 표 밖 문단은 부록 제목이면 `part:app<n>`을 열고, 아니면 지금 마디의 줄이다(첫 마디 앞의 문서 제목 · 안내 글은 버린다).
  - **조항 읽기**(`_ClauseReader`): 표 밖 문단의 번호가 숫자 꼴이고 ⓐ 개요 수준이 있거나 ⓑ 스타일 이름이 `heading` · `제목`으로 시작하거나 `_Text <k>_`를 품거나 ⓒ 번호가 두 마디 이상이고 `segment.is_heading_like`이면 조항이다(`_read_clause_number`). 한 마디 번호의 번호 목록은 줄이다. 첫 조항의 번호가 다시 나오면 다음 세트다. 그 조항이 아직 열려 있는데(사이에 다른 조항이 없다) 같은 번호가 다른 언어 제목으로 또 나오면(옛 꼴의 한/영 번갈아) 새 마디 · 새 세트가 아니라 그 조항의 다른 언어 제목이다. 목차 문단(`noise.find_toc_block_ids`)과 변경 요약 표는 넣지 않는다. 조항이 없으면 `_read_plain`이 문서 전체를 `part:doc` 하나로 두고 `no_sections`.
  - **부록**: 문서에 `Appendix title` 스타일이 있으면 그 스타일 문단만 부록 제목이다(본문의 "Appendix 1 …" 줄을 집지 않게). 스타일이 없는 문서는 `Appendix <n>`으로 시작하고 문장이 아닌 문단. 부록 스타일 문단과, 부록 안에서 ⓒ만으로 걸리는 번호는 조항이 아니다(부록 본문은 번호를 1부터 다시 매긴다).
  - **세트 언어**(판정은 `_pick_set_langs` 하나, 두 읽기 길이 같이 쓴다): 범위는 WI가 Chapter 표마다(표는 그 표 마디의 제목 · 줄 글과 단계 칸 스타일 꼬리 `[Kor]` · `[Eng]`), 조항 읽기가 세트마다(본문 줄만 — 국문 세트도 절 제목은 영어라 제목은 세지 않는다). 짝 없는 범위(한 언어 문서 · 짝 없는 Chapter 표)는 스타일 꼬리 → 글 다수결(`segment.detect_language`) → 문서 첫 언어(`lang_layout`이 `en_only`면 en, 아니면 ko). **두 반쪽의 짝**(조항 읽기의 세트 둘, WI의 같은 번호 Chapter 표 둘 — WI는 `lang_layout`이 `ko_only` · `en_only`면 짝을 만들지 않아 오기로 두 번 나온 번호가 `#2` · 경고로 남는다)은 서로 다른 언어다(수정안 B1): 저마다 글 다수결이 먼저이고 스타일 꼬리는 글로 못 정할 때만(영문 표를 국문 표에서 복사해 영어 단계 칸에도 `[Kor]`가 붙은 WI), 한쪽만 정해지면 다른 쪽은 반대 언어, 둘 다 en으로 나오고 한국어 줄 비율 차이가 문턱 `_KO_RATIO_GAP`(20%p) 이상이면 큰 반쪽이 ko(국문 반쪽에도 적용 범위 표 · 공장 이름 같은 영어 칸이 많은 SOP — 실제 46% 대 0%). 둘 다 ko이거나 차이가 문턱 아래면(한 언어 문서에 오기로 두 번 나온 같은 번호 · 둘 다 빈 표) 짝 없는 범위와 같은 차례로 정해 대개 같은 언어로 남고 `#2` · `duplicate_path`로 사람이 본다. 나무는 업로드 때 한 번 만들어지니 판정이 바뀌어도 이미 올린 문서는 다시 올려야 반영된다. 몸통 밖 부분은 흐름도 · 문서 정보가 뒤 Chapter 표, 부록 · 관계 문서가 앞 Chapter 표를 따른다.
  - **합치기**(`_merge_occurrences`): 같은 경로는 한 마디(제목은 언어 칸에, 줄은 세트 언어와 함께), 같은 언어에 두 번이면 둘째부터 `#n`과 `duplicate_path`. 뒤 세트에만 있는 마디는 그 세트에서 바로 앞에 지난 형제 다음에 끼운다. `is_section`: 단계 · 조항 · 부분, 단계가 없는 Chapter.
  - 그림 블록은 글 속 자리 신호(`inline`)가 있고 바로 앞 블록이 줄이 됐으면 그 줄의 `icon_tokens`(`{at, md5}`), 아니면 `figure` 줄이다. 아이콘 판정은 하지 않는다(N06).
  - **자동 번호뿐인 라벨**: 칸의 첫 문단이 글 없이 자동 번호 `Chapter <n>.` · `<n.m>.`뿐이면 읽기 전에 그 번호를 칸 글 앞에 되살린다(`_restore_head_label` — 그 칸은 줄이 되지 않아 줄 글 · 그림 자리는 그대로). 자동 번호뿐인 부록 제목은 뒤 블록의 `labels_before`에서 읽어 그 블록 앞에서 부록을 연다(`_iter_title_paragraphs`).
  - **확인할 번호**(`suspicious_section_number`, 경로만): 타자 · 칸 번호 단계의 앞 마디가 Chapter 번호와 다르거나, ⓒ만으로 열린 조항의 앞 마디가 0이거나 윗조항이 없다. 마디는 바꾸지 않는다(적힌 번호를 그대로 쓴다는 요구) — 규칙을 조일지는 사용자 결정 대기.
  - Chapter 머리 행은 머리 칸이 제목 재료이고, 머리 칸에 제목이 없을 때만 다음 칸이 제목이다 — 제목이 머리 칸에 있으면 같은 행의 다른 칸은 Chapter의 줄이다.
  - **한 곳에만 두는 판정**: `find_section_node(node, get_parent)` · `list_section_nodes` / `build_section_text(section, lang, get_children, get_lines)` · `format_node_label(node)`. 아래 섹션까지 넓힌 범위(마디와 그 아래 전부, 나무 차례)는 `list_subtree_nodes` — 바뀌지 않음(5.12)이 쓴다. 윗마디 · 아랫마디 · 줄을 주는 길을 인자로 받아 DB 행과 초안에 똑같이 쓴다.
- **`tobe.py`**: `write_tobe_tree(session, document, draft)` — 업로드가 DB 연결을 잡기 전에 스레드에서 지어 둔 초안(`ingest._analyze`)을 쓰기 트랜잭션에서 마디 · 줄 묶음 INSERT로 쓰고 나무 경고를 `documents.warnings`에 더한다. `list_bundle_tobe`(문서 · 마디 · 줄 질의 셋, 줄 글은 앞머리만 읽는다 — 마디의 줄 수 · 첫 줄은 나무 차례의 거꾸로 한 번 훑어 더한다), `load_node_lines`(`build_section_text`), `count_nodes`(문서 줄의 `counts.nodes`), `require_tobe_node_role`(마디 → 문서 → 묶음 구성원, 404 `tobe_node_not_found`).
- **`tobe_places.py`는 순수 계산이다**(U7 · 장부 A4): `build_node_places(nodes, lines, blocks, output_lang)` — 마디 id → 원본에서 칠할 블록 `xml_path`들. 범위는 `build_section_text`(출력 언어, 없으면 다른 언어), 머리 블록은 첫 줄 블록 앞 `HEAD_LOOKBACK`(3) 블록 안에서 같은 부분 · 앞 마디의 줄을 만나기 전에 제목 · 라벨(`read_place_titles`)이 든 블록(부분 마디는 찾지 않는다 — 머리 칸 · 제목 문단은 줄이 아니라서), 글이 없는 마디는 머리 하나 또는 `list_subtree_nodes`의 첫 줄. 자동 번호는 `read_block_numbers`(As-is 줄 번호와 같은 `numbering.read_number_range`, 칸 첫 문단이 번호뿐이면 신호 `empty_labels`). `tobe.load_tobe_places(session, document, bundle)`가 마디 · 줄 · 마지막 추출의 블록을 읽어 부르고 `GET /documents/{id}/tobe-places`(구성원, `documents.require_document_role`)가 낸다 — 저장하지 않는다(스키마 · 다시 올리기 없음).
- 최악 자료(To-be 40문서 · 섹션 1,500개 · 마디 5,148 · 줄 11,744, 로컬 sqlite): `GET /tobe` 약 0.1초 · 1.28MB, `GET /tobe-nodes/{id}/lines` 수 ms(`test_worst_tobe_bundle_tree_response_time_and_size`, slow).

### 5.7 매핑 — `mapping_rules.py` · `mappings.py` · `routers/mappings.py`

- **`mapping_rules.py`는 순수 판정이다**(G15 — 물려받기는 여기에만). `resolve_targets(line: SourceRef, rows_by_source) -> list[Target]`: 줄 자신의 행 → 그 묶음의 행 → 그 문서의 행 가운데 처음 있는 것(`via`가 어느 수준인지), `position` 차례. `SourceRef`의 자리가 없는 수준은 건너뛰므로 묶음 머리(줄 없음) · 문서 머리(문서만)도 같은 함수로 푼다. `read_group_state(resolved_lines)`: 내용 줄마다 푼 결과로 `unassigned` · `assigned` · `split` · `partial` · `empty`. `index_rows`가 행을 대상별 목록으로 만든다. `find_target_removal(keys, state, removals, touched, rows_by_source)`: 묶음이 할 일(unassigned · partial)이고 그 묶음에 닿는 대상 가운데 To-be 문서 지우기로 행을 잃은 뒤 매핑 쓰기가 건드리지 않은(지금 행도 없는) 것이 있으면 가장 나중의 지우기(D25 Target removed, 열쇠 단위).
- **`mappings.py`** 읽기: `load_bundle_mappings`(행 · 문서 머리 · 묶음마다의 풀이 · 진행 수), `count_progress(bundle_ids)`(묶음 목록 · 개요의 진행 — `bundles.load_bundle_counts`가 부른다). `_load_group_views`는 **줄 자신의 행이 없는 묶음의 줄을 읽지 않는다** — 모든 내용 줄이 묶음 머리와 같게 풀리므로 머리 한 번으로 상태가 정해진다(`n_content_lines`가 0이면 `empty`). 줄 자신의 행이 있는 묶음만 내용 줄(`asis_groups.pick_visible_lines` · `is_content_line`)을 읽어 줄마다 풀고 그 결과를 `line_targets`로 싣는다. 읽기와 저장 · 되돌리기 응답의 묶음 풀이에 `target_removed`를 싣는다(`_find_target_removals` — 그 묶음의 `document.delete` 기록을 `bundle_id` 색인으로 읽고, 기록이 있을 때만 첫 지우기 뒤의 `mappings.save` · `mappings.undo` 기록을 읽어 대상마다 마지막으로 건드린 기록 id를 센다 — 지운 뒤 건드린 대상은 까닭이 끝난다. 기록의 줄 id는 지금 행이 없는 것만 1,000개씩 나눠 묶음을 찾는다).
- 저장 `save_mappings`: 묶음 잠금 → revision 대조 → 검사(As-is 대상이 이 묶음 것 · 대상 마디가 이 묶음 To-be 것 · 줄 마디 거절 · Deleted/N-A는 하나만) → op를 차례로 적용(`_Writer` — 지우기는 바로, 더한 행도 op마다 flush한다: 같은 대상을 건드리는 다음 op가 그 행을 지울 수 있다. `set`은 남는 대상의 행을 지우지 않고 `origin`만 이번 값으로 맞춘다) → 행의 앞뒤 값이 같으면(같은 대상을 또 보냄) 여기서 끝낸다 — revision · 기록 없이 `changed: false` → 사유 목록(`note_phrase`, 다른 묶음의 저장과 겹치면 savepoint로 물리고 있던 행을 쓴다) → revision + 1 → `bundle_events` `mappings.save`(`sources` · `before` · `after` 행 값 · `undone`).
- 되돌리기 `undo_mappings`: 부른 사람의 `undone`이 아닌 마지막 `mappings.save` 줄을 찾아, 그 대상의 지금 행이 `after`와 같을 때만 지우고 `before`를 제 id로 되살린다. 다르거나 되살릴 행의 대상 · 마디가 지워졌으면 409 `undo_conflict`. 그 줄에 `undone: true`를 남기고 `mappings.undo` 한 줄을 적는다.
- **As-is 대상을 지울 때**: 문서 지우기(`documents.delete_document`)는 `delete_document_mappings`를 먼저 부르고(지우기 영향 수는 `count_document_mappings`), 묶음 다시 맞추기(`asis.rebuild_groups`)는 사라지는 묶음의 매핑을 `delete_source_mappings`로 지운다(사라지는 묶음의 예시도 걷는다). 줄을 지우는 쓰기를 더하는 모듈은 같은 함수를 부른다.
- **매핑 예시(N12-R1)**: 저장 · 되돌리기 · `delete_document_mappings`는 같은 트랜잭션에서 닿은 번호 묶음(`_find_affected` — 문서째면 그 문서의 묶음 전부)의 예시를 `examples.refresh_examples(session, bundle_id, group_ids)`로 새로 고친다. As-is 손질(`asis_edit.finish_edit` · `undo_edit` — 나누기 · 붙이기 · 열쇠 · 잡음 · 표 읽기 · 문단 Excel · 되돌리기)은 쓰기 뒤 같은 트랜잭션에서 `examples.refresh_document_examples`(그 문서의 묶음 전부 + 사라진 묶음)를 부른다. Seed 가져오기(N13)도 같은 함수를 부른다(6.1).
- 최악 자료(번호 묶음 1,310개, 로컬 sqlite): 묶음 전부를 한 요청으로 저장 약 0.25초, `GET /mappings` 약 0.03초 · 0.53MB(`test_asis_scale.py`, slow — 바뀌지 않음을 싣기 전 숫자, 실은 뒤는 5.12).
- 행마다 바뀌지 않음(`unchanged`, 5.12)을 싣는다 — 읽기는 행 전부, 저장 · 되돌리기 응답은 그 쓰기가 닿은 문서 · 묶음에 걸친 행(`_list_rows_in_scope`)을 다시 계산해 `unchanged`(id → 상태)에 싣는다. 같음인 행에 Change summary를 새로 쓰면 `unchanged_override = changed`를 함께 저장한다(`_is_summary_on_same_row`, 같은 요청에 뒤집은 값이 있으면 그것). 비교 보기 `load_mapping_compare`.
- **저장 길은 하나다** — `save_mappings`(화면)와 참고 매핑표 Seed(N13)이 함께 `apply_mapping_ops(session, bundle, revision, ops, actor)`를 탄다. Seed는 API 입력(`MappingOp`)에 없는 `SeedWriteOp`(그 대상들의 `origin = seed` 행만 먼저 지우고, 대상마다 행 꼴 `SeedRowIn` — 덧붙임 · 요약 · `seed_line_label` · 뒤집은 값 — 을 더한다)를 하나 보낸다. 기록 스냅숏 · 되돌리기 · 견주기에 `seed_line_label`이 든다(N13 전 기록은 빈 글로). Seed의 사유는 사유 목록에 올리지 않는다. `edit`이 Seed 행의 글 칸을 실제로 바꾸면 그 행은 `origin = human`(다시 가져오기가 지우지 않게). Seed 묶음에서 `clear`가 행이 있던 대상을 지우면 `seed_clears`에 표시를 단다(`_mark_seed_clears` — 새로 단 것만 기록 payload `seed_clears`에 담고, `undo_mappings`가 그것만 걷는다).
- 사유 목록: `list_phrases`(켜진 것, 최근에 쓴 것부터 200개) · `list_admin_phrases` · `update_phrase`(`reference.manage`). 글은 `identity_text.fold_blanks`로 접어 담는다(둘째 정규화를 만들지 않는다).

### 5.8 결과 Excel — `export_rows.py` · `export.py` · `routers/export.py`

- **`export_rows.py`는 순수 계산이다**(DB 없음, N11-R1). `BundleSnapshot`(문서 · As-is 묶음과 그 줄 전부 · To-be 마디 · 매핑 행 — `export.load_snapshot`이 질의 여섯 번으로 한 번 읽는다)에서 시트 셋을 짓는다.
  - `resolve_groups`: As-is 읽은 문서(문서 번호 · 없으면 파일 이름의 자연 차례, 같으면 올린 차례) · 묶음 차례로, 묶음의 내용 줄(`asis_groups.pick_visible_lines` · `is_content_line`)을 줄마다 `mapping_rules.resolve_targets`로 풀어 대상 집합이 같은 줄이 이어진 구간(`Run`)으로 나누고 상태(`read_group_state`)를 낸다 — 물려받기의 둘째 구현을 두지 않는다. 내용 줄이 없는 묶음은 `empty`(행 없음).
  - `build_restructuring_rows`: 구간마다 대상 하나에 한 행, 대상이 없으면 To-be 칸이 빈 한 행. Simple Description은 구간 첫 줄(`build_simple_description` — 번호 범위(`numbering.get_content_start`)를 떼고 글 속 아이콘 자리에 묶음 · 사전 이름 `[이름]`(`BundleSnapshot.icon_names`, 없으면 `[icon]`), 300자에서 `…`), As-is Step No.는 묶음 열쇠(`(front)` 빈칸), Justification은 묶음 사유 + 줄바꿈 + 덧붙임(`join_justification`). Change summary와 덧붙임은 구간의 줄들에게 그 대상을 준 매핑 행 전부(`list_run_mappings` — 묶음 · 문서 행 + 줄 자신의 행)의 글을 줄 차례 · 중복 없이 잇는다(`join_distinct`). 문서 차례는 `build_natural_key`(숫자 덩어리는 수로). 행 `meta`(화면만)는 `group_id` · `mapping_id` · `shared_cols`(같은 묶음의 윗행과 같은 칸).
  - **`format_step_no(node, get_parent)` = To-be Step No. 꼴 단일 소스(G15)**: 조항 `6.1.2` · 단계 `Chapter 2, 2.1` · Chapter `Chapter 3` · 줄 마디 `B (Chapter 2, 2.1)` / `B (Chapter 3)` · 부분은 라벨 그대로. `#2` 꼬리는 붙이지 않는다(화면 라벨 `format_node_label`만).
  - `build_documents_sheet`(경고 → 영어 짧은 말 `WARNING_TEXTS`, 공장 · 기기는 값 이름을 `; `로 이음 — `SnapDocument.plant_names` · `instrument_names`, 점수는 그 모듈 전까지 빈칸) · `build_info_sheet`(항목 · 값, 수는 `count_export`).
  - Change summary 칸은 `build_change_summary`(N10-R8): 매핑 행의 바뀌지 않음 실효 상태(`SnapMapping.unchanged_state` — `load_snapshot`이 `unchanged.judge_rows`로 채운다)가 같음이면 빈칸, 바뀜이면 사람 글, 비었으면 묶음 언어의 `Revised` · `수정`, 판정하지 않은 행(Deleted · N/A)은 사람 글만. 바뀐 행 · 요약 없는 행의 수는 `count_changed_rows`(Info 시트 · 남은 일).
- **`export.py`**: `load_snapshot` · `load_export_preview`(남은 일 + 시트마다 앞 500행, `total`은 파일 행 수) · `create_export_file`(xlsx는 `asyncio.to_thread(build_workbook)`, `bundle_events` `export` 한 줄 — revision은 그대로). **남은 일은 항목 하나 = 함수 하나**(`UNRESOLVED_CHECKS`: 미배정 · 일부 배정 묶음 → 배정 화면 `?group=`, 본문 숫자 마디 의심 To-be, 거절 · 실패 문서, 공장을 정하지 않은 As-is `undecidedPlants`(N07), 바뀐 행인데 요약 없음 `changedNoSummary`(N10 — 수는 모든 행, Go는 묶음 · 줄 자신의 행 가운데 첫 것의 묶음, 문서째 행만이면 Go 없음), 이름 없는 아이콘 종류 `unnamedIcons`(N06 — Go는 아이콘 판, 수는 `BundleSnapshot.unnamed_icons`), 묶음 차례 튐 `orderBreaks`(N16 — `load_snapshot`이 문서마다 `find_order_breaks`로 센 자리의 묶음 id, Go는 그 첫 묶음), 변경 추적 수락 알림) — 모듈이 들어오면 제 항목 함수를 더한다. Info 시트 끝 줄은 `Unnamed icons`. 어느 항목도 받기를 막지 않는다.
- 앱 버전은 backend가 모른다 — 화면이 `?app_version=`으로 실어 `Info`에 적는다(새 env를 두지 않으려고).
- 최악 자료(번호 묶음 1,310개 · 1,466행, 로컬 sqlite): 미리보기 약 0.18초 · 0.13MB, xlsx 약 0.32초 · 61KB(`test_export_scale.py`, slow).

### 5.9 공장 · 기기 값(축) — `axis.py` · `routers/axis.py`

- 모델(Alembic `0006`): `axis_values`(`id`, `kind` CHECK `plant`·`instrument`, `name`, `aliases` JSON 글 목록, `active`, `created_by`, `created_at`, 유일 `(kind, name)`)와 `documents`의 `axis_plants` · `axis_instruments`(값 id JSON 목록, FK 없음 — 쓰인 값은 지울 수 없다), `axis_source`(NULL · `template` · `title` · `both` · `human`), `axis_raw`(목록에 없는 To-be 표 값, 100자).
- **판정은 `axis.py` 한 곳**(G15): `match_axis`(소문자 · `[\s\-_.]+`을 공백 하나로 접고 이름 · 별칭이 `\w`가 아닌 경계로 들어 있으면 맞음 — `Plant 1`은 `Plant 10`과 맞지 않는다) · `compute_tobe_axis`(순수 — 표 칸 `TableCell`과 제목에서 읽어 합치고 `source` · `raw`를 정한다) · `read_tobe_axis`(Building · Manufacturer · Model Name 칸이 든 표의 칸만 읽어 부른다) · `compute_asis_axis`(제목만) · `filter_candidates_by_axis` · `filter_candidates_with_flag`(공장 · 기기 각각 "As-is 비었거나 To-be 비었거나 겹치면 통과", 남는 것이 없으면 전부 통과 + `relaxed`) · `is_plant_undecided`(배정 화면 알림과 Excel 남은 일이 함께 쓴다).
- WI 장비 표의 머리가 한 칸 `Manufacturer/Model`(공백 · 슬래시 흔들림 허용)이면 그 열의 값을 `_split_maker_model`이 나눈다 — 줄바꿈이면 첫 줄 제조사 · 나머지 모델, 아니면 `/` 한 번, 아니면 값 전체가 모델(날값도 모델 쪽).
- 채우는 때: 업로드 트랜잭션(`ingest.ingest_upload`가 추출을 쓴 뒤 `apply_auto_axis`), 목록을 더하거나 고칠 때 사람이 고치지 않은 To-be 문서 전체(`refresh_tobe_axes`). `human`인 문서는 덮지 않는다. 사람이 `PATCH /documents/{id}`로 저장하면 `human` · 날값 비움. 날값 · 표 글은 로그에 남기지 않는다(G10).
- `routers/axis.py`: `GET /api/axis-values`(로그인) · `/api/admin/axis-values` 더하기 · 고치기 · 지우기(`reference.manage`). 지우기는 쓰인 값이면 `axis_value_in_use`.

### 5.10 섹션 추천 — `section_rank.py` · `recommend.py` · `routers/recommend.py`

- **`section_rank.py`는 순수 계산이다**(N8-R1~R5). 점수 글은 두 함수만 짓는다(G15): `build_group_score_text(lines, lang)` — 보이는 언어의 내용 줄(`pick_visible_lines` · `is_content_line`)에서 번호 범위(`get_content_start`)를 떼고 첫 줄을 제목으로 두 번 + 나머지 줄, 2,000자. `build_section_score_text(node, lang, …)` — 섹션 제목 두 번 + `tobe_tree.build_section_text`의 줄(그 언어 줄이 없으면 다른 언어), 3,000자. 둘 다 `normalize_score_text`(`identity_text.normalize_wording` 뒤 소문자)를 거친다. 글 속 아이콘은 자리만 있어 글에 글자가 없다(뗀 것과 같다).
  - `count_grams`: 글자 3-gram(공백 포함, 3자보다 짧으면 글 하나). `build_section_index(entries)`: idf `ln((N+1)/(df+1))+1`, 섹션 벡터 tf × idf를 L2 정규화, 역색인은 numpy CSR(`indptr` · `posting_positions` · `posting_weights`). 섹션이 50개 이상이면 `df > 0.3N`인 gram을 색인에서 뺀다(정규화에는 든다).
  - `rank_sections(group_text, index, allowed_docs, prev_target, limit=3)`: 역색인 내적(코사인) → `allowed_docs` 밖은 0 → 앞 대상이 남은 후보에 있으면 `+0.3 × 최고점`(`prev`) → 점수 내림차순, 같으면 색인 자리(To-be 문서 올린 차례 → 마디 차례) → 0은 뺀다. (마디 id, 근거)만 내고 점수는 밖으로 내지 않는다. AI 후보 수 `AI_CANDIDATE_LIMIT = 8`(N12).
  - `find_prev_target(group_id, document_groups, rows_by_source)`: 같은 문서 앞의 가장 가까운, 내용 줄이 있고 묶음 머리 풀이(`resolve_targets` — 묶음 · 문서 행)가 있는 묶음의 대상 — 여럿이면 마지막, Deleted · N/A면 None. 섹션이 아닌 마디면 후보에 없어 가산되지 않는다.
- **`recommend.py`**: `load_section_index(session, bundle_id, lang)` — 프로세스 메모리 캐시, 열쇠 (묶음, 언어)와 To-be 해시(읽은 To-be 문서 id · 추출 id 목록), 3개까지(LRU — 최악 색인 하나가 상주 약 81MB · 짓는 동안 최고 약 282MB라 backend 2G 안에서 파싱 자식 곁에 남는 몫), 짓기는 열쇠마다 잠그고 스레드에서. `recommend_sections`(`POST /api/bundles/{id}/recommendations`) — 고른 묶음 100개까지, 이 묶음 것이 아닌 묶음 id는 응답에서 빠진다. 후보 문서는 `pick_allowed_docs` = 축 거름 ∩ 사람이 고른 문서(교집합이 비면 사람이 고른 것). **축 거름은 `filter_docs_by_axis` 한 자리**(`axis.filter_candidates_with_flag` — 공장 · 기기마다 한쪽이 비었거나 겹치면 통과, 남는 것이 없으면 전부 · `axis_relaxed`). 사람이 고른 문서는 이 묶음의 읽은 To-be 문서와만 견주고, 고른 문서에 섹션이 없으면 후보도 없다(거름을 버리지 않는다). 매핑에는 쓰지 않는다(G9) — 사람이 후보를 누르면 매핑 저장(`origin`: 근거에 `ai`가 있으면 `ai`, 아니면 `recommended`). AI 보조 순위가 켜져 있으면(6.1) 묶음마다 해시가 맞는 `ai_suggestions`를 `rank_rules.merge_ai_candidates`로 합치고 `deleted_hint` · `ai_pending`(그 묶음의 작업이 대기 · 실행 중 — `_schedule_ai`가 상태와 함께 돌려준다, 화면은 그동안 글 추천 대신 기다림 — P4)을 싣고, 맞는 제안이 없는 미배정 묶음은 `_schedule_ai`가 작업으로 쌓는다(`ai.state` — `off` · `pending` · `ready` · `failed`). 글자 겹침 후보는 AI 후보 수(`AI_CANDIDATE_LIMIT` 8)만큼 내고 화면에는 셋. `_CachedIndex`가 섹션 점수 글의 해시(`text_hashes`)를 함께 둔다. AI 작업이 읽는 입력은 `load_rank_inputs`(추천과 같은 `_rank_groups` → `_build_rank_inputs`) — 그래서 해시가 같다.
  - `evaluate_bundle(session, bundle_id, use_ai=False) -> {top1, top3, doc1, n}`(N13이 쓴다): 묶음 머리에 마디 대상이 확정된 묶음을 다시 돌려 센다. 정답 마디는 `find_section_node`로 섹션으로 올리고, 위에 섹션이 없으면(단계가 있는 Chapter의 Key Point 줄) Chapter로. 앞 묶음 가산은 DB의 확정 그대로, 축 거름은 쓰고 사람의 문서 거름은 없다. 계산만 한다.
- 최악 합성(번호 묶음 1,310개 · 섹션 1,500개, 로컬 sqlite): 색인 첫 짓기 약 0.13초, 묶음 100개 요청 약 0.02초. 글 길이 상한(섹션 1,500개 × 3,000자 · 묶음 100개 × 2,000자, 순수 계산)에서 색인 약 1.5초 · 순위 약 0.3초(`test_recommend_scale.py`, slow).

### 5.11 템플릿 점수 · 옛 꼴 물음 — `extract/template_read.py` · `template_rules.py` · `templates.py` · `side_question.py` · `routers/templates.py`

- 모델(Alembic `0007`): `templates`(`kind` CHECK `SOP` · `WI` · `general`, `file_name` · `size_bytes`, `content`(원본 바이트, 미뤄 읽음 — DB에만), `profile_styles`(템플릿 문단이 쓰는 사용자 정의 스타일), `small_images`(`[{md5, part, content_type}]` — N06 Seed), `self_check`, `uploaded_by` · `uploaded_at`)와 `documents`의 `kind_source`(CHECK `guess` · `human`), `template_facts`(JSON, 미뤄 읽음 — 필요한 곳만 열을 골라 읽는다), `template_score`(`{score, checks, style_share, odd_icons, basis}`), `side_asked`.
- 읽기(`extract/template_read.read_template_facts`, N5-R1): 추출 자식이 `read_docx` 뒤에 같은 바이트를 한 번 더 가볍게 읽는다(추출기 12) — `styles`(customStyle 이름) · `paras`(몸통 모든 문단 `[스타일, 글, 자동 번호, 표 안]`, 20,000개 · 200자에서 자름) · `tables`(바깥 표의 행 · 칸 `{text, has_num, styles}` — 칸 글은 자동 번호 글자를 앞에 붙이고 안쪽 표 글을 이어 붙인다, 200자) · `small_images`(아이콘 크기 그림 MD5, `is_icon_size` — N06이 쓰는 판정 한 곳). 자동 번호 카운터는 메인 추출과 같은 `_Numbering`이다. 이 읽기가 실패해도 업로드는 `ready`다(`worker.run_extraction`이 사실 None · 예외 클래스 이름만 `error_class`로 넘기고 업로드 로그가 남긴다, 점수 없음).
- **판정은 `template_rules.py` 한 곳**(G15, 순수): `check_template`(WI 6 · SOP 5항목, 글 비교는 대소문자 무시) · `compute_score` · `score_template` · `compute_template_refs`(참고 값 — 활성 SOP · WI 템플릿이 없으면 `None`, 템플릿 밖 아이콘에서 아이콘 사전(N06)의 종류도 뺀다) · `guess_doc_kind` · `is_old_format`(score < 50) · `should_ask_side`. 항목 규칙은 코드에 있고 템플릿은 스타일 이름 · 작은 그림 · 자기 점검만 준다.
- `templates.py`: 활성 템플릿(종류마다 가장 큰 id) 읽기 `load_active_templates`, 관리(`create_template` — 라우터가 `ingest.extract_template_file`(같은 자식 · 같은 동시 실행 자리, 보조 변환 없음, 본문 빈 General도 받는 `worker.run_template_extraction`)로 읽은 결과를 넘긴다 · `list_templates` · `delete_template`), `refresh_template_refs`(N5-R8 — `GET /documents`가 부른다, 참고 값을 계산한 템플릿 id 목록 `basis`나 아이콘 사전 지문 `icon_basis`(`template_rules.build_icon_basis`)가 지금과 다르면 점수에 함께 저장한 재료 `ref_inputs`(`template_rules.build_ref_inputs` — 스타일별 문단 수 · 작은 그림)로 다시 매긴다. 사실은 읽지 않는다. 행을 잠그고 다시 읽어 아직 옛 `basis`일 때만 참고 값 칸만 바꿔 쓴다 — 사람의 다시 매기기를 덮지 않게. revision은 그대로), `rescore_document`(종류를 사람이 고치면 그 종류로).
- `side_question.answer_side_question`(N5-R6): 묶음 쓰기의 꼴. `move`는 매핑(`mappings.delete_document_mappings`) · To-be 마디를 지우고 저장된 블록 · 표 · 그림 행을 `asis_lines.SourceBlock` 꼴로 되살려 업로드와 같은 `build_asis_lines` · `write_asis_build`를 부른다(원본을 다시 읽지 않는다). 짐작한 종류(`kind_source` guess)는 As-is 업로드처럼 파일 이름에서 다시 읽고 점수도 그 종류로 매긴다. 기록 `document.side_answer`.
- 결과 Excel: `Documents` 시트 `Template score`(To-be만) · 경고 말 `Old format kept as To-be`, 남은 일 `export.check_old_format_tobe`(`oldFormatTobe`).

### 5.12 바뀌지 않음 — `unchanged_rules.py` · `unchanged.py`

- **`unchanged_rules.py`는 순수 판정이다**(G15 — "바뀌지 않음"은 `judge_unchanged` 하나). 견줄 줄 `CompareLine`(`make_compare_line` — 견줄 글은 `identity_text.normalize_identity(build_compare_text(line, names), number_len)`, `icon_rules.build_compare_text`가 아이콘 자리에 `[이름]`(없으면 `[#md5 앞 8자]`)을 끼운다 — 번호 범위 앞 토큰은 번호 뒤에. 토큰 없는 줄은 글 그대로). 언어끼리만 견주고 neutral As-is 줄은 앞(없으면 뒤) 언어 줄을 따른다. 약한 줄(`is_identity_too_weak` + `WEAK_PHRASES`)은 셈에서 뺀다. 차례로 같은 글의 가장 앞 To-be 줄과 한 번씩 맺고, 못 맺은 `CONTAINED_MIN_CHARS`(15)자 이상 줄은 To-be 줄을 이은 글 안에 **낱말 경계로** 통째로 들어 있으면 맺는다(문단 경계만 다름 — 앞은 처음 · 빈칸, 뒤는 끝 · 빈칸 · 문장부호, 같은 글로 맺은 줄과 앞서 차지한 범위에는 겹치지 않는다). 언어마다의 글 → 자리 · 이은 글은 `TobeIndex`로 마디마다 한 번 짓고 행마다 바뀌는 것(쓴 줄 · 차지한 범위)만 따로 든다. `read_effective_state(row, judgement)`: 사람이 뒤집은 값 > 사람이 적은 Change summary(있으면 바뀜) > 기계 판정(`empty`는 same). `align_with_judgement`: 비교 보기의 쌍 — `align_lines`에서 판정이 같은 글로 맺은 짝(`Judgement.partners`)으로 고치고 이음 안 포함은 `contained`. `align_lines`: 같은 글 쌍의 LIS(뒤에서 세어 길이가 같으면 앞 As-is 줄을 닻으로) → 닻 사이 차례 채우기, 언어끼리만 — 옛 `pair_children`의 번호 끝 마디 단계는 쓰지 않는다.
- **`unchanged.py`**: `load_compare_inputs`가 묶음에서 한 번 읽고(`CompareInputs`) 행마다 `collect_compare_lines(row)`로 모은다. As-is 쪽은 그 행의 As-is 대상 아래 보이는 내용 줄(`pick_visible_lines` · `is_content_line`) 가운데 물려받기(`resolve_targets`) 결과에 그 행의 대상 마디가 든 줄(갈라진 묶음이면 그리로 간 줄만). To-be 쪽은 `tobe_tree.list_subtree_nodes`의 마디마다 제목(줄 마디 빼고 — 섹션 제목은 나무에서 줄이 아니라 마디 제목이라, 제목 줄인 As-is 줄이 견줄 곳이 되게 싣는다) · 줄(그림 · 캡션 · 글 없는 줄 빼고). 줄 토큰의 이름은 `icon_dictionary.load_icon_names`(묶음 > 사전, 출력 언어)를 한 번 읽어 쓴다. `judge_rows`(행 → `UnchangedState`, Deleted · N/A는 None, 마디마다 `TobeIndex` 하나) · `build_compare`(비교 보기 — `align_with_judgement`, 쌍의 자리는 화면 목록의 차례). 판정은 저장하지 않는다(G9) — 저장은 `mappings.unchanged_override` · `change_summary`뿐.
- 최악 자료(번호 묶음 1,310개 · 매핑 행 1,330개, 로컬 sqlite): 행 전부의 판정 약 0.22초(견줄 글은 처음 읽을 때 만들고 As-is에 없는 언어의 To-be 줄은 보지 않는다), `GET /mappings` 약 0.29초 · 0.63MB, 문서째 Chapter로 보낸 행만 있을 때 약 0.1초, 묶음 전부를 줄 3,061개(견주는 언어 1,500여 개)의 Chapter 하나로 보낼 때 판정 약 0.32초 · `GET /mappings` 약 0.35초(`test_unchanged_scale.py`, slow — 1초 안이라 캐시를 두지 않았다).

### 5.13 아이콘 사전 — `icon_rules.py` · `icon_dictionary.py` · `icons.py` · `routers/icons.py`

- **아이콘 판정은 `extract/template_read.is_icon_size` 하나**(G15 — 두 변 모두 `ICON_MAX_EMU = 360_000` 미만, 크기를 모르면 아님). 그림 블록은 `icon_rules.is_icon_block`(크기 신호를 그 판정으로).
- 줄 만들기(N6-R1): As-is는 v1 줄(골든 그대로)을 만든 뒤 `asis_lines._fold_icon_figures`가 아이콘 그림 줄을 걷는다 — 글 속 아이콘은 그 줄의 토큰(`_attach_icon_tokens`, 아이콘만), 품는 줄은 `icon_rules.can_host_icon` 한 곳(글 줄만 — 제목 · 묶음을 여는 줄 · 잡음은 품지 않는다, To-be에서 그런 줄은 마디 제목이다). 그림만 든 문단의 아이콘과 품지 못하는 줄의 글 속 아이콘은 같은 부분의 뒤 글 줄 앞에, 끝까지 없으면 마지막 글 줄 끝(그 부분에 글 줄이 없으면 그림 줄로 남는다). To-be는 `tobe_tree._Collector._add_figure` · `_append` · `finish_icons`가 같은 규칙으로(글 줄이 하나도 없으면 그 마디의 그림 줄), 글 속 큰 그림은 그림 줄이다(U5). 같은 문서를 두 쪽에 올리면 Same text(`tests/test_icon_symmetry.py`).
- **`icon_rules.py`는 순수 규칙**: `resolve_icon_name(md5, lang, bundle_names, dictionary, other_bundles)`(① 묶음 ② 사전 ③ 다른 묶음 제안 ④ 없음 — 토큰 이름은 ①②만, 그 언어 이름이 비면 같은 단계의 다른 언어), `build_name_table` · `name_tokens`(응답 토큰 `{at, md5, name}`), `build_compare_text`(N6-R8), `find_template_icon_seeds`(템플릿의 작은 그림과 Key Symbol 행 칸 글 — `:`와 빈칸을 뗀 영어 이름).
- `icon_dictionary.py`(모델과 규칙만 들인다 — As-is · To-be · 템플릿 · 바뀌지 않음 · 매핑 · Excel이 불러도 고리가 없다): `load_icon_names(session, bundle_id, lang)`(MD5 → 토큰 이름), `load_dictionary_md5s`(템플릿 참고 값), `load_bundle_icon_md5s` · `count_unnamed_icons`(흐름 안 줄의 종류 — `GET /mappings`의 `unnamed_icons` · 남은 일 · Info), `seed_template_icons`(템플릿을 올리는 `templates.create_template`이 부른다 — 없는 종류는 후보 `candidate` · `template`로, 뺀 종류는 되살리고 빈 이름 · 그림을 채운다, 사전 종류는 그대로. 그림 바이트는 템플릿 docx의 그 파트에서 64KB까지), **뺀 종류를 후보로 되살리는 판정 `restore_icon_kind` 하나**(U-e — Restore와 템플릿 업로드가 함께 부른다. 묶음 후보의 Dismiss 표지(origin admin)는 지우고, 템플릿 씨앗은 candidate로).
- `icons.py`: 묶음 판 `load_bundle_icons`(흐름 안 줄 — 묶음에 드는 As-is 줄 · To-be 글 줄 — 의 토큰을 문서 차례로 세어 종류마다 수 · 처음 나온 자리 둘 · 그림을 읽을 문서, 수와 자리는 출력 언어 줄에서 세고 다른 언어 줄에만 나오는 종류는 그 줄로. 자리의 문서 칸은 Excel처럼 번호, 없으면 파일 이름 stem), 이름 쓰기 `put_bundle_icon_name`(묶음 쓰기 — lock · revision · `icons.name` 기록, 둘 다 비면 묶음 이름을 지운다, 묶음에 없는 MD5는 404 `icon_not_found`), 관리 `load_icon_admin`(사전 · 후보 — 템플릿 Seed과 사전에 없는 묶음 이름, 이름 갈래와 묶음 수 · 뺀 것 — 뺀 사람 · 때는 Dismiss가 행을 만든 묶음 후보만) · `add_dictionary_icon`(409 `icon_exists`, 422 `icon_name_required`, 묶음 이름만 있던 종류는 그 묶음 문서에서 그림을 담는다) · `update_dictionary_icon` · `delete_dictionary_icon` · `dismiss_icon_candidate` · `restore_icon_candidate`(Restore — `restore_icon_kind`, 뺀 것이 아니면 404) · `load_admin_icon_image`(사전 행의 그림, 없으면 그 이름을 붙인 묶음 문서의 그림 — 사전 · 묶음 이름 어디에도 없는 MD5는 404).
- `routers/icons.py`: `GET` · `PUT /api/bundles/{id}/icons[/{md5}]`(구성원만, `bundle.admin`도 아니면 404) · `/api/admin/icons`(`reference.manage`, 엔드포인트마다).

### 5.14 참고 매핑표 Seed · 추천 점검(N13) — `seed_sheet.py` · `seeds.py` · `eval_runs.py` · `routers/seeds.py`

- **`seed_sheet.py`(순수)**: 머리 찾기 `detect_sheet_layout(rows)` → `SheetLayout`(머리 줄 · 역할 → 열 · 덜 깊은 As-is 번호 열 `step_more` · 머리 글) — 앞 10줄에서 이름표(`ROLE_NAMES`, 01-evidence §3 이름 그대로)가 가장 많이 든 줄(4개 이상), 같은 이름은 띠 줄 → To-be 문서 열로 양쪽을 가르고, 앞 역할이 가져간 열은 건너뛴다. `read_answer_rows`(합계 줄 · 빈 줄 건너뜀, 빈 문서 칸은 앞 줄의 문서를 잇는다), `list_layout_issues`, To-be 단계 문법 `parse_tobe_step` → `StepRef`(01-evidence §3 표 + 실제 참고 매핑표에 쓰이는 꼴 — 합성 예 `3.1.B` · `3. Definitions` · `3.1, 4.2`), 1:다 `split_numbered`(괄호 밖의 다음 차례 번호만 표시) · `pair_fragments`. 칸 글은 `paragraph_excel.read_cell_text`.
- **`seeds.py`**: Seed 묶음 목록 · 만들기(`bundles.create_bundle(is_seed=True)`) · 지우기, 파일 읽기 `read_sheet_rows`(**`paragraph_excel.check_excel_zip` — `extract.docx_reader.open_safe_zip`의 xlsx 상한 — 를 거친 뒤에만 openpyxl** `read_only` · `data_only`), 미리보기 `preview_sheet`(쓰지 않는다), 칸 글 상한(`seed_sheet.MAX_CODE_CELL_CHARS` 500 · `MAX_TEXT_CELL_CHARS` 5,000 — 잘린 To-be 칸은 To-be 못 찾음), 가져오기 `import_seed_sheet` → `import_answer_rows`: As-is 문서 번호 → 줄(`asis_groups.build_group_key`의 묶음 줄 먼저 · 문서 전체 — `normalize_identity` 같은 글, 없으면 `section_rank` 색인으로 3-gram 코사인 ≥ `SEED_MATCH_MIN` 0.5, 글이 빈 줄은 묶음째) → To-be 마디(`resolve_tobe` — 줄 마디는 `recommend.find_answer_section`으로 섹션, 없으면 Chapter) (줄 맞추기 `match_answer_rows`는 세션 없이 스레드에서) → 묶음마다 줄여(`plan_seed_rows`) **`mappings.apply_mapping_ops`에 `SeedWriteOp` 하나**(origin seed · 기록 한 줄 · 예시 새로 고침이 같은 트랜잭션). 사람이 고친 묶음 · 문서(사람 행이 닿았거나 사람이 지운 대상 `mappings.list_seed_clears` — `_load_seed_state`)는 Seed 행을 지우지도 쓰지도 않는다. 묶음 사유는 저장 길이 묶음을 다시 읽은 뒤에 쓴다(`lock_bundle`의 refresh가 쓰지 않은 값을 버린다).
- **`eval_runs.py`**: 점검할 수 있는 묶음은 Seed 전부 ∪ 부른 사람이 여는 묶음(`bundles.list_visible_bundle_ids` — 묶음 목록과 같은 규칙 `_build_visible_query`, 둘째 규칙을 두지 않는다). 목록 `list_eval_bundles`(그 가운데 매핑이 있는 묶음, `origin`별 수, 종류마다 최근 둘, 상태 done · running · incomplete), 실행 `run_eval` — 글자 겹침 칸은 `recommend.evaluate_bundle` 바로, AI가 켜져 있으면 `sample_eval_groups`(정답 묶음 가운데 `EVAL_MAX_GROUPS` 200, 고정 seed)로 `rank_eval` 작업을 점검 순위 `AI_PRIORITY_EVAL`(사람의 섹션 순위 작업이 미리 돌리기까지 모두 먼저)로 쌓는다(payload `eval_run_id`). 점검 한 번은 고른 묶음이 여럿이어도 `request_id` 하나다(상단 바 한 줄).
- `recommend.evaluate_bundle(session, bundle_id, *, use_ai, group_ids, ai_rankings)`: 정답(`_load_eval_answers`)과 후보 길(`_rank_groups`, 사람의 문서 거름 없음)이 추천과 같다. `use_ai`면 작업이 받은 순위를 `merge_ai_candidates`로 합쳐 센다 — AI 호출은 작업이 한다(호출 동안 DB 연결을 잡지 않게).
- `routers/seeds.py`: `/api/admin/seeds[/{id}[/sheet|/import]]` · `/api/admin/eval[/runs]` — 엔드포인트마다 `reference.manage`. 파일을 읽는 동안 DB 연결을 놓는다(미리보기).

## 6. AI 층 — `app/sop/ai/`

- `llm.py`: 원문을 구분 줄(`<<<DATA nonce>>>`)로 감싼 사용자 메시지(`wrap_data` · `build_messages(prompts, payload)`), 호출 재시도와 실패 코드(`call_llm` → `AiCallFailed(code)`), 응답을 정해진 JSON 필드로만 읽기(`parse_reply`), 저장할 수 있게 다듬는 글 칸 `AiStr`. 로그에는 기능 이름·시도 번호·실패 코드·예외 클래스 이름만.
- `runner.py`: 작업의 계약 — `AiCallFailed`와 `JobHandler` 프로토콜(`load(session, job)` → `compute(job, loaded)`(세션 없음) → `apply(session, job, loaded, computed)`)과 실행 루프(옛 v1에서 옮김): `claim_next_job`(queued 중 (`priority`, `id`) 첫 작업을 running으로) → `process_job`(세 단계, `load`가 None이면 `stale`, `apply`는 묶음을 `with_for_update`로 잠근 세션에서 상태를 돌려준다, `AiCallFailed`는 그 코드로 · 그 밖의 예외는 `internal`로 실패) · `run_ai_worker`(동시 `AI_MAX_CONCURRENCY`) · `run_jobs_until_idle`(시험) · `requeue_running_jobs`(기동 때, 시도 `MAX_JOB_ATTEMPTS` 3을 넘으면 `interrupted`로 실패). `is_section_rank_on()` = `ai_enabled and ai_section_rank_enabled`.
- `jobs.py`: 큐의 DB 쪽 — `enqueue_group_jobs`(10개씩 · 한 `request_id`(여러 묶음의 요청은 부른 쪽이 같은 값을 넘긴다) · 앞 덩이 사람 순위 / 나머지 `rest_priority`(기본 미리 돌리기)), `load_group_job_state`(대기 · 실행 중 묶음, 최근 실패 묶음 — 시각 견주기는 DB에서, 대기 중 미리 돌리기 작업), `promote_jobs`, 상단 바 `list_recent_requests`(구성원 묶음, 하루 안 — 내가 요청한 `rank_eval`은 구성원이 아니어도. 최신 요청 50개를 먼저 고르고 그 요청들의 작업을 DB에서 (요청, 묶음, 상태, 실패 코드)로 센다 — 작업 행 수로 자르지 않아 큰 점검이 사람의 요청을 밀어내지 않는다. 대표 묶음은 요청이 처음 쌓은 묶음, `bundle_ids`는 든 묶음 전부).
- `handlers.py`: 작업 종류 → 핸들러 표 `HANDLERS` — `section_rank`(6.1) · `rank_eval`(추천 점검의 AI 칸, 5.14).
- `rank_rules.py`(순수): `compute_input_hash` · `hash_section_text`, 프롬프트(`SYSTEM_PROMPT` · `READING_NOTE` · `build_rank_payload` · `format_example_line`), 응답 읽기 `parse_rank_reply`, 합치기 `merge_ai_candidates`.
- `section_rank_job.py`: `SectionRankHandler`(6.1)와 함께 쓰는 프롬프트 재료 `load_prompt_groups` · 묻기 `ask_section_rank` · `collect_examples`.
- `rank_eval_job.py`: `RankEvalHandler`(5.14) — load `recommend.load_eval_rank_inputs`(예시는 묶음째 뺌) → compute `ask_section_rank`(기능 `rank_eval`) → apply `evaluate_bundle(use_ai=True, group_ids=덩이, ai_rankings=답)`의 수를 `eval_runs` 행에 더하고, 같은 점검(payload `eval_run_id`)의 다른 덩이가 모두 done이면 `finished_at`(failed · stale · cancelled가 있으면 비워 둔다 — incomplete). 매핑 · 제안 행에는 쓰지 않는다.
- `similarity.py`: 글자 2-gram Dice와 임베딩 코사인(순수).
- `constants.py`: 호출 재시도 수 · 대기, 응답 글자 상한, 실행기 주기 `AI_POLL_SECONDS`, `MAX_JOB_ATTEMPTS`, 실패 묶음을 다시 쌓기까지 `AI_FAILED_RETRY_SECONDS`(300).
- 불변식(새 AI 종류 · 쓰기 경로를 더할 때): 사내 모델로만, `call_ai_recorded`를 거쳐 사용량 행, 호출 동안 DB 연결을 잡지 않음, `compute`는 세션 없음, AI는 제안 행에만 쓰고 매핑에는 사람의 저장만(`test_ai_handlers_never_write_mappings` — `app/sop/ai/`가 `Mapping` 모델 · `app.sop.mappings`를 들이지 않는다), 응답은 정해진 필드로만 읽고 모든 글자는 `replace_unstorable_chars`, 로그에는 ID·건수·상태 코드·예외 클래스 이름만(`logger.exception` 금지), 점수는 응답과 로그에 싣지 않음, AI가 꺼져도 화면과 Excel이 돈다.

### 6.1 AI 보조 순위(N12) — `examples.py` · `ai/section_rank_job.py` · `recommend.py`

- 켜고 끄기: `AI_SECTION_RANK_ENABLED`(기본 false, `AI_ENABLED`와 함께 참일 때만). 꺼져 있으면 추천은 글자 겹침만, 작업이 쌓이지 않는다(D13 — 첫 운영 배포는 끈 채).
- **예시 `examples.py`**: `refresh_examples(session, bundle_id, group_ids)` — 그 묶음들의 예시를 지우고 지금 매핑으로 다시 쓴다(`read_group_state`가 assigned면 대상마다 묶음 점수 글 전체, split이면 대상마다 그 대상으로 간 내용 줄의 점수 글, 그 밖은 없음). 묶음 쪽 글은 `build_group_score_text`(1,000자), To-be 쪽은 `load_node_briefs`(라벨 `format_step_no`, 제목, 섹션 글 첫 줄들 300자). Seed 묶음(`is_seed`)이면 `source = seed`. `refresh_document_examples`(As-is 손질 뒤 그 문서의 묶음 전부와 사라진 묶음), `rebuild_bundle_examples`와 `scripts/rebuild_examples.py`(한 번 돌리기). 새로 고침은 내용이 그대로인 행을 두고(id도 그대로) 달라진 행만 지우고 더한다. 찾기는 `load_example_index`(프로세스 메모리, 열쇠 (max(id), 행 수) — 낡았으면 추천 요청은 지난 색인으로 답하고 뒤에서 짓고(`_rebuild_in_background`), AI 작업은 `wait=True`로 기다린다) + `find_examples(index, query_text, lang, k=4, exclude_group_id, exclude_bundle_id)` — `section_rank`의 색인 · 점수를 그대로 쓴다(같은 3-gram TF-IDF), 같은 언어 먼저, 0점은 빼고, 자기 묶음 · 묶음째 빼기.
- **작업 `section_rank`**: load — `recommend.load_rank_inputs`(후보 위 8 · 예시 · 해시 — 해시는 후보 (id, 글 해시) 집합과 예시 내용 집합, 차례 · 예시 id는 넣지 않는다. `RankInput.should_ask` = 미배정(머리 · 줄 모두) · 글 있음 · 후보 있음) 가운데 같은 해시의 제안이 이미 있는 묶음을 빼고 후보 요약(`load_node_briefs`, 150자)으로 프롬프트를 짓는다. compute — `ensure_llm_enabled` → `call_llm`(기능 `section_rank`, `call_ai_recorded`를 거친다) → `parse_rank_reply`(못 읽으면 `invalid_reply`로 작업 실패). apply — 입력을 다시 읽어 해시가 지금과 같은 묶음만 `ai_suggestions` 한 행(앞 행을 갈아 씀, 답이 없으면 빈 제안). 하나도 못 쓰면 `stale`. 매핑 · revision은 건드리지 않는다.
- 프롬프트는 영어(`SYSTEM_PROMPT` + 읽는 법 · 답 꼴), 데이터 구간에 `examples`(`OLD: … → NEW: <종류> <라벨> "<제목>"` · `→ Deleted` · `→ N/A`)와 `groups`(id · 문서 종류 · 글 600자 · 후보 `{id, doc_no, label, title, head}`). 예시 · 묶음 글은 사내 모델에만 가고 로그 · 응답에 없다(`test_replies_and_logs_carry_no_text_or_score`).

## 7. 사내 AI 호출·사용량 — `app/ai_client.py`·`app/ai_usage.py`

- OpenAI 호환 사내 GLM 호출(`call_ai`)과 임베딩 호출(`call_embeddings`, `EMBED_*`, 같은 동시성 세마포어) + 호출 1건당 `ai_usage_events` 한 행(원문 없음).
- 사용량은 `record_ai_usage`가 자기 짧은 세션으로 남긴다.

## 8. 체크리스트 상세

### 8.1 새 `/api/admin/*` 엔드포인트

- 라우터 단 게이트가 없으니 엔드포인트마다 권한 의존성이 필수다. `test_every_admin_route_rejects_a_user_without_permissions`가 권한 없는 사용자로 전 라우트를 순회해 누락을 잡는다.
- `/api/access/*`는 라우터 단에 `permission.manage`가 걸려 있다.

### 8.2 모델 변경 = Alembic 리비전 필수

- `backend/alembic/versions/`에 장부(`docs/superpowers/plans/2026-12-03-v2-ledger.md`)의 번호로 `--rev-id 000N`을 만든다(`create_all`은 쓰지 않는다 — `test_invariants.py`). 기준선은 `0001_v2_baseline.py`이고 그 뒤는 더하기만 한다.
- 모델과 마이그레이션이 어긋나면 `test_models_match_migrations`(`compare_metadata`)가 잡지만 **CHECK 제약 차이는 못 잡는다** — 제약을 건드리면 마이그레이션된 DB에 직접 부딪쳐 보는 테스트를 둔다(`test_migrations.py`의 `test_bundle_constraints_hold_in_migrated_db` 꼴).
- sqlite에서 autogenerate한 불리언 `server_default`는 `sa.text('0')`으로 나온다 — postgres가 거절하므로 `sa.false()`로 고친다.
- 시각 컬럼은 `DateTime(timezone=True)`.
- `batch_job_runs`는 백업 사이드카가 psql로 쓰는 계약이라 컬럼을 바꾸면 `scripts/db-backup.sh`의 INSERT도 함께 바꾼다.
- v2가 운영에 오른 뒤에는 기존 행을 지우거나 바꾸는 리비전은 사용자 승인을 받는다(루트 CLAUDE.md).

### 8.3 묶음 API와 거절

- 거절은 `errors.raise_rule(status, code, **context)`로만 낸다 — `detail={"code", ...문맥}` 한 가지 모양이고 프런트가 `rule.<code>` 문구로 바꾼다. `app/sop`과 `routers/bundles.py` · `tobe.py` · `mappings.py`에서 `HTTPException`을 직접 던지지 않는다(`test_invariants.py`). 묶음 아래 라우터를 새 파일로 더하면 그 검사의 경로 목록에도 더한다.
- 입력 형식 오류는 FastAPI 기본 422다(`BundleUpdateIn`은 `extra="forbid"` — `output_lang`을 보내면 422).
- DB까지 가는 새 글자 입력 칸은 `schemas.NO_NUL`/`NoNulStr`을 쓴다(`StringConstraints` 뒤에 `NO_NUL`). Postgres text는 NUL과 짝 없는 서로게이트를 담지 못하고 sqlite는 받아 줘 시험에 안 보인다.
- API를 더하거나 바꾸면 `docs/architecture/api-contract.md`의 그 절을 같은 커밋에서 고친다.

### 8.4 판정은 한 곳에

- 제품 명세 §3 G15가 이름 붙인 판정(묶음 열쇠 `build_group_key` · 섹션 `find_section_node` · Step No. 꼴 `format_step_no` · 같은 글 `normalize_identity` · 아이콘 `is_icon_size` · 템플릿 `check_template` · 물려받기 `resolve_targets` · 바뀌지 않음 `judge_unchanged`)은 그 이름의 함수 하나만 둔다. 화면은 서버가 계산해 보낸 값을 그린다.
- 화면이 사본을 꼭 둬야 하면: `scripts/dump_rule_cases.py`에 사례를 더하고 `.venv/bin/python -m scripts.dump_rule_cases`로 `frontend/src/lib/rule-cases.json`을 다시 뽑는다 — 뽑지 않으면 `tests/test_rule_cases.py`가, 사본이 다르면 `rule-cases.test.ts`가 실패한다. 지금 사본은 `identity_text.normalize_identity` 하나다.
- 빈 글자 판정은 `segment.is_blank_char`·`has_visible_char`·`INVISIBLE_CHARS`(`isspace()`를 새로 쓰지 않는다 — `test_invariants.py`).

### 8.5 AI 호출

- 사내 모델로만 부른다(외부 모델 금지). 직원 실명(`name`·`korean_name`)·로그인 ID는 그 기능에 필요할 때만 싣는다(사용자 결정 2026-11-26, 전에는 실명 금지). 사내 AI로 부여 읽기(`access/grant_ai.py`)는 관리자의 글과 역할 이름·권한 키를 보내고, 직원 명단은 보내지 않는다 — AI가 글에서 옮겨 쓴 이름·ID·부서는 서버가 응답을 받은 뒤 직원·부서 표에 맞춘다.
- 호출은 `call_ai_recorded`를 거쳐(검사: `test_invariants.py`) 사용량 행을 남기고(실패도 `ok=false`), 사용자에게 보이는 오류는 AI 주소·토큰을 뺀 문구다.
- **AI 호출 동안 DB 연결을 잡지 않는다** — `call_ai_recorded`는 세션을 받지 않고, 요청 세션을 쓴 핸들러는 호출 직전 `await session.close()`로 돌려준다(`ping_ai`).

## 9. 옛 v1에서 옮길 것 (태그 `v1-final`)

옛 모듈은 옛 모델(`app/sop/models.py`의 35개 표)과 서로를 들여와 파일째로는 남기지 않았다. 아래 순수 부분은 쓰는 모듈이 `git show v1-final:backend/app/sop/<파일>`에서 가져와 새 표에 맞춘다(제품 명세 §4 "옮겨 쓰는 것").

| 옛 자리 | 가져올 것 | 쓰는 곳 |
|---|---|---|
| `units.py` | `_build_unit_rows` · `get_noise_langs` · `_mark_noise` — **옮김**(`asis_lines.py`, 5.5) | As-is 줄 · 번호 묶음 |
| `refs.py` | `find_ref_section_lines` · `list_ref_section_blocks` · `find_leading_number` · `SectionLine` · `SENTENCE_KINDS` · `REF_LANG` — **옮김**(`refs.py`) | As-is 줄 |
| `written.py` · `children_plan.py` | `rank_new_candidates` · `pair_children` · `find_children` — **새로 짰다**(글자 3-gram TF-IDF, 5.10). 2-gram · 임베딩 하한은 옮기지 않았다 | 섹션 추천 |
| `ai/runner.py` · `ai/jobs.py` | 실행 루프 · 쌓기 — **옮김**(`ai/runner.py` · `ai/jobs.py`, 6절). 취소 · 다시 시도 · 계획 작업은 옮기지 않았다 | AI 보조 순위 |
| `paragraph_excel.py` | 문단 Excel 시트 짜기(`build_paragraph_sheet`) | As-is 손질 |
| `editing.py` · `spans.py` | 나누기 · 붙이기의 규칙(`_plan_split` · `_build_draft` · `_build_merged_draft`)과 범위 계산 — **옮김**(`asis_edit.py` · `asis_spans.py`, 5.5). 한/영 짝 · 칸 안 순서 · AI 나누기 · 번호 고치기는 옮기지 않았다 | As-is 손질 |
| `scripts/measure_extraction.py` | 실제 문서의 추출 숫자를 재는 로컬 도구 | 필요할 때 |

## 10. 시드와 시험

- `scripts/reset_db.py`: 로컬 데모 DB를 Alembic base로 내렸다 head로 올리고 dev 디렉터리 · 데모 권한을 시드한다. 옛 v1 DB면(기동 가드와 같은 판정 `SchemaState.is_v1`) 표를 모두 지우고 기준선부터 만든다. HR 직원이 든 postgres는 거절한다(운영 의심).
- `scripts/seed_v2_demo.py`: 합성 묶음 둘(`SYNTHETIC …`, ko 하나 · en 하나, owner `qa.member` · editor `qa.lead`)과 `qa.member`의 `bundle.create` 부여, 묶음마다 데모 문서 넷(`seed_demo_documents` — 앱의 업로드 흐름 `ingest_upload`로 올린다, To-be 둘은 그 흐름에서 섹션 나무가 생긴다). 영어 묶음에는 데모 매핑(`seed_demo_mappings` — 배정됨 · 1:다 + 덧붙인 사유 · 갈라짐 · Deleted, 앱의 저장 흐름 `save_mappings`로)을 넣고 한글 묶음은 미배정으로 둔다. `--worst`를 붙이면 최악 합성 묶음(`seed_worst_bundle` — `synthetic_worst.build_worst_documents` 50문서)을 하나 더 만든다(배정 화면 첫 그림 재기 — 스모크는 이 묶음이 없는 시드를 전제한다). 멱등.
- 공식 템플릿(N05): 시드의 `seed_templates`가 템플릿이 없을 때 합성 SOP · WI · General 템플릿(`synthetic_tobe.TEMPLATE_BUILDERS` — 자리 표시 글, `SYN_` 스타일, 쓰지 않는 잡음 스타일 둘, Key Symbol 아이콘 셋)을 문서보다 먼저 올린다. 옛 꼴 물음을 보이는 합성 옛 꼴 문서 `synthetic_tobe.build_old_format`(변경 요약 표 + 타자 번호 제목 — SOP 20점)은 시드가 올리지 않고 스모크가 `demo_docs`로 쓴다.
- `scripts/demo_docs.py`: 데모 문서 넷(As-is `SOP-QA-0101`(아이콘 0.8cm · 그림 5cm × 3cm) · `SOP-QA-0102`(변경 추적), To-be `SYNTHETIC_tobe_WI-QA-0201.docx` · `SYNTHETIC_tobe_SOP-QA-0101.docx`)의 합성 DOCX. 화면 스모크가 `python -m scripts.demo_docs <폴더>`로 파일을 쓴다. `AUTH_MODE=dev`가 아니면 거절한다. 서버에서 돌리지 않는다.
- `scripts/synthetic_asis.py`: 번호 묶음 데모 As-is 셋(한/영 연달아 · 영어만 · 한/영 반쪽, `ASIS_DEMO_DOCUMENTS`) — 시드의 `seed_asis_documents`가 묶음마다 올린다.
- `scripts/synthetic_tobe.py`: 공식 WI · SOP 템플릿의 구조를 코드로 다시 만든 합성 To-be(`build_tobe_wi` · `build_tobe_sop` — 나무가 수용 기준 그대로 생긴다: WI 마디 18 · SOP 마디 16). 구조만 따르고 회사 이름 · 꼬리말 표시 · 안내 문구는 없으며 스타일 이름은 `SYN_` 접두다. 명세(`WiSpec` · `SopSpec`)를 지어 `build_wi` · `build_sop`에 넘기면 다른 규모로 만든다. `scripts/synthetic_worst_tobe.py`: 최악 규모 To-be 쪽(문서 40 · 섹션 1,500) `build_worst_tobe_documents()` — As-is 쪽 최악 자료가 이어 쓴다.
- `scripts/synthetic_worst.py`: 최악 합성 묶음(G17) — As-is 10문서 · 약 8,000줄 · 묶음 1,310개(`build_worst_asis_documents`), To-be 쪽(`build_worst_tobe_documents`)은 `synthetic_worst_tobe.py`가 만든다(40문서 · 섹션 1,500개). `python -m scripts.synthetic_worst <폴더>`.
- `scripts/check_group_keys.py`: 실사례 묶음 열쇠 점검(로컬, 숫자만) — `<As-is 폴더> <참고 매핑표.xlsx> [--layout A|B|C|D]`. 참고 매핑표 꼴은 앱과 같은 `seed_sheet.detect_sheet_layout`으로 찾고 `--layout`은 덮어쓸 때만. 줄 만들기 · 묶음 열쇠를 바꾼 브랜치는 머지 전에 사람이 이 PC에서 돌린다.
- `scripts/synthetic_answer_sheets.py`: 합성 참고 매핑표 넷 `SYNTHETIC_answer_layout{A..D}.xlsx`(N13-R9 — 시험 · 화면 스모크가 쓰는 유일한 참고 매핑표, G11)와 Seed 묶음 문서 셋(`SEED_DEMO_DOCUMENTS`), 줄마다 가져오기 갈래(`ANSWER_LINES[].expect`)와 수의 정답 `EXPECTED_COUNTS` · 꼴마다 머리 찾기 정답 `EXPECTED_LAYOUTS`. `python -m scripts.synthetic_answer_sheets <폴더>`(파일과 `expected_counts.json`).
- `scripts/synthetic_docx.py`: python-docx로 합성 DOCX를 만드는 부품(문단 · 표 · 텍스트 상자 · 그림 · 크기 정한 그림 · 변경 추적 문단 · 사용자 정의 스타일 `add_style` · 자동 번호 목록 `add_number_list` · XML로 짠 표 `append_table_xml` · 작은 아이콘 `draw_icon`, 같은 입력이면 같은 바이트). `tests/docx_factory.py`는 XML을 직접 짜는 낮은 수준의 팩토리다(변경 추적 `inserted` · `deleted` · `moved_paragraph` · `format_changed`, 크기 정한 그림 `make_drawing_run(cx, cy, anchor)` · `make_vml_picture_run`).
- 골든 `tests/golden/`: As-is 줄 v1 대조(`asis_cases.py` 합성 몸글 — v1 docx_factory에도 있는 부품만, `capture_v1_asis.py` 뜨는 스크립트, `asis_v1.json`). 규모 시험은 `@pytest.mark.slow`(`tests/test_asis_scale.py`, `-m "not slow"`로 뺀다).
- 시험: `tests/conftest.py`의 세션 `client`(lifespan이 마이그레이션 · dev 시드), `clean_bundles` · `clean_directory` · `demo_access` · `enforce` 픽스처. 묶음 시험은 `enforce` + `APP_SYSADMINS=dev.admin`으로 돈다(판정을 끄면 dev 모드는 모두가 `bundle.admin`이라 "구성원만 연다"가 보이지 않는다). 공용 도우미 `tests/sop_helpers.py`(`OWNER` · `EDITOR` · `OUTSIDER` · `ADMIN` 헤더, `create_bundle` · `get_bundle` · `add_member`).
- 규모 시험은 `@pytest.mark.slow`(conftest가 표시를 등록한다) — 평소 실행에도 돌고, 빼려면 `-m "not slow"`. 숫자는 `-s`로 본다.
- 소스 불변식 `tests/test_invariants.py`: `isspace` 금지, `create_all` 금지, `call_ai_recorded` 거치기, `compute`는 세션 없음, `raise_rule`, `app/sop` 로그에 `logger.exception` 금지, `# noqa`에 사유, **`raise_rule`의 코드마다 프런트 `rule.<code>` 문구가 en · ko 둘 다 있는지**(`frontend/src/lib/i18n-messages.ts`를 읽어 대조).
- 로깅: `configure_timing_log`(`app/timing_log.py`, lifespan)가 `app` 로거에 INFO와 한 줄 핸들러(시각 · 수준 · 이름 · 메시지)를 한 번만 달아 `app.*`의 `logger.info`가 찍힌다(루트는 WARNING). `app.timing`은 JSON 핸들러만 쓰고 `propagate=False`. INFO에도 원문 · 프롬프트 · 점수 없이 id · 건수 · 상태 코드만(G10).
