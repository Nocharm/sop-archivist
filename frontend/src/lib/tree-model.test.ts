// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { AsisDocument } from "./api-assign";
import { listGroupEntries } from "./assign-model";
import { buildAsisTreeShape, planAsisRows } from "./tree-model";

const group = (id: number, key: string) => ({ id, key, heading_text: `Synthetic ${key}`, n_content_lines: 1, lines: [] });
const DOCS: AsisDocument[] = [
  {
    id: 1, doc_no: "SOP-QA-0101", version: "1.0", title: "Centrifuge", last_edit_id: null, tables: [],
    groups: [group(1, "(front)"), group(2, "7.1"), group(3, "7.2"), group(4, "7.2.1"), group(5, "7.2.2"), group(6, "7.3"), group(7, "8.1")],
  },
  { id: 2, doc_no: "SOP-QA-0102", version: "1.0", title: "Cleaning", last_edit_id: null, tables: [], groups: [group(8, "7.2"), group(9, "7.2.1")], ungrouped_lines: [] },
];
const SHAPE = buildAsisTreeShape(DOCS);
const NONE = { groups: new Set<number>(), documents: new Set<number>() };
const ids = (plan: ReturnType<typeof planAsisRows>) => plan.items.map((item) => (item.type === "group" ? item.entry.group.id : `${item.type[0]}${item.document.id}`));

describe("buildAsisTreeShape", () => {
  it("nests a group under the group whose key starts it, in the same document", () => {
    expect([...SHAPE.depth]).toEqual([[1, 0], [2, 0], [3, 0], [4, 1], [5, 1], [6, 0], [7, 0], [8, 0], [9, 1]]);
    expect([...SHAPE.parents]).toEqual([3, 8]);
  });

  it("does not nest 7.10 under 7.1", () => {
    const shape = buildAsisTreeShape([{ ...DOCS[0], groups: [group(1, "7.1"), group(2, "7.10"), group(3, "7.1.1")] }]);

    expect([...shape.depth.values()]).toEqual([0, 0, 0]);
  });
});

describe("planAsisRows", () => {
  const entries = listGroupEntries(DOCS);

  it("puts a document head before its groups", () => {
    const plan = planAsisRows(entries, SHAPE, NONE, null);

    expect(ids(plan)).toEqual(["d1", 1, 2, 3, 4, 5, 6, 7, "d2", 8, 9]);
    expect(plan.order).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("hides the groups under a folded group and skips them in the key order", () => {
    const plan = planAsisRows(entries, SHAPE, { groups: new Set([3]), documents: new Set() }, null);

    expect(ids(plan)).toEqual(["d1", 1, 2, 3, 6, 7, "d2", 8, 9]);
    expect(plan.items.find((item) => item.type === "group" && item.entry.group.id === 3)).toMatchObject({ hasChildren: true, isFolded: true, depth: 0 });
  });

  it("keeps the cursor group even inside a fold", () => {
    expect(ids(planAsisRows(entries, SHAPE, { groups: new Set([3]), documents: new Set() }, 5))).toEqual(["d1", 1, 2, 3, 5, 6, 7, "d2", 8, 9]);
    expect(ids(planAsisRows(entries, SHAPE, { groups: new Set(), documents: new Set([1]) }, 4))).toEqual(["d1", 4, "d2", 8, 9]);
  });

  it("keeps the head of a folded document", () => {
    const plan = planAsisRows(entries, SHAPE, { groups: new Set(), documents: new Set([1]) }, null);

    expect(ids(plan)).toEqual(["d1", "d2", 8, 9]);
    expect(plan.items[0]).toMatchObject({ type: "document", isFolded: true });
  });

  it("lets a fold hide only the groups under a group that is shown", () => {
    // 거름에 7.2가 빠지면 7.2.1 · 7.2.2는 접힘과 상관없이 보인다
    const filtered = entries.filter((entry) => entry.group.id !== 3);

    expect(ids(planAsisRows(filtered, SHAPE, { groups: new Set([3]), documents: new Set() }, null))).toEqual(["d1", 1, 2, 4, 5, 6, 7, "d2", 8, 9]);
  });

  it("adds the ungrouped lines at the end of an open document", () => {
    const withNoise: AsisDocument[] = [{ ...DOCS[0], ungrouped_lines: [{ id: 99, kind: "sentence", lang: "en", text: "Footer", number: null, icon_tokens: [], block_seq: 99, xml_path: "" }] }];
    const shape = buildAsisTreeShape(withNoise);

    expect(ids(planAsisRows(listGroupEntries(withNoise), shape, NONE, null)).at(-1)).toBe("u1");
    expect(ids(planAsisRows(listGroupEntries(withNoise), shape, { groups: new Set(), documents: new Set([1]) }, null))).toEqual(["d1"]);
  });
});
