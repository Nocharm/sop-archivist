// 배정 화면의 쓰기 줄 - 저장 · 되돌리기를 누른 차례대로 하나씩 보낸다(lib/command-queue.ts). 명령은 누른 때의 대상을 품고, 보낼 때의 묶음
// revision을 싣는다. 응답이 오기 전에 화면이 먼저 보일 것(보낸 대상의 칩)은 줄 선 명령에서 읽는다(착수 결정 K2).
// - 받아들여짐: 응답(바뀐 행 · 다시 푼 묶음)을 화면 상태에 넣는다.
// - 거절(4xx, revision 어긋남 제외): 그 명령만 버리고 알린다 - 줄 선 명령이 사라지면 그 칩의 낙관 표시도 사라진다. 뒤의 명령은 이어 간다.
// - revision 어긋남(409 revision_conflict): 세 읽기를 다시 하고 알린 뒤, 그 명령부터 새 revision으로 이어 보낸다(K1 · N9-R12).
// - 보내지 못함(끊김 · 5xx): 멈추고 다시 시도 · 버리기를 기다린다.
"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ApiError } from "./api";
import { saveMappings, undoMappings, type MappingWrite } from "./api-assign";
import type { AssignCommand } from "./assign-model";
import { readBundleRevision, setBundleRevision } from "./bundle-store";
import { classifyFailure, createCommandQueue, listUnsettled, shouldHalt, type QueueState, type QueuedCommand } from "./command-queue";
import { genId } from "./id";

export interface AssignQueueHandlers {
  /** 받아들여진 쓰기의 응답 */
  onWrite: (write: MappingWrite, command: AssignCommand) => void;
  /** 다른 사람이 먼저 고쳤다 - 다시 읽고(끝날 때까지 기다린다) 알린다 */
  onConflict: () => Promise<void>;
  /** 서버가 거절했다 - 알린다(칩은 명령이 줄에서 빠지며 되돌아간다). 되돌리기 거절처럼 화면이 낡았을 수 있으면 다시 읽는다 */
  onRefused: (error: unknown, command: AssignCommand) => void;
}

export interface AssignQueue {
  state: QueueState<AssignCommand>;
  /** 아직 끝나지 않은 명령(나간 것 · 멈춘 것 · 기다리는 것) - 낙관 표시의 재료 */
  unsettled: readonly AssignCommand[];
  enqueue: (command: AssignCommand) => void;
  /** 멈춘 명령을 다시 보낸다 */
  retry: () => void;
  /** 멈춘 것과 기다리는 것을 버린다 */
  drop: () => void;
}

function readFailure(error: unknown): { status: number | null; code: string | null } {
  if (!(error instanceof ApiError)) return { status: null, code: null };
  return { status: error.status, code: error.rule?.code ?? null };
}

export function useAssignQueue(bundleId: number, handlers: AssignQueueHandlers): AssignQueue {
  const [queue] = useState(() => createCommandQueue<AssignCommand>());
  const state = useSyncExternalStore(queue.subscribe, queue.getState, queue.getState);
  // 보내는 동안(비동기) 바뀐 화면의 처리기를 읽는다 - 이펙트 밖 콜백이라 ref에 비춘다
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  // 한 명령이 잇달아 어긋난 횟수 - 끝없이 다시 읽지 않게
  const conflictRuns = useRef(new Map<string, number>());

  async function send(command: QueuedCommand<AssignCommand>): Promise<MappingWrite> {
    const revision = readBundleRevision(bundleId);
    if (revision === null) throw new Error("bundle revision is not loaded");
    return command.payload.type === "undo" ? undoMappings(bundleId, revision) : saveMappings(bundleId, { revision, ops: command.payload.ops });
  }

  async function pump(): Promise<void> {
    const command = queue.take();
    if (command === null) return;
    try {
      const write = await send(command);
      setBundleRevision(bundleId, write.revision);
      // 응답을 넣은 다음에 줄에서 뺀다 - 낙관 칩이 사라지는 그 렌더에 서버가 푼 칩이 이미 있다
      latest.current.onWrite(write, command.payload);
      conflictRuns.current.delete(command.id);
      queue.settle(command.id);
    } catch (error) {
      const { status, code } = readFailure(error);
      const failure = classifyFailure(status, code);
      const runs = failure === "conflict" ? (conflictRuns.current.get(command.id) ?? 0) + 1 : 0;
      if (shouldHalt(failure, runs)) {
        conflictRuns.current.delete(command.id);
        queue.fail(command.id, error instanceof Error ? error.message : String(error));
        return;
      }
      if (failure === "conflict") {
        conflictRuns.current.set(command.id, runs);
        await latest.current.onConflict();
        queue.requeue(command.id);
      } else {
        latest.current.onRefused(error, command.payload);
        queue.settle(command.id);
      }
    }
    void pump();
  }

  return {
    state,
    unsettled: listUnsettled(state).map((command) => command.payload),
    enqueue(command) {
      queue.push({ id: genId(), kind: command.type, payload: command });
      void pump();
    },
    retry() {
      queue.retry();
      void pump();
    },
    drop() {
      queue.drop();
    },
  };
}
