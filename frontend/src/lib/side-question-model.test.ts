// 옛 꼴 물음의 차례 - 서버가 물으라고 한 문서만, 문서마다 한 번, 하나씩(N5-R6)

import { describe, expect, it } from "vitest";

import { EMPTY_SIDE_QUESTIONS, enqueueSideQuestion, finishSideQuestion, isUploading, pickSideQuestion, sendWithConflictRetry } from "./side-question-model";

const asked = (id: number) => ({ id, ask_side: true });

describe("side question queue", () => {
  it("asks only documents the server flagged, one at a time in upload order", () => {
    let state = enqueueSideQuestion(EMPTY_SIDE_QUESTIONS, asked(7));
    state = enqueueSideQuestion(state, { id: 8, ask_side: false });
    state = enqueueSideQuestion(state, asked(9));

    expect(state.queue).toEqual([7, 9]);
    expect(pickSideQuestion(state, [{ id: 9 }, { id: 7 }])?.id).toBe(7);
  });

  it("opens a document once even when its upload result arrives again", () => {
    let state = enqueueSideQuestion(EMPTY_SIDE_QUESTIONS, asked(7));
    state = enqueueSideQuestion(state, asked(7));
    expect(state.queue).toEqual([7]);

    state = finishSideQuestion(state, 7);
    state = enqueueSideQuestion(state, asked(7));

    expect(state.queue).toEqual([]);
    expect(pickSideQuestion(state, [{ id: 7 }])).toBeNull();
  });

  it("skips a queued document that was deleted meanwhile", () => {
    const state = enqueueSideQuestion(enqueueSideQuestion(EMPTY_SIDE_QUESTIONS, asked(7)), asked(9));

    expect(pickSideQuestion(state, [{ id: 9 }])?.id).toBe(9);
  });
});

describe("side question timing and sending", () => {
  it("waits until no upload is reading, waiting or sending", () => {
    const state = enqueueSideQuestion(EMPTY_SIDE_QUESTIONS, asked(7));

    expect(pickSideQuestion(state, [{ id: 7 }], isUploading([{ state: "sending" }, { state: "done" }]))).toBeNull();
    expect(pickSideQuestion(state, [{ id: 7 }], isUploading([{ state: "sendError" }, { state: "tooLarge" }]))?.id).toBe(7);
  });

  it("resends once with the reloaded revision after a 409 and keeps other refusals", async () => {
    let revision = 3;
    const sent: number[] = [];
    const conflict = new Error("409");
    const send = async (value: number) => {
      sent.push(value);
      if (value === 3) throw conflict;
      return "ok";
    };

    const result = await sendWithConflictRetry(send, () => revision, async () => void (revision = 5), (error) => error === conflict);

    expect([result, sent]).toEqual(["ok", [3, 5]]);
    const refused = new Error("422");
    await expect(sendWithConflictRetry(async () => Promise.reject(refused), () => 1, async () => undefined, (error) => error === conflict)).rejects.toBe(refused);
    await expect(sendWithConflictRetry(async () => Promise.reject(conflict), () => 1, async () => undefined, (error) => error === conflict)).rejects.toBe(conflict);
  });
});
