// 글쇠로 옮긴 커서가 늘 보이게 하는 훅 - 고르개가 바뀌면 그 요소를 가장 가까운 쪽으로만 굴린다(이미 보이면 그대로).
"use client";

import { useEffect } from "react";

/** selector가 바뀔 때마다 그에 맞는 첫 요소를 보이는 곳까지 굴린다. null이면 아무것도 하지 않는다 */
export function useScrollIntoView(selector: string | null): void {
  useEffect(() => {
    if (selector !== null) document.querySelector(selector)?.scrollIntoView({ block: "nearest" });
  }, [selector]);
}
