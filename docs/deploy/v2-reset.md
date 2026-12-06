# v2로 올리기 전에 DB 비우기

v2(섹션 매핑)는 옛 v1 자료를 옮기지 않는다(사용자 결정 2026-12-03). Alembic도 옛 리비전 `0001`~`0043`을 지우고 v2 기준선 `0001`에서 새로 시작한다. 그래서 **v1 스키마가 든 DB에는 v2 backend가 뜨지 않는다** — 기동 때 DB를 보고(리비전이 찍혀 있는데 v1에만 있던 표 `unit_decisions`가 있거나 v2의 `bundles` 표가 없으면 v1) 아래 한 줄을 로그에 남긴 뒤 멈춘다(DB에는 손대지 않는다). 이 문구는 v1 DB에서만 나온다 — v2 DB의 리비전이 코드보다 앞선 경우(이미지를 되돌림)는 Alembic의 `Can't locate revision` 오류로 멈추고, 그때는 DB를 비우지 않는다.

```
old v1 schema found (revision <값>); wipe the database first — docs/deploy/v2-reset.md
```

스택마다 **한 번**, v2를 처음 올리기 전에 사람이 서버에서 DB를 비운다. 개발 스택(:4444, 프로젝트 `sop-archivist-dev`)은 모음 브랜치를 `dev`에 푸시하기 전에, 운영(:7777, 프로젝트 `sop-archivist`)은 v2 첫 운영 배포 때(`docs/deploy/release.md`) 한다. `ci/deploy.sh`는 DB를 비우지 않는다.

## 비우기 전에

- **직원 · 역할 · 권한 부여도 함께 빈다.** 관리 화면 **Admin** › **Access**의 역할과 부여 목록을 화면에서 적어 둔다. 배포 뒤 HR 첫 동기화 → 역할 · 부여 다시 걸기를 손으로 한다(`docs/deploy/setup-once.md`의 첫 HR 동기화 · `permission.manage` 위임 절).
- 운영은 비우기 전 일간 덤프(v1)가 백업 폴더에 남는다. 따로 지우지 않고 14일 보존 정리가 지우게 둔다(`docs/deploy/backup.md`). 백업 사이드카는 그대로 둔다 — 새로 쌓이는 자료는 다시 지울 수 없는 자료다.
- 누가 쓰고 있지 않은지 확인한다. backend가 멈춘 동안 화면은 오류를 보인다.

## 절차 (서버에서, 배포 폴더에서)

`<project>`는 개발 스택이면 `sop-archivist-dev`, 운영이면 `sop-archivist`다. `<POSTGRES_USER>` · `<POSTGRES_DB>`는 그 배포 폴더 `.env`의 값이다(문서와 저장소에 실제 값을 적지 않는다).

```bash
# 1) backend만 멈춘다 — down은 쓰지 않는다(다른 서비스와 볼륨은 그대로)
sudo docker compose -p <project> stop backend

# 2) public 스키마를 통째로 비운다 (볼륨은 그대로)
sudo docker compose -p <project> exec db \
  psql -U "<POSTGRES_USER>" -d "<POSTGRES_DB>" -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'

# 3) db-viewer 읽기 권한 — 표가 생기기 전에 걸 것만 (아래 "db-viewer 권한 다시 걸기" 가)

# 4) v2를 푸시(개발) 또는 파이프라인 ▶(운영) → 배포 러너가 backend를 다시 올리면 기동 때 0001부터 만든다

# 5) db-viewer 읽기 권한 — 표가 생긴 뒤에 걸 것 (아래 "db-viewer 권한 다시 걸기" 나)
```

- `docker compose down -v`로 볼륨째 지워도 되지만, 볼륨 이름과 백업 폴더를 함께 확인해야 해서 위 길을 권한다(그때는 `dbviewer_ro` 롤도 사라지므로 `db-viewer-readonly.md` 3절을 롤 만들기부터 다시 한다).
- 이미 v2를 배포했는데 비우지 않았다면: backend 컨테이너가 위 로그를 남기고 재시작을 되풀이한다. 자료는 그대로다. 1)~3)을 한 뒤 GitLab에서 그 배포 Job을 **Retry**하고 5)를 한다.

### db-viewer 권한 다시 걸기

스키마를 새로 만들면 읽기 전용 계정 `dbviewer_ro`의 스키마 권한과 기본 권한이 함께 사라진다(롤과 비밀번호는 남는다 — db-viewer 쪽 소스 등록은 그대로 둔다). [`db-viewer-readonly.md`](db-viewer-readonly.md) 3절의 SQL 덩어리를 **통째로 다시 돌리지 않는다**: 첫 줄 `CREATE ROLE`은 롤이 이미 있어 실패하고, `REVOKE … login_records`는 표가 아직 없어 실패한다. 아래처럼 둘로 나눠 돌린다(그 문서와 같은 히어독 방식, 스택의 db 컨테이너 이름은 개발이면 `sop-archivist-dev-db-1`).

**가. backend를 올리기 전(위 3단계)** — 접속 · 스키마 사용과, 앞으로 생길 표의 기본 읽기 권한:

```bash
DB=<db 컨테이너 이름>
docker exec -i $DB sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
GRANT CONNECT ON DATABASE :"DBNAME" TO dbviewer_ro;
GRANT USAGE ON SCHEMA public TO dbviewer_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO dbviewer_ro;
SQL
```

**나. backend가 표를 만든 뒤(위 5단계)** — 기본 권한이 새 `login_records`에도 읽기를 주었으므로 **반드시** 걷는다(사용자별 접속 기록은 db-viewer에 열지 않는다):

```bash
docker exec -i $DB sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
REVOKE SELECT ON login_records FROM dbviewer_ro;
SQL
# 확인 — 첫 줄은 숫자, 둘째 줄은 permission denied가 나와야 한다
docker exec -i $DB sh -c 'psql -U dbviewer_ro -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM employees"'
docker exec -i $DB sh -c 'psql -U dbviewer_ro -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM login_records"'
```

- 4)와 5) 사이에는 db-viewer가 `login_records`를 읽을 수 있다. 갓 비운 DB라 행이 거의 없지만, backend가 뜬 것을 확인하면 바로 5)를 한다.
- v2의 표 가운데 더 막을 것이 생기면(문서 원문 표 등은 그 모듈이 정한다) 같은 방식으로 `REVOKE`를 더한다.

## 확인

```bash
# backend 로그에 기준선이 적용됐는지 (old v1 schema 줄이 없어야 한다)
sudo docker compose -p <project> logs --tail 50 backend
# 표가 v2 것인지 (bundles · bundle_members · bundle_events + 공통 10개)
sudo docker compose -p <project> exec db psql -U "<POSTGRES_USER>" -d "<POSTGRES_DB>" -c '\dt'
```

화면에서는 상단 바의 버전이 v2 번호다. 직원 목록이 비어 있어 처음 보이는 것은 사람마다 다르다:

- HR 연동이 설정된 스택은 로그인할 때 내 계정 한 줄이 동기화되어 빈 **Bundles** 목록이 보인다.
- 내 계정이 아직 직원 목록에 없으면(HR 미설정이거나 동기화 실패) 목록 자리에 "직원 디렉터리에서 활성 계정이 아닙니다"(en: "Your account is not active in the directory.")가 보인다. `APP_SYSADMINS`에 든 관리자도 같다 — 사용자 메뉴의 **Admin** › **Directory sync**는 열리므로 거기서 전체 동기화를 돌린 뒤 목록을 다시 연다.

그다음 역할과 권한 부여를 다시 건다 — v2 권한 7개 가운데 `bundle.create`와 `reference.manage`를 누구에게 줄지 정한다.

## 로컬

로컬 sqlite(`backend/dev.db`)는 `scripts.reset_db`가 옛 v1 DB를 알아보고 표를 모두 지운 뒤 기준선부터 만든다. 파일을 지우고 다시 만들어도 된다.

```bash
# bash (backend/ 에서)
.venv/bin/python -m scripts.reset_db && .venv/bin/python -m scripts.seed_v2_demo
```

```powershell
# PowerShell (backend\ 에서)
.venv\Scripts\python -m scripts.reset_db; .venv\Scripts\python -m scripts.seed_v2_demo
```
