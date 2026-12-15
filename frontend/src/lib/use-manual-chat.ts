// 설명서 채팅의 대화 - 이 탭의 기억에만 둔다(창을 닫았다 열어도 남고, 새로 고치면 사라진다). 서버는 질문 · 답을 남기지 않는다(사용자 결정 2026-12-14).
// 창(components/manual-chat/manual-chat-window.tsx)은 닫으면 사라지므로 대화를 여기 둔다 - 묻는 중에 닫아도 온 답이 다음에 열 때 보인다.
"use client";

import { useSyncExternalStore } from "react";

import type { ManualAskAnswer } from "./api-manual";
import type { Side } from "./api-paragraphs";
import type { FloatRect } from "./preview-model";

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

// --- 여닫기 - 상단 바 단추 · Ctrl+/ 말고도 배정 화면의 문단 메뉴 · 막힘 알림이 연다(사용자 결정 2026-12-16 S2)

/** 묻는 문단 - 줄에서 열었으면 그 줄 수도 */
export interface ManualAskSubject {
  side: Side;
  paragraphId: number;
  nLines: number;
}

export interface ManualAskFrom {
  subject?: ManualAskSubject;
  /** 막힘 알림의 글 */
  notice?: string;
  /** 창이 비켜 설 자리 - 묻는 문단을 덮지 않게 */
  avoid?: FloatRect;
  /** 열 때의 화면 고름 - 고름이 바뀌면 그 문단 · 알림은 더는 지금 상황이 아니다 */
  basis: readonly unknown[];
}

export interface ManualAsk extends ManualAskFrom {
  id: number;
  /** 열 때의 마지막 질문 - 그 뒤로 묻지 않았으면 지난 대화 밑에도 질문 제안을 보인다 */
  afterTurn: number;
  /** 고름이 한 번 바뀌었거나 화면을 떠났다 - 같은 고름(고른 것 없음은 늘 같은 값이다)으로 돌아와도 되살아나지 않는다 */
  isReleased: boolean;
}

interface ChatOpening {
  isOpen: boolean;
  /** 문단 · 알림에서 열었을 때만 - 단추 · 글쇠로 열면 null */
  ask: ManualAsk | null;
}

const CLOSED: ChatOpening = { isOpen: false, ask: null };
let opening: ChatOpening = CLOSED;
let nextAskId = 1;

function emitOpening(next: ChatOpening): void {
  opening = next;
  for (const listener of listeners) listener();
}

export function openManualChat(from?: ManualAskFrom): void {
  emitOpening({ isOpen: true, ask: from === undefined ? null : { ...from, id: nextAskId++, afterTurn: turns.at(-1)?.id ?? 0, isReleased: false } });
}

export function closeManualChat(): void {
  emitOpening(CLOSED);
}

export function toggleManualChat(): void {
  if (opening.isOpen) closeManualChat();
  else openManualChat();
}

export function readManualChatOpening(): ChatOpening {
  return opening;
}

export function useManualChatOpening(): ChatOpening {
  return useSyncExternalStore(subscribe, readManualChatOpening, () => CLOSED);
}

function isSameBasis(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, at) => Object.is(value, b[at]));
}

/** 문단 · 알림에서 연 것 - 그때의 고름(basis)이 지금과 같을 때만 */
export function readCurrentAsk(basis: readonly unknown[]): ManualAsk | null {
  const { ask } = opening;
  return ask === null || ask.isReleased || !isSameBasis(ask.basis, basis) ? null : ask;
}

/** 고름이 바뀌었으면(basis) 또는 화면을 떠났으면(null) 물음을 놓는다 - 창과 그 자리는 그대로 */
export function releaseAsk(basis: readonly unknown[] | null): void {
  const { ask } = opening;
  if (ask === null || ask.isReleased || (basis !== null && isSameBasis(ask.basis, basis))) return;
  emitOpening({ ...opening, ask: { ...ask, isReleased: true } });
}
