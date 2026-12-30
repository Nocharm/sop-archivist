# 프로젝트 전체 검토와 고도화 후보 (v2.5.66)

2026-12-16, dev `889670f1`(= 운영 v2.5.66) 기준의 읽기 전용 검토다. 코드 · 자료는 바꾸지 않았다. 영역 일곱(backend 핵심 · Assign 화면 · 추천/AI · 문서 읽기/Excel · 운영/보안 · 제품 · 시험/코드 건강)을 에이전트가 따로 검토했고, 무거운 주장 셋은 다른 검증자가 반박을 시도했으며(§1의 "확인" 칸), 첫 검토가 못 본 곳 셋(안쪽 id의 묶음 대조 · 서버에서만 깨질 곳과 경합 · Assign 밖 화면)을 더 봤다. **방향은 2026-12-19에 사용자가 채팅에서 정했다**(§3 · §4 — 결정 페이지 https://claude.ai/artifact/8NxH8YdyXATZ8kFekxWEhK 의 열두 문항은 "너무 많다"고 해 쓰지 않았다). 미룬 주제가 끝나거나 버려지면 정한 것은 제품 명세 §2.3으로 옮기고 이 문서를 지운다.

못 본 것: 브라우저 실행과 시간 측정, 운영의 실제 숫자(매핑 출처 분포 · Bundle별 사람 수 · 기록 수 · AI 호출 수), 실사례 docx와 사내 모델 실물, postgres에서의 동작, 서버 디스크 · 로그 설정. 시험 · 스모크 전체는 돌리지 않았다. 실측이라고 적은 수는 모두 맥 · sqlite · 합성 자료다.

## 0. 단단한 곳

- **권한 · 인증**: 라우터 20개 파일에서 guard가 빠진 쓰기 · 민감 읽기를 찾지 못했다. 구성원이 아니면 404(`sop/membership.py:76-94`), keycloak 모드에서 `X-Dev-User`는 쓰이지 않는다(`auth.py:30-35`). 본문 · 경로에 실린 안쪽 id(매핑 · 문단 · 줄 · 문서 · AI 요청)도 모두 그 묶음으로 묶여 있다 — 묶음 A 경로에 묶음 B의 id 27가지를 보낸 스크래치 시험이 모두 404 · 422. 알아둘 것: 묶음 조건 없는 도우미(`load_paragraph_briefs` · `_load_paragraph_lines` · `load_line_paragraphs`)는 지금 호출자가 대조한 id만 넘긴다.
- **동시 쓰기의 안전**: 쓰기는 모두 `lock_bundle`(FOR UPDATE) → revision 대조 → revision+1. 겹쳐 써서 자료가 어긋나는 길은 찾지 못했다. AI 작업 실행기도 apply 전에 같은 잠금을 잡고 입력 해시를 다시 대조해, 도는 중에 문단 · 문서가 사라지면 `stale`로 조용히 건너뛴다(`ai/runner.py:117-127`, 돌려서 확인).
- **업로드 방어 · Excel**: zip 항목 수 · 풀린 크기 · 압축비, DRM · altChunk 거절, 자식 프로세스 + 60초 + `RLIMIT_AS`. 9열 머리는 `sheet_model.py:22` 한 곳, 수식 주입 막음(`excel_export.py:93-106`).
- **로그 위생 · 검사**: 로그에 원문 · 바인딩 값 없음(`db.py:55`). `as any` · `ts-ignore` 0, effect 기준선(효과 34 · 타이머 30)은 12-03 뒤 그대로.

## 1. 확인한 위험

| # | 무엇 | 근거 | 심각도 | 확인 |
|---|---|---|---|---|
| R1 | **Re-read · 문서 다시 올리기가 매핑과 손질 기록을 지운다**(사용자 결정 2026-12-10, 제품 명세 §2.3 "매핑은 문단 id"). 지운 행 값은 `document.reread` · `document.delete` 기록에는 없다(2026-12-23 고침: 저장할 때마다 `mappings.save` 기록에는 행 앞뒤 값으로 사유 · Change summary가 남아 있다 — 덤프만이 길은 아니다). docx 읽기(`extract/docx_reader.py`)를 고쳐도 Re-read는 저장된 추출을 다시 파싱하므로 이미 올린 문서에 닿지 않는다. To-be 개정본은 옛 판 옆에 올릴 수 있으나 매핑은 손으로 다시 보낸다 | `sop/documents.py:240-299`, `paragraph_store.py:82` · `:112`, `mappings.py:1687-1708` | 높음 | 검증함 |
| R2 | **배포 직전 덤프가 없다.** 기동 때 Alembic이 저절로 올라가고, 낮 배포를 되돌리면 기댈 곳은 05:00 덤프다 | `ci/deploy.sh`(pg_dump 없음), `main.py` lifespan | 높음 | 코드 |
| R3 | **복구를 해 본 기록이 없다.** 덤프 검증은 `pg_restore --list`까지, 덤프는 같은 서버에만 | `scripts/db-backup.sh:76`, `docs/deploy/backup.md` §3 · §4 | 높음 | 기록 없음까지만 |
| R4 | **앞 문단을 처음 저장하면 뒤 문단의 받아 둔 AI 순위가 버려진다.** 입력 해시 = 점수 글 + 후보 집합 + 예시 집합인데, 앞 문단 가산이 후보 집합을 바꾸고 새 예시가 위 4에 든다. 시드에서 7.1 저장 뒤 7.2~7.5 넷 중 셋~넷의 해시가 바뀌고 새 작업이 쌓였다. v2.5.64부터 화면이 AI를 기다리므로 문단마다 다시 기다린다 | `ai/rank_rules.py:72-90`, `section_rank.py:381-389`, `recommend.py:846-856` · `:1016`, `examples.py:432-459` | 높음 | 돌려서 확인(합성 5문단), 실사례 비율은 모름 |
| R5 | **두 Tree가 커서 · 가리킨 자리까지 앞에서부터 전부 그리고 줄지 않는다.** 추천이 도착하면 사람이 가리키지 않아도 첫 후보까지 한 커밋에 그린다. 그려진 행 수가 다른 모든 다시 그리기의 곱수 | `paragraph-tree.tsx:271`, `lib/use-progressive-list.ts:26` · `:37`, `lib/suggest-model.ts:37-41` | 높음 | 검증함(숫자는 안 잼) |
| R6 | **고친 것이 나아졌는지 재는 장치가 없다.** 추천 점검은 2026-12-10에 들어냈고(사용자 결정), 추적되는 실사례 docx 0개, 합성 정답 19건은 스크립트로만 채점. 추천 조절값은 합성 자료로 정했다. Batch 보내기도 `origin="human"`이라 쓰임을 가를 수 없다 | `section_rank.py:39-57`, `scripts/score_paragraphs.py`, `exact_match.py:948` | 높음(과정) | 코드 |
| R7 | **손질 · 충돌 뒤 쪽 전체를 다시 받는다.** 묶음 revision 하나가 모든 쓰기의 충돌 열쇠라 남의 저장 한 번 뒤 내 저장은 409 → 문단 두 쪽 + 매핑 다시 읽기(합성 최악 한 쪽 5.2MB · 0.35초). 큰 읽기는 `to_thread` 없이 이벤트 루프에서 짓는다. 문단 응답은 시험 예산 5MiB에 0.4% 남음 | `mappings.py:1387-1388`, `routers/paragraphs.py:35-41`, `lib/use-assign-data.ts:64` · `:79-98` | 중간 | 코드 + 실측 |
| R8 | **Target removed 판정이 저장 · 읽기마다 저장 기록 payload를 전부 읽는다**(To-be 문서를 한 번이라도 지우거나 Re-read한 뒤). 단건 저장 24ms → 기록 750건 뒤 45~53ms, 선형, 잠금 안 | `mappings.py:553-584`(호출 `:669` · `:1114`) | 중간 | 코드 + 실측 |
| R9 | **장애 알림이 없다.** 500 · 백업 실패 · AI 모두 꺼짐은 화면을 열어야 보인다. 디스크 여유를 재는 곳 없음, compose에 로그 회전 없음, `/api/health`는 DB를 안 본다(헬스체크는 db 서비스만) | `docker-compose.yml`, `main.py:121` | 중간 | 코드(서버 설정은 모름) |
| R10 | **AI 작업의 약한 고리** ① 답에서 빠진 문단이 "제안 없음"으로 저장돼 **Get suggestions**로도 다시 묻지 않는다(의도된 동작이나 다시 물을 길이 없음, R4를 고치면 드러난다) ② 답 없이 매달리는 모델이 첫 차례면 60초 × 3 뒤에야 넘어간다 — 실제 호출 실패가 연속 실패 수에 들지 않는다 ③ 모델 문맥과 견주는 검사가 없고, `client_error`로 실패한 덩이는 볼 때마다 5분 간격으로 횟수 제한 없이 다시 쌓인다. 429 · 408도 `client_error` | `ai/section_rank_job.py:258-262`, `ai_health.py:127-129`, `ai/llm.py:196-215`, `ai/jobs.py:29` · `:108-112` | 중간 | 돌려서 확인(②는 코드) |
| R11 | **서버에서 처음 도는 코드.** 시험은 모두 sqlite — FOR UPDATE · 부분 유니크 색인 · String 길이는 postgres에서 처음 실행. dev 배포는 시험을 기다리지 않는다. 화면 배선은 맥에서 돌리는 스모크만 잡는다 | `.gitlab-ci.yml:93`, `tests/conftest.py:13` | 중간 | 코드 |
| R12 | 숨긴 글자(`w:vanish`) · 자리표시 글이 보이는 글로 읽힌다. `lvlRestart` · `isLgl` 미지원 | `docx_reader.py:189-192` · `:300-324` | 중간~낮음 | 작은 docx로 확인 |
| R13 | 보낸 곳 따라가기(J)와 ↓n 칩이 안 그린 행에 닿지 못한다(지금은 R5의 미리 그리기에 가려짐) | `lib/use-link-lines.ts:232-236` · `:246-255` | 낮음 | 검증함 |
| R14 | Re-read가 묶음 잠금을 쥔 채 파싱한다. 문단 조작 되돌리기가 되살리지 못한 매핑 수를 알리지 않는다. `bundle_events` · `ai_jobs` · `ai_suggestions`를 지우는 곳이 없다 | `documents.py:276-283`, `paragraph_edit.py:1952-1988`, `mappings.py:1559-1570` | 낮음 | 코드 |
| R15 | 병렬 pytest 기본 명령(`-n auto`)이 벽시계 예산 시험을 함께 돌려 흔들린다(CI는 `-m "not slow"` 뒤 따로). 표시 없는 벽시계 단언 셋 | 루트 `CLAUDE.md` Commands, `tests/test_examples.py:269`, `test_drawings.py:61` · `:75` | 낮음 | 코드 |
| R16 | 죽은 코드와 그것만 지키는 시험(`app/sop/ai/similarity.py`, `renumber.py` 함수 넷, `numbering.py` 함수 아홉, `components/ui/view-switch.tsx` · `version-input.tsx` · `menu-lang-row.tsx`). `rules/common/documentation.md`가 v1 명세만 "옮기지 않는다"로 지킨다. `docs/README.md`가 "릴리스 뒤 지운다"고 한 문서가 남았다(`qa/2026-12-03-v1650-review` 8.9MB 등). 낡은 docstring(`numbering.py:1-4`, `noise.py:1-7`) | 왼쪽 경로 | 낮음 | 코드 |
| R18 | **로그인 갱신이 실패하면 새로고침 전까지 모든 요청이 401.** `sendRequest`는 401에 토큰을 다시 받거나 다시 보내지 않고, react-oidc-context 3.3.1은 `isAuthenticated`를 사용자를 읽을 때만 셈해 AuthGate가 로그인으로 보내지 않는다. 다시 로그인하면 쓰던 글이 사라진다 | `frontend/src/lib/api.ts:149-167`, `components/providers.tsx` AuthGate | 중간 | 코드 + 라이브러리 dist, 재현 안 함 |
| R19 | **`doc_lines.number` String(40)에 60자까지 들어간다** — 글 없는 자동 번호 문단의 번호 글자(60자에서 자름)가 다음 줄의 `number`가 된다. sqlite는 받고(52자 저장 재현) postgres는 업로드 · Re-read가 500일 것으로 본다 | `extract/docx_reader.py:69` · `:1296`, `paragraphs.py:653-655`, `sop/models.py:328` | 중간 | sqlite로 재현, postgres는 추론 |
| R20 | **Export가 잠금 없이 SELECT를 열 번 남짓 한다**(READ COMMITTED). 매핑을 읽은 뒤 `load_side` 전에 남의 문단 조작 · Re-read가 커밋되면 못 찾는 대상이 빈칸이 돼 조용히 미배정처럼 나간다 | `sop/export.py:84-150`, `export_rows.py:420` · `:507` | 낮음~중간 | 코드(재현 안 함) |
| R21 | Assign 밖 화면: 올리는 중 페이지를 떠나도 막지 않고(`documents-board.tsx:108-113`) 실패한 파일은 다시 골라야 한다(`lib/upload-model.ts:107-111`) · 공용 Modal이 Esc · 배경 한 번에 닫혀 고친 글을 잃는다(`components/modal.tsx:63-65`, 공지 창은 이미 미룬 항목) · AI 작업 목록이 숨긴 탭에서도 3~30초마다 묻는다(`lib/use-ai-jobs.ts:45-48`) · Export 화면 숫자는 연 때 한 번만 받는다 · 공지 feed 상한 없음, 공지 저장에 revision 대조 없음 | 왼쪽 경로 | 낮음~중간 | 코드 |
| R17 | 파싱 둘이 함께 돌면 메모리 합이 약 1.7G(셈). `RLIMIT_AS`는 자식마다라 합을 못 막는다 | `extract/worker.py:165-178` | 중간 | 추정 |

## 2. 고도화 주제와 스텝

크기는 코딩 세션 기준(S 반나절 이하 · M 1~2일 · L 그 이상). 브랜치 이름은 제안이다.

### 가. 재는 틀

| 스텝 | 브랜치 | 크기 | 요점 |
|---|---|---|---|
| 추천 채점 스크립트 | `feat/rank-eval-1-script` | S~M | `scripts/eval_recommend.py` + `tests/rank_answers/*.json`(선례: `score_paragraphs.py` + `paragraph_answers`). top-1 · top-3 · 후보 0 비율 · 근거 줄 적중, 갈래별(한 줄 · 표 · 교차 언어 · 긴 문단) |
| 글자 추천 하한 | `feat/rank-eval-2-gold` | S | 결정적이라 pytest "기준선보다 낮지 않음"으로. AI 쪽은 로컬 · :4444에서만 |
| 합성 정답 하한 | `test/paragraph-answer-floor` | S | 합성 정답 19건의 조작 수 ≤ 기준값을 시험으로 고정 |
| 실사례 파서 스냅숏 | `test/real-case-snapshot` | S~M | `tests/real_cases/*.docx`마다 줄 · 문단 · label · 표/그림 상자 · 숨김 수 JSON, `UPDATE_GOLDEN=1`. **선결: 가린 실사례 docx를 저장소에(이 맥에는 사례집 글만 있다)** |
| Assign 속도 재기 | `chore/assign-perf-harness` | S~M | `frontend/scripts/pw-perf-assign.mjs` + 큰 시드. `docs/qa/2026-11-assign-perf.md`가 말하는 스크립트는 지금 없다 |
| 쓰임 숫자 | `feat/usage-mapping-origin` | S~M | 관리 Usage에 매핑 출처 비율 · Batch로 끝난 몫. `origin`에 `batch`를 더하면 CHECK를 넓히는 리비전(더하기만) |

### 나. 운영 안전망

| 스텝 | 브랜치 | 크기 | 요점 |
|---|---|---|---|
| 배포 직전 덤프 | `ci/pre-deploy-dump` | S~M | `ci/deploy.sh`가 빌드 앞에 `pg_dump -Fc` → `pg_restore --list` → `pre-deploy-*.dump`. `set -x` · `.env` 출력 금지 그대로, 보존 규칙, `gitlab-runner.md` 7절 · `backup.md` 고침 |
| 지운 매핑 값 남기기 | `feat/removed-mapping-snapshot` | S | 문서 지우기 · Re-read · Move 기록에 지운 행 값을 실어 복구할 수 있게 |
| 깊은 헬스 + 로그 회전 | `ops/deep-health` → `ops/log-rotation` | S | `/api/health`가 `SELECT 1`, backend · frontend compose healthcheck, 서비스마다 `logging: max-size/max-file`. `rules/backend/docker.md` 먼저 |
| 밤 점검 요약 | `feat/ops-digest-1-collect` → `-2-webhook` | M | 지난 24시간 500 수 · 백업 실패 · `/backups` 디스크 여유 · AI 모두 꺼짐. 새 env 하나(3곳) |
| 줄 번호 칸 길이 | `fix/doc-line-number-length` | S | `EMPTY_LABEL_MAX_CHARS`를 40으로 내리거나 칸을 60으로(리비전). 불변식 시험: 극단 docx를 올린 뒤 모든 `String(n)` 칸에서 `max(length) <= n` |
| Export 한 장면으로 읽기 | `fix/export-snapshot-revision` | S | 스냅숏 앞뒤의 `bundle.revision`이 다르면 한 번 다시 읽기. `load_side`를 monkeypatch한 시험 |
| 쓰던 글 지키기 | `fix/auth-401-silent-retry`(M) · `fix/modal-dirty-close`(S) · `feat/upload-guard-retry`(S~M) | S~M | 401이면 한 번 조용히 다시 받고 다시 보냄, 실패하면 화면을 둔 채 새 탭 로그인 · Modal에 `isDirty` · 올리는 중 이탈 가드(`lib/leave-guard.ts`)와 네트워크 · 5xx 실패 줄 Retry |
| 사람 손 | - | S | 복구 연습 한 번과 기록, 운영 인수인계 부록(.env 항목 뜻 · 복구 · 되돌리기 · Keycloak · 이미지 tar 반입) |

### 다. 큰 Bundle에서 덜 기다리게

| 스텝 | 브랜치 | 크기 | 요점 |
|---|---|---|---|
| Tree memo | `perf/assign-tree-memo` | S | `assign-board.tsx:717-718` `ancestors` · `:2052-2057` `headExtra`를 `useMemo`로. 무관한 상태(사유 타자 등)에서만 이득 |
| 미리 그리기 걷기 + 따라가기 | `fix/assign-follow-unrendered` | S~M | `paragraph-tree.tsx:271`에서 자동 첫 추천을 빼고, follow 닻 행을 `minVisible`에 넣고, ↓n은 `revealInTobe` 길로(R13과 함께여야 한다). 스모크에 120행 넘는 단계가 없어 `paragraph-tree.test.ts`에 시험 |
| AI 해시 안정화 | `fix/ai-rank-hash-stable` | S~M | 해시의 후보를 가산 전 글자 겹침으로 고정, 예시는 해시에서 뺌. `RANK_PROMPT_VERSION`을 올리면 한 번 다시 묻는다. "앞 문단 첫 저장 뒤에도 ready" 시험 |
| AI 견고함 셋 | `fix/ai-missing-reask` · `fix/ai-call-failures-count` · `fix/ai-prompt-budget` | S씩 | R10의 ① ② ③. 셋째는 AI 줄 고르기를 켜기 전 선결 |
| Target removed 떼기 | `perf/target-removal-scan` | S | `mappings.py` `_load_target_removals`만. 판정 `find_target_removal`은 그대로 |
| 문서만 다시 받기 | `feat/paragraph-edit-returns-document` | M | `load_side(document_ids=…)`가 이미 있다(`paragraph_store.py:343`). `GET paragraphs?document_id` → 프런트 병합 → `EditResult`에 매핑 delta. API 계약 변경. 프런트는 문서 · 상태를 깊은 비교로 옛 객체 재사용 + 행에 `tobeIndex` Map 대신 값 내리기 |
| 섬 + 빈 칸 | `refactor/tree-reveal-hook` → `perf/assign-islands-1-model` → `-2-tree` → `-3-links` | M~L | 앞부분 + 꼭 그릴 행 둘레만 그리고 사이는 높이 추정 빈 칸. 깨지는 곳: `link-lines.ts` `planLinkPaint` · `hover-links.ts:175-178`의 "안 그린 것 = 아래", `flashRow` · `seam-flash` · `use-practice`의 `querySelector`. 재는 틀이 선결 |
| (나중) delta 따라잡기 | 설계부터 | L | `bundle_events`에 revision 칸 → `GET mappings/changes?since=N`. 운영의 동시 편집자 수 · 409 빈도를 먼저 잰다 |

`content-visibility:auto`는 보류한다 — 칠만 줄고 React 렌더는 그대로이며 행 안 칩 팝(`status-chip.tsx:199`)이 잘린다. `assign-board.tsx`(2,367줄 · 훅 80)는 위 스텝마다 한 덩어리씩 뗀다: 추천 파생(540-660) → 펼침 · 굴림 → 보내기 → 글쇠. 그대로 두기를 권하는 큰 파일: `docx_reader.py`(12-10 뒤 0커밋) · `paragraph_edit.py`(판정 한 곳의 근거) · `mappings.py` · `recommend.py`.

### 라. Re-read · 개정본에 매핑 옮기기

12-10 결정(Re-read는 지우고 새로 짓는다)은 기본으로 두고 옮기기를 선택으로 더하는 안이다. 닻: 같은 추출이면 `DocLine.block_seq` · `spans`가 그대로다 → 다르면 `identity_text.get_identity_key` 열을 `difflib`으로 → 남은 줄은 같은 `label` 문단 안에서 `judge_unchanged`. 새 판정 함수 하나(`carry_rules.match_lines`)가 이미 있는 판정만 부른다. 원본 바이트는 `DocumentFile`에 있어 다시 추출할 수 있다. `StructureEdit.payload`는 되돌리기용 id 차분이라 그대로 다시 틀 수 없고, 사람이 건드린 줄의 최종 상태를 읽어 기존 조작 함수로 다시 건다.

| 스텝 | 브랜치 | 크기 | 요점 |
|---|---|---|---|
| 미리 보기 | `feat/carry-1-preview` | M | 확인 창에 맞춘 수 · 옮길 수 · 잃을 수. 자료를 바꾸지 않는다 |
| 원본에서 다시 추출 | `feat/carry-2-reextract` | S~M | docx 읽기 고침이 이미 올린 문서에 닿는다 |
| 매핑 옮기기 | `feat/carry-3-mappings` | L | 옮길 목록을 Batch 꼴로 보내기(되돌리기 됨) |
| 손질 다시 걸기 | `feat/carry-4-edits` | L | 숨김 · 경계 · 쪼개기 · 표 읽기. 못 건 것은 목록으로 |
| 개정본에서 옮겨 오기 | `feat/carry-5-revision` | M | 새 문서 + 옛 판에서 옮겨 오기 → 옛 판 지우기 |

위험: 되풀이되는 짧은 글(N/A · Refer to…)의 잘못 옮김 → 짧은 글은 확실한 짝에서 빼고 합성 판 쌍 골든 + 실사례 두 판으로 시험. 판정 사본 금지는 `test_invariants`로. 계획에 `bundle.revision`을 실어 적용 때 대조.

### 마. 여럿이 하기 · 끝내기 (시안부터)

- **나눠 하기**(M): As-is 문서마다 담당, "내 몫" 거름, 문서별 · 사람별 진행. 지금은 묶음 전체 수만 보이고 담당 칸이 없다(`sop/models.py`).
- **결과 자기 점검**(M): Export 남은 일에 "숫자 · 부정 바뀜"(`restructuring-rules.md` RW01) · "앞뒤와 동떨어진 섹션으로 보냄"을 경고로. 받기는 막지 않는다. 실사례로 헛잡음부터 잰다.
- **낸 판 보관**(S~M): Submitted 표시 + 낸 Excel 사본(시각 · 사람 · 버전). 잠그지 않는다.
- **Bundle 사이 다시 쓰기**(M~L): 같은 글을 다른 묶음에서 보낸 곳 보이기. D5(남의 묶음 글은 화면에 안 보인다)와 부딪혀 결정이 먼저. 근거: 명세 §8.2(같은 묶음 안 25자 이상 문단의 42~61%가 다른 공장 WI에도 있다).

### 바. 추천 품질 · 개발 속도

- **추천**(가 뒤에): 임베딩으로 AI 후보 넓히기(`recommend._list_ai_candidates`, 색인이 다 됐을 때만 — 해시 흔들림, M) · 자리 가중(앞 대상의 다음 형제 · 문서 짝, S~M) · 조절값을 실사례로 다시 재기 · AI 줄 고르기 결정. 12-15 "고칠 것 일곱" 가운데 코드에 남은 것은 교차 언어 → 삭제될 듯 + 순위 함께 → 제목뿐인 As-is의 자식 밀어냄 순.
- **시험**: `test/slow-split`(S) · `test/perf-best-of-3`(S) · `test/smoke-assign-subprefix`(M — 단계 127개 중 `assign:` 83개, 하위 머리 없음) · `ci/dev-gate`(S — ruff · tsc · `test_invariants` · `test_migrations`를 deploy-dev `needs`에) · postgres 시험 레인(M, 러너가 postgres 컨테이너를 띄울 수 있어야).
- **화면 작은 것**: `perf/ai-jobs-poll-hidden`(S, 숨긴 탭에서 멈춤) · `fix/export-refresh-on-focus`(S, 탭이 다시 보일 때 미리보기 다시 받기 + 공지 feed 상한).
- **Alembic에서 조심할 꼴**: CHECK를 바꾸는 리비전은 postgres에서 표 전체를 다시 검사한다(`mappings`가 커지면 기동이 길어진다). `sqlite_sequence` 도우미는 dialect 가드와 함께, 색인은 `sqlite_where`와 `postgresql_where`를 늘 함께.
- **청소**: `refactor/drop-dead-backend` · `refactor/drop-dead-ui` · `docs/cleanup-post-release`(R16) · i18n을 화면별 파일로(M, 30일 559커밋이 몰린 파일).

## 3. 정한 것 (사용자 결정 2026-12-19)

기준 둘: **쓰는 사람이 큰 차이를 느끼면 안 된다** · **사람이 매번 챙겨야 하는 것은 하지 않는다.** 그리고 실문서 · 사내 모델 시험은 개발 맥에서 못 한다 — 그것으로만 판단되는 것은 여기서 정하지 않는다.

| | 항목 | 상태 |
|---|---|---|
| 함(v2.6.0 dev) | 배포 직전 자동 덤프(R2) | `ci/pre-deploy-dump`. 덤프가 실패하면 배포를 멈춘다(사용자 확인 2026-12-19 "권함으로"). 컨테이너 안의 덤프 명령은 운영 배포에서 처음 돈다 |
| 함(v2.6.0 dev) | 로그인 연장 실패 뒤 401 고착(R18) | `fix/auth-401-silent-retry` — 조용히 한 번 다시 받아 한 번 다시 보냄. Keycloak 모드에서만 돌아 운영에서 처음 실제로 돈다. 갱신이 끝내 실패했을 때 화면을 둔 채 로그인하는 길은 남았다 |
| 함(v2.6.0 · v2.6.1 dev) | 긴 Tree 그리기(R5 · R13) | v2.6.0 `perf/assign-tree-cheap`: 무관한 다시 그리기 걷기 · 추천까지 미리 그리기 걷기 · 안 그린 행 따라가기와 ↓ 칩(As-is 문단을 고른 뒤 To-be 줄 5,121 → 119, 그러나 먼 줄을 부르면 그 줄까지 전부 그리고 줄지 않았다). v2.6.1 `perf/assign-tree-window`(사용자 2026-12-19 "긴 트리 마저 고친 뒤"): 근본(섬 + 빈 칸) — 화면 둘레와 부른 줄 둘레만 그리고 나머지는 빈 칸, 600줄을 넘으면 먼 덩이부터 걷는다. 최악 합성 묶음(개발 모드)에서 먼 추천을 가리킨 뒤 To-be 줄 5,121 → 236 ~ 351, 화살표 다섯 번 0.33 ~ 1.07초 → 0.04 ~ 0.15초. 실제 긴 Bundle(:4444)과 Safari는 못 봤다 |
| 함(v2.6.2 dev) | AI 받아 둔 순위 지키기(R4) | `fix/ai-rank-keep-stale`(사용자 2026-12-19 "권함으로" — §3.1의 꼴). 앞 문단을 보내도 받아 둔 순위를 새 답이 올 때까지 보이고 뒤에서 다시 묻는다. 리비전 0033(칸 하나 더하기만). 가짜 AI로만 봤다 — 실제 모델에서 옛 답과 새 답의 차이는 못 쟀다 |
| 함(v2.6.2 dev) | 줄 번호 칸 길이(R19) | `fix/doc-line-number-length`(사용자 2026-12-19 "1, 2는 오케이"). 파서가 번호 칸에 넣을 때 40자에서 자른다 — 리비전 없음. postgres에서의 거절은 재현하지 않았다 |
| 함(v2.6.2 dev) | Export 한 장면으로 읽기(R20) | `fix/export-snapshot-revision`. 읽는 앞뒤 revision이 다르면 한 번 다시 읽는다(잠그지 않는다) |
| 미룸 | 추천 채점 · 실사례 파서 스냅숏(가) | 실문서가 있어야 뜻이 있다 |
| 함(v2.6.3 dev) | Re-read에서 매핑 지키기(라의 앞부분) | `feat/reread-keep-mappings`(사용자 2026-12-23, 시안 가안). 똑같이 나온 줄 · 문단이 옛 id를 지키고 달라진 것의 매핑만 지운다. 지운 매핑 값 남기기는 하지 않는다 — 값은 저장 기록에 이미 있다 |
| 함(v2.6.4 dev) | 문서를 지운 뒤 되돌리기 막힘 | `fix/undo-after-document-delete`(사용자 2026-12-23). 지우기 · Move도 다시 읽기처럼 되돌릴 수 없게 된 저장을 차례에서 뺀다 |
| 함(v2.6.5 dev) | 느린 시험 따로(R15) · 로그 상한(R9) · 답 없는 모델 한 번에 넘기기(R10 ②) · Target removed 떼기(R8) · 탭으로 돌아올 때(R21) · 청소(R16) | `fix/quiet-fixes-v265`(사용자 2026-12-23, 표 권함대로) |
| 함(v2.6.6 dev) | 쓰던 글 지키기(창, R21) | `feat/keep-draft-on-close`(사용자 2026-12-23, 시안 가안 — 있는 확인 창). 고친 글이 있을 때만 한 번 묻는다 |
| 함(2026-12-23) | postgres 시험(R11) | `test/postgres-lane`. `TEST_POSTGRES_URL`을 주면 시험 전체가 postgres에서 돈다(맥에서 사람이 부를 때만 — GitLab 파이프라인에는 넣지 않았다, 러너 준비가 필요하다). 제품 결함은 나오지 않았다 |
| 함(v2.6.7 dev) | AI가 빠뜨린 문단 다시 묻기 · 거절된 요청 되풀이(R10 ① ③) | `fix/ai-missing-reask`(사용자 2026-12-23). 빠진 문단만 한 번 더, 거절은 5 → 60분으로 늘려 다시. 429 · 408을 다음 모델로 넘기지는 않았다(4xx는 넘기지 않는다 — 결정 H4 그대로). 로컬 Claude 중계로 확인, 사내 모델의 빈도는 모른다 |
| 함(v2.6.7 dev) | 올리는 중 이탈 가드(R21) | `fix/upload-leave-guard`(사용자 2026-12-23). 탭 닫기 · 새로고침만 묻는다 — 앱 안에서 옮겨 가면 보내기가 이어진다 |
| 미룸 | 실패한 파일 Retry(R21) · 새 탭 로그인(R18 나머지) · 문서만 다시 받기(R7) · 속도 재기 · 쓰임 숫자 · 추천 조절 · 숨긴 글자(R12) · 복구 연습(R3) | 사용자 2026-12-23. 까닭은 차례로: 잃는 글이 없다 · v2.6.0의 조용한 다시 받기를 운영에서 먼저 본다 · 일이 크다 · 재기만 한다 · 실문서가 있어야 한다 · 사람 손 |
| 뺌 | 깊은 헬스 · 개발 배포가 시험 기다리기 · 쌓인 기록 지우기(R14) · 큰 파일과 스모크 이름 나누기 | 사용자 2026-12-23. 헬스 값은 배포 스크립트만 보는데 기동이 이미 DB를 거친다(장애 알림을 하면 함께) |
| 미룸 | 개정본에 매핑 옮기기(라의 나머지), 새 기능 넷(마) | 화면이 바뀐다. 개정본은 실제 개정본 쌍이 있어야 정확도를 본다 |
| 미룸 | 장애 알림(R9) | n8n 흐름은 사람이 한 번 만들어야 한다. 한다면 관리자 상단 바 표시부터 |
| 뺌 | 주 1회 오프서버 사본 | 매주 손이 간다 |

### 3.1 AI 받아 둔 순위 지키기 — 고치기 전에 알 것

(v2.6.2에서 아래 "권하는 꼴"로 했다. 제안 표에 더한 칸은 "글 · 후보 해시"가 아니라 **답이 선 바탕**(As-is 점수 글 · 고를 수 있는 To-be 문서 · 답이 가리킨 To-be 문단의 글)이다 — 앞 문단 가산이 후보 집합 자체를 바꿔서 후보 전체를 넣으면 여전히 버려진다. 상세는 `docs/architecture/backend.md` 6절 "받아 둔 옛 답".)

- 미리 돌리기는 몇 문단 앞이 아니라 **문서 전체**를 덩이로 쌓는다(`recommend._schedule_ai` — 고른 문단이 든 덩이만 사람 순위, 나머지는 미리 돌리기).
- 그래서 입력 해시에서 예시를 아예 빼면, Bundle을 연 직후(사람 매핑이 거의 없을 때) 받은 답이 끝까지 쓰인다 — "사람이 보낸 것을 예시로 순위를 다시 매긴다"(N12)가 그 Bundle 안에서는 거의 먹지 않게 된다. 앞 문단 하나의 영향(예시 넷 중 하나 · 앞 문단 가산 한 곳)은 작지만, 쌓여 가는 예시 전체가 빠지는 것은 작지 않을 수 있다(재지 못했다).
- 권하는 꼴: **버리지 않고, 새 답이 올 때까지 옛 답을 보인다.** 저장 뒤에도 뒤에서는 지금처럼 다시 묻되(예시가 반영된다), 사람이 그 문단에 먼저 닿으면 기다리게 하지 않고 받아 둔 옛 답을 보인다. As-is 글이나 To-be 문서가 바뀐 낡음은 지금처럼 버려야 하므로 "글 · 후보만 본 해시" 칸 하나를 제안 표에 더하는 리비전(더하기만)이 든다. 보고 있는 목록을 새 답으로 갈아 끼우지는 않는다(v2.5.64 "AI가 다 본 뒤 한 번에" 결정).

## 4. 남은 물음

- (정함 2026-12-19) 배포 직전 덤프가 실패하면 배포를 멈춘다 · AI 받아 둔 순위는 §3.1의 꼴로(v2.6.2).
- (정함 2026-12-23) Re-read에서 매핑 지키기로 하고 지운 매핑 값 남기기는 뺐다(v2.6.3). 그 앞의 물음: 사용자 2026-12-19 2026-12-19 "그 문서로 엎어치면 이전 편집을 살릴 수 있으면 최대한 살리면 되는 것 아니냐" — 의견을 냈다(방향은 맞고 그것은 §2 라의 큰 주제다. Re-read는 줄이 그대로라 정확히 옮길 수 있고, 새 판 올리기는 실제 개정본 쌍 없이는 정확도를 못 본다. 어느 쪽이든 못 살린 것과 문서 지우기가 남아 값 남기기는 따로 필요하다).
- (정함 2026-12-19) 긴 Tree의 근본 고침(섬 + 빈 칸)은 v2.6.1로 했다. 남은 것은 :4444의 실제 긴 Bundle에서 느껴 보기.
