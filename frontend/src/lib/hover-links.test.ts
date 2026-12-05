// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { AsisDocument, AsisGroup, AsisLine, GroupState, ResolvedTarget, TobeDocument, TobeNode } from "./api-assign";
import { buildNodeIndex, buildTobeRows, listGroupEntries } from "./assign-model";
import {
  NO_HOVER_LINKS,
  buildFromKeys,
  buildHoverIndex,
  countOffscreen,
  formatNodePaths,
  isSameHoverSource,
  parseHoverSource,
  planHoverLinks,
  resolveLinkedAnchors,
} from "./hover-links";
import { buildTobeShown } from "./link-lines";

const node = (id: number, parent_id: number | null, level: TobeNode["level"], label: string, title = label): TobeNode => ({
  id, parent_id, path: `p${id}`, level, label, title, title_fallback: false, is_section: level !== "chapter", n_lines: 1, head_text: "",
});
// WI: Chapter 1(1) › 1.1(2) · 1.2(3) / Chapter 2(5) › 2.1(6)
const WI: TobeDocument = {
  id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI",
  nodes: [node(1, null, "chapter", "Chapter 1", "Preparation"), node(2, 1, "step", "1.1", "Check the level"), node(3, 1, "step", "1.2", "Zero the balance"), node(5, null, "chapter", "Chapter 2", "Use"), node(6, 5, "step", "2.1", "")],
};
const INDEX = buildNodeIndex([WI]);

const line = (id: number): AsisLine => ({ id, text: `line ${id}` }) as AsisLine;
const group = (id: number, key: string, lines: number[]): AsisGroup => ({ id, key, heading_text: key, n_content_lines: lines.length, lines: lines.map(line) });
// As-is: 7.1(10, 줄 100 · 101) · 7.2(11, 줄 110) · 7.3(12, 줄 120)
const ASIS: AsisDocument = { id: 1, doc_no: "SOP-OLD", version: "1", title: "Old", last_edit_id: null, tables: [], groups: [group(10, "7.1", [100, 101]), group(11, "7.2", [110]), group(12, "7.3", [120])] };
const ENTRIES = listGroupEntries([ASIS]);

const target = (node_id: number | null, kind: ResolvedTarget["kind"] = "node"): ResolvedTarget => ({ kind, node_id, via: "group", mapping_id: 1 });
const state = (id: number, name: GroupState["state"], targets: ResolvedTarget[] = [], line_targets: GroupState["line_targets"] = null): GroupState => ({ id, document_id: 1, state: name, targets, line_targets });
// 7.1 → 1.1 · 2.1, 7.2 → 1.1(줄마다 풀이), 7.3 → Deleted
const STATES = new Map<number, GroupState>([
  [10, state(10, "assigned", [target(2), target(6)])],
  [11, state(11, "assigned", [target(2)], { "110": [target(2)] })],
  [12, state(12, "assigned", [target(null, "deleted")])],
]);
const HOVER = buildHoverIndex(STATES, ENTRIES);

describe("parseHoverSource", () => {
  it("reads the pane and the kind:ids the element carries, and drops anything else", () => {
    expect(parseHoverSource("asis", "g:10")).toEqual({ pane: "asis", kind: "g", ids: [10] });
    expect(parseHoverSource("asis", "n:2,6")).toEqual({ pane: "asis", kind: "n", ids: [2, 6] });
    expect(parseHoverSource("paper", "l:100")).toEqual({ pane: "paper", kind: "l", ids: [100] });
    expect(parseHoverSource("asis", "x:1")).toBeNull();
    expect(parseHoverSource("nowhere", "g:1")).toBeNull();
    expect(parseHoverSource("asis", "g:")).toBeNull();
    expect(parseHoverSource(undefined, "g:1")).toBeNull();
  });
});

describe("buildHoverIndex", () => {
  it("reads where each group went from the server's resolution, both ways, in As-is order, and each line's group", () => {
    expect(HOVER.nodesByGroup.get(10)).toEqual([2, 6]);
    expect(HOVER.nodesByGroup.get(12)).toBeUndefined();
    expect(HOVER.groupsByNode.get(2)).toEqual([10, 11]);
    expect(HOVER.groupsByNode.get(6)).toEqual([10]);
    expect(HOVER.groupByLine.get(101)).toBe(10);
    expect(HOVER.groupByLine.get(120)).toBe(12);
  });
});

describe("planHoverLinks", () => {
  it("is the one empty value when nothing is hovered", () => {
    expect(planHoverLinks(null, HOVER)).toBe(NO_HOVER_LINKS);
  });

  it("hv1: an As-is row points at the sections it went to, its paragraphs and its sheet rows - not at itself - and draws the grey line", () => {
    const links = planHoverLinks({ pane: "asis", kind: "g", ids: [10] }, HOVER);
    expect([...links.nodes]).toEqual([2, 6]);
    expect([...links.paper]).toEqual([10]);
    expect([...links.sheet]).toEqual([10]);
    expect(links.asis.size).toBe(0);
    expect(links.hoverGroupId).toBe(10);
  });

  it("hv2: a To-be section points at the As-is groups sent there (and their rows and paragraphs), not at itself", () => {
    const links = planHoverLinks({ pane: "tobe", kind: "n", ids: [2] }, HOVER);
    expect([...links.asis]).toEqual([10, 11]);
    expect([...links.sheet]).toEqual([10, 11]);
    expect([...links.paper]).toEqual([10, 11]);
    expect(links.nodes.size).toBe(0);
    expect(links.hoverGroupId).toBeNull();
  });

  it("hv3 · hv4: a sent-to chip or a suggestion card points only at its sections in the Tree", () => {
    for (const pane of ["asis", "send"] as const) {
      const links = planHoverLinks({ pane, kind: "n", ids: [3] }, HOVER);
      expect([...links.nodes]).toEqual([3]);
      expect(links.asis.size + links.sheet.size + links.paper.size).toBe(0);
      expect(links.hoverGroupId).toBeNull();
    }
  });

  it("hv3: a sent-to chip on an As-is row keeps U3's grey line of that row, a card in Send does not", () => {
    const chip = planHoverLinks({ pane: "asis", kind: "n", ids: [3], group: 10 }, HOVER);
    expect([...chip.nodes]).toEqual([3]);
    expect(chip.hoverGroupId).toBe(10);
    expect(planHoverLinks({ pane: "send", kind: "n", ids: [3], group: 10 }, HOVER).hoverGroupId).toBeNull();
    expect(isSameHoverSource({ pane: "asis", kind: "n", ids: [3], group: 10 }, { pane: "asis", kind: "n", ids: [3], group: 11 })).toBe(false);
  });

  it("hv5: a sheet row points at its As-is row, its paragraphs and its sections - not at the sheet, and draws no line", () => {
    const links = planHoverLinks({ pane: "sheet", kind: "g", ids: [10] }, HOVER);
    expect([...links.asis]).toEqual([10]);
    expect([...links.paper]).toEqual([10]);
    expect(links.sheet.size).toBe(0);
    expect([...links.nodes]).toEqual([2, 6]);
    expect(links.hoverGroupId).toBeNull();
  });

  it("hv6: a paragraph on the paper points at the group of its line", () => {
    const links = planHoverLinks({ pane: "paper", kind: "l", ids: [101] }, HOVER);
    expect([...links.asis]).toEqual([10]);
    expect([...links.sheet]).toEqual([10]);
    expect(links.paper.size).toBe(0);
    expect(planHoverLinks({ pane: "paper", kind: "l", ids: [999] }, HOVER)).toBe(NO_HOVER_LINKS);
  });

  it("a group sent nowhere (Deleted) still points at its own rows elsewhere but at no section", () => {
    const links = planHoverLinks({ pane: "asis", kind: "g", ids: [12] }, HOVER);
    expect(links.nodes.size).toBe(0);
    expect([...links.sheet]).toEqual([12]);
  });
});

describe("resolveLinkedAnchors", () => {
  it("puts each section on the row drawn for it - the section, its nearest open parent, its gap row or its closed document", () => {
    const rows = buildTobeRows([WI], INDEX, { documentIds: null, query: "", closedDocuments: new Set(), foldedNodes: new Set([5]) });
    const anchors = resolveLinkedAnchors(new Set([2, 6]), INDEX, buildTobeShown(rows, false));
    expect([...anchors].sort()).toEqual(["n2", "n5"]);
    const closed = buildTobeShown(buildTobeRows([WI], INDEX, { documentIds: null, query: "", closedDocuments: new Set([50]) }), false);
    expect([...resolveLinkedAnchors(new Set([2]), INDEX, closed)]).toEqual(["d50"]);
    expect(resolveLinkedAnchors(new Set(), INDEX, closed).size).toBe(0);
  });
});

describe("formatNodePaths", () => {
  it("hv3: spells the whole path - document › chapter › section with titles - and joins several", () => {
    expect(formatNodePaths([2], INDEX)).toBe("WI-QA-0201 › Chapter 1 Preparation › 1.1 Check the level");
    expect(formatNodePaths([6, 3], INDEX)).toBe("WI-QA-0201 › Chapter 2 Use › 2.1 · WI-QA-0201 › Chapter 1 Preparation › 1.2 Zero the balance");
    expect(formatNodePaths([999], INDEX)).toBe("");
  });
});

describe("buildFromKeys", () => {
  it("hv2: lists the As-is numbers sent to each section, in As-is order, cut after a few", () => {
    const keys = buildFromKeys(HOVER, ENTRIES);
    expect(keys.get(2)).toBe("7.1 · 7.2");
    expect(keys.get(6)).toBe("7.1");
    expect(keys.get(3)).toBeUndefined();
    const many = new Map<number, GroupState>(ENTRIES.map(({ group }) => [group.id, state(group.id, "assigned", [target(3)])]));
    expect(buildFromKeys(buildHoverIndex(many, ENTRIES), ENTRIES, 2).get(3)).toBe("7.1 · 7.2 +1");
  });
});

describe("countOffscreen", () => {
  it("counts linked rows wholly above or below the visible band - a row half in view is in view", () => {
    const band = { top: 100, bottom: 300 };
    const rows = [{ top: 40, bottom: 68 }, { top: 90, bottom: 118 }, { top: 200, bottom: 228 }, { top: 290, bottom: 318 }, { top: 400, bottom: 428 }, { top: 500, bottom: 528 }];
    expect(countOffscreen(rows, band)).toEqual({ up: 1, down: 2 });
    expect(countOffscreen([], band)).toEqual({ up: 0, down: 0 });
  });

  it("counts rows not drawn yet (further down a long list) as below", () => {
    expect(countOffscreen([{ top: 200, bottom: 228 }], { top: 100, bottom: 300 }, 4)).toEqual({ up: 0, down: 3 });
  });
});
