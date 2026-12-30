// 두 Tree의 숨은 줄 보기 하나(사용자 요청 2026-12-08 - As-is · To-be 따로 두지 않는다): 띠의 눈 단추와 H 짧게 누르기(사용자 요청 2026-12-10)가 켜고 끄고,
// H를 HOLD_PEEK_MS 동안 누르고 있으면 단추에 색이 차오른 뒤 떼기 전까지만 보인다(잠깐 보기 - 저장하지 않는다).
// 켜고 끌 때 두 Tree의 고른 줄은 화면 높이 그대로 있고 둘레 줄만 새 자리로 미끄러진다(lib/tree-pin.ts, 사용자 결정 2026-12-15 시안 B - 숨은 줄이 고른 줄 위에 끼어 고른 줄이 화면 밖으로 밀렸다).
// 숨은 줄은 옅게 나타나고 HIDDEN_FADE_MS 동안 흐려진 뒤 빠진다(움직임 줄이기면 바로) - 판에 보이는 줄에만 건다. 숨은 줄마다 CSS 애니메이션을 걸면
// 큰 묶음(To-be 숨은 문단 5천 개)에서 켜고 끌 때 스타일 계산이 수십 초 멈췄다(2026-12-15 조사 - 켜기 4초 · 끄기 26초, 보이는 줄만이면 0.3초 · 0.1초).
// 글쇠는 keyup까지 봐야 해서 배정 화면 글쇠 처리(useKeyHandler, keydown만) 대신 여기서 창에서 먼저(capture) 받는다 - 바닥 시트(use-bottom-sheet)와 같은 층 판정.
// 숨은 줄은 두 쪽 모두 처음 읽기에 실려 온다 - 보기를 바꿔도 다시 받지 않고, isShown을 받은 두 Tree가 숨은 문단 · 줄을 흐리게 그리거나 뺀다.
"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { findAssignKey, isTypingTarget, readKeyName } from "./assign-keys";
import { readPinMotion, readTreePins, restoreTreePins, type TreePin } from "./tree-pin";

export const HOLD_PEEK_MS = 600; // H를 누르고 있어 숨은 줄이 보이기까지(ms) - 단추에 색이 차오르는 시간. 줄이면 H를 스치기만 해도 줄이 번쩍인다, 늘리면 기다림이 길다(사용자 요청 "1초보다 빠르게")
export const HIDDEN_FADE_MS = 160; // 숨은 줄이 흐려지며 빠지는 시간(ms) - 늘리면 끄기가 굼뜨다
const HIDDEN_IN_MS = 180; // 숨은 줄이 옅게 나타나는 시간(ms) - styles/assign.css asg-hidden-in(원본 종이 Show의 반짝임)과 같은 값
const HIDDEN_SELECTOR = ":is(.asg-line, .asg-para)[data-hidden]";
const LIST_SELECTOR = "[data-fold-motion]"; // 두 Tree의 줄 목록(굴리는 칸)

const LAYER_SELECTOR = '[aria-modal="true"], .menu, .stw'; // 창이나 메뉴가 떠 있으면 글쇠는 그 층의 것이다(assign-board와 같은 판정)

export interface HiddenViewSource {
  /** 눈 단추로 켠 보기 */
  withHidden: boolean;
  setWithHidden: (withHidden: boolean) => void;
  /** 두 Tree를 품은 판(.asg-board) - 눈높이 고정 · 나타나고 빠지는 움직임을 여기 보이는 줄에만 건다 */
  root: HTMLElement | null;
}

/** H 차오름 - 단추만 구독한다(배정 판 상태에 두면 누르기 시작 · 다 찰 때마다 판 전체가 다시 그려진다, 넘김 L2) */
export interface FillStore {
  read: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

/** 차오름 저장소를 읽는다 - 단추 컴포넌트에서만 */
export function useFilling(store: FillStore): boolean {
  return useSyncExternalStore(store.subscribe, store.read, () => false);
}

function createFillStore(): FillStore & { set: (isFilling: boolean) => void } {
  let isFilling = false;
  const listeners = new Set<() => void>();
  return {
    read: () => isFilling,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      if (next === isFilling) return;
      isFilling = next;
      for (const listener of listeners) listener();
    },
  };
}

export interface HiddenView {
  /** 두 Tree가 숨은 줄을 그린다 - 켰거나 잠깐 보는 중 */
  isShown: boolean;
  /** H를 누르고 있어 단추에 색이 차오르는 중 - useFilling으로 읽는다 */
  fill: FillStore;
  /** 눈 단추 */
  toggle: () => void;
  /** 보기를 켜고, 숨은 줄이 그려진 다음 프레임에 onShown(그 줄을 반짝이기) - 원본 종이의 "Hidden · Show" */
  show: (onShown: () => void) => void;
}

/** 줄 목록마다 칸 안에 보이는 숨은 줄 · 문단 - 줄은 차례대로라 칸 아래를 지나면 멈춘다(접힌 곳의 줄은 높이 0이라 건너뛴다) */
function listShownHidden(root: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (const body of root.querySelectorAll<HTMLElement>(LIST_SELECTOR)) {
    const view = body.getBoundingClientRect();
    for (const el of body.querySelectorAll<HTMLElement>(HIDDEN_SELECTOR)) {
      const box = el.getBoundingClientRect();
      if (box.height === 0 || box.bottom <= view.top) continue;
      if (box.top >= view.bottom) break;
      found.push(el);
    }
  }
  return found;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function useHiddenView(source: HiddenViewSource): HiddenView {
  const [isPeeking, setPeeking] = useState(false);
  const [fill] = useState(createFillStore);
  const setFilling = fill.set;
  const holdTimer = useRef<number | null>(null);
  const pressedAt = useRef<number | null>(null); // H를 누른 때(ms) - 떼는 때 짧게 눌렀는지 본다
  const fadeTimer = useRef<number | null>(null);
  const fading = useRef<Animation[]>([]); // 흐려지는 중인 줄의 움직임 - 다시 켜면 거둔다
  const pins = useRef<TreePin[] | null>(null); // 켜고 끄기 직전에 잰 눈높이 - 바뀐 커밋에서 한 번 쓴다
  const root = source.root;
  const isShown = source.withHidden || isPeeking;

  // 숨은 줄이 막 그려지거나 빠졌다 - 그리기 전에 눈높이를 되돌리고, 켰으면 보이는 숨은 줄만 옅게 들인다
  useLayoutEffect(() => {
    const before = pins.current;
    pins.current = null;
    if (root === null) return;
    const motion = readPinMotion();
    if (before !== null) restoreTreePins(before, motion);
    if (!isShown || motion === null) return;
    for (const el of listShownHidden(root)) el.animate([{ opacity: 0, offset: 0 }], { duration: HIDDEN_IN_MS, easing: "ease-out" });
  }, [isShown, root]);

  /** 바꾸기 직전 - 두 Tree의 눈높이를 잰다 */
  function readPins() {
    pins.current = root === null ? null : readTreePins(root);
  }

  /** 숨은 줄을 거두는 일(apply)을 흐려진 뒤에 - 흐리는 중에 다시 켜면 거두지 않는다 */
  function hideAfterFade(apply: () => void) {
    cancelFade();
    const leaving = root === null || prefersReducedMotion() ? [] : listShownHidden(root);
    if (leaving.length === 0) {
      readPins();
      apply();
      return;
    }
    // 흐리기만 한다(자리는 그대로) - 빠지기 직전에 잰 높이가 흐리는 움직임에 어긋나지 않게
    fading.current = leaving.map((el) => el.animate([{ opacity: 0 }], { duration: HIDDEN_FADE_MS, easing: "ease-in", fill: "forwards" }));
    fadeTimer.current = window.setTimeout(() => {
      fadeTimer.current = null;
      const animations = fading.current;
      fading.current = [];
      // 빠진 뒤에 거둔다 - 먼저 거두면 빠지기 전 한 프레임 진하게 돌아온다. 남는 줄(커서 문단 등)은 원래 흐림으로
      readPins();
      flushSync(apply);
      for (const animation of animations) animation.cancel();
    }, HIDDEN_FADE_MS);
  }

  /** 켜고 끄기 - 눈 단추 · H 짧게 누르기 */
  function toggleView() {
    if (source.withHidden) {
      hideAfterFade(() => source.setWithHidden(false));
      return;
    }
    cancelFade();
    // 잠깐 보는 중에 켰다 - 떼도 그대로 보인다(이미 보이니 잴 것이 없다)
    if (!isPeeking) readPins();
    source.setWithHidden(true);
  }

  function cancelFade() {
    if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
    fadeTimer.current = null;
    for (const animation of fading.current) animation.cancel();
    fading.current = [];
  }

  const startPeek = useEffectEvent(() => {
    holdTimer.current = null;
    setFilling(false);
    if (source.withHidden) return;
    cancelFade();
    readPins();
    setPeeking(true);
  });

  const endPeek = useEffectEvent(() => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setFilling(false);
    if (!isPeeking) return;
    const stop = () => setPeeking(false);
    // 그사이 눈 단추로 켰으면 그대로 보인다 - 거둘 것이 없다
    if (source.withHidden) stop();
    else hideAfterFade(stop);
  });

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || findAssignKey(event)?.id !== "peek_hidden") return;
    if (isTypingTarget(event.target) || document.querySelector(LAYER_SELECTOR) !== null) return;
    event.preventDefault();
    if (!event.repeat && pressedAt.current === null) pressedAt.current = Date.now();
    // 누르는 동안의 키 반복은 처음 누름의 타이머를 그대로 둔다. 이미 보이면(켰거나 보는 중) 차오를 것이 없다
    if (event.repeat || holdTimer.current !== null || isPeeking || source.withHidden) return;
    setFilling(true);
    holdTimer.current = window.setTimeout(() => startPeek(), prefersReducedMotion() ? 0 : HOLD_PEEK_MS);
  });

  const handleKeyUp = useEffectEvent((event: KeyboardEvent) => {
    if (readKeyName(event) !== "h") return;
    const startedAt = pressedAt.current;
    pressedAt.current = null;
    // 짧게 눌렀다(차오르기 전에 뗌) - 켜고 끈다. 움직임 줄이기면 바로 잠깐 보기가 시작됐으니 그것을 거두고 켠다
    if (startedAt !== null && Date.now() - startedAt < HOLD_PEEK_MS) {
      if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
      setFilling(false);
      setPeeking(false);
      toggleView();
      return;
    }
    endPeek();
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event);
    const onKeyUp = (event: KeyboardEvent) => handleKeyUp(event);
    // 창 밖으로 포커스가 가면 keyup이 오지 않는다
    const onBlur = () => {
      pressedAt.current = null;
      endPeek();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
      if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
      for (const animation of fading.current) animation.cancel();
    };
  }, []);

  return {
    isShown,
    fill,
    toggle: toggleView,
    show: (onShown) => {
      if (!source.withHidden) toggleView();
      requestAnimationFrame(() => onShown());
    },
  };
}
