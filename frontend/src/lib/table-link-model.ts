// 표째 잇기(F4) - Old 표를 이미 쓴 New 표에 통째로 잇는다. 판정 planTableLink는 backend app/sop/table_link.py plan_table_link의 사본(사례 rule-cases.json table_link) -
// 규칙을 바꾸면 서버와 함께 고친다. 칸 글 비교는 같은 글 정규화(identity-text, C2) 하나다. 저장은 한 줄 잇기와 같은 groups/save 한 요청에 칸 ↔ 칸 이음을 싣는다(applyTableLinkSave).
import type { BundleTable, GroupSaveInput } from "./api-sop";
import { normalizeIdentity } from "./identity-text";

/** 칸 문장 하나 - id는 Old면 칸 단위, New면 칸 새 문장. content_start는 번호 칸으로 간 번호 뒤 내용이 시작하는 자리(모르면 0, 서버 TableCell과 같은 이름) */
export interface TableLinkCell {
  id: number;
  row: number;
  col: number;
  lang: string;
  text: string;
  content_start?: number;
}

/** 표 하나의 격자와 칸 문장(캡션 제외) - 한 칸의 같은 언어 문장은 넘긴 순서(문서 순서)대로 차례를 받는다 */
export interface TableLinkSide {
  rows: number;
  cols: number;
  cells: readonly TableLinkCell[];
}

/**
 * 표째 잇기의 답 - cellLinks는 [New 칸 id, Old 칸 id](격자가 같을 때만), changedCells는 이은 칸 가운데 글이 다른 New 칸 id,
 * gridChange는 격자가 다를 때 [[Old 행, 열], [New 행, 열]]. 격자가 같고 Old 칸마다 New 칸이 있고 이은 칸 글이 모두 같으면 그대로다(New에만 있는 칸 문장은 신규일 뿐)
 */
export interface TableLinkPlan {
  changeType: "as_is" | "rewritten";
  cellLinks: Array<[number, number]>;
  changedCells: number[];
  gridChange: [[number, number], [number, number]] | null;
}

type CellKey = [number, number, string, number];

function numberCells(cells: readonly TableLinkCell[]): Map<string, { key: CellKey; cell: TableLinkCell }> {
  const seen = new Map<string, number>();
  const numbered = new Map<string, { key: CellKey; cell: TableLinkCell }>();
  for (const cell of cells) {
    const place = `${cell.row}\u0000${cell.col}\u0000${cell.lang}`;
    const at = seen.get(place) ?? 0;
    numbered.set(`${place}\u0000${at}`, { key: [cell.row, cell.col, cell.lang, at], cell });
    seen.set(place, at + 1);
  }
  return numbered;
}

// 서버 sorted()와 같은 차례 - (행, 열, 언어, 차례). 언어는 ASCII라 글자 차례가 같다
function compareKeys(a: CellKey, b: CellKey): number {
  return a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || a[3] - b[3];
}

/** 견줄 글 - 전체 글과 번호 칸 번호를 뗀 내용, 둘 다 같은 글 정규화를 거친다 */
function readVariants(text: string, start: number): string[] {
  return [normalizeIdentity(text), normalizeIdentity(text.slice(start))];
}

/**
 * 두 칸 글이 같은 글인가 - 같은 글 정규화 뒤에 견주되, 번호 칸 번호("가." · "A."처럼 꼴로는 떼지 않는 자동 번호)를 뗀 내용끼리 · 전체 글끼리 어느 쪽이든 같으면 같다.
 * start는 그 글의 내용 시작 자리(뷰 number.content_start, 번호 칸이 없으면 0) - 서버 table_link.is_cell_text_same과 같다
 */
export function isCellTextSame(oldText: string, newText: string, oldStart = 0, newStart = 0): boolean {
  const olds = readVariants(oldText, oldStart);
  return readVariants(newText, newStart).some((text) => olds.includes(text));
}

/** Old 표를 New 표에 통째로 이을 때의 칸 이음과 변경 종류 - 격자가 다르면 표끼리만 잇고 고침이다 */
export function planTableLink(oldTable: TableLinkSide, newTable: TableLinkSide): TableLinkPlan {
  if (oldTable.rows !== newTable.rows || oldTable.cols !== newTable.cols) {
    return { changeType: "rewritten", cellLinks: [], changedCells: [], gridChange: [[oldTable.rows, oldTable.cols], [newTable.rows, newTable.cols]] };
  }
  const olds = numberCells(oldTable.cells);
  const news = numberCells(newTable.cells);
  const shared = [...olds.keys()].filter((key) => news.has(key)).sort((a, b) => compareKeys(olds.get(a)!.key, olds.get(b)!.key));
  const isSame = (key: string) => { const [old, next] = [olds.get(key)!.cell, news.get(key)!.cell]; return isCellTextSame(old.text, next.text, old.content_start ?? 0, next.content_start ?? 0); };
  const changedCells = shared.filter((key) => !isSame(key)).map((key) => news.get(key)!.cell.id);
  const isAsIs = shared.length === olds.size && changedCells.length === 0;
  return { changeType: isAsIs ? "as_is" : "rewritten", cellLinks: shared.map((key) => [news.get(key)!.cell.id, olds.get(key)!.cell.id]), changedCells, gridChange: null };
}

/**
 * 이미 쓴 New 표를 판정의 꼴로 - 칸 번역(원문 조각이 없는 칸 문장)은 서버처럼 뺀다(AI 계획도 new_doc 칸만 본다).
 * startOf는 칸 새 문장의 New 단위가 아는 내용 시작 자리(모르면 0) - 서버 load_new_cell_starts처럼 단위 글이 칸 글과 같을 때만 쓴다
 */
export function readNewTableSide(table: BundleTable, startOf: (cell: BundleTable["cells"][number]) => number = () => 0): TableLinkSide {
  return { rows: table.rows, cols: table.cols, cells: table.cells.filter((cell) => cell.new_unit_id != null).map((cell) => ({ id: cell.target_id, row: cell.row, col: cell.col, lang: cell.lang, text: cell.text, content_start: startOf(cell) })) };
}

/** 단추 줄 · 끄는 표의 미리보기 글 - "표째 · 변경 없음" / "표째 · 수정 · 칸 n개 다름" / "표째 · 수정 · 격자가 다름(3x2 → 4x2)" */
export function readTableLinkNote(plan: TableLinkPlan): { key: string; vars?: Record<string, string | number> } {
  if (plan.gridChange !== null) {
    const [[oldRows, oldCols], [newRows, newCols]] = plan.gridChange;
    return { key: "assign.tableLink.noteGrid", vars: { from: `${oldRows}x${oldCols}`, to: `${newRows}x${newCols}` } };
  }
  if (plan.changeType === "as_is") return { key: "assign.tableLink.noteSame" };
  return plan.changedCells.length > 0 ? { key: "assign.tableLink.noteCells", vars: { n: plan.changedCells.length } } : { key: "assign.tableLink.noteChanged" };
}

/** 저장에 함께 실을 것 - cellLinks는 [New 칸 새 문장, Old 칸 단위], oldCellIds는 그 Old 표의 칸 단위 모두(이 밖의 칸 이음은 걷는다, F4-R7) */
export interface TableLinkSave {
  cellLinks: ReadonlyArray<readonly [number, number]>;
  oldCellIds: readonly number[];
}

/**
 * 지은 groups/save 요청(Old 표 단위 → New 표 문장)에 칸 ↔ 칸 이음을 싣는다(F4-R2). Old 칸의 다른 이음은 모두 걷는다(F4-R7 - 표째로 바꾸면 칸 이음을 지운다):
 * 그것만 출처였던 문장은 removed로 보내 서버가 미배정으로 돌린다(한 줄 잇기가 걷힌 이음을 보내는 것과 같다). 요청 하나라 되돌리기도 한 번이다
 */
export function applyTableLinkSave(body: GroupSaveInput, save: TableLinkSave): GroupSaveInput {
  const planned = new Map(save.cellLinks.map(([targetId, unitId]) => [targetId, unitId]));
  const oldCells = new Set(save.oldCellIds);
  const removed = new Set(body.removed_target_ids);
  const targets = body.targets.flatMap((target) => {
    const own = target.id === undefined ? undefined : planned.get(target.id);
    const kept = target.source_unit_ids.filter((id) => !oldCells.has(id));
    const sources = own === undefined ? kept : [...kept, own];
    if (sources.length === target.source_unit_ids.length && sources.every((id, at) => id === target.source_unit_ids[at])) return [target];
    if (sources.length === 0 && target.id !== undefined && target.source_unit_ids.length > 0) {
      removed.add(target.id);
      return [];
    }
    return [{ ...target, source_unit_ids: sources }];
  });
  return { ...body, targets, removed_target_ids: [...removed] };
}

/**
 * 표째로 바꾸면 걷힐 칸 이음의 수(F4-R7 묻는 창) - Old 칸이 이번에 이을 New 칸 말고 다른 곳에 이어진 이음. links는 New 문장(칸 포함)마다 그 출처
 */
export function countDroppedCellLinks(save: TableLinkSave, links: Iterable<{ targetId: number; sourceIds: readonly number[] }>): number {
  const planned = new Set(save.cellLinks.map(([targetId, unitId]) => `${targetId}:${unitId}`));
  const oldCells = new Set(save.oldCellIds);
  let count = 0;
  for (const { targetId, sourceIds } of links) for (const id of sourceIds) if (oldCells.has(id) && !planned.has(`${targetId}:${id}`)) count += 1;
  return count;
}

/** 통째로 고른 New 표를 이을 수 없는 까닭 - Old 표 한 줄만 표째로 잇는다(여러 줄 · 문장은 칸에 잇는다). 이을 수 있으면 null */
export function readWholeTableWhy(state: { isOldTable: boolean; isMany: boolean }): string | null {
  if (state.isMany) return "assign.tableLink.whyMany";
  return state.isOldTable ? null : "assign.tableLink.whyNotTable";
}
