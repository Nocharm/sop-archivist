// 배정 화면의 섹션 추천 - 고른 묶음이 든 100개 덩이(보이는 목록 차례)를 한 번에 묻고, 덩이 안에서 움직이면 다시 묻지 않는다.
// 매핑이 바뀌면(revision) 앞 묶음 가산이 달라지니 다시 묻는다 - 다시 묻는 동안에는 앞의 후보가 흐리게 보이고(깜박이지 않게) isLoading이 참이다.
// AI 보조 순위(N12)가 pending이면 상단 바 AI 작업 목록(use-ai-jobs)의 이 묶음 지문이 바뀔 때마다 다시 묻는다 - 새 타이머를 두지 않는다(N12-R6).
// AI 순위가 도착해도 사람이 이미 보낸 묶음의 후보는 바꿔 그리지 않는다(keepShownCandidates, N12-R11).
// 덩이 안에서 커서를 옮기면 다시 묻지 않지만(목록이 흐려지지 않게), AI 순위가 아직 없는 고른 묶음은 그 하나만 따로 물어 AI 작업을
// 앞 순위로 올린다(서버가 미리 돌리기 작업의 순위를 올리거나 사람 순위로 쌓는다).
// 추천은 읽기만 한다. 받지 못해도 화면은 나무에서 고르는 길로 돈다(AI 없이 · 추천 없이 도는 화면, G16).
"use client";

import { useEffect, useRef, useState } from "react";

import { getRecommendations, type RecommendCandidate, type Recommendations } from "./api-assign";
import { keepShownCandidates } from "./assign-model";
import { pokeAiJobs, useAiBundleSignature } from "./use-ai-jobs";
import { useLoaded } from "./use-loaded";

const CACHE_PAGES = 4; // 덩이 사이를 오갈 때 다시 받지 않게 남기는 응답 수

export type AiRankState = Recommendations["ai"]["state"];

export interface RecommendationsState {
  /** 묶음 id → 후보(위 셋까지, 차례가 순위) - 아직 받지 못한 묶음은 없다 */
  byGroup: ReadonlyMap<number, readonly RecommendCandidate[]>;
  /** AI가 삭제될 듯하다고 한 묶음 - Deleted? 칩(사람이 눌러야 삭제) */
  deletedHints: ReadonlySet<number>;
  /** 서버가 AI 순위 작업이 대기 · 실행 중이라고 한 묶음(items[].ai_pending) - 기다림 판정은 suggest-model.isAiRankWaiting */
  aiPendingGroups: ReadonlySet<number>;
  /** AI 보조 순위의 상태 - 꺼져 있거나 아직 받지 못했으면 off */
  aiState: AiRankState;
  /** 받기가 실패했다(이전 후보는 남는다) */
  failed: boolean;
  /** 지금 열쇠(덩이 · 거름 · revision)의 답을 아직 받지 못했다 - 보이는 후보는 앞 열쇠의 것이라 흐리게 두고 글쇠로 보내지 않는다 */
  isLoading: boolean;
}

export interface RecommendOptions {
  /** 사람이 고른 묶음 - AI 작업을 쌓을 때 그 묶음이 든 덩이가 앞 순위다. 열쇠에 넣지 않는다(덩이 안에서 움직여도 다시 묻지 않게) */
  focusGroupId: number | null;
  /** 사람이 이미 보낸 묶음인가(배정됐거나 보내는 중) - AI 순위가 도착해도 그 묶음의 후보는 바꿔 그리지 않는다 */
  isSent: (groupId: number) => boolean;
}

const NO_GROUPS: ReadonlyMap<number, readonly RecommendCandidate[]> = new Map();
const NO_HINTS: ReadonlySet<number> = new Set();

interface Shown {
  data: Recommendations | null;
  byGroup: ReadonlyMap<number, readonly RecommendCandidate[]>;
}

interface AiRound {
  signature: string;
  round: number;
}

/** groupIds가 비면 묻지 않는다. tobeDocIds는 사람이 고른 To-be 문서 거름(문자열 id), revision은 화면이 본 매핑의 revision */
export function useRecommendations(
  bundleId: number,
  groupIds: readonly number[],
  tobeDocIds: readonly string[],
  revision: number,
  { focusGroupId, isSent }: RecommendOptions,
): RecommendationsState {
  const signature = useAiBundleSignature(bundleId);
  // 고른 묶음을 서버에 이미 알렸나 - 덩이를 물을 때 실은 묶음, 따로 물은 묶음
  const toldFocus = useRef<number | null>(null);
  const [aiRound, setAiRound] = useState<AiRound>({ signature, round: 0 });
  const [shown, setShown] = useState<Shown>({ data: null, byGroup: NO_GROUPS });
  const isAiPending = shown.data?.ai.state === "pending";
  // AI 작업이 쌓이거나 끝나 지문이 바뀌었고 기다리는 중이면 한 바퀴 더 - 바퀴는 늘기만 해서 지나간 열쇠(캐시)로 돌아가지 않는다
  if (signature !== aiRound.signature) setAiRound({ signature, round: isAiPending ? aiRound.round + 1 : aiRound.round });
  const inputKey = groupIds.length === 0 ? null : `${bundleId}|${revision}|${tobeDocIds.join(",")}|${groupIds.join(",")}|ai${aiRound.round}`;
  const loaded = useLoaded(
    (signal) => {
      toldFocus.current = focusGroupId;
      return getRecommendations(bundleId, { group_ids: [...groupIds], tobe_doc_ids: tobeDocIds.map(Number), ...(focusGroupId === null ? {} : { focus_group_id: focusGroupId }) }, signal).then((data) => {
        // 이번 요청이 작업을 쌓았을 수 있다 - 상단 바 목록을 바로 다시 물어 지문이 따라오게 한다
        if (data.ai.state === "pending") pokeAiJobs();
        return data;
      });
    },
    inputKey,
    { cacheSize: CACHE_PAGES },
  );
  const data = loaded.data;
  if (data !== shown.data) {
    const incoming = data === null ? NO_GROUPS : new Map(data.items.map((item) => [item.group_id, item.candidates]));
    setShown({ data, byGroup: keepShownCandidates(shown.byGroup, incoming, isSent) });
  }
  const focusCandidates = focusGroupId === null ? undefined : shown.byGroup.get(focusGroupId);
  const shouldTellFocus =
    focusGroupId !== null && data !== null && data.ai.state !== "off" && focusCandidates !== undefined && !focusCandidates.some((candidate) => candidate.basis.includes("ai")) && !isSent(focusGroupId);
  const tobeKey = tobeDocIds.join(",");
  useEffect(() => {
    if (!shouldTellFocus || focusGroupId === null || toldFocus.current === focusGroupId) return;
    toldFocus.current = focusGroupId;
    const controller = new AbortController();
    getRecommendations(bundleId, { group_ids: [focusGroupId], tobe_doc_ids: tobeKey === "" ? [] : tobeKey.split(",").map(Number), focus_group_id: focusGroupId }, controller.signal).then(
      (answer) => {
        if (answer.ai.state === "pending") pokeAiJobs();
      },
      () => {
        // 순위 올리기는 덤이다 - 실패해도 덩이 응답과 미리 돌리기 작업이 그대로 돌고, 받기 실패는 덩이 요청이 알린다. 끊긴 것이 아니면 다음에 다시 알린다
        if (!controller.signal.aborted) toldFocus.current = null;
      },
    );
    return () => controller.abort();
  }, [bundleId, focusGroupId, shouldTellFocus, tobeKey]);
  const hints = data === null ? NO_HINTS : new Set(data.items.filter((item) => item.deleted_hint).map((item) => item.group_id));
  const aiPendingGroups = data === null ? NO_HINTS : new Set(data.items.filter((item) => item.ai_pending).map((item) => item.group_id));
  return {
    byGroup: shown.data === data ? shown.byGroup : NO_GROUPS,
    deletedHints: hints,
    aiPendingGroups,
    aiState: data?.ai.state ?? "off",
    failed: loaded.error !== null,
    isLoading: loaded.isLoading,
  };
}
