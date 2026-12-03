// 공장 · 기기 고르기의 순수 규칙(N07) - 고르는 목록의 거름 · 트리거 글 · 출처 아이콘 이름. 무엇이 "정하지 않음"인지의 판정은 서버가 한다
// (배정 화면의 수 `axis_undecided_asis`) - 여기는 줄에 보일 글만 정한다.

import type { AxisKind, AxisValue } from "./api-axis";
import type { DocumentAxis, SopDocument } from "./api-documents";

export interface AxisOption {
  /** MultiSelect의 값 - 값 id의 글 */
  value: string;
  label: string;
}

/** 종류의 고르는 목록 - 켜진 값과, 꺼졌어도 이 문서가 이미 고른 값(고른 것을 풀 수는 있어야 한다). 목록 차례 그대로 */
export function buildAxisOptions(values: readonly AxisValue[], kind: AxisKind, pickedIds: readonly number[]): AxisOption[] {
  return values.filter((value) => value.kind === kind && (value.active || pickedIds.includes(value.id))).map((value) => ({ value: String(value.id), label: value.name }));
}

export function toIdStrings(ids: readonly number[]): string[] {
  return ids.map(String);
}

export function parseIdStrings(values: readonly string[]): number[] {
  return values.map(Number);
}

/**
 * 공장 칸이 "아직 고르지 않음"인가 - As-is이고 사람이 저장한 적이 없고 고른 공장이 없다. 이때 트리거는 Choose plant가 되고,
 * "공통"을 눌러 저장하면 사람이 저장한 것이 되어 Common으로 바뀐다. To-be는 비어 있으면 늘 "공통"이다.
 */
export function isPlantUnpicked(document: Pick<SopDocument, "side">, axis: DocumentAxis): boolean {
  return document.side === "asis" && axis.source !== "human" && axis.plants.length === 0;
}

/** 값 없음을 사람이 골랐다(저장했다) - 공통 항목의 체크 */
export function isCommonPicked(document: Pick<SopDocument, "side">, axis: DocumentAxis, kind: AxisKind): boolean {
  const picked = kind === "plant" ? axis.plants : axis.instruments;
  return picked.length === 0 && (axis.source === "human" || document.side === "tobe");
}

export type AxisSourceIcon = "table" | "title" | "both" | "human";

/** 출처 아이콘 - 표 · 제목 · 표와 제목 · 사람. 못 읽었으면 null */
export function getSourceIcon(axis: DocumentAxis): AxisSourceIcon | null {
  switch (axis.source) {
    case "template":
      return "table";
    case "title":
      return "title";
    case "both":
      return "both";
    case "human":
      return "human";
    default:
      return null;
  }
}

/** 날값이 있는 To-be 문서 - "목록에 없음" 안내를 보인다(날값은 화면에만, 로그에 남기지 않는다) */
export function hasUnlistedRaw(document: Pick<SopDocument, "side">, axis: DocumentAxis): boolean {
  return document.side === "tobe" && axis.raw !== null && axis.raw !== "";
}

/** 관리 화면으로 가는 주소 - 날값을 새 값의 이름 칸에 미리 채운다 */
export function buildAddValueHref(raw: string): string {
  return `/admin?tab=axis&add=${encodeURIComponent(raw)}`;
}
