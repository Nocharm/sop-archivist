import { describe, expect, it } from "vitest";

import type { AsisDocument, AsisGroup, AsisLine, AsisTable } from "./api-assign";
import {
  MAX_UNDO_ENTRIES,
  buildEditTarget,
  canSplitAt,
  cleanGroupKey,
  countBreaks,
  countEditTarget,
  dropLastAsisUndo,
  dropLastTobeUndo,
  filterGroupKeys,
  findFirstBreakGroup,
  formatBreakJumps,
  findLineTable,
  listGroupKeys,
  listLineRows,
  listReadChoices,
  listSplitPieces,
  peekUndo,
  popUndo,
  pushUndo,
  readBreakSides,
  readDefaultKey,
  readVisibilityItem,
  replaceDocument,
  type UndoEntry,
} from "./asis-edit-model";
import { EMPTY_PICK, type PickState } from "./assign-model";

function line(id: number, extra: Partial<AsisLine> = {}): AsisLine {
  return { id, kind: "sentence", lang: "en", text: `SYNTHETIC line ${id}`, number: null, icon_tokens: [], block_seq: id, xml_path: "", ...extra };
}

function table(index: number, extra: Partial<AsisTable> = {}): AsisTable {
  return { index, parent_index: null, n_rows: 2, n_cols: 2, read_as: "paragraphs", read_as_auto: "paragraphs", xml_path: "", ...extra };
}

function group(id: number, key: string, extra: Partial<AsisGroup> = {}): AsisGroup {
  return { id, key, heading_text: "", n_content_lines: 1, lines: [], ...extra };
}

function doc(id: number, groups: AsisGroup[]): AsisDocument {
  return { id, doc_no: `SOP-QA-010${id}`, version: "1", title: "SYNTHETIC", last_edit_id: null, tables: [], groups };
}

const pick = (extra: Partial<PickState>): PickState => ({ ...EMPTY_PICK, ...extra });

describe("buildEditTarget", () => {
  it("takes every picked group when the menu opens on one of them, else only that group", () => {
    const picked = pick({ cursor: 3, groups: [2, 3, 4] });
    expect(buildEditTarget(picked, { kind: "group", id: 3 }, [])).toEqual({ group_ids: [2, 3, 4] });
    expect(buildEditTarget(picked, { kind: "group", id: 9 }, [])).toEqual({ group_ids: [9] });
    // 줄을 골라 둔 채 묶음 메뉴를 열면 그 묶음 하나다
    expect(buildEditTarget(pick({ cursor: 3, groups: [3], lines: [11] }), { kind: "group", id: 3 }, [11])).toEqual({ group_ids: [3] });
  });

  it("sends the two ends of a line run as a span, and separate lines one by one", () => {
    const order = [11, 12, 13, 14, 15];
    expect(buildEditTarget(pick({ lines: [12, 13, 14] }), { kind: "line", id: 13 }, order)).toEqual({ line_ids: [12, 14], span: true });
    expect(buildEditTarget(pick({ lines: [14, 12, 13] }), { kind: "line", id: 12 }, order)).toEqual({ line_ids: [12, 14], span: true });
    expect(buildEditTarget(pick({ lines: [11, 13] }), { kind: "line", id: 13 }, order)).toEqual({ line_ids: [11, 13] });
    // 고른 줄 밖에서 메뉴를 열었거나 하나만 골랐으면 그 줄 하나
    expect(buildEditTarget(pick({ lines: [12, 13] }), { kind: "line", id: 15 }, order)).toEqual({ line_ids: [15] });
    expect(buildEditTarget(pick({ lines: [12] }), { kind: "line", id: 12 }, order)).toEqual({ line_ids: [12] });
    // 언어 바꾸기는 범위로 골랐어도 고른 줄만 싣는다 - 사이의 숨은 번역 줄까지 바뀌면 안 된다
    expect(buildEditTarget(pick({ lines: [12, 13, 14] }), { kind: "line", id: 13 }, order, true)).toEqual({ line_ids: [12, 13, 14] });
  });

  it("has no target for a whole document", () => {
    expect(buildEditTarget(EMPTY_PICK, { kind: "document", id: 1 }, [])).toBeNull();
  });

  it("counts what a target reaches", () => {
    expect(countEditTarget({ group_ids: [1, 2] }, EMPTY_PICK)).toEqual({ kind: "groups", n: 2 });
    expect(countEditTarget({ line_ids: [12, 14], span: true }, pick({ lines: [12, 13, 14] }))).toEqual({ kind: "lines", n: 3 });
    expect(countEditTarget({ line_ids: [12] }, EMPTY_PICK)).toEqual({ kind: "lines", n: 1 });
    expect(countEditTarget({ table_index: 0 }, EMPTY_PICK)).toEqual({ kind: "table", n: 1 });
  });
});

describe("readVisibilityItem", () => {
  // 켜짐은 서버 can_hide만 읽는다 - 묶음의 줄을 세는 판정은 서버 line_hide.can_hide_lines(시험은 backend tests/test_line_hide.py · test_asis_edit_api.py)
  it("Hide line follows the server's can_hide with the refusal's reason, a hidden line offers Show line (same shape as To-be)", () => {
    expect(readVisibilityItem(line(1, { can_hide: true }), "en")).toEqual({ isHidden: false, hide: { enabled: true, reason: null } });
    expect(readVisibilityItem(line(1), "en")).toEqual({ isHidden: false, hide: { enabled: false, reason: "rule.asis_line_hide_last" } });
    expect(readVisibilityItem(line(1, { lang: "ko", hidden: true }), "en")?.isHidden).toBe(true);
  });

  it("has no item for a hidden noise line, a hidden line already in the bundle language and a figure line", () => {
    expect(readVisibilityItem(line(1, { hidden: true, is_noise: true, lang: "ko" }), "en")).toBeNull();
    expect(readVisibilityItem(line(1, { hidden: true }), "en")).toBeNull();
    expect(readVisibilityItem(line(1, { kind: "figure", can_hide: true }), "en")).toBeNull();
  });
});

describe("listLineRows", () => {
  it("leaves out the heading line the group row already shows", () => {
    const rows = listLineRows([line(1), line(2, { table_index: 0 }), line(3)], [table(0)], 1).map((row) => (row.type === "table" ? `T${row.table.index}` : row.line.id));

    expect(rows).toEqual(["T0", 2, 3]);
    // 머리 글 줄이 표의 하나뿐인 칸이어도 표 머리 줄은 남는다(시드 3.1 - 표 짚기의 손잡이)
    expect(listLineRows([line(1, { table_index: 0 })], [table(0)], 1).map((row) => (row.type === "table" ? `T${row.table.index}` : row.line.id))).toEqual(["T0"]);
  });

  it("puts one head row before the first line of each table, inner tables included, band tables excluded", () => {
    const lines = [line(1), line(2, { table_index: 0 }), line(3, { table_index: 1 }), line(4, { table_index: 0 }), line(5, { table_index: 2 }), line(6)];
    const tables = [table(0), table(1, { parent_index: 0, read_as: "rows", read_as_auto: "rows" }), table(2, { read_as: "heading", read_as_auto: "heading" })];

    const rows = listLineRows(lines, tables).map((row) => (row.type === "table" ? `T${row.table.index}` : row.line.id));

    expect(rows).toEqual([1, "T0", 2, "T1", 3, 4, 5, 6]);
    expect(findLineTable(lines[4], tables)?.index).toBe(2);
    expect(findLineTable(lines[0], tables)).toBeUndefined();
  });

  it("offers the other way to read a table", () => {
    expect(listReadChoices(table(0))).toEqual(["rows"]);
    expect(listReadChoices(table(0, { read_as: "rows" }))).toEqual(["paragraphs"]);
    expect(listReadChoices(table(0, { read_as: "heading", read_as_auto: "heading" }))).toEqual(["paragraphs"]);
    expect(listReadChoices(table(0, { read_as: "paragraphs", read_as_auto: "heading" }))).toEqual(["heading"]);
  });
});

describe("dialog defaults", () => {
  it("starts the key from the read number, without its trailing dot", () => {
    expect(readDefaultKey(line(1, { number: "7.2.1." }))).toBe("7.2.1");
    expect(readDefaultKey(line(1, { number: "4" }))).toBe("4");
    expect(readDefaultKey(line(1, { number: "•" }))).toBe("");
    expect(readDefaultKey(line(1, { number: "1)" }))).toBe("");
    expect(readDefaultKey(undefined)).toBe("");
  });

  it("lists and filters the keys of the document", () => {
    const keys = listGroupKeys(doc(1, [group(1, "(front)"), group(2, "7.1"), group(3, "7.2"), group(4, "Appendix 1")]));
    expect(keys).toEqual(["(front)", "7.1", "7.2", "Appendix 1"]);
    expect(filterGroupKeys(keys, "7")).toEqual(["7.1", "7.2"]);
    expect(filterGroupKeys(keys, "APP")).toEqual(["Appendix 1"]);
    expect(filterGroupKeys(keys, "7.1")).toEqual([]);
    expect(filterGroupKeys(keys, "", 2)).toEqual(["(front)", "7.1"]);
    expect(listGroupKeys(undefined)).toEqual([]);
  });

  it("trims a typed key and tells where a line can be split", () => {
    expect(cleanGroupKey("  Appendix   1 ")).toBe("Appendix 1");
    expect(cleanGroupKey("   ")).toBe("");
    expect(canSplitAt("SYNTHETIC text", 0)).toBe(false);
    expect(canSplitAt("SYNTHETIC text", 14)).toBe(false);
    expect(canSplitAt("SYNTHETIC text", 9)).toBe(true);
    expect(canSplitAt("ab  ", 2)).toBe(false);
  });

  it("cuts the text at the server's sentence places for the split preview", () => {
    const text = "SYNTHETIC one. SYNTHETIC two. SYNTHETIC three.";
    expect(listSplitPieces(text, [text.indexOf("SYNTHETIC two"), text.indexOf("SYNTHETIC three")])).toEqual(["SYNTHETIC one.", "SYNTHETIC two.", "SYNTHETIC three."]);
    expect(listSplitPieces(text, [])).toEqual([text]);
  });
});

describe("breaks", () => {
  const found = { line_id: 5, text: "1. Purpose", table_index: null, prev_line_id: 4, prev_text: "15.0", prev_key: "15.0", prev_table_index: 0 };
  const documents = [doc(1, [group(1, "(front)"), group(2, "1", { breaks: [found] })]), doc(2, [group(3, "7")])];

  it("counts the breaks the server found and finds the first group", () => {
    expect(countBreaks(documents)).toBe(1);
    expect(findFirstBreakGroup(documents)?.id).toBe(2);
    expect(countBreaks([documents[1]])).toBe(0);
    expect(findFirstBreakGroup([documents[1]])).toBeUndefined();
    expect(formatBreakJumps(documents[0].groups[1])).toBe("15.0 → 1"); // 서버가 보낸 앞 번호 → 이 묶음 열쇠
    expect(formatBreakJumps(documents[0].groups[0])).toBe("");
  });

  it("reads both lines of a break", () => {
    expect(readBreakSides(documents[0].groups[1], found)).toEqual({
      prev: { lineId: 4, text: "15.0", key: "15.0", tableIndex: 0 },
      here: { lineId: 5, text: "1. Purpose", key: "1", tableIndex: null },
    });
  });
});

describe("undo order", () => {
  it("undoes the last write of either kind, and a mapping save when nothing is remembered", () => {
    let stack: UndoEntry[] = [];
    expect(peekUndo(stack)).toEqual({ kind: "mapping" });
    stack = pushUndo(stack, { kind: "mapping" });
    stack = pushUndo(stack, { kind: "asis", documentId: 7 });
    expect(peekUndo(stack)).toEqual({ kind: "asis", documentId: 7 });
    stack = popUndo(stack);
    expect(peekUndo(stack)).toEqual({ kind: "mapping" });
    expect(popUndo(popUndo(stack))).toEqual([]);
  });

  it("forgets the oldest writes and drops a document's last edit undone from its menu", () => {
    let stack: UndoEntry[] = [];
    for (let index = 0; index < MAX_UNDO_ENTRIES + 5; index += 1) stack = pushUndo(stack, { kind: "asis", documentId: index });
    expect(stack).toHaveLength(MAX_UNDO_ENTRIES);
    expect(stack[0]).toEqual({ kind: "asis", documentId: 5 });

    const mixed: UndoEntry[] = [{ kind: "asis", documentId: 1 }, { kind: "mapping" }, { kind: "asis", documentId: 1 }, { kind: "asis", documentId: 2 }];
    expect(dropLastAsisUndo(mixed, 1)).toEqual([{ kind: "asis", documentId: 1 }, { kind: "mapping" }, { kind: "asis", documentId: 2 }]);
    expect(dropLastAsisUndo(mixed, 9)).toEqual(mixed);
    // 같은 id라도 쪽이 다르면 건드리지 않는다 - As-is 문서 1과 To-be 문서 1은 다른 문서다
    const sides: UndoEntry[] = [{ kind: "tobe", documentId: 1 }, { kind: "asis", documentId: 1 }, { kind: "tobe", documentId: 1 }];
    expect(dropLastTobeUndo(sides, 1)).toEqual([{ kind: "tobe", documentId: 1 }, { kind: "asis", documentId: 1 }]);
    expect(dropLastAsisUndo(sides, 1)).toEqual([{ kind: "tobe", documentId: 1 }, { kind: "tobe", documentId: 1 }]);
  });
});

describe("replaceDocument", () => {
  it("swaps the changed document only", () => {
    const first = doc(1, [group(1, "7")]);
    const second = doc(2, [group(2, "8")]);
    const changed = { ...first, last_edit_id: 4, groups: [group(1, "7"), group(9, "7.3")] };

    const next = replaceDocument([first, second], changed);

    expect(next[0]).toBe(changed);
    expect(next[1]).toBe(second);
  });
});
