// 벗긴 표(MD 1 F1) - 레이아웃 표의 칸 줄은 보통 문장 카드로 놓이고, 같은 표의 줄 묶음 왼쪽에 세로선 하나, 묶음 머리에 "↺ 다시 표로" 하나만 둔다.
// 칸 줄은 용지 모델(paper-model buildPaperModel)이 이미 문단처럼 펴 둔다 - 여기는 줄이 어느 벗긴 표에 드는지와 묶음 머리 자리, 다시 표로 단추를 둘 줄만 정한다.
// 표 안 표(F2): 벗긴 바깥 표의 칸 사이에 놓인 안쪽 표 줄(아직 표인 것)은 바깥 묶음에 든다. 안쪽 표도 벗기면 제 묶음 · 제 "다시 표로"다(겹마다 따로).
// 명세: 2026-11-18-1-unwrap-standardize.md F1 · F2 · F12

import type { CellPlace, TableLabel, ViewTable, ViewUnit } from "./api-sop";
import { isBandHeading, type PaperModel, type PaperRow } from "./paper-model";
import { orderUnwrappedLines } from "./unwrap-order-model";

const NO_TABLES: ReadonlyMap<number, ViewTable> = new Map();

/** 용지 줄(buildRows 뒤) → 벗긴 표 덩이 안만 사람이 바꾼 순서로(unwrap_seq, 시안 2 D2). 덩이 밖 줄 · 다른 덩이의 줄은 제자리 -
 *  J/K 순서(model.order)와 같은 규칙이다. 줄의 덩이는 model.unwrapLines(띠 표 제목 줄 · 아직 표인 안쪽 표 포함) */
export function orderUnwrappedRows(rows: readonly PaperRow[], model: Pick<PaperModel, "units" | "unwrapLines">): PaperRow[] {
  if (model.unwrapLines.size === 0) return [...rows];
  return orderUnwrappedLines(
    rows,
    (row) => (row.type === "table" ? row.item.unitId : row.unitId),
    (line) => model.unwrapLines.get(line) ?? null,
    (line) => model.units.get(line)?.unwrap_seq,
  );
}

/** 줄이 든 벗긴 표 - 줄의 첫 블록이 벗긴 표의 칸이면 그 표 id(번호 칸을 앞 조각으로 받은 줄도 첫 블록이 같은 표의 칸이다).
 *  아직 표인 줄(안쪽 표)은 바깥으로 올라가 처음 만나는 벗긴 표 - 그 칸 사이에 놓인 줄이다(F2). 아니면 null */
export function getRowUnwrapTable(row: PaperRow, unwrapped: ReadonlyMap<number, ViewTable>, tables: ReadonlyMap<number, ViewTable> = NO_TABLES): number | null {
  if (row.type === "table") {
    let parentId = row.item.table.parent_table_id;
    while (parentId !== null) {
      if (unwrapped.has(parentId)) return parentId;
      parentId = tables.get(parentId)?.parent_table_id ?? null;
    }
    return null;
  }
  const block = row.type === "piece" ? row.parts[0]?.block : row.block;
  const tableId = block?.table_id ?? null;
  return tableId !== null && unwrapped.has(tableId) ? tableId : null;
}

/** 묶음 머리를 달 줄 - 같은 벗긴 표의 줄이 이어지는 덩이마다 첫 줄 key → 표 id. 덩이가 끊겼다 다시 이어지면(벗긴 안쪽 표 뒤 등) 그 자리에도 머리가 선다 */
export function findUnwrapHeads(rows: readonly PaperRow[], unwrapped: ReadonlyMap<number, ViewTable>, tables: ReadonlyMap<number, ViewTable> = NO_TABLES): Map<string, number> {
  const heads = new Map<string, number>();
  let previous: number | null = null;
  for (const row of rows) {
    const tableId = getRowUnwrapTable(row, unwrapped, tables);
    if (tableId !== null && tableId !== previous) heads.set(row.key, tableId);
    previous = tableId;
  }
  return heads;
}

/** 고른 줄의 단위가 벗긴 표의 칸 줄이면 그 표 id - 결정 칸 다듬기의 "↺ 다시 표로"(F12 A3) */
export function getUnitUnwrapTable(units: readonly ViewUnit[], unwrapped: ReadonlyMap<number, ViewTable>): number | null {
  for (const unit of units) {
    if (unit.kind === "cell_sentence" && unit.group_unit_id === null && unit.table_id !== null && unwrapped.has(unit.table_id)) return unit.table_id;
  }
  return null;
}

/** 다시 표로 묶으면 판단이 풀릴 줄 수 - 그 벗긴 표의 줄과, 함께 표로 돌아갈 바로 안쪽 띠 표의 제목 줄(F2 · F4) 가운데 미배정이 아닌 것.
 *  0보다 크면 서버에 묻기 전에 확인창부터 연다(F12 A6, 한 번 묻는다). 서버가 같은 규칙을 다시 본다(409 confirm_required) - 화면 상태가 낡았으면 그쪽 확인창이 대신 뜬다 */
export function countDecidedLines(
  units: Iterable<ViewUnit>,
  tableId: number,
  statusOf: (unitId: number) => ViewUnit["status"] | undefined,
  tables: ReadonlyMap<number, ViewTable> = NO_TABLES,
): number {
  let count = 0;
  for (const unit of units) {
    const isOwnLine = unit.kind === "cell_sentence" && unit.group_unit_id === null && unit.table_id === tableId;
    const isInnerBand = isBandHeading(unit) && unit.table_id !== null && tables.get(unit.table_id)?.parent_table_id === tableId;
    // status null은 판단이 없는 줄(New 문서) - 확정된 줄로 세지 않는다
    const status = statusOf(unit.id) ?? unit.status;
    if ((isOwnLine || isInnerBand) && status !== null && status !== "unassigned") count += 1;
  }
  return count;
}

/** 표 벗기기 · 다시 표로의 전환이 바꾸는 곳(useUnwrapMotion scopes) - 그 표와, 함께 바뀌는 바로 안쪽 띠 표(F2 · F10).
 *  누르지 않은 안쪽 보통 표는 그대로 표라 넣지 않는다(넣으면 표 선이 걷혔다 돌아온다) */
export function listUnwrapScopes(tables: ReadonlyMap<number, ViewTable>, tableId: number): string[] {
  const bands = [...tables.values()].filter((table) => table.parent_table_id === tableId && table.is_band).map((table) => table.id);
  return [tableId, ...bands].map((id) => `t${id}`);
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** 겹침 표시 없는 이름 - 캡션 번호 이름은 서버가 읽은 문서 글(label.text) 그대로, 번호 없는 이름은 앱 라벨이라 화면 언어로(F10) */
export function formatLabelBase(label: TableLabel, t: Translate): string {
  if (label.number !== null || typeof label.unnumbered_index !== "number") return label.text;
  return t(label.kind === "figure" ? "paper.unnumberedFigure" : "paper.unnumberedTable", { n: label.unnumbered_index });
}

/** 표 · 그림 이름 - 같은 이름의 둘째부터 " (2)"(F10-R4 - 화면만, 결과물은 겹침 표시 없이) */
export function formatLabelName(label: TableLabel, t: Translate): string {
  const base = formatLabelBase(label, t);
  return label.duplicate_index >= 2 ? `${base} (${label.duplicate_index})` : base;
}

/** 표 칸 자리 이름 "Table 2 · C-3" - 표 이름(겹침 표시 포함) · 그 행 첫 칸의 글, 첫 칸이 비면 "Table 2 · Row 3"(F5-R2).
 *  결과물은 같은 재료를 서버 table_labels.format_cell_place(결과물 언어)로 짓는다 - 사이 글자 " · "도 같다 */
export function formatCellPlace(place: CellPlace, t: Translate): string {
  return `${formatLabelName(place.label, t)} · ${place.row_head || t("assign.cellPlace.row", { n: place.row + 1 })}`;
}

/** 표 이름 - 서버가 센 문서의 캡션 번호 이름(결과물 A 위치 칸과 같은 이름) */
export function getTableName(table: ViewTable, t: Translate): string {
  return formatLabelName(table.label, t);
}

/** 문서에 같은 이름의 표 · 그림이 또 있다 - 이름 옆 점과 툴팁(F10-R4) */
export function isLabelRepeated(label: TableLabel): boolean {
  return label.duplicate_index > 0;
}
