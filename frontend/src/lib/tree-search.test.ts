// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  buildSearchHaystack,
  countSearchHits,
  findSearchHits,
  isMarked,
  isSearchEmpty,
  readAsisEmptyCause,
  listMeaningLines,
  markSearchFields,
  matchSearch,
  normalizeSearchText,
  orderSearchHits,
  parseSearchQuery,
  SIMILAR_LEVELS,
  pickSearchSeed,
  SIMILAR_MIN_EOJEOL_KO,
  SIMILAR_MIN_WORDS_EN,
  stepFromHit,
  stepSearchHit,
  stepSearchScope,
  type SearchQuery,
} from "./tree-search";

const q = (raw: string) => parseSearchQuery(raw) as SearchQuery;
const match = (fields: string[], raw: string) => matchSearch(buildSearchHaystack(fields), q(raw));
/** 칠한 조각을 [글, 칠] 꼴로 - 칠 없는 조각은 글만 */
const marks = (fields: string[], raw: string) => markSearchFields(fields, q(raw), matchSearch(buildSearchHaystack(fields), q(raw)) ?? "exact").map((pieces) => pieces.map((piece) => (piece.mark === null ? piece.text : [piece.text, piece.mark])));

describe("isSearchEmpty", () => {
  it("is true only while finding with no hit at all - not when nothing is searched, and not while the To-be lines are still loading", () => {
    expect(isSearchEmpty(q("zzz"), 0)).toBe(true);
    expect(isSearchEmpty(q("zzz"), 2)).toBe(false);
    expect(isSearchEmpty(null, 0)).toBe(false);
    expect(isSearchEmpty(q("zzz"), null)).toBe(false);
    expect(isSearchEmpty(q("zzz"), 0, true)).toBe(false);
  });
});

describe("readAsisEmptyCause", () => {
  it("tells a filter with nothing in it, a find with no hit, and a find whose hits are all outside the filter apart", () => {
    expect(readAsisEmptyCause(null, 0, true, null)).toEqual({ kind: "filter" });
    expect(readAsisEmptyCause(q("zzz"), 0, false, null)).toEqual({ kind: "find" });
    expect(readAsisEmptyCause(q("zzz"), 0, true, 0)).toEqual({ kind: "find" });
    expect(readAsisEmptyCause(q("zzz"), 0, true, 120)).toEqual({ kind: "outside", nFound: 120 });
  });

  it("is null while anything shows, while nothing is filtered or found, and while the find text is still loading", () => {
    expect(readAsisEmptyCause(q("zzz"), 3, true, null)).toBeNull();
    expect(readAsisEmptyCause(null, null, false, null)).toBeNull();
    expect(readAsisEmptyCause(q("zzz"), 0, true, 5, true)).toBeNull();
  });
});

describe("parseSearchQuery", () => {
  it("ignores case and runs of spaces, and is null for an empty query", () => {
    expect(parseSearchQuery("  Zero   Balance ")).toEqual({ phrase: "zero balance", words: ["zero", "balance"], similar: null, meaning: null });
    expect(parseSearchQuery("   ")).toBeNull();
    expect(normalizeSearchText("A\tB \n  C")).toBe("a b c");
  });
});

describe("pickSearchSeed", () => {
  it("is the title without the number, and the number when there is no title", () => {
    expect(pickSearchSeed("Remove the pan", "7.2.1")).toBe("Remove the pan");
    expect(pickSearchSeed("7.2.1 Remove the  pan", "7.2.1")).toBe("Remove the pan");
    expect(pickSearchSeed("7.2.1. - Remove", "7.2.1")).toBe("Remove");
    expect(pickSearchSeed("", "7.2.1")).toBe("7.2.1");
    expect(pickSearchSeed("  7.2.1 ", "7.2.1")).toBe("7.2.1");
    expect(pickSearchSeed("", "")).toBe("");
  });

  it("keeps a title that only starts like the number", () => {
    expect(pickSearchSeed("Chapter 2 scope", "Chapter 2")).toBe("scope");
    expect(pickSearchSeed("Scope of work", "2")).toBe("Scope of work");
  });
});

describe("matchSearch", () => {
  it("is Exact when the words stand together as typed, case and spaces ignored", () => {
    expect(match(["3.1", "Zero balance before you tare the pan."], "zero  BALANCE")).toBe("exact");
  });

  it("is In order when every word comes in order with other words between", () => {
    expect(match(["3.1", "Zero the balance"], "zero balance")).toBe("order");
    expect(match(["3.1", "Balance the zero"], "zero balance")).toBeNull(); // 차례가 다르면 맞지 않는다
    expect(match(["3.1", "Zero the pan"], "zero balance")).toBeNull();
  });

  it("finds numbers, also across the number and the text", () => {
    expect(match(["7.2.1", "Remove the rotor."], "7.2.1")).toBe("exact");
    expect(match(["7.2.1", "Remove the rotor."], "7.2.1 remove")).toBe("exact");
    expect(match(["7.2.10", "Clean"], "7.2.1")).toBe("exact"); // 붙은 그대로 - 번호 앞마디도 맞는다
    expect(match(["7.3", "Clean"], "7.2")).toBeNull();
  });

  it("finds Korean text the same way", () => {
    expect(match(["4.2", "로터를  분리한다."], "로터를 분리")).toBe("exact");
    expect(match(["4.2", "로터를 천천히 분리한다."], "로터를 분리")).toBe("order");
  });
});

describe("markSearchFields", () => {
  it("paints every Exact place strongly, keeping the original letters", () => {
    expect(marks(["3.1", "Zero balance, then zero BALANCE again"], "zero balance")).toEqual([["3.1"], [["Zero balance", "exact"], ", then ", ["zero BALANCE", "exact"], " again"]]);
  });

  it("paints the words of an In order match lightly, one by one", () => {
    expect(marks(["3.1", "Zero the balance"], "zero balance")).toEqual([["3.1"], [["Zero", "order"], " the ", ["balance", "order"]]]);
  });

  it("maps a match over runs of spaces and across the number back to each field", () => {
    expect(marks(["7.2.1", "Remove   the rotor"], "7.2.1 remove the")).toEqual([[["7.2.1", "exact"]], [["Remove   the", "exact"], " rotor"]]);
    expect(marks(["4.2", "로터를 천천히 분리"], "로터를 분리")).toEqual([["4.2"], [["로터를", "order"], " 천천히 ", ["분리", "order"]]]);
  });

  it("paints nothing when the visible fields do not match (the hit was in hidden text)", () => {
    expect(marks(["3.1", "Tare"], "zero")).toEqual([["3.1"], ["Tare"]]);
    expect(isMarked(markSearchFields(["3.1", "Tare"], q("zero"), "exact"))).toBe(false);
    expect(isMarked(markSearchFields(["3.1", "Zero"], q("zero"), "exact"))).toBe(true);
  });

  it("paints at the grade the row was judged, so a row judged In order by its text is not painted Exact by its heading", () => {
    // 줄 글까지 본 판정이 In order면 머리에 낱말 하나가 붙어 있어도 진하게 칠하지 않는다
    const pieces = markSearchFields(["3.1", "Zero the balance"], q("zero balance"), "order");
    expect(pieces[1].filter((piece) => piece.mark !== null).map((piece) => piece.mark)).toEqual(["order", "order"]);
    // 판정이 Exact(줄 글에서)인데 머리에는 낱말이 차례로만 있다 - 옅게 칠하지 않고 칠 없음(화면은 "in text")
    expect(isMarked(markSearchFields(["3.1", "Zero the balance"], q("zero balance"), "exact"))).toBe(false);
  });
});

describe("hits", () => {
  const items = [
    { id: 1, haystack: buildSearchHaystack(["1", "Zero the balance"]) },
    { id: 2, haystack: buildSearchHaystack(["2", "Zero balance"]) },
    { id: 3, haystack: buildSearchHaystack(["3", "Tare"]) },
  ];

  it("keeps the kind of every matching item in its order", () => {
    expect([...findSearchHits(items, q("zero balance"))]).toEqual([[1, "order"], [2, "exact"]]);
  });

  it("goes through Exact hits first, As-is before To-be, then In order hits, then Similar hits", () => {
    const hits = orderSearchHits(new Map([[3, "similar"], [1, "order"], [2, "exact"]]), new Map([[7, "similar"], [9, "exact"], [8, "order"]]));
    expect(hits.map((hit) => `${hit.tree}${hit.id}`)).toEqual(["asis2", "tobe9", "asis1", "tobe8", "asis3", "tobe7"]);
  });

  it("counts each kind, and has no Similar count for a find too short for Similar", () => {
    const hits = orderSearchHits(new Map([[1, "order"], [2, "exact"], [3, "similar"]]), new Map([[9, "similar"]]));
    expect(countSearchHits(hits, q("wipe with ethanol"))).toEqual({ exact: 1, order: 1, similar: 2, meaning: null });
    expect(countSearchHits(hits, q("wipe ethanol"))).toEqual({ exact: 1, order: 1, similar: null, meaning: null });
  });

  it("steps forward and back around the ends", () => {
    expect(stepSearchHit(-1, 3, 1)).toBe(0);
    expect(stepSearchHit(-1, 3, -1)).toBe(2);
    expect(stepSearchHit(2, 3, 1)).toBe(0);
    expect(stepSearchHit(0, 3, -1)).toBe(2);
    expect(stepSearchHit(0, 0, 1)).toBe(-1);
  });

  it("goes on from the last hit when more hits arrive, and starts over when that hit is gone", () => {
    const hit = (id: number, tree: "asis" | "tobe" = "asis") => ({ tree, id, kind: "similar" as const });
    const before = [hit(1), hit(2)];
    const first = stepFromHit(before, null, 1);
    expect(first).toEqual(hit(1));
    expect(stepFromHit([hit(1), hit(2), hit(9, "tobe")], first, 1)).toEqual(hit(2));
    expect(stepFromHit([hit(1, "tobe"), hit(2)], hit(1), 1)).toEqual(hit(1, "tobe"));
    expect(stepFromHit([], first, 1)).toBeNull();
  });
});

describe("Similar", () => {
  it("turns on from ${SIMILAR_MIN_WORDS_EN} English words or ${SIMILAR_MIN_EOJEOL_KO} Korean word units, and a mixed find goes by its share of Hangul", () => {
    expect(SIMILAR_MIN_WORDS_EN).toBe(3);
    expect(SIMILAR_MIN_EOJEOL_KO).toBe(2);
    expect(q("wipe ethanol").similar).toBeNull(); // 영어 두 낱말 - 짧다
    expect(q("wipe with ethanol")?.similar?.script).toBe("en");
    expect(q("에탄올").similar).toBeNull(); // 한 어절
    expect(q("에탄올로 닦는다")?.similar?.script).toBe("ko");
    expect(q("Instrument X 시료 용기를 에탄올로 닦는다")?.similar?.script).toBe("ko"); // 한글이 더 많다(11 : 14)
    expect(q("wipe the Instrument X 닦기")?.similar?.script).toBe("en");
  });

  it("finds a Korean line that says nearly the same with another verb", () => {
    expect(match(["에탄올 70%로 문지른다."], "에탄올 70%로 닦는다")).toBe("similar");
    expect(match(["장비 안팎을 70 % 에탄올로 닦는다."], "에탄올 70%로 닦는다")).toBe("similar"); // 숫자 · %가 조각으로 남는다
    expect(match(["시료 용기는 에탄올 70%로 문지른다."], "에탄올 70%로 닦는다")).toBe("similar"); // 시연 시드의 짝(showcase_docs SIMILAR_TOBE_LINE)
  });

  it("finds an English line with the words in another order", () => {
    expect(match(["Wipe it using ethanol 70%."], "wipe with 70% ethanol")).toBe("similar");
  });

  it("is never Similar for a short find, and not for a different sentence", () => {
    expect(match(["Wipe the pan with ethanol."], "wipe ethanol")).toBe("order");
    expect(match(["Ethanol storage cabinet"], "wipe ethanol")).toBeNull();
    expect(match(["Ethanol storage cabinet"], "wipe with 70% ethanol")).toBeNull();
    expect(match(["작업장 바닥을 청소한다."], "에탄올 70%로 닦는다")).toBeNull();
    expect(match(["에탄올을 준비한다."], "에탄올 70%로 닦는다")).toBeNull();
  });

  it("takes fewer lines the narrower the level (사용자 결정 2026-12-11)", () => {
    const found = (line: string, asked: string) => SIMILAR_LEVELS.filter((level) => matchSearch(buildSearchHaystack([line]), parseSearchQuery(asked, level) as SearchQuery) === "similar");

    expect(found("점검한 결과를 로그북에 남긴다", "점검 결과를 기록한다")).toEqual(["wide"]); // 38%
    expect(found("에탄올 70%로 문지른다", "에탄올 70%로 닦는다")).toEqual(["wide", "normal"]); // 67%
    expect(found("balance check before each use", "check the balance before use")).toEqual(["wide", "normal", "narrow"]); // 89%
  });

  it("takes the lines the server found by meaning last, only those it holds, and paints no letters in them", () => {
    const query = parseSearchQuery("wash the vessel now", "normal", new Set([7])) as SearchQuery;
    const item = (id: number, text: string) => ({ id, haystack: buildSearchHaystack([text]), lineIds: [id] });
    const hits = findSearchHits([item(7, "Clean the tank"), item(8, "Clean the tank"), item(9, "Wash the vessel now")], query);
    expect([...hits]).toEqual([[7, "meaning"], [9, "exact"]]);
    expect(findSearchHits([item(7, "Wash the vessel now")], query).get(7)).toBe("exact"); // 글자로 걸린 줄은 글자가 먼저
    expect(countSearchHits(orderSearchHits(hits, new Map()), query).meaning).toBe(1);
    expect(isMarked(markSearchFields(["Clean the tank"], query, "meaning"))).toBe(false);
  });

  it("keeps the lines of a narrower level in the wider ones", () => {
    const found = [{ line_id: 1, level: "narrow" }, { line_id: 2, level: "normal" }, { line_id: 3, level: "wide" }] as const;
    expect(SIMILAR_LEVELS.map((level) => [...listMeaningLines(found, level)])).toEqual([[1, 2, 3], [1, 2], [1]]);
  });

  it("keeps Exact and In order ahead of Similar", () => {
    expect(match(["에탄올 70%로 닦는다."], "에탄올 70%로 닦는다")).toBe("exact");
    expect(match(["Wipe it with 70% ethanol"], "wipe with 70% ethanol")).toBe("order");
  });

  it("judges a group or section line by line - the pieces together must not add up to Similar", () => {
    const query = q("wipe with 70% ethanol");
    const pieces = ["wipe the pan", "add 70% ethanol"].map(normalizeSearchText);
    // 이은 글로는 조각이 거의 다 있지만 줄 하나로는 모자란다
    expect(matchSearch(buildSearchHaystack(pieces), query)).toBe("similar");
    expect(matchSearch(buildSearchHaystack(pieces), query, pieces)).toBeNull();
    expect(matchSearch(buildSearchHaystack([...pieces, "wipe using ethanol 70%"]), query, [...pieces, "wipe using ethanol 70%"])).toBe("similar");
    expect([...findSearchHits([{ id: 1, haystack: buildSearchHaystack(pieces), pieces }], query)]).toEqual([]);
  });

  it("paints the shared words lightly as Similar and leaves the other words plain", () => {
    expect(marks(["에탄올 70%로 문지른다."], "에탄올 70%로 닦는다")).toEqual([[["에탄올", "similar"], " ", ["70%로", "similar"], " 문지른다."]]);
    expect(marks(["Wipe it using ethanol 70%."], "wipe with 70% ethanol")).toEqual([[["Wipe", "similar"], " it using ", ["ethanol", "similar"], " ", ["70%", "similar"], "."]]);
  });
});

describe("stepSearchScope", () => {
  it("turns Both → As-is → To-be → Both (Shift+/ while finding)", () => {
    expect([stepSearchScope("both"), stepSearchScope("asis"), stepSearchScope("tobe")]).toEqual(["asis", "tobe", "both"]);
  });
});
