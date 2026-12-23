// Send 탭 인스펙터의 ✓ SENT TO 칸 - 고른 줄이 든 보낸 곳 카드(Excel 행 하나에 하나, 서버가 묶어 보낸다 - RowCard): 경로 · 제목 · 첫 줄, 바뀌지 않음 칩과
// Compare, 그 아래 Excel에 나가는 두 칸 Change summary · Justification(text-block.tsx - 읽는 글, 고르기는 플라이아웃 · 쓰기는 창). 줄 하나 · 여럿 · 문단 어느 것을
// 골라도 같은 카드다(사용자 결정 2026-12-11). 카드가 둘 이상이면 어느 As-is 줄의 것인지 적고, 글쇠는 마지막으로 만진 카드(없으면 맨 위)가 듣는다.
// 보낸 것이 없고 위에서 물려받았으면 그 대상을 흐린 칩으로 보인다. 판정은 모두 서버 값이다(G15).
"use client";

import { Check, ChevronDown, ChevronRight, Columns2, Sparkles, TriangleAlert, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { PathText } from "@/components/assign/path-text";
import { StatusChip } from "@/components/assign/status-chip";
import { Segments, TextBlock } from "@/components/assign/text-block";
import { MorphButton } from "@/components/ui/morph-button";
import { Tooltip } from "@/components/ui/tooltip";
import type { MappingRow, PickField, ResolvedTarget, RowCard } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
import { formatShortKey } from "@/lib/assign-keys";
import { describeTargets, formatLineTargetLabel } from "@/lib/assign-model";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { findLineOwner, formatParagraphLabelWithDoc, listBodyLines, type ParagraphIndex, type ParagraphInfo } from "@/lib/paragraph-model";
import { describeCardState, getFlyAnchor, listRemovableIds, type CardPanel, type CardPanelKind, type CardRef } from "@/lib/row-card-model";

/** 카드가 여는 것들 - 플라이아웃과 창은 배정 판이 하나씩 그린다(assign-board.tsx) */
export interface CardActions {
  panel: CardPanel | null;
  /** 글쇠가 듣는 카드 */
  activeCardId: number | null;
  onTouch: (cardId: number) => void;
  onPanel: (card: CardRef, kind: CardPanelKind) => void;
  onEdit: (card: CardRef, field: PickField) => void;
  /** ⚠ - 글은 그대로 두고 지금 글을 보고 둔 것으로 */
  onKeep: (cardId: number) => void;
  onRemove: (mappingIds: number[]) => void;
}

interface SentCardsProps {
  cards: readonly RowCard[];
  /** 매핑 행 - × 빼기가 지울 행을 가른다 */
  rows: ReadonlyMap<number, MappingRow>;
  /** 고른 As-is 문단과 줄(문단을 골랐으면 빈 목록) */
  source: ParagraphInfo;
  lineIds: readonly number[];
  /** 카드가 없을 때 위에서 물려받은 대상 */
  inherited: readonly ResolvedTarget[];
  tobeIndex: ParagraphIndex;
  /** 방금 글쇠로 보낸 To-be 문단 - 그 카드가 한 번 떠오르고 ✓가 튄다(넘어가기 전 확정 표시) */
  confirmedTargetId?: number | null;
  canWrite: boolean;
  actions: CardActions;
}

interface CardTarget {
  paragraphId: number | null;
  label: string;
  title: string;
  firstText: string;
}

/** 카드가 그리는 대상 - 문단 대상은 그 문단, 줄 대상은 그 줄들의 지금 문단과 그 줄(경로 끝 ` · 1)`). 문단 표를 다시 읽는 사이 아직 없는 대상은 #id(Deleted로 읽히지 않게) */
function readCardTarget(card: RowCard, tobeIndex: ParagraphIndex, t: TFunc): CardTarget {
  if (card.target_kind === "deleted") return { paragraphId: null, label: t("assign.deleted"), title: "", firstText: "" };
  const owned = card.target_line_ids.flatMap((id) => findLineOwner(tobeIndex, id) ?? []);
  const info = card.target_kind === "line" ? owned[0]?.info : card.target_paragraph_id === null ? undefined : tobeIndex.get(card.target_paragraph_id);
  if (info === undefined) return { paragraphId: card.target_paragraph_id, label: `#${card.target_line_ids[0] ?? card.target_paragraph_id ?? ""}`, title: "", firstText: "" };
  const path = formatParagraphLabelWithDoc(info.paragraph.id, tobeIndex);
  const lines = owned.map((owner) => owner.line);
  return {
    paragraphId: info.paragraph.id,
    label: card.target_kind === "line" ? formatLineTargetLabel(path, lines) : path,
    title: info.paragraph.title,
    firstText: lines[0]?.text ?? listBodyLines(info, false).find((line) => line.is_content)?.text ?? "",
  };
}

export function SentCards({ cards, rows, source, lineIds, inherited, tobeIndex, confirmedTargetId = null, canWrite, actions }: SentCardsProps) {
  const { t } = useI18n();
  if (cards.length === 0) {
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
      {cards.map((card) => (
        <SentCard
          key={card.id}
          card={card}
          target={readCardTarget(card, tobeIndex, t)}
          from={cards.length < 2 ? null : describeCardLines(card, source)}
          isFoldable={cards.length > 1}
          removable={listRemovableIds(card, rows, lineIds)}
          isConfirmed={confirmedTargetId !== null && card.target_paragraph_id === confirmedTargetId}
          canWrite={canWrite}
          actions={actions}
        />
      ))}
    </ul>
  );
}

/** 카드가 둘 이상일 때 어느 As-is 줄의 카드인지 - 첫 줄의 글과 나머지 줄 수 */
function describeCardLines(card: RowCard, source: ParagraphInfo): { text: string; more: number } | null {
  const first = source.lines.find((line) => line.id === card.line_ids[0]);
  return first === undefined ? null : { text: first.text, more: card.line_ids.length - 1 };
}

interface SentCardProps {
  /** New 탭의 카드(new-decided.tsx) - ✓ 자리가 여럿 고르기 단추가 된다 */
  pick?: { isOn: boolean; label: string; onToggle: () => void };
  /** 칩 줄 맨 앞의 꼬리표 - 바뀜 칩이 없는 카드(새로 더함)의 자리 */
  tag?: ReactNode;
  /** 카드를 눌렀다(누를 때마다), 또는 글쇠로 다른 카드에서 왔다 - 글쇠가 이 카드로 오는 것과 별개로 할 일 */
  onTouch?: () => void;
  /** 카드가 여럿인 Send 칸 - Change summary · Justification 두 칸을 접어 두고 볼 때만 편다(극단 자료 점검 2026-12-12, 1080에서 카드 1장 → 3장) */
  isFoldable?: boolean;
  card: RowCard;
  target: CardTarget;
  from: { text: string; more: number } | null;
  removable: number[];
  isConfirmed: boolean;
  canWrite: boolean;
  actions: CardActions;
}

export function SentCard({ card, target, from, removable, isConfirmed, canWrite, actions, pick, tag, onTouch, isFoldable = false }: SentCardProps) {
  const { t } = useI18n();
  const testId = `assign-target-${card.id}`;
  const chip = describeCardState(card);
  const hasKeys = actions.activeCardId === card.id;
  const isCompareOpen = actions.panel?.card === card.id && actions.panel.kind === "compare";
  const summary = card.change_summary;
  const [isUnfolded, setIsUnfolded] = useState(false);
  // 이 카드의 두 칸 플라이아웃이 열리면(글쇠로도 연다 - 붙을 자리가 있어야 한다) 편 채로 둔다 - 고른 글이 닫힌 뒤에도 보이게. 요약이 낡았다는 알림이 있으면 접지 않는다
  const isFieldPanelOpen = actions.panel?.card === card.id && actions.panel.kind !== "compare";
  if (isFieldPanelOpen && !isUnfolded) setIsUnfolded(true);
  const isForcedOpen = isFieldPanelOpen || summary?.stale === true;
  const isFolded = isFoldable && !isUnfolded && !isForcedOpen;
  const foldLabel = card.state === "changed" ? `${t("assign.card.summary")} · ${t("assign.extra.title")}` : t("assign.extra.title");
  const hasEmptyField = card.no_change_summary || card.no_justification; // 서버 판정(G15) - Match 시트의 주황 점과 같은 값
  return (
    <li
      className="asg-tcard hover-row"
      data-kind="sent"
      data-tone={card.target_kind}
      data-picked={pick === undefined ? undefined : String(pick.isOn)}
      data-confirmed={isConfirmed ? "" : undefined}
      data-testid={testId}
      // 호버 연결(hv3) - 보낸 곳 카드에 올리면 Tree의 그 To-be 문단을 짚는다
      data-hv={target.paragraphId === null ? undefined : `n:${target.paragraphId}`}
      onPointerDown={() => {
        onTouch?.();
        actions.onTouch(card.id);
      }}
      onFocus={() => {
        if (!hasKeys) onTouch?.();
        actions.onTouch(card.id);
      }}
    >
      {pick === undefined ? (
        <span className="asg-tcard-n" aria-hidden>
          <Check size={11} strokeWidth={3} />
        </span>
      ) : (
        <button type="button" role="checkbox" className="asg-tcard-n" aria-checked={pick.isOn} aria-label={pick.label} disabled={!canWrite} data-testid={`${testId}-pick`} onClick={pick.onToggle}>
          <Check size={11} strokeWidth={3} aria-hidden />
        </button>
      )}
      <span className="asg-tcard-p" data-testid={`${testId}-label`}>
        <PathText path={target.label} />
      </span>
      <span className="asg-tcard-k row-actions">
        {canWrite && removable.length > 0 && <MorphButton icon={X} label={t("assign.targets.remove")} tone="danger" testId={`${testId}-remove`} onClick={() => actions.onRemove(removable)} />}
      </span>
      {target.title !== "" && <span className="asg-tcard-t">{target.title}</span>}
      {target.firstText !== "" && <span className="asg-tcard-s">{target.firstText}</span>}
      <div className="asg-tcard-more">
        {from !== null && (
          <p className="asg-tcard-from" data-testid={`${testId}-from`}>
            <b>As-is</b>
            <span className="asg-ellipsis">{from.text}</span>
            {from.more > 0 && <span className="flex-none">+{from.more}</span>}
          </p>
        )}
        {(chip !== null || tag !== undefined || card.line_ids.length > 1) && (
          <div className="asg-tcard-st">
            {tag}
            {chip !== null && (
              <span className="asg-chip pill asg-same" data-state={chip.tone} data-testid={`${testId}-unchanged`}>
                <span className="asg-chip-text">{t(chip.labelKey)}</span>
                {chip.byHuman && (
                  <span className="asg-chip-from" data-testid={`${testId}-unchanged-human`}>
                    {t("assign.unchanged.byHuman")}
                  </span>
                )}
              </span>
            )}
            {card.line_ids.length > 1 && (
              <span className="text-ink-3" data-testid={`${testId}-together`}>
                {t("assign.card.together", { n: card.line_ids.length })}
              </span>
            )}
            <span className="flex-1" />
            {chip !== null && (
              <button
                type="button"
                className="btn asg-mini"
                aria-expanded={isCompareOpen}
                aria-haspopup="dialog"
                data-fly={getFlyAnchor(card.id, "compare")}
                data-testid={`${testId}-compare`}
                onClick={() => actions.onPanel(card.id, "compare")}
              >
                <Columns2 size={13} strokeWidth={1.75} aria-hidden />
                {t("assign.compare.open")}
                {hasKeys && <kbd>{formatShortKey("compare")}</kbd>}
              </button>
            )}
          </div>
        )}
        {isFoldable && !isForcedOpen && (
          <button type="button" className="asg-tcard-fold" aria-expanded={!isFolded} data-testid={`${testId}-fold`} onClick={() => setIsUnfolded((prev) => !prev)}>
            {isFolded ? <ChevronRight size={13} strokeWidth={1.75} aria-hidden /> : <ChevronDown size={13} strokeWidth={1.75} aria-hidden />}
            <span className="asg-ellipsis">{foldLabel}</span>
            {isFolded && hasEmptyField && <span className="asg-tcard-fold-todo" role="img" aria-label={t("assign.card.notWritten")} data-testid={`${testId}-fold-todo`} />}
          </button>
        )}
        {!isFolded && card.state === "changed" && (
          <TextBlock
            card={card.id}
            field="change_summary"
            label={t("assign.card.summary")}
            emptyText={t("assign.card.notWritten")}
            badge={
              summary?.source === "ai" ? (
                <Tooltip label={t("assign.card.aiBy", { by: summary.by, at: summary.at === null ? "" : formatKst(summary.at) })}>
                  <span className="asg-tf-ai" tabIndex={0} data-testid={`${testId}-summary-ai`}>
                    <Sparkles size={11} strokeWidth={1.75} aria-hidden />
                    AI
                  </span>
                </Tooltip>
              ) : undefined
            }
            note={
              summary?.stale === true ? (
                <div className="asg-tf-stale" role="status" data-testid={`${testId}-stale`}>
                  <TriangleAlert size={13} strokeWidth={1.75} aria-hidden />
                  <span>{t("assign.card.stale")}</span>
                  {canWrite && (
                    <button type="button" className="btn asg-mini" data-testid={`${testId}-keep`} onClick={() => actions.onKeep(card.id)}>
                      <Check size={13} strokeWidth={1.75} aria-hidden />
                      {t("assign.card.keep")}
                    </button>
                  )}
                </div>
              ) : undefined
            }
            canWrite={canWrite}
            hasKeys={hasKeys}
            panel={actions.panel}
            onPick={() => actions.onPanel(card.id, "change_summary")}
            onEdit={() => actions.onEdit(card.id, "change_summary")}
            testId={`${testId}-summary`}
          >
            {summary === null ? null : summary.segments === null ? summary.text : <Segments segments={summary.segments} />}
          </TextBlock>
        )}
        {!isFolded && (
          <TextBlock
            card={card.id}
            field="justification"
            label={t("assign.extra.title")}
            emptyText={t("assign.card.notWritten")}
            canWrite={canWrite}
            hasKeys={hasKeys}
            panel={actions.panel}
            onPick={() => actions.onPanel(card.id, "justification")}
            onEdit={() => actions.onEdit(card.id, "justification")}
            testId={`${testId}-justification`}
          >
            {card.justification === "" ? null : card.justification}
          </TextBlock>
        )}
      </div>
    </li>
  );
}
