// 짝 맺기 따르기 창 · 풀기 알림의 순수 규칙 - 서버 거절에서 고를 따르기를 읽고, 빠진 언어로 알림 문구를 고른다.
import { describe, expect, it } from "vitest";

import { ApiError } from "./api";
import { readPairFollowOptions, readReleasedKey } from "./pair-follow-model";

function refusal(status: number, rule: Record<string, unknown>): ApiError {
  const err = new ApiError(status, JSON.stringify(rule));
  err.rule = rule as ApiError["rule"];
  return err;
}

describe("readPairFollowOptions", () => {
  it("reads the follow choices the server offers, in button order", () => {
    expect(readPairFollowOptions(refusal(409, { code: "pair_fates_differ", follow_options: ["both", "en", "ko"] }))).toEqual(["ko", "en", "both"]);
    expect(readPairFollowOptions(refusal(409, { code: "pair_fates_differ", follow_options: ["ko", "en"] }))).toEqual(["ko", "en"]);
  });

  it("is not a follow question for other refusals or an old server without options", () => {
    expect(readPairFollowOptions(refusal(409, { code: "unit_already_paired" }))).toBeNull();
    expect(readPairFollowOptions(refusal(409, { code: "pair_fates_differ" }))).toBeNull();
    expect(readPairFollowOptions(refusal(422, { code: "pair_fates_differ", follow_options: ["ko"] }))).toBeNull();
    expect(readPairFollowOptions(new Error("x"))).toBeNull();
  });
});

describe("readReleasedKey", () => {
  const langOf = (id: number) => (id === 1 ? "ko" : id === 2 ? "en" : undefined);

  it("names the language that left the link", () => {
    expect(readReleasedKey([2], langOf)).toBe("assign.unpair.releasedEn");
    expect(readReleasedKey([1], langOf)).toBe("assign.unpair.releasedKo");
  });

  it("has nothing to say when nothing left or the language is unknown", () => {
    expect(readReleasedKey([], langOf)).toBeNull();
    expect(readReleasedKey([1, 2], langOf)).toBeNull();
    expect(readReleasedKey([3], langOf)).toBeNull();
  });
});
