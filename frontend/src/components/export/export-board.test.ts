// 내보내기 화면을 jsdom에 그려 본다 - 미리보기를 못 읽으면 빈 화면이 아니라 오류 줄과 다시 시도가 보인다, 읽으면 본문이 그려진다
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExportBoard } from "@/components/export/export-board";
import { dismissToast, listToasts } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import type { RowCard } from "@/lib/api-assign";
import type { ExportPreview } from "@/lib/api-export";
import { REVISION_CONFLICT } from "@/lib/command-queue";
import { LangProvider } from "@/lib/i18n";
import { makeCard } from "@/lib/paragraph-test-data";
import { clearTranslations } from "@/lib/translations";

const api = vi.hoisted(() => ({ getExportPreview: vi.fn(), getMissingPreview: vi.fn(), downloadExport: vi.fn() }));
vi.mock("@/lib/api-export", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-export")>()), ...api }));

const files = vi.hoisted(() => ({ saveBlob: vi.fn() }));
vi.mock("@/lib/save-file", () => files);

const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("@/lib/nav-buffer", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/nav-buffer")>()), ...nav }));

const store = vi.hoisted(() => ({ role: "owner" as "owner" | null }));
vi.mock("@/lib/bundle-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/bundle-store")>()), useBundle: () => ({ bundle: { my_role: store.role, output_lang: "en" }, error: null, reload: () => {} }) }));

const assign = vi.hoisted(() => ({ fillUnchanged: vi.fn(), getPickLists: vi.fn(), saveMappings: vi.fn(), getBundleMappings: vi.fn(), undoMappings: vi.fn(), suggestPicks: vi.fn(), translatePick: vi.fn(), listBundleJustifications: vi.fn(), getMappingCompare: vi.fn() }));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...assign }));

const ai = vi.hoisted(() => ({ getUserAiModels: vi.fn() }));
vi.mock("@/lib/api-ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-ai")>()), ...ai }));

const PREVIEW: ExportPreview = {
  revision: 7,
  row_layout: "one",
  fillable: { rows: 0, change_summary: 0, justification: 0 },
  missing: { change_summary: 0, justification: 0, locked_rows: 0 },
  steps: { total: 0, changes: [0, 0, 0, 0] },
  file_name: "Restructuring_20261204-0930_SYNTHETIC.xlsx",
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

const [FIRST, ...REST] = PREVIEW.sheets;
const textRow = (cardId: number, cells: string[], meta: { edit_cols?: number[]; fill_cols?: number[]; missing_cols?: number[] }) => ({ cells: ["7.1", ...cells], meta: { paragraph_id: cardId, mapping_id: cardId, card_id: cardId, edit_cols: [1, 2], shared_cols: [], ...meta } });
const TEXT_SHEET = { ...FIRST, headers: ["Step No.", "Change summary", "Justification"], column_keys: ["step_no", "change", "justification"] };
/** 쓸 칸 셋 - 카드 3은 둘 다, 카드 4는 글이 있고, 카드 5는 Change summary만 */
const WRITING: ExportPreview = {
  ...PREVIEW,
  missing: { change_summary: 2, justification: 1, locked_rows: 1 },
  sheets: [{ ...TEXT_SHEET, total: 3, rows: [textRow(3, ["", ""], { missing_cols: [1, 2] }), textRow(4, ["Kept.", "Kept."], {}), textRow(5, ["", "Kept."], { missing_cols: [1] })] }, ...REST],
};
const cell = (row: number, column: number) => find(`export-restructuring-row-${row}-cell-${column}`);
const openCell = (row: number, column: number) => act(async () => find(`export-restructuring-row-${row}-edit-${column}`)?.click());
const readInput = () => find("sheet-cell-input") as HTMLTextAreaElement;
async function type(text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(readInput(), text);
    readInput().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const press = (key: string, options: KeyboardEventInit = {}) => act(async () => void readInput().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options })));

let host: HTMLDivElement;
let root: Root;
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

/** 저장 줄은 묶음마다 화면 밖에 남는다(lib/export-undo.ts) - 되돌리기 시험은 묶음을 따로 쓴다 */
async function mount(bundleId = 4) {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(ExportBoard, { bundleId })));
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  for (const mock of [...Object.values(api), ...Object.values(assign), ...Object.values(ai)]) mock.mockReset();
  ai.getUserAiModels.mockResolvedValue({ enabled: false, models: [], features: {} });
  store.role = "owner";
  Element.prototype.scrollIntoView = vi.fn(); // jsdom에 없다
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  clearTranslations();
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

  it("lets only members write in the table, and Fill shows what goes in before it saves", async () => {
    const rows = [textRow(3, ["", "Kept."], { fill_cols: [1] }), textRow(4, ["", ""], { edit_cols: [2] })];
    api.getExportPreview.mockResolvedValue({ ...PREVIEW, fillable: { rows: 3, change_summary: 3, justification: 1 }, sheets: [{ ...TEXT_SHEET, rows, total: 2 }, ...REST] });
    assign.getPickLists.mockResolvedValue({ justification: [], change_summary: [] });
    assign.fillUnchanged.mockResolvedValue({ revision: 8 });
    store.role = null;
    await mount();
    expect(find("export-fill")).toBeNull();
    expect(cell(0, 1)).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(host);
    store.role = "owner";
    await mount();

    // 단추 셋(Pick list · 쓰기 · 비교)은 글이 있어도 같다, Deleted 행의 Change summary는 없다
    expect([0, 1].map((row) => [1, 2].map((column) => cell(row, column)?.querySelectorAll("button").length ?? null))).toEqual([[3, 3], [null, 3]]);
    await act(async () => cell(0, 1)?.click());
    expect(find("sheet-cell-input")).toBeNull(); // 칸을 누르는 것은 표 옮기기다 - 단추로만 연다
    await act(async () => find("export-fill")?.click());
    expect([0, 1].map((row) => find(`export-restructuring-row-${row}`)?.dataset.target)).toEqual(["", undefined]);
    expect([...host.querySelectorAll("td[data-fill]")].map((item) => item.textContent)).toEqual(["N/A"]);
    expect(assign.fillUnchanged).not.toHaveBeenCalled(); // 넣기를 눌러야 저장한다
    expect(find("export-fill-save")?.textContent).toBe("Fill 3 rows");
    await act(async () => find("export-fill-save")?.click());

    expect(assign.fillUnchanged.mock.calls).toEqual([[4, { revision: 7, change_summary: "N/A", justification: "N/A" }]]);
    expect(find("export-fill-bar")).toBeNull();
  });

  it("takes a fill back with the Undo above the table or Ctrl+Z, naming that save", async () => {
    api.getExportPreview.mockResolvedValue({ ...PREVIEW, fillable: { rows: 1, change_summary: 1, justification: 1 }, sheets: [{ ...TEXT_SHEET, rows: [textRow(3, ["", ""], { fill_cols: [1, 2] })], total: 1 }, ...REST] });
    assign.getPickLists.mockResolvedValue({ justification: [], change_summary: [] });
    assign.fillUnchanged.mockResolvedValueOnce({ revision: 8, event_id: 51 }).mockResolvedValueOnce({ revision: 10, event_id: 53 });
    assign.undoMappings.mockResolvedValue({ revision: 9 });
    await mount(5);
    const undo = () => find("export-undo") as HTMLButtonElement;
    const fill = async () => {
      await act(async () => find("export-fill")?.click());
      await act(async () => find("export-fill-save")?.click());
    };
    expect(undo().disabled).toBe(true);
    await fill();
    await act(async () => undo().click());
    expect(undo().disabled).toBe(true);
    await fill();
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true })));
    expect(assign.undoMappings.mock.calls).toEqual([[5, 8, 51], [5, 10, 53]]);
  });

  it("sends undo after the save still on its way, one at a time, and never the one before a refused save", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    let accept: (write: { revision: number; event_id: number }) => void = () => {};
    assign.saveMappings.mockReset();
    assign.undoMappings.mockReset();
    assign.saveMappings
      .mockResolvedValueOnce({ revision: 8, event_id: 61 })
      .mockImplementationOnce(() => new Promise((resolve) => { accept = resolve; }))
      .mockRejectedValueOnce(new ApiError(422, "refused"));
    assign.undoMappings.mockResolvedValueOnce({ revision: 10 }).mockResolvedValueOnce({ revision: 11 });
    await mount(6);
    const undoKey = () => press("z", { code: "KeyZ", ctrlKey: true });

    await openCell(0, 1);
    await type("First.");
    await press("Enter");
    await type("Second.");
    await undoKey(); // 쓰던 칸에서는 그 칸의 글만 - 저장을 되돌리지 않는다
    expect(assign.undoMappings).not.toHaveBeenCalled();
    await press("Enter"); // 저장이 가는 중
    await undoKey();
    expect(assign.undoMappings).not.toHaveBeenCalled();
    await act(async () => accept({ revision: 9, event_id: 62 }));
    expect(assign.undoMappings.mock.calls).toEqual([[6, 9, 62]]);

    await type("Refused.");
    await press("Enter");
    await act(async () => { await Promise.resolve(); });
    expect((find("export-undo") as HTMLButtonElement).disabled).toBe(false); // 첫 저장은 남아 있다
    await act(async () => find("export-undo")?.click());
    expect(assign.undoMappings.mock.calls).toEqual([[6, 9, 62], [6, 10, 61]]);
    expect((find("export-undo") as HTMLButtonElement).disabled).toBe(true);
  });

  it("reads the table again and says so once when the Excel is newer than the table on screen", async () => {
    api.getExportPreview.mockResolvedValueOnce(WRITING).mockResolvedValue({ ...WRITING, row_layout: "each" });
    api.downloadExport.mockResolvedValue({ blob: new Blob(["x"]), fileName: "a.xlsx", basis: { revision: 7, row_layout: "each" } }); // 행 묶기는 revision을 올리지 않는다
    for (const toast of listToasts()) dismissToast(toast.id);
    await mount(30);
    const readNotices = () => listToasts().filter((toast) => toast.tone === "info" && !toast.leaving).map((toast) => toast.text);

    await act(async () => find("export-download")?.click());

    expect(files.saveBlob.mock.calls.at(-1)?.[1]).toBe("a.xlsx");
    expect(find("export-layout-each")?.getAttribute("aria-pressed")).toBe("true");
    expect(readNotices()).toEqual(["The table had changed - reloaded to match the Excel"]);

    for (const toast of listToasts()) dismissToast(toast.id);
    await act(async () => find("export-download")?.click()); // 이제 같다
    expect(api.getExportPreview).toHaveBeenCalledTimes(2);
    expect(readNotices()).toEqual([]);
  });

  it("waits for the save of the cell just left before it downloads, and does not call that save a change in the table", async () => {
    api.getExportPreview.mockResolvedValueOnce(WRITING).mockReturnValue(new Promise(() => {}));
    let accept: (write: { revision: number; event_id: number }) => void = () => {};
    assign.saveMappings.mockReturnValue(new Promise((resolve) => { accept = resolve; }));
    let send: (file: unknown) => void = () => {};
    api.downloadExport.mockReturnValue(new Promise((resolve) => { send = resolve; }));
    for (const toast of listToasts()) dismissToast(toast.id);
    await mount(31);
    await openCell(0, 1);
    await type("Last words.");
    await act(async () => readInput().blur());

    await act(async () => find("export-download")?.click());
    expect(api.downloadExport).not.toHaveBeenCalled();
    await act(async () => accept({ revision: 8, event_id: 81 }));

    expect(api.downloadExport).toHaveBeenCalledTimes(1);
    await act(async () => send({ blob: new Blob(["x"]), fileName: "a.xlsx", basis: { revision: 8, row_layout: "one" } }));

    expect(files.saveBlob).toHaveBeenCalled();
    expect(listToasts().filter((toast) => toast.tone === "info" && !toast.leaving)).toEqual([]);
  });

  it("goes to the cell below with Enter, written or not, and closes after the last row", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    assign.saveMappings.mockResolvedValue({ revision: 8 });
    await mount(23);

    await openCell(0, 1);
    expect(find("sheet-cell-todo")?.dataset.off).toBeUndefined(); // 써야 하는 빈 칸
    await type("Reworded.");
    expect(find("sheet-cell-todo")?.dataset.off).toBe("");
    expect(find("sheet-cell-next")?.getAttribute("aria-label")).toBe("Save and go to the cell below (Enter)");
    await press("Enter");
    expect(cell(1, 1)?.contains(readInput())).toBe(true);
    expect(readInput().value).toBe("Kept.");
    expect(find("sheet-cell-todo")).toBeNull();
    await press("Enter");
    expect(cell(2, 1)?.contains(readInput())).toBe(true);
    await press("Enter");

    expect(find("sheet-cell-input")).toBeNull();
    expect(find("export-restructuring-row-2")?.dataset.here).toBe("");
    expect(assign.saveMappings).toHaveBeenCalledTimes(1); // 고치지 않은 칸은 저장하지 않는다
  });

  it("with Empty only, writes down one column with Enter, then the next column, showing each text at once", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    assign.saveMappings.mockResolvedValueOnce({ revision: 8 }).mockResolvedValueOnce({ revision: 9 });
    await mount(7);

    await act(async () => find("export-missing-only")?.click());
    await openCell(0, 1);
    expect(find("sheet-cell-next")?.getAttribute("aria-label")).toBe("Save and go to the next empty cell (Enter)");
    await type("Reworded.");
    await press("Enter", { isComposing: true }); // 한글을 맞추는 Enter는 넘어가지 않는다
    expect(assign.saveMappings).not.toHaveBeenCalled();
    await press("Enter");
    expect(cell(0, 1)?.textContent).toContain("Reworded.");
    expect(cell(1, 1)?.contains(readInput())).toBe(true); // 글이 다 있는 행은 빠져 있다
    expect(find("export-missing-only")?.textContent).toBe("Empty only2");
    await press("Enter"); // 비운 채면 건너뛴다
    expect(cell(0, 2)?.contains(readInput())).toBe(true);
    await type("New rule.");
    await press("Enter");

    expect(find("sheet-cell-input")).toBeNull();
    expect(find("export-restructuring-row-0")?.dataset.here).toBe(""); // 다 쓰고도 마지막 자리가 남는다
    expect(assign.saveMappings.mock.calls).toEqual([
      [7, { revision: 7, ops: [{ op: "edit_row", mapping_id: 3, change_summary: { source: "manual", text: "Reworded." } }] }],
      [7, { revision: 8, ops: [{ op: "edit_row", mapping_id: 3, justification_extra: "New rule." }] }],
    ]);
  });

  it("previews a Step level on the pill, saves it once and shows it before the table is read again", async () => {
    const levels = ["A (Chapter 2, 2.1)", "2.1", "Chapter 2"];
    const row = (cardId: number, texts: string[], rules: number[]) => ({
      cells: ["7.1", texts[0], ""],
      meta: { paragraph_id: cardId, mapping_id: cardId, card_id: cardId, edit_cols: [2], shared_cols: [], groups: [{ docs: [{ document_id: 5, doc_no: "SOP-1", title: "Cleaning", paragraph_ids: [cardId] }], steps: [{ text: texts[0], paragraph_ids: [cardId], places: [{ card_id: cardId, document_id: 5, levels: texts, level: 0, rules }] }] }] },
    });
    const steps = { ...FIRST, headers: ["Step No.", "Step No.", "Justification"], column_keys: ["step_no", "to_step_no", "justification"], widths: [1, 1, 1], total: 3, rows: [row(3, levels, [0, 1, 1, 2]), row(4, levels, [0, 1, 1, 2]), row(5, ["7"], [0, 0, 0, 0])] };
    api.getExportPreview.mockResolvedValue({ ...PREVIEW, sheets: [steps, ...REST] });
    assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 91 });
    await mount(9);
    const at = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    const pill = (index: number) => at(`step-pill-${index}:0:0`);

    await act(async () => pill(2)?.click());
    expect(at("step-window")).toBeNull(); // 윗 단계가 없다
    await act(async () => pill(0)?.click());
    expect(pill(0)?.dataset.picked).toBe("");
    await act(async () => at("step-window-level-1")?.focus());
    expect([pill(0)?.textContent, pill(0)?.dataset.preview, pill(1)?.textContent]).toEqual(["2.1", "on", levels[0]]);
    await act(async () => pill(1)?.click()); // 창은 그대로 두고 다른 필로
    expect([pill(0)?.dataset.picked, pill(1)?.dataset.picked]).toEqual([undefined, ""]);
    await act(async () => at("step-window-level-1")?.click());
    expect(at("step-window")).toBeNull();
    expect(assign.saveMappings.mock.calls).toEqual([[9, { revision: 7, ops: [{ op: "step_level", mapping_ids: [4], level: 1 }] }]]);
    expect([pill(0)?.textContent, pill(1)?.textContent]).toEqual([levels[0], "2.1"]);

    await act(async () => at("export-restructuring-step-head")?.click());
    expect(at("step-window-rule-number")?.textContent).toContain("Stays2.1+1");
    expect((at("step-window-rule-full") as HTMLButtonElement).disabled).toBe(false); // 방금 줄인 필을 되돌린다
    await act(async () => at("step-window-rule-top")?.click());
    expect(assign.saveMappings.mock.calls[1]).toEqual([9, { revision: 8, ops: [{ op: "step_level", mapping_ids: [3, 4], level: 2 }] }]);

    // 글을 쓴 적이 없어도 빈 칸의 Ctrl+Z가 이 표에서 한 마지막 저장을 되돌린다
    assign.undoMappings.mockResolvedValue({ revision: 9 });
    await openCell(0, 2);
    await press("z", { code: "KeyZ", ctrlKey: true });
    expect(assign.undoMappings.mock.calls).toEqual([[9, 8, 91]]);
    expect(find("sheet-cell-input")).not.toBeNull();
  });

  it("keeps the typed text when the save is refused, and never writes over what someone else just wrote there", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    const conflict = Object.assign(new ApiError(409, "conflict"), { rule: { code: REVISION_CONFLICT } });
    assign.saveMappings.mockRejectedValue(conflict);
    assign.getBundleMappings.mockResolvedValue({ revision: 12, paragraphs: [{ cards: [{ id: 3, change_summary: { text: "Theirs.", source: "manual", lang: "en" }, justification: "" }] }] });
    await mount();

    await openCell(0, 1);
    await type("Mine.");
    await act(async () => readInput().blur());
    await act(async () => { await Promise.resolve(); });

    expect(assign.saveMappings).toHaveBeenCalledTimes(1);
    expect(readInput().value).toBe("Mine.");
    await press("Escape");
    expect(find("sheet-cell-input")).toBeNull();
    expect(cell(0, 1)?.textContent).not.toContain("Mine.");
  });

  describe("a save refused after Enter moved on", () => {
    const REFUSED = Object.assign(new ApiError(409, "conflict"), { rule: { code: REVISION_CONFLICT } });
    const [writing, ...others] = WRITING.sheets;
    const THEIRS: ExportPreview = { ...WRITING, revision: 12, sheets: [{ ...writing, rows: [textRow(3, ["Theirs.", ""], { missing_cols: [2] }), ...writing.rows.slice(1)] }, ...others] };
    const makeTheirs = (text: string) => makeCard(3, { change_summary: { text, source: "manual", lang: "en", stale: false, segments: null, style: "", by: "", at: null } });
    /** 카드 3의 칸에 쓰고 Enter - 그사이 남이 그 칸을 바꿔 거절되고, 표는 남의 글로 다시 온다 */
    async function refuse(bundleId: number, cards: unknown[] = [makeTheirs("Theirs.")], reloaded: ExportPreview = THEIRS) {
      for (const toast of listToasts()) dismissToast(toast.id);
      api.getExportPreview.mockResolvedValueOnce(WRITING).mockResolvedValue(reloaded);
      assign.saveMappings.mockRejectedValueOnce(REFUSED).mockResolvedValue({ revision: 13, event_id: 95 });
      assign.getBundleMappings.mockResolvedValue({ revision: 12, paragraphs: [{ cards }] });
      assign.getPickLists.mockResolvedValue({ justification: [], change_summary: [] });
      assign.getMappingCompare.mockResolvedValue({ missing: [], summary: [], places: [] });
      assign.listBundleJustifications.mockResolvedValue({ items: [] });
      await mount(bundleId);
      await openCell(0, 1);
      await type("Mine.");
      await press("Enter");
      await act(async () => { await Promise.resolve(); });
    }
    const readToasts = () => listToasts().filter((toast) => !toast.leaving);

    it("leaves my text as a mark in that cell, the cursor where it is, and saves it over theirs only when asked", async () => {
      await refuse(40);
      expect(cell(1, 1)?.contains(readInput())).toBe(true); // 다음 칸은 그대로
      expect(cell(0, 1)?.textContent).toContain("Theirs.");
      expect(cell(0, 1)?.contains(find("sheet-cell-mine"))).toBe(true);
      expect(find("sheet-cell-mine-card")).toBeNull(); // 다른 칸을 쓰는 동안에는 펼치지 않는다
      expect(readToasts().map((toast) => toast.text)).toEqual(["Someone else changed this first - your text is not saved, but kept"]);

      await press("Escape");
      expect(find("sheet-cell-mine-card")?.textContent).toContain("Mine.");
      await act(async () => find("sheet-cell-mine-save")?.click());

      expect(assign.saveMappings.mock.calls.at(-1)).toEqual([40, { revision: 12, ops: [{ op: "edit_row", mapping_id: 3, change_summary: { source: "manual", text: "Mine." } }] }]);
      expect(find("sheet-cell-mine")).toBeNull();
    });

    it("Discard takes the mark away without saving", async () => {
      await refuse(41);
      await act(async () => find("sheet-cell-mine")?.click());
      await act(async () => find("sheet-cell-mine-discard")?.click());

      expect(find("sheet-cell-mine")).toBeNull();
      expect(assign.saveMappings).toHaveBeenCalledTimes(1);
      await press("Escape");
      await openCell(0, 1);
      expect(readInput().value).toBe("Theirs.");
    });

    it("carries my text into the window, keeps it there when that save is refused too, and clears the mark once the window saves", async () => {
      await refuse(44);
      await press("Escape");
      await act(async () => find("export-restructuring-row-0-window-1")?.click());
      await act(async () => { await Promise.resolve(); });
      const at = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      const summary = () => at("assign-edit-change_summary") as HTMLTextAreaElement;
      expect(summary().value).toBe("Mine.");

      for (const toast of listToasts()) dismissToast(toast.id);
      assign.saveMappings.mockRejectedValueOnce(REFUSED);
      assign.getBundleMappings.mockResolvedValue({ revision: 14, paragraphs: [{ cards: [makeTheirs("Theirs again.")] }] });
      await act(async () => at("assign-edit-save")?.click());
      expect(summary().value).toBe("Mine.");
      expect(readToasts().map((toast) => toast.text)).toEqual(["Someone else changed this first - your text is not saved, but kept"]);
      expect(find("sheet-cell-mine")).not.toBeNull();

      await act(async () => at("assign-edit-save")?.click());
      expect(summary()).toBeNull();
      expect(find("sheet-cell-mine")).toBeNull();
    });

    it("says so when the text carried from a cell into the window meets a newer one, and opens on Separate texts when the To-be now differ", async () => {
      for (const toast of listToasts()) dismissToast(toast.id);
      assign.getPickLists.mockResolvedValue({ justification: [], change_summary: [] });
      assign.getMappingCompare.mockResolvedValue({ missing: [], summary: [], places: [] });
      assign.listBundleJustifications.mockResolvedValue({ items: [] });
      const at = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      const carry = async (bundleId: number, row: (typeof writing.rows)[number], cards: unknown[]) => {
        api.getExportPreview.mockResolvedValue({ ...WRITING, sheets: [{ ...writing, rows: [row, ...writing.rows.slice(1)] }, ...others] });
        assign.getBundleMappings.mockResolvedValue({ revision: 12, paragraphs: [{ cards }] });
        await mount(bundleId);
        await openCell(0, 1);
        await type("Mine.");
        await act(async () => find("sheet-cell-editor-window")?.click());
        await vi.waitFor(() => expect(at("assign-edit-save")).not.toBeNull());
      };
      const [row] = writing.rows;

      await carry(46, row, [makeTheirs("Theirs.")]);
      expect((at("assign-edit-change_summary") as HTMLTextAreaElement).value).toBe("Mine.");
      expect(readToasts().map((toast) => toast.text)).toEqual(["Someone else changed this first - your text is not saved, but kept"]);
      await act(async () => root.unmount());

      root = createRoot(host);
      await carry(47, { ...row, meta: { ...row.meta!, card_ids: [3, 4] } }, [makeTheirs("Theirs."), { ...makeTheirs("Other."), id: 4 }]);
      expect(["3", "4"].map((id) => (at(`assign-edit-change_summary-${id}`) as HTMLTextAreaElement | null)?.value)).toEqual(["Theirs.", "Other."]);
    });

    it("hands my text to a Copy button when the row itself is gone, without saying it was kept", async () => {
      await refuse(42, [], { ...THEIRS, sheets: [{ ...writing, rows: writing.rows.slice(1), total: 2 }, ...others] });

      expect(find("sheet-cell-mine")).toBeNull();
      const [toast] = readToasts();
      expect([toast.text, toast.action?.label]).toEqual(["This row changed in the meantime - the table is reloaded.", "Copy"]);
      const writeText = vi.fn(async () => undefined);
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      toast.action?.run();
      vi.unstubAllGlobals();
      expect(writeText.mock.calls).toEqual([["Mine."]]);
    });

    it("draws the mark once when one card is split over two rows", async () => {
      await refuse(43, undefined, { ...THEIRS, sheets: [{ ...writing, rows: [THEIRS.sheets[0].rows[0], THEIRS.sheets[0].rows[0], ...writing.rows.slice(1)], total: 4 }, ...others] });

      expect(host.querySelectorAll('[data-testid="sheet-cell-mine"]')).toHaveLength(1);
      expect(cell(0, 1)?.contains(find("sheet-cell-mine"))).toBe(true);
    });
  });

  it("sends a fill again after a 409 without asking whose text it is - the server writes only what is still blank - and offers no Undo when nothing was written", async () => {
    const wrote = makeCard(3, { justification: "New form.", change_summary: { text: "Moved.", segments: null, source: "manual", style: "", lang: "en", stale: false, by: "qa.member", at: null } });
    const serve = (blank: RowCard, revision: number) => ({ revision, paragraphs: [{ cards: [{ ...wrote, justification: "" }, blank] }] });
    const row = textRow(3, ["Moved.", ""], {});
    api.getExportPreview.mockResolvedValue({ ...PREVIEW, sheets: [{ ...TEXT_SHEET, total: 1, rows: [{ ...row, meta: { ...row.meta, card_ids: [3, 4] }, over_limit: [1] }] }, ...REST] });
    assign.getPickLists.mockResolvedValue({ justification: [], change_summary: [] });
    assign.listBundleJustifications.mockResolvedValue({ items: [], revision: 7 });
    assign.getMappingCompare.mockResolvedValue({ missing: [], summary: [], places: [] });
    const conflict = Object.assign(new ApiError(409, "conflict"), { rule: { code: REVISION_CONFLICT } });
    const blank = makeCard(4, { row_id: 3 });
    const save = async (now: RowCard) => {
      assign.saveMappings.mockReset();
      assign.saveMappings.mockRejectedValueOnce(conflict).mockResolvedValueOnce(now === blank ? { revision: 13, event_id: 81 } : { revision: 13, changed: false, event_id: null });
      for (const toast of listToasts()) dismissToast(toast.id);
      assign.getBundleMappings.mockReset();
      assign.getBundleMappings.mockResolvedValueOnce(serve(blank, 7)).mockResolvedValue(serve(now, 12));
      await openCell(0, 1);
      await vi.waitFor(() => expect(document.querySelector('[data-testid="assign-edit-save"]')).not.toBeNull());
      await act(async () => document.querySelector<HTMLElement>('[data-testid="assign-edit-save"]')?.click());
      await vi.waitFor(() => expect(assign.getBundleMappings.mock.calls.length).toBeGreaterThan(1));
      await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
      const [toast] = listToasts().filter((item) => !item.leaving);
      return { sent: assign.saveMappings.mock.calls.map(([, body]) => [body.revision, body.ops.map((op: { mapping_id: number; only_blank?: true }) => [op.mapping_id, op.only_blank])]), toast: [toast.text, toast.action?.label] };
    };
    await mount(51);

    expect(await save(blank)).toEqual({ sent: [[7, [[4, true]]], [12, [[4, true]]]], toast: ["Saved", "Undo"] });
    expect(await save(makeCard(4, { row_id: 3, change_summary: { ...wrote.change_summary!, text: "Theirs." } }))).toEqual({ sent: [[13, [[4, true]]], [12, [[4, true]]]], toast: ["Saved", undefined] });
  });

  describe("the window of a row sent to two To-be", () => {
    const CONFLICT = Object.assign(new ApiError(409, "conflict"), { rule: { code: REVISION_CONFLICT } });
    const at = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    const area = (testId: string) => at(testId) as HTMLTextAreaElement;
    const tap = (testId: string) => act(async () => { at(testId)?.click(); await new Promise((done) => setTimeout(done, 0)); });
    const typeIn = (testId: string, text: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area(testId), text);
        area(testId).dispatchEvent(new Event("input", { bubbles: true }));
      });
    const note = (text: string) => ({ text, segments: null, source: "manual", style: "", lang: "en", stale: false, by: "", at: null }) as const;
    const cardsOf = (justifications: string[], summaries: string[] = ["", ""]) =>
      [3, 4].map((id, at) => makeCard(id, { row_id: 3, justification: justifications[at], no_justification: justifications[at] === "", change_summary: summaries[at] === "" ? null : note(summaries[at]) }));
    const serve = (revision: number, cards: RowCard[]) => assign.getBundleMappings.mockResolvedValue({ revision, paragraphs: [{ cards }] });
    const show = (revision: number, cells: string[], mixed_cols: number[] = []): ExportPreview => {
      const row = textRow(3, cells, {});
      return { ...PREVIEW, revision, sheets: [{ ...TEXT_SHEET, total: 1, rows: [{ ...row, meta: { ...row.meta, card_ids: [3, 4], mixed_cols } }] }, ...REST] };
    };
    const sentOps = () => assign.saveMappings.mock.calls.map(([, body]) => body.ops);
    const openWindow = (column: number) => tap(`export-restructuring-row-0-window-${column}`);
    beforeEach(() => {
      assign.getPickLists.mockResolvedValue({ justification: [], change_summary: [] });
      assign.listBundleJustifications.mockResolvedValue({ items: [], revision: 7 });
      assign.getMappingCompare.mockResolvedValue({ missing: [], summary: [], places: [] });
      for (const toast of listToasts()) dismissToast(toast.id);
    });
    /** 표의 Justification 칸에 쓴 글이 거절되고 표가 다시 온다 */
    async function refuseMine(bundleId: number, cards: RowCard[], reloaded: ExportPreview) {
      api.getExportPreview.mockResolvedValueOnce(show(7, ["", ""])).mockResolvedValue(reloaded);
      assign.saveMappings.mockRejectedValueOnce(CONFLICT).mockResolvedValue({ revision: 13, event_id: 95 });
      serve(12, cards);
      await mount(bundleId);
      await openCell(0, 2);
      await type("Mine.");
      await press("Tab", { shiftKey: true }); // 옆 칸에 있는 동안 거절된다
      await act(async () => { await Promise.resolve(); });
      await press("Escape");
      expect(find("sheet-cell-mine")).not.toBeNull();
    }

    it("keeps my text of the other field when the save only fills that field", async () => {
      const cards = cardsOf(["New form.", ""]);
      await refuseMine(60, cards, show(12, ["", "New form."]));

      await openWindow(1);
      expect(area("assign-edit-justification").value).toBe("New form.");
      await typeIn("assign-edit-change_summary", "Moved.");
      await tap("assign-edit-save");

      expect(sentOps().at(-1)).toEqual([
        { op: "edit_row", mapping_id: 3, also_ids: [4], change_summary: { source: "manual", text: "Moved." } },
        { op: "edit_row", mapping_id: 4, only_blank: true, justification_extra: "New form." },
      ]);
      expect(at("assign-edit-texts")).toBeNull();
      expect(find("sheet-cell-mine")).not.toBeNull();
    });

    it("opens my text beside the different texts, not over them, and forgets it only once it is saved", async () => {
      await refuseMine(61, cardsOf(["A", "B"]), show(12, ["", "A\nB"], [2]));
      const each = () => [3, 4].map((id) => area(`assign-edit-justification-${id}`).value);

      await tap("sheet-cell-mine-save");
      expect(at("assign-edit-mode-each")?.getAttribute("aria-pressed")).toBe("true");
      expect(each()).toEqual(["A", "B"]);
      await tap("assign-edit-mode-one");
      expect(area("assign-edit-justification").value).toBe("Mine.");
      await tap("assign-edit-mode-each");
      expect(each()).toEqual(["A", "B"]);
      await typeIn("assign-edit-justification-3", "C");
      await tap("assign-edit-save");
      expect(sentOps().at(-1)).toEqual([{ op: "edit_row", mapping_id: 3, justification_extra: "C" }]);
      expect(find("sheet-cell-mine")).not.toBeNull();

      await openWindow(2);
      await tap("assign-edit-mode-one");
      await tap("assign-edit-save");
      expect(sentOps().at(-1)).toEqual([{ op: "edit_row", mapping_id: 3, also_ids: [4], justification_extra: "Mine." }]);
      expect(find("sheet-cell-mine")).toBeNull();
    });

    it("refuses a separate text when that To-be's text was changed meanwhile, and sends it again when only the other's was", async () => {
      api.getExportPreview.mockResolvedValue(show(7, ["", "A\nB"], [2]));
      serve(7, cardsOf(["A", "B"]));
      await mount(62);
      const save = async (now: RowCard[]) => {
        await openWindow(2);
        await typeIn("assign-edit-justification-3", "Mine.");
        assign.saveMappings.mockReset();
        assign.saveMappings.mockRejectedValueOnce(CONFLICT).mockResolvedValue({ revision: 13, event_id: 96 });
        serve(12, now);
        await tap("assign-edit-save");
        return assign.saveMappings.mock.calls.length;
      };

      expect(await save(cardsOf(["Theirs.", "B"]))).toBe(1);
      expect(area("assign-edit-justification-3").value).toBe("Mine.");
      await tap("assign-edit-cancel");
      await tap("discard-text-confirm");
      serve(7, cardsOf(["A", "B"]));
      expect(await save(cardsOf(["A", "Theirs."]))).toBe(2);
    });

    it("after a refused save takes in the texts I did not touch, so Save again sends only mine", async () => {
      api.getExportPreview.mockResolvedValue(show(7, ["Moved.", "New form."]));
      serve(7, cardsOf(["New form.", "New form."], ["Moved.", "Moved."]));
      assign.saveMappings.mockRejectedValueOnce(CONFLICT).mockResolvedValue({ revision: 13, event_id: 97 });
      await mount(63);
      await openWindow(1);
      await typeIn("assign-edit-change_summary", "Mine.");
      serve(12, cardsOf(["New form.", "Theirs."], ["Reworded.", "Moved."]));
      await tap("assign-edit-save");

      expect([3, 4].map((id) => [area(`assign-edit-change_summary-${id}`).value, area(`assign-edit-justification-${id}`).value])).toEqual([["Mine.", "New form."], ["Mine.", "Theirs."]]);
      expect(document.activeElement).toBe(area("assign-edit-change_summary-3")); // 쓰던 칸이 사라져도 Ctrl+Enter가 이어진다
      await tap("assign-edit-save");
      expect(sentOps().at(-1)).toEqual([3, 4].map((id) => ({ op: "edit_row", mapping_id: id, change_summary: { source: "manual", text: "Mine." } })));
    });

    describe("a cell split by To-be", () => {
      const NAMES = ["SOP-1", "WI-2"];
      /** 두 To-be의 Justification이 다르다 - 칸 글은 Excel 글(괄호까지), 쓴 글은 places */
      const showSplit = (revision: number, texts: string[], summary = ""): ExportPreview => {
        const excel = texts.flatMap((text, at) => (text === "" ? [] : [`${text} (${NAMES[at]})`])).join("\n");
        const base = show(revision, [summary, excel], [2]);
        const [sheet, ...others] = base.sheets;
        const groups = NAMES.map((doc_no, at) => ({ docs: [{ document_id: at + 1, doc_no, title: "", paragraph_ids: [at + 31] }], steps: [{ text: "6.1", paragraph_ids: [at + 31], places: [] }] }));
        return { ...base, sheets: [{ ...sheet, rows: [{ ...sheet.rows[0], meta: { ...sheet.rows[0].meta!, groups, places: texts.map((text, at) => ({ card_id: at + 3, texts: { "2": text } })) } }] }, ...others] };
      };
      const line = (at: number) => find(`export-restructuring-row-0${at === 0 ? "" : `-line-${at}`}-cell-2`);
      const each = () => [3, 4].map((id) => area(`assign-edit-justification-${id}`).value);

      it("shows each To-be's own text without the Excel names, and one cell over both where the texts agree", async () => {
        api.getExportPreview.mockResolvedValue(showSplit(7, ["A", ""], "Same."));
        await mount(65);

        expect([0, 1].map((at) => line(at)?.textContent)).toEqual(["A", ""]);
        expect([line(1)?.dataset.part, line(0)?.getAttribute("rowspan"), cell(0, 1)?.getAttribute("rowspan")]).toEqual(["split", null, "2"]);
      });

      const pressTwice = async (at: number) => { await act(async () => line(at)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))); };
      const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
      const writeOp = (id: number, text: string) => ({ op: "edit_row", mapping_id: id, justification_extra: text });

      it("writes a line in place for that To-be only, and Enter goes to the next line before the next row", async () => {
        api.getExportPreview.mockResolvedValueOnce(showSplit(7, ["A", ""])).mockResolvedValueOnce(showSplit(8, ["A2", ""])).mockResolvedValue(showSplit(9, ["A2", "B"]));
        assign.saveMappings.mockResolvedValueOnce({ revision: 8, event_id: 98 }).mockResolvedValue({ revision: 9, event_id: 99 });
        await mount(70);
        await pressTwice(0);
        expect(at("assign-edit-save")).toBeNull();
        expect([readInput().value, line(0)?.contains(readInput())]).toEqual(["A", true]);
        await type("A2");
        await press("Enter");
        expect([readInput().value, line(1)?.contains(readInput())]).toEqual(["", true]);
        await type("B");
        await press("Enter");
        await settle();

        expect(sentOps()).toEqual([[writeOp(3, "A2")], [writeOp(4, "B")]]);
        expect([0, 1].map((at) => line(at)?.textContent)).toEqual(["A2", "B"]);
      });

      it("keeps the lines apart while I write there, and joins them once I leave", async () => {
        api.getExportPreview.mockResolvedValueOnce(showSplit(7, ["A", "B"])).mockResolvedValue(show(8, ["", "B"]));
        assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 98 });
        await mount(71);
        await pressTwice(0);
        await type("B");
        await press("Enter"); // 저장한 뒤 서버는 한 글로 합쳐 보낸다
        await settle();

        expect([line(0)?.textContent, readInput().value, line(1)?.contains(readInput())]).toEqual(["B", "B", true]);
        await press("Escape");
        expect([line(1), cell(0, 2)?.textContent]).toEqual([null, "B"]);
      });

      it("takes what I was writing in a line into the window as the text of that To-be", async () => {
        api.getExportPreview.mockResolvedValue(showSplit(7, ["A", "B"]));
        serve(7, cardsOf(["A", "B"]));
        assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 98 });
        await mount(72);
        await pressTwice(1);
        await type("B2");
        await act(async () => find("sheet-cell-editor-window")?.click());
        await vi.waitFor(() => expect(at("assign-edit-save")).not.toBeNull());

        expect(each()).toEqual(["A", "B2"]);
        await tap("assign-edit-save");
        expect(sentOps().at(-1)).toEqual([writeOp(4, "B2")]);
      });

      it("keeps a refused line as my text on that line and saves it there only", async () => {
        for (const toast of listToasts()) dismissToast(toast.id);
        api.getExportPreview.mockResolvedValueOnce(showSplit(7, ["A", "B"])).mockResolvedValue(showSplit(12, ["A", "Theirs."]));
        assign.saveMappings.mockRejectedValueOnce(CONFLICT).mockResolvedValue({ revision: 13, event_id: 98 });
        serve(12, cardsOf(["A", "Theirs."]));
        await mount(73);
        await pressTwice(1);
        await type("Mine.");
        await press("Tab", { shiftKey: true });
        await settle();
        await press("Escape");

        expect([0, 1].map((at) => line(at)?.contains(find("sheet-cell-mine")))).toEqual([false, true]);
        await tap("sheet-cell-mine-save");
        expect(sentOps().at(-1)).toEqual([writeOp(4, "Mine.")]);
        expect(find("sheet-cell-mine")).toBeNull();
      });

      it("asks before the window drops what I carried from a line", async () => {
        api.getExportPreview.mockResolvedValue(showSplit(7, ["A", "B"]));
        serve(7, cardsOf(["A", "B"]));
        await mount(74);
        await pressTwice(1);
        await type("Long typed text.");
        await act(async () => find("sheet-cell-editor-window")?.click());
        await vi.waitFor(() => expect(at("assign-edit-cancel")).not.toBeNull());
        await tap("assign-edit-cancel");

        expect(at("assign-edit-save")).not.toBeNull();
        expect(document.querySelector('[role="alertdialog"], [data-testid^="discard"]')).not.toBeNull();
      });

      it("closes the line when Ctrl+Z takes back what the window saved there, so the text is not saved again", async () => {
        api.getExportPreview.mockResolvedValueOnce(showSplit(7, ["A", "B"])).mockResolvedValueOnce(showSplit(8, ["A2", "B"])).mockResolvedValue(showSplit(9, ["A", "B"]));
        serve(7, cardsOf(["A", "B"]));
        assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 98 });
        await mount(75);
        await tap("export-restructuring-row-0-window-2");
        await vi.waitFor(() => expect(at("assign-edit-save")).not.toBeNull());
        await typeIn("assign-edit-justification-3", "A2");
        await tap("assign-edit-save");
        await settle();
        const sent = sentOps().length;
        await pressTwice(0);
        expect(readInput().value).toBe("A2");
        await press("z", { ctrlKey: true, code: "KeyZ" });

        expect(find("sheet-cell-input")).toBeNull();
        expect(sentOps()).toHaveLength(sent);
      });

      it("shows my refused line text again when that To-be gets a row of its own", async () => {
        const apart = showSplit(12, ["A", "Theirs."]);
        const [sheet, ...rest] = apart.sheets;
        const own = [textRow(3, ["", "A"], {}), textRow(4, ["", "Theirs."], {})];
        api.getExportPreview.mockResolvedValueOnce(showSplit(7, ["A", "B"])).mockResolvedValue({ ...apart, sheets: [{ ...sheet, total: 2, rows: own }, ...rest] });
        assign.saveMappings.mockRejectedValueOnce(CONFLICT);
        serve(12, cardsOf(["A", "Theirs."]));
        await mount(76);
        await pressTwice(1);
        await type("Mine.");
        await press("Tab", { shiftKey: true });
        await settle();
        await press("Escape");

        expect(cell(1, 2)?.contains(find("sheet-cell-mine"))).toBe(true);
      });

      it("keeps the text I meant for every To-be when the window saves only one line", async () => {
        await refuseMine(77, cardsOf(["A", "B"]), showSplit(12, ["A", "B"]));
        await pressTwice(1);
        await type("B2");
        await act(async () => find("sheet-cell-editor-window")?.click());
        await vi.waitFor(() => expect(at("assign-edit-save")).not.toBeNull());
        await tap("assign-edit-save");

        expect(sentOps().at(-1)).toEqual([writeOp(4, "B2")]);
        expect(find("sheet-cell-mine")).not.toBeNull();
      });

      describe("when the row changes while I write in a line", () => {
        /** 첫 줄을 저장하고 둘째 줄(카드 4)에 쓰는 동안 다시 온 표 */
        async function writeWhile(bundleId: number, reloaded: ExportPreview) {
          for (const toast of listToasts()) dismissToast(toast.id);
          let arrive: (preview: ExportPreview) => void = () => undefined;
          api.getExportPreview.mockResolvedValueOnce(showSplit(7, ["A", "B"])).mockReturnValueOnce(new Promise((done) => { arrive = done; }));
          assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 98 });
          await mount(bundleId);
          await pressTwice(0);
          await type("A2");
          await press("Enter");
          await type("Typed.");
          await act(async () => { arrive(reloaded); await new Promise((done) => setTimeout(done, 0)); });
        }

        it("carries what I typed to the new place of that To-be", async () => {
          const base = showSplit(8, ["A2", "B"]);
          const [sheet, ...rest] = base.sheets;
          const meta = sheet.rows[0].meta!;
          const [places, groups] = [meta.places!, meta.groups!];
          const more = { ...sheet.rows[0], meta: { ...meta, card_ids: [3, 4, 5], places: [places[0], { card_id: 5, texts: { "2": "C" } }, places[1]], groups: [groups[0], groups[0], groups[1]] } };
          await writeWhile(78, { ...base, sheets: [{ ...sheet, rows: [more] }, ...rest] });

          expect([readInput().value, line(2)?.contains(readInput())]).toEqual(["Typed.", true]);
        });

        it("follows the To-be to a row of its own", async () => {
          const base = showSplit(8, ["A2", "B"]);
          const [sheet, ...rest] = base.sheets;
          await writeWhile(79, { ...base, sheets: [{ ...sheet, total: 2, rows: [textRow(3, ["", "A2"], {}), textRow(4, ["", "B"], {})] }, ...rest] });
          expect([readInput().value, cell(1, 2)?.contains(readInput())]).toEqual(["Typed.", true]);
          await press("Escape");
        });

        it("lets me copy the text when that To-be is gone, and never writes it into another", async () => {
          const base = showSplit(8, ["A2", "B"]);
          const [sheet, ...rest] = base.sheets;
          await writeWhile(80, { ...base, sheets: [{ ...sheet, rows: [textRow(3, ["", "A2"], {})] }, ...rest] });

          expect(find("sheet-cell-input")).toBeNull();
          expect(listToasts().flatMap((toast) => (toast.leaving || toast.action === undefined ? [] : [toast.action.label]))).toContain("Copy");
          expect(sentOps()).toEqual([[writeOp(3, "A2")]]);
        });
      });

      it("starts the window at the pressed To-be and sends only that one, leaving the blank one blank", async () => {
        api.getExportPreview.mockResolvedValue(showSplit(7, ["A", ""]));
        serve(7, cardsOf(["A", ""]));
        assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 98 });
        await mount(66);
        await tap("export-restructuring-row-0-line-1-window-2");
        await vi.waitFor(() => expect(at("assign-edit-save")).not.toBeNull());

        expect(document.activeElement).toBe(area("assign-edit-justification-4"));
        expect(each()).toEqual(["A", ""]);
        await typeIn("assign-edit-justification-3", "B");
        await tap("assign-edit-save");
        expect(sentOps().at(-1)).toEqual([{ op: "edit_row", mapping_id: 3, justification_extra: "B" }]);
      });

      it("keeps what I was writing when the cell is split under me, instead of one text over both", async () => {
        api.getExportPreview.mockResolvedValueOnce(show(7, ["", ""])).mockResolvedValue(showSplit(12, ["Theirs.", ""]));
        assign.saveMappings.mockResolvedValue({ revision: 12, event_id: 99 });
        serve(12, cardsOf(["Theirs.", ""]));
        await mount(67);
        await openCell(0, 1);
        await type("Moved.");
        await press("Tab"); // 저장한 뒤 표가 다시 온다
        await type("Mine.");
        await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
        const sent = assign.saveMappings.mock.calls.length;
        await press("Enter");

        expect(assign.saveMappings.mock.calls.length).toBe(sent);
        expect([0, 1].map((at) => line(at)?.dataset.active)).toEqual([undefined, undefined]);
        await tap("sheet-cell-mine-save");
        expect(each()).toEqual(["Theirs.", ""]);
        expect(listToasts().filter((toast) => !toast.leaving && toast.text.startsWith("Someone else"))).toHaveLength(1); // 여는 것만으로 다시 알리지 않는다
      });

      it("also keeps it when the window is opened from the cell and closed again", async () => {
        for (const toast of listToasts()) dismissToast(toast.id);
        api.getExportPreview.mockResolvedValueOnce(show(7, ["", ""])).mockResolvedValue(showSplit(12, ["Theirs.", ""]));
        assign.saveMappings.mockResolvedValue({ revision: 12, event_id: 99 });
        serve(12, cardsOf(["Theirs.", ""]));
        await mount(68);
        await openCell(0, 1);
        await type("Moved.");
        await press("Tab");
        await type("Mine.");
        await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
        await act(async () => find("sheet-cell-editor-window")?.click());
        await vi.waitFor(() => expect(at("assign-edit-save")).not.toBeNull());

        expect(each()).toEqual(["Theirs.", ""]);
        expect(listToasts().filter((toast) => !toast.leaving && toast.text.startsWith("Someone else"))).toHaveLength(1);
        await tap("assign-edit-cancel");
        expect(at("assign-edit-save")).toBeNull();
        expect(find("sheet-cell-mine")).not.toBeNull();
      });
    });

    it("leaves no English of the joined text on a cell whose To-be hold different texts", async () => {
      ai.getUserAiModels.mockResolvedValue({ enabled: true, models: [{ selector: "m", endpoint: "e", model: "m", display_name: null, dot: "ok" }], features: { change_summary: "m" } });
      assign.translatePick.mockResolvedValue({ text: "English joined.", wording: null, failure: null });
      api.getExportPreview.mockResolvedValue(show(7, ["", "가나\n다라"], [2]));
      serve(7, cardsOf(["가나", "다라"]));
      await mount(64);
      await openWindow(2);
      await tap("assign-edit-mode-one");
      await tap("assign-edit-justification-suggest-translate");
      expect(at("assign-edit-justification-english")).not.toBeNull();
      await tap("assign-edit-cancel");
      await tap("discard-text-confirm");

      expect(at("assign-edit-texts")).toBeNull();
      expect(find("sheet-cell-mark")).toBeNull();
    });
  });

  it("always shows Turn into English, on only while the cell holds Korean, and puts the English in only when asked", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    ai.getUserAiModels.mockResolvedValue({ enabled: true, models: [{ selector: "m", endpoint: "e", model: "m", display_name: null, dot: "ok" }], features: { change_summary: "m" } });
    assign.translatePick.mockResolvedValue({ text: "Wording only.", wording: { used: 2, listed: 0, titles: 1 }, failure: null });
    await mount();
    await openCell(0, 1);
    const translate = () => find("sheet-cell-suggest-translate") as HTMLButtonElement;

    expect(translate().disabled).toBe(true);
    await type("Wording");
    expect(translate().disabled).toBe(true);
    await type("문구만 고침");
    expect(translate().disabled).toBe(false); // 추천 답을 기다리지 않는다
    await act(async () => translate().click());
    expect(readInput().value).toBe("문구만 고침");
    expect(assign.translatePick.mock.calls.at(-1)).toEqual([4, expect.objectContaining({ field: "change_summary", text: "문구만 고침", mapping_ids: [3] })]);
    expect(find("sheet-cell-english-wording")?.textContent).toBe("Wording from: this bundle 2 · To-be titles 1");
    await act(async () => find("sheet-cell-english-put")?.click());
    expect(readInput().value).toBe("Wording only.");
    expect(find("sheet-cell-english")).toBeNull();
    expect(translate()).toBeNull();
    await act(async () => find("sheet-cell-suggest-restore")?.click());
    expect(readInput().value).toBe("문구만 고침");
  });

  describe("the listed English texts under a Korean one", () => {
    const LISTED = ["One.", "Two.", "Three.", "Four.", "Five."];
    const listShown = () => [...document.querySelectorAll(".edt-sug-item")].map((item) => item.textContent);

    async function writeKorean(texts: string[]) {
      api.getExportPreview.mockResolvedValue(WRITING);
      assign.suggestPicks.mockResolvedValue({ items: texts.map((text, at) => ({ id: at + 1, text, lang: "en" })), can_translate: false });
      await mount();
      await openCell(0, 1);
      await type("문구만 고침");
      await vi.waitFor(() => expect(find("sheet-cell-suggest")).not.toBeNull());
    }

    it("shows the closest three, and all of them when asked", async () => {
      await writeKorean(LISTED);

      expect([listShown(), find("sheet-cell-suggest-all")?.textContent]).toEqual([LISTED.slice(0, 3), "Show all 5"]);
      await act(async () => find("sheet-cell-suggest-all")?.click());
      expect(listShown()).toEqual(LISTED);
      await act(async () => find("sheet-cell-suggest-all")?.click());
      expect(listShown()).toEqual(LISTED.slice(0, 3));
      await act(async () => find("sheet-cell-suggest-all")?.click());
      await act(async () => find("sheet-cell-suggest-5")?.click());
      expect(readInput().value).toBe("Five.");
    });

    it("opens the rest when the down arrow goes past the third", async () => {
      await writeKorean(LISTED);
      readInput().setSelectionRange(readInput().value.length, readInput().value.length);
      for (let step = 0; step < 4; step += 1) await press("ArrowDown");

      expect([listShown().length, find("sheet-cell-suggest-4")?.dataset.active]).toEqual([5, ""]);
      for (let step = 0; step < 4; step += 1) await press("ArrowUp");
      expect(listShown()).toEqual(LISTED.slice(0, 3)); // 글로 돌아오면 다시 셋만
      for (let step = 0; step < 4; step += 1) await press("ArrowDown");
      await press("Enter");
      expect(readInput().value).toBe("Four.");
    });

    it("has no button when three hold them all", async () => {
      await writeKorean(LISTED.slice(0, 3));

      expect([listShown().length, find("sheet-cell-suggest-all")]).toEqual([3, null]);
    });
  });

  it("goes on turning into English after the cell is left, and saves the English when it is put in from the cell", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    ai.getUserAiModels.mockResolvedValue({ enabled: true, models: [{ selector: "m", endpoint: "e", model: "m", display_name: null, dot: "ok" }], features: { change_summary: "m" } });
    assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 71 });
    let answer: (reply: unknown) => void = () => undefined;
    assign.translatePick.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await mount(21);
    await openCell(0, 1);
    await type("문구만 고침");
    await act(async () => find("sheet-cell-suggest-translate")?.click());
    await openCell(0, 2); // 기다리지 않고 옆 칸으로

    expect(cell(0, 1)?.textContent).toContain("문구만 고침");
    expect(cell(0, 1)?.contains(find("sheet-cell-mark-wait"))).toBe(true);
    await act(async () => answer({ text: "Wording only.", wording: null, failure: null }));
    expect(find("sheet-cell-mark-card")).toBeNull(); // 다른 칸을 쓰는 동안에는 표시만 바뀐다
    await act(async () => find("sheet-cell-mark")?.click());
    expect(cell(0, 1)?.contains(find("sheet-cell-mark-card"))).toBe(true);
    await act(async () => find("sheet-cell-mark-card-put")?.click());

    expect(assign.saveMappings.mock.calls.at(-1)?.[1].ops).toEqual([{ op: "edit_row", mapping_id: 3, change_summary: { source: "manual", text: "Wording only." } }]);
    expect(find("sheet-cell-mark")).toBeNull();
  });

  it("folds the arrived English on a press outside or Esc, keeping its mark, and does not open it again by itself", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    ai.getUserAiModels.mockResolvedValue({ enabled: true, models: [{ selector: "m", endpoint: "e", model: "m", display_name: null, dot: "ok" }], features: { change_summary: "m" } });
    assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 71 });
    let answer: (reply: unknown) => void = () => undefined;
    assign.translatePick.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await mount(24);
    await openCell(0, 1);
    await type("문구만 고침");
    await act(async () => find("sheet-cell-suggest-translate")?.click());
    await openCell(0, 2);
    await press("Escape");
    await act(async () => answer({ text: "Wording only.", wording: null, failure: null }));
    expect(find("sheet-cell-mark-card")).not.toBeNull();

    await act(async () => void find("sheet-cell-mark-card")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(find("sheet-cell-mark-card")).not.toBeNull(); // 창 안을 누른 것은 바깥이 아니다
    await act(async () => void cell(1, 1)?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(find("sheet-cell-mark-card")).toBeNull();
    await openCell(1, 1);
    await press("Escape");
    expect(find("sheet-cell-mark-card")).toBeNull();

    await act(async () => find("sheet-cell-mark")?.click());
    expect(find("sheet-cell-mark-card")).not.toBeNull();
    await act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(find("sheet-cell-mark-card")).toBeNull();
    expect(find("sheet-cell-mark")).not.toBeNull();
  });

  it("saves the cell being written and opens another in one press of its button", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    assign.saveMappings.mockResolvedValue({ revision: 8, event_id: 71 });
    await mount(8);
    await openCell(0, 1);
    await type("Reworded.");
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    find("export-restructuring-row-0-edit-2")?.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true); // 누르는 동안 쓰던 칸이 닫히지 않는다
    await openCell(0, 2);

    expect(assign.saveMappings.mock.calls).toEqual([[8, { revision: 7, ops: [{ op: "edit_row", mapping_id: 3, change_summary: { source: "manual", text: "Reworded." } }] }]]);
    expect(cell(0, 2)?.contains(readInput())).toBe(true);
    expect(readInput().value).toBe("");
  });

  it("keeps Turn into English off when no in-house model is on", async () => {
    api.getExportPreview.mockResolvedValue(WRITING);
    await mount();
    await openCell(0, 1);
    await type("문구만 고침");

    expect((find("sheet-cell-suggest-translate") as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens the first empty cell from the card instead of leaving, and asks for only the empty rows when the table is cut", async () => {
    const card = { key: "changedNoSummary", count: 3, href: "/bundles/4/assign?paragraph=3", notice: false, paragraphs_truncated: false, paragraphs: [] };
    const cutSheet = { ...WRITING.sheets[0], rows: [WRITING.sheets[0].rows[1]], total: 900 };
    api.getExportPreview.mockResolvedValue({ ...WRITING, unresolved: [card], sheets: [cutSheet, ...REST] });
    api.getMissingPreview.mockResolvedValue({ ...WRITING, unresolved: [card] });
    nav.navigate.mockReset();
    await mount();

    expect(find("export-remaining-kind-changedNoSummary")?.textContent).toContain("Write here ↓");
    await act(async () => find("export-remaining-kind-changedNoSummary")?.click());
    await act(async () => { await Promise.resolve(); });

    expect(nav.navigate).not.toHaveBeenCalled();
    expect(api.getMissingPreview).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll("tbody tr")).toHaveLength(2); // 글이 다 있는 행은 빠진다
    expect(cell(0, 1)?.contains(readInput())).toBe(true);
    expect(find("export-missing-locked")?.textContent).toContain("1");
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
    expect(find("export-remaining-kind-changedNoJustification")?.textContent).toBe("1No JustificationWrite the texts →");
    await act(async () => find("export-remaining-kind-failedDocuments")?.click());
    expect(nav.navigate.mock.calls.at(-1)).toEqual(["/bundles/4"]);
    expect(find("export-remaining")).toBeNull();
    expect(find("export-remaining-toggle")?.getAttribute("aria-expanded")).toBe("false");

    await act(async () => find("export-remaining-toggle")?.click());

    expect(find("export-remaining")).not.toBeNull();
    expect(find("export-remaining-toggle")?.getAttribute("aria-expanded")).toBe("true");
  });
});
