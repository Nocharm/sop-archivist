// Assign 연습을 권한 적이 있는지 - 이 브라우저에만 남긴다(사용자 결정 2026-12-11: 첫 진입 때 한 번, 다시 보기는 도움말). 저장이 막혀도 이번 탭에서는 다시 뜨지 않는다.
"use client";

import { useSyncExternalStore } from "react";

/** 연습 Bundle의 id - 실제 묶음과 겹치지 않게 녹화(backend/scripts/dump_practice.py BUNDLE_ID)가 정한 값. 같은지는 practice/scenes.test.ts가 본다 */
export const PRACTICE_BUNDLE_ID = 999_999_999;
const SEEN_KEY = "sopa.practice.seen";
const CHANGE_EVENT = "sopa:practice";
let seenHere = false;

export function readPracticeSeen(): boolean {
  if (seenHere) return true;
  try {
    return window.localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

export function markPracticeSeen(): void {
  seenHere = true;
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch (err) {
    console.warn("practice invite not remembered", err);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 서버 그림과 첫 그림은 본 것으로 - 창이 잠깐 떴다 사라지지 않게 */
export function usePracticeSeen(): boolean {
  return useSyncExternalStore(subscribe, readPracticeSeen, () => true);
}

/** 연습 화면의 주소 - from은 끝나고 돌아갈 Bundle */
export function getPracticeHref(bundleId: number): string {
  return `/practice?from=${bundleId}`;
}
