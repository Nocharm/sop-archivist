// 배정 화면의 API - 매핑(읽기 · 저장 · 되돌리기 · 비교 보기) · 사유 목록 · 문단 추천 · Batch(docs/architecture/api-contract.md 5 · 7절). 두 쪽 문단 읽기는 lib/api-paragraphs.ts.
// 물려받기와 문단 상태는 서버가 풀어 보낸다(ParagraphState) - 화면은 그 값을 그리고 다시 풀지 않는다.

import { apiFetch } from "./api";
import type { IconToken } from "./api-icons";

// --- 매핑 (5절) ---

export const SOURCE_KINDS = ["document", "paragraph", "line"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type TargetKind = "paragraph" | "line" | "deleted";
export type MappingOrigin = "human" | "recommended" | "ai";
export const PARAGRAPH_STATES = ["unassigned", "assigned", "split", "partial", "empty"] as const;
export type ParagraphStateName = (typeof PARAGRAPH_STATES)[number];

/** 입력 상한 - backend app/sop/mappings.py의 MAX_EXTRA_CHARS와 같다 */
export const JUSTIFICATION_EXTRA_MAX = 1000;

export interface SourceRef {
  kind: SourceKind;
  id: number;
}

/** paragraph의 id는 To-be 문단(어느 level이든), line의 id는 To-be 줄(보이는 내용 줄 - 줄 단위 매핑 0019) */
export type TargetInput = { kind: "paragraph"; id: number } | { kind: "line"; id: number } | { kind: "deleted" };

export interface ResolvedTarget {
  kind: TargetKind;
  /** To-be 문단(line이면 그 줄의 지금 문단 - 서버가 읽을 때 채운다) - Deleted면 null */
  paragraph_id: number | null;
  /** 어느 대상의 행에서 왔나 - 문단 머리에서 document면 물려받은 것 */
  via: SourceKind;
  mapping_id: number;
  /** line일 때 To-be 줄 */
  line_id?: number | null;
}

export interface MappingRow {
  id: number;
  source_kind: SourceKind;
  source_id: number;
  target_kind: TargetKind;
  /** paragraph일 때만(To-be 문단) */
  target_paragraph_id: number | null;
  /** line일 때만(To-be 줄) - 그 줄의 문단은 To-be 색인에서 찾는다 */
  target_line_id?: number | null;
  position: number;
  justification_extra: string;
  unchanged_override: UnchangedOverride;
  origin: MappingOrigin;
  updated_by: string;
  updated_at: string;
  /** 바뀌지 않음(N10) - 서버가 읽을 때 계산한 값. Deleted 행은 null */
  unchanged: Unchanged | null;
}

export type UnchangedOverride = "changed" | "unchanged" | null;

/** 바뀌지 않음 - state는 실효 상태(사람이 뒤집은 값 > 기계 판정), matched/total은 기계 판정의 수 */
export interface Unchanged {
  state: "same" | "changed";
  matched: number;
  total: number;
  override: UnchangedOverride;
  /** 바뀐 행인데 사람 Justification이 비었다(서버 판정 is_changed_without_justification) - 거름 "사유 없음" · 칩 No justification이 이 값만 읽는다 */
  no_justification: boolean;
}

export type CompareBasis = "same" | "contained" | "order" | "none";

/** 비교 보기(N10-R5) - 쌍의 자리는 asis · tobe 목록의 차례(0부터), 짝이 없으면 null */
export interface MappingCompare {
  state: "same" | "changed" | null;
  machine_state: "same" | "changed" | "empty" | null;
  override: UnchangedOverride;
  matched: number;
  total: number;
  /** icon_tokens는 판정이 견준 이름을 실은 토큰(N6-R8), document_id는 그 그림을 읽을 문서 */
  asis: { line_id: number; document_id: number; text: string; icon_tokens: IconToken[] }[];
  tobe: { line_id: number; paragraph_id: number; paragraph_label: string; document_id: number; text: string; icon_tokens: IconToken[] }[];
  pairs: { asis_index: number | null; tobe_index: number | null; asis_line_id: number | null; tobe_line_id: number | null; basis: CompareBasis }[];
}

export interface ParagraphState {
  /** As-is 문단 */
  id: number;
  document_id: number;
  state: ParagraphStateName;
  /** 줄이 모두 숨은 문단 - 진행 수에서 빠진다 */
  hidden: boolean;
  /** 문단 머리의 대상 - 문단 자신의 행, 없으면 문서의 행 */
  targets: ResolvedTarget[];
  /** 그 문단 안에 줄 자신의 행이 있을 때만: 보이는 내용 줄마다의 풀이. null이면 모든 내용 줄이 targets와 같다 */
  line_targets: Record<string, ResolvedTarget[]> | null;
  /** 보낸 곳의 To-be 문서가 지워져 할 일로 돌아온 까닭(D25) - 서버가 계산한 값(mapping_rules.find_target_removal), 없으면 null */
  target_removed?: TargetRemoved | null;
}

/** 어느 To-be 문서를 언제 누가 지웠나 - 문서 행은 이미 없어 이름은 지울 때의 번호(없으면 제목 · 파일 이름) */
export interface TargetRemoved {
  document_name: string;
  at: string;
  /** 지운 사람의 로그인 ID */
  actor: string;
}

export interface DocumentTargets {
  id: number;
  targets: ResolvedTarget[];
}

export interface MappingProgress {
  paragraphs: number;
  assigned: number;
  split: number;
  partial: number;
  unassigned: number;
}

export interface Mappings {
  revision: number;
  rows: MappingRow[];
  documents: DocumentTargets[];
  /** As-is 문서 · 문단 차례(숨은 문단도) */
  paragraphs: ParagraphState[];
  progress: MappingProgress;
  /** 공장을 정하지 않은 As-is 문서 수(N07) */
  axis_undecided_asis: number;
  /** 이름 없는 아이콘 종류 수(N6-R5) - 위쪽 알림. 판은 열 때 따로 읽는다 */
  unnamed_icons: number;
}

export interface MappingWrite {
  revision: number;
  /** 바뀐 것이 없으면 false - revision도 그대로이고 되돌리기 한 번도 생기지 않는다(같은 대상을 또 보냄) */
  changed: boolean;
  rows_changed: MappingRow[];
  rows_deleted: number[];
  documents: DocumentTargets[];
  /** 그 쓰기가 닿은 문단만 */
  paragraphs: ParagraphState[];
  /** 그 쓰기가 닿은 문서 · 문단의 행마다 다시 계산한 바뀌지 않음(열쇠는 매핑 id) - 바뀐 행이 아니어도 견줄 줄이 달라졌을 수 있다 */
  unchanged: Record<string, Unchanged | null>;
}

export type MappingOp =
  | { op: "set"; sources: SourceRef[]; targets: TargetInput[]; justification_extra?: string; origin?: MappingOrigin }
  | { op: "add"; sources: SourceRef[]; targets: TargetInput[]; justification_extra?: string; origin?: MappingOrigin }
  | { op: "clear"; sources: SourceRef[] }
  | { op: "edit"; mapping_id: number; justification_extra?: string; unchanged_override?: UnchangedOverride };

export interface Phrase {
  id: number;
  text: string;
  lang: "ko" | "en";
  use_count: number;
}

export interface AdminPhrase extends Phrase {
  last_used_at: string;
  created_by: string;
  active: boolean;
}

// --- 문단 추천 (7절) ---

export const RECOMMEND_BASES = ["text", "prev", "ai"] as const;
export type RecommendBasis = (typeof RECOMMEND_BASES)[number];

/** 추천 후보 하나(To-be 문단) - 점수는 오지 않고 차례가 순위다. basis는 근거 꼬리표(글자 겹침 · 앞 문단이 간 곳 · AI) */
export interface RecommendCandidate {
  paragraph_id: number;
  basis: RecommendBasis[];
}

export interface Recommendations {
  /** deleted_hint - AI가 이 문단은 삭제될 듯하다고 했다(Deleted? 칩만, 사람이 눌러야 삭제). ai_pending - 이 문단의 AI 순위 작업이 대기 · 실행 중(P4 - 화면은 기다림을 보인다) */
  items: { paragraph_id: number; candidates: RecommendCandidate[]; deleted_hint: boolean; ai_pending: boolean }[];
  /** 공장 · 기기 거름에 남는 후보가 없어 거름을 풀었다 */
  axis_relaxed: boolean;
  /** AI 보조 순위(N12) - pending이면 상단 바 AI 작업 목록이 바뀔 때 다시 묻는다 */
  ai: { state: "off" | "pending" | "ready" | "failed" };
}

/** 문단 100개까지의 후보 셋 - tobe_doc_ids는 사람이 고른 To-be 문서 거름(비면 거르지 않는다), focus_paragraph_id는 사람이 고른 문단(AI 작업 순위).
 *  매핑에는 쓰지 않는다(AI가 켜져 있으면 서버가 AI 작업만 쌓는다) */
export function getRecommendations(bundleId: number, body: { paragraph_ids: number[]; tobe_doc_ids: number[]; focus_paragraph_id?: number }, signal?: AbortSignal): Promise<Recommendations> {
  return apiFetch<Recommendations>(`/bundles/${bundleId}/recommendations`, { method: "POST", body: JSON.stringify(body), signal });
}

export function getBundleMappings(bundleId: number, signal?: AbortSignal): Promise<Mappings> {
  return apiFetch<Mappings>(`/bundles/${bundleId}/mappings`, { signal });
}

/** 매핑 행 하나의 두 단 비교(바뀌지 않음) - 읽기만 한다 */
export function getMappingCompare(bundleId: number, mappingId: number, signal?: AbortSignal): Promise<MappingCompare> {
  return apiFetch<MappingCompare>(`/bundles/${bundleId}/mappings/${mappingId}/compare`, { signal });
}

export function saveMappings(bundleId: number, body: { revision: number; ops: MappingOp[] }): Promise<MappingWrite> {
  return apiFetch<MappingWrite>(`/bundles/${bundleId}/mappings/save`, { method: "POST", body: JSON.stringify(body) });
}

export function undoMappings(bundleId: number, revision: number): Promise<MappingWrite> {
  return apiFetch<MappingWrite>(`/bundles/${bundleId}/mappings/undo`, { method: "POST", body: JSON.stringify({ revision }) });
}

// --- Batch - 글자까지 같은 문단(5절 "Batch") ---

/** 보내지 않은 As-is 문단 하나와 글자까지 같은 To-be 문단 하나 - 판정은 서버(exact_match)가 한다 */
export interface ExactMatch {
  /** As-is 문단 */
  paragraph_id: number;
  label: string;
  /** 대표 줄 글에서 번호를 뺀 것 */
  title: string;
  /** As-is 문서 */
  document_id: number;
  target_paragraph_id: number;
  target_document_id: number;
  /** To-be 문단 라벨 - 화면은 나무의 라벨(formatParagraphLabelWithDoc)을 먼저 쓴다 */
  target_label: string;
  target_title: string;
  /** 견준 As-is 줄 수(대표 줄 뺌) */
  n_lines: number;
}

export interface ExactMatches {
  revision: number;
  items: ExactMatch[];
  /** ambiguous - 같은 글의 To-be 문단이 둘 이상이라 목록에 싣지 않은 As-is 문단 수 */
  counts: { candidates: number; ambiguous: number };
}

/** 저장 응답에 보낸 수 · 건너뛴 수(보내는 순간 다시 판정해 더는 후보가 아닌 것 - 그새 배정됨) */
export interface ExactSendResult extends MappingWrite {
  sent: number;
  skipped: number;
}

export function getExactMatches(bundleId: number, signal?: AbortSignal): Promise<ExactMatches> {
  return apiFetch<ExactMatches>(`/bundles/${bundleId}/exact-matches`, { signal });
}

/** 고른 후보를 한 번의 저장으로 - 되돌리기 한 번 */
export function sendExactMatches(bundleId: number, body: { revision: number; items: { paragraph_id: number; target_paragraph_id: number }[] }): Promise<ExactSendResult> {
  return apiFetch<ExactSendResult>(`/bundles/${bundleId}/exact-matches/send`, { method: "POST", body: JSON.stringify(body) });
}

/** 이 묶음 행들의 Justification 고유값 하나 - 같은 글 판정은 서버(mappings.normalize_justification) */
export interface BundleJustification {
  text: string;
  /** 그 글을 가진 매핑 행 수 */
  rows: number;
  /** 그 행들이 덮는 As-is 문단 수 */
  paragraphs: number;
}

export function listBundleJustifications(bundleId: number, signal?: AbortSignal): Promise<{ items: BundleJustification[]; revision: number }> {
  return apiFetch<{ items: BundleJustification[]; revision: number }>(`/bundles/${bundleId}/justifications`, { signal });
}

/** 사유가 from과 같은 행 전부를 to로(빈 글이면 지우기) - 한 번의 저장, 되돌리기 한 번 */
export function replaceJustifications(bundleId: number, body: { revision: number; from: string; to: string }): Promise<MappingWrite> {
  return apiFetch<MappingWrite>(`/bundles/${bundleId}/justifications/replace`, { method: "POST", body: JSON.stringify(body) });
}

export function listJustificationPhrases(signal?: AbortSignal): Promise<{ phrases: Phrase[] }> {
  return apiFetch<{ phrases: Phrase[] }>("/justification-phrases", { signal });
}

export function listAdminPhrases(signal?: AbortSignal): Promise<{ phrases: AdminPhrase[] }> {
  return apiFetch<{ phrases: AdminPhrase[] }>("/admin/justification-phrases", { signal });
}

export function updateAdminPhrase(phraseId: number, body: { text?: string; active?: boolean }): Promise<AdminPhrase> {
  return apiFetch<AdminPhrase>(`/admin/justification-phrases/${phraseId}`, { method: "PATCH", body: JSON.stringify(body) });
}