// Assign 글쇠 목록 하나 - 키 처리 · 도움말 · 단추의 글쇠 표시 · 설명서 대조 시험이 함께 읽는다(명세 2026-11-23-assign-feedback-2 B2).
// 이동은 글자 하나, 바꾸는 일은 Shift. 글쇠를 더하면 이 표에 줄만 더한다.

export type AssignKeyId =
  | "move_next" | "move_prev" | "confirm" | "escape" | "delete" | "clear" | "clear_block" | "remark" | "remark_block"
  | "split" | "split_sentences" | "cut_left" | "cut_right" | "view" | "preview" | "go_pair"
  | "hold" | "lang" | "shape_mode" | "number" | "use_ai" | "ask_order" | "table" | "indent" | "outdent"
  | "merge_next" | "merge_prev" | "multi_pick" | "part_prev" | "part_next" | "undo" | "redo" | "help" | "find" | "find_blank";

/** 그 글쇠가 바라는 것 - 어긋나면 resolveAssignKey가 까닭을 준다 */
export type AssignKeyWhen = "always" | "row" | "cut" | "pair" | "text" | "sentence" | "shape" | "number" | "ai" | "unwrapped" | "table" | "box" | "join";

export interface AssignKey {
  id: AssignKeyId;
  /** event.key 소문자 - Ctrl(⌘) 조합은 "ctrl+" 앞머리. 같은 일의 글쇠는 같은 id로 줄을 나눈다 */
  key: string;
  shift: boolean;
  when: AssignKeyWhen;
  labelKey: string;
}

export const ASSIGN_KEYS: readonly AssignKey[] = [
  { id: "move_next", key: "j", shift: false, when: "always", labelKey: "assign.key.moveNext" },
  { id: "move_next", key: "arrowdown", shift: false, when: "always", labelKey: "assign.key.moveNext" },
  { id: "move_next", key: "tab", shift: false, when: "always", labelKey: "assign.key.moveNext" },
  { id: "move_prev", key: "k", shift: false, when: "always", labelKey: "assign.key.movePrev" },
  { id: "move_prev", key: "arrowup", shift: false, when: "always", labelKey: "assign.key.movePrev" },
  { id: "move_prev", key: "tab", shift: true, when: "always", labelKey: "assign.key.movePrev" },
  { id: "go_pair", key: "g", shift: false, when: "pair", labelKey: "assign.key.goPair" },
  { id: "confirm", key: "enter", shift: false, when: "row", labelKey: "assign.key.confirm" },
  { id: "delete", key: "delete", shift: false, when: "row", labelKey: "assign.key.delete" },
  { id: "delete", key: "backspace", shift: false, when: "row", labelKey: "assign.key.delete" },
  { id: "clear", key: "u", shift: false, when: "row", labelKey: "assign.key.clear" },
  { id: "clear_block", key: "u", shift: true, when: "row", labelKey: "assign.key.clearBlock" },
  { id: "remark", key: "r", shift: false, when: "row", labelKey: "assign.key.remark" },
  { id: "remark_block", key: "r", shift: true, when: "row", labelKey: "assign.key.remarkBlock" },
  { id: "hold", key: "h", shift: true, when: "row", labelKey: "assign.key.hold" },
  { id: "use_ai", key: "a", shift: true, when: "ai", labelKey: "assign.key.useAi" },
  { id: "split", key: "s", shift: false, when: "cut", labelKey: "assign.key.split" },
  { id: "split_sentences", key: "s", shift: true, when: "sentence", labelKey: "assign.ctx.splitSentences" },
  { id: "cut_left", key: "arrowleft", shift: false, when: "cut", labelKey: "assign.key.cutLeft" },
  { id: "cut_right", key: "arrowright", shift: false, when: "cut", labelKey: "assign.key.cutRight" },
  { id: "lang", key: "l", shift: true, when: "text", labelKey: "assign.key.lang" },
  { id: "shape_mode", key: "p", shift: true, when: "shape", labelKey: "assign.key.shapeMode" },
  { id: "number", key: "n", shift: true, when: "number", labelKey: "assign.key.number" },
  // 숫자 1 왼쪽 글쇠 - 자판 배열 · 한글 입력(맥은 ₩)과 상관없이 자리로 받는다(readKeyName)
  { id: "indent", key: "`", shift: false, when: "box", labelKey: "assign.key.indent" },
  { id: "outdent", key: "`", shift: true, when: "box", labelKey: "assign.key.outdent" },
  { id: "merge_next", key: "j", shift: true, when: "join", labelKey: "assign.key.mergeNext" },
  { id: "merge_prev", key: "k", shift: true, when: "join", labelKey: "assign.key.mergePrev" },
  { id: "multi_pick", key: "g", shift: true, when: "box", labelKey: "assign.key.multiPick" },
  { id: "table", key: "t", shift: true, when: "table", labelKey: "assign.key.table" },
  { id: "ask_order", key: "o", shift: true, when: "unwrapped", labelKey: "assign.key.askOrder" },
  { id: "view", key: "v", shift: false, when: "always", labelKey: "assign.key.view" },
  // 같은 문장 찾기(F7) - F는 고른 Old 글이 든 띠(고른 글이 없으면 빈 띠), Ctrl+F는 Assign 안에서 브라우저 찾기 대신 빈 띠
  { id: "find", key: "f", shift: false, when: "always", labelKey: "assign.key.find" },
  { id: "preview", key: " ", shift: false, when: "always", labelKey: "assign.key.preview" },
  { id: "part_prev", key: "ctrl+arrowleft", shift: false, when: "always", labelKey: "assign.key.partPrev" },
  { id: "part_next", key: "ctrl+arrowright", shift: false, when: "always", labelKey: "assign.key.partNext" },
  { id: "undo", key: "ctrl+z", shift: false, when: "always", labelKey: "assign.key.undo" },
  { id: "redo", key: "ctrl+z", shift: true, when: "always", labelKey: "assign.key.redo" },
  { id: "find_blank", key: "ctrl+f", shift: false, when: "always", labelKey: "assign.key.findBlank" },
  { id: "escape", key: "escape", shift: false, when: "always", labelKey: "assign.key.escape" },
  { id: "help", key: "?", shift: true, when: "always", labelKey: "assign.key.help" },
];

/** 글쇠 처리에는 없고 도움말 · 설명서에만 있는 손짓 - {click} · {drag} · {wheel}은 화면 언어의 낱말로 바뀐다 */
export interface HelpOnlyKey {
  id: string;
  presses: readonly string[];
  labelKey: string;
  /** 새 문서를 켠 동안의 설명 */
  draftLabelKey?: string;
  /** 새 문서를 켠 동안만 보인다 */
  isDraftOnly?: boolean;
}

export const HELP_ONLY: readonly HelpOnlyKey[] = [
  { id: "pick_many", presses: ["Shift + {click}"], labelKey: "assign.help.keyShift" },
  { id: "add_new", presses: ["Ctrl + {click}"], labelKey: "assign.help.keyCtrl" },
  { id: "drag_link", presses: ["{drag}"], labelKey: "assign.help.keyDragLink", draftLabelKey: "assign.help.keyDrag" },
  { id: "drag_pair", presses: ["{drag}"], labelKey: "assign.help.keyDragPair" },
  { id: "select_text", presses: ["Alt + {drag}"], labelKey: "assign.help.keyAltDrag" },
  { id: "zoom", presses: ["Ctrl + {wheel}"], labelKey: "assign.help.keyZoom" },
  { id: "sheet", presses: ["{wheel}"], labelKey: "assign.help.keySheet" },
  { id: "context_menu", presses: ["⇧F10"], labelKey: "assign.help.keyContext" },
  { id: "edit", presses: ["E"], labelKey: "assign.legend.keyEdit", isDraftOnly: true },
];

/** run = 그 글쇠, hint = Shift를 빠뜨렸다(아무것도 하지 않고 "⇧H: Hold"만 알린다 - B2-R3) */
export type KeyHit = { kind: "run"; entry: AssignKey } | { kind: "hint"; entry: AssignKey };

/** 표의 key 글자 - 숫자 1 왼쪽 글쇠는 Shift(~) · 한글 입력(₩)에서도 "`"다 */
export function readKeyName(event: Pick<KeyboardEvent, "key"> & { code?: string }): string {
  return event.code === "Backquote" ? "`" : event.key.toLowerCase();
}

export function findAssignKey(event: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey"> & { code?: string }): KeyHit | null {
  if (event.altKey) return null;
  const isCtrl = event.ctrlKey || event.metaKey;
  const key = `${isCtrl ? "ctrl+" : ""}${readKeyName(event)}`;
  const same = ASSIGN_KEYS.filter((entry) => entry.key === key);
  // 물음표는 글자가 곧 Shift다 - Shift 없이 찍히는 자판에서도 같다
  const entry = same.find((item) => item.shift === event.shiftKey || key === "?");
  if (entry) return { kind: "run", entry };
  const missed = event.shiftKey || isCtrl ? undefined : same.find((item) => item.shift);
  return missed ? { kind: "hint", entry: missed } : null;
}

const KEY_NAMES: Record<string, string> = {
  arrowdown: "↓", arrowup: "↑", arrowleft: "←", arrowright: "→",
  enter: "↵", escape: "Esc", delete: "Del", backspace: "⌫", tab: "Tab", " ": "Space",
};

/** 표의 한 줄을 글쇠 글로 - "⇧H" · "Ctrl+⇧Z" */
export function formatKeyPress({ key, shift }: Pick<AssignKey, "key" | "shift">): string {
  const isCtrl = key.startsWith("ctrl+");
  const name = isCtrl ? key.slice("ctrl+".length) : key;
  // 물음표에는 ⇧를 적지 않는다 - 글자가 이미 말한다
  return `${isCtrl ? "Ctrl+" : ""}${shift && name !== "?" ? "⇧" : ""}${KEY_NAMES[name] ?? name.toUpperCase()}`;
}

/** 그 일의 글쇠 전부 - "⇧H" · "Del · ⌫" · "Ctrl+→" */
export function formatAssignKey(id: AssignKeyId): string {
  return ASSIGN_KEYS.filter((entry) => entry.id === id).map(formatKeyPress).join(" · ");
}

/** 그 일의 첫 글쇠 하나 - 안내 띠처럼 짧게 적을 때("J/K로 늘리기 · ⇧G로 끝") */
export function formatMainKey(id: AssignKeyId): string {
  const entry = ASSIGN_KEYS.find((item) => item.id === id);
  return entry === undefined ? "" : formatKeyPress(entry);
}

/** 지금 자리 - 까닭(reasonKey)은 단추 · 우클릭 메뉴가 보이는 것과 같은 답이다 */
export interface AssignKeyContext {
  /** Old의 배정 줄을 골랐다 */
  hasRow: boolean;
  /** 줄이나 New 문서의 문장을 골랐다 */
  hasBox: boolean;
  /** 저절로 삭제된 줄을 골랐다 - 먼저 삭제 취소해야 한다 */
  isDeletedLine: boolean;
  canEdit: boolean;
  hasCut: boolean;
  hasPair: boolean;
  isText: boolean;
  langReasonKey: string | null;
  shapeMode: { reasonKey: string | null } | null;
  hasNumberCell: boolean;
  hasAi: boolean;
  /** 고른 줄이 든 벗긴 표 */
  unwrappedTableId: number | null;
  orderReasonKey: string | null;
  /** 고른 박스가 든(벗길 수 있는) 표 */
  tableId: number | null;
  tableReasonKey: string | null;
  /** 고른 박스의 모양이 바뀌는 중이다 */
  isLocked: boolean;
}

/** 그 글쇠를 지금 자리에서 누르면 - 하거나, 못 하는 까닭을 짧게 알린다(B2-R8) */
export function resolveAssignKey(entry: AssignKey, ctx: AssignKeyContext): { run: AssignKeyId } | { refuseKey: string } {
  const refuseKey = findRefusal(entry, ctx);
  return refuseKey === null ? { run: entry.id } : { refuseKey };
}

function why(reason: string): string {
  return `assign.key.why.${reason}`;
}

function findRefusal({ id, when }: AssignKey, ctx: AssignKeyContext): string | null {
  // 확정 단추의 막힘은 primary-model이, 나눌 선이 없을 때의 화살표는 브라우저가 맡는다
  if (when === "always" || id === "confirm" || id === "cut_left" || id === "cut_right") return null;
  if (when === "pair") return ctx.hasPair ? null : why("noPair");
  if (!ctx.canEdit) return "assign.ctx.why.readOnly";
  if (when === "cut") return ctx.hasCut ? null : "split.menu.why.noCut";
  // 삭제된 줄의 글쇠는 noise-keys가 먼저 받는다 - 여기까지 왔으면 삭제된 줄이 아니다
  if (id === "clear_block" || id === "remark_block") return why("notDeleted");
  if (when === "row") return ctx.hasRow ? null : why("noRow");
  if (ctx.isDeletedLine) return "assign.ctx.why.tocLine";
  if (!ctx.hasBox) return why("noRow");
  if (when === "ai") return ctx.hasAi ? null : why("noAi");
  // 들여쓰기는 저장 중인 값에서 이어 센다 - 이어 누른 Tab을 버리지 않는다
  // ⇧G(범위 고르기, F3-R10)는 고른 박스만 있으면 된다 - 번호 칸은 들여쓰기의 조건
  if (when === "box") return id === "multi_pick" || ctx.hasNumberCell ? null : why("noNumber");
  if (ctx.isLocked) return why("busy");
  // 합치기는 이웃과 막는 까닭을 누를 때 따로 잰다(merge-arm-model) - 여기서는 고른 박스만 본다
  if (when === "join") return null;
  if (when === "text") return ctx.isText ? ctx.langReasonKey : why("notText");
  // 문장마다 나누기는 언어와 상관없다 - 언어 글쇠의 까닭(참조 줄 · 배정)을 빌리지 않고, 못 하는 까닭은 누를 때 메뉴 항목의 것을 알린다
  if (when === "sentence") return ctx.isText ? null : why("notText");
  if (when === "shape") return ctx.shapeMode === null ? why("noShape") : ctx.shapeMode.reasonKey;
  if (when === "table") return ctx.tableId === null && ctx.unwrappedTableId === null ? why("notTable") : ctx.tableReasonKey;
  if (when === "unwrapped") return ctx.unwrappedTableId === null ? why("notUnwrapped") : ctx.orderReasonKey;
  return ctx.hasNumberCell ? null : why("noNumber");
}

/** 이동 글쇠 - 키보드 그림이 색으로 가른다(나머지 손질은 shape) */
const MOVE_IDS: ReadonlySet<AssignKeyId> = new Set<AssignKeyId>(["move_next", "move_prev", "go_pair"]);
/** 늘 Old 줄에 작용하는 판단 글쇠(쪼개기 먼저 §8) - 나머지 손질 글쇠와 J · K는 마지막으로 누른 쪽에 */
const JUDGE_IDS: ReadonlySet<AssignKeyId> = new Set<AssignKeyId>(["confirm", "delete", "clear", "clear_block", "remark", "remark_block", "hold", "use_ai"]);
/** 어느 쪽 박스와도 상관없는 글쇠 - 보기 · 미리보기 · 탭 · 되돌리기 · 거두기 · 도움말 · 찾기 */
const FREE_IDS: ReadonlySet<AssignKeyId> = new Set<AssignKeyId>(["view", "preview", "part_prev", "part_next", "undo", "redo", "escape", "help", "find", "find_blank"]);

/** 글쇠의 종류 - 이동 · 판단(늘 Old) · 손질(마지막으로 누른 쪽) · 보기(어느 쪽과도 상관없음). 키보드 그림의 색 */
export type AssignKeyKind = "move" | "judge" | "shape" | "free";

export function getAssignKeyKind(id: AssignKeyId): AssignKeyKind {
  if (JUDGE_IDS.has(id)) return "judge";
  if (FREE_IDS.has(id)) return "free";
  return MOVE_IDS.has(id) ? "move" : "shape";
}

/**
 * 글쇠가 어느 쪽에 작용하나 - 판단은 Old, 손질 · 이동은 마지막으로 누른 쪽. Tab(= J · K)은 용지에서만 - 단추 줄이나 그 밖이면 브라우저의 포커스 옮기기다(id null).
 * key는 event.key(대소문자 무관), Shift는 보지 않는다
 */
export function routeKey(key: string, ctx: { last: "old" | "new" | null; focusIn: "paper" | "pick-bar" | "other"; shift?: boolean }): { side: "old" | "new" | null; id: AssignKeyId | null } {
  const hit = findAssignKey({ key, shiftKey: ctx.shift ?? false, ctrlKey: false, metaKey: false, altKey: false });
  const id = hit?.kind === "run" ? hit.entry.id : null;
  if (id === null) return { side: null, id: null };
  if (key.toLowerCase() === "tab" && ctx.focusIn !== "paper") return { side: null, id: null };
  if (FREE_IDS.has(id)) return { side: null, id };
  return { side: JUDGE_IDS.has(id) ? "old" : ctx.last, id };
}
