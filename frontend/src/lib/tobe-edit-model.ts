// To-be 구조 고침의 화면 규칙 - 메뉴 항목이 켜지는지(서버가 보낸 demote_into · edge · can_promote · can_start_group · starts_group · hidden · can_hide만 읽는다 - tobe_structure의 사본을 두지 않는다, G15),
// 고침 입력 만들기, 확인 창의 수 · 받는 섹션, "고침" 표시의 글. 판정은 서버가 다시 한다 - 여기서 켠 항목도 서버가 거절할 수 있고(그 까닭은 rule.* 문구).

import type { TobeDemoteInto, TobeDocument, TobeEditMark, TobeLine, TobeMergedTitleLine, TobeNode } from "./api-assign";
import type { TobeEditInput, TobeMovedMapping } from "./api-tobe-edit";
import { cleanGroupKey } from "./asis-edit-model";

/** 메뉴를 연 대상 - 섹션 줄 · 펼친 섹션의 글 줄 · 문서 머리 */
export type TobeEditSubject =
  | { kind: "node"; document: TobeDocument; node: TobeNode }
  | { kind: "line"; document: TobeDocument; nodeId: number; line: TobeLine }
  | { kind: "document"; document: TobeDocument };

/** 메뉴 항목 하나 - 꺼졌으면 까닭(i18n 열쇠, 흐린 항목의 툴팁) */
export interface TobeMenuItem {
  enabled: boolean;
  reason: string | null;
}

const ON: TobeMenuItem = { enabled: true, reason: null };
const off = (reason: string): TobeMenuItem => ({ enabled: false, reason });

/** 합치기 항목 - 켜짐과 함께 합칠 곳(서버 demote_into, 꺼졌으면 null) */
export interface TobeDemoteItem extends TobeMenuItem {
  into: TobeDemoteInto | null;
}

/** 섹션 줄의 ⋯ - 번호 · 제목은 늘, 합치기는 서버가 합칠 곳(앞 섹션 · 윗섹션)을 보낸 섹션만 */
export function readNodeMenu(node: TobeNode): { relabel: TobeMenuItem; demote: TobeDemoteItem } {
  const into = node.demote_into ?? null;
  return { relabel: ON, demote: into === null ? { ...off("assign.tobeEdit.demoteOff"), into } : { ...ON, into } };
}

/** 합치기 항목의 글(i18n 열쇠) - 윗섹션이면 그 섹션의 번호(intoId - 화면이 마디 지도에서 읽는다)를 함께 */
export function readDemoteText(item: TobeDemoteItem): { key: string; intoId: number | null } {
  return item.into?.kind === "parent" ? { key: "assign.tobeEdit.demoteParent", intoId: item.into.node_id } : { key: "assign.tobeEdit.demote", intoId: null };
}

/** 글 줄의 ⋯ - 새 섹션은 서버가 can_promote로 보낸 줄만(꺼진 까닭은 거절 코드의 세부 문구 rule.tobe_promote_not_allowed.<까닭> - 보내면 받을 문구와 같다),
 * 앞(뒤) 섹션으로는 서버가 그 경계에 닿았다고 보낸 줄만, 묶음 시작은 서버가 can_start_group으로 보낸 줄만(까닭 rule.tobe_group_not_allowed.<까닭>),
 * 묶음 시작 아님은 서버가 starts_group(묶음의 첫 줄)으로 보낸 줄만(G2) */
export function readLineMenu(line: TobeLine): { promote: TobeMenuItem; movePrev: TobeMenuItem; moveNext: TobeMenuItem; startGroup: TobeMenuItem; dropGroup: TobeMenuItem } {
  const edge = line.edge ?? null;
  const block = line.promote_reason ?? null;
  const groupBlock = line.start_group_reason ?? null;
  return {
    promote: line.can_promote === true ? ON : off(block === null ? "rule.tobe_promote_not_allowed" : `rule.tobe_promote_not_allowed.${block}`),
    movePrev: edge === "first" ? ON : off("assign.tobeEdit.movePrevOff"),
    moveNext: edge === "last" ? ON : off("assign.tobeEdit.moveNextOff"),
    startGroup: line.can_start_group === true ? ON : off(groupBlock === null ? "rule.tobe_group_not_allowed" : `rule.tobe_group_not_allowed.${groupBlock}`),
    dropGroup: line.starts_group === true ? ON : off("assign.tobeEdit.notStartOff"),
  };
}

/** Start group here… 창의 처음 열쇠 - 서버가 읽은 줄 앞 번호(front_key, G3), 없으면 빈 칸(화면에서 번호를 읽지 않는다) */
export function readStartGroupKey(line: TobeLine): string {
  return line.front_key ?? "";
}

/** 줄의 숨기기 · 보이기(C2 - As-is와 같은 항목) - 숨은 줄은 보이기, 보이는 줄은 숨기기(서버 can_hide - lang 고침 검사와 같은 함수 tobe_structure.can_hide_lines,
 * 꺼진 까닭은 그 거절 코드의 문구 rule.tobe_line_hide_last - 그 줄이 바로 든 마디(섹션 · 섹션 안 묶음)의 마지막 출력 언어 줄 · 다른 언어로 대신 보인 줄) */
export function readVisibilityItem(line: TobeLine): { isHidden: boolean; hide: TobeMenuItem } {
  return { isHidden: line.hidden === true, hide: line.can_hide === true ? ON : off("rule.tobe_line_hide_last") };
}

/** 숨기기 · 보이기 - 고른 줄 하나의 언어를 value로(보이기는 출력 언어, 숨기기는 다른 언어 - As-is 손질 lang과 같은 꼴) */
export function buildLangInput(documentId: number, lineId: number, value: "ko" | "en"): TobeEditInput {
  return { document_id: documentId, op: "lang", line_ids: [lineId], value };
}

/** 합친(숨긴) 섹션의 제목 줄인가(서버 kind merged_title, 1차 C4) - 그 줄은 ⋯ 메뉴 · 오른쪽 클릭 · 고르기 · Preview 짚기가 없다 */
export function isMergedTitleLine(line: TobeLine | TobeMergedTitleLine): line is TobeMergedTitleLine {
  return line.kind === "merged_title";
}

/** 문서 머리 ⋯의 되돌리기 - 그 문서에 고침이 있을 때만(남의 것이면 서버가 undo_conflict로 거절한다) */
export function readUndoItem(document: TobeDocument): TobeMenuItem {
  return document.last_edit ? ON : off("assign.tobeEdit.undoOff");
}

export function buildMoveInput(documentId: number, lineId: number, direction: "prev" | "next"): TobeEditInput {
  return { document_id: documentId, op: "move_lines", line_ids: [lineId], direction };
}

/** 새 섹션 시작 - 번호를 비우면 서버가 그 줄 앞 번호를 읽는다(못 읽으면 tobe_label_invalid missing) */
export function buildPromoteInput(documentId: number, lineId: number, label: string): TobeEditInput {
  const typed = label.trim();
  return { document_id: documentId, op: "promote", line_ids: [lineId], ...(typed === "" ? {} : { label: typed }) };
}

/** 묶음 시작(G2) - 열쇠는 As-is와 같은 손질(앞뒤 빈 글자 떼기 · 사이 하나로)로 보낸다. 비면 null(창이 확인을 끈다) */
export function buildStartGroupInput(documentId: number, lineId: number, key: string): TobeEditInput | null {
  const typed = cleanGroupKey(key);
  return typed === "" ? null : { document_id: documentId, op: "start_group", line_ids: [lineId], key: typed };
}

/** 묶음 시작 아님(G2) - 그 줄이 여는 묶음(줄이 바로 든 마디)을 닫는다. 줄이 갈 곳(앞 묶음 · 섹션)은 서버가 정한다 */
export function buildDropGroupInput(documentId: number, nodeId: number): TobeEditInput {
  return { document_id: documentId, op: "drop_group", node_id: nodeId };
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

/** 매핑을 받는 섹션 - 합치기는 합칠 곳(앞 섹션 · 윗섹션), 새 섹션 되돌리기는 원래 섹션(한 고침의 받는 곳은 하나다) */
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
