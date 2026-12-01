// 여러 줄 잇기의 계획과 한 저장(F3, 공용 계약 C3) - New 하나면 모두 여기, 개수가 같으면 문서 순서로 하나씩, 다르면 막는다. 저장은 groups/save 한 요청
import { describe, expect, it } from "vitest";

import type { Group, GroupTarget } from "./api-sop";
import type { SaveContext, SourceUnit } from "./classify-model";
import { MULTI_LINK_MAX_TARGETS, MULTI_LINK_MAX_UNITS, buildMultiLinkSave, listPlanPairs, planMultiLink, readSaveOverflow, type MultiLinkNew, type MultiLinkOld } from "./multi-link-model";

/** Old 줄 - 단위 하나(ko), en을 주면 한/영 짝 줄 */
function old(order: number, ko: number, en?: number, over: Partial<MultiLinkOld> = {}): MultiLinkOld {
  const pairId = en === undefined ? null : ko * 100;
  return { rowKey: `r${ko}`, order, units: [{ id: ko, lang: "ko", pair_id: pairId }, ...(en === undefined ? [] : [{ id: en, lang: "en" as const, pair_id: pairId }])], ...over };
}
/** New 하나 - ko 문장, en을 주면 한/영 짝 New(하나로 센다) */
function next(order: number, ko: number, en?: number): MultiLinkNew {
  return { order, targets: [{ key: ko, lang: "ko", partner_target_id: en ?? null }, ...(en === undefined ? [] : [{ key: en, lang: "en" as const, partner_target_id: ko }])] };
}
const keys = (target: MultiLinkNew) => target.targets.map((item) => item.key);

describe("planMultiLink (F3-R3)", () => {
  it("sends every picked Old row to the one New", () => {
    const plan = planMultiLink([old(2, 12), old(1, 11), old(3, 13)], [next(1, 70)]);
    expect(plan.kind).toBe("all_here");
    expect(listPlanPairs(plan).map(({ old: row, target }) => [row.rowKey, keys(target)])).toEqual([["r11", [70]], ["r12", [70]], ["r13", [70]]]);
  });

  it("pairs them one by one in document order when the counts match, whatever order they were picked in", () => {
    const plan = planMultiLink([old(3, 13), old(1, 11), old(2, 12)], [next(9, 73), next(7, 71), next(8, 72)]);
    expect(plan.kind).toBe("in_order");
    expect(listPlanPairs(plan).map(({ old: row, target }) => [row.rowKey, keys(target)])).toEqual([["r11", [71]], ["r12", [72]], ["r13", [73]]]);
  });

  it("refuses when the counts differ and says both numbers", () => {
    expect(planMultiLink([old(1, 11), old(2, 12), old(3, 13)], [next(1, 71), next(2, 72)])).toEqual({ kind: "count_mismatch", oldCount: 3, newCount: 2 });
    expect(planMultiLink([old(1, 11)], [])).toEqual({ kind: "count_mismatch", oldCount: 1, newCount: 0 });
  });

  it("counts a KO/EN pair as one row and a KO/EN New pair as one New", () => {
    const plan = planMultiLink([old(1, 11, 21), old(2, 12, 22)], [next(1, 71, 81), next(2, 72, 82)]);
    expect(plan.kind).toBe("in_order");
    expect(listPlanPairs(plan).map(({ old: row, target }) => [row.units.map((unit) => unit.id), keys(target)])).toEqual([[[11, 21], [71, 81]], [[12, 22], [72, 82]]]);
  });

  it("refuses more than one request can carry - nothing is saved in part (Review Focus 5)", () => {
    const many = Array.from({ length: MULTI_LINK_MAX_UNITS + 1 }, (_, index) => old(index, index + 1));
    expect(planMultiLink(many, [next(1, 9000)])).toEqual({ kind: "too_many", of: "units", limit: MULTI_LINK_MAX_UNITS, count: MULTI_LINK_MAX_UNITS + 1 });
    const pairs = Array.from({ length: MULTI_LINK_MAX_UNITS / 2 + 1 }, (_, index) => old(index, index * 2 + 1, index * 2 + 2));
    expect(planMultiLink(pairs, [next(1, 9000)])).toMatchObject({ kind: "too_many", of: "units", count: MULTI_LINK_MAX_UNITS + 2 });
    const wide: MultiLinkNew = { order: 1, targets: Array.from({ length: MULTI_LINK_MAX_TARGETS + 1 }, (_, index) => ({ key: index + 1, lang: "ko" as const, partner_target_id: null })) };
    expect(planMultiLink([old(1, 11)], [wide])).toEqual({ kind: "too_many", of: "targets", limit: MULTI_LINK_MAX_TARGETS, count: MULTI_LINK_MAX_TARGETS + 1 });
  });
});

function sourceUnit(id: number, lang: SourceUnit["lang"] = "ko", pairId: number | null = null): SourceUnit {
  return { id, kind: "sentence", lang, text: `text ${id}`, revision: 1, pair_id: pairId };
}
function groupUnit(id: number, over: Partial<Group["units"][number]["decision"]> = {}): Group["units"][number] {
  return { unit_id: id, display_id: `OLD-${id}`, cell_unit_ids: [], decision: { disposition: "unassigned", status: "unassigned", revision: 1, move_target_code: "", reason: "", hold_reason: "", ...over } } as unknown as Group["units"][number];
}
function written(id: number, sources: number[] = [], lang: GroupTarget["lang"] = "ko"): GroupTarget {
  return {
    id, revision: 4, kind: "sentence", origin: "new_doc", lang, target_doc_id: 9, slot_key: null, wi_step: null, wi_part: null, parent_target_id: null, cell_row: null, cell_col: null,
    source_unit_ids: sources, translation_source_unit_id: null, confirmed_text: `new ${id}`, ai_text: "", status: sources.length > 0 ? "confirmed" : "unassigned", change_type: null,
  } as unknown as GroupTarget;
}
function context(units: SourceUnit[], group: Group): SaveContext {
  return { units, group, tables: new Map() };
}
const sourcesOf = (body: ReturnType<typeof buildMultiLinkSave>) => Object.fromEntries(body.targets.map((target) => [target.id, target.source_unit_ids]));

describe("buildMultiLinkSave - one groups/save request (F3-R4)", () => {
  it("puts every row on the one New in a single body", () => {
    const plan = planMultiLink([old(1, 11), old(2, 12), old(3, 13)], [next(1, 70)]);
    const body = buildMultiLinkSave(plan, context([sourceUnit(11), sourceUnit(12), sourceUnit(13)], { units: [groupUnit(11), groupUnit(12), groupUnit(13)], targets: [written(70)] }));
    expect(body.action).toBe("confirm");
    expect(body.units.map((unit) => [unit.unit_id, unit.disposition])).toEqual([[11, "assigned"], [12, "assigned"], [13, "assigned"]]);
    expect(sourcesOf(body)).toEqual({ 70: [11, 12, 13] });
    expect(body.removed_target_ids).toEqual([]);
    expect(body.release_unit_ids).toBeUndefined();
  });

  it("links one by one in document order and carries each target's revision", () => {
    const plan = planMultiLink([old(1, 11), old(2, 12)], [next(1, 71), next(2, 72)]);
    const body = buildMultiLinkSave(plan, context([sourceUnit(11), sourceUnit(12)], { units: [groupUnit(11), groupUnit(12)], targets: [written(71), written(72)] }));
    expect(sourcesOf(body)).toEqual({ 71: [11], 72: [12] });
    expect(body.targets.map((target) => target.revision)).toEqual([4, 4]);
  });

  it("adds to a New that another Old row already feeds (F3-R5) and sends that row along so the request stays closed", () => {
    const plan = planMultiLink([old(1, 11), old(2, 12)], [next(1, 70)]);
    const group: Group = { units: [groupUnit(11), groupUnit(12), groupUnit(99, { disposition: "assigned", status: "confirmed", revision: 6, reason: "kept" })], targets: [written(70, [99])] };
    const body = buildMultiLinkSave(plan, context([sourceUnit(11), sourceUnit(12)], group));
    expect(sourcesOf(body)).toEqual({ 70: [99, 11, 12] });
    expect(body.units.find((unit) => unit.unit_id === 99)).toEqual({ unit_id: 99, revision: 6, disposition: "assigned", move_target_code: "", reason: "kept" });
  });

  it("replaces a row's earlier link - the row leaves the New it was on, which goes back to unassigned when the row was its only source", () => {
    const plan = planMultiLink([old(1, 11), old(2, 12)], [next(1, 71), next(2, 72)]);
    const group: Group = { units: [groupUnit(11, { disposition: "assigned", status: "confirmed" }), groupUnit(12)], targets: [written(71), written(72), written(60, [11])] };
    const body = buildMultiLinkSave(plan, context([sourceUnit(11), sourceUnit(12)], group));
    expect(sourcesOf(body)).toEqual({ 71: [11], 72: [12] });
    expect(body.removed_target_ids).toEqual([60]);
  });

  it("keeps a row's earlier links when it adds (drop with Ctrl, F3-R8)", () => {
    const plan = planMultiLink([old(1, 11, undefined, { keep: [60] }), old(2, 12, undefined, { keep: [] })], [next(1, 70)]);
    const group: Group = { units: [groupUnit(11, { disposition: "assigned", status: "confirmed" }), groupUnit(12)], targets: [written(70), written(60, [11])] };
    const body = buildMultiLinkSave(plan, context([sourceUnit(11), sourceUnit(12)], group));
    expect(sourcesOf(body)).toEqual({ 70: [11, 12], 60: [11] });
    expect(body.removed_target_ids).toEqual([]);
  });

  it("links a KO/EN pair together through the pair rule (F3-R6, C1) - language to language, both on a one-language New", () => {
    const paired = planMultiLink([old(1, 11, 21), old(2, 12)], [next(1, 71, 81), next(2, 72)]);
    const units = [sourceUnit(11, "ko", 1100), sourceUnit(21, "en", 1100), sourceUnit(12)];
    const group: Group = { units: [groupUnit(11), groupUnit(21), groupUnit(12)], targets: [written(71), written(81, [], "en"), written(72)] };
    expect(sourcesOf(buildMultiLinkSave(paired, context(units, group)))).toEqual({ 71: [11], 81: [21], 72: [12] });
    const oneLang = planMultiLink([old(1, 11, 21), old(2, 12)], [next(1, 70)]);
    const body = buildMultiLinkSave(oneLang, context(units, { units: group.units, targets: [written(70)] }));
    expect(sourcesOf(body)).toEqual({ 70: [11, 21, 12] });
    expect(body.release_unit_ids).toBeUndefined();
  });

  it("does not revive the deleted half of a pair (Review Focus 1)", () => {
    const plan = planMultiLink([old(1, 11, 21), old(2, 12)], [next(1, 70)]);
    const units = [sourceUnit(11, "ko", 1100), sourceUnit(21, "en", 1100), sourceUnit(12)];
    const group: Group = { units: [groupUnit(11), groupUnit(21, { disposition: "delete", status: "confirmed", revision: 3, reason: "gone" }), groupUnit(12)], targets: [written(70)] };
    const body = buildMultiLinkSave(plan, context(units, group));
    expect(sourcesOf(body)).toEqual({ 70: [11, 12] });
    expect(body.units.find((unit) => unit.unit_id === 21)).toMatchObject({ disposition: "delete", revision: 3, reason: "gone" });
  });

  it("keeps the reason a person wrote on a row, row by row", () => {
    const plan = planMultiLink([old(1, 11), old(2, 12)], [next(1, 70)]);
    const group: Group = { units: [groupUnit(11, { reason: "moved from 4.2" }), groupUnit(12)], targets: [written(70)] };
    const body = buildMultiLinkSave(plan, context([sourceUnit(11), sourceUnit(12)], group));
    expect(body.units.map((unit) => unit.reason)).toEqual(["moved from 4.2", ""]);
  });

  it("refuses a plan that links nothing", () => {
    expect(() => buildMultiLinkSave({ kind: "count_mismatch", oldCount: 3, newCount: 2 }, context([], { units: [], targets: [] }))).toThrow();
  });
});

describe("readSaveOverflow", () => {
  it("tells when the closed request is over the server limit - the rows the picked ones are merged with count too", () => {
    const body = { action: "confirm" as const, hold_reason: "", units: Array.from({ length: MULTI_LINK_MAX_UNITS + 1 }, (_, index) => ({ unit_id: index + 1, revision: 1, disposition: "assigned" as const, move_target_code: "", reason: "" })), targets: [], removed_target_ids: [] };
    expect(readSaveOverflow(body)).toEqual({ of: "units", limit: MULTI_LINK_MAX_UNITS, count: MULTI_LINK_MAX_UNITS + 1 });
    expect(readSaveOverflow({ ...body, units: [] })).toBeNull();
  });
});
