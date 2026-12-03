// 가운데 판의 추천 자리 - 섹션 추천 모듈이 고른 묶음의 후보 셋(라벨 · 문서 번호 · 제목 · 첫 줄 · 근거 꼬리표)을 넣는다(숫자 글쇠 1 · 2 · 3, 첫째는 Enter).
// 후보가 없으면 오른쪽 나무에서 고르라고만 알린다 - 오지 않을 추천을 기다리게 하지 않는다.
"use client";

import { MousePointerClick } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import type { RecommendCandidate } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { formatNodeLabelWithDoc, type NodeIndex } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";

interface RecommendListProps {
  /** 고른 묶음의 후보(셋까지) - 추천이 없으면 빈 목록 */
  candidates: readonly RecommendCandidate[];
  nodeIndex: NodeIndex;
  disabled: boolean;
  /** 그 후보로 보낸다 */
  onPick: (candidate: RecommendCandidate) => void;
}

const PICK_KEYS = ["pick_1", "pick_2", "pick_3"] as const;

export function RecommendList({ candidates, nodeIndex, disabled, onPick }: RecommendListProps) {
  const { t } = useI18n();
  if (candidates.length === 0) {
    return <EmptyState icon={MousePointerClick} compact testId="assign-recommend-empty" title={t("assign.recommend.emptyTitle")} body={t("assign.recommend.emptyBody", { key: formatAssignKey("assign") })} />;
  }
  return (
    <ol className="grid gap-1" data-testid="assign-recommend">
      {candidates.slice(0, PICK_KEYS.length).map((candidate, index) => {
        const info = nodeIndex.get(candidate.node_id);
        return (
          <li key={candidate.node_id}>
            <button type="button" className="asg-candidate" disabled={disabled} data-testid={`assign-recommend-${index + 1}`} onClick={() => onPick(candidate)}>
              <kbd>{formatAssignKey(PICK_KEYS[index])}</kbd>
              <span className="min-w-0">
                <span className="asg-key">{formatNodeLabelWithDoc(candidate.node_id, nodeIndex)}</span>
                {info && <span className="ml-2 text-ink-2">{info.node.title}</span>}
                {info && info.node.head_text !== "" && <span className="asg-ellipsis block text-ink-3">{info.node.head_text}</span>}
              </span>
              <span className="flex flex-none gap-1">
                {candidate.basis.map((basis) => (
                  <span key={basis} className="tag">
                    {basis}
                  </span>
                ))}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
