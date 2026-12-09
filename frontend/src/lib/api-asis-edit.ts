// As-is 손질의 API - 손질 하나 보내기 · 되돌리기, 문단 Excel 받기 · 되받기(docs/architecture/api-contract.md 3.2 · 3.3절).
// 묶음 열쇠 · 차례 튐 · 매핑 이동은 서버가 정해 보낸다 - 화면은 그 값을 그리고 다시 셈하지 않는다.

import { apiFetch, apiFetchBlobWithName } from "./api";
import type { AsisDocument, TableReadAs, TargetKind } from "./api-assign";
import type { PreviewSheet } from "./api-export";

export type AsisEditOp = "key_start" | "key_pin" | "reset" | "dismiss" | "lang" | "noise" | "split" | "join" | "read_as";
export type LineLang = "ko" | "en" | "neutral";

/** 손질의 대상 - 셋을 더한 것. 보이지 않는 다른 언어 줄도 범위 · 묶음 · 표에는 함께 든다 */
export interface AsisEditTarget {
  line_ids?: number[];
  /** 줄들의 처음부터 끝까지 문서 차례의 모든 줄(Shift+클릭 범위) */
  span?: boolean;
  group_ids?: number[];
  /** 그 표와 안쪽 표의 모든 줄 */
  table_index?: number;
}

export interface AsisEditInput extends AsisEditTarget {
  document_id: number;
  op: AsisEditOp;
  value?: string | boolean | LineLang | TableReadAs;
  /** split - 줄 글 안에서 뒤 조각이 시작하는 자리 */
  at?: number;
  /** split - 뒤 조각들이 시작하는 자리 여럿(오름차순, at과 함께 쓰지 않는다) - 문장마다 나누기, 손질 한 번 · 되돌리기 한 번 */
  cuts?: number[];
  /** join - 두 줄의 매핑이 다를 때 남길 쪽 */
  keep?: "front" | "back";
  /** 매핑이 옮겨지거나 지워지는 손질을 확인하고 보낸다 */
  confirm?: boolean;
}

export interface MovedMapping {
  from_key: string;
  to_key: string | null;
  mode: "moved" | "same" | "lines" | "dropped";
  targets: { kind: TargetKind; node_id: number | null }[];
  lines: number;
}

export type AsisEditQuestion =
  | { kind: "join"; front: { kind: TargetKind; node_id: number | null }[]; back: { kind: TargetKind; node_id: number | null }[] }
  | { kind: "table"; lines: number };

export interface AsisEditResult {
  /** false면 확인이 필요해 쓰지 않았다 - moved_mappings · question을 보이고 confirm(붙이기는 keep)을 실어 다시 보낸다 */
  applied: boolean;
  /** false면 바뀐 것이 없다 */
  changed: boolean;
  revision: number;
  /** 바뀐 문서의 묶음 전체 - applied가 false면 null */
  document: AsisDocument | null;
  moved_mappings: MovedMapping[];
  question: AsisEditQuestion | null;
}

function buildHiddenQuery(withHidden: boolean): string {
  return withHidden ? "?with_hidden=1" : "";
}

export function postAsisEdit(bundleId: number, body: AsisEditInput & { revision: number; base_edit_id: number | null }, withHidden: boolean): Promise<AsisEditResult> {
  return apiFetch<AsisEditResult>(`/bundles/${bundleId}/asis/edits${buildHiddenQuery(withHidden)}`, { method: "POST", body: JSON.stringify(body) });
}

/** 문장마다 나누기의 자리 - 둘째 문장부터의 시작 자리(서버 segment.split_sentences). 나누기 창을 열 때만 읽는다 */
export function getSentenceCuts(bundleId: number, lineId: number): Promise<{ cuts: number[] }> {
  return apiFetch<{ cuts: number[] }>(`/bundles/${bundleId}/asis/lines/${lineId}/sentence-cuts`);
}

/** 그 문서의 마지막 손질을 되돌린다 */
export function undoAsisEdit(bundleId: number, body: { revision: number; document_id: number; base_edit_id: number | null }, withHidden: boolean): Promise<AsisEditResult> {
  return apiFetch<AsisEditResult>(`/bundles/${bundleId}/asis/undo${buildHiddenQuery(withHidden)}`, { method: "POST", body: JSON.stringify(body) });
}

// --- 문단 Excel (3.3절) ---

export interface ParagraphImportDocument {
  document_id: number;
  doc_no: string;
  title: string;
  changed_lines: number;
  noise_lines: number;
  new_groups: number;
  vanishing_groups: number;
  vanishing_with_mappings: number;
  moved_mappings: MovedMapping[];
}

export interface ParagraphImport {
  applied: boolean;
  revision: number;
  documents: ParagraphImportDocument[];
}

/** 문단 Excel을 받는다 - documentId가 없으면 묶음의 As-is 전부(문서마다 시트 하나). 이름은 서버가 짓는다 */
export async function downloadParagraphExcel(bundleId: number, documentId: number | null, fallbackName: string): Promise<{ blob: Blob; fileName: string }> {
  const query = documentId === null ? "" : `?document_id=${documentId}`;
  const { blob, fileName } = await apiFetchBlobWithName(`/bundles/${bundleId}/asis/paragraph-excel${query}`);
  return { blob, fileName: fileName ?? fallbackName };
}

/** 배정 바닥 시트의 As-is 문단 탭 - 문서 하나의 문단 시트(Export 미리보기 꼴, 잡음 줄 없음). aroundGroup이면 그 묶음 둘레 창 */
export function getParagraphSheet(bundleId: number, documentId: number, signal?: AbortSignal, aroundGroup?: number): Promise<PreviewSheet> {
  const around = aroundGroup === undefined ? "" : `&around_group_id=${aroundGroup}`;
  return apiFetch<PreviewSheet>(`/bundles/${bundleId}/asis/paragraph-sheet?document_id=${documentId}${around}`, { signal });
}

function buildFileForm(file: { bytes: ArrayBuffer; fileName: string }): FormData {
  const form = new FormData();
  form.append("file", new Blob([file.bytes]), file.fileName);
  return form;
}

/** 되받기 미리 보기 - 무엇이 바뀔지만 센다(쓰지 않는다) */
export function previewParagraphExcel(bundleId: number, file: { bytes: ArrayBuffer; fileName: string }): Promise<ParagraphImport> {
  return apiFetch<ParagraphImport>(`/bundles/${bundleId}/asis/paragraph-excel/preview`, { method: "POST", body: buildFileForm(file) });
}

export function applyParagraphExcel(bundleId: number, file: { bytes: ArrayBuffer; fileName: string }, revision: number): Promise<ParagraphImport> {
  const form = buildFileForm(file);
  form.append("revision", String(revision));
  return apiFetch<ParagraphImport>(`/bundles/${bundleId}/asis/paragraph-excel/apply`, { method: "POST", body: form });
}
