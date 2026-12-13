// 기능 하나의 모델 고르기 상태 - 목록(GET /api/ai/models)을 한 번 받고, 고른 것은 이 탭에 기억한다(lib/ai-model-choice.ts).
// 요청에는 관리자 지정과 다를 때만 model을 싣는다(지정을 따라가게 - 지정이 바뀌면 고르지 않은 사람은 새 지정으로).
"use client";

import { useState } from "react";

import { pickEffectiveModel, readModelChoice, saveModelChoice, type AiModelFeature } from "./ai-model-choice";
import { getUserAiModels, type UserAiModels } from "./api-ai";
import { useLoaded } from "./use-loaded";

export interface AiModelChoice {
  feature: AiModelFeature;
  /** 받기 전 · 실패면 null - 칩을 그리지 않는다 */
  models: UserAiModels | null;
  /** 지금 보일 모델 선택자(받기 전이면 빈 값) */
  selector: string;
  /** 요청에 실을 모델 - 기능의 모델 그대로면 undefined */
  requestModel: string | undefined;
  /** 실을 모델이 정해졌다 - 목록을 받았거나 받지 못했거나, 탭에 기억한 선택이 없다(그때는 기다릴 까닭이 없다). 부르는 쪽은 그전에 묻지 않는다 */
  isReady: boolean;
  setSelector: (selector: string) => void;
  /** 고른 모델이 그사이 꺼졌다(422 ai_model_unavailable) - 기억을 지우고 목록을 다시 받는다 */
  forget: () => void;
}

export function useAiModelChoice(feature: AiModelFeature): AiModelChoice {
  const loaded = useLoaded((signal) => getUserAiModels(signal));
  // 서버 그리기에서는 storage가 없어 null - 목록을 받기 전에는 칩을 그리지 않으니 첫 화면이 어긋나지 않는다
  const [choice, setChoice] = useState<string | null>(() => readModelChoice(feature));
  const models = loaded.data;
  const selector = models === null ? "" : pickEffectiveModel(feature, choice, models);
  const assigned = models?.features[feature] ?? "";
  return {
    feature,
    models,
    selector,
    requestModel: models !== null && selector !== "" && selector !== assigned ? selector : undefined,
    isReady: models !== null || loaded.error !== null || choice === null,
    setSelector: (next) => {
      const value = next === assigned ? null : next; // 지정으로 돌아오면 기억을 지운다 - 지정이 바뀌면 따라가게
      setChoice(value);
      saveModelChoice(feature, value);
    },
    forget: () => {
      setChoice(null);
      saveModelChoice(feature, null);
      loaded.reload();
    },
  };
}
