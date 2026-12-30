// 청해 두고 창을 닫은 AI 글의 끝을 알리는 저장소(사용자 요청 2026-12-30) - 청한 카드를 이 탭에 기억하고, 상단 바 폴러가 그 묶음의 작업이 끝난 것을 알면 한 번 읽어 다 됐으면 알린다.
// 글쓰기 창이 그 카드를 보이는 중이면 알리지 않는다(글이 그 자리에 나타난다). 알림의 Open은 지금 화면이 그 창을 열고, 열 화면이 아니면 배정 화면으로 가서 연다. 새로 고치면 잊는다.
"use client";

import { ApiError } from "./api";
import type { RecentAiJobs } from "./api-ai";
import { getBundleSignature } from "./ai-jobs-model";
import { getSummaryState } from "./api-assign";

export interface AiTextPlace {
  bundleId: number;
  /** 물은 카드 - 창을 다시 열 때 이 카드에 묻는다 */
  cardId: number;
  /** 새로 더한 행 - 카드가 To-be 쪽 목록에 있다 */
  isAdded: boolean;
  /** 어느 문단의 글인가 - 알림과 다시 연 창의 머리에 쓴다 */
  from: string;
  label: string;
}

/** 여는 화면의 답 - busy는 쓰는 중인 글이 있어 덮지 않는다, none은 이 화면에 없는 카드 */
export type OpenResult = "opened" | "busy" | "none";
type Opener = (place: AiTextPlace) => Promise<OpenResult>;

interface Watch {
  place: AiTextPlace;
  /** 마지막으로 확인한 때의 작업 지문 - 바뀔 때만 다시 읽는다 */
  signature: string | null;
}

const getKey = (bundleId: number, cardId: number) => `${bundleId}:${cardId}`;

const watches = new Map<string, Watch>();
const windows = new Set<ReadonlySet<string>>(); // 열린 글쓰기 창마다 보이는 카드
const openers = new Set<Opener>();
let pending: AiTextPlace | null = null; // 옮겨 간 화면이 뜨면 열 것

/** 청했다 - 다 되면 알릴 것에 넣는다 */
export function watchAiText(place: AiTextPlace): void {
  watches.set(getKey(place.bundleId, place.cardId), { place, signature: null });
}

/** 로그아웃 · 사용자 전환 때 - 앞 사용자가 청한 것을 알리지 않게 */
export function clearAiTextWatches(): void {
  watches.clear();
  pending = null;
}

/** 글쓰기 창이 열려 있다 - 돌려준 함수로 닫힘을 알린다 */
export function holdAiTextWindow(bundleId: number, cardIds: readonly number[]): () => void {
  const shown = new Set(cardIds.map((id) => getKey(bundleId, id)));
  windows.add(shown);
  return () => windows.delete(shown);
}

/** 최근 작업 목록을 새로 받았다 - 지문이 바뀐 것만 상태를 읽고, 다 된 것을 onReady로 */
export async function checkAiTexts(data: RecentAiJobs | null, onReady: (place: AiTextPlace) => void): Promise<void> {
  if (data === null) return;
  await Promise.all(
    [...watches].map(async ([key, watch]) => {
      const { bundleId, cardId } = watch.place;
      const signature = getBundleSignature(data, bundleId, "change_summary");
      if (watch.signature === signature) return;
      watch.signature = signature;
      try {
        const { state } = await getSummaryState(bundleId, cardId);
        // 실패한 것은 두고 본다 - 상단 바가 알리고, 다시 하기로 다 되면 그때 알린다
        if (state === "queued" || state === "running" || state === "failed" || watches.get(key) !== watch) return;
        watches.delete(key);
        if (state === "done" && ![...windows].some((shown) => shown.has(key))) onReady(watch.place);
      } catch (error) {
        if (watches.get(key) !== watch) return;
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) watches.delete(key); // 카드가 사라졌다
        else watch.signature = null; // 다음 묻기 때 다시
      }
    }),
  );
}

/** 이 화면에서 그 창을 연다 - 나중에 뜬 것(바닥 시트의 표)부터 묻는다. none이면 부르는 쪽이 배정 화면으로 보낸다 */
export async function openAiText(place: AiTextPlace): Promise<OpenResult> {
  if (windows.size > 0) return "busy";
  for (const opener of [...openers].reverse()) {
    const result = await opener(place);
    if (result !== "none") return result;
  }
  return "none";
}

/** 옮겨 간 배정 화면이 뜨면 연다 */
export function openAiTextLater(place: AiTextPlace): void {
  pending = place;
}

/** 옮겨 오며 열기로 한 것 - 한 번만 꺼낸다 */
export function takeAiTextLater(): AiTextPlace | null {
  const wanted = pending;
  pending = null;
  return wanted;
}

/** 글쓰기 창을 여는 화면이 뜰 때 - 돌려준 함수로 내린다 */
export function registerAiTextOpener(opener: Opener): () => void {
  openers.add(opener);
  return () => openers.delete(opener);
}
