// 줄을 고른 추천 훅 - 줄 고름이 바뀌면 새로 묻고, AI 순위가 기다리는 중에 상단 바 지문이 바뀔 때만 한 바퀴 더 묻는다(새 타이머 없이).
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Recommendations } from "./api-assign";
import { useLineRecommendations, type LinePick, type LineRecommendationsState } from "./use-line-recommendations";

vi.mock("./api-assign", () => ({ getRecommendations: vi.fn() }));
// 상단 바 폴러는 켜지 않는다 - 지문(signature)을 시험이 직접 바꾼다
const jobs = vi.hoisted(() => ({ signature: "s0", poke: vi.fn() }));
vi.mock("./use-ai-jobs", () => ({ useAiBundleSignature: () => jobs.signature, pokeAiJobs: jobs.poke }));

const api = await import("./api-assign");
const getRecommendations = vi.mocked(api.getRecommendations);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Props {
  pick: LinePick | null;
  tobeDocIds?: readonly string[];
  revision?: number;
  model?: string;
}

/** 요청한 줄을 그대로 돌려주는 응답 - 후보 id가 줄 id라 어느 줄의 답인지 읽힌다 */
function answerFor(state: Recommendations["ai"]["state"], aiPending = false) {
  return async (_bundleId: number, body: { line_pick?: { paragraph_id: number; line_ids: number[] } }): Promise<Recommendations> => {
    const pick = body.line_pick;
    if (pick === undefined) throw new Error("line_pick missing");
    return {
      items: [{ paragraph_id: pick.paragraph_id, line_ids: pick.line_ids, candidates: [{ paragraph_id: pick.line_ids[0], basis: ["text"] }], deleted_hint: false, ai_pending: aiPending, ai_model: "", ai_switched_from: "" }],
      axis_relaxed: false,
      ai: { state },
    };
  };
}

let unmount: (() => void) | null = null;

function renderHook(first: Props) {
  const ref: { current: LineRecommendationsState | null } = { current: null };
  function Probe(props: Props) {
    ref.current = useLineRecommendations(7, props.pick, props.tobeDocIds ?? [], props.revision ?? 1, props.model);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe, first)));
  unmount = () => act(() => root.unmount());
  return {
    state: () => ref.current as LineRecommendationsState,
    rerender: (next: Props) => act(() => root.render(createElement(Probe, next))),
  };
}

async function flush() {
  await act(async () => {
    for (let n = 0; n < 5; n += 1) await Promise.resolve();
  });
}

const pickOf = (...lineIds: number[]): LinePick => ({ paragraphId: 101, lineIds });
const askedLines = () => getRecommendations.mock.calls.map(([, body]) => body.line_pick?.line_ids);

beforeEach(() => {
  jobs.signature = "s0";
});

afterEach(() => {
  unmount?.();
  unmount = null;
  vi.clearAllMocks();
});

describe("useLineRecommendations", () => {
  it("asks nothing without a line pick and sends the pick, doc filter and model when there is one", async () => {
    getRecommendations.mockImplementation(answerFor("off"));
    const hook = renderHook({ pick: null });
    await flush();
    expect(getRecommendations).not.toHaveBeenCalled();
    expect(hook.state().candidates).toBeUndefined();

    hook.rerender({ pick: pickOf(1011), tobeDocIds: ["50"], model: "glm" });
    await flush();

    expect(getRecommendations.mock.calls[0][1]).toEqual({ paragraph_ids: [], tobe_doc_ids: [50], line_pick: { paragraph_id: 101, line_ids: [1011] }, model: "glm" });
    expect(hook.state().candidates).toEqual([{ paragraph_id: 1011, basis: ["text"] }]);
    expect(hook.state().aiState).toBe("off");
  });

  it("asks again when the line pick changes, and a pick it already answered comes back without a new request", async () => {
    getRecommendations.mockImplementation(answerFor("off"));
    const hook = renderHook({ pick: pickOf(1011) });
    await flush();

    hook.rerender({ pick: pickOf(1012) });
    await flush();
    expect(hook.state().candidates?.[0].paragraph_id).toBe(1012);
    hook.rerender({ pick: pickOf(1011) });
    await flush();

    // 앞 답은 남아 있어 돌아오면 바로 보인다 - 요청은 줄 고름마다 한 번씩만
    expect(askedLines()).toEqual([[1011], [1012]]);
    expect(hook.state().candidates?.[0].paragraph_id).toBe(1011);
  });

  it("asks again when a line is added to the pick", async () => {
    getRecommendations.mockImplementation(answerFor("off"));
    const hook = renderHook({ pick: pickOf(1011) });
    await flush();

    hook.rerender({ pick: pickOf(1011, 1012) });
    await flush();

    expect(askedLines()).toEqual([[1011], [1011, 1012]]);
  });

  it("asks one more round when the top bar signature changes while the AI rank is pending, and pokes the job list", async () => {
    getRecommendations.mockImplementation(answerFor("pending", true));
    const hook = renderHook({ pick: pickOf(1011) });
    await flush();
    expect(jobs.poke).toHaveBeenCalledTimes(1); // 이 요청이 작업을 쌓았을 수 있다 - 목록을 바로 다시 묻는다
    expect(hook.state()).toMatchObject({ aiState: "pending", aiPending: true });

    jobs.signature = "s1";
    hook.rerender({ pick: pickOf(1011) });
    await flush();

    expect(getRecommendations).toHaveBeenCalledTimes(2);
  });

  it("does not ask again when the signature changes after the AI rank is ready or off", async () => {
    getRecommendations.mockImplementation(answerFor("ready"));
    const hook = renderHook({ pick: pickOf(1011) });
    await flush();

    jobs.signature = "s1";
    hook.rerender({ pick: pickOf(1011) });
    await flush();

    expect(getRecommendations).toHaveBeenCalledTimes(1);
    expect(jobs.poke).not.toHaveBeenCalled();
  });

  it("counts a new round at every signature change, so an older round key is never reused", async () => {
    getRecommendations.mockImplementation(answerFor("pending", true));
    const hook = renderHook({ pick: pickOf(1011) });
    await flush();
    jobs.signature = "s1";
    hook.rerender({ pick: pickOf(1011) });
    await flush();
    jobs.signature = "s2";
    hook.rerender({ pick: pickOf(1011) });
    await flush();

    // 지문이 바뀔 때마다 새 바퀴 - 지나간 바퀴의 캐시로 돌아가 낡은 순위를 보이지 않는다
    expect(getRecommendations).toHaveBeenCalledTimes(3);
  });

  it("shows the failure and keeps no candidates when the request fails", async () => {
    getRecommendations.mockRejectedValue(new Error("boom"));
    const hook = renderHook({ pick: pickOf(1011) });
    await flush();

    expect(hook.state().failed).toBe(true);
    expect(hook.state().candidates).toBeUndefined();
  });
});
