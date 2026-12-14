#!/bin/sh
# 일간 pg_dump 백업 루프 (compose db-backup 사이드카 전용) — 정책·복구 절차: docs/deploy/backup.md
# 매일 BACKUP_TIME(KST) 이후 하루 1회 덤프. 기동 직후에도 오늘자 덤프가 없으면 즉시 1회(배포 베이스라인).
# 관리 화면 "Back up now"(backend가 batch_job_runs에 쓴 requested 줄)를 5초마다 집어 가 즉시 1회 덤프.
# 검증(pg_restore --list) 통과 시에만 .dump로 확정 — 깨진 덤프가 정상 파일로 남지 않게.
# 접속 정보는 표준 PG* 환경변수(PGHOST/PGUSER/PGPASSWORD/PGDATABASE) — compose가 주입.

# 덤프는 서버 계정이 읽을 수 있게 둔다(폴더 0755 · 덤프 0644, 사용자 결정 2026-12-12) — 비root backend가
# 읽기 전용 마운트로 목록 · 받기를 낸다. 서버에 들어오는 사람이 곧 관리자다. 서버 밖으로 옮긴 사본은 여전히 대외비.
umask 022

BACKUP_DIR=/backups
BACKUP_TIME="${BACKUP_TIME:-05:00}"            # KST HH:MM — 이 시각 이후 하루 1회. 같은 서버 bpm의 04:00 덤프와 30분 비켜 선다(사용자 결정 2026-12-12)
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"  # 보존 일수 — 초과분은 백업 성공 시마다 삭제
PREFIX="sop-archivist_"                        # 파일 이름 접두 — 같은 서버의 다른 스택 덤프와 구별. backend app/backups.py BACKUP_NAME_RE와 계약
ALIVE="$BACKUP_DIR/.alive"                     # 바퀴마다 · 덤프 중에도 5초마다 갱신(with_heartbeat) — backend가 mtime으로 사이드카가 도는지 본다(app/backups.py STALE_AFTER_SECONDS)
TICK_SECONDS=5                                 # 바퀴 간격(초) — "Back up now"가 집히기까지 걸리는 최대 시간
# alpine(musl)엔 zoneinfo가 없어 TZ=Asia/Seoul이 조용히 UTC로 폴백 → POSIX 오프셋 표기 사용(KST는 DST 없음)
KST="KST-9"

log() { echo "[db-backup] $(TZ=$KST date '+%Y-%m-%d %H:%M:%S KST') $*"; }

has_dump_today() {
  today=$(TZ=$KST date +%Y%m%d)
  ls "$BACKUP_DIR/${PREFIX}$today-"*.dump >/dev/null 2>&1
}

# batch_job_runs는 backend 기동 때 Alembic 기준선(0001)이 만든다. 사이드카가 먼저 만들면 기준선이
# "already exists"로 깨지므로 만들지 않고 생길 때까지 기다린다(첫 기동 때 backend 마이그레이션 대기).
# 5초 간격 최대 12회 — 끝내 없으면 실패(1)를 돌려 기록만 건너뛴다.
wait_for_status_table() {
  tries=0
  while [ "$tries" -lt 12 ]; do
    tries=$((tries + 1))
    has_status_table && return 0
    [ "$tries" -eq 1 ] && log "batch_job_runs not found yet - waiting for backend migrations"
    [ "$tries" -lt 12 ] && sleep 5
  done
  return 1
}

# 한 번 보이면 기억한다 — 바퀴마다 묻지 않게
table_seen=0
has_status_table() {
  [ "$table_seen" = 1 ] && return 0
  reg=$(psql -tA -c "SELECT to_regclass('public.batch_job_runs')" 2>/dev/null)
  [ -n "$reg" ] || return 1
  table_seen=1
}

# 실행 기록(batch_job_runs) — 관리 Batch jobs 탭 소스. 스키마는 Alembic이 소유한다(backend 모델
# models.BatchJobRun과 계약): 컬럼을 바꾸면 이 INSERT도 함께 갱신. 기록 실패(테이블 없음, db 재기동 중)는
# 백업 흐름을 막지 않는다 — 로그만 남긴다.
record_status() {
  if ! wait_for_status_table; then
    log "batch_job_runs still missing after 12 checks - status not recorded ($1)"
    return 0
  fi
  psql -q \
    -c "INSERT INTO batch_job_runs (job, outcome, ran_at, detail) VALUES ('db_backup', '$1', now(), '$2') ON CONFLICT (job, outcome) DO UPDATE SET ran_at = EXCLUDED.ran_at, detail = EXCLUDED.detail" \
    >/dev/null || log "status write failed ($1)"
}

# $1: 덧붙일 말(지금 백업이면 "on demand by <id>") — 성공 기록 detail 끝에 붙는다
run_backup() {
  ts=$(TZ=$KST date +%Y%m%d-%H%M%S)
  # 같은 초에 두 번 뜨면(기동 덤프 직후 지금 백업) 앞 파일을 덮는다 — 이름이 비는 초까지 기다린다
  while [ -e "$BACKUP_DIR/${PREFIX}$ts.dump" ]; do
    sleep 1
    ts=$(TZ=$KST date +%Y%m%d-%H%M%S)
  done
  name="${PREFIX}$ts.dump"
  tmp="$BACKUP_DIR/$name.tmp"
  note=""
  [ -n "$1" ] && note=" · $1"
  if pg_dump -Fc -f "$tmp" && pg_restore --list "$tmp" >/dev/null; then
    mv "$tmp" "$BACKUP_DIR/$name"
    size=$(du -h "$BACKUP_DIR/$name" | cut -f1)
    log "ok $name ($size)$note"
    record_status success "$name ($size)$note"
    find "$BACKUP_DIR" -name "${PREFIX}*.dump" -mtime +"$RETENTION_DAYS" -delete
  else
    rm -f "$tmp"
    log "FAIL - dump or verify failed$note, retry in 60s"
    record_status failure "pg_dump or verify failed"
    finish_request
    # 하루 한 번 판정이 바퀴마다(5초) 다시 뜨지 않게 쉰다 — .alive 기준(120초)보다 짧다
    sleep 60
    return 1
  fi
}

# 명령("$@" — run_backup)이 도는 동안 곁에서 .alive를 TICK_SECONDS마다 갱신하고 명령의 종료 코드를 그대로 돌려준다 —
# 덤프 · 검증이 2분(backend STALE_AFTER_SECONDS)을 넘거나 실패 뒤 60초 쉬는 동안 "응답 없음"이 되어 Back up now가 막히지 않게.
# 곁가지는 명령이 끝나면 TERM을 받아 제 sleep까지 거두고 나간다. 본 셸($$)이 죽으면 다음 바퀴에 스스로 멈춘다 — 컨테이너에서는
# 본 셸이 PID 1이라 함께 사라지지만, 표지가 덤프보다 오래 살지 않게. touch 실패(읽기 전용 · 꽉 참)는 오류 한 줄일 뿐 덤프를 막지 않는다(set -e 없음).
with_heartbeat() {
  (
    trap 'kill "$!" 2>/dev/null; exit 0' TERM  # $!: 지금 자는 sleep — wait는 잡힌 신호에 곧바로 풀린다(POSIX)
    while kill -0 "$$" 2>/dev/null; do
      touch "$ALIVE"
      sleep "$TICK_SECONDS" &
      wait "$!"
    done
  ) &
  heartbeat=$!
  "$@"
  status=$?
  kill "$heartbeat" 2>/dev/null
  wait "$heartbeat"
  return "$status"
}

# "Back up now" 요청 집기 — backend(app/backups.py request_backup)가 쓴 requested 줄을 running으로 바꾸며 요청자를 읽는다
# (화면은 running인 동안 "백업 중"을 두고, 덤프가 끝나 줄이 사라지면 새 목록을 받는다). 앞 바퀴가 못 지운 running은 먼저 지운다.
# 요청자는 글자 · 숫자 · . _ - 만 남기고(기록 SQL 문자열에 그대로 들어간다) 비면 '-' — 집은 요청은 늘 덤프로 이어진다.
# 요청이 없거나 표가 아직 없으면 빈 값.
take_request() {
  has_status_table || return 0
  # -q: 명령 태그("UPDATE 0")가 섞이면 요청으로 읽힌다
  psql -qtA -c "DELETE FROM batch_job_runs WHERE job = 'db_backup' AND outcome = 'running'; UPDATE batch_job_runs SET outcome = 'running' WHERE job = 'db_backup' AND outcome = 'requested' RETURNING coalesce(nullif(regexp_replace(coalesce(detail, ''), '[^A-Za-z0-9._-]', '', 'g'), ''), '-')" 2>/dev/null \
    | head -n 1 | tr -cd 'A-Za-z0-9._-'
}

# 지금 백업이 끝나면(성공 · 실패) running 줄을 지운다 — 못 지우면 다음 take_request가 지운다
finish_request() {
  [ "$table_seen" = 1 ] || return 0
  psql -q -c "DELETE FROM batch_job_runs WHERE job = 'db_backup' AND outcome = 'running'" >/dev/null 2>&1 \
    || log "running row not cleared (next check clears it)"
}

mkdir -p "$BACKUP_DIR"
# 디렉터리가 이미 있으면(마운트·이전 배포) mkdir의 umask가 적용되지 않으므로 권한을 직접 맞춘다.
# 예전 스크립트(umask 077)가 만든 0600 덤프도 함께 푼다 — 사람이 sudo로 만든 pre-restore-*는 건드리지 않는다.
chmod 755 "$BACKUP_DIR"
find "$BACKUP_DIR" -maxdepth 1 -name "${PREFIX}*.dump" -exec chmod 644 {} +
log "started (daily at $BACKUP_TIME KST, retention ${RETENTION_DAYS}d, on-demand checks every ${TICK_SECONDS}s)"
touch "$ALIVE"
has_dump_today || with_heartbeat run_backup ""

while :; do
  touch "$ALIVE"
  requester=$(take_request)
  if [ -n "$requester" ]; then
    log "on-demand request from $requester"
    with_heartbeat run_backup "on demand by $requester" || :
    finish_request
  else
    # HH:MM → HHMM 숫자 비교(문자열 > 는 POSIX test 미보장). 실패 시 오늘자 덤프가 없어 다음 턴에 재시도.
    now=$(TZ=$KST date +%H%M)
    if ! has_dump_today && [ "$now" -ge "$(echo "$BACKUP_TIME" | tr -d ':')" ]; then
      with_heartbeat run_backup ""
    fi
  fi
  sleep "$TICK_SECONDS"
done
