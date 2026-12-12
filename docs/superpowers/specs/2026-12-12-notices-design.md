# 앱 안 공지 설계

2026-12-12 · 상태: 사용자 승인(2026-12-12, 첫 공지 = 서비스 소개로 고침) · 결정 아티팩트 "앱 안 공지 결정"(답 다섯, 2026-12-12 — 모두 추천안)

## 1. 왜

정식 업데이트(dev→main) 때 바뀐 것을 쓰는 사람들에게 앱 안에서 알리는 자리다. 지금은 바뀐 것이 CHANGELOG(개발자 말)와 설명서에만 있어, 사람들은 무엇이 달라졌는지 모른 채 화면을 만난다. 사용 현황 설계(`2026-12-11-usage-log-design.md`) 9절 U8의 뒤 절반이고(앞 절반 백업은 v2.4.5), bpm의 공지(`backend/app/routers/notices.py` · 관리 공지 탭 · `docs/notices` 초안 불러오기)를 본뜬다.

점검 예고처럼 배포와 상관없는 알림도 같은 자리로 낸다.

## 2. 목표 · 하지 않을 것

**목표**
- 상단 바 설명서 단추 왼쪽에 **확성기** 단추. 게시 중이면서 안 읽은 공지가 있으면 빨간 점. 누르면 **공지 창**(왼쪽 목록 · 오른쪽 본문).
- **중요** 공지는 그 사람이 앱에 들어온 뒤 처음 한 번 공지 창이 저절로 열려 그 공지를 보여 준다. 닫으면 다시 열리지 않는다(사용자 2026-12-12, 질문 1 B).
- 읽음은 **서버에 사람마다** 남는다 — 어느 PC · 브라우저든 한 번이면 끝, 관리 목록에 읽은 사람 수(질문 2 B).
- 쓰기 · 고치기 · 지우기는 새 권한 **`notice.manage`**(sysadmin은 늘 가짐), 자리는 관리 › 운영 › **Notices**(질문 3 B).
- 본문은 **하나**(쓴 언어 그대로 모두에게, Markdown)(질문 4 A).
- **초안**: `/release`가 정식 업데이트 준비 커밋에서 CHANGELOG의 사람에게 보이는 변경만 골라 한국어 초안 `docs/notices/<날짜>-v<X.Y.Z>.md`를 함께 쓴다. 배포에 실려 관리자가 새 공지 창의 **파일에서 불러오기**로 채우고, 손본 뒤 게시한다(질문 5 B).

**하지 않을 것**
- 배포 뒤 앱이 초안을 스스로 게시하기(질문 5 C — "정하는 것은 사람").
- 알림 벨 · 전체 알림 보내기(bpm `notify_all`) — 우리 앱에는 알림 벨이 없고, 저절로 열기가 그 몫.
- 공지마다 한국어 · 영어 두 본문(질문 4 B).
- 읽은 사람 명단 화면, 공지를 고쳤을 때 다시 알리기, 첨부 · 그림 올리기, 묶음 · 부서별 대상 고르기.

**실패로 볼 것**
- 같은 사람에게 같은 중요 공지가 두 번 저절로 열리는 것(다른 PC에서도).
- 공지 본문의 링크 · HTML이 스크립트를 돌리는 것.
- 공지 표나 초안 폴더가 없을 때(로컬 · 개발 스택) 화면이 깨지거나 500이 나는 것.
- AI · 임베딩이 꺼져도 도는 것처럼, 공지가 하나도 없을 때 확성기가 다른 일을 막는 것.

## 3. 제약 · 지금 모습

- 상단 바(`components/top-bar.tsx`): 오른쪽에 AI 작업 표시 · 설명서(새 탭) · 피드백(`FEEDBACK_URL`이 있을 때) · 사용자 메뉴 · 언어. 앱 셸(`app-shell.tsx`)이 로그인한 모든 화면에 한 번 둔다.
- Markdown은 `components/ui/markdown-view.tsx` 하나 — 글자를 먼저 escape하고 서식만 태그로 바꾸며, 링크는 `getSafeHref`로 거른다. 설명서가 같은 그리개를 쓴다.
- 관리 화면(`app/admin/page.tsx`)은 세로 탭 세 묶음(사람·권한 / 운영 / 참조 자료), 탭마다 권한(`ADMIN_TAB_PERMISSIONS`).
- 권한 카탈로그는 backend `app/access/catalog.py` ↔ frontend `lib/access.ts` ↔ i18n `permission.<key>` 세 곳(루트 CLAUDE.md 체크리스트).
- backend 이미지는 `./backend`만 담는다. 배포는 저장소 전체를 배포 폴더로 복사하고(`ci/deploy.sh`, `.git` · `.env` · `backups` 빼고) 거기서 compose를 돌리므로, `./docs/notices`를 backend에 읽기 전용으로 붙일 수 있다(bpm과 같은 방식, 개발 스택도 같다).
- `login_records`가 /api/me 호출 때 KST 하루 한 사람 한 줄을 남긴다 — "게시 뒤 들어온 사람 수"를 셀 재료다.
- 리비전은 `0025`까지. 이번 것은 표 더하기만이라 사용자 승인이 필요 없다(루트 CLAUDE.md).

## 4. 고른 길 (Approaches)

| 질문 | 고른 것 | 고르지 않은 것 |
|---|---|---|
| 1. 어떻게 보이나 | **확성기 + 중요 공지는 처음 한 번 저절로 열림** | 확성기 + 점만(bpm — 업데이트 안내를 놓치기 쉬움) · 화면 위 띠(Assign의 세로 자리를 먹음) |
| 2. 읽음 기록 | **서버에 사람마다**(`notice_reads`) | 브라우저에만(bpm — PC를 바꾸면 또 열림, 몇 명 봤는지 모름) |
| 3. 누가 쓰나 | **새 권한 `notice.manage`** | sysadmin만(bpm) |
| 4. 언어 | **본문 하나** | 한국어 · 영어 두 본문 |
| 5. 초안 | **`/release`가 준비 커밋에서 초안도 씀, 게시는 사람** | 필요할 때 사람이 씀(bpm) · 앱이 스스로 게시 |

## 5. 설계

### 5.1 자료 (Alembic `0026`, 표 더하기만)

**`notices`**

| 칸 | 뜻 |
|---|---|
| `id` | PK |
| `title` | String(200) |
| `body_md` | Text, 2만 자까지(API 경계에서 검사) |
| `importance` | String(10) `important` · `normal` |
| `starts_at` | 게시 시작(timezone). 이 시각부터 보인다 |
| `ends_at` | 게시 끝, null이면 끝 없음 |
| `draft_file` | 불러온 초안 파일 이름(String(200), null 가능) — 초안 목록의 "게시됨" 표시 재료. 본문을 고쳐도 남는다 |
| `created_by` · `created_at` · `updated_by` · `updated_at` | login_id · 시각 |

색인: `starts_at`.

**`notice_reads`** — PK `(notice_id, login_id)`, `read_at`. `notice_id`는 FK(`ON DELETE CASCADE` — 공지를 지우면 읽음도 지운다), `login_id`는 FK가 아니다(직원 행이 HR 동기화로 사라져도 남는다 — 활동 기록과 같은 방식).

"게시 중" 판정은 `starts_at <= now`이고 `ends_at`이 null이거나 `ends_at >= now`인 것 하나 — backend `app/notices.py`의 함수 하나에 두고(G15), 화면은 서버가 보낸 `status`(`scheduled` · `live` · `ended`)를 그린다.

날짜: 관리 화면은 날짜만 받는다(KST). 시작 = 그날 00:00 KST, 끝 = 그날 23:59:59 KST. 서버가 바꾼다(화면은 `YYYY-MM-DD`를 보낸다). 끝이 시작보다 앞서면 422.

### 5.2 backend

새 모듈 `app/notices.py`(판정 · 읽기 · 쓰기 · 초안 읽기), 라우터 `app/routers/notices.py`.

| 라우트 | 권한 | 응답 |
|---|---|---|
| `GET /api/notices` | 로그인한 누구나 | 게시 중인 공지, `starts_at` 최신 먼저: `[{id, title, body_md, importance, starts_at, ends_at, is_read}]` 와 `auto_open_id`(안 읽은 게시 중 중요 공지 가운데 가장 최근 것의 id, 없으면 null) — 저절로 열기 판정은 서버 하나 |
| `POST /api/notices/{id}/read` | 로그인한 누구나 | 204. 이미 읽었으면 그대로(같은 키로 두 번 와도 줄 하나). 게시 중이 아닌 공지 · 없는 공지는 404 |
| `GET /api/admin/notices` | `notice.manage` | 모든 공지, `status`, `read_count`, `visitor_count` — 게시 기간 안의 날짜(KST)에 `login_records`가 있는 사람과 읽은 사람의 합집합 수. `login_records`는 하루 한 줄이라 게시 전 아침에 들어온 사람도 들고, 전날부터 열린 탭으로 읽은 사람은 빠질 수 있어 읽은 사람을 더한다 — 늘 `read_count <= visitor_count` |
| `POST /api/admin/notices` | `notice.manage` | 201, 만든 공지. 입력 `{title, body_md, importance, start_date, end_date | null, draft_file | null}` |
| `PATCH /api/admin/notices/{id}` | `notice.manage` | 고친 공지(보낸 칸만). 읽음은 그대로 |
| `DELETE /api/admin/notices/{id}` | `notice.manage` | 204 |
| `GET /api/admin/notices/drafts` | `notice.manage` | 초안 목록, 파일 이름 최신 먼저: `[{file, title, posted}]` — `posted`는 그 파일 이름을 `draft_file`로 가진 공지가 있는지 |
| `GET /api/admin/notices/drafts/{file}` | `notice.manage` | `{file, title, body_md}` — 첫 `# ` 줄이 제목(본문에서 뺀다), `<!-- -->` 주석은 뺀다. 이름이 `^[0-9]{4}-[0-9]{2}-[0-9]{2}-[A-Za-z0-9._-]+\.md$`가 아니거나 파일이 없으면 404 |

- **초안 폴더**: 새 env `APP_NOTICE_DIR`(Settings `app_notice_dir: str = ""` — Settings에 `env_prefix`가 없어 칸 이름이 곧 env 이름이다, `app_backup_dir`과 같은 꼴). compose가 `/notices`를 넣고 `./docs/notices:/notices:ro`를 붙인다. 비어 있으면 backend는 저장소의 `docs/notices`(backend 폴더의 부모 기준)를 찾고, 그것도 없으면 초안 목록이 빈 채(오류 아님). 새 env 세 곳(settings · `.env.example` · compose).
- **권한** `notice.manage`: 카탈로그에서 `backup.manage` 뒤(관리용 여섯째), frontend `PERMISSIONS` 같은 자리, i18n `permission.notice.manage` en · ko, `ADMIN_TAB_PERMISSIONS`에도.
- **사용 현황**: `activity/rules.py` `FEATURES`에 `notice.manage`(관리 POST · PATCH · DELETE, 쓰기)와 `notice.read`(`POST /api/notices/{id}/read`). `GET /api/notices`는 `EXCLUDED_ROUTES`에 넣는다 — 앱을 열 때마다 부르는 라우트라 `/api/me` · `/api/ai/jobs/recent`와 같은 까닭(기록하지 않는다).
- 원문이 아니므로 공지 본문은 로그에 남겨도 되지만, 남기지 않는다(필요 없음).

### 5.3 frontend

**보는 쪽**
- `lib/api-notices.ts`(두 함수 + 관리 여섯), `lib/use-notices.ts`(앱 셸에 한 번: 로그인 뒤 한 번, 탭이 다시 보일 때(`visibilitychange`) 5분이 지났으면 다시 받는다).
- `components/notices/notice-button.tsx` — 상단 바 설명서 왼쪽, 확성기(lucide `Megaphone`) 아이콘 단추 + 툴팁 "Notices"/"공지". 안 읽은 게시 중 공지가 있으면 점. 공지가 하나도 없어도 단추는 보인다(창에 빈 안내).
- `components/notices/notice-window.tsx` — 공용 `Modal`, 왼쪽 목록(제목 · 날짜 · 중요 표시 · 안 읽은 점) · 오른쪽 `MarkdownView` 본문. 공지를 고르면(저절로 열린 공지 포함) 그 자리에서 읽음 POST, 점은 바로 지운다(실패하면 다음 불러오기 때 다시 보인다 — 오류 문구 없음). 좁은 창(1080px 근처)에서도 목록 · 본문이 나란히 — 목록 폭 고정, 본문 `minmax(0,1fr)`.
- **저절로 열기**: 페이지를 불러온(또는 로그인한) 뒤 **첫 불러오기**에서만 본다 — 탭이 다시 보일 때의 다시 불러오기는 점 · 목록만 바꾸고 창을 열지 않는다(일하는 도중 Assign을 덮지 않는다). 첫 불러오기의 `auto_open_id`가 있으면 앱 셸이 그 공지를 고른 채 창을 연다. 안 읽은 중요 공지가 둘 이상이면 가장 최근 것 하나만 열고 나머지는 목록의 점으로 남는다 — 사람이 열어 보지 않으면 다음에 앱을 불러올 때 그다음 것이 한 번 열린다(중요 공지마다 많아야 한 번). 읽음 POST가 실패해도 같은 페이지에서는 다시 열지 않는다. `/login` · `/manual`(새 탭) 화면에서는 열지 않는다.
- 공지 본문의 `/manual…` 링크는 새 탭으로 연다(하던 일을 떠나지 않게, 상단 바 설명서 단추와 같음) — `MarkdownView`에 그 선택을 더한다(설명서 화면의 동작은 그대로).

**관리 쪽**
- 관리 › 운영 › **Notices** 탭(키 `notices`, AI 다음), `components/admin/notices-panel.tsx`: 표(제목 · 상태 알약 · 게시 기간 · 중요 · 읽은 사람 `read_count / visitor_count` · 고치기 · 지우기), 위에 **New notice**. 지우기는 확인 창(공용 `confirm-modal`).
- `components/admin/notice-edit-modal.tsx`: 제목 · 본문(Markdown, 2만 자 세기) · **파일에서 불러오기** 메뉴(초안 목록, 파일 이름 · 제목 · "게시됨" 표시) · 중요 체크(설명 "처음 들어올 때 한 번 열림") · 시작 날짜(기본 오늘) · 끝 날짜(기본 비움 = 끝 없음) · **미리보기**(본문을 `MarkdownView`로) · 게시/저장. 불러오면 제목 · 본문을 채우고 `draft_file`을 기억한다 — 이미 쓴 글이 있으면 덮기 전에 묻는다.
- 시안 그림: 결정 아티팩트의 `window.png` · `admin-notices.png` · `edit.png`.

**i18n**: `notices.*`(보는 쪽) · `admin.notices.*`(관리) en · ko. 권한 라벨 `permission.notice.manage`.

### 5.4 정식 업데이트와 잇기

- **첫 공지는 서비스 소개다**(사용자 2026-12-12 — 지금까지는 베타였다). 이 일에서 초안 `docs/notices/<날짜>-intro.md`를 함께 쓴다: 무엇을 하는 서비스인지 · 누가 쓰는지 · 세 단계(Documents → Assign → Export) · 정하는 것은 사람 · 설명서와 피드백 자리. 설명서 "한눈에 보기"를 바탕으로, 변경 목록은 넣지 않는다. 이 기능이 운영에 올라간 뒤 중요로 게시한다.
- `docs/deploy/release.md` "정식 업데이트" 준비 커밋에 한 단계(둘째 공지부터): **공지 초안** `docs/notices/<오늘>-v<X.Y.Z>.md`를 쓴다. 지난 초안(가장 최근 `docs/notices` 파일) 뒤의 CHANGELOG 줄에서 **쓰는 사람에게 보이는 변경만**(배포 메모 · 리비전 · env · 시험 · 내부 정리는 뺌) 한국어로, 설명서 절 링크(`/manual#<절>`)와 함께. 꼴은 bpm 초안과 같다 — 첫 줄 `# 업데이트 안내 — vX.Y.Z`, 그다음 `<!-- 게시 메모 -->`, "먼저 확인해 주세요" · 화면별 절 · "관리자께".
- 배포 뒤 사람이 관리 › Notices › New notice › 파일에서 불러오기 → 손보고 → 중요로 게시. CHANGELOG 그 릴리스 항목에 "공지 게시"를 배포일과 함께 적는다(배포 기록 절).
- `docs/notices/README.md`: 초안 꼴 · 이름 규칙 · 게시 절차 세 줄. `docs/README.md` 인덱스에 한 줄. 문서 정리 정책: 초안은 남긴다(게시됨 표시 재료) — 너무 쌓이면 나중에 따로 정한다.

### 5.5 문서 · 시험

- **시험**: backend — 게시 중 판정 경계(시작 · 끝 시각, 끝 없음), `auto_open_id`(중요 · 안 읽음 · 게시 중만, 최신 하나), 읽음 두 번 = 줄 하나, 지우면 읽음도 지워짐, 권한(`notice.manage` 없으면 관리 라우트 403, 보기 라우트는 누구나), 초안 이름 거르기(경로 탈출 · 꼴 밖 404) · 제목/주석 떼기 · 폴더 없음 = 빈 목록, `visitor_count`. frontend — `lib/notices-model.ts`(점 · 목록 표시 · 저절로 열기 한 번 기억) 단위 시험.
- **스모크**: `pw-smoke-sop.mjs`에 `notices:` 화면 — 관리에서 중요 공지 만들기 → 다른 사용자로 들어오면 창이 저절로 열림 → 닫고 새로 고침하면 안 열림 · 점 없음 → 관리 목록 읽은 사람 1.
- **문서**: 설명서(`user-manual.md`) "계정, 권한, 관리"에 `### 공지 {#notices}`(보는 쪽 · 관리 쪽 두 문단), `api-contract.md` 7.5, `backend.md` · `frontend.md` 해당 절과 폴더 CLAUDE.md 한 줄, `feature-map.md`, CHANGELOG(새 권한 · 리비전 0026 · 새 env는 compose가 넣음 — `.env` 손댈 것 없음).
- 시드: `seed_v2_demo`가 게시 중 일반 공지 하나를 만든다(스모크 · 설명서 그림 재료). 중요 공지는 만들지 않는다 — 시드를 쓰는 다른 스모크에서 창이 저절로 열려 화면을 덮지 않게.

## 6. 남은 것 — 만드는 사람이 정할 것

- 브랜치를 어떻게 나눌지(예: 자료 · API · 관리 탭 / 상단 바 · 창 · 저절로 열기 — 관리 탭만으로도 화면에서 확인할 수 있다).
- 창 · 표의 세부 배치와 빈 안내 문구, 툴팁 글.
- `use-notices`를 기존 세션 · 데이터 훅 어디에 붙일지.

## 7. 제가 정한 것 (사용자 확인 대상)

- 알림 벨 · 전체 알림은 뺀다.
- 게시 기간 · 중요/일반은 bpm 그대로, 상태 알약은 관리 목록에만.
- 확성기는 늘 보이고 안 읽은 게시 중 공지가 있을 때만 점.
- 읽은 사람 수의 분모는 "게시 뒤 앱에 들어온 사람 수"(`login_records`).
- 공지를 고쳐도 읽음은 그대로(다시 알리지 않는다).
- 초안 파일은 지우지 않고 쌓는다.
- 저절로 열기는 페이지를 불러온 뒤 첫 불러오기에서만, 중요 공지가 여럿이면 최신 하나씩(검토 질문 1).
- `GET /api/notices`는 사용 현황 기록에서 뺀다(`EXCLUDED_ROUTES`, 검토 질문 2).
- 읽은 사람 분모 = 게시 기간에 들어온 사람 ∪ 읽은 사람(검토 질문 3).
- 공지 안 `/manual` 링크는 새 탭.
- 시드는 일반 공지 하나만.
