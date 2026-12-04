// 상단 바 AI 작업 표시의 규칙 - 묻는 간격 · 요청 상태 · 표시 하나로 접기 · 묶음별 묶기 · 한 묶음의 작업 지문. 화면 없이 시험한다.
// 옛 v1 ai-jobs-model(git show v1-final:frontend/src/lib/ai-jobs-model.ts)을 v2 응답(번호 묶음 작업)에 맞춰 줄였다.

import type { AiJobCounts, RecentAiJobs, RecentAiRequest } from "./api-ai";

/** 무엇인가 대기 · 실행 중일 때 다시 묻는 간격(ms) - 짧으면 서버에 자주 묻고, 길면 끝난 작업이 늦게 보인다 */
export const AI_ACTIVE_POLL_MS = 3000;
/** 아무것도 돌지 않을 때 다시 묻는 간격(ms) - 다른 사람이 쌓은 작업을 이 안에 알아챈다 */
export const AI_IDLE_POLL_MS = 30000;
/** 실패 뒤 다시 묻는 간격의 상한(ms) - 3초에서 두 배씩 늘려 여기서 멈춘다 */
export const AI_RETRY_MAX_MS = 30000;

export function isRequestActive(request: RecentAiRequest): boolean {
  return request.finished_at === null;
}

export type RequestOutcome = "running" | "queued" | "failed" | "stale" | "cancelled" | "done";

/** 요청 한 줄의 상태 - 도는 중이면 running · queued, 끝났으면 실패 > 버려짐 > 취소 > 완료 차례로 가장 알릴 만한 것 */
export function getRequestOutcome(request: RecentAiRequest): RequestOutcome {
  const { jobs } = request;
  if (isRequestActive(request)) return jobs.running > 0 ? "running" : "queued";
  if (jobs.failed > 0) return "failed";
  if (jobs.stale > 0 && jobs.done === 0) return "stale";
  if (jobs.cancelled > 0 && jobs.done === 0) return "cancelled";
  return "done";
}

export type IndicatorState = "hidden" | "idle" | "active" | "failed" | "error";

export interface AiJobsSummary {
  state: IndicatorState;
  /** 대기 · 실행 중인 요청 수 */
  active: number;
  /** 실패가 있는데 아직 목록을 열어 보지 않은 요청 수 */
  failedUnseen: number;
}

/**
 * 상단 바 표시 하나로 접는다 - 도는 것이 있으면 active, 아니면 보지 않은 실패가 있으면 failed, 상태를 못 받으면 error,
 * 하루 안에 작업이 있었으면 idle, 아무것도 없으면 숨긴다.
 */
export function summarizeAiJobs(data: RecentAiJobs | null, error: unknown, seen: ReadonlySet<string>): AiJobsSummary {
  const requests = data?.requests ?? [];
  const active = requests.filter(isRequestActive).length;
  const failedUnseen = requests.filter((request) => !isRequestActive(request) && request.jobs.failed > 0 && !seen.has(request.request_id)).length;
  let state: IndicatorState;
  if (active > 0) state = "active";
  else if (failedUnseen > 0) state = "failed";
  else if (error !== null && error !== undefined) state = "error";
  else if (requests.length > 0) state = "idle";
  else state = "hidden";
  return { state, active, failedUnseen };
}

export function getNextPollMs(data: RecentAiJobs | null): number {
  return (data?.requests ?? []).some(isRequestActive) ? AI_ACTIVE_POLL_MS : AI_IDLE_POLL_MS;
}

export function getRetryMs(failures: number): number {
  return Math.min(AI_ACTIVE_POLL_MS * 2 ** Math.max(failures - 1, 0), AI_RETRY_MAX_MS);
}

export interface BundleRequests {
  /** 목록 묶음의 열쇠 - Bundle 하나면 `bundle-<id>`, 여러 Bundle에 걸친 요청(추천 점검)이면 `bundles-<request_id>` */
  key: string;
  bundleId: number;
  bundleCode: string;
  bundleTitle: string;
  /** 1이면 그 Bundle의 요청들, 2 이상이면 여러 Bundle에 걸친 요청 하나 */
  bundleCount: number;
  requests: RecentAiRequest[];
}

/**
 * 묶음별로 모은다 - 도는 요청이 있는 묶음이 먼저이고, 묶음 안에서도 도는 요청이 먼저다. 나머지는 서버가 준 차례(최신 순).
 * 여러 Bundle에 걸친 요청(추천 점검 한 번)은 대표 Bundle 밑에 넣지 않고 따로 한 줄로 둔다.
 */
export function groupRequestsByBundle(requests: readonly RecentAiRequest[]): BundleRequests[] {
  const sorted = [...requests.filter(isRequestActive), ...requests.filter((request) => !isRequestActive(request))];
  const groups = new Map<string, BundleRequests>();
  for (const request of sorted) {
    const bundleCount = Math.max(request.bundles, 1);
    const key = bundleCount > 1 ? `bundles-${request.request_id}` : `bundle-${request.bundle_id}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, bundleId: request.bundle_id, bundleCode: request.bundle_code, bundleTitle: request.bundle_title, bundleCount, requests: [] };
      groups.set(key, group);
    }
    group.requests.push(request);
  }
  return [...groups.values()];
}

/** 한 묶음의 작업 상태 지문 - 바뀌면(작업이 쌓이거나 끝남) 그 묶음 화면이 AI 결과를 다시 묻는다.
 * 추천 점검(rank_eval)은 추천 결과를 바꾸지 않고, 여러 묶음 점검은 대표 묶음 하나에 실려 오므로 세지 않는다(점검이 도는 내내 다시 묻지 않게) */
export function getBundleSignature(data: RecentAiJobs | null, bundleId: number): string {
  const sum: AiJobCounts = { queued: 0, running: 0, done: 0, failed: 0, stale: 0, cancelled: 0 };
  for (const request of data?.requests ?? []) {
    if (request.bundle_id !== bundleId || request.kind === "rank_eval") continue;
    for (const key of Object.keys(sum) as (keyof AiJobCounts)[]) sum[key] += request.jobs[key];
  }
  return `${sum.queued}:${sum.running}:${sum.done}:${sum.failed}:${sum.stale}:${sum.cancelled}`;
}

/** 한 작업 종류의 지문 - 그 종류의 작업이 쌓이거나 끝날 때만 바뀐다(추천 점검 화면이 rank_eval 덩이가 끝나면 다시 묻는다) */
export function getKindSignature(data: RecentAiJobs | null, kind: string): string {
  const sum: AiJobCounts = { queued: 0, running: 0, done: 0, failed: 0, stale: 0, cancelled: 0 };
  for (const request of data?.requests ?? []) {
    if (request.kind !== kind) continue;
    for (const key of Object.keys(sum) as (keyof AiJobCounts)[]) sum[key] += request.jobs[key];
  }
  return `${sum.queued}:${sum.running}:${sum.done}:${sum.failed}:${sum.stale}:${sum.cancelled}`;
}

/** 목록 한 줄이 여는 곳 - 추천 점검(rank_eval)은 관리 화면의 점검 탭(구성원이 아닌 묶음일 수 있다), 그 밖에는 그 묶음의 배정 화면.
 * 점검 탭을 열 수 없는 사람(canOpenEval=false - 탭의 권한이 없다)에게는 링크 없는 줄이다(null) */
export function getRequestHref(request: Pick<RecentAiRequest, "kind" | "bundle_id">, canOpenEval: boolean): string | null {
  if (request.kind === "rank_eval") return canOpenEval ? "/admin?tab=eval" : null;
  return `/bundles/${request.bundle_id}/assign`;
}

/** 가장 많은 실패 코드 - 목록 한 줄에 이유 하나만 싣는다. 실패가 없으면 "" */
export function getTopError(request: RecentAiRequest): string {
  let top = "";
  let count = 0;
  for (const [code, n] of Object.entries(request.error_counts)) {
    if (n > count) {
      top = code;
      count = n;
    }
  }
  return top;
}
