// 글쓰기 창의 AI 글 - 창이 보는 카드 하나의 제안을 읽고 청한다(사용자 결정 2026-12-30: AI로 쓰기는 Pick list가 아니라 창에 있다). 모델 고르기와 거절 알림도 여기서 한다.
// Deleted가 아닌 카드는 모두 물을 수 있다 - 바뀌지 않은 카드는 창이 먼저 확인받는다(ai-gate.tsx). 글쇠(Shift+C)로 연 창은 열리자마자 한 번 청한다.
// 한 번 청하면 두 칸의 글이 함께 온다. 창을 닫아도 서버는 끝까지 쓰고, 다 되면 알림이 온다(ai-text-watch.ts).
"use client";

import { useEffect, useEffectEvent, useRef } from "react";

import { showToast } from "@/components/ui/toast";

import { ApiError } from "./api";
import { holdAiTextWindow, watchAiText } from "./ai-text-watch";
import type { EnteredTexts, RowCard, SummaryState } from "./api-assign";
import { humanizeApiError } from "./api-errors";
import { useI18n } from "./i18n";
import { useAiModelChoice, type AiModelChoice } from "./use-ai-model-choice";
import { useSummaryAi } from "./use-summary-ai";

export interface TextAi {
  /** AI가 켜져 있다 - 꺼졌거나 아직 모르면 단추를 그리지 않는다 */
  isOn: boolean;
  state: SummaryState | null;
  /** 쓰는 중(차례를 기다리는 것까지) */
  isWaiting: boolean;
  isStarting: boolean;
  model: AiModelChoice;
  /** 그 카드의 글을 청한다 - 이미 쓴 글이 있으면 그것이 온다. force면 새로 쓴다. entered는 두 칸에 지금 쓰여 있는 글 */
  start: (cardId: number, force: boolean, entered: EnteredTexts | undefined) => void;
}

/** 그 카드의 글을 AI에 물을 수 있나 - Deleted만 물을 것이 없다 */
export function canAskAi(card: RowCard | null): card is RowCard {
  return card !== null && card.state !== null;
}

interface TextAiInput {
  bundleId: number;
  revision: number;
  /** 물을 카드 */
  card: RowCard | null;
  /** 창이 보이는 카드 전부 - 이 카드들의 글은 다 돼도 따로 알리지 않는다 */
  shownIds: readonly number[];
  /** 창을 닫은 뒤의 알림에 적을 자리 */
  place: { isAdded: boolean; from: string; label: string };
  /** 열리자마자 청할 때 함께 보낼 글 - 청하지 않으면 null */
  atOnce: { entered: EnteredTexts | undefined } | null;
}

export function useTextAi({ bundleId, revision, card, shownIds, place, atOnce }: TextAiInput): TextAi {
  const { t } = useI18n();
  const cardId = canAskAi(card) ? card.id : null;
  const summary = useSummaryAi(bundleId, cardId, revision);
  const model = useAiModelChoice("change_summary");
  const hasStarted = useRef(false);

  const hold = useEffectEvent(() => holdAiTextWindow(bundleId, shownIds));
  useEffect(() => hold(), []); // 창은 연 때의 카드를 끝까지 붙든다

  function start(target: number, force: boolean, entered: EnteredTexts | undefined) {
    const asked = summary.start(target, { force, model: model.requestModel, entered }).then((state) => {
      if (state?.state === "queued" || state?.state === "running") watchAiText({ bundleId, cardId: target, ...place });
    });
    asked.catch((error: unknown) => {
      if (error instanceof ApiError && error.rule?.code === "ai_model_unavailable") model.forget(); // 고른 모델이 그사이 꺼졌다 - 칩은 지정 모델로
      showToast(humanizeApiError(error, t), "error");
    });
  }

  const startOnce = useEffectEvent(() => {
    if (atOnce === null || !model.isReady || cardId === null || hasStarted.current) return;
    hasStarted.current = true;
    start(cardId, false, atOnce.entered);
  });
  // 이 탭에 기억한 모델이 있으면 목록을 받은 뒤에 - 그전에 청하면 지정 모델로 나간다
  useEffect(() => startOnce(), [model.isReady]);

  const { state } = summary;
  return {
    isOn: state === null ? model.models?.enabled === true : state.state !== "off",
    state,
    isWaiting: summary.isStarting || state?.state === "queued" || state?.state === "running",
    isStarting: summary.isStarting,
    model,
    start,
  };
}
