// 문서 줄의 원본 보기 단추 - 읽은 문서에, 처리기를 받았을 때(구성원)만 선다. 누르면 그 처리기를 부른다(창은 documents-board가 연다).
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
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

function show(document: SopDocument, onOriginal?: () => void) {
  return act(async () => {
    root.render(
      createElement(
        LangProvider,
        null,
        createElement(DocumentRow, { document, assignHref: `/bundles/1/assign?doc=${document.id}`, canWrite: onOriginal !== undefined, axisValues: null, canManageAxis: false, onSave: async () => true, onDelete: () => undefined, onOriginal }),
      ),
    );
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("DocumentRow original button", () => {
  it("sits next to Open in Assign on a read document and calls the handler", async () => {
    const onOriginal = vi.fn();
    await show(READY, onOriginal);

    const button = find("documents-row-7-original");
    expect(button?.getAttribute("aria-label")).toBe("Original");
    expect(button?.previousElementSibling?.getAttribute("data-testid")).toBe("documents-row-7-open-assign");
    await act(async () => button?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onOriginal).toHaveBeenCalledTimes(1);
  });

  it("is on To-be rows too", async () => {
    await show({ ...READY, side: "tobe", kind: "WI" }, vi.fn());
    expect(find("documents-row-7-original")).not.toBeNull();
  });

  it("is not there without a handler (not a member) or for a file that was not read", async () => {
    await show(READY);
    expect(find("documents-row-7-original")).toBeNull();

    await show({ ...READY, status: "rejected", reject_code: "unsupported_file_type" }, vi.fn());
    expect(find("documents-row-7-original")).toBeNull();
    expect(find("documents-row-7-open-assign")?.hasAttribute("disabled")).toBe(true);
  });
});

describe("DocumentRow re-read button", () => {
  function showWithReread(document: SopDocument, onReread: () => void) {
    return act(async () => {
      root.render(
        createElement(
          LangProvider,
          null,
          createElement(DocumentRow, { document, assignHref: `/bundles/1/assign?doc=${document.id}`, canWrite: true, axisValues: null, canManageAxis: false, onSave: async () => true, onDelete: () => undefined, onOriginal: vi.fn(), onReread }),
        ),
      );
    });
  }

  it("sits between Original and Delete on a read To-be document and calls the handler", async () => {
    const onReread = vi.fn();
    await showWithReread({ ...READY, side: "tobe", kind: "WI" }, onReread);

    const button = find("documents-row-7-reread");
    expect(button?.getAttribute("aria-label")).toBe("Re-read");
    expect(button?.previousElementSibling?.getAttribute("data-testid")).toBe("documents-row-7-original");
    expect(button?.nextElementSibling?.getAttribute("data-testid")).toBe("documents-row-7-delete");
    await act(async () => button?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onReread).toHaveBeenCalledTimes(1);
  });

  it("is not on As-is rows", async () => {
    await showWithReread(READY, vi.fn());
    expect(find("documents-row-7-reread")).toBeNull();
  });
});
