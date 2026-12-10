// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParagraphState, ResolvedTarget, RowCard } from "./api-assign";
import type { PreviewRow, PreviewSheet } from "./api-export";
import type { ParagraphLine, SideDocument } from "./api-paragraphs";
import {
  SHEET_CLOSED,
  SHEET_HEIGHT_DEFAULT,
  TAP_MS,
  buildMatchRows,
  clampSheetHeight,
  filterSheetToParagraphs,
  findSheetKey,
  isSheetCut,
  isSheetOpen,
  shouldMoveWindow,
  listDocumentParagraphIds,
  pickSheetDocument,
  readDragHeight,
  stepSheet,
  type SheetEvent,
  type SheetState,
} from "./bottom-sheet-model";
import { buildParagraphIndex, listParagraphInfos } from "./paragraph-model";
import { makeCard, makeDocument } from "./paragraph-test-data";

/** 사건을 차례로 - 마지막 상태 */
function run(...events: SheetEvent[]): SheetState {
  return events.reduce(stepSheet, SHEET_CLOSED);
}
const down = (at: number): SheetEvent => ({ type: "space_down", at });
const up = (at: number): SheetEvent => ({ type: "space_up", at });
const M: SheetEvent = { type: "match" };

describe("stepSheet - Space and M", () => {
  it("a short tap of Space keeps the Result preview open", () => {
    const state = run(down(1000), up(1000 + TAP_MS - 1));

    expect(state.phase).toBe("kept");
    expect(state.tab).toBe("result");
  });

  it("holding Space shows the sheet only while it is held", () => {
    const held = run(down(1000));
    const released = stepSheet(held, up(1000 + TAP_MS + 200));

    expect(held.phase).toBe("held");
    expect(isSheetOpen(held)).toBe(true);
    expect(released.phase).toBe("closed");
  });

  it("a tap on an open Result preview closes it, a long press keeps it", () => {
    const open = run(down(0), up(10));

    expect(run(down(0), up(10), down(500), up(520)).phase).toBe("closed");
    expect(stepSheet(stepSheet(open, down(500)), up(500 + TAP_MS + 1)).phase).toBe("kept");
  });

  it("M opens the sheet on Match when it is closed", () => {
    const state = run(M);

    expect(state).toMatchObject({ phase: "kept", tab: "match" });
  });

  it("M on the Result preview turns to Match, M on Match closes it", () => {
    const onMatch = run(down(0), up(10), M);

    expect(onMatch).toMatchObject({ phase: "kept", tab: "match" });
    expect(stepSheet(onMatch, M).phase).toBe("closed");
  });

  it("Space on Match turns back to the Result preview and stays open when let go", () => {
    const back = run(M, down(100));

    expect(back).toMatchObject({ phase: "kept", tab: "result" });
    expect(stepSheet(back, up(110)).phase).toBe("kept");
  });

  it("Space on Paragraphs turns to the Result preview and M turns to Match", () => {
    const paragraphs = run(down(0), up(10), { type: "tab", tab: "paragraphs" });

    expect(paragraphs).toMatchObject({ phase: "kept", tab: "paragraphs" });
    expect(stepSheet(paragraphs, down(100))).toMatchObject({ phase: "kept", tab: "result" });
    expect(stepSheet(paragraphs, M)).toMatchObject({ phase: "kept", tab: "match" });
  });

  it("A opens Paragraphs, turns to it from another tab, and a second A closes it", () => {
    const A: SheetEvent = { type: "paragraphs" };
    const opened = stepSheet(SHEET_CLOSED, A);

    expect(opened).toMatchObject({ phase: "kept", tab: "paragraphs" });
    expect(stepSheet(opened, A).phase).toBe("closed");
    expect(stepSheet(stepSheet(SHEET_CLOSED, M), A)).toMatchObject({ phase: "kept", tab: "paragraphs" });
    expect(run(down(0), A, up(2000))).toMatchObject({ phase: "kept", tab: "paragraphs" });
  });

  it("M while Space is held turns to Match and keeps the sheet when Space is let go", () => {
    const state = run(down(0), M, up(2000));

    expect(state).toMatchObject({ phase: "kept", tab: "match" });
  });

  it("Escape closes from any open state", () => {
    expect(run(down(0), up(10), { type: "escape" }).phase).toBe("closed");
    expect(run(M, { type: "escape" }).phase).toBe("closed");
    expect(run(down(0), { type: "escape" }).phase).toBe("closed");
  });

  it("losing the window closes a held sheet and keeps a kept one", () => {
    expect(run(down(0), { type: "blur" }).phase).toBe("closed");
    expect(run(down(0), up(10), down(100), { type: "blur" }).phase).toBe("kept");
  });

  it("a key repeat of Space while held changes nothing", () => {
    const held = run(down(0));

    expect(stepSheet(held, down(40))).toBe(held);
  });

  it("clicking a tab keeps the sheet open on that tab, and does nothing when closed", () => {
    expect(run(down(0), { type: "tab", tab: "match" }, up(2000))).toMatchObject({ phase: "kept", tab: "match" });
    expect(run({ type: "tab", tab: "match" })).toBe(SHEET_CLOSED);
  });
});

describe("findSheetKey", () => {
  const press = (code: string, key: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
    findSheetKey({ key, code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });

  it("reads Space and M from the Assign key table, M by position in the Korean input mode too", () => {
    expect(press("Space", " ")).toBe("space");
    expect(press("KeyM", "m")).toBe("match");
    expect(press("KeyM", "ㅡ")).toBe("match");
    expect(press("KeyA", "a")).toBe("paragraphs");
    expect(press("KeyA", "ㅁ")).toBe("paragraphs");
  });

  it("leaves other keys and combinations alone", () => {
    expect(press("KeyM", "M", { shiftKey: true })).toBeNull();
    expect(press("KeyM", "m", { ctrlKey: true })).toBeNull();
    expect(press("Space", " ", { altKey: true })).toBeNull();
    expect(press("KeyJ", "j")).toBeNull();
  });
});

describe("sheet height", () => {
  it("stays between 30% and 90%", () => {
    expect(clampSheetHeight(0.5)).toBe(0.5);
    expect(clampSheetHeight(0.1)).toBe(0.3);
    expect(clampSheetHeight(1.4)).toBe(0.9);
    expect(clampSheetHeight(Number.NaN)).toBe(SHEET_HEIGHT_DEFAULT);
  });

  it("reads the dragged grip against the bottom of the screen", () => {
    expect(readDragHeight(500, 1000, 1000)).toBe(0.5);
    expect(readDragHeight(50, 1000, 1000)).toBe(0.9);
    expect(readDragHeight(500, 1000, 0)).toBe(SHEET_HEIGHT_DEFAULT);
  });
});

const row = (paragraphId: number, text: string): PreviewRow => ({ cells: [text], meta: { paragraph_id: paragraphId, mapping_id: null, shared_cols: [] } });
const SHEET: PreviewSheet = { name: "Restructuring", headers: ["Simple Description"], rows: [row(1, "a"), row(2, "b"), row(2, "b2"), row(3, "c")], total: 4, widths: [1], bands: [], column_keys: null };

describe("result rows of one document", () => {
  it("keeps only the rows of the given paragraphs and says the cut is not the preview's", () => {
    const shown = filterSheetToParagraphs(SHEET, new Set([2]));

    expect(shown.rows.map((item) => item.cells[0])).toEqual(["b", "b2"]);
    expect(shown.total).toBe(2);
    expect(isSheetCut(shown)).toBe(false);
  });

  it("keeps the rows without As-is that the server put after this document's rows, not those of the next document", () => {
    const added = (tobeId: number, text: string): PreviewRow => ({ cells: [text], meta: { paragraph_id: null, mapping_id: 9, tobe_paragraph_id: tobeId, shared_cols: [] } });
    const sheet = { ...SHEET, rows: [added(80, "top"), row(1, "a"), added(81, "after a"), row(2, "b"), added(82, "after b"), added(83, "after b too"), row(3, "c"), added(84, "after c")] };

    expect(filterSheetToParagraphs(sheet, new Set([1, 2])).rows.map((item) => item.cells[0])).toEqual(["a", "after a", "b", "after b", "after b too"]);
    expect(filterSheetToParagraphs(sheet, new Set([3])).rows.map((item) => item.cells[0])).toEqual(["c", "after c"]);
  });

  it("asks for a new window only when the cut sheet lacks the cursor paragraph", () => {
    const cut = { ...SHEET, total: 900 };

    expect(shouldMoveWindow(cut, 7, 2)).toBe(true);
    expect(shouldMoveWindow(cut, 2, 1)).toBe(false); // 창 안
    expect(shouldMoveWindow(cut, 7, 7)).toBe(false); // 이미 그 문단 둘레(행이 없는 문단)
    expect(shouldMoveWindow(SHEET, 7, 2)).toBe(false); // 다 실렸다
    expect(shouldMoveWindow(cut, null, 2)).toBe(false);
  });

  it("knows when the server sent only the first rows", () => {
    expect(isSheetCut({ ...SHEET, total: 900 })).toBe(true);
    expect(isSheetCut(SHEET)).toBe(false);
  });
});

/** 줄 글을 바꾼 문서 - 나머지 줄은 합성 글 그대로 */
function withLines(document: SideDocument, lines: Record<number, Partial<ParagraphLine>>): SideDocument {
  return { ...document, lines: document.lines.map((line) => ({ ...line, ...lines[line.id] })) };
}
// To-be WI: Chapter 1(1) › 1.2(2, 첫 내용 줄 "Press the zero key.") / Chapter 3(4)
const WI = withLines(
  makeDocument(50, "tobe", "WI-QA-0201", [
    { id: 1, level: 1, label: "Chapter 1", title: "Preparation", lines: [10] },
    { id: 2, level: 2, label: "1.2", title: "Zero the balance", lines: [20, 21] },
    { id: 4, level: 1, label: "Chapter 3", title: "Cleanup", lines: [40, 41] },
  ]),
  { 21: { text: "Press the zero key." }, 41: { text: "Clean the pan." } },
);
const INDEX = buildParagraphIndex([WI]);
// As-is 문서 1: 7.1(71) · 7.2(72) · 번호 없는 문단(73, 그림 줄 하나 포함) / 문서 2: 1(81)
const DOCS = [
  withLines(
    makeDocument(1, "asis", "SOP-1", [
      { id: 71, level: 1, label: "7.1", title: "Preparation", lines: [1, 2] },
      { id: 72, level: 1, label: "7.2", title: "Disassembly", lines: [3] },
      { id: 73, level: 2, label: "", title: "Remove the rotor.", lines: [4, 5, 6] },
    ]),
    { 1: { text: "7.1 Preparation", kind: "heading" }, 2: { text: "Switch off the instrument." }, 3: { text: "7.2 Disassembly" }, 4: { text: "Remove the rotor." }, 5: { text: "Put it on the stand." }, 6: { kind: "figure", text: "", is_content: false } },
  ),
  makeDocument(2, "asis", "SOP-2", [{ id: 81, level: 1, label: "1", title: "Scope", lines: [9] }]),
];
const ASIS_INDEX = buildParagraphIndex(DOCS);
const INFOS = listParagraphInfos(DOCS, ASIS_INDEX);
const target = (paragraph_id: number | null, via: ResolvedTarget["via"], kind: ResolvedTarget["kind"] = "paragraph", mapping_id = 1): ResolvedTarget => ({ kind, paragraph_id, via, mapping_id });
const state = (id: number, name: ParagraphState["state"], cards: RowCard[] = [], line_targets: ParagraphState["line_targets"] = null): ParagraphState => ({
  id, document_id: 1, state: name, hidden: false, targets: cards.length > 0 ? [target(2, "paragraph")] : [], line_targets, cards,
});

describe("buildMatchRows - one row per card the server sent (= Excel row)", () => {
  const states = new Map<number, ParagraphState>([
    [71, state(71, "assigned", [makeCard(11, { line_ids: [1, 2] })])],
    // 73: 줄 4는 To-be 1.2의 줄 21로, 줄 5는 Deleted - 카드 둘
    [73, state(73, "split", [makeCard(31, { line_ids: [4], target_kind: "line", target_line_ids: [21] }), makeCard(32, { line_ids: [5], target_kind: "deleted", target_paragraph_id: null, state: null })], { "4": [target(2, "line", "line", 31)], "5": [target(null, "line", "deleted", 32)] })],
  ]);

  it("lists the paragraphs of the cursor document in order - a card's text is its lines, the head line as the title", () => {
    const rows = buildMatchRows(INFOS, 1, states, INDEX);

    expect(rows.map((item) => [item.paragraphId, item.at, item.label])).toEqual([[71, 0, "7.1"], [72, 0, "7.2"], [73, 0, ""], [73, 1, ""]]);
    expect(rows.map((item) => item.text)).toEqual(["Preparation — Switch off the instrument.", "Disassembly", "Remove the rotor.", "Put it on the stand."]);
    expect(rows.map((item) => item.isLast)).toEqual([true, true, false, true]);
  });

  it("names where each card went, with its state and empty fields from the server", () => {
    const [first, unsent, line, deleted] = buildMatchRows(INFOS, 1, states, INDEX);

    expect(first.target).toEqual({ kind: "paragraph", targetId: 2, path: "WI-QA-0201 › Chapter 1 › 1.2", title: "Zero the balance", text: "Press the zero key." });
    expect(first.state).toEqual({ tone: "changed", labelKey: "assign.unchanged.changed", byHuman: false });
    expect(first.todos).toEqual(["noSummary", "noJustification"]);
    expect([unsent.target, unsent.cardId, unsent.todos]).toEqual([null, null, []]);
    expect(line.target).toEqual({ kind: "paragraph", targetId: 2, path: "WI-QA-0201 › Chapter 1 › 1.2 · Press the ze…", title: "Zero the balance", text: "Press the zero key." });
    expect([deleted.target?.kind, deleted.state, deleted.todos]).toEqual(["deleted", null, []]);
  });

  it("keeps two line targets in the same To-be paragraph apart", () => {
    const split = new Map([[71, state(71, "split", [makeCard(11, { line_ids: [1], target_kind: "line", target_line_ids: [20] }), makeCard(12, { line_ids: [2], target_kind: "line", target_line_ids: [21] })])]]);

    const rows = buildMatchRows(INFOS, 1, split, INDEX).filter((item) => item.paragraphId === 71);

    expect(rows.map((item) => [item.cardId, item.target?.targetId, item.text])).toEqual([[11, 2, "Preparation"], [12, 2, "Switch off the instrument."]]);
    expect(rows[0].target?.path).not.toBe(rows[1].target?.path);
  });

  it("adds the lines the server left without a target as their own row (Partial)", () => {
    const partial = new Map([[71, state(71, "partial", [makeCard(11, { line_ids: [1] })], { "1": [target(2, "line", "line", 11)], "2": [] })]]);

    const rows = buildMatchRows(INFOS, 1, partial, INDEX).filter((item) => item.paragraphId === 71);

    expect(rows.map((item) => [item.cardId, item.target === null, item.text])).toEqual([[11, false, "Preparation"], [null, true, "Switch off the instrument."]]);
  });

  it("says the same lines as above when one set of lines went to two places", () => {
    const twice = new Map([[71, state(71, "split", [makeCard(11, { line_ids: [1, 2] }), makeCard(12, { line_ids: [1, 2], target_paragraph_id: 4, override: "changed" })])]]);

    const rows = buildMatchRows(INFOS, 1, twice, INDEX).filter((item) => item.paragraphId === 71);

    expect(rows.map((item) => item.isSameLines)).toEqual([false, true]);
    expect(rows[1].state?.byHuman).toBe(true);
  });

  it("marks a card the whole document sent as inherited - no state, no dot", () => {
    const inherited = new Map([[72, state(72, "assigned", [makeCard(90, { line_ids: [3], editable: false })])]]);

    const [row] = buildMatchRows(INFOS, 1, inherited, INDEX).filter((item) => item.paragraphId === 72);

    expect([row.isInherited, row.state, row.todos, row.target?.targetId]).toEqual([true, null, [], 2]);
  });

  it("leaves a hidden paragraph out", () => {
    const hidden = [{ ...DOCS[0], paragraphs: DOCS[0].paragraphs.map((paragraph) => (paragraph.id === 72 ? { ...paragraph, hidden: true } : paragraph)) }];
    const infos = listParagraphInfos(hidden, buildParagraphIndex(hidden));

    expect(new Set(buildMatchRows(infos, 1, states, INDEX).map((item) => item.paragraphId))).toEqual(new Set([71, 73]));
  });

  it("carries the server's Target removed on the paragraph's first row only", () => {
    const removal = { document_name: "WI-QA-0202", at: "2026-12-04T09:00:00+09:00", actor: "qa.member" };
    const withRemoved = new Map(states).set(73, { ...(states.get(73) ?? state(73, "split")), target_removed: removal });

    expect(buildMatchRows(INFOS, 1, withRemoved, INDEX).map((item) => item.removal)).toEqual([null, null, removal, null]);
  });

  it("lists nothing for no document", () => {
    expect(buildMatchRows(INFOS, null, states, INDEX)).toEqual([]);
    expect(listDocumentParagraphIds(INFOS, 2)).toEqual(new Set([81]));
  });
});

describe("pickSheetDocument", () => {
  it("reads the focused paragraph's document by the same rule on both sides, else the first document of that side", () => {
    const tobeInfos = listParagraphInfos([WI], INDEX);

    expect(pickSheetDocument(81, ASIS_INDEX, INFOS)?.doc_no).toBe("SOP-2");
    expect(pickSheetDocument(null, ASIS_INDEX, INFOS)?.doc_no).toBe("SOP-1");
    expect(pickSheetDocument(999, ASIS_INDEX, INFOS)?.doc_no).toBe("SOP-1");
    expect(pickSheetDocument(null, INDEX, tobeInfos)?.doc_no).toBe("WI-QA-0201");
    expect(pickSheetDocument(null, INDEX, [])).toBeNull();
  });
});
