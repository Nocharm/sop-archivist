// 작은 표시 한 벌 - 역할 태그와 결과 알약의 DOM 계약(색은 CSS)
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

import { LangProvider } from "@/lib/i18n";

import { OutcomePill, RoleTag } from "./status";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(node: ReturnType<typeof createElement>): { host: HTMLElement; unmount: () => void } {
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(createElement(LangProvider, null, node)));
  return { host, unmount: () => act(() => root.unmount()) };
}

describe("RoleTag", () => {
  it("names the bundle role", () => {
    const { host, unmount } = render(createElement(RoleTag, { role: "owner", testId: "role" }));
    expect(host.querySelector('[data-testid="role"]')?.textContent).toBe("Owner");
    unmount();
  });
});

describe("OutcomePill", () => {
  it("draws an icon and falls back to the raw outcome it does not know", () => {
    const { host, unmount } = render(createElement(OutcomePill, { outcome: "partial" }));
    const pill = host.querySelector(".pill");
    expect(pill?.className).toContain("quiet");
    expect(pill?.textContent).toBe("partial");
    expect(pill?.querySelectorAll("svg").length).toBe(1);
    unmount();
  });
});
