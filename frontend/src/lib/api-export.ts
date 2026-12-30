// 결과 Excel의 API - 미리보기(남은 일 목록 + 시트 셋)와 .xlsx 받기(docs/architecture/api-contract.md 6절).
// 행 · 흐린 칸 · 남은 일 수는 서버가 지어 보낸다 - 화면은 그 값을 그리고 다시 짓지 않는다.

import { apiFetch, apiFetchBlobWithName } from "./api";
import type { MappingWrite } from "./api-assign";

/** 화면 빌드의 앱 버전 - backend는 버전을 모르므로 화면이 실어 Info 시트에 적게 한다(상단 바와 같은 값) */
const APP_VERSION = process.env.APP_VERSION ?? "";

/** 남은 일 항목에 든 As-is 문단 하나 - 서버가 Excel 차례(position)로 보낸다(문단 단위 항목만) */
export interface UnresolvedParagraph {
  paragraph_id: number;
  position: number;
  /** 문단 번호 글(번호 없는 문단은 빈 글) */
  label: string;
  doc_no: string;
  title: string;
}

export interface UnresolvedItem {
  /** 문구 열쇠 export.unresolved.<key> */
  key: string;
  count: number;
  /** 그 자리로 가는 앱 안 주소(Go) - 갈 곳이 없으면 null */
  href: string | null;
  /** 알림만 - 남은 일 수에 들지 않는다 */
  notice: boolean;
  /** 문단 단위 항목(미배정 · 일부 · 번호 튐 · 사유 없음)의 문단들 - 앞 200개까지, 다른 항목은 빈 목록 */
  paragraphs: UnresolvedParagraph[];
  /** 문단이 더 있는데 서버가 상한(앞 200개)에서 잘랐다 - 화면은 이 값만 본다 */
  paragraphs_truncated: boolean;
}

export interface PreviewRowMeta {
  /** As-is 문단 - To-be에만 있는 행(새로 더함)은 null */
  paragraph_id: number | null;
  mapping_id: number | null;
  /** To-be에만 있는 행의 To-be 문단 - As-is가 있는 행은 null */
  tobe_paragraph_id?: number | null;
  /** 같은 묶음의 윗행과 같은 칸(cells 자리 0부터) - 흐리게 그린다 */
  shared_cols: number[];
  /** 두 칸을 고칠 때 부르는 카드(RowCard.id) - 고칠 수 없는 행은 null */
  card_id?: number | null;
  /** 한 행에 모인 To-be의 카드 전부(card_id가 첫째) - 글을 쓰면 모두에 쓴다 */
  card_ids?: number[];
  /** To-be 세 칸(Doc No. · Title · Step No.)을 그릴 묶음 - 없으면 cells의 글 그대로(미배정 · Deleted) */
  groups?: TargetGroup[];
  /** 고칠 수 있는 칸 · "글이 같은 행 채우기"가 채울 빈 칸(cells 자리 0부터) */
  edit_cols?: number[];
  fill_cols?: number[];
  /** 써야 하는데 빈 칸(cells 자리 0부터, 서버 판정) - 주황 점 · "빈 칸만" · Enter가 갈 다음 칸 */
  missing_cols?: number[];
  /** To-be마다 글이 달라 나누어 그리는 칸(cells 자리 0부터, 서버 판정 - 쓴 곳과 빈 곳이 섞인 것도) - 여기서 한 글로 쓰면 다른 글을 덮는다. 그 칸의 cells 글은 To-be 이름을 붙인 Excel 글이다. 없으면 키가 없다 */
  mixed_cols?: number[];
  /** 나뉜 행의 To-be마다 쓴 글 - groups와 길이 · 차례가 같다. 없으면 키가 없다 */
  places?: RowPlace[];
}

/** 나뉜 행의 To-be 한 곳에 쓴 글 - 나뉜 칸만(칸 자리는 JSON 열쇠라 글) */
export interface RowPlace {
  /** 이 곳의 글을 고칠 카드 - 문서째 보낸 곳은 null */
  card_id: number | null;
  texts: Record<string, string>;
  segments?: Record<string, ChangeSegment[]>;
}

/** 결과 표의 To-be 문서 하나 */
export interface TargetDoc {
  document_id: number;
  doc_no: string;
  title: string;
  /** 이 행이 그 문서에서 간 문단 - 글쓰기 창이 카드마다 어느 문서인지 찾는다 */
  paragraph_ids: number[];
}

/** Step No.를 한꺼번에 줄이는 규칙 - StepPlace.rules · StepCounts.changes의 차례(backend step_levels.STEP_RULES) */
export const STEP_RULES = ["full", "number", "up", "top"] as const;
export type StepRule = (typeof STEP_RULES)[number];

/** Step No. 필이 가리키는 To-be 하나와 고를 수 있는 단계 - 글은 서버가 짓는다 */
export interface StepPlace {
  /** 단계를 바꿀 때 부르는 카드 - 문서째 보낸 곳은 null(고를 수 없다) */
  card_id: number | null;
  document_id: number;
  /** 첫째가 전체 글, 뒤로 갈수록 윗 단계 */
  levels: string[];
  /** 지금 단계(levels 자리) */
  level: number;
  /** 규칙(STEP_RULES 차례)마다 설 단계 */
  rules: number[];
}

export interface TargetStep {
  text: string;
  paragraph_ids: number[];
  places: StepPlace[];
}

/** 표 전체의 Step No. 필 수와 규칙마다 글이 바뀔 필 수 - 미리보기에 안 실린 행까지 */
export interface StepCounts {
  total: number;
  changes: number[];
}

/** Step No.가 모두 같은 문서끼리의 묶음 - 서버가 묶는다. 묶음이 둘 이상이면 화면은 구분선을, Excel은 ① ②를 둔다 */
export interface TargetGroup {
  docs: TargetDoc[];
  steps: TargetStep[];
}

/** 한 As-is가 여러 To-be로 간 것을 한 행에 모을지(one), To-be마다 한 행으로 둘지(each) - 묶음마다 하나, 표와 Excel이 함께 쓴다 */
export type RowLayout = "one" | "each";

/** Change summary 조각(서버가 계산) - same 그대로 · del 빨강 취소선 · add 초록 */
export interface ChangeSegment {
  kind: "same" | "del" | "add";
  text: string;
}

export interface PreviewRow {
  cells: string[];
  meta: PreviewRowMeta | null;
  /** 서식 있는 칸 - 칸 자리(cells 0부터, JSON 열쇠는 글) → 조각. 그 칸의 cells 글은 조각 글을 이은 것 */
  segments?: Record<string, ChangeSegment[]>;
  /** 칸 안 들여쓰기 단계(문단 시트의 Text 칸) - 0이 아닌 칸만, 칸 자리는 JSON 열쇠라 글 */
  indents?: Record<string, number>;
  /** Excel 칸 한계(32,767자)에서 잘린 칸의 자리(cells 0부터) - 없으면 키가 없다. 칸 바탕으로 알린다 */
  over_limit?: number[];
}

export interface PreviewBand {
  label: string;
  span: number;
  tone: "asis" | "tobe" | "decision" | "tracking";
}

export interface PreviewSheet {
  name: string;
  headers: string[];
  /** 머리 줄 없이 앞 500행 */
  rows: PreviewRow[];
  /** 파일의 자료 행 수 */
  total: number;
  /** 열 비율 */
  widths: number[];
  bands: PreviewBand[];
  column_keys: string[] | null;
  /** 왼쪽에 굵은 세로줄을 긋는 열(0부터) */
  divider_cols?: number[];
  /** 받는 파일의 칸 폭(Excel 글자 수) - widths가 화면 비율인 시트(Restructuring)만 */
  file_widths?: number[];
}

/** "글이 같은 행 채우기"가 채울 자료 행 수 - 미리보기에 안 실린 행까지 */
export interface Fillable {
  rows: number;
  change_summary: number;
  justification: number;
}

/** 표에서 바로 쓸 빈 칸 수 - 미리보기에 안 실린 행까지. locked_rows는 문서째 보내 여기서 못 쓰는 행 */
export interface MissingTexts {
  change_summary: number;
  justification: number;
  locked_rows: number;
}

export interface ExportPreview {
  revision: number;
  row_layout: RowLayout;
  fillable: Fillable;
  missing: MissingTexts;
  steps: StepCounts;
  file_name: string;
  /** 남은 일 수(알림 항목 제외) */
  remaining: number;
  unresolved: UnresolvedItem[];
  sheets: PreviewSheet[];
}

function buildVersionQuery(extra: Record<string, string> = {}): string {
  const params = new URLSearchParams(extra);
  if (APP_VERSION) params.set("app_version", APP_VERSION);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** 미리보기 - aroundParagraph(배정 화면 바닥 시트)이면 시트마다 그 As-is 문단의 첫 행을 가운데로 한 500행 창, 없으면 앞 500행(6절) */
export function getExportPreview(bundleId: number, signal?: AbortSignal, aroundParagraph?: number): Promise<ExportPreview> {
  const extra: Record<string, string> = aroundParagraph === undefined ? {} : { around_paragraph: String(aroundParagraph) };
  return apiFetch<ExportPreview>(`/bundles/${bundleId}/export/preview${buildVersionQuery(extra)}`, { signal });
}

/** 표와 Excel의 행 묶기를 바꾼다 - 보기만 바뀌고 배정과 글은 그대로라 revision도 되돌리기도 없다 */
export function setRowLayout(bundleId: number, rowLayout: RowLayout): Promise<{ row_layout: RowLayout }> {
  return apiFetch<{ row_layout: RowLayout }>(`/bundles/${bundleId}/export/layout`, { method: "PUT", body: JSON.stringify({ row_layout: rowLayout }) });
}

/** 묶음의 To-be Step No. 전부를 규칙 하나로 - 500행이 넘어 표에 다 실리지 않는 묶음의 머리 단추 */
export function setStepLevels(bundleId: number, revision: number, rule: StepRule): Promise<MappingWrite> {
  return apiFetch<MappingWrite>(`/bundles/${bundleId}/mappings/step-levels`, { method: "POST", body: JSON.stringify({ revision, rule }) });
}

const KEEP_MAX = 100; // 서버가 받는 keep_card 수(routers/export.py) - 넘으면 먼저 쓴 행부터 빠진다

/** 쓸 칸이 빈 행만 - 500행이 넘어 앞부분만 실린 묶음의 "빈 칸만". keepCards는 방금 쓴 행(채워졌어도 남긴다) */
export function getMissingPreview(bundleId: number, keepCards: readonly number[], signal?: AbortSignal): Promise<ExportPreview> {
  const params = new URLSearchParams({ only_missing: "true" });
  if (APP_VERSION) params.set("app_version", APP_VERSION);
  for (const id of keepCards.slice(-KEEP_MAX)) params.append("keep_card", String(id));
  return apiFetch<ExportPreview>(`/bundles/${bundleId}/export/preview?${params.toString()}`, { signal });
}

/** 받은 Excel을 지은 때의 Bundle - 미리보기의 revision · row_layout과 같은 뜻이라 보이는 표와 견준다 */
export type ExportFileBasis = Pick<ExportPreview, "revision" | "row_layout">;

/** ExportFileBasis를 싣는 응답 머리(routers/export.py) - revision은 정수 글, row_layout은 RowLayout 글 */
export const EXPORT_FILE_HEADERS = { revision: "X-Bundle-Revision", row_layout: "X-Row-Layout" } as const satisfies Record<keyof ExportFileBasis, string>;

function readFileBasis(headers: Headers): ExportFileBasis | null {
  const revision = Number(headers.get(EXPORT_FILE_HEADERS.revision) ?? Number.NaN);
  const layout = headers.get(EXPORT_FILE_HEADERS.row_layout);
  return Number.isInteger(revision) && (layout === "one" || layout === "each") ? { revision, row_layout: layout } : null;
}

/** 결과 Excel을 받는다 - 이름은 서버가 지은 것(묶음 코드 · Restructuring · KST 시각), 헤더가 없으면 fallbackName. basis는 파일을 지은 때의 값(머리가 없으면 null) */
export async function downloadExport(bundleId: number, fallbackName: string): Promise<{ blob: Blob; fileName: string; basis: ExportFileBasis | null }> {
  const { blob, fileName, headers } = await apiFetchBlobWithName(`/bundles/${bundleId}/export.xlsx${buildVersionQuery()}`);
  return { blob, fileName: fileName ?? fallbackName, basis: readFileBasis(headers) };
}
