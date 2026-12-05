// 긴 목록의 점진 렌더 - minVisible이 늘려 그린 줄은 같은 resetKey 안에서 줄지 않는다(To-be Tree가 깊은 줄로 따라간 뒤 J로 옮겨도 줄이 빠지지 않게).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { planProgressiveCount, useProgressiveList } from "@/lib/use-progressive-list";

const ITEMS = Array.from({ length: 1000 }, (_, at) => at);
let root: Root;
let host: HTMLElement;
const seen = () => Number(host.textContent);

function Probe({ minVisible, resetKey }: { minVisible: number; resetKey: string }) {
  return String(useProgressiveList(ITEMS, resetKey, { pageSize: 10, minVisible }).visible.length);
}

const render = (minVisible: number, resetKey = "a") => act(async () => root.render(createElement(Probe, { minVisible, resetKey })));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe("planProgressiveCount", () => {
  it("draws what was loaded, or up to the page after the row that must be seen", () => {
    expect([planProgressiveCount(10, 0, 10), planProgressiveCount(10, 10, 10), planProgressiveCount(10, 11, 10), planProgressiveCount(10, 501, 10)]).toEqual([10, 10, 30, 520]);
  });
});

describe("useProgressiveList", () => {
  it("keeps the rows a deep minVisible drew when minVisible drops again", async () => {
    await render(0);
    expect(seen()).toBe(10);
    await render(500);
    expect(seen()).toBe(510);
    await render(0);
    expect(seen()).toBe(510);
  });

  it("starts from one page again when the reset key changes", async () => {
    await render(500);
    await render(0, "b");
    expect(seen()).toBe(10);
  });
});
