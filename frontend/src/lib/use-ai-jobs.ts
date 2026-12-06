// 최근 AI 작업을 앱 전체가 함께 쓰는 저장소와 훅 - 상단 바가 로그인한 동안 켜 둔 폴러 하나가 /ai/jobs/recent를 묻고, 상단 바 표시와
// 화면(배정 화면 추천 칸)이 같은 답을 읽는다. 무엇인가 돌면 3초, 조용하면 30초마다 묻는다. 실패하면 간격을 늘려 다시 묻고(멈추지 않는다),
// 401 · 403만 다음 요청(poke)이나 다시 켤 때까지 쉰다. 화면은 타이머를 두지 않고 useAiBundleSignature가 바뀔 때 다시 묻는다(N12-R6).
// 옛 v1 ai-jobs-store · use-ai-jobs(git show v1-final:frontend/src/lib/…)를 v2 API에 맞춰 한 파일로 옮겼다.
"use client";

import { useEffect, useSyncExternalStore } from "react";

import { ApiError } from "./api";
import { getRecentAiJobs, type RecentAiJobs } from "./api-ai";
import { getBundleSignature, getKindSignature, getNextPollMs, getRetryMs } from "./ai-jobs-model";

export interface AiJobsSnapshot {
  data: RecentAiJobs | null;
  /** 마지막 묻기의 실패, 성공하면 null */
  error: unknown;
  /** data를 받은 때의 클라이언트 시각(ms) */
  receivedAt: number;
}

const EMPTY: AiJobsSnapshot = { data: null, error: null, receivedAt: 0 };
let snapshot: AiJobsSnapshot = EMPTY;
// 실패를 이미 본(목록을 연) 요청 - 이번 창에서만 기억한다
let seen: ReadonlySet<string> = new Set();
// 폴러를 켠 사용자 - 바뀌면 앞 사용자의 목록을 잊는다
let owner: string | null = null;
const listeners = new Set<() => void>();

// 폴러 - 켜 둔 곳 수, 다음 묻기 타이머, 도는 요청, 실패 횟수, 세대(비운 뒤 늦게 온 답을 버린다)
let holders = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let inflight = false;
let again = false;
let failures = 0;
let generation = 0;

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function schedule(ms: number): void {
  clearTimeout(timer);
  if (holders > 0) timer = setTimeout(() => void poll(), ms);
}

// 다시 물어도 같은 답인 거절(로그인 만료 · 퇴직 계정) - 몰아 묻지 않고 다음 poke까지 쉰다
function isRefusal(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

async function poll(): Promise<void> {
  if (inflight) {
    again = true;
    return;
  }
  inflight = true;
  clearTimeout(timer);
  const mine = generation;
  try {
    const data = await getRecentAiJobs();
    if (mine !== generation) return;
    failures = 0;
    snapshot = { data, error: null, receivedAt: Date.now() };
    emit();
    schedule(getNextPollMs(data));
  } catch (err) {
    if (mine !== generation) return;
    failures += 1;
    snapshot = { ...snapshot, error: err };
    emit();
    if (!isRefusal(err)) schedule(getRetryMs(failures));
  } finally {
    if (mine === generation) {
      inflight = false;
      if (again) {
        again = false;
        void poll();
      }
    }
  }
}

function handleVisible(): void {
  if (document.visibilityState === "visible") void poll();
}

function resetStore(): void {
  generation += 1;
  inflight = false;
  again = false;
  failures = 0;
  snapshot = EMPTY;
  seen = new Set();
  emit();
}

/** 폴러를 켠다 - 돌려준 함수로 끈다. 사용자가 바뀌면 앞 사용자의 목록(묶음 제목 포함)을 먼저 잊는다 */
function startAiJobsPolling(loginId: string): () => void {
  if (owner !== loginId) {
    owner = loginId;
    resetStore();
  }
  holders += 1;
  if (holders === 1) {
    document.addEventListener("visibilitychange", handleVisible);
    void poll();
  }
  return () => {
    holders -= 1;
    if (holders > 0) return;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", handleVisible);
  };
}

/** 상단 바가 로그인한 동안 폴러를 켜 둔다 - loginId가 null이면(직원 행이 없는 첫 로그인 등) 켜지 않는다 */
export function useAiJobsPolling(loginId: string | null): void {
  useEffect(() => (loginId === null ? undefined : startAiJobsPolling(loginId)), [loginId]);
}

/** 지금 다시 묻는다 - 화면이 작업을 쌓은 직후에 불러 새 작업이 바로 보이게 한다 */
export function pokeAiJobs(): void {
  if (holders > 0) void poll();
}

export function useAiJobsSnapshot(): AiJobsSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}

/** 한 묶음의 작업 지문(ai-jobs-model getBundleSignature) - 작업이 쌓이거나 끝날 때만 바뀐다. 폴러가 꺼져 있으면 늘 같은 값 */
export function useAiBundleSignature(bundleId: number): string {
  return useSyncExternalStore(subscribe, () => getBundleSignature(snapshot.data, bundleId), () => "");
}

/** 한 작업 종류의 지문(ai-jobs-model getKindSignature) - 추천 점검 화면이 rank_eval 덩이가 끝날 때 다시 묻는다. 폴러가 꺼져 있으면 늘 같은 값 */
export function useAiKindSignature(kind: string): string {
  return useSyncExternalStore(subscribe, () => getKindSignature(snapshot.data, kind), () => "");
}

export function useSeenFailures(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => seen, () => seen);
}

/** 목록을 열어 본 실패 요청 - 배지에서 뺀다 */
export function markFailuresSeen(requestIds: readonly string[]): void {
  const fresh = requestIds.filter((id) => !seen.has(id));
  if (fresh.length === 0) return;
  seen = new Set([...seen, ...fresh]);
  emit();
}
