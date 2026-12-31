// 배정 화면의 API - 매핑(읽기 · 저장 · 되돌리기 · 비교 보기) · Change summary AI 제안 · Pick list · 문단 추천 · Batch(docs/architecture/api-contract.md 5 · 7절). 두 쪽 문단 읽기는 lib/api-paragraphs.ts.
// 물려받기와 문단 상태는 서버가 풀어 보낸다(ParagraphState) - 화면은 그 값을 그리고 다시 풀지 않는다.

import { apiFetch } from "./api";

// --- 매핑 (5절) ---

export const SOURCE_KINDS = ["document", "paragraph", "line"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type TargetKind = "paragraph" | "line" | "deleted";
export type MappingOrigin = "human" | "recommended" | "ai";
export const PARAGRAPH_STATES = ["unassigned", "assigned", "split", "partial", "empty"] as const;
export type ParagraphStateName = (typeof PARAGRAPH_STATES)[number];

/** 입력 상한 - backend app/sop/mappings.py의 MAX_EXTRA_CHARS와 같다 */
export const JUSTIFICATION_EXTRA_MAX = 1000;
/** 사람이 쓰는 Change summary의 입력 상한(자) - backend MAX_SUMMARY_CHARS(32,000)는 비교에서 넣은 글까지 담는 값이라 같은 값을 쓴다 */
export const CHANGE_SUMMARY_MAX = 32_000;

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

/** 글 조각 하나 - 같은 글 · 빠진 글 · 더한 글(서버가 계산, Excel 칸과 같은 조각) */
export interface TextSegment {
  kind: "same" | "del" | "add";
  text: string;
}

/** 비교 보기의 한 줄 = 맺은 문단 하나 - short는 바뀐 곳 둘레만 남긴 조각(같은 줄은 빈 목록) */
export interface CompareLine {
  kind: "same" | "changed" | "added" | "removed";
  segments: TextSegment[];
  short: TextSegment[];
}

/** To-be 하나의 비교 - Deleted는 견주지 않아 state가 null이고 줄이 없다 */
export interface PlaceCompare {
  card_id: number;
  state: "same" | "changed" | null;
  override: UnchangedOverride;
  counts: { changed: number; added: number; removed: number; same: number };
  lines: CompareLine[];
  /** 이 To-be 하나에만 넣을 때의 글 조각 - 넣을 것이 없으면 빈 목록 */
  summary: TextSegment[];
  /** 여기에는 없지만 같은 행의 다른 To-be에 있는 As-is 줄 수 */
  elsewhere: number;
}

/** 한 행(To-be 하나 이상)의 비교 보기 - 넣는 Change summary와 같은 계산이다 */
export interface MappingCompare {
  /** To-be가 여럿일 때 어느 곳에도 없는 As-is 줄(하나뿐이면 그 비교에 빠짐으로 든다) */
  missing: CompareLine[];
  /** 바뀐 To-be 모두에 넣을 글 하나의 조각 */
  summary: TextSegment[];
  places: PlaceCompare[];
}

export const SUMMARY_STYLES = ["brief", "itemized", "standard"] as const;
export type SummaryStyle = (typeof SUMMARY_STYLES)[number];
export type TextLang = "ko" | "en";
export type SummarySource = "compare" | "ai" | "picklist" | "edited" | "manual";

/** 넣은 Change summary - segments는 비교에서 넣고 고치지 않은 글의 서식(없으면 평문), stale은 넣은 뒤 As-is · To-be 글이 바뀌었다(⚠) */
export interface CardSummary {
  text: string;
  segments: TextSegment[] | null;
  source: SummarySource;
  style: SummaryStyle | "";
  lang: TextLang | "";
  stale: boolean;
  by: string;
  at: string | null;
}

/** 보낸 곳 카드 = Excel 행 하나 - 어느 줄과 매핑 행이 한 카드인지, 빈 칸 · ⚠ 판정 모두 서버(row_cards.py)가 정한다(G15) */
export interface RowCard {
  /** 카드를 부르는 매핑 행(edit_row · compare · AI 요청의 mapping_id) */
  id: number;
  /** 결과 표에서 한 행에 모이는 카드끼리 같은 값 - 화면이 카드 하나로 합쳐 그린다 */
  row_id: number;
  mapping_ids: number[];
  /** 덮는 As-is 내용 줄 - 내용 줄 없는 문단은 빈 목록 */
  line_ids: number[];
  target_kind: TargetKind;
  target_paragraph_id: number | null;
  target_line_ids: number[];
  /** 문서째 보낸 카드는 여기서 고치지 못한다(문서 전체가 바뀐다) */
  editable: boolean;
  /** 실효 상태 - 판정하지 않는 카드(Deleted)는 null */
  state: "same" | "changed" | null;
  matched: number;
  total: number;
  override: UnchangedOverride;
  justification: string;
  no_justification: boolean;
  change_summary: CardSummary | null;
  no_change_summary: boolean;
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
  /** 보낸 곳 카드들(Excel 행마다 하나) - 줄 차례 */
  cards: RowCard[];
  /** 보낸 곳의 To-be 문서가 지워져 할 일로 돌아온 까닭(D25) - 서버가 계산한 값(mapping_rules.find_target_removal), 없으면 null */
  target_removed?: TargetRemoved | null;
  /** 파일이 바뀌어 할 일로 돌아온 까닭과 이전에 보낸 곳(사용자 결정 2026-12-29) - 이 값이 있으면 target_removed는 null이다 */
  recheck?: Recheck | null;
}

/** 이전에 보낸 곳 하나와 그 행의 글 - 그대로 보내면 글까지 되살린다 */
export interface RecheckTarget {
  kind: TargetKind;
  paragraph_id: number | null;
  line_id: number | null;
  justification: string;
  change_summary: string;
}

export interface Recheck {
  /** 그대로 보내기(op restore)에 싣는 id */
  ids: number[];
  /** 파일이 바뀐 문서의 쪽과 이름 */
  side: "asis" | "tobe";
  document_name: string;
  at: string;
  actor: string;
  /** 바뀐 줄의 낱말 차이 - 글은 그대로인데 함께 돌아온 문단이면 빈 목록 */
  segments: TextSegment[];
  targets: RecheckTarget[];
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

/** To-be에만 있는 문단을 어떻게 정했나 - added = Excel에 싣는다, no_row = 싣지 않는다(화면 말은 "뺌") */
export type ToBeOnlyMark = "added" | "no_row";

/** To-be 쪽의 채움 - 문서 머리 "받음 m / n"과 문단 꼬리표(새 줄은 세지 않는다 - New 탭이 훑을 때만 본다) */
export interface Coverage {
  documents: { document_id: number; received: number; total: number }[];
  marks: { paragraph_id: number; mark: ToBeOnlyMark }[];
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
  coverage: Coverage;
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
  /** 쓴 뒤의 To-be 쪽 전체 */
  coverage: Coverage;
  /** 이 저장이 As-is를 보내며 지운 "새로 더함" 문단 수 - 0이 아니면 알린다 */
  marks_removed: number;
  /** 이 저장의 기록 id - 되돌리기가 이 저장만 되돌리게 함께 보낸다. 바뀐 것이 없거나 되돌리기의 응답이면 null */
  event_id?: number | null;
}

export type MappingOp =
  | { op: "set"; sources: SourceRef[]; targets: TargetInput[]; justification_extra?: string; justification_base?: string; origin?: MappingOrigin }
  | { op: "add"; sources: SourceRef[]; targets: TargetInput[]; justification_extra?: string; justification_base?: string; origin?: MappingOrigin }
  /** 차례대로 짝지어 보내기 - 짝마다 set · add(서버가 펼친다, 제품 명세 §2.3 "여럿:여럿 짝 보내기") */
  | { op: "pairs"; mode: "set" | "add"; items: { sources: SourceRef[]; targets: TargetInput[] }[]; justification_extra?: string; justification_base?: string; origin?: MappingOrigin }
  | { op: "clear"; sources: SourceRef[] }
  /** 보낸 곳 빼기 - 그 매핑 행만 지운다 */
  | { op: "remove"; mapping_ids: number[] }
  /** 다시 확인할 문단을 이전에 보낸 곳 그대로 - 글까지 되살린다(ParagraphState.recheck) */
  | { op: "restore"; recheck_ids: number[] }
  /** To-be에만 있는 문단을 싣기 · 빼기 - 저장 하나에 혼자(lib/tobe-only-model.ts buildMarkCommands) */
  | { op: "mark"; mark: ToBeOnlyMark; paragraph_ids: number[] }
  /** 결과 표 · Excel의 To-be Step No.를 그 단계로 줄여 쓴다 - 단계마다 op 하나(lib/step-level-model.ts buildLevelOps) */
  | { op: "step_level"; mapping_ids: number[]; level: number }
  | RowEditOp;

/** 넣을 Change summary - compare는 글을 보내지 않는다(서버가 채운다). 빈 글이면 지운다 */
export interface SummaryInput {
  source: "compare" | "ai" | "picklist" | "edited" | "manual";
  text?: string;
  /** 이 묶음에서 쓴 글을 골랐으면(고친 것까지) 고르기 전의 글 - AI · 비교에서 온 글이었는지는 서버가 본다 */
  base?: string;
  style?: SummaryStyle;
  lang?: TextLang;
}

/** 카드(Excel 행) 하나를 고친다 - 보낸 칸만, 덮는 매핑 행 전부에 쓰이고 되돌리기는 한 번 */
export interface RowEditOp {
  op: "edit_row";
  mapping_id: number;
  /** 한 행에 모인 다른 To-be의 카드 - 같은 글을 쓴다 */
  also_ids?: number[];
  justification_extra?: string;
  /** AI 사유 제안을 골랐다(고친 것까지) - Pick list 후보로 모으지 않는다 */
  justification_from?: "ai";
  /** SummaryInput.base와 같다 */
  justification_base?: string;
  unchanged_override?: "changed" | "unchanged";
  change_summary?: SummaryInput;
  /** ⚠의 Keep as is - 글은 그대로 두고 지금 글을 보고 둔 것으로 */
  keep_change_summary?: boolean;
  /** 빈 곳 채우기 - 두 글을 카드마다 · 칸마다 아직 비었을 때만 쓴다(서버 판정) */
  only_blank?: true;
}

// --- Pick list ---

export const PICK_FIELDS = ["change_summary", "justification"] as const;
export type PickField = (typeof PICK_FIELDS)[number];

export interface PickText {
  id: number;
  text: string;
  lang: TextLang;
  use_count: number;
}

export type PickLists = Record<PickField, PickText[]>;

/** 관리 화면의 문구 - listed면 목록에 든 것, 아니면 사람들이 쓴 후보. active가 꺼지면 어디에도 보이지 않는다 */
export interface AdminPick extends PickText {
  field: PickField;
  last_used_at: string;
  created_by: string;
  active: boolean;
  listed: boolean;
}

// --- Change summary AI 제안 ---

export interface JustificationPick {
  text: string;
  /** bundle = 이 묶음의 사유, bundle_other = 다른 언어로 쓴 이 묶음의 사유를 옮긴 것, list = Pick list, written = AI가 쓴 글 */
  origin: "bundle" | "bundle_other" | "list" | "written";
  /** 원문에 없는 숫자(쓴 글만) */
  numbers: string[];
}

/** AI가 본 두 글의 관계(사용자 결정 2026-12-30) - unrelated는 다른 내용, partial은 일부만 맞음. 알리기만 하고 매핑은 사람이 고친다 */
export interface SummaryMatch {
  verdict: "ok" | "partial" | "unrelated";
  /** 각 글이 무슨 내용인지 한마디 - ok면 빈 것 */
  asis: Partial<Record<TextLang, string>>;
  tobe: Partial<Record<TextLang, string>>;
}

export interface SummarySuggestion {
  texts: Partial<Record<SummaryStyle, Partial<Record<TextLang, string>>>>;
  kinds: string[];
  justification: Partial<Record<TextLang, JustificationPick | null>>;
  /** 스타일 · 언어마다 As-is · To-be 글에 없는 숫자 */
  numbers: Partial<Record<SummaryStyle, Partial<Record<TextLang, string[]>>>>;
  /** 본보기로 보인 이 묶음의 글 */
  examples: string[];
  created_at: string;
  /** 이 제안을 낸 모델 선택자(0027 앞 제안은 빈 값) */
  model: string;
  /** 먼저 불렀지만 답하지 못해(또는 고른 모델이 꺼져 있어) model이 대신 썼다 - 넘기지 않았으면 빈 글 */
  switched_from: string;
  /** 이 제안을 쓸 때 참고한, 이 행에 이미 쓰여 있던 칸 */
  entered: PickField[];
  /** 두 글이 맞는 내용인가 - 판정이 없으면 null */
  match?: SummaryMatch | null;
}

/** 이 행의 두 칸에 지금 쓰여 있는 글(저장 전 글도) - AI가 참고한다 */
export type EnteredTexts = Partial<Record<PickField, string>>;

export interface SummaryState {
  /** off = AI 꺼짐, same = 바뀌지 않은 행이고 아직 청하지 않음, none = 아직 청하지 않음 */
  state: "off" | "same" | "none" | "queued" | "running" | "done" | "failed";
  /** 대기 중일 때 앞에서 먼저 나갈 작업 수 */
  ahead: number | null;
  error: string;
  /** 다시 만드는 동안에는 앞 제안 */
  suggestion: SummarySuggestion | null;
}

// --- 문단 추천 (7절) ---

export const RECOMMEND_BASES = ["text", "prev", "ai"] as const;
export type RecommendBasis = (typeof RECOMMEND_BASES)[number];

/** 추천 후보 하나(To-be 문단) - 점수는 오지 않고 차례가 순위다. basis는 근거 꼬리표(글자 겹침 · 앞 문단이 간 곳 · AI) */
export interface RecommendCandidate {
  paragraph_id: number;
  basis: RecommendBasis[];
  /** 근거 줄(사용자 결정 2026-12-15 줄 추천 Q1 · Q5) - 그 To-be 문단 본문에서 As-is 본문과 가장 겹친 줄(붙은 비슷한 줄까지, 문서 차례). 제목만 맞았거나
   *  약하게 겹치면 빈 목록 - 화면은 첫 줄을 그대로 보인다. 서버는 늘 싣고, 시험의 짧은 후보가 빼도 되게 선택 칸이다 */
  reason_line_ids?: number[];
  /** 근거 줄로 보낼 수 있나(사용자 결정 2026-12-15 줄 추천 Q3 B) - 서버가 긴 문단(본문 4줄 이상, 근거 줄이 그 반 이하)이라 정한 글 문단만 참.
   *  화면은 카드 밑에 줄 칸을 내고, 그 칸으로 보내면 근거 줄이 줄 대상이 된다. 판정의 사본은 두지 않는다 */
  can_send_lines?: boolean;
  /** 근거 줄을 AI가 골랐나(줄까지 고르기, 재점검 2026-12-15) - 거짓이면 서버의 글자 겹침 줄. 화면은 줄 꼬리표의 툴팁만 바꾼다 */
  reason_by_ai?: boolean;
}

export interface Recommendations {
  /** deleted_hint - AI가 이 문단은 삭제될 듯하다고 했다(Deleted? 칩만, 사람이 눌러야 삭제). ai_pending - 이 문단의 AI 순위 작업이 대기 · 실행 중(P4 - 화면은 기다림을 보인다).
   *  line_ids - 고른 줄(line_pick)로 낸 항목이면 그 줄, 문단 전체로 낸 항목은 빈 목록.
   *  ai_stale - 합친 AI 순위가 받아 둔 옛 답이다(앞 문단을 보내 입력이 달라졌지만 새 답을 기다리게 하지 않는다 - 새 답은 서버가 뒤에서 다시 묻는다).
   *  화면은 그 문단을 보는 동안 새 답으로 바꿔 그리지 않는다(suggest-model.keepStaleFocusItem). 서버는 늘 싣고, 시험의 짧은 항목이 빼도 되게 선택 칸이다 */
  items: { paragraph_id: number; line_ids: number[]; candidates: RecommendCandidate[]; deleted_hint: boolean; ai_pending: boolean; ai_stale?: boolean; ai_model: string; ai_switched_from: string }[];
  /** 공장 · 기기 거름에 남는 후보가 없어 거름을 풀었다 */
  axis_relaxed: boolean;
  /** AI 보조 순위(N12) - pending이면 상단 바 AI 작업 목록이 바뀔 때 다시 묻는다 */
  ai: { state: "off" | "pending" | "ready" | "failed" };
}

/** 문단 100개까지의 후보 셋 - tobe_doc_ids는 사람이 고른 To-be 문서 거름(비면 거르지 않는다), focus_paragraph_id는 사람이 고른 문단(AI 작업 순위),
 *  model은 사람이 고른 AI 순위 모델(이번에 쌓는 작업에만), line_pick은 문단 안에서 고른 줄(그 줄로만 낸 항목 하나가 더해진다 - 사용자 결정 2026-12-14).
 *  매핑에는 쓰지 않는다(AI가 켜져 있으면 서버가 AI 작업만 쌓는다) */
export function getRecommendations(
  bundleId: number,
  body: { paragraph_ids: number[]; tobe_doc_ids: number[]; focus_paragraph_id?: number; asked_paragraph_id?: number; model?: string; line_pick?: { paragraph_id: number; line_ids: number[] } },
  signal?: AbortSignal,
): Promise<Recommendations> {
  return apiFetch<Recommendations>(`/bundles/${bundleId}/recommendations`, { method: "POST", body: JSON.stringify(body), signal });
}

export function getBundleMappings(bundleId: number, signal?: AbortSignal): Promise<Mappings> {
  return apiFetch<Mappings>(`/bundles/${bundleId}/mappings`, { signal });
}

/** 그 매핑 행이 든 카드의 비교 - 읽기만 한다 */
export function getMappingCompare(bundleId: number, mappingId: number, signal?: AbortSignal): Promise<MappingCompare> {
  return apiFetch<MappingCompare>(`/bundles/${bundleId}/mappings/${mappingId}/compare`, { signal });
}

export function saveMappings(bundleId: number, body: { revision: number; ops: MappingOp[] }): Promise<MappingWrite> {
  return apiFetch<MappingWrite>(`/bundles/${bundleId}/mappings/save`, { method: "POST", body: JSON.stringify(body) });
}

/** 내 마지막 저장을 되돌린다 - eventId를 주면 마지막 저장이 그것일 때만(아니면 409 undo_conflict other_save) */
export function undoMappings(bundleId: number, revision: number, eventId?: number): Promise<MappingWrite> {
  return apiFetch<MappingWrite>(`/bundles/${bundleId}/mappings/undo`, { method: "POST", body: JSON.stringify({ revision, event_id: eventId }) });
}

// --- Batch - 보내면 바뀌지 않음이 되는 곳이 하나인 문단(5절 "Batch") ---

/** 줄 단위 후보(2단계)가 나눠 갈 To-be 문단 하나 */
export interface ExactSplit {
  target_paragraph_id: number;
  target_document_id: number;
  target_label: string;
  target_title: string;
  /** 그 문단으로 가는 As-is 줄 수 */
  n_lines: number;
  /** 줄로 좁혀 보낼 To-be 줄(Same text의 긴 섹션, 사용자 결정 2026-12-15 줄 추천 Q7 A) - 비면 섹션째로 간다. 판정은 서버(exact_match.pick_line_targets) */
  line_ids: number[];
  /** 근거 줄(Similar, Q8 A - 추천 카드와 같은 줄) - 보여 주기만 하고 보내는 곳은 섹션 그대로 */
  reason_line_ids: number[];
}

export type BatchKind = "same" | "similar";
/** title_changed - 제목만 다름, short_line - 글자 하한을 기본보다 낮춰서 맞음, check - 부정어 · 숫자가 다름(반대 뜻일 수 있다) */
export type BatchFlag = "title_changed" | "short_line" | "check";
export type BatchMeaning = "off" | "wide" | "normal" | "narrow";

/** Batch 조절값 셋(사용자 결정 2026-12-15) - 낱말 적중률(%) · 글자 하한 · 뜻 거름. 목록을 받을 때와 보낼 때(서버가 다시 판정) 같은 값을 싣는다 */
export interface BatchParams {
  hit: number;
  min_chars: number;
  meaning: BatchMeaning;
}

/** 보내지 않은 As-is 문단 하나와 갈 To-be 문단(줄 단위 후보면 줄마다 제자리) - 판정 · 차례 · 처음 체크는 서버(exact_match)가 정한다 */
export interface ExactMatch {
  /** As-is 문단 */
  paragraph_id: number;
  /** same - 보내면 바뀌지 않음(Same text), similar - 제목만 다르거나 낱말이 적중률 이상 든 곳 */
  kind: BatchKind;
  /** 낱말 적중률(%) - Same text는 100 */
  score: number;
  flags: BatchFlag[];
  /** 같은 것이 가는 곳의 수 - 둘 이상이면 모든 곳으로 간다(줄 단위는 한 줄이 가는 곳 수의 가장 큰 것) */
  n_places: number;
  /** 처음 체크해 둘 것 - 한 곳인 Same text이고 꼬리표가 없다 */
  is_preselected: boolean;
  /** 문단째로 보낼 곳 모두(맨 앞이 target_*) - 줄 단위면 빈 목록 */
  places: ExactSplit[];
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
  /** 견준 As-is 줄 수(대표 줄 뺌) - 줄 단위 후보면 보낼 줄 수(대표 줄 포함) */
  n_lines: number;
  /** 줄 단위로 나눠 보낼 곳(줄이 처음 가는 차례, 맨 앞이 target_*) - 문단째로 보내면 빈 목록 */
  split: ExactSplit[];
}

export interface ExactMatches {
  revision: number;
  /** 적중률 높은 차례(같으면 Same text 먼저) - 서버 차례 그대로 그린다 */
  items: ExactMatch[];
  /** ambiguous - 갈 곳이 너무 많아(20곳 넘음) 목록에 싣지 않은 As-is 문단 수 */
  counts: { candidates: number; ambiguous: number };
  /** off - 임베딩을 쓸 수 없어 뜻으로 거르지 못한다(화면은 뜻 조절을 흐리게) */
  meaning: "on" | "off";
}

/** 저장 응답에 보낸 수 · 건너뛴 수(보내는 순간 다시 판정해 더는 후보가 아닌 것 - 그새 배정됨) */
export interface ExactSendResult extends MappingWrite {
  sent: number;
  skipped: number;
}

export function getExactMatches(bundleId: number, params: BatchParams, signal?: AbortSignal): Promise<ExactMatches> {
  const query = new URLSearchParams({ hit: String(params.hit), min_chars: String(params.min_chars), meaning: params.meaning });
  return apiFetch<ExactMatches>(`/bundles/${bundleId}/exact-matches?${query}`, { signal });
}

export interface ExactSendBody extends BatchParams {
  revision: number;
  items: { paragraph_id: number; target_paragraph_id: number; split_target_ids: readonly number[]; place_ids: readonly number[]; line_target_ids: readonly number[] }[];
}

/** 고른 후보를 한 번의 저장으로 - 되돌리기 한 번 */
export function sendExactMatches(bundleId: number, body: ExactSendBody): Promise<ExactSendResult> {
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

/** 글이 같은 행의 빈 칸을 한꺼번에 - 이미 쓴 칸은 그대로, 빈 글인 칸은 채우지 않는다. 한 번의 저장, 되돌리기 한 번. 채울 것이 없으면 404 fill_nothing */
export function fillUnchanged(bundleId: number, body: { revision: number; change_summary: string; justification: string }): Promise<MappingWrite> {
  return apiFetch<MappingWrite>(`/bundles/${bundleId}/mappings/fill-unchanged`, { method: "POST", body: JSON.stringify(body) });
}

/** 카드의 AI 제안 상태 - 읽기만 한다 */
export function getSummaryState(bundleId: number, mappingId: number, signal?: AbortSignal): Promise<SummaryState> {
  return apiFetch<SummaryState>(`/bundles/${bundleId}/mappings/${mappingId}/change-summary`, { signal });
}

/** AI 제안을 청한다 - 작업만 쌓인다. 같은 글의 제안이 있으면 그것이 오고, force면 새로 만든다. model은 사람이 고른 모델(꺼졌으면 다음 모델이 쓰고 제안의 switched_from에 남는다). 켜진 모델이 없으면 503 ai_no_model.
 *  entered는 새로 쌓을 때만 쓰인다 - 받아 둔 제안이 오면 그 제안의 entered에 없다 */
export function requestSummary(bundleId: number, mappingId: number, ask: { force: boolean; model?: string; entered?: EnteredTexts }): Promise<SummaryState> {
  return apiFetch<SummaryState>(`/bundles/${bundleId}/mappings/${mappingId}/change-summary/suggest`, {
    method: "POST",
    body: JSON.stringify(ask),
  });
}

export function getPickLists(signal?: AbortSignal): Promise<PickLists> {
  return apiFetch<PickLists>("/pick-lists", { signal });
}

export interface PickSuggestions {
  /** 등록된 영문 문구 모두, 뜻이 가까운 차례 - 임베딩이 꺼졌으면 빈 목록 */
  items: PickText[];
  /** 사내 모델이 켜져 있어 영문으로 바꿀 수 있다 */
  can_translate: boolean;
}

/** 한글로 쓴 글에 맞는 등록된 영문 문구 */
export function suggestPicks(body: { field: PickField; text: string }, signal?: AbortSignal): Promise<PickSuggestions> {
  return apiFetch<PickSuggestions>("/pick-lists/suggest", { method: "POST", body: JSON.stringify(body), signal });
}

/** 영문으로 바꿀 때 함께 보낸 참고 글의 수 */
export interface WordingCounts {
  /** 이 묶음의 같은 칸에 쓴 영문 */
  used: number;
  listed: number;
  /** 간 To-be의 섹션 · 문서 제목 */
  titles: number;
}

export interface PickTranslation {
  text: string | null;
  wording: WordingCounts | null;
  failure: string | null;
}

/** 쓴 글을 사내 모델이 이 묶음의 용어에 맞춰 영문으로 - 실패하면 text가 null이고 failure에 코드. mapping_ids는 글이 들어갈 카드(간 To-be의 제목을 참고한다) */
export function translatePick(bundleId: number, body: { field: PickField; text: string; mapping_ids: readonly number[]; model?: string }): Promise<PickTranslation> {
  return apiFetch<PickTranslation>(`/bundles/${bundleId}/pick-lists/translate`, { method: "POST", body: JSON.stringify(body) });
}

export function listAdminPicks(signal?: AbortSignal): Promise<{ items: AdminPick[] }> {
  return apiFetch<{ items: AdminPick[] }>("/admin/pick-lists", { signal });
}

export function createAdminPick(body: { field: PickField; text: string; lang: TextLang }): Promise<AdminPick> {
  return apiFetch<AdminPick>("/admin/pick-lists", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminPick(pickId: number, body: { text?: string; active?: boolean; listed?: boolean }): Promise<AdminPick> {
  return apiFetch<AdminPick>(`/admin/pick-lists/${pickId}`, { method: "PATCH", body: JSON.stringify(body) });
}
