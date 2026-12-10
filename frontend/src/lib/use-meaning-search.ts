// 뜻으로 찾기의 상태와 걸린 줄 - 배정 화면이 열릴 때 상태를 물어(서버가 그때 줄을 읽기 시작한다) 읽는 중 · 답하지 않는 동안에는 다시 묻고,
// 찾는 글이 멈추면 한 번 찾는다. 서버가 없거나 답하지 않으면 걸린 줄이 없을 뿐 다른 찾기(Exact · In order · Similar)는 그대로다.
"use client";

import { useEffect, useEffectEvent, useMemo } from "react";

import { getMeaningStatus, MEANING_TEXT_MAX, searchByMeaning, type MeaningResult, type MeaningState } from "./api-meaning";
import { listMeaningLines, type SimilarLevel } from "./tree-search";
import { useLoaded } from "./use-loaded";

const TYPING_PAUSE_MS = 300; // 글자를 치다 멈춘 뒤 찾기까지 - 줄이면 글자마다 임베딩 서버를 부른다
const FAILED_RECHECK_MS = 30_000; // 우리 서버가 물음에 답하지 못했을 때(다시 띄우는 중 등) 다시 묻기까지
const RECHECK_MS: Partial<Record<MeaningState, number>> = { indexing: 2_000, down: FAILED_RECHECK_MS }; // 상태를 다시 묻는 간격 - down은 서버의 다시 부르기 간격(30초)에 맞춘다

export interface MeaningFind {
  /** 아직 모르면 null */
  state: MeaningState | null;
  indexed: number;
  total: number;
  /** 지금 찾는 글에 뜻으로 걸린 줄(고른 수준까지) - 꺼졌거나 아직 받지 못했으면 null */
  lineIds: ReadonlySet<number> | null;
  /** 찾는 글을 보냈고 답을 기다린다 */
  isPending: boolean;
}

interface Found {
  text: string;
  result: MeaningResult;
}

function waitPause(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, TYPING_PAUSE_MS);
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  });
}

/**
 * text가 null이면 찾지 않고 상태만 묻는다(찾는 글이 짧거나 사람이 껐다).
 * linesKey는 받은 줄의 지문 - 줄이 바뀌면(나누기 · 붙이기 · 다시 읽기) 상태와 걸린 줄을 다시 묻는다
 */
export function useMeaningSearch(bundleId: number, text: string | null, level: SimilarLevel, linesKey: string): MeaningFind {
  const status = useLoaded((signal) => getMeaningStatus(bundleId, signal), `${bundleId}|${linesKey}`);
  const state = status.data?.state ?? null;

  const asked = text === null ? "" : text.trim().slice(0, MEANING_TEXT_MAX);
  const canFind = asked !== "" && (state === "ready" || state === "indexing");
  const found = useLoaded<Found>(
    async (signal) => {
      await waitPause(signal);
      const result = await searchByMeaning(bundleId, asked, signal);
      if (result.state !== state) status.reload(); // 찾는 사이 서버가 멈췄거나 다 읽었다 - 칩이 바로 따라온다
      return { text: asked, result };
    },
    canFind ? `${asked}|${state}|${linesKey}` : null,
  );
  const isFailed = status.error !== null || found.error !== null;
  const recheck = useEffectEvent(() => {
    status.reload();
    if (found.error !== null) found.reload();
  });
  useEffect(() => {
    const ms = isFailed ? FAILED_RECHECK_MS : state === null ? undefined : RECHECK_MS[state];
    if (ms === undefined) return;
    const timer = setTimeout(recheck, ms);
    return () => clearTimeout(timer);
    // status.data · error는 다시 물을 때마다 새 객체다 - 같은 상태가 이어져도 다음 물음을 건다
  }, [state, isFailed, status.data, status.error]);

  // 앞 찾는 글의 줄을 새 찾는 글에 보이지 않는다
  const result = canFind && found.data?.text === asked ? found.data.result : null;
  const lineIds = useMemo(() => (result === null ? null : listMeaningLines(result.hits, level)), [result, level]);
  return {
    // 물음이 실패한 동안은 쓸 수 없는 것과 같다 - "확인하는 중"이나 "…"에 멈춰 있지 않게
    state: isFailed ? "down" : state,
    indexed: status.data?.indexed ?? 0,
    total: status.data?.total ?? 0,
    lineIds,
    isPending: canFind && result === null && found.error === null,
  };
}
