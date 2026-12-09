// 섹션 글 안의 묶음 줄 계획(G1) - 묶음 줄은 첫 줄 앞에 한 번, 처음엔 접힘, 연 묶음 · 찾기에 걸린 줄이 든 묶음만 줄을 보인다.
import { describe, expect, it } from "vitest";

import type { TobeNode } from "./api-assign";
import { mapGroupHolders, planNodeLineRows } from "./tobe-group-model";

const node = (id: number, parent: number, label: string): TobeNode => ({
  id, parent_id: parent, path: `ch3/${label}`, level: "line", label, title: "", title_fallback: false, is_section: false, n_lines: 1, head_text: "",
});
const GROUPS = new Map([[11, node(11, 10, "A")], [12, node(12, 10, "B")], [13, node(13, 12, "B-1")]]);
const LINES = [
  { id: 1, node_id: 10 }, // 섹션에 바로 든 줄
  { id: 2, node_id: 11 },
  { id: 3, node_id: 11 },
  { id: 4, node_id: 12 },
  { id: 5, node_id: 13 },
];
const shape = (rows: ReturnType<typeof planNodeLineRows<(typeof LINES)[number]>>) =>
  rows.map((row) => (row.type === "group" ? `[${row.node.label}${row.isOpen ? " open" : ""} ${row.nLines} d${row.depth}]` : row.line.id));

describe("planNodeLineRows", () => {
  it("puts a closed group row before the first line of each group and keeps the section's own lines", () => {
    expect(shape(planNodeLineRows(LINES, GROUPS, new Set()))).toEqual([1, "[A 2 d0]", "[B 1 d0]"]);
  });

  it("shows the lines of an opened group only", () => {
    expect(shape(planNodeLineRows(LINES, GROUPS, new Set([11])))).toEqual([1, "[A open 2 d0]", 2, 3, "[B 1 d0]"]);
  });

  it("opens a group whose line was found by search without changing what the person opened", () => {
    expect(shape(planNodeLineRows(LINES, GROUPS, new Set(), new Set([4])))).toEqual([1, "[A 2 d0]", "[B open 1 d0]", 4, "[B-1 1 d1]"]);
  });

  it("hides a sub-group with its closed parent group and opens both for a found line inside the sub-group", () => {
    expect(shape(planNodeLineRows(LINES, GROUPS, new Set([13])))).toEqual([1, "[A 2 d0]", "[B 1 d0]"]);
    expect(shape(planNodeLineRows(LINES, GROUPS, new Set([12])))).toEqual([1, "[A 2 d0]", "[B open 1 d0]", 4, "[B-1 1 d1]"]);
    expect(shape(planNodeLineRows(LINES, GROUPS, new Set(), new Set([5])))).toEqual([1, "[A 2 d0]", "[B open 1 d0]", 4, "[B-1 open 1 d1]", 5]);
  });

  it("maps every group, sub-groups too, to the section row that holds it", () => {
    const section: TobeNode = { ...node(10, 1, "2.1"), level: "step", is_section: true };
    expect([...mapGroupHolders([section, ...GROUPS.values()])]).toEqual([[11, 10], [12, 10], [13, 10]]);
  });

  it("leaves a section without groups as it was", () => {
    expect(shape(planNodeLineRows(LINES, new Map(), new Set()))).toEqual([1, 2, 3, 4, 5]);
  });
});
