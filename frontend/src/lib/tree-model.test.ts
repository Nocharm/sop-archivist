// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { AsisDocument } from "./api-assign";
import { listGroupEntries } from "./assign-model";
import { buildAsisTreeShape, listAsisSelectedAncestors, listSelectedAncestors, planAsisRows, planFilterView, unfoldSubtree } from "./tree-model";

const group = (id: number, key: string) => ({ id, key, heading_text: `Synthetic ${key}`, n_content_lines: 1, lines: [] });
const DOCS: AsisDocument[] = [
  {
    id: 1, doc_no: "SOP-QA-0101", version: "1.0", title: "Centrifuge", last_edit_id: null, tables: [],
    groups: [group(1, "(front)"), group(2, "7.1"), group(3, "7.2"), group(4, "7.2.1"), group(5, "7.2.2"), group(6, "7.3"), group(7, "8.1")],
  },
  { id: 2, doc_no: "SOP-QA-0102", version: "1.0", title: "Cleaning", last_edit_id: null, tables: [], groups: [group(8, "7.2"), group(9, "7.2.1")], ungrouped_lines: [] },
];
const SHAPE = buildAsisTreeShape(DOCS);
const NONE = { groups: new Set<number>(), documents: new Set<number>() };
const ids = (plan: ReturnType<typeof planAsisRows>) => plan.items.map((item) => (item.type === "group" ? item.entry.group.id : `${item.type[0]}${item.document.id}`));

describe("buildAsisTreeShape", () => {
  it("nests a group under the group whose key starts it, in the same document", () => {
    expect([...SHAPE.depth]).toEqual([[1, 0], [2, 0], [3, 0], [4, 1], [5, 1], [6, 0], [7, 0], [8, 0], [9, 1]]);
    expect([...SHAPE.parents]).toEqual([3, 8]);
  });

  it("does not nest 7.10 under 7.1", () => {
    const shape = buildAsisTreeShape([{ ...DOCS[0], groups: [group(1, "7.1"), group(2, "7.10"), group(3, "7.1.1")] }]);

    expect([...shape.depth.values()]).toEqual([0, 0, 0]);
  });
});

describe("planAsisRows", () => {
  const entries = listGroupEntries(DOCS);

  it("puts a document head before its groups", () => {
    const plan = planAsisRows(entries, SHAPE, NONE, null);

    expect(ids(plan)).toEqual(["d1", 1, 2, 3, 4, 5, 6, 7, "d2", 8, 9]);
    expect(plan.order).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("hides the groups under a folded group and skips them in the key order", () => {
    const plan = planAsisRows(entries, SHAPE, { groups: new Set([3]), documents: new Set() }, null);

    expect(ids(plan)).toEqual(["d1", 1, 2, 3, 6, 7, "d2", 8, 9]);
    expect(plan.items.find((item) => item.type === "group" && item.entry.group.id === 3)).toMatchObject({ hasChildren: true, isFolded: true, depth: 0 });
  });

  it("keeps the cursor group even inside a fold", () => {
    expect(ids(planAsisRows(entries, SHAPE, { groups: new Set([3]), documents: new Set() }, 5))).toEqual(["d1", 1, 2, 3, 5, 6, 7, "d2", 8, 9]);
    expect(ids(planAsisRows(entries, SHAPE, { groups: new Set(), documents: new Set([1]) }, 4))).toEqual(["d1", 4, "d2", 8, 9]);
  });

  it("keeps the head of a folded document", () => {
    const plan = planAsisRows(entries, SHAPE, { groups: new Set(), documents: new Set([1]) }, null);

    expect(ids(plan)).toEqual(["d1", "d2", 8, 9]);
    expect(plan.items[0]).toMatchObject({ type: "document", isFolded: true });
  });

  it("lets a fold hide only the groups under a group that is shown", () => {
    // 거름에 7.2가 빠지면 7.2.1 · 7.2.2는 접힘과 상관없이 보인다
    const filtered = entries.filter((entry) => entry.group.id !== 3);

    expect(ids(planAsisRows(filtered, SHAPE, { groups: new Set([3]), documents: new Set() }, null))).toEqual(["d1", 1, 2, 4, 5, 6, 7, "d2", 8, 9]);
  });

  it("adds the ungrouped lines at the end of an open document", () => {
    const withNoise: AsisDocument[] = [{ ...DOCS[0], ungrouped_lines: [{ id: 99, kind: "sentence", lang: "en", text: "Footer", number: null, icon_tokens: [], block_seq: 99, xml_path: "" }] }];
    const shape = buildAsisTreeShape(withNoise);

    expect(ids(planAsisRows(listGroupEntries(withNoise), shape, NONE, null)).at(-1)).toBe("u1");
    expect(ids(planAsisRows(listGroupEntries(withNoise), shape, { groups: new Set(), documents: new Set([1]) }, null))).toEqual(["d1"]);
  });
});

describe("planFilterView", () => {
  // Chapter 1(1) › 1.1(2) › 1.1.1(3) · 1.2(4) / Chapter 2(5) › 2.1(6)
  const rows = (matches: number[], kept: number | null = null) =>
    [[1, 0], [2, 1], [3, 2], [4, 1], [5, 0], [6, 1]].map(([id, depth]) => ({ id, depth, isMatch: matches.includes(id), isKept: id === kept }));
  const show = (steps: ReturnType<typeof planFilterView>) => steps.map((step) => (step.type === "gap" ? `gap${step.ids.join("-")}@${step.depth}` : `${step.at + 1}:${step.tone}`));

  it("keeps the matching rows and the parents above them, and folds each run of the rest into one gap at its first depth", () => {
    expect(show(planFilterView(rows([3]), new Set()))).toEqual(["1:ancestor", "2:ancestor", "3:match", "gap4-5-6@1"]);
    expect(show(planFilterView(rows([4, 6]), new Set()))).toEqual(["1:ancestor", "gap2-3@1", "4:match", "5:ancestor", "6:match"]);
  });

  it("keeps the cursor row even when it does not match", () => {
    expect(show(planFilterView(rows([3], 6), new Set()))).toEqual(["1:ancestor", "2:ancestor", "3:match", "gap4@1", "5:ancestor", "6:kept"]);
  });

  it("opens only the gap that was pressed, named by its first row", () => {
    expect(show(planFilterView(rows([3]), new Set([4])))).toEqual(["1:ancestor", "2:ancestor", "3:match", "4:opened", "5:opened", "6:opened"]);
    expect(show(planFilterView(rows([]), new Set()))).toEqual(["gap1-2-3-4-5-6@0"]);
  });
});

describe("planAsisRows with a filtered view", () => {
  const entries = listGroupEntries(DOCS);
  const show = (plan: ReturnType<typeof planAsisRows>) =>
    plan.items.map((item) =>
      item.type === "group" ? `${item.entry.group.id}${item.tone === "match" ? "" : `:${item.tone}`}` : item.type === "gap" ? `gap${item.ids.join("-")}` : `d${item.document.id}${item.type === "document" ? `(${item.nMatches})` : ""}`,
    );

  it("draws matches, their parent groups and gap rows per document, and keys move over the matches only - not the toned parents", () => {
    const plan = planAsisRows(entries, SHAPE, NONE, null, { matches: new Set([4]), openedGaps: new Set() });

    expect(show(plan)).toEqual(["d1(1)", "gap1-2", "3:ancestor", "4", "gap5-6-7", "d2(0)"]);
    expect(plan.items.filter((item) => item.type === "document").map((item) => item.type === "document" && item.isEmpty === true)).toEqual([false, true]); // 맞는 것 없는 문서는 이름 줄만(P7)
    expect(plan.order).toEqual([4]);
    expect(plan.items.find((item) => item.type === "gap" && item.ids[0] === 5)).toMatchObject({ depth: 1 });
  });

  it("keeps the cursor group, opens a pressed gap and does not let a folded group hide a match", () => {
    const plan = planAsisRows(entries, SHAPE, { groups: new Set([3]), documents: new Set() }, 9, { matches: new Set([4]), openedGaps: new Set([5]) });

    expect(show(plan)).toEqual(["d1(1)", "gap1-2", "3:ancestor", "4", "5:opened", "6:opened", "7:opened", "d2(0)", "8:ancestor", "9:kept"]);
    expect(plan.order).toEqual([4, 5, 6, 7, 9]);
  });

  it("keeps a folded document folded", () => {
    expect(show(planAsisRows(entries, SHAPE, { groups: new Set(), documents: new Set([1]) }, null, { matches: new Set([4, 9]), openedGaps: new Set() }))).toEqual(["d1(1)", "d2(1)", "8:ancestor", "9"]);
  });
});

describe("listSelectedAncestors", () => {
  // 1 ─ 2 ─ 3, 1 ─ 4 (윗줄 id) - 두 Tree가 윗줄 읽기만 바꿔 쓴다(As-is 묶음 열쇠 · To-be parent_id)
  const PARENT = new Map<number, number>([[2, 1], [3, 2], [4, 1]]);
  const readParent = (id: number) => PARENT.get(id);

  it("lists every row above the picked row, nearest first, and not the row itself", () => {
    const ancestors = listSelectedAncestors(3, readParent);

    expect([...ancestors]).toEqual([2, 1]);
  });

  it("is empty for a top row, for nothing picked, and a loop in the parents does not hang", () => {
    expect(listSelectedAncestors(1, readParent).size).toBe(0);
    expect(listSelectedAncestors(null, readParent).size).toBe(0);
    const loop = new Map<number, number>([[5, 6], [6, 5]]);
    expect([...listSelectedAncestors(5, (id) => loop.get(id))]).toEqual([6]);
  });

  it("puts the cursor group itself in the lower tone when a line inside it is picked, not when the group is (P8)", () => {
    expect([...listAsisSelectedAncestors(3, [31], readParent)]).toEqual([3, 2, 1]);
    expect([...listAsisSelectedAncestors(3, [], readParent)]).toEqual([2, 1]);
    expect(listAsisSelectedAncestors(null, [31], readParent).size).toBe(0);
  });
});

describe("unfoldSubtree", () => {
  // 1 ─ 2 ─ 3 ─ 4, 1 ─ 5, 6 ─ 7 (윗줄 id)
  const PARENT = new Map<number, number>([[2, 1], [3, 2], [4, 3], [5, 1], [7, 6]]);
  const readParent = (id: number) => PARENT.get(id);

  it("unfolds the picked row and every folded row under it, down to the deepest", () => {
    const next = unfoldSubtree(new Set([1, 3, 5]), 1, readParent);

    expect([...next]).toEqual([]);
  });

  it("leaves folds in other branches and above the picked row alone", () => {
    const next = unfoldSubtree(new Set([1, 3, 6]), 2, readParent);

    expect([...next].sort()).toEqual([1, 6]);
  });

  it("returns the same set when nothing under the row is folded", () => {
    const folded = new Set([6]);

    expect(unfoldSubtree(folded, 1, readParent)).toBe(folded);
  });
});
