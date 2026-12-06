// To-be Tree가 커서 묶음의 보이기(lib/link-lines.ts planTobeLinks)를 그리는지 - 상관없는 마디는 흐림(D11), 보낸 마디는 막대와 `← 번호`, 추천 마디는 차례.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TobeTree } from "@/components/assign/tobe-tree";
import type { GroupState, TobeDocument, TobeNode } from "@/lib/api-assign";
import { buildNodeIndex, buildTobeLineIndex, buildTobeRows } from "@/lib/assign-model";
import { LangProvider } from "@/lib/i18n";
import { NO_LINKS, buildTobeShown, planTobeLinks, type TobeLinkView } from "@/lib/link-lines";
import { parseSearchQuery } from "@/lib/tree-search";

const node = (id: number, parent_id: number | null, level: TobeNode["level"], label: string): TobeNode => ({
  id, parent_id, path: `p${id}`, level, label, title: `Title ${label}`, title_fallback: false, is_section: level !== "chapter", n_lines: 1, head_text: "",
});
const WI: TobeDocument = { id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI", nodes: [node(1, null, "chapter", "Chapter 1"), node(2, 1, "step", "1.1"), node(3, 1, "step", "1.2"), node(4, null, "chapter", "Chapter 2")] };
const INDEX = buildNodeIndex([WI]);
const ROWS = buildTobeRows([WI], INDEX, { documentIds: null, query: "", closedDocuments: new Set() });
const SHOWN = buildTobeShown(ROWS, false);
const sent = (nodeId: number): GroupState => ({ id: 7, document_id: 1, state: "assigned", targets: [{ kind: "node", node_id: nodeId, via: "group", mapping_id: 1 }], line_targets: null });

let root: Root;
let host: HTMLElement;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const isOff = (nodeId: number) => find(`assign-node-${nodeId}`)?.dataset.off !== undefined;
const noop = () => {};

async function render(links: TobeLinkView, view: Partial<Parameters<typeof TobeTree>[0]> = {}) {
  await act(async () => {
    root.render(
      createElement(
        LangProvider,
        null,
        createElement(TobeTree, {
          rows: ROWS, hasDocuments: true, resetKey: "", counts: new Map<number, number>(), pickedNodeId: null, openNodes: new Set<number>(), fullNodes: new Set<number>(), onShowAllLines: noop, foldedNodes: new Set<number>(), nDocuments: 1, nSections: 4, links,
          onPickNode: noop, onOpenPreview: noop, onJump: noop, onToggleNode: noop, onFoldNode: noop, onToggleDocument: noop,
          ...view,
        }),
      ),
    );
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("TobeTree links", () => {
  it("dims nothing without a cursor group", async () => {
    await render(NO_LINKS);
    expect([1, 2, 3, 4].map(isOff)).toEqual([false, false, false, false]);
    expect(host.querySelector("[data-follow]")).toBeNull();
  });

  it("keeps the sent section, its chapter and the suggestion bright, marks the sent one with the cursor number and the suggestion with its rank", async () => {
    await render(planTobeLinks({ cursorGroupId: 7, cursorKey: "7.2.1", state: sent(3), candidates: [{ node_id: 4, basis: ["text"] }], pickedNodeId: null, index: INDEX, shown: SHOWN }));
    expect([1, 2, 3, 4].map(isOff)).toEqual([false, true, false, false]);
    expect(find("assign-node-3")?.dataset.follow).toBe("");
    expect(find("assign-node-3-follow")?.textContent).toBe("← 7.2.1");
    expect(find("assign-node-4-suggest")?.textContent).toBe("1");
  });

  it("an unsent cursor group lights only its suggestions", async () => {
    await render(planTobeLinks({ cursorGroupId: 7, cursorKey: "7.3", state: undefined, candidates: [{ node_id: 2, basis: ["text"] }], pickedNodeId: null, index: INDEX, shown: SHOWN }));
    expect([1, 2, 3, 4].map(isOff)).toEqual([true, false, true, true]);
    expect(host.querySelector("[data-follow]")).toBeNull();
  });
});

describe("TobeTree find by section lines (사용자 요청 2026-12-06)", () => {
  const LINES = buildTobeLineIndex([
    { node_id: 2, line_id: 201, text: "Tare the balance.", order: 1 },
    { node_id: 2, line_id: 202, text: "Close the door.", order: 2 },
    { node_id: 2, line_id: 203, text: "Tare it again after cleaning.", order: 3 },
  ], INDEX);
  const searching = (text: string) => ({
    rows: buildTobeRows([WI], INDEX, { documentIds: null, query: text, closedDocuments: new Set(), lines: LINES }),
    search: parseSearchQuery(text),
    searchLines: LINES,
  });

  it("opens a section found by its lines to only the hit lines, painted with their kind, and the rest is one + n more row", async () => {
    await render(NO_LINKS, searching("tare"));

    expect(find("assign-node-2-lines")?.dataset.searchLines).toBe("");
    expect([...host.querySelectorAll<HTMLElement>(".asg-tline")].map((row) => [row.dataset.testid, row.dataset.searchHit])).toEqual([["assign-tobe-line-201", "exact"], ["assign-tobe-line-203", "exact"]]);
    expect(find("assign-tobe-line-201")?.querySelector('mark.tree-mark[data-kind="exact"]')?.textContent).toBe("Tare");
    expect(find("assign-node-2-lines-more")?.dataset.count).toBe("1");
  });

  it("puts the section back as it was (closed) when the find bar is cleared", async () => {
    await render(NO_LINKS, searching("tare"));
    await render(NO_LINKS);

    expect(find("assign-node-2-lines")).toBeNull();
    expect(host.querySelector(".asg-tline")).toBeNull();
  });
});
