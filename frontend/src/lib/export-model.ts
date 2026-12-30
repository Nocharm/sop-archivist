// 내보내기 화면의 셈 - 남은 일 목록 나누기(할 일 · ✓로 접을 것 · 알림), 흐린 칸, 묶음 첫 행, 열 비율 · 띠.
// 값은 서버가 지어 보낸 것을 그대로 읽는다(남은 일 수 · 흐린 칸 · 주소) - 여기서는 그리는 자리만 정한다.
// 열 비율 · 띠는 옛 시트 보기 모델(v1-final lib/sheet-view-model.ts)에서 옮겼다.

import type { ChangeSegment, ExportFileBasis, PreviewBand, PreviewRow, TargetDoc, TargetGroup, UnresolvedItem, UnresolvedParagraph } from "@/lib/api-export";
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

/** To-be 세 칸의 열 열쇠 - 묶음(meta.groups)으로 그린다 */
export const TARGET_COLUMN_KEYS: ReadonlySet<string> = new Set(["doc_no", "title", "to_step_no"]);

/** 문단 시트의 열 열쇠(lib/bottom-sheet-model.ts shapeParagraphSheet가 단다) */
export const PARAGRAPH_COLUMN_KEYS = ["paragraph", "section", "line_text", "lang"] as const;

/** 표의 한 행 안에서 To-be 문서 하나가 차지하는 줄 - 글 칸이 나뉜 행은 To-be 한 곳이 한 줄이다 */
export interface TargetLine {
  /** 자리를 모르는 곳(읽지 않은 문서)은 null */
  doc: TargetDoc | null;
  /** 문서 번호 · 제목 칸이 덮는 줄 수 - 바로 윗줄과 같은 문서면 0(윗줄의 칸이 덮는다) */
  docSpan: number;
  group: TargetGroup;
  /** 묶음의 첫 문서 - Step No.는 이 줄에만 그린다(덮는 칸으로 두면 브라우저가 남는 높이를 그 줄에 주어 문서들이 벌어진다) */
  isHead: boolean;
}

/** 행을 To-be 문서마다 한 줄로 - 문서 번호와 제목이 나란하고 세 칸의 묶음 높이가 같다. 묶음이 없는 행은 빈 목록 */
export function listTargetLines(row: PreviewRow): TargetLine[] {
  const lines = (row.meta?.groups ?? []).flatMap((group) => (group.docs.length === 0 ? [null] : group.docs).map((doc, at) => ({ doc, group, isHead: at === 0 })));
  const isSameDoc = (at: number) => at > 0 && at < lines.length && lines[at].doc !== null && lines[at].doc?.document_id === lines[at - 1].doc?.document_id;
  return lines.map((line, at) => {
    let docSpan = isSameDoc(at) ? 0 : 1;
    while (docSpan > 0 && isSameDoc(at + docSpan)) docSpan += 1;
    return { ...line, docSpan };
  });
}

/** 나뉜 칸에서 그 줄의 To-be가 쓴 글 - 나뉘지 않은 칸은 null(칸 하나가 줄을 모두 덮는다) */
export function readPlaceText(row: PreviewRow, column: number, line: number): { cardId: number | null; text: string; segments: readonly ChangeSegment[] | null } | null {
  const place = row.meta?.mixed_cols?.includes(column) === true ? row.meta.places?.[line] : undefined;
  return place === undefined ? null : { cardId: place.card_id, text: place.texts[column] ?? "", segments: place.segments?.[column] ?? null };
}

/** 숨긴 열만큼 좁힌 띠 */
export function hideBandColumns(bands: readonly PreviewBand[], hidden: ReadonlySet<number>): PreviewBand[] {
  let at = 0;
  return bands.flatMap((band) => {
    const from = at;
    at += band.span;
    const span = band.span - [...hidden].filter((column) => column >= from && column < from + band.span).length;
    return span > 0 ? [{ ...band, span }] : [];
  });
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

/** 받은 파일이 보이는 표보다 새것인가 - 행 묶기는 revision을 올리지 않아 둘 다 본다. 머리가 없는 응답(null)이면 견주지 않는다 */
export function isTableBehind(shown: ExportFileBasis, file: ExportFileBasis | null): boolean {
  return file !== null && (file.revision > shown.revision || file.row_layout !== shown.row_layout);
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

export interface ReadableColumns {
  /** col 폭 - 늘지도 줄지도 않는 칸은 px, 늘어나는 칸은 읽을 폭의 합을 넘는 폭을 똑같이 나눠 더하고, 줄어드는 칸은 모자란 폭만큼 뺀다 */
  widths: string[];
  /** 칸마다 가장 좁은 폭의 합(px) - 창이 이보다 좁으면 표가 이 폭이 되어 가로로 굴린다 */
  total: number;
}

/** 칸마다 읽을 폭(px)을 지키는 열 폭(사용자 요청 2026-12-12 H1) - 남는 폭은 growKeys 칸(Change summary · Justification)만 나눠 받는다.
 * 창이 읽을 폭의 합보다 좁으면 shrinkSteps의 차례대로 그 칸들을 적힌 최소 폭까지 줄이고(사용자 결정 2026-12-30), 앞 단계로 다 메우면 뒤의 칸은 그대로다. 한 단계 안에서는 줄 수 있는 만큼에 비례해 나눈다.
 * 열 열쇠가 없거나 읽을 폭이 없는 열이 하나라도 있으면 null(그 시트는 폭에 맞춘 비율 그대로). 폭의 바탕은 --sv-w = max(틀 폭, total) */
export function buildReadableColumns(keys: readonly string[] | null, readablePx: Readonly<Record<string, number>>, growKeys: readonly string[], shrinkSteps: readonly Readonly<Record<string, number>>[] = []): ReadableColumns | null {
  if (keys === null || keys.length === 0 || keys.some((key) => readablePx[key] === undefined)) return null;
  const full = keys.reduce((sum, key) => sum + readablePx[key], 0);
  const cuts = new Map<string, string>();
  let total = full;
  for (const step of shrinkSteps) {
    const shrinking = keys.filter((key) => step[key] !== undefined);
    const room = shrinking.reduce((sum, key) => sum + readablePx[key] - step[key], 0);
    for (const key of shrinking) cuts.set(key, ` - clamp(0px, ${total}px - var(--sv-w), ${room}px) * ${readablePx[key] - step[key]} / ${room}`);
    total -= room;
  }
  const growCount = keys.filter((key) => growKeys.includes(key)).length;
  const spare = total === full ? `(var(--sv-w) - ${full}px)` : `max(0px, var(--sv-w) - ${full}px)`; // 줄어드는 칸이 없으면 --sv-w가 늘 그 합 이상이다
  const widths = keys.map((key) => {
    const grown = growKeys.includes(key) ? ` + ${spare} / ${growCount}` : "";
    const cut = cuts.get(key) ?? "";
    return grown === "" && cut === "" ? `${readablePx[key]}px` : `calc(${readablePx[key]}px${grown}${cut})`;
  });
  return { widths, total };
}

/** 끌어 옮겨도 붙어 있는 앞 칸들의 왼쪽 자리(px, H1) - keys가 frozenKeys로 그대로 시작하는 만큼만(읽을 폭 배치에서만 부른다) */
export function listFrozenOffsets(keys: readonly string[] | null, readablePx: Readonly<Record<string, number>>, frozenKeys: readonly string[]): number[] {
  const offsets: number[] = [];
  let left = 0;
  for (let index = 0; index < frozenKeys.length && keys?.[index] === frozenKeys[index]; index += 1) {
    offsets.push(left);
    left += readablePx[frozenKeys[index]] ?? 0;
  }
  return offsets;
}

export interface BandCell extends PreviewBand {
  /** 붙어 있는 앞 칸 위의 띠 - 같이 붙는다 */
  isFrozen: boolean;
}

/** 붙는 앞 칸(count개) 위에서 첫 띠를 둘로 가른다 - 라벨은 붙는 쪽에만(옮겨도 As-is가 보인다), 나머지는 같은 색 빈 띠 */
export function splitBandsAt(bands: readonly PreviewBand[], count: number): BandCell[] {
  const cells = bands.map((band) => ({ ...band, isFrozen: false }));
  const first = cells[0];
  if (first === undefined || count <= 0 || first.span < count) return cells;
  if (first.span === count) return [{ ...first, isFrozen: true }, ...cells.slice(1)];
  return [{ ...first, span: count, isFrozen: true }, { ...first, span: first.span - count, label: "" }, ...cells.slice(1)];
}

/** 열마다 그 열을 덮는 띠의 색 갈래 - 띠가 없는 열은 null */
export function listBandTones(bands: readonly PreviewBand[], columnCount: number): (PreviewBand["tone"] | null)[] {
  const tones: (PreviewBand["tone"] | null)[] = [];
  for (const band of bands) for (let step = 0; step < band.span; step += 1) tones.push(band.tone);
  return Array.from({ length: columnCount }, (_, index) => tones[index] ?? null);
}
