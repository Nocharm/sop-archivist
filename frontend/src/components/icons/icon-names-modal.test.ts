// 아이콘 이름 창 - 칸에는 적기만 하고 Save가 바뀐 칸만 차례로(앞 응답의 revision으로) 저장한 뒤 닫는다. 제안 단추는 그 칸에 적기만 한다. 사전 이름만 있는 칸을 비운 것은 보내지 않는다.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import type { BundleIcon, BundleIcons } from "@/lib/api-icons";
import { LangProvider } from "@/lib/i18n";

import { closeIconNames, openIconNames } from "@/lib/use-icon-names";

import { IconNamesHost } from "./icon-names-modal";

const api = vi.hoisted(() => ({ getBundleIcons: vi.fn(), putBundleIconName: vi.fn() }));
vi.mock("@/lib/api-icons", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-icons")>()), ...api }));
vi.mock("@/lib/use-icon-image", () => ({ useIconImage: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = "a".repeat(32);
const B = "b".repeat(32);

function kind(md5: string, name: string | null, extra: Partial<BundleIcon> = {}): BundleIcon {
  return { md5, count: 2, document_id: 3, places: ["SOP-QA-0111 › 7.1"], name, source: name === null ? null : "bundle", suggestion: null, ...extra };
}

function board(kinds: BundleIcon[], revision: number): BundleIcons {
  return { unnamed: kinds.filter((item) => item.name === null).length, kinds, bundle_revision: revision };
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("IconNamesHost", () => {
  it("draws nothing until opened, then Save sends only the changed names in turn and closes", async () => {
    api.putBundleIconName.mockClear();
    const suggestion = { name: "주의" };
    api.getBundleIcons.mockResolvedValue(board([kind(A, null), kind(B, null, { suggestion })], 5));
    api.putBundleIconName.mockResolvedValueOnce(board([kind(B, null, { suggestion }), kind(A, "안전")], 6));
    api.putBundleIconName.mockResolvedValueOnce(board([kind(B, "주의"), kind(A, "안전")], 7));
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() => root.render(createElement(LangProvider, null, createElement(IconNamesHost, { bundleId: 7, canWrite: true }))));
    expect(document.querySelector('[data-testid="icons-modal"]')).toBeNull();

    act(() => openIconNames(7));
    await flush();
    expect(document.querySelector('[data-testid="icons-board"]')?.getAttribute("data-unnamed")).toBe("2");
    expect(document.querySelectorAll(`[data-testid="icons-kind-${A}"] input`)).toHaveLength(1); // 이름 칸 하나 - 다른 언어 칸은 없다

    const nameInput = document.querySelector<HTMLInputElement>(`[data-testid="icons-kind-${A}-name"]`)!;
    typeInto(nameInput, "안전");
    act(() => nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await act(async () => document.querySelector<HTMLButtonElement>(`[data-testid="icons-kind-${B}-suggestion"]`)!.click());
    expect(api.putBundleIconName).not.toHaveBeenCalled(); // 적기만 한다 - Enter도 제안도 저장하지 않는다
    expect(document.querySelector('[data-testid="icons-save"]')?.getAttribute("data-changes")).toBe("2");

    await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="icons-save"]')!.click());
    await flush();
    expect(api.putBundleIconName.mock.calls).toEqual([
      [7, A, 5, { name: "안전" }],
      [7, B, 6, { name: "주의" }],
    ]);
    expect(document.querySelector('[data-testid="icons-modal"]')).toBeNull();
    act(() => root.unmount());
    host.remove();
  });

  it("emptying a dictionary-only name sends nothing, and closing with typed names asks first", async () => {
    api.putBundleIconName.mockClear();
    api.getBundleIcons.mockResolvedValue(board([kind(A, "Caution", { source: "dictionary" }), kind(B, null)], 5));
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() => root.render(createElement(LangProvider, null, createElement(IconNamesHost, { bundleId: 7, canWrite: true }))));
    act(() => openIconNames(7));
    await flush();
    await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="icons-named-toggle"]')!.click());
    const dictInput = document.querySelector<HTMLInputElement>(`[data-testid="icons-kind-${A}-name"]`)!;
    expect(dictInput.value).toBe("Caution");
    typeInto(dictInput, "");
    expect(document.querySelector('[data-testid="icons-save"]')?.getAttribute("data-changes")).toBe("0");

    typeInto(document.querySelector<HTMLInputElement>(`[data-testid="icons-kind-${B}-name"]`)!, "Hot");
    await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="icons-cancel"]')!.click());
    expect(document.querySelector('[data-testid="icons-discard"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="icons-modal"]')).not.toBeNull();
    expect(api.putBundleIconName).not.toHaveBeenCalled();
    act(() => closeIconNames());
    act(() => root.unmount());
    host.remove();
  });
});
