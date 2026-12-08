// 두 Tree의 숨은 줄 잠깐 보기(사용자 요청 2026-12-08) - H를 HOLD_PEEK_MS 동안 누르고 있으면 그동안만 true, 떼거나 창 밖으로 포커스가 가면 false.
// 저장하는 켜고 끄기가 아니다. keyup까지 봐야 해서 배정 화면 글쇠 처리(useKeyHandler, keydown만) 대신 여기서 창에서 먼저(capture) 받는다 - 바닥 시트(use-bottom-sheet)와 같은 층 판정.
"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { findAssignKey, isTypingTarget, readKeyName } from "./assign-keys";

export const HOLD_PEEK_MS = 1000; // 숨은 줄이 보이기까지 누르고 있는 시간(ms) - 줄이면 H를 잘못 건드려도 줄이 번쩍인다, 늘리면 기다림이 길다(사용자 요청 "1초")

const LAYER_SELECTOR = '[aria-modal="true"], .menu'; // 창이나 메뉴가 떠 있으면 글쇠는 그 층의 것이다(assign-board와 같은 판정)

/** onChange는 보기가 켜지고 꺼질 때 - 이벤트에서 부른다(이펙트로 따라가지 않는다) */
export function useHoldPeek(onChange: (isPeeking: boolean) => void): boolean {
  const [isPeeking, setPeeking] = useState(false);
  const timer = useRef<number | null>(null);

  const apply = useEffectEvent((next: boolean) => {
    setPeeking(next);
    onChange(next);
  });

  const stop = useEffectEvent(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    if (isPeeking) apply(false);
  });

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || findAssignKey(event)?.id !== "peek_hidden") return;
    if (isTypingTarget(event.target) || document.querySelector(LAYER_SELECTOR) !== null) return;
    event.preventDefault();
    // 누르는 동안의 키 반복은 처음 누름의 타이머를 그대로 둔다
    if (event.repeat || timer.current !== null || isPeeking) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      apply(true);
    }, HOLD_PEEK_MS);
  });

  const handleKeyUp = useEffectEvent((event: KeyboardEvent) => {
    if (readKeyName(event) === "h") stop();
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event);
    const onKeyUp = (event: KeyboardEvent) => handleKeyUp(event);
    // 창 밖으로 포커스가 가면 keyup이 오지 않는다
    const onBlur = () => stop();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  return isPeeking;
}
