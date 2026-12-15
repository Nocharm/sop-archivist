// 설명서 채팅 창의 판정 - 지금 화면의 절, 보일 링크, 여닫는 글쇠, 창 자리(이 브라우저에 기억). 창은 components/manual-chat/manual-chat-window.tsx.
import type { ManualAskAnswer, ManualSectionLink } from "./api-manual";
import { getManualHref, MANUAL_PATH } from "./manual";
import { clampFloatRect, formatFloatRect, parseFloatRect, type FloatRect, type ViewSize } from "./preview-model";

export const MANUAL_CHAT_MAX_CHARS = 500; // 질문 상한 - 서버 MAX_QUESTION_CHARS와 같은 값
export const MANUAL_CHAT_WAIT_SECONDS = 30; // 기다리는 줄의 안내 - 서버 MANUAL_CHAT_TIMEOUT_SECONDS와 같은 값(넘으면 서버가 멈추고 절 링크만)
export const CHAT_W = 400; // px - 처음 폭. 답 몇 줄과 링크 줄이 한 줄씩 드는 폭
export const CHAT_H = 520; // px - 처음 높이(창이 낮으면 창 높이까지)
const CHAT_GAP = 16; // px - 처음 자리의 창 끝 여백
const RAIL_W = 72; // px - 묶음 안 왼쪽 단계 띠 폭(.rail) - 처음 자리가 띠를 덮지 않게
const RECT_KEY = "sopa.manualChat.rect";
const SENDS_SCREEN_KEY = "sopa.manualChat.sendsScreen"; // "off"만 적는다 - 없으면 켜짐(기본)

/** 지금 화면을 설명하는 절 id - 설명서 단추가 여는 자리와 같다(lib/manual.ts getManualHref). 없으면 undefined */
export function readManualScreen(pathname: string): string | undefined {
  const href = getManualHref(pathname);
  const at = href.indexOf("#");
  return href.startsWith(MANUAL_PATH) && at >= 0 ? href.slice(at + 1) : undefined;
}

/** 답 밑에 보일 링크 - 답이 기댄 절이 있으면 그것만(sources), 없으면 실은 절 모두(related) */
export function listAnswerLinks(answer: ManualAskAnswer): { kind: "sources" | "related"; links: ManualSectionLink[] } {
  const byId = new Map(answer.sections.map((section) => [section.id, section]));
  const cited = answer.cited.flatMap((id) => byId.get(id) ?? []);
  return cited.length > 0 ? { kind: "sources", links: cited } : { kind: "related", links: answer.sections };
}

/** 창을 여닫는 글쇠 - Ctrl+/ (맥 ⌘/). 배정 화면의 / (찾기) · ? (도움말)와 겹치지 않는다 */
export function isManualChatKey(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
  return event.key === "/" || event.code === "Slash";
}

/** 처음 자리 - 왼쪽 아래(단계 띠 옆). 오른쪽 아래는 배정 화면의 큰 Send 단추를 덮는다 */
export function placeChatStart(view: ViewSize): FloatRect {
  return clampFloatRect({ x: RAIL_W + CHAT_GAP, y: view.h - CHAT_H - CHAT_GAP, w: CHAT_W, h: CHAT_H }, view);
}

/** 창 자리 - 이번에 옮긴 것(moved), 없으면 이 브라우저에 기억한 것, 그것도 없으면 처음 자리. 창 크기가 바뀌었으면 그 안으로 */
export function readChatRect(view: ViewSize, moved: FloatRect | null): FloatRect {
  if (moved !== null) return clampFloatRect(moved, view);
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(RECT_KEY);
  } catch {
    stored = null; // storage가 막혔다 - 기억 없이 처음 자리로
  }
  const rect = parseFloatRect(stored);
  return rect === null ? placeChatStart(view) : clampFloatRect(rect, view);
}

const AVOID_GAP = 12; // px - 비켜 선 창과 문단 사이

function isOverlapping(a: FloatRect, b: FloatRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** 묻는 문단(avoid)을 덮지 않는 자리 - 덮지 않으면 그대로, 덮으면 오른쪽 · 왼쪽 · 아래 · 위 차례로 처음 드는 곳. 어디도 안 들면 그대로 둔다(사람이 옮긴다) */
export function placeAwayFrom(rect: FloatRect, avoid: FloatRect, view: ViewSize): FloatRect {
  if (!isOverlapping(rect, avoid)) return rect;
  const places = [
    { ...rect, x: avoid.x + avoid.w + AVOID_GAP },
    { ...rect, x: avoid.x - rect.w - AVOID_GAP },
    { ...rect, y: avoid.y + avoid.h + AVOID_GAP },
    { ...rect, y: avoid.y - rect.h - AVOID_GAP },
  ];
  return places.map((place) => clampFloatRect(place, view)).find((place) => !isOverlapping(place, avoid)) ?? rect;
}

export function saveChatRect(rect: FloatRect): void {
  try {
    window.localStorage.setItem(RECT_KEY, formatFloatRect(rect));
  } catch {
    // storage가 막혔다 - 이번 탭에서만 그 자리
  }
}

/** 지금 화면 함께 보내기가 켜져 있나 - 기본 켜짐, 이 브라우저에서 끈 것만 기억한다 */
export function readSendsScreen(): boolean {
  try {
    return window.localStorage.getItem(SENDS_SCREEN_KEY) !== "off";
  } catch {
    return true; // storage가 막혔다 - 기본값
  }
}

export function saveSendsScreen(isOn: boolean): void {
  try {
    if (isOn) window.localStorage.removeItem(SENDS_SCREEN_KEY);
    else window.localStorage.setItem(SENDS_SCREEN_KEY, "off");
  } catch {
    // storage가 막혔다 - 창을 닫을 때까지만
  }
}
