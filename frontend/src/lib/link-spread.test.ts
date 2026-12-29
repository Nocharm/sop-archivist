// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParagraphState, ResolvedTarget } from "./api-assign";
import { buildTobeShown, type LinkMeasure } from "./link-lines";
import { buildTailPath, getOriginRowKey, planSpreadEnds, planSpreadPaint, type SpreadInput } from "./link-spread";
import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";
import { planParagraphRows } from "./tree-model";

// As-is: 7(1) › 7.1(2) · 7.2(3) / 8(4). To-be: 1(11) · 2(12) · 3(13)
const ASIS = makeDocument(1, "asis", "SOP-A", [{ id: 1, level: 1, label: "7" }, { id: 2, level: 2, label: "7.1" }, { id: 3, level: 2, label: "7.2" }, { id: 4, level: 1, label: "8" }]);
const TOBE = makeDocument(2, "tobe", "SOP-B", [{ id: 11, level: 1, label: "1" }, { id: 12, level: 1, label: "2" }, { id: 13, level: 1, label: "3" }]);
const ASIS_INDEX = buildParagraphIndex([ASIS]);
const TOBE_INDEX = buildParagraphIndex([TOBE]);
const shown = (side: "asis" | "tobe", folded: number[] = []) =>
  buildTobeShown(planParagraphRows([side === "asis" ? ASIS : TOBE], side === "asis" ? ASIS_INDEX : TOBE_INDEX, { folds: { paragraphs: new Set(folded), documents: new Set() }, keep: null, showHidden: false }).items, false);
const target = (paragraph_id: number): ResolvedTarget => ({ kind: "paragraph", paragraph_id, via: "paragraph", mapping_id: 1 });
const state = (id: number, ...targets: number[]): [number, ParagraphState] => [id, { id, document_id: 1, state: targets.length === 0 ? "unassigned" : "assigned", hidden: false, targets: targets.map(target), line_targets: null, cards: [] }];
const STATES = new Map([state(1), state(2, 11), state(3, 11, 13), state(4, 12)]);
const ends = (extra: Partial<SpreadInput>) =>
  planSpreadEnds({ paragraphIds: [], targetIds: [], states: STATES, asisIndex: ASIS_INDEX, asisShown: shown("asis"), index: TOBE_INDEX, shown: shown("tobe"), openParagraphs: new Set(), nextTargetId: null, ...extra });
const pairs = (extra: Partial<SpreadInput>) => ends(extra).map((end) => [end.kind, end.origin.id, end.targetId]);

describe("planSpreadEnds", () => {
  it("draws every picked As-is paragraph's saved places", () => {
    expect(pairs({ paragraphIds: [2, 3, 1] })).toEqual([["to", 2, 11], ["to", 3, 11], ["to", 3, 13]]);
  });

  it("adds the Enter line from each picked paragraph that is not already there", () => {
    expect(pairs({ paragraphIds: [2, 4], nextTargetId: 11 })).toEqual([["to", 2, 11], ["to", 4, 12], ["next", 4, 11]]);
  });

  it("with only To-be picked, draws the As-is paragraphs sent there and nothing else they were sent to", () => {
    expect(pairs({ targetIds: [11] })).toEqual([["to", 2, 11], ["to", 3, 11]]);
    expect(pairs({ targetIds: [12, 13] })).toEqual([["to", 3, 13], ["to", 4, 12]]);
  });

  it("starts at the nearest drawn parent when the As-is paragraph is folded away", () => {
    const folded = ends({ targetIds: [13], asisShown: shown("asis", [1]) });
    expect(folded.map((end) => [end.paragraphId, end.origin, getOriginRowKey(end)])).toEqual([[3, { kind: "paragraph", id: 1 }, "n1"]]);
  });
});

describe("planSpreadPaint", () => {
  const measure = (origins: [string, number | null][], at: [string, number | null][]): LinkMeasure => ({ origins: new Map(origins), ends: new Map(at), asis: { top: 0, bottom: 600 }, tobe: { top: 0, bottom: 600 } });
  const three = ends({ paragraphIds: [2, 3, 4] });

  it("draws a line when both ends show and a tail toward the end that does not", () => {
    const paint = planSpreadPaint(three, measure([["g2", 100], ["g3", 130], ["g4", 160]], [["n11", 200], ["n12", -50], ["n13", null]]));
    expect(paint.lines.map((line) => [line.from, line.to])).toEqual([["g2", "n11"], ["g3", "n11"]]);
    expect(paint.tails.map(({ side, y, dir, goKey }) => [side, y, dir, goKey])).toEqual([["asis", 130, "down", "n13"], ["asis", 160, "up", "n12"]]);
  });

  it("joins tails that leave one To-be row the same way and goes to the nearest", () => {
    const paint = planSpreadPaint(ends({ targetIds: [11] }), measure([["g2", -400], ["g3", -90]], [["n11", 200]]));
    expect(paint.lines).toEqual([]);
    expect(paint.tails).toEqual([{ side: "tobe", y: 200, dir: "up", kind: "to", depth: "top", n: 2, goKey: "n3" }]);
  });

  it("draws nothing when neither end shows, or when a find hides the To-be end", () => {
    expect(planSpreadPaint(three, measure([["g2", -10], ["g3", 900], ["g4", null]], [["n11", 900], ["n12", null], ["n13", -10]]))).toEqual({ lines: [], tails: [] });
    expect(planSpreadPaint(three, measure([["g2", 100], ["g3", 130], ["g4", 160]], [["n11", 200], ["n12", 220], ["n13", 240]]), new Set([12])).lines.map((line) => line.to)).toEqual(["n12"]);
  });
});

describe("buildTailPath", () => {
  it("leaves the visible side and bends toward the hidden end", () => {
    expect(buildTailPath({ side: "asis", dir: "down", y: 100 }, 38)).toBe("M0,100.0 C14.0,100.0 28.0,102.0 28.0,120.0");
    expect(buildTailPath({ side: "tobe", dir: "up", y: 100 }, 38)).toBe("M38,100.0 C28.5,100.0 19.0,98.0 19.0,80.0");
  });
});
