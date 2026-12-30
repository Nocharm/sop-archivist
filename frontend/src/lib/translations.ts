// 영문으로 바꾸기의 기다림과 도착한 영문(사용자 결정 2026-12-30) - 칸이나 창을 떠나도, 바닥 시트를 닫아도 이어지게 화면 밖에 둔다.
// 도착한 영문은 저절로 들어가지 않는다: 그 칸에 보여 주고 사람이 넣기를 눌러야 바뀐다. 새로 고치면 사라진다(저장하지 않은 제안이다).
"use client";

import { useSyncExternalStore } from "react";

import type { PickField, WordingCounts } from "@/lib/api-assign";

const MAX_ASKED = 1000; // 서버가 받는 글자 수(backend pick_suggest.ENTERED_MAX)

export interface Translation {
  /** 청한 글 - 지금 글과 다르면 앞서 쓴 글의 영문이다 */
  source: string;
  /** 도착한 영문 - 기다리는 중이면 null */
  english: string | null;
  wording: WordingCounts | null;
}

export type Translations = ReadonlyMap<string, Translation>;

let current: Translations = new Map();
const listeners = new Set<() => void>();

function put(key: string, next: Translation | null): void {
  const map = new Map(current);
  if (next === null) map.delete(key);
  else map.set(key, next);
  current = map;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const NONE: Translations = new Map();

export const getTranslations = (): Translations => current;

export function useTranslations(): Translations {
  return useSyncExternalStore(subscribe, getTranslations, () => NONE);
}

/** 서버에 보내는 꼴의 글 - 같은 글인지도 이 꼴로 견준다 */
export function readAskedText(text: string): string {
  return text.trim().slice(0, MAX_ASKED);
}

/** 글 칸 하나의 열쇠 - 결과 표의 칸과 글쓰기 창의 칸이 같은 카드를 고치면 같다 */
export function getTranslationKey(bundleId: number, field: PickField, cardIds: readonly number[]): string {
  return `${bundleId}|${field}|${[...cardIds].sort((a, b) => a - b).join("+")}`;
}

export function dropTranslation(key: string): void {
  if (current.has(key)) put(key, null);
}

/** 칸을 떠난다 - 남긴 글이 청한 글이 아니면 그 영문은 쓸 곳이 없다 */
export function settleTranslation(key: string, text: string): void {
  if (current.get(key)?.source !== readAskedText(text)) dropTranslation(key);
}

/** 로그아웃 · 사용자 전환 때 - 앞 사용자의 글이 남지 않게 모두 잊는다 */
export function clearTranslations(): void {
  current = NONE;
  for (const listener of listeners) listener();
}

/**
 * 영문을 청한다. 도착하면 남겨 두고, 못 받으면 걷고 던진다. 그사이 버렸거나 새로 청했으면 늦은 답은 조용히 버린다(실패도).
 */
export async function startTranslation(key: string, source: string, ask: () => Promise<{ english: string; wording: WordingCounts | null }>): Promise<void> {
  const mine: Translation = { source, english: null, wording: null };
  put(key, mine);
  try {
    const reply = await ask();
    if (current.get(key) === mine) put(key, { source, ...reply });
  } catch (error) {
    if (current.get(key) !== mine) return;
    put(key, null);
    throw error;
  }
}
