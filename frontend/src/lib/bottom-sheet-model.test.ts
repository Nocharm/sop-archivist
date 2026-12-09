// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { AsisDocument, GroupState, ResolvedTarget, TobeDocument, TobeNode } from "./api-assign";
import type { PreviewRow, PreviewSheet } from "./api-export";
import { buildNodeIndex, listGroupEntries } from "./assign-model";
import {
  SHEET_CLOSED,
  SHEET_HEIGHT_DEFAULT,
  TAP_MS,
  buildMatchRows,
  clampSheetHeight,
  filterSheetToGroups,
  findSheetKey,
  isSheetCut,
  isSheetOpen,
  shouldMoveWindow,
  listDocumentGroupIds,
  readDragHeight,
  revealTobeNode,
  stepSheet,
  type SheetEvent,
  type SheetState,
} from "./bottom-sheet-model";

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

  it("Space on As-is paragraphs turns to the Result preview and M turns to Match", () => {
    const paragraphs = run(down(0), up(10), { type: "tab", tab: "paragraphs" });

    expect(paragraphs).toMatchObject({ phase: "kept", tab: "paragraphs" });
    expect(stepSheet(paragraphs, down(100))).toMatchObject({ phase: "kept", tab: "result" });
    expect(stepSheet(paragraphs, M)).toMatchObject({ phase: "kept", tab: "match" });
  });

  it("A opens As-is paragraphs, turns to it from another tab, and a second A closes it", () => {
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

const row = (groupId: number, text: string): PreviewRow => ({ cells: [text], meta: { group_id: groupId, mapping_id: null, shared_cols: [] } });
const SHEET: PreviewSheet = { name: "Restructuring", headers: ["Simple Description"], rows: [row(1, "a"), row(2, "b"), row(2, "b2"), row(3, "c")], total: 4, widths: [1], bands: [], column_keys: null };

describe("result rows of one document", () => {
  it("keeps only the rows of the given groups and says the cut is not the preview's", () => {
    const shown = filterSheetToGroups(SHEET, new Set([2]));

    expect(shown.rows.map((item) => item.cells[0])).toEqual(["b", "b2"]);
    expect(shown.total).toBe(2);
    expect(isSheetCut(shown)).toBe(false);
  });

  it("asks for a new window only when the cut sheet lacks the cursor group", () => {
    const cut = { ...SHEET, total: 900 };

    expect(shouldMoveWindow(cut, 7, 2)).toBe(true);
    expect(shouldMoveWindow(cut, 2, 1)).toBe(false); // 창 안
    expect(shouldMoveWindow(cut, 7, 7)).toBe(false); // 이미 그 묶음 둘레(행이 없는 묶음)
    expect(shouldMoveWindow(SHEET, 7, 2)).toBe(false); // 다 실렸다
    expect(shouldMoveWindow(cut, null, 2)).toBe(false);
  });

  it("knows when the server sent only the first rows", () => {
    expect(isSheetCut({ ...SHEET, total: 900 })).toBe(true);
    expect(isSheetCut(SHEET)).toBe(false);
  });
});

const node = (id: number, parent_id: number | null, level: TobeNode["level"], label: string, title = "", head_text = ""): TobeNode => ({
  id, parent_id, path: `p${id}`, level, label, title, title_fallback: false, is_section: level !== "chapter", n_lines: 1, head_text,
});
const WI: TobeDocument = {
  id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI",
  nodes: [node(1, null, "chapter", "Chapter 1", "Preparation"), node(2, 1, "step", "1.2", "Zero the balance", "Press the zero key."), node(4, null, "chapter", "Chapter 3", "Cleanup", "Clean the pan.")],
};
const INDEX = buildNodeIndex([WI]);
const line = (id: number, text: string, extra: Partial<AsisDocument["groups"][number]["lines"][number]> = {}) => ({
  id, kind: "sentence" as const, lang: "en" as const, text, number: null, icon_tokens: [], block_seq: id, xml_path: "", ...extra,
});
const DOCS: AsisDocument[] = [
  {
    id: 1, doc_no: "SOP-1", version: "1", title: "Old", last_edit_id: null, tables: [],
    groups: [
      { id: 71, key: "7.1", heading_text: "Preparation", n_content_lines: 2, lines: [line(1, "Preparation", { kind: "heading" }), line(2, "Switch off the instrument.")] },
      { id: 72, key: "7.2", heading_text: "Disassembly", n_content_lines: 1, lines: [line(3, "Disassembly", { kind: "heading" })] },
      { id: 73, key: "7.2.1", heading_text: "", n_content_lines: 2, lines: [line(4, "Remove the rotor."), line(5, "Put it on the stand."), line(6, "Figure 1", { is_content: false })] },
    ],
  },
  { id: 2, doc_no: "SOP-2", version: "1", title: "Other", last_edit_id: null, tables: [], groups: [{ id: 81, key: "1", heading_text: "Scope", n_content_lines: 1, lines: [line(9, "Scope")] }] },
];
const ENTRIES = listGroupEntries(DOCS);
const target = (node_id: number | null, via: ResolvedTarget["via"], kind: ResolvedTarget["kind"] = "node", mapping_id = 1): ResolvedTarget => ({ kind, node_id, via, mapping_id });
const state = (id: number, name: GroupState["state"], targets: ResolvedTarget[] = [], line_targets: GroupState["line_targets"] = null): GroupState => ({ id, document_id: 1, state: name, targets, line_targets });

describe("buildMatchRows", () => {
  const groups = new Map<number, GroupState>([
    [71, state(71, "assigned", [target(2, "group")])],
    [73, state(73, "split", [target(2, "group", "node", 5)], { "4": [target(2, "group", "node", 5)], "5": [target(4, "line", "node", 6), target(null, "line", "deleted", 7)] })],
  ]);

  it("lists the groups of the cursor document in order, with the text of the group", () => {
    const rows = buildMatchRows(ENTRIES, 1, groups, INDEX, new Set());

    expect(rows.map((item) => item.key)).toEqual(["7.1", "7.2", "7.2.1"]);
    expect(rows[0].text).toBe("Preparation — Switch off the instrument.");
    expect(rows[1].text).toBe("Disassembly");
    expect(rows[2].text).toBe("Remove the rotor. Put it on the stand.");
  });

  it("leaves the heading line the server named out of the body, numbered or not", () => {
    const numbered: AsisDocument = { ...DOCS[0], groups: [{ id: 74, key: "7.3", heading_text: "Clean the rotor.", heading_line_id: 10, n_content_lines: 2, lines: [line(10, "7.3 Clean the rotor."), line(11, "Use a soft cloth.")] }] };

    const [row] = buildMatchRows(listGroupEntries([numbered]), 1, new Map(), INDEX, new Set());

    expect(row.text).toBe("Clean the rotor. — Use a soft cloth.");
  });

  it("names where each group went - path, title and the first line of the section", () => {
    const [first] = buildMatchRows(ENTRIES, 1, groups, INDEX, new Set());

    expect(first.targets).toEqual([{ kind: "node", nodeId: 2, path: "WI-QA-0201 › Chapter 1 › 1.2", title: "Zero the balance", text: "Press the zero key." }]);
  });

  it("puts every place a split group went once, and leaves a group not sent without targets", () => {
    const rows = buildMatchRows(ENTRIES, 1, groups, INDEX, new Set());

    expect(rows[2].targets.map((item) => `${item.kind}:${item.nodeId ?? ""}`)).toEqual(["node:2", "node:4", "deleted:"]);
    expect(rows[1].targets).toEqual([]);
  });

  it("marks No justification from the server's set", () => {
    const rows = buildMatchRows(ENTRIES, 1, groups, INDEX, new Set([73]));

    expect(rows.map((item) => item.needsJustification)).toEqual([false, false, true]);
  });

  it("carries the server's Target removed reason as it is (D25)", () => {
    const removal = { document_name: "WI-QA-0202", at: "2026-12-04T09:00:00+09:00", actor: "qa.member" };
    const withRemoved = new Map(groups).set(72, { ...state(72, "unassigned"), target_removed: removal });

    expect(buildMatchRows(ENTRIES, 1, withRemoved, INDEX, new Set()).map((item) => item.removal)).toEqual([null, removal, null]);
  });

  it("lists nothing for a document with no groups", () => {
    expect(buildMatchRows(ENTRIES, null, groups, INDEX, new Set())).toEqual([]);
    expect(listDocumentGroupIds(ENTRIES, 2)).toEqual(new Set([81]));
  });
});

describe("revealTobeNode", () => {
  it("opens the closed document and unfolds the folded parents", () => {
    const shown = revealTobeNode(2, INDEX, new Set([50, 99]), new Set([1, 4]));

    expect(shown.closedDocuments).toEqual(new Set([99]));
    expect(shown.foldedNodes).toEqual(new Set([4]));
  });

  it("hands back the same sets when the node is already in sight", () => {
    const closed = new Set<number>();
    const folded = new Set([4]);
    const shown = revealTobeNode(2, INDEX, closed, folded);

    expect(shown.closedDocuments).toBe(closed);
    expect(shown.foldedNodes).toBe(folded);
  });
});
