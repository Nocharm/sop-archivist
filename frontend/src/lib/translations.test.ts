// 영문으로 바꾸기의 기다림 - 칸을 떠나도 남고, 늦은 답은 버린 것 · 새로 청한 것을 덮지 않는다.
import { afterEach, describe, expect, it } from "vitest";

import { clearTranslations, dropTranslation, getTranslationKey, getTranslations, settleTranslation, startTranslation } from "@/lib/translations";

const KEY = getTranslationKey(4, "justification", [9, 7]);
const reply = (english: string) => ({ english, wording: { used: 1, listed: 0, titles: 0 } });

afterEach(clearTranslations);

describe("translations", () => {
  it("names a cell by its cards in any order", () => {
    expect(getTranslationKey(4, "justification", [7, 9])).toBe(KEY);
    expect(getTranslationKey(4, "change_summary", [7, 9])).not.toBe(KEY);
  });

  it("keeps the English until someone takes it, and drops it when the text left behind is another one", async () => {
    await startTranslation(KEY, "중복 내용", async () => reply("Duplicate content."));
    expect(getTranslations().get(KEY)).toMatchObject({ source: "중복 내용", english: "Duplicate content." });

    settleTranslation(KEY, " 중복 내용 ");
    expect(getTranslations().has(KEY)).toBe(true);
    settleTranslation(KEY, "다른 글");
    expect(getTranslations().has(KEY)).toBe(false);
  });

  it("ignores a late answer or failure once it was dropped or asked again", async () => {
    let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    const first = startTranslation(KEY, "첫 글", () => new Promise((resolve) => (finish = resolve)));
    const second = startTranslation(KEY, "둘째 글", () => new Promise((_, reject) => (fail = reject)));
    finish(reply("First."));
    await first;
    expect(getTranslations().get(KEY)).toMatchObject({ source: "둘째 글", english: null });

    dropTranslation(KEY);
    fail(new Error("late"));
    await expect(second).resolves.toBeUndefined();
  });

  it("clears the wait and passes the failure on", async () => {
    await expect(startTranslation(KEY, "글", () => Promise.reject(new Error("off")))).rejects.toThrow("off");
    expect(getTranslations().has(KEY)).toBe(false);
  });
});
