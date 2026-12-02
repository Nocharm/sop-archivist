// 여러 줄 잇기의 계획과 한 저장(F3, 공용 계약 C3) - New 하나면 모두 여기, 개수가 같으면 문서 순서로 하나씩, 다르면 막는다. 저장은 groups/save 한 요청
import { describe, expect, it } from "vitest";

import type { Group, GroupTarget } from "./api-sop";
import { MESSAGES } from "./i18n-messages";
import type { SaveContext, SourceUnit } from "./classify-model";
import { MULTI_LINK_MAX_SOURCES, MULTI_LINK_MAX_TARGETS, MULTI_LINK_MAX_UNITS, MULTI_LINK_OVERFLOW_KEYS, buildMultiLinkSave, listPlanPairs, planLinkPairs, planMultiLink, readSaveOverflow, type MultiLinkNew, type MultiLinkOld } from "./multi-link-model";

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

  it("refuses more Old units on one New sentence than the server takes (200) - counted per sentence, with what is already linked there", () => {
    const rows = (count: number) => Array.from({ length: count }, (_, index) => old(index, index + 1));
    expect(planMultiLink(rows(MULTI_LINK_MAX_SOURCES), [next(1, 9000)]).kind).toBe("all_here");
    expect(planMultiLink(rows(MULTI_LINK_MAX_SOURCES + 1), [next(1, 9000)])).toEqual({ kind: "too_many", of: "sources", limit: MULTI_LINK_MAX_SOURCES, count: MULTI_LINK_MAX_SOURCES + 1 });
    // 한/영 짝 150줄(Unit 300)을 한/영 짝 New에 - 문장마다 150이라 된다. 한 언어뿐인 New면 한 문장에 300이라 막는다
    const pairs = Array.from({ length: 150 }, (_, index) => old(index, index * 2 + 1, index * 2 + 2));
    expect(planMultiLink(pairs, [next(1, 9000, 9001)]).kind).toBe("all_here");
    expect(planMultiLink(pairs, [next(1, 9000)])).toMatchObject({ kind: "too_many", of: "sources", count: 300 });
    // 그 New에 이미 이어진 다른 Old 60개 + 고른 150줄 = 210. 고른 줄이 이미 그 New에 이어져 있던 것은 두 번 세지 않는다
    const taken: MultiLinkNew = { ...next(1, 9000), linked: new Map([[9000, [1, 2, ...Array.from({ length: 60 }, (_, index) => 5000 + index)]]]) };
    expect(planMultiLink(rows(150), [taken])).toEqual({ kind: "too_many", of: "sources", limit: MULTI_LINK_MAX_SOURCES, count: 210 });
    expect(planMultiLink(rows(140), [taken]).kind).toBe("all_here");
  });

  it("has a message for each limit that says what is counted, in both languages", () => {
    for (const key of Object.values(MULTI_LINK_OVERFLOW_KEYS)) expect([MESSAGES.en[key], MESSAGES.ko[key]].every((text) => text?.includes("{n}"))).toBe(true);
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

describe("planLinkPairs - rows that already know their New (F6 same-text panel, C3)", () => {
  it("keeps the pairs as they come and saves one row on two New places and two rows on one New in one request", () => {
    const both: MultiLinkNew = { order: 1, targets: [{ key: 71, lang: "ko", partner_target_id: null }, { key: 72, lang: "ko", partner_target_id: null }] };
    const shared = next(2, 73);
    const plan = planLinkPairs([{ old: old(1, 11), target: both }, { old: old(2, 12), target: shared }, { old: old(3, 13), target: shared }]);
    expect(plan.kind).toBe("in_order");
    const body = buildMultiLinkSave(plan, context([sourceUnit(11), sourceUnit(12), sourceUnit(13)], { units: [groupUnit(11), groupUnit(12), groupUnit(13)], targets: [written(71), written(72), written(73)] }));
    expect(sourcesOf(body)).toEqual({ 71: [11], 72: [11], 73: [12, 13] });
    expect(body.units.map((unit) => [unit.unit_id, unit.disposition])).toEqual([[11, "assigned"], [12, "assigned"], [13, "assigned"]]);
  });

  it("refuses more than one request can carry instead of saving a part (Review Focus 5)", () => {
    const rows = Array.from({ length: MULTI_LINK_MAX_UNITS + 1 }, (_, index) => ({ old: old(index, index + 1), target: next(index, 9000 + index) }));
    expect(planLinkPairs(rows)).toEqual({ kind: "too_many", of: "units", limit: MULTI_LINK_MAX_UNITS, count: MULTI_LINK_MAX_UNITS + 1 });
    expect(planLinkPairs(rows.slice(0, MULTI_LINK_MAX_UNITS)).kind).toBe("in_order");
    const shared = next(1, 9000);
    const crowded = Array.from({ length: MULTI_LINK_MAX_SOURCES + 1 }, (_, index) => ({ old: old(index, index + 1), target: shared }));
    expect(planLinkPairs(crowded)).toEqual({ kind: "too_many", of: "sources", limit: MULTI_LINK_MAX_SOURCES, count: MULTI_LINK_MAX_SOURCES + 1 });
    const wide: MultiLinkNew = { order: 1, targets: Array.from({ length: MULTI_LINK_MAX_TARGETS + 1 }, (_, index) => ({ key: index + 1, lang: "ko" as const, partner_target_id: null })) };
    expect(planLinkPairs([{ old: old(1, 11), target: wide }])).toEqual({ kind: "too_many", of: "targets", limit: MULTI_LINK_MAX_TARGETS, count: MULTI_LINK_MAX_TARGETS + 1 });
  });

  it("counts a New that two rows share once", () => {
    const shared = next(1, 70);
    const rows = Array.from({ length: 3 }, (_, index) => ({ old: old(index, index + 1), target: shared }));
    expect(planLinkPairs(rows).kind).toBe("in_order");
  });

  it("has nothing to plan without rows", () => {
    expect(planLinkPairs([])).toEqual({ kind: "count_mismatch", oldCount: 0, newCount: 0 });
  });
});

describe("readSaveOverflow", () => {
  it("tells when the closed request is over the server limit - the rows the picked ones are merged with count too", () => {
    const body = { action: "confirm" as const, hold_reason: "", units: Array.from({ length: MULTI_LINK_MAX_UNITS + 1 }, (_, index) => ({ unit_id: index + 1, revision: 1, disposition: "assigned" as const, move_target_code: "", reason: "" })), targets: [], removed_target_ids: [] };
    expect(readSaveOverflow(body)).toEqual({ of: "units", limit: MULTI_LINK_MAX_UNITS, count: MULTI_LINK_MAX_UNITS + 1 });
    expect(readSaveOverflow({ ...body, units: [] })).toBeNull();
    const wide = { key: "t1", id: 1, source_unit_ids: Array.from({ length: MULTI_LINK_MAX_SOURCES + 1 }, (_, index) => index + 1) };
    expect(readSaveOverflow({ units: [], targets: [{ key: "t2", id: 2, source_unit_ids: [1] }, wide] })).toEqual({ of: "sources", limit: MULTI_LINK_MAX_SOURCES, count: MULTI_LINK_MAX_SOURCES + 1 });
  });
});
