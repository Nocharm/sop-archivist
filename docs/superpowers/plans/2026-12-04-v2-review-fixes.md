# v2 수정안 — dev v2.0.9 검토 뒤 (2026-12-04)

> **받는 곳**: v2를 지은 오케스트레이션 세션. 이 문서만 읽고 일할 수 있게 썼다.
> **기준**: `dev` `1a25595f` (v2.0.9). 검토 범위는 `9b7d125f..1a25595f`와 실자료 점검(실제 As-is 34개 · To-be 41개 · 공식 템플릿 3개 · 참고 매핑표 4개).
> **그림 근거**: 사용자 회사 PC의 `v2-review-real.html` — 실제 원본 페이지 위에 단계별로 점선을 그린 검토 페이지다. 절 번호(0~9, 그림 0.1 · 4.1 · 5.1 · 7.1)를 아래에서 「검토 n절」로 가리킨다. 로컬 전용이다(이 맥에는 실자료가 없다 — "이 PC에서"는 사용자 회사 PC).
> 진단 세션이 쓴 문서다. 진행은 장부 `2026-12-03-v2-ledger.md` "후속 수정" 표.

---

## 0. 먼저

### 0.1 사용자 결정 (2026-12-04) — 다시 묻지 않는다

| # | 결정 | 이 문서 |
|---|---|---|
| U-a | ⚠(번호 차례 틈)는 **언어와 상관없이** 본다 — `find_order_breaks` 기본을 `by_lang=False`로 | C1 |
| U-b | "정답표"를 **"참고 매핑표"**(영어 *reference mapping sheet*)로 부른다 — 화면 · 설명서 · 문서. 코드 식별자는 그대로. 관리 탭 이름은 ko도 **"Seeds"** | C2 |
| U-h | 화면 언어와 상관없이 **영어가 자연스러운 말은 ko 화면에서도 영어로 둔다** — Template · Plant · Common · **Seed**("씨앗"이라는 말은 쓰지 않는다). 같은 기준에 드는 말은 더 바꿔도 된다(사용자 허락) | C2 |
| U-c | 참고 매핑표의 **세로 병합 칸은 이어받지 않는다** — 손으로 만든 엑셀은 내용 참고용이고, 한 곳뿐이라 사람이 우회한다 | C2 |
| U-d | **묶음 지우기**를 화면에 넣는다 — 휴지통 없이 바로 지운다(기존 API 그대로, 사용자 확인) | A1 |
| U-e | 아이콘 Dismiss를 되돌릴 수 있게 — **"뺀 것" 목록 + Restore**, 그리고 **템플릿을 올리면 뺀 것도 후보로 되살아난다**(둘 다) | A2 |
| U-f | Documents에서 문서를 누르면 **그 문서를 고른 Assign**으로 간다 | A3 |
| U-g | v1의 **원본 보기**(원본 DOCX를 종이 모양으로 그려 고른 줄을 칠하고 따라가기)를 **Assign에** 넣는다. Documents 행에도 같은 부품을 여는 단추를 둔다 | A4 |

### 0.2 일하는 법

- 루트 `CLAUDE.md` "일 크기에 맞는 절차"를 따른다. 브랜치 하나에는 한 문장으로 말할 수 있는 일 하나를 담는다. 검토는 브랜치 끝에 한 번 한다. 하위 에이전트에게는 서버와 브라우저를 띄우지 말라고 적고, model을 늘 적는다(소 `sonnet` · 중 `opus` · 대 `fable`, 장부와 같게).
- **버전**: 앱 동작이 바뀌는 dev 푸시마다 PATCH를 하나 올린다. 지금 2.0.9이고 v2는 아직 운영 전이다. `CHANGELOG.md`의 `Unreleased (dev)`에도 적는다.
- 화면 · 동작 · 라벨을 바꾸는 브랜치는 사용 설명서(`frontend/public/manual/user-manual.md`) 글도 같은 커밋에서 고친다.
- **실사례 파일을 시험에 넣을 때 주의**: 사용자 결정(12-04)으로 써도 된다. 다만 회사 PC의 원본은 DRM이 걸려 있어, Python은 바로 읽지만 git은 암호문을 본다. 그대로 커밋하면 암호문이 들어간다. 시험에는 같은 꼴을 합성으로 만들어 넣고(`scripts/synthetic_*.py`), 실파일 확인은 회사 PC에서 점검 스크립트로 한다.

### 0.3 한눈에

| id | 브랜치(제안) | 한 문장 | 크기 · model | 스키마 |
|---|---|---|---|---|
| B1 | `fix/tobe-half-language` | To-be 두 반쪽은 서로 다른 언어로 정한다 | 중 · opus | 없음 |
| B2 | `fix/seed-reimport-cleared` | 사람이 지운 Seed 답은 다시 가져와도 되살아나지 않는다 | 중 · opus | 있을 수 있음(더하기만) |
| B3 | `fix/asis-edit-base` | As-is 손질은 대기열에 설 때의 판으로 보내고, 409면 다시 보내지 않는다 | 중 · opus | 없음 |
| B4 | `fix/eval-priority` | 추천 점검 AI 작업을 사용자 작업 뒤로 미루고 요청을 하나로 묶는다 | 중 · opus | 없음 |
| B5 | `fix/wi-equipment-header` | WI의 `Manufacturer/ Model` 합친 칸에서도 기기를 읽는다 | 소 · sonnet | 없음 |
| B6 | `fix/app-logging` | 앱 로거의 INFO가 서버 로그에 찍히게 한다 | 소 · sonnet | 없음 |
| B7 | `fix/ai-rank-index` 외 | 검토 1 · 2차의 작은 것 | 소 · sonnet | 없음 |
| B8 | `fix/tobe-repeated-label-row` | To-be 단계 표에서 바로 다음 행에 같은 라벨이 다시 나오면 같은 마디의 이어짐으로 읽는다 | 소 · sonnet | 없음 |
| C1 | `feat/break-any-lang` | ⚠를 언어와 상관없이 본다 | 소 · sonnet | 없음 |
| C2 | `chore/ui-terms` | 화면 용어를 정리한다 — 참고 매핑표, ko에서도 영어로 두는 말, 병합 칸 우회 안내 | 소 · sonnet | 없음 |
| A1 | `feat/bundle-delete` | 묶음 고치기 창에서 묶음을 지운다 | 소 · sonnet | 없음 |
| A2 | `feat/icon-dismiss-restore` | 뺀 아이콘을 목록에서 되살리고, 템플릿 업로드도 되살린다 | 중 · opus | 없음 |
| A3 | `feat/documents-drill-in` | Documents 행에서 그 문서를 고른 Assign으로 간다 | 중 · opus | 없음 |
| A4 | `feat/assign-original-view` | Assign에서 원본 DOCX를 종이 모양으로 보고 고른 줄을 따라간다 | 대 · fable | 없음 |

차례: B4는 `AI_SECTION_RANK_ENABLED`를 켜기 **전에** 끝낸다. A4는 A3 뒤에 한다(A4가 Documents 행에 단추를 하나 더 단다). B1과 B8은 둘 다 `tobe_tree.py`를 고치니 하나씩 차례로 합친다. 나머지는 서로 기대지 않는다.

---

## 1. 고칠 것 — 검토에서 나온 버그

### B1. To-be 한/영 반쪽이 같은 언어로 읽힘 — `fix/tobe-half-language`

**현상.** To-be 문서는 같은 내용을 영문 반쪽(앞)과 국문 반쪽(뒤)에 한 번씩 쓴다. 앱은 반쪽(세트)마다 언어를 정하고, 같은 번호의 영 · 한 섹션을 한 섹션으로 합친다. 두 반쪽이 같은 언어로 정해지면 국문 섹션이 합쳐지지 못한다. 그러면 `1 #2` 같은 섹션이 한 번 더 생기고, 문서에 `Repeated section numbers` 경고가 붙는다. 검토 5절, 그림 5.1.

| 자료 | `#2`가 생기는 문서 | 그중 문서 전체가 한 언어 | 아래 방향으로 모의한 뒤 |
|---|---|---|---|
| 공식 SOP 템플릿 | 1 / 1 | 1 | 0 |
| 실제 To-be SOP | 4 / 4 | 4 | 0 |
| 실제 To-be WI | 21 / 37 | 10 | 5 |

모의한 뒤에도 남는 WI 5개는 원인이 다르다. 2개(WI-00515 · WI-00453)는 바로 다음 행에 같은 라벨을 다시 적은 꼴이라 B8이 고친다. 3개는 원문 오기라 경고가 맞다(B8 끝).

**개발 스택 실제 사례(2026-12-04).** SOP-00088 Gold Particle Tester를 올리면 Documents에 `Duplicate sections 36`이 뜨고, 경로는 `1#2 · 2#2 · 3#2 · 4#2 · 5#2 …`다. 같은 파일을 앱 코드로 읽어 원인을 확인했다. **세트 나누기는 된다**: `_ClauseReader`의 `_first_number`가 `"1"`이고 세트가 2개이며, 국문 `1 Purpose`가 세트 1을 연다. 문제는 두 세트의 언어가 `{0: en, 1: en}`이라는 점이다. 그래서 국문 섹션이 같은 언어의 같은 경로가 되어 `#2`가 붙는다(36곳). 보고에서 의심한 6.1.3 끝 `Note. If AGP-HA20M` 문단(직접 `numPr`)은 원인이 아니다. 국문 줄도 지금은 `en`으로 들어간다(예: '본 문서의 목적은 …'이 en).

**원인 둘.**
- **SOP**: 세트 언어를 본문 줄 다수결로 정한다(`backend/app/sop/tobe_tree.py:952-957`, `_pick_majority`). 그런데 국문 반쪽 안의 적용 범위 표(Site · Building · Functional Unit · Product)와 공장 이름들이 영어다. 예: SOP-00088은 영문 반쪽이 영 80 : 한 0, 국문 반쪽이 한 38 : 영 44라 두 반쪽 모두 `en`이 된다.
- **WI**: Chapter 표마다 세트 언어를 단계 칸 스타일 꼬리(`[Kor]` · `[Eng]`)부터 믿는다(`tobe_tree.py:792-802`). 그런데 영어 반쪽의 단계 칸에도 `[Kor]` 스타일이 붙어 있다(국문 표를 복사해 만든 것으로 보인다). 예: WI-00439의 영어 255줄이 `ko`가 된다.

**방향.**
1. 두 반쪽은 서로 다른 언어다. 두 반쪽이 같은 언어로 나오면 **한국어 줄 비율이 더 큰 반쪽**을 `ko`, 다른 반쪽을 `en`으로 한다. 예: SOP-00088은 국문 반쪽 46%, 영문 반쪽 0%다.
2. WI는 글 스타일보다 먼저 본다. 스타일은 글로 정해지지 않을 때만 쓴다.
3. 판정은 `tobe_tree.py` 한 곳에만 둔다(G15). 화면에 사본을 두지 않는다.

**수용.** 합성 시험으로 두 꼴을 재현한다. (가) 국문 반쪽에 영어 표 · 제목이 많은 SOP, (나) 영어 반쪽 단계 칸에 `[Kor]` 스타일이 붙은 WI. 두 꼴 모두 섹션이 한 번씩만 나오고 경고가 없어야 한다. 회사 PC에서는 실제 To-be 41개로 표의 오른쪽 칸(0 · 0 · 5)이 나오는지 본다. SOP-00088은 `#2`가 없고, 국문 제목과 줄이 ko 칸에 들어가야 한다. **To-be 나눔은 업로드 때 한 번 만들어진다.** 그래서 개발 스택에서는 고친 뒤 그 문서를 지우고 다시 올려야 반영된다(그 문서의 매핑도 함께 지워진다). 화면에서는 한 언어 Excel의 To-be 글, Same text, 추천의 같은 글 견주기가 이 문서들에서 바르게 나오는지 본다.

### B2. 다시 가져오기가 사람이 지운 답을 되살림 — `fix/seed-reimport-cleared`

**현상.** Seed 가져오기는 사람 행(origin ≠ seed)이 있는 대상을 건너뛴다(`backend/app/sop/seeds.py:666-681`, `_load_seed_state`). 그런데 사람이 틀린 Seed 답을 배정 화면에서 **지우기(clear)**로 고치면 매핑 행이 사라져 사람 행이 남지 않는다. 그래서 다음 가져오기에 그 Seed 답이 그대로 돌아온다. `docs/deploy/v2-seed.md:24`의 약속("다시 가져와도 사람이 고친 행은 그대로다")과 어긋난다. 검토 7절.

**방향.** 사람이 지운 대상도 "사람이 고침"으로 남긴다. 어떻게 남길지는 구현이 정한다. 예: 묶음 이벤트(`BundleEvent`)나 되돌리기 기록에서 사람의 clear를 찾는다, 아니면 작은 표 · 칸을 더한다. 스키마를 바꾸면 Alembic 다음 번호로 하고 더하기만 한다.

**수용.** Seed 가져오기 → 사람이 한 대상을 지우기 → 다시 가져오기 → 그 대상이 빈 채로 남는다. 시험은 먼저 실패하는 것부터 쓴다.

### B3. As-is 손질 — 판이 어긋난 뒤 다시 보내기 — `fix/asis-edit-base`

**현상.** 둘이 같은 묶음의 As-is를 동시에 손질할 때만 생긴다. 검토 6절.
1. A가 줄 묶기를 누르면 요청이 대기열에 선다. 이때 A가 본 문서 판은 7이다.
2. B가 먼저 손질을 저장해 문서 판이 8이 된다.
3. A의 요청이 판이 어긋났다(409)는 답을 받는다. 대기열(`frontend/src/lib/use-assign-queue.ts:80-91`)은 새로 읽은 판 8을 붙여 다시 보내고, 요청이 통과한다. 결국 A가 보지 못한 B의 결과 위에 A의 손질이 적용된다.
4. A가 Ctrl+Z를 누르면 서버는 **문서의 마지막 손질**을 되돌린다. 그래서 B의 손질이 사라질 수 있다.

**방향.** 대기열에 설 때 본 판(`base_edit_id`)을 그대로 보낸다. 409가 오면 다시 보내지 말고, 새로 읽어 사람에게 보여 준다(토스트 한 줄). Ctrl+Z는 내 손질만 되돌린다. 마지막 손질이 남의 것이면 거절하고 그 사유를 문구로 보인다. 새 거절 코드를 쓰면 `rule.<code>` 문구 en · ko를 함께 넣는다.

**수용.** 두 사용자 시험: 409 뒤에 다시 보내지 않는지, 남의 손질 뒤에 Ctrl+Z가 거절되는지 본다.

### B4. 추천 점검 AI 작업의 우선순위 — `fix/eval-priority`

AI를 켰을 때만 생긴다. **`AI_SECTION_RANK_ENABLED`를 켜기 전에** 고친다. 검토 7절.
- `backend/app/sop/eval_runs.py:174`: 점검 작업을 사용자 작업과 같은 우선순위로 줄 세운다. 그래서 50묶음 점검(약 1,000작업)이 뒤에 온 사용자 작업보다 먼저 돈다.
- `backend/app/sop/ai/jobs.py:146` 부근: 점검이 묶음마다 요청을 하나씩 만든다. 그래서 기다리던 사용자 요청이 상단 AI 목록(요청 50 · 작업 500) 밖으로 밀린다.

**방향.** 점검 전용으로 낮은 우선순위를 둔다. 점검 한 번에는 요청 하나만 만든다.

**수용.** 점검을 건 뒤 사용자 작업을 넣어도 사용자 작업이 먼저 돈다. 점검 한 번이 상단 목록에서 한 줄로 보인다.

### B5. WI 표에서 기기를 못 읽음 — `fix/wi-equipment-header`

**현상.** `backend/app/sop/axis.py:98-111`은 `Manufacturer` 칸과 `Model Name` 칸이 따로 있는 머리 행만 찾는다. 그런데 실제 WI 37개는 머리가 `Manufacturer/ Model` 한 칸이다(12번 나온다). 그래서 표에서 읽은 기기가 0/37이고, 기기는 제목에서만 나온다. 공장(Building)은 WI 27/37, SOP 3/4에서 읽히니 그대로 둔다. 검토 8절.

**방향.** `Manufacturer/ Model` 합친 머리 칸도 머리로 본다. 값 칸에서 제조사와 모델을 어떻게 나눌지는 실제 값 모양(줄바꿈 · `/` · 공백)을 회사 PC에서 먼저 보고 정한다. 판정은 `axis.py` 한 곳에 둔다.

**수용.** 합성 WI(합친 머리 칸) 시험이 통과하고, 회사 PC의 실제 WI에서 기기가 0보다 많이 나온다.

### B6. 앱 로거의 INFO가 찍히지 않음 — `fix/app-logging`

**현상.** 개발 스택 backend 로그에 `template upload: … icon_candidates=N`(`backend/app/sop/templates.py:142`)이 안 찍혔다. **원인을 확인했다.** `backend/app/timing_log.py`만 `app.timing` 로거에 INFO 수준과 핸들러를 단다. 다른 `app.*` 로거에는 수준도 핸들러도 없어 루트(WARNING)로 떨어진다. uvicorn은 자기 로거만 설정한다. `logger.info`를 쓰는 파일 7개가 모두 이렇다.

**방향.** 기동 때 `app` 로거에 INFO 수준과 StreamHandler를 한 번 단다. `configure_timing_log`처럼 여러 번 불러도 핸들러가 하나만 붙게 한다. `app.timing`은 지금 꼴(JSON) 그대로 두고, `app` 핸들러로 두 번 찍히지 않게 `propagate`를 본다. 켜기 전에 `logger.info` 7곳이 대외비 글(참고 매핑표 글 · SOP 원문)을 싣지 않는지 확인한다(기존 규칙: 정답표 글은 로그에 남기지 않는다).

**수용.** 시험으로 `app.sop.templates`의 INFO가 핸들러에 닿는지 본다. 배포 뒤 개발 스택에서 템플릿을 올려 로그 한 줄을 본다.

### B7. 작은 것

- 검토 1차: (1) 더 새 판을 받아 쓰면서 화면은 다시 읽지 않는다(`frontend/src/lib/use-assign-data.ts:119`). (2) 예시 색인 발행 경합(`backend/app/sop/examples.py:380`). (3) 남은 색인 해시를 'AI 기다림'으로 본다(`recommend.py:493`). (4) `_schedule_ai` 경합(`recommend.py:451`). (5) 바뀐 것 없는 저장도 판을 올린다(`bundles.py:186`). (6) 빈 줄 하나(`side_question.py:26`).
- 검토 2차: (1) 구성원에게도 관리자의 '추천 점검' 요청이 보이고, 누르면 없는 탭으로 간다. (2) Seed 목록 링크가 다른 관리자에게 404다(구성원이 아니라서). (3) 가져오기가 xlsx를 읽는 동안 DB 연결을 잡고 있다. (4) 기본 근거를 1,000자로 잘라, 긴 근거가 행마다 또 복사된다. (5) 가져오기 창의 '칸 없음' 경고가 칸을 골라도 그대로 남는다. (6) 가져오기 직전에 판을 다시 읽어, 동시 가져오기 덮어쓰기를 못 막는다. (7) AI를 끈 뒤 남은 점검 작업이 계속 'Running'이다. (8) 동사로 시작하지 않는 함수 이름 셋과 단위 주석 없는 상수 하나.
- 낮춘 것: 단계만 적힌 행을 건너뛰는 것(`seed_sheet.py:219`)은 코드로는 맞지만, 실제 참고 매핑표 넷에 해당 행이 0개다.

브랜치는 성격대로 둘셋으로 나눈다. 예: `fix/ai-rank-index`(AI 색인 · 예약 경합), `fix/bundle-noop-update`, `fix/seed-small`.

### B8. 바로 다음 행에 같은 라벨이 다시 나오면 새 마디가 열림 — `fix/tobe-repeated-label-row`

**현상(개발 스택 실제 사례, 2026-12-04).** WI-00515 Manual Gold Particle Test의 Documents에 `Duplicate sections 4`가 뜬다(`ch1/1.2/A#2` · `A#3`, 두 세트에 하나씩). B1과는 원인이 다르다. 언어를 고치는 모의를 해도 4 그대로다. 원문 1.2 단계 표(국문 · 영문 같은 꼴)는 이렇다.

| 행 | 라벨 칸 | 내용 |
|---|---|---|
| r7 | A | 작은 아이템들과 Planova filter를 아래 그림을 참고하여 연결한다 … |
| r8 | A (세로 병합 시작) | 그림 2장 + 설명 "수동 Gold Particle 테스트 구성(P1, …)" |
| r9 | (병합 이어짐) | 그림 2장 + "… (P3, …)" |
| r10 | A | 그림 2장 + "… (압력센서 …)" |
| r11~r15 | A-1 ~ A-5 | 하위 단계 |

작성자가 단계 A의 그림 행에도 라벨 A를 다시 적었다. `_WiReader._open_line`(`backend/app/sop/tobe_tree.py:767-783`)은 라벨 행마다 새 마디를 연다. 경로를 지을 때(`tobe_tree.py:1019-1022`)는 같은 언어 같은 경로에 `#n`을 붙이고 `duplicate_path` 경고를 낸다. 그림만 든 `A#2` · `A#3`에는 글 줄이 없다.

같은 꼴이 하나 더 있다: WI-00453 Media Preparation and Transfer (sP1) 1.3의 `A-3`(r14 → r15, 두 세트라 2).

**방향(범용 규칙, U19).** 같은 단계 안에서 **바로 앞 라벨 행과 같은 라벨**이 다음 라벨 행에 다시 나오면, 새 마디를 열지 않고 그 마디의 이어짐으로 읽는다. 그 행의 칸은 앞 마디의 줄 · 그림이 된다. 사이에 다른 라벨이 끼면 지금처럼 새 마디를 열고 경고를 낸다. 특정 문서나 그림 행만 겨냥하는 규칙은 두지 않는다.

**경고가 맞는 것(그대로 둔다).** B1과 B8을 고친 뒤에도 남는 WI 3개는 원문 오기다. 원문 표를 직접 보고 확인했다.
- WI-00454: 빈 Chapter 3이 두 번 있다.
- WI-00457: 국문 세트에서 K-1 다음 행이 다시 K다. 영문 세트의 같은 자리는 K가 아니다.
- WI-00340: 영문 세트 2.1에서 L 다음 행이 N이고, 뒤에 N이 또 나온다. 국문 세트의 같은 자리는 N이 아니다.

결과적으로 실제 To-be WI의 `Duplicate sections`는 21 → (B1) 5 → (B8) 3이 된다.

**수용.** 합성 WI로 시험한다: 단계 A 행 다음에 라벨 A 그림 행 둘(하나는 세로 병합)이 오면 마디 하나에 경고가 없다. 사이에 B가 끼면 지금처럼 `#2`와 경고가 나온다. 회사 PC에서는 WI-00515 · WI-00453의 경고가 0이 되고, 위 3개는 그대로인지 본다. 개발 스택에서는 그 문서를 지우고 다시 올려야 반영된다(B1과 같다).

---

## 2. 정한 대로 바꿀 것

### C1. ⚠를 언어와 상관없이 — `feat/break-any-lang` (U-a)

**근거.** 커밋 `9f831c45`의 점검 도구가 두 규칙의 ⚠ 수를 함께 센다(`breaks` · `breaks_any_lang`). 실제 As-is 34개(네 세트)에 돌린 결과는 검토 4절, 그림 4.1 · 4.2에 있다.

| 세트 | 지금 규칙 | 언어 상관없이 | 둘이 다른 문서 |
|---|---|---|---|
| 간단 DS | 0 | 0 | — |
| 복잡 DS | 0 | 5 | doc07 · 11 · 12 · 13 · 14 — 모두 `0.2 µm` 값 칸 |
| EPCV | 1 | 1 | — |
| QC | 7 | 10 | doc04 · 12 · 16 — 영어 표지 판 번호 `3.0 · 3.0 · 2.0` |

- **새로 잡는 곳 8곳.** 지금은 ⚠ 없이 465줄이 잘못 묶인다(`0.2 µm` 다섯 곳 128줄, 표지 판 번호 세 곳 337줄).
- **잃는 곳 0.** 지금 규칙의 ⚠ 8곳은 새 규칙에서도 같은 줄에 뜬다.
- **헛잡음 0.** 국문을 다 쓰고 영문을 다 쓰는 문서도, 번갈아 쓴 문서도 새 ⚠가 없다. 둘째 반쪽의 번호는 이미 나온 번호라 잡지 않는다.

**할 일.**
- `backend/app/sop/asis_groups.py:127` `find_order_breaks(…, by_lang=True)`의 기본을 `False`로 바꾼다. 부르는 곳은 `asis.py:235`(배정 화면 ⚠)와 `export.py:102`(남은 일)이고, 둘 다 기본값을 쓴다.
- 점검 도구(`scripts/check_group_keys.py`)는 비교가 끝났으니 `breaks` 하나로 합쳐도 된다. 구현이 판단한다.
- 시험 기대값을 고친다: `test_asis_order_breaks.py`, 화면 ⚠ 시험, 스모크. 기대값을 바꾸는 것은 사용자 승인을 받은 변경이므로, 커밋 메시지에 "사용자 결정 2026-12-04, ⚠ 언어 상관없이"라고 적는다.
- 설명서의 ⚠ 설명에 "언어와 상관없이 바로 앞에 열린 번호와 견준다"를 적는다. `docs/architecture/backend.md:115`의 `find_order_breaks` 설명("같은 언어의 숫자 열쇠")도 같은 커밋에서 고친다.

### C2. 화면 용어 정리 — `chore/ui-terms` (U-b · U-h · U-c)

세 가지를 한 브랜치에서 한다. 모두 화면 글과 설명서 글만 바꾸고 동작은 그대로다. 그래도 화면이 바뀌므로 PATCH를 하나 올린다.

#### (1) "정답표" → "참고 매핑표" (U-b)

**바꿀 말.** 한국어 `정답표` → `참고 매핑표`, 영어 `answer sheet` → `reference mapping sheet`.
- **화면**: `frontend/src/lib/i18n-messages.ts`의 ko 10여 곳과 en 9곳(`admin.seeds.*`, `admin.eval.emptyBody`, `rule.seed_sheet_unreadable` · `rule.seed_layout_invalid` 문구). 탭 `admin.tab.seeds`의 ko "정답표 씨앗"은 영어와 같은 **"Seeds"**로 한다("씨앗"이라는 말은 쓰지 않는다 — 아래 (2)).
- **설명서**: `user-manual.md`의 8곳.
- **문서**: 명세 `2026-12-03-sop-mapping-v2-design.md`(14곳, 파일 이름과 § 번호는 그대로), `docs/deploy/v2-seed.md`, `backend/CLAUDE.md`, `docs/architecture/backend.md`, 장부와 v2-todo.
- **그대로 둘 것**: 코드 식별자(`seed_sheet.py`, `read_answer_rows`, `AnswerRow`, 거절 코드 `seed_sheet_unreadable` 등), DB, API 경로, 코드 주석. 대신 `backend/CLAUDE.md` N13 줄에 용어 대응 한 줄을 둔다(코드의 answer sheet = 화면의 참고 매핑표).

#### (2) ko 화면에서도 영어로 두는 말 (U-h)

**기준.** 화면 언어와 상관없이 영어로 쓰는 게 자연스러운 말은 ko 화면에서도 영어 낱말 그대로 둔다. 예: 문서 · 템플릿 · Excel에 영어로 적히는 이름, 현장에서 영어로 부르는 이름. 이미 영어로 둔 As-is · To-be · SOP · WI · Excel · Chapter · Key Symbol · Deleted · Justification · Change summary와 같은 줄이다. en 화면은 바꾸지 않는다.

| ko 지금 | ko 바꿀 말 | 쓰는 곳(`frontend/src/lib/i18n-messages.ts` ko 키) |
|---|---|---|
| 템플릿 | **Template** (관리 탭은 en과 같게 `Templates`) | `admin.tab.templates`, `admin.templates.*`, `documents.template.*`, `documents.sideQuestion.body`, `assign.newView.template`, `admin.icons.origin.template`, `admin.icons.hint` · `admin.icons.emptyBody`, `documents.axis.source.template`, `rule.template_*`, `permission.reference.manage.hint` — 약 20곳 |
| 공장 | **Plant** | `documents.col.axis`, `documents.axis.*`, `assign.axisUndecided`, `assign.axisUndecidedOpen`, `export.unresolved.undecidedPlants`, `admin.tab.axis`, `admin.axis.*`, `permission.reference.manage.hint` — 약 11곳 |
| 공통 | **Common** | `documents.axis.common.plant` · `documents.axis.common.instrument` · `documents.axis.commonItem` — 3곳 |
| 기기 | **Instrument** (권함 — Plant와 짝이고, en은 이미 `Plant · Instrument`) | 위 axis 키들 — 약 10곳 |
| 씨앗 | **Seed** (탭은 `Seeds`, "씨앗 묶음" → "Seed 묶음") — 사용자 결정, "씨앗"이라는 말은 쓰지 않는다 | `admin.tab.seeds`, `admin.seeds.*`, `permission.reference.manage.hint` 등 — 약 16곳 |

- 예: `documents.col.axis`는 "공장 · 기기" → "Plant · Instrument", `documents.axis.commonItem`은 "공통 (거르지 않음)" → "Common (거르지 않음)", "공식 템플릿" → "공식 Template". 관리 탭 `admin.tab.axis`도 "Plant · Instrument"로 한다.
- 조사는 영어 낱말의 한국어 발음에 맞춘다: Template**을** · Plant**를** · Instrument**를** · Common**은** · Seed**를**.
- 설명서(`user-manual.md`)의 한국어 글도 같은 낱말로 바꾼다. 템플릿 · 공장 · 공통 · 기기가 21곳에 나오고, 씨앗도 함께 바꾼다. 그림은 정식 업데이트 때 바꾼다. Seed는 문서(명세 · `docs/deploy/v2-seed.md` · 장부 · `backend/CLAUDE.md` N13 줄)의 한국어 글에서도 "씨앗" 대신 쓴다. 코드 식별자는 이미 `seed`다.
- **더 바꿔도 되는 것**: 같은 기준에 드는 말을 더 찾으면 바꿔도 된다(사용자 허락). 바꾼 낱말은 아래 검사 목록에 함께 넣는다. **바꾸지 않을 것**: 앱 자체의 개념으로 한국어 문장 속에서 쓰는 말 — 묶음 · 매핑 · 섹션 · 사유 · 아이콘 · 추천 · 점검 · 참고 매핑표.
- **검사로 굳힌다**(루트 `CLAUDE.md` "고정은 검사로"): `i18n-messages.test.ts`에 시험 하나를 더해, ko 메시지에 `템플릿` · `공장` · `기기` · `공통` · `씨앗`이 없는지 본다. 실패 문구에는 바꿀 말을 적는다. 예: "ko 문구에 '공장' — 'Plant'로 쓴다(사용자 결정 2026-12-04)". **주의**: `옮기기`(`documents.sideQuestion.move` · `assign.edit.moveToGroup` 등)에 `기기`가 들어 있다. 그래서 낱말 앞에 한글이 붙지 않은 경우만 잡는다(예: `/(?<![가-힣])기기/`). `frontend/CLAUDE.md`의 "프런트 텍스트" 줄에도 이 규칙을 한 줄로 적는다.

#### (3) 병합 칸 우회 안내 (U-c) — 코드는 고치지 않는다

**병합 칸.** 참고 매핑표 넷 가운데 세로 병합은 한 곳(5행)뿐이다. 복잡 DS `Attachment 1. Line by line assessment of Media Preparation and Hold.xlsx`의 F · G · H 6178:6182 (SOP-MFE-00706 7.3.3.2.2~7.3.3.2.6 → WI-00460 7.2.B, Phrase trim)이다. openpyxl은 첫 행에만 값을 주고, 빈 칸은 `N/A`로 읽히므로(`seed_sheet.py:247` `NA_WORDS`) 4행이 N/A로 들어간다. 검토 그림 7.1.
- 설명서의 Seeds 절에 한 줄을 적는다: "세로로 병합한 칸은 첫 행만 읽고, 나머지 행은 N/A로 들어갑니다. 올리기 전에 엑셀에서 병합을 풀고 값을 채우거나, 가져온 뒤 그 묶음의 배정 화면에서 고치세요."
- 가져온 뒤 고칠 때는 **색선을 골라** 고친다(지우기가 아니다). 그러면 사람 행이 남아 다시 가져와도 그대로다. 지우기로 고친 경우는 B2가 고친다.

---

## 3. 더할 기능

### A1. 묶음 지우기 — `feat/bundle-delete` (U-d)

**지금.** backend `DELETE /bundles/{id}?revision=N`이 있다(owner · `bundle.admin`, `backend/app/routers/bundles.py:118-129`). 묶음 아래 표는 DB의 ON DELETE CASCADE로 함께 지워진다. API 계약 `docs/architecture/api-contract.md:26`에도 있고, frontend `deleteBundle`(`frontend/src/lib/api-bundles.ts:81`)도 있다. 하지만 **이것을 쓰는 화면이 없다.** Seed 묶음은 관리 › Seeds에 지우기가 따로 있다.

**할 일.**
- 묶음 고치기 창(`frontend/src/components/bundles/bundle-edit-modal.tsx`) 아래에 "묶음 지우기" 위험 영역을 둔다. owner와 `bundle.admin`에게만 보인다.
- 확인 창: 지워지는 것(문서 n개 · 매핑 n개)을 알리고, "먼저 Excel을 받아 두세요"와 내보내기 화면 링크를 둔다. 묶음 이름을 그대로 쳐야 지우기 단추가 켜진다.
- 지운 뒤에는 묶음 목록으로 가고 `bundle-store`에서 뺀다. 409(판 어긋남)면 새로 읽는다.
- **사용자 확인(12-04)**: 휴지통 없이 바로 지운다(기존 API 그대로).

**확인할 것.** 묶음을 가리키는 표가 모두 CASCADE인지 본다(`ai_jobs` · `ai_suggestions` · `mapping_examples` · `seed_imports` · `eval_runs` · `bundle_events` …). 실행 중이거나 대기 중인 AI 작업이 있는 묶음을 지워도 작업 실행기가 죽지 않는지, 지운 묶음의 예시가 AI 예시 색인에서 빠지는지(색인 해시)도 본다.

**수용.** backend 시험: AI 작업 · 예시 · Seed 가져오기 기록이 있는 묶음을 지운다. 스모크 `bundles:`에 지우기 단계를 하나 더한다. 설명서의 묶음 절도 고친다.

### A2. 아이콘 Dismiss 되돌리기 — `feat/icon-dismiss-restore` (U-e)

**현상(개발 스택 실제 사례, 2026-12-04).** 묶음 후보를 관리 › Icons에서 Dismiss하면 `icon_kinds`에 `status=dismissed`, `origin=admin` 행이 남는다(`backend/app/sop/icons.py:412-424`, `dismiss_icon_candidate`). 이 행에는 `content_type=""`이고 sample이 없다. 그 뒤 같은 그림이 든 공식 템플릿을 올려도 `seed_template_icons`(`backend/app/sop/icon_dictionary.py:99-118`)가 이미 있는 행은 건너뛴다(후보이면서 이름이 빈 경우에만 이름을 채운다). 그래서 Key Symbol 그림이 후보로 돌아오지 않는다. 관리 화면에는 뺀 목록도 되살리기도 없어 DB를 손으로 지워야 했다.

**할 일(둘 다).**
1. **"뺀 것" 목록 + Restore**: 관리 › Icons에 뺀 종류 목록을 두고, 그림 · 뺀 사람 · 날짜를 보인다. `POST /admin/icons/{md5}/restore`(`reference.manage`, dismiss와 같은 권한)는 dismissed를 candidate로 바꾼다. 그림은 `load_admin_icon_image`의 길 그대로 쓴다(행에 sample이 없으면 그 이름을 붙인 묶음 문서에서 읽는다). 목록 응답(`GET /admin/icons`)에 뺀 것을 싣거나 따로 둔다. API 계약에 절을 더한다.
2. **템플릿 업로드가 되살림**: `seed_template_icons`에서 이미 있는 행이 dismissed이면 candidate로 되살리고, `name_en` · `sample` · `content_type`이 비었으면 채운다. 관리자가 명시적으로 올린 템플릿이라서다. 사전에 이미 있는(active) 행은 지금처럼 그대로 둔다.
- 상태가 바뀌는 판정은 `icons.py` · `icon_dictionary.py` 안의 함수 하나에 둔다.

**수용.** 시험 둘을 먼저 실패하는 것부터 쓴다. (1) Dismiss → Restore → 후보로 돌아온다. (2) Dismiss → 같은 그림이 든 템플릿 업로드 → 후보로 돌아온다. i18n en · ko와 설명서 `#admin-icons` 문구, 스모크 `icons:`(`frontend/scripts/smoke/icons.mjs`) 단계도 고친다.

### A3. Documents → 그 문서를 고른 Assign — `feat/documents-drill-in` (U-f)

**지금.** Documents 행(`frontend/src/components/documents/document-row.tsx`)의 번호 · 판 · 종류 · 제목은 모두 그 자리에서 고치는 칸이다. 단추는 문단 Excel과 지우기뿐이다. 그래서 행을 눌러 문서로 들어갈 길이 없다. Assign 주소는 `?group=<id>`만 읽는다(`frontend/src/app/bundles/[id]/assign/page.tsx`, 내보내기 화면은 남은 일의 Go가 쓴다).

**할 일.**
- 행에 "Assign에서 열기" 단추(`MorphButton`)를 단다. 고치지 않는 칸인 파일 이름도 같은 곳으로 가는 링크로 만든다.
- Assign 주소에 `?doc=<id>`를 더한다.
  - **As-is 문서**: 그 문서의 첫 번호 묶음을 고르고, 왼쪽 트리를 그 문서로 굴린다.
  - **To-be 문서**: 오른쪽 To-be 트리에서 그 문서를 펼쳐 굴린다. 고른 묶음은 그대로 둔다.
  - 시작 고름 계산은 순수 함수로 두고 시험한다(`?group=`과 함께 오면 `?group=`이 먼저).
  - 문서가 아직 Ready가 아니면(추출 중 · 실패) 단추를 끈다.

**수용.** 모델 시험과 스모크 `documents:`에 단계 하나(행 단추 → Assign에서 그 문서가 골라짐), 설명서의 Documents 절.

### A4. Assign 원본 보기 — `feat/assign-original-view` (U-g)

**결정.** v1의 원본 보기를 Assign에 넣는다. 원본 DOCX를 회색 책상 위 종이(인쇄 미리보기)처럼 그리고, 고른 줄의 문단(표 칸)을 칠해 따라간다. 읽기만 한다. 인계 때는 N9-R14로 선택 사항이었고, 장부에 "R14 원본 보기는 안 함([B])"으로 남아 있다. 이번에 하기로 정했다.

**v1에서 가져올 것**(`git show v1-final:<경로>`)
- `frontend/src/components/assign/original-view.tsx`, `original-render.ts`(+ `.test.ts`)
- `frontend/src/lib/use-original-render.ts`(+ test), `use-original-follow.ts`, `original-page-model.ts`, `original-place-model.ts`, `original-numbering-model.ts`
- 설계: v1 `docs/architecture/decisions.md`의 2026-11-27-original-view §5.2~5.5(D7~D10), v1 `frontend/CLAUDE.md`의 "원본 보기" 줄
- 의존성 `docx-preview` 0.4.1 · `emf-converter` 4.28.1 · `jszip` 3.10.2는 **v2 `frontend/package.json`에 이미 있다**(지금은 쓰지 않는다).

**v2에 이미 있는 것.**
- As-is 줄 응답에 `block_seq` · `xml_path`가 실린다(`backend/app/sop/asis.py:57-58, 276-277`).
- 번호 묶음에는 첫 블록 자리가 있다(`models.py:351-352`, 주석에 "원본 보기(N9-R14)가 그 문단으로 간다").
- To-be 블록에도 `xml_path`가 있다.
- 원본 파일은 `document_files`에 저장돼 있다.

**없는 것.** 원본 파일을 내려 주는 길이다. `GET /documents/{id}/file`을 더한다. 묶음 구성원만 쓸 수 있고, 아니면 묶음 경로와 같은 404다. `Cache-Control: no-store`. v1의 자리 조회(`fetchOriginalPlaces`)는 v2 줄 응답의 `xml_path`로 대신한다.

**화면.**
- 고르기 판에 **Original** 단추를 두고, 옆 칸이나 시트로 연다. 고른 As-is 번호 묶음(또는 줄)의 문단을 칠하고 그 자리로 굴린다. To-be 섹션을 골랐을 때 To-be 원본으로 가는 것은 구현이 범위를 정한다. 처음에는 As-is만이어도 된다.
- Documents 행에는 "원본" 단추를 단다. 같은 부품을 따라가기 없이 창으로 연다.

**v1에서 지키던 것 — 그대로.**
- 그림은 **그림자 뿌리** 안에 그린다. 그리개는 **`import()`로만** 불러, 첫 화면 번들에 넣지 않는다.
- 그리개의 CSS와 링크는 믿지 않는다. 거르기는 `scopeRenderedStyles` · `stripUnsafeLinks` 한 곳에서 한다.
- EMF · WMF 그림은 `emf-converter/lite`로, 메타파일이 있을 때만 불러 그린다. 그림 하나가 5초를 넘으면 빈 상자로 바꾼다.
- 목록 번호에 그리개의 카운터를 쓰지 않는다. v1은 서버 값(`units[].number.value`)을 걸었다. v2에서 무엇을 걸지(번호 묶음 열쇠 등)는 구현이 정하되, 판정을 화면에 새로 두지 않는다(G15).
- 서버가 평문 HTTP라 `crypto.*`를 쓰지 않는다.

**성능 · 수용.**
- 극단 자료(`--worst` 시드)와 회사 PC의 복잡 DS 큰 문서(6,690줄)에서 첫 그림 시간을 잰다.
- 숨긴 칸에서는 쪽 나누기가 잴 것이 없으므로, 처음 보일 때 붙이고 `<Activity>`로 숨긴다(v1과 같다).
- 시험: v1 시험을 옮기고, 파일 길에 권한 404 시험을 더한다. 스모크 `assign:`에 Original 단계를 더한다. 설명서 Assign 절의 글을 고친다(그림은 정식 업데이트 때 고친다).

---

## 4. 기록만 — 문서

- **v2-todo 2절**: ⚠ 규칙 → "정함(12-04): 언어 상관없이 — C1", 병합 칸 → "고치지 않음(12-04) — 설명서 우회 안내, C2". 남은 둘(아래 5절)은 그대로 둔다.
- **v2-todo 4절** 결과(실자료가 있는 PC에서 돌린 것, 검토 2 · 3 · 8절):
  - **번호 묶음 일치율**: 간단 DS 91.2%(229/251, 기준 91.2), 복잡 DS 94.9%(2,302/2,425, 기준 94.7 — As-is 파일이 없는 4,088행은 뺌), EPCV 99.3%(148/149, 기준은 125줄의 100%), QC 90.4%(226/250, 기준 79.0 — 목록 번호 `1)` 정답은 세지 않음). 머리 줄 자동 찾기는 넷 다 맞았다.
  - **⚠ 실제 사례**: As-is 34개 중 5문서 8곳이다. 모양은 셋(표지 표의 판 번호, 사양표 값, 부록에서 다시 매긴 번호)이고, 모두 ⚠ 창의 "묶음 시작 아님(표 전체)"으로 풀린다. 앱 함수로 모의했고 화면에서 누르지는 않았다. SOP-QC-00016(⚠ 3곳)은 부록 범위를 사람이 골라야 한다.
  - **`breaks` vs `breaks_any_lang`**: 위 C1 표.
  - **템플릿**: `Appendix n.`은 Word 자동 번호다(`Appendix %1.` 83번, `부록 %1.` 6번). `Chapter n.`은 직접 입력한 글이다. 앱은 둘 다 읽고, WI 37개 모두에서 Chapter를 찾았다.
  - **To-be 표 칸 이름** `Building`은 정확하다(45칸).
- **장부 "사용자 답"**: 0.1의 U-a~U-h.
- **하지 않음**: 검토 9절에 있던 "`test_sop_filename.py`의 실제 문서 번호를 합성으로"는 12-04 결정(실사례 자료는 어디든 쓴다)으로 필요 없어졌다.

## 5. 아직 열린 것 — 이 문서가 정하지 않음

- 참고 매핑표에 없는 묶음 안 줄도 그 묶음의 답을 물려받게 둘지(Seed 가져오기). v2-todo 2절, 아침 확인판 2-2.
- 추천 점검을 Seed + 내가 열 수 있는 묶음으로 좁힌 것을 둘지. 같은 곳.
- 개발 스택(:4444) 화면 확인(v2-todo 3절)은 사용자가 배포 뒤에 한다. 위 브랜치들의 화면 확인도 그때 함께 본다.
