/** The practice answers from the recording only: the expected write moves on, anything else is refused, and nothing but the allowed reads (and the person's own notice reads) reaches the server. */

import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch, ApiError, setApiStandIn } from "../api";
import { isChoosable, pickEffectiveModel, readModelChoice } from "../ai-model-choice";
import { createPlayer, isSameWrite, PRACTICE_AI_MODELS, type Recording } from "./player";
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
  sessionStorage.clear();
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
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(post("/bundles/1/mappings/save", { revision: 1, ops: [] })).rejects.toMatchObject({ status: 404 });
    await expect(apiFetch("/me", { method: "DELETE" })).rejects.toMatchObject({ status: 404 });
    await expect(apiFetch(`${base}/not-recorded`)).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(3);
  });

  it("answers the AI model list itself with one model to show and nothing to choose, without the server", async () => {
    // 하나면 칩은 글자다 - 누르기로도 글쇠(Alt+↓)로도 열 목록이 없어 그 사람이 이 탭에 고른 모델을 덮지 못한다
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    setApiStandIn(createPlayer(recording).answer);

    const models = await apiFetch<typeof PRACTICE_AI_MODELS>("/ai/models");

    expect(models).toEqual(PRACTICE_AI_MODELS);
    expect(models.enabled).toBe(true);
    expect(isChoosable(models)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers the top bar's AI job list with nothing, without the server", async () => {
    // 실제 요청이 실패해도 다시 하기 창(연습의 모델 목록을 읽는다)이 연습 위에 뜨지 않게 - 실패는 나간 뒤 묻는다
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    setApiStandIn(createPlayer(recording).answer);

    const jobs = await apiFetch<{ server_time: string; requests: unknown[] }>("/ai/jobs/recent");

    expect(jobs.requests).toEqual([]);
    expect(Number.isNaN(Date.parse(jobs.server_time))).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the practice models without touching the model the person chose in this tab", () => {
    // 칩은 고른 모델이 목록에 없으면 기능의 모델로 보일 뿐 기억을 지우지 않는다 - 연습에 들어갔다 나와도 그 사람의 선택은 그대로다
    sessionStorage.setItem("sopa.aiModel.section_rank", "their-own-model");

    const shown = pickEffectiveModel("section_rank", readModelChoice("section_rank"), PRACTICE_AI_MODELS);

    expect(shown).toBe(PRACTICE_AI_MODELS.features.section_rank);
    expect(sessionStorage.getItem("sopa.aiModel.section_rank")).toBe("their-own-model");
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

  it("lets the top bar's manual chat through — it carries no Bundle data", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    setApiStandIn(createPlayer(recording).answer);
    await apiFetch("/manual/ask", { method: "POST", body: JSON.stringify({ question: "구성원은?" }) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(apiFetch("/manual/ask")).rejects.toMatchObject({ status: 404 }); // 묻기만 - 다른 꼴은 녹화로
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lets files picked in Documents before the practice keep uploading", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    setApiStandIn(createPlayer(recording).answer);
    await apiFetch("/bundles/41/documents/same-number", { method: "POST", body: "{}" });
    await apiFetch("/bundles/41/documents", { method: "POST", body: new FormData() });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers suggestions only for the paragraphs asked about", async () => {
    setApiStandIn(createPlayer(recording).answer);
    const asked = recording.targets.asis_5_2;
    const answer = await post(`${base}/recommendations`, { paragraph_ids: [asked], tobe_doc_ids: [] });
    expect(answer.items).toMatchObject([{ paragraph_id: asked }]);
  });

  it("marks the suggestions as AI-ranked so that the model chip shows, without adding an AI verdict", async () => {
    // 칩은 AI가 켜진 추천에서만 그린다 - 후보 · Deleted? · 낸 모델은 녹화(AI 없음) 그대로다
    setApiStandIn(createPlayer(recording).answer);
    const asked = recording.targets.asis_5_1;

    const answer = await post(`${base}/recommendations`, { paragraph_ids: [asked], tobe_doc_ids: [] });

    expect(answer.ai).toEqual({ state: "ready" });
    expect(answer.items).toMatchObject([{ paragraph_id: asked, deleted_hint: false, ai_pending: false, ai_model: "" }]);
    const candidates = (answer.items as { candidates: { basis: string[] }[] }[])[0].candidates;
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every((candidate) => !candidate.basis.includes("ai"))).toBe(true);
  });

  it("takes any typed text in a field the person writes, but not an empty one", async () => {
    // Batch의 새 Justification - 녹화의 그 쓰기만 to를 비우지 않으면 받는다(다른 쓰기의 같은 이름 칸은 그대로 맞춰 본다)
    const player = createPlayer(recording);
    setApiStandIn(player.answer);
    const state = recording.writes.findIndex((write) => write.free?.includes("to"));
    expect(state).toBeGreaterThan(0);
    player.jumpTo(state);
    const { path, body } = recording.writes[state];

    await expect(post(path, { ...body, to: "  ", revision: recording.revisions[state] })).rejects.toMatchObject({ status: 422 });
    expect(player.readState()).toBe(state);
    await post(path, { ...body, to: "내가 고친 글", revision: recording.revisions[state] });
    expect(player.readState()).toBe(state + 1);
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
  it("frees a typed field only where the write names it", () => {
    expect(isSameWrite({ from: "a", to: "b" }, { from: "a", to: "c" }, new Set(["to"]))).toBe(true);
    expect(isSameWrite({ from: "a", to: "b" }, { from: "a", to: "" }, new Set(["to"]))).toBe(false);
    expect(isSameWrite({ from: "a", to: "b" }, { from: "a", to: "c" })).toBe(false);
    expect(isSameWrite({ from: "a", to: "b" }, { from: "x", to: "c" }, new Set(["to"]))).toBe(false);
  });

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
