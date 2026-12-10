// Preview To-be 판의 못 찾음 흐름 - 짚은 To-be 문단의 자리가 그린 원본에 없으면 문서 맨 위로 가고 판 머리에 흐리게 알린다(U7).
// 그리개는 가짜로(그렸다고만 한다) - 원본 부품 · 따라가기 훅은 진짜다
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TobePreviewPane } from "@/components/assign/tobe-preview-pane";
import { LangProvider } from "@/lib/i18n";
import type { PlaceMark } from "@/lib/original-place-model";
import { makeDocument, makeLine } from "@/lib/paragraph-test-data";

// 2.1(문단 2, 줄 20)만 원본에 표지가 있다 - Chapter 3(문단 4, 줄 40)은 자리를 못 찾은 문단. 줄 41은 표 줄(그림 · 표 줄 짚기, 사용자 요청 2026-12-06)
const MARKS = new Map<number, PlaceMark[]>([[20, [{ id: "sopa_0", paint: "p", exact: true }]], [41, [{ id: "sopa_9", paint: "table", exact: true }]]]);
vi.mock("@/lib/use-original-render", () => ({
  useOriginalRender: (docId: number) => ({ state: "ready", host: useRef<HTMLDivElement | null>(null), marks: MARKS, pageCount: 0, unnumbered: 0, renderedDocId: docId, drawn: 1, error: null, retry: () => undefined }),
}));
const BASE = makeDocument(50, "tobe", "WI-QA-0201", [{ id: 2, level: 2, label: "2.1", lines: [20] }, { id: 4, level: 1, label: "Chapter 3", lines: [40] }]);
const DOC = {
  ...BASE,
  lines: [
    makeLine(20, 2, { is_head: true, xml_path: "document/body/p[3]" }),
    makeLine(40, 4, { is_head: true, xml_path: "document/body/p[9]" }),
    makeLine(41, 4, { kind: "table", text: "", xml_path: "document/body/tbl[2]" }),
  ],
};

let root: Root;
let host: HTMLElement;
const scrolled = new WeakMap<Element, number>();
const scrollTop = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

function show(paragraphId: number, jump?: { path: string; seq: number }) {
  const target = { paragraphId, documentLabel: "WI-QA-0201", paragraphLabel: paragraphId === 2 ? "2.1" : "Chapter 3", isSent: paragraphId === 2 };
  const leadId = paragraphId * 10;
  const paint = { documentId: 50, document: DOC, leadId, strongIds: [20], softIds: paragraphId === 2 ? [] : [leadId], jump };
  return act(async () => {
    root.render(createElement(LangProvider, null, createElement(TobePreviewPane, { target, paint, fromKey: "7.1", repeating: false, isSingle: false, onToggle: () => undefined })));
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

describe("the To-be pane when the paragraph is not in the original", () => {
  it("goes to the top of the document and says so quietly in the pane head", async () => {
    await show(4);

    const scroller = host.querySelector<HTMLElement>(".ov-scroll");
    expect(scroller?.scrollTop).toBe(0);
    expect(find("assign-preview-tobe-original")?.dataset.missed).toBe("");
    expect(find("assign-preview-tobe-note")?.textContent).toBe("Section not found in the original");
    expect(find("assign-preview-tobe-point")?.textContent).toBe("Chapter 3 ← 7.1"); // 짚은 번호는 그대로
    expect(find("assign-preview-tobe-original-missed")).toBeNull(); // 칸 위 알림 줄 대신 머리에만
  });

  it("shows no note when the paragraph was found", async () => {
    await show(2);

    expect(find("assign-preview-tobe-original")?.dataset.missed).toBeUndefined();
    expect(find("assign-preview-tobe-note")).toBeNull();
  });
});

describe("the To-be pane when a figure or table line was pressed", () => {
  it("goes to the line's place instead of the paragraph, and back to the paragraph for a path it never planted", async () => {
    // 문단(Chapter 3)은 원본에 없지만 누른 표 줄의 자리는 있다 - 짚기가 문단보다 먼저
    await show(4, { path: "document/body/tbl[2]", seq: 1 });
    expect(find("assign-preview-tobe-original")?.dataset.missed).toBeUndefined();

    await show(4, { path: "document/body/tbl[99]", seq: 2 });
    expect(find("assign-preview-tobe-original")?.dataset.missed).toBe("");
  });
});
