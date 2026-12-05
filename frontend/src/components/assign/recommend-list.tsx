// Send 탭의 추천 자리 - 고른 묶음의 섹션 후보 셋(라벨 · 문서 번호 · 제목 · 첫 줄 · 근거 꼬리표). 숫자 글쇠 1 · 2 · 3, 첫째는 Enter(이 묶음에서
// 나무로 고른 섹션이 없을 때). 점수는 서버가 보내지 않는다 - 차례가 순위다. 후보가 없거나 받지 못했으면 오른쪽 나무에서 고르라고만 알린다.
// AI 보조 순위(N12)가 켜져 있으면 AI 순위가 도착한 뒤 AI 꼬리표 후보가 앞에 오고, AI가 삭제될 듯하다고 한 묶음에는 Deleted? 칩이 선다
// (누르면 Deleted로 보낸다 - 사람이 눌러야 삭제다). AI를 기다리는 동안은 제목 옆에 작은 표시만 둔다.
"use client";

import { MousePointerClick, Sparkles } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { Tooltip } from "@/components/ui/tooltip";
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
  /** AI가 이 묶음은 삭제될 듯하다고 했다 - Deleted? 칩 */
  deletedHint: boolean;
  /** AI 순위를 기다리는 중(작업이 대기 · 실행 중) */
  aiPending: boolean;
  /** 그 후보로 보낸다 */
  onPick: (candidate: RecommendCandidate) => void;
  /** Deleted? 칩 - 이 묶음을 Deleted로 보낸다 */
  onDeletedHint: () => void;
}

const PICK_KEYS = ["pick_1", "pick_2", "pick_3"] as const;

export function RecommendList({ candidates, failed, loading, enterOnFirst, nodeIndex, disabled, deletedHint, aiPending, onPick, onDeletedHint }: RecommendListProps) {
  const { t } = useI18n();
  const deletedChip = deletedHint && (
    <Tooltip label={t("assign.recommend.deletedHintTip")} align="start">
      <button type="button" className="schip schip-btn" data-tone="danger" disabled={disabled || loading} data-testid="assign-recommend-deleted" onClick={onDeletedHint}>
        {t("assign.recommend.deletedHint")}
      </button>
    </Tooltip>
  );
  if (candidates.length === 0) {
    if (deletedChip) return <div className="flex items-center gap-2">{deletedChip}</div>;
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
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink-3">
        {t("assign.recommend.title")}
        {aiPending && (
          <span className="inline-flex items-center gap-1 font-normal" data-testid="assign-recommend-ai-pending">
            <Sparkles size={12} strokeWidth={1.5} aria-hidden />
            {t("assign.recommend.aiPending")}
          </span>
        )}
      </h3>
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
      {deletedChip && <div className="flex items-center gap-2">{deletedChip}</div>}
    </div>
  );
}
