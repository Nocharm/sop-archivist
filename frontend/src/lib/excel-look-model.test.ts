// "Excel 모양" 창에 드는 행 고르기와 파일의 칸 폭
import { describe, expect, it } from "vitest";

import { formatColumnLetter, pickRowsInView, readFileWidths } from "./excel-look-model";

const box = (row: number, top: number, bottom: number) => ({ row, top, bottom });

describe("Excel look", () => {
  it("takes the rows with at least a line of text in view, and counts a row drawn in several lines as one", () => {
    const boxes = [box(0, 60, 114), box(1, 114, 136), box(2, 136, 158), box(2, 158, 210), box(3, 210, 260)];

    expect(pickRowsInView(boxes, 100, 224)).toEqual([1, 2]);
    expect(pickRowsInView(boxes, 99, 225)).toEqual([0, 1, 2, 3]);
    expect(pickRowsInView(boxes, 150, 200)).toEqual([2]);
  });

  it("still takes one row when none shows enough", () => {
    expect(pickRowsInView([box(0, 0, 105), box(1, 105, 200)], 100, 112)).toEqual([1]);
    expect(pickRowsInView([], 0, 100)).toEqual([]);
  });

  it("turns the widths of the file into pixels at 100%", () => {
    expect(readFileWidths([14, 8, 16, 44, 16, 32, 34, 26, 40])).toEqual({ widths: [98, 56, 112, 308, 112, 224, 238, 182, 280], total: 1610 });
    expect([0, 8].map(formatColumnLetter)).toEqual(["A", "I"]);
  });
});
