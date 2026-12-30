// 바닥 시트를 jsdom에 그려 글쇠와 두 탭을 본다 - Space 탁 · 누르고 있기 · M · Esc, Result preview는 커서 문서의 행만(고른 문단 진하게),
// Match는 서버가 푼 대상을 문단 차례로 펴고 행 · To-be 문단 누르기를 화면에 넘긴다. 상태 기계 자체는 lib/bottom-sheet-model.test.ts.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BottomSheet } from "@/components/assign/bottom-sheet";
import type { ParagraphState } from "@/lib/api-assign";
import type { ExportPreview, PreviewRow } from "@/lib/api-export";
import type { ParagraphLine, SideDocument } from "@/lib/api-paragraphs";
import { pickParagraph } from "@/lib/assign-model";
import { LangProvider } from "@/lib/i18n";
import { buildParagraphIndex, listParagraphInfos } from "@/lib/paragraph-model";
import { makeCard, makeDocument } from "@/lib/paragraph-test-data";

const api = vi.hoisted(() => ({ getExportPreview: vi.fn(), downloadExport: vi.fn() }));
vi.mock("@/lib/api-export", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-export")>()), ...api }));
const asisApi = vi.hoisted(() => ({ getParagraphSheet: vi.fn(), downloadParagraphExcel: vi.fn() }));
vi.mock("@/lib/api-paragraphs", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-paragraphs")>()), ...asisApi }));
const save = vi.hoisted(() => ({ saveBlob: vi.fn() }));
vi.mock("@/lib/save-file", () => save);

/** 줄 글을 바꾼 문서 - 나머지 줄은 합성 글 그대로 */
function withLines(document: SideDocument, lines: Record<number, Partial<ParagraphLine>>): SideDocument {
  return { ...document, lines: document.lines.map((line) => ({ ...line, ...lines[line.id] })) };
}
const ASIS = [
  withLines(
    makeDocument(1, "asis", "SOP-QA-0101", [
      { id: 101, level: 1, label: "7.1", title: "Preparation", lines: [1010, 1011] },
      { id: 102, level: 1, label: "7.2", title: "Cleaning", lines: [1020, 1021] },
    ]),
    { 1011: { text: "Switch off the balance." }, 1021: { text: "Wipe the pan." } },
  ),
  makeDocument(2, "asis", "SOP-QA-0102", [{ id: 201, level: 1, label: "1", title: "Scope", lines: [2010] }]),
];
const TOBE = [
  withLines(
    makeDocument(50, "tobe", "WI-QA-0201", [
      { id: 1, level: 1, label: "Chapter 1", title: "Preparation", lines: [10] },
      { id: 2, level: 2, label: "1.2", title: "Zero the balance", lines: [20, 21] },
    ]),
    { 21: { text: "Press the zero key." } },
  ),
];
const ASIS_INDEX = buildParagraphIndex(ASIS);
const ASIS_INFOS = listParagraphInfos(ASIS, ASIS_INDEX);
const STATES = new Map<number, ParagraphState>([
  [101, { id: 101, document_id: 1, state: "assigned", hidden: false, targets: [{ kind: "paragraph", paragraph_id: 2, via: "paragraph", mapping_id: 9 }], line_targets: null, cards: [makeCard(9, { line_ids: [1010, 1011] })] }],
  [102, { id: 102, document_id: 1, state: "unassigned", hidden: false, targets: [], line_targets: null, cards: [] }],
]);
const previewRow = (paragraphId: number, text: string): PreviewRow => ({ cells: ["SOP", "1.0", "7", text, "", "", "", "", ""], meta: { paragraph_id: paragraphId, mapping_id: null, shared_cols: [] } });
const PREVIEW: ExportPreview = {
  revision: 1, row_layout: "one", fillable: { rows: 0, change_summary: 0, justification: 0 }, missing: { change_summary: 0, justification: 0, locked_rows: 0 }, steps: { total: 0, changes: [0, 0, 0, 0] }, file_name: "BND-0007_Restructuring.xlsx", remaining: 0, unresolved: [],
  sheets: [{ name: "Restructuring", headers: ["SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification"], rows: [previewRow(101, "Preparation"), previewRow(102, "Cleaning"), previewRow(201, "Scope")], total: 3, widths: [], bands: [], column_keys: null }],
};

let root: Root;
let host: HTMLElement;
const onMoveTo = vi.fn();
const onShowTarget = vi.fn();
const onSaveTexts = vi.fn();
const onSaveLevels = vi.fn();
const onUndo = vi.fn(() => true);
const waitWrites = vi.fn(async () => undefined);
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});
/** 글쇠 하나 - at을 주면 그 시각(ms)을 event.timeStamp로(누르고 있기 · 탁을 가른다) */
function key(type: "keydown" | "keyup", code: string, keyName: string, at?: number, target: EventTarget = document.body) {
  return act(async () => {
    const event = new KeyboardEvent(type, { key: keyName, code, bubbles: true, cancelable: true });
    if (at !== undefined) Object.defineProperty(event, "timeStamp", { value: at });
    target.dispatchEvent(event);
  });
}
const tapSpace = async () => {
  await key("keydown", "Space", " ", 1000);
  await key("keyup", "Space", " ", 1080);
};

const TOBE_INDEX = buildParagraphIndex(TOBE);
const TOBE_INFOS = listParagraphInfos(TOBE, TOBE_INDEX);

async function mount(pick = pickParagraph(101), pickedTargetId: number | null = null) {
  await act(async () => {
    root.render(
      createElement(
        LangProvider,
        null,
        createElement(BottomSheet, {
          bundleId: 7, revision: 3, paragraphRevision: 3, asisInfos: ASIS_INFOS, asisIndex: ASIS_INDEX, pick, states: STATES,
          tobeIndex: TOBE_INDEX, tobeInfos: TOBE_INFOS, pickedTargetId, onMoveTo, onShowTarget, outputLang: "en", canWrite: true, onSaveTexts, onSaveLevels, onUndo, waitWrites,
        }),
      ),
    );
  });
  await flush();
}

beforeEach(() => {
  host = document.createElement("div");
  host.className = "asg-board";
  document.body.appendChild(host);
  root = createRoot(host);
  api.getExportPreview.mockClear();
  api.getExportPreview.mockResolvedValue(PREVIEW);
  onMoveTo.mockReset();
  onShowTarget.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.localStorage.clear();
});

describe("BottomSheet writing", () => {
  it("writes in the cell, sends it to the write line, and picks the row in the Tree as Enter moves down", async () => {
    const textRow = (paragraphId: number, cardId: number): PreviewRow => ({ cells: ["7", "", ""], meta: { paragraph_id: paragraphId, mapping_id: cardId, card_id: cardId, edit_cols: [1, 2], missing_cols: [1, 2], shared_cols: [] } });
    const sheet = { ...PREVIEW.sheets[0], headers: ["Step No.", "Change summary", "Justification"], column_keys: ["step_no", "change", "justification"], rows: [textRow(101, 9), textRow(102, 10), textRow(201, 11)], total: 3 };
    api.getExportPreview.mockResolvedValue({ ...PREVIEW, sheets: [sheet] });
    onSaveTexts.mockResolvedValue(4);
    await mount();
    await key("keydown", "Space", " ", 1000);
    await flush();
    expect(find("assign-sheet-missing-only")?.textContent).toBe("Empty only4"); // 지금 문서의 두 행만

    await act(async () => find("assign-sheet-result-row-0-edit-1")?.click());
    expect(find("assign-sheet")?.dataset.state).toBe("kept"); // 누르고 있던 Space를 떼도 쓰던 칸이 남는다
    const input = find("sheet-cell-input") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, "Reworded.");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await key("keydown", "Enter", "Enter", undefined, input);

    expect(onSaveTexts.mock.calls).toEqual([[{ cardIds: [9], isAdded: false, seen: { change_summary: "" } }, [{ cardIds: [9], change: { change_summary: { source: "manual", text: "Reworded." } } }]]]);
    expect(find("assign-sheet-result-row-0")?.textContent).toContain("Reworded."); // 다시 받기 전에도 보인다
    expect(find("assign-sheet-result-row-1")?.querySelector("textarea")).not.toBeNull();
    expect(onMoveTo.mock.calls).toEqual([[102]]);

    // 되돌릴 차례가 여기서 한 저장이 아니면 쓴 칸을 다시 열어 눌러도 열린 채다
    await act(async () => find("assign-sheet-result-row-0-edit-1")?.click());
    const undoKey = () => act(async () => void find("sheet-cell-input")?.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, bubbles: true, cancelable: true })));
    onUndo.mockReturnValueOnce(false);
    await undoKey();
    expect(find("sheet-cell-input")).not.toBeNull();
    await undoKey();
    expect(onUndo).toHaveBeenCalledTimes(2);
    expect(find("sheet-cell-input")).toBeNull();
  });
});

describe("BottomSheet download", () => {
  it("waits for the write line, then reads the table again when the Excel is newer", async () => {
    let settle: () => void = () => undefined;
    waitWrites.mockReturnValueOnce(new Promise((resolve) => (settle = () => resolve(undefined))));
    api.downloadExport.mockResolvedValue({ blob: new Blob(["x"]), fileName: "a.xlsx", basis: { revision: 2, row_layout: "one" } });
    await mount();
    await tapSpace();
    await flush();

    await act(async () => find("assign-sheet-download")?.click());
    expect(api.downloadExport).not.toHaveBeenCalled();
    await act(async () => settle());
    await flush();

    expect(api.downloadExport).toHaveBeenCalledTimes(1);
    expect(api.getExportPreview).toHaveBeenCalledTimes(2);
  });
});

describe("BottomSheet keys", () => {
  it("stays closed and loads nothing until Space or M", async () => {
    await mount();

    expect(find("assign-sheet")).toBeNull();
    expect(api.getExportPreview).not.toHaveBeenCalled();
  });

  it("a tap of Space keeps the Result preview open, Escape closes it", async () => {
    await mount();
    await tapSpace();
    await flush();

    expect(find("assign-sheet")?.dataset.state).toBe("kept");
    expect(find("assign-sheet")?.dataset.tab).toBe("result");
    await key("keydown", "Escape", "Escape");
    expect(find("assign-sheet")).toBeNull();
  });

  it("holding Space shows the sheet only while it is held", async () => {
    await mount();
    await key("keydown", "Space", " ", 1000);

    expect(find("assign-sheet")?.dataset.state).toBe("held");
    await key("keyup", "Space", " ", 1600);
    expect(find("assign-sheet")).toBeNull();
  });

  it("M opens on Match when closed, M on the Result preview turns to Match", async () => {
    await mount();
    await key("keydown", "KeyM", "m");
    expect(find("assign-sheet")?.dataset.tab).toBe("match");
    await key("keydown", "Escape", "Escape");

    await tapSpace();
    await key("keydown", "KeyM", "m");
    expect(find("assign-sheet")?.dataset.tab).toBe("match");
    expect(find("assign-sheet")?.dataset.state).toBe("kept");
  });

  it("A opens the Paragraphs tab and its button downloads that document's paragraph Excel (사용자 요청 2026-12-07)", async () => {
    asisApi.getParagraphSheet.mockResolvedValue(PREVIEW.sheets[0]);
    asisApi.downloadParagraphExcel.mockResolvedValue({ blob: new Blob(["x"]), fileName: "paragraphs-SOP-QA-0101.xlsx" });
    await mount();
    await key("keydown", "KeyA", "a");
    await flush();

    expect(find("assign-sheet")?.dataset.tab).toBe("paragraphs");
    expect(find("assign-sheet-tab-paragraphs")?.querySelector("kbd")?.textContent).toBe("A");
    await act(async () => find("assign-sheet-paragraphs-download")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await flush();
    expect(asisApi.downloadParagraphExcel).toHaveBeenCalledWith(7, "asis", 1, "paragraphs.xlsx");
    expect(save.saveBlob).toHaveBeenCalledWith(expect.any(Blob), "paragraphs-SOP-QA-0101.xlsx");

    await key("keydown", "KeyA", "a");
    expect(find("assign-sheet")).toBeNull();
  });

  it("Paragraphs shows the To-be side in the same shape: the picked target's document, that paragraph strong, its Excel to download", async () => {
    const tobeRow = (paragraphId: number, text: string): PreviewRow => ({ cells: ["WI-QA-0201", text], meta: { paragraph_id: paragraphId, mapping_id: null, shared_cols: [] } });
    asisApi.getParagraphSheet.mockReset();
    asisApi.getParagraphSheet.mockImplementation(async (_bundle: number, side: string) =>
      side === "tobe" ? { ...PREVIEW.sheets[0], rows: [tobeRow(1, "Preparation"), tobeRow(2, "Zero the balance")], total: 2 } : PREVIEW.sheets[0],
    );
    asisApi.downloadParagraphExcel.mockClear();
    asisApi.downloadParagraphExcel.mockResolvedValue({ blob: new Blob(["x"]), fileName: "paragraphs-WI-QA-0201.xlsx" });
    await mount(pickParagraph(101), 2);
    await key("keydown", "KeyA", "a");
    await flush();
    await act(async () => find("assign-sheet-paragraphs-side-tobe")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await flush();

    expect(find("assign-sheet-paragraphs-side-tobe")?.getAttribute("aria-pressed")).toBe("true");
    expect(asisApi.getParagraphSheet).toHaveBeenLastCalledWith(7, "tobe", 50, expect.anything(), 2);
    expect(find("assign-sheet-scope")?.textContent).toContain("WI-QA-0201");
    const rows = host.querySelectorAll<HTMLElement>('[data-testid^="assign-sheet-paragraphs-row-"]');
    expect([...rows].map((row) => row.dataset.cur !== undefined)).toEqual([false, true]);
    await act(async () => find("assign-sheet-paragraphs-download")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await flush();
    expect(asisApi.downloadParagraphExcel).toHaveBeenCalledWith(7, "tobe", 50, "paragraphs.xlsx");
  });

  it("leaves Space and M to a text box", async () => {
    await mount();
    const input = document.createElement("input");
    document.body.appendChild(input);
    await key("keydown", "Space", " ", 1000, input);
    await key("keyup", "Space", " ", 1050, input);
    await key("keydown", "KeyM", "m", undefined, input);

    expect(find("assign-sheet")).toBeNull();
    input.remove();
  });
});

describe("BottomSheet rows window", () => {
  it("asks the preview around the cursor paragraph", async () => {
    await mount();
    await tapSpace();
    await flush();

    expect(api.getExportPreview).toHaveBeenCalledTimes(1);
    expect(api.getExportPreview.mock.calls[0][2]).toBe(101);
  });

  it("asks again only when the cursor leaves a cut window", async () => {
    // 서버가 101의 행만 실은 잘린 창 - 102로 옮기면 102 둘레를 다시 받는다
    api.getExportPreview.mockResolvedValue({ ...PREVIEW, sheets: [{ ...PREVIEW.sheets[0], rows: [previewRow(101, "Preparation")], total: 900 }] });
    await mount();
    await tapSpace();
    await flush();
    await mount(pickParagraph(101));
    await flush();
    expect(api.getExportPreview).toHaveBeenCalledTimes(1);

    await mount(pickParagraph(102));
    await flush();
    expect(api.getExportPreview.mock.calls.map((call) => call[2])).toEqual([101, 102]);
  });
});

describe("BottomSheet room under the trees", () => {
  it("puts the covered height on the Assign board while open and takes it off when closed", async () => {
    await mount();
    await tapSpace();

    expect(host.style.getPropertyValue("--bsh-h")).toMatch(/^\d+px$/);
    await key("keydown", "Escape", "Escape");
    expect(host.style.getPropertyValue("--bsh-h")).toBe("");
  });
});

/** 글쇠 하나를 init(repeat 등)과 함께 - 보낸 사건을 돌려준다(defaultPrevented를 본다) */
async function keyWith(type: "keydown" | "keyup", code: string, keyName: string, init: KeyboardEventInit, at?: number, target: EventTarget = document.body): Promise<KeyboardEvent> {
  const event = new KeyboardEvent(type, { key: keyName, code, bubbles: true, cancelable: true, ...init });
  if (at !== undefined) Object.defineProperty(event, "timeStamp", { value: at });
  await act(async () => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("BottomSheet key guards", () => {
  it("ignores a held M's key repeat - the sheet stays on Match", async () => {
    await mount();
    await key("keydown", "KeyM", "m");
    const repeat = await keyWith("keydown", "KeyM", "m", { repeat: true });

    expect(find("assign-sheet")?.dataset.tab).toBe("match");
    expect(repeat.defaultPrevented).toBe(true);
  });

  it("a Space repeat while held blocks the page scroll and keeps the first press time", async () => {
    await mount();
    await key("keydown", "Space", " ", 1000);
    const repeat = await keyWith("keydown", "Space", " ", { repeat: true }, 1500);
    await key("keyup", "Space", " ", 1550);

    expect(repeat.defaultPrevented).toBe(true);
    expect(find("assign-sheet")).toBeNull();
  });

  it("leaves Space to a button reached with the keyboard", async () => {
    await mount();
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    const down = await keyWith("keydown", "Space", " ", {}, 1000, button);
    await key("keyup", "Space", " ", 1050, button);

    expect(down.defaultPrevented).toBe(false);
    expect(find("assign-sheet")).toBeNull();
    button.remove();
  });

  it("skips Space, M and Escape while a dialog or a menu is up", async () => {
    await mount();
    await key("keydown", "KeyM", "m");
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);
    const escape = await keyWith("keydown", "Escape", "Escape", {});
    await key("keydown", "KeyM", "m");

    expect(escape.defaultPrevented).toBe(false);
    expect(find("assign-sheet")?.dataset.tab).toBe("match");
    dialog.remove();

    await key("keydown", "Escape", "Escape");
    const menu = document.createElement("div");
    menu.className = "menu";
    document.body.appendChild(menu);
    await tapSpace();
    await key("keydown", "KeyM", "m");
    expect(find("assign-sheet")).toBeNull();
    menu.remove();
  });

  it("leaving the window while Space is held closes the sheet, a kept sheet stays", async () => {
    await mount();
    await key("keydown", "Space", " ", 1000);
    await act(async () => window.dispatchEvent(new Event("blur")));
    expect(find("assign-sheet")).toBeNull();

    await tapSpace();
    await act(async () => window.dispatchEvent(new Event("blur")));
    expect(find("assign-sheet")?.dataset.state).toBe("kept");
  });
});

describe("BottomSheet tabs", () => {
  it("Result preview shows the rows of the cursor's As-is document only, the picked paragraph's rows strong", async () => {
    await mount();
    await tapSpace();
    await flush();

    const rows = host.querySelectorAll<HTMLElement>('[data-testid^="assign-sheet-result-row-"]');
    expect([...rows].map((row) => row.textContent)).toEqual([expect.stringContaining("Preparation"), expect.stringContaining("Cleaning")]);
    expect([...rows].map((row) => row.dataset.cur !== undefined)).toEqual([true, false]);
    expect(find("assign-sheet-result-headers")?.children).toHaveLength(9);
  });

  it("Match shows each As-is with where it went, its state and an orange dot for empty fields - an unsent row stays blank", async () => {
    await mount();
    await key("keydown", "KeyM", "m");

    const sent = find("assign-sheet-match-101");
    expect(sent?.dataset.cur).toBe("");
    expect(sent?.textContent).toContain("WI-QA-0201");
    expect(sent?.querySelector(".sv-step")?.textContent).toBe("Chapter 1, 1.2");
    expect(find("assign-sheet-match-101-card-9-target-2")?.textContent).toContain("Zero the balance");
    expect(find("assign-sheet-match-101-card-9-state")?.dataset.state).toBe("changed");
    const dot = find("assign-sheet-match-101-todo");
    expect(dot?.dataset.todo).toBe("noSummary noJustification");
    expect(dot?.getAttribute("aria-label")).toContain("no justification yet");
    expect(find("assign-sheet-match-102")?.textContent).toBe("7.2Cleaning Wipe the pan.");
    expect(find("assign-sheet-match-201")).toBeNull();
  });

  it("a Match row moves the cursor, its To-be paragraph goes to the To-be Tree", async () => {
    await mount();
    await key("keydown", "KeyM", "m");
    await act(async () => find("assign-sheet-match-102")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => find("assign-sheet-match-101-card-9-target-2")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onMoveTo.mock.calls).toEqual([[102]]);
    expect(onShowTarget.mock.calls).toEqual([[2]]);
  });

  it("a right-click on a Match row lists its As-is and To-be, as in the Result preview", async () => {
    await mount();
    await key("keydown", "KeyM", "m");
    await act(async () => find("assign-sheet-match-101")?.querySelector('td[data-c="1"]')?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    const item = document.querySelector<HTMLElement>('[data-testid="assign-sheet-match-menu-tobe-2"]');
    expect(item?.textContent).toContain("Chapter 1, 1.2");
    await act(async () => item?.click());

    expect(onShowTarget.mock.calls).toEqual([[2]]);
    expect(onMoveTo).not.toHaveBeenCalled();
  });

  it("clicking a tab while Space is held keeps the sheet open on that tab", async () => {
    await mount();
    await key("keydown", "Space", " ", 1000);
    await act(async () => find("assign-sheet-tab-match")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await key("keyup", "Space", " ", 3000);

    expect(find("assign-sheet")?.dataset.tab).toBe("match");
  });
});
