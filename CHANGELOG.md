# Changelog

SOP Archivist 서비스 버전 기록. 단일 소스는 `frontend/package.json` `version`(SemVer)이다. `dev`에 올릴 때마다 번호 하나를 올려(운영에 올린 뒤 첫 푸시는 MINOR, 그다음은 PATCH) 아래 `Unreleased (dev)`에 적고, `dev`→`main` 정식 업데이트 때는 번호를 올리지 않고 그 줄들 위에 `## vX.Y.Z — 날짜` 제목과 배포 메모를 달아 `vX.Y.Z` 태그를 단다 — 개발에서 본 번호가 운영 번호다(`rules/common/git.md` "서비스 버전", v1.5.0까지는 정식 업데이트마다 MINOR를 올리고 줄들을 요약 하나로 모았다). 운영 서버 배포 여부와 날짜도 해당 항목에 적는다.

## Unreleased (dev)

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
