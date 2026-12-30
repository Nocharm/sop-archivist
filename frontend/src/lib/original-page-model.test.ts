import { describe, expect, it } from "vitest";

import type { PlaceMark } from "./original-place-model";
import {
  PAGE_SLACK_PX,
  type FlowBox,
  isFollowMissed,
  pickFollowTarget,
  planPageBreaks,
  planRowBreaks,
  readCssLength,
  readFollowMotion, planLineSplit, readGridLine,
} from "./original-page-model";

const stack = (heights: readonly number[], floating: readonly boolean[] = []): FlowBox[] => {
  let top = 0;
  return heights.map((height, i) => {
    const box = { top, bottom: top + height, floating: floating[i] ?? false };
    top += height;
    return box;
  });
};

describe("planPageBreaks", () => {
  it("starts a new page at the first child that runs past the paper", () => {
    expect(planPageBreaks(stack(Array(12).fill(100)), 400)).toEqual([4, 8]);
  });

  it("keeps a child that spills only into the bottom slack", () => {
    const boxes = stack([100, 100, 100, 100 + PAGE_SLACK_PX - 2, 100]);
    expect(planPageBreaks(boxes, 400)).toEqual([4]);
  });

  it("does not break for a floating box that reaches past the end", () => {
    const boxes = stack([100, 100, 100]);
    boxes.splice(1, 0, { top: 100, bottom: 900, floating: true });
    expect(planPageBreaks(boxes, 400)).toEqual([]);
  });

  it("puts a child taller than a page on its own page", () => {
    expect(planPageBreaks(stack([100, 900, 100]), 400)).toEqual([1, 2]);
    expect(planPageBreaks(stack([900, 100]), 400)).toEqual([1]);
  });

  it("measures each page from its first child", () => {
    const boxes = stack([100, 100, 100]).map((box) => ({ ...box, top: box.top + 50, bottom: box.bottom + 50 }));
    expect(planPageBreaks(boxes, 250)).toEqual([2]);
  });
});

describe("planRowBreaks", () => {
  it("splits rows by the first page's room, then whole pages", () => {
    const bottoms = Array.from({ length: 12 }, (_, i) => 50 * (i + 1));
    expect(planRowBreaks(bottoms, 150, 400)).toEqual([3, 11]);
  });

  it("returns a break at 0 when not even the first row fits", () => {
    expect(planRowBreaks([300, 350], 100, 400)).toEqual([0]);
  });
});

describe("readFollowMotion", () => {
  const view = { scrollTop: 1000, viewHeight: 600, repeating: false, reduced: false };

  it("only repaints when the target is already on screen", () => {
    expect(readFollowMotion({ ...view, targetTop: 1200, targetBottom: 1240 })).toBe("none");
  });

  it("scrolls smoothly for about a screen away", () => {
    expect(readFollowMotion({ ...view, targetTop: 1900, targetBottom: 1940 })).toBe("smooth");
    expect(readFollowMotion({ ...view, targetTop: 400, targetBottom: 440 })).toBe("smooth");
  });

  it("fades for far targets", () => {
    expect(readFollowMotion({ ...view, targetTop: 5000, targetBottom: 5040 })).toBe("fade");
  });

  it("jumps while a key repeats or motion is reduced", () => {
    expect(readFollowMotion({ ...view, targetTop: 5000, targetBottom: 5040, repeating: true })).toBe("instant");
    expect(readFollowMotion({ ...view, targetTop: 1900, targetBottom: 1940, reduced: true })).toBe("instant");
  });
});

describe("pickFollowTarget", () => {
  const mark = (id: string): PlaceMark => ({ id, paint: "p", exact: true });
  const marks = new Map<number, PlaceMark[]>([
    [1, [mark("sopa_0")]],
    [2, [mark("sopa_1"), mark("sopa_2")]],
    [3, [mark("sopa_1")]],
    [4, [mark("")]],
  ]);

  it("uses the latest pick after rendering", () => {
    expect(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [1], marks })).toEqual({ marks: [mark("sopa_0")] });
    const later = pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [2], marks });
    expect(later).toEqual({ marks: [mark("sopa_1"), mark("sopa_2")] });
  });

  it("gathers the marks of every picked line in pick order, one per paragraph", () => {
    // 번호 묶음 하나의 줄들 - 줄 2와 3은 같은 문단에서 났다
    const target = pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [2, 3, 1], marks });
    expect(target?.marks.map((one) => one.id)).toEqual(["sopa_1", "sopa_2", "sopa_0"]);
  });

  it("drops a stale render when the document changes", () => {
    expect(pickFollowTarget({ renderedDocId: 5, docId: 6, pickedIds: [1], marks })).toBeNull();
    expect(pickFollowTarget({ renderedDocId: null, docId: 6, pickedIds: [1], marks })).toBeNull();
  });

  it("skips picked lines without a place in this original", () => {
    expect(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [99, 2], marks })?.marks[0].id).toBe("sopa_1");
    expect(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [99], marks })).toBeNull();
    expect(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [], marks })).toBeNull();
  });

  it("keeps a missed mark so the view can say the place was not found", () => {
    expect(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [4], marks })).toEqual({ marks: [mark("")] });
    expect(isFollowMissed(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [4], marks }))).toBe(true);
    expect(isFollowMissed(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [1], marks }))).toBe(false);
  });

  it("paints the sent places strong and the pointed ones soft, and goes to the lead (the To-be pane)", () => {
    // 보낸 곳 1 · 2(진하게), 가리킨 추천 3(옅게 - 2와 같은 문단 sopa_1은 진한 칠에 이미 있다), 굴려 갈 곳은 3
    const target = pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [1, 2], softIds: [3, 1], leadId: 3, marks });
    expect(target).toEqual({ marks: [mark("sopa_0"), mark("sopa_1"), mark("sopa_2")], soft: [], lead: [mark("sopa_1")] });
    expect(isFollowMissed(target)).toBe(false);
  });

  it("carries the jump count so pressing the same figure again goes back to it", () => {
    // 그림 · 표 줄 짚기(사용자 요청 2026-12-06) - 같은 자리여도 수가 바뀌면 따라가기가 다시 굴린다
    expect(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [1], leadId: 3, nonce: 2, marks })).toEqual({ marks: [mark("sopa_0")], soft: [], lead: [mark("sopa_1")], nonce: 2 });
    expect(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [1], leadId: 3, marks })).not.toHaveProperty("nonce");
  });

  it("says a lead without a place in this original was not found, even with nothing to paint", () => {
    const target = pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [], softIds: [99], leadId: 99, marks });
    expect(target).toEqual({ marks: [], soft: [], lead: [] });
    expect(isFollowMissed(target)).toBe(true);
    expect(isFollowMissed(pickFollowTarget({ renderedDocId: 5, docId: 5, pickedIds: [], softIds: [4], leadId: 4, marks }))).toBe(true);
    expect(pickFollowTarget({ renderedDocId: 4, docId: 5, pickedIds: [], leadId: 1, marks })).toBeNull();
  });
});

describe("readCssLength", () => {
  it("reads the renderer's inline lengths as px", () => {
    expect(readCssLength("72pt")).toBe(96);
    expect(readCssLength("10px")).toBe(10);
    expect(readCssLength("1in")).toBe(96);
    expect(Number.isNaN(readCssLength("auto"))).toBe(true);
  });
});

describe("planLineSplit", () => {
  const split = (total: number, room: number, extra: Partial<Parameters<typeof planLineSplit>[0]> = {}) =>
    planLineSplit({ bottoms: Array.from({ length: total }, (_, i) => (i + 1) * 20), room, isStart: true, isAtTop: false, isWidowAllowed: false, isKept: false, ...extra });

  it("keeps the lines that fit", () => {
    expect([split(6, 80), split(6, 120)]).toEqual([4, 6]);
  });

  it("never leaves one line alone on either page", () => {
    expect([split(6, 20), split(6, 100), split(3, 40)]).toEqual([0, 4, 0]);
    expect([split(6, 20, { isWidowAllowed: true }), split(6, 100, { isWidowAllowed: true })]).toEqual([1, 5]);
  });

  it("moves a paragraph that must stay together, but not from the top of a page", () => {
    expect([split(6, 80, { isKept: true }), split(6, 80, { isKept: true, isAtTop: true })]).toEqual([0, 4]);
  });

  it("always leaves a line at the top of a page", () => {
    expect(split(3, 10, { isStart: false, isAtTop: true })).toBe(1);
  });
});

describe("readGridLine", () => {
  // Word에서 잰 값(18pt 격자) - 맑은 고딕 한 줄은 1.729em, 바탕은 1.3em
  it("snaps lines to the grid the way Word does", () => {
    const line = (natural: number, multiple: number) => Number(readGridLine(natural, 18, { multiple }).toFixed(2));
    expect([line(17.29, 1), line(17.29, 1.08), line(17.29, 1.5)]).toEqual([18, 19.44, 27]);
    expect([line(18.15, 1), line(18.15, 1.5)]).toEqual([36, 36]);
    expect([line(15.6, 1), line(18.2, 1.15), line(13.8, 0.8)]).toEqual([18, 36, 18]);
  });

  it("takes the larger of 'at least' and the grid", () => {
    expect([12, 20, 0].map((least) => readGridLine(13.8, 18, { least }))).toEqual([18, 20, 13.8]);
  });
});
