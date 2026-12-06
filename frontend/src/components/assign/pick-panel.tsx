// 배정 화면 오른쪽 칸의 Send 탭 = 인스펙터(사용자 결정 2026-12-05 D18). 위에서 아래로: 머리(문서 · 번호 + 묶음 제목 16px · 상태 알약, 다음에 보낼 사유(Justification)는 머리 줄 ▾) →
// 묶음 글(흰 상자 + 왼쪽 막대, 숨은 언어 줄은 흐리게) → ✓ SENT TO(보낸 곳 카드 - target-list.tsx, 안 보낸 묶음이면 칸이 없다) → SUGGESTED(추천 카드 - recommend-list.tsx)
// → 나무에서 고른 섹션 · To-be 문서 거름. 본문은 옅은 바탕, 카드는 흰 바탕이라 칸 이름과 카드가 떠 보인다. 고른 것이 없으면 왼쪽에서 고르라고 알린다.
// 판단 단추와 탭은 칸의 것이다(components/assign/right-column.tsx). 글쇠는 화면 전체가 받는다(lib/assign-keys.ts).
"use client";

import { Check, MousePointerClick } from "lucide-react";
import { useState, type ReactNode } from "react";

import { IconText } from "@/components/assign/icon-chip";
import { JustificationBox, JustificationToggle } from "@/components/assign/justification-box";
import { RecommendList } from "@/components/assign/recommend-list";
import { TargetList } from "@/components/assign/target-list";
import { EmptyState } from "@/components/ui/empty-state";
import { MultiSelect } from "@/components/ui/multi-select";
import type { TFunc } from "@/lib/api-errors";
import type { BundleJustification, GroupState, MappingRow, Phrase, RecommendCandidate, ResolvedTarget, TobeDocument } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { formatNodeLabelWithDoc, type GroupEntry, type NodeIndex } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";

const QUOTE_LINES = 20; // 묶음 글 상자에 그리는 줄 수 - 긴 표 묶음에서 J마다 수백 줄을 그리지 않게. 나머지는 "+ n more"(전체는 Tree · Preview에서)

export interface PanelSubject {
  /** 고른 것 가운데 첫 묶음 */
  entry: GroupEntry;
  /** 그 묶음의 서버 상태(G15 - 알약은 이 값을 그린다) */
  state: GroupState | undefined;
  /** 고른 묶음 수 */
  nGroups: number;
  /** 고른 줄 수 - 0이면 묶음이 대상이다 */
  nLines: number;
  /** 대상이 하나일 때 그 대상 자신의 행 */
  rows: readonly MappingRow[];
  /** 자기 행이 없을 때 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
  /** 줄 하나를 골랐을 때 서버가 그 줄에 푼 대상(GroupState.line_targets) - 알약이 묶음 상태 대신 그린다. 줄이 아니면 null */
  lineTargets: readonly ResolvedTarget[] | null;
}

interface PickPanelProps {
  subject: PanelSubject | null;
  nodeIndex: NodeIndex;
  /** 방금 글쇠로 보낸 섹션(넘어가기를 기다리는 동안) - 그 보낸 곳 카드에 확정 표시 */
  confirmedNodeId?: number | null;
  /** 보낸 뒤 막 넘어온 동안 a · b(lib/use-advance-motion.ts) - 내용이 살짝 위로 밀리며 나타난다 */
  arrive?: "a" | "b" | null;
  tobeDocuments: readonly TobeDocument[];
  /** 고른 To-be 문서(비어 있으면 전부) */
  tobeFilter: readonly string[];
  pickedNodeId: number | null;
  candidates: readonly RecommendCandidate[];
  /** 추천을 받지 못했다 - 나무에서 고르는 길은 그대로 돈다 */
  recommendFailed: boolean;
  /** 추천을 다시 받는 중 - 보이는 후보는 흐리게, 누를 수 없다 */
  recommendLoading: boolean;
  /** 저장된 대상이 있는 묶음이라 추천을 저절로 받지 않았다 - 추천 자리에 Get suggestions 단추(suggest-model.isSuggestAuto) */
  askNeeded: boolean;
  /** Get suggestions - 이 묶음의 추천을 받는다 */
  onAsk: () => void;
  /** 보이는 가리킴 · 사람이 가리킨 카드(lib/suggest-model.ts) */
  pointed: number | null;
  armed: number | null;
  /** 추천 목록이 나타나기까지(ms, D19) */
  revealMs: number;
  /** AI가 고른 묶음을 삭제될 듯하다고 했다 - Deleted? 칩(N12-R7) */
  deletedHint: boolean;
  /** AI 순위를 기다리는 중 */
  aiPending: boolean;
  /** 고른 묶음의 AI 순위를 기다린다 - 목록 대신 점 넷(suggest-model.isAiRankWaiting, P4) */
  aiWaiting: boolean;
  /** 이 묶음에서 쓴 사유(GET /justifications) - 다시 쓰기 제안 */
  ownJustifications: readonly BundleJustification[];
  extraDraft: string;
  phrases: readonly Phrase[];
  canWrite: boolean;
  onTobeFilter: (documentIds: string[]) => void;
  onExtraDraft: (text: string) => void;
  /** 카드를 가리킨다(첫 누르기) */
  onPointCandidate: (index: number) => void;
  /** 가리킨 카드를 한 번 더 - 그 후보로 보낸다 */
  onSendCandidate: (candidate: RecommendCandidate) => void;
  /** Deleted? 칩 - Deleted로 보낸다(출처 ai) */
  onDeletedHint: () => void;
  onRemoveTarget: (mappingId: number) => void;
  onEditExtra: (mappingId: number, text: string) => void;
  /** 대상 행마다 덧붙이는 것(바뀌지 않음 - 칩 · Compare · 판정 뒤집기) */
  renderTargetExtra?: (row: MappingRow) => ReactNode;
}

/** 머리의 상태 알약 - 서버가 푼 묶음 상태를 그린다(영어 낱말, D7). 줄 하나를 골랐으면 서버가 그 줄에 푼 대상(lineTargets)을 그린다 - 묶음의 Split 같은 상태는 그 줄의 것이 아니다 */
function StatePill({ state, lineTargets, t }: { state: GroupState | undefined; lineTargets: readonly ResolvedTarget[] | null; t: TFunc }) {
  const name = lineTargets !== null ? (lineTargets.length === 0 ? "unassigned" : "assigned") : (state?.state ?? "unassigned");
  if (name === "unassigned") return <span className="asg-pill" data-testid="assign-panel-state" data-state={name}>{t("assign.inspector.notSent")}</span>;
  if (name !== "assigned") return <span className="asg-pill" data-tone={name === "empty" ? undefined : "acc"} data-testid="assign-panel-state" data-state={name}>{t(`assign.chip.${name}`)}</span>;
  const targets = lineTargets ?? state?.targets ?? [];
  const first = targets[0];
  if (first !== undefined && first.kind !== "node") {
    return <span className="asg-pill" data-tone={first.kind === "deleted" ? "danger" : undefined} data-testid="assign-panel-state" data-state={first.kind}>{t(first.kind === "na" ? "assign.chip.na" : "assign.chip.deleted")}</span>;
  }
  return <span className="asg-pill" data-tone="acc" data-testid="assign-panel-state" data-state={name}>{targets.length === 1 ? t("assign.inspector.sectionOne") : t("assign.inspector.sectionMany", { n: targets.length })}</span>;
}

export function PickPanel(props: PickPanelProps) {
  const { t } = useI18n();
  const { subject, nodeIndex, pickedNodeId, canWrite } = props;
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const isNoteShown = isNoteOpen || props.extraDraft !== "";
  const isSingle = subject !== null && subject.nGroups === 1 && subject.nLines <= 1;
  const hasSent = isSingle && (subject.rows.length > 0 || subject.inherited.length > 0);

  if (subject === null) {
    return (
      <div className="asg-col-body grid content-start p-3" role="tabpanel" aria-label={t("assign.tab.send")} data-testid="assign-send" data-arrive={props.arrive ?? undefined}>
        <EmptyState icon={MousePointerClick} compact testId="assign-panel-empty" title={t("assign.panel.emptyTitle")} body={t("assign.panel.emptyBody", { next: formatAssignKey("move_next"), prev: formatAssignKey("move_prev") })} />
      </div>
    );
  }
  const { document, group } = subject.entry;
  const nHidden = group.lines.filter((line) => line.hidden === true).length;
  // 글 없는 줄(그림 · 빈 줄)은 묶음 글 상자에 넣지 않는다 - Tree에서 본다
  const textLines = group.lines.filter((line) => line.text !== "" || line.icon_tokens.length > 0);
  const nMoreLines = textLines.length - QUOTE_LINES;
  return (
    <div className="asg-ins" role="tabpanel" aria-label={t("assign.tab.send")} data-testid="assign-send" data-arrive={props.arrive ?? undefined}>
      <header className="asg-ihd" data-testid="assign-panel-head">
        <div className="asg-icrumb">
          <span className="asg-ellipsis">{document.doc_no || document.title}</span>
          {document.doc_no !== "" && document.title !== "" && <span className="asg-ellipsis text-ink-4">{document.title}</span>}
          <span className="flex-1" />
          <JustificationToggle shown={isNoteShown} onToggle={() => setIsNoteOpen(!isNoteShown)} />
        </div>
        <div className="asg-ittl">
          <span className="asg-ino">{group.key}</span>
          <span className="asg-clamp">{group.heading_text}</span>
        </div>
        <div className="asg-imeta">
          {isSingle && <StatePill state={subject.state} lineTargets={subject.lineTargets} t={t} />}
          <span className="asg-pill" data-testid="assign-panel-count">
            {subject.nLines > 0 ? t("assign.panel.lines", { n: subject.nLines }) : subject.nGroups > 1 ? t("assign.panel.groups", { n: subject.nGroups }) : t("assign.panel.lineCount", { n: group.n_content_lines })}
          </span>
          {nHidden > 0 && <span className="asg-pill">{t("assign.inspector.hidden", { n: nHidden })}</span>}
        </div>
        <JustificationBox shown={isNoteShown} draft={props.extraDraft} onDraft={props.onExtraDraft} own={props.ownJustifications} phrases={props.phrases} disabled={!canWrite} />
      </header>

      <div className="asg-ibd">
        {textLines.length > 0 && (
          <div className="asg-quote" data-testid="assign-panel-text">
            {textLines.slice(0, QUOTE_LINES).map((line) => (
              <p key={line.id} data-dim={line.hidden === true || line.is_content === false ? "" : undefined}>
                <IconText text={line.text} tokens={line.icon_tokens} documentId={document.id} />
              </p>
            ))}
            {nMoreLines > 0 && (
              <p data-dim="" data-testid="assign-panel-text-more">
                {t("assign.inspector.moreLines", { n: nMoreLines })}
              </p>
            )}
          </div>
        )}

        {hasSent && (
          <section className="asg-isec" aria-label={t("assign.targets.title")}>
            <h3 className="asg-ish" data-tone="sent">
              <Check size={13} strokeWidth={2} aria-hidden />
              {t("assign.targets.title")}
              {subject.rows.length > 0 && <b>{subject.rows.length}</b>}
              {subject.rows.length > 0 && <span className="asg-ish-hint">{t("assign.inspector.saved")}</span>}
            </h3>
            <TargetList rows={subject.rows} inherited={subject.inherited} nodeIndex={nodeIndex} confirmedNodeId={props.confirmedNodeId ?? null} canWrite={canWrite} onRemove={props.onRemoveTarget} onEditExtra={props.onEditExtra} own={props.ownJustifications} phrases={props.phrases} renderExtra={props.renderTargetExtra} />
          </section>
        )}
        {/* 여럿을 골랐으면 보낸 곳을 하나로 말할 수 없다 - ✓ Sent to 머리 없이 알리기만 */}
        {!isSingle && (
          <p className="text-xs text-ink-3" data-testid="assign-targets-many">
            {t("assign.targets.many")}
          </p>
        )}

        <RecommendList
          key={group.id}
          candidates={props.candidates}
          failed={props.recommendFailed}
          loading={props.recommendLoading}
          askNeeded={props.askNeeded}
          onAsk={props.onAsk}
          pointed={props.pointed}
          armed={props.armed}
          revealMs={props.revealMs}
          nodeIndex={nodeIndex}
          disabled={!canWrite}
          deletedHint={props.deletedHint}
          aiPending={props.aiPending}
          aiWaiting={props.aiWaiting}
          onPoint={props.onPointCandidate}
          onSend={props.onSendCandidate}
          onDeletedHint={props.onDeletedHint}
        />

        <div className="asg-ifoot">
          <p className="asg-picked" data-testid="assign-picked-node" data-empty={pickedNodeId === null ? "" : undefined}>
            <span className="flex-none text-ink-3">{t("assign.panel.picked")}</span>
            <span className="asg-ellipsis">{pickedNodeId === null ? t("assign.panel.pickedNone") : `${formatNodeLabelWithDoc(pickedNodeId, nodeIndex)} ${nodeIndex.get(pickedNodeId)?.node.title ?? ""}`}</span>
          </p>
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex-none">{t("assign.tobe.filter")}</span>
            <MultiSelect
              testId="assign-tobe-filter"
              ariaLabel={t("assign.tobe.filter")}
              allLabel={t("assign.tobe.filterAll")}
              clearLabel={t("assign.tobe.filterClear")}
              values={props.tobeFilter}
              options={props.tobeDocuments.map((tobeDocument) => ({ value: String(tobeDocument.id), label: tobeDocument.doc_no || tobeDocument.title }))}
              onChange={props.onTobeFilter}
              className="min-w-0 flex-1"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
