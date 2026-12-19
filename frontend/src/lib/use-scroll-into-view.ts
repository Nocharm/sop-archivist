// 고른 자리가 늘 보이게 하는 훅 - 굴릴 곳이 바뀌면 그 요소를 굴린다. 글쇠로 옮긴 커서는 가장 가까운 쪽으로만(이미 보이면 그대로),
// 처음 여는 문서(Documents에서 온 `?doc=`)는 그 머리를 칸 위로. 보낸 뒤 넘어가기(smooth)는 가까우면 부드럽게, 멀면 바로(lib/advance-motion.ts readScrollBehavior).
// 섹션을 펼쳐 보일 때(reveal - 추천 가리키기 · Batch 줄)는 머리를 판 가운데 조금 위에 두고 펼친 내용이 보이게(자리는 lib/link-lines.ts planRevealScroll) -
// 내용 줄을 받아 오거나 아코디언이 열리며 높이가 바뀌는 동안 다시 맞추고, 사람이 무엇이든 누르거나 굴리면 멈춘다.
"use client";

import { useEffect } from "react";

import { readScrollBehavior } from "@/lib/advance-motion";
import { planRevealScroll } from "@/lib/link-lines";
import { isReducedMotion } from "@/lib/use-advance-motion";

export interface ScrollTarget {
  selector: string;
  /** nearest - 이미 보이면 그대로 둔다. start - 칸 맨 위로(문서 머리를 열어 그 아래가 보이게). reveal - 머리를 판 가운데 조금 위에, 아래 content가 보이게 */
  block: "nearest" | "start" | "reveal";
  /** reveal의 펼친 내용(받는 중 자리표시도 함께 고르는 선택자) - 그 끝까지 보이게 한다 */
  content?: string;
  /** reveal에서 내용을 아직 받는 중인 자리표시의 선택자 - 이것이 사라질 때까지 높이가 바뀌니 맞추기를 이어 간다 */
  pending?: string;
  /** reveal에서 판 가운데에 둘 줄(가리킨 추천의 근거 줄 첫 줄, 사용자 결정 2026-12-15 줄 추천 Q2 · 시안 q2) - 머리 대신 이 줄부터 focusEnd까지의 띠를 가운데에 */
  focus?: string;
  /** focus 띠의 끝 줄(근거 줄 끝 줄) - 없으면 focus 한 줄 */
  focusEnd?: string;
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

/** reveal 맞추기를 이어 가는 가장 긴 시간(ms) - 내용 줄 받기 · 아코디언(약 160ms)이 이 안에 끝난다. 늘리면 느린 받기도 따라가지만 늦은 굴림이 튈 수 있다 */
const REVEAL_FOLLOW_MS = 3000;
/** 사람이 다른 것을 하려는 입력 - 그 뒤로는 reveal 맞추기가 굴리지 않는다(따라 굴리기 · 찾기 굴림 · 사람 굴림과 다투지 않게) */
const REVEAL_STOP_EVENTS = ["pointerdown", "keydown", "wheel", "touchmove"] as const;

/** 섹션 머리를 판 가운데 조금 위로, 펼친 내용이 보이게 굴리고 높이가 자리를 잡을 때까지 다시 맞춘다. 정리 함수를 돌려준다 */
function followReveal(head: Element, target: ScrollTarget): () => void {
  const pane = findScrollParent(head);
  if (pane === null) return () => {};
  let frame: number | null = null;
  let isDone = false;
  const canHearScrollEnd = "onscrollend" in pane;
  const place = () => {
    frame = null;
    if (isDone) return;
    const row = pane.querySelector(target.selector);
    if (row === null) return;
    const rowBox = row.getBoundingClientRect();
    const content = target.content === undefined ? null : pane.querySelector(target.content);
    const viewTop = pane.getBoundingClientRect().top + pane.clientTop;
    const focus = target.focus === undefined ? null : pane.querySelector(target.focus)?.getBoundingClientRect();
    const focusEnd = target.focusEnd === undefined ? null : pane.querySelector(target.focusEnd)?.getBoundingClientRect();
    const next = planRevealScroll(
      { top: rowBox.top, bottom: rowBox.bottom },
      content === null ? rowBox.bottom : content.getBoundingClientRect().bottom,
      { top: viewTop, bottom: viewTop + pane.clientHeight },
      pane.scrollTop,
      pane.scrollHeight - pane.clientHeight,
      focus == null ? undefined : { top: focus.top, bottom: Math.max(focus.bottom, focusEnd?.bottom ?? focus.bottom) },
    );
    // 부드럽게 옮긴다(사용자 요청 2026-12-06) - 자리는 지금 scrollTop과 줄 자리로 매번 새로 재니, 받아 온 내용으로 다시 맞출 때 부르는 scrollTo가 굴림의 목표를 새 자리로 바꾼다.
    // 움직임 줄이기 설정이면 바로(아코디언도 없어 한 번에 끝난다)
    if (next !== null) pane.scrollTo({ top: next, behavior: isReducedMotion() ? "auto" : "smooth" });
    // 아코디언이 여닫히는 동안 판 높이가 덜 자라 끝에서 덜 굴렀을 수 있다 - 움직임이 끝나면 한 번 더
    const moving = typeof pane.getAnimations === "function" ? pane.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running") : [];
    if (moving.length > 0) void Promise.allSettled(moving.map((animation) => animation.finished)).then(schedule);
    // 긴 Tree는 굴러가는 길의 그리지 않은 구간이 어림 높이라(lib/use-row-window.ts) 멎은 자리에 줄이 붙으며 머리가 밀릴 수 있다 - 굴림이 멎으면 한 번 더 재서 맞춘다.
    // scrollend가 없는 브라우저는 줄이 붙는 것(MutationObserver)으로만 다시 맞춘다
    else if (next !== null && canHearScrollEnd) pane.addEventListener("scrollend", schedule, { once: true });
    else if (target.pending === undefined || pane.querySelector(target.pending) === null) stop();
  };
  const schedule = () => {
    if (!isDone && frame === null) frame = requestAnimationFrame(place);
  };
  // 줄이 붙고 빠지면(내용 받음 · 앞서 저절로 연 줄이 닫힘) 머리 자리가 움직인다
  const rows = new MutationObserver(schedule);
  rows.observe(pane, { childList: true, subtree: true });
  for (const name of REVEAL_STOP_EVENTS) window.addEventListener(name, stop, { capture: true, passive: true });
  const timer = setTimeout(stop, REVEAL_FOLLOW_MS);
  function stop() {
    if (isDone) return;
    isDone = true;
    pane?.removeEventListener("scrollend", schedule);
    rows.disconnect();
    for (const name of REVEAL_STOP_EVENTS) window.removeEventListener(name, stop, { capture: true });
    clearTimeout(timer);
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }
  place();
  return stop;
}

/** target이 바뀔 때마다 그에 맞는 첫 요소를 굴린다. null이면 아무것도 하지 않는다 */
export function useScrollIntoView(target: ScrollTarget | null): void {
  useEffect(() => {
    if (target === null) return;
    const el = document.querySelector(target.selector);
    if (el === null) return;
    if (target.block === "reveal") return followReveal(el, target);
    if (target.smooth !== true) {
      el.scrollIntoView({ block: target.block });
      return;
    }
    const { distance, viewport } = measureScroll(el);
    el.scrollIntoView({ block: target.block, behavior: readScrollBehavior(distance, viewport, isReducedMotion()) });
  }, [target]);
}
