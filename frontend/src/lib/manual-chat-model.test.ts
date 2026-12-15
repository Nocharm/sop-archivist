// 설명서에 묻기(사용자 결정 2026-12-14)의 판정 - 지금 화면의 절, 답 밑 링크, 여닫는 글쇠, 창 자리 기억, 탭에만 남는 대화.
import { afterEach, describe, expect, it } from "vitest";

import type { ManualAskAnswer } from "./api-manual";
import { CHAT_H, CHAT_W, isManualChatKey, listAnswerLinks, placeAwayFrom, placeChatStart, readChatRect, readManualScreen, readSendsScreen, saveChatRect, saveSendsScreen } from "./manual-chat-model";
import { addQuestion, cancelAsking, clearTurns, closeManualChat, isWaiting, openManualChat, readCurrentAsk, readManualChatOpening, readTurns, releaseAsk, settleTurn, toggleManualChat } from "./use-manual-chat";

function makeAnswer(patch: Partial<ManualAskAnswer>): ManualAskAnswer {
  return {
    ai: "ok",
    answer: "답",
    model: "m",
    switched_from: null,
    failure: null,
    tried: [],
    sections: [
      { id: "assign-send", title: "보내기" },
      { id: "assign-undo", title: "되돌리기" },
      { id: "assign", title: "2단계 Assign" },
    ],
    cited: [],
    ...patch,
  };
}

const KEY = { key: "/", code: "Slash", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false };

describe("manual chat", () => {
  afterEach(() => {
    window.localStorage.clear();
    clearTurns();
  });

  it("sends the section the screen's manual button opens", () => {
    expect(readManualScreen("/bundles/3/assign")).toBe("assign");
    expect(readManualScreen("/")).toBe("bundles");
    expect(readManualScreen("/somewhere")).toBeUndefined();
  });

  it("links the cited sections in the model's order, or every sent section when none is cited", () => {
    expect(listAnswerLinks(makeAnswer({ cited: ["assign-undo", "gone", "assign-send"] }))).toEqual({
      kind: "sources",
      links: [
        { id: "assign-undo", title: "되돌리기" },
        { id: "assign-send", title: "보내기" },
      ],
    });
    expect(listAnswerLinks(makeAnswer({ ai: "off", answer: null, cited: [] })).kind).toBe("related");
    expect(listAnswerLinks(makeAnswer({ ai: "off", answer: null, cited: [] })).links).toHaveLength(3);
  });

  it("opens on Ctrl+/ or Cmd+/ only — the Assign keys / and ? stay free", () => {
    expect(isManualChatKey(KEY)).toBe(true);
    expect(isManualChatKey({ ...KEY, ctrlKey: false, metaKey: true })).toBe(true);
    expect(isManualChatKey({ ...KEY, ctrlKey: false })).toBe(false);
    expect(isManualChatKey({ ...KEY, key: "?", shiftKey: true })).toBe(false);
    expect(isManualChatKey({ ...KEY, altKey: true })).toBe(false);
  });

  it("starts at the bottom left beside the stage rail and remembers where it was moved, inside the window", () => {
    const view = { w: 1600, h: 900 };
    expect(placeChatStart(view)).toEqual({ x: 72 + 16, y: 900 - CHAT_H - 16, w: CHAT_W, h: CHAT_H });
    expect(readChatRect(view, null)).toEqual(placeChatStart(view));

    saveChatRect({ x: 100, y: 80, w: 420, h: 500 });

    expect(readChatRect(view, null)).toEqual({ x: 100, y: 80, w: 420, h: 500 });
    expect(readChatRect({ w: 1080, h: 500 }, null)).toEqual({ x: 100, y: 0, w: 420, h: 500 }); // 작아진 창 안으로
  });

  it("sends the screen by default and remembers only that it was turned off", () => {
    expect(readSendsScreen()).toBe(true);
    saveSendsScreen(false);
    expect(readSendsScreen()).toBe(false);
    saveSendsScreen(true);
    expect(readSendsScreen()).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });

  it("keeps the conversation in the tab and waits for one question at a time", () => {
    const { id: first } = addQuestion("구성원은?");
    expect(isWaiting(readTurns())).toBe(true);

    settleTurn(first, { answer: makeAnswer({}) });
    expect(isWaiting(readTurns())).toBe(false);
    const { id: second } = addQuestion("되돌리기는?");
    settleTurn(second, { error: "망 오류" });

    expect(readTurns().map((turn) => [turn.question, turn.answer?.ai ?? null, turn.error])).toEqual([
      ["구성원은?", "ok", null],
      ["되돌리기는?", null, "망 오류"],
    ]);
    clearTurns();
    expect(readTurns()).toEqual([]);
  });

  it("aborts the waiting question's request on cancel and on clear (review L6)", () => {
    const { signal } = addQuestion("오래 걸리는 질문");

    cancelAsking();

    expect(signal.aborted).toBe(true);
    settleTurn(readTurns()[0].id, { isCancelled: true });
    expect(isWaiting(readTurns())).toBe(false); // 그만둔 질문은 기다리지 않는다 - 다음 질문을 받는다
    const { signal: next } = addQuestion("또 묻기");
    clearTurns();
    expect(next.aborted).toBe(true);
  });

  it("does not abort a question that already has its answer", () => {
    const { id, signal } = addQuestion("구성원은?");
    settleTurn(id, { answer: makeAnswer({}) });

    cancelAsking();

    expect(signal.aborted).toBe(false);
    clearTurns();
  });
});

describe("opened from a paragraph or a notice", () => {
  const view = { w: 1440, h: 900 };
  const start = { x: 88, y: 364, w: 400, h: 520 };

  it("moves the window off the asked row, and leaves it when nothing is covered", () => {
    expect(placeAwayFrom(start, { x: 600, y: 400, w: 300, h: 30 }, view)).toEqual(start);
    expect(placeAwayFrom(start, { x: 72, y: 500, w: 480, h: 30 }, view)).toEqual({ ...start, x: 564 }); // 오른쪽
    expect(placeAwayFrom({ ...start, x: 900 }, { x: 560, y: 500, w: 500, h: 30 }, view)).toEqual({ ...start, x: 148 }); // 오른쪽이 좁아 왼쪽
    expect(placeAwayFrom(start, { x: 0, y: 600, w: 1440, h: 30 }, view)).toEqual({ ...start, y: 68 }); // 양옆이 없어 위
    expect(placeAwayFrom(start, { x: 0, y: 0, w: 1440, h: 900 }, view)).toEqual(start); // 비킬 곳이 없다
  });

  it("holds the paragraph only while the picks are the ones it was opened with", () => {
    const pick = { cursor: 1 };
    openManualChat({ subject: { side: "asis", paragraphId: 1, nLines: 0 }, basis: [pick, null] });

    expect(readCurrentAsk([pick, null])?.subject?.paragraphId).toBe(1);
    expect(readCurrentAsk([{ cursor: 1 }, null])).toBeNull(); // 다시 누른 고름은 새 고름이다
    expect(readCurrentAsk([pick, 12])).toBeNull();
    releaseAsk([pick, null]);
    expect(readCurrentAsk([pick, null])).not.toBeNull(); // 그대로면 놓지 않는다
    releaseAsk([pick, 12]);
    expect(readCurrentAsk([pick, null])).toBeNull(); // 한 번 풀리면 같은 고름(고른 것 없음)으로 돌아와도 되살아나지 않는다
    expect(readManualChatOpening().isOpen).toBe(true);
    closeManualChat();
    expect(readCurrentAsk([pick, null])).toBeNull();
  });

  it("opens without a paragraph from the button or the key", () => {
    toggleManualChat();
    expect(readManualChatOpening()).toEqual({ isOpen: true, ask: null });
    toggleManualChat();
    expect(readManualChatOpening().isOpen).toBe(false);
  });
});
