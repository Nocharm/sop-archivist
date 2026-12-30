// 입력 칸이 옮겨 가는 움직임의 셈 - 어디서 떠나 어디에 서고, 빈 칸은 점을 따라 펼쳐지는가
import { describe, expect, it } from "vitest";

import { planGlideFrame, readGlideMs, type GlideInput } from "./cell-glide";

const FROM = { x: 300, y: 100, w: 200, h: 54 };
const TO = { x: 300, y: 122, w: 200, h: 40 };
const DOT = { from: { x: 306, y: 129, w: 7, h: 7 }, to: { x: 485, y: 130, w: 7, h: 7 }, foldedHeight: 22 };

describe("cell glide", () => {
  it("leaves from the box before and stands on the new cell", () => {
    const input: GlideInput = { from: FROM, to: TO, dot: null };

    expect(planGlideFrame(input, 0)).toEqual({ scroll: 0, dx: 0, dy: -22, w: 200, h: 54, dot: null, text: 1, panel: 1 });
    expect(planGlideFrame(input, readGlideMs(input))).toMatchObject({ scroll: 1, dx: 0, w: 200, h: 40 });
  });

  it("folds down to the dot of an empty cell, then opens as the dot goes to the corner", () => {
    const input: GlideInput = { from: FROM, to: TO, dot: DOT };
    const folded = planGlideFrame(input, 170);
    const half = planGlideFrame(input, 230);

    expect(planGlideFrame(input, 0)).toMatchObject({ dy: -22, w: 200, h: 54, dot: { x: 6, y: 7 }, panel: 0 });
    expect(folded).toMatchObject({ dx: 0, dy: 0, w: 23, h: 22, dot: { x: 6, y: 7 }, text: 0 });
    expect(half.w - (half.dot?.x ?? 0)).toBeGreaterThanOrEqual(15); // 점은 늘 상자 안에 있다
    expect(planGlideFrame(input, readGlideMs(input))).toEqual({ scroll: 1, dx: 0, dy: 0, w: 200, h: 40, dot: { x: 185, y: 8 }, text: 1, panel: 1 });
  });

  it("opens an empty cell from its dot when no cell was open", () => {
    const input: GlideInput = { from: null, to: TO, dot: DOT };

    expect(planGlideFrame(input, 0)).toMatchObject({ dx: 0, dy: 0, w: 23, h: 22 });
    expect(readGlideMs(input)).toBeLessThan(readGlideMs({ ...input, from: FROM }));
  });
});
