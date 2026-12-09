// 배정 화면의 API - As-is 번호 묶음 · To-be 섹션 나무 · 매핑(읽기 · 저장 · 되돌리기 · 비교 보기) · 사유 목록 · 섹션 추천(docs/architecture/api-contract.md 3~5 · 7절).
// 물려받기와 묶음 상태는 서버가 풀어 보낸다(GroupState) - 화면은 그 값을 그리고 다시 풀지 않는다.

import { apiFetch } from "./api";
import type { IconToken } from "./api-icons";

// --- As-is (3절) ---

export interface AsisLine {
  id: number;
  kind: "heading" | "sentence" | "cell" | "figure" | "caption";
  lang: "ko" | "en" | "neutral";
  text: string;
  number: string | null;
  /** 글 속 아이콘 - name은 묶음 · 사전 이름(출력 언어), 없으면 null(N6-R7) */
  icon_tokens: IconToken[];
  block_seq: number;
  xml_path: string;
  /** 내용 줄이 아닌 줄(그림 · 캡션 · 글 없는 줄)에만 - 흐리게 보이고 줄 단위 배정 대상이 아니다 */
  is_content?: false;
  /** 숨은 줄 보기(with_hidden)일 때 기본 보기에서 빠지는 줄 - 다른 언어 · 잡음 */
  hidden?: true;
  /** 묶음에 들지 않은 줄(ungrouped_lines)에만 - 잡음의 까닭과 문서의 부분 */
  noise_kind?: "toc" | "front" | "history" | null;
  part?: string;
  // 아래는 As-is 손질이 읽는 값 - 있을 때만 온다
  /** 표 안 줄의 표 순번 */
  table_index?: number;
  /** 사람이 정한 묶음 시작 - ""는 "여기서 묶음을 열지 않음" */
  key_start?: string;
  /** 사람이 이 줄만 옮긴 묶음 */
  key_pin?: string;
  is_noise?: true;
  /** 나누거나 붙인 줄 */
  edited?: true;
  /** 이 줄을 숨길 수 있나(Hide line - 서버 line_hide.can_hide_lines, 손질 lang 검사 · To-be /lines can_hide와 같은 함수). 숨겨도 그 묶음에
   * 보이는 출력 언어 줄이 남을 때만 온다 - 마지막 출력 언어 줄 · 대신 보인 다른 언어 줄 · 숨은 줄에는 없다(거절 코드 asis_line_hide_last) */
  can_hide?: true;
}

/** 번호 차례가 튄 자리(⚠) - 서버가 센다. 두 줄을 다 싣는다 */
export interface AsisBreak {
  line_id: number;
  text: string;
  table_index: number | null;
  prev_line_id: number;
  prev_text: string;
  prev_key: string;
  prev_table_index: number | null;
}

export type TableReadAs = "paragraphs" | "rows" | "heading";

export interface AsisTable {
  index: number;
  parent_index: number | null;
  n_rows: number;
  n_cols: number;
  read_as: TableReadAs;
  /** 처음 자동 값 - heading이면 띠 표다 */
  read_as_auto: TableReadAs;
  /** 원본의 그 표 자리(마지막 추출의 표) - 표 머리 줄을 누르면 Preview가 이 표로 간다(사용자 요청 2026-12-06). 모르면 "" */
  xml_path: string;
}

export interface AsisGroup {
  id: number;
  key: string;
  heading_text: string;
  /** 머리 글을 뽑은 줄 - 머리 글이 그 줄을 다 담을 때만(서버 asis.find_heading_line). 펼친 줄 목록은 이 줄을 빼고(묶음 행이 대신한다, 1차 T1) null이면 모두 보인다 */
  heading_line_id?: number | null;
  n_content_lines: number;
  lines: AsisLine[];
  breaks?: AsisBreak[];
}

export interface AsisDocument {
  id: number;
  doc_no: string;
  version: string;
  title: string;
  /** 이 문서의 마지막 손질 id - 다음 손질 · 되돌리기가 싣는다 */
  last_edit_id: number | null;
  tables: AsisTable[];
  groups: AsisGroup[];
  /** 숨은 줄 보기일 때만 - 어느 묶음에도 들지 않는 줄(잡음 · 머리말 · 꼬리말 · 각주) */
  ungrouped_lines?: AsisLine[];
  /** 숨은 줄 보기가 아닐 때만 - 싣지 않은 숨은 줄 가운데 번호가 있는 줄의 자리 · 번호. Preview가 그 문단 번호를 건다(1차 N1, 서버 asis._list_hidden_numbers) */
  hidden_numbers?: AsisHiddenNumber[];
}

export interface AsisHiddenNumber {
  id: number;
  xml_path: string;
  number: string;
}

// --- To-be (4절) ---

export type TobeLevel = "chapter" | "step" | "line" | "clause" | "part";

/** To-be 구조 고침 한 번(2026-12-06 명세) - 누가 · 언제 · 무엇. 화면의 "고침" 표시와 다음 고침의 base_edit_id(id) */
export interface TobeEditMark {
  id: number;
  actor: string;
  at: string;
  op: "move_lines" | "promote" | "demote" | "relabel" | "start_group" | "drop_group" | "lang";
}

/** 섹션을 합칠 곳(서버 tobe_structure.map_merge_targets) - kind로 메뉴 글을 고른다 */
export interface TobeDemoteInto {
  node_id: number;
  kind: "previous" | "parent";
}

export interface TobeNode {
  id: number;
  parent_id: number | null;
  path: string;
  level: TobeLevel;
  label: string;
  title: string;
  title_fallback: boolean;
  is_section: boolean;
  n_lines: number;
  head_text: string;
  /** 섹션을 합칠 곳 - 바로 앞 같은 수준 섹션(previous) · 첫 자식이 합치는 윗섹션(parent), 없으면 null. 서버 판정(tobe_structure.map_merge_targets) */
  demote_into?: TobeDemoteInto | null;
  /** 이 마디를 건드린 마지막 구조 고침 */
  edited?: TobeEditMark | null;
  /** 사람이 연 묶음(G2 start_group - 서버 tobe_structure.is_hand_group) - 묶음 줄에 손질 꼬리표 `▸ 열쇠` */
  hand_start?: boolean;
}

export interface TobeDocument {
  id: number;
  doc_no: string;
  version: string;
  title: string;
  kind: string;
  nodes: TobeNode[];
  /** 그 문서의 마지막 구조 고침 - id가 다음 고침 · 되돌리기의 base_edit_id */
  last_edit?: TobeEditMark | null;
}

export interface TobeLine {
  id: number;
  node_id: number;
  lang: string;
  kind: string;
  text: string;
  /** 글 속 아이콘(N6-R7) - 그림 줄은 at 0인 큰 그림 하나라 칩으로 그리지 않는다 */
  icon_tokens: IconToken[];
  /** 섹션 경계에 닿았나 - first는 앞 섹션으로, last는 뒤 섹션으로 보낼 수 있다(서버 판정 tobe_structure.find_line_edges - 한 줄이 둘 다인 일은 없다) */
  edge?: "first" | "last" | null;
  /** 이 줄에서 새 섹션을 시작할 수 있나(서버 판정 tobe_structure.map_promote_blocks - promote 검사와 같은 함수) */
  can_promote?: boolean;
  /** 못 하면 까닭 - 거절 코드 tobe_promote_not_allowed의 reason과 같은 낱말 */
  promote_reason?: "section" | "nested" | "first_line" | "too_deep" | null;
  /** 이 줄에서 섹션 안 묶음을 열 수 있나(G2 - 서버 tobe_structure.map_group_start_blocks, start_group 검사와 같은 함수) */
  can_start_group?: boolean;
  /** 못 하면 까닭 - 거절 코드 tobe_group_not_allowed의 reason과 같은 낱말 */
  start_group_reason?: "section" | "nested" | "lang" | "first_line" | "too_deep" | null;
  /** 묶음(줄 마디)의 그 언어 첫 줄 - Not a group start가 node_id의 묶음을 닫는다(drop_group) */
  starts_group?: boolean;
  /** 줄 앞 번호의 열쇠(서버 tobe_tree.read_line_front_number - 묶음을 저절로 여는 판정과 같은 함수, G3). 없으면 null - Start group here… 창의 열쇠 칸을 미리 채운다 */
  front_key?: string | null;
  /** 그림 · 표 줄의 원본 자리(서버 판정 tobe_places.find_line_place - 그림은 그 문단, 표 칸 줄은 그 표 전체). 그 밖의 줄은 null */
  place?: { kind: "figure" | "table"; xml_path: string } | null;
  /** 숨은 줄 - 기본 보기에서 빠지는 줄(출력 언어 줄이 있는 마디의 다른 언어 줄). 판정은 서버 load_node_lines 한 곳, 화면은 숨은 줄 보기를 켤 때만 그린다 */
  hidden?: boolean;
  /** 이 줄을 숨길 수 있나(Hide line, C2 - 서버 line_hide.can_hide_lines, lang 고침 검사와 같은 함수). 그 줄이 바로 든 마디(섹션 · 섹션 안 묶음)의 마지막 출력 언어 줄 · 다른 언어로 대신 보인 줄은 false */
  can_hide?: boolean;
  /** 저장된 줄은 늘 null - 합친 제목 줄(TobeMergedTitleLine)만 값이 있다 */
  merged_from?: null;
}

/** 합친(숨긴) 섹션의 제목 줄(1차 C4) - 저장된 줄이 아니라 서버가 읽을 때 그 마디가 있던 자리에 끼운 줄(tobe_live.select_merged_titles).
 * 줄 id가 없고 메뉴 · 고르기 · Preview 짚기가 없다. 되돌리면 사라진다 */
export interface TobeMergedTitleLine {
  id: null;
  /** 받는 산 마디 */
  node_id: number;
  lang: string;
  kind: "merged_title";
  text: string;
  icon_tokens: IconToken[];
  /** 그 제목의 숨긴 마디 id */
  merged_from: number;
  hidden?: boolean;
}

export interface TobeNodeLines {
  node_id: number;
  lines: (TobeLine | TobeMergedTitleLine)[];
}

/** 찾기용 줄 하나(사용자 요청 2026-12-06) - 나무에 보이는 마디(node_id)의 글에 든 줄. 마디마다의 글은 펼친 글(getTobeNodeLines)과 같은 범위 · 같은 언어다 */
export interface TobeSearchLine {
  node_id: number;
  /** 펼친 글 줄의 id와 같다(`assign-tobe-line-<id>`) */
  line_id: number;
  text: string;
  order: number;
}

export interface TobeSearchLines {
  lines: TobeSearchLine[];
}

/** To-be 문서의 마디마다 원본 자리(U7) - 서버가 읽을 때 셈한 블록 xml_path들(문서 차례, 머리 블록을 찾았으면 맨 앞). 자리가 없는 마디는 빠진다 */
export interface TobePlaces {
  document_id: number;
  places: { node_id: number; xml_paths: string[] }[];
  /** 자동 번호 문단의 서버가 읽은 번호(As-is 줄의 number와 같은 읽기) - 원본 그리개는 번호를 세지 않는다 */
  numbers: { xml_path: string; number: string }[];
  /** 그림 · 표 줄의 자리(TobeLine.place의 xml_path)를 한 번씩 - 원본 그리개가 그릴 때 함께 심는다(줄을 눌러도 다시 그리지 않게) */
  line_paths: string[];
}

// --- 매핑 (5절) ---

export const SOURCE_KINDS = ["document", "group", "line"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type TargetKind = "node" | "deleted" | "na";
export type MappingOrigin = "human" | "recommended" | "ai" | "seed";
export const GROUP_STATES = ["unassigned", "assigned", "split", "partial", "empty"] as const;
export type GroupStateName = (typeof GROUP_STATES)[number];

/** 입력 상한 - backend app/sop/mappings.py의 MAX_EXTRA_CHARS와 같다 */
export const JUSTIFICATION_EXTRA_MAX = 1000;

export interface SourceRef {
  kind: SourceKind;
  id: number;
}

export type TargetInput = { kind: "node"; node_id: number } | { kind: "deleted" | "na" };

export interface ResolvedTarget {
  kind: TargetKind;
  node_id: number | null;
  /** 어느 대상의 행에서 왔나 - 묶음 머리에서 document면 물려받은 것 */
  via: SourceKind;
  mapping_id: number;
}

export interface MappingRow {
  id: number;
  source_kind: SourceKind;
  source_id: number;
  target_kind: TargetKind;
  target_node_id: number | null;
  position: number;
  justification_extra: string;
  change_summary: string;
  unchanged_override: UnchangedOverride;
  origin: MappingOrigin;
  updated_by: string;
  updated_at: string;
  /** 바뀌지 않음(N10) - 서버가 읽을 때 계산한 값. Deleted · N/A 행은 null */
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
  tobe: { line_id: number | null; node_id: number; node_label: string; document_id: number; text: string; icon_tokens: IconToken[] }[];
  pairs: { asis_index: number | null; tobe_index: number | null; asis_line_id: number | null; tobe_line_id: number | null; basis: CompareBasis }[];
}

export interface GroupState {
  id: number;
  document_id: number;
  state: GroupStateName;
  /** 묶음 머리의 대상 - 묶음 자신의 행, 없으면 문서의 행 */
  targets: ResolvedTarget[];
  /** 그 묶음 안에 줄 자신의 행이 있을 때만: 내용 줄마다의 풀이. null이면 모든 내용 줄이 targets와 같다 */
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
  groups: number;
  assigned: number;
  split: number;
  partial: number;
  unassigned: number;
}

export interface Mappings {
  revision: number;
  rows: MappingRow[];
  documents: DocumentTargets[];
  groups: GroupState[];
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
  groups: GroupState[];
  /** 그 쓰기가 닿은 문서 · 묶음의 행마다 다시 계산한 바뀌지 않음(열쇠는 매핑 id) - 바뀐 행이 아니어도 견줄 줄이 달라졌을 수 있다 */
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

// --- 섹션 추천 (7절) ---

export const RECOMMEND_BASES = ["text", "prev", "ai"] as const;
export type RecommendBasis = (typeof RECOMMEND_BASES)[number];

/** 추천 후보 하나 - 점수는 오지 않고 차례가 순위다. basis는 근거 꼬리표(글자 겹침 · 앞 묶음이 간 곳 · AI) */
export interface RecommendCandidate {
  node_id: number;
  basis: RecommendBasis[];
}

export interface Recommendations {
  /** deleted_hint - AI가 이 묶음은 삭제될 듯하다고 했다(Deleted? 칩만, 사람이 눌러야 삭제). ai_pending - 이 묶음의 AI 순위 작업이 대기 · 실행 중(P4 - 화면은 기다림을 보인다) */
  items: { group_id: number; candidates: RecommendCandidate[]; deleted_hint: boolean; ai_pending: boolean }[];
  /** 공장 · 기기 거름에 남는 후보가 없어 거름을 풀었다 */
  axis_relaxed: boolean;
  /** AI 보조 순위(N12) - pending이면 상단 바 AI 작업 목록이 바뀔 때 다시 묻는다 */
  ai: { state: "off" | "pending" | "ready" | "failed" };
}

/** 묶음 100개까지의 후보 셋 - tobe_doc_ids는 사람이 고른 To-be 문서 거름(비면 거르지 않는다), focus_group_id는 사람이 고른 묶음(AI 작업 순위).
 *  매핑에는 쓰지 않는다(AI가 켜져 있으면 서버가 AI 작업만 쌓는다) */
export function getRecommendations(bundleId: number, body: { group_ids: number[]; tobe_doc_ids: number[]; focus_group_id?: number }, signal?: AbortSignal): Promise<Recommendations> {
  return apiFetch<Recommendations>(`/bundles/${bundleId}/recommendations`, { method: "POST", body: JSON.stringify(body), signal });
}

/** withHidden이면 다른 언어 줄과 잡음 줄도 싣는다(숨은 줄 보기) */
export function getBundleAsis(bundleId: number, signal?: AbortSignal, withHidden = false): Promise<{ documents: AsisDocument[] }> {
  return apiFetch<{ documents: AsisDocument[] }>(`/bundles/${bundleId}/asis${withHidden ? "?with_hidden=1" : ""}`, { signal });
}

export function getBundleTobe(bundleId: number, signal?: AbortSignal): Promise<{ documents: TobeDocument[] }> {
  return apiFetch<{ documents: TobeDocument[] }>(`/bundles/${bundleId}/tobe`, { signal });
}

/** 두 언어 줄을 문서 차례로, 줄마다 hidden - 숨은 줄 보기(lib/use-hidden-view.ts)를 켜도 다시 받지 않는다 */
export function getTobeNodeLines(nodeId: number, signal?: AbortSignal): Promise<TobeNodeLines> {
  return apiFetch<TobeNodeLines>(`/tobe-nodes/${nodeId}/lines`, { signal });
}

/** To-be 찾기가 줄 글까지 보게 묶음의 마디마다 글을 한 번에 - 찾기를 시작할 때 받고, 구조 고침 · 문서가 바뀌면 다시(lib/use-tree-search.ts) */
export function getBundleTobeLines(bundleId: number, signal?: AbortSignal): Promise<TobeSearchLines> {
  return apiFetch<TobeSearchLines>(`/bundles/${bundleId}/tobe/lines`, { signal });
}

/** Preview의 To-be 판이 원본을 그리기 전에 문서마다 한 번 - 같은 문서는 다시 받지 않는다(lib/use-tobe-places.ts) */
export function getTobePlaces(documentId: number, signal?: AbortSignal): Promise<TobePlaces> {
  return apiFetch<TobePlaces>(`/documents/${documentId}/tobe-places`, { signal });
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

// --- Batch - 글자까지 같은 섹션(5절 "Batch") ---

/** 보내지 않은 묶음 하나와 글자까지 같은 섹션 하나 - 판정은 서버(exact_match.match_exact_sections)가 한다 */
export interface ExactMatch {
  group_id: number;
  group_key: string;
  /** 묶음 머리 글(/asis의 heading_text) */
  heading: string;
  /** As-is 문서 */
  document_id: number;
  node_id: number;
  tobe_document_id: number;
  /** 마디 라벨("2.1") - 화면은 나무의 라벨(formatNodeLabelWithDoc)을 먼저 쓴다 */
  node_label: string;
  /** 견준 As-is 줄 수(머리 줄 뺌) */
  n_lines: number;
}

export interface ExactMatches {
  revision: number;
  items: ExactMatch[];
  /** ambiguous - 같은 글의 섹션이 둘 이상이라 목록에 싣지 않은 묶음 수 */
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
export function sendExactMatches(bundleId: number, body: { revision: number; items: { group_id: number; node_id: number }[] }): Promise<ExactSendResult> {
  return apiFetch<ExactSendResult>(`/bundles/${bundleId}/exact-matches/send`, { method: "POST", body: JSON.stringify(body) });
}

/** 이 묶음 행들의 Justification 고유값 하나 - 같은 글 판정은 서버(mappings.normalize_justification) */
export interface BundleJustification {
  text: string;
  /** 그 글을 가진 매핑 행 수 */
  rows: number;
  /** 그 행들이 덮는 번호 묶음 수 */
  groups: number;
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
