// 내보내기 화면을 jsdom에 그려 본다 - 미리보기를 못 읽으면 빈 화면이 아니라 오류 줄과 다시 시도가 보인다, 읽으면 본문이 그려진다
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExportBoard } from "@/components/export/export-board";
import { ApiError } from "@/lib/api";
import type { ExportPreview } from "@/lib/api-export";
import { LangProvider } from "@/lib/i18n";

const api = vi.hoisted(() => ({ getExportPreview: vi.fn(), downloadExport: vi.fn() }));
vi.mock("@/lib/api-export", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-export")>()), ...api }));

const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("@/lib/nav-buffer", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/nav-buffer")>()), ...nav }));

const PREVIEW: ExportPreview = {
  file_name: "BND-0004_Restructuring_20261204-0930.xlsx",
  remaining: 3,
  unresolved: [
    { key: "unassignedGroups", count: 1, href: "/bundles/4/assign?paragraph=9", notice: false, paragraphs_truncated: false, paragraphs: [{ paragraph_id: 9, position: 0, label: "7.5", doc_no: "SOP-QA-0101", title: "Record the result." }] },
    { key: "changedNoJustification", count: 1, href: "/bundles/4/assign?paragraph=11", notice: false, paragraphs_truncated: false, paragraphs: [{ paragraph_id: 11, position: 1, label: "7.6", doc_no: "SOP-QA-0101", title: "Wipe the chamber." }] },
    { key: "failedDocuments", count: 1, href: "/bundles/4", notice: false, paragraphs_truncated: false, paragraphs: [] },
  ],
  sheets: [
    {
      name: "Restructuring",
      headers: ["SOP No.", "Change summary"],
      rows: [
        {
          cells: ["SOP-QA-0101", "Record itthe result."],
          meta: { paragraph_id: 9, mapping_id: null, shared_cols: [] },
          segments: { "1": [{ kind: "same", text: "Record " }, { kind: "del", text: "it" }, { kind: "add", text: "the result" }, { kind: "same", text: "." }] },
        },
      ],
      total: 1,
      widths: [1, 1],
      bands: [],
      column_keys: null,
    },
    { name: "Documents", headers: ["Side"], rows: [{ cells: ["As-is"], meta: null }], total: 1, widths: [1], bands: [], column_keys: null },
  ],
};

let host: HTMLDivElement;
let root: Root;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

async function mount() {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(ExportBoard, { bundleId: 4 })));
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  for (const mock of Object.values(api)) mock.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("ExportBoard", () => {
  it("shows an error line with retry when the preview cannot be read", async () => {
    api.getExportPreview.mockRejectedValue(new ApiError(404, "Not Found"));

    await mount();

    expect(find("export-load-error")?.textContent).not.toBe("");
    expect(find("export-load-retry")).not.toBeNull();
    expect(find("export-board")).toBeNull();
  });

  it("draws the remaining items, the download button and the first sheet", async () => {
    api.getExportPreview.mockResolvedValue(PREVIEW);

    await mount();

    expect(find("export-board")).not.toBeNull();
    expect(find("export-remaining-kind-unassignedGroups")?.dataset.count).toBe("1");
    expect(find("export-download")).not.toBeNull();
    expect(find("export-restructuring-row-0")?.textContent).toContain("SOP-QA-0101");
  });

  it("opens the To-be paragraph of a row without As-is from its document number, and no other row", async () => {
    const added = { cells: ["-", "WI-QA-0201"], meta: { paragraph_id: null, mapping_id: 5, tobe_paragraph_id: 77, shared_cols: [] } };
    const [first, ...rest] = PREVIEW.sheets;
    api.getExportPreview.mockResolvedValue({ ...PREVIEW, sheets: [{ ...first, rows: [...first.rows, added], total: 2 }, ...rest] });

    await mount();

    expect(find("export-restructuring-row-0")?.querySelector("button")).toBeNull();
    await act(async () => find("export-restructuring-row-1-open")?.click());
    expect(find("export-restructuring-row-1-open")?.textContent).toBe("WI-QA-0201");
    expect(nav.navigate.mock.calls).toEqual([["/bundles/4/assign?tobe=77"]]);
  });

  it("draws the Change summary pieces the server sent in their colours, without computing anything", async () => {
    api.getExportPreview.mockResolvedValue(PREVIEW);

    await mount();

    const cell = find("export-restructuring-row-0")?.querySelectorAll("td")[1];
    expect(cell?.hasAttribute("data-rich")).toBe(true);
    expect([...(cell?.querySelectorAll<HTMLElement>(".sv-seg") ?? [])].map((piece) => [piece.dataset.kind, piece.textContent])).toEqual([
      ["same", "Record "],
      ["del", "it"],
      ["add", "the result"],
      ["same", "."],
    ]);
    expect(find("export-restructuring-row-0")?.querySelectorAll("td")[0].hasAttribute("data-rich")).toBe(false);
  });

  it("draws one Tree row per group with the chip and the verb link, and plain items as a count with Go", async () => {
    api.getExportPreview.mockResolvedValue(PREVIEW);

    await mount();

    expect(find("export-remaining-hint")?.textContent).toContain("3");
    await act(async () => find("export-remaining-toggle")?.click());
    expect(find("export-remaining-row-9")?.classList.contains("tree-row")).toBe(true);
    expect(find("export-remaining-row-9-chip")).toBeNull(); // 미배정은 칩이 없다(D7)
    expect(find("export-remaining-go-9")?.textContent).toBe("Assign →");
    expect(find("export-remaining-row-11-chip")?.dataset.tone).toBe("noJustification");
    expect(find("export-remaining-go-11")?.textContent).toBe("Write the texts →");
    expect(find("export-remaining-kind-failedDocuments")?.tagName).toBe("BUTTON"); // 문단이 없는 항목은 카드가 가는 곳을 맡는다
    expect(find("export-legend")).not.toBeNull();
  });

  it("puts the headline and Download on the top line, a card per kind under it, and folds the list until asked (Q7)", async () => {
    api.getExportPreview.mockResolvedValue(PREVIEW);

    await mount();

    const top = find("export-top");
    expect(top?.contains(find("export-download"))).toBe(true);
    expect(top?.contains(find("export-remaining-kind-changedNoJustification"))).toBe(true);
    expect(find("export-remaining-kind-changedNoJustification")?.textContent).toBe("1No justificationWrite the texts →");
    await act(async () => find("export-remaining-kind-failedDocuments")?.click());
    expect(nav.navigate.mock.calls.at(-1)).toEqual(["/bundles/4"]);
    expect(find("export-remaining")).toBeNull();
    expect(find("export-remaining-toggle")?.getAttribute("aria-expanded")).toBe("false");

    await act(async () => find("export-remaining-toggle")?.click());

    expect(find("export-remaining")).not.toBeNull();
    expect(find("export-remaining-toggle")?.getAttribute("aria-expanded")).toBe("true");
  });
});
