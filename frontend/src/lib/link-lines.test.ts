// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParagraphState, RecommendCandidate, ResolvedTarget } from "./api-assign";
import { pickEnterTarget } from "./assign-model";
import {
  NO_LINKS,
  buildLinkPath,
  buildTobeShown,
  buildRowIndex,
  listSpaceMarks,
  findTobeAnchor,
  getAnchorKey,
  getAsisAnchorKey,
  selectAsisAnchor,
  selectTobeAnchor,
  listSentOrigins,
  listHoverEnds,
  listSentTargetIds,
  parseAnchorKey,
  planLinkPaint,
  placeLinkChips,
  readAnchorDepth,
  readLinkTone,
  isLinkFlowing,
  planRowScroll,
  planRevealScroll,
  shouldFollow,
  planTobeLinks,
  type LinkEnd,
  type LinkMeasure,
} from "./link-lines";

import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";
import { planParagraphRows, type TreeView } from "./tree-model";

// WI: Chapter 1(1) › 1.1(2) · 1.2(3) › A(4) / Chapter 2(5) › 2.1(6). SOP: 4(10) · 5(11)
const WI = makeDocument(50, "tobe", "WI-QA-0201", [
  { id: 1, level: 1, label: "Chapter 1" },
  { id: 2, level: 2, label: "1.1" },
  { id: 3, level: 2, label: "1.2" },
  { id: 4, level: 3, label: "A" },
  { id: 5, level: 1, label: "Chapter 2" },
  { id: 6, level: 2, label: "2.1" },
]);
const SOP = makeDocument(51, "tobe", "SOP-QA-0101", [
  { id: 10, level: 1, label: "4" },
  { id: 11, level: 1, label: "5" },
]);
const INDEX = buildParagraphIndex([WI, SOP]);
const VIEW: TreeView = { folds: { paragraphs: new Set(), documents: new Set() }, keep: null, showHidden: false };
const ALL_ROWS = planParagraphRows([WI, SOP], INDEX, VIEW).items;
const SHOWN = buildTobeShown(ALL_ROWS, false);
/** 그린 To-be 줄 - 접은 문단 · 접은 문서 · 문서 거름 · 거름 보기(맞는 문단) */
const shownOf = ({ folded = [], closed = [], only = null, matches = null }: { folded?: number[]; closed?: number[]; only?: number[] | null; matches?: number[] | null }, isSearching = false) =>
  buildTobeShown(
    planParagraphRows([WI, SOP], INDEX, {
      ...VIEW,
      folds: { paragraphs: new Set(folded), documents: new Set(closed) },
      documentIds: only === null ? null : new Set(only),
      ...(matches === null ? {} : { filter: { matches: new Set(matches), openedGaps: new Set<number>() } }),
    }).items,
    isSearching,
  );

const target = (paragraph_id: number | null, kind: ResolvedTarget["kind"] = "paragraph", via: ResolvedTarget["via"] = "paragraph"): ResolvedTarget => ({ kind, paragraph_id, via, mapping_id: 1 });
const own = (paragraph_id: number): ResolvedTarget => target(paragraph_id, "paragraph", "line");
const G7 = { kind: "paragraph", id: 7 } as const;
const state = (id: number, name: ParagraphState["state"], targets: ResolvedTarget[] = [], line_targets: ParagraphState["line_targets"] = null): ParagraphState => ({
  id, document_id: 1, state: name, hidden: false, targets, line_targets, cards: [],
});
const cands = (...ids: number[]): RecommendCandidate[] => ids.map((paragraph_id) => ({ paragraph_id, basis: ["text"] }));
const plan = (extra: Partial<Parameters<typeof planTobeLinks>[0]> = {}) =>
  planTobeLinks({ cursorParagraphId: 7, cursorKey: "7.2.1", state: undefined, candidates: [], pickedTargetId: null, index: INDEX, shown: SHOWN, ...extra });

describe("listSentTargetIds", () => {
  it("reads the target paragraphs the server resolved, each once in first-seen order, from every line when lines have their own targets", () => {
    expect(listSentTargetIds(undefined)).toEqual([]);
    expect(listSentTargetIds(state(7, "assigned", [target(3), target(10), target(3)]))).toEqual([3, 10]);
    expect(listSentTargetIds(state(7, "assigned", [target(null, "deleted")]))).toEqual([]);
    expect(listSentTargetIds(state(7, "split", [target(3)], { "1": [target(6)], "2": [target(3)] }))).toEqual([6, 3]);
    expect(listSentTargetIds(state(7, "empty", [target(3)]))).toEqual([]);
  });
});

describe("listSentOrigins (P8)", () => {
  // 문단 7 → 3, 줄 21은 문단을 따르고(via paragraph), 줄 22는 자기 대상 6(via line), 줄 23은 자기 대상 3(문단과 같은 문단)
  const split = state(7, "split", [target(3)], { "21": [target(3)], "22": [own(6)], "23": [own(3)] });

  it("starts a line of its own at that line and the paragraph's target at the paragraph row, one start per target paragraph", () => {
    expect(listSentOrigins(split, true)).toEqual([{ targetId: 3, origin: G7 }, { targetId: 6, origin: { kind: "line", id: 22 } }]);
  });

  it("starts everything at the paragraph row while the paragraph's lines are folded", () => {
    expect(listSentOrigins(split, false)).toEqual([{ targetId: 3, origin: G7 }, { targetId: 6, origin: G7 }]);
  });

  it("reads lines with no per-line answer, inherited lines and empty paragraphs as the paragraph's", () => {
    expect(listSentOrigins(state(7, "assigned", [target(3, "paragraph", "document")]), true)).toEqual([{ targetId: 3, origin: G7 }]);
    expect(listSentOrigins(state(7, "assigned", [], { "21": [own(6)], "22": [own(6)] }), true)).toEqual([{ targetId: 6, origin: { kind: "line", id: 21 } }, { targetId: 6, origin: { kind: "line", id: 22 } }]);
    expect(listSentOrigins(state(7, "empty", [target(3)]), true)).toEqual([]);
    expect(listSentOrigins(undefined, true)).toEqual([]);
  });

  it("keys and selects a start row by the As-is testid", () => {
    expect([getAsisAnchorKey(G7), getAsisAnchorKey({ kind: "line", id: 22 })]).toEqual(["g7", "l22"]);
    expect([selectAsisAnchor(G7), selectAsisAnchor({ kind: "line", id: 22 })]).toEqual(['[data-testid="assign-para-7"]', '[data-testid="assign-line-22"]']);
  });

  it("plans the sent, hover and suggestion ends from the same start rule", () => {
    const view = plan({ state: split, candidates: cands(6, 11), openParagraphs: new Set([7]) });
    expect(view.ends.map((end) => [end.kind, getAsisAnchorKey(end.origin), end.anchor.id])).toEqual([["to", "g7", 3], ["to", "l22", 6], ["sug", "g7", 11]]);
    expect(plan({ state: split }).ends.map((end) => [end.kind, getAsisAnchorKey(end.origin), end.anchor.id])).toEqual([["to", "g7", 3], ["to", "g7", 6]]);
    const hover = state(8, "split", [target(3)], { "31": [target(3)], "32": [own(10)] });
    expect(listHoverEnds(8, view, hover, INDEX, SHOWN, new Set([8])).map((end) => [getAsisAnchorKey(end.origin), end.anchor.id])).toEqual([["g8", 3], ["l32", 10]]);
    // 접혀서 같은 윗문단(Chapter 1)에 닿으면 문단 줄 하나로
    const folded = shownOf({ folded: [1] });
    expect(plan({ state: state(7, "split", [target(3)], { "21": [target(3)], "22": [own(2)] }), shown: folded, openParagraphs: new Set([7]) }).ends.map((end) => [getAsisAnchorKey(end.origin), end.anchor.id])).toEqual([["g7", 1]]);
  });
});

describe("findTobeAnchor", () => {
  it("is the row itself when it is drawn", () => {
    expect(findTobeAnchor(3, INDEX, SHOWN)).toEqual({ kind: "paragraph", id: 3 });
  });

  it("moves a paragraph under a fold to its nearest drawn parent", () => {
    const folded = shownOf({ folded: [1] });
    expect(findTobeAnchor(3, INDEX, folded)).toEqual({ kind: "paragraph", id: 1 });
    expect(findTobeAnchor(4, INDEX, folded)).toEqual({ kind: "paragraph", id: 1 });
    expect(findTobeAnchor(4, INDEX, shownOf({ folded: [3] }))).toEqual({ kind: "paragraph", id: 3 });
  });

  it("lands on the document head when the document is closed, and nowhere when the document is filtered away", () => {
    const closed = shownOf({ closed: [50] });
    expect(findTobeAnchor(6, INDEX, closed)).toEqual({ kind: "document", id: 50 });
    const onlySop = shownOf({ only: [51] });
    expect(findTobeAnchor(6, INDEX, onlySop)).toBeNull();
    expect(findTobeAnchor(999, INDEX, SHOWN)).toBeNull();
  });

  it("lands on the gap row of a target paragraph the search filtered away, and keeps a match on its own row", () => {
    // 찾기에 맞은 1.2 · A: Chapter 1(조상) · 틈[1.1] · 1.2 · A · 틈[Chapter 2 · 2.1] / SOP는 이름 줄만 - 3-0 선 규칙 "거름으로 빠진 문단이면 그 자리의 ⋯ n hidden에"
    const searched = shownOf({ matches: [3, 4] }, true);
    expect(findTobeAnchor(3, INDEX, searched)).toEqual({ kind: "paragraph", id: 3 });
    expect(findTobeAnchor(4, INDEX, searched)).toEqual({ kind: "paragraph", id: 4 });
    expect(findTobeAnchor(6, INDEX, searched)).toEqual({ kind: "gap", id: 5 });
    // 맞는 것 없는 문서는 이름 줄만 남아 틈이 없다(P7) - 선은 그 문서 머리에 닿는다
    expect(findTobeAnchor(11, INDEX, searched)).toEqual({ kind: "document", id: 51 });
    expect(getAnchorKey({ kind: "gap", id: 5 })).toBe("g5");
    expect(selectTobeAnchor({ kind: "gap", id: 5 })).toBe('[data-testid="assign-tobe-gap-5"]');
  });
});

describe("planTobeLinks", () => {
  it("dims nothing and draws nothing without a cursor paragraph", () => {
    expect(planTobeLinks({ cursorParagraphId: null, cursorKey: "", state: undefined, candidates: cands(2), pickedTargetId: 2, index: INDEX, shown: SHOWN })).toBe(NO_LINKS);
  });

  it("a sent paragraph lights its target paragraphs, their parents, the top three suggestions and the picked target paragraph (D11)", () => {
    const view = plan({ state: state(7, "assigned", [target(3), target(10)]), candidates: cands(6, 3, 2, 11), pickedTargetId: 5 });
    expect([...(view.bright ?? [])].sort((a, b) => a - b)).toEqual([1, 2, 3, 5, 6, 10]);
    expect([...view.sent]).toEqual([3, 10]);
    expect([...view.suggestRank]).toEqual([[6, 1], [3, 2], [2, 3]]);
  });

  it("an unsent paragraph lights only its suggestions (and the picked target paragraph) - the rest of the tree goes dark", () => {
    const view = plan({ state: state(7, "unassigned"), candidates: cands(6, 11) });
    expect([...(view.bright ?? [])].sort((a, b) => a - b)).toEqual([6, 11]);
  });

  it("dims nothing when there is nothing to light - suggestions off, failed or still loading for an unsent paragraph (G16)", () => {
    expect(plan({ state: state(7, "unassigned") }).bright).toBeNull();
    expect(plan({ state: state(7, "unassigned"), pickedTargetId: 5 }).bright).toBeNull();
  });

  it("rests while searching - the results come first", () => {
    const searching = buildTobeShown(ALL_ROWS, true);
    expect(plan({ state: state(7, "assigned", [target(3)]), candidates: cands(6), shown: searching }).bright).toBeNull();
    expect(plan({ state: state(7, "assigned", [target(3)]), candidates: cands(6), isSearching: true }).bright).toBeNull();
  });

  it("rests while several are picked - the cursor's sent section must not dim the others (user request 2026-12-15)", () => {
    const view = plan({ state: state(7, "assigned", [target(3)]), isMultiPick: true });
    expect(view.bright).toBeNull();
    expect(view.sent.has(3)).toBe(true);
  });

  it("draws solid lines to the sent target paragraphs, faint ones to the other suggestions, one line per row, and follows the first sent target paragraph", () => {
    const view = plan({ state: state(7, "assigned", [target(3), target(10)]), candidates: cands(6, 3, 2) });
    expect(view.ends.map((end) => [end.kind, end.anchor.id])).toEqual([["to", 3], ["to", 10], ["sug", 6], ["sug", 2]]);
    expect(view.follow).toEqual({ kind: "paragraph", id: 3 });
  });

  it("draws the Enter line (next) to where Enter sends - a suggestion or a target paragraph picked in the tree, before the other suggestions (사용자 요청 2026-12-06)", () => {
    expect(plan({ candidates: cands(6, 2), enterTargetId: 2 }).ends.map((end) => [end.kind, end.anchor.id])).toEqual([["next", 2], ["sug", 6]]);
    // 추천이 아닌 고른 문단에도 선이 생긴다
    expect(plan({ candidates: cands(6, 2), enterTargetId: 10 }).ends.map((end) => [end.kind, end.anchor.id])).toEqual([["next", 10], ["sug", 6], ["sug", 2]]);
    // 문단 안 줄을 골랐으면 Enter 선은 고른 줄마다(Enter가 그 줄만 보낸다 - P8 시작 줄과 같다)
    expect(plan({ candidates: cands(6, 2), enterTargetId: 10, enterLines: [21, 22] }).ends.filter((end) => end.kind === "next").map((end) => [end.origin.kind, end.origin.id, end.anchor.id])).toEqual([["line", 21, 10], ["line", 22, 10]]);
    expect(plan({ candidates: cands(6, 2) }).ends.map((end) => end.kind)).toEqual(["sug", "sug"]);
  });

  it("draws no Enter line to a target paragraph already sent - the saved line stays alone there", () => {
    expect(plan({ state: state(7, "assigned", [target(3)]), candidates: cands(3, 2), enterTargetId: 3 }).ends.map((end) => [end.kind, end.anchor.id])).toEqual([["to", 3], ["sug", 2]]);
    // 줄 하나만 따로 보낸 곳도 보낸 곳이다
    expect(plan({ state: state(7, "split", [target(3)], { 21: [target(3)], 22: [own(6)] }), enterTargetId: 6, openParagraphs: new Set([7]) }).ends.map((end) => end.kind)).toEqual(["to", "to"]);
  });

  it("draws the Enter line to the target Enter really picks (pickEnterTarget), and only the tree pick while the AI rank waits (P4)", () => {
    const input = { candidates: cands(6, 2), isLoading: false, pickedTargetId: 10, pickedForSubject: true };
    const enter = (extra: Partial<Parameters<typeof pickEnterTarget>[0]>) => pickEnterTarget({ ...input, pointed: undefined, isAiWaiting: false, ...extra })?.paragraphId ?? null;
    const nextOf = (enterTargetId: number | null) => plan({ candidates: cands(6, 2), enterTargetId }).ends.filter((end) => end.kind === "next").map((end) => end.anchor.id);

    expect(nextOf(enter({}))).toEqual([10]);
    expect(nextOf(enter({ pointed: cands(2)[0] }))).toEqual([2]);
    expect(nextOf(enter({ pickedTargetId: null }))).toEqual([6]);
    // 기다리는 동안은 나무에서 고른 문단만 Enter 대상 - 흐르는 선이 그대로 그어진다
    expect(nextOf(enter({ isAiWaiting: true }))).toEqual([10]);
    expect(nextOf(enter({ isAiWaiting: true, pointed: cands(2)[0] }))).toEqual([10]);
    expect(nextOf(enter({ isAiWaiting: true, pickedTargetId: null }))).toEqual([]);
    expect(nextOf(enter({ isAiWaiting: true, pickedForSubject: false }))).toEqual([]);
    expect(nextOf(enter({ pickedTargetId: null, isLoading: true }))).toEqual([]);
  });

  it("a clicked Batch row draws its places (bat) instead of the Send tab suggestions, lights them, and ends on their lines (user report 2026-12-15)", () => {
    const view = plan({ state: state(7, "unassigned"), candidates: cands(6, 2), batchTargets: [{ paragraphId: 3, lineIds: [] }, { paragraphId: 10, lineIds: [31, 32] }] });

    expect(view.ends.map((end) => [end.kind, end.anchor.id, end.tobeLine ?? null])).toEqual([["bat", 3, null], ["bat", 10, 31], ["bat", 10, 32]]);
    expect([...(view.bright ?? [])].sort((a, b) => a - b)).toEqual([3, 10]);
    expect(view.suggestRank.size).toBe(0);
    // 이미 보낸 곳은 저장 선 하나, 나무에서 고른 곳은 Enter 선 그대로
    expect(plan({ state: state(7, "assigned", [target(3)]), batchTargets: [{ paragraphId: 3, lineIds: [] }, { paragraphId: 6, lineIds: [] }], enterTargetId: 11 }).ends.map((end) => [end.kind, end.anchor.id])).toEqual([["to", 3], ["next", 11], ["bat", 6]]);
    expect(readLinkTone("bat")).toBe("low");
    expect(isLinkFlowing("bat")).toBe(false);
  });

  it("keeps the To-be target paragraph each end goes to, also when the end moved to a folded parent row", () => {
    const folded = shownOf({ folded: [1] });

    const view = plan({ state: state(7, "assigned", [target(2)]), candidates: cands(6), enterTargetId: 10, shown: folded });

    expect(view.ends.map((end) => [end.kind, end.targetId, end.anchor.id])).toEqual([["to", 2, 1], ["next", 10, 10], ["sug", 6, 6]]);
  });

  it("follows only a sent place - never a suggestion or the Enter target, and two folded ends share one line", () => {
    expect(plan({ candidates: cands(6, 2) }).follow).toBeNull();
    expect(plan({ candidates: cands(6, 2), enterTargetId: 2 }).follow).toBeNull();
    expect(plan({ state: state(7, "assigned", [target(3)]), candidates: cands(6), enterTargetId: 6 }).follow).toEqual({ kind: "paragraph", id: 3 });
    const folded = shownOf({ folded: [1] });
    const view = plan({ state: state(7, "assigned", [target(2), target(3)]), shown: folded });
    expect(view.ends.map((end) => [end.kind, end.anchor.id])).toEqual([["to", 1]]);
  });
});

describe("listHoverEnds", () => {
  it("draws the hovered paragraph's target paragraphs, but nothing again for the cursor paragraph", () => {
    const view = plan({ state: state(7, "assigned", [target(3)]) });
    expect(listHoverEnds(8, view, state(8, "assigned", [target(6), target(10)]), INDEX, SHOWN).map((end) => [end.kind, end.paragraphId, end.anchor.id])).toEqual([["hov", 8, 6], ["hov", 8, 10]]);
    expect(listHoverEnds(7, view, state(7, "assigned", [target(3)]), INDEX, SHOWN)).toEqual([]);
    expect(listHoverEnds(null, view, undefined, INDEX, SHOWN)).toEqual([]);
  });
});

describe("planLinkPaint", () => {
  const ends: LinkEnd[] = [
    { kind: "to", paragraphId: 7, origin: { kind: "paragraph", id: 7 }, targetId: 3, anchor: { kind: "paragraph", id: 3 }, depth: "sub" },
    { kind: "to", paragraphId: 7, origin: { kind: "paragraph", id: 7 }, targetId: 10, anchor: { kind: "paragraph", id: 10 }, depth: "top" },
    { kind: "sug", paragraphId: 7, origin: { kind: "paragraph", id: 7 }, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
    { kind: "sug", paragraphId: 7, origin: { kind: "paragraph", id: 7 }, targetId: 2, anchor: { kind: "paragraph", id: 2 }, depth: "sub" },
    { kind: "hov", paragraphId: 8, origin: { kind: "paragraph", id: 8 }, targetId: 11, anchor: { kind: "paragraph", id: 11 }, depth: "top" },
  ];
  const measure = (origins: [number | string, number | null][], at: [string, number | null][]): LinkMeasure => ({
    origins: new Map(origins.map(([key, y]) => [typeof key === "number" ? `g${key}` : key, y])), ends: new Map(at), asis: { top: 30, bottom: 630 }, tobe: { top: 30, bottom: 630 },
  });

  it("draws only the lines whose two ends are on screen and counts the To-be ends above and below (D13)", () => {
    const paint = planLinkPaint(ends, measure([[7, 200], [8, 300]], [["n3", 10], ["n10", 700], ["n6", 250], ["n2", 32], ["n11", 400]]));
    expect(paint.lines).toEqual([{ kind: "sug", depth: "sub", from: "g7", to: "n6", y1: 200, y2: 250 }, { kind: "hov", depth: "top", from: "g8", to: "n11", y1: 300, y2: 400 }]);
    expect([paint.up, paint.down]).toEqual([2, 1]);
  });

  it("points the arrows at the nearest sent target paragraph on that side, and counts an end not drawn yet (further down the list) as below", () => {
    const paint = planLinkPaint(ends.slice(0, 4), measure([[7, 200]], [["n3", -400], ["n10", null], ["n6", 900], ["n2", 10]]));
    expect([paint.up, paint.down, paint.upKey, paint.downKey]).toEqual([2, 2, "n3", "n10"]);
  });

  it("points at the nearest suggestion when no sent target paragraph is on that side", () => {
    const suggestions: LinkEnd[] = [
      { kind: "sug", paragraphId: 7, origin: { kind: "paragraph", id: 7 }, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
      { kind: "sug", paragraphId: 7, origin: { kind: "paragraph", id: 7 }, targetId: 2, anchor: { kind: "paragraph", id: 2 }, depth: "sub" },
    ];
    const paint = planLinkPaint(suggestions, measure([[7, 200]], [["n6", -300], ["n2", -20]]));
    expect([paint.up, paint.upKey, paint.downKey]).toEqual([2, "n2", null]);
  });

  it("while the To-be is filtered by a find, draws and counts only the lines to found target paragraphs (사용자 요청 2026-12-06)", () => {
    // 걸리지 않은 문단(3 · 2 · 11)으로 가는 저장 · 추천 · 호버 선은 "⋯ n hidden"이나 윗문단로 옮겨 긋지 않는다
    const atGap: LinkEnd[] = [
      { kind: "to", paragraphId: 7, origin: G7, targetId: 3, anchor: { kind: "gap", id: 3 }, depth: "top" },
      { kind: "next", paragraphId: 7, origin: G7, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
      { kind: "sug", paragraphId: 7, origin: G7, targetId: 2, anchor: { kind: "paragraph", id: 1 }, depth: "top" },
      { kind: "sug", paragraphId: 7, origin: G7, targetId: 10, anchor: { kind: "paragraph", id: 10 }, depth: "top" },
      { kind: "hov", paragraphId: 8, origin: { kind: "paragraph", id: 8 }, targetId: 11, anchor: { kind: "gap", id: 11 }, depth: "top" },
    ];
    const at = measure([[7, 200], [8, 300]], [["g3", 220], ["n6", 240], ["n1", 260], ["n10", 900], ["g11", 280]]);

    const found = planLinkPaint(atGap, at, new Set([6, 10]));
    const all = planLinkPaint(atGap, at);

    expect(found.lines.map((line) => [line.kind, line.to])).toEqual([["next", "n6"]]);
    expect([found.down, found.downKey]).toEqual([1, "n10"]);
    expect(all.lines.map((line) => line.kind)).toEqual(["to", "next", "sug", "hov"]);
    // Enter 선도 그 대상이 걸렸을 때만
    expect(planLinkPaint(atGap, at, new Set([10])).lines).toEqual([]);
  });

  it("draws and counts nothing from a cursor row that is off screen, and does not count hover lines", () => {
    expect(planLinkPaint(ends, measure([[7, 900], [8, 300]], [["n3", 100], ["n11", 900]]))).toEqual({ lines: [], up: 0, down: 0, upKey: null, downKey: null, upTone: null, downTone: null, originSpan: null });
    expect(planLinkPaint(ends, measure([[7, null], [8, null]], [["n3", 100]])).lines).toEqual([]);
  });

  it("starts a line's end at its row, falls back to the paragraph row when the line is not drawn, and counts one To-be row once (P8)", () => {
    const fromLines: LinkEnd[] = [
      { kind: "to", paragraphId: 7, origin: G7, targetId: 3, anchor: { kind: "paragraph", id: 3 }, depth: "sub" },
      { kind: "to", paragraphId: 7, origin: { kind: "line", id: 22 }, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
      { kind: "to", paragraphId: 7, origin: { kind: "line", id: 23 }, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
    ];
    const shown = planLinkPaint(fromLines, measure([[7, 200], ["l22", 240], ["l23", 260]], [["n3", 100], ["n6", 300]]));
    expect(shown.lines.map((line) => [line.from, line.to, line.y1])).toEqual([["g7", "n3", 200], ["l22", "n6", 240], ["l23", "n6", 260]]);
    const folded = planLinkPaint(fromLines, measure([[7, 200], ["l22", null], ["l23", null]], [["n3", 100], ["n6", 300]]));
    expect(folded.lines.map((line) => [line.from, line.to, line.y1])).toEqual([["g7", "n3", 200], ["g7", "n6", 200]]);
    expect(planLinkPaint(fromLines, measure([[7, 200], ["l22", 240], ["l23", 260]], [["n3", 100], ["n6", 900]])).down).toBe(1);
  });

  it("tones ↑ · ↓ like the lines - strong when a sent target paragraph is on that side, low for suggestions only, none without a count (P2)", () => {
    const paint = planLinkPaint(ends, measure([[7, 200]], [["n3", 900], ["n10", 250], ["n6", 10], ["n2", 20]]));

    expect([paint.up, paint.upTone, paint.down, paint.downTone]).toEqual([2, "low", 1, "strong"]);
    expect(planLinkPaint(ends, measure([[7, 200]], [["n3", 100], ["n10", 100], ["n6", 100], ["n2", 100]])).upTone).toBeNull();
  });

  it("counts the Enter line on ↑ · ↓ as a suggestion - low alone, strong when a saved target paragraph is on that side too", () => {
    const withNext: LinkEnd[] = [
      { kind: "to", paragraphId: 7, origin: G7, targetId: 3, anchor: { kind: "paragraph", id: 3 }, depth: "sub" },
      { kind: "next", paragraphId: 7, origin: G7, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
      { kind: "sug", paragraphId: 7, origin: G7, targetId: 2, anchor: { kind: "paragraph", id: 2 }, depth: "sub" },
    ];

    const up = planLinkPaint(withNext, measure([[7, 200]], [["n3", 100], ["n6", 10], ["n2", 20]]));
    const below = planLinkPaint(withNext, measure([[7, 200]], [["n3", 100], ["n6", 900], ["n2", 100]]));
    const mixed = planLinkPaint(withNext, measure([[7, 200]], [["n3", 950], ["n6", 900], ["n2", 100]]));

    expect([up.up, up.upTone, up.upKey]).toEqual([2, "low", "n2"]);
    expect([below.down, below.downTone, below.downKey]).toEqual([1, "low", "n6"]);
    expect([mixed.down, mixed.downTone, mixed.downKey]).toEqual([2, "strong", "n3"]);
  });

  it("keeps the As-is rows the counted ends leave from - the paragraph row, or the block of picked lines (사용자 요청 2026-12-06)", () => {
    const picked: LinkEnd[] = [
      { kind: "next", paragraphId: 7, origin: { kind: "line", id: 22 }, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
      { kind: "next", paragraphId: 7, origin: { kind: "line", id: 23 }, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub" },
    ];

    const fromGroup = planLinkPaint(ends, measure([[7, 200], [8, 300]], [["n3", 10], ["n10", 250], ["n6", 250], ["n2", 250], ["n11", 900]]));
    const fromLines = planLinkPaint(picked, measure([[7, 200], ["l22", 240], ["l23", 260]], [["n6", 900]]));
    const onScreen = planLinkPaint(ends, measure([[7, 200], [8, 300]], [["n3", 100], ["n10", 100], ["n6", 100], ["n2", 100], ["n11", 900]]));

    expect(fromGroup.originSpan).toEqual({ top: 200, bottom: 200 });
    expect([fromLines.down, fromLines.originSpan]).toEqual([1, { top: 240, bottom: 260 }]);
    expect(onScreen.originSpan).toBeNull();
  });
});

describe("placeLinkChips", () => {
  const band = { top: 30, bottom: 630 };
  const both = { up: true, down: true };

  it("puts ↑ just above and ↓ just below the row the lines leave from (사용자 요청 2026-12-06)", () => {
    expect(placeLinkChips({ top: 200, bottom: 200 }, band, band, both)).toEqual({ upY: 200 - 8 - 18, downY: 200 + 8 });
    expect(placeLinkChips({ top: 240, bottom: 260 }, band, band, both)).toEqual({ upY: 240 - 8 - 18, downY: 260 + 8 });
  });

  it("falls back to the band ends without a row, or when the row is outside the band", () => {
    expect(placeLinkChips(null, band, band, both)).toEqual({ upY: 36, downY: 630 - 6 - 18 });
    expect(placeLinkChips({ top: 900, bottom: 900 }, band, band, both)).toEqual({ upY: 36, downY: 606 });
    expect(placeLinkChips(null, band, { top: 50, bottom: 600 }, both)).toEqual({ upY: 56, downY: 576 });
  });

  it("holds the chips inside the band and stacks them next to each other when an end pushes them together", () => {
    expect(placeLinkChips({ top: 40, bottom: 40 }, band, band, both)).toEqual({ upY: 36, downY: 36 + 18 + 2 });
    expect(placeLinkChips({ top: 620, bottom: 620 }, band, band, both)).toEqual({ upY: 606 - 18 - 2, downY: 606 });
    expect(placeLinkChips({ top: 40, bottom: 40 }, band, band, { up: true, down: false })).toEqual({ upY: 36, downY: 48 });
  });
});

describe("link tones and end depth (P2 · P5)", () => {
  it("the saved line is strong, the guides (suggestion · Enter line · hover) one tone lower, and only the Enter line flows (사용자 요청 2026-12-06)", () => {
    expect((["to", "sug", "next", "hov"] as const).map(readLinkTone)).toEqual(["strong", "low", "low", "low"]);
    expect((["to", "sug", "next", "hov"] as const).map(isLinkFlowing)).toEqual([false, false, true, false]);
  });

  it("an end on a sub-item (under a Chapter or a top clause) is sub, a Chapter · top clause · gap · document head is top", () => {
    expect([readAnchorDepth({ kind: "paragraph", id: 2 }, INDEX), readAnchorDepth({ kind: "paragraph", id: 1 }, INDEX), readAnchorDepth({ kind: "paragraph", id: 10 }, INDEX)]).toEqual(["sub", "top", "top"]);
    expect([readAnchorDepth({ kind: "gap", id: 2 }, INDEX), readAnchorDepth({ kind: "document", id: 50 }, INDEX)]).toEqual(["top", "top"]);
  });

  it("each end carries the depth of the row it lands on - a folded sub-item lands on its Chapter and is top there", () => {
    const view = plan({ state: state(7, "assigned", [target(2), target(10)]), candidates: cands(6, 11) });
    expect(view.ends.map((end) => [end.kind, end.anchor.id, end.depth])).toEqual([["to", 2, "sub"], ["to", 10, "top"], ["sug", 6, "sub"], ["sug", 11, "top"]]);
    const folded = shownOf({ folded: [1] });
    expect(plan({ state: state(7, "assigned", [target(2)]), shown: folded }).ends.map((end) => end.depth)).toEqual(["top"]);
  });

  it("reads an anchor key back, a gap key as a gap (not a document head), and nothing from a key it does not know", () => {
    expect([parseAnchorKey("n3"), parseAnchorKey("g5"), parseAnchorKey("d50")]).toEqual([{ kind: "paragraph", id: 3 }, { kind: "gap", id: 5 }, { kind: "document", id: 50 }]);
    expect([parseAnchorKey("x1"), parseAnchorKey("n"), parseAnchorKey(""), parseAnchorKey("nx")]).toEqual([null, null, null, null]);
    expect(parseAnchorKey(getAnchorKey({ kind: "gap", id: 7 }))).toEqual({ kind: "gap", id: 7 });
  });
});

describe("buildLinkPath", () => {
  it("lays an S curve from the left edge to the right edge of the band", () => {
    expect(buildLinkPath({ y1: 10, y2: 50 }, 38)).toBe("M0,10.0 C20.9,10.0 17.1,50.0 38,50.0");
  });
});

describe("buildRowIndex", () => {
  it("maps document heads and paragraph rows to their row by anchor key - a key with no row is absent", () => {
    const index = buildRowIndex(ALL_ROWS);
    expect(["d50", "n1", "n3", "d51", "n4", "n9"].map((key) => index.get(key) ?? -1)).toEqual([0, 1, 3, 7, 4, -1]);
  });

  it("maps a '⋯ n hidden' gap by the first id it hides", () => {
    // 1.1(2)만 맞는 거름 보기 - WI의 1.2(3)부터 2.1(6)까지는 틈 하나(g3)로 빠진다
    const rows = planParagraphRows([WI, SOP], INDEX, { ...VIEW, filter: { matches: new Set([2]), openedGaps: new Set<number>() } }).items;
    const at = buildRowIndex(rows).get("g3") ?? -1;
    expect(at).toBeGreaterThan(0);
    expect(rows[at]).toMatchObject({ type: "gap", ids: [3, 4, 5, 6] });
  });
});

describe("listSpaceMarks", () => {
  const index = buildRowIndex(ALL_ROWS);
  const end = (id: number): LinkEnd => ({ kind: "to", paragraphId: 100, origin: { kind: "paragraph", id: 100 }, targetId: id, anchor: { kind: "paragraph", id }, depth: "top" });

  it("lists a mark for each link end and each hovered row, in row order, and skips keys with no row", () => {
    expect(listSpaceMarks(index, [end(4), end(9)], ["n1", "n77"])).toEqual([
      { row: 1, key: "n1", isLinked: true },
      { row: 4, key: "n4", isLinked: false },
    ]);
  });

  it("keeps one mark for a row that is both a link end and hovered - it stays counted as hovered", () => {
    expect(listSpaceMarks(index, [end(3), end(3)], ["n3"])).toEqual([{ row: 3, key: "n3", isLinked: true }]);
  });
});

describe("shouldFollow", () => {
  it("does not roll for the first cursor (the place ?doc= opened stays)", () => {
    expect(shouldFollow(undefined, 7, true)).toBe(false);
  });

  it("rolls only when the cursor moves to a paragraph that was sent somewhere", () => {
    expect(shouldFollow(7, 8, true)).toBe(true);
    expect(shouldFollow(7, 8, false)).toBe(false);
    expect(shouldFollow(7, null, false)).toBe(false);
  });

  it("does not roll when only the target changes under the same cursor (just sent, an unfolded parent, a search)", () => {
    expect(shouldFollow(8, 8, true)).toBe(false);
  });
});

describe("planRowScroll", () => {
  const view = { top: 100, bottom: 700 };
  it("leaves a row that is fully visible below the sticky document head", () => {
    expect(planRowScroll({ top: 140, bottom: 168 }, view, 500)).toBeNull();
  });
  it("centres a row that is above, under the sticky head, or below", () => {
    expect(planRowScroll({ top: 20, bottom: 48 }, view, 500)).toBe(500 + 34 - 400);
    expect(planRowScroll({ top: 110, bottom: 138 }, view, 500)).toBe(500 + 124 - 400);
    expect(planRowScroll({ top: 900, bottom: 928 }, view, 0)).toBe(514);
    expect(planRowScroll({ top: 20, bottom: 48 }, view, 10)).toBe(0);
  });
  it("centres even a visible row when asked (the ↑ · ↓ arrows)", () => {
    expect(planRowScroll({ top: 140, bottom: 168 }, view, 500, true)).toBe(500 + 154 - 400);
  });
});

describe("planRevealScroll", () => {
  // 판 높이 600(화면 y 100~700) - 40% 자리는 머리 위 끝이 y 340, 붙는 문서 머리 32px 밑이 y 132
  const view = { top: 100, bottom: 700 };
  const MAX = 10_000;
  it("puts a short target paragraph's head a little above the middle so the opened lines sit below it", () => {
    // 머리는 판 아래 끝에 겨우 걸리고(y 680) 내용 120px은 판 밖
    expect(planRevealScroll({ top: 680, bottom: 708 }, 828, view, 500, MAX)).toBe(500 + 580 - 240);
    // 판 위로 지나간 문단도 같은 자리로
    expect(planRevealScroll({ top: 20, bottom: 48 }, 200, view, 500, MAX)).toBe(500 - 80 - 240);
  });
  it("lifts the head when 40% would cut the end of the lines", () => {
    // 내용 450px - 머리를 y 340에 두면 끝(790)이 잘린다 → 끝이 바닥 8px 위(692)에 오게 머리를 y 242에
    expect(planRevealScroll({ top: 900, bottom: 928 }, 1350, view, 0, MAX)).toBe(900 - 100 - 142);
  });
  it("puts a target paragraph longer than the pane just under the sticky document head", () => {
    expect(planRevealScroll({ top: 900, bottom: 928 }, 2000, view, 0, MAX)).toBe(900 - 100 - 32);
    // 이미 판 안 위쪽이어도 긴 내용이면 위 여백 자리로
    expect(planRevealScroll({ top: 300, bottom: 328 }, 1400, view, 1000, MAX)).toBe(1000 + 200 - 32);
  });
  it("centres the reason lines (the pointed suggestion's focus band) in the pane instead of placing the head", () => {
    // 판 가운데는 y 400 - 근거 줄 y 1500~1520의 가운데(1510)를 거기로
    expect(planRevealScroll({ top: 900, bottom: 928 }, 2000, view, 0, MAX, { top: 1500, bottom: 1520 })).toBe(1510 - 400);
    // 이미 보여도 가운데로 - 낮은 판에서 아래쪽(63%)에 걸리던 것(시안 q2)
    expect(planRevealScroll({ top: 300, bottom: 328 }, 700, view, 500, MAX, { top: 560, bottom: 620 })).toBe(500 + 590 - 400);
    // 떨어진 줄의 띠가 판보다 길면 띠 위 끝을 붙는 문서 머리 밑에
    expect(planRevealScroll({ top: 300, bottom: 328 }, 2000, view, 500, MAX, { top: 600, bottom: 1300 })).toBe(500 + 600 - 132);
    // 이미 가운데면 굴리지 않고, 문서 맨 위라 더 못 올리면 0에서 멈춘다
    expect(planRevealScroll({ top: 300, bottom: 328 }, 700, view, 500, MAX, { top: 390, bottom: 410 })).toBeNull();
    expect(planRevealScroll({ top: 150, bottom: 178 }, 400, view, 0, MAX, { top: 200, bottom: 220 })).toBeNull();
  });
  it("leaves a target paragraph that is already in the upper band with its lines inside the pane", () => {
    // 머리 y 250(판의 25%), 내용 끝 600
    expect(planRevealScroll({ top: 250, bottom: 278 }, 600, view, 500, MAX)).toBeNull();
    // 띠 끝(15% · 45%)도 그대로
    expect(planRevealScroll({ top: 190, bottom: 218 }, 400, view, 500, MAX)).toBeNull();
    expect(planRevealScroll({ top: 370, bottom: 398 }, 690, view, 500, MAX)).toBeNull();
  });
  it("moves a head that is visible but too high, too low, or whose lines run past the bottom", () => {
    expect(planRevealScroll({ top: 140, bottom: 168 }, 300, view, 500, MAX)).toBe(500 + 40 - 240);
    expect(planRevealScroll({ top: 500, bottom: 528 }, 600, view, 500, MAX)).toBe(500 + 400 - 240);
    // 머리는 띠 안(y 300)이지만 끝(760)이 판 밖 - 끝이 보이게 올린다
    expect(planRevealScroll({ top: 300, bottom: 328 }, 760, view, 500, MAX)).toBe(500 + 200 - (600 - 8 - 460));
  });
  it("stops at the end of the tree for a target paragraph near the bottom, and does nothing when it cannot move", () => {
    expect(planRevealScroll({ top: 680, bottom: 708 }, 760, view, 900, 1000)).toBe(1000);
    expect(planRevealScroll({ top: 600, bottom: 628 }, 690, view, 1000, 1000)).toBeNull();
    // 맨 위의 문단은 0보다 위로 굴리지 않는다
    expect(planRevealScroll({ top: 110, bottom: 138 }, 200, view, 0, MAX)).toBeNull();
  });
  it("uses the head row alone when no lines are open", () => {
    expect(planRevealScroll({ top: 680, bottom: 708 }, 0, view, 0, MAX)).toBe(580 - 240);
  });
});


describe("To-be line targets (줄 단위 매핑 설계 §5.7)", () => {
  const lineTarget = (paragraph_id: number, line_id: number): ResolvedTarget => ({ kind: "line", paragraph_id, via: "paragraph", mapping_id: line_id, line_id });

  it("ends a line target at its To-be line, one end per line", () => {
    expect(listSentOrigins(state(7, "assigned", [lineTarget(6, 61), lineTarget(6, 62)]), true)).toEqual([
      { targetId: 6, origin: G7, targetLine: 61 },
      { targetId: 6, origin: G7, targetLine: 62 },
    ]);
  });

  it("draws to the To-be line row when it is drawn, else to its paragraph row as a folded (dashed) line", () => {
    const ends: LinkEnd[] = [{ kind: "to", paragraphId: 7, origin: G7, targetId: 6, anchor: { kind: "paragraph", id: 6 }, depth: "sub", tobeLine: 61 }];
    const at = (line: number | null): LinkMeasure => ({
      origins: new Map([["g7", 200]]), ends: new Map([["n6", 240], ["t61", line]]), asis: { top: 30, bottom: 630 }, tobe: { top: 30, bottom: 630 },
    });
    expect(planLinkPaint(ends, at(260)).lines).toEqual([{ kind: "to", depth: "sub", from: "g7", to: "t61", y1: 200, y2: 260 }]);
    expect(planLinkPaint(ends, at(null)).lines).toEqual([{ kind: "to", depth: "sub", from: "g7", to: "n6", y1: 200, y2: 240, folded: true }]);
  });

  it("marks the sent To-be lines for the line row's ← key", () => {
    expect([...plan({ state: state(7, "assigned", [lineTarget(6, 61)]) }).sentLines]).toEqual([61]);
    expect([...plan({ state: state(7, "assigned", [target(3)]) }).sentLines]).toEqual([]);
  });
});
