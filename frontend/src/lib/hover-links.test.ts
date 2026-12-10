// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParagraphState, ResolvedTarget } from "./api-assign";
import {
  NO_HOVER_LINKS,
  buildFromKeys,
  buildHoverIndex,
  countOffscreen,
  formatTargetPaths,
  isSameHoverSource,
  parseHoverSource,
  planHoverLinks,
  resolveLinkedAnchors,
} from "./hover-links";
import { buildTobeShown } from "./link-lines";
import { buildParagraphIndex, listParagraphInfos } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";
import { planParagraphRows, type TreeView } from "./tree-model";

// WI: Chapter 1(1) › 1.1(2) · 1.2(3) / Chapter 2(5) › 2.1(6)
const WI = makeDocument(50, "tobe", "WI-QA-0201", [
  { id: 1, level: 1, label: "Chapter 1", title: "Preparation" },
  { id: 2, level: 2, label: "1.1", title: "Check the level" },
  { id: 3, level: 2, label: "1.2", title: "Zero the balance" },
  { id: 5, level: 1, label: "Chapter 2", title: "Use" },
  { id: 6, level: 2, label: "2.1", title: "" },
]);
const INDEX = buildParagraphIndex([WI]);

// As-is: 7.1(10, 줄 100 · 101) · 7.2(11, 줄 110) · 7.3(12, 줄 120)
const ASIS = makeDocument(1, "asis", "SOP-OLD", [
  { id: 10, level: 1, label: "7.1", lines: [100, 101] },
  { id: 11, level: 1, label: "7.2", lines: [110] },
  { id: 12, level: 1, label: "7.3", lines: [120] },
]);
const ASIS_INDEX = buildParagraphIndex([ASIS]);
const INFOS = listParagraphInfos([ASIS], ASIS_INDEX);

const VIEW: TreeView = { folds: { paragraphs: new Set(), documents: new Set() }, keep: null, showHidden: false };
const target = (paragraph_id: number | null, kind: ResolvedTarget["kind"] = "paragraph"): ResolvedTarget => ({ kind, paragraph_id, via: "paragraph", mapping_id: 1 });
const state = (id: number, name: ParagraphState["state"], targets: ResolvedTarget[] = [], line_targets: ParagraphState["line_targets"] = null): ParagraphState => ({
  id, document_id: 1, state: name, hidden: false, targets, line_targets, cards: [],
});
// 7.1 → 1.1 · 2.1, 7.2 → 1.1(줄마다 풀이), 7.3 → Deleted
const STATES = new Map<number, ParagraphState>([
  [10, state(10, "assigned", [target(2), target(6)])],
  [11, state(11, "assigned", [target(2)], { "110": [target(2)] })],
  [12, state(12, "assigned", [target(null, "deleted")])],
]);
const HOVER = buildHoverIndex(STATES, INFOS);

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
  it("reads where each As-is paragraph went from the server's resolution, both ways, in As-is order, and each line's paragraph", () => {
    expect(HOVER.targetsBySource.get(10)).toEqual([2, 6]);
    expect(HOVER.targetsBySource.get(12)).toBeUndefined();
    expect(HOVER.sourcesByTarget.get(2)).toEqual([10, 11]);
    expect(HOVER.sourcesByTarget.get(6)).toEqual([10]);
    expect(HOVER.paragraphByLine.get(101)).toBe(10);
    expect(HOVER.paragraphByLine.get(120)).toBe(12);
  });
});

describe("planHoverLinks", () => {
  it("is the one empty value when nothing is hovered", () => {
    expect(planHoverLinks(null, HOVER)).toBe(NO_HOVER_LINKS);
  });

  it("hv1: an As-is row points at the To-be paragraphs it went to, its paragraphs and its sheet rows - not at itself - and draws the grey line", () => {
    const links = planHoverLinks({ pane: "asis", kind: "g", ids: [10] }, HOVER);
    expect([...links.targets]).toEqual([2, 6]);
    expect([...links.paper]).toEqual([10]);
    expect([...links.sheet]).toEqual([10]);
    expect(links.asis.size).toBe(0);
    expect(links.hoverParagraphId).toBe(10);
  });

  it("hv2: a To-be paragraph points at the As-is paragraphs sent there (and their rows and paragraphs), not at itself", () => {
    const links = planHoverLinks({ pane: "tobe", kind: "n", ids: [2] }, HOVER);
    expect([...links.asis]).toEqual([10, 11]);
    expect([...links.sheet]).toEqual([10, 11]);
    expect([...links.paper]).toEqual([10, 11]);
    expect(links.targets.size).toBe(0);
    expect(links.hoverParagraphId).toBeNull();
  });

  it("hv3 · hv4: a sent-to chip or a suggestion card points only at its To-be paragraphs in the Tree", () => {
    for (const pane of ["asis", "send"] as const) {
      const links = planHoverLinks({ pane, kind: "n", ids: [3] }, HOVER);
      expect([...links.targets]).toEqual([3]);
      expect(links.asis.size + links.sheet.size + links.paper.size).toBe(0);
      expect(links.hoverParagraphId).toBeNull();
    }
  });

  it("hv3: a sent-to chip on an As-is row keeps U3's grey line of that row, a card in Send does not", () => {
    const chip = planHoverLinks({ pane: "asis", kind: "n", ids: [3], paragraph: 10 }, HOVER);
    expect([...chip.targets]).toEqual([3]);
    expect(chip.hoverParagraphId).toBe(10);
    expect(planHoverLinks({ pane: "send", kind: "n", ids: [3], paragraph: 10 }, HOVER).hoverParagraphId).toBeNull();
    expect(isSameHoverSource({ pane: "asis", kind: "n", ids: [3], paragraph: 10 }, { pane: "asis", kind: "n", ids: [3], paragraph: 11 })).toBe(false);
  });

  it("hv5: a sheet row points at its As-is row, its paper paragraphs and its To-be paragraphs - not at the sheet, and draws no line", () => {
    const links = planHoverLinks({ pane: "sheet", kind: "g", ids: [10] }, HOVER);
    expect([...links.asis]).toEqual([10]);
    expect([...links.paper]).toEqual([10]);
    expect(links.sheet.size).toBe(0);
    expect([...links.targets]).toEqual([2, 6]);
    expect(links.hoverParagraphId).toBeNull();
  });

  it("hv6: a paragraph on the paper points at the As-is paragraph of its line", () => {
    const links = planHoverLinks({ pane: "paper", kind: "l", ids: [101] }, HOVER);
    expect([...links.asis]).toEqual([10]);
    expect([...links.sheet]).toEqual([10]);
    expect(links.paper.size).toBe(0);
    expect(planHoverLinks({ pane: "paper", kind: "l", ids: [999] }, HOVER)).toBe(NO_HOVER_LINKS);
  });

  it("a paragraph on the To-be paper points at its To-be paragraph in the Tree and the As-is paragraphs sent there, not at its own paper", () => {
    const index = buildHoverIndex(STATES, INFOS, INDEX);
    // 1.1(2)의 줄 20 - 7.1(10) · 7.2(11)가 1.1로 갔다
    const links = planHoverLinks({ pane: "tobepaper", kind: "l", ids: [20] }, index);
    expect([...links.targets]).toEqual([2]);
    expect([...links.asis]).toEqual([10, 11]);
    expect([...links.paper]).toEqual([10, 11]);
    expect(links.tobePaper.size).toBe(0);
    // As-is 줄 id는 To-be 종이의 줄이 아니다
    expect(planHoverLinks({ pane: "tobepaper", kind: "l", ids: [100] }, index)).toBe(NO_HOVER_LINKS);
    // 다른 판에서 짚은 To-be 문단은 To-be 종이에도 칠한다(As-is 줄 → 간 곳, To-be Tree의 문단 → 그 문단)
    expect([...planHoverLinks({ pane: "asis", kind: "g", ids: [10] }, index).tobePaper]).toEqual([2, 6]);
    expect([...planHoverLinks({ pane: "tobe", kind: "n", ids: [3] }, index).tobePaper]).toEqual([3]);
  });

  it("an As-is paragraph sent nowhere (Deleted) still points at its own rows elsewhere but at no To-be paragraph", () => {
    const links = planHoverLinks({ pane: "asis", kind: "g", ids: [12] }, HOVER);
    expect(links.targets.size).toBe(0);
    expect([...links.sheet]).toEqual([12]);
  });
});

describe("resolveLinkedAnchors", () => {
  it("puts each To-be paragraph on the row drawn for it - the paragraph, its nearest open parent, its gap row or its closed document", () => {
    const { items } = planParagraphRows([WI], INDEX, { ...VIEW, folds: { paragraphs: new Set([5]), documents: new Set() } });
    const anchors = resolveLinkedAnchors(new Set([2, 6]), INDEX, buildTobeShown(items, false));
    expect([...anchors].sort()).toEqual(["n2", "n5"]);
    const closed = buildTobeShown(planParagraphRows([WI], INDEX, { ...VIEW, folds: { paragraphs: new Set(), documents: new Set([50]) } }).items, false);
    expect([...resolveLinkedAnchors(new Set([2]), INDEX, closed)]).toEqual(["d50"]);
    expect(resolveLinkedAnchors(new Set(), INDEX, closed).size).toBe(0);
  });
});

describe("formatTargetPaths", () => {
  it("hv3: spells the whole path - document › chapter › paragraph with titles - and joins several", () => {
    expect(formatTargetPaths([2], INDEX)).toBe("WI-QA-0201 › Chapter 1 Preparation › 1.1 Check the level");
    expect(formatTargetPaths([6, 3], INDEX)).toBe("WI-QA-0201 › Chapter 2 Use › 2.1 · WI-QA-0201 › Chapter 1 Preparation › 1.2 Zero the balance");
    expect(formatTargetPaths([999], INDEX)).toBe("");
  });
});

describe("buildFromKeys", () => {
  it("hv2: lists the As-is numbers sent to each To-be paragraph, in As-is order, cut after a few", () => {
    const keys = buildFromKeys(HOVER, ASIS_INDEX);
    expect(keys.get(2)).toBe("7.1 · 7.2");
    expect(keys.get(6)).toBe("7.1");
    expect(keys.get(3)).toBeUndefined();
    const many = new Map<number, ParagraphState>(INFOS.map(({ paragraph }) => [paragraph.id, state(paragraph.id, "assigned", [target(3)])]));
    expect(buildFromKeys(buildHoverIndex(many, INFOS), ASIS_INDEX, 2).get(3)).toBe("7.1 · 7.2 +1");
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
