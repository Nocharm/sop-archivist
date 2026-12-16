// 화면이 열릴 때 목록 하나를 불러오는 훅 - 관리 패널이 공유한다. 다시 불러오는 동안과 다시 불러오다 실패했을 때도 이전 데이터를 유지해 목록이 깜박이거나 사라지지 않는다.
// Space 미리보기(F12)처럼 열쇠를 자주 바꾸는 쪽은 cacheSize로 받은 것을 열쇠별로 남기고, 열쇠 null로 받기를 미룬다.
"use client";

import { useEffect, useEffectEvent, useState } from "react";

interface LoadedState<T> {
  /** 이 결과가 어느 요청(입력 + 다시 불러오기 횟수)의 것인지 */
  requestKey: string;
  data: T | null;
  error: unknown;
}

interface CacheEntry<T> {
  key: string;
  data: T;
}

export interface Loaded<T> {
  data: T | null;
  /** 가장 최근 요청의 실패 원인. 진행 중이거나 성공했으면 null */
  error: unknown;
  /** 가장 최근 요청이 아직 끝나지 않았는가 */
  isLoading: boolean;
  reload: () => void;
}

export interface LoadedOptions<T = unknown> {
  /** 받은 결과를 열쇠(입력 + 다시 불러오기 횟수)별로 이만큼 남긴다 - 같은 열쇠로 돌아오면 다시 받지 않고 바로 보인다. 0이면 남기지 않는다 */
  cacheSize?: number;
  /** 남겨도 되는 답인가 - 곧 바뀔 답(AI 순위를 기다리는 중)을 남기면 돌아왔을 때 다시 묻지 않아 기다림이 끝나지 않는다. 없으면 모두 남긴다 */
  canCache?: (data: T) => boolean;
}

/**
 * fetcher는 매 렌더 새 함수여도 된다(이펙트 이벤트로 읽는다). 입력이 바뀌어 다시 불러와야 하면 inputKey를 바꾼다.
 * 응답이 뒤바뀌어도(입력을 빠르게 바꿈) 마지막 요청의 결과만 반영한다 - 열쇠가 바뀌면 진행 중 요청의 signal을 끊어 한 번에 하나만 받는다.
 * inputKey가 null이면 받지 않는다(진행 중 요청도 끊고, 받아 둔 데이터는 남긴다).
 */
export function useLoaded<T>(fetcher: (signal: AbortSignal) => Promise<T>, inputKey: string | null = "", options: LoadedOptions<T> = {}): Loaded<T> {
  const cacheSize = options.cacheSize ?? 0;
  const [reloadCount, setReloadCount] = useState(0);
  const [state, setState] = useState<LoadedState<T> | null>(null);
  const [cache, setCache] = useState<readonly CacheEntry<T>[]>([]);
  const requestKey = inputKey === null ? null : `${inputKey}#${reloadCount}`;
  // 남겨 둔 열쇠로 돌아왔다 - 받지 않고 렌더 중에 그 결과를 지금 것으로 맞춘다(이펙트가 끼지 않아 한 프레임도 비지 않는다)
  const hit = requestKey === null ? undefined : cache.find((entry) => entry.key === requestKey);
  if (hit !== undefined && state?.requestKey !== hit.key) setState({ requestKey: hit.key, data: hit.data, error: null });
  const runFetcher = useEffectEvent(fetcher);
  const isCached = useEffectEvent((key: string) => cache.some((entry) => entry.key === key));
  const remember = useEffectEvent((key: string, data: T) => {
    if (cacheSize > 0 && (options.canCache?.(data) ?? true)) setCache((entries) => [...entries.filter((entry) => entry.key !== key), { key, data }].slice(-cacheSize));
  });

  useEffect(() => {
    if (requestKey === null || isCached(requestKey)) return;
    const controller = new AbortController();
    runFetcher(controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setState({ requestKey, data, error: null });
        remember(requestKey, data);
      },
      (error: unknown) => {
        // 다시 불러오다 실패해도 이전 데이터는 남긴다 - 화면이 통째로 오류 문구로 바뀌지 않고, 오류는 error로 따로 알린다
        if (!controller.signal.aborted) setState((prev) => ({ requestKey, data: prev?.data ?? null, error }));
      },
    );
    return () => controller.abort();
  }, [requestKey]);

  const isCurrent = state !== null && state.requestKey === requestKey;
  return {
    data: state?.data ?? null,
    error: isCurrent ? state.error : null,
    isLoading: requestKey !== null && !isCurrent,
    reload: () => setReloadCount((count) => count + 1),
  };
}
