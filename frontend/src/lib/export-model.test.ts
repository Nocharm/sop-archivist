// 내보내기 화면의 셈 - 남은 일 목록 나누기(0인 항목 접기 · 알림 · Go 주소), 흐린 칸, 묶음 첫 행, 열 비율 · 띠

import { describe, expect, it } from "vitest";

import { GROW_KEYS, READABLE_PX, SHRINK_STEPS } from "@/components/export/sheet-preview";
import type { PreviewRow, UnresolvedParagraph, UnresolvedItem } from "./api-export";
import { buildRemainingModel, groupUnresolved, hideBandColumns, isGroupStart, isSharedCell, listTargetLines, readPlaceText,
  readCellSegments, listBandTones, splitInHalf, toColumnPercents, buildColumnWidths, buildReadableColumns, listFrozenOffsets, splitBandsAt } from "./export-model";

const item = (key: string, count: number, extra: Partial<UnresolvedItem> = {}): UnresolvedItem => ({ key, count, href: `/bundles/4/assign?paragraph=${count}`, notice: false, paragraphs: [], paragraphs_truncated: false, ...extra });
const grp = (id: number, position: number): UnresolvedParagraph => ({ paragraph_id: id, position, label: `7.${id}`, doc_no: "SOP-QA-0101", title: `Step ${id}` });
const row = (groupId: number | null, shared: number[] = []): PreviewRow => ({
  cells: ["SOP-QA-0101", "3", "7.5", "Record.", "", "", "", "", ""],
  meta: groupId === null ? null : { paragraph_id: groupId, mapping_id: null, shared_cols: shared },
});

describe("groupUnresolved", () => {
  it("keeps items with a count as rows, folds zeros and shows notices only when they have a count", () => {
    const items = [item("unassignedGroups", 5), item("partialParagraphs", 0), item("failedDocuments", 0), item("trackedChanges", 1, { notice: true }), item("other", 0, { notice: true })];

    const groups = groupUnresolved(items);

    expect(groups.open.map((entry) => entry.key)).toEqual(["unassignedGroups"]);
    expect(groups.done.map((entry) => entry.key)).toEqual(["partialParagraphs", "failedDocuments"]);
    expect(groups.notices.map((entry) => entry.key)).toEqual(["trackedChanges"]);
    // Go는 서버가 보낸 주소 그대로 - 배정 화면의 그 묶음
    expect(groups.open[0].href).toBe("/bundles/4/assign?paragraph=5");
  });
});

describe("buildRemainingModel", () => {
  it("merges group items into one row per group in Excel order and gathers chips", () => {
    const items = [
      item("unassignedGroups", 2, { paragraphs: [grp(1, 0), grp(3, 2)] }),
      item("partialParagraphs", 1, { paragraphs: [grp(2, 1)] }),
      item("changedNoJustification", 2, { paragraphs: [grp(2, 1), grp(4, 3)] }),
      item("trackedChanges", 1, { notice: true }),
    ];

    const { rows, moreKeys } = buildRemainingModel(items);

    expect(rows.map((entry) => entry.paragraph.paragraph_id)).toEqual([1, 2, 3, 4]);
    expect(rows.map((entry) => entry.tones)).toEqual([[], ["partial", "noJustification"], [], ["noJustification"]]);
    // 사유만 비면 Write the texts, 아니면 Assign
    expect(rows.map((entry) => entry.action)).toEqual(["assign", "assign", "assign", "justification"]);
    expect(moreKeys).toEqual([]);
  });

  it("names the items the server capped", () => {
    const capped = [grp(1, 0), grp(2, 1)];

    // 잘렸는지는 서버가 알린 값만 본다 - 개수로 짐작하지 않는다
    expect(buildRemainingModel([item("unassignedGroups", 9, { paragraphs: capped, paragraphs_truncated: true })]).moreKeys).toEqual(["unassignedGroups"]);
    expect(buildRemainingModel([item("unassignedGroups", 2, { paragraphs: capped })]).moreKeys).toEqual([]);
  });

  it("splits into two columns with the first one longer", () => {
    expect(splitInHalf([1, 2, 3, 4, 5])).toEqual([[1, 2, 3], [4, 5]]);
    expect(splitInHalf([])).toEqual([[], []]);
  });

  it("keeps a group item whose rows have no group as a plain open item", () => {
    const groups = groupUnresolved([item("changedNoJustification", 2, { href: null }), item("unassignedGroups", 1, { paragraphs: [grp(1, 0)] })]);

    expect(groups.open.map((entry) => entry.key)).toEqual(["changedNoJustification"]);
  });
});

describe("To-be places in one row", () => {
  it("gives each document a line and marks the first of its group", () => {
    const doc = (id: number) => ({ document_id: id, doc_no: `WI-${id}`, title: "", paragraph_ids: [] });
    const groups = [{ docs: [doc(1), doc(2)], steps: [{ text: "1.2", paragraph_ids: [5, 6], places: [] }] }, { docs: [doc(3)], steps: [{ text: "6.1", paragraph_ids: [7], places: [] }] }];
    const together = { ...row(7), meta: { paragraph_id: 7, mapping_id: 1, shared_cols: [], groups } };

    expect(listTargetLines(together).map((line) => [line.doc?.document_id, line.isHead])).toEqual([[1, true], [2, false], [3, true]]);
    expect(listTargetLines(row(7))).toEqual([]);
  });

  it("lets one document cell cover the sections of that document in a split row, and keeps a place it cannot name", () => {
    const place = (documentId: number, step: string) => ({ docs: [{ document_id: documentId, doc_no: `WI-${documentId}`, title: "", paragraph_ids: [] }], steps: [{ text: step, paragraph_ids: [], places: [] }] });
    const texts = (card_id: number | null, text: string, segments?: Record<string, { kind: "add"; text: string }[]>) => ({ card_id, texts: { "7": text }, ...(segments === undefined ? {} : { segments }) });
    const split: PreviewRow = { ...row(7), meta: { paragraph_id: 7, mapping_id: 1, shared_cols: [], groups: [place(1, "6.1"), place(1, "6.2"), place(2, "6.1"), { docs: [], steps: [] }], mixed_cols: [7], places: [texts(1, "One."), texts(2, "", { "7": [{ kind: "add", text: "New." }] }), texts(null, "Whole."), texts(4, "Lost.")] } };

    expect(listTargetLines(split).map((line) => [line.doc?.document_id ?? null, line.docSpan, line.isHead])).toEqual([[1, 2, true], [1, 0, true], [2, 1, true], [null, 1, true]]);
    expect([0, 1, 2].map((line) => readPlaceText(split, 7, line))).toEqual([{ cardId: 1, text: "One.", segments: null }, { cardId: 2, text: "", segments: [{ kind: "add", text: "New." }] }, { cardId: null, text: "Whole.", segments: null }]);
    expect(readPlaceText(split, 8, 0)).toBeNull(); // 나뉘지 않은 칸
  });

  it("narrows the band over a hidden column", () => {
    const bands = [{ label: "As-is", span: 4, tone: "asis" as const }, { label: "To-be", span: 5, tone: "tobe" as const }];

    expect(hideBandColumns(bands, new Set([5])).map((band) => band.span)).toEqual([4, 4]);
    expect(hideBandColumns(bands, new Set())).toEqual(bands);
  });
});

describe("shared cells", () => {
  it("reads the columns the server marked", () => {
    const shared = row(7, [0, 1, 2]);

    expect([0, 1, 2, 3, 8].map((column) => isSharedCell(shared, column))).toEqual([true, true, true, false, false]);
    expect(isSharedCell(row(null), 0)).toBe(false);
  });

  it("starts a group where the group id changes and treats rows without meta as their own", () => {
    const rows = [row(7), row(7), row(8), row(null), row(null)];

    expect(rows.map((_, index) => isGroupStart(rows, index))).toEqual([true, false, true, true, true]);
  });

  it("treats every To-be only row as its own group", () => {
    const added = (tobe: number): PreviewRow => ({ cells: ["-"], meta: { paragraph_id: null, mapping_id: 90, tobe_paragraph_id: tobe, shared_cols: [] } });
    const rows = [row(7), added(201), added(202), row(8)];

    expect(rows.map((_, index) => isGroupStart(rows, index))).toEqual([true, true, true, true]);
  });
});

describe("Change summary pieces", () => {
  it("reads the pieces the server computed for a cell, and none for plain or empty cells", () => {
    const pieces = [{ kind: "same" as const, text: "Record " }, { kind: "del" as const, text: "it" }, { kind: "add" as const, text: "the result" }];
    const rich = { ...row(7), segments: { "7": pieces, "8": [] } };

    expect(readCellSegments(rich, 7)).toEqual(pieces);
    expect(readCellSegments(rich, 8)).toBeNull();
    expect(readCellSegments(rich, 0)).toBeNull();
    expect(readCellSegments(row(7), 7)).toBeNull();
  });
});

describe("column layout", () => {
  it("turns ratios into percents that add up to 100", () => {
    const percents = toColumnPercents([1, 1, 2]);

    expect(percents).toEqual([25, 25, 50]);
    expect(toColumnPercents([0, 0])).toEqual([50, 50]);
  });


  it("keeps a minimum width for the document number columns and lets the others share the rest (Q8)", () => {
    expect(buildColumnWidths([1, 1], ["change", "title"], { sop_no: 115 })).toEqual(["50%", "50%"]);
    expect(buildColumnWidths([1, 1], null, { sop_no: 115 })).toEqual(["50%", "50%"]);
    expect(buildColumnWidths([1, 3], ["sop_no", "description"], { sop_no: 115 })).toEqual([
      "max(115px, var(--sv-w) * 0.25)",
      "calc((var(--sv-w) - max(115px, var(--sv-w) * 0.25)) * 1)",
    ]);
  });
  it("keeps a readable width per column and gives the spare room only to the grow columns (H1)", () => {
    const layout = buildReadableColumns(["sop_no", "change", "justification"], { sop_no: 100, change: 200, justification: 300 }, ["change", "justification"]);

    expect(layout?.total).toBe(600);
    expect(layout?.widths).toEqual(["100px", "calc(200px + (var(--sv-w) - 600px) / 2)", "calc(300px + (var(--sv-w) - 600px) / 2)"]);
    expect(buildReadableColumns(["sop_no", "kind"], { sop_no: 100 }, ["change"])).toBeNull();
    expect(buildReadableColumns(null, { sop_no: 100 }, [])).toBeNull();
  });
  it("narrows the columns in order when the window is short, down to 1,114px, and leaves wide windows as they were", () => {
    const keys = Object.keys(READABLE_PX);
    const layout = buildReadableColumns(keys, READABLE_PX, GROW_KEYS, SHRINK_STEPS);
    /** 식을 그 틀 폭에서 px로 - 브라우저의 calc와 같은 셈 */
    const measure = (frame: number) => {
      const shown = Math.max(frame, layout?.total ?? 0);
      return (layout?.widths ?? []).map((width) => {
        const [, base] = /^(?:calc\()?(\d+)px/.exec(width)?.map(Number) ?? [];
        const [, over, share] = / \+ max\(0px, var\(--sv-w\) - (\d+)px\) \/ (\d+)/.exec(width)?.map(Number) ?? [0, 0, 0];
        const [, under, room, part] = / - clamp\(0px, (\d+)px - var\(--sv-w\), (\d+)px\) \* (\d+) \/ \2\)$/.exec(width)?.map(Number) ?? [0, 0, 0, 0];
        return Math.round(base + (share === 0 ? 0 : Math.max(0, shown - over) / share) - (room === 0 ? 0 : (Math.min(Math.max(0, under - shown), room) * part) / room));
      });
    };
    const readable = [115, 40, 76, 280, 115, 140, 176, 220, 220];

    expect(layout?.total).toBe(1114);
    expect(measure(1000)).toEqual([115, 40, 76, 200, 115, 96, 92, 190, 190]); // 이보다 좁으면 가로로 굴린다
    expect(measure(1150)).toEqual([115, 40, 76, 200, 115, 96, 92, 208, 208]);
    expect(measure(1310)).toEqual([115, 40, 76, 234, 115, 114, 176, 220, 220]);
    expect(measure(1382)).toEqual(readable);
    expect(measure(1600)).toEqual([...readable.slice(0, 7), 329, 329]);
    for (const frame of [1114, 1150, 1200, 1310, 1382, 1600]) expect(Math.abs(measure(frame).reduce((sum, px) => sum + px, 0) - frame)).toBeLessThanOrEqual(2);
  });
  it("pins the leading number columns and splits the first band over them (H1)", () => {
    expect(listFrozenOffsets(["sop_no", "version", "step_no", "description"], { sop_no: 115, version: 40, step_no: 76 }, ["sop_no", "version", "step_no"])).toEqual([0, 115, 155]);
    expect(listFrozenOffsets(["side", "doc_no"], { sop_no: 115 }, ["sop_no"])).toEqual([]);
    expect(listFrozenOffsets(null, {}, ["sop_no"])).toEqual([]);

    const bands = [{ label: "As-is", span: 4, tone: "asis" as const }, { label: "To-be", span: 5, tone: "tobe" as const }];
    expect(splitBandsAt(bands, 3)).toEqual([
      { label: "As-is", span: 3, tone: "asis", isFrozen: true },
      { label: "", span: 1, tone: "asis", isFrozen: false },
      { label: "To-be", span: 5, tone: "tobe", isFrozen: false },
    ]);
    expect(splitBandsAt(bands, 0).map((band) => band.isFrozen)).toEqual([false, false]);
  });
  it("spreads band tones over their columns", () => {
    expect(listBandTones([{ label: "As-is", span: 2, tone: "asis" }, { label: "To-be", span: 1, tone: "tobe" }], 4)).toEqual(["asis", "asis", "tobe", null]);
  });
});
