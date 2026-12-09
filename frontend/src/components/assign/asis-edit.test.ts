// 배정 화면의 As-is 손질을 jsdom에 그려 가짜 API로 본다 - ⚠ 칩에서 Not a group start, Shift 범위 → Move to group → Ctrl+Z(마지막 쓰기가 손질이면
// 손질을, 아니면 매핑 저장을 되돌린다), 매핑이 옮겨지는 손질의 확인, 표 머리 줄의 표 도구, 나누기 창, 숨은 줄 보기, 다른 사람이 먼저 손질했을 때(B3).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AssignBoard } from "@/components/assign/assign-board";
import { listToasts } from "@/components/ui/toast";
import type { AsisEditInput, AsisEditResult } from "@/lib/api-asis-edit";
import type { AsisDocument, AsisGroup, AsisLine, GroupState, Mappings, MappingWrite, TobeDocument } from "@/lib/api-assign";
import { ApiError } from "@/lib/api";
import type { Bundle } from "@/lib/api-bundles";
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
const editApi = vi.hoisted(() => ({ postAsisEdit: vi.fn(), undoAsisEdit: vi.fn(), getSentenceCuts: vi.fn() }));
vi.mock("@/lib/api-assign", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-assign")>()), ...api }));
vi.mock("@/lib/api-asis-edit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-asis-edit")>()), ...editApi }));
vi.mock("@/lib/api-bundles", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-bundles")>()), getBundle: vi.fn(() => new Promise(() => {})) }));

const BUNDLE_ID = 7;
const BUNDLE: Bundle = {
  id: BUNDLE_ID, code: "BND-0007", title: "SYNTHETIC", output_lang: "en", my_role: "owner", n_asis_docs: 1, n_tobe_docs: 1, member_names: [],
  progress: { groups: 3, assigned: 0 }, updated_at: "2026-12-04T09:00:00+09:00", default_justification: "", members: [], revision: 5, can_manage_members: true, can_delete: true, n_documents: 0, n_mappings: 0,
};
const line = (id: number, text: string, extra: Partial<AsisLine> = {}): AsisLine => ({ id, kind: "sentence", lang: "en", text, number: null, icon_tokens: [], block_seq: id, xml_path: "", ...extra });
const group = (id: number, key: string, lines: AsisLine[], extra: Partial<AsisGroup> = {}): AsisGroup => ({ id, key, heading_text: lines[0]?.text ?? "", n_content_lines: lines.length, lines, ...extra });
const BREAK = { line_id: 30, text: "1. Purpose", table_index: null, prev_line_id: 21, prev_text: "15.0", prev_key: "15.0", prev_table_index: 0 };
const DOC: AsisDocument = {
  id: 1, doc_no: "SOP-QA-0115", version: "1.0", title: "Spectrometer use", last_edit_id: null,
  tables: [{ index: 0, parent_index: null, n_rows: 2, n_cols: 2, read_as: "paragraphs", read_as_auto: "paragraphs", xml_path: "" }],
  groups: [
    group(101, "(front)", [line(20, "Document No.", { kind: "cell", table_index: 0 })]),
    group(102, "15.0", [line(21, "15.0", { kind: "cell", table_index: 0 })]),
    group(103, "1", [line(30, "1. Purpose", { kind: "heading", number: "1.", can_hide: true }), line(31, "This procedure defines the use.", { can_hide: true })], { breaks: [BREAK] }),
    // can_hide는 서버가 보낸다(line_hide.can_hide_lines) - 다른 출력 언어 줄이 남는 줄에만
    group(104, "4.1", [line(40, "4.1 Responsibilities", { kind: "heading", number: "4.1", can_hide: true }), ...[41, 42, 43, 44, 45].map((id) => line(id, `• Synthetic duty ${id}.`, { number: "•", can_hide: true }))]),
  ],
};
const TOBE: TobeDocument[] = [
  { id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI", nodes: [{ id: 2, parent_id: null, path: "ch2", level: "chapter", label: "Chapter 2", title: "Weighing", title_fallback: false, is_section: true, n_lines: 1, head_text: "" }] },
];
const stateOf = (id: number): GroupState => ({ id, document_id: 1, state: "unassigned", targets: [], line_targets: null });
const mappings = (revision: number, document: AsisDocument = DOC): Mappings => {
  const groups = document.groups.map((item) => stateOf(item.id));
  return { revision, rows: [], documents: [{ id: 1, targets: [] }], groups, axis_undecided_asis: 0, unnamed_icons: 0, progress: { groups: groups.length, assigned: 0, split: 0, partial: 0, unassigned: groups.length } };
};
/** 손질이 받아들여진 응답 - 바뀐 문서와 새 revision */
const applied = (revision: number, document: AsisDocument): AsisEditResult => ({ applied: true, changed: true, revision, document, moved_mappings: [], question: null });
/** 409 revision_conflict - 어긋난 대상(묶음 revision이면 bundle, 그 문서의 마지막 손질 id면 asis_document) */
const conflict = (entity: "bundle" | "asis_document", current: number): ApiError => {
  const error = new ApiError(409, "revision_conflict");
  error.rule = { code: "revision_conflict", conflicts: [{ entity, id: entity === "bundle" ? BUNDLE_ID : 1, current_revision: current }] };
  return error;
};
const editCalls = () => editApi.postAsisEdit.mock.calls.map(([, body]) => body as AsisEditInput & { revision: number; base_edit_id: number | null });

let root: Root;
let host: HTMLElement;
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const groupIds = () => [...host.querySelectorAll<HTMLElement>(".asg-group")].map((el) => Number(el.dataset.testid?.replace("assign-group-", "")));
const flush = () => act(async () => {
  for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
});
const click = (testId: string, init: MouseEventInit = {}) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init })));
const rightClick = (testId: string) => act(async () => find(testId)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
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

async function mount() {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(AssignBoard, { bundleId: BUNDLE_ID })));
  });
  await flush();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  for (const mock of [...Object.values(api), ...Object.values(editApi)]) mock.mockReset();
  api.getBundleAsis.mockResolvedValue({ documents: [DOC] });
  api.getBundleTobe.mockResolvedValue({ documents: TOBE });
  api.getBundleMappings.mockResolvedValue(mappings(5));
  api.listJustificationPhrases.mockResolvedValue({ phrases: [] });
  api.listBundleJustifications.mockResolvedValue({ items: [], revision: 5 });
  api.getRecommendations.mockResolvedValue({ items: [], axis_relaxed: false, ai: { state: "off" } });
  editApi.getSentenceCuts.mockResolvedValue({ cuts: [] });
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

describe("As-is edit tools on the assign board", () => {
  it("the ⚠ chip shows both lines and Not a group start on the earlier line takes the group away", async () => {
    await mount();
    expect(find("assign-group-103-break")?.dataset.count).toBe("1"); // 서버가 센 ⚠만 그린다
    expect(find("assign-group-104-break")).toBeNull();
    expect(find("assign-break-notice")?.dataset.count).toBe("1");
    const merged: AsisDocument = { ...DOC, last_edit_id: 9, groups: [group(101, "(front)", [...DOC.groups[0].lines, line(21, "15.0", { kind: "cell", table_index: 0, key_start: "" })]), { ...DOC.groups[2], breaks: undefined }, DOC.groups[3]] };
    editApi.postAsisEdit.mockResolvedValue(applied(6, merged));
    api.getBundleMappings.mockResolvedValue(mappings(6, merged));

    await click("assign-group-103-break");
    expect(find("assign-break-prev-text")?.textContent).toBe("15.0");
    expect(find("assign-break-here-text")?.textContent).toBe("1. Purpose");
    expect(find("assign-break-prev-close-table")).not.toBeNull(); // 표 안 줄이면 표째 도구도 있다
    await click("assign-break-prev-close");
    await flush();

    expect(editCalls()).toEqual([{ document_id: 1, line_ids: [21], op: "key_start", value: "", revision: 5, base_edit_id: null }]);
    expect(groupIds()).toEqual([101, 103, 104]); // 묶음 수가 하나 줄었다
    expect(find("assign-group-103-break")).toBeNull();
    expect(find("assign-break-notice")).toBeNull();
    expect(api.getBundleMappings).toHaveBeenCalledTimes(2); // 묶음 상태는 서버가 다시 푼 값을 읽는다
    expect(find("assign-break-dialog")).toBeNull();
    expect(find("assign-filter-breaks")).toBeNull(); // 번호 튐이 없으면 거름 칩도 숨는다
  });

  it("the Number jumps chip and the strip notice show only the jump groups, J/K go between them, and the ⚠ tells the jump", async () => {
    const twoJumps: AsisDocument = { ...DOC, groups: [...DOC.groups.slice(0, 3), { ...DOC.groups[3], breaks: [{ ...BREAK, line_id: 40, text: "4.1 Responsibilities", prev_key: "9.9" }] }] };
    api.getBundleAsis.mockResolvedValue({ documents: [twoJumps] });
    api.getBundleMappings.mockResolvedValue(mappings(5, twoJumps));
    await mount();
    const cursor = () => host.querySelector<HTMLElement>(".asg-group[data-cursor]")?.dataset.testid;

    expect(find("assign-filter-breaks")?.textContent).toBe("Number jumps2");
    expect(find("assign-break-notice")?.dataset.count).toBe("2"); // 칩 수 = 알림 수
    expect(find("assign-group-103-break")?.dataset.tip).toContain("15.0 → 1"); // 까닭은 서버가 보낸 앞 번호 → 이 번호

    await click("assign-filter-breaks");
    expect(find("assign-filter-breaks")?.getAttribute("aria-pressed")).toBe("true");
    expect(groupIds()).toEqual([103, 104]); // 번호 튐 묶음만 - 나머지는 ⋯ n hidden
    expect(find("assign-asis-gap-101")).not.toBeNull();
    await press("KeyJ", "j");
    expect(cursor()).toBe("assign-group-103");
    await press("KeyJ", "j");
    expect(cursor()).toBe("assign-group-104");
    await press("KeyK", "k");
    expect(cursor()).toBe("assign-group-103");

    await click("assign-filter-all");
    await click("assign-group-101");
    expect(cursor()).toBe("assign-group-101");
    await click("assign-break-notice-open"); // 알림 = 거름 켜기 + 첫 번호 튐으로
    expect(find("assign-filter-breaks")?.getAttribute("aria-pressed")).toBe("true");
    expect(cursor()).toBe("assign-group-103");
    expect(groupIds()).toEqual([103, 104]);
    expect(find("assign-break-dialog")).toBeNull(); // 견주기 창은 줄의 ⚠가 연다
  });

  it("a Shift range of lines goes to a group as a span, and Ctrl+Z undoes the edit before the mapping save", async () => {
    await mount();
    api.saveMappings.mockResolvedValue({ revision: 6, changed: true, rows_changed: [], rows_deleted: [], documents: [], groups: [], unchanged: {} } satisfies MappingWrite);
    await click("assign-group-104");
    await press("Delete", "Delete"); // 매핑 저장 하나(Deleted)
    await flush();
    const moved: AsisDocument = { ...DOC, last_edit_id: 12, groups: [...DOC.groups.slice(0, 3), group(104, "4.1", DOC.groups[3].lines.slice(0, 3)), group(105, "4.3", DOC.groups[3].lines.slice(3).map((item) => ({ ...item, key_pin: "4.3" })))] };
    editApi.postAsisEdit.mockResolvedValue(applied(7, moved));
    api.getBundleMappings.mockResolvedValue(mappings(7, moved));

    // 고른 104의 줄은 저절로 열려 있다(사용자 요청 2026-12-05 P3 - 점을 누르면 닫힌다)
    await click("assign-line-43");
    await click("assign-line-43"); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
    await click("assign-line-45", { shiftKey: true });
    await rightClick("assign-line-44"); // 고른 범위 위에서 메뉴를 연다 - 고름은 그대로다
    expect(host.querySelectorAll(".asg-line[data-selected]")).toHaveLength(3);
    await click("assign-edit-line-move");
    expect(find("assign-key-dialog")?.textContent).toContain("Lines · 3");
    expect(find("assign-key-confirm")?.hasAttribute("disabled")).toBe(true); // 빈 열쇠로는 보내지 않는다
    await type("assign-key-input", " 4.3 ");
    await click("assign-key-confirm");
    await flush();

    expect(editCalls()).toEqual([{ document_id: 1, line_ids: [43, 45], span: true, op: "key_pin", value: "4.3", revision: 6, base_edit_id: null }]);
    expect(groupIds()).toEqual([101, 102, 103, 104, 105]);
    expect(find("assign-line-43")).toBeNull(); // 옮긴 줄은 새 묶음으로 갔다(펼친 묶음 104에는 없다)

    editApi.undoAsisEdit.mockResolvedValue(applied(8, { ...DOC, last_edit_id: null }));
    api.getBundleMappings.mockResolvedValue(mappings(8));
    api.undoMappings.mockResolvedValue({ revision: 9, changed: true, rows_changed: [], rows_deleted: [], documents: [], groups: [], unchanged: {} } satisfies MappingWrite);
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();

    // 마지막 쓰기가 손질이라 손질을 되돌린다 - 그 문서의 마지막 손질 id를 싣는다
    expect(editApi.undoAsisEdit.mock.calls.map(([, body]) => body)).toEqual([{ revision: 7, document_id: 1, base_edit_id: 12 }]);
    expect(api.undoMappings).not.toHaveBeenCalled();
    expect(groupIds()).toEqual([101, 102, 103, 104]);

    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    expect(api.undoMappings).toHaveBeenCalledTimes(1); // 그 앞의 쓰기는 매핑 저장이다
    expect(editApi.undoAsisEdit).toHaveBeenCalledTimes(1);
  });

  it("Hide line on a Shift range sends the picked lines themselves, not a span - their language becomes the other one", async () => {
    await mount();
    editApi.postAsisEdit.mockResolvedValue(applied(6, { ...DOC, last_edit_id: 2 }));
    await click("assign-group-104-toggle");
    await click("assign-line-43");
    await click("assign-line-43"); // 줄은 두 번 눌러야 따로 고른다(사용자 요청 2026-12-07)
    await click("assign-line-45", { shiftKey: true });
    await rightClick("assign-line-44");
    await click("assign-edit-line-hide");
    await flush();

    // 범위로 보내면 그 사이의 숨은 번역 줄까지 바뀐다 - 고른 줄 셋만 싣는다
    expect(editCalls()).toEqual([{ document_id: 1, line_ids: [43, 44, 45], op: "lang", value: "ko", revision: 5, base_edit_id: null }]);
  });

  it("an edit that would move an assignment asks first and is sent again with confirm", async () => {
    await mount();
    const asked: AsisEditResult = {
      applied: false, changed: true, revision: 5, document: null, question: null,
      moved_mappings: [{ from_key: "15.0", to_key: "(front)", mode: "moved", lines: 0, targets: [{ kind: "node", node_id: 2 }] }],
    };
    editApi.postAsisEdit.mockResolvedValueOnce(asked).mockResolvedValueOnce(applied(6, { ...DOC, last_edit_id: 3 }));

    await rightClick("assign-group-102");
    await click("assign-edit-group-not-start");
    await flush();

    expect(find("assign-moved-15.0")?.textContent).toBe("Group 15.0's assignment (→ WI-QA-0201 › Chapter 2) moves to group (front), where its first line goes.");
    expect(api.getBundleMappings).toHaveBeenCalledTimes(1); // 쓰지 않았으니 다시 읽지 않는다
    await click("assign-edit-confirm-confirm");
    await flush();

    expect(editCalls().map((call) => [call.group_ids, call.op, call.value, call.confirm])).toEqual([[[102], "key_start", "", undefined], [[102], "key_start", "", true]]);
    expect(editCalls()[1].base_edit_id).toBeNull();
    expect(find("assign-edit-confirm")).toBeNull();
  });

  it("a table head row carries the table tools, and an edit that changes nothing only tells", async () => {
    await mount();
    editApi.postAsisEdit.mockResolvedValue({ applied: true, changed: false, revision: 5, document: DOC, moved_mappings: [], question: null } satisfies AsisEditResult);
    await click("assign-group-101-toggle");
    expect(find("assign-table-0")?.textContent).toBe("Table 2 × 2 · Paragraphs");

    await click("assign-table-0-menu");
    expect(find("assign-edit-table-start")).toBeNull(); // 표 전체에는 "여기서 시작"이 없다
    expect(find("assign-edit-table-read-rows")).not.toBeNull();
    expect(find("assign-edit-table-read-heading")).toBeNull(); // 띠 표가 아니다
    await click("assign-edit-table-read-rows");
    await flush();

    expect(editCalls()).toEqual([{ document_id: 1, table_index: 0, op: "read_as", value: "rows", revision: 5, base_edit_id: null }]);
    expect(listToasts().some((toast) => toast.text === "Nothing to change there.")).toBe(true);
    expect(api.getBundleMappings).toHaveBeenCalledTimes(1);
  });

  it("Split sends the caret place, Join sends the line and its next, and the document menu undoes its last edit", async () => {
    api.getBundleAsis.mockResolvedValue({ documents: [{ ...DOC, last_edit_id: 4 }] });
    await mount();
    editApi.postAsisEdit.mockResolvedValue(applied(6, { ...DOC, last_edit_id: 5 }));
    editApi.undoAsisEdit.mockResolvedValue(applied(7, { ...DOC, last_edit_id: 4 }));
    api.getBundleMappings.mockResolvedValue(mappings(6)); // 손질 뒤에 다시 읽는 매핑은 새 revision이다
    await click("assign-group-103-toggle");

    await rightClick("assign-line-31");
    await click("assign-edit-line-split");
    expect(find("assign-split-confirm")?.hasAttribute("disabled")).toBe(true); // 자리를 고르기 전
    const text = find("assign-split-text") as HTMLTextAreaElement;
    await act(async () => {
      text.setSelectionRange(5, 5);
      text.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(find("assign-split-front")?.textContent).toBe("This");
    expect(find("assign-split-back")?.textContent).toBe("procedure defines the use.");
    await click("assign-split-confirm");
    await flush();
    await rightClick("assign-line-30");
    await click("assign-edit-line-join");
    await flush();
    await click("assign-doc-1-menu");
    await click("assign-edit-document-undo");
    await flush();

    expect(editCalls().map((call) => [call.op, call.line_ids, call.at, call.base_edit_id])).toEqual([["split", [31], 5, 4], ["join", [30, 31], undefined, 5]]);
    expect(editApi.undoAsisEdit.mock.calls.map(([, body]) => body)).toEqual([{ revision: 6, document_id: 1, base_edit_id: 5 }]);
    expect(find("assign-split-sentences")).toBeNull(); // 문장이 하나면(서버 cuts 빈 목록) 문장마다 나누기 단추가 없다
  });

  it("Split by sentence shows the server cuts as pieces, sends them as one edit and Ctrl+Z takes it back once", async () => {
    const text = "This procedure defines the use. It applies to Plant A. Keep the records.";
    const cuts = [text.indexOf("It"), text.indexOf("Keep")];
    const many: AsisDocument = { ...DOC, last_edit_id: 4, groups: DOC.groups.map((item) => (item.id === 103 ? group(103, "1", [item.lines[0], line(31, text)], { breaks: [BREAK] }) : item)) };
    api.getBundleAsis.mockResolvedValue({ documents: [many] });
    editApi.getSentenceCuts.mockResolvedValue({ cuts });
    await mount();
    editApi.postAsisEdit.mockResolvedValue(applied(6, { ...many, last_edit_id: 5 }));
    editApi.undoAsisEdit.mockResolvedValue(applied(7, many));
    api.getBundleMappings.mockResolvedValue(mappings(6));
    await click("assign-group-103-toggle");

    await rightClick("assign-line-31");
    await click("assign-edit-line-split");
    await flush();
    expect(editApi.getSentenceCuts.mock.calls).toEqual([[BUNDLE_ID, 31]]); // 창을 열 때만 묻는다
    expect(find("assign-split-sentences")?.textContent).toBe("Split by sentence · 3 pieces");
    await click("assign-split-sentences");
    expect(find("assign-split-preview")?.dataset.pieces).toBe("3");
    expect(["assign-split-piece-0", "assign-split-piece-1", "assign-split-piece-2"].map((id) => find(id)?.textContent)).toEqual(["This procedure defines the use.", "It applies to Plant A.", "Keep the records."]);
    // 글 안을 누르면 한 자리 나누기로 돌아가고, 문장마다 나누기를 다시 누르면 조각 셋
    const area = find("assign-split-text") as HTMLTextAreaElement;
    await act(async () => {
      area.setSelectionRange(5, 5);
      area.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(find("assign-split-piece-0")).toBeNull();
    expect(find("assign-split-front")?.textContent).toBe("This");
    await click("assign-split-sentences");
    await click("assign-split-confirm");
    await flush();
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();

    expect(editCalls().map((call) => [call.op, call.line_ids, call.at, call.cuts])).toEqual([["split", [31], undefined, cuts]]);
    expect(editApi.undoAsisEdit.mock.calls.map(([, body]) => body)).toEqual([{ revision: 6, document_id: 1, base_edit_id: 5 }]); // 되돌리기 한 번
  });

  it("Hidden lines reads the As-is again with the other language and noise, dimmed with their own menu", async () => {
    await mount();
    const hidden: AsisDocument = {
      ...DOC,
      groups: [group(103, "1", [line(30, "1. Purpose"), line(32, "목적", { lang: "ko", hidden: true })])],
      ungrouped_lines: [line(10, "Contents ..... 3", { hidden: true, is_noise: true, noise_kind: "toc", part: "body" })],
    };
    api.getBundleAsis.mockResolvedValue({ documents: [hidden] });
    api.getBundleMappings.mockResolvedValue(mappings(5, hidden));
    editApi.postAsisEdit.mockResolvedValue(applied(6, hidden));

    await click("assign-hidden"); // 띠의 숨은 줄 단추 하나가 두 Tree를 함께 켠다
    await flush();
    expect(api.getBundleAsis.mock.calls.at(-1)?.[2]).toBe(true);
    // To-be · 매핑은 숨은 줄과 상관없어 다시 읽지 않는다(넘김 L1)
    expect(api.getBundleTobe).toHaveBeenCalledTimes(1);
    expect(api.getBundleMappings).toHaveBeenCalledTimes(1);
    expect(find("assign-hidden")?.getAttribute("aria-pressed")).toBe("true");
    expect(find("assign-doc-1-ungrouped")?.textContent).toContain("Contents ..... 3");

    await click("assign-group-103-toggle");
    expect(find("assign-line-32")?.dataset.hidden).toBe("");
    await click("assign-line-10-menu");
    expect(find("assign-edit-line-split")).toBeNull(); // 숨은 줄은 언어 · 잡음만 고친다
    await click("assign-edit-line-noise");
    await flush();

    expect(editCalls()).toEqual([{ document_id: 1, line_ids: [10], op: "noise", value: false, revision: 5, base_edit_id: null }]);
    expect(editApi.postAsisEdit.mock.calls[0][2]).toBe(true); // 응답의 문서도 숨은 줄 보기로 받는다
  });

  it("Hide line stays off without the server's can_hide (the group's last line in the bundle language), and Show line on a hidden line sends the bundle language", async () => {
    await mount();
    const hidden: AsisDocument = { ...DOC, groups: [group(103, "1", [line(30, "1. Purpose"), line(32, "목적", { lang: "ko", hidden: true })])] };
    api.getBundleAsis.mockResolvedValue({ documents: [hidden] });
    api.getBundleMappings.mockResolvedValue(mappings(5, hidden));
    editApi.postAsisEdit.mockResolvedValue(applied(6, hidden));
    await click("assign-hidden");
    await flush();
    await click("assign-group-103-toggle");

    // 출력 언어 줄이 다 빠지면 서버가 다른 언어로 대신 보여 숨긴 줄이 다시 선다 - 서버가 can_hide를 싣지 않았다, 꺼진 까닭은 거절 문구(묶음째 빼려면 N/A)
    await rightClick("assign-line-30");
    expect(find("assign-edit-line-hide")?.getAttribute("aria-disabled")).toBe("true");
    expect(find("assign-edit-line-hide")?.dataset.tip).toContain("N/A");
    await click("assign-edit-line-hide");
    expect(editCalls()).toEqual([]);
    await click("assign-line-32-menu");
    expect(find("assign-edit-line-hide")).toBeNull();
    await click("assign-edit-line-show");
    await flush();

    expect(editCalls()).toEqual([{ document_id: 1, line_ids: [32], op: "lang", value: "en", revision: 5, base_edit_id: null }]);
  });

  it("Hidden lines off goes back to the As-is read before it without asking the server again", async () => {
    await mount();
    const nAsis = api.getBundleAsis.mock.calls.length;
    const hidden: AsisDocument = { ...DOC, groups: [group(103, "1", [line(30, "1. Purpose"), line(32, "목적", { lang: "ko", hidden: true })])] };
    api.getBundleAsis.mockResolvedValue({ documents: [hidden] });

    await click("assign-hidden");
    await flush();
    await click("assign-group-103-toggle");
    expect(find("assign-line-32")).not.toBeNull();
    await click("assign-hidden");
    await act(() => new Promise((resolve) => setTimeout(resolve, 250))); // 흐려진 뒤 빠진다(HIDDEN_FADE_MS)

    expect(api.getBundleAsis).toHaveBeenCalledTimes(nAsis + 1);
    expect(find("assign-hidden")?.getAttribute("aria-pressed")).toBe("false");
    expect(find("assign-line-32")).toBeNull();
  });

  it("an edit refused because someone else edited the document first is not sent again - the board reads again and tells", async () => {
    await mount();
    editApi.postAsisEdit.mockRejectedValueOnce(conflict("asis_document", 13)).mockResolvedValue(applied(6, { ...DOC, last_edit_id: 14 }));
    api.getBundleAsis.mockResolvedValue({ documents: [{ ...DOC, last_edit_id: 13 }] }); // B의 손질이 든 문서
    await click("assign-group-104-toggle");
    await rightClick("assign-line-44");
    await click("assign-edit-line-hide");
    await flush();
    await flush();

    // 새로 읽은 판(13)을 붙여 다시 보내면 A가 보지 못한 B의 결과 위에 손질이 앉는다 - 한 번만 보낸다
    expect(editCalls().map((call) => call.base_edit_id)).toEqual([null]);
    expect(api.getBundleAsis).toHaveBeenCalledTimes(2);
    expect(listToasts().some((toast) => toast.text === "Someone changed this first. The latest version is loaded; try again.")).toBe(true);
  });

  it("an edit that only met a newer bundle revision goes again with the document edit id it was queued on", async () => {
    await mount();
    editApi.postAsisEdit.mockRejectedValueOnce(conflict("bundle", 8)).mockResolvedValue(applied(9, { ...DOC, last_edit_id: 3 }));
    api.getBundleMappings.mockResolvedValue(mappings(8));
    api.getBundleAsis.mockResolvedValue({ documents: [{ ...DOC, last_edit_id: 2 }] }); // 다시 읽은 사이에 문서의 판이 바뀌었다
    await click("assign-group-104-toggle");
    await rightClick("assign-line-44");
    await click("assign-edit-line-hide");
    await flush();
    await flush();

    // revision만 새로 읽은 값으로 - 판은 줄에 설 때 본 값(null) 그대로라 서버가 B의 손질을 알아본다
    expect(editCalls().map((call) => [call.revision, call.base_edit_id])).toEqual([[5, null], [8, null]]);
  });

  it("Ctrl+Z on my edit sent on a stale view keeps that edit to undo - the next Ctrl+Z tries it again, not the mapping save", async () => {
    await mount();
    editApi.postAsisEdit.mockResolvedValue(applied(6, { ...DOC, last_edit_id: 9 }));
    api.getBundleMappings.mockResolvedValue(mappings(6));
    await click("assign-group-104-toggle");
    await rightClick("assign-line-44");
    await click("assign-edit-line-hide");
    await flush();
    editApi.undoAsisEdit.mockRejectedValueOnce(conflict("asis_document", 13)).mockResolvedValue(applied(7, { ...DOC, last_edit_id: null }));
    api.getBundleAsis.mockResolvedValue({ documents: [{ ...DOC, last_edit_id: 9 }] });
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    await flush();
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    await flush();

    // 판이 낡아 거절된 되돌리기는 다시 읽으면 될 수 있다 - 기억에서 빼면 다음 Ctrl+Z가 그 앞의 매핑 저장을 되돌린다
    expect(editApi.undoAsisEdit).toHaveBeenCalledTimes(2);
    expect(api.undoMappings).not.toHaveBeenCalled();
  });

  it("Ctrl+Z refused because the last As-is edit is someone else's says so", async () => {
    await mount();
    editApi.postAsisEdit.mockResolvedValue(applied(6, { ...DOC, last_edit_id: 9 }));
    api.getBundleMappings.mockResolvedValue(mappings(6));
    await click("assign-group-104-toggle");
    await rightClick("assign-line-44");
    await click("assign-edit-line-hide");
    await flush();
    const refused = new ApiError(409, "undo_conflict");
    refused.rule = { code: "undo_conflict", edit_id: 13, reason: "other_editor" };
    editApi.undoAsisEdit.mockRejectedValueOnce(refused);
    await press("KeyZ", "z", { ctrlKey: true });
    await flush();
    await flush();

    expect(listToasts().some((toast) => toast.text === "The last edit to this As-is document was made by someone else. You can only undo your own edits.")).toBe(true);
  });

  it("after one edit is refused on a stale document, the edits queued on the same stale view are dropped with it - one read, not one per edit", async () => {
    await mount();
    let rejectFirst: (error: unknown) => void = () => {};
    editApi.postAsisEdit
      .mockImplementationOnce(() => new Promise<AsisEditResult>((_, reject) => { rejectFirst = reject; }))
      .mockResolvedValue(applied(7, { ...DOC, last_edit_id: 14 }));
    await click("assign-group-104-toggle");
    await rightClick("assign-line-44");
    await click("assign-edit-line-hide");
    await rightClick("assign-line-45");
    await click("assign-edit-line-hide");
    await rightClick("assign-line-43");
    await click("assign-edit-line-hide");
    await flush();
    api.getBundleAsis.mockResolvedValue({ documents: [{ ...DOC, last_edit_id: 13 }] });
    await act(async () => rejectFirst(conflict("asis_document", 13)));
    await flush();
    await flush();

    expect(editCalls().map((call) => call.line_ids)).toEqual([[44]]);
    expect(api.getBundleAsis).toHaveBeenCalledTimes(2); // 처음 읽기 + 거절 뒤 한 번
    expect(listToasts().filter((toast) => toast.text === "Someone changed this first. The latest version is loaded; try again.")).toHaveLength(1);
  });

  it("two edits queued on the same document chain - the second goes on the edit id the first one made", async () => {
    await mount();
    let resolveFirst: (result: AsisEditResult) => void = () => {};
    editApi.postAsisEdit
      .mockImplementationOnce(() => new Promise<AsisEditResult>((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValue(applied(7, { ...DOC, last_edit_id: 10 }));
    await click("assign-group-104-toggle");
    await rightClick("assign-line-44");
    await click("assign-edit-line-hide");
    await rightClick("assign-line-45");
    await click("assign-edit-line-hide");
    await flush();
    expect(editCalls()).toHaveLength(1); // 둘째는 첫째의 답을 기다린다
    api.getBundleMappings.mockResolvedValue(mappings(6));
    await act(async () => resolveFirst(applied(6, { ...DOC, last_edit_id: 9 })));
    await flush();
    await flush();

    expect(editCalls().map((call) => [call.line_ids, call.base_edit_id])).toEqual([[[44], null], [[45], 9]]);
  });
});
