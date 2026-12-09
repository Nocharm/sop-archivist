// As-is 손질의 순수 모델 - 고름을 손질 대상으로 옮기기, 왼쪽 칸의 표 머리 줄 짓기, 창의 기본값, 되돌리기 차례(매핑 저장과 손질 가운데 마지막 쓰기).
// 묶음 열쇠 · 차례 튐(⚠) · 매핑이 어디로 옮겨지는지는 여기서 셈하지 않는다 - 서버가 보낸 값을 그대로 읽는다(G15).

import type { AsisEditTarget } from "./api-asis-edit";
import type { AsisBreak, AsisDocument, AsisGroup, AsisLine, AsisTable, SourceRef } from "./api-assign";
import type { PickState } from "./assign-model";

// --- 손질 대상 ---

/**
 * 메뉴를 연 대상(source)과 지금 고름 → 손질이 닿을 줄. 고른 것 위에서 메뉴를 열었으면 고른 것 전부, 아니면 그 하나.
 * - 묶음: 그 묶음의 모든 줄(보이지 않는 다른 언어 줄도 서버가 함께 넣는다)
 * - 줄: 이어진 범위로 골랐으면 두 끝만 싣고 span을 켠다 - 서버가 그 사이의 **같은 묶음** 줄(숨은 다른 언어 줄 포함)을 함께 넣는다.
 *   띄엄띄엄 골랐으면 그 줄들만. exact면 범위로 골랐어도 고른 줄만 싣는다(언어 바꾸기 - 사이의 숨은 번역 줄까지 바뀌면 안 된다)
 * lineOrder는 그 묶음에서 고를 수 있는 줄의 차례다. 문서째는 손질 대상이 아니다(null)
 */
export function buildEditTarget(pick: PickState, source: SourceRef, lineOrder: readonly number[], exact = false): AsisEditTarget | null {
  if (source.kind === "document") return null;
  if (source.kind === "group") {
    const isPicked = pick.lines.length === 0 && pick.groups.includes(source.id);
    return { group_ids: isPicked ? [...pick.groups] : [source.id] };
  }
  if (!pick.lines.includes(source.id) || pick.lines.length < 2) return { line_ids: [source.id] };
  if (exact) return { line_ids: [...pick.lines] };
  const places = pick.lines.map((id) => lineOrder.indexOf(id));
  const isRun = places.every((place) => place >= 0) && Math.max(...places) - Math.min(...places) + 1 === pick.lines.length;
  if (!isRun) return { line_ids: [...pick.lines] };
  const sorted = [...pick.lines].sort((a, b) => lineOrder.indexOf(a) - lineOrder.indexOf(b));
  return { line_ids: [sorted[0], sorted[sorted.length - 1]], span: true };
}

/** 손질이 닿는 줄 수를 말로 옮길 때의 갈래 - 창 제목 옆에 "묶음 2개" · "줄 3개" · "표"로 보인다 */
export function countEditTarget(target: AsisEditTarget, pick: PickState): { kind: "groups" | "lines" | "table"; n: number } {
  if (target.table_index !== undefined) return { kind: "table", n: 1 };
  if (target.group_ids !== undefined) return { kind: "groups", n: target.group_ids.length };
  return { kind: "lines", n: target.span ? pick.lines.length : (target.line_ids?.length ?? 0) };
}

// --- 왼쪽 칸의 줄: 표 머리 줄을 끼운다 ---

export type LineRow = { type: "table"; table: AsisTable } | { type: "line"; line: AsisLine };

/**
 * 펼친 묶음의 줄 - 표의 줄이 처음 나오는 자리 앞에 그 표의 머리 줄을 하나 끼운다(표 전체에 쓰는 도구의 손잡이).
 * 띠 표(제목 줄 하나로 읽는 표)는 머리 줄을 두지 않는다 - 그 제목 줄의 메뉴가 표 도구를 갖는다. 안쪽 표는 제 머리 줄을 따로 갖는다.
 * 머리 글 줄(서버 heading_line_id)은 뺀다 - 묶음 행이 그 글을 보인다(원칙 1 "한 번만", 1차 T1)
 */
export function listLineRows(lines: readonly AsisLine[], tables: readonly AsisTable[], headingLineId: number | null = null): LineRow[] {
  const byIndex = new Map(tables.map((table) => [table.index, table]));
  const seen = new Set<number>();
  const rows: LineRow[] = [];
  for (const line of lines) {
    const table = line.table_index === undefined ? undefined : byIndex.get(line.table_index);
    if (table !== undefined && table.read_as !== "heading" && !seen.has(table.index)) {
      seen.add(table.index);
      rows.push({ type: "table", table });
    }
    // 머리 글 줄이 표 칸이어도 그 표의 머리 줄은 남는다 - 표 도구 · Preview 짚기의 손잡이
    if (line.id === headingLineId) continue;
    rows.push({ type: "line", line });
  }
  return rows;
}

/** 메뉴 항목 하나의 상태 - 꺼졌으면 까닭(메시지 키). To-be tobe-edit-model의 TobeMenuItem과 같은 꼴 */
export interface EditMenuItem {
  enabled: boolean;
  reason: string | null;
}

/**
 * 줄의 숨기기 · 보이기(To-be readVisibilityItem과 같은 꼴, 사용자 결정 2026-12-10 "두 고침 도구는 같아야 한다") - 숨은 줄은 Show line, 보이는 줄은 Hide line.
 * Hide line의 켜짐은 서버 can_hide만 읽는다(line_hide.can_hide_lines - 손질 lang 검사와 같은 함수, 화면은 줄을 세지 않는다 - G15). 꺼진 까닭은 그 거절 코드의 문구
 * rule.asis_line_hide_last(묶음의 마지막 출력 언어 줄 · 대신 보인 줄 - 묶음째 빼려면 N/A). 항목이 없는 줄(null): 숨은 잡음 줄(Not noise로 보인다) ·
 * 이미 출력 언어인 숨은 줄(언어로 보일 수 없다) · 그림 줄(언어가 없다 - 서버 LANG_KINDS)
 */
export function readVisibilityItem(line: AsisLine, outputLang: "ko" | "en"): { isHidden: boolean; hide: EditMenuItem } | null {
  const isHidden = line.hidden === true;
  if (line.kind === "figure" || (isHidden && (line.is_noise === true || line.lang === outputLang))) return null;
  return { isHidden, hide: line.can_hide === true ? { enabled: true, reason: null } : { enabled: false, reason: "rule.asis_line_hide_last" } };
}

/** 그 줄이 든 표 - 표 밖 줄이면 undefined */
export function findLineTable(line: AsisLine, tables: readonly AsisTable[]): AsisTable | undefined {
  return line.table_index === undefined ? undefined : tables.find((table) => table.index === line.table_index);
}

/** 표를 다르게 읽을 수 있는 방식 - 띠 표는 제목 줄 ↔ 칸 줄, 그 밖의 표는 칸 줄 ↔ 행 줄(서버가 같은 규칙으로 거절한다: table_read_not_allowed) */
export function listReadChoices(table: AsisTable): AsisTable["read_as"][] {
  const all: AsisTable["read_as"][] = table.read_as_auto === "heading" ? ["heading", "paragraphs"] : ["paragraphs", "rows"];
  return all.filter((mode) => mode !== table.read_as);
}

// --- 창의 기본값 ---

/** Start group here 창의 처음 값 - 그 줄의 읽은 번호(끝 점은 뗀다). 번호가 없거나 글머리표면 빈 칸 */
export function readDefaultKey(line: Pick<AsisLine, "number"> | undefined): string {
  const number = (line?.number ?? "").trim().replace(/\.+$/, "");
  return /^\d+(\.\d+)*$/.test(number) ? number : "";
}

/** 그 문서에 지금 있는 묶음 열쇠(문서 차례) - Move to group 창의 고르는 목록 */
export function listGroupKeys(document: AsisDocument | undefined): string[] {
  return document === undefined ? [] : document.groups.map((group) => group.key);
}

/** 친 글이 든 열쇠만(대소문자 무시) - 친 글과 똑같은 열쇠는 뺀다(이미 그 값이다) */
export function filterGroupKeys(keys: readonly string[], typed: string, limit = 12): string[] {
  const needle = typed.trim().toLowerCase();
  const found = needle === "" ? keys : keys.filter((key) => key.toLowerCase().includes(needle) && key.toLowerCase() !== needle);
  return found.slice(0, limit);
}

/** 창에 친 열쇠 - 앞뒤 빈 글자를 떼고 사이 빈 글자는 하나로(서버 clean_group_key와 같은 다듬기 - 보내기 전에 빈 값만 가린다) */
export function cleanGroupKey(typed: string): string {
  return typed.trim().split(/\s+/).filter(Boolean).join(" ");
}

/** 서버가 준 자리들(문장마다 나누기)에서 자른 조각 글 - 미리보기만 한다(자리는 서버 sentence-cuts 값, 화면이 문장을 셈하지 않는다) */
export function listSplitPieces(text: string, cuts: readonly number[]): string[] {
  const edges = [0, ...cuts, text.length];
  return edges.slice(1).map((end, index) => text.slice(edges[index], end).trim());
}

/** 나눌 자리가 쓸 만한가 - 양쪽에 글자가 남아야 한다(서버가 split_at_edge로 다시 본다) */
export function canSplitAt(text: string, at: number): boolean {
  return at > 0 && at < text.length && text.slice(0, at).trim() !== "" && text.slice(at).trim() !== "";
}

// --- ⚠ ---

export function countBreaks(documents: readonly AsisDocument[]): number {
  let total = 0;
  for (const document of documents) for (const group of document.groups) total += group.breaks?.length ?? 0;
  return total;
}

/** 첫 ⚠가 붙은 묶음 - 위쪽 알림의 Go */
export function findFirstBreakGroup(documents: readonly AsisDocument[]): AsisGroup | undefined {
  for (const document of documents) for (const group of document.groups) if ((group.breaks?.length ?? 0) > 0) return group;
  return undefined;
}

/** ⚠의 까닭 글 - 서버가 보낸 앞 번호 → 이 번호(prev_key · 묶음 열쇠, 화면이 번호를 다시 견주지 않는다). 여럿이면 " · "로 */
export function formatBreakJumps(group: AsisGroup): string {
  return (group.breaks ?? []).map((found) => `${found.prev_key} → ${group.key}`).join(" · ");
}

/** ⚠ 창의 두 줄 - 앞에 열쇠를 연 줄과 차례가 튄 줄. 표 안 줄이면 표째 도구(Not a group start)도 낸다 */
export interface BreakSide {
  lineId: number;
  text: string;
  key: string;
  tableIndex: number | null;
}

export function readBreakSides(group: AsisGroup, found: AsisBreak): { prev: BreakSide; here: BreakSide } {
  return {
    prev: { lineId: found.prev_line_id, text: found.prev_text, key: found.prev_key, tableIndex: found.prev_table_index },
    here: { lineId: found.line_id, text: found.text, key: group.key, tableIndex: found.table_index },
  };
}

// --- 되돌리기 차례 ---

/** 이 화면에서 한 쓰기 하나 - 매핑 저장이거나 어느 문서의 As-is 손질 · To-be 구조 고침 */
export type UndoEntry = { kind: "mapping" } | { kind: "asis"; documentId: number } | { kind: "tobe"; documentId: number };

/** 기억해 두는 쓰기 수 - 넘으면 오래된 것부터 잊는다(잊은 뒤의 Ctrl+Z는 매핑 되돌리기로 간다) */
export const MAX_UNDO_ENTRIES = 200;

export function pushUndo(stack: readonly UndoEntry[], entry: UndoEntry): UndoEntry[] {
  return [...stack, entry].slice(-MAX_UNDO_ENTRIES);
}

/**
 * Ctrl+Z가 되돌릴 것 - 이 화면에서 마지막으로 한 쓰기가 As-is 손질 · To-be 구조 고침이면 그 문서의 마지막 고침, 아니면 매핑 저장.
 * 기억이 비었으면(막 들어왔거나 다시 읽은 뒤) 매핑 되돌리기다 - 서버가 내 마지막 저장을 안다
 */
export function peekUndo(stack: readonly UndoEntry[]): UndoEntry {
  return stack[stack.length - 1] ?? { kind: "mapping" };
}

export function popUndo(stack: readonly UndoEntry[]): UndoEntry[] {
  return stack.slice(0, -1);
}

function dropLastUndo(stack: readonly UndoEntry[], kind: "asis" | "tobe", documentId: number): UndoEntry[] {
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const entry = stack[index];
    if (entry.kind === kind && entry.documentId === documentId) return [...stack.slice(0, index), ...stack.slice(index + 1)];
  }
  return [...stack];
}

/** 문서 메뉴에서 그 문서의 손질을 되돌렸다 - 기억에서 그 문서의 마지막 손질을 뺀다 */
export function dropLastAsisUndo(stack: readonly UndoEntry[], documentId: number): UndoEntry[] {
  return dropLastUndo(stack, "asis", documentId);
}

/** To-be 문서 머리 메뉴에서 그 문서의 구조 고침을 되돌렸다 - 기억에서 그 문서의 마지막 구조 고침을 뺀다 */
export function dropLastTobeUndo(stack: readonly UndoEntry[], documentId: number): UndoEntry[] {
  return dropLastUndo(stack, "tobe", documentId);
}

// --- 응답을 화면 상태에 ---

/** 손질 응답의 문서로 그 문서를 갈아 끼운다 - 다른 문서는 그대로 */
export function replaceDocument(documents: readonly AsisDocument[], changed: AsisDocument): AsisDocument[] {
  return documents.map((document) => (document.id === changed.id ? changed : document));
}

// --- 메뉴를 연 대상 ---

/** 손질 메뉴를 연 대상 - 문서 · 묶음 · 줄(숨은 줄 · 묶음 밖 줄은 group이 null이거나 line.hidden) · 표(머리 줄) */
export type EditSubject =
  | { kind: "document"; document: AsisDocument }
  | { kind: "group"; document: AsisDocument; group: AsisGroup }
  | { kind: "line"; document: AsisDocument; group: AsisGroup | null; line: AsisLine }
  | { kind: "table"; document: AsisDocument; table: AsisTable };

/** 그 묶음에서 고를 수 있는 줄의 차례 - 내용 줄이고 숨은 줄이 아니다 */
export function listPickableLines(group: AsisGroup): number[] {
  return group.lines.filter((line) => line.is_content !== false && line.hidden !== true).map((line) => line.id);
}

/** 대상 → 손질이 닿을 줄. 숨은 줄 · 묶음 밖 줄은 그 줄 하나, 표는 그 표(안쪽 표 포함). exact면 줄 범위도 고른 줄만(buildEditTarget) */
export function buildSubjectTarget(subject: EditSubject, pick: PickState, exact = false): AsisEditTarget | null {
  if (subject.kind === "document") return null;
  if (subject.kind === "table") return { table_index: subject.table.index };
  if (subject.kind === "group") return buildEditTarget(pick, { kind: "group", id: subject.group.id }, []);
  if (subject.group === null || subject.line.hidden === true) return { line_ids: [subject.line.id] };
  return buildEditTarget(pick, { kind: "line", id: subject.line.id }, listPickableLines(subject.group), exact);
}

/** Start group here 창의 처음 값을 줄 첫 줄 - 줄이면 그 줄, 묶음이면 그 묶음의 첫 줄 */
export function findSubjectFirstLine(subject: EditSubject): AsisLine | undefined {
  if (subject.kind === "line") return subject.line;
  return subject.kind === "group" ? subject.group.lines[0] : undefined;
}

/** Join with next가 보낼 줄 - 그 줄과, 같은 묶음에서 바로 다음에 보이는 내용 줄(없으면 그 줄만 - 서버가 문서에서 이웃을 찾는다) */
export function listJoinLines(subject: EditSubject): number[] {
  if (subject.kind !== "line") return [];
  const order = subject.group === null ? [] : listPickableLines(subject.group);
  const next = order[order.indexOf(subject.line.id) + 1];
  return order.includes(subject.line.id) && next !== undefined ? [subject.line.id, next] : [subject.line.id];
}
