// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParagraphState } from "./api-assign";
import { makeDocument } from "./paragraph-test-data";
import { planReceived, SHEET_PX } from "./received-model";

const ASIS = [
  makeDocument(1, "asis", "SOP-A", [{ id: 1, level: 1, label: "1" }, { id: 2, level: 2, label: "1.1" }]),
  makeDocument(2, "asis", "SOP-B", [{ id: 3, level: 1, label: "1" }, { id: 4, level: 1, label: "2", extra: { hidden: true } }, { id: 5, level: 1, label: "3" }]),
];
const TOBE = [makeDocument(3, "tobe", "SOP-C", [{ id: 11, level: 1, label: "1" }, { id: 12, level: 1, label: "2" }]), makeDocument(4, "tobe", "WI-D", [{ id: 21, level: 1, label: "1" }])];
const state = (id: number, ...targets: number[]): [number, ParagraphState] => [
  id,
  { id, document_id: 1, state: targets.length === 0 ? "unassigned" : "assigned", hidden: false, targets: targets.map((paragraph_id) => ({ kind: "paragraph", paragraph_id, via: "paragraph", mapping_id: 1 })), line_targets: null, cards: [] },
];
const STATES = new Map([state(1), state(2, 12), state(3), state(5, 12, 21)]);

describe("planReceived", () => {
  it("stacks one sheet per As-is document and counts the place among visible paragraphs", () => {
    const plan = planReceived([12], STATES, ASIS, TOBE);
    expect(plan?.asis.map((sheet) => [sheet.docNo, sheet.at, sheet.total])).toEqual([["SOP-A", [2], 2], ["SOP-B", [2], 2]]);
    expect(plan?.tobe.map((sheet) => [sheet.docNo, sheet.at, sheet.total])).toEqual([["SOP-C", [2], 2]]);
    expect([plan?.nReceived, plan?.nDocuments]).toEqual([2, 2]);
  });

  it("shows where a received paragraph also went, with only the mapped row", () => {
    const plan = planReceived([12], STATES, ASIS, TOBE);
    expect(plan?.also.map((sheet) => [sheet.docNo, sheet.rows.map((row) => row.kind)])).toEqual([["WI-D", ["mark"]]]);
    expect(plan?.links.map((link) => [link.key, link.isMain])).toEqual([["5>21", false], ["2>12", true], ["5>12", true]]);
  });

  it("keeps a place in the same document on the picked sheet, marked apart, and stacks only other documents below", () => {
    const plan = planReceived([12], new Map([state(2, 12, 11), state(5, 12, 21)]), ASIS, TOBE);
    expect(plan?.tobe.map((sheet) => [sheet.docNo, sheet.at, sheet.rows.flatMap((row) => (row.kind === "mark" ? [[row.id, row.isAlso]] : []))])).toEqual([["SOP-C", [1, 2], [[11, true], [12, false]]]]);
    expect(plan?.also.map((sheet) => sheet.docNo)).toEqual(["WI-D"]);
    expect(plan?.links.filter((link) => !link.isMain).map((link) => link.key).sort()).toEqual(["2>11", "5>21"]);
  });

  it("puts line ends at the middle of the mapped rows", () => {
    const link = planReceived([12], STATES, ASIS, TOBE)?.links.find((item) => item.key === "2>12");
    const middle = SHEET_PX.caption + SHEET_PX.head + SHEET_PX.pad + SHEET_PX.bar + SHEET_PX.mark / 2;
    expect([link?.y1, link?.y2]).toEqual([middle, middle]);
  });

  it("thins a long document but keeps the mapped row's relative place", () => {
    const long = makeDocument(9, "asis", "SOP-L", Array.from({ length: 200 }, (_, at) => ({ id: 1000 + at, level: 1, label: String(at + 1) })));
    const rows = planReceived([12], new Map([state(1150, 12)]), [long], TOBE)?.asis[0].rows ?? [];
    expect(rows.length).toBeLessThanOrEqual(26);
    expect(rows.findIndex((row) => row.kind === "mark") / rows.length).toBeCloseTo(0.75, 1);
  });

  it("draws only the mapped rows from the fourth document on", () => {
    const many = [1, 2, 3, 4].map((n) => makeDocument(n, "asis", `SOP-${n}`, [{ id: n * 100, level: 1, label: "1" }, { id: n * 100 + 1, level: 1, label: "2" }]));
    const plan = planReceived([12], new Map([1, 2, 3, 4].map((n) => state(n * 100, 12))), many, TOBE);
    expect(plan?.asis.map((sheet) => sheet.rows.length)).toEqual([2, 2, 2, 1]);
  });

  it("is null when nothing was sent there", () => {
    expect(planReceived([11], STATES, ASIS, TOBE)).toBeNull();
  });
});
