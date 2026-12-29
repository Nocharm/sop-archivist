// 결과 표에서 바로 쓰기의 순수 셈(사용자 결정 2026-12-29) - 쓴 글을 저장이 끝나기 전에 표에 겹쳐 보이기, 다음에 갈 빈 칸, 자리 수, "빈 칸만" 거르기.
// 어느 칸이 비어 써야 하는지는 서버가 정한다(meta.missing_cols) - 여기는 그 칸들 사이의 차례와 보이기만이다. 화면은 components/export/use-sheet-writer.tsx.
import type { PickField } from "./api-assign";
import type { PreviewRow, PreviewSheet } from "./api-export";

/** 표의 칸 하나 - row는 행 열쇠(listRowKeys), column은 cells 자리 */
export interface CellRef {
  row: string;
  column: number;
}

/** 저장은 카드에 한다 - 한 카드가 두 행으로 갈려도(사이에 다른 곳으로 보낸 줄) 글은 하나다 */
export function getTextKey(cardId: number, column: number): string {
  return `${cardId}:${column}`;
}

/** 행 열쇠 - 카드 id와 그 카드의 몇 번째 행인가. 거르거나 다시 받아 차례가 바뀌어도 쓰던 칸이 그대로 남는다. 고칠 수 없는 행은 null */
export function listRowKeys(rows: readonly PreviewRow[]): (string | null)[] {
  const seen = new Map<number, number>();
  return rows.map((row) => {
    const cardId = row.meta?.card_id ?? null;
    if (cardId === null) return null;
    const nth = seen.get(cardId) ?? 0;
    seen.set(cardId, nth + 1);
    return `${cardId}#${nth}`;
  });
}

export function findRow(sheet: PreviewSheet, key: string): PreviewRow | null {
  return sheet.rows[listRowKeys(sheet.rows).indexOf(key)] ?? null;
}

/** 이 칸이 두 글 가운데 무엇인가 - 아니면 null */
export function readTextField(sheet: PreviewSheet, column: number): PickField | null {
  const key = sheet.column_keys?.[column];
  return key === "change" ? "change_summary" : key === "justification" ? "justification" : null;
}

/** 쓴 글을 겹친 표 - 글을 쓴 칸은 더 비어 있지 않고, 색 있는 비교 글은 평문이 된다 */
export function applyTexts(sheet: PreviewSheet, texts: ReadonlyMap<string, string>): PreviewSheet {
  if (texts.size === 0) return sheet;
  const rows = sheet.rows.map((row) => {
    const { meta } = row;
    const cardId = meta?.card_id ?? null;
    if (meta === null || cardId === null) return row;
    const written = (meta.edit_cols ?? []).filter((column) => texts.has(getTextKey(cardId, column)));
    if (written.length === 0) return row;
    const read = (column: number) => texts.get(getTextKey(cardId, column)) ?? "";
    const isFilled = (column: number) => written.includes(column) && read(column) !== "";
    return {
      ...row,
      cells: row.cells.map((text, column) => (written.includes(column) ? read(column) : text)),
      segments: Object.fromEntries(Object.entries(row.segments ?? {}).filter(([column]) => !written.includes(Number(column)))),
      meta: { ...meta, missing_cols: meta.missing_cols?.filter((column) => !isFilled(column)), fill_cols: meta.fill_cols?.filter((column) => !isFilled(column)) },
    };
  });
  return { ...sheet, rows };
}

/** 쓸 칸이 빈 행만 - 방금 쓴 카드(kept)는 눈앞에서 사라지지 않게 남긴다. 윗행이 빠진 행은 병합된 듯 흐리지 않는다 */
export function filterMissingRows(sheet: PreviewSheet, kept: ReadonlySet<number>): PreviewSheet {
  let isAboveKept = false;
  const rows = sheet.rows.flatMap((row) => {
    const { meta } = row;
    const isKept = meta !== null && ((meta.missing_cols?.length ?? 0) > 0 || kept.has(meta.card_id ?? -1));
    const isJoined = isAboveKept;
    isAboveKept = isKept;
    if (!isKept) return [];
    return [isJoined ? row : { ...row, meta: { ...meta, shared_cols: [] } }];
  });
  return { ...sheet, rows, total: rows.length };
}

/** 빈 칸 차례 - 한 칸을 위에서 아래로 다 지난 뒤 다음 칸(사용자 결정 2026-12-29) */
function listMissing(sheet: PreviewSheet): (CellRef & { at: number; cardId: number })[] {
  const keys = listRowKeys(sheet.rows);
  const cells = sheet.rows.flatMap((row, at) => (row.meta?.missing_cols ?? []).map((column) => ({ row: keys[at] ?? "", column, at, cardId: row.meta?.card_id ?? -1 })));
  return cells.sort((a, b) => a.column - b.column || a.at - b.at);
}

export function countMissing(sheet: PreviewSheet): number {
  return listMissing(sheet).length;
}

/** 이 칸 다음의 빈 칸 - 없으면 null. 방금 쓴 카드의 같은 칸은 건너뛴다(두 행으로 갈린 카드) */
export function findNextMissing(sheet: PreviewSheet, from: CellRef): CellRef | null {
  const at = listRowKeys(sheet.rows).indexOf(from.row);
  const cardId = sheet.rows[at]?.meta?.card_id;
  const next = listMissing(sheet).find((cell) => (cell.column > from.column || (cell.column === from.column && cell.at > at)) && !(cell.cardId === cardId && cell.column === from.column));
  return next === undefined ? null : { row: next.row, column: next.column };
}

/** 그 글의 첫 빈 칸 - 카드의 "여기서 쓰기"가 연다 */
export function findFirstMissing(sheet: PreviewSheet, field: PickField): CellRef | null {
  const first = listMissing(sheet).find((cell) => readTextField(sheet, cell.column) === field);
  return first === undefined ? null : { row: first.row, column: first.column };
}

/** 써야 하는 칸 가운데 자리 "3 / 10" - 이 화면에서 채운 칸(filled)도 세어 쓰는 동안 전체 수가 줄지 않는다. 써야 하는 칸이 아니면 null */
export function readPlace(sheet: PreviewSheet, cell: CellRef, filled: ReadonlySet<string>): { n: number; total: number } | null {
  const keys = listRowKeys(sheet.rows);
  const own = keys.filter((_, at) => {
    const meta = sheet.rows[at].meta;
    return meta?.missing_cols?.includes(cell.column) === true || filled.has(getTextKey(meta?.card_id ?? -1, cell.column));
  });
  const at = own.indexOf(cell.row);
  return at < 0 ? null : { n: at + 1, total: own.length };
}

/** 옆 글 칸 - Tab · Shift+Tab. 고칠 수 없으면 null */
export function findSideCell(sheet: PreviewSheet, cell: CellRef, isBack: boolean): CellRef | null {
  const cols = findRow(sheet, cell.row)?.meta?.edit_cols ?? [];
  const column = isBack ? cols.findLast((item) => item < cell.column) : cols.find((item) => item > cell.column);
  return column === undefined ? null : { row: cell.row, column };
}
