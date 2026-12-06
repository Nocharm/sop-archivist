// 묶음 아이콘 판(N6-R5) - 이름 칸(공용 편집 칸)에 적고 Enter를 누르면 서버 판(응답)을 그대로 그려 이름 없는 수가 준다. 제안 단추는 그 이름을 이 묶음 이름으로 보낸다.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import type { BundleIcon, BundleIcons } from "@/lib/api-icons";
import { LangProvider } from "@/lib/i18n";

import { IconBoard } from "./icon-board";

const api = vi.hoisted(() => ({ getBundleIcons: vi.fn(), putBundleIconName: vi.fn() }));
vi.mock("@/lib/api-icons", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-icons")>()), ...api }));
vi.mock("@/lib/use-icon-image", () => ({ useIconImage: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = "a".repeat(32);
const B = "b".repeat(32);

function kind(md5: string, name: string | null, extra: Partial<BundleIcon> = {}): BundleIcon {
  return { md5, count: 2, document_id: 3, places: ["SOP-QA-0111 › 7.1"], name, source: name === null ? null : "bundle", name_ko: name ?? "", name_en: "", suggestion: null, ...extra };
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

describe("IconBoard", () => {
  it("saves a name with the board's revision and the unnamed count drops", async () => {
    const suggestion = { name: "주의", name_ko: "주의", name_en: "Caution" };
    api.getBundleIcons.mockResolvedValue(board([kind(A, null), kind(B, null, { suggestion })], 5));
    api.putBundleIconName.mockResolvedValueOnce(board([kind(B, null, { suggestion }), kind(A, "안전")], 6));
    const host = document.body.appendChild(document.createElement("div")); // 문서에 붙은 폼만 단추 누름으로 제출된다
    const root = createRoot(host);
    act(() => root.render(createElement(LangProvider, null, createElement(IconBoard, { bundleId: 7, lang: "ko", canWrite: true }))));
    await flush();
    expect(host.querySelector('[data-testid="icons-board"]')?.getAttribute("data-unnamed")).toBe("2");

    const nameInput = host.querySelector<HTMLInputElement>(`[data-testid="icons-kind-${A}-name"]`)!;
    act(() => nameInput.focus()); // 떠나는(blur) 저장은 포커스가 있어야 불린다
    typeInto(nameInput, "안전");
    act(() => nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();

    expect(api.putBundleIconName).toHaveBeenCalledWith(7, A, 5, { name_ko: "안전", name_en: "" });
    expect(host.querySelector('[data-testid="icons-board"]')?.getAttribute("data-unnamed")).toBe("1");
    expect(host.querySelector(`[data-testid="icons-kind-${B}-suggestion"]`)?.textContent).toContain("주의");

    api.putBundleIconName.mockResolvedValueOnce(board([kind(B, "주의"), kind(A, "안전")], 7));
    await act(async () => host.querySelector<HTMLButtonElement>(`[data-testid="icons-kind-${B}-suggestion"]`)!.click());
    await flush();
    expect(api.putBundleIconName).toHaveBeenLastCalledWith(7, B, 6, { name_ko: "주의", name_en: "Caution" });
    expect(host.querySelector('[data-testid="icons-all-named"]')).not.toBeNull();
    act(() => root.unmount());
    host.remove();
  });

  it("emptying a dictionary-only name neither calls the API nor toasts, and the cell goes back to the dictionary name", async () => {
    api.putBundleIconName.mockClear();
    api.getBundleIcons.mockResolvedValue(board([kind(A, "Caution", { source: "dictionary", name_ko: "", name_en: "" })], 5));
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    act(() => root.render(createElement(LangProvider, null, createElement(IconBoard, { bundleId: 7, lang: "en", canWrite: true }))));
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="icons-named-toggle"]')!.click());
    const nameInput = host.querySelector<HTMLInputElement>(`[data-testid="icons-kind-${A}-name"]`)!;
    expect(nameInput.value).toBe("Caution");
    act(() => nameInput.focus());
    typeInto(nameInput, "");
    act(() => nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();
    expect(api.putBundleIconName).not.toHaveBeenCalled();
    expect(nameInput.value).toBe("Caution");
    act(() => root.unmount());
    host.remove();
  });
});
