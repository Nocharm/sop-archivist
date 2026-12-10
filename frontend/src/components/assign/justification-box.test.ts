// 사유 칸(2026-12-06 명세 §3) - 보낸 곳 카드의 칸은 초점이 있는 동안 다시 쓰기 제안(이 묶음 먼저)을 띄우고, 고르면 그 글로 바로 저장한다.
// 떠나거나 Enter면 친 글을 저장하고, Esc는 고친 것을 버린다. 머리 칸은 제안을 고르면 다음에 보낼 글로 복사한다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JustificationBox, JustificationField } from "@/components/assign/justification-box";
import type { BundleJustification, Phrase } from "@/lib/api-assign";
import { LangProvider } from "@/lib/i18n";

let root: Root;
let host: HTMLElement;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const OWN: BundleJustification[] = [{ text: "Split by task.", rows: 3, paragraphs: 2 }];
const PHRASES: Phrase[] = [{ id: 7, text: "Moved to the WI.", lang: "en", use_count: 5 }, { id: 8, text: "Split by task.", lang: "en", use_count: 9 }];

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function showField(onCommit: (text: string) => void, value = "") {
  act(() => root.render(createElement(LangProvider, null, createElement(JustificationField, { value, testId: "f", own: OWN, phrases: PHRASES, disabled: false, onCommit }))));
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

describe("JustificationField", () => {
  it("suggests this bundle's text first only while focused, and a pick saves that text", () => {
    const onCommit = vi.fn();
    showField(onCommit);
    expect(find("f-phrases")).toBeNull();

    act(() => find("f")?.focus());
    const items = host.querySelectorAll<HTMLElement>('[data-testid^="f-phrase-"]');
    expect([...items].map((item) => [item.dataset.source, item.querySelector(".asg-ellipsis")?.textContent])).toEqual([["bundle", "Split by task."], ["list", "Moved to the WI."]]);
    expect(items[0].textContent).toContain("Rows: 3");

    act(() => items[1].click());
    expect(onCommit).toHaveBeenCalledWith("Moved to the WI.");
    expect((find("f") as HTMLInputElement).value).toBe("Moved to the WI.");
  });

  it("saves the typed text on Enter, trims it, and does not save when nothing changed", () => {
    const onCommit = vi.fn();
    showField(onCommit, "Old.");
    const input = find("f") as HTMLInputElement;
    act(() => input.focus());

    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(onCommit).not.toHaveBeenCalled();
    type(input, "  New reason. ");
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(onCommit).toHaveBeenCalledWith("New reason.");
  });

  it("keeps line breaks: a growing textarea where Shift+Enter starts a new line and Enter saves the lines (사유는 여러 줄일 수 있다)", () => {
    const onCommit = vi.fn();
    showField(onCommit, "Line one.\nLine two.");
    const field = find("f") as HTMLTextAreaElement;
    expect(field.tagName).toBe("TEXTAREA");
    expect(field.value).toBe("Line one.\nLine two.");
    expect(field.rows).toBe(2);
    act(() => field.focus());

    type(field, "Line one.\nLine three.");
    const shiftEnter = new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true });
    act(() => field.dispatchEvent(shiftEnter));
    expect(shiftEnter.defaultPrevented).toBe(false); // 줄바꿈은 칸이 넣는다
    expect(onCommit).not.toHaveBeenCalled();
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => field.dispatchEvent(enter));
    expect(enter.defaultPrevented).toBe(true);
    expect(onCommit).toHaveBeenCalledWith("Line one.\nLine three.");
  });

  it("saves once: leaving right after Enter does not send the same text again", () => {
    const onCommit = vi.fn();
    showField(onCommit, "Old.");
    const field = find("f") as HTMLTextAreaElement;
    act(() => field.focus());
    type(field, "New.");
    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    act(() => field.blur());
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("saves once: leaving right after a pick does not send the picked text again", () => {
    const onCommit = vi.fn();
    showField(onCommit);
    const field = find("f") as HTMLTextAreaElement;
    act(() => field.focus());
    act(() => host.querySelector<HTMLElement>('[data-testid="f-phrase-1"]')?.click());
    act(() => field.blur());
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("Moved to the WI.");
  });

  it("Esc drops the edit and leaving with an empty field clears the row", () => {
    const onCommit = vi.fn();
    showField(onCommit, "Old.");
    const input = find("f") as HTMLInputElement;
    act(() => input.focus());
    type(input, "Typo");
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(input.value).toBe("Old.");

    type(input, "");
    act(() => input.blur());
    expect(onCommit).toHaveBeenCalledWith("");
  });
});

describe("JustificationBox", () => {
  it("copies a suggestion into the draft for the next send - no bundle justification line any more", () => {
    const onDraft = vi.fn();
    act(() => root.render(createElement(LangProvider, null, createElement(JustificationBox, { shown: true, draft: "", onDraft, own: OWN, phrases: PHRASES, disabled: false }))));

    expect(find("assign-extra-bundle")).toBeNull();
    expect(find("assign-extra-phrase-0")?.dataset.source).toBe("bundle");
    act(() => find("assign-extra-phrase-1")?.click());
    expect(onDraft).toHaveBeenCalledWith("Moved to the WI.");
  });

  it("keeps the line breaks of a draft in a growing textarea", () => {
    act(() => root.render(createElement(LangProvider, null, createElement(JustificationBox, { shown: true, draft: "Line one.\nLine two.", onDraft: vi.fn(), own: OWN, phrases: PHRASES, disabled: false }))));

    const field = find("assign-extra-input") as HTMLTextAreaElement;
    expect(field.tagName).toBe("TEXTAREA");
    expect(field.value).toBe("Line one.\nLine two.");
  });
});
