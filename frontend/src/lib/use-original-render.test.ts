import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./api";
import type { OriginalPlace, PlaceMark } from "./original-place-model";
import { forgetOriginal, readRenderView, reduceOriginalRender, useOriginalRender, type OriginalRenderState, type OriginalRenderStatus, type RenderShelf } from "./use-original-render";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 그리개 · 서버는 가짜로 - 표지 · 번호를 언제 · 어떤 값으로 다시 거는지와 다시 그리지 않는지만 본다(그린 결과는 original-render.test.ts).
// 표지 심기(lib/original-place-model)는 진짜다 - 부분 파일이 비어 표지는 못 찾지만(id "") 심은 경로는 기억한다
const fake = vi.hoisted(() => ({
  renders: 0,
  applied: [] as Array<{ numbers: Array<[number, string | null]>; lines: number[] }>,
  file: null as Promise<unknown> | null,
  drawings: null as Promise<unknown> | null,
  filled: [] as number[][],
  released: 0,
}));
vi.mock("@/components/original/original-render", () => ({
  openOriginalRoot: (_host: HTMLElement, kept?: { styles: HTMLElement; body: HTMLElement }) =>
    kept ?? { root: null, styles: document.createElement("div"), body: document.createElement("div") },
  readPartsToMark: async () => ({}),
  renderOriginal: async () => {
    fake.renders += 1;
    return { sections: [], bands: [], pages: 0 };
  },
  stripUnsafeLinks: () => undefined,
  renderMetafiles: async () => ({ drawn: 0, failed: 0 }),
  replaceUnrenderable: () => 0,
  placeDrawingBoxes: (_body: HTMLElement, drawings: Array<{ key: number }>) => drawings.map((drawing) => drawing.key),
  createDrawingFill: () => ({ urls: [], controller: new AbortController() }),
  releaseDrawingFill: () => {
    fake.released += 1;
  },
  fillDrawingImages: async (_body: HTMLElement, _load: unknown, _fill: unknown, labels: { tag: string }) => {
    fake.filled.push([labels.tag === "original.drawing.tag" ? 1 : 0]);
  },
  countUnnumbered: () => 2,
  applyServerNumbers: (_body: HTMLElement, marks: ReadonlyMap<number, unknown>, numbers: ReadonlyMap<number, string | null>) => {
    fake.applied.push({ numbers: [...numbers], lines: [...marks.keys()] });
    return 0;
  },
}));
vi.mock("@/lib/api-documents", () => ({
  fetchDocumentFile: () => fake.file ?? Promise.resolve({ blob: new Blob([]), fileName: "SYNTHETIC.docx" }),
  listDrawings: () => fake.drawings ?? Promise.resolve([]),
  fetchDrawingPng: async () => new Blob([]),
}));
vi.mock("@/lib/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const KEY_A = "10";
const KEY_B = "11";
const marks = new Map<number, PlaceMark[]>([[3, [{ id: "sopa_0", paint: "p", exact: true }]]]);

function renderedA(): OriginalRenderState {
  return reduceOriginalRender(readRenderView(null, KEY_A), { type: "rendered", key: KEY_A, docId: 10, marks, pageCount: 4, unnumbered: 1 });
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

  it("says there is no original when the file was not kept", () => {
    const state = reduceOriginalRender(readRenderView(null, KEY_A), { type: "unavailable", key: KEY_A });
    expect(state.status).toBe("none");
  });

  it("keeps the drawn marks, page count and the count of paragraphs shown without a number", () => {
    expect(renderedA()).toMatchObject({ status: "ready", renderedDocId: 10, pageCount: 4, unnumbered: 1 });
    expect(renderedA().marks.get(3)?.[0].id).toBe("sopa_0");
  });

  it("swaps the marks of a drawn original without leaving ready, and ignores them before it is drawn", () => {
    const next = new Map<number, PlaceMark[]>([[8, marks.get(3) ?? []]]);
    expect(reduceOriginalRender(renderedA(), { type: "marked", key: KEY_A, marks: next, unnumbered: 0 })).toMatchObject({ status: "ready", marks: next, unnumbered: 0, pageCount: 4 });
    const loading = readRenderView(null, KEY_A);
    expect(reduceOriginalRender(loading, { type: "marked", key: KEY_A, marks: next, unnumbered: 0 })).toBe(loading);
  });

  it("counts every drawing, so a second rendered for the same document is a new generation", () => {
    const first = renderedA();
    const again = reduceOriginalRender(first, { type: "rendered", key: KEY_A, docId: 10, marks, pageCount: 4, unnumbered: 1 });
    expect(again.drawn).toBe(first.drawn + 1);
    expect(reduceOriginalRender(again, { type: "marked", key: KEY_A, marks, unnumbered: 0 }).drawn).toBe(again.drawn);
  });

  it("shows an error when drawing throws, and retry loads again", () => {
    const failed = reduceOriginalRender(readRenderView(null, KEY_A), { type: "failed", key: KEY_A, error: new Error("broken") });
    expect(failed.status).toBe("error");
    const retried = reduceOriginalRender(failed, { type: "retry", key: KEY_A });
    expect(retried).toMatchObject({ status: "loading", attempt: 1, error: null });
  });

  it("ignores a result for a document that is no longer shown", () => {
    const onB = readRenderView(renderedA(), KEY_B);
    const late = reduceOriginalRender(onB, { type: "rendered", key: KEY_A, docId: 10, marks, pageCount: 4, unnumbered: 0 });
    expect(late).toBe(onB);
  });
});

describe("original render lines", () => {
  let root: Root | null = null;
  let seen: { state: OriginalRenderStatus; lines: number[]; unnumbered: number; drawn: number } = { state: "loading", lines: [], unnumbered: 0, drawn: 0 };
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    fake.renders = 0;
    fake.applied = [];
    fake.file = null;
    fake.drawings = null;
    fake.filled = [];
    fake.released = 0;
  });

  const NO_PLACES: readonly OriginalPlace[] = [];
  const at = (id: number, n: number): OriginalPlace => ({ id, paths: [`document/body/p[${n}]`] });

  function Probe({ docId, places, numbers, shelf }: { docId: number; places: readonly OriginalPlace[]; numbers: ReadonlyMap<number, string | null>; shelf?: RenderShelf }) {
    const { host, state, marks: drawn, unnumbered, drawn: generation } = useOriginalRender(docId, places, numbers, shelf);
    seen = { state, lines: [...drawn.keys()], unnumbered, drawn: generation };
    return createElement("div", { ref: host });
  }
  const show = (docId: number, numbers: ReadonlyMap<number, string | null>, places: readonly OriginalPlace[] = NO_PLACES, shelf?: RenderShelf) =>
    act(() => {
      if (root === null) root = createRoot(document.createElement("div"));
      root.render(createElement(Probe, { docId, places, numbers, shelf }));
    });
  const close = () => {
    act(() => root?.unmount());
    root = null;
  };
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    });

  it("re-applies only the numbers when they change after drawing, without drawing again", async () => {
    await show(101, new Map([[1, "1"]]));
    await settle();
    expect(fake.renders).toBe(1);
    expect(fake.applied.map((call) => call.numbers)).toEqual([[[1, "1"]]]);
    expect(seen).toMatchObject({ state: "ready", unnumbered: 2 });

    await show(101, new Map([[1, "1"]])); // 새 Map이어도 값이 같으면 그대로
    await settle();
    expect(fake.applied).toHaveLength(1);

    await show(101, new Map([[1, "2"]])); // 열어 둔 채 줄을 손질해 번호가 바뀌었다
    await settle();
    expect(fake.renders).toBe(1);
    expect(fake.applied.at(-1)?.numbers).toEqual([[1, "2"]]);
  });

  it("keeps drawing when the lines change mid-render and applies the latest ones", async () => {
    let release: (value: unknown) => void = () => undefined;
    fake.file = new Promise((resolve) => {
      release = resolve;
    });
    await show(102, new Map());
    await show(102, new Map([[1, "5"]])); // 파일을 받는 사이 줄이 다시 왔다
    release({ blob: new Blob([]), fileName: null });
    await settle();

    expect(fake.renders).toBe(1);
    expect(fake.applied.map((call) => call.numbers)).toEqual([[[1, "5"]]]);
  });

  it("re-applies the current numbers when a kept drawing is attached again", async () => {
    await show(103, new Map([[1, "1"]]));
    await settle();
    act(() => root?.unmount()); // 칸을 닫았다
    root = null;

    await show(103, new Map([[1, "9"]]));
    await settle();

    expect(fake.renders).toBe(1); // 그려 둔 것을 옮겨 붙인다
    expect(fake.applied.at(-1)?.numbers).toEqual([[1, "9"]]);
    expect(seen.state).toBe("ready");
  });

  it("pairs new line ids with the planted marks without drawing again when their places are known", async () => {
    await show(104, new Map(), [at(1, 1), at(2, 2)]);
    await settle();
    expect(seen.lines).toEqual([1, 2]);

    await show(104, new Map(), [at(1, 1), at(7, 2), at(8, 2)]); // 줄 2를 둘로 나눴다 - 같은 문단
    await settle();

    expect(fake.renders).toBe(1);
    expect(seen).toMatchObject({ state: "ready", lines: [1, 7, 8] });
    expect(fake.applied.at(-1)?.lines).toEqual([1, 7, 8]);
  });

  it("draws again when a line shows up at a place that was never planted", async () => {
    await show(105, new Map(), [at(1, 1)]);
    await settle();
    expect(fake.renders).toBe(1);

    await show(105, new Map(), [at(1, 1), at(2, 2)]); // 숨은 줄 보기를 켰다 - 새 문단
    await settle();

    expect(fake.renders).toBe(2);
    expect(seen).toMatchObject({ state: "ready", lines: [1, 2] });
  });

  it("raises the drawing generation when the same document is drawn again", async () => {
    await show(115, new Map(), [at(1, 1)]);
    await settle();
    const before = seen.drawn;

    await show(115, new Map(), [at(1, 1), at(2, 2)]);
    await settle();

    expect(seen.drawn).toBeGreaterThan(before);
  });

  it("reuses a drawing kept with more places for a view that follows nothing", async () => {
    await show(106, new Map([[1, "1"]]), [at(1, 1)]);
    await settle();
    act(() => root?.unmount());
    root = null;

    await show(106, new Map()); // Documents의 창 - 줄 없이 원본만
    await settle();

    expect(fake.renders).toBe(1);
    expect(seen).toMatchObject({ state: "ready", lines: [] });
  });

  // Preview 위아래 - To-be 판이 문서를 여럿 넘겨도 As-is 판의 원본은 남는다(선반이 판마다 따로)
  it("keeps the As-is drawings while the To-be pane goes through five documents", async () => {
    for (const docId of [201, 202]) {
      await show(docId, new Map());
      await settle();
    }
    close();
    const releasedBefore = fake.released;
    for (const docId of [301, 302, 303, 304, 305]) {
      await show(docId, new Map(), NO_PLACES, "tobe");
      await settle();
    }
    expect(fake.released - releasedBefore).toBe(1); // 밀려난 301의 도형 그림 받기 · 주소를 거뒀다
    close();
    expect(fake.renders).toBe(7);

    for (const docId of [201, 202]) {
      await show(docId, new Map());
      await settle();
      expect(seen.state).toBe("ready");
    }
    expect(fake.renders).toBe(7); // As-is 둘은 다시 그리지 않는다
    close();
    await show(301, new Map(), NO_PLACES, "tobe"); // To-be 선반도 넷까지 - 맨 처음 것은 밀려났다
    await settle();
    expect(fake.renders).toBe(8);
  });

  // 고친 파일로 바꾸기 · 되돌리기는 문서 id를 지킨다 - 그려 둔 옛 파일이 다시 붙으면 안 된다
  it("draws the new file on both shelves after the original is forgotten, and keeps the other document", async () => {
    const shelves: RenderShelf[] = ["asis", "tobe"];
    const openAll = async (docId: number) => {
      for (const shelf of shelves) {
        await show(docId, new Map(), NO_PLACES, shelf);
        await settle();
        expect(seen.state).toBe("ready");
        close();
      }
    };
    await openAll(601);
    await openAll(602);
    expect(fake.renders).toBe(4);

    const releasedBefore = fake.released;
    forgetOriginal(601);
    expect(fake.released - releasedBefore).toBe(2); // 도형 그림 받기 · 주소도 거둔다
    await openAll(602);
    expect(fake.renders).toBe(4);
    await openAll(601);
    expect(fake.renders).toBe(6);
  });

  it("fills the shape drawings after drawing, and draws the original without them when their list fails", async () => {
    fake.drawings = Promise.resolve([{ key: 4, xml_path: "document/body/p[1]", index: 0, w: 9525, h: 9525 }]);
    await show(501, new Map());
    await settle();
    expect(seen.state).toBe("ready");
    expect(fake.filled).toEqual([[1]]);

    close();
    fake.drawings = Promise.reject(new ApiError(500, "boom"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await show(502, new Map());
    await settle();
    expect(seen.state).toBe("ready");
    expect(fake.filled).toEqual([[1]]);
    warn.mockRestore();
  });

  it("keeps the document shown longest when it was used again while visible", async () => {
    await show(401, new Map(), [at(1, 1)]);
    await settle();
    for (const docId of [402, 403, 404]) {
      close();
      await show(docId, new Map());
      await settle();
    }
    close();
    await show(401, new Map(), [at(1, 1)]); // 다시 보며 쓴다 - 맨 뒤로
    await settle();
    await show(401, new Map([[1, "3"]]), [at(1, 1)]); // 보는 동안 줄이 바뀌었다 - 그려 둔 것을 다시 쓴다
    await settle();
    close();
    await show(405, new Map()); // 다섯째 - 오래 쓰지 않은 402가 밀려난다
    await settle();
    const before = fake.renders;
    close();
    await show(401, new Map(), [at(1, 1)]);
    await settle();
    expect(fake.renders).toBe(before);
    close();
    await show(402, new Map());
    await settle();
    expect(fake.renders).toBe(before + 1);
  });

  it("says there is no original when the server has no bytes, and shows an error for anything else", async () => {
    fake.file = Promise.reject(new ApiError(404, "file_not_found"));
    await show(107, new Map());
    await settle();
    expect(seen.state).toBe("none");

    act(() => root?.unmount());
    root = null;
    fake.file = Promise.reject(new Error("offline"));
    await show(108, new Map());
    await settle();
    expect(seen.state).toBe("error");
    expect(fake.renders).toBe(0);
  });

  // 원본 칸을 연 채 J/K로 문서 경계를 넘나든다 - host에는 마지막에 그리기 시작한 문서의 뿌리가 붙는다
  it("shows a drawn document again when the cursor comes back before the other one finished drawing", async () => {
    await show(109, new Map());
    await settle();
    expect(seen.state).toBe("ready");

    fake.file = new Promise(() => undefined); // 문서 B의 파일이 아직 오지 않는다
    await show(110, new Map());
    expect(seen.state).toBe("loading");
    await show(109, new Map()); // B를 다 그리기 전에 A로 돌아왔다
    await settle();

    expect(seen.state).toBe("ready");
    expect(fake.renders).toBe(1); // 그려 둔 A를 다시 붙인다
  });

  it("shows a drawn document again when the cursor comes back after the other one failed", async () => {
    await show(111, new Map());
    await settle();

    fake.file = Promise.reject(new Error("offline"));
    await show(112, new Map());
    await settle();
    expect(seen.state).toBe("error");
    await show(111, new Map());
    await settle();

    expect(seen.state).toBe("ready");
  });

  it("says again that there is no original when the cursor comes back to a document without bytes", async () => {
    fake.file = Promise.reject(new ApiError(404, "file_not_found"));
    await show(113, new Map());
    await settle();
    expect(seen.state).toBe("none");

    fake.file = new Promise(() => undefined);
    await show(114, new Map());
    fake.file = Promise.reject(new ApiError(404, "file_not_found"));
    await show(113, new Map());
    await settle();

    expect(seen.state).toBe("none");
  });
});
