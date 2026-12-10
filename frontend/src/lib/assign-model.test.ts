// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { MappingCompare, MappingRow, Mappings, ParagraphState, ResolvedTarget, Unchanged } from "./api-assign";
import type { SideDocument } from "./api-paragraphs";
import {
  canClearSource,
  isSamePickedLines,
  EMPTY_PICK,
  HIDDEN_WHEN_EMPTY,
  STATE_FILTERS,
  applyMappingWrite,
  armLineParagraph,
  buildClearCommand,
  buildCompareRows,
  buildDocumentChip,
  buildExactSendCommand,
  buildJustificationReplaceCommand,
  buildLineChip,
  buildMappingView,
  buildOverrideCommand,
  buildParagraphChip,
  buildParagraphChips,
  buildRemoveTargetCommand,
  buildSendCommand,
  clickLine,
  extendLines,
  clickParagraph,
  buildSendTargets,
  countChangedRows,
  countDocumentProgress,
  countProgress,
  countSourcesByTarget,
  countStateFilters,
  describeTargets,
  describeUnchanged,
  diffWords,
  extendPick,
  formatLineTargetLabel,
  filterPhrases,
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
  listNoJustificationParagraphs,
  listPendingParagraphIds,
  listPendingPicks,
  listPickSources,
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
  readTargetSelection,
  sortChips,
  type AssignCommand,
} from "./assign-model";
import { buildParagraphIndex, formatParagraphLabel, formatParagraphLabelWithDoc, listParagraphInfos, type ParagraphInfo } from "./paragraph-model";
import { makeDocument, makeLine, makeParagraph, type ParagraphSpec } from "./paragraph-test-data";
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
const state = (id: number, name: ParagraphState["state"], targets: ResolvedTarget[] = [], line_targets: ParagraphState["line_targets"] = null, document_id = 1): ParagraphState => ({
  id, document_id, state: name, hidden: false, targets, line_targets,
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
    let pick = clickLine(EMPTY_PICK, 9, lines, 2, { shift: false, ctrl: false });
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

    expect(listPickSources(pick)).toEqual([1, 2, 3, 4, 5].map((id) => ({ kind: "paragraph", id })));
  });

  it("click picks one, Shift+click a range, Ctrl+click toggles one", () => {
    const none = { shift: false, ctrl: false };
    let pick = clickParagraph(EMPTY_PICK, ORDER, 102, none);
    expect(pick).toEqual(pickParagraph(102));
    pick = clickParagraph(pick, ORDER, 201, { shift: true, ctrl: false });
    expect(pick.paragraphs).toEqual([102, 103, 201]);
    pick = clickParagraph(pickParagraph(103), ORDER, 101, { shift: false, ctrl: true });
    expect(pick).toMatchObject({ cursor: 101, paragraphs: [101, 103] }); // 목록 차례로
    pick = clickParagraph(pick, ORDER, 101, { shift: false, ctrl: true });
    expect(pick).toMatchObject({ cursor: 103, paragraphs: [103] });
    expect(clickParagraph(pick, ORDER, 103, { shift: false, ctrl: true })).toEqual(EMPTY_PICK);
  });

  it("clicking lines picks lines of one paragraph, and they become the sources", () => {
    const lines = [1002, 1003];
    let pick = clickLine(pickParagraph(101), 102, lines, 1002, { shift: false, ctrl: false });
    expect(pick).toMatchObject({ cursor: 102, paragraphs: [102], lines: [1002] });
    expect(listPickSources(pick)).toEqual([{ kind: "line", id: 1002 }]);
    // 고를 수 있어도 내용 줄이 아닌 줄(그림 · 캡션)은 보내지 않는다(L-objline)
    expect(listPickSources({ ...pick, lines: [1002, 1003] }, (id) => id !== 1003)).toEqual([{ kind: "line", id: 1002 }]);
    expect(listPickSources({ ...pick, lines: [1003] }, (id) => id !== 1003)).toEqual([]);
    pick = clickLine(pick, 102, lines, 1003, { shift: true, ctrl: false });
    expect(pick.lines).toEqual([1002, 1003]);
    pick = clickLine(pick, 102, lines, 1002, { shift: false, ctrl: true });
    expect(pick.lines).toEqual([1003]);
    // 문단을 옮기면 줄 고름은 비고 문단이 대상이다
    expect(listPickSources(moveCursor(pick, ORDER, 1))).toEqual([{ kind: "paragraph", id: 103 }]);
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
    const pick = { ...pickParagraph(102), paragraphs: [101, 102, 103] };

    expect(keepVisiblePick(pick, [102, 103]).paragraphs).toEqual([102, 103]);
    expect(keepVisiblePick(pick, [101, 103])).toEqual(EMPTY_PICK);
    expect(keepVisiblePick(pick, ORDER)).toBe(pick);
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

  it("clips a long line to 80 characters at a word boundary", () => {
    const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
    const seed = readFindLineSeed(buildInfo([[5000, long]]), [5000], null);
    expect(seed !== null && seed.length <= 80 && long.startsWith(seed) && long[seed.length] === " ").toBe(true);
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
  it("draws no chip for an unassigned paragraph and puts the to-do first (D7 · D8)", () => {
    const tones = (...args: Parameters<typeof buildParagraphChips>) => buildParagraphChips(...args).map((chip) => chip.tone);

    expect(tones(state(1, "unassigned"), undefined, INDEX, false)).toEqual([]);
    expect(tones(undefined, undefined, INDEX, false)).toEqual([]);
    expect(tones(state(1, "assigned", [target(2, "paragraph")]), undefined, INDEX, true)).toEqual(["noJustification", "node"]);
    expect(tones(state(1, "split", [target(2, "paragraph")]), undefined, INDEX, true)).toEqual(["noJustification", "split"]);
    expect(tones(state(1, "assigned", [target(null, "paragraph", "deleted")]), undefined, INDEX, false)).toEqual(["deleted"]);
    // 보낸 것은 응답 전에도 먼저 보인다 - 미배정 문단에 보낸 칩
    expect(tones(state(1, "unassigned"), { mode: "set", targets: [{ kind: "paragraph", id: 2 }] }, INDEX, false)).toEqual(["node"]);
  });

  it("puts Target removed first with who removed which document, and drops it once the person sends again (D25)", () => {
    const removal = { document_name: "WI-QA-0202", at: "2026-12-04T09:00:00+09:00", actor: "qa.member" };
    const removed: ParagraphState = { ...state(1, "unassigned"), target_removed: removal };
    const partial: ParagraphState = { ...state(1, "partial"), target_removed: removal };

    expect(buildParagraphChips(removed, undefined, INDEX, false)).toEqual([{ tone: "targetRemoved", label: "", more: 0, inherited: null, isPending: false, removal }]);
    expect(buildParagraphChips(partial, undefined, INDEX, true).map((chip) => chip.tone)).toEqual(["targetRemoved", "noJustification", "partial"]);
    // 서버가 까닭을 보내지 않으면 칩도 없다 - 화면이 셈하지 않는다
    expect(buildParagraphChips({ ...state(1, "unassigned"), target_removed: null }, undefined, INDEX, false)).toEqual([]);
    // 새로 보낸 것은 응답 전에도 먼저 보이고 까닭은 내린다 - 지우기(clear)는 서버 답을 기다린다
    expect(buildParagraphChips(removed, { mode: "set", targets: [{ kind: "paragraph", id: 2 }] }, INDEX, false).map((chip) => chip.tone)).toEqual(["node"]);
    expect(buildParagraphChips(removed, { mode: "clear", targets: [] }, INDEX, false).map((chip) => chip.tone)).toEqual(["targetRemoved"]);
  });

  it("orders every mark the D8 way, Target removed first", () => {
    const chip = (tone: Parameters<typeof sortChips>[0][number]["tone"]) => ({ tone, label: "", more: 0, inherited: null, isPending: false });

    expect(sortChips(["node", "split", "targetRemoved", "noJustification", "deleted"].map((tone) => chip(tone as never))).map((item) => item.tone)).toEqual(["targetRemoved", "noJustification", "split", "node", "deleted"]);
  });

  it("asks for a justification only for the paragraph's own rows the server marked no_justification", () => {
    const changed: Unchanged = { state: "changed", matched: 1, total: 2, override: null, no_justification: true };
    // 서버가 보낸 판정(is_changed_without_justification)을 흉내 낸다 - 사유를 쓴 행은 no_justification이 아니다
    const mapping = (id: number, justification: string, unchanged: Unchanged | null): MappingRow => ({
      id, source_kind: "paragraph", source_id: 1, target_kind: "paragraph", target_paragraph_id: 2, position: 0, justification_extra: justification,
      unchanged_override: null, origin: "human", updated_by: "qa.member", updated_at: "2026-12-04T09:00:00+09:00", unchanged: unchanged && { ...unchanged, no_justification: justification === "" },
    });
    const rows = new Map([[11, mapping(11, "", changed)], [12, mapping(12, "Moved the note.", changed)], [13, mapping(13, "", null)], [14, mapping(14, "", changed)]]);
    const paragraphs = [
      state(1, "assigned", [target(2, "paragraph", "paragraph", 11)]),
      state(2, "assigned", [target(2, "paragraph", "paragraph", 12)]),
      state(3, "assigned", [target(2, "paragraph", "paragraph", 13)]),
      // 문서째 보낸 행은 그 문단의 것이 아니다(거름 No justification과 같다)
      state(4, "assigned", [target(2, "document", "paragraph", 14)]),
    ];

    expect([...listNoJustificationParagraphs(paragraphs, rows)]).toEqual([1]);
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
      revision: 8, changed: true, rows_changed: [row(4, 102, 4)], rows_deleted: [2], unchanged: {},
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

  it("removes one of several targets by setting the rest, and clears when it was the last", () => {
    const source = { kind: "paragraph" as const, id: 101 };
    const rows = [row(1, 101, 2, 0), row(2, 101, 12, 1)];

    const removed = buildRemoveTargetCommand(source, rows, 1);

    expect(removed.type === "save" && removed.ops).toEqual([{ op: "set", sources: [source], targets: [{ kind: "paragraph", id: 12 }] }]);
    expect(buildRemoveTargetCommand(source, [row(3, 101, null)], 3)).toEqual(buildClearCommand([source]));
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
    const command = buildExactSendCommand([
      { paragraph_id: 201, target_paragraph_id: 7 },
      { paragraph_id: 202, target_paragraph_id: 8 },
    ]);

    const pending = listPendingPicks([command]);

    expect(pending.get("paragraph:201")).toEqual({ mode: "set", targets: [{ kind: "paragraph", id: 7 }] });
    expect(pending.get("paragraph:202")?.targets).toEqual([{ kind: "paragraph", id: 8 }]);
    expect([...listPendingParagraphIds([command])]).toEqual([201, 202]);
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
  const start = (paragraph: string | null, doc: string | null = null) => readStartView({ paragraph, doc }, DOCS, [WI, SOP]);

  it("picks the paragraph named in ?paragraph= when this screen has it", () => {
    expect(start("102")).toEqual({ pick: pickParagraph(102), scrollTo: { selector: '[data-testid="assign-para-102"]', block: "nearest" }, tobeDocumentId: null });
    expect(start("999").pick).toEqual(EMPTY_PICK);
    expect(start("1e2").pick).toEqual(EMPTY_PICK);
    expect(start(null)).toEqual({ pick: EMPTY_PICK, scrollTo: null, tobeDocumentId: null });
  });

  it("opens an As-is document from ?doc= on its first paragraph, its head at the top of the left column", () => {
    expect(start(null, "2")).toEqual({ pick: pickParagraph(201), scrollTo: { selector: '[data-testid="assign-doc-2"]', block: "start" }, tobeDocumentId: null });
    expect(start(null, "1").pick).toEqual(pickParagraph(101));
  });

  it("skips a hidden first paragraph when it opens a document", () => {
    const hiddenFirst = { ...DOCS[0], paragraphs: DOCS[0].paragraphs.map((paragraph) => (paragraph.id === 101 ? { ...paragraph, hidden: true } : paragraph)) };

    expect(readStartView({ paragraph: null, doc: "1" }, [hiddenFirst], []).pick).toEqual(pickParagraph(102));
  });

  it("opens a To-be document from ?doc= in the right tree and picks nothing", () => {
    expect(start(null, "51")).toEqual({ pick: EMPTY_PICK, scrollTo: { selector: '[data-testid="assign-doc-51"]', block: "start" }, tobeDocumentId: 51 });
  });

  it("lets ?paragraph= win over ?doc= and ignores a document this screen does not have", () => {
    expect(start("102", "51")).toEqual(start("102"));
    expect(start("999", "2").pick).toEqual(pickParagraph(201)); // 없는 문단이면 문서로
    expect(start(null, "999")).toEqual(start(null));
    expect(start(null, "x2")).toEqual(start(null));
    // 문단이 없는 As-is 문서는 왼쪽 나무에 머리가 없다 - 고르지도 굴리지도 않는다
    expect(readStartView({ paragraph: null, doc: "3" }, [...DOCS, { ...DOCS[1], id: 3, paragraphs: [], lines: [] }], [])).toEqual(start(null));
  });
});

describe("readOriginalPick", () => {
  it("shows the cursor paragraph's document and paints every line of the paragraph", () => {
    expect(readOriginalPick(pickParagraph(102), ASIS_INDEX)).toEqual({ document: DOCS[0], lineIds: [1002, 1003] });
  });

  it("paints only the picked lines when lines are picked", () => {
    expect(readOriginalPick({ ...pickParagraph(102), lines: [1003], lineAnchor: 1003 }, ASIS_INDEX)).toEqual({ document: DOCS[0], lineIds: [1003] });
  });

  it("puts the cursor paragraph first among several paragraphs and leaves out paragraphs of other documents", () => {
    // Shift로 101부터 201까지 넓혔다 - 커서는 다른 문서의 201이다
    const wide = { cursor: 201, anchor: 101, paragraphs: [101, 102, 103, 201], lines: [], lineAnchor: null };
    expect(readOriginalPick(wide, ASIS_INDEX)).toEqual({ document: DOCS[1], lineIds: [2001] });
    const back = { cursor: 101, anchor: 103, paragraphs: [101, 102, 103], lines: [], lineAnchor: null };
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

  it("filters the paragraphs whose rows changed, with or without a justification", () => {
    const rows = new Map([
      [5, judged(5, { state: "changed", matched: 1, total: 2, override: null })],
      [6, judged(6, { state: "changed", matched: 1, total: 2, override: null }, "Done.")],
      [7, judged(7, { state: "same", matched: 2, total: 2, override: null })],
      [8, judged(8, { state: "changed", matched: 0, total: 2, override: null })],
    ]);
    const infos = plainInfos([101, 102, 103, 104, 105]);
    const sent = states(
      state(101, "assigned", [target(2, "paragraph", "paragraph", 5)]),
      state(102, "assigned", [target(2, "paragraph", "paragraph", 6)]),
      state(103, "assigned", [target(2, "paragraph", "paragraph", 7)]),
      // 줄 하나만 바뀐 행으로 갔다 - 줄마다의 풀이에서도 찾는다
      state(104, "split", [target(2, "paragraph", "paragraph", 7)], { 1: [target(2, "paragraph", "paragraph", 7)], 2: [target(4, "line", "paragraph", 5)] }),
      // 문서째 보내 물려받은 바뀐 행 - 이 문단에서는 고칠 수 없어 거름에 걸리지 않는다
      state(105, "assigned", [target(2, "document", "paragraph", 8)]),
    );
    const ids = (filter: "changed" | "changedNoJustification") => findAsisMatches(infos, sent, filter, null, rows).order;

    expect(ids("changed")).toEqual([101, 102, 104]);
    expect(ids("changedNoJustification")).toEqual([101, 104]);
    // 칩 옆의 수는 그 거름이 보이는 문단 수다
    expect(countStateFilters(infos, sent, rows)).toMatchObject({ all: 5, split: 1, changed: 3, changedNoJustification: 2 });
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

    expect(counts).toEqual({ all: 5, unassigned: 2, split: 2, deleted: 1, changed: 0, changedNoJustification: 0, breaks: 0 });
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

    const next = applyMappingWrite(view, { revision: 8, changed: true, rows_changed: [], rows_deleted: [], documents: [], paragraphs: [], unchanged: { "1": after, "99": null } });

    expect(next.rows.get(1)?.unchanged).toEqual(after);
    expect(next.rowsBySource.get("paragraph:101")?.[0].unchanged).toEqual(after);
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
        { line_id: 11, paragraph_id: 2, paragraph_label: "1.2", document_id: 5, text: "Zero the balance.", icon_tokens: [] },
        { line_id: 12, paragraph_id: 3, paragraph_label: "A", document_id: 5, text: "Wait until steady.", icon_tokens: [] },
        { line_id: 13, paragraph_id: 2, paragraph_label: "1.2", document_id: 5, text: "Zero", icon_tokens: [] },
      ],
      pairs: [
        { asis_index: 0, tobe_index: 0, asis_line_id: 1, tobe_line_id: 11, basis: "same" },
        { asis_index: 1, tobe_index: 1, asis_line_id: 2, tobe_line_id: 12, basis: "order" },
        { asis_index: null, tobe_index: 2, asis_line_id: null, tobe_line_id: 13, basis: "none" },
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

describe("readTargetSelection", () => {
  const multi = { cursor: 3, anchor: 1, paragraphs: [1, 2, 3], lines: [], lineAnchor: null };

  it("is the picked paragraphs while the picked target is one of them, minus the ones not shown", () => {
    expect(readTargetSelection(multi, 3, [1, 2, 3, 4])).toEqual([1, 2, 3]);
    expect(readTargetSelection(multi, 3, [1, 3])).toEqual([1, 3]);
  });

  it("falls back to the picked target alone, or nothing", () => {
    expect(readTargetSelection(multi, 7, [1, 2, 3, 7])).toEqual([7]);
    expect(readTargetSelection({ ...multi, paragraphs: [3] }, 3, [3])).toEqual([3]);
    expect(readTargetSelection(multi, null, [1, 2, 3])).toEqual([]);
  });
});

describe("canClearSource", () => {
  const target = (via: "document" | "paragraph" | "line"): ResolvedTarget => ({ kind: "paragraph", paragraph_id: 9, via, mapping_id: 1 });
  const state = (targets: ResolvedTarget[], lineTargets: Record<string, ResolvedTarget[]> | null = null): ParagraphState => ({ id: 1, document_id: 1, state: "assigned", hidden: false, targets, line_targets: lineTargets });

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

  it("removing one target keeps the line targets left as lines", () => {
    const rows = [
      { ...row(1, 5, 11), target_kind: "line" as const, target_paragraph_id: null, target_line_id: 111 },
      row(2, 5, 12),
    ];
    const command = buildRemoveTargetCommand({ kind: "paragraph", id: 5 }, rows, 2);
    expect(command).toMatchObject({ ops: [{ op: "set", targets: [{ kind: "line", id: 111 }] }] });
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
