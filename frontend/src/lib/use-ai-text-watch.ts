// 청해 둔 AI 글이 다 되면 알리는 훅 둘 - 상단 바가 알림을 띄우고(useAiTextNotices), 글쓰기 창을 여는 화면이 여는 길을 건다(useAiTextOpener). 규칙은 lib/ai-text-watch.ts.
"use client";

import { useEffect, useEffectEvent } from "react";

import { showToast } from "@/components/ui/toast";

import { checkAiTexts, openAiText, openAiTextLater, registerAiTextOpener, takeAiTextLater, type AiTextPlace, type OpenResult } from "./ai-text-watch";
import type { RecentAiJobs } from "./api-ai";
import { humanizeApiError } from "./api-errors";
import { useI18n } from "./i18n";
import { navigate } from "./nav-buffer";

const READY_TOAST_MS = 20_000; // 다른 일을 하는 동안 온다 - 여느 알림(10초)보다 오래 둔다

/** 폴러가 받은 목록마다 청해 둔 것을 본다 */
export function useAiTextNotices(data: RecentAiJobs | null): void {
  const { t } = useI18n();

  async function open(place: AiTextPlace) {
    const action = { label: t("aiText.open"), run: () => void open(place) };
    try {
      const result = await openAiText(place);
      if (result === "busy") showToast(t("aiText.busy"), "info", { action });
      if (result !== "none") return;
      const href = `/bundles/${place.bundleId}/assign`;
      if (window.location.pathname === href) showToast(t("aiText.gone"), "info");
      else {
        openAiTextLater(place);
        navigate(href);
      }
    } catch (error) {
      showToast(humanizeApiError(error, t), "error", { action });
    }
  }

  const check = useEffectEvent((next: RecentAiJobs | null) => {
    void checkAiTexts(next, (place) => showToast(t("aiText.ready", { place: place.label }), "ok", { durationMs: READY_TOAST_MS, action: { label: t("aiText.open"), run: () => void open(place) } }));
  });
  useEffect(() => check(data), [data]);
}

/** 이 화면이 그 카드의 글쓰기 창을 열 수 있다. takesLater - 다른 화면의 알림에서 옮겨 와 뜨는 화면(배정)이면 그것을 바로 연다 */
export function useAiTextOpener(open: (place: AiTextPlace) => Promise<OpenResult>, { takesLater = false }: { takesLater?: boolean } = {}): void {
  const { t } = useI18n();
  const run = useEffectEvent(open);
  const openLater = useEffectEvent(async () => {
    const wanted = takesLater ? takeAiTextLater() : null;
    if (wanted === null) return;
    try {
      if ((await open(wanted)) === "none") showToast(t("aiText.gone"), "info");
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    }
  });
  useEffect(() => {
    void openLater();
    return registerAiTextOpener((place) => run(place));
  }, []);
}
