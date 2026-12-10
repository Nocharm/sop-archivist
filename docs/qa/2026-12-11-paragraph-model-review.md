# 한 문단 모델 검토 결과 (2026-12-11)

범위: 한 문단 모델 계획 `4b50ab4d`부터 `origin/dev` `707ece42`(v2.3.52)까지 105커밋. opus 검토 넷(backend 문단 핵심 · backend 매핑/출력 · frontend 배정 화면 · 마지막 두 묶음 게이트/경합)이 코드를 읽어 확인한 것만 — 줄 번호는 `707ece42` 기준. 고친 항목은 이 표에서 지우고, 다 고치면 이 문서를 지운다.

## 중요 (잘못된 매핑 · 엉뚱한 되돌리기)

| # | 어디 | 무엇이 잘못되나 | 고치는 방향 |
|---|---|---|---|
| G1 | `backend/app/sop/object_send.py` `_swap_sources` · `apply_object_send` | 게이트 보내기가 범위 안 줄의 **줄 자신의 매핑 행을 남긴다** — 표 칸 줄 L이 전에 T1로 따로 보내졌으면, 표 전체를 T2로 보낸 뒤에도 L은 T1(`resolve_targets`는 줄 행 먼저). 오브젝트는 split, Excel의 L 행은 T1. v2.3.50까지는 줄 단위 set이 L을 바꿨으니 퇴행(검토 둘이 같이 짚음, 시험으로 재현) | set · Deleted면 같은 저장에서 범위 줄의 줄 행도 지운다(되돌리기 한 번 유지) — 또는 그런 줄이 있으면 창에 알림 |
| G2 | `frontend/src/components/assign/assign-board.tsx:786` (`send` 첫 `to.length === 0`) | **As-is 그림만 고르면 게이트가 열리지 않는다** — 보내기 출발(`listPickSources`)이 내용 줄만이라 `to=[]`, 게이트 묻기 전에 "출발 없음"으로 끝. 아래 두 번째 검사(:802)는 죽은 코드. To-be 그림은 됨(두 쪽 같게 어긋남) | 첫 검사를 게이트 묻기 뒤로 |
| G3 | `assign-board.tsx:798-800` · `:833` · `handleObjectsResult` | 표 줄이 섞인 보내기는 게이트가 아니어도 `send()`가 false — **다음 미배정으로 안 넘어가고**, 묻는 동안 사유 칸이 안 비워져 다른 보내기에 같은 사유가 실리고, 늦게 온 enqueue가 그 뒤 보내기보다 뒤에 서고 `setExtraDraft("")`가 그새 쓴 글을 지운다. 게이트 성공 뒤 지금 고른 줄도 지움 | 묻기 전에 사유 · 명령을 확정해 두고, 게이트 아님이면 기존 흐름(넘어가기) 그대로 — 또는 묻는 동안 쓰기 줄을 잠근다 |
| F1 | `frontend/src/lib/use-assign-queue.ts:116-121` | 아무것도 안 바뀐 문단 조작(`applied: true, edit_id: null` — 예: Shift+H 빠르게 두 번)도 되돌리기 차례에 쌓여, 다음 Ctrl+Z가 **그 문서의 앞선 진짜 조작을 되돌린다**(그 사이 매핑 저장 대신). 제목 대체 `edits: 2`가 둘째를 안 썼을 때 · 같은 이름 rename도 같은 꼴일 수 있음(미확인) | `edit_id == null`이면 쌓지 않기, 서버 `edits`를 실제 쓴 기록 수로 |
| F2 | `assign-board.tsx:970` | 숨기기 알림의 **Undo가 숨기기가 아니라 마지막 쓰기를 되돌린다** — 숨긴 뒤 10초 안에 Enter로 보내고 Undo를 누르면 새 매핑이 지워지고 숨김 · 지운 매핑은 그대로 | Undo를 그 숨기기가 아직 차례 맨 위일 때만 켜거나, 아니면 알림을 닫기 |
| F3 | `assign-board.tsx:887` `readKeySubject` · `:686-690` · `:722` | To-be 줄을 고른 뒤 As-is로 돌아가 같은 문단을 누르거나 그 문단 줄을 한 번 눌러도 To-be 줄 고름이 남아, **N · Shift+H · F2가 To-be 줄에 쓴다** — Shift+H는 묻지 않고 숨기고 그 줄로 보낸 매핑을 지운다 | As-is를 누르면 To-be 줄 고름도 비우기 · 글쇠 대상은 마지막으로 누른 Tree |
| F4 | `frontend/src/lib/use-assign-data.ts:111` | 남의 쓰기가 끼면 `applyWrite`가 전체 다시 읽기를 기다리지 않고 시작 — 그 뒤 저장 응답이 먼저 오면 **늦게 끝난 다시 읽기가 새 저장을 덮어** 화면이 미배정 · revision 뒤로 → 다음 쓰기 409 | 거절 길(:388-390)처럼 기다리거나, 뒤 쓰기가 오면 그 다시 읽기를 버린다(`latest` 올리기) |
| F5 | `paragraph-model.ts:643` · `use-assign-queue.ts:96` | 다시 들어온 뒤(차례 기억 비어 있음) Ctrl+Z는 매핑 되돌리기 — 게이트 보내기 안의 저장만 되돌려 **오브젝트만 남고**, 그 게이트 되돌리기는 늘 `later_edits` | 서버 `undo_mappings`가 `objects.send` 안 저장이면 거절하거나 게이트 되돌리기로 넘기기 |
| M1 | `backend/app/sop/mappings.py:1064-1078` `_has_lost_references` | 매핑 되돌리기가 대상이 **지금도 이 묶음의 To-be(ready)인지** 안 본다 — "Is this To-be?"에 Move로 답해 문서가 As-is가 된 뒤(id 그대로) Ctrl+Z면 As-is 문단을 대상으로 되살린다(진행 수 · Excel 빈 칸 · 바뀌지 않음 비교가 As-is 글) | 저장 검사(`_check_target_paragraphs` · `_check_target_lines`)와 같은 조건(side tobe · ready · bundle) |

## 작은 것

- F6 `use-assign-data.ts:71-84` `reloadSide`: 한 쪽만 다시 읽고 매핑 revision을 그대로 받아, 그 사이 남이 다른 쪽을 고쳤으면 그 쪽 Tree · 메뉴 `can_*`가 낡은 채(409가 안 남).
- F7 `use-assign-queue.ts:144-154`: 매핑 되돌리기가 커밋됐는데 응답이 실패(5xx · 시간 초과)하면 Retry → 409 → 다시 읽기 → 되돌리기 다시 보냄 = 두 번 되돌림.
- G4 `handleObjectsResult`(:844): 게이트 보내기는 revision이 2 이상 올라 한 쪽 다시 읽기가 늘 전체 읽기 — 맞지만 무겁다.
- G5 `object_send.py:244`: 남이 그 문서를 뒤에 고쳤을 때도 `later_edits`("내가 뒤에 고쳤다") — `other_editor`가 맞다.
- G6 `object-gate-dialog.tsx:55`: Send 단추가 `<form>` 밖이라 이름 칸이 둘일 때 Enter로 보내지지 않는다(설계는 Enter = Send).
- `rule.line_not_editable.kind` 세부 문구 없음(일반 문구로 떨어짐).

## 깨끗하다고 본 것

문단 조작 넷 · 제목 대체 · 숨기기/보이기 · 나누기 · 붙이기 · 표 읽기 · 오브젝트 만들기/풀기/이름과 그 되돌리기(시험으로 여러 차례 되돌려 원래 줄과 같음), 0016~0019 리비전(postgres 외래 키 CASCADE · CHECK 이름 · 0019 내리기 거절 — postgres로 돌려 보지는 못함), 줄 대상 물려받기 · Excel 행 묶기 · 바뀌지 않음 · 추천 색인 무효화, 새 라우트 권한, i18n 키(en/ko), v2.3.52 다시 읽기.
