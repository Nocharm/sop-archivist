// 고른 자리가 늘 보이게 하는 훅 - 굴릴 곳이 바뀌면 그 요소를 굴린다. 글쇠로 옮긴 커서는 가장 가까운 쪽으로만(이미 보이면 그대로),
// 처음 여는 문서(Documents에서 온 `?doc=`)는 그 머리를 칸 위로. 보낸 뒤 넘어가기(smooth)는 가까우면 부드럽게, 멀면 바로(lib/advance-motion.ts readScrollBehavior).
// 섹션을 펼쳐 보일 때(reveal - 추천 가리키기 · Batch 줄)는 머리를 판 가운데 조금 위에 두고 펼친 내용이 보이게(자리는 lib/link-lines.ts planRevealScroll) -
// 내용 줄을 받아 오거나 아코디언이 열리며 높이가 바뀌는 동안 다시 맞추고, 사람이 무엇이든 누르거나 굴리면 멈춘다.
// Tree의 줄은 자리를 잡은 뒤에도 잠깐 붙든다(keepRowPlace) - 위에 길게 펼친 내용이 닫히면 고른 줄이 그만큼 끌려 올라가 화면 밖으로 나갔다(사용자 요청 2026-12-29).
"use client";

import { useEffect, useLayoutEffect } from "react";

import { readScrollBehavior } from "@/lib/advance-motion";
import { planRevealScroll } from "@/lib/link-lines";
import { readPinMotion } from "@/lib/tree-pin";
import { isReducedMotion } from "@/lib/use-advance-motion";
import { TREE_MOTION_EVENT } from "@/lib/use-tree-fold-motion";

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
  /** reveal에서 굴러가지 않고 그 자리에 바로 선다(찾기 · 거름을 풀 때, 사용자 요청 2026-12-30) - 목록이 통째로 바뀐 순간이라 맨 위부터 훑어 내려가면 길을 잃는다 */
  isInstant?: boolean;
  /** reveal이 자리를 잡고 멎은 뒤 그 줄로 부른다(받은 곳에서 온 줄의 반짝임) - 그 전에 사람이 다른 것을 누르거나 굴리면 부르지 않는다 */
  onShown?: (row: HTMLElement) => void;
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

const ROW_LIST = "[data-fold-motion]"; // 두 Tree의 줄 목록(굴리는 칸)
/** 여닫는 움직임이 끝난 뒤 더 붙드는 시간(ms) - 닫힌 줄이 실제로 빠지는 커밋까지 덮는다. 줄이면 느린 PC에서 끝에 한 번 튀고, 늘리면 스크롤 막대를 바로 잡을 때 다툰다 */
const KEEP_SLACK_MS = 150;
/** 부드러운 굴림이 멎기를 기다리는 가장 긴 시간(ms) */
const KEEP_SHOWN_MAX_MS = 1500;
const keepers = new WeakMap<Element, () => void>();

/**
 * 줄이 밀린 까닭이 줄 높이가 아니라 다른 굴림인가 - 굴린 만큼(moved) 줄이 거꾸로 갔다(gap). 줄 창 · 핀이 높이를 되맞춘 굴림은 줄이 제자리라 아니고,
 * 내용이 짧아져 끝에 걸린 것(브라우저가 줄인 scrollTop)도 아니다
 */
function isScrolledAway(pane: HTMLElement, moved: number, gap: number): boolean {
  if (Math.abs(moved) < 1) return false;
  const isClamped = moved < 0 && pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1;
  return !isClamped && Math.abs(gap + moved) < Math.abs(moved) / 2;
}

/**
 * Tree의 줄을 지금 화면 높이에 붙든다 - 앞서 저절로 연 내용이 닫히고 새 내용이 열리는 동안 프레임마다 굴려 맞춘다. 고르기 처리의 상태를 바꾸기 전이나 굴린 바로 뒤에 부른다.
 * 브라우저의 스크롤 앵커링은 펼친 내용이 화면에 걸쳐 있으면 그 내용을 붙들어 고른 줄을 놓치므로 그동안 끈다. 칸마다 하나, 사람이나 다른 굴림(굴림 막대 · 보낸 곳으로 가기)이 칸을 옮기면 놓는다.
 * isShownOnly - 붙들지 않고, 굴림과 움직임이 멎은 뒤 줄이 화면 밖이면 한 번 더 보이게 한다(부드럽게 넘어가는 중이라 높이를 못 박을 수 없을 때)
 */
export function keepRowPlace(selector: string, isShownOnly = false): () => void {
  const row = document.querySelector(selector);
  const pane = row?.closest<HTMLElement>(ROW_LIST) ?? null;
  if (row === null || pane === null) return () => {};
  keepers.get(pane)?.();
  const top = row.getBoundingClientRect().top - pane.getBoundingClientRect().top;
  const startedAt = performance.now();
  let until = startedAt + (readPinMotion()?.ms ?? 0) + KEEP_SLACK_MS;
  let lastScrollTop = Number.NaN;
  let frame = requestAnimationFrame(place);
  const anchorBefore = pane.style.overflowAnchor;
  if (!isShownOnly) pane.style.overflowAnchor = "none";
  let keptScrollTop = pane.scrollTop;

  function place() {
    const el = pane?.querySelector(selector) ?? null;
    if (pane === null || el === null) return stop();
    const now = performance.now();
    if (!isShownOnly) {
      const gap = el.getBoundingClientRect().top - pane.getBoundingClientRect().top - top;
      if (isScrolledAway(pane, pane.scrollTop - keptScrollTop, gap)) return stop();
      if (Math.abs(gap) >= 0.5) pane.scrollTop += gap;
      keptScrollTop = pane.scrollTop;
      if (now >= until) return stop();
    } else {
      const isStill = pane.scrollTop === lastScrollTop;
      lastScrollTop = pane.scrollTop;
      if (now >= until && (isStill || now - startedAt >= KEEP_SHOWN_MAX_MS)) {
        if (measureScroll(el).distance > 0) el.scrollIntoView({ block: "nearest", behavior: isReducedMotion() ? "auto" : "smooth" });
        return stop();
      }
    }
    frame = requestAnimationFrame(place);
  }
  function extend(event: Event) {
    const ms = event instanceof CustomEvent ? Number((event.detail as { ms?: number } | null)?.ms ?? 0) : 0;
    until = Math.max(until, performance.now() + ms + KEEP_SLACK_MS);
  }
  function stop() {
    cancelAnimationFrame(frame);
    if (pane === null || keepers.get(pane) !== stop) return;
    keepers.delete(pane);
    if (!isShownOnly) pane.style.overflowAnchor = anchorBefore;
    pane.removeEventListener(TREE_MOTION_EVENT, extend);
    pane.removeEventListener("wheel", stop);
    pane.removeEventListener("touchmove", stop);
  }
  keepers.set(pane, stop);
  pane.addEventListener(TREE_MOTION_EVENT, extend);
  pane.addEventListener("wheel", stop, { passive: true });
  pane.addEventListener("touchmove", stop, { passive: true });
  return stop;
}

/** reveal 맞추기를 이어 가는 가장 긴 시간(ms) - 내용 줄 받기 · 아코디언(약 160ms)이 이 안에 끝난다. 늘리면 느린 받기도 따라가지만 늦은 굴림이 튈 수 있다 */
const REVEAL_FOLLOW_MS = 3000;
/** 사람이 다른 것을 하려는 입력 - 그 뒤로는 reveal 맞추기가 굴리지 않는다(따라 굴리기 · 찾기 굴림 · 사람 굴림과 다투지 않게) */
const REVEAL_STOP_EVENTS = ["pointerdown", "keydown", "wheel", "touchmove"] as const;

/** 섹션 머리를 판 가운데 조금 위로, 펼친 내용이 보이게 굴리고 높이가 자리를 잡을 때까지 다시 맞춘다. 정리 함수를 돌려준다 */
function followReveal(head: Element, target: ScrollTarget): () => void {
  const pane = findScrollParent(head);
  if (pane === null) {
    if (head instanceof HTMLElement) target.onShown?.(head); // 굴릴 것이 없는 짧은 Tree
    return () => {};
  }
  keepers.get(pane)?.();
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
    if (next !== null) pane.scrollTo({ top: next, behavior: target.isInstant === true || isReducedMotion() ? "auto" : "smooth" });
    // 아코디언이 여닫히는 동안 판 높이가 덜 자라 끝에서 덜 굴렀을 수 있다 - 움직임이 끝나면 한 번 더
    const moving = typeof pane.getAnimations === "function" ? pane.getAnimations({ subtree: true }).filter((animation) => animation.playState === "running") : [];
    if (moving.length > 0) void Promise.allSettled(moving.map((animation) => animation.finished)).then(schedule);
    // 긴 Tree는 굴러가는 길의 그리지 않은 구간이 어림 높이라(lib/use-row-window.ts) 멎은 자리에 줄이 붙으며 머리가 밀릴 수 있다 - 굴림이 멎으면 한 번 더 재서 맞춘다.
    // scrollend가 없는 브라우저는 줄이 붙는 것(MutationObserver)으로만 다시 맞춘다
    else if (next !== null && canHearScrollEnd) pane.addEventListener("scrollend", schedule, { once: true });
    else if (target.pending === undefined || pane.querySelector(target.pending) === null) settle();
  };
  /** 자리를 잡았다 - 멈추고 그 줄을 알린다 */
  function settle() {
    if (isDone) return;
    stop();
    const row = pane?.querySelector<HTMLElement>(target.selector) ?? null;
    if (row !== null) target.onShown?.(row);
  }
  const schedule = () => {
    if (!isDone && frame === null) frame = requestAnimationFrame(place);
  };
  // 줄이 붙고 빠지면(내용 받음 · 앞서 저절로 연 줄이 닫힘) 머리 자리가 움직인다
  const rows = new MutationObserver(schedule);
  rows.observe(pane, { childList: true, subtree: true });
  for (const name of REVEAL_STOP_EVENTS) window.addEventListener(name, stop, { capture: true, passive: true });
  const timer = setTimeout(settle, REVEAL_FOLLOW_MS);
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
  // 바로 서는 것은 그리기 전에 - 뒤에 하면 바뀐 목록의 맨 위가 한 번 비친다
  useLayoutEffect(() => {
    if (target?.isInstant !== true) return;
    const el = document.querySelector(target.selector);
    return el === null ? undefined : followReveal(el, target);
  }, [target]);
  useEffect(() => {
    if (target === null || target.isInstant === true) return;
    const el = document.querySelector(target.selector);
    if (el === null) return;
    if (target.block === "reveal") return followReveal(el, target);
    if (target.smooth !== true) {
      el.scrollIntoView({ block: target.block });
      return keepRowPlace(target.selector);
    }
    const { distance, viewport } = measureScroll(el);
    el.scrollIntoView({ block: target.block, behavior: readScrollBehavior(distance, viewport, isReducedMotion()) });
    return keepRowPlace(target.selector, distance > 0);
  }, [target]);
}
