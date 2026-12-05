// @vitest-environment node
import { describe, expect, it } from "vitest";

import { clampContentWidth, getWidthStage } from "./width-stage";

describe("getWidthStage", () => {
  it("names the five design widths", () => {
    expect([1080, 1280, 1728, 1920, 2560].map(getWidthStage)).toEqual(["narrow", "base", "base", "base", "large"]);
  });

  it("turns at 1280 and 2240, the boundary itself on the wider side", () => {
    expect([1279, 1280].map(getWidthStage)).toEqual(["narrow", "base"]);
    expect([2239, 2240].map(getWidthStage)).toEqual(["base", "large"]);
  });

  it("keeps a window under the minimum in the narrow stage and one over the maximum in the large stage", () => {
    expect(getWidthStage(900)).toBe("narrow");
    expect(getWidthStage(3840)).toBe("large");
  });
});

describe("clampContentWidth", () => {
  it("stops at 1080 below and 2560 above", () => {
    expect([900, 1080, 1728, 2560, 3840].map(clampContentWidth)).toEqual([1080, 1080, 1728, 2560, 2560]);
  });
});
