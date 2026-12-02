// 짝 맞추기(입구 2) 모델 - 같은 글자 후보를 한 번에 확정 요청으로 바꾸는 순수 함수.

import type { BulkMatchInput, IdenticalCandidate } from "./api-sop";

/** 한 번에 확정 요청 하나에 담는 항목 상한 - backend match.MAX_BULK_MATCH와 같은 값(넘으면 422) */
export const MAX_BULK_MATCH = 1000;

/**
 * '같은 글 한 번에 확정'에 담는 후보 - New 표 칸 후보는 빼고 카드에서 하나씩 잇는다(F5 · 사용자 결정 D5: 모아 확정에는 체크 꺼짐).
 * 칸 하나만 확정하면 표를 반만 정하게 되어 서버도 표 묶음 없이 받지 않는다(match._is_identical_pair).
 */
export function listBulkIdentical<T extends Pick<IdenticalCandidate, "parent_target_id">>(candidates: readonly T[]): T[] {
  return candidates.filter((candidate) => candidate.parent_target_id == null);
}

/** 후보를 상한씩 나눈 요청들 - revision은 후보 목록에 실려 오므로 후보마다 묶음을 다시 부르지 않는다 */
export function buildIdenticalBatches(candidates: IdenticalCandidate[]): BulkMatchInput[] {
  const batches: BulkMatchInput[] = [];
  for (let start = 0; start < candidates.length; start += MAX_BULK_MATCH) {
    batches.push({
      identical: candidates.slice(start, start + MAX_BULK_MATCH).map((candidate) => ({
        unit_id: candidate.unit_id,
        unit_revision: candidate.unit_revision,
        target_id: candidate.target_id,
        target_revision: candidate.target_revision,
      })),
      new: [],
    });
  }
  return batches;
}
