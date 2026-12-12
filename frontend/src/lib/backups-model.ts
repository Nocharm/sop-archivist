// DB backups 상자의 보이기 판정 - 서버 state를 안내 · 단추로 옮긴다(사이드카가 도는지는 서버가 .alive로 정한다).
import type { BackupList } from "./api-backups";

/** 요청 뒤 이만큼(초) 지나도 사이드카가 집지 않으면 기다림이 길다고 알린다 - 사이드카는 5초마다 본다. 서버 시계로 잰다 */
export const REQUEST_WAIT_WARN_SECONDS = 30;

export interface BackupView {
  kind: "loading" | "unavailable" | "stale" | "ready";
  /** 지금 백업 요청이 기다리거나 뜨는 중 - 끝날 때까지 목록을 다시 받는다 */
  isPending: boolean;
  isWaitingTooLong: boolean;
}

export function readBackupView(data: BackupList | null): BackupView {
  if (data === null) return { kind: "loading", isPending: false, isWaitingTooLong: false };
  const kind = data.state === "ready" ? "ready" : data.state === "stale" ? "stale" : "unavailable";
  const pending = data.pending;
  return {
    kind,
    isPending: pending !== null,
    isWaitingTooLong: pending !== null && pending.stage === "waiting" && pending.age_seconds > REQUEST_WAIT_WARN_SECONDS,
  };
}

const UNITS = ["B", "KB", "MB", "GB"] as const;

/** 1024 단위, 한 자리 소수(10 이상이면 정수) - "41 MB" · "1.5 GB" */
export function formatBytes(size: number): string {
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = unit === 0 || value >= 10 ? Math.round(value).toString() : value.toFixed(1);
  return `${shown} ${UNITS[unit]}`;
}
