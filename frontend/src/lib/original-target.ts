// 그린 원본(그림자 뿌리 안)에서 표지가 가리키는 요소 찾기.

import type { PlaceMark } from "./original-place-model";

/** 그린 원본의 뿌리 - 그리개는 host의 그림자 뿌리 안에 그린다 */
export function readRoot(host: HTMLElement): ShadowRoot | HTMLElement {
  return host.shadowRoot ?? host;
}

/** 표지가 심긴 자리 - 그린 DOM에 없으면 null */
export function findMarkAnchor(root: ShadowRoot | HTMLElement, mark: PlaceMark): Element | null {
  if (mark.id === "") return null;
  return root instanceof HTMLElement ? root.querySelector(`[id="${mark.id}"]`) : root.getElementById(mark.id);
}

/** 표지 하나가 칠하는 요소(p · td · table) */
export function findMarkTarget(root: ShadowRoot | HTMLElement, mark: PlaceMark): HTMLElement | null {
  return findMarkAnchor(root, mark)?.closest<HTMLElement>(mark.paint) ?? null;
}
