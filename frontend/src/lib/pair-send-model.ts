// 차례대로 짝지어 보내기 창의 짝 표(설계 docs/superpowers/specs/2026-12-15-pair-send-design.md 4.1 · P12) - 밀기 · 당기기 · 바꾸기 · 위 행에 얹기 · 떼기 · 위 짝과 묶기를
// 순수 함수로. As-is는 Tree 차례로 고정이고(행 at의 As-is는 at번째) 움직이는 것은 To-be 칸뿐이다(사용자 결정 2026-12-15 P12 - As-is까지 밀면 기준 차례가 내려가 헷갈렸다).
// 칸은 넘겨받은 목록의 차례 번호만 든다(글 · 출발 · 대상은 부르는 쪽이 들고 있다). 모든 함수는 새 배열을 돌려준다.
import type { SourceRef, TargetInput } from "./api-assign";
import { SEND_LIMITS } from "./multi-pick-model";

export interface PairRow {
  /** As-is 목록의 차례 번호 - As-is 수까지의 행은 제 차례 그대로, 그 아래(남는 To-be)는 null */
  asis: number | null;
  /** 이 행의 To-be - 비면 짝 없음, 둘 이상이면 위 행에 얹은 것(1:2) */
  tobe: number[];
  /** 위 짝과 묶음(빈 To-be 칸 메뉴의 "Join ⟨위⟩ above") - To-be가 빈 As-is 행에서만 뜻이 있다 → 2:1 */
  isJoined: boolean;
}

/** 묶은 짝 하나 - 행 번호까지(창이 1:2 꼬리표 · 경고를 그린다) */
export interface PairGroup {
  asis: number[];
  tobe: number[];
  rows: number[];
}

export interface PairPlan {
  groups: PairGroup[];
  /** 짝 없이 남는 As-is(Unassigned로 남는다) · To-be(받지 않는다) */
  leftAsis: number[];
  leftTobe: number[];
}

/** 이미 보낸 As-is를 어떻게 - Replace는 지금 Send(set), Add는 Also to…(add), Skip it은 그것만 빼고 나머지를 보낸다 */
export type SentChoice = "replace" | "skip" | "add";

/** 짝 하나(서버 op pairs의 items 한 칸) */
export interface PairItem {
  sources: SourceRef[];
  targets: TargetInput[];
}

/** Tree 차례로 나란히 - 남는 쪽은 짝 없는 행 */
export function buildPairRows(nAsis: number, nTobe: number): PairRow[] {
  return Array.from({ length: Math.max(nAsis, nTobe) }, (_, at) => ({ asis: at < nAsis ? at : null, tobe: at < nTobe ? [at] : [], isJoined: false }));
}

/** To-be 칸만 갈아 끼운 표 - As-is 칸 · 묶음은 행에 붙어 그대로, 끝의 빈 To-be 칸은 접고, 묶을 수 없게 된 행의 묶음은 푼다 */
function writeTobe(rows: readonly PairRow[], column: readonly (readonly number[])[]): PairRow[] {
  let length = column.length;
  while (length > 0 && column[length - 1].length === 0) length -= 1;
  const nAsis = rows.reduce((sum, row) => sum + (row.asis === null ? 0 : 1), 0);
  const next: PairRow[] = [];
  for (let at = 0; at < Math.max(nAsis, length); at += 1) {
    next.push({ asis: rows[at]?.asis ?? null, tobe: at < length ? [...column[at]] : [], isJoined: rows[at]?.isJoined ?? false });
  }
  return settleJoins(next);
}

function readTobe(rows: readonly PairRow[]): number[][] {
  return rows.map((row) => [...row.tobe]);
}

/** 묶음은 To-be가 빈 As-is 행이고 위에 묶을 짝이 있을 때만 남는다 */
function settleJoins(rows: PairRow[]): PairRow[] {
  return rows.map((row, at) => (row.isJoined && !canJoin(rows, at) ? { ...row, isJoined: false } : row));
}

/** 위 짝과 묶을 수 있는가 - To-be가 빈 As-is 행이고, 위 행이 짝(두 쪽 다 참)이거나 이미 묶인 행(사슬)이다 */
export function canJoin(rows: readonly PairRow[], at: number): boolean {
  const row = rows[at];
  const above = rows[at - 1];
  if (row === undefined || above === undefined) return false;
  if (row.asis === null || row.tobe.length > 0) return false;
  return above.isJoined || (above.asis !== null && above.tobe.length > 0);
}

/** 밀기 - 그 행부터 To-be 칸만 한 행씩 내린다(그 자리는 빈 칸). 끝 칸이 밀려나면 행이 는다 */
export function pushDown(rows: readonly PairRow[], at: number): PairRow[] {
  return pushRows(rows, [at]);
}

/** 여러 행을 한 번에 밀기(체크한 행 일괄) - 위에서부터, 앞서 민 만큼 아래 행 번호가 밀린다 */
export function pushRows(rows: readonly PairRow[], ats: readonly number[]): PairRow[] {
  const column = readTobe(rows);
  const sorted = [...new Set(ats)].filter((at) => at >= 0 && at < rows.length && column[at].length > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [...rows];
  let offset = 0;
  for (const at of sorted) {
    column.splice(at + offset, 0, []);
    offset += 1;
  }
  return writeTobe(rows, column);
}

/** 당기기(밀기의 반대, Shift+밀기) - 빈 칸(짝 없음)에서는 그 칸을 닫아 아래 To-be를 통째로 한 행씩 올리고(민 바로 그 행에서 되돌린다),
 * 찬 칸에서는 바로 위 빈 칸을 닫는다. 닫을 빈 칸이 없거나 아래에 올라올 To-be가 없으면 그대로 */
export function pullUp(rows: readonly PairRow[], at: number): PairRow[] {
  if (!canPull(rows, at)) return [...rows];
  const column = readTobe(rows);
  column.splice(column[at].length === 0 ? at : at - 1, 1);
  return writeTobe(rows, column);
}

export function canPull(rows: readonly PairRow[], at: number): boolean {
  const row = rows[at];
  if (row === undefined) return false;
  if (row.tobe.length === 0) return rows.slice(at + 1).some((below) => below.tobe.length > 0);
  return rows[at - 1]?.tobe.length === 0;
}

/** 창 안 되돌리기 · 다시 하기 - 표를 바꿀 때마다 앞 표를 쌓는다(보내기 전이라 저장과 상관없다) */
export interface RowHistory {
  past: readonly (readonly PairRow[])[];
  future: readonly (readonly PairRow[])[];
}
export const EMPTY_ROW_HISTORY: RowHistory = { past: [], future: [] };
const HISTORY_MAX = 200; // 표 사본 수 - 큰 표(1,300행)에서도 메모리가 몇 MB를 넘지 않는 선

export function recordRows(history: RowHistory, before: readonly PairRow[]): RowHistory {
  return { past: [...history.past, before].slice(-HISTORY_MAX), future: [] };
}

/** 되돌리기(isRedo면 다시 하기) - 갈 표가 없으면 null */
export function stepRows(history: RowHistory, now: readonly PairRow[], isRedo: boolean): { history: RowHistory; rows: PairRow[] } | null {
  const from = isRedo ? history.future : history.past;
  const target = from[from.length - 1];
  if (target === undefined) return null;
  const rest = from.slice(0, -1);
  return isRedo
    ? { history: { past: [...history.past, now].slice(-HISTORY_MAX), future: rest }, rows: [...target] }
    : { history: { past: rest, future: [...history.future, now] }, rows: [...target] };
}

/** 바꾸기 - 두 행의 To-be 칸을 맞바꾼다(As-is는 Tree 차례 그대로 - 사용자 결정 2026-12-15) */
export function swapTobe(rows: readonly PairRow[], a: number, b: number): PairRow[] {
  if (a === b || rows[a] === undefined || rows[b] === undefined) return [...rows];
  const column = readTobe(rows);
  [column[a], column[b]] = [column[b], column[a]];
  return writeTobe(rows, column);
}

/** 위 행으로 올릴 수 있는가 - 이 행에 To-be가 있고, 위 행이 As-is 행이다. 위 To-be 칸이 차 있으면 얹기(1:2), 비어 있으면 그 빈 칸을 채운다
 * (밀어 둔 To-be를 되돌리는 길 - 당기기와 같다). 위 행이 아래로 묶인(2:1) 빈 칸이면 묶음을 깨니 올리지 않는다 */
export function canStack(rows: readonly PairRow[], at: number): boolean {
  const row = rows[at];
  const above = rows[at - 1];
  if (row === undefined || above === undefined) return false;
  return row.tobe.length > 0 && above.asis !== null && (above.tobe.length > 0 || !above.isJoined);
}

/** 올리면 빈 위 칸을 채우는가(1:1) - 아니면 위 짝에 얹는다(1:2). 단추 말을 가른다 */
export function isStackIntoGap(rows: readonly PairRow[], at: number): boolean {
  return canStack(rows, at) && rows[at - 1].tobe.length === 0;
}

/** 위 행에 얹기 - 이 행의 To-be를 위 행 To-be 칸 끝에 붙이고(빈 칸이면 채우고), 아래 To-be 칸이 한 행씩 올라온다(P12 - 1:2를 As-is를 밀지 않고 만든다) */
export function stackUp(rows: readonly PairRow[], at: number): PairRow[] {
  if (!canStack(rows, at)) return [...rows];
  const column = readTobe(rows);
  column[at - 1] = [...column[at - 1], ...column[at]];
  column.splice(at, 1);
  return writeTobe(rows, column);
}

/** 떼기(얹기의 반대) - 쌓인 To-be의 마지막 하나를 바로 아래 행으로 내리고, 아래 To-be 칸이 한 행씩 내려간다 */
export function unstack(rows: readonly PairRow[], at: number): PairRow[] {
  const column = readTobe(rows);
  const cell = column[at];
  if (cell === undefined || cell.length < 2) return [...rows];
  column[at] = cell.slice(0, -1);
  column.splice(at + 1, 0, cell.slice(-1));
  return writeTobe(rows, column);
}

/** 빈 칸 메뉴 - 위 짝과 묶기 · 풀기(묶을 수 없는 행이면 그대로) */
export function setJoined(rows: readonly PairRow[], at: number, isJoined: boolean): PairRow[] {
  if (isJoined && !canJoin(rows, at)) return [...rows];
  const next = rows.map((row, index) => (index === at ? { ...row, isJoined } : row));
  return settleJoins(next);
}

/** 표 → 짝 · 남는 것. 두 쪽 다 찬 행이 짝을 열고, 묶인 As-is 행은 위 짝에 붙고, 나머지 한쪽 행은 남는다 */
export function planPairs(rows: readonly PairRow[]): PairPlan {
  const groups: PairGroup[] = [];
  const leftAsis: number[] = [];
  const leftTobe: number[] = [];
  let current: PairGroup | null = null;
  rows.forEach((row, at) => {
    if (row.asis !== null && row.tobe.length > 0) {
      current = { asis: [row.asis], tobe: [...row.tobe], rows: [at] };
      groups.push(current);
      return;
    }
    if (row.isJoined && row.asis !== null && current !== null) {
      current.asis.push(row.asis);
      current.rows.push(at);
      return;
    }
    current = null;
    if (row.asis !== null) leftAsis.push(row.asis);
    leftTobe.push(...row.tobe);
  });
  return { groups, leftAsis, leftTobe };
}

/** 보낼 짝 - Skip it이면 이미 보낸 As-is를 빼고, 출발이 다 빠진 짝은 싣지 않는다 */
export function listPairItems(
  plan: PairPlan, sources: readonly SourceRef[], targets: readonly TargetInput[], skipped: ReadonlySet<number>,
): PairItem[] {
  const items: PairItem[] = [];
  for (const group of plan.groups) {
    const kept = group.asis.filter((at) => !skipped.has(at));
    if (kept.length === 0) continue;
    items.push({ sources: kept.map((at) => sources[at]), targets: group.tobe.map((at) => targets[at]) });
  }
  return items;
}

/** 서버 상한 - 창이 보내기 전에 알린다(서버가 다시 본다). 값은 multi-pick-model SEND_LIMITS 한 곳 */
export const PAIR_LIMITS = {
  /** 짝 수 · Every to every의 출발 수(MAX_SOURCES) */
  items: SEND_LIMITS.sources,
  /** 짝 하나의 한쪽 · Every to every의 대상 수(MAX_TARGETS) */
  side: SEND_LIMITS.targets,
  /** op pairs 하나가 쓰는 행(MAX_PAIR_ROWS) */
  rows: SEND_LIMITS.pairRows,
} as const;

/** 보낼 수 없는 까닭 - 창이 Send를 끄고 한 줄로 말한다 */
export type PairBlock = "nothing" | "items_over" | "side_over" | "rows_over";

export function checkPairItems(items: readonly PairItem[]): PairBlock | null {
  if (items.length === 0) return "nothing";
  if (items.length > PAIR_LIMITS.items) return "items_over";
  if (items.some((item) => item.sources.length > PAIR_LIMITS.side || item.targets.length > PAIR_LIMITS.side)) return "side_over";
  return countPairRows(items) > PAIR_LIMITS.rows ? "rows_over" : null;
}

export function checkEvery(nSources: number, nTargets: number): PairBlock | null {
  if (nSources === 0) return "nothing";
  if (nSources > PAIR_LIMITS.items) return "items_over";
  return nTargets > PAIR_LIMITS.side ? "side_over" : null;
}

/** 창의 Send - 차례대로 짝(op pairs 하나)이거나 모두에게(지금 보내기 그대로, 게이트도 그대로 묻는다) */
export type PairSendResult = { way: "pairs"; mode: "set" | "add"; items: PairItem[] } | { way: "every"; mode: "set" | "add"; sources: SourceRef[] };

/** 저장할 행 수 - 짝마다 출발 × 대상(서버 MAX_PAIR_ROWS와 견준다) */
export function countPairRows(items: readonly PairItem[]): number {
  return items.reduce((sum, item) => sum + item.sources.length * item.targets.length, 0);
}

/** 이미 보낸 것의 선택 → 보낼 mode. Skip it이면 남은 것은 아직 안 보낸 것이라 set */
export function readPairMode(choice: SentChoice | null, buttonMode: "set" | "add"): "set" | "add" {
  if (choice === null) return buttonMode;
  return choice === "add" ? "add" : "set";
}

/** 연 단추가 정하는 이미 보냄의 기본(사용자 결정 2026-12-15 P5) - Send/Enter면 Replace, Also to…/Ctrl+Enter면 Add */
export function startSentChoice(buttonMode: "set" | "add"): SentChoice {
  return buttonMode === "add" ? "add" : "replace";
}
