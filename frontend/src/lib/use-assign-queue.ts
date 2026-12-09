// 배정 화면의 쓰기 줄 - 저장 · 되돌리기를 누른 차례대로 하나씩 보낸다(lib/command-queue.ts). 명령은 누른 때의 대상을 품고, 보낼 때 화면이
// 보고 있는 매핑의 revision(readRevision)을 싣는다. 응답이 오기 전에 화면이 먼저 보일 것(보낸 대상의 칩)은 줄 선 명령에서 읽는다(착수 결정 K2).
// - 받아들여짐: 응답(바뀐 행 · 다시 푼 묶음)을 화면 상태에 넣는다.
// - 거절(4xx, revision 어긋남 제외): 그 명령만 버리고 알린다 - 줄 선 명령이 사라지면 그 칩의 낙관 표시도 사라진다. 뒤의 명령은 이어 간다.
//   화면이 다시 읽어야 하는 거절이면(되돌리기 거절 · 지워진 대상) 그 읽기가 끝난 뒤에 다음 명령을 보낸다 - 뒤 명령의 응답을 늦게 온 읽기가 덮지 않게.
// - revision 어긋남(409 revision_conflict): 세 읽기를 다시 하고 알린 뒤, 그 명령부터 새 revision으로 이어 보낸다(K1 · N9-R12).
//   단 어긋난 것이 그 문서의 손질 판(asis_document)이면 다시 보내지 않는다 - 거절처럼 버리고 다시 읽어 알린다(B3). 새 판을 붙여
//   다시 보내면 사람이 보지 못한 남의 손질 위에 이 손질이 앉는다. 같은 문서 · 같은 낡은 판으로 뒤에 선 손질도 함께 버린다.
// - 보내지 못함(끊김 · 5xx): 멈추고 다시 시도 · 버리기를 기다린다.
// As-is 손질(나누기 · 묶음 옮기기 …)도 같은 줄에 선다 - 손질도 묶음 revision을 올리므로 매핑 저장과 섞여 나가면 서로 어긋난다. 되돌리기(Ctrl+Z)는
// 이 화면에서 마지막으로 받아들여진 쓰기를 되돌린다: 그것이 As-is 손질 · To-be 구조 고침이면 그 문서의 마지막 고침, 아니면 매핑 저장
// (lib/asis-edit-model.ts의 차례 기억).
// 손질 · 손질 되돌리기는 줄에 설 때 본 그 문서의 마지막 손질 id(base_edit_id)를 싣는다 - 보낼 때 다시 읽지 않는다. 앞에 선 내 손질이
// 받아들여지면 그 판을 이어받는다(같은 문서에 잇달아 손질해도 내 손질끼리는 어긋나지 않게).
// To-be 구조 고침(2026-12-06 명세)도 같은 줄 · 같은 판 규칙이다(판은 To-be 문서의 last_edit.id, 어긋남 entity tobe_document). Ctrl+Z가 고른
// 구조 고침 되돌리기는 문서 머리 메뉴의 되돌리기(tobe_undo)와 같은 응답 처리를 탄다 - 매핑이 옮겨지면(applied: false) 같은 확인 창이 뜬다.
// 남의 고침이 뒤에 있어 거절되면(undo_conflict) As-is 손질처럼 그 기억을 뺀다.
"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ApiError } from "./api";
import { postAsisEdit, undoAsisEdit, type AsisEditResult } from "./api-asis-edit";
import { postTobeEdit, undoTobeEdit, type TobeEditResult } from "./api-tobe-edit";
import { replaceJustifications, saveMappings, sendExactMatches, undoMappings, type MappingWrite } from "./api-assign";
import { dropLastAsisUndo, dropLastTobeUndo, peekUndo, popUndo, pushUndo, type UndoEntry } from "./asis-edit-model";
import type { AssignCommand } from "./assign-model";
import { classifyFailure, createCommandQueue, listUnsettled, shouldHalt, type QueueState, type QueuedCommand } from "./command-queue";
import { genId } from "./id";

export interface AssignQueueHandlers {
  /** 화면이 보고 있는 매핑의 revision - 보낼 때 읽는다(묶음 캐시의 값이 아니다) */
  readRevision: () => number | null;
  /** 받아들여진 쓰기의 응답 */
  onWrite: (write: MappingWrite, command: AssignCommand) => void;
  /** 그 문서의 마지막 As-is 손질 id - 손질 · 손질 되돌리기를 보낼 때 읽는다 */
  readEditId: (documentId: number) => number | null;
  /** 숨은 줄 보기인가 - 손질 응답의 문서를 같은 보기로 받는다 */
  readWithHidden: () => boolean;
  /** As-is 손질 · 손질 되돌리기의 응답 - 화면이 그 문서를 갈아 끼우고 매핑을 다시 읽는다. 약속을 돌려주면 줄이 기다린다 */
  onAsis: (result: AsisEditResult, command: AssignCommand) => void | Promise<void>;
  /** 그 To-be 문서의 마지막 구조 고침 id - 구조 고침 · 되돌리기가 줄에 설 때 읽는다 */
  readTobeEditId: (documentId: number) => number | null;
  /** 구조 고침 · 되돌리기의 응답 - 화면이 그 문서의 나무를 갈아 끼우고 매핑을 다시 읽는다. 약속을 돌려주면 줄이 기다린다 */
  onTobe: (result: TobeEditResult, command: AssignCommand) => void | Promise<void>;
  /** 다른 사람이 먼저 고쳤다 - 다시 읽고(끝날 때까지 기다린다) 알린다 */
  onConflict: () => Promise<void>;
  /** 서버가 거절했다 - 알린다(칩은 명령이 줄에서 빠지며 되돌아간다). 되돌리기 거절처럼 화면이 낡았을 수 있으면 다시 읽고, 그 약속을 돌려주면 줄이 기다린다 */
  onRefused: (error: unknown, command: AssignCommand) => void | Promise<void>;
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

/** 판(문서의 마지막 고침 id)을 싣는 쪽 - As-is 손질 · To-be 구조 고침 */
type EditSide = "asis" | "tobe";
const STALE_ENTITIES: ReadonlySet<unknown> = new Set(["asis_document", "tobe_document"]);

/** 409가 그 문서의 손질 · 구조 고침 판이 어긋났다는 것인가 - 다른 사람이 먼저 그 문서를 고쳤다(서버는 묶음 revision보다 먼저 본다) */
function isStaleEditBase(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const conflicts = error.rule?.conflicts;
  return Array.isArray(conflicts) && conflicts.some((item: unknown) => typeof item === "object" && item !== null && STALE_ENTITIES.has((item as { entity?: unknown }).entity));
}

/** 손질 · 구조 고침 명령이면 그 쪽과 문서 id - 줄에 설 때 판을 적어 둘 명령 */
function readEditDocument(command: AssignCommand): { side: EditSide; documentId: number } | null {
  if (command.type === "asis_edit") return { side: "asis", documentId: command.input.document_id };
  if (command.type === "asis_undo") return { side: "asis", documentId: command.documentId };
  if (command.type === "tobe_edit") return { side: "tobe", documentId: command.input.document_id };
  if (command.type === "tobe_undo") return { side: "tobe", documentId: command.documentId };
  return null;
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
  // 이 화면에서 받아들여진 쓰기의 차례 - Ctrl+Z가 마지막 것을 되돌린다
  const undoStack = useRef<UndoEntry[]>([]);
  // 손질 · 구조 고침 명령 id → 줄에 설 때 본 그 문서의 마지막 고침 id(B3). 보낼 때 이 값을 싣는다
  const bases = useRef(new Map<string, { side: EditSide; documentId: number; base: number | null }>());

  type Outcome =
    | { kind: "mapping"; write: MappingWrite }
    | { kind: "asis"; result: AsisEditResult; documentId: number; base: number | null }
    | { kind: "tobe"; result: TobeEditResult; documentId: number; base: number | null };

  function readEditId(side: EditSide, documentId: number): number | null {
    return side === "asis" ? latest.current.readEditId(documentId) : latest.current.readTobeEditId(documentId);
  }

  /** 그 명령이 되돌리기라면 무엇을 되돌리나 - 매핑 저장 · 그 문서의 As-is 손질 · To-be 구조 고침. 되돌리기가 아니면 null */
  function readUndoTarget(payload: AssignCommand): UndoEntry | null {
    if (payload.type === "asis_undo") return { kind: "asis", documentId: payload.documentId };
    return payload.type === "undo" ? peekUndo(undoStack.current) : null;
  }

  async function send(command: QueuedCommand<AssignCommand>): Promise<Outcome> {
    const revision = latest.current.readRevision();
    if (revision === null) throw new Error("mappings are not loaded");
    const payload = command.payload;
    const withHidden = latest.current.readWithHidden();
    if (payload.type === "save") return { kind: "mapping", write: await saveMappings(bundleId, { revision, ops: payload.ops }) };
    // Batch 보내기도 매핑 저장 한 번이다 - 받아들여지면 차례 기억에 매핑 저장으로 적혀 Ctrl+Z 한 번이 모두 되돌린다
    if (payload.type === "exact_send") return { kind: "mapping", write: await sendExactMatches(bundleId, { revision, items: [...payload.items] }) };
    // 사유 일괄 바꾸기도 매핑 저장 한 번(apply_mapping_ops) - Ctrl+Z 한 번이 모두 되돌린다
    if (payload.type === "justification_replace") return { kind: "mapping", write: await replaceJustifications(bundleId, { revision, from: payload.from, to: payload.to }) };
    if (payload.type === "asis_edit") {
      const documentId = payload.input.document_id;
      const base = readQueuedBase(command.id, "asis", documentId);
      return { kind: "asis", result: await postAsisEdit(bundleId, { ...payload.input, revision, base_edit_id: base }, withHidden), documentId, base };
    }
    if (payload.type === "tobe_edit") {
      const documentId = payload.input.document_id;
      const base = readQueuedBase(command.id, "tobe", documentId);
      return { kind: "tobe", result: await postTobeEdit(bundleId, { ...payload.input, revision, base_edit_id: base }), documentId, base };
    }
    if (payload.type === "tobe_undo") {
      const base = readQueuedBase(command.id, "tobe", payload.documentId);
      const body = { revision, document_id: payload.documentId, base_edit_id: base, ...(payload.confirm ? { confirm: true } : {}) };
      return { kind: "tobe", result: await undoTobeEdit(bundleId, body), documentId: payload.documentId, base };
    }
    const target = readUndoTarget(payload);
    if (target === null || target.kind === "mapping") return { kind: "mapping", write: await undoMappings(bundleId, revision) };
    const documentId = target.documentId;
    // Ctrl+Z가 고른 손질 · 구조 고침 되돌리기는 보낼 때 대상이 정해진다 - 그때의 판을 싣고, 남의 고침이면 서버가 거절한다(undo_conflict)
    if (target.kind === "tobe") {
      const base = latest.current.readTobeEditId(documentId);
      return { kind: "tobe", result: await undoTobeEdit(bundleId, { revision, document_id: documentId, base_edit_id: base }), documentId, base };
    }
    const base = payload.type === "asis_undo" ? readQueuedBase(command.id, "asis", documentId) : latest.current.readEditId(documentId);
    return { kind: "asis", result: await undoAsisEdit(bundleId, { revision, document_id: documentId, base_edit_id: base }, withHidden), documentId, base };
  }

  function readQueuedBase(commandId: string, side: EditSide, documentId: number): number | null {
    const queued = bases.current.get(commandId);
    return queued === undefined ? readEditId(side, documentId) : queued.base;
  }

  /** 그 명령과 같은 문서 · 같은 낡은 판으로 줄 선 손질을 함께 버린다 - 보내도 하나씩 409와 다시 읽기만 되풀이한다 */
  function dropStaleBases(commandId: string): void {
    const refused = bases.current.get(commandId);
    if (refused === undefined) return;
    const stale = new Set<string>();
    for (const [id, queued] of bases.current) {
      if (id !== commandId && queued.side === refused.side && queued.documentId === refused.documentId && queued.base === refused.base) stale.add(id);
    }
    for (const removed of queue.remove(stale)) bases.current.delete(removed.id);
  }

  /** 받아들여진 내 손질 · 구조 고침이 그 문서의 판을 base → 새 id로 옮겼다 - 같은 판을 보고 뒤에 선 내 고침이 그 판을 이어받는다 */
  function advanceBases(outcome: Outcome): void {
    if (outcome.kind === "mapping" || !outcome.result.applied) return;
    let next: number | null;
    if (outcome.kind === "asis") {
      if (outcome.result.document === null) return;
      next = outcome.result.document.last_edit_id;
    } else {
      if (outcome.result.document === null) return;
      next = outcome.result.document.last_edit?.id ?? null;
    }
    for (const queued of bases.current.values()) {
      if (queued.side === outcome.kind && queued.documentId === outcome.documentId && queued.base === outcome.base) queued.base = next;
    }
  }

  /** 받아들여진 쓰기를 차례 기억에 적는다 - 바뀐 것이 없는 쓰기는 되돌릴 것도 없다 */
  function remember(payload: AssignCommand, outcome: Outcome): void {
    // Ctrl+Z의 구조 고침 되돌리기가 확인을 물었으면(applied: false) 아직 되돌린 것이 없다 - 확인하면 tobe_undo로 다시 가서 그때 뺀다
    if (payload.type === "undo") {
      if (outcome.kind !== "tobe" || outcome.result.applied) undoStack.current = popUndo(undoStack.current);
    } else if (payload.type === "asis_undo") undoStack.current = dropLastAsisUndo(undoStack.current, payload.documentId);
    else if (payload.type === "tobe_undo") {
      if (outcome.kind === "tobe" && outcome.result.applied) undoStack.current = dropLastTobeUndo(undoStack.current, payload.documentId);
    }
    else if (outcome.kind === "mapping" && outcome.write.changed) undoStack.current = pushUndo(undoStack.current, { kind: "mapping" });
    else if (outcome.kind === "asis" && payload.type === "asis_edit" && outcome.result.applied && outcome.result.changed) {
      undoStack.current = pushUndo(undoStack.current, { kind: "asis", documentId: payload.input.document_id });
    } else if (outcome.kind === "tobe" && payload.type === "tobe_edit" && outcome.result.applied && outcome.result.changed) {
      undoStack.current = pushUndo(undoStack.current, { kind: "tobe", documentId: payload.input.document_id });
    }
  }

  async function pump(): Promise<void> {
    const command = queue.take();
    if (command === null) return;
    try {
      const outcome = await send(command);
      bases.current.delete(command.id);
      advanceBases(outcome);
      remember(command.payload, outcome);
      // 응답을 넣은 다음에 줄에서 뺀다 - 낙관 칩이 사라지는 그 렌더에 서버가 푼 칩이 이미 있다
      if (outcome.kind === "mapping") latest.current.onWrite(outcome.write, command.payload);
      else if (outcome.kind === "asis") await latest.current.onAsis(outcome.result, command.payload);
      // Ctrl+Z가 고른 구조 고침 되돌리기는 문서 머리 메뉴의 되돌리기로 넘긴다 - 확인 창 · 알림이 한 길이고, 확인하면 confirm을 실은 tobe_undo로 다시 간다
      else await latest.current.onTobe(outcome.result, command.payload.type === "undo" ? { type: "tobe_undo", documentId: outcome.documentId } : command.payload);
      conflictRuns.current.delete(command.id);
      queue.settle(command.id);
    } catch (error) {
      const { status, code } = readFailure(error);
      // 손질 · 구조 고침 판이 어긋났으면 거절로 다룬다 - 다시 보내지 않고 다시 읽어 알린다(onRefused가 409를 다시 읽는다)
      const failure = isStaleEditBase(error) ? "refused" : classifyFailure(status, code);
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
        const stale = isStaleEditBase(error);
        // 거절된 되돌리기는 차례 기억에서 뺀다 - 같은 것을 끝없이 다시 되돌리려 들지 않게(다음 Ctrl+Z는 그 앞의 쓰기로 간다). 판이 낡아
        // 거절됐으면 남긴다: 서버는 남의 손질이면 판보다 먼저 other_editor로 거절하니, 이것은 아직 내 손질이고 다시 읽으면 되돌릴 수 있다.
        // To-be 구조 고침도 As-is 손질과 같다 - 남의 고침에 막히면(undo_conflict) 빼야 Ctrl+Z가 같은 거절을 되풀이하지 않고 앞의 쓰기로 간다
        if (command.payload.type === "undo" && !stale) undoStack.current = popUndo(undoStack.current);
        if (stale) dropStaleBases(command.id);
        bases.current.delete(command.id);
        await latest.current.onRefused(error, command.payload);
        queue.settle(command.id);
      }
    }
    void pump();
  }

  return {
    state,
    unsettled: listUnsettled(state).map((command) => command.payload),
    enqueue(command) {
      const id = genId();
      const target = readEditDocument(command);
      if (target !== null) bases.current.set(id, { ...target, base: readEditId(target.side, target.documentId) });
      queue.push({ id, kind: command.type, payload: command });
      void pump();
    },
    retry() {
      queue.retry();
      void pump();
    },
    drop() {
      queue.drop();
      const left = new Set(listUnsettled(queue.getState()).map((command) => command.id));
      for (const id of bases.current.keys()) if (!left.has(id)) bases.current.delete(id);
    },
  };
}
