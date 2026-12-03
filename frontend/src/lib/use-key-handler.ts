// 화면 전체의 글쇠를 받는 훅 - 창에 keydown 리스너 하나를 걸고 handler를 늘 최신 것으로 부른다(리스너를 다시 걸지 않는다).
// 어느 글쇠가 무슨 일인지는 화면의 글쇠 표가 정한다(배정 화면은 lib/assign-keys.ts).
"use client";

import { useEffect, useEffectEvent } from "react";

/** enabled인 동안 창의 keydown마다 handler를 부른다. 모달 · 메뉴가 먼저 받은 글쇠(stopPropagation)는 오지 않는다 */
export function useKeyHandler(handler: (event: KeyboardEvent) => void, enabled = true): void {
  const handle = useEffectEvent(handler);
  useEffect(() => {
    if (!enabled) return;
    const listener = (event: KeyboardEvent) => handle(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [enabled]);
}
