# 표 · 그림 게이트 — 고르고 보내면 오브젝트로 올려 바로 매핑 (2026-12-10)

> 상태: 설계 — 사용자 결정(결정판 아티팩트 `3776673c-…` db `answers`, 2026-12-10, 메모리 table-figure-gate)을 받아 씀. 기준 코드 dev v2.3.50(d9062008).
> 앞 설계: [`2026-12-10-table-figure-object-design.md`](2026-12-10-table-figure-object-design.md)(오브젝트 · `make_object`), [`2026-12-10-line-target-mapping-design.md`](2026-12-10-line-target-mapping-design.md)(줄 대상 · 오브젝트 시작 줄 고르기).

## 1. 왜

표 · 그림을 오브젝트로 보내려면 지금은 두 번 일한다 — 줄 ⋯ 메뉴(또는 Shift+N)로 오브젝트를 만들고, 그 오브젝트를 다시 골라 보낸다. 표 = 문단이 되었으니 표 · 그림도 하위 문단처럼 **고르고 보내면** 그 자리에서 이름만 받아 오브젝트로 올리고 바로 매핑한다.

## 2. 정한 것 (사용자 2026-12-10, 다시 묻지 않는다)

| 코드 | 결정 |
|---|---|
| G-trigger | 보낼 때(Enter · Also to… · 추천 카드 · Deleted) 이름 창이 열린다 |
| G-undo | Ctrl+Z 한 번 = 오브젝트 만들기 + 매핑. 서버의 묶음 조작 하나로 쓴다. 창을 취소하면 아무것도 바뀌지 않는다 |
| G-one-side | 한쪽만 표 · 그림이면 그쪽만 올린다(이름 칸 하나) |
| G-refused | 올릴 수 없는 표(`find_object_range` 거절 — `includes_opening` · `frame_table` · `spans_paragraphs` · `whole_paragraph`)는 창 없이 지금처럼 줄로 보내고 알림 한 줄 |
| G-scope | 표 안 행 일부는 지금 줄 단위 그대로 — 게이트는 **표 머리(v2.3.50 `onPickLines`)로 표 전체를 고른 때**와 **그림 줄을 고른 때**만 |
| G-both | 두 쪽 다 표 · 그림이면 이름 칸 둘 + "같은 이름" 체크(기본 켬) |
| G-prefix | 접두어는 그 쪽 문서 언어(표 · 그림 · Table · Figure) |
| G-number | 번호는 캡션 번호(`suggest_object_name`), 없으면 접두어만 |
| G-recent | 최근 캡션 2개 = 이 묶음의 같은 종류 오브젝트 최근 2개, 누르면 이름 칸을 채운다 |
| G-dup | 같은 이름 허용(경고 없음) |
| G-figure | 그림도 같은 게이트 |
| G15 | 게이트가 열릴지 · 거절 사유 · 이름 미리 채움 · 최근 2개는 서버가 계산해 보낸다. 두 쪽 손질 도구는 함께 |

**표 안의 표 — 정함(사용자 결정 2026-12-10 "재귀는 빼는 걸로")**: 상자 · 범위는 바깥 표(root) 하나다 — 안쪽 표 줄도 바깥 상자에 들고, 머리 고르기는 바깥 표 전체를 고른다. 오브젝트 안에서는 `already_object`. 안쪽 표를 따로 오브젝트로 올리지 않는다(더 할 코드 없음). **→ 2026-12-11 뼈대 규칙으로 바뀜**([설계](2026-12-11-table-skeleton-boxes-design.md)) — 바깥이 뼈대 표(문단을 넘거나 여는 표)면 안쪽 내용 표가 제 상자를 갖고 따로 올라간다.

## 3. 방법

- **고름 — 보내기 길에 서버 판정 하나 + 묶음 쓰기 하나**: 화면은 보낼 때 고른 줄을 서버에 물어(`POST /object-gate`) 쪽마다 `object` · `refused` · 없음을 받고, 이름 창에서 Create를 누르면 **보내기 명령에 오브젝트 몫을 실은 쓰기 하나**(`POST /object-sends`)를 보낸다. 서버가 한 트랜잭션에서 `make_object`(쪽마다 — 지금 조작 길 그대로) → 보내기의 줄 출발 · 줄 대상을 새 오브젝트 문단으로 바꿔 → 매핑 저장(`apply_mapping_ops`의 몸)을 하고, 셋을 묶는 `bundle_events` 한 줄(`objects.send`)을 남긴다. 되돌리기는 그 한 줄을 찾아 매핑 → 조작(뒤에서부터)을 거꾸로 한다.
- 버림 — 화면이 명령 셋(조작 · 조작 · 저장)을 줄 세우고 Ctrl+Z 차례 기억만 한 칸으로 묶기: 새 오브젝트 문단 id를 저장 전에 알 수 없고(응답을 기다려 다시 짓기), 가운데서 실패하면 반쪽이 남는다(G-undo "취소면 아무것도 안 바뀜"과 어긋남).
- 버림 — 판정을 화면에서(고른 줄 = 표 상자 줄 전부인지 화면이 셈): G15 위반. 화면은 서버 값(`line.object`)이 있는 줄을 골랐을 때만 묻는다(아래 4.1 — 묻기 거름일 뿐, 판정은 서버).

## 4. 동작

### 4.1 게이트 판정 (서버 한 곳 — `paragraph_edit.read_object_pick`, 순수)

- 입력: 한 쪽에서 고른 줄 id들. 한 문단 안의 줄이어야 한다(아니면 없음 — 지금처럼 줄로).
- 몸(body): 고른 줄 가운데 오브젝트 시작 줄(`read_object_kind` — 표 자리 · 표 줄 · 표 밖 그림 · 그 캡션)이 가리키는 표(바깥 표 root) 또는 그림.
  - **표**: 고른 줄이 **그 문단 안의 그 바깥 표 줄 가운데 보이는 · 고를 수 있는 줄을 모두** 품고(머리 고르기와 같은 집합 — 화면 `pickIds`), 그 밖의 줄은 그 표에 붙은 캡션뿐이면 게이트. 행 일부만이면 없음(G-scope).
  - **그림**: 고른 줄이 그 그림 줄을 품고, 그 밖의 줄은 그 그림에 붙은 캡션뿐이면 게이트. 캡션만 고르면 없음.
- 게이트면 그 몸의 시작 줄로 `find_object_range`(메뉴 · 쓰기와 같은 함수) — 범위면 `object`, 거절 사유면 `refused`(G-refused). 단 `already_object` · `not_object_start`는 없음(이미 오브젝트 안 — 알림 없이 지금처럼).
- 표가 두 문단에 걸치면(`spans_paragraphs`) 머리 고르기는 이 문단 조각만 고르므로, "그 문단 안의 줄"로 세어 게이트가 되고 `refused` 알림이 뜬다.

### 4.2 이름 미리 채움 · 최근 2개 (서버)

- `suggest_object_name(captions, kind, prefix_lang)` 하나로 바꾼다(지금 Shift+N 이름 창도 같은 함수 — 두 길이 같은 이름을 낸다): 접두어는 **그 쪽 문서 언어** — `documents.lang_layout`이 `ko_only`면 `표` · `그림`, `en_only`면 `Table` · `Figure`, 두 언어 문서 · 모름은 묶음 출력 언어. 번호는 캡션 머리 번호(접두어 언어 캡션 → 다른 언어 캡션), 없으면 접두어만(`Table`). 지금처럼 빈 글을 내지 않는다.
- 최근 2개: 이 묶음(두 쪽 모두)의 같은 종류(`label_kind`) 오브젝트 문단 이름을 새것부터(문단 id 내림) 겹치지 않게 둘. 미리 채운 이름과 같은 것은 뺀다.

### 4.3 읽기 API — `POST /bundles/{id}/object-gate`

- 입력 `{ asis_line_ids: number[], tobe_line_ids: number[] }`(각 1~2,000, 없으면 빈 목록). 쓰지 않는다(revision 없음). 남의 줄은 404 `line_not_found`.
- 응답 `{ asis: ObjectGate | null, tobe: ObjectGate | null }`,
  `ObjectGate = { state: "object" | "refused", kind: "table" | "figure", start_line_id, refusal: string | null, name, recent: string[], n_lines, n_captions, host_label, n_uninherited }` — `refused`면 이름 · 수는 비어 있다. 수의 뜻은 지금 `object-preview`와 같다(`load_object_preview`를 이 판정 위로 옮겨 함께 쓴다).
- 화면은 보낼 때 **어느 쪽이든 고른 줄에 `line.object`가 있는 줄이 있을 때만** 부른다 — 없으면 지금 보내기 그대로(묻는 왕복 없음).

### 4.4 쓰기 API — `POST /bundles/{id}/object-sends`

- 입력 `{ revision, objects: [{ side, line_ids, name }] (1~2), ops: [SetOp | AddOp] }` — `ops`는 지금 보내기와 같은 꼴(고른 줄 그대로). `name` 1~80자(앞뒤 빈칸 뗌, 빈 이름 422).
- 묶음 잠금 → revision 대조 → 쪽마다 4.1을 다시 판정(`object`가 아니면 422 `object_not_allowed`(reason)) → `make_object`(지금 조작 길 `_apply_make_object` · `_finish` — `structure_edits` 한 줄씩, revision + 1씩) → `ops`의 출발 줄 · 대상 줄 가운데 오브젝트 범위 줄을 **그 오브젝트 문단 하나**로 바꾼다(출발 `{kind: paragraph, id}`, 대상 `{kind: paragraph, id}` — 겹치면 하나) → 매핑 저장 몸(잠금 · 대조 없이, `mappings.save` 한 줄) → `bundle_events` `objects.send` 한 줄 `{edit_ids, save_event_id, schema: 1}`.
- 응답 = 매핑 저장 응답(`MappingWriteOut`) + `objects: [{ side, document_id, paragraph_id }]`. 화면은 그 쪽(들)의 문단과 매핑을 다시 읽는다(문단 조작 뒤와 같다).
- 매핑 저장이 바뀐 것이 없으면(드묾 — 새 문단이라 거의 없다) `save_event_id` null.

### 4.5 되돌리기 — `POST /bundles/{id}/object-sends/undo`

- 입력 `{ revision }`. 부른 사람의 마지막 `objects.send`(되돌리지 않은 것)를 찾는다 — 없으면 409 `nothing_to_undo`.
- 그 `save_event_id`가 부른 사람의 마지막 저장이 아니거나 `edit_ids`가 그 문서의 마지막 조작이 아니면 409 `undo_conflict`(reason `later_edits`) — 화면의 Ctrl+Z 차례 기억은 뒤에서부터라 보통 생기지 않는다(다른 탭 · 다른 사람).
- 매핑 되돌리기 몸(`undo_mappings`) → 조작 되돌리기 몸(`undo_edit`, 뒤 조작부터) → 그 줄에 `undone` 표시. 한 트랜잭션, 거절이면 아무것도 안 바뀐다. 각 몸의 지금 거절(`undo_conflict` mappings 등)이 그대로 난다.
- 화면 차례 기억에 새 칸 `{ kind: "object_send", sides }` — Ctrl+Z가 이 칸이면 이 길, 응답 뒤 그 쪽(들) 문단 · 매핑을 다시 읽는다.

### 4.6 화면 (두 쪽 같은 부품)

- **보내기**(`assign-board` `send`): 묻기 거름(4.3)에 걸리면 `object-gate`를 묻고 —
  - 어느 쪽이든 `object` → **게이트 창**을 연다(보내기는 창 결과를 기다린다, 칩 · 커서는 Create 뒤).
  - `refused`만 → 지금처럼 줄로 보내고 알림 한 줄 "Sent as lines — this table can't become an object: <사유>"(사유 글은 `rule.object_not_allowed.<reason>` 재사용).
  - 없음 → 지금 그대로.
  - 묻기가 실패(끊김)하면 알리고 보내지 않는다(사람이 다시 누른다).
- **게이트 창**(`Modal` sm, 새 부품 `object-gate-dialog.tsx` — 지금 `ObjectNameDialog`의 칸 · 칩을 같이 쓴다): 제목 "Send as table object" / "figure object"(두 쪽이 다르면 "objects"). 쪽마다 이름 칸 한 줄(`As-is` · `To-be` 꼬리표, 범위 한 줄 "This table and 1 caption line"), 그 아래 최근 2개 칩(누르면 마지막으로 포커스된 칸을 채움). 두 쪽 다면 "Same name" 체크(기본 켬 — 켜면 칸 하나, 미리 채움은 To-be 쪽 이름, 끄면 칸 둘 각자 미리 채움). As-is 물려받기 한 줄("No longer follows 6.1.1's targets", 0이면 없음). **Send**(Enter) · Cancel(Esc — 아무것도 안 바뀜).
- 보내기 명령 `object_send`를 같은 쓰기 줄(`use-assign-queue`)에 세운다 — 낙관 칩은 지금 보내기처럼 고른 출발에. 응답 뒤 그 쪽(들) 문단 · 매핑 다시 읽기, 고름은 새 오브젝트 문단으로 옮긴다(As-is 쪽이 오브젝트면 커서 = 오브젝트 문단). 다음 미배정으로 넘어가지 않는다(줄 보내기와 같다).
- i18n en · ko, `data-testid`(`assign-gate` · `assign-gate-name-asis` · `-tobe` · `assign-gate-same` · `assign-gate-recent-<n>` · `assign-gate-send`), 설명서 `#assign` 표 · 그림 절에 한 단락, `assign-keys` 표는 그대로(새 글쇠 없음).

## 5. 시험 · 확인

- backend: `read_object_pick` 표(머리 고르기 집합 = 게이트, 행 일부 = 없음, 표 + 캡션 = 게이트, 캡션만 = 없음, 그림 줄 = 게이트, 두 문단에 걸친 표 = refused, 틀 표 = refused, 오브젝트 안 = 없음), `suggest_object_name`(ko_only 표 · en_only Table · 두 언어 = 출력 언어 · 번호 없음 = 접두어만 · Fig.), 최근 2개(종류 · 차례 · 겹침 · 미리 채움 빼기), `object-sends`(As-is만 · To-be만 · 두 쪽 · Deleted 대상 · Also(add) — 출발 · 대상이 오브젝트 문단, 기록 셋 + `objects.send`), 거절(게이트 아님 422 · revision 409 — 아무것도 안 바뀜), 되돌리기(한 번에 오브젝트 · 매핑 모두, 뒤에 다른 조작이면 409), API 계약 시험, `test_invariants`(새 거절 코드 문구).
- frontend: 게이트 창(칸 하나 · 둘 · Same name 켬/끔 · 최근 칩), 차례 기억 `object_send`, `source-rules`(게이트 판정 사본 없음 — 화면은 `line.object` 있음만 본다), i18n, 설명서 시험.
- 스모크(Assign): As-is 표 머리 고르기 + To-be 문단 → Enter → 게이트 창 → Send → As-is 오브젝트 문단 · 칩 → Ctrl+Z → 오브젝트 · 매핑 모두 사라짐. 시드에 캡션 붙은 표 · 그림이 있는지 보고 없으면 합성 문서에 더한다.

## 6. 스텝

한 문장 일 하나("표 · 그림을 고르고 보내면 이름 창 → 오브젝트 + 매핑")라 **브랜치 하나 `feat/table-figure-gate`**, 커밋 둘(서버 · 화면), 끝에 브랜치 diff 검토 한 번. 시험 · 문서를 뺀 diff가 1,000줄을 넘으면 서버 · 화면 모음으로 나눈다. dev 푸시 때 PATCH 하나(v2.3.5x), `api-contract.md` · `backend.md` · `frontend.md` · `feature-map.md` · 설명서 · CHANGELOG · PROGRESS를 같은 커밋에서. Alembic 없음(`bundle_events.kind`는 CHECK가 없는지 빌더가 확인 — 있으면 `0020` 더하기만).

## 7. 빌더에게 맡김 · 내 판단(말 없으면 된 것)

- 게이트 창의 Same name 켬일 때 미리 채움 = To-be 쪽 이름(Excel의 새 문서 쪽).
- 게이트 뒤에는 다음 미배정으로 넘어가지 않는다.
- `already_object`(오브젝트 안 줄 고름)는 알림 없이 줄로.
- `suggest_object_name`의 "번호 없으면 접두어만"은 Shift+N 이름 창에도 같이 적용(한 함수).
