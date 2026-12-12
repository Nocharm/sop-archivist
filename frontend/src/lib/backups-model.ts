// DB backups 상자의 보이기 판정 - 서버 state를 안내 · 단추로 옮긴다(사이드카가 도는지는 서버가 .alive로 정한다).
import type { BackupList } from "./api-backups";

/** 요청 뒤 이만큼(ms) 지나도 사이드카가 집지 않으면 기다림이 길다고 알린다 - 사이드카는 5초마다 본다 */
export const REQUEST_WAIT_WARN_MS = 30_000;

export interface BackupView {
  kind: "loading" | "unavailable" | "stale" | "ready";
  /** 지금 백업 요청이 사이드카를 기다리는 중 */
  isRequested: boolean;
  isWaitingTooLong: boolean;
}

export function readBackupView(data: BackupList | null, nowMs: number): BackupView {
  if (data === null) return { kind: "loading", isRequested: false, isWaitingTooLong: false };
  const kind = data.state === "ready" ? "ready" : data.state === "stale" ? "stale" : "unavailable";
  const requestedMs = data.requested_at === null ? null : Date.parse(data.requested_at);
  return {
    kind,
    isRequested: requestedMs !== null,
    isWaitingTooLong: requestedMs !== null && nowMs - requestedMs > REQUEST_WAIT_WARN_MS,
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
