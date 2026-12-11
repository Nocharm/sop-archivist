// Preview 배치의 기억 - 어디에 서는지(탭 · 떠 있는 창 · 옆 칸), 위아래 손잡이의 몫, 떠 있는 창의 자리 · 크기를 이 브라우저에 남긴다(사용자 결정 2026-12-05 D21).
// 저장이 막혀도 이번 탭에서는 바뀐 값으로 돈다(lib/assign-layout.ts와 같은 길). 읽은 글을 푸는 규칙과 한계는 lib/preview-model.ts.
"use client";

import { useSyncExternalStore } from "react";

import { clampSplit, formatFloatRect, parseFloatRect, parsePreviewDock, parseSplit, type FloatRect, type PreviewDock } from "@/lib/preview-model";

const DOCK_KEY = "sopa.assign.previewDock";
const SPLIT_KEY = "sopa.assign.previewSplit";
const FLOAT_KEY = "sopa.assign.previewFloat";
const CHANGE_EVENT = "sopa:preview-layout";
const SEP = "|";
const SERVER_SNAPSHOT = `tab${SEP}${SEP}`;
const memory = new Map<string, string | null>();
let dockOverride: PreviewDock | null = null;

export interface PreviewLayout {
  dock: PreviewDock;
  /** As-is 판의 몫(0.2~0.8) */
  split: number;
  /** 떠 있는 창을 둔 적이 없으면 null - 띄울 때 처음 자리를 잰다 */
  float: FloatRect | null;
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
    console.warn(`preview layout not saved: ${key}`, err);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function parseLayout(dock: string | null, split: string | null, float: string | null): PreviewLayout {
  return { dock: parsePreviewDock(dock), split: parseSplit(split), float: parseFloatRect(float) };
}

export function readPreviewLayout(): PreviewLayout {
  return parseLayout(dockOverride ?? readValue(DOCK_KEY), readValue(SPLIT_KEY), readValue(FLOAT_KEY));
}

export function setPreviewDock(dock: PreviewDock): void {
  writeValue(DOCK_KEY, dock);
}

/** 저장하지 않고 잠시 덮는다(Assign 연습, assign-layout.overrideRightFolded와 같은 까닭). null이면 거둔다 */
export function overridePreviewDock(dock: PreviewDock | null): void {
  dockOverride = dock;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** 위아래 몫을 남긴다 - null이면 기본(손잡이를 두 번 눌렀다) */
export function setPreviewSplit(ratio: number | null): void {
  writeValue(SPLIT_KEY, ratio === null ? null : String(Math.round(clampSplit(ratio) * 1000) / 1000));
}

export function setPreviewFloat(rect: FloatRect): void {
  writeValue(FLOAT_KEY, formatFloatRect(rect));
}

// useSyncExternalStore는 같은 값이면 같은 참조를 바란다 - 글 한 줄로 읽고 화면에서 푼다
function readSnapshot(): string {
  return [dockOverride ?? readValue(DOCK_KEY) ?? "", readValue(SPLIT_KEY) ?? "", readValue(FLOAT_KEY) ?? ""].join(SEP);
}

/** 서버 그림과 첫 그림은 기본 배치(탭 · 반반 · 창 자리 없음) */
export function usePreviewLayout(): PreviewLayout {
  const [dock, split, float] = useSyncExternalStore(subscribe, readSnapshot, () => SERVER_SNAPSHOT).split(SEP);
  return parseLayout(dock === "" ? null : dock, split === "" ? null : split, float === "" ? null : float);
}
