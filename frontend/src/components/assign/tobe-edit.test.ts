// 배정 화면의 To-be 구조 고침을 jsdom에 그려 가짜 API로 본다 - 메뉴 항목이 서버 값(demote_into · edge · 글 차례)으로 켜지고, 새 섹션 시작 → 나무 · "고침" 표시,
// 매핑이 옮겨지는 합치기의 확인 창 → confirm으로 다시, 문서 머리의 되돌리기(남의 고침이면 까닭), 서버가 번호를 받지 않으면 번호 창을 다시,
// Ctrl+Z는 마지막 쓰기가 구조 고침이면 그 문서의 마지막 고침을 되돌린다(C1 - 매핑 · As-is 손질과 한 차례, 확인 창 · 남의 고침 · 머리 메뉴 되돌리기).
// 글쇠: 마우스로 연 ⋯ · 누른 문서 머리에 포커스만 남으면 글쇠는 화면(Enter 보내기 · Space 시트)의 것이고, 나무에서 사라진 섹션은 고른 섹션에서 빠진다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AssignBoard } from "@/components/assign/assign-board";
import { listToasts } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import type { AsisEditResult } from "@/lib/api-asis-edit";
import type { AsisDocument, AsisLine, GroupState, Mappings, MappingWrite, TobeDocument, TobeEditMark, TobeLine, TobeMergedTitleLine, TobeNode } from "@/lib/api-assign";
import type { Bundle } from "@/lib/api-bundles";
import type { TobeEditInput, TobeEditResult } from "@/lib/api-tobe-edit";
import { clearBundleStore, putBundle } from "@/lib/bundle-store";
import { LangProvider } from "@/lib/i18n";

const api = vi.hoisted(() => ({
  getBundleAsis: vi.fn(),
  getBundleTobe: vi.fn(),
  getBundleMappings: vi.fn(),
  getTobeNodeLines: vi.fn(),
  saveMappings: vi.fn(),
  undoMappings: vi.fn(),
  listJustificationPhrases: vi.fn(),
  listBundleJustifications: vi.fn(),
  replaceJustifications: vi.fn(),
  getRecommendations: vi.fn(),
}));
const editApi = vi.hoisted(() => ({ postTobeEdit: vi.fn(), undoTobeEdit: vi.fn() }));
const asisApi = vi.hoisted(() => ({ postAsisEdit: vi.fn(), undoAsisEdit: vi.fn() }));
// jsdom은 :focus-visible의 키보드 판단을 하지 않는다 - 키보드로 간 초점인지는 여기서 정한다(기본은 마우스로 누른 뒤 남은 포커스)
const keyboard = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/assign-keys", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/assign-keys")>()), hasKeyboardFocus: () => keyboard.on }));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...api }));
vi.mock("@/lib/api-tobe-edit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-tobe-edit")>()), ...editApi }));
vi.mock("@/lib/api-asis-edit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-asis-edit")>()), ...asisApi }));
vi.mock("@/lib/api-bundles", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-bundles")>()), getBundle: vi.fn(() => new Promise(() => {})) }));

const BUNDLE_ID = 7;
const BUNDLE: Bundle = {
  id: BUNDLE_ID, code: "BND-0007", title: "SYNTHETIC", output_lang: "en", my_role: "owner", n_asis_docs: 1, n_tobe_docs: 1, member_names: [],
  progress: { groups: 1, assigned: 0 }, updated_at: "2026-12-06T09:00:00+09:00", default_justification: "", members: [], revision: 5, can_manage_members: true, can_delete: true, n_documents: 0, n_mappings: 0,
};
const asisLine: AsisLine = { id: 20, kind: "sentence", lang: "en", text: "SYNTHETIC weigh the sample.", number: null, icon_tokens: [], block_seq: 1, xml_path: "" };
const ASIS: AsisDocument = { id: 1, doc_no: "SOP-QA-0115", version: "1.0", title: "Old weighing", last_edit_id: null, tables: [], groups: [{ id: 101, key: "7.1", heading_text: asisLine.text, n_content_lines: 1, lines: [asisLine] }] };
const node = (id: number, label: string, extra: Partial<TobeNode> = {}): TobeNode => ({
  id, parent_id: null, path: label, level: "clause", label, title: `SYNTHETIC clause ${label}`, title_fallback: false, is_section: true, n_lines: 3, head_text: "", demote_into: null, edited: null, ...extra,
});
const mark = (id: number, op: TobeEditMark["op"], actor = "qa.member"): TobeEditMark => ({ id, actor, at: "2026-12-06T10:30:00+09:00", op });
const DOC: TobeDocument = { id: 50, doc_no: "SOP-QA-0101", version: "1.0", title: "Weighing", kind: "SOP", nodes: [node(2, "1"), node(3, "2", { demote_into: { node_id: 2, kind: "previous" } }), node(4, "3", { demote_into: { node_id: 3, kind: "previous" } })], last_edit: null };
const tline = (id: number, edge: TobeLine["edge"], canPromote = true): TobeLine => ({
  id, node_id: 3, lang: "en", kind: "sentence", text: `SYNTHETIC line ${id}`, icon_tokens: [], edge, can_promote: canPromote, promote_reason: canPromote ? null : "first_line",
});
const LINES = [tline(301, "first", false), tline(302, null), tline(303, "last")];
const stateOf = (id: number): GroupState => ({ id, document_id: 1, state: "unassigned", targets: [], line_targets: null });
const mappings = (revision: number): Mappings => ({
  revision, rows: [], documents: [{ id: 1, targets: [] }], groups: [stateOf(101)], axis_undecided_asis: 0, unnamed_icons: 0, progress: { groups: 1, assigned: 0, split: 0, partial: 0, unassigned: 1 },
});
const applied = (revision: number, document: TobeDocument): TobeEditResult => ({ applied: true, changed: true, revision, moved_mappings: [], document });
const editCalls = () => editApi.postTobeEdit.mock.calls.map(([, body]) => body as TobeEditInput & { revision: number; base_edit_id: number | null });

let root: Root;
let host: HTMLElement;
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const flush = () => act(async () => {
  for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
});
const click = (testId: string) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const press = (code: string, key: string, init: KeyboardEventInit = {}) => act(async () => {
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...init }));
});
async function type(testId: string, value: string) {
  const input = find(testId) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
/** 섹션의 글을 펼치고 그 줄의 ⋯ 메뉴를 연다 */
async function openLineMenu(lineId: number) {
  if (find("assign-node-3-lines") === null) await click("assign-node-3-toggle");
  await flush();
  await click(`assign-tobe-line-${lineId}-menu`);
}
const isOff = (testId: string) => find(testId)?.getAttribute("aria-disabled") === "true";
/** 그 요소에서 글쇠를 누른다 - 화면(창의 글쇠 처리)이나 시트가 받았으면 기본 동작을 막는다 */
async function pressOn(testId: string, code: string, key: string): Promise<KeyboardEvent> {
  const event = new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true });
  await act(async () => find(testId)?.dispatchEvent(event));
  return event;
}

async function mount() {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(AssignBoard, { bundleId: BUNDLE_ID })));
  });
  await flush();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  keyboard.on = false;
  for (const mock of [...Object.values(api), ...Object.values(editApi), ...Object.values(asisApi)]) mock.mockReset();
  api.getBundleAsis.mockResolvedValue({ documents: [ASIS] });
  api.getBundleTobe.mockResolvedValue({ documents: [DOC] });
  api.getBundleMappings.mockResolvedValue(mappings(5));
  api.getTobeNodeLines.mockResolvedValue({ node_id: 3, lines: LINES });
  api.listJustificationPhrases.mockResolvedValue({ phrases: [] });
  api.listBundleJustifications.mockResolvedValue({ items: [], revision: 5 });
  api.getRecommendations.mockResolvedValue({ items: [], axis_relaxed: false, ai: { state: "off" } });
  clearBundleStore();
  putBundle(BUNDLE);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("To-be structure fix on the assign board", () => {
  it("menu items turn on from the server's demote_into, edge and line order, with the reason on the dimmed ones", async () => {
    await mount();
    await click("assign-node-2-menu");
    expect(isOff("assign-tobe-edit-demote")).toBe(true);
    expect(find("assign-tobe-edit-demote")?.dataset.tip).toBe("There is no section to merge into — no same-level section right before it and no parent section.");
    expect(isOff("assign-tobe-edit-relabel")).toBe(false);
    await click("assign-tobe-edit-demote"); // 꺼진 항목은 아무것도 보내지 않는다
    expect(editApi.postTobeEdit).not.toHaveBeenCalled();
    await press("Escape", "Escape");

    await click("assign-node-3-menu");
    expect(isOff("assign-tobe-edit-demote")).toBe(false);
    expect(find("assign-tobe-edit-demote")?.textContent).toBe("Merge into previous section");
    await press("Escape", "Escape");

    await openLineMenu(301);
    expect(find("assign-tobe-menu-line-301")).not.toBeNull();
    expect([isOff("assign-tobe-edit-promote"), isOff("assign-tobe-edit-move-prev"), isOff("assign-tobe-edit-move-next")]).toEqual([true, false, true]);
    expect(find("assign-tobe-edit-promote")?.dataset.tip).toBe("A section's first line cannot start a new section. The section would be left empty."); // 서버 can_promote의 까닭
    await press("Escape", "Escape");
    await openLineMenu(302);
    expect([isOff("assign-tobe-edit-promote"), isOff("assign-tobe-edit-move-prev"), isOff("assign-tobe-edit-move-next")]).toEqual([false, true, true]);
    await press("Escape", "Escape");
    await openLineMenu(303);
    expect([isOff("assign-tobe-edit-promote"), isOff("assign-tobe-edit-move-prev"), isOff("assign-tobe-edit-move-next")]).toEqual([false, true, false]);
    await click("assign-tobe-edit-move-next");
    await flush();
    expect(editCalls()).toEqual([{ document_id: 50, op: "move_lines", line_ids: [303], direction: "next", revision: 5, base_edit_id: null }]);
  });

  it("a first subsection's merge names its parent section from the server's demote_into and sends the same demote", async () => {
    // 윗섹션 번호는 화면의 마디 지도에서 읽는다(새 판정 아님) - 합칠 곳 자체는 서버가 보낸 값 그대로
    api.getBundleTobe.mockResolvedValue({ documents: [{ ...DOC, nodes: [DOC.nodes[0], DOC.nodes[1], node(4, "3", { demote_into: { node_id: 3, kind: "parent" } })] }] });
    editApi.postTobeEdit.mockResolvedValue(applied(6, DOC));
    await mount();
    await click("assign-node-4-menu");
    expect(isOff("assign-tobe-edit-demote")).toBe(false);
    expect(find("assign-tobe-edit-demote")?.textContent).toBe("Merge into parent section 2");
    await click("assign-tobe-edit-demote");
    await flush();
    expect(editCalls()).toEqual([{ document_id: 50, op: "demote", node_id: 4, revision: 5, base_edit_id: null }]);
  });

  it("starting a new section sends the typed number, then the tree shows the new section with its edited mark and the lines are read again", async () => {
    await mount();
    const added: TobeDocument = {
      ...DOC,
      last_edit: mark(11, "promote"),
      nodes: [DOC.nodes[0], node(3, "2", { demote_into: { node_id: 2, kind: "previous" }, edited: mark(11, "promote") }), node(9, "2.9", { path: "edit:11", demote_into: { node_id: 3, kind: "previous" }, edited: mark(11, "promote") }), DOC.nodes[2]],
    };
    editApi.postTobeEdit.mockResolvedValue(applied(6, added));
    api.getBundleMappings.mockResolvedValue(mappings(6));

    await openLineMenu(302);
    await click("assign-tobe-edit-promote");
    expect(find("assign-tobe-label-line")?.textContent).toBe("SYNTHETIC line 302");
    await type("assign-tobe-label-input", "2.9");
    await act(async () => find("assign-tobe-label-confirm")?.click());
    await flush();

    expect(editCalls()).toEqual([{ document_id: 50, op: "promote", line_ids: [302], label: "2.9", revision: 5, base_edit_id: null }]);
    expect(find("assign-node-9")).not.toBeNull();
    expect(find("assign-node-9-edited")?.dataset.op).toBe("promote");
    expect(find("assign-node-9-edited")?.dataset.tip).toBe("Structure fixed: new section started · qa.member · 12-06 10:30");
    expect(find("assign-node-2-edited")).toBeNull();
    expect(api.getBundleMappings).toHaveBeenCalledTimes(2); // 받은 수 · 옮긴 매핑은 서버가 다시 푼 값
    expect(api.getTobeNodeLines).toHaveBeenCalledTimes(2); // 펼친 글은 고친 뒤 다시 받는다

    // 다음 고침은 받은 판(마지막 고침 id)을 싣는다
    editApi.postTobeEdit.mockResolvedValue(applied(7, { ...added, last_edit: mark(12, "relabel") }));
    await click("assign-node-4-menu");
    await click("assign-tobe-edit-relabel");
    await type("assign-tobe-title-input", "SYNTHETIC definitions");
    await act(async () => find("assign-tobe-label-confirm")?.click());
    await flush();
    expect(editCalls()[1]).toEqual({ document_id: 50, op: "relabel", node_id: 4, title_en: "SYNTHETIC definitions", revision: 6, base_edit_id: 11 });
  });

  it("a merge that moves assignments asks first and is sent again with confirm", async () => {
    await mount();
    const asked: TobeEditResult = {
      applied: false, changed: false, revision: 5, document: null,
      moved_mappings: [
        { source_kind: "group", source_id: 101, from_node_id: 3, to_node_id: 2, mode: "moved" },
        { source_kind: "line", source_id: 20, from_node_id: 3, to_node_id: 2, mode: "same" },
      ],
    };
    const merged: TobeDocument = { ...DOC, last_edit: mark(12, "demote"), nodes: [node(2, "1", { edited: mark(12, "demote") }), DOC.nodes[2]] };
    editApi.postTobeEdit.mockResolvedValueOnce(asked).mockResolvedValueOnce(applied(6, merged));

    await click("assign-node-3-menu");
    await click("assign-tobe-edit-demote");
    await flush();
    expect(find("assign-tobe-confirm-text")?.textContent).toBe("2 group(s) sent to this section will move to section 1.");
    expect(api.getBundleMappings).toHaveBeenCalledTimes(1); // 쓰지 않았으니 다시 읽지 않는다
    await click("assign-tobe-confirm-confirm");
    await flush();

    expect(editCalls().map((call) => [call.op, call.node_id, call.confirm])).toEqual([["demote", 3, undefined], ["demote", 3, true]]);
    expect(find("assign-tobe-confirm")).toBeNull();
    expect(find("assign-node-3")).toBeNull();
    expect(find("assign-node-2-edited")?.dataset.op).toBe("demote");
  });

  it("the document menu undoes the last structure fix, asks when assignments move back, and says why when it is someone else's", async () => {
    await mount();
    await click("assign-tobe-doc-50-menu");
    expect(isOff("assign-tobe-edit-undo")).toBe(true); // 고침이 없는 문서
    await press("Escape", "Escape");

    api.getBundleTobe.mockResolvedValue({ documents: [{ ...DOC, last_edit: mark(11, "promote") }] });
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    const asked: TobeEditResult = { applied: false, changed: false, revision: 5, document: null, moved_mappings: [{ source_kind: "group", source_id: 101, from_node_id: 9, to_node_id: 3, mode: "moved" }] };
    editApi.undoTobeEdit.mockResolvedValueOnce(asked).mockResolvedValueOnce(applied(6, DOC));
    await click("assign-tobe-doc-50-menu");
    await click("assign-tobe-edit-undo");
    await flush();
    expect(find("assign-tobe-confirm-text")?.textContent).toBe("1 group(s) sent to this section will move to section 2.");
    await click("assign-tobe-confirm-confirm");
    await flush();
    expect(editApi.undoTobeEdit.mock.calls.map(([, body]) => body)).toEqual([
      { revision: 5, document_id: 50, base_edit_id: 11 },
      { revision: 5, document_id: 50, base_edit_id: 11, confirm: true },
    ]);

    // 남의 고침 - 409 undo_conflict의 까닭을 알리고 다시 읽는다
    api.getBundleTobe.mockResolvedValue({ documents: [{ ...DOC, last_edit: mark(13, "relabel", "other.member") }] });
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    const refused = new ApiError(409, "undo_conflict");
    refused.rule = { code: "undo_conflict", reason: "tobe_other_editor", edit_id: 13 };
    editApi.undoTobeEdit.mockRejectedValueOnce(refused);
    const reads = api.getBundleTobe.mock.calls.length;
    await click("assign-tobe-doc-50-menu");
    await click("assign-tobe-edit-undo");
    await flush();
    expect(listToasts().some((toast) => toast.text === "The last structure edit to this To-be document was made by someone else. You can only undo your own edits.")).toBe(true);
    expect(api.getBundleTobe.mock.calls.length).toBe(reads + 1);
  });

  it("a number the server cannot read reopens the number box with the reason", async () => {
    await mount();
    const missing = new ApiError(422, "tobe_label_invalid");
    missing.rule = { code: "tobe_label_invalid", level: "clause", reason: "missing" };
    editApi.postTobeEdit.mockRejectedValueOnce(missing).mockResolvedValueOnce(applied(6, { ...DOC, last_edit: mark(11, "promote") }));

    await openLineMenu(302);
    await click("assign-tobe-edit-promote");
    await act(async () => find("assign-tobe-label-confirm")?.click());
    await flush();
    expect(editCalls()[0]).toEqual({ document_id: 50, op: "promote", line_ids: [302], revision: 5, base_edit_id: null }); // 비우면 서버가 줄 앞 번호를 읽는다
    expect(find("assign-tobe-label-error")?.textContent).toBe("No number was found at the start of the line. Enter the number of the new section."); // 세부 문구 rule.tobe_label_invalid.missing
    expect(listToasts().some((toast) => toast.text.startsWith("No number was found"))).toBe(false); // 알림 대신 창
    await type("assign-tobe-label-input", "2.9");
    await act(async () => find("assign-tobe-label-confirm")?.click());
    await flush();
    expect(editCalls()[1].label).toBe("2.9");
  });
});

describe("Ctrl+Z on To-be structure fixes", () => {
  const MOVED: TobeDocument = { ...DOC, last_edit: mark(11, "move_lines") };
  const write = (revision: number): MappingWrite => ({ revision, changed: true, rows_changed: [], rows_deleted: [], documents: [], groups: [], unchanged: {} });
  const undoCalls = () => editApi.undoTobeEdit.mock.calls.map(([, body]) => body);
  /** 펼친 섹션 3의 끝 줄을 다음 섹션으로 보낸다 - 고친 뒤 그 문서의 마지막 고침은 11 */
  async function moveLastLine() {
    editApi.postTobeEdit.mockResolvedValueOnce(applied(6, MOVED));
    api.getBundleTobe.mockResolvedValue({ documents: [MOVED] });
    api.getBundleMappings.mockResolvedValue(mappings(6));
    await openLineMenu(303);
    await click("assign-tobe-edit-move-next");
    await flush();
  }
  const undo = async () => {
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    await flush();
  };

  it("undoes the last structure fix of that document with its current last edit", async () => {
    await mount();
    await moveLastLine();
    editApi.undoTobeEdit.mockResolvedValueOnce(applied(7, DOC));
    api.getBundleMappings.mockResolvedValue(mappings(7));
    await undo();

    expect(undoCalls()).toEqual([{ revision: 6, document_id: 50, base_edit_id: 11 }]);
    expect(api.undoMappings).not.toHaveBeenCalled();
  });

  it("goes back through a mapping save, an As-is edit and a structure fix in the reverse order", async () => {
    await mount();
    api.saveMappings.mockResolvedValueOnce(write(6));
    await click("assign-group-101");
    await press("Delete", "Delete");
    await flush();
    const asisApplied: AsisEditResult = { applied: true, changed: true, revision: 7, document: { ...ASIS, last_edit_id: 9 }, moved_mappings: [], question: null };
    asisApi.postAsisEdit.mockResolvedValueOnce(asisApplied);
    api.getBundleMappings.mockResolvedValue(mappings(7));
    if (find("assign-line-20") === null) await click("assign-group-101-toggle");
    await act(async () => find("assign-line-20")?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
    await click("assign-edit-line-not-start");
    await flush();
    expect(asisApi.postAsisEdit).toHaveBeenCalledTimes(1);
    editApi.postTobeEdit.mockResolvedValueOnce(applied(8, MOVED));
    api.getBundleMappings.mockResolvedValue(mappings(8));
    await openLineMenu(303);
    await click("assign-tobe-edit-move-next");
    await flush();

    editApi.undoTobeEdit.mockResolvedValueOnce(applied(9, DOC));
    asisApi.undoAsisEdit.mockResolvedValueOnce({ ...asisApplied, revision: 10, document: ASIS });
    api.undoMappings.mockResolvedValueOnce(write(11));
    await undo();
    await undo();
    await undo();

    const order = [editApi.undoTobeEdit, asisApi.undoAsisEdit, api.undoMappings].map((mock) => mock.mock.invocationCallOrder[0]);
    expect(order.every((at) => at !== undefined)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order); // To-be · As-is · 매핑 차례
    expect(undoCalls()).toEqual([{ revision: 8, document_id: 50, base_edit_id: 11 }]);
  });

  it("asks in the same window when assignments move back, then sends it again with confirm", async () => {
    await mount();
    await moveLastLine();
    const asked: TobeEditResult = { applied: false, changed: false, revision: 6, document: null, moved_mappings: [{ source_kind: "group", source_id: 101, from_node_id: 4, to_node_id: 3, mode: "moved" }] };
    editApi.undoTobeEdit.mockResolvedValueOnce(asked).mockResolvedValueOnce(applied(7, DOC));
    await undo();
    expect(find("assign-tobe-confirm-text")?.textContent).toBe("1 group(s) sent to this section will move to section 2.");
    await click("assign-tobe-confirm-confirm");
    await flush();

    expect(undoCalls()).toEqual([
      { revision: 6, document_id: 50, base_edit_id: 11 },
      { revision: 6, document_id: 50, base_edit_id: 11, confirm: true },
    ]);
    // 확인해 되돌린 고침은 기억에서 빠졌다 - 다음 Ctrl+Z는 매핑 되돌리기
    api.undoMappings.mockResolvedValueOnce(write(8));
    await undo();
    expect(editApi.undoTobeEdit).toHaveBeenCalledTimes(2);
    expect(api.undoMappings).toHaveBeenCalledTimes(1);
  });

  it("says why when someone else's fix is on top, and the next Ctrl+Z goes to the write before it (like As-is edits)", async () => {
    await mount();
    await moveLastLine();
    const refused = new ApiError(409, "undo_conflict");
    refused.rule = { code: "undo_conflict", reason: "tobe_other_editor", edit_id: 13 };
    editApi.undoTobeEdit.mockRejectedValue(refused);
    api.getBundleTobe.mockResolvedValue({ documents: [{ ...DOC, last_edit: mark(13, "relabel", "other.member") }] });
    await undo();
    expect(listToasts().some((toast) => toast.text === "The last structure edit to this To-be document was made by someone else. You can only undo your own edits.")).toBe(true);

    await undo();
    expect(undoCalls()).toEqual([{ revision: 6, document_id: 50, base_edit_id: 11 }]); // 막힌 구조 고침은 기억에서 빠졌다 - 같은 거절을 되풀이하지 않는다
    expect(api.undoMappings).toHaveBeenCalledTimes(1);
  });

  it("forgets the fix undone from the document head menu", async () => {
    await mount();
    await moveLastLine();
    editApi.undoTobeEdit.mockResolvedValueOnce(applied(7, DOC));
    api.getBundleTobe.mockResolvedValue({ documents: [DOC] });
    api.getBundleMappings.mockResolvedValue(mappings(7));
    await click("assign-tobe-doc-50-menu");
    await click("assign-tobe-edit-undo");
    await flush();
    expect(editApi.undoTobeEdit).toHaveBeenCalledTimes(1);

    api.undoMappings.mockResolvedValueOnce(write(8));
    await undo();
    expect(editApi.undoTobeEdit).toHaveBeenCalledTimes(1);
    expect(api.undoMappings).toHaveBeenCalledTimes(1);
  });
});

describe("keys and picks around the structure fix", () => {
  it("a mouse-opened ⋯ says it is expanded, and once closed its leftover focus hands keys to the board", async () => {
    await mount();
    expect(find("assign-node-3-menu")?.getAttribute("aria-expanded")).toBe("false");
    await click("assign-node-3-menu");
    expect(find("assign-node-3-menu")?.getAttribute("aria-expanded")).toBe("true");
    await press("Escape", "Escape");
    expect(find("assign-node-3-menu")?.getAttribute("aria-expanded")).toBe("false");
    await click("assign-tobe-doc-50-menu");
    expect(find("assign-tobe-doc-50-menu")?.getAttribute("aria-expanded")).toBe("true");
    await press("Escape", "Escape");

    // 메뉴가 닫혀 있으면 J(커서) · Enter(보내기)는 화면의 것 - ⋯가 삼키지 않는다
    expect((await pressOn("assign-node-3-menu", "KeyJ", "j")).defaultPrevented).toBe(true);
    expect((await pressOn("assign-node-3-menu", "Enter", "Enter")).defaultPrevented).toBe(true);
    expect(find(`assign-tobe-menu-node-3`)).toBeNull(); // 메뉴를 다시 열지 않았다
  });

  it("the document head is a button with its ⋯ beside it - a mouse-pressed head leaves Enter to the board and Space to the sheet", async () => {
    await mount();
    const head = find("assign-tobe-doc-50");
    expect(head?.tagName).toBe("BUTTON");
    expect(head?.querySelector("button")).toBeNull(); // 단추 안에 단추를 두지 않는다
    expect(head?.parentElement?.querySelector('[data-testid="assign-tobe-doc-50-menu"]')).not.toBeNull();
    expect(head?.getAttribute("aria-expanded")).toBe("true");

    expect((await pressOn("assign-tobe-doc-50", "Enter", "Enter")).defaultPrevented).toBe(true); // 화면의 보내기
    expect(find("assign-tobe-doc-50")?.getAttribute("aria-expanded")).toBe("true"); // 접지 않았다
    keyboard.on = true; // 키보드로 간 머리에서는 그 단추의 것 - 화면은 손대지 않고 브라우저가 단추를 누른다
    expect((await pressOn("assign-tobe-doc-50", "Enter", "Enter")).defaultPrevented).toBe(false);
    keyboard.on = false;
    expect((await pressOn("assign-tobe-doc-50", "Space", " ")).defaultPrevented).toBe(true); // 시트의 Space
    expect(find("assign-tobe-doc-50")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("a section gone from the received tree stops being the picked one, and a send refused for a merged section reads the tree again", async () => {
    await mount();
    const refused = new ApiError(422, "target_node_merged");
    refused.rule = { code: "target_node_merged", node_ids: [4] };
    api.saveMappings.mockRejectedValueOnce(refused);
    api.getBundleTobe.mockResolvedValue({ documents: [{ ...DOC, nodes: [DOC.nodes[0], DOC.nodes[1]] }] }); // 남이 4를 3에 합쳤다
    await click("assign-group-101");
    await click("assign-node-4");
    await click("assign-do-assign");
    await flush();

    expect(api.saveMappings).toHaveBeenCalledTimes(1);
    expect(listToasts().some((toast) => toast.text === "That section was merged into another section. The latest To-be tree is loaded.")).toBe(true);
    expect(api.getBundleTobe).toHaveBeenCalledTimes(2); // 문구대로 최신 나무를 다시 읽었다
    expect(find("assign-node-4")).toBeNull();
    await click("assign-group-101");
    await press("Enter", "Enter");
    await flush();
    expect(api.saveMappings).toHaveBeenCalledTimes(1); // 사라진 섹션으로 다시 보내지 않는다

    // 내가 합쳐 숨긴 섹션도 고른 섹션에서 빠진다
    await click("assign-node-3");
    editApi.postTobeEdit.mockResolvedValueOnce(applied(6, { ...DOC, last_edit: mark(12, "demote"), nodes: [node(2, "1", { edited: mark(12, "demote") })] }));
    api.getBundleMappings.mockResolvedValue(mappings(6));
    await click("assign-node-3-menu");
    await click("assign-tobe-edit-demote");
    await flush();
    expect(find("assign-node-3")).toBeNull();
    await click("assign-group-101");
    await press("Enter", "Enter");
    await flush();
    expect(api.saveMappings).toHaveBeenCalledTimes(1);
  });

  it("a merged section's title shows as a tagged line in its place, with no line menu", async () => {
    const merged: TobeMergedTitleLine = { id: null, node_id: 3, lang: "en", kind: "merged_title", text: "SYNTHETIC merged title", icon_tokens: [], merged_from: 9, hidden: false };
    api.getTobeNodeLines.mockResolvedValue({ node_id: 3, lines: [LINES[0], merged, LINES[1]] });
    await mount();
    await click("assign-node-3-toggle");
    await flush();

    const row = find("assign-tobe-merged-title-9-en");
    expect(row?.textContent).toBe("Merged titleSYNTHETIC merged title");
    const rows = [...(find("assign-node-3-lines")?.children ?? [])].map((child) => (child as HTMLElement).dataset.testid);
    expect(rows).toEqual(["assign-tobe-line-301", "assign-tobe-merged-title-9-en", "assign-tobe-line-302"]);
    expect(row?.querySelector("[data-testid$='-menu']")).toBeNull();
    expect(find("assign-tobe-line-301-menu")).not.toBeNull();
  });
});

describe("To-be groups started by hand (G2)", () => {
  const group = node(9, "4", { parent_id: 3, path: "2/edit:11", level: "line", is_section: false, title: "", hand_start: true, edited: mark(11, "start_group") });
  const grouped: TobeDocument = { ...DOC, last_edit: mark(11, "start_group"), nodes: [DOC.nodes[0], DOC.nodes[1], group, DOC.nodes[2]] };
  const groupLines: TobeLine[] = [
    { ...tline(301, "first", false), can_start_group: true },
    { ...tline(302, null), can_start_group: true },
    { ...tline(303, "last"), node_id: 9, can_start_group: false, start_group_reason: "first_line", starts_group: true },
  ];

  it("Start group here… sends the typed key for that line, and the hand-started group row carries ▸ key", async () => {
    api.getTobeNodeLines.mockResolvedValue({ node_id: 3, lines: LINES.map((line) => ({ ...line, can_start_group: true })) });
    editApi.postTobeEdit.mockResolvedValue(applied(6, grouped));
    await mount();

    await openLineMenu(302);
    expect(isOff("assign-tobe-edit-start-group")).toBe(false);
    expect(isOff("assign-tobe-edit-not-start")).toBe(true);
    await click("assign-tobe-edit-start-group");
    expect(find("assign-key-note")?.textContent).toBe("Splits this section from this line. The key becomes the Step No. in Excel, e.g. 4 (Appendix 4).");
    await type("assign-key-input", " 4 ");
    api.getTobeNodeLines.mockResolvedValue({ node_id: 3, lines: groupLines }); // 펼친 글은 고친 뒤 다시 받는다
    await act(async () => find("assign-key-confirm")?.click());
    await flush();

    expect(editCalls()).toEqual([{ document_id: 50, op: "start_group", line_ids: [302], key: "4", revision: 5, base_edit_id: null }]);
    expect(find("assign-node-9-hand")?.textContent).toBe("▸ 4");
  });

  it("a refused key opens the key window again with the reason", async () => {
    api.getTobeNodeLines.mockResolvedValue({ node_id: 3, lines: LINES.map((line) => ({ ...line, can_start_group: true })) });
    const taken = new ApiError(422, "group_key_taken");
    taken.rule = { code: "group_key_taken", key: "4" };
    editApi.postTobeEdit.mockRejectedValueOnce(taken);
    await mount();

    await openLineMenu(302);
    await click("assign-tobe-edit-start-group");
    await type("assign-key-input", "4");
    await act(async () => find("assign-key-confirm")?.click());
    await flush();

    expect(find("assign-key-error")?.textContent).toBe("This section already has a group with this key.");
    expect((find("assign-key-input") as HTMLInputElement).value).toBe("4");
  });

  it("Not a group start on a group's first line closes that group", async () => {
    api.getBundleTobe.mockResolvedValue({ documents: [grouped] });
    api.getTobeNodeLines.mockResolvedValue({ node_id: 3, lines: groupLines });
    editApi.postTobeEdit.mockResolvedValue(applied(6, DOC));
    await mount();
    await click("assign-node-3-toggle");
    await flush();
    await click("assign-node-9-toggle");
    await flush();

    await click("assign-tobe-line-303-menu");
    expect(isOff("assign-tobe-edit-not-start")).toBe(false);
    expect(isOff("assign-tobe-edit-start-group")).toBe(true);
    await click("assign-tobe-edit-not-start");
    await flush();

    expect(editCalls()).toEqual([{ document_id: 50, op: "drop_group", node_id: 9, revision: 5, base_edit_id: 11 }]);
  });});

describe("To-be Hide line and Show line (C2)", () => {
  it("Hide line and Show line are the As-is items: after a separator, on from the server's can_hide, Show line on a hidden line (C2)", async () => {
    // 묶음 출력 언어 en - 숨기기는 ko로, 보이기는 en으로(As-is와 같은 op lang)
    const lines: TobeLine[] = [
      { ...tline(302, null), can_hide: true },
      { ...tline(303, "last"), can_hide: false },
      { ...tline(304, null), lang: "ko", hidden: true, text: "SYNTHETIC 숨은 줄" },
    ];
    api.getTobeNodeLines.mockResolvedValue({ node_id: 3, lines });
    const hidden: TobeDocument = { ...DOC, last_edit: mark(11, "lang"), nodes: [DOC.nodes[0], node(3, "2", { demote_into: { node_id: 2, kind: "previous" }, edited: mark(11, "lang") }), DOC.nodes[2]] };
    editApi.postTobeEdit.mockResolvedValue(applied(6, hidden));
    await mount();

    await openLineMenu(303);
    expect(find("assign-tobe-edit-show")).toBeNull();
    expect(find("assign-tobe-edit-hide")?.textContent).toBe("Hide line");
    expect(find("assign-tobe-edit-hide")?.previousElementSibling?.getAttribute("role")).toBe("separator");
    expect(isOff("assign-tobe-edit-hide")).toBe(true);
    expect(find("assign-tobe-edit-hide")?.dataset.tip).toBe("The last line in the bundle language in this section or group — hiding it would show the other language instead");
    await click("assign-tobe-edit-hide"); // 꺼진 항목은 아무것도 보내지 않는다
    expect(editApi.postTobeEdit).not.toHaveBeenCalled();
    await press("Escape", "Escape");

    await openLineMenu(302);
    expect(isOff("assign-tobe-edit-hide")).toBe(false);
    api.getBundleMappings.mockResolvedValue(mappings(6));
    await click("assign-tobe-edit-hide");
    await flush();
    expect(editCalls()).toEqual([{ document_id: 50, op: "lang", line_ids: [302], value: "ko", revision: 5, base_edit_id: null }]);
    expect(find("assign-node-3-edited")?.dataset.tip).toBe("Structure fixed: line hidden or shown · qa.member · 12-06 10:30");

    expect(find("assign-tobe-line-304")).toBeNull(); // 숨은 줄은 숨은 줄 보기에서만
    await click("assign-hidden");
    await flush();
    await openLineMenu(304);
    expect(find("assign-tobe-edit-hide")).toBeNull();
    expect(find("assign-tobe-edit-show")?.textContent).toBe("Show line");
    // 숨은 줄은 Show line만 - 구조 고침 항목 · 구분선이 없다
    for (const item of ["promote", "start-group", "not-start", "move-prev", "move-next"]) expect(find(`assign-tobe-edit-${item}`), item).toBeNull();
    expect(find("assign-tobe-menu-line-304")?.querySelector('[role="separator"]')).toBeNull();
    await click("assign-tobe-edit-show");
    await flush();
    expect(editCalls()[1]).toEqual({ document_id: 50, op: "lang", line_ids: [304], value: "en", revision: 6, base_edit_id: 11 });
  });
});
