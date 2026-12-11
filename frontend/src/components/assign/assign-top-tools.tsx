// Assign 위쪽 도구(사용자 결정 2026-12-11 Q1 안 C "제자리로 흩음" · Q3) - 옛 진행 띠를 걷고 도구를 쓰는 자리로 옮겼다:
// 진행 막대와 상태 거름은 As-is Tree 머리(거름은 As-is에만 걸린다), 숨은 줄 · 되돌리기 · 보내는 중/멈춤은 찾기 줄 끝, 알림은 단계 띠 Export의 배지(assign-board).
// Export · 다음 미배정 단추는 없다(단계 띠 · G).
// 거름은 자주 쓰는 Unassigned 칩 하나 + 나머지 ▾ 목록(수 함께, 올리면 그 거름이 무엇을 보이는지). 걸린 거름의 이름은 찾기 줄의 알약에도 보인다.
// 진행 수의 속(배정 · 갈라짐 · 일부 · 미배정 · 바뀐 행 · 빈 칸 - 서버가 보낸 상태를 센 값)은 진행 수에 올리거나 초점을 주면 뜨고 화면 낭독기에도 읽힌다(hv8).
"use client";

import { ChevronDown, Eye, EyeOff, Loader2, RotateCcw, TriangleAlert, Undo2, X } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";

import { Menu, MenuRadio } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { MappingProgress } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { HIDDEN_WHEN_EMPTY, STATE_FILTERS, type StateFilter } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { HOLD_PEEK_MS, useFilling, type HiddenView } from "@/lib/use-hidden-view";

const COUNTS = ["paragraphs", "assigned", "split", "partial", "unassigned"] as const;

interface ProgressMeterProps {
  progress: MappingProgress;
  /** 바뀐 Excel 행(카드) 수와 그 가운데 Change summary · 사유가 없는 수(서버가 보낸 값을 센 것) */
  changes: { changed: number; noSummary: number; noJustification: number };
}

/** 진행 막대 + 배정 / 문단 - As-is Tree 머리 */
export function ProgressMeter({ progress, changes }: ProgressMeterProps) {
  const { t } = useI18n();
  const details: [key: string, label: string, n: number][] = [
    ...COUNTS.map((key): [string, string, number] => [key, t(`assign.progress.${key}`), progress[key]]),
    ["changed", t("assign.progress.changed"), changes.changed],
    ["noSummary", t("assign.progress.noSummary"), changes.noSummary],
    ["noJustification", t("assign.progress.noJustification"), changes.noJustification],
  ];
  const percent = progress.paragraphs === 0 ? 0 : Math.round((progress.assigned / progress.paragraphs) * 100);
  return (
    <Tooltip align="start" label={details.slice(1).map(([, label, n]) => `${label} ${n}`).join(" · ")}>
      <span className="asg-prog" role="group" aria-label={t("assign.progress.label")} tabIndex={0} data-testid="assign-progress-meter">
        <span className="asg-prog-track" aria-hidden>
          <i style={{ width: `${percent}%` }} />
        </span>
        <b className="tabular-nums" aria-hidden>
          {progress.assigned} / {progress.paragraphs}
        </b>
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
  );
}

interface StateFilterPickerProps {
  /** 지금 건 상태 거름과, 거름마다 보일 문단 수(lib/assign-model.ts countStateFilters) */
  filter: StateFilter;
  counts: Record<StateFilter, number>;
  onFilter: (filter: StateFilter) => void;
}

/** Unassigned 칩 하나 + 나머지 ▾(Q3). ▾는 걸린 거름이 목록 쪽이면 그 이름 · 수를 보이고, 번호 튐이 있으면 ⚠를 단다 */
export function StateFilterPicker({ filter, counts, onFilter }: StateFilterPickerProps) {
  const { t } = useI18n();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  // 번호 튐은 서버가 짚은 문단이 있을 때만(걸려 있는 동안에는 0이어도 둔다 - 풀 자리가 남게)
  const others = STATE_FILTERS.filter((key) => key !== "unassigned" && (!HIDDEN_WHEN_EMPTY.has(key) || counts[key] > 0 || filter === key));
  const isOther = filter !== "all" && filter !== "unassigned";
  return (
    <div className="asg-fpick" role="group" aria-label={t("assign.filter.label")}>
      <Tooltip label={t("assign.filter.tip.unassigned", { n: counts.unassigned })}>
        <button
          type="button"
          className="chip-toggle asg-fchip"
          aria-pressed={filter === "unassigned"}
          data-filter="unassigned"
          data-testid="assign-filter-unassigned"
          onClick={() => onFilter(filter === "unassigned" ? "all" : "unassigned")}
        >
          {t("assign.filter.unassigned")}
          <b className="tabular-nums">{counts.unassigned}</b>
        </button>
      </Tooltip>
      <Tooltip label={t("assign.filter.more")} suppressed={isOpen}>
        <button
          ref={anchorRef}
          type="button"
          className="chip-toggle asg-fchip asg-fmore"
          aria-pressed={isOther}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={isOther ? `${t("assign.filter.more")}: ${t(`assign.filter.${filter}`)}` : t("assign.filter.more")}
          data-filter={filter}
          data-testid="assign-filter-more"
          onClick={() => setIsOpen(!isOpen)}
        >
          {isOther ? (
            <>
              {filter === "breaks" && <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />}
              {t(`assign.filter.${filter}`)}
              <b className="tabular-nums">{counts[filter]}</b>
            </>
          ) : (
            counts.breaks > 0 && <TriangleAlert size={12} strokeWidth={1.5} className="asg-fmore-warn" aria-hidden />
          )}
          <ChevronDown size={12} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
      {isOpen && (
        <Menu anchorRef={anchorRef} testId="assign-filter-menu" label={t("assign.filter.label")} onClose={() => setIsOpen(false)}>
          <div className="asg-fmenu">
            {others.map((key) => (
              <Tooltip key={key} side="right" label={t(`assign.filter.tip.${key}`, { n: counts[key] })}>
                <MenuRadio
                  checked={filter === key}
                  testId={`assign-filter-${key}`}
                  onSelect={() => {
                    onFilter(key);
                    setIsOpen(false);
                  }}
                >
                  <span className="asg-fitem">
                    {key === "breaks" ? <TriangleAlert size={12} strokeWidth={1.5} aria-hidden /> : <i aria-hidden />}
                    <span>{t(`assign.filter.${key}`)}</span>
                    <b className="tabular-nums">{counts[key]}</b>
                  </span>
                </MenuRadio>
              </Tooltip>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}

interface SearchRowToolsProps {
  canWrite: boolean;
  /** 보내는 중이거나 기다리는 쓰기 수 */
  nSending: number;
  /** 보내지 못해 멈췄다 */
  isHalted: boolean;
  onUndo: () => void;
  onRetry: () => void;
  onDrop: () => void;
  /** 두 Tree의 숨은 줄 보기(lib/use-hidden-view.ts) */
  hidden: Pick<HiddenView, "isShown" | "fill" | "toggle">;
}

/** 찾기 줄 끝 - 보내는 중(멈추면 까닭과 다시 시도 · 버리기) · 숨은 줄 · 되돌리기. 아이콘만이라 이름은 툴팁으로 */
export function SearchRowTools({ canWrite, nSending, isHalted, onUndo, onRetry, onDrop, hidden }: SearchRowToolsProps) {
  const { t } = useI18n();
  const isFilling = useFilling(hidden.fill);
  return (
    <div className="asg-stools">
      {isHalted ? (
        <span className="asg-halted" role="alert" data-testid="assign-queue-halted">
          <TriangleAlert size={13} strokeWidth={1.5} aria-hidden />
          {t("assign.queue.halted", { n: nSending })}
          <Tooltip label={t("common.retry")}>
            <button type="button" className="asg-tool" aria-label={t("common.retry")} data-testid="assign-queue-retry" onClick={onRetry}>
              <RotateCcw size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
          <Tooltip label={t("assign.queue.drop")}>
            <button type="button" className="asg-tool" aria-label={t("assign.queue.drop")} data-testid="assign-queue-drop" onClick={onDrop}>
              <X size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
        </span>
      ) : (
        nSending > 0 && (
          <Tooltip label={t("assign.queue.sending", { n: nSending })}>
            <span className="asg-sending" role="status" aria-label={t("assign.queue.sending", { n: nSending })} data-testid="assign-queue-sending">
              <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden />
            </span>
          </Tooltip>
        )
      )}
      {/* 숨은 줄 - 두 Tree 함께(사용자 요청 2026-12-08). H를 누르고 있으면 색이 차오른 뒤 떼기 전까지 켜진다(styles/assign.css asg-hold-fill) */}
      <Tooltip label={t("assign.hidden.tip", { key: formatAssignKey("peek_hidden") })} align="end">
        <button
          type="button"
          className="asg-tool asg-hidden-btn"
          aria-pressed={hidden.isShown}
          aria-label={t("assign.edit.showHidden")}
          data-filling={isFilling ? "" : undefined}
          data-testid="assign-hidden"
          style={{ "--hold-ms": `${HOLD_PEEK_MS}ms` } as CSSProperties}
          onClick={hidden.toggle}
        >
          {hidden.isShown ? <Eye size={14} strokeWidth={1.5} aria-hidden /> : <EyeOff size={14} strokeWidth={1.5} aria-hidden />}
        </button>
      </Tooltip>
      {canWrite && (
        <Tooltip label={`${t("assign.undo")} · ${formatAssignKey("undo")}`} align="end">
          <button type="button" className="asg-tool" aria-label={t("assign.undo")} data-testid="assign-undo" onClick={onUndo}>
            <Undo2 size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      )}
    </div>
  );
}
