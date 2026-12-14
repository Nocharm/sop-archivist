// 보낸 뒤 넘어가기 - 머무는 시간, 머무는 동안의 글쇠(취소 · 바로 끝내고 버림), 줄 보냄은 머물지 않음, 훅의 머묾 → 넘어감 → 막 넘어온 잠깐.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADVANCE_ARRIVE_MS, ADVANCE_DWELL_MS, ADVANCE_DWELL_REDUCED_MS, isAdvanceLive, readAdvanceDwell, readDwellKey, readScrollBehavior } from "@/lib/advance-motion";
import { useAdvanceMotion, type AdvanceMotion } from "@/lib/use-advance-motion";

describe("readAdvanceDwell", () => {
  it("dwells 350~450ms after a key send of a group, and only briefly with reduced motion", () => {
    // Arrange · Act
    const dwell = readAdvanceDwell({ advance: true, nLines: 0, isReduced: false });
    const reduced = readAdvanceDwell({ advance: true, nLines: 0, isReduced: true });

    // Assert
    expect(dwell).toBe(ADVANCE_DWELL_MS);
    expect(ADVANCE_DWELL_MS).toBeGreaterThanOrEqual(350);
    expect(ADVANCE_DWELL_MS).toBeLessThanOrEqual(450);
    expect(reduced).toBe(ADVANCE_DWELL_REDUCED_MS);
    expect(ADVANCE_DWELL_REDUCED_MS).toBeLessThan(ADVANCE_DWELL_MS);
  });

  it("does not dwell (nor move on) when lines were sent or a button sent", () => {
    expect(readAdvanceDwell({ advance: true, nLines: 1, isReduced: false })).toBeNull();
    expect(readAdvanceDwell({ advance: false, nLines: 0, isReduced: false })).toBeNull();
  });
});

describe("readDwellKey", () => {
  it("finishes the move and drops a sending key, so Enter twice never sends twice", () => {
    for (const id of ["assign", "also", "pick_1", "pick_2", "pick_3", "deleted"] as const) expect(readDwellKey(id)).toBe("finish");
  });

  it("cancels the move for a key that moves the cursor, and for undo and redo (their answer moves the cursor)", () => {
    for (const id of ["move_next", "move_prev", "extend_next", "extend_prev", "next_unassigned", "undo", "redo"] as const) expect(readDwellKey(id)).toBe("cancel");
  });

  it("lets the other keys through without touching the move", () => {
    for (const id of ["tab_send", "tab_preview", "find", "open_lines", "help"] as const) expect(readDwellKey(id)).toBe("pass");
  });
});

describe("isAdvanceLive", () => {
  it("is live only while the pick is the one of the send - a click or a search that changed it cancels", () => {
    const pick = { cursor: 1 };
    expect(isAdvanceLive({ pick }, pick)).toBe(true);
    expect(isAdvanceLive({ pick }, { cursor: 1 })).toBe(false);
    expect(isAdvanceLive(null, pick)).toBe(false);
  });
});

describe("readScrollBehavior", () => {
  it("scrolls smoothly within two screens and jumps when farther or with reduced motion", () => {
    expect(readScrollBehavior(300, 600, false)).toBe("smooth");
    expect(readScrollBehavior(1200, 600, false)).toBe("smooth");
    expect(readScrollBehavior(1201, 600, false)).toBe("auto");
    expect(readScrollBehavior(10, 600, true)).toBe("auto");
    expect(readScrollBehavior(10, 0, false)).toBe("auto");
  });
});

describe("useAdvanceMotion", () => {
  let root: Root;
  let host: HTMLElement;
  let motion: AdvanceMotion<{ id: number }, number> | null = null;
  const gone: number[] = [];

  function Probe({ refuse }: { refuse: boolean }) {
    motion = useAdvanceMotion<{ id: number }, number>((pending) => {
      if (refuse) return null;
      gone.push(pending.id);
      return pending.id + 100;
    });
    return createElement("output", { "data-pending": motion.pending?.id ?? "", "data-arrive": motion.arrive ?? "" });
  }

  const render = (refuse = false) => act(() => root.render(createElement(Probe, { refuse })));
  const readOutput = () => host.querySelector("output") as HTMLOutputElement;

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    gone.length = 0;
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  it("dwells, then moves on and plays the short arrival", () => {
    // Arrange
    render();

    // Act
    act(() => motion?.start({ id: 7 }, ADVANCE_DWELL_MS));

    // Assert - 머무는 동안은 넘어가지 않는다
    expect(readOutput().dataset.pending).toBe("7");
    act(() => vi.advanceTimersByTime(ADVANCE_DWELL_MS - 1));
    expect(gone).toEqual([]);
    act(() => vi.advanceTimersByTime(1));
    expect(gone).toEqual([7]);
    expect(readOutput().dataset.pending).toBe("");
    expect(readOutput().dataset.arrive).toBe("a");
    act(() => vi.advanceTimersByTime(ADVANCE_ARRIVE_MS));
    expect(readOutput().dataset.arrive).toBe("");
  });

  it("cancel keeps the cursor where the person moved it", () => {
    render();
    act(() => motion?.start({ id: 7 }, ADVANCE_DWELL_MS));

    act(() => motion?.cancel());
    act(() => vi.advanceTimersByTime(ADVANCE_DWELL_MS * 2));

    expect(gone).toEqual([]);
    expect(readOutput().dataset.pending).toBe("");
    expect(readOutput().dataset.arrive).toBe("");
  });

  it("finish moves on at once and once only - the timer does not move again", () => {
    render();
    act(() => motion?.start({ id: 7 }, ADVANCE_DWELL_MS));

    let result: number | null = null;
    act(() => {
      result = motion?.finish() ?? null;
    });
    act(() => vi.advanceTimersByTime(ADVANCE_DWELL_MS * 2));

    expect(result).toBe(107);
    expect(gone).toEqual([7]);
    expect(motion?.finish()).toBeNull();
  });

  it("alternates the arrival so back-to-back moves replay it", () => {
    render();
    act(() => motion?.start({ id: 1 }, ADVANCE_DWELL_REDUCED_MS));
    act(() => vi.advanceTimersByTime(ADVANCE_DWELL_REDUCED_MS));
    expect(readOutput().dataset.arrive).toBe("a");

    act(() => motion?.start({ id: 2 }, ADVANCE_DWELL_REDUCED_MS));
    act(() => vi.advanceTimersByTime(ADVANCE_DWELL_REDUCED_MS));

    expect(readOutput().dataset.arrive).toBe("b");
    expect(gone).toEqual([1, 2]);
  });

  it("plays no arrival when onGo did not move", () => {
    render(true);
    act(() => motion?.start({ id: 7 }, ADVANCE_DWELL_MS));

    act(() => vi.advanceTimersByTime(ADVANCE_DWELL_MS));

    expect(readOutput().dataset.arrive).toBe("");
  });

  it("forgets the timer when the screen goes away", () => {
    render();
    act(() => motion?.start({ id: 7 }, ADVANCE_DWELL_MS));

    act(() => root.unmount());
    vi.advanceTimersByTime(ADVANCE_DWELL_MS * 2);
    root = createRoot(host);

    expect(gone).toEqual([]);
  });
});
