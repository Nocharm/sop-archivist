// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ExactMatch, MappingWrite } from "./api-assign";
import { countByDocument, listCheckedMatches, listShownMatches, readBatchFocus, readBatchResult, readCheckAll, readShownDocument, setAllChecked, setOneChecked, type CheckOverrides } from "./batch-model";

function match(paragraphId: number, documentId: number, isPreselected = true): ExactMatch {
  return {
    paragraph_id: paragraphId, kind: isPreselected ? "same" : "similar", score: isPreselected ? 100 : 85, flags: [], n_places: 1, is_preselected: isPreselected, places: [],
    label: `7.${paragraphId}`, title: "", document_id: documentId,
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
  const NONE: CheckOverrides = new Map();

  it("starts from the server's preselection and sends only the shown checked ones", () => {
    const shown = [match(1, 10), match(2, 10, false)];

    expect(listCheckedMatches(shown, NONE).map((item) => item.paragraph_id)).toEqual([1]);
    expect(listCheckedMatches(shown, new Map([[2, true]])).map((item) => item.paragraph_id)).toEqual([1, 2]);
    expect(listCheckedMatches(shown, new Map([[1, false]]))).toEqual([]);
    expect(readCheckAll(shown, NONE)).toBe("some");
    expect(readCheckAll(shown, new Map([[2, true]]))).toBe("all");
    expect(readCheckAll(shown, new Map([[1, false]]))).toBe("none");
  });

  it("checks or clears all shown at once and leaves the filtered-out ones as they were", () => {
    const shown = listShownMatches(ITEMS, 10);

    expect([...setAllChecked(shown, new Map([[3, false]]), true)]).toEqual([[3, false], [1, true], [2, true]]);
    expect(listCheckedMatches(ITEMS, setAllChecked(shown, NONE, false)).map((item) => item.paragraph_id)).toEqual([3]);
  });

  it("toggles one and keeps the same map when nothing changes", () => {
    const once = setOneChecked(NONE, 2, false);

    expect([...once]).toEqual([[2, false]]);
    expect(setOneChecked(once, 2, false)).toBe(once);
  });
});

describe("the send result", () => {
  it("reads sent and skipped from the Batch response only", () => {
    expect(readBatchResult({ ...WRITE, sent: 3, skipped: 1 } as MappingWrite)).toEqual({ sent: 3, skipped: 1 });
    expect(readBatchResult(WRITE)).toBeNull();
  });
});
