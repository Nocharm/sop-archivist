// Send 탭 인스펙터의 ✓ SENT TO 칸(사용자 결정 2026-12-05 D18) - 고른 As-is 대상 자신의 행마다 보낸 곳 카드(파란 칠 + 왼쪽 막대 + ✓, 저장됨): 경로 · 제목 · 첫 줄,
// 그 행의 사유(Justification - 고치기 · 다시 쓰기 제안, justification-box.tsx), 호버하면 × 빼기. 대상마다의 "바뀌지 않음" 상태 · Compare는 renderExtra 자리에 온다(unchanged-box.tsx).
// 자기 행이 없고 위에서 물려받았으면 그 대상을 흐린 칩으로 보인다. 보낸 곳이 없으면 칸을 그리지 않는다(부르는 쪽이 정한다).
"use client";

import { Check, X } from "lucide-react";
import type { ReactNode } from "react";

import { StatusChip } from "@/components/assign/status-chip";
import { JustificationField } from "@/components/assign/justification-box";
import { MorphButton } from "@/components/ui/morph-button";
import type { BundleJustification, MappingRow, Phrase, ResolvedTarget } from "@/lib/api-assign";
import { describeTargets, formatNodeLabelWithDoc, type NodeIndex } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";

interface TargetListProps {
  /** 고른 대상 자신의 행(차례대로) */
  rows: readonly MappingRow[];
  /** 자기 행이 없을 때 위에서 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
  nodeIndex: NodeIndex;
  /** 방금 글쇠로 보낸 섹션 - 그 카드가 한 번 떠오르고 ✓가 튄다(넘어가기 전 확정 표시) */
  confirmedNodeId?: number | null;
  canWrite: boolean;
  onRemove: (mappingId: number) => void;
  onEditExtra: (mappingId: number, text: string) => void;
  /** 다시 쓰기 제안 - 이 묶음에서 쓴 사유 · 전사 사유 목록 */
  own: readonly BundleJustification[];
  phrases: readonly Phrase[];
  /** 행마다 덧붙이는 것(다른 모듈) */
  renderExtra?: (row: MappingRow) => ReactNode;
}

function formatTarget(kind: MappingRow["target_kind"], nodeId: number | null, nodeIndex: NodeIndex, t: (key: string) => string): string {
  if (kind === "node" && nodeId !== null) return formatNodeLabelWithDoc(nodeId, nodeIndex);
  return t(kind === "na" ? "assign.na" : "assign.deleted");
}

export function TargetList({ rows, inherited, nodeIndex, confirmedNodeId = null, canWrite, onRemove, onEditExtra, own, phrases, renderExtra }: TargetListProps) {
  const { t } = useI18n();
  if (rows.length === 0) {
    if (inherited.length === 0) return null;
    const via = inherited[0].via === "document" ? "document" : "group";
    return (
      <div className="grid gap-1" data-testid="assign-targets-inherited">
        <p className="text-xs text-ink-3">{t(`assign.targets.inherited.${via}`)}</p>
        <StatusChip chip={{ ...describeTargets(inherited, nodeIndex), inherited: via, isPending: false }} testId="assign-targets-inherited-chip" t={t} />
      </div>
    );
  }
  return (
    <ul className="grid gap-1.5" data-testid="assign-targets" data-hv-pane="send">
      {rows.map((row) => {
        const node = row.target_kind === "node" && row.target_node_id !== null ? nodeIndex.get(row.target_node_id)?.node : undefined;
        return (
          <li
            key={row.id}
            className="asg-tcard hover-row"
            data-kind="sent"
            data-tone={row.target_kind}
            data-confirmed={confirmedNodeId !== null && row.target_node_id === confirmedNodeId ? "" : undefined}
            data-testid={`assign-target-${row.id}`}
            // 호버 연결(hv3) - 보낸 곳 카드에 올리면 Tree의 그 섹션을 짚는다
            data-hv={node === undefined ? undefined : `n:${row.target_node_id}`}
          >
            <span className="asg-tcard-n" aria-hidden>
              <Check size={11} strokeWidth={3} />
            </span>
            <span className="asg-tcard-p" data-testid={`assign-target-${row.id}-label`}>
              {formatTarget(row.target_kind, row.target_node_id, nodeIndex, t)}
            </span>
            <span className="asg-tcard-k row-actions">
              {canWrite && <MorphButton icon={X} label={t("assign.targets.remove")} tone="danger" testId={`assign-target-${row.id}-remove`} onClick={() => onRemove(row.id)} />}
            </span>
            {node !== undefined && node.title !== "" && <span className="asg-tcard-t">{node.title}</span>}
            {node !== undefined && node.head_text !== "" && <span className="asg-tcard-s">{node.head_text}</span>}
            <div className="asg-tcard-more">
              <JustificationField
                value={row.justification_extra}
                testId={`assign-target-${row.id}-extra`}
                own={own}
                phrases={phrases}
                disabled={!canWrite}
                onCommit={(text) => onEditExtra(row.id, text)}
              />
              {renderExtra?.(row)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
