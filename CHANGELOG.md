# Changelog

SOP Archivist 서비스 버전 기록. 단일 소스는 `frontend/package.json` `version`(SemVer)이다. `dev`에 올릴 때마다 번호 하나를 올려(운영에 올린 뒤 첫 푸시는 MINOR, 그다음은 PATCH) 아래 `Unreleased (dev)`에 적고, `dev`→`main` 정식 업데이트 때는 번호를 올리지 않고 그 줄들 위에 `## vX.Y.Z — 날짜` 제목과 배포 메모를 달아 `vX.Y.Z` 태그를 단다 — 개발에서 본 번호가 운영 번호다(`rules/common/git.md` "서비스 버전", v1.5.0까지는 정식 업데이트마다 MINOR를 올리고 줄들을 요약 하나로 모았다). 운영 서버 배포 여부와 날짜도 해당 항목에 적는다.

## Unreleased (dev)

- v2.3.14 — 2026-12-10: Documents: **Re-read** on a ready To-be row builds its section tree again from the stored extraction with the reading rules of now (B1 · B2 · T2 …) — the file is not uploaded again. A window first shows the sections that change side by side (now · after) with the numbers (sections before → after, mappings kept · moved · merged · removed, structure edits removed); sections with the same number keep their id and mappings, a section that goes away hands its mappings to the section its first line now belongs to (removed only when there is nowhere to go — Target removed in Assign), To-be structure edits are removed. Nothing is written when nothing changes. A document read by an extractor before 11 is refused (upload it again). The unchanged check no longer skips WI line-node titles — **WI To-be documents uploaded before v2.3.13 should be re-read once** so their line nodes lose the copied title. `POST /documents/{id}/tobe-reread` — 저장된 추출로 To-be 다시 읽기 (넘김 B4)
- v2.3.13 — 2026-12-09: To-be: a title shows once — a section started at a line (**Start a new section here…**) no longer repeats that line under its title (also left out of its line count, first line, find and the unchanged check; the line is kept and undo brings it back); a part whose title is its label (Document Information, Process Flow) shows the label once; new WI uploads no longer copy a row's text into the line node's title. The photo IMG_1991 case still waits for its document — 제목은 한 번만 (넘김 T2, IMG_1991 몫은 기다림)
- v2.3.12 — 2026-12-09: To-be: a WI's one-copy parts (Document Information, Document Relationships) take the language of their own text (majority, one language for the whole part) instead of the Chapter table next to them — the English Document Information of a WI whose Korean half comes first was tagged Korean. Applies to documents uploaded from now on — WI 문서 정보 · 관계 문서 줄 언어는 제 글로 (넘김 B2)
- v2.3.11 — 2026-12-09: To-be: an SOP paragraph with a Word auto number of two or more parts (6.1.3.2) is a clause in both language halves, whatever its length — before, a body style without a language tail (SOP-00052 `SBL_Text 3`) left only the heading-shape test, so the same sentence was a line in English (over 60 characters) and a section in Korean; the titles of such clauses now count toward the set language so the Korean half stays Korean. Applies to documents uploaded from now on — SOP 깊은 자동 번호 문단은 두 언어 모두 조항 (넘김 B1)
- v2.3.10 — 2026-12-09: Assign: a group whose heading line is the only cell of a table keeps that table's head row when it opens, so pressing it still takes the Preview to the table (v2.3.7 had left the row out with the heading line) — 머리 글 줄이 표 칸이어도 표 머리 줄은 남김 (T1 회귀)
- v2.3.9 — 2026-12-09: Assign: the Preview shows the Word list number of a hidden line (for example the English `6.1.1.1.` paragraph in a Korean bundle) whether or not hidden lines are shown — `/asis` documents carry `hidden_numbers` (place and number of the hidden numbered lines it leaves out); reproduced from the screen photos with a synthetic document — Preview가 숨은 줄 보기와 상관없이 숨은 줄의 자동 번호를 보임 (넘김 N1, 사진 유추 재현)
- v2.3.8 — 2026-12-09: Assign: hidden lines in both Trees no longer carry `KO` · `EN` · `–` tags (only dimmed; the noise tag stays); the As-is line menu's **Language → KO / EN / Neutral** becomes **Hide line** (on a shown line — off, with the reason, on the group's last line in the bundle language: send the group to N/A instead) and **Show line** (on a hidden line); `/asis` lines and `/tobe-nodes/{id}/lines` drop the unread `lang_fallback`, and the unused KO/EN pair suggester and its CSS are gone — 언어 꼬리표 걷기, 언어 메뉴는 숨기기 / 보이기로, 죽은 lang_fallback · 짝 제안 걷기 (넘김 LG)
- v2.3.7 — 2026-12-09: Assign: an open As-is group no longer repeats its title line under the group row — the row shows that line's text whole while open, and **Split here…** for it moves to the group row's ⋯; a line whose title was cut at 200 characters stays in the list; `/asis` groups carry `heading_line_id` (the line the title came from), and find and the Match text use it instead of comparing text — As-is 묶음을 펼쳐도 제목 줄이 한 번만, 그 줄 나누기는 묶음 ⋯ (넘김 T1)
- v2.3.6 — 2026-12-09: Assign: To-be section text breaks where the Word cell breaks (Shift+Enter, several paragraphs in one cell) instead of running together; a cell of nine pieces or more shows six and **+ n more · show all** (never for a line hit by find); a section's first line on cards and in Match is its first piece, with ` …` when more follows — To-be 칸 안 줄바꿈을 원본처럼 꺾고, 아홉 조각 이상 칸은 여섯 조각 + 펼치기, 카드 · Match 첫 줄은 첫 조각 (넘김 A1)
- v2.3.5 — 2026-12-09: Assign: in a bundle with no As-is picked (for example To-be documents only), pressing a To-be section in the Tree now shows it in the Preview's To-be pane instead of an empty pane; sending stays off until an As-is group is picked — As-is 고름이 없을 때 To-be Tree에서 고른 섹션을 Preview가 짚음, 보내기는 막힌 채 (넘김 M)
- v2.3.4 — 2026-12-09: Assign: an open To-be section's text comes in one request with its hidden lines marked, so turning hidden lines on (button or held `H`) shows them at once instead of asking the server for the section again; `/tobe-nodes/{id}/lines` always carries both languages with `hidden` on each line (the `all_langs` query is gone) — To-be 섹션 글을 숨은 줄까지 한 요청에 받아 숨은 줄 보기가 바로 보임 (넘김 L3)
- v2.3.3 — 2026-12-09: Assign: turning hidden lines on or off redraws only the open To-be section texts, not every section row, and holding `H` repaints only the **Hidden lines** button while it fills instead of the whole board — 숨은 줄을 켜고 끌 때 펼친 To-be 글만 다시 그리고, H 차오름은 단추만 다시 그림 (넘김 L2)
- v2.3.2 — 2026-12-09: Assign: the **Hidden lines** button reads only the As-is again instead of the As-is, the To-be tree and the mappings, so both Trees no longer redraw from scratch; turning it off goes back to what was shown before without asking the server (unless an edit came in between), and the button spins while it waits — 숨은 줄 단추는 As-is만 다시 받고, 끌 때는 받기 전 것으로 바로(사이에 손질이 있었으면 As-is만), 받는 동안 단추가 돈다 (넘김 L1)
- v2.3.1 — 2026-12-08: Assign: one **Hidden lines** button left of **Undo** in the top strip shows and hides the hidden lines of both Trees (the As-is head eye button and the To-be head mark are gone — the To-be mark's tooltip showed a raw message key); holding `H` fills that button in about 0.6s and then shows them until it is let go; hidden lines fade in and fade out (off under reduced motion); once a line is picked, one press moves the pick to another line of the same group — 숨은 줄 단추 하나(두 Tree) · H 차오름 0.6초 · 나타남/사라짐 움직임 · 같은 묶음 안 줄은 한 번에 옮겨 감 (사용자 요청 2026-12-08)
- v2.3.0 — 2026-12-08: Assign: `F` keeps the find scope picked last instead of going back to **Both**; `Shift+/` turns the scope Both → As-is → To-be while the find bar has the cursor or a find text (otherwise it still opens Help), and hovering the scope buttons tells the key; holding `H` for a second shows the hidden lines of both Trees until it is let go — As-is as with the eye button (which stays as it was), To-be's open section text with the other language's lines dimmed and tagged `EN` · `KO` — F가 찾을 곳 유지 · 찾는 중 Shift+/ 로 찾을 곳 돌리기 · H 1초 누르고 있는 동안 두 Tree 숨은 줄 보기 (사용자 요청 2026-12-08)

## v2.2.3 — 2026-12-07

- **범위**: v2.2.2 반짝임이 이미 골라진 묶음 줄 위에서는 거의 보이지 않던 것(사용자 2026-12-07 — 위가 선택되어 있어도 나와야 한다). `main`에서 바로.
- **배포 메모**: Alembic · API · env · 의존성 변경 없음. v2.2.0~v2.2.2를 운영에 올리지 않았으면 이 번호로 바로 올린다.
- **검증과 한계**: vitest · `npm run build` 경고 0, 브라우저에서 묶음을 고른 채 · 다른 줄을 고른 채 두 경우 모두 반짝임을 색으로 잼.

- v2.2.3 — 2026-12-07: Assign: the group row's flash on a line's first press is strong enough to see on a group already picked — a deeper tint and an accent ring for a moment — 이미 골라진 묶음 줄에서도 보이게 반짝임을 진하게 + 테

## v2.2.2 — 2026-12-07

- **범위**: 묶음 안 줄 첫 누르기가 화면이 멈춘 것처럼 보이던 것(사용자 2026-12-07 — 아래를 눌렀는데 위가 잡혀 클릭 오류로 보임). `main`에서 바로.
- **배포 메모**: Alembic · API · env · 의존성 변경 없음. v2.2.0 · v2.2.1을 운영에 올리지 않았으면 이 번호로 바로 올린다.
- **검증과 한계**: vitest · lint · tsc · `npm run build` 경고 0, assign 스모크(아래 줄).

- v2.2.2 — 2026-12-07: Assign: the first press on a line inside a group now shows itself — the pressed line and the group row above flash once together, and the line keeps a dashed outline with "Click again to pick only this line" until the second press (replaces v2.2.0's chip blink, which showed only for inherited lines) — 줄 첫 누르기에 누른 줄 · 위 묶음 줄 함께 반짝임, 겨눈 줄 점선 테와 "한 번 더 누르면 이 줄만"

## v2.2.1 — 2026-12-07

- **범위**: v2.2.0의 "As-is 문단 미리보기" 고침 — 바닥 시트의 As-is 문단 탭이었다(사용자 답 2026-12-07). `main`에서 바로.
- **배포 메모**: Alembic · API · env · 의존성 변경 없음. v2.2.0을 운영에 올리지 않았으면 이 번호로 바로 올린다.
- **검증과 한계**: vitest · lint · tsc · `npm run build` 경고 0, assign 스모크(아래 줄).

- v2.2.1 — 2026-12-07: Assign: `A` opens the bottom sheet's As-is paragraphs tab (like `M` for Match) and the tab has a Download Excel button for that document's paragraph Excel; the `A` key and the download button added to the right Preview's As-is pane in v2.2.0 are taken back (the request meant the sheet tab) — 바닥 시트 As-is 문단 탭에 A · 문단 Excel 받기, Preview 쪽은 되돌림 (사용자 답 2026-12-07)

## v2.2.0 — 2026-12-07

- **범위**: v2.1.3 뒤 배정 화면 사용성 묶음 하나(사용자 요청 2026-12-07, `main`에서 바로 작업 — 사용자 결정). 화면만 바뀐다.
- **배포 메모**: Alembic 리비전 · API · env · 의존성 · 베이스 이미지 변경 없음. 글쇠가 바뀐다 — Deleted `D` → `Del`, Preview 보기 `O` → `Shift+O`(`O`는 Preview 탭 ↔ 앞 탭), 새 `Esc`(v2.2.0의 `A` · Preview 받기 단추는 v2.2.1에서 바닥 시트로 옮김).
- **검증과 한계**: vitest 1256 · lint · tsc · `npm run build` 경고 0, assign 스모크 ALL PASS 404(AI 꺼짐 SKIP 둘). `FULL=1` 전체 스모크 · 감사 넷 · 설명서 그림은 돌리지 않았다(배정 화면만 바뀜).

- v2.2.0 — 2026-12-07: Assign: a line inside a group is picked with a second press (the first keeps the group and blinks its chip when the line follows the group's target), a double-click opens the As-is Preview only on a picked line; pressing the picked group or section again folds its lines; a row with nothing below is not opened but lifts with a shadow; moving to another group lets go of the To-be tree pick unless the Preview shows only the To-be; Deleted is `Del` (was `D`); `O` opens Preview and goes back to the tab before, `Shift+O` changes the view, `A` shows only the As-is; `Esc` clears the find text wherever the focus is; the As-is Preview head has a download button for the original file — 배정 화면 사용성 묶음 (사용자 요청 2026-12-07)

## v2.1.3 — 2026-12-07

- **범위**: v2.0.69 뒤 — 사용자 메뉴 배치 하위 메뉴 되살림(v2.1.0), 제 글 없는 To-be 조항 마디의 Preview 자리(v2.1.1), 시트 미리보기 같은 값 흐리기(v2.1.2), 바닥 시트 As-is 문단 탭 · 문단 Excel 숨긴 열(v2.1.3). 배포 CI의 규모 시험 넷을 직렬 · CI 예산 2배로 돌리게 고침(시험만), 기반 스모크 "부여 없는 직원" 검사 고침(시험만). Change summary AI 제안(넘김 2026-12-07 3번)은 들어 있지 않다 — 설계 전에 멈춤. 줄마다의 기록은 아래 그대로다.
- **배포 메모**:
  - 운영이 아직 v1.5.0이면 이 번호로 바로 올린다 — **v2.0.68의 배포 메모(운영 DB 한 번 비우기 · 백업 확인 · `0011`이 `ai_jobs` rank_eval 행 지움 · env · 역할 다시 주기 · 씨앗 다시 넣기)가 그대로 적용된다.**
  - v2.0.69 뒤 Alembic 리비전 없음(새 리비전 · 기존 행 바꿈 없음). 새 API는 읽기 하나(`GET /bundles/{id}/asis/paragraph-sheet`), 미리보기 행에 `indents`가 더해질 뿐. env · 의존성 · 베이스 이미지 변경 없음. `.gitlab-ci.yml` backend-test가 두 줄로(나머지 병렬 → slow 직렬 `PERF_BUDGET_SCALE=2`).
- **검증과 한계**(dev `9c24c2dc`): pytest 1994(나머지 1986 병렬 · slow 8 직렬, 로컬 제품 예산) · ruff · vitest 1248 · lint · tsc · `npm run build` 경고 0, `FULL=1` 전체 스모크 ALL PASS 595(AI 꺼짐 SKIP 셋), 기반 스모크 ALL PASS, 배치 146 · 겹침 50 · 대비 ALL PASS. 설명서 그림은 바뀐 장면 둘(`assign-sheet` · `export`)만 다시 뽑음. SOP-00088 실문서의 To-be Preview 자리(6.2 · 6.7.4)는 이 맥에 문서가 없어 합성 시험으로만 — 개발 스택에서 확인 남음. 배포 CI의 slow 직렬 실행은 아직 러너에서 돌려 보지 못했다.

- v2.1.3 — 2026-12-07: Assign: the bottom sheet has an As-is paragraphs tab — the cursor's As-is document line by line as in the paragraph Excel (Group · Section No. · Text · Lang, indented, noise lines left out), the picked group strong; read only, no shortcut. The paragraph Excel now hides Line ID, Number note and Remark (values and the Line ID lock stay, import is unchanged) — 바닥 시트에 As-is 문단 탭 · 문단 Excel의 정보 열 숨김 (사용자 요청 · 결정 2026-12-07)
- v2.1.2 — 2026-12-07: Export and the Result preview sheet: a cell equal to the one right above (same group) now fades into it — lighter text and an almost hidden top line, so repeated As-is cells read like one merged cell; the file keeps every value — 시트 미리보기에서 윗칸과 같은 값은 병합된 듯 흐리게 (사용자 요청 2026-12-07)
- v2.1.1 — 2026-12-07: Assign: in a To-be SOP whose clauses are whole sentences used as headings (no text of their own, nor in their parent), pressing such a clause or its parent in the To-be Tree takes the Preview to its own heading instead of the top of the document or a line further down — the heading is looked for between the sections around it — 제 글 없는 조항 마디도 Preview가 그 제목으로 (사용자 결정 2026-12-07)
- v2.1.0 — 2026-12-07: The Layout submenu of the user menu (rail or bar, light or dark) shows beside the menu again — the menu that holds it no longer scrolls inside itself, which clipped the submenu away — 사용자 메뉴의 배치 하위 메뉴가 다시 보임
