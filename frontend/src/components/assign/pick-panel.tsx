// 배정 화면 오른쪽 칸의 Send 탭 = 인스펙터(사용자 결정 2026-12-05 D18). 위에서 아래로: 머리(문서 · 번호 + 문단 제목 16px · 상태 알약, 다음에 보낼 사유(Justification)는 머리 줄 ▾) →
// 문단 글(흰 상자 + 왼쪽 막대, 숨은 줄은 흐리게) → ✓ SENT TO(보낸 곳 카드 - sent-card.tsx, 안 보낸 문단이면 칸이 없다) → SUGGESTED(추천 카드 - recommend-list.tsx)
// → 나무에서 고른 To-be 문단 · To-be 문서 거름. 본문은 옅은 바탕, 카드는 흰 바탕이라 칸 이름과 카드가 떠 보인다. 고른 것이 없으면 왼쪽에서 고르라고 알리고, To-be만 골랐으면 받은 곳을 보인다(received-panel.tsx).
// 문단 안 줄을 골랐으면 머리 · 글 상자도 그 줄의 것이다(사용자 결정 2026-12-14 안 A - 추천은 줄을 따르는데 위쪽이 문단 그대로라 엇갈렸다): 문단은 경로 줄로
// 물러나고, 큰 제목은 고른 첫 줄 글(+ 외 n줄), 알약은 그 줄의 상태, 글 상자는 고른 줄만 + 문단의 다른 줄 수. 줄을 놓으면 문단 그대로.
// 판단 단추와 탭은 칸의 것이다(components/assign/right-column.tsx). 글쇠는 화면 전체가 받는다(lib/assign-keys.ts).
"use client";

import { Check, ChevronRight, CornerDownRight, MousePointerClick, SkipForward, SquarePlus } from "lucide-react";
import { useState } from "react";

import { IconText } from "@/components/assign/icon-chip";
import { JustificationBox, JustificationToggle } from "@/components/assign/justification-box";
import { MultiPickHead } from "@/components/assign/multi-pick-head";
import { ReceivedPanel } from "@/components/assign/received-panel";
import { RecheckCard, RecheckDiff } from "@/components/assign/recheck-card";
import { RecommendList } from "@/components/assign/recommend-list";
import { SentCards, type CardActions } from "@/components/assign/sent-card";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { MultiSelect } from "@/components/ui/multi-select";
import { ShowMore } from "@/components/ui/show-more";
import { Tooltip } from "@/components/ui/tooltip";
import type { TFunc } from "@/lib/api-errors";
import type { MappingRow, ParagraphState, Recheck, RecommendCandidate, ResolvedTarget, RowCard } from "@/lib/api-assign";
import type { SideDocument } from "@/lib/api-paragraphs";
import { buildLineChip, formatFollowTip, type Chip } from "@/lib/assign-model";
import { formatAssignKey } from "@/lib/assign-keys";
import type { MultiPick } from "@/lib/multi-pick-model";
import { useI18n } from "@/lib/i18n";
import { formatParagraphLabelWithDoc, type ParagraphIndex, type ParagraphInfo } from "@/lib/paragraph-model";
import type { ReceivedPlan } from "@/lib/received-model";
import type { SuggestPart } from "@/lib/suggest-model";
import type { AiModelChoice } from "@/lib/use-ai-model-choice";

const QUOTE_LINES = 20; // 문단 글 상자에 그리는 줄 수 - 긴 표 문단에서 J마다 수백 줄을 그리지 않게. 나머지는 "+ n more"(전체는 Tree · Preview에서)

export interface PanelSubject {
  /** 고른 것 가운데 첫 As-is 문단 */
  info: ParagraphInfo;
  /** 그 문단의 서버 상태(G15 - 알약은 이 값을 그린다) */
  state: ParagraphState | undefined;
  /** 고른 문단 수 */
  nParagraphs: number;
  /** 고른 줄 수 - 0이면 문단이 대상이다 */
  nLines: number;
  /** 고른 줄(문단을 골랐으면 빈 목록) */
  lineIds: readonly number[];
  /** 고른 줄이 든 보낸 곳 카드(Excel 행마다 하나) - 여러 문단을 골랐으면 비었다 */
  cards: readonly RowCard[];
  /** 카드가 없을 때 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
  /** 줄 하나를 골랐을 때 서버가 그 줄에 푼 대상(ParagraphState.line_targets) - 알약이 문단 상태 대신 그린다. 줄이 아니면 null */
  lineTargets: readonly ResolvedTarget[] | null;
}

interface PickPanelProps {
  /** 고른 것이 없을 때 할 일 - 다음 Unassigned로(G). 남은 것이 없으면 null */
  onNextUnassigned: (() => void) | null;
  subject: PanelSubject | null;
  /** As-is 없이 고른 To-be 문단이 받은 것(components/assign/received-panel.tsx) - 없으면 null */
  received: { targets: readonly ParagraphInfo[]; plan: ReceivedPlan } | null;
  onShowReceived: (side: "asis" | "tobe", paragraphId: number) => void;
  /** 여럿 고름(한쪽이라도 둘 이상) - 머리를 진한 띠로 바꾼다(lib/multi-pick-model.ts). 아니면 null */
  multi: MultiPick | null;
  tobeIndex: ParagraphIndex;
  /** 방금 글쇠로 보낸 To-be 문단(넘어가기를 기다리는 동안) - 그 보낸 곳 카드에 확정 표시 */
  confirmedTargetId?: number | null;
  /** 보낸 뒤 막 넘어온 동안 a · b(lib/use-advance-motion.ts) - 내용이 살짝 위로 밀리며 나타난다 */
  arrive?: "a" | "b" | null;
  tobeDocuments: readonly SideDocument[];
  /** 고른 To-be 문서(비어 있으면 전부) */
  tobeFilter: readonly string[];
  pickedTargetId: number | null;
  /** 파일이 바뀌어 다시 확인할 문단이면 까닭과 이전에 보낸 곳 - 그 밖에는 null */
  recheck: Recheck | null;
  /** Enter가 이전에 보낸 곳으로 간다 · 사람이 그 카드를 가리켰다 */
  recheckPointed: boolean;
  recheckArmed: boolean;
  onPressRecheck: (isDouble: boolean) => void;
  candidates: readonly RecommendCandidate[];
  /** 추천을 받지 못했다 - 나무에서 고르는 길은 그대로 돈다 */
  recommendFailed: boolean;
  /** 추천을 고른 줄 글로 받았다(assign-board linePick) - 추천 머리에 "고른 줄 기준" */
  suggestByLines: boolean;
  /** 추천을 다시 받는 중 - 보이는 후보는 흐리게, 누를 수 없다 */
  recommendLoading: boolean;
  /** 저장된 대상이 있는 문단이라 추천을 저절로 받지 않았다 - 추천 자리에 Get suggestions 단추(suggest-model.isSuggestAuto) */
  askNeeded: boolean;
  /** Get suggestions - 이 문단의 추천을 받는다 */
  onAsk: () => void;
  /** 보이는 가리킴 · 사람이 가리킨 카드(lib/suggest-model.ts) */
  pointed: number | null;
  armed: number | null;
  /** 사람이 가리킨 카드의 줄 칸을 가리킨다(Enter가 근거 줄로 보낸다) */
  armedLines: boolean;
  /** 추천 목록이 나타나기까지(ms, D19) */
  revealMs: number;
  /** AI가 고른 문단을 삭제될 듯하다고 했다 - Deleted? 칩(N12-R7) */
  deletedHint: boolean;
  /** 고른 문단의 AI 순위가 아직 오지 않았다 */
  aiPending: boolean;
  /** 고른 문단의 AI 순위를 기다린다 - 목록 대신 점 넷(suggest-model.isAiRankWaiting, P4) */
  aiWaiting: boolean;
  /** 글자 추천 먼저 보기 - 기다림이 길어지기 전에는 null */
  onSkipAiWait: (() => void) | null;
  /** AI 순위 모델 고르기 - AI 순위가 꺼졌으면 null */
  aiModelChoice: AiModelChoice | null;
  /** 고른 문단의 AI 꼬리표를 낸 모델 */
  aiModel: string;
  /** 먼저 불렀지만 답하지 못해 넘긴 모델 - 넘기지 않았으면 빈 값 */
  aiSwitchedFrom: string;
  /** 다음에 보낼 것에 실을 사유 */
  extraDraft: string;
  rows: ReadonlyMap<number, MappingRow>;
  /** 카드의 단추 · 글쇠가 하는 일 */
  cardActions: CardActions;
  canWrite: boolean;
  onTobeFilter: (documentIds: string[]) => void;
  /** 카드 · 카드 밑 줄 칸을 눌렀다 - 한 번 누르기는 가리키고, 두 번 누르기(isDouble)면 보낸다(suggest-model.pressSuggestion) */
  onPressCandidate: (index: number, part: SuggestPart, isDouble: boolean) => void;
  /** 추천 카드의 근거 줄에 올렸다 · 나왔다(RecommendList onReasonHover) */
  onReasonHover: (index: number | null) => void;
  /** Deleted? 칩 - Deleted로 보낸다(출처 ai) */
  onDeletedHint: () => void;
  /** 정하지 않은 As-is가 없다 - 다음 할 일로 New 탭을 권한다. 남았거나 쓸 수 없으면 null */
  onScanNext: (() => void) | null;
}

/** 다음 할 일 - As-is를 다 정한 뒤 To-be에만 있는 내용을 훑기(저절로 탭을 바꾸지 않는다) */
function ScanNext({ onScan, t }: { onScan: () => void; t: TFunc }) {
  return (
    <div className="asg-new-next" data-testid="assign-scan-next">
      <span>{t("assign.new.scanNextBody")}</span>
      <button type="button" className="btn pri" data-testid="assign-scan-next-go" onClick={onScan}>
        <SquarePlus size={15} strokeWidth={1.5} aria-hidden />
        {t("assign.new.scanNext")}
        <kbd>{formatAssignKey("tab_new")}</kbd>
      </button>
    </div>
  );
}

/** 머리의 상태 알약 - 서버가 푼 문단 상태를 그린다(영어 낱말, D7). 줄 하나를 골랐으면 서버가 그 줄에 푼 대상(lineTargets)을 그린다 - 문단의 Split 같은 상태는 그 줄의 것이 아니다.
 *  그 줄이 문단 · 문서의 보낸 곳을 따르면(lineChip.inherited - Tree 줄 칩과 같은 판정) Tree 칩처럼 ↳ + 점선 테, 툴팁은 무엇을 따르는지 */
function StatePill({ state, lineTargets, lineChip, isRecheck, t }: { state: ParagraphState | undefined; lineTargets: readonly ResolvedTarget[] | null; lineChip: Chip | null; isRecheck: boolean; t: TFunc }) {
  if (isRecheck) return <span className="asg-pill" data-tone="warn" data-testid="assign-panel-state" data-state="recheck">{t("assign.chip.recheck")}</span>;
  const name = lineTargets !== null ? (lineTargets.length === 0 ? "unassigned" : "assigned") : (state?.state ?? "unassigned");
  if (name === "unassigned") return <span className="asg-pill" data-testid="assign-panel-state" data-state={name}>{t("assign.inspector.notSent")}</span>;
  if (name !== "assigned") return <span className="asg-pill" data-tone={name === "empty" ? undefined : "acc"} data-testid="assign-panel-state" data-state={name}>{t(`assign.chip.${name}`)}</span>;
  const targets = lineTargets ?? state?.targets ?? [];
  const first = targets[0];
  if (first !== undefined && first.kind === "deleted") {
    return <span className="asg-pill" data-tone={first.kind === "deleted" ? "danger" : undefined} data-testid="assign-panel-state" data-state={first.kind}>{t("assign.chip.deleted")}</span>;
  }
  const label = targets.length === 1 ? t("assign.inspector.sectionOne") : t("assign.inspector.sectionMany", { n: targets.length });
  if (lineChip === null || lineChip.inherited === null) return <span className="asg-pill" data-tone="acc" data-testid="assign-panel-state" data-state={name}>{label}</span>;
  return (
    <Tooltip label={formatFollowTip(lineChip, t)} align="start">
      <span className="asg-pill" data-tone="acc" data-inherited={lineChip.inherited} data-testid="assign-panel-state" data-state={name} tabIndex={0}>
        {label}
        <CornerDownRight size={12} strokeWidth={1.75} aria-hidden />
      </span>
    </Tooltip>
  );
}

export function PickPanel(props: PickPanelProps) {
  const { t } = useI18n();
  const { subject, tobeIndex, pickedTargetId, canWrite, cardActions } = props;
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const tip = useDelegatedTip(); // 글 칸의 단추 · 섹션 번호
  const isNoteShown = isNoteOpen || props.extraDraft !== "";
  const isSingle = subject !== null && subject.nParagraphs === 1 && subject.nLines <= 1;
  const hasSent = subject !== null && subject.nParagraphs === 1 && (subject.cards.length > 0 || subject.inherited.length > 0);

  if (subject === null && props.received !== null) {
    return <ReceivedPanel targets={props.received.targets} plan={props.received.plan} onShow={props.onShowReceived} onNextUnassigned={props.onNextUnassigned} />;
  }
  if (subject === null) {
    return (
      <div className="asg-col-body grid content-start p-3" role="tabpanel" aria-label={t("assign.tab.send")} data-testid="assign-send" data-arrive={props.arrive ?? undefined}>
        <EmptyState icon={MousePointerClick} compact testId="assign-panel-empty" title={t("assign.panel.emptyTitle")} body={t("assign.panel.emptyBody", { next: formatAssignKey("move_next"), prev: formatAssignKey("move_prev") })}
          action={
            props.onNextUnassigned !== null && (
              <button type="button" className="btn pri" data-testid="assign-panel-next-unassigned" onClick={props.onNextUnassigned}>
                <SkipForward size={15} strokeWidth={1.5} aria-hidden />
                {t("assign.nextUnassigned")}
                <kbd>{formatAssignKey("next_unassigned")}</kbd>
              </button>
            )
          }
        />
        {props.onScanNext !== null && <ScanNext onScan={props.onScanNext} t={t} />}
      </div>
    );
  }
  const { document, paragraph, lines } = subject.info;
  const nHidden = paragraph.counts.hidden_lines;
  // 글 없는 줄(그림 · 빈 줄)은 문단 글 상자에 넣지 않는다 - Tree에서 본다
  const textLines = lines.filter((line) => line.text !== "" || line.icon_tokens.length > 0);
  // 문단 하나 안에서 줄을 골랐다 - 머리 · 글 상자가 그 줄의 것(고른 줄에 글이 없으면 문단 그대로)
  const picked = new Set(subject.lineIds);
  const pickedLines = subject.nParagraphs === 1 ? textLines.filter((line) => picked.has(line.id)) : [];
  const firstPicked = pickedLines[0];
  const isLineHead = firstPicked !== undefined;
  const quoteLines = isLineHead ? pickedLines : textLines;
  const nMoreLines = quoteLines.length - QUOTE_LINES;
  // 문단의 보이는 줄(서버 counts.lines) 가운데 고르지 않은 것
  const nOther = Math.max(0, paragraph.counts.lines - subject.nLines);
  const lineChip = isLineHead && subject.lineTargets !== null ? buildLineChip(subject.state, firstPicked.id, undefined, tobeIndex) : null;
  const quote = textLines.length > 0 && (
    <div className="asg-quote" data-testid="assign-panel-text">
      {/* 1080에서 글 상자가 칸을 차지해 보낸 곳 카드가 밀려나지 않게 네 줄 + 더 보기 - 펼치면 지금처럼 여덟 줄 높이에서 상자 안 굴림 */}
      <ShowMore key={paragraph.id} lines={4} testId="assign-panel-text-body">
        {quoteLines.slice(0, QUOTE_LINES).map((line) => (
          <p key={line.id} data-dim={line.hidden || !line.is_content ? "" : undefined}>
            <IconText text={line.text} tokens={line.icon_tokens} documentId={document.id} />
          </p>
        ))}
        {nMoreLines > 0 && (
          <p data-dim="" data-testid="assign-panel-text-more">
            {t("assign.inspector.moreLines", { n: nMoreLines })}
          </p>
        )}
      </ShowMore>
      {isLineHead && nOther > 0 && (
        <p data-other="" data-testid="assign-panel-text-other">
          {t("assign.inspector.otherLines", { n: nOther })}
        </p>
      )}
    </div>
  );
  const sentSection = hasSent && (
    <section className="asg-isec" aria-label={t("assign.targets.title")}>
      <h3 className="asg-ish" data-tone="sent">
        <Check size={13} strokeWidth={2} aria-hidden />
        {t("assign.targets.title")}
        {subject.cards.length > 0 && <b>{subject.cards.length}</b>}
        {subject.cards.length > 0 && <span className="asg-ish-hint">{t("assign.inspector.saved")}</span>}
      </h3>
      <SentCards key={paragraph.id} cards={subject.cards} rows={props.rows} source={subject.info} lineIds={subject.lineIds} inherited={subject.inherited} tobeIndex={tobeIndex} confirmedTargetId={props.confirmedTargetId ?? null} canWrite={canWrite} actions={cardActions} />
    </section>
  );
  if (props.multi !== null) {
    // 여럿 고름 - 머리는 진한 띠, 추천 · Selected section · 문서 거름은 쉰다(사용자 결정 2026-12-15). As-is 하나(1:N)면 그 글과 보낸 곳은 남긴다 - Enter가 그 보낸 곳을 바꾼다
    const isOneAsis = props.multi.shape === "one_many";
    return (
      <div className="asg-ins" role="tabpanel" aria-label={t("assign.tab.send")} data-testid="assign-send" data-arrive={props.arrive ?? undefined} {...tip.handlers}>
      {tip.node}
        <MultiPickHead pick={props.multi} isNoteShown={isNoteShown} onToggleNote={() => setIsNoteOpen(!isNoteShown)} t={t} />
        <div className="asg-ibd">
          <JustificationBox shown={isNoteShown} draft={props.extraDraft} canWrite={canWrite} panel={cardActions.panel} onPick={() => cardActions.onPick("next", "justification")} onEdit={() => cardActions.onEdit("next", "justification")} />
          {isOneAsis && quote}
          {isOneAsis && sentSection}
          <p className="asg-mh-empty" data-testid="assign-multi-empty">
            {t(isOneAsis ? "assign.multi.suggestOff" : "assign.multi.bodyEmpty")}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="asg-ins" role="tabpanel" aria-label={t("assign.tab.send")} data-testid="assign-send" data-arrive={props.arrive ?? undefined} {...tip.handlers}>
      {tip.node}
      <header className="asg-ihd" data-testid="assign-panel-head">
        <div className="asg-icrumb">
          <span className="asg-ellipsis asg-icrumb-doc">{document.doc_no || document.title}</span>
          {!isLineHead && document.doc_no !== "" && document.title !== "" && <span className="asg-icrumb-title asg-ellipsis text-ink-4">{document.title}</span>}
          {isLineHead && (
            <>
              <ChevronRight size={12} strokeWidth={1.75} className="flex-none" aria-hidden />
              <span className="asg-icrumb-para asg-ellipsis" data-testid="assign-panel-crumb-paragraph">
                <b>{paragraph.label}</b>
                <span className="asg-ellipsis">{paragraph.title}</span>
              </span>
            </>
          )}
          <span className="flex-1" />
          <JustificationToggle shown={isNoteShown} onToggle={() => setIsNoteOpen(!isNoteShown)} />
        </div>
        {isLineHead ? (
          <div className="asg-ittl" data-testid="assign-panel-line-title">
            <span className="asg-clamp">
              <IconText text={firstPicked.text} tokens={firstPicked.icon_tokens} documentId={document.id} />
              {pickedLines.length > 1 && <span className="asg-ittl-more">{t("assign.inspector.andLines", { n: pickedLines.length - 1 })}</span>}
            </span>
          </div>
        ) : (
          <div className="asg-ittl">
            <span className="asg-ino">{paragraph.label}</span>
            <span className="asg-clamp">{paragraph.title}</span>
          </div>
        )}
        <div className="asg-imeta">
          {isSingle && <StatePill state={subject.state} lineTargets={subject.lineTargets} lineChip={lineChip} isRecheck={props.recheck !== null} t={t} />}
          <span className="asg-pill" data-testid="assign-panel-count">
            {subject.nLines > 0 ? t("assign.panel.lines", { n: subject.nLines }) : subject.nParagraphs > 1 ? t("assign.panel.paragraphs", { n: subject.nParagraphs }) : t("assign.panel.lineCount", { n: paragraph.counts.lines })}
          </span>
          {/* 숨은 줄 수는 문단의 것 - 줄을 고른 동안은 뺀다 */}
          {nHidden > 0 && !isLineHead && <span className="asg-pill">{t("assign.inspector.hidden", { n: nHidden })}</span>}
        </div>
        <JustificationBox shown={isNoteShown} draft={props.extraDraft} canWrite={canWrite} panel={cardActions.panel} onPick={() => cardActions.onPick("next", "justification")} onEdit={() => cardActions.onEdit("next", "justification")} />
      </header>

      <div className="asg-ibd">
        {props.onScanNext !== null && <ScanNext onScan={props.onScanNext} t={t} />}
        {props.recheck !== null && <RecheckDiff recheck={props.recheck} />}
        {/* As-is 글이 바뀐 문단은 위 상자가 그 글을 이미 보인다 - To-be가 바뀐 것이면 As-is 글도 함께 */}
        {(props.recheck === null || props.recheck.side === "tobe" || props.recheck.segments.length === 0) && quote}

        {sentSection}
        {props.recheck !== null && (
          <RecheckCard recheck={props.recheck} tobeIndex={tobeIndex} pointed={props.recheckPointed} armed={props.recheckArmed} disabled={!canWrite} onPress={props.onPressRecheck} />
        )}
        {/* 읽기만 하는 사람에게는 추천 칸이 없다 - 추천은 구성원만 묻는다 */}
        {canWrite && (
          <RecommendList
            key={paragraph.id}
            candidates={props.candidates}
            failed={props.recommendFailed}
            loading={props.recommendLoading}
            askNeeded={props.askNeeded}
            onAsk={props.onAsk}
            pointed={props.pointed}
            armed={props.armed}
            armedLines={props.armedLines}
            revealMs={props.revealMs}
            source={subject.info}
            pickedTargetId={props.recheckPointed ? null : pickedTargetId}
            onShow={props.onShowReceived}
            tobeIndex={tobeIndex}
            disabled={!canWrite}
            deletedHint={props.deletedHint}
            aiPending={props.aiPending}
            aiWaiting={props.aiWaiting}
            onSkipAiWait={props.onSkipAiWait}
            aiModelChoice={props.aiModelChoice}
            aiModel={props.aiModel}
            aiSwitchedFrom={props.aiSwitchedFrom}
            onPress={props.onPressCandidate}
            onReasonHover={props.onReasonHover}
            onDeletedHint={props.onDeletedHint}
            byLines={props.suggestByLines}
          />
        )}

        <div className="asg-ifoot">
          <p className="asg-picked" data-testid="assign-picked-node" data-empty={pickedTargetId === null ? "" : undefined}>
            <span className="flex-none text-ink-3">{t("assign.panel.picked")}</span>
            <span className="asg-ellipsis">{pickedTargetId === null ? t("assign.panel.pickedNone") : `${formatParagraphLabelWithDoc(pickedTargetId, tobeIndex)} ${tobeIndex.get(pickedTargetId)?.paragraph.title ?? ""}`}</span>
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
