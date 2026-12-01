import { describe, expect, it } from "vitest";

import { collectPairUnits, countChangeSources, planPairLink, type PairLinkNew, type PairLinkOld } from "./pair-link-model";

// Old 짝 7: KO 10 · EN 20. New C-3(KO 30 · EN 31 짝), C-7(EN 70), KO만 있는 C-5(50)
const KO: PairLinkOld = { id: 10, lang: "ko", pair_id: 7 };
const EN: PairLinkOld = { id: 20, lang: "en", pair_id: 7 };
const C3_KO: PairLinkNew = { key: 30, lang: "ko", partner_target_id: 31 };
const C3_EN: PairLinkNew = { key: 31, lang: "en", partner_target_id: 30 };
const C5_KO: PairLinkNew = { key: 50, lang: "ko", partner_target_id: null };

const sources = (plan: ReturnType<typeof planPairLink>) => Object.fromEntries([...plan.sourcesByTarget]);

describe("planPairLink - a KO/EN pair links together (F1)", () => {
  it("puts both units on a New that has only one language and marks it a translation link", () => {
    const plan = planPairLink({ olds: [KO, EN], news: [C5_KO] });
    expect(sources(plan)).toEqual({ 50: [10, 20] });
    expect([...plan.translationTargets]).toEqual([50]);
    expect(plan.moved).toEqual([]);
  });

  it("links language to language when the New is a KO/EN pair", () => {
    const plan = planPairLink({ olds: [KO, EN], news: [C3_KO, C3_EN] });
    expect(sources(plan)).toEqual({ 30: [10], 31: [20] });
    expect(plan.translationTargets.size).toBe(0);
  });

  it("adds the New partner when only one side of the New pair was picked", () => {
    expect(sources(planPairLink({ olds: [KO, EN], news: [C3_KO] }))).toEqual({ 30: [10], 31: [20] });
  });

  it("brings the Old partner from the pool when one side was picked", () => {
    expect(sources(planPairLink({ olds: [EN], pool: [KO, EN, { id: 11, lang: "ko", pair_id: 8 }], news: [C5_KO] }))).toEqual({ 50: [10, 20] });
  });

  it("moves the partner's link from another New to this one", () => {
    // 짝 EN이 C-7에 이어져 있다 - 이번 New(KO만 있는 C-3)로 옮긴다
    const plan = planPairLink({ olds: [KO, EN], news: [{ key: 30, lang: "ko", partner_target_id: null }], links: new Map([[20, [70]]]) });
    expect(plan.moved).toEqual([{ unitId: 20, from: 70, to: 30 }]);
  });

  it("keeps a link that stays in the plan", () => {
    const plan = planPairLink({ olds: [KO, EN], news: [C3_KO, C3_EN], links: new Map([[20, [31]], [10, [30]]]) });
    expect(plan.moved).toEqual([]);
  });

  it("test_plan_pair_link_skips_deleted_partner: carries only the living unit", () => {
    const plan = planPairLink({ olds: [KO, { ...EN, disposition: "delete" }], news: [C5_KO] });
    expect(sources(plan)).toEqual({ 50: [10] });
    expect(plan.translationTargets.size).toBe(0);
  });

  it("re-decides a pair that is deleted as a whole", () => {
    const deleted = [{ ...KO, disposition: "delete" as const }, { ...EN, disposition: "delete" as const }];
    expect(collectPairUnits(deleted).map((unit) => unit.id)).toEqual([10, 20]);
  });

  it("leaves an unpaired row as before", () => {
    const lone: PairLinkOld = { id: 12, lang: "ko", pair_id: null };
    expect(sources(planPairLink({ olds: [lone], news: [C5_KO] }))).toEqual({ 50: [12] });
    // 줄에 없는 언어의 New는 줄 단위가 출처다(번역)
    const plan = planPairLink({ olds: [lone], news: [C3_KO, C3_EN] });
    expect(sources(plan)).toEqual({ 30: [12], 31: [12] });
    expect([...plan.translationTargets]).toEqual([31]);
  });

  it("does not treat a reference or neutral unit as a translation", () => {
    const table: PairLinkOld = { id: 13, lang: "neutral", pair_id: null };
    const plan = planPairLink({ olds: [table], news: [{ key: 60, lang: "neutral", partner_target_id: null }] });
    expect(sources(plan)).toEqual({ 60: [13] });
    expect(plan.translationTargets.size).toBe(0);
  });
});

describe("countChangeSources", () => {
  it("counts a pair as one source", () => {
    expect(countChangeSources([10, 20], new Map([[10, 7], [20, 7]]))).toBe(1);
    expect(countChangeSources([10, 20], new Map())).toBe(2);
    expect(countChangeSources([10, 20, 11], new Map([[10, 7], [20, 7], [11, 8]]))).toBe(2);
  });

  it("counts two sentences of one language inside a pair apart when it knows the languages", () => {
    const pairOf = new Map([[10, 7], [11, 7], [20, 7]]);
    expect(countChangeSources([10, 20], pairOf, new Map([[10, "ko"], [20, "en"]]))).toBe(1);
    expect(countChangeSources([10, 11, 20], pairOf, new Map([[10, "ko"], [11, "ko"], [20, "en"]]))).toBe(2);
  });
});
