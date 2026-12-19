// 긴 Tree의 그릴 줄 고르기 - 줄 차례의 구간([start, end)) 몇 개만 그리고 그 사이는 높이만 잡은 빈 칸으로 둔다(검토 R5 "섬 + 빈 칸").
// 전에는 처음부터 그 줄까지 전부 그려(lib/use-progressive-list.ts minVisible) 먼 줄 하나를 부르면 수천 줄이 한 번에 붙었고, 붙은 줄은 줄지 않았다.
// 여기는 구간 셈만 한다(DOM 없음) - 언제 넓히고 걷는지는 lib/use-row-window.ts가 화면을 재서 정한다.

/** 그릴 줄 구간 [start, end) - 줄 차례(Tree가 그리는 items의 자리) */
export type RowRange = readonly [start: number, end: number];

export const WINDOW_PAGE = 120; // 한 번에 붙이는 줄 수 - 처음 그리는 줄 수이기도 하다. 줄이면 굴릴 때 더 자주 붙고, 늘리면 한 번 붙일 때 더 멈춘다
export const WINDOW_CAP = 600; // 그려 두는 줄 수의 위 끝 - 넘으면 화면에서 먼 덩이부터 걷는다. 이보다 짧은 Tree는 전과 똑같이 붙기만 한다
const JOIN_ROWS = 40; // 붙일 때 이보다 좁은 틈은 함께 메운다 - 몇 줄짜리 빈 칸이 남지 않게

/** 그리는 줄 조각 - rows는 그 구간의 줄, space는 그리지 않은 구간(높이만) */
export type RowSegment = { kind: "rows" | "space"; start: number; end: number };

export interface RowPlan {
  segments: RowSegment[];
  /** 마지막 구간 뒤에 남은 줄의 첫 자리 - 끝 표지(더 붙이는 자리)를 둔다. 끝까지 그렸으면 null */
  tailFrom: number | null;
}

/** 걷을 수 있는 덩이 하나 - 구간을 WINDOW_PAGE 눈금으로 자른 것 */
export interface RowPiece {
  start: number;
  end: number;
}

export function countRows(ranges: readonly RowRange[]): number {
  return ranges.reduce((n, [start, end]) => n + (end - start), 0);
}

export function hasRow(ranges: readonly RowRange[], row: number): boolean {
  return ranges.some(([start, end]) => row >= start && row < end);
}

/** 차례대로 · 겹치지 않게 - total 밖은 자르고, 겹치거나 joinGap 안으로 붙은 구간은 하나로 */
export function normalizeRanges(ranges: readonly RowRange[], total: number, joinGap = 0): RowRange[] {
  const sorted = ranges
    .map(([start, end]): [number, number] => [Math.max(0, start), Math.min(total, end)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && range[0] - last[1] <= joinGap) last[1] = Math.max(last[1], range[1]);
    else out.push(range);
  }
  return out;
}

/** 들고 있는 구간은 줄 수(total)로 자르지 않는다 - 줄 수는 접고 펼 때마다 바뀌고, 자르는 것은 그릴 때(planRows)와 걷을 때(trimRows)뿐이다 */
function addRange(ranges: readonly RowRange[], range: RowRange): RowRange[] {
  return normalizeRanges([...ranges, range], Number.POSITIVE_INFINITY, JOIN_ROWS);
}

/** 처음 그리는 구간 - 앞 한 묶음 */
export const START_RANGES: readonly RowRange[] = [[0, WINDOW_PAGE]];

/**
 * 꼭 그릴 줄(고름 · 가리킨 곳 · 따라갈 보낸 곳)이 든 구간을 더한다 - 그 줄 둘레 한 묶음(위 · 아래 절반씩). 모두 이미 들어 있으면 받은 것을 그대로 돌려준다(다시 그리지 않게)
 */
export function pinRows(ranges: readonly RowRange[], pins: readonly number[], total: number, page = WINDOW_PAGE): readonly RowRange[] {
  let out = ranges;
  for (const pin of pins) {
    if (pin < 0 || pin >= total || hasRow(out, pin)) continue;
    const start = Math.max(0, pin - page / 2);
    out = addRange(out, [start, start + page]);
  }
  return out;
}

/** 빈 칸의 위 끝(from)에서 아래로 한 묶음 - 앞 구간이 아래로 자란다 */
export function growDown(ranges: readonly RowRange[], from: number, page = WINDOW_PAGE): RowRange[] {
  return addRange(ranges, [from, from + page]);
}

/** 빈 칸의 아래 끝(to)에서 위로 한 묶음 - 뒤 구간이 위로 자란다 */
export function growUp(ranges: readonly RowRange[], to: number, page = WINDOW_PAGE): RowRange[] {
  return addRange(ranges, [to - page, to]);
}

/** 빈 칸 한가운데(row)를 보고 있다 - 그 줄 조금 위부터 한 묶음. 빈 칸 [from, to) 밖으로 나가지 않는다 */
export function openAt(ranges: readonly RowRange[], row: number, from: number, to: number, page = WINDOW_PAGE): RowRange[] {
  const start = Math.min(Math.max(from, row - page / 4), Math.max(from, to - page));
  return addRange(ranges, [start, Math.min(to, start + page)]);
}

/** 구간을 page 눈금으로 자른 덩이 - 걷기는 덩이 단위로 한다(줄마다 재지 않게) */
export function listPieces(ranges: readonly RowRange[], page = WINDOW_PAGE): RowPiece[] {
  const pieces: RowPiece[] = [];
  for (const [start, end] of ranges) {
    for (let at = start; at < end; ) {
      const next = Math.min(end, (Math.floor(at / page) + 1) * page);
      pieces.push({ start: at, end: next });
      at = next;
    }
  }
  return pieces;
}

/**
 * 그린 줄이 cap을 넘으면 먼 덩이부터 걷는다 - drops는 걷어도 되는 덩이를 먼 것부터(화면 둘레 · 꼭 그릴 줄이 든 덩이는 부르는 쪽이 뺀다).
 * 걷을 것이 없으면 받은 것을 그대로
 */
export function trimRows(ranges: readonly RowRange[], drops: readonly RowPiece[], cap = WINDOW_CAP): readonly RowRange[] {
  let over = countRows(ranges) - cap;
  if (over <= 0 || drops.length === 0) return ranges;
  const cut: RowPiece[] = [];
  for (const piece of drops) {
    if (over <= 0) break;
    cut.push(piece);
    over -= piece.end - piece.start;
  }
  const kept: RowRange[] = [];
  for (const [start, end] of ranges) {
    let at = start;
    for (const piece of cut.filter((piece) => piece.start >= start && piece.end <= end).sort((a, b) => a.start - b.start)) {
      if (piece.start > at) kept.push([at, piece.start]);
      at = piece.end;
    }
    if (end > at) kept.push([at, end]);
  }
  return kept;
}

/** 그릴 차례 - 구간과 그 사이 빈 칸. 맨 앞 구간이 0에서 시작하지 않으면 빈 칸이 먼저 온다 */
export function planRows(ranges: readonly RowRange[], total: number): RowPlan {
  const segments: RowSegment[] = [];
  let at = 0;
  for (const [start, end] of normalizeRanges(ranges, total)) {
    if (start > at) segments.push({ kind: "space", start: at, end: start });
    segments.push({ kind: "rows", start, end });
    at = end;
  }
  return { segments, tailFrom: at < total ? at : null };
}
