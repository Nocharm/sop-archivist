// 보낸 뒤 넘어가기의 상태 · 타이머(사용자 요청 2026-12-06) - 머묾(확정 표시) → 넘어감(onGo) → 막 넘어온 잠깐(오른쪽 칸 · 커서 줄 전환). 시간 · 글쇠 판정은 lib/advance-motion.ts.
// 화면 파일은 타이머를 두지 않고 이 훅의 start · finish · cancel만 부른다(source-rules 이펙트 · 타이머 예산).
"use client";

import { useEffect, useRef, useState } from "react";

import { ADVANCE_ARRIVE_MS } from "@/lib/advance-motion";
import { useLatestCallback } from "@/lib/use-latest-callback";

export interface AdvanceMotion<T, R> {
  /** 머무는 중인 넘어가기(start에 준 값) - 없으면 null */
  pending: T | null;
  /** 막 넘어온 동안 a · b(넘어갈 때마다 바뀌어 CSS 움직임이 다시 돈다), 아니면 null */
  arrive: "a" | "b" | null;
  /** dwellMs 머문 뒤 onGo(pending) - 머무는 넘어가기가 있으면 갈아 끼운다 */
  start: (pending: T, dwellMs: number) => void;
  /** 머물기를 끝내고 바로 넘어간다 - onGo의 값(머무는 것이 없었으면 null) */
  finish: () => R | null;
  /** 넘어가지 않는다 */
  cancel: () => void;
}

/** 움직임 줄이기가 켜졌나 - matchMedia가 없는 곳(시험)은 아니라고 본다 */
export function isReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** onGo는 넘어갈 때 마지막 렌더의 것이 불린다 - null을 돌려주면(넘어가지 않았다) 막 넘어온 전환도 없다 */
export function useAdvanceMotion<T, R>(onGo: (pending: T) => R | null): AdvanceMotion<T, R> {
  const go = useLatestCallback(onGo);
  const [pending, setPending] = useState<T | null>(null);
  const [arriveSeq, setArriveSeq] = useState(0);
  const [isArriving, setIsArriving] = useState(false);
  // 타이머 · 글쇠가 같은 틱에 읽는 값 - 상태는 다음 렌더에야 바뀐다
  const pendingRef = useRef<T | null>(null);
  const dwellTimer = useRef<number | null>(null);
  const arriveTimer = useRef<number | null>(null);

  function clearDwell() {
    if (dwellTimer.current !== null) window.clearTimeout(dwellTimer.current);
    dwellTimer.current = null;
  }

  function fire(): R | null {
    clearDwell();
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    if (current === null) return null;
    const result = go(current);
    if (result === null) return null;
    setArriveSeq((seq) => seq + 1);
    setIsArriving(true);
    if (arriveTimer.current !== null) window.clearTimeout(arriveTimer.current);
    arriveTimer.current = window.setTimeout(() => {
      arriveTimer.current = null;
      setIsArriving(false);
    }, ADVANCE_ARRIVE_MS);
    return result;
  }

  function start(next: T, dwellMs: number) {
    clearDwell();
    pendingRef.current = next;
    setPending(next);
    dwellTimer.current = window.setTimeout(fire, dwellMs);
  }

  function cancel() {
    if (pendingRef.current === null) return;
    clearDwell();
    pendingRef.current = null;
    setPending(null);
  }

  // 화면을 떠나면 남은 타이머를 지운다 - 떠난 화면의 커서를 옮기지 않게
  useEffect(
    () => () => {
      if (dwellTimer.current !== null) window.clearTimeout(dwellTimer.current);
      if (arriveTimer.current !== null) window.clearTimeout(arriveTimer.current);
    },
    [],
  );

  return { pending, arrive: isArriving ? (arriveSeq % 2 === 1 ? "a" : "b") : null, start, finish: () => (pendingRef.current === null ? null : fire()), cancel };
}
