// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { AsisDocument, GroupState, MappingCompare, MappingRow, Mappings, ResolvedTarget, TobeDocument, TobeNode, Unchanged } from "./api-assign";
import {
  EMPTY_PICK,
  applyMappingWrite,
  hasRevisionGap,
  buildClearCommand,
  buildCompareRows,
  buildDocumentChip,
  buildExactSendCommand,
  buildJustificationReplaceCommand,
  buildGroupChip,
  buildGroupChips,
  buildLineChip,
  buildMappingView,
  buildNodeIndex,
  buildOverrideCommand,
  buildRemoveTargetCommand,
  buildSendCommand,
  buildTobeLineIndex,
  buildTobeRows,
  clickGroup,
  armLineGroup,
  clickLine,
  isGroupReclick,
  readLineClick,
  countChangedRows,
  countDocumentProgress,
  countGroupsByNode,
  countProgress,
  countStateFilters,
  describeUnchanged,
  diffWords,
  extendPick,
  findAsisMatches,
  findGroupLineHits,
  findNodeLineHits,
  findTobeHits,
  filterPhrases,
  findNextUnassigned,
  formatNodeLabel,
  formatNodeLabelWithDoc,
  isGroupNode,
  isPickedForSubject,
  readPreviewPickedNodeId,
  keepVisiblePick,
  listNoJustificationGroups,
  pickAlsoTarget,
  pickAssignTarget,
  pickEnterTarget,
  pickRecommendPage,
  getCandidateOrigin,
  HIDDEN_WHEN_EMPTY,
  keepShownCandidates,
  listGroupEntries,
  listPendingGroupIds,
  listPendingPicks,
  listPickSources,
  moveCursor,
  pickGroup,
  readFindLineSeed,
  readFindRowSeed,
  readFoundPick,
  readOriginalPick,
  readStartView,
  sortChips,
  STATE_FILTERS,
  type AssignCommand,
} from "./assign-model";
import { parseSearchQuery } from "./tree-search";

const node = (id: number, parent_id: number | null, level: TobeNode["level"], label: string, title = "", head_text = ""): TobeNode => ({
  id, parent_id, path: `p${id}`, level, label, title, title_fallback: false, is_section: level !== "chapter", n_lines: 1, head_text,
});
const WI: TobeDocument = {
  id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI",
  nodes: [node(1, null, "chapter", "Chapter 2", "Weighing"), node(2, 1, "step", "2.1", "Record", "Record the weight."), node(3, 2, "line", "A"), node(4, null, "chapter", "Chapter 3", "Cleanup")],
};
const SOP: TobeDocument = {
  id: 51, doc_no: "SOP-QA-0301", version: "2.0", title: "Deviations", kind: "SOP",
  nodes: [node(10, null, "clause", "6", "Procedures"), node(11, 10, "clause", "6.1", "Deviations", "Report any deviation."), node(12, 11, "clause", "6.1.2", "Retention")],
};
const INDEX = buildNodeIndex([WI, SOP]);

const target = (node_id: number | null, via: ResolvedTarget["via"], kind: ResolvedTarget["kind"] = "node", mapping_id = 1): ResolvedTarget => ({ kind, node_id, via, mapping_id });
const state = (id: number, name: GroupState["state"], targets: ResolvedTarget[] = [], line_targets: GroupState["line_targets"] = null, document_id = 1): GroupState => ({
  id, document_id, state: name, targets, line_targets,
});
const states = (...list: GroupState[]) => new Map(list.map((item) => [item.id, item]));

const line = (id: number, text: string, extra: Partial<AsisDocument["groups"][number]["lines"][number]> = {}) => ({
  id, kind: "sentence" as const, lang: "en" as const, text, number: null, icon_tokens: [], block_seq: id, xml_path: "", ...extra,
});
const DOCS: AsisDocument[] = [
  {
    id: 1, doc_no: "SOP-QA-0101", version: "1.0", title: "Balance use", last_edit_id: null, tables: [],
    groups: [
      { id: 101, key: "7.4.1", heading_text: "Check the calibration", n_content_lines: 1, lines: [line(1001, "7.4.1 Check the calibration.")] },
      { id: 102, key: "7.4.2", heading_text: "Zero the balance", n_content_lines: 2, lines: [line(1002, "7.4.2 Zero the balance."), line(1003, "Wait until stable.")] },
      { id: 103, key: "7.5", heading_text: "Record the result", n_content_lines: 1, lines: [line(1004, "7.5 Record the result.")] },
    ],
  },
  { id: 2, doc_no: "SOP-QA-0102", version: "1.0", title: "Cleaning", last_edit_id: null, tables: [], groups: [{ id: 201, key: "8.1", heading_text: "Report any deviation", n_content_lines: 1, lines: [line(2001, "8.1 Report any deviation.")] }] },
];
const ORDER = [101, 102, 103, 201];

describe("listGroupEntries · filters", () => {
  it("flattens documents into one order", () => {
    expect(listGroupEntries(DOCS).map((entry) => [entry.document.id, entry.group.id])).toEqual([[1, 101], [1, 102], [1, 103], [2, 201]]);
  });

  it("filters by the state the server sent and by text", () => {
    const entries = listGroupEntries(DOCS);
    const sent = states(
      state(101, "assigned", [target(2, "group")]),
      state(102, "split", [target(2, "group")], { 1002: [target(2, "group")], 1003: [target(null, "line", "deleted")] }),
      state(103, "partial", [], { 1004: [] }),
      state(201, "unassigned"),
    );
    const ids = (filter: Parameters<typeof findAsisMatches>[2], query = "") => findAsisMatches(entries, sent, filter, parseSearchQuery(query)).order;

    expect(ids("all")).toEqual(ORDER);
    expect(ids("unassigned")).toEqual([103, 201]); // 일부만 보낸 묶음도 손볼 것이 남았다
    expect(ids("split")).toEqual([102, 103]);
    expect(ids("deleted")).toEqual([102]); // 줄 하나가 Deleted
    expect(ids("all", "  ZERO ")).toEqual([102]);
    expect(ids("all", "7.4")).toEqual([101, 102]);
    expect(ids("all", "stable")).toEqual([102]); // 줄 글에서도 찾는다
    expect(ids("unassigned", "deviation")).toEqual([201]);
    expect(ids("all", "7.4   ZERO")).toEqual(ids("all", "7.4 zero")); // 연속 공백 · 대소문자 무시(lib/tree-search.ts)
  });

  it("keeps groups with no content out of every filter but All", () => {
    const entries = listGroupEntries(DOCS);
    const sent = states(state(101, "empty"));

    expect(findAsisMatches(entries, sent, "unassigned", null).order).toEqual([]);
  });
});

describe("pick", () => {
  it("J and K move one group and stop at the ends", () => {
    expect(moveCursor(EMPTY_PICK, ORDER, 1).cursor).toBe(101);
    expect(moveCursor(pickGroup(101), ORDER, 1)).toEqual(pickGroup(102));
    expect(moveCursor(pickGroup(201), ORDER, 1).cursor).toBe(201);
    expect(moveCursor(pickGroup(101), ORDER, -1).cursor).toBe(101);
    expect(moveCursor(pickGroup(999), ORDER, 1).cursor).toBe(101); // 사라진 커서는 처음부터
    expect(moveCursor(EMPTY_PICK, [], 1)).toEqual(EMPTY_PICK);
  });

  it("Shift+J/K grows and shrinks the range from the anchor", () => {
    let pick = pickGroup(102);
    pick = extendPick(pick, ORDER, 1);
    pick = extendPick(pick, ORDER, 1);
    expect(pick).toMatchObject({ cursor: 201, anchor: 102, groups: [102, 103, 201] });
    pick = extendPick(pick, ORDER, -1);
    expect(pick.groups).toEqual([102, 103]);
    pick = extendPick(extendPick(extendPick(pick, ORDER, -1), ORDER, -1), ORDER, -1);
    expect(pick).toMatchObject({ cursor: 101, anchor: 102, groups: [101, 102] });
  });

  it("five groups picked with Shift+J are five group sources", () => {
    // N9-AC4
    const order = [1, 2, 3, 4, 5, 6];
    let pick = pickGroup(1);
    for (let step = 0; step < 4; step += 1) pick = extendPick(pick, order, 1);

    expect(listPickSources(pick)).toEqual([1, 2, 3, 4, 5].map((id) => ({ kind: "group", id })));
  });

  it("click picks one, Shift+click a range, Ctrl+click toggles one", () => {
    const none = { shift: false, ctrl: false };
    let pick = clickGroup(EMPTY_PICK, ORDER, 102, none);
    expect(pick).toEqual(pickGroup(102));
    pick = clickGroup(pick, ORDER, 201, { shift: true, ctrl: false });
    expect(pick.groups).toEqual([102, 103, 201]);
    pick = clickGroup(pickGroup(103), ORDER, 101, { shift: false, ctrl: true });
    expect(pick).toMatchObject({ cursor: 101, groups: [101, 103] }); // 목록 차례로
    pick = clickGroup(pick, ORDER, 101, { shift: false, ctrl: true });
    expect(pick).toMatchObject({ cursor: 103, groups: [103] });
    expect(clickGroup(pick, ORDER, 103, { shift: false, ctrl: true })).toEqual(EMPTY_PICK);
  });

  it("clicking lines picks lines of one group, and they become the sources", () => {
    const lines = [1002, 1003];
    let pick = clickLine(pickGroup(101), 102, lines, 1002, { shift: false, ctrl: false });
    expect(pick).toMatchObject({ cursor: 102, groups: [102], lines: [1002] });
    expect(listPickSources(pick)).toEqual([{ kind: "line", id: 1002 }]);
    pick = clickLine(pick, 102, lines, 1003, { shift: true, ctrl: false });
    expect(pick.lines).toEqual([1002, 1003]);
    pick = clickLine(pick, 102, lines, 1002, { shift: false, ctrl: true });
    expect(pick.lines).toEqual([1003]);
    // 묶음을 옮기면 줄 고름은 비고 묶음이 대상이다
    expect(listPickSources(moveCursor(pick, ORDER, 1))).toEqual([{ kind: "group", id: 103 }]);
  });

  it("picks a line on the second press - the first picks its group and aims at the line", () => {
    const plain = { shift: false, ctrl: false };

    expect(readLineClick(null, 1002, false, plain)).toBe("arm");
    expect(readLineClick(1003, 1002, false, plain)).toBe("arm");
    expect(readLineClick(1002, 1002, false, plain)).toBe("pick");
    expect(readLineClick(null, 1002, true, plain)).toBe("pick"); // 이미 고른 줄
    expect(readLineClick(null, 1002, false, { shift: true, ctrl: false })).toBe("pick");
    expect(readLineClick(null, 1002, false, { shift: false, ctrl: true })).toBe("pick");
    // 그 묶음에서 줄을 고른 동안은 같은 묶음의 다른 줄이 한 번에(사용자 요청 2026-12-08)
    expect(readLineClick(null, 1003, false, plain, true)).toBe("pick");
    const picked = pickGroup(102);
    expect(armLineGroup(picked, 102)).toBe(picked);
    expect(armLineGroup({ ...picked, lines: [1002] }, 102)).toEqual(picked);
    expect(armLineGroup(pickGroup(101), 102)).toEqual(picked);
  });

  it("reads a plain press on the one picked group as a re-click (it folds the lines)", () => {
    const plain = { shift: false, ctrl: false };

    expect(isGroupReclick(pickGroup(102), 102, plain)).toBe(true);
    expect(isGroupReclick(pickGroup(101), 102, plain)).toBe(false);
    expect(isGroupReclick({ ...pickGroup(102), lines: [1002] }, 102, plain)).toBe(false);
    expect(isGroupReclick({ ...pickGroup(102), groups: [101, 102] }, 102, plain)).toBe(false);
    expect(isGroupReclick(pickGroup(102), 102, { shift: false, ctrl: true })).toBe(false);
  });

  it("drops what a filter hid from the pick", () => {
    const pick = { ...pickGroup(102), groups: [101, 102, 103] };

    expect(keepVisiblePick(pick, [102, 103]).groups).toEqual([102, 103]);
    expect(keepVisiblePick(pick, [101, 103])).toEqual(EMPTY_PICK);
    expect(keepVisiblePick(pick, ORDER)).toBe(pick);
  });
});

describe("findGroupLineHits", () => {
  const group = (lines: ReturnType<typeof line>[], heading_text = "Zero the balance", key = "7.4.2", heading_line_id: number | null = null) => ({ id: 900, key, heading_text, heading_line_id, n_content_lines: lines.length, lines });
  const query = (text: string) => parseSearchQuery(text)!;

  it("finds the content line a group matched by, with its own kind", () => {
    const found = findGroupLineHits(DOCS[0].groups[1], query("stable"));

    expect([...found.hits]).toEqual([[1003, "exact"]]);
    expect(found.revealed).toEqual([1003]);
  });

  it("gives each line its own kind - words in order on a line are In order even when the group is Exact", () => {
    const found = findGroupLineHits(group([line(1, "7.4.2 Zero the balance."), line(2, "Wait for the reading to stay stable."), line(3, "Wait stable")]), query("wait stable"));

    expect([...found.hits]).toEqual([[2, "order"], [3, "exact"]]);
  });

  it("does not reveal the head line when the number or title already matched - it only repeats the row above", () => {
    const found = findGroupLineHits(group([line(1, "7.4.2 Zero the balance."), line(2, "Zero it again after cleaning.")], undefined, undefined, 1), query("zero"));

    expect([...found.hits.keys()]).toEqual([1, 2]); // both lines are painted when shown
    expect(found.revealed).toEqual([2]);
  });

  it("reveals the head line when the title did not match (the hit sits past the clipped title)", () => {
    const found = findGroupLineHits(group([line(1, "7.4.2 Zero the balance and then the tare weight.")], "Zero the balance"), query("tare weight"));

    expect(found.revealed).toEqual([1]);
  });

  it("finds no line when the group matched only across lines", () => {
    const shown = group([line(1, "7.4.2 Zero the balance."), line(2, "Wait until stable.")]);

    expect(findAsisMatches([{ group: shown, document: DOCS[0] }], new Map(), "all", query("balance wait")).hits.get(900)).toBe("order");
    expect(findGroupLineHits(shown, query("balance wait")).hits.size).toBe(0);
  });

  it("takes the head line the server named (heading_line_id), past hidden and blank lines", () => {
    const lines = [line(1, "", { is_content: false }), line(2, "Nullstellen", { hidden: true }), line(3, "7.4.2 Zero the balance.")];

    expect(findGroupLineHits(group(lines, undefined, undefined, 3), query("zero")).revealed).toEqual([]);
    // 머리 글이 자른 긴 줄(heading_line_id null)은 줄 목록에 남으니 펼친다
    expect(findGroupLineHits(group(lines), query("zero")).revealed).toEqual([3]);
  });

  it("finds a line that says nearly the same as Similar, and the group by that line (사용자 결정 2026-12-06)", () => {
    const shown = group([line(1, "7.4.2 Zero the balance."), line(2, "에탄올 70%로 문지른다.")]);

    expect(findAsisMatches([{ group: shown, document: DOCS[0] }], new Map(), "all", query("에탄올 70%로 닦는다")).hits.get(900)).toBe("similar");
    expect([...findGroupLineHits(shown, query("에탄올 70%로 닦는다")).hits]).toEqual([[2, "similar"]]);
    expect(findGroupLineHits(shown, query("에탄올 70%로 닦는다")).revealed).toEqual([2]);
  });

  it("does not call a group Similar when only its lines together share the pieces", () => {
    const shown = group([line(1, "Wipe the pan."), line(2, "Add 70% ethanol.")], "Wipe the pan", "7.9");

    expect(findAsisMatches([{ group: shown, document: DOCS[0] }], new Map(), "all", query("wipe with 70% ethanol")).hits.size).toBe(0);
  });

  it("keeps one answer per group and query - typing does not judge the same lines again", () => {
    const asked = query("stable");

    expect(findGroupLineHits(DOCS[0].groups[1], asked)).toBe(findGroupLineHits(DOCS[0].groups[1], asked));
  });
});

describe("findNodeLineHits", () => {
  const lines = buildTobeLineIndex([
    { node_id: 11, line_id: 1, text: "Report any deviation.", order: 1 },
    { node_id: 11, line_id: 2, text: "Wait for the reading to stay stable.", order: 2 },
    { node_id: 11, line_id: 3, text: "Wait stable", order: 3 },
    { node_id: 11, line_id: 4, text: "Close the door.", order: 4 },
  ], INDEX);
  const query = (text: string) => parseSearchQuery(text)!;

  it("finds the section lines a word is in and reveals every one of them - a To-be section text has no heading line", () => {
    const found = findNodeLineHits(lines.get(11), query("deviation"));

    expect([...found.hits]).toEqual([[1, "exact"]]);
    expect(found.revealed).toEqual([1]);
  });

  it("judges each line like the As-is lines - Exact strong, words in order on one line light", () => {
    const tobe = findNodeLineHits(lines.get(11), query("wait stable"));
    const asis = findGroupLineHits({ id: 900, key: "7.4.2", heading_text: "Zero", n_content_lines: 2, lines: [line(2, "Wait for the reading to stay stable."), line(3, "Wait stable")] }, query("wait stable"));

    expect([...tobe.hits]).toEqual([[2, "order"], [3, "exact"]]);
    expect([...asis.hits]).toEqual([[2, "order"], [3, "exact"]]);
  });

  it("finds no line when the section matched only across lines, or has no lines", () => {
    expect(findTobeHits([SOP], INDEX, null, query("deviation door"), lines).get(11)).toBe("order");
    expect(findNodeLineHits(lines.get(11), query("deviation door")).hits.size).toBe(0);
    expect(findNodeLineHits(undefined, query("deviation")).revealed).toEqual([]);
  });

  it("finds a section by a line that says nearly the same, with the line as Similar - the same judge as As-is", () => {
    const similar = buildTobeLineIndex([{ node_id: 11, line_id: 7, text: "Wipe it using ethanol 70%.", order: 1 }], INDEX);
    const asked = query("wipe with 70% ethanol");

    expect(findTobeHits([SOP], INDEX, null, asked, similar).get(11)).toBe("similar");
    expect([...findNodeLineHits(similar.get(11), asked).hits]).toEqual([[7, "similar"]]);
    const rows = buildTobeRows([SOP], INDEX, { documentIds: null, query: "wipe with 70% ethanol", closedDocuments: new Set(), lines: similar });
    expect(rows.flatMap((row) => (row.type === "node" && row.kind !== undefined ? [[row.info.node.id, row.kind]] : []))).toEqual([[11, "similar"]]);
  });

  it("keeps one answer per section text and query", () => {
    const asked = query("door");

    expect(findNodeLineHits(lines.get(11), asked)).toBe(findNodeLineHits(lines.get(11), asked));
  });
});

describe("findNextUnassigned", () => {
  const sent = states(state(101, "unassigned"), state(102, "assigned"), state(103, "unassigned"), state(201, "unassigned"));

  it("takes the next unassigned group after the cursor, into the next document, without wrapping", () => {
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

  it("does not stop on partial, split or empty groups", () => {
    const mixed = states(state(101, "partial"), state(102, "split"), state(103, "empty"), state(201, "unassigned"));

    expect(findNextUnassigned(ORDER, mixed, null, new Set())).toBe(201);
  });
});

describe("node labels · tree rows", () => {
  it("joins a step with its chapter and leaves the rest as labelled", () => {
    expect(formatNodeLabel(2, INDEX)).toBe("Chapter 2 › 2.1");
    expect(formatNodeLabel(1, INDEX)).toBe("Chapter 2");
    expect(formatNodeLabel(12, INDEX)).toBe("6.1.2");
    expect(formatNodeLabelWithDoc(2, INDEX)).toBe("WI-QA-0201 › Chapter 2 › 2.1");
    expect(formatNodeLabel(999, INDEX)).toBe("#999");
    // 묶음(G1)은 품은 섹션의 라벨과 잇는다 - Send 탭 · 칩이 `A` 하나만 보이지 않게
    expect(formatNodeLabel(3, INDEX)).toBe("Chapter 2 › 2.1 › A");
    expect(formatNodeLabelWithDoc(3, INDEX)).toBe("WI-QA-0201 › Chapter 2 › 2.1 › A");
  });

  it("reads a line node as a To-be group held by its section - sendable, but drawn in the section's text, not as a tree row (G1)", () => {
    expect([1, 2, 3].map((id) => isGroupNode(INDEX.get(id)!.node))).toEqual([false, false, true]);
    expect(INDEX.get(3)).toMatchObject({ holder: 2, nGroups: 0 });
    expect([1, 2, 4].map((id) => [INDEX.get(id)?.holder, INDEX.get(id)?.nGroups])).toEqual([[null, 0], [null, 1], [null, 0]]);
    // Groups: n은 섹션에 바로 든 묶음만 - A 아래 A-1은 세지 않고, 품은 섹션은 그대로 2.1
    const groupA = WI.nodes.find((node) => node.id === 3)!;
    const nested = buildNodeIndex([{ ...WI, nodes: [...WI.nodes, { ...groupA, id: 30, parent_id: 3, label: "A-1", path: `${groupA.path}/A-1` }] }]);
    expect([nested.get(2)?.nGroups, nested.get(3)?.nGroups, nested.get(30)?.holder]).toEqual([1, 0, 2]);
    // 찾기 결과에도 나무 줄만(묶음의 글은 품은 섹션의 줄 글로 맞는다)
    expect([...findTobeHits([WI, SOP], INDEX, null, parseSearchQuery("A")!).keys()]).not.toContain(3);
  });

  it("hides line nodes and indents by depth", () => {
    const rows = buildTobeRows([WI, SOP], INDEX, { documentIds: null, query: "", closedDocuments: new Set() });

    expect(rows.map((row) => (row.type === "document" ? row.document.doc_no : row.type === "gap" ? "gap" : `${row.info.depth}:${row.info.node.label}`))).toEqual([
      "WI-QA-0201", "0:Chapter 2", "1:2.1", "0:Chapter 3", "SOP-QA-0301", "0:6", "1:6.1", "2:6.1.2",
    ]);
  });

  it("keeps only the chosen documents, folds closed ones and filters by titles and first lines", () => {
    const rows = (view: Partial<Parameters<typeof buildTobeRows>[2]>) =>
      buildTobeRows([WI, SOP], INDEX, { documentIds: null, query: "", closedDocuments: new Set(), ...view }).map((row) => (row.type === "document" ? row.document.id : row.type === "gap" ? `g${row.ids.join("-")}` : row.info.node.id));

    expect(rows({ documentIds: new Set([51]) })).toEqual([51, 10, 11, 12]);
    expect(rows({ closedDocuments: new Set([50]) })).toEqual([50, 51, 10, 11, 12]);
    // 거름 보기(D15) - 맞는 섹션 + 위 조상 + 빠진 섹션은 틈 하나("⋯ n hidden"), 맞는 것이 없는 문서는 머리 한 줄만(P7)
    expect(rows({ query: "deviation" })).toEqual([50, 51, 10, 11, "g12"]); // 제목 · 첫 줄
    expect(rows({ query: "2.1" })).toEqual([50, 1, 2, "g4", 51]);
    expect(rows({ query: "record", closedDocuments: new Set([50]) })).toEqual([50, 1, 2, "g4", 51]); // 찾는 동안은 접힘을 넘는다
    expect(rows({ query: "nothing here" })).toEqual([50, 51]);
    expect(rows({ query: "record weight" })).toEqual([50, 1, 2, "g4", 51]); // In order도 맞는다
  });

  it("keeps the picked section and opens a pressed gap while searching", () => {
    const rows = (view: Partial<Parameters<typeof buildTobeRows>[2]>) =>
      buildTobeRows([WI, SOP], INDEX, { documentIds: null, query: "deviation", closedDocuments: new Set(), ...view }).map((row) => (row.type === "document" ? row.document.id : row.type === "gap" ? `g${row.ids.join("-")}` : `${row.info.node.id}${row.tone === "match" ? "" : `:${row.tone}`}`));

    expect(rows({ keep: 2 })).toEqual([50, "1:ancestor", "2:kept", "g4", 51, "10:ancestor", "11", "g12"]);
    expect(rows({ openedGaps: new Set([12]) })).toEqual([50, 51, "10:ancestor", "11", "12:opened"]);
    // 맞는 것이 없는 문서(50)만 이름 줄만이라는 표시를 단다 - 고른 섹션이 든 문서는 아니다
    const empties = (view: Partial<Parameters<typeof buildTobeRows>[2]>) =>
      buildTobeRows([WI, SOP], INDEX, { documentIds: null, query: "deviation", closedDocuments: new Set(), ...view }).flatMap((row) => (row.type === "document" ? [row.isEmpty === true] : []));
    expect(empties({})).toEqual([true, false]);
    expect(empties({ keep: 2 })).toEqual([false, false]);
    expect(buildTobeRows([WI, SOP], INDEX, { documentIds: null, query: "deviation", closedDocuments: new Set() }).filter((row) => row.type === "document").map((row) => row.type === "document" && row.nMatches)).toEqual([0, 1]);
  });

  it("folds the sections under a folded section, but not while searching", () => {
    const rows = (view: Partial<Parameters<typeof buildTobeRows>[2]>) =>
      buildTobeRows([WI, SOP], INDEX, { documentIds: null, query: "", closedDocuments: new Set(), ...view }).map((row) => (row.type === "document" ? row.document.id : row.type === "gap" ? `g${row.ids.join("-")}` : row.info.node.id));

    expect(rows({ foldedNodes: new Set([10]) })).toEqual([50, 1, 2, 4, 51, 10]);
    expect(rows({ foldedNodes: new Set([11]) })).toEqual([50, 1, 2, 4, 51, 10, 11]);
    expect(rows({ foldedNodes: new Set([10]), query: "retention" })).toEqual([50, 51, 10, 11, 12]);
  });

  it("filters by the lines of a section once the bundle lines arrived, and the line node's text counts for its section", () => {
    // 2.1의 글 = 제 줄 + 줄 마디 A의 줄(서버가 섹션 글로 모아 보낸다) - 나무에 없는 마디(99)의 줄은 버린다
    const lines = buildTobeLineIndex([
      { node_id: 2, line_id: 201, text: "Record the weight.", order: 1 },
      { node_id: 2, line_id: 202, text: "Tare the balance before weighing.", order: 2 },
      { node_id: 12, line_id: 1201, text: "Keep the logbook for five years.", order: 3 },
      { node_id: 99, line_id: 9901, text: "logbook elsewhere", order: 4 },
    ], INDEX);
    const rows = (query: string, withLines = true) =>
      buildTobeRows([WI, SOP], INDEX, { documentIds: null, query, closedDocuments: new Set(), lines: withLines ? lines : null }).map((row) => (row.type === "document" ? row.document.id : row.type === "gap" ? `g${row.ids.join("-")}` : row.info.node.id));

    expect(rows("logbook")).toEqual([50, 51, 10, 11, 12]);
    expect(rows("logbook", false)).toEqual([50, 51]); // 줄을 받기 전에는 라벨 · 제목 · 첫 줄만
    expect([...findTobeHits([WI, SOP], INDEX, null, parseSearchQuery("tare balance")!, lines)]).toEqual([[2, "order"]]);
    expect([...lines.keys()]).toEqual([2, 12]);
  });

  it("knows which sections have sections under them (groups - line nodes - do not count)", () => {
    expect([1, 2, 4, 10, 11, 12].map((id) => INDEX.get(id)?.hasChildren)).toEqual([true, false, false, true, true, false]);
  });
});

describe("readFindLineSeed", () => {
  const base = listGroupEntries(DOCS).find((item) => item.group.id === 102);
  const entry = base === undefined ? undefined : { ...base, group: { ...base.group, lines: base.group.lines.map((item) => (item.id === 1002 ? { ...item, number: "7.4.2" } : item)) } };

  it("reads the focused picked line's text, else the first picked line, and nothing when no line is picked", () => {
    expect(readFindLineSeed(entry, [1003, 1002], 1002)).toBe("Zero the balance.");
    expect(readFindLineSeed(entry, [1003, 1002], null)).toBe("Wait until stable.");
    expect(readFindLineSeed(entry, [1003, 1002], 1004)).toBe("Wait until stable.");
    expect(readFindLineSeed(entry, [], 1002)).toBeNull();
    expect(readFindLineSeed(undefined, [1002], null)).toBeNull();
  });

  it("clips a long line to 80 characters at a word boundary", () => {
    const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
    const seed = readFindLineSeed({ document: DOCS[0], group: { ...DOCS[0].groups[0], lines: [line(5000, long)] } }, [5000], null);
    expect(seed !== null && seed.length <= 80 && long.startsWith(seed) && long[seed.length] === " ").toBe(true);
  });
});

describe("readFindRowSeed", () => {
  it("reads the To-be node's title when a node is the last picked row, else the As-is cursor group's heading, else nothing", () => {
    const entry = listGroupEntries(DOCS).find((item) => item.group.id === 201);

    expect(readFindRowSeed(WI.nodes[1], entry)).toBe("Record");
    expect(readFindRowSeed(WI.nodes[3], undefined)).toBe("Cleanup");
    expect(readFindRowSeed(undefined, entry)).toBe("Report any deviation");
    expect(readFindRowSeed(undefined, undefined)).toBeNull();
  });

  it("falls back to the number when there is no title", () => {
    expect(readFindRowSeed(node(20, null, "chapter", "Chapter 9"), undefined)).toBe("Chapter 9");
    expect(readFindRowSeed(undefined, { document: DOCS[1], group: { ...DOCS[1].groups[0], heading_text: "" } })).toBe("8.1");
  });
});

describe("chips", () => {
  it("draws no chip for an unassigned group and puts the to-do first (D7 · D8)", () => {
    const tones = (...args: Parameters<typeof buildGroupChips>) => buildGroupChips(...args).map((chip) => chip.tone);

    expect(tones(state(1, "unassigned"), undefined, INDEX, false)).toEqual([]);
    expect(tones(undefined, undefined, INDEX, false)).toEqual([]);
    expect(tones(state(1, "assigned", [target(2, "group")]), undefined, INDEX, true)).toEqual(["noJustification", "node"]);
    expect(tones(state(1, "split", [target(2, "group")]), undefined, INDEX, true)).toEqual(["noJustification", "split"]);
    expect(tones(state(1, "assigned", [target(null, "group", "deleted")]), undefined, INDEX, false)).toEqual(["deleted"]);
    // 보낸 것은 응답 전에도 먼저 보인다 - 미배정 묶음에 보낸 칩
    expect(tones(state(1, "unassigned"), { mode: "set", targets: [{ kind: "node", node_id: 2 }] }, INDEX, false)).toEqual(["node"]);
  });

  it("puts Target removed first with who removed which document, and drops it once the person sends again (D25)", () => {
    const removal = { document_name: "WI-QA-0202", at: "2026-12-04T09:00:00+09:00", actor: "qa.member" };
    const removed: GroupState = { ...state(1, "unassigned"), target_removed: removal };
    const partial: GroupState = { ...state(1, "partial"), target_removed: removal };

    expect(buildGroupChips(removed, undefined, INDEX, false)).toEqual([{ tone: "targetRemoved", label: "", more: 0, inherited: null, isPending: false, removal }]);
    expect(buildGroupChips(partial, undefined, INDEX, true).map((chip) => chip.tone)).toEqual(["targetRemoved", "noJustification", "partial"]);
    // 서버가 까닭을 보내지 않으면 칩도 없다 - 화면이 셈하지 않는다
    expect(buildGroupChips({ ...state(1, "unassigned"), target_removed: null }, undefined, INDEX, false)).toEqual([]);
    // 새로 보낸 것은 응답 전에도 먼저 보이고 까닭은 내린다 - 지우기(clear)는 서버 답을 기다린다
    expect(buildGroupChips(removed, { mode: "set", targets: [{ kind: "node", node_id: 2 }] }, INDEX, false).map((chip) => chip.tone)).toEqual(["node"]);
    expect(buildGroupChips(removed, { mode: "clear", targets: [] }, INDEX, false).map((chip) => chip.tone)).toEqual(["targetRemoved"]);
  });

  it("orders every mark the D8 way, Target removed first", () => {
    const chip = (tone: Parameters<typeof sortChips>[0][number]["tone"]) => ({ tone, label: "", more: 0, inherited: null, isPending: false });

    expect(sortChips(["na", "node", "split", "targetRemoved", "noJustification", "deleted"].map((tone) => chip(tone as never))).map((item) => item.tone)).toEqual(["targetRemoved", "noJustification", "split", "node", "na", "deleted"]);
  });

  it("asks for a justification only for the group's own rows the server marked no_justification", () => {
    const changed: Unchanged = { state: "changed", matched: 1, total: 2, override: null, no_justification: true };
    // 서버가 보낸 판정(is_changed_without_justification)을 흉내 낸다 - 사유를 쓴 행은 no_justification이 아니다
    const mapping = (id: number, justification: string, unchanged: Unchanged | null): MappingRow => ({
      id, source_kind: "group", source_id: 1, target_kind: "node", target_node_id: 2, position: 0, justification_extra: justification, change_summary: "",
      unchanged_override: null, origin: "human", updated_by: "qa.member", updated_at: "2026-12-04T09:00:00+09:00", unchanged: unchanged && { ...unchanged, no_justification: justification === "" },
    });
    const rows = new Map([[11, mapping(11, "", changed)], [12, mapping(12, "Moved the note.", changed)], [13, mapping(13, "", null)], [14, mapping(14, "", changed)]]);
    const groups = [
      state(1, "assigned", [target(2, "group", "node", 11)]),
      state(2, "assigned", [target(2, "group", "node", 12)]),
      state(3, "assigned", [target(2, "group", "node", 13)]),
      // 문서째 보낸 행은 그 묶음의 것이 아니다(거름 No justification과 같다)
      state(4, "assigned", [target(2, "document", "node", 14)]),
    ];

    expect([...listNoJustificationGroups(groups, rows)]).toEqual([1]);
  });

  it("draws the state the server sent", () => {
    expect(buildGroupChip(undefined, undefined, INDEX).tone).toBe("unassigned");
    expect(buildGroupChip(state(1, "unassigned"), undefined, INDEX).tone).toBe("unassigned");
    expect(buildGroupChip(state(1, "split", [target(2, "group")]), undefined, INDEX).tone).toBe("split");
    expect(buildGroupChip(state(1, "partial"), undefined, INDEX).tone).toBe("partial");
    expect(buildGroupChip(state(1, "empty"), undefined, INDEX).tone).toBe("empty");
    expect(buildGroupChip(state(1, "assigned", [target(2, "group")]), undefined, INDEX)).toEqual({ tone: "node", label: "Chapter 2 › 2.1", more: 0, inherited: null, isPending: false });
    expect(buildGroupChip(state(1, "assigned", [target(null, "group", "deleted")]), undefined, INDEX).tone).toBe("deleted");
    expect(buildGroupChip(state(1, "assigned", [target(null, "group", "na")]), undefined, INDEX).tone).toBe("na");
  });

  it("shortens to the first label and +n for several targets", () => {
    // N9-AC5: → 2.1 +1
    const chip = buildGroupChip(state(1, "assigned", [target(2, "group"), target(12, "group")]), undefined, INDEX);

    expect([chip.label, chip.more]).toEqual(["2.1", 1]);
  });

  it("marks what a group inherits from its document as inherited", () => {
    // N9-AC2
    expect(buildGroupChip(state(1, "assigned", [target(1, "document")]), undefined, INDEX)).toMatchObject({ label: "Chapter 2", inherited: "document" });
    expect(buildGroupChip(state(1, "assigned", [target(2, "group")]), undefined, INDEX).inherited).toBeNull();
  });

  it("shows the picked target before the answer comes, and the old chip dimmed while a clear waits", () => {
    const before = state(1, "assigned", [target(1, "document")]);

    expect(buildGroupChip(before, { mode: "set", targets: [{ kind: "node", node_id: 2 }] }, INDEX)).toEqual({ tone: "node", label: "Chapter 2 › 2.1", more: 0, inherited: null, isPending: true });
    expect(buildGroupChip(state(1, "unassigned"), { mode: "set", targets: [{ kind: "deleted" }] }, INDEX)).toMatchObject({ tone: "deleted", isPending: true });
    // 또 보내기: 자기 행 뒤에 붙는다 - 물려받은 것은 자기 행이 아니다
    expect(buildGroupChip(state(1, "assigned", [target(2, "group")]), { mode: "add", targets: [{ kind: "node", node_id: 12 }] }, INDEX)).toMatchObject({ label: "2.1", more: 1, isPending: true });
    expect(buildGroupChip(before, { mode: "add", targets: [{ kind: "node", node_id: 12 }] }, INDEX)).toMatchObject({ label: "6.1.2", more: 0, isPending: true });
    expect(buildGroupChip(before, { mode: "clear", targets: [] }, INDEX)).toMatchObject({ label: "Chapter 2", inherited: "document", isPending: true });
  });

  it("gives each line the targets the server resolved for it", () => {
    // N9-AC3: 묶음에서 물려받은 줄은 흐린 칩, 따로 보낸 줄은 자기 칩
    const split = state(1, "split", [target(2, "group")], { 1002: [target(2, "group")], 1003: [target(4, "line")] });

    expect(buildLineChip(split, 1002, undefined, INDEX)).toMatchObject({ label: "Chapter 2 › 2.1", inherited: "group" });
    expect(buildLineChip(split, 1003, undefined, INDEX)).toMatchObject({ label: "Chapter 3", inherited: null });
    // 줄마다의 풀이가 없으면 모든 내용 줄이 묶음 머리와 같다
    expect(buildLineChip(state(1, "assigned", [target(1, "document")]), 1002, undefined, INDEX)).toMatchObject({ label: "Chapter 2", inherited: "document" });
    expect(buildLineChip(state(1, "unassigned"), 1002, undefined, INDEX)).toBeNull();
    expect(buildLineChip(state(1, "unassigned"), 1002, { mode: "set", targets: [{ kind: "na" }] }, INDEX)).toMatchObject({ tone: "na", isPending: true });
  });

  it("shows a document chip only when the document itself was sent", () => {
    expect(buildDocumentChip([], undefined, INDEX)).toBeNull();
    expect(buildDocumentChip([target(1, "document")], undefined, INDEX)).toMatchObject({ label: "Chapter 2", isPending: false });
    expect(buildDocumentChip([], { mode: "set", targets: [{ kind: "node", node_id: 4 }] }, INDEX)).toMatchObject({ label: "Chapter 3", isPending: true });
  });
});

const row = (id: number, source_id: number, target_node_id: number | null, position = 0, extra = ""): MappingRow => ({
  id, source_kind: "group", source_id, target_kind: target_node_id === null ? "deleted" : "node", target_node_id, position, justification_extra: extra,
  change_summary: "", unchanged_override: null, origin: "human", updated_by: "qa.member", updated_at: "2026-12-04T09:00:00+09:00", unchanged: null,
});
const MAPPINGS: Mappings = {
  revision: 7,
  rows: [row(2, 101, 12, 1), row(1, 101, 2, 0), row(3, 103, null)],
  documents: [{ id: 1, targets: [] }, { id: 2, targets: [] }],
  groups: [state(101, "assigned", [target(2, "group", "node", 1), target(12, "group", "node", 2)]), state(102, "unassigned"), state(103, "assigned", [target(null, "group", "deleted", 3)]), state(201, "unassigned", [], null, 2)],
  progress: { groups: 4, assigned: 2, split: 0, partial: 0, unassigned: 2 },
  axis_undecided_asis: 0,
  unnamed_icons: 0,
};

describe("mapping view", () => {
  it("indexes rows by source in position order and counts what the server sent", () => {
    const view = buildMappingView(MAPPINGS);

    expect(view.rowsBySource.get("group:101")?.map((item) => item.id)).toEqual([1, 2]);
    expect(countProgress(view.groups.values())).toEqual(MAPPINGS.progress);
    expect([...countDocumentProgress(view.groups.values())]).toEqual([[1, { assigned: 2, groups: 3 }], [2, { assigned: 0, groups: 1 }]]);
    expect([...countGroupsByNode(view.groups.values())]).toEqual([[2, 1], [12, 1]]);
  });

  it("counts a group once per node however many of its lines go there, and skips empty groups", () => {
    const counted = countGroupsByNode([
      state(1, "split", [target(2, "group")], { 1: [target(2, "group")], 2: [target(2, "group")], 3: [target(4, "line")] }),
      state(2, "assigned", [target(2, "document")]),
      state(3, "empty", [target(2, "document")]),
    ]);

    expect([...counted]).toEqual([[2, 2], [4, 1]]);
  });

  it("applies a write: changed rows, deleted rows and only the groups the server resolved again", () => {
    const view = buildMappingView(MAPPINGS);

    const next = applyMappingWrite(view, {
      revision: 8, changed: true, rows_changed: [row(4, 102, 4)], rows_deleted: [2], unchanged: {},
      documents: [{ id: 2, targets: [target(1, "document", "node", 9)] }],
      groups: [state(102, "assigned", [target(4, "group", "node", 4)]), state(101, "assigned", [target(2, "group", "node", 1)])],
    });

    expect([...next.rows.keys()].sort()).toEqual([1, 3, 4]);
    expect(next.rowsBySource.get("group:101")?.map((item) => item.id)).toEqual([1]);
    expect(next.groups.get(102)?.state).toBe("assigned");
    expect(next.groups.get(103)).toBe(view.groups.get(103)); // 닿지 않은 묶음은 그대로
    expect(next.documents.get(2)?.[0].mapping_id).toBe(9);
    expect(countProgress(next.groups.values())).toMatchObject({ assigned: 3, unassigned: 1 });
    expect(view.rows.size).toBe(3); // 앞 상태는 바꾸지 않는다
    expect([view.revision, next.revision]).toEqual([7, 8]); // 추천을 다시 묻는 열쇠
  });
});

describe("commands", () => {
  const sources = [{ kind: "group" as const, id: 101 }, { kind: "group" as const, id: 102 }];

  it("builds one save for several sources", () => {
    const command = buildSendCommand({ sources, targets: [{ kind: "deleted" }], mode: "set", justificationExtra: "  ", origin: "human" });

    expect(command).toEqual({
      type: "save", sources, pick: { mode: "set", targets: [{ kind: "deleted" }] },
      ops: [{ op: "set", sources, targets: [{ kind: "deleted" }], origin: "human" }],
    });
  });

  it("carries a typed justification and the origin of a recommendation", () => {
    const command = buildSendCommand({ sources: sources.slice(0, 1), targets: [{ kind: "node", node_id: 2 }], mode: "add", justificationExtra: " Moved to the WI. ", origin: "recommended" });

    expect(command.type === "save" && command.ops[0]).toEqual({ op: "add", sources: sources.slice(0, 1), targets: [{ kind: "node", node_id: 2 }], origin: "recommended", justification_extra: "Moved to the WI." });
  });

  it("removes one of several targets by setting the rest, and clears when it was the last", () => {
    const source = { kind: "group" as const, id: 101 };
    const rows = [row(1, 101, 2, 0), row(2, 101, 12, 1)];

    const removed = buildRemoveTargetCommand(source, rows, 1);

    expect(removed.type === "save" && removed.ops).toEqual([{ op: "set", sources: [source], targets: [{ kind: "node", node_id: 12 }] }]);
    expect(buildRemoveTargetCommand(source, [row(3, 101, null)], 3)).toEqual(buildClearCommand([source]));
  });

  it("lists what queued commands picked, the last one winning, and the groups they sent", () => {
    const commands: AssignCommand[] = [
      buildSendCommand({ sources, targets: [{ kind: "node", node_id: 2 }], mode: "set", justificationExtra: "", origin: "human" }),
      { type: "undo" },
      buildSendCommand({ sources: [{ kind: "group", id: 102 }, { kind: "line", id: 1003 }], targets: [{ kind: "na" }], mode: "set", justificationExtra: "", origin: "human" }),
    ];

    const pending = listPendingPicks(commands);

    expect(pending.get("group:101")?.targets).toEqual([{ kind: "node", node_id: 2 }]);
    expect(pending.get("group:102")?.targets).toEqual([{ kind: "na" }]);
    expect(pending.get("line:1003")?.mode).toBe("set");
    expect([...listPendingGroupIds(commands)]).toEqual([101, 102]);
  });

  it("shows a queued Batch send as each group's own section and skips those groups too", () => {
    const command = buildExactSendCommand([
      { group_id: 201, node_id: 7 },
      { group_id: 202, node_id: 8 },
    ]);

    const pending = listPendingPicks([command]);

    expect(pending.get("group:201")).toEqual({ mode: "set", targets: [{ kind: "node", node_id: 7 }] });
    expect(pending.get("group:202")?.targets).toEqual([{ kind: "node", node_id: 8 }]);
    expect([...listPendingGroupIds([command])]).toEqual([201, 202]);
  });
});

describe("filterPhrases", () => {
  const phrases = [{ text: "Moved to the WI." }, { text: "Split by task." }, { text: "Retention rule moved to the SOP." }];

  it("keeps the order received and matches what is typed", () => {
    expect(filterPhrases(phrases, "")).toEqual(phrases);
    expect(filterPhrases(phrases, "MOVED").map((phrase) => phrase.text)).toEqual(["Moved to the WI.", "Retention rule moved to the SOP."]);
    expect(filterPhrases(phrases, "Split by task.")).toEqual([]); // 이미 그 글이면 고를 것이 없다
    expect(filterPhrases(phrases, "", 2)).toHaveLength(2);
  });
});

describe("readStartView", () => {
  const start = (group: string | null, doc: string | null = null) => readStartView({ group, doc }, DOCS, [WI, SOP]);

  it("picks the group named in ?group= when this screen has it", () => {
    expect(start("102")).toEqual({ pick: pickGroup(102), scrollTo: { selector: '[data-testid="assign-group-102"]', block: "nearest" }, tobeDocumentId: null });
    expect(start("999").pick).toEqual(EMPTY_PICK);
    expect(start("1e2").pick).toEqual(EMPTY_PICK);
    expect(start(null)).toEqual({ pick: EMPTY_PICK, scrollTo: null, tobeDocumentId: null });
  });

  it("opens an As-is document from ?doc= on its first group, its head at the top of the left column", () => {
    expect(start(null, "2")).toEqual({ pick: pickGroup(201), scrollTo: { selector: '[data-testid="assign-doc-2"]', block: "start" }, tobeDocumentId: null });
    expect(start(null, "1").pick).toEqual(pickGroup(101));
  });

  it("opens a To-be document from ?doc= in the right tree and picks nothing", () => {
    expect(start(null, "51")).toEqual({ pick: EMPTY_PICK, scrollTo: { selector: '[data-testid="assign-tobe-doc-51"]', block: "start" }, tobeDocumentId: 51 });
  });

  it("lets ?group= win over ?doc= and ignores a document this screen does not have", () => {
    expect(start("102", "51")).toEqual(start("102"));
    expect(start("999", "2").pick).toEqual(pickGroup(201)); // 없는 묶음이면 문서로
    expect(start(null, "999")).toEqual(start(null));
    expect(start(null, "x2")).toEqual(start(null));
    // 묶음이 없는 As-is 문서(번호 묶음을 못 찾은 문서)는 왼쪽 나무에 머리가 없다 - 고르지도 굴리지도 않는다
    expect(readStartView({ group: null, doc: "3" }, [...DOCS, { ...DOCS[1], id: 3, groups: [] }], [])).toEqual(start(null));
  });
});

describe("readOriginalPick", () => {
  const byId = new Map(listGroupEntries(DOCS).map((entry) => [entry.group.id, entry]));

  it("shows the cursor group's document and paints every line of the group", () => {
    expect(readOriginalPick(pickGroup(102), byId)).toEqual({ document: DOCS[0], lineIds: [1002, 1003] });
  });

  it("paints only the picked lines when lines are picked", () => {
    expect(readOriginalPick({ ...pickGroup(102), lines: [1003], lineAnchor: 1003 }, byId)).toEqual({ document: DOCS[0], lineIds: [1003] });
  });

  it("puts the cursor group first among several groups and leaves out groups of other documents", () => {
    // Shift로 101부터 201까지 넓혔다 - 커서는 다른 문서의 201이다
    const wide = { cursor: 201, anchor: 101, groups: [101, 102, 103, 201], lines: [], lineAnchor: null };
    expect(readOriginalPick(wide, byId)).toEqual({ document: DOCS[1], lineIds: [2001] });
    const back = { cursor: 101, anchor: 103, groups: [101, 102, 103], lines: [], lineAnchor: null };
    expect(readOriginalPick({ ...back, cursor: 103, anchor: 101 }, byId)?.lineIds).toEqual([1004, 1001, 1002, 1003]);
  });

  it("has nothing to show without a cursor or for a group this screen lost", () => {
    expect(readOriginalPick(EMPTY_PICK, byId)).toBeNull();
    expect(readOriginalPick(pickGroup(999), byId)).toBeNull();
  });
});

describe("section suggestions", () => {
  it("asks for the hundred groups around the first picked group", () => {
    const order = Array.from({ length: 250 }, (_, index) => index + 1);

    expect(pickRecommendPage(order, null)).toEqual([]);
    expect(pickRecommendPage(order, 1)).toEqual(order.slice(0, 100));
    expect(pickRecommendPage(order, 100)).toEqual(order.slice(0, 100));
    expect(pickRecommendPage(order, 101)).toEqual(order.slice(100, 200));
    expect(pickRecommendPage(order, 250)).toEqual(order.slice(200));
    expect(pickRecommendPage(order, 999)).toEqual([999]); // 거름에 가린 묶음이어도 그 묶음은 묻는다
  });

  it("Also uses only a section picked for the current pick", () => {
    const picked = { ...EMPTY_PICK, cursor: 101, anchor: 101, groups: [101] };
    const moved = { ...EMPTY_PICK, cursor: 103, anchor: 103, groups: [103] };
    expect(pickAlsoTarget(3, isPickedForSubject(picked, 101))).toEqual({ nodeId: 3, origin: "human" });
    expect(pickAlsoTarget(3, isPickedForSubject(moved, 101))).toBeNull();
    expect(pickAlsoTarget(null, true)).toBeNull();
  });

  it("sends Enter to the section picked for this pick, else the first suggestion, else the section picked before", () => {
    const candidates = [{ node_id: 7, basis: ["text" as const] }, { node_id: 8, basis: ["text" as const] }];
    const target = (pickedNodeId: number | null, pickedForSubject: boolean, isLoading = false, list = candidates) => pickAssignTarget({ candidates: list, isLoading, pickedNodeId, pickedForSubject });

    expect(target(3, true)).toEqual({ nodeId: 3, origin: "human" });
    expect(target(3, false)).toEqual({ nodeId: 7, origin: "recommended" });
    expect(target(null, false)).toEqual({ nodeId: 7, origin: "recommended" });
    expect(target(3, false, false, [])).toEqual({ nodeId: 3, origin: "human" });
    expect(target(null, false, false, [])).toBeNull();
    // 다시 받는 중에는 낡은 첫 추천으로 보내지 않는다 - 지금 고름에서 나무로 고른 섹션만
    expect(target(null, false, true)).toBeNull();
    expect(target(3, false, true)).toBeNull();
    expect(target(3, true, true)).toEqual({ nodeId: 3, origin: "human" });
  });

  it("picks the Enter target - the pointed card first, then pickAssignTarget, only the tree pick while the AI rank waits (P4), nothing for a pointed card being reloaded", () => {
    const candidates = [{ node_id: 7, basis: ["text" as const] }, { node_id: 8, basis: ["ai" as const] }];
    const enter = (extra: Partial<Parameters<typeof pickEnterTarget>[0]> = {}) =>
      pickEnterTarget({ candidates, isLoading: false, pickedNodeId: 3, pickedForSubject: true, pointed: undefined, isAiWaiting: false, ...extra });

    expect(enter()).toEqual({ nodeId: 3, origin: "human" });
    expect(enter({ pointed: candidates[1] })).toEqual({ nodeId: 8, origin: "ai" });
    expect(enter({ pickedForSubject: false })).toEqual({ nodeId: 7, origin: "recommended" });
    // AI 순위를 기다리는 동안 - 지금 고름에서 나무로 고른 섹션만, 추천 · 가리킨 카드로는 보내지 않는다
    expect(enter({ isAiWaiting: true })).toEqual({ nodeId: 3, origin: "human" });
    expect(enter({ pointed: candidates[1], isAiWaiting: true })).toEqual({ nodeId: 3, origin: "human" });
    expect(enter({ isAiWaiting: true, pickedForSubject: false })).toBeNull();
    expect(enter({ isAiWaiting: true, pickedNodeId: null })).toBeNull();
    expect(enter({ pointed: candidates[1], isLoading: true })).toBeNull();
  });

  it("treats a tree pick the To-be find hides as no pick - Enter falls back as if nothing was picked, and the pick comes back when the find is cleared", () => {
    const candidates = [{ node_id: 7, basis: ["text" as const] }];
    const found = new Set([7, 8]);
    const enter = (pickedNodeId: number | null) => pickEnterTarget({ candidates, isLoading: false, pickedNodeId, pickedForSubject: true, pointed: undefined, isAiWaiting: false });

    expect(readFoundPick(3, null, false)).toBe(3);
    expect(readFoundPick(8, found, false)).toBe(8);
    expect(readFoundPick(3, found, false)).toBeNull();
    expect(readFoundPick(null, found, false)).toBeNull();
    // 찾는 동안 걸러 보이는 나무에서 누른 고름(위 마디 · 펼친 "⋯ n hidden")은 그 찾기가 숨긴 것이 아니다
    expect(readFoundPick(3, found, true)).toBe(3);
    expect(enter(readFoundPick(3, found, false))).toEqual({ nodeId: 7, origin: "recommended" });
    expect(pickEnterTarget({ candidates: [], isLoading: false, pickedNodeId: readFoundPick(3, found, false), pickedForSubject: true, pointed: undefined, isAiWaiting: true })).toBeNull();
    expect(enter(readFoundPick(3, null, false))).toEqual({ nodeId: 3, origin: "human" });
  });

  it("names the origin by the basis: ai when the AI ranked it, recommended otherwise (N12-R8)", () => {
    const ai = { node_id: 9, basis: ["ai" as const, "text" as const] };

    expect(getCandidateOrigin(ai)).toBe("ai");
    expect(getCandidateOrigin({ node_id: 7, basis: ["text", "prev"] })).toBe("recommended");
    expect(pickAssignTarget({ candidates: [ai], isLoading: false, pickedNodeId: null, pickedForSubject: false })).toEqual({ nodeId: 9, origin: "ai" });
  });

  it("draws the AI ranking when it arrives, except for a group the person already sent (N12-R11)", () => {
    const text = [{ node_id: 1, basis: ["text" as const] }, { node_id: 2, basis: ["text" as const] }];
    const merged = [{ node_id: 2, basis: ["ai" as const, "text" as const] }, { node_id: 1, basis: ["text" as const] }];
    const shown = new Map([[101, text], [102, text]]);
    const incoming = new Map([[101, merged], [102, merged], [103, merged]]);

    const next = keepShownCandidates(shown, incoming, (groupId) => groupId === 102);

    expect(next.get(101)).toBe(merged); // 아직 보내지 않은 묶음 - AI 먼저로 바뀐다
    expect(next.get(102)).toBe(text); // 보낸 묶음 - 앞에 보인 후보 그대로
    expect(next.get(103)).toBe(merged); // 처음 받는 묶음은 그대로 그린다
    // 글자 겹침끼리의 바뀜(앞 묶음 가산 등)은 보낸 묶음이어도 새 답을 그린다 - 막는 것은 AI가 막 도착한 때뿐이다
    const reordered = [...text].reverse();
    expect(keepShownCandidates(shown, new Map([[102, reordered]]), () => true).get(102)).toBe(reordered);
  });

  it("keeps a tree pick with the pick after Shift widens it and moves the cursor", () => {
    const picked = { ...EMPTY_PICK, cursor: 101, anchor: 101, groups: [101] };
    const widened = { ...picked, cursor: 102, groups: [101, 102] };

    expect(isPickedForSubject(picked, 101)).toBe(true);
    expect(isPickedForSubject(widened, 101)).toBe(true);
    expect(isPickedForSubject({ ...EMPTY_PICK, cursor: 103, anchor: 103, groups: [103] }, 101)).toBe(false);
    expect(isPickedForSubject(picked, null)).toBe(false);
  });

  it("hands the tree pick to the Preview when no As-is is picked, but not when another group is", () => {
    const picked = { ...EMPTY_PICK, cursor: 101, anchor: 101, groups: [101] };
    const other = { ...EMPTY_PICK, cursor: 103, anchor: 103, groups: [103] };

    expect(readPreviewPickedNodeId(EMPTY_PICK, null, 7)).toBe(7); // As-is 없는 묶음 - Preview는 짚되
    expect(isPickedForSubject(EMPTY_PICK, null)).toBe(false); // 보내기는 막힌 채(pickEnterTarget이 읽는 값)
    expect(readPreviewPickedNodeId(picked, 101, 7)).toBe(7);
    expect(readPreviewPickedNodeId(other, 101, 7)).toBeNull();
    expect(readPreviewPickedNodeId(EMPTY_PICK, null, null)).toBeNull();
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

describe("unchanged chip and counts", () => {
  it("reads the chip from what the server judged", () => {
    expect(describeUnchanged(judged(1, { state: "same", matched: 3, total: 3, override: null }))).toEqual({ tone: "same", labelKey: "assign.unchanged.same", params: { matched: 3, total: 3 }, byHuman: false });
    expect(describeUnchanged(judged(2, { state: "changed", matched: 2, total: 3, override: null }))).toMatchObject({ tone: "changed", labelKey: "assign.unchanged.changedCount", params: { matched: 2, total: 3 }, byHuman: false });
    // 사람이 바뀜으로 둔 행(요약을 썼다)은 기계 수 없이 Changed와 "사람이 고침"
    expect(describeUnchanged(judged(3, { state: "changed", matched: 3, total: 3, override: "changed" }))).toMatchObject({ tone: "changed", labelKey: "assign.unchanged.changed", byHuman: true });
    expect(describeUnchanged(judged(4, { state: "same", matched: 2, total: 3, override: "unchanged" }))).toMatchObject({ tone: "same", byHuman: true });
    expect(describeUnchanged(judged(5, null))).toBeNull();
  });

  it("counts the changed rows and those the server marked without a justification", () => {
    const rows = [
      judged(1, { state: "same", matched: 1, total: 1, override: null }),
      judged(2, { state: "changed", matched: 0, total: 1, override: null }),
      judged(3, { state: "changed", matched: 0, total: 1, override: null }, "Wording."),
      judged(4, null),
    ];

    expect(countChangedRows(rows)).toEqual({ changed: 2, noJustification: 1 });
  });

  it("filters the groups whose rows changed, with or without a justification", () => {
    const rows = new Map([
      [5, judged(5, { state: "changed", matched: 1, total: 2, override: null })],
      [6, judged(6, { state: "changed", matched: 1, total: 2, override: null }, "Done.")],
      [7, judged(7, { state: "same", matched: 2, total: 2, override: null })],
      [8, judged(8, { state: "changed", matched: 0, total: 2, override: null })],
    ]);
    const entries = listGroupEntries([{ id: 1, doc_no: "SOP-QA-0101", version: "1", title: "", last_edit_id: null, tables: [], groups: [101, 102, 103, 104, 105].map((id) => ({ id, key: String(id), heading_text: "", n_content_lines: 1, lines: [] })) }]);
    const sent = states(
      state(101, "assigned", [target(2, "group", "node", 5)]),
      state(102, "assigned", [target(2, "group", "node", 6)]),
      state(103, "assigned", [target(2, "group", "node", 7)]),
      // 줄 하나만 바뀐 행으로 갔다 - 줄마다의 풀이에서도 찾는다
      state(104, "split", [target(2, "group", "node", 7)], { 1: [target(2, "group", "node", 7)], 2: [target(4, "line", "node", 5)] }),
      // 문서째 보내 물려받은 바뀐 행 - 이 묶음에서는 고칠 수 없어 거름에 걸리지 않는다
      state(105, "assigned", [target(2, "document", "node", 8)]),
    );
    const ids = (filter: "changed" | "changedNoJustification") => findAsisMatches(entries, sent, filter, null, rows).order;

    expect(ids("changed")).toEqual([101, 102, 104]);
    expect(ids("changedNoJustification")).toEqual([101, 104]);
    // 칩 옆의 수는 그 거름이 보이는 묶음 수다
    expect(countStateFilters(entries, sent, rows)).toMatchObject({ all: 5, split: 1, changed: 3, changedNoJustification: 2 });
  });

  it("counts for each filter chip the groups that filter shows, leaving out groups with no content", () => {
    const entries = listGroupEntries([{ id: 1, doc_no: "SOP-QA-0101", version: "1", title: "", last_edit_id: null, tables: [], groups: [101, 102, 103, 104, 105, 106].map((id) => ({ id, key: String(id), heading_text: "", n_content_lines: 1, lines: [] })) }]);
    const mixed = states(
      state(101, "unassigned"),
      state(102, "assigned", [target(2, "group")]),
      state(103, "assigned", [target(null, "group", "deleted")]),
      state(104, "split", [], { 1: [target(2, "line")], 2: [target(4, "line")] }),
      // 일부만 보낸 묶음은 Unassigned와 Split 양쪽에서 보인다
      state(105, "partial", [], { 1: [target(2, "line")], 2: [] }),
      state(106, "empty"),
    );

    const counts = countStateFilters(entries, mixed);

    expect(counts).toEqual({ all: 5, unassigned: 2, split: 2, deleted: 1, changed: 0, changedNoJustification: 0, breaks: 0 });
    for (const filter of STATE_FILTERS) {
      if (filter !== "all") expect(counts[filter], filter).toBe(findAsisMatches(entries, mixed, filter, null).order.length);
    }
  });

  it("filters and counts the groups the server marked with a number jump, even a group with no content", () => {
    const jump = (prevKey: string) => ({ line_id: 1, text: "", table_index: null, prev_line_id: 2, prev_text: "", prev_key: prevKey, prev_table_index: null });
    const groups = [
      { id: 101, key: "15.0", heading_text: "", n_content_lines: 1, lines: [] },
      { id: 102, key: "1", heading_text: "", n_content_lines: 1, lines: [], breaks: [jump("15.0")] },
      { id: 103, key: "4.1", heading_text: "", n_content_lines: 1, lines: [] },
      // 내용 줄이 없는 묶음이어도 서버가 짚었으면 번호 튐 거름에 든다(상태 거름의 수에는 들지 않는다)
      { id: 104, key: "2", heading_text: "", n_content_lines: 0, lines: [], breaks: [jump("4.1")] },
    ];
    const entries = listGroupEntries([{ id: 1, doc_no: "SOP-QA-0115", version: "1", title: "", last_edit_id: null, tables: [], groups }]);
    const mixed = states(state(101, "unassigned"), state(102, "assigned", [target(2, "group")]), state(103, "unassigned"), state(104, "empty"));

    const found = findAsisMatches(entries, mixed, "breaks", null);
    const counts = countStateFilters(entries, mixed);

    expect(found.order).toEqual([102, 104]);
    expect(counts.breaks).toBe(2);
    expect(counts.all).toBe(3);
    expect(HIDDEN_WHEN_EMPTY.has("breaks")).toBe(true);
    expect(findAsisMatches(entries, mixed, "breaks", parseSearchQuery("4.1")).order).toEqual([]); // 찾기와 함께 걸린다
  });

  it("puts the re-judged state of untouched rows into the view", () => {
    const view = buildMappingView({ ...MAPPINGS, rows: [judged(1, { state: "changed", matched: 1, total: 2, override: null })] });
    const after: Unchanged = { state: "same", matched: 1, total: 1, override: null, no_justification: false };

    const next = applyMappingWrite(view, { revision: 8, changed: true, rows_changed: [], rows_deleted: [], documents: [], groups: [], unchanged: { "1": after, "99": null } });

    expect(next.rows.get(1)?.unchanged).toEqual(after);
    expect(next.rowsBySource.get("group:101")?.[0].unchanged).toEqual(after);
    expect(next.rows.has(99)).toBe(false);
  });

  it("builds the edit command for a flip and the replace command for a justification", () => {
    // 같은 글 · 앞뒤 공백은 서버가 본다(normalize_justification · ExtraText가 걷는다) - 친 글 그대로 보낸다
    expect(buildJustificationReplaceCommand("Old reason.", "  New reason. ")).toEqual({ type: "justification_replace", from: "Old reason.", to: "  New reason. " });
    expect(buildJustificationReplaceCommand("Old reason.", "Line one.\nLine two.")).toEqual({ type: "justification_replace", from: "Old reason.", to: "Line one.\nLine two." });
    expect(buildOverrideCommand(7, "unchanged")).toEqual({ type: "save", ops: [{ op: "edit", mapping_id: 7, unchanged_override: "unchanged" }], sources: [], pick: null });
  });
});

describe("compare rows", () => {
  it("marks the changed words of an order pair on both sides", () => {
    expect(diffWords("Wait until the display is stable.", "Wait until the display is stable for 10 s.")).toEqual({
      before: [{ text: "Wait until the display is ", changed: false }, { text: "stable.", changed: true }],
      after: [{ text: "Wait until the display is ", changed: false }, { text: "stable for 10 s.", changed: true }],
    });
    expect(diffWords("Same words", "Same  words")).toEqual({ before: [{ text: "Same words", changed: false }], after: [{ text: "Same  words", changed: false }] });
  });

  it("turns the pairs into rows - anchors plain, order pairs with word differences, unpaired lines alone", () => {
    const compare: MappingCompare = {
      state: "changed", machine_state: "changed", override: null, matched: 2, total: 3,
      asis: [{ line_id: 1, document_id: 1, text: "Zero the balance.", icon_tokens: [] }, { line_id: 2, document_id: 1, text: "Wait until stable.", icon_tokens: [{ at: 0, md5: "a".repeat(32), name: "Caution" }] }],
      tobe: [
        { line_id: 11, node_id: 2, node_label: "1.2", document_id: 5, text: "Zero the balance.", icon_tokens: [] },
        { line_id: 12, node_id: 3, node_label: "A", document_id: 5, text: "Wait until steady.", icon_tokens: [] },
        { line_id: null, node_id: 2, node_label: "1.2", document_id: 5, text: "Zero", icon_tokens: [] },
      ],
      pairs: [
        { asis_index: 0, tobe_index: 0, asis_line_id: 1, tobe_line_id: 11, basis: "same" },
        { asis_index: 1, tobe_index: 1, asis_line_id: 2, tobe_line_id: 12, basis: "order" },
        { asis_index: null, tobe_index: 2, asis_line_id: null, tobe_line_id: null, basis: "none" },
      ],
    };

    const rows = buildCompareRows(compare);

    expect(rows.map((item) => item.basis)).toEqual(["same", "order", "none"]);
    expect(rows[0]).toEqual({ basis: "same", asis: [{ text: "Zero the balance.", changed: false }], tobe: [{ text: "Zero the balance.", changed: false }], tobeLabel: "1.2", asisIcons: null, tobeIcons: null });
    expect(rows[1].tobe).toEqual([{ text: "Wait until ", changed: false }, { text: "steady.", changed: true }]);
    // 판정이 견준 아이콘(N6-R8) - 그 줄의 문서와 함께 칩 재료로
    expect([rows[1].asisIcons, rows[1].tobeIcons]).toEqual([{ tokens: [{ at: 0, md5: "a".repeat(32), name: "Caution" }], documentId: 1 }, null]);
    expect(rows[2]).toMatchObject({ asis: null, tobeLabel: "1.2" });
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
