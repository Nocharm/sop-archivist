// @vitest-environment node
import { describe, expect, it } from "vitest";

import { ASSIGN_KEYS, HELP_ONLY, findAssignKey, formatAssignKey, formatKeyPress, isSendKeyOnNewTab, isHeldWhileAiRanks, listKeyHelpRows, readKeyName } from "./assign-keys";
import { MESSAGES } from "./i18n-messages";
import { readManualSource } from "./manual-files";

function press(code: string, key: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) {
  return findAssignKey({ key, code, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods })?.id ?? null;
}

describe("findAssignKey", () => {
  it("reads the keys of the table", () => {
    expect(press("KeyJ", "j")).toBe("move_next");
    expect(press("KeyK", "k")).toBe("move_prev");
    expect(press("KeyJ", "J", { shiftKey: true })).toBe("extend_next");
    expect(press("KeyK", "K", { shiftKey: true })).toBe("extend_prev");
    expect(press("Space", " ")).toBe("sheet_result");
    expect(press("KeyM", "m")).toBe("sheet_match");
    expect(press("Enter", "Enter")).toBe("assign");
    expect(press("NumpadEnter", "Enter")).toBe("assign");
    expect([press("Digit1", "1"), press("Digit2", "2"), press("Numpad3", "3")]).toEqual(["pick_1", "pick_2", "pick_3"]);
    expect(press("Digit1", "!", { shiftKey: true })).toBeNull();
    expect([press("ArrowDown", "ArrowDown"), press("ArrowUp", "ArrowUp")]).toEqual(["point_next", "point_prev"]);
    expect(press("Enter", "Enter", { ctrlKey: true })).toBe("also");
    expect(press("Enter", "Enter", { metaKey: true })).toBe("also");
    expect(press("Delete", "Delete")).toBe("deleted");
    expect(press("KeyD", "d")).toBeNull(); // Deleted는 Delete로 옮겼다(사용자 요청 2026-12-07)
    expect(press("Escape", "Escape")).toBe("clear_find");
    // N/A는 없앴다(사용자 결정 2026-12-10) — 맨 N은 New 탭(새로 더함 설계 2026-12-11), Shift+N이 New paragraph here, Shift+H는 숨기기 · 보이기, U는 Unassign(사용자 요청 2026-12-10)
    expect(press("KeyN", "n")).toBe("tab_new");
    expect(press("KeyN", "ㅜ")).toBe("tab_new");
    expect(press("KeyX", "x")).toBe("new_drop");
    expect(press("KeyR", "r")).toBe("new_find");
    expect(press("KeyN", "N", { shiftKey: true })).toBe("new_paragraph");
    expect(press("KeyU", "u")).toBe("clear");
    expect(press("KeyZ", "z", { ctrlKey: true })).toBe("undo");
    expect(press("KeyY", "y", { ctrlKey: true })).toBe("redo");
    expect(press("KeyZ", "Z", { ctrlKey: true, shiftKey: true })).toBe("redo");
    expect(press("KeyY", "y", { metaKey: true })).toBe("redo");
    expect(press("KeyG", "g")).toBe("next_unassigned");
    expect(press("Slash", "/")).toBe("find");
    expect(press("KeyF", "f")).toBe("find_row");
    expect(press("KeyF", "ㄹ")).toBe("find_row");
    expect(press("KeyF", "f", { ctrlKey: true })).toBeNull(); // 브라우저 찾기에 남긴다
    expect(press("KeyF", "f", { metaKey: true })).toBeNull();
    expect(press("KeyF", "F", { shiftKey: true })).toBeNull();
    expect(press("KeyS", "s")).toBe("tab_send");
    expect(press("KeyS", "ㄴ")).toBe("tab_send");
    expect(press("KeyO", "o")).toBe("tab_preview");
    expect(press("KeyO", "ㅐ")).toBe("tab_preview");
    expect(press("KeyO", "O", { shiftKey: true })).toBe("preview_mode");
    expect(press("KeyA", "a")).toBe("sheet_paragraphs");
    expect(press("KeyB", "b")).toBe("tab_batch");
    expect(press("KeyB", "ㅠ")).toBe("tab_batch");
    expect(press("BracketRight", "]")).toBe("fold_right");
    expect(press("Slash", "?", { shiftKey: true })).toBe("help");
    expect(press("KeyH", "h")).toBe("peek_hidden");
    expect(press("KeyH", "ㅗ")).toBe("peek_hidden");
    expect(press("KeyH", "H", { shiftKey: true })).toBe("hide_toggle");
  });

  it("reads the slash and the question mark by the character typed, whatever the layout needs to type it", () => {
    expect(press("Digit7", "/", { shiftKey: true })).toBe("find"); // 독일어 배열의 빗금
    expect(press("Minus", "?", { shiftKey: true })).toBe("help");
    expect(press("Slash", "?")).toBe("help");
    expect(press("NumpadDivide", "/")).toBe("find");
    expect(press("Digit9", "]", { shiftKey: true })).toBe("fold_right"); // 닫는 대괄호가 Shift 자리에 있는 배열
  });

  it("reads letter keys by position so the Korean input mode does not kill them", () => {
    expect(press("KeyJ", "ㅓ")).toBe("move_next");
    expect(press("KeyG", "ㅎ")).toBe("next_unassigned");
    expect(readKeyName({ key: "ㅏ", code: "KeyK" })).toBe("k");
  });

  it("leaves other combinations to the browser", () => {
    expect(press("KeyJ", "j", { altKey: true })).toBeNull();
    expect(press("KeyJ", "j", { ctrlKey: true })).toBeNull();
    expect(press("KeyN", "N", { ctrlKey: true, shiftKey: true })).toBeNull();
    expect(press("KeyZ", "z")).toBeNull();
    expect(press("KeyY", "y", { ctrlKey: true, shiftKey: true })).toBeNull();
    expect(press("KeyY", "y")).toBeNull();
    expect(press("Digit4", "4")).toBeNull();
    expect(press("Tab", "Tab")).toBeNull();
    expect(press("KeyS", "s", { ctrlKey: true })).toBeNull(); // 저장은 브라우저의 것
    expect(press("BracketLeft", "[")).toBeNull();
  });

  it("has no two rows for the same press", () => {
    const presses = ASSIGN_KEYS.map((entry) => `${entry.shift ? "shift+" : ""}${entry.key}`);

    expect(presses.filter((item, index) => presses.indexOf(item) !== index)).toEqual([]);
  });
});

describe("key labels", () => {
  it("formats a press the way the help and the buttons show it", () => {
    expect(formatKeyPress({ key: "j", shift: true })).toBe("Shift+J");
    expect(formatKeyPress({ key: "ctrl+enter", shift: false })).toBe("Ctrl+Enter");
    expect(formatKeyPress({ key: " ", shift: false })).toBe("Space");
    expect(formatKeyPress({ key: "?", shift: true })).toBe("?");
    expect(formatAssignKey("deleted")).toBe("Del");
    expect([formatAssignKey("clear_find"), formatAssignKey("preview_mode"), formatAssignKey("sheet_paragraphs")]).toEqual(["Esc", "Shift+O", "A"]);
    expect(formatAssignKey("undo")).toBe("Ctrl+Z");
    expect(formatAssignKey("redo")).toBe("Ctrl+Y");
    expect([formatAssignKey("tab_send"), formatAssignKey("tab_preview"), formatAssignKey("tab_batch"), formatAssignKey("fold_right")]).toEqual(["S", "O", "B", "]"]);
    expect([formatAssignKey("sheet_result"), formatAssignKey("sheet_match")]).toEqual(["Space", "M"]);
  });

  it("groups the keys of one action into one help row, in table order", () => {
    const rows = listKeyHelpRows();

    expect(rows.find((row) => row.labelKey === "assign.key.pick")?.presses).toBe("1 · 2 · 3");
    expect(rows.find((row) => row.labelKey === "assign.key.point")?.presses).toBe("↑ · ↓");
    expect(rows.find((row) => row.labelKey === "assign.key.redo")?.presses).toBe("Ctrl+Y · Ctrl+Shift+Z");
    expect(rows.map((row) => row.presses).slice(0, 5)).toEqual(["J", "K", "Shift+J", "Shift+K", "→ · ←"]);
    expect(rows).toHaveLength(new Set(ASSIGN_KEYS.map((entry) => entry.labelKey)).size);
  });

  it("has a help text in both languages for every row", () => {
    const keys = [...ASSIGN_KEYS.map((entry) => entry.labelKey), ...HELP_ONLY.map((entry) => entry.labelKey)];

    expect(keys.filter((key) => !(key in MESSAGES.en) || !(key in MESSAGES.ko))).toEqual([]);
  });
});

describe("keys on the New tab", () => {
  it("does not hear the keys that send an As-is paragraph", () => {
    expect(ASSIGN_KEYS.filter((entry) => isSendKeyOnNewTab(entry.id)).map((entry) => entry.id)).toEqual(["pick_1", "pick_2", "pick_3", "point_lines", "also", "deleted", "clear"]);
  });
});

describe("keys held while the AI ranks (P4)", () => {
  it("holds 1 · 2 · 3 only - Enter and Ctrl+Enter still send a section picked in the tree (pickEnterTarget decides)", () => {
    const held = ASSIGN_KEYS.filter((entry) => isHeldWhileAiRanks(entry.id)).map((entry) => entry.id);

    expect(held).toEqual(["pick_1", "pick_2", "pick_3"]);
  });

  it("lets moving, Deleted, undo and the tabs through", () => {
    for (const id of ["assign", "also", "move_next", "point_next", "deleted", "undo", "next_unassigned", "find", "tab_send", "tab_batch", "help"] as const) expect(isHeldWhileAiRanks(id)).toBe(false);
  });
});

describe("the manual's key table", () => {
  it("lists every press of the table under the Assign keys heading, and nothing else", async () => {
    // 글쇠를 더하거나 바꾸고 설명서를 그대로 두면 여기서 걸린다 - 설명서 {#assign-keys} 표의 첫 칸은 `글쇠` 꼴(여럿이면 ` · `로 잇는다)
    const manual = await readManualSource();
    const start = manual.indexOf("{#assign-keys}");
    expect(start).toBeGreaterThan(-1);
    const rest = manual.slice(start);
    const section = rest.slice(0, rest.slice(1).search(/\n#{2,3} /) + 1);
    const inManual = section
      .split("\n")
      .filter((line) => line.startsWith("| `"))
      .map((line) => Array.from(line.split("|")[1].matchAll(/`([^`]+)`/g), (match) => match[1]).join(" · "));
    const expected = [...listKeyHelpRows().map((row) => row.presses), ...HELP_ONLY.map((entry) => entry.press.replace("{click}", "click").replace("{doubleClick}", "double-click"))];

    expect(inManual).toEqual(expected);
  });
});
