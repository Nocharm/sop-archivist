# To-be 구조 바로잡기 설계 (2026-12-06)

> 상태: **확정 — 구현 중**(사용자 "우선 추천안으로 구현 진행하자" 2026-12-06: Q1은 앞 섹션으로 옮김 + 확인 창, Q2는 넷으로 시작). 사용자 결정(2026-12-06): "투비 문장 … 구조가 제대로 읽히지 않은 것만 수정하는 걸로 범위를 좁혀서", "문단 단위는 다시 버전 1으로 회귀하는 것 같으니 조심스럽게", "원본을 다시 고쳐 올리는 걸 할 필요 없는 게 포인트". 결정 페이지(2026-12-06 To-be 문단 단위)에 찍힌 답은 무시한다.
> 제품 명세 `2026-12-03-sop-mapping-v2-design.md`의 원칙(G9 사람의 저장만 · G15 판정 한 곳 · N16 As-is 손질)을 따른다.

## 1. 목적과 범위

To-be 문서의 **섹션 경계 · 섹션 머리**가 잘못 읽혔을 때, 원본을 고쳐 다시 올리지 않고 Assign 화면에서 바로잡는다. 매핑 단위는 지금처럼 **섹션**이다.

| 한다 | 하지 않는다 |
|---|---|
| ① 경계 옮기기 — 섹션 맨 앞(끝) 줄을 앞(뒤) 섹션으로 | 문단(줄) 단위 매핑 · 기계 글자(N15) |
| ② 새 섹션 시작 — 줄 하나를 섹션 머리로 올림 | 섹션 안 줄 순서 바꾸기 |
| ③ 앞 섹션에 합치기 — 잘못 잡힌 섹션을 줄로 내림 | 줄 나누기 · 붙이기 |
| ④ 번호 · 제목 고치기 | 문서를 넘는 옮기기 · SOP 조항 아래 문단을 마디로 |
| 되돌리기(문서마다 마지막 고침부터) | WI 줄 마디(A · B) 따로 고치기 — 부모 섹션을 따라 움직인다 |
| | 두 언어 세트 함께 고치기 — 고침은 묶음 출력 언어 줄에만 닿고 다른 언어 세트의 경계 · 제목은 그대로다(의도된 한계: 결과 Excel이 한 언어라 다른 세트는 쓰이지 않는다) |

**불변식**: 문서 안 줄 차례(`tobe_lines.order_index`)는 바뀌지 않는다 — 모든 고침은 차례 위에 놓인 "어디서 섹션이 끊기나"만 바꾼다. 그래서 ①은 경계에 닿은 줄만, ②는 그 줄부터 섹션 끝까지를 새 섹션으로, ③은 바로 앞 형제 섹션으로만 간다.

## 2. 매핑과의 관계

- ①·②·④: 매핑 대상(섹션 마디 id)이 그대로라 매핑은 건드리지 않는다. ②에서 매핑은 원래 섹션(앞쪽 절반)에 남는다.
- ③ 합치기: **[결정 필요 Q1]** 추천은 As-is 손질(N16 `_move_group_mappings`)과 같은 꼴 — 합쳐지는 섹션의 매핑을 받아 주는 앞 섹션으로 옮기고, 매핑이 옮겨지면 `confirm` 없이는 쓰지 않는다(확인 창에 묶음 수). 되돌리면 원래 섹션으로 돌아온다. 그 섹션의 글이 앞 섹션 안에 그대로 있으므로 옮긴 매핑은 뜻이 맞다.
  - 다른 길: (b) 매핑이 걸린 섹션은 합치기를 막는다 · (c) 매핑은 그대로 두고 그 묶음을 "Target removed(합쳐짐)"으로 할 일로 돌린다.
- 같은 대상에 이미 매핑이 있으면(묶음이 두 섹션 모두에 보내져 있으면) 하나로 합친다 — origin은 앞 섹션 것을 남긴다.
- "바뀌지 않음" · 추천 · AI 순위는 읽을 때 계산하므로 고친 구조를 그대로 따른다. Excel Step No.는 고친 번호(④)와 고친 섹션으로 나온다.

## 3. 자료 (Alembic — 더하기만)

- 새 표 `tobe_edits` — `asis_edits`와 같은 꼴: `id`(sqlite_autoincrement) · `document_id` FK CASCADE · `actor` · `created_at` · `op` CHECK(`TOBE_EDIT_OPS` = `move_lines` · `promote` · `demote` · `relabel`) · `payload` JSON(줄 · 마디 id와 바꾸기 전 · 뒤 값, 옮긴 매핑 id — **원문 글 없음**).
- `tobe_nodes`에 열 하나 `retired_edit_id`(nullable, 그 마디를 합쳐 없앤 고침) — ③은 마디 행을 지우지 않는다(매핑 FK가 CASCADE라 지우면 매핑이 함께 사라지고, 되돌리기가 같은 id를 되살려야 한다). ②가 만드는 마디는 새 행(되돌리면 `retired_edit_id`로 숨기지 않고 지운다 — 그 마디에 걸린 매핑이 없을 때만, 있으면 되돌리기도 확인을 받아 앞 섹션으로 옮긴다).
- 기존 행은 지우거나 바꾸지 않는다(리비전이 데이터를 건드리지 않음). `TobeNode` 주석 "한 번 만들고 고치지 않는다"는 "`tobe_edit.py`만 고친다"로 바뀐다.

## 4. 서버 — 한 길 `app/sop/tobe_edit.py`

`asis_edit.py`와 같은 틀: `begin_edit`(묶음 잠금 → 문서가 이 묶음의 To-be인지 → 그 문서의 마지막 고침 id 대조 → revision 대조) → op 함수 → `finish_edit`(매핑 옮기기 → `tobe_edits` 한 줄 + `bundle_events` 한 줄 → revision 올림 → `examples.refresh_*`). 확인이 필요한데 `confirm`이 없으면 `applied: false`와 옮겨질 묶음 수를 돌려주고 트랜잭션을 물린다.

| op | 바뀌는 것 |
|---|---|
| `move_lines` | `tobe_lines.node_id`(경계에 닿은 줄들) |
| `promote` | 새 `tobe_nodes` 행(같은 부모 · 같은 level · `is_section`, label · 번호는 그 줄 머리 번호에서 읽거나 사람이 넣음, `order_index`는 그 줄 자리), 그 줄부터 섹션 끝까지 줄 · 아랫마디(WI A · B)의 `node_id` · `parent_id`, 그 줄 `kind` → `heading` |
| `demote` | 줄 · 아랫마디를 앞 형제 섹션으로, 마디 `retired_edit_id`, 매핑 옮기기 |
| `relabel` | `label` · `number_parts` · `title_ko` · `title_en`(`path`는 그대로 — 문서 안 열쇠) |

- 같은 `path` 규칙: 새 마디 path는 `<부모 path>/edit:<edit id>`처럼 겹치지 않게(화면 · Excel은 path를 보이지 않는다).
- **숨긴 마디를 걸러야 하는 읽기**(grep `TobeNode` — 지금 목록): `tobe.list_bundle_tobe` · `load_tobe_places` · `recommend._load_nodes_in_order` · `export.load_snapshot` · `icons` · `examples` · `mappings`(저장 대상 확인 — 숨긴 마디로는 보내지 못함). 걸러 읽기는 함수 하나(`tobe.select_live_nodes` 같은)로 모아 G15를 지킨다 — `test_invariants`에 "TobeNode를 읽는 곳은 그 함수를 거친다" 소스 검사.
- 추천 색인 캐시 열쇠(`recommend._read_tobe_hash`)는 지금 문서 · 추출 id만 본다 → 그 묶음의 마지막 `tobe_edits.id`를 더한다(고치면 색인을 다시 짓는다).
- API: `POST /api/bundles/{id}/tobe/edits` `{document_id, op, …, base_edit_id, revision, confirm?}` · `POST /api/bundles/{id}/tobe/undo` `{document_id, base_edit_id, revision}`. 역할은 As-is 손질과 같게(owner · editor). 업무 규칙 거절 코드(경계가 아님 · 앞 섹션 없음 · 판이 어긋남)는 `rule.<code>` en · ko를 같은 커밋에.

## 5. 화면 — Assign To-be Tree

- 섹션 줄 끝 ⋯ 메뉴: **번호 · 제목 고치기**(작은 입력 상자) · **앞 섹션에 합치기**(앞 형제 섹션이 없으면 흐림).
- 섹션을 펼친 줄 끝 ⋯ 메뉴: **여기서 새 섹션 시작**(첫 줄에서는 흐림) · **앞 섹션으로 보내기**(첫 줄일 때만) · **뒤 섹션으로 보내기**(끝 줄일 때만).
- 고친 섹션에는 작은 "고침" 표시(호버 툴팁에 누가 · 언제 · 무엇). 문서 머리 ⋯에 **마지막 구조 고침 되돌리기**(As-is 손질 되돌리기와 같은 자리 · 같은 말씨). 매핑의 Ctrl+Z와는 따로다 — Ctrl+Z는 지금처럼 매핑만.
- 합치기가 매핑을 옮기면 확인 창("이 섹션에 보낸 묶음 n개가 앞 섹션 6.1.1로 옮겨집니다").
- 판정(경계인가 · 앞 섹션이 있나)은 서버가 `/tobe` 응답에 실어 보낸다(마디마다 `can_demote`, 줄마다 `edge: first|last|null`) — 화면 사본 없음.
- 설명서 To-be Tree 절에 한 단락 + 메뉴 그림은 정식 업데이트 때.

## 6. 스텝 (모음 브랜치 `feat/tobe-edit`)

1. `feat/tobe-edit-1-server` — Alembic(`tobe_edits` · `retired_edit_id`) · `tobe_edit.py` 넷 + 되돌리기 · API · 숨긴 마디 걸러 읽기 · 추천 캐시 열쇠 · pytest(넷 × 되돌리기 · 매핑 옮기기 confirm · 판 어긋남 · 숨긴 마디로 저장 거절 · Excel Step No.). 화면이 없어 혼자 dev에 올리지 않는다.
2. `feat/tobe-edit-2-menu` — To-be Tree ⋯ 메뉴 · 확인 창 · "고침" 표시 · 되돌리기 · i18n · 설명서 · 스모크 단계(합성 묶음에서 새 섹션 시작 → 칩 · Step No. → 되돌리기).
3. 모음 → `dev`(시험 + Assign 스모크). 운영 DB에 닿는 리비전이지만 더하기만이라 기존 행은 그대로 — CHANGELOG 배포 메모에 적는다.

## 7. 사용자 확인 — 답(2026-12-06): 추천안대로

- **Q1** 합치기 때 매핑: 앞 섹션으로 옮김(확인 창, 추천) / 막기 / Target removed로 할 일로.
- **Q2** 네 가지(경계 옮기기 · 새 섹션 · 합치기 · 번호 제목)로 충분한가 — 빠진 "잘못 읽힘" 꼴이 있으면 실제 문서의 예를 받아 더한다.

가정(되돌릴 수 있음): 역할은 As-is 손질과 같다 · 되돌리기는 문서마다 한 줄씩 · 새 섹션 번호는 그 줄 머리 번호를 읽어 채우고 없으면 사람이 넣는다.
