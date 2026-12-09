// To-be 다시 읽기 창(1차 B4)의 보이기 규칙 - 몇 행을 그릴지 · 숫자 줄 · 단추 색 · 바뀐 것 없음. 행 · 숫자 · 옮김은 서버가 셈한 값을 그리기만 한다.
import type { RereadCounts, RereadResult, RereadRow } from "./api-documents";

/** 창이 처음 그리는 행 수 - 나머지는 "n곳 더 보기"로 편다(설계 메모 §2-11) */
export const REREAD_FIRST_ROWS = 8;

export interface RereadRowPlan {
  rows: readonly RereadRow[];
  /** 그리지 않은 행 수 - 받은 행 가운데 접어 둔 것 + 서버가 싣지 못한 것 */
  hiddenCount: number;
  /** 접어 둔 받은 행이 있어 펼 수 있다 - false인데 hiddenCount가 있으면 서버가 싣지 못한 것뿐이다 */
  canExpand: boolean;
}

export function planRereadRows(result: Pick<RereadResult, "rows" | "more_rows">, isExpanded: boolean): RereadRowPlan {
  const rows = isExpanded ? result.rows : result.rows.slice(0, REREAD_FIRST_ROWS);
  const folded = result.rows.length - rows.length;
  return { rows, hiddenCount: folded + result.more_rows, canExpand: folded > 0 };
}

export type RereadCountKey = "sections" | "kept" | "moved" | "merged" | "removed" | "edits";

export interface RereadCountLine {
  key: RereadCountKey;
  value: number;
  /** 섹션 줄만 - 다시 읽기 전 수(value가 뒤) */
  before?: number;
  /** 잃는 것(지워지는 매핑 · 구조 고침)이 하나라도 있다 - 경고색 */
  isLoss: boolean;
}

/** 숫자 줄 - 0도 모두 보인다(바뀌지 않는 것을 보는 것이 안심이다) */
export function listRereadCounts(counts: RereadCounts): RereadCountLine[] {
  return [
    { key: "sections", before: counts.sections_before, value: counts.sections_after, isLoss: false },
    { key: "kept", value: counts.mappings_kept, isLoss: false },
    { key: "moved", value: counts.mappings_moved, isLoss: false },
    { key: "merged", value: counts.mappings_merged, isLoss: false },
    { key: "removed", value: counts.mappings_removed, isLoss: counts.mappings_removed > 0 },
    { key: "edits", value: counts.edits_removed, isLoss: counts.edits_removed > 0 },
  ];
}

/** 다시 읽기 단추를 위험 색으로 - 지워지는 매핑이 있을 때만 */
export function isRereadDanger(counts: Pick<RereadCounts, "mappings_removed">): boolean {
  return counts.mappings_removed > 0;
}

/** 바뀌는 것이 없다 - 창은 알림 한 줄과 닫기만 */
export function isRereadNoChange(result: Pick<RereadResult, "changed">): boolean {
  return !result.changed;
}

export type RereadCellTone = "plain" | "added" | "changed" | "gone";

/** 칸의 톤 - 새 나무 쪽은 더하거나 바뀐 마디를, 지금 쪽은 사라지는 마디를 드러낸다 */
export function readRereadTones(row: Pick<RereadRow, "change">): { before: RereadCellTone; after: RereadCellTone } {
  if (row.change === "added") return { before: "plain", after: "added" };
  if (row.change === "removed") return { before: "gone", after: "plain" };
  return { before: "plain", after: "changed" };
}
