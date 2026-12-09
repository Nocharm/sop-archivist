// 배정 화면 위쪽의 띠(사용자 결정 2026-12-05 D15 - 거름 칩은 띠에 한 번만, D1 - 좁은 모드의 띠 단추는 아이콘 + 글쇠) - 진행 수(배정 / 묶음), 상태 거름 칩(칩마다 그 거름이 보일 묶음 수 - 거름과 수가 한 번만 나온다), 다음 미배정으로 가기,
// 알림(다른 모듈이 notices 자리에 더한다), 두 Tree의 숨은 줄 보기(눈 단추 · H 누르고 있기), 되돌리기, Export. 진행 수의 속(배정 · 갈라짐 · 일부 · 미배정 · 바뀐 행 · 사유 없음 - 서버가 보낸 상태를 센 값)은 진행 수에 올리면 뜨고
// 화면 낭독기에도 읽힌다(키보드 초점으로도 뜬다 - hv8). 거름 칩마다 그 거름이 무엇을 보이는지와 수가 툴팁으로 뜬다. 좁은 폭에서는 단추의 이름이 숨고 아이콘과 글쇠만 남는다(styles/assign.css) - 그때는 올리면 이름이 뜬다.
// 보내지 못해 멈춘 쓰기가 있으면 그 까닭과 다시 시도 · 버리기를 여기에 보인다.
"use client";

import { ArrowRight, Download, Eye, EyeOff, Loader2, RotateCcw, SkipForward, TriangleAlert, Undo2, X } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import type { MappingProgress } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { HIDDEN_WHEN_EMPTY, STATE_FILTERS, type StateFilter } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { HOLD_PEEK_MS, useFilling, type HiddenView } from "@/lib/use-hidden-view";

interface ProgressStripProps {
  progress: MappingProgress;
  /** 바뀐 매핑 행 수와 그 가운데 사유가 없는 수(서버가 보낸 바뀌지 않음 · no_justification을 센 값) */
  changes: { changed: number; noJustification: number };
  /** 지금 건 상태 거름과, 거름마다 보일 묶음 수(lib/assign-model.ts countStateFilters) */
  filter: StateFilter;
  filterCounts: Record<StateFilter, number>;
  onFilter: (filter: StateFilter) => void;
  canWrite: boolean;
  /** 보내는 중이거나 기다리는 쓰기 수 */
  nSending: number;
  /** 보내지 못해 멈췄다 */
  isHalted: boolean;
  onNextUnassigned: () => void;
  onUndo: () => void;
  onExport: () => void;
  onRetry: () => void;
  onDrop: () => void;
  /** 두 Tree의 숨은 줄 보기(lib/use-hidden-view.ts) - 되돌리기 왼쪽의 눈 단추 */
  hidden: Pick<HiddenView, "isShown" | "fill" | "isBusy" | "toggle">;
  /** 다른 모듈의 알림(이름 없는 아이콘 · 공장 미지정 · 번호 튐) - 짧은 글만, 풀이는 툴팁(띠가 한 줄에 든다) */
  notices?: ReactNode;
}

const COUNTS = ["groups", "assigned", "split", "partial", "unassigned"] as const;

export function ProgressStrip({ progress, changes, filter, filterCounts, onFilter, canWrite, nSending, isHalted, onNextUnassigned, onUndo, onExport, onRetry, onDrop, hidden, notices }: ProgressStripProps) {
  const { t } = useI18n();
  const isFilling = useFilling(hidden.fill);
  const details: [key: string, label: string, n: number][] = [
    ...COUNTS.map((key): [string, string, number] => [key, t(`assign.progress.${key}`), progress[key]]),
    ["changed", t("assign.progress.changed"), changes.changed],
    ["noJustification", t("assign.progress.noJustification"), changes.noJustification],
  ];
  const percent = progress.groups === 0 ? 0 : Math.round((progress.assigned / progress.groups) * 100);
  return (
    <div className="asg-strip" data-testid="assign-progress">
      <Tooltip align="start" label={details.slice(1).map(([, label, n]) => `${label} ${n}`).join(" · ")}>
        <span className="asg-prog" role="group" aria-label={t("assign.progress.label")} tabIndex={0} data-testid="assign-progress-meter">
          <span className="asg-prog-track" aria-hidden>
            <i style={{ width: `${percent}%` }} />
          </span>
          <b className="tabular-nums" aria-hidden>
            {progress.assigned} / {progress.groups}
          </b>
          <span className="asg-strip-label" aria-hidden>
            {t("assign.progress.assigned")}
          </span>
          {/* 진행 수의 속 - 낭독기와 올렸을 때의 풀이가 같은 값을 읽는다 */}
          <span className="sr-only">
            {details.map(([key, label, n]) => (
              <span key={key} data-testid={`assign-progress-${key}`}>
                {label}
                <b>{n}</b>
              </span>
            ))}
          </span>
        </span>
      </Tooltip>
      <div className="asg-fchips" role="group" aria-label={t("assign.filter.label")}>
        {/* 번호 튐 칩은 서버가 짚은 묶음이 있을 때만(걸려 있는 동안에는 0이어도 둔다 - 풀 자리가 남게) */}
        {STATE_FILTERS.filter((key) => !HIDDEN_WHEN_EMPTY.has(key) || filterCounts[key] > 0 || filter === key).map((key) => (
          <Tooltip key={key} label={t(`assign.filter.tip.${key}`, { n: filterCounts[key] })}>
            <button type="button" className="chip-toggle asg-fchip" aria-pressed={filter === key} data-filter={key} data-testid={`assign-filter-${key}`} onClick={() => onFilter(key)}>
              {key === "breaks" && <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />}
              {t(`assign.filter.${key}`)}
              <b className="tabular-nums">{filterCounts[key]}</b>
            </button>
          </Tooltip>
        ))}
      </div>
      <Tooltip whenClipped label={t("assign.nextUnassigned")}>
        <button type="button" className="btn ghost" disabled={progress.unassigned === 0} aria-label={t("assign.nextUnassigned")} data-testid="assign-next-unassigned" onClick={onNextUnassigned}>
          <SkipForward size={14} strokeWidth={1.5} aria-hidden />
          <span className="asg-strip-label" data-clip>
            {t("assign.nextUnassigned")}
          </span>
          <kbd>{formatAssignKey("next_unassigned")}</kbd>
        </button>
      </Tooltip>
      <span className="flex-1" />
      {notices}
      {isHalted ? (
        <span className="asg-halted" role="alert" data-testid="assign-queue-halted">
          {t("assign.queue.halted", { n: nSending })}
          <button type="button" className="btn" data-testid="assign-queue-retry" onClick={onRetry}>
            <RotateCcw size={14} strokeWidth={1.5} aria-hidden />
            {t("common.retry")}
          </button>
          <button type="button" className="btn ghost" data-testid="assign-queue-drop" onClick={onDrop}>
            <X size={14} strokeWidth={1.5} aria-hidden />
            {t("assign.queue.drop")}
          </button>
        </span>
      ) : (
        nSending > 0 && (
          <span className="flex items-center gap-1 text-xs text-ink-3" data-testid="assign-queue-sending">
            <Loader2 size={13} strokeWidth={1.5} className="animate-spin" aria-hidden />
            {t("assign.queue.sending", { n: nSending })}
          </span>
        )
      )}
      {/* 숨은 줄 - 두 Tree 함께(사용자 요청 2026-12-08). H를 누르고 있으면 색이 차오른 뒤 떼기 전까지 켜진다(styles/assign.css asg-hold-fill) */}
      <Tooltip label={t("assign.hidden.tip", { key: formatAssignKey("peek_hidden") })}>
        <button
          type="button"
          className="btn ghost asg-hidden-btn"
          aria-pressed={hidden.isShown}
          aria-busy={hidden.isBusy}
          aria-label={t("assign.edit.showHidden")}
          data-filling={isFilling ? "" : undefined}
          data-testid="assign-hidden"
          style={{ "--hold-ms": `${HOLD_PEEK_MS}ms` } as CSSProperties}
          onClick={hidden.toggle}
        >
          {/* 받는 동안은 눈 대신 도는 표시 - 눌러도 안 된 것처럼 보이지 않게(넘김 L1) */}
          {hidden.isBusy ? (
            <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden />
          ) : hidden.isShown ? (
            <Eye size={14} strokeWidth={1.5} aria-hidden />
          ) : (
            <EyeOff size={14} strokeWidth={1.5} aria-hidden />
          )}
          <span className="asg-strip-label" data-clip>
            {t("assign.edit.showHidden")}
          </span>
          <kbd className="asg-strip-label">{formatAssignKey("peek_hidden")}</kbd>
        </button>
      </Tooltip>
      {canWrite && (
        <Tooltip whenClipped label={`${t("assign.undo")} · ${formatAssignKey("undo")}`}>
          <button type="button" className="btn ghost" aria-label={t("assign.undo")} data-testid="assign-undo" onClick={onUndo}>
            <Undo2 size={14} strokeWidth={1.5} aria-hidden />
            <span className="asg-strip-label" data-clip>
              {t("assign.undo")}
            </span>
            <kbd className="asg-strip-label">{formatAssignKey("undo")}</kbd>
          </button>
        </Tooltip>
      )}
      <button type="button" className="btn" data-testid="assign-export" onClick={onExport}>
        <Download size={14} strokeWidth={1.5} className="asg-strip-label" aria-hidden />
        {t("stage.export")}
        <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
      </button>
    </div>
  );
}
