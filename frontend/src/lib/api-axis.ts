// 공장 · 기기 값 API - 고르는 목록(로그인한 계정)과 관리(`reference.manage`) (docs/architecture/api-contract.md "공장 · 기기").
// 문서에 고른 값은 문서 고치기(`updateDocument`의 axis_plants · axis_instruments)로 저장한다.

import { apiFetch } from "./api";

export const AXIS_KINDS = ["plant", "instrument"] as const;
export type AxisKind = (typeof AXIS_KINDS)[number];

/** 입력 상한 - backend app/sop/axis.py의 AXIS_NAME_MAX · AXIS_ALIAS_MAX · MAX_ALIASES와 같다 */
export const AXIS_NAME_MAX = 200;
export const AXIS_ALIAS_MAX = 100;
export const AXIS_MAX_ALIASES = 20;

export interface AxisValue {
  id: number;
  kind: AxisKind;
  name: string;
  aliases: string[];
  active: boolean;
}

export interface AdminAxisValue extends AxisValue {
  created_by: string;
  created_at: string;
  /** 이 값을 고른 문서 수 - 0일 때만 지울 수 있다 */
  used_by: number;
}

export function listAxisValues(signal?: AbortSignal): Promise<{ values: AxisValue[] }> {
  return apiFetch<{ values: AxisValue[] }>("/axis-values", { signal });
}

export function listAdminAxisValues(signal?: AbortSignal): Promise<{ values: AdminAxisValue[] }> {
  return apiFetch<{ values: AdminAxisValue[] }>("/admin/axis-values", { signal });
}

export function createAxisValue(body: { kind: AxisKind; name: string; aliases: string[] }): Promise<AdminAxisValue> {
  return apiFetch<AdminAxisValue>("/admin/axis-values", { method: "POST", body: JSON.stringify(body) });
}

export function updateAxisValue(valueId: number, body: { name?: string; aliases?: string[]; active?: boolean }): Promise<AdminAxisValue> {
  return apiFetch<AdminAxisValue>(`/admin/axis-values/${valueId}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function deleteAxisValue(valueId: number): Promise<void> {
  return apiFetch<void>(`/admin/axis-values/${valueId}`, { method: "DELETE" });
}
