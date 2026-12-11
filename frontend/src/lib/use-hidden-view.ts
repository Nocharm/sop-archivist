// 두 Tree의 숨은 줄 보기 하나(사용자 요청 2026-12-08 - As-is · To-be 따로 두지 않는다): 띠의 눈 단추와 H 짧게 누르기(사용자 요청 2026-12-10)가 켜고 끄고,
// H를 HOLD_PEEK_MS 동안 누르고 있으면 단추에 색이 차오른 뒤 떼기 전까지만 보인다(잠깐 보기 - 저장하지 않는다). 보기를 끄면 숨은 줄이 빠진 뒤 onHidden(고른 줄로 굴리기). 숨은 줄이 사라질 때는 HIDDEN_FADE_MS 동안 흐려진 뒤 빠진다(움직임 줄이기면 바로).
// 글쇠는 keyup까지 봐야 해서 배정 화면 글쇠 처리(useKeyHandler, keydown만) 대신 여기서 창에서 먼저(capture) 받는다 - 바닥 시트(use-bottom-sheet)와 같은 층 판정.
// 숨은 줄은 두 쪽 모두 처음 읽기에 실려 온다 - 보기를 바꿔도 다시 받지 않고, isShown을 받은 두 Tree가 숨은 문단 · 줄을 흐리게 그리거나 뺀다.
"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { findAssignKey, isTypingTarget, readKeyName } from "./assign-keys";

export const HOLD_PEEK_MS = 600; // H를 누르고 있어 숨은 줄이 보이기까지(ms) - 단추에 색이 차오르는 시간. 줄이면 H를 스치기만 해도 줄이 번쩍인다, 늘리면 기다림이 길다(사용자 요청 "1초보다 빠르게")
export const HIDDEN_FADE_MS = 160; // 숨은 줄이 흐려지며 빠지는 시간(ms) - styles/assign.css asg-hidden-out과 같은 값

const LAYER_SELECTOR = '[aria-modal="true"], .menu'; // 창이나 메뉴가 떠 있으면 글쇠는 그 층의 것이다(assign-board와 같은 판정)

export interface HiddenViewSource {
  /** 눈 단추로 켠 보기 */
  withHidden: boolean;
  setWithHidden: (withHidden: boolean) => void;
  /** 숨은 줄이 빠진 뒤(끄기 · 잠깐 보기 끝) - 줄이 줄어 고른 줄이 화면 밖으로 밀렸을 수 있다 */
  onHidden?: () => void;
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
  /** 숨은 줄이 흐려지며 빠지는 중 - 배정 판의 data-hidden-leaving */
  isLeaving: boolean;
  /** 눈 단추 */
  toggle: () => void;
  /** 보기를 켜고, 숨은 줄이 그려진 다음 프레임에 onShown(그 줄을 반짝이기) - 원본 종이의 "Hidden · Show" */
  show: (onShown: () => void) => void;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function useHiddenView(source: HiddenViewSource): HiddenView {
  const [isPeeking, setPeeking] = useState(false);
  const [fill] = useState(createFillStore);
  const setFilling = fill.set;
  const [isLeaving, setLeaving] = useState(false);
  const holdTimer = useRef<number | null>(null);
  const pressedAt = useRef<number | null>(null); // H를 누른 때(ms) - 떼는 때 짧게 눌렀는지 본다
  const fadeTimer = useRef<number | null>(null);

  /** 숨은 줄을 거두는 일(apply)을 흐려진 뒤에 - 흐리는 중에 다시 켜면 거두지 않는다 */
  function hideAfterFade(apply: () => void) {
    if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
    if (prefersReducedMotion()) {
      fadeTimer.current = null;
      setLeaving(false);
      apply();
      notifyHidden();
      return;
    }
    setLeaving(true);
    fadeTimer.current = window.setTimeout(() => {
      fadeTimer.current = null;
      setLeaving(false);
      apply();
      notifyHidden();
    }, HIDDEN_FADE_MS);
  }

  /** 빠진 뒤 그려진 다음 프레임에 알린다 - onHidden은 화면이 고정한 처리기(useLatestCallback)라 누른 때의 것을 그대로 쓴다 */
  function notifyHidden() {
    const onHidden = source.onHidden;
    if (onHidden !== undefined) requestAnimationFrame(() => onHidden());
  }

  /** 켜고 끄기 - 눈 단추 · H 짧게 누르기 */
  function toggleView() {
    if (source.withHidden) {
      hideAfterFade(() => source.setWithHidden(false));
      return;
    }
    cancelFade();
    // 잠깐 보는 중에 켰다 - 떼도 그대로 보인다
    source.setWithHidden(true);
  }

  function cancelFade() {
    if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
    fadeTimer.current = null;
    setLeaving(false);
  }

  const startPeek = useEffectEvent(() => {
    holdTimer.current = null;
    setFilling(false);
    if (source.withHidden) return;
    cancelFade();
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
    };
  }, []);

  return {
    isShown: source.withHidden || isPeeking,
    fill,
    isLeaving,
    toggle: toggleView,
    show: (onShown) => {
      if (!source.withHidden) toggleView();
      requestAnimationFrame(() => onShown());
    },
  };
}
