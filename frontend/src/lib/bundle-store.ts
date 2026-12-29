// 지금 연 묶음 하나를 상단 막대와 화면이 함께 쓰는 캐시 - 화면에 들어올 때마다 다시 불러오고(동시에 들어오면 한 번), 저장 뒤 새 값을 넣으면 제목·상태가 같이 바뀐다. 나중에 시작한 요청·저장이 늘 이긴다.
"use client";

import { useEffect, useSyncExternalStore } from "react";

import { getBundle, type Bundle } from "./api-bundles";

interface Entry {
  bundle: Bundle | null;
  error: unknown;
  loading: boolean;
}

const EMPTY: Entry = { bundle: null, error: null, loading: true };
const entries = new Map<number, Entry>();
const inflight = new Map<number, Promise<void>>();
// 묶음마다 마지막으로 시작한 요청(또는 넣은 저장 응답)의 번호 - 늦게 끝난 낡은 응답이 새 값을 덮지 않게 한다
const latest = new Map<number, number>();
let sequence = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setEntry(bundleId: number, next: Entry): void {
  entries.set(bundleId, next);
  emit();
}

/**
 * 묶음을 새로 불러온다 - 바꾼 뒤(저장·409) 부르면 그 전에 시작한 요청을 재쓰지 않고 새 요청을 보낸다.
 * 다시 불러오는 동안 이전 값은 그대로 보인다.
 */
export function loadBundle(bundleId: number): Promise<void> {
  const mine = ++sequence;
  latest.set(bundleId, mine);
  const previous = entries.get(bundleId);
  if (previous && !previous.loading) setEntry(bundleId, { ...previous, loading: true });
  const isLatest = () => latest.get(bundleId) === mine;
  const request = getBundle(bundleId).then(
    (bundle) => {
      if (isLatest()) setEntry(bundleId, { bundle, error: null, loading: false });
    },
    (error: unknown) => {
      if (isLatest()) setEntry(bundleId, { bundle: entries.get(bundleId)?.bundle ?? null, error, loading: false });
    },
  );
  const tracked: Promise<void> = request.finally(() => {
    if (inflight.get(bundleId) === tracked) inflight.delete(bundleId);
  });
  inflight.set(bundleId, tracked);
  return tracked;
}

/** 로그아웃·사용자 전환 때 - 앞 사용자의 묶음(구성원 실명 포함)이 다음 사용자에게 보이지 않게 모두 잊고, 도는 요청의 응답도 버린다 */
export function clearBundleStore(): void {
  entries.clear();
  inflight.clear();
  for (const bundleId of latest.keys()) latest.set(bundleId, ++sequence);
  emit();
}

/** 화면에 들어올 때 - 상단 막대와 화면이 함께 들어오면 요청은 한 번이다 */
function refreshOnEntry(bundleId: number): void {
  if (!inflight.has(bundleId)) void loadBundle(bundleId);
}

/** 저장 응답(BundleOut)을 바로 넣는다 - 다시 부르지 않아도 화면이 따라오고, 그 전에 시작한 요청은 버린다. */
export function putBundle(bundle: Bundle): void {
  latest.set(bundle.id, ++sequence);
  setEntry(bundle.id, { bundle, error: null, loading: false });
}

/** 묶음을 지운 뒤 - 캐시에서 빼고 그 전에 시작한 요청의 응답도 버린다(지운 묶음을 다시 그리지 않게) */
export function removeBundle(bundleId: number): void {
  latest.set(bundleId, ++sequence);
  entries.delete(bundleId);
  inflight.delete(bundleId);
  emit();
}

/**
 * 캐시된 묶음의 revision만 바꾼다 - 저장 응답이 묶음 전체가 아니라 revision만 줄 때(묶음 아래의 쓰기). 그 전에 시작한 요청은 버린다(putBundle과 같은 순번).
 * 캐시에 묶음이 없거나 바깥 다시 읽기가 같거나 더 새 revision을 이미 넣었으면 아무것도 하지 않는다(revision은 내려가지 않는다).
 */
export function setBundleRevision(bundleId: number, revision: number): void {
  const entry = entries.get(bundleId);
  if (!entry?.bundle || entry.bundle.revision >= revision) return;
  latest.set(bundleId, ++sequence);
  setEntry(bundleId, { bundle: { ...entry.bundle, revision }, error: null, loading: false });
}

/** 캐시된 묶음의 지금 revision - 저장 응답 처리가 렌더를 기다리지 않고 다음 요청에 싣는다. 없으면 null */
export function readBundleRevision(bundleId: number): number | null {
  return entries.get(bundleId)?.bundle?.revision ?? null;
}

// 묶음마다 이 탭에서 초기화하거나 그것을 되돌린 횟수 - 단계 화면이 이 값을 열쇠로 처음부터 다시 선다(읽은 매핑 · 되돌리기 차례가 모두 초기화 앞의 것이라)
const resets = new Map<number, number>();

/** 묶음을 초기화했거나 되돌렸다 - 열린 단계(Documents · Assign · Export)가 새로 읽는다. 매핑만 비웠으면 Assign의 다음 Ctrl+Z가 이 초기화를 되돌린다 */
export function noteBundleReset(bundleId: number): void {
  resets.set(bundleId, (resets.get(bundleId) ?? 0) + 1);
  emit();
}

export function useBundleResets(bundleId: number): number {
  return useSyncExternalStore(subscribe, () => resets.get(bundleId) ?? 0, () => 0);
}

export function useBundle(bundleId: number | null): Entry & { reload: () => void } {
  const entry = useSyncExternalStore(
    subscribe,
    () => (bundleId === null ? EMPTY : (entries.get(bundleId) ?? EMPTY)),
    () => EMPTY,
  );
  // 캐시가 있어도 들어올 때마다 다시 부른다 - 다른 사람이 고친 묶음이 세션 내내 낡지 않게(그동안 캐시 값이 보인다)
  useEffect(() => {
    if (bundleId !== null) refreshOnEntry(bundleId);
  }, [bundleId]);
  return { ...entry, reload: () => (bundleId === null ? undefined : void loadBundle(bundleId)) };
}
