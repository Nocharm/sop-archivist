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

const PREVIEW: ExportPreview = {
  file_name: "BND-0004_Restructuring_20261204-0930.xlsx",
  remaining: 1,
  unresolved: [{ key: "unassignedGroups", count: 1, href: "/bundles/4/assign?group=9", notice: false }],
  sheets: [
    { name: "Restructuring", headers: ["SOP No."], rows: [{ cells: ["SOP-QA-0101"], meta: { group_id: 9, mapping_id: null, shared_cols: [] } }], total: 1, widths: [1], bands: [], column_keys: null },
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
    expect(find("export-unresolved-unassignedGroups")?.dataset.count).toBe("1");
    expect(find("export-download")).not.toBeNull();
    expect(find("export-restructuring-row-0")?.textContent).toContain("SOP-QA-0101");
  });
});
