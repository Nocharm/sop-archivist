// 카드의 AI 제안 훅 - 청한 답은 청한 뒤의 첫 읽기까지만 그린다. 그 뒤로 옛 "줄 섬" 답이 되살아나 다 쓴 제안을 덮으면 번호 글쇠가 다른 글을 넣는다.
import { act, createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SummaryState } from "./api-assign";
import { useSummaryAi, type SummaryAi } from "./use-summary-ai";

const api = vi.hoisted(() => ({ getSummaryState: vi.fn(), requestSummary: vi.fn() }));
const jobs = vi.hoisted(() => ({ signature: "0" }));
vi.mock("./api-assign", async (load) => ({ ...(await load<typeof import("./api-assign")>()), ...api }));
vi.mock("./use-ai-jobs", () => ({ pokeAiJobs: vi.fn(), useAiBundleSignature: () => jobs.signature }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const makeState = (state: SummaryState["state"]): SummaryState => ({ state, ahead: null, error: "", suggestion: null });
const box: { ai: SummaryAi | null } = { ai: null };

function Harness() {
  const ai = useSummaryAi(1, 7, 1);
  useEffect(() => {
    box.ai = ai;
  });
  return null;
}

describe("useSummaryAi", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jobs.signature = "0";
  });

  it("shows the answer to the request only until the next read, also while a later read is on its way", async () => {
    api.getSummaryState.mockResolvedValueOnce(makeState("none"));
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Harness)));

    // 청한다 - 다시 읽는 동안은 청한 답
    let answer: (state: SummaryState) => void = () => undefined;
    api.requestSummary.mockResolvedValue(makeState("queued"));
    api.getSummaryState.mockReturnValueOnce(new Promise((done) => (answer = done)));
    await act(async () => box.ai?.start(7, { force: false }));
    expect(box.ai?.state?.state).toBe("queued");
    await act(async () => answer(makeState("done")));
    expect(box.ai?.state?.state).toBe("done");

    // 다른 작업이 지문을 움직여 다시 읽는 동안에도 다 쓴 제안이 그대로다
    api.getSummaryState.mockReturnValueOnce(new Promise(() => undefined));
    jobs.signature = "1";
    await act(async () => root.render(createElement(Harness)));
    expect(box.ai?.state?.state).toBe("done");
    act(() => root.unmount());
  });
});
