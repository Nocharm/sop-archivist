// 긴 Tree의 그릴 줄 구간 셈(lib/row-window.ts) - 꼭 그릴 줄 둘레만 더하고, 빈 칸 끝에서 한 묶음씩 넓히고, 넘치면 먼 덩이부터 걷는다.
import { describe, expect, it } from "vitest";

import { countRows, growDown, growUp, hasRow, listPieces, normalizeRanges, openAt, pinRows, planRows, START_RANGES, trimRows, WINDOW_CAP, WINDOW_PAGE, type RowRange } from "./row-window";

describe("planRows", () => {
  it("draws the first page and leaves a tail when the list is longer", () => {
    expect(planRows(START_RANGES, 700)).toEqual({ segments: [{ kind: "rows", start: 0, end: 120 }], tailFrom: 120 });
  });

  it("draws a short list whole with no tail", () => {
    expect(planRows(START_RANGES, 80)).toEqual({ segments: [{ kind: "rows", start: 0, end: 80 }], tailFrom: null });
  });

  it("puts a space between ranges and before a range that does not start at the top", () => {
    expect(planRows([[240, 360], [600, 700]], 700).segments).toEqual([
      { kind: "space", start: 0, end: 240 },
      { kind: "rows", start: 240, end: 360 },
      { kind: "space", start: 360, end: 600 },
      { kind: "rows", start: 600, end: 700 },
    ]);
  });

  it("cuts ranges that reach past the end of a list that got shorter", () => {
    expect(planRows([[0, 120], [400, 520]], 450)).toEqual({ segments: [{ kind: "rows", start: 0, end: 120 }, { kind: "space", start: 120, end: 400 }, { kind: "rows", start: 400, end: 450 }], tailFrom: null });
    expect(planRows([[0, 120], [400, 520]], 300)).toEqual({ segments: [{ kind: "rows", start: 0, end: 120 }], tailFrom: 120 });
  });

  it("draws nothing for an empty list", () => {
    expect(planRows(START_RANGES, 0)).toEqual({ segments: [], tailFrom: null });
  });
});

describe("pinRows", () => {
  it("returns the same ranges when every pin is already drawn - no state change, no redraw", () => {
    expect(pinRows(START_RANGES, [-1, 0, 119], 5000)).toBe(START_RANGES);
  });

  it("adds one page around a far pin instead of everything down to it", () => {
    const ranges = pinRows(START_RANGES, [3000], 5000);
    expect(ranges).toEqual([[0, 120], [2940, 3060]]);
    expect(countRows(ranges)).toBe(2 * WINDOW_PAGE);
  });

  it("joins the island to a range it nearly touches - no sliver of space between", () => {
    expect(pinRows(START_RANGES, [200], 5000)).toEqual([[0, 260]]);
  });

  it("ignores a pin past the end of the list", () => {
    expect(pinRows(START_RANGES, [5000], 5000)).toBe(START_RANGES);
  });
});

describe("growing at the edge of a space", () => {
  const ranges: RowRange[] = [[0, 120], [2940, 3060]];

  it("grows the range before a space down by one page", () => {
    expect(growDown(ranges, 120)).toEqual([[0, 240], [2940, 3060]]);
  });

  it("grows the range after a space up by one page", () => {
    expect(growUp(ranges, 2940)).toEqual([[0, 120], [2820, 3060]]);
  });

  it("closes a space the two ends meet in", () => {
    expect(growDown([[0, 120], [200, 400]], 120)).toEqual([[0, 400]]);
  });

  it("opens one page inside a wide space, a little above the row in view, never outside the space", () => {
    expect(openAt(ranges, 1500, 120, 2940)).toEqual([[0, 120], [1470, 1590], [2940, 3060]]);
    expect(openAt(ranges, 130, 120, 2940)).toEqual([[0, 240], [2940, 3060]]);
    expect(openAt(ranges, 2930, 120, 2940)).toEqual([[0, 120], [2820, 3060]]);
  });
});

describe("trimRows", () => {
  const long: RowRange[] = [[0, 840]];

  it("cuts a range into page-aligned pieces", () => {
    expect(listPieces([[60, 300]])).toEqual([{ start: 60, end: 120 }, { start: 120, end: 240 }, { start: 240, end: 300 }]);
  });

  it("leaves ranges alone while they are within the cap", () => {
    const ranges: RowRange[] = [[0, WINDOW_CAP]];
    expect(trimRows(ranges, listPieces(ranges))).toBe(ranges);
  });

  it("drops the farthest pieces first, only until the cap is met", () => {
    // 화면은 끝 쪽 - 먼 것부터: 맨 앞 덩이, 그다음 덩이
    const drops = [{ start: 0, end: 120 }, { start: 120, end: 240 }, { start: 240, end: 360 }];
    const trimmed = trimRows(long, drops);
    expect(trimmed).toEqual([[240, 840]]);
    expect(countRows(trimmed)).toBe(WINDOW_CAP);
  });

  it("cuts a piece out of the middle of a range", () => {
    expect(trimRows(long, [{ start: 240, end: 360 }, { start: 600, end: 720 }])).toEqual([[0, 240], [360, 600], [720, 840]]);
  });

  it("returns the same ranges when nothing may be dropped", () => {
    expect(trimRows(long, [])).toBe(long);
  });
});

describe("normalizeRanges", () => {
  it("sorts, merges overlaps and drops empty ranges", () => {
    expect(normalizeRanges([[300, 400], [0, 120], [100, 200], [50, 50]], 1000)).toEqual([[0, 200], [300, 400]]);
    expect(hasRow([[0, 200], [300, 400]], 250)).toBe(false);
  });
});
