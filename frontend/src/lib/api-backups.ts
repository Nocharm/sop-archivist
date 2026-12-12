// 관리 > Batch jobs의 DB backups API - 사이드카 폴더의 덤프 목록 · 받기 · 지금 백업 요청(backend app/backups.py, 권한 backup.manage).
import { apiFetch, apiFetchBlobWithName } from "./api";

/** off: 설정 없음(로컬) · no_sidecar: 사이드카 없음(개발 스택) · stale: 사이드카가 멈춤 · ready */
export type BackupState = "off" | "no_sidecar" | "stale" | "ready";

export interface BackupFile {
  name: string;
  size: number;
  modified_at: string;
}

export interface BackupList {
  state: BackupState;
  /** 최신 먼저 */
  files: BackupFile[];
  /** 지금 백업 요청 - waiting: 사이드카가 집기 전 · running: 뜨는 중(끝나면 null). age_seconds는 서버 시계로 잰 요청 뒤 초 */
  pending: { stage: "waiting" | "running"; since: string; age_seconds: number } | null;
  /** 가장 최근 결과가 실패일 때만 */
  failed: { at: string; detail: string | null } | null;
}

export function listBackups(signal?: AbortSignal): Promise<BackupList> {
  return apiFetch<BackupList>("/admin/backups", { signal });
}

export function requestBackup(): Promise<{ requested_at: string }> {
  return apiFetch<{ requested_at: string }>("/admin/backups/run", { method: "POST" });
}

export function downloadBackup(name: string): Promise<{ blob: Blob; fileName: string | null }> {
  return apiFetchBlobWithName(`/admin/backups/${encodeURIComponent(name)}`);
}
