// 표째 잇기(F4) - 판정의 사본은 rule-cases.test.ts가 서버와 대조하고, 여기서는 저장 요청 · 묻는 수 · 미리보기 글 · 까닭을 본다
import { describe, expect, it } from "vitest";

import type { GroupSaveInput, TargetInput } from "./api-sop";
import { MESSAGES } from "./i18n-messages";
import { planPairLink } from "./pair-link-model";
import { applyTableLinkSave, countDroppedCellLinks, isCellTextSame, planTableLink, readNewTableSide, readTableLinkNote, readWholeTableWhy, type TableLinkSide } from "./table-link-model";

const cell = (id: number, row: number, col: number, text: string) => ({ id, row, col, lang: "ko", text });
const OLD: TableLinkSide = { rows: 2, cols: 2, cells: [cell(1, 0, 0, "합성 항목"), cell(2, 0, 1, "합성 값"), cell(3, 1, 0, "합성 압력"), cell(4, 1, 1, "합성 결과")] };
const echo = (id: number, sources: number[], over: Partial<TargetInput> = {}): TargetInput => ({ key: `t${id}`, id, revision: 1, kind: "sentence", source_unit_ids: sources, ...over });
const body = (targets: TargetInput[], removed: number[] = []): GroupSaveInput => ({ action: "confirm", hold_reason: "", units: [{ unit_id: 9, revision: 1, disposition: "assigned", move_target_code: "", reason: "" }], targets, removed_target_ids: removed });

describe("planTableLink", () => {
  it("is as_is when the cell text differs only by number, bullet, blank or closing period", () => {
    const loose: TableLinkSide = { rows: 2, cols: 2, cells: [cell(11, 0, 0, "1.1 합성 항목"), cell(12, 0, 1, "합성 값."), cell(13, 1, 0, "• 합성 압력"), cell(14, 1, 1, "합성  결과")] };
    expect(planTableLink(OLD, loose)).toEqual({ changeType: "as_is", cellLinks: [[11, 1], [12, 2], [13, 3], [14, 4]], changedCells: [], gridChange: null });
  });
});

describe("isCellTextSame", () => {
  it("compares an automatic number in the number cell both with and without it, like the server", () => {
    expect(isCellTextSame("가. 합성 항목", "가. 합성 항목", 3)).toBe(true);
    expect(isCellTextSame("가. 합성 항목", "합성 항목", 3)).toBe(true);
    expect(isCellTextSame("가. 합성 항목", "나. 합성 항목", 3, 3)).toBe(true);
    expect(isCellTextSame("가. 합성 항목", "나. 합성 항목", 3)).toBe(false);
  });
});

describe("readTableLinkNote", () => {
  it("says no change, the changed cell count or the grid change", () => {
    const same = { rows: 2, cols: 2, cells: OLD.cells.map((item) => ({ ...item, id: item.id + 10 })) };
    expect(readTableLinkNote(planTableLink(OLD, same))).toEqual({ key: "assign.tableLink.noteSame" });
    const changed = { ...same, cells: same.cells.map((item) => (item.id === 14 ? { ...item, text: "합성 결과 범위" } : item)) };
    expect(readTableLinkNote(planTableLink(OLD, changed))).toEqual({ key: "assign.tableLink.noteCells", vars: { n: 1 } });
    expect(readTableLinkNote(planTableLink(OLD, { rows: 3, cols: 2, cells: [] }))).toEqual({ key: "assign.tableLink.noteGrid", vars: { from: "2x2", to: "3x2" } });
    expect(readTableLinkNote(planTableLink(OLD, { ...same, cells: same.cells.slice(0, 3) }))).toEqual({ key: "assign.tableLink.noteChanged" });
  });
  it("has the notes in both languages", () => {
    for (const key of ["assign.tableLink.noteSame", "assign.tableLink.noteCells", "assign.tableLink.noteChanged", "assign.tableLink.noteGrid"]) {
      expect([MESSAGES.en[key], MESSAGES.ko[key]].every(Boolean)).toBe(true);
    }
    expect(MESSAGES.ko["assign.tableLink.noteSame"]).toBe("표째 · 변경 없음");
  });
});

describe("applyTableLinkSave", () => {
  it("puts each Old cell on its New cell in the same request (F4-R2)", () => {
    const saved = applyTableLinkSave(body([echo(40, [9], { kind: "table" }), echo(41, []), echo(42, [])]), { cellLinks: [[41, 1], [42, 2]], oldCellIds: [1, 2] });
    expect(saved.targets.map((target) => [target.id, target.source_unit_ids])).toEqual([[40, [9]], [41, [1]], [42, [2]]]);
    expect(saved.removed_target_ids).toEqual([]);
  });
  it("takes Old cells off every other sentence - a sentence left with no source goes back unassigned (F4-R7)", () => {
    const saved = applyTableLinkSave(body([echo(40, [9], { kind: "table" }), echo(41, [1]), echo(50, [1]), echo(51, [2, 77])], [60]), { cellLinks: [[41, 1]], oldCellIds: [1, 2] });
    expect(saved.targets.map((target) => [target.id, target.source_unit_ids])).toEqual([[40, [9]], [41, [1]], [51, [77]]]);
    expect(saved.removed_target_ids).toEqual([60, 50]);
  });
  it("keeps another Old row linked to a New cell beside the table cell", () => {
    const saved = applyTableLinkSave(body([echo(41, [77])]), { cellLinks: [[41, 1]], oldCellIds: [1] });
    expect(saved.targets[0].source_unit_ids).toEqual([77, 1]);
  });
});

describe("countDroppedCellLinks", () => {
  it("counts the Old cell links the whole-table link would take away", () => {
    const save = { cellLinks: [[41, 1]] as Array<[number, number]>, oldCellIds: [1, 2] };
    expect(countDroppedCellLinks(save, [{ targetId: 41, sourceIds: [1] }, { targetId: 50, sourceIds: [1, 77] }, { targetId: 51, sourceIds: [2] }, { targetId: 52, sourceIds: [77] }])).toBe(2);
    expect(countDroppedCellLinks(save, [{ targetId: 41, sourceIds: [1] }])).toBe(0);
  });
});

describe("readWholeTableWhy", () => {
  it("links one Old table row only", () => {
    expect(readWholeTableWhy({ isOldTable: true, isMany: false })).toBeNull();
    expect(readWholeTableWhy({ isOldTable: false, isMany: false })).toBe("assign.tableLink.whyNotTable");
    expect(readWholeTableWhy({ isOldTable: true, isMany: true })).toBe("assign.tableLink.whyMany");
  });
});

describe("readNewTableSide", () => {
  it("leaves out cell translations that have no source piece in the New document", () => {
    const side = readNewTableSide({ rows: 1, cols: 1, cells: [
      { target_id: 41, row: 0, col: 0, lang: "ko", text: "합성 항목", status: "unassigned", source_unit_ids: [], new_unit_id: 501 },
      { target_id: 42, row: 0, col: 0, lang: "en", text: "Item", status: "unassigned", source_unit_ids: [], new_unit_id: null },
    ] });
    expect(side.cells.map((item) => item.id)).toEqual([41]);
  });
});

describe("an Old table pair (C1)", () => {
  it("goes onto the same New table, both halves", () => {
    const plan = planPairLink({ olds: [{ id: 9, lang: "neutral", pair_id: 3 }, { id: 10, lang: "neutral", pair_id: 3 }], news: [{ key: 40, lang: "neutral", partner_target_id: null }] });
    expect(plan.sourcesByTarget.get(40)).toEqual([9, 10]);
  });
});
