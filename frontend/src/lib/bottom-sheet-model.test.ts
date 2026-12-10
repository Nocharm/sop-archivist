// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParagraphState, ResolvedTarget } from "./api-assign";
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
import { makeDocument } from "./paragraph-test-data";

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
const state = (id: number, name: ParagraphState["state"], targets: ResolvedTarget[] = [], line_targets: ParagraphState["line_targets"] = null): ParagraphState => ({
  id, document_id: 1, state: name, hidden: false, targets, line_targets, cards: [],
});

describe("buildMatchRows", () => {
  const states = new Map<number, ParagraphState>([
    [71, state(71, "assigned", [target(2, "paragraph")])],
    [73, state(73, "split", [target(2, "paragraph", "paragraph", 5)], { "4": [target(2, "paragraph", "paragraph", 5)], "5": [target(4, "line", "paragraph", 6), target(null, "line", "deleted", 7)] })],
  ]);

  it("lists the paragraphs of the cursor document in order, with the title and the content lines below it", () => {
    const rows = buildMatchRows(INFOS, 1, states, INDEX, new Set());

    expect(rows.map((item) => item.label)).toEqual(["7.1", "7.2", ""]);
    expect(rows[0].text).toBe("Preparation — Switch off the instrument.");
    expect(rows[1].text).toBe("Disassembly");
    expect(rows[2].text).toBe("Remove the rotor. — Put it on the stand.");
  });

  it("leaves a hidden paragraph out", () => {
    const hidden = [{ ...DOCS[0], paragraphs: DOCS[0].paragraphs.map((paragraph) => (paragraph.id === 72 ? { ...paragraph, hidden: true } : paragraph)) }];
    const infos = listParagraphInfos(hidden, buildParagraphIndex(hidden));

    expect(buildMatchRows(infos, 1, states, INDEX, new Set()).map((item) => item.paragraphId)).toEqual([71, 73]);
  });

  it("names where each paragraph went - path, title and the first content line of the To-be paragraph", () => {
    const [first] = buildMatchRows(INFOS, 1, states, INDEX, new Set());

    expect(first.targets).toEqual([{ kind: "paragraph", targetId: 2, path: "WI-QA-0201 › Chapter 1 › 1.2", title: "Zero the balance", text: "Press the zero key." }]);
  });

  it("puts every place a split paragraph went once, and leaves a paragraph not sent without targets", () => {
    const rows = buildMatchRows(INFOS, 1, states, INDEX, new Set());

    expect(rows[2].targets.map((item) => `${item.kind}:${item.targetId ?? ""}`)).toEqual(["paragraph:2", "paragraph:4", "deleted:"]);
    expect(rows[1].targets).toEqual([]);
  });

  it("marks No justification from the server's set", () => {
    const rows = buildMatchRows(INFOS, 1, states, INDEX, new Set([73]));

    expect(rows.map((item) => item.needsJustification)).toEqual([false, false, true]);
  });

  it("carries the server's Target removed reason as it is (D25)", () => {
    const removal = { document_name: "WI-QA-0202", at: "2026-12-04T09:00:00+09:00", actor: "qa.member" };
    const withRemoved = new Map(states).set(72, { ...state(72, "unassigned"), target_removed: removal });

    expect(buildMatchRows(INFOS, 1, withRemoved, INDEX, new Set()).map((item) => item.removal)).toEqual([null, removal, null]);
  });

  it("lists nothing for no document", () => {
    expect(buildMatchRows(INFOS, null, states, INDEX, new Set())).toEqual([]);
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
