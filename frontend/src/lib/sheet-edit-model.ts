// 결과 표에서 바로 쓰기의 순수 셈(사용자 결정 2026-12-29) - 쓴 글을 저장이 끝나기 전에 표에 겹쳐 보이기, 다음에 갈 칸(바로 아래 · 빈 칸), 자리 수, "빈 칸만" 거르기.
// 어느 칸이 비어 써야 하는지는 서버가 정한다(meta.missing_cols) - 여기는 그 칸들 사이의 차례와 보이기만이다. 화면은 components/export/use-sheet-writer.tsx.
import type { PickField } from "./api-assign";
import type { PreviewRow, PreviewSheet, RowPlace } from "./api-export";

/** 표의 칸 하나 - row는 행 열쇠(listRowKeys), column은 cells 자리 */
export interface CellRef {
  row: string;
  column: number;
  /** 나뉜 칸의 한 줄 - 그 줄의 To-be 카드. 여기서 쓰면 그 To-be의 글만 바뀐다. 없으면 칸 하나가 행의 모든 To-be다 */
  card?: number;
}

/** 나뉜 행의 줄 모양 - 쓰는 사이 글이 같아져 서버가 합쳐 보내도 쓰던 줄을 그대로 그리게 남겨 둔다 */
export type RowShape = Required<Pick<NonNullable<PreviewRow["meta"]>, "groups" | "places">>;
export type RowShapes = ReadonlyMap<string, RowShape>;

const NO_SHAPES: RowShapes = new Map();

/** 이 행의 글을 쓸 카드 전부 - 한 행에 To-be가 여럿 모였으면 여럿, 고칠 수 없는 행은 빈 목록 */
export function listRowCards(row: PreviewRow): readonly number[] {
  const cardId = row.meta?.card_id ?? null;
  return cardId === null ? [] : (row.meta?.card_ids ?? [cardId]);
}

/** 저장은 카드에 한다 - 한 카드가 두 행으로 갈려도(사이에 다른 곳으로 보낸 줄) 글은 하나다. 카드 묶음이 같은 행끼리 같은 열쇠다. card는 나뉜 칸의 한 줄 */
export function getTextKey(row: PreviewRow, column: number, card?: number): string {
  return `${card ?? getShapeKey(row)}:${column}`;
}

export function getShapeKey(row: PreviewRow): string {
  return listRowCards(row).join("+");
}

/** 이 칸(나뉜 칸이면 그 줄)에 쓸 카드들 */
export function listCellCards(row: PreviewRow, cell: Pick<CellRef, "card">): readonly number[] {
  return cell.card === undefined ? listRowCards(row) : [cell.card];
}

/** 나뉜 칸에서 그 To-be의 글 - 나뉘지 않았거나 그 To-be가 없으면 undefined */
function findPlace(row: PreviewRow, column: number, card: number | undefined): RowPlace | undefined {
  return card === undefined || !isSplitCell(row, column) ? undefined : row.meta?.places?.find((place) => place.card_id === card);
}

/** 지금 표에 보이는 이 칸의 글 */
export function readCellText(row: PreviewRow, cell: Pick<CellRef, "column" | "card">): string {
  return findPlace(row, cell.column, cell.card)?.texts[cell.column] ?? (isSplitCell(row, cell.column) && cell.card !== undefined ? "" : (row.cells[cell.column] ?? ""));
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

/** 그 칸을 줄마다 나눈 행 - places는 줄마다의 글. 글이 모두 같으면 합친다 */
function splitColumn(row: PreviewRow, column: number, shape: RowShape, places: readonly RowPlace[], isHeld = false): PreviewRow {
  if (row.meta === null) return row;
  const texts = places.map((place) => (place.texts[column] ?? "").trim());
  const isMixed = isHeld || new Set(texts).size > 1;
  const others = row.meta.mixed_cols?.filter((item) => item !== column) ?? [];
  const isBlank = texts.every((text) => text === "");
  return {
    ...row,
    cells: isMixed && !isHeld ? row.cells : row.cells.map((text, at) => (at === column ? texts[0] : text)),
    segments: isMixed && !isHeld ? row.segments : dropColumn(row.segments, column),
    meta: {
      ...row.meta,
      groups: shape.groups,
      places: [...places],
      mixed_cols: isMixed ? [...others, column].sort((a, b) => a - b) : others,
      missing_cols: isBlank ? row.meta.missing_cols : row.meta.missing_cols?.filter((item) => item !== column),
      fill_cols: isBlank ? row.meta.fill_cols : row.meta.fill_cols?.filter((item) => item !== column),
    },
  };
}

const dropColumn = <T,>(values: Record<string, T> | undefined, column: number): Record<string, T> => Object.fromEntries(Object.entries(values ?? {}).filter(([key]) => Number(key) !== column));

/** 서버가 합쳐 보낸 행이면 앞서 본 줄 모양을 쓴다 - 없으면 나눌 수 없다 */
function readShape(row: PreviewRow, shapes: RowShapes): RowShape | null {
  const { groups, places } = row.meta ?? {};
  return groups !== undefined && places !== undefined ? { groups, places } : (shapes.get(getShapeKey(row)) ?? null);
}

/** 그 칸의 줄마다의 글 - 나뉘지 않은 칸이면 모두 칸의 글이다 */
function listColumnPlaces(row: PreviewRow, column: number, shape: RowShape): RowPlace[] {
  const own = new Map(row.meta?.places?.map((place) => [place.card_id, place]));
  return shape.places.map((place) => {
    const now = own.get(place.card_id) ?? { card_id: place.card_id, texts: {} };
    return isSplitCell(row, column) ? now : { ...now, texts: { ...now.texts, [column]: row.cells[column] ?? "" } };
  });
}

/** 줄마다 쓴 글을 겹친다 - 그 To-be의 글만 바뀐다 */
function applyPlaceTexts(row: PreviewRow, texts: ReadonlyMap<string, string>, shapes: RowShapes): PreviewRow {
  const cards = listRowCards(row);
  if (cards.length < 2) return row;
  return (row.meta?.edit_cols ?? []).reduce((now, column) => {
    const shape = cards.some((card) => texts.has(getTextKey(now, column, card))) ? readShape(now, shapes) : null;
    if (shape === null) return now;
    const places = listColumnPlaces(now, column, shape).map((place) => {
      const text = place.card_id === null ? undefined : texts.get(getTextKey(now, column, place.card_id));
      return text === undefined ? place : { ...place, texts: { ...place.texts, [column]: text }, segments: dropColumn(place.segments, column) };
    });
    return splitColumn(now, column, shape, places);
  }, row);
}

/** 줄 하나를 쓰는 동안 그 칸을 나눈 채로 둔다 - 글이 모두 같아져도 떠난 뒤에 합친다(사용자 결정 2026-12-31) */
export function holdSplit(sheet: PreviewSheet, cell: CellRef | null, shapes: RowShapes): PreviewSheet {
  if (cell?.card === undefined) return sheet;
  const at = listRowKeys(sheet.rows).indexOf(cell.row);
  const row = sheet.rows[at];
  if (row === undefined || isSplitCell(row, cell.column) || !listRowCards(row).includes(cell.card)) return sheet;
  const shape = readShape(row, shapes);
  if (shape === null) return sheet;
  const held = splitColumn(row, cell.column, shape, listColumnPlaces(row, cell.column, shape), true);
  return { ...sheet, rows: sheet.rows.map((item, index) => (index === at ? held : item)) };
}

/** 쓴 글을 겹친 표 - 글을 쓴 칸은 더 비어 있지 않고, 색 있는 비교 글은 평문이 된다. 모두에 쓴 글은 칸 하나가 되고, 줄에 쓴 글은 그 줄만 바꾼다 */
export function applyTexts(sheet: PreviewSheet, texts: ReadonlyMap<string, string>, shapes: RowShapes = NO_SHAPES): PreviewSheet {
  if (texts.size === 0) return sheet;
  const rows = sheet.rows.map((row) => {
    const { meta } = row;
    if (meta === null || listRowCards(row).length === 0) return row;
    const written = (meta.edit_cols ?? []).filter((column) => texts.has(getTextKey(row, column)));
    if (written.length === 0) return applyPlaceTexts(row, texts, shapes);
    const read = (column: number) => texts.get(getTextKey(row, column)) ?? "";
    const isFilled = (column: number) => written.includes(column) && read(column) !== "";
    const dropWritten = <T,>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).filter(([column]) => !written.includes(Number(column))));
    const whole = {
      ...row,
      cells: row.cells.map((text, column) => (written.includes(column) ? read(column) : text)),
      segments: dropWritten(row.segments ?? {}),
      meta: { ...meta, places: meta.places?.map((place) => ({ ...place, texts: dropWritten(place.texts), segments: dropWritten(place.segments ?? {}) })), missing_cols: meta.missing_cols?.filter((column) => !isFilled(column)), mixed_cols: meta.mixed_cols?.filter((column) => !written.includes(column)), fill_cols: meta.fill_cols?.filter((column) => !isFilled(column)) },
    };
    return applyPlaceTexts(whole, texts, shapes);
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

/** 표에서 바로 쓰지 않고 창에서 고치는 칸 - 색 있는 비교 글, Excel 한계에서 잘린 글. 나뉜 칸은 줄(card)마다 본다 - 줄을 정하지 않으면 글 하나가 모두를 덮으니 창이다 */
export function isPartialCell(row: PreviewRow, column: number, card?: number): boolean {
  if (row.over_limit?.includes(column) === true) return true;
  if (!isSplitCell(row, column)) return row.segments?.[column] !== undefined;
  const place = findPlace(row, column, card);
  return place === undefined || place.segments?.[column] !== undefined;
}

/** To-be마다 글이 달라 나뉜 칸(서버 판정 mixed_cols) - 칸의 글에는 Excel의 To-be 이름이 붙어 있어, 줄마다의 글(places)을 읽고 쓴다 */
export function isSplitCell(row: PreviewRow, column: number): boolean {
  return row.meta?.mixed_cols?.includes(column) === true;
}

/** 그 행에서 이 칸으로 들어갈 자리 - 나뉜 칸이면 표에서 바로 쓸 수 있는 첫 줄(after가 있으면 그 줄 다음). 없으면 null */
function findSpot(row: PreviewRow, key: string | null, column: number, after?: number): CellRef | null {
  if (key === null || row.meta?.edit_cols?.includes(column) !== true) return null;
  if (!isSplitCell(row, column)) return after !== undefined || isPartialCell(row, column) ? null : { row: key, column };
  const cards = row.meta.places?.flatMap((place) => place.card_id ?? []) ?? [];
  const card = cards.slice(after === undefined ? 0 : cards.indexOf(after) + 1).find((item) => !isPartialCell(row, column, item));
  return card === undefined ? null : { row: key, column, card };
}

/** 바로 아래의 같은 칸 - 나뉜 칸은 줄마다 들르고, 글이 있어도 간다(사용자 결정 2026-12-30 · 12-31). 여기서 쓸 수 없는 행과 창에서만 고치는 칸, 같은 글이 이어지는 행(한 카드가 갈린 두 행)은 지나간다. 없으면 null */
export function findCellBelow(sheet: PreviewSheet, from: CellRef): CellRef | null {
  const keys = listRowKeys(sheet.rows);
  const at = keys.indexOf(from.row);
  if (at < 0) return null;
  const line = from.card === undefined ? null : findSpot(sheet.rows[at], from.row, from.column, from.card);
  if (line !== null) return line;
  const own = getTextKey(sheet.rows[at], from.column);
  for (let index = at + 1; index < sheet.rows.length; index += 1) {
    const spot = getTextKey(sheet.rows[index], from.column) === own ? null : findSpot(sheet.rows[index], keys[index], from.column);
    if (spot !== null) return spot;
  }
  return null;
}

/** 그 글의 첫 빈 칸 - 카드의 "여기서 쓰기"가 연다 */
export function findFirstMissing(sheet: PreviewSheet, field: PickField): CellRef | null {
  const first = listMissing(sheet).find((cell) => readTextField(sheet, cell.column) === field);
  return first === undefined ? null : { row: first.row, column: first.column };
}

/** 옆 글 칸 - Tab · Shift+Tab. 나뉜 칸이면 같은 To-be의 줄(칸 하나에서 가면 첫 줄)로. 고칠 수 없으면 null */
export function findSideCell(sheet: PreviewSheet, cell: CellRef, isBack: boolean): CellRef | null {
  const row = findRow(sheet, cell.row);
  const cols = row?.meta?.edit_cols ?? [];
  const column = isBack ? cols.findLast((item) => item < cell.column) : cols.find((item) => item > cell.column);
  if (row === null || column === undefined) return null;
  if (!isSplitCell(row, column)) return { row: cell.row, column };
  const cards = row.meta?.places?.flatMap((place) => place.card_id ?? []) ?? [];
  const card = cell.card !== undefined && cards.includes(cell.card) ? cell.card : cards[0];
  return card === undefined ? null : { row: cell.row, column, card };
}
