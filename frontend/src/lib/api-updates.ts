// 업데이트 기록 API(/admin/updates, 권한 system.view) - CHANGELOG를 읽는 것 · 운영 · 대기 · 접음 판정은 backend app/changelog.py. 화면은 그리기만.
import { apiFetch } from "./api";

export type UpdateKind = "unreleased" | "release" | "hotfix" | "shelved";
/** production 지금 운영 · deployed 그 번호로 올렸었다 · shipped_with 다른 번호와 함께 나감 · waiting 운영 뒤의 정식 업데이트 · not_deployed 운영 기록 없음 · shelved 접은 개발 줄 · in_development 아직 dev */
export type UpdateStatus = "production" | "deployed" | "shipped_with" | "waiting" | "not_deployed" | "shelved" | "in_development";

export interface UpdateBuild {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  /** 줄 끝 한국어 요약(없으면 첫 문장) */
  title: string;
  /** 요약을 뺀 나머지 */
  text: string;
}

export interface UpdateEntry {
  kind: UpdateKind;
  status: UpdateStatus;
  version: string;
  date: string;
  deployed_on: string | null;
  deployed_with: string | null;
  summary: string;
  topics: string[];
  /** builds가 비어도 요약 줄의 범위(v1.4.1~v1.4.19)로 센 수가 올 수 있다 */
  build_count: number;
  /** 최신 먼저 */
  builds: UpdateBuild[];
}

export interface UpdateLog {
  /** 최신 먼저 */
  entries: UpdateEntry[];
  production: string | null;
  tagged: string | null;
  dev: string | null;
}

export function fetchUpdateLog(signal?: AbortSignal): Promise<UpdateLog> {
  return apiFetch<UpdateLog>("/admin/updates", { signal });
}
