import { describe, expect, it } from "vitest";

import type { PreviewRow, PreviewSheet, StepPlace } from "./api-export";
import { buildSheetNav } from "./sheet-nav";

const KEYS = ["sop_no", "step_no", "description", "doc_no", "title", "to_step_no"];
const DOCS: Record<number, string> = { 50: "WI-1", 51: "SOP-2" };

const place = (documentId: number, full: string): StepPlace => ({ card_id: 1, document_id: documentId, levels: [full, "1.1"], level: 1, rules: [0, 1, 1, 1] });

/** targets - [문서, 문단, 전체 Step No.], 표에는 모두 1.1로 줄여 썼다 */
function makeRow(paragraphId: number | null, step: string, targets: [doc: number, paragraph: number, full: string][]): PreviewRow {
  const docs = [...new Set(targets.map(([doc]) => doc))];
  return {
    cells: ["SOP-A", step, `text ${step}`, docs.map((id) => DOCS[id]).join(", "), "", "1.1"],
    meta: {
      paragraph_id: paragraphId, mapping_id: null, shared_cols: [], tobe_paragraph_id: paragraphId === null ? targets[0][1] : null,
      groups: docs.length === 0 ? [] : [{
        docs: docs.map((id) => ({ document_id: id, doc_no: DOCS[id], title: "", paragraph_ids: targets.filter(([doc]) => doc === id).map(([, paragraph]) => paragraph) })),
        steps: [{ text: "1.1", paragraph_ids: targets.map(([, paragraph]) => paragraph), places: targets.map(([doc, , full]) => place(doc, full)) }],
      }],
    },
  };
}

const sheet: PreviewSheet = {
  name: "Restructuring", headers: KEYS, widths: KEYS.map(() => 1), bands: [], column_keys: KEYS, total: 4,
  rows: [makeRow(1, "7.1", [[50, 11, "A (Chapter 1, 1.1)"], [50, 12, "B (Chapter 1, 1.1)"], [51, 21, "1.1"]]), makeRow(2, "7.2", [[50, 11, "A (Chapter 1, 1.1)"]]), makeRow(3, "7.3", []), makeRow(null, "-", [[51, 22, "6.1"]])],
};

describe("buildSheetNav", () => {
  it("offers only the pointed document, each place by its full Step No. even when the table shows it shorter", () => {
    const nav = buildSheetNav(sheet, { row: 0, line: 0, column: 3 });

    expect(nav?.asis).toEqual([{ paragraphId: 1, doc: "SOP-A", step: "7.1" }]);
    expect(nav?.tobe).toEqual([{ paragraphId: 11, doc: "WI-1", step: "A (Chapter 1, 1.1)" }, { paragraphId: 12, doc: "WI-1", step: "B (Chapter 1, 1.1)" }]);
    expect(nav?.docs?.map((doc) => [doc.docNo, doc.rows.map((row) => [row.index, row.isHere])])).toEqual([["WI-1", [[0, true], [1, false]]]]);
  });

  it("offers every document of the row from any other cell, each with its own list of rows", () => {
    const nav = buildSheetNav(sheet, { row: 0, line: 0, column: 2 });

    expect(nav?.tobe.map((item) => item.paragraphId)).toEqual([11, 12, 21]);
    expect(nav?.docs?.map((doc) => [doc.docNo, doc.rows.map((row) => row.index)])).toEqual([["WI-1", [0, 1]], ["SOP-2", [0, 3]]]);
  });

  it("goes to the As-is of an unassigned row and to the To-be of a row without As-is", () => {
    expect(buildSheetNav(sheet, { row: 2, line: 0, column: 3 })).toEqual({ asis: [{ paragraphId: 3, doc: "SOP-A", step: "7.3" }], tobe: [], docs: [] });
    const added = buildSheetNav(sheet, { row: 3, line: 0, column: 0 });
    expect([added?.asis, added?.tobe]).toEqual([[], [{ paragraphId: 22, doc: "SOP-2", step: "6.1" }]]);
  });

  it("has nowhere to go on a sheet without row places", () => {
    expect(buildSheetNav({ ...sheet, rows: [{ cells: ["a"], meta: null }] }, { row: 0, line: 0, column: 0 })).toBeNull();
  });
});
