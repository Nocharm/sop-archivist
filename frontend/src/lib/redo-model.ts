// 배정 화면의 다시 하기(Ctrl+Y) 규칙 - 되돌린 쓰기를 무엇으로 다시 보내는지, 되돌리기 · 다시 하기 뒤 커서를 어디로 옮기는지(사용자 결정 2026-12-14).
// 다시 하기는 되돌린 그 명령을 쓰기 줄(lib/use-assign-queue.ts)에 한 번 더 세운다 - 서버가 처음 보낼 때와 같이 다시 판정한다(새 API 없음). 차례 기억은 createUndoBook.
import type { AssignCommand } from "./assign-model";
import { MAX_UNDO_ENTRIES, peekUndo, popUndo, pushUndo, type UndoEntry } from "./paragraph-model";

/** 쓰기가 어떻게 나갔나 - 새로 한 것 · Ctrl+Z · Ctrl+Y. 화면은 되돌리기 · 다시 하기 뒤에만 커서를 그 문단으로 옮긴다 */
export type WriteVia = "do" | "undo" | "redo";

/** 응답의 종류 - 매핑 저장 · 문단 조작 · 표/그림 게이트 보내기 */
export type WriteOutcomeKind = "mapping" | "paragraph" | "objects";

/** 기억해 두는 다시 하기 수 - 되돌리기 차례와 같은 한계 */
export const MAX_REDO_ENTRIES = MAX_UNDO_ENTRIES;

export function pushRedo(stack: readonly AssignCommand[], command: AssignCommand): AssignCommand[] {
  return [...stack, command].slice(-MAX_REDO_ENTRIES);
}

/**
 * 다시 보낼 명령 - 확인 창을 거친 문단 조작은 확인을 빼고 보낸다: 되돌리기가 살려 둔 매핑(그사이 남이 더한 것도)을 묻지 않고 다시 지우지 않게, 지울 것이 있으면
 * 서버가 다시 묻는다. 숨기기는 늘 확인을 싣는다(사용자 결정 2026-12-10 - 묻지 않고 알림). 나머지는 그대로
 */
export function buildRedoCommand(command: AssignCommand): AssignCommand {
  if (command.type !== "paragraph_edit" || command.input.op === "hide" || command.input.confirm !== true) return command;
  const input = { ...command.input };
  delete input.confirm;
  return { ...command, input };
}

/** 되돌린 것이 차례 기억의 그 칸이었나 - 매핑 칸인데 서버가 게이트째 되돌렸으면(다시 들어온 화면, 검토 F5) 그 칸의 명령을 다시 하면 다른 것이 된다 */
export function isUndoneAs(entry: UndoEntry, outcome: WriteOutcomeKind): boolean {
  if (entry.kind === "mapping") return outcome === "mapping";
  if (entry.kind === "object_send") return outcome === "objects";
  return outcome === "paragraph";
}

/** 되돌리기 · 다시 하기 뒤 - 문단 하나면 커서를 그리로(보이게 굴리고 반짝), 여럿이면(Batch · 일괄 바꾸기 · 문서째) 커서는 두고 수만 알린다. 닿은 As-is 문단이 없으면(New 탭 표시) 아무것도 */
export type FollowPlan = { kind: "move"; paragraphId: number } | { kind: "count"; n: number } | null;

export function planFollow(paragraphIds: readonly number[]): FollowPlan {
  const unique = [...new Set(paragraphIds)];
  if (unique.length === 0) return null;
  if (unique.length === 1) return { kind: "move", paragraphId: unique[0] };
  return { kind: "count", n: unique.length };
}

/**
 * 이 화면의 되돌리기 · 다시 하기 차례(쓰기 줄 하나가 하나를 쥔다) - 차례 칸마다 그 쓰기를 낸 명령을 기억하고, 되돌리면 그 명령을 다시 하기 차례에 쌓는다.
 * 새로 한 쓰기가 받아들여지면 다시 하기 차례는 빈다(다시 하기로 나간 명령은 그 차례의 일부라 비우지 않는다)
 */
export interface UndoBook {
  /** 지금 Ctrl+Z가 되돌릴 칸 - 비었으면 매핑 칸(서버가 내 마지막 저장을 안다, 다시 할 것은 생기지 않는다) */
  peekUndo: () => UndoEntry;
  /** 줄에 선 명령들(pending)이 차례로 끝난 뒤의 Ctrl+Z가 바닥 시트의 표에서 쓴 것을 되돌리나 - 답을 기다리지 않고 누른 그 자리에서 알아야 한다 */
  willUndoSheet: (pending: readonly AssignCommand[]) => boolean;
  /** 받아들여진 쓰기의 칸들(제목 대체는 기록 둘 = 칸 둘) - 명령은 맨 아래 칸에만 적어, 칸을 모두 되돌린 뒤에야 명령째 다시 한다 */
  recordWrite: (entries: readonly UndoEntry[], command: AssignCommand) => void;
  /** 서버가 맨 위 칸을 되돌렸다 - outcome은 실제로 되돌린 종류(null이면 답을 못 받은 되돌리기 - 그 칸으로 본다) */
  takeUndone: (outcome: WriteOutcomeKind | null) => void;
  /** 되돌리기가 거절됐다 - 칸만 뺀다(다음 Ctrl+Z는 그 앞의 쓰기로) */
  dropUndo: () => void;
  /** 다시 하기가 보낼 명령 - 마지막으로 되돌린 명령의 다시 보낼 꼴(buildRedoCommand). 없으면 null. 쓰기 줄이 보낼 때 읽는다(누를 때가 아니라 - 검토 M1) */
  peekRedo: () => AssignCommand | null;
  /** 다시 하기가 받아들여지거나 거절됐다 - 맨 위를 뺀다(어긋남 · 끊김이면 빼지 않고 다시 보낸다) */
  popRedo: () => void;
  /** 다시 하기에서 뜬 확인 창을 취소했다 - 그 명령을 다시 하기 차례 맨 위로 돌려 둔다(검토 L8) */
  restoreRedo: (command: AssignCommand) => void;
  /** 다시 하기에서 뜬 확인 창을 확인해 보내는 명령 - 다시 하기로 친다 */
  markRedo: (command: AssignCommand) => void;
  isRedo: (command: AssignCommand) => boolean;
  countRedo: () => number;
}

const isSheetWrite = (command: AssignCommand | undefined) => command?.type === "save" && command.isSheet === true;

export function createUndoBook(): UndoBook {
  let undo: UndoEntry[] = [];
  let redo: AssignCommand[] = [];
  const commands = new WeakMap<UndoEntry, AssignCommand>();
  const redoing = new WeakSet<AssignCommand>();
  return {
    peekUndo: () => peekUndo(undo),
    willUndoSheet(pending) {
      const done = undo.map((entry) => ({ entry, isSheet: isSheetWrite(commands.get(entry)) }));
      const undone = redo.map(isSheetWrite);
      for (const command of pending) {
        if (command.type === "undo") {
          const top = done.at(-1);
          if (top === undefined || (command.expect !== undefined && command.expect !== top.entry) || (command.onlySheet === true && !top.isSheet)) continue;
          done.pop();
          undone.push(top.isSheet);
        } else if (command.type === "redo") {
          const isSheet = undone.pop();
          if (isSheet !== undefined) done.push({ entry: { kind: "mapping" }, isSheet });
        } else {
          if (!redoing.has(command)) undone.length = 0;
          done.push({ entry: { kind: "mapping" }, isSheet: isSheetWrite(command) });
        }
      }
      return done.at(-1)?.isSheet === true;
    },
    recordWrite(entries, command) {
      if (!redoing.has(command)) redo = [];
      entries.forEach((entry, index) => {
        undo = pushUndo(undo, entry);
        if (index === 0) commands.set(entry, command);
      });
    },
    takeUndone(outcome) {
      const entry = peekUndo(undo);
      undo = popUndo(undo);
      const command = commands.get(entry);
      if (command === undefined || (outcome !== null && !isUndoneAs(entry, outcome))) return;
      const resend = buildRedoCommand(command);
      redoing.add(resend);
      redo = pushRedo(redo, resend);
    },
    dropUndo() {
      undo = popUndo(undo);
    },
    peekRedo: () => redo.at(-1) ?? null,
    popRedo() {
      redo = redo.slice(0, -1);
    },
    restoreRedo(command) {
      redoing.add(command);
      redo = pushRedo(redo, command);
    },
    markRedo(command) {
      redoing.add(command);
    },
    isRedo: (command) => redoing.has(command),
    countRedo: () => redo.length,
  };
}
