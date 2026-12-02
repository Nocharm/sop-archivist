import { describe, expect, it } from "vitest";

import type { WrittenSentence } from "@/lib/api-sop";

import { formatOtherDocs, listLinkedDocs, pickBadgeTarget } from "./link-badge";

const item = (target_id: number, target_doc_id: number) => ({ target_id, target_doc_id }) as WrittenSentence;

describe("pickBadgeTarget", () => {
  it("prefers a sentence in the open New document", () => {
    expect(pickBadgeTarget([item(1, 10), item(2, 20)], 20)?.target_id).toBe(2);
  });

  it("falls back to the first sentence", () => {
    expect(pickBadgeTarget([item(1, 10), item(2, 20)], 30)?.target_id).toBe(1);
  });

  it("returns null without targets", () => {
    expect(pickBadgeTarget([], 10)).toBeNull();
  });
});

describe("formatOtherDocs", () => {
  const doc = (doc_code: string) => ({ doc_code }) as WrittenSentence;

  it("shows the single document code", () => {
    expect(formatOtherDocs([doc("5-012"), doc("5-012")])).toBe("5-012");
  });

  it("adds a count for more documents", () => {
    expect(formatOtherDocs([doc("5-012"), doc("WI-QA-0123-07"), doc("5-012")])).toBe("5-012 +1");
  });
});

describe("listLinkedDocs", () => {
  const sentence = (target_id: number, target_doc_id: number, doc_code: string, order_index: number, section_path = "") => ({ target_id, target_doc_id, doc_code, order_index, section_path, text: `t${target_id}` }) as WrittenSentence;

  it("gives one row per New document in the bundle's document order and marks the open one", () => {
    const rows = listLinkedDocs([sentence(1, 30, "SOP-02", 5, "3.2"), sentence(2, 10, "WI-04", 9, "1"), sentence(3, 20, "WI-07", 1)], [10, 20, 30], 20);
    expect(rows.map((row) => [row.docId, row.code, row.place, row.isOpen])).toEqual([
      [10, "WI-04", "1", false],
      [20, "WI-07", "", true],
      [30, "SOP-02", "3.2", false],
    ]);
  });

  it("points at the first sentence of a document in document order and counts the others", () => {
    const rows = listLinkedDocs([sentence(7, 10, "WI-04", 8), sentence(6, 10, "WI-04", 2), sentence(9, 20, "WI-07", 1)], [10, 20], null);
    expect(rows[0]).toMatchObject({ docId: 10, targetId: 6, text: "t6", count: 2 });
    expect(rows[1]).toMatchObject({ docId: 20, targetId: 9, count: 1 });
  });

  it("marks a document whose pointed link is an unconfirmed AI suggestion and still counts it", () => {
    const ai = { ...sentence(4, 20, "WI-07", 1), status: "ai_suggested" } as WrittenSentence;
    const rows = listLinkedDocs([{ ...sentence(3, 10, "WI-04", 1), status: "confirmed" } as WrittenSentence, ai], [10, 20], 10);
    expect(rows.map((row) => [row.docId, row.isAi])).toEqual([
      [10, false],
      [20, true],
    ]);
  });

  it("puts documents missing from the order after the known ones, by code", () => {
    const rows = listLinkedDocs([sentence(1, 40, "SOP-09", 1), sentence(2, 50, "SOP-01", 1), sentence(3, 10, "WI-04", 1)], [10], 10);
    expect(rows.map((row) => row.code)).toEqual(["WI-04", "SOP-01", "SOP-09"]);
  });
});
