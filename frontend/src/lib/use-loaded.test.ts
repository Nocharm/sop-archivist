// 불러오기 훅 - 다시 불러오다 실패해도 이전 데이터를 지우지 않고 오류만 알린다(화면이 통째로 오류 문구로 바뀌지 않게).
import { act, createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import { useDelayedFlag } from "./use-delayed-flag";
import { useLoaded, type Loaded } from "./use-loaded";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const box: { loaded: Loaded<string> | null } = { loaded: null };
let answers: Array<() => Promise<string>> = [];

function Harness() {
  const loaded = useLoaded(() => (answers.shift() ?? (() => Promise.resolve("?")))(), "k");
  useEffect(() => {
    box.loaded = loaded;
  });
  return null;
}

describe("useLoaded", () => {
  it("keeps the last data when a reload fails and reports the error", async () => {
    answers = [() => Promise.resolve("first"), () => Promise.reject(new Error("offline"))];
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Harness)));
    expect(box.loaded?.data).toBe("first");
    await act(async () => box.loaded?.reload());
    expect(box.loaded?.data).toBe("first");
    expect(box.loaded?.error).toBeInstanceOf(Error);
    act(() => root.unmount());
  });
});

// Space 미리보기(F12-R3 · R4)가 쓰는 넓힌 꼴 - 열쇠별 캐시, 열쇠가 바뀌면 진행 중 받기 취소, null 열쇠는 받지 않음, 머문 뒤에만 받기
interface Call {
  key: string;
  signal: AbortSignal;
  resolve: (value: string) => void;
}

const cached: { loaded: Loaded<string> | null } = { loaded: null };
let calls: Call[] = [];

function CachedHarness({ inputKey, dwellMs }: { inputKey: string | null; dwellMs?: number }) {
  const dwelled = useDelayedFlag(inputKey !== null, dwellMs ?? 0, inputKey ?? "");
  const key = dwellMs === undefined || dwelled ? inputKey : null;
  const loaded = useLoaded(
    (signal) =>
      new Promise<string>((resolve) => {
        calls.push({ key: key ?? "", signal, resolve });
      }),
    key,
    { cacheSize: 4 },
  );
  useEffect(() => {
    cached.loaded = loaded;
  });
  return null;
}

describe("useLoaded with a cache", () => {
  it("does not fetch a key it already has and shows it at once", async () => {
    calls = [];
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc1:r1" })));
    await act(async () => calls[0].resolve("sheet 1"));
    await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc2:r1" })));
    await act(async () => calls[1].resolve("sheet 2"));

    await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc1:r1" })));

    expect(calls.map((call) => call.key)).toEqual(["doc1:r1", "doc2:r1"]);
    expect(cached.loaded?.data).toBe("sheet 1");
    expect(cached.loaded?.isLoading).toBe(false);
    act(() => root.unmount());
  });

  it("fetches again when the reload key changes and never answers with the old one", async () => {
    calls = [];
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc1:r1" })));
    await act(async () => calls[0].resolve("before save"));

    await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc1:r2" })));

    expect(calls.map((call) => call.key)).toEqual(["doc1:r1", "doc1:r2"]);
    expect(cached.loaded?.isLoading).toBe(true);
    await act(async () => calls[1].resolve("after save"));
    expect(cached.loaded?.data).toBe("after save");
    act(() => root.unmount());
  });

  it("cancels the running fetch when the key changes - one at a time, and a late answer is dropped", async () => {
    calls = [];
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc1:r1" })));
    await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc2:r1" })));

    expect(calls.map((call) => [call.key, call.signal.aborted])).toEqual([["doc1:r1", true], ["doc2:r1", false]]);
    await act(async () => calls[0].resolve("late doc1"));
    expect(cached.loaded?.data).toBeNull();
    await act(async () => calls[1].resolve("doc2"));
    expect(cached.loaded?.data).toBe("doc2");

    await act(async () => root.render(createElement(CachedHarness, { inputKey: null })));
    expect(calls).toHaveLength(2); // 열쇠가 없으면 받지 않고, 받은 것은 남긴다
    expect(cached.loaded?.data).toBe("doc2");
    act(() => root.unmount());
  });

  it("waits for the dwell and does not fetch a pick left before it", async () => {
    vi.useFakeTimers();
    try {
      calls = [];
      const root = createRoot(document.createElement("div"));
      await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc1:r1", dwellMs: 300 })));
      await act(async () => vi.advanceTimersByTime(200));
      await act(async () => root.render(createElement(CachedHarness, { inputKey: "doc2:r1", dwellMs: 300 })));
      await act(async () => vi.advanceTimersByTime(200));
      expect(calls).toEqual([]);

      await act(async () => vi.advanceTimersByTime(100));

      expect(calls.map((call) => call.key)).toEqual(["doc2:r1"]);
      act(() => root.unmount());
    } finally {
      vi.useRealTimers();
    }
  });
});
