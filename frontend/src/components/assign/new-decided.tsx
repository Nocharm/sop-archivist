// New 탭의 정한 것 - Excel에 실을 행은 보낸 곳 카드 그대로(sent-card.tsx SentCard: Change summary · Justification을 같은 단추 · 글쇠로 고치고 × 로 남은 것에 돌려보낸다),
// 견줄 As-is가 없어 Compare 자리에 꼬리표 "새로 더함"이 선다. 카드의 동그라미로 여럿을 고르면 사유가 고른 행 모두에 들어간다(use-card-panels.tsx). 맨 아래는 뺀 것과 [되돌리기].
"use client";

import { CircleOff, SquareCheckBig } from "lucide-react";

import { NewMark } from "@/components/assign/new-mark";
import { SentCard, type CardActions, type CardPlace } from "@/components/assign/sent-card";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMoreBlock } from "@/components/ui/load-more";
import type { AddedItem } from "@/lib/api-tobe-only";
import { useI18n } from "@/lib/i18n";
import type { ParagraphIndex } from "@/lib/paragraph-model";
import { readPlaceLabel } from "@/lib/place-label";
import type { NewTab } from "@/lib/use-new-tab";
import { useProgressiveList } from "@/lib/use-progressive-list";

const PAGE_SIZE = 40; // 처음 그리는 카드 수 - 카드 하나가 남은 것 네 칸만큼 길다
const CARD_HEIGHT = 190; // 아직 그리지 않은 카드의 자리(px)

interface NewDecidedProps {
  state: NewTab;
  tobeIndex: ParagraphIndex;
  canWrite: boolean;
  actions: CardActions;
  onReveal: (paragraphId: number) => void;
}

export function NewDecided({ state, tobeIndex, canWrite, actions, onReveal }: NewDecidedProps) {
  const { t } = useI18n();
  const tip = useDelegatedTip();
  const { scan, added, dropped } = state;
  const activeAt = added.findIndex((item) => item.card.id === actions.activeCardId);
  const list = useProgressiveList(added, "", { pageSize: PAGE_SIZE, minVisible: activeAt + 1 });

  if (scan.data === null) {
    return (
      <div className="asg-new-list" data-testid="assign-new-decided-loading">
        <span className="sk h-24" aria-hidden />
      </div>
    );
  }
  if (added.length === 0 && dropped.length === 0) {
    return <EmptyState icon={SquareCheckBig} compact testId="assign-new-decided-empty" title={t("assign.new.decidedEmptyTitle")} body={t("assign.new.decidedEmptyBody")} />;
  }

  const picked = new Set(state.pickedCards);
  const describe = (item: AddedItem): CardPlace => ({
    ...readPlaceLabel(item.card, tobeIndex, t("assign.deleted")),
    removable: item.card.mapping_ids,
    title: item.title,
    firstText: item.n_lines > 0 ? t("assign.new.newLines", { n: item.n_lines }) : item.text,
  });
  return (
    <div className="asg-new-list" data-testid="assign-new-decided" data-hv-pane="send" {...tip.handlers}>
      {tip.node}
      {added.length > 0 && (
        <ul className="grid gap-1.5">
          {list.visible.map((item) => (
            <SentCard
              key={item.card.id}
              group={{ id: item.card.id, cards: [item.card], merged: item.card }}
              places={[describe(item)]}
              from={null}
              isConfirmed={false}
              canWrite={canWrite}
              actions={actions}
              pick={{ isOn: picked.has(item.card.id), label: t("assign.new.pickCard", { key: `${item.label} ${item.title}`.trim() }), onToggle: () => state.toggleCard(item.card.id) }}
              tag={<NewMark mark="added" />}
              onTouch={() => onReveal(item.paragraph_id)}
            />
          ))}
        </ul>
      )}
      {list.hasMore && <LoadMoreBlock sentinelRef={list.sentinelRef} rowHeight={CARD_HEIGHT} testId="assign-new-decided-more" />}
      {dropped.length > 0 && (
        <ul className="asg-new-rows" data-testid="assign-new-dropped">
          {dropped.map((item) => (
            <li key={item.paragraph_id} className="asg-new-out" data-testid={`assign-new-dropped-${item.paragraph_id}`} data-hv={`n:${item.paragraph_id}`}>
              <CircleOff size={14} strokeWidth={1.5} aria-hidden className="flex-none" />
              <span className="flex-none">{t("assign.new.mark.no_row")}</span>
              <button type="button" className="asg-new-go" onClick={() => onReveal(item.paragraph_id)}>
                {item.label !== "" && <b>{item.label}</b>}
                <span className="asg-ellipsis">{item.title}</span>
                {item.n_lines > 0 && <span className="asg-new-n">{t("assign.new.newLines", { n: item.n_lines })}</span>}
              </button>
              {canWrite && (
                <button type="button" className="btn asg-mini" data-testid={`assign-new-restore-${item.paragraph_id}`} onClick={() => actions.onRemove(item.mapping_ids)}>
                  {t("assign.new.restore")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
