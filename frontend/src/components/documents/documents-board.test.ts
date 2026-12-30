// Documents의 업로드 - 올리는 사이 화면을 떠났다 돌아오면 같은 번호 파일을 다시 묻고, 그 사이 없어진 문서면 새로 올린다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentsBoard } from "@/components/documents/documents-board";
import { ApiError } from "@/lib/api";
import type { Bundle } from "@/lib/api-bundles";
import { findSameNumbers, listDocuments, previewReplace, replaceDocument, uploadDocument, type DocumentList, type SopDocument } from "@/lib/api-documents";
import { clearBundleStore, putBundle, readBundleRevision } from "@/lib/bundle-store";
import { LangProvider } from "@/lib/i18n";
import { clearUploads, readUploads } from "@/lib/upload-store";

vi.mock("@/lib/session", () => ({ useMe: () => ({ permissions: [] }) }));
vi.mock("@/lib/api-axis", async (original) => ({ ...(await original<typeof import("@/lib/api-axis")>()), listAxisValues: async () => ({ values: [] }) }));
vi.mock("@/lib/api-bundles", async (original) => ({ ...(await original<typeof import("@/lib/api-bundles")>()), getBundle: () => new Promise(() => undefined) }));
vi.mock("@/lib/api-documents", async (original) => ({
  ...(await original<typeof import("@/lib/api-documents")>()),
  findSameNumbers: vi.fn(),
  listDocuments: vi.fn(),
  previewReplace: vi.fn(),
  replaceDocument: vi.fn(),
  uploadDocument: vi.fn(),
}));

const EXISTING = {
  id: 5, side: "asis", file_name: "SYNTHETIC_SOP-QA-1001 v1.0.docx", doc_no: "SOP-QA-1001", version: "1.0", title: "SYNTHETIC", kind: "SOP", status: "ready",
  warnings: [], axis: null, template: null, ask_side: false, recheck: 0, previous: null,
} as unknown as SopDocument;
const FILE_NAME = "SYNTHETIC_SOP-QA-1001 v2.0.docx";
const REPLACED = { ...EXISTING, file_name: FILE_NAME };

let root: Root | null = null;
let host: HTMLElement;
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));
async function open() {
  root = createRoot(host);
  await act(async () => root?.render(createElement(LangProvider, null, createElement(DocumentsBoard, { bundleId: 7 }))));
  await settle();
}
async function leave() {
  await act(async () => root?.unmount());
  root = null;
}
async function drop(name: string) {
  const input = find("documents-file-asis") as HTMLInputElement;
  Object.defineProperty(input, "files", { configurable: true, value: [{ name, size: 3, arrayBuffer: async () => new ArrayBuffer(3) }] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  putBundle({ id: 7, my_role: "owner", can_read: true, revision: 3 } as Bundle);
  vi.mocked(listDocuments).mockReset().mockResolvedValue({ documents: [EXISTING], bundle_revision: 3, max_file_bytes: 1000 } as DocumentList);
  vi.mocked(findSameNumbers).mockReset().mockResolvedValue([{ file_name: FILE_NAME, document_id: 5 }]);
  vi.mocked(previewReplace).mockReset().mockResolvedValue({ mappings_kept: 1, recheck: 0, removed: 0, added: 0, mappings_removed: 0, paragraphs_renumbered: 0, doc_no_differs: null, is_mostly_different: false, recheck_paragraphs: [], removed_paragraphs: [], added_paragraphs: [] } as never);
  vi.mocked(replaceDocument).mockReset().mockResolvedValue({ document: REPLACED, bundle_revision: 4, mappings_kept: 1, recheck: 0 } as never);
  vi.mocked(uploadDocument).mockReset().mockRejectedValue(new ApiError(422, "refused"));
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(async () => {
  if (root !== null) await leave();
  host.remove();
  clearUploads();
  clearBundleStore();
});

describe("DocumentsBoard uploads", () => {
  it("asks about a same-number file on return, and Replace sends the bytes picked before leaving", async () => {
    await open();
    await drop(FILE_NAME);
    await leave();
    await settle();
    expect(readUploads(7).items).toHaveLength(1);

    await open();
    expect(find("documents-replace-file")?.textContent).toBe(FILE_NAME);
    expect(find("documents-replace-new")).not.toBeNull();
    await act(async () => find("documents-replace-confirm")?.click());
    await settle();
    expect(vi.mocked(replaceDocument).mock.calls).toEqual([[5, { bytes: expect.any(ArrayBuffer), fileName: FILE_NAME, revision: 3 }]]);
    expect([find("documents-replace"), readUploads(7).items.length, readBundleRevision(7)]).toEqual([null, 0, 4]);
    expect(uploadDocument).not.toHaveBeenCalled();
  });

  it("asks about the same-number file again after a row's own Replace took its window", async () => {
    await open();
    // 파일 고르기 창이 열린 사이에 올리기가 끝나 같은 번호를 묻는 창이 먼저 떴다
    await act(async () => find("documents-row-5-more")?.click());
    await act(async () => find("documents-row-5-replace")?.click());
    await drop(FILE_NAME);
    await settle();
    expect(find("documents-replace-new")).not.toBeNull();
    const input = find("documents-replace-input") as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [{ name: "SYNTHETIC_row.docx", size: 3, arrayBuffer: async () => new ArrayBuffer(3) }] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await settle();
    expect([find("documents-replace-file")?.textContent, find("documents-replace-new")]).toEqual(["SYNTHETIC_row.docx", null]);

    await act(async () => find("documents-replace-cancel")?.click());
    await settle();
    expect(find("documents-replace-file")?.textContent).toBe(FILE_NAME);
    expect(find("documents-replace-new")).not.toBeNull();
  });

  it("uploads the file as new without asking when the document is gone by then", async () => {
    await open();
    await drop(FILE_NAME);
    await leave();
    await settle();

    vi.mocked(listDocuments).mockResolvedValue({ documents: [], bundle_revision: 4, max_file_bytes: 1000 } as unknown as DocumentList);
    await open();
    await settle();
    expect(find("documents-replace")).toBeNull();
    expect(uploadDocument).toHaveBeenCalledTimes(1);
    expect(readUploads(7).items).toMatchObject([{ name: FILE_NAME, state: "sendError" }]);
  });
});
