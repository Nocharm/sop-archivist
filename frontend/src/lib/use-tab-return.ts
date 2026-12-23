// 숨었던 탭이 다시 보일 때 한 번 부른다 - 다른 탭 · 창에 있는 동안 남이 바꾼 값을 새로 받는 화면이 쓴다. 처음부터 보이던 탭에서는 부르지 않는다.
"use client";

import { useEffect, useEffectEvent } from "react";

export function useTabReturn(onReturn: () => void): void {
  const handleReturn = useEffectEvent(onReturn);
  useEffect(() => {
    let wasHidden = document.visibilityState === "hidden";
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") wasHidden = true;
      else if (wasHidden) {
        wasHidden = false;
        handleReturn();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);
}
