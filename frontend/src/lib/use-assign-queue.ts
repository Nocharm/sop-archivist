// 배정 화면의 쓰기 줄 - 저장 · 되돌리기 · 문단 조작을 누른 차례대로 하나씩 보낸다(lib/command-queue.ts). 명령은 누른 때의 대상을 품고, 보낼 때 화면이
// 보고 있는 매핑의 revision(readRevision)을 싣는다. 응답이 오기 전에 화면이 먼저 보일 것(보낸 대상의 칩)은 줄 선 명령에서 읽는다(착수 결정 K2).
// - 받아들여짐: 응답(바뀐 행 · 다시 푼 문단)을 화면 상태에 넣는다.
// - 거절(4xx, revision 어긋남 제외): 그 명령만 버리고 알린다 - 줄 선 명령이 사라지면 그 칩의 낙관 표시도 사라진다. 뒤의 명령은 이어 간다.
//   화면이 다시 읽어야 하는 거절이면(되돌리기 거절 · 지워진 대상) 그 읽기가 끝난 뒤에 다음 명령을 보낸다 - 뒤 명령의 응답을 늦게 온 읽기가 덮지 않게.
// - revision 어긋남(409 revision_conflict): 매핑 저장은 세 읽기를 다시 하고 알린 뒤 그 명령부터 새 revision으로 이어 보낸다(K1 · N9-R12).
//   문단 조작 · 문단 되돌리기는 다시 보내지 않는다 - 거절처럼 버리고 다시 읽어 알린다(B3): 새 revision을 붙여 다시 보내면 사람이 보지 못한 남의 조작 위에 앉는다.
// - 보내지 못함(끊김 · 5xx): 멈추고 다시 시도 · 버리기를 기다린다.
// 문단 조작도 같은 줄에 선다 - 조작도 묶음 revision을 올리므로 매핑 저장과 섞여 나가면 서로 어긋난다. 되돌리기(Ctrl+Z)는 이 화면에서 마지막으로
// 받아들여진 쓰기를 되돌린다: 그것이 문단 조작이면 그 문서의 마지막 조작(POST /paragraph-edits/undo), 아니면 매핑 저장(lib/paragraph-model.ts의 차례 기억).
// 문단이 지워져 매핑이 지워지는 조작은 서버가 쓰지 않고(applied: false) 지울 수를 보낸다 - 화면이 확인 창을 띄우고, 확인하면 confirm을 실어 다시 줄에 세운다.
// 표 · 그림 게이트 보내기(object_send)는 오브젝트 만들기 + 매핑 저장이 서버 쓰기 하나라 차례 기억도 한 칸(object_send)이고 Ctrl+Z 한 번이 POST /object-sends/undo다.
// 다시 하기(Ctrl+Y, 사용자 결정 2026-12-14): 차례 칸마다 그 쓰기를 낸 명령을 기억해 두고, 되돌리면 그 명령을 다시 하기 차례에 쌓는다. Ctrl+Y는 이 줄에 자리
// ({type:"redo"})를 세우고, 그 자리가 나갈 차례에 다시 하기 차례의 맨 위 명령을 보낸다(lib/redo-model.ts buildRedoCommand) - 서버가 처음처럼 다시 판정한다.
// 누를 때 고르면 아직 답이 오지 않은 되돌리기 · 새 쓰기를 건너뛰어 차례가 틀어진다(검토 M1). 새로 한 쓰기가 받아들여지면 다시 하기 차례는 빈다.
"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ApiError } from "./api";
import { replaceJustifications, saveMappings, sendExactMatches, undoMappings, type MappingWrite } from "./api-assign";
import { postObjectSend, postParagraphEdit, undoObjectSend, undoParagraphEdit, type ObjectSendResult, type ParagraphEditResult, type Side } from "./api-paragraphs";
import type { AssignCommand } from "./assign-model";
import { classifyFailure, createCommandQueue, listUnsettled, shouldHalt, type QueueState, type QueuedCommand } from "./command-queue";
import { genId } from "./id";
import type { UndoEntry } from "./paragraph-model";
import { createUndoBook, type WriteVia } from "./redo-model";

export interface AssignQueueHandlers {
  /** 화면이 보고 있는 매핑의 revision - 보낼 때 읽는다(묶음 캐시의 값이 아니다) */
  readRevision: () => number | null;
  /** 받아들여진 쓰기의 응답 - via는 새로 한 것 · 되돌리기 · 다시 하기 */
  onWrite: (write: MappingWrite, command: AssignCommand, via: WriteVia) => void;
  /** 문단 조작 · 문단 되돌리기의 응답 - applied면 화면이 그 쪽의 문단과 매핑을 다시 읽고, 아니면(확인을 기다린다) 확인 창을 띄운다. 약속을 돌려주면 줄이 기다린다 */
  onParagraph: (result: ParagraphEditResult, command: ParagraphCommand, via: WriteVia) => void | Promise<void>;
  /** 게이트 보내기 · 그 되돌리기의 응답 - 화면이 result.objects의 쪽(들) 문단과 매핑을 다시 읽는다. 약속을 돌려주면 줄이 기다린다 */
  onObjects: (result: ObjectSendResult, command: ObjectsCommand, via: WriteVia) => void | Promise<void>;
  /** 다른 사람이 먼저 고쳤다 - 다시 읽고(끝날 때까지 기다린다) 알린다 */
  onConflict: () => Promise<void>;
  /** 서버가 거절했다 - 알린다(칩은 명령이 줄에서 빠지며 되돌아간다). 되돌리기 거절처럼 화면이 낡았을 수 있으면 다시 읽고, 그 약속을 돌려주면 줄이 기다린다 */
  onRefused: (error: unknown, command: AssignCommand) => void | Promise<void>;
  /** 정해 둔 쓰기를 되돌리려 했는데(undo.expect) 그 뒤에 다른 쓰기가 받아들여졌다 - 보내지 않았다, 알린다 */
  onStaleUndo: () => void;
  /** 다시 하기 자리가 나갈 차례에 다시 할 것이 없다(그새 새 쓰기가 받아들여져 차례가 비었다) - 알린다 */
  onNothingToRedo: () => void;
}

/** 응답을 넘길 때의 문단 명령 - Ctrl+Z가 고른 문단 되돌리기도 어느 쪽 · 어느 문서였는지 함께 */
export type ParagraphCommand = Extract<AssignCommand, { type: "paragraph_edit" }> | { type: "paragraph_undo"; side: Side; documentId: number };

/** 응답을 넘길 때의 게이트 명령 - Ctrl+Z가 고른 게이트 되돌리기도 */
export type ObjectsCommand = Extract<AssignCommand, { type: "object_send" }> | { type: "object_undo" };

export interface AssignQueue {
  state: QueueState<AssignCommand>;
  /** 아직 끝나지 않은 명령(나간 것 · 멈춘 것 · 기다리는 것) - 낙관 표시의 재료 */
  unsettled: readonly AssignCommand[];
  /** asRedo - 다시 하기가 이어 보내는 명령(다시 하기에서 뜬 확인 창의 확인) - 다시 하기 차례를 비우지 않는다 */
  enqueue: (command: AssignCommand, options?: { asRedo?: boolean }) => void;
  /** 줄이 빌 때까지 기다린다 - 멈췄으면 사람이 고를 때까지 가지 않으니 바로 풀린다 */
  waitSettled: () => Promise<void>;
  /** 멈춘 명령을 다시 보낸다 */
  retry: () => void;
  /** 멈춘 것과 기다리는 것을 버린다 */
  drop: () => void;
  /** 지금 Ctrl+Z가 되돌릴 차례 칸 - 알림의 Undo가 그 쓰기만 되돌리도록 undo.expect에 싣는다(같은 칸인지는 객체로 견준다) */
  peekUndoEntry: () => UndoEntry;
  /** 지금 되돌리기를 세우면 바닥 시트의 표에서 쓴 것이 되돌려지나 - 줄에 남은 쓰기 · 되돌리기까지 셈에 넣는다 */
  willUndoSheet: () => boolean;
  /** Ctrl+Y - 다시 하기 자리를 줄에 세운다(무엇을 다시 할지는 앞의 쓰기가 끝난 뒤에 고른다). 줄이 비었고 다시 할 것도 없으면 false */
  redo: () => boolean;
  /** 다시 하기에서 뜬 확인 창을 취소했다 - 그 명령을 다시 하기 차례로 돌려 둔다(검토 L8) */
  restoreRedo: (command: AssignCommand) => void;
  /** 지금 누르면 바로 다시 한다 - 줄이 비었고 다시 할 것이 있다 */
  canRedo: boolean;
  /** 앞의 쓰기를 기다린다 - 되돌리기 · 다시 하기가 줄에 있거나 다시 할 것이 있는데 쓰기가 남았다. Redo 단추는 흐린 채 기다린다고 알린다(누르면 줄에 선다) */
  isRedoWaiting: boolean;
}

function readFailure(error: unknown): { status: number | null; code: string | null } {
  if (!(error instanceof ApiError)) return { status: null, code: null };
  return { status: error.status, code: error.rule?.code ?? null };
}

/** 매핑 되돌리기가 게이트 보내기 안의 저장이라 거절됐다(검토 F5 - 다시 들어와 차례 기억이 빈 화면) - 그 게이트를 통째로 되돌린다 */
function isObjectSendSave(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.rule?.code === "undo_conflict" && error.rule.reason === "object_send";
}

/** 문단 되돌리기를 기억에서 뺄 거절 - 되돌릴 것이 없거나 남의 조작이 뒤에 있다(다음 Ctrl+Z는 그 앞의 쓰기로 간다). revision 어긋남은 다시 읽으면 되돌릴 수 있어 남긴다 */
const UNDO_GONE_CODES: ReadonlySet<string | null> = new Set(["undo_conflict", "nothing_to_undo"]);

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
  // 이 화면에서 받아들여진 쓰기의 차례와 되돌린 것의 차례 - Ctrl+Z가 마지막 쓰기를 되돌리고 Ctrl+Y가 마지막으로 되돌린 것을 다시 보낸다(lib/redo-model.ts).
  // 다시 할 것의 수는 Redo 단추가 그리므로 상태로도 둔다
  const [book] = useState(createUndoBook);
  const [redoCount, setRedoCount] = useState(0);
  // 보냈지만 답을 받지 못한 명령(끊김 · 5xx로 멈춤) - 서버에서는 이미 됐을 수 있다. 그 되돌리기를 다시 보내 409면 된 것으로 본다(검토 F7 - 두 번 되돌리지 않게)
  const unanswered = useRef(new Set<string>());

  // 차례 기억에 이미 적혔는데 화면이 다시 읽기를 기다리느라 줄에 남은 명령 - willUndoSheet가 두 번 세지 않게
  const booked = useRef<string | null>(null);

  type Outcome =
    | { kind: "mapping"; write: MappingWrite }
    | { kind: "paragraph"; result: ParagraphEditResult; command: ParagraphCommand }
    | { kind: "objects"; result: ObjectSendResult; command: ObjectsCommand };

  async function send(payload: Exclude<AssignCommand, { type: "redo" }>): Promise<Outcome> {
    const revision = latest.current.readRevision();
    if (revision === null) throw new Error("mappings are not loaded");
    if (payload.type === "save") return { kind: "mapping", write: await saveMappings(bundleId, { revision, ops: payload.ops }) };
    // Batch 보내기도 매핑 저장 한 번이다 - 받아들여지면 차례 기억에 매핑 저장으로 적혀 Ctrl+Z 한 번이 모두 되돌린다
    if (payload.type === "exact_send") return { kind: "mapping", write: await sendExactMatches(bundleId, { revision, ...payload.params, items: [...payload.items] }) };
    // 사유 일괄 바꾸기도 매핑 저장 한 번(apply_mapping_ops) - Ctrl+Z 한 번이 모두 되돌린다
    if (payload.type === "justification_replace") return { kind: "mapping", write: await replaceJustifications(bundleId, { revision, from: payload.from, to: payload.to }) };
    if (payload.type === "paragraph_edit") return { kind: "paragraph", result: await postParagraphEdit(bundleId, { ...payload.input, base_revision: revision }), command: payload };
    // 게이트 보내기 - 오브젝트 만들기 + 매핑 저장이 서버 쓰기 하나라 Ctrl+Z도 한 번(object_send 칸)
    if (payload.type === "object_send") return { kind: "objects", result: await postObjectSend(bundleId, { revision, objects: payload.objects, ops: payload.save.ops }), command: payload };
    const target = book.peekUndo();
    if (target.kind === "mapping") {
      try {
        return { kind: "mapping", write: await undoMappings(bundleId, revision) };
      } catch (error) {
        if (!isObjectSendSave(error)) throw error;
        return { kind: "objects", result: await undoObjectSend(bundleId, revision), command: { type: "object_undo" } };
      }
    }
    if (target.kind === "object_send") return { kind: "objects", result: await undoObjectSend(bundleId, revision), command: { type: "object_undo" } };
    const undo: ParagraphCommand = { type: "paragraph_undo", side: target.side, documentId: target.documentId };
    return { kind: "paragraph", result: await undoParagraphEdit(bundleId, { document_id: target.documentId, base_revision: revision }), command: undo };
  }

  /** 받아들여진 쓰기를 차례 기억에 적는다 - 바뀐 것이 없는 쓰기 · 확인을 기다리는 조작은 되돌릴 것도 없다 */
  function remember(payload: AssignCommand, outcome: Outcome): void {
    if (payload.type === "undo") {
      if (outcome.kind !== "paragraph" || outcome.result.applied) book.takeUndone(outcome.kind);
    } else if (isWritten(outcome)) {
      book.recordWrite(listUndoEntries(payload, outcome), payload);
    }
    setRedoCount(book.countRedo());
  }

  /** 받아들여진 쓰기의 차례 칸 - 문단 조작은 기록마다 한 칸(제목 대체는 둘이라 Ctrl+Z 한 번이 나누기만 남긴다) */
  function listUndoEntries(payload: AssignCommand, outcome: Outcome): UndoEntry[] {
    if (outcome.kind === "objects") return [{ kind: "object_send", sides: outcome.result.objects.map((item) => item.side) }];
    if (outcome.kind === "mapping" || payload.type !== "paragraph_edit") return [{ kind: "mapping" }];
    return Array.from({ length: Math.max(1, outcome.result.edits) }, () => ({ kind: "paragraph", documentId: payload.input.document_id, side: payload.side }));
  }

  /** 서버에 무엇을 썼나 - 바뀐 것이 없는 저장 · 확인을 기다리는 조작 · 쓴 기록이 없는 조작(같은 줄을 빠르게 두 번 숨김, 검토 F1)은 되돌릴 것도 없다 */
  function isWritten(outcome: Outcome): boolean {
    if (outcome.kind === "objects") return true;
    if (outcome.kind === "mapping") return outcome.write.changed;
    return outcome.result.applied && outcome.result.edit_id !== null;
  }

  /** 다시 보내지 않을 어긋남인가 - 문단 조작 · 게이트 보내기와 그 되돌리기의 409(B3 - 구조가 바뀌는 쓰기는 사람이 보지 못한 남의 조작 위에 앉지 않게) */
  function isParagraphWrite(payload: AssignCommand): boolean {
    return payload.type === "paragraph_edit" || payload.type === "object_send" || (payload.type === "undo" && book.peekUndo().kind !== "mapping");
  }

  /** 줄의 명령이 실제로 보낼 것 - 다시 하기 자리는 지금 다시 하기 차례의 맨 위(없으면 null) */
  function resolvePayload(command: QueuedCommand<AssignCommand>): Exclude<AssignCommand, { type: "redo" }> | null {
    const payload = command.payload;
    if (payload.type !== "redo") return payload;
    const top = book.peekRedo();
    return top === null || top.type === "redo" ? null : top;
  }

  async function pump(): Promise<void> {
    const command = queue.take();
    if (command === null) return;
    const isRedoSlot = command.payload.type === "redo";
    const payload = resolvePayload(command);
    if (payload === null) {
      latest.current.onNothingToRedo();
      queue.settle(command.id);
      void pump();
      return;
    }
    if (payload.type === "undo" && payload.expect !== undefined && book.peekUndo() !== payload.expect) {
      latest.current.onStaleUndo();
      queue.settle(command.id);
      void pump();
      return;
    }
    // 바닥 시트의 Ctrl+Z - 누른 뒤 앞의 쓰기가 거절되는 등으로 맨 위가 달라졌으면 다른 매핑을 되돌리지 않고 버린다
    if (payload.type === "undo" && payload.onlySheet === true && !book.willUndoSheet([])) {
      queue.settle(command.id);
      void pump();
      return;
    }
    try {
      const outcome = await send(payload);
      if (isRedoSlot) book.popRedo();
      remember(payload, outcome);
      booked.current = command.id;
      const via: WriteVia = payload.type === "undo" ? "undo" : book.isRedo(payload) ? "redo" : "do";
      // 응답을 넣은 다음에 줄에서 뺀다 - 낙관 칩이 사라지는 그 렌더에 서버가 푼 칩이 이미 있다
      if (outcome.kind === "mapping") latest.current.onWrite(outcome.write, payload, via);
      else if (outcome.kind === "objects") await latest.current.onObjects(outcome.result, outcome.command, via);
      else await latest.current.onParagraph(outcome.result, outcome.command, via);
      conflictRuns.current.delete(command.id);
      unanswered.current.delete(command.id);
      queue.settle(command.id);
    } catch (error) {
      const { status, code } = readFailure(error);
      if (payload.type === "undo" && status === 409 && unanswered.current.has(command.id)) {
        // 답을 못 받은 되돌리기를 다시 보냈더니 어긋남 - 처음 것이 이미 됐다. 차례에서 빼고 다시 읽는다(또 보내면 그 앞의 쓰기까지 되돌린다)
        unanswered.current.delete(command.id);
        book.takeUndone(null);
        booked.current = command.id;
        setRedoCount(book.countRedo());
        await latest.current.onConflict();
        queue.settle(command.id);
        void pump();
        return;
      }
      const isParagraph = isParagraphWrite(payload);
      const failure = isParagraph && status === 409 ? "refused" : classifyFailure(status, code);
      const runs = failure === "conflict" ? (conflictRuns.current.get(command.id) ?? 0) + 1 : 0;
      if (shouldHalt(failure, runs)) {
        conflictRuns.current.delete(command.id);
        if (failure === "broken") unanswered.current.add(command.id);
        queue.fail(command.id, error instanceof Error ? error.message : String(error));
        return;
      }
      if (failure === "conflict") {
        conflictRuns.current.set(command.id, runs);
        await latest.current.onConflict();
        queue.requeue(command.id);
      } else {
        // 거절된 되돌리기는 차례 기억에서 뺀다 - 같은 것을 끝없이 다시 되돌리려 들지 않게(다음 Ctrl+Z는 그 앞의 쓰기로 간다).
        // 문단 되돌리기가 revision 어긋남으로 막혔으면 남긴다 - 다시 읽은 뒤에는 아직 내 조작이라 되돌릴 수 있다
        if (payload.type === "undo" && (!isParagraph || UNDO_GONE_CODES.has(code))) book.dropUndo();
        // 거절된 다시 하기는 차례에서 뺀다 - 다음 Ctrl+Y는 그 앞의 것으로
        if (isRedoSlot) {
          book.popRedo();
          setRedoCount(book.countRedo());
        }
        booked.current = command.id;
        await latest.current.onRefused(error, payload);
        queue.settle(command.id);
      }
    }
    void pump();
  }

  const pending = listUnsettled(state);
  return {
    state,
    unsettled: pending.map((command) => command.payload),
    enqueue(command, options) {
      if (options?.asRedo === true) book.markRedo(command);
      queue.push({ id: genId(), kind: command.type, payload: command });
      void pump();
    },
    waitSettled: () =>
      new Promise((resolve) => {
        const check = () => {
          const now = queue.getState();
          if (now.halted === null && listUnsettled(now).length > 0) return;
          stop();
          resolve();
        };
        const stop = queue.subscribe(check);
        check();
      }),
    retry() {
      queue.retry();
      void pump();
    },
    drop() {
      queue.drop();
    },
    peekUndoEntry: book.peekUndo,
    willUndoSheet: () => book.willUndoSheet(listUnsettled(queue.getState()).filter((command) => command.id !== booked.current).map((command) => command.payload)),
    redo() {
      if (listUnsettled(queue.getState()).length === 0 && book.countRedo() === 0) return false;
      queue.push({ id: genId(), kind: "redo", payload: { type: "redo" } });
      void pump();
      return true;
    },
    restoreRedo(command) {
      book.restoreRedo(command);
      setRedoCount(book.countRedo());
    },
    canRedo: pending.length === 0 && redoCount > 0,
    isRedoWaiting: pending.length > 0 && (redoCount > 0 || pending.some((command) => command.payload.type === "undo" || command.payload.type === "redo")),
  };
}
