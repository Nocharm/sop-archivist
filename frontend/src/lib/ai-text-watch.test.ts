// 청해 둔 AI 글의 알림 - 창이 닫힌 뒤 다 됐을 때 한 번만 알리고, 보고 있던 창이면 알리지 않는다. 쓰는 중인 창이 있으면 그 위에 다른 창을 열지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { checkAiTexts, clearAiTextWatches, holdAiTextWindow, openAiText, openAiTextLater, registerAiTextOpener, takeAiTextLater, watchAiText, type AiTextPlace } from "./ai-text-watch";
import { ApiError } from "./api";
import type { RecentAiJobs } from "./api-ai";

const api = vi.hoisted(() => ({ getSummaryState: vi.fn() }));
vi.mock("./api-assign", async (load) => ({ ...(await load<typeof import("./api-assign")>()), ...api }));

const PLACE: AiTextPlace = { bundleId: 1, cardId: 7, isAdded: false, from: "7.2 Cleaning", label: "7.2 Cleaning" };
/** done개가 끝난 목록 - 지문만 본다 */
const jobs = (done: number) =>
  ({ server_time: "", requests: [{ bundle_id: 1, kind: "change_summary", ahead: null, finished_at: `t${done}`, jobs: { queued: 0, running: 0, done, failed: 0, stale: 0, cancelled: 0 } }] }) as unknown as RecentAiJobs;
const answer = (state: string) => api.getSummaryState.mockResolvedValue({ state, ahead: null, error: "", suggestion: null });

describe("ai text watch", () => {
  const onReady = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    clearAiTextWatches();
  });

  it("tells once when the texts are done, reading only when the jobs changed", async () => {
    watchAiText(PLACE);
    answer("running");
    await checkAiTexts(jobs(0), onReady);
    await checkAiTexts(jobs(0), onReady);
    expect(api.getSummaryState).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
    answer("done");
    await checkAiTexts(jobs(1), onReady);
    await checkAiTexts(jobs(2), onReady);
    expect(onReady.mock.calls).toEqual([[PLACE]]);
  });

  it("stays quiet while the window shows that card, and keeps a failed one for a retry", async () => {
    const release = holdAiTextWindow(1, [7, 8]);
    watchAiText(PLACE);
    answer("done");
    await checkAiTexts(jobs(1), onReady);
    release();
    expect(onReady).not.toHaveBeenCalled();
    watchAiText(PLACE);
    answer("failed");
    await checkAiTexts(jobs(2), onReady);
    answer("done");
    await checkAiTexts(jobs(3), onReady);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("forgets a card that is gone but asks again after a lost connection", async () => {
    watchAiText(PLACE);
    api.getSummaryState.mockRejectedValueOnce(new ApiError(500, "boom"));
    await checkAiTexts(jobs(1), onReady);
    api.getSummaryState.mockRejectedValueOnce(new ApiError(404, "gone"));
    await checkAiTexts(jobs(1), onReady);
    await checkAiTexts(jobs(2), onReady);
    expect(api.getSummaryState).toHaveBeenCalledTimes(2);
  });

  it("does not open over a window being written in, and what to open later is taken once", async () => {
    const opener = vi.fn(async () => "opened" as const);
    const release = holdAiTextWindow(1, [9]);
    const off = registerAiTextOpener(opener);
    expect(await openAiText(PLACE)).toBe("busy");
    release();
    expect(await openAiText(PLACE)).toBe("opened");
    off();
    expect(await openAiText(PLACE)).toBe("none");
    openAiTextLater(PLACE);
    expect([takeAiTextLater(), takeAiTextLater()]).toEqual([PLACE, null]);
  });
});
