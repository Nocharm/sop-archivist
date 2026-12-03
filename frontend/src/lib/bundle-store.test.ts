// 묶음 캐시 - 화면에 들어올 때마다 다시 불러오고, 나중에 시작한 요청(또는 저장 응답)이 먼저 시작한 요청을 이긴다.
import { act, createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Bundle } from "./api-bundles";

const getBundle = vi.fn<(id: number) => Promise<Bundle>>();
vi.mock("./api-bundles", () => ({ getBundle: (id: number) => getBundle(id) }));

const { clearBundleStore, loadBundle, putBundle, readBundleRevision, setBundleRevision, useBundle } = await import("./bundle-store");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeBundle(id: number, title: string, revision: number): Bundle {
  return { id, title, revision } as Bundle;
}

function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const screen: { bundle: Bundle | null } = { bundle: null };

function Screen({ bundleId }: { bundleId: number }) {
  const { bundle } = useBundle(bundleId);
  useEffect(() => {
    screen.bundle = bundle;
  }, [bundle]);
  return null;
}

async function mountScreen(bundleId: number) {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Screen, { bundleId })));
  return root;
}

beforeEach(() => {
  getBundle.mockReset();
  screen.bundle = null;
});

describe("bundle store", () => {
  it("loads again on every screen entry, so a bundle someone else renamed does not stay stale", async () => {
    getBundle.mockResolvedValueOnce(makeBundle(11, "SYNTHETIC renamed", 3));
    const first = await mountScreen(11);
    expect(screen.bundle?.title).toBe("SYNTHETIC renamed");
    act(() => first.unmount());

    getBundle.mockResolvedValueOnce(makeBundle(11, "SYNTHETIC", 4));
    const second = await mountScreen(11);
    expect(getBundle).toHaveBeenCalledTimes(2);
    expect(screen.bundle).toMatchObject({ title: "SYNTHETIC", revision: 4 });
    act(() => second.unmount());
  });

  it("lets a load started after a change win over an older one still in flight", async () => {
    const older = defer<Bundle>();
    const newer = defer<Bundle>();
    getBundle.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const root = await mountScreen(12);
    const after = loadBundle(12);
    await act(async () => {
      newer.resolve(makeBundle(12, "SYNTHETIC", 9));
      await after;
      older.resolve(makeBundle(12, "SYNTHETIC", 8));
      await older.promise;
    });
    expect(getBundle).toHaveBeenCalledTimes(2);
    expect(screen.bundle?.revision).toBe(9);
    act(() => root.unmount());
  });

  it("keeps a saved bundle over an older load that finishes later", async () => {
    const older = defer<Bundle>();
    getBundle.mockReturnValueOnce(older.promise);
    const root = await mountScreen(13);
    await act(async () => {
      putBundle(makeBundle(13, "SYNTHETIC renamed", 6));
      older.resolve(makeBundle(13, "SYNTHETIC", 5));
      await older.promise;
    });
    expect(screen.bundle).toMatchObject({ title: "SYNTHETIC renamed", revision: 6 });
    act(() => root.unmount());
  });

  it("moves only the revision of the cached bundle and drops a load started before", async () => {
    getBundle.mockResolvedValueOnce(makeBundle(15, "SYNTHETIC", 3));
    const root = await mountScreen(15);
    const older = defer<Bundle>();
    getBundle.mockReturnValueOnce(older.promise);
    void loadBundle(15);
    await act(async () => {
      setBundleRevision(15, 4);
      older.resolve(makeBundle(15, "SYNTHETIC renamed", 3));
      await older.promise;
    });
    expect(screen.bundle).toMatchObject({ title: "SYNTHETIC", revision: 4 });
    // 응답 처리가 렌더를 기다리지 않고 지금 revision을 읽는다
    expect(readBundleRevision(15)).toBe(4);
    expect(readBundleRevision(999)).toBeNull();
    act(() => root.unmount());
  });

  it("never lowers the revision when a reload already stored a newer one", async () => {
    getBundle.mockResolvedValueOnce(makeBundle(16, "SYNTHETIC", 3));
    const root = await mountScreen(16);
    getBundle.mockResolvedValueOnce(makeBundle(16, "SYNTHETIC renamed", 7));
    await act(async () => {
      await loadBundle(16);
      // 바깥 다시 읽기(7)보다 늦게 도착한 이 화면 저장 응답(5)
      setBundleRevision(16, 5);
    });
    expect(screen.bundle).toMatchObject({ title: "SYNTHETIC renamed", revision: 7 });
    expect(readBundleRevision(16)).toBe(7);
    act(() => root.unmount());
  });

  it("forgets every bundle on sign-out or user switch, including a load still in flight", async () => {
    const older = defer<Bundle>();
    getBundle.mockReturnValueOnce(older.promise);
    const root = await mountScreen(14);
    await act(async () => {
      clearBundleStore();
      older.resolve(makeBundle(14, "SYNTHETIC", 1));
      await older.promise;
    });
    expect(screen.bundle).toBeNull();
    act(() => root.unmount());
  });
});
