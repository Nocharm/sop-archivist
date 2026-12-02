// 같은 문장 찾기(F7) 순수 모델 - 문서마다 수 · 정규화 부분 일치 · 표 칸 포함 · 숨긴 구역 제외 · Enter 차례
import { describe, expect, it } from "vitest";

import { findInNewDocs, listDocHits, stepFindHit, type NewDocView } from "./assign-find-model";

type Row = NewDocView["rows"][number];
const sentence = (id: number, text: string, extra: Partial<Row> = {}): Row => ({ target_id: id, kind: "sentence", text, table: null, ...extra });
const table = (id: number, cells: { id: number; row: number; col: number; text: string }[], extra: Partial<Row> = {}): Row => ({
  target_id: id,
  kind: "table",
  text: "",
  table: { rows: 2, cols: 2, cells: cells.map((cell) => ({ target_id: cell.id, row: cell.row, col: cell.col, lang: "en", text: cell.text, status: "unassigned", source_unit_ids: [] })) },
  ...extra,
});
const NONE = new Set<number>();

const DOCS: NewDocView[] = [
  { docId: 1, code: "SOP-0100", rows: [sentence(11, "1.1 Record the room temperature."), sentence(12, "Sign the form."), sentence(13, "• record the ROOM temperature daily")] },
  { docId: 2, code: "WI-0200", rows: [table(20, [{ id: 22, row: 1, col: 0, text: "Room temperature" }, { id: 21, row: 0, col: 0, text: "Item" }])] },
  { docId: 3, code: "WI-0300", rows: [sentence(31, "Nothing to see here.")] },
];

describe("findInNewDocs", () => {
  it("counts hits per document in document order and skips documents with none", () => {
    // Act
    const result = findInNewDocs("room temperature", DOCS, NONE);

    // Assert
    expect(result.docs.map((doc) => [doc.code, doc.targetIds])).toEqual([["SOP-0100", [11, 13]], ["WI-0200", [22]]]);
    expect(result.hits).toEqual([{ docId: 1, targetId: 11 }, { docId: 1, targetId: 13 }, { docId: 2, targetId: 22 }]);
  });

  it("matches after the same-text normalisation - the picked Old text with its own number, bullet and full stop", () => {
    // 고른 Old 글로 F - 번호 · 끝 마침표가 달라도 같은 글이 걸린다
    expect(findInNewDocs("3.2 Record the room temperature.", DOCS, NONE).hits.map((hit) => hit.targetId)).toEqual([11, 13]);
    // 굽은 따옴표 · 겹친 빈칸도 같은 글
    const quoted = [{ docId: 9, code: "X", rows: [sentence(91, "Use the “clean”  area")] }];
    expect(findInNewDocs('"clean" area', quoted, NONE).hits.map((hit) => hit.targetId)).toEqual([91]);
  });

  it("finds table cells in row then column order", () => {
    const result = findInNewDocs("e", [DOCS[1]], NONE);
    expect(result.hits.map((hit) => hit.targetId)).toEqual([21, 22]);
  });

  it("leaves out hidden sections, cells of a hidden table included", () => {
    // Arrange
    const docs: NewDocView[] = [{ docId: 1, code: "A", rows: [sentence(1, "room", { is_hidden: true }), sentence(2, "room"), table(3, [{ id: 4, row: 0, col: 0, text: "room" }], { is_hidden: true })] }];

    // Act
    const byFlag = findInNewDocs("room", docs, NONE);
    const bySet = findInNewDocs("room", [{ docId: 1, code: "A", rows: [sentence(5, "room"), sentence(6, "room")] }], new Set([5]));

    // Assert
    expect(byFlag.hits.map((hit) => hit.targetId)).toEqual([2]);
    expect(bySet.hits.map((hit) => hit.targetId)).toEqual([6]);
  });

  it("finds nothing for an empty or blank query (Ctrl+F opens an empty band)", () => {
    expect(findInNewDocs("", DOCS, NONE)).toEqual({ needle: "", docs: [], hits: [] });
    expect(findInNewDocs("   ", DOCS, NONE).hits).toEqual([]);
  });

  it("lists the hits of one document for the paper fold", () => {
    const result = findInNewDocs("room temperature", DOCS, NONE);
    expect(listDocHits(result, 1)).toEqual([11, 13]);
    expect(listDocHits(result, 3)).toEqual([]);
    expect(listDocHits(result, null)).toEqual([]);
  });
});

describe("stepFindHit", () => {
  const result = findInNewDocs("room temperature", DOCS, NONE);

  it("starts at the open document's first hit, or the first hit when it has none", () => {
    expect(stepFindHit(result, null, 1, 2)).toBe(2);
    expect(stepFindHit(result, null, 1, 3)).toBe(0);
    expect(stepFindHit(result, null, -1, 1)).toBe(1);
    expect(stepFindHit(result, null, -1, 3)).toBe(2);
  });

  it("goes next with Enter and previous with Shift+Enter, wrapping at both ends", () => {
    expect(stepFindHit(result, 0, 1, 1)).toBe(1);
    expect(stepFindHit(result, 2, 1, 2)).toBe(0);
    expect(stepFindHit(result, 0, -1, 1)).toBe(2);
  });

  it("has nowhere to go without hits", () => {
    expect(stepFindHit(findInNewDocs("absent", DOCS, NONE), null, 1, 1)).toBeNull();
  });
});
