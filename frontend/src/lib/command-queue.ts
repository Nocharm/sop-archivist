// 명령 큐 - 쓰기를 누른 차례대로 하나씩 보내는 순수 모델(React 없음). 명령은 누른 때의 대상을 품고 줄에 선다(보낼 때 다시 고르지 않는다).
// 서버가 거절한 명령은 그것만 버리고 뒤의 것을 이어 보낸다. 다른 사람이 먼저 고쳐 어긋났으면(409 revision_conflict) 화면이 다시 읽은 뒤 그 명령부터
// 이어 보낸다. 보내지 못한 것(끊김 · 서버 오류)만 멈추고 다시 시도 · 버리기를 기다린다(착수 결정 K1 · K2). 명령의 종류는 쓰는 화면이 정한다(문자열).

/** 명령의 종류 - 화면이 정한 이름 */
export type CommandKind = string;

export interface QueuedCommand<T> {
  id: string;
  kind: CommandKind;
  payload: T;
}

export interface QueueState<T> {
  waiting: readonly QueuedCommand<T>[];
  running: QueuedCommand<T> | null;
  /** 보내지 못해 멈춘 명령 - 다시 시도나 버리기까지 아무것도 나가지 않는다 */
  halted: { command: QueuedCommand<T>; reason: string } | null;
}

export interface CommandQueue<T> {
  getState(): QueueState<T>;
  subscribe(listener: () => void): () => void;
  /** 줄 끝에 세운다 */
  push(command: QueuedCommand<T>): void;
  /** 다음 명령을 꺼내 달린다 - 이미 달리거나 멈췄으면 null */
  take(): QueuedCommand<T> | null;
  /** 끝났다(받아들여졌든 거절됐든) - 다음 것이 나갈 수 있다 */
  settle(id: string): void;
  /** 달리던 명령을 줄 맨 앞에 다시 세운다 - 다시 읽은 뒤 그 명령부터 이어 보낸다 */
  requeue(id: string): void;
  /** 달리던 명령을 멈춘다 */
  fail(id: string, reason: string): void;
  /** 멈춘 명령을 그 자리에서 다시 보낸다 */
  retry(): void;
  /** 버리기 - 멈춘 것과 대기 전부를 걷어 돌려준다(달리는 것은 그대로) */
  drop(): readonly QueuedCommand<T>[];
  /** 기다리는 것 가운데 그 id들만 걷어 돌려준다(달리는 것 · 멈춘 것은 그대로) - 앞 명령의 거절로 함께 낡은 명령을 버린다 */
  remove(ids: ReadonlySet<string>): readonly QueuedCommand<T>[];
}

/** 아무것도 달리거나 기다리지 않는다 */
export function isIdle<T>(state: QueueState<T>): boolean {
  return state.running === null && state.halted === null && state.waiting.length === 0;
}

/** 아직 끝나지 않은 명령 전부 - 나간 차례, 나갈 차례대로 */
export function listUnsettled<T>(state: QueueState<T>): QueuedCommand<T>[] {
  return [state.running, state.halted?.command ?? null, ...state.waiting].filter((command): command is QueuedCommand<T> => command !== null);
}

/**
 * 실패의 갈래 - conflict: 다른 사람이 먼저 고쳐 revision이 어긋났다(409 revision_conflict), refused: 서버가 그 명령을 거절했다(그 밖의 4xx -
 * 다시 보내도 같은 답이다), broken: 보내지 못했거나 서버가 답하지 못했다(끊김 · 5xx)
 */
export type FailureKind = "conflict" | "refused" | "broken";

export const REVISION_CONFLICT = "revision_conflict";
/** 한 명령이 잇달아 어긋나도 다시 읽고 이어 보내는 횟수 - 넘으면 멈춘다(여럿이 쉬지 않고 고치는 동안 끝없이 돌지 않게) */
export const MAX_CONFLICT_RETRIES = 3;

/** status는 HTTP 상태(응답을 받지 못했으면 null), code는 업무 규칙 거절의 detail.code */
export function classifyFailure(status: number | null, code: string | null): FailureKind {
  if (status === 409 && code === REVISION_CONFLICT) return "conflict";
  if (status !== null && status >= 400 && status < 500) return "refused";
  return "broken";
}

/**
 * 실패하면 줄을 멈추나 - 거절은 멈추지 않는다(그 명령만 버리고 뒤에 줄 선 것을 이어 보낸다 - 화면은 그 칩만 되돌리고 알린다). 어긋남도 멈추지 않고
 * 다시 읽은 뒤 이어 보내되, 같은 명령이 MAX_CONFLICT_RETRIES번을 넘겨 어긋나면 멈춘다. 보내지 못한 것은 멈춘다(그대로 넘기면 뒤의 것도 같은 까닭으로 실패한다).
 * conflictRuns는 그 명령이 이번까지 잇달아 어긋난 횟수
 */
export function shouldHalt(failure: FailureKind, conflictRuns = 0): boolean {
  if (failure === "refused") return false;
  if (failure === "conflict") return conflictRuns > MAX_CONFLICT_RETRIES;
  return true;
}

export function createCommandQueue<T>(): CommandQueue<T> {
  let state: QueueState<T> = { waiting: [], running: null, halted: null };
  const listeners = new Set<() => void>();

  function update(patch: Partial<QueueState<T>>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push(command) {
      update({ waiting: [...state.waiting, command] });
    },
    take() {
      if (state.running !== null || state.halted !== null || state.waiting.length === 0) return null;
      const [command, ...waiting] = state.waiting;
      update({ running: command, waiting });
      return command;
    },
    settle(id) {
      if (state.running?.id === id) update({ running: null });
    },
    requeue(id) {
      if (state.running?.id === id) update({ running: null, waiting: [state.running, ...state.waiting] });
    },
    fail(id, reason) {
      if (state.running?.id === id) update({ running: null, halted: { command: state.running, reason } });
    },
    retry() {
      if (state.halted !== null) update({ halted: null, waiting: [state.halted.command, ...state.waiting] });
    },
    drop() {
      const dropped = [state.halted?.command ?? null, ...state.waiting].filter((command): command is QueuedCommand<T> => command !== null);
      if (dropped.length > 0) update({ waiting: [], halted: null });
      return dropped;
    },
    remove(ids) {
      const removed = state.waiting.filter((command) => ids.has(command.id));
      if (removed.length > 0) update({ waiting: state.waiting.filter((command) => !ids.has(command.id)) });
      return removed;
    },
  };
}
