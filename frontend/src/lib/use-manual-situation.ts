// 지금 화면의 상황을 놓는 자리 - 화면(Assign · Documents · Export)이 짓는 함수를 놓고, 설명서에 묻기 창이 열려 있는 동안에만 불러 읽는다(닫혀 있으면 아무것도 짓지 않는다).
// 놓지 않은 화면(목록 · 관리)에서는 null - 창은 질문만 보낸다. 짓는 일은 lib/manual-situation.ts.
"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { ManualSituation } from "./manual-situation";

type SituationReader = () => ManualSituation | null;

let reader: SituationReader | null = null;
const listeners = new Set<() => void>();

function setReader(next: SituationReader | null): void {
  if (reader === next) return;
  reader = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 화면이 제 상황을 놓는다 - 그릴 때마다 그때의 값을 든 함수로 바꾸고, 화면이 떠나면 지운다 */
export function usePutManualSituation(read: SituationReader): void {
  useEffect(() => setReader(read));
  useEffect(() => () => setReader(null), []);
}

/** 지금 화면의 상황 - 놓은 화면이 없으면 null */
export function useManualSituation(): ManualSituation | null {
  const read = useSyncExternalStore(subscribe, () => reader, () => null);
  return read === null ? null : read();
}
