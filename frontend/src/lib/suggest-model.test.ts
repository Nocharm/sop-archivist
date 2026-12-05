// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { RecommendCandidate } from "./api-assign";
import { AI_RANK_WAIT_MS, SUGGEST_REVEAL_MS, findPointedIndex, isAiRankWaiting, pressSuggestion, readPointedNodeId, readRevealDelay, readShownPointer, stepSuggestion } from "./suggest-model";

const cards = (...nodeIds: number[]): RecommendCandidate[] => nodeIds.map((node_id) => ({ node_id, basis: ["text"] }));

describe("pointing at a suggestion (D20)", () => {
  it("shows the first card as pointed until a person points, and none while a tree pick takes Enter", () => {
    expect(readShownPointer(null, "g101", cards(4, 2, 3), false)).toBe(0);
    expect(readShownPointer(null, "g101", cards(4, 2, 3), true)).toBeNull();
    expect(readShownPointer(null, "g101", [], false)).toBeNull();
    expect(readShownPointer({ subject: "g101", nodeId: 2 }, "g101", cards(4, 2, 3), true)).toBe(1); // 가리킨 것이 나무 고름보다 나중이다
  });

  it("names the pointed section for the link lines and Preview", () => {
    expect(readPointedNodeId(null, "g101", cards(4, 2), false)).toBe(4);
    expect(readPointedNodeId({ subject: "g101", nodeId: 2 }, "g101", cards(4, 2), false)).toBe(2);
    expect(readPointedNodeId(null, "g101", cards(4, 2), true)).toBeNull();
  });

  it("drops a pointer of another group or of a section that left the list", () => {
    expect(findPointedIndex({ subject: "g102", nodeId: 2 }, "g101", cards(4, 2))).toBeNull();
    expect(findPointedIndex({ subject: "g101", nodeId: 9 }, "g101", cards(4, 2))).toBeNull();
    expect(findPointedIndex({ subject: "g101", nodeId: 7 }, "g101", cards(4, 2, 3, 7))).toBeNull(); // 넷째는 카드가 없다
    expect(readShownPointer({ subject: "g101", nodeId: 9 }, "g101", cards(4, 2), false)).toBe(0);
  });

  it("points on the first press, sends on the second press of the same card", () => {
    const first = pressSuggestion(null, "g101", cards(4, 2), 0, false);
    expect(first).toEqual({ action: "point", pointer: { subject: "g101", nodeId: 4 } });

    const second = pressSuggestion({ subject: "g101", nodeId: 4 }, "g101", cards(4, 2), 0, false);
    expect(second).toEqual({ action: "send", candidate: { node_id: 4, basis: ["text"] } });
  });

  it("moves the pointer when another card is pressed, and follows the section if the list is reordered", () => {
    expect(pressSuggestion({ subject: "g101", nodeId: 4 }, "g101", cards(4, 2), 1, false)).toEqual({ action: "point", pointer: { subject: "g101", nodeId: 2 } });
    // AI 순위가 와서 차례가 바뀌었다 - 1에 새 섹션이 오면 그 1은 처음 누른 것이다
    expect(pressSuggestion({ subject: "g101", nodeId: 4 }, "g101", cards(2, 4), 0, false)).toEqual({ action: "point", pointer: { subject: "g101", nodeId: 2 } });
  });

  it("does nothing while the suggestions reload, or for a card that is not there", () => {
    expect(pressSuggestion({ subject: "g101", nodeId: 4 }, "g101", cards(4, 2), 0, true)).toEqual({ action: "none" });
    expect(pressSuggestion(null, "g101", cards(4), 2, false)).toEqual({ action: "none" });
    expect(pressSuggestion(null, null, cards(4), 0, false)).toEqual({ action: "none" });
  });

  it("steps with the arrows from the shown pointer and stops at the ends", () => {
    expect(stepSuggestion(null, "g101", cards(4, 2, 3), 1, false, false)).toEqual({ subject: "g101", nodeId: 2 }); // 처음은 1을 가리킨다
    expect(stepSuggestion({ subject: "g101", nodeId: 3 }, "g101", cards(4, 2, 3), 1, false, false)).toEqual({ subject: "g101", nodeId: 3 });
    expect(stepSuggestion({ subject: "g101", nodeId: 2 }, "g101", cards(4, 2, 3), -1, false, false)).toEqual({ subject: "g101", nodeId: 4 });
    expect(stepSuggestion(null, "g101", cards(4, 2, 3), 1, true, false)).toEqual({ subject: "g101", nodeId: 4 }); // 나무 고름 뒤 ↓는 첫 카드부터
    expect(stepSuggestion(null, "g101", cards(4, 2, 3), -1, true, false)).toEqual({ subject: "g101", nodeId: 3 });
    expect(stepSuggestion(null, "g101", [], 1, false, false)).toBeNull();
    expect(stepSuggestion(null, "g101", cards(4, 2), 1, false, true)).toBeNull();
  });
});

describe("the late suggestion list (D19)", () => {
  it("waits longer on a group already sent, so its targets are read first", () => {
    expect(readRevealDelay(true)).toBe(SUGGEST_REVEAL_MS.sent);
    expect(readRevealDelay(false)).toBe(SUGGEST_REVEAL_MS.unsent);
    expect(SUGGEST_REVEAL_MS.sent).toBeGreaterThan(SUGGEST_REVEAL_MS.unsent);
  });

  it("waits 0.9 s on a sent group and 0.4 s on an unsent one (user request 2026-12-05 P4)", () => {
    expect(SUGGEST_REVEAL_MS).toEqual({ sent: 900, unsent: 400 });
  });
});

describe("waiting for the AI rank of the picked group (P4)", () => {
  const waiting = { aiState: "pending", isGroupPending: true, isSent: false, failed: false, isTimedOut: false } as const;

  it("waits while the AI is on and the server says this group's rank job is queued or running", () => {
    expect(isAiRankWaiting(waiting)).toBe(true);
  });

  it("does not wait for a group whose rank is in, or that the server is not ranking, while other groups of the page still wait", () => {
    expect(isAiRankWaiting({ ...waiting, isGroupPending: false })).toBe(false);
  });

  it("falls back to the Text suggestions when the AI is off, failed, or the request failed", () => {
    expect(isAiRankWaiting({ ...waiting, aiState: "off", isGroupPending: false })).toBe(false);
    expect(isAiRankWaiting({ ...waiting, aiState: "failed" })).toBe(false);
    expect(isAiRankWaiting({ ...waiting, aiState: "ready" })).toBe(false);
    expect(isAiRankWaiting({ ...waiting, failed: true })).toBe(false);
  });

  it("falls back to the Text suggestions once the wait times out", () => {
    expect(isAiRankWaiting({ ...waiting, isTimedOut: true })).toBe(false);
    expect(AI_RANK_WAIT_MS).toBeGreaterThan(SUGGEST_REVEAL_MS.sent);
  });

  it("does not wait on a group a person already sent - its list does not change", () => {
    expect(isAiRankWaiting({ ...waiting, isSent: true })).toBe(false);
  });
});
