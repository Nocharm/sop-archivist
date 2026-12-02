// SheetView - 서버 시트 모델을 그리기만 하는지(머리 칠은 head 칸에만, 잘린 안내, 잘린 B의 그림 자리, 띠·칩·고른 줄·확정 전 값·목차 접기).
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

import type { PreviewCell, PreviewRow, PreviewSheet } from "@/lib/api-sop";
import { LangProvider } from "@/lib/i18n";

import { SheetView, type SheetViewProps } from "./sheet-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom에는 ResizeObserver가 없다 - 옮기기의 크기 재기는 이 시험의 대상이 아니다(lib/sheet-pan.test.ts)
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const cell = (text: string, extra: Partial<PreviewCell> = {}): PreviewCell => ({ text, faint: false, italic: false, bold: false, head: false, numeric: false, indent: 0, strike: false, tone: null, ...extra });
const row = (kind: PreviewRow["kind"], wrap: boolean, cells: PreviewCell[], extra: Partial<PreviewRow> = {}): PreviewRow => ({ kind, wrap, cells, unit_id: null, meta: null, toc: false, deleted: false, unit_ids: [], ...extra });

function render(props: SheetViewProps): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  act(() => createRoot(host).render(createElement(LangProvider, null, createElement(SheetView, props))));
  return host;
}

const BASE: PreviewSheet = {
  name: "Restructuring", widths: [8, 20], freeze: "A3", filter_columns: 0, image_png: null, image_row: null, total_rows: 4, truncated: false, offset: 0,
  fit_widths: null, bands: [], column_keys: null,
  rows: [
    row("status", false, [cell("Status: In progress", { bold: true }), cell("")]),
    row("header", true, [cell("Row", { head: true }), cell("")]),
    row("group_start", true, [cell("1", { numeric: true }), cell("same", { faint: true })]),
    row("in_group", true, [cell("2", { numeric: true }), cell("same", { faint: true, italic: true })]),
  ],
};

// Restructuring 꼴 - SOP No. · Step No. · Simple Description · Doc No. · Step No. · Change summary. 상태 · 관계 묶음은 열이 아니라 줄의 meta다
const KEYS = ["sop_no", "step_no", "description", "doc_no", "to_step_no", "change"];
const meta = (status: string, groupId: string | null = null, isDraft = false) => ({ status, group_id: groupId, is_draft: isDraft });
const aRow = (no: string, unitId: number, extra: Partial<PreviewRow> = {}): PreviewRow =>
  row("group_start", true, [cell("OLD-1"), cell(`5.${no}`), cell(`text ${no}`), cell("SOP-A"), cell(`6.${no}`), cell("=")], { unit_id: unitId, meta: meta("confirmed"), ...extra });
const A_SHEET: PreviewSheet = {
  ...BASE, widths: [14, 16, 60, 16, 20, 26], fit_widths: [34, 108, 72, 186, 60, 92], column_keys: KEYS, total_rows: 7,
  bands: [{ label: "As-is", span: 3, tone: "asis" }, { label: "To-be", span: 3, tone: "tobe" }],
  rows: [
    row("status", false, [cell("Status: Assigning", { bold: true }), ...Array.from({ length: 5 }, () => cell(""))]),
    row("header", true, ["SOP No.", "Step No.", "Simple Description", "Doc No.", "Step No.", "Change summary"].map((text) => cell(text, { head: true }))),
    aRow("1", 1, { toc: true, meta: meta("deleted") }),
    aRow("2", 2, { toc: true, meta: meta("deleted") }),
    aRow("3", 3, { toc: true, meta: meta("deleted") }),
    aRow("4", 4, { meta: meta("confirmed", "G-01") }),
    aRow("5", 5, { meta: meta("ai_suggested", "G-01", true) }),
  ],
};

describe("SheetView", () => {
  it("draws the model's decisions without re-deriving them", () => {
    const host = render({ sheet: BASE });
    const tds = Array.from(host.querySelectorAll("td"));
    expect(tds.filter((td) => td.hasAttribute("data-head")).map((td) => td.textContent)).toEqual(["Row"]);
    const groupStart = host.querySelector('tr[data-row-kind="group_start"] td') as HTMLElement;
    expect(groupStart.style.borderTop).toContain("--sheet-line-medium");
    const inGroup = host.querySelector('tr[data-row-kind="in_group"] td') as HTMLElement;
    expect(inGroup.style.borderTop).toContain("--sheet-line-thin");
    expect(host.querySelector('tr[data-row-kind="in_group"] td:nth-child(2)')?.getAttribute("style")).toContain("italic");
    // 접지 않는 줄(상태 줄)은 Excel처럼 옆 빈 칸까지 넓혀 그린다 - 폭 맞춤에서는 그 안에서 감는다
    expect((host.querySelector('tr[data-row-kind="status"] td') as HTMLTableCellElement).colSpan).toBe(2);
  });

  it("keeps the frozen rows in the head table and the rest in the moving body", () => {
    const host = render({ sheet: BASE });
    expect(Array.from(host.querySelectorAll('[data-testid="export-preview-head"] tr')).map((tr) => tr.getAttribute("data-row-kind"))).toEqual(["status", "header"]);
    expect(Array.from(host.querySelectorAll('[data-testid="export-preview-body"] tr')).map((tr) => tr.getAttribute("data-row-number"))).toEqual(["3", "4"]);
  });

  it("indents a cell by the model's indent steps", () => {
    const rows = [row("group_start", true, [cell("○"), cell("child", { indent: 1 })]), row("in_group", true, [cell("•"), cell("plain")])];
    const host = render({ sheet: { ...BASE, rows, total_rows: rows.length, freeze: null } });
    const byText = (text: string) => Array.from(host.querySelectorAll("td")).find((td) => td.textContent === text) as HTMLElement;
    expect(byText("child").style.paddingLeft).toBe("14px");
    expect(byText("plain").style.paddingLeft).toBe("");
  });

  it("puts a flow image after the last carried row when the model's image row lies past a truncated sheet", () => {
    const host = render({ sheet: { ...BASE, image_png: "AAAA", image_row: 900, total_rows: 1000, truncated: true } });
    const image = host.querySelector('[data-testid="export-preview-image"]') as HTMLElement;
    expect(image.closest("tr")?.previousElementSibling?.getAttribute("data-row-number")).toBe("4");
    expect(host.querySelector('[data-testid="export-preview-truncated"]')?.textContent).toBe("Showing the first 4 of 1000 rows. The file has every row.");
  });

  it("sizes the columns from fit_widths and draws the model's bands over the head", () => {
    const host = render({ sheet: A_SHEET });
    const widths = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="export-preview-body"] col')).map((col) => col.style.width);
    expect(widths[0]).toBe("6.159%"); // 34 / 552
    const bands = Array.from(host.querySelectorAll<HTMLTableCellElement>(".sv-band"));
    expect(bands.map((band) => [band.textContent, band.colSpan, band.dataset.tone])).toEqual([["As-is", 3, "asis"], ["To-be", 3, "tobe"]]);
    const bodyCells = host.querySelectorAll<HTMLElement>('[data-testid="export-preview-body"] tr[data-row-number="6"] td');
    expect(bodyCells[4].dataset.band).toBe("tobe");
  });

  it("draws the status chip from the cell's tone, not from its text", () => {
    // Tracking 꼴 - Status 칸의 색은 모델이 실은 tone이다. "AI suggested" 글이어도 ok를 실었으면 ok
    const rows = [row("header", true, [cell("Row", { head: true }), cell("Status", { head: true })]), row("group_start", true, [cell("1", { numeric: true }), cell("AI suggested", { tone: "ok" })])];
    const host = render({ sheet: { ...BASE, name: "Tracking", freeze: "A2", column_keys: ["row", "status"], rows, total_rows: 2 } });
    const chips = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="export-preview-body"] .sv-chip'));
    expect(chips.map((chip) => [chip.textContent, chip.dataset.tone])).toEqual([["AI suggested", "ok"]]);
  });

  it("draws the row's status chip from its meta in the Change summary cell, and a not-yet-confirmed row's To-be cells dashed", () => {
    const host = render({ sheet: A_SHEET });
    const body = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="export-preview-body"] tr'));
    // 접힌 목차 줄 · 확정 줄 · AI 제안 줄 - 첫 시트에는 Status 열이 없어 칩이 Change summary 칸에 얹힌다
    expect(body.map((tr) => Array.from(tr.querySelectorAll<HTMLElement>(".sv-chip")).map((chip) => [chip.textContent, chip.dataset.tone]))).toEqual([[["Deleted", "del"]], [["Confirmed", "ok"]], [["AI suggested", "ai"]]]);
    expect(body.every((tr) => tr.querySelector(".sv-chip")?.closest("td") === tr.querySelector("td:nth-child(6)"))).toBe(true);
    // 확정 전 줄은 보낸 곳(Doc No. · Step No. · Change summary)만 점선 글이고 As-is는 그대로다
    expect(body.map((tr) => Array.from(tr.querySelectorAll(".sv-draft")).map((span) => span.textContent))).toEqual([[], [], ["SOP-A", "6.5", "="]]);
    expect(host.querySelector('[data-testid="export-preview-head"] .sv-chip')).toBeNull();
  });

  it("folds a run of contents rows into one row and opens it on click", () => {
    const host = render({ sheet: A_SHEET });
    const folded = host.querySelector<HTMLElement>('[data-testid="export-preview-toc-2"]');
    expect(folded?.dataset.toc).toBe("folded");
    expect(Array.from(folded?.querySelectorAll("td") ?? []).map((td) => td.textContent)).toEqual(["OLD-1", "5.1", "Contents · 3 lines ▸ click to expand", "SOP-A", "6.1", "=Deleted"]);
    expect(host.querySelectorAll('[data-testid="export-preview-body"] tr')).toHaveLength(3);

    act(() => folded?.click());
    const opened = host.querySelector<HTMLElement>('[data-testid="export-preview-toc-2"]');
    expect(opened?.dataset.toc).toBe("open");
    expect(opened?.querySelector("td:nth-child(3)")?.textContent).toBe("text 1 ▾ Collapse");
    expect(host.querySelectorAll('[data-testid="export-preview-body"] tr')).toHaveLength(5);

    act(() => opened?.click());
    expect(host.querySelector<HTMLElement>('[data-testid="export-preview-toc-2"]')?.dataset.toc).toBe("folded");
  });

  it("folds contents rows of a sheet without column keys into one line in the Text column", () => {
    const rows = [
      row("header", true, ["Section No.", "Text", "Lang"].map((text) => cell(text, { head: true }))),
      row("in_group", true, [cell(""), cell("목차 하나 ... 3"), cell("KO")], { unit_id: 1, toc: true, noise: "toc" }),
      row("in_group", true, [cell(""), cell("목차 둘 ... 4"), cell("KO")], { unit_id: 2, toc: true, noise: "toc" }),
      row("in_group", true, [cell("1."), cell("본문"), cell("KO")], { unit_id: 3 }),
    ];
    const host = render({ sheet: { ...BASE, widths: [12, 90, 6], freeze: "A2", rows, total_rows: 4 } });
    const folded = host.querySelector<HTMLElement>('[data-testid="export-preview-toc-1"]');
    expect(Array.from(folded?.querySelectorAll("td") ?? []).map((td) => td.textContent)).toEqual(["", "▸ Table of contents · 2 lines", "KO"]);
    expect(host.querySelectorAll('[data-testid="export-preview-body"] tr')).toHaveLength(2);
    act(() => folded?.click());
    expect(host.querySelector('[data-testid="export-preview-toc-1"] td:nth-child(2)')?.textContent).toContain("▾ Collapse");
  });

  it("names each folded run of automatically deleted rows", () => {
    const rows = [...A_SHEET.rows.slice(0, 2), aRow("1", 1, { toc: true, noise: "front" }), aRow("2", 2, { toc: true, noise: "front" }), aRow("3", 3, { toc: true, noise: "toc" }), aRow("4", 4, { toc: true, noise: "toc" })];
    const host = render({ sheet: { ...A_SHEET, rows, total_rows: 6 } });
    const labels = [2, 4].map((at) => host.querySelector<HTMLElement>(`[data-testid="export-preview-toc-${at}"] td:nth-child(3)`)?.textContent);
    expect(labels).toEqual(["Front matter · 2 lines ▸ click to expand", "Contents · 2 lines ▸ click to expand"]);
  });

  it("paints the picked unit and its group, and overlays the draft only on the picked row", () => {
    const host = render({ sheet: A_SHEET, selectedUnitId: 4, draft: { doc_no: "WI-9" } });
    const marks = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="export-preview-body"] tr')).map((tr) => tr.dataset.mark ?? null);
    expect(marks).toEqual([null, "picked", "group"]);
    const picked = host.querySelector('tr[data-mark="picked"]') as HTMLElement;
    expect(picked.querySelector(".sv-draft")?.textContent).toBe("WI-9");
    expect(picked.querySelector("td:nth-child(6) .sv-pending")?.textContent).toBe("Not confirmed yet");
    expect(picked.querySelectorAll(".sv-draft")).toHaveLength(1);
  });
});
