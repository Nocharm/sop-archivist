// 뜻으로 찾기 API(docs/architecture/api-contract.md 7.2절) - 묶음의 줄 가운데 찾는 글과 뜻이 가까운 줄. 가르는 것은 서버고 점수는 오지 않는다.

import { apiFetch } from "./api";
import type { SimilarLevel } from "./tree-search";

/** off = 임베딩 서버 설정 없음, down = 서버가 답하지 않음, indexing = 줄을 읽는 중(읽은 만큼은 찾는다), ready = 모두 읽음 */
export type MeaningState = "off" | "down" | "indexing" | "ready";

export interface MeaningStatus {
  state: MeaningState;
  /** 읽은 글 수(같은 글은 하나) */
  indexed: number;
  total: number;
}

export interface MeaningHit {
  line_id: number;
  /** 걸리는 가장 좁은 수준 - 넓은 수준은 좁은 수준의 줄을 품는다 */
  level: SimilarLevel;
}

export interface MeaningResult extends MeaningStatus {
  hits: MeaningHit[];
}

export const MEANING_TEXT_MAX = 500; // 찾는 글의 글자 수 상한 - backend meaning.SEARCH_TEXT_MAX와 같다(넘으면 422)

export function getMeaningStatus(bundleId: number, signal?: AbortSignal): Promise<MeaningStatus> {
  return apiFetch<MeaningStatus>(`/bundles/${bundleId}/meaning`, { signal });
}

export function searchByMeaning(bundleId: number, text: string, signal?: AbortSignal): Promise<MeaningResult> {
  return apiFetch<MeaningResult>(`/bundles/${bundleId}/meaning-search`, { method: "POST", body: JSON.stringify({ text }), signal });
}
