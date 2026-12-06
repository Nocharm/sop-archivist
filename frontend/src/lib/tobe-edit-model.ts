// To-be 구조 고침의 화면 규칙 - 메뉴 항목이 켜지는지(서버가 보낸 can_demote · edge만 읽는다 - tobe_structure의 사본을 두지 않는다, G15),
// 고침 입력 만들기, 확인 창의 수 · 받는 섹션, "고침" 표시의 글. 판정은 서버가 다시 한다 - 여기서 켠 항목도 서버가 거절할 수 있고(그 까닭은 rule.* 문구).

import type { TobeDocument, TobeEditMark, TobeLine, TobeNode } from "./api-assign";
import type { TobeEditInput, TobeMovedMapping } from "./api-tobe-edit";

/** 메뉴를 연 대상 - 섹션 줄 · 펼친 섹션의 글 줄 · 문서 머리 */
export type TobeEditSubject =
  | { kind: "node"; document: TobeDocument; node: TobeNode }
  /** isFirst - 서버가 보낸 섹션 글(/lines)의 첫 줄인가 */
  | { kind: "line"; document: TobeDocument; nodeId: number; line: TobeLine; isFirst: boolean }
  | { kind: "document"; document: TobeDocument };

/** 메뉴 항목 하나 - 꺼졌으면 까닭(i18n 열쇠, 흐린 항목의 툴팁) */
export interface TobeMenuItem {
  enabled: boolean;
  reason: string | null;
}

const ON: TobeMenuItem = { enabled: true, reason: null };
const off = (reason: string): TobeMenuItem => ({ enabled: false, reason });

/** 섹션 줄의 ⋯ - 번호 · 제목은 늘, 합치기는 서버가 앞 섹션이 있다고 보낸 섹션만 */
export function readNodeMenu(node: TobeNode): { relabel: TobeMenuItem; demote: TobeMenuItem } {
  return { relabel: ON, demote: node.can_demote === true ? ON : off("assign.tobeEdit.demoteOff") };
}

/** 글 줄의 ⋯ - 새 섹션은 섹션 첫 줄이 아닐 때, 앞(뒤) 섹션으로는 서버가 그 경계에 닿았다고 보낸 줄만 */
export function readLineMenu(line: TobeLine, isFirst: boolean): { promote: TobeMenuItem; movePrev: TobeMenuItem; moveNext: TobeMenuItem } {
  const edge = line.edge ?? null;
  return {
    promote: isFirst ? off("assign.tobeEdit.promoteOff") : ON,
    movePrev: edge === "first" || edge === "both" ? ON : off("assign.tobeEdit.movePrevOff"),
    moveNext: edge === "last" || edge === "both" ? ON : off("assign.tobeEdit.moveNextOff"),
  };
}

/** 문서 머리 ⋯의 되돌리기 - 그 문서에 고침이 있을 때만(남의 것이면 서버가 undo_conflict로 거절한다) */
export function readUndoItem(document: TobeDocument): TobeMenuItem {
  return document.last_edit ? ON : off("assign.tobeEdit.undoOff");
}

/** 서버가 보낸 섹션 글(문서 차례)의 첫 줄인가 - 새 섹션을 열 수 없는 줄(서버 reason first_line). 순서는 서버 값이고 화면은 셈하지 않는다 */
export function isSectionFirstLine(lines: readonly TobeLine[], lineId: number): boolean {
  return lines.length > 0 && lines[0].id === lineId;
}

export function buildMoveInput(documentId: number, lineId: number, direction: "prev" | "next"): TobeEditInput {
  return { document_id: documentId, op: "move_lines", line_ids: [lineId], direction };
}

/** 새 섹션 시작 - 번호를 비우면 서버가 그 줄 앞 번호를 읽는다(못 읽으면 tobe_label_invalid missing) */
export function buildPromoteInput(documentId: number, lineId: number, label: string): TobeEditInput {
  const typed = label.trim();
  return { document_id: documentId, op: "promote", line_ids: [lineId], ...(typed === "" ? {} : { label: typed }) };
}

export function buildDemoteInput(documentId: number, nodeId: number): TobeEditInput {
  return { document_id: documentId, op: "demote", node_id: nodeId };
}

/** 고치기 창이 처음 보일 제목 - 출력 언어 제목이 없어 다른 언어로 대신 보인 섹션은 빈칸(그 언어 제목을 새로 적는다) */
export function readInitialTitle(node: TobeNode): string {
  return node.title_fallback ? "" : node.title;
}

/** 번호 · 제목 고치기 - 바뀐 칸만 싣는다. 제목은 출력 언어 것만(다른 언어 제목은 그대로). 바뀐 것이 없으면 null */
export function buildRelabelInput(documentId: number, node: TobeNode, typed: { label: string; title: string }, lang: "ko" | "en"): TobeEditInput | null {
  const label = typed.label.trim();
  const title = typed.title.trim();
  const changesLabel = label !== "" && label !== node.label;
  const changesTitle = title !== readInitialTitle(node).trim();
  if (!changesLabel && !changesTitle) return null;
  return {
    document_id: documentId,
    op: "relabel",
    node_id: node.id,
    ...(changesLabel ? { label } : {}),
    ...(changesTitle ? (lang === "ko" ? { title_ko: title } : { title_en: title }) : {}),
  };
}

/** 확인 창의 묶음 수 - 옮겨지는 As-is 대상(문서 · 묶음 · 줄)마다 하나 */
export function countMovedSources(moved: readonly TobeMovedMapping[]): number {
  return new Set(moved.map((item) => `${item.source_kind}:${item.source_id}`)).size;
}

/** 매핑을 받는 섹션 - 합치기는 앞 섹션, 새 섹션 되돌리기는 원래 섹션(한 고침의 받는 곳은 하나다) */
export function readMoveTarget(moved: readonly TobeMovedMapping[]): number | null {
  return moved.length === 0 ? null : moved[0].to_node_id;
}

/** 구조 고침 응답의 나무로 그 문서를 갈아 끼운다 - 다른 문서는 그대로 */
export function replaceTobeDocument(documents: readonly TobeDocument[], changed: TobeDocument): TobeDocument[] {
  return documents.map((document) => (document.id === changed.id ? changed : document));
}

/** "고침" 표시 툴팁의 무엇(i18n 열쇠) */
export function getEditOpKey(mark: TobeEditMark): string {
  return `assign.tobeEdit.op.${mark.op}`;
}
