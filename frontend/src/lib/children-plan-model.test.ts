// 하위 따라 잇기(F18) 모델 - 서버 계획을 판의 줄로 묶고, 켬 · 짝 바꿈 · 띠의 두 수 · 낡은 줄을 정한다.
import { describe, expect, it } from "vitest";

import type { ChildPair } from "./api-sop";
import { buildChildPlan, buildChildrenView, countChildren, isSectionOpener, listSpareSlots, listStaleChildLines, NO_CHILD_PICKS, resolveChildLines, swapChildMate, toggleChildLine, type ChildrenRead } from "./children-plan-model";

function pair(oldUnitId: number | null, targetId: number | null, basis: ChildPair["basis"] = null, over: Partial<ChildPair> = {}): ChildPair {
  return { old_unit_id: oldUnitId, target_id: targetId, basis, checked: basis !== null && basis !== "order", already_linked: false, ...over };
}
/** 단위 → 줄 열쇠 - 21 · 22는 한/영 짝 한 줄, 99는 줄이 없다 */
const rowKeyOf = (unitId: number) => (unitId === 21 || unitId === 22 ? "p1" : unitId === 99 ? undefined : `u${unitId}`);
/** New 문장 → 자리 열쇠 - 201 · 202는 한/영 짝 New(한 자리) */
const slotKeyOf = (targetId: number) => (targetId === 202 ? 201 : targetId);
const PLAN_ROWS = [pair(11, 101, "number"), pair(12, 102, "identical"), pair(13, 103, "similar"), pair(14, 104, "order"), pair(15, 900, null, { already_linked: true })];

describe("buildChildPlan", () => {
  it("makes one line per Old row with the reason and the default check the server sent", () => {
    const plan = buildChildPlan(PLAN_ROWS, rowKeyOf, slotKeyOf);
    expect(plan.lines).toEqual([
      { rowKey: "u11", unitIds: [11], targetIds: [101], basis: "number", isChecked: true, isLinked: false },
      { rowKey: "u12", unitIds: [12], targetIds: [102], basis: "identical", isChecked: true, isLinked: false },
      { rowKey: "u13", unitIds: [13], targetIds: [103], basis: "similar", isChecked: true, isLinked: false },
      { rowKey: "u14", unitIds: [14], targetIds: [104], basis: "order", isChecked: false, isLinked: false },
      { rowKey: "u15", unitIds: [15], targetIds: [900], basis: null, isChecked: false, isLinked: true },
    ]);
    // 이미 이은 줄의 New(900)는 열린 자리가 아니다
    expect(plan.slots).toEqual([[101], [102], [103], [104]]);
  });

  it("merges the two halves of a KO/EN pair row and takes the weaker reason", () => {
    const plan = buildChildPlan([pair(21, 201, "number"), pair(22, 202, "order")], rowKeyOf, slotKeyOf);
    expect(plan.lines).toEqual([{ rowKey: "p1", unitIds: [21, 22], targetIds: [201, 202], basis: "order", isChecked: false, isLinked: false }]);
    expect(plan.slots).toEqual([[201, 202]]);
  });

  it("keeps an open line that found no mate, and the New lines left over as free places", () => {
    const plan = buildChildPlan([pair(11, 101, "number"), pair(12, null), pair(null, 102), pair(null, 103), pair(99, 104, "number")], rowKeyOf, slotKeyOf);
    expect(plan.lines.map((line) => [line.rowKey, line.targetIds, line.basis, line.isChecked])).toEqual([["u11", [101], "number", true], ["u12", [], null, false]]);
    // 줄이 없는 단위(99)의 짝 New는 남는 자리로 돌아온다
    expect(plan.slots).toEqual([[101], [102], [103], [104]]);
  });

  it("counts the open lines of both sides for the band (F18-R9)", () => {
    const rows = [pair(11, 101, "number"), pair(12, null), pair(13, null), ...Array.from({ length: 9 }, (_, at) => pair(null, 110 + at)), pair(15, 900, null, { already_linked: true })];
    expect(countChildren(buildChildPlan(rows, rowKeyOf, slotKeyOf))).toEqual({ oldCount: 3, newCount: 10 });
    expect(countChildren(buildChildPlan([pair(21, 201, "number"), pair(22, 202, "number")], rowKeyOf, slotKeyOf))).toEqual({ oldCount: 1, newCount: 1 });
    expect(countChildren(buildChildPlan([pair(15, 900, null, { already_linked: true })], rowKeyOf, slotKeyOf))).toEqual({ oldCount: 0, newCount: 0 });
  });
});

describe("which lines are on", () => {
  const plan = buildChildPlan([...PLAN_ROWS, pair(16, null)], rowKeyOf, slotKeyOf);
  const isOn = (picks = NO_CHILD_PICKS) => Object.fromEntries(resolveChildLines(plan, picks).map((line) => [line.rowKey, line.isOn]));

  it("starts with the pairs that have a reason - order pairs, linked lines and lines without a mate are off", () => {
    expect(isOn()).toEqual({ u11: true, u12: true, u13: true, u14: false, u15: false, u16: false });
  });

  it("flips a line that has a mate and leaves a linked or mateless line alone", () => {
    const lines = resolveChildLines(plan, NO_CHILD_PICKS);
    const flipped = lines.reduce((picks, line) => toggleChildLine(picks, line), NO_CHILD_PICKS);
    expect(isOn(flipped)).toEqual({ u11: false, u12: false, u13: false, u14: true, u15: false, u16: false });
  });
});

describe("swapChildMate", () => {
  const plan = buildChildPlan([pair(11, 101, "number"), pair(12, 102, "order"), pair(13, null), pair(null, 103)], rowKeyOf, slotKeyOf);
  const read = (picks = NO_CHILD_PICKS) => resolveChildLines(plan, picks).map((line) => [line.rowKey, line.mateIds, line.isManual, line.isOn]);

  it("gives the line a free New place and checks it - the place it had becomes free", () => {
    const picks = swapChildMate(plan, NO_CHILD_PICKS, "u12", [103], slotKeyOf);
    expect(read(picks)).toEqual([["u11", [101], false, true], ["u12", [103], true, true], ["u13", [], false, false]]);
    expect(listSpareSlots(plan, picks, slotKeyOf)).toEqual([[102]]);
  });

  it("trades places with the line that held the New - the other line is turned off for a second look", () => {
    const picks = swapChildMate(plan, NO_CHILD_PICKS, "u12", [101], slotKeyOf);
    expect(read(picks)).toEqual([["u11", [102], true, false], ["u12", [101], true, true], ["u13", [], false, false]]);
    expect(listSpareSlots(plan, picks, slotKeyOf)).toEqual([[103]]);
  });

  it("gives a mate to a line that had none", () => {
    const picks = swapChildMate(plan, NO_CHILD_PICKS, "u13", [103], slotKeyOf);
    expect(read(picks)).toEqual([["u11", [101], false, true], ["u12", [102], false, false], ["u13", [103], true, true]]);
    expect(listSpareSlots(plan, picks, slotKeyOf)).toEqual([]);
  });

  it("does nothing for a place the line already has or a line that is not there", () => {
    expect(swapChildMate(plan, NO_CHILD_PICKS, "u11", [101], slotKeyOf)).toBe(NO_CHILD_PICKS);
    expect(swapChildMate(plan, NO_CHILD_PICKS, "nope", [103], slotKeyOf)).toBe(NO_CHILD_PICKS);
  });
});

describe("listStaleChildLines", () => {
  it("finds the lines decided since the plan was read (Review Focus 2)", () => {
    const lines = resolveChildLines(buildChildPlan(PLAN_ROWS, rowKeyOf, slotKeyOf), NO_CHILD_PICKS).filter((line) => line.isOn);
    const stale = listStaleChildLines(lines, (rowKey) => rowKey !== "u11", (targetId) => targetId !== 103);
    expect(stale.map((line) => line.rowKey)).toEqual(["u11", "u13"]);
  });
});

describe("isSectionOpener", () => {
  const unit = (kind: string, value: string | null, over: Record<string, unknown> = {}) => ({ kind, number: value === null ? null : { value, source: "typed", is_set: false }, group_unit_id: null, noise_kind: null, ...over }) as Parameters<typeof isSectionOpener>[0];

  it("is a heading or a line with a numeric number - the lines the menu and the band ask about", () => {
    expect(isSectionOpener(unit("heading", null))).toBe(true);
    expect(isSectionOpener(unit("sentence", "7.1"))).toBe(true);
    expect(isSectionOpener(unit("sentence", "7.1."))).toBe(true);
    expect(isSectionOpener(unit("sentence", null))).toBe(false);
    expect(isSectionOpener(unit("sentence", "•"))).toBe(false);
    expect(isSectionOpener(unit("sentence", "a)"))).toBe(false);
  });

  it("is not a table cell number, a bound cell or a line deleted on its own", () => {
    expect(isSectionOpener(unit("cell_sentence", "1", { number: { value: "1", source: "cell", is_set: false } }))).toBe(false);
    expect(isSectionOpener(unit("cell_sentence", "5.1", { number: { value: "5.1", source: "cell", is_set: true } }))).toBe(true);
    expect(isSectionOpener(unit("cell_sentence", "7.1", { group_unit_id: 3 }))).toBe(false);
    expect(isSectionOpener(unit("heading", null, { noise_kind: "toc" }))).toBe(false);
  });
});

describe("buildChildrenView", () => {
  const texts: Record<number, string> = { 11: "7.1.1 Old 가", 12: "Old 나", 21: "Old 한", 22: "Old EN" };
  const places: Record<number, { text: string; place: string; order: number; isCell?: boolean }> = {
    101: { text: "2.1.1 New 가", place: "WI-04 · 2. Operation", order: 1 },
    102: { text: "New 나", place: "WI-04 · Table 2 · C-3", order: 3, isCell: true },
    103: { text: "New 다", place: "WI-04 · 2. Operation", order: 2 },
    201: { text: "New 한", place: "WI-04 · 2. Operation", order: 4 },
    202: { text: "New EN", place: "WI-04 · 2. Operation", order: 5 },
  };
  const read: ChildrenRead = {
    unitOf: (unitId) => (texts[unitId] === undefined ? undefined : { text: texts[unitId], lang: unitId === 22 ? "en" : "ko" }),
    rowUnitsOf: (rowKey) => (rowKey === "p1" ? [21, 22] : [Number(rowKey.slice(1))]),
    targetOf: (targetId) => places[targetId],
    blockOf: (rowKey) => (rowKey === "u12" ? "assign.ref.checkFirst" : null),
    slotKeyOf,
  };

  it("draws every line with its Old text, its New mate and the free places a person can trade to", () => {
    const plan = buildChildPlan([pair(11, 101, "number"), pair(12, 102, "order"), pair(21, 201, "identical"), pair(null, 103)], rowKeyOf, slotKeyOf);
    const view = buildChildrenView(plan, swapChildMate(plan, NO_CHILD_PICKS, "u12", [103], slotKeyOf), read);

    expect(view.lines.map((line) => [line.rowKey, line.oldText, line.mates.map((mate) => mate.text), line.basis, line.isManual, line.isOn, line.blockKey, line.mate])).toEqual([
      ["u11", "7.1.1 Old 가", ["2.1.1 New 가"], "number", false, true, null, null],
      // 지금 확정할 수 없는 줄은 사람이 짝을 골라도 꺼진 채 잠긴다
      ["u12", "Old 나", ["New 다"], null, true, false, "assign.ref.checkFirst", null],
      // 한/영 짝 줄 - 계획에 든 것은 한글 단위뿐이라 다른 언어가 함께 이어진다고 알린다
      ["p1", "Old 한", ["New 한"], "identical", false, true, null, "EN"],
    ]);
    // 바꿀 자리 - New 문서 순, 그 줄이 가진 자리는 빼고, 다른 줄이 가진 자리는 그 줄을 적는다
    expect(view.lines[0].choices.map((choice) => [choice.targetIds, choice.text, choice.heldBy])).toEqual([[[103], "New 다", "u12"], [[102], "New 나", null], [[201], "New 한", "p1"]]);
    expect(view.counts).toEqual({ oldCount: 3, newCount: 4, on: 2 });
    // 표 칸으로 가는 짝은 자리 이름을 함께 적는다(F5)
    const cellView = buildChildrenView(plan, NO_CHILD_PICKS, read);
    expect(cellView.lines[1].mates).toEqual([{ targetId: 102, text: "New 나", place: "WI-04 · Table 2 · C-3", isCell: true }]);
    expect(cellView.lines[0].mates[0].isCell).toBe(false);
  });
});
