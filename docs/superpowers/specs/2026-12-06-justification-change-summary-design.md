# Justification · Change summary 다시 나누기 설계 (2026-12-06)

> 상태: **확정 — 구현 중**. 사용자 결정(2026-12-06, 대화): 명세 U7 · D11(묶음 사유를 모든 행에 + 줄마다 덧붙임)과 지금의 사람이 쓰는 Change summary를 바꾼다.
> - "Change summary는 코드적으로 변경 내용 — Compare의 내용이 들어가는 것", "모든 내용 나오게 하고 삭제는 빨강, 추가는 초록 — 지금 Compare처럼"
> - "Justification은 사람이 작성할 수 있는 사유 — 지금 작성하는 칸을 이용, v1처럼 기존에 쓴 표현을 쉽게 다시 쓸 수 있게", "묶음 단위로 같은 Justification", "링크는 내용 자체로(목록 항목을 가리키지 않는다)", "일괄 변경 때 오름 · 내림차순 고유값 목록으로 비슷한 것을 파악"
> - "묶음(Bundle) 사유는 참고용 — Info에만", 남은 일 "요약 없음"은 "사유 없음"으로.

## 1. 두 칸의 뜻

| | Change summary | Justification |
|---|---|---|
| 누가 | 기계 — 읽을 때 계산, 저장하지 않음(G9 원칙: 기계 값은 읽을 때) | 사람 — 저장 |
| 무엇 | 그 행 As-is 글과 보낸 To-be 섹션 글의 줄 맞추기(바뀌지 않음 N10 · Compare가 쓰는 같은 함수) 결과 전체. 같은 부분은 그대로, 빠진 글은 빨강 취소선, 더한 글은 초록 | 사유 한 문장(자유 글) |
| 바뀌지 않음 | 빈칸(지금 규칙 U4 그대로) | 사람이 쓴 대로(보통 비움) |
| 단위 | 행마다(행이 덮는 줄들의 대상 섹션) | 묶음 매핑 행에 쓰고 그 묶음의 줄은 물려받음. 줄만 따로 보낸 행은 따로 쓸 수 있음 |
| Deleted · N/A | 빈칸 | 사람이 쓴 대로 |

- 묶음 사유(`bundles.default_justification`)는 묶음 정보 · Excel Info 시트에만 — 행에는 넣지 않는다.
- 자료: 사람 Justification은 지금 `mappings.justification_extra` 칸을 그대로 쓴다(뜻만 "덧붙임"→"사유 전체"). `mappings.change_summary`는 더 쓰지 않는다(열은 남김 — Alembic 없음, v2 운영 자료는 아직 없다. 개발 스택 :4444의 사람 요약 값은 화면 · Excel에서 쓰지 않게 됨 — 사용자에게 알림).

## 2. Change summary 계산 (서버 한 곳)

- 함수 하나(예 `unchanged_rules.build_change_segments` 또는 새 `change_summary.py`): 입력 = 그 행의 As-is 줄 글들, 대상 섹션 글(출력 언어) → `[{kind: "same"|"del"|"add", text}]`. 줄 맞추기 · 정규화는 N10/Compare의 것을 재사용(사본 금지). 문단 단위로 맞춘 뒤 바뀐 문단 안은 글자/낱말 단위 차이.
- 같음이면 빈 목록. 여러 섹션으로 보낸 행 · 줄마다 대상이 다른 구간은 지금 Excel 행 짓기(list_run_mappings)의 구간 단위로.
- **실을 To-be 줄(검토 지적 2026-12-06)**: 행의 Change summary는 그 행 As-is 줄과 맺어진 To-be 줄들(같은 글 · 경계 관대로 든 줄 · 내용어가 겹치는 차례 쌍) + 그 맺어진 줄들의 첫~끝 사이에 끼인 짝 없는 To-be 줄(add)만이다. 범위 밖 To-be 줄은 싣지 않는다(N10 "To-be에 더 있는 줄은 따지지 않는다" — 여러 묶음 · 문서째 행 · 갈린 구간이 한 섹션으로 갈 때 남의 글이 실리지 않게). 맺어진 To-be 줄이 하나도 없으면 As-is 줄 전부 del. 경계 관대로 맺은 줄은 낱말 차이보다 먼저 봐 문단만 나뉘었으면 같음, 차례 쌍은 내용어(기능어 · 문장부호를 뺀 낱말) Dice 0.3 이상만 맺는다(마디 제목이 첫 As-is 줄과 맺히지 않게). As-is 줄이 모두 neutral이면 묶음 출력 언어의 To-be 줄과만 견준다. 사람이 바뀜으로 뒤집었는데 기계 조각이 없으면 묶음 언어의 `Revised` · `수정`(옛 D12 문구). "사유 없음"은 Excel 행 단위 — 그 행을 덮는 매핑 행들의 사유를 모은 칸 글이 비었나(칸과 같은 기준).
- **줄여 싣기(사용자 요청 2026-12-06)**: 빠짐 · 더함은 다 싣고, 같음 조각은 바뀐 곳 바로 앞 · 뒤의 낱말(띄어 쓴 덩어리 — 영어 낱말 · 한국어 어절) 2개씩만 남기고 나머지는 같음 조각 안의 `…` 하나(맨 앞 같음은 끝 2낱말, 맨 끝 같음은 첫 2낱말, 두 바뀜 사이는 2+2낱말 이하면 그대로). 생략한 구간의 줄바꿈은 `…`에 묻힌다(문단 여럿을 건너뛰어도 한 번). `change_summary.shorten_segments` 하나 — Excel · 미리보기 · 칸 글이 줄인 조각이다.
- Excel: openpyxl 3.1 `CellRichText` — same 기본, del 빨강 취소선, add 초록. 칸 글 상한(32,767자)을 넘으면 뒤를 자르고 "…" (상한 상수 주석).
- 미리보기 API(시트 보기)는 segments를 함께 보내 화면이 같은 색으로 그린다(화면은 계산하지 않음 — G15).

## 3. Justification 쓰기 · 다시 쓰기 · 일괄 바꾸기

- 배정 화면 오른쪽 입력 칸(지금 "사유 덧붙임"/Change summary 자리)이 Justification 하나. 바뀌지 않음 · 바뀜과 상관없이 쓸 수 있다. 사람 Change summary 입력은 없앤다.
- 다시 쓰기(v1처럼): 입력 칸 아래에 이 묶음에서 쓴 사유 + 사유 목록(`justification_phrases`, 관리 화면 그대로) 중 맞는 것 제안 — 고르면 글이 복사된다(가리키지 않음). 쓴 글은 지금처럼 사유 목록 사용 수에 반영.
- 일괄 바꾸기: 오른쪽 칸 Batch 탭 안에 둘째 갈래 "사유"(첫째는 지금의 "같은 글 보내기"): 이 묶음 행들의 Justification 고유값 목록(값 · 행 수 · 묶음 수), 오름 · 내림차순 정렬과 거름, 값을 고치면 **그 글과 똑같은 행 전부**를 새 글로(한 요청 = revision 하나 = Ctrl+Z 한 번), 빈 값으로 바꾸기 = 지우기.
- API: `GET /api/bundles/{id}/justifications` → `{items: [{text, rows, groups}], revision}` · `POST /api/bundles/{id}/justifications/replace` `{revision, from, to}` → 매핑 쓰기 한 길(`apply_mapping_ops`, 되돌리기 한 번). 판정(같은 글인가)은 서버 — 앞뒤 공백만 무시(글자 그대로 비교, 가정).

## 4. 남은 일 · 거름

- 남은 일 `changedNoSummary` → `changedNoJustification`(바뀐 행인데 Justification이 빈 행). 상단 거름 "요약 없음" → "사유 없음". 같은 판정 함수 하나.
- 칩 "No summary" → "No justification".

## 5. 스텝 (모음 `feat/justification`)

1. `feat/justification-1-server` — §2 계산 · Excel 서식 · 미리보기 segments · Justification 열 = 행의 사유(묶음 사유 빼기) · §3 API 둘 · §4 판정 · 쓰기 API에서 change_summary 받기 없앰(받아도 무시 — 옛 화면 호환, 가정) · pytest.
2. `feat/justification-2-screen` — 입력 칸 Justification + 다시 쓰기 제안 · Change summary 입력 없앰 · 시트 보기 색 · Batch "사유" 갈래 · 거름 · 칩 · i18n · 설명서 · 스모크.
3. 모음 → dev.
