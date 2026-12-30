// 문단 나무 모델 - 두 쪽 같은 메뉴(켜짐은 서버 can_* 값만), 깊이(level), 펼칠 줄 · 고를 줄, 라벨, 조작이 닿을 줄, 확인 수, 되돌리기 차례.
import { describe, expect, it } from "vitest";

import type { LineTable, ObjectGate, Paragraph, ParagraphLine, Side, SideDocument } from "./api-paragraphs";
import {
  addHiddenLinesOpen,
  buildEditInput,
  buildParagraphIndex,
  formatGridColumns,
  formatParagraphLabel,
  hasLinesBelow,
  buildKeySubject,
  listBodyLines,
  pickKeyEdit,
  listParagraphsToRevealAfterHide,
  listPickableLines,
  menuItemsFor,
  formatObjectRow,
  canSubmitObjectName,
  planObjectDialog,
  peekUndo,
  popUndo,
  pushUndo,
  readConfirmCount,
  readHiddenRemoved,
  planCursorAfterEdit,
  planLineChunks,
  planTableBoxes,
  readJumpTable,
  readHideScope,
  readMenuSelection,
  readLineTable,
  readMenuLines,
  type MenuSubject,
  buildNameInput,
  isPickableLine,
  canNameInPlace,
  buildGateObjects,
  listGateFields,
  listGateRecent,
  listLinesById,
  planObjectGate,
  shouldAskObjectGate,
  startGateNames,
} from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";

function para(id: number, level: number, label: string, extra: Partial<Paragraph> = {}): Paragraph {
  return {
    id, order_index: id, level, label, label_kind: label.startsWith("Chapter") ? "chapter" : /^[A-Z]$/.test(label) ? "letter" : label.includes(".") ? "step" : "clause",
    title: `Title ${id}`, head_line_id: id * 10, hidden: false, order_break: false, order_break_from: "", counts: { lines: 2, hidden_lines: 0 },
    can_attach_up: false, can_send_down: false, can_start: false, ...extra,
  };
}

function line(id: number, paragraphId: number, extra: Partial<ParagraphLine> = {}): ParagraphLine {
  const kind = extra.kind ?? "sentence";
  const text = extra.text ?? `Synthetic line ${id}.`;
  return {
    is_content: text.trim() !== "" && (kind === "heading" || kind === "sentence" || kind === "cell"), marker: "",
    id, paragraph_id: paragraphId, order_index: id, part: "body", kind: "sentence", lang: "en", text: `Synthetic line ${id}.`, number: null, number_hidden_len: 0,
    hidden: false, is_head: id % 10 === 0, is_ref: false, block_seq: id, xml_path: "", table_index: null, row_index: null, col_index: null, icon_tokens: [], edited: false, can_split: true, can_join: true, ...extra,
  };
}

function doc(side: Side): SideDocument {
  return {
    id: side === "asis" ? 1 : 2, side, doc_no: "SYNTHETIC-1", title: "Synthetic",
    paragraphs: [para(1, 1, "Chapter 1"), para(2, 2, "1.1", { can_attach_up: true, can_send_down: true }), para(3, 3, "A"), para(4, 1, "Chapter 2", { can_attach_up: true })],
    lines: [
      line(10, 1), line(11, 1, { can_start: true, can_attach_up: true, can_send_down: true }),
      line(20, 2), line(21, 2, { hidden: true }), line(22, 2, { kind: "figure", text: "" }),
      line(30, 3), line(31, 3, { table_index: 0, can_start: true }), line(32, 3, { table_index: 0 }),
      line(40, 4),
    ],
    tables: [{ index: 0, parent_index: null, n_rows: 1, n_cols: 2, read_as: "paragraphs", read_as_auto: "paragraphs", is_frame: false, head_line_id: 31, box_index: 0 }],
  };
}

describe("buildParagraphIndex", () => {
  it("nests paragraphs by level and collects their lines", () => {
    const index = buildParagraphIndex([doc("asis")]);
    expect([1, 2, 3, 4].map((id) => index.get(id)?.depth)).toEqual([0, 1, 2, 0]);
    expect(index.get(3)?.parentId).toBe(2);
    expect(index.get(1)?.hasChildren).toBe(true);
    expect(index.get(4)?.hasChildren).toBe(false);
    expect(index.get(2)?.lines.map((item) => item.id)).toEqual([20, 21, 22]);
    expect(index.get(2)?.head?.id).toBe(20);
  });

  it("keeps an unnumbered front paragraph from taking the numbered paragraphs under it", () => {
    const front = makeDocument(9, "asis", "SOP-QA-0101", [
      { id: 1, level: 1, label: "" },
      { id: 2, level: 2, label: "7.2" },
      { id: 3, level: 3, label: "7.2.1" },
      { id: 4, level: 2, label: "7.3" },
    ]);
    const index = buildParagraphIndex([front]);
    expect([1, 2, 3, 4].map((id) => index.get(id)?.depth)).toEqual([0, 0, 1, 0]);
    expect(index.get(1)?.hasChildren).toBe(false);
    expect(index.get(2)?.parentId).toBeNull();
    expect(index.get(3)?.parentId).toBe(2);
  });
});

describe("lines below the row", () => {
  it("leaves out the representative line, and hidden lines unless shown", () => {
    const info = buildParagraphIndex([doc("asis")]).get(2)!;
    expect(listBodyLines(info, false).map((item) => item.id)).toEqual([22]);
    expect(listBodyLines(info, true).map((item) => item.id)).toEqual([21, 22]);
    expect(listPickableLines(info)).toEqual([]);
    expect(hasLinesBelow(info)).toBe(true);
    expect(hasLinesBelow(buildParagraphIndex([doc("asis")]).get(4)!)).toBe(false);
  });

  it("opens the picked paragraph while hidden lines are shown only when it holds a hidden line", () => {
    const index = buildParagraphIndex([doc("asis")]);
    const open = new Set<number>([3]);
    expect([...addHiddenLinesOpen(open, 2, index)].sort()).toEqual([2, 3]); // 2 holds hidden line 21
    expect(addHiddenLinesOpen(open, 1, index)).toBe(open); // no hidden line
    expect(addHiddenLinesOpen(open, null, index)).toBe(open);
    expect(addHiddenLinesOpen(open, 3, index)).toBe(open); // already open
  });
});

describe("formatParagraphLabel", () => {
  it("chains step and letter labels onto their parent", () => {
    const index = buildParagraphIndex([doc("tobe")]);
    expect(formatParagraphLabel(3, index)).toBe("Chapter 1 › 1.1 › A");
    expect(formatParagraphLabel(4, index)).toBe("Chapter 2");
  });
});

describe("menuItemsFor", () => {
  const ids = (subject: MenuSubject) => menuItemsFor(subject).map((item) => `${item.id}:${item.enabled ? "on" : "off"}`);

  it("gives the same items on both sides", () => {
    for (const side of ["asis", "tobe"] as const) {
      const info = buildParagraphIndex([doc(side)]).get(1)!;
      const target = info.lines[1];
      expect(ids({ kind: "line", info, line: target, lines: [target] })).toEqual(["new_paragraph:on", "attach_up:on", "send_down:on", "hide:on", "split_line:on", "join_next:on"]);
    }
  });

  it("turns Split here… and Join with next off when the server says the line cannot", () => {
    const info = buildParagraphIndex([doc("asis")]).get(1)!;
    const target = { ...info.lines[1], can_split: false, can_join: false };
    expect(ids({ kind: "line", info, line: target, lines: [target] }).slice(4)).toEqual(["split_line:off", "join_next:off"]);
  });

  it("turns an item off when the server flag is false", () => {
    const info = buildParagraphIndex([doc("asis")]).get(4)!;
    const target = info.lines[0];
    expect(ids({ kind: "line", info, line: target, lines: [target] }).slice(0, 3)).toEqual(["new_paragraph:off", "attach_up:off", "send_down:off"]);
  });

  it("disables New paragraph here on a paragraph row and reads the paragraph flags there", () => {
    const info = buildParagraphIndex([doc("tobe")]).get(2)!;
    expect(ids({ kind: "paragraph", info }).slice(0, 4)).toEqual(["new_paragraph:off", "attach_up:on", "send_down:on", "hide:on"]);
    expect(menuItemsFor({ kind: "paragraph", info })[3].labelKey).toBe("assign.para.hideParagraph");
  });

  it("offers Show for a hidden line and Read table as on a table head line", () => {
    const index = buildParagraphIndex([doc("asis")]);
    const hidden = index.get(2)!.lines[1];
    expect(menuItemsFor({ kind: "line", info: index.get(2)!, line: hidden, lines: [hidden] }).map((item) => item.id)).toContain("show");
    const head = index.get(3)!.lines[1];
    expect(menuItemsFor({ kind: "line", info: index.get(3)!, line: head, lines: [head] }).at(-1)?.id).toBe("read_table");
    const second = index.get(3)!.lines[2];
    expect(menuItemsFor({ kind: "line", info: index.get(3)!, line: second, lines: [second] }).map((item) => item.id)).not.toContain("read_table");
  });

  it("drops Read table as on a WI frame table", () => {
    const framed = doc("tobe");
    framed.tables = [{ ...framed.tables![0], is_frame: true }];
    expect(readLineTable(framed, 31)).toBeNull();
  });

  it("puts the table handle on the line the server names - not on the table's first line", () => {
    const document = doc("asis");
    const [first, second] = document.lines.filter((line) => line.table_index === 0);
    document.tables = [{ ...document.tables![0], xml_path: "document/body/tbl[1]", head_line_id: second.id }];
    expect(readLineTable(document, first.id)).toBeNull();
    expect(readLineTable(document, second.id)?.index).toBe(0);
    expect(readJumpTable(document, second.id)?.xml_path).toBe("document/body/tbl[1]");
    expect(readJumpTable({ ...document, tables: [{ ...document.tables![0], xml_path: "" }] }, second.id)).toBeNull();
  });

  it("offers one new paragraph per picked line only for lines the server lets start one", () => {
    const document = doc("asis");
    document.lines.splice(2, 0, line(12, 1, { can_start: true }), line(13, 1, { can_start: true, hidden: true }));
    const info = buildParagraphIndex([document]).get(1)!;
    const each = (lines: ParagraphLine[]) => menuItemsFor({ kind: "line", info, line: lines[0], lines }).find((item) => item.id === "new_each");
    expect(each([info.lines[1]])).toBeUndefined(); // one line - New paragraph here is enough
    expect(each(info.lines.slice(0, 2))).toMatchObject({ enabled: false, count: 1 }); // the first line already heads the paragraph
    expect(each([...info.lines])).toMatchObject({ enabled: true, count: 2 });
    expect(buildEditInput("new_paragraph", { kind: "line", info, line: info.lines[0], lines: info.lines }, { each: true })).toEqual({ op: "new_paragraph", document_id: 1, line_ids: [11, 12], payload: { each: true } });
  });

  it("reads the range end for Attach up and the range start for Send down", () => {
    const info = buildParagraphIndex([doc("asis")]).get(1)!;
    const [head, second] = info.lines;
    const items = menuItemsFor({ kind: "line", info, line: head, lines: [head, second] });
    expect(items.find((item) => item.id === "attach_up")?.enabled).toBe(true);
    expect(items.find((item) => item.id === "send_down")?.enabled).toBe(false);
    expect(items.find((item) => item.id === "split_line")?.enabled).toBe(false);
  });
});

describe("objects (tables and figures)", () => {
  function objectDoc(): SideDocument {
    return {
      id: 1, side: "asis", doc_no: "SYNTHETIC-1", title: "Synthetic",
      paragraphs: [
        para(1, 3, "6.1.1"),
        para(2, 4, "", { label_kind: "table", name: "Table 1", title: "Table 1. Login fields", head_line_id: 20, can_release: true, can_rename: true }),
        para(3, 5, "1", { label_kind: "front_number", head_line_id: 30 }),
      ],
      lines: [
        line(10, 1), line(11, 1, { kind: "table", text: "", table_index: 0, is_content: false, object: { kind: "table", can_make: true, refusal: null } }),
        line(12, 1, { kind: "cell", table_index: 0, row_index: 0, col_index: 0 }),
        line(13, 1, { kind: "table", text: "", table_index: 1, is_content: false, object: { kind: "table", can_make: false, refusal: "includes_opening" } }),
        line(20, 2, { kind: "caption", text: "Table 1. Login fields" }), line(21, 2, { kind: "table", text: "", table_index: 2, is_content: true }),
        line(30, 3),
      ],
      tables: [],
    };
  }
  const ids = (subject: MenuSubject) => menuItemsFor(subject).map((item) => `${item.id}:${item.enabled ? "on" : "off"}`);

  it("turns New paragraph here into making an object on a table or figure line, with the same label", () => {
    const info = buildParagraphIndex([objectDoc()]).get(1)!;
    const placeholder = info.lines[1];
    const items = menuItemsFor({ kind: "line", info, line: placeholder, lines: [placeholder] });
    expect(items[0]).toMatchObject({ id: "make_object", labelKey: "assign.para.newHere", enabled: true });
    expect(items.map((item) => item.id)).not.toContain("new_paragraph");
    const cell = info.lines[2];
    expect(menuItemsFor({ kind: "line", info, line: cell, lines: [cell] })[0].id).toBe("new_paragraph");
  });

  it("keeps a refused object item off with the server's reason", () => {
    const info = buildParagraphIndex([objectDoc()]).get(1)!;
    const frame = info.lines[3];
    expect(menuItemsFor({ kind: "line", info, line: frame, lines: [frame] })[0]).toMatchObject({
      id: "make_object", enabled: false, disabledReasonKey: "rule.object_not_allowed.includes_opening",
    });
  });

  it("offers Rename… and Back into the paragraph on an object row", () => {
    const info = buildParagraphIndex([objectDoc()]).get(2)!;
    expect(ids({ kind: "paragraph", info })).toEqual(["rename:on", "release_object:on", "hide:on"]);
  });

  it("never stacks a paragraph under an object", () => {
    const index = buildParagraphIndex([objectDoc()]);
    expect(index.get(2)!.parentId).toBe(1);
    expect(index.get(3)!.parentId).toBe(1);
    expect(index.get(1)!.hasChildren).toBe(true);
    expect(index.get(2)!.hasChildren).toBe(false);
  });

  it("moves the cursor to the host when an object goes back into its paragraph", () => {
    const index = buildParagraphIndex([objectDoc()]);
    const input = buildEditInput("release_object", { kind: "paragraph", info: index.get(2)! });
    expect(planCursorAfterEdit(input, index)).toEqual({ removedId: 2, receiverId: 1 });
  });

  it("offers only the object item from a table box head", () => {
    const info = buildParagraphIndex([objectDoc()]).get(1)!;
    const placeholder = info.lines.find((item) => item.id === 11)!;
    expect(ids({ kind: "line", info, line: placeholder, lines: [placeholder], tableBox: true })).toEqual(["make_object:on"]);
  });

  it("sends one line and the name for an object, and Shift+N picks it", () => {
    const info = buildParagraphIndex([objectDoc()]).get(1)!;
    const [, placeholder, cell] = info.lines;
    const subject: MenuSubject = { kind: "line", info, line: placeholder, lines: [placeholder, cell] };
    expect(buildEditInput("make_object", subject, { name: "Table 1" })).toEqual({ op: "make_object", document_id: 1, line_ids: [11], payload: { name: "Table 1" } });
    expect(pickKeyEdit(subject, ["new_paragraph", "make_object"])).toBe("make_object");
  });

  it("reads the object row text and the name dialog state", () => {
    const index = buildParagraphIndex([objectDoc()]);
    expect(formatObjectRow(index.get(2)!.paragraph)).toBe("Table 1 · Table 1. Login fields");
    expect(formatObjectRow({ ...index.get(2)!.paragraph, title: "Table 1" })).toBe("Table 1");
    expect(canSubmitObjectName("  ")).toBe(false);
    expect(canSubmitObjectName(" Table 2 ")).toBe(true);
  });
});

describe("planObjectDialog", () => {
  const preview = { kind: "table" as const, name: "Table 1", recent: [], n_lines: 8, n_captions: 2, host_label: "6.1.1", n_uninherited: 3 };

  it("names the range and the lost inheritance when making an object", () => {
    expect(planObjectDialog("table", "create", preview)).toEqual({
      titleKey: "assign.object.title.table", submitKey: "assign.object.create",
      range: { key: "assign.object.range.table", n: 2 }, uninherited: { label: "6.1.1", n: 3 },
    });
    expect(planObjectDialog("figure", "create", { ...preview, kind: "figure", n_uninherited: 0 }).uninherited).toBeNull();
  });

  it("only asks for the name when renaming", () => {
    expect(planObjectDialog("figure", "rename", null)).toEqual({ titleKey: "assign.para.rename", submitKey: "assign.object.renameOk", range: null, uninherited: null });
  });
});

describe("buildEditInput", () => {
  it("sends every line of the paragraph for the row's attach, send and hide, so the whole paragraph moves (§6.1)", () => {
    const info = buildParagraphIndex([doc("asis")]).get(2)!;
    expect(buildEditInput("attach_up", { kind: "paragraph", info })).toEqual({ op: "attach_up", document_id: 1, line_ids: [20, 21, 22] });
    expect(buildEditInput("send_down", { kind: "paragraph", info }).line_ids).toEqual([20, 21, 22]);
    expect(buildEditInput("hide", { kind: "paragraph", info }).line_ids).toEqual([20, 21, 22]);
    // 행의 줄 손질은 대표 줄 하나
    expect(buildEditInput("split_line", { kind: "paragraph", info }).line_ids).toEqual([20]);
    // 그래서 행 조작은 늘 문단을 지우고 커서는 받은 문단으로
    const index = buildParagraphIndex([doc("asis")]);
    expect(planCursorAfterEdit(buildEditInput("attach_up", { kind: "paragraph", info }), index)).toEqual({ removedId: 2, receiverId: 1 });
    expect(planCursorAfterEdit(buildEditInput("send_down", { kind: "paragraph", info }), index)).toEqual({ removedId: 2, receiverId: 3 });
  });

  it("builds the key subject like the menu: picked lines first, else the paragraph and its multi-pick", () => {
    const index = buildParagraphIndex([doc("asis")]);
    const infos = [...index.values()];
    const lineSubject = buildKeySubject(index.get(1), [11], new Set(), infos)!;
    expect(lineSubject.kind === "line" && lineSubject.lines.map((line) => line.id)).toEqual([11]);
    expect(pickKeyEdit(lineSubject, ["new_paragraph"])).toBe("new_paragraph");
    const row = buildKeySubject(index.get(2), [], new Set([2, 4]), infos)!;
    // 문단 행에서는 새 문단이 꺼져 있다 - 글쇠도 메뉴와 같이 듣지 않는다. 숨기기 · 보이기는 메뉴에 있는 쪽
    expect(pickKeyEdit(row, ["new_paragraph"])).toBeNull();
    expect(pickKeyEdit(row, ["hide", "show"])).toBe("hide");
    expect(buildEditInput("hide", row).line_ids).toEqual([20, 21, 22, 40]);
    expect(buildKeySubject(undefined, [], new Set(), infos)).toBeNull();
  });

  it("reveals after a hide only the paragraphs whose head line went hidden, and only when lines stay below", () => {
    const index = buildParagraphIndex([doc("asis")]);
    // 2의 대표 줄(20)을 숨겼다 - 제목이 바뀌고 20은 줄 안으로. 11은 대표 줄이 아니다. 4는 줄이 하나뿐이라 펼칠 것이 없다
    expect(listParagraphsToRevealAfterHide([20, 11], index)).toEqual([2]);
    expect(listParagraphsToRevealAfterHide([40], index)).toEqual([]);
    expect(listParagraphsToRevealAfterHide([21, 22], index)).toEqual([]);
  });

  it("sends the picked lines when the menu opened on one of them", () => {
    const info = buildParagraphIndex([doc("asis")]).get(3)!;
    const lines = readMenuLines(info, info.lines[2], [32, 31]);
    expect(buildEditInput("hide", { kind: "line", info, line: info.lines[2], lines }).line_ids).toEqual([31, 32]);
    expect(readMenuLines(info, info.lines[0], [32])).toEqual([info.lines[0]]);
  });

  it("sends no lines for Read table as - the table index names the table (api-contract 2.3)", () => {
    const info = buildParagraphIndex([doc("asis")]).get(3)!;
    const payload = { table_index: 0, read_as: "rows" as const };
    expect(buildEditInput("read_table", { kind: "line", info, line: info.lines[0], lines: [] }, payload)).toEqual({ op: "read_table", document_id: 1, line_ids: [], payload });
  });
});

describe("menu on several picked paragraphs (§6.1)", () => {
  const index = buildParagraphIndex([doc("asis")]);
  const infos = [...index.values()];
  const subject = (ids: number[]): MenuSubject => ({ kind: "paragraph", info: index.get(ids[0])!, selection: readMenuSelection(index.get(ids[0])!, new Set(ids), infos) });

  it("keeps a single picked paragraph a plain paragraph menu", () => {
    expect(readMenuSelection(index.get(2)!, new Set([2]), infos)).toBeUndefined();
    expect(readMenuSelection(index.get(1)!, new Set([2, 3]), infos)).toBeUndefined();
  });

  it("turns the paragraph ops and line edits off and keeps Hide on", () => {
    const items = menuItemsFor(subject([2, 3]));
    expect(items.map((item) => `${item.id}:${item.enabled ? "on" : "off"}`)).toEqual(["new_paragraph:off", "attach_up:off", "send_down:off", "hide:on", "split_line:off", "join_next:off"]);
  });

  it("hides every line of every picked paragraph in one edit", () => {
    expect(buildEditInput("hide", subject([3, 2]), undefined).line_ids).toEqual([20, 21, 22, 30, 31, 32]);
  });

  it("offers Show when all picked paragraphs are hidden", () => {
    const hidden = buildParagraphIndex([{ ...doc("asis"), paragraphs: doc("asis").paragraphs.map((paragraph) => ({ ...paragraph, hidden: true })) }]);
    const all = [...hidden.values()];
    expect(menuItemsFor({ kind: "paragraph", info: hidden.get(2)!, selection: readMenuSelection(hidden.get(2)!, new Set([2, 3]), all) })[3].id).toBe("show");
  });

  it("turns Hide off across documents - one edit is one document", () => {
    const other = { ...doc("tobe"), paragraphs: doc("tobe").paragraphs.map((paragraph) => ({ ...paragraph, id: paragraph.id + 100 })), lines: [] };
    const both = buildParagraphIndex([doc("asis"), other]);
    const all = [...both.values()];
    expect(menuItemsFor({ kind: "paragraph", info: both.get(2)!, selection: readMenuSelection(both.get(2)!, new Set([2, 101]), all) })[3].enabled).toBe(false);
  });
});

describe("Hide and Show reach everything picked in one document (user decision 2026-12-30)", () => {
  const index = buildParagraphIndex([doc("asis")]);
  const infos = [...index.values()];
  const at = (id: number, lineId: number, picked: number[] = [lineId]): MenuSubject => {
    const info = index.get(id)!;
    return { kind: "line", info, line: info.lines.find((line) => line.id === lineId)!, lines: info.lines.filter((line) => picked.includes(line.id)) };
  };
  const wide = (own: MenuSubject, titles: number[], lines: number[], all = infos): MenuSubject => ({ ...own, hides: readHideScope(own, new Set(titles), new Set(lines), all) });
  const hideOf = (subject: MenuSubject) => {
    const item = menuItemsFor(subject).find((candidate) => candidate.id === "hide");
    return [item?.labelKey, item?.count, item?.enabled];
  };

  it("hides the picked lines of two paragraphs in one edit and says how many", () => {
    const subject = wide(at(3, 31), [], [21, 31]);
    expect(buildEditInput("hide", subject)).toEqual({ op: "hide", document_id: 1, line_ids: [21, 31] });
    expect(hideOf(subject)).toEqual(["assign.para.hideLineN", 2, true]);
  });

  it("takes every line of a picked paragraph next to picked lines, whichever was clicked last", () => {
    const onLine = wide(at(3, 31), [2], [31]);
    const onTitle = wide({ kind: "paragraph", info: index.get(2)! }, [2], [31]);
    for (const subject of [onLine, onTitle]) {
      expect(buildEditInput("hide", subject).line_ids).toEqual([20, 21, 22, 31]);
      expect(hideOf(subject)).toEqual(["assign.para.hidePickedN", 2, true]);
    }
  });

  it("stays as it was while the pick is this paragraph or these lines only", () => {
    expect(wide(at(3, 31, [31, 32]), [], [31, 32]).hides).toBeUndefined();
    expect(wide({ kind: "paragraph", info: index.get(2)! }, [2], []).hides).toBeUndefined();
  });

  it("keeps every other operation on the one paragraph", () => {
    const own = at(3, 31);
    const subject = wide(own, [], [21, 31]);
    for (const op of ["new_paragraph", "attach_up", "send_down", "split_line"] as const) expect(buildEditInput(op, subject)).toEqual(buildEditInput(op, own));
    expect(menuItemsFor(subject).filter((item) => item.id !== "hide")).toEqual(menuItemsFor(own).filter((item) => item.id !== "hide"));
  });

  it("hides nothing across two documents and names the reason", () => {
    const other: SideDocument = { ...doc("tobe"), id: 2, paragraphs: doc("tobe").paragraphs.map((paragraph) => ({ ...paragraph, id: paragraph.id + 100 })), lines: doc("tobe").lines.map((line) => ({ ...line, id: line.id + 1000, paragraph_id: line.paragraph_id + 100 })) };
    const subject = wide(at(3, 31), [], [31, 1021], [...buildParagraphIndex([doc("asis"), other]).values()]);
    expect(hideOf(subject)).toEqual(["assign.para.hideLineN", 2, false]);
    expect(menuItemsFor(subject).find((item) => item.id === "hide")?.disabledReasonKey).toBe("assign.key.hideOff");
    expect(pickKeyEdit(subject, ["hide", "show"])).toBeNull();
  });
});

describe("planCursorAfterEdit", () => {
  const index = buildParagraphIndex([doc("asis")]);

  it("moves to the paragraph above when Attach up takes the whole paragraph", () => {
    expect(planCursorAfterEdit({ op: "attach_up", document_id: 1, line_ids: [22] }, index)).toEqual({ removedId: 2, receiverId: 1 });
  });

  it("moves to the next paragraph when Send down starts at the first line", () => {
    expect(planCursorAfterEdit({ op: "send_down", document_id: 1, line_ids: [30, 31] }, index)).toEqual({ removedId: 3, receiverId: 4 });
  });

  it("keeps the cursor when the paragraph keeps lines or the op removes nothing", () => {
    expect(planCursorAfterEdit({ op: "attach_up", document_id: 1, line_ids: [20] }, index)).toBeNull();
    expect(planCursorAfterEdit({ op: "send_down", document_id: 1, line_ids: [31] }, index)).toBeNull();
    expect(planCursorAfterEdit({ op: "hide", document_id: 1, line_ids: [20, 21, 22] }, index)).toBeNull();
  });
});

describe("readHiddenRemoved", () => {
  it("toasts mappings a hide removed, and silent removals of unconfirmed edits", () => {
    expect(readHiddenRemoved({ op: "hide", confirm: true }, { applied: true, mappings_removed: 2 })).toBe(2);
    expect(readHiddenRemoved({ op: "new_paragraph" }, { applied: true, mappings_removed: 1 })).toBe(1);
    expect(readHiddenRemoved({ op: "join_next", confirm: true }, { applied: true, mappings_removed: 1 })).toBeNull();
    expect(readHiddenRemoved({ op: "hide", confirm: true }, { applied: true, mappings_removed: 0 })).toBeNull();
    expect(readHiddenRemoved(null, { applied: true, mappings_removed: 3 })).toBeNull();
  });
});

describe("readConfirmCount", () => {
  it("asks only when the server held the edit back for removed mappings", () => {
    expect(readConfirmCount({ applied: false, mappings_removed: 3 })).toBe(3);
    expect(readConfirmCount({ applied: true, mappings_removed: 3 })).toBeNull();
    expect(readConfirmCount({ applied: false, mappings_removed: 0 })).toBeNull();
  });
});

describe("undo stack", () => {
  it("undoes the last paragraph edit before falling back to mappings", () => {
    let stack = pushUndo([], { kind: "mapping" });
    stack = pushUndo(stack, { kind: "paragraph", documentId: 2, side: "tobe" });
    expect(peekUndo(stack)).toEqual({ kind: "paragraph", documentId: 2, side: "tobe" });
    stack = popUndo(stack);
    expect(peekUndo(stack)).toEqual({ kind: "mapping" });
    expect(peekUndo(popUndo(stack))).toEqual({ kind: "mapping" });
  });
});


describe("planLineChunks (table boxes)", () => {
  const tbl = (index: number, extra: Partial<LineTable> = {}): LineTable => ({
    index, parent_index: null, n_rows: 2, n_cols: 2, read_as: "paragraphs", read_as_auto: "paragraphs", is_frame: false, head_line_id: null, box_index: index, grid: true, ...extra,
  });
  const cellLine = (id: number, table: number, row: number, col: number, text = `Cell ${id}`) => line(id, 1, { kind: "cell", table_index: table, row_index: row, col_index: col, text });

  it("puts one contiguous run of a table into one box with the server row count", () => {
    const lines = [line(1, 1), cellLine(2, 0, 0, 0), cellLine(3, 0, 0, 1), cellLine(4, 0, 1, 0), line(5, 1)];
    const chunks = planLineChunks(lines, [tbl(0, { n_rows: 7 })]);
    expect(chunks.map((chunk) => (chunk.type === "line" ? chunk.line.id : chunk.box.lineIds))).toEqual([1, [2, 3, 4], 5]);
    const box = planTableBoxes(lines, [tbl(0, { n_rows: 7 })])[0];
    expect(box.rows).toBe(7);
    expect(box.gridRows).toEqual([
      { kind: "cells", row: 0, cells: [[2], [3]] },
      { kind: "cells", row: 1, cells: [[4], []] },
    ]);
  });

  it("keeps inner table lines in the outer box and draws a list there", () => {
    const lines = [cellLine(2, 0, 0, 0), cellLine(3, 1, 0, 0), cellLine(4, 0, 1, 1)];
    const boxes = planTableBoxes(lines, [tbl(0, { grid: false }), tbl(1, { parent_index: 0, box_index: 0, grid: false })]);
    expect(boxes.map((box) => [box.tableIndex, box.lineIds, box.grid])).toEqual([[0, [2, 3, 4], false]]);
    expect(boxes[0].gridRows).toEqual([]);
  });

  it("makes one box per piece when a plain line splits the table", () => {
    const lines = [cellLine(2, 0, 0, 0), line(3, 1), cellLine(4, 0, 1, 0)];
    expect(planTableBoxes(lines, [tbl(0)]).map((box) => box.lineIds)).toEqual([[2], [4]]);
  });

  it("stacks lines of one cell and puts lines without a place above the grid", () => {
    const placeholder = line(1, 1, { kind: "table", text: "", table_index: 0, hidden: true });
    const lines = [placeholder, cellLine(2, 0, 0, 1), cellLine(3, 0, 0, 1)];
    const box = planTableBoxes(lines, [tbl(0)])[0];
    expect(box.loose).toEqual([1]);
    expect(box.gridRows).toEqual([{ kind: "cells", row: 0, cells: [[], [2, 3]] }]);
  });

  it("draws row lines as whole rows and weighs columns by the server cells", () => {
    const row = line(2, 1, { kind: "cell", table_index: 0, row_index: 0, col_index: null, text: "Item | A much longer value", cells: [{ col: 0, text: "Item" }, { col: 1, text: "A much longer value" }] });
    const box = planTableBoxes([row], [tbl(0, { read_as: "rows" })])[0];
    expect(box.gridRows).toEqual([{ kind: "line", row: 0, lineId: 2 }]);
    expect(box.colWeights).toEqual([4, 19]);
    expect(formatGridColumns(box)).toBe("minmax(7em, 4fr) minmax(7em, 19fr)");
  });

  it("leaves lines without a server box (skeleton tables, lines outside tables) as plain lines", () => {
    const lines = [cellLine(2, 0, 0, 0), line(3, 1)];
    expect(planLineChunks(lines, [tbl(0, { box_index: null })]).map((chunk) => chunk.type)).toEqual(["line", "line"]);
  });

  it("boxes only the inner table when the outer one is a skeleton", () => {
    const lines = [cellLine(2, 0, 0, 0), cellLine(3, 1, 0, 0), cellLine(4, 1, 0, 1), cellLine(5, 0, 1, 0)];
    const chunks = planLineChunks(lines, [tbl(0, { box_index: null, grid: false }), tbl(1, { parent_index: 0 })]);
    expect(chunks.map((chunk) => (chunk.type === "line" ? chunk.line.id : [chunk.box.tableIndex, chunk.box.lineIds, chunk.box.grid]))).toEqual([2, [1, [3, 4], true], 5]);
  });
});

describe("naming a paragraph (line-target design L-name)", () => {
  it("names only what the server allows, objects go to the Rename dialog", () => {
    expect(canNameInPlace({ label_kind: "none", can_name: true })).toBe(true);
    expect(canNameInPlace({ label_kind: "none" })).toBe(false);
    expect(canNameInPlace({ label_kind: "table", can_name: true })).toBe(false);
  });

  it("sends rename on the head line with the trimmed name, empty clears", () => {
    const doc = makeDocument(10, "tobe", "WI-QA-0201", [{ id: 3, level: 2, label: "", lines: [30, 31] }]);
    const info = buildParagraphIndex([doc]).get(3);
    if (info === undefined) throw new Error("no paragraph 3");

    expect(buildNameInput(info, "  Sample prep ")).toEqual({ op: "rename", document_id: 10, line_ids: [30], payload: { name: "Sample prep" } });
    expect(buildNameInput(info, " ").payload).toEqual({ name: "" });
  });
});

describe("pickable lines (line-target design L-objline)", () => {
  it("picks content lines and object start lines the server allows, not hidden or other lines", () => {
    const doc = makeDocument(10, "tobe", "WI-QA-0201", [{ id: 3, level: 2, label: "3", lines: [30, 31, 32, 33, 34] }]);
    const lines = doc.lines.map((line) => {
      if (line.id === 31) return { ...line, kind: "figure" as const, text: "", is_content: false, object: { kind: "figure" as const, can_make: true, refusal: null, can_pick: true } };
      if (line.id === 32) return { ...line, kind: "caption" as const, is_content: false, object: { kind: "figure" as const, can_make: false, refusal: "already_object", can_pick: true } };
      if (line.id === 33) return { ...line, kind: "caption" as const, is_content: false, object: null };
      if (line.id === 34) return { ...line, kind: "table" as const, text: "", is_content: false, hidden: true, object: { kind: "table" as const, can_make: true, refusal: null, can_pick: false } };
      return line;
    });
    const info = buildParagraphIndex([{ ...doc, lines }]).get(3);
    if (info === undefined) throw new Error("no paragraph 3");

    expect(lines.map(isPickableLine)).toEqual([true, true, true, false, false]);
    expect(listPickableLines(info)).toEqual([31, 32]);
  });
});


describe("table · figure gate (server verdicts only)", () => {
  const gate = (extra: Partial<ObjectGate> = {}): ObjectGate => ({
    state: "object", kind: "table", start_line_id: 5, refusal: null, name: "Table 1", recent: ["Table 9"], n_lines: 6, n_captions: 1,
    host_label: "6.1", n_uninherited: 0, ...extra,
  });

  it("asks the server only when a picked line carries the object mark", () => {
    expect(shouldAskObjectGate([{ object: null, table_index: null }, { object: undefined, table_index: null }])).toBe(false);
    expect(shouldAskObjectGate([{ object: null, table_index: null }, { object: { kind: "figure", can_make: true, refusal: null, can_pick: true }, table_index: null }])).toBe(true);
    expect(shouldAskObjectGate([{ object: null, table_index: 2 }])).toBe(true);
  });

  it("finds picked lines in any paragraph", () => {
    const index = buildParagraphIndex([makeDocument(1, "asis", "SOP-1", [{ id: 1, level: 1, label: "1", lines: [10] }, { id: 2, level: 1, label: "2", lines: [20, 21] }])]);
    expect(listLinesById(index, [21, 10]).map((item) => item.id)).toEqual([10, 21]);
    expect(listLinesById(index, [])).toEqual([]);
  });

  it("opens the dialog when a side is an object, sends lines with a notice when only refused", () => {
    const refused = gate({ state: "refused", refusal: "includes_opening", name: "" });
    expect(planObjectGate({ asis: gate(), tobe: refused })).toEqual({ kind: "dialog", asis: gate(), tobe: null, refusals: ["includes_opening"] });
    expect(planObjectGate({ asis: refused, tobe: null })).toEqual({ kind: "refused", refusals: ["includes_opening"] });
    expect(planObjectGate({ asis: null, tobe: null })).toEqual({ kind: "none" });
  });

  it("uses one same-name field on both sides by default, prefilled from To-be", () => {
    const asis = gate({ name: "표 1", recent: ["표 3"] });
    const tobe = gate({ name: "Table 1", recent: ["Table 9", "Table 2"] });
    const names = startGateNames(asis, tobe);
    expect(names).toEqual({ same: true, shared: "Table 1", asis: "표 1", tobe: "Table 1" });
    expect(listGateFields(asis, tobe, names)).toEqual(["shared"]);
    expect(listGateRecent("shared", asis, tobe)).toEqual(["Table 9", "Table 2"]);
    const picked = { asis: [5, 6], tobe: [50] };
    expect(buildGateObjects(asis, tobe, { ...names, shared: " Table 4 " }, picked)).toEqual([
      { side: "asis", line_ids: [5, 6], name: "Table 4" }, { side: "tobe", line_ids: [50], name: "Table 4" },
    ]);
    const apart = { ...names, same: false };
    expect(listGateFields(asis, tobe, apart)).toEqual(["asis", "tobe"]);
    expect(buildGateObjects(asis, tobe, apart, picked)?.map((item) => item.name)).toEqual(["표 1", "Table 1"]);
    expect(buildGateObjects(asis, tobe, { ...apart, tobe: "  " }, picked)).toBeNull();
  });

  it("has one field for a one-sided gate", () => {
    const names = startGateNames(null, gate({ kind: "figure", name: "Figure" }));
    expect(names.same).toBe(false);
    expect(listGateFields(null, gate(), names)).toEqual(["tobe"]);
    expect(buildGateObjects(null, gate(), names, { asis: [], tobe: [7] })).toEqual([{ side: "tobe", line_ids: [7], name: "Figure" }]);
  });
});
