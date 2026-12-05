// Send 탭 추천 카드의 가리키기(사용자 결정 2026-12-05 D20)와 목록이 늦게 나타나는 때(D19) - 화면 전용 규칙 하나. assign-board(글쇠 · 단추) ·
// recommend-list(카드)가 함께 읽고, 연결선(U3) · Preview(U7)는 assign-board가 내려 주는 가리킨 섹션을 읽는다.
// 첫 누르기(카드 · 1 · 2 · 3) = 가리킴, 같은 카드를 한 번 더 = 보내기. 가리킴은 그때 고른 대상(묶음 · 줄들의 열쇠 - subject) 하나에 매인다 - 고름이
// 바뀌면 풀리고(부르는 쪽이 버린다), 보내고 나면 풀리고(다음 첫 누르기는 다시 가리킴), 목록이 바뀌어(AI 순위 도착) 그 섹션이 빠지면 처음 모양(1을 가리킴)으로 돌아간다. 차례가 바뀌면 섹션을 따라간다(같은 번호여도
// 다른 섹션이면 처음 누른 것) - 사람이 보는 사이 바뀐 카드가 한 번에 보내지지 않게.
import type { RecommendCandidate } from "./api-assign";

/** 카드 수 - 숫자 글쇠 1 · 2 · 3과 같다(서버도 셋까지 보낸다) */
export const SUGGEST_LIMIT = 3;

/** 사람이 가리킨 카드 - 그때 고른 대상의 열쇠(묶음 · 줄 source 열쇠를 이은 글)와 그 섹션 */
export interface SuggestPointer {
  subject: string;
  nodeId: number;
}

export type SuggestPress = { action: "none" } | { action: "point"; pointer: SuggestPointer } | { action: "send"; candidate: RecommendCandidate };

/** 사람이 가리킨 카드의 차례 - 그 묶음에서 가리킨 섹션이 지금 카드(셋까지)에 있을 때만, 아니면 null */
export function findPointedIndex(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[]): number | null {
  if (pointer === null || subject === null || pointer.subject !== subject) return null;
  const index = candidates.slice(0, SUGGEST_LIMIT).findIndex((candidate) => candidate.node_id === pointer.nodeId);
  return index < 0 ? null : index;
}

/**
 * 보이는 가리킴(실선 테 · 글 3줄 · Enter 표시) - 사람이 가리킨 카드, 없으면 첫 카드. 이 고름에서 To-be Tree로 고른 섹션이 있으면(hasTreePick)
 * Enter가 그 섹션으로 가니 카드는 가리키지 않는다(가리킨 카드가 나무 고름보다 나중이면 그 카드다 - 나무를 누르면 가리킴이 풀린다)
 */
export function readShownPointer(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[], hasTreePick: boolean): number | null {
  const pointed = findPointedIndex(pointer, subject, candidates);
  if (pointed !== null) return pointed;
  return hasTreePick || candidates.length === 0 ? null : 0;
}

/** 보이는 가리킴의 섹션 - 연결선(U3) · Preview(U7)가 따라갈 값. 가리킨 카드가 없으면 null */
export function readPointedNodeId(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[], hasTreePick: boolean): number | null {
  const shown = readShownPointer(pointer, subject, candidates, hasTreePick);
  return shown === null ? null : candidates[shown].node_id;
}

/** 카드 누르기 · 숫자 글쇠 - 가리킨 그 카드면 보내고, 아니면 가리킨다. 추천을 다시 받는 중이면(보이는 카드가 낡았을 수 있다) 아무것도 하지 않는다 */
export function pressSuggestion(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[], index: number, isLoading: boolean): SuggestPress {
  const candidate = index < SUGGEST_LIMIT ? candidates[index] : undefined;
  if (isLoading || subject === null || candidate === undefined) return { action: "none" };
  if (findPointedIndex(pointer, subject, candidates) === index) return { action: "send", candidate };
  return { action: "point", pointer: { subject, nodeId: candidate.node_id } };
}

/** ↑ · ↓ - 보이는 가리킴에서 한 칸(끝에서 멈춘다). 가리킨 카드가 없으면 ↓는 첫 카드, ↑는 끝 카드부터. 옮길 카드가 없거나 다시 받는 중이면 null */
export function stepSuggestion(
  pointer: SuggestPointer | null,
  subject: string | null,
  candidates: readonly RecommendCandidate[],
  delta: 1 | -1,
  hasTreePick: boolean,
  isLoading: boolean,
): SuggestPointer | null {
  const cards = candidates.slice(0, SUGGEST_LIMIT);
  if (isLoading || subject === null || cards.length === 0) return null;
  const shown = readShownPointer(pointer, subject, cards, hasTreePick);
  const next = shown === null ? (delta > 0 ? 0 : cards.length - 1) : Math.min(cards.length - 1, Math.max(0, shown + delta));
  return { subject, nodeId: cards[next].node_id };
}

/**
 * 묶음을 바꾼 뒤 추천 목록이 나타나기까지(ms, D19) - 머리 · 묶음 글 · 보낸 곳 · SUGGESTED 칸 머리는 바로 뜨고 목록 자리에서 점 넷이 움직이다 이만큼 뒤에
 * 목록이 페이드로 나타난다. 보낸 묶음은 보낸 곳을 먼저 읽게 길게, 안 보낸 묶음은 고르기를 막지 않게 짧게. 추천 응답(AI 순위 포함)을 기다리는 동안은
 * 점이 계속 움직이고 이 시간은 답이 온 때부터 센다(기다린 만큼 더). 늘리면 J로 훑을 때 목록이 늦게 보이고, 0이면 점 없이 바로 보인다.
 * 움직임 줄이기(prefers-reduced-motion)에서는 CSS가 점을 빼고 목록을 바로 보인다(styles/assign.css)
 */
export const SUGGEST_REVEAL_MS = { sent: 600, unsent: 150 } as const;

export function readRevealDelay(isSent: boolean): number {
  return isSent ? SUGGEST_REVEAL_MS.sent : SUGGEST_REVEAL_MS.unsent;
}
