// 배정 화면에서 문단 안 줄을 골랐을 때의 추천 - 고른 줄 글로만 낸 글자 겹침 후보와 AI 순위(사용자 결정 2026-12-14: 줄을 고르면 추천이 문단이 아니라
// 그 줄을 따른다). 문단 추천(use-recommendations)과 같은 길(POST …/recommendations의 line_pick)이고, AI 순위가 pending이면 상단 바 AI 작업 지문이
// 바뀔 때마다 다시 묻는다(새 타이머를 두지 않는다). 줄 고름 하나만 묻는다 - 고름이 바뀌면 새로 묻고, 앞의 몇 개는 남겨 돌아오면 다시 받지 않는다.
"use client";

import { useState } from "react";

import { getRecommendations, type RecommendCandidate, type Recommendations } from "./api-assign";
import { pokeAiJobs, useAiBundleSignature } from "./use-ai-jobs";
import { useLoaded } from "./use-loaded";
import type { AiRankState } from "./use-recommendations";

const CACHE_PICKS = 4; // 줄 고름 사이를 오갈 때 다시 받지 않게 남기는 응답 수

export interface LinePick {
  paragraphId: number;
  /** 고른 줄(문서 차례) - 비지 않는다 */
  lineIds: readonly number[];
}

export interface LineRecommendationsState {
  /** 고른 줄의 후보(위 셋까지, 차례가 순위) - 아직 받지 못했거나 고른 줄이 없으면 undefined */
  candidates: readonly RecommendCandidate[] | undefined;
  /** AI가 고른 줄이 삭제될 듯하다고 했다 - Deleted? 칩(사람이 눌러야 삭제) */
  deletedHint: boolean;
  /** 고른 줄의 AI 순위 작업이 대기 · 실행 중(items[].ai_pending) */
  aiPending: boolean;
  /** AI 순위 · Deleted?를 낸 모델 - AI가 보탠 것이 없으면 빈 값 */
  aiModel: string;
  /** 먼저 불렀지만 답하지 못해 넘긴 모델 - 넘기지 않았으면 빈 값 */
  aiSwitchedFrom: string;
  aiState: AiRankState;
  failed: boolean;
  isLoading: boolean;
  /** 같은 줄 고름을 저장 · 거름이 바뀌어 다시 받는 중 - 보이는 것은 앞 답이다(use-recommendations의 isRefreshing과 같다) */
  isRefreshing: boolean;
}

interface AiRound {
  signature: string;
  round: number;
}

/** pick이 null이면 묻지 않는다. tobeDocIds는 사람이 고른 To-be 문서 거름(문자열 id), revision은 화면이 본 매핑의 revision, model은 사람이 고른 AI 순위 모델,
 *  askedParagraphId는 이미 보낸 문단인데 사람이 Get suggestions를 누른 것(서버가 그 문단의 줄도 AI에 묻는다) */
export function useLineRecommendations(bundleId: number, pick: LinePick | null, tobeDocIds: readonly string[], revision: number, model?: string, askedParagraphId: number | null = null): LineRecommendationsState {
  const signature = useAiBundleSignature(bundleId, "section_rank");
  const [aiRound, setAiRound] = useState<AiRound>({ signature, round: 0 });
  const [lastAnswer, setLastAnswer] = useState<Recommendations | null>(null);
  // AI 작업이 쌓이거나 끝나 지문이 바뀌었고 기다리는 중이면 한 바퀴 더 - 바퀴는 늘기만 해서 지나간 열쇠(캐시)로 돌아가지 않는다
  if (signature !== aiRound.signature) setAiRound({ signature, round: lastAnswer?.ai.state === "pending" ? aiRound.round + 1 : aiRound.round });
  const pickKey = pick === null ? "" : `${pick.paragraphId}:${pick.lineIds.join(",")}`;
  const baseKey = `${bundleId}|${revision}|${tobeDocIds.join(",")}|${pickKey}|${askedParagraphId ?? ""}|${model ?? ""}`;
  const inputKey = pick === null ? null : `${baseKey}|ai${aiRound.round}`;
  const loaded = useLoaded(
    (signal) => {
      if (pick === null) return Promise.reject(new Error("no line pick"));
      const body = {
        paragraph_ids: [],
        tobe_doc_ids: tobeDocIds.map(Number),
        line_pick: { paragraph_id: pick.paragraphId, line_ids: [...pick.lineIds] },
        ...(askedParagraphId === null ? {} : { asked_paragraph_id: askedParagraphId }),
        ...(model === undefined ? {} : { model }),
      };
      return getRecommendations(bundleId, body, signal).then((data) => {
        // 이번 요청이 작업을 쌓았을 수 있다 - 상단 바 목록을 바로 다시 물어 지문이 따라오게 한다
        if (data.ai.state === "pending") pokeAiJobs();
        return data;
      });
    },
    inputKey,
    { cacheSize: CACHE_PICKS, canCache: (answer) => answer.ai.state !== "pending" },
  );
  const data = loaded.data;
  if (data !== lastAnswer) setLastAnswer(data);
  // 앞 답이 어느 고름의 것인가 - 다른 줄을 고르면 앞 줄의 후보를 보이지 않는다(받는 동안 점 넷)
  const [shownKeys, setShownKeys] = useState({ base: baseKey, pick: pickKey });
  if (!loaded.isLoading && shownKeys.base !== baseKey) setShownKeys({ base: baseKey, pick: pickKey });
  const item = pick === null || data === null || (loaded.isLoading && shownKeys.pick !== pickKey) ? undefined : data.items.find((entry) => entry.paragraph_id === pick.paragraphId && entry.line_ids.length > 0);
  return {
    candidates: item?.candidates,
    deletedHint: item?.deleted_hint ?? false,
    aiPending: item?.ai_pending ?? false,
    aiModel: item?.ai_model ?? "",
    aiSwitchedFrom: item?.ai_switched_from ?? "",
    aiState: data?.ai.state ?? "off",
    failed: loaded.error !== null,
    isLoading: loaded.isLoading,
    isRefreshing: item !== undefined && loaded.isLoading && shownKeys.base !== baseKey,
  };
}
