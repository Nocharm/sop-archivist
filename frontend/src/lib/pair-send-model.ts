// 차례대로 짝지어 보내기 창의 짝 표(설계 docs/superpowers/specs/2026-12-15-pair-send-design.md 4.1) - 나란히 · 밀기 · 당기기 · 스왑 · 위 행과 묶기를
// 순수 함수로. 칸은 넘겨받은 목록의 차례 번호만 든다(글 · 출발 · 대상은 부르는 쪽이 들고 있다). 모든 함수는 새 배열을 돌려준다.
import type { SourceRef, TargetInput } from "./api-assign";
import { SEND_LIMITS } from "./multi-pick-model";

export type PairSide = "asis" | "tobe";

export interface PairRow {
  /** As-is 목록의 차례 번호 - null이면 빈 칸(밀어서 연 자리 · 짝 없는 To-be) */
  asis: number | null;
  tobe: number | null;
  /** 위 행과 묶음(빈 칸 메뉴의 "Join ⟨위⟩ above") - 한쪽만 찬 행에서만 뜻이 있다 → 1:2 · 2:1 */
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
  return Array.from({ length: Math.max(nAsis, nTobe) }, (_, at) => ({ asis: at < nAsis ? at : null, tobe: at < nTobe ? at : null, isJoined: false }));
}

function readColumn(rows: readonly PairRow[], side: PairSide): (number | null)[] {
  return rows.map((row) => row[side]);
}

/** 한쪽 칸을 갈아 끼운 표 - 두 칸 다 빈 행은 빼고, 묶을 수 없게 된 행의 묶음은 푼다 */
function writeColumn(rows: readonly PairRow[], side: PairSide, column: readonly (number | null)[]): PairRow[] {
  const other: PairSide = side === "asis" ? "tobe" : "asis";
  const length = Math.max(rows.length, column.length);
  const next: PairRow[] = [];
  for (let at = 0; at < length; at += 1) {
    const cell = column[at] ?? null;
    const otherCell = rows[at]?.[other] ?? null;
    if (cell === null && otherCell === null) continue;
    next.push({ [side]: cell, [other]: otherCell, isJoined: rows[at]?.isJoined ?? false } as unknown as PairRow);
  }
  return settleJoins(next);
}

/** 묶음은 한쪽만 찬 행이고 위에 묶을 짝이 있을 때만 남는다 */
function settleJoins(rows: PairRow[]): PairRow[] {
  return rows.map((row, at) => (row.isJoined && !canJoin(rows, at) ? { ...row, isJoined: false } : row));
}

/** 위 행과 묶을 수 있는가 - 한쪽만 찬 행이고, 위 행이 두 쪽 다 찬 짝이거나 이미 묶인 행(사슬)이다 */
export function canJoin(rows: readonly PairRow[], at: number): boolean {
  const row = rows[at];
  const above = rows[at - 1];
  if (row === undefined || above === undefined) return false;
  if ((row.asis === null) === (row.tobe === null)) return false;
  return above.isJoined || (above.asis !== null && above.tobe !== null);
}

/** 밀기 - 그 행부터 그쪽 칸만 한 행씩 내린다(그 자리는 빈 칸). 끝 칸이 밀려나면 행이 는다 */
export function pushDown(rows: readonly PairRow[], at: number, side: PairSide): PairRow[] {
  return pushRows(rows, [at], side);
}

/** 여러 행을 한 번에 밀기(체크한 행 일괄) - 위에서부터, 앞서 민 만큼 아래 행 번호가 밀린다 */
export function pushRows(rows: readonly PairRow[], ats: readonly number[], side: PairSide): PairRow[] {
  const column = readColumn(rows, side);
  const sorted = [...new Set(ats)].filter((at) => at >= 0 && at < rows.length && column[at] !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return [...rows];
  const shifted = [...column];
  let offset = 0;
  for (const at of sorted) {
    shifted.splice(at + offset, 0, null);
    offset += 1;
  }
  // 늘어난 행의 다른 쪽은 빈 칸 - writeColumn이 행을 늘린다
  return writeColumn(rows, side, trimTail(shifted));
}

function trimTail(column: (number | null)[]): (number | null)[] {
  const out = [...column];
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

/** 당기기(밀기의 반대, Shift+밀기) - 그 칸 바로 위가 빈 칸이면 그 행부터 그쪽 칸을 한 행씩 올린다. 위가 차 있으면 그대로 */
export function pullUp(rows: readonly PairRow[], at: number, side: PairSide): PairRow[] {
  const column = readColumn(rows, side);
  if (at < 1 || at >= rows.length || column[at - 1] !== null) return [...rows];
  const shifted = [...column];
  shifted.splice(at - 1, 1);
  return writeColumn(rows, side, shifted);
}

/** 스왑 - 두 행의 To-be 칸을 맞바꾼다(As-is는 Tree 차례 그대로 - 사용자 결정 2026-12-15) */
export function swapTobe(rows: readonly PairRow[], a: number, b: number): PairRow[] {
  if (a === b || rows[a] === undefined || rows[b] === undefined) return [...rows];
  const column = readColumn(rows, "tobe");
  [column[a], column[b]] = [column[b], column[a]];
  return writeColumn(rows, "tobe", column);
}

/** 빈 칸 메뉴 - 위 행과 묶기 · 풀기(묶을 수 없는 행이면 그대로) */
export function setJoined(rows: readonly PairRow[], at: number, isJoined: boolean): PairRow[] {
  if (isJoined && !canJoin(rows, at)) return [...rows];
  const next = rows.map((row, index) => (index === at ? { ...row, isJoined } : row));
  return settleJoins(next);
}

/** 표 → 짝 · 남는 것. 묶인 행은 위 짝에 붙고, 묶이지 않은 한쪽 행은 남는다 */
export function planPairs(rows: readonly PairRow[]): PairPlan {
  const groups: PairGroup[] = [];
  const leftAsis: number[] = [];
  const leftTobe: number[] = [];
  let current: PairGroup | null = null;
  rows.forEach((row, at) => {
    if (row.isJoined && current !== null) {
      if (row.asis !== null) current.asis.push(row.asis);
      if (row.tobe !== null) current.tobe.push(row.tobe);
      current.rows.push(at);
      return;
    }
    if (row.asis !== null && row.tobe !== null) {
      current = { asis: [row.asis], tobe: [row.tobe], rows: [at] };
      groups.push(current);
      return;
    }
    current = null;
    if (row.asis !== null) leftAsis.push(row.asis);
    if (row.tobe !== null) leftTobe.push(row.tobe);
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
