// 카드의 비교(바뀌지 않음) - 맺은 문단마다 한 줄(~ 바뀜 · + 더함 · − 빠짐), 빠진 글 빨강 취소선 · 더한 글 초록. 큰 문단에서도 바뀐 것만 보이게 처음엔 바뀐 줄의
// 바뀐 곳 둘레만, All lines면 온 글에 이어진 같은 줄을 접어서(사용자 결정 2026-12-11 "비교는 좀더 압축"). 줄과 조각은 서버가 계산한다(넣는 Change summary와 같은 계산, G15).
// Compare 플라이아웃(CompareFlyout)과 글 고치기 창의 왼쪽(edit-texts-dialog.tsx)이 같은 보기를 쓴다.
"use client";

import { ArrowDownToLine, Equal, EqualNot } from "lucide-react";
import { useState } from "react";

import { Segments } from "@/components/assign/text-block";
import { Flyout } from "@/components/ui/flyout";
import { LoadError } from "@/components/ui/load-error";
import { getMappingCompare, type CompareLine, type RowCard } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { getFlyAnchor, listCompareItems } from "@/lib/row-card-model";
import { useLoaded } from "@/lib/use-loaded";

const MARKS: Record<CompareLine["kind"], string> = { changed: "~", added: "+", removed: "−", same: "" };
const COUNT_KINDS = ["changed", "added", "removed", "same"] as const;

interface CompareViewProps {
  bundleId: number;
  cardId: number;
  /** 매핑을 읽은(쓴) 때의 revision - 바뀌면 다시 받는다 */
  revision: number;
}

export function CompareView({ bundleId, cardId, revision }: CompareViewProps) {
  const { t } = useI18n();
  const [showAll, setShowAll] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const loaded = useLoaded((signal) => getMappingCompare(bundleId, cardId, signal), `${cardId}@${revision}`);
  const testId = `assign-compare-${cardId}`;
  if (loaded.data === null) {
    if (loaded.error !== null) return <LoadError error={loaded.error} onRetry={loaded.reload} testId={testId} compact />;
    return <span className="sk h-12" aria-hidden data-testid={`${testId}-loading`} />;
  }
  const { counts, lines } = loaded.data;
  const items = listCompareItems(lines, showAll, opened);
  return (
    <div className="cmp" data-testid={testId}>
      <div className="cmp-head">
        <p className="cmp-counts" data-testid={`${testId}-counts`}>
          {COUNT_KINDS.filter((kind) => counts[kind] > 0).map((kind) => (
            <span key={kind} data-kind={kind}>
              {t(`assign.compare.count.${kind}`, { n: counts[kind] })}
            </span>
          ))}
        </p>
        <div className="view-seg cmp-seg" role="group" aria-label={t("assign.compare.show")}>
          <button type="button" aria-pressed={!showAll} data-testid={`${testId}-changed-only`} onClick={() => setShowAll(false)}>
            {t("assign.compare.changedOnly")}
          </button>
          <button type="button" aria-pressed={showAll} data-testid={`${testId}-all`} onClick={() => setShowAll(true)}>
            {t("assign.compare.allLines")}
          </button>
        </div>
      </div>
      {items.length === 0 && <p className="cmp-none">{t(lines.length === 0 ? "assign.compare.empty" : "assign.compare.noChange")}</p>}
      {items.map((item) =>
        item.type === "fold" ? (
          <button key={item.at} type="button" className="cmp-fold" data-testid={`${testId}-fold-${item.at}`} onClick={() => setOpened(new Set(opened).add(item.at))}>
            {t("assign.compare.sameLines", { n: item.n })}
          </button>
        ) : (
          <div key={item.at} className="cmp-row" data-kind={item.kind} data-testid={`${testId}-row-${item.at}`}>
            <span className="cmp-mark" aria-label={t(`assign.compare.kind.${item.kind}`)}>
              {MARKS[item.kind]}
            </span>
            <p>
              <Segments segments={item.segments} />
            </p>
          </div>
        ),
      )}
    </div>
  );
}

interface CompareFlyoutProps extends Omit<CompareViewProps, "cardId"> {
  card: RowCard;
  canWrite: boolean;
  /** 비교 글을 그대로 Change summary로 */
  onEnter: () => void;
  onOverride: (override: "changed" | "unchanged") => void;
  onClose: () => void;
}

export function CompareFlyout({ bundleId, card, revision, canWrite, onEnter, onOverride, onClose }: CompareFlyoutProps) {
  const { t } = useI18n();
  const isChanged = card.state === "changed";
  const footer = !canWrite ? undefined : (
    <>
      {isChanged && (
        <button type="button" className="btn pri" data-testid="assign-compare-enter" onClick={onEnter}>
          <ArrowDownToLine size={14} strokeWidth={1.5} aria-hidden />
          {t("assign.compare.enter")}
        </button>
      )}
      <button type="button" className="btn" data-testid={isChanged ? "assign-compare-mark-unchanged" : "assign-compare-mark-changed"} onClick={() => onOverride(isChanged ? "unchanged" : "changed")}>
        {isChanged ? <Equal size={14} strokeWidth={1.5} aria-hidden /> : <EqualNot size={14} strokeWidth={1.5} aria-hidden />}
        {t(isChanged ? "assign.unchanged.markUnchanged" : "assign.unchanged.markChanged")}
      </button>
    </>
  );
  return (
    <Flyout anchor={getFlyAnchor(card.id, "compare")} title={t("assign.compare.open")} hint={t("assign.compare.title")} footer={footer} onClose={onClose} testId="assign-fly-compare">
      {() => <CompareView bundleId={bundleId} cardId={card.id} revision={revision} />}
    </Flyout>
  );
}
