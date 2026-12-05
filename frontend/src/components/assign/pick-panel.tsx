// 배정 화면의 오른쪽 칸(고르기 판) - 고른 As-is의 머리(원본 보기 단추 Original), 추천 자리, To-be 문서 거름, 보내기 단추(Assign · Also to… · Deleted · N/A · Clear),
// 덧붙일 사유, 지금 대상 목록(대상마다 바뀌지 않음 - renderTargetExtra). 고른 것이 없으면 왼쪽에서 고르라고 알린다. 글쇠는 화면 전체가 받는다(lib/assign-keys.ts) - 단추는 같은 일을 한다.
"use client";

import { Ban, CornerDownRight, Eraser, FileText, MousePointerClick, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { JustificationBox } from "@/components/assign/justification-box";
import { RecommendList } from "@/components/assign/recommend-list";
import { TargetList } from "@/components/assign/target-list";
import { EmptyState } from "@/components/ui/empty-state";
import { MultiSelect } from "@/components/ui/multi-select";
import { Tooltip } from "@/components/ui/tooltip";
import type { MappingRow, Phrase, RecommendCandidate, ResolvedTarget, TobeDocument } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { formatNodeLabelWithDoc, type GroupEntry, type NodeIndex } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";

export interface PanelSubject {
  /** 고른 것 가운데 첫 묶음 */
  entry: GroupEntry;
  /** 고른 묶음 수 */
  nGroups: number;
  /** 고른 줄 수 - 0이면 묶음이 대상이다 */
  nLines: number;
  /** 대상이 하나일 때 그 대상 자신의 행 */
  rows: readonly MappingRow[];
  /** 자기 행이 없을 때 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
}

interface PickPanelProps {
  subject: PanelSubject | null;
  nodeIndex: NodeIndex;
  tobeDocuments: readonly TobeDocument[];
  /** 고른 To-be 문서(비어 있으면 전부) */
  tobeFilter: readonly string[];
  pickedNodeId: number | null;
  /** Also가 보낼 섹션이 있다(지금 고름에서 고른 것) */
  canAlso: boolean;
  candidates: readonly RecommendCandidate[];
  /** 추천을 받지 못했다 - 나무에서 고르는 길은 그대로 돈다 */
  recommendFailed: boolean;
  /** 추천을 다시 받는 중 - 보이는 후보는 흐리게, 누를 수 없다 */
  recommendLoading: boolean;
  /** Enter가 첫 추천으로 보내는가(이 묶음에서 나무로 고른 섹션이 없다) */
  enterOnFirst: boolean;
  /** AI가 고른 묶음을 삭제될 듯하다고 했다 - Deleted? 칩(N12-R7) */
  deletedHint: boolean;
  /** AI 순위를 기다리는 중 */
  aiPending: boolean;
  bundleJustification: string;
  extraDraft: string;
  phrases: readonly Phrase[];
  canWrite: boolean;
  /** 원본 칸이 열려 있다 - Original 단추가 눌린 모습 */
  originalOpen: boolean;
  onToggleOriginal: () => void;
  onTobeFilter: (documentIds: string[]) => void;
  onExtraDraft: (text: string) => void;
  onAssign: () => void;
  onAlso: () => void;
  onDeleted: () => void;
  onNa: () => void;
  onClear: () => void;
  onPickCandidate: (candidate: RecommendCandidate) => void;
  /** Deleted? 칩 - Deleted로 보낸다(출처 ai) */
  onDeletedHint: () => void;
  onRemoveTarget: (mappingId: number) => void;
  onEditExtra: (mappingId: number, text: string) => void;
  /** 대상 행마다 덧붙이는 것(바뀌지 않음 - 칩 · Compare · Change summary) */
  renderTargetExtra?: (row: MappingRow) => ReactNode;
  /** 판 아래에 붙는 것(도움말) */
  footer?: ReactNode;
}

export function PickPanel(props: PickPanelProps) {
  const { t } = useI18n();
  const { subject, nodeIndex, pickedNodeId, canWrite } = props;
  const hasTarget = props.candidates.length > 0 || pickedNodeId !== null;
  const isSingle = subject !== null && subject.nGroups === 1 && subject.nLines <= 1;

  return (
    <section className="asg-col asg-panel" data-testid="assign-panel" aria-label={t("assign.panel.title")}>
      <div className="asg-col-body grid content-start gap-3 p-3">
        {subject === null ? (
          <EmptyState icon={MousePointerClick} compact testId="assign-panel-empty" title={t("assign.panel.emptyTitle")} body={t("assign.panel.emptyBody", { next: formatAssignKey("move_next"), prev: formatAssignKey("move_prev") })} />
        ) : (
          <>
            <header className="grid gap-0.5" data-testid="assign-panel-head">
              <div className="flex min-w-0 items-center gap-2">
                <span className="asg-key asg-ellipsis min-w-0 flex-initial text-[13px]">
                  {subject.entry.document.doc_no || subject.entry.document.title} › {subject.entry.group.key}
                </span>
                <span className="flex-1" />
                <span className="count flex-none" data-testid="assign-panel-count">
                  {subject.nLines > 0
                    ? t("assign.panel.lines", { n: subject.nLines })
                    : subject.nGroups > 1
                      ? t("assign.panel.groups", { n: subject.nGroups })
                      : t("assign.panel.lineCount", { n: subject.entry.group.n_content_lines })}
                </span>
                <Tooltip label={t("original.openTip")}>
                  <button type="button" className="btn asg-original-toggle flex-none" aria-pressed={props.originalOpen} data-testid="assign-original-toggle" onClick={props.onToggleOriginal}>
                    <FileText size={14} strokeWidth={1.5} aria-hidden />
                    {t("original.open")}
                    <kbd>{formatAssignKey("original")}</kbd>
                  </button>
                </Tooltip>
              </div>
              <p className="asg-clamp text-[13px] text-ink-2">{subject.entry.group.heading_text}</p>
            </header>

            <RecommendList candidates={props.candidates} failed={props.recommendFailed} loading={props.recommendLoading} enterOnFirst={props.enterOnFirst} nodeIndex={nodeIndex} disabled={!canWrite} deletedHint={props.deletedHint} aiPending={props.aiPending} onPick={props.onPickCandidate} onDeletedHint={props.onDeletedHint} />

            <div className="grid gap-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex-none text-xs text-ink-3">{t("assign.tobe.filter")}</span>
                <MultiSelect
                  testId="assign-tobe-filter"
                  ariaLabel={t("assign.tobe.filter")}
                  allLabel={t("assign.tobe.filterAll")}
                  clearLabel={t("assign.tobe.filterClear")}
                  values={props.tobeFilter}
                  options={props.tobeDocuments.map((document) => ({ value: String(document.id), label: document.doc_no || document.title }))}
                  onChange={props.onTobeFilter}
                  className="min-w-0 flex-1"
                />
              </div>
              <p className="asg-picked" data-testid="assign-picked-node" data-empty={pickedNodeId === null ? "" : undefined}>
                <span className="flex-none text-ink-3">{t("assign.panel.picked")}</span>
                <span className="asg-ellipsis">{pickedNodeId === null ? t("assign.panel.pickedNone") : `${formatNodeLabelWithDoc(pickedNodeId, nodeIndex)} ${nodeIndex.get(pickedNodeId)?.node.title ?? ""}`}</span>
              </p>
            </div>

            {canWrite && (
              <div className="flex flex-wrap gap-1.5" data-testid="assign-actions">
                <button type="button" className="btn pri" disabled={!hasTarget} data-testid="assign-do-assign" onClick={props.onAssign}>
                  <CornerDownRight size={14} strokeWidth={1.5} aria-hidden />
                  {t("assign.assign")}
                  <kbd>{formatAssignKey("assign")}</kbd>
                </button>
                <button type="button" className="btn" disabled={!props.canAlso} data-testid="assign-do-also" onClick={props.onAlso}>
                  <Plus size={14} strokeWidth={1.5} aria-hidden />
                  {t("assign.also")}
                  <kbd>{formatAssignKey("also")}</kbd>
                </button>
                <button type="button" className="btn" data-testid="assign-do-deleted" onClick={props.onDeleted}>
                  <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                  {t("assign.deleted")}
                  <kbd>{formatAssignKey("deleted")}</kbd>
                </button>
                <button type="button" className="btn" data-testid="assign-do-na" onClick={props.onNa}>
                  <Ban size={14} strokeWidth={1.5} aria-hidden />
                  {t("assign.na")}
                  <kbd>{formatAssignKey("na")}</kbd>
                </button>
                <button type="button" className="btn ghost" data-testid="assign-do-clear" onClick={props.onClear}>
                  <Eraser size={14} strokeWidth={1.5} aria-hidden />
                  {t("assign.clear")}
                </button>
              </div>
            )}

            <JustificationBox bundleJustification={props.bundleJustification} draft={props.extraDraft} onDraft={props.onExtraDraft} phrases={props.phrases} disabled={!canWrite} />

            <div className="grid gap-1.5">
              <h3 className="text-xs font-semibold text-ink-3">{t("assign.targets.title")}</h3>
              {isSingle ? (
                <TargetList rows={subject.rows} inherited={subject.inherited} nodeIndex={nodeIndex} canWrite={canWrite} onRemove={props.onRemoveTarget} onEditExtra={props.onEditExtra} renderExtra={props.renderTargetExtra} />
              ) : (
                <p className="text-xs text-ink-3" data-testid="assign-targets-many">
                  {t("assign.targets.many")}
                </p>
              )}
            </div>
          </>
        )}
      </div>
      {props.footer}
    </section>
  );
}
