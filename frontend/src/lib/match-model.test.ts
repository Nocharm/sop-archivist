// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ParagraphState, ResolvedTarget, RowCard } from "./api-assign";
import type { PreviewRow, PreviewSheet, RowLayout } from "./api-export";
import type { ParagraphLine, SideDocument } from "./api-paragraphs";
import { buildMatchNav, buildMatchRows, buildParagraphNav, MATCH_COLUMNS, readStepTexts } from "./match-model";
import { buildParagraphIndex, listParagraphInfos } from "./paragraph-model";
import { makeCard, makeDocument } from "./paragraph-test-data";

/** 줄 글을 바꾼 문서 - 나머지 줄은 합성 글 그대로 */
function withLines(document: SideDocument, lines: Record<number, Partial<ParagraphLine>>): SideDocument {
  return { ...document, lines: document.lines.map((line) => ({ ...line, ...lines[line.id] })) };
}
// To-be SOP-9: 6.1(9) - 결과 표처럼 WI보다 먼저 / WI: Chapter 1(1) › 1.2(2, 첫 내용 줄 "Press the zero key.") / Chapter 3(4)
const WI = withLines(
  makeDocument(50, "tobe", "WI-QA-0201", [
    { id: 1, level: 1, label: "Chapter 1", title: "Preparation", lines: [10] },
    { id: 2, level: 2, label: "1.2", title: "Zero the balance", lines: [20, 21] },
    { id: 4, level: 1, label: "Chapter 3", title: "Cleanup", lines: [40, 41] },
  ]),
  { 21: { text: "Press the zero key." }, 41: { text: "Clean the pan." } },
);
const SOP = makeDocument(49, "tobe", "SOP-9", [{ id: 9, level: 1, label: "6.1", title: "Policy", lines: [90] }]);
const INDEX = buildParagraphIndex([SOP, WI]);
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
const NO_STEPS = readStepTexts(null);
const build = (states: ReadonlyMap<number, ParagraphState>, over: { layout?: RowLayout; steps?: ReturnType<typeof readStepTexts>; infos?: typeof INFOS; documentId?: number | null } = {}) =>
  buildMatchRows({ infos: INFOS, documentId: 1, states, tobeIndex: INDEX, layout: "one", steps: NO_STEPS, ...over });

describe("buildMatchRows", () => {
  const states = new Map<number, ParagraphState>([
    [71, state(71, "assigned", [makeCard(11, { line_ids: [1, 2] })])],
    // 73: 줄 4는 To-be 1.2의 줄 21로, 줄 5는 Deleted - 카드 둘
    [73, state(73, "split", [makeCard(31, { line_ids: [4], target_kind: "line", target_line_ids: [21] }), makeCard(32, { line_ids: [5], target_kind: "deleted", target_paragraph_id: null, state: null })], { "4": [target(2, "line", "line", 31)], "5": [target(null, "line", "deleted", 32)] })],
  ]);

  it("lists the paragraphs of the cursor document in order, the number on the first row only", () => {
    const rows = build(states);

    expect(rows.map((row) => [row.paragraphId, row.at, row.label])).toEqual([[71, 0, "7.1"], [72, 0, "7.2"], [73, 0, ""], [73, 1, ""]]);
    expect(rows.map((row) => [row.head, row.body])).toEqual([["Preparation", "Switch off the instrument."], ["Disassembly", ""], ["Remove the rotor.", ""], ["", "Put it on the stand."]]);
  });

  it("names where each card went, with its state and empty fields from the server", () => {
    const [first, unsent, line, deleted] = build(states);

    expect(first.places).toEqual([{ cardId: 11, targetId: 2, documentId: 50, docNo: "WI-QA-0201", isDocStart: true, step: "Chapter 1, 1.2", title: "Zero the balance", text: "Press the zero key.", state: { tone: "changed", labelKey: "assign.unchanged.changed", byHuman: false }, isInherited: false }]);
    expect(first.todos).toEqual(["noSummary", "noJustification"]);
    expect([unsent.places, unsent.todos]).toEqual([[], []]);
    expect([line.places[0].step, line.places[0].text]).toEqual(["Chapter 1, 1.2 · Press the ze…", "Press the zero key."]);
    expect([deleted.places[0].docNo, deleted.places[0].targetId, deleted.places[0].state]).toEqual(["Deleted", null, null]);
  });

  it("gathers the To-be of one server row in the result table's order, or gives each its own row", () => {
    const cards = [makeCard(11, { row_id: 11, line_ids: [1, 2], target_paragraph_id: 4 }), makeCard(12, { row_id: 11, line_ids: [1, 2], target_paragraph_id: 9 }), makeCard(13, { row_id: 11, line_ids: [1, 2], target_paragraph_id: 2 })];
    const sent = new Map([[71, state(71, "assigned", cards)]]);

    const [one] = build(sent);
    expect(one.places.map((place) => [place.targetId, place.isDocStart])).toEqual([[9, true], [2, true], [4, false]]);
    const each = build(sent, { layout: "each" }).filter((row) => row.paragraphId === 71);
    expect(each.map((row) => [row.places.length, row.isSameLines])).toEqual([[1, false], [1, true], [1, true]]);
  });

  it("reads the Step No. as the result table writes it, for a card and for a whole document's send", () => {
    const step = (cardId: number | null) => ({ text: "Chapter 1", paragraph_ids: [2], places: [{ card_id: cardId, document_id: 50, levels: ["Chapter 1, 1.2", "Chapter 1"], level: 1, rules: [0, 0, 1, 1] }] });
    const tableRow = (paragraphId: number, cardId: number | null): PreviewRow => ({ cells: [], meta: { paragraph_id: paragraphId, mapping_id: null, shared_cols: [], groups: [{ docs: [], steps: [step(cardId)] }] } });
    const table: PreviewSheet = { name: "", headers: [], widths: [], bands: [], column_keys: null, total: 2, rows: [tableRow(71, 11), tableRow(72, null)] };
    const sent = new Map([[71, state(71, "assigned", [makeCard(11, { line_ids: [1, 2] })])], [72, state(72, "assigned", [makeCard(90, { line_ids: [3], editable: false })])]]);

    const [own, inherited] = build(sent, { steps: readStepTexts(table) });
    expect([own.places[0].step, inherited.places[0].step]).toEqual(["Chapter 1", "Chapter 1"]);
    expect([inherited.places[0].isInherited, inherited.places[0].state, inherited.todos]).toEqual([true, null, []]);
  });

  it("adds the lines the server left without a target as their own row (Partial)", () => {
    const partial = new Map([[71, state(71, "partial", [makeCard(11, { line_ids: [1] })], { "1": [target(2, "line", "line", 11)], "2": [] })]]);

    expect(build(partial).filter((row) => row.paragraphId === 71).map((row) => [row.places.length, row.head || row.body])).toEqual([[1, "Preparation"], [0, "Switch off the instrument."]]);
  });

  it("leaves a hidden paragraph out, and lists nothing for no document", () => {
    const hidden = [{ ...DOCS[0], paragraphs: DOCS[0].paragraphs.map((paragraph) => (paragraph.id === 72 ? { ...paragraph, hidden: true } : paragraph)) }];

    expect(new Set(build(states, { infos: listParagraphInfos(hidden, buildParagraphIndex(hidden)) }).map((row) => row.paragraphId))).toEqual(new Set([71, 73]));
    expect(build(states, { documentId: null })).toEqual([]);
  });

  it("carries the server's Target removed on the paragraph's first row only", () => {
    const removal = { document_name: "WI-QA-0202", at: "2026-12-04T09:00:00+09:00", actor: "qa.member" };
    const withRemoved = new Map(states).set(73, { ...(states.get(73) ?? state(73, "split")), target_removed: removal });

    expect(build(withRemoved).map((row) => row.removal)).toEqual([null, null, removal, null]);
  });
});

describe("where the right-click menu goes", () => {
  const states = new Map([
    [71, state(71, "assigned", [makeCard(11, { line_ids: [1, 2], target_paragraph_id: 9 }), makeCard(12, { row_id: 11, line_ids: [1, 2] })])],
    [72, state(72, "assigned", [makeCard(13, { line_ids: [3] })])],
  ]);

  it("Match: the pointed To-be with the rows of its document, every To-be from an As-is cell", () => {
    const rows = build(states);
    const onStep = buildMatchNav(rows, "SOP-1", ASIS_INDEX, { row: 0, line: 1, column: MATCH_COLUMNS.step });

    expect(onStep?.asis).toEqual([{ paragraphId: 71, doc: "SOP-1", step: "7.1" }]);
    expect(onStep?.tobe).toEqual([{ paragraphId: 2, doc: "WI-QA-0201", step: "Chapter 1, 1.2" }]);
    expect(onStep?.docs?.[0].rows.map((row) => [row.index, row.step, row.isHere])).toEqual([[0, "7.1", true], [1, "7.2", false]]);
    const onText = buildMatchNav(rows, "SOP-1", ASIS_INDEX, { row: 0, line: 0, column: MATCH_COLUMNS.asisText });
    expect([onText?.tobe.map((place) => place.paragraphId), onText?.docs?.map((doc) => doc.rows.map((row) => row.index))]).toEqual([[9, 2], [[0], [0, 1]]]);
  });

  it("Paragraphs: an As-is paragraph with its To-be, a To-be paragraph with every As-is sent to it", () => {
    const source = { states, asisIndex: ASIS_INDEX, tobeIndex: INDEX, steps: NO_STEPS };

    const asis = buildParagraphNav(71, { ...source, side: "asis" });
    expect([asis?.asis.map((place) => place.paragraphId), asis?.tobe.map((place) => place.paragraphId)]).toEqual([[71], [9, 2]]);
    const tobe = buildParagraphNav(2, { ...source, side: "tobe" });
    expect([tobe?.asis.map((place) => place.step), tobe?.tobe.map((place) => place.step)]).toEqual([["7.1", "7.2"], ["Chapter 1, 1.2"]]);
  });
});
