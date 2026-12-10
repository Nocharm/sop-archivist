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
import { describeTargets, formatLineTargetLabel } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { findLineOwner, formatParagraphLabelWithDoc, listBodyLines, type ParagraphIndex } from "@/lib/paragraph-model";

interface TargetListProps {
  /** 고른 대상 자신의 행(차례대로) */
  rows: readonly MappingRow[];
  /** 자기 행이 없을 때 위에서 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
  /** To-be 문단 색인 */
  tobeIndex: ParagraphIndex;
  /** 방금 글쇠로 보낸 To-be 문단 - 그 카드가 한 번 떠오르고 ✓가 튄다(넘어가기 전 확정 표시) */
  confirmedTargetId?: number | null;
  canWrite: boolean;
  onRemove: (mappingId: number) => void;
  onEditExtra: (mappingId: number, text: string) => void;
  /** 다시 쓰기 제안 - 이 묶음(번들)에서 쓴 사유 · 전사 사유 목록 */
  own: readonly BundleJustification[];
  phrases: readonly Phrase[];
  /** 행마다 덧붙이는 것(다른 모듈) */
  renderExtra?: (row: MappingRow) => ReactNode;
}

/** 카드 머리 글 - 줄 대상은 경로 끝에 그 줄(` · 1)`). 문단 표를 다시 읽는 사이 아직 없는 대상은 #id(Deleted로 읽히지 않게) */
function readCardLabel(row: MappingRow, card: ReturnType<typeof readCardTarget>, tobeIndex: ParagraphIndex, t: (key: string) => string): string {
  if (row.target_kind === "deleted") return t("assign.deleted");
  if (card === null) return row.target_kind === "line" ? `#${row.target_line_id}` : formatParagraphLabelWithDoc(row.target_paragraph_id ?? 0, tobeIndex);
  const path = formatParagraphLabelWithDoc(card.info.paragraph.id, tobeIndex);
  return card.line === undefined ? path : formatLineTargetLabel(path, [card.line]);
}

/** 카드가 그리는 대상 - 문단 대상은 그 문단, 줄 대상은 그 줄의 지금 문단과 그 줄(경로 끝 ` · 1)`, 줄 단위 매핑 설계 §5.7) */
function readCardTarget(row: MappingRow, tobeIndex: ParagraphIndex) {
  if (row.target_kind === "paragraph" && row.target_paragraph_id !== null) {
    const info = tobeIndex.get(row.target_paragraph_id);
    return info === undefined ? null : { info, line: undefined };
  }
  if (row.target_kind === "line" && row.target_line_id != null) {
    const owner = findLineOwner(tobeIndex, row.target_line_id);
    return owner === undefined ? null : { info: owner.info, line: owner.line };
  }
  return null;
}

export function TargetList({ rows, inherited, tobeIndex, confirmedTargetId = null, canWrite, onRemove, onEditExtra, own, phrases, renderExtra }: TargetListProps) {
  const { t } = useI18n();
  if (rows.length === 0) {
    if (inherited.length === 0) return null;
    const via = inherited[0].via === "document" ? "document" : "paragraph";
    return (
      <div className="grid gap-1" data-testid="assign-targets-inherited">
        <p className="text-xs text-ink-3">{t(`assign.targets.inherited.${via}`)}</p>
        <StatusChip chip={{ ...describeTargets(inherited, tobeIndex), inherited: via, isPending: false }} testId="assign-targets-inherited-chip" t={t} />
      </div>
    );
  }
  return (
    <ul className="grid gap-1.5" data-testid="assign-targets" data-hv-pane="send">
      {rows.map((row) => {
        const card = readCardTarget(row, tobeIndex);
        const info = card?.info;
        const paragraphId = info?.paragraph.id ?? null;
        // 카드의 첫 줄 - 줄 대상이면 그 줄, 문단이면 대표 줄 다음 첫 내용 줄
        const firstText = card === null ? "" : card.line !== undefined ? card.line.text : (listBodyLines(card.info, false).find((line) => line.is_content)?.text ?? "");
        const label = readCardLabel(row, card, tobeIndex, t);
        return (
          <li
            key={row.id}
            className="asg-tcard hover-row"
            data-kind="sent"
            data-tone={row.target_kind}
            data-confirmed={confirmedTargetId !== null && paragraphId === confirmedTargetId ? "" : undefined}
            data-testid={`assign-target-${row.id}`}
            // 호버 연결(hv3) - 보낸 곳 카드에 올리면 Tree의 그 To-be 문단을 짚는다
            data-hv={paragraphId === null ? undefined : `n:${paragraphId}`}
          >
            <span className="asg-tcard-n" aria-hidden>
              <Check size={11} strokeWidth={3} />
            </span>
            <span className="asg-tcard-p" data-testid={`assign-target-${row.id}-label`}>
              {label}
            </span>
            <span className="asg-tcard-k row-actions">
              {canWrite && <MorphButton icon={X} label={t("assign.targets.remove")} tone="danger" testId={`assign-target-${row.id}-remove`} onClick={() => onRemove(row.id)} />}
            </span>
            {info !== undefined && info.paragraph.title !== "" && <span className="asg-tcard-t">{info.paragraph.title}</span>}
            {firstText !== "" && <span className="asg-tcard-s">{firstText}</span>}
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
