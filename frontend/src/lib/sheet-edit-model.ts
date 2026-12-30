// 결과 표에서 바로 쓰기의 순수 셈(사용자 결정 2026-12-29) - 쓴 글을 저장이 끝나기 전에 표에 겹쳐 보이기, 다음에 갈 칸(바로 아래 · 빈 칸), 자리 수, "빈 칸만" 거르기.
// 어느 칸이 비어 써야 하는지는 서버가 정한다(meta.missing_cols) - 여기는 그 칸들 사이의 차례와 보이기만이다. 화면은 components/export/use-sheet-writer.tsx.
import type { PickField } from "./api-assign";
import type { PreviewRow, PreviewSheet } from "./api-export";

/** 표의 칸 하나 - row는 행 열쇠(listRowKeys), column은 cells 자리 */
export interface CellRef {
  row: string;
  column: number;
}

/** 이 행의 글을 쓸 카드 전부 - 한 행에 To-be가 여럿 모였으면 여럿, 고칠 수 없는 행은 빈 목록 */
export function listRowCards(row: PreviewRow): readonly number[] {
  const cardId = row.meta?.card_id ?? null;
  return cardId === null ? [] : (row.meta?.card_ids ?? [cardId]);
}

/** 저장은 카드에 한다 - 한 카드가 두 행으로 갈려도(사이에 다른 곳으로 보낸 줄) 글은 하나다. 카드 묶음이 같은 행끼리 같은 열쇠다 */
export function getTextKey(row: PreviewRow, column: number): string {
  return `${listRowCards(row).join("+")}:${column}`;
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

/** 쓴 글을 겹친 표 - 글을 쓴 칸은 더 비어 있지 않고, 색 있는 비교 글은 평문이 되고, To-be마다 달랐던 글은 하나가 된다 */
export function applyTexts(sheet: PreviewSheet, texts: ReadonlyMap<string, string>): PreviewSheet {
  if (texts.size === 0) return sheet;
  const rows = sheet.rows.map((row) => {
    const { meta } = row;
    if (meta === null || listRowCards(row).length === 0) return row;
    const written = (meta.edit_cols ?? []).filter((column) => texts.has(getTextKey(row, column)));
    if (written.length === 0) return row;
    const read = (column: number) => texts.get(getTextKey(row, column)) ?? "";
    const isFilled = (column: number) => written.includes(column) && read(column) !== "";
    const dropWritten = <T,>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).filter(([column]) => !written.includes(Number(column))));
    return {
      ...row,
      cells: row.cells.map((text, column) => (written.includes(column) ? read(column) : text)),
      segments: dropWritten(row.segments ?? {}),
      meta: { ...meta, places: meta.places?.map((place) => ({ ...place, texts: dropWritten(place.texts), segments: dropWritten(place.segments ?? {}) })), missing_cols: meta.missing_cols?.filter((column) => !isFilled(column)), mixed_cols: meta.mixed_cols?.filter((column) => !written.includes(column)), fill_cols: meta.fill_cols?.filter((column) => !isFilled(column)) },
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

/** 표에서 바로 쓰지 않고 창에서 고치는 칸 - 색 있는 비교 글, Excel 한계에서 잘린 글, 나뉜 칸(isSplitCell) */
export function isPartialCell(row: PreviewRow, column: number): boolean {
  return row.segments?.[column] !== undefined || row.over_limit?.includes(column) === true || isSplitCell(row, column);
}

/** To-be마다 글이 달라 나뉜 칸(서버 판정 mixed_cols) - 여기서 쓰면 글 하나가 모두를 덮고, 칸의 글에는 Excel의 To-be 이름이 붙어 있다 */
export function isSplitCell(row: PreviewRow, column: number): boolean {
  return row.meta?.mixed_cols?.includes(column) === true;
}

/** 바로 아래 행의 같은 칸 - 글이 있어도 간다(사용자 결정 2026-12-30). 여기서 쓸 수 없는 행과 창에서만 고치는 칸, 같은 글이 이어지는 행(한 카드가 갈린 두 행)은 지나간다. 없으면 null */
export function findCellBelow(sheet: PreviewSheet, from: CellRef): CellRef | null {
  const keys = listRowKeys(sheet.rows);
  const at = keys.indexOf(from.row);
  if (at < 0) return null;
  const own = getTextKey(sheet.rows[at], from.column);
  const next = sheet.rows.findIndex((row, index) => index > at && row.meta?.edit_cols?.includes(from.column) === true && !isPartialCell(row, from.column) && getTextKey(row, from.column) !== own);
  const key = keys[next] ?? null;
  return key === null ? null : { row: key, column: from.column };
}

/** 그 글의 첫 빈 칸 - 카드의 "여기서 쓰기"가 연다 */
export function findFirstMissing(sheet: PreviewSheet, field: PickField): CellRef | null {
  const first = listMissing(sheet).find((cell) => readTextField(sheet, cell.column) === field);
  return first === undefined ? null : { row: first.row, column: first.column };
}

/** 옆 글 칸 - Tab · Shift+Tab. 고칠 수 없으면 null */
export function findSideCell(sheet: PreviewSheet, cell: CellRef, isBack: boolean): CellRef | null {
  const cols = findRow(sheet, cell.row)?.meta?.edit_cols ?? [];
  const column = isBack ? cols.findLast((item) => item < cell.column) : cols.find((item) => item > cell.column);
  return column === undefined ? null : { row: cell.row, column };
}
