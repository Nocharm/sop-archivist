// 배정 화면의 섹션 추천 - 고른 묶음이 든 100개 덩이(보이는 목록 차례)를 한 번에 묻고, 덩이 안에서 움직이면 다시 묻지 않는다.
// 매핑이 바뀌면(revision) 앞 묶음 가산이 달라지니 다시 묻는다 - 다시 묻는 동안에는 앞의 후보가 흐리게 보이고(깜박이지 않게) isLoading이 참이다.
// 추천은 읽기만 한다. 받지 못해도 화면은 나무에서 고르는 길로 돈다(AI 없이 · 추천 없이 도는 화면, G16).
"use client";

import { getRecommendations, type RecommendCandidate } from "./api-assign";
import { useLoaded } from "./use-loaded";

const CACHE_PAGES = 4; // 덩이 사이를 오갈 때 다시 받지 않게 남기는 응답 수

export interface RecommendationsState {
  /** 묶음 id → 후보(위 셋까지, 차례가 순위) - 아직 받지 못한 묶음은 없다 */
  byGroup: ReadonlyMap<number, readonly RecommendCandidate[]>;
  /** 받기가 실패했다(이전 후보는 남는다) */
  failed: boolean;
  /** 지금 열쇠(덩이 · 거름 · revision)의 답을 아직 받지 못했다 - 보이는 후보는 앞 열쇠의 것이라 흐리게 두고 글쇠로 보내지 않는다 */
  isLoading: boolean;
}

const NO_GROUPS: ReadonlyMap<number, readonly RecommendCandidate[]> = new Map();

/** groupIds가 비면 묻지 않는다. tobeDocIds는 사람이 고른 To-be 문서 거름(문자열 id), revision은 화면이 본 매핑의 revision */
export function useRecommendations(bundleId: number, groupIds: readonly number[], tobeDocIds: readonly string[], revision: number): RecommendationsState {
  const inputKey = groupIds.length === 0 ? null : `${bundleId}|${revision}|${tobeDocIds.join(",")}|${groupIds.join(",")}`;
  const loaded = useLoaded(
    (signal) => getRecommendations(bundleId, { group_ids: [...groupIds], tobe_doc_ids: tobeDocIds.map(Number) }, signal),
    inputKey,
    { cacheSize: CACHE_PAGES },
  );
  const items = loaded.data?.items;
  return {
    byGroup: items === undefined ? NO_GROUPS : new Map(items.map((item) => [item.group_id, item.candidates])),
    failed: loaded.error !== null,
    isLoading: loaded.isLoading,
  };
}
