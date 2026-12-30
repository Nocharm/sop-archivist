// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { MappingRow, Mappings, ParagraphState, ResolvedTarget, RowCard, Unchanged } from "./api-assign";
import type { SideDocument } from "./api-paragraphs";
import {
  canClearSource,
  isSamePickedLines,
  EMPTY_PICK,
  HIDDEN_WHEN_EMPTY,
  STATE_FILTERS,
  applyMappingWrite,
  armLineParagraph,
  buildDocumentChip,
  buildExactSendCommand,
  buildJustificationReplaceCommand,
  buildLineChip,
  buildMappingView,
  buildParagraphChip,
  buildParagraphChips,
  buildSendCommand,
  extendLines,
  buildSendTargets,
  countChangedCards,
  countDocumentProgress,
  countProgress,
  countSourcesByTarget,
  countStateFilters,
  describeTargets,
  extendPick,
  formatLineTargetLabel,
  findAsisMatches,
  findNextUnassigned,
  findParagraphHits,
  findParagraphLineHits,
  getCandidateOrigin,
  hasRevisionGap,
  isParagraphReclick,
  isPickedForSubject,
  keepShownCandidates,
  keepVisiblePick,
  listCardTodos,
  listParagraphTodos,
  listPendingParagraphIds,
  listPendingPicks,
  dropPickedLines,
  groupPickedLines,
  isWholeObjectPick,
  listPickRows,
  listPickSources,
  pickLines,
  pressRow,
  pressTableHead,
  moveCursor,
  pickAlsoTarget,
  pickAssignTarget,
  pickEnterTarget,
  pickParagraph,
  pickRecommendPage,
  readFindLineSeed,
  readFindRowSeed,
  readFoundPick,
  readLineClick,
  readOriginalPick,
  readPreviewPickedTargetId,
  readStartView,
  readShownTargets,
  sortChips,
  type AssignCommand,
  type TodoTone,
} from "./assign-model";
import { buildParagraphIndex, formatParagraphLabel, formatParagraphLabelWithDoc, listParagraphInfos, type ParagraphInfo } from "./paragraph-model";
import { makeCard, makeDocument, makeLine, makeParagraph, type ParagraphSpec } from "./paragraph-test-data";
import { readShownLineIds } from "./shown-lines";
import { parseSearchQuery } from "./tree-search";

// 문서를 짓고 줄 글만 합성 글로 바꾼다 - 문단 · 줄 모양은 paragraph-test-data가 채운다
function buildDoc(id: number, side: "asis" | "tobe", docNo: string, specs: readonly ParagraphSpec[], texts: Record<number, string> = {}): SideDocument {
  const document = makeDocument(id, side, docNo, specs);
  return { ...document, lines: document.lines.map((line) => ({ ...line, text: texts[line.id] ?? line.text })) };
}

const WI = buildDoc(
  50, "tobe", "WI-QA-0201",
  [
    { id: 1, level: 1, label: "Chapter 2", title: "Weighing", lines: [10] },
    { id: 2, level: 2, label: "2.1", title: "Record", lines: [20], extra: { label_kind: "step" } },
    { id: 3, level: 3, label: "A", title: "", lines: [30], extra: { label_kind: "letter" } },
    { id: 4, level: 1, label: "Chapter 3", title: "Cleanup", lines: [40] },
  ],
  { 10: "Chapter 2 Weighing", 20: "2.1 Record the weight.", 30: "A", 40: "Chapter 3 Cleanup" },
);
const SOP = buildDoc(
  51, "tobe", "SOP-QA-0301",
  [
    { id: 10, level: 1, label: "6", title: "Procedures", lines: [100] },
    { id: 11, level: 2, label: "6.1", title: "Deviations", lines: [110, 111, 112, 113, 114] },
    { id: 12, level: 3, label: "6.1.2", title: "Retention", lines: [120] },
  ],
  { 100: "6 Procedures", 110: "6.1 Deviations", 111: "Report any deviation.", 112: "Wait for the reading to stay stable.", 113: "Wait stable", 114: "Close the door.", 120: "6.1.2 Retention" },
);
const INDEX = buildParagraphIndex([WI, SOP]);

const target = (paragraph_id: number | null, via: ResolvedTarget["via"], kind: ResolvedTarget["kind"] = "paragraph", mapping_id = 1): ResolvedTarget => ({ kind, paragraph_id, via, mapping_id });
const state = (id: number, name: ParagraphState["state"], targets: ResolvedTarget[] = [], line_targets: ParagraphState["line_targets"] = null, document_id = 1, cards: RowCard[] = []): ParagraphState => ({
  id, document_id, state: name, hidden: false, targets, line_targets, cards,
});
const states = (...list: ParagraphState[]) => new Map(list.map((item) => [item.id, item]));

const DOCS: SideDocument[] = [
  buildDoc(
    1, "asis", "SOP-QA-0101",
    [
      { id: 101, level: 1, label: "7.4.1", title: "Check the calibration", lines: [1001] },
      { id: 102, level: 1, label: "7.4.2", title: "Zero the balance", lines: [1002, 1003] },
      { id: 103, level: 1, label: "7.5", title: "Record the result", lines: [1004] },
    ],
    { 1001: "7.4.1 Check the calibration.", 1002: "7.4.2 Zero the balance.", 1003: "Wait until stable.", 1004: "7.5 Record the result." },
  ),
  buildDoc(2, "asis", "SOP-QA-0102", [{ id: 201, level: 1, label: "8.1", title: "Report any deviation", lines: [2001] }], { 2001: "8.1 Report any deviation." }),
];
const ASIS_INDEX = buildParagraphIndex(DOCS);
const INFOS = listParagraphInfos(DOCS, ASIS_INDEX);
const ORDER = [101, 102, 103, 201];

/** 문단 하나짜리 문서의 문단 색인 정보 - 줄 찾기 시험용(줄은 [id, 글]) */
function buildInfo(lines: readonly [number, string, Partial<ReturnType<typeof makeLine>>?][], extra: { label?: string; title?: string; head?: number | null } = {}): ParagraphInfo {
  const label = extra.label ?? "7.4.2";
  const paragraph = makeParagraph({
    id: 900, level: 1, label, title: extra.title ?? "Zero the balance", lines: lines.map(([id]) => id),
    extra: extra.head === undefined ? undefined : { head_line_id: extra.head },
  });
  const document: SideDocument = { id: 9, side: "asis", doc_no: "SOP-QA-0900", title: "Synthetic", paragraphs: [paragraph], lines: lines.map(([id, text, more]) => makeLine(id, 900, { text, ...more })) };
  return buildParagraphIndex([document]).get(900)!;
}

describe("listParagraphInfos · filters", () => {
  it("flattens documents into one order", () => {
    expect(INFOS.map((info) => [info.document.id, info.paragraph.id])).toEqual([[1, 101], [1, 102], [1, 103], [2, 201]]);
  });

  it("filters by the state the server sent and by text", () => {
    const sent = states(
      state(101, "assigned", [target(2, "paragraph")]),
      state(102, "split", [target(2, "paragraph")], { 1002: [target(2, "paragraph")], 1003: [target(null, "line", "deleted")] }),
      state(103, "partial", [], { 1004: [] }),
      state(201, "unassigned"),
    );
    const ids = (filter: Parameters<typeof findAsisMatches>[2], query = "") => findAsisMatches(INFOS, sent, filter, parseSearchQuery(query)).order;

    expect(ids("all")).toEqual(ORDER);
    expect(ids("unassigned")).toEqual([103, 201]); // 일부만 보낸 문단도 손볼 것이 남았다
    expect(ids("split")).toEqual([102, 103]);
    expect(ids("deleted")).toEqual([102]); // 줄 하나가 Deleted
    expect(ids("all", "  ZERO ")).toEqual([102]);
    expect(ids("all", "7.4")).toEqual([101, 102]);
    expect(ids("all", "stable")).toEqual([102]); // 줄 글에서도 찾는다
    expect(ids("unassigned", "deviation")).toEqual([201]);
    expect(ids("all", "7.4   ZERO")).toEqual(ids("all", "7.4 zero")); // 연속 공백 · 대소문자 무시(lib/tree-search.ts)
  });

  it("keeps paragraphs with no content out of every filter but All", () => {
    const sent = states(state(101, "empty"));

    expect(findAsisMatches(INFOS, sent, "unassigned", null).order).toEqual([]);
  });

  it("leaves hidden paragraphs out of every state filter and count, but keeps them in All", () => {
    const hidden = { ...state(101, "unassigned"), hidden: true };
    const sent = states(hidden, state(102, "unassigned"));

    expect(findAsisMatches(INFOS, sent, "unassigned", null).order).toEqual([102]);
    expect(findAsisMatches(INFOS, sent, "all", null).order).toEqual(ORDER);
    expect(countStateFilters(INFOS, sent)).toMatchObject({ all: 1, unassigned: 1 });
  });
});

// 섞어 고르기 시험 자료 - 문단 셋: 줄 둘 / 표 상자(행 둘) + 줄 / 그림 + 줄
const MIXED_DOC: SideDocument = (() => {
  const doc = buildDoc(
    70, "asis", "SOP-QA-0700",
    [
      { id: 1, level: 1, label: "1", title: "One", lines: [10, 11, 12] },
      { id: 2, level: 1, label: "2", title: "Two", lines: [20, 21, 22, 23] },
      { id: 3, level: 1, label: "3", title: "Three", lines: [30, 31, 32] },
    ],
    { 10: "1 One", 11: "a", 12: "b", 20: "2 Two", 21: "row 1", 22: "row 2", 23: "c", 30: "3 Three", 31: "", 32: "d" },
  );
  const table = { index: 4, parent_index: null, n_rows: 2, n_cols: 1, read_as: "rows" as const, read_as_auto: "rows" as const, is_frame: false, head_line_id: 21, box_index: 4 };
  const lines = doc.lines.map((line) => {
    if (line.id === 21 || line.id === 22) return { ...line, table_index: 4 };
    if (line.id === 31) return { ...line, kind: "figure" as const, is_content: false, object: { kind: "figure" as const, can_make: true, refusal: null, can_pick: true } as unknown as NonNullable<typeof line.object> };
    return line;
  });
  return { ...doc, lines, tables: [table] };
})();
const MIXED_INDEX = buildParagraphIndex([MIXED_DOC]);
/** 이 문단들을 사람이 열어 줄이 모두 보인다 */
const drawn = (...open: number[]) => readShownLineIds([], { openLines: new Set(open), fullLines: new Set(open), showHidden: false, search: null });
const MIXED_ROWS = listPickRows([1, 2, 3], MIXED_INDEX, drawn(1, 2, 3));
const readOwner = (id: number) => Math.floor(id / 10);
const CTRL = { shift: false, ctrl: true };
const SHIFT = { shift: true, ctrl: false };
const press = (pick: ReturnType<typeof pickParagraph>, paragraphId: number, lineId: number | null, mods: { shift: boolean; ctrl: boolean }) => pressRow(pick, MIXED_ROWS, paragraphId, lineId, mods);
const sourceIds = (pick: ReturnType<typeof pickParagraph>) => listPickSources(pick, readOwner).map((source) => `${source.kind === "line" ? "l" : "p"}${source.id}`);

describe("mixed pick (paragraphs and lines, user decision 2026-12-29)", () => {
  it("lists paragraphs and their pickable lines in Tree order, keying boxed tables and figures apart", () => {
    expect(MIXED_ROWS.map((row) => [row.paragraphId, row.lineId, row.tableKey ?? row.figureKey])).toEqual([
      [1, null, null], [1, 11, null], [1, 12, null],
      [2, null, null], [2, 21, "table:70:4"], [2, 22, "table:70:4"], [2, 23, null],
      [3, null, null], [3, 31, "object:31"], [3, 32, null],
    ]);
  });

  it("treats the rows of a table that is the document's skeleton as plain lines", () => {
    const doc = { ...MIXED_DOC, tables: MIXED_DOC.tables?.map((table) => ({ ...table, box_index: null })) };
    expect(listPickRows([2], buildParagraphIndex([doc]), drawn(2)).every((row) => row.tableKey === null && row.figureKey === null)).toBe(true);
  });

  it("Ctrl adds a paragraph or a line of any paragraph, and takes it out again", () => {
    let pick = press(pickParagraph(1), 1, 12, CTRL).pick;
    expect(pick).toMatchObject({ cursor: 1, paragraphs: [1], titles: [1], lines: [12] }); // 제목과 그 줄이 함께 남는다
    pick = press(pick, 3, 32, CTRL).pick;
    pick = press(pick, 1, 11, CTRL).pick;
    expect(sourceIds(pick)).toEqual(["p1", "l11", "l12", "l32"]); // 누른 차례가 아니라 Tree 차례
    pick = press(pick, 1, null, CTRL).pick;
    expect(pick).toMatchObject({ paragraphs: [1, 3], titles: [] });
    expect([...groupPickedLines(pick.lines, readOwner)]).toEqual([[1, [11, 12]], [3, [32]]]);
    pick = [11, 12].reduce((prev, id) => press(prev, 1, id, CTRL).pick, pick);
    expect(pick).toMatchObject({ cursor: 3, paragraphs: [3], lines: [32] });
    expect(press(pick, 3, 32, CTRL).pick).toEqual(EMPTY_PICK);
  });

  it("Shift takes paragraphs between two paragraphs, and paragraphs with lines once an end is a line", () => {
    expect(sourceIds(press(pickParagraph(1), 3, null, SHIFT).pick)).toEqual(["p1", "p2", "p3"]);
    const mixed = press(pickLines(1, [12]), 2, 23, SHIFT);
    expect(sourceIds(mixed.pick)).toEqual(["l12", "p2", "l21", "l22", "l23"]); // 표의 행은 보통 줄이다(사용자 결정 2026-12-30)
    expect(mixed.note).toBeNull();
    const over = press(pickLines(1, [12]), 3, 32, SHIFT);
    expect([sourceIds(over.pick), over.note, over.refused]).toEqual([["l12", "p2", "l21", "l22", "l23", "p3", "l32"], "skipped", [31]]); // 가운데 그림은 뺀다
    expect(sourceIds(press(mixed.pick, 1, 11, SHIFT).pick)).toEqual(["l11", "l12"]); // 닻은 그대로
  });

  it("leaves the lines of a closed paragraph out of a range", () => {
    const rows = listPickRows([1, 2, 3], MIXED_INDEX, drawn(1, 3));
    expect(sourceIds(pressRow(pickLines(1, [12]), rows, 3, 32, SHIFT).pick)).toEqual(["l12", "p2", "p3", "l32"]);
  });

  it("keeps figures out of a mixed pick, and takes table rows like any line", () => {
    const text = pickLines(1, [11]);
    expect(press(text, 3, 31, SHIFT)).toEqual({ pick: text, note: "alone", refused: [31] });
    expect(press(text, 3, 31, CTRL)).toEqual({ pick: text, note: "alone", refused: [31] });
    const withRow = press(text, 2, 21, CTRL);
    expect([withRow.pick.lines, withRow.note]).toEqual([[11, 21], null]);
    expect(press(withRow.pick, 2, null, CTRL).pick).toMatchObject({ titles: [2], lines: [11, 21] });
    expect(press(pickLines(2, [21]), 2, 22, SHIFT)).toMatchObject({ pick: { titles: [], lines: [21, 22] }, note: null });
    expect(press(pickLines(2, [21]), 1, 11, { shift: false, ctrl: false }).pick).toEqual(text); // 그냥 누르면 옮겨 간다
  });

  it("keeps a whole table to itself from its head, and tells when it turns into rows", () => {
    const table = pickLines(2, [21, 22]);
    expect(press(table, 1, 11, CTRL)).toMatchObject({ pick: { lines: [11, 21, 22] }, note: "rows" });
    expect(press(table, 2, 23, SHIFT)).toMatchObject({ pick: { lines: [21, 22, 23] }, note: "rows" });
    expect(press(table, 2, 22, CTRL)).toMatchObject({ pick: { lines: [21] }, note: null });
    expect(isWholeObjectPick(press(table, 1, 11, CTRL).pick, MIXED_INDEX)).toBe(false);
    const text = pickLines(1, [11]);
    expect(pressTableHead(text, 2, [21, 22], CTRL)).toMatchObject({ pick: text, note: "table" });
    expect(pressTableHead(text, 2, [21, 22], { shift: false, ctrl: false })).toEqual({ pick: table, note: null });
    expect(pressTableHead(pickLines(2, [21]), 2, [21, 22], CTRL)).toEqual({ pick: table, note: null });
  });

  it("keeps a figure in a cell of a layout table to itself too, the way WI templates place figures", () => {
    const doc: SideDocument = { ...MIXED_DOC, lines: MIXED_DOC.lines.map((line) => (line.id === 31 || line.id === 32 ? { ...line, table_index: 9 } : line)) };
    const index = buildParagraphIndex([doc]);
    const rows = listPickRows([1, 2, 3], index, drawn(1, 2, 3));
    const figure = pickLines(3, [31]);
    expect(rows.filter((row) => row.lineId === 31 || row.lineId === 32).map((row) => row.figureKey)).toEqual(["object:31", null]);
    expect(pressRow(figure, rows, 1, 11, CTRL)).toEqual({ pick: figure, note: "alone", refused: [11] });
    expect(isWholeObjectPick(figure, index)).toBe(true);
  });

  it("reads a whole table or one figure as one object, not some of its rows", () => {
    expect(isWholeObjectPick(pickLines(2, [21, 22]), MIXED_INDEX)).toBe(true);
    expect(isWholeObjectPick(pickLines(2, [21]), MIXED_INDEX)).toBe(false);
    expect(isWholeObjectPick(pickLines(3, [31]), MIXED_INDEX)).toBe(true);
    expect(isWholeObjectPick(pickLines(1, [11]), MIXED_INDEX)).toBe(false);
    expect(isWholeObjectPick(pickParagraph(2), MIXED_INDEX)).toBe(false);
    // 첫 행이 문단 제목인 표(WI 정보 표) - 제목 행은 고를 수 없으니 표 전체가 아니다
    const headed = { ...MIXED_DOC, lines: MIXED_DOC.lines.map((line) => (line.id === 20 ? { ...line, table_index: 4 } : line)) };
    expect(isWholeObjectPick(pickLines(2, [21, 22]), buildParagraphIndex([headed]))).toBe(false);
  });

  it("falls back to the picked paragraphs when an edit took the lines away", () => {
    expect(dropPickedLines(press(pickParagraph(1), 3, 32, CTRL).pick)).toEqual(pickParagraph(1));
    expect(dropPickedLines(pickLines(1, [11]))).toEqual(pickParagraph(1));
    const same = pickParagraph(1);
    expect(dropPickedLines(same)).toBe(same);
  });

  it("drops a hidden paragraph's lines with it", () => {
    const pick = press(press(pickLines(1, [11]), 2, 23, CTRL).pick, 3, null, CTRL).pick;
    expect(keepVisiblePick(pick, [2, 3], readOwner)).toMatchObject({ paragraphs: [2, 3], titles: [3], lines: [23] });
  });
});

describe("pick", () => {
  it("J and K move one paragraph and stop at the ends", () => {
    expect(moveCursor(EMPTY_PICK, ORDER, 1).cursor).toBe(101);
    expect(moveCursor(pickParagraph(101), ORDER, 1)).toEqual(pickParagraph(102));
    expect(moveCursor(pickParagraph(201), ORDER, 1).cursor).toBe(201);
    expect(moveCursor(pickParagraph(101), ORDER, -1).cursor).toBe(101);
    expect(moveCursor(pickParagraph(999), ORDER, 1).cursor).toBe(101); // 사라진 커서는 처음부터
    expect(moveCursor(EMPTY_PICK, [], 1)).toEqual(EMPTY_PICK);
  });

  it("Shift+J/K grows and shrinks the range from the anchor", () => {
    let pick = pickParagraph(102);
    pick = extendPick(pick, ORDER, 1);
    pick = extendPick(pick, ORDER, 1);
    expect(pick).toMatchObject({ cursor: 201, anchor: 102, paragraphs: [102, 103, 201] });
    pick = extendPick(pick, ORDER, -1);
    expect(pick.paragraphs).toEqual([102, 103]);
    pick = extendPick(extendPick(extendPick(pick, ORDER, -1), ORDER, -1), ORDER, -1);
    expect(pick).toMatchObject({ cursor: 101, anchor: 102, paragraphs: [101, 102] });
  });

  it("Shift+J/K on picked lines grows and shrinks the line range from the line anchor, inside the paragraph", () => {
    const lines = [1, 2, 3, 4];
    let pick = pickLines(9, [2]);
    pick = extendLines(extendLines(pick, lines, 1), lines, 1);
    expect(pick).toMatchObject({ cursor: 9, lines: [2, 3, 4], lineAnchor: 2 });
    expect(extendLines(pick, lines, 1).lines).toEqual([2, 3, 4]); // 끝에서 멈춘다
    pick = extendLines(extendLines(extendLines(pick, lines, -1), lines, -1), lines, -1);
    expect(pick.lines).toEqual([1, 2]);
    expect(extendLines(pickParagraph(9), lines, 1)).toEqual(pickParagraph(9)); // 고른 줄이 없으면 그대로
  });

  it("five paragraphs picked with Shift+J are five paragraph sources", () => {
    // N9-AC4
    const order = [1, 2, 3, 4, 5, 6];
    let pick = pickParagraph(1);
    for (let step = 0; step < 4; step += 1) pick = extendPick(pick, order, 1);

    expect(listPickSources(pick, readOwner)).toEqual([1, 2, 3, 4, 5].map((id) => ({ kind: "paragraph", id })));
  });

  it("click picks one, Shift+click a range, Ctrl+click toggles one", () => {
    const rows = listPickRows(ORDER, ASIS_INDEX, drawn());
    let pick = pressRow(EMPTY_PICK, rows, 102, null, { shift: false, ctrl: false }).pick;
    expect(pick).toEqual(pickParagraph(102));
    pick = pressRow(pick, rows, 201, null, SHIFT).pick;
    expect(pick.paragraphs).toEqual([102, 103, 201]);
    pick = pressRow(pickParagraph(103), rows, 101, null, CTRL).pick;
    expect(pick).toMatchObject({ cursor: 101, paragraphs: [101, 103], titles: [101, 103] }); // 목록 차례로
    pick = pressRow(pick, rows, 101, null, CTRL).pick;
    expect(pick).toMatchObject({ cursor: 103, paragraphs: [103] });
    expect(pressRow(pick, rows, 103, null, CTRL).pick).toEqual(EMPTY_PICK);
  });

  it("picked lines become the sources, except the ones the server does not count as content", () => {
    const pick = pickLines(102, [1002, 1003]);
    expect(listPickSources(pick, readOwner)).toEqual([{ kind: "line", id: 1002 }, { kind: "line", id: 1003 }]);
    // 고를 수 있어도 내용 줄이 아닌 줄(그림 · 캡션)은 보내지 않는다(L-objline)
    expect(listPickSources(pick, readOwner, (id) => id !== 1003)).toEqual([{ kind: "line", id: 1002 }]);
    // 문단을 옮기면 줄 고름은 비고 문단이 대상이다
    expect(listPickSources(moveCursor(pick, ORDER, 1), readOwner)).toEqual([{ kind: "paragraph", id: 103 }]);
  });

  it("picks a line on the second press - the first picks its paragraph and aims at the line", () => {
    const plain = { shift: false, ctrl: false };

    expect(readLineClick(null, 1002, false, plain)).toBe("arm");
    expect(readLineClick(1003, 1002, false, plain)).toBe("arm");
    expect(readLineClick(1002, 1002, false, plain)).toBe("pick");
    expect(readLineClick(null, 1002, true, plain)).toBe("pick"); // 이미 고른 줄
    expect(readLineClick(null, 1002, false, { shift: true, ctrl: false })).toBe("pick");
    expect(readLineClick(null, 1002, false, { shift: false, ctrl: true })).toBe("pick");
    // 그 문단에서 줄을 고른 동안은 같은 문단의 다른 줄이 한 번에(사용자 요청 2026-12-08)
    expect(readLineClick(null, 1003, false, plain, true)).toBe("pick");
    const picked = pickParagraph(102);
    expect(armLineParagraph(picked, 102)).toBe(picked);
    expect(armLineParagraph({ ...picked, lines: [1002] }, 102)).toEqual(picked);
    expect(armLineParagraph(pickParagraph(101), 102)).toEqual(picked);
  });

  it("reads a plain press on the one picked paragraph as a re-click (it folds the lines)", () => {
    const plain = { shift: false, ctrl: false };

    expect(isParagraphReclick(pickParagraph(102), 102, plain)).toBe(true);
    expect(isParagraphReclick(pickParagraph(101), 102, plain)).toBe(false);
    expect(isParagraphReclick({ ...pickParagraph(102), lines: [1002] }, 102, plain)).toBe(false);
    expect(isParagraphReclick({ ...pickParagraph(102), paragraphs: [101, 102] }, 102, plain)).toBe(false);
    expect(isParagraphReclick(pickParagraph(102), 102, { shift: false, ctrl: true })).toBe(false);
  });

  it("drops what a filter hid from the pick", () => {
    const pick = { ...pickParagraph(102), paragraphs: [101, 102, 103], titles: [101, 102, 103] };

    expect(keepVisiblePick(pick, [102, 103], readOwner).paragraphs).toEqual([102, 103]);
    expect(keepVisiblePick(pick, [101, 103], readOwner)).toEqual(EMPTY_PICK);
    expect(keepVisiblePick(pick, ORDER, readOwner)).toBe(pick);
  });
});

describe("findParagraphLineHits", () => {
  const query = (text: string) => parseSearchQuery(text)!;

  it("finds the content line a paragraph matched by, with its own kind", () => {
    const found = findParagraphLineHits(ASIS_INDEX.get(102)!, query("stable"));

    expect([...found.hits]).toEqual([[1003, "exact"]]);
    expect(found.revealed).toEqual([1003]);
  });

  it("gives each line its own kind - words in order on a line are In order even when the paragraph is Exact", () => {
    const info = buildInfo([[1, "7.4.2 Zero the balance."], [2, "Wait for the reading to stay stable."], [3, "Wait stable"]]);

    expect([...findParagraphLineHits(info, query("wait stable")).hits]).toEqual([[2, "order"], [3, "exact"]]);
  });

  it("does not reveal the head line when the number or title already matched - it only repeats the row above", () => {
    const info = buildInfo([[1, "7.4.2 Zero the balance."], [2, "Zero it again after cleaning."]], { head: 1 });

    const found = findParagraphLineHits(info, query("zero"));

    expect([...found.hits.keys()]).toEqual([1, 2]); // both lines are painted when shown
    expect(found.revealed).toEqual([2]);
  });

  it("reveals the head line when the title did not match (the hit sits past the clipped title)", () => {
    const info = buildInfo([[1, "7.4.2 Zero the balance and then the tare weight."]], { title: "Zero the balance", head: null });

    expect(findParagraphLineHits(info, query("tare weight")).revealed).toEqual([1]);
  });

  it("finds no line when the paragraph matched only across lines", () => {
    const shown = buildInfo([[1, "7.4.2 Zero the balance."], [2, "Wait until stable."]]);

    expect(findAsisMatches([shown], new Map(), "all", query("balance wait")).hits.get(900)).toBe("order");
    expect(findParagraphLineHits(shown, query("balance wait")).hits.size).toBe(0);
  });

  it("takes the head line the server named (head_line_id), past hidden and blank lines", () => {
    const lines: [number, string, Partial<ReturnType<typeof makeLine>>?][] = [[1, ""], [2, "Nullstellen", { hidden: true }], [3, "7.4.2 Zero the balance."]];

    expect(findParagraphLineHits(buildInfo(lines, { head: 3 }), query("zero")).revealed).toEqual([]);
    // 머리 글이 자른 긴 줄(head_line_id null)은 줄 목록에 남으니 펼친다
    expect(findParagraphLineHits(buildInfo(lines, { head: null }), query("zero")).revealed).toEqual([3]);
  });

  it("finds a line that says nearly the same as Similar, and the paragraph by that line (사용자 결정 2026-12-06)", () => {
    const shown = buildInfo([[1, "7.4.2 Zero the balance."], [2, "에탄올 70%로 문지른다."]]);

    expect(findAsisMatches([shown], new Map(), "all", query("에탄올 70%로 닦는다")).hits.get(900)).toBe("similar");
    expect([...findParagraphLineHits(shown, query("에탄올 70%로 닦는다")).hits]).toEqual([[2, "similar"]]);
    expect(findParagraphLineHits(shown, query("에탄올 70%로 닦는다")).revealed).toEqual([2]);
  });

  it("does not call a paragraph Similar when only its lines together share the pieces", () => {
    const shown = buildInfo([[1, "Wipe the pan."], [2, "Add 70% ethanol."]], { title: "Wipe the pan", label: "7.9" });

    expect(findAsisMatches([shown], new Map(), "all", query("wipe with 70% ethanol")).hits.size).toBe(0);
  });

  it("keeps one answer per paragraph and query - typing does not judge the same lines again", () => {
    const asked = query("stable");
    const info = ASIS_INDEX.get(102)!;

    expect(findParagraphLineHits(info, asked)).toBe(findParagraphLineHits(info, asked));
  });
});

describe("To-be paragraph lines and hits", () => {
  const query = (text: string) => parseSearchQuery(text)!;
  const sop = listParagraphInfos([SOP], INDEX);

  it("finds the lines of a To-be paragraph a word is in, and reveals all but its head line - the same rule as As-is", () => {
    const found = findParagraphLineHits(INDEX.get(11)!, query("deviation"));

    expect([...found.hits]).toEqual([[110, "exact"], [111, "exact"]]); // 대표 줄 "6.1 Deviations"도 칠한다
    expect(found.revealed).toEqual([111]); // 대표 줄은 문단 행이 이미 보인다
  });

  it("judges each line like the As-is lines - Exact strong, words in order on one line light", () => {
    const tobe = findParagraphLineHits(INDEX.get(11)!, query("wait stable"));
    const asis = findParagraphLineHits(buildInfo([[2, "Wait for the reading to stay stable."], [3, "Wait stable"]]), query("wait stable"));

    expect([...tobe.hits]).toEqual([[112, "order"], [113, "exact"]]);
    expect([...asis.hits]).toEqual([[2, "order"], [3, "exact"]]);
  });

  it("finds no line when the paragraph matched only across lines, or has no lines", () => {
    expect(findParagraphHits(sop, query("deviation door")).get(11)).toBe("order");
    expect(findParagraphLineHits(INDEX.get(11)!, query("deviation door")).hits.size).toBe(0);
    const empty = buildParagraphIndex([makeDocument(60, "tobe", "WI-QA-0260", [{ id: 60, level: 1, label: "Chapter 1", lines: [] }])]).get(60)!;
    expect(findParagraphLineHits(empty, query("chapter")).revealed).toEqual([]);
  });

  it("finds a paragraph by a line that says nearly the same, with the line as Similar - the same judge as As-is", () => {
    const similar = buildDoc(61, "tobe", "SOP-QA-0361", [{ id: 11, level: 2, label: "6.1", title: "Deviations", lines: [110, 7] }], { 110: "6.1 Deviations", 7: "Wipe it using ethanol 70%." });
    const index = buildParagraphIndex([similar]);
    const asked = query("wipe with 70% ethanol");

    expect(findParagraphHits(listParagraphInfos([similar], index), asked).get(11)).toBe("similar");
    expect([...findParagraphLineHits(index.get(11)!, asked).hits]).toEqual([[7, "similar"]]);
  });

  it("keeps one answer per paragraph text and query", () => {
    const asked = query("door");

    expect(findParagraphLineHits(INDEX.get(11)!, asked)).toBe(findParagraphLineHits(INDEX.get(11)!, asked));
  });
});

describe("findNextUnassigned", () => {
  const sent = states(state(101, "unassigned"), state(102, "assigned"), state(103, "unassigned"), state(201, "unassigned"));

  it("takes the next unassigned paragraph after the cursor, into the next document, without wrapping", () => {
    expect(findNextUnassigned(ORDER, sent, 101, new Set())).toBe(103);
    expect(findNextUnassigned(ORDER, sent, 103, new Set())).toBe(201);
    expect(findNextUnassigned(ORDER, sent, 201, new Set())).toBeNull();
    expect(findNextUnassigned(ORDER, sent, null, new Set())).toBe(101);
  });

  it("skips what was just sent - the last state received still says unassigned", () => {
    // 착수 결정 K2: 다음 미배정은 마지막으로 받은 상태로 고르고 방금 보낸 것은 건너뛴다
    expect(findNextUnassigned(ORDER, sent, 101, new Set([103]))).toBe(201);
    expect(findNextUnassigned(ORDER, sent, 101, new Set([103, 201]))).toBeNull();
  });

  it("does not stop on partial, split or empty paragraphs", () => {
    const mixed = states(state(101, "partial"), state(102, "split"), state(103, "empty"), state(201, "unassigned"));

    expect(findNextUnassigned(ORDER, mixed, null, new Set())).toBe(201);
  });

  it("does not stop on a hidden paragraph", () => {
    const hidden = states({ ...state(101, "unassigned"), hidden: true }, state(102, "unassigned"));

    expect(findNextUnassigned(ORDER, hidden, null, new Set())).toBe(102);
  });

  it("goes on after a paragraph that just left a filtered order instead of starting over at the top", () => {
    // Unassigned 거름에서 102를 보냈고 응답이 먼저 와 거른 차례에서 102가 빠졌다 - 맨 위 101로 돌아가지 않고 102 뒤의 103으로(사용자 보고 2026-12-14)
    const filtered = [101, 103, 201];
    const open = states(state(101, "unassigned"), state(102, "assigned"), state(103, "unassigned"), state(201, "unassigned"));

    expect(findNextUnassigned(filtered, open, 102, new Set(), ORDER)).toBe(103);
    expect(findNextUnassigned([101], open, 102, new Set(), ORDER)).toBeNull();
    // 전체 차례에도 없는 문단(조작으로 지워짐)은 처음부터
    expect(findNextUnassigned(filtered, open, 999, new Set(), ORDER)).toBe(101);
  });
});

describe("paragraph labels", () => {
  it("joins a step with its chapter and leaves the rest as labelled", () => {
    expect(formatParagraphLabel(2, INDEX)).toBe("Chapter 2 › 2.1");
    expect(formatParagraphLabel(1, INDEX)).toBe("Chapter 2");
    expect(formatParagraphLabel(12, INDEX)).toBe("6.1.2");
    expect(formatParagraphLabelWithDoc(2, INDEX)).toBe("WI-QA-0201 › Chapter 2 › 2.1");
    expect(formatParagraphLabel(999, INDEX)).toBe("#999");
    // 줄 앞 글자 문단(A)은 품은 단계의 라벨과 잇는다 - Send 탭 · 칩이 `A` 하나만 보이지 않게
    expect(formatParagraphLabel(3, INDEX)).toBe("Chapter 2 › 2.1 › A");
    expect(formatParagraphLabelWithDoc(3, INDEX)).toBe("WI-QA-0201 › Chapter 2 › 2.1 › A");
  });
});

describe("readFindLineSeed", () => {
  const base = ASIS_INDEX.get(102)!;
  const info: ParagraphInfo = { ...base, lines: base.lines.map((item) => (item.id === 1002 ? { ...item, number: "7.4.2" } : item)) };

  it("reads the focused picked line's text, else the first picked line, and nothing when no line is picked", () => {
    expect(readFindLineSeed(info, [1003, 1002], 1002)).toBe("Zero the balance.");
    expect(readFindLineSeed(info, [1003, 1002], null)).toBe("Wait until stable.");
    expect(readFindLineSeed(info, [1003, 1002], 1004)).toBe("Wait until stable.");
    expect(readFindLineSeed(info, [], 1002)).toBeNull();
    expect(readFindLineSeed(undefined, [1002], null)).toBeNull();
  });

  it("keeps a long line whole", () => {
    const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
    expect(readFindLineSeed(buildInfo([[5000, long]]), [5000], null)).toBe(long);
  });
});

describe("readFindRowSeed", () => {
  it("reads the To-be paragraph's title when one is the last picked row, else the As-is cursor paragraph's title, else nothing", () => {
    const asis = ASIS_INDEX.get(201);

    expect(readFindRowSeed(INDEX.get(2), asis)).toBe("Record");
    expect(readFindRowSeed(INDEX.get(4), undefined)).toBe("Cleanup");
    expect(readFindRowSeed(undefined, asis)).toBe("Report any deviation");
    expect(readFindRowSeed(undefined, undefined)).toBeNull();
  });

  it("falls back to the number when there is no title", () => {
    const untitled = (label: string) => buildParagraphIndex([makeDocument(70, "tobe", "WI-QA-0270", [{ id: 70, level: 1, label, title: "" }])]).get(70);

    expect(readFindRowSeed(untitled("Chapter 9"), undefined)).toBe("Chapter 9");
    expect(readFindRowSeed(undefined, untitled("8.1"))).toBe("8.1");
  });
});

describe("chips", () => {
  it("draws no chip for an unassigned paragraph, and an empty Justification or Change summary is a dot in the state chip (D7 · D8, 2026-12-11)", () => {
    const tones = (...args: Parameters<typeof buildParagraphChips>) => buildParagraphChips(...args).map((chip) => chip.tone);
    const NONE: readonly TodoTone[] = [];

    expect(tones(state(1, "unassigned"), undefined, INDEX, NONE)).toEqual([]);
    expect(tones(undefined, undefined, INDEX, NONE)).toEqual([]);
    // 할 일은 칩 따로가 아니라 상태 칩 안의 점 - 보낸 곳이 늘 보인다
    const sent = buildParagraphChips(state(1, "assigned", [target(2, "paragraph")]), undefined, INDEX, ["noSummary", "noJustification"]);
    expect(sent.map((chip) => [chip.tone, chip.todos])).toEqual([["node", ["noSummary", "noJustification"]]]);
    expect(buildParagraphChips(state(1, "split", [target(2, "paragraph")]), undefined, INDEX, ["noJustification"]).map((chip) => [chip.tone, chip.todos])).toEqual([["split", ["noJustification"]]]);
    expect(buildParagraphChips(state(1, "assigned", [target(2, "paragraph")]), undefined, INDEX, NONE)[0].todos).toBeUndefined();
    expect(tones(state(1, "assigned", [target(null, "paragraph", "deleted")]), undefined, INDEX, NONE)).toEqual(["deleted"]);
    // 상태 칩이 없으면(그럴 일은 드물다) 할 일을 칩으로 남긴다 - 알림을 잃지 않게
    expect(tones(state(1, "unassigned"), undefined, INDEX, ["noJustification"])).toEqual(["noJustification"]);
    // 보낸 것은 응답 전에도 먼저 보인다 - 미배정 문단에 보낸 칩
    expect(tones(state(1, "unassigned"), { mode: "set", targets: [{ kind: "paragraph", id: 2 }] }, INDEX, NONE)).toEqual(["node"]);
  });

  it("puts Target removed first with who removed which document, and drops it once the person sends again (D25)", () => {
    const removal = { document_name: "WI-QA-0202", at: "2026-12-04T09:00:00+09:00", actor: "qa.member" };
    const removed: ParagraphState = { ...state(1, "unassigned"), target_removed: removal };
    const partial: ParagraphState = { ...state(1, "partial"), target_removed: removal };

    expect(buildParagraphChips(removed, undefined, INDEX, [])).toEqual([{ tone: "targetRemoved", label: "", more: 0, inherited: null, isPending: false, removal }]);
    expect(buildParagraphChips(partial, undefined, INDEX, ["noJustification"]).map((chip) => chip.tone)).toEqual(["targetRemoved", "partial"]);
    // 서버가 까닭을 보내지 않으면 칩도 없다 - 화면이 셈하지 않는다
    expect(buildParagraphChips({ ...state(1, "unassigned"), target_removed: null }, undefined, INDEX, [])).toEqual([]);
    // 새로 보낸 것은 응답 전에도 먼저 보이고 까닭은 내린다 - 지우기(clear)는 서버 답을 기다린다
    expect(buildParagraphChips(removed, { mode: "set", targets: [{ kind: "paragraph", id: 2 }] }, INDEX, []).map((chip) => chip.tone)).toEqual(["node"]);
    expect(buildParagraphChips(removed, { mode: "clear", targets: [] }, INDEX, []).map((chip) => chip.tone)).toEqual(["targetRemoved"]);
  });

  it("orders every mark broken › state › to-do (user decision 2026-12-11)", () => {
    const chip = (tone: Parameters<typeof sortChips>[0][number]["tone"]) => ({ tone, label: "", more: 0, inherited: null, isPending: false });

    expect(sortChips(["noJustification", "node", "split", "targetRemoved", "deleted"].map((tone) => chip(tone as never))).map((item) => item.tone)).toEqual(["targetRemoved", "node", "split", "deleted", "noJustification"]);
  });

  it("asks for a justification only for the paragraph's own rows the server marked no_justification, and lists each paragraph's empty fields", () => {
    const paragraphs = [
      state(1, "assigned", [target(2, "paragraph")], null, 1, [makeCard(11)]),
      state(2, "assigned", [target(2, "paragraph")], null, 1, [makeCard(12, { justification: "Moved the note." })]),
      state(3, "assigned", [target(2, "paragraph")], null, 1, [makeCard(13, { state: "same" })]),
      // 문서째 보낸 카드는 그 문단의 것이 아니다(거름 No justification과 같다)
      state(4, "assigned", [target(2, "document")], null, 1, [makeCard(14, { editable: false })]),
    ];

    expect(paragraphs.map((item) => listCardTodos(item.cards[0]))).toEqual([["noSummary", "noJustification"], ["noSummary"], [], []]);
    expect([...listParagraphTodos(paragraphs)]).toEqual([
      [1, ["noSummary", "noJustification"]],
      [2, ["noSummary"]],
    ]);
  });

  it("draws the state the server sent", () => {
    expect(buildParagraphChip(undefined, undefined, INDEX).tone).toBe("unassigned");
    expect(buildParagraphChip(state(1, "unassigned"), undefined, INDEX).tone).toBe("unassigned");
    expect(buildParagraphChip(state(1, "split", [target(2, "paragraph")]), undefined, INDEX).tone).toBe("split");
    expect(buildParagraphChip(state(1, "partial"), undefined, INDEX).tone).toBe("partial");
    expect(buildParagraphChip(state(1, "empty"), undefined, INDEX).tone).toBe("empty");
    expect(buildParagraphChip(state(1, "assigned", [target(2, "paragraph")]), undefined, INDEX)).toEqual({ tone: "node", label: "Chapter 2 › 2.1", more: 0, inherited: null, isPending: false });
    expect(buildParagraphChip(state(1, "assigned", [target(null, "paragraph", "deleted")]), undefined, INDEX).tone).toBe("deleted");
  });

  it("shortens to the first label and +n for several targets", () => {
    // N9-AC5: → 2.1 +1
    const chip = buildParagraphChip(state(1, "assigned", [target(2, "paragraph"), target(12, "paragraph")]), undefined, INDEX);

    expect([chip.label, chip.more]).toEqual(["2.1", 1]);
  });

  it("marks what a paragraph inherits from its document as inherited", () => {
    // N9-AC2
    expect(buildParagraphChip(state(1, "assigned", [target(1, "document")]), undefined, INDEX)).toMatchObject({ label: "Chapter 2", inherited: "document" });
    expect(buildParagraphChip(state(1, "assigned", [target(2, "paragraph")]), undefined, INDEX).inherited).toBeNull();
  });

  it("shows the picked target before the answer comes, and the old chip dimmed while a clear waits", () => {
    const before = state(1, "assigned", [target(1, "document")]);

    expect(buildParagraphChip(before, { mode: "set", targets: [{ kind: "paragraph", id: 2 }] }, INDEX)).toEqual({ tone: "node", label: "Chapter 2 › 2.1", more: 0, inherited: null, isPending: true });
    expect(buildParagraphChip(state(1, "unassigned"), { mode: "set", targets: [{ kind: "deleted" }] }, INDEX)).toMatchObject({ tone: "deleted", isPending: true });
    // 또 보내기: 자기 행 뒤에 붙는다 - 물려받은 것은 자기 행이 아니다
    expect(buildParagraphChip(state(1, "assigned", [target(2, "paragraph")]), { mode: "add", targets: [{ kind: "paragraph", id: 12 }] }, INDEX)).toMatchObject({ label: "2.1", more: 1, isPending: true });
    expect(buildParagraphChip(before, { mode: "add", targets: [{ kind: "paragraph", id: 12 }] }, INDEX)).toMatchObject({ label: "6.1.2", more: 0, isPending: true });
    expect(buildParagraphChip(before, { mode: "clear", targets: [] }, INDEX)).toMatchObject({ label: "Chapter 2", inherited: "document", isPending: true });
  });

  it("gives each line the targets the server resolved for it", () => {
    // N9-AC3: 문단에서 물려받은 줄은 흐린 칩, 따로 보낸 줄은 자기 칩
    const split = state(1, "split", [target(2, "paragraph")], { 1002: [target(2, "paragraph")], 1003: [target(4, "line")] });

    expect(buildLineChip(split, 1002, undefined, INDEX)).toMatchObject({ label: "Chapter 2 › 2.1", inherited: "paragraph" });
    expect(buildLineChip(split, 1003, undefined, INDEX)).toMatchObject({ label: "Chapter 3", inherited: null });
    // 줄마다의 풀이가 없으면 모든 내용 줄이 문단 머리와 같다
    expect(buildLineChip(state(1, "assigned", [target(1, "document")]), 1002, undefined, INDEX)).toMatchObject({ label: "Chapter 2", inherited: "document" });
    expect(buildLineChip(state(1, "unassigned"), 1002, undefined, INDEX)).toBeNull();
    expect(buildLineChip(state(1, "unassigned"), 1002, { mode: "set", targets: [{ kind: "deleted" }] }, INDEX)).toMatchObject({ tone: "deleted", isPending: true });
  });

  it("shows a document chip only when the document itself was sent", () => {
    expect(buildDocumentChip([], undefined, INDEX)).toBeNull();
    expect(buildDocumentChip([target(1, "document")], undefined, INDEX)).toMatchObject({ label: "Chapter 2", isPending: false });
    expect(buildDocumentChip([], { mode: "set", targets: [{ kind: "paragraph", id: 4 }] }, INDEX)).toMatchObject({ label: "Chapter 3", isPending: true });
  });
});

const row = (id: number, source_id: number, target_paragraph_id: number | null, position = 0, extra = ""): MappingRow => ({
  id, source_kind: "paragraph", source_id, target_kind: target_paragraph_id === null ? "deleted" : "paragraph", target_paragraph_id, position, justification_extra: extra,
  unchanged_override: null, origin: "human", updated_by: "qa.member", updated_at: "2026-12-04T09:00:00+09:00", unchanged: null,
});
const MAPPINGS: Mappings = {
  revision: 7,
  rows: [row(2, 101, 12, 1), row(1, 101, 2, 0), row(3, 103, null)],
  documents: [{ id: 1, targets: [] }, { id: 2, targets: [] }],
  paragraphs: [state(101, "assigned", [target(2, "paragraph", "paragraph", 1), target(12, "paragraph", "paragraph", 2)]), state(102, "unassigned"), state(103, "assigned", [target(null, "paragraph", "deleted", 3)]), state(201, "unassigned", [], null, 2)],
  progress: { paragraphs: 4, assigned: 2, split: 0, partial: 0, unassigned: 2 },
  axis_undecided_asis: 0,
  unnamed_icons: 0,
  coverage: { documents: [{ document_id: 5, received: 1, total: 3 }], marks: [] },
};

describe("mapping view", () => {
  it("indexes rows by source in position order and counts what the server sent", () => {
    const view = buildMappingView(MAPPINGS);

    expect(view.rowsBySource.get("paragraph:101")?.map((item) => item.id)).toEqual([1, 2]);
    expect(countProgress(view.paragraphs.values())).toEqual(MAPPINGS.progress);
    expect([...countDocumentProgress(view.paragraphs.values())]).toEqual([[1, { assigned: 2, paragraphs: 3 }], [2, { assigned: 0, paragraphs: 1 }]]);
    expect([...countSourcesByTarget(view.paragraphs.values())]).toEqual([[2, 1], [12, 1]]);
  });

  it("leaves empty and hidden paragraphs out of the progress counts", () => {
    const list = [state(1, "assigned"), { ...state(2, "unassigned"), hidden: true }, state(3, "empty"), state(4, "unassigned", [], null, 2)];

    expect(countProgress(list)).toEqual({ paragraphs: 2, assigned: 1, split: 0, partial: 0, unassigned: 1 });
    expect([...countDocumentProgress(list)]).toEqual([[1, { assigned: 1, paragraphs: 1 }], [2, { assigned: 0, paragraphs: 1 }]]);
  });

  it("counts a paragraph once per To-be paragraph however many of its lines go there, and skips empty paragraphs", () => {
    const counted = countSourcesByTarget([
      state(1, "split", [target(2, "paragraph")], { 1: [target(2, "paragraph")], 2: [target(2, "paragraph")], 3: [target(4, "line")] }),
      state(2, "assigned", [target(2, "document")]),
      state(3, "empty", [target(2, "document")]),
    ]);

    expect([...counted]).toEqual([[2, 2], [4, 1]]);
  });

  it("applies a write: changed rows, deleted rows and only the paragraphs the server resolved again", () => {
    const view = buildMappingView(MAPPINGS);

    const next = applyMappingWrite(view, {
      revision: 8, changed: true, rows_changed: [row(4, 102, 4)], rows_deleted: [2], unchanged: {}, marks_removed: 0,
      coverage: { documents: [{ document_id: 5, received: 2, total: 3 }], marks: [{ paragraph_id: 12, mark: "no_row" }] },
      documents: [{ id: 2, targets: [target(1, "document", "paragraph", 9)] }],
      paragraphs: [state(102, "assigned", [target(4, "paragraph", "paragraph", 4)]), state(101, "assigned", [target(2, "paragraph", "paragraph", 1)])],
    });

    expect([...next.rows.keys()].sort()).toEqual([1, 3, 4]);
    expect(next.rowsBySource.get("paragraph:101")?.map((item) => item.id)).toEqual([1]);
    expect(next.paragraphs.get(102)?.state).toBe("assigned");
    expect(next.paragraphs.get(103)).toBe(view.paragraphs.get(103)); // 닿지 않은 문단은 그대로
    expect(next.documents.get(2)?.[0].mapping_id).toBe(9);
    expect(countProgress(next.paragraphs.values())).toMatchObject({ assigned: 3, unassigned: 1 });
    expect(view.rows.size).toBe(3); // 앞 상태는 바꾸지 않는다
    expect([view.coverage.documents.get(5), next.coverage.documents.get(5)]).toEqual([{ received: 1, total: 3 }, { received: 2, total: 3 }]);
    expect([view.coverage.marks.get(12), next.coverage.marks.get(12)]).toEqual([undefined, "no_row"]);
    expect([view.revision, next.revision]).toEqual([7, 8]); // 추천을 다시 묻는 열쇠
  });
});

describe("commands", () => {
  const sources = [{ kind: "paragraph" as const, id: 101 }, { kind: "paragraph" as const, id: 102 }];

  it("builds one save for several sources", () => {
    const command = buildSendCommand({ sources, targets: [{ kind: "deleted" }], mode: "set", justificationExtra: "  ", origin: "human" });

    expect(command).toEqual({
      type: "save", sources, pick: { mode: "set", targets: [{ kind: "deleted" }] },
      ops: [{ op: "set", sources, targets: [{ kind: "deleted" }], origin: "human" }],
    });
  });

  it("carries a typed justification and the origin of a recommendation", () => {
    const command = buildSendCommand({ sources: sources.slice(0, 1), targets: [{ kind: "paragraph", id: 2 }], mode: "add", justificationExtra: " Moved to the WI. ", origin: "recommended" });

    expect(command.type === "save" && command.ops[0]).toEqual({ op: "add", sources: sources.slice(0, 1), targets: [{ kind: "paragraph", id: 2 }], origin: "recommended", justification_extra: "Moved to the WI." });
  });

  it("lists what queued commands picked, the last one winning, and the paragraphs they sent", () => {
    const commands: AssignCommand[] = [
      buildSendCommand({ sources, targets: [{ kind: "paragraph", id: 2 }], mode: "set", justificationExtra: "", origin: "human" }),
      { type: "undo" },
      buildSendCommand({ sources: [{ kind: "paragraph", id: 102 }, { kind: "line", id: 1003 }], targets: [{ kind: "deleted" }], mode: "set", justificationExtra: "", origin: "human" }),
    ];

    const pending = listPendingPicks(commands);

    expect(pending.get("paragraph:101")?.targets).toEqual([{ kind: "paragraph", id: 2 }]);
    expect(pending.get("paragraph:102")?.targets).toEqual([{ kind: "deleted" }]);
    expect(pending.get("line:1003")?.mode).toBe("set");
    expect([...listPendingParagraphIds(commands)]).toEqual([101, 102]);
  });

  it("shows a queued Batch send as each paragraph's own To-be paragraph and skips those paragraphs too", () => {
    const split = (id: number, lineIds: number[] = []) => ({ target_paragraph_id: id, target_document_id: 1, target_label: "", target_title: "", n_lines: 1, line_ids: lineIds, reason_line_ids: [] });
    const params = { hit: 80, min_chars: 15, meaning: "normal" as const };
    const command = buildExactSendCommand([
      { paragraph_id: 201, target_paragraph_id: 7, split: [], places: [split(7)] },
      { paragraph_id: 202, target_paragraph_id: 8, split: [], places: [split(8, [81, 82]), split(11)] },
      { paragraph_id: 203, target_paragraph_id: 9, split: [split(9), split(10, [101])], places: [] },
    ], params);

    const pending = listPendingPicks([command]);

    expect(command).toEqual({
      type: "exact_send",
      params,
      items: [
        { paragraph_id: 201, target_paragraph_id: 7, split_target_ids: [], place_ids: [7], line_target_ids: [] },
        // 긴 섹션으로 좁힌 줄은 갈 곳 차례로 이어 싣는다(줄 추천 Q7 A - 서버가 다시 판정한 줄과 대조)
        { paragraph_id: 202, target_paragraph_id: 8, split_target_ids: [], place_ids: [8, 11], line_target_ids: [81, 82] },
        { paragraph_id: 203, target_paragraph_id: 9, split_target_ids: [9, 10], place_ids: [], line_target_ids: [101] },
      ],
    });
    expect(pending.get("paragraph:201")).toEqual({ mode: "set", targets: [{ kind: "paragraph", id: 7 }] });
    expect(pending.get("paragraph:202")?.targets).toEqual([{ kind: "paragraph", id: 8 }, { kind: "paragraph", id: 11 }]);  // 여러 곳 - 모든 곳
    expect(pending.get("paragraph:203")?.targets).toEqual([{ kind: "paragraph", id: 9 }, { kind: "paragraph", id: 10 }]);  // 줄 단위 - 갈 곳 모두
    expect([...listPendingParagraphIds([command])]).toEqual([201, 202, 203]);
    // 줄 단위는 답을 기다리는 동안에도 Split - 갈 곳 목록(→ 9 +1)으로 보이면 문단째 여러 곳에 보낸 것처럼 읽힌다(v2.5.x 검토 N7)
    expect(buildParagraphChip(undefined, pending.get("paragraph:203"), INDEX)).toMatchObject({ tone: "split", isPending: true });
    expect(buildParagraphChip(undefined, pending.get("paragraph:201"), INDEX).tone).not.toBe("split");
  });
});

describe("readStartView", () => {
  const start = (paragraph: string | null, doc: string | null = null, tobe: string | null = null) => readStartView({ paragraph, doc, tobe }, DOCS, [WI, SOP]);

  it("picks the paragraph named in ?paragraph= when this screen has it", () => {
    expect(start("102")).toEqual({ pick: pickParagraph(102), scrollTo: { selector: '[data-testid="assign-para-102"]', block: "nearest" }, tobeDocumentId: null, tobeParagraphId: null });
    expect(start("999").pick).toEqual(EMPTY_PICK);
    expect(start("1e2").pick).toEqual(EMPTY_PICK);
    expect(start(null)).toEqual({ pick: EMPTY_PICK, scrollTo: null, tobeDocumentId: null, tobeParagraphId: null });
  });

  it("opens an As-is document from ?doc= on its first paragraph, its head at the top of the left column", () => {
    expect(start(null, "2")).toEqual({ pick: pickParagraph(201), scrollTo: { selector: '[data-testid="assign-doc-2"]', block: "start" }, tobeDocumentId: null, tobeParagraphId: null });
    expect(start(null, "1").pick).toEqual(pickParagraph(101));
  });

  it("skips a hidden first paragraph when it opens a document", () => {
    const hiddenFirst = { ...DOCS[0], paragraphs: DOCS[0].paragraphs.map((paragraph) => (paragraph.id === 101 ? { ...paragraph, hidden: true } : paragraph)) };

    expect(readStartView({ paragraph: null, doc: "1", tobe: null }, [hiddenFirst], []).pick).toEqual(pickParagraph(102));
  });

  it("opens a To-be document from ?doc= in the right tree and picks nothing", () => {
    expect(start(null, "51")).toEqual({ pick: EMPTY_PICK, scrollTo: { selector: '[data-testid="assign-doc-51"]', block: "start" }, tobeDocumentId: 51, tobeParagraphId: null });
  });

  it("opens the To-be paragraph of a row without As-is from ?tobe=, after the other two", () => {
    expect(start(null, null, "11")).toEqual({ pick: EMPTY_PICK, scrollTo: null, tobeDocumentId: null, tobeParagraphId: 11 });
    expect(start("102", null, "11")).toEqual(start("102"));
    expect(start(null, null, "999")).toEqual(start(null)); // 이 화면에 없는 문단
    expect(start(null, null, "102")).toEqual(start(null)); // As-is 문단
  });

  it("lets ?paragraph= win over ?doc= and ignores a document this screen does not have", () => {
    expect(start("102", "51")).toEqual(start("102"));
    expect(start("999", "2").pick).toEqual(pickParagraph(201)); // 없는 문단이면 문서로
    expect(start(null, "999")).toEqual(start(null));
    expect(start(null, "x2")).toEqual(start(null));
    // 문단이 없는 As-is 문서는 왼쪽 나무에 머리가 없다 - 고르지도 굴리지도 않는다
    expect(readStartView({ paragraph: null, doc: "3", tobe: null }, [...DOCS, { ...DOCS[1], id: 3, paragraphs: [], lines: [] }], [])).toEqual(start(null));
  });
});

describe("readOriginalPick", () => {
  it("shows the cursor paragraph's document and paints every line of the paragraph", () => {
    expect(readOriginalPick(pickParagraph(102), ASIS_INDEX)).toEqual({ document: DOCS[0], lineIds: [1002, 1003] });
  });

  it("paints only the picked lines when lines are picked", () => {
    expect(readOriginalPick(pickLines(102, [1003]), ASIS_INDEX)).toEqual({ document: DOCS[0], lineIds: [1003] });
  });

  it("puts the cursor paragraph first among several paragraphs and leaves out paragraphs of other documents", () => {
    // Shift로 101부터 201까지 넓혔다 - 커서는 다른 문서의 201이다
    const wide = { cursor: 201, anchor: 101, paragraphs: [101, 102, 103, 201], titles: [101, 102, 103, 201], lines: [], lineAnchor: null };
    expect(readOriginalPick(wide, ASIS_INDEX)).toEqual({ document: DOCS[1], lineIds: [2001] });
    const back = { cursor: 101, anchor: 103, paragraphs: [101, 102, 103], titles: [101, 102, 103], lines: [], lineAnchor: null };
    expect(readOriginalPick({ ...back, cursor: 103, anchor: 101 }, ASIS_INDEX)?.lineIds).toEqual([1004, 1001, 1002, 1003]);
  });

  it("has nothing to show without a cursor or for a paragraph this screen lost", () => {
    expect(readOriginalPick(EMPTY_PICK, ASIS_INDEX)).toBeNull();
    expect(readOriginalPick(pickParagraph(999), ASIS_INDEX)).toBeNull();
  });
});

describe("section suggestions", () => {
  it("asks for the hundred paragraphs around the first picked paragraph", () => {
    const order = Array.from({ length: 250 }, (_, index) => index + 1);

    expect(pickRecommendPage(order, null)).toEqual([]);
    expect(pickRecommendPage(order, 1)).toEqual(order.slice(0, 100));
    expect(pickRecommendPage(order, 100)).toEqual(order.slice(0, 100));
    expect(pickRecommendPage(order, 101)).toEqual(order.slice(100, 200));
    expect(pickRecommendPage(order, 250)).toEqual(order.slice(200));
    expect(pickRecommendPage(order, 999)).toEqual([999]); // 거름에 가린 문단이어도 그 문단은 묻는다
  });

  it("Also uses only a To-be paragraph picked for the current pick", () => {
    const picked = { ...EMPTY_PICK, cursor: 101, anchor: 101, paragraphs: [101] };
    const moved = { ...EMPTY_PICK, cursor: 103, anchor: 103, paragraphs: [103] };
    expect(pickAlsoTarget(3, isPickedForSubject(picked, 101))).toEqual({ paragraphId: 3, origin: "human" });
    expect(pickAlsoTarget(3, isPickedForSubject(moved, 101))).toBeNull();
    expect(pickAlsoTarget(null, true)).toBeNull();
  });

  it("sends Enter to the To-be paragraph picked for this pick, else the first suggestion, else the one picked before", () => {
    const candidates = [{ paragraph_id: 7, basis: ["text" as const] }, { paragraph_id: 8, basis: ["text" as const] }];
    const send = (pickedTargetId: number | null, pickedForSubject: boolean, isLoading = false, list = candidates) => pickAssignTarget({ candidates: list, isLoading, pickedTargetId, pickedForSubject });

    expect(send(3, true)).toEqual({ paragraphId: 3, origin: "human" });
    expect(send(3, false)).toEqual({ paragraphId: 7, origin: "recommended" });
    expect(send(null, false)).toEqual({ paragraphId: 7, origin: "recommended" });
    expect(send(3, false, false, [])).toEqual({ paragraphId: 3, origin: "human" });
    expect(send(null, false, false, [])).toBeNull();
    // 다시 받는 중에는 낡은 첫 추천으로 보내지 않는다 - 지금 고름에서 나무로 고른 문단만
    expect(send(null, false, true)).toBeNull();
    expect(send(3, false, true)).toBeNull();
    expect(send(3, true, true)).toEqual({ paragraphId: 3, origin: "human" });
  });

  it("picks the Enter target - the pointed card first, then pickAssignTarget, only the tree pick while the AI rank waits (P4), nothing for a pointed card being reloaded", () => {
    const candidates = [{ paragraph_id: 7, basis: ["text" as const] }, { paragraph_id: 8, basis: ["ai" as const] }];
    const enter = (extra: Partial<Parameters<typeof pickEnterTarget>[0]> = {}) =>
      pickEnterTarget({ candidates, isLoading: false, pickedTargetId: 3, pickedForSubject: true, pointed: undefined, isAiWaiting: false, ...extra });

    expect(enter()).toEqual({ paragraphId: 3, origin: "human" });
    expect(enter({ pointed: candidates[1] })).toEqual({ paragraphId: 8, origin: "ai" });
    expect(enter({ pickedForSubject: false })).toEqual({ paragraphId: 7, origin: "recommended" });
    // AI 순위를 기다리는 동안 - 지금 고름에서 나무로 고른 문단만, 추천 · 가리킨 카드로는 보내지 않는다
    expect(enter({ isAiWaiting: true })).toEqual({ paragraphId: 3, origin: "human" });
    expect(enter({ pointed: candidates[1], isAiWaiting: true })).toEqual({ paragraphId: 3, origin: "human" });
    expect(enter({ isAiWaiting: true, pickedForSubject: false })).toBeNull();
    expect(enter({ isAiWaiting: true, pickedTargetId: null })).toBeNull();
    expect(enter({ pointed: candidates[1], isLoading: true })).toBeNull();
  });

  it("treats a tree pick the To-be find hides as no pick - Enter falls back as if nothing was picked, and the pick comes back when the find is cleared", () => {
    const candidates = [{ paragraph_id: 7, basis: ["text" as const] }];
    const found = new Set([7, 8]);
    const enter = (pickedTargetId: number | null) => pickEnterTarget({ candidates, isLoading: false, pickedTargetId, pickedForSubject: true, pointed: undefined, isAiWaiting: false });

    expect(readFoundPick(3, null, false)).toBe(3);
    expect(readFoundPick(8, found, false)).toBe(8);
    expect(readFoundPick(3, found, false)).toBeNull();
    expect(readFoundPick(null, found, false)).toBeNull();
    // 찾는 동안 걸러 보이는 나무에서 누른 고름(위 문단 · 펼친 "⋯ n hidden")은 그 찾기가 숨긴 것이 아니다
    expect(readFoundPick(3, found, true)).toBe(3);
    expect(enter(readFoundPick(3, found, false))).toEqual({ paragraphId: 7, origin: "recommended" });
    expect(pickEnterTarget({ candidates: [], isLoading: false, pickedTargetId: readFoundPick(3, found, false), pickedForSubject: true, pointed: undefined, isAiWaiting: true })).toBeNull();
    expect(enter(readFoundPick(3, null, false))).toEqual({ paragraphId: 3, origin: "human" });
  });

  it("names the origin by the basis: ai when the AI ranked it, recommended otherwise (N12-R8)", () => {
    const ai = { paragraph_id: 9, basis: ["ai" as const, "text" as const] };

    expect(getCandidateOrigin(ai)).toBe("ai");
    expect(getCandidateOrigin({ paragraph_id: 7, basis: ["text", "prev"] })).toBe("recommended");
    expect(pickAssignTarget({ candidates: [ai], isLoading: false, pickedTargetId: null, pickedForSubject: false })).toEqual({ paragraphId: 9, origin: "ai" });
  });

  it("draws the AI ranking when it arrives, except for a paragraph the person already sent (N12-R11)", () => {
    const text = [{ paragraph_id: 1, basis: ["text" as const] }, { paragraph_id: 2, basis: ["text" as const] }];
    const merged = [{ paragraph_id: 2, basis: ["ai" as const, "text" as const] }, { paragraph_id: 1, basis: ["text" as const] }];
    const shown = new Map([[101, text], [102, text]]);
    const incoming = new Map([[101, merged], [102, merged], [103, merged]]);

    const next = keepShownCandidates(shown, incoming, (paragraphId) => paragraphId === 102);

    expect(next.get(101)).toBe(merged); // 아직 보내지 않은 문단 - AI 먼저로 바뀐다
    expect(next.get(102)).toBe(text); // 보낸 문단 - 앞에 보인 후보 그대로
    expect(next.get(103)).toBe(merged); // 처음 받는 문단은 그대로 그린다
    // 글자 겹침끼리의 바뀜(앞 문단 가산 등)은 보낸 문단이어도 새 답을 그린다 - 막는 것은 AI가 막 도착한 때뿐이다
    const reordered = [...text].reverse();
    expect(keepShownCandidates(shown, new Map([[102, reordered]]), () => true).get(102)).toBe(reordered);
  });

  it("keeps a tree pick with the pick after Shift widens it and moves the cursor", () => {
    const picked = { ...EMPTY_PICK, cursor: 101, anchor: 101, paragraphs: [101] };
    const widened = { ...picked, cursor: 102, paragraphs: [101, 102] };

    expect(isPickedForSubject(picked, 101)).toBe(true);
    expect(isPickedForSubject(widened, 101)).toBe(true);
    expect(isPickedForSubject({ ...EMPTY_PICK, cursor: 103, anchor: 103, paragraphs: [103] }, 101)).toBe(false);
    expect(isPickedForSubject(picked, null)).toBe(false);
  });

  it("hands the tree pick to the Preview when no As-is is picked, but not when another paragraph is", () => {
    const picked = { ...EMPTY_PICK, cursor: 101, anchor: 101, paragraphs: [101] };
    const other = { ...EMPTY_PICK, cursor: 103, anchor: 103, paragraphs: [103] };

    expect(readPreviewPickedTargetId(EMPTY_PICK, null, 7)).toBe(7); // As-is 없는 문단 - Preview는 짚되
    expect(isPickedForSubject(EMPTY_PICK, null)).toBe(false); // 보내기는 막힌 채(pickEnterTarget이 읽는 값)
    expect(readPreviewPickedTargetId(picked, 101, 7)).toBe(7);
    expect(readPreviewPickedTargetId(other, 101, 7)).toBeNull();
    expect(readPreviewPickedTargetId(EMPTY_PICK, null, null)).toBeNull();
  });
});

// --- 바뀌지 않음 (N10) ---

// 서버가 보낸 행을 흉내 낸다 - no_justification은 바뀐 행인데 사유가 빈 것(서버 판정 is_changed_without_justification)
const judged = (id: number, unchanged: Omit<Unchanged, "no_justification"> | null, justification = ""): MappingRow => ({
  ...row(id, 101, 2),
  justification_extra: justification,
  unchanged_override: unchanged?.override ?? null,
  unchanged: unchanged && { ...unchanged, no_justification: unchanged.state === "changed" && justification === "" },
});

/** 라벨만 있는 As-is 문단들(한 문서) - 거름 · 세기 시험용 */
const plainInfos = (ids: number[], extra: (id: number) => Partial<ParagraphSpec["extra"]> = () => ({})): ParagraphInfo[] => {
  const document = makeDocument(1, "asis", "SOP-QA-0101", ids.map((id) => ({ id, level: 1, label: String(id), extra: extra(id) })));
  return listParagraphInfos([document], buildParagraphIndex([document]));
};

describe("unchanged chip and counts", () => {
  it("counts the changed cards once each, and the ones missing a Change summary or a justification", () => {
    const written = { text: "Wording.", segments: null, source: "manual" as const, style: "" as const, lang: "en" as const, by: "qa.member", at: "2026-12-04T09:00:00+09:00", stale: false };
    const list = [
      state(1, "assigned", [], null, 1, [makeCard(1, { state: "same" }), makeCard(2)]),
      state(2, "split", [], null, 1, [makeCard(3, { justification: "Wording." }), makeCard(4, { change_summary: written }), makeCard(5, { state: null })]),
    ];

    expect(countChangedCards(list)).toEqual({ changed: 3, noSummary: 2, noJustification: 2 });
  });

  it("filters the paragraphs whose cards changed, and those missing a Change summary or a justification", () => {
    const summary = { text: "Wording.", segments: null, source: "ai" as const, style: "brief" as const, lang: "en" as const, by: "qa.member", at: "2026-12-04T09:00:00+09:00", stale: false };
    const infos = plainInfos([101, 102, 103, 104, 105]);
    const sent = states(
      state(101, "assigned", [target(2, "paragraph")], null, 1, [makeCard(5)]),
      state(102, "assigned", [target(2, "paragraph")], null, 1, [makeCard(6, { justification: "Done." })]),
      state(103, "assigned", [target(2, "paragraph")], null, 1, [makeCard(7, { state: "same" })]),
      // 줄 하나만 바뀐 카드 - 문단의 카드 가운데 하나라도 걸리면 보인다
      state(104, "split", [target(2, "paragraph")], null, 1, [makeCard(8, { state: "same" }), makeCard(9, { change_summary: summary })]),
      // 문서째 보낸 카드 - 이 문단에서는 고칠 수 없어 거름에 걸리지 않는다
      state(105, "assigned", [target(2, "document")], null, 1, [makeCard(10, { editable: false })]),
    );
    const ids = (filter: "changed" | "textsToWrite") => findAsisMatches(infos, sent, filter, null).order;

    expect(ids("changed")).toEqual([101, 102, 104]);
    // 빈 글은 Change summary나 Justification 가운데 하나라도 빈 바뀐 카드(칩 안 주황 점과 같은 기준) - 102는 요약만, 104는 사유만 비었다
    expect(ids("textsToWrite")).toEqual([101, 102, 104]);
    // 칩 옆의 수는 그 거름이 보이는 문단 수다
    expect(countStateFilters(infos, sent)).toMatchObject({ all: 5, split: 1, changed: 3, textsToWrite: 3 });
  });

  it("counts for each filter chip the paragraphs that filter shows, leaving out paragraphs with no content", () => {
    const infos = plainInfos([101, 102, 103, 104, 105, 106]);
    const mixed = states(
      state(101, "unassigned"),
      state(102, "assigned", [target(2, "paragraph")]),
      state(103, "assigned", [target(null, "paragraph", "deleted")]),
      state(104, "split", [], { 1: [target(2, "line")], 2: [target(4, "line")] }),
      // 일부만 보낸 문단은 Unassigned와 Split 양쪽에서 보인다
      state(105, "partial", [], { 1: [target(2, "line")], 2: [] }),
      state(106, "empty"),
    );

    const counts = countStateFilters(infos, mixed);

    expect(counts).toEqual({ all: 5, unassigned: 2, recheck: 0, split: 2, deleted: 1, changed: 0, textsToWrite: 0, breaks: 0 });
    for (const filter of STATE_FILTERS) {
      if (filter !== "all") expect(counts[filter], filter).toBe(findAsisMatches(infos, mixed, filter, null).order.length);
    }
  });

  it("filters and counts the paragraphs the server marked with a number jump, even a paragraph with no content", () => {
    const labels: Record<number, string> = { 101: "15.0", 102: "1", 103: "4.1", 104: "2" };
    const document = makeDocument(1, "asis", "SOP-QA-0115", [101, 102, 103, 104].map((id) => ({ id, level: 1, label: labels[id], extra: { order_break: id === 102 || id === 104 } })));
    const infos = listParagraphInfos([document], buildParagraphIndex([document]));
    // 내용 줄이 없는 문단이어도 서버가 짚었으면 번호 튐 거름에 든다(상태 거름의 수에는 들지 않는다)
    const mixed = states(state(101, "unassigned"), state(102, "assigned", [target(2, "paragraph")]), state(103, "unassigned"), state(104, "empty"));

    const found = findAsisMatches(infos, mixed, "breaks", null);
    const counts = countStateFilters(infos, mixed);

    expect(found.order).toEqual([102, 104]);
    expect(counts.breaks).toBe(2);
    expect(counts.all).toBe(3);
    expect(HIDDEN_WHEN_EMPTY.has("breaks")).toBe(true);
    expect(findAsisMatches(infos, mixed, "breaks", parseSearchQuery("4.1")).order).toEqual([]); // 찾기와 함께 걸린다
  });

  it("puts the re-judged state of untouched rows into the view", () => {
    const view = buildMappingView({ ...MAPPINGS, rows: [judged(1, { state: "changed", matched: 1, total: 2, override: null })] });
    const after: Unchanged = { state: "same", matched: 1, total: 1, override: null, no_justification: false };

    const next = applyMappingWrite(view, { revision: 8, changed: true, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: { "1": after, "99": null }, coverage: { documents: [], marks: [] }, marks_removed: 0 });

    expect(next.rows.get(1)?.unchanged).toEqual(after);
    expect(next.rowsBySource.get("paragraph:101")?.[0].unchanged).toEqual(after);
    expect(next.rows.has(99)).toBe(false);
  });

  it("builds the replace command for a justification", () => {
    // 같은 글 · 앞뒤 공백은 서버가 본다(normalize_justification · ExtraText가 걷는다) - 친 글 그대로 보낸다
    expect(buildJustificationReplaceCommand("Old reason.", "  New reason. ")).toEqual({ type: "justification_replace", from: "Old reason.", to: "  New reason. " });
    expect(buildJustificationReplaceCommand("Old reason.", "Line one.\nLine two.")).toEqual({ type: "justification_replace", from: "Old reason.", to: "Line one.\nLine two." });
  });
});

describe("hasRevisionGap", () => {
  it("is true only when the response is 2 or more ahead of the known revision", () => {
    expect(hasRevisionGap(5, 6)).toBe(false);
    expect(hasRevisionGap(5, 5)).toBe(false);
    expect(hasRevisionGap(5, 7)).toBe(true);
    expect(hasRevisionGap(null, 9)).toBe(false);
  });
});

describe("readShownTargets", () => {
  const multi = { cursor: 3, anchor: 1, paragraphs: [1, 2, 3], titles: [1, 2, 3], lines: [], lineAnchor: null };

  it("is the picked To-be minus the ones not shown, and the cursor paragraph even when it is folded away", () => {
    expect(readShownTargets(multi, 3, [1, 2, 3, 4], readOwner)).toBe(multi);
    expect(readShownTargets(multi, 3, [1, 3], readOwner).titles).toEqual([1, 3]);
    expect(readShownTargets(multi, 3, [], readOwner).titles).toEqual([3]);
  });

  it("is nothing while a find hides the picked target", () => {
    expect(readShownTargets(multi, null, [1, 2, 3], readOwner)).toEqual(EMPTY_PICK);
  });
});

describe("canClearSource", () => {
  const target = (via: "document" | "paragraph" | "line"): ResolvedTarget => ({ kind: "paragraph", paragraph_id: 9, via, mapping_id: 1 });
  const state = (targets: ResolvedTarget[], lineTargets: Record<string, ResolvedTarget[]> | null = null): ParagraphState => ({ id: 1, document_id: 1, state: "assigned", hidden: false, targets, line_targets: lineTargets, cards: [] });

  it("turns Unassign on only for a source with its own rows or a send on its way", () => {
    expect(canClearSource({ kind: "paragraph", id: 1 }, state([target("paragraph")]), undefined, undefined)).toBe(true);
    // 물려받은 대상(문서째 보낸 것)뿐이면 풀 것이 없다
    expect(canClearSource({ kind: "paragraph", id: 1 }, state([target("document")]), undefined, undefined)).toBe(false);
    expect(canClearSource({ kind: "paragraph", id: 1 }, undefined, undefined, undefined)).toBe(false);
    expect(canClearSource({ kind: "line", id: 5 }, state([target("paragraph")], { 5: [target("line")], 6: [target("paragraph")] }), undefined, undefined)).toBe(true);
    expect(canClearSource({ kind: "line", id: 6 }, state([target("paragraph")], { 5: [target("line")], 6: [target("paragraph")] }), undefined, undefined)).toBe(false);
    expect(canClearSource({ kind: "document", id: 1 }, undefined, [target("document")], undefined)).toBe(true);
    expect(canClearSource({ kind: "paragraph", id: 1 }, undefined, undefined, { mode: "set", targets: [] })).toBe(true);
    expect(canClearSource({ kind: "paragraph", id: 1 }, state([target("paragraph")]), undefined, { mode: "clear", targets: [] })).toBe(false);
  });
});


describe("line targets (줄 단위 매핑 설계 §5.7)", () => {
  const MARKED = buildParagraphIndex([{ ...SOP, lines: SOP.lines.map((line) => ({ ...line, marker: line.id === 111 ? "1)" : line.id === 112 ? "2)" : "" })) }]);
  const lineTarget = (lineId: number, paragraphId = 11, mappingId = 1): ResolvedTarget => ({ kind: "line", paragraph_id: paragraphId, via: "paragraph", mapping_id: mappingId, line_id: lineId });

  it("labels a line by its marker, else by the first 12 characters of its text", () => {
    const s = "sentence" as const;
    expect(formatLineTargetLabel("2.1", [{ marker: "1)", text: "Check the drain valve.", kind: s }])).toBe("2.1 · 1)");
    expect(formatLineTargetLabel("2.1", [{ marker: "1)", text: "", kind: s }, { marker: "2)", text: "", kind: s }])).toBe("2.1 · 1), 2)");
    expect(formatLineTargetLabel("2.1", [{ marker: "", text: "Check the drain valve.", kind: s }])).toBe("2.1 · Check the dr…");
    expect(formatLineTargetLabel("2.1", [{ marker: "", text: "Wait stable", kind: s }])).toBe("2.1 · Wait stable");
  });

  it("labels a line without text (a figure or table start line) by its kind", () => {
    expect(formatLineTargetLabel("2.1", [{ marker: "", text: "", kind: "figure" }])).toBe("2.1 · Figure");
    expect(formatLineTargetLabel("2.1", [{ marker: "", text: "", kind: "figure" }, { marker: "", text: "", kind: "table" }])).toBe("2.1 · Figure, Table");
  });

  it("chips show the lines of one paragraph together and count other targets", () => {
    const full = formatParagraphLabel(11, MARKED);
    expect(describeTargets([lineTarget(111)], MARKED)).toEqual({ tone: "node", label: `${full} · 1)`, more: 0 });
    expect(describeTargets([lineTarget(111), lineTarget(112, 11, 2)], MARKED)).toEqual({ tone: "node", label: `${full} · 1), 2)`, more: 0 });
    expect(describeTargets([lineTarget(111), { kind: "paragraph", paragraph_id: 12, via: "paragraph" as const, mapping_id: 3 }] as ResolvedTarget[], MARKED)).toEqual({ tone: "node", label: "6.1 · 1)", more: 1 });
  });

  it("a pending line target finds its paragraph through the index", () => {
    expect(describeTargets([{ kind: "line", id: 113 }], MARKED)).toEqual({ tone: "node", label: `${formatParagraphLabel(11, MARKED)} · Wait stable`, more: 0 });
  });

  it("sends picked To-be lines as line targets, else the paragraph", () => {
    expect(buildSendTargets(11, [111, 112])).toEqual([{ kind: "line", id: 111 }, { kind: "line", id: 112 }]);
    expect(buildSendTargets(11, [])).toEqual([{ kind: "paragraph", id: 11 }]);
  });
});

describe("isSamePickedLines", () => {
  it("is the same pick when the same lines are picked in any order", () => {
    expect(isSamePickedLines([3, 1, 2], [1, 2, 3])).toBe(true);
    expect(isSamePickedLines([], [])).toBe(true);
    expect(isSamePickedLines([1, 2], [1, 2, 3])).toBe(false);
    expect(isSamePickedLines([1, 4], [1, 2])).toBe(false);
  });
});
