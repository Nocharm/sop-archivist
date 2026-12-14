// 보내기 전 AI 모델 고르기(제품 명세 §2.3 AI 모델 고르기 D3) - 고른 모델은 이 탭에만 기억하고(sessionStorage `sopa.aiModel.<기능>`), 목록에서 빠졌으면 기능의 모델(관리자 지정 · 기본)로 돌아간다.
// 쓸 모델의 판정은 서버(app/ai_models.py) 한 곳 - 여기는 무엇을 보이고 요청에 실을지만 정한다. storage가 막힌 브라우저(평문 HTTP의 사파리 개인 창 등)에서는 기억 없이 돈다.
import type { UserAiModels } from "./api-ai";

/** 사람이 모델을 고르는 기능 - 사내 AI로 등록(grant_ai)은 관리자 지정만 따른다 */
export type AiModelFeature = "section_rank" | "change_summary" | "manual_chat";

const KEY_PREFIX = "sopa.aiModel.";
const listeners = new Set<() => void>(); // 같은 탭의 다른 칩 · 다시 하기 창이 고른 것을 바로 따르게(sessionStorage는 같은 탭에 storage 이벤트를 주지 않는다)

/** 다시 하기 창이 고르게 할 모델 - 켜진 모델에서 실패한 것을 뺀다. 목록을 받기 전 · AI 꺼짐 · 모델 하나뿐이면 비어 창이 저절로 뜨지 않는다 */
export function listRetryModels(models: UserAiModels | null, failedSelector: string): UserAiModels["models"] {
  if (models === null || !models.enabled) return [];
  return models.models.filter((item) => item.selector !== failedSelector);
}

/** 고른 모델이 바뀌면 부른다 - useSyncExternalStore의 구독 */
export function subscribeModelChoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readModelChoice(feature: AiModelFeature): string | null {
  try {
    return sessionStorage.getItem(KEY_PREFIX + feature);
  } catch {
    return null; // storage가 막혔다 - 기억 없이 지정 모델로
  }
}

export function saveModelChoice(feature: AiModelFeature, selector: string | null): void {
  try {
    if (selector === null) sessionStorage.removeItem(KEY_PREFIX + feature);
    else sessionStorage.setItem(KEY_PREFIX + feature, selector);
  } catch {
    // storage가 막혔다 - 기억 없이 지정 모델로
  }
  for (const listener of listeners) listener();
}

/** 지금 보일 · 실을 모델 - 고른 것이 켜진 목록에 있으면 그것, 아니면 기능의 모델 */
export function pickEffectiveModel(feature: AiModelFeature, choice: string | null, models: UserAiModels): string {
  if (choice !== null && models.models.some((item) => item.selector === choice)) return choice;
  return models.features[feature] ?? "";
}

/**
 * 모델 목록(/ai/models)을 다시 받을 까닭이 있나 - 고른 모델(sent)을 실어 받은 답에 다른 모델이 낸 AI 순위가 있다. 관리자가 그 모델을 그사이 껐으면
 * 서버는 조용히 관리자 모델로 묻는다(pick_usable_model) - 다시 받은 목록에 고른 것이 없으면 칩이 관리자 모델로 따라간다(pickEffectiveModel).
 * 이미 있던 제안은 서버가 낸 모델 그대로 주어 다른 이름이 남을 수 있다 - 같은 고름에는 한 번만(checked), 되풀이하지 않는다
 */
export function shouldRecheckModels(sent: string | undefined, answered: Iterable<string>, checked: ReadonlySet<string>): boolean {
  if (sent === undefined || checked.has(sent)) return false;
  for (const model of answered) if (model !== "" && model !== sent) return true;
  return false;
}

/** 고를 것이 있나 - AI가 꺼졌거나 켜진 모델이 하나면 칩을 펼치지 않는다 */
export function isChoosable(models: UserAiModels): boolean {
  return models.enabled && models.models.length > 1;
}

/** 서버가 여럿이면 이름 앞에 서버를 붙인다(formatModelLabel의 isMulti) */
export function isMultiEndpoint(models: UserAiModels): boolean {
  return new Set(models.models.map((item) => item.endpoint)).size > 1;
}
