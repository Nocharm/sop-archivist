// @vitest-environment node
// 사유 화면 셈 - 다시 쓰기 제안(이 묶음 먼저 · 같은 글 한 번 · 친 글로 거름), 사유 갈래의 정렬 · 거름, 바꾸기 확인 한 줄, 결과 수.
import { describe, expect, it } from "vitest";

import type { BundleJustification, MappingWrite, Phrase } from "./api-assign";
import { countJustificationRows, countReplacedRows, listJustificationSuggestions, listShownJustifications, planJustificationReplace } from "./justification-model";

const own = (text: string, rows: number, paragraphs = rows): BundleJustification => ({ text, rows, paragraphs });
const phrase = (id: number, text: string, use_count: number): Phrase => ({ id, text, lang: "en", use_count });

describe("rewrite suggestions", () => {
  it("lists this bundle's justifications first, most used first, then the shared list once per text", () => {
    const items = listJustificationSuggestions([own("Merged into the WI.", 1), own("Split by task.", 4)], [phrase(1, "Split by task.", 9), phrase(2, "Moved to the SOP.", 3)], "");

    expect(items).toEqual([
      { text: "Split by task.", source: "bundle", count: 4 },
      { text: "Merged into the WI.", source: "bundle", count: 1 },
      { text: "Moved to the SOP.", source: "list", count: 3 },
    ]);
  });

  it("keeps only the ones holding the typed text, drops the exact one already typed, and stops at the limit", () => {
    const phrases = Array.from({ length: 12 }, (_, at) => phrase(at, `Moved step ${at}.`, 1));

    expect(listJustificationSuggestions([own("Moved step 0.", 2)], phrases, "moved step 0.").map((item) => item.text)).toEqual([]);
    expect(listJustificationSuggestions([own("Split by task.", 2)], phrases, "MOVED")).toHaveLength(8);
    expect(listJustificationSuggestions([own("Split by task.", 2)], phrases, "split")[0]).toEqual({ text: "Split by task.", source: "bundle", count: 2 });
  });
});

describe("the justification view of the Batch tab", () => {
  const items = [own("alpha", 1), own("Beta", 2), own("gamma", 3)]; // 서버가 대소문자를 접은 글 차례로 보낸다

  it("keeps the server order ascending and reverses it descending", () => {
    expect(listShownJustifications(items, "", "asc").map((item) => item.text)).toEqual(["alpha", "Beta", "gamma"]);
    expect(listShownJustifications(items, "", "desc").map((item) => item.text)).toEqual(["gamma", "Beta", "alpha"]);
    expect(items.map((item) => item.text)).toEqual(["alpha", "Beta", "gamma"]); // 받은 목록은 그대로
  });

  it("filters by the typed text, ignoring case and outer spaces", () => {
    expect(listShownJustifications(items, "  BET ", "asc").map((item) => item.text)).toEqual(["Beta"]);
    expect(listShownJustifications(items, "a", "desc").map((item) => item.text)).toEqual(["gamma", "Beta", "alpha"]);
    expect(listShownJustifications(items, "zzz", "asc")).toEqual([]);
  });

  it("says how many rows change, or are cleared, before replacing", () => {
    // 같은 글인지는 서버가 본다(G15) - 그대로인 글도 바꾸기로 두고 서버 결과(0행)를 따른다
    expect(planJustificationReplace(2, "Beta  ")).toEqual({ kind: "replace", rows: 2 });
    expect(planJustificationReplace(2, " Better ")).toEqual({ kind: "replace", rows: 2 });
    expect(planJustificationReplace(2, "   ")).toEqual({ kind: "clear", rows: 2 });
  });

  it("grows the justification field by its lines, one at least and six at most", () => {
    expect(countJustificationRows("")).toBe(1);
    expect(countJustificationRows("One.\nTwo.")).toBe(2);
    expect(countJustificationRows("1\n2\n3\n4\n5\n6\n7\n8")).toBe(6);
  });

  it("reads the changed row count from the replace answer", () => {
    const write = (changed: boolean, n: number): MappingWrite => ({ revision: 6, changed, rows_changed: Array.from({ length: n }, () => ({}) as never), rows_deleted: [], documents: [], paragraphs: [], unchanged: {} });

    expect(countReplacedRows(write(true, 3))).toBe(3);
    expect(countReplacedRows(write(false, 0))).toBe(0);
  });
});
