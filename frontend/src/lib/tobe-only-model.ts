// New 탭(To-be에만 있는 내용)의 순수 모델 - 훑기 단계, 목록의 커서 · 범위 체크, 싣기 · 빼기 명령. 무엇이 남았는지와 글은 서버가 정해 보낸다(lib/api-tobe-only.ts).
import type { ToBeOnlyMark } from "./api-assign";
import type { AssignCommand } from "./assign-model";

/** blocked = 아직 정하지 않은 As-is가 있다, scanning = 띠가 지나는 중, ready = 목록, failed = 받지 못했다 */
export type ScanPhase = "blocked" | "scanning" | "ready" | "failed";

export interface ScanInput {
  /** 정하지 않은 As-is 문단(미배정 · 일부) */
  undecided: number;
  /** [지금 훑기]를 눌렀다 */
  isForced: boolean;
  /** 받아 둔 목록이 있다(낡았어도) */
  hasData: boolean;
  isLoading: boolean;
  hasError: boolean;
  /** 띠가 아직 한 바퀴를 마치지 않았다 */
  isSweeping: boolean;
}

export function readScanPhase(input: ScanInput): ScanPhase {
  if (input.undecided > 0 && !input.isForced) return "blocked";
  if (input.hasError) return "failed";
  // 탭이 열린 동안의 다시 받기(isLoading만)는 보던 목록을 그대로 둔다
  return input.isSweeping || !input.hasData ? "scanning" : "ready";
}

// --- 목록의 커서와 체크 ---

/** Shift+누르기 - 닻에서 누른 칸까지 모두 체크한다(이미 체크한 것은 그대로). 닻이 목록에 없으면 누른 칸만 */
export function checkRange(order: readonly number[], checked: ReadonlySet<number>, anchor: number | null, to: number): Set<number> {
  const end = order.indexOf(to);
  const start = anchor === null ? -1 : order.indexOf(anchor);
  const next = new Set(checked);
  if (end < 0) return next;
  const from = start < 0 ? end : start;
  for (const id of order.slice(Math.min(from, end), Math.max(from, end) + 1)) next.add(id);
  return next;
}

/** 싣기 · 빼기의 대상 - 체크한 것(목록 차례), 없으면 커서 하나. 목록에서 사라진 체크는 세지 않는다 */
export function listMarkTargets(order: readonly number[], checked: ReadonlySet<number>, cursor: number | null): number[] {
  const targets = order.filter((id) => checked.has(id));
  if (targets.length > 0) return targets;
  return cursor !== null && order.includes(cursor) ? [cursor] : [];
}

/** 지금 커서 - 목록에 없으면(처음 · 다시 받은 뒤) 맨 앞 */
export function readListCursor(order: readonly number[], cursor: number | null): number | null {
  return cursor !== null && order.includes(cursor) ? cursor : (order[0] ?? null);
}

/** 목록이 바뀌었다 - 사라진 커서는 그 자리 다음에 남은 칸으로(맨 앞으로 튀면 다음 Enter가 보이지 않는 칸에 간다) */
export function keepListCursor(before: readonly number[], order: readonly number[], cursor: number | null): number | null {
  if (cursor === null || order.includes(cursor)) return cursor;
  const left = new Set(order);
  return pickCursorAfter(before, new Set(before.filter((id) => !left.has(id))), cursor);
}

export function stepListCursor(order: readonly number[], cursor: number | null, delta: number): number | null {
  const at = readListCursor(order, cursor);
  if (at === null) return null;
  return order[Math.min(order.length - 1, Math.max(0, order.indexOf(at) + delta))];
}

/** 보낸 것이 목록에서 빠진 뒤의 커서 - 그 자리 다음에 남은 칸, 없으면 그 앞의 칸 */
export function pickCursorAfter(order: readonly number[], gone: ReadonlySet<number>, cursor: number | null): number | null {
  const at = cursor === null ? 0 : Math.max(0, order.indexOf(cursor));
  return order.slice(at).find((id) => !gone.has(id)) ?? order.slice(0, at).findLast((id) => !gone.has(id)) ?? null;
}

// --- 명령 ---

const MARK_MAX = 500; // 저장 하나가 받는 문단 수(서버 상한) - 늘리려면 backend MarkOp도 함께

/** 싣기 · 빼기 - 저장 하나에 mark op 하나뿐이라(서버 규칙) 상한을 넘으면 저장을 나눈다(되돌리기도 그만큼) */
export function buildMarkCommands(mark: ToBeOnlyMark, paragraphIds: readonly number[]): AssignCommand[] {
  const commands: AssignCommand[] = [];
  for (let at = 0; at < paragraphIds.length; at += MARK_MAX) {
    commands.push({ type: "save", ops: [{ op: "mark", mark, paragraph_ids: paragraphIds.slice(at, at + MARK_MAX) }], sources: [], pick: null });
  }
  return commands;
}

/** 그 명령이 지우는 매핑 행 - 정한 것의 × · 되돌리기 */
export function listRemovedRows(command: AssignCommand): number[] {
  return command.type === "save" ? command.ops.flatMap((op) => (op.op === "remove" ? op.mapping_ids : [])) : [];
}

/** 그 명령이 싣거나 빼는 문단 */
export function listMarkedIds(command: AssignCommand): number[] {
  return command.type === "save" ? command.ops.flatMap((op) => (op.op === "mark" ? op.paragraph_ids : [])) : [];
}
