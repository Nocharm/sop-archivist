// 관리 > Pick lists - 갈래마다 목록과 사람들이 쓴 글을 나눠 그리고, 끄기 · 올리기 · 넣기는 그 줄 하나만 보내고 응답으로 바꾼다(다시 읽지 않는다).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PickListsPanel } from "@/components/admin/pick-lists-panel";
import type { AdminPick } from "@/lib/api-assign";
import { LangProvider } from "@/lib/i18n";

const api = vi.hoisted(() => ({ listAdminPicks: vi.fn(), updateAdminPick: vi.fn(), createAdminPick: vi.fn() }));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...api }));

const pick = (id: number, text: string, over: Partial<AdminPick> = {}): AdminPick => ({ id, field: "change_summary", text, lang: "en", use_count: id, last_used_at: "2026-12-04T09:00:00+09:00", created_by: "qa.member", active: true, listed: true, ...over });

let root: Root;
let host: HTMLElement;
const find = <T extends HTMLElement>(testId: string) => document.querySelector<T>(`[data-testid="${testId}"]`);
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});
const press = async (testId: string) => {
  await act(async () => find(testId)?.click());
  await flush();
};
const show = async () => {
  await act(async () => root.render(createElement(LangProvider, null, createElement(PickListsPanel))));
  await flush();
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  for (const mock of Object.values(api)) mock.mockReset();
  api.listAdminPicks.mockResolvedValue({ items: [pick(2, "Wording is changed."), pick(1, "Typo reasn."), pick(3, "Print is removed.", { listed: false }), pick(4, "Split by task.", { field: "justification" })] });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("PickListsPanel", () => {
  it("keeps the two fields apart and switches a text off with a single request", async () => {
    api.updateAdminPick.mockResolvedValue(pick(1, "Typo reasn.", { active: false }));
    await show();
    expect(find("picklists-row-2-text")?.textContent).toBe("Wording is changed.");
    expect(find("picklists-row-4")).toBeNull();

    await press("picklists-row-1-active");
    expect(api.updateAdminPick).toHaveBeenCalledWith(1, { active: false });
    expect(find<HTMLInputElement>("picklists-row-1-active")?.checked).toBe(false); // 꺼도 목록에는 남아 다시 켤 수 있다
    expect(api.listAdminPicks).toHaveBeenCalledTimes(1);

    await press("picklists-tab-justification");
    expect(find("picklists-row-4-text")?.textContent).toBe("Split by task.");
    expect(find("picklists-row-2")).toBeNull();
  });

  it("raises a text people wrote into the list", async () => {
    api.updateAdminPick.mockResolvedValue(pick(3, "Print is removed."));
    await show();
    await press("picklists-row-3-add");
    expect(api.updateAdminPick).toHaveBeenCalledWith(3, { listed: true });
    expect(find("picklists-written")).toBeNull();
    expect(find("picklists-row-3-active")).not.toBeNull();
  });

  it("adds a new text to the open field, and keeps the window open when the server refuses", async () => {
    api.createAdminPick.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(pick(9, "Order is changed."));
    await show();
    await press("picklists-add");
    const area = find<HTMLTextAreaElement>("picklists-form-text");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, " Order is changed. ");
      area?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("picklists-form-save");
    expect(find("picklists-form")).not.toBeNull();
    await press("picklists-form-save");
    expect(api.createAdminPick).toHaveBeenLastCalledWith({ field: "change_summary", text: "Order is changed.", lang: "en" });
    expect(find("picklists-form")).toBeNull();
    expect(find("picklists-row-9-text")?.textContent).toBe("Order is changed.");
  });

  it("shows the empty state when the list has nothing", async () => {
    api.listAdminPicks.mockResolvedValue({ items: [] });
    await show();
    expect(find("picklists-empty")).not.toBeNull();
    expect(find("picklists-table")).toBeNull();
  });
});
