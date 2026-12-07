// 바닥 시트를 jsdom에 그려 글쇠와 두 탭을 본다 - Space 탁 · 누르고 있기 · M · Esc, Result preview는 커서 문서의 행만(고른 묶음 진하게),
// Match는 서버가 푼 대상을 묶음 차례로 펴고 행 · 섹션 누르기를 화면에 넘긴다. 상태 기계 자체는 lib/bottom-sheet-model.test.ts.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BottomSheet } from "@/components/assign/bottom-sheet";
import type { AsisDocument, GroupState, TobeDocument } from "@/lib/api-assign";
import type { ExportPreview, PreviewRow } from "@/lib/api-export";
import { buildNodeIndex, listGroupEntries, pickGroup } from "@/lib/assign-model";
import { LangProvider } from "@/lib/i18n";

const api = vi.hoisted(() => ({ getExportPreview: vi.fn(), downloadExport: vi.fn() }));
vi.mock("@/lib/api-export", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-export")>()), ...api }));
const asisApi = vi.hoisted(() => ({ getParagraphSheet: vi.fn(), downloadParagraphExcel: vi.fn() }));
vi.mock("@/lib/api-asis-edit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-asis-edit")>()), ...asisApi }));
const save = vi.hoisted(() => ({ saveBlob: vi.fn() }));
vi.mock("@/lib/save-file", () => save);

const line = (id: number, text: string) => ({ id, kind: "sentence" as const, lang: "en" as const, text, number: null, icon_tokens: [], block_seq: id, xml_path: "" });
const ASIS: AsisDocument[] = [
  {
    id: 1, doc_no: "SOP-QA-0101", version: "1.0", title: "Balance use", last_edit_id: null, tables: [],
    groups: [
      { id: 101, key: "7.1", heading_text: "Preparation", n_content_lines: 1, lines: [line(1010, "Switch off the balance.")] },
      { id: 102, key: "7.2", heading_text: "Cleaning", n_content_lines: 1, lines: [line(1020, "Wipe the pan.")] },
    ],
  },
  { id: 2, doc_no: "SOP-QA-0102", version: "1.0", title: "Other", last_edit_id: null, tables: [], groups: [{ id: 201, key: "1", heading_text: "Scope", n_content_lines: 1, lines: [line(2010, "Scope text.")] }] },
];
const TOBE: TobeDocument[] = [
  {
    id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI",
    nodes: [
      { id: 1, parent_id: null, path: "ch1", level: "chapter", label: "Chapter 1", title: "Preparation", title_fallback: false, is_section: false, n_lines: 0, head_text: "" },
      { id: 2, parent_id: 1, path: "ch1/1.2", level: "step", label: "1.2", title: "Zero the balance", title_fallback: false, is_section: true, n_lines: 1, head_text: "Press the zero key." },
    ],
  },
];
const ENTRIES = listGroupEntries(ASIS);
const ENTRY_BY_ID = new Map(ENTRIES.map((entry) => [entry.group.id, entry]));
const GROUPS = new Map<number, GroupState>([
  [101, { id: 101, document_id: 1, state: "assigned", targets: [{ kind: "node", node_id: 2, via: "group", mapping_id: 9 }], line_targets: null }],
  [102, { id: 102, document_id: 1, state: "unassigned", targets: [], line_targets: null }],
]);
const previewRow = (groupId: number, text: string): PreviewRow => ({ cells: ["SOP", "1.0", "7", text, "", "", "", "", ""], meta: { group_id: groupId, mapping_id: null, shared_cols: [] } });
const PREVIEW: ExportPreview = {
  file_name: "BND-0007_Restructuring.xlsx", remaining: 0, unresolved: [],
  sheets: [{ name: "Restructuring", headers: ["SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification"], rows: [previewRow(101, "Preparation"), previewRow(102, "Cleaning"), previewRow(201, "Scope")], total: 3, widths: [], bands: [], column_keys: null }],
};

let root: Root;
let host: HTMLElement;
const onMoveTo = vi.fn();
const onShowNode = vi.fn();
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

async function mount(pick = pickGroup(101)) {
  await act(async () => {
    root.render(
      createElement(
        LangProvider,
        null,
        createElement(BottomSheet, {
          bundleId: 7, revision: 3, asis: ASIS, entries: ENTRIES, entryById: ENTRY_BY_ID, pick, groups: GROUPS, noJustification: new Set([101]),
          nodeIndex: buildNodeIndex(TOBE), onMoveTo, onShowNode,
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
  onShowNode.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.localStorage.clear();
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

  it("A opens the As-is paragraphs tab and its button downloads that document's paragraph Excel (사용자 요청 2026-12-07)", async () => {
    asisApi.getParagraphSheet.mockResolvedValue(PREVIEW.sheets[0]);
    asisApi.downloadParagraphExcel.mockResolvedValue({ blob: new Blob(["x"]), fileName: "paragraphs-SOP-QA-0101.xlsx" });
    await mount();
    await key("keydown", "KeyA", "a");
    await flush();

    expect(find("assign-sheet")?.dataset.tab).toBe("paragraphs");
    expect(find("assign-sheet-tab-paragraphs")?.querySelector("kbd")?.textContent).toBe("A");
    await act(async () => find("assign-sheet-paragraphs-download")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await flush();
    expect(asisApi.downloadParagraphExcel).toHaveBeenCalledWith(7, 1, "paragraphs.xlsx");
    expect(save.saveBlob).toHaveBeenCalledWith(expect.any(Blob), "paragraphs-SOP-QA-0101.xlsx");

    await key("keydown", "KeyA", "a");
    expect(find("assign-sheet")).toBeNull();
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
  it("asks the preview around the cursor group", async () => {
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
    await mount(pickGroup(101));
    await flush();
    expect(api.getExportPreview).toHaveBeenCalledTimes(1);

    await mount(pickGroup(102));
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
  it("Result preview shows the rows of the cursor's As-is document only, the picked group's rows strong", async () => {
    await mount();
    await tapSpace();
    await flush();

    const rows = host.querySelectorAll<HTMLElement>('[data-testid^="assign-sheet-result-row-"]');
    expect([...rows].map((row) => row.textContent)).toEqual([expect.stringContaining("Preparation"), expect.stringContaining("Cleaning")]);
    expect([...rows].map((row) => row.dataset.cur !== undefined)).toEqual([true, false]);
    expect(find("assign-sheet-result-headers")?.children).toHaveLength(9);
  });

  it("Match lists where each group went, with No justification and not assigned yet", async () => {
    await mount();
    await key("keydown", "KeyM", "m");

    const sent = find("assign-sheet-match-101");
    expect(sent?.dataset.cur).toBe("");
    expect(find("assign-sheet-match-101-node-2")?.textContent).toContain("WI-QA-0201 › Chapter 1 › 1.2");
    expect(find("assign-sheet-match-101-node-2")?.textContent).toContain("Zero the balance");
    expect(find("assign-sheet-match-101-nojustification")).not.toBeNull();
    expect(find("assign-sheet-match-102")?.textContent).toContain("— not assigned yet");
    expect(find("assign-sheet-match-201")).toBeNull();
  });

  it("a Match row moves the cursor, its section goes to the To-be Tree node", async () => {
    await mount();
    await key("keydown", "KeyM", "m");
    await act(async () => find("assign-sheet-match-102")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => find("assign-sheet-match-101-node-2")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onMoveTo.mock.calls).toEqual([[102]]);
    expect(onShowNode.mock.calls).toEqual([[2]]);
  });

  it("clicking a tab while Space is held keeps the sheet open on that tab", async () => {
    await mount();
    await key("keydown", "Space", " ", 1000);
    await act(async () => find("assign-sheet-tab-match")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await key("keyup", "Space", " ", 3000);

    expect(find("assign-sheet")?.dataset.tab).toBe("match");
  });
});
