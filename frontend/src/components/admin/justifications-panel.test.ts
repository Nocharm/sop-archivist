// 관리 > 사유 목록 - 목록을 그리고, 글을 고치거나 끄면 그 행만 보내고 응답으로 그 줄을 바꾼다(다시 읽지 않는다).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JustificationsPanel } from "@/components/admin/justifications-panel";
import type { AdminPhrase } from "@/lib/api-assign";
import { LangProvider } from "@/lib/i18n";

const api = vi.hoisted(() => ({ listAdminPhrases: vi.fn(), updateAdminPhrase: vi.fn() }));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...api }));

const phrase = (id: number, text: string, active = true): AdminPhrase => ({ id, text, lang: "en", use_count: id, last_used_at: "2026-12-04T09:00:00+09:00", created_by: "qa.member", active });

let root: Root;
let host: HTMLElement;
const find = <T extends HTMLElement>(testId: string) => host.querySelector<T>(`[data-testid="${testId}"]`);
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.listAdminPhrases.mockReset().mockResolvedValue({ phrases: [phrase(2, "Moved to the WI."), phrase(1, "Typo reasn.")] });
  api.updateAdminPhrase.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("JustificationsPanel", () => {
  it("lists the phrases and switches one off with a single request", async () => {
    api.updateAdminPhrase.mockResolvedValue(phrase(1, "Typo reasn.", false));
    await act(async () => root.render(createElement(LangProvider, null, createElement(JustificationsPanel))));
    await flush();

    expect(find<HTMLInputElement>("justifications-row-2-text")?.value).toBe("Moved to the WI.");
    expect(find<HTMLInputElement>("justifications-row-1-active")?.checked).toBe(true);

    await act(async () => find("justifications-row-1-active")?.click());
    await flush();

    expect(api.updateAdminPhrase).toHaveBeenCalledWith(1, { active: false });
    expect(find<HTMLInputElement>("justifications-row-1-active")?.checked).toBe(false);
    expect(api.listAdminPhrases).toHaveBeenCalledTimes(1); // 고친 줄은 응답으로 바꾼다
  });

  it("shows the empty state when nobody has added a justification", async () => {
    api.listAdminPhrases.mockResolvedValue({ phrases: [] });
    await act(async () => root.render(createElement(LangProvider, null, createElement(JustificationsPanel))));
    await flush();

    expect(find("justifications-empty")).not.toBeNull();
    expect(find("justifications-table")).toBeNull();
  });
});
