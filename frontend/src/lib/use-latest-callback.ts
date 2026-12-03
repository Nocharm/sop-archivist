// 늘 같은 함수로 최신 처리기를 부르는 훅 - 수백 줄의 memo 행에 처리기를 내려보낼 때 쓴다. 처리기가 렌더마다 새 함수면(고름 · 거름을 읽으니 늘 그렇다)
// 커서를 한 칸 옮길 때마다 모든 행이 다시 그려진다. 돌려준 함수는 바뀌지 않고, 불릴 때 마지막 렌더의 처리기를 읽는다.
"use client";

import { useLayoutEffect, useRef, useState } from "react";

/** 이벤트 처리기 전용 - 렌더 중에 부르지 않는다(그때는 앞 렌더의 처리기가 불린다) */
export function useLatestCallback<Args extends unknown[], Result>(handler: (...args: Args) => Result): (...args: Args) => Result {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  const [stable] = useState(() => (...args: Args) => latest.current(...args));
  return stable;
}
