// Send 탭의 "지금 대상" 목록 - 고른 As-is 대상 자신의 행마다 대상 라벨 · 덧붙인 사유(고치기) · 지우기. 자기 행이 없고 위에서 물려받았으면 그 대상을
// 흐리게 보인다. 대상마다의 "바뀌지 않음" 상태 · Compare · Change summary는 renderExtra 자리에 온다(unchanged-box.tsx).
"use client";

import { ArrowRight, X } from "lucide-react";
import type { ReactNode } from "react";

import { StatusChip } from "@/components/assign/status-chip";
import { CommitInput } from "@/components/ui/commit-input";
import { MorphButton } from "@/components/ui/morph-button";
import { JUSTIFICATION_EXTRA_MAX, type MappingRow, type ResolvedTarget } from "@/lib/api-assign";
import { describeTargets, formatNodeLabelWithDoc, type NodeIndex } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";

interface TargetListProps {
  /** 고른 대상 자신의 행(차례대로) */
  rows: readonly MappingRow[];
  /** 자기 행이 없을 때 위에서 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
  nodeIndex: NodeIndex;
  canWrite: boolean;
  onRemove: (mappingId: number) => void;
  onEditExtra: (mappingId: number, text: string) => void;
  /** 행마다 덧붙이는 것(다른 모듈) */
  renderExtra?: (row: MappingRow) => ReactNode;
}

function formatTarget(kind: MappingRow["target_kind"], nodeId: number | null, nodeIndex: NodeIndex, t: (key: string) => string): string {
  if (kind === "node" && nodeId !== null) return formatNodeLabelWithDoc(nodeId, nodeIndex);
  return t(kind === "na" ? "assign.na" : "assign.deleted");
}

export function TargetList({ rows, inherited, nodeIndex, canWrite, onRemove, onEditExtra, renderExtra }: TargetListProps) {
  const { t } = useI18n();
  if (rows.length === 0 && inherited.length === 0) {
    return (
      <p className="text-xs text-ink-3" data-testid="assign-targets-none">
        {t("assign.targets.none")}
      </p>
    );
  }
  if (rows.length === 0) {
    const via = inherited[0].via === "document" ? "document" : "group";
    return (
      <div className="grid gap-1" data-testid="assign-targets-inherited">
        <p className="text-xs text-ink-3">{t(`assign.targets.inherited.${via}`)}</p>
        <StatusChip chip={{ ...describeTargets(inherited, nodeIndex), inherited: via, isPending: false }} testId="assign-targets-inherited-chip" t={t} />
      </div>
    );
  }
  return (
    <ul className="grid gap-1.5" data-testid="assign-targets">
      {rows.map((row) => (
        <li key={row.id} className="asg-target" data-testid={`assign-target-${row.id}`}>
          <div className="flex min-w-0 items-center gap-1.5">
            <ArrowRight size={13} strokeWidth={1.5} className="flex-none text-ink-3" aria-hidden />
            <span className="asg-ellipsis font-medium text-ink" data-testid={`assign-target-${row.id}-label`}>
              {formatTarget(row.target_kind, row.target_node_id, nodeIndex, t)}
            </span>
            <span className="flex-1" />
            {canWrite && <MorphButton icon={X} label={t("assign.targets.remove")} tone="danger" testId={`assign-target-${row.id}-remove`} onClick={() => onRemove(row.id)} />}
          </div>
          <CommitInput
            value={row.justification_extra}
            testId={`assign-target-${row.id}-extra`}
            className="asg-field w-full"
            placeholder={t("assign.extra.placeholder")}
            ariaLabel={t("assign.extra.title")}
            maxLength={JUSTIFICATION_EXTRA_MAX}
            disabled={!canWrite}
            onCommit={(text) => onEditExtra(row.id, text)}
          />
          {renderExtra?.(row)}
        </li>
      ))}
    </ul>
  );
}
