// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { WIDTH_LARGE_FROM, WIDTH_MAX, WIDTH_MIN, WIDTH_NARROW_BELOW, getWidthStage } from "./width-stage";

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

describe("the CSS width stages", () => {
  // CSS는 변수로 @media 조건을 쓸 수 없어 같은 수를 적는다 - 한쪽만 고치면 여기서 걸린다. 고칠 때는 lib/width-stage.ts의 상수와 아래 파일의 @media (width …)를 함께
  const read = (name: string) => readFileSync(join(process.cwd(), "src", "styles", name), "utf8");
  const FILES = ["tokens.css", "components.css", "assign.css", "admin.css"];
  const listBounds = (css: string, op: "<" | ">=") => Array.from(css.matchAll(/@media \(width (<|>=) (\d+)px\)/g)).filter((match) => match[1] === op).map((match) => Number(match[2]));

  it("go narrow under the same width as getWidthStage", () => {
    const bounds = FILES.flatMap((name) => listBounds(read(name), "<"));

    expect(bounds.length).toBeGreaterThan(0);
    expect(new Set(bounds)).toEqual(new Set([WIDTH_NARROW_BELOW]));
  });

  it("go large from the same width as getWidthStage", () => {
    const bounds = FILES.flatMap((name) => listBounds(read(name), ">="));

    expect(bounds.length).toBeGreaterThan(0);
    expect(new Set(bounds)).toEqual(new Set([WIDTH_LARGE_FROM]));
  });

  it("stop shrinking at the minimum and stop growing at the maximum", () => {
    expect(read("components.css")).toMatch(new RegExp(`\\.app \\{[^}]*min-width: ${WIDTH_MIN}px;`));
    expect(read("tokens.css")).toContain(`--page-max-desk: ${WIDTH_MAX}px;`);
  });
});
