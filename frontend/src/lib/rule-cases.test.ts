/**
 * Frontend copies of backend rules answer the same as the backend, case by case.
 * Cases and answers come from backend/scripts/dump_rule_cases.py (rule-cases.json, kept current by backend tests/test_rule_cases.py).
 */

import { describe, expect, it } from "vitest";

import type { ChangeType, CoverStatus, Disposition, NumberStyle, UnitLang } from "./api-sop";
import { buildBlockPlaces, readCaptionHead } from "./caption-slot-model";
import { planContinue } from "./continue-number-model";
import { findReopenedUnitIds, isTitleExcluded, readRowState, readUnitChangeType } from "./classify-model";
import { normalizeIdentity } from "./identity-text";
import { MAX_NUMBER_CHARS, planFollow } from "./number-model";
import { countChangeSources, planPairLink, type PairLinkOld } from "./pair-link-model";
import cases from "./rule-cases.json";
import { getRowLevels, MAX_LEVEL } from "./strip-pill-model";
import { planTableLink } from "./table-link-model";
import { RULE_HEADING_TARGET, TEXT_TARGET_KINDS } from "./target-kind";
import { BULLET_SYMBOLS, getSectionDepths, MAX_BULLET_LEVEL, MAX_INDENT_LEVEL, NUMBER_STYLES, numberLines } from "./section-number";
import { orderUnwrapped, orderUnwrappedLines } from "./unwrap-order-model";

const toRecord = (map: ReadonlyMap<number, unknown>) => Object.fromEntries([...map].sort(([a], [b]) => a - b).map(([k, v]) => [String(k), v]));

describe("rule cases shared with the backend", () => {
  it("uses the same constants", () => {
    expect({
      MAX_INDENT_LEVEL,
      MAX_BULLET_LEVEL,
      BULLET_SYMBOLS: [...BULLET_SYMBOLS],
      MAX_NUMBER_CHARS,
      MAX_ROW_LEVEL: MAX_LEVEL,
      RULE_HEADING_TARGET,
      TEXT_TARGET_KINDS: [...TEXT_TARGET_KINDS],
    }).toEqual({ ...cases.constants, NUMBER_STYLES: undefined });
    // The frontend orders styles for its buttons; the set of values must match.
    expect([...NUMBER_STYLES].sort()).toEqual([...cases.constants.NUMBER_STYLES].sort());
  });

  it.each(cases.number_lines)("numberLines($base, $depths) matches outputs.number_lines", ({ base, depths, numbers }) => {
    expect(numberLines(base, depths)).toEqual(numbers);
  });

  it.each(cases.plan_follow)("planFollow($numbers, $index, $next) matches numbering.plan_follow", ({ numbers, index, next, follow }) => {
    expect(toRecord(planFollow(numbers, index, next))).toEqual(follow);
  });

  it.each(cases.plan_continue.map((c, i) => ({ ...c, i })))("planContinue case $i matches numbering.plan_continue", ({ lines, table_id, changes }) => {
    const flow = lines.map((line) => ({ number: line.number, lang: line.lang as UnitLang, kind: line.kind, tableId: line.table_id, isCell: line.is_cell }));
    expect(toRecord(planContinue(flow, table_id))).toEqual(changes);
  });

  it.each(cases.bullet_depths)("getSectionDepths bullet lines match outputs.get_bullet_depths", ({ items, depths }) => {
    const section = { counts_lines: true, number: null, items: items.map((item) => ({ ...item, number_style: item.number_style as NumberStyle, number: null })) };
    const shown = getSectionDepths(section);
    expect(depths.map((depth, i) => (depth === null ? null : shown[i]))).toEqual(depths);
  });

  it.each(cases.block_places.map((c, i) => ({ ...c, i })))("buildBlockPlaces case $i matches caption_slot.build_block_places", ({ blocks, tables, places }) => {
    // JSON widens `kind` to string; the backend wrote only real block kinds.
    expect(toRecord(buildBlockPlaces(blocks as Parameters<typeof buildBlockPlaces>[0], tables))).toEqual(places);
  });

  it.each(cases.caption_heads)("readCaptionHead($text) matches renumber caption heads", ({ text, table, figure }) => {
    expect([readCaptionHead(text, "table")?.number ?? null, readCaptionHead(text, "figure")?.number ?? null]).toEqual([table, figure]);
  });

  it.each(cases.row_levels.map((c, i) => ({ ...c, i })))("getRowLevels case $i matches numbering.build_row_levels", ({ rows, levels }) => {
    const levelRows = rows.map((row, index) => ({ key: String(index), part: "body", sectionLabel: row.label, shift: row.shift, hasCell: row.has_cell, pairTopOf: row.pair_top === null ? null : String(row.pair_top) }));
    const shown = getRowLevels(levelRows);
    expect(levelRows.map((row) => shown.get(row.key)?.level)).toEqual(levels);
  });

  it.each(cases.pair_link.map((c, i) => ({ ...c, i })))("countChangeSources case $i matches pair_link.count_change_sources", ({ sources, pair_of, lang_of, count }) => {
    const pairOf = new Map(Object.entries(pair_of).map(([unitId, pairId]) => [Number(unitId), pairId]));
    const langOf = lang_of === null ? undefined : new Map(Object.entries(lang_of).map(([unitId, lang]) => [Number(unitId), lang as UnitLang]));
    expect(countChangeSources(sources, pairOf, langOf)).toBe(count);
  });

  it.each(cases.unit_change_type)("readUnitChangeType($change_type, $lang, $unit_lang) matches outputs.read_unit_change_type", ({ change_type, lang, unit_lang, read }) => {
    expect(readUnitChangeType({ change_type: change_type as ChangeType | null, lang: lang as UnitLang }, unit_lang as UnitLang) ?? null).toBe(read);
  });

  it.each(cases.pair_plan.map((c, i) => ({ ...c, i })))("planPairLink case $i matches pair_link.plan_pair_link", ({ olds, pool, news, links, sources_by_target, translation_targets, moved }) => {
    // JSON widens lang and disposition to string; the backend wrote only real values. null disposition means unknown
    const toOld = (unit: (typeof olds)[number]): PairLinkOld => ({ id: unit.id, lang: unit.lang as UnitLang, pair_id: unit.pair_id, ...(unit.disposition === null ? {} : { disposition: unit.disposition as PairLinkOld["disposition"] }) });
    const plan = planPairLink({
      olds: olds.map(toOld),
      pool: pool.map(toOld),
      news: news.map((item) => ({ key: item.key, lang: item.lang as UnitLang, partner_target_id: item.partner_target_id })),
      links: new Map(Object.entries(links).map(([unitId, keys]) => [Number(unitId), keys])),
    });
    expect(toRecord(plan.sourcesByTarget)).toEqual(sources_by_target);
    expect([...plan.translationTargets].sort((a, b) => a - b)).toEqual(translation_targets);
    expect(plan.moved.map((move) => ({ unit_id: move.unitId, from: move.from, to: move.to }))).toEqual(moved);
  });

  it.each(cases.hidden_links.map((c, i) => ({ ...c, i })))("findReopenedUnitIds case $i matches hidden_sections.find_reopened_unit_ids", ({ units, hidden, reopened }) => {
    const rows = units.map((unit) => ({ unit_id: unit.unit_id, group_unit_id: unit.group_unit_id, status: unit.status as CoverStatus, target_ids: unit.target_ids, decision: { disposition: unit.disposition as Disposition } }));
    expect([...findReopenedUnitIds(rows, new Set(hidden))].sort((a, b) => a - b)).toEqual(reopened);
  });

  it.each(cases.title_excluded.map((c, i) => ({ ...c, i })))("excluded heading case $i matches status.is_title_excluded and the row status", ({ units, excluded, row_status }) => {
    const flags = units.map((unit) => isTitleExcluded(unit.is_top_heading, unit.status as CoverStatus));
    expect(flags).toEqual(excluded);
    // The backend row status puts "excluded" last; the screen keeps the four stored statuses and carries the exclusion as a flag.
    const row = readRowState(units.map((unit, index) => ({ status: unit.status as CoverStatus, title_excluded: flags[index] })));
    expect(row.excluded ? "excluded" : row.status).toBe(row_status);
  });

  it.each(cases.identity_text.map((c, i) => ({ ...c, i })))("normalizeIdentity case $i matches identity_text.normalize_identity", ({ text, normalized }) => {
    expect(normalizeIdentity(text)).toBe(normalized);
  });

  it.each(cases.table_link.map((c, i) => ({ ...c, i })))("planTableLink case $i matches table_link.plan_table_link", ({ old, new: next, change_type, cell_links, changed_cells, grid_change }) => {
    const plan = planTableLink(old, next);
    expect({ change_type: plan.changeType, cell_links: plan.cellLinks, changed_cells: plan.changedCells, grid_change: plan.gridChange }).toEqual({ change_type, cell_links, changed_cells, grid_change });
  });

  it.each(cases.unwrap_order.map((c, i) => ({ ...c, i })))("orderUnwrapped case $i matches unwrap_order.order_unwrapped", ({ lines, order }) => {
    expect(orderUnwrapped(lines, (line) => line.seq, (line) => line.pos).map((line) => line.id)).toEqual(order);
  });

  it.each(cases.unwrap_lines.map((c, i) => ({ ...c, i })))("orderUnwrappedLines case $i matches unwrap_order.order_unwrapped_lines", ({ items, seqs, order }) => {
    const blocks = new Map(items.map((item) => [item.line, item.block]));
    const seqOf = (line: number) => (seqs as Record<string, number | undefined>)[String(line)];
    expect(orderUnwrappedLines(items, (item) => item.line, (line) => blocks.get(line) ?? null, seqOf).map((item) => item.id)).toEqual(order);
  });
});
