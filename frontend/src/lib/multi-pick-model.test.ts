// 여럿 고른 줄의 합치기 · 표 벗기기 계획(쪼개기 먼저 설계 §9) - 이웃 검사와 막는 까닭만 화면이, 합치기 · 짝 다시 맺기는 서버가
import { describe, expect, it } from "vitest";

import type { UnitRow, ViewTable, ViewUnit } from "@/lib/api-sop";
import { stepInList } from "@/lib/classify-model";

import { type MultiRow, type NewPicks, type OldPicks, type RangeRow, NO_NEW_PICKS, NO_OLD_PICKS, isKeyRangeLive, listBulkActions, listKeyWalk, listLinkKeys, listNewRows, mapNewChecks, listRangeRows, planBulkClear, planBulkLang, planMultiMerge, planMultiUnwrap, listNewLinkIds, pickBandBox, pressNewPick, pressOldRow, readNewChecks, readNewFocus, readOldPress, startNewKeyRange, startNewPickRange, startOldKeyRange, stepNewKeyRange, stepOldKeyRange, toggleChecked } from "./multi-pick-model";

function u(id: number, over: Partial<ViewUnit> = {}): ViewUnit {
  return {
    id, display_id: `D-${id}`, kind: "sentence", spans: [], text: `t${id}`, lang: "ko", number: null, table_id: null, row_index: null, group_unit_id: null,
    status: "unassigned", pair_id: null, pos_seq: id, block_id: id, is_edited: false, can_unmerge: false, split_suggestion_id: null, ref: null, caption_refs: [], ...over,
  };
}
/** 문서 docId의 줄 - 첫 Unit은 한글, 둘째는 영어이고 둘이면 짝이다 */
function rowOf(docId: number, ko: number, en?: number): MultiRow {
  const pairId = en === undefined ? null : ko * 100 + en;
  const units = [u(ko, { pair_id: pairId }), ...(en === undefined ? [] : [u(en, { lang: "en", pair_id: pairId })])];
  return { key: `row-${ko}`, docId, units };
}
const row = (ko: number, en?: number) => rowOf(1, ko, en);
const none = () => false;
const reason = (rows: MultiRow[], order: number[] = [1, 2, 3]) => {
  const plan = planMultiMerge(rows, order, none);
  return plan.ok ? null : plan.reasonKey;
};

function table(id: number): ViewTable {
  return { id, table_index: id, label: { kind: "table", number: String(id + 1), text: `Table ${id + 1}`, duplicate_index: 0 }, parent_table_id: null, part: "body", n_rows: 2, n_cols: 2, is_layout: false, is_band: false, anchor: null };
}
const tables = new Map<number, ViewTable>([[4, table(4)], [5, table(5)]]);
/** 표 단위 unitId의 줄 - 표 id는 unitId 10 → 4, 11 → 5 */
const tableRowOf = (docId: number, unitId = 10): MultiRow => ({ key: `row-${unitId}`, docId, units: [u(unitId, { kind: "table", table_id: unitId - 6 })] });
const tableRow = (unitId: number) => tableRowOf(1, unitId);

describe("planMultiMerge", () => {
  it("merges alternating pair rows", () => expect(planMultiMerge([row(1, 2), row(3, 4)], [1, 2, 3, 4], none)).toEqual({ ok: true, value: [1, 2, 3, 4] }));

  it("merges separate-language pair rows when each language is a run", () => expect(planMultiMerge([row(1, 5), row(2, 6)], [1, 2, 5, 6], none)).toEqual({ ok: true, value: [1, 2, 5, 6] }));

  it("merges a lone row with a pair row of the same language next to it", () => expect(planMultiMerge([row(1), row(2, 3)], [1, 2, 3], none)).toEqual({ ok: true, value: [1, 2, 3] }));

  it("refuses a gap, another document, one row and an unsaved row", () => {
    expect(reason([row(1), row(3)], [1, 2, 3])).toBe("assign.bulk.why.notAdjacent");
    expect(reason([row(1), rowOf(9, 2)])).toBe("assign.bulk.why.otherDoc");
    expect(reason([row(1)])).toBe("assign.bulk.why.two");
    expect(planMultiMerge([row(1), row(2)], [1, 2], () => true)).toMatchObject({ reasonKey: "assign.ctx.why.unsaved" });
  });

  it("refuses unpaired rows in two languages", () => {
    const koOnly = row(1);
    const enOnly: MultiRow = { key: "row-2", docId: 1, units: [u(2, { lang: "en" })] };
    expect(reason([koOnly, enOnly], [1, 2])).toBe("assign.bulk.why.mixed");
  });

  it("refuses what the server would refuse to merge", () => {
    expect(reason([row(1), tableRow(10)], [1, 10])).toBe("split.noMergeKind");
    const toc: MultiRow = { key: "row-2", docId: 1, units: [u(2, { noise_kind: "toc" })] };
    expect(reason([row(1), toc], [1, 2])).toBe("split.noMergeToc");
  });
});

describe("planMultiUnwrap", () => {
  it("unwraps only tables of one document", () => {
    expect(planMultiUnwrap([tableRow(10), tableRow(11)], tables)).toEqual({ ok: true, value: [4, 5] });
    expect(planMultiUnwrap([tableRow(10), row(1)], tables)).toBeNull();
    expect(planMultiUnwrap([tableRow(10), tableRowOf(9, 11)], tables)).toMatchObject({ reasonKey: "assign.bulk.why.otherDoc" });
  });
});

describe("listNewRows", () => {
  it("reads New rows with their pair", () => {
    const units = new Map([u(70, { pair_id: 3 }), u(71, { lang: "en", pair_id: 3 }), u(72)].map((unit) => [unit.id, unit]));
    expect(listNewRows([70], units, 7)[0].units.map((unit) => unit.id)).toEqual([70, 71]);
    expect(listNewRows([71, 70, 72], units, 7).map((item) => item.units.map((unit) => unit.id))).toEqual([[70, 71], [72]]);
    expect(listNewRows([70], units, 7)[0].docId).toBe(7);
  });
});

describe("mapNewChecks", () => {
  it("marks a picked New box with its row and brings its pair mate along", () => {
    const units = new Map([1, 2, 3].map((id) => [id, u(id, id === 3 ? {} : { pair_id: 7, lang: id === 1 ? "ko" : "en" })] as const));
    expect([...mapNewChecks([2, 3], units)]).toEqual([[1, "pair-7"], [2, "pair-7"], [3, "unit-3"]]);
  });
});

describe("toggleChecked", () => {
  it("the key adds only the picked row, the click adds the active row too", () => {
    expect([...toggleChecked(new Set(), "b", "a", "key")]).toEqual(["b"]);
    expect([...toggleChecked(new Set(), "b", "a", "click")]).toEqual(["b", "a"]);
    expect([...toggleChecked(new Set(["b"]), "b", null, "key")]).toEqual([]);
  });

  it("the click adds the active row only while nothing is picked yet", () => expect([...toggleChecked(new Set(["b"]), "c", "a", "click")]).toEqual(["b", "c"]));
});

function unitRow(id: number, over: Partial<UnitRow> = {}, disposition = "unassigned"): UnitRow {
  return { unit_id: id, status: "unassigned", decision: { disposition, revision: 3 }, ...over } as unknown as UnitRow;
}
const rowMap = new Map([[1, unitRow(1, { status: "confirmed" }, "assigned")], [2, unitRow(2)]]);
const lone = (id: number, over: Partial<ViewUnit> = {}): MultiRow => ({ key: `row-${id}`, docId: 1, units: [u(id, over)] });

describe("planBulkClear", () => {
  it("clears only decided rows", () => {
    expect(planBulkClear([lone(1), lone(2)], rowMap)).toEqual({ ok: true, value: [{ unit_id: 1, revision: 3 }] });
    expect(planBulkClear([lone(2)], rowMap)).toMatchObject({ ok: false, reasonKey: "assign.bulk.why.notAssigned" });
  });
});

describe("planBulkLang", () => {
  const pair = (ko: number, en: number) => rowOf(1, ko, en);
  it("skips same-language, paired, merged, decided and non-text rows", () => {
    const rows = [lone(1), lone(2, { lang: "en" }), pair(3, 4), lone(5, { can_unmerge: true }), tableRow(10), lone(6)];
    expect(planBulkLang(rows, "en", (unit) => unit.id === 6)).toEqual({ ok: true, value: { unitIds: [1], skipped: 5 } });
    expect(planBulkLang([pair(3, 4)], "en", none)).toMatchObject({ ok: false, reasonKey: "assign.bulk.why.noneToChange" });
  });

  it("skips reference and neutral lines, refuses another document", () => {
    expect(planBulkLang([lone(1), lone(2, { lang: "ref" }), lone(3, { lang: "neutral" })], "en", none)).toEqual({ ok: true, value: { unitIds: [1], skipped: 2 } });
    expect(planBulkLang([lone(1), { ...lone(2), docId: 9 }], "en", none)).toMatchObject({ reasonKey: "assign.bulk.why.otherDoc" });
  });
});

describe("listBulkActions", () => {
  it("offers a bar per side", () => {
    const rows = [row(1), row(2)];
    expect(listBulkActions("old", rows)).toEqual(["delete", "unassign", "lang_ko", "lang_en", "merge"]);
    expect(listBulkActions("new", rows)).toEqual(["merge", "lang_ko", "lang_en"]);
    expect(listBulkActions("old", [tableRow(10), tableRow(11)])).toContain("unwrap");
    expect(listBulkActions("new", [tableRow(10), tableRow(11)])).toEqual(["merge", "unwrap", "lang_ko", "lang_en"]);
  });
});

// 문서 1의 줄 a~e(c는 확정, 화면 차례), 문서 2의 줄 x · y
const ORDER: RangeRow[] = [..."abcde"].map((key) => ({ key, docId: 1 })).concat([{ key: "x", docId: 2 }, { key: "y", docId: 2 }]);
const SETTLED = new Set(["c"]);
const at = (active: string | null) => ({ active, order: ORDER, isSettled: (key: string) => SETTLED.has(key) });
const keys = (picks: OldPicks) => [...picks.checked].sort().join("");
const skipped = (picks: OldPicks) => [...picks.skipped].sort().join("");

describe("pressOldRow (F3-R1)", () => {
  it("a plain click picks that row alone - the multi-pick is dropped and the row becomes the range anchor", () => {
    const picks = pressOldRow({ ...NO_OLD_PICKS, checked: new Set(["a", "b"]), anchor: "a" }, "d", "one", at("a"));
    expect([keys(picks), picks.anchor, skipped(picks)]).toEqual(["", "d", ""]);
  });

  it("Shift picks from the row picked last to the pressed row, in screen order, either direction", () => {
    expect(keys(pressOldRow(NO_OLD_PICKS, "b", "range", at("a")))).toBe("ab");
    expect(keys(pressOldRow(NO_OLD_PICKS, "a", "range", at("b")))).toBe("ab");
  });

  it("Shift again from the same anchor replaces the range - it grows and shrinks like a spreadsheet", () => {
    const wide = pressOldRow(NO_OLD_PICKS, "e", "range", at("a"));
    const narrow = pressOldRow(wide, "b", "range", at("a"));
    expect([keys(wide), keys(narrow), narrow.anchor]).toEqual(["abcde", "ab", "a"]);
  });

  it("confirmed and deleted rows inside a range are picked but skipped for linking, and counted", () => {
    const picks = pressOldRow(NO_OLD_PICKS, "e", "range", at("a"));
    expect([keys(picks), skipped(picks), listLinkKeys(picks).join("")]).toEqual(["abcde", "c", "abde"]);
  });

  it("Ctrl adds one row and takes it out again, and a row added with Ctrl is not skipped even when confirmed", () => {
    const added = pressOldRow(NO_OLD_PICKS, "c", "toggle", at("a"));
    expect([keys(added), skipped(added), added.anchor]).toEqual(["ac", "", "c"]);
    expect(keys(pressOldRow(added, "c", "toggle", at("a")))).toBe("a");
  });

  it("the active row that the first Ctrl+click brings along is skipped for linking when it is already confirmed", () => {
    const picks = pressOldRow(NO_OLD_PICKS, "a", "toggle", at("c"));
    expect([keys(picks), skipped(picks)]).toEqual(["ac", "c"]);
  });

  it("Ctrl then Shift adds the range from the Ctrl-picked row to what was picked", () => {
    const first = pressOldRow(NO_OLD_PICKS, "e", "toggle", at(null));
    const ranged = pressOldRow(pressOldRow(first, "a", "toggle", at(null)), "b", "range", at(null));
    expect([keys(ranged), ranged.anchor]).toEqual(["abe", "a"]);
  });

  it("Ctrl on a row a range skipped makes it a picked row for linking", () => {
    const ranged = pressOldRow(NO_OLD_PICKS, "d", "range", at("b"));
    const off = pressOldRow(ranged, "c", "toggle", at("b"));
    const on = pressOldRow(off, "c", "toggle", at("b"));
    expect([skipped(ranged), keys(off), keys(on), skipped(on)]).toEqual(["c", "bd", "bcd", ""]);
  });

  it("a range never reaches into another document - the pressed row alone is added and becomes the anchor, Ctrl still adds across documents", () => {
    const ranged = pressOldRow(NO_OLD_PICKS, "x", "range", at("b"));
    expect([keys(ranged), ranged.anchor]).toEqual(["x", "x"]);
    expect(keys(pressOldRow(ranged, "y", "range", at("b")))).toBe("xy");
    expect(keys(pressOldRow(NO_OLD_PICKS, "x", "toggle", at("b")))).toBe("bx");
  });

  it("starts over from the active row once the picks were cleared elsewhere (a stale anchor is not used)", () => {
    const stale: OldPicks = { checked: new Set(), anchor: "e", anchorBox: null, base: new Set(["e"]), skipped: new Set(["c"]) };
    const picks = pressOldRow(stale, "b", "range", at("a"));
    expect([keys(picks), skipped(picks)]).toEqual(["ab", ""]);
  });

  it("the key (no active row given) toggles only that row", () => {
    expect(keys(pressOldRow(NO_OLD_PICKS, "b", "toggle", { ...at(null) }))).toBe("b");
  });
});

describe("listRangeRows", () => {
  it("keeps one place per box in screen order - a pair row stands at each of its boxes - and leaves out what is not a row", () => {
    const rows = new Map([["p", { documentId: 1 }], ["q", { documentId: 1 }], ["r", { documentId: 2 }]]);
    const walk = [{ key: "p", boxId: 1 }, { key: "q", boxId: 2 }, { key: "p", boxId: 3 }, { key: null, boxId: null }, { key: "r", boxId: 4 }, { key: "gone", boxId: 5 }];
    expect(listRangeRows(walk, rows)).toEqual([{ key: "p", docId: 1, boxId: 1 }, { key: "q", docId: 1, boxId: 2 }, { key: "p", docId: 1, boxId: 3 }, { key: "r", docId: 2, boxId: 4 }]);
  });
});

// 한/영 따로 문서 - 한글 반쪽 뒤에 영어 반쪽. 화면 차례(박스마다): KO P1(1) · KO 외톨이 K(2) · KO P2(3) · EN P1(11) · EN 외톨이 E(12) · EN P2(13)
describe("pressOldRow - a range runs between the boxes that were pressed (KO/EN separate layout)", () => {
  const rowOfBox = new Map([[1, "P1"], [2, "K"], [3, "P2"], [11, "P1"], [12, "E"], [13, "P2"]]);
  const rows = new Map(["P1", "K", "P2", "E"].map((key) => [key, { documentId: 1 }]));
  const order = listRangeRows([...rowOfBox].map(([boxId, key]) => ({ key, boxId })), rows);
  const press = (picks: OldPicks, key: string, boxId: number, activeBoxId: number | null) => pressOldRow(picks, key, "range", { active: activeBoxId === null ? null : (rowOfBox.get(activeBoxId) ?? null), activeBoxId, boxId, order, isSettled: () => false });

  it("Shift between the English boxes of two pair rows picks what lies between them on screen - the English loner, not the Korean one far above", () => {
    expect(keys(press(NO_OLD_PICKS, "P2", 13, 11))).toBe(["E", "P1", "P2"].sort().join(""));
  });

  it("from the Korean box of the first pair to the English box of the second it is everything in between", () => {
    expect(keys(press(NO_OLD_PICKS, "P2", 13, 1))).toBe(["E", "K", "P1", "P2"].sort().join(""));
  });

  it("a second Shift press keeps the box it started from", () => {
    const wide = press(NO_OLD_PICKS, "P2", 13, 11);
    const narrow = press(wide, "E", 12, 1);
    expect([wide.anchorBox, keys(narrow)]).toEqual([11, ["E", "P1"].sort().join("")]);
  });

  it("Ctrl on a box makes that box the start of the next range", () => {
    const first = pressOldRow(NO_OLD_PICKS, "E", "toggle", { active: null, boxId: 12, order, isSettled: () => false });
    expect(keys(press(first, "P2", 13, null))).toBe(["E", "P2"].sort().join(""));
  });
});

describe("readOldPress (F3-R1)", () => {
  const paper = { canEdit: true, isPairView: false };
  it("a click is one row, Shift a range, Ctrl or Cmd one more or less", () => {
    expect(readOldPress({ shiftKey: false }, paper)).toBe("one");
    expect(readOldPress({ shiftKey: true }, paper)).toBe("range");
    expect(readOldPress({ shiftKey: false, additive: true }, paper)).toBe("toggle");
  });
  it("Pair view keeps its Shift+click - one row in or out, never a range", () => expect(readOldPress({ shiftKey: true }, { canEdit: true, isPairView: true })).toBe("toggle"));
  it("a reader cannot multi-pick", () => {
    expect(readOldPress({ shiftKey: true }, { canEdit: false, isPairView: false })).toBe("one");
    expect(readOldPress({ shiftKey: false, additive: true }, { canEdit: false, isPairView: false })).toBe("one");
  });
});

// ⇧G 범위 고르기(F3-R10) - 문서 1의 줄 a~e(c는 확정), 문서 2의 줄 x · y. 켜진 동안 J/K로 간 박스까지 기준점부터 고른다(Excel Shift+화살표)
describe("the key range - Shift+G then J/K (F3-R10)", () => {
  const step = (picks: OldPicks, key: string) => stepOldKeyRange(picks, key, null, { order: ORDER, isSettled: (item) => SETTLED.has(item) });
  const start = (picks: OldPicks, key: string) => startOldKeyRange(picks, key, null, (item) => SETTLED.has(item));

  it("Shift+G picks the box it starts on, J J reach three rows and K takes one back", () => {
    const on = start(NO_OLD_PICKS, "a");
    const two = step(on, "b");
    const three = step(two, "c");
    const back = step(three, "b");
    expect([keys(on), on.anchor, keys(two), keys(three), keys(back), back.anchor]).toEqual(["a", "a", "ab", "abc", "ab", "a"]);
  });

  it("going back past the start runs the range the other way from the same start", () => {
    const up = step(step(start(NO_OLD_PICKS, "c"), "b"), "a");
    expect([keys(up), up.anchor]).toEqual(["abc", "c"]);
  });

  it("confirmed and deleted rows the range runs over are picked but skipped for linking, as with a Shift+click range", () => {
    const picks = step(start(NO_OLD_PICKS, "b"), "d");
    expect([keys(picks), skipped(picks), listLinkKeys(picks).join("")]).toEqual(["bcd", "c", "bd"]);
    // 확정한 줄에서 켜도 같다 - 그 줄은 사람이 Ctrl로 콕 집은 줄이 아니다
    expect(skipped(start(NO_OLD_PICKS, "c"))).toBe("c");
  });

  it("a second Shift+G elsewhere adds a new range to what the first one left", () => {
    const first = step(start(NO_OLD_PICKS, "a"), "b");
    const again = step(start(first, "d"), "e");
    const shrink = step(again, "d");
    expect([keys(again), keys(shrink), shrink.anchor]).toEqual(["abde", "abd", "d"]);
  });

  it("does not use a stale anchor once the picks were cleared elsewhere", () => {
    const stale: OldPicks = { checked: new Set(), anchor: "e", anchorBox: null, base: new Set(["e"]), skipped: new Set(["c"]) };
    const on = start(stale, "b");
    expect([keys(on), skipped(on), keys(step(on, "d"))]).toEqual(["b", "", "bcd"]);
  });

  it("does not reach into another document - J onto another document's row adds that row alone and starts there", () => {
    const crossed = step(step(start(NO_OLD_PICKS, "d"), "e"), "x");
    expect([keys(crossed), crossed.anchor, keys(step(crossed, "y"))]).toEqual(["dex", "x", "dexy"]);
  });

  it("keeps the box it started on, so a pair row's start does not jump to its other box", () => {
    expect(startOldKeyRange(NO_OLD_PICKS, "P1", 11, () => false).anchorBox).toBe(11);
  });
});

describe("the key range on New boxes (F3-R10)", () => {
  const order = [1, 2, 3, 4, 5, 6];
  const ids = (checked: ReadonlySet<number>) => [...checked].sort((a, b) => a - b).join(",");

  it("Shift+G picks the box, J J reach three boxes and K takes one back", () => {
    const on = startNewKeyRange(new Set(), 2);
    expect([ids(on.checked), ids(stepNewKeyRange(on.range, order, 4)), ids(stepNewKeyRange(on.range, order, 3)), ids(stepNewKeyRange(on.range, order, 1))]).toEqual(["2", "2,3,4", "2,3", "1,2"]);
  });

  it("adds a new range to the boxes picked before it", () => {
    const on = startNewKeyRange(new Set([6]), 2);
    expect([ids(on.checked), ids(stepNewKeyRange(on.range, order, 3))]).toEqual(["2,6", "2,3,6"]);
  });

  it("a box the walk does not know is added alone", () => {
    expect(ids(stepNewKeyRange(startNewKeyRange(new Set(), 2).range, order, 9))).toBe("2,9");
  });
});

describe("pressNewPick - New boxes take the same clicks as Old rows (F3-R1 · R2)", () => {
  const order = [1, 2, 3, 4, 5, 6];
  const ids = (picks: NewPicks) => [...picks.checked].sort((a, b) => a - b).join(",");
  const at = (active: number | null, docId = 1) => ({ docId, active, order });

  it("a plain click drops the New multi-pick - the pressed box alone is the New pick", () => {
    const picked = pressNewPick(NO_NEW_PICKS, 2, "toggle", at(1));
    expect(ids(pressNewPick(picked, 5, "one", at(2)))).toBe("");
  });

  it("Shift picks from the box picked last to the pressed box in J/K order, either way, and a second Shift from the same start replaces the range", () => {
    const down = pressNewPick(NO_NEW_PICKS, 4, "range", at(2));
    expect([ids(down), ids(pressNewPick(down, 1, "range", at(4))), ids(pressNewPick(NO_NEW_PICKS, 1, "range", at(3)))]).toEqual(["2,3,4", "1,2", "1,2,3"]);
  });

  it("Ctrl adds one box - the first time together with the box picked now - and takes it out again", () => {
    const added = pressNewPick(NO_NEW_PICKS, 4, "toggle", at(2));
    expect([ids(added), ids(pressNewPick(added, 6, "toggle", at(4))), ids(pressNewPick(added, 4, "toggle", at(4)))]).toEqual(["2,4", "2,4,6", "2"]);
  });

  it("Ctrl then Shift adds the range from the Ctrl-picked box to what was picked", () => {
    const added = pressNewPick(pressNewPick(NO_NEW_PICKS, 1, "toggle", at(null)), 4, "toggle", at(1));
    expect(ids(pressNewPick(added, 6, "range", at(4)))).toBe("1,4,5,6");
  });

  it("with no start or a box the walk does not know, Shift adds the pressed box alone and starts there", () => {
    const alone = pressNewPick(NO_NEW_PICKS, 3, "range", at(null));
    expect([ids(alone), ids(pressNewPick(alone, 5, "range", at(3))), ids(pressNewPick(alone, 9, "range", at(3)))]).toEqual(["3", "3,4,5", "3,9"]);
  });

  it("does not use a stale start once the picks were cleared elsewhere", () => {
    const stale: NewPicks = { docId: 1, checked: new Set(), anchor: 6, base: new Set([6]), swept: new Set([6]) };
    expect(ids(pressNewPick(stale, 3, "range", at(2)))).toBe("2,3");
  });

  it("picks made in another New document are stale - they are not counted there and a press starts over", () => {
    const picked = pressNewPick(NO_NEW_PICKS, 4, "range", at(2));
    expect([ids(picked), [...readNewChecks(picked, 1, true)].length, [...readNewChecks(picked, 2, true)].length, [...readNewChecks(picked, 1, false)].length, ids(pressNewPick(picked, 5, "toggle", at(3, 2)))]).toEqual(["2,3,4", 3, 0, 0, "3,5"]);
  });

  it("a box that cannot be linked yet (a heading) inside a Shift range is skipped for linking and counted - the rest link", () => {
    const ranged = pressNewPick(NO_NEW_PICKS, 4, "range", at(1));
    const whyOf = (id: number) => (id === 2 ? "assign.pick.why.heading" : null);
    expect(listNewLinkIds(ranged, ranged.checked, whyOf)).toEqual({ ids: [1, 3, 4], skipped: 1 });
  });

  it("the skip reads whether the box can be linked now - once a heading can be linked it is no longer skipped", () => {
    const ranged = pressNewPick(NO_NEW_PICKS, 3, "range", at(1));
    expect(listNewLinkIds(ranged, ranged.checked, () => null)).toEqual({ ids: [1, 2, 3], skipped: 0 });
  });

  it("a range of only unlinkable boxes is not skipped - the link stops with the reason", () => {
    const ranged = pressNewPick(NO_NEW_PICKS, 2, "range", at(1));
    expect(listNewLinkIds(ranged, ranged.checked, () => "assign.pick.why.heading")).toEqual({ ids: [1, 2], skipped: 0 });
  });

  it("a box picked with Ctrl is never skipped, and Ctrl on a skipped box makes it a picked box for linking", () => {
    const whyOf = (id: number) => (id === 2 || id === 6 ? "assign.pick.why.heading" : null);
    const ranged = pressNewPick(NO_NEW_PICKS, 3, "range", at(1));
    const withCtrl = pressNewPick(ranged, 6, "toggle", at(3));
    const reTaken = pressNewPick(pressNewPick(withCtrl, 2, "toggle", at(6)), 2, "toggle", at(2));
    expect([listNewLinkIds(withCtrl, withCtrl.checked, whyOf), listNewLinkIds(reTaken, reTaken.checked, whyOf)]).toEqual([{ ids: [1, 3, 6], skipped: 1 }, { ids: [1, 3, 6, 2], skipped: 0 }]);
  });

  it("Shift+G sweeps the boxes J/K run over like a Shift range", () => {
    const whyOf = (id: number) => (id === 3 ? "assign.pick.why.heading" : null);
    const on = startNewPickRange(NO_NEW_PICKS, 2, 1);
    const stepped = pressNewPick(on, 4, "range", { docId: 1, active: null, order });
    expect([ids(on), ids(stepped), listNewLinkIds(stepped, stepped.checked, whyOf).skipped]).toEqual(["2", "2,3,4", 1]);
  });

  it("the New pick follows the pressed box - a box taken out with Ctrl hands it to the last one left, or to none", () => {
    const two = pressNewPick(NO_NEW_PICKS, 4, "toggle", at(2));
    expect([readNewFocus(two, 4, "toggle"), readNewFocus(pressNewPick(two, 4, "toggle", at(4)), 4, "toggle"), readNewFocus(pressNewPick(pressNewPick(two, 4, "toggle", at(4)), 2, "toggle", at(2)), 2, "toggle"), readNewFocus(NO_NEW_PICKS, 5, "one")]).toEqual([4, 2, null, 5]);
  });
});

describe("when the key range is over (F3-R10)", () => {
  const now = (side: "old" | "new" | null, oldCount: number, newCount = 0) => ({ side, oldCount, newCount });

  it("stays on while its side is the one being worked on and something is picked there", () => {
    expect(isKeyRangeLive({ side: "old" }, now("old", 2))).toBe(true);
    expect(isKeyRangeLive(startNewKeyRange(new Set(), 1).range, now("new", 0, 1))).toBe(true);
  });

  it("ends when a New is picked - the picks stay for the link", () => expect(isKeyRangeLive({ side: "old" }, now("new", 3))).toBe(false));

  it("ends when the picks were cleared - Esc, a link, a plain click", () => {
    expect(isKeyRangeLive({ side: "old" }, now("old", 0))).toBe(false);
    expect(isKeyRangeLive(startNewKeyRange(new Set(), 1).range, now("new", 0, 0))).toBe(false);
  });

  it("is off when it was never started", () => expect(isKeyRangeLive(null, now("old", 2))).toBe(false));
});

describe("J/K while the Old key range is on (F3-R10)", () => {
  // 화면 차례 - 줄 a · 목차 블록 · 줄 b. 블록에 서면 고름이 비므로 범위 동안은 블록을 건너뛴다
  const walk = ["u:1", "toc:5", "u:2"];
  const isBlock = (key: string) => key.startsWith("toc:");

  it("steps over a contents, cover or history block so the picks are kept", () => {
    expect(stepInList(walk, listKeyWalk(walk, true, isBlock), "u:1", 1)).toBe("u:2");
    expect(stepInList(walk, listKeyWalk(walk, true, isBlock), "u:2", -1)).toBe("u:1");
  });

  it("still stops on the block when no range is on", () => {
    expect(stepInList(walk, listKeyWalk(walk, false, isBlock), "u:1", 1)).toBe("toc:5");
  });
});

describe("pickBandBox", () => {
  const picked = new Set([2, 3, 5]);
  const order = [1, 2, 3, 4, 5, 6];

  it("uses the box that joined the picks last, then the picked box", () => {
    expect(pickBandBox(3, 5, picked, order)).toBe(3);
    expect(pickBandBox(4, 2, picked, order)).toBe(2);
  });

  it("falls back to the last picked box in document order when both left the picks (A, Ctrl+B, Ctrl+A)", () => {
    expect(pickBandBox(1, 1, picked, order)).toBe(5);
    expect(pickBandBox(null, null, new Set([9]), order)).toBeNull();
  });
});
