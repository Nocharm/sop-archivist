// @vitest-environment node
import { describe, expect, it } from "vitest";

import { MAX_MOVING_ROWS, pickMovingRows, planClosingRun, type FoldSibling } from "./tree-motion";

const row = (depth: number): FoldSibling => ({ kind: "row", depth });
const BLOCK: FoldSibling = { kind: "block" };
const STOP: FoldSibling = { kind: "stop" };

describe("planClosingRun", () => {
  it("closes the deeper rows after a folded row and their text blocks, and stops at the next row as shallow", () => {
    // 접는 줄(깊이 0) 뒤: 1 · 2 · 글 덩이 · 1 · 0(형제)
    expect(planClosingRun([row(1), row(2), BLOCK, row(1), row(0), row(1)], 0, "subtree")).toEqual([0, 1, 2, 3]);
  });

  it("keeps the folded row's own text block open", () => {
    expect(planClosingRun([BLOCK, row(2), BLOCK], 1, "subtree")).toEqual([1, 2]);
  });

  it("closes everything up to the next document for a document head", () => {
    expect(planClosingRun([row(0), BLOCK, row(1), BLOCK, STOP, row(0)], -1, "subtree")).toEqual([0, 1, 2, 3]);
  });

  it("keeps a row that stays inside the fold (the As-is cursor) and its text block", () => {
    expect(planClosingRun([row(1), { kind: "row", depth: 1, isKept: true }, BLOCK, row(1), BLOCK], 0, "subtree")).toEqual([0, 3, 4]);
  });

  it("closes only the text block right after the row for a block close", () => {
    expect(planClosingRun([BLOCK, row(1)], 0, "block")).toEqual([0]);
    expect(planClosingRun([row(1)], 0, "block")).toEqual([]);
  });

  it("reads the siblings lazily and stops at the first one outside", () => {
    let read = 0;
    function* siblings(): Generator<FoldSibling> {
      for (const sibling of [row(1), row(0), row(1), row(1)]) {
        read += 1;
        yield sibling;
      }
    }

    expect(planClosingRun(siblings(), 0, "subtree")).toEqual([0]);
    expect(read).toBe(2);
  });
});

describe("pickMovingRows", () => {
  const VIEW = { top: 100, bottom: 400 };
  const box = (top: number) => ({ top, bottom: top + 30 });

  it("moves only the rows on screen and stops reading below the view", () => {
    const tops = [40, 80, 120, 390, 420, 450];
    const read: number[] = [];

    const moving = pickMovingRows(tops.length, (at) => {
      read.push(at);
      return box(tops[at]);
    }, VIEW);

    expect(moving).toEqual([1, 2, 3]);
    expect(read).toEqual([0, 1, 2, 3, 4]);
  });

  it("moves at most the cap - a long unfold opens its first rows only", () => {
    const moving = pickMovingRows(500, (at) => box(100 + at), { top: 0, bottom: 10_000 });

    expect(moving).toHaveLength(MAX_MOVING_ROWS);
    expect(moving[0]).toBe(0);
  });
});
