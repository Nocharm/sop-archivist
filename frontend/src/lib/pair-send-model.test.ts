// 짝 표 순수 함수 - 나란히 · 밀기 · 당기기 · 바꾸기 · 얹기 · 떼기 · 묶기 · 보낼 짝(설계 2026-12-15 pair-send 4.1 · P12 As-is 고정)
import { describe, expect, it } from "vitest";

import type { SourceRef, TargetInput } from "./api-assign";
import {
  buildPairRows, canJoin, canPull, canStack, EMPTY_ROW_HISTORY, recordRows, stepRows, countPairRows, isStackIntoGap, listPairItems, planPairs, pullUp, pushDown, pushRows, readPairMode, setJoined, stackUp, startSentChoice, swapTobe, unstack,
  type PairRow,
} from "./pair-send-model";

const cells = (rows: PairRow[]) => rows.map((row) => [row.asis, row.tobe, row.isJoined ? "j" : ""]);
const asisColumn = (rows: PairRow[]) => rows.map((row) => row.asis);
const groupsOf = (rows: PairRow[]) => planPairs(rows).groups.map((group) => [group.asis, group.tobe]);
const src = (n: number): SourceRef[] => Array.from({ length: n }, (_, at) => ({ kind: "paragraph" as const, id: 100 + at }));
const tgt = (n: number): TargetInput[] => Array.from({ length: n }, (_, at) => ({ kind: "paragraph" as const, id: 200 + at }));

describe("buildPairRows", () => {
  it("pairs in tree order and leaves the longer side's tail without a partner", () => {
    expect(cells(buildPairRows(3, 2))).toEqual([[0, [0], ""], [1, [1], ""], [2, [], ""]]);
    expect(cells(buildPairRows(1, 3))).toEqual([[0, [0], ""], [null, [1], ""], [null, [2], ""]]);
  });
});

describe("As-is stays in tree order", () => {
  it("no To-be move shifts an As-is row", () => {
    const start = buildPairRows(4, 5);
    const moves = [pushDown(start, 1), pullUp(pushDown(start, 1), 2), swapTobe(start, 0, 3), stackUp(start, 2), unstack(stackUp(start, 2), 1)];
    for (const rows of moves) expect(asisColumn(rows).slice(0, 4)).toEqual([0, 1, 2, 3]);
  });
});

describe("pushDown / pullUp", () => {
  it("opens a gap in the To-be column and moves the rest down a row", () => {
    expect(cells(pushDown(buildPairRows(3, 3), 1))).toEqual([[0, [0], ""], [1, [], ""], [2, [1], ""], [null, [2], ""]]);
  });
  it("pull undoes a push", () => {
    const start = buildPairRows(4, 4);
    expect(pullUp(pushDown(start, 2), 3)).toEqual(start);
  });
  it("pull does nothing when the cell above is filled", () => {
    const start = buildPairRows(3, 3);
    expect(pullUp(start, 1)).toEqual(start);
  });
  it("pushes several checked rows at once, each opening its own gap", () => {
    const rows = pushRows(buildPairRows(4, 4), [1, 2]);
    expect(rows.map((row) => row.tobe)).toEqual([[0], [], [1], [], [2], [3]]);
  });
  it("ignores an empty cell", () => {
    const rows = buildPairRows(2, 1);
    expect(pushDown(rows, 1)).toEqual(rows);
  });
  it("folds empty To-be rows past the last As-is", () => {
    const rows = pullUp(pushDown(buildPairRows(2, 3), 2), 3);
    expect(rows).toHaveLength(3);
  });
});

describe("swapTobe", () => {
  it("swaps only the To-be cells", () => {
    expect(cells(swapTobe(buildPairRows(3, 3), 0, 2))).toEqual([[0, [2], ""], [1, [1], ""], [2, [0], ""]]);
  });
});

describe("stack · unstack - 1:2 without moving As-is", () => {
  it("puts a To-be on the row above and pulls the rest of the To-be up", () => {
    const rows = stackUp(buildPairRows(4, 5), 3);
    expect(rows.map((row) => row.tobe)).toEqual([[0], [1], [2, 3], [4]]);
    expect(groupsOf(rows)).toEqual([[[0], [0]], [[1], [1]], [[2], [2, 3]], [[3], [4]]]);
  });
  it("stacks again from the same row - 1:3", () => {
    const rows = stackUp(stackUp(buildPairRows(2, 4), 1), 1);
    expect(rows.map((row) => row.tobe)).toEqual([[0, 1, 2], [3]]);
  });
  it("cannot stack on the first row or from an empty cell", () => {
    const rows = pushDown(buildPairRows(3, 3), 1);
    expect(canStack(rows, 0)).toBe(false);
    expect(canStack(rows, 1)).toBe(false);
  });
  it("a pushed To-be goes back up into the empty cell - the same as pulling up", () => {
    const start = buildPairRows(3, 3);
    const rows = pushDown(start, 1);
    expect(isStackIntoGap(rows, 2)).toBe(true);
    expect(isStackIntoGap(start, 2)).toBe(false);
    expect(stackUp(rows, 2)).toEqual(start);
    expect(stackUp(rows, 2)).toEqual(pullUp(rows, 2));
  });
  it("does not break a join (2:1) by going up into its empty cell", () => {
    const rows = setJoined(pushDown(buildPairRows(3, 3), 1), 1, true);
    expect(canStack(rows, 2)).toBe(false);
    expect(stackUp(rows, 2)).toEqual(rows);
  });
  it("a To-be past the last As-is stacks onto the last pair", () => {
    const rows = stackUp(buildPairRows(2, 3), 2);
    expect(groupsOf(rows)).toEqual([[[0], [0]], [[1], [1, 2]]]);
    expect(planPairs(rows).leftTobe).toEqual([]);
  });
  it("unstack undoes a stack", () => {
    const start = buildPairRows(4, 5);
    expect(unstack(stackUp(start, 3), 2)).toEqual(start);
  });
});

describe("join - 2:1", () => {
  it("joins an As-is left by a To-be push to the pair above, then 1:1 goes on", () => {
    const rows = setJoined(pushDown(buildPairRows(3, 3), 1), 1, true);
    expect(groupsOf(rows)).toEqual([[[0, 1], [0]], [[2], [1]]]);
    expect(planPairs(rows).leftTobe).toEqual([2]);
  });
  it("cannot join a full row, the first row or a To-be-only row", () => {
    expect(canJoin(buildPairRows(2, 2), 1)).toBe(false);
    expect(canJoin(buildPairRows(2, 1).slice(1), 0)).toBe(false);
    expect(canJoin(buildPairRows(1, 2), 1)).toBe(false);
  });
  it("drops the join when a later move fills the row", () => {
    let rows = setJoined(pushDown(buildPairRows(3, 3), 1), 1, true);
    rows = pullUp(rows, 2);
    expect(rows.some((row) => row.isJoined)).toBe(false);
  });
});

describe("listPairItems", () => {
  it("leaves the unmatched out and skips already-sent sources on Skip it", () => {
    const plan = planPairs(buildPairRows(3, 2));
    expect(listPairItems(plan, src(3), tgt(2), new Set())).toEqual([
      { sources: [{ kind: "paragraph", id: 100 }], targets: [{ kind: "paragraph", id: 200 }] },
      { sources: [{ kind: "paragraph", id: 101 }], targets: [{ kind: "paragraph", id: 201 }] },
    ]);
    expect(listPairItems(plan, src(3), tgt(2), new Set([0])).map((item) => item.sources[0].id)).toEqual([101]);
    expect(plan.leftAsis).toEqual([2]);
  });
  it("counts saved rows as sources × targets per pair", () => {
    const items = listPairItems(planPairs(stackUp(buildPairRows(2, 3), 2)), src(2), tgt(3), new Set());
    expect(countPairRows(items)).toBe(3);
  });
});

describe("sent choice", () => {
  it("defaults by the button that opened the dialog", () => {
    expect(startSentChoice("set")).toBe("replace");
    expect(startSentChoice("add")).toBe("add");
    expect(readPairMode("skip", "add")).toBe("set");
    expect(readPairMode(null, "add")).toBe("add");
  });
});

describe("scale", () => {
  it("pushes, stacks and plans 2,000 rows quickly", () => {
    const start = performance.now();
    let rows = buildPairRows(2000, 2000);
    for (let at = 0; at < 20; at += 1) rows = pushDown(rows, at * 90);
    for (let at = 1; at < 20; at += 1) rows = stackUp(rows, at * 95);
    const plan = planPairs(rows);
    const elapsed = performance.now() - start;
    expect(plan.groups.length + plan.leftAsis.length).toBeGreaterThan(1900);
    expect(elapsed).toBeLessThan(150);
  });
});

describe("pull - back from a push", () => {
  it("pulling on the empty row a push left closes it and the To-be below come up together", () => {
    const start = buildPairRows(4, 4);
    const pushed = pushDown(start, 1);
    expect(pushed[1].tobe).toEqual([]);
    expect(pullUp(pushed, 1)).toEqual(start);
    expect(pullUp(pushed, 2)).toEqual(start);
  });
  it("does nothing on an empty row with no To-be below, or a full row under a full row", () => {
    const rows = pushDown(buildPairRows(3, 1), 0);
    expect(canPull(rows, 0)).toBe(true);
    const ends = buildPairRows(3, 1);
    expect(canPull(ends, 1)).toBe(false);
    expect(pullUp(ends, 1)).toEqual(ends);
    expect(canPull(buildPairRows(3, 3), 2)).toBe(false);
  });
});

describe("undo · redo inside the window", () => {
  it("steps back and forth through the table and a new change drops the redo", () => {
    const a = buildPairRows(3, 3);
    const b = pushDown(a, 0);
    const c = stackUp(b, 2);
    const history = recordRows(recordRows(EMPTY_ROW_HISTORY, a), b);
    const back = stepRows(history, c, false);
    expect(back?.rows).toEqual(b);
    const again = stepRows(back?.history ?? EMPTY_ROW_HISTORY, b, true);
    expect(again?.rows).toEqual(c);
    expect(stepRows(EMPTY_ROW_HISTORY, a, false)).toBeNull();
    expect(recordRows(back?.history ?? EMPTY_ROW_HISTORY, b).future).toEqual([]);
  });
});
