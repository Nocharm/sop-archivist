// 관리 > Usage API - 집계(GET /admin/usage/summary) · 기록 켜고 끄기(GET · PUT /admin/usage/recording) · 오류 · 느린 요청과 쓰기 기록 목록(커서) · 사람 창(GET /admin/usage/people/{login}). 꼴은 api-contract.md 7.3절.
import { apiFetch, apiFetchBlobWithName } from "@/lib/api";

/** 기간 단추 - 서버도 이 셋만 받는다(그 밖은 422) */
export type UsageDays = 7 | 30 | 90;
export type UsageKpiKey = "active_users" | "mapping_saves" | "uploads" | "exports" | "errors" | "slow";
/** 기록 갈래 - problems(5xx · 느림)는 켜져 있으면 다른 항목을 꺼도 남는다 */
export type RecordingGroup = "problems" | "write" | "read";

export interface UsageKpi {
  key: UsageKpiKey;
  value: number;
  /** 바로 앞 같은 길이 기간 */
  previous: number;
}

export interface UsageDay {
  /** KST 날짜 YYYY-MM-DD */
  day: string;
  active_users: number;
}

export interface UsageFeature {
  /** 기능 키(backend activity/rules.py FEATURES) - 표에 없는 라우트는 "other" */
  key: string;
  count: number;
  /** 지금 기록이 꺼진 기능 - 0이어도 싣는다("안 씀"이 아니라 "꺼짐") */
  is_off: boolean;
}

export interface UsagePerson {
  login_id: string;
  name: string;
  korean_name: string;
  department: string;
  korean_dept: string;
  active_days: number;
  saves: number;
  /** 오늘까지 14칸, 그날 요청 수 */
  last_14: number[];
  last_at: string | null;
}

export interface UsageProgress {
  paragraphs: number;
  assigned: number;
  split: number;
  partial: number;
  unassigned: number;
}

export interface UsageBundle {
  bundle_id: number;
  /** 지운 묶음 · 보는 사람이 못 여는 묶음은 null */
  title: string | null;
  is_deleted: boolean;
  /** 보는 사람이 구성원도 bundle.admin도 아니다 - 수만 보이고 제목 · 진행은 없다 */
  is_hidden: boolean;
  people: number;
  writes: number;
  progress: UsageProgress | null;
}

export interface UsageSummary {
  days: number;
  kpis: UsageKpi[];
  daily: UsageDay[];
  features: UsageFeature[];
  people: UsagePerson[];
  bundles: UsageBundle[];
}

export interface RecordingFeature {
  key: string;
  group: "write" | "read";
}

export interface RecordingChange {
  at: string;
  by: string;
  name: string;
  korean_name: string;
  disabled_groups: string[];
  disabled_features: string[];
}

export interface Recording {
  features: RecordingFeature[];
  disabled_groups: string[];
  disabled_features: string[];
  /** 지금 꺼진 항목("group:read" · "feature:original.view")마다 끊김 없이 꺼져 온 첫 시각 */
  off_since: Record<string, string>;
  /** 오래된 것부터(최대 200줄) */
  history: RecordingChange[];
}

export interface RecordingInput {
  disabled_groups: string[];
  disabled_features: string[];
}

export interface UsageFilter {
  bundleId?: number;
  loginId?: string;
}

export function getUsageSummary(days: UsageDays, filter: UsageFilter, signal?: AbortSignal): Promise<UsageSummary> {
  const query = new URLSearchParams({ days: String(days) });
  if (filter.bundleId !== undefined) query.set("bundle_id", String(filter.bundleId));
  if (filter.loginId !== undefined) query.set("login_id", filter.loginId);
  return apiFetch<UsageSummary>(`/admin/usage/summary?${query.toString()}`, { signal });
}

/** 사람 창 - 직원 표의 이름 · 부서 경로 · 재직, 메일 주소는 서버 MAIL_DOMAIN이 있을 때만 */
export interface UsagePersonCard {
  login_id: string;
  /** 직원 표에 없는 아이디 - 아이디만 보인다 */
  is_known: boolean;
  name: string;
  korean_name: string;
  department: string;
  korean_dept: string;
  /** 루트 → 말단 */
  dept_path: string[];
  is_active: boolean;
  mail: string | null;
}

export function getUsagePersonCard(loginId: string, signal?: AbortSignal): Promise<UsagePersonCard> {
  return apiFetch<UsagePersonCard>(`/admin/usage/people/${encodeURIComponent(loginId)}`, { signal });
}

export function getRecording(signal?: AbortSignal): Promise<Recording> {
  return apiFetch<Recording>("/admin/usage/recording", { signal });
}

/** 바꾸기는 permission.manage도 있어야 한다(없으면 403) */
export function putRecording(input: RecordingInput): Promise<Recording> {
  return apiFetch<Recording>("/admin/usage/recording", { method: "PUT", body: JSON.stringify(input) });
}

/** 오류 · 느린 요청 목록 한 줄 - request_id로 서버 로그를 찾는다 */
export interface RequestRow {
  id: number;
  at: string;
  method: string;
  /** 라우트 틀(/api/bundles/{bundle_id}/…) - 실제 값은 싣지 않는다 */
  route: string;
  feature: string | null;
  status: number;
  duration_ms: number;
  login_id: string | null;
  name: string;
  korean_name: string;
  request_id: string;
}

export type RequestKind = "error" | "slow";

/** 쓰기 기록 한 줄 - activity(요청 기록) 또는 access(권한 변경 기록, permission.manage에게만) */
export interface WriteRow {
  /** 이어 받기 커서 */
  key: string;
  at: string;
  kind: "activity" | "access";
  login_id: string;
  name: string;
  korean_name: string;
  feature: string | null;
  route: string | null;
  bundle_id: number | null;
  /** 지운 묶음 · 보는 사람이 못 여는 묶음은 null */
  bundle_title: string | null;
  status: number | null;
  action: string | null;
  detail: Record<string, unknown> | null;
}

export interface WriteFilter extends UsageFilter {
  /** 쓰기 기능 키 하나, 또는 "access"(권한 변경만) */
  feature?: string;
}

export function listRequests(kind: RequestKind, before: number | null, limit: number): Promise<RequestRow[]> {
  const query = new URLSearchParams({ kind, limit: String(limit) });
  if (before !== null) query.set("before", String(before));
  return apiFetch<RequestRow[]>(`/admin/usage/requests?${query.toString()}`);
}

export function listWrites(filter: WriteFilter, before: string | null, limit: number): Promise<WriteRow[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (filter.loginId !== undefined) query.set("login_id", filter.loginId);
  if (filter.bundleId !== undefined) query.set("bundle_id", String(filter.bundleId));
  if (filter.feature !== undefined) query.set("feature", filter.feature);
  if (before !== null) query.set("before", before);
  return apiFetch<WriteRow[]>(`/admin/usage/writes?${query.toString()}`);
}

export type UsageExportKind = "daily" | "people" | "requests" | "writes";
export const USAGE_EXPORT_KINDS: readonly UsageExportKind[] = ["daily", "people", "requests", "writes"];

/** 달 범위 CSV(from · to = "YYYY-MM") - 인증 헤더가 필요해 링크가 아니라 받아서 저장한다 */
export function fetchUsageExport(kind: UsageExportKind, from: string, to: string): Promise<{ blob: Blob; fileName: string | null }> {
  const query = new URLSearchParams({ kind, from, to });
  return apiFetchBlobWithName(`/admin/usage/export?${query.toString()}`);
}
