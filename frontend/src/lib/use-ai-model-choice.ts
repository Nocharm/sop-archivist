// 기능 하나의 모델 고르기 상태 - 목록(GET /api/ai/models)을 받고, 고른 것은 이 탭에 기억한다(lib/ai-model-choice.ts).
// 요청에는 관리자 지정과 다를 때만 model을 싣는다(지정을 따라가게 - 지정이 바뀌면 고르지 않은 사람은 새 지정으로).
// 목록은 낡았다는 흔적이 있을 때만 한 번씩 다시 받는다 - 숨었던 탭이 다시 보일 때, 답이 고른 것과 다른 모델을 말할 때(checkAnswer). 주기로 묻지 않는다.
"use client";

import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";

import { pickEffectiveModel, readModelChoice, saveModelChoice, shouldRecheckModels, subscribeModelChoice, type AiModelFeature } from "./ai-model-choice";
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
  /** 고른 모델을 잊고 목록을 다시 받는다 - 기능의 모델로 돌아간다 */
  forget: () => void;
  /** 화면이 받은 답이 "AI 없음"(isOff)인데 목록에는 모델이 있거나 그 반대 - 목록이 낡았으니 한 번 다시 받는다(모두 꺼졌다 · 다시 켜졌다). 그리는 중에 불러도 된다 */
  checkAvailability: (isOff: boolean) => void;
  /** requestModel을 실어 받은 지금 답의 AI 모델들 - 다른 모델이 있으면 목록을 한 번 다시 받는다(shouldRecheckModels). 그리는 중에 불러도 된다 */
  checkAnswer: (answered: Iterable<string>) => void;
}

export function useAiModelChoice(feature: AiModelFeature): AiModelChoice {
  const loaded = useLoaded((signal) => getUserAiModels(signal));
  // 서버 그리기에서는 null - 목록을 받기 전에는 칩을 그리지 않으니 첫 화면이 어긋나지 않는다. 다시 하기 창이 고른 것도 바로 따른다
  const choice = useSyncExternalStore(subscribeModelChoice, () => readModelChoice(feature), () => null);
  // 이 고름으로 이미 다시 받았다 - 이미 있던 제안의 옛 모델 이름이 남아도 또 받지 않는다
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set());
  // 답이 말한 켜짐(꺼짐)으로 이미 다시 받았다 - 같은 말에는 한 번만(AI 순위만 꺼 둔 서버는 목록에 모델이 있어도 늘 off다)
  const [availability, setAvailability] = useState<boolean | null>(null);
  const models = loaded.data;
  const selector = models === null ? "" : pickEffectiveModel(feature, choice, models);
  const assigned = models?.features[feature] ?? "";
  const requestModel = models !== null && selector !== "" && selector !== assigned ? selector : undefined;

  // 숨었던 탭이 다시 보이면 한 번 - 그사이 관리자가 고른 모델을 껐거나 지정을 바꿨을 수 있다
  const reloadModels = useEffectEvent(() => loaded.reload());
  useEffect(() => {
    let wasHidden = document.visibilityState === "hidden";
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") wasHidden = true;
      else if (wasHidden) {
        wasHidden = false;
        reloadModels();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  return {
    feature,
    models,
    selector,
    requestModel,
    isReady: models !== null || loaded.error !== null || choice === null,
    setSelector: (next) => {
      saveModelChoice(feature, next === assigned ? null : next); // 지정으로 돌아오면 기억을 지운다 - 지정이 바뀌면 따라가게
    },
    forget: () => {
      saveModelChoice(feature, null);
      loaded.reload();
    },
    checkAvailability: (isOff) => {
      if (models === null || !models.enabled || availability === isOff || (models.models.length === 0) === isOff) return;
      setAvailability(isOff);
      loaded.reload();
    },
    checkAnswer: (answered) => {
      if (requestModel === undefined || !shouldRecheckModels(requestModel, answered, checked)) return;
      setChecked(new Set([...checked, requestModel]));
      loaded.reload();
    },
  };
}
