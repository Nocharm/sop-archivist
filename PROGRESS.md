# Progress

프로젝트 진행 현황 로그. 커밋 직전 갱신한다 (`rules/common/git.md` 규칙). v2.0.69(2026-12-06 정식 업데이트)까지의 항목은 [`docs/history/PROGRESS-archive.md`](docs/history/PROGRESS-archive.md)에 있다 — 이 파일이 크기 상한을 넘으면 최근 릴리스까지의 항목을 거기로 옮긴다(`docs/deploy/release.md` "문서 정리").


## 2026-12-07 — As-is 문단 미리보기는 바닥 시트 탭(v2.2.1)

- v2.2.0에서 물음의 보기에 시트 탭이 없어 Preview As-is 판에 넣었다가, 사용자 답으로 시트 탭에 옮김: `A`는 M과 같은 여닫기(상태 기계의 `match` · `paragraphs` 한 갈래), 받기는 커서 문서의 문단 Excel. Preview 판의 `A` · 받기 단추 · 받기 도우미 파일은 v2.1.3 그대로 되돌림.

## 2026-12-07 — 배정 화면 사용성 묶음(v2.2.0, main에서 바로)

- 사용자 요청 일곱(To-be 고름 풀기 · O/Shift+O · 줄 두 번 누르기와 깜빡임 · Esc 찾기 비우기 · Del · As-is 판 받기와 A · 다시 누르기 접기와 그림자). 답: As-is "미리보기"는 Preview의 As-is 판, 줄은 차례로 두 번(골라 둔 줄의 두 번 누르기만 Preview), 그림자는 두 Tree 다.
- To-be 고름은 고른 때의 묶음이 고름 밖으로 갈 때만 푼다 — 전의 결정 "Shift+J로 넓혀도 고른 섹션으로 Enter"를 지키려고(같은 묶음의 줄을 골라도 남는다). 펼칠 것 없음은 서버 머리 글과 같은 줄(보이는 첫 글 줄) 말고 줄 · 표 머리 줄이 없을 때(`lines-open.hasGroupLinesBelow`), To-be는 `n_lines` 0. 깜빡임은 누르기 처리 안의 Web Animations라 이펙트 예산 그대로.

- 공유 러너에서 `-n auto` 부하와 느린 CPU로 규모 시험 넷(asis · exact_match · recommend · unchanged)이 벽시계 예산을 넘었다. CI만 slow를 직렬로 · 예산 2배(`PERF_BUDGET_SCALE`), 로컬은 제품 예산 그대로(직렬 8개 통과 확인). 사용자 요청(12-07)으로 예산을 CI에서만 넓힘.

## 2026-12-07 — 기반 스모크 "부여 없는 직원"

- v2 시드가 qa.member에게 `bundle.create`를 직접 줘 "No grants" 찾기 검사가 v2.0.69부터 멈춰 있었다 — 부서로만 받는 qa.lead로 찾게 고침(상속 검사는 qa.member 그대로).

## 2026-12-07 — 바닥 시트 As-is 문단 탭 · 문단 Excel 숨긴 열

- 시트 짓기는 파일과 같은 `build_paragraph_sheet` 하나(열 고르기 · 잡음 줄 빼기 인자, 행 meta에 묶음 · `find_shared_cols`), 응답 꼴은 Export와 같게 하려고 `PreviewSheetOut`/`build_preview_sheet`를 `sheet_model`로 옮김(들여쓰기 `indents` 더함). 탭은 글쇠 없이 시작, 그 탭의 Space는 Result preview로. 극단 자료(7,000줄) 확인은 폴리싱 때.

## 2026-12-07 — 시트 미리보기 같은 값 흐리기

- 윗칸과 같은 칸 판정을 `sheet_model.find_shared_cols` 하나로 빼(결과 시트 규칙 그대로 — 빈 칸끼리도 같음으로 둠, 회귀 없음) 문단 시트(다음 스텝)가 함께 쓰게. 화면은 글 `#6B7076`(흰 종이 4.99:1 — #9AA0A6은 대비 감사 기준 4.5에 걸려 쓰지 않음) · 위 선 `#E8EAED`, 고른 행은 글 진하게.

## 2026-12-07 — To-be Preview 위치 — 제 글 없는 조항 마디

- SOP-00088 6장처럼 조항 문장이 제목인 마디(윗마디도 줄 없음)는 places에서 빠져 Preview가 맨 위로 갔다. 스키마 없이 읽을 때: 닻(그 언어의 제 줄이 있는 마디, 대체 자리는 닻 아님) 사이 구간에서 같은 블록 먼저 · 품은 블록 다음, 출력 언어 → 다른 언어 닻 → 아래 첫 줄 → 윗마디 첫 자리. 라벨은 구간 맞춤에 쓰지 않음(`6.1` ⊂ `6.10`). 실문서는 이 맥에 없어 합성 시험으로만 — 개발 스택에서 6.2 · 6.7.4 확인 남음.

## 2026-12-07 — 사용자 메뉴 배치 하위 메뉴

- `4b148b5a`의 긴 메뉴 굴리기(`overflow-y: auto` → x도 auto)가 바깥에 붙는 하위 메뉴를 잘랐다. 하위 메뉴를 품은 메뉴만 `Menu scroll={false}`(`data-scroll="off"`)로 굴리지 않게 — 긴 메뉴의 고침은 그대로. 스모크는 click이 상자를 굴려 누르므로 하위 메뉴 가운데 hit test로 본다.
