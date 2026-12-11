// @vitest-environment node
// 사유 화면 셈 - 사유 갈래의 정렬 · 거름, 바꾸기 확인 한 줄, 결과 수.
import { describe, expect, it } from "vitest";

import type { BundleJustification, MappingWrite } from "./api-assign";
import { countJustificationRows, countReplacedRows, listShownJustifications, planJustificationReplace } from "./justification-model";

const own = (text: string, rows: number, paragraphs = rows): BundleJustification => ({ text, rows, paragraphs });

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
    const write = (changed: boolean, n: number): MappingWrite => ({ revision: 6, changed, rows_changed: Array.from({ length: n }, () => ({}) as never), rows_deleted: [], documents: [], paragraphs: [], unchanged: {}, coverage: { documents: [], marks: [] }, marks_removed: 0 });

    expect(countReplacedRows(write(true, 3))).toBe(3);
    expect(countReplacedRows(write(false, 0))).toBe(0);
  });
});
