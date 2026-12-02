# v1.6.50 피드백 — 장부

지휘 세션이 브랜치를 시작 · 끝낼 때마다 고친다(`merge.py`의 `ledger_path`가 이 파일). 압축되거나 새 세션이면 이 파일 → `git log --oneline origin/dev` → 계획 [`2026-12-01-v1650-feedback.md`](2026-12-01-v1650-feedback.md) → 설계 [`../specs/2026-12-01-v1650-feedback-design.md`](../specs/2026-12-01-v1650-feedback-design.md) 차례로 읽는다.

상태: 대기 · 진행 · 합침 · 세움(사람을 기다림) · 건너뜀

| # | 브랜치 | 상태 | 버전 · 커밋 | 게이트(pytest · vitest · build · 스모크) | 남은 것 · 물음 |
|---|---|---|---|---|---|
| 1-A | `fix/assign-jk-tall-box` | 합침 | v1.7.2 · `ef275472` | vitest 2941 · lint · tsc · build OK · assign: 전체 1551/1553(흔들림 1단계, 단독 76 통과) · J/K 단계 186 | 검토 고침 권함 1(양 단 New) 고침 · 큰 표 위끝은 화면으로 G1에서 |
| 1-B | `fix/unpair-tone` | 합침 | v1.7.1 · `d7321dc4` | vitest 2935 · lint · tsc · build OK · 짝 스모크 282 · 괄호선 단계 14×2 | 검토 막음 1(꺼진 메뉴 항목 주황) 고침 · 대비 감사는 G1 |
| 1-C | `fix/assign-tool-labels` | 합침 | v1.7.0 · `20ff15cb` | vitest 2940 · lint · tsc · build OK · 스모크 37 | 검토 막음 0 |
| 1-D | `feat/upload-type-guess` | 합침 | v1.7.3 · `4b8da26a` | vitest 2947 · lint · tsc · build OK · documents: 365 | 검토 막음 0 · SOP 이름 속 WI 오탐(명세대로) |
| 1-E | `fix/original-list-numbering` | 합침 | v1.7.4 · `649ca3e1` | vitest 2949 · lint · tsc · build OK · Space preview · Original 88 | 회사 PC 실사례 확인(F19-AC3) — lvlOverride가 있으면 처방이 안 걸림 |
| G1 | 1단계 큰 게이트 | 합침 | v1.7.4 · `77df3ceb` | 대비 감사 ALL PASS(라이트 · 다크) · 짝 풀기 주입 측정 라이트 6.33 · 다크 8.33/9.33 · 꺼진 항목 4.6 | 사용자 답 "계속" |
| 2-A | `fix/link-pair-together` | 합침 | v1.7.5 · `3f87f7bc` | pytest 3870 · vitest 3003 · lint · tsc · ruff · build OK · 스모크 pair · link · practice · outputs 521/523(grip 단계는 dev에서도 같은 차례 의존 실패) | 검토 막음 1 고침 · 재검토 막음 0 |
| 2-B | `feat/multi-link-1-save` | 합침 | v1.7.7 · `b3952cd5`(모음) | pytest 3872 · vitest 3088 · build OK · 'multi-link' 23 · assign/practice/documents/order 2267 | 검토 막음 0 · 권함 3 고침 |
| 2-C | `feat/pair-rules` | 합침 | v1.7.6 · `a98e7ae8` | pytest 3879 · vitest 3013 · lint · tsc · ruff · build OK · 스모크 pair · Pair view · practice 396 | 검토 막음 1('둘 다'가 1:2 짝을 곧바로 풂) 고침 · 재검토 막음 0 · 따르기 창 · 칩 · 한 번에 맺기를 누르는 스모크 단계 없음 |
| 2-D | `feat/multi-link-2-keys` | 합침 | v1.7.7 · `e9959152`(모음) | vitest 3105 · lint · tsc · build OK · ⇧G · multi-link · practice 124 → 40 | 검토 막음 0 · 권함 2 고침(목차 블록에서 고름 사라짐 · 설명서 New Ctrl) |
| G2 | 2단계 큰 게이트 | 세움 | v1.7.7 · `fcb9f2ee` | FULL 스모크 2675 ALL PASS(첫 실행 2660/2663 → ⇧G 스모크 고침) · 대비 ALL PASS · 겹침 84 ALL PASS · 배치(DS=worst) 196 ALL PASS | 사용자 답 기다림 |
| G2+a | `fix/new-multi-pick` | 합침 | v1.7.11 · `2f5c0dca` | vitest 3146 · lint · tsc · build OK · New boxes · multi-link · ⇧G · Space preview · practice 209 | 검토 막음 0 · 권함 1 고침 · 재검토 막음 0 |
| G2+b | `fix/assign-caution-tones` | 합침 | v1.7.9 · `20b3f46a` | vitest 3105 · lint · tsc · build OK · assign: 1599/1600(흔들림 1단계 단독 16 통과) · 대비 감사 통과 | 검토 막음 0 · 권함 1 고침(되살리기가 빨강) |
| G2+c | `fix/pick-bar-reasons` | 합침 | v1.7.8 · `4d90f6b3` | vitest 3131 · lint · tsc · build OK · 고름 막대 스모크 | 검토 막음 0 · 권함 1 고침(이미 짝 · 꺼진 짝일 때 틀린 안내) |
| G2+d | `fix/original-number-overlay` | 합침 | v1.7.10 · `fed1d908` | vitest 3106 · lint · tsc · build OK · Space preview · Original 88 | 검토 막음 0 · 권함 3 고침 · 회사 PC 실사례 다시 확인 필요 |
| 3-A | `fix/caption-names` | 합침 | v1.7.12 · `69f472b0` | pytest 3908 · seed 15 · vitest 3151 · lint · tsc · ruff · build OK · 스모크 two-level · front matter · nested · tables tab · unwrap · 짝 표 · figures · outputs 241 | 검토 막음 0 · 권함 3 고침(번호 없는 이름 언어 · 그림 이름 · 짝 고른 뒤 다시 읽기) · `format_cell_place`의 '행 n'은 한글 그대로 — F5 · F11 · F18이 결과물에 쓸 때 언어 볼 것 |
| 3-B | `feat/tobe-hide-sections` | 합침 | v1.7.13 · `10d7f4ed` | pytest 3941 · seed 15 · vitest 3182 · lint · tsc · ruff · build OK · 스모크 assign: · outputs · drafting hidden · practice: · new documents: 1974 | 검토 막음 1(Order 422) · 권함 4 고침 · 재검토 막음 0 · 참고: `GET /ai/status` adoption.pending은 숨김을 거르지 않음 · 숨긴 표가 '번호 없는 표 1'이면 결과물엔 2만 보임 |
| 3-C | 인스펙터 시안(D8) | 합침 | https://claude.ai/artifact/Loq5k9SyBZooKpR4DQ3gdQ |  | 답 2026-12-02: d8=③ 섞기 · band=box · chevron=다르게(장면 F′로 다시 물음, db `chevron2`) — 계획 4단계 머리에 적음 |
| G3 | 3단계 큰 게이트 | 세움 | v1.7.13 · `64b2f7aa` | 고친 화면 스모크: 3-A 241 · 3-B(3-A 합친 뒤) 1974 ALL PASS | D8 답 기다림 — 답이 오면 계획 4단계 머리에 적고 4-A부터 |
| 4-A | `fix/candidates-table-cells` | 합침 | v1.7.16 · `af66d7bf` | pytest 3949 · seed 15 · ruff · vitest 3178 · lint · tsc · build OK · 스모크 assign: · practice: · documents: 1984 ALL PASS | 검토 막음 0 · 권함 2 고침(`a75bd092`) · 배포 메모: AI 계획 다시 세워야 칸 AI 제안 |
| 4-B | `feat/identical-normalize` | 합침 | v1.7.19 · `2285d2d2` | pytest 4035 · seed 15 · ruff · vitest 3255 · lint · tsc · build OK · 스모크 assign: · practice: 1664/1665(캡션 단계 — 새 단추가 위쪽 줄을 채워 알약 호버가 흔들림, 알약으로 고침 `18ac2384`) → 캡션 · 같은 글 30 · dev 합친 뒤 Space preview · 캡션 · 같은 글 107 ALL PASS | 검토 막음 1(정규화 묶음) 고침 · 재검토 막음 0 · 권함 2 고침 · 아침에 볼 것 4줄 |
| 4-C | `feat/link-whole-table` | 합침 | v1.7.21 · `e43ad791` | pytest(게이트 2 실패 → 시험 뜻 고침 `b3e83d3c`, ai_match_pair · table_link 64) · seed 15 · ruff · vitest 3307 · lint · tsc · build OK · 스모크 assign: · practice: · outputs 1743/1745 → TDZ 고침 뒤 실패 단계 + New table 52 ALL PASS | 검토 막음 1(칸 번호 비대칭) · 권함 3 고침 · 아침에 볼 것 2줄 |
| 4-D | `feat/assign-find` | 합침 | v1.7.20 · `efcd675a` | vitest 3283 · lint · tsc · build OK(4-B 합친 뒤) · 스모크 find · practice: · Space preview · 같은 글 166 ALL PASS(첫 실행 find · practice: 78) | 검토 막음 0 · 권함 1 · 참고 5 고침(`66bfcd6a`) |
| 4-E | `feat/follow-children-link` | 합침 | v1.7.22 · `6ae93daf` | pytest 4079 · seed 15 · ruff · vitest 3323 · lint · tsc · build OK(4-C 합친 뒤) · 스모크 assign: · practice: 1709 ALL PASS | 검토 막음 0 · 권함 3 고침(`384669d6`) |
| 4-F | `fix/multi-link-band-near-box` | 합침 | v1.7.17 · `7770db61` | vitest 3184 · lint · tsc · build OK(4-A 합친 뒤) · 스모크 multi-link · ⇧G · a row linked into two New · New boxes · Space preview 132 ALL PASS (F2 단계 단독 13) | 검토 막음 0 · 참고 고침 2(`b3f1f356`) |
| G4 | 4단계 큰 게이트 | 합침 | v1.7.22 · `b11867ff` | FULL 스모크 2680/2682(실패 둘 다 'keys pressed during a slow save' — 알려진 부하 흔들림, 단독 32 ALL PASS) · 대비 ALL PASS · 겹침 84 ALL PASS · 배치(DS=worst, 51 묶음) 198 ALL PASS | 밤샘 — '계속'을 기다리지 않음 |
| 5-A | `feat/new-headings` | 합침 | v1.7.24 · `2a7ca584` | pytest 4144 · seed 15 · ruff · vitest 3349 · lint · tsc · build OK · FULL 2669/2674 → 고친 뒤 assign: · practice: · outputs · shell: 1773 ALL PASS | 검토 막음 0 · 권함 1 고침(템플릿 보기) · 아침에 볼 것 넷 |
| 5-B | `perf/space-preview` | 합침 | v1.7.18 · `f36b06fe` | pytest 3951 · seed 15 · ruff · vitest 3195 · lint · tsc · build OK · 스모크 Space preview 84 ALL PASS · 전후 서버 ~250 → ~210ms | 검토 막음 1(편집 뒤 낡은 캐시) 고침 · 가정: 닫힌 동안 미리 받기는 한 번 연 뒤에만 · `send_ms` → `serialize_ms` |
| 5-C | `feat/drop-parent-sop-1-upload-info` | 합침 | v1.7.14 · `f777c2ab` | vitest 3181 · lint · tsc · build OK · 스모크 documents: · new documents: · 'add and delete destinations' 372 + 19 ALL PASS(AI 목록 읽기 단계는 AI 꺼져 건너뜀) | 검토 막음 0 · 참고 3: 지운 SOP 지우기 막음 check 되살림 · `tobe.colParent` 미사용(5-D에서 지움) · 옛 WI 상위 보존은 기존 시험이 간접으로만 |
| 5-D | `feat/drop-parent-sop-2-list` | 합침 | v1.7.15 · `89c1b08a` | vitest 3171 · lint · tsc · build OK · 스모크 documents: · new documents: 323 ALL PASS(+ 첫 실행에 'add and delete destinations' 포함 333) | 검토 막음 0 · 권함 1 고침(죽은 flipKey · data-doc) · 일반 Undo check 둘 옮김 |
| G5 | 5단계 큰 게이트 | 합침 | v1.7.24 · `88ea9ce7` | 5-A 브랜치 FULL 2669/2674 → 회귀 넷 고친 뒤 assign: · practice: · outputs · shell: 1773 ALL PASS(G6에 합쳐 확인) | 밤샘 — '계속'을 기다리지 않음 |
| 6-A | `feat/excel-attachment` | 합침 | v1.7.23 · `72eb5b97` | pytest 4073 · seed 15 · ruff · vitest 3311 · lint · tsc · build OK · 스모크 outputs · Space preview 148 ALL PASS(고친 뒤 다시 148) | 검토 막음 0 · 권함 1 고침(`8df6efb0`) · 물음: 파일 머리 띠 줄 · '제외(제목)' 취소선은 5-A 합칠 때 |
| G6 | 6단계 큰 게이트 | 합침 | v1.7.25 · `15d7dc8b` | dev 끝 FULL 2682/2683(Join 단계 흔들림, 단독 13 통과) · 대비 ALL PASS · 겹침 84 ALL PASS · 배치(DS=worst) 196/198 → 칩 고침(v1.7.25) 뒤 A4 2 ALL PASS · outputs 83 | 사용자 확인표 검토 → 고칠 것 → `/release` |

## 이어 가기

(지휘 세션이 세션 끝 · 큰 게이트마다 여기를 지금으로 고친다 — 다음 할 일, 세운 것, 사용자에게 물은 것.)

- 2026-12-01: 설계 · 계획 · 장부 커밋. 1단계 시작 전.
- 2026-12-01: 1단계 다섯 브랜치 dev(v1.7.0~1.7.4), G1 대비 감사 통과. **G1에서 사용자 답을 기다림** — "계속"이면 2단계 2-A `fix/link-pair-together`(opus)부터 차례로.
- 1-B: `smoke/assign.mjs` 'a far pair on screen…' — 괄호선이 보일 때 안내 줄 0 → 1(F14-R2), 둘째 절반은 `data-dir=down`을 기다림(check 수 그대로)
- 2-A: `smoke/assign.mjs` 'a one-language link on a KO/EN pair row …' — 짝을 풀던 동작이 짝째 잇기로 바뀌어 같은 11 check으로(두 단위 싣고 풀지 않음 · 짝 유지 · merged 아님 · Ctrl+Z 한 번), 후보는 다른 출처 없는 New만
- 2-C: `smoke/assign.mjs:10830-10831` 배정된 조각 끌어 짝 — `expectRefused` 둘 → `expectOffered` 둘(F2-R2가 배정된 줄 맺기를 전제, 4 check 그대로)
- 2-B: `smoke/assign.mjs:841-851 · 8106` Shift+클릭 → `PICK_MULTI`(Ctrl/⌘) — Shift가 이제 범위라 사이 줄까지 들어옴(check 수 그대로). 'drag an Old piece between two sentences of a New …' 7 · 8번에 New 줄 들고 남이 끝나기를 기다림(경주)
- 2-D: `smoke/assign.mjs:875 · 879` ⇧G 단계 check 이름 둘(하나 켜기 → 범위 시작 · J로 늘리고 ⇧G로 끝), 기준 그대로
- 2026-12-02: 2단계 네 브랜치 dev(v1.7.5~1.7.7) + G2 스모크 고침(`fcb9f2ee`), FULL · 감사 넷 통과. **G2에서 사용자 검토를 기다림**(1·2단계 확인표 — 결과는 아티팩트 db `checks`를 `ArtifactData list`로 읽는다) — 검토 뒤 "계속"이면 3단계 3-A `fix/caption-names`(opus) · 3-B `feat/tobe-hide-sections`(fable) 함께, 지휘 세션은 D8 인스펙터 시안.
- G2+a: `smoke/assign.mjs:2213-2215` New 고름 표시 `.su[data-pick]` → `data-check`(표시가 하나로 합쳐짐), `:3343-3350` Shift 둘 → Ctrl 셋 · 단추 줄은 마지막 박스(Shift가 범위가 됨, check 수 그대로)
- **2026-12-02 일시정지(사용자 요청 — 리셋 뒤 새 세션이 이음)**. dev `136e028c`(v1.7.11). 진행 중 워크트리 둘(서버는 모두 내려 둠):
  - 3-A `../sop-wt-caption-names` `74e50b2d` — 위 표 줄의 '남은 것'부터.
  - 3-B `../sop-wt-tobe-hide-sections` `f7b019ad` — 시드부터 다시(`seed`), 위 표 줄의 '남은 것'.
  - 3-C D8 시안 https://claude.ai/artifact/Loq5k9SyBZooKpR4DQ3gdQ — 사용자 답은 `ArtifactData list`(url 그 링크, collection `answers`: 문서 `d8` · `band` · `chevron`, 필드 `choice` · `note`). 답이 오면 계획 4단계 절 머리와 '사용자 답'에 적고 4단계 판 모양을 그대로. 3-A · 3-B를 합친 뒤 답이 있으면 4단계로, 없으면 거기서 기다린다(4단계만 막힘).
  - **진행 방식(사용자 결정 2026-12-02)**: 단계 끝 큰 게이트에서 '계속'을 기다리지 않는다(스모크 · 감사는 그대로), 예외는 D8 선택과 비상 정지. 6단계 뒤 사용자 검토 한 번 — 그때 확인표(1·2단계 표 https://claude.ai/artifact/V731URuzfXKhTcdQWYe94d 꼴)를 3~6단계 + G2 보완 + 지난번 못 본 것(F2 Pair view 끌기 · 짝 제안 칩)으로.
  - 하위 에이전트 id는 새 세션에서 쓸 수 없다 — 새로 띄울 때 `brief-impl-v1650.md` · `brief-review-v1650.md` + 이 표 줄의 남은 것 · 보고 요지를 넘긴다(`Claude-Session` 줄은 새 세션 주소로). merge json은 `~/Documents/sop-orchestration/merge-json/`(g2a.json 등 꼴을 따름).
  - 스모크 흔들림(dev에도 있음, 회귀 아님): 'drag a box onto its same-language neighbour…'의 'three free sentences' 차례 의존, 'keys pressed during a slow save' · 'join two pieces from the gap' 부하 흔들림 — 단독으로 다시 돌려 확인.

- 3-A: 영어 결과물 시험 기대 글 `번호 없는 표 n` → `Unnumbered table n`(`test_sop_outputs.py:320·321·766·767·791` · `test_sop_front_matter.py:991` · `test_sop_cell_link.py:169` · `test_sop_unwrap.py:180` · `test_sop_unwrap_nested.py:227`), `test_table_labels.py:222` 보기 `text`는 늘 한글 기본값, 스모크 `smoke/assign.mjs:30-37` `readTableName`이 화면(en)과 같게 짓는다(단계 수 그대로)
- 3-B: `test_hidden_sections.py` 숨길 때 제안을 stale로 밀던 시험 → 밀지 않고 읽기에서 빠짐 · 풀면 돌아옴(설계 F9 '읽을 때 거른다'), `paper-noise.test.ts:114` 표 모형에 3-A `label` 칸
- **2026-12-02 리셋 지점(3단계 끝, D8 기다림)**. dev `64b2f7aa`(v1.7.13) — 3-A F10(v1.7.12) · 3-B F9(v1.7.13, Alembic 0042) 합침, 진행 중 워크트리 없음, 서버 모두 내림.
  - 다음: D8 답을 `ArtifactData list`(url https://claude.ai/artifact/Loq5k9SyBZooKpR4DQ3gdQ, collection `answers`: 문서 `d8` · `band` · chevron, 필드 `choice` · `note`)로 먼저 읽는다. 있으면 계획 4단계 절 머리 · '사용자 답'에 적고 4-A `fix/candidates-table-cells`(opus)부터 차례로. 없으면 4단계는 기다리고, D8과 무관한 일만(예: 5-C · 5-D F17 sonnet — 단 단계 순서를 바꾸는 것이니 장부에 까닭을 적는다).
  - 뒤 기능이 볼 것(3단계 검토 참고): `format_cell_place`의 '행 n'은 한글 고정 — F5 · F11 · F18이 결과물에 쓸 때 결과물 언어로(`format_label_text`와 같이). 숨긴 구역(C4)은 F5 · F6 · F7 · F18이 처음부터 거른다(설계 §3 F9). `GET /ai/status` adoption.pending은 숨김을 거르지 않음(화면 미사용).
  - ship.sh의 pytest 인자는 `backend/` 기준 경로(`tests/…`) — `backend/tests/…`로 주면 'no tests ran'으로 멈춘다(푸시 전이라 무해).
  - 검토 에이전트가 게이트와 같은 워크트리에서 pytest를 돌리면 시험 DB가 부딪혀 수백 errors — 게이트 중에는 검토에 'pytest 금지'를 적는다.
- 2026-12-02 새 지휘 세션: D8 답 없음(db `answers` 비어 있음). 4단계 중 D8과 무관한 4-A F5(opus, 판 · 인스펙터 자리는 4-B 몫)와 5-C F17(sonnet, 4단계와 파일이 겹치지 않음)을 먼저 함께 시작 — 단계 순서를 바꾼 까닭: D8을 기다리는 동안 일을 잇기 위해. 4-B · 4-C(C2에 기댐) · 4-D · 4-E는 D8 답 뒤.
- 5-C: `documents.mjs` 상위 check 지움 4(펼친 곳 Parent SOP 둘 · 펼친 곳으로 옮기기 · 업로드 상위 고름 — D2), 같은 수로 바꿈: 1250 문서 정보 상위 칸 없음 · 1289 읽기 전용 · 489 · 2146 · 2519 `parent_code === null` · 1311 미리보기 'Adds WI WI-77' · 1335 상위 없는 새 WI는 목록 끝 · 알약(5-D에서 알약 check 손볼 것), `assign.mjs` 새 문서 WI 상위 클릭 지움 · 'saved without a parent SOP', 'an SOP with a WI under it cannot be deleted'는 API로 상위를 저장해 같은 기준으로 유지
- 5-D: `documents.mjs` 단계 지움 'drag a WI onto another SOP to change its parent…'(32) · 'a WI dragged far down a long list stays in view…'(6), check 지움 'nothing is marked over the section table or the add row' · 'a WI without its parent sits under No parent SOP' · 'it carries a No parent SOP pill'(D2 승인), 옮김 'a press and release without moving opens the row' · 'Enter on Undo…' · 'Undo from another screen…'(Restore Undo 흐름으로), 단계 이름 '…dragging over the section table…' → 'the list menu, a pressed row opens, Restore's Undo', 5-C의 WI-77 check에서 알약 조건만 뺌
- 2026-12-02 D8 답 받음(d8=③ · band=box · chevron=다르게) → 계획 4단계 머리에 적고 4-F 브랜치를 더함. F2 목록 자리는 시안 장면 F′로 다시 물음(db `chevron2`) — 4-F만 그 답을 기다리고 4-B부터는 잇는다.
- **2026-12-02 밤 — 밤샘 시작(사용자 잠, 지침 §3-N 밤샘 모드)**. dev `02a5142b`(코드 기준 `b21686d8`)(v1.7.15 — 5-C v1.7.14 · 5-D v1.7.15 합침, D8 답 · F2 자리 계획에 적음). 서버 모두 내림. 진행 중 워크트리 둘:
  - 4-A `../sop-wt-candidates-table-cells` `af66d7bf`(origin/dev 합침, 깨끗) — `scripts/dev-worktree.sh up` → `reset` → `QUIET=1 ONLY="assign:,practice:,documents:" node scripts/pw-smoke-sop.mjs`(20~30분) → merge json `~/Documents/sop-orchestration/merge-json/4a.json` 새로(bump patch, 위 표 줄의 배포 메모를 changelog에 굵게) → `merge.py` → `ship.sh fix/candidates-table-cells <wt> tests/test_sop_written.py tests/test_sop_match.py`.
  - 4-F `../sop-wt-multi-link-band-near-box` `b3f1f356`(깨끗, dev는 아직 안 합침) — 4-A 합친 뒤 `git merge origin/dev` → `gate.sh <wt> fe build` → `up 3787` → `BASE_URL=http://localhost:3787 QUIET=1 ONLY="assign: multi-link,assign: Shift+G range pick,assign: a row linked into two New,⇧G,New boxes,Space preview"` → merge → ship.
  - **4-B는 4-A가 합쳐지기 전에 4-A 끝 위에서 시작해도 된다** — 워크트리 `../sop-wt-identical-normalize`(브랜치 `feat/identical-normalize` = `af66d7bf`, 변경 없음, node_modules · 시드 준비됨)가 이미 있다. 4-A를 합친 뒤 그 워크트리에서 `git merge origin/dev`. 구현 에이전트(fable)에 계획 4-B 절 + 4단계 머리 D8 블록 + 시안 장면 A · D(아티팩트 read) + 아래 4-A 참고를 넘긴다(앞 세션에서 띄웠다가 리셋으로 멈춤 — 커밋 없음).
  - 그다음 차례: 4-B `feat/identical-normalize`(fable, Alembic 0043, 관리자 판 — 4-A 검토 참고: 판에서 칸을 체크하면 표와 형제 칸을 `new`로 함께 보내야 일괄 확정이 받음, 칸 미리보기 부품은 판 줄 · 고른 추천 카드 아래 둘 다에 씀(D8 ③)) → 4-C(opus) · 4-D(opus) 함께 → 4-E(fable) → G4 FULL 스모크 + 감사 넷 → 5-A(fable) · 5-B(opus) 함께 → G5 → 6-A(fable) → 확인표 아티팩트.
  - 4-A가 바꾼 계약: `format_cell_place(..., labels)`(결과물 언어), `load_cell_places`(`backend/app/sop/cell_places.py`), `/written-sentences` 칸 줄에 `place` — F11 · F18이 칸 자리 이름에 쓴다.
  - 디버그 팁: 한 Old 줄을 New 두 문서에 이으면 Remark 창이 뜬다(스모크가 저장 응답을 기다리다 멈추면 이것부터).
- **밤샘 진행(지금)**: **이 세션 끝(2026-12-03 오전)** dev `fe7d0561`(v1.7.29) — 22브랜치(v1.7.0~1.7.24) + 칩 고침(v1.7.25) + 디자인 버그 고침 넷(v1.7.26 미리보기 · 결과물 글, v1.7.27 Assigned 라벨, v1.7.28 Assign 잘림 · 겹침, v1.7.29 Documents · 관리 · AI 작업). 진행 중 워크트리 · 서버 · 에이전트 없음. 다음 세션: ① 기능 확인표 https://claude.ai/artifact/MRTcnTHpFWNmewuWPFhTxH (db `checks`, 물음 넷 `ask-*`) ② 디자인 검토 https://claude.ai/artifact/AZFVXvR7MKjwwzk6wE6bs6 (db `design`, 21건은 지휘 세션이 fix로 표시 — note가 "이미 고침"인 것) 두 db를 `ArtifactData list`로 읽어 문제 · 물음 답 · 고칠 디자인을 브랜치로 묶어 고친다 → `/release`.
- 4-F: `smoke/assign.mjs` 여러 줄 잇기 · ⇧G check 둘에 '띠가 박스 안' 조건을 더함(check 수 그대로), 새 단계 'a row linked into two New documents lists them beside its link badge'(제 묶음을 올려 쓰고 지움)
- 4-B: `test_sop_match.py:405` 유일 짝 시험 → 1:다 · 다:1 후보(F6-R2), 기대 줄에 `shape` · `loose`, `test_hidden_sections.py:39` 4자 이하 글 제외로 시험 글 늘림, `match-model.test.ts` 일괄 확정 나누기 → 판 모델, `assign-model.test.ts:115` 카드 순서 동일 → AI → 비슷, 스모크 `assign.mjs:2161-2175` 더보기 메뉴 + 확인 창 → 판 `assign-identical-panel` · `assign-identical-confirm`(check 수 그대로)
- 4-D: `keyboard-map-model.test.ts:55` Ctrl 조합 `← → Z ⇧Z` → `… F`(Ctrl+F가 글쇠 표에), `practice-tasks.test.ts:247-265` 허용 글쇠에 find · find_blank, 새 스모크 단계 'assign: find - F and Ctrl+F …'
- 4-C: `test_sop_ai_match_plan.py:699,703` · `test_sop_ai_match_pair.py:456` as_is → rewritten(이은 칸 글이 다름 — F4-R3), `test_sop_ai_match_pair.py:491` 시작 표를 같은 칸 표로(그대로 제안에서 시작해야 하는 시험), `new-overlay-model.test.ts:158` 이미 쓴 New 표도 표째 잇기, `table-link-model.test.ts` 짝 표 블록 지움(표는 짝을 맺지 않음 — 서버 시험으로 대신), 새 스모크 단계 'assign: link a whole table …'
- 4-E: `practice-server.test.ts:134` `PRACTICE_ROUTE_COUNT` 29 → 30(children-plan 읽기), `test_children_plan.py` 언어로 거르던 시험 → 부모 쌍둥이만 건너뜀 · 칸 짝 checked False, 새 스모크 단계 'assign: follow children …'
- 6-A: `test_sop_excel.py` A 시트 시험을 두 시트 열쇠로(41 → 56, 지운 것 없음), 시트 이름 · 열을 읽던 시험(`test_sop_band.py:206` · `test_sop_ai_translate.py:2846` · `test_sop_decisions.py:432` · `test_sop_e2e.py:239` · `test_sop_numbering.py:542` · `test_sop_toc.py:268,294` · `test_sop_front_matter.py:1015,1022` · `test_migrations.py:389,433`), 스모크 `outputs.mjs:121,149,182-186,204` · `assign.mjs:4864`, 감사 `pw-overlap-audit.mjs:434` · `pw-layout-audit.mjs:1225`(check 수 그대로 — 탭 4 → 5, 머리 20 → 9, 띠 4 → 2)
- 5-A: `smoke/assign.mjs:3785` 단계 'The New paper … tells why a heading cannot be linked' → '… links a heading like a sentence'(새로 올린 문서 제목은 이제 잇는 줄, check 넷을 같은 수로 새 동작에), `:4141` TOC 남은 수 `before === total` → `before === total + 제외(제목) 줄 수`(고정값 4 그대로), `test_sop_units.py:418` 문서 보기 질의 수 22 → 23(제외 판정 질의 고정 +1, 단위 수와 무관), 진행 total 5 → 3 · 목차 · unwrap · front_matter 줄 수(D11), `test_sop_split_golden.py` 규칙 3, `test_sop_title_exclusion.py` 두 시트 열쇠, `test_children_plan.py:496-501` 숨긴 절 제목 줄, 골든 `SYNTHETIC_restructuring.json` +88줄(합성 정답 제목 5 신규)
- 디자인 고침: `pw-layout-audit.mjs` 시트 바닥 폭 1180 → 1000(같은 뜻), `pw-contrast-audit.mjs` `--sheet-faint` 제외 두 줄 지움(감사가 더 엄격해짐)
- 디자인 고침: 스모크 `common.mjs` `rowIds` · `assign.mjs`(textContent 30곳 · getText 12곳) · `map.mjs` 1곳 · `practice.mjs` 3곳 — `assign-row-id` 글 대신 `data-ids`(머리에 첫 ID만 보이므로, 기대값 그대로), `outputs.mjs:425` 'hidden feature' 문구 대신 'Placed in a new document', `paper-table-fold.test.ts:213,231,233` 표 이름이 Truncate span 안으로

## 아침에 볼 것
- 기존 스모크 차례 의존: 'a language change merges a neighbour pair…' 뒤에 'the grip reorders a pair card…'를 돌리면 손잡이 끌기 안내가 안 뜬다 — dev(3207754d)에서도 재현, 단독이면 통과. G2 FULL 스모크에서 다시 볼 것
- 2-A 재검토 참고: 한 Old 줄이 같은 New 문서의 번역 이음 문장과 제 언어 문장 둘로 가면 결과물 A가 `split`으로 적을 수 있음(실제로 생기는 꼴인지 미확인)

- 2-B 확인 중 찾은 기존 스모크 문제(dev에서도 재현): 'drag an Old piece between two sentences of a New · from Assign …'의 N/A 칸 재기가 저장 직후 줄 들고 남 움직임과 경주(2-B에서 기다림을 더해 고침), 'drag a box onto its same-language neighbour to merge…'의 'a one-language document has three free sentences in a row'는 앞 단계가 자료를 써 버리면 실패(차례 의존). G2 FULL 스모크에서 다시 볼 것

### 밤샘(2026-12-02 밤 ~ 12-03) 뒤 — 확인표 https://claude.ai/artifact/MRTcnTHpFWNmewuWPFhTxH (db `checks`: 항목마다 state ok · bad · skip, 물음 넷은 state a1 · a2 · a3)
- 5-B 가정: Space를 닫아 둔 동안 미리 받기는 이 화면에서 한 번 연 뒤에만(서버 부하 — 극단 시드 ~205ms/회, 단일 워커). 처음 여는 사람은 전처럼 열 때 받는다.
- 4-B: 같은 글 판이 열린 동안 Enter는 늘 '판 확정'(줄을 눌러 고른 뒤 단추 줄에 '잇기 ↵'가 떠도) — ↵ 표시가 두 곳. 되돌리기 한 번이라 자료 위험은 없음.
- 4-B: 1:다가 New 문서 둘(SOP · WI)에 걸치면 판에서 잠김(서버가 Remark 없이 거절) — 실제 1:다 대부분이 이 꼴일 수 있음. 카드로 하나씩 + Remark.
- 4-B: 다:1은 카드로 하나씩 이으면 첫 줄 뒤 나머지 '같은 글' 카드가 사라짐 — 사실상 판에서만 끝까지.
- 4-B: 연습 화면 '같은 글' 후보는 빈 답 그대로(연습 과제가 '비슷' 카드 기준이라).
- 4-B: 번호만 다시 매긴 1:다 · 다:1(Old `5.1 X` · `5.2 X` → New `X`)도 앞 번호 · 라벨이 달라 기본 체크 꺼짐(설비 번호 `T-101` · `T-102` 같은 오탐과 가를 수 없어 안전한 쪽).
- 4-D: 찾기 띠가 접은 표 안 칸을 걸면 그 표를 펴 보인다 — 펴 보인 표에서 접기 단추를 누르면 펼침으로 저장돼 띠를 닫아도 펼친 채.
- 4-C: 결과물 A — 표째로 이은 표는 다음 내보내기부터 한 줄(그 표 안에만 이어진 Old 칸 줄 · 번역 줄이 빠짐, Row No. 불변). F11 '바뀐 칸 수' 전까지는 '수정' 표의 어느 칸이 바뀌었는지 A에서 안 보임. 표 종류(칸 글 비교)는 운영 표를 다시 저장할 때만 바뀜.
- 4-C: 표 박스의 칸이 아닌 곳(머리 줄 · 캡션 · 칸 사이 틈)에 놓으면 표째 — 칸을 노리다 틈에 놓을 수 있음(미리보기 글로 보임).
- 4-E: 하위 따라 잇기 띠는 이은 New 박스가 그려질 때만 그 아래 — 찾기로 접혔거나 다른 부분 탭이면 띠가 안 보임(우클릭 'Follow children…'은 남음). 연습 화면은 늘 빈 계획(띠 없음). 번호 끝 마디만 견줘 7.1.2.1 ↔ 2.1.7.1도 '번호'로 켜짐(명세대로).
- 4-B: '같은 글' 알약은 tone `ref`(파랑 계열)로 — 다르게 원하면 `assign-bar.tsx` tone 한 낱말.
- 6-A: 운영 사용자가 받는 Excel 양식이 바뀜 — 첫 시트 이름 · 열(20 → 9), 시트 수 4 → 5, B Flow 둘째 → 셋째. 옛 파일을 열 이름 · 시트 자리로 읽던 쪽이 있으면 맞춰야. Step No. 없는 문단은 `Note of 7.8`(D7 — T/F 메일 회신 뒤 바뀔 수 있음, 상수 한 곳). 제목에만 번호가 있는 문서는 본문이 거의 다 `Note of n`.
- 6-A: 파일에는 As-is / To-be 띠 줄이 없어 `Step No.` 머리가 한 줄에 둘(띠는 미리보기에만).
- 범위 밖으로 찾은 것(안 고침): `outputs._keep_document_groups`가 출처가 은퇴한 고아 번역 줄에서 KeyError가 날 수 있어 보임(재현 안 함) — 따로 브랜치 거리.
- 4-C에서 렌더 중 TDZ(`liveRef` 초기화 전 접근)로 화면이 죽던 것을 스모크가 잡음 — `docs/lessons/react-ts-patterns.md`의 TDZ와 같은 종류, 두 번째면 `/harden` 거리(소스 검사로 막을 수 있는지).
- **물음(6-A F11)**: Excel 파일 머리에 As-is / To-be 띠 줄을 쓸까? 지금은 화면 미리보기에만 띠가 있고 xlsx에는 `Step No.`가 두 번 나와 SOP No. / Doc No. 말고는 어느 쪽인지 가를 것이 없음. 길: ① 파일에도 띠 줄(머리 두 줄, freeze 바뀜) ② 머리 글을 `As-is Step No.` · `To-be Step No.`로 ③ 그대로(D7 메일 회신 뒤 함께). 추천 ① — 명세 수용 기준 '슬라이드 6과 같은 모양'.
- 6-A: 파일에서 확정한 New 글 · Destination 종류 · Place · No. 열이 사라짐(명세대로) — 'Modified' 줄이 무엇으로 바뀌었는지 파일에 없음(C 시트도 숨김). 첫 시트와 Tracking은 행 자리로만 맞음(정렬하면 어긋남).
- 지휘 도구: `wmerge.py`(낱말 합치기)가 충돌이 남는 자리에서 낱말을 엉뚱한 문단에 끼워 넣음(5-A 설명서 856줄 근처 — 에이전트가 줄 단위로 다시 합침). 충돌 0으로 끝난 합치기(4-B · 4-C · 4-D · 4-E · 6-A의 feature-map · 설명서 · frontend.md)는 괜찮을 것으로 보지만, `/release` 전 설명서를 한 번 훑어볼 것. wmerge에 '충돌이 있으면 줄 단위로 되돌림'을 넣을 거리.
- 5-A(F8): `get_cover_status` SQL 사본 둘(단위 목록 `?status=` 거르기 · 같은 글 후보)은 제외(제목)을 모름 — 제외 제목이 미배정으로 걸림(검토 판단은 장부 5-A 줄).
- 5-A: Shift · ⇧G 범위에 쓸려 든 제외(제목) 줄은 미배정 줄처럼 함께 이어짐(건너뛸지 정하지 않음). 개요 AI 제안 대기 수 · 문단 Excel은 제외 미반영.
- 5-A: **새 일거리** — 새로 올린 New 문서는 제목 새 문장마다 잇거나 Mark as new 해야 검토 요청(`targets_unassigned`)이 풀림(명세 '제목도 문장처럼'대로). 결과물 C에 제목이 절 머리와 그 절 첫 줄에 두 번(설계대로).
- 5-A: 묶음 목록 진행 숫자가 정하지 않은 제목이 있는 Old 추출마다 `source_blocks`를 훑음 — postgres에서 묶음이 많으면 목록이 느려질 수 있음, :4444에서 목록 응답 시간 한 번 볼 것(인덱스는 이번 Alembic 범위 밖).
- 디자인 검토 고침(2026-12-03, 사용자 '버그성 디자인은 고쳐'): 48건 중 21건을 v1.7.26~1.7.29로 — 검토표 db `design`에 state fix · note '이미 고침'으로 표시해 둠(지휘 세션이 씀, 사용자 답 아님). 남은 27건은 취향 · 일관성 거리. Excel `B Flow` 요약 이름 'Assigned' · 'Confirmed rate'는 파일 양식이라 그대로 — 화면 라벨과 맞출지 사용자 결정. assign-06은 Old 박스 클릭만 고침(New 박스 클릭 단추 줄 잘림은 남음).

## 사용자 답 (큰 게이트)

- G1 (2026-12-01): "계속" — 2단계 착수.
- G2 (2026-12-02): "1단계, 2단계 같이 검토 한 번 할 테니 HTML 체크리스트" — 확인표 아티팩트 https://claude.ai/artifact/V731URuzfXKhTcdQWYe94d (db `checks`에 항목마다 state · note). 3단계는 사용자가 확인표를 마치고 답할 때까지 시작하지 않음.
- 확인표 결과(2026-12-02): 문제 4(F14 문단 안 주황 · 끊기 빨강, F16 까닭 문구, F19 실제 문서 번호 밀림, F3 New ⇧G), 메모 4(New 고르기 가시성 · 띠 위치 · 확정 단추를 박스 근처에 · F2 문서 목록 쉐브론), 건너뜀 1(짝 제안 칩), 미입력 1(Pair view 끌기). 사용자: "먼저 고치고 3단계" — 보완 G2+a · b · c. 사용자 결정: **F19는 원본 보기에서 Unit과 짝지어진 문단의 자동 번호를 숨기고 Assign 번호 칸(서버 값)을 보인다, 짝 없는 문단(목차 등) 자동 번호는 숨김**(보완 G2+d `fix/original-number-overlay`), **F2 문서 목록 쉐브론 · 잇기 띠/확정 단추를 고른 박스 근처에는 3단계 D8 시안에 함께**.
- 2026-12-02 사용자: "원래 계획대로 하고 다 구현하고 마지막에 검토" — **이제부터 단계 끝 큰 게이트에서 '계속'을 기다리지 않는다**(스모크 · 감사는 그대로 돌림). 예외: 3단계 끝 D8 인스펙터 시안 선택(4단계 모양을 정함)과 비상 정지. 마지막(6단계 뒤)에 사용자 검토 한 번(확인표). New 범위의 이을 수 없는 박스는 F8 전까지 건너뜀 표시. F19 보완의 한 Unit 안 둘째 번호 문단은 숨김 그대로.
- 2026-12-02 사용자: 오케스트레이션 멈춤 지점을 '컨텍스트 리셋이 이득인 시점'으로 — 브랜치 · 단계를 끝낸 직후 컨텍스트가 무거우면 멈추고 장부 · 메모리를 지금으로 고친 뒤 다음 세션용 프롬프트를 준다(지휘 지침 `v1650-orchestrate.md` §3 · §7, 옛 글은 `.bak-2026-12-02`).
- D8 (2026-12-02): 판 ③ 섞기, F3 띠 · 확정 단추는 고른 마지막 박스 아래, F2 쉐브론은 "제안한 위치는 잇기 해제가 들어갈 위치 아닌가 — 우측 네비게이션이나 클립 아이콘 옆" → "위치를 다시 시안으로"(장면 F′).
- F2 목록 자리 (2026-12-02, 장면 F′): "박스 연결 옆 배지로" — ① 배지 옆 `n ⌄`.
