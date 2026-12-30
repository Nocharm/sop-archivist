// 배정 화면의 글쇠 표 하나 - 키 처리 · 도움말 판 · 단추의 글쇠 표시 · 설명서 대조 시험이 함께 읽는다. 글쇠를 더하면 이 표에 줄만 더한다.
// 글자 글쇠는 글쇠 자리(code)로 읽는다 - 한글 입력 상태에서도 J · K · D · N이 듣는다. 기호(/ · ? · ])는 찍힌 글자로 읽는다(자판 배열마다 자리가 다르다).

export type AssignKeyId =
  | "move_next" | "move_prev" | "extend_next" | "extend_prev" | "open_lines" | "close_lines" | "assign" | "pick_0" | "pick_1" | "pick_2" | "pick_3"
  | "point_next" | "point_prev" | "also" | "deleted" | "undo" | "redo" | "next_unassigned" | "find" | "find_row" | "clear_find" | "tab_send" | "tab_preview" | "preview_mode" | "tab_batch" | "tab_new" | "new_drop" | "new_find" | "fold_right" | "sheet_result" | "sheet_match" | "sheet_paragraphs" | "peek_hidden" | "new_paragraph" | "hide_toggle" | "name" | "clear" | "compare" | "ai_summary" | "pick_summary" | "pick_justification" | "edit_summary" | "edit_justification" | "help";

export interface AssignKey {
  id: AssignKeyId;
  /** 글쇠 이름(소문자) - Ctrl(⌘) 조합은 "ctrl+" 앞머리 */
  key: string;
  shift: boolean;
  /** 도움말 · 설명서에 적는 일(i18n 키) */
  labelKey: string;
}

export const ASSIGN_KEYS: readonly AssignKey[] = [
  { id: "move_next", key: "j", shift: false, labelKey: "assign.key.moveNext" },
  { id: "move_prev", key: "k", shift: false, labelKey: "assign.key.movePrev" },
  { id: "extend_next", key: "j", shift: true, labelKey: "assign.key.extendNext" },
  { id: "extend_prev", key: "k", shift: true, labelKey: "assign.key.extendPrev" },
  { id: "open_lines", key: "arrowright", shift: false, labelKey: "assign.key.lines" },
  { id: "close_lines", key: "arrowleft", shift: false, labelKey: "assign.key.lines" },
  { id: "assign", key: "enter", shift: false, labelKey: "assign.key.assign" },
  // Recheck 문단의 이전에 보낸 곳 - 추천 카드와 같은 손(한 번은 가리키고 한 번 더면 보낸다)
  { id: "pick_0", key: "0", shift: false, labelKey: "assign.key.pickPrevious" },
  { id: "pick_1", key: "1", shift: false, labelKey: "assign.key.pick" },
  { id: "pick_2", key: "2", shift: false, labelKey: "assign.key.pick" },
  { id: "pick_3", key: "3", shift: false, labelKey: "assign.key.pick" },
  { id: "point_prev", key: "arrowup", shift: false, labelKey: "assign.key.point" },
  { id: "point_next", key: "arrowdown", shift: false, labelKey: "assign.key.point" },
  // L - 가리킨 추천 카드의 줄 칸(사용자 결정 2026-12-15 줄 추천 Q4 A - 긴 문단에서만 서는 칸)을 가리키고 · 문단째로 되돌린다. 비어 있던 글자에서 Line의 첫 글자
  { id: "also", key: "ctrl+enter", shift: false, labelKey: "assign.key.also" },
  // Delete - 지우기 글쇠가 Deleted 표시다(사용자 요청 2026-12-07, 전에는 D). 맥 자판의 delete는 Backspace라 fn+delete
  { id: "deleted", key: "delete", shift: false, labelKey: "assign.key.deleted" },
  { id: "undo", key: "ctrl+z", shift: false, labelKey: "assign.key.undo" },
  // 다시 하기(사용자 요청 2026-12-14) - Ctrl+Y(오피스)와 Ctrl+Shift+Z(많은 앱 · 맥) 둘 다. Ctrl+Z로 되돌린 것을 그 차례로 다시 보낸다(lib/use-assign-queue.ts)
  { id: "redo", key: "ctrl+y", shift: false, labelKey: "assign.key.redo" },
  { id: "redo", key: "ctrl+z", shift: true, labelKey: "assign.key.redo" },
  { id: "next_unassigned", key: "g", shift: false, labelKey: "assign.key.nextUnassigned" },
  { id: "find", key: "/", shift: false, labelKey: "assign.key.find" },
  // F - 고른 줄(마지막으로 고른 Tree)의 글을 찾기 칸에 넣고 찾는다. 수정 키 없는 f만 - Ctrl+F는 브라우저 찾기에 남긴다
  { id: "find_row", key: "f", shift: false, labelKey: "assign.key.findRow" },
  // Esc - 찾기 칸 밖에 초점이 있어도 찾는 글을 비운다(사용자 요청 2026-12-07). 찾는 글이 없거나 시트 · 창이 열려 있으면 그 층의 것이다
  { id: "clear_find", key: "escape", shift: false, labelKey: "assign.key.clearFind" },
  { id: "tab_send", key: "s", shift: false, labelKey: "assign.key.tabSend" },
  // O = Preview 탭을 열고 · 보는 중이면 앞 탭으로, Shift+O = 보기 바꾸기(사용자 요청 2026-12-07)
  { id: "tab_preview", key: "o", shift: false, labelKey: "assign.key.tabPreview" },
  { id: "preview_mode", key: "o", shift: true, labelKey: "assign.key.previewMode" },
  // B - Batch 탭(사용자 결정 2026-12-06). 비어 있던 글자에서 탭 이름의 첫 글자를 골랐다
  { id: "tab_batch", key: "b", shift: false, labelKey: "assign.key.tabBatch" },
  // N - New 탭(To-be에만 있는 내용, 2026-12-11), Shift+N은 그대로 새 문단. X - 그 탭의 빼기(다른 탭에서는 아무 일도 하지 않는다)
  { id: "tab_new", key: "n", shift: false, labelKey: "assign.key.tabNew" },
  { id: "new_drop", key: "x", shift: false, labelKey: "assign.key.newDrop" },
  // R - 그 탭의 커서 칸에 맞는 As-is를 거꾸로(reverse) 찾는다
  { id: "new_find", key: "r", shift: false, labelKey: "assign.key.newFind" },
  { id: "fold_right", key: "]", shift: false, labelKey: "assign.key.foldRight" },
  // 바닥 시트(D23) - 누르고 있기 · 탁 · 탭 바꾸기는 시트의 훅(lib/use-bottom-sheet.ts)이 keyup까지 받아 정한다. 줄 펼치기였던 Space는 → · ←가 맡는다
  { id: "sheet_result", key: " ", shift: false, labelKey: "assign.key.sheetResult" },
  { id: "sheet_match", key: "m", shift: false, labelKey: "assign.key.sheetMatch" },
  // A - 바닥 시트 As-is 문단 탭(사용자 요청 2026-12-07), M과 같은 여닫기
  { id: "sheet_paragraphs", key: "a", shift: false, labelKey: "assign.key.sheetParagraphs" },
  // H 누르고 있기 - 숨은 줄 단추가 차오른 뒤(HOLD_PEEK_MS) 떼기 전까지 두 Tree의 숨은 줄이 보인다(사용자 요청 2026-12-08). keyup까지 보는 lib/use-hidden-view.ts가 받는다
  { id: "peek_hidden", key: "h", shift: false, labelKey: "assign.key.peekHidden" },
  // 문단 조작 글쇠(사용자 요청 2026-12-10) - 마지막으로 누른 Tree의 고른 줄(없으면 고른 문단)에 메뉴와 같은 조작. 위 · 아래 문단 붙이기는 드물어 글쇠가 없다.
  // Shift+N = New paragraph here(사용자 요청 2026-12-10 - 맨 N이 아니라 Shift와 함께), Shift+H = 숨기기/보이기(H는 숨은 줄 보기), U = Unassign
  { id: "new_paragraph", key: "n", shift: true, labelKey: "assign.key.newParagraph" },
  { id: "hide_toggle", key: "h", shift: true, labelKey: "assign.key.hideToggle" },
  // F2 = 고른 문단의 이름 넣기(줄 단위 매핑 설계 L-name) - 번호 없는 문단은 번호 자리 입력, 오브젝트는 Rename… 창. 파일 이름 바꾸기와 같은 글쇠
  { id: "name", key: "f2", shift: false, labelKey: "assign.key.name" },
  { id: "clear", key: "u", shift: false, labelKey: "assign.key.clear" },
  // 보낸 곳 카드의 글쇠(사용자 결정 2026-12-11) - 마지막으로 만진 카드, 없으면 맨 위 카드. C = Compare, I · Shift+I = Change summary · Justification의 Pick list,
  // E · Shift+E = 그 칸에서 글 고치기 창, Shift+C = Change summary 목록을 열며 AI에 청하기. 다시 누르면 닫는다
  { id: "compare", key: "c", shift: false, labelKey: "assign.key.compare" },
  { id: "ai_summary", key: "c", shift: true, labelKey: "assign.key.aiSummary" },
  { id: "pick_summary", key: "i", shift: false, labelKey: "assign.key.pickText" },
  { id: "pick_justification", key: "i", shift: true, labelKey: "assign.key.pickText" },
  { id: "edit_summary", key: "e", shift: false, labelKey: "assign.key.editText" },
  { id: "edit_justification", key: "e", shift: true, labelKey: "assign.key.editText" },
  // ? (Shift+/) - 도움말, 찾는 글이 있으면 찾을 곳 돌리기(사용자 요청 2026-12-08)
  { id: "help", key: "?", shift: true, labelKey: "assign.key.help" },
];

/** 글쇠 처리에는 없고 도움말 · 설명서에만 있는 손짓 - {click}은 화면 언어의 낱말로 바뀐다 */
export interface HelpOnlyKey {
  id: string;
  press: string;
  labelKey: string;
}

export const HELP_ONLY: readonly HelpOnlyKey[] = [
  { id: "range_click", press: "Shift + {click}", labelKey: "assign.key.rangeClick" },
  { id: "add_click", press: "Ctrl + {click}", labelKey: "assign.key.addClick" },
  // 플라이아웃이 열린 동안만 - 추천 1 · 2 · 3보다 먼저 듣는다(lib/use-flyout.ts)
  { id: "fly_item", press: "1 – 9", labelKey: "assign.key.flyItem" },
  { id: "row_double", press: "{doubleClick}", labelKey: "assign.key.rowDouble" },
];

type KeyEventLike = Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">;

const LETTER_CODE = /^Key([A-Z])$/;
// 찍힌 글자가 곧 그 글쇠인 기호 - 자판 배열에 따라 Shift와 함께 찍히기도 하니 Shift를 가리지 않는다
const SHIFT_FREE: ReadonlySet<string> = new Set(["/", "?", "]"]);

/** 표의 key 글자 - 글자는 글쇠 자리로 읽어 한글 입력(ㅓ · ㅏ)에 흔들리지 않고, 그 밖에는 찍힌 글자(소문자)다 */
export function readKeyName(event: Pick<KeyboardEvent, "key" | "code">): string {
  const letter = LETTER_CODE.exec(event.code);
  return letter ? letter[1].toLowerCase() : event.key.toLowerCase();
}

/** 누른 글쇠가 표의 어느 줄인가 - Alt 조합과 표에 없는 글쇠는 null(브라우저에 맡긴다) */
export function findAssignKey(event: KeyEventLike): AssignKey | null {
  if (event.altKey) return null;
  const isCtrl = event.ctrlKey || event.metaKey;
  const key = `${isCtrl ? "ctrl+" : ""}${readKeyName(event)}`;
  return ASSIGN_KEYS.find((entry) => entry.key === key && (entry.shift === event.shiftKey || SHIFT_FREE.has(key))) ?? null;
}

/** 쓰는 글쇠 - 누르고 있어 되풀이되는 것(event.repeat)은 받지 않는다(Enter를 누르고 있으면 같은 섹션이 목록을 따라 내려가며 보내진다) */
const WRITE_KEYS: ReadonlySet<AssignKeyId> = new Set(["assign", "pick_0", "pick_1", "pick_2", "pick_3", "also", "deleted", "undo", "redo", "new_drop", "new_paragraph", "hide_toggle", "name", "clear"]);

export function isWriteKey(id: AssignKeyId): boolean {
  return WRITE_KEYS.has(id);
}

/** 되돌리기 · 다시 하기 - 카드 플라이아웃 · "맞는 As-is"가 열려 보내는 글쇠가 쉬는 동안에도 듣는 쓰기 글쇠 */
export function isUndoKey(id: AssignKeyId): boolean {
  return id === "undo" || id === "redo";
}

/** 고른 묶음의 AI 순위를 기다리는 동안(suggest-model.isAiRankWaiting) 듣지 않는 글쇠 - 추천 차례로 보내는 1 · 2 · 3(P4). Enter · Ctrl+Enter는 나무에서 고른 섹션이 있으면 듣는다(assign-model.pickEnterTarget, 사용자 요청 2026-12-06) */
const AI_WAIT_HELD_KEYS: ReadonlySet<AssignKeyId> = new Set(["pick_1", "pick_2", "pick_3"]);

export function isHeldWhileAiRanks(id: AssignKeyId): boolean {
  return AI_WAIT_HELD_KEYS.has(id);
}

/** New · Batch 탭이 보이는 동안 듣지 않는 글쇠 - 커서 문단 하나를 보내는 것들. Enter는 그 탭의 일(싣기 · 고른 후보 보내기)로, New의 ↑ · ↓는 목록 옮기기로 뜻이 바뀌어 여기 없다 */
const LIST_TAB_HELD_KEYS: ReadonlySet<AssignKeyId> = new Set(["pick_0", "pick_1", "pick_2", "pick_3", "also", "deleted", "clear"]);

export function isSendKeyOnListTab(id: AssignKeyId): boolean {
  return LIST_TAB_HELD_KEYS.has(id);
}

/** 키보드로 포커스가 간 요소인가(포커스 테두리가 보인다) - 마우스로 누른 뒤 포커스만 남은 단추와 가른다. 판정을 모르는 환경에서는 그렇다고 본다 */
export function hasKeyboardFocus(element: Element): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}

/**
 * Tree 줄을 두 번 누른 것인가(사용자 결정 2026-12-05 D30: 한 번 누르기 = 고르기, 두 번 누르기 = Preview 탭 열기) - 줄 안의 단추(접기 · 칩 +n · ⋯)를
 * 두 번 누른 것은 그 단추의 일이다. rowSelector는 그 Tree의 줄(.asg-group, .asg-line · .asg-node)
 */
export function isRowDoubleClick(target: EventTarget | null, rowSelector: string): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  return target.closest(rowSelector) !== null && target.closest("button, a, input") === null;
}

/** 글을 치는 자리인가 - 입력 칸에 포커스가 있으면 글쇠는 그 칸의 것이다 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

const ARROW_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

/** 글을 치지 않는 입력 칸이 스스로 쓰는 글쇠 - 누른 뒤 포커스가 남아도 나머지(Enter · Ctrl+Z …)는 화면의 것이다. 표에 없는 입력 칸은 글을 치는 칸이다 */
const CONTROL_KEYS: Readonly<Record<string, readonly string[]>> = {
  checkbox: [" "],
  radio: [" ", ...ARROW_KEYS],
  range: [...ARROW_KEYS, "Home", "End", "PageUp", "PageDown"],
};

/** 누른 글쇠가 포커스가 있는 칸의 것인가 - 설명서에 묻기 창(.mchat)은 모달이 아니라, 그 안에서 누른 Enter가 뒤 화면의 문단을 보내지 않게 모두 창의 것이다 */
export function isKeyTaken({ key, target }: Pick<KeyboardEvent, "key" | "target">): boolean {
  if (typeof Element !== "undefined" && target instanceof Element && target.closest(".mchat") !== null) return true;
  if (!isTypingTarget(target)) return false;
  const own = target instanceof HTMLInputElement ? CONTROL_KEYS[target.type] : undefined;
  return own === undefined || own.includes(key);
}

const KEY_NAMES: Record<string, string> = { enter: "Enter", delete: "Del", escape: "Esc", " ": "Space", arrowright: "→", arrowleft: "←", arrowdown: "↓", arrowup: "↑" };

/** 표의 한 줄을 글쇠 글로 - "J" · "Shift+J" · "Ctrl+Enter" · "?" */
export function formatKeyPress({ key, shift }: Pick<AssignKey, "key" | "shift">): string {
  const isCtrl = key.startsWith("ctrl+");
  const name = isCtrl ? key.slice("ctrl+".length) : key;
  // 물음표에는 Shift를 적지 않는다 - 글자가 이미 말한다
  return `${isCtrl ? "Ctrl+" : ""}${shift && name !== "?" ? "Shift+" : ""}${KEY_NAMES[name] ?? name.toUpperCase()}`;
}

/** 그 일의 글쇠 - 단추 옆 글쇠 표시 */
export function formatAssignKey(id: AssignKeyId): string {
  const entry = ASSIGN_KEYS.find((item) => item.id === id);
  return entry === undefined ? "" : formatKeyPress(entry);
}

/** 카드의 작은 단추에 적는 짧은 꼴 - "Shift+I" 대신 "⇧I"(좁은 카드에서 단추 둘이 한 줄에 든다) */
export function formatShortKey(id: AssignKeyId): string {
  return formatAssignKey(id).replace("Shift+", "⇧");
}

export interface KeyHelpRow {
  /** 같은 일의 글쇠들("1 · 2 · 3") */
  presses: string;
  labelKey: string;
}

/** 도움말 · 설명서의 줄 - 같은 일(labelKey)의 글쇠는 한 줄로 모은다, 표의 차례 그대로 */
export function listKeyHelpRows(): KeyHelpRow[] {
  const rows: KeyHelpRow[] = [];
  for (const entry of ASSIGN_KEYS) {
    const press = formatKeyPress(entry);
    const same = rows.find((row) => row.labelKey === entry.labelKey);
    if (same) same.presses = `${same.presses} · ${press}`;
    else rows.push({ presses: press, labelKey: entry.labelKey });
  }
  return rows;
}
