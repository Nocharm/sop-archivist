// 배정 화면 오른쪽 칸의 New 탭(새로 더함 설계 2026-12-11 §7) - 받은 As-is가 없는 To-be 내용을 훑어 Excel에 싣거나 뺀다. 여기는 틀: 갈래(남은 것 · 정한 것)와 그 수,
// 안내 한 줄, 그리고 훑기의 네 모습(막힘 · 훑는 중 · 실패 · 빈 목록). 목록은 new-remaining.tsx, 정한 것은 new-decided.tsx, 상태는 lib/use-new-tab.ts.
// 무엇이 남았는지는 서버가 정한다(GET /to-be-only). 싣기 · 빼기 단추는 오른쪽 칸의 바닥에 선다(right-column.tsx).
"use client";

import { RotateCw, SkipForward, SquarePlus } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { NewDecided } from "@/components/assign/new-decided";
import { NewRemaining } from "@/components/assign/new-remaining";
import type { CardActions } from "@/components/assign/sent-card";
import { EmptyState } from "@/components/ui/empty-state";
import type { SideDocument } from "@/lib/api-paragraphs";
import { formatAssignKey } from "@/lib/assign-keys";
import type { CoverageView } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import type { ParagraphIndex } from "@/lib/paragraph-model";
import type { NewTab as NewTabState, NewTabView } from "@/lib/use-new-tab";

const VIEWS: readonly NewTabView[] = ["remaining", "decided"];
const SKELETON_ROWS = 6; // 훑는 동안의 빈 칸 수 - 오른쪽 칸 한 화면을 채울 만큼

interface NewTabProps {
  state: NewTabState;
  /** 정하지 않은 As-is 문단 */
  undecided: number;
  coverage: CoverageView;
  tobe: readonly SideDocument[];
  tobeIndex: ParagraphIndex;
  canWrite: boolean;
  cardActions: CardActions;
  /** 칸을 눌렀다 - To-be Tree가 그 문단으로 간다 */
  onReveal: (paragraphId: number) => void;
  /** 다음 미배정 As-is로(Send 탭을 연다) */
  onNextUnassigned: () => void;
}

/** 남은 것의 수 - 띠가 막 끝났으면 0부터 올라간다(수는 CSS가 세고, 읽는 글은 그대로 있다) */
function Count({ value, isRevealing }: { value: number; isRevealing: boolean }) {
  if (!isRevealing) return <b className="tabular-nums" data-count={value}>{value}</b>;
  return (
    <b className="tabular-nums asg-new-count" data-count={value} style={{ "--asg-new-to": value } as CSSProperties}>
      <span className="sr-only">{value}</span>
    </b>
  );
}

export function NewTab({ state, undecided, coverage, tobe, tobeIndex, canWrite, cardActions, onReveal, onNextUnassigned }: NewTabProps) {
  const { t } = useI18n();
  const { scan, view } = state;
  const counts = { remaining: state.nRemaining, decided: state.nDecided };

  function renderBody(): ReactNode {
    if (view === "decided" && !scan.hasError) return <NewDecided state={state} tobeIndex={tobeIndex} canWrite={canWrite} actions={cardActions} onReveal={onReveal} />;
    return renderRemaining();
  }

  function renderRemaining(): ReactNode {
    if (view === "remaining" && scan.phase === "blocked") {
      return (
        <div className="asg-new-gate" data-testid="assign-new-blocked">
          <h4>{t("assign.new.blockedTitle", { n: undecided })}</h4>
          <p>{t("assign.new.blockedBody")}</p>
          <button type="button" className="btn pri" data-testid="assign-new-next-unassigned" onClick={onNextUnassigned}>
            <SkipForward size={15} strokeWidth={1.5} aria-hidden />
            {t("assign.nextUnassigned")}
            <kbd>{formatAssignKey("next_unassigned")}</kbd>
          </button>
          <button type="button" className="asg-new-link" data-testid="assign-new-scan-now" onClick={scan.scanNow}>
            {t("assign.new.scanNow")}
          </button>
        </div>
      );
    }
    if (scan.hasError) {
      return (
        <div className="asg-new-gate" role="alert" data-testid="assign-new-failed">
          <h4>{t("assign.new.failedTitle")}</h4>
          <button type="button" className="btn pri" data-testid="assign-new-retry" onClick={scan.retry}>
            <RotateCw size={15} strokeWidth={1.5} aria-hidden />
            {t("assign.new.retry")}
          </button>
        </div>
      );
    }
    if (scan.phase === "scanning") {
      return (
        <div className="asg-new-scan" data-testid="assign-new-scanning" aria-busy="true">
          {/* 한 바퀴가 끝날 때마다 응답이 와 있는지 본다 - 와 있으면 멈춘다 */}
          <i className="asg-scan-band" aria-hidden onAnimationIteration={scan.endRound} />
          {Array.from({ length: SKELETON_ROWS }, (_, index) => (
            <span key={index} className="asg-new-sk" aria-hidden>
              <i />
              <i />
            </span>
          ))}
        </div>
      );
    }
    if (state.items.length === 0) {
      const isDone = (state.nDecided ?? 0) > 0;
      return <EmptyState icon={SquarePlus} compact testId="assign-new-empty" title={t(isDone ? "assign.new.doneTitle" : "assign.new.emptyTitle")} body={t("assign.new.emptyBody", { n: scan.data?.scanned ?? 0 })} />;
    }
    return <NewRemaining state={state} coverage={coverage} tobe={tobe} canWrite={canWrite} onReveal={onReveal} />;
  }

  const isScanning = view === "remaining" && scan.phase === "scanning";
  return (
    <div className="asg-new" role="tabpanel" aria-label={t("assign.tab.new")} data-testid="assign-new">
      <header className="asg-ihd">
        <span className="asg-pvseg asg-bat-mode" role="group" aria-label={t("assign.new.view")} data-testid="assign-new-view">
          {VIEWS.map((id) => {
            const count = counts[id];
            return (
              <button key={id} type="button" aria-pressed={view === id} data-testid={`assign-new-view-${id}`} onClick={() => state.setView(id)}>
                {t(`assign.new.${id}`)}
                {count !== null && <Count value={count} isRevealing={id === "remaining" && scan.isRevealing} />}
              </button>
            );
          })}
        </span>
        <p className="asg-bat-intro" role={isScanning ? "status" : undefined}>
          {isScanning ? t("assign.new.scanning") : view === "remaining" ? t("assign.new.introRemaining") : state.pickedCards.length > 1 ? t("assign.new.pickedCards", { n: state.pickedCards.length }) : t("assign.new.introDecided")}
        </p>
      </header>
      {renderBody()}
    </div>
  );
}
