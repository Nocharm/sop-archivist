import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlaceMark } from "./original-place-model";
import { readRenderView, reduceOriginalRender, useOriginalRender, type OriginalRenderState } from "./use-original-render";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 그리개 · 서버는 가짜로 - 번호를 언제 · 어떤 값으로 다시 거는지와 다시 그리지 않는지만 본다(그린 결과는 original-render.test.ts)
const fake = vi.hoisted(() => ({
  renders: 0,
  applied: [] as Array<Array<[number, string | null]>>,
  places: null as Promise<unknown> | null,
}));
vi.mock("@/components/assign/original-render", () => ({
  openOriginalRoot: (_host: HTMLElement, kept?: { styles: HTMLElement; body: HTMLElement }) =>
    kept ?? { root: null, styles: document.createElement("div"), body: document.createElement("div") },
  readPartsToMark: async () => ({}),
  renderOriginal: async () => {
    fake.renders += 1;
  },
  stripUnsafeLinks: () => undefined,
  renderMetafiles: async () => ({ drawn: 0, failed: 0 }),
  replaceUnrenderable: () => 0,
  paginateRendered: () => 1,
  applyServerNumbers: (_body: HTMLElement, _marks: unknown, numbers: ReadonlyMap<number, string | null>) => {
    fake.applied.push([...numbers]);
    return 0;
  },
}));
vi.mock("@/lib/api-sop", () => ({
  fetchOriginalPlaces: () => fake.places ?? Promise.resolve({ file_format: "docx", page_basis: null, places: [] }),
}));
vi.mock("@/lib/api-manage", () => ({ downloadDocumentFile: async () => new Blob([]) }));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const KEY_A = "1:10";
const KEY_B = "1:11";
const marks = new Map<number, PlaceMark[]>([[3, [{ id: "sopa_0", paint: "p", exact: true, page: 1 }]]]);

function renderedA(): OriginalRenderState {
  return reduceOriginalRender(readRenderView(null, KEY_A), { type: "rendered", key: KEY_A, docId: 10, marks, pageCount: 4 });
}

describe("original render state", () => {
  it("starts loading for a document it has not drawn", () => {
    expect(readRenderView(null, KEY_A)).toMatchObject({ key: KEY_A, status: "loading", renderedDocId: null, attempt: 0 });
  });

  it("goes back to loading when the document changes", () => {
    const view = readRenderView(renderedA(), KEY_B);
    expect(view).toMatchObject({ key: KEY_B, status: "loading", renderedDocId: null, pageCount: 0 });
    expect(view.marks.size).toBe(0);
  });

  it("shows the pdf notice for a pdf original", () => {
    const state = reduceOriginalRender(readRenderView(null, KEY_A), { type: "unavailable", key: KEY_A, format: "pdf" });
    expect(state.status).toBe("pdf");
  });

  it("keeps the drawn marks and page count", () => {
    expect(renderedA()).toMatchObject({ status: "ready", renderedDocId: 10, pageCount: 4 });
    expect(renderedA().marks.get(3)?.[0].id).toBe("sopa_0");
  });

  it("shows an error when drawing throws, and retry loads again", () => {
    const failed = reduceOriginalRender(readRenderView(null, KEY_A), { type: "failed", key: KEY_A, error: new Error("broken") });
    expect(failed.status).toBe("error");
    const retried = reduceOriginalRender(failed, { type: "retry", key: KEY_A });
    expect(retried).toMatchObject({ status: "loading", attempt: 1, error: null });
  });

  it("ignores a result for a document that is no longer shown", () => {
    const onB = readRenderView(renderedA(), KEY_B);
    const late = reduceOriginalRender(onB, { type: "rendered", key: KEY_A, docId: 10, marks, pageCount: 4 });
    expect(late).toBe(onB);
  });
});

describe("original render numbers", () => {
  let root: Root | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    fake.renders = 0;
    fake.applied = [];
    fake.places = null;
  });

  function Probe({ docId, numbers }: { docId: number; numbers: ReadonlyMap<number, string | null> }) {
    const { host } = useOriginalRender(1, docId, numbers);
    return createElement("div", { ref: host });
  }
  const show = (docId: number, numbers: ReadonlyMap<number, string | null>) =>
    act(() => {
      if (root === null) root = createRoot(document.createElement("div"));
      root.render(createElement(Probe, { docId, numbers }));
    });
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    });

  it("re-applies only the numbers when the number cells change after drawing, without drawing again", async () => {
    await show(101, new Map([[1, "1"]]));
    await settle();
    expect(fake.renders).toBe(1);
    expect(fake.applied).toEqual([[[1, "1"]]]);

    await show(101, new Map([[1, "1"]])); // 새 Map이어도 값이 같으면 그대로
    await settle();
    expect(fake.applied).toHaveLength(1);

    await show(101, new Map([[1, "2"]])); // 열어 둔 채 번호 칸을 고쳤다
    await settle();
    expect(fake.renders).toBe(1);
    expect(fake.applied.at(-1)).toEqual([[1, "2"]]);
  });

  it("keeps drawing when the numbers arrive mid-render and applies the latest ones", async () => {
    let release: (value: unknown) => void = () => undefined;
    fake.places = new Promise((resolve) => {
      release = resolve;
    });
    await show(102, new Map()); // New 보기가 그리기보다 늦게 온다
    await show(102, new Map([[1, "5"]]));
    release({ file_format: "docx", page_basis: null, places: [] });
    await settle();

    expect(fake.renders).toBe(1);
    expect(fake.applied).toEqual([[[1, "5"]]]);
  });

  it("re-applies the current numbers when a kept drawing is attached again", async () => {
    await show(103, new Map([[1, "1"]]));
    await settle();
    act(() => root?.unmount()); // 시트를 닫았다
    root = null;

    await show(103, new Map([[1, "9"]]));
    await settle();

    expect(fake.renders).toBe(1); // 그려 둔 것을 옮겨 붙인다
    expect(fake.applied.at(-1)).toEqual([[1, "9"]]);
  });
});
