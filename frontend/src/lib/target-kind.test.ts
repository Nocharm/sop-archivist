import { describe, expect, it } from "vitest";

import { canLinkHeadings, isTextTarget } from "./target-kind";

const view = (splitRule?: number) => ({ extraction: { id: 1, aux_status: "ok" as const, warnings: [], ...(splitRule === undefined ? {} : { split_rule: splitRule }) } });

describe("target kinds", () => {
  it("treats a heading sentence as text and tables, figures and slot headings as not", () => {
    expect(["sentence", "heading", "table", "figure", "slot_heading"].map((kind) => isTextTarget(kind))).toEqual([true, true, false, false, false]);
  });

  // F8-R1 · R6 - 규칙 3 이상으로 올린 New 문서만 제목을 잇는다. 이미 올린 문서(규칙 1 · 2)와 규칙 번호를 모르는 응답은 아니다
  it("links headings only in a document uploaded with the heading rule", () => {
    expect([view(1), view(2), view(3), view(4), view()].map((item) => canLinkHeadings(item))).toEqual([false, false, true, true, false]);
    expect([canLinkHeadings(null), canLinkHeadings({ extraction: null })]).toEqual([false, false]);
  });
});
