// 관리 > Usage API - 한 번에 그릴 집계(GET /admin/usage/summary)와 기록 켜고 끄기(GET · PUT /admin/usage/recording). 꼴은 api-contract.md 7.3절.
import { apiFetch } from "@/lib/api";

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
  department: string;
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

export function getRecording(signal?: AbortSignal): Promise<Recording> {
  return apiFetch<Recording>("/admin/usage/recording", { signal });
}

/** 바꾸기는 permission.manage도 있어야 한다(없으면 403) */
export function putRecording(input: RecordingInput): Promise<Recording> {
  return apiFetch<Recording>("/admin/usage/recording", { method: "PUT", body: JSON.stringify(input) });
}
