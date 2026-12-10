# Change summary · Justification 두 칸 — 설계

2차(사용자 결정판 네 번, 2026-12-10~11). 1차는 줄 단위 매핑(`2026-12-10-line-target-mapping-design.md`).

## 1. 무엇을 · 왜

결과 Excel의 Change summary는 지금 기계 비교가 저절로 채우고, Justification은 매핑 행마다 쓴다. 현업은 두 칸을 **사람이 정한 글**로
내고 싶어 하고, 관리자가 정한 문구에서 빨리 고르기를 바란다. 그래서:

- 두 칸 다 **Excel 행마다 하나**다. 한 번 넣으면 그 행을 덮는 매핑 행 전부에 쓰인다(저장 한 번 = 되돌리기 한 번).
- Excel에는 **넣은 글만** 나간다. 기계 비교와 AI 글은 사람이 누를 때만 들어가는 제안이다.
- 넣는 길은 넷: 비교에서 · Pick list에서 · AI에서 · 직접 쓰기.

하지 않는 것: 한꺼번에 AI 만들기, 저절로 AI 부르기, 사람 손 없이 칸 채우기, 단위 · 부정 검사.

## 2. 고른 길과 버린 길

| 갈래 | 고른 것 | 버린 것 |
|---|---|---|
| 글이 사는 곳 | `mappings` 행마다 같은 글을 쓰고 읽을 때 모은다(사유와 같다) | 행 묶음 표를 따로 — 나누기 · 옮기기 · 되돌리기가 모두 새 표를 알아야 한다 |
| 묶음 판정 | 서버 `row_cards` 하나(Excel 행 묶음과 같은 함수) | 화면이 줄을 묶기 — G15 사본 |
| Pick list · Compare | 단추 옆 플라이아웃, 한 번에 하나 | 왼쪽 나무 위 큰 판 — 마우스가 멀다(4차 메모) |
| 고치기 | 창(왼쪽 비교 · 오른쪽 두 칸) | 카드 안 입력 칸 — 커서가 글쇠를 먹는다 |

## 3. 행 카드 — 판정 하나

Excel 행 = As-is 문단 안의 **구간**(대상 집합이 같은 줄들) × **행 대상**(`RowTarget`). 카드는 그 행들을 다음으로 모은다.

- 같은 행 대상이고 덮는 매핑 행을 하나라도 나눠 가진 Excel 행은 카드 하나다(가운데 줄만 다른 곳으로 간 문단의 앞뒤 구간 — 글이 같은
  매핑 행에 있어 한쪽만 고칠 수 없다).
- 그래서 문단 · 줄 매핑 행 하나는 꼭 카드 하나에 든다. 카드 열쇠 = 덮는 매핑 행의 가장 작은 id.
- 덮는 행이 **문서째 매핑뿐**이면 `editable=false` — 고치면 문서 전체가 바뀐다. 화면은 지금처럼 물려받은 칩.
- 문서 행과 문단 · 줄 행이 섞이면 문단 · 줄 행에만 쓴다. 보일 때도 문단 · 줄의 사유가 있으면 그것만, 없을 때만 문서의 사유를 물려받는다(`join_justifications` — 이으면 저장할 때마다 겹친다).
- 카드 글 = 덮는 행의 다른 글을 줄바꿈으로 이은 것(`join_distinct`, Excel 칸과 같은 함수). 고쳐 저장하면 하나가 된다.
- 구간 나누기 · 행 대상 묶기는 `row_groups.py` 한 곳에 두고 Excel(`export_rows`)과 매핑 읽기(`mappings`)가 함께 쓴다.

`ParagraphStateOut.cards`로 문단마다 실린다(읽기 · 저장 · 되돌리기 응답 모두):

```
{id, mapping_ids, line_ids, target_kind, target_paragraph_id, target_line_ids, editable,
 state, matched, total, override,
 justification, no_justification,
 change_summary: {text, segments, source, style, lang, stale, by, at} | null, no_change_summary}
```

## 4. 자료 — 리비전 0020, 더하기만

**`mappings`**

| 칸 | 꼴 | 값 |
|---|---|---|
| `change_summary` | Text `""` | 넣은 글(2,000자, 비교에서 넣은 글은 `CELL_TEXT_LIMIT`) |
| `change_summary_source` | String(10) `""` | `""` compare ai picklist edited manual |
| `change_summary_style` | String(10) `""` | `""` brief itemized standard |
| `change_summary_lang` | String(2) `""` | `""` en ko |
| `change_summary_hash` | String(64) `""` | 넣을 때의 글 해시(§5) |
| `change_summary_by` · `_at` | String(100) `""` · DateTime null | |
| `change_summary_segments` | JSON null | compare일 때만 `[[kind, text], …]` |

source · style · lang에 CHECK. 되돌리기 스냅숏 · 견주기 · 되살리기와 줄 나누기(`_apply_split`)의 복사에 모두 넣는다. 스냅숏에 칸이 없는
옛 저장은 빈 값으로 읽는다(2차 배포 앞의 저장도 되돌린다).

**`justification_phrases`** → Pick list 한 표(표 이름은 그대로)

- `field` String(16) 기본 `justification` — `justification` · `change_summary`. 유일 제약은 `(field, text)`.
- `listed` Boolean, **서버 기본 true** — 이미 있던 문구는 그대로 목록에 남는다. 앱이 저절로 모으는 새 글은 `false`(후보).
- 고르는 목록 = `listed and active`. 후보 = `not listed and active`. 관리자가 끄면 `active=false`.

**`change_summary_suggestions`** — AI 제안. `(bundle_id, input_hash)` 유일, `job_id`(SET NULL), `texts` · `kinds` · `justification_pick` ·
`number_flags` · `examples` JSON, `created_at`. 매핑에 매이지 않아 카드가 다시 묶여도 같은 글이면 다시 묻지 않는다.

**`ai_jobs.kind`** CHECK에 `change_summary`.

## 5. 해시 둘

- **글 해시**(매핑에 남는다) = 카드의 As-is 줄 글 + To-be 줄 글. 번호와 아이콘 이름은 뺀다 — 번호만 밀리거나 아이콘에 이름을 붙였다고 ⚠를 띄우지 않는다. 줄 경계도 보지 않는다 — 줄을 나누거나 붙인 것은 글이 바뀐 것이 아니다.
- **물음 해시**(제안의 열쇠) = 글 해시 + 섹션 이름 + 프롬프트 판.

⚠ = 넣은 글이 있고 덮는 행의 글 해시가 비지 않았고 지금과 다름. `[Keep as is]`는 지금 해시로 다시 저장한다(글 · 출처 · 조각은 그대로).

## 6. 쓰기 — op `edit_row`

`POST /bundles/{id}/mappings/save`의 op 하나를 더한다. `mapping_id`로 카드를 찾고(서버), 그 카드의 쓸 수 있는 행 전부에 쓴다.

```
{op: "edit_row", mapping_id, justification_extra?, justification_from?: "ai",
 unchanged_override?, change_summary?: {source, text?, style?, lang?}, keep_change_summary?: true}
```

- `source=compare`: 글을 보내지 않는다 — 서버가 조각 · 글을 채운다. 같은 글이면 422 `change_summary_same`.
- `source=ai`: style · lang이 있어야 한다. `picklist` · `manual` · `edited`는 글만.
- 빈 글이면 지운다(모든 칸 비움). 해시 · by · at은 서버가 채운다.
- 문서째 매핑이면 422 `row_not_editable`.
- 한 요청에 두 칸을 함께 보낼 수 있다(창의 Save = 되돌리기 한 번).
- 옛 op `edit`(행 하나)은 Batch 사유 바꾸기가 안에서 쓴다 — 그대로 둔다.
- Pick list 사용 수는 사유와 `picklist` · `manual` · `edited` 요약만 센다. AI 글과 비교 글은 후보로 모으지 않는다(`justification_from=ai` 포함). 출처는 행에 남긴다 — 요약은 `change_summary_source`, 사유는 `justification_derived`(0021). AI · 비교 글을 고치거나 이 묶음에서 다시 골라 고친 것(`base`)도 같다. 카드가 덮는 행을 전부 보고, 칸을 비우면 출처도 지워진다.

`×`(보낸 곳 빼기)는 고른 것의 매핑만 지운다: 카드의 행 가운데 고른 줄 · 문단이 대상인 것.

## 7. 비교 — 계산 하나, 보기 둘

`change_summary.build_change_paragraphs`가 맺은 문단마다 `(same | changed | added | removed, 조각들)`을 낸다.

- **넣는 글 · Excel** = 바뀐 문단만, 문단마다 바뀐 곳 둘레 2낱말로 줄여 줄바꿈으로 잇는다. 맥락을 앞 문단에서 끌어오지 않는다.
- **Compare 플라이아웃** = `GET …/mappings/{id}/compare`의 `lines: [{kind, segments, short}]`와 `counts`. 화면은 그리기만 한다.
- 소수 · 천 단위 숫자는 한 낱말이다(`0.5-0.78` → `0.68-0.79`가 글자로 쪼개지지 않게).
- 옛 두 단 표의 꼴(`asis` · `tobe` · `pairs`)은 뺀다.

## 8. Pick list API

- `GET /pick-lists` → `{justification: [...], change_summary: [...]}` (켜진 목록, 로그인한 활성 계정)
- `GET /admin/pick-lists` · `POST /admin/pick-lists` `{field, text, lang}` · `PATCH /admin/pick-lists/{id}` `{text?, active?, listed?}` — `reference.manage`
- 옛 `/justification-phrases` · `/admin/justification-phrases`는 이것으로 바꾼다.
- "Used in this bundle"은 카드의 글에서 화면이 모은다(사유는 지금 `GET /justifications`).
- 빈칸(`__`)이 든 문구는 바로 넣지 않고 창을 연다.

## 9. AI

- 요청 `POST …/mappings/{id}/change-summary/suggest {force?}`, 읽기 `GET …/mappings/{id}/change-summary`.
  둘 다 `{state: off | same | none | queued | running | done | failed, ahead, error, suggestion}`.
- 같은 물음 해시의 제안이 있으면 부르지 않는다. 대기 · 실행 중인 같은 물음에 겹쳐 쌓지 않는다. `force`는 다시 만든다.
- 거절: AI 꺼짐 503 `ai_off`, 같은 글 422 `change_summary_same`, 없는 매핑 404.
- 작업 payload `{mapping_id, input_hash, force}`, `paragraph_ids`는 그 As-is 문단 하나.
- `apply`는 `change_summary_suggestions`에만 쓴다(G9).
- 프롬프트 · 응답 꼴은 12-07 실험 v3 + 사유 고르기/쓰기(부록 A). 글 여섯(세 스타일 × en/ko)을 한 번에.
- 예시: 같은 묶음에서 사람이 넣은 글(출처 ai · edited · manual · picklist) 최근 넷.
- 사유: 묶음 사유 12개까지 → 묶음에 하나도 없으면 Pick list 12개 → 맞는 것이 없으면 짧게 쓰기(en 120 · ko 50자, 넘으면 버린다).
  공통 첫 줄은 서버가 잇는다. 쓴 글은 글에서 보이는 바뀜만.
- 사유 언어 판정: 따옴표 · 괄호 안을 뺀 글에 한글이 있으면 ko.
- 숫자 코멘트: AI 글의 숫자 가운데 As-is · To-be · 섹션 이름에 없는 것(서버 판정).
- 꺼내는 차례: 가장 높은 순위 가운데 지금 도는 작업이 가장 적은 사람의 가장 오래된 작업. `ahead`는 같은 규칙으로 센다.
- 실행기는 `ai_enabled`면 띄운다(섹션 순위가 꺼져 있어도). 새 env 없음.

## 10. Excel · 남은 일

- Change summary 칸 = 바뀐 행이면 넣은 글(비교 글은 서식째), 없으면 빈 칸. 같은 행 · Deleted는 빈 칸. `REVISED_TEXT`와 저절로 채우던 길은 뺀다.
- 남은 일 `changedNoSummary`(`changedNoJustification`과 같은 꼴), 진행 띠 칩 **No change summary**. 막지 않는다.

## 11. 화면

**카드**(`sent-card.tsx`) — 읽는 글이다. 경로 · 제목 · `Changed` 칩 · "3 lines together" · Compare 단추, 그 아래 Change summary · Justification.

- 칸에 올리거나 초점이 가면 그 칸에 `Pick list` · `Edit` 단추. 빈 칸은 "Not written yet" 한 줄과 늘 보이는 단추.
- 넣은 뒤 초점은 단추 밖 — J가 바로 다음 문단으로 간다.
- 줄 하나 · 여럿 · 문단 어느 것을 골라도 그 줄이 든 카드를 모두 보인다. 여러 문단이면 지금처럼 알림만.
- 카드가 둘 이상이면 머리에 무엇의 카드인지 적는다.

**플라이아웃 셋** — Compare · Change summary Pick list · Justification Pick list. 한 번에 하나.

- **누른 단추 바로 아래**, 오른쪽 끝을 맞춰 연다. 아래가 좁으면 위로(`ui/floating.ts`). 나무 쪽으로 멀리 가지 않는다.
- 폭 420px, 높이는 화면의 60%까지 · 머리와 아래 단추는 늘 보이고 가운데만 구른다.
- Esc · 밖 누르기 · 같은 단추로 닫고 초점은 단추로.

**창** — 왼쪽 비교 · 오른쪽 두 칸(칸마다 Pick list). Cancel · Save. 누른 칸에 초점.

**글쇠와 아이콘** — 단추마다 아이콘 + 이름 + `kbd`, 플라이아웃 항목에는 1~9.

| 글쇠 | 일 |
|---|---|
| `C` | Compare |
| `I` · `Shift+I` | Change summary · Justification Pick list |
| `Shift+C` | Change summary 플라이아웃 + AI 만들기 |
| `E` · `Shift+E` | 창을 Change summary · Justification에서 |
| `1`~`9` | 열린 플라이아웃의 그 항목(추천 1 · 2 · 3보다 먼저) |

카드가 여럿이면 마지막으로 만진 카드, 없으면 맨 위 카드다.

**관리 화면** Justifications 탭 → **Pick lists**: 갈래 둘 · `+ Add text` · Text / Language / Used / In the list / Edit · "Written by people, not in the list yet" + `Add to list`.

## 12. 확인

- backend: 카드 묶기(세 줄 → 한 문단 · 가운데 줄 따로 · 문서째 · 줄 대상 묶음), 쓰기 · 되돌리기 · 나누기 복사, 해시가 바뀌는 것 · 안 바뀌는 것, Excel 칸,
  비교 계산(숫자 · 맥락), Pick list, 작업 차례 · `ahead`, 응답 읽기 · 숫자 판정 · 사유 언어, 마이그레이션(CHECK · 있던 문구의 `listed`).
- frontend: 순수 모델 시험, 글쇠 표 · 설명서 대조, 바뀐 화면 스모크(`assign:` · `admin:` · `export:`).
- AI 글의 품질은 로컬에서 합성 자료로 배선만 본다 — :4444에서 사내 모델로 사용자가 본다.

## 부록 A. 프롬프트

`app/sop/ai/change_summary_prompt.py`가 단일 소스다(실험 v3에서 시작, 판 번호 `PROMPT_VERSION`).
