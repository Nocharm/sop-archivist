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
  /** 사이드카가 아직 집지 않은 지금 백업 요청 시각 */
  requested_at: string | null;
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
