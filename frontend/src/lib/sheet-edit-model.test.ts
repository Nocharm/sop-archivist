// 결과 표에서 바로 쓰기의 셈 - 다음 빈 칸의 차례 · 자리 수 · 쓴 글 겹치기 · 빈 칸만 거르기
import { describe, expect, it } from "vitest";

import type { PreviewRow, PreviewSheet } from "./api-export";
import { applyTexts, countMissing, filterMissingRows, findCellBelow, findFirstMissing, findNextMissing, findSideCell, getShapeKey, getTextKey, holdSplit, isPartialCell, isSplitCell, listRowKeys, readCellText } from "./sheet-edit-model";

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

  describe("a cell split by To-be", () => {
    /** 카드 4 · 5 · 6 - Change summary는 줄마다, Justification은 하나 */
    const makeSplit = (texts: string[], missing: number[] = []): PreviewRow => ({
      ...row(4, missing, ["7.1", "Excel text", "Same."]),
      meta: { ...row(4, missing).meta, card_ids: [4, 5, 6].slice(0, texts.length), groups: texts.map(() => ({ docs: [], steps: [] })), mixed_cols: [1], places: texts.map((text, at) => ({ card_id: at + 4, texts: { "1": text } })) } as PreviewRow["meta"],
    });
    const split = makeSplit(["A", "B", ""]);
    const sheet = sheetOf(row(1, [1]), split, row(3, [1]));
    const shapes = new Map([[getShapeKey(split), { groups: split.meta?.groups ?? [], places: split.meta?.places ?? [] }]]);
    const readLines = (item: PreviewRow) => [4, 5, 6].map((card) => readCellText(item, { column: 1, card }));

    it("walks its lines one by one, blank ones too, past a coloured one", () => {
      const at = (card?: number) => ({ row: "4#0", column: 1, ...(card === undefined ? {} : { card }) });
      const coloured = sheetOf(row(1, [1]), { ...split, meta: { ...split.meta, places: split.meta?.places?.map((place) => (place.card_id === 5 ? { ...place, segments: { "1": [{ kind: "add" as const, text: "B" }] } } : place)) } as PreviewRow["meta"] });

      expect(findCellBelow(sheet, { row: "1#0", column: 1 })).toEqual(at(4));
      expect([4, 5].map((card) => findCellBelow(sheet, at(card)))).toEqual([at(5), at(6)]);
      expect(findCellBelow(sheet, at(6))).toEqual({ row: "3#0", column: 1 });
      expect(findCellBelow(sheet, { row: "1#0", column: 2 })).toEqual({ row: "4#0", column: 2 });
      expect(findCellBelow(coloured, at(4))).toEqual(at(6));
      expect(findSideCell(sheet, at(5), false)).toEqual({ row: "4#0", column: 2 });
      expect(findSideCell(sheet, { row: "4#0", column: 2 }, true)).toEqual(at(4));
    });

    it("is written in place only line by line - one text over all, or a text cut at the Excel limit, is for the window", () => {
      expect([undefined, 4, 6, 9].map((card) => isPartialCell(split, 1, card))).toEqual([true, false, false, true]);
      expect(isPartialCell({ ...split, over_limit: [1] }, 1, 4)).toBe(true);
    });

    it("changes only the written line, and joins once every line says the same", () => {
      const one = applyTexts(sheet, new Map([[getTextKey(split, 1, 5), "New"]])).rows[1];
      const all = applyTexts(sheet, new Map([[getTextKey(split, 1, 5), "A"], [getTextKey(split, 1, 6), "A"]])).rows[1];

      expect([readLines(one), isSplitCell(one, 1)]).toEqual([["A", "New", ""], true]);
      expect([all.cells[1], isSplitCell(all, 1)]).toEqual(["A", false]);
    });

    it("stays split while a line is being written, even when the server already sent one text", () => {
      const joined: PreviewRow = { ...row(4, [], ["7.1", "A", "Same."]), meta: { ...row(4, []).meta, card_ids: [4, 5, 6] } as PreviewRow["meta"] };
      const cell = { row: "4#0", column: 1, card: 5 };
      const held = holdSplit(sheetOf(joined), cell, shapes).rows[0];

      expect([readLines(held), isSplitCell(held, 1), held.meta?.places?.length]).toEqual([["A", "A", "A"], true, 3]);
      expect(isSplitCell(holdSplit(sheetOf(joined), null, shapes).rows[0], 1)).toBe(false); // 떠나면 합친다
      expect(readLines(applyTexts(sheetOf(joined), new Map([[getTextKey(joined, 1, 5), "B"]]), shapes).rows[0])).toEqual(["A", "B", "A"]);
    });

    it("becomes one cell when one text is written over them", () => {
      const written = applyTexts(sheet, new Map([[getTextKey(split, 1), "One."]])).rows[1];

      expect([written.cells[1], isPartialCell(written, 1)]).toEqual(["One.", false]);
      expect(written.meta?.places?.map((place) => place.texts)).toEqual([{}, {}, {}]);
    });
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
