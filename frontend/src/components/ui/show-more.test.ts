// 더 보기 단추 - 줄의 누르기 · 두 번 누르기는 막지만 글쇠는 창의 글쇠 처리(use-key-handler)까지 간다(마우스로 누른 뒤 포커스가 남아도 배정 글쇠가 산다).
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LangProvider } from "@/lib/i18n";

import { ShowMore } from "./show-more";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cleanup: (() => void) | null = null;

afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function render(onRowClick: () => void) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  // .ts 시험이라 JSX가 없다 - children이 필수 prop이어서 createElement의 셋째 인자로는 타입이 맞지 않는다
  // eslint-disable-next-line react/no-children-prop -- .ts test without JSX; children is a required prop
  const row = createElement("div", { onClick: onRowClick }, createElement(ShowMore, { lines: 2, testId: "sm", children: "long text" }));
  act(() => root.render(createElement(LangProvider, null, row)));
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
  };
  const toggle = document.querySelector<HTMLButtonElement>('[data-testid="sm-toggle"]');
  if (toggle === null) throw new Error("toggle not rendered");
  return toggle;
}

describe("ShowMore", () => {
  it("lets keys on a focused toggle reach the window key handler", () => {
    const toggle = render(() => undefined);
    const seen: string[] = [];
    const listener = (event: KeyboardEvent) => seen.push(event.key);
    window.addEventListener("keydown", listener);
    try {
      toggle.focus();
      act(() => {
        for (const key of ["j", "Enter", "ArrowDown"]) toggle.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
    } finally {
      window.removeEventListener("keydown", listener);
    }
    expect(seen).toEqual(["j", "Enter", "ArrowDown"]);
  });

  it("toggles without picking the row it sits in", () => {
    const onRowClick = vi.fn();
    const toggle = render(onRowClick);
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(onRowClick).not.toHaveBeenCalled();
  });
});
