// 공용 편집 칸(D26) - 치고 Enter면 저장하고 다음 편집 칸으로 포커스가 가고, Esc는 고친 것을 되돌리고, 쓰기 없는 칸은 건너뛴다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EditText } from "./edit-field";

let root: Root;
let host: HTMLElement;
const input = (testId: string) => host.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!;

function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(el: HTMLElement, key: string) {
  act(() => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
}

function show(commit: (next: string) => void, secondDisabled = false) {
  act(() =>
    root.render(
      createElement(
        "div",
        { "data-edit-scope": "" },
        createElement(EditText, { value: "", onCommit: commit, testId: "a", placeholder: "Name", ariaLabel: "A" }),
        createElement(EditText, { value: "", onCommit: () => undefined, testId: "b", placeholder: "Name", ariaLabel: "B", disabled: secondDisabled }),
        createElement(EditText, { value: "", onCommit: () => undefined, testId: "c", placeholder: "Name", ariaLabel: "C" }),
      ),
    ),
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("EditText", () => {
  it("saves on Enter and moves focus to the next edit field", () => {
    const commit = vi.fn();
    show(commit);
    act(() => input("a").focus());
    type(input("a"), "  Caution ");
    press(input("a"), "Enter");
    expect(commit).toHaveBeenCalledWith("Caution");
    expect(document.activeElement).toBe(input("b"));
  });

  it("skips a disabled field", () => {
    show(vi.fn(), true);
    act(() => input("a").focus());
    press(input("a"), "Enter");
    expect(document.activeElement).toBe(input("c"));
  });

  it("puts the typed text back on Esc without saving", () => {
    const commit = vi.fn();
    show(commit);
    act(() => input("a").focus());
    type(input("a"), "Draft");
    press(input("a"), "Escape");
    expect(input("a").value).toBe("");
    act(() => input("a").blur());
    expect(commit).not.toHaveBeenCalled();
  });
});
