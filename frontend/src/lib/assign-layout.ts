// 배정 화면 배치의 기억 - 오른쪽 칸의 폭(경계를 끌어 정한 값)과 접힘을 이 브라우저에 남긴다(사용자 결정 2026-12-05 D12 폭 360~720px, D16 접기).
// 저장이 막혀도 이번 탭에서는 바뀐 값으로 돈다(lib/help-prefs.ts와 같은 길). 폭을 정한 적이 없으면 null - 칸은 CSS의 기본 비율로 선다(styles/assign.css .asg-cols).
"use client";

import { useSyncExternalStore } from "react";

export const RIGHT_WIDTH_MIN = 360; // px - 경계를 끌어 줄일 수 있는 오른쪽 칸의 가장 좁은 폭. 내리면 판단 단추 두 줄이 눌린다
export const RIGHT_WIDTH_MAX = 720; // px - 가장 넓은 폭. 올리면 좁은 창에서 Trees가 최소 폭까지 밀린다(그 뒤로는 CSS가 막는다)
export const RIGHT_WIDTH_STEP = 16; // px - 경계에서 화살표 글쇠 한 번

const WIDTH_KEY = "sopa.assign.rightWidth";
const FOLDED_KEY = "sopa.assign.rightFolded";
const CHANGE_EVENT = "sopa:assign-layout";
const SERVER_SNAPSHOT = ":0";
const memory = new Map<string, string | null>();
let foldedOverride: boolean | null = null;

export interface AssignLayout {
  /** 사람이 정한 오른쪽 칸 폭(px) - 정한 적이 없으면 null(기본 비율) */
  rightWidth: number | null;
  /** 오른쪽 칸을 아이콘 레일로 접었다 */
  rightFolded: boolean;
}

/** 끌어 정한 폭을 360~720px 안의 정수로 */
export function clampRightWidth(px: number): number {
  return Math.round(Math.min(Math.max(px, RIGHT_WIDTH_MIN), RIGHT_WIDTH_MAX));
}

/** 저장된 글에서 배치를 읽는다 - 수가 아닌 폭은 버리고(기본 비율), 범위를 벗어난 폭은 안으로 넣는다 */
export function parseAssignLayout(width: string | null, folded: string | null): AssignLayout {
  const px = width === null || width.trim() === "" ? Number.NaN : Number(width);
  return { rightWidth: Number.isFinite(px) ? clampRightWidth(px) : null, rightFolded: folded === "1" };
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

function writeValue(key: string, value: string | null): void {
  memory.set(key, value);
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`assign layout not saved: ${key}`, err);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function readAssignLayout(): AssignLayout {
  const layout = parseAssignLayout(readValue(WIDTH_KEY), readValue(FOLDED_KEY));
  return foldedOverride === null ? layout : { ...layout, rightFolded: foldedOverride };
}

/** 오른쪽 칸 폭을 남긴다 - null이면 기본 비율로 돌아간다(경계를 두 번 눌렀다) */
export function setRightWidth(px: number | null): void {
  writeValue(WIDTH_KEY, px === null ? null : String(clampRightWidth(px)));
}

export function setRightFolded(isFolded: boolean): void {
  writeValue(FOLDED_KEY, isFolded ? "1" : "0");
}

/** 저장하지 않고 잠시 덮는다(Assign 연습) - 도중에 새로 고쳐도 사람이 정한 값이 남는다. null이면 거둔다 */
export function overrideRightFolded(isFolded: boolean | null): void {
  foldedOverride = isFolded;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// useSyncExternalStore는 같은 값이면 같은 참조를 바란다 - 글자 한 줄로 읽고 화면에서 푼다
function readSnapshot(): string {
  const layout = readAssignLayout();
  return `${layout.rightWidth ?? ""}:${layout.rightFolded ? "1" : "0"}`;
}

/** 서버 그림과 첫 그림은 기본 배치(폭은 비율, 펼침) */
export function useAssignLayout(): AssignLayout {
  const [width, folded] = useSyncExternalStore(subscribe, readSnapshot, () => SERVER_SNAPSHOT).split(":");
  return parseAssignLayout(width, folded);
}
