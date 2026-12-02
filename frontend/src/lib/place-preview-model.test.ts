// New 문장 자리 미리보기 - 문장은 앞뒤 줄과 함께, 표 칸은 머리 행과 그 행으로(F6 판 줄 · F5 고른 추천 카드)
import { describe, expect, it } from "vitest";

import type { BundleCell, WrittenSentence } from "./api-sop";
import { PREVIEW_MAX_COLS, buildPlacePreview } from "./place-preview-model";

function sentence(id: number, order: number, text: string, over: Partial<WrittenSentence> = {}): WrittenSentence {
  return { target_id: id, target_doc_id: 4, doc_code: "WI-04", section_path: "", order_index: order, lang: "en", kind: "sentence", text, status: "unassigned", change_type: null, source_unit_ids: [], partner_target_id: null, remark: "", revision: 1, ...over };
}
function cell(id: number, row: number, col: number, text: string, lang: BundleCell["lang"] = "en"): BundleCell {
  return { target_id: id, row, col, lang, text, status: "unassigned", source_unit_ids: [] };
}
function table(id: number, order: number, rows: number, cols: number, cells: BundleCell[]): WrittenSentence {
  return sentence(id, order, "", { kind: "table", lang: "neutral", table: { rows, cols, cells } });
}

describe("buildPlacePreview", () => {
  it("shows a sentence between the lines around it in its own document", () => {
    const written = [sentence(3, 2, "Select the program."), sentence(1, 0, "Balance the tubes."), sentence(2, 1, "Close the lid."), sentence(9, 1, "Other document", { target_doc_id: 7 })];
    expect(buildPlacePreview(2, written)).toEqual({ kind: "lines", before: "Balance the tubes.", text: "Close the lid.", after: "Select the program." });
  });

  it("leaves out a neighbour that is not a sentence and the missing side at either end", () => {
    const written = [sentence(1, 0, "Only line"), table(2, 1, 1, 1, [cell(20, 0, 0, "x")])];
    expect(buildPlacePreview(1, written)).toEqual({ kind: "lines", before: null, text: "Only line", after: null });
  });

  it("shows a table cell in its row under the head row, with the cell marked", () => {
    const cells = [cell(10, 0, 0, "Step"), cell(11, 0, 1, "Action"), cell(12, 0, 2, "Check"), cell(13, 1, 0, "After use"), cell(14, 1, 1, "Record the run."), cell(15, 1, 2, "")];
    expect(buildPlacePreview(14, [table(5, 0, 2, 3, cells)])).toEqual({ kind: "table", head: ["Step", "Action", "Check"], row: ["After use", "Record the run.", ""], hit: 1, isClipped: false });
  });

  it("has no separate head for a cell in the first row and fills a merged-away cell with nothing", () => {
    const cells = [cell(10, 0, 0, "Step"), cell(12, 0, 2, "Check")];
    expect(buildPlacePreview(12, [table(5, 0, 1, 3, cells)])).toEqual({ kind: "table", head: null, row: ["Step", "", "Check"], hit: 2, isClipped: false });
  });

  it("reads the cell text in the language of the picked cell when a cell holds a translation too", () => {
    const cells = [cell(10, 0, 0, "단계", "ko"), cell(11, 0, 0, "Step"), cell(12, 0, 1, "기록한다.", "ko"), cell(13, 0, 1, "Record.")];
    expect(buildPlacePreview(13, [table(5, 0, 1, 2, cells)])).toMatchObject({ row: ["Step", "Record."], hit: 1 });
    expect(buildPlacePreview(12, [table(5, 0, 1, 2, cells)])).toMatchObject({ row: ["단계", "기록한다."], hit: 1 });
  });

  it("keeps the first column and the columns around the cell when the table is wider than the preview", () => {
    const cols = PREVIEW_MAX_COLS + 4;
    const cells = Array.from({ length: cols }, (_, col) => cell(100 + col, 0, col, `c${col}`));
    const preview = buildPlacePreview(100 + cols - 1, [table(5, 0, 1, cols, cells)]);
    expect(preview).toMatchObject({ kind: "table", isClipped: true });
    if (preview?.kind !== "table") throw new Error("table preview expected");
    expect(preview.row).toHaveLength(PREVIEW_MAX_COLS);
    expect(preview.row[0]).toBe("c0");
    expect(preview.row[preview.hit]).toBe(`c${cols - 1}`);
  });

  it("has nothing to show for a sentence that is not on the list", () => {
    expect(buildPlacePreview(404, [sentence(1, 0, "Only line")])).toBeNull();
  });
});
