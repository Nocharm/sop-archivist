// 카드 하나의 AI 제안(Change summary · 사유)을 읽고 청하는 훅 - 플라이아웃이나 창이 열린 카드의 것만 받는다. 스스로 다시 묻는 타이머는 없다:
// 상단 바 폴러가 이 묶음의 작업이 쌓이거나 끝난 것을 알면(useAiBundleSignature) 다시 읽는다. AI는 사람이 청할 때만 부른다.
"use client";

import { useState } from "react";

import { getSummaryState, requestSummary, type EnteredTexts, type SummaryState } from "./api-assign";
import { pokeAiJobs, useAiBundleSignature } from "./use-ai-jobs";
import { useLoaded } from "./use-loaded";

interface CardState {
  cardId: number;
  /** 이 화면에서 몇 번째로 청한 뒤의 값인가 - 청한 답과 다시 읽은 값 가운데 나중 것을 고른다 */
  asked: number;
  state: SummaryState;
}

export interface SummaryAi {
  /** 지금 카드의 상태 - 아직 읽지 못했으면 null */
  state: SummaryState | null;
  /** 청하는 요청이 나가 있다 */
  isStarting: boolean;
  /** 제안을 청한다 - force면 새로 만든다, model은 사람이 고른 모델(없으면 기능의 모델), entered는 참고할 글. 답은 청한 뒤의 상태(청하지 않았으면 null), 거절되면 던진다(부르는 쪽이 알린다) */
  start: (cardId: number, ask: { force: boolean; model?: string; entered?: EnteredTexts }) => Promise<SummaryState | null>;
}

/** cardId가 null이면 받지 않는다. revision - 매핑이 바뀌면 글이 달라졌을 수 있어 다시 읽는다 */
export function useSummaryAi(bundleId: number, cardId: number | null, revision: number): SummaryAi {
  const signature = useAiBundleSignature(bundleId, "change_summary");
  const [starting, setStarting] = useState<number | null>(null);
  // 청한 요청의 답 - 청한 뒤의 첫 읽기가 올 때까지만 그린다(그 뒤로 이 답이 다시 나오면 다 쓴 제안이 "쓰는 중"으로 되돌아간다)
  const [posted, setPosted] = useState<CardState | null>(null);
  const [asked, setAsked] = useState(0);
  const key = cardId === null ? null : `${cardId}@${revision}@${asked}@${signature}`;
  const loaded = useLoaded<CardState>(async (signal) => ({ cardId: cardId ?? 0, asked, state: await getSummaryState(bundleId, cardId ?? 0, signal) }), key);

  const read = loaded.data !== null && loaded.data.cardId === cardId ? loaded.data : null;

  async function start(target: number, ask: { force: boolean; model?: string; entered?: EnteredTexts }) {
    if (starting !== null) return null;
    setStarting(target);
    try {
      // AI가 꺼진 서버면 청하지 않는다 - 창은 Pick list만 보인다(상태 off). 전에는 Shift+C가 곧바로 청해 503이 콘솔에 남았다
      const known = read !== null && read.cardId === target ? read.state : await getSummaryState(bundleId, target);
      if (known.state === "off") return null;
      const state = await requestSummary(bundleId, target, ask);
      setPosted({ cardId: target, asked: asked + 1, state });
      setAsked(asked + 1);
      pokeAiJobs();
      return state;
    } finally {
      setStarting(null);
    }
  }

  const isPostedNewer = posted !== null && posted.cardId === cardId && (read === null || read.asked < posted.asked);
  return { state: (isPostedNewer ? posted : read)?.state ?? null, isStarting: cardId !== null && starting === cardId, start };
}
