# DB 자동 백업 · 복구 런북

운영 서버(사내 71번) Postgres의 자동 백업 정책과 복구 절차. 백업 주체는 compose의 `db-backup` 사이드카(`scripts/db-backup.sh`, `postgres:16-alpine` — db와 동일 이미지). 서버 명령은 모두 bash 기준이고, `docker compose` 명령은 **배포 폴더**(`/data/home_<계정>/deployments/sop-archivist`, [`gitlab-runner.md`](gitlab-runner.md) 3절)에서 실행한다. 복구는 파이프라인이 아니라 사람이 손으로 하는 절차다.

> 최초 셋업(`BACKUP_DIR`·`BACKUP_RETENTION_DAYS` 결정, `.env` 사본 별도 보관)은 [`setup-once.md`](setup-once.md) A4·A11. 이 문서는 정책과 **복구 절차**를 다룬다.

## 1. 백업 정책

| 항목 | 값 |
|------|-----|
| 대상 | Postgres 전체(`pg_dump -Fc`, 압축 custom 포맷). 앱의 영속 상태는 전부 DB에 있고 backend 컨테이너에는 디스크 영속이 없으므로 DB 덤프 하나로 앱 상태 전부가 커버된다 |
| 주기 | 매일 **05:00 KST** 이후 하루 1회(같은 서버 bpm의 04:00 덤프와 30분 비켜 선다) + 컨테이너 기동 직후 오늘자 덤프가 없으면 즉시 1회 + 관리 화면 **Back up now**(§2.5, 5초 안에 집는다) + **운영 배포 직전 1회**(배포 스크립트가 저절로, 아래 "배포 직전 덤프"). 서버에서 손으로 뜨는 덤프는 §3의 안전망 명령 |
| 저장 위치 | 호스트 `${BACKUP_DIR}`(기본 `./backups`, 배포 폴더 기준) — 배포 동기화가 지우지 않는 두 항목 중 하나(`.env`와 함께). git 추적 제외(`.gitignore`). 배포 폴더 안의 다른 상대 경로는 배포 스크립트가 거절한다(동기화가 지운다) |
| 파일명 | `sop-archivist_YYYYMMDD-HHMMSS.dump`(KST 기준) |
| 보존 | `${BACKUP_RETENTION_DAYS}`(기본 14)일 초과분은 백업 성공 시마다 자동 삭제. `pre-restore-*.dump`처럼 접두가 다른 파일은 지우지 않는다 |
| 무결성 | 덤프 직후 `pg_restore --list` 검증을 통과해야만 `.dump`로 확정한다. 실패하면 `.tmp`를 지우고 FAIL 로그를 남긴 뒤 60초 뒤 재시도한다(성공할 때까지) |
| 권한 | 덤프에는 직원 디렉터리를 포함한 **모든 행**이 들어 있고, **SOP 원문 글자와 업로드한 원본 파일(DB에 바이트로 저장)도 들어 있어 덤프 자체가 대외비 자료다**. 사이드카(root)가 `umask 022`로 디렉터리를 `0755`, 덤프를 `0644`로 만든다 — 비root backend가 읽기 전용 마운트로 목록 · 받기를 내고, **서버 계정이면 sudo 없이 읽는다**(사용자 결정 2026-12-12: 백업은 서버 다운 때의 긴급 복구용이고 서버에 들어오는 사람이 곧 관리자다. 그전에는 root 전용 `0700` · `0600`이었고, 새 스크립트가 기동할 때 남은 `sop-archivist_*.dump`를 `0644`로 푼다). 서버 밖으로 옮긴 사본은 여전히 사적으로(§5). 사람이 `sudo`로 만든 `pre-restore-*.dump`는 `0600` 그대로다 |
| 시간대 | alpine(musl)엔 zoneinfo가 없어 `TZ=KST-9`(POSIX 오프셋)를 쓴다. KST는 DST가 없어 안전하다 |

**배포 직전 덤프**: 운영 배포(`deploy-production` ▶)는 새 코드를 띄우기 전에 `ci/deploy.sh`가 돌고 있는 `db-backup` 컨테이너 안에서 `pg_dump -Fc` → `pg_restore --list` 검증을 한 번 돌려 같은 폴더 · 같은 이름 꼴(`sop-archivist_YYYYMMDD-HHMMSS.dump`)로 남긴다. 사람이 챙길 것은 없다 — 배포가 backend를 다시 띄우면 Alembic이 스키마를 저절로 올리고, 코드를 되돌려도 스키마는 내려가지 않아, 낮 배포를 되돌릴 때 기댈 곳이 새벽 덤프뿐이던 것을 막는다(2026-12-16 검토 R2). 앱은 덤프하는 동안 그대로 돈다.

- 이름은 Job 로그의 `[deploy] pre-deploy dump: <파일> (taken while version <옛 버전> was running)` 줄과 배포 폴더 `.deployed`의 `pre_deploy_dump=` 줄에 남는다. 밤 덤프와 같은 이름 꼴이라 관리 > Batch jobs 목록 · 받기 · 보존(14일) · §3 복구가 그대로 통한다. 그날 05:00 전에 배포하면 이 덤프가 "오늘자"로 세어져 그날 밤 덤프는 건너뛴다.
- **덤프가 실패하면 배포를 멈춘다**(아무것도 바꾸지 않은 채 — 폴더 동기화 앞이다). `db-backup` 컨테이너가 돌지 않거나, 디스크가 찼거나, DB가 내려가 있을 때다 → [`gitlab-runner.md`](gitlab-runner.md) 6절.
- 덤프 없이 꼭 올려야 하면(백업 폴더 자체를 고치는 날) ▶를 누를 때 Job 변수 `SOP_PRE_DEPLOY_DUMP=skip`을 준다 — 로그에 `SKIPPED`가 찍히고 `.deployed`에는 `pre_deploy_dump=none`이 남는다. 프로젝트 CI/CD 변수로 걸어 두지 않는다(늘 건너뛰게 된다).
- 첫 배포(`.deployed` 없음)와 개발 스택(:4444, 사이드카 없음)은 덤프하지 않는다.

**한계(현재 단계)**: 백업이 같은 서버 디스크에만 있다. 서버 디스크 장애·서버 유실 시 백업도 함께 잃는다. 오프서버 사본은 §5.

**`.env`는 별도 수동 백업**: 시크릿 포함이라 git 밖 자산이다. 서버 재구축에 필수이므로 안전한 별도 위치(접근이 제한된 곳)에 사본을 유지한다.

## 2. 동작 확인 (배포 후 체크)

```bash
cd <배포 폴더>
docker compose ps db-backup              # Up
docker compose logs --tail 5 db-backup   # "[db-backup] ... KST ok sop-archivist_....dump (크기)"
ls -lh backups/                          # 일자별 덤프 누적 + .alive(5초마다 갱신, 덤프 중에도)
```

FAIL 로그가 반복되면 db 상태(`docker compose ps db`)와 `.env`의 `POSTGRES_*` 값을 확인한다.

앱에서도 확인한다 — **관리 > Batch jobs 탭**(`system.view` 권한): 작업별 최근 결과(`db_backup`의 성공·실패 시각과 파일 이름)가 보인다. 사이드카가 psql로 `batch_job_runs`에 기록하고 스키마는 `backend/app/models.py` `BatchJobRun`과 계약이다. 사이드카는 이 테이블을 직접 만들지 않고 backend 마이그레이션이 만들 때까지 최대 1분 기다린다(먼저 만들면 Alembic 0002가 깨진다).

**첫 기동의 첫 덤프는 비어 있을 수 있다.** db가 healthy가 되면 사이드카가 바로 덤프를 뜨는데, 그 시각에 backend 마이그레이션이 아직 끝나지 않았을 수 있다(스키마가 없거나 일부뿐인 덤프). 오늘자 덤프가 있으면 사이드카는 다시 뜨지 않으므로 **의미 있는 첫 덤프는 다음 05:00 KST 이후다.** 서버를 쓰기 시작하기 전에 보험이 필요하면 관리 화면 **Back up now**(§2.5)로 한 번 뜬다.

## 2.5 앱에서 백업 · 받기 (관리 > Batch jobs, `backup.manage`)

같은 탭의 **DB backups** 상자(권한 `backup.manage` — 권한 화면에서 준다, sysadmin은 늘 가진다):

- **Back up now** — 즉시 백업 1회. backend가 `batch_job_runs`에 `('db_backup', 'requested', 요청자)` 줄을 쓰고, 사이드카가 5초마다 그 줄을 `running`으로 바꾸며 집어 `pg_dump`를 하고 끝나면 지운다(그동안 단추는 **Backing up…**)(검증 · 기록 · 보존 정리는 하루 한 번과 같다, 성공 기록 끝에 `· on demand by <id>`). 두 번 눌러도 줄은 하나다. 마지막 결과가 실패면 상자에 실패 안내가 뜬다(`docker compose logs db-backup`). 같은 이름 꼴이라 **14일 뒤 함께 지워진다** — 오래 둘 덤프는 받아 둔다(사용자 결정 2026-12-12).
- **Download** — `sop-archivist_YYYYMMDD-HHMMSS.dump` 꼴만 최신순으로 보이고 받을 수 있다(`pre-restore-*` · `.tmp`는 목록 · 받기 모두 밖). 받기 전에 대외비 확인 창이 한 번 뜨고, 받은 요청은 사용 현황에 남는다. 받은 사본은 §5처럼 사적으로 다룬다.
- **상태** — 사이드카가 5초마다 `backups/.alive`를 갱신한다 — 덤프 · 검증을 뜨는 동안과 실패 뒤 60초 쉬는 동안에도 곁가지(`with_heartbeat`)가 갱신해, 덤프가 2분을 넘어도 "응답 없음"이 되지 않는다(그동안 누른 **Back up now**는 지금 백업이 뜨는 중이면 그 덤프로 합쳐지고, 하루 한 번 덤프 중이면 줄로 남아 끝난 뒤 집힌다). 2분(backend `STALE_AFTER_SECONDS` 120초) 넘게 그대로면 상자가 "응답 없음"을 보이고 **Back up now**를 거절한다(`docker compose ps db-backup` · `logs`로 본다). 개발 스택(:4444)과 로컬에는 사이드카가 없어 "이 서버에는 백업이 없다"는 안내만 보인다 — 개발 스택은 헤더 인증이라 `.env`의 `BACKUP_DIR`을 `./backups` 밖으로 두면 배포 스크립트가 거절한다(운영 덤프를 내주지 않게).

전제: backend가 같은 호스트 폴더를 `/backups`로 **읽기 전용** 마운트한다(compose `${BACKUP_DIR:-./backups}:/backups:ro` + env `APP_BACKUP_DIR=/backups`). 스크립트가 바뀐 배포는 `ci/deploy.sh`가 사이드카를 다시 만든다 — 버튼이 "응답 없음"에서 풀리지 않으면 `docker compose up -d --force-recreate db-backup`.

## 3. 복구 — 기존 스택에 덮어쓰기 복원

운영 DB를 특정 시점 덤프로 되돌린다. **파괴적 작업** — 현재 DB 내용이 덤프 시점으로 교체된다.

**빈 스키마에 한 트랜잭션으로 복원한다.** `pg_restore --clean --if-exists`(덮어쓰기)는 덤프 뒤 배포에서 생긴 테이블의 FK가 핵심 테이블 드랍을 막아, 오류를 무시한 채 끝나고 일부 테이블은 현재 값·일부는 덤프 값인 **섞인 DB**를 남긴다(bpm 리뷰 2026-10-19). 아래 절차는 `exit 0`·덤프와 동일한 DB를 만들고, 덤프가 깨졌으면 아무것도 쓰지 않고 `exit 1`로 끝난다. 읽기전용 계정(`dbviewer_ro`)의 권한은 덤프에 함께 들어 있고 롤은 클러스터에 남아 있으므로 복원 뒤에도 유지된다.

```bash
cd <배포 폴더>
DUMP=backups/sop-archivist_YYYYMMDD-HHMMSS.dump   # ls backups/ 에서 고른다(관리 > Batch jobs의 DB backups 목록과 같다). 방금 배포를 되돌리는 것이면 grep pre_deploy_dump .deployed 가 그 배포 직전 덤프의 이름이다
docker compose stop backend frontend              # 쓰기 중단 (db는 유지, 그동안 앱은 502)

# 1) 안전망 — 지금 DB를 먼저 덤프한다. 복원이 실패하면 이 파일로 되돌린다
SAFETY=backups/pre-restore-$(date +%Y%m%d-%H%M%S).dump
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' \
  | sudo sh -c 'umask 077; cat > "$0"' "$SAFETY" && sudo ls -lh "$SAFETY"

# 2) 빈 스키마로 비운다
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"'

# 3) 한 트랜잭션으로 복원 — 오류가 하나라도 나면 전부 취소하고 exit 1
sudo cat "$DUMP" | docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error --single-transaction'
echo "exit=$?"                                    # 0이 아니면 4)로 가지 말고 아래 "실패하면"을 따른다

# 4) 기동 — backend가 덤프 뒤에 생긴 마이그레이션을 Alembic으로 head까지 올린다
docker compose start backend frontend
docker compose restart proxy                      # backend IP가 바뀌었을 수 있어 nginx가 upstream을 다시 푼다
curl -s http://localhost:7777/api/health          # {"status":"ok"}
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM employees"'
```

**실패하면(3의 exit가 0이 아님)**: 스키마는 빈 상태로 남는다(부분 복원 없음). 앱을 띄우지 말고 2)·3)을 `DUMP=$SAFETY`로 다시 실행해 복원 직전 상태로 되돌린 뒤 4)로 기동하고, 덤프 파일을 다른 날짜로 골라 다시 시도한다.

- `pre-restore-*.dump`는 사이드카의 보존 정리 대상(`sop-archivist_*.dump`)이 아니라 자동으로 지워지지 않는다. 복구가 끝나면 `sudo rm`으로 정리한다. 직원 디렉터리가 든 파일이니 다른 곳에 복사하지 않는다.
- **덤프보다 코드가 낡으면 기동하지 못한다.** 덤프는 그 시점의 `alembic_version`을 담고 있어, 더 새 스키마의 덤프를 옛 코드로 복원하면 backend가 `Can't locate revision`으로 뜨지 않는다. 복원할 덤프의 시점에 맞는 코드가 필요하면 4) 대신 그 버전의 `main` 파이프라인에서 `deploy-production`을 Retry한다(배포 Job이 backend·frontend를 그 코드로 다시 띄우고 proxy를 재시작한다, [`gitlab-runner.md`](gitlab-runner.md) 7절). 배포 폴더에는 `.git`이 없어 `git checkout`은 통하지 않고, v0.7.1보다 앞선 버전은 파이프라인이 없다.

## 4. 복구 — 신규 서버 / 볼륨 유실 시

새 서버에는 compose 파일이 든 배포 폴더가 먼저 있어야 한다. 순서:

1. [`gitlab-runner.md`](gitlab-runner.md) 2–3절로 러너와 배포 폴더를 준비하고 `.env` 사본을 넣는다. 새 서버에도 `dbv-shared`가 있어야 한다([`setup-once.md`](setup-once.md) A2).
2. 덤프를 배포 폴더의 `backups/`에 둔다(사이드카가 기동할 때 폴더 `0755` · 덤프 `0644`로 맞춘다).
3. compose 파일을 깔고 db만 띄운다. 파이프라인 배포는 backend까지 띄워 빈 DB에 마이그레이션을 먼저 적용하므로, **둘 중 하나**를 고른다:
   - 파이프라인 ▶로 전체를 띄운 뒤 `docker compose stop backend frontend`하고 §3 절차로 덮어쓰기 복원한다. 이때 3)의 `pg_restore`에 `--no-acl`을 더한다(아래 이유).
   - 또는 아래처럼 db만 먼저 올려 빈 DB에 복원한다. 배포 폴더에 compose 파일이 아직 없으면 PC에서 `git archive --format=tar.gz -o sop-archivist.tar.gz vX.Y.Z`로 묶어 scp하고 배포 폴더에 푼다. 복원 뒤 나머지 기동은 파이프라인 ▶로 한다(`.deployed`가 생기고 이후 배포가 파이프라인 상태로 맞춰진다).

```bash
cd <배포 폴더>
docker compose up -d db                                           # db만 먼저 기동(빈 DB 생성)
docker compose exec db sh -c 'pg_isready -U "$POSTGRES_USER"'     # accepting connections 가 될 때까지 반복
sudo cat backups/sop-archivist_YYYYMMDD-HHMMSS.dump | docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl --exit-on-error --single-transaction'
echo "exit=$?"                                                    # 0이 아니면 다른 덤프로 다시 — 빈 DB라 반복해도 안전
# 나머지 기동은 GitLab 파이프라인 ▶ — backend가 필요한 마이그레이션을 이어서 적용한다
```

- **`--no-acl`이 필요한 이유.** 덤프에는 `dbviewer_ro`에게 준 `GRANT`가 들어 있다. 새 볼륨에는 그 롤이 없어서 `--no-acl` 없이 복원하면 `role "dbviewer_ro" does not exist`로 전체가 취소된다(실측). db-viewer를 이미 연결했었다면 복원 뒤 [`db-viewer-readonly.md`](db-viewer-readonly.md) §5의 SQL(롤 생성 포함)을 다시 실행한다.
- 새 서버의 compose 내부 대역이 다르면 `FORWARDED_ALLOW_IPS`를 다시 맞춘다([`setup-once.md`](setup-once.md) A6).
- Keycloak 클라이언트는 서버가 아니라 Keycloak에 있으므로 서버 주소(origin)가 바뀐 경우에만 URI를 추가한다([`setup-once.md`](setup-once.md) A5).

## 5. 오프서버 사본

현재 결정(2026-11-04): 1단계는 서버 디스크만. 오프서버 사본이 필요하면:

- **수동 사본**: 관리 > Batch jobs의 **Download**(§2.5)로 PC에 받거나, 서버에서 읽어 다른 호스트에 넘긴다. 받는 쪽은 소유자 전용으로 쓴다:

  ```bash
  sudo cat backups/sop-archivist_YYYYMMDD-HHMMSS.dump | ssh <계정>@<다른 호스트> 'umask 077; cat > <보관 경로>/sop-archivist_YYYYMMDD-HHMMSS.dump'
  ```

- **사본도 사적으로 다룬다.** 덤프에는 직원 이름·loginId·부서와 접속 기록, SOP 원문 글자와 원본 파일(대외비)이 들어 있다. 소유자 전용 권한이나 접근이 통제된 저장소에만 두고, 공용 공유 폴더·메신저·메일 첨부로 옮기지 않으며, 필요 없어지면 지운다.
- **NAS 마운트가 생기면**: `.env`의 `BACKUP_DIR`만 그 경로로 바꾸면 된다(코드 무변경, 스크립트가 폴더 `0755` · 덤프 `0644`로 맞춘다).
- **타 서버 전송을 자동화하려면**: `scripts/db-backup.sh`의 백업 성공 지점에 scp/rsync 단계를 추가한다(SSH 키 준비 필요). 스크립트를 바꾼 배포는 사이드카를 다시 만들어야 하는데, 배포 스크립트가 `scripts/db-backup.sh` 변경을 보고 `--force-recreate db-backup`을 한다([`deploy.md`](deploy.md) §2).
