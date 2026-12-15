// 설명서에 묻기(사용자 결정 2026-12-14)의 판정 - 지금 화면의 절, 답 밑 링크, 여닫는 글쇠, 창 자리 기억, 탭에만 남는 대화.
import { afterEach, describe, expect, it } from "vitest";

import type { ManualAskAnswer } from "./api-manual";
import { CHAT_H, CHAT_W, isManualChatKey, listAnswerLinks, placeChatStart, readChatRect, readManualScreen, readSendsScreen, saveChatRect, saveSendsScreen } from "./manual-chat-model";
import { addQuestion, cancelAsking, clearTurns, isWaiting, readTurns, settleTurn } from "./use-manual-chat";

function makeAnswer(patch: Partial<ManualAskAnswer>): ManualAskAnswer {
  return {
    ai: "ok",
    answer: "답",
    model: "m",
    failure: null,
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
