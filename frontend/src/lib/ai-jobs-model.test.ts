import { afterEach, describe, expect, it, vi } from "vitest";

import type { RecentAiJobs, RecentAiRequest } from "./api-ai";
import {
  addRetryAnswer,
  isRetryAnswered,
  listRetrySiblings,
  readRetryAnswers,
  RETRY_ANSWERED_MS,
  saveRetryAnswers,
  AI_ACTIVE_POLL_MS,
  AI_IDLE_POLL_MS,
  AI_RETRY_MAX_MS,
  getBundleSignature,
  getNextPollMs,
  getRequestHref,
  getRequestOutcome,
  getRetryMs,
  findNewRetryable,
  getTopError,
  groupRequestsByBundle,
  summarizeAiJobs,
} from "./ai-jobs-model";

const NONE = { queued: 0, running: 0, done: 0, failed: 0, stale: 0, cancelled: 0 };

function request(id: string, bundleId: number, jobs: Partial<typeof NONE>, finished: boolean, errors: Record<string, number> = {}): RecentAiRequest {
  const counts = { ...NONE, ...jobs };
  return {
    request_id: id, bundle_id: bundleId, bundle_code: `BND-000${bundleId}`, bundle_title: "SYNTHETIC", kind: "section_rank", bundles: 1,
    total: Object.values(counts).reduce((sum, n) => sum + n, 0), paragraphs: 10, jobs: counts, error_counts: errors, background: false, ahead: null,
    requested_by_me: true, created_at: "2026-12-04T09:00:00+09:00", started_at: null, finished_at: finished ? "2026-12-04T09:01:00+09:00" : null,
    model: "main::glm", switched_from: "", tried_models: [], retryable: false,
  };
}

const data = (...requests: RecentAiRequest[]): RecentAiJobs => ({ server_time: "2026-12-04T09:02:00+09:00", requests });

describe("listRetrySiblings", () => {
  const failed = (id: string, extra: Partial<RecentAiRequest> = {}): RecentAiRequest => ({ ...request(id, 1, { failed: 1 }, true, { timeout: 1 }), retryable: true, ...extra });

  it("names every offered failure of the same feature on the same model, so one answer covers them all", () => {
    const list = data(failed("a"), failed("b"), failed("other-model", { model: "alt::qwen" }), failed("other-kind", { kind: "change_summary" }), failed("not-mine", { requested_by_me: false }));
    expect(listRetrySiblings(list, failed("a"))).toEqual(["a", "b"]);
    expect(listRetrySiblings(null, failed("a"))).toEqual(["a"]);
  });
});

describe("findNewRetryable", () => {
  const failed = (id: string, extra: Partial<RecentAiRequest> = {}): RecentAiRequest => ({ ...request(id, 1, { failed: 1 }, true, { timeout: 1 }), retryable: true, ...extra });

  it("offers the newest retryable failure of mine not seen in this tab", () => {
    expect(findNewRetryable(data(failed("new"), failed("old")), new Set())?.request_id).toBe("new");
    expect(findNewRetryable(data(failed("new"), failed("old")), new Set(["new"]))?.request_id).toBe("old");
  });

  it("skips what the server says is not retryable, someone else's, background-only and long-finished requests", () => {
    expect(findNewRetryable(data(failed("x", { retryable: false })), new Set())).toBeNull();
    expect(findNewRetryable(data(failed("x", { requested_by_me: false })), new Set())).toBeNull();
    expect(findNewRetryable(data(failed("x", { background: true })), new Set())).toBeNull(); // 사람이 청하지 않은 미리 돌리기
    expect(findNewRetryable(data(failed("x", { finished_at: "2026-12-04T08:40:00+09:00" })), new Set())).toBeNull(); // 22분 전 - 새로 연 탭에 옛 실패를 띄우지 않는다
    expect(findNewRetryable(null, new Set())).toBeNull();
  });

  it("does not ask again for a feature and model answered in this tab until the quiet time passes", () => {
    const now = Date.parse("2026-12-04T09:02:00+09:00");
    const answers = addRetryAnswer([], failed("old"), now - 60_000); // 1분 전에 Cancel
    expect(findNewRetryable(data(failed("new")), new Set(), answers)).toBeNull(); // 같은 기능 · 같은 모델의 새 실패 - 새 id여도 묻지 않는다
    expect(findNewRetryable(data(failed("new", { model: "alt::qwen" })), new Set(), answers)?.request_id).toBe("new"); // 다른 모델
    expect(findNewRetryable(data(failed("new", { kind: "change_summary" })), new Set(), answers)?.request_id).toBe("new"); // 다른 기능
    const longAgo = addRetryAnswer([], failed("old"), now - RETRY_ANSWERED_MS);
    expect(findNewRetryable(data(failed("new")), new Set(), longAgo)?.request_id).toBe("new"); // 10분이 지났다
  });
});

describe("retry answers", () => {
  const pair = { kind: "section_rank" as const, model: "main::glm" };

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it("keeps one answer per feature and model, renews it, and drops expired ones", () => {
    const first = addRetryAnswer([], pair, 1000);
    const renewed = addRetryAnswer(first, pair, 5000);
    expect(renewed).toEqual([{ ...pair, at: 5000 }]);
    const later = addRetryAnswer(renewed, { kind: "change_summary", model: "main::glm" }, 5000 + RETRY_ANSWERED_MS);
    expect(later).toEqual([{ kind: "change_summary", model: "main::glm", at: 5000 + RETRY_ANSWERED_MS }]);
    expect(addRetryAnswer(first, pair, Number.NaN)).toEqual(first); // 서버 시각을 모르면 더하지 않는다
  });

  it("is answered only for the same feature and model within the quiet time", () => {
    const answers = addRetryAnswer([], pair, 1000);
    expect(isRetryAnswered(answers, pair, 1000 + RETRY_ANSWERED_MS - 1)).toBe(true);
    expect(isRetryAnswered(answers, pair, 1000 + RETRY_ANSWERED_MS)).toBe(false);
    expect(isRetryAnswered(answers, { ...pair, model: "alt::qwen" }, 1000)).toBe(false);
  });

  it("round-trips through session storage and survives blocked or broken storage", () => {
    saveRetryAnswers([{ ...pair, at: 1000 }]);
    expect(readRetryAnswers()).toEqual([{ ...pair, at: 1000 }]);
    sessionStorage.setItem("sopa.aiRetryAnswered", '[{"kind":1},{"kind":"k","model":"m","at":2},"x"]');
    expect(readRetryAnswers()).toEqual([{ kind: "k", model: "m", at: 2 }]);
    sessionStorage.setItem("sopa.aiRetryAnswered", "{broken");
    expect(readRetryAnswers()).toEqual([]);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readRetryAnswers()).toEqual([]);
    expect(() => saveRetryAnswers([{ ...pair, at: 1000 }])).not.toThrow();
  });
});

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
    expect(getBundleSignature(data(...list), 1, "section_rank")).toBe("1:0:0:0");
    expect(getBundleSignature(null, 1, "section_rank")).toBe("0:0:0:0");
    expect(getTopError(request("e", 1, { failed: 3 }, true, { timeout: 1, invalid_reply: 2 }))).toBe("invalid_reply");
  });

  it("signs each kind of work on its own: a written Change summary does not ask the suggestions again, and its place in line counts", () => {
    const writing: RecentAiRequest = { ...request("w", 1, { queued: 1 }, false), kind: "change_summary", ahead: 2 };
    const ranked = request("r", 1, { done: 1 }, true);

    expect(getBundleSignature(data(writing, ranked), 1, "section_rank")).toBe("1:0:0:0");
    expect(getBundleSignature(data(writing, ranked), 1, "change_summary")).toBe("1:0:0:0:0:0|2");
    expect(getBundleSignature(data({ ...writing, ahead: 1 }), 1, "change_summary")).toBe("1:0:0:0:0:0|1");
  });

  it("signs the suggestions only when a job finishes: queuing and starting do not ask the 100-paragraph page again", () => {
    const queued = getBundleSignature(data(request("a", 1, { queued: 2 }, false)), 1, "section_rank");
    const started = getBundleSignature(data(request("a", 1, { queued: 1, running: 1 }, false)), 1, "section_rank");
    const finished = getBundleSignature(data(request("a", 1, { running: 1, done: 1 }, false)), 1, "section_rank");

    expect(started).toBe(queued);
    expect(finished).not.toBe(started);
  });

  it("changes when one more Change summary finishes even if the capped list keeps the same counts", () => {
    const done = (id: string, at: string): RecentAiRequest => ({ ...request(id, 1, { done: 1 }, true), kind: "change_summary", finished_at: at });

    const before = getBundleSignature(data(done("a", "2026-12-04T09:01:00+09:00"), done("b", "2026-12-04T09:02:00+09:00")), 1, "change_summary");
    const after = getBundleSignature(data(done("b", "2026-12-04T09:02:00+09:00"), done("c", "2026-12-04T09:03:00+09:00")), 1, "change_summary");

    expect(after).not.toBe(before);
  });

  it("gives a request over several bundles its own line instead of filing it under one bundle", () => {
    const check: RecentAiRequest = { ...request("c", 2, { queued: 40 }, false), bundles: 3 };
    const single: RecentAiRequest = request("s", 2, { done: 1 }, true);

    const groups = groupRequestsByBundle([check, single, request("r", 1, { done: 1 }, true)]);

    expect(groups.map((group) => [group.key, group.bundleCount, group.requests.map((item) => item.request_id)])).toEqual([
      ["bundles-c", 3, ["c"]],
      ["bundle-2", 1, ["s"]],
      ["bundle-1", 1, ["r"]],
    ]);
  });

  it("sends a request to the assign screen of its bundle", () => {
    expect(getRequestHref(request("r", 1, { done: 1 }, true))).toBe("/bundles/1/assign");
  });
});
