// 그린 원본(그림자 뿌리 안)에서 표지가 가리키는 요소 찾기 - 쪽 경계에서 나뉜 문단 · 칸은 조각이 모두 한 자리다(색칠 · 호버가 함께 간다).

import type { PlaceMark } from "./original-place-model";

/** 쪽 경계에서 나뉜 조각들이 함께 갖는 값 - components/original/original-split.ts linkParts가 단다 */
export const PART_ATTR = "data-ov-part";

/** 그린 원본의 뿌리 - 그리개는 host의 그림자 뿌리 안에 그린다 */
export function readRoot(host: HTMLElement): ShadowRoot | HTMLElement {
  return host.shadowRoot ?? host;
}

/** 그 요소와 나뉜 조각들(문서 차례) */
export function listParts(root: ShadowRoot | HTMLElement, el: HTMLElement): HTMLElement[] {
  const key = el.getAttribute(PART_ATTR);
  return key === null ? [el] : [...root.querySelectorAll<HTMLElement>(`[${PART_ATTR}="${key}"]`)];
}

/** 표지 하나가 칠하는 요소들(p · td · table) - 그린 DOM에 없으면 빈 목록. 첫 요소가 자리의 시작이다 */
export function findMarkTargets(root: ShadowRoot | HTMLElement, mark: PlaceMark): HTMLElement[] {
  if (mark.id === "") return [];
  const anchor = root instanceof HTMLElement ? root.querySelector(`[id="${mark.id}"]`) : root.getElementById(mark.id);
  const el = anchor?.closest<HTMLElement>(mark.paint) ?? null;
  return el === null ? [] : listParts(root, el);
}
