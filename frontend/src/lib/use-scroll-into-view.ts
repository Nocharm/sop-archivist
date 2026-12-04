// 고른 자리가 늘 보이게 하는 훅 - 굴릴 곳이 바뀌면 그 요소를 굴린다. 글쇠로 옮긴 커서는 가장 가까운 쪽으로만(이미 보이면 그대로),
// 처음 여는 문서(Documents에서 온 `?doc=`)는 그 머리를 칸 위로.
"use client";

import { useEffect } from "react";

export interface ScrollTarget {
  selector: string;
  /** nearest - 이미 보이면 그대로 둔다. start - 칸 맨 위로(문서 머리를 열어 그 아래가 보이게) */
  block: "nearest" | "start";
}

/** target이 바뀔 때마다 그에 맞는 첫 요소를 굴린다. null이면 아무것도 하지 않는다 */
export function useScrollIntoView(target: ScrollTarget | null): void {
  useEffect(() => {
    if (target !== null) document.querySelector(target.selector)?.scrollIntoView({ block: target.block });
  }, [target]);
}
