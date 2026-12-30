// 결과 표에서 바로 쓰기의 셈 - 다음 빈 칸의 차례 · 자리 수 · 쓴 글 겹치기 · 빈 칸만 거르기
import { describe, expect, it } from "vitest";

import type { PreviewRow, PreviewSheet } from "./api-export";
import { applyTexts, countMissing, filterMissingRows, findCellBelow, findFirstMissing, findNextMissing, findSideCell, getTextKey, isPartialCell, listRowKeys } from "./sheet-edit-model";

const row = (cardId: number | null, missing: number[], cells = ["7.1", "", ""]): PreviewRow => ({
  cells,
  meta: { paragraph_id: cardId ?? 99, mapping_id: cardId, card_id: cardId, edit_cols: cardId === null ? [] : [1, 2], missing_cols: missing, fill_cols: [], shared_cols: [0] },
});
const sheetOf = (...rows: PreviewRow[]): PreviewSheet => ({ name: "Restructuring", headers: ["Step", "Change summary", "Justification"], rows, total: rows.length, widths: [1, 1, 1], bands: [], column_keys: ["step_no", "change", "justification"] });
const SHEET = sheetOf(row(1, [1, 2]), row(2, []), row(null, []), row(3, [1]), row(1, [1, 2]));

describe("sheet editing", () => {
  it("walks one column to the bottom before the next column, skipping the other row of the same card", () => {
    expect(findNextMissing(SHEET, { row: "1#0", column: 1 })).toEqual({ row: "3#0", column: 1 });
    expect(findNextMissing(SHEET, { row: "3#0", column: 1 })).toEqual({ row: "1#1", column: 1 });
    expect(findNextMissing(SHEET, { row: "1#1", column: 1 })).toEqual({ row: "1#0", column: 2 });
    expect(findNextMissing(SHEET, { row: "1#0", column: 2 })).toBeNull();
    expect(findFirstMissing(SHEET, "justification")).toEqual({ row: "1#0", column: 2 });
  });

  it("goes to the cell right below, written or not, past what cannot be written here", () => {
    const window = { ...row(4, [], ["7.1", "old new", ""]), segments: { "1": [{ kind: "add" as const, text: "new" }] } };
    const deleted = { ...row(5, []), meta: { ...row(5, []).meta, edit_cols: [2] } as PreviewRow["meta"] };
    const sheet = sheetOf(row(1, [1, 2]), row(1, [1, 2]), row(2, [], ["7.1", "Kept.", "Kept."]), row(null, []), window, deleted, row(3, [1]));

    expect(findCellBelow(sheet, { row: "1#0", column: 1 })).toEqual({ row: "2#0", column: 1 });
    expect(findCellBelow(sheet, { row: "2#0", column: 1 })).toEqual({ row: "3#0", column: 1 });
    expect(findCellBelow(sheet, { row: "2#0", column: 2 })).toEqual({ row: "4#0", column: 2 });
    expect(findCellBelow(sheet, { row: "3#0", column: 1 })).toBeNull();
  });

  it("lays the written text over every row of the card, as plain text, and an emptied cell stays to be written", () => {
    const coloured = { ...row(1, [2], ["7.1", "old new", ""]), segments: { "1": [{ kind: "del" as const, text: "old " }, { kind: "add" as const, text: "new" }] } };
    const written = applyTexts(sheetOf(coloured, row(1, [1, 2])), new Map([["1:1", "Reworded."], ["1:2", ""]]));

    expect(written.rows.map((item) => item.cells[1])).toEqual(["Reworded.", "Reworded."]);
    expect(written.rows[0].segments).toEqual({});
    expect(written.rows.map((item) => item.meta?.missing_cols)).toEqual([[2], [2]]);
    expect(countMissing(written)).toBe(2);
  });

  it("lays a text only over rows holding the same cards when several To-be places share a row", () => {
    const together = (...ids: number[]): PreviewRow => ({ ...row(ids[0], [1]), meta: { ...row(ids[0], [1]).meta, card_ids: ids } as PreviewRow["meta"] });
    const sheet = sheetOf(together(1, 2), together(1, 3));

    expect(applyTexts(sheet, new Map([[getTextKey(sheet.rows[0], 1), "Both."]])).rows.map((item) => item.cells[1])).toEqual(["Both.", ""]);
  });

  it("keeps a cell whose To-be texts differ out of writing in place until one text is written over them", () => {
    const mixed: PreviewRow = { ...row(4, [], ["7.1", "A\nB", "Same."]), meta: { ...row(4, []).meta, card_ids: [4, 5], mixed_cols: [1], places: [{ card_id: 4, texts: { "1": "A" } }, { card_id: 5, texts: { "1": "B" } }] } as PreviewRow["meta"] };
    const sheet = sheetOf(row(1, [1]), mixed, row(3, [1]));

    expect([1, 2].map((column) => isPartialCell(mixed, column))).toEqual([true, false]);
    expect(findCellBelow(sheet, { row: "1#0", column: 1 })).toEqual({ row: "3#0", column: 1 });
    expect(findCellBelow(sheet, { row: "1#0", column: 2 })).toEqual({ row: "4#0", column: 2 });
    expect(isPartialCell(applyTexts(sheet, new Map([[getTextKey(mixed, 1), "One."]])).rows[1], 1)).toBe(false);
    expect(applyTexts(sheet, new Map([[getTextKey(mixed, 1), "One."]])).rows[1].meta?.places?.map((place) => place.texts)).toEqual([{}, {}]);
  });

  it("leaves only rows to write and those just written, and drops the faded look when the row above is gone", () => {
    const only = filterMissingRows(SHEET, new Set([2]));

    expect(listRowKeys(only.rows)).toEqual(["1#0", "2#0", "3#0", "1#1"]);
    expect(only.rows.map((item) => item.meta?.shared_cols)).toEqual([[], [0], [], [0]]);
    expect(only.total).toBe(4);
  });

  it("Tab goes to the cell beside it, only where the server lets a person write", () => {
    expect(findSideCell(SHEET, { row: "1#0", column: 1 }, false)).toEqual({ row: "1#0", column: 2 });
    expect(findSideCell(SHEET, { row: "1#0", column: 2 }, true)).toEqual({ row: "1#0", column: 1 });
    expect(findSideCell(SHEET, { row: "1#0", column: 2 }, false)).toBeNull();
  });
});
