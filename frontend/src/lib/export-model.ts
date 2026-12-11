// 내보내기 화면의 셈 - 남은 일 목록 나누기(할 일 · ✓로 접을 것 · 알림), 흐린 칸, 묶음 첫 행, 열 비율 · 띠.
// 값은 서버가 지어 보낸 것을 그대로 읽는다(남은 일 수 · 흐린 칸 · 주소) - 여기서는 그리는 자리만 정한다.
// 열 비율 · 띠는 옛 시트 보기 모델(v1-final lib/sheet-view-model.ts)에서 옮겼다.

import type { ChangeSegment, PreviewBand, PreviewRow, UnresolvedItem, UnresolvedParagraph } from "@/lib/api-export";
import type { ChipTone } from "@/lib/assign-model";

/** 항목이 묶음 줄에 붙이는 칩 - 미배정 · 번호 튐은 칩이 없다(할 일은 조용히, D7) */
const ITEM_TONE: Readonly<Record<string, ChipTone>> = { partialParagraphs: "partial", changedNoSummary: "noSummary", changedNoJustification: "noJustification" };

export interface RemainingRow {
  paragraph: UnresolvedParagraph;
  /** 칩 - Tree 줄과 같은 차례(D8) */
  tones: ChipTone[];
  /** 글(Change summary · 사유)만 비었으면 "Write the texts →", 아니면 "Assign →" */
  action: "assign" | "justification";
}

export interface RemainingModel {
  rows: RemainingRow[];
  /** 서버가 문단을 잘랐다고 알린 항목(paragraphs_truncated) - 줄 끝에 알린다 */
  moreKeys: string[];
  /** 한 항목이 실은 묶음 수 가운데 가장 많은 것 - 안내 글의 "앞 n개" */
  shown: number;
}

/** 묶음 단위 항목들을 묶음 하나 = 줄 하나로 합쳐 Excel 차례로 - 한 묶음이 여러 항목에 들면 칩을 모은다. 새 판정은 없고 서버 값을 놓을 자리만 정한다 */
export function buildRemainingModel(items: readonly UnresolvedItem[]): RemainingModel {
  const byGroup = new Map<number, RemainingRow>();
  const moreKeys: string[] = [];
  let shown = 0;
  for (const item of items) {
    if (item.notice || item.paragraphs.length === 0) continue;
    if (item.paragraphs_truncated) moreKeys.push(item.key);
    shown = Math.max(shown, item.paragraphs.length);
    const tone = ITEM_TONE[item.key];
    for (const paragraph of item.paragraphs) {
      const row = byGroup.get(paragraph.paragraph_id) ?? { paragraph, tones: [], action: "assign" as const };
      if (tone !== undefined && !row.tones.includes(tone)) row.tones.push(tone);
      byGroup.set(paragraph.paragraph_id, row);
    }
  }
  const rows = [...byGroup.values()].sort((a, b) => a.paragraph.position - b.paragraph.position);
  for (const row of rows) row.action = row.tones.length > 0 && row.tones.every((tone) => tone === "noSummary" || tone === "noJustification") ? "justification" : "assign";
  return { rows, moreKeys, shown };
}

/** 줄을 두 칸으로 - 앞 칸이 올림 반(시안 그대로). 좁아도 두 칸이 앞 칸 다음 칸 차례로 읽힌다 */
export function splitInHalf<T>(rows: readonly T[]): [T[], T[]] {
  const half = Math.ceil(rows.length / 2);
  return [rows.slice(0, half), rows.slice(half)];
}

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
    open: items.filter((item) => !item.notice && item.count > 0 && item.paragraphs.length === 0),
    done: items.filter((item) => !item.notice && item.count === 0),
    notices: items.filter((item) => item.notice && item.count > 0),
  };
}

/** 같은 묶음의 윗행과 같아 흐리게 그리는 칸인가 - 서버가 보낸 shared_cols만 본다(파일에는 값이 그대로 있다) */
export function isSharedCell(row: PreviewRow, column: number): boolean {
  return row.meta?.shared_cols.includes(column) ?? false;
}

/** 칸 안 들여쓰기 단계(서버가 보낸 값 - 문단 시트의 Text 칸), 없으면 0 */
export function readCellIndent(row: PreviewRow, column: number): number {
  return row.indents?.[String(column)] ?? 0;
}

/** 서식 있는 칸의 조각(서버가 계산 - Change summary) - 없거나 빈 조각이면 null(칸 글을 그대로 그린다). 칸 자리는 JSON 열쇠라 글이다 */
export function readCellSegments(row: PreviewRow, column: number): readonly ChangeSegment[] | null {
  const segments = row.segments?.[String(column)];
  return segments === undefined || segments.length === 0 ? null : segments;
}

/** 묶음의 첫 행인가 - 위 테두리를 굵게 긋는다. 화면 정보가 없는 시트(Documents · Info)의 행과 To-be에만 있는 행은 늘 따로 선 행이다 */
export function isGroupStart(rows: readonly PreviewRow[], index: number): boolean {
  const paragraphId = rows[index]?.meta?.paragraph_id;
  return paragraphId == null || index === 0 || rows[index - 1]?.meta?.paragraph_id !== paragraphId;
}

/** 열 비율을 표 폭의 %로 - 합은 100 */
export function toColumnPercents(ratios: readonly number[]): number[] {
  const total = ratios.reduce((sum, ratio) => sum + ratio, 0);
  if (total <= 0) return ratios.map(() => 100 / ratios.length);
  return ratios.map((ratio) => Math.round((ratio / total) * 100_000) / 1000);
}

/** 문서 번호 칸(SOP No. · Doc No.)의 열 열쇠 - 이 칸은 줄을 바꾸지 않고 말줄임 + 툴팁(가독성 검토 Q8, 사용자 결정 2026-12-11) */
export const ID_COLUMN_KEYS: ReadonlySet<string> = new Set(["sop_no", "doc_no"]);

/** 열마다 col 폭 - 최소 폭(minPx, 열 열쇠마다)을 받은 칸이 없으면 비율 그대로 %, 있으면 그 칸은 max(최소 px, 제 몫)이고 나머지 칸이 남은 폭을 비율대로 나눈다.
 * 폭의 바탕은 CSS 변수 --sv-w(styles/sheet.css: 틀 폭 100cqw, 넓은 시트는 1000px 이상) - 합이 늘 --sv-w라 표가 넘치지 않는다 */
export function buildColumnWidths(ratios: readonly number[], keys: readonly string[] | null, minPx: Readonly<Record<string, number>>): string[] {
  const percents = toColumnPercents(ratios);
  const mins = percents.map((_, index) => (keys === null ? undefined : minPx[keys[index] ?? ""]));
  if (mins.every((min) => min === undefined)) return percents.map((percent) => `${percent}%`);
  const share = (index: number) => `max(${mins[index]}px, var(--sv-w) * ${percents[index] / 100})`;
  const fixed = percents.flatMap((_, index) => (mins[index] === undefined ? [] : [share(index)]));
  const restPercent = percents.reduce((sum, percent, index) => (mins[index] === undefined ? sum + percent : sum), 0);
  return percents.map((percent, index) =>
    mins[index] !== undefined ? share(index) : `calc((var(--sv-w) - ${fixed.join(" - ")}) * ${restPercent > 0 ? percent / restPercent : 0})`,
  );
}

/** 열마다 그 열을 덮는 띠의 색 갈래 - 띠가 없는 열은 null */
export function listBandTones(bands: readonly PreviewBand[], columnCount: number): (PreviewBand["tone"] | null)[] {
  const tones: (PreviewBand["tone"] | null)[] = [];
  for (const band of bands) for (let step = 0; step < band.span; step += 1) tones.push(band.tone);
  return Array.from({ length: columnCount }, (_, index) => tones[index] ?? null);
}
