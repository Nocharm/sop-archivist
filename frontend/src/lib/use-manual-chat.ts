// 설명서 채팅의 대화 - 이 탭의 기억에만 둔다(창을 닫았다 열어도 남고, 새로 고치면 사라진다). 서버는 질문 · 답을 남기지 않는다(사용자 결정 2026-12-14).
// 창(components/manual-chat/manual-chat-window.tsx)은 닫으면 사라지므로 대화를 여기 둔다 - 묻는 중에 닫아도 온 답이 다음에 열 때 보인다.
"use client";

import { useSyncExternalStore } from "react";

import type { ManualAskAnswer } from "./api-manual";

export interface ChatTurn {
  id: number;
  question: string;
  /** 함께 보낸 지금 화면의 한 마디("7.3 수평 · Partial") - 보내지 않았으면 null */
  sentWith: string | null;
  answer: ManualAskAnswer | null;
  /** 요청 자체가 실패했다(망 · 422 등) - 보일 글 */
  error: string | null;
  /** 사람이 기다리기를 그만뒀다(취소 · Esc) - 오류가 아니라 알림으로 그린다 */
  isCancelled: boolean;
}

let turns: readonly ChatTurn[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(next: readonly ChatTurn[]): void {
  turns = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const EMPTY: readonly ChatTurn[] = [];

export function readTurns(): readonly ChatTurn[] {
  return turns;
}

export function useManualChatTurns(): readonly ChatTurn[] {
  return useSyncExternalStore(subscribe, readTurns, () => EMPTY);
}

/** 답을 기다리는 질문이 있다 - 한 번에 하나만 묻는다 */
export function isWaiting(list: readonly ChatTurn[]): boolean {
  return list.some((turn) => turn.answer === null && turn.error === null && !turn.isCancelled);
}

// 기다리는 질문의 요청을 끊는 손잡이 - 창을 닫았다 열어도 같은 것을 끊게 창 밖에 둔다(창을 닫는 것은 끊지 않는다 - 온 답이 다음에 열 때 보인다)
let asking: { id: number; controller: AbortController } | null = null;

/** 질문 한 줄을 더하고 그 id와 요청에 실을 signal */
export function addQuestion(question: string, sentWith: string | null = null): { id: number; signal: AbortSignal } {
  const id = nextId++;
  const controller = new AbortController();
  asking = { id, controller };
  emit([...turns, { id, question, sentWith, answer: null, error: null, isCancelled: false }]);
  return { id, signal: controller.signal };
}

/** 기다리는 질문을 끊는다(취소 · Esc · 지우기, v2.5.x 검토 L6) - 그 질문의 요청이 AbortError로 끝나고 부른 쪽이 그 줄을 맺는다 */
export function cancelAsking(): void {
  asking?.controller.abort();
  asking = null;
}

export function settleTurn(id: number, result: { answer: ManualAskAnswer } | { error: string } | { isCancelled: true }): void {
  if (asking?.id === id) asking = null;
  emit(turns.map((turn) => (turn.id === id ? { ...turn, ...result } : turn)));
}

export function clearTurns(): void {
  cancelAsking();
  emit([]);
}
