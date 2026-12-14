# Changelog 아카이브

루트 [`CHANGELOG.md`](../../CHANGELOG.md)에서 옮긴 지난 릴리스 항목이다. 정식 업데이트마다 루트에는 `Unreleased (dev)`와 최근 릴리스만 남기고 그 전 항목을 이 파일 맨 위로 옮긴다(`rules/common/git.md` "정식 업데이트 때 문서 정리"). 0.x(v0.1.0~v0.16.0)는 1.0.0 정식 업데이트 뒤 2026-11-14에 옮겼다.


## v2.4.26 — 2026-12-14

- **범위**: v2.3.98 뒤의 v2.4.0 ~ v2.4.26 전부 — 사용 현황 · 오류 번호 · 피드백 링크(v2.4.0 ~ 4), 백업 목록 · 받기 · 지금 백업(v2.4.5), 밤 작업 시각(v2.4.6), 앱 안 공지(v2.4.7 ~ 8), 업데이트 기록(v2.4.9 ~ 10), 긴 글 · 좁은 창 · 결과 시트 · 필터 화면 다듬기(v2.4.11 ~ 21), 한/영 문구와 **Note**(v2.4.17 · 19), AI 모델 고르기 세 스텝과 다시 하기(v2.4.22 ~ 25), 릴리스 검토에서 고른 고침 · 연습 장면 열다섯 · 공지 창 폭(v2.4.26). v2.3.98은 운영에 따로 올리지 않아, 운영은 v2.1.3에서 이 번호로 한 번에 간다(아래 `## v2.3.98`의 범위 · 배포 메모가 함께 적용된다).
- **배포 메모 — 운영 DB 리비전 0012 → 0027. 기존 행을 지우거나 바꾸는 것은 v2.3.98의 셋 그대로다 — 배포 ▶ 전에 사용자 확인과 백업 덤프(`docs/deploy/backup.md` · `docs/deploy/v3-0016.md`)**:
  - **`0016`이 모든 문서 · 매핑 · 손질 기록 · AI 제안 · 예시와 Seed 묶음을 지운다(보통 묶음 · 구성원 · 직원 · 권한 · 사전 · 사유 문구는 남는다). backend가 기동 때 자동으로 돌리므로 이미지가 뜨는 순간 지워진다. 배포 뒤 문서는 다시 올린다.** **`0017`은 N/A 매핑을 지운다(0016 바로 뒤라 지울 행이 없다).** **`0024`가 아이콘 이름 행을 한 이름으로 바꾼다.**
  - 이번 묶음의 새 리비전 `0025`(활동 기록 표 셋) · `0026`(공지 표 둘) · `0027`(AI 모델 표 둘 · `ai_usage_events.latency_ms`와 색인 · 제안 행의 `model` 칸)은 더하기만이다 — 기존 행을 지우거나 바꾸지 않는다.
  - 서버 `.env`에 새로 넣을 값(없어도 뜬다 — 그 기능만 숨는다): `FEEDBACK_URL`(허브의 피드백 주소 — 비면 **Send feedback** 과 오류 알림의 링크가 숨는다) · `MAIL_DOMAIN`(관리 Usage 사람 창의 메일 단추 — 비면 숨는다). `ACTIVITY_SLOW_MS`(5000) · `ACTIVITY_KEEP_DAYS`(180)는 기본값이면 적지 않아도 된다. 사람이 AI 모델을 고르게 하려면 `AI_ENDPOINTS`에 서버마다 `model` · `models`를 적는다(서버가 여럿이면 첫 항목의 `model`이 서비스 기본 모델 — 꼭 적는다. `models`를 적으면 고를 수 있는 모델이 닫힌 목록이 된다). 뜻으로 찾기는 `EMBED_ENABLED=true` · `EMBED_BASE_URL` · `EMBED_API_TOKEN` · `EMBED_MODEL`(v2.3.98 메모와 같다). `APP_BACKUP_DIR` · `APP_NOTICE_DIR` · `APP_CHANGELOG_DIR`은 compose가 넣는다 — `.env`에 적지 않는다. `HR_SYNC_INTERVAL_HOURS`는 이제 켜짐만 본다(0이 아니면 매일 05:30 KST).
  - 배포가 `db-backup` 사이드카를 다시 만든다 — 백업 05:00, `backups/`를 `0755` · 덤프를 `0644`로 푼다(사용자 결정 2026-12-12). **Back up now** 와 덤프 중 `.alive` 갱신은 운영이 첫 실물 실행이다: 배포 뒤 관리 › **Batch jobs** › **Back up now** 를 한 번 누르고 사이드카 로그에 `on-demand request from`이 되풀이되지 않는지, 덤프 동안 `backups/.alive` 시각이 5초마다 바뀌는지, 끝난 뒤 남은 `sleep`이 없는지 본다(`docs/deploy/backup.md` §2.5).
  - 배포 뒤 할 일: 권한 화면에서 `backup.manage` · `notice.manage`를 줄 사람을 정한다(sysadmin은 늘 가진다). 관리 › **Notices** › **Load from file** 로 `2026-12-12-intro.md`(소개)를 먼저, `2026-12-14-v2.4.26.md`를 그 뒤에 **Important** 로 게시한다. db-viewer는 새 표 일곱을 그대로 읽는다(사용자 결정 2026-12-14 — REVOKE 없음). 모델별 상태 점은 첫 호출 전까지 "기록 없음"이다(옛 사용량 행에 모델 이름이 없다 — 오류 아님).
- **검증과 한계**(2026-12-14, dev `3531f1cc`): backend pytest 2432 · ruff, frontend lint · tsc · vitest 1576 · `npm run build` 경고 0, 배포 스크립트 시험 71. 스모크 FULL 942(AI를 끈 채 — AI 단계 다섯은 건너뜀) · `assign:ai` 39(가짜 AI, 실패하는 둘째 모델로 다시 하기 창까지) · 기반(권한 아홉) · 감사 셋(대비 · 배치 146 · 겹침 50) 모두 통과, 설명서 그림 15장을 v2.4.26 화면으로 다시 뽑았다. **postgres 16(로컬 docker)**: 0024 → 0027 올리기 · 내리기 · 다시 올리기(사용량 행을 둔 채), head에서 시드 뒤 backend를 붙여 새 읽기 경로(사용 현황 · 공지 · 업데이트 · 백업 · AI 모델)와 CSV 네 종류 200, NUL이 든 공지 422. 릴리스 전 `v2.3.98..dev`를 영역 다섯으로 검토했고(막는 급 없음) 고른 23항목을 고친 뒤 고침 전체와 연습 브랜치를 다시 검토했다. 한계: 백업 사이드카(지금 백업 · 덤프 중 하트비트)는 실물로 돌려 보지 못했다 — 운영이 처음이다(위 배포 메모). `0016` downgrade는 postgres에서 실패한다(되돌리기는 백업 복원으로). 사내 AI 글 품질 · 임베딩 정확도 · 모델 여럿의 실제 응답은 :4444에서 본다. 미룬 것은 `PROGRESS.md` 2026-12-14 "릴리스 검토" 항목.

- v2.4.26 — 2026-12-14: Assign **Practice** grows to fifteen scenes (about 8 minutes) — the **Unassigned** filter, sending one line of a paragraph, changing the same Justification on every row from **Batch** › **Justification** (**Replace all**), and a look at the AI model chip beside **Suggested**; while practising, the top bar's AI jobs stay empty. Fixes picked from the release review. Assign: after clicking **Show more** the keys (J · K · 1–3 · Ctrl+Z · arrows · Enter) work again; after picking a model in the chip with the mouse, ↑ · ↓ move through the suggestions; the chip's list shows each model's last call on its dot, and the chip follows the admin's model once the picked one is switched off; clicking the wide result sheet closes open menus. AI retry: once answered (**Retry** or **Cancel**) the **AI request failed** window stays quiet for the same feature and model for 10 minutes; **Try another model** is also in the narrow window's **⋯** › **AI jobs**; a failed row names the model that was actually called; retry is not offered while AI (or AI rank) is off or while the same Change summary question is already waiting. Notices: the window is drawn outside the top bar (the close × shows on the light theme and it never sits under another window), **Preview** links open a new tab, the megaphone retries when its first load fails during a deploy, English notices break lines as English, `//host` links in a notice go nowhere, and the window is wider (1024px) with a button above the list that folds it away so the text takes the whole window (kept in this browser; a dot on the button while something is unread). Admin: going back to **Default** is refused while the default model is switched off; a wrong-shaped `AI_ENDPOINTS` shows as an AI settings error instead of a server error; backup dump downloads are always recorded (their switch is gone from **Recording settings**); **Backing up…** clears even when the list answers slowly and a long dump no longer reads "not responding"; Usage keeps the name of a picked bundle or person; the Roles table keeps its compact widths below 2240px — 연습 장면 셋 · 모델 칩 안내, 릴리스 검토에서 고른 고침
  - 배포 메모: Alembic · env 변경 없음. `db-backup.sh`가 바뀌어 배포가 사이드카를 다시 만든다(덤프 중에도 `.alive`를 5초마다 갱신 — 실물 확인은 운영이 처음: `docs/deploy/backup.md` §2.5). `ci/deploy.sh`는 compose 파일 검사를 backend 확인보다 먼저 한다(실패 문구만 달라진다). db-viewer는 새 표 일곱을 그대로 읽는다(사용자 결정 2026-12-14 — `docs/deploy/db-viewer-readonly.md`).
- v2.4.25 — 2026-12-14: Retrying a failed AI request from two tabs at the same moment queues it once — the second gets "nothing to retry" (on the server's database; the local sqlite writes one at a time anyway). The AI jobs list no longer reads every past job each time it refreshes to tell whether a request was already retried — it reads only jobs queued after that request — 다시 하기 중복 막기 · 목록 조회 범위
- v2.4.24 — 2026-12-14: When an AI request I asked for fails because the model did not answer (timed out, server error, no connection), an **AI request failed** window names the model and asks whether to retry on another one — pick a model and **Retry**, or **Cancel** to leave it. Nothing switches models on its own. The window comes once per failure in this tab (failures that ended in the last 10 minutes); afterwards **Try another model** under the failed row in **AI jobs** opens it again. The retried model is remembered for that feature in this tab, so the Assign chip follows it. Several failures of the same feature on the same model are asked about once; with only one model switched on the window does not pop up (the list button says there is no other model) — 실패 때 다른 모델로 다시 하기
- v2.4.23 — 2026-12-14: Assign lets a person pick the AI model before asking, when an admin has switched on more than one — a chip at the right of the **Suggested** head (AI rank) and at the top of **Write with AI** shows the model in use; pick another and later requests use it, until the tab is closed (pick the one marked **default** to follow the admin's choice again). With one model on, the chip just shows its name. Changing the AI rank model applies to paragraphs asked from then on; ranks already in or waiting stay as they are. The **AI** tag's tooltip and the Change summary suggestion ("Model: …") name the model that wrote them. If the picked model is switched off meanwhile, AI rank goes back to the admin's model on its own and **Write with AI** says so and resets the chip; a model switched off after a request is queued fails that request instead of quietly using another — 보내기 전 모델 고르기
- v2.4.22 — 2026-12-14: **Admin** › **AI** picks the model each AI feature uses — **Model per feature** lists **AI rank (Assign)**, **Write with AI (Assign)** and **Add with AI (Grants)**; picking a model tests it once first (**Checking…**) and a model that does not answer is not saved, and **Default** goes back to the server's default model. **Models** lists the chat models registered in the server settings (`AI_ENDPOINTS`, a server's default model always included): switch one **On** or off (a model a feature uses cannot be switched off), see its **Status** from real calls (last success or failure, failures in 24 h, recent response time) and **Test** it alone. The embedding model (Find by meaning) shows its status only. A failed connection test no longer pops the "Server error" alert on top of the answer it already shows. Calls still never switch to another model on their own — 기능별 모델 · 통신 상태
- v2.4.21 — 2026-12-14: With a filter or a find on, resting the pointer on a "⋯ n hidden" row shows the hidden paragraphs right next to the shown rows (number and title: two on each side between two rows, three at a document's start or end, "⋯ n more" for the rest) so you can read around a match without opening it; it waits a moment so passing over the Tree does not flash it, and the row lights up on hover — 숨은 줄 미리 보기 툴팁
- v2.4.20 — 2026-12-14: With a filter or a find on, two or more documents in a row with no match fold into one row, "⋯ 15 documents with no match", in **As-is Tree** and **To-be Tree** alike — click it to show their names; changing the find or the filter folds them again — 빈 문서 줄 한 줄로 접기
- v2.4.19 — 2026-12-14: The text written when creating a bundle is called **Note** (메모) — it was **Bundle justification**, but it never goes into the rows' **Justification** (only the Info sheet), so the old name made it look like a default for every row. The New bundle and Edit bundle windows, the bundle title panel and the manual say Note; the Excel Info sheet row is **Bundle note** — 번들 사유를 메모로
- v2.4.18 — 2026-12-13: Assign with a state filter on: in a narrow window the filter chips scroll sideways inside the As-is head (the hidden end fades, the chosen filter scrolls into view) instead of covering **To-be Tree**; the chosen filter shows only on its chip — the "Filter · …" pill in the find bar is gone, so the find box keeps its width (clear the filter with the chip, or **All** in its list). An empty As-is Tree says why: a filter with nothing in it ("No paragraphs in “Split”" · **Show all**), or a find whose hits are all outside the filter (how many matched outside · **Clear filter** · **Clear find**). Very long document numbers end in "…" with the whole number on hover, so the Tree no longer scrolls sideways; table cells keep their text readable — the sent-to chip sits under the text and a table with many columns scrolls sideways inside its box — 필터를 건 배정 화면 다듬기
- v2.4.17 — 2026-12-13: Korean screen wording tidied (the English screen barely changes): **Bundle**, **Justification** and **Tree** are kept in English on the Korean screen too, as are the state names **Assigned** · **Unassigned** · **Split** · **Partial** and the **Send** · **Unassign** buttons (the English **Assign** button is now **Send**, like its tab); To-be units are called 섹션. Sentences left in English on the Korean screen are translated (새 Bundle, 성공 · 실패, Export cards' Change summary · Justification 쓰기 →, 설명서 읽음 상태 …), unfamiliar words get common ones (거름 → 필터, 갈래 → 보기, 문서째 → 문서 전체, 옛 꼴 → 옛 양식, 번호 튐 → 번호 건너뜀, 견주다 → 비교, backup 뜨다 → 만들다), buttons and dialog titles use 수정 · 삭제 · 추가, and the original-view messages end in 합니다 like the rest. English fixes: "No Change summary" · "No Justification", "To-be Tree", **AI rank**, **Previous paragraph**, **Join with next line**, **Output language**, **Left the company** and a few sentences. The manual follows, and a test stops the old words and untranslated Korean messages from coming back — UI 한/영 문구 정리
- v2.4.16 — 2026-12-13: Assign's **Result preview** lands on the cursor row the first time it opens again — long cells' **Show more** used to appear after the sheet had scrolled, pushing the row out of view (any filter or find). When the result sheet is dragged sideways, the **To-be** label stays beside the pinned columns instead of sliding under them — 결과 미리보기 처음 열 때 커서 행 · To-be 띠 라벨
- v2.4.15 — 2026-12-12: The 9-column result sheet (Export preview and Assign's **Result preview**) keeps every column readable: on a wide screen the spare room goes to **Change summary** and **Justification**, on a narrow one the table scrolls sideways with **SOP No.** · **Ver.** · **Step No.** pinned on the left — drag it anywhere to move it (Alt+drag selects text), and the sideways place is kept after closing the window. **Fit to width** at the top right squeezes all columns into the window as before (remembered too). Cells longer than 240 letters show 4 lines and **Show more**, scrolling inside the cell when opened — 결과 시트 칸 폭 · 끌어 옮기기 · 폭에 맞추기 · 긴 칸 더 보기
- v2.4.14 — 2026-12-12: In a narrow window (below 1280px) inside a bundle the top bar gives its room to the bundle title: **Members** and **Edit bundle** move into the title panel (which now has them at every width), and AI jobs, Notices, Manual and Send feedback fold into one **⋯** (**More**) button that keeps the alerts as badges (running AI count, unseen failures, unread notice dot); **AI jobs** opens beside the menu, away from the screen edge. AI job rows in both lists no longer overlap — 좁은 창 상단 막대 ⋯ 메뉴 · 제목 판에 구성원 · 고치기
- v2.4.13 — 2026-12-12: Narrow-window touches: Admin **Roles** keeps **Granted to** on one line, aligned right, clear of the edit column at 1280; notice tables keep whole words (at least 9 letters a column) and scroll on their own; Documents rows show "—" for a missing number, stay one line under the file name, and keep at least 6em for an unlisted plant or instrument; bundle cards keep the date on the members line; Icons says "1 bundle" — 좁은 창 다듬기
- v2.4.12 — 2026-12-12: Names, login IDs, departments, file names and document numbers stay on one line and show the whole text on hover when cut: bundle **Members**, Admin **Grants** list and **Through the department** rows (a long department path keeps its last two steps), **Templates**, the **Add grant** person list and Export's remaining list — 정보성 글 한 줄 말줄임 + 툴팁
- v2.4.11 — 2026-12-12: Long text people read to fix something shows a few lines and **Show more**: Directory sync and Batch jobs notes (2 lines), Pick lists texts (3), the Send tab paragraph text (4), long Tree lines and Match sheet As-is cells (6). With several **Sent to** cards, each card folds **Change summary · Justification** into one line (an orange dot when one is empty) and opens when pressed or when its Pick list opens — 긴 글 더 보기 · 보낸 곳 카드 두 칸 접기
- v2.4.10 — 2026-12-12: Admin **Updates** › **Timeline** is compact: one line per release (version · date · status · topics · build count, the status column fixed so topics line up), the heads are thin one-line boxes, and pressing a line opens its builds by day — the whole history fits one screen — 업데이트 기록 흐름을 한 줄씩
- v2.4.9 — 2026-12-12: Admin **Updates** (`system.view`, also opened from the version in the top bar): every release and development build read straight from this change log — **Timeline** shows what is in production, what waits to deploy and what is still in development, each release with its topics and its builds by day; **Overview** is one page for reports and introductions (days, releases, deploys, milestone cards, **Full screen**). Nothing new to write: it reads the lines `/release` already keeps — 관리 업데이트 기록(흐름 · 소개)
  - 배포 메모: Alembic 없음. compose가 `./CHANGELOG.md` · `./docs/history`를 backend `/changelog` 아래 읽기 전용으로 붙이고 새 env `APP_CHANGELOG_DIR`도 compose가 넣는다 — `.env` 손댈 것 없음. **`ci/deploy.sh`가 이제 `up`이 그대로 둔 backend를 다시 띄운다**(폴더를 지우고 다시 풀어 파일 붙임이 옛 것을 가리키던 것 — `docs/notices` 초안 목록도 같은 까닭으로 배포 뒤 비어 보일 수 있었다. 새로 만든 backend는 첫 기동의 Alembic을 끊지 않게 그대로). 운영 배포 기록은 "운영 배포 YYYY-MM-DD" 꼴이어야 운영 번호로 읽힌다(v2.1.3 줄을 이 꼴로 메움).
- v2.4.8 — 2026-12-12: **Notices** in the top bar — a megaphone with a dot for unread notices opens the live ones; an **Important** notice opens by itself once for each person (reads are kept on the server, so not again on another PC). Releases now leave a Korean notice draft in `docs/notices` for **Load from file**, and the first one introduces the service — 상단 바 확성기 · 공지 창 · 첫 공지 초안
  - 배포 메모: Alembic · env 변경 없음. 운영에 올린 뒤 관리 › **Notices** › **Load from file** 에서 `2026-12-12-intro.md`를 **Important** 로 게시한다(`docs/notices/README.md`).
- v2.4.7 — 2026-12-12: Admin **Notices** (new permission `notice.manage`): write a notice in Markdown with **Preview**, a start and an optional end date and **Important**, or fill it from a release draft with **Load from file**; the table shows status, the posting period and how many opened it out of those who came in — 관리 공지 탭 · 초안 불러오기
  - 배포 메모: 리비전 `0026`(표 둘 — `notices` · `notice_reads` — 더하기만). 초안 폴더는 compose가 `./docs/notices`를 `/notices`로 읽기 전용으로 붙이고 새 env `APP_NOTICE_DIR`도 compose가 넣는다 — `.env` 손댈 것 없음. 권한 화면에서 `notice.manage`를 줄 사람을 정한다(sysadmin은 늘 가진다). 보는 쪽(상단 바 확성기)은 다음 번호에서.
- v2.4.6 — 2026-12-12: Night jobs move 30 minutes clear of bpm on the same server (03:30 · 04:00): usage log rollup 04:30, DB backup 05:00, and the HR sync now runs daily at 05:30 KST instead of 24 hours after the last run (it also calls n8n) — 밤 작업 시각 bpm과 비켜 서기
  - 배포 메모: `db-backup.sh`가 바뀌어 배포가 사이드카를 다시 만든다(백업 05:00). `HR_SYNC_INTERVAL_HOURS`는 이제 켜짐만 본다(0 = 끔, 그 밖은 매일 05:30) — 서버 `.env` 손댈 것 없음. 배포 직후 마지막 HR 회차가 하루를 넘겼으면 5분 뒤 한 번 돌고 그다음부터 05:30. Alembic 변경 없음.
- v2.4.5 — 2026-12-12: Admin **Batch jobs** › **DB backups** (new permission `backup.manage`): the dumps on the server, **Download** (asks first — the dump is confidential) and **Back up now**, taken by the backup sidecar within seconds and kept 14 days like the daily ones — 백업 목록 · 받기 · 지금 백업
  - 배포 메모: **`db-backup.sh`가 바뀌어 배포가 사이드카를 다시 만들고, 사이드카가 기동할 때 운영 `backups/`를 `0755` · 덤프를 `0644`로 푼다(root 전용 `0700` · `0600`에서 — 사용자 결정 2026-12-12, 서버 계정이면 sudo 없이 읽는다).** backend가 같은 폴더를 읽기 전용으로 붙인다(compose, 새 env `APP_BACKUP_DIR`은 compose가 넣는다 — `.env` 손댈 것 없음). Alembic 변경 없음. 개발 스택은 사이드카가 없어 안내만 보인다. 권한 화면에서 `backup.manage`를 줄 사람을 정한다(sysadmin은 늘 가진다).
- v2.4.4 — 2026-12-12: Admin **Usage** › **Export CSV** — daily totals, people, requests or the write log for a month range (KST, up to 24 months), opens in Excel with Korean intact — 사용 현황 CSV 받기
- v2.4.3 — 2026-12-12: Admin **Usage**: names are chips — press one for a person window (both names, ID, department path, **Left**, this period, **Open chat** in the messenger, **Write mail**, **Show only this person**) — 사람 칩 · 사람 창
  - 배포 메모: 새 env `MAIL_DOMAIN`(서버 `.env`, 비면 메일 단추만 숨는다). Alembic 변경 없음.
- v2.4.2 — 2026-12-12: Admin tables drop zebra stripes for hairlines; Usage rows are shorter, errors and slow requests group by day, lists load before the bottom; a feedback button sits beside the manual — 관리 표 줄선 · 피드백 단추
- v2.4.1 — 2026-12-12: Admin **Usage** fits one screen from 1280px: icons on counts and tabs, equal-height charts, one pane below (People · Bundles · logs) scrolling inside — 사용 현황 한 화면
- v2.4.0 — 2026-12-12: Admin **Usage** (`system.view`): who used which feature — six counts, daily and per-feature charts, people and bundles, and two log tabs (**Errors and slow requests** with a copyable request ID, **Write log**; permission changes moved here from Access > Log). **Recording settings** switch groups or features off (`permission.manage`). A server error shows **Server error · ref …**; with `FEEDBACK_URL` it copies the ref and opens the feedback page, and the user menu has **Send feedback**. 배포 메모: 리비전 `0025`(표 셋 더하기만), 새 env `ACTIVITY_SLOW_MS` · `ACTIVITY_KEEP_DAYS` · `FEEDBACK_URL`(서버 `.env`에 허브 주소) — 사용 현황 · 오류 번호 · 피드백 링크

## v2.3.98 — 2026-12-11

- **범위**: 운영 v2.1.3 뒤의 v2.2.0 ~ v2.3.98 전부 — 한 문단 모델(As-is · To-be 같은 파서 · 같은 문단 · 같은 조작, Seed 걷어 냄), 표 · 그림 오브젝트와 게이트, 줄 단위 매핑, Change summary · Justification 두 칸(Compare · Pick list · AI), 뜻으로 찾기(임베딩), New 탭(To-be에만 있는 내용), 아이콘 이름 한 칸, Assign 연습(장면 열둘), 보이는 표 상자 = 빠지는 단위(v2.3.93). v2.2.x(배정 사용성)는 운영에 따로 올리지 않아 여기 함께 간다.
- **배포 메모 — 운영 DB 리비전 0012 → 0024. 기존 행을 지우거나 바꾸는 것이 셋이다 — 배포 ▶ 전에 사용자 확인과 백업 덤프(`docs/deploy/backup.md` · `docs/deploy/v3-0016.md`)**:
  - **`0016`이 모든 문서 · 매핑 · 손질 기록 · AI 제안 · 예시와 Seed 묶음을 지운다(옮기지 않음 — 보통 묶음 · 구성원 · 직원 · 권한 · 사전 · 사유 문구는 남는다). backend가 기동 때 자동으로 돌리므로 이미지가 뜨는 순간 지워진다. 배포 뒤 문서는 다시 올린다.**
  - **`0017`이 N/A 매핑과 그 AI 예시를 지운다 — 운영은 0016 바로 뒤라 지울 행이 없다.**
  - **`0024`가 아이콘 이름 행을 바꾼다 — 묶음 이름은 출력 언어 쪽(비면 다른 쪽), 사전 이름은 영어(비면 한글)만 남기고 두 언어 칸을 지운다.**
  - 0013 ~ 0015 · 0018 ~ 0023은 더하기 · CHECK 넓히기만. 뜻으로 찾기를 켜려면 서버 `.env`에 `EMBED_ENABLED=true` · `EMBED_BASE_URL` · `EMBED_API_TOKEN` · `EMBED_MODEL`(안 넣으면 그 칩만 off). Excel의 Change summary 칸은 이제 사람이 넣은 글만 나간다.
- **검증과 한계**(2026-12-11, dev `f1645065` = v2.3.91에서 전부, v2.3.92 ~ 98은 바뀐 것만 — 아래 끝): backend pytest 2176 · ruff, frontend lint · tsc · vitest 1439 · `npm run build` 경고 0. 스모크 FULL 831 · `assign:ai` 33(가짜 AI) · 기반, 감사 넷(대비 · 배치 146 · 겹침 50) 모두 통과. **postgres 16(로컬 docker)**: 0015 → 0024 올리기 통과, 0024는 행을 넣고 올려 합치기를 확인, head에서 시드 둘, backend를 postgres에 붙인 FULL 스모크 830/831 — 하나는 next dev 프록시의 ECONNRESET(backend에 500 기록 없음, 그 단계만 세 번 다시 돌려 통과). 설명서 그림 14장을 다시 뽑았다. 한계: `0016` downgrade가 postgres에서 실패한다(boolean 열 기본값) — 되돌리기는 백업 복원으로. AI 글 품질 · 사내 임베딩 정확도는 :4444에서 사내 모델로 본다. **v2.3.92 ~ 98(`5c10102c`)**: 리비전 · 의존성 · env 변경 없음. backend pytest 2205(scale 시험 하나는 병렬 부하에서 실패해 혼자 돌려 통과) · vitest 1445 · lint · tsc · build 경고 0 · FULL 스모크 846(문단 응답 꼴 `tables[].box_index`가 바뀌어 다시) · 배치 · 겹침 감사 · 설명서 그림 14장(v2.3.98 화면으로). 사용자가 :4444에서 볼 것: v2.3.93 실사례(SOP-MFE-00288 7.1 · 7.2 큰 단계 표에 상자 없음 · 7.2.1 그림이 그림째 빠짐), v2.3.94 연습 한 바퀴.

- v2.3.98 — 2026-12-11: Assign **Practice**: **Leave** is an icon only (its name shows on hover) and **Skip** is smaller and lighter, so **Next** is the one button that stands out — 그만두기는 아이콘만, 건너뛰기는 더 작고 옅게
- v2.3.97 — 2026-12-11: A figure or table object no longer takes hidden text with it — looking for its caption now passes a hidden line only when that line is a caption or has no text — 그림 · 표 오브젝트가 숨은 글 줄을 끌고 가지 않음
- v2.3.96 — 2026-12-11: **F** puts the whole text of the picked line in the find bar; it used to stop at 80 characters — F가 긴 줄의 글을 80자에서 자르지 않음
- v2.3.95 — 2026-12-11: Assign **Practice**: **Skip** is a small underlined text without an icon, so it is no longer mistaken for **Next** — 건너뛰기는 작은 밑줄 글자로
- v2.3.27 ~ v2.3.94의 개발 빌드 줄은 [`docs/history/CHANGELOG-archive.md`](docs/history/CHANGELOG-archive.md)로 옮겼다(크기 상한).

## v2.3.27 ~ v2.3.94 — 개발 빌드(2026-12-10 ~ 11)

릴리스 v2.3.98에 든 개발 빌드다(범위 · 배포 메모 · 검증은 루트 `CHANGELOG.md`의 v2.3.98). 루트가 크기 상한을 넘어 옮겼다.

- v2.3.94 — 2026-12-11: The Assign **Practice** has three more scenes (twelve in all, about 6 minutes): send only the figure out of a step table, put back a paragraph that was cut in two (**Attach to paragraph above**), and take apart two paragraphs read as one (**New paragraph here**). Its last one links to a new manual section, "잘못 읽혔을 때" — a list of what you see and what to do for fourteen kinds of misreading. In the practice, the menu item to press is now lit and the others are dimmed — 연습에 그림 장면과 잘못 읽힌 곳 고치기, 설명서 증상표
- v2.3.93 — 2026-12-11: Assign: the box you see is the piece you can take out. A big table whose rows are the steps (**7.2.1**, **7.2.2** …) no longer draws a box across paragraphs — its lines show directly, and only the tables inside it (a value table, **Process | Flow**) keep a box, whose head menu **New paragraph here** is no longer turned off for running across paragraphs. A figure in a cell of such a table can be picked and becomes a figure object together with the **Figure …** line of the same cell (before, everything from the figure to the end of the paragraph split off with no name). Both sides, no revision, objects already made stay — 여러 문단에 걸친 표는 상자 없이, 그 안 그림은 그림째 빼기
- v2.3.92 — 2026-12-11: Assign: on a narrow right column (a 1080 window) the **Enter** key cap no longer sticks out of the **Assign** button — the two send buttons drop their icons there — 좁은 칸에서 단추의 글쇠 표시가 넘치지 않게
- v2.3.91 — 2026-12-11: Assign has a **Practice**: nine short scenes on sample documents, on the real Assign screen — send to a suggestion, pick the place yourself, send to two places, send a table, **Deleted** and undo, fill in the two texts, put new content in, look at the result. Only the lit spot and the shown key work; nothing is saved. It is offered once on the first visit to Assign and starts again from the Help row or the manual — Assign 연습해 보기(온보딩 가이드)
- v2.3.90 — 2026-12-11: Lines that start with a different amount below one (**0.1 N** … / **0.5 N** …) no longer count as the same text — Batch does not list them, the row shows as changed, and Compare shows the amount. Paragraphs and their numbers stay as they were read — 줄 맨 앞 소수가 다르면 다른 글
- v2.3.89 — 2026-12-11: Lines that start with a different equipment number (**TK-101** … / **TK-102** …) no longer count as the same text — Batch does not list them and the row shows as changed. Step labels such as `C-1` are still ignored. Verdicts are worked out on reading, so existing rows may turn from unchanged to changed — 설비 번호가 다르면 다른 글
- v2.3.88 — 2026-12-11: Documents rows show the file name at rest, not only while the row is hovered — 문서 줄 파일 이름은 늘 보임
- v2.3.87 — 2026-12-11: Documents rows keep their three lines at every width — on a wide column the title now runs the whole row instead of stopping at about half, because **Plant** · **Instrument** stay on the bottom line beside kind and version (the separate Plant | Instrument | buttons columns and their head row are gone) — 넓은 칸에서도 문서 줄 세 줄, 제목이 줄 폭 전부
- v2.3.86 — 2026-12-11: Assign **Preview**: pressing a hidden part of the paper now says so — a dashed box with **Hidden · Show** on that spot, while the Tree scrolls to the gap where the paragraph would be and lights its edge once. A paragraph that is hidden as a whole is no longer picked (before, a hidden To-be paragraph silently became the place `Enter` sends to). **Show** turns hidden lines on and goes to the line. While an original is being drawn, the Preview and the **Original** window show a page of grey title, text and table bars (the old shimmer was white on white) — 종이에서 숨은 곳을 누르면 숨김 상자 · Tree의 틈 빛내기, 원본 그리는 동안 스켈레톤
- v2.3.85 — 2026-12-11: Icon names open in a window, not a page — **Save** writes only the changed names and closes (closing with typed names asks first). With a badge, clicking the **Export** step opens a menu (**Open Export** · **Name icons** · **Choose plants**); the Export **Unnamed icons** card and top-line **Name icons** open the same window. The icons page is gone — 아이콘 이름 창 · Export 단계 메뉴
- v2.3.84 — 2026-12-11: Icons have one name — not a Korean and an English one. The icon board and the admin **Icons** tab show one name field, and the same name is used whatever the Bundle's output language. **배포 메모: 리비전 `0024`가 저장된 아이콘 이름 행을 바꾼다 — 묶음 이름은 출력 언어 쪽 이름(비면 다른 쪽), 사전 이름은 영어(비면 한글)만 남기고 두 언어 칸을 지운다(사용자 결정 2026-12-11). 배포 전 백업 확인** — 아이콘 이름 한 칸
- v2.3.83 — 2026-12-11: Export: the remaining items are cards in a row under the top line, one per kind — a large count, a short name (the long name on hover) and where it goes (**Assign →** · **Write the texts →** · **Choose plants →** · **Name icons →** · **Open Documents →** · **Open New →**); the whole card is the button. The top line is no longer a full-width bar. Items with no paragraphs (documents, icons, plants) are only cards, not list rows — 남은 일을 종류마다 카드로
- v2.3.82 — 2026-12-11: Export: the count, a chip per kind (**Unassigned 21** · **No plant 5** …, the long name on hover), **Show the list** and **Download Excel** share the top line; the list of remaining items is folded until asked. **Download Excel** is 55px from the top instead of 603px (1440). In the preview, `SOP No.` and `Doc No.` keep 16 characters of width on one line — a long file name ends in … and shows whole on hover — 받기 줄을 맨 위로, 남은 일은 접기 · 문서 번호 칸 16자
- v2.3.81 — 2026-12-11: Admin: **Plants & instruments** names and aliases look like plain text until hovered (the edit-field look of Documents; the name field stops at 320px). On a narrow window the **Roles** table keeps the name column in place while the rest scrolls, with a shadow at the right edge while more columns are hidden. The table/cards switch is gone while a list is empty. **Test connection** on **AI** says which features use the model. In **Grants**, permissions a person does not hold are one line (**Not held**: …) under the cards — 관리 화면 다듬기(공장 · 기기 편집 칸, Roles 이름 열 고정, 빈 목록 보기 단추, AI 설명, Not held 한 줄)
- v2.3.80 — 2026-12-11: Documents rows are shorter — number and title share the first line (a long title ends in … and shows whole on hover), kind and version start the bottom line beside **Plant** · **Instrument**. The file name, a normal Template score, empty **+ Plant** · **+ Instrument**, the source icon, empty-field hints and the **Ready** status show only while the row is hovered or focused (warnings and an old-format score always show). The row-end buttons keep full-size icons, and the one under the pointer floats out to the left with its label so the others stay put. Rows are 94px instead of 120px — 문서 줄을 낮추고 줄 끝 단추는 떠서 펼침
- v2.3.79 — 2026-12-11: Assign: the **Pick list** and **Edit** buttons of Change summary and Justification are the same width, whatever their shortcut — 카드 단추 폭 맞춤
- v2.3.78 — 2026-12-11: Assign: the strip above the Trees is gone — progress and filters sit in the As-is Tree head (**Unassigned** is a chip, the other filters are in its ▾ list with counts and a tip each, ⚠ on ▾ while there are number jumps), hidden lines · Undo are icons at the end of the find bar, and the plant / unnamed-icon notices are an orange count on the step strip's **Export** (Export lists them with **Go**; icons are named on the page that **Go** opens). **Next unassigned** stays on `G`. Paragraphs start 40px higher — 진행 띠를 걷어 진행 · 거름은 As-is 머리, 숨은 줄 · Undo는 찾기 줄 끝, 알림은 Export 배지
- v2.3.77 — 2026-12-11: Assign: a row put in Excel on the **New** tab can ask the AI too (**Write with AI**, `Shift+C`) — it reads the To-be text only and says what is new, in the same three styles, with a Justification. An AI Justification given to several picked rows stays marked as AI text on each. AI texts made before this version are written anew when asked again (prompt version 2) — 실은 행도 AI 요약
- v2.3.76 — 2026-12-11: Assign: on the **New** tab the current row has **Matching As-is** (`R`) — up to five As-is paragraphs whose text (and, where vectors are stored, meaning ✦) fits that To-be row, each with where it is sent now. Pressing one (or `1`–`5`) opens **Send** with both sides picked; nothing is saved until you press `Enter` (move it there) or `Ctrl+Enter` (also send it). A find or filter that would hide the pick is cleared — 남은 것에 맞는 As-is를 거꾸로 찾기
- v2.3.75 — 2026-12-11: The bundle head row is gone from all three steps: the top bar carries the bundle — its title (press it for code, output language, your role and the bundle justification), output language, **Members** and a pencil for **Edit bundle**. Assign's paragraphs start 50px higher — 묶음 머리 줄을 상단 막대로
- v2.3.74 — 2026-12-11: Assign has a fourth tab, **New** (`N`): once every As-is is decided, a band scans the To-be Tree and lists the content that came from no As-is — whole paragraphs, and lines added to a paragraph that did receive one. `↑` · `↓` move, `Space` checks (`Shift + click` a range), `Enter` puts the rows in Excel and `X` leaves them out; `Ctrl+Z` undoes either. **Decided** shows each added row as the same card as Sent to — the To-be text is already its Change summary, and a justification goes to every selected card at once. In Excel such a row has `-` in the four As-is columns and sits after the row before it in To-be order; pressing its To-be number opens the paragraph. Sending an As-is to an added paragraph removes the row and says so (one `Ctrl+Z` brings both back). Export lists what is still undecided (**To-be only content to decide**) and Info counts **To-be only rows**; neither stops the download — New 탭: To-be에만 있는 내용을 훑어 Excel에 싣거나 뺌
  - **배포 메모 — Alembic `0023`은 `mappings.source_kind` CHECK에 `added` · `no_row`를 더하기만 한다. 지우거나 바꾸는 행 없음. postgres에서는 로컬에서 돌려 보지 못했다 — :4444 첫 배포 로그에서 0023 적용을 확인한다.**
- v2.3.73 — 2026-12-11: Assign: bottom sheet **Match** has one row per Sent to card (= Excel row): the As-is lines it covers → where they went (two lines into one To-be paragraph no longer fold into one), **Same text** · **Changed** and an orange dot (with a tip) for an empty Change summary or Justification. More cards of a paragraph follow with ↳, unsent lines get a row, whole-document rows are faint **from document** — Match를 카드 한 행씩
- v2.3.72 — 2026-12-11: Assign: an open **Pick list** · **Compare** button on the Sent to card keeps its theme fill under the pointer (its white label used to vanish on the light hover fill) — 열린 작은 단추 위에 올려도 글이 보임
- v2.3.71 — 2026-12-11: Assign: a sent paragraph shows where it went as plain text `→ 7.2`; an empty Change summary or Justification is an orange dot in that chip, no longer a **No justification** chip in front of it. A To-be paragraph shows a faint `←2` only when As-is paragraphs were sent there (no more 0) — 칩 정리: 보낸 곳은 글, 빈 칸은 점, To-be 0 없음
- v2.3.70 — 2026-12-11: The embedding and AI servers work with an empty token (`EMBED_API_TOKEN` · `AI_API_TOKEN`) when they ask for none — 토큰을 비워도 됨
- v2.3.66 · v2.3.69 — 2026-12-11: Assign: paragraph-row chips sit at the right edge; resting on the row a moment (or focus) slides them aside (slow–fast–slow) for the ⋯ — 칩을 줄 끝에, ⋯는 머물 때 칩이 비키며
- v2.3.67 — 2026-12-11: Assign: the find bar has a fourth kind, **Meaning** — lines that say the same in other words or in the other language, marked ✦. It uses the in-house embedding server: a filled dot means it works (press to turn off), an empty dot and **off** mean it is not answering — only this find stops, and it comes back by itself. How close a line must be follows the Similar level. Admin › AI has **Test embedding server**. A narrow find bar drops zero counts — 뜻으로 찾기
  - **배포 메모 — 켜려면 서버 `.env`에 `EMBED_ENABLED=true` · `EMBED_BASE_URL` · `EMBED_API_TOKEN` · `EMBED_MODEL`(한국어 · 영어 다국어 모델). 안 넣으면 칩만 off다. Alembic `0022`는 새 표 `line_vectors` 하나만 더한다(있던 행은 그대로, postgres는 :4444 첫 배포 로그에서 확인).**
- v2.3.65 — 2026-12-11: Assign: the **Compare** and **Pick list** boxes no longer leave the window — scrolling the card panel while one is open keeps it whole on the screen, and opening it with a key (`C` · `I` · `Shift+I`) first scrolls the card into view when it was out of sight — 비교 · 고르기 상자가 화면 밖으로 나가지 않음
- v2.3.63 · v2.3.64 — 2026-12-11: Pick lists: a Change summary or Justification that came from the AI or from Compare — or whose origin can no longer be checked — never becomes a candidate on Admin › Pick lists, even after someone edits it. Clear the field first to write a text of your own that can be gathered.
  - **배포 메모 — Alembic `0021`은 더하기만이다(`mappings.justification_derived`, 기본값 거짓). 있던 행을 지우거나 바꾸지 않는다.**
- v2.3.62 — 2026-12-11: Assign: every Sent to card — one card is one Excel row — now takes a **Change summary** and a **Justification** that people decide. The card shows the texts; the buttons carry an icon and a key: **Compare** (`C`) opens right by its button, changed lines only (or **All lines**), and **Enter as Change summary** puts the comparison in with its colours; **Pick list** (`I` · `Shift+I`) offers the admin's texts, the texts used in this bundle and the AI's, entered with `1`–`9`; **AI summary** (`Shift+C`) writes three styles in English and Korean when asked and points out numbers the documents do not have; **Edit** (`E` · `Shift+E`) opens a dialog with the comparison beside both texts. A text with a blank (`__`) opens the dialog to fill it. One save, one `Ctrl+Z`. A text entered before the paragraphs changed is marked, with **Keep as is**. New filter **No change summary**. Admin: **Pick lists** (was Justifications) — add, edit and switch off texts for both fields, and add what people wrote — 두 칸(Change summary · 사유)을 사람이 정하는 글로, 비교 · Pick list · AI · 고치기 창
  - **Excel이 달라진다 — Change summary 칸은 사람이 넣은 글만 나간다. 전에 저절로 채워지던 비교 글은 이제 빈칸이고, 바뀐 행의 빈칸은 Export 남은 일에 센다(받기는 막지 않는다, 사용자 결정 2026-12-11).**
  - **배포 메모 — Alembic `0020`은 더하기만이다(`mappings.change_summary*` 열 여덟 · `justification_phrases.field` · `listed`(전부터 있던 사유 문구는 목록에 그대로) · 새 표 `change_summary_suggestions` · `ai_jobs.kind` CHECK에 `change_summary`, `justification_phrases` 유일 제약이 `(field, text)`로). 지우거나 바꾸는 행 없음. postgres에서는 로컬에서 돌려 보지 못했다 — :4444 첫 배포 로그에서 0020 적용을 확인한다. AI 글의 품질은 가짜 AI로 배선만 봤다 — 사내 모델로 :4444에서 본다.**
- v2.3.61 — 2026-12-11: Assign: `Ctrl+Z` of a send no longer brings back a mapping to a document that has since been moved to As-is ("Is this To-be?" → Move) — it says someone changed it instead (before, the As-is paragraph came back as the target and showed in progress, Excel and the unchanged check). Splitting or joining a figure, caption, contents or history line now says why it cannot — 되돌리기가 As-is가 된 대상을 되살리지 않음
- v2.3.60 — 2026-12-11: Assign: when someone else's change makes the screen re-read while you keep sending, a re-read that finishes late no longer puts your newer sends back to unassigned (and the next send no longer fails with "someone changed this"). After a paragraph edit, if someone else changed the bundle meanwhile, both Trees are read again so the other Tree's menus are not stale. A table/figure send or its undo no longer re-reads both Trees every time — 다시 읽기 경합 고침
- v2.3.59 — 2026-12-11: Assign: the keys (`Shift+N`, `Shift+H`, `F2`, arrows) go to the Tree pressed last — after picking a To-be line, pressing the same As-is paragraph again or once on one of its lines takes them back to As-is (before, `Shift+H` still hid the To-be line and removed its mapping). The picked To-be lines stay the send target — 글쇠는 마지막으로 누른 Tree로
- v2.3.58 — 2026-12-11: Assign undo fixes: an edit that changed nothing (Shift+H twice fast on the same line) no longer takes a `Ctrl+Z` step, so the next `Ctrl+Z` does not undo an earlier edit of that document; the hide toast's **Undo** undoes only that hide — if something else was saved after it, it says so instead of undoing the later save; after reopening Assign, `Ctrl+Z` on a table/figure send takes the object and its mapping back together (it used to undo only the mapping and leave the object); an undo whose answer was lost and is retried is no longer applied twice — 되돌리기 차례 고침
- v2.3.56 · v2.3.57 — 2026-12-11: Assign table/figure gate fixes: sending a whole table or figure with **Assign** (replace) or **Deleted** also replaces what single lines inside it were sent to before (one `Ctrl+Z` brings everything back); picking only an As-is figure line opens the name box; `Enter` sends in either name box; the justification note goes with that send at once (closing puts it back); a send that is not a gate moves on like any send; lines picked meanwhile stay picked; a send pressed while the gate is asked waits for the answer; undoing after someone else edited the document says so — 게이트 보내기 흐름 고침
- v2.3.53 ~ v2.3.55 — 2026-12-11: Assign find: press the **Similar** count to choose how close a line must be — **Wide** (35%), **Normal** (60%, as before) or **Narrow** (80%), each with how many it would find; the browser remembers it. Documents without a match no longer pile up when you scroll and overlap like cards, every name readable. Moving to another As-is paragraph no longer rolls the To-be Tree to suggestion 1, only to where the paragraph was already sent — 찾기 유사도 수준 · 안 맞는 문서 포갬 · 추천으로 저절로 안 감
- v2.3.52 — 2026-12-11: Assign: reading the Trees no longer fails (500) when someone else's paragraph edit lands at the same moment — the paragraphs and their lines are read again when they disagree (also the object name box and the table/figure gate) — 동시 문단 조작 중 읽기 500
- v2.3.51 — 2026-12-10: Assign: sending a picked table or figure makes it an object first — pick a whole table by its box head (or a figure line) and **Assign** / **Also to…** opens a name box; **Send** raises it to its own object paragraph and maps that object in one go, and one `Ctrl+Z` takes both back (closing the box changes nothing). The name is prefilled with the document's language word (`표` · `그림` · `Table` · `Figure`) and the caption number (the word alone when there is none); the bundle's two most recent names of that kind are one click away, and the same name may repeat. When both sides are tables or figures there are two names, one shared by default (**Same name on both sides**). Some table rows still go as lines; a table that cannot become an object (it holds the paragraph's opening line, a WI frame, …) goes as lines with a one-line notice. Shift+N's name box uses the same prefill. New `POST /paragraphs/object-gate` · `/object-sends` · `/object-sends/undo` — 표 · 그림 게이트
- v2.3.50 — 2026-12-10: Assign: a table box head now works like a paragraph row — click picks every pickable line of the table (As-is: the lines to send, To-be: the lines to send to), double-click opens Preview at the table, and only the chevron folds it. A table inside a table/figure object has no head of its own (the object row already shows the name), so its cells come right under the row.
- v2.3.49 — 2026-12-10: Assign fixes from local testing. A table or figure object without a caption no longer swallows its first row or figure line — the object row's text is its caption or name, so every row shows when the object is opened (also with hidden lines shown). A paragraph whose first visible line is a figure (the WI Process Flow frame) keeps the figure as a line instead of an invisible title. With hidden lines shown, clicking the picked paragraph again folds it and it stays folded (it used to fold and spring open again). Right-clicking a table box's head or border opens the same table menu as its ⋯ (New paragraph here makes the table an object). The Jump mark of a grid table's first row sits inside the first cell instead of pushing the cells down a line.
- v2.3.48 — 2026-12-10: Assign: a mapping can go to a To-be **line**, not only a whole paragraph — double-click a To-be line like an As-is line (first click picks its paragraph and aims, second picks the line; Shift · Ctrl for more) and **Assign** / **Also to…** send to the picked lines. The chip and the SENT TO card read `2.1 · 1)`, the To-be line shows `← 7.2` and the link line ends at it (dashed to the paragraph row when folded). Excel: a line target's To-be Step No. is the line markers with the paragraph's place, `1), 2) (Chapter 2, 2.1)`; one row per To-be paragraph; Change summary and the unchanged check compare only the picked lines. **Hide** no longer asks — it removes the mappings to what it hides and says so in a toast with **Undo** (= `Ctrl+Z`); the attach/send confirm also counts mappings that follow their lines. A paragraph without a number takes a name at its number spot (click `·` or `F2`, ✎ marks a name) and Excel reads `Sample prep (Chapter 2, 2.1)` (As-is `Rinse (7.2)`). Figure, caption and table start lines can be picked: `Shift+N` makes the object, a To-be one can take a line mapping; As-is still sends content lines only. Same in both Trees — 줄 단위 매핑 · 새 문단 이름 · 그림 줄 고르기
  - **배포 메모 — Alembic `0019`는 더하기만이다(`mappings.target_line_id` 열 · 외래 키(`doc_lines`, CASCADE) · 색인, `target_kind` CHECK에 `line`, `(target_kind = 'line') = (target_line_id IS NOT NULL)` CHECK). 지우거나 바꾸는 행 없음. postgres에서는 로컬에서 돌려 보지 못했다 — :4444 첫 배포 로그에서 0019 적용을 확인한다.**

- v2.3.47 — 2026-12-10: Assign: a table or a figure (with its caption) can become its own paragraph right after the paragraph it sat in — **New paragraph here** on a figure or caption line, or the ⋯ on a table box head, opens a name box prefilled from the caption (`Table 1`). The object row shows a table/figure icon, the name and the caption. It starts unassigned (it does not inherit what the paragraph above was sent to — the box says how many lines), so it is mapped on its own. Object rows have **Rename…** and **Back into the paragraph**; `Ctrl+Z` undoes. Same in both Trees. Excel Step No. `Table 1 (6.1.1)`, As-is Simple Description is the caption. Inside an object the caption, figure and table lines count as content (compare, Batch, suggestions) — 표 · 그림 오브젝트
  - **배포 메모 — Alembic `0018`은 더하기만이다(`doc_paragraphs.name` 열, label 꼴 · 문단 조작 CHECK에 table · figure · make_object · release_object · rename). 지우거나 바꾸는 행 없음.**
- v2.3.46 — 2026-12-10: Assign: shown hidden lines and paragraphs are faded like a disabled menu item (same grey and transparency) and no longer brighten on hover; the cursor or pick lifts them a little — 숨은 것 = 메뉴 꺼진 항목 흐림
- v2.3.45 — 2026-12-10: Assign: with **Hidden lines** on, hidden lines and paragraphs are much fainter than assigned or non-content lines (back to near full on hover, focus or pick) so they stand out as hidden — 숨김 보기에서 숨은 것 더 흐리게
- v2.3.44 — 2026-12-10: Assign: tables in both Trees sit in a thin bordered box with a head `Table · n rows` (click to fold to the head). A table whose cells line up is drawn as a real grid — each cell's lines in their cell, still picked and opened like any line; a **Rows** table draws each row line across the columns. Tables with merged cells or a table inside stay a line list in the box; WI frame tables get no box. `/paragraphs` lines carry `cells` (row lines only) and tables carry `grid` — 표 범위 상자 · 칸 격자
- v2.3.43 — 2026-12-10: Reading WI: a step row whose first cell starts with an empty Word list paragraph (`2.1. …` under a blank numbered line) now opens its step — before, the blank number was put in front (`1. 2.1. …`), the step opened in one language only, and the letter rows under it (A, B, …) no longer paired with the other language, so an English bundle showed the Korean A, B too. A cell holding only the number keeps it. New uploads and **Re-read** — 빈 자동 번호 문단 뒤 단계 칸도 단계로(한/영 짝 숨김)
- v2.3.42 — 2026-12-10: Assign Preview: the To-be original works like the As-is one — a click on a paragraph picks that To-be paragraph in the Tree and scrolls there, hovering it points at the Tree paragraph and the As-is paragraphs sent there, and a To-be paragraph pointed at elsewhere gets the dashed outline on the To-be original — To-be 원본 문단 누르면 그 문단으로
- v2.3.41 — 2026-12-10: Assign: **New paragraph here** is `Shift+N` (was `N`) — 새 문단 글쇠 Shift+N
- v2.3.40 — 2026-12-10: Assign: menu items that would do nothing are off and clearly faded (icon and key too) — **Unassign** when the source has no mapping of its own, **Split here…** / **Join with next** when the server would refuse (`/paragraphs` lines carry `can_split` · `can_join`, the same check as the write). Keys: `N` **New paragraph here**, `Shift+H` hide/show, `U` **Unassign**, shown in the menus. Hiding the picked To-be paragraph while an As-is paragraph is picked now folds away like other hides — 효과 없는 메뉴 꺼짐 · 글쇠 N/Shift+H/U · 고른 To-be 숨김 움직임
- v2.3.39 — 2026-12-10: Assign: with hidden lines showing, hiding a paragraph's title line opens that paragraph — the title switches to the next line (in a bilingual document often the hidden other-language twin) and the hidden line now sits inside it, in both Trees — 숨은 줄 보기에서 제목 줄 숨기면 그 문단 펼침
- v2.3.38 — 2026-12-10: Assign: a paragraph with lines below shows a chevron like a title; one with nothing to open shows a dot that does not open. A short H press switches hidden lines on and off (holding still peeks). While hidden lines show, the picked paragraph opens if it holds hidden lines; switching them off scrolls the picked rows back into view — 쉐브론/점 구분 · H 짧게 켜고 끄기 · 숨은 줄 자동 펼침 · 끌 때 굴림
- v2.3.37 — 2026-12-10: Assign: a paragraph title cut off by 2L · 1L shows its whole text in a tooltip on hover or focus, in both Trees — titles that fit show none — 잘린 문단 제목 툴팁
- v2.3.36 — 2026-12-10: Assign: the title take-over shows what happened — the new title slides up into the paragraph row and the row flashes; its undo slides the old title down and the pushed-out line opens as a new paragraph with a flash. Also fixes the take-over not firing when a hidden line (an other-language twin title) sat above the visible title — 제목 대체 전환 효과 · 숨은 짝 제목 위에서도 대체
- v2.3.35 — 2026-12-10: Paragraph edits: **New paragraph here** on the line right under a numbered paragraph's title takes over the title instead of splitting — the paragraph and its number stay, the title line is hidden and the picked line becomes the title (an English title over its Korean translation). It is kept as two records, so one `Ctrl+Z` leaves the plain split and another goes back to the start. The edit response carries `edits` — 제목 바로 아래 새 문단은 제목 대체
- v2.3.34 — 2026-12-10: Assign: lines that go to **Deleted** — their own or inherited from the paragraph — are struck through like the paragraph row; before, only the row was — Deleted 줄 취소선
- v2.3.33 — 2026-12-10: Assign: paragraph edits move the eye — hidden lines and paragraphs fold away before the reload (a picked paragraph stays dimmed and fades instead), and paragraphs the edit creates (new paragraph, undo) open with one flash. Off with reduced motion — 숨기기 접힘 · 새 문단 반짝임
- v2.3.32 — 2026-12-10: Reading: the unnumbered-translation pairing of v2.3.30 also covers numbered body sentences (`6.2 In case that …` with its Korean translation on the next line) and paragraphs that are bilingual throughout — before, only a short title was paired, so sub-paragraphs kept the English sentence as the title. A short other-language title followed only by bundle-language body text still shows. New uploads and **Re-read** — 번호 붙은 문장의 번역 짝도
- v2.3.31 — 2026-12-10: Assign: the picked paragraph looks the same in both Trees (the To-be pick had only a bar); a multi-pick draws one thick outline around each run of adjacent picked paragraphs, the cursor inside keeps a thicker left bar. `Esc` with no find text, or a click on an empty spot of a Tree or the link strip, clears both picks — a kept pick left the To-be Tree dimmed, which read like hidden paragraphs — 두 Tree 고름 모양 통일 · 묶음 테두리 · Esc/빈 곳으로 고름 풀기
- v2.3.30 — 2026-12-10: Reading: in a document that alternates languages without numbering the second title (`1 Purpose`, then `목적` on the next line), the bundle-language title right under a numbered other-language title becomes the paragraph title and the other-language title starts hidden — before, a Korean bundle showed `1 Purpose` as the title with `목적` as a line under it. Not when the next line is a sentence (body text). Applies to new uploads and **Re-read** — 번호 없이 번갈아 적은 제목 짝을 문단 제목으로
- v2.3.29 — 2026-12-10: Assign: the To-be Tree picks several paragraphs like the As-is Tree — `Shift`+click for a range, `Ctrl`+click one by one (a plain click goes back to one). **Assign** · `Enter` · **Also to…** then send to all picked To-be paragraphs (one As-is to many), and the ⋯ menu opened on them hides or shows them all — To-be 문단 여럿 고르기(As-is와 같게)
- v2.3.28 — 2026-12-10: Assign: **N/A is gone** — out of scope is now hiding the paragraph (**Hide paragraph** on its ⋯), which already takes it out of progress, recommendations, Batch and Excel. The decision buttons, the As-is menu, the `N` key, the chip and the help lose N/A; mappings go to a To-be paragraph or Deleted; the Excel has no `N/A` rows and Info no `N/A rows` — N/A 대상 없앰, 범위 밖은 숨김으로(사용자 결정 2026-12-10)
  - **배포 메모 — Alembic `0017`이 기존 N/A 매핑 행과 그 AI 예시 행을 지운다(사용자 승인 2026-12-10, 그 대상은 미배정으로 돌아간다 — 범위 밖이면 다시 숨긴다). 운영은 0016이 매핑을 이미 비워 지울 행이 없고, 개발 스택 :4444에서만 지운다. CHECK `ck_mappings_target_kind` · `ck_mapping_examples_target_kind`를 paragraph · deleted로 좁힌다.**
- v2.3.27 — 2026-12-10: **One paragraph model for As-is and To-be.** Both sides are read by one parser into the same stored lines and paragraphs (number, title, level), drawn by one Tree and edited with one menu: **New paragraph here**, **Attach to paragraph above**, **Send to next paragraph**, **Hide/Show line · paragraph**, plus Split here… / Join with next and Read table as… — each one undo, Ctrl+Z too, with a confirm when mappings would be removed. Mappings point at paragraphs (or a line, or a whole document) and go to a To-be paragraph, Deleted or N/A; the Excel writes one row per target paragraph with Step No. from the paragraph label (an unnumbered paragraph takes the nearest numbered paragraph above, else the document title). Documents: **Re-read** and **Paragraph Excel** on both sides. Removed: the reference mapping sheet (Seed), the separate To-be section tree and its structure fixes, As-is groups and line reasons. Recommendation, Batch, unchanged and Change summary read paragraphs — 한 문단 모델(As-is · To-be 같은 파서 · 같은 문단 · 같은 조작), Seed 걷어 냄
  - **배포 메모 — Alembic `0016`이 기존 문서 · 매핑 · 손질 기록 · AI 제안과 Seed 묶음을 모두 지운다(옮기지 않음, 보통 묶음 · 구성원 · 직원 · 권한 · 사전은 남는다). backend가 기동 때 자동으로 적용하므로 운영 배포 ▶ 직전에 사용자 확인과 백업 덤프가 먼저다 — `docs/deploy/v3-0016.md`. 운영 v2.1.3(0012)에서 0013 → 0016이 차례로 돈다. 배포 뒤 문서는 다시 올린다.**
- v2.3.0 ~ v2.3.26 — 2026-12-08 ~ 10: 한 문단 모델 전의 개발 빌드 — 줄마다의 기록은 [`docs/history/CHANGELOG-archive.md`](docs/history/CHANGELOG-archive.md) "v2.3.14 ~ v2.3.26" · "v2.3.0 ~ v2.3.13"(크기 상한 때문에 먼저 옮김, 2026-12-11)

## v2.2.3 — 2026-12-07

- **범위**: v2.2.2 반짝임이 이미 골라진 묶음 줄 위에서는 거의 보이지 않던 것(사용자 2026-12-07 — 위가 선택되어 있어도 나와야 한다). `main`에서 바로.
- **배포 메모**: Alembic · API · env · 의존성 변경 없음. v2.2.0~v2.2.2를 운영에 올리지 않았으면 이 번호로 바로 올린다.
- **검증과 한계**: vitest · `npm run build` 경고 0, 브라우저에서 묶음을 고른 채 · 다른 줄을 고른 채 두 경우 모두 반짝임을 색으로 잼.

- v2.2.3 — 2026-12-07: Assign: the group row's flash on a line's first press is strong enough to see on a group already picked — a deeper tint and an accent ring for a moment — 이미 골라진 묶음 줄에서도 보이게 반짝임을 진하게 + 테

## v2.3.14 ~ v2.3.26 — 개발 빌드(2026-12-10)

한 문단 모델(v2.3.27) 바로 앞까지다. 루트 `CHANGELOG.md`의 `Unreleased (dev)`가 크기 상한을 넘어 먼저 옮겼다.

- v2.3.26 — 2026-12-10: Assign As-is: **Hide line** follows the same rule as To-be, now checked by the server — hiding a group's last bundle-language line is refused (`asis_line_hide_last`, with the N/A hint) and `/asis` lines carry `can_hide`; one shared rule for both sides. Figure lines no longer show a Hide/Show item that did nothing. With several lines picked, a hide that would empty the group is refused with a message instead of being greyed out — As-is 숨기기도 서버가 판정 (두 손질 도구 같이)
- v2.3.25 — 2026-12-10: Assign: To-be lines have the same **Hide line** / **Show line** as As-is lines (one shared menu item) — a To-be line read in the wrong language can now be hidden from, or shown in, Tree · recommendations · unchanged · Excel; text, order and mappings stay. Hiding the last bundle-language line of a section or group is off (the server refuses it too); a hidden line's menu has only **Show line**. One undo each, Ctrl+Z too. Deploy note: Alembic **0015** recreates `ck_tobe_edits_op` with `lang` — existing rows are untouched — To-be 줄 숨기기 · 보이기 (넘김 C2)
- v2.3.24 — 2026-12-10: To-be reading: a line directly under a section that starts with a typed or Word list number `1.` · `1.1.` · `1.1` · `①` opens a group there (key without the trailing dot) — so numbered steps can be targets and Excel writes `2 (6.2)`; not `1)` · `(1)` · `a.` · `가.` · bullets. In tables only a row's first cell with text opens one; not in Document information / Relationships, not year-like keys, and a section whose list restarts (the same key twice in one language) gets none. Applies to new uploads and **Re-read**; a hand-made group whose first line is now a read group's first line keeps its mappings on that group. **Start group here…** fills the key from the line's number — 줄 앞 번호로 To-be 묶음을 저절로 엶 (넘김 G3)
- v2.3.23 — 2026-12-10: Assign: a To-be line's menu has **Start group here…** — with a key, it splits the section from that line into a group (Excel Step No. becomes `key (section)`, e.g. `4 (Appendix 4)`); a group's first line has **Not a group start** to close it (its lines and mappings go to the previous group at the same level, or the section — confirm when mappings move). One undo each, Ctrl+Z too; a hand-placed start shows a `▸ key` tag; a key already used in the section is refused. Re-read puts hand-made groups back where their first line is. Also: `/tobe` no longer fails when a structure fix lands between its two reads. Deploy note: Alembic **0014** recreates `ck_tobe_edits_op` with `start_group` · `drop_group` — existing rows are untouched — 사람이 To-be 묶음을 열고 닫음 (넘김 G2)
- v2.3.22 — 2026-12-10: Admin Seeds: a reference-sheet To-be cell with line letters (`B, C (Chapter 1, 1.2)`) now imports to the groups with those keys in that section — one row per letter; a letter the section has no group for still goes to the section with a memo (no group is created). Recommendation check lifts a group answer to its section — Seed가 줄 글자를 같은 열쇠 묶음으로 (넘김 G5)
- v2.3.21 — 2026-12-10: Assign: To-be groups (the WI letter rows A, B, C-1 inside a step) can now be targets — open a section's text and its groups sit between the lines as rows (collapsed at first; the section row shows **Groups: n**), picked and sent like sections (Enter · Assign · Also). Excel: one row per target section — groups of the same section join their keys, `I, J (Chapter 3)`; with the section itself in the mix only the keys are written. Starting a new section at a group's first line takes the group (and its mappings) along. Recommendations lift a group target to its section for the previous-group bonus — To-be 묶음으로 보내기 · Excel 대상 섹션마다 한 행 (넘김 G1)
- v2.3.20 — 2026-12-10: Assign As-is: the "Split here…" dialog shows `Split by sentence · n pieces` when the line has more than one sentence — the server's sentence ends become the cuts, and pressing **Split** makes all pieces in one edit (one undo, Ctrl+Z too). The number stays on the first piece, later pieces inherit mappings, keys carry only pins. Split takes `cuts` beside `at`; `GET …/asis/lines/{id}/sentence-cuts` is read when the dialog opens — 문장마다 나누기 (넘김 C5)
- v2.3.19 — 2026-12-10: Assign Batch: a To-be section with only a title (no text in that language) is now compared by its title, and an As-is group that is only heading lines by those headings — so a chapter pair like `7. Procedures` → `6 Procedures` can be listed too (check before sending). Label-only titles (`Appendix 1`, `6.2`) are not compared; one-match / ambiguous / weak-text rules are unchanged — Batch가 제목만 섹션 · 제목 줄뿐인 묶음도 견줌 (넘김 I)
- v2.3.18 — 2026-12-10: Assign: a merged To-be section keeps its title text — after **Merge into previous section** / **Merge into parent section**, the old title shows as a line tagged **Merged title** where the section was (in the receiving section, or the section its first line now sits in), following chains; unchanged / Change summary compare, recommendation text, Batch same-text and AI examples read it too. Computed at read time (no storage change); undo brings the section title back. Not yet in To-be search — 합친 섹션의 제목 글을 남김 (넘김 C4)
- v2.3.17 — 2026-12-10: Assign: a To-be section with no section before it at its level (the first child, such as 6.1.3.1) can now be merged into its parent section — the section menu shows **Merge into parent section 6.1.3** where it was off; it does what **Merge into previous section** does (lines, sub-sections and mappings go to the parent, confirm when mappings move, one undo, Ctrl+Z too). A previous sibling that is not a same-level section still keeps it off. `/tobe` nodes carry `demote_into` — 윗섹션에 합치기 (넘김 C3)
- v2.3.16 — 2026-12-10: Assign: **Ctrl+Z** also undoes a To-be structure fix when that was the last accepted write of the screen — it undoes that document's last fix, opens the same confirm window as the document head's **Undo last structure fix** when mappings move back, and after a refusal (someone else's fix on top) the next Ctrl+Z goes to the write before it, like As-is edits; undoing from the head menu drops that fix from the Ctrl+Z order — Ctrl+Z가 To-be 구조 고침도 되돌림 (넘김 C1)
- v2.3.15 — 2026-12-10: Preview (and the Documents **Original** window): a flowchart drawn with Word shapes — an empty space before, because the page drawer cannot draw shape canvases — now shows as a picture the server redraws from the shapes (black and white, with a faint **Simplified** tag that explains on hover that colours and exact positions may differ); its place has the original size before the pages are laid out, so pages do not shift when it arrives. If it cannot be drawn, a hatched box of the same size says so with **Download original**. `GET /documents/{id}/drawings` · `/drawings/{key}.png` (members only); the Korean font NanumGothic (OFL) is now in the repository for it — 도형 흐름도를 서버가 그린 간이 그림으로 (넘김 H)
- v2.3.14 — 2026-12-10: Documents: **Re-read** on a ready To-be row builds its section tree again from the stored extraction with the reading rules of now (B1 · B2 · T2 …) — the file is not uploaded again. A window first shows the sections that change side by side (now · after) with the numbers (sections before → after, mappings kept · moved · merged · removed, structure edits removed); sections with the same number keep their id and mappings, a section that goes away hands its mappings to the section its first line now belongs to (removed only when there is nowhere to go — Target removed in Assign), To-be structure edits are removed. Nothing is written when nothing changes. A document read by an extractor before 11 is refused (upload it again). The unchanged check no longer skips WI line-node titles — **WI To-be documents uploaded before v2.3.13 should be re-read once** so their line nodes lose the copied title. `POST /documents/{id}/tobe-reread` — 저장된 추출로 To-be 다시 읽기 (넘김 B4)

## v2.3.0 ~ v2.3.13 — 개발 빌드(2026-12-08 ~ 09)

운영에 올리기 전 묶음의 앞부분이다. 루트 `CHANGELOG.md`의 `Unreleased (dev)`가 크기 상한을 넘어 먼저 옮겼다.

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
  - **운영 배포 2026-12-07.** 사용자가 사내 GitLab 파이프라인으로 올렸다(관리 > Updates가 이 줄을 읽어 운영 번호로 보인다).
- **검증과 한계**(dev `9c24c2dc`): pytest 1994(나머지 1986 병렬 · slow 8 직렬, 로컬 제품 예산) · ruff · vitest 1248 · lint · tsc · `npm run build` 경고 0, `FULL=1` 전체 스모크 ALL PASS 595(AI 꺼짐 SKIP 셋), 기반 스모크 ALL PASS, 배치 146 · 겹침 50 · 대비 ALL PASS. 설명서 그림은 바뀐 장면 둘(`assign-sheet` · `export`)만 다시 뽑음. SOP-00088 실문서의 To-be Preview 자리(6.2 · 6.7.4)는 이 맥에 문서가 없어 합성 시험으로만 — 개발 스택에서 확인 남음. 배포 CI의 slow 직렬 실행은 아직 러너에서 돌려 보지 못했다.

- v2.1.3 — 2026-12-07: Assign: the bottom sheet has an As-is paragraphs tab — the cursor's As-is document line by line as in the paragraph Excel (Group · Section No. · Text · Lang, indented, noise lines left out), the picked group strong; read only, no shortcut. The paragraph Excel now hides Line ID, Number note and Remark (values and the Line ID lock stay, import is unchanged) — 바닥 시트에 As-is 문단 탭 · 문단 Excel의 정보 열 숨김 (사용자 요청 · 결정 2026-12-07)
- v2.1.2 — 2026-12-07: Export and the Result preview sheet: a cell equal to the one right above (same group) now fades into it — lighter text and an almost hidden top line, so repeated As-is cells read like one merged cell; the file keeps every value — 시트 미리보기에서 윗칸과 같은 값은 병합된 듯 흐리게 (사용자 요청 2026-12-07)
- v2.1.1 — 2026-12-07: Assign: in a To-be SOP whose clauses are whole sentences used as headings (no text of their own, nor in their parent), pressing such a clause or its parent in the To-be Tree takes the Preview to its own heading instead of the top of the document or a line further down — the heading is looked for between the sections around it — 제 글 없는 조항 마디도 Preview가 그 제목으로 (사용자 결정 2026-12-07)
- v2.1.0 — 2026-12-07: The Layout submenu of the user menu (rail or bar, light or dark) shows beside the menu again — the menu that holds it no longer scrolls inside itself, which clipped the submenu away — 사용자 메뉴의 배치 하위 메뉴가 다시 보임

## v2.0.69 — 2026-12-06

- **범위**: v2.0.68 뒤 — 그림 · 표 줄을 누르면 Preview가 원본의 그 자리로(v2.0.69), 사용 설명서 그림 15장과 낡은 글 고침(문서만). 줄마다의 기록은 아래 그대로다.
- **배포 메모**:
  - v2.0.68이 운영에 아직 올라가지 않았으면 이 번호로 바로 올린다 — **아래 v2.0.68의 배포 메모(운영 DB 한 번 비우기 · 백업 확인 · `0011`이 `ai_jobs` rank_eval 행 지움 · env · 역할 다시 주기 · 씨앗 다시 넣기)가 그대로 적용된다.**
  - v2.0.68 뒤 Alembic 리비전 없음(새 리비전 · 기존 행 바꿈 없음). API는 As-is 표에 `xml_path`, To-be 줄에 그림 · 표 자리 `place`를 더해 보낼 뿐(읽기만). env · 의존성 · 베이스 이미지 변경 없음.
- **검증과 한계**(feat/preview-jump-figure를 dev와 합친 상태): pytest 1987 · ruff · vitest 1247 · lint · tsc · `npm run build` 경고 0, 스모크 `assign:,export:` 422 통과 · 새 단계 1 실패(시험이 묶음 내용 줄을 열지 않음 — 시험을 고쳐 ALL PASS 13), 배치 146 · 겹침 100(라이트 · 다크) · 대비 ALL PASS. 설명서 그림 15장은 시연 묶음으로 뽑아 눈으로 확인. `FULL=1` 전체 스모크는 v2.0.67에서 돌린 것(위 v2.0.68 항목)을 기준으로 하고 이번에는 바뀐 화면만 다시 봤다.

- v2.0.69 — 2026-12-06: Assign: pressing a figure or table row in the As-is or To-be Tree takes an open Preview to that figure or table in the original and outlines it for a moment (the picked group or section keeps its paint); a small figure/table mark on the row ("Show in Preview") opens the Preview tab and goes there — 그림 · 표 줄을 누르면 Preview의 그 자리로 (사용자 요청 2026-12-06)

## v2.0.68 — 2026-12-06

- **범위**: v2 첫 정식 업데이트 — v1(운영 v1.5.0)을 걷어 내고 새로 짠 v2(섹션 매핑) 2.0.0~2.0.68. 문서를 줄로 쪼개 번호 묶음으로 묶고(As-is 손질) → 묶음마다 To-be 섹션을 고르고(추천 · AI 보조 순위 · Batch · 찾기 · To-be 구조 바로잡기) → 9열 Excel(Change summary는 계산, Justification은 사람 사유). 줄마다의 기록은 아래 그대로다.
- **배포 메모**:
  - **운영 DB를 한 번 비운 뒤 올린다(사용자 결정 2026-12-03) — 운영의 v1 자료(v1.5.0 묶음 · 문서 · 매핑 · 검토 기록)는 모두 지워진다.** 비우지 않은 옛 DB에서는 backend가 `old v1 schema found …` 한 줄을 남기고 기동을 거절한다(자료는 그대로). 절차 `docs/deploy/v2-reset.md`, **비우기 전에 백업(`docs/deploy/backup.md`)이 있는지 확인**한다. 직원 · 부서는 HR 웹훅 동기화로 다시 채워진다.
  - Alembic은 v2 기준선 `0001`부터 `0013`까지 빈 DB에 처음부터 돈다. **기존 행을 지우는 리비전: `0011`이 `ai_jobs`의 `kind = 'rank_eval'` 행을 지운다** — 비운 운영 DB에는 그런 행이 없어 영향이 없다(이미 v2 자료가 있는 개발 스택 :4444에서는 옛 추천 점검 작업 기록만 지워진다). 나머지는 표 · 열을 더하기만 한다(`0013`: 표 `tobe_edits` · 빈 값 열 `tobe_nodes.retired_edit_id`).
  - env: `AI_SECTION_RANK_ENABLED`(AI 보조 순위, 기본 false — 켜려면 `AI_ENABLED`와 함께 true) 추가, `AI_AUTO_PREPARE` · `N8N_QUERY_URL` · `EQUIS_EDW_TABLE` · `EQUIS_DOC_URL_BASE` · `SOP_MAX_PDF_PAGES`는 compose에서 빠졌다(운영 `.env`에 남아 있어도 쓰이지 않는다). 권한 카탈로그는 v2 것(`bundle.create` 등)으로 바뀌었다 — 역할 · 부여는 DB를 비우며 함께 비므로 관리 화면에서 다시 준다.
  - backend 의존성: `pdfminer.six` 빠짐, `markitdown[docx,pdf]` → `markitdown[docx]`(PDF 업로드 없음). frontend 의존성 · 베이스 이미지 · Dockerfile 변경 없음. nginx는 JSON · CSS · JS gzip 설정만 더했다.
  - 정답표 씨앗(N13)은 운영에서 다시 넣는다(`docs/deploy/v2-seed.md`).
- **검증과 한계**(dev 4a8d965b = v2.0.67, 새 워크트리 · 로컬 — v2.0.68은 굴림만 바꿔 vitest 1231 · build · 스모크 `assign:` 389/389를 다시 봄): pytest 1982 + 규모 시험 따로 3 · ruff · vitest 1231 · lint · tsc · `npm run build` 경고 0. 스모크 `FULL=1`(가짜 AI 켠 채) 555 통과 · 6 실패 — 실패한 6단계는 글 추천 첫 후보를 가정하는 단계라 AI를 끄고 다시 돌려 ALL PASS 59, AI 단계 `assign:ai` · `seeds:ai` ALL PASS 29. 감사: 대비 ALL PASS(라이트 · 다크) · 배치 146 · 겹침 100(라이트 · 다크) · 긴 글 50 모두 통과. 기반 스모크 1 실패(`admin access as qa.lead` — 시드 권한 차이, 이 묶음 전부터 있던 것). 설명서 그림은 v2에서 아직 없다(글만, 그림은 다음 업데이트 때 장면을 더해 뽑는다).

- v2.0.68 — 2026-12-06: Assign: the scroll to a section revealed by a suggestion or a Batch row now glides there smoothly (still head at about 40% of the To-be pane; reduced motion jumps) — 추천으로 펼친 섹션 굴림을 부드럽게 (사용자 요청 2026-12-06)
- v2.0.67 — 2026-12-06: Export · Assign: the Change summary keeps only two unchanged words on each side of a change and folds the rest into "…" (deleted and added text stay whole), in Excel and in the previews — Change summary는 바뀐 곳 앞뒤 두 낱말만 (사용자 요청 2026-12-06)
- v2.0.66 — 2026-12-06: Assign: pointing a suggestion (click, 1/2/3, ↑↓) or a Batch row now scrolls the To-be Tree so the section head sits about 40% down the pane and its opened lines show below it, instead of just peeking in at the edge; a section already placed well is left still — 추천으로 펼친 섹션을 판 가운데쯤에 (사용자 요청 2026-12-06)
- v2.0.65 — 2026-12-06: Export · Assign: Change summary is no longer typed — it is computed from the Compare alignment for each row (deleted text red strikethrough, added text green, in Excel and in the previews; blank when unchanged; "Revised" when a person flipped an identical row to changed). Justification is the one human field: written per group (lines inherit), offered again from this bundle's and the shared phrases, multi-line with Shift+Enter; the bundle reason stays on the Info sheet only. The Batch tab gains a Justification view listing every distinct text (rows · groups, sort, filter) where changing one text rewrites every row with it in one save (Ctrl+Z once). The "No summary" chip and remaining-work row become "No justification" — 변경 요약 계산 · 사유 일괄 바꾸기 (사용자 결정 2026-12-06)
- v2.0.64 — 2026-12-06: Assign: the find bar adds a third kind, Similar — for a query of 3+ English words or 2+ Korean eojeol, lines sharing most of its pieces (e.g. "에탄올 70%로 닦는다" for "에탄올 70%로 문지른다") count as hits, marked with ≈ in front, painted fainter, counted as "Similar n" and visited after Exact and In order — 찾기 Similar (사용자 결정 2026-12-06)
- v2.0.63 — 2026-12-06: Assign: pointing a suggestion card (click, 1/2/3 or ↑↓) opens that To-be section in the tree — its document and parents unfold, its lines open, and the To-be focus moves there; what Enter sends is unchanged — 추천 카드 누르면 섹션 펼침 (사용자 요청 2026-12-06)
- v2.0.62 — 2026-12-06: Assign: clicking a Batch row opens and shows both the As-is group and its To-be section; the decision buttons read Unassign (was Clear) and Mark Deleted (was Deleted) with a one-line tooltip on what each saves; a find with no hit shows a clear "no result" state in that tree, and a To-be pick hidden by the find no longer stays highlighted or receives Enter (it comes back when the find is cleared) — Batch 양쪽 펼침 · 라벨 구분 · 결과 없음 (사용자 요청 2026-12-06)
- v2.0.61 — 2026-12-06: Assign: the find bar now matches text inside To-be section lines too — a section hit by its lines opens just those lines, painted, the rest folded into "+ n more" (same rule as As-is); while finding, link lines are drawn only to sections the find hit, so suggestion lines to unrelated section titles no longer get in the way — To-be 문단 찾기 · 찾는 동안 선 거름 (사용자 요청 2026-12-06)
- v2.0.60 — 2026-12-06: Assign: fix a misread To-be structure in the To-be Tree ⋯ menus without re-uploading — move a section's edge line to the previous/next section, start a new section at a line, merge a section into the previous one (its mappings move there after a confirm), fix a section's number and title; a small "edited" mark shows who changed what, and the document head ⋯ undoes the last structure fix (one per document, separate from Ctrl+Z). Line order never changes; only the bundle's output language lines move. **Deploy note: Alembic 0013 adds the table tobe_edits and the nullable column tobe_nodes.retired_edit_id — no existing row changes.** — To-be 구조 바로잡기 (사용자 결정 2026-12-06)
- v2.0.59 — 2026-12-06: Assign: new right-column tab Batch (B) lists unsent groups whose content equals exactly one To-be section letter for letter (numbers, bullets, spacing and a closing period aside; ambiguous ones only counted), and sends the picked ones in one save — one Ctrl+Z takes the whole batch back, groups sent meanwhile are skipped and counted — 섹션과 글자까지 같은 묶음 일괄 보내기 (사용자 결정 2026-12-06)
- v2.0.58 — 2026-12-06: Assign: when the find bar matches text inside a group's content lines, the As-is Tree opens just the matching lines and paints them (the rest folds into "+ n more"); stepping to such a group scrolls to its first hit, and clearing the bar puts the groups back as they were — As-is 찾기는 걸린 문단을 펼쳐 칠함 (사용자 요청 2026-12-06)
- v2.0.57 — 2026-12-06: Assign: while the AI rank is still coming, Enter (and Assign / Also to…) sends a section you picked in the To-be Tree right away, its line flowing as usual; with no picked section Enter and 1/2/3 still wait for the rank — 고른 섹션이면 기다리는 동안에도 Enter (사용자 승인 2026-12-06)
- v2.0.56 — 2026-12-06: Assign: while the AI rank is still coming (Enter waits), a section picked in the To-be Tree shows its line at once as a still, lighter accent line, which starts to flow once Enter is free — AI 순위를 기다려도 고른 섹션의 선은 바로 (사용자 요청 2026-12-06)
- v2.0.55 — 2026-12-06: Assign: a key send (Enter, 1/2/3) marks the sent group (✓, an accent bar filling under the row, the saved card and line rising) for about 0.4 s, then glides to the next unassigned group (smooth scroll when near, the Send tab sliding in); J/K or a click during the pause goes where you say, a second Enter only hurries the move; reduced motion keeps a short pause without movement — Enter 뒤 확정 표시 · 부드러운 넘어가기 (사용자 요청 2026-12-06)
- v2.0.54 — 2026-12-06: Assign: a group that already has a saved target no longer fetches suggestions or draws suggestion lines by itself; the Send tab shows "Get suggestions", which loads them (AI rank included) on click — 저장된 묶음은 추천 받기를 눌러야 추천 (사용자 요청 2026-12-06)
- v2.0.53 — 2026-12-06: Assign: saved (solid) and suggestion (dotted) link lines are grey, the dots larger and wider apart; the Enter line uses the theme accent; the ↑ n / ↓ n chips sit next to the row the lines start from instead of the band edges — 선은 회색 · 점선 성기게, Enter 선 테마색, ↑↓ 칩은 고른 줄 곁 (사용자 요청 2026-12-06)
- v2.0.52 — 2026-12-06: Assign: lines that follow their group fade slightly and show only a small follow icon (the target is in its tooltip); a line's own chip shows just the last section label ("→ 5.1", full path in the tooltip); the Korean inspector button reads "Compare" — 따르는 줄은 흐린 글 + 아이콘, 줄 칩은 짧게, 견주기 → Compare (사용자 요청 2026-12-06)
- v2.0.51 — 2026-12-06: Assign: saved link lines are solid and one step darker than suggestion lines; the flowing dashed line now shows where Enter will send (the pointed suggestion, else the section picked in the tree, else the first suggestion — from the picked lines when lines are picked) in its own violet tone — 저장 선은 실선, 흐르는 점선은 Enter가 보낼 곳(보라) (사용자 요청 2026-12-06)
- v2.0.50 — 2026-12-06: Assign: with an As-is line (paragraph) picked inside a group, F fills the find bar with that line's text (clipped to 80 characters on a word boundary) instead of the group heading — 문단 줄을 고르고 F → 그 줄 글 (사용자 요청 2026-12-06)
- v2.0.49 — 2026-12-05: Assign: an As-is line sent to its own To-be section now starts its link line at that line (the group's target stays on the group row; a folded group draws from the group row), and picking a line inside a group tones the group row down like its ancestors — 줄 하나만 따로 보낸 선은 그 줄에서, 줄을 고르면 묶음 줄은 조상 톤 (사용자 승인 2026-12-05)
- v2.0.48 — 2026-12-05: Assign: 보낸 곳(확정) 선은 As-is → To-be로 흐르는 점선(움직임 줄이기면 실선)이고 추천 · 가리킨 추천 · 호버 선은 한 단계 낮은 톤. 끝이 하위 항목(맨 위 절 · Chapter 아래)인 선은 다른 색(청록). 하위 항목을 고르면 조상 줄은 한 단계 낮은 선택 톤. 화면 밖 ↑n/↓n도 같은 톤 규칙. 틈으로 간 선 끝을 ↑/↓로 따라갈 때 엉뚱한 줄로 가던 것 고침.
- v2.0.47 — 2026-12-05: Assign: As-is 줄 · To-be 섹션을 고르면 접힌 자손을 끝까지 펼치고 그 줄의 내용(줄 글 · 섹션 글)을 저절로 연다 — 저절로 연 내용은 Tree마다 하나라 다음 줄을 고르면 닫힌다(→ 로 연 것은 남음, 긴 내용은 20줄 + show all). 펼치기 · 접기는 160ms 아코디언 움직임(움직임 줄이기 설정이면 없음).
- v2.0.46 — 2026-12-05: Assign: 진행 띠에 **번호 튐 n** 거름 칩 — 누르면 번호 튐 묶음만(조상 흐리게 · "⋯ n hidden"), j/k로 그 사이를 옮긴다. 띠의 "번호 튐 n곳" 알림을 누르면 같은 거름이 켜지고 커서가 첫 번호 튐으로 간다. 줄 ⚠ 툴팁에 앞 번호 → 이 번호.
- v2.0.45 — 2026-12-05: Assign: AI 순위를 기다리는 묶음은 추천 자리에 글 목록 대신 점 넷과 "AI 순위 확인 중"만 보이고, 그동안 1 · 2 · 3 · Enter · Ctrl+Enter와 Assign · Also 단추가 쉰다(20초 넘거나 실패하면 글 추천). 목록이 나타나기까지 0.9초(보낸 묶음) · 0.4초(안 보낸 묶음). 추천 응답에 묶음마다 ai_pending.
- v2.0.44 — 2026-12-05: Assign: 고른 줄(마지막으로 고른 Tree)에서 F를 누르면 그 줄 제목 글(번호 뺀)이 찾기 칸에 들어가 Both로 찾는다. 찾는 동안 맞는 줄이 없는 문서는 흐린 점선 테두리의 이름 줄만 남는다.
- v2.0.43 — 2026-12-05: Assign: Tree 줄을 Shift · Ctrl/⌘로 누르거나 Shift를 누른 채 끌어도 글자 범위가 칠해지지 않고 고르기만 바뀐다(글자 긁기는 Alt 그대로). 끌기 상자도 Shift 누름으로는 끌기를 시작하지 않는다.
- v2.0.42 — 2026-12-05: Assign 호버(0.12초 머묾) · 키보드 초점으로 이어진 곳을 점선 테로 짚는다 — As-is 줄 → 보낸 To-be 섹션 · Preview 종이 문단 · 시트 행, To-be 섹션 → 보낸 As-is 묶음(받은 수 툴팁 "from 7.1 · 7.2"), 보낸 곳 칩 · SENT TO 카드 → 경로 툴팁 + 섹션, 추천 카드 → To-be Tree 섹션(고르지 않음), 시트 행 → As-is 줄, 종이 문단 → 그 묶음(누르면 커서). 상태 칩은 할 일을 영어 툴팁으로, 진행 수 · 거름 칩은 내역 툴팁. 판 밖이면 굴리지 않고 가장자리 **↑/↓ n more**(시트가 열리면 시트 위).
- v2.0.41 — 2026-12-05: Assign **Preview** To-be 판에 To-be 원본(올린 DOCX)을 As-is와 같은 종이 모양으로 그린다 — 보낸 섹션은 진하게, 가리킨 추천 · 고른 섹션은 옅게 칠하고 따라 굴러간다. 짚는 차례는 사람이 가리킨 추천 → 나무에서 고르거나 두 번 누른 섹션 → 보낸 곳 → 첫 추천(사람이 나중에 한 것이 이긴다). 원본에서 섹션 자리를 못 찾으면 문서 맨 위와 판 머리의 흐린 **Section not found in the original**. 판마다 최근에 본 문서 넷까지 다시 그리지 않는다. 새 API `GET /documents/{id}/tobe-places`(자리 · 자동 번호, 읽을 때 셈 — 스키마 그대로).
- v2.0.40 — 2026-12-05: Assign — 키보드로 쓴 뒤 As-is · To-be Tree 칸 가장자리에 파란 테가 틈 줄 · 문서 경계에서만 조각으로 보이던 것. 칸에 커서 · 고른 줄이 있으면 그 줄에 초점 테를 그린다
- v2.0.39 — 2026-12-05: Export **남은 일**이 Tree 줄 두 칸으로 — 묶음마다 번호 · 머리 글 · 칩(Partial · No summary) · 줄 끝 **Assign →**(요약만 비었으면 **Write summary →**), 줄을 누르면 그 묶음으로 Assign이 열린다. 머리 줄 "n left before the file is complete" · 항목별 수 · **Go to Assign →**, 묶음 없는 항목(문서 · 아이콘)은 수와 Go 한 줄. 시트 탭 · 범례 · Download는 표 위 한 띠. Export 미리보기 응답 `unresolved[].groups`(앞 200개) · `groups_truncated`를 더함(기존 필드 그대로).
- v2.0.38 — 2026-12-05: Assign 두 Tree 위 **찾기 줄 하나**(`/`): 입력 · **Exact n** · **In order n** · Both/As-is/To-be · ↑↓(Enter · Shift+Enter), Esc 지움. 대소문자 · 연속 공백 무시, 번호 · 한글도, 붙은 그대로 맞으면 진한 형광 · 낱말이 차례로 맞으면 옅은 형광, 본문에서만 맞으면 제목 끝에 흐린 **in text**. 찾기 · 띠 거름 칩은 같은 **거름 보기** — 맞는 줄 + 위 조상(흐리게) + 빠진 줄은 **⋯ n hidden**(누르면 그 자리만 펼침), 커서 줄은 남음, 조상 줄은 J/K · 범위 고르기에 들지 않음. 거르는 동안 접기 쉐브론은 숨김. 연결선은 빠진 마디면 ⋯ 줄에 닿는다.
- v2.0.37 — 2026-12-05: Assign **Preview** 탭이 위 As-is / 아래 To-be(To-be 원본은 다음 판 — 자리 문구), 사이 손잡이로 높이(기억, 두 번 누르면 반반), 판 머리에 문서 · 짚은 번호 · ⤢. **`O`** 다시 = 위아래 → As-is만 → To-be만. Tree 줄 두 번 누르기 = 그 문서만 크게(To-be 마디면 그 마디의 문서). 탭 줄 **⧉** = 떠 있는 창(끌기 · 모서리 크기 · 기억, Esc로 안 닫힘), **▥** = 2240px부터 다섯째 칸(좁히면 저절로 탭). 1080~1279에서는 보기 고르기를 판 머리 · `O`로만.
- v2.0.36 — 2026-12-05: To-be 문서를 지워 매핑이 사라진 As-is 묶음에 **Target removed** 칩(주황, 칩 맨 앞) — 호버하면 어느 문서를 언제 누가 지웠는지. 새로 보내거나 지운 뒤 그 대상을 한 번이라도 손대면(보내기 · Clear · 되돌리기) 사라지고, As-is 문서를 지울 때는 생기지 않는다. 바닥 시트 Match에도 같은 칩. `GET /mappings` · 저장 응답의 `groups[].target_removed`(스키마 그대로 — 지우기 기록 payload에 대상을 더함).
- v2.0.35 — 2026-12-05: Assign **Send** 탭이 인스펙터로 — 머리(문서 · 번호 + 제목 · 상태 알약, 덧붙일 사유는 머리 ▾) → 묶음 글 상자 → **✓ SENT TO** 카드(파란 칠, 호버 × 빼기, 사유 · 바뀌지 않음 · Compare · Change summary) → **SUGGESTED** 카드(점선 테, 가리킨 것은 실선 테 + 글 3줄) → 문서 거름. 추천 목록은 점 넷이 움직이다 페이드로(보낸 묶음 0.6초 · 안 보낸 묶음 0.15초, 움직임 줄이기 설정이면 바로). **추천 고르기가 두 번으로 — 카드 누르기 · 1/2/3 · ↑↓ 첫 번째 = 가리키기(To-be 마디 칠 · 진한 선이 따라감), 같은 것 한 번 더 = 보내고 다음 미배정, Enter = 가리킨 것(처음엔 1)**. 보낸 뒤 가리킴은 풀린다.
- v2.0.34 — 2026-12-05: Assign 바닥 시트 두 탭 — **Result preview**(`Space`: 누르고 있으면 보는 동안만, 탁 누르면 열어 둠, 첫 시트 9열 중 지금 As-is 문서 행, 커서 행 진하게) · **Match**(`M`: As-is 묶음 글 → 간 To-be 섹션 경로 · 제목 · 첫 줄, 안 보냄 "— not assigned yet", No summary 태그, 행 누르기 = 커서, 섹션 누르기 = To-be Tree 그 마디). `Esc` 닫힘, 손잡이로 높이 30~90%(기억), 열려 있어도 Enter · 1/2/3 · J/K 그대로, 커서 줄은 시트 위로 굴러 온다. **`Space`는 더 이상 묶음 줄을 펼치지 않는다 — → · ←**. Export 미리보기 API에 선택 인자 `around_group`(긴 묶음에서 그 둘레 행).
- v2.0.33 — 2026-12-05: Assign 두 Tree 사이 선 띠에 연결선 — 커서 묶음 → 보낸 곳 실선 · → 추천 옅은 점선, 0.12초 머문 호버 묶음 → 회색 점선. 두 끝이 화면 안일 때만 긋고 밖이면 **↑ n · ↓ n**(누르면 그쪽으로 굴림). 커서 묶음과 상관없는 To-be 마디는 흐리게(보낸 곳 · 조상 · 추천 1~3 · 고른 곳만 밝음, 보낸 곳도 추천도 없으면 흐리지 않음), 보낸 마디에 하늘색 막대 + `← 7.2.1`, 커서를 옮기면 To-be Tree가 보낸 곳(없으면 추천 1)으로 굴러간다(사람이 굴린 뒤로는 빼앗지 않음).
- v2.0.32 — 2026-12-05: Assign이 배치 B로 — 찾기 줄 / As-is Tree │ 선 띠 │ To-be Tree ‖ 끄는 경계(360~720px, 기억 · 두 번 누르면 기본) ‖ 오른쪽 칸 **Send**(S) · **Preview**(O) 탭, 판단 단추(Assign · Also · Deleted · N/A · Clear)는 바닥 고정, `]`로 44px 아이콘 막대로 접기. 아래로 나누던 원본 판과 1180px 아래 자리 바꾸기는 없어지고 원본은 Preview 탭에. 띠는 한 줄(진행 · 거름 칩 · Next unassigned · 짧은 안내 · Undo · Export, **Paragraph Excel**은 As-is Tree 머리로), 묶음 사유는 머리 줄 ▾. 1080 좁은 모드(단계 레일 48px · 띠 단추 아이콘 + 키), 2240부터 글자 한 단계, 2560에서 멈추고 가운데. **To-be 마디 두 번 누르기는 더 이상 보내지 않는다** — 두 Tree 모두 두 번 누르기 = Preview, 보내기는 Enter. Admin 역할 줄이 1080에서 겹치던 것.
- v2.0.31 — 2026-12-05: Assign의 두 Tree(이름 **As-is Tree** · **To-be Tree**)가 같은 줄 부품으로 그려진다 — 줄 28px · 깊이마다 14px 들여쓰기, 아래 마디가 있으면 쉐브론(접기) · 없으면 점, 글 2줄까지(판 머리 **2L / 1L**, 두 Tree 함께 기억), 문서 머리 32px와 문서 사이 띠, 호버는 바탕만. 상태 칩은 영어 하나 + n(차례 No summary › Split › 보낸 곳 › Deleted · N/A, +n 호버 · 누르기 = 팝오버), Unassigned 칩은 없어지고 남은 수는 문서 머리. 커서 줄(또는 마지막으로 고른 To-be 마디)의 글은 → / ←로 펼치고 닫는다. 다음 미배정(G · 보낸 뒤)은 접힌 묶음 안도 찾아 펼친다.
- v2.0.30 — 2026-12-05: Icons 이름 · Documents Plant · Instrument가 그 자리에서 고치는 편집 칸(평소 글만, 호버 테두리 · 연필/▾, Enter 저장 · 다음, Esc 되돌림) — Icons의 **Save** · **Clear** 단추는 없어지고 빈 칸 + Enter가 지우기. Documents 줄은 Plant · Instrument 열이 고정되고 머리 줄에 *optional*, 빈 칸은 흐린 "+ Plant", 주황 확인 알림과 Assign 띠의 plant 알림은 흐린 ⓘ 안내로.
- v2.0.29 — 2026-12-05: Bundle 목록이 카드형 기본(번호 · 언어 · 내 역할 / 제목 두 줄 / 진행 막대 · 수 · 문서 수 / 멤버 이름 · 바꾼 날), ▦ / ☰로 목록형과 바꾸고 고른 보기를 기억한다. 목록 API에 `member_names`(owner 먼저) 더함.
- v2.0.28 — 2026-12-04: Assign — 커서를 다른 묶음으로 옮긴 뒤 **Also to…**(`Ctrl+Enter`)가 앞 묶음에서 나무로 고른 섹션으로 보내던 것. 지금 묶음에서 고른 섹션만 쓰고, 없으면 단추가 꺼진다
- v2.0.27 — 2026-12-04: Assign 원본 보기 — 같은 문서를 다시 그리면(숨은 줄 보기 등) 배율 · 쪽 칩 · 칠이 옛 그림에 남던 것. 새 그림을 따라간다
- v2.0.26 — 2026-12-04: Assign 원본 보기 — 원본을 연 채 문서 경계를 넘었다가(J/K) 그 문서를 다 그리기 전이나 그리지 못한 뒤 앞 문서로 돌아오면 "불러오는 중"에서 멈추던 것. 그려 둔 원본을 다시 붙인다
- v2.0.25 — 2026-12-04: Assign 고르기 판의 **Original**(글쇠 `O`)로 As-is 원본 DOCX를 종이 모양으로 보고, 고른 번호 묶음의 문단 · 표 칸이 칠해져 따라간다(넓으면 아래 시트, 1180px 아래는 To-be 나무 자리 — `/`나 섹션이 필요한 보내기는 원본을 닫고 나무로). Documents 행 **Original**은 같은 그림을 창으로. 원본 파일 길 `GET /documents/{id}/file`(구성원만). 사용자 결정 2026-12-04 U-g
- v2.0.24 — 2026-12-04: 상단 AI 목록의 추천 점검 줄은 점검 탭을 열 수 있는 사람(`reference.manage`)에게만 링크, 배정 화면이 남의 쓰기로 revision이 건너뛰면 다시 읽음, 바뀐 것 없는 **Edit bundle** 저장은 revision을 올리지 않음
- v2.0.23 — 2026-12-04: AI 보조 순위 — 늦게 끝난 옛 예시 색인 짓기가 새 색인을 덮지 않음, 저장 뒤 낡은 색인이면 다시 지어질 때까지 기다린 뒤 새 해시로 작업을 쌓음(빗나간 작업 · 'AI 기다림' 멈춤 없음), 같은 묶음 추천 요청 둘이 동시에 와도 작업을 한 번만 쌓음. AI를 끄면 추천 점검이 'Running' 대신 **Not finished**로
- v2.0.22 — 2026-12-04: Seed 가져오기 — 다른 관리자가 먼저 고쳤으면 가져오기가 거절된다(화면이 읽은 revision 그대로), 가져오기 창의 '칸 없음' 경고가 고른 열로 다시 셈(필수 역할은 서버가 보낸 값), 긴 공통 근거가 행마다 복사되지 않음(묶음 사유 상한까지), xlsx를 읽는 동안 DB 연결을 놓음, 구성원이 아닌 Seed는 링크 대신 글과 안내
- v2.0.21 — 2026-12-04: 관리 › Icons에 뺀 것 목록과 **Restore**(`POST /admin/icons/{md5}/restore`, `reference.manage`), 공식 Template을 올리면 그 그림의 뺀 종류도 후보로 되살아나 이름 · 그림이 채워진다(사용자 결정 2026-12-04 U-e). 사전에 들어간(active) 종류는 그대로
- v2.0.20 — 2026-12-04: Documents 행의 **Open in Assign**(또는 파일 이름)으로 그 문서를 연 Assign에 간다(사용자 결정 2026-12-04 U-f) — As-is면 첫 번호 묶음을 고르고 왼쪽을 그 문서로, To-be면 오른쪽 나무를 그 문서로 굴린다. 주소 `?doc=<id>`(`?group=`이 먼저), Ready가 아니면 꺼짐
- v2.0.19 — 2026-12-04: 추천 점검의 AI 작업이 사람 작업보다 먼저 돌던 것 — 점검 전용 낮은 우선순위로 사람의 순위 · 미리 돌리기가 늘 먼저, 점검 한 번은 요청 하나(상단 AI 목록에 "n bundles" 한 줄). 상단 목록은 최신 요청 50개를 SQL로 세어 큰 점검이 다른 요청을 밀어내지 않는다(`/api/ai/jobs/recent`에 `bundles`)
- v2.0.18 — 2026-12-04: **Edit bundle** 창 아래에서 묶음을 지운다(owner · `bundle.admin`만, 휴지통 없이 바로 — 사용자 결정 2026-12-04 U-d). 확인 창이 지워질 문서 · 매핑 수와 "먼저 Excel을 받아 두세요"를 보이고, 묶음 제목을 그대로 쳐야 지우기가 켜진다. 묶음 응답에 `can_delete` · `n_documents` · `n_mappings`
- v2.0.17 — 2026-12-04: To-be WI 단계 표에서 바로 앞 라벨 행과 같은 라벨이 다음 행에 다시 적히면(그림 행마다 라벨을 되적은 꼴) 새 마디 `A#2`를 열지 않고 그 마디의 이어짐으로 읽는다. 사이에 다른 라벨이 끼면 전처럼 `#2`와 경고. **이미 올린 To-be는 지우고 다시 올려야 반영된다**
- v2.0.16 — 2026-12-04: backend 앱 로그(`app.*`)의 INFO가 서버 로그에 찍힌다(전에는 루트 WARNING으로 버려져 업로드 · 템플릿 · 내보내기 줄이 안 보였다). 측정 로그 `app.timing`은 JSON 한 줄 그대로, 두 번 찍히지 않는다. INFO 11곳은 id · 수 · 코드만 싣는다(원문 없음)
- v2.0.15 — 2026-12-04: WI 장비 표의 머리가 `Manufacturer/ Model` 한 칸이어도 기기를 읽는다(실제 WI 37개가 이 꼴이라 표에서 읽은 기기가 0이던 것). 값은 줄바꿈이면 첫 줄 제조사 · 나머지 모델, 아니면 `/`로 한 번, 그것도 없으면 전체가 모델. **이미 올린 To-be는 지우고 다시 올려야 반영된다**
- v2.0.14 — 2026-12-04: As-is 손질이 남의 손질 뒤 낡은 판으로 다시 보내져 보지 못한 결과 위에 적용되던 것 — 줄에 설 때 본 판으로 보내고, 남이 먼저 손질했으면(409) 다시 보내지 않고 다시 읽어 토스트 한 줄(같은 낡은 판으로 줄 선 손질은 함께 버림). 손질 되돌리기(Ctrl+Z)는 내 손질만 — 마지막 손질이 남의 것이면 화면이 낡았어도 같은 사유로 거절
- v2.0.13 — 2026-12-04: Seed 묶음에서 사람이 **Clear**로 지운 대상은 참고 매핑표를 다시 가져와도 빈 채로 둔다(새 표 `seed_clears`, Alembic 0012 — 표 하나 더하기만, 기존 행 그대로). 그 지우기를 되돌리면 표시도 풀린다
- v2.0.12 — 2026-12-04: To-be 한/영 두 반쪽이 같은 언어로 읽혀 섹션이 `#2`로 한 번 더 생기던 것 — 두 반쪽(SOP 세트 둘 · WI 같은 번호 Chapter 표 둘)이 둘 다 en이고 한국어 줄 비율 차이가 20%p 이상이면 큰 쪽을 ko로, WI 짝은 글 다수결을 스타일 꼬리보다 먼저. 한 언어 문서와 원문 오기(같은 Chapter 두 번)는 전처럼 경고로 남는다. **이미 올린 To-be는 지우고 다시 올려야 반영된다**
- v2.0.11 — 2026-12-04: As-is ⚠(번호 차례 튐)를 언어와 상관없이 바로 앞에 열린 번호와 견준다 — 한글 문서의 영어 표지 판 번호 · 사양표 값 칸도 잡힌다(실자료 34개: 새로 잡는 곳 8 · 잃는 곳 0 · 헛잡음 0, 사용자 결정 2026-12-04 U-a)
- v2.0.10 — 2026-12-04: 화면 용어 — 정답표 → 참고 매핑표(en reference mapping sheet), ko 화면에서도 Template · Plant · Instrument · Common · Seed(관리 탭 Seeds · Templates · Plant · Instrument), 설명서 Seeds 절에 세로 병합 칸 우회 안내. ko 문구에 옛 낱말이 다시 들어오면 i18n 시험이 막는다(사용자 결정 2026-12-04 U-b · U-h · U-c)
- v2.0.9 — 2026-12-04: 정답표 씨앗 · 추천 점검(N13) — 관리 › Seeds에서 씨앗 묶음을 만들고 실사례 정답표 xlsx를 가져와 사람 확정 매핑(origin seed)으로 넣는다(네 꼴 머리 자동 찾기, 열 확인 뒤 Import, 다시 가져오면 씨앗 행만 바뀜). 관리 › Recommendation check는 글자 겹침 · AI 순위의 1 · 3순위 맞음을 숫자로만 남긴다(씨앗과 내가 열 수 있는 묶음만). Alembic 0011(더하기만). 실자료는 운영에서만 — docs/deploy/v2-seed.md.
- v2.0.8 — 2026-12-04: AI 보조 순위(N12) — 확정한 매핑을 본보기로 사내 모델이 섹션 추천 후보의 순위를 다시 매긴다(AI 꼬리표, Deleted? 칩, 상단 바 AI 작업). 새 env **AI_SECTION_RANK_ENABLED**(기본 false — 첫 운영 배포는 끈 채로, 씨앗 점검 숫자를 본 뒤 켠다). 꺼져도 추천은 글자 겹침으로 그대로. Alembic 0010(ai_jobs · ai_suggestions · mapping_examples, 더하기만).
- v2.0.7 — 2026-12-04: 아침 답 반영 — bundle.admin도 구성원을 넣고 뺀다(owner가 퇴직한 묶음), v2가 안 쓰는 설정 · 의존성을 걷음(EQUIS · AI_AUTO_PREPARE · SOP_MAX_PDF_PAGES env, pdfminer.six · markitdown pdf — 서버 .env에 남은 값은 읽히지 않는다), v1 재구성 사례 문서 지움.
- v2.0.6 — 2026-12-04: As-is 손질(N16) — 배정 화면 왼쪽 칸 메뉴로 묶음 우회 도구(Start group here · Not a group start · Move to group · Reset grouping), 번호 차례가 튄 곳 ⚠, 줄 나누기 · 붙이기 · 언어 · 잡음, 표 읽기(Paragraphs · Rows), 문단 Excel 받기 · Group 칸 되받기. 손질마다 되돌리기 한 번(Ctrl+Z는 마지막 쓰기가 손질이면 손질). Alembic 0009(더하기만). 공용 메뉴가 창 밖으로 넘치지 않게 고침.
- v2.0.5 — 2026-12-04: 아이콘 사전(N06) — 1cm 미만 그림은 줄이 아니라 이름 칩([안전] 등)으로 보인다. 사전(관리 › Icons, 템플릿 Key Symbol 씨앗)과 묶음 이름, 다른 묶음 이름은 제안만. 아이콘 판(/bundles/[id]/icons), Excel [이름], 남은 일 '이름 없는 아이콘'. Alembic 0008(더하기만).
- v2.0.4 — 2026-12-04: 바뀌지 않음(N10) — 배정한 묶음의 줄이 대상 섹션 안에 같은 글로 모두 있으면 Same text, 아니면 Changed · n/m same. Compare(두 단, 닻 · 차례 맞추기), 사람의 뒤집기, Change summary 입력. Excel은 같으면 빈칸, 바뀌면 사람 글 또는 Revised · 수정. 거름 Changed · Changed, no summary.
- v2.0.3 — 2026-12-04: 템플릿 점수(N05) — To-be 문서에 공식 템플릿 구조 점수(참고, 막지 않음)와 어긋난 항목, 50점 아래면 'To-be가 맞나요?'를 한 번 묻는다(Keep as To-be · Move to As-is). 문서 종류는 파일 이름과 점수로 짐작. 관리 › Templates(reference.manage). Excel Template score 칸 · 남은 일. Alembic 0007(더하기만), 추출기 12.
- v2.0.2 — 2026-12-04: 섹션 추천(N08) — 배정 화면 가운데 판에 글자 3-gram TF-IDF로 고른 섹션 셋(숫자 1 · 2 · 3, Enter는 나무에서 고른 섹션 → 첫 추천), 같은 문서 앞 묶음이 간 섹션에 가산, 공장 · 기기와 사람이 고른 To-be 문서로 거름. 점수는 화면 · 응답에 없다.
- v2.0.1 — 2026-12-04: 공장 · 기기 값(N07) — To-be는 문서 정보 · 범위 표와 제목에서 자동으로 읽고, As-is는 업로드 때 고른다(제목에서 찾으면 미리 골라 확인 표시). 관리 › Plants & instruments(reference.manage), Excel Documents 시트 · 남은 일 · 배정 알림. Alembic 0006(더하기만).
- v2.0.0 — 2026-12-04: **v2 섹션 매핑 앱으로 재구성 — v1(문장 잇기 · 검토)을 걷고(태그 v1-final) 업로드 → As-is 번호 묶음 → To-be 섹션 배정 → 9열 Excel. Alembic을 v2 기준선 0001부터 새로 쌓는다(0001~0005): 개발 스택은 배포 전에 DB를 한 번 비운다(docs/deploy/v2-reset.md), 안 비우면 backend가 'old v1 schema found'로 기동을 거절한다.** 변경 추적 docx 수락, 여러 파일 업로드는 고르는 순간 읽어 둠(DRM), nginx gzip, 권한 guideline.manage · outline.manage → reference.manage.

## v1.6.50 — 2026-11-27

- **범위**: v1.5.0 뒤 dev 업데이트 v1.6.0~v1.6.50 — 쪼개기 먼저 패치(T/F 피드백 2차 명세 17항목 중 F2-R1~R5를 뺀 전부 · 회의 결정), 관리 화면 다듬기, 1차 피드백, 연습 페이지 `/practice`(말풍선 스포트라이트), Assign Space 시트 높이 끌기 · **원본 보기**(인쇄 미리보기). 줄마다의 기록은 아래 그대로다.
- **배포 메모**:
  - 운영은 v1.5.0(2026-11-23 무렵 배포, 사용자 확인 11-27) — v1.5.0의 Alembic `0035`(기존 행 바꿈) · `0036` · `0037`은 이미 적용됐고, 이번 배포는 아래 `0038`~`0041`(더하기만)만 돈다.
  - v1.5.0 뒤 Alembic `0038`~`0041`은 **더하기만** 한다(upgrade 기준, 파일을 읽어 확인): `0038` `extractions.split_rule` 열(기존 행 1), `0039` `units.noise_reason`(기존 행 빈 글) · `unit_edits.noise_reason_changes`(기존 행 `{}`) 열, `0040` 새 표 `table_counterparts`와 인덱스 둘, `0041` `ai_jobs` 종류 CHECK에 `table_follow` 값 하나. 기존 행의 값을 지우거나 바꾸지 않는다(`0041`의 downgrade만 `table_follow` 작업을 지운다 — 운영은 downgrade하지 않는다).
  - 배포 전 백업(`docs/deploy/backup.md`)이 있는지 확인한다.
  - AI 지침 `prompt.grant`(v1.6.19) · `prompt.table_follow`(v1.6.21)가 기동 때 v1로 시드된다(기존 지침 행은 그대로).
  - 쪼개기 규칙 2(문단 · 언어별 박스, 앞부분 · 개정 이력 제외)는 **새로 올리는 문서에만** — 이미 올린 문서는 그대로이고 새 규칙이 필요하면 다시 올린다. 추출기 버전은 9 그대로.
  - **새 npm 의존성 셋**(frontend, 정확한 버전, 서버 빌드의 `npm ci`가 npm 레지스트리에서 받는다 — 외부 다운로드 규칙 안): `docx-preview` 0.4.1 · `jszip` 3.10.2(원본 DOCX를 브라우저에서 그리기) · `emf-converter` 4.28.1(EMF · WMF 그림, `emf-converter/lite`만 씀). 셋 다 원본 탭을 처음 열 때만 내려받는다(첫 화면 번들 밖).
  - env · 권한 · 베이스 이미지 · backend 의존성 변경 없음(`.env.example` · `docker-compose.yml` · `backend/requirements.txt` · Dockerfile 차이 없음). 새 API `GET …/documents/{id}/original-places`(읽기만)와 `…/file`의 ETag · 304는 Alembic 없이 기존 표를 읽기만 한다.
- **검증과 한계**: 원본 보기 묶음(dev v1.6.46): pytest 3862 + 시드 15 · ruff · vitest 2905 · `npm run build` 경고 0, 전체 스모크 `FULL=1` 2637 통과 · 3 실패(새 원본 보기 단계 둘 — v1.6.47에서 고침: 쪽 높이는 문단 여백 셈, 표 칠하기 단계는 묶음을 이름으로) → 고친 뒤 실패 단계 ALL PASS 19 · `assign: Space preview` ALL PASS 78 · `practice:` ALL PASS 60, 겹침 감사 ALL PASS(84) · 대비 감사 ALL PASS, 원본 보기 화면 확인(한 단 · 양 단 · 다크 · 1120 좁은 창 머리 · EMF 문서), vitest 2906(v1.6.47), v1.6.48(원본 칠 모양만)은 `assign: Space preview` ALL PASS 79. 배치 감사(`DS=worst`)는 Space 시트를 다루지 않고 다른 화면이 v1.6.41 뒤 그대로라 다시 돌리지 않았다. 사용 설명서 그림은 새 장면 `assign-original` 하나. 그 전(v1.6.44까지): pytest 3851 + 시드 15 · ruff · vitest 2808 · `npm run build` 경고 0. 전체 스모크 `FULL=1`: 연습 페이지 모음 브랜치(dev v1.6.41 포함) ALL PASS 2588, 최종 dev v1.6.43 = ALL PASS 2588, v1.6.44(연습 화면만 바뀜)는 `practice:` ALL PASS 56 · overlap `assign-pane-head-narrow` 4/4 · vitest 2832 · build 경고 0. 감사(dev v1.6.41, 바뀐 화면만): 배치 `DS=worst` Assign · 상단 바 · 관리 19항목 151/151, 겹침 Assign 장면 다섯 × 1120 · 1280 · 1440 · 1920 40/40 + 새 장면 `assign-pane-head-narrow`(v1.6.43) 4/4, 대비 전부 통과, 사용 설명서 그림은 바뀐 장면 7(새 4 · 다시 3). 반응속도(운영 빌드 · 극단 시드, v1.6.41): 52문서 CPU 1배 J 24.1 → 9.7 · Delete 24.5 → 10.4ms, CPU 4배 J 53.2 → 51.7 · Delete 57.7 → 56.1ms, 작은 문서 CPU 1배 필터 Delete 6.4 → 21.5ms(지난번 기준 v1.6.23의 23ms 수준 — 오가는 잡음), 모두 100ms 기준 아래, 스크롤 끊김 0. 실제 SOP · 실제 모델로는 검증하지 못했다(합성 SOP와 가짜 AI, 짝 표를 가리는 값도 합성 자료로 잡았다). v1.6.50(UI 다듬기 넷, 프런트만): vitest 2935 · lint · tsc · `npm run build` 경고 0, 전체 스모크 `FULL=1` 2652 ALL PASS, 겹침 감사 84 · 대비 감사 ALL PASS, 설명서 그림 `practice` 다시 찍음.

- v1.6.0 ~ v1.6.50 패치별 줄은 [`docs/history/CHANGELOG-archive.md`](docs/history/CHANGELOG-archive.md) 맨 위로 옮겼다(2026-12-05 문서 정리).

## v1.6.0 ~ v1.6.50 — 릴리스 v1.6.50의 dev 줄 (2026-11-26~27)

- 요약(범위 · 배포 메모 · 검증)은 루트 `CHANGELOG.md`의 `## v1.6.50` 절에 남아 있다.
- v1.6.50 — 2026-11-27: Assign 단추 줄에 마우스를 올리면 단추가 포인터 밑에서 빠져 떨리던 것 — 올려도 배치는 그대로이고 접힌 단추의 이름은 툴팁. 줄이 떠 있는 박스의 우클릭 메뉴 동안 단추 줄 유지, ⋯에 그 밖의 손질뿐이면 바로 우클릭 메뉴. 접힌 삭제 줄 · 삭제 블록을 고른 채 Space도 시트를 연다. 연습 화면은 과제의 글쇠만 통하고(막힌 글쇠는 말풍선이 알림) 과제를 양 단 → V → 한 단 → V 차례의 14개로, 점 · Skip 뒤 포커스는 용지로. 설명서 · 화면 글에서 맥 글쇠 안내 제외(사용자 11-27)
- v1.6.49 — 2026-11-27: Assign 양 단에서 Old 다음 New 박스를 고르면 열어 둔 Space 시트가 닫히고, New 용지에 포커스가 있으면 Space가 시트 대신 용지를 스크롤하던 것 — New를 골라도 시트를 켜 둔다(사용자 11-27)
- v1.6.48 — 2026-11-27: 원본 보기 칠의 왼쪽 막대가 첫 글자를 덮던 것 — 칠은 글자 밖으로 4px 번지고 막대는 그 바깥에(사용자 11-27)
- v1.6.47 — 2026-11-27: 원본 보기의 첫 장이 제목 앞 간격만큼 종이보다 길던 것 — 쪽을 나눌 때 문단 위 · 아래 여백까지 종이 높이에 셈
- v1.6.46 — 2026-11-27: Assign Space 시트에 탭 둘 — 결과 미리보기 · **원본 보기**. 원본 보기는 올린 Word 원본을 인쇄 미리보기처럼(종이 크기 · 여백 · 머리말/꼬리말 · 쪽 번호, EMF · WMF 그림까지) 그리고 고른 박스의 문단 · 칸 · 표로 따라간다(쪽 칩 "3 / 12"). 열어 둔 시트에서 Space를 한 번 탁 하면 0.3초 흐려지며 닫히고 그사이 한 번 더 탁 하면 탭을 바꾼다, 마지막 탭 기억, 양 단이면 Old · New 원본 나란히. PDF와 앱에서 만든 문서는 안내만(사용자 결정 11-27)
- v1.6.45 — 2026-11-27: Space 시트 위 손잡이를 끌어 높이 조절(30~90%, 기억)
- v1.6.44 — 2026-11-27: 연습 화면 과제 안내를 오른쪽 칸 대신 말풍선 스포트라이트로 — 화면을 살짝 어둡게 하고 눌러야 할 상자만 밝힌 뒤 옆 말풍선이 할 일 · 글쇠 · 설명서를 알려 주고, 해내면 카드가 뒤집혀 체크가 된 뒤 다음 과제로 옮겨 간다. 위 띠에 진행 점 12개(누르면 그 과제로), 다 하면 마치는 카드(사용자 결정 11-27)
- v1.6.43 — 2026-11-27: Assign 칸에 문서가 하나뿐이면 머리 줄 제목이 줄어들지 않아 좁은 칸에서 확대 단추가 옆 칸 머리를 덮던 것 — 제목이 말줄임으로 줄고 전체 이름은 툴팁
- v1.6.42 — 2026-11-27: 연습 페이지 `/practice` — 실제 Assign을 브라우저 안 가짜 서버로 돌려 서버에 아무것도 쓰지 않고, 오른쪽 과제 칸의 12과제를 손짓대로 자동 체크(설명서 절 링크, 좁은 창은 접힌 막대로 시작). 상단 바 사용자 메뉴 '연습하기'와 설명서 머리에서 들어간다(1차 피드백 9)
- v1.6.41 — 2026-11-27: 상단 바 사용자 메뉴 · AI 작업 목록에서 앱 안 링크로 이동하면 메뉴가 닫힌다(전에는 nav-host가 클릭을 가로채 열린 채 남았다)
- v1.6.40 — 2026-11-27: Assign 단추 줄은 자리가 되면 이름까지 보이고 좁아지면 덜 쓰는 것(이을 상대 → 짝 → 위 합치기 → 아래 합치기 → 나누기)부터 아이콘으로 접는다, 접힌 아이콘 호버는 0.16초 · 지연 없음(1차 피드백 5)
- v1.6.39 — 2026-11-26: Assign 양 단 보기의 New 표 칸 · 표 머리 · 제목 · 캡션 · 그림에도 한 단과 같은 우클릭 메뉴, 메뉴 글쇠 · Shift+F10은 마지막에 고른 박스(Old · New)에서 연다(1차 피드백 7b)
- v1.6.38 — 2026-11-26: Assign 도움말(?) 아래 **Keyboard map** — 75% 자판 한 장에 글쇠마다 하는 일(위 ⇧ · 아래 그냥)과 종류 색 띠. 창이 떠 있는 동안 글쇠를 누르면 그 자리가 눌리고 기능이 있으면 반짝입니다(Assign 동작은 하지 않음).
- v1.6.37 — 2026-11-26: 저장을 기다리는 명령에 이름이 붙습니다 — 박스에는 "Queued · Merge" 같은 칩, 되돌리기처럼 박스가 없는 일은 위쪽 줄 Undo 옆 알약. 나누기 단계 이름이 단추와 같은 Split(나누기)입니다.
- v1.6.36 — 2026-11-26: 새로 올리는 문서에서 Forms · 서식 · 양식 제목과 "References and Forms" · "참고 문서 및 서식"처럼 이은 제목 아래 줄도 참조 줄이 됩니다.
- v1.6.35 — 2026-11-26: 한 단 보기에서 짝 판을 띄운 채 떨어진 짝 안내 줄을 두 번 누르면 그 짝으로 갑니다(전에는 첫 누름에 판이 닫히며 문서가 움직여 빗나감).
- v1.6.34 — 2026-11-26: Assign에서 Tab · ⇧Tab이 J · K처럼 다음 · 이전 박스로 갑니다(용지에 포커스가 있을 때만, 단추 줄에서는 포커스를 옮김). 들여쓰기 · 내어쓰기는 숫자 1 왼쪽 글쇠 ` · ⇧`입니다.
- v1.6.33 — 2026-11-26: 본문 스크롤 막대가 스크롤할 때뿐 아니라 마우스가 그 칸 오른쪽 끝 가까이에 오면 흐리게 보입니다.
- v1.6.32 — 2026-11-26: 관리 › 역할 표가 좁은 창(1120)에서 화면 전체를 가로로 밀지 않고 틀 안에서만 옆으로 넘어갑니다. 아주 긴 역할 이름은 두 줄까지 보입니다.
- v1.6.31 — 2026-11-26: Old 표를 벗기면 숫자 칸이 위 번호 아래로 이어집니다(5.1 · 5.2 …, 첫 되돌리기는 번호만). 번호가 있는 줄을 합치면 뒤 번호가 당겨집니다.
- v1.6.30 — 2026-11-26: ⇧G로 여럿을 고르고 배정 취소와 언어 바꾸기를 한 번에 합니다.
- v1.6.29 — 2026-11-26: 떨어진 짝이 한 화면에 있으면 왼쪽에 괄호선으로 이어 보입니다.
- v1.6.28 — 2026-11-26: 여럿 고른 줄을 한 번에 합치거나(짝 줄이면 한글끼리 · 영어끼리 합쳐 다시 짝) 표 여럿을 한 번에 벗깁니다 — 되돌리기 한 번.
- v1.6.27 — 2026-11-26: 고른 박스를 문장마다 나눕니다(우클릭 · Shape 줄 · ⇧S). 되돌리기 한 번.
- v1.6.26 — 2026-11-26: 여럿 고른 줄이 덩어리마다 굵은 테와 "n줄 고름" 꼬리표로 눈에 띕니다.
- v1.6.25 — 2026-11-26: 표를 우클릭하면 "이 칸"과 "이 표"로 나뉘어 나오고, 항목에 올리면 바뀌는 칸이 칠해집니다.
- v1.6.24 — 2026-11-26: 표만 모은 Tables 탭이 생기고, 본문의 표를 한 줄로 접어 둘 수 있습니다(문서마다 기억). 표 탭에서도 짝 표 고르기 · 한글 표처럼 하기를 씁니다.
- v1.6.23 — 2026-11-26: 고른 조각은 진하게, 그것이 든 짝 · 표는 얇은 테와 꼬리표로 보입니다 — 표 칸을 누르면 그 칸이 골라지고 배정 · 삭제는 표 전체입니다.
- v1.6.22 — 2026-11-26: 이미 쓴 New 문서가 양 단에서도 Old와 같은 용지로 보입니다 — 머리말 · 꼬리말 · 그림 탭과 제목 줄도 보입니다. Old와 New를 각각 고르고, 누른 박스 아래 단추 줄에서 잇거나 다듬습니다 — 양쪽을 고르면 Enter가 잇기입니다. New 문서에서도 표 벗기기 · 다시 표로 · 번호 · 나누기 · 제목 되돌리기 · 줄 순서 · 앞부분 삭제 되돌리기를 Old와 같이 합니다. 이은 칸이 든 표를 바꾸기 전에 풀릴 이음과 보류로 갈 줄 수를 묻습니다.
- v1.6.21 — 2026-11-26: 벗긴 영어 표 머리의 "한글 표처럼 하기"가 한글 표에서 한 순서 · 삭제 · 합치기 · 들여쓰기 · 번호를 제안합니다. 꼴이 다르면 AI에 물어볼 수 있습니다. 짝 표를 가리는 값은 합성 자료로 잡았고 실제 SOP · 실제 모델로는 시험하지 않았습니다.
- v1.6.20 — 2026-11-26: AI 제안은 아직 정하지 않은 줄에만 남습니다 — 합치거나 나눈 줄의 제안은 거둬지고(되돌려도 되살아나지 않음), 수락할 제안 수도 그만큼 줄어듭니다.
- v1.6.19 — 2026-11-26: 관리 화면 다듬기 — 부여를 목록+상세로(유효 권한 조회를 흡수, 부여 없는 직원 찾기, 역할 여러 개 더하기 <kbd>A</kbd>, 회수는 5초 안에 **Undo**), **사내 AI로 등록**(지시를 평소 말투로 적으면 사내 AI가 줄마다 읽고 미리보기에서 고른 줄만 반영, 동명이인은 그 줄에서 고름), 역할 × 권한 표(바뀐 칸 저장 띠 · 저장 전 확인 · 받은 대상 명단 → 부여로 거르기 · 권한마다 설명), 하위 탭 주소 유지 · 대상 이름은 화면 언어, 메뉴 묶음 제목 · 표준 골격 한 줄, AI 지침 이름 · 버전 타임라인, Bundle 상태 거르기 · 진행 막대 · 구성원 요약, 변경 기록 날짜 묶음 · 거르기 · 이어 불러오기, 배치 한 작업 한 줄 · 동기화 요약 · AI 사용량 합계. API: `POST /api/access/grants/batch` · `POST /api/access/grants/ai-read`(읽기만) · `GET /api/access/audit?before=`. **AI 실명 규칙 완화**(사용자 결정): AI는 사내 모델로만 부르고 실명 · 로그인 ID는 그 기능에 필요할 때 싣는다. 새 AI 지침 `prompt.grant`가 기동 때 v1로 시드된다(기존 행 변경 없음). Alembic · env · 권한 · 의존성 변경 없음.
- v1.6.18 — 2026-11-26: 진행 숫자가 "정함"과 처분별 막대(배정 · 삭제 · 이동)로 바뀌고 그림은 따로 셈. 개요에 남은 손질(참조 · 캡션)과 AI 제안 대기 수, Assign 위쪽에 그림 수, 문서 대시보드의 처분별 칸 · 묶음 전체 참조 수. 검토 조건은 그대로. 스키마 변경 없음.
- v1.6.17 — 2026-11-26: <kbd>Shift</kbd>+<kbd>J</kbd> 두 번은 아래 박스와, <kbd>Shift</kbd>+<kbd>K</kbd> 두 번은 위 박스와 합침(언어가 다르면 짝을 맺음). 첫 누름은 두 박스에 점선과 안내 띠만, 다른 글쇠 · 누르기 · Esc는 무장만 거둠. 배정된 박스는 확인을 묻고 Ctrl+Z 한 번에 돌아옴. 스키마 변경 없음.
- v1.6.16 — 2026-11-26: 되돌리기 · 편집이 처리되는 동안 줄을 누르면(이미 고른 줄을 다시 눌러도) 응답 뒤 고름이 되돌린 줄로 튀지 않고 누른 줄에 남음. 아무것도 누르지 않았으면 전처럼 되돌린 줄을 고름. 스키마 변경 없음.
- v1.6.15 — 2026-11-26: Excel A에서 삭제한 줄(확정 삭제, 저절로 삭제된 앞부분 · 개정 이력 · 목차)의 Old 글에 취소선이 그어집니다. 보류 · 미배정 · 이동 줄은 그대로. 스키마 변경 없음.
- v1.6.14 — 2026-11-26: Space 미리보기는 목차를 한 줄로 접고 그림 자리 · "Paragraph" 글자 · 삭제 줄을 숨김. 문단 Excel을 받을 때 넣을 것(표 · 삭제한 줄 · 그림 · 옛 문서 목차)을 창에서 고름 — 기본은 지금 파일에서 목차 줄만 빠짐. 스키마 변경 없음.
- v1.6.13 — 2026-11-26: Assign 글쇠를 목록 하나(`ASSIGN_KEYS`)로 모아 처리 · 도움말(**?**) · 메뉴의 글쇠 표시 · 설명서가 같은 것을 읽음. **바뀐 글쇠**: 보류 H → <kbd>Shift</kbd>+<kbd>H</kbd>, AI 카드 받기 A → <kbd>Shift</kbd>+<kbd>A</kbd>(옛 글쇠를 누르면 알려 줌). 새 글쇠: Remark R · 짝으로 G · 모양/언어/번호/표 ⇧L · ⇧P · ⇧N · ⇧T · AI 순서 ⇧O · 탭 Ctrl+←→(뒤로 가기로 되돌아감) · 번호 칸 박스에서 Tab 들여쓰기. 스키마 변경 없음.
- v1.6.12 — 2026-11-26: Enter는 용지 · 오른쪽 칸 어디에 포커스가 있어도 오른쪽 칸의 확정 단추 — 고른 곳이 없으면 **Suggested** 첫 카드로 확정하고 단추에 갈 곳을 적음(추천을 다 받기 전에는 알림만). 오른쪽 칸 · 위쪽 줄 단추를 마우스로 누른 뒤에는 포커스가 용지로 돌아와 Space가 미리보기. 글쇠로 간 단추 · 링크 · 입력 칸은 전과 같음. 스키마 변경 없음.
- v1.6.11 — 2026-11-26: 새로 올리는 문서의 1장 앞(표지 · 결재 표 · 목차 제목 등)과 개정 이력 표를 저절로 제외 — 용지에 **DELETED** 접힌 블록(수 · 사유)으로 보이고, 블록 · 줄마다 **사유 쓰기**(R · ⇧R)와 **삭제 취소**(U · ⇧U), 본문 줄 우클릭 **여기부터 본문**. 본문 시작이 조금이라도 헷갈리면 아무것도 제외하지 않음. 결과물 A · Excel · 문단 Excel에 종류와 사유가 나오고 진행 · 남은 수에서 빠짐. 이미 올린 문서는 그대로. **배포 메모**: Alembic 0039(`units.noise_reason` 등 열 더하기).
- v1.6.10 — 2026-11-26: 필터를 켠 긴 문서에서 글쇠 반응이 빨라짐 — 접힌 목록도 덩어리로 나누고 덩어리는 제 안의 값이 바뀔 때만 다시 그림(289박스 · CPU 4배에서 필터 `J` 72 → 39ms, `Del` 64 → 44ms). 앞뒤 실측 `docs/qa/2026-11-assign-perf.md`. 스키마 변경 없음.
- v1.6.9 — 2026-11-26: 삭제 줄 접기 · 표 벗기기 전환 · 번호 도착 강조가 누르는 순간 시작하고 저장을 기다리는 동안 처리 중 표시, 실패하거나 버리면 거꾸로 돌아감. 스키마 변경 없음.
- v1.6.8 — 2026-11-26: Assign의 쓰기를 한 줄 큐로 — 저장이 느린 동안 누른 글쇠가 하나도 사라지지 않고 누른 차례대로 나가며, 삭제 · 확정은 누르는 즉시 다음 박스로 간다(저장 중 표시, 뒤에 선 것은 **Queued n** 칩). 합치기 · 나누기 · 벗기기 · 되돌리기처럼 결과 박스가 응답 뒤에 정해지는 것은 응답까지 고름을 두고 그동안의 글쇠를 쌓아 둔다. 실패하면 멈추고 무엇이 왜 안 됐는지 · 대기 n을 알리며 **Retry** · **Discard**. 같은 박스에 이어진 명령은 앞 응답의 판으로 보내고, 남의 변경은 덮지 않는다(409). 화면을 떠나도 누른 판단은 마저 보낸다. 누르고 있는 반복 글쇠는 이동만. 스키마 변경 없음.
- v1.6.7 — 2026-11-26: 번호 칸 창에 확인 · 취소 단추가 생겼습니다(빈 글이면 확인이 꺼지고 까닭을 보임). 스키마 변경 없음.
- v1.6.6 — 2026-11-26: 새로 올리는 New 문서도 Old와 같은 규칙으로 쪼갬(띠 표 · 조항 제목 포함), New에서도 조각 언어를 바꿀 수 있음 — 이은 문장이면 확인을 묻고 그 문장의 이음만 풂. New 표의 칸을 나누거나 합칠 때 확정한 다른 칸이 보류로 돌아가던 것을 고침. 이미 올린 New 문서는 그대로. 저장 시간 로그(`app.timing`, 원문 · 이름 없음). 스키마 변경 없음.
- v1.6.5 — 2026-11-26: 다른 Bundle로 이동(M · 우클릭 · Moved · 일괄)을 없앰. 이미 이동한 줄은 그대로 보이고(읽기 전용) 배정 취소로만 풀 수 있음 — 확정 · 보류 · 잇기 · 끌어 놓기 · 삭제는 안내와 함께 막고, 여러 줄 삭제는 이동한 줄을 빼고 함. 서버 API · 자료는 그대로. 스키마 변경 없음.
- v1.6.4 — 2026-11-26: 새 문서를 만드는 기능(Order · 번호로 더하기 · 칸 배정 · 템플릿 보기 · 결과물 C · Excel C 시트)과 칸 추천 · 번역 · 나누기 · 목록 읽기 AI를 숨김. 이미 보낸 줄은 그대로 보이고 배정 취소하거나 이어 바꿀 수 있음. 아직 정하지 않은 AI 번역은 Assign 위쪽 줄의 **Leftover AI translations** 목록과 오른쪽 칸에서 확정 · 지우기(검토 요청의 새 문장 카드가 이 목록을 엶), 지울 때 판이 다르면 409. 자동 칸 추천 · 계획의 새 삭제 후보를 멈춤(있는 것은 그대로). 스키마 변경 없음.
- v1.6.3 — 2026-11-26: 새로 올리는 문서는 한 문단을 언어마다 박스 하나로 쪼갭니다(번호 · 글머리 줄에서는 나눔, 표 칸은 칸 안 문단마다). 이미 올린 문서는 그대로입니다 — 새 규칙이 필요하면 다시 올립니다. PDF의 접힌 줄은 문서 번호 · 줄표에서 끊지 않고 앞 줄이 문장 끝일 때만 나눕니다. **배포 메모**: Alembic 0038(`extractions.split_rule` 열 하나 더하기, 기존 행은 1).
- v1.6.2 — 2026-11-26: 창이 1440px보다 좁으면 Assign 오른쪽 칸을 떼어 옮기고 접을 수 있음(자리 · 접힘을 브라우저가 기억). 접힌 채 E · 보낼 곳 없는 Enter를 누르면 판이 펴진다. 스키마 변경 없음.
- v1.6.1 — 2026-11-26: New 문서를 손질(나누기 · 합치기 · 표 벗기기 등)한 뒤 되돌리기 · 다시 하기를 오가도 New 문장이 중복되지 않음, Assign New 칸의 표 칸 안 문장은 원문 순서. 이미 생긴 중복은 건드리지 않으며(세는 조회 `docs/deploy/db-viewer-readonly.md` §6, 읽기 전용) 중복 행에 남의 이음 · 판단이 있으면 다시 하기가 확인을 묻는다. 스키마 변경 없음.
- v1.6.0 — 2026-11-26: 짝 · 그림 위치 판을 열어도 용지 폭과 보던 자리가 그대로 — 옆에 자리가 있으면(용지를 뺀 남는 폭 420px 이상) 용지를 왼쪽에 붙이고 판이 오른쪽을 쓰고, 모자라면 용지는 제자리에 두고 판이 덮는다. 전에는 용지 폭을 줄여 줄이 다시 접히며 고른 박스가 위아래로 튀었다. 스키마 변경 없음.

## v1.7.0 ~ v1.7.29 — dev만, 운영에 올리지 않음 (2026-12-01~12-03)

- v1.6.50 피드백(F1~F19) · 디자인 검토 고침을 dev에 쌓았으나, 사용자 결정(2026-12-03)으로 운영에 올리지 않고 v2 섹션 매핑 재구성으로 대신했다. 코드는 태그 `v1-final`.
- v1.7.29 — 2026-12-03: Documents 목록의 경고 칩이 상태 아이콘에 붙지 않게, 관리 Roles 표의 Grants 열이 1120 폭에서도 오른쪽에 고정돼 보이게, AI 작업 팝오버의 문서 제목이 열 글자 남짓에서 잘리지 않게(디자인 검토 2026-12-03).
- v1.7.28 — 2026-12-03: Assign의 잘림 · 겹침을 고친다 — New 칸 머리 칩은 좁으면 아이콘 + 수 + 툴팁(글자 한두 개로 잘리지 않음), 1120 폭에서 위쪽 도구 줄이 한 줄, 오른쪽 칸 머리는 첫 Unit ID 전체 + `+1`, Remark 최근 글 단추는 아이콘 + 툴팁, 표 머리 Collapse가 잘리지 않음, 단추 줄 툴팁은 박스 글을 덮지 않게 아래로, 고른 박스의 단추 줄이 화면 아래에서 잘리면 그만큼 올림, 칸 우클릭 메뉴는 표 옆에, 찾기 띠는 문장 앞부터, 다크에서 꺼진 확정 단추가 꺼져 보임, 사용자에게 보이던 '(hidden feature)' 말 지움(디자인 검토 2026-12-03).
- v1.7.27 — 2026-12-03: 결과물 요약의 'Assigned' · 'Confirmed'가 개요의 같은 이름과 다른 수(삭제 · 그림 포함)를 세던 것을 라벨로 가른다 — 'Has a destination (incl. deleted)' · 'Decided (incl. figures)'(ko '갈 곳 있음(삭제 포함)' · '정함(그림 포함)'), 요약 아래에 왜 다른지 한 줄. 개요 검토 조건의 남은 줄도 다음 할 일처럼 '46 rows and 3 figures'로(디자인 검토 2026-12-03).
- v1.7.26 — 2026-12-03: Excel · Space 미리보기가 1120 폭에서 9열을 다 보이고(마지막 Justification 열이 잘리던 것), 영어 화면에서도 한글 원문을 어절로 끊는다. 시트의 흐린 글을 4.5:1 넘게 진하게, 결과물 B의 'Moved to another document'가 가운데서 잘리지 않게, 결과물 A 위치 줄이 구분점에서 꺾이지 않게(디자인 검토 2026-12-03).
- v1.7.25 — 2026-12-03: 결과물 A 상태 칸 · Assign의 '제외(제목)' 칩 글을 `Excluded`로 줄이고 전체 이름은 툴팁으로 — `EXCLUDED (HEADING)`이 칸과 표 틀 밖으로 나가던 것(배치 감사 A4).
- v1.7.24 — 2026-12-03: 새로 올린 New 문서는 제목도 문장처럼 잇는다(클릭 · Enter · 끌기 · 여러 줄 · 찾기 · 추천 · 하위 따라 잇기). 이미 올린 문서의 제목은 이을 수 없고 '다시 올린 문서부터 제목을 이을 수 있습니다'를 알린다. 아무도 정하지 않은 As-is 1수준 제목은 '제외(제목)'으로 보이고 진행 수 · 요약 · B 흐름 · 검토 조건에서 빠진다(이으면 그 결정이 이긴다). 결과물 A · Excel(Restructuring Change summary · Tracking Status)에 `Excluded (heading)`, 취소선 없음(F8). **배포 메모(D11): 운영의 이미 있는 묶음도 아무도 정하지 않은 As-is 1수준 제목이 '제외(제목)'으로 읽혀 진행 숫자(줄 수 · 미배정 수) · 요약 · B 흐름 · Excel이 달라질 수 있다 — 저장 행 불변(Alembic 없음), 다 정한 묶음은 영향 없음. 이미 올린 New 문서(규칙 1 · 2)는 제목 새 문장이 생기지 않는다(`order_index` 불변). 새로 올리는 New 문서는 제목도 새 문장이라 검토 요청 전에 제목마다 잇거나 신규로 정해야 한다.**
- v1.7.23 — 2026-12-03: 결과물 Excel 첫 시트가 T/F 첨부 양식 9열 `Restructuring`(As-is SOP No. · Ver. · Step No. · Simple Description / To-be Doc No. · Title · Step No. · Change summary · Justification)으로 바뀐다 — 같은 자리로 간 짝은 한 행 EN↵KO, 표는 한 행 + 캡션 한 번, Step No.는 문서 번호 · 없으면 `Note of 7.8`, 표째 수정은 바뀐 칸 수, 삭제는 취소선 + 사유, Justification = Remark. Unit ID · Location · AI suggestion · Status · Confirmed by/at · Group ID · Checks는 같은 행의 새 시트 `Tracking`으로. Space · Excel 미리보기도 같은 9열이고 점선 · Group ID 칠하기 · 상태 칩은 화면에만(F11 · F4-R5). **배포 메모: 운영 사용자가 받는 Excel 양식이 바뀐다 — 첫 시트 이름 · 열(20 → 9), 시트 수 4 → 5, B Flow가 둘째 → 셋째. DB 변경 없음. 설명서 그림은 `/release` 때.**
- v1.7.22 — 2026-12-03: Old 번호 줄(제목 · 7.1 같은 번호 문단)을 New 문장에 이으면 이은 박스 아래 띠가 '하위 n줄도 이을까요?'를 묻고, [미리 보기]를 누르면 인스펙터 자리 판에서 근거(번호 · 같은 글 · 비슷 · 차례)와 체크 · '이미 이음'(회색)을 보고 켠 줄만 한 번에 잇는다(Ctrl+Z 한 번, 짝째). New 글을 누르면 짝을 바꾼다. 우클릭 **Follow children…**로도 열고, New 제목 아래는 판에서 절을 골라 맞춘다. 표 칸 짝은 꺼진 채, 숨긴 구역은 빠지고, 응답에 점수는 없다(F18).
- v1.7.21 — 2026-12-03: New 표의 머리 줄을 누르면 표 전체가 골라지고, Old 표와 함께 Enter를 누르거나 머리 줄에 끌어 놓으면 칸까지 한 번에 표째로 잇는다(Ctrl+Z 한 번). 격자와 칸 글이 같으면 '변경 없음', 칸이 다르면 '수정'과 다른 칸 수, 격자가 다르면 '격자가 다름(3x2 → 4x2)'을 미리 보인다. 칸 단위로 이은 표는 먼저 묻는다. 결과물 A에는 표째로 이은 표가 한 줄로 나온다(F4). **배포 메모: 이은 칸 글이 다른 표는 다시 저장하면 '수정'이 된다(AI 표 제안도 같다) — 번호 · 글머리 · 띄어쓰기 · 끝 마침표만 다르거나 같은 자동 번호('가.' 등)가 붙은 칸은 같은 글로 본다. 결과물 A는 다음 내보내기부터 표째로 이은 표의 칸 줄이 빠진다(Row No. 불변).**
- v1.7.20 — 2026-12-03: Assign에서 F(고른 Old 글로) · Ctrl+F(빈 띠)로 New 문서 전체에서 같은 문장을 찾는다 — New 칸 위 띠, 걸린 박스와 위아래 한 줄만 남기고 나머지는 'n문장 · 펼치기'로 접기, ↵ · ⇧↵ 다음 · 이전(다른 문서로도), Esc 닫기, 인스펙터 '보낼 곳' 맨 위에 `찾기 '<글>' n`(펼치면 문서마다 수). 번호 · 글머리 · 공백 · 대소문자 차이는 무시하고 표 칸은 포함, 숨긴 구역은 뺀다. 서버 요청 없음(F7).
- v1.7.19 — 2026-12-03: '같은 글' 추천이 넓어진다 — 앞 번호 · 라벨(`1.1` · `C-1` · `a)` · `①`) · 글머리 · 공백 · 따옴표/대시 모양 · 끝 마침표가 달라도 같은 글로 보고, 한 Old 줄이 New 여러 곳(1:다) · 여러 Old 줄이 New 한 곳(다:1)에도 제안한다(다:다는 뺌). 글자 그대로 같은 짝을 먼저 맺고, 앞 번호 · 라벨만 다른 1:다 · 다:1 · 남은 1:1은 기본 체크를 끈다. 4자 이하 · 숫자/기호뿐 · 제외 문구(관리 > Phrases, 처음 `n/a` · `해당 없음` · `not applicable` · `없음`)는 빠진다. '같은 글 n건'은 인스펙터 자리 판으로 — 문서마다 묶음 · 체크 · 칸 줄은 꺼짐 · 줄마다 미리보기, [n건 확정]이 한 요청(Ctrl+Z 한 번). 추천 카드 순서 동일 → AI → 비슷(F6). **배포 메모: Alembic `0043`(새 표 `identity_stop_phrases` + 처음 문구 4행, 더하기만 — 기존 표 · 행은 읽지도 바꾸지도 않는다). 이미 있는 묶음의 '같은 글' 건수와 AI가 보는 줄 수가 달라진다(저장 행 불변).**
- v1.7.18 — 2026-12-03: Space 미리보기가 빨라진다 — 시트 머리와 빈 행 틀이 먼저 뜨고 받는 대로 채운다. 이 화면에서 한 번 연 뒤에는 박스를 고르고 0.3초 머물면 미리 받아 두고(한 번에 하나, 고름이 바뀌면 끊음), 같은 자리는 다시 받지 않는다. 저장 · 편집 뒤에는 낡은 시트를 보이지 않는다. 서버는 고른 Old 문서의 묶음만 짓고, 읽기 · 짓기 · JSON 만들기 시간을 `space preview timed`로 남긴다(F12).
- v1.7.17 — 2026-12-02: 여러 줄 잇기 띠와 ⇧G 범위 안내가 Old 칸 머리 대신 고른 마지막 박스 바로 아래에 선다(박스와 함께 스크롤, 아래 줄을 밀어냄 — 박스가 용지에 없으면 칸 머리). 고른 Old 줄이 New 문서 둘 이상에 이어져 있으면 연결 배지 옆 `n ⌄`가 이은 문서 목록을 열고, 고르면 그 문서 그 줄로 간다(지금 열린 곳 '열림', AI 제안 이음은 AI 모양)(D8 · F2 · F3).
- v1.7.16 — 2026-12-02: New 표 칸의 문장도 동일 · 비슷 추천과 AI 짝 계획 후보가 된다 — 카드 · 고름 막대 · 확정 단추가 칸을 `Table 2 · C-3`(행 머리, 없으면 `Row n`)으로 부르고, 숨긴 구역 칸은 빠진다. Old 칸은 여전히 후보가 아니다(표째는 F4). 같은 글 한 번에 확정은 칸 후보를 빼고, AI 계획은 표째 제안과 칸 제안이 겹치지 않는다(F5). **배포 메모: 이미 AI 짝 계획이 선 묶음은 Match(Ask AI to match)를 다시 실행해야 짝 없는 New 표 칸 AI 제안이 생긴다(동일 · 비슷 카드의 칸 후보는 업데이트 즉시).**
- v1.7.15 — 2026-12-02: 상위 SOP를 고르지 않는다(둘째) — New 목록에서 WI를 SOP로 끌어 상위 바꾸기, 'No parent SOP' 묶음과 알약이 사라진다. 참조로 찾은 들여쓰기(점선)는 읽기 전용으로 남고, 참조로 이어지지 않은 WI는 목록 끝에 선다(F17).
- v1.7.14 — 2026-12-02: 상위 SOP를 고르지 않는다(첫째) — 업로드 창 · 문서 정보 · Assign 새 문서 · 목록 읽기 · WI로 바꾸기에서 상위 칸이 사라지고 WI는 상위 없이 만들어진다(참조로 찾은 상위를 따름). 저장된 상위 값은 그대로 두고 API도 `parent_code`를 계속 받는다(F17).
- v1.7.13 — 2026-12-02: New 문서의 구역을 손으로 숨긴다 — 제목 우클릭 '이 구역 숨기기'면 그 제목 아래 같은 수준 이하가 접힌 `HIDDEN · 제목 · n문장` 줄이 되고(저절로 숨긴 줄도 같은 모양, Old는 DELETED 그대로), '숨김 풀기'로 돌아온다(Ctrl+Z 한 번). 숨긴 문장은 추천 · 결과물 B · C에서 빠지고, 숨긴 문장에만 이어진 Old 줄은 다시 할 일로 세며 검토 요청을 막는다. 숨긴 동안 그 구역으로의 AI 추천은 보이지 않다가 풀면 돌아온다(F9). **배포 메모: Alembic `0042`(새 표 `target_hidden_sections`, 더하기만 — 기존 행 불변).**
- v1.7.12 — 2026-12-02: 표 · 그림 이름을 나온 차례가 아니라 문서 캡션 번호로 짓는다(`Table 5` · `표 5` · `Figure 3`) — 캡션이 없으면 '번호 없는 표 n'(화면 · 결과물 언어를 따름), 한/영 짝 표는 한 이름 `Table 5 / 표 5`, 같은 번호가 둘이면 화면에만 `(2)`와 점(Excel은 문서 번호 그대로). 서버가 이름을 세어 보내고 머리 줄 · Tables 탭 · 끌기 표 · 결과물 · Excel이 같은 이름을 쓴다. 그림 머리 줄에도 이름이 뜬다(F10).
- v1.7.11 — 2026-12-02: New 문서(한 단 · 양 단)도 Old와 같은 손짓으로 여러 박스를 고른다 — 클릭은 하나, Shift+클릭은 범위, Ctrl(⌘)+클릭은 더하기 · 빼기, ⇧G 범위 고르기. 고른 New가 곧 잇기 대상 여럿이고(Old 하나면 모두에 더해 잇기, Old n이면 차례로), 고른 박스는 Old와 같은 테로 보인다. 범위에 낀 아직 이을 수 없는 박스(제목 등)는 건너뛰고 띠에 표시한다(확인표 F3 보완).
- v1.7.10 — 2026-12-02: 원본 보기(Space 미리보기)의 문단 번호를 Assign 번호 칸과 같은 값으로 보인다 — 그리개가 센 번호 대신 서버 값, 짝 없는 번호 문단(목차 등)은 번호를 숨기고 글머리표는 그대로. 번호 칸을 고치면 열어 둔 원본도 따라 바뀐다(확인표 F19 보완, v1.7.4의 numId 묶기는 걷음).
- v1.7.9 — 2026-12-02: 문단(조각) 아래 짝 풀기 단추도 주황, 이음 끊기 · 배정 취소는 빨강 윤곽(고름 막대 · 위 줄 · 오른쪽 칸 · 우클릭 메뉴, 삭제 되살리기와 꺼진 단추는 중립)(확인표 F14 보완).
- v1.7.8 — 2026-12-02: 고름 막대의 흐린 단추가 구체적 까닭을 툴팁 · 알림으로 보인다 — 위/아래 이웃 없음, 다른 언어라 짝으로 맺음, 이미 짝, 표 · 그림 · 캡션, 저장 전 고름 등(확인표 F16 보완).
- v1.7.7 — 2026-12-02: Assign에서 Old 여러 줄을 한 번에 잇는다 — 클릭은 하나, Shift+클릭은 범위, Ctrl(맥 ⌘)+클릭은 더하기 · 빼기. New 하나면 모두 여기, 개수가 같으면 문서 순서대로 하나씩, 다르면 띠가 까닭을 알리고 Enter를 막는다. 저장은 요청 하나 · Ctrl+Z 한 번, 확정 · 삭제 줄은 건너뛰고 상한을 넘으면 저장 없이 알린다. 고른 줄 안을 끌면 모두, 끄는 도중 Ctrl이면 더하기. ⇧G는 범위 고르기를 켜고 J/K로 늘리고 줄인다(F3).
- v1.7.6 — 2026-12-01: 이음이 다른 두 문장을 짝으로 맺으면 KO 따르기 · EN 따르기 · 둘 다(사유 필요)를 묻고 한 요청 · Ctrl+Z 한 번으로 맞춘다(배정된 줄도 짝을 맺고 풀 수 있음). 한 New에 짝째 붙은 짝을 풀면 그 New와 같은 언어만 남기고 알린다. 짝이 아닌 Old KO · EN이 서로 짝인 New 둘에 이어져 있으면 짝 제안 칩과 '한 번에 맺기 (n)'(연 문서 안). Pair view 끌기도 같은 창(F2).
- v1.7.5 — 2026-12-01: 한/영 짝의 한쪽만 골라 이어도 짝 전체가 이어지고 짝이 남는다 — New에 같은 언어 짝이 있으면 언어끼리, 한 언어뿐이면 둘 다 그 문장에(다른 언어는 결과물 A · Excel에서 '번역'으로 읽음), 다른 New에 걸린 짝 쪽은 옮김을 단추 줄 아래 미리 보인다. 일괄 수락도 같은 규칙(F1). 배포 메모: 짝 두 단위가 출처인 기존 문장(`merged`로 저장)은 그 묶음을 다음에 저장할 때 `as_is` · `rewritten`으로 바뀔 수 있다.
- v1.7.4 — 2026-12-01: 원본 보기(Space 미리보기)가 같은 목록 정의를 쓰는 문단 번호를 Word처럼 이어 센다 — 제목 1 · 2와 제목 3이 서로 다른 번호 묶음이라 0.28.5처럼 보이던 것(F19).
- v1.7.3 — 2026-12-01: 업로드 창이 파일 이름에 WI · Work Instruction · 작업지침이 있으면 종류 처음 값을 WI로 둔다(드롭다운으로 바꿀 수 있음, F15).
- v1.7.2 — 2026-12-01: Assign에서 J/K로 칸보다 큰 박스(큰 표)에 가면 가운데가 아니라 위끝부터 보이고, 표 조각만 있는 단위도 찾아간다(F13).
- v1.7.1 — 2026-12-01: 짝 풀기 단추 · 우클릭 메뉴 항목을 주황(주의) 톤으로, 떨어진 한/영 짝 안내 줄은 괄호선이 그어져도 남는다(F14).
- v1.7.0 — 2026-12-01: Assign 고름 막대의 단추가 메뉴 항목이 없을 때도 id 대신 이름을 보인다(F16).

## v1.5.0 — 2026-11-21

- **범위**: v1.4.0 뒤 dev 업데이트 v1.4.1~v1.4.19 — 사용자가 v1.4.0을 실제 SOP로 시험한 Assign 피드백 13가지(B1–B13). 줄마다의 기록은 git 이력의 이 파일(`v1.5.0` 태그 바로 앞 커밋)에 있다.
- **주요 변경**:
  - **Assign 고름 · 스크롤 · 삭제 줄**(v1.4.1~v1.4.4): 삭제 · 확정 뒤 다음 고름은 같은 문서 · 같은 탭 안에서만(삭제는 바로 아래 박스), Space 미리보기가 누른 박스의 행으로, 표 벗기기 · 다시 표로 뒤 보던 자리 그대로, 삭제 줄은 고른 동안만 펼치고 우클릭 · 결정 칸에 **Undo delete**.
  - **박스 글 · 번호**(v1.4.5, v1.4.10): 박스 안 줄바꿈은 띄어쓰기로, 글 앞 번호는 처음부터 번호 칸(**Read from text**). 번호 칸 창에 ◀ ▶ — 연속 번호는 단계를, 점 기호 · 직접 번호 · 번호 없는 줄은 들여쓰기를 저장하고, 아래로 이어진 같은 단계 · 같은 꼴 줄이 함께 바뀐다.
  - **끌어 합치기 · 짝 되돌리기 · 언어 → 모양 전환**(v1.4.6~v1.4.8): 이웃한 같은 언어 박스에 끌어 놓으면 합치기, 짝 맺기 · 풀기가 <kbd>Ctrl</kbd>+<kbd>Z</kbd> 줄에, 짝을 같은 언어로 바꾸면 이웃한 짝은 합치고 떨어진 짝은 풀며 알림의 **Undo** 한 번에 돌아온다.
  - **1단 보기 짝 엿보기**(v1.4.9): 짝 안내 줄을 한 번 누르면 오른쪽 짝 판, 그림 **Show position** 도 같은 판(폭 600px, 그림 자리는 점선 네모).
  - **문단 Excel에 편집 반영**(v1.4.11~v1.4.12): 확정 삭제 줄은 Remark "Deleted" · 취소선 · 회색, 원문에서 이어진 줄을 한 문장으로 확정했으면 한 행, 벗긴 표의 숫자 칸 번호는 그 표 안에서만 Section No., 점 기호 줄은 "5.1 •", Text 칸 들여쓰기 = 용지 번호 단계.
  - **표 캡션**(v1.4.13~v1.4.15): 칸 안 표의 캡션 · 괄호 꼴 캡션을 올릴 때 읽고(추출기 8), 벗긴 줄도 거리 제한 없이 캡션으로, 지정 길 넷(우클릭 **Use as caption of** · **☝ Pick a line on the paper** · 끌어 놓기 · 직접 쓰기).
  - **벗긴 표 AI 순서 제안**(v1.4.16): 표 머리 **✦ AI order** — 제안을 그 자리에서 미리 보고 **Apply suggestion** 한 번(<kbd>Ctrl</kbd>+<kbd>Z</kbd>로 되돌림) 또는 **Keep as is**. AI는 순서만 제안한다.
  - **업무흐름도를 간이 그림으로**(v1.4.17~v1.4.18): Word 도형 캔버스 · 묶음을 흑백 PNG 그림 하나로 그리고(추출기 9), 도형 안 글은 그림 아래 접힌 **Text in figure** 목록에만. 문서에 적힌 선 굵기 · 글자 크기는 상한 안으로 묶는다.
  - **WI 상위 SOP 선택 · 참조로 찾은 상위**(v1.4.19): WI 상위를 비워 둘 수 있고(**None — find by reference**), 올린 New SOP의 확정 참조 줄 번호가 WI 번호와 같으면 그 SOP의 자식으로 본다(Documents에 점선 줄 + **Linked by reference**).
- **배포 메모**:
  - **운영 배포 2026-11-23 무렵(월요일, 사용자 기억 — 정확한 날은 GitLab 파이프라인 기록).** 운영 상단 바 v1.5.0 확인(사용자 2026-11-27). 아래 `0035`를 포함한 이 배포 메모가 그때 적용됐다.
  - **Alembic `0035`가 운영 DB의 기존 Unit 글(`units.text`)의 줄바꿈을 띄어쓰기로 바꾼다(사용자 승인 2026-11-21, 길이 그대로 · 확정한 New 문장 글은 그대로 · 되돌리지 않음) — 배포 전 백업(`docs/deploy/backup.md`)이 있는지 확인한다.**
  - **Alembic `0036`(`units.indent_shift` · `unit_edits.indent_changes` 열 추가), `0037`(`ai_jobs` 종류 CHECK에 `unwrap_order` 추가) — 기존 행의 값은 바꾸지 않는다.**
  - **AI 프롬프트 `prompt.unwrap_order` 추가(기동 때 v1로 시드).**
  - **추출기 7 → 9: 이미 올린 문서는 다시 올려야 칸 안 캡션 · 흐름도 그림이 적용된다.**
  - env · 권한 · 의존성 · 베이스 이미지 변경 없음.
- **검증과 한계**: 릴리스 앞 dev(v1.4.19) 워크트리에서 backend 3,235 · ruff · vitest 1,918 · lint · tsc · `npm run build`(경고 0), 전체 스모크 2,069 중 2,068 통과 — 남은 하나(`assign: Space preview - pressing the same box again …`의 다시 가운데 맞추기)는 새 DB에서 그 단계만 다섯 번 모두 통과해 흔들림으로 보고 기대값은 그대로 두었다. pytest의 `test_preview_matches_the_file`도 미리보기와 파일이 분 경계를 넘어 "Exported at"이 1분 달라 한 번 실패했고 다시 돌려 통과했다. 감사 넷: 대비 전 장면 · 겹침 72 · 배치 196(극단 자료) 통과, 사용 설명서 · 시스템 설명서 그림 다시 뽑기. 실제 SOP · 실제 모델로는 검증하지 못했다(합성 SOP와 가짜 AI).

## v1.4.0 — 2026-11-20

- **범위**: v1.3.0 뒤 dev 업데이트 v1.3.1~v1.3.3 — Assign 끝 아이콘 정리와 v1.3.0 감사 셋, 빈 템플릿 용지 위 나누기 · 합치기 · 짝, 삭제 · 이동 우클릭 메뉴와 단축키. 줄마다의 기록은 git 이력의 이 파일(`v1.4.0` 태그 바로 앞 커밋)에 있다.
- **주요 변경**:
  - **끝 아이콘 정리**(v1.3.1): Assign Old 조각 오른쪽 위 아이콘은 드문 것만(나눔 · 합침, 떨어진 짝, AI 나누기 제안, 확인할 참조 줄, 누락 의심). 확정은 글 아래 간 곳 줄, 짝은 짝 카드가 말하고, AI 칸 · 삭제 추천은 간 곳 줄 자리에 "AI · 문서 칸"으로 보라 점선 밑줄. 번호 칸 "+" 대비 4.5:1. v1.3.0 감사에 남은 셋은 재는 법을 고쳤다.
  - **빈 템플릿 용지 손짓**(v1.3.2): **New · from Assign** 용지에서도 박스를 두 번 눌러 **Split here**(<kbd>S</kbd>), 틈의 **Join** 으로 같은 언어는 합치고 한/영은 짝으로 맺는다. 확정 저장이고 <kbd>Ctrl</kbd>+<kbd>Z</kbd>로 한 동작씩 되돌린다.
  - **삭제 · 이동 바로 하기**(v1.3.3): 우클릭 메뉴 **Assignment** 가 **Unassign** · **Move to another document…** · **Delete**(빨간 글자) 차례, <kbd>Del</kbd> · <kbd>⌫</kbd>는 삭제 확정, <kbd>M</kbd>은 이동 창을 연다.
- **배포 메모**: 스키마(Alembic) · env · 권한 · 의존성 · 베이스 이미지 · AI 프롬프트 변경 없음 — 프런트만 바뀌었다.
- **검증과 한계**: backend 3,124 · vitest 1,822 · lint · tsc · ruff, 사용 설명서 그림 다시 뽑기. 전체 스모크 · 감사 넷은 이 릴리스 커밋에서 다시 돌리지 않았다 — v1.3.1에서 배치 196 · 겹침 72 · 대비 전 장면 · Assign 스모크 997, v1.3.2 · v1.3.3은 각 브랜치에서 Assign 스모크 통과. 실제 SOP · 실제 모델로는 검증하지 못했다(합성 SOP와 가짜 AI).
  - **운영 배포 2026-11-20.** 사용자가 사내 GitLab 파이프라인으로 올렸다. 그전 운영 배포 기록은 v1.1.0(2026-11-16)뿐이라 v1.2.0 · v1.3.0의 배포 메모(Alembic `0020`~`0034`, 새 권한 `outline.manage`를 관리자 역할에 주기, **관리 → AI guidelines** 에서 `prompt.classify` 새 버전 저장)가 이 배포에 함께 적용된다. 같은 날 실사용자에게 접속 안내 메일을 보내 **이 배포부터 운영 DB에 실제 데이터가 쌓인다.**

## v1.3.0 — 2026-11-20

- **범위**: v1.2.0 뒤 dev 업데이트 v1.2.1~v1.2.12 — AI는 제안만(서버 · 화면), 원문 다듬기 작은 고침들, 표 행 나누기 · 대응 표 함께 벗기기 걷기, Reference 절 REF 확정, 변경 종류 둘("=" / 수정), Assign 쪼개기 시안 1 · 시안 2. 줄마다의 기록은 git 이력의 이 파일(`v1.3.0` 태그 바로 앞 커밋)에 있다.
- **주요 변경**:
  - **AI는 제안 기록에만**(v1.2.1): AI 분류 · 묶기가 판단 · New 문장을 쓰지 않고 제안으로만 남는다. 사람이 **Use** 로 받으면 채택이 남고, 배경 AI가 사람이 보던 줄의 저장을 막지 않는다. 혼자 연달아 고칠 때의 "다른 사람이 먼저 바꿨습니다"가 없어졌다.
  - **원문 다듬기 작은 고침**(v1.2.2~v1.2.6): 편집 직후 되돌리기의 콘솔 404, 번호 칸 바깥 누르기 · Esc 닫기, **Join** 단추는 고른 조각 위아래 틈에만, 삭제 · 이동 Remark 선택(비우면 "Deleted"/"Moved"), 깊은 번호도 잘리지 않는 번호 칸 폭.
  - **표 단순화**(v1.2.7 · v1.2.8): 대응 표 함께 벗기기와 표 행 나누기를 걷었다 — 표는 통째로 두거나 벗겨 칸 문장으로.
  - **Reference 절 REF**(v1.2.9): 올릴 때 Reference 절 아래 줄을 REF로 확정한다(추출기 6, 새로 올리는 문서부터).
  - **변경 종류 둘**(v1.2.10): "=" / 수정(Modified)을 앱이 정한다(말투 · 표 구성 변경은 수정으로). AI 짝 맞추기는 종류를 다시 묻지 않는다.
  - **Assign 시안 1**(v1.2.11): 누른 박스만 골라지고 편집 중에도 결과 박스로 따라간다. 처리 중은 그 자리 알약 · 쉬머로 보이고 그 박스만 잠긴다. 편집 뒤에는 고친 문서만 다시 받는다. 삭제 확정 줄은 흐린 한 줄로 접힌다. 앱 전체 끌어 놓기가 한 모양(흐린 원래 박스 · 도착지 붙은 한 줄 카드 · 점 달린 선)이다. 따로 쓴 문서에서도 끌어 짝을 맺고, 짝 카드 안 순서를 손잡이로 바꾼다.
  - **Assign 시안 2**(v1.2.12): 번호 칸 종류(**1.2.3 Continuous** · • ○ ▪ · **A-1 Custom** · **None**)와 원문 번호 노트, 벗긴 표 줄 차례를 손잡이로, 그림은 **Figures n** 탭 카드(**Show position** 판 · **Delete**), 문단 Excel 다섯 열(`Section No. | Text | Lang | Number note | Remark`)과 한 단 보기 Space 미리 보기, Old 줄을 이미 쓴 New 표의 칸에 잇기(결과물 A Place `Table n · R r C c`), 빈 템플릿 기본 보기를 Old · New와 같은 용지로(손잡이로 순서 · 칸 옮기기, 번호 칸은 C 번호 표시).
- **배포 메모**: 스키마 변경 Alembic `0031`(AI는 제안만 — **AI가 쓴 New 문장을 지우고 그 판단을 미배정으로 돌린다**, 제안 행은 남는다) · `0032`(변경 종류 둘 — 말투 · 표 구성 변경을 수정으로) · `0033`(`units.pair_seq`) · `0034`(`units.unwrap_seq` · `unit_edits.unwrap_seq_changes`), backend 기동 때 자동 적용. 새 env · 권한 · 의존성 · 베이스 이미지 변경 없음. AI 분류 프롬프트 `prompt.classify`가 바뀌었다(변경 종류를 묻지 않음, `table_row` 없음) — 기존 DB에는 시드가 닿지 않으므로 **관리 → AI guidelines** 에서 저장소의 `backend/app/sop/ai/seeds/prompt.classify.md` 내용을 새 버전으로 저장한다. `prompt.match`는 쓰지 않는다(AI match 작업을 걷음). 추출기 5 → 7: Reference 절 REF(6)와 문장 속 그림 자리(7)는 새로 올리는(다시 올린) 문서부터 탄다 — 옛 문서의 그림 위치 보기는 그림 블록 앞 줄 뒤에 선만 긋는다.
- **검증과 한계**: backend 3,111 · vitest 1,812 · lint · tsc · ruff, 합성 시드에서 전체 스모크(첫 판 1,979 통과 · 6 실패 → 읽는 자리 고침 뒤 assign 997 ALL PASS), 감사(배치 194/196 · 겹침 68/72 · 대비는 접기 장면에서 멈춤 — 아래), 사용 설명서 그림 다시 뽑기. 실제 SOP · 실제 모델로는 검증하지 못했다(합성 SOP와 가짜 AI). PostgreSQL에서 `0031`~`0034` 업그레이드는 확인하지 않았다(로컬은 sqlite). 칸 글이 번호 꼴("F-45-30-11")이면 번호로 읽혀 문단 Excel Section No. 칸으로 간다(번호 읽기 규칙 그대로). 감사에서 셋이 남았다 — 모두 v1.2.11에도 있던 것(시안 2 전)으로 다음 dev 업데이트에서 고친다: 겹침 감사의 Assign 그 자리 잇기 메뉴가 이은 New 줄을 덮음, 대비 감사의 상태 필터 접기 장면이 시드에서 묶음 한 줄이 생기지 않아 재지 못함, 배치 감사(극단 자료) TW1의 한 단 보기에서 600자 표 칸이 그려지지 않음.

## v1.2.0 — 2026-11-19

- **범위**: v1.1.0 뒤 dev 업데이트 v1.1.1~v1.1.54 — 끌어다 놓기, 표·그림·캡션과 참조, Documents 목록 개편, 참조 지도(Map), Assign 결정 칸 개편과 긴 문서 속도, 회사 템플릿 골격(1–9장), 표 풀기·표준화, 개발 기반(신뢰 기반). 줄마다의 기록은 git 이력의 이 파일(`v1.2.0` 태그 바로 앞 커밋)에 있다.
- **주요 변경**:
  - **끌어다 놓기**(v1.1.4~v1.1.8 · v1.1.22): Order에서 줄 덩어리를 끌어 순서·깊이를 바꾸고 다른 칸으로 옮긴다. Assign에서 Old 조각을 이미 쓴 New 문장에 끌어 잇고, 아직 쓰지 않은 문서의 문장 사이·빈 칸·옆 나무에 끌어 보낸다. Pair view(KO | EN 두 칸)에서 끌어서 짝을 맺는다. 놓으면 바로 확정되고 알림의 **Undo** 로 되돌린다.
  - **표·그림·캡션과 참조**(v1.1.9 · v1.1.15): 표·그림을 한 묶음으로 배정하고 캡션은 제 단위가 된다(캡션 필수 확정). 결과물에서 표·그림 번호를 다시 매기고, 본문의 "표 3" 같은 참조를 연결해 사라지면 검토 알림으로 알린다.
  - **Documents 목록 개편**(v1.1.10 · v1.1.12 · v1.1.16 · v1.1.20): Old · New 목록이 값이 글자로 보이는 두 줄 줄이 됐다. New는 칸 상태 막대와 N/A 칸 상태 표, WI를 SOP 줄에 끌어 상위 SOP를 바꾼다(알림의 **Undo**). 올리기 창은 Old · New 두 묶음이다.
  - **참조 지도(Map)**(v1.1.11 · v1.1.13 · v1.1.14 · v1.1.17 · v1.1.24): Bundle 안의 Map 화면에서 문서 사이 참조를 List와 지도로 본다. 구성원에게만 문장 줄이 보이고(남의 Bundle은 번호·제목·상태·수만), 줄을 누르면 Assign에서 그 줄을 고른 채 연다(줄 주소 `?doc=&unit=`).
  - **Assign 결정 칸과 속도**(v1.1.1~v1.1.3 · v1.1.18~v1.1.29 · v1.1.33 · v1.1.36): Remark 줄, 변경 종류 아이콘 세 칸(고쳐서 확정 **E** · 배정 취소 **U**), 위쪽 줄 줄이기, 추천 카드 ↔ New 칸, Old 문서 대시보드와 문단 Excel, New 칸에서 고른 줄의 AI 제안만 보기, Space를 누르고 있으면 Excel 미리보기. 긴 문서(1,300문단 합성)가 짧은 문서처럼 스크롤·호버된다.
  - **회사 템플릿 골격**(v1.1.30): SOP 칸이 회사 템플릿 1–9장이다(6장 절차·부록만 번호). 관리자가 Admin의 **Outline** 탭에서 표준 골격을 고치고, 문서마다 절차·부록·범주를 선언하며, 표준과 다름·빈 필수 칸을 보인다.
  - **표 풀기·표준화**(v1.1.31 · v1.1.32 · v1.1.34~v1.1.52, 새로 올리는 문서부터): Word 읽기가 더 정확하고 구조 신호를 남긴다. 번호는 Old 카드의 번호 칸에(고치기·따라 고치기), 목차는 접힌 블록으로 저절로 삭제, 제목처럼 잡힌 조항은 문장으로, 띠 표는 절 제목 줄로, 표를 벗기면 문장 카드로(표 안 표는 제 자리로, 한/영 대응 표는 함께), 표·그림마다 캡션 자리. New 칸과 Order에 템플릿 보기(끌어 놓기 · 눌러 보낼 곳 고르기), Order 글머리 기호 들여쓰기, 여러 Old 줄에서 온 문장의 출처 꼬리표.
  - **안정화와 개발 기반**(v1.1.50~v1.1.54): 되돌리기 뒤 고른 줄 정리, 글머리 기호 끌기 깊이, 화면 확인 스크립트 안정화. 새 코드의 effect·타이머 제한과 소스 검사 시험, 서버 규칙과 화면 사본의 공용 사례 대조, 화면 확인 스크립트를 화면별 파일로(이 대조가 캡션 후보의 빈 문단 판정 어긋남을 찾아 고쳤다).
- **배포 메모**: 스키마 변경 Alembic `0020`(캡션 단위) · `0021`(`caption_refs`, 옛 문서 참조 백필) · `0022`(글머리 기호 표시) · `0023`·`0024`(문서마다 골격 사본, 옛 15칸 자료를 1–9장으로 옮김) · `0025`(블록 · 표 구조 신호) · `0027`(목차 줄 `noise_kind`) · `0028`(문단 번호) · `0029`(제목 → 문장) · `0030`(그림 여럿 ↔ 캡션 하나) — `0026`은 없다, backend 기동 때 자동 적용. 새 권한 `outline.manage`(Admin **Outline** 탭) — 배포 뒤 관리자 역할에 준다. 새 env · 의존성 · 베이스 이미지 변경 없음. AI 분류 프롬프트 `prompt.classify`는 기존 DB에 시드가 닿지 않으므로 **관리 → AI guidelines** 에서 저장소의 `backend/app/sop/ai/seeds/prompt.classify.md` 내용을 새 버전으로 저장한다(v1.1.9). 표 풀기 규칙(번호 칸 · 목차 · 제목 → 문장 · 띠 표 · 구조 신호)은 새로 올리는 문서부터 탄다 — 이미 올린 문서는 다시 올려야 한다.
- **검증과 한계**: backend 3,092 · vitest 1,625 · lint · tsc · ruff, 합성 시드에서 전체 스모크 ALL PASS 1,824와 감사(배치 · 겹침 · 대비). 실제 SOP·실제 모델·실제 EQUIS 값으로는 검증하지 못했다(합성 SOP와 가짜 AI). PostgreSQL에서 `0020`~`0030` 업그레이드는 확인하지 않았다(로컬은 sqlite). 쓴 DB로 다시 돌린 전체 스모크에서 Assign 제목 → 문장 단계의 콘솔 404(`groups/by-unit`)가 하나 남았다 — 다음 업데이트에서.

## v1.1.0 — 2026-11-16

- **범위**: v1.0.0 뒤 dev 업데이트 v1.0.1~v1.0.37 — EQUIS 문서 번호 조회와 참조 줄(REF), 네 단계 워크플로우(Documents · Assign · Order · Outputs), 쪼개기·원문 고치기 화면을 Assign으로 합치기, Documents 개편, AI 미리 돌리기와 대기 줄 순서. 줄마다의 기록은 git 이력의 이 파일(`v1.1.0` 태그 바로 앞 커밋)에 있다.
- **주요 변경**:
  - **EQUIS 문서 번호 조회와 참조 줄**(v1.0.1 · v1.0.14~v1.0.19): 문서 번호를 사내 EDW의 EQUIS 문서 표에서 조회해 **Documents** 와 New 목록의 줄에 표시를 붙이고(**Current** · **Check** 등), EQUIS에 있는 번호의 제목은 EQUIS 이름으로 맞춰 잠근다. 다른 문서를 가리키는 문장은 참조 줄(**REF**)로 확인하고, 번호·이름이 EQUIS와 어긋나면 Assign의 Old·New 양쪽과 결과물 B·C에 작은 표시가 뜬다. Excel에 문서 목록 시트(다섯째)가 생겼다. EQUIS 설정이 비어 있으면 화면은 v1.0.0과 같다.
  - **네 단계 워크플로우**(v1.0.2~v1.0.5 · v1.0.13): 레일이 **Documents** 1 · **Assign** 2 · **Order** 3 · **Outputs** 4가 됐다. To-Be 목록은 Documents 화면으로, 검토는 Outputs 화면 위의 띠로 들어왔다. 확정이 곧 경계 확인이라 경계 확인을 따로 하지 않는다. 배정하다가 보낼 곳(문서·단계)을 바로 더하고 지운다.
  - **문장 다듬기를 Assign 한 화면으로**(v1.0.6~v1.0.12 · v1.0.20~v1.0.30 · v1.0.35): 쪼개기 화면과 원문 고치기 화면이 없어지고 그 도구가 모두 Assign에 있다 — 자르기·합치기·붙이기·풀기, 한/영 짝(이웃·떨어진 문장·셋 이상), 표 행 나누기, 고른 글자로 새 Unit, AI 나누기 제안, 누락 의심 경고 확인. 배정된 문장을 고치면 한 번 묻고 배정을 푼다. 오른쪽 칸은 세 걸음(1 **Shape** → 2 **Where it goes** → 3 **Decide**)이다. 문서 하나만 넓게 보는 한 단 보기(<kbd>V</kbd>)가 생겼고, 이미 쓴 New 문서의 문장도 같은 도구로 다듬는다(한 단으로 열거나 양 단에서 그 자리에서). 옛 `/split` 주소와 **Open in Assign** 은 그 문서를 한 단으로 연다.
  - **Documents 개편**(v1.0.31~v1.0.34): 목록이 **Old documents** 와 **New documents** 둘이고 올리는 곳은 하나다. 이미 쓴 New 파일은 그 문서의 줄에 붙는다. New 목록은 번호를 적어 더하고(여러 줄 붙여 넣기) 칸마다 바로 저장하며, EQUIS가 아는 값은 제안 칩으로 뜬다. AI가 켜져 있으면 양식에 맞추지 않은 계획 파일·글에서 새 문서 목록을 읽어 미리 보기로 제안한다(**Read a list with AI…** — 넣은 글에 없는 번호는 버리고, 사람이 더하기를 눌러야 들어간다).
  - **AI 미리 돌리기와 대기 줄 순서**(v1.0.37): 이미 쓴 New 문서가 있는 묶음은 파일 읽기가 끝나면 옛↔새 문장 묶기 제안이 저절로 와 있고, **Assign** 에 처음 들어오면 남은 줄의 분류가 저절로 시작한다(**Background** 표시, 취소하면 다시 시작하지 않는다). 직접 누른 요청은 늘 미리 돌리는 작업보다 먼저 처리된다. 여러 줄 한 번에 삭제·이동이 AI 제안 줄을 받는다. 미리 돌리기만 끝나는 동안에는 화면이 15초에 한 번만 다시 받는다.
  - **남겨 둔 것 고치기**(v1.0.36): 좁은 창(1120px)의 New 목록 표, 한 단 보기의 넓은 표, 줄 정보를 받는 동안 누른 **Hold** · 확정, 양 단 New 칸의 선 끌기와 떨어진 문장 짝 맺기, 한 단으로 접을 때의 움직임, 장비 SOP 줄을 WI로 바꾸기, AI가 읽은 목록을 저장 한 번으로 더하기.
- **배포 메모**: 스키마 변경 Alembic `0016`(`equis_lookups`) · `0017`(`unit_refs`) · `0018`(AI 작업 종류 `tobe_list`) · `0019`(`ai_jobs.priority` · `background`) — backend 기동 때 자동 적용. 새 env: `N8N_QUERY_URL` · `EQUIS_EDW_TABLE` · `EQUIS_DOC_URL_BASE`(셋 중 하나라도 비면 EQUIS 조회가 꺼진다, `docs/deploy/setup-once.md`), `AI_AUTO_PREPARE`(기본 켬 — AI 서버를 나눠 쓰는 부하가 걱정이면 `false`). 새 AI 지침 키 `prompt.tobe_list`는 기동 때 시드된다. 배포 전에 줄 서 있던 변경 종류 작업(`match`)은 배포 뒤 낡음으로 끝난다 — **Ask AI to match** 를 다시 누른다. 새 의존성 없음.
  - **운영 배포 2026-11-16.** 사용자가 사내 GitLab 파이프라인으로 올렸다(그전 운영은 v1.0.0). v1.0.1~v1.0.37의 배포 메모(Alembic `0016`~`0019`, 새 env 넷)가 이 배포에 함께 적용됐다.
- **검증과 한계**: 실제 SOP·실제 모델·실제 EQUIS(EDW) 값으로는 검증하지 못했다 — AI 층은 합성 SOP와 가짜 AI, EQUIS는 가짜 조회 응답으로만 봤다. PostgreSQL에서 `0019` 업그레이드와 작업 꺼내기 질의는 확인하지 않았다(로컬은 sqlite).

## v1.0.0 — 2026-11-14

- **범위**: v0.16.0 뒤 dev 업데이트 v0.16.1~v0.16.15 — 화면 검토 반영 6~14/14, 용지 표시 정리, 언어 축 걷어 내기 (1)~(4)(결과물 한 벌), 작은 화면 개선, 언어 탭·Assign 오른쪽 패널, 연결선 꼬리·Split 확인 흐름, Assign 되돌리기, dev 정리 검토의 고침과 결정 반영. 사용자 결정으로 첫 정식 버전(MAJOR 1.0.0)으로 올렸다.
- **주요 변경**:
  - **화면 검토 반영**(v0.16.1~v0.16.4): Assign 그 자리 메뉴가 이은 줄을 덮지 않고 화면 안에, 오른쪽 패널 280~420px, 도구 줄은 좁으면 오른쪽 단추를 아이콘으로. 못 여는 Bundle은 여섯 단계 모두 **Bundle not available**. 서비스 마크 4줄, 관리 화면(HR 미설정 안내·구성원 창·권한 칩 +N), 끝난 AI 작업 한 줄과 "12 / 14".
  - **용지·상태 표시**(v0.16.5): 절 번호 칸·**ON HOLD** 칩·Unit 상태 칩 한 벌, Assign 첫 진입 **All**과 상태 필터 접기.
  - **언어 축 걷어 내기**(v0.16.6·v0.16.12): 진행 숫자·검토 조건·결과물이 줄(한/영 짝 하나 또는 짝 없는 Unit 하나) 기준 한 벌. Split **Join** 하나와 **One sentence | KO/EN pair**, 배정은 언어로 막지 않음·New 짝 함께 고르기·**Remark**, 승인 시스템 이름 EQUIS. 결과물 A·B·C·요약·Excel 한 벌(판 전환 없음) — A 의미 묶음 7열, **Export Excel** 미리보기(파일과 같은 시트 모델)·Graphite·서버가 짓는 파일 이름, 섹션 번호는 문장마다(한/영 짝이 함께 놓이면 영어 번호·한글 생략), 칸 제목(**Slot heading**), 검토 조건에 옛 문서 버전, 결과물 C 순서 바꾸기 바로 반영·미끄러짐·이어 그리기.
  - **Split·Assign 화면**(v0.16.7~v0.16.11): KO 파랑·EN 초록 탭은 올림·고름·포커스 때만, Old 우클릭 메뉴·Remark 창·안 쓴 문서 미리 보기, Assign 오른쪽 패널 순서(**Where it goes** 목록 → 아래 고정 **Decide**), 먼 이음은 옅어지는 꼬리, Split 경계 확인 흐름(칩 뒤집힘·단추 줄 꺼짐 뒤 다음 Unit)과 경계 확인의 Ctrl+Z.
  - **Assign 되돌리기·다시 하기**(v0.16.13): 도구 줄 **Undo**·**Redo**와 Ctrl/⌘+Z, 판단 저장마다 앞뒤 스냅숏, 그 사이 바뀐 줄은 거절(409 `undo_conflict`).
  - **검토 고침과 결정**(v0.16.14~v0.16.15): v0.16.1~v0.16.13 의도 대조로 찾은 회귀 — 그 자리 메뉴가 New 짝을 덮음, Split 느린 응답에 옛 단추 줄이 다시 켜짐, 되돌리기가 짝·번역 불변식을 놓침. 사용자 결정 — 결과물 C 순서가 바뀐 문서로의 되돌리기 거절과 줄 번호 알림, 엮은 문서 미리 보기의 문장 번호, Split 넘어간 조각 단추 바로, 숨긴 같은 머리말까지 남은 경계 수.
  - 사용 설명서 `version` 1.0 — 글·그림을 화면에 맞췄다. 끝난 구현 계획 5개(용지 표시·화면 검토·언어 축·결과물 한 벌·Assign 되돌리기)를 지웠다(git history에 남는다).
- **검증**: 릴리스 커밋에서 backend pytest 전체 2246·ruff, frontend tsc·lint·vitest 781·프로덕션 빌드 경고 0. 브라우저 스모크 SOP·배치 감사(극단 자료)·겹침 감사는 v0.16.15에서 통과했고 릴리스 때 다시 돌리지 않았다. 합성 SOP·가짜 AI·dev 로그인이고 실제 SOP·모델·운영 서버는 미검증.
- **배포 메모**: 스키마 변경 Alembic `0013`(새 문장 `remark`)·`0014`(`target_sentences.kind` 길이)·`0015`(`decision_steps` 표) — backend 기동 때 자동 적용. 새 env·새 의존성 없음. 이미 있는 Bundle은 섹션 번호가 문장마다 한 줄로 다시 세어진다(짝의 두 문장이 둘 다 "번호"면 5.1·5.2) — 자료를 옮기지 않으니 결과물 C에서 사람이 번호 표시를 고친다.
  - **운영 배포 2026-11-14.** 사내 GitLab 파이프라인(`deploy-production` ▶)으로 올렸다(그전 운영은 v0.10.1). v0.11.0~v0.16.0이 함께 나가 그 버전들의 배포 메모(Alembic `0010`~`0015` 포함)가 이 배포에 함께 적용됐다.

이전 릴리스(0.x — v0.1.0~v0.16.0)는 [`docs/history/CHANGELOG-archive.md`](CHANGELOG-archive.md).

## v0.16.0 — 2026-11-12

- **범위**: v0.15.0 뒤 dev 업데이트 v0.15.1~v0.15.2 — 화면 검토 반영 1~5/14, Split 틈·조각 다듬기.
- **주요 변경**:
  - **긴 글 표·극단 자료**(v0.15.1): 긴 글에서도 관리 목록·History 표 줄이 두 줄로 유지(전체 글은 툴팁·상세 창), To-Be 상위 SOP 칸 폭 고정·N/A 칸 여러 단. 극단 자료 시드(`seed_sop_worst.py`)와 배치 감사(`pw-layout-audit.mjs`)를 더했다.
  - **Split**(v0.15.1~2): 넓은 표는 조각 안에서만 가로 스크롤, 고른 Unit이 없으면 오른쪽 패널은 진행 요약만, 도움말 기본 접힘. 합치기 단추는 다시 글 시작 자리에, 조각의 빈 곳·왼쪽 탭을 눌러도 고르고, 틈은 포인터가 잠깐 머물러야 벌어지며 점선이 차오른 뒤 단추가 튀어나온다(나타난 뒤에만 눌림). 언어가 달라 못 합치는 틈은 보라색 **Pair up and down**. 문장 끝 ↵ 대신 고른 조각 아래로 펼쳐지는 단추 줄(확인·두 번 눌러 확인 취소·짝 풀기·합치기 풀기). 새 편집 `unmerge`(합치기 전 Unit을 원래 ID로 되살림)와 보기 응답 `can_unmerge`.
  - **결과물**(v0.15.1): A 고정 열과 6줄+**Show more**, B 긴 코드 가운데 말줄임과 'N more', C 줄 끝 단추는 글 흐름 안에 늘 흐리게.
  - 사용 설명서 글·그림 56장을 새 화면에 맞췄다.
- **검증**: 릴리스 커밋에서 backend pytest 전체 2051·ruff, frontend tsc·lint·vitest 578·프로덕션 빌드 경고 0. 브라우저 스모크 SOP·배치 감사(보통·극단 자료)는 각 dev 업데이트 브랜치에서 통과했고 릴리스 때 다시 돌리지 않았다. 합성 SOP·가짜 AI·dev 로그인이고 실제 모델·운영 서버는 미검증.
- **배포 메모**: 스키마 변경·새 env·새 의존성 없음.
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.15.0 — 2026-11-11

- **범위**: v0.14.0 뒤 dev 업데이트 v0.14.1~v0.14.4 — 개발 스택·버전 규칙, v0.14 피드백 21건, 절 탭 폭·호버 순서, Assign 연결 표시.
- **주요 변경**:
  - **개발 스택·버전 규칙**(v0.14.1): `dev` 브랜치를 :4444에 push마다 자동 배포(테스트를 기다리지 않음), dev PATCH·main MINOR 규칙. 개발 스택 로그인은 비밀번호 없이 로컬 계정이나 직원 디렉터리에서 골라 그 사람 권한으로. backend 시험 병렬화(로컬 9분 43초 → 2분 38초), 워커 취소 시험 흔들림 수정.
  - **Documents·To-Be**(v0.14.2): 업로드 창은 Old 전용, 이미 쓴 New 문서는 To-Be의 **Upload written**에서. 번갈아 배치 그림·줄 끝 단추 묶음·언어 배치 드롭다운 고정 폭·좁은 칸 경고 칩.
  - **Split**(v0.14.2~3): 절 번호는 블록 왼쪽 탭(언어 색, 보류 빗금, 깊이만큼 들여씀, 짝은 한 폭, 번호 없는 조각은 직전 폭)으로 한 번만. 문장 우클릭 메뉴(못 하는 동작은 까닭 툴팁), 문장 단위 **AI split this sentence**와 AI 제안 탭, 언어 배치와 안 맞는 줄 경고, 넓은 오른쪽 칸. 문장 끝 확인 단추는 ↵ 화살표만.
  - **호버 단추 순서**(v0.14.3): 폭이 넓어지는 단추는 색이 먼저 바뀐 뒤 180ms 쉬고 펼쳐진다(키보드 포커스·움직임 줄이기는 바로).
  - **Assign**(v0.14.2~4): Old 칸 본문·머리말·꼬리말 탭, 항상 두 칸, 촘촘한 추천 카드, 간 곳 줄 종류 아이콘. 연결 배지는 조각 오른쪽 아래 모서리 — 열린 New 문서와 이어지면 아이콘만(보임·↑·↓), 다른 문서면 옅은 문서 번호. New 미리보기는 Old와 같은 종이 조각(왼쪽 탭, 출처 칩은 본문 위 줄, 넷 이상이면 둘 + `+N`). 연결선은 배지에서 칩 왼쪽까지 본문을 가리지 않는 길로, 옅은 청록 회색, New 머리에서 켜고 끈다.
  - **글꼴·자동 짝**: 강조 글꼴 Paperlogy(OFL). 영어가 먼저인 번갈아 문서도 한/영 짝이 밀리지 않는다.
  - 사용 설명서 글·그림을 새 화면에 맞췄다.
- **검증**: backend pytest 전체·ruff, frontend tsc·lint·vitest 572·프로덕션 빌드 경고 0, 브라우저 스모크 SOP·글자 대비 감사·겹침 감사(1280·1920, KO/EN, 라이트·다크, 긴 글) 통과. 합성 SOP·가짜 AI·dev 로그인이고 실제 모델·운영 서버는 미검증.
- **배포 메모**: 스키마 변경·새 env·새 의존성 없음. 배포 파이프라인(`.gitlab-ci.yml`·`ci/deploy.sh`)에 개발 스택 Job이 더해졌다 — 운영 `main` 흐름(test → deploy-production ▶)은 그대로.
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.14.0 — 2026-11-11

- **범위**: v0.13.0 뒤 사용자 요청 — AI 작업 상태를 어느 화면에서나, 섹션 번호 생략·노트, 한/영 New 짝 시드로 Assign 재검증, 펼친 라벨 겹침 정리.
- **주요 변경**:
  - **상단 바 AI 작업 상태**: 어느 화면에서든 상단 바에 AI 작업이 도는지(돌기 표시 + 수), 실패했는지(배지)가 보이고, 누르면 요청별 목록(Bundle·종류·문서·진행 n/N·걸린 시간·상태와 까닭, 3분 넘게 돌면 "오래 걸림", Cancel·Retry)이 열린다. 내가 요청한 것이 끝나거나 실패하면 알림이 뜨고, 탭을 숨긴 동안 끝난 것은 돌아왔을 때 알린다. Documents에 문서 정보 읽는 중 표시. 새 API `GET /api/ai/jobs/recent`(멤버인 Bundle만, 이름 없음), 요청 묶음 `request_id`.
  - **섹션 번호 생략·노트**: 결과물 C에서 줄마다 **Numbered / No number / Note**를 고른다. 생략·노트 줄은 번호를 받지 않고 다음 줄이 번호를 잇는다(5.1, [노트], 5.2). 노트는 기울여 보이고 Excel에서도 기울인다. 번호는 언어판마다 세고 한/영 짝은 하나로 쳐서 같은 번호·같은 표시를 가진다(짝 상대는 서버가 함께 바꾼다).
  - **Assign**: 합성 자료에 한/영 짝으로 된 이미 쓴 New 문서를 더해 추천 → 고른 표시 → 그 자리 메뉴 Confirm → 저장을 브라우저로 확인했고, 한/영 New 짝이 추천 카드 둘로 갈려 자리를 차지하던 것을 하나로 고쳤다.
  - **겹침**: 줄 끝 단추의 펼친 라벨이 옆 글(To-Be N/A·단계 글, 멤버 이름·역할, Documents 상태, 관리 화면 날짜)을 덮던 것을 자리를 미리 잡아 없앴다(일부 라벨을 **Remove**·**Download**처럼 줄임). 겹침을 다시 재는 `pw-overlap-audit.mjs`를 더했다.
- **검증**: backend pytest 전체 2044·ruff, frontend tsc·lint·vitest 514·프로덕션 빌드 경고 0, 브라우저 스모크 SOP·글자 대비 감사·겹침 감사(1280·1920, KO/EN, 라이트·다크, 긴 글) 통과. Alembic 0010→0012를 Postgres 16 컨테이너에서 올리기·내리기·다시 올리기로 확인(행 채움은 sqlite에서만). 합성 SOP·가짜 AI·dev 로그인이고 실제 모델·운영 서버는 미검증 — "오래 걸림" 3분 기준은 추정값이다.
- **배포 메모**: **스키마 변경 있음** — Alembic `0011`(`target_sentences.number_style`)·`0012`(`ai_jobs.request_id` + 인덱스 2개, 기존 행은 `job-<id>`로 채움), 기동 때 자동 적용. 새 env·새 의존성 없음.
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.13.0 — 2026-11-10

- **범위**: Assign 3차 피드백(9항목) + Split에서 들인 부품을 다른 화면에 + Documents 표 좁은 폭 배치.
- **주요 변경**:
  - **Assign — 배치**: 인스펙터 380 → 320, 종이 폭은 Split과 같은 860 기준(확대 곱함), 인스펙터 넘침 고침(긴 ID·제목), 가운데 선 기준 양쪽 여백 대칭(Old 쪽 스크롤 막대를 바깥으로). 필터는 상태 아이콘 + 색 필 + 수 배지. 긴 Bundle 제목에 상단 바 버전 표시가 눌리던 것도 고쳤다.
  - **Assign — 연결 보기**: Old 조각·New 줄에 올리면 이어진 쪽이 강조되고, `← 1-012` 칩·줄 메모를 누르면 반대쪽으로 건너가 번쩍인다. 양 끝이 다 보이면 가운데에 옅은 연결선. 건너간 뒤·추천을 누른 뒤·New 줄을 누른 뒤 그 자리에 작은 메뉴(Confirm·Link·Unlink·취소)가 조금 늦게 뜬다.
  - **Assign — 추천**: 한/영 짝 줄에서 추천을 골라도 고른 표시가 안 켜지던 버그를 고쳤다. 고르면 "아직 저장 안 됨"이 보이고 저장되면 알린다.
  - **배정 초기화**: 지금 연 Old 문서, 또는 Bundle 전체(메뉴 안쪽, 위험 색)의 배정을 되돌린다. 확인 창이 먼저 미배정·보류·삭제될 건수를 보인다. AI 작업이 대기·실행 중이면 거절한다(`ai_job_active`). 새 API `POST /bundles/{id}/decisions/reset`(`dry_run`), 기록 `decision.reset`.
  - **섹션 번호**: 결과물 C에서 문장을 들여/내어쓰기(단추·Tab/Shift+Tab)하면 칸 자리 번호 + 깊이로 `6.1.2`처럼 번호가 붙고, 결과물 A와 Excel(A "새 문서 안 번호"·C "번호")에 나온다. 칸 번호는 도메인 문서의 S1–S7 계층 고정 자리(N/A 칸도 자기 번호 유지), WI는 `{단계}.{n}`, 이미 쓴 문서(입구 2)는 새로 매기지 않는다. 번역 줄은 출처 깊이를 따르고 번호는 판(KO/EN)마다 센다.
  - **다른 화면**: 아이콘만 있는 표시·단추에 툴팁, 공통 도움말 패널(Split과 같은 부품)을 Assign 인스펙터 아래에 — 단축키·표시 탭, 줄 단추를 호버 라벨 묶음으로(관리 Bundle·지침·권한, To-Be, 멤버), Assign 입력 줄 자리 미리 잡기.
  - **Documents**: 표가 본문 폭에 다 안 들어가면 뒤쪽을 두 줄로 — 위에 추출·보조 대조 알약과 줄 단추, 아래에 경고 한 줄(넘치면 `+N`, 툴팁에 전부). 줄 높이는 그대로.
- **검증**: backend pytest 전체·ruff, frontend tsc·lint·vitest·프로덕션 빌드 경고 0, 브라우저 스모크 SOP(초기화·들여쓰기·그 자리 메뉴 단계 추가)·글자 대비 감사, 극단 자료(긴 ID·제목, Old 조각 1500개)로 1280·1440·1920 라이트·다크 KO/EN 가로 넘침 없음. 합성 SOP·가짜 AI·dev 로그인만이고 실제 SOP·실제 모델·운영 서버는 미검증. 한/영 New 짝 문장의 추천 고른 표시는 시드에 그런 자료가 없어 단위 시험으로만 확인했다.
- **배포 메모**: **스키마 변경 있음** — Alembic `0010`(`target_sentences.indent_level`, 기본 0), backend 기동 때 자동 적용. 새 env·새 의존성 없음.
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.12.1 — 2026-11-10

- **범위**: v0.12.0에서 더한 DOCX 자동 번호·머리말 구역 표시의 자원 상한 보강(푸시 뒤 자동 보안 검토 지적).
- **주요 변경**: 조작한 DOCX가 추출 자식 프로세스의 메모리·시간을 다 쓰게 하던 길을 막았다 — 번호 시작 값 상한 32767(아주 긴 숫자 글자는 기본값), 글자 번호("aa…") 되풀이 8회까지(넘으면 숫자), `lvlText` 255자, 부분 하나의 구역 표시 24개, 목록 스타일 연결 조회를 한 번 만든 표로(제곱 시간 제거). 정상 문서의 결과는 같다(글자 번호 208번째 뒤만 숫자로 바뀐다).
- **검증**: backend pytest 전체·ruff 통과(시작 값 조작·구역 100개 회귀 시험 추가). 합성 DOCX로만 확인.
- **배포 메모**: 스키마·env·의존성 변경 없음. 글자 수 상한을 블록을 다 만든 뒤에 재는 것은 그대로다(문단당 번호 글 길이가 이제 묶여 있어 남겼다).
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.12.0 — 2026-11-10

- **범위**: 두 번째 실사용 피드백(18항목 + 추가 3) 반영 — Split 화면 개편, DOCX 추출·쪼개기 규칙, 한/영 자동 짝, AI 나누기 제안, Documents·To-Be 화면 다듬기.
- **주요 변경**:
  - **Split — 조각마다 종이 한 장**: Unit이 처음부터 따로 잘려 보이고, 경계 확인은 조각 오른쪽 위 확인 표시만 붙인다. 손으로 나누면 바로 두 조각이 된다.
  - **Split — 합치기 한 길**: 이웃한 글 조각 사이에 **Merge up and down**이 늘 있다(경계 확인 여부·연속 횟수와 무관). 합칠 수 없는 자리는 비활성으로 두고 까닭을 툴팁으로 보인다. 인스펙터의 Ctrl 클릭 합치기는 없앴다.
  - **Split — 나눌 선**: 두 번 눌러 놓은 선을 끌어 옮긴다(Unit 끝을 넘기면 나눌 수 있는 마지막 자리에 붙는다). **Split here** 상자는 조금 늦게 나타나고 끄는 동안 숨는다.
  - **Split — Body / Header / Footer 탭**: 머리말·꼬리말은 탭으로 나누고, 서로 다른 머리말·꼬리말은 장으로 나눈다(내용이 같은 것은 한 번만, 어느 구역의 기본·첫 쪽·짝수 쪽인지 표시).
  - **Split — 그 밖**: KO/EN을 바꿔도 선택이 남는다, 고른 문장의 짝 조각 강조, 인스펙터 머리 한 줄(폭 392 → 320, 종이는 넓은 창에서 더 넓게), 단축키·표시 설명을 왼쪽 아래 탭 패널로 합치고 접기, 종이 위 아이콘 표시에 툴팁.
  - **AI 나누기 제안**: 단추를 문서 머리 막대로 옮기고, 보낸 수와 건너뛴 까닭별 수를 알린다. 제안이 걸린 조각을 종이에 표시하고 다음 제안으로 건너간다. 문서 범위 최소 길이 60 → 30자.
  - **DOCX 추출·쪼개기**: Word 자동 번호(다단계·스타일 번호·표 칸)를 문장 글 앞에 넣는다. Shift+Enter 줄은 줄마다 Unit이 된다(합치면 줄 바꿈을 품은 한 Unit). 언어는 한글이 한 글자라도 있으면 KO, 없고 영문자가 있으면 EN.
  - **한/영 자동 짝**: 자리만 보고 맺던 짝에 번호 일치·숫자 겹침·길이 비 조건을 더해, 애매하면 맺지 않는다.
  - **Documents**: 언어 배치 칸 세로 가운데, 줄 단추는 올린 것만 남고 천천히 펼쳐지며 다른 열을 밀지 않는다, 카드는 단추를 맨 아래 줄에 두고 폭을 넓혔다, Old / New 구역 머리.
  - **To-Be**: N/A 사유 칸이 나타나도 줄 높이와 열 폭이 그대로다.
- **검증**: backend pytest 1980 통과·ruff 통과. frontend tsc·lint·vitest 442·프로덕션 빌드 경고 0. 브라우저 스모크 SOP·글자 대비 감사 통과(가짜 AI 나눔 모드), Split 조작은 일회용 스크립트로 확인(나누기→합치기 원문 복원, 세 번 잇달아 합치기, 선 끌기, 탭, 짝 강조, AI 건너뜀 까닭). 모두 합성 SOP·가짜 AI·dev 로그인이고 실제 SOP·실제 모델·운영 서버는 미검증. 다른 탭에 있는 짝으로 건너가기, Unit 수천 개 문서의 성능, 1000px 창(Split이 가로로 넘친다)은 확인하지 못했다.
- **배포 메모**: 스키마 변경·새 env·새 의존성 없음(Alembic 리비전 없음). **이미 올린 문서는 그대로다** — 자동 번호·줄 단위 Unit·머리말 구역 정보는 다시 올린 문서부터 생긴다(추출 버전 1 → 2, 다시 추출하는 길은 없다). 자동 짝 기준값과 번호 해석은 합성 자료로만 잡았다.
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.11.1 — 2026-11-10

- **범위**: Assign에서 한/영 짝 줄을 한 언어만 New 문장에 이을 때의 저장 거절 고침, 느린 CI 러너에서 떨어지던 시간 시험 기준 완화.
- **주요 변경**:
  - **Assign — 한 언어만 잇는 짝 줄**: 앞에는 저장이 거절됐다(422 `hold_required`, 사유 문구 없이 "저장하지 못했습니다"만 보임). 이제 있는 언어만 이어 확정하고 그 줄의 짝을 풀어, 판단이 없던 다른 언어 문장이 따로 줄로 남는다(확정 전에 고른 곳 아래 알림, 확정 뒤 그 줄로 이동, History에 `pair.delete`). 남은 줄은 사람이 **Deleted**(사유)나 **Hold**로 끝낸다. 두 언어가 함께 이어지는 정상 흐름은 그대로이고, 다른 언어 문장에 이미 판단이 있으면 짝을 풀지 않는다(사용자 결정, 명세 §6.5).
  - **시간 시험 기준**: `people-order.test.ts`의 5000명 정렬 시험이 GitLab 러너에서 300~460ms로 250ms 기준을 넘어 파이프라인이 떨어졌다. 제곱으로 무너지는 것만 잡게 2000ms로 넓혔다(로컬 약 50ms). 제품 코드는 그대로다.
- **검증**: frontend tsc·lint·vitest 428·프로덕션 빌드 경고 0. backend pytest 1936 통과·ruff 통과. 브라우저 스모크 SOP 157 통과(이번 길 포함, 가짜 AI 나눔 모드). 짝 풀기 실패 길은 409를 끼워 넣은 임시 탐침으로 확인. 글자 대비 감사는 다시 돌리지 않았다. 모두 합성 SOP·가짜 AI·dev 로그인이고 실제 SOP·실제 모델·운영 서버는 미검증.
- **배포 메모**: 서버·스키마·env·의존성 변경 없음(프런트와 시험만).
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.11.0 — 2026-11-10

- **범위**: 디자인·워크플로우·편의성 전체 검토(보고서 `docs/qa/2026-11-10-design-workflow-convenience-review.md`)와 그 반영, 앱 안 사용 설명서(`/manual`), 검토 요청 거두기, 경계 확인을 검토 요청 조건으로, 창 폭 줄이기.
- **주요 변경**:
  - **사용 설명서 `/manual`**: Markdown 한 벌(`frontend/public/manual/user-manual.md`, 한국어 14조각·그림 17장)을 조각마다 종이 한 장으로 보인다. 목차·찾기·읽음 표시(이 브라우저에 기억, 글이 바뀌면 `Updated`). 상단 바와 사용자 메뉴의 도움말이 지금 화면을 설명하는 조각을 새 탭으로 연다. 화면 라벨·권한 키·그림·버전이 어긋나면 테스트가 잡는다.
  - **검토 요청 거두기**: 작성자가 검토 대기 중인 Bundle을 사유 없이 작업 중으로 되돌린다(Overview 요청 칸·Review 머리의 **Withdraw request**, 확인 창). 의미 검토 4항목은 지워지고, 요청 때 취소된 AI 작업은 되살리지 않는다. History에 `review.withdraw`.
  - **경계 확인이 검토 요청 조건**: 결과물과 Excel이 Unit을 자른 자리를 따르므로, 글자를 가진 Unit(문장·제목·그림·칸 문장)의 경계가 모두 확인돼야 검토를 요청할 수 있다(조건 일곱 → 여덟, **All boundaries checked**). Split에 남은 수와 문서별 남은 수, 열린 문서의 남은 경계를 한 번에 확인하는 **Check the rest**(확인 창, History에 `unit.check_all`). 쪼개기·합치기·AI 나눔 확정으로 생긴 Unit은 미확인으로 시작한다.
  - **전체 검토 반영**: 문구가 없던 거절 27종에 사유 문구, 오류 화면의 다시 시도, To-Be 저장 충돌(409) 뒤 최신 불러오기와 안내, 되돌린 사유를 Overview에, 검토 요청 조건을 누르면 해당 화면으로, AI 작업 폴링 간격 늘리기와 낡음 표시, 목록 줄 글쇠 열기, 좁은 창의 Split 배치 등(보고서 6절).
  - **창 폭**: 확인 창은 384, 양식은 448, 미리 보기 512, 업로드만 768로 줄였다(앞에는 대부분 512~672). 역할 양식의 권한 체크박스는 두 열.
  - **포커스 테두리**: 전역 테두리 규칙을 CSS 레이어 안으로 옮겨, 자기 포커스 표시를 그리는 곳에 테두리가 겹쳐 보이던 것을 없앴다.
- **검증**: backend pytest 1935 통과·ruff 통과. frontend tsc·lint·vitest 420·프로덕션 빌드 경고 0. 브라우저 스모크 baseline 136·SOP 146(가짜 AI 나눔 모드 포함)·글자 대비 감사 28 모두 통과. 창 11개를 넓은 라이트·영어와 좁은 다크·한국어에서, 포커스 테두리를 12개 화면에서 Tab으로 돌며 확인. 모두 합성 SOP·가짜 AI·dev 로그인이고 실제 SOP·실제 모델·운영 서버(Keycloak·평문 HTTP)는 미검증.
- **배포 메모**: 스키마 변경·새 env·새 의존성 없음(Alembic 리비전 없음). **배포 뒤 작업 중인 Bundle은 경계 확인이 남아 있으면 검토 요청이 막힌다** — Split에서 문서마다 **Check the rest**로 한 번에 확인할 수 있다. 이미 검토 대기·완료인 Bundle은 그대로다(조건은 요청할 때만 본다).
  - 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.

## v0.10.1 — 2026-11-10

- **범위**: 서비스 마크. 사용자가 시안 비교 끝에 직접 가져온 참고 이미지의 마크로 정했다.
- **주요 변경**:
  - 마크: 벽돌처럼 쌓은 문장 조각과 오른쪽 종이 테두리, 가운데 줄 끝이 테두리를 뚫는 화살(`components/brand-mark.tsx`, 색은 놓이는 바탕이 정한다).
  - 상단 바 서비스 이름 앞(조각 흰색·옮긴 조각 하이라이트)과 로그인 카드 제목(그래파이트·액센트)에 둔다.
  - 파비콘(`app/icon.svg`): 임시 파란 문서 아이콘 대신 그래파이트 타일 위 같은 마크.
- **검증**: frontend tsc·lint·vitest 345, 프로덕션 빌드 경고 0. 개발 서버에서 상단 바·로그인 카드(라이트)·파비콘 64/32/16px 캡처로 확인.
- **배포 메모**: 스키마 변경·새 env·새 의존성 없음. v0.9.0·v0.10.0과 함께 한 번에 배포했다(두 버전의 배포 메모가 함께 적용됐다).
  - **운영 배포 2026-11-10.** 사내 GitLab 파이프라인(`deploy-production` ▶)으로 올렸다.

## v0.10.0 — 2026-11-10

- **범위**: 3단계 배정의 두 화면(분류·짝 맞추기)을 Old 조각 한 줄씩 처리하는 Assign 한 화면으로 합쳤다(설계 `docs/superpowers/specs/2026-11-09-assign-unified-design.md`). v0.9.0에 있던 짝 맞추기 나눔 저장 거절 버그도 이 화면이 대신하며 없어진다.
- **주요 변경**:
  - 레일의 3단계는 Assign 하나(`/bundles/[id]/assign`, 옛 `/classify`·`/match`는 넘긴다). 분류의 "목록 + 상세" 레이아웃 설정은 없앴다.
  - Old 원문(Split 조각)이 곧 목록이다. 조각마다 상태와 간 곳이 보이고, ↑↓·J/K로 옮기며 Shift+클릭으로 여럿 골라 일괄 삭제·이동한다.
  - 옆에 이미 쓴 New 원문을 연다(고른 곳·추천이 쓴 문서일 때 자동). 문장을 누르면 출처로 잇고, Ctrl(⌘)+클릭은 나눔, 이미 출처가 있는 문장은 합침. 같은 언어끼리만 잇고, 한/영 짝은 New 짝 문장에 함께 잇는다. 출처 없는 New 문장은 따로 거르고 "신규로 표시".
  - 두 문서 사이 세로선으로 폭(30~70%), 문서마다 따로 확대(마우스를 올리고 Ctrl+휠·Ctrl ±). 둘 다 사람마다 기억.
  - 오른쪽 칸: 고른 곳 상자(문장마다 변경 종류, 함께 확정되는 것), 확정·보류·비우기, 우선순위 아코디언(① 추천 ② 가까운 곳 ③ 전체 ④ 삭제·외부 이동). 범례는 아무것도 안 골랐을 때 칸 전체, 고른 뒤에는 (i) 호버.
  - 칸에 확정한 한 언어 조각에 "영어 만들기/한국어 만들기"(AI 번역 요청).
  - 서버: 이미 쓴 문서 문장 목록 `GET …/written-sentences`(출처·한/영 짝 상대), Old 단위 하나의 New 후보 `GET …/units/{id}/new-candidates`(임베딩 캐시만 읽고 없으면 글자 유사도, 합성 자료로 잡은 기준).
  - 버그: 짝 맞추기에서 Old 하나를 New 둘에 잇는(나눔) 저장, 합쳐진 문장에 출처를 더하는 저장이 `not_closed`로 거절되던 문제 — Assign은 닫힌 관계 묶음 전체를 보낸다.
- **검증**: backend pytest 1924 전부 통과, ruff. frontend tsc·lint·vitest 345, 프로덕션 빌드 경고 0. 브라우저 스모크 기반·SOP(Assign 흐름으로 다시 씀) 전부 통과, 최종 리뷰 지적(연결을 칸·삭제로 바꿀 때 연결이 남던 문제 등) 반영, 대비 감사 전부 통과. 설명서 8·9장과 그림을 Assign으로 다시 썼다.
- **배포 메모**: 스키마 변경·새 env·새 의존성 없음. v0.9.0 배포 메모(Alembic `0008`·`0009`, AI 지침 키 `prompt.doc_meta`)도 함께 적용됐다. 운영 배포 2026-11-10 — 따로 올리지 않고 v0.10.1 배포에 함께 들어갔다.

## v0.9.0 — 2026-11-09

- **범위**: T/F 첫 실사용 직전, 사용자가 단계별로 써 보며 낸 피드백 31개와 추가 지시(설계 `docs/superpowers/specs/2026-11-09-ui-feedback-revamp-design.md`). 운영(v0.8.0)에서 검토자를 넣지 못하던 버그 수정을 포함한다.
- **주요 변경**:
  - 버그: 멤버 관리 피커에서 이름을 골라도 목록에 들어가지 않던 문제 — 실제 HR의 긴 부서 경로가 피커 칸을 넓혀 "추가" 단추가 잘렸다.
  - 상단 바: 이름 단추 하나의 메뉴(내 계정·관리·레이아웃 하위 메뉴·로그아웃·마지막 로그인), 네모 두 칸 `EN | KO`. 좁은 창에서도 본문 양옆 최소 여백.
  - 공통 부품: 토큰으로 그린 체크박스·정보 툴팁(브라우저 기본 모양 제거), 삭제류 모핑 단추(아이콘 → 호버 때 라벨), 가운데 빈 화면 박스, 드롭다운 라벨 가운데 + 호버 쉐브론, 목록 호버 행의 곧은 막대(다크에서도 보임), 토스트는 오른쪽 위에서 내려와 오른쪽으로 빠짐.
  - Bundle: New bundle 한 번에 이름 없이 `BND-0005` 같은 순차 코드로 생성(이름은 나중에). 개요는 섹션별 상자, 검토 조건을 Fail/Pass 카드로, 다음 할 일 아이콘(한 번 움직임)·검토자 추가 단추, Activity 최근 10개 + 아이콘 + 설명 모달(바뀐 값 전/후), 레일 맨 아래 History 화면, 문서가 없으면 Split~Review 잠금(To-Be는 열림).
  - 문서: 업로드는 Old/New 카드와 파일별 결과 행. 파일 이름·첫 장 머리글에서 문서 번호·버전, 본문에서 언어 배치를 미리 채우고 출처를 표시. AI가 켜져 있으면 비운 번호·버전을 제안만 한다(눌러야 저장). 목록은 넓은 번호 칸, 버전 단추, 제목 클릭 = 그 문서 Split, 미리보기.
  - Split: 확인한 문단은 잘린 종이 조각(틈에서 위아래 합치기), 문단 앞 글자 태그·끝 아이콘·범례, 고른 문장은 바깥 윤곽 하나, 문장 끝 확인 단추, 더블클릭으로 나눌 선과 나누기 팝업, ↑↓ 이동, 가운데로 스크롤, 오른쪽 칸 줄바꿈·상태 칩·(i) 툴팁.
  - 피커: 직원 전체를 받아 이름 > 한글 이름 > 아이디 순위(초성·로마자), 빈 검색은 내 부서 먼저, 25명씩 이어 그림.
  - 라벨: 짧은 명사형, Bundle·Old·New·Unit은 화면 언어와 상관없이 영어, "올리기"→"업로드", "판"→"버전".
  - 나머지 화면에도 같은 규칙: 취소 단추 X 아이콘, 지우기·회수 확인은 아이콘 + 위험색, To-Be·멤버 행 삭제 모핑, 빈 화면 "제목 + 한 줄"(결과물 A·B·C 포함, Split은 업로드 단추), 결과물·검토의 KO|EN 토글과 결과물 옆 칸 상자, 검토 단추 아이콘, 분류 ↑↓, 관리 패널 설명을 (i)로, 누를 수 있는 단추 손가락 커서. 레일의 분류·짝 맞추기는 번호 3 아래 한 칸.
- **검증**: backend pytest 1916 전부 통과, ruff. frontend tsc·lint·vitest 312, 프로덕션 빌드 경고 0. 브라우저 스모크 기반 122/122·SOP 121/121, 대비 감사 11화면×2테마 전부 통과(v0.8.0의 "Add a description" 4.20도 고침). 설명서 그림을 다시 뽑았다.
- **배포 메모**: Alembic `0008`(사건 전/후 `detail`)·`0009`(AI 작업 종류 `doc_meta`) — 기동 때 자동 적용. 새 AI 지침 키 `prompt.doc_meta`는 기동 때 시드된다. 새 env·의존성 없음. 운영 배포 2026-11-10 — 따로 올리지 않고 v0.10.1 배포에 함께 들어갔다. 태그 `v0.9.0`은 배포 전에 나머지 화면 정리를 합치며 한 번 다시 달았다(처음 단 커밋 `06b6bcb`).

## v0.8.0 — 2026-11-09

- **범위**: 화면 시인성과 통일성. 백엔드는 바뀌지 않았다.
- **주요 변경**:
  - 넓은 화면: 본문 폭 상한(목록·읽기 1280px, 쪼개기·분류·짝 맞추기 1600px). 양옆은 바탕색으로 비운다.
  - 드롭다운: 기본 선택 상자 11곳을 공통 `Select`로 바꿨다. 키보드(↑↓·Home/End·첫 글자·Enter·Esc), 화면 아래쪽에서는 위로 열림, 긴 선택지 줄바꿈, 모달 위에 뜸. 화살표는 호버·포커스·열림 때만 보이고 단추 폭은 변하지 않는다.
  - 목록: 묶음 목록·문서·관리 목록 7개를 표·밀도 높은 카드 겸용 `DataList`로 바꿨다. 목록 머리의 전환 단추, 고른 보기는 목록마다 브라우저에 기억. 공백 없는 긴 제목·파일 이름이 표를 옆으로 밀지 않는다(1120px에서 문서 표 오른쪽 열이 화면 밖으로 나가던 문제).
  - 문서 화면 인라인 편집: 보기와 입력이 같은 상자라 편집 모드에 들어가도 폭·높이가 변하지 않는다.
  - 상태 칩: 색 가짓수 대신 진하기 3단(테두리·연한 바탕·꽉 참). 진행 중은 연한 파랑, 완료는 꽉 찬 회색, 문서 Ready는 연한 회색, Rejected·Failed와 실패한 실행 결과는 꽉 찬 빨강.
  - 관리 화면: 다른 화면과 같은 머리 줄과 왼쪽 세로 메뉴(권한 아래 역할·부여·기록·조회를 펼쳐 둠), 본문 1280px. 버튼·칩을 앱 공통 모양으로 맞췄다. `?tab=` 주소는 그대로다.
- **검증**: tsc·lint·vitest 238(Select 5건 추가), 프로덕션 빌드 경고 0, 브라우저 스모크 기반 122/122·SOP 107/107, 대비 감사 11화면×2테마(실패 1건 — 개요 "Add a description" 4.20:1, 이 버전 전부터), 칩 12종 라이트·다크 대비 5.67:1 이상. 극단 데이터(긴 무공백 제목, 행 65개, 문서 26개, 실패 문서, 모르는 실행 결과)와 1120·1920·2560px·다크로 화면을 확인했고 편집 모드 폭 변화 0px를 쟀다.
- **배포 메모**: 새 env·DB 리비전·새 의존성 없음.
  - **운영 배포 2026-11-09 — 첫 운영 배포.** 사내 GitLab 파이프라인(`deploy-production` ▶)으로 올렸고 상단 바 `v0.8.0`을 확인했다. 첫 배포라 v0.1.0–v0.7.1의 배포 메모(env·Alembic 리비전·의존성·backend 메모리 2G 등)가 이 배포에 함께 적용됐다. Keycloak 클라이언트 연결, HR 첫 동기화 완료 뒤 `HR_SYNC_INTERVAL_HOURS=24`로 주기 동기화를 켰다. 앞 버전 항목의 "서버 미배포"는 그 시점 기록으로 둔다.

## v0.7.1 — 2026-11-09

- **범위**: 배포 방식. 사내 정책에 따라 서버에서 손으로 compose 하지 않고 사내 GitLab 파이프라인으로 배포한다. 앱 코드는 바뀌지 않았다.
- **주요 변경**:
  - `.gitlab-ci.yml`: MR·`main` push·웹 실행에만 파이프라인. test 3개(backend ruff·pytest, frontend lint·tsc·vitest, 배포 스크립트 시험)는 자동, `deploy-production`은 `main`에서만 수동 ▶이고 테스트 통과가 전제다. 태그 파이프라인은 없다.
  - `ci/deploy.sh`: 서버 Docker 소켓으로 `docker compose up -d --build`를 서버 데몬에서 돈다(레지스트리·DinD 없음). 가드(배포 폴더 경로, `.env`의 `AUTH_MODE=keycloak`·`BACKUP_DIR`, 호스트가 같은 경로로 보는지) → 공유 네트워크·베이스 이미지 점검 → `.env`·`backups/`를 남긴 동기화 → 빌드·기동 → proxy 재시작·db-backup 재생성 → proxy 안 헬스체크. docker 호출은 빈 환경이라 CI 변수가 `.env`를 덮지 못하고, `.env` 값과 인증 모드 응답 본문은 출력하지 않는다.
  - `ci/test-deploy.sh`: 가짜 docker로 동기화 보존·가드·환경 격리·이미지·네트워크·db-backup 재생성·헬스체크 재시도·비밀값 비노출을 시험한다(51건).
  - 문서: 새 `docs/deploy/gitlab-runner.md`(GitLab 설정, 러너 두 개 등록, 배포 폴더, 평소 흐름, `.env`만 바꿀 때, 트러블슈팅, 되돌리기, 비상 수동 경로). `deploy.md`·`setup-once.md`·`backup.md`·`db-viewer-readonly.md`는 서버 clone 대신 배포 폴더와 파이프라인 ▶로 맞췄다. 운영·진단·복구 명령은 배포 폴더에서 손으로 하는 절차로 남겼다.
- **검증**: `ci/test-deploy.sh` 51/51(macOS sh·dash), shellcheck 통과, `.gitlab-ci.yml` YAML 파싱(job·태그·rules 확인), CI가 돌릴 명령을 로컬에서 실행(ruff·pytest 1879, lint·tsc·vitest 233). busybox(`docker:27-cli`)·GNU 컨테이너 실행은 로컬 Docker가 컨테이너를 시작하지 못해 못 했다 — GitLab의 `deploy-script-test`가 첫 확인이다. 러너 등록·실제 파이프라인·helper 이미지의 `pull_policy = never` 동작·서버에서의 배포는 미검증.
- **배포 메모**: **서버 미배포**. 첫 배포는 GitLab Runner로 한다(`docs/deploy/setup-once.md` A3·A6, `docs/deploy/gitlab-runner.md`). 새 env·DB 리비전·새 의존성 없음. 파이프라인으로 되돌릴 수 있는 가장 옛 버전은 이 v0.7.1이다.
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.7.0 — 2026-11-09

- **범위**: 화면 안 마크다운 뷰어. 백엔드는 바뀌지 않았다.
- **주요 변경**:
  - 관리 > AI 지침: 지침·프롬프트 내용을 제목·목록·표·코드 블록이 갖춰진 읽기 보기로 보인다. 새 버전으로 고칠 때는 원문을 쓰고 "미리 보기"로 그려진 모양을 확인한다.
  - 원문의 HTML은 실행되지 않고 글자로 보이며, `javascript:` 같은 링크는 막는다.
- **검증**: vitest 233(뷰어 변환 5건 추가), 프로덕션 빌드 경고 0, 브라우저에서 지침 보기·미리 보기를 라이트·다크로 확인했다. v0.6.0 스모크(기반 122/122·SOP 110/110) 뒤 바뀐 곳은 지침 패널뿐이라 스모크는 다시 돌리지 않았다.
- **배포 메모**: **서버 미배포**. 새 env·DB 리비전·새 의존성 없음.
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.6.0 — 2026-11-09

- **범위**: 프런트 완성 1차. 백엔드에만 있던 기능의 화면과 이동·움직임 공통 층. 백엔드는 바뀌지 않았다.
- **주요 변경**:
  - 개요: 제목·설명을 그 자리에서 고치고, 묶음 삭제, 멤버 관리, 작업 기록, AI 작업 종류별 진행·취소·재시도.
  - AI 요청: 분류의 문서 전체 분류·번역·나누기, 쪼개기의 나누기 제안 적용·거절과 한/영 짝, 짝 맞추기의 짝 제안과 제안대로 확정.
  - 문서 원본 내려받기, 결과물 C 새 문장 순서 바꾸기, 결과물 A 열을 합쳐 가로 스크롤 없앰.
  - 관리: "묶음" 탭(멤버 관리, 작성자 없는 묶음 거르기), "AI 지침" 탭(버전 보기, 새 버전으로 고치기, 활성화).
  - 이동: 앱 안 이동은 0.6초 뒤에 일어나고 같은 링크를 다시 누르거나 Esc로 취소, 상단 진행 막대, 위로 가기 단추.
  - 움직임: 단마다 따로 스크롤, 스크롤바는 움직일 때만 보이고 자리는 잡아 둠, 접기·펼치기·내용 바뀜 쉬머·단추 폭 모핑, 잘린 글 호버 툴팁, 호버로 드러나는 보조 단추, 긴 표 점진 렌더(무한 스크롤).
- **검증**: vitest 228, 브라우저 스모크 기반 122/122(AI 꺼짐)·SOP 110/110(가짜 AI 켬), 새 기능 브라우저 확인 25건. AI 경로는 가짜 AI 합성 응답으로만 확인했다. 대비 감사는 다시 돌리지 않았다.
- **배포 메모**: **서버 미배포**. 새 env·DB 리비전·새 의존성 없음.
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.5.1 — 2026-11-08

- **범위**: v0.4.0 검토의 작은 항목 수정. 백엔드는 바뀌지 않았다.
- **주요 변경**:
  - 분류: 묶음을 불러오는 중에 쓴 글과 다른 줄을 보고 돌아왔을 때의 편집이 남고, 지운 사유가 되살아나지 않는다. 빈 목록으로 열지 않고, AI 경고 종류에 문구가 붙고, 다시 불러오기가 실패해도 화면이 남는다.
  - 합친 출처를 연속으로 지울 때 둘째에서 409가 나지 않는다(분류·짝 맞추기). 요청 중에는 확인 창이 닫히지 않는다. 짝 맞추기·검토 화면이 불러오기 실패를 이유와 다시 시도로 보인다.
  - 결과물 C에서 AI가 제안한 표의 칸 글이 보인다.
  - To-Be의 빈 번호·사유 없는 N/A를 저장 전에 몇 번째 줄인지 알린다. 새 묶음 설명은 2,000자에서 멈춘다.
  - 로그아웃·사용자 전환 때 앞 사용자의 묶음과 화면 데이터를 비운다.
  - 남은 것이 새 문서 문장뿐이면 개요의 "시작"이 짝 맞추기로 간다.
  - 문서: 끝난 구현 계획 정리, 디자인 기초 문서 정정, SOP 스모크·대비 감사 명령 문서화(대비 감사에 AI 제안 화면 추가).
- **검증**: vitest 224, 브라우저 스모크 기반 122/122·SOP 107/107(AI 꺼짐)·110/110(가짜 AI 켬), 대비 감사 11화면×2테마 통과. AI 경로는 가짜 AI 합성 응답으로만 확인했다.
- **배포 메모**: **서버 미배포**. 새 env·DB 리비전·새 의존성 없음.
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.5.0 — 2026-11-08

- **범위**: v0.4.0 전체 검토(API 계약·화면 로직·보안·문서)에서 나온 치명 1건·중요 15건 수정. 화면이 백엔드 규칙과 어긋나 데이터가 조용히 옮겨지거나 지워지던 곳을 고치고, 백엔드가 이미 받던 기능(보낼 곳 없는 보류, 합성 표시)을 화면에 열었다. 짝 맞추기의 입구 2 표·그림 처리(검토 6번)는 설계 뒤 다음 버전에서 한다.
- **주요 변경**:
  - To-Be: WI 단계를 지워도 남은 단계 번호가 바뀌지 않는다(전에는 분류한 문장이 경고 없이 다른 단계 밑으로 옮겨갔다). 문서 코드를 고치는 중에 다른 문서와 같은 코드를 지나도 그 문서의 WI·N/A·단계를 가져오지 않는다. 저장하지 않은 변경이 있으면 다른 화면으로 가거나 새로고침할 때 먼저 묻는다(브라우저 뒤로 가기는 제외).
  - 분류: AI가 나누거나 합친 제안을 확정해도 문장이 지워지거나 거절되지 않고, 그대로 받은 AI 제안의 변경 종류(말투 등)가 유지된다. 시스템 보류 코드가 사람 사유로 저장되지 않고 사람 말로 보인다. "행으로 나누기"한 표 행과 단계가 없는 WI를 보낼 곳으로 고를 수 있다. 준비된 As-Is 문서가 없는 묶음은 빈 상태를 보인다.
  - 보낼 곳을 정하지 못한 문장을 사유와 함께 보류할 수 있다(분류의 보류, 쪼개기의 `H`).
  - 최신 상태: 묶음 상태(돌려보냄 등)가 화면을 옮길 때마다 새로 반영되고, 검토 요청·완료가 409로 거절되면 새 상태를 받아 다시 시도할 수 있다. "AI에 묻기" 뒤 작업이 끝나면 제안이 저절로 나타나고 진행 중인 AI 작업 수가 보인다.
  - 쪼개기의 "누락 글" 경고에 빠진 글이 보인다. 짝 맞추기의 "같은 문장 한 번에 확정"이 1,000개를 넘어도 동작한다. 묶음 목록에서 합성 데이터 묶음에 "Synthetic data" 표시가 붙는다.
  - API(더하기만): `GET /api/bundles/{id}/match/identical-candidates` 항목에 `unit_revision`·`target_revision`.
  - 보안: API 응답이 브라우저 캐시에 남지 않는다(nginx `/api/`에 `Cache-Control: no-store`).
  - 배포 문서: 배포 직후 확인 절차가 `/account`(상단 바 이름 링크)를 본다.
- **검증**: pytest 1,879 passed, vitest 212, 브라우저 스모크 기반 122/122·SOP 104/104(AI 꺼짐)·107/107(가짜 AI 켬), 대비 감사 통과. AI 경로는 가짜 AI의 합성 응답(`FAKE_AI_SPLIT=1` 포함)으로만 확인했고 실제 모델로 시험하지 않았다.
- **배포 메모**: **서버 미배포**. 새 env·DB 리비전·새 의존성 없음. nginx 설정이 바뀌어 배포 때 `proxy`도 다시 띄운다(`docker compose up -d --build`이면 함께 적용).
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.4.0 — 2026-11-08

- **범위**: SOP 재구성 **프런트 1차 화면**(`feat/sop-frontend` 머지). 지금까지 API로만 쓰던 결정적 코어(v0.2.0)와 AI 제안 층(v0.3.0)을 화면에서 쓸 수 있다. 백엔드는 바뀌지 않았다. 설계 기초: `frontend/docs/design/2026-11-07-frontend-design-foundations.md`.
- **주요 변경**:
  - 디자인 기초: G Graphite 토큰(라이트·다크, `src/styles/tokens.css`)과 저장소에 넣은 글꼴(Pretendard·Archivist Accent(Gmarket Sans 이름만 바꿈)·JetBrains Mono, OFL 라이선스 동봉). 화면 설정(배치·테마 등)과 언어는 첫 페인트 전에 붙는다.
  - 앱 틀: 왼쪽 레일 또는 상단 탭 단계 이동, `/`는 묶음 목록, 내 신원·권한은 `/account`로 옮겼다. 묶음 개요(다음 행동·언어별 배정 현황·검토 요청 조건·AI 작업·멤버).
  - 단계 화면: 문서(올리기·바로 고치기·지우기 확인), 원문 대조 쪼개기(나누기·합치기·새 단위·표 행·한/영 짝·되돌리기, 키보드 조작), To-Be 편집(N/A 칸·WI 단계·Excel), 분류(사람 경로와 AI 제안 표시·"AI에 묻기"), 짝 맞추기(입구 2), 결과물 A·B·C(KO/EN판·Excel), 검토.
  - 다크 테마 공개와 실제 글자 대비 감사(`frontend/scripts/pw-contrast-audit.mjs`, 9화면×2테마 4.5:1 통과). SOP 화면 스모크 `frontend/scripts/pw-smoke-sop.mjs`.
  - 1차에서 뺀 것: 경계 손잡이 끌기·줄 더블클릭, 보낼 곳 없는 보류(`H`), 결과물 B·C 최종 시안.
- **배포 메모**: **서버 미배포** — 첫 배포는 `docs/deploy/setup-once.md` 순서대로 하면 이 버전이 올라가고, v0.2.0·v0.3.0 배포 메모도 함께 적용된다. 새 env·DB 리비전·새 의존성 없음(글꼴은 저장소에 들어 있어 빌드 때 외부 다운로드가 없다).
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.3.0 — 2026-11-08

- **범위**: SOP 재구성 **AI 제안 층**(구현 계획 2). 결정적 코어(v0.2.0) 위에서 AI가 분류·고쳐 쓰기·번역·입구 2 짝 맞추기·한/영 따로 짝·복합 문장 나누기를 **제안**하고 사람이 줄마다 확정한다. AI가 꺼지거나 실패해도 사람 경로는 그대로 돈다. **프런트 화면은 아직 없다**(Claude Design 1차 작업이 별도 워크트리에서 병행 중이라, 서버에 올려도 화면에서 달라지는 것은 상단 바 버전뿐이고 AI 기능은 `/api/bundles/{id}/ai/…`로만 쓴다). **검증은 가짜 AI와 합성 SOP(`SYNTHETIC_` 파일)로만 했고 실제 사내 모델·실제 SOP로는 시험하지 않았다. 유사도 임계값은 합성 자료로만 잡은 값**이다. 설계: `docs/superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md`("(계획 2에서 정함)" 항목), 계획: `docs/superpowers/plans/2026-11-06-sop-restructuring-plan2-ai.md`(프런트 병행용 API 계약 포함).
- **주요 변경**:
  - 작업 실행기: 요청은 `ai_jobs` 행을 쌓고 곧바로 응답한다. backend 안의 단일 워커가 `load`(짧은 세션) → `compute`(세션 없이 AI 호출) → `apply`(묶음 잠금·`revision` 재확인) 세 단계로 처리하고, 늦게 온 응답은 적용하지 않아 작업이 `stale`·`cancelled`로 끝난다. 재시작으로 끊긴 작업은 `queued`로 돌아가 3번 시도한 뒤 `failed`다. 관리 화면 AI 연결 테스트도 호출 동안 DB 연결을 잡지 않는다.
  - 임베딩: 사내 OpenAI 호환 `/embeddings` 클라이언트와 (모델, 글자 해시) 캐시. 코사인 유사도는 backend에서 계산한다(`numpy`). 꺼져 있으면 후보는 전체 칸·글자 유사도로 줄고 한/영 따로 짝 제안만 막힌다(409 `embedding_disabled`).
  - 지침·프롬프트 버전: 키 5개(`rules`·`prompt.classify`·`prompt.translate`·`prompt.match`·`prompt.split`)의 첫 버전을 저장소 시드에서 만들고, `guideline.manage`가 `/api/admin/guidelines`로 새 버전을 올리고 활성화한다. 모든 제안이 쓴 버전을 기록한다.
  - AI 작업 6종(종류 `classify`·`translate`·`match_plan`·`match`·`pair`·`split`): 입구 1 분류와 한·영 고쳐 쓰기(임베딩으로 후보 3칸 → LLM 고르기), 번역(한↔영), 입구 2 짝 맞추기(코드가 묶고 LLM은 변경 종류만, 표·그림은 코드), 한/영 따로 짝(임베딩만), 복합 문장 나누기 위치. 요청·진행·취소·다시 시도·제안 목록·채택 기록 API와 한/영 짝 보기의 출처 `ai`.
  - 채택률: 사람이 저장할 때 코드가 그대로(`as_is`)·고쳐서(`edited`)·버림(`rejected`)을 계산해 제안에 남기고, 종류별 집계가 AI 상태 응답에 실린다.
  - 사람 경로 보강: 일괄 삭제·이동은 AI 제안 단위가 섞이면 409 `ai_suggested_units`. 번역 줄은 출처 새 문장을 따르고(출처가 바뀌면 AI 번역은 지우고 확정 번역은 보류, 표의 다른 칸만 바뀌면 자기 출처가 그대로인 AI 번역은 제안으로 남는다), 저장 못 하는 글자(NUL·짝 없는 서로게이트)가 든 입력은 422이고 AI 응답의 그런 글자는 대체 문자로 바꾼다.
  - 기존 API 응답은 필드 추가만: `DecisionOut.suggestion_id`·`GroupTargetOut.suggestion_id`/`translation_source_unit_id`·`BundleOut.ai_jobs`·`ARow.row_kind` 값 `translation`.
  - 개발 도구: 가짜 AI(`backend/tests/fake_ai.py`의 합성 정답, `frontend/scripts/fake-ai-server.mjs`의 분류·번역·짝·임베딩 응답), 두 입구를 가짜 AI로 끝까지 도는 E2E, 데모 시드의 AI 제안 묶음. backend 테스트 1879개(v0.2.0은 1031개).
  - 문서: 설계 문서에 계획 2 결정 반영, `CLAUDE.md`(`app/sop/ai/` 구조·AI 제안 층 불변식), `README.md`·`docs/deploy/setup-once.md`(`EMBED_*`)·`docs/deploy/deploy.md`(AI 작업 실패 트러블슈팅 행).
- **배포 메모**: **서버 미배포** — v0.1.0·v0.2.0도 아직 배포 전이라 첫 배포는 `docs/deploy/setup-once.md` 순서대로 하면 이 버전이 올라가고, v0.2.0 배포 메모(env 6개·backend 메모리 2G·새 PyPI 의존성)도 함께 적용된다. **실제 모델로는 검증하지 못했다**: 임계값(`backend/app/sop/ai/constants.py`)·지침·프롬프트는 실제 SOP를 본 뒤 다시 정하고, 채팅·임베딩 모두 429·408을 다시 시도하지 않는 현재 동작도 그때 다시 본다.
  - 새 env 4개(모두 compose `environment:`에 기본값 폴백이 있어 `.env`에 없어도 기본 꺼짐, 설명은 `.env.example`): `EMBED_ENABLED`(false)·`EMBED_BASE_URL`·`EMBED_API_TOKEN`(시크릿, 커밋 금지)·`EMBED_MODEL`. 채팅 `AI_*`와는 다른 서버·모델이다. `AI_ENABLED`·`EMBED_ENABLED` 중 하나라도 켜면 AI 작업 워커가 뜬다(AI가 꺼져 있으면 큐에 남은 LLM 작업은 임베딩까지 아무것도 보내지 않고 `config`로 실패한다, 한/영 따로 짝은 그대로 돈다). 임베딩을 켜려면 사내 임베딩 서버 주소·모델(한/영 짝에는 다국어 모델)·토큰이 필요하다.
  - DB: Alembic `0007_sop_ai`(표 4개 추가: `ai_jobs`·`ai_suggestions`·`guideline_versions`·`embedding_cache`)가 backend 기동 때 head까지 자동 적용된다(단일 워커). 기존 표는 건드리지 않고, 첫 기동에서 지침 5개의 첫 버전이 시드된다.
  - 새 PyPI 의존성: `numpy==2.4.6` 고정. MarkItDown이 이미 들여오는 `onnxruntime`의 버전이라 새 휠을 더하지 않고, 베이스 이미지는 그대로라 tar 반입은 없다.
  - **db-viewer 점검 필요**: 새 표 중 `ai_suggestions`는 고쳐 쓴 문장·원문 인용이 담기고 `embedding_cache`의 벡터도 원문에서 나온 값이다. `ALTER DEFAULT PRIVILEGES`가 새 표에 SELECT를 자동으로 주므로, 배포 직후 `docs/deploy/db-viewer-readonly.md` 기준으로 REVOKE 여부를 정한다(v0.2.0의 SOP 표도 같은 점검 대상이다).
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.2.1 — 2026-11-06

- **범위**: 검토 규칙 수정.
- **주요 변경**: 검토 대기 중에는 누구도 자기 역할을 바꾸지 못한다(409 `own_role_locked`, `bundle.admin` 경로 포함). 작성자가 자기를 검토자로 바꿔 자기 묶음을 검토 완료하던 길을 막았다. 다른 멤버의 역할 변경과 작업 중 변경은 그대로다.
- **배포 메모**: 서버 미배포. 새 env·마이그레이션·의존성 없음.

## v0.2.0 — 2026-11-06

- **범위**: SOP 재구성 **결정적 코어**(AI 없음, 구현 계획 1). 사람이 API만으로 두 입구(입구 1 배정, 입구 2 새 문서와 짝 맞추기)를 업로드부터 검토 완료까지 끝까지 처리할 수 있다. **프런트 화면은 아직 없다** — Claude Design 단계에서 붙인다(그래서 서버에 올려도 화면에서 달라지는 것은 상단 바 버전과, 홈 "내 권한"·관리 > 권한 관리 화면에 새 권한 3개가 더 보이는 것뿐이고, SOP 기능은 `/api/bundles…`로만 쓴다). AI 분류·번역·짝 제안은 계획 2다. 검증은 합성 SOP(`SYNTHETIC_` 파일)로만 했고 실제 SOP·사내 모델로는 시험하지 않았다. 설계: `docs/superpowers/specs/2026-11-05-sop-restructuring-e2e-design.md`, 계획: `docs/superpowers/plans/2026-11-05-sop-restructuring-plan1-core.md`.
- **주요 변경**:
  - 묶음·권한: 묶음(작업 중·검토 대기·검토 완료)과 멤버(작성자·검토자), 작업 기록, 관리자용 묶음 메타 목록(`/api/admin/bundles`). 권한 키 3개 추가(`bundle.create`·`bundle.admin`·`guideline.manage`, 모두 7개). 묶음 내용은 멤버만 본다(시스템 관리자도 비멤버면 404). 동시 편집은 대상별 `revision`이고 충돌은 409와 `current_revision`을 돌려준다.
  - 업로드·추출: DOCX 메인 추출기(원문 글자·위치 불변 블록, 머리말·각주·텍스트 상자·병합 칸 처리), 텍스트 PDF 보조 추출기, MarkItDown 누락 대조("추출 누락 의심" 경고를 사람이 하나씩 닫는다). 추출은 시간·메모리 한도를 건 별도 프로세스(spawn 자식)에서 돌고, 암호·변경 추적·altChunk·스캔 PDF·상한 초과는 사유와 함께 거절한다.
  - 쪼개기: 규칙 기반 문장 쪼개기·한/영 판정·한/영 연달아 짝 제안, 편집(나누기·합치기·경계 옮기기·골라 만들기·표 행 나누기/합치기·레이아웃 표 바꾸기·언어 바꾸기)과 서버 쪽 되돌리기·다시 하기, 쪽 단위 원문 대조 데이터, 한/영 짝 만들기·확정·풀기.
  - 배정·확정: To-Be 목록(API와 Excel 템플릿·가져오기), 관계 묶음 단위 저장(닫힘 검사·일괄 삭제/이동·배정 지우기·떼어 내기), 입구 2 새 문장·수동 짝 맞추기·같은 글자 한 번에 확정, 숫자·단위·부정 문장 검사. "그대로"인 표는 칸 문장마다 칸 새 문장이 하나씩 있어야 저장된다(아니면 422 `invalid_group` `table_cells_missing`, 칸을 빼려면 표 구성 변경과 사유).
  - 입력 경계: NUL이 든 입력 글자는 422, 파일 이름은 422 `invalid_file_name`이고, PDF 글꼴 맵이 낸 NUL·짝 없는 서로게이트는 같은 길이의 대체 문자(U+FFFD)로 바꾼다. 입구 2 칸 새 문장도 "그대로"인 표의 칸 자리를 지켜야 한다(아니면 422 `cell_position_mismatch`). 스냅숏을 읽기 전에 묶음이 지워지면 404 `bundle_not_found`.
  - 결과물·내보내기: 결과물 A(문장 비교표)·B(맵핑 흐름)·C(새 문서 기준 묶음)와 언어별 요약 숫자를 코드로 계산, 한글판·영어판 Excel(수식 없음, 흐름도 PNG는 저장소에 넣은 NanumGothic OFL 글꼴로 그린다).
  - 검토: 검토 요청 조건과 막는 이유 목록, 지금 할 다음 행동, 의미 검토 4항목, 검토 완료·되돌리기·다시 열기.
  - 개발 도구: 합성 SOP 생성기와 기대 정답(`backend/scripts/synthetic_sop.py`), 처음부터 끝까지 API 테스트, 로컬 데모 시드(`python -m scripts.seed_sop_demo`, 로컬 전용·운영 DB 금지). backend 테스트 1031개.
  - 문서: 제품 설계·도메인 판단 기준(`docs/domain/`)·구현 계획 1·파싱 의존성/메모리 실측(`docs/qa/2026-11-sop-parse-dependencies.md`), 백업 문서에 "덤프에 SOP 원문·원본 파일이 들어 있어 대외비" 명시.
- **배포 메모**: **서버 미배포** — v0.1.0도 아직 배포 전이라 첫 배포는 `docs/deploy/setup-once.md` 순서대로 하면 이 버전이 올라간다.
  - 새 env 6개(모두 compose `environment:`에 기본값 폴백이 있어 `.env`에 없어도 된다, 설명은 `.env.example`): `SOP_MAX_FILE_MB`(25) · `SOP_MAX_DOCX_UNZIPPED_MB`(200) · `SOP_MAX_PDF_PAGES`(500) · `SOP_MAX_DOC_CHARS`(2000000) · `SOP_PARSE_TIMEOUT_SECONDS`(60) · `SOP_PARSE_MEMORY_MB`(2048, 낮추지 말 것).
  - **compose backend 메모리 상한 1G → 2G**(파싱 자식 프로세스 몫, 실측 `docs/qa/2026-11-sop-parse-dependencies.md`). limits 합계가 ~4.0G가 되니 서버 여유를 확인하고, 배포 뒤 `docker stats`로 한 번 본다(amd64·실제 SOP·동시 업로드로는 재지 못했다).
  - DB: Alembic `0005_sop_core`(표 22개 추가)·`0006_warning_kind_length`(경고 종류 컬럼 20→40자)가 backend 기동 때 head까지 자동 적용된다(단일 워커). 기존 표는 건드리지 않는다.
  - 새 PyPI 의존성: `openpyxl`·`python-multipart`·`defusedxml`·`pdfminer.six`·`pillow`·`markitdown[docx,pdf]`. MarkItDown이 새 패키지 18개(`onnxruntime`·`numpy`·`magika` 포함, 이미지 +약 125MB)를 딸고 오므로 **서버 빌드 때 PyPI에 접속**되어야 한다(Docker Hub와 별개 경로, `deploy.md`). 베이스 이미지는 그대로라 tar 반입은 없다. 글꼴은 저장소에 들어 있어 빌드 때 내려받지 않는다.
  - 백업 덤프에 SOP 원문·원본 파일이 들어가므로 기존 `0700`·오프서버 사본 정책이 그대로 대외비 자료에 적용된다.
  - 배포일은 서버 배포 뒤 여기에 적는다.

## v0.1.0 — 2026-11-04

- **범위**: 기반 세팅. 제품 기능(SOP 구조 검토·비교·초안)은 없고, 사내 서버 71번에 바로 올라가 사내 로그인·직원 디렉터리·사내 AI에 붙는 빈 앱이다. 형제 프로젝트 bpm의 사내 인프라를 도메인 결합 없이 이식했다. 설계: `docs/superpowers/specs/2026-11-04-sop-archivist-baseline-design.md`.
- **주요 변경**:
  - 인증: Keycloak OIDC(realm `ai-portal`의 public 클라이언트 `sop-archivist-frontend`, 토큰 `azp` 검사)와 로컬 dev 사용자 전환. 로그인 후 복귀 경로 검증, PKCE는 보안 컨텍스트에서만 켠다.
  - 직원 디렉터리: HR 웹훅(n8n) 동기화(가드 3종·대량 퇴직 기록·회차 이력·내장 스케줄러)와 부서 미러, `/api/me`, 직원·부서 검색 API.
  - 권한: 표 기반 체계(역할=권한 묶음, 개인/부서 부여, 부서 부여는 하위 부서까지 상속, 변경 기록). 권한 4개(`permission.manage`·`directory.sync`·`ai.admin`·`system.view`), `APP_SYSADMINS` 비상 열쇠.
  - 사내 AI: OpenAI 호환 GLM 연결, 호출별 사용량 기록(원문 없음), 관리 화면 연결 테스트.
  - 화면: 로그인 게이트, 상단 바(서비스 이름+버전), 홈(내 신원, 내 권한과 각 권한의 출처 — 역할·부서·직접 부여, `/api/me`의 `sources`), 관리 화면(권한 관리·직원 동기화·배치 작업·AI). UI 영어 기본 + 한국어 전환.
  - 컨테이너: proxy·frontend·backend·db·db-backup 5서비스(포트 7777), Alembic 자동 마이그레이션, 일간 DB 백업 사이드카(04:00 KST·14일 보존·소유자 전용 권한), db-viewer 읽기 전용 합류(`dbv-shared`).
  - 문서: 배포 런북 4종(`docs/deploy/`), `CLAUDE.md`·`README.md`, 시행착오 정리(`docs/lessons/`).
- **배포 메모**: 서버 미배포 — setup-once 대기. 첫 배포는 `docs/deploy/setup-once.md` 순서대로 진행한다(서버 `.env` 작성 `AUTH_MODE=keycloak`·`APP_SYSADMINS` 포함, Keycloak 클라이언트 생성, 첫 기동 뒤 `FORWARDED_ALLOW_IPS`, 첫 HR 동기화 미리보기 → 실행). 서버에 `dbv-shared` 네트워크와 베이스 이미지 4종이 있어야 한다. 배포일은 서버 배포 뒤 여기에 적는다.
