// 칩 +n 팝오버의 열고 닫기 - 올려 연 것은 칩 묶음을 떠나고 잠깐 뒤 닫히고, 누른 것은 바깥 누르기 · Esc까지 남는다(D8).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHIP_POP_CLOSE_MS, StatusChip, StatusChips } from "@/components/assign/status-chip";
import { formatFollowTip, shortenChipLabel, type Chip } from "@/lib/assign-model";

const base: Chip = { tone: "node", label: "Chapter 2 › 2.1", more: 0, inherited: null, isPending: false } as Chip;
const CHIPS: Chip[] = [{ ...base, tone: "noJustification", label: "" }, base];

let root: Root;
let host: HTMLElement;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const isOpen = () => find("c-pop") !== null;
// React는 pointerover · pointerout으로 들어감 · 떠남을 만든다
const enter = (el: Element) => act(async () => el.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: document.body })));
const leave = (el: Element) => act(async () => el.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })));
const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(StatusChips, { chips: CHIPS, testId: "c", t: (key: string) => key })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("compact line chip", () => {
  it("shortens the label to the last part and tells what it follows in the tooltip", () => {
    const t = (key: string, params?: Record<string, string | number>) => (params?.path ? `${key}:${params.path}` : key);
    expect(shortenChipLabel("Chapter 5 › 5.1")).toBe("5.1");
    expect(shortenChipLabel("Chapter 2")).toBe("Chapter 2");
    expect(formatFollowTip({ ...base, inherited: "paragraph" }, t)).toBe("assign.chip.follows.paragraph:Chapter 2 › 2.1");
    expect(formatFollowTip({ ...base, tone: "deleted", label: "", inherited: "document" }, t)).toBe("assign.chip.follows.document:assign.chip.deleted");
  });

  it("draws only an icon for an inherited chip, with the path as the tooltip", async () => {
    const t = (key: string, params?: Record<string, string | number>) => (params?.path ? `${key}:${params.path}` : key);
    await act(async () => root.render(createElement(StatusChip, { chip: { ...base, inherited: "paragraph" }, testId: "c", t, isCompact: true })));
    expect(find("c")?.textContent).toBe("2.1");
    expect(find("c")?.dataset.tip).toBe("assign.chip.follows.paragraph:Chapter 2 › 2.1");
    expect(find("c-follow")).not.toBeNull();
  });
});

describe("StatusChips +n popover", () => {
  it("closes a hover-opened popover a moment after the pointer leaves, keeps a clicked one until an outside click or Esc", async () => {
    const more = find("c-more")!;
    expect(find("c")?.dataset.tones).toBe("noJustification node");

    await enter(more);
    expect(isOpen()).toBe(true);
    await leave(more);
    expect(isOpen()).toBe(true); // 팝오버로 건너가는 손을 봐준다
    await wait(CHIP_POP_CLOSE_MS);
    expect(isOpen()).toBe(false);

    await act(async () => more.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await leave(more);
    await wait(CHIP_POP_CLOSE_MS * 3);
    expect(isOpen()).toBe(true);
    await act(async () => document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(isOpen()).toBe(false);

    await act(async () => more.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(isOpen()).toBe(false);
  });
});

describe("StatusChips tooltips (hover links hv3 · hv7)", () => {
  it("puts the to-do on No justification · Split · Deleted chips, the whole path and the section to point at on a sent-to chip", async () => {
    const tips = { hv: "n:2,6", tip: "Sent to WI › Chapter 2 › 2.1" };
    await act(async () => root.render(createElement(StatusChips, { chips: CHIPS, testId: "c", t: (key: string) => key, nodeHover: tips })));
    expect(find("c")?.dataset.tip).toBe("assign.chip.tip.noJustification");
    await act(async () => find("c-more")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const node = host.querySelector<HTMLElement>('[data-testid^="c-pop-"][data-tone="node"]');
    expect(node?.dataset.hv).toBe("n:2,6");
    expect(find("c-pop")?.textContent).toContain(tips.tip);

    for (const tone of ["split", "deleted"] as const) {
      await act(async () => root.render(createElement(StatusChips, { chips: [{ ...base, tone, label: "" }], testId: "c", t: (key: string) => key })));
      expect(find("c")?.dataset.tip).toBe(`assign.chip.tip.${tone}`);
    }
    await act(async () => root.render(createElement(StatusChips, { chips: [base], testId: "c", t: (key: string) => key, nodeHover: tips })));
    expect(find("c")?.dataset.tip).toBe(tips.tip);
    expect(find("c")?.dataset.hv).toBe("n:2,6");
  });
});
