// 가운데 판의 추천 자리 - 고른 묶음의 섹션 후보 셋(라벨 · 문서 번호 · 제목 · 첫 줄 · 근거 꼬리표). 숫자 글쇠 1 · 2 · 3, 첫째는 Enter(이 묶음에서
// 나무로 고른 섹션이 없을 때). 점수는 서버가 보내지 않는다 - 차례가 순위다. 후보가 없거나 받지 못했으면 오른쪽 나무에서 고르라고만 알린다.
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
  /** 추천을 받지 못했다 */
  failed: boolean;
  /** 다시 받는 중 - 보이는 후보는 앞 답의 것이라 흐리게 두고 누를 수 없게 한다(글쇠도 듣지 않는다 - 판이 막는다) */
  loading: boolean;
  /** Enter가 첫 후보로 보내는가(이 묶음에서 나무로 고른 섹션이 없다) */
  enterOnFirst: boolean;
  nodeIndex: NodeIndex;
  disabled: boolean;
  /** 그 후보로 보낸다 */
  onPick: (candidate: RecommendCandidate) => void;
}

const PICK_KEYS = ["pick_1", "pick_2", "pick_3"] as const;

export function RecommendList({ candidates, failed, loading, enterOnFirst, nodeIndex, disabled, onPick }: RecommendListProps) {
  const { t } = useI18n();
  if (candidates.length === 0) {
    return (
      <EmptyState
        icon={MousePointerClick}
        compact
        testId={failed ? "assign-recommend-failed" : "assign-recommend-empty"}
        title={t(failed ? "assign.recommend.failedTitle" : "assign.recommend.emptyTitle")}
        body={t("assign.recommend.emptyBody", { key: formatAssignKey("assign") })}
      />
    );
  }
  return (
    <div className={`grid gap-1.5 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
      <h3 className="text-xs font-semibold text-ink-3">{t("assign.recommend.title")}</h3>
      <ol className="grid gap-1" data-testid="assign-recommend" data-loading={loading ? "" : undefined}>
      {candidates.slice(0, PICK_KEYS.length).map((candidate, index) => {
        const info = nodeIndex.get(candidate.node_id);
        return (
          <li key={candidate.node_id}>
            <button type="button" className="asg-candidate" disabled={disabled || loading} data-testid={`assign-recommend-${index + 1}`} data-node={candidate.node_id} onClick={() => onPick(candidate)}>
              <kbd>{formatAssignKey(PICK_KEYS[index])}</kbd>
              <span className="min-w-0">
                <span className="asg-key">{formatNodeLabelWithDoc(candidate.node_id, nodeIndex)}</span>
                {info && <span className="ml-2 text-ink-2">{info.node.title}</span>}
                {info && info.node.head_text !== "" && <span className="asg-ellipsis block text-ink-3">{info.node.head_text}</span>}
              </span>
              <span className="flex flex-none items-center gap-1">
                {candidate.basis.map((basis) => (
                  <span key={basis} className="tag" data-testid={`assign-recommend-${index + 1}-${basis}`}>
                    {t(`assign.recommend.basis.${basis}`)}
                  </span>
                ))}
                {index === 0 && enterOnFirst && !loading && <kbd data-testid="assign-recommend-enter">{formatAssignKey("assign")}</kbd>}
              </span>
            </button>
          </li>
        );
      })}
      </ol>
    </div>
  );
}
