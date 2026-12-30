// Step No. 줄여 쓰기의 셈 - 글과 규칙마다의 단계는 서버 값이고, 여기서는 고르고 세고 겹치기만 본다
import { describe, expect, it } from "vitest";

import type { PreviewSheet, StepPlace, TargetStep } from "./api-export";
import {
  applyLevels, buildLevelMap, buildLevelOps, buildRuleMap, canPickStep, createStepStore, listPillsBetween, listPillsInArea, listStepPills, parsePillView, readFixedReason, readLevelName, readPillText, readRuleEffect,
} from "./step-level-model";

const LEVELS = ["A (Chapter 2, 2.1)", "2.1", "Chapter 2"];
const place = (cardId: number | null, overrides: Partial<StepPlace> = {}): StepPlace => ({ card_id: cardId, document_id: 1, levels: LEVELS, level: 0, rules: [0, 1, 1, 2], ...overrides });
const step = (places: StepPlace[]): TargetStep => ({ text: places[0].levels[places[0].level], paragraph_ids: [], places });
const top = (cardId: number, text = "7"): TargetStep => step([place(cardId, { levels: [text], rules: [0, 0, 0, 0] })]);

function sheetOf(...rows: TargetStep[][]): PreviewSheet {
  return {
    name: "Restructuring", headers: ["Step No."], total: rows.length, widths: [1], bands: [], column_keys: ["to_step_no"],
    rows: rows.map((steps, at) => ({ cells: [""], meta: { paragraph_id: at, mapping_id: at, shared_cols: [], groups: [{ docs: [], steps }] } })),
  };
}

describe("step levels", () => {
  it("lets only a card with a higher level be picked, and says why not", () => {
    expect(canPickStep(step([place(1)]))).toBe(true);
    expect([canPickStep(top(2)), readFixedReason(top(2))]).toEqual([false, "top"]);
    const whole = step([place(null)]);
    expect([canPickStep(whole), readFixedReason(whole)]).toEqual([false, "document"]);
  });

  it("shows two texts in one pill when its places part", () => {
    const shared = step([place(1), place(2)]);
    expect(readPillText(shared, new Map([[1, 1], [2, 1]]))).toBe("2.1");
    expect(readPillText(shared, new Map([[2, 1]]))).toBe("A (Chapter 2, 2.1) / 2.1");
    expect(readPillText(step([place(null)]), new Map([[1, 1]]))).toBe(LEVELS[0]);
  });

  it("counts what a rule changes and what stays", () => {
    const steps = [step([place(1)]), top(2), top(3), step([place(4, { level: 1 })])];
    expect(readRuleEffect(steps, buildRuleMap(steps, "number"))).toEqual({ changes: 1, stays: 3, sample: { from: LEVELS[0], to: "2.1" }, stayTexts: ["7", "2.1"] });
    expect(readRuleEffect([top(2)], buildRuleMap([top(2)], "top"))).toEqual({ changes: 0, stays: 1, sample: null, stayTexts: ["7"] });
  });

  it("sends one op a level, without the cards already there", () => {
    const steps = [step([place(1), place(2, { level: 1 })]), step([place(3, { rules: [0, 2, 1, 2] })]), step([place(null)])];
    expect(buildLevelOps(steps, buildRuleMap(steps, "number"))).toEqual([
      { op: "step_level", mapping_ids: [1], level: 1 },
      { op: "step_level", mapping_ids: [3], level: 2 },
    ]);
    expect(buildLevelOps([step([place(1)])], buildLevelMap([place(1)], 0))).toEqual([]);
    const many = Array.from({ length: 2001 }, (_, at) => step([place(at + 1)]));
    expect(buildLevelOps(many, buildRuleMap(many, "top")).map((op) => op.op === "step_level" && op.mapping_ids.length)).toEqual([2000, 1]);
  });

  it("lays the chosen levels over the table - a pill splits where its places part, equal ones join", () => {
    const sheet = sheetOf([step([place(1), place(2)])], [step([place(3)]), step([place(4, { level: 1 })])], [top(5)]);
    const shown = applyLevels(sheet, new Map([[2, 1], [3, 1]]));
    const texts = (at: number) => shown.rows[at].meta?.groups?.[0].steps.map((item) => [item.text, item.places.map((one) => one.card_id)]);
    expect(texts(0)).toEqual([[LEVELS[0], [1]], ["2.1", [2]]]);
    expect(texts(1)).toEqual([["2.1", [3, 4]]]);
    expect(shown.rows[2]).toBe(sheet.rows[2]);
    expect(applyLevels(sheet, new Map())).toBe(sheet);
  });

  it("lists pills from top to bottom and picks a range either way", () => {
    const ids = listStepPills(sheetOf([step([place(1)]), top(2)], [top(3)])).map((pill) => pill.id);
    expect(ids).toEqual(["0:0:0", "0:0:1", "1:0:0"]);
    expect(listPillsBetween(ids, "1:0:0", "0:0:1")).toEqual(["0:0:1", "1:0:0"]);
    expect(listPillsBetween(ids, "gone", "0:0:1")).toEqual([]);
  });

  it("picks the pills of every row the area touches, wherever the drag starts", () => {
    const rows = [{ ids: ["a1", "a2"], top: 40, bottom: 60 }, { ids: ["b1"], top: 80, bottom: 100 }, { ids: ["c1", "c2"], top: 100, bottom: 120 }];
    const pick = (from: number, to: number, fromPill: string | null = null, toPill: string | null = null) => listPillsInArea(rows, { y: from, pill: fromPill }, { y: to, pill: toPill });
    expect(pick(10, 90)).toEqual(["a1", "a2", "b1"]); // 필이 없는 줄에서 시작
    expect(pick(110, 65)).toEqual(["b1", "c1", "c2"]); // 위로
    expect(pick(62, 78)).toEqual([]);
    expect(pick(50, 50)).toEqual(["a1", "a2"]);
    expect(pick(50, 110, "a2", "c1")).toEqual(["a2", "b1", "c1"]);
    expect(pick(110, 50, "c1", "a2")).toEqual(["a2", "b1", "c1"]);
    expect(pick(50, 90, "a2")).toEqual(["a2", "b1"]);
    expect(pick(50, 52, "a2")).toEqual(["a1", "a2"]);
  });

  it("names a level by what it keeps", () => {
    const deep = place(1, { levels: ["A (6, 6.1.2)", "A", "6.1.2", "6.1", "6"], rules: [0, 2, 1, 4] });
    const names = (level: number) => deep.levels.map((_, at) => readLevelName({ ...deep, level }, at)).map((name) => (name === null ? "" : `${name.key}${name.n || ""}`));
    expect(names(0)).toEqual(["full", "up1", "number", "up3", "top"]);
    expect(names(2)).toEqual(["full", "", "number", "up1", "top"]);
  });

  it("tells only the picked pills about the option under the pointer", () => {
    const store = createStepStore();
    const read = (id: string, item: TargetStep) => parsePillView(store.read(id, item));
    store.pick(["a", "b"]);
    store.preview(new Map([[1, 1]]));
    expect(read("a", step([place(1)]))).toEqual({ isPicked: true, mark: "on", text: "2.1" });
    expect(read("b", top(2))).toEqual({ isPicked: true, mark: "no", text: "7" });
    expect(read("c", step([place(1)]))).toEqual({ isPicked: false, mark: null, text: LEVELS[0] });
    store.clear();
    expect(read("a", step([place(1)]))).toEqual({ isPicked: false, mark: null, text: LEVELS[0] });
  });
});
