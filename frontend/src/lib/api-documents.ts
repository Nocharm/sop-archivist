// 문서 API - 목록 · 업로드(파일 하나에 요청 하나) · 정보 고치기 · 옛 꼴 물음의 답 · To-be 다시 읽기 · 지우기 영향 · 지우기 · 원본 파일 · 도형 흐름도 그림(docs/architecture/api-contract.md "문서").
// 쓰기 응답은 묶음의 새 revision을 싣는다 - 화면은 bundle-store에 넣고 다음 쓰기에 싣는다. 업로드만 revision을 보내지 않는다.

import { apiFetch, apiFetchBlob, apiFetchBlobWithName } from "./api";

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

/** 템플릿 점수(N05) - 참고일 뿐 막지 않는다. 값과 판정(old_format)은 서버가 계산했다 */
export interface TemplateScore {
  /** 구조 항목 통과 수 / 항목 수 × 100 - 종류가 other면 null */
  score: number | null;
  /** 항목마다 통과 - WI 6항목 · SOP 5항목 */
  checks: Record<string, boolean>;
  /** 템플릿 스타일 문단 비율(0~1) - 활성 템플릿이 없으면 null */
  style_share: number | null;
  /** 템플릿 밖 아이콘 종류 수 - 활성 템플릿이 없으면 null */
  odd_icons: number | null;
  /** 옛 꼴 점수(50 미만) - Old format? 칩 */
  old_format: boolean;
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
  /** 종류가 업로드 때 짐작한 것(guess)인지 사람이 고친 것(human)인지 */
  kind_source: "guess" | "human";
  /** 템플릿 점수(N05) - 읽은 To-be만, 그 밖에는 null */
  template: TemplateScore | null;
  /** "To-be가 맞나요?"를 물을 문서(옛 꼴 점수 · 아직 묻지 않음) - 화면은 올린 그 문서에 한 번 묻는다 */
  ask_side: boolean;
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

/** 옛 꼴 물음의 답 - keep은 To-be로 두고(창을 닫아도 keep), move는 As-is로 옮긴다(To-be 마디 · 매핑을 지우고 As-is 줄 · 묶음을 만든다) */
export type SideAnswer = "keep" | "move";

export function answerSideQuestion(documentId: number, body: { revision: number; answer: SideAnswer }): Promise<DocumentWrite> {
  return apiFetch<DocumentWrite>(`/documents/${documentId}/side-answer`, { method: "POST", body: JSON.stringify(body) });
}

/** 다시 읽기 미리 보기의 마디 칸 - label은 서버가 꾸민 번호 글(format_node_label), title은 묶음 출력 언어(없으면 다른 언어) */
export interface RereadNodeBefore {
  path: string;
  label: string;
  title: string;
  /** 지금 이 마디로 간 매핑 수 */
  mappings: number;
  /** 다른 섹션으로 옮겨 나가는 수 */
  moved_out: number;
}

export interface RereadNodeAfter {
  path: string;
  label: string;
  title: string;
  /** 다시 읽은 뒤의 매핑 수(옮겨 온 것 포함) */
  mappings: number;
  /** 다른 마디에서 옮겨 오는 수 */
  moved_in: number;
}

/** 바뀌는 마디 한 줄 - added는 before가, removed는 after가 null */
export interface RereadRow {
  change: "added" | "removed" | "changed";
  before: RereadNodeBefore | null;
  after: RereadNodeAfter | null;
}

/** 다시 읽기 숫자 - 섹션 수는 보이는 섹션 마디 */
export interface RereadCounts {
  sections_before: number;
  sections_after: number;
  mappings_kept: number;
  mappings_moved: number;
  mappings_merged: number;
  mappings_removed: number;
  edits_removed: number;
}

export interface RereadResult {
  /** 새 나무가 지금과 같고 구조 고침이 없으면 false - 아무것도 쓰지 않는다 */
  changed: boolean;
  /** 썼다(apply: true이고 바뀐 것이 있었다) */
  applied: boolean;
  bundle_revision: number;
  counts: RereadCounts;
  /** 바뀌는 마디만, 새 나무 차례 - 앞 200행까지 */
  rows: RereadRow[];
  /** rows에 싣지 못하고 넘친 행 수 */
  more_rows: number;
  /** 쓴 뒤에만 - 문서 줄 */
  document: SopDocument | null;
}

/** To-be 다시 읽기(1차 B4) - 저장된 추출로 섹션 나무를 다시 짓는다. apply: false는 미리 보기(쓰지 않는다), true는 묶음 쓰기 */
export function rereadTobe(documentId: number, body: { revision: number; apply: boolean }, signal?: AbortSignal): Promise<RereadResult> {
  return apiFetch<RereadResult>(`/documents/${documentId}/tobe-reread`, { method: "POST", body: JSON.stringify(body), signal });
}

/** 지우면 함께 지워지는 매핑 수 - 0이 아니면 화면이 먼저 묻는다 */
export function getDocumentImpact(documentId: number): Promise<{ mappings: number }> {
  return apiFetch<{ mappings: number }>(`/documents/${documentId}/impact`);
}

export function deleteDocument(documentId: number, revision: number): Promise<{ bundle_revision: number }> {
  return apiFetch<{ bundle_revision: number }>(`/documents/${documentId}?revision=${revision}`, { method: "DELETE" });
}

/** 올린 원본 파일 그대로와 올린 이름 - 원본 보기가 화면에서 그린다(구성원만, 서버는 캐시에 남기지 않는다). 바이트가 없는 문서는 404 */
export function fetchDocumentFile(documentId: number): Promise<{ blob: Blob; fileName: string | null }> {
  return apiFetchBlobWithName(`/documents/${documentId}/file`);
}

/** 원본의 도형 흐름도 하나(Word 도형 캔버스 · 묶음) - 서버가 마지막 추출에서 읽은 자리. key는 그 추출의 블록 seq(문서 안에서 하나) */
export interface DrawingPlace {
  key: number;
  /** 그 그림이 난 문단 자리(As-is 줄 xml_path와 같은 꼴) */
  xml_path: string;
  /** 같은 문단 안에서 몇 번째 도형 그림인지(0부터) */
  index: number;
  /** 그림 크기(EMU, 1px = 9525) */
  w: number;
  h: number;
}

/** 원본의 도형 흐름도 목록(구성원만) - 없으면 빈 목록 */
export function listDrawings(documentId: number, signal?: AbortSignal): Promise<DrawingPlace[]> {
  return apiFetch<DrawingPlace[]>(`/documents/${documentId}/drawings`, { signal });
}

/** 도형 흐름도 하나를 서버가 다시 그린 PNG(간이 그림) - 못 그리면 404 drawing_not_found */
export function fetchDrawingPng(documentId: number, key: number, signal?: AbortSignal): Promise<Blob> {
  return apiFetchBlob(`/documents/${documentId}/drawings/${key}.png`, { signal });
}
