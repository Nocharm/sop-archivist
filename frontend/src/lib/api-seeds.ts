// 정답표 씨앗 · 추천 점검 API(`reference.manage`, N13) - 씨앗 묶음 · 정답표 미리보기 · 가져오기 · 점검(docs/architecture/api-contract.md "정답표 씨앗 · 추천 점검").

import { apiFetch } from "./api";

/** 정답표 열 역할 - 차례는 미리보기 표의 줄 차례(backend seed_sheet.ROLES와 같은 이름) */
export const SEED_ROLES = ["asis_doc", "asis_ver", "asis_step", "asis_text", "tobe_doc", "tobe_title", "tobe_step", "tobe_text", "change", "justification"] as const;
export type SeedRole = (typeof SEED_ROLES)[number];

export interface SeedLayout {
  header_row: number | null;
  /** 역할 → 열 글자(A, B …) */
  columns: Partial<Record<SeedRole, string>>;
  /** As-is 번호의 덜 깊은 열들(꼴 D의 2수준 · 1수준) - 앞 열이 비면 차례로 본다 */
  step_more: string[];
}

export interface SeedImportRecord {
  id: number;
  file_name: string;
  sha256: string;
  layout: SeedLayout;
  rows: number;
  matched: number;
  deleted: number;
  na: number;
  unmatched_doc: number;
  unmatched_asis: number;
  unmatched_tobe: number;
  relaxed: number;
  imported_by: string;
  imported_at: string;
}

export interface SeedBundle {
  id: number;
  code: string;
  title: string;
  output_lang: "ko" | "en";
  revision: number;
  n_asis_docs: number;
  n_tobe_docs: number;
  n_examples: number;
  /** 지우기 확인 창이 보이는 수 - 묶음째 지우면 함께 지워진다 */
  n_mappings: number;
  /** 최근 가져오기 기록(최근 것부터) */
  imports: SeedImportRecord[];
  updated_at: string;
}

export interface SheetPreview {
  file_name: string;
  sha256: string;
  layout: SeedLayout;
  /** 머리 줄의 열 글자 → 머리 글 */
  headers: Record<string, string>;
  /** 머리 다음 첫 자료 줄들 - 열 글자 → 칸 글 */
  preview: { row: number; cells: Record<string, string> }[];
  /** 서버가 본 문제(no_header · missing:<역할> · duplicate:<열>) */
  issues: string[];
  /** 열이 꼭 있어야 하는 역할 - 서버 REQUIRED_ROLES(경고를 고른 열로 다시 셀 때 쓴다) */
  required_roles: SeedRole[];
  n_rows: number;
}

export interface UnmatchedRow {
  row: number;
  reason: "doc" | "asis" | "tobe";
  value: string;
}

export interface SeedImportResult {
  record: SeedImportRecord;
  unmatched: UnmatchedRow[];
  kept_human_groups: number;
  revision: number;
}

export function listSeeds(signal?: AbortSignal): Promise<{ seeds: SeedBundle[] }> {
  return apiFetch<{ seeds: SeedBundle[] }>("/admin/seeds", { signal });
}

export function createSeed(input: { title: string; output_lang: "ko" | "en" }): Promise<SeedBundle> {
  return apiFetch<SeedBundle>("/admin/seeds", { method: "POST", body: JSON.stringify(input) });
}

export function deleteSeed(bundleId: number, revision: number): Promise<void> {
  return apiFetch<void>(`/admin/seeds/${bundleId}?revision=${revision}`, { method: "DELETE" });
}

/** 읽어 둔 바이트를 보낸다(착수 결정 K3) - 가져오기도 같은 바이트를 다시 보낸다(서버는 파일을 남기지 않는다) */
export function previewSeedSheet(bundleId: number, input: { bytes: ArrayBuffer; fileName: string }): Promise<SheetPreview> {
  const form = new FormData();
  form.append("file", new Blob([input.bytes]), input.fileName);
  return apiFetch<SheetPreview>(`/admin/seeds/${bundleId}/sheet`, { method: "POST", body: form });
}

export function importSeedSheet(
  bundleId: number,
  input: { bytes: ArrayBuffer; fileName: string; layout: SeedLayout; revision: number },
): Promise<SeedImportResult> {
  const form = new FormData();
  form.append("file", new Blob([input.bytes]), input.fileName);
  form.append("layout", JSON.stringify({ header_row: input.layout.header_row, columns: input.layout.columns, step_more: input.layout.step_more }));
  form.append("revision", String(input.revision));
  return apiFetch<SeedImportResult>(`/admin/seeds/${bundleId}/import`, { method: "POST", body: form });
}

// --- 추천 점검 ---

export type EvalRunState = "done" | "running" | "incomplete";

export interface EvalRun {
  id: number;
  kind: "text" | "ai";
  n: number;
  top1: number;
  top3: number;
  doc1: number;
  started_at: string;
  finished_at: string | null;
  run_by: string;
  state: EvalRunState;
}

export interface EvalOrigins {
  human: number;
  recommended: number;
  ai: number;
  seed: number;
}

export interface EvalBundle {
  id: number;
  code: string;
  title: string;
  is_seed: boolean;
  n_mappings: number;
  origins: EvalOrigins;
  /** 최근 것부터 둘(지금 · 지난) */
  text_runs: EvalRun[];
  ai_runs: EvalRun[];
}

export interface EvalList {
  ai_enabled: boolean;
  bundles: EvalBundle[];
}

export function getEval(signal?: AbortSignal): Promise<EvalList> {
  return apiFetch<EvalList>("/admin/eval", { signal });
}

export function runEval(bundleIds: readonly number[]): Promise<EvalList> {
  return apiFetch<EvalList>("/admin/eval/runs", { method: "POST", body: JSON.stringify({ bundle_ids: bundleIds }) });
}
