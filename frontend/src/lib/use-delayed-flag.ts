// 조건이 일정 시간 넘게 이어질 때만 true - 빠른 응답(150ms 안)에는 스켈레톤도 보이지 않게 한다(디자인 문서 11절).
// resetKey가 바뀌면 처음부터 다시 잰다 - Space 미리보기가 고른 자리에 0.3초 머문 뒤에만 미리 받는다(F12-R3).
"use client";

import { useEffect, useState } from "react";

export const SKELETON_DELAY_MS = 150;

export function useDelayedFlag(active: boolean, delayMs = SKELETON_DELAY_MS, resetKey = ""): boolean {
  // 켜진 열쇠 - 열쇠가 바뀐 첫 렌더에도 지난 열쇠의 true가 새 열쇠로 새지 않게 값이 아니라 열쇠로 견준다
  const [shownFor, setShownFor] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setShownFor(resetKey), delayMs);
    return () => {
      window.clearTimeout(timer);
      setShownFor(null);
    };
  }, [active, delayMs, resetKey]);
  return active && shownFor === resetKey;
}
