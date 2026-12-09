// To-be 구조 고침의 API - 고침 하나 보내기 · 되돌리기(docs/architecture/api-contract.md 4.1절, 제품 명세 §2.3 To-be 구조 바로잡기).
// 경계인가(edge) · 합칠 곳이 있나(demote_into) · 옮겨질 매핑은 서버가 정해 보낸다 - 화면은 그 값을 그리고 다시 셈하지 않는다.

import { apiFetch } from "./api";
import type { TobeDocument } from "./api-assign";

export type TobeEditOp = "move_lines" | "promote" | "demote" | "relabel" | "start_group" | "drop_group" | "lang";

/** 고침 하나 - op마다 쓰는 칸이 다르다(move_lines: line_ids · direction, promote: line_ids · label?, demote: node_id, relabel: node_id · label · 제목,
 * start_group: line_ids(하나) · key, drop_group: node_id, lang: line_ids · value) */
export interface TobeEditInput {
  document_id: number;
  op: TobeEditOp;
  line_ids?: number[];
  direction?: "prev" | "next";
  node_id?: number;
  /** promote(없으면 서버가 머리 줄 앞 번호를 읽는다) · relabel - 그 수준의 번호 꼴 */
  label?: string;
  title_ko?: string;
  title_en?: string;
  /** start_group - 묶음 열쇠(Excel Step No. 앞 글자) */
  key?: string;
  /** lang - 줄의 바꿀 언어(보이기는 출력 언어, 숨기기는 다른 언어) */
  value?: "ko" | "en";
  /** 매핑이 옮겨지는 고침을 확인하고 보낸다 */
  confirm?: boolean;
}

export interface TobeMovedMapping {
  source_kind: "document" | "group" | "line";
  source_id: number;
  from_node_id: number;
  to_node_id: number;
  /** same = 받는 섹션에도 같은 As-is 대상이 이미 보내져 있어 하나로 합쳐진다 */
  mode: "moved" | "same";
}

export interface TobeEditResult {
  /** false면 확인이 필요해 쓰지 않았다 - moved_mappings를 보이고 confirm을 실어 다시 보낸다 */
  applied: boolean;
  /** false면 바뀐 것이 없다(revision 그대로) */
  changed: boolean;
  revision: number;
  moved_mappings: TobeMovedMapping[];
  /** 고친 문서의 나무(/tobe 꼴) - applied가 false면 null */
  document: TobeDocument | null;
}

export function postTobeEdit(bundleId: number, body: TobeEditInput & { revision: number; base_edit_id: number | null }): Promise<TobeEditResult> {
  return apiFetch<TobeEditResult>(`/bundles/${bundleId}/tobe/edits`, { method: "POST", body: JSON.stringify(body) });
}

/** 그 문서의 마지막 구조 고침(내 것)을 되돌린다 */
export function undoTobeEdit(bundleId: number, body: { revision: number; document_id: number; base_edit_id: number | null; confirm?: boolean }): Promise<TobeEditResult> {
  return apiFetch<TobeEditResult>(`/bundles/${bundleId}/tobe/undo`, { method: "POST", body: JSON.stringify(body) });
}
