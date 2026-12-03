// 배정 화면 위쪽의 진행 띠 - 묶음 수 · 배정 · 갈라짐 · 일부 · 미배정(서버가 보낸 상태를 센 값), 바뀐 행 · 요약 없음(막지 않는다), 다음 미배정으로 가기, 되돌리기, Export.
// 보내지 못해 멈춘 쓰기가 있으면 그 까닭과 다시 시도 · 버리기를 여기에 보인다. 아이콘 · 공장 미지정 알림은 그 모듈이 notices 자리에 더한다.
"use client";

import { ArrowRight, Download, Loader2, RotateCcw, SkipForward, Undo2, X } from "lucide-react";
import type { ReactNode } from "react";

import type { MappingProgress } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";

interface ProgressStripProps {
  progress: MappingProgress;
  /** 바뀐 매핑 행 수와 그 가운데 Change summary가 없는 수(서버가 보낸 바뀌지 않음을 센 값) */
  changes: { changed: number; noSummary: number };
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
  /** 다른 모듈의 알림(이름 없는 아이콘 · 공장 미지정) */
  notices?: ReactNode;
}

const COUNTS = ["groups", "assigned", "split", "partial", "unassigned"] as const;

export function ProgressStrip({ progress, changes, canWrite, nSending, isHalted, onNextUnassigned, onUndo, onExport, onRetry, onDrop, notices }: ProgressStripProps) {
  const { t } = useI18n();
  return (
    <div className="asg-strip" data-testid="assign-progress">
      {COUNTS.map((key) => (
        <span key={key} className="asg-stat" data-kind={key} data-testid={`assign-progress-${key}`}>
          {t(`assign.progress.${key}`)}
          <b className="tabular-nums">{progress[key]}</b>
        </span>
      ))}
      <span className="asg-stat" data-kind="changed" data-testid="assign-progress-changed">
        {t("assign.progress.changed")}
        <b className="tabular-nums">{changes.changed}</b>
      </span>
      <span className="asg-stat" data-kind="noSummary" data-testid="assign-progress-noSummary">
        {t("assign.progress.noSummary")}
        <b className="tabular-nums">{changes.noSummary}</b>
      </span>
      <button type="button" className="btn ghost" disabled={progress.unassigned === 0} data-testid="assign-next-unassigned" onClick={onNextUnassigned}>
        <SkipForward size={14} strokeWidth={1.5} aria-hidden />
        {t("assign.nextUnassigned")}
        <kbd>{formatAssignKey("next_unassigned")}</kbd>
      </button>
      {notices}
      <span className="flex-1" />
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
      {canWrite && (
        <button type="button" className="btn ghost" data-testid="assign-undo" onClick={onUndo}>
          <Undo2 size={14} strokeWidth={1.5} aria-hidden />
          {t("assign.undo")}
          <kbd>{formatAssignKey("undo")}</kbd>
        </button>
      )}
      <button type="button" className="btn" data-testid="assign-export" onClick={onExport}>
        <Download size={14} strokeWidth={1.5} aria-hidden />
        {t("stage.export")}
        <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
      </button>
    </div>
  );
}
