// 다시 읽기 창 보이기 규칙 시험 - 행 접기 · 숫자 줄 · 위험 색 · 바뀐 것 없음 · 칸 톤.
import { describe, expect, it } from "vitest";

import type { RereadCounts, RereadRow } from "./api-documents";
import { isRereadDanger, isRereadNoChange, listRereadCounts, planRereadRows, readRereadTones, REREAD_FIRST_ROWS } from "./reread-model";

function makeRow(index: number): RereadRow {
  const node = { path: `${index}`, label: `${index}.`, title: `Section ${index}`, mappings: 0 };
  return { change: "added", before: null, after: { ...node, moved_in: 0 } };
}

const COUNTS: RereadCounts = {
  sections_before: 84,
  sections_after: 107,
  mappings_kept: 40,
  mappings_moved: 3,
  mappings_merged: 0,
  mappings_removed: 0,
  edits_removed: 0,
};

describe("planRereadRows", () => {
  it("shows the first rows and counts the folded ones with the server overflow", () => {
    // 준비
    const rows = Array.from({ length: 12 }, (_, index) => makeRow(index));

    // 실행
    const plan = planRereadRows({ rows, more_rows: 5 }, false);

    // 확인
    expect(plan.rows).toHaveLength(REREAD_FIRST_ROWS);
    expect(plan.hiddenCount).toBe(12 - REREAD_FIRST_ROWS + 5);
    expect(plan.canExpand).toBe(true);
  });

  it("shows every received row when expanded - only the server overflow stays hidden", () => {
    const rows = Array.from({ length: 12 }, (_, index) => makeRow(index));

    const plan = planRereadRows({ rows, more_rows: 5 }, true);

    expect(plan.rows).toHaveLength(12);
    expect(plan.hiddenCount).toBe(5);
    expect(plan.canExpand).toBe(false);
  });

  it("has nothing to fold when the rows fit", () => {
    const rows = Array.from({ length: 3 }, (_, index) => makeRow(index));

    const plan = planRereadRows({ rows, more_rows: 0 }, false);

    expect(plan.rows).toHaveLength(3);
    expect(plan.hiddenCount).toBe(0);
    expect(plan.canExpand).toBe(false);
  });
});

describe("listRereadCounts", () => {
  it("lists all six lines even when the values are zero", () => {
    const lines = listRereadCounts(COUNTS);

    expect(lines.map((line) => line.key)).toEqual(["sections", "kept", "moved", "merged", "removed", "edits"]);
    expect(lines[0]).toEqual({ key: "sections", before: 84, value: 107, isLoss: false });
    expect(lines.every((line) => !line.isLoss)).toBe(true);
  });

  it("marks removed mappings and removed structure edits as a loss", () => {
    const lines = listRereadCounts({ ...COUNTS, mappings_removed: 2, edits_removed: 1 });

    expect(lines.filter((line) => line.isLoss).map((line) => line.key)).toEqual(["removed", "edits"]);
  });
});

describe("isRereadDanger", () => {
  it("is danger-toned only when mappings would be removed", () => {
    expect(isRereadDanger(COUNTS)).toBe(false);
    expect(isRereadDanger({ mappings_removed: 1 })).toBe(true);
  });
});

describe("isRereadNoChange", () => {
  it("reads the server's changed flag", () => {
    expect(isRereadNoChange({ changed: false })).toBe(true);
    expect(isRereadNoChange({ changed: true })).toBe(false);
  });
});

describe("readRereadTones", () => {
  it("marks the after cell of added and changed nodes and the before cell of removed ones", () => {
    expect(readRereadTones({ change: "added" })).toEqual({ before: "plain", after: "added" });
    expect(readRereadTones({ change: "changed" })).toEqual({ before: "plain", after: "changed" });
    expect(readRereadTones({ change: "removed" })).toEqual({ before: "gone", after: "plain" });
  });
});
