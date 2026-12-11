import { describe, expect, it } from "vitest";

import { getPageWidth } from "./page-width";

describe("getPageWidth", () => {
  it.each([
    ["/", "wide"],
    ["/bundles/1", "wide"],
    ["/bundles/1/assign", "desk"],
    ["/bundles/1/export", "wide"],
    // Assign 연습 - 실제 배정 화면을 그대로 그린다(v1의 같은 주소는 없는 화면이었다)
    ["/practice", "desk"],
    // 없는 화면(옛 주소)은 단계가 아니라 기본 폭
    ["/bundles/1/documents", "default"],
    ["/bundles/1/split", "default"],
    ["/bundles/1/history", "default"],
    ["/bundles/1/map", "default"],
    ["/bundles/1/outputs", "default"],
    ["/bundles/1/review", "default"],
    ["/account", "default"],
    ["/manual", "default"],
    ["/admin", "wide"],
    ["/no-such-page", "default"],
  ])("%s -> %s", (pathname, expected) => {
    expect(getPageWidth(pathname)).toBe(expected);
  });
});
