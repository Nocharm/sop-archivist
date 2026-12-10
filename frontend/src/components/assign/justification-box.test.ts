// 사유 칸 - 머리 칸은 다음에 보낼 사유를 읽는 글로 보이고 고르기 · 고치기 단추만 둔다(사용자 결정 2026-12-11). JustificationText는 Batch 갈래의 여러 줄 칸이다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JustificationBox, JustificationText } from "@/components/assign/justification-box";
import { LangProvider } from "@/lib/i18n";

let root: Root;
let host: HTMLElement;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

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

describe("JustificationText", () => {
  it("keeps line breaks: Shift+Enter is left to the field, Enter is handed over without a new line", () => {
    const onEnter = vi.fn();
    act(() => root.render(createElement(JustificationText, { value: "Line one.\nLine two.", testId: "f", ariaLabel: "Justification", onChange: vi.fn(), onEnter })));
    const field = find("f") as HTMLTextAreaElement;
    expect([field.value, field.rows]).toEqual(["Line one.\nLine two.", 2]);

    const shiftEnter = new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true });
    act(() => void field.dispatchEvent(shiftEnter));
    expect(shiftEnter.defaultPrevented).toBe(false);
    expect(onEnter).not.toHaveBeenCalled();

    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => void field.dispatchEvent(enter));
    expect(enter.defaultPrevented).toBe(true);
    expect(onEnter).toHaveBeenCalledWith(field);
  });

  it("does not take the Enter that ends a Korean composition", () => {
    const onEnter = vi.fn();
    act(() => root.render(createElement(JustificationText, { value: "사유", testId: "f", ariaLabel: "Justification", onChange: vi.fn(), onEnter })));
    act(() => void find("f")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })));
    expect(onEnter).not.toHaveBeenCalled();
  });
});

describe("JustificationBox", () => {
  const show = (draft: string, canWrite = true) => {
    const onPick = vi.fn();
    const onEdit = vi.fn();
    act(() => root.render(createElement(LangProvider, null, createElement(JustificationBox, { shown: true, draft, canWrite, panel: null, onPick, onEdit }))));
    return { onPick, onEdit };
  };

  it("shows the text for the next send for reading, with Pick list and Edit", () => {
    const { onPick, onEdit } = show("Line one.\nLine two.");
    expect(find("assign-extra-next-text")?.textContent).toBe("Line one.\nLine two.");
    act(() => find("assign-extra-next-pick")?.click());
    act(() => find("assign-extra-next-edit")?.click());
    expect([onPick.mock.calls.length, onEdit.mock.calls.length]).toEqual([1, 1]);
  });

  it("says it is not written yet, and offers no buttons to a reader", () => {
    show("", false);
    expect(find("assign-extra-next-empty")).not.toBeNull();
    expect(find("assign-extra-next-pick")).toBeNull();
  });
});
