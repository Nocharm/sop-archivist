// 같은 글 모아 확정(F6) 모델 - 서버 후보(짝마다 한 줄)를 판의 줄로 묶고, 문서마다 나누고, 기본으로 켤 줄을 정한다.
import { describe, expect, it } from "vitest";

import type { IdenticalCandidate } from "./api-sop";
import { buildIdenticalLines, buildIdenticalView, countIdentical, groupIdenticalLines, isIdenticalLineOn, listIdenticalTargets, listStaleLines, toggleIdenticalGroup, type IdenticalLine } from "./match-model";

function candidate(unitId: number, targetId: number, over: Partial<IdenticalCandidate> = {}): IdenticalCandidate {
  return { unit_id: unitId, target_id: targetId, lang: "ko", text: `문장 ${targetId}`, unit_revision: 1, target_revision: 1, parent_target_id: null, place: null, shape: "one_to_one", ...over };
}
/** 단위 → 줄 열쇠 - 21 · 22는 한/영 짝 한 줄 */
const rowKeyOf = (unitId: number) => (unitId === 21 || unitId === 22 ? "p1" : unitId === 99 ? undefined : `u${unitId}`);
const line = (rowKey: string, over: Partial<IdenticalLine> = {}): IdenticalLine => ({ rowKey, unitIds: [1], targetIds: [100], shape: "one_to_one", hasCell: false, isLoose: false, ...over });

describe("buildIdenticalLines", () => {
  it("makes one line per Old row, in the order the candidates came", () => {
    const lines = buildIdenticalLines([candidate(11, 101), candidate(12, 102)], rowKeyOf);
    expect(lines).toEqual([
      { rowKey: "u11", unitIds: [11], targetIds: [101], shape: "one_to_one", hasCell: false, isLoose: false },
      { rowKey: "u12", unitIds: [12], targetIds: [102], shape: "one_to_one", hasCell: false, isLoose: false },
    ]);
  });

  it("puts the New places of a one-to-many text on one line (F6-R2)", () => {
    const lines = buildIdenticalLines([candidate(11, 101, { shape: "one_to_many" }), candidate(11, 102, { shape: "one_to_many" })], rowKeyOf);
    expect(lines).toEqual([{ rowKey: "u11", unitIds: [11], targetIds: [101, 102], shape: "one_to_many", hasCell: false, isLoose: false }]);
  });

  it("keeps a line for each Old row of a many-to-one text - they share the New", () => {
    const lines = buildIdenticalLines([candidate(11, 101, { shape: "many_to_one" }), candidate(12, 101, { shape: "many_to_one" })], rowKeyOf);
    expect(lines.map((item) => [item.rowKey, item.targetIds, item.shape])).toEqual([["u11", [101], "many_to_one"], ["u12", [101], "many_to_one"]]);
  });

  it("merges the two halves of a KO/EN pair row into one line", () => {
    const lines = buildIdenticalLines([candidate(21, 201), candidate(22, 202, { lang: "en" })], rowKeyOf);
    expect(lines).toEqual([{ rowKey: "p1", unitIds: [21, 22], targetIds: [201, 202], shape: "one_to_one", hasCell: false, isLoose: false }]);
  });

  it("marks a line that reaches a New table cell (F5 · D5) and leaves out a unit that has no row", () => {
    const lines = buildIdenticalLines([candidate(11, 101, { parent_target_id: 900 }), candidate(99, 109)], rowKeyOf);
    expect(lines).toEqual([{ rowKey: "u11", unitIds: [11], targetIds: [101], shape: "one_to_one", hasCell: true, isLoose: false }]);
  });
});

describe("which lines start checked", () => {
  it("leaves a one-to-many or many-to-one group that is the same only without its heads off - T-101 and T-102 may be different tanks", () => {
    const lines = buildIdenticalLines([candidate(11, 101, { shape: "one_to_many", loose: true }), candidate(11, 102, { shape: "one_to_many", loose: true }), candidate(12, 103)], rowKeyOf);
    expect(lines.map((item) => [item.rowKey, item.isLoose, isIdenticalLineOn(item, new Set())])).toEqual([["u11", true, false], ["u12", false, true]]);
    expect(isIdenticalLineOn(lines[0], new Set(["u11"]))).toBe(true);
    expect(lines.map((item) => isIdenticalLineOn(item, toggleIdenticalGroup(lines, new Set())))).toEqual([true, true]);
  });

  it("checks sentence lines and leaves a table cell line off until a person turns it on (D5)", () => {
    expect(isIdenticalLineOn(line("a"), new Set())).toBe(true);
    expect(isIdenticalLineOn(line("b", { hasCell: true }), new Set())).toBe(false);
    expect(isIdenticalLineOn(line("a"), new Set(["a"]))).toBe(false);
    expect(isIdenticalLineOn(line("b", { hasCell: true }), new Set(["b"]))).toBe(true);
  });

  it("counts the lines by shape and how many are on", () => {
    const lines = [line("a"), line("b", { shape: "one_to_many" }), line("c", { shape: "many_to_one" }), line("d", { shape: "many_to_one" }), line("e", { hasCell: true })];
    expect(countIdentical(lines, new Set(["a"]))).toEqual({ total: 5, on: 3, oneToOne: 2, oneToMany: 1, manyToOne: 2 });
  });

  it("turns a whole document group on, or off when every line is already on", () => {
    const lines = [line("a"), line("b", { hasCell: true }), line("c")];
    const allOn = toggleIdenticalGroup(lines, new Set());
    expect(lines.map((item) => isIdenticalLineOn(item, allOn))).toEqual([true, true, true]);
    const allOff = toggleIdenticalGroup(lines, allOn);
    expect(lines.map((item) => isIdenticalLineOn(item, allOff))).toEqual([false, false, false]);
    // 다른 묶음의 줄은 그대로다
    expect(isIdenticalLineOn(line("z"), allOff)).toBe(true);
  });
});

describe("groupIdenticalLines", () => {
  it("groups the lines by the New document of their first place, documents in the order they first appear", () => {
    const docOf = (targetId: number) => (targetId < 200 ? 7 : targetId < 300 ? 4 : undefined);
    const lines = [line("a", { targetIds: [201] }), line("b", { targetIds: [101, 202] }), line("c", { targetIds: [203] }), line("d", { targetIds: [999] })];
    expect(groupIdenticalLines(lines, docOf).map((group) => [group.docId, group.lines.map((item) => item.rowKey)])).toEqual([[4, ["a", "c"]], [7, ["b"]], [null, ["d"]]]);
  });
});

describe("listIdenticalTargets", () => {
  it("gives a row its same-text New places, one group per unit - a one-to-many text is one card with every place", () => {
    const candidates = [candidate(11, 101, { shape: "one_to_many" }), candidate(11, 102, { shape: "one_to_many" }), candidate(12, 103), candidate(13, 104)];
    expect(listIdenticalTargets(candidates, [11, 12])).toEqual([[101, 102], [103]]);
    expect(listIdenticalTargets(candidates, [50])).toEqual([]);
  });
});

describe("listStaleLines", () => {
  it("skips a line whose Old row is no longer open or whose New already has a source (Review Focus 2)", () => {
    const lines = [line("a", { targetIds: [101] }), line("b", { targetIds: [102] }), line("c", { targetIds: [103, 104] }), line("d", { targetIds: [105] })];
    // 줄 "b"는 후보 단위가 미배정이어도 짝 상대가 이미 정해진 줄이다 - 줄 전체로 본다
    const isRowOpen = (rowKey: string) => rowKey !== "b";
    const isTargetFree = (targetId: number) => targetId !== 104;
    expect(listStaleLines(lines, isRowOpen, isTargetFree).map((item) => item.rowKey)).toEqual(["b", "c"]);
    expect(listStaleLines([lines[0]], isRowOpen, isTargetFree)).toEqual([]);
  });
});

describe("buildIdenticalView", () => {
  const read = {
    unitOf: (unitId: number) => ({ 11: { text: "1.1 Close the lid.", lang: "en" as const }, 21: { text: "뚜껑을 닫는다.", lang: "ko" as const }, 22: { text: "Close the lid.", lang: "en" as const } })[unitId],
    rowUnitsOf: (rowKey: string) => (rowKey === "p1" ? [21, 22] : [11]),
    placeOf: (targetId: number) => ({ 101: { docId: 4, docCode: "WI-04", place: "2. Operation" }, 102: { docId: 7, docCode: "WI-07", place: "Table 2 \u00b7 C-3" }, 201: { docId: 7, docCode: "WI-07", place: "" } })[targetId],
    previewOf: (targetId: number) => (targetId === 201 ? null : { kind: "lines" as const, before: null, text: `new ${targetId}`, after: null }),
    blockOf: (rowKey: string) => (rowKey === "blocked" ? "assign.ref.checkFirst" : null),
  };

  it("draws each line with its Old text, where it goes, whether it is on and a preview of every place it goes to", () => {
    const lines: IdenticalLine[] = [{ rowKey: "u11", unitIds: [11], targetIds: [101, 102], shape: "one_to_many", hasCell: true, isLoose: false }];
    expect(buildIdenticalView(lines, new Set(), read)).toEqual([{
      key: "4", label: "WI-04",
      lines: [{
        rowKey: "u11", oldText: "1.1 Close the lid.", lang: "en", places: ["WI-04 \u00b7 2. Operation", "WI-07 \u00b7 Table 2 \u00b7 C-3"], shape: "one_to_many", hasCell: true, isLoose: false, isOn: false, blockKey: null, mate: null,
        previews: [
          { place: "WI-04 \u00b7 2. Operation", preview: { kind: "lines", before: null, text: "new 101", after: null } },
          { place: "WI-07 \u00b7 Table 2 \u00b7 C-3", preview: { kind: "lines", before: null, text: "new 102", after: null } },
        ],
      }],
    }]);
  });

  it("names the other language of a KO/EN pair row that goes along (F1)", () => {
    const lines: IdenticalLine[] = [{ rowKey: "p1", unitIds: [22], targetIds: [201], shape: "one_to_one", hasCell: false, isLoose: false }];
    const [group] = buildIdenticalView(lines, new Set(), read);
    expect(group.label).toBe("WI-07");
    expect(group.lines[0]).toMatchObject({ oldText: "Close the lid.", places: ["WI-07"], mate: "KO", isOn: true, previews: [] });
    // 짝의 두 쪽이 모두 후보면 함께 가는 다른 언어를 따로 적지 않는다
    expect(buildIdenticalView([{ ...lines[0], unitIds: [21, 22] }], new Set(), read)[0].lines[0].mate).toBeNull();
  });

  it("keeps a line that cannot be confirmed yet off and says why (a reference number to check first)", () => {
    const lines: IdenticalLine[] = [{ rowKey: "blocked", unitIds: [11], targetIds: [101], shape: "one_to_one", hasCell: false, isLoose: false }];
    expect(buildIdenticalView(lines, new Set(), read)[0].lines[0]).toMatchObject({ isOn: false, blockKey: "assign.ref.checkFirst" });
    expect(countIdentical(lines, new Set(), (rowKey) => rowKey === "blocked")).toMatchObject({ total: 1, on: 0 });
  });
});
