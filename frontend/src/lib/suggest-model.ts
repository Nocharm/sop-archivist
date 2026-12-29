// Send 탭 추천 카드의 가리키기(사용자 결정 2026-12-05 D20)와 목록이 늦게 나타나는 때(D19) - 화면 전용 규칙 하나. assign-board(글쇠 · 단추) ·
// recommend-list(카드)가 함께 읽고, 연결선(U3) · Preview(U7)는 assign-board가 내려 주는 가리킨 To-be 문단을 읽는다.
// 숫자 글쇠는 첫 누르기 = 가리킴, 같은 글쇠 한 번 더 = 보내기. 마우스는 한 번 누르기 = 가리키기만, 두 번 누르기 = 보내기(사용자 결정 2026-12-16 - 이미 가리킨 카드를 누르면 바로 보내져 버렸다). 가리킴은 그때 고른 대상(문단 · 줄들의 열쇠 - subject) 하나에 매인다 - 고름이
// 바뀌면 풀리고(부르는 쪽이 버린다), 보내고 나면 풀리고(다음 첫 누르기는 다시 가리킴), 목록이 바뀌어(AI 순위 도착) 그 To-be 문단이 빠지면 처음 모양(1을 가리킴)으로 돌아간다. 차례가 바뀌면 To-be 문단을 따라간다(같은 번호여도
// 다른 To-be 문단이면 처음 누른 것) - 사람이 보는 사이 바뀐 카드가 한 번에 보내지지 않게.
import type { ParagraphStateName, RecommendCandidate, Recommendations } from "./api-assign";
import { listBodyLines, type ParagraphInfo } from "./paragraph-model";

/** 카드 수 - 숫자 글쇠 1 · 2 · 3과 같다(서버도 셋까지 보낸다) */
export const SUGGEST_LIMIT = 3;

/** 사람이 가리킨 카드 - 그때 고른 대상의 열쇠(문단 · 줄 source 열쇠를 이은 글)와 그 To-be 문단. lines면 카드 근거 줄의 줄 보내기 단추를 가리킨다(사용자 결정 2026-12-15 줄 추천 Q4 A,
 *  단추는 근거 줄에 올렸을 때만 뜬다 - 시안 2 · L 글쇠 없음) - Enter가 근거 줄로 보낸다. 서버가 줄 보내기를 낸 카드(can_send_lines)에서만 켜진다 */
export interface SuggestPointer {
  subject: string;
  targetId: number;
  lines?: boolean;
}

/** 이전에 보낸 곳 카드(Recheck)를 사람이 가리켰다 - 실제 To-be 문단 id와 겹치지 않는 SuggestPointer.targetId */
export const RECHECK_POINT = 0;

/** 카드의 어디를 눌렀나 - 카드 · 근거 줄의 줄 보내기 단추 · 숫자 글쇠(가리킨 그대로 보낸다) */
export type SuggestPart = "card" | "lines" | "key";

/** send의 lineIds - 줄 칸으로 보내면 그 근거 줄(줄 대상), 문단째면 null */
export type SuggestPress = { action: "none" } | { action: "point"; pointer: SuggestPointer } | { action: "send"; candidate: RecommendCandidate; lineIds: readonly number[] | null };

/** 사람이 가리킨 카드의 차례 - 그 문단에서 가리킨 To-be 문단이 지금 카드(셋까지)에 있을 때만, 아니면 null */
export function findPointedIndex(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[]): number | null {
  if (pointer === null || subject === null || pointer.subject !== subject) return null;
  const index = candidates.slice(0, SUGGEST_LIMIT).findIndex((candidate) => candidate.paragraph_id === pointer.targetId);
  return index < 0 ? null : index;
}

/**
 * 보이는 가리킴(실선 테 · 글 3줄 · Enter 표시) - 사람이 가리킨 카드, 없으면 첫 카드. 이 고름에서 To-be Tree로 고른 To-be 문단이 있으면(hasTreePick)
 * Enter가 그 To-be 문단으로 가니 카드는 가리키지 않는다(가리킨 카드가 나무 고름보다 나중이면 그 카드다 - 나무를 누르면 가리킴이 풀린다)
 */
export function readShownPointer(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[], hasTreePick: boolean): number | null {
  const pointed = findPointedIndex(pointer, subject, candidates);
  if (pointed !== null) return pointed;
  return hasTreePick || candidates.length === 0 ? null : 0;
}

/** 보이는 가리킴의 To-be 문단 - 연결선(U3) · Preview(U7)가 따라갈 값. 가리킨 카드가 없으면 null */
export function readPointedTargetId(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[], hasTreePick: boolean): number | null {
  const shown = readShownPointer(pointer, subject, candidates, hasTreePick);
  return shown === null ? null : candidates[shown].paragraph_id;
}

/** 그 카드가 줄 칸을 내나 - 서버가 긴 문단이라 정했고(can_send_lines, 판정은 서버 section_rank.can_send_reason_lines 하나) 근거 줄이 있다 */
export function hasLineSlot(candidate: RecommendCandidate): boolean {
  return candidate.can_send_lines === true && (candidate.reason_line_ids?.length ?? 0) > 0;
}

/** 사람이 가리킨 줄 칸의 근거 줄 - Enter · 숫자 글쇠 · Also가 그 줄로 보낸다(줄 대상). 줄 칸을 가리키지 않았으면 null(문단째) */
export function readPointedLines(pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[]): readonly number[] | null {
  const index = findPointedIndex(pointer, subject, candidates);
  if (index === null || pointer?.lines !== true || !hasLineSlot(candidates[index])) return null;
  return candidates[index].reason_line_ids ?? null;
}

/**
 * 카드 누르기 · 줄 칸 누르기 · 숫자 글쇠 - 숫자 글쇠(key)는 가리킨 카드면 가리킨 그대로(줄 칸이면 줄로) 보내고, 아니면 가리킨다. 마우스(card · lines)는 두 번 누르기(isDouble)일 때만 보낸다 -
 * 그 첫 누르기가 가리킨 그대로일 때만이라, 두 누르기 사이에 목록이 바뀌었으면 보내지 않고 가리킨다.
 * 줄 칸을 가리킨 카드의 카드를 누르면 문단째로 바꿔 가리키고, 그 반대도 같다(보내지 않는다). 추천을 다시 받는 중이면(보이는 카드가 낡았을 수 있다) 아무것도 하지 않는다
 */
export function pressSuggestion(
  pointer: SuggestPointer | null, subject: string | null, candidates: readonly RecommendCandidate[], index: number, isLoading: boolean, part: SuggestPart = "key", isDouble = false,
): SuggestPress {
  const candidate = index < SUGGEST_LIMIT ? candidates[index] : undefined;
  if (isLoading || subject === null || candidate === undefined) return { action: "none" };
  if (part === "lines" && !hasLineSlot(candidate)) return { action: "none" };
  const isPointed = findPointedIndex(pointer, subject, candidates) === index;
  const pointedLines = isPointed ? readPointedLines(pointer, subject, candidates) : null;
  if (isPointed && (part === "key" || (isDouble && (part === "lines") === (pointedLines !== null)))) return { action: "send", candidate, lineIds: pointedLines };
  return { action: "point", pointer: part === "lines" ? { subject, targetId: candidate.paragraph_id, lines: true } : { subject, targetId: candidate.paragraph_id } };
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
  return { subject, targetId: cards[next].paragraph_id };
}

/**
 * 문단을 바꾼 뒤 추천 목록이 나타나기까지(ms, D19 · 사용자 요청 2026-12-05 P4로 0.6 · 0.15초에서 늘림) - 머리 · 문단 글 · 보낸 곳 · SUGGESTED 칸 머리는 바로 뜨고
 * 목록 자리에서 점 넷이 움직이다 이만큼 뒤에 목록이 페이드로 나타난다. 보낸 문단은 보낸 곳을 먼저 읽게 길게, 안 보낸 문단은 짧게. 추천 응답이나 이 문단의
 * AI 순위(isAiRankWaiting)를 기다리는 동안은 점이 계속 움직이고 이 시간은 답이 온 때부터 센다(기다린 만큼 더). 늘리면 J로 훑을 때 목록이 늦게 보이고,
 * 0이면 점 없이 바로 보인다. 움직임 줄이기(prefers-reduced-motion)에서는 CSS가 점을 빼고 목록을 바로 보인다(styles/assign.css)
 */
export const SUGGEST_REVEAL_MS = { sent: 900, unsent: 400 } as const;

export function readRevealDelay(isSent: boolean): number {
  return isSent ? SUGGEST_REVEAL_MS.sent : SUGGEST_REVEAL_MS.unsent;
}

/**
 * 고른 문단의 AI 순위를 이만큼(ms) 기다리면 "글자 추천 먼저 보기" 단추가 뜬다 - 목록은 저절로 바뀌지 않는다(사용자 결정 2026-12-16: AI가 다 본 뒤에
 * 보인다. 전에는 이때 글자 추천으로 떨어졌다). 늘리면 느린 AI에서 빠져나갈 길이 늦게 뜨고, 줄이면 평소의 기다림에도 단추가 보인다
 */
export const AI_RANK_WAIT_MS = 20_000;

export interface AiRankWaitInput {
  /** 추천 응답의 ai.state(덩이 전체) - off면 AI가 꺼져 있다 */
  aiState: Recommendations["ai"]["state"];
  /** 서버가 이 문단의 AI 순위 작업이 대기 · 실행 중이라고 했다(items[].ai_pending) - 문단 하나의 판정은 서버 값이다 */
  isParagraphPending: boolean;
  /** 저장 · 거름이 바뀌어 다시 받는 중 - 보이는 것은 앞 답이라, 그 목록을 보였다가 AI 순위로 바꿔 그리지 않게 기다린다 */
  isRefreshing: boolean;
  /** 사람이 이미 보낸 문단(배정됐거나 보내는 중) - AI 순위가 와도 목록을 바꾸지 않으니(N12-R11) 기다리지 않는다. Get suggestions를 누른 문단은 거짓으로 준다 */
  isSent: boolean;
  /** 추천 받기가 실패했다 */
  failed: boolean;
  /** 사람이 "글자 추천 먼저 보기"를 눌렀다 */
  isSkipped: boolean;
}

/**
 * 고른 문단의 AI 순위를 기다리는가(사용자 요청 2026-12-05 P4) - 참이면 SUGGESTED 칸은 목록 대신 점 넷과 "AI ranking…"만 보이고, 1 · 2 · 3이 아무것도 하지 않고
 * Enter · Ctrl+Enter · Assign · Also는 나무에서 고른 To-be 문단이 있을 때만 보낸다(assign-keys.isHeldWhileAiRanks · assign-model.pickEnterTarget, 사용자 요청 2026-12-06). AI가 꺼졌거나 실패했거나 사람이 글자 추천을 먼저 보겠다고 하면 글 추천 목록이다
 */
export function isAiRankWaiting({ aiState, isParagraphPending, isRefreshing, isSent, failed, isSkipped }: AiRankWaitInput): boolean {
  if (aiState === "off" || isSent || failed || isSkipped) return false;
  return isRefreshing || (aiState === "pending" && isParagraphPending);
}

// --- 보낸 문단은 눌러야 받는다(사용자 요청 2026-12-06) ---

/** 저장된 대상이 있는 문단의 서버 상태(read_paragraph_state) - To-be 문단이든 Deleted든 사람이 이미 정했으니 추천을 저절로 받지 않는다 */
const SAVED_STATES: ReadonlySet<ParagraphStateName> = new Set(["assigned", "split", "partial"]);

/**
 * 이 문단은 추천을 저절로 받나 - 저장된 대상이 없는 문단(unassigned · 내용 줄이 없는 empty · 아직 읽지 못한 문단)만. 저장된 대상이 있으면 추천 선 · 목록 없이
 * Send 탭에 Get suggestions 단추만 두고, 덩이를 물을 때도 뺀다(filterSuggestPage). 판정은 서버가 보낸 상태 그대로다(보내는 중인 문단은 아직 저절로)
 */
export function isSuggestAuto(state: ParagraphStateName | undefined): boolean {
  return state === undefined || !SAVED_STATES.has(state);
}

/**
 * Get suggestions를 누른 문단(받은 추천을 보일 문단)의 다음 값 - 렌더마다 머리 문단(Send 탭 머리)으로 맞춘다. 저절로 받는 문단에 커서가 오면 그 문단이 되어
 * 그 문단에 머무는 동안 보내도(줄만 보내 Partial이 돼도) 목록이 남는다. 보낸 문단이면 누른 그 문단일 때만 남고, 다른 문단에 가면 풀린다(돌아오면 다시 단추)
 */
export function readSuggestAsked(asked: number | null, headParagraphId: number | null, isHeadAuto: boolean): number | null {
  if (headParagraphId === null) return null;
  if (isHeadAuto) return headParagraphId;
  return asked === headParagraphId ? asked : null;
}

/** 머리 문단의 추천을 보이나 - 저절로 받는 문단이거나 Get suggestions를 누른 문단. 거짓이면 목록 · 추천 선 · To-be 밝힘 · 숫자 글쇠에 추천이 없다 */
export function isSuggestShown(asked: number | null, headParagraphId: number | null, isHeadAuto: boolean): boolean {
  return headParagraphId !== null && (isHeadAuto || asked === headParagraphId);
}

/** 추천을 물을 문단 - 덩이(assign-model.pickRecommendPage)에서 저절로 받지 않는 문단을 뺀다(Get suggestions를 누른 문단은 남긴다). 차례는 그대로 */
export function filterSuggestPage(page: readonly number[], isAuto: (paragraphId: number) => boolean, asked: number | null): number[] {
  return page.filter((paragraphId) => paragraphId === asked || isAuto(paragraphId));
}

export interface FocusTellInput {
  focusParagraphId: number | null;
  aiState: Recommendations["ai"]["state"] | null;
  candidates: readonly RecommendCandidate[] | undefined;
  isSent: boolean;
  /** 그 문단 안 줄을 골랐다 - 보이는 추천은 줄의 것이다 */
  isLinePicked: boolean;
}

/**
 * 머문 문단을 서버에 알려 그 문단의 AI 작업을 사람 순위로 올릴까 - AI가 켜졌고 후보가 왔는데 AI가 보탠 것이 없고 보내지 않은 문단만.
 * 줄을 골랐으면 알리지 않는다 - 보이는 것은 줄의 추천이라 문단 작업이 줄 작업과 사람 순위를 다툰다(v2.5.x 검토 L3)
 */
export function shouldTellFocus({ focusParagraphId, aiState, candidates, isSent, isLinePicked }: FocusTellInput): boolean {
  if (focusParagraphId === null || isLinePicked || isSent || aiState === null || aiState === "off" || candidates === undefined) return false;
  return !candidates.some((candidate) => candidate.basis.includes("ai"));
}

/**
 * AI 순위가 끝나 같은 덩이를 다시 받았을 때 보일 답 - 고른 문단이 받아 둔 옛 답(ai_stale)을 보이는 중이면 그 문단의 항목은 앞의 것 그대로 둔다
 * (사용자 결정 2026-12-19: 옛 답을 기다림 없이 보이되, 보고 있는 목록을 새 답으로 갈아 끼우지 않는다 - v2.5.64와 같은 까닭). 새 답은 그 문단을 떠난 뒤의
 * 다음 받기에 들어온다. 다른 문단과 기다리던 문단(ai_pending)은 받은 그대로다
 */
export function keepStaleFocusItem(shown: Recommendations | null, incoming: Recommendations, focusParagraphId: number | null): Recommendations {
  if (shown === null || focusParagraphId === null) return incoming;
  const held = shown.items.find((item) => item.paragraph_id === focusParagraphId);
  if (held === undefined || held.ai_stale !== true) return incoming;
  if (!incoming.items.some((item) => item.paragraph_id === focusParagraphId)) return incoming;
  return { ...incoming, items: incoming.items.map((item) => (item.paragraph_id === focusParagraphId ? held : item)) };
}

/** 카드 둘째 줄의 근거 줄(사용자 결정 2026-12-15 줄 추천 Q1) - 서버가 고른 줄(reason_line_ids) 가운데 첫 줄의 글과, Tree가 펼쳐 보이는 본문 줄(숨은 줄 뺌)에서의
 *  자리(1부터 - from · to는 첫 · 끝 줄, span은 실제로 든 줄 "4–5" · "2, 7" - Batch 좁히기 · AI 줄은 떨어져 있을 수 있어 범위만 보이면 사이 줄까지
 *  보내는 것처럼 읽힌다). 근거 줄이 없거나 그 문단의 보이는 본문 줄에 없으면 null - 카드는 첫 본문 줄을 그대로 보인다 */
export interface ReasonLine {
  text: string;
  from: number;
  to: number;
  span: string;
}

/** 줄 자리(1부터, 오름차순)를 이어진 묶음마다 "a–b"로, 묶음 사이는 ", " - [2, 3, 7] → "2–3, 7" */
export function formatLineSpan(places: readonly number[]): string {
  const groups: [number, number][] = [];
  for (const place of places) {
    const last = groups.at(-1);
    if (last !== undefined && place === last[1] + 1) last[1] = place;
    else groups.push([place, place]);
  }
  return groups.map(([from, to]) => (from === to ? String(from) : `${from}–${to}`)).join(", ");
}

/** 근거 줄까지 그리려면 펼친 줄이 몇 줄 있어야 하나 - 숨은 줄까지 센 본문 줄 차례의 마지막 근거 줄 자리(1부터, 숨은 줄 보기에서도 모자라지 않게). 없으면 0 */
export function readReasonReach(info: Pick<ParagraphInfo, "lines" | "paragraph"> | undefined, reasonIds: readonly number[]): number {
  if (info === undefined || reasonIds.length === 0) return 0;
  const wanted = new Set(reasonIds);
  const body = listBodyLines(info, true);
  for (let at = body.length - 1; at >= 0; at -= 1) if (wanted.has(body[at].id)) return at + 1;
  return 0;
}

export function readReasonLine(info: Pick<ParagraphInfo, "lines" | "paragraph"> | undefined, reasonIds: readonly number[] | undefined): ReasonLine | null {
  if (info === undefined || reasonIds === undefined || reasonIds.length === 0) return null;
  const body = listBodyLines(info, false);
  const wanted = new Set(reasonIds);
  const places = body.flatMap((line, at) => (wanted.has(line.id) ? [at] : []));
  if (places.length === 0) return null;
  return { text: body[places[0]].text, from: places[0] + 1, to: places[places.length - 1] + 1, span: formatLineSpan(places.map((at) => at + 1)) };
}
