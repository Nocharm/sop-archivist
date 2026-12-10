# backend 코드 구조 상세

> [`backend/CLAUDE.md`](../../backend/CLAUDE.md)가 줄여 싣는 내용의 원문이다(살아 있는 문서). 이 문서가 설명하는 구조(모듈·흐름·규칙이 사는 자리)가 바뀌면 `backend/CLAUDE.md`와 함께 같은 커밋에서 고친다. 경로 표기는 `backend/CLAUDE.md`와 같다 — `app/…`·`tests/…`·`alembic/…`은 `backend/` 아래, `scripts/db-backup.sh`·`docs/…`·`rules/…`는 저장소 루트.
>
> v2(섹션 매핑, 제품 명세 `docs/superpowers/specs/2026-12-03-sop-mapping-v2-design.md`)는 모듈마다 표와 서비스를 더해 간다. 이 문서는 **지금 있는 것**만 싣고, 모듈이 더한 것은 그 모듈이 절을 더한다. 옛 v1(문장 잇기 · 검토)의 구조는 태그 `v1-final`의 이 문서에 있다.

## 1. 기동과 라우터 — `app/main.py`

- lifespan 차례: 타이밍 로그 설정 → `db.run_migrations`(스레드) → (dev 모드만) dev 디렉터리 시드 → 끊긴 AI 작업 회수(`ai.runner.requeue_running_jobs`, AI가 꺼져 있어도) → HR 동기화 스케줄러(HR이 설정됐고 주기가 0보다 클 때) → AI 작업 실행기(`run_ai_worker`, `AI_ENABLED`와 `AI_SECTION_RANK_ENABLED`가 함께 참일 때만 — `ai.runner.is_section_rank_on`).
- `db.run_migrations`는 `upgrade head` 전에 **옛 v1 DB인지** 본다(`read_schema_state` → `SchemaState.is_v1`): `alembic_version`에 리비전이 찍혀 있고, v1에만 있던 표(`V1_MARKER_TABLE = "unit_decisions"`)가 있거나 v2 기준선의 표(`V2_MARKER_TABLE = "bundles"`)가 없으면 v1이다 → `OldSchemaError`. lifespan은 `old v1 schema found (revision <값>); wipe the database first — docs/deploy/v2-reset.md` 한 줄을 남기고 기동을 멈춘다(DB에는 손대지 않는다). 빈 DB와 v2 DB는 그대로 올린다.
  - **리비전 번호로는 가리지 않는다.** v2 번호(`0001`~)가 옛 번호(`0001`~`0043`)와 겹치고, v2 DB의 리비전이 이 코드보다 앞선 경우(이미지를 되돌림)를 v1으로 읽으면 "DB를 비우라"는 틀린 안내가 나간다 — 그런 DB는 Alembic이 제 오류(`Can't locate revision`)로 멈추게 둔다.
  - 두 표 이름은 가드의 근거다 — v2에 `unit_decisions`라는 표를 만들지 않고 `bundles` 표의 이름을 바꾸지 않는다.
- 라우터는 `app/routers/`: `auth`·`me`·`directory`·`access`·`admin`과 묶음 `bundles`(`/api/bundles`) · 문서 `documents`(`/api/bundles/{id}/documents` · `/api/documents/{id}`) · As-is `asis`(`/api/bundles/{id}/asis`) · To-be 섹션 나무 `tobe`(`/api/bundles/{id}/tobe` · 찾기용 묶음 줄 `/api/bundles/{id}/tobe/lines` · `/api/tobe-nodes/{id}/lines`) · 매핑 `mappings`(`/api/bundles/{id}/mappings` · `/api/justification-phrases`) · 섹션 추천 `recommend`(`/api/bundles/{id}/recommendations` — AI 보조 순위가 켜져 있으면 작업 행을 쌓아 커밋한다) · 결과 Excel `export`(`/api/bundles/{id}/export/preview` · `/export.xlsx`) · 공장 · 기기 `axis`(`/api/axis-values` · `/api/admin/axis-values`) · 공식 템플릿 `templates`(`/api/admin/templates`) · AI 작업 목록 `ai_jobs`(`/api/ai/jobs/recent`). `GET /api/health`.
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

- `constants.py`: `MEMBER_ROLES = ("owner", "editor")`, `OUTPUT_LANGS = ("ko", "en")`, 문서의 `DOC_SIDES = ("asis", "tobe")` · `DOC_KINDS = ("SOP", "WI", "other")` · `DOC_STATUSES = ("ready", "rejected", "failed")`와 추출 · 쪼개기가 쓰는 값(`LANGUAGE_LAYOUTS` · `BLOCK_PARTS` · `BLOCK_KINDS` · `BULLET_SYMBOLS`), As-is 줄의 `ASIS_LINE_KINDS` · `LINE_LANGS` · `NUMBER_SOURCES` · `TABLE_READ_AS` · `FRONT_KEY` · `OUTSIDE_FLOW_PARTS`, As-is 손질의 `ASIS_EDIT_OPS` · `GROUP_KEY_MAX`, To-be 나무의 `TOBE_LEVELS` · `TOBE_LINE_KINDS`, To-be 구조 고침의 `TOBE_EDIT_OPS`. DB CHECK · 검증 · 화면이 이 튜플을 단일 소스로 쓴다.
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
- `models.py`(Alembic `0005`, 매핑 · 사유 목록):
  - `mappings` — `bundle_id` FK CASCADE, `source_kind`(CHECK `MAPPING_SOURCE_KINDS` = `document` · `paragraph` · `line`) · `source_id`(FK 없음 — 그 대상을 지우는 서비스가 매핑도 지운다), `target_kind`(CHECK `MAPPING_TARGET_KINDS` = `paragraph` · `deleted` · `na`) · `target_paragraph_id`(`doc_paragraphs` FK CASCADE, 0016), `position`, `justification_extra`(사람 Justification 전체 — 2026-12-06), `unchanged_override`(CHECK `UNCHANGED_OVERRIDES`, "바뀌지 않음" 모듈이 쓴다), `origin`(CHECK `MAPPING_ORIGINS` = `human` · `recommended` · `ai`), `created_by` · `created_at` · `updated_by` · `updated_at`. CHECK `target_paragraph`(paragraph이면 문단이 있고 아니면 없다). 0016이 `change_summary` · `seed_line_label` 열과 origin `seed`를 버렸다.
  - `justification_phrases` — `text`(유일, 빈 글자를 접은 꼴), `lang`(CHECK `ko` · `en`), `use_count`, `last_used_at`(색인), `created_by`, `active`.
- `models.py`(Alembic `0008`, 아이콘 사전 — 5.13): `icon_kinds`(PK `md5`, `name_ko` · `name_en`, `origin` CHECK `template` · `admin`, `status` CHECK `candidate` · `active` · `dismissed`(색인), `sample`(그림 바이트 64KB 이하, 미뤄 읽음), `content_type`, `created_by` · `created_at`) · `bundle_icon_names`(PK (`bundle_id` FK CASCADE, `md5` 색인), `name_ko` · `name_en`, `named_by` · `named_at`).
- `models.py`(Alembic `0010`, AI 보조 순위 — 6절): `ai_jobs`(`bundle_id` FK CASCADE, `kind` CHECK `AI_JOB_KINDS` = `section_rank`, `status` CHECK `AI_JOB_STATUSES`, `paragraph_ids`(0016이 `group_ids`에서 바꿈) · `payload` JSON, `attempts`, `error`(정해진 짧은 코드), `requested_by`, `request_id`(색인), `priority`(작을수록 먼저 — `AI_PRIORITY_USER` 1 · `AI_PRIORITY_BACKGROUND` 5 · 추천 점검 `AI_PRIORITY_EVAL` 9, 칸에 CHECK가 없어 값만 더했다), `background`, `created_at` · `started_at` · `finished_at`, 색인 (`status`, `priority`, `id`) · (`bundle_id`, `finished_at`)) · `ai_suggestions`(`bundle_id` FK CASCADE, `paragraph_id` 유일 · `doc_paragraphs` FK CASCADE(0016), `job_id` FK SET NULL, `ranking` JSON 문단 id 3개까지, `deleted_likely`, `input_hash`, `created_at`) · `mapping_examples`(`source` CHECK `bundle` · `seed`, `bundle_id` FK CASCADE, `group_id`(색인, FK 없음), `lang`, `asis_text`(1,000자), `target_kind`, `tobe_kind`(NULL 또는 `DOC_KINDS`), `tobe_label` · `tobe_title` · `tobe_head`(300자), `created_at`).
- `models.py`(Alembic `0016`, 한 문단 모델 — 5.6): `doc_lines` · `doc_paragraphs` · `line_tables` · `structure_edits`를 더하고, `mappings`(To-be 대상 `target_paragraph_id`) · `ai_suggestions.paragraph_id` · `ai_jobs.paragraph_ids` · `mapping_examples.paragraph_id`를 문단 열쇠로 바꾼다. **기존 행을 지운다**(문서와 그 아래 전부 · 씨앗 묶음, 사용자 결정 2026-12-10 — 운영 배포는 백업 확인 후 다시 승인). 옛 표 `asis_lines` · `asis_groups` · `asis_tables` · `asis_edits` · `tobe_nodes` · `tobe_lines` · `tobe_edits` · `seed_imports` · `seed_clears` · `eval_runs`, 열 `bundles.is_seed`, CHECK 값 `rank_eval`(AI 작업 종류) · `seed`(매핑 출처 · 예시 출처)도 이 리비전이 버렸다(downgrade는 옛 표를 비어 있는 채로 되살려 base ↔ head가 돈다).
- 앱 공통 표 10개는 `app/models.py`: `employees` · `departments` · `batch_job_runs` · `hr_sync_runs` · `roles` · `role_permissions` · `access_grants` · `access_audit_events` · `login_records` · `ai_usage_events`.

### 5.2 묶음 — `bundles.py` · `membership.py` · `events.py` · `routers/bundles.py`

- `membership.require_bundle_role(*roles, admin=False)`: 순서는 계정 활성(403 `inactive_account`) → 구성원(404 `bundle_not_found`) → 역할(403 `role_required`). 구성원이 아니면 있는 묶음도 없는 묶음과 같은 404다. `admin=True`면 `bundle.admin`을 가진 사람은 구성원이 아니어도 지난다(읽기 · 삭제 길만 그렇게 연다).
- `bundles.py`: 목록(`list_visible_bundles` — 내가 구성원인 묶음, `bundle.admin`이면 전부, Seed 묶음은 `reference.manage`에게만), 응답 짓기(`build_bundle_out`), 만들기(`create_bundle` — 만든 사람이 `owner`, 코드는 id가 정해진 뒤 같은 트랜잭션에서 채운다), 고치기(`update_bundle`), 구성원(`put_member` — 더하기 · 역할 바꾸기, `remove_member`. 묶음을 열 수 있는 owner — 활성 직원 — 가 하나는 남아야 한다: `_has_other_active_owner`, 아니면 409 `last_owner`. owner 혼자 남은 사람이 퇴직하는 경우는 막지 못한다 — `bundle.admin`이 지우거나 관리자가 손본다). 커밋은 라우터가 한다.
- **쓰기의 꼴**: `lock_bundle`(Postgres `FOR UPDATE`, sqlite는 다시 읽기만) → `errors.check_revision("bundle", …)`(다르면 409 `revision_conflict`, `conflicts=[{entity, id, current_revision}]`) → 바꾸기 → `bundle.revision += 1` → `events.record_event(kind, payload)`. 묶음 아래에 표를 더하는 모듈도 같은 꼴로 쓴다(여럿이 함께 고쳐도 서로 덮어쓰지 않게 — 제품 명세 §3 G18, 착수 결정 K1).
- 기록 종류(지금): `bundle.create` · `bundle.update`(`fields`: 바뀐 칸 이름) · `member.add` · `member.role` · `member.remove`.
- `load_bundle_counts`: 목록과 개요의 문서 수 · 배정 진행. 문서 표와 매핑 표가 생기기 전이라 모두 0이다 — 그 표를 만드는 모듈이 여기에 채운다(묶음 여럿을 질의 하나씩으로).
- API의 꼴과 거절 코드는 `docs/architecture/api-contract.md`.

### 5.3 문서 — `ingest.py` · `documents.py` · `routers/documents.py`

- `ingest.ingest_upload`(v1 흐름을 옮김): 파일 이름 검사(422) → sha256 겹침(같은 묶음 **같은 쪽**, 409 `duplicate_document`) → `session.rollback()`으로 DB 연결을 놓고 → `_extract`(크기 `too_large` · 확장자 `unsupported_file_type`은 자식 없이, 나머지는 `_parse_slots`(동시 2) 안에서 `extract/worker.extract_in_subprocess` — 메인 · 보조 자식, 한도 `build_limits()`) → 누락 대조(`find_missing_text`, 스레드) → `_analyze`(언어 배치와 줄 · 문단 셈, 스레드 — DB 연결을 잡기 전) → 묶음을 잠그고 겹침을 다시 본 뒤 `Document`(거절 · 실패도 행) · `DocumentFile` · `Extraction` · `DocTable` · `Block` · `DocImage`와 두 쪽 모두 줄 · 문단 · 표 읽기(`paragraphs.parse_document` → `paragraph_store.write_parsed` → 5.6)를 한 트랜잭션으로 쓴다 → `revision + 1` → `document.upload` 기록. 업로드는 요청의 `revision`을 받지 않는다(더하기만 하는 쓰기, `IngestResult.bundle_revision`을 돌려준다).
  - 문서 정보의 첫 값: 번호 · 판 · 제목은 `filename.parse_file_name`이 먼저, 비면 `doc_meta.detect_header_fields`. 종류는 To-be면 `template_rules.guess_doc_kind`(파일 이름의 WI 번호, 아니면 템플릿 점수 견주기, 5.11), As-is면 `read_kind_from_file_name`(파일 이름의 `WI-` · `SOP-`). 템플릿 사실(`template_facts`)과 점수(`template_score`)도 이 행에 함께 쓴다. 언어 배치는 `detect_language_layout`(쪼개기 규칙 2, 스레드).
  - 문서 경고(`documents.warnings`): 추출기의 `tracked_changes_accepted`와 `find_output_language_warning`(출력 언어 줄이 하나도 없으면 `no_output_language_lines` — 잡음 아닌 줄의 언어, 없으면 언어 배치로) — 이 판정은 이 함수 하나다.
- `documents.py`: 문서 줄 응답 `DocumentOut`(`template` · `ask_side`는 N05 — To-be만 점수를 싣고 물을지는 `template_rules.should_ask_side`, `axis`는 N07, `counts`는 `load_document_counts`가 모은다 — 읽은 As-is 문서의 `{lines, groups}`(`asis.count_asis`)와 읽은 To-be 문서의 `{nodes}`(`tobe.count_nodes`), 쓰기 응답은 `load_document_out`), 목록, `update_document` · `delete_document`(묶음 쓰기의 꼴, 기록 `document.update`(`fields`) · `document.delete`(`mappings`, To-be 문서면 함께 지운 매핑의 As-is 대상 `removed_sources` · `document_name` — Target removed의 재료, 5.7)), `count_document_impact`(매핑 표 전이라 0 — N09가 센다), 그림 읽기(`find_image_md5` → `load_image_file`, 원본 docx에서 그 부분을 선언 크기까지만 푼다). 원본 파일 읽기 `load_original_file`(`GET /documents/{id}/file` — 원본 보기가 화면에서 그린다. 구성원만 · `no-store`, 바이트가 없으면 404 `file_not_found`. 자리 조회는 따로 두지 않는다 — As-is 줄 응답의 `xml_path`가 그 일을 한다).
- `drawing_image.py` · `drawings.py`: 추출이 남긴 도형 재료(`signals["drawing"]`)를 PIL과 저장소 글꼴(`assets/fonts/NanumGothic-Regular.ttf`, OFL)로 간이 흑백 PNG로 그린다(v1 렌더러 그대로, 크기 · 선 · 글자 상한). `GET /documents/{id}/drawings`(목록 `{key=블록 seq, xml_path, index, w, h}`)와 `/drawings/{key}.png`(스레드에서 그림, `no-store`, 못 그리면 404 `drawing_not_found`) — 구성원만, Preview가 쓴다.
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
| `excel_export.py` · `sheet_model.py` | 수식이 되지 않는 글 칸 쓰기(`write_text_cell`) · 32,767자 나누기 · 파일 이름(`build_export_file_name`) · 시트 모델 → xlsx(`build_workbook` — 자동 거름은 고정한 줄의 마지막 줄 = 머리 줄에) · 시트 모델의 꼴과 첫 시트 9열 머리 · 폭(`R_HEADERS`) · 흐리게 그리는 칸(`R_SHARED_COLUMNS` · 판정 `find_shared_cols`) · 행의 화면 정보(`RowMeta` — group_id · mapping_id · shared_cols), `make_row` · `make_sheet`, 미리보기 창(`limit_window`). 결과 Excel(5.8)이 쓴다 |
| `errors.py` · `schemas.py` · `bundle_code.py` | `raise_rule` · `check_revision`, 입력 글자 `NO_NUL`, `BND-0001` 꼴 |

### 5.5 줄 만들기 — `asis_lines.py` · `refs.py` · `asis_spans.py`(두 쪽이 같은 줄을 쓴다) · `paragraph_excel.py`

- `asis_lines.build_asis_line_rows`: v1 `units._build_unit_rows`(태그 `v1-final`)의 본문을 **그대로** 옮겼다(단위 초안 → 번호 열 → 번역 조항의 번호 물려받기 → 잡음 → 참조 줄, `get_noise_langs` · `_mark_noise`도 그대로). 블록 id 자리에 seq, 표 id 자리에 표 순번을 넣는다. v1과 같은지는 골든 `tests/golden/asis_v1.json`(합성 35사례, 뜨는 스크립트 `tests/golden/capture_v1_asis.py`)이 지킨다 — 이 함수의 단계를 새로 잇거나 줄이지 않는다.
  - `run_v1_line_rows`: v1 업로드와 같은 인자(docx · As-is · Reference 절 확정 · 규칙 2 · 띠 표 레이아웃 켬과 `band_levels`, `build_source_inputs`).
  - `build_asis_lines`: 새 행 꼴로(`cell_sentence` → `cell`, v1 `lang "ref"` → `is_ref`, 첫 블록 자리), 글 속 그림 토큰(신호 `inline.at` + 그림 MD5), 표 읽기 처음 값(`pick_table_read_as`: 띠 표 `heading`, 짧은 값 표 `rows` — 칸 평균 25자 미만 · 60자 넘는 칸 5% 미만 · 번호로 시작하는 칸 없음, 나머지 `paragraphs`)과 `rows` 표의 행 줄(행마다 언어별로 — 그 언어 칸과 글자 없는 칸을 이은 줄, 한 언어로 몰면 다른 언어 Bundle에서 행이 사라진다), 여는 번호(`find_opener`).
- `refs.py`: v1 `refs.py`에서 위 함수가 부르는 순수 부분만(`find_ref_section_lines` · `list_ref_section_blocks` · `find_leading_number` · `SectionLine` · `SENTENCE_KINDS` · `REF_LANG`).
- `asis_lines.find_opener`(여는 번호 → 열쇠, `build_opener_key`는 앞 `settings.sop_group_depth`(3) 마디): 아이콘을 품는 줄 판정(`icon_rules.can_host_icon`의 `opens_group`)에만 쓴다. 문단을 여는지는 `paragraphs.read_paragraph_head` 하나다(5.6). 옛 `asis_groups.py`(번호 묶음 열쇠 · 차례 튐 ⚠ · 보이는 줄)와 `asis.py` · `asis_edit.py` · `line_hide.py` · `routers/asis.py`는 3.5에서 지웠다 — 줄 나누기 · 붙이기 · 표 읽기는 스텝 4 `paragraph_edit.py`가 옛 `asis_edit.py`(git 이력, 3.4까지)에서 옮긴다.
- **문단 Excel(`paragraph_excel.py`, 한 문단 모델 §7)**: 두 쪽 같은 길 — 시트 짜기 `build_paragraph_sheet`(다섯 열 Paragraph · Section No. · Text · Lang · Hidden, 순수 — 시트 모델을 지어 `excel_export.make_workbook`으로 쓴다 `build_paragraph_file`), 줄 · 문단은 `paragraph_store.load_side`가 읽은 값(`list_paragraph_lines`), 내려받기 `create_paragraph_file`(`GET /bundles/{id}/paragraph-excel?side=`), 앱 안 문단 시트 `load_paragraph_preview`(`GET …/paragraph-sheet` — `columns=PREVIEW_HEADERS` · `skip_hidden=True`, 행 `meta`(문단 · `find_shared_cols`)). 되받기는 없다(문단은 앱 안 문단 조작으로만 고친다). 기록은 내려받기에만 `paragraph_excel` 한 줄.

### 5.6 한 문단 모델 — `paragraphs.py`(순수) · `paragraph_store.py` · `routers/paragraphs.py`(두 쪽 같은 길, 설계 2026-12-10)

- **쪽(side)은 `documents.side`만 가른다.** 파일 이름에 쪽을 넣은 구조 모듈은 두지 않는다(`asis_*.py` · `tobe_*.py` 가운데 `asis_lines.py` · `asis_spans.py`만 — `test_no_side_specific_structure_modules`).
- **표(0016)**: `doc_lines`(줄 — 파서의 `ParsedLine` 칸 그대로, 문단 머리 판정이 읽는 곁 칸 `style` · `heading_level` · `frame_row` · `wi_part` · `noise_kind` · `before_body` · `in_restarted_list`와 `hidden` · `edited_from` 포함, `paragraph_id` FK) · `doc_paragraphs`(문서 안에서 이어진 줄 구간, 비지 않는다 — `level` · `label` · `label_kind`) · `line_tables`(표 읽는 방식, 틀 표 `is_frame`) · `structure_edits`(문단 조작 한 줄 = 되돌리기 한 번, `sqlite_autoincrement`). 대표 줄 · 제목 · 문단 숨김 · 번호 튐은 저장하지 않고 읽을 때 셈한다(`paragraph_store.build_document_view`).
- **`paragraphs.parse_document(blocks, tables, layout, image_md5s, output_lang, rules)`**: 쪽 인자가 없다 — 줄(`asis_lines.build_asis_lines`, v1 골든 그대로) → 문단 머리 판정(`read_paragraph_head` 하나, 문맥은 `build_head_context` — 저장된 줄에서 `paragraph_store.load_parsed_document`가 `ParsedLine`을 되살려 같은 함수를 부른다) → 숨김 처음 값(번역 짝 · 목차 · 개요 · 1장 앞). 규칙 스위치는 `ParagraphRules`(코드 기본값 하나, 채점 `scripts/score_paragraphs.py` + `tests/paragraph_answers/`). 줄 앞 번호 열쇠는 `paragraphs.read_line_front_number`.
- **`paragraph_store`**: `write_parsed`(업로드 · 다시 읽기 · 쪽 바꾸기가 같은 길 — 문서의 줄 · 문단 · 표를 묶음 INSERT), `load_parsed_document`, `load_side`(한 쪽의 읽은 문서마다 문단 · 줄 — `GET /bundles/{id}/paragraphs?side=`), `clear_document_structure`, `find_broken_paragraphs`(불변식 점검 — 빈 문단 · 이어지지 않은 문단). 다시 읽기 `POST /documents/{id}/reread`(두 쪽)는 매핑 · 구조 · 조작 기록을 지우고 저장된 추출로 새로 짓는다(`impact`가 `{mappings, edits}` 수를 먼저 낸다).
- 문단 행 메뉴의 `can_*` 판정과 문단 조작 넷(새 문단 · 위에 붙이기 · 다음으로 보내기 · 숨기기)은 스텝 4 `paragraph_edit.py`가 채운다 — 그 전에는 `can_*`가 늘 false다.

### 5.7 매핑 — `mapping_rules.py` · `mappings.py` · `routers/mappings.py`

- **한 문단 모델(0016, v3 스텝 3.2)**: As-is 대상은 문서 · 문단(`doc_paragraphs`) · 줄(`doc_lines`), To-be 대상은 문단(`target_paragraph_id`, FK CASCADE) · Deleted · N/A다. 아래 글의 "묶음"은 As-is 문단, "마디"는 To-be 문단으로 읽는다(`read_group_state` → `read_paragraph_state`, `_load_group_views` → `_load_paragraph_views` — 내용 줄은 `paragraphs.is_content_line`, 줄이 모두 숨은 문단은 `hidden`이고 진행 수에서 빠진다). 문단 읽기 API는 `routers/paragraphs.py`(`paragraph_store.load_bundle_paragraphs` · `load_sentence_cuts`). 0016 뒤 매핑 · 문서 지우기 · 다시 읽기 기록은 `payload.schema = 3`(`mappings.MAPPING_EVENT_SCHEMA`)을 싣고 되돌리기 · Target removed는 그 기록만 읽는다. 옛 이름(`SOURCE_GROUP` · `TARGET_NODE` · `GROUP_STATES` · `read_group_state` · `list_affected_groups`)은 3.5가 지운다.

- **`mapping_rules.py`는 순수 판정이다**(G15 — 물려받기는 여기에만). `resolve_targets(line: SourceRef, rows_by_source) -> list[Target]`: 줄 자신의 행 → 그 묶음의 행 → 그 문서의 행 가운데 처음 있는 것(`via`가 어느 수준인지), `position` 차례. `SourceRef`의 자리가 없는 수준은 건너뛰므로 묶음 머리(줄 없음) · 문서 머리(문서만)도 같은 함수로 푼다. `read_group_state(resolved_lines)`: 내용 줄마다 푼 결과로 `unassigned` · `assigned` · `split` · `partial` · `empty`. `index_rows`가 행을 대상별 목록으로 만든다. `find_target_removal(keys, state, removals, touched, rows_by_source)`: 묶음이 할 일(unassigned · partial)이고 그 묶음에 닿는 대상 가운데 To-be 문서 지우기로 행을 잃은 뒤 매핑 쓰기가 건드리지 않은(지금 행도 없는) 것이 있으면 가장 나중의 지우기(D25 Target removed, 열쇠 단위).
- **`mappings.py`** 읽기: `load_bundle_mappings`(행 · 문서 머리 · 묶음마다의 풀이 · 진행 수), `count_progress(bundle_ids)`(묶음 목록 · 개요의 진행 — `bundles.load_bundle_counts`가 부른다). 문단 풀이는 **줄 자신의 행이 없는 문단의 줄을 읽지 않는다** — 모든 내용 줄이 문단 머리와 같게 풀리므로 머리 한 번으로 상태가 정해진다(보이는 내용 줄이 없으면 `empty`). 줄 자신의 행이 있는 문단만 내용 줄(`paragraphs.is_content_line`)을 읽어 줄마다 풀고 그 결과를 `line_targets`로 싣는다. 읽기와 저장 · 되돌리기 응답의 묶음 풀이에 `target_removed`를 싣는다(`_find_target_removals` — 그 묶음의 `document.delete` 기록을 `bundle_id` 색인으로 읽고, 기록이 있을 때만 첫 지우기 뒤의 `mappings.save` · `mappings.undo` 기록을 읽어 대상마다 마지막으로 건드린 기록 id를 센다 — 지운 뒤 건드린 대상은 까닭이 끝난다. 기록의 줄 id는 지금 행이 없는 것만 1,000개씩 나눠 묶음을 찾는다).
- 저장 `save_mappings`: 묶음 잠금 → revision 대조 → 검사(As-is 대상이 이 묶음 것 · 대상 마디가 이 묶음 To-be 것(섹션이든 줄 마디 — WI A · B — 든, G1) · Deleted/N-A는 하나만) → op를 차례로 적용(`_Writer` — 지우기는 바로, 더한 행도 op마다 flush한다: 같은 대상을 건드리는 다음 op가 그 행을 지울 수 있다. `set`은 남는 대상의 행을 지우지 않고 `origin`만 이번 값으로 맞춘다) → 행의 앞뒤 값이 같으면(같은 대상을 또 보냄) 여기서 끝낸다 — revision · 기록 없이 `changed: false` → 사유 목록(`note_phrase`, 다른 묶음의 저장과 겹치면 savepoint로 물리고 있던 행을 쓴다) → revision + 1 → `bundle_events` `mappings.save`(`sources` · `before` · `after` 행 값 · `undone`).
- 되돌리기 `undo_mappings`: 부른 사람의 `undone`이 아닌 마지막 `mappings.save` 줄을 찾아, 그 대상의 지금 행이 `after`와 같을 때만 지우고 `before`를 제 id로 되살린다. 다르거나 되살릴 행의 대상 · 마디가 지워졌으면 409 `undo_conflict`. 그 줄에 `undone: true`를 남기고 `mappings.undo` 한 줄을 적는다.
- **As-is 대상을 지울 때**: 문서 지우기(`documents.delete_document`)는 `delete_document_mappings`를 먼저 부르고(지우기 영향 수는 `count_document_mappings`), 문단을 지우는 쓰기(스텝 4 문단 조작)는 사라지는 문단의 매핑을 `delete_source_mappings`로 지운다(그 문단의 예시도 걷는다). 줄 · 문단을 지우는 쓰기를 더하는 모듈은 같은 함수를 부른다.
- **매핑 예시(N12-R1)**: 저장 · 되돌리기 · `delete_document_mappings`는 같은 트랜잭션에서 닿은 As-is 문단(`_find_affected` — 문서째면 그 문서의 문단 전부)의 예시를 `examples.refresh_examples(session, bundle_id, paragraph_ids)`로 새로 고친다. 문단 조작(스텝 4)은 쓰기 뒤 같은 트랜잭션에서 `examples.refresh_document_examples`(그 문서의 문단 전부 + 사라진 문단)를 부른다.
- 최악 자료(번호 문단 1,720개, 로컬 sqlite): 문단 전부를 한 요청으로 저장 약 0.6초, `GET /mappings` 약 0.09초 · 0.79MB, `GET /paragraphs?side=asis` 약 0.27초 · 3.6MB(`test_paragraphs_scale.py`, slow — 바뀌지 않음을 싣기 전 숫자, 실은 뒤는 5.12).
- 행마다 바뀌지 않음(`unchanged`, 5.12)을 싣는다 — 읽기는 행 전부, 저장 · 되돌리기 응답은 그 쓰기가 닿은 문서 · 묶음에 걸친 행(`_list_rows_in_scope`)을 다시 계산해 `unchanged`(id → 상태)에 싣는다. 상태마다 `no_justification`(바뀐 행인데 사람 사유가 빔 — `unchanged_rules.is_changed_without_justification`)을 함께 싣는다. `edit`의 `change_summary`는 받아도 쓰지 않는다(사용자 결정 2026-12-06 — Change summary는 결과 Excel이 계산한다). 비교 보기 `load_mapping_compare`.
- **Justification 고유값 · 일괄 바꾸기**(2026-12-06): `list_justifications`(빈 글 뺀 고유값마다 행 수 · 덮는 번호 묶음 수, 같은 글 판정은 `normalize_justification` — 앞뒤 공백만), `replace_justification`(그 글과 같은 행 전부에 `EditOp`를 만들어 `apply_mapping_ops` 한 번 — revision 하나 · 되돌리기 한 번, 행이 없으면 404 `justification_not_found`). 라우터 `GET /bundles/{id}/justifications` · `POST …/justifications/replace`(구성원).
- **저장 길은 하나다** — `save_mappings`(화면)가 `apply_mapping_ops(session, bundle, revision, ops, actor)`를 탄다(둘째 쓰기 길을 만들지 않는다). op는 API 입력의 `set` · `add` · `clear` · `edit` 넷뿐이고, 기록 스냅숏 · 되돌리기 · 견주기는 매핑 행의 값만 담는다.
- 사유 목록: `list_phrases`(켜진 것, 최근에 쓴 것부터 200개) · `list_admin_phrases` · `update_phrase`(`reference.manage`). 글은 `identity_text.fold_blanks`로 접어 담는다(둘째 정규화를 만들지 않는다).
- **Batch(글자까지 같은 문단 한꺼번에 보내기, 사용자 결정 2026-12-06) — `exact_match.py`**(라우트는 `routers/mappings.py`의 `GET /exact-matches` · `POST /exact-matches/send`, 구성원만). 판정은 순수 함수 `match_exact_paragraphs(asis, tobe)` 하나 — (언어, 견줄 글) → To-be 문단 해시 맵 한 번으로 O(문단 + 문단), 하나면 후보 · 둘 이상이면 애매, 약한 글(`is_identity_too_weak` + `unchanged_rules.WEAK_PHRASES`)은 뺀다. 견줄 글 `build_match_text`는 `CompareLine.key`(`make_compare_line` — 바뀌지 않음과 같은 정규화 · 아이콘 이름)를 빈칸 하나로 잇는다(줄 끝 마침표는 되살리지 않는다). 두 쪽이 한 읽기 `_read_side`를 쓴다: 보이는 내용 줄(`paragraphs.is_content_line`)에서 `list_body_lines`가 머리(맨 앞에 이어진 heading 줄, WI 틀 Chapter · 단계 문단은 첫 칸)를 뺀다 — 비면 머리 줄들(1차 I), 언어는 `paragraphs.read_shown_lang`. As-is는 미배정(`resolve_targets` 문단 머리가 비고 그 안 줄 자신의 행도 없음)만. To-be 라벨은 `export_rows.format_step_no`(Excel과 같은 꼴). 보내기 `send_exact_matches`는 `lock_bundle` → revision 대조 → 다시 판정 → 지금도 같은 To-be 문단의 후보만 To-be 문단마다 `SetOp`(원천 `paragraph`, origin human)로 묶어 `apply_mapping_ops` 한 번(둘째 쓰기 길 없음 — 되돌리기 한 번), 응답은 `MappingWriteOut` + `sent` · `skipped`. 최악 자료에서 목록 약 0.2초(`test_exact_match_scale.py`, slow — 캐시 없음).

### 5.8 결과 Excel — `export_rows.py` · `export.py` · `routers/export.py`

- **`export_rows.py`는 순수 계산이다**(DB 없음, N11-R1). `BundleSnapshot`(문서 · 두 쪽의 문단(`SnapParagraph`)과 As-is 줄 전부 · 매핑 행 · 대상 To-be 문단의 견줄 줄 — `export.load_snapshot`이 `paragraph_store.load_side`로 문단 · 줄을 읽어 한 번에 짓는다)에서 시트 셋을 짓는다.
  - `resolve_paragraphs`: As-is 읽은 문서(문서 번호 · 없으면 파일 이름의 자연 차례, 같으면 올린 차례) · 문단 차례로, 문단의 내용 줄(`paragraphs.is_content_line` — 숨은 줄 · 그림 · 캡션 · 표 자리 줄 제외)을 줄마다 `mapping_rules.resolve_targets`로 풀어 대상 집합이 같은 줄이 이어진 구간(`Run`)으로 나누고 상태(`read_paragraph_state`)를 낸다 — 물려받기의 둘째 구현을 두지 않는다. 보이는 내용 줄이 없는 문단(숨은 문단 포함)은 `empty`(행 없음).
  - `build_restructuring_rows`: 구간마다 **대상 문단** 하나에 한 행(1차 G1의 `group_row_targets` · `format_step_nos` 한 행 묶기는 없어졌다), 대상이 없으면 To-be 칸이 빈 한 행. 행 재료 `RowSource.target`은 그 구간의 대상 하나이고 `list_row_sources` · `count_changed_rows`가 같은 차례 · 같은 수를 낸다. Simple Description은 구간 첫 줄(`build_simple_description` — 번호 범위(`numbering.get_content_start`)를 떼고 글 속 아이콘 자리에 묶음 · 사전 이름 `[이름]`(`BundleSnapshot.icon_names`, 없으면 `[icon]`), 300자에서 `…`), As-is Step No.는 문단 label(번호 없는 문단은 빈칸), Justification은 구간의 줄들에게 그 대상을 준 매핑 행 전부(`list_run_mappings` — 문단 · 문서 행 + 줄 자신의 행)의 사람 사유를 줄 차례 · 중복 없이 잇는다(`join_distinct` — 묶음 사유는 넣지 않는다, Info에만). 문서 차례는 `build_natural_key`(숫자 덩어리는 수로). 행 `meta`(화면만)는 `paragraph_id` · `mapping_id` · `shared_cols`(같은 As-is 문단의 윗행과 같은 칸 — `sheet_model.find_shared_cols`, 문단 시트도 같은 함수를 쓴다).
  - **`format_step_no(paragraph, preceding)` = To-be Step No. 꼴 단일 소스(G15)**: `StepParagraph`(label · label_kind · level · title)와 같은 문서의 앞 문단들로 — 조항 `6.1.2` · 단계 `Chapter 2, 2.1` · Chapter `Chapter 3` · 부록 · 부분 제목은 label 그대로, 글자 `B (Chapter 2, 2.1)` · 줄 앞 번호 `1 (6.1.2)`는 가장 가까운 윗 번호 문단(level이 더 작은 조항 · Chapter · 단계 · 부록 · 부분 제목)을 괄호에, 번호 없는 문단은 가장 가까운 윗 번호 문단의 Step No.(없으면 대표 줄 제목, 사용자 결정 2026-12-10). `#2` 꼬리는 붙이지 않는다. `TobePlaces`가 문단마다 한 번만 센다.
  - `build_documents_sheet`(경고 → 영어 짧은 말 `WARNING_TEXTS`, 공장 · 기기는 값 이름을 `; `로 이음 — `SnapDocument.plant_names` · `instrument_names`, 점수는 그 모듈 전까지 빈칸) · `build_info_sheet`(항목 · 값, 수는 `count_export`).
  - 자료 행 하나의 재료는 `RowSource`(`list_row_sources` — 구간 × 대상 문단, 덮는 매핑 행 `covering`): 행의 실효 상태 `state`(덮는 행 가운데 하나라도 바뀜이면 changed), Justification 칸 `justification`, 사유 없음 `lacks_justification`(칸과 같은 기준 — 남은 일 `changedNoJustification` · Info `count_changed_rows`가 이것을 센다, 검토 지적 2026-12-06). Change summary 칸(사용자 결정 2026-12-06)은 `_ChangeContext.build_segments`: 행의 실효 상태(`SnapMapping.unchanged_state` — `load_snapshot`이 `unchanged.judge_with_inputs`로 채운다)가 바뀜이면 구간의 줄(`make_compare_line`, As-is 줄마다 한 번)과 대상 문단의 견줄 To-be 줄(`BundleSnapshot.target_lines` — `load_snapshot`이 같은 `CompareInputs.list_target_lines`로 채운다 — 그 문단의 보이는 내용 줄만, 문단마다 `TobeIndex` 하나)을 `change_summary.build_change_segments`에 넘긴다. 조각은 `make_row(segments=…)`로 칸의 `SheetCell.segments`에 들고 칸 글은 조각 글을 이은 것이다. 바뀜인데 조각이 없으면(사람이 뒤집었고 글은 같다) 출력 언어의 `REVISED_TEXT`(`Revised` · `수정`). 같음 · Deleted · N/A · 미배정은 빈칸. 바뀐 행 · 사유 없는 행의 수는 `count_changed_rows`(Excel 행 단위, Info 시트 · 남은 일).
  - **`change_summary.py`는 순수 계산이다**(G15 — Change summary는 `build_change_segments` 하나): `judge_unchanged` · `align_with_judgement`(`min_ratio=MIN_CONTENT_RATIO` — 차례 쌍은 내용어 Dice 0.3 이상만, 커서에서 `GAP_SEARCH_LINES`줄 안, 첫 닻 앞 구간은 닻 쪽에서 거꾸로; As-is가 모두 neutral이면 `fallback_lang` = 출력 언어)로 문단을 맺고(같은 글 → same, 경계 관대로 든 줄 → 든 To-be 줄들(`Judgement.covers`)과 `diff_words(contained=True)` — 문단만 나뉘었으면 같음, 차례 쌍 → `diff_words`, 짝 없는 As-is → del, 짝 없는 To-be → 맺은 To-be 줄들의 첫~끝 사이에 낀 것만 add — 범위 밖은 싣지 않는다, 맺은 줄이 없으면 As-is 전부 del), 문단 사이 줄바꿈. To-be 줄의 보일 글은 `TobeIndex.shown`에 마디마다 한 번. `diff_words`는 `difflib.SequenceMatcher`로 낱말(`\w+` · 문장부호 하나) 차이, 낱말이 `MIN_WORD_RATIO`(0.3)보다 덜 겹치면 문단째 del + 줄바꿈 + add, 한글 어절 하나 ↔ 하나는 `MIN_CHAR_RATIO`(0.5) 이상이면 글자 차이. 보이는 글은 `get_display_text`(번호 뗌 · `icon_rules.insert_icon_marks`). 빠짐 · 더함이 없으면 빈 목록, `MAX_SUMMARY_UNITS`(Excel 칸 한계 - 1, UTF-16)에서 자르고 `…`. xlsx는 `excel_export.write_rich_cell`(`CellRichText`를 이은 `_PreservedRichText` — 공백 · 줄바꿈만 든 run에도 `xml:space="preserve"`, del 빨강 취소선 · add 초록), 미리보기는 `PreviewRowOut.segments`(칸 자리 → 조각, 빈 값이면 키째 뺀다).
- **`export.py`**: `load_snapshot` · `load_export_preview`(남은 일 + 시트마다 앞 500행, `total`은 파일 행 수) · `create_export_file`(xlsx는 `asyncio.to_thread(build_workbook)`, `bundle_events` `export` 한 줄 — revision은 그대로). **남은 일은 항목 하나 = 함수 하나**(`UNRESOLVED_CHECKS`: 미배정 · 일부 배정 문단 → 배정 화면 `?paragraph=`, 본문 숫자 마디 의심 To-be, 거절 · 실패 문서, 공장을 정하지 않은 As-is `undecidedPlants`(N07), 바뀐 행인데 사유 없음 `changedNoJustification`(N10 · 2026-12-06 — Excel 행 단위 `RowSource.lacks_justification`, 수는 모든 행, Go는 문단 · 줄 자신의 매핑 행이 덮는 첫 행의 문단, 문서째 행만 덮으면 Go 없음), 이름 없는 아이콘 종류 `unnamedIcons`(N06 — Go는 아이콘 판, 수는 `BundleSnapshot.unnamed_icons`), 번호 튐 `orderBreaks`(`ParagraphView.order_break` — `paragraphs.find_label_breaks`가 센 보이는 As-is 문단, Go는 그 첫 문단), 변경 추적 수락 알림) — 모듈이 들어오면 제 항목 함수를 더한다. Info 시트 끝 줄은 `Unnamed icons`. 어느 항목도 받기를 막지 않는다.
- 앱 버전은 backend가 모른다 — 화면이 `?app_version=`으로 실어 `Info`에 적는다(새 env를 두지 않으려고).
- 최악 자료(번호 묶음 1,310개 · 1,466행, 로컬 sqlite): 미리보기 약 0.18초 · 0.13MB, xlsx 약 0.32초 · 61KB(`test_export_scale.py`, slow).

### 5.9 공장 · 기기 값(축) — `axis.py` · `routers/axis.py`

- 모델(Alembic `0006`): `axis_values`(`id`, `kind` CHECK `plant`·`instrument`, `name`, `aliases` JSON 글 목록, `active`, `created_by`, `created_at`, 유일 `(kind, name)`)와 `documents`의 `axis_plants` · `axis_instruments`(값 id JSON 목록, FK 없음 — 쓰인 값은 지울 수 없다), `axis_source`(NULL · `template` · `title` · `both` · `human`), `axis_raw`(목록에 없는 To-be 표 값, 100자).
- **판정은 `axis.py` 한 곳**(G15): `match_axis`(소문자 · `[\s\-_.]+`을 공백 하나로 접고 이름 · 별칭이 `\w`가 아닌 경계로 들어 있으면 맞음 — `Plant 1`은 `Plant 10`과 맞지 않는다) · `compute_tobe_axis`(순수 — 표 칸 `TableCell`과 제목에서 읽어 합치고 `source` · `raw`를 정한다) · `read_tobe_axis`(Building · Manufacturer · Model Name 칸이 든 표의 칸만 읽어 부른다) · `compute_asis_axis`(제목만) · `filter_candidates_by_axis` · `filter_candidates_with_flag`(공장 · 기기 각각 "As-is 비었거나 To-be 비었거나 겹치면 통과", 남는 것이 없으면 전부 통과 + `relaxed`) · `is_plant_undecided`(배정 화면 알림과 Excel 남은 일이 함께 쓴다).
- WI 장비 표의 머리가 한 칸 `Manufacturer/Model`(공백 · 슬래시 흔들림 허용)이면 그 열의 값을 `_split_maker_model`이 나눈다 — 줄바꿈이면 첫 줄 제조사 · 나머지 모델, 아니면 `/` 한 번, 아니면 값 전체가 모델(날값도 모델 쪽).
- 채우는 때: 업로드 트랜잭션(`ingest.ingest_upload`가 추출을 쓴 뒤 `apply_auto_axis`), 목록을 더하거나 고칠 때 사람이 고치지 않은 To-be 문서 전체(`refresh_tobe_axes`). `human`인 문서는 덮지 않는다. 사람이 `PATCH /documents/{id}`로 저장하면 `human` · 날값 비움. 날값 · 표 글은 로그에 남기지 않는다(G10).
- `routers/axis.py`: `GET /api/axis-values`(로그인) · `/api/admin/axis-values` 더하기 · 고치기 · 지우기(`reference.manage`). 지우기는 쓰인 값이면 `axis_value_in_use`.

### 5.10 섹션 추천 — `section_rank.py` · `recommend.py` · `routers/recommend.py`

- **`section_rank.py`는 순수 계산이다**(N8-R1~R5). 점수 글은 한 함수가 짓는다(G15): `build_paragraph_score_text(lines, max_chars)` — 문단의 보이는 내용 줄(`paragraphs.is_content_line`)에서 번호 범위(`get_content_start`)를 떼고 대표 줄(보이는 첫 내용 줄)을 두 번 + 나머지 줄. As-is 문단은 2,000자(`ASIS_TEXT_MAX_CHARS`), To-be 후보 문단은 3,000자(`TOBE_TEXT_MAX_CHARS`). `normalize_score_text`(`identity_text.normalize_wording` 뒤 소문자)를 거친다. 글 속 아이콘은 자리만 있어 글에 글자가 없다(뗀 것과 같다).
  - `count_grams`: 글자 3-gram(공백 포함, 3자보다 짧으면 글 하나). `build_section_index(entries)`(`SectionEntry(id, document_id, text)` — 후보 문단 · 예시가 함께 쓴다): idf `ln((N+1)/(df+1))+1`, 글 벡터 tf × idf를 L2 정규화, 역색인은 numpy CSR(`indptr` · `posting_positions` · `posting_weights`). 글이 50개 이상이면 `df > 0.3N`인 gram을 색인에서 뺀다(정규화에는 든다).
  - `rank_sections(query_text, index, allowed_docs, prev_target, limit=3)`: 역색인 내적(코사인) → `allowed_docs` 밖은 0 → 앞 대상이 남은 후보에 있으면 `+0.3 × 최고점`(`prev`) → 점수 내림차순, 같으면 색인 자리(To-be 문서 올린 차례 → 문단 차례) → 0은 뺀다. (To-be 문단 id, 근거)만 내고 점수는 밖으로 내지 않는다. AI 후보 수 `AI_CANDIDATE_LIMIT = 8`(N12).
  - `find_prev_target(paragraph_id, document_paragraphs, rows_by_source)`: 같은 문서 앞의 가장 가까운, 내용 줄이 있고 문단 머리 풀이(`resolve_targets` — 문단 · 문서 행)가 있는 문단의 대상 — 여럿이면 마지막, Deleted · N/A면 None. 후보가 모든 보이는 To-be 문단이라 섹션으로 올리지 않고 대상 문단 그대로다.
- **`recommend.py`**: `load_section_index(session, bundle_id)` — 프로세스 메모리 캐시, 열쇠 묶음과 To-be 해시(읽은 To-be 문서 id · 추출 id 목록, 그 문서들의 구조 조작(`structure_edits`) id 목록 전부, 줄 id 최댓값 — 조작하거나 되돌리거나 다시 읽으면 다시 짓는다. 되돌리기는 문서마다라 묶음의 마지막이 아닌 조작도 지워진다). 색인 후보 = 보이는 To-be 문단(줄이 모두 숨은 문단은 빠진다), 3개까지(LRU — 최악 색인 하나가 상주 약 81MB · 짓는 동안 최고 약 282MB라 backend 2G 안에서 파싱 자식 곁에 남는 몫), 짓기는 묶음마다 잠그고 스레드에서. `recommend_sections`(`POST /api/bundles/{id}/recommendations`) — 고른 As-is 문단 100개까지, 이 묶음 것이 아닌 문단 id는 응답에서 빠진다. 후보 문서는 `pick_allowed_docs` = 축 거름 ∩ 사람이 고른 문서(교집합이 비면 사람이 고른 것). **축 거름은 `filter_docs_by_axis` 한 자리**(`axis.filter_candidates_with_flag` — 공장 · 기기마다 한쪽이 비었거나 겹치면 통과, 남는 것이 없으면 전부 · `axis_relaxed`). 사람이 고른 문서는 이 묶음의 읽은 To-be 문서와만 견주고, 고른 문서에 보이는 문단이 없으면 후보도 없다(거름을 버리지 않는다). 매핑에는 쓰지 않는다(G9) — 사람이 후보를 누르면 매핑 저장(`origin`: 근거에 `ai`가 있으면 `ai`, 아니면 `recommended`). AI 보조 순위가 켜져 있으면(6.1) 문단마다 해시가 맞는 `ai_suggestions`를 `rank_rules.merge_ai_candidates`로 합치고 `deleted_hint` · `ai_pending`(그 문단의 작업이 대기 · 실행 중 — `_schedule_ai`가 상태와 함께 돌려준다, 화면은 그동안 글 추천 대신 기다림 — P4)을 싣고, 맞는 제안이 없는 미배정 문단은 `_schedule_ai`가 작업으로 쌓는다(`ai.state` — `off` · `pending` · `ready` · `failed`). 글자 겹침 후보는 AI 후보 수(`AI_CANDIDATE_LIMIT` 8)만큼 내고 화면에는 셋. `_CachedIndex`가 후보 문단 점수 글의 해시(`text_hashes`)를 함께 둔다. AI 작업이 읽는 입력은 `load_rank_inputs`(추천과 같은 `_rank_paragraphs` → `_build_rank_inputs`) — 그래서 해시가 같다.
- 최악 합성(As-is 문단 1,720개 · 후보 문단 5,156개, 로컬 sqlite): 색인 첫 짓기 약 0.15초, 문단 100개 요청 약 0.03초. 글 길이 상한(후보 1,500개 × 3,000자 · 문단 100개 × 2,000자, 순수 계산)에서 색인 약 1.5초 · 순위 약 0.25초(`test_recommend_scale.py`, slow).

### 5.11 템플릿 점수 · 옛 꼴 물음 — `extract/template_read.py` · `template_rules.py` · `templates.py` · `side_question.py` · `routers/templates.py`

- 모델(Alembic `0007`): `templates`(`kind` CHECK `SOP` · `WI` · `general`, `file_name` · `size_bytes`, `content`(원본 바이트, 미뤄 읽음 — DB에만), `profile_styles`(템플릿 문단이 쓰는 사용자 정의 스타일), `small_images`(`[{md5, part, content_type}]` — N06 Seed), `self_check`, `uploaded_by` · `uploaded_at`)와 `documents`의 `kind_source`(CHECK `guess` · `human`), `template_facts`(JSON, 미뤄 읽음 — 필요한 곳만 열을 골라 읽는다), `template_score`(`{score, checks, style_share, odd_icons, basis}`), `side_asked`.
- 읽기(`extract/template_read.read_template_facts`, N5-R1): 추출 자식이 `read_docx` 뒤에 같은 바이트를 한 번 더 가볍게 읽는다(추출기 12) — `styles`(customStyle 이름) · `paras`(몸통 모든 문단 `[스타일, 글, 자동 번호, 표 안]`, 20,000개 · 200자에서 자름) · `tables`(바깥 표의 행 · 칸 `{text, has_num, styles}` — 칸 글은 자동 번호 글자를 앞에 붙이고 안쪽 표 글을 이어 붙인다, 200자) · `small_images`(아이콘 크기 그림 MD5, `is_icon_size` — N06이 쓰는 판정 한 곳). 자동 번호 카운터는 메인 추출과 같은 `_Numbering`이다. 이 읽기가 실패해도 업로드는 `ready`다(`worker.run_extraction`이 사실 None · 예외 클래스 이름만 `error_class`로 넘기고 업로드 로그가 남긴다, 점수 없음).
- **판정은 `template_rules.py` 한 곳**(G15, 순수): `check_template`(WI 6 · SOP 5항목, 글 비교는 대소문자 무시) · `compute_score` · `score_template` · `compute_template_refs`(참고 값 — 활성 SOP · WI 템플릿이 없으면 `None`, 템플릿 밖 아이콘에서 아이콘 사전(N06)의 종류도 뺀다) · `guess_doc_kind` · `is_old_format`(score < 50) · `should_ask_side`. 항목 규칙은 코드에 있고 템플릿은 스타일 이름 · 작은 그림 · 자기 점검만 준다.
- `templates.py`: 활성 템플릿(종류마다 가장 큰 id) 읽기 `load_active_templates`, 관리(`create_template` — 라우터가 `ingest.extract_template_file`(같은 자식 · 같은 동시 실행 자리, 보조 변환 없음, 본문 빈 General도 받는 `worker.run_template_extraction`)로 읽은 결과를 넘긴다 · `list_templates` · `delete_template`), `refresh_template_refs`(N5-R8 — `GET /documents`가 부른다, 참고 값을 계산한 템플릿 id 목록 `basis`나 아이콘 사전 지문 `icon_basis`(`template_rules.build_icon_basis`)가 지금과 다르면 점수에 함께 저장한 재료 `ref_inputs`(`template_rules.build_ref_inputs` — 스타일별 문단 수 · 작은 그림)로 다시 매긴다. 사실은 읽지 않는다. 행을 잠그고 다시 읽어 아직 옛 `basis`일 때만 참고 값 칸만 바꿔 쓴다 — 사람의 다시 매기기를 덮지 않게. revision은 그대로), `rescore_document`(종류를 사람이 고치면 그 종류로).
- `side_question.answer_side_question`(N5-R6): 묶음 쓰기의 꼴. `move`는 매핑(`mappings.delete_document_mappings`) · To-be 마디를 지우고 저장된 블록 · 표 · 그림 행을 `asis_lines.SourceBlock` 꼴로 되살려 업로드와 같은 `build_asis_lines` · `write_asis_build`를 부른다(원본을 다시 읽지 않는다). 짐작한 종류(`kind_source` guess)는 As-is 업로드처럼 파일 이름에서 다시 읽고 점수도 그 종류로 매긴다. 기록 `document.side_answer`.
- 결과 Excel: `Documents` 시트 `Template score`(To-be만) · 경고 말 `Old format kept as To-be`, 남은 일 `export.check_old_format_tobe`(`oldFormatTobe`).

### 5.12 바뀌지 않음 — `unchanged_rules.py` · `unchanged.py`

- **`unchanged_rules.py`는 순수 판정이다**(G15 — "바뀌지 않음"은 `judge_unchanged` 하나). 견줄 줄 `CompareLine`(`make_compare_line` — 견줄 글은 `identity_text.normalize_identity(build_compare_text(line, names), number_len)`, `icon_rules.build_compare_text`가 아이콘 자리에 `[이름]`(없으면 `[#md5 앞 8자]`)을 끼운다 — 번호 범위 앞 토큰은 번호 뒤에. 토큰 없는 줄은 글 그대로). 언어끼리만 견주고 neutral As-is 줄은 앞(없으면 뒤) 언어 줄을 따른다. 약한 줄(`is_identity_too_weak` + `WEAK_PHRASES`)은 셈에서 뺀다. 차례로 같은 글의 가장 앞 To-be 줄과 한 번씩 맺고, 못 맺은 `CONTAINED_MIN_CHARS`(15)자 이상 줄은 To-be 줄을 이은 글 안에 **낱말 경계로** 통째로 들어 있으면 맺는다(문단 경계만 다름 — 앞은 처음 · 빈칸, 뒤는 끝 · 빈칸 · 문장부호, 같은 글로 맺은 줄과 앞서 차지한 범위에는 겹치지 않는다). 언어마다의 글 → 자리 · 이은 글은 `TobeIndex`로 마디마다 한 번 짓고 행마다 바뀌는 것(쓴 줄 · 차지한 범위)만 따로 든다. `read_effective_state(row, judgement)`: 사람이 뒤집은 값 > 기계 판정(`empty`는 same) — 옛 사람 Change summary는 보지 않는다(2026-12-06). `is_changed_without_justification(state, justification)`: 사유 없음 판정 하나(남은 일 · 거름 · 칩). `align_with_judgement`: 비교 보기의 쌍 — `align_lines`에서 판정이 같은 글로 맺은 짝(`Judgement.partners`)으로 고치고 이음 안 포함은 `contained`. `align_lines`: 같은 글 쌍의 LIS(뒤에서 세어 길이가 같으면 앞 As-is 줄을 닻으로) → 닻 사이 차례 채우기, 언어끼리만 — 옛 `pair_children`의 번호 끝 마디 단계는 쓰지 않는다.
- **`unchanged.py`**: `load_compare_inputs`가 묶음에서 한 번 읽고(`CompareInputs`) 행마다 `collect_compare_lines(row)`로 모은다. As-is 쪽은 그 행의 As-is 대상 아래 보이는 내용 줄(`paragraphs.is_content_line`) 가운데 물려받기(`resolve_targets`) 결과에 그 행의 대상 문단이 든 줄(갈라진 문단이면 그리로 간 줄만). To-be 쪽은 대상 문단의 보이는 줄(`list_target_lines(paragraph_id)` — 그림 · 캡션 · 글 없는 줄 빼고, 제목 줄도 줄이라 든다, 아래 문단은 읽지 않는다). 줄 토큰의 이름은 `icon_dictionary.load_icon_names`(묶음 > 사전, 출력 언어)를 한 번 읽어 쓴다. `judge_rows`(행 → `UnchangedState`, Deleted · N/A는 None, 문단마다 `TobeIndex` 하나 — 이미 읽은 재료로는 `judge_with_inputs`, 결과 Excel이 같은 재료로 Change summary까지 짓는다) · `build_compare`(비교 보기 — `align_with_judgement`, 쌍의 자리는 화면 목록의 차례). 판정은 저장하지 않는다(G9) — 저장은 `mappings.unchanged_override`뿐(Change summary도 읽을 때 계산한다).
- 최악 자료(번호 묶음 1,310개 · 매핑 행 1,330개, 로컬 sqlite): 행 전부의 판정 약 0.22초(견줄 글은 처음 읽을 때 만들고 As-is에 없는 언어의 To-be 줄은 보지 않는다), `GET /mappings` 약 0.29초 · 0.63MB, 문서째 Chapter로 보낸 행만 있을 때 약 0.1초, 묶음 전부를 줄 3,061개(견주는 언어 1,500여 개)의 Chapter 하나로 보낼 때 판정 약 0.32초 · `GET /mappings` 약 0.35초(`test_unchanged_scale.py`, slow — 1초 안이라 캐시를 두지 않았다).

### 5.13 아이콘 사전 — `icon_rules.py` · `icon_dictionary.py` · `icons.py` · `routers/icons.py`

- **아이콘 판정은 `extract/template_read.is_icon_size` 하나**(G15 — 두 변 모두 `ICON_MAX_EMU = 360_000` 미만, 크기를 모르면 아님). 그림 블록은 `icon_rules.is_icon_block`(크기 신호를 그 판정으로).
- 줄 만들기(N6-R1): As-is는 v1 줄(골든 그대로)을 만든 뒤 `asis_lines._fold_icon_figures`가 아이콘 그림 줄을 걷는다 — 글 속 아이콘은 그 줄의 토큰(`_attach_icon_tokens`, 아이콘만), 품는 줄은 `icon_rules.can_host_icon` 한 곳(글 줄만 — 제목 · 묶음을 여는 줄 · 잡음은 품지 않는다, To-be에서 그런 줄은 마디 제목이다). 그림만 든 문단의 아이콘과 품지 못하는 줄의 글 속 아이콘은 같은 부분의 뒤 글 줄 앞에, 끝까지 없으면 마지막 글 줄 끝(그 부분에 글 줄이 없으면 그림 줄로 남는다). To-be도 같은 줄 함수를 거치므로 같은 규칙으로(글 줄이 하나도 없으면 그 마디의 그림 줄), 글 속 큰 그림은 그림 줄이다(U5). 같은 문서를 두 쪽에 올리면 Same text(`tests/test_icon_symmetry.py`).
- **`icon_rules.py`는 순수 규칙**: `resolve_icon_name(md5, lang, bundle_names, dictionary, other_bundles)`(① 묶음 ② 사전 ③ 다른 묶음 제안 ④ 없음 — 토큰 이름은 ①②만, 그 언어 이름이 비면 같은 단계의 다른 언어), `build_name_table` · `name_tokens`(응답 토큰 `{at, md5, name}`), `build_compare_text`(N6-R8), `find_template_icon_seeds`(템플릿의 작은 그림과 Key Symbol 행 칸 글 — `:`와 빈칸을 뗀 영어 이름).
- `icon_dictionary.py`(모델과 규칙만 들인다 — As-is · To-be · 템플릿 · 바뀌지 않음 · 매핑 · Excel이 불러도 고리가 없다): `load_icon_names(session, bundle_id, lang)`(MD5 → 토큰 이름), `load_dictionary_md5s`(템플릿 참고 값), `load_bundle_icon_md5s` · `count_unnamed_icons`(흐름 안 줄의 종류 — `GET /mappings`의 `unnamed_icons` · 남은 일 · Info), `seed_template_icons`(템플릿을 올리는 `templates.create_template`이 부른다 — 없는 종류는 후보 `candidate` · `template`로, 뺀 종류는 되살리고 빈 이름 · 그림을 채운다, 사전 종류는 그대로. 그림 바이트는 템플릿 docx의 그 파트에서 64KB까지), **뺀 종류를 후보로 되살리는 판정 `restore_icon_kind` 하나**(U-e — Restore와 템플릿 업로드가 함께 부른다. 묶음 후보의 Dismiss 표지(origin admin)는 지우고, 템플릿 씨앗은 candidate로).
- `icons.py`: 묶음 판 `load_bundle_icons`(흐름 안 줄 — 묶음에 드는 As-is 줄 · To-be 글 줄 — 의 토큰을 문서 차례로 세어 종류마다 수 · 처음 나온 자리 둘 · 그림을 읽을 문서, 수와 자리는 출력 언어 줄에서 세고 다른 언어 줄에만 나오는 종류는 그 줄로. 자리의 문서 칸은 Excel처럼 번호, 없으면 파일 이름 stem), 이름 쓰기 `put_bundle_icon_name`(묶음 쓰기 — lock · revision · `icons.name` 기록, 둘 다 비면 묶음 이름을 지운다, 묶음에 없는 MD5는 404 `icon_not_found`), 관리 `load_icon_admin`(사전 · 후보 — 템플릿 Seed과 사전에 없는 묶음 이름, 이름 갈래와 묶음 수 · 뺀 것 — 뺀 사람 · 때는 Dismiss가 행을 만든 묶음 후보만) · `add_dictionary_icon`(409 `icon_exists`, 422 `icon_name_required`, 묶음 이름만 있던 종류는 그 묶음 문서에서 그림을 담는다) · `update_dictionary_icon` · `delete_dictionary_icon` · `dismiss_icon_candidate` · `restore_icon_candidate`(Restore — `restore_icon_kind`, 뺀 것이 아니면 404) · `load_admin_icon_image`(사전 행의 그림, 없으면 그 이름을 붙인 묶음 문서의 그림 — 사전 · 묶음 이름 어디에도 없는 MD5는 404).
- `routers/icons.py`: `GET` · `PUT /api/bundles/{id}/icons[/{md5}]`(구성원만, `bundle.admin`도 아니면 404) · `/api/admin/icons`(`reference.manage`, 엔드포인트마다).

## 6. AI 층 — `app/sop/ai/`

- `llm.py`: 원문을 구분 줄(`<<<DATA nonce>>>`)로 감싼 사용자 메시지(`wrap_data` · `build_messages(prompts, payload)`), 호출 재시도와 실패 코드(`call_llm` → `AiCallFailed(code)`), 응답을 정해진 JSON 필드로만 읽기(`parse_reply`), 저장할 수 있게 다듬는 글 칸 `AiStr`. 로그에는 기능 이름·시도 번호·실패 코드·예외 클래스 이름만.
- `runner.py`: 작업의 계약 — `AiCallFailed`와 `JobHandler` 프로토콜(`load(session, job)` → `compute(job, loaded)`(세션 없음) → `apply(session, job, loaded, computed)`)과 실행 루프(옛 v1에서 옮김): `claim_next_job`(queued 중 (`priority`, `id`) 첫 작업을 running으로) → `process_job`(세 단계, `load`가 None이면 `stale`, `apply`는 묶음을 `with_for_update`로 잠근 세션에서 상태를 돌려준다, `AiCallFailed`는 그 코드로 · 그 밖의 예외는 `internal`로 실패) · `run_ai_worker`(동시 `AI_MAX_CONCURRENCY`) · `run_jobs_until_idle`(시험) · `requeue_running_jobs`(기동 때, 시도 `MAX_JOB_ATTEMPTS` 3을 넘으면 `interrupted`로 실패). `is_section_rank_on()` = `ai_enabled and ai_section_rank_enabled`.
- `jobs.py`: 큐의 DB 쪽 — `enqueue_group_jobs`(10개씩 · 한 `request_id`(여러 묶음의 요청은 부른 쪽이 같은 값을 넘긴다) · 앞 덩이 사람 순위 / 나머지 미리 돌리기), `load_group_job_state`(대기 · 실행 중 묶음, 최근 실패 묶음 — 시각 견주기는 DB에서, 대기 중 미리 돌리기 작업), `promote_jobs`, 상단 바 `list_recent_requests`(구성원 묶음, 하루 안. 최신 요청 50개를 먼저 고르고 그 요청들의 작업을 DB에서 (요청, 묶음, 상태, 실패 코드)로 센다 — 작업 행 수로 자르지 않아 큰 요청이 다른 요청을 밀어내지 않는다. 대표 묶음은 요청이 처음 쌓은 묶음, `bundle_ids`는 든 묶음 전부).
- `handlers.py`: 작업 종류 → 핸들러 표 `HANDLERS` — `section_rank`(6.1).
- `rank_rules.py`(순수): `compute_input_hash` · `hash_section_text`, 프롬프트(`SYSTEM_PROMPT` · `READING_NOTE` · `build_rank_payload` · `format_example_line`), 응답 읽기 `parse_rank_reply`, 합치기 `merge_ai_candidates`.
- `section_rank_job.py`: `SectionRankHandler`(6.1)와 함께 쓰는 프롬프트 재료 `load_prompt_paragraphs` · 묻기 `ask_section_rank` · `collect_examples`.
- `similarity.py`: 글자 2-gram Dice와 임베딩 코사인(순수).
- `constants.py`: 호출 재시도 수 · 대기, 응답 글자 상한, 실행기 주기 `AI_POLL_SECONDS`, `MAX_JOB_ATTEMPTS`, 실패 묶음을 다시 쌓기까지 `AI_FAILED_RETRY_SECONDS`(300).
- 불변식(새 AI 종류 · 쓰기 경로를 더할 때): 사내 모델로만, `call_ai_recorded`를 거쳐 사용량 행, 호출 동안 DB 연결을 잡지 않음, `compute`는 세션 없음, AI는 제안 행에만 쓰고 매핑에는 사람의 저장만(`test_ai_handlers_never_write_mappings` — `app/sop/ai/`가 `Mapping` 모델 · `app.sop.mappings`를 들이지 않는다), 응답은 정해진 필드로만 읽고 모든 글자는 `replace_unstorable_chars`, 로그에는 ID·건수·상태 코드·예외 클래스 이름만(`logger.exception` 금지), 점수는 응답과 로그에 싣지 않음, AI가 꺼져도 화면과 Excel이 돈다.

### 6.1 AI 보조 순위(N12) — `examples.py` · `ai/section_rank_job.py` · `recommend.py`

- 켜고 끄기: `AI_SECTION_RANK_ENABLED`(기본 false, `AI_ENABLED`와 함께 참일 때만). 꺼져 있으면 추천은 글자 겹침만, 작업이 쌓이지 않는다(D13 — 첫 운영 배포는 끈 채).
- **예시 `examples.py`**: `refresh_examples(session, bundle_id, paragraph_ids)` — 그 As-is 문단들의 예시를 지금 매핑으로 다시 쓴다(`read_paragraph_state`가 assigned면 대상마다 문단 점수 글 전체, split이면 대상마다 그 대상으로 간 내용 줄의 점수 글, 그 밖은 없음). As-is 쪽 글은 `build_paragraph_score_text`(1,000자), To-be 쪽은 `load_paragraph_briefs`(라벨 `format_step_no`, 제목 `build_paragraph_title`, 대표 줄 뒤 보이는 줄들 300자). 언어는 `paragraphs.read_shown_lang`. `refresh_document_examples`(문단 조작 뒤 그 문서의 문단 전부와 사라진 문단), `rebuild_bundle_examples`와 `scripts/rebuild_examples.py`(한 번 돌리기). 새로 고침은 내용이 그대로인 행을 두고(id도 그대로) 달라진 행만 지우고 더한다. 찾기는 `load_example_index`(프로세스 메모리, 열쇠 (max(id), 행 수) — 낡았으면 추천 요청은 지난 색인으로 답하고 뒤에서 짓고(`_rebuild_in_background`), AI 작업은 `wait=True`로 기다린다) + `find_examples(index, query_text, lang, k=4, exclude_paragraph_id)` — `section_rank`의 색인 · 점수를 그대로 쓴다(같은 3-gram TF-IDF), 같은 언어 먼저, 0점은 빼고, 자기 문단 빼기.
- **작업 `section_rank`**: load — `recommend.load_rank_inputs`(후보 위 8 · 예시 · 해시 — 해시는 후보 (To-be 문단 id, 글 해시) 집합과 예시 내용 집합, 차례 · 예시 id는 넣지 않는다. `RankInput.should_ask` = 미배정(머리 · 줄 모두) · 글 있음 · 후보 있음) 가운데 같은 해시의 제안이 이미 있는 묶음을 빼고 후보 요약(`load_paragraph_briefs`, 150자)으로 프롬프트를 짓는다. compute — `ensure_llm_enabled` → `call_llm`(기능 `section_rank`, `call_ai_recorded`를 거친다) → `parse_rank_reply`(못 읽으면 `invalid_reply`로 작업 실패). apply — 입력을 다시 읽어 해시가 지금과 같은 묶음만 `ai_suggestions` 한 행(앞 행을 갈아 씀, 답이 없으면 빈 제안). 하나도 못 쓰면 `stale`. 매핑 · revision은 건드리지 않는다.
- 프롬프트는 영어(`SYSTEM_PROMPT` + 읽는 법 · 답 꼴), 데이터 구간에 `examples`(`OLD: … → NEW: <종류> <라벨> "<제목>"` · `→ Deleted` · `→ N/A`)와 `paragraphs`(As-is 문단 id · 문서 종류 · 글 600자 · 후보 `{id, doc_no, label, title, head}`, 답은 `{items: [{paragraph_id, ranking, deleted_likely}]}`). 예시 · 문단 글은 사내 모델에만 가고 로그 · 응답에 없다(`test_replies_and_logs_carry_no_text_or_score`).

## 7. 사내 AI 호출·사용량 — `app/ai_client.py`·`app/ai_usage.py`

- OpenAI 호환 사내 GLM 호출(`call_ai`)과 임베딩 호출(`call_embeddings`, `EMBED_*`, 같은 동시성 세마포어) + 호출 1건당 `ai_usage_events` 한 행(원문 없음).
- 사용량은 `record_ai_usage`가 자기 짧은 세션으로 남긴다.

## 8. 체크리스트 상세

### 8.1 새 `/api/admin/*` 엔드포인트

- 라우터 단 게이트가 없으니 엔드포인트마다 권한 의존성이 필수다. `test_every_admin_route_rejects_a_user_without_permissions`가 권한 없는 사용자로 전 라우트를 순회해 누락을 잡는다.
- `/api/access/*`는 라우터 단에 `permission.manage`가 걸려 있다.

### 8.2 모델 변경 = Alembic 리비전 필수

- `backend/alembic/versions/`에 다음 번호로 `--rev-id 000N`을 만든다(`create_all`은 쓰지 않는다 — `test_invariants.py`). 기준선은 `0001_v2_baseline.py`이고 그 뒤는 더하기만 한다.
- 모델과 마이그레이션이 어긋나면 `test_models_match_migrations`(`compare_metadata`)가 잡지만 **CHECK 제약 차이는 못 잡는다** — 제약을 건드리면 마이그레이션된 DB에 직접 부딪쳐 보는 테스트를 둔다(`test_migrations.py`의 `test_bundle_constraints_hold_in_migrated_db` 꼴).
- sqlite에서 autogenerate한 불리언 `server_default`는 `sa.text('0')`으로 나온다 — postgres가 거절하므로 `sa.false()`로 고친다.
- 시각 컬럼은 `DateTime(timezone=True)`.
- `batch_job_runs`는 백업 사이드카가 psql로 쓰는 계약이라 컬럼을 바꾸면 `scripts/db-backup.sh`의 INSERT도 함께 바꾼다.
- v2가 운영에 오른 뒤에는 기존 행을 지우거나 바꾸는 리비전은 사용자 승인을 받는다(루트 CLAUDE.md).

### 8.3 묶음 API와 거절

- 거절은 `errors.raise_rule(status, code, **context)`로만 낸다 — `detail={"code", ...문맥}` 한 가지 모양이고 프런트가 `rule.<code>` 문구로 바꾼다. `app/sop`과 `routers/bundles.py` · `paragraphs.py` · `mappings.py`에서 `HTTPException`을 직접 던지지 않는다(`test_invariants.py`). 묶음 아래 라우터를 새 파일로 더하면 그 검사의 경로 목록에도 더한다.
- 입력 형식 오류는 FastAPI 기본 422다(`BundleUpdateIn`은 `extra="forbid"` — `output_lang`을 보내면 422).
- DB까지 가는 새 글자 입력 칸은 `schemas.NO_NUL`/`NoNulStr`을 쓴다(`StringConstraints` 뒤에 `NO_NUL`). Postgres text는 NUL과 짝 없는 서로게이트를 담지 못하고 sqlite는 받아 줘 시험에 안 보인다.
- API를 더하거나 바꾸면 `docs/architecture/api-contract.md`의 그 절을 같은 커밋에서 고친다.

### 8.4 판정은 한 곳에

- 제품 명세 §3 G15가 이름 붙인 판정(묶음 열쇠 `build_group_key` · 섹션 `find_section_node` · Step No. 꼴 `format_step_no` · 같은 글 `normalize_identity` · 글자까지 같은 섹션(Batch) `match_exact_sections` · 아이콘 `is_icon_size` · 템플릿 `check_template` · 물려받기 `resolve_targets` · 바뀌지 않음 `judge_unchanged`)은 그 이름의 함수 하나만 둔다. 화면은 서버가 계산해 보낸 값을 그린다.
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
| `paragraph_excel.py` | 문단 Excel 시트 짜기(`build_paragraph_sheet`) | 문단 읽기 · 내려받기 |
| `editing.py` · `spans.py` | 나누기 · 붙이기의 규칙(`_plan_split` · `_build_draft` · `_build_merged_draft`)과 범위 계산 — **옮김**(`asis_spans.py` 5.5 — 규칙은 스텝 4 `paragraph_edit.py`가 옛 `asis_edit.py`에서 옮긴다). 한/영 짝 · 칸 안 순서 · AI 나누기 · 번호 고치기는 옮기지 않았다 | As-is 손질 |
| `scripts/measure_extraction.py` | 실제 문서의 추출 숫자를 재는 로컬 도구 | 필요할 때 |

## 10. 시드와 시험

- `scripts/reset_db.py`: 로컬 데모 DB를 Alembic base로 내렸다 head로 올리고 dev 디렉터리 · 데모 권한을 시드한다. 옛 v1 DB면(기동 가드와 같은 판정 `SchemaState.is_v1`) 표를 모두 지우고 기준선부터 만든다. HR 직원이 든 postgres는 거절한다(운영 의심).
- `scripts/seed_v2_demo.py`: 합성 묶음 둘(`SYNTHETIC …`, ko 하나 · en 하나, owner `qa.member` · editor `qa.lead`)과 `qa.member`의 `bundle.create` 부여, 묶음마다 데모 문서 넷(`seed_demo_documents` — 앱의 업로드 흐름 `ingest_upload`로 올린다, To-be 둘은 그 흐름에서 섹션 나무가 생긴다). 영어 묶음에는 데모 매핑(`seed_demo_mappings` — 배정됨 · 1:다 + 덧붙인 사유 · 갈라짐 · Deleted, 앱의 저장 흐름 `save_mappings`로)을 넣고 한글 묶음은 미배정으로 둔다. `--worst`를 붙이면 최악 합성 묶음(`seed_worst_bundle` — `synthetic_worst.build_worst_documents` 50문서)을 하나 더 만든다(배정 화면 첫 그림 재기 — 스모크는 이 묶음이 없는 시드를 전제한다). 멱등.
- `scripts/seed_v2_showcase.py`: 시연 묶음 하나(`SYNTHETIC 시연 — …`, ko, owner `qa.member` · editor `qa.lead`) — 문서는 `scripts/showcase_docs.py`(As-is 다섯 · To-be SOP 하나 · WI 셋, 찾기 낱말 `SEARCH_WORDS`, SOP 5단 절 `SopSpec.heading_levels`)를 업로드 길로 올리고 매핑 일곱 문단은 문단 id로 `save_mappings` 한 번. `collect_showcase_report`가 앱 판정(`find_bundle_exact_matches` · `load_side` · `load_bundle_mappings`)으로 장면별 숫자를 내고 스크립트가 찍는다(`tests/test_seed_v2_showcase.py`). 옛 "To-be 구조 고침" 장면은 지웠고(스텝 6이 문단 조작 장면으로 다시 더한다), Batch 후보는 0이다 — 시연 To-be 조항 제목 줄이 heading 종류가 아니라 견줄 글에 들어가 As-is와 글이 갈린다. 멱등.
- 공식 템플릿(N05): 시드의 `seed_templates`가 템플릿이 없을 때 합성 SOP · WI · General 템플릿(`synthetic_tobe.TEMPLATE_BUILDERS` — 자리 표시 글, `SYN_` 스타일, 쓰지 않는 잡음 스타일 둘, Key Symbol 아이콘 셋)을 문서보다 먼저 올린다. 옛 꼴 물음을 보이는 합성 옛 꼴 문서 `synthetic_tobe.build_old_format`(변경 요약 표 + 타자 번호 제목 — SOP 20점)은 시드가 올리지 않고 스모크가 `demo_docs`로 쓴다.
- `scripts/demo_docs.py`: 데모 문서 넷(As-is `SOP-QA-0101`(아이콘 0.8cm · 그림 5cm × 3cm) · `SOP-QA-0102`(변경 추적), To-be `SYNTHETIC_tobe_WI-QA-0201.docx` · `SYNTHETIC_tobe_SOP-QA-0101.docx`)의 합성 DOCX. 화면 스모크가 `python -m scripts.demo_docs <폴더>`로 파일을 쓴다. `AUTH_MODE=dev`가 아니면 거절한다. 서버에서 돌리지 않는다.
- `scripts/synthetic_asis.py`: 번호 문단 데모 As-is 셋(한/영 연달아 · 영어만 · 한/영 반쪽, `ASIS_DEMO_DOCUMENTS`) — 시드의 `seed_asis_documents`가 묶음마다 올린다.
- `scripts/synthetic_tobe.py`: 공식 WI · SOP 템플릿의 구조를 코드로 다시 만든 합성 To-be(`build_tobe_wi` · `build_tobe_sop` — 템플릿 구조 그대로, 문단으로 읽은 결과는 `tests/test_paragraphs.py`가 본다). 구조만 따르고 회사 이름 · 꼬리말 표시 · 안내 문구는 없으며 스타일 이름은 `SYN_` 접두다. 명세(`WiSpec` · `SopSpec`)를 지어 `build_wi` · `build_sop`에 넘기면 다른 규모로 만든다. `scripts/synthetic_worst_tobe.py`: 최악 규모 To-be 쪽(문서 40) `build_worst_tobe_documents()` — As-is 쪽 최악 자료가 이어 쓴다.
- `scripts/synthetic_worst.py`: 최악 합성 묶음(G17) — As-is 10문서 · 약 8,000줄 · 문단 1,720개(`build_worst_asis_documents`), To-be 쪽(`build_worst_tobe_documents`)은 `synthetic_worst_tobe.py`가 만든다(40문서). `python -m scripts.synthetic_worst <폴더>`.
- `scripts/synthetic_docx.py`: python-docx로 합성 DOCX를 만드는 부품(문단 · 표 · 텍스트 상자 · 그림 · 크기 정한 그림 · 변경 추적 문단 · 사용자 정의 스타일 `add_style` · 자동 번호 목록 `add_number_list` · XML로 짠 표 `append_table_xml` · 작은 아이콘 `draw_icon`, 같은 입력이면 같은 바이트). `tests/docx_factory.py`는 XML을 직접 짜는 낮은 수준의 팩토리다(변경 추적 `inserted` · `deleted` · `moved_paragraph` · `format_changed`, 크기 정한 그림 `make_drawing_run(cx, cy, anchor)` · `make_vml_picture_run`).
- 골든 `tests/golden/`: As-is 줄 v1 대조(`asis_cases.py` 합성 몸글 — v1 docx_factory에도 있는 부품만, `capture_v1_asis.py` 뜨는 스크립트, `asis_v1.json`). 규모 시험은 `@pytest.mark.slow`(`tests/test_paragraphs_scale.py`, `-m "not slow"`로 뺀다).
- 시험: `tests/conftest.py`의 세션 `client`(lifespan이 마이그레이션 · dev 시드), `clean_bundles` · `clean_directory` · `demo_access` · `enforce` 픽스처. 묶음 시험은 `enforce` + `APP_SYSADMINS=dev.admin`으로 돈다(판정을 끄면 dev 모드는 모두가 `bundle.admin`이라 "구성원만 연다"가 보이지 않는다). 공용 도우미 `tests/sop_helpers.py`(`OWNER` · `EDITOR` · `OUTSIDER` · `ADMIN` 헤더, `create_bundle` · `get_bundle` · `add_member`).
- 규모 시험은 `@pytest.mark.slow`(conftest가 표시를 등록한다) — 평소 실행에도 돌고, 빼려면 `-m "not slow"`. 숫자는 `-s`로 본다. 벽시계 예산은 `tests/perf_budget.scale_budget`으로 감싼다 — 로컬은 제품 예산 그대로, 배포 CI(`.gitlab-ci.yml`)는 나머지를 병렬로 돈 뒤 slow만 직렬(`-p no:xdist`)로 `PERF_BUDGET_SCALE=2`를 주어 돈다(공유 러너에서 넷이 예산을 넘음, 2026-12-07). `-n auto` 부하에서는 로컬도 예산을 넘을 수 있다 — 숫자를 볼 때는 직렬로.
- 소스 불변식 `tests/test_invariants.py`: `isspace` 금지, `create_all` 금지, `call_ai_recorded` 거치기, `compute`는 세션 없음, `raise_rule`, `app/sop` 로그에 `logger.exception` 금지, `# noqa`에 사유, **`raise_rule`의 코드마다 프런트 `rule.<code>` 문구가 en · ko 둘 다 있는지**(`frontend/src/lib/i18n-messages.ts`를 읽어 대조).
- 로깅: `configure_timing_log`(`app/timing_log.py`, lifespan)가 `app` 로거에 INFO와 한 줄 핸들러(시각 · 수준 · 이름 · 메시지)를 한 번만 달아 `app.*`의 `logger.info`가 찍힌다(루트는 WARNING). `app.timing`은 JSON 핸들러만 쓰고 `propagate=False`. INFO에도 원문 · 프롬프트 · 점수 없이 id · 건수 · 상태 코드만(G10).
