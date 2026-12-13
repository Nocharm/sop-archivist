/** The practice answers from the recording only: the expected write moves on, anything else is refused, and nothing but the allowed reads (and the person's own notice reads) reaches the server. */

import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch, ApiError, setApiStandIn } from "../api";
import { createPlayer, isSameWrite, type Recording } from "./player";
import recorded from "./recording.json";

const recording: Recording = recorded;
const base = `/bundles/${recording.bundleId}`;

function post(path: string, body: unknown): Promise<Record<string, unknown>> {
  return apiFetch(path, { method: "POST", body: JSON.stringify(body) });
}

/** The write the recording waits for, with what the screen adds on its own */
function buildExpected(state: number): unknown {
  return { ...recording.writes[state].body, revision: recording.revisions[state] };
}

afterEach(() => {
  setApiStandIn(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("practice player", () => {
  it("replays every write in order up to the last state", async () => {
    const player = createPlayer(recording);
    setApiStandIn(player.answer);
    for (const [state, write] of recording.writes.entries()) {
      expect(player.readState()).toBe(state);
      const answer = await post(write.path, buildExpected(state));
      expect(answer.revision).toBe(recording.revisions[state + 1]);
      expect((await apiFetch<{ revision: number }>(`${base}/mappings`)).revision).toBe(recording.revisions[state + 1]);
    }
    expect(player.readState()).toBe(recording.reads.length - 1);
  });

  it("refuses a write the scene does not wait for and stays where it was", async () => {
    const player = createPlayer(recording);
    const onWrite = vi.fn();
    player.onWrite(onWrite);
    setApiStandIn(player.answer);
    const other = { revision: 1, ops: [{ op: "set", sources: [{ kind: "paragraph", id: recording.targets.asis_5_1 }], targets: [{ kind: "deleted" }] }] };
    const error = await post(`${base}/mappings/save`, other).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, rule: { code: "practice_only" } });
    expect(player.readState()).toBe(0);
    expect(onWrite).not.toHaveBeenCalled();
  });

  it("never calls the server except for the allowed reads", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    setApiStandIn(createPlayer(recording).answer);
    await apiFetch("/me");
    await apiFetch("/ai/jobs/recent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await expect(post("/bundles/1/mappings/save", { revision: 1, ops: [] })).rejects.toMatchObject({ status: 404 });
    await expect(apiFetch("/me", { method: "DELETE" })).rejects.toMatchObject({ status: 404 });
    await expect(apiFetch(`${base}/not-recorded`)).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledTimes(3);
  });

  it("answers the AI model list itself with AI off, without the server", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    setApiStandIn(createPlayer(recording).answer);

    await expect(apiFetch("/ai/models")).resolves.toEqual({ enabled: false, models: [], features: {} });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lets the top bar's notices and the person's own reads through", async () => {
    // 상단 바는 연습 중에도 눌린다 - 공지 읽음은 연습 자료가 아니라 그 사람의 실제 읽음(빠지면 중요 공지가 다시 저절로 열린다)
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    setApiStandIn(createPlayer(recording).answer);
    await apiFetch("/notices");
    await apiFetch("/notices/3/read", { method: "POST" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await expect(apiFetch("/notices/3", { method: "DELETE" })).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers suggestions only for the paragraphs asked about", async () => {
    setApiStandIn(createPlayer(recording).answer);
    const asked = recording.targets.asis_5_2;
    const answer = await post(`${base}/recommendations`, { paragraph_ids: [asked], tobe_doc_ids: [] });
    expect(answer.items).toMatchObject([{ paragraph_id: asked }]);
  });

  it("reads from the state it jumped to", async () => {
    const player = createPlayer(recording);
    setApiStandIn(player.answer);
    player.jumpTo(4);
    expect((await apiFetch<{ revision: number }>(`${base}/mappings`)).revision).toBe(recording.revisions[4]);
    await post(recording.writes[4].path, buildExpected(4));
    expect(player.readState()).toBe(5);
  });
});

describe("isSameWrite", () => {
  it.each([
    ["a table name the person changed", { objects: [{ side: "asis", name: "표 1" }] }, { objects: [{ side: "asis", name: "온도 표" }] }, true],
    ["how it was sent", { op: "set" }, { op: "set", origin: "recommend", revision: 9 }, true],
    ["an empty extra field", { op: "set" }, { op: "set", justification_extra: "" }, true],
    ["an extra field with text", { op: "set" }, { op: "set", justification_extra: "왜" }, false],
    ["a missing field", { op: "set", lang: "ko" }, { op: "set" }, false],
    ["more items", { ids: [1] }, { ids: [1, 2] }, false],
  ])("%s", (_, expected, sent, isSame) => {
    expect(isSameWrite(expected, sent)).toBe(isSame);
  });
});
