// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ExactMatch, MappingWrite } from "./api-assign";
import { countByDocument, listCheckedMatches, listShownMatches, readBatchFocus, readBatchResult, readCheckAll, readShownDocument, setAllChecked, setOneChecked } from "./batch-model";

function match(paragraphId: number, documentId: number): ExactMatch {
  return {
    paragraph_id: paragraphId, label: `7.${paragraphId}`, title: "", document_id: documentId,
    target_paragraph_id: 100 + paragraphId, target_document_id: 9, target_label: "1.1", target_title: "", n_lines: 2, split: [],
  };
}

const ITEMS = [match(1, 10), match(2, 10), match(3, 20)];
const WRITE: MappingWrite = { revision: 2, changed: true, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: {}, coverage: { documents: [], marks: [] }, marks_removed: 0 };

describe("the Batch summary", () => {
  it("counts candidates per As-is document in the order received", () => {
    expect(countByDocument(ITEMS)).toEqual([
      { documentId: 10, n: 2 },
      { documentId: 20, n: 1 },
    ]);
    expect(countByDocument([])).toEqual([]);
  });

  it("filters by one document, and lets the filter go when that document has no candidate left", () => {
    expect(listShownMatches(ITEMS, 20).map((item) => item.paragraph_id)).toEqual([3]);
    expect(listShownMatches(ITEMS, null)).toHaveLength(3);
    expect(readShownDocument(ITEMS, 20)).toBe(20);
    expect(readShownDocument([match(1, 10)], 20)).toBeNull();
  });
});

describe("clicking a Batch row", () => {
  it("focuses the As-is paragraph and the To-be target paragraph it would go to - no target paragraph when the tree no longer has it", () => {
    const tree = new Map<number, unknown>([[101, {}]]);

    expect(readBatchFocus(match(1, 10), tree)).toEqual({ paragraphId: 1, targetId: 101 });
    expect(readBatchFocus(match(2, 10), tree)).toEqual({ paragraphId: 2, targetId: null });
  });
});

describe("checking candidates", () => {
  it("checks every candidate by default and sends only the shown checked ones", () => {
    const shown = listShownMatches(ITEMS, 10);

    expect(listCheckedMatches(shown, new Set()).map((item) => item.paragraph_id)).toEqual([1, 2]);
    expect(listCheckedMatches(shown, new Set([2])).map((item) => item.paragraph_id)).toEqual([1]);
    expect(readCheckAll(shown, new Set())).toBe("all");
    expect(readCheckAll(shown, new Set([2]))).toBe("some");
    expect(readCheckAll(shown, new Set([1, 2]))).toBe("none");
  });

  it("checks or clears all shown at once and leaves the filtered-out ones as they were", () => {
    const shown = listShownMatches(ITEMS, 10);

    expect([...setAllChecked(shown, new Set([3]), false)].sort()).toEqual([1, 2, 3]);
    expect([...setAllChecked(shown, new Set([1, 3]), true)]).toEqual([3]);
  });

  it("toggles one and keeps the same set when nothing changes", () => {
    const none: ReadonlySet<number> = new Set();

    expect([...setOneChecked(none, 2, false)]).toEqual([2]);
    expect(setOneChecked(none, 2, true)).toBe(none);
  });
});

describe("the send result", () => {
  it("reads sent and skipped from the Batch response only", () => {
    expect(readBatchResult({ ...WRITE, sent: 3, skipped: 1 } as MappingWrite)).toEqual({ sent: 3, skipped: 1 });
    expect(readBatchResult(WRITE)).toBeNull();
  });
});
