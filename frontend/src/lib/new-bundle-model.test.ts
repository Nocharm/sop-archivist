// New bundle 창의 입력 판정 - 언어를 고르지 않으면 만들 수 없다

import { describe, expect, it } from "vitest";

import { buildBundleInput, EMPTY_NEW_BUNDLE } from "./new-bundle-model";

describe("buildBundleInput", () => {
  it("refuses a draft with no output language - there is no default", () => {
    expect(EMPTY_NEW_BUNDLE.outputLang).toBeNull();
    expect(buildBundleInput({ title: "SYNTHETIC bundle", outputLang: null, justification: "" })).toBeNull();
  });

  it("refuses a blank or over-long title", () => {
    expect(buildBundleInput({ title: "   ", outputLang: "ko", justification: "" })).toBeNull();
    expect(buildBundleInput({ title: "x".repeat(201), outputLang: "ko", justification: "" })).toBeNull();
    expect(buildBundleInput({ title: "x".repeat(200), outputLang: "ko", justification: "" })).not.toBeNull();
  });

  it("refuses a justification over the limit and keeps an empty one", () => {
    expect(buildBundleInput({ title: "SYNTHETIC", outputLang: "en", justification: "x".repeat(2001) })).toBeNull();
    expect(buildBundleInput({ title: "SYNTHETIC", outputLang: "en", justification: "" })?.default_justification).toBe("");
  });

  it("trims the title and sends the chosen language", () => {
    expect(buildBundleInput({ title: "  SYNTHETIC bundle ", outputLang: "en", justification: "Why." })).toEqual({
      title: "SYNTHETIC bundle",
      output_lang: "en",
      default_justification: "Why.",
    });
  });
});
