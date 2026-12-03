// 여럿 고르기 - 항목을 눌러도 닫히지 않고, 고른 값은 목록 차례로 나가며, 아무것도 고르지 않은 것이 "전부"다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MultiSelect } from "./multi-select";

const OPTIONS = [
  { value: "50", label: "WI-QA-0201" },
  { value: "51", label: "SOP-QA-0301" },
  { value: "52", label: "WI-QA-0202" },
];

let root: Root;
let host: HTMLElement;
const onChange = vi.fn();
const byId = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const click = (testId: string) => act(async () => byId(testId)?.click());

async function mount(values: string[]) {
  await act(async () => {
    root.render(createElement(MultiSelect<string>, { values, options: OPTIONS, onChange, testId: "docs", ariaLabel: "To-be documents", allLabel: "All documents", clearLabel: "Show all documents" }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  onChange.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("MultiSelect", () => {
  it("reads All when nothing is picked and the first label plus a count otherwise", async () => {
    await mount([]);
    expect(byId("docs")?.textContent).toBe("All documents");

    await mount(["51", "52"]);
    expect(byId("docs")?.textContent).toBe("SOP-QA-0301+1");
    expect(byId("docs")?.dataset.count).toBe("2");
  });

  it("adds and removes values in list order and stays open", async () => {
    await mount(["52"]);
    await click("docs");
    expect(byId("docs-option-52")?.getAttribute("aria-selected")).toBe("true");

    await click("docs-option-50");
    await click("docs-option-52");

    expect(onChange.mock.calls).toEqual([[["50", "52"]], [[]]]); // values는 부모가 쥔다 - 둘째 누름도 처음 값(52)에서 뺀다
    expect(byId("docs-list")).not.toBeNull();
  });

  it("offers to show all only when something is picked", async () => {
    await mount([]);
    await click("docs");
    expect(byId("docs-clear")).toBeNull();
    await click("docs"); // 닫는다

    await mount(["50"]);
    await click("docs");
    await click("docs-clear");

    expect(onChange).toHaveBeenCalledWith([]);
  });
});
