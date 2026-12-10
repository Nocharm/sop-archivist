// AI 작업 API - 상단 바 AI 작업 표시가 묻는 최근 요청(docs/architecture/api-contract.md 7.1절). 원문 · 제안 내용은 오지 않는다.

import { apiFetch } from "./api";

export const AI_JOB_KINDS = ["section_rank"] as const; // backend constants.AI_JOB_KINDS(DB CHECK에는 쓰지 않는 rank_eval이 마이그레이션 0016까지 남는다) - 화면 이름은 i18n ai.kind.<kind>
export type AiJobKind = (typeof AI_JOB_KINDS)[number];

export interface AiJobCounts {
  queued: number;
  running: number;
  done: number;
  failed: number;
  stale: number;
  cancelled: number;
}

/** 요청 한 번(request_id)이 쌓은 작업들 - 끝났으면 finished_at이 있다 */
export interface RecentAiRequest {
  request_id: string;
  bundle_id: number;
  bundle_code: string;
  bundle_title: string;
  kind: AiJobKind;
  /** 든 Bundle 수 - 추천 점검 한 번은 여러 Bundle이 한 요청이다(bundle_*는 처음 쌓은 Bundle) */
  bundles: number;
  /** 작업 수 */
  total: number;
  /** 대상 As-is 문단 수 */
  paragraphs: number;
  jobs: AiJobCounts;
  error_counts: Record<string, number>;
  /** 모두 미리 돌리기(사람이 고른 묶음이 들지 않음) */
  background: boolean;
  requested_by_me: boolean;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface RecentAiJobs {
  server_time: string;
  requests: RecentAiRequest[];
}

export function getRecentAiJobs(signal?: AbortSignal): Promise<RecentAiJobs> {
  return apiFetch<RecentAiJobs>("/ai/jobs/recent", { signal });
}
