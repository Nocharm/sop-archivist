# 한 문단 모델 검토 결과 (2026-12-11)

범위: 한 문단 모델 계획 `4b50ab4d`부터 `origin/dev` `707ece42`(v2.3.52)까지 105커밋. opus 검토 넷(backend 문단 핵심 · backend 매핑/출력 · frontend 배정 화면 · 마지막 두 묶음 게이트/경합)이 코드를 읽어 확인한 것만 — 줄 번호는 `707ece42` 기준. 고친 항목은 이 표에서 지우고, 다 고치면 이 문서를 지운다.

## 중요 (잘못된 매핑 · 엉뚱한 되돌리기)

| # | 어디 | 무엇이 잘못되나 | 고치는 방향 |
|---|---|---|---|
| F3 | `assign-board.tsx:887` `readKeySubject` · `:686-690` · `:722` | To-be 줄을 고른 뒤 As-is로 돌아가 같은 문단을 누르거나 그 문단 줄을 한 번 눌러도 To-be 줄 고름이 남아, **N · Shift+H · F2가 To-be 줄에 쓴다** — Shift+H는 묻지 않고 숨기고 그 줄로 보낸 매핑을 지운다 | As-is를 누르면 To-be 줄 고름도 비우기 · 글쇠 대상은 마지막으로 누른 Tree |
| F4 | `frontend/src/lib/use-assign-data.ts:111` | 남의 쓰기가 끼면 `applyWrite`가 전체 다시 읽기를 기다리지 않고 시작 — 그 뒤 저장 응답이 먼저 오면 **늦게 끝난 다시 읽기가 새 저장을 덮어** 화면이 미배정 · revision 뒤로 → 다음 쓰기 409 | 거절 길(:388-390)처럼 기다리거나, 뒤 쓰기가 오면 그 다시 읽기를 버린다(`latest` 올리기) |
| M1 | `backend/app/sop/mappings.py:1064-1078` `_has_lost_references` | 매핑 되돌리기가 대상이 **지금도 이 묶음의 To-be(ready)인지** 안 본다 — "Is this To-be?"에 Move로 답해 문서가 As-is가 된 뒤(id 그대로) Ctrl+Z면 As-is 문단을 대상으로 되살린다(진행 수 · Excel 빈 칸 · 바뀌지 않음 비교가 As-is 글) | 저장 검사(`_check_target_paragraphs` · `_check_target_lines`)와 같은 조건(side tobe · ready · bundle) |

## 작은 것

- F6 `use-assign-data.ts:71-84` `reloadSide`: 한 쪽만 다시 읽고 매핑 revision을 그대로 받아, 그 사이 남이 다른 쪽을 고쳤으면 그 쪽 Tree · 메뉴 `can_*`가 낡은 채(409가 안 남).
- G4 `handleObjectsResult`(:844): 게이트 보내기는 revision이 2 이상 올라 한 쪽 다시 읽기가 늘 전체 읽기 — 맞지만 무겁다.
- `rule.line_not_editable.kind` 세부 문구 없음(일반 문구로 떨어짐).

## 깨끗하다고 본 것

문단 조작 넷 · 제목 대체 · 숨기기/보이기 · 나누기 · 붙이기 · 표 읽기 · 오브젝트 만들기/풀기/이름과 그 되돌리기(시험으로 여러 차례 되돌려 원래 줄과 같음), 0016~0019 리비전(postgres 외래 키 CASCADE · CHECK 이름 · 0019 내리기 거절 — postgres로 돌려 보지는 못함), 줄 대상 물려받기 · Excel 행 묶기 · 바뀌지 않음 · 추천 색인 무효화, 새 라우트 권한, i18n 키(en/ko), v2.3.52 다시 읽기.
