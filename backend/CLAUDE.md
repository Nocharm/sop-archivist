# backend/CLAUDE.md

backend(FastAPI) 세부 구조와 backend에만 걸리는 체크리스트. 이 폴더의 파일을 읽을 때 실린다. 프로젝트 개요·명령·배포 제약·규칙(`rules/`)·양쪽에 걸친 체크리스트(권한·env·거절 코드 문구)는 루트 [`CLAUDE.md`](../CLAUDE.md)에 있다.
경로 표기는 루트에 있을 때 그대로다 — `app/…`·`tests/…`·`alembic/…`은 `backend/` 아래, `scripts/db-backup.sh`·`docs/…`·`rules/…`는 저장소 루트.

**상세는 [`docs/architecture/backend.md`](../docs/architecture/backend.md)에 있다**(흐름·파일 목록, 아래 "→ N"은 그 문서의 절 번호). 이 파일은 고치기 전에 알아야 할 자리와 금지 규칙만 싣는다. 모듈을 고치기 전에 그 절을 읽고, 모듈의 구조를 바꾸면 두 파일을 같은 커밋에서 고친다.

v2(섹션 매핑)는 모듈마다 표와 서비스를 더해 간다 — 지금 있는 것만 싣는다. 옛 v1 코드는 태그 `v1-final`(`git show v1-final:backend/app/sop/<파일>`)에서 읽고, 옮길 때는 순수 함수만 가져와 새 표에 맞춘다(→ 9).

## 핵심 구조

- `app/main.py` lifespan: 옛 v1 DB인지 확인(v1이면 한 줄 남기고 멈춤) → Alembic `upgrade head` → (dev만) dev 디렉터리 시드 → 끊긴 AI 작업 회수 → HR 스케줄러 → AI 작업 실행기(`AI_ENABLED`와 `AI_SECTION_RANK_ENABLED`가 함께 참일 때만). 라우터는 `app/routers/`(`auth`·`me`·`directory`·`access`·`admin`·`bundles`·`documents`·`asis`·`tobe`·`mappings`·`recommend`·`export`·`axis`·`templates`·`icons`·`ai_jobs`·`seeds`). → 1
- `app/auth.py`: Keycloak은 `azp == KEYCLOAK_CLIENT_ID`까지 검사(빈 값이면 전부 거부). dev는 `X-Dev-User` 헤더 신뢰(서버에서 쓰면 안 됨). → 2
- **`app/access/` = 권한 판정 단일 소스.** `require_permission`·`/api/me`·관리 화면의 유효 권한 조회·묶음의 `bundle.admin` 판정이 모두 `resolve.get_effective_access` 하나를 부른다 — 판정을 다른 곳에 새로 쓰지 않는다. 부여는 더하기만, 대상은 FK 없이(`subject_missing`). → 3
- `app/hr/`: 동기화 가드 3종, `source="hr"` 행만 지운다. `app/orgchart.py`: 부서 체인. → 4
- **`app/sop/` = 섹션 매핑 코어.** 지금은 묶음(`models.py`·`bundles.py`·`membership.py`·`events.py`, 라우터 `routers/bundles.py`), 문서(업로드 `ingest.py` — 자식 프로세스 추출 동시 2, `documents.py`, 라우터 `routers/documents.py`), As-is 줄 · 번호 묶음(v1 줄 만들기를 그대로 옮긴 `asis_lines.py` · `refs.py`, 묶음 판정 `asis_groups.py`, 읽고 쓰기 `asis.py`, 손질 `asis_edit.py` · 범위 계산 `asis_spans.py` · 문단 Excel `paragraph_excel.py`, 라우터 `routers/asis.py`), To-be 섹션 나무(읽기 `tobe_tree.py` — 순수, 쓰기 · API `tobe.py`, 라우터 `routers/tobe.py`), 매핑(판정 `mapping_rules.py` — 순수, 읽기 · 저장 · 되돌리기 · 사유 목록 `mappings.py`, 라우터 `routers/mappings.py`), 아이콘 사전(규칙 `icon_rules.py` — 순수, 이름 읽기 · Seed `icon_dictionary.py`, 판 · 관리 `icons.py`, 라우터 `routers/icons.py`), 결과 Excel(행 짓기 `export_rows.py` — 순수, 읽기 · 남은 일 · 파일 `export.py`, 라우터 `routers/export.py`), 섹션 추천(순위 `section_rank.py` — 순수, 색인 캐시 · API · 점검 `recommend.py`, 라우터 `routers/recommend.py`), 바뀌지 않음(판정 · 줄 맞추기 `unchanged_rules.py` — 순수, 견줄 줄 모으기 · 비교 보기 `unchanged.py`, 라우터는 매핑의 것)과 옮겨 온 규칙 모듈(추출 `extract/`, 쪼개기 `segment.py`, 번호 `numbering.py`, 잡음 `noise.py`, 문서 정보 `doc_meta.py`·`filename.py`, 같은 글 `identity_text.py`, Excel 쓰기 `excel_export.py`·`sheet_model.py`). **원문 글자는 앱 로그에 남기지 않는다.** → 5
  - 묶음 경로는 구성원이거나 `bundle.admin`일 때만 열린다 — 아니면 있는 묶음도 404(`membership.require_bundle_role`). 구성원 역할은 `owner` · `editor`(`constants.MEMBER_ROLES`), 출력 언어는 만들 때 한 번(`output_lang`, 고치기 입력이 받지 않는다).
  - **묶음 아래의 쓰기는 모두** `lock_bundle` → `errors.check_revision`(409 `revision_conflict`, entity `bundle`) → `bundle.revision += 1` → `events.record_event` 한 줄(되돌리기 재료, 원문 글 없이 ID와 대상만). 업로드만 요청의 revision을 받지 않는다(더하기만 하는 쓰기). → 5.2 · 5.3
  - 변경 추적은 거절하지 않고 수락한 모습으로 읽는다(`extract/docx_reader._accept_revisions`, 추출기 10). 그림은 날값(크기 EMU · MD5)만 `doc_images`에 — 아이콘 판정은 N06 `is_icon_size` 한 곳(`extract/template_read.py`). 원본 파일은 `GET /documents/{id}/file`이 구성원에게만 그대로 낸다(`no-store`, 원본 보기가 화면에서 그린다 — 자리는 As-is 줄의 `xml_path`). → 5.3
  - **As-is 줄은 v1과 같아야 한다** — `asis_lines.build_asis_line_rows`는 v1 `_build_unit_rows`를 그대로 옮긴 것이라 단계를 고치지 않는다(골든 `tests/golden/asis_v1.json`). **묶음 열쇠 · 보이는 언어는 `asis_groups.py` 한 곳**(`build_group_key` · `find_opener` · `derive_group_keys` · `pick_visible_lines`) — 자동 규칙은 다섯뿐이고 특정 문서 꼴 규칙을 더하지 않는다(U19). 줄을 손질하면 같은 트랜잭션에서 `asis.rebuild_groups`. → 5.5
  - **As-is 손질(N16)은 `asis_edit.py` 한 길**(`begin_edit` → op → `finish_edit`): 묶음 쓰기 꼴(K1)에 문서의 마지막 손질 id 대조를 더하고, 손질 하나가 `asis_edits` 한 줄(되돌리기 한 번 — 문서마다 쌓인다)이다. **차례 튐 ⚠는 `asis_groups.find_order_breaks` 하나**(`/asis`의 `breaks` · 남은 일 목록 · 점검 스크립트). 기록에는 줄 id와 값만 — 원문 글을 담지 않는다(되살릴 글은 범위로 다시 읽는다). 열쇠가 사라지는 묶음의 매핑은 첫 줄이 든 묶음으로 옮기고(`_move_group_mappings`), 매핑이 옮겨지면 `confirm` 없이는 쓰지 않는다. 문단 Excel 되받기도 같은 길을 탄다. → 5.5
  - **매핑에는 사람의 저장만 남고, 물려받기(줄 > 묶음 > 문서)와 묶음 상태는 `mapping_rules.resolve_targets` · `read_group_state` 한 곳에서 푼다** — 응답(`/mappings` · 저장 응답의 `groups`)이 푼 값을 싣고 화면은 다시 풀지 않는다. 저장 한 번이 `bundle_events` `mappings.save` 한 줄이고 되돌리기 한 번이다(그 줄의 행 앞뒤 값이 재료). As-is 대상(`source_id`)은 FK가 아니다 — 문서 · 묶음 · 줄을 지우는 쓰기는 `mappings.delete_document_mappings` · `delete_source_mappings`를 함께 부른다. → 5.7
  - **결과 Excel의 행은 `export_rows.build_restructuring_rows` 하나가 짓는다**(묶음 하나를 앞에서 한 번 읽은 `BundleSnapshot`에서) — 구간 나누기는 `resolve_targets`를 부르고 둘째 구현을 두지 않는다. **To-be Step No. 꼴은 `format_step_no` 하나**(G15). 남은 일 목록은 항목 하나 = 함수 하나(`export.UNRESOLVED_CHECKS`) — 모듈이 제 항목을 더한다. 받기는 `bundle_events` `export` 한 줄(revision은 그대로). → 5.8
  - **바뀌지 않음은 읽을 때 계산하고 저장하지 않는다**(G9) — 판정은 `unchanged_rules.judge_unchanged` 하나(G15, 같은 글은 `normalize_identity`), 견줄 줄은 `unchanged.CompareInputs.collect_compare_lines`(As-is는 물려받기로 그 대상 마디에 간 보이는 내용 줄, To-be는 `tobe_tree.list_subtree_nodes`의 마디 제목 · 줄). 매핑 읽기 · 쓰기 응답 · Excel(`export_rows.build_change_summary`)이 이 값을 쓴다. 저장은 사람이 뒤집은 `unchanged_override`와 `change_summary`뿐. → 5.12
  - **섹션 추천은 매핑에 쓰지 않고 점수를 내지 않는다**(AI 보조 순위가 켜져 있으면 작업 행만 쌓는다) — 점수 글은 `section_rank.build_group_score_text` · `build_section_score_text` 하나씩, 순위는 `rank_sections`가 (마디 id, 근거)만 낸다(응답 모델에 점수 칸 금지 — `test_suggestion_reads_carry_no_score`). 색인은 프로세스 메모리(단일 워커), To-be 문서가 바뀌면 해시로 다시 짓는다. 공장 · 기기 축 거름은 `recommend.filter_docs_by_axis` 한 자리(`axis.filter_candidates_with_flag`를 부른다). → 5.10
  - **AI 보조 순위(N12)**: 매핑 예시는 `examples.refresh_examples(session, bundle_id, group_ids)` 한 함수가 매핑을 바꾸는 쓰기와 같은 트랜잭션에서 새로 고친다 — 매핑 · 묶음을 바꾸는 쓰기를 더하면 이 함수를 부른다 — As-is 손질은 `refresh_document_examples`(그 문서의 묶음 전부 + 사라진 묶음)로 이미 부른다, Seed 가져오기(N13)도. AI 작업의 입력과 추천의 해시 비교는 `recommend.load_rank_inputs` 한 길, 합치기는 `ai.rank_rules.merge_ai_candidates` 하나. → 6.1
  - **To-be 나무는 문서가 Ready가 되는 업로드 트랜잭션에서 한 번 만들고 고치지 않는다**(`tobe.write_tobe_tree`). 마디 경로는 문서 안에서 하나뿐이고 두 언어 세트는 경로로 합친다(같은 언어에 두 번이면 `#2` + 경고 `duplicate_path`). 본문 글의 숫자가 열었을 수 있는 마디는 고치지 않고 경고 `suspicious_section_number`로만 알린다. 자동 번호뿐인 라벨(`Chapter 2.` · `1.1.` · `Appendix 1.`)은 추출 신호 `empty_labels` · `labels_before`로 읽는다 — 추출기는 그 번호를 블록 글에 붙이지 않는다(As-is 줄이 v1과 같게). 줄의 언어는 글자가 아니라 세트로 정하고, 세트 언어 판정은 `_pick_set_langs` 하나다(두 반쪽은 서로 다른 언어 — 둘 다 en이고 한국어 줄 비율 차이가 문턱 이상일 때만 큰 쪽이 ko, 아니면 `#2` 경고로 남긴다). 읽기 API는 구성원만(`bundle.admin` 제외). 스타일 이름은 추출 신호 `style`(추출기 11)에서 읽는다 — 스타일 이름을 코드에 박지 않고 꼴(`[Kor]` · `[Eng]` 꼬리, `Appendix title`, `_Text <k>_`)만 본다. → 5.6
  - **참고 매핑표 Seed · 추천 점검(N13)**: 머리 찾기 `detect_sheet_layout` · To-be 단계 문법 `parse_tobe_step`은 `seed_sheet.py` 한 곳(순수 — 점검 스크립트 `check_group_keys`도 쓴다), 가져오기 `seeds.import_answer_rows`는 **매핑 저장 길 `mappings.apply_mapping_ops`를 한 번**(`SeedWriteOp`, origin seed — 둘째 쓰기 길을 만들지 않는다), 사람 행이 있거나 사람이 지운(`seed_clears` — Seed 묶음의 `clear`가 달고 되돌리기가 걷는다) 묶음 · 문서는 건너뛴다, 섹션 올리기는 `recommend.find_answer_section`(점검과 같은 규칙). 참고 매핑표 xlsx는 `paragraph_excel.check_excel_zip`(ZIP 안전 검사)을 거친 뒤에만 openpyxl, 파일은 남기지 않고 참고 매핑표 글은 로그에 남기지 않는다. 점검 `eval_runs.py`는 숫자만 남기고, AI 칸은 `rank_eval` 작업(`ai/rank_eval_job.py`)이 `evaluate_bundle(use_ai=True, ai_rankings=…)`로 센다. 시험 · 시드의 참고 매핑표는 합성 생성기(`scripts/synthetic_answer_sheets.py`)만(G11). → 5.14
    - 용어 대응: 코드의 answer sheet(`seed_sheet.py` · `AnswerRow` 등) = 화면의 참고 매핑표(reference mapping sheet), 코드의 seed = 화면의 Seed(사용자 결정 2026-12-04).
- **공장 · 기기 값(`axis.py` · `routers/axis.py`, N07)**: 값 목록 `axis_values`(관리 `reference.manage`)와 문서의 `axis_plants` · `axis_instruments` · `axis_source` · `axis_raw`. **맞추기 `match_axis` · To-be 읽기 `compute_tobe_axis` · 거름 `filter_candidates_by_axis` · 정하지 않은 As-is `is_plant_undecided`는 `axis.py` 한 곳** — 둘째 구현을 두지 않는다. `human`(사람이 저장)인 문서는 자동 읽기가 덮지 않고, 날값(`axis_raw`) · 표 글은 로그에 남기지 않는다. → 5.9
- **아이콘 사전(N06)**: 아이콘 판정은 `extract/template_read.is_icon_size` 한 곳(두 변 1cm 미만), 이름 고르기 `resolve_icon_name` · 견줄 글 `build_compare_text` · 템플릿 Seed `find_template_icon_seeds`는 `icon_rules.py` 한 곳(순수). 이름 읽기 · Seed 쓰기 · 뺀 종류 되살리기 판정 `restore_icon_kind`(Restore · 템플릿 업로드가 함께) `icon_dictionary.py`(다른 서비스를 들이지 않는다 — 고리 없이 어디서든 부른다), 판 · 관리 `icons.py`(라우터 `routers/icons.py`). 아이콘 그림은 줄이 아니라 토큰이고(v1 줄을 만든 뒤 걷는다 — 골든 그대로), 토큰 이름은 저장하지 않고 읽을 때 싣는다(묶음 > 사전, 다른 묶음 이름은 제안만). → 5.13
- **템플릿 점수 · 옛 꼴 물음(N05)**: 추출 자식이 `extract/template_read.py`로 템플릿 사실을 함께 읽어 문서에 저장하고, **항목 판정 `check_template` · 점수 `score_template` · 종류 짐작 `guess_doc_kind` · 옛 꼴 `is_old_format` · `should_ask_side`는 `template_rules.py` 한 곳**(순수). 공식 템플릿 관리 · 활성 템플릿 · 참고 값 다시 매기기는 `templates.py`(라우터 `routers/templates.py`, `reference.manage`), Move to As-is는 `side_question.py`(저장된 추출로 업로드와 같은 As-is 줄 함수). 사람이 고친 종류(`kind_source` human)는 다시 짐작하지 않는다. 템플릿 파일은 DB에만. → 5.11
- **`app/sop/ai/` = AI 층.** LLM 경계 `llm.py`(원문을 구분 줄로 감싸고 응답은 정해진 JSON 필드로만), 작업 계약 · 실행 루프 `runner.py`(`JobHandler`: `load → compute → apply`, 단일 워커 — 추천 작업 쌓기의 묶음 잠금도 프로세스 안), 큐 `jobs.py`(`ai_jobs`), 핸들러 표 `handlers.py`(`section_rank`), 순위 규칙 `rank_rules.py`(순수 — 해시 · 프롬프트 · `parse_rank_reply` · 합치기), 작업 `section_rank_job.py`, 글자 n-gram `similarity.py`. 상단 바 작업 목록 `routers/ai_jobs.py`. 불변식은 아래 체크리스트. → 6
- `app/ai_client.py`·`app/ai_usage.py`: 호출 1건당 `ai_usage_events` 한 행(원문 없음), `record_ai_usage`가 자기 짧은 세션으로 남긴다. → 7
- 시각은 전부 `DateTime(timezone=True)`와 `app.clock.now()`(KST, 맨 `datetime.now()` 등은 ruff `TID251`이 막는다). 프런트 표시는 `lib/datetime.ts`(Asia/Seoul).

## 체크리스트 — 같이 움직여야 하는 곳

- **새 `/api/admin/*` 엔드포인트:** 라우터 단 게이트가 없으니 엔드포인트마다 권한 의존성이 필수다(`test_every_admin_route_rejects_a_user_without_permissions`가 잡는다). `/api/access/*`는 라우터 단에 `permission.manage`. → 8.1
- **모델 변경 = Alembic 리비전 필수.** 장부의 번호로 `--rev-id 000N`, 생성물을 직접 읽고 다듬는다. `create_all`은 쓰지 않는다(`test_invariants.py`). → 8.2
  - `test_models_match_migrations`는 **CHECK 제약 차이를 못 잡는다** — 제약을 건드리면 마이그레이션된 DB에 부딪쳐 보는 테스트를 둔다(`test_migrations.py`).
  - 불리언 `server_default`는 `sa.false()` · `sa.true()`로 쓴다 — sqlite에서 만든 생성물의 `sa.text('0')`은 postgres가 거절한다.
  - `batch_job_runs`는 백업 사이드카 계약이라 컬럼을 바꾸면 `scripts/db-backup.sh`의 INSERT도 함께 바꾼다.
  - v2 리비전 번호는 옛 v1 번호(0001~0043)와 겹친다 — 기동 가드는 번호가 아니라 표로 가린다(`db.SchemaState.is_v1`: v1에만 있던 `unit_decisions`가 있거나 v2의 `bundles`가 없으면 v1). v2에 `unit_decisions` 표를 만들지 않고 `bundles` 표 이름을 바꾸지 않는다.
- **묶음 API를 더하거나 바꾸면** `docs/architecture/api-contract.md`의 그 절을 같은 커밋에서. 거절은 `errors.raise_rule(status, code, **context)`만(`app/sop`·`routers/bundles.py`에서 `HTTPException` 직접 금지 — `test_invariants.py`), 새 코드는 프런트 `rule.<code>` en · ko(없으면 `test_every_rule_code_has_a_message_in_both_languages`가 실패한다). DB까지 가는 글자 입력 칸은 `schemas.NO_NUL`(`StringConstraints` 뒤에). → 8.3
- **판정은 한 곳에(제품 명세 §3 G15).** 화면은 서버가 계산해 보낸 값을 그린다. 화면이 사본을 꼭 둬야 하면 `scripts/dump_rule_cases.py`에 사례를 더해 `frontend/src/lib/rule-cases.json`을 다시 뽑는다(`.venv/bin/python -m scripts.dump_rule_cases`, 안 뽑으면 `tests/test_rule_cases.py`가 실패). 지금 사본은 `identity_text.normalize_identity`(화면 `identity-text.normalizeIdentity`) 하나다. → 8.4
  - **물려받기 · 묶음 상태** `mapping_rules.resolve_targets` · `read_group_state` 하나씩 — 진행 수 · Excel · 화면이 이 함수가 낸 값을 쓴다. **Target removed**(To-be 문서를 지워 보낸 곳이 사라진 까닭, D25)는 `find_target_removal` 하나 — 재료는 `document.delete` 기록의 `removed_sources`와 그 뒤 `mappings.save` · `mappings.undo` 기록의 `sources`(지운 뒤 건드린 대상은 까닭이 끝난다)뿐이다.
  - **바뀌지 않음 · 섹션 안 줄 맞추기** `unchanged_rules.judge_unchanged` · `align_lines` 하나씩(실효 상태 `read_effective_state`).
  - **줄의 섹션 · 섹션 글 · 마디 라벨** `tobe_tree.find_section_node` · `build_section_text`(범위는 `list_section_nodes`, 아래 섹션까지는 `list_subtree_nodes`) · `format_node_label` 하나씩 — 추천 · 바뀌지 않음 · 화면이 이 함수들을 쓴다. Excel Step No. 꼴은 여기서 정하지 않는다(`export_rows.format_step_no`).
  - **빈 글자 판정** `segment.py` `is_blank_char`·`has_visible_char`·`INVISIBLE_CHARS`: `isspace()`를 새로 쓰지 않는다(검사 `test_invariants.py`). 빠른 사본 `aux_compare.normalize_for_compare`.
  - **같은 글 정규화** `identity_text.normalize_identity` 하나 — 둘째 정규화를 만들지 않는다(빈 글자만 접을 때는 같은 파일의 `fold_blanks` — 사유 목록).
  - **문단 번호** `numbering.py`: 번호는 줄 글에서 빼지 않는다. 타자 번호 정규식은 `segment.TYPED_NUMBER_RE` 하나.
  - **NUL·서로게이트** 판정은 `segment.has_unstorable_char` 하나.
- **AI 호출:** → 8.5
  - 사내 모델로만 부른다(외부 모델 금지). 예외는 로컬 시험 중계 `scripts/claude_ai_proxy.py` 하나 — 앱 밖 개발 전용 스크립트이고 합성 자료만 보낸다(`anthropic`은 requirements-dev에만, `app/`에서 들이지 않는다). 직원 실명(`name`·`korean_name`)·로그인 ID는 그 기능에 필요할 때만 싣는다(사용자 결정 2026-11-26) — 사내 AI로 부여 읽기(`access/grant_ai.py`, 프롬프트 `access/prompt.grant.md`)가 관리자의 글을 그대로 보낸다.
  - 호출은 `call_ai_recorded`를 거쳐(검사: `test_invariants.py`) 사용량 행을 남기고(실패도 `ok=false`), 사용자에게 보이는 오류는 AI 주소·토큰을 뺀 문구다.
  - **AI 호출 동안 DB 연결을 잡지 않는다** — `call_ai_recorded`는 세션을 받지 않고, 요청 세션을 쓴 핸들러는 호출 직전 `await session.close()`(`ping_ai`).
- **AI 층 불변식 (`app/sop/ai/`) — 새 AI 종류·쓰기 경로를 더할 때 지킨다.** → 6
  - **`load/compute/apply`**: `compute`는 세션을 받지 않는다(`test_invariants.py`). 쓰기는 묶음을 잠근 `apply`에서만.
  - **AI는 제안 행에만 쓴다** — 매핑에는 사람의 저장만 남는다(`app/sop/ai/`는 `Mapping` 모델 · `app.sop.mappings`를 들이지 않는다 — `test_ai_handlers_never_write_mappings`). 응답은 정해진 JSON 필드로만 읽고(`llm.parse_reply`), 모든 글자는 `replace_unstorable_chars`를 거친다(`llm.AiStr`).
  - 로그에는 ID·건수·상태 코드·예외 클래스 이름만(`logger.exception` 금지 — `test_invariants.py`, 트레이스백에 값이 실린다). 점수는 사용자 응답과 로그에 싣지 않는다.
  - 로깅: `app` 로거는 기동 때 INFO로 켜진다(`timing_log.py`) — `logger.info` 인자에도 SOP 원문 · 참고 매핑표 글 · AI 입출력 원문을 싣지 않는다.
  - AI와 임베딩이 꺼져도 모든 화면과 Excel이 돈다.
- **시드는 로컬 전용**: `scripts/reset_db.py`(옛 v1 로컬 DB면 표를 모두 지우고 기준선부터) → `scripts/seed_v2_demo.py`(합성 묶음 둘 + owner의 `bundle.create` + 묶음마다 데모 문서 넷 `scripts/demo_docs.py`(To-be 둘은 템플릿 구조의 합성 WI · SOP `scripts/synthetic_tobe.py`) + 번호 묶음 데모 As-is 셋 `scripts/synthetic_asis.py` + 영어 묶음의 데모 매핑, `--worst`면 최악 합성 묶음도). 최악 합성 묶음 `scripts/synthetic_worst.py`(To-be 쪽은 `scripts/synthetic_worst_tobe.py`), 실사례 묶음 점검 `scripts/check_group_keys.py`(숫자만). 모듈이 표를 더하면 시드에 문서 · 매핑을 더하고 `tests/test_seed_v2_demo.py`를 함께 고친다. 합성 DOCX 부품은 `scripts/synthetic_docx.py`(python-docx), 낮은 수준의 XML 팩토리는 `tests/docx_factory.py`. → 10

## 규칙 — backend에서 불러오는 것

아래 규칙은 루트에서 세션마다 싣지 않고 이 폴더를 다룰 때만 실린다(2026-11-14 문맥 정리).

@../rules/languages/python.md
@../rules/backend/config.md
