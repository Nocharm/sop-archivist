// 문서 API - 목록 · 업로드(파일 하나에 요청 하나) · 정보 고치기 · 지우기 영향 · 지우기(docs/architecture/api-contract.md "문서").
// 쓰기 응답은 묶음의 새 revision을 싣는다 - 화면은 bundle-store에 넣고 다음 쓰기에 싣는다. 업로드만 revision을 보내지 않는다.

import { apiFetch } from "./api";

export const DOC_SIDES = ["asis", "tobe"] as const;
export type DocSide = (typeof DOC_SIDES)[number];
export const DOC_KINDS = ["SOP", "WI", "other"] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export type DocStatus = "ready" | "rejected" | "failed";

/** 입력 상한 - backend routers/documents.py의 DocNo · Version · Title과 같다 */
export const DOC_NO_MAX = 100;
export const DOC_VERSION_MAX = 50;
export const DOC_TITLE_MAX = 500;

export type DocumentWarning =
  | { kind: "tracked_changes_accepted"; detail: { insertions: number; deletions: number; moves: number; format_changes: number; total: number } }
  | { kind: "no_output_language_lines"; detail: { output_lang: "ko" | "en"; shown_lang: "ko" | "en" } }
  /** To-be 섹션 나무 - 같은 언어에 같은 경로가 또 나와 `#2`를 붙인 마디 수와 그 경로(다섯까지) */
  | { kind: "duplicate_path"; detail: { count: number; paths: string[] } }
  /** To-be 섹션 나무 - 조항 · Chapter 표가 없어 문서 전체가 마디 하나 */
  | { kind: "no_sections"; detail: Record<string, never> }
  /** To-be 섹션 나무 - 본문 글 앞의 숫자가 열었을 수 있는 마디 수와 그 경로(다섯까지). 마디는 그대로다 */
  | { kind: "suspicious_section_number"; detail: { count: number; paths: string[] } };

/** 문서에 고른 공장 · 기기 - 서버가 이름까지 싣는다(N07). source: template(표) · title(제목) · both · human(사람이 저장), 못 읽었으면 null */
export interface DocumentAxis {
  plants: { id: number; name: string }[];
  instruments: { id: number; name: string }[];
  source: "template" | "title" | "both" | "human" | null;
  /** 목록에 없는 To-be 표 값(날값) - 사람에게만 보인다 */
  raw: string | null;
  /** As-is의 제목 짐작이 아직 확인 전이다("제목에서 찾음 - 확인") */
  needs_review: boolean;
}

export interface SopDocument {
  id: number;
  side: DocSide;
  kind: DocKind;
  doc_no: string;
  version: string;
  title: string;
  file_name: string;
  status: DocStatus;
  /** 받지 않았거나(rejected) 실패한(failed) 까닭 - ready면 null */
  reject_code: string | null;
  warnings: DocumentWarning[];
  lang_layout: string | null;
  uploaded_by: string;
  uploaded_at: string;
  /** 템플릿 점수(N05) - 그 모듈이 들어오기 전에는 null */
  template: Record<string, unknown> | null;
  /** 공장 · 기기(N07) - 읽은 문서만(받지 않았거나 실패한 문서는 null) */
  axis: DocumentAxis | null;
  /** 수 - Ready인 To-be 문서는 `{nodes}`(섹션 나무의 마디 수), 그 밖에는 null(As-is 줄 · 묶음 · 아이콘 수는 그 모듈이 더한다) */
  counts: Record<string, unknown> | null;
}

export interface DocumentList {
  documents: SopDocument[];
  bundle_revision: number;
  /** 업로드 상한(바이트) - 넘는 파일은 화면이 읽거나 보내지 않고 거절한다 */
  max_file_bytes: number;
}

export interface DocumentWrite {
  document: SopDocument;
  bundle_revision: number;
}

export interface DocumentUpdateInput {
  revision: number;
  doc_no?: string;
  version?: string;
  title?: string;
  kind?: DocKind;
  /** 값 목록의 id - 빈 목록은 "공통"(거르지 않음). 저장하면 출처가 human이 된다 */
  axis_plants?: number[];
  axis_instruments?: number[];
}

export function listDocuments(bundleId: number, signal?: AbortSignal): Promise<DocumentList> {
  return apiFetch<DocumentList>(`/bundles/${bundleId}/documents`, { signal });
}

/** 읽어 둔 바이트를 원래 이름으로 보낸다(착수 결정 K3 - 고른 File을 다시 읽지 않는다) */
export function uploadDocument(bundleId: number, input: { bytes: ArrayBuffer; fileName: string; side: DocSide }): Promise<DocumentWrite> {
  const form = new FormData();
  form.append("side", input.side);
  form.append("file", new Blob([input.bytes]), input.fileName);
  return apiFetch<DocumentWrite>(`/bundles/${bundleId}/documents`, { method: "POST", body: form });
}

export function updateDocument(documentId: number, body: DocumentUpdateInput): Promise<DocumentWrite> {
  return apiFetch<DocumentWrite>(`/documents/${documentId}`, { method: "PATCH", body: JSON.stringify(body) });
}

/** 지우면 함께 지워지는 매핑 수 - 0이 아니면 화면이 먼저 묻는다 */
export function getDocumentImpact(documentId: number): Promise<{ mappings: number }> {
  return apiFetch<{ mappings: number }>(`/documents/${documentId}/impact`);
}

export function deleteDocument(documentId: number, revision: number): Promise<{ bundle_revision: number }> {
  return apiFetch<{ bundle_revision: number }>(`/documents/${documentId}?revision=${revision}`, { method: "DELETE" });
}
