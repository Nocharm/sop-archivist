import { afterEach, describe, expect, it } from "vitest";

import { placeAbove, placeBelow, placeBeside, placeFlyout } from "@/components/ui/floating";

const rect = (top: number, height = 24, left = 100, width = 200): DOMRect => ({ top, left, width, height, bottom: top + height, right: left + width, x: left, y: top, toJSON: () => ({}) });

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
}

describe("placeBelow", () => {
  afterEach(() => setViewport(1024, 768));

  it("sits under the trigger, and flips above when only that side has room", () => {
    setViewport(1248, 720);
    expect(placeBelow(rect(100), { width: 200, height: 300 }, "start")).toEqual({ top: 128, left: 100 });
    expect(placeBelow(rect(600), { width: 200, height: 300 }, "start")).toEqual({ top: 296, left: 100 });
  });

  it("pulls a tall layer that fits neither side back inside the viewport", () => {
    // 줄 한가운데에서 연 긴 메뉴(As-is 줄 메뉴 약 570px) - 아래로도 위로도 안 들어가면 화면 아래 끝에 맞춘다(전에는 화면 밖으로 넘쳐 아래 항목을 누를 수 없었다)
    setViewport(1248, 720);
    const placed = placeBelow(rect(350), { width: 240, height: 570 }, "end");
    expect(placed.top).toBe(720 - 8 - 570);
    expect(placed.top + 570).toBeLessThanOrEqual(720 - 8);
  });

  it("pins a layer taller than the viewport to the top edge", () => {
    setViewport(1248, 400);
    expect(placeBelow(rect(200), { width: 240, height: 570 }, "start").top).toBe(8);
  });

  it("keeps the layer inside the left and right edges", () => {
    setViewport(400, 720);
    expect(placeBelow(rect(100, 24, 300, 90), { width: 200, height: 100 }, "start").left).toBe(400 - 200 - 8);
    expect(placeBelow(rect(100, 24, 0, 40), { width: 200, height: 100 }, "end").left).toBe(8);
  });
});

describe("placeFlyout", () => {
  afterEach(() => setViewport(1024, 768));

  // 떠 있는 상자의 위 · 아래 끝 - 내용이 상한까지 길 때
  const readEdges = (anchorTop: number, side?: "below" | "above") => {
    const pos = placeFlyout(rect(anchorTop, 24, 900, 90), 420, side);
    const top = pos.side === "below" ? pos.offset : window.innerHeight - pos.offset - pos.maxHeight;
    return { side: pos.side, top, bottom: top + pos.maxHeight, height: pos.maxHeight };
  };

  it("opens right under the button, and above it when only that side has room", () => {
    setViewport(1248, 720);
    expect(readEdges(100)).toMatchObject({ side: "below", top: 128 });
    expect(readEdges(600)).toMatchObject({ side: "above", bottom: 596 });
  });

  it("stays whole inside the window wherever the button is scrolled to, on the side it opened", () => {
    // 연 채로 카드 칸을 굴리면 단추가 화면 끝을 지나간다 - 따라 나가거나 납작해지면 읽을 수 없다
    for (const height of [720, 1080, 1440]) {
      setViewport(1248, height);
      for (const side of [undefined, "below", "above"] as const) {
        for (let top = -600; top <= height + 600; top += 20) {
          const edges = readEdges(top, side);
          expect(edges.top, `${side} ${top}/${height}`).toBeGreaterThanOrEqual(8);
          expect(edges.bottom, `${side} ${top}/${height}`).toBeLessThanOrEqual(height - 8);
          expect(edges.height, `${side} ${top}/${height}`).toBeGreaterThanOrEqual(200);
        }
      }
    }
  });
});

describe("placeAbove", () => {
  afterEach(() => setViewport(1024, 768));

  it("sits over the trigger and falls back below at the top edge", () => {
    setViewport(1248, 720);
    expect(placeAbove(rect(300), { width: 100, height: 40 }, "start").top).toBe(300 - 4 - 40);
    expect(placeAbove(rect(10), { width: 100, height: 40 }, "start").top).toBe(10 + 24 + 4);
  });
});

describe("placeBeside", () => {
  afterEach(() => setViewport(1024, 768));

  it("sits to the right of the trigger by default and flips left at the right edge", () => {
    setViewport(1248, 720);
    expect(placeBeside(rect(100, 24, 100, 200), { width: 120, height: 24 })).toEqual({ top: 100, left: 304 });
    expect(placeBeside(rect(100, 24, 1100, 140), { width: 120, height: 24 }).left).toBe(1100 - 4 - 120);
  });

  it("opens inward (left) for a rail on the right edge, and falls back to the right when the left has no room", () => {
    // 접은 오른쪽 칸(44px 레일)의 툴팁 - 화면 밖이 아니라 안쪽(왼쪽)으로 연다
    setViewport(1248, 720);
    expect(placeBeside(rect(300, 32, 1210, 32), { width: 120, height: 24 }, "left")).toEqual({ top: 304, left: 1210 - 4 - 120 });
    expect(placeBeside(rect(300, 32, 20, 32), { width: 120, height: 24 }, "left").left).toBe(20 + 32 + 4);
  });
});
