// 고른 자리가 늘 보이게 하는 훅 - 굴릴 곳이 바뀌면 그 요소를 굴린다. 글쇠로 옮긴 커서는 가장 가까운 쪽으로만(이미 보이면 그대로),
// 처음 여는 문서(Documents에서 온 `?doc=`)는 그 머리를 칸 위로. 보낸 뒤 넘어가기(smooth)는 가까우면 부드럽게, 멀면 바로(lib/advance-motion.ts readScrollBehavior).
"use client";

import { useEffect } from "react";

import { readScrollBehavior } from "@/lib/advance-motion";
import { isReducedMotion } from "@/lib/use-advance-motion";

export interface ScrollTarget {
  selector: string;
  /** nearest - 이미 보이면 그대로 둔다. start - 칸 맨 위로(문서 머리를 열어 그 아래가 보이게) */
  block: "nearest" | "start";
  /** 부드럽게 굴려도 되나(보낸 뒤 넘어가기) - 칸 높이의 두 배보다 멀면 그래도 바로 간다 */
  smooth?: boolean;
}

/** 요소를 품은 가장 가까운 세로 굴림 칸 - 없으면 null(창이 굴린다) */
function findScrollParent(el: Element): Element | null {
  for (let parent = el.parentElement; parent !== null; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && parent.scrollHeight > parent.clientHeight) return parent;
  }
  return null;
}

/** nearest로 굴릴 때 남은 거리(px)와 칸 높이 */
function measureScroll(el: Element): { distance: number; viewport: number } {
  const box = el.getBoundingClientRect();
  const parent = findScrollParent(el);
  const top = parent === null ? 0 : parent.getBoundingClientRect().top;
  const viewport = parent === null ? window.innerHeight : parent.clientHeight;
  const distance = box.top < top ? top - box.top : Math.max(0, box.bottom - (top + viewport));
  return { distance, viewport };
}

/** target이 바뀔 때마다 그에 맞는 첫 요소를 굴린다. null이면 아무것도 하지 않는다 */
export function useScrollIntoView(target: ScrollTarget | null): void {
  useEffect(() => {
    if (target === null) return;
    const el = document.querySelector(target.selector);
    if (el === null) return;
    if (target.smooth !== true) {
      el.scrollIntoView({ block: target.block });
      return;
    }
    const { distance, viewport } = measureScroll(el);
    el.scrollIntoView({ block: target.block, behavior: readScrollBehavior(distance, viewport, isReducedMotion()) });
  }, [target]);
}
