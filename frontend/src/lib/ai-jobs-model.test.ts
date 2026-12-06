import { describe, expect, it } from "vitest";

import type { RecentAiJobs, RecentAiRequest } from "./api-ai";
import {
  AI_ACTIVE_POLL_MS,
  AI_IDLE_POLL_MS,
  AI_RETRY_MAX_MS,
  getBundleSignature,
  getKindSignature,
  getNextPollMs,
  getRequestHref,
  getRequestOutcome,
  getRetryMs,
  getTopError,
  groupRequestsByBundle,
  summarizeAiJobs,
} from "./ai-jobs-model";

const NONE = { queued: 0, running: 0, done: 0, failed: 0, stale: 0, cancelled: 0 };

function request(id: string, bundleId: number, jobs: Partial<typeof NONE>, finished: boolean, errors: Record<string, number> = {}): RecentAiRequest {
  const counts = { ...NONE, ...jobs };
  return {
    request_id: id, bundle_id: bundleId, bundle_code: `BND-000${bundleId}`, bundle_title: "SYNTHETIC", kind: "section_rank", bundles: 1,
    total: Object.values(counts).reduce((sum, n) => sum + n, 0), groups: 10, jobs: counts, error_counts: errors, background: false,
    requested_by_me: true, created_at: "2026-12-04T09:00:00+09:00", started_at: null, finished_at: finished ? "2026-12-04T09:01:00+09:00" : null,
  };
}

const data = (...requests: RecentAiRequest[]): RecentAiJobs => ({ server_time: "2026-12-04T09:02:00+09:00", requests });

describe("ai jobs model", () => {
  it("names a request by what it most needs to tell", () => {
    expect(getRequestOutcome(request("a", 1, { running: 1, queued: 1 }, false))).toBe("running");
    expect(getRequestOutcome(request("a", 1, { queued: 2 }, false))).toBe("queued");
    expect(getRequestOutcome(request("a", 1, { done: 1, failed: 1 }, true))).toBe("failed");
    expect(getRequestOutcome(request("a", 1, { stale: 1 }, true))).toBe("stale");
    expect(getRequestOutcome(request("a", 1, { done: 1, stale: 1 }, true))).toBe("done"); // 일부만 버려졌으면 끝남
  });

  it("folds into one top bar state and badge", () => {
    const failed = request("f", 1, { failed: 1 }, true);
    expect(summarizeAiJobs(null, null, new Set())).toEqual({ state: "hidden", active: 0, failedUnseen: 0 });
    expect(summarizeAiJobs(data(request("a", 1, { queued: 1 }, false), failed), null, new Set())).toEqual({ state: "active", active: 1, failedUnseen: 1 });
    expect(summarizeAiJobs(data(failed), null, new Set()).state).toBe("failed");
    expect(summarizeAiJobs(data(failed), null, new Set(["f"])).state).toBe("idle"); // 열어 본 실패는 배지에서 빠진다
    expect(summarizeAiJobs(null, new Error("down"), new Set()).state).toBe("error");
  });

  it("asks often while something runs and backs off after failures", () => {
    expect(getNextPollMs(data(request("a", 1, { running: 1 }, false)))).toBe(AI_ACTIVE_POLL_MS);
    expect(getNextPollMs(data(request("a", 1, { done: 1 }, true)))).toBe(AI_IDLE_POLL_MS);
    expect([1, 2, 3, 9].map(getRetryMs)).toEqual([3000, 6000, 12000, AI_RETRY_MAX_MS]);
  });

  it("groups by bundle with running ones first and signs one bundle's counts", () => {
    const list = [request("old", 1, { done: 1 }, true), request("run", 2, { running: 1 }, false), request("two", 1, { queued: 1 }, false)];

    expect(groupRequestsByBundle(list).map((group) => [group.key, group.requests.map((item) => item.request_id)])).toEqual([
      ["bundle-2", ["run"]],
      ["bundle-1", ["two", "old"]],
    ]);
    expect(getBundleSignature(data(...list), 1)).toBe("1:0:1:0:0:0");
    expect(getBundleSignature(null, 1)).toBe("0:0:0:0:0:0");
    expect(getBundleSignature(data(...list, { ...request("eval", 1, { running: 5 }, false), kind: "rank_eval" }), 1)).toBe("1:0:1:0:0:0");
    expect(getTopError(request("e", 1, { failed: 3 }, true, { timeout: 1, invalid_reply: 2 }))).toBe("invalid_reply");
  });

  it("gives a check over several bundles its own line instead of filing it under one bundle", () => {
    const check: RecentAiRequest = { ...request("c", 2, { queued: 40 }, false), kind: "rank_eval", bundles: 3 };
    const single: RecentAiRequest = { ...request("s", 2, { done: 1 }, true), kind: "rank_eval" };

    const groups = groupRequestsByBundle([check, single, request("r", 1, { done: 1 }, true)]);

    expect(groups.map((group) => [group.key, group.bundleCount, group.requests.map((item) => item.request_id)])).toEqual([
      ["bundles-c", 3, ["c"]],
      ["bundle-2", 1, ["s"]],
      ["bundle-1", 1, ["r"]],
    ]);
  });

  it("signs one job kind and sends a recommendation check to the admin tab", () => {
    const check: RecentAiRequest = { ...request("c", 2, { running: 1, done: 2 }, false), kind: "rank_eval" };
    const rank = request("r", 1, { done: 1 }, true);

    expect(getKindSignature(data(check, rank), "rank_eval")).toBe("0:1:2:0:0:0");
    expect(getKindSignature(null, "rank_eval")).toBe("0:0:0:0:0:0");
    expect(getRequestHref(check, true)).toBe("/admin?tab=eval");
    expect(getRequestHref(check, false)).toBeNull();
    expect(getRequestHref(rank, false)).toBe("/bundles/1/assign");
  });
});
