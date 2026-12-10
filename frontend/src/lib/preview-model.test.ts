// Preview(사용자 결정 2026-12-05 D21)의 순수 셈 - 보기 차례(O), 어디에 서는지(탭 · 떠 있는 창 · 2240px부터 옆 칸), 위아래 손잡이 · 떠 있는 창의 기억과 한계.
import { describe, expect, it } from "vitest";

import type { ParagraphState } from "./api-assign";
import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";
import {
  FLOAT_MIN_H,
  FLOAT_MIN_W,
  FLOAT_W,
  SPLIT_DEFAULT,
  SPLIT_MAX,
  SPLIT_MIN,
  canDockSide,
  clampFloatRect,
  clampSplit,
  cyclePreviewMode,
  formatFloatRect,
  isPreviewShown,
  moveFloatRect,
  parseFloatRect,
  parsePreviewDock,
  parseSplit,
  placeFloatStart,
  readShownDock,
  readShownTab,
  readSplitDrag,
  readTobePreviewTarget,
  resizeFloatRect,
} from "./preview-model";

const VIEW = { w: 1728, h: 1000 };

describe("the Preview mode", () => {
  it("cycles split → As-is only → To-be only → split with O", () => {
    expect(cyclePreviewMode("split")).toBe("asis");
    expect(cyclePreviewMode("asis")).toBe("tobe");
    expect(cyclePreviewMode("tobe")).toBe("split");
  });
});

describe("where the Preview stands", () => {
  it("can stand as a fifth column only from 2240px", () => {
    expect([2239, 2240, 2560].map(canDockSide)).toEqual([false, true, true]);
  });

  it("goes back to the tab under 2240px and returns to the side column when the window widens", () => {
    expect(readShownDock("side", 2239)).toBe("tab");
    expect(readShownDock("side", 2240)).toBe("side");
    expect(readShownDock("float", 1080)).toBe("float");
    expect(readShownDock("float", 2560)).toBe("float");
    expect(readShownDock("tab", 2560)).toBe("tab");
  });

  it("keeps the right column on Send while the Preview floats or stands beside it", () => {
    expect(readShownTab("preview", "float")).toBe("send");
    expect(readShownTab("preview", "side")).toBe("send");
    expect(readShownTab("preview", "tab")).toBe("preview");
    expect(readShownTab("send", "tab")).toBe("send");
    // Batch 탭(사용자 결정 2026-12-06)은 Preview가 어디에 서든 그대로다
    expect(readShownTab("batch", "float")).toBe("batch");
    expect(readShownTab("batch", "side")).toBe("batch");
  });

  it("is shown when it floats or stands beside, and as a tab only on the Preview tab of an open column", () => {
    expect(isPreviewShown("float", "send", true)).toBe(true);
    expect(isPreviewShown("side", "send", false)).toBe(true);
    expect(isPreviewShown("tab", "preview", false)).toBe(true);
    expect(isPreviewShown("tab", "preview", true)).toBe(false);
    expect(isPreviewShown("tab", "send", false)).toBe(false);
    expect(isPreviewShown("tab", "batch", false)).toBe(false);
    expect(isPreviewShown("float", "batch", false)).toBe(true);
  });
});

describe("the split between As-is and To-be", () => {
  it("keeps the As-is share between the limits and reads a broken value as the default", () => {
    expect(clampSplit(0.05)).toBe(SPLIT_MIN);
    expect(clampSplit(0.95)).toBe(SPLIT_MAX);
    expect(clampSplit(0.4)).toBe(0.4);
    expect(clampSplit(Number.NaN)).toBe(SPLIT_DEFAULT);
  });

  it("reads the remembered share and falls back to the default", () => {
    expect(parseSplit("0.3")).toBe(0.3);
    expect(parseSplit("2")).toBe(SPLIT_MAX);
    expect([parseSplit(null), parseSplit(""), parseSplit("half")]).toEqual([SPLIT_DEFAULT, SPLIT_DEFAULT, SPLIT_DEFAULT]);
  });

  it("turns the dragged handle into the share of the body above it", () => {
    expect(readSplitDrag(400, 100, 600)).toBe(0.5);
    expect(readSplitDrag(120, 100, 600)).toBe(SPLIT_MIN);
    expect(readSplitDrag(400, 100, 0)).toBe(SPLIT_DEFAULT);
  });
});

describe("the remembered dock", () => {
  it("reads tab · float · side and anything else as the tab", () => {
    expect(["tab", "float", "side"].map(parsePreviewDock)).toEqual(["tab", "float", "side"]);
    expect([null, "", "window"].map(parsePreviewDock)).toEqual(["tab", "tab", "tab"]);
  });
});

describe("the floating window", () => {
  it("first stands over the To-be tree, 560px wide and 74% of the board high", () => {
    const rect = placeFloatStart({ left: 72, top: 100, width: 1656, height: 900 }, 1200, VIEW);
    expect(rect.w).toBe(FLOAT_W);
    expect(rect.h).toBe(666);
    expect(rect.x + rect.w).toBeLessThanOrEqual(1200);
    expect(rect.x).toBeGreaterThan(72);
    expect(rect.y).toBeGreaterThanOrEqual(100);
  });

  it("starts inside a small window even when the board was not measured", () => {
    const rect = placeFloatStart({ left: 0, top: 0, width: 0, height: 0 }, 0, { w: 1080, h: 700 });
    expect(clampFloatRect(rect, { w: 1080, h: 700 })).toEqual(rect);
  });

  it("never leaves the window and never shrinks under the minimum size", () => {
    expect(clampFloatRect({ x: -40, y: -10, w: 560, h: 600 }, VIEW)).toEqual({ x: 0, y: 0, w: 560, h: 600 });
    expect(clampFloatRect({ x: 1500, y: 900, w: 560, h: 600 }, VIEW)).toEqual({ x: 1728 - 560, y: 400, w: 560, h: 600 });
    expect(clampFloatRect({ x: 10, y: 10, w: 100, h: 50 }, VIEW)).toMatchObject({ w: FLOAT_MIN_W, h: FLOAT_MIN_H });
    expect(clampFloatRect({ x: 0, y: 0, w: 4000, h: 3000 }, VIEW)).toEqual({ x: 0, y: 0, w: 1728, h: 1000 });
  });

  it("moves by the drag and stops at the edges of the window", () => {
    const start = { x: 100, y: 100, w: 560, h: 600 };
    expect(moveFloatRect(start, 50, -20, VIEW)).toEqual({ x: 150, y: 80, w: 560, h: 600 });
    expect(moveFloatRect(start, -500, 2000, VIEW)).toEqual({ x: 0, y: 400, w: 560, h: 600 });
  });

  it("grows from the corner and stops at the minimum and at the window", () => {
    const start = { x: 100, y: 100, w: 560, h: 600 };
    expect(resizeFloatRect(start, 40, 30, VIEW)).toEqual({ x: 100, y: 100, w: 600, h: 630 });
    expect(resizeFloatRect(start, -900, -900, VIEW)).toEqual({ x: 100, y: 100, w: FLOAT_MIN_W, h: FLOAT_MIN_H });
    expect(resizeFloatRect(start, 5000, 5000, VIEW)).toEqual({ x: 100, y: 100, w: 1628, h: 900 });
  });

  it("is remembered as four whole numbers and a broken value is forgotten", () => {
    expect(formatFloatRect({ x: 10.4, y: 20, w: 560, h: 600.6 })).toBe("10,20,560,601");
    expect(parseFloatRect("10,20,560,601")).toEqual({ x: 10, y: 20, w: 560, h: 601 });
    expect([parseFloatRect(null), parseFloatRect(""), parseFloatRect("1,2,3"), parseFloatRect("a,b,c,d")]).toEqual([null, null, null, null]);
  });
});

describe("the To-be pane head", () => {
  const index = buildParagraphIndex([
    makeDocument(50, "tobe", "WI-QA-0201", [{ id: 2, level: 1, label: "2.1", title: "Record" }]),
    { ...makeDocument(51, "tobe", "", [{ id: 4, level: 1, label: "Chapter 3", title: "Cleanup" }]), title: "Cleaning WI" },
  ]);
  const sent: ParagraphState = { id: 101, document_id: 1, state: "assigned", hidden: false, targets: [{ kind: "paragraph", paragraph_id: 2, via: "paragraph", mapping_id: 9 }], line_targets: null, cards: [] };

  it("names the To-be paragraph the cursor paragraph was sent to, else the pointed suggestion, from the server's targets", () => {
    expect(readTobePreviewTarget(sent, 4, index)).toEqual({ paragraphId: 2, documentLabel: "WI-QA-0201", paragraphLabel: "2.1", isSent: true });
    expect(readTobePreviewTarget(undefined, 4, index)).toEqual({ paragraphId: 4, documentLabel: "Cleaning WI", paragraphLabel: "Chapter 3", isSent: false });
    expect(readTobePreviewTarget(undefined, null, index)).toBeNull();
    expect(readTobePreviewTarget(undefined, 99, index)).toBeNull();
  });

  it("names a To-be paragraph picked in the tree when there is no As-is paragraph at all", () => {
    // To-be만 올린 묶음(번들) - 커서 문단 · 보낸 곳 · 추천이 없어도 고른 문단을 짚는다(넘김 M)
    expect(readTobePreviewTarget(undefined, null, index, 4)).toEqual({ paragraphId: 4, documentLabel: "Cleaning WI", paragraphLabel: "Chapter 3", isSent: false });
  });

  it("names the To-be paragraph a person picked before the sent one and the pointed suggestion", () => {
    expect(readTobePreviewTarget(sent, 2, index, 4)).toEqual({ paragraphId: 4, documentLabel: "Cleaning WI", paragraphLabel: "Chapter 3", isSent: false });
    expect(readTobePreviewTarget(sent, 4, index, 2)).toEqual({ paragraphId: 2, documentLabel: "WI-QA-0201", paragraphLabel: "2.1", isSent: true });
    expect(readTobePreviewTarget(sent, 4, index, 99)).toEqual({ paragraphId: 2, documentLabel: "WI-QA-0201", paragraphLabel: "2.1", isSent: true }); // 지금 목록에 없는 문단은 건너뛴다
  });

  it("names the suggestion a person pointed at before the sent paragraph, but the first suggestion pointed by default comes after it", () => {
    expect(readTobePreviewTarget(sent, 4, index, null, true)).toEqual({ paragraphId: 4, documentLabel: "Cleaning WI", paragraphLabel: "Chapter 3", isSent: false });
    expect(readTobePreviewTarget(sent, 4, index, null, false)).toEqual({ paragraphId: 2, documentLabel: "WI-QA-0201", paragraphLabel: "2.1", isSent: true });
    expect(readTobePreviewTarget(undefined, 2, index, 4, false)?.paragraphId).toBe(4); // 처음 가리킴보다는 나무에서 고른 문단이 먼저
    expect(readTobePreviewTarget(sent, 99, index, null, true)?.paragraphId).toBe(2); // 나무에 없는 추천은 건너뛴다
  });

  it("names the suggestion a person pointed at over the To-be paragraph picked in the tree, since picking clears the pointer and the pointer came later", () => {
    expect(readTobePreviewTarget(sent, 4, index, 2, true)).toEqual({ paragraphId: 4, documentLabel: "Cleaning WI", paragraphLabel: "Chapter 3", isSent: false });
    expect(readTobePreviewTarget(sent, 99, index, 4, true)?.paragraphId).toBe(4); // 나무에 없는 추천이면 고른 문단
  });
});
