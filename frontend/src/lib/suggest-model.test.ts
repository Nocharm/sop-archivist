// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { RecommendCandidate, Recommendations } from "./api-assign";
import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";
import {
  AI_RANK_WAIT_MS,
  SUGGEST_REVEAL_MS,
  filterSuggestPage,
  findPointedIndex,
  isAiRankWaiting,
  isSuggestAuto,
  isSuggestShown,
  keepStaleFocusItem,
  shouldTellFocus,
  pressSuggestion,
  readPointedLines,
  readPointedTargetId,
  readReasonLine,
  formatLineSpan,
  readReasonReach,
  readRevealDelay,
  readShownPointer,
  readSuggestAsked,
  stepSuggestion,
} from "./suggest-model";

const cards = (...targetIds: number[]): RecommendCandidate[] => targetIds.map((paragraph_id) => ({ paragraph_id, basis: ["text"] }));

describe("pointing at a suggestion (D20)", () => {
  it("shows the first card as pointed until a person points, and none while a tree pick takes Enter", () => {
    expect(readShownPointer(null, "g101", cards(4, 2, 3), false)).toBe(0);
    expect(readShownPointer(null, "g101", cards(4, 2, 3), true)).toBeNull();
    expect(readShownPointer(null, "g101", [], false)).toBeNull();
    expect(readShownPointer({ subject: "g101", targetId: 2 }, "g101", cards(4, 2, 3), true)).toBe(1); // 가리킨 것이 나무 고름보다 나중이다
  });

  it("names the pointed target paragraph for the link lines and Preview", () => {
    expect(readPointedTargetId(null, "g101", cards(4, 2), false)).toBe(4);
    expect(readPointedTargetId({ subject: "g101", targetId: 2 }, "g101", cards(4, 2), false)).toBe(2);
    expect(readPointedTargetId(null, "g101", cards(4, 2), true)).toBeNull();
  });

  it("drops a pointer of another paragraph or of a target paragraph that left the list", () => {
    expect(findPointedIndex({ subject: "g102", targetId: 2 }, "g101", cards(4, 2))).toBeNull();
    expect(findPointedIndex({ subject: "g101", targetId: 9 }, "g101", cards(4, 2))).toBeNull();
    expect(findPointedIndex({ subject: "g101", targetId: 7 }, "g101", cards(4, 2, 3, 7))).toBeNull(); // 넷째는 카드가 없다
    expect(readShownPointer({ subject: "g101", targetId: 9 }, "g101", cards(4, 2), false)).toBe(0);
  });

  it("points on the first key press, sends on the second press of the same key", () => {
    const first = pressSuggestion(null, "g101", cards(4, 2), 0, false);
    expect(first).toEqual({ action: "point", pointer: { subject: "g101", targetId: 4 } });

    const second = pressSuggestion({ subject: "g101", targetId: 4 }, "g101", cards(4, 2), 0, false);
    expect(second).toEqual({ action: "send", candidate: { paragraph_id: 4, basis: ["text"] }, lineIds: null });
  });

  it("a click on the pointed card only points; a double click sends it, unless the list changed under the mouse (2026-12-16)", () => {
    const pointer = { subject: "g101", targetId: 4 };
    expect(pressSuggestion(pointer, "g101", cards(4, 2), 0, false, "card")).toEqual({ action: "point", pointer });
    expect(pressSuggestion(pointer, "g101", cards(4, 2), 0, false, "card", true)).toEqual({ action: "send", candidate: { paragraph_id: 4, basis: ["text"] }, lineIds: null });
    expect(pressSuggestion(pointer, "g101", cards(2, 4), 0, false, "card", true)).toEqual({ action: "point", pointer: { subject: "g101", targetId: 2 } });
  });

  it("moves the pointer when another card is pressed, and follows the target paragraph if the list is reordered", () => {
    expect(pressSuggestion({ subject: "g101", targetId: 4 }, "g101", cards(4, 2), 1, false)).toEqual({ action: "point", pointer: { subject: "g101", targetId: 2 } });
    // AI 순위가 와서 차례가 바뀌었다 - 1에 새 문단이 오면 그 1은 처음 누른 것이다
    expect(pressSuggestion({ subject: "g101", targetId: 4 }, "g101", cards(2, 4), 0, false)).toEqual({ action: "point", pointer: { subject: "g101", targetId: 2 } });
  });

  it("does nothing while the suggestions reload, or for a card that is not there", () => {
    expect(pressSuggestion({ subject: "g101", targetId: 4 }, "g101", cards(4, 2), 0, true)).toEqual({ action: "none" });
    expect(pressSuggestion(null, "g101", cards(4), 2, false)).toEqual({ action: "none" });
    expect(pressSuggestion(null, null, cards(4), 0, false)).toEqual({ action: "none" });
  });

  it("steps with the arrows from the shown pointer and stops at the ends", () => {
    expect(stepSuggestion(null, "g101", cards(4, 2, 3), 1, false, false)).toEqual({ subject: "g101", targetId: 2 }); // 처음은 1을 가리킨다
    expect(stepSuggestion({ subject: "g101", targetId: 3 }, "g101", cards(4, 2, 3), 1, false, false)).toEqual({ subject: "g101", targetId: 3 });
    expect(stepSuggestion({ subject: "g101", targetId: 2 }, "g101", cards(4, 2, 3), -1, false, false)).toEqual({ subject: "g101", targetId: 4 });
    expect(stepSuggestion(null, "g101", cards(4, 2, 3), 1, true, false)).toEqual({ subject: "g101", targetId: 4 }); // 나무 고름 뒤 ↓는 첫 카드부터
    expect(stepSuggestion(null, "g101", cards(4, 2, 3), -1, true, false)).toEqual({ subject: "g101", targetId: 3 });
    expect(stepSuggestion(null, "g101", [], 1, false, false)).toBeNull();
    expect(stepSuggestion(null, "g101", cards(4, 2), 1, false, true)).toBeNull();
  });
});

describe("the line slot under a long section's card (2026-12-15 line suggestion Q3 B · Q4 A)", () => {
  // 4는 서버가 긴 문단이라 줄 칸을 낸 카드(근거 줄 41 · 42), 2는 근거 줄은 있지만 짧은 문단, 3은 근거 줄이 없다
  const slotCards: RecommendCandidate[] = [
    { paragraph_id: 4, basis: ["text"], reason_line_ids: [41, 42], can_send_lines: true },
    { paragraph_id: 2, basis: ["text"], reason_line_ids: [21], can_send_lines: false },
    { paragraph_id: 3, basis: ["text"], reason_line_ids: [], can_send_lines: true },
  ];

  it("points at the slot on a click and sends to the reason lines on a double click", () => {
    const first = pressSuggestion(null, "g101", slotCards, 0, false, "lines");
    expect(first).toEqual({ action: "point", pointer: { subject: "g101", targetId: 4, lines: true } });
    if (first.action !== "point") throw new Error("expected a point");

    expect(readPointedLines(first.pointer, "g101", slotCards)).toEqual([41, 42]);
    expect(pressSuggestion(first.pointer, "g101", slotCards, 0, false, "lines")).toEqual(first);
    expect(pressSuggestion(first.pointer, "g101", slotCards, 0, false, "lines", true)).toEqual({ action: "send", candidate: slotCards[0], lineIds: [41, 42] });
    // 숫자 글쇠는 가리킨 그대로(줄 칸) 보낸다
    expect(pressSuggestion(first.pointer, "g101", slotCards, 0, false, "key")).toEqual({ action: "send", candidate: slotCards[0], lineIds: [41, 42] });
  });

  it("switches between the card and its slot without sending", () => {
    const onSlot = { subject: "g101", targetId: 4, lines: true };
    expect(pressSuggestion(onSlot, "g101", slotCards, 0, false, "card")).toEqual({ action: "point", pointer: { subject: "g101", targetId: 4 } });
    expect(pressSuggestion({ subject: "g101", targetId: 4 }, "g101", slotCards, 0, false, "lines")).toEqual({ action: "point", pointer: onSlot });
    expect(pressSuggestion({ subject: "g101", targetId: 4 }, "g101", slotCards, 0, false, "card", true)).toEqual({ action: "send", candidate: slotCards[0], lineIds: null });
  });

  it("has no slot where the server did not offer one or there is no reason line", () => {
    expect(pressSuggestion(null, "g101", slotCards, 1, false, "lines")).toEqual({ action: "none" });
    expect(pressSuggestion(null, "g101", slotCards, 2, false, "lines")).toEqual({ action: "none" });
    // 줄 칸이 없는 카드를 가리킨 lines는 문단째로 읽는다
    expect(readPointedLines({ subject: "g101", targetId: 2, lines: true }, "g101", slotCards)).toBeNull();
    expect(readPointedLines({ subject: "g102", targetId: 4, lines: true }, "g101", slotCards)).toBeNull();
  });
});

describe("the late suggestion list (D19)", () => {
  it("waits longer on a paragraph already sent, so its targets are read first", () => {
    expect(readRevealDelay(true)).toBe(SUGGEST_REVEAL_MS.sent);
    expect(readRevealDelay(false)).toBe(SUGGEST_REVEAL_MS.unsent);
    expect(SUGGEST_REVEAL_MS.sent).toBeGreaterThan(SUGGEST_REVEAL_MS.unsent);
  });

  it("waits 0.9 s on a sent paragraph and 0.4 s on an unsent one (user request 2026-12-05 P4)", () => {
    expect(SUGGEST_REVEAL_MS).toEqual({ sent: 900, unsent: 400 });
  });
});

describe("waiting for the AI rank of the picked paragraph (P4)", () => {
  const waiting = { aiState: "pending", isParagraphPending: true, isRefreshing: false, isSent: false, failed: false, isSkipped: false } as const;

  it("waits while the AI is on and the server says this paragraph's rank job is queued or running", () => {
    expect(isAiRankWaiting(waiting)).toBe(true);
  });

  it("does not wait for a paragraph whose rank is in, or that the server is not ranking, while other paragraphs of the page still wait", () => {
    expect(isAiRankWaiting({ ...waiting, isParagraphPending: false })).toBe(false);
  });

  it("falls back to the Text suggestions when the AI is off, failed, or the request failed", () => {
    expect(isAiRankWaiting({ ...waiting, aiState: "off", isParagraphPending: false })).toBe(false);
    expect(isAiRankWaiting({ ...waiting, aiState: "failed" })).toBe(false);
    expect(isAiRankWaiting({ ...waiting, aiState: "ready" })).toBe(false);
    expect(isAiRankWaiting({ ...waiting, failed: true })).toBe(false);
  });

  it("waits while the list is loaded again after a save, so the old list is not shown before the AI one - not when the AI is off", () => {
    expect(isAiRankWaiting({ ...waiting, aiState: "ready", isParagraphPending: false, isRefreshing: true })).toBe(true);
    expect(isAiRankWaiting({ ...waiting, aiState: "off", isParagraphPending: false, isRefreshing: true })).toBe(false);
  });

  it("shows the Text suggestions first only when the person asks for them", () => {
    expect(isAiRankWaiting({ ...waiting, isSkipped: true })).toBe(false);
    expect(AI_RANK_WAIT_MS).toBeGreaterThan(SUGGEST_REVEAL_MS.sent);
  });

  it("does not wait on a paragraph a person already sent - its list does not change", () => {
    expect(isAiRankWaiting({ ...waiting, isSent: true })).toBe(false);
  });
});

describe("a paragraph with a saved target asks for suggestions on Get suggestions (2026-12-06)", () => {
  it("fetches by itself only for a paragraph with no saved target", () => {
    expect(isSuggestAuto("unassigned")).toBe(true);
    expect(isSuggestAuto("empty")).toBe(true);
    expect(isSuggestAuto(undefined)).toBe(true);
    expect(isSuggestAuto("assigned")).toBe(false); // 섹션 · Deleted 모두 assigned다
    expect(isSuggestAuto("split")).toBe(false);
    expect(isSuggestAuto("partial")).toBe(false);
  });

  it("keeps what was asked while the cursor stays, and lets go on another paragraph", () => {
    expect(readSuggestAsked(null, 7, false)).toBeNull(); // 보낸 묶음에 왔다 - 단추
    expect(readSuggestAsked(7, 7, false)).toBe(7); // 눌렀다 - 머무는 동안 남는다
    expect(readSuggestAsked(7, 8, false)).toBeNull(); // 다른 보낸 묶음 - 풀린다(돌아와도 단추)
    expect(readSuggestAsked(7, 9, true)).toBe(9); // 안 보낸 묶음 - 저절로, 그 묶음이 된다
    expect(readSuggestAsked(9, 9, false)).toBe(9); // 그 묶음을 보내고 머물면(줄만 보내 Partial) 목록이 남는다
    expect(readSuggestAsked(9, null, true)).toBeNull();
  });

  it("shows suggestions for an unsent paragraph or the asked one only", () => {
    expect(isSuggestShown(null, 7, true)).toBe(true);
    expect(isSuggestShown(null, 7, false)).toBe(false);
    expect(isSuggestShown(7, 7, false)).toBe(true);
    expect(isSuggestShown(8, 7, false)).toBe(false);
    expect(isSuggestShown(null, null, true)).toBe(false);
  });

  it("leaves saved paragraphs out of the page request unless asked", () => {
    const saved = new Set([2, 4]);
    const isAuto = (paragraphId: number) => !saved.has(paragraphId);
    expect(filterSuggestPage([1, 2, 3, 4], isAuto, null)).toEqual([1, 3]);
    expect(filterSuggestPage([1, 2, 3, 4], isAuto, 4)).toEqual([1, 3, 4]);
    expect(filterSuggestPage([2, 4], isAuto, null)).toEqual([]);
  });
});

describe("shouldTellFocus", () => {
  const textOnly = [{ basis: ["text"] }] as unknown as RecommendCandidate[];
  const base = { focusParagraphId: 7, aiState: "pending" as const, candidates: textOnly, isSent: false, isLinePicked: false };

  it("tells the server about a paragraph whose candidates have no AI rank yet", () => {
    expect(shouldTellFocus(base)).toBe(true);
  });

  it("does not raise the paragraph's job while lines inside it are picked (review L3)", () => {
    expect(shouldTellFocus({ ...base, isLinePicked: true })).toBe(false);
  });

  it("does not tell for AI off, a sent paragraph, no answer yet, or an AI rank already there", () => {
    expect(shouldTellFocus({ ...base, aiState: "off" })).toBe(false);
    expect(shouldTellFocus({ ...base, isSent: true })).toBe(false);
    expect(shouldTellFocus({ ...base, candidates: undefined })).toBe(false);
    expect(shouldTellFocus({ ...base, candidates: [{ basis: ["text", "ai"] }] as unknown as RecommendCandidate[] })).toBe(false);
  });
});

describe("readReasonLine", () => {
  // 문단 1: 대표 줄 10 · 본문 11 · 12(숨음) · 13 · 14
  const base = makeDocument(50, "tobe", "WI-QA-0201", [{ id: 1, level: 1, label: "1.1", lines: [10, 11, 12, 13, 14] }]);
  const info = buildParagraphIndex([{ ...base, lines: base.lines.map((line) => (line.id === 12 ? { ...line, hidden: true } : line)) }]).get(1);

  it("shows the first reason line with its place among the shown body lines (hidden lines not counted)", () => {
    expect(readReasonLine(info, [13])).toEqual({ text: "Synthetic line 13.", from: 2, to: 2, span: "2" });
    expect(readReasonLine(info, [13, 14])).toEqual({ text: "Synthetic line 13.", from: 2, to: 3, span: "2–3" });
  });

  it("names lines that are apart one by one, so a range never claims the lines between (Batch narrowing · AI picks)", () => {
    expect(readReasonLine(info, [11, 14])).toEqual({ text: "Synthetic line 11.", from: 1, to: 3, span: "1, 3" });
    expect(formatLineSpan([1, 2, 3, 7, 9, 10])).toBe("1–3, 7, 9–10");
  });

  it("falls back (null) when there is no reason or it is not a shown body line", () => {
    expect(readReasonLine(info, [])).toBeNull();
    expect(readReasonLine(info, undefined)).toBeNull();
    expect(readReasonLine(info, [10])).toBeNull();
    expect(readReasonLine(undefined, [13])).toBeNull();
  });

  it("asks the Tree to draw lines up to the last reason line, hidden lines counted", () => {
    expect(readReasonReach(info!, [14])).toBe(4);
    expect(readReasonReach(info!, [])).toBe(0);
  });
});

describe("keepStaleFocusItem", () => {
  type Item = Recommendations["items"][number];
  const makeItem = (id: number, target: number, extra: Partial<Item> = {}): Item => ({
    paragraph_id: id, line_ids: [], candidates: [{ paragraph_id: target, basis: ["ai"] }], deleted_hint: false, ai_pending: false, ai_model: "glm", ai_switched_from: "", ...extra,
  });
  const answer = (...items: Item[]): Recommendations => ({ items, axis_relaxed: false, ai: { state: "pending" } });

  it("keeps the old answer of the picked paragraph while it is being looked at", () => {
    const shown = answer(makeItem(1, 10, { ai_stale: true }), makeItem(2, 20, { ai_stale: true }));
    const incoming = answer(makeItem(1, 11), makeItem(2, 21));

    const next = keepStaleFocusItem(shown, incoming, 1);

    expect(next.items[0]).toBe(shown.items[0]); // 보고 있는 문단은 그대로
    expect(next.items[1]).toBe(incoming.items[1]); // 다른 문단은 새 답
    expect(next.ai).toBe(incoming.ai);
  });

  it("takes the new answer when the picked paragraph was waiting or showed a current answer", () => {
    const incoming = answer(makeItem(1, 11));

    expect(keepStaleFocusItem(answer(makeItem(1, 10, { ai_pending: true })), incoming, 1)).toBe(incoming);
    expect(keepStaleFocusItem(answer(makeItem(1, 10)), incoming, 1)).toBe(incoming);
    expect(keepStaleFocusItem(answer(makeItem(1, 10, { ai_stale: true })), incoming, null)).toBe(incoming);
    expect(keepStaleFocusItem(null, incoming, 1)).toBe(incoming);
  });

  it("does not bring back a paragraph the new answer left out", () => {
    const incoming = answer(makeItem(2, 21));

    expect(keepStaleFocusItem(answer(makeItem(1, 10, { ai_stale: true })), incoming, 1)).toBe(incoming);
  });
});
