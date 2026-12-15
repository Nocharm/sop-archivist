// 짝 표 순수 함수 - 나란히 · 밀기 · 당기기 · 스왑 · 묶기 · 보낼 짝(설계 2026-12-15 pair-send 4.1)
import { describe, expect, it } from "vitest";

import type { SourceRef, TargetInput } from "./api-assign";
import {
  buildPairRows, canJoin, countPairRows, listPairItems, planPairs, pullUp, pushDown, pushRows, readPairMode, setJoined, startSentChoice, swapTobe, type PairRow,
} from "./pair-send-model";

const cells = (rows: PairRow[]) => rows.map((row) => [row.asis, row.tobe, row.isJoined ? "j" : ""]);
const src = (n: number): SourceRef[] => Array.from({ length: n }, (_, at) => ({ kind: "paragraph" as const, id: 100 + at }));
const tgt = (n: number): TargetInput[] => Array.from({ length: n }, (_, at) => ({ kind: "paragraph" as const, id: 200 + at }));

describe("buildPairRows", () => {
  it("pairs in tree order and leaves the longer side's tail without a partner", () => {
    expect(cells(buildPairRows(3, 2))).toEqual([[0, 0, ""], [1, 1, ""], [2, null, ""]]);
    expect(cells(buildPairRows(1, 3))).toEqual([[0, 0, ""], [null, 1, ""], [null, 2, ""]]);
  });
});

describe("pushDown / pullUp", () => {
  it("opens a gap on one side and moves the rest of that side down a row", () => {
    const rows = pushDown(buildPairRows(3, 3), 1, "tobe");
    expect(cells(rows)).toEqual([[0, 0, ""], [1, null, ""], [2, 1, ""], [null, 2, ""]]);
  });
  it("pull undoes a push", () => {
    const start = buildPairRows(4, 4);
    expect(pullUp(pushDown(start, 2, "asis"), 3, "asis")).toEqual(start);
  });
  it("pull does nothing when the cell above is filled", () => {
    const start = buildPairRows(3, 3);
    expect(pullUp(start, 1, "tobe")).toEqual(start);
  });
  it("pushes several checked rows at once, each opening its own gap", () => {
    const rows = pushRows(buildPairRows(4, 4), [1, 2], "tobe");
    expect(cells(rows)).toEqual([[0, 0, ""], [1, null, ""], [2, 1, ""], [3, null, ""], [null, 2, ""], [null, 3, ""]]);
  });
  it("drops a row left empty on both sides - the pairing does not change", () => {
    const rows = pushRows(buildPairRows(4, 4), [1, 3], "tobe");
    expect(cells(rows).map((row) => row[1])).toEqual([0, null, 1, 2, 3]);
  });
  it("ignores an empty cell", () => {
    const rows = buildPairRows(2, 1);
    expect(pushDown(rows, 1, "tobe")).toEqual(rows);
  });
});

describe("swapTobe", () => {
  it("swaps only the To-be cells - As-is stays in tree order", () => {
    expect(cells(swapTobe(buildPairRows(3, 3), 0, 2))).toEqual([[0, 2, ""], [1, 1, ""], [2, 0, ""]]);
  });
});

describe("join", () => {
  it("joins a one-sided row to the pair above - 1:2", () => {
    const rows = setJoined(buildPairRows(2, 3), 2, true);
    const plan = planPairs(rows);
    expect(plan.groups.map((group) => [group.asis, group.tobe])).toEqual([[[0], [0]], [[1], [1, 2]]]);
    expect(plan.leftTobe).toEqual([]);
  });
  it("joins an As-is left by a To-be push - 2:1, then 1:1 goes on", () => {
    let rows = pushDown(buildPairRows(3, 3), 1, "tobe");
    rows = setJoined(rows, 1, true);
    const plan = planPairs(rows);
    expect(plan.groups.map((group) => [group.asis, group.tobe])).toEqual([[[0, 1], [0]], [[2], [1]]]);
    expect(plan.leftTobe).toEqual([2]);
  });
  it("cannot join a full row or the first row", () => {
    const rows = buildPairRows(2, 2);
    expect(canJoin(rows, 1)).toBe(false);
    expect(canJoin(buildPairRows(1, 2).slice(1), 0)).toBe(false);
  });
  it("drops the join when a later move fills the row", () => {
    let rows = setJoined(buildPairRows(2, 3), 2, true);
    rows = pushDown(rows, 0, "asis");
    expect(rows.every((row) => !row.isJoined || row.asis === null || row.tobe === null)).toBe(true);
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
    const items = listPairItems(planPairs(setJoined(buildPairRows(2, 3), 2, true)), src(2), tgt(3), new Set());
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
  it("pushes and plans 2,000 rows quickly", () => {
    const start = performance.now();
    let rows = buildPairRows(2000, 2000);
    for (let at = 0; at < 20; at += 1) rows = pushDown(rows, at * 90, "tobe");
    const plan = planPairs(rows);
    const elapsed = performance.now() - start;
    expect(plan.groups.length + plan.leftAsis.length).toBe(2000);
    expect(elapsed).toBeLessThan(150);
  });
});
