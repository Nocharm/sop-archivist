// AI 작업 API - 상단 바 AI 작업 표시가 묻는 최근 요청(docs/architecture/api-contract.md 7.1절). 원문 · 제안 내용은 오지 않는다.

import { apiFetch } from "./api";

export const AI_JOB_KINDS = ["section_rank", "change_summary"] as const; // backend constants.AI_JOB_KINDS(DB CHECK에는 쓰지 않는 rank_eval이 마이그레이션 0016까지 남는다) - 화면 이름은 i18n ai.kind.<kind>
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
  /** 대기 중일 때 앞에서 먼저 나갈 작업 수(다른 사람의 것까지) - 대기가 아니면 null */
  ahead: number | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  /** 부른 모델 선택자 - 작업에 실린 사람의 선택, 없으면 기능의 지금 모델 */
  model: string;
  /** 다른 모델로 다시 할 수 있다 - 내 요청 · 도는 작업 없음 · 아직 다시 하지 않음 · 시간 초과 · 서버 오류 · 연결 실패가 있다(서버 판정) */
  retryable: boolean;
}

export interface RecentAiJobs {
  server_time: string;
  requests: RecentAiRequest[];
}

/** 보내기 전에 고를 모델(GET /api/ai/models) - 켜진 모델만, 이름과 상태 점만 */
export interface UserAiModels {
  enabled: boolean;
  /** display_name: 관리자가 준 보일 이름(없으면 null - "서버 / 모델"). 요청에는 selector를 싣는다 */
  models: { selector: string; endpoint: string; model: string; display_name: string | null; dot: "ok" | "down" | "none" }[];
  /** 기능 → 지금 부르는 모델(관리자 지정 · 기본) */
  features: { section_rank?: string; change_summary?: string; manual_chat?: string };
}

export function getUserAiModels(signal?: AbortSignal): Promise<UserAiModels> {
  return apiFetch<UserAiModels>("/ai/models", { signal });
}

/** 실패한 내 요청을 고른 모델로 다시 쌓는다 - 새 request_id. 거절: ai_retry_not_yours · ai_retry_nothing · ai_model_unavailable */
export function retryAiRequest(requestId: string, model: string): Promise<{ request_id: string }> {
  return apiFetch<{ request_id: string }>(`/ai/jobs/${encodeURIComponent(requestId)}/retry`, { method: "POST", body: JSON.stringify({ model }) });
}

export function getRecentAiJobs(signal?: AbortSignal): Promise<RecentAiJobs> {
  return apiFetch<RecentAiJobs>("/ai/jobs/recent", { signal });
}
