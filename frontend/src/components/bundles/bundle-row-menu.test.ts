// Bundle 목록의 ⋯ - 할 수 있는 것만 보이고, 누름이 카드로 새지 않고, 창은 새로 받은 Bundle로 열린다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BundleRowMenu } from "@/components/bundles/bundle-row-menu";
import { deleteBundle, getBundle, type Bundle, type BundleListItem } from "@/lib/api-bundles";
import { LangProvider } from "@/lib/i18n";

vi.mock("@/lib/api-bundles", async (original) => ({ ...(await original<typeof import("@/lib/api-bundles")>()), getBundle: vi.fn(), deleteBundle: vi.fn() }));

const ITEM: BundleListItem = {
  id: 7, code: "BND-0007", title: "SYNTHETIC", output_lang: "en", my_role: "owner", n_asis_docs: 1, n_tobe_docs: 1,
  progress: { paragraphs: 6, assigned: 0 }, updated_at: "2026-12-04T09:00:00+09:00", member_names: [], can_delete: true,
};
const BUNDLE: Bundle = { ...ITEM, default_justification: "", members: [], revision: 9, can_manage_members: true, can_read: true, n_documents: 4, n_mappings: 12 };

let root: Root;
let host: HTMLElement;
const onChanged = vi.fn();
const onCard = vi.fn();
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const click = (testId: string) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const show = (bundle: BundleListItem) =>
  act(async () => root.render(createElement(LangProvider, null, createElement("article", { onClick: onCard }, createElement(BundleRowMenu, { bundle, onChanged })))));
const listItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => item.dataset.testid);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.mocked(getBundle).mockReset().mockResolvedValue(BUNDLE);
  vi.mocked(deleteBundle).mockReset().mockResolvedValue(undefined);
  Element.prototype.scrollIntoView = vi.fn(); // jsdom에 없다
  onChanged.mockReset();
  onCard.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("BundleRowMenu", () => {
  it("offers only what the person may do", async () => {
    await show(ITEM);
    await click("bundles-menu-7");
    expect(listItems()).toEqual(["bundles-menu-7-edit", "bundles-menu-7-reset", "bundles-menu-7-delete"]);

    await show({ ...ITEM, my_role: null }); // bundle.admin, not a member
    expect(listItems()).toEqual(["bundles-menu-7-reset", "bundles-menu-7-delete"]);

    await show({ ...ITEM, my_role: "editor", can_delete: false });
    expect(find("bundles-menu-7")).toBeNull();
  });

  it("deletes with the revision just read, then reloads the list without opening the card", async () => {
    await show(ITEM);
    await click("bundles-menu-7");
    await click("bundles-menu-7-delete");
    expect(find("bundle-delete-summary")?.textContent).toContain("12");

    const input = find("bundle-delete-type") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "SYNTHETIC");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("bundle-delete-confirm");

    expect(vi.mocked(deleteBundle).mock.calls).toEqual([[7, 9]]);
    expect(find("bundle-delete-window")).toBeNull();
    expect([onChanged.mock.calls.length, onCard.mock.calls.length]).toEqual([1, 0]);
  });
});
