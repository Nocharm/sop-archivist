// 상단 바 AI 작업 표시의 규칙 - 묻는 간격 · 요청 상태 · 표시 하나로 접기 · 묶음별 묶기 · 한 묶음의 작업 지문. 화면 없이 시험한다.
// 옛 v1 ai-jobs-model(git show v1-final:frontend/src/lib/ai-jobs-model.ts)을 v2 응답(번호 묶음 작업)에 맞춰 줄였다.

import type { AiJobCounts, AiJobKind, RecentAiJobs, RecentAiRequest } from "./api-ai";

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

/** 끝났는데 실패가 든 요청 - 목록을 열어 보면 배지에서 뺀다(상단 AI 단추 · 좁은 창 ⋯ 메뉴) */
export function listFailedRequestIds(data: RecentAiJobs | null): string[] {
  return (data?.requests ?? []).filter((request) => !isRequestActive(request) && request.jobs.failed > 0).map((request) => request.request_id);
}

export function getNextPollMs(data: RecentAiJobs | null): number {
  return (data?.requests ?? []).some(isRequestActive) ? AI_ACTIVE_POLL_MS : AI_IDLE_POLL_MS;
}

export function getRetryMs(failures: number): number {
  return Math.min(AI_ACTIVE_POLL_MS * 2 ** Math.max(failures - 1, 0), AI_RETRY_MAX_MS);
}

export interface BundleRequests {
  /** 목록 묶음의 열쇠 - Bundle 하나면 `bundle-<id>`, 여러 Bundle에 걸친 요청이면 `bundles-<request_id>` */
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
 * 여러 Bundle에 걸친 요청은 대표 Bundle 밑에 넣지 않고 따로 한 줄로 둔다.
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

/** 한 묶음에서 그 갈래 작업의 상태 지문 - 바뀌면 그 묶음 화면이 AI 결과를 다시 묻는다. 추천(section_rank)은 끝난 수만 싣는다 - 새 답은 작업이 끝날 때만
 * 생기니, 쌓이거나 돌기 시작할 때마다 100문단 덩이를 다시 묻지 않게(사용자 결정 2026-12-14). Change summary는 대기 · 실행 수와 줄 선 자리(ahead)도 싣는다 -
 * 앞사람의 작업이 끝나면 "앞에 n개"가 줄어든다. 마지막에 끝난 때도 싣는다 - 최근 목록은 50개까지라, 다 찬 뒤에는 하나가 쌓이고 끝나도 수가 처음과 같다 */
export function getBundleSignature(data: RecentAiJobs | null, bundleId: number, kind: AiJobKind): string {
  const sum: AiJobCounts = { queued: 0, running: 0, done: 0, failed: 0, stale: 0, cancelled: 0 };
  const ahead: number[] = [];
  let lastFinished = "";
  for (const request of data?.requests ?? []) {
    if (request.bundle_id !== bundleId || request.kind !== kind) continue;
    if (kind === "change_summary" && request.ahead !== null) ahead.push(request.ahead);
    if (kind === "change_summary" && request.finished_at !== null && request.finished_at > lastFinished) lastFinished = request.finished_at;
    for (const key of Object.keys(sum) as (keyof AiJobCounts)[]) sum[key] += request.jobs[key];
  }
  const finished = `${sum.done}:${sum.failed}:${sum.stale}:${sum.cancelled}`;
  return [kind === "section_rank" ? finished : `${sum.queued}:${sum.running}:${finished}`, ...ahead, ...(lastFinished === "" ? [] : [lastFinished])].join("|");
}

/** 목록 한 줄이 여는 곳 - 그 묶음의 배정 화면 */
export function getRequestHref(request: Pick<RecentAiRequest, "bundle_id">): string {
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

const RETRY_SEEN_KEY = "sopa.aiRetrySeen"; // 이 탭에서 다시 하기 창으로 이미 물은 요청 id(JSON 배열)
const RETRY_SEEN_MAX = 50; // 남기는 id 수 - 상단 바 목록(최신 50 요청)보다 많을 까닭이 없다

export function readRetrySeen(): ReadonlySet<string> {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(RETRY_SEEN_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set(); // storage가 막혔거나 깨졌다 - 이 화면에서만 기억한다
  }
}

export function saveRetrySeen(seen: ReadonlySet<string>): void {
  try {
    sessionStorage.setItem(RETRY_SEEN_KEY, JSON.stringify([...seen].slice(-RETRY_SEEN_MAX)));
  } catch {
    // storage가 막혔다 - 이 화면에서만 기억한다
  }
}

const RETRY_OFFER_MS = 10 * 60 * 1000; // 이만큼 안에 끝난 실패만 다시 하기 창으로 묻는다 - 새로 연 탭이 몇 시간 전 실패로 창을 띄우지 않게(목록 줄의 단추는 그대로)

const RETRY_ANSWERED_KEY = "sopa.aiRetryAnswered"; // 이 탭에서 다시 하기 창에 답한 기능 · 모델과 그때(JSON 배열)
/** 답한 기능 · 모델의 새 실패를 저절로 묻지 않는 시간(ms) - 모델이 한동안 답하지 않을 때 Cancel 뒤에도 실패마다 창이 다시 뜨지 않게(목록 줄의 단추는 그대로 연다) */
export const RETRY_ANSWERED_MS = 10 * 60 * 1000;

/** 다시 하기 창에 답한 것 - at은 그때 받은 목록의 서버 시각(ms, server_time). 탭 시계 대신 서버 시각끼리 견준다 */
export interface RetryAnswer {
  kind: string;
  model: string;
  at: number;
}

function isRetryAnswer(item: unknown): item is RetryAnswer {
  if (typeof item !== "object" || item === null || !("kind" in item) || !("model" in item) || !("at" in item)) return false;
  return typeof item.kind === "string" && typeof item.model === "string" && typeof item.at === "number" && Number.isFinite(item.at);
}

export function readRetryAnswers(): RetryAnswer[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(RETRY_ANSWERED_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isRetryAnswer) : [];
  } catch {
    return []; // storage가 막혔거나 깨졌다 - 이 화면에서만 기억한다
  }
}

export function saveRetryAnswers(answers: readonly RetryAnswer[]): void {
  try {
    sessionStorage.setItem(RETRY_ANSWERED_KEY, JSON.stringify(answers));
  } catch {
    // storage가 막혔다 - 이 화면에서만 기억한다
  }
}

/** 답을 하나 더한다 - 같은 기능 · 모델의 앞선 답은 새 때로 바꾸고, 시간이 지난 답은 버린다. 서버 시각을 모르면(NaN) 그대로 */
export function addRetryAnswer(answers: readonly RetryAnswer[], request: Pick<RecentAiRequest, "kind" | "model">, at: number): RetryAnswer[] {
  if (!Number.isFinite(at)) return [...answers];
  const kept = answers.filter((item) => at - item.at < RETRY_ANSWERED_MS && !(item.kind === request.kind && item.model === request.model));
  return [...kept, { kind: request.kind, model: request.model, at }];
}

/** 이 기능 · 모델에 RETRY_ANSWERED_MS 안에 답했는가 - now는 목록의 서버 시각(ms) */
export function isRetryAnswered(answers: readonly RetryAnswer[], request: Pick<RecentAiRequest, "kind" | "model">, now: number): boolean {
  return answers.some((item) => item.kind === request.kind && item.model === request.model && now - item.at < RETRY_ANSWERED_MS);
}

/** 이 탭에서 아직 묻지 않은 다시 하기 - 서버가 retryable이라 한(내 요청 · 도는 것 없음 · 다른 모델로 해 볼 만한 실패) 것 가운데 최신 하나.
 *  사람이 청하지 않은 미리 돌리기(background), 오래전에 끝난 것, 이 탭에서 방금 답한 기능 · 모델의 실패(answers)는 창으로 묻지 않는다 */
export function findNewRetryable(data: RecentAiJobs | null, seen: ReadonlySet<string>, answers: readonly RetryAnswer[] = []): RecentAiRequest | null {
  if (data === null) return null;
  const serverNow = Date.parse(data.server_time);
  return (
    data.requests.find(
      (request) =>
        request.retryable &&
        request.requested_by_me &&
        !request.background &&
        !seen.has(request.request_id) &&
        request.finished_at !== null &&
        serverNow - Date.parse(request.finished_at) <= RETRY_OFFER_MS &&
        !isRetryAnswered(answers, request, serverNow),
    ) ?? null
  );
}

/** 한 번의 답으로 함께 닫을 실패 - 같은 기능 · 같은 모델의 다시 할 만한 내 실패(서버가 한동안 답하지 않으면 요청마다 창이 줄줄이 뜨지 않게). 그 요청 자신이 먼저 */
export function listRetrySiblings(data: RecentAiJobs | null, request: RecentAiRequest): string[] {
  const ids = (data?.requests ?? [])
    .filter((item) => item.retryable && item.requested_by_me && !item.background && item.kind === request.kind && item.model === request.model)
    .map((item) => item.request_id);
  return ids.includes(request.request_id) ? ids : [request.request_id, ...ids];
}
