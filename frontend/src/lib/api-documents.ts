// 문서 API - 목록 · 업로드(파일 하나에 요청 하나) · 정보 고치기 · 옛 꼴 물음의 답 · 다시 읽기(두 쪽) · 지우기 영향 · 지우기 · 원본 파일 · 도형 흐름도 그림(docs/architecture/api-contract.md "문서").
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
  | { kind: "no_output_language_lines"; detail: { output_lang: "ko" | "en"; shown_lang: "ko" | "en" } };

/** 문서에 고른 공장 · 기기 - 서버가 이름까지 싣는다(N07). source: template(표) · title(제목) · both · human(사람이 저장), 못 읽었으면 null */
export interface DocumentAxis {
  plants: { id: number; name: string }[];
  instruments: { id: number; name: string }[];
  source: "template" | "title" | "both" | "human" | null;
  /** 목록에 없는 To-be 표 값(날값) - 사람에게만 보인다 */
  raw: string | null;
  /** As-is의 제목 짐작이 아직 확인 전이다("제목에서 찾음 - 확인") */
  needs_review: boolean;
  /** 공장을 정하지 않은 As-is(서버 is_plant_undecided - Excel 남은 일과 같은 판정) */
  plant_undecided: boolean;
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

/** 옛 꼴 물음의 답 - keep은 To-be로 두고(창을 닫아도 keep), move는 As-is로 옮긴다(그 문서를 가리키는 매핑 · 조작 기록을 지우고 쪽만 바꾼다 - 줄 · 문단은 두 쪽 같은 꼴이라 그대로) */
export type SideAnswer = "keep" | "move";

export function answerSideQuestion(documentId: number, body: { revision: number; answer: SideAnswer }): Promise<DocumentWrite> {
  return apiFetch<DocumentWrite>(`/documents/${documentId}/side-answer`, { method: "POST", body: JSON.stringify(body) });
}

/** 지우기 · 쪽 바꾸기로 함께 지워지는 것의 수 - mappings는 그 문서를 가리키는 매핑, edits는 그 문서의 문단 조작 기록 */
export interface DocumentImpact {
  mappings: number;
  edits: number;
}

/** 다시 읽으면 남는 매핑과 지워지는 것의 수 - 똑같이 나온 문단 · 줄의 매핑은 남는다(서버가 한 번 파싱해 센다) */
export interface RereadImpact {
  mappings_kept: number;
  mappings_removed: number;
  edits: number;
}

/** 다시 읽기를 썼다 - 남긴 수 · 지운 수 · 새 revision · 다시 읽은 문서 줄 */
export interface RereadResult {
  mappings_kept: number;
  mappings_removed: number;
  edits_removed: number;
  bundle_revision: number;
  document: SopDocument;
}

/** 다시 읽기(두 쪽 같다, 한 문단 모델 §7) - 저장된 추출로 업로드와 같은 파서를 다시 돌려 줄 · 문단을 새로 짓고 조작 기록을 지운다. 똑같이 나온 문단의 매핑은 남는다 - 수는 getRereadImpact가 먼저 낸다 */
export function rereadDocument(documentId: number, body: { revision: number }): Promise<RereadResult> {
  return apiFetch<RereadResult>(`/documents/${documentId}/reread`, { method: "POST", body: JSON.stringify(body) });
}

/** 다시 읽기 전에 남고 지워질 수 - 긴 문서는 몇 초 걸린다 */
export function getRereadImpact(documentId: number): Promise<RereadImpact> {
  return apiFetch<RereadImpact>(`/documents/${documentId}/reread-impact`);
}

/** 지우면 함께 지워지는 수 - 화면이 먼저 묻는다 */
export function getDocumentImpact(documentId: number): Promise<DocumentImpact> {
  return apiFetch<DocumentImpact>(`/documents/${documentId}/impact`);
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
