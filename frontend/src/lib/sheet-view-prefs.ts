// 시트 미리보기(Result preview · Export)의 보기 기억 - 표마다(시트의 testId) "폭에 맞추기" 켬/끔과 가로 굴림 자리를 이 브라우저에 둔다(사용자 요청 2026-12-12 H1:
// 창을 껐다 켜도 가로 자리를 잇는다). 저장이 막혀도 이번 탭에서는 바뀐 값으로 돈다. 창이 넓어져 표가 다 들면 가로 자리는 브라우저가 0으로 맞춘다.
"use client";

import { useSyncExternalStore } from "react";

const CHANGE_EVENT = "sopa:sheet-view";
const memory = new Map<string, string>();

function fitKey(viewKey: string): string {
  return `sopa.sheet.${viewKey}.fit`;
}

function leftKey(viewKey: string): string {
  return `sopa.sheet.${viewKey}.left`;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readValue(key: string): string | null {
  const remembered = memory.get(key);
  if (remembered !== undefined) return remembered;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeValue(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`sheet view pref not saved: ${key}`, err);
  }
}

/** 폭에 맞추기(옛 모양 - 9열을 창 폭에 눌러 담는다)가 켜졌나. 처음에는 꺼짐(칸마다 읽을 폭을 지키고 가로로 굴린다) */
export function useSheetFit(viewKey: string): boolean {
  return useSyncExternalStore(subscribe, () => readValue(fitKey(viewKey)) === "1", () => false);
}

export function setSheetFit(viewKey: string, isFit: boolean): void {
  writeValue(fitKey(viewKey), isFit ? "1" : "0");
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function titleKey(viewKey: string): string {
  return `sopa.sheet.${viewKey}.title`;
}

/** To-be Title 열을 보이나 - 처음에는 보인다. 표에서만이고 Excel에는 늘 있다(사용자 결정 2026-12-30) */
export function useSheetTitle(viewKey: string): boolean {
  return useSyncExternalStore(subscribe, () => readValue(titleKey(viewKey)) !== "0", () => true);
}

export function setSheetTitle(viewKey: string, isShown: boolean): void {
  writeValue(titleKey(viewKey), isShown ? "1" : "0");
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** 지난번 가로 굴림 자리(px) - 없으면 0 */
export function readSheetLeft(viewKey: string): number {
  const value = Number(readValue(leftKey(viewKey)));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 굴릴 때마다 부른다 - 다시 그리지 않으므로 알리지 않는다 */
export function writeSheetLeft(viewKey: string, left: number): void {
  const value = String(Math.round(left));
  if (memory.get(leftKey(viewKey)) === value) return;
  writeValue(leftKey(viewKey), value);
}
