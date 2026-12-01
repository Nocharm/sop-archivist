// 짝 제안(F2-R4) - 서로 짝인 New 두 문장에 하나씩 이어진 짝 없는 Old KO · EN 줄만 제안하고, 막힌 줄은 빼는지 본다.
import { describe, expect, it } from "vitest";

import { listPairSuggestions, type PairSuggestTarget, type PairSuggestUnit } from "./pair-suggest-model";

const unit = (id: number, lang: PairSuggestUnit["lang"], over: Partial<PairSuggestUnit> = {}): PairSuggestUnit => ({
  id, kind: "sentence", lang, pair_id: null, group_unit_id: null, noise_kind: null, ...over,
});
const target = (id: number, lang: PairSuggestTarget["lang"], sources: number[], partner: number | null): PairSuggestTarget => ({
  target_id: id, lang, source_unit_ids: sources, partner_target_id: partner,
});

// Old KO 1 → New KO 101, Old EN 2 → New EN 102, 101 ↔ 102는 New 짝
const UNITS = [unit(1, "ko"), unit(2, "en")];
const WRITTEN = [target(101, "ko", [1], 102), target(102, "en", [2], 101)];

describe("listPairSuggestions", () => {
  it("suggests an unpaired Old KO · EN couple linked one each to a New KO · EN pair", () => {
    expect(listPairSuggestions({ units: UNITS, written: WRITTEN })).toEqual([{ key: "1-2", koId: 1, enId: 2, unitIds: [1, 2] }]);
  });

  it("leaves out a confirmed or suggested pair, a reference line and an unsaved pick", () => {
    expect(listPairSuggestions({ units: [unit(1, "ko", { pair_id: 9 }), unit(2, "en")], written: WRITTEN })).toEqual([]);
    expect(listPairSuggestions({ units: [unit(1, "ref"), unit(2, "en")], written: WRITTEN })).toEqual([]);
    expect(listPairSuggestions({ units: UNITS, written: WRITTEN, hasDraft: (id) => id === 2 })).toEqual([]);
  });

  it("leaves out bound cells, removed lines and captions", () => {
    expect(listPairSuggestions({ units: [unit(1, "ko", { group_unit_id: 50 }), unit(2, "en")], written: WRITTEN })).toEqual([]);
    expect(listPairSuggestions({ units: [unit(1, "ko", { noise_kind: "toc" }), unit(2, "en")], written: WRITTEN })).toEqual([]);
    expect(listPairSuggestions({ units: [unit(1, "ko", { kind: "caption" }), unit(2, "en")], written: WRITTEN })).toEqual([]);
  });

  it("only pairs within the open document and only when the New sentences are a pair", () => {
    expect(listPairSuggestions({ units: [unit(1, "ko")], written: WRITTEN })).toEqual([]);
    expect(listPairSuggestions({ units: UNITS, written: [target(101, "ko", [1], null), target(102, "en", [2], null)] })).toEqual([]);
  });

  it("leaves out a line whose language does not match its New, or that has other links or a merged New", () => {
    expect(listPairSuggestions({ units: [unit(1, "en"), unit(2, "ko")], written: WRITTEN })).toEqual([]);
    expect(listPairSuggestions({ units: UNITS, written: [...WRITTEN, target(103, "ko", [1], null)] })).toEqual([]);
    expect(listPairSuggestions({ units: [...UNITS, unit(3, "ko")], written: [target(101, "ko", [1, 3], 102), target(102, "en", [2], 101)] })).toEqual([]);
  });

  it("lists every couple of the document once, in New order", () => {
    const units = [...UNITS, unit(3, "ko"), unit(4, "en")];
    const written = [...WRITTEN, target(103, "ko", [3], 104), target(104, "en", [4], 103)];

    expect(listPairSuggestions({ units, written }).map((item) => item.key)).toEqual(["1-2", "3-4"]);
  });
});
