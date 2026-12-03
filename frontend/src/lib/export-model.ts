// 내보내기 화면의 셈 - 남은 일 목록 나누기(할 일 · ✓로 접을 것 · 알림), 흐린 칸, 묶음 첫 행, 열 비율 · 띠.
// 값은 서버가 지어 보낸 것을 그대로 읽는다(남은 일 수 · 흐린 칸 · 주소) - 여기서는 그리는 자리만 정한다.
// 열 비율 · 띠는 옛 시트 보기 모델(v1-final lib/sheet-view-model.ts)에서 옮겼다.

import type { PreviewBand, PreviewRow, UnresolvedItem } from "@/lib/api-export";

export interface UnresolvedGroups {
  /** 수가 있는 남은 일 - 줄마다 수와 Go */
  open: UnresolvedItem[];
  /** 0인 남은 일 - 한 줄에 ✓로 접는다 */
  done: UnresolvedItem[];
  /** 알림(변경 추적 수락 등) - 수가 있을 때만 ⓘ로 보인다 */
  notices: UnresolvedItem[];
}

export function groupUnresolved(items: readonly UnresolvedItem[]): UnresolvedGroups {
  return {
    open: items.filter((item) => !item.notice && item.count > 0),
    done: items.filter((item) => !item.notice && item.count === 0),
    notices: items.filter((item) => item.notice && item.count > 0),
  };
}

/** 같은 묶음의 윗행과 같아 흐리게 그리는 칸인가 - 서버가 보낸 shared_cols만 본다(파일에는 값이 그대로 있다) */
export function isSharedCell(row: PreviewRow, column: number): boolean {
  return row.meta?.shared_cols.includes(column) ?? false;
}

/** 묶음의 첫 행인가 - 위 테두리를 굵게 긋는다. 화면 정보가 없는 시트(Documents · Info)의 행은 늘 따로 선 행이다 */
export function isGroupStart(rows: readonly PreviewRow[], index: number): boolean {
  const groupId = rows[index]?.meta?.group_id;
  return groupId === undefined || index === 0 || rows[index - 1]?.meta?.group_id !== groupId;
}

/** 열 비율을 표 폭의 %로 - 합은 100 */
export function toColumnPercents(ratios: readonly number[]): number[] {
  const total = ratios.reduce((sum, ratio) => sum + ratio, 0);
  if (total <= 0) return ratios.map(() => 100 / ratios.length);
  return ratios.map((ratio) => Math.round((ratio / total) * 100_000) / 1000);
}

/** 열마다 그 열을 덮는 띠의 색 갈래 - 띠가 없는 열은 null */
export function listBandTones(bands: readonly PreviewBand[], columnCount: number): (PreviewBand["tone"] | null)[] {
  const tones: (PreviewBand["tone"] | null)[] = [];
  for (const band of bands) for (let step = 0; step < band.span; step += 1) tones.push(band.tone);
  return Array.from({ length: columnCount }, (_, index) => tones[index] ?? null);
}
