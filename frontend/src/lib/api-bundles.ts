// 묶음 API - 목록 · 만들기 · 개요 · 고치기 · 삭제 · 구성원(docs/architecture/api-contract.md "묶음"). 쓰기는 읽은 revision을 싣고, 어긋나면 409 revision_conflict.

import { apiFetch } from "./api";

export const OUTPUT_LANGS = ["ko", "en"] as const;
/** 묶음을 만들 때 한 번 고르는 출력 언어 - 화면과 Excel이 이 한 세트만 보인다(만든 뒤 바꾸지 못한다) */
export type OutputLang = (typeof OUTPUT_LANGS)[number];

export const MEMBER_ROLES = ["owner", "editor"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** 입력 상한 - backend routers/bundles.py의 BundleTitle · Justification과 같다 */
export const BUNDLE_TITLE_MAX = 200;
export const JUSTIFICATION_MAX = 2000;

export interface BundleProgress {
  /** 진행 수에 드는 As-is 문단 수(보이는 내용 줄이 있는 문단) */
  paragraphs: number;
  /** 그 가운데 To-be가 정해진 수 */
  assigned: number;
}

export interface BundleListItem {
  id: number;
  code: string;
  title: string;
  output_lang: OutputLang;
  /** 구성원이 아닌 채 보는 묶음(bundle.admin · bundle.view)이면 null */
  my_role: MemberRole | null;
  n_asis_docs: number;
  n_tobe_docs: number;
  progress: BundleProgress;
  updated_at: string;
  /** owner 먼저 - Bundle 카드의 멤버 줄. 이름이 비면 login_id로 보인다 */
  member_names: BundleMemberName[];
  /** 초기화 · 삭제 라우트와 같은 판정(owner · bundle.admin) - 목록과 상단 막대의 메뉴가 두 항목을 연다 */
  can_delete: boolean;
}

export interface BundleMemberName {
  login_id: string;
  name: string;
  korean_name: string;
}

export interface BundleMember {
  login_id: string;
  role: MemberRole;
  name: string;
  korean_name: string;
  /** 직원 목록에 없거나 퇴직자면 false - 묶음을 열지 못하는 구성원 */
  active: boolean;
}

export interface Bundle extends BundleListItem {
  default_justification: string;
  members: BundleMember[];
  revision: number;
  /** owner이거나 bundle.admin — 구성원 창의 고치기를 연다(서버가 정한다) */
  can_manage_members: boolean;
  /** 내용(원본 · 문단 · 매핑 · 결과)을 읽는가 - 구성원이거나 bundle.view(서버의 읽기 라우트와 같은 판정). 거짓이면 Assign · Export 대신 까닭을 보인다 */
  can_read: boolean;
  /** 지울 때 함께 사라지는 문서 · 매핑 수(서버가 센다) */
  n_documents: number;
  n_mappings: number;
}

export interface BundleCreateInput {
  title: string;
  output_lang: OutputLang;
  default_justification: string;
}

export interface BundleUpdateInput {
  revision: number;
  title?: string;
  default_justification?: string;
}

export function listBundles(): Promise<BundleListItem[]> {
  return apiFetch<BundleListItem[]>("/bundles");
}

export function createBundle(body: BundleCreateInput): Promise<Bundle> {
  return apiFetch<Bundle>("/bundles", { method: "POST", body: JSON.stringify(body) });
}

export function getBundle(bundleId: number): Promise<Bundle> {
  return apiFetch<Bundle>(`/bundles/${bundleId}`);
}

export function updateBundle(bundleId: number, body: BundleUpdateInput): Promise<Bundle> {
  return apiFetch<Bundle>(`/bundles/${bundleId}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function deleteBundle(bundleId: number, revision: number): Promise<void> {
  return apiFetch<void>(`/bundles/${bundleId}?revision=${revision}`, { method: "DELETE" });
}

/** 어디까지 초기화하나 - 뒤의 것이 앞의 것을 품는다(매핑 → 문단 손질까지 → 숨김까지) */
export type ResetLevel = "mappings" | "edits" | "all";

/** 되돌릴 수 있는 마지막 초기화와, 되돌리면 잃는 것(초기화한 뒤에 한 일) */
export interface ResetPrevious {
  level: ResetLevel;
  reset_at: string;
  reset_by: string;
  mappings_removed: number;
  edits_removed: number;
  mappings_missing: number;
}

/** 초기화가 지우는 수 - 서버가 센다. revision은 센 때의 값이라 그대로 되돌려 보낸다 */
export interface BundleResetCounts {
  revision: number;
  mappings: number;
  change_summaries: number;
  justifications: number;
  new_marks: number;
  rechecks: number;
  edits: number;
  hidden_lines: number;
  /** 손질했지만 옛 방식으로 읽어 처음으로 돌리지 못하는 문서 */
  documents_kept: number;
  previous: ResetPrevious | null;
}

export function getBundleResetCounts(bundleId: number): Promise<BundleResetCounts> {
  return apiFetch<BundleResetCounts>(`/bundles/${bundleId}/reset`);
}

export function resetBundle(bundleId: number, revision: number, level: ResetLevel): Promise<{ revision: number }> {
  return apiFetch<{ revision: number }>(`/bundles/${bundleId}/reset`, { method: "POST", body: JSON.stringify({ revision, level }) });
}

/** 마지막 초기화 바로 앞으로 */
export function undoBundleReset(bundleId: number, revision: number): Promise<{ revision: number }> {
  return apiFetch<{ revision: number }>(`/bundles/${bundleId}/reset/undo`, { method: "POST", body: JSON.stringify({ revision }) });
}

/** 구성원을 더하거나, 이미 있으면 역할을 바꾼다 */
export function putBundleMember(bundleId: number, body: { revision: number; login_id: string; role: MemberRole }): Promise<Bundle> {
  return apiFetch<Bundle>(`/bundles/${bundleId}/members`, { method: "POST", body: JSON.stringify(body) });
}

export function removeBundleMember(bundleId: number, loginId: string, revision: number): Promise<Bundle> {
  return apiFetch<Bundle>(`/bundles/${bundleId}/members/${encodeURIComponent(loginId)}?revision=${revision}`, { method: "DELETE" });
}
