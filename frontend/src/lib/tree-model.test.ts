// @vitest-environment node
import { describe, expect, it } from "vitest";

import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";
import { findHiddenSeam, foldEmptyDocuments, listGapRows, listPickAncestors, listSelectedAncestors, planFilterView, planParagraphRows, revealInFolds, unfoldSubtree, type TreeFolds, type TreeView } from "./tree-model";

// 문서 1: (front)(1) · 7.1(2) · 7.2(3) › 7.2.1(4) · 7.2.2(5) · 7.3(6) · 8.1(7) / 문서 2: 7.2(8) › 7.2.1(9)
const DOCS = [
  makeDocument(1, "asis", "SOP-QA-0101", [
    { id: 1, level: 1, label: "", title: "Front matter" },
    { id: 2, level: 1, label: "7.1" },
    { id: 3, level: 1, label: "7.2" },
    { id: 4, level: 2, label: "7.2.1" },
    { id: 5, level: 2, label: "7.2.2" },
    { id: 6, level: 1, label: "7.3" },
    { id: 7, level: 1, label: "8.1" },
  ]),
  makeDocument(2, "asis", "SOP-QA-0102", [
    { id: 8, level: 1, label: "7.2" },
    { id: 9, level: 2, label: "7.2.1" },
  ]),
];
const INDEX = buildParagraphIndex(DOCS);
const NONE: TreeFolds = { paragraphs: new Set(), documents: new Set() };
const view = (extra: Partial<TreeView> = {}): TreeView => ({ folds: NONE, keep: null, showHidden: false, ...extra });
const folds = (paragraphs: number[], documents: number[] = []): TreeFolds => ({ paragraphs: new Set(paragraphs), documents: new Set(documents) });
const ids = (plan: ReturnType<typeof planParagraphRows>) => plan.items.map((item) => (item.type === "paragraph" ? item.info.paragraph.id : `${item.type[0]}${item.document.id}`));

describe("planParagraphRows", () => {
  it("puts a document head before its paragraphs, with the depth and children from the server level", () => {
    const plan = planParagraphRows(DOCS, INDEX, view());

    expect(ids(plan)).toEqual(["d1", 1, 2, 3, 4, 5, 6, 7, "d2", 8, 9]);
    expect(plan.order).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(plan.items.find((item) => item.type === "paragraph" && item.info.paragraph.id === 4)).toMatchObject({ depth: 1, hasChildren: false });
    expect(plan.items.find((item) => item.type === "paragraph" && item.info.paragraph.id === 3)).toMatchObject({ depth: 0, hasChildren: true });
  });

  it("hides the paragraphs under a folded paragraph and skips them in the key order", () => {
    const plan = planParagraphRows(DOCS, INDEX, view({ folds: folds([3]) }));

    expect(ids(plan)).toEqual(["d1", 1, 2, 3, 6, 7, "d2", 8, 9]);
    expect(plan.items.find((item) => item.type === "paragraph" && item.info.paragraph.id === 3)).toMatchObject({ hasChildren: true, isFolded: true, depth: 0 });
  });

  it("keeps the cursor paragraph even inside a fold", () => {
    expect(ids(planParagraphRows(DOCS, INDEX, view({ folds: folds([3]), keep: 5 })))).toEqual(["d1", 1, 2, 3, 5, 6, 7, "d2", 8, 9]);
    expect(ids(planParagraphRows(DOCS, INDEX, view({ folds: folds([], [1]), keep: 4 })))).toEqual(["d1", 4, "d2", 8, 9]);
  });

  it("keeps the head of a folded document", () => {
    const plan = planParagraphRows(DOCS, INDEX, view({ folds: folds([], [1]) }));

    expect(ids(plan)).toEqual(["d1", "d2", 8, 9]);
    expect(plan.items[0]).toMatchObject({ type: "document", isFolded: true });
  });

  it("draws only the documents asked for", () => {
    expect(ids(planParagraphRows(DOCS, INDEX, view({ documentIds: new Set([2]) })))).toEqual(["d2", 8, 9]);
  });

  it("draws a hidden paragraph only in the hidden view, or when it is the kept one", () => {
    const hidden = [makeDocument(3, "asis", "SOP-QA-0103", [{ id: 31, level: 1, label: "1" }, { id: 32, level: 1, label: "2", extra: { hidden: true } }])];
    const index = buildParagraphIndex(hidden);

    expect(ids(planParagraphRows(hidden, index, view()))).toEqual(["d3", 31]);
    expect(ids(planParagraphRows(hidden, index, view({ showHidden: true })))).toEqual(["d3", 31, 32]);
    expect(ids(planParagraphRows(hidden, index, view({ keep: 32 })))).toEqual(["d3", 31, 32]);
  });
});

describe("planParagraphRows with a filter", () => {
  it("draws the context rows dimmed with their parents, and leaves them out of the key order", () => {
    const plan = planParagraphRows(DOCS, INDEX, view({ filter: { matches: new Set([2]), openedGaps: new Map(), context: new Set([2, 4]), kept: new Set([7]) } }));

    expect(plan.items.flatMap((item) => (item.type === "paragraph" ? [[item.info.paragraph.id, item.tone]] : []))).toEqual([[2, "match"], [3, "ancestor"], [4, "context"], [7, "kept"]]);
    expect(plan.order).toEqual([2, 7]);
  });
});

describe("planFilterView", () => {
  // Chapter 1(1) › 1.1(2) › 1.1.1(3) · 1.2(4) / Chapter 2(5) › 2.1(6)
  const rows = (matches: number[], kept: number | null = null) =>
    [[1, 0], [2, 1], [3, 2], [4, 1], [5, 0], [6, 1]].map(([id, depth]) => ({ id, depth, isMatch: matches.includes(id), isKept: id === kept }));
  const show = (steps: ReturnType<typeof planFilterView>) => steps.map((step) => (step.type === "gap" ? `gap${step.ids.join("-")}@${step.depth}` : step.type === "opened" ? `opened${step.group}x${step.count}@${step.depth}` : `${step.at + 1}:${step.tone}`));

  it("keeps the matching rows and the parents above them, and folds each run of the rest into one gap at its first depth", () => {
    expect(show(planFilterView(rows([3]), new Map()))).toEqual(["1:ancestor", "2:ancestor", "3:match", "gap4-5-6@1"]);
    expect(show(planFilterView(rows([4, 6]), new Map()))).toEqual(["1:ancestor", "gap2-3@1", "4:match", "5:ancestor", "6:match"]);
  });

  it("keeps the cursor row even when it does not match", () => {
    expect(show(planFilterView(rows([3], 6), new Map()))).toEqual(["1:ancestor", "2:ancestor", "3:match", "gap4@1", "5:ancestor", "6:kept"]);
  });

  it("opens only the gap that was pressed and keeps one line over it, so it can be hidden again", () => {
    expect(show(planFilterView(rows([3]), new Map([[4, 4], [5, 4], [6, 4]])))).toEqual(["1:ancestor", "2:ancestor", "3:match", "opened4x3@1", "4:opened", "5:opened", "6:opened"]);
    expect(show(planFilterView(rows([]), new Map()))).toEqual(["gap1-2-3-4-5-6@0"]);
  });

  it("keeps the rest of an opened gap open when a row in it is picked, and takes in a row that came between", () => {
    const opened = new Map([[4, 4], [6, 4]]); // 5는 펼 때 없던 줄(숨은 줄 보기)
    expect(show(planFilterView(rows([3], 4), opened))).toEqual(["1:ancestor", "2:ancestor", "3:match", "opened4x3@1", "4:kept", "5:opened", "6:opened"]);
    expect(show(planFilterView(rows([3, 4, 5, 6]), opened))).toEqual(["1:ancestor", "2:ancestor", "3:match", "4:match", "5:match", "6:match"]); // 모두 맞으면 머리도 없다
    expect(show(planFilterView(rows([]), new Map([[5, 5], [6, 5]])))).toEqual(["gap1-2-3-4@0", "opened5x2@0", "5:opened", "6:opened"]); // 앞 틈은 그대로 숨어 있다
  });
});

describe("planParagraphRows with a filtered view", () => {
  const show = (plan: ReturnType<typeof planParagraphRows>) =>
    plan.items.map((item) =>
      item.type === "paragraph" ? `${item.info.paragraph.id}${item.tone === "match" ? "" : `:${item.tone}`}` : item.type === "gap" ? `gap${item.ids.join("-")}` : item.type === "opened" ? `opened${item.group}` : `d${item.document.id}(${item.nMatches})`,
    );
  const filter = (matches: number[], openedGaps: number[] = []) => ({ matches: new Set(matches), openedGaps: new Map(openedGaps.map((id) => [id, openedGaps[0]])) });

  it("draws matches, their parent paragraphs and gap rows per document, and keys move over the matches only - not the toned parents", () => {
    const plan = planParagraphRows(DOCS, INDEX, view({ filter: filter([4]) }));

    expect(show(plan)).toEqual(["d1(1)", "gap1-2", "3:ancestor", "4", "gap5-6-7", "d2(0)"]);
    expect(plan.items.filter((item) => item.type === "document").map((item) => item.type === "document" && item.isEmpty === true)).toEqual([false, true]); // 맞는 것 없는 문서는 이름 줄만(P7)
    expect(plan.order).toEqual([4]);
    expect(plan.items.find((item) => item.type === "gap" && item.ids[0] === 5)).toMatchObject({ depth: 1 });
  });

  it("keeps the cursor paragraph, opens a pressed gap and does not let a folded paragraph hide a match", () => {
    const plan = planParagraphRows(DOCS, INDEX, view({ folds: folds([3]), keep: 9, filter: filter([4], [5, 6, 7]) }));

    expect(show(plan)).toEqual(["d1(1)", "gap1-2", "3:ancestor", "4", "opened5", "5:opened", "6:opened", "7:opened", "d2(0)", "8:ancestor", "9:kept"]);
    expect(plan.order).toEqual([4, 5, 6, 7, 9]);
  });

  it("keeps a folded document folded", () => {
    expect(show(planParagraphRows(DOCS, INDEX, view({ folds: folds([], [1]), filter: filter([4, 9]) })))).toEqual(["d1(1)", "d2(1)", "8:ancestor", "9"]);
  });
});

describe("foldEmptyDocuments", () => {
  // 문서 1 · 3 · 4 · 6은 맞는 것 없음, 2 · 5는 맞음 - 빈 문서가 둘 이상 이어진 3-4만 접힌다
  const docs = [1, 2, 3, 4, 5, 6].map((id) => makeDocument(id, "asis", `SOP-${id}`, [{ id: id * 10, level: 1, label: "1" }]));
  const plan = planParagraphRows(docs, buildParagraphIndex(docs), view({ filter: { matches: new Set([20, 50]), openedGaps: new Map() } }));
  const show = (items: ReturnType<typeof foldEmptyDocuments>) => items.map((item) => (item.type === "empties" ? `${item.isOpened === true ? "open" : "e"}${item.documents.map((document) => document.id).join("-")}` : item.type === "paragraph" ? item.info.paragraph.id : `${item.type[0]}${item.document.id}`));

  it("folds a run of two or more empty document heads into one row and leaves a lone one as it is", () => {
    expect(show(foldEmptyDocuments(plan.items, new Set(), null))).toEqual(["d1", "d2", 20, "e3-4", "d5", 50, "d6"]);
  });

  it("leaves an opened run and the run holding the document to scroll to unfolded", () => {
    expect(show(foldEmptyDocuments(plan.items, new Set([3, 4]), null))).toEqual(["d1", "d2", 20, "open3-4", "d3", "d4", "d5", 50, "d6"]); // 다시 접는 머리가 남는다
    expect(show(foldEmptyDocuments(plan.items, new Set(), 4))).toEqual(["d1", "d2", 20, "d3", "d4", "d5", 50, "d6"]);
  });

  it("returns the same items when nothing folds", () => {
    const unfiltered = planParagraphRows(docs, buildParagraphIndex(docs), view()).items;
    expect(foldEmptyDocuments(unfiltered, new Set(), null)).toBe(unfiltered);
  });
});

describe("listGapRows", () => {
  const document = makeDocument(9, "asis", "SOP-9", Array.from({ length: 10 }, (_, at) => ({ id: 100 + at, level: 1, label: at === 0 ? "" : `7.${at}`, title: at === 3 ? "x".repeat(200) : `Title ${at}` })));
  const ids = document.paragraphs.map((paragraph) => paragraph.id);

  it("shows only the rows next to the shown rows - two on each side between them, three on the one side at a document's edge", () => {
    expect(listGapRows(document, ids, "both")).toEqual({ head: ["Title 0", "7.1  Title 1"], tail: ["7.8  Title 8", "7.9  Title 9"], nMore: 6 });
    expect(listGapRows(document, ids, "after")).toMatchObject({ head: ["Title 0", "7.1  Title 1", "7.2  Title 2"], tail: [], nMore: 7 });
    expect(listGapRows(document, ids, "before")).toMatchObject({ head: [], tail: ["7.7  Title 7", "7.8  Title 8", "7.9  Title 9"], nMore: 7 });
  });

  it("does not repeat a row in a short gap and cuts a very long title", () => {
    expect(listGapRows(document, [101, 102, 103], "both")).toMatchObject({ head: ["7.1  Title 1", "7.2  Title 2"], tail: [expect.stringMatching(/^7\.3  x+…$/)], nMore: 0 });
    expect(listGapRows(document, [103], "both").head[0]).toHaveLength(120);
  });
});

describe("revealInFolds", () => {
  it("opens every folded paragraph above and the folded document, and keeps the same value when nothing is folded on the way", () => {
    const folded = folds([3, 8], [1]);

    expect(revealInFolds(folded, INDEX, 4)).toEqual(folds([8]));
    expect(revealInFolds(NONE, INDEX, 4)).toBe(NONE);
    expect(revealInFolds(folded, INDEX, 999)).toBe(folded);
  });
});

describe("listSelectedAncestors", () => {
  // 1 ─ 2 ─ 3, 1 ─ 4 (윗줄 id) - 두 Tree가 같은 윗줄 읽기(paragraph-model parentId)를 쓴다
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

  it("reads the parents of the paragraph index", () => {
    expect([...listSelectedAncestors(4, (id) => INDEX.get(id)?.parentId)]).toEqual([3]);
  });

  it("puts paragraphs picked only by their lines in the lower tone, not the ones picked themselves (P8)", () => {
    expect([...listPickAncestors({ cursor: 3, paragraphs: [3], titles: [] }, readParent)]).toEqual([3, 2, 1]);
    expect([...listPickAncestors({ cursor: 3, paragraphs: [3], titles: [3] }, readParent)]).toEqual([2, 1]);
    expect([...listPickAncestors({ cursor: 3, paragraphs: [3, 9], titles: [3] }, readParent)]).toEqual([9, 2, 1]); // 9는 줄만 골랐다
    expect(listPickAncestors({ cursor: null, paragraphs: [], titles: [] }, readParent).size).toBe(0);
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

describe("findHiddenSeam", () => {
  const hide = (ids: number[]) => DOCS.map((document) => ({ ...document, paragraphs: document.paragraphs.map((paragraph) => (ids.includes(paragraph.id) ? { ...paragraph, hidden: true } : paragraph)) }));
  const seam = (hidden: number[], id: number, extra: Partial<TreeView> = {}) => {
    const docs = hide(hidden);
    const plan = planParagraphRows(docs, buildParagraphIndex(docs), view(extra));
    const document = docs.find((one) => one.paragraphs.some((paragraph) => paragraph.id === id))!;
    return findHiddenSeam(plan, document, id);
  };

  it("is above the next shown paragraph, past hidden and folded ones", () => {
    expect(seam([2], 2)).toEqual({ type: "paragraph", id: 3, edge: "before" });
    expect(seam([3, 4], 3, { folds: folds([3]) })).toEqual({ type: "paragraph", id: 5, edge: "before" });
  });

  it("stays in its document - below the last shown paragraph, or below the head when none is shown", () => {
    expect(seam([7], 7)).toEqual({ type: "paragraph", id: 6, edge: "after" });
    expect(seam([8, 9], 9)).toEqual({ type: "document", id: 2, edge: "after" });
  });

  it("is nowhere when the Tree does not show the document", () => {
    expect(seam([8], 8, { documentIds: new Set([1]) })).toBeNull();
  });
});
