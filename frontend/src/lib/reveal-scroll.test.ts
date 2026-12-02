// 상자를 스크롤 칸 안에 보이게 하는 scrollTop - 이미 보이면 그대로(null), 위로 나갔으면 위에, 아래로 나갔으면 아래에 맞춘다(scrollIntoView "nearest"와 같은 규칙).
import { describe, expect, it } from "vitest";

import { findUnitElementId, getRevealScrollTop, getRoomScrollTop, pickRevealBlock, PICK_BAR_ROOM, readUntransformedBox } from "./reveal-scroll";

const view = { top: 44, bottom: 720 };

describe("getRevealScrollTop", () => {
  it("leaves a box that is already inside", () => {
    expect(getRevealScrollTop(view, { top: 300, bottom: 356 }, 900)).toBeNull();
    expect(getRevealScrollTop(view, { top: 44, bottom: 720 }, 900)).toBeNull();
  });
  it("brings a box above the view to the top edge", () => expect(getRevealScrollTop(view, { top: -200, bottom: -144 }, 900)).toBe(656));
  it("brings a box below the view to the bottom edge", () => expect(getRevealScrollTop(view, { top: 800, bottom: 856 }, 900)).toBe(1036));
  it("puts a box taller than the view at the top edge", () => expect(getRevealScrollTop(view, { top: 800, bottom: 1600 }, 900)).toBe(1656));
});

describe("readUntransformedBox", () => {
  it("takes the slide offset of the moving item back out of the measured box", () => {
    // 줄이 옛 자리(400px 위)에서 미끄러져 오는 중 - 지금 보이는 자리에서 그만큼을 되돌린 곳이 줄의 진짜 자리다
    expect(readUntransformedBox({ top: 100, bottom: 156 }, -400)).toEqual({ top: 500, bottom: 556 });
    expect(readUntransformedBox({ top: 100, bottom: 156 }, 0)).toEqual({ top: 100, bottom: 156 });
  });
});

describe("findUnitElementId", () => {
  const has = (ids: string[]) => (id: string) => ids.includes(id);
  it("prefers the text unit box", () => expect(findUnitElementId(7, has(["assign-paper-unit-7", "assign-paper-piece-7"]))).toBe("assign-paper-unit-7"));
  it("falls back to the table piece box", () => expect(findUnitElementId(7, has(["assign-paper-piece-7"]))).toBe("assign-paper-piece-7"));
  it("returns null when neither is drawn", () => expect(findUnitElementId(7, has([]))).toBeNull());
});

describe("pickRevealBlock", () => {
  it("aligns a box taller than the pane to its top edge", () => expect(pickRevealBlock(800, 676)).toBe("start"));
  it("keeps centering a box that fits", () => {
    expect(pickRevealBlock(676, 676)).toBe("center");
    expect(pickRevealBlock(56, 676)).toBe("center");
  });
  it("keeps the given fit block for a box that fits, start for a tall one", () => {
    expect(pickRevealBlock(56, 676, "nearest")).toBe("nearest");
    expect(pickRevealBlock(800, 676, "nearest")).toBe("start");
  });
});

describe("getRoomScrollTop", () => {
  it("leaves a picked box when its pick bar will fit below it", () => {
    expect(getRoomScrollTop(view, { top: 500, bottom: 720 - PICK_BAR_ROOM }, 900, PICK_BAR_ROOM)).toBeNull();
  });
  it("lifts a box at the pane bottom only by what the pick bar is short", () => {
    // 아래 끝 700 + 42 - 720 = 22px 모자라다
    expect(getRoomScrollTop(view, { top: 560, bottom: 700 }, 900, PICK_BAR_ROOM)).toBe(922);
  });
  it("never lifts the top of the box above the pane", () => {
    expect(getRoomScrollTop(view, { top: 60, bottom: 760 }, 900, PICK_BAR_ROOM)).toBe(916);
    expect(getRoomScrollTop(view, { top: 30, bottom: 760 }, 900, PICK_BAR_ROOM)).toBeNull();
  });
});
