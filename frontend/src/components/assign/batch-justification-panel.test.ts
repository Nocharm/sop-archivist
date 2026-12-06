// Batch 탭 사유 갈래(2026-12-06 명세 §3) - 분할 단추로 갈래를 바꾸고, 서버가 보낸 고유값을 값 · 행 수 · 묶음 수로 늘어놓고, 오름 · 내림차순 · 거름,
// 값을 눌러 고치면 확인 한 줄(n행이 바뀝니다 · 비우면 지웁니다)과 함께 그 글에서 새 글로 바꾸기를 부른다. 결과 한 줄은 받아들여진 수(부르는 쪽이 준다).
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BatchJustificationPanel } from "@/components/assign/batch-justification-panel";
import { BatchTab } from "@/components/assign/batch-tab";
import { LangProvider } from "@/lib/i18n";

const api = vi.hoisted(() => ({ listBundleJustifications: vi.fn() }));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...api }));

let root: Root;
let host: HTMLElement;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const texts = () => [...host.querySelectorAll<HTMLElement>(".asg-just-text")].map((item) => item.textContent);
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});
const click = (testId: string) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function show(onReplace: (from: string, to: string) => void, result: number | null = null) {
  await act(async () =>
    root.render(
      createElement(
        LangProvider,
        null,
        createElement(BatchTab, {
          renderExact: (switcher: ReactNode) => createElement("div", { "data-testid": "exact" }, switcher),
          renderJustification: (switcher: ReactNode) => createElement(BatchJustificationPanel, { bundleId: 4, loadKey: "5:0", canWrite: true, isSending: false, result, onReplace, switcher }),
        }),
      ),
    ),
  );
  await flush();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.listBundleJustifications.mockReset();
  api.listBundleJustifications.mockResolvedValue({
    revision: 5,
    items: [
      { text: "Merged into WI.", rows: 2, groups: 2 },
      { text: "merged into the WI", rows: 1, groups: 1 },
      { text: "Split by task.", rows: 4, groups: 3 },
    ],
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("Batch justification view", () => {
  it("switches from Same text with the split button and lists value · rows · groups in the server order", async () => {
    await show(vi.fn());
    expect(find("exact")).not.toBeNull();
    expect(find("assign-batch-mode-exact")?.getAttribute("aria-pressed")).toBe("true");

    await click("assign-batch-mode-justification");
    await flush();
    expect(find("assign-batch-mode-justification")?.getAttribute("aria-pressed")).toBe("true");
    expect(api.listBundleJustifications).toHaveBeenCalledWith(4, expect.anything());
    expect(texts()).toEqual(["Merged into WI.", "merged into the WI", "Split by task."]);
    expect(find("assign-batch-just-n-2")?.textContent).toBe("Rows 4 · groups 3");
    expect(find("assign-batch-just-count")?.textContent).toBe("3/3");
  });

  it("sorts descending with the sort button and filters by the typed text", async () => {
    await show(vi.fn());
    await click("assign-batch-mode-justification");
    await flush();

    await click("assign-batch-just-sort");
    expect(find("assign-batch-just-sort")?.dataset.order).toBe("desc");
    expect(texts()).toEqual(["Split by task.", "merged into the WI", "Merged into WI."]);
    type(find("assign-batch-just-filter") as HTMLInputElement, "MERGED");
    expect(texts()).toEqual(["merged into the WI", "Merged into WI."]);
    expect(find("assign-batch-just-count")?.textContent).toBe("2/3");
  });

  it("editing a value says how many rows change, then replaces every row with that text; empty clears", async () => {
    const onReplace = vi.fn();
    await show(onReplace);
    await click("assign-batch-mode-justification");
    await flush();

    await click("assign-batch-just-edit-1");
    const input = find("assign-batch-just-input") as HTMLInputElement;
    expect(input.value).toBe("merged into the WI");
    expect((find("assign-batch-just-confirm") as HTMLButtonElement).disabled).toBe(true); // 그대로면 보낼 것이 없다
    type(input, "Merged into WI.");
    expect(find("assign-batch-just-plan")?.textContent).toBe("Rows to change: 1");
    await click("assign-batch-just-confirm");
    expect(onReplace).toHaveBeenCalledWith("merged into the WI", "Merged into WI.");
    expect(find("assign-batch-just-input")).toBeNull();

    await click("assign-batch-just-edit-2");
    type(find("assign-batch-just-input") as HTMLInputElement, "  ");
    expect(find("assign-batch-just-plan")?.textContent).toBe("Rows to clear: 4");
    expect(find("assign-batch-just-confirm")?.textContent).toBe("Clear all");
    act(() => find("assign-batch-just-input")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(onReplace).toHaveBeenLastCalledWith("Split by task.", "  ");
  });

  it("shows the result line it is given and the empty state when the bundle has no justification", async () => {
    api.listBundleJustifications.mockResolvedValue({ revision: 5, items: [] });
    await show(vi.fn(), 3);
    await click("assign-batch-mode-justification");
    await flush();

    expect(find("assign-batch-just-empty")).not.toBeNull();
    expect(find("assign-batch-just-result")?.textContent).toBe("Rows changed: 3");
  });
});
