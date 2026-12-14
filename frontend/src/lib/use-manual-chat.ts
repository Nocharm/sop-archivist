// 설명서 채팅의 대화 - 이 탭의 기억에만 둔다(창을 닫았다 열어도 남고, 새로 고치면 사라진다). 서버는 질문 · 답을 남기지 않는다(사용자 결정 2026-12-14).
// 창(components/manual-chat/manual-chat-window.tsx)은 닫으면 사라지므로 대화를 여기 둔다 - 묻는 중에 닫아도 온 답이 다음에 열 때 보인다.
"use client";

import { useSyncExternalStore } from "react";

import type { ManualAskAnswer } from "./api-manual";

export interface ChatTurn {
  id: number;
  question: string;
  answer: ManualAskAnswer | null;
  /** 요청 자체가 실패했다(망 · 422 등) - 보일 글 */
  error: string | null;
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
  return list.some((turn) => turn.answer === null && turn.error === null);
}

/** 질문 한 줄을 더하고 그 id */
export function addQuestion(question: string): number {
  const id = nextId++;
  emit([...turns, { id, question, answer: null, error: null }]);
  return id;
}

export function settleTurn(id: number, result: { answer: ManualAskAnswer } | { error: string }): void {
  emit(turns.map((turn) => (turn.id === id ? { ...turn, ...result } : turn)));
}

export function clearTurns(): void {
  emit([]);
}
