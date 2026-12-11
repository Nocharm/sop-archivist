// @vitest-environment node
import { describe, expect, it } from "vitest";

import { buildMarkCommands, checkRange, keepListCursor, listMarkTargets, listMarkedIds, listRemovedRows, pickCursorAfter, readListCursor, readScanPhase, stepListCursor } from "./tobe-only-model";

const READY = { undecided: 0, isForced: false, hasData: true, isLoading: false, hasError: false, isSweeping: false };

describe("readScanPhase", () => {
  it("waits for the As-is to be decided, unless the person scans anyway", () => {
    expect(readScanPhase({ ...READY, undecided: 3, hasData: false })).toBe("blocked");
    expect(readScanPhase({ ...READY, undecided: 3, isForced: true, hasData: false, isLoading: true, isSweeping: true })).toBe("scanning");
  });

  it("shows the list at once when nothing changed since the last scan", () => {
    expect(readScanPhase(READY)).toBe("ready");
  });

  it("keeps scanning until the band has finished its round, even if the answer is already here", () => {
    expect(readScanPhase({ ...READY, isSweeping: true })).toBe("scanning");
    expect(readScanPhase({ ...READY, hasData: false, isLoading: true })).toBe("scanning");
  });

  it("keeps the list on screen while a later change is read again", () => {
    expect(readScanPhase({ ...READY, isLoading: true })).toBe("ready");
  });

  it("stops on a failed read, also in the middle of the band", () => {
    expect(readScanPhase({ ...READY, hasData: false, hasError: true, isSweeping: true })).toBe("failed");
    expect(readScanPhase({ ...READY, hasError: true })).toBe("failed");
  });
});

describe("picking", () => {
  const ORDER = [11, 12, 13, 14];

  it("checks every row between the anchor and the clicked row, either way", () => {
    expect([...checkRange(ORDER, new Set([14]), 11, 13)].sort()).toEqual([11, 12, 13, 14]);
    expect([...checkRange(ORDER, new Set(), 13, 12)].sort()).toEqual([12, 13]);
    expect([...checkRange(ORDER, new Set(), null, 12)]).toEqual([12]);
    expect([...checkRange(ORDER, new Set(), 99, 12)]).toEqual([12]); // 닻이 목록에서 사라졌다
  });

  it("acts on the checked rows in list order, or on the cursor row alone", () => {
    expect(listMarkTargets(ORDER, new Set([13, 11, 99]), 12)).toEqual([11, 13]);
    expect(listMarkTargets(ORDER, new Set(), 12)).toEqual([12]);
    expect(listMarkTargets(ORDER, new Set([99]), null)).toEqual([]);
  });

  it("starts at the first row and stops at both ends", () => {
    expect(readListCursor(ORDER, null)).toBe(11);
    expect(readListCursor(ORDER, 13)).toBe(13);
    expect(readListCursor(ORDER, 99)).toBe(11);
    expect(readListCursor([], 13)).toBeNull();
    expect(stepListCursor(ORDER, 11, -1)).toBe(11);
    expect(stepListCursor(ORDER, 11, 1)).toBe(12);
    expect(stepListCursor(ORDER, 14, 1)).toBe(14);
    expect(stepListCursor([], null, 1)).toBeNull();
  });

  it("keeps a lost cursor beside its old place", () => {
    expect(keepListCursor(ORDER, [11, 14], 12)).toBe(14);
    expect(keepListCursor(ORDER, [11, 12], 14)).toBe(12);
    expect(keepListCursor(ORDER, [11, 14], 14)).toBe(14);
    expect(keepListCursor(ORDER, [], 12)).toBeNull();
  });

  it("moves the cursor to the next row that stays after a write", () => {
    expect(pickCursorAfter(ORDER, new Set([12, 13]), 12)).toBe(14);
    expect(pickCursorAfter(ORDER, new Set([13, 14]), 14)).toBe(12);
    expect(pickCursorAfter(ORDER, new Set([11]), 13)).toBe(13);
    expect(pickCursorAfter(ORDER, new Set(ORDER), 12)).toBeNull();
  });
});

describe("mark commands", () => {
  it("puts one mark op alone in a save and splits more than 500 paragraphs", () => {
    const ids = Array.from({ length: 501 }, (_, index) => index + 1);
    const commands = buildMarkCommands("added", ids);

    expect(commands.map((command) => (command.type === "save" ? command.ops.length : 0))).toEqual([1, 1]);
    expect(commands.map((command) => listMarkedIds(command).length)).toEqual([500, 1]);
    expect(commands[0]).toMatchObject({ type: "save", ops: [{ op: "mark", mark: "added" }], sources: [], pick: null });
    expect(buildMarkCommands("no_row", [])).toEqual([]);
  });

  it("reads no paragraph from other commands", () => {
    expect(listMarkedIds({ type: "undo" })).toEqual([]);
    expect(listMarkedIds({ type: "save", ops: [{ op: "remove", mapping_ids: [1] }], sources: [], pick: null })).toEqual([]);
  });
});

it("knows the rows a remove takes away", () => {
  expect(listRemovedRows({ type: "save", ops: [{ op: "remove", mapping_ids: [7, 8] }], sources: [], pick: null })).toEqual([7, 8]);
  expect(listRemovedRows({ type: "undo" })).toEqual([]);
});
