// Preview To-be 판의 못 찾음 흐름 - 짚은 섹션의 자리가 그린 원본에 없으면 문서 맨 위로 가고 판 머리에 흐리게 알린다(U7).
// 그리개는 가짜로(그렸다고만 한다) - 원본 부품 · 따라가기 훅은 진짜다
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TobePreviewPane } from "@/components/assign/tobe-preview-pane";
import { LangProvider } from "@/lib/i18n";
import type { PlaceMark } from "@/lib/original-place-model";
import type { TobeOriginalPlaces } from "@/lib/tobe-original-model";

// 2.1(마디 2)만 원본에 표지가 있다 - Chapter 3(마디 4)은 자리를 못 찾은 섹션
const MARKS = new Map<number, PlaceMark[]>([[2, [{ id: "sopa_0", paint: "p", exact: true }]], [-7, [{ id: "sopa_9", paint: "table", exact: true }]]]);
vi.mock("@/lib/use-original-render", () => ({
  useOriginalRender: (docId: number) => ({ state: "ready", host: useRef<HTMLDivElement | null>(null), marks: MARKS, pageCount: 0, unnumbered: 0, renderedDocId: docId, drawn: 1, error: null, retry: () => undefined }),
}));
// -7은 서버가 line_paths로 보낸 표 줄 자리(그림 · 표 줄 짚기, 사용자 요청 2026-12-06)
const PLACES: TobeOriginalPlaces = { places: [{ id: 2, paths: ["document/body/p[3]"] }, { id: 4, paths: ["document/body/p[9]"] }, { id: -7, paths: ["document/body/tbl[2]"] }], numbers: new Map() };
vi.mock("@/lib/use-tobe-places", () => ({ useTobePlaces: () => ({ data: PLACES, failed: false, retry: () => undefined }) }));

let root: Root;
let host: HTMLElement;
const scrolled = new WeakMap<Element, number>();
const scrollTop = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

function show(leadId: number, jump?: { path: string; seq: number }) {
  const target = { nodeId: leadId, documentLabel: "WI-QA-0201", nodeLabel: leadId === 2 ? "2.1" : "Chapter 3", isSent: leadId === 2 };
  return act(async () => {
    root.render(createElement(LangProvider, null, createElement(TobePreviewPane, { target, paint: { documentId: 50, leadId, strongIds: [2], softIds: leadId === 2 ? [] : [leadId], jump }, fromKey: "7.1", repeating: false, isSingle: false, onToggle: () => undefined })));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  // jsdom은 굴림을 기억하지 않는다 - 굴린 값을 남기고, 굴리기 전에는 문서 가운데쯤(300)에 있다고 본다
  Object.defineProperty(Element.prototype, "scrollTop", { configurable: true, get(this: Element) { return scrolled.get(this) ?? 300; }, set(this: Element, value: number) { scrolled.set(this, value); } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  if (scrollTop !== undefined) Object.defineProperty(Element.prototype, "scrollTop", scrollTop);
  vi.unstubAllGlobals();
});

describe("the To-be pane when the section is not in the original", () => {
  it("goes to the top of the document and says so quietly in the pane head", async () => {
    await show(4);

    const scroller = host.querySelector<HTMLElement>(".ov-scroll");
    expect(scroller?.scrollTop).toBe(0);
    expect(find("assign-preview-tobe-original")?.dataset.missed).toBe("");
    expect(find("assign-preview-tobe-note")?.textContent).toBe("Section not found in the original");
    expect(find("assign-preview-tobe-point")?.textContent).toBe("Chapter 3 ← 7.1"); // 짚은 번호는 그대로
    expect(find("assign-preview-tobe-original-missed")).toBeNull(); // 칸 위 알림 줄 대신 머리에만
  });

  it("shows no note when the section was found", async () => {
    await show(2);

    expect(find("assign-preview-tobe-original")?.dataset.missed).toBeUndefined();
    expect(find("assign-preview-tobe-note")).toBeNull();
  });
});

describe("the To-be pane when a figure or table line was pressed", () => {
  it("goes to the line's place instead of the section, and back to the section for a path it never planted", async () => {
    // 섹션(Chapter 3)은 원본에 없지만 누른 표 줄의 자리는 있다 - 짚기가 섹션보다 먼저
    await show(4, { path: "document/body/tbl[2]", seq: 1 });
    expect(find("assign-preview-tobe-original")?.dataset.missed).toBeUndefined();

    await show(4, { path: "document/body/tbl[99]", seq: 2 });
    expect(find("assign-preview-tobe-original")?.dataset.missed).toBe("");
  });
});
