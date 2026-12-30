// 문서 줄의 줄 끝 단추 - 두 쪽 같은 목록(Assign에서 열기 · 원본, 나머지는 ⋯ 메뉴), 구성원에게만 원본 · 쓰기, 누르면 그 처리기를 부른다(창은 documents-board가 연다).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentRow } from "@/components/documents/document-row";
import type { SopDocument } from "@/lib/api-documents";
import { LangProvider } from "@/lib/i18n";

const READY: SopDocument = {
  id: 7, side: "asis", kind: "SOP", doc_no: "SOP-QA-0101", version: "1.0", title: "SYNTHETIC Balance use", file_name: "SYNTHETIC_SOP-QA-0101 Balance use v1.0.docx",
  status: "ready", reject_code: null, warnings: [], lang_layout: null, uploaded_by: "qa.member", uploaded_at: "2026-12-04T09:00:00+09:00", kind_source: "guess",
  template: null, ask_side: false, axis: null, counts: null,
};

let root: Root;
let host: HTMLElement;
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const listActions = () => [...host.querySelectorAll<HTMLElement>(".doc-acts [data-testid]")].map((button) => button.dataset.testid);

function show(document: SopDocument, canWrite: boolean, handlers: { onOriginal?: () => void; onReread?: () => void; onParagraphExcel?: () => void } = {}) {
  return act(async () => {
    root.render(
      createElement(
        LangProvider,
        null,
        createElement(DocumentRow, {
          document, assignHref: `/bundles/1/assign?doc=${document.id}`, canWrite, canRead: canWrite, axisValues: null, canManageAxis: false, onSave: async () => true,
          onDelete: () => undefined, onOriginal: handlers.onOriginal ?? vi.fn(), onReread: handlers.onReread ?? vi.fn(), onReplace: vi.fn(), onRevert: vi.fn(), onParagraphExcel: handlers.onParagraphExcel ?? vi.fn(),
        }),
      ),
    );
  });
}

/** ⋯를 열어 항목을 읽는다 - 메뉴는 body에 그려진다 */
async function openMenu() {
  await click(find("documents-row-7-more"));
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => item.dataset.testid);
}

const click = (element: HTMLElement | null) => act(async () => element?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom에는 scrollIntoView가 없다 - 메뉴가 자리 잡은 뒤(다음 프레임) 첫 항목을 보이게 할 때 부른다
  Element.prototype.scrollIntoView = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("DocumentRow row buttons", () => {
  it("gives As-is and To-be rows the same buttons in the same order", async () => {
    await show(READY, true);
    const asis = listActions();
    await show({ ...READY, side: "tobe", kind: "WI" }, true);

    expect(listActions()).toEqual(asis);
    expect(asis).toEqual(["open-assign", "original", "more"].map((name) => `documents-row-7-${name}`));
    expect(await openMenu()).toEqual(["paragraph-excel", "reread", "replace", "delete"].map((name) => `documents-row-7-${name}`));
  });

  it("offers the way back and the paragraphs to check again only on a document whose file was replaced", async () => {
    await show(READY, true);
    await openMenu();
    expect([find("documents-row-7-revert"), find("documents-row-7-recheck"), find("documents-row-7-replaced")]).toEqual([null, null, null]);

    await show({ ...READY, previous: { file_name: "SYNTHETIC_old.docx", replaced_at: "2026-12-29T14:20:00+09:00", replaced_by: "qa.member" }, recheck: 2 }, true);

    expect(find("documents-row-7-revert")).not.toBeNull();
    expect(find("documents-row-7-recheck")?.textContent).toBe("Recheck 2");
    expect(find("documents-row-7-replaced")?.textContent).toContain("12-29 14:20");
  });

  it("calls the handler of the pressed button on either side", async () => {
    for (const side of ["asis", "tobe"] as const) {
      const handlers = { onOriginal: vi.fn(), onReread: vi.fn(), onParagraphExcel: vi.fn() };
      await show({ ...READY, side }, true, handlers);

      await click(find("documents-row-7-original"));
      await openMenu();
      await click(find("documents-row-7-paragraph-excel"));
      expect(find("documents-row-7-menu")).toBeNull();
      await openMenu();
      expect(find("documents-row-7-reread")?.textContent).toBe("Re-read");
      await click(find("documents-row-7-reread"));

      expect([handlers.onOriginal, handlers.onParagraphExcel, handlers.onReread].map((handler) => handler.mock.calls.length)).toEqual([1, 1, 1]);
    }
  });

  it("keeps the file and the writes to members, and a file that was not read has only delete", async () => {
    await show(READY, false);
    expect(listActions()).toEqual(["documents-row-7-open-assign"]);

    await show({ ...READY, status: "rejected", reject_code: "unsupported_file_type" }, true);
    expect(listActions()).toEqual(["documents-row-7-open-assign", "documents-row-7-delete"]);
    expect(find("documents-row-7-open-assign")?.hasAttribute("disabled")).toBe(true);
  });
});
